# Recount checks

Recount compares three quantities for each holder touched during a selected interval. It reads the stored balance immediately before the first write, sums the holder’s net token events, and checks the resulting total against closing storage and a supplied index report. A holder who spends 35 after starting with 100 has a negative event sum and still owns 65.

## Run from the project root

Use Node.js 22 or newer. The engine needs no installed packages, account, network access or signing keys.

```sh
node engine/recount.test.cjs
node engine/audit.cjs evidence/legacy.json
node engine/audit.cjs --ci evidence/standard.json
node engine/audit.cjs engine/snapshot.json engine/v2.json engine/report.json
node engine/audit.cjs --early
node engine/audit.cjs engine/control/controlA.json engine/control/controlA.profile.json
node engine/audit.cjs engine/control/controlB.json engine/control/controlB.profile.json
```

The first two case files contain real Testnet ledger extracts. Their index reports are local simulations of a reader that recognizes standard event names. Both contracts end with 65 units for the sender and 35 for the receiver. Only the legacy example projects −35 for the sender. Its first event was named `mint_event`. The newer event name is `mint`.

The CLI defaults to the historical HITZ comparison. It prints JSON unless help was requested. Use `-` in place of a bundle path to read a single UTF-8 bundle from standard input.

**`MATCH` checks arithmetic. `gate.pass` also requires an operator declaration.** All shipped examples block release, including the standard Testnet case above. Its arithmetic matches but its index is simulated, so `--ci` exits 1.

| Exit | With `--ci` | Without `--ci` |
| --- | --- | --- |
| 0 | A complete match and an in-scope, operator-attested export. | Any completed analysis. |
| 1 | An unresolved finding, missing totals, simulation or absent or invalid declaration. | Unused. |
| 2 | Invalid input, conflicting report scope or incomplete evidence. | Same. |

The JSON `gate` object contains `pass`, `code` and `reason`. Its code always reflects CI policy.

| Result | Meaning | Action |
| --- | --- | --- |
| `MATCH` | Every supplied holder total agrees and the touched set is fully covered. | Check `gate` and verify the source independently. |
| `REVIEW` | Event movements reconcile but at least one reported balance differs. | Inspect each holder’s finding before deciding what to do. |
| `DIVERGENCE` | A net event change differs from a storage change in at least one operation. | Investigate the first nonzero residual in the timeline. |
| `NO_COMPLETE_REPORT` | Arithmetic reconciles, but some or all reported totals are missing. | Obtain an export for the same closing ledger. |
| `INCOMPLETE` | An input or continuity check failed, or the adapter cannot interpret the evidence. | Investigate the reason and rebuild the extract. |

A proposed value is a read-only candidate for review. The engine supplies candidates only if **every** mismatching holder’s reported value equals that holder’s post-upgrade event sum from zero and the stored opening was nonzero. Other explanations remain possible. A single unexplained mismatch, partial report or missing event with a detectable residual blocks the entire candidate set. No command updates an index, a wallet or blockchain state.

## Bring a different case

Use [the standard Testnet bundle](../evidence/standard.json) as a complete example. Either pass one UTF-8 JSON file containing `{data, profile, report}` with an optional `opening` or pass two or three files in the order `data.json profile.json [report.json]`. Only the single-file form carries an adjacent opening interval.

- **Data** contains the network, token and consecutive ledger window. Include ledgers even when no selected transaction occurred. Each ledger needs its sequence, hash, previous hash in `prior`, Unix timestamp in seconds, total transaction count in `transactions`, and ordered `records`. Each selected record carries the successful transaction ID, zero-based index and operations with token events and relevant contract-data changes. An optional `fetched` time uses UTC ISO 8601.
- **Profile** pins the network, contract, Wasm hash in `version`, decimals, start and end ledgers, first and last hashes, and every selected transaction ID in order in `receipts`. Pin `previousVersion` for an upgrade at the first ledger. Use only independently reviewed event aliases and neutral labels specific to that version. Standard event names and the Balance key cannot be made neutral.
- **Report** follows [report.json](report.json). It must identify the producer, network, token, precision, final ledger and ledger hash. Use `units` equal to `raw` and a map of holder addresses to canonical signed integer strings in `balances`. Supply every touched holder and no others. Use an explicit `null` for arithmetic-only checks. Never substitute a current API total for a historical one.
- **Opening** is a separate bundle with a null report from the immediately preceding contract version. Its ledgers must meet the main interval with no gap. Recount verifies hash linkage, contract identity, code lineage, modification sequences and touched balances across the boundary. The independent historical HITZ witness selected by `--early` has a gap, so it cannot serve as an opening bundle.

