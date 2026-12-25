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

## Check a contract upgrade before deployment

Both historical HITZ modules passed the pinned backend’s [SEP-41 function signature check](https://github.com/stellar/wallet-backend/blob/eea2871d4207b3496fd1d729df3b7bea7a3c9ff5/internal/services/sep41/validator.go). Their declared first event topics changed from `mint_event`, `transfer_event`, `burn_event` and `approve_event` to `mint`, `transfer`, `burn` and `approve`. This explains why a wallet team should check opening balances even when both modules qualify for indexing. The two deliberately minimal Testnet modules failed the signature check as expected.

To screen your own compiled Wasm pair, use the Go and Python setup above. The command reads files locally and skips Stellar RPC. Git and Go can still fetch dependencies unless you provide a pinned checkout and a populated Go cache.

    python integrations/wallet-backend/replay/classify.py --compare old.wasm candidate.wasm

With `--compare`, exit 1 requests review if either module fails the signature check, either declares no recognized balance prefix, or the set of recognized prefixes changes. The prefixes checked are `mint`, `transfer`, `burn` and `clawback`. Exit 2 means verification could not complete. Exit 0 only means those warnings were absent. First topics omit event payloads and dynamic emissions. A contract can omit event declarations or emit different events at runtime. Always compare actual receipts and contract storage. No static check approves release.

To reproduce the archived HITZ result, run without `--compare`.

    python integrations/wallet-backend/replay/classify.py

The command takes the two expected SHA-256 hashes from the recorded executable update at ledger 65,293,237. It retrieves the earlier module from a restoration at ledger 65,292,464 and the replacement from an upload at 65,290,884 via read-only Mainnet archive RPC. The upload predates the change of active code. The script verifies transaction IDs, success, code hashes and both local Testnet control hashes. A temporary Go overlay calls upstream `ExtractSpec` and `Validator.Match`. Modules are compiled for inspection without instantiation or invocation. The temporary directory is removed after the test.

Exit 0 in historical mode means the results reproduced classification.json, including its review warnings. The file contains hashes, receipt references and interface findings. No HITZ binaries are distributed. The offline check.cjs command checks these recorded findings against local evidence without downloading the modules. Both modes support `--upstream PATH` and `--out NEW-FILE.json`. Specifying an output file saves the new analysis and skips comparison to classification.json.

## Optional PostgreSQL persistence test

The ordinary replay stops at staged deltas. For an independent database round trip, run the following as an unprivileged user with Git, Go, Node, Python and the PostgreSQL **server** binaries installed. On Ubuntu the binaries come from the postgresql package. Use a virtual environment for pip.

    python -m pip install -r tools/requirements.txt -r integrations/wallet-backend/requirements.txt
    python integrations/wallet-backend/replay/fresh_pg.py --pg-bin "$(pg_config --bindir)"

On Windows, pass the full path to the folder containing initdb.exe and pg_ctl.exe as --pg-bin. Add --upstream PATH if a clean checkout of the pinned commit is already available. Do not supply database credentials. The script ignores inherited PostgreSQL settings and accepts no database URL. It launches its own temporary cluster bound to 127.0.0.1 on an ephemeral port. It uses a random role, SCRAM authentication and four new databases. Databases and intermediate exports are discarded when the test exits.

1. The script reads seven upstream migration sections directly from the pinned Git commit. It creates the ingestion, token, protocol, balance and allowance schema in each empty database. Classification, metadata and ingestion cursors are controlled fixtures. The contract UUID follows the same UUIDv5 derivation as upstream.
2. A second Go test overlay feeds the same recorded events through ProcessLedger. It calls [PersistCurrentState](https://github.com/stellar/wallet-backend/blob/eea2871d4207b3496fd1d729df3b7bea7a3c9ff5/internal/services/sep41/processor.go) with pgx and the real upstream balance and allowance models. This exercises BatchApplyDeltas and the expiration sweep. No projected closing amounts are inserted during setup.
3. Three databases start with empty balance tables. A fourth starts with only the HITZ sender’s first recorded pre-transfer balance, 983889269219822 raw units, last modified at ledger 65,292,601. That amount enters through the upstream balance model. Both HITZ runs process exactly the same events.
4. After the writes commit, the read-only export.py command reads each snapshot. The check.cjs command compares those rows with contract storage. Expect REVIEW for legacy and unseeded HITZ, and MATCH for standard and preseeded HITZ. All four results withhold release because no operator has attested to the data.

## Limits

The processor and database experiments explicitly mark each address as tracked. The separate signature check establishes whether the pinned validator would match the supplied modules. It does not run automatic contract discovery, metadata enrichment, a wallet client, the full ingestion pipeline or a GraphQL service. These tests cannot establish a real operator’s opening balances, deployment history or customer-facing display. A separate operator export is required to validate an actual index.
