# Run Stellar’s SEP-41 processor on the recorded events

This integration calls the original [ProcessLedger](https://github.com/stellar/wallet-backend/blob/eea2871d4207b3496fd1d729df3b7bea7a3c9ff5/internal/services/sep41/processor.go) from stellar/wallet-backend at commit `eea2871d4207b3496fd1d729df3b7bea7a3c9ff5`. It independently checks how the event processor treats the two Testnet contracts and the historical HITZ transactions. The experiment intentionally starts the processor’s staged balance deltas at zero.

| Replay | Inclusive ledger range | Projected sender | Stored sender | Recipient | Recount |
| --- | --- | ---: | ---: | ---: | --- |
| Testnet legacy mint_event | 6,429,244–6,429,247 | −35 | 65 | 35 | REVIEW |
| Testnet standard mint | 6,429,249–6,429,252 | 65 | 65 | 35 | MATCH |
| Mainnet HITZ | 65,293,237–65,293,433 | −88,425,026,799,475 | 895,464,242,420,347 | 88,425,026,799,475 | REVIEW |

All numbers are raw integer units. HITZ has seven decimal places. The recipient’s staged total agrees with storage in all three cases. Testnet ledgers before each seed had no related balance changes. The historical replay starts at the upgrade, so it cannot establish what a full backfill from deployment would produce. [The original HITZ investigation](https://github.com/stellar/wallet-backend/issues/824) supplied the transaction references and the comparison for that case.

## Check the saved output offline

Run these commands from the Recount root with Node.js 22 or newer. The second command writes a new report file and refuses to overwrite an existing one.

    node integrations/wallet-backend/replay/check.cjs
    node integrations/wallet-backend/replay/check.cjs --export legacy legacy-replay.json
    node integrations/wallet-backend/check.cjs evidence/legacy.json legacy-replay.json

The first command checks results.json through Recount and compares the amounts with the existing reports. It also requires that every isolated replay fail the release gate. The third command intentionally exits 1 because the legacy amounts differ. Exporting the standard case produces a MATCH but still cannot approve release. Use `--export standard` or `--export hitz` to select the other reports.

## Rebuild the results with upstream Go

Use Git, Go 1.25.9 or newer, Python 3.11 and the Stellar Python SDK pinned in tools/requirements.txt. A first run fetches the pinned repository and Go modules and may take several minutes. Use a disposable virtual environment if needed.

    python -m pip install -r tools/requirements.txt
    python integrations/wallet-backend/replay/replay.py

The command compares all three newly calculated reports against results.json. To use an existing clean checkout at the exact commit, pass `--upstream PATH`. To save fresh output instead of comparing it, pass `--out NEW-FILE.json`. Neither option changes the checkout. The script uses a Go build overlay to add a single test file at compile time. It runs only TestRecountRecordedEvents with the test result cache disabled and Go module updates prohibited.

1. Python reads all 12 recorded target events in events.json. They came from binary Testnet getTransaction result metadata and Mainnet getLedgers metadata at the transaction positions in the bundled evidence. Each key is a transaction hash. Each value is a list of base64 ContractEvent XDR payloads in operation order.
2. The Stellar Python SDK converts the matching JSON event from Recount back to XDR. Byte equality is mandatory, including the original nonstandard topic, code upgrade and pool registration. The adapter supplies no balances, storage changes, correction proposals or expected answers to Go.
3. The Stellar Go SDK decodes the recorded bytes. The test adds the contract to ProtocolContracts, invokes the unmodified SEP-41 processor once per ledger in current-state mode, and reads the internal stagedBalanceDelta map. Empty ledgers are included.
4. The resulting deltas become decimal strings indexed by holder in results.json. The provenance is recorded as isolated-replay with attested set to false.

## Optional public source check

    python integrations/wallet-backend/replay/verify_receipts.py

This reads the original event bytes from [Stellar Testnet](https://soroban-testnet.stellar.org/) and [the Mainnet archive RPC](https://archive-rpc.lightsail.network/). It compares each event with the pinned input and fails if a provider no longer serves a transaction. Stellar Testnet history can expire or reset. The checked-in replay does not need these RPCs.

## Limits

We explicitly mark each address as tracked in the test harness. The Testnet contracts demonstrate a specific event behavior and do not implement a complete SEP-41 interface. No upstream validator, live wallet, account database, persistence layer or GraphQL service is exercised. Staged totals represent the effect of these recorded events starting from zero. They cannot establish a real operator’s opening balances, deployment history or customer-facing display. A separate operator export is required to validate an actual index.
