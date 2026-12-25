# Recount

**Would this token upgrade make a wallet show the wrong balance?**

[Open the demo](https://supercoolkayy.github.io/recount/) · [Watch the 55-second walkthrough](https://supercoolkayy.github.io/recount/walkthrough.mp4) · [Try three decisions](https://supercoolkayy.github.io/recount/review.html) · [Inspect Testnet receipts](evidence/testnet/run.json) · [Run your own case](tools/from_rpc.md)

Recount compares a wallet index report with a Soroban token’s events and stored balances at one closed ledger. It tells a release engineer when the report fits a missed opening balance, when the new events themselves disagree with storage and when the evidence is too thin to recommend a correction.

## How to run

For a wallet or indexer release, start with the [browser demo](https://supercoolkayy.github.io/recount/) or open `docs/index.html` directly after cloning. The comparison runs locally. No wallet, account, server, environment variables or packages are required.

For a repeatable offline demo, run this one command from the repository root with Node.js 22 or later.

```sh
node demo.cjs
```

It replays two real Testnet upgrades against simulated index reports and checks four local variations. The demo succeeds when all six outcomes reproduce, including the blocked cases. For a release pipeline, use `node engine/audit.cjs --ci my-case.json` instead. Only `MATCH` passes that check.

| Case | Decision | Why |
|---|---|---|
| Legacy mint | REVIEW | The sender’s −35 fits a missing opening credit of 100. Storage shows 65. |
| Rebuilt index | MATCH | A local replay carries the opening credit into the new version. |
| Standard mint | MATCH | The standard-name index counts the first credit. |
| One unit short | REVIEW | A report of 64 cannot be explained by starting at zero. No replacement is proposed. |
| Missing transfer event | DIVERGENCE | The payment changes storage without a matching event in the altered copy. |
| Missing ledger | INCOMPLETE | The standard report stays the same, but the interval is no longer complete. |

## Try the discrepancy in 90 seconds

1. Start with **Legacy mint**. Our Testnet contract held 100 units, upgraded in place and sent 25 and 10. Storage shows **65**. An index that recognizes only standard event names shows **−35**. The receiving account already agrees at 35.
2. Choose **Rebuild index**. Recount maps the old `mint_event` under the earlier code version, carries 100 through the upgrade and replays both transfers. The two holders match. The reconstruction runs locally.
3. Try **Drop event** and **Remove ledger**. The first creates a new event discrepancy. The second makes the evidence incomplete. Both block all suggestions.
4. Choose **Edit balance → One unit short → Run comparison**. The gap cannot be explained by starting from zero. Recount declines to propose a replacement.
5. Open **Standard mint**. The same amounts using the familiar mint name match from the beginning. Now choose **Remove ledger**. Even this matching control loses its pass.
6. In **Export review**, use **Review JSON** for the findings, **Original case** for the original inputs, or **Save simulation** for the altered inputs. Use the latter two as input to the CLI. Neither the reviewer nor the CLI writes to a wallet or production index.

**What is real?** Both contracts, upgrades, token events, state changes and 12 public receipts are real Stellar Testnet records. The index counter is our controlled simulation in [make_cases.py](tools/make_cases.py). The contracts use valueless units and a deliberately small interface. We never edited a production index or queried a live customer's wallet.

## Verify from a clean checkout

Use Node.js 22+ and Python 3.11+. No npm or pip install is needed for these checks.

```sh
git clone https://github.com/Supercoolkayy/recount.git
cd recount
node engine/audit.cjs evidence/legacy.json
node engine/audit.cjs --ci evidence/standard.json
python tools/verify.py --bundles
```

The first command inside the project returns `REVIEW` with a single suggested value, conditional on the original report. The second returns `MATCH`. The Python verifier recomputes the two projections from compressed ledger metadata independently of the JavaScript engine. Run `python tools/verify.py --refetch --bundles` while the original ledgers are still available. [Verification details](tools/VERIFY.md)

| Testnet run | First credit | Upgrade receipt | Final transfer | Index | Storage |
|---|---|---|---|---:|---:|
| [Legacy](evidence/legacy.json) | [mint_event](https://horizon-testnet.stellar.org/transactions/81f4da92fbe3e7c6e734140d496d2d6f2a82db104e4203b30f43a92c4fa75d4f) | [6,429,245](https://horizon-testnet.stellar.org/transactions/c66f8555322413602d78e4840d155e4cbfdb3a636a26836f4d94922c92c08c14) | [6,429,247](https://horizon-testnet.stellar.org/transactions/83f9eb3aabb54df7379b99841c35854211843406bad37fe300474832a34fb2be) | −35 | 65 |
| [Control](evidence/standard.json) | [mint](https://horizon-testnet.stellar.org/transactions/290e6b9587798024af4128a44ccb189937b9f4c33dc4c63cc46ef243da7f1131) | [6,429,250](https://horizon-testnet.stellar.org/transactions/a5609cab21321dd6a2b2e021eda24a31eab8e98de5d07f3c868bd034ee81df8d) | [6,429,252](https://horizon-testnet.stellar.org/transactions/9d2e5aecefa93d0e8d760b08192c9612c023080adc46de35238410c688184c0c) | 65 | 65 |

The two contract IDs are listed in run order below. The [manifest](evidence/testnet/run.json) includes the original two Wasm upload hashes, deployment receipts and all four payments. Testnet resets and retention windows may retire live links. The archive works offline.

```text
legacy    CAQVQGGZY7UEXAPHP5FC6A4K6J2G5VQYKCU3BETEKYR2XDQXVHC3B7AZ
standard  CBFI5CFQD7UP6KWK6IDTZNVSAN665HGWYDOCE6GSJA2JHN3FWW4LZZMQ
```

## Bring a different upgrade

Use the [collector instructions](tools/from_rpc.md) to pin your network, contract, decimals and ledger range. Ask the index operator for totals at that exact ledger in raw integer strings. Load the case from **Import case** or use `node engine/audit.cjs --ci my-case.json`. An index report alone can be applied to the selected case. The engine rejects conflicting token, precision, network or ledger metadata. Missing coverage cannot produce a clean pass.

| Decision | Exit with --ci | What to do |
|---|---:|---|
| MATCH | 0 | All supplied movements and closing reports agree within scope. |
| REVIEW | 1 | Investigate the discrepancy. A zero-start explanation can produce a conditional review candidate. |
| DIVERGENCE | 1 | Inspect the event and state changes in the flagged operation. |
| NO_COMPLETE_REPORT | 1 | Supply the missing holder totals before making a release decision. |
| INCOMPLETE | 2 | Resolve the coverage, scope, format or compatibility issue first. |

## Why include Mainnet?

The [Gravity HITZ issuer report](https://github.com/skyhitz/hitz-gravity/issues/3) and [tolgayayci’s wallet-backend reproduction](https://github.com/stellar/wallet-backend/issues/824) inspired the tool. We collected the underlying Mainnet ledger metadata independently. The reported balance comes from the earlier wallet-backend reproduction. Both later debits reconcile with storage. We did not reconstruct the entire lifetime of the token, establish a current wallet problem or calculate a financial loss.

Two other Mainnet contracts, SolvBTC and xSolvBTC, provide arithmetic controls across the same 60 ledgers. Eight of 17 holder positions had negative net flows and positive closing balances. All 17 transfers reconciled. No wallet report was supplied. A negative sum alone is insufficient evidence of an index error.

## Engineering checks

```sh
node demo.cjs
node tools/build.cjs --check
node tools/build_review.cjs --check
node engine/recount.test.cjs
node web/scenarios.test.cjs
python -m unittest discover -s tools -p test_verify.py
cargo test --locked --manifest-path contract/Cargo.toml --test upgrade
```

Rebuild the workbench with `node tools/build.cjs` and the three-decision exercise with `node tools/build_review.cjs`. Rust is only needed for contract builds and host tests. See [contract source and instructions](contract/README.md). The [CI workflow](.github/workflows/replay.yml) performs read-only replay and host tests. It never deploys contracts.

## Optional fresh deployment

This section publishes **two new public Testnet contracts** and submits transactions. Use a fresh virtual environment and a new output directory. Only fresh disposable accounts and Friendbot funds are used. The signing key is never saved. There is no Mainnet deployment mode.

```sh
python -m pip install -r tools/requirements.txt
python tools/deploy.py .scratch/receipts --publish-testnet
python tools/capture.py .scratch/receipts
python tools/make_cases.py .scratch/receipts --output .scratch/cases
python tools/verify.py --evidence .scratch/receipts --bundles .scratch/cases
node engine/audit.cjs .scratch/cases/legacy.json
```

## Limits

The current adapter supports persistent `[Balance, address]` integer records and reviewed event shapes with version evidence. Some tokens use other layouts or derive their balances. A match covers only the touched holders and the selected interval. Net movements can hide offsetting omissions. The RPC provider, adapter and supplied report remain trust assumptions. Verify original records before making operational changes. Recount has no write access to a wallet or index. [Adapter details](engine/README.md)

Built for Stellar Hacks Full Orbit. Source code is available under the [MIT license](LICENSE). Public ledger data and linked third-party work retain their respective provenance.

