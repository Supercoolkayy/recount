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
const { cases, upstreamReport } = R.parseJSON(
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

test("a missed payment keeps both balances positive and the sum unchanged", () => {
  const before = structuredClone(cases.standard);
  const example = studio.missedPayment(cases.standard);
  assert.deepEqual(cases.standard, before);
  assert.deepEqual(example.data, before.data);
  assert.deepEqual(example.opening, before.opening);
  assert.equal(example.simulation, true);
  assert.equal(example.report.simulation, true);
  assert.equal(studio.run(example).simulation, true);
  const r = studio.run(example).result;
  assert.equal(r.state, "REVIEW");
  assert.deepEqual(
    r.holders.map((h) => [h.reported, h.closing, h.difference]),
    [
      ["75", "65", "-10"],
      ["25", "35", "10"],
    ],
  );
  assert.deepEqual(r.proposal, []);
  assert.equal(r.gate.pass, false);
  assert.equal(studio.reportLabel(example), "Local simulation");
  assert.equal(studio.canRequest(example), false);
});

const receive = (report, base = cases.standard) =>
  studio.readInput(JSON.stringify(report), base);
function completedReport(base = cases.standard) {
  const report = studio.requestReport(base);
  Object.assign(report.provenance, {
    system: "wallet-index",
    snapshot: "snapshot-33",
    capturedAt: new Date(
      Number(base.data.window.at(-1).timestamp) * 1000,
    ).toISOString(),
    attested: true,
  });
  // An independently supplied fixture, keyed in request order.
  const [from, to] = Object.keys(report.balances);
  report.balances[from] = "65";
  report.balances[to] = "35";
  return report;
}
test("wallet request is blank and bound to the original closing ledger", () => {
  const base = { ...cases.standard, report: null };
  const req = studio.requestReport(base);
  assert.deepEqual(req, studio.requestReport(cases.standard));
  for (const k of [
    "network",
    "token",
    "version",
    "end",
    "lastHash",
    "decimals",
  ])
    assert.equal(req[k], base.profile[k]);
  assert.equal(req.units, "raw");
  assert.deepEqual(
    req.balances,
    Object.fromEntries(R.review(base).holders.map((h) => [h.holder, ""])),
  );
  assert.deepEqual(req.provenance, {
    kind: "operator-export",
    system: "",
    capturedAt: "",
    ledger: req.end,
    ledgerHash: req.lastHash,
    snapshot: "",
    attested: false,
  });
  const report = completedReport(base);
  const { bundle, reviewed } = receive(report, base);
  assert.equal(base.report, null);
  assert.deepEqual(bundle.data, base.data);
  assert.equal(studio.reportLabel(bundle), "Operator attested");
  assert.equal(reviewed.state, "MATCH");
  assert.equal(reviewed.gate.pass, true);
  assert.deepEqual(studio.requestReport(bundle), req);
  report.balances[sender] = "64";
  assert.equal(receive(report, base).reviewed.gate.pass, false);
});
test("operator import refuses blank, incomplete, stale or conflicting data", () => {
  assert.throws(() => receive(studio.requestReport(cases.standard)), /blank/);
  for (const change of [
    (r) => delete r.balances[sender],
    (r) => (r.balances[sender] = 65),
    (r) => (r.provenance.snapshot = ""),
    (r) => (r.provenance.system = ""),
    (r) => r.provenance.ledger--,
    (r) => (r.provenance.ledgerHash = "0".repeat(64)),
    (r) => (r.provenance.capturedAt = "2001-01-01T00:00:00Z"),
    (r) => (r.provenance.capturedAt = "2999-01-01T00:00:00Z"),
    (r) => (r.version = "0".repeat(64)),
    (r) => r.end--,
    (r) => (r.token = cases.legacy.profile.token),
    (r) => r.decimals++,
    (r) => delete r.provenance,
  ]) {
    const report = completedReport();
    change(report);
    assert.throws(() => receive(report), String(change));
  }
  const draft = completedReport();
  draft.provenance.attested = false;
  assert.throws(() => receive(draft), /attested export/);
});
test("edits clear attestation and never pass release, even after rebuilding", () => {
  const report = completedReport(cases.legacy);
  report.balances[sender] = "-35";
  const { bundle } = receive(report, cases.legacy);
  for (const mode of ["mapped", "amount", "event", "ledger"]) {
    const change = studio.run(bundle, mode, sender, "65");
    assert.equal(change.bundle.simulation, true);
    assert.equal(change.bundle.report.provenance, undefined);
    assert.equal(change.result.gate.pass, false);
    assert.equal(studio.reportLabel(change.bundle), "Local simulation");
    if (mode === "amount" || mode === "mapped")
      assert.equal(change.result.state, "MATCH");
  }
  assert.equal(bundle.report.provenance.attested, true);
  assert.equal(studio.reportLabel(cases.standard), "Example index");
  assert.equal(studio.reportLabel(cases.hitz), "Unattested report");
});
test("isolated replay can explain arithmetic but never authorize a release", () => {
  const report = completedReport();
  report.source = "stellar/wallet-backend SEP-41 isolated replay";
  report.provenance.kind = "isolated-replay";
  report.provenance.attested = false;
  const { bundle, reviewed } = receive(report);
  assert.equal(reviewed.state, "MATCH");
  assert.equal(reviewed.gate.pass, false);
  assert.equal(studio.reportLabel(bundle), "Isolated replay");
  report.provenance.ledger--;
  assert.throws(() => receive(report), /isolated replay/);
  if (upstreamReport) {
    const hitz = receive(upstreamReport, cases.hitz);
    assert.equal(hitz.reviewed.state, "REVIEW");
    assert.equal(studio.reportLabel(hitz.bundle), "Isolated replay");
    assert.equal(hitz.reviewed.gate.pass, false);
  }
});
test("observation-only controls refuse reports but allow switching to a case", () => {
  for (const base of [cases.solv, cases.xsolv]) {
    assert.equal(studio.canRequest(base), false);
    assert.equal(studio.reportLabel(base), "Observation only");
    assert.throws(() => studio.requestReport(base));
    assert.throws(() => receive(completedReport(), base), /observation only/);
    assert.equal(receive(cases.standard, base).reviewed.state, "MATCH");
  }
});
test("mixed and partial reports retain the affected account's actual finding", () => {
  const mixed = structuredClone(cases.legacy);
  const other = Object.keys(mixed.report.balances).find((h) => h !== sender);
  mixed.report.balances[other] = "34";
  const r = R.review(mixed);
  assert.deepEqual(r.proposal, []);
  assert.equal(
    studio.mismatch(r, sender).finding,
    "UNEXPLAINED_REPORT_DIFFERENCE",
  );
  assert.equal(studio.mismatch(r, other).finding, "CONSISTENT_WITH_ZERO_START");
  delete mixed.report.balances[other];
  assert.equal(
    studio.mismatch(R.review(mixed), sender).finding,
    "NO_REPORTED_VALUE",
  );
  const dropped = studio.run(cases.solv, "event").result;
  const first = studio.mismatch(dropped);
  assert.ok(
    dropped.timeline.some((t) =>
      t.deltas.some((d) => d.holder === first.holder && d.residual !== "0"),
    ),
  );
});
