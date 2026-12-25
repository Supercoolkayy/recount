#!/usr/bin/env node
"use strict";

// Detached signature for a wallet release. No wallet key or signing key is read.
const fs = require("node:fs");
const path = require("node:path");
const { createHash, createPublicKey, verify } = require("node:crypto");
const { parseJSON } = require("./recount.cjs");
const { check } = require("../integrations/wallet-backend/check.cjs");
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const message = (evidence, report) =>
  Buffer.from(
    [
      "Recount wallet report v1",
      "case-sha256 " + digest(evidence),
      "report-sha256 " + digest(report),
      "",
    ].join("\n"),
    "ascii",
  );

function readFile(file, limit, root) {
  if (!file) throw Error("missing input");
  if (root) {
    const dir = fs.realpathSync(root);
    file = fs.realpathSync(path.resolve(dir, file));
    const relative = path.relative(dir, file);
    if (
      !relative ||
      path.isAbsolute(relative) ||
      relative.split(path.sep)[0] === ".."
    )
      throw Error("outside checkout");
  }
  const info = fs.statSync(file);
  if (!info.isFile() || !info.size || info.size > limit)
    throw Error("invalid size");
  // Bind verification and parsing to the same bytes.
  const data = fs.readFileSync(file);
  if (data.length !== info.size) throw Error("read failed");
  return data;
}
const limit = 16 * 1024 * 1024;
function parse(data) {
  return parseJSON(new TextDecoder("utf-8", { fatal: true }).decode(data));
}
function outcome(code, reason) {
  return { decision: ["PASS", "BLOCK", "INVALID"][code], reason, code };
}
function evaluate(evidence, report, signature, key, pinned) {
  if (!/^[0-9a-f]{64}$/.test(pinned || ""))
    return outcome(2, "MISSING_CASE_PIN");
  if (digest(evidence) !== pinned) return outcome(1, "DIFFERENT_CASE");
  if (signature.length !== 64) return outcome(2, "BAD_SIGNATURE_FORMAT");
  let publicKey;
  try {
    if (typeof key !== "string" || key.length !== 60) throw Error();
    publicKey = createPublicKey({
      key: Buffer.from(key, "base64"),
      type: "spki",
      format: "der",
    });
    if (
      publicKey.asymmetricKeyType !== "ed25519" ||
      publicKey.export({ type: "spki", format: "der" }).toString("base64") !==
        key
    )
      throw Error();
  } catch {
    return outcome(2, "INVALID_OPERATOR_KEY");
  }
  if (!verify(null, message(evidence, report), publicKey, signature))
    return outcome(1, "SIGNATURE_MISMATCH");
  try {
    const result = check(parse(evidence), parse(report));
    if (result.gate.code === 2) return outcome(2, "INCOMPLETE_EVIDENCE");
    if (result.state !== "MATCH") {
      const reason = ["DIVERGENCE", "NO_COMPLETE_REPORT", "REVIEW"].includes(
        result.state,
      )
        ? result.state
        : "UNRESOLVED";
      return outcome(1, reason);
    }
    return result.gate.pass === true && result.gate.code === 0
      ? outcome(0, "VERIFIED_MATCH")
      : outcome(1, "DECLARATION_REQUIRED");
  } catch {
    return outcome(2, "INVALID_INPUT");
  }
}

function run(paths, key, pinned, root) {
  try {
    if (paths.length !== 3) throw Error();
    const [evidence, report, signature] = paths;
    return evaluate(
      readFile(evidence, limit, root),
      readFile(report, limit, root),
      readFile(signature, 64, root),
      key,
      pinned,
    );
  } catch {
    return outcome(2, "INPUT_UNAVAILABLE");
  }
}

function main(args, env) {
  if (args[0] === "prepare" && args.length === 4) {
    const evidence = readFile(args[1], limit),
      report = readFile(args[2], limit);
    const result = check(parse(evidence), parse(report));
    if (result.gate.code === 2) throw Error("invalid inputs");
    fs.writeFileSync(args[3], message(evidence, report), {
      flag: "wx",
      mode: 0o600,
    });
    console.log("Case SHA-256 " + digest(evidence));
    console.log(
      "Unsigned message prepared. Inspect both files before signing.",
    );
    return 0;
  }
  const action = args.length === 0 && env.GITHUB_ACTIONS === "true";
  if (!action && (args[0] !== "verify" || args.length !== 4)) {
    console.error(
      "Usage: node engine/signed.cjs prepare CASE REPORT NEW_MESSAGE | verify CASE REPORT SIGNATURE",
    );
    return 2;
  }
  if (action && !env.GITHUB_WORKSPACE) throw Error("no workspace");
  const result = action
    ? run(
        [env.INPUT_EVIDENCE, env.INPUT_REPORT, env.INPUT_SIGNATURE],
        env.INPUT_PUBLIC_KEY,
        env.INPUT_CASE_SHA256,
        env.GITHUB_WORKSPACE,
      )
    : run(args.slice(1), env.RECOUNT_PUBLIC_KEY, env.RECOUNT_CASE_SHA256);
  // Only controlled constants are emitted. No addresses, totals or operator text.
  if (action && env.GITHUB_OUTPUT)
    fs.appendFileSync(
      env.GITHUB_OUTPUT,
      "decision=" + result.decision + "\nreason=" + result.reason + "\n",
    );
  if (action && env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(
      env.GITHUB_STEP_SUMMARY,
      "### Recount wallet release\n\n**" +
        result.decision +
        "** · " +
        result.reason +
        "\n",
    );
  console.log(JSON.stringify(result));
  return result.code;
}

if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2), process.env);
  } catch {
    console.error(
      "Recount stopped. Check file paths, content and output permissions.",
    );
    process.exitCode = 2;
  }
}
module.exports = { digest, message, evaluate, run };
