# Compare a wallet-backend snapshot

Use this adapter when a Stellar token team and a wallet operator want to compare stored balances **at the same closed ledger**. A request contains the exact scope and the affected addresses. The operator supplies their own balances. This is a read-only check on the index. It never signs a transaction or updates a wallet.

## Try it without database access

From the repository root, run `node integrations/wallet-backend/replay/check.cjs`. It compares three saved outputs from the [pinned SEP-41 processor](replay/README.md) with the corresponding ledger records. The browser’s **Upstream replay** case shows the historical HITZ comparison. **Records** links back to the evidence.

The processor ran in isolation with selected contracts and a zero starting counter. The setting reproduces the specific failure mode under investigation. It bypasses automatic token classification, persistence, and serving. None of the included reports represents a new query of a production wallet.

## Request balances

In an original case choose **Records → Request wallet report → Download template** or use Node.js 22+.

```sh
node integrations/wallet-backend/request.cjs my-case.json request.json
```

Only share requests that you have permission to disclose. The request lists the network, contract, code version, closing ledger, hash, precision and addresses. All balance fields are blank. No transaction histories, expected answers or credentials are included. Observation-only records and edited cases cannot be used to request an operator export.

## Export from PostgreSQL

The optional adapter targets the [wallet-backend schema at eea2871](https://github.com/stellar/wallet-backend/tree/eea2871d4207b3496fd1d729df3b7bea7a3c9ff5/internal/db/migrations). Use Python 3.11+ in a virtual environment and a read-only PostgreSQL role. Configure libpq through your own connection service or PostgreSQL environment. Keep secrets out of the command line, request and report.

1. Use a frozen database snapshot with SEP41 fully classified and migrated. Check that the database belongs to the requested network. Verify the closing hash at that ledger from a trusted ledger source. The database cursors carry ledger numbers, so the operator must supply the network and hash independently.
2. Set `NETWORK` to `stellar:pubnet` or `stellar:testnet` and `CLOSING_HASH` to the verified lowercase hex value. The following shell example omits the attestation for an initial inspection.

```sh
python -m pip install -r integrations/wallet-backend/requirements.txt
python integrations/wallet-backend/export.py request.json preview.json \
  --network "$NETWORK" --ledger-hash "$CLOSING_HASH"
node integrations/wallet-backend/check.cjs my-case.json preview.json
```

3. After verifying the source and totals, the operator can explicitly declare that this is an export of the specified wallet snapshot. Run against the same frozen snapshot and inspect the final export before sharing it.

```sh
python integrations/wallet-backend/export.py request.json operator.json \
  --network "$NETWORK" --ledger-hash "$CLOSING_HASH" --attest
node integrations/wallet-backend/check.cjs my-case.json operator.json
```

4. Choose **Import file** on the original browser case to use the attested report. For a different backend, fill the template with quoted raw integer strings, a system name, a snapshot identifier and UTC capture time. Leave all scope fields unchanged. Only the operator can confirm the source and set `attested` to true. An unconfirmed preview can be inspected with the CLI.

The exporter reads in one repeatable-read, read-only transaction. Both ingestion cursors must equal the requested ledger. It checks token classification, contract code, precision, per-holder ledger numbers and complete coverage. Missing rows are ambiguous because the backend can prune zero balances. Recount stops instead of assuming zero. The exporter handles up to 10,000 requested addresses. A snapshot digest identifies the transaction view and does not authenticate the operator or the report.

## Interpret the decision

A complete `MATCH` with an operator declaration exits 0. Disagreement, missing operator confirmation and simulated data exit 1. Invalid or unsupported evidence exits 2. Authenticate the report through your existing trusted channel before relying on a pass. The result concerns stored balances for the requested accounts. Hidden-token filters, presentation, unrelated holders and events outside the window are beyond its scope. See the [engine notes](../../engine/README.md).

## Reproduce the database test

Use a **new disposable local PostgreSQL database only**. The test creates six tables from six upstream migration files plus their supporting function, inserts controlled rows and checks rejection cases. It also loads the isolated HITZ processor output into the test schema and reads it back through the adapter. It never attests test data. A fresh run needs a fresh database.

With `PGHOST=127.0.0.1` and the other libpq settings pointing to this empty test database, run the following from the repository root. Supply the location of a Git checkout containing the pinned wallet-backend revision.

```sh
python integrations/wallet-backend/test_postgres.py /path/to/wallet-backend
```

The integration was exercised with PostgreSQL 17.12. It checks both cursors, migration status, network, ledger hash, code hash, missing holders, future rows, two equal-sum discrepancies and the historical HITZ result. The test imports processor results into the scratch schema explicitly. It does not run the upstream ingestion service.
