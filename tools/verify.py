"""Verify Recount's two controlled Stellar Testnet runs from full getLedgers JSON.

No dependencies, keys or writes. Offline by default. The optional --refetch
compares with the public Testnet RPC while it still retains these ledgers.
"""

import argparse
import gzip
import hashlib
import json
import re
import sys
import urllib.request
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
EVIDENCE = ROOT / "evidence" / "testnet"
RPC = "https://soroban-testnet.stellar.org/"
MAX_BYTES = 64 * 1024 * 1024
INSTANCE = "ledger_key_contract_instance"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def unique(pairs):
    out = dict(pairs)
    require(len(out) == len(pairs), "duplicate key in JSON input")
    return out


def load(stream):
    blob = stream.read(MAX_BYTES + 1)
    require(len(blob) <= MAX_BYTES, "individual input exceeds 64 MiB")
    return json.loads(blob, object_pairs_hook=unique)


def rpc(method, params):
    payload = {"id": 1, "jsonrpc": "2.0", "method": method, "params": params}
    request = urllib.request.Request(
        RPC, data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", "Accept-Encoding": "gzip",
                 "User-Agent": "Recount-Soroban-Study/1.0"},
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        if response.headers.get("Content-Encoding") == "gzip":
            with gzip.GzipFile(fileobj=response) as stream:
                body = load(stream)
        else:
            body = load(response)
    if "error" in body:
        raise ValueError(f"Testnet RPC {method} failed: {str(body['error'])[:200]}")
    return body["result"]


def fetch(seq):
    result = rpc("getLedgers", {
        "startLedger": seq, "pagination": {"limit": 1}, "xdrFormat": "json",
    })
    row, = result["ledgers"]
    return row


def digest(value):
    return isinstance(value, str) and re.fullmatch("[0-9a-f]{64}", value)


def validate_manifest(run, contract):
    require(run["network"] == "stellar:testnet", "wrong network")
    admin, recipient = run["admin"], run["recipient"]
    require(admin != recipient and all(re.fullmatch("G[A-Z2-7]{55}", h)
                                       for h in (admin, recipient)), "wrong holders")
    wasm = {name: hashlib.sha256((contract / f"{name}.wasm").read_bytes()).hexdigest()
            for name in ("legacy", "current")}
    require(run["wasm"] == wasm and wasm["legacy"] != wasm["current"],
            "local Wasm hashes do not match distinct versions in run.json")
    require(set(run["uploads"]) == set(wasm), "missing Wasm upload")
    require(sorted(c["name"] for c in run["cases"]) == ["legacy", "standard"],
            "expected one legacy case and one standard case")
    tokens = {c["token"] for c in run["cases"]}
    require(len(tokens) == 2 and all(re.fullmatch("C[A-Z2-7]{55}", t) for t in tokens),
            "expected two distinct deployed contracts")
    receipts = list(run["uploads"].values())
    for case in run["cases"]:
        require([r["amount"] for r in case["transfers"]] == ["25", "10"],
                "unexpected transfer sequence")
        receipts.extend([case["deploy"], case["seed"], case["upgrade"], *case["transfers"]])
    refs = {}
    for r in receipts:
        tx, seq = r["tx"], r["ledger"]
        require(digest(tx) and tx not in refs and type(seq) is int and seq > 0,
                "bad, duplicate or unnumbered receipt")
        refs[tx] = seq
    require(max(refs.values()) - min(refs.values()) < 500, "unexpected ledger span")
    return refs, tokens


def validate_header(row, seq):
    meta = row["metadataJson"]["v2"]
    header = row["headerJson"]["header"]
    require(digest(row["hash"]) and row["hash"] == row["headerJson"]["hash"]
            and row["headerJson"] == meta["ledger_header"], "inconsistent ledger header")
    require(int(row["sequence"]) == seq == header["ledger_seq"], "incorrect ledger sequence")
    require(digest(header["previous_ledger_hash"])
            and meta["tx_set"]["v1"]["previous_ledger_hash"] == header["previous_ledger_hash"],
            "inconsistent transaction set parent")
    closed = int(row["ledgerCloseTime"])
    require(closed == int(header["scp_value"]["close_time"]), "inconsistent close time")
    return header["previous_ledger_hash"], closed, meta


def canonical_changes(entries):
    # RPC nodes can enumerate independent written keys in different orders.
    # Retain duplicates and each complete entry, including its transition tag.
    return sorted(json.dumps(entry, sort_keys=True, separators=(",", ":")) for entry in entries)


