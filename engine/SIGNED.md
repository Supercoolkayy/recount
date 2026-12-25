# Require a signed wallet report before release

A token team approves a specific Recount case. A wallet operator checks its own index at the closing ledger and signs a statement binding the **exact case and report files**. The release job trusts an independently pinned public key and case hash. Recount verifies the signature before interpreting the files. It also requires the normal match, complete evidence, code version and operator declaration.

Use this when you have a separate report from the [wallet-backend adapter](../integrations/wallet-backend/README.md) or an equivalent operator export. The app and `audit.cjs --ci` check the supplied declaration only. Use the signed command or Action to require a signature.

## Try the decision rules offline

Run `node engine/signed.test.cjs` from a clean checkout with Node.js 22+. It uses ephemeral keys and artificial inputs. It checks a complete signed match, edits, wrong keys, different evidence, missing accounts, a ledger gap and an undeclared operator. The positive control exists only in memory. No test data authorizes your release.

## Prepare the handoff

1. The release owner reviews a [case](../tools/from_rpc.md) independently, including network, contract code, ledger range, source receipts, closing hash and accounts. Set the top-level report to null for a new handoff. Record the exact approved file's SHA-256 as lowercase hex in trusted release settings. Do not read this pin from the candidate report or an untrusted pull request.
2. The operator uses a dedicated Ed25519 **document signing** key. Never use a wallet secret or account recovery phrase. Deliver the matching public key over a separately verified channel. Store the public key as single-line base64 of its SPKI DER encoding in the protected release settings. For an existing PEM public key, use `openssl pkey -pubin -in operator.pub.pem -outform DER | openssl base64 -A` in a binary-safe shell.
3. The operator checks the case and generates a report from the operator’s own snapshot. Confirm the closing hash, capture time, coverage, raw integer totals, and declaration. Keep both JSON documents private if they contain nonpublic data. The operator prepares the message locally. Only sign after separately inspecting both documents and the exact message.

```sh
node engine/signed.cjs prepare case.json report.json message.txt
openssl pkeyutl -sign -rawin -inkey operator.pem -in message.txt -out operator.sig
```

The second line illustrates signing with an existing local document key in OpenSSL 3. The private key stays outside the repository and CI. An operator can use its own signing service instead. Send the original report and the raw 64-byte signature. The verifier reconstructs the message. It does not accept a caller-supplied message or embedded public key.

## Verify locally

Set `RECOUNT_PUBLIC_KEY` and `RECOUNT_CASE_SHA256` from the independently approved settings, then run the following from the Recount checkout.

```sh
node engine/signed.cjs verify case.json report.json operator.sig
```

| Decision | Exit | Meaning |
| --- | ---: | --- |
| PASS | 0 | The pin, signature, complete arithmetic checks and operator declaration agree. |
| BLOCK | 1 | Investigate the case, signature, scope, declaration or balances. |
| INVALID | 2 | Evidence, input or configuration was unusable. |

The verifier emits only a decision, fixed reason code and exit code. To investigate privately, use `node integrations/wallet-backend/check.cjs case.json report.json`. This separate command shows account-level information.

## Use the GitHub Action

In a trusted release workflow, put the reviewed case, original report and signature in the checkout using your existing artifact handoff. Keep private reports out of public repositories and workflow logs. Replace `FULL_REVIEWED_COMMIT_SHA` with the reviewed 40-character Recount commit. Configure the two variables through a protected environment. Run this step directly before deployment, with the default stop-on-failure behavior.

```yaml
- name: Verify wallet balances
  id: recount
  uses: Supercoolkayy/recount@FULL_REVIEWED_COMMIT_SHA
  with:
    evidence: release/case.json
    report: release/report.json
    signature: release/operator.sig
    public_key: ${{ vars.RECOUNT_PUBLIC_KEY }}
    case_sha256: ${{ vars.RECOUNT_CASE_SHA256 }}
```

The Action reads only local files and uses the runner's Node.js 24 runtime. It needs no access token, database connection, network call or signing key. Its outputs are `decision` and `reason`. The [repository workflow](../.github/workflows/replay.yml) expects this Action to reject an otherwise matching, signed but unattested example. Only that negative control deliberately continues after failure and checks the refusal reason.

## Format and limits

The message consists of three ASCII lines terminated by LF, including the final line. Hash the exact bytes of each file. Whitespace and newline changes invalidate the signature. No JSON canonicalization is required.

```text
Recount wallet report v1
case-sha256 <64 lowercase hex digits>
report-sha256 <64 lowercase hex digits>
```

A signature establishes control of the approved signing key. It cannot establish that the operator’s numbers are truthful or the chosen ledger is recent enough. An unchanged signature remains valid for that same pair of files. Review freshness and key rotation separately. Select a new evidence pin for every new interval. The check cannot see unrelated holders, unsupported storage formats or canceling changes inside one operation. [Run the controlled comparison](https://supercoolkayy.github.io/recount/#compare) to examine those limits.
