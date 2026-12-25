# What does checking the events add?

In these controlled examples, matching each holder to the closing storage detected all four report faults. Checking the ledger sequence and each operation also flagged three evidence faults while all closing balances still agreed. **Recount missed an alteration that preserved each holder’s net movement within a single operation.**

Run from the project root with Node.js 22 or newer. The first command prints the complete JSON result. The last command feeds a deliberately faulty example to the auditor and should return `REVIEW` with exit code 1.

```sh
node engine/benchmark.cjs
node engine/benchmark.test.cjs
node engine/benchmark.cjs --example missedPayment standard | node engine/audit.cjs --ci -
```

Use any scenario ID below with `legacy`, `standard` or `hitz`. The browser uses the same functions, `RecountBenchmark.run(cases)` and `RecountBenchmark.example(cases, id, windowId)`. All examples are simulations and cannot clear a release check.

## Results by fault type

A check earns one mark per row only when it raises an alert in **all three** comparison windows. The Testnet contracts use the same payment amounts. Repeating the scenario across them does not give it extra weight. Every method also checks report scope and holder coverage. This common guard accounts for the marks in the missing-holder row.

| Controlled change | Any negative | Total differs | Holder differs | Recount |
| --- | :---: | :---: | :---: | :---: |
| `zeroStart` ignores the opening credit | ✓ | ✓ | ✓ | ✓ |
| `missedCredit` omits only the recipient’s final credit | | ✓ | ✓ | ✓ |
| `missedPayment` omits both sides, leaving positive balances and the same total | | | ✓ | ✓ |
| `missingHolder` removes the recipient | ✓ | ✓ | ✓ | ✓ |
| `ledgerGap` omits the middle ledger | | | | ✓ |
| `missingEvent` removes the final transfer event | | | | ✓ |
| `offsetAcross` changes two amounts in separate operations with no net change over the window | | | | ✓ |
| `offsetWithin` adds one raw unit and a compensating transfer inside the same operation | | | | |
| **Fault types flagged** | **2/8** | **3/8** | **4/8** | **7/8** |

The clean controls use original ledger data and constructed reports that match the last written `Balance` entry for each holder. The comparison methods read those writes directly, independently of Recount’s replay. No method flagged any clean control. Four scenarios alter only the report and four alter only the extract. The latter leave the wallet totals correct. An evidence alert calls for investigating the extract.

The JSON separates `originals`, `clean`, `scenarios` and `observations`. The original Testnet examples contain simulated reports. HITZ uses totals transcribed from a historical reproduction. These originals are unscored. For scoring, a Recount alert is any review state other than `MATCH`. The operator declaration gate is excluded because the controlled reports have no operator.

## Where the checks stop

SolvBTC and xSolvBTC share one 60-ledger Mainnet interval and have no wallet reports. On both, the ledger gap and the two cross-operation or missing-event faults raised alerts. Neither within-operation alteration raised one. Deleting a real self-transfer from the SolvBTC extract also left no net discrepancy. These observations never contribute to the eight marks.

All five windows were available during development. There is no independent holdout sample. This is a reproducible demonstration of specific capabilities and blind spots. The counts cannot estimate real-world error rates, prevalence or production accuracy. Verify the underlying receipts separately when event authenticity matters.
