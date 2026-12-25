# Capture an operator’s own case

Run these commands from the project root with Python 3.11+ and Node.js 22+. No packages, wallet or wallet keys are required. Keep `tools/verify.py` beside the collector. The output goes to stdout unless you specify a new JSON filename in the working directory. Existing files are never replaced.

## Rebuild the recorded legacy upgrade

```sh
python tools/from_rpc.py --profile evidence/legacy.json --report evidence/legacy.json --opening-profile evidence/legacy.json --output fresh.json
node engine/audit.cjs fresh.json
```

This reads the stored rule sets and the original simulated report. It **re-fetches the actual ledger data** through Stellar Testnet RPC. The first captured deployment’s upgrade and two transfers occupy ledgers 6,429,245 through 6,429,247. The optional opening profile adds the preceding seed ledger, 6,429,244. Expect `REVIEW` with sender −35 in the local counter, 65 in storage and 35 for the recipient. None of these values came from a live wallet.

If RPC retention has expired, use the original raw compressed ledger archive. This variant stays offline and reads individual `N.json.gz` files for the selected interval.

```sh
python tools/from_rpc.py --archive evidence/testnet --profile evidence/legacy.json --report evidence/legacy.json --opening-profile evidence/legacy.json --output replay.json
node engine/audit.cjs replay.json
python tools/verify.py --bundles
```

Replace all three references to `legacy.json` with `standard.json` for the healthy control. Expect `MATCH`. Drop `--opening-profile` and its argument for the post-upgrade window alone. Dropping `--report` and its argument explicitly withholds the comparison. A successful capture without a report should give `NO_COMPLETE_REPORT` if the event arithmetic reconciles.

## Prepare a new case

1. Make a small JSON profile. This example describes Recount’s real legacy demonstration. Replace the values with the network, contract, raw token precision, upgrade ledger and final ledger you intend to inspect.

```json
{
  "network": "stellar:testnet",
  "token": "CAQVQGGZY7UEXAPHP5FC6A4K6J2G5VQYKCU3BETEKYR2XDQXVHC3B7AZ",
  "decimals": 0,
  "start": 6429245,
  "end": 6429247
}
```

2. Save as `scope.json` and collect the interval. A non-upgrade interval can start earlier or later if every operation uses the same code version. Keep any deployment outside the range. The two windows together may span at most 500 ledgers.

```sh
python tools/from_rpc.py --profile scope.json --output inspected.json
node engine/audit.cjs inspected.json
```

3. Check the generated profile against the operator’s release notes, transaction IDs and an independent source of ledger hashes. The collector fills missing values for code versions, boundary hashes and ordered receipts from the selected records. This binds subsequent runs to the same observed scope. It cannot independently verify the initial source. When you pass a complete profile or a prior output as `--profile`, the collector checks all supplied pins. [An existing Mainnet profile](../engine/v2.json) illustrates the explicit form.

4. Ask the index operator for a matching end-of-ledger report. Follow [the historical format](../engine/report.json). The required fields are `source`, `network`, `token`, `end`, `lastHash`, `decimals`, `units` set to `raw`, and `balances`. Supply exact integer strings keyed by every touched address. Avoid latest-state queries for old ledgers. Save the report locally as `index.json`.

```sh
python tools/from_rpc.py --profile inspected.json --report index.json --output compared.json
node engine/audit.cjs --ci compared.json
```

5. Optionally add `--opening-profile prior.json` with a second profile for the old code version. Its final ledger must immediately precede the upgrade. Declare reviewed mappings such as `"aliases": {"mint_event": "mint"}` only when the earlier implementation really used those meanings. An existing complete case file can also supply `opening.profile`. The engine checks continuity across both intervals.

## Limits

Only [getNetwork](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getNetwork) and [getLedgers](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getLedgers) requests go to the fixed hosts `soroban-testnet.stellar.org` for Testnet and `archive-rpc.lightsail.network` for Mainnet (`stellar:pubnet`). The collector checks the network passphrase and rejects redirects. Public RPC requests include the selected ledger numbers. Profile files, reports and holder data stay local. Treat the generated JSON as sensitive if your input includes private index totals.

The collector expects ledger metadata v2, transaction metadata v4 and contract-instance pre-state and updates in every selected operation. It excludes foreign-contract state, rejects unsupported selected changes and stops if the target has an eviction in the interval. Observation-only profiles and standalone code witnesses are outside this collector’s scope. An offline archive cannot independently establish its network or authenticity. Confirm origin and chain coverage before relying on a result. The [engine notes](../engine/README.md) cover supported event and storage formats and exit codes.