def selected(row, refs):
    """Exclude node diagnostics such as invoke_time_nsecs. Retain committed events."""
    meta = row["metadataJson"]["v2"]
    txs = meta["tx_processing"]
    hashes = [t["result"]["transaction_hash"] for t in txs]
    selected_txs = []
    for record, tx in zip(txs, hashes):
        if tx in refs:
            applied = dict(record["tx_apply_processing"]["v4"])
            applied.pop("diagnostic_events", None)
            applied["operations"] = [
                {**op, "changes": canonical_changes(op["changes"])}
                for op in applied["operations"]
            ]
            selected_txs.append({**record, "tx_apply_processing": {"v4": applied}})
    return row["headerJson"], meta["tx_set"], hashes, selected_txs


def collect(folder, refs, tokens, refetch, headers=None):
    if refetch:
        require(rpc("getNetwork", {})["passphrase"] == "Test SDF Network ; September 2015",
                "RPC is not Testnet")
    receipts, seen = {}, set()
    previous, last_close = None, 0
    for seq in range(min(refs.values()), max(refs.values()) + 1):
        with gzip.open(folder / f"{seq}.json.gz", "rb") as stream:
            row = load(stream)
        parent, closed, meta = validate_header(row, seq)
        require(previous is None or previous == parent, f"broken header chain at {seq}")
        require(closed > last_close, "non-increasing close time")
        previous, last_close = row["hash"], closed
        if headers is not None:
            headers[seq] = dict(sequence=seq, hash=previous, prior=parent,
                                timestamp=row["ledgerCloseTime"],
                                transactions=len(meta["tx_processing"]))
        if refetch:
            fresh = fetch(seq)
            validate_header(fresh, seq)
            require(selected(row, refs) == selected(fresh, refs),
                    f"RPC evidence differs at {seq}")
        for key in meta.get("evicted_keys", []):
            require(key.get("contract_data", {}).get("contract") not in tokens,
                    "case data was evicted")
        for index, record in enumerate(meta["tx_processing"]):
            tx = record["result"]["transaction_hash"]
            require(digest(tx) and tx not in seen, "invalid or repeated transaction")
            seen.add(tx)
            if tx not in refs:
                # A surprise write to either contract invalidates the closed experiment.
                for op in record["tx_apply_processing"].get("v4", {}).get("operations", []):
                    for change in op["changes"]:
                        entry, = change.values()
                        cd = entry.get("data", entry).get("contract_data", {})
                        require(cd.get("contract") not in tokens,
                                f"unlisted contract change in {tx}")
                continue
            require(refs[tx] == seq, f"receipt in wrong ledger: {tx}")
            result, = record["result"]["result"]["result"]["tx_success"]
            require(digest(result["op_inner"]["invoke_host_function"]["success"]),
                    f"unsuccessful operation: {tx}")
            op, = record["tx_apply_processing"]["v4"]["operations"]
            receipts[tx] = (seq, index, op, meta["tx_set"])
    require(receipts.keys() == refs.keys(), "one or more declared receipts are missing")
    return receipts


def check_window(bundle, token, bounds, version, expected, receipts, headers):
    """Link a browser input back to its precise source operations and ledgers."""
    start, end = bounds
    profile, data = bundle["profile"], bundle["data"]
    for item in (profile, data):
        require(item["token"] == token and item["network"] == "stellar:testnet",
                "browser data points at a different contract or network")
    require(profile["start"] == start and profile["end"] == end and profile["decimals"] == 0
            and profile["version"] == version and profile["firstHash"] == headers[start]["hash"]
            and profile["lastHash"] == headers[end]["hash"] and profile["receipts"] == expected,
            "browser profile differs from source receipts")
    require(len(data["window"]) == end - start + 1, "incorrect browser window length")
    for seq, row in enumerate(data["window"], start):
        require(all(row[k] == v for k, v in headers[seq].items()),
                f"browser header disagrees with source at {seq}")
        keys = [tx for tx in expected if receipts[tx][0] == seq]
        require([r["tx"] for r in row["records"]] == keys,
                f"browser receipts differ from source at {seq}")
        for r in row["records"]:
            _, index, op, _ = receipts[r["tx"]]
            selected_op, = r["ops"]
            changes = [c for c in op["changes"] if next(iter(c.values())).get(
                "data", {}).get("contract_data", {}).get("contract") == token]
            require(r["index"] == index and r["success"] is True
                    and selected_op["events"] == op["events"]
                    and canonical_changes(selected_op["changes"]) == canonical_changes(changes),
                    f"browser movements differ from raw receipt at {seq}")


