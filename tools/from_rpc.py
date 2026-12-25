"""Create Recount bundles from public getLedgers data or a local raw ledger archive."""
import argparse
import gzip
import json
from pathlib import Path
import re
import sys
import time
from urllib.request import build_opener, HTTPRedirectHandler, Request

from verify import load, digest, require, validate_header

NETWORKS = {
    "stellar:testnet": ("https://soroban-testnet.stellar.org", "Test SDF Network ; September 2015"),
    "stellar:pubnet": ("https://archive-rpc.lightsail.network/", "Public Global Stellar Network ; September 2015"),
}
RULES = {"network", "token", "symbol", "decimals", "start", "end", "version", "previousVersion",
         "firstHash", "lastHash", "receipts", "requireSuccessfulReceipts", "aliases",
         "neutralKeys", "neutralEvents"}
REPORT = {"network", "token", "units", "decimals", "end", "lastHash", "source", "balances"}
OPTIONAL_REPORT = {"version", "provenance"}


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def rpc(network, method, params):
    # Only a network, public ledger numbers and RPC pagination leave this process.
    url = NETWORKS[network][0]
    payload = dict(jsonrpc="2.0", id=1, method=method, params=params)
    req = Request(url, data=json.dumps(payload).encode(), headers={
        "Content-Type": "application/json", "Accept-Encoding": "gzip", "User-Agent": "Recount/1.0"})
    with build_opener(NoRedirects).open(req, timeout=30) as response:
        if response.headers.get("Content-Encoding") == "gzip":
            with gzip.GzipFile(fileobj=response) as stream:
                doc = load(stream)
        else:
            doc = load(response)
    require(doc.get("id") == 1 and "result" in doc,
            f"RPC {method} failed. Check ledger retention or use --archive.")
    return doc["result"]


def read_file(path):
    with path.open("rb") as stream:
        return load(stream)


def profile(path, opening=False):
    raw = read_file(path)
    if opening and "opening" in raw:
        raw = raw["opening"]
    p = raw.get("profile", raw)
    require(isinstance(p, dict) and set(p) <= RULES, "Unsupported profile field or observation profile")
    require(p["network"] in NETWORKS and re.fullmatch("C[A-Z2-7]{55}", p["token"]),
            "Expected a public network and contract ID")
    require(type(p["decimals"]) is int and 0 <= p["decimals"] <= 18, "Invalid decimals")
    require(type(p["start"]) is int and type(p["end"]) is int
            and 0 < p["start"] <= p["end"] <= 0xffffffff, "Invalid ledger bounds")
    return p


def report(path, p):
    if not path:
        return None
    raw = read_file(path)
    doc = raw.get("report", raw)
    require(isinstance(doc, dict) and REPORT <= set(doc) <= REPORT | OPTIONAL_REPORT,
            "Expected a complete report envelope")
    if "report" in raw:
        require(not any(raw.get(k) for k in ("simulation", "localSimulation", "simulated", "simulationNote"))
                and raw.get("scenario", "original") == "original",
                "Use an independent report rather than an edited simulation")
    if "version" in doc:
        require(digest(doc["version"]), "Invalid report version")
    if "provenance" in doc:
        require(isinstance(doc["provenance"], dict), "Invalid report provenance")
    require(doc["units"] == "raw" and isinstance(doc["balances"], dict)
            and type(doc["decimals"]) is int and type(doc["end"]) is int
            and all(doc[k] == p[k] for k in ("network", "token", "end", "decimals"))
            and digest(doc["lastHash"]), "Wrong report scope or units")
    require(isinstance(doc["source"], str) and doc["source"].strip(), "Identify report producer")
    for address, amount in doc["balances"].items():
        require(re.fullmatch("[GC][A-Z2-7]{55}", address) and isinstance(amount, str)
                and re.fullmatch("0|-?[1-9][0-9]{0,38}", amount)
                and -2**127 <= int(amount) < 2**127, "Invalid address or raw balance")
    return doc


def ledgers(p, archive):
    if archive:
        for seq in range(p["start"], p["end"]+1):
            with gzip.open(archive / f"{seq}.json.gz", "rb") as stream:
                yield load(stream)
        return
    for start in range(p["start"], p["end"]+1, 3):
        count = min(3, p["end"]-start+1)
        if start > p["start"]:
            time.sleep(0.3)
        result = rpc(p["network"], "getLedgers",
                     dict(startLedger=start, pagination={"limit": count}, xdrFormat="json"))
        rows = result["ledgers"]
        require(len(rows) == count, "RPC returned an incomplete page")
        yield from rows


def target_change(change, token):
    (kind, entry), = change.items()
    data = entry if kind == "removed" else entry["data"]
    if data.get("contract_data", {}).get("contract") != token:
        return False
    require(kind in {"state", "created", "updated"}, "Unsupported contract entry transition")
    return True


