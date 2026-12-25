"""Run two one-off, valueless demonstration upgrades on Stellar Testnet.

No production network switch, user credentials or imported secret keys. Every
invocation generates a fresh disposable signer in memory and creates two
contracts with the same Wasm pair. Only public receipt information is saved.
"""
import argparse
import hashlib
import json
import secrets
import time
from pathlib import Path

import requests
from stellar_sdk import Keypair, Network, SorobanServer, TransactionBuilder, scval

URL = "https://soroban-testnet.stellar.org"
PASS = Network.TESTNET_NETWORK_PASSPHRASE
ROOT = Path(__file__).resolve().parents[1]


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def read(fn, retries=5):
    for i in range(retries):
        try:
            return fn()
        except Exception:
            if i == retries - 1:
                raise
            time.sleep(min(i + 1, 4))


def deploy(folder):
    files = {v: (ROOT / "contract" / (v + ".wasm")).read_bytes() for v in ("legacy", "current")}
    hashes = {v: hashlib.sha256(data).hexdigest() for v, data in files.items()}
    require(hashes["legacy"] != hashes["current"], "Both builds must differ")
    require(all(code.startswith(b"\x00asm") for code in files.values()), "Build the contracts first")
    folder.mkdir(parents=True, exist_ok=True)
    require(not any(folder.iterdir()), "Choose a new directory for each run")
    rpc = SorobanServer(URL)
    network = read(rpc.get_network)
    require(network.passphrase == PASS, "Unexpected network")
    key = Keypair.random()
    admin = key.public_key
    recipient = Keypair.random().public_key
    report = dict(network="stellar:testnet", protocol=network.protocol_version,
                  admin=admin, recipient=recipient, wasm=hashes, uploads={}, cases=[])
    dest = folder / "run.json"

    def save():
        tmp = dest.with_suffix(".tmp")
        tmp.write_text(json.dumps(report, indent=2) + "\n", encoding="utf8")
        tmp.replace(dest)

    save()
    print("Stellar Testnet / protocol", network.protocol_version, "/ disposable admin", admin, flush=True)
    funding = requests.get("https://friendbot.stellar.org/", params={"addr": admin}, timeout=70)
    funding.raise_for_status()
    read(lambda: rpc.load_account(admin), 12)

    def builder():
        account = read(lambda: rpc.load_account(admin))
        return TransactionBuilder(account, PASS, base_fee=1000).set_timeout(150)

    def simulate(tx):
        response = read(lambda: rpc.simulate_transaction(tx))
        require(not response.error, "Simulation failed: " + str(response.error)[:700])
        require(response.results and len(response.results) == 1, "Expected one result")
        return response

    def submit(label, builder):
        tx = builder.build()
        info = simulate(tx)
        prepared = rpc.prepare_transaction(tx, info)
        require(0 < prepared.transaction.fee < 100_000_000, "Unexpected fee for test transaction")
        prepared.sign(key)
        h = prepared.hash_hex()
        print(label, h, flush=True)
        # Any transport retry submits precisely the same envelope and sequence.
        for i in range(5):
            reply = read(lambda: rpc.send_transaction(prepared))
            require(reply.hash == h, "RPC transaction ID disagrees with signed envelope")
            if reply.status.value in ("PENDING", "DUPLICATE"):
                break
            if reply.status.value != "TRY_AGAIN_LATER":
                raise RuntimeError(str(reply.status.value) + " " + str(reply.error_result_xdr)[:180])
            time.sleep(2)
        for _ in range(75):
            result = read(lambda: rpc.get_transaction(h))
            if result.status.value != "NOT_FOUND":
                break
            time.sleep(1.2)
        require(result.status.value == "SUCCESS" and result.ledger and result.transaction_hash == h,
                f"Transaction {h} did not succeed: {result.status.value}")
        print("  included in", result.ledger, flush=True)
        return dict(tx=h, ledger=result.ledger), info.results[0].xdr

    for v in ("legacy", "current"):
        receipt, predicted = submit("upload " + v, builder().append_upload_contract_wasm_op(files[v]))
        require(scval.from_bytes(predicted).hex() == hashes[v], "Code hash mismatch")
        report["uploads"][v] = receipt
        save()
    who, other = map(scval.to_address, (admin, recipient))
    for name in ("legacy", "standard"):
        mint_legacy = name == "legacy"
        op = builder().append_create_contract_op(hashes["legacy"], admin, [who], salt=secrets.token_bytes(32))
        receipt, predicted = submit("deploy " + name, op)
        cid = scval.from_address(predicted).address
        case = dict(name=name, token=cid, deploy=receipt, transfers=[])
        report["cases"].append(case)
        print(" ", cid, flush=True)
        save()

        def call(fn, args):
            return builder().append_invoke_contract_function_op(cid, fn, args)

        def balance(holder):
            result = simulate(call("balance", [holder]).build())
            return scval.from_int128(result.results[0].xdr)

        case["seed"], _ = submit("seed " + name, call("seed", [
            who, scval.to_int128(100), scval.to_bool(mint_legacy)]))
        save()
        require(balance(who) == 100, "V1 opening read failed")
        code = scval.to_bytes(bytes.fromhex(hashes["current"]))
        case["upgrade"], _ = submit("upgrade " + name, call("upgrade", [code]))
        save()
        require(balance(who) == 100, "The upgrade changed the opening")
        for n in (25, 10):
            receipt, _ = submit("send " + str(n), call("send", [who, other, scval.to_int128(n)]))
            case["transfers"].append({**receipt, "amount": str(n)})
            save()
        totals = [balance(who), balance(other)]
        require(totals == [65, 35], "Closing balance calls disagreed")
        case["reads"] = {"before": "100", "afterUpgrade": "100",
                         "sender": str(totals[0]), "receiver": str(totals[1])}
        print("  balance() checks", totals, flush=True)
        save()
    rpc.close()
    print("Saved", dest)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--publish-testnet", action="store_true",
                        help="Create two contracts on the public Stellar Testnet with new accounts")
    args = parser.parse_args()
    if not args.publish_testnet:
        parser.error("Specify --publish-testnet to send public Testnet transactions")
    deploy(args.directory)

