"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
const R = require("../engine/recount.cjs"),
  studio = require("./scenarios.js");
const html = fs.readFileSync(
  path.join(__dirname, "../docs/index.html"),
  "utf8",
);
const { cases } = R.parseJSON(
  html.split('id="inputs" type="application/json">')[1].split("</script>")[0],
);
const sender = Object.keys(cases.legacy.report.balances).find(
  (a) => cases.legacy.report.balances[a] === "-35",
);
for (const [name, bundle] of Object.entries(cases)) {
  test(name + " runs in the release bundle without modifying evidence", () => {
    const original = JSON.stringify(bundle),
      base = R.review(bundle);
    assert.equal(
      base.state,
      {
        legacy: "REVIEW",
        standard: "MATCH",
        hitz: "REVIEW",
        solv: "NO_COMPLETE_REPORT",
        xsolv: "NO_COMPLETE_REPORT",
      }[name],
    );
    for (const mode of studio.options(bundle, base)) {
      const r = studio.run(bundle, mode, base.holders[0].holder, "1");
      assert.equal(r.simulation, mode !== "original");
      if (mode === "mapped") assert.equal(r.result.state, "MATCH");
      if (mode === "ledger") assert.equal(r.result.state, "INCOMPLETE");
      if (mode === "event") assert.equal(r.result.state, "DIVERGENCE");
      if (mode !== "original") assert.equal(r.result.proposal.length, 0);
    }
    assert.equal(JSON.stringify(bundle), original);
  });
}
test("one-unit discrepancy must not lead to a suggested balance", () => {
  const r = studio.run(cases.legacy, "amount", sender, "64").result;
  assert.equal(r.state, "REVIEW");
  assert.deepEqual(r.proposal, []);
  assert.equal(
    r.holders.find((h) => h.holder === sender).finding,
    "UNEXPLAINED_REPORT_DIFFERENCE",
  );
});
test("mapping only changes the simulated report", () => {
  const copy = studio.run(cases.legacy, "mapped");
  assert.equal(copy.bundle.report.balances[sender], "65");
  assert.deepEqual(copy.bundle.data, cases.legacy.data);
  assert.equal(cases.legacy.report.balances[sender], "-35");
});
test("case import requires same ledger and token even for a matching amount", () => {
  const mix = { ...cases.legacy, report: cases.standard.report };
  assert.throws(() => studio.run(mix));
  assert.equal(R.review(mix).state, "INCOMPLETE");
});
test("exact input conversion, large balances and precision errors", () => {
  assert.equal(studio.parseAmount("−8842502.6799475", 7), "-88425026799475");
  assert.equal(
    studio.parseAmount("9007199254740993", 8),
    "900719925474099300000000",
  );
  for (const v of ["1e2", "1,2", "1.01", "-", "9".repeat(39)])
    assert.throws(() => studio.parseAmount(v, 0));
});
