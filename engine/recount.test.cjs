"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const { examine, display } = require("./recount.cjs");
const windowData = require("./snapshot.json"),
  p = require("./v2.json"),
  statement = require("./report.json"),
  obs = statement.balances;
const { readStatement, parseJSON, review } = require("./recount.cjs");
test("Bind the balance export to one scope", () => {
  assert.deepEqual(readStatement(statement, windowData, p), obs);
  for (const change of [
    { network: "stellar:testnet" },
    { end: p.end - 1 },
    { token: p.version },
    { lastHash: "0".repeat(64) },
    { decimals: 8 },
    { units: "display" },
    { source: "" },
    { balances: { [Object.keys(obs)[0]]: 1 } },
  ]) {
    assert.throws(() =>
      readStatement({ ...statement, ...change }, windowData, p),
    );
  }
});
const v1 = require("./v1.json");
const accounts = Object.keys(obs);
const base = () => structuredClone(windowData);
const paid = (d) => d.window.at(-1).records[0].ops[0];
const run = (d = base(), profile = p, statement = obs) =>
  examine(d, profile, statement);
const hold = (d) => {
  const v = run(d);
  assert.equal(v.state, "INCOMPLETE");
  assert.deepEqual(v.proposal, []);
};
test("Archive case isolates exactly one bad opening", () => {
  const r = run();
  assert.equal(r.ledgerCount, 197);
  assert.equal(r.transactionsExamined, 49501);
  assert.equal(r.state, "REVIEW");
  assert.equal(r.proposal.length, 1);
  assert.equal(r.proposal[0].candidateAtEnd, "895464242420347");
  assert.equal(r.proposal[0].difference, "983889269219822");
  assert.ok(r.timeline.every((t) => t.deltas.every((d) => d.residual === "0")));
});
test("An already aligned report needs no change", () => {
  const fixed = { ...obs, [run().proposal[0].holder]: "895464242420347" };
  const r = run(base(), p, fixed);
  assert.equal(r.state, "MATCH");
  assert.deepEqual(r.proposal, []);
});
test("Unknown index opening does not imply zero or a correction", () => {
  const r = run(base(), p, {});
  assert.equal(r.state, "NO_COMPLETE_REPORT");
  assert.equal(r.holders[0].reported, null);
  assert.deepEqual(r.proposal, []);
});
test("A gap with no selected events still blocks review", () => {
  const d = base();
  d.window.splice(101, 1);
  hold(d);
});
test("Broken ledger link", () => {
  const d = base();
  d.window[1].prior = "0".repeat(64);
  hold(d);
});
test("Mismatched contract", () => {
  const d = base();
  d.token = accounts[1];
  hold(d);
});
test("Different network", () => {
  const d = base();
  d.network = "stellar:testnet";
  hold(d);
});
test("Duplicate archive row", () => {
  const d = base();
  const a = d.window.at(-1).records;
  a.push(a[0]);
  hold(d);
});
test("Known target record missing", () => {
  const d = base();
  d.window.at(-1).records = [];
  hold(d);
});
test("Version mismatch", () => {
  const v = run(base(), { ...p, version: p.previousVersion });
  assert.equal(v.state, "INCOMPLETE");
});
test("Missing transfer event cannot be fixed by seeding the opening", () => {
  const d = base();
  paid(d).events = [];
  const r = run(d);
  assert.equal(r.state, "DIVERGENCE");
  assert.deepEqual(r.proposal, []);
});
test("Unknown topic name fails closed", () => {
  const d = base();
  paid(d).events[0].body.v0.topics[0].symbol = "transfer_event";
  hold(d);
});
test("Wrong amount is fresh drift", () => {
  const d = base();
  paid(d).events[0].body.v0.data.i128 = "1";
  assert.equal(run(d).state, "DIVERGENCE");
});
test("A failed transaction must not create a proposed correction", () => {
  const d = base();
  d.window.at(-1).records[0].success = false;
  const r = run(d, { ...p, receipts: undefined }, {});
  assert.equal(r.state, "INCOMPLETE");
  assert.equal(r.proposal.length, 0);
});
test("Legacy witness is isolated and version scoped", () => {
  const d = base();
  d.window = [d.earlier];
  const r = run(d, v1, {});
  assert.equal(r.holders.length, 3);
  assert.equal(r.timeline[0].rows.length, 2);
  assert.ok(r.holders.every((h) => h.closing === h.replay));
  assert.equal(run(d, { ...v1, aliases: {} }, {}).state, "INCOMPLETE");
});
test("Large fixed-point amounts are formatted losslessly", () => {
  assert.equal(
    display("9007199254740993123456789", 7),
    "900,719,925,474,099,312.3456789",
  );
});
test("Unexpected storage layout fails closed", () => {
  const d = base();
  const fields = paid(d)
    .changes.flatMap((c) => Object.values(c))
    .map((i) => i.data?.contract_data);
  const key = fields.find(
    (x) => x?.contract === p.token && x.key.vec?.[0].symbol === "Balance",
  ).key;
  key.vec[0].symbol = "NewLayout";
  hold(d);
});
test("A single wrong report without complete holder coverage must not trigger a proposal", () => {
  const r = run(base(), p, { [accounts[0]]: obs[accounts[0]] });
  assert.equal(r.state, "NO_COMPLETE_REPORT");
  assert.deepEqual(r.proposal, []);
});
test("A wrong total by itself does not establish missing history", () => {
  const r = run(base(), p, { ...obs, [accounts[0]]: "1" });
  assert.equal(r.state, "REVIEW");
  assert.deepEqual(r.proposal, []);
  assert.equal(
    r.holders.find((h) => h.holder === accounts[0]).finding,
    "UNEXPLAINED_REPORT_DIFFERENCE",
  );
  assert.equal(run().proposal[0].finding, "CONSISTENT_WITH_ZERO_START");
});
test("Status changed for one pinned receipt", () => {
  const d = base();
  d.window.at(-1).records[0].success = false;
  hold(d);
});
for (const [label, n, m] of [
  ["controlA", 9, 9],
  ["controlB", 8, 8],
]) {
  const data = require("./control/" + label + ".json"),
    profile = require("./control/" + label + ".profile.json");
  test(
    profile.symbol +
      " does not imply a wallet problem just because sums are negative",
    () => {
      const r = examine(data, profile, {});
      assert.equal(r.state, "NO_COMPLETE_REPORT");
      assert.equal(r.transactionsExamined, 19861);
      assert.equal(r.ledgerCount, 60);
      assert.equal(r.holders.length, n);
      assert.equal(r.timeline.flatMap((t) => t.rows).length, m);
      assert.equal(
        r.holders.filter(
          (h) => BigInt(h.fromZero) < 0n && BigInt(h.closing) > 0n,
        ).length,
        4,
      );
      assert.ok(
        r.holders.every((h) => h.closing === h.replay && h.reported === null),
      );
      assert.ok(
        r.timeline.every((t) => t.deltas.every((d) => d.residual === "0")),
      );
      assert.deepEqual(r.proposal, []);
    },
  );
  test(
    profile.symbol + " after-the-fact code change blocks version inference",
    () => {
      const d = structuredClone(data);
      d.witness.entries.find(
        (e) => e.keyJson.contract_data.contract === profile.token,
      ).lastModifiedLedgerSeq = profile.end;
      assert.equal(examine(d, profile, {}).state, "INCOMPLETE");
    },
  );
  test(
    profile.symbol + " disallows report changes on an observation-only profile",
    () => {
      const h = examine(data, profile, {}).holders[0].holder;
      assert.equal(examine(data, profile, { [h]: "4" }).state, "INCOMPLETE");
    },
  );
}
test("A transfer to the same owner nets to zero even when an approval changes", () => {
  const r = examine(
    require("./control/controlA.json"),
    require("./control/controlA.profile.json"),
    {},
  );
  const mark = r.timeline.find((t) => t.events.includes("approve"));
  assert.equal(mark.deltas.length, 1);
  assert.equal(mark.deltas[0].eventDelta, "0");
  assert.equal(mark.deltas[0].storageDelta, "0");
});

