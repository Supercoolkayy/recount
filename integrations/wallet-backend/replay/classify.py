"""Run the pinned wallet-backend extractor and Validator.Match on real Wasm modules."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

from replay import COMMIT, HERE, PACKAGE, ROOT, UPSTREAM, check, checkout, read
from verify_receipts import ARCHIVE, rpc

# These receipts contain the previous code restoration and new code upload.
# The upgrade event itself supplies both expected hashes and the direction.
HISTORY = {
    "before": (65292464, "103f2d1dfb3eec09e0693ef867fefe4ae89854c0d9734f4a8e23a68302702012", "restored"),
    "after": (65290884, "fa0366a8d10593f31104caa5a5791bf5f8045f932cec82589b2bcd63ef54087d", "created"),
}
MAX_BYTES = 2 * 1024 * 1024
TOPICS = {"mint", "transfer", "burn", "clawback"}


def sha(code):
    return hashlib.sha256(code).hexdigest()


def archive_code(seq, tx, action, expected):
    block, = rpc(ARCHIVE, "getLedgers", dict(startLedger=seq, pagination={"limit": 1},
                                             xdrFormat="json"))["ledgers"]
    check(int(block["sequence"]) == seq, "archive returned wrong ledger")
    records = block["metadataJson"]["v2"]["tx_processing"]
    record, = (r for r in records if r["result"]["transaction_hash"] == tx)
    result = record["result"]["result"]["result"]
    check("tx_success" in result or "tx_fee_bump_inner_success" in result, "transaction failed")
    ops = record["tx_apply_processing"]["v4"]["operations"]
    entry, = (code for op in ops for change in op["changes"]
              if (code := change.get(action, {}).get("data", {}).get("contract_code"))
              and code["hash"] == expected)
    check(len(entry["code"]) <= 2*MAX_BYTES, "archive module too large")
    code = bytes.fromhex(entry["code"])
    check(sha(code) == expected, "Wasm does not match upgrade event")
    return code


def hitz():
    profile = read(ROOT / "engine/v2.json")
    row = read(ROOT / "engine/snapshot.json")["window"][0]
    rec, = row["records"]
    op, = rec["ops"]
    event, = op["events"]
    name, old, new = event["body"]["v0"]["topics"]
    check(row["sequence"] == profile["start"] and row["hash"] == profile["firstHash"]
          and rec["success"] and rec["tx"] == profile["receipts"][0]
          and event["type"] == "system" and event["contract_id"] == profile["token"]
          and name == {"symbol": "executable_update"}, "wrong upgrade receipt")
    spec = {"before": profile["previousVersion"], "after": profile["version"]}
    modules = {}
    proof = dict(token=profile["token"], ledger=row["sequence"], transaction=rec["tx"], code={})
    for key, topic in (("before", old), ("after", new)):
        check(topic == {"vec": [{"symbol": "Wasm"}, {"bytes": spec[key]}]}, "wrong executable")
        seq, tx, action = HISTORY[key]
        modules[key] = archive_code(seq, tx, action, spec[key])
        proof["code"][key] = dict(ledger=seq, transaction=tx, action=action)
    return modules, proof


def local(path):
    with path.open("rb") as stream:
        code = stream.read(MAX_BYTES + 1)
    check(0 < len(code) <= MAX_BYTES, "expected a Wasm module up to 2 MiB")
    return code


def classify(temp, upstream, modules):
    manifest = read(ROOT / "evidence/testnet/run.json")
    for version in ("legacy", "current"):
        code = local(ROOT / "contract" / (version + ".wasm"))
        check(sha(code) == manifest["wasm"][version], "Testnet control hash mismatch")
        modules["testnet" + version.capitalize()] = code
    for label, code in modules.items():
        (temp / (label + ".wasm")).write_bytes(code)
    virtual = upstream / PACKAGE / "recount_classification_test.go"
    check(not virtual.exists(), "unexpected overlay collision")
    overlay = temp / "overlay.json"
    overlay.write_text(json.dumps({"Replace": {str(virtual): str(HERE / "classification_test.go")}}),
                       encoding="utf-8")
    env = dict(os.environ, GOWORK="off", GOFLAGS="", CGO_ENABLED="0", RECOUNT_WASM_DIR=str(temp))
    subprocess.run(["go", "test", "-mod=readonly", "-overlay", overlay, "-count=1",
                    "-run", "^TestRecountMatchWasm$", "-vet=off", "./" + PACKAGE],
                   cwd=upstream, env=env, check=True, stdout=sys.stderr)
    results = read(temp / "verdict.json")
    check(set(results) == set(modules), "missing classifier result")
    for key, code in modules.items():
        check(results[key]["sha256"] == sha(code), "Go module hash mismatch")
    check(not results["testnetLegacy"]["matchedSEP41"] and
          not results["testnetCurrent"]["matchedSEP41"], "unexpected Testnet control match")
    return results


def assess(modules):
    before, after = modules["before"], modules["after"]
    old, new = (set(m["declaredFirstTopics"]) for m in (before, after))
    reasons = []
    if not before["matchedSEP41"] or not after["matchedSEP41"]:
        reasons.append("At least one module fails the pinned SEP-41 function check.")
    if not (old & TOPICS) or not (new & TOPICS):
        reasons.append("At least one module declares no recognized balance event prefix.")
    if (old ^ new) & TOPICS:
        reasons.append("Recognized balance event prefixes change across versions.")
    return dict(added=sorted(new - old), removed=sorted(old - new),
                balanceTopicsChanged=sorted((old ^ new) & TOPICS),
                reviewReasons=reasons, releaseApproved=False)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--upstream", type=Path, help="clean upstream checkout at the pinned commit")
    ap.add_argument("--compare", nargs=2, type=Path, metavar=("BEFORE", "AFTER"),
                    help="inspect a local Wasm pair instead of retrieving historical HITZ code")
    ap.add_argument("--out", type=Path, help="write findings to a new JSON file")
    args = ap.parse_args()
    if args.compare:
        modules = dict(zip(("before", "after"), map(local, args.compare)))
        receipt = None
    else:
        modules, receipt = hitz()
    with tempfile.TemporaryDirectory(prefix="recount-spec-") as folder:
        temp = Path(folder).resolve()
        verdicts = classify(temp, checkout(temp, args.upstream), modules)
    summary = dict(upstream=UPSTREAM, commit=COMMIT, method="ExtractSpec + sep41.Validator.Match",
                   upgrade=receipt, modules=verdicts, comparison=assess(verdicts))
    if not args.compare and not args.out:
        check(summary == read(HERE / "classification.json"), "recorded classification changed")
    encoded = json.dumps(summary, indent=2, sort_keys=True) + "\n"
    if args.out:
        with args.out.open("x", encoding="utf8", newline="\n") as dest:
            dest.write(encoded)
    else:
        print(encoded, end="")
    return int(bool(args.compare and summary["comparison"]["reviewReasons"]))


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, LookupError, TypeError, ValueError, subprocess.CalledProcessError) as error:
        print(f"UNVERIFIED: {error}", file=sys.stderr)
        sys.exit(2)
