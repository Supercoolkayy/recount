# Recount

**Would this token upgrade make a wallet show the wrong balance?**

[Open Recount](https://supercoolkayy.github.io/recount/) · [Watch the captioned walkthrough](https://supercoolkayy.github.io/recount/walkthrough.mp4) · [Try three decisions](https://supercoolkayy.github.io/recount/review.html) · [Inspect Testnet receipts](evidence/testnet/run.json) · [Run your own case](tools/from_rpc.md)

A token holder received 100 units and sent 25, then 10. Stellar records **65**. A simulated wallet report shows **−35**. How could the wallet count both payments correctly and still be 100 units short?

Recount helps wallet engineers and token teams answer that question before a release. It compares the report at one closed Stellar ledger with the token’s earlier balance, events and changes in contract storage.

**New to Recount?** [Try Missed payment](https://supercoolkayy.github.io/recount/#missed-payment). The stale wallet says 75 and 25. Stellar says 65 and 35. Both add up to 100. Neither account is negative. Recount flags both accounts and withholds a suggested replacement because an omitted opening credit cannot explain this difference.

## What does Recount catch that a balance check misses?

[Run the comparison in your browser](https://supercoolkayy.github.io/recount/#compare). Pick an edit, inspect all four checks and download the changed case. In three histories we introduced eight changes separately. We counted a pattern once, only if the method caught it in every history.

| Check | Report problems flagged | Evidence problems flagged |
|---|---:|---:|
| Negative balance | 2 of 4 | 0 of 4 |
| Total balance | 3 of 4 | 0 of 4 |
| Each account’s closing balance | 4 of 4 | 0 of 4 |
| Recount | 4 of 4 | 3 of 4 |

All four methods check scope and missing accounts. When two payment errors cancel across operations, closing balances still look right. Recount checks each operation against storage. **It misses changes that cancel within a single operation.** None of the three clean controls was flagged. These are controlled edits to two related Testnet histories and one historical Mainnet interval. They measure coverage of these cases only. [Inspect the method and limits](engine/benchmark.md).

## Before an upgrade

Both [HITZ contract versions](integrations/wallet-backend/replay/classification.json) passed the pinned Stellar wallet backend’s SEP-41 function checks. The old version declared `mint_event` and `transfer_event`. The next declared `mint` and `transfer`. A function check alone cannot tell a wallet which events to count. Open [Upstream replay → Records](https://supercoolkayy.github.io/recount/#upstream) to inspect the code change.

Run `python integrations/wallet-backend/replay/classify.py --compare old.wasm candidate.wasm` on your own builds. The checker reads module specifications without executing the supplied contracts. It flags changes for review and never approves a release. [Prerequisites and public reproduction](integrations/wallet-backend/replay/README.md).

## Reproduce the wallet-backend result

[Open Upstream replay](https://supercoolkayy.github.io/recount/#upstream) and choose **Rebuild index** to see what the opening balance changes. We ran [Stellar’s own SEP-41 processor](https://github.com/stellar/wallet-backend/blob/eea2871d4207b3496fd1d729df3b7bea7a3c9ff5/internal/services/sep41/processor.go) twice on the same 197 historical HITZ ledgers. In one database, the sender started at zero. In the other, the sender started with the amount recorded before the first transfer. The processor wrote its results to PostgreSQL. Recount read the committed balances without supplying the expected closing amounts.

| Case | Processor result for sender | Closing storage | Decision |
| --- | ---: | ---: | --- |
| Testnet legacy credit | −35 | 65 | REVIEW |
| Testnet standard credit | 65 | 65 | MATCH |
| HITZ from zero, raw units | −88,425,026,799,475 | 895,464,242,420,347 | REVIEW |
| HITZ from opening storage, raw units | 895,464,242,420,347 | 895,464,242,420,347 | MATCH |

The two HITZ runs differ by exactly **983,889,269,219,822 raw units**, the opening balance. The browser shows the zero-start result and computes the rebuild locally. [Repeat all four database runs](integrations/wallet-backend/replay/README.md#optional-postgresql-persistence-test) or inspect the [automated checks](https://github.com/Supercoolkayy/recount/actions/workflows/replay.yml). Neither match authorizes a release because the snapshots are controlled experiments.

Run `node integrations/wallet-backend/replay/check.cjs` to check the saved processor output offline. [Rebuild it in Go](integrations/wallet-backend/replay/README.md) or [inspect the inputs and results](integrations/wallet-backend/replay/results.json). The replay supplies the tracked contract set directly. It does not test classification, a full backfill or a live wallet API. The **Gravity HITZ** case retains the [previously reported values](https://github.com/stellar/wallet-backend/issues/824) for comparison.

## Check an operator’s report

1. Select an original case and open **Records → Request wallet report**. Recount prepares a file with the ledger, hash, token, code version and touched accounts. It leaves the balances blank.
2. A wallet operator can fill the request from independently collected balances or use the [read-only PostgreSQL adapter](integrations/wallet-backend/README.md) against a frozen Stellar wallet-backend snapshot.
3. Use **Import file** on the same case to compare the returned report. **Export** shows both the arithmetic decision and the release check.

**A match alone cannot clear a release.** An operator must declare the source, snapshot, capture time, ledger and hash. Recount validates the fields and scope. It cannot authenticate the operator or detect a deliberately mislabeled snapshot. Confirm the origin through your own trusted process. Every example and local rebuild stays blocked.

### Require a trusted signature in GitHub Actions

The [Recount Action](action.yml) verifies an operator’s detached Ed25519 signature over the case and report against an independently approved key and case hash. A signature alone cannot clear a mismatch, gap or missing declaration. The action emits a decision and reason without logging accounts or balances. [Install the release check](engine/SIGNED.md) or run `node engine/signed.test.cjs` with ephemeral keys. This check is separate from the browser’s declaration check. Teams must still trust the signer and choose the right ledger.

## Follow the missed credit

**Open app → Missed credit → See activity → Rebuild index**

1. Visit [Recount](https://supercoolkayy.github.io/recount/) and choose **Open app**. The **Missed credit** example opens with the sender selected. Compare the Stellar ledger with the wallet report. The recipient already agrees at 35.
2. Choose **See activity**. The old contract called the first credit `mint_event`. Our simulated index recognized `mint`, so it missed the credit. It counted the two payments after the upgrade.
3. Return to the comparison and choose **Rebuild index**. Recount reads the old event under the earlier contract version and replays both payments. The local report now matches storage for both holders. No funds move.
4. Open **Records** to inspect the original transactions. Choose **Export → Review JSON** for the findings or **Export → Original case** for the rerunnable inputs. After a simulation, **Save changes** downloads the altered case separately.

Choose **Watch video** on the home page for a 48-second walkthrough narrated by Recount’s creator. Captions are visible throughout. For offline playback, keep `docs/walkthrough.mp4` beside `docs/index.html`. The comparison works without the video.

**What is real?** Both contracts, upgrades, token events, state changes and 12 public receipts are Stellar Testnet records. The wallet counter is our simulation in [make_cases.py](tools/make_cases.py). The contracts use valueless units and a deliberately small interface. We never edited a production index or queried a customer’s wallet.

## Challenge the result

- In **Missed credit**, choose **Change inputs → Edit reported balance → One unit short → Run comparison**. The report shows 64. A missed opening credit cannot explain that difference, so Recount withholds a proposed value.
- Choose **Change inputs → Remove a payment event**. Storage still changes on both sides of the payment. Recount flags an event mismatch.
- Use the case selector to open **Standard credit**. This contract called the first credit `mint`, so the report already matches. Choose **Change inputs → Remove a ledger**. The totals stay the same, but the missing record blocks a pass.

## How to run

For a wallet or indexer release, start with the [browser demo](https://supercoolkayy.github.io/recount/) or open `docs/index.html` directly after cloning. The comparison runs locally. No wallet, account, server, environment variables or packages are required.

For a repeatable offline demo, run this one command from the repository root with Node.js 22 or later.

```sh
node demo.cjs
```

It checks seven scenarios on two real Testnet upgrades, including local variations. For a release pipeline, use `node engine/audit.cjs --ci my-case.json`. With a separate operator report, use `node integrations/wallet-backend/check.cjs my-case.json report.json`. Only a complete match with a valid operator declaration passes.

| CLI case | Decision | Why |
|---|---|---|
| Legacy mint | REVIEW | In **Missed credit**, the sender’s −35 fits a missing opening credit of 100. Storage shows 65. |
| Rebuilt index | MATCH | A local replay carries the opening credit into the new version. |
| Standard mint | MATCH | In **Standard credit**, the index counts the first credit. |
| Missed payment | REVIEW | The last transfer of 10 is missing from the wallet totals. Both holders are wrong even though their sum is right. |
| One unit short | REVIEW | A report of 64 cannot be explained by starting at zero. No replacement is proposed. |
| Missing transfer event | DIVERGENCE | The payment changes storage without a matching event in the altered copy. |
| Missing ledger | INCOMPLETE | The standard report stays the same, but the interval is no longer complete. |

## Verify from a clean checkout

Use Node.js 22+ and Python 3.11+. No npm or pip install is needed for these checks.

```sh
git clone https://github.com/Supercoolkayy/recount.git
cd recount
node engine/audit.cjs evidence/legacy.json
node engine/audit.cjs evidence/standard.json
node integrations/wallet-backend/replay/check.cjs
python tools/verify.py --bundles
```

The first command inside the project returns `REVIEW` with a single suggested value, conditional on the original report. The second returns `MATCH`. Adding `--ci` to either command returns 1 because both examples use simulated reports. The Python verifier recomputes the two projections from compressed ledger metadata independently of the JavaScript engine. Run `python tools/verify.py --refetch --bundles` while the original ledgers are still available. [Verification details](tools/VERIFY.md)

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

Use the [collector instructions](tools/from_rpc.md) to pin your network, contract, decimals and ledger range. Ask the index operator for totals at that exact ledger in raw integer strings. Choose **Open app → Import file** and drop a JSON file or select **Paste JSON instead → Check input**. You can also run `node engine/audit.cjs --ci my-case.json`. An index report alone can be applied to the selected case. The engine rejects conflicting token, precision, network or ledger metadata. Missing coverage cannot produce a clean pass.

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
node engine/benchmark.test.cjs
node engine/signed.test.cjs
node web/scenarios.test.cjs
python -m unittest discover -s tools -p "test_*.py"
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

## Credits and licenses

Built for Stellar Hacks Full Orbit. Source code is available under the [MIT license](LICENSE). The bundled [Inter font](web/Inter.woff2) by The Inter Project Authors is distributed under the [SIL Open Font License 1.1](web/LICENSE-Inter.txt).

The [homepage illustration](web/receipts.webp) depicts the example comparison. For transaction evidence, see the [Testnet manifest](evidence/testnet/run.json) and [archived records](evidence/testnet/).