const example = () => ({
  data: base(),
  profile: structuredClone(p),
  report: structuredClone(statement),
});

test("A bundle with a complete scoped report is reviewed. Null never invents an observation", () => {
  const b = example();
  const r = review(parseJSON(JSON.stringify(b)));
  assert.equal(r.state, "REVIEW");
  assert.equal(r.report.source, statement.source);
  assert.equal(r.proposal[0].candidateAtEnd, "895464242420347");
  b.report.balances[accounts[0]] = r.proposal[0].candidateAtEnd;
  assert.equal(review(b).state, "MATCH");
  b.report = null;
  assert.equal(review(b).state, "NO_COMPLETE_REPORT");
  delete b.report;
  assert.equal(review(b).state, "INCOMPLETE");
});
test("One unexplained holder blocks all proposed changes", () => {
  const b = example();
  b.report.balances[accounts[1]] = "0";
  const r = review(b);
  assert.equal(r.state, "REVIEW");
  assert.deepEqual(r.proposal, []);
  assert.deepEqual(r.holders.map((h) => h.finding).sort(), [
    "CONSISTENT_WITH_ZERO_START",
    "UNEXPLAINED_REPORT_DIFFERENCE",
  ]);
});
test("Duplicate keys and escaped equivalents are refused before a report can be reviewed", () => {
  const collision = '{"balances":{"sender":"1","\\u0073ender":"2"}}';
  assert.throws(() => parseJSON(collision), /Duplicate JSON field/);
  assert.throws(
    () => parseJSON('{"report":null,"report":{}}'),
    /Duplicate JSON field/,
  );
  assert.throws(() => parseJSON('{"__proto__":{}}'), /Disallowed JSON field/);
  const valid = {
    text: 'A quote " slash \\ and numbers 123.4, { } :',
    rows: [{ x: 1 }, { x: 2 }],
  };
  assert.deepEqual(parseJSON(JSON.stringify(valid)), valid);
});
test("Unsafe numbers and excessive nesting are refused before review", () => {
  for (const raw of [
    "[1e100]",
    "[0.1]",
    "[-0]",
    "[9007199254740992]",
    "[".repeat(97) + "]".repeat(97),
    "{",
    "null extra",
  ])
    assert.throws(() => parseJSON(raw));
  assert.deepEqual(parseJSON('{"q":"9007199254740992","n":9007199254740991}'), {
    q: "9007199254740992",
    n: Number.MAX_SAFE_INTEGER,
  });
});
test("Reported units must be canonical signed i128 decimal strings", () => {
  const b = example();
  for (const x of [
    "-0",
    "00",
    "-01",
    "+42",
    "1.2",
    String(1n << 127n),
    String(-(1n << 127n) - 1n),
    1,
    null,
  ]) {
    b.report.balances[accounts[0]] = x;
    assert.equal(review(b).state, "INCOMPLETE");
  }
});
test("An event can cause zero net drift without explaining per-operation divergence", () => {
  const d = base();
  const events = d.window
    .flatMap((b) => b.records)
    .flatMap((r) => r.ops)
    .flatMap((o) => o.events)
    .map((e) => e.body.v0)
    .filter((e) => e.topics[0].symbol === "transfer");
  events[0].data.i128 = String(BigInt(events[0].data.i128) + 1n);
  events[1].data.i128 = String(BigInt(events[1].data.i128) - 1n);
  const r = run(d);
  assert.ok(r.holders.every((h) => h.closing === h.replay));
  assert.equal(r.state, "DIVERGENCE");
  assert.deepEqual(r.proposal, []);
});

