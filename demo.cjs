#!/usr/bin/env node
"use strict";

// A reproducible smoke test for the two archived upgrades. No network or keys.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { parseJSON, review } = require("./engine/recount.cjs");
const { run } = require("./web/scenarios.js");
const read = (name) =>
  parseJSON(fs.readFileSync(path.join(__dirname, name), "utf8"));
const legacy = read("evidence/legacy.json");
const control = read("evidence/standard.json");
const { admin: sender } = read("evidence/testnet/run.json");
const original = review(legacy);
const standard = review(control);
const senderAt = (result) => result.holders.find((h) => h.holder === sender);
const rebuilt = run(legacy, "mapped");
const eventGap = run(legacy, "event");
const ledgerGap = run(control, "ledger");
const offByOne = run(
  legacy,
  "amount",
  sender,
  String(BigInt(senderAt(original).closing) - 1n),
);
const [candidate] = original.proposal;
assert.equal(original.proposal.length, 1);
assert.equal(candidate.holder, sender);
assert.equal(candidate.ifReported, senderAt(original).reported);
assert.equal(candidate.candidateAtEnd, senderAt(original).closing);
assert.deepEqual(rebuilt.bundle.data, legacy.data);
assert.deepEqual(ledgerGap.bundle.report, control.report);
assert.equal(senderAt(standard).closing, senderAt(original).closing);
const rows = [
  ["Legacy mint", original, "REVIEW", 1],
  ["Rebuilt index", rebuilt.result, "MATCH", 0],
  ["Standard mint", standard, "MATCH", 0],
  ["One unit short", offByOne.result, "REVIEW", 0],
  ["Missing event", eventGap.result, "DIVERGENCE", 0],
  ["Missing ledger", ledgerGap.result, "INCOMPLETE", 0],
];
for (const [, result, state, proposals] of rows) {
  assert.equal(result.state, state);
  assert.equal(result.proposal.length, proposals);
}
// Exercise real CLI exit codes too. The CLI remains the integration point.
for (const [name, expected] of [
  ["legacy", 1],
  ["standard", 0],
]) {
  const child = spawnSync(
    process.execPath,
    ["engine/audit.cjs", "--ci", "evidence/" + name + ".json"],
    { cwd: __dirname, encoding: "utf8" },
  );
  assert.equal(child.status, expected, child.stderr || "Unexpected CLI exit");
}
const pair = (r) => senderAt(r).reported + " / " + senderAt(r).closing;
console.log(
  "RECOUNT    Stellar Testnet    Archived receipts / simulated index",
);
console.log("Sender at ledger " + original.end + "    " + sender);
console.log("");
console.log("Case               Index / storage    Decision       Candidates");
for (const [label, result] of rows) {
  const comparison = ["MATCH", "REVIEW"].includes(result.state)
    ? pair(result)
    : "withheld";
  console.log(
    label.padEnd(19) +
      comparison.padEnd(19) +
      result.state.padEnd(15) +
      result.proposal.length,
  );
}
console.log("");
console.log(
  "The legacy index missed the opening credit of " + candidate.difference + ".",
);
console.log("The standard report stays unchanged when a ledger is omitted.");
console.log("Only MATCH clears the balance check. No wallet was modified.");
console.log(
  "All six scenarios reproduced. Run engine/audit.cjs --ci on your own case.",
);
