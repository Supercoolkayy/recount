#!/usr/bin/env node
"use strict";
// No Go, Git, external npm packages or network access on this verification path.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { parseJSON, review } = require("../../../engine/recount.cjs");

const read = (name) => parseJSON(fs.readFileSync(path.join(__dirname, name), "utf8"));
const results = read("results.json");
const xdr = read("events.json");
const snapshots = {
  legacy: read("../../../evidence/legacy.json"),
  standard: read("../../../evidence/standard.json"),
  hitz: {
    data: read("../../../engine/snapshot.json"),
    profile: read("../../../engine/v2.json"),
    report: read("../../../engine/report.json"),
  },
};

assert.equal(results.upstream, "stellar/wallet-backend");
assert.equal(results.commit, "eea2871d4207b3496fd1d729df3b7bea7a3c9ff5");
assert.deepEqual(Object.keys(results.cases).sort(), ["hitz", "legacy", "standard"]);
const expected = {legacy: "REVIEW", standard: "MATCH", hitz: "REVIEW"};
const seen = new Set();
for (const [name, bundle] of Object.entries(snapshots)) {
  const report = results.cases[name];
  const p = report.provenance;
  const rows = [...(bundle.opening?.data.window ?? []), ...bundle.data.window];
  const txs = rows.flatMap(row => row.records.map(r => r.tx));
  assert.equal(p.kind, "isolated-replay");
  assert.equal(p.attested, false);
  assert.equal(p.start, rows[0].sequence);
  assert.equal(p.ledger, report.end);
  assert.equal(p.ledgerHash, report.lastHash);
  assert.equal(p.firstHash, rows[0].hash);
  assert.deepEqual(p.transactions, txs);
  for (const tx of txs) {
    assert.ok(!seen.has(tx) && xdr[tx]?.length === 1);
    seen.add(tx);
  }
  assert.deepEqual(report.balances, bundle.report.balances);
  const answer = review({...bundle, report});
  assert.equal(answer.state, expected[name], answer.reason);
  assert.equal(answer.gate.pass, false, "isolated replays cannot approve a release");
  console.log(name, answer.state, answer.proposal.length, "proposals, release withheld");
}
assert.equal(seen.size, 12);
assert.equal(Object.keys(xdr).length, seen.size);
console.log("PASS  Recount reviewed the saved processor totals. Use replay.py to re-run upstream Go.");

// Verify the recorded classifier findings against the same local evidence.
// Only classify.py fetches the historical modules and runs the actual Go validator.
const classification = read("classification.json");
const {before, after, testnetLegacy, testnetCurrent} = classification.modules;
const {profile} = snapshots.hitz;
assert.equal(classification.commit, results.commit);
assert.equal(classification.upstream, results.upstream);
assert.equal(classification.upgrade.token, profile.token);
assert.equal(classification.upgrade.ledger, profile.start);
assert.equal(classification.upgrade.transaction, profile.receipts[0]);
assert.equal(before.sha256, profile.previousVersion);
assert.equal(after.sha256, profile.version);
assert.equal(before.matchedSEP41, true);
assert.equal(after.matchedSEP41, true);
assert.deepEqual(before.absentOrIncompatibleFunctions, []);
assert.deepEqual(after.absentOrIncompatibleFunctions, []);
for (const topic of ["transfer", "mint", "burn", "approve"]) {
  assert.ok(before.declaredFirstTopics.includes(topic + "_event"));
  assert.ok(!before.declaredFirstTopics.includes(topic));
  assert.ok(after.declaredFirstTopics.includes(topic));
  assert.ok(!after.declaredFirstTopics.includes(topic + "_event"));
}
assert.deepEqual(classification.comparison.balanceTopicsChanged, ["burn", "mint", "transfer"]);
assert.equal(classification.comparison.releaseApproved, false);
const controls = read("../../../evidence/testnet/run.json").wasm;
assert.equal(testnetLegacy.sha256, controls.legacy);
assert.equal(testnetCurrent.sha256, controls.current);
assert.equal(testnetLegacy.matchedSEP41, false);
assert.equal(testnetCurrent.matchedSEP41, false);
console.log("PASS  Saved classifier results match both HITZ hashes and both Testnet controls.");

if (process.argv.length > 2) {
  const [mode, name, output] = process.argv.slice(2);
  if (mode !== "--export" || !Object.hasOwn(results.cases, name) || !output || process.argv.length !== 5) {
    throw Error("Usage: node check.cjs [--export legacy|standard|hitz NEW-REPORT.json]");
  }
  fs.writeFileSync(output, JSON.stringify(results.cases[name], null, 2) + "\n", {flag:"wx"});
  console.log("Saved isolated report", output);
}