const targetStates = (b) =>
  paid(b.data)
    .changes.map((c) => c.state)
    .filter((e) => e?.data.contract_data.contract === b.profile.token);
const tamper = [
  ["stale report", (b) => b.report.end--],
  ["missing network", (b) => delete b.data.network],
  ["wrong closing hash", (b) => (b.report.lastHash = b.profile.firstHash)],
  ["missing token version", (b) => delete b.profile.version],
  ["missing upgrade source", (b) => delete b.profile.previousVersion],
  [
    "identical code before and after upgrade",
    (b) => (b.profile.previousVersion = b.profile.version),
  ],
  ["unverified ledger boundary", (b) => delete b.profile.firstHash],
  [
    "duplicate receipt IDs",
    (b) => (b.profile.receipts[0] = b.profile.receipts[1]),
  ],
  ["out-of-order receipt inventory", (b) => b.profile.receipts.reverse()],
  ["missing receipt inventory", (b) => delete b.profile.receipts],
  ["ledger cycle", (b) => (b.data.window[1].hash = b.data.window[0].hash)],
  ["fractional ledger", (b) => (b.data.window[0].sequence += 0.1)],
  ["non-numeric close time", (b) => (b.data.window[1].timestamp = "Q")],
  [
    "milliseconds supplied instead of seconds",
    (b) => (b.data.window.at(-1).timestamp += "000"),
  ],
  [
    "time going backwards",
    (b) => (b.data.window[2].timestamp = b.data.window[0].timestamp),
  ],
  [
    "capture before ledger close",
    (b) => (b.data.fetched = "2001-10-01T01:02:03Z"),
  ],
  ["invalid date", (b) => (b.data.fetched = "2027-02-31T01:02:03Z")],
  [
    "unobserved instance write",
    (b) => targetStates(b)[0].last_modified_ledger_seq++,
  ],
  [
    "unobserved balance write",
    (b) => targetStates(b)[1].last_modified_ledger_seq++,
  ],
  [
    "write assigned to another ledger",
    (b) =>
      paid(b.data).changes.find(
        (c) => c.updated?.data.contract_data.contract === b.profile.token,
      ).updated.last_modified_ledger_seq--,
  ],
  ["update before pre-state", (b) => paid(b.data).changes.reverse()],
  ["ambiguous change union", (b) => (paid(b.data).changes[0].removed = {})],
  ["unknown change format", (b) => paid(b.data).changes.push({ restored: {} })],
  [
    "storage hidden through a profile rule",
    (b) => b.profile.neutralKeys.push("Balance"),
  ],
  [
    "transfer hidden through a profile rule",
    (b) => b.profile.neutralEvents.push("transfer"),
  ],
  [
    "standard event redefined",
    (b) => (b.profile.aliases = { transfer: "burn" }),
  ],
  [
    "event data with multiple discriminants",
    (b) => (paid(b.data).events[0].body.v0.data.bool = true),
  ],
  [
    "malformed participant",
    (b) =>
      (paid(b.data).events[0].body.v0.topics[1].address = "G" + "A".repeat(55)),
  ],
  [
    "address typo in report",
    (b) => (b.report.balances["G" + "A".repeat(55)] = "0"),
  ],
  ["wrong network on report", (b) => (b.report.network = "stellar:testnet")],
  ["cross-contract report", (b) => (b.report.token = accounts[1])],
  ["array instead of an address map", (b) => (b.report.balances = [])],
  [
    "missing transaction operations",
    (b) => (b.data.window[0].records[0].ops = []),
  ],
];
for (const [description, mutate] of tamper) {
  test("Withhold on " + description, () => {
    const b = example();
    mutate(b);
    const r = review(b);
    assert.equal(r.state, "INCOMPLETE");
    assert.ok(r.reason);
    assert.deepEqual(r.proposal, []);
  });
}

