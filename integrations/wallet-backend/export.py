"""Read a Stellar wallet-backend SEP41 snapshot. Never write to the database."""
import argparse
import base64
import binascii
import hashlib
import json
import os
from pathlib import Path
import re
import sys
from datetime import timezone

HASH = re.compile("[0-9a-f]{64}")
NETWORKS = ("stellar:pubnet", "stellar:testnet")
CURSOR = "protocol_SEP41_current_state_cursor"
FIELDS = {"network", "token", "version", "end", "lastHash", "decimals", "units"}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def unique(items):
    obj = dict(items)
    require(len(obj) == len(items), "Duplicate field in request")
    return obj


def strkey(s):
    """wallet-backend stores a version byte + 32 bytes for G/C account IDs."""
    require(isinstance(s, str) and re.fullmatch("[CG][A-Z2-7]{55}", s), "Invalid Stellar address")
    raw = base64.b32decode(s)
    require(raw[0] in (16, 48) and binascii.crc_hqx(raw[:-2], 0) == int.from_bytes(raw[-2:], "little"),
            "Invalid address type or checksum")
    return raw[:-2]


def validate(request, network, ledger_hash):
    require(isinstance(request, dict) and set(request) == FIELDS | {"source", "balances", "provenance"},
            "Export a blank Recount request first")
    require(network in NETWORKS and network == request["network"], "Different operator network")
    require(isinstance(ledger_hash, str) and HASH.fullmatch(ledger_hash)
            and request["lastHash"] == ledger_hash, "Different closing ledger hash")
    require(type(request["end"]) is int and 0 < request["end"] <= 0xffffffff, "Invalid ledger")
    require(isinstance(request["version"], str) and HASH.fullmatch(request["version"]), "Missing code hash")
    require(request["units"] == "raw" and type(request["decimals"]) is int
            and 0 <= request["decimals"] <= 18, "Invalid units")
    require(strkey(request["token"])[0] == 16, "Expected contract address")
    rows = request["balances"]
    require(isinstance(rows, dict) and 0 < len(rows) <= 10000 and all(x == "" for x in rows.values()),
            "Request must contain 1–10,000 blank holder totals")
    p = request["provenance"]
    require(isinstance(p, dict) and p.get("ledger") == request["end"]
            and p.get("ledgerHash") == ledger_hash and p.get("attested") is False
            and p.get("kind") == "operator-export", "Invalid request metadata")
    return {strkey(s): s for s in rows}


def extract(conn, req, network, ledger_hash, attest=False):
    holders = validate(req, network, ledger_hash)
    end = req["end"]
    with conn.transaction():
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        conn.execute("SET LOCAL statement_timeout = '15s'")
        conn.execute("SET LOCAL search_path = pg_catalog, public")
        captured, snapshot = conn.execute(
            "SELECT transaction_timestamp(), pg_current_snapshot()::text"
        ).fetchone()
        cursors = dict(conn.execute(
            "SELECT key, value FROM public.ingest_store WHERE key IN (%s, %s)",
            (CURSOR, "latest_ingest_ledger")
        ))
        for key in (CURSOR, "latest_ingest_ledger"):
            require(cursors.get(key) == str(end), f"{key} must be exactly {end}. Use a frozen snapshot.")
        # protocol_contracts uses the bare 32-byte ID. contract_tokens uses StrKey.
        token = conn.execute("""
            SELECT ct.id, ct.decimals, encode(pc.wasm_hash,'hex'),
                   p.current_state_migration_status, p.classification_status
              FROM public.contract_tokens ct
              JOIN public.protocol_contracts pc ON pc.contract_id = %s
              JOIN public.protocol_wasms w ON w.wasm_hash = pc.wasm_hash
              JOIN public.protocols p ON p.id = w.protocol_id
             WHERE ct.contract_id = %s AND ct.type IN ('sep41','SEP41') AND p.id = 'SEP41'
        """, (strkey(req["token"])[1:], req["token"])).fetchone()
        require(token is not None, "Missing SEP41 classification or token metadata")
        require(token[1] == req["decimals"] and token[2] == req["version"],
                "Different token precision or contract code")
        require(token[3:] == ("success", "success"), "SEP41 migration or classification not complete")
        rows = conn.execute("""
            SELECT account_id, balance::text, last_modified_ledger
              FROM public.sep41_balances
             WHERE contract_id = %s AND account_id = ANY(%s::bytea[])
        """, (token[0], list(holders)))
        balances = {}
        for raw, amount, modified in rows:
            address = holders[bytes(raw)]
            require(address not in balances and 0 < modified <= end, "Duplicate or out-of-window row")
            require(re.fullmatch("0|-?[1-9][0-9]{0,38}", amount)
                    and -(2**127) <= int(amount) < 2**127, "Invalid raw balance")
            balances[address] = amount
        require(len(balances) == len(holders),
                "Missing holder row. Zero balances may be pruned. A missing row cannot prove zero.")
    provenance = dict(kind="operator-export", system="stellar/wallet-backend",
                      capturedAt=captured.astimezone(timezone.utc).isoformat().replace("+00:00", "Z"),
                      ledger=end, ledgerHash=ledger_hash,
                      snapshot="pg:sha256:" + hashlib.sha256(snapshot.encode()).hexdigest(), attested=attest)
    # Never copy expected balances or declarations out of an incoming file.
    return {**{key: req[key] for key in sorted(FIELDS)}, "source": "stellar/wallet-backend / PostgreSQL",
            "balances": dict(sorted(balances.items())), "provenance": provenance}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("request", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--network", choices=NETWORKS, required=True, help="Network of the operator's database")
    parser.add_argument("--ledger-hash", required=True, help="Closing hash independently checked by the operator")
    parser.add_argument("--attest", action="store_true", help="Declare this is a genuine operator snapshot for the verified network and hash")
    args = parser.parse_args()
    try:
        import psycopg
    except ImportError:
        sys.exit("Install the optional adapter dependency from integrations/wallet-backend/requirements.txt")
    try:
        require(not args.output.exists(), "Output file already exists")
        require(args.request.stat().st_size <= 2 * 1024 * 1024, "Request exceeds 2 MiB")
        request = json.loads(args.request.read_text(encoding="utf-8"), object_pairs_hook=unique)
        validate(request, args.network, args.ledger_hash)
        # Connection settings come only from the operator's PostgreSQL environment.
        with psycopg.connect(autocommit=True, connect_timeout=8, application_name="recount_export") as db:
            report = extract(db, request, args.network, args.ledger_hash, args.attest)
        with os.fdopen(os.open(args.output, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), "w",
                       encoding="utf-8", newline="\n") as dest:
            json.dump(report, dest, indent=2)
            dest.write("\n")
        print(f"Exported {len(report['balances'])} holder totals at ledger {report['end']}.")
        if not args.attest:
            print("Unattested export. This cannot clear a release.")
    except psycopg.Error as err:
        sys.exit(f"Database read failed ({err.sqlstate or 'connection'}). Check the role, schema and snapshot.")
    except (OSError, ValueError, LookupError, TypeError, RecursionError) as err:
        sys.exit(f"Export stopped: {err}")


if __name__ == "__main__":
    main()
