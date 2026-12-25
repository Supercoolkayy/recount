"""Adapter test for a new disposable PostgreSQL cluster on localhost."""
from pathlib import Path
import json
import os
import subprocess
import sys
import tempfile
import uuid

import psycopg
from export import CURSOR, extract, strkey

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
REVISION = "eea2871d4207b3496fd1d729df3b7bea7a3c9ff5"
MIGRATIONS = (
    "2024-05-22.0-ingest.sql",
    "2025-06-10.0-create_function_refresh_updated_at_column.sql",
    "2025-06-13.0-contract_tokens.sql",
    "2026-03-09.0-protocols.sql",
    "2026-03-09.1-protocol_wasms_and_contracts.sql",
    "2026-04-17.0-sep41_balances.sql",
)


def expect_block(fn, reason):
    try:
        fn()
    except ValueError as exc:
        if reason not in str(exc):
            raise
        return
    raise AssertionError("Should have rejected " + reason)


def main(upstream, folder):
    if os.environ.get("PGHOST") != "127.0.0.1" or os.environ.get("PGHOSTADDR") not in (None, "127.0.0.1"):
        raise ValueError("Test requires an empty disposable PostgreSQL cluster on 127.0.0.1")
    ddl = []
    for name in MIGRATIONS:
        contents = subprocess.check_output(
            ["git", "-C", upstream, "show", f"{REVISION}:internal/db/migrations/{name}"], text=True
        )
        ddl.append(contents.split("-- +migrate Down")[0])
    standard = ROOT / "evidence" / "standard.json"
    reqpath = folder / "request.json"
    subprocess.run(["node", HERE / "request.cjs", standard, reqpath], check=True)
    req = json.loads(reqpath.read_text())
    assert list(req["balances"].values()) == ["", ""]
    case = json.loads(standard.read_text())
    args = (req, req["network"], req["lastHash"])
    end = req["end"]
    version = bytes.fromhex(req["version"])
    token = strkey(req["token"])[1:]
    contract_id = uuid.uuid4()
    with psycopg.connect(autocommit=True, connect_timeout=6) as con:
        if con.info.host != "127.0.0.1" or con.execute(
            "SELECT count(*) FROM pg_catalog.pg_tables WHERE schemaname='public'"
        ).fetchone()[0]:
            raise ValueError("Use a fresh disposable local test database")
        with con.transaction():
            for migration in ddl:
                con.execute(migration)
            con.execute("INSERT INTO protocols(id,classification_status,current_state_migration_status) "
                        "VALUES ('SEP41','success','success')")
            con.execute("INSERT INTO protocol_wasms(wasm_hash,protocol_id) VALUES (%s,'SEP41')", (version,))
            con.execute("INSERT INTO protocol_contracts(contract_id,wasm_hash) VALUES (%s,%s)", (token, version))
            con.execute("INSERT INTO contract_tokens (id,contract_id,type,decimals) VALUES (%s,%s,'sep41',%s)",
                        (contract_id, req["token"], req["decimals"]))
            for cursor in (CURSOR, "latest_ingest_ledger"):
                con.execute("INSERT INTO ingest_store VALUES (%s,%s)", (cursor, str(end)))
            # Generated schema-test data. No operator attestation.
            for address, total in case["report"]["balances"].items():
                con.execute("INSERT INTO sep41_balances VALUES (%s,%s,%s,%s)",
                            (strkey(address), contract_id, int(total), end))
        def read():
            return extract(con, *args)
        report = read()
        assert report["balances"] == case["report"]["balances"] and not report["provenance"]["attested"]
        out = folder / "report.json"
        subprocess.run([sys.executable, HERE / "export.py", reqpath, out, "--network", req["network"],
                        "--ledger-hash", req["lastHash"]], check=True)
        saved = json.loads(out.read_text())
        assert saved["balances"] == report["balances"] and saved["provenance"]["kind"] == "operator-export"
        assert not saved["provenance"]["attested"]
        expect_block(lambda: extract(con, req, "stellar:pubnet", req["lastHash"]), "network")
        expect_block(lambda: extract(con, req, req["network"], "0"*64), "ledger hash")
        expect_block(lambda: extract(con, {**req, "version": "1"*64}, *args[1:]), "contract code")
        for cursor in (CURSOR, "latest_ingest_ledger"):
            con.execute("UPDATE ingest_store SET value=%s WHERE key=%s", (str(end-1), cursor))
            expect_block(read, cursor)
            con.execute("UPDATE ingest_store SET value=%s WHERE key=%s", (str(end), cursor))
        con.execute("UPDATE protocols SET current_state_migration_status='in_progress'")
        expect_block(read, "migration")
        con.execute("UPDATE protocols SET current_state_migration_status='success'")
        con.execute("UPDATE sep41_balances SET last_modified_ledger=%s", (end+1,))
        expect_block(read, "out-of-window")
        con.execute("UPDATE sep41_balances SET last_modified_ledger=%s", (end,))
        con.execute("UPDATE sep41_balances SET balance=CASE WHEN balance=65 THEN 75 ELSE 25 END")
        stale = read()
        assert set(stale["balances"].values()) == {"75", "25"}
        combined = {**case, "report": stale}
        receipt = folder / "replay.json"
        receipt.write_text(json.dumps(combined))
        result = subprocess.run(["node", ROOT / "engine/audit.cjs", "--ci", receipt],
                                capture_output=True, text=True)
        decision = json.loads(result.stdout)
        assert result.returncode == 1 and decision["state"] == "REVIEW" and not decision["proposal"]
        con.execute("DELETE FROM sep41_balances WHERE balance = 25")
        expect_block(read, "Missing holder")
        exercise_replay(con, folder)
        print("PASS  Six upstream migrations, template, exact balances, blocked stale totals, "
              "both cursors, network, hash, code, migration, modification ledger and missing rows.")