test("An instance witness needs a matching token, version, validity interval and distinct record", () => {
  const data = require("./control/controlB.json"),
    profile = require("./control/controlB.profile.json");
  const b = { data, profile, report: null };
  assert.equal(review(b).state, "NO_COMPLETE_REPORT");
  for (const update of [
    (w) => (w.latestLedger = profile.end - 1),
    (w, e) => (e.liveUntilLedgerSeq = w.latestLedger - 1),
    (w, e) => w.entries.push(e),
    (w, e) =>
      (e.dataJson.contract_data.val.contract_instance.executable.wasm =
        p.version),
    (w, e) => (e.dataJson.contract_data.contract = p.token),
  ]) {
    const copy = structuredClone(b),
      w = copy.data.witness;
    const e = w.entries.find(
      (e) => e.keyJson.contract_data.contract === profile.token,
    );
    update(w, e);
    assert.equal(review(copy).state, "INCOMPLETE");
  }
});
function browserEngine() {
  const source = require("node:fs").readFileSync(
    require.resolve("./recount.cjs"),
    "utf8",
  );
  const context = { window: {} };
  require("node:vm").runInNewContext(source, context);
  return context.window.Recount;
}
test("The same implementation can run as a classic browser script", () => {
  const api = browserEngine();
  const result = api.review(api.parseJSON(JSON.stringify(example())));
  assert.equal(result.state, "REVIEW");
  assert.equal(result.proposal[0].difference, "983889269219822");
});
for (const [name, event, state, displayed] of [
  ["legacy", "mint_event", "REVIEW", "-35"],
  ["standard", "mint", "MATCH", "65"],
]) {
  test("Testnet " + name + " case agrees in browser script and Node", () => {
    const raw = require("node:fs").readFileSync(
      require.resolve("../evidence/" + name + ".json"),
      "utf8",
    );
    const browser = browserEngine();
    const r = review(parseJSON(raw));
    assert.equal(
      JSON.stringify(browser.review(browser.parseJSON(raw))),
      JSON.stringify(r),
    );
    assert.equal(r.state, state);
    assert.equal(r.opening.timeline[0].rows[0].original, event);
    assert.equal(r.opening.version, r.timeline[0].upgrade.from);
    assert.equal(r.version, r.timeline[0].upgrade.to);
    const sender = r.holders.find((h) => h.opening === "100");
    assert.equal(sender.reported, displayed);
    assert.equal(sender.closing, "65");
    assert.equal(r.holders.find((h) => h.opening === "0").closing, "35");
    assert.equal(r.proposal.length, state === "MATCH" ? 0 : 1);
  });
}
const legacy = () => structuredClone(require("../evidence/legacy.json"));
test("The opening needs its original event mapping and an adjacent ledger", () => {
  for (const breakIt of [
    (b) => delete b.opening.profile.aliases,
    (b) => b.opening.profile.decimals++,
    (b) => (b.data.window[0].prior = "1".repeat(64)),
    (b) => (b.opening.data.window[0].timestamp = b.data.window[0].timestamp),
    (b) => (b.opening.data.window[0].records[0].ops[0].events = []),
    (b) => b.opening.data.window[0].records[0].ops[0].changes.reverse(),
  ]) {
    const b = legacy();
    breakIt(b);
    const r = review(b);
    assert.equal(r.state, "INCOMPLETE");
    assert.deepEqual(r.proposal, []);
  }
});
test("An internally consistent opening that disagrees after upgrade is refused", () => {
  const b = legacy(),
    op = b.opening.data.window[0].records[0].ops[0];
  op.events[0].body.v0.data.i128 = "99";
  op.changes.find((c) => c.created).created.data.contract_data.val.i128 = "99";
  assert.equal(review(b.opening).state, "NO_COMPLETE_REPORT");
  const r = review(b);
  assert.equal(r.state, "INCOMPLETE");
  assert.match(r.reason, /Balance changed across/);
  assert.deepEqual(r.proposal, []);
});
test("A missing Testnet transfer event blocks the suggestion even with a verified opening", () => {
  const b = legacy();
  paid(b.data).events = [];
  const r = review(b);
  assert.equal(r.state, "DIVERGENCE");
  assert.deepEqual(r.proposal, []);
});
test("CLI exit codes separate a disagreement from an invalid input", () => {
  const { spawnSync } = require("node:child_process");
  for (const [args, code, state] of [
    [[], 0, "REVIEW"],
    [["--ci"], 1, "REVIEW"],
    [["--ci", "--early"], 1, "NO_COMPLETE_REPORT"],
    [["--ci", "report.json"], 2, "INCOMPLETE"],
    [["--ci", "../evidence/legacy.json"], 1, "REVIEW"],
    [["--ci", "../evidence/standard.json"], 0, "MATCH"],
    [["--ci", "snapshot.json", "v2.json", "report.json"], 1, "REVIEW"],
  ]) {
    const r = spawnSync(process.execPath, ["audit.cjs", ...args], {
      cwd: __dirname,
      encoding: "utf8",
    });
    assert.equal(r.status, code);
    assert.equal(parseJSON(r.stdout).state, state);
  }
});
