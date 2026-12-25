# Verify the two Testnet upgrades

From the Recount root, run these checks with Python 3.11 or newer. They need only the standard library. No wallet, SDK, credentials or network connection are needed for the first three commands.

    python tools/verify.py --bundles
    python tools/verify.py --json
    python -m unittest discover -s tools -p test_verify.py -v

This additional check compares the archive to a fresh read of the public Testnet RPC.

    python tools/verify.py --refetch --bundles

This last command uses only getNetwork and getLedgers. A future reset, expired history or provider outage may prevent a fresh check. A nonzero exit means the requested verification did not complete successfully. Never silently replace a failed remote check with a successful offline result.

## Expected result

The recorded run spans ledgers 6,429,241 through 6,429,252. Two Wasm uploads and two sequences of five transactions generated 12 successful receipts. Each case deployed a fresh contract, credited 100 raw test units, changed code at the same address and transferred 25 then 10 units.

| First event | Sender in storage | Recipient in storage | Simulated sender using only standard names | Gap |
| --- | ---: | ---: | ---: | ---: |
| mint_event | 65 | 35 | −35 | 100 |
| mint | 65 | 35 | 65 | 0 |

The contracts and events are real Testnet activity. The projected balances come from a deliberately limited local counter. These numbers describe test units. The check makes no claims about any live wallet.

## What is checked

1. Read the receipt manifest and each compressed [getLedgers](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getLedgers) JSON object in evidence/testnet. Check linked headers, monotonic close times, unique receipts, execution order and success status.
2. Compare the SHA-256 hashes of contract/legacy.wasm and contract/current.wasm with the upload bytes in the administrator’s transaction sets and with the executable changes at both contract addresses.
3. Check the contract’s own mint, upgrade and transfer events. Follow the instance and persistent balance records from creation through both transfers. Require each prior state to match its previous write, including the modification ledger. Reject an unexpected write to either contract.
4. Compute the standard-name projection independently of the JavaScript engine. With --bundles, compare evidence/legacy.json and evidence/standard.json against the source headers, operations, event streams, version rules and both projected holder totals.

The optional remote comparison checks the headers, transaction sets, ordered transaction IDs and selected processing records. Nodes can report different diagnostic timers and enumerate independent storage entries in different orders. The comparison drops diagnostic_events and compares each operation's complete storage changes as a multiset. It retains duplicate entries, transition types, amounts, event order, operation order and transaction order.

## Scope

Use --evidence DIR to check a fresh run of this exact two-case experiment with its own run.json and numbered ledger files. Add --bundles DIR to compare freshly generated compact inputs. Without an explicit directory, --bundles checks the two packaged cases. The verifier is deliberately specific to the fixture and amounts above.

The offline check establishes consistency with a supplied archive and build. It trusts the RPC’s decoded metadata. It does not authenticate the signed envelope of every transaction or validate Stellar consensus. The remote mode checks the same public provider again while the original data is still available.
