"""Exercise the pinned upstream wallet-backend SEP-41 event fold against public receipts."""

import argparse
import json
import os
import subprocess
import tempfile
from pathlib import Path

from stellar_sdk import StrKey, xdr

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
UPSTREAM = "stellar/wallet-backend"
COMMIT = "eea2871d4207b3496fd1d729df3b7bea7a3c9ff5"
PACKAGE = "internal/services/sep41"


def check(ok, message):
    if not ok:
        raise ValueError(message)


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def load_cases():
    """Feed only ledger metadata and event bytes to Go. No report or balance values."""
    saved = read(HERE / "events.json")
    feeds, reports = [], {}
    for key in ("legacy", "standard", "hitz"):
        if key == "hitz":
            profile = read(ROOT / "engine/v2.json")
            rows = read(ROOT / "engine/snapshot.json")["window"]
            expected = profile["receipts"]
        else:
            bundle = read(ROOT / "evidence" / (key + ".json"))
            profile = bundle["profile"]
            rows = bundle["opening"]["data"]["window"] + bundle["data"]["window"]
            expected = bundle["opening"]["profile"]["receipts"] + profile["receipts"]

        blocks, ids = [], []
        start = rows[0]["sequence"]
        check(len(rows) == profile["end"] - start + 1
              and rows[-1]["hash"] == profile["lastHash"], "wrong ledger interval")
        for i, row in enumerate(rows):
            seq = row["sequence"]
            check(seq == start + i and (not i or row["prior"] == rows[i - 1]["hash"]),
                  f"broken ledger sequence at {seq}")
            ops = []
            for record in row["records"]:
                tx = record["tx"]
                check(record["success"] is True, f"unsuccessful transaction {tx}")
                op, = record["ops"]
                events = saved.pop(tx)
                check(len(events) == len(op["events"]) > 0, f"missing event in {tx}")
                for encoded, observed in zip(events, op["events"]):
                    # RPC uses a C-address for this outer field. The Python SDK
                    # represents the same 32 bytes as hex in its JSON interface.
                    check(observed["contract_id"] == profile["token"], f"wrong token in {tx}")
                    normalized = dict(observed, contract_id=StrKey.decode_contract(profile["token"]).hex())
                    check(xdr.ContractEvent.from_json_dict(normalized).to_xdr() == encoded,
                          f"XDR differs from Recount receipt {tx}")
                ids.append(tx)
                ops.append(dict(index=record["index"], tx=tx, events=events))
            blocks.append(dict(sequence=seq, time=int(row["timestamp"]), receipts=ops))

        check(ids == expected, f"wrong transaction list for {key}")
        feeds.append(dict(name=key, network=profile["network"], token=profile["token"], blocks=blocks))
        reports[key] = {field: profile[field] for field in
                        ("token", "network", "end", "lastHash", "version", "decimals")}
        reports[key].update(
            units="raw",
            source="stellar/wallet-backend SEP-41 isolated replay at " + COMMIT[:12],
            provenance=dict(kind="isolated-replay", attested=False, start=start,
                            ledger=profile["end"], ledgerHash=profile["lastHash"],
                            firstHash=rows[0]["hash"], transactions=ids, opening="zero",
                            classification="explicitly tracked for this test"),
        )
    check(not saved, "unconsumed XDR in events.json")
    return feeds, reports


def execute(args, cwd, **options):
    subprocess.run(args, cwd=cwd, check=True, **options)


def checkout(temp, upstream):
    if upstream is None:
        upstream = temp / "upstream"
        upstream.mkdir()
        execute(["git", "init", "--quiet"], upstream)
        execute(["git", "fetch", "--depth=1", "https://github.com/" + UPSTREAM + ".git", COMMIT],
                upstream)
        execute(["git", "checkout", "--quiet", "--detach", "FETCH_HEAD"], upstream)
    upstream = upstream.resolve()
    rev = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=upstream, text=True).strip()
    check(rev == COMMIT, f"expected upstream checkout at {COMMIT}")
    status = subprocess.check_output(["git", "status", "--porcelain", "--untracked-files=all"],
                                     cwd=upstream)
    check(not status, "use a clean wallet-backend checkout")
    return upstream


def replay(temp, upstream, feeds):
    """Add exactly one virtual test file. No checkout source is overwritten."""
    virtual = upstream / PACKAGE / "recount_recorded_test.go"
    check(not virtual.exists(), "test adapter path already exists")
    overlay, inputs, output = temp / "overlay.json", temp / "input.json", temp / "totals.json"
    overlay.write_text(json.dumps({"Replace": {str(virtual): str(HERE / "recount_test.go")}}),
                       encoding="utf-8")
    inputs.write_text(json.dumps(feeds), encoding="utf-8")
    env = dict(os.environ, GOWORK="off", GOFLAGS="", CGO_ENABLED="0",
               RECOUNT_REPLAY_INPUT=str(inputs), RECOUNT_REPLAY_OUTPUT=str(output))
    execute(["go", "test", "-mod=readonly", "-overlay", str(overlay), "-count=1",
             "-run", "^TestRecountRecordedEvents$", "-vet=off", "./" + PACKAGE], upstream, env=env)
    return read(output)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--upstream", type=Path, help="clean checkout of the pinned commit")
    ap.add_argument("--out", type=Path, help="write a new results file instead of comparing it")
    opts = ap.parse_args()
    feeds, reports = load_cases()
    with tempfile.TemporaryDirectory(prefix="recount-") as folder:
        temp = Path(folder).resolve()
        upstream = checkout(temp, opts.upstream)
        balances = replay(temp, upstream, feeds)
    check(balances.keys() == reports.keys(), "unexpected processor output cases")
    for key, report in reports.items():
        report["balances"] = balances[key]
    results = dict(upstream=UPSTREAM, commit=COMMIT,
                   method="sep41.processor.ProcessLedger / stagedBalanceDelta from zero",
                   cases=reports)
    if opts.out:
        with opts.out.open("x", encoding="utf-8", newline="\n") as fp:
            json.dump(results, fp, indent=2)
            fp.write("\n")
    else:
        check(results == read(HERE / "results.json"), "replay differs from checked-in results")
    print("PASS  3 isolated processor replays, 12 recorded events. No database or operator export.")


if __name__ == "__main__":
    main()