def exercise_replay(con, folder):
    """Move recorded upstream output through the DB adapter without attesting it."""
    replay = json.loads((HERE / "replay/results.json").read_text())["cases"]["hitz"]
    profile = json.loads((ROOT / "engine/v2.json").read_text())
    bundle = dict(data=json.loads((ROOT / "engine/snapshot.json").read_text()),
                  profile=profile, report=None)
    case = folder / "case.json"
    case.write_text(json.dumps(bundle))
    request = folder / "hitz-request.json"
    subprocess.run(["node", HERE / "request.cjs", case, request], check=True)
    req = json.loads(request.read_text())
    cid = uuid.uuid4()
    code = bytes.fromhex(profile["version"])
    with con.transaction():
        con.execute("INSERT INTO protocol_wasms(wasm_hash,protocol_id) VALUES (%s,'SEP41')", (code,))
        con.execute("INSERT INTO protocol_contracts(contract_id,wasm_hash) VALUES (%s,%s)",
                    (strkey(profile["token"])[1:], code))
        con.execute("INSERT INTO contract_tokens (id,contract_id,type,decimals) VALUES (%s,%s,'sep41',%s)",
                    (cid, profile["token"], profile["decimals"]))
        con.execute("UPDATE ingest_store SET value=%s WHERE key IN (%s,%s)",
                    (str(profile["end"]), CURSOR, "latest_ingest_ledger"))
        for holder, amount in replay["balances"].items():
            con.execute("INSERT INTO sep41_balances VALUES (%s,%s,%s,%s)",
                        (strkey(holder), cid, int(amount), profile["end"]))
    report = extract(con, req, profile["network"], profile["lastHash"])
    assert report["balances"] == replay["balances"] and not report["provenance"]["attested"]
    output = folder / "hitz-balance-report.json"
    output.write_text(json.dumps(report))
    proc = subprocess.run(["node", HERE / "check.cjs", case, output], capture_output=True, text=True)
    decision = json.loads(proc.stdout)
    assert proc.returncode == 1 and decision["state"] == "REVIEW" and not decision["gate"]["pass"]
    assert len(decision["proposal"]) == 1
    print("PASS  HITZ staged deltas -> PostgreSQL -> read-only report -> REVIEW (unattested).")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Provide the path to a wallet-backend checkout containing " + REVISION)
    with tempfile.TemporaryDirectory() as tmp:
        main(sys.argv[1], Path(tmp))