For application code use `Recount.review(Recount.parseJSON(text))`. The same source exports a CommonJS module and a browser global when loaded as a classic script. Catch parse errors. Render returned strings as text. The strict parser rejects duplicate fields including escaped equivalents, unsafe numeric literals and excessively nested input. The CLI accepts files up to 16 MiB. Direct `examine(data, profile, balances)` accepts an already validated balance map and skips report metadata checks, so use `review` for external input.

## Check a wallet export

Start from original ledger evidence. Generate a blank, scoped request with `node integrations/wallet-backend/request.cjs case.json request.json`. Obtain the balances from one read-only snapshot of the wallet index at the exact closing ledger. Never fill them from Recount's computed balances. An absent row cannot establish zero.

Return a standalone report with the request's network, token, version, end, lastHash, decimals and raw units. The release check requires the exact closing code hash in `version`. Older reports without a version remain readable for arithmetic only. Name the producer in `source` and supply an integer string for each requested address. Fill `report.provenance` as follows.

| Field | Operator declaration |
| --- | --- |
| `kind` | Exactly `operator-export`. |
| `system`, `snapshot` | Identify the actual index service and the exact database snapshot. Use nonempty, trimmed labels of up to 160 characters each. Keep credentials out of labels. |
| `ledger`, `ledgerHash` | Independently check the snapshot position and network. The values must match `end` and `lastHash`. |
| `capturedAt` | Actual UTC capture time in ISO 8601 with `Z` or `+00:00`, at or after ledger close and no later than the checking machine's clock. |
| `attested` | Boolean `true` only when the operator confirms the totals came from that snapshot. |

Run `node integrations/wallet-backend/check.cjs case.json report.json`. This command replaces only the comparison in memory and exits with `gate.code`. A saved simulation remains a simulation. An isolated replay, historical reproduction or local index rebuild can demonstrate arithmetic but cannot supply an operator declaration.

In code, `Recount.checkProvenance(report, data, profile)` checks the declaration and report scope. It does not replay receipts or establish complete coverage. Use `Recount.review(bundle).gate.pass` for the full check.

**Trust boundary.** The declaration is self-attested. Recount checks consistency and rejects marked simulations. It cannot authenticate an operator, detect a deliberately relabeled export or establish that the selected ledger is current. Verify the operator, delivery channel, expected ledger and case independently before relying on this check.

## Scope and provenance

Supported cases use persistent `[Balance, address]` signed i128 entries with nonnegative values, standard G or C participants, and integer token movement events. The regular adapter expects a contract-instance pre-state and update on operations that change balances. The two observation-only examples use a later instance lookup whose last change predates their window. They can compare event arithmetic only. Arbitrary storage schemes, fee logic, derived balances, restored or removed keys and unsupported event formats require separate review.

The tool checks consistency within a supplied extract. A party controlling the profile and extract could change both. Report source text provides attribution only. Verify the original receipts and code independently, for example with `python tools/verify.py --bundles` for the supplied Testnet recordings. Offsetting omissions inside a single operation may have no net residual. Untouched holders and changes outside the selected range are outside the result.

The [HITZ issuer report](https://github.com/skyhitz/hitz-gravity/issues/3) and [tolgayayci’s reproduction](https://github.com/stellar/wallet-backend/issues/824) motivated the historical fixture. The reported totals come from the latter. The ledger extracts use public [getLedgers](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getLedgers) metadata. SolvBTC and xSolvBTC were checked over one shared 60-ledger interval, with version witnesses from [getLedgerEntries](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getLedgerEntries). Neither comparison includes a wallet report. Negative event sums alone establish no wallet incident.
