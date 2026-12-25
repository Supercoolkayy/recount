# Recount’s Testnet probe

The two modules implement a small, controlled upgrade experiment. They use valueless integer units. They do not implement a complete token standard and should never hold real assets.

Both instances start with the same V1 code. Only the event name emitted by the first credit differs. Each instance keeps its own address across the upgrade to V2. The contract stores 100 units, moves 25 and then 10 units to a second address, and finishes at 65 and 35. A reader restricted to standard event names misses the legacy credit and projects −35 for the sender. That negative number is a computed projection. No wallet service was queried.

| Case | First topic | Sender from standard event names | Sender in storage | Receiver in storage |
| --- | --- | ---: | ---: | ---: |
| [Legacy upgrade](https://horizon-testnet.stellar.org/transactions/c66f8555322413602d78e4840d155e4cbfdb3a636a26836f4d94922c92c08c14) | `mint_event` | −35 | 65 | 35 |
| [Control upgrade](https://horizon-testnet.stellar.org/transactions/a5609cab21321dd6a2b2e021eda24a31eab8e98de5d07f3c868bd034ee81df8d) | `mint` | 65 | 65 | 35 |

The [recorded run](../evidence/testnet/run.json) contains transaction hashes, WASM hashes, contract IDs and the balance reads made by the deployment client. Testnet resets can make live links unavailable. The tests below do not need a live network or signing key.

## Rebuild and test

From this directory use Python 3.11+, the Rust 1.89.0 toolchain and its `wasm32v1-none` target. The first Cargo run downloads dependencies pinned by the lockfile. The recorded builds used stable Rust 1.89.0 on Windows x86_64 MSVC, Soroban SDK 23.5.3 and no custom Rust flags.

```sh
rustup target add wasm32v1-none
python build.py
cargo test --locked --test upgrade
```

The Python command checks both recorded SHA-256 digests, compiles the crate twice and compares the bytecode to the shipped Wasm files. The current version enables the `current` Cargo feature. Rebuilt files go to the Cargo target directory. The script leaves the recorded files unchanged. Different compiler versions, host platforms or compiler options can change Wasm bytes. Investigate any discrepancy before using the artifacts.

The four integration tests load the packaged Wasm into the Soroban host. They use a real code upgrade operation in the VM and mock the authorizations locally. The tests check both event sequences, sender and receiver totals, admin and holder permissions, rollback on invalid amounts and single-use issuance. To run the VM tests alone, the native Rust toolchain suffices.

## Interface and limits

| Module | Entry point | Constraint |
| --- | --- | --- |
| V1 | `__constructor(admin: Address)` | Called once at deployment. Assigns the initial administrator. |
| V1 | `seed(to: Address, amount: i128, legacy: bool)` | Authorized by the administrator, once, with positive units. |
| V1 | `upgrade(wasm_hash: BytesN<32>)` | Administrator authorization after seeding. Replaces code at this address. |
| V2 | `send(from: Address, to: Address, amount: i128)` | Sender authorization. Parties must differ and the amount must be positive and available. |
| Both | `balance(holder: Address) -> i128` | Read-only. An absent balance returns zero. |

Persistent keys are `[Balance, holder]` with signed 128-bit values. Each successful mutation increments an instance revision to expose the old and new executable references to the metadata reader. A production token may leave its instance record unchanged on an ordinary transfer. The verifier cannot assume that every contract provides this extra version evidence.

V1 trusts the administrator to select the replacement module. The experiment upgrades to the bundled V2, which exposes neither minting nor further upgrades. The fixture omits production controls such as expiry management, governance and metadata. When evaluating another contract, review its event semantics and storage layout independently. Never infer a safe alias solely from an event name.

