"""Capture a small contiguous public Testnet interval. Only reads public data."""
from pathlib import Path
import gzip
import json
import time
import argparse
from urllib.request import urlopen, Request

ENDPOINT = "https://soroban-testnet.stellar.org"


def rpc(method, params):
    req = Request(ENDPOINT, data=json.dumps(dict(jsonrpc="2.0", id=1, method=method, params=params)).encode(),
                  headers={"Content-Type": "application/json", "Accept-Encoding": "gzip",
                           "User-Agent": "Recount-Soroban-Study/1.0"})
    with urlopen(req, timeout=35) as response:
        raw = response.read()
        if response.headers.get("Content-Encoding") == "gzip":
            raw = gzip.decompress(raw)
        data = json.loads(raw)
    if "error" in data:
        raise ValueError(str(data["error"])[:250])
    return data["result"]


def ledgers(start, count):
    for retry in range(4):
        try:
            recs = rpc("getLedgers", dict(startLedger=start, pagination={"limit": count},
                                          xdrFormat="json"))["ledgers"]
            if [int(r["sequence"]) for r in recs] != list(range(start, start + count)):
                raise ValueError("Incomplete getLedgers response")
            return recs
        except (ValueError, KeyError, OSError):
            if count > 1:
                split = count // 2
                return ledgers(start, split) + ledgers(start + split, count - split)
            if retry == 3:
                raise
            time.sleep(1 + retry)


def capture(folder):
    run = json.loads((folder / "run.json").read_text())
    first = run["uploads"]["legacy"]["ledger"]
    end = run["cases"][-1]["transfers"][-1]["ledger"]
    if run["network"] != "stellar:testnet" or not 1 <= end - first <= 500:
        raise ValueError("Expected a small Testnet capture")
    prior = None
    for begin in range(first, end + 1, 4):
        count = min(end - begin + 1, 4)
        paths = [folder / f"{n}.json.gz" for n in range(begin, begin+count)]
        if all(p.exists() for p in paths):
            rows = [json.loads(gzip.decompress(p.read_bytes())) for p in paths]
        else:
            rows = ledgers(begin, count)
            time.sleep(0.22)
        for n, (row, dest) in enumerate(zip(rows, paths)):
            header = row["headerJson"]
            if (int(row["sequence"]) != begin + n or header != row["metadataJson"]["v2"]["ledger_header"]
                    or header["hash"] != row["hash"]
                    or (prior and prior != header["header"]["previous_ledger_hash"])):
                raise ValueError("Discontinuous or contradictory ledger data")
            prior = row["hash"]
            body = json.dumps(row, separators=(",", ":")).encode()
            dest.write_bytes(gzip.compress(body, mtime=0))
        print("Captured through", begin + count - 1, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    capture(parser.parse_args().directory)