def check_bundle(bundle, run, case, result, receipts, headers):
    v1, v2 = run["wasm"]["legacy"], run["wasm"]["current"]
    seed, upgrade = case["seed"], case["upgrade"]
    end = case["transfers"][-1]["ledger"]
    token = case["token"]
    early = bundle["opening"]
    check_window(early, token, (seed["ledger"], upgrade["ledger"] - 1),
                 v1, [seed["tx"]], receipts, headers)
    aliases = {"mint_event": "mint"} if case["name"] == "legacy" else {}
    require(early["report"] is None and early["profile"].get("aliases", {}) == aliases,
            "unexpected opening rule or report")
    check_window(bundle, token, (upgrade["ledger"], end), v2,
                 [upgrade["tx"], *(r["tx"] for r in case["transfers"])], receipts, headers)
    report = bundle["report"]
    require(bundle["profile"]["previousVersion"] == v1 and not bundle["profile"].get("aliases"),
            "browser upgrade uses incorrect code or events")
    require(report["token"] == token and report["network"] == "stellar:testnet"
            and report["end"] == end and report["lastHash"] == headers[end]["hash"]
            and report["decimals"] == 0 and report["units"] == "raw",
            "report scope mismatch")
    require(report["balances"] == {run["admin"]: str(result["standard_only_sender"]),
                                   run["recipient"]: str(result["recipient"])},
            "simulated report differs from the independently projected events")


def host_calls(node, sender):
    """Traverse serial and parallel tx_set phases for an ordinary signed envelope."""
    if isinstance(node, list):
        for child in node:
            yield from host_calls(child, sender)
    if isinstance(node, dict):
        tx = node.get("tx", {}).get("tx", {})
        if tx.get("source_account") == sender and len(tx["operations"]) == 1:
            op = tx["operations"][0]
            if op["source_account"] in (None, sender):
                call = op["body"].get("invoke_host_function", {}).get("host_function")
                if call:
                    yield call
        else:
            for child in node.values():
                yield from host_calls(child, sender)


def check_upload(receipt, admin, expected):
    _, _, op, tx_set = receipt
    uploads = [bytes.fromhex(c["upload_contract_wasm"]) for c in host_calls(tx_set, admin)
               if "upload_contract_wasm" in c]
    require(any(hashlib.sha256(blob).hexdigest() == expected for blob in uploads),
            "local Wasm missing from admin's upload ledger")
    # Reuploading existing bytes can succeed without a new contract_code entry.
    for change in op["changes"]:
        entry, = change.values()
        stored = entry.get("data", {}).get("contract_code")
        if stored:
            require(stored["hash"] == expected == hashlib.sha256(
                    bytes.fromhex(stored["code"])).hexdigest(), "uploaded code mismatch")


def changes(op, token, seq, state):
    """Require exact continuity across operations, including instance storage."""
    before, after = {}, {}
    for change in op["changes"]:
        (kind, entry), = change.items()
        require(kind in ("state", "created", "updated"), "unsupported ledger transition")
        cd = entry["data"].get("contract_data")
        if cd is None:
            continue  # TTL changes are unrelated to token accounting.
        require(cd["contract"] == token and cd["durability"] == "persistent",
                "unexpected contract or temporary entry")
        key, val = cd["key"], cd["val"]
        if key != INSTANCE:
            tag, holder = key["vec"]
            require(tag == {"symbol": "Balance"}, "unexpected storage key")
            key = holder["address"]
            value = int(val["i128"])
            require(0 <= value < 2**127 and val == {"i128": str(value)},
                    "invalid nonnegative i128")
            val = value
        modified = entry["last_modified_ledger_seq"]
        if kind == "state":
            require(key not in before and state.get(key) == (val, modified),
                    "pre-state differs from previous post-state")
            before[key] = val
        else:
            require(key not in after and modified == seq, "duplicate or mistimed write")
            if kind == "created":
                require(key not in state and key not in before, "duplicate creation")
                before[key] = None if key == INSTANCE else 0
            else:
                require(key in before, "update without pre-state")
            after[key] = val
    require(before.keys() == after.keys() and INSTANCE in after, "incomplete write set")
    state.update({k: (v, seq) for k, v in after.items()})
    old, new = before.pop(INSTANCE), after.pop(INSTANCE)
    code = lambda v: v["contract_instance"]["executable"]["wasm"] if v else None
    return code(old), code(new), before, after


def check_event(op, token, kind, topics, data):
    event, = op["events"]
    require(event["contract_id"] == token and event["type"] == kind
            and event["body"]["v0"] == {"topics": topics, "data": data},
            f"unexpected {topics[0]['symbol']} event")


