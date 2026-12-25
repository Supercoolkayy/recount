"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");
const { run } = require("./benchmark.cjs");
const result = run();
const get = (id) => result.scenarios.find((s) => s.id === id).checks;

test("Each pattern counts once across three comparisons, independent of the two observation controls", () => {
  const { summary, scenarios } = result;
  assert.equal(summary.patterns, 8);
  assert.equal(summary.windows, 3);
  assert.equal(summary.observationWindows, 2);
  assert.equal(summary.reportPatterns, 4);
  assert.equal(summary.evidencePatterns, 4);
  assert.deepEqual(
    summary.methods.map((m) => [
      m.id,
      m.caught,
      m.report,
      m.evidence,
      m.cleanFlags,
    ]),
    [
      ["negative", 2, 2, 0, 0],
      ["aggregate", 3, 3, 0, 0],
      ["account", 4, 4, 0, 0],
      ["recount", 7, 4, 3, 0],
    ],
  );
  assert.equal(new Set(scenarios.map((s) => s.id)).size, 8);
  for (const scenario of scenarios) {
    assert.deepEqual(
      scenario.checks.map((c) => c.window),
      ["legacy", "standard", "hitz"],
    );
    for (const c of scenario.checks) {
      assert.deepEqual(
        Object.keys(c.flags).filter((k) => c.flags[k]),
        scenario.caught,
      );
    }
  }
});
test("Original examples stay distinct from the constructed clean controls", () => {
  assert.deepEqual(
    result.originals.map((c) => [c.window, c.state, c.proposals]),
    [
      ["legacy", "REVIEW", 1],
      ["standard", "MATCH", 0],
      ["hitz", "REVIEW", 1],
    ],
  );
  assert.equal(result.clean.length, 3);
  for (const c of result.clean) {
    assert.equal(c.state, "MATCH");
    assert.ok(c.allPositive && !Object.values(c.flags).some(Boolean));
  }
});
test("Report faults exercise negative totals, missing credits, conserved funds and partial coverage", () => {
  for (const c of get("zeroStart")) {
    assert.equal(c.state, "REVIEW");
    assert.equal(c.proposals, 1);
    assert.equal(c.negative, true);
    assert.ok(Object.values(c.flags).every(Boolean));
  }
  for (const c of get("missedCredit")) {
    assert.ok(c.allPositive);
    assert.equal(
      c.totalDifference,
      c.window === "hitz" ? "-37451084986055" : "-10",
    );
    assert.deepEqual(c.flags, {
      negative: false,
      aggregate: true,
      account: true,
      recount: true,
    });
    assert.equal(c.state, "REVIEW");
  }
  for (const c of get("missedPayment")) {
    assert.ok(c.allPositive);
    assert.equal(c.totalDifference, "0");
    assert.deepEqual(c.flags, {
      negative: false,
      aggregate: false,
      account: true,
      recount: true,
    });
    assert.equal(c.state, "REVIEW");
  }
  for (const c of get("missingHolder")) {
    assert.equal(c.scopeError, true);
    assert.ok(Object.values(c.flags).every(Boolean));
    assert.equal(c.state, "NO_COMPLETE_REPORT");
  }
  for (const s of result.scenarios.filter((s) => s.id !== "zeroStart"))
    assert.ok(s.checks.every((c) => c.proposals === 0));
});
test("Unchanged closing balances do not imply a continuous ledger or correct per-operation events", () => {
  for (const [pattern, state] of [
    ["ledgerGap", "INCOMPLETE"],
    ["missingEvent", "DIVERGENCE"],
    ["offsetAcross", "DIVERGENCE"],
    ["offsetWithin", "MATCH"],
  ])
    for (const c of get(pattern)) {
      assert.equal(c.state, state);
      assert.equal(c.scopeError, false);
      assert.equal(c.totalDifference, "0");
      assert.deepEqual(c.flags, {
        negative: false,
        aggregate: false,
        account: false,
        recount: state !== "MATCH",
      });
    }
});
test("Observation-only evidence stays report-free and exposes a real self-transfer blind spot", () => {
  assert.deepEqual(
    result.windows
      .filter((w) => w.report === null)
      .map((w) => [w.symbol, w.start, w.end, w.holders]),
    [
      ["SolvBTC", 66173371, 66173430, 9],
      ["xSolvBTC", 66173371, 66173430, 8],
    ],
  );
  for (const { clean, checks } of result.observations) {
    assert.equal(clean.state, "NO_COMPLETE_REPORT");
    assert.equal(clean.flagged, false);
    assert.deepEqual(
      checks.map((c) => c.state),
      [
        "INCOMPLETE",
        "DIVERGENCE",
        "DIVERGENCE",
        "NO_COMPLETE_REPORT",
        ...(clean.window === "solv" ? ["NO_COMPLETE_REPORT"] : []),
      ],
    );
    assert.deepEqual(
      checks.filter((c) => !c.flagged).map((c) => c.pattern),
      clean.window === "solv"
        ? ["offsetWithin", "missingSelf"]
        : ["offsetWithin"],
    );
  }
});
test("Browser, CLI and API agree without mutating cases or reading derived and imported cases", () => {
  const ctx = vm.createContext({ window: {}, structuredClone });
  for (const script of ["./recount.cjs", "./benchmark.cjs"]) {
    vm.runInContext(fs.readFileSync(require.resolve(script), "utf8"), ctx);
  }
  const read = (file) =>
    ctx.window.Recount.parseJSON(
      fs.readFileSync(require.resolve(file + ".json"), "utf8"),
    );
  const cases = {
    standard: read("../evidence/standard"),
    legacy: read("../evidence/legacy"),
    hitz: {
      data: read("./snapshot"),
      profile: read("./v2"),
      report: read("./report"),
    },
    solv: {
      data: read("./control/controlA"),
      profile: read("./control/controlA.profile"),
      report: null,
    },
    xsolv: {
      data: read("./control/controlB"),
      profile: read("./control/controlB.profile"),
      report: null,
    },
  };
  const before = JSON.stringify(cases);
  for (const id of ["custom", "missed", "upstream"])
    Object.defineProperty(cases, id, {
      get() {
        throw Error("Read unrelated case " + id);
      },
    });
  const browser = ctx.window.RecountBenchmark;
  assert.equal(JSON.stringify(browser.run(cases)), JSON.stringify(result));
  for (const s of result.scenarios)
    for (const row of s.checks) {
      const copy = browser.example(cases, s.id, row.window);
      const replay = ctx.window.Recount.review(copy);
      assert.equal(replay.state, row.state);
      assert.equal(replay.gate.pass, false);
      assert.equal(copy.simulation, true);
      assert.equal(copy.report.simulation, true);
      assert.equal(copy.scenario, s.id);
      assert.equal(copy.report.provenance, undefined);
    }
  for (const key of [
    "missingSelf",
    "other",
    "toString",
    "__proto__",
    null,
    undefined,
  ])
    assert.throws(
      () => browser.example(cases, key, "legacy"),
      /Unknown benchmark scenario/,
    );
  for (const id of [
    "solv",
    "xsolv",
    "missed",
    "custom",
    "__proto__",
    null,
    undefined,
  ])
    assert.throws(
      () => browser.example(cases, "ledgerGap", id),
      /Expected legacy/,
    );
  assert.throws(
    () => browser.example({}, "offsetWithin", "hitz"),
    /comparison window/,
  );
  assert.equal(JSON.stringify(cases), before);
  assert.throws(
    () => browser.run({ ...cases, solv: cases.hitz }),
    /observations/,
  );
  const json = execFileSync(
    process.execPath,
    [require.resolve("./benchmark.cjs")],
    { encoding: "utf8" },
  );
  assert.deepEqual(JSON.parse(json), result);
});
test("Exported CLI examples can be audited and an invalid choice produces no JSON", () => {
  const { spawnSync } = require("node:child_process");
  const runExample = (...args) =>
    spawnSync(
      process.execPath,
      [require.resolve("./benchmark.cjs"), "--example", ...args],
      { encoding: "utf8" },
    );
  const child = runExample("missedPayment", "standard");
  assert.equal(child.status, 0);
  assert.deepEqual(
    Object.values(JSON.parse(child.stdout).report.balances).sort(),
    ["25", "75"],
  );
  const checked = spawnSync(
    process.execPath,
    [require.resolve("./audit.cjs"), "--ci", "-"],
    { input: child.stdout, encoding: "utf8" },
  );
  assert.equal(checked.status, 1);
  assert.equal(JSON.parse(checked.stdout).state, "REVIEW");
  for (const args of [
    ["bogus", "standard"],
    ["zeroStart", "solv"],
    ["missedCredit"],
  ]) {
    const child = runExample(...args);
    assert.equal(child.status, 2);
    assert.equal(child.stdout, "");
  }
});
