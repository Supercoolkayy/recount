#!/usr/bin/env node
"use strict";
const { readFileSync, statSync } = require("node:fs");
const { parseJSON, review } = require("../../engine/recount.cjs");

function load(path) {
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > 16 * 1024 * 1024)
    throw Error("Choose a JSON file up to 16 MiB");
  return parseJSON(
    new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(path)),
  );
}

// Replace only the comparison. Keep opening evidence, simulation flags and
// operator declarations exactly as supplied. Never fill a missing field.
function check(bundle, report) {
  if (
    !bundle ||
    !Object.hasOwn(bundle, "report") ||
    !report ||
    !Object.hasOwn(report, "balances") ||
    ["data", "profile", "report", "opening"].some((k) =>
      Object.hasOwn(report, k),
    )
  )
    throw Error("Expected a case and a separate wallet report");
  return review({ ...bundle, report });
}

if (require.main === module) {
  let result;
  try {
    if (process.argv.length !== 4)
      throw Error(
        "Usage: node integrations/wallet-backend/check.cjs case.json report.json",
      );
    result = check(load(process.argv[2]), load(process.argv[3]));
  } catch (error) {
    result = {
      state: "INCOMPLETE",
      reason: error.message,
      proposal: [],
      gate: { pass: false, code: 2, reason: error.message },
    };
  }
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.gate.code;
}

module.exports = { check };