def verify_case(run, case, receipts):
    name, token = case["name"], case["token"]
    admin, recipient = run["admin"], run["recipient"]
    v1, v2 = run["wasm"]["legacy"], run["wasm"]["current"]
    pre = "mint_event" if name == "legacy" else "mint"
    stages = [case["deploy"], case["seed"], case["upgrade"], *case["transfers"]]
    rows = [receipts[s["tx"]] for s in stages]
    require([r[:2] for r in rows] == sorted(r[:2] for r in rows), "out-of-order case")
    for version, boundary in (("legacy", 0), ("current", 2)):
        upload = receipts[run["uploads"][version]["tx"]]
        require(upload[:2] < rows[boundary][:2], "code used before upload receipt")
    state = {}
    seq, _, op, _ = rows[0]
    require(changes(op, token, seq, state) == (None, v1, {}, {}), "bad deployment")
    seq, _, op, _ = rows[1]
    require(changes(op, token, seq, state) == (v1, v1, {admin: 0}, {admin: 100}),
            "wrong starting balance")
    check_event(op, token, "contract", [{"symbol": pre}, {"address": admin}], {"i128": "100"})
    projection = 100 if pre == "mint" else 0
    seq, _, op, _ = rows[2]
    require(changes(op, token, seq, state) == (v1, v2, {}, {}), "bad upgrade")
    versions = [{"vec": [{"symbol": "Wasm"}, {"bytes": h}]} for h in (v1, v2)]
    check_event(op, token, "system", [{"symbol": "executable_update"}, *versions], {"vec": []})

    balances, steps = {admin: 100, recipient: 0}, []
    for (seq, _, op, _), receipt in zip(rows[3:], case["transfers"]):
        value = int(receipt["amount"])
        next_balances = {admin: balances[admin] - value, recipient: balances[recipient] + value}
        require(changes(op, token, seq, state) == (v2, v2, balances, next_balances),
                "transfer storage does not match expected movement")
        check_event(op, token, "contract", [
            {"symbol": "transfer"}, {"address": admin}, {"address": recipient},
        ], {"i128": str(value)})
        projection -= value
        balances = next_balances
        steps.append({"ledger": seq, "amount": value, "sender": balances[admin],
                      "recipient": balances[recipient], "standard_only_sender": projection})
    return {"case": name, "token": token, "first_event": pre, "steps": steps,
            "sender": balances[admin], "recipient": balances[recipient],
            "standard_only_sender": projection, "gap": balances[admin] - projection}


def verify(folder=EVIDENCE, refetch=False, contract=ROOT / "contract", bundles=None):
    with (folder / "run.json").open("rb") as stream:
        run = load(stream)
    refs, tokens = validate_manifest(run, contract)
    headers = {}
    receipts = collect(folder, refs, tokens, refetch, headers)
    for version, ref in run["uploads"].items():
        check_upload(receipts[ref["tx"]], run["admin"], run["wasm"][version])
    cases = [verify_case(run, c, receipts) for c in run["cases"]]
    if bundles is not None:
        for case, result in zip(run["cases"], cases):
            with (bundles / (case["name"] + ".json")).open("rb") as stream:
                check_bundle(load(stream), run, case, result, receipts, headers)
    return {"network": run["network"], "receipts": len(receipts), "bundles": bundles is not None,
            "first": min(refs.values()), "last": max(refs.values()), "refetched": refetch,
            "cases": cases}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--evidence", type=Path, default=EVIDENCE)
    parser.add_argument("--refetch", action="store_true", help="compare to live public Testnet RPC")
    parser.add_argument("--bundles", type=Path, nargs="?", const=EVIDENCE.parent,
                        help="also verify the two UI bundles in this directory (default evidence/)")
    parser.add_argument("--json", action="store_true", help="print a machine-readable summary")
    args = parser.parse_args()
    try:
        result = verify(args.evidence, args.refetch, bundles=args.bundles)
    except (LookupError, TypeError, ValueError, OSError, EOFError, AttributeError) as exc:
        sys.exit(f"UNVERIFIED: {exc}")
    if args.json:
        print(json.dumps(result, indent=2))
        return
    origin = "rechecked against public RPC" if args.refetch else "local archive"
    print(f"PASS  Testnet {result['first']}..{result['last']}  "
          f"{result['receipts']} receipts  ({origin})")
    for case in result["cases"]:
        print(f"  {case['first_event']:10}  sender {case['sender']}  recipient {case['recipient']}"
              f"  standard-only counter {case['standard_only_sender']}  gap {case['gap']}")
    if result["bundles"]:
        print("  UI bundles match both recorded event streams, changes and projections.")
    print("Raw test units. The counter is a local simulation. No wallet was queried.")


if __name__ == "__main__":
    main()
