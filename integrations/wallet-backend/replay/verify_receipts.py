"""Compare the bundled binary events to fresh read-only Stellar RPC results."""

import gzip
import json
import urllib.request

from stellar_sdk import StrKey, xdr

from replay import check, load_cases

TESTNET = "https://soroban-testnet.stellar.org/"
ARCHIVE = "https://archive-rpc.lightsail.network/"


def rpc(url, method, params):
    req = urllib.request.Request(
        url, data=json.dumps(dict(jsonrpc="2.0", id=1, method=method, params=params)).encode(),
        headers={"User-Agent": "Recount-Soroban-Study/1.0", "Content-Type": "application/json",
                 "Accept-Encoding": "gzip"},
    )
    with urllib.request.urlopen(req, timeout=40) as response:
        if response.headers.get("Content-Encoding") == "gzip":
            with gzip.GzipFile(fileobj=response) as reader:
                obj = json.load(reader)
        else:
            obj = json.load(response)
    check("result" in obj, f"{method} failed: {str(obj.get('error'))[:160]}")
    return obj["result"]


def metadata(network, seq, receipt):
    tx = receipt["tx"]
    if network == "stellar:testnet":
        data = rpc(TESTNET, "getTransaction", {"hash": tx})
        check(data["status"] == "SUCCESS", f"Testnet transaction unavailable: {tx}")
        check(data["txHash"] == tx and data["ledger"] == seq, "wrong Testnet receipt")
        return xdr.TransactionMeta.from_xdr(data["resultMetaXdr"]).v4
    block, = rpc(ARCHIVE, "getLedgers", {"startLedger": seq, "pagination": {"limit": 1}})["ledgers"]
    check(int(block["sequence"]) == seq, "wrong Mainnet ledger")
    record = xdr.LedgerCloseMeta.from_xdr(block["metadataXdr"]).v2.tx_processing[receipt["index"]]
    check(record.result.transaction_hash.hash.hex() == tx, "wrong Mainnet transaction")
    check(int(record.result.result.result.code) in (0, 1), "unsuccessful Mainnet transaction")
    return record.tx_apply_processing.v4


def main():
    feeds, _ = load_cases()
    for case in feeds:
        for block in case["blocks"]:
            for rec in block["receipts"]:
                meta = metadata(case["network"], block["sequence"], rec)
                op, = meta.operations
                live = [e.to_xdr() for e in op.events if e.contract_id and
                        StrKey.encode_contract(e.contract_id.contract_id.hash) == case["token"]]
                check(live == rec["events"], "recorded XDR does not match source")
                print("PASS", case["name"], block["sequence"], rec["tx"], flush=True)


if __name__ == "__main__":
    main()