def compact(raw, seq, token, source):
    previous, _, meta = validate_header(raw, seq)
    require(all(k.get("contract_data", {}).get("contract") != token
                for k in meta.get("evicted_keys", [])), "Eviction requires manual review")
    rows = meta["tx_processing"]
    result = dict(sequence=seq, hash=raw["hash"], prior=previous, timestamp=raw["ledgerCloseTime"],
                  transactions=len(rows), source=source, records=[])
    for index, tx in enumerate(rows):
        ops = []
        for op in tx["tx_apply_processing"]["v4"]["operations"]:
            events = [e for e in op["events"] if e.get("contract_id") == token]
            changes = [c for c in op["changes"] if target_change(c, token)]
            if events or changes:
                ops.append(dict(events=events, changes=changes))
        if ops:
            outcome = tx["result"]["result"]["result"]
            require(isinstance(outcome, dict) and set(outcome) in ({"tx_success"}, {"tx_fee_bump_inner_success"}),
                    "Unexpected failed or unsupported selected transaction")
            result["records"].append(dict(tx=tx["result"]["transaction_hash"],
                                           index=index, success=True, ops=ops))
    return result


def pin(p, key, value):
    require(key not in p or p[key] == value, f"Capture disagrees with supplied {key}")
    p[key] = value


def capture(p, archive, doc=None):
    source = "local archive" if archive else NETWORKS[p["network"]][0]
    rows = []
    for seq, raw in enumerate(ledgers(p, archive), p["start"]):
        row = compact(raw, seq, p["token"], source)
        require(not rows or rows[-1]["hash"] == row["prior"]
                and int(rows[-1]["timestamp"]) < int(row["timestamp"]), "Discontinuous ledger history")
        rows.append(row)
    pin(p, "firstHash", rows[0]["hash"])
    pin(p, "lastHash", rows[-1]["hash"])
    require(doc is None or doc["lastHash"] == p["lastHash"], "Report closing hash mismatch")
    receipts = [r for row in rows for r in row["records"]]
    ids = [r["tx"] for r in receipts]
    require(ids and len(set(ids)) == len(ids) and all(map(digest, ids)), "Missing or duplicate receipts")
    pin(p, "receipts", ids)

    # Infer the version from observed instance writes. Never guess a code hash
    # from a current lookup or infer an event alias from a similar symbol.
    for receipt in receipts:
        for op in receipt["ops"]:
            versions = {}
            for change in op["changes"]:
                (kind, entry), = change.items()
                cd = entry["data"]["contract_data"]
                if cd["key"] == "ledger_key_contract_instance":
                    require(kind in ("state", "updated") and kind not in versions, "Unsupported instance change")
                    versions[kind] = cd["val"]["contract_instance"]["executable"]["wasm"]
            require(set(versions) == {"state","updated"} and all(map(digest, versions.values())),
                    "Choose operations with pre/post instance evidence, excluding deployment")
            pin(p, "version", versions["updated"])
            if versions["state"] != versions["updated"]:
                require(receipt == receipts[0] and receipt in rows[0]["records"], "Start at the upgrade ledger")
                pin(p, "previousVersion", versions["state"])
    data = dict(token=p["token"], network=p["network"], window=rows)
    if doc and "version" in doc:
        require(doc["version"] == p["version"], "Report contract version mismatch")
    return dict(data=data, profile=p, report=doc)


def build(args):
    p = profile(args.profile)
    old = profile(args.opening_profile, True) if args.opening_profile else None
    if old:
        require(all(old[k] == p[k] for k in ("network","token","decimals"))
                and old["end"] + 1 == p["start"], "Opening interval must immediately precede the upgrade")
    require(p["end"] - (old or p)["start"] < 500, "Limit the total interval to 500 ledgers")
    doc = report(args.report,p)
    if not args.archive:
        require(rpc(p["network"], "getNetwork", {})["passphrase"] == NETWORKS[p["network"]][1],
                "Unexpected RPC network")
    bundle = capture(p, args.archive, doc)
    if old:
        bundle["opening"] = capture(old, args.archive)
        require(old["lastHash"] == bundle["data"]["window"][0]["prior"]
                and old["version"] == p["previousVersion"], "Opening ledger or code lineage mismatch")
    return bundle


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--profile", type=Path, required=True, help="Profile JSON or an existing bundle")
    ap.add_argument("--report", type=Path, help="Index report JSON or an existing bundle")
    ap.add_argument("--opening-profile", type=Path, help="Prior profile or bundle containing opening.profile")
    ap.add_argument("--archive", type=Path, help="Read N.json.gz files locally without RPC access")
    ap.add_argument("--output", type=Path, help="New .json filename in the working directory, default stdout")
    args = ap.parse_args()
    try:
        if args.output:
            require(args.output == Path(args.output.name) and args.output.suffix == ".json"
                    and not args.output.exists() and not args.output.is_reserved(),
                    "Use a new .json filename in this directory")
        payload = json.dumps(build(args), allow_nan=False, separators=(",", ":")) + "\n"
        require(len(payload) <= 16 * 1024 * 1024, "Bundle exceeds 16 MiB. Select a shorter interval.")
        if args.output:
            with args.output.open("x", encoding="utf-8", newline="\n") as stream:
                stream.write(payload)
        else:
            sys.stdout.write(payload)
    except (ValueError, LookupError, TypeError, OSError, AttributeError, EOFError, RecursionError) as err:
        sys.exit(f"Capture failed: {err}")


if __name__ == "__main__":
    main()
