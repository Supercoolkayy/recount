"use strict";
// Deliberately scoped to the recorded Balance-key contracts. The baselines
// and injections read the ledger extracts directly, without using review().
const RecountBenchmark = ((R) => {
  const { parseJSON, review } = R;
  function check(ok, message) {
    if (!ok) throw Error(message);
  }
  function recordings() {
    check(
      typeof module !== "undefined" && module.exports,
      "Pass the five recorded cases in the browser",
    );
    const fs = require("node:fs");
    const path = require("node:path");
    const read = (file) =>
      parseJSON(fs.readFileSync(path.join(__dirname, file + ".json"), "utf8"));
    const observation = (id) => ({
      data: read("control/control" + id),
      profile: read("control/control" + id + ".profile"),
      report: null,
    });
    return {
      legacy: read("../evidence/legacy"),
      standard: read("../evidence/standard"),
      hitz: {
        data: read("snapshot"),
        profile: read("v2"),
        report: read("report"),
      },
      solv: observation("A"),
      xsolv: observation("B"),
    };
  }
  const ops = (b) =>
    b.data.window.flatMap((row) => row.records.flatMap((tx) => tx.ops));
  function closing(b) {
    const final = {};
    for (const op of ops(b))
      for (const change of op.changes) {
        const entry = (change.created ?? change.updated)?.data.contract_data;
        if (entry?.key.vec?.[0]?.symbol === "Balance")
          final[entry.key.vec[1].address] = entry.val.i128;
      }
    return final;
  }
  function transfers(b) {
    return ops(b).flatMap((op) =>
      op.events.flatMap((e, index) => {
        const { topics, data } = e.body.v0;
        if (topics[0].symbol !== "transfer") return [];
        return [
          {
            op,
            index,
            from: topics[1].address,
            to: topics[2].address,
            amount: BigInt(data.i128),
            data,
          },
        ];
      }),
    );
  }
  const total = (map) =>
    Object.values(map).reduce((sum, s) => sum + BigInt(s), 0n);
  function add(map, key, n) {
    map[key] = String(BigInt(map[key] ?? "0") + n);
  }
  function movements(b) {
    const net = {};
    for (const t of transfers(b)) {
      add(net, t.from, -t.amount);
      add(net, t.to, t.amount);
    }
    return net;
  }
  function checkNet(b, before) {
    const after = movements(b);
    check(
      Object.keys(before).length === Object.keys(after).length &&
        Object.keys(before).every((key) => before[key] === after[key]),
      "Expected an unchanged net movement for every holder",
    );
  }
  function cleanCopy(original) {
    const b = structuredClone(original);
    b.simulation = true;
    if (b.report) {
      b.report.balances = closing(b);
      b.report.source = "Local simulation / benchmark";
      b.report.simulation = true;
      delete b.report.provenance;
    }
    return b;
  }
  function removeTransfer(t) {
    t.op.events.splice(t.index, 1);
  }
  function inject(b, id) {
    const moves = transfers(b);
    const last = moves.at(-1),
      balances = b.report?.balances;
    switch (id) {
      case "zeroStart":
        b.report.balances = movements(b);
        break;
      case "missedCredit":
        add(balances, last.to, -last.amount);
        break;
      case "missedPayment":
        add(balances, last.from, last.amount);
        add(balances, last.to, -last.amount);
        break;
      case "missingHolder":
        delete balances[last.to];
        break;
      case "ledgerGap":
        b.data.window.splice(Math.floor(b.data.window.length / 2), 1);
        break;
      case "missingEvent":
        removeTransfer(last);
        break;
      case "offsetAcross": {
        // Find two transfers of the same pair in different operations.
        // Opposite directions require the same adjustment to cancel.
        const before = movements(b);
        function paired(a, c) {
          return (
            a.op !== c.op &&
            ((a.from === c.from && a.to === c.to) ||
              (a.from === c.to && a.to === c.from))
          );
        }
        const first = moves.find(
          (a) => a.from !== a.to && moves.some((c) => paired(a, c)),
        );
        check(first, "Expected repeated transfers for one holder pair");
        const second = moves.find((c) => paired(first, c));
        first.data.i128 = String(first.amount + 1n);
        second.data.i128 = String(
          second.amount + (first.from === second.from ? -1n : 1n),
        );
        checkNet(b, before);
        break;
      }
      case "offsetWithin": {
        // A compensating transfer in the same operation is invisible to
        // any check based only on the net delta per holder and operation.
        const before = movements(b);
        const reverse = structuredClone(last.op.events[last.index]);
        const { topics, data } = reverse.body.v0;
        [topics[1], topics[2]] = [topics[2], topics[1]];
        data.i128 = "1";
        last.data.i128 = String(last.amount + 1n);
        last.op.events.push(reverse);
        checkNet(b, before);
        break;
      }
      case "missingSelf":
        removeTransfer(moves.find((m) => m.from === m.to));
        break;
      default:
        throw Error("Unknown injection " + id);
    }
    return b;
  }

  const methods = {
    negative: "Negative balances",
    aggregate: "Aggregate balance",
    account: "Per-account closing balances",
    recount: "Recount",
  };
  const patterns = [
    ["zeroStart", "report", "Ignore opening balances"],
    ["missedCredit", "report", "Omit the last credit only"],
    ["missedPayment", "report", "Omit both legs of the last payment"],
    ["missingHolder", "report", "Omit one holder"],
    ["ledgerGap", "evidence", "Remove the middle ledger"],
    ["missingEvent", "evidence", "Remove the last transfer event"],
    ["offsetAcross", "evidence", "Offset amount errors across operations"],
    ["offsetWithin", "evidence", "Offset amount errors within one operation"],
  ];
  const comparisonIds = ["legacy", "standard", "hitz"];
  function example(cases, id, windowId) {
    const pattern = patterns.find(([key]) => key === id);
    check(pattern, "Unknown benchmark scenario");
    check(
      comparisonIds.includes(windowId),
      "Expected legacy, standard or hitz",
    );
    const b = (cases === undefined ? recordings() : cases)?.[windowId];
    check(
      b?.report && !b.profile.observationOnly,
      "Expected a comparison window",
    );
    const copy = inject(cleanCopy(b), id);
    copy.scenario = id;
    copy.simulationNote = "Controlled benchmark. " + pattern[2] + ".";
    return copy;
  }

  // Give every report baseline the same scope and holder coverage guard.
  // Evidence failures are alerts, not evidence of a wallet balance error.
  function compare(window, b) {
    const { report: r, profile: p } = b;
    const final = closing(b),
      values = r.balances,
      keys = Object.keys(final);
    const scopeError =
      r.network !== p.network ||
      r.token !== p.token ||
      r.end !== p.end ||
      r.lastHash !== p.lastHash ||
      r.units !== "raw" ||
      r.decimals !== p.decimals ||
      (r.version !== undefined && r.version !== p.version) ||
      keys.length !== Object.keys(values).length ||
      keys.some((k) => !Object.hasOwn(values, k));
    const negative = Object.values(values).some((x) => BigInt(x) < 0n);
    const result = review(b);
    const flags = {
      negative: scopeError || negative,
      aggregate: scopeError || total(values) !== total(final),
      account: scopeError || keys.some((k) => values[k] !== final[k]),
      recount: result.state !== "MATCH",
    };
    check(!result.gate.pass, "A benchmark must never approve a release");
    return {
      window,
      flags,
      state: result.state,
      proposals: result.proposal.length,
      scopeError,
      negative,
      allPositive: Object.values(values).every((x) => BigInt(x) > 0n),
      totalDifference: String(total(values) - total(final)),
    };
  }
  function observe(window, b) {
    check(b.report === null, "An observation must not have a report");
    const result = review(b);
    check(
      !result.proposal.length && !result.gate.pass,
      "Unsafe observation result",
    );
    return {
      window,
      state: result.state,
      flagged: ["INCOMPLETE", "DIVERGENCE"].includes(result.state),
    };
  }
  function run(cases = recordings()) {
    // The app may also hold derived scenarios and private imports. Never
    // include those as additional windows, or return any of their contents.
    const reports = comparisonIds.map((id) => [id, cases[id]]);
    const observation = ["solv", "xsolv"].map((id) => [id, cases[id]]);
    const fixtures = [...reports, ...observation];
    check(
      reports.every(([, b]) => b?.report && !b.profile.observationOnly) &&
        observation.every(
          ([, b]) => b?.profile.observationOnly && b.report === null,
        ),
      "Expected three comparison windows and two observations",
    );
    const windows = fixtures.map(([id, b]) => ({
      id,
      network: b.profile.network,
      token: b.profile.token,
      symbol: b.profile.symbol,
      start: b.profile.start,
      end: b.profile.end,
      holders: Object.keys(closing(b)).length,
      report: b.report === null ? null : b.report.source,
    }));
    const originals = reports.map(([id, b]) => compare(id, b));
    const clean = reports.map(([id, b]) => compare(id, cleanCopy(b)));
    const scenarios = patterns.map(([id, type, label]) => {
      const checks = reports.map(([name]) =>
        compare(name, example(cases, id, name)),
      );
      const caught = Object.keys(methods).filter((method) =>
        checks.every((c) => c.flags[method]),
      );
      return { id, type, label, caught, checks };
    });
    const observations = observation.map(([id, b]) => {
      const ids = patterns
        .filter(([, type]) => type === "evidence")
        .map(([key]) => key);
      if (transfers(b).some((t) => t.from === t.to)) ids.push("missingSelf");
      return {
        clean: observe(id, b),
        checks: ids.map((pattern) => ({
          pattern,
          ...observe(id, inject(cleanCopy(b), pattern)),
        })),
      };
    });
    const summary = {
      patterns: scenarios.length,
      windows: reports.length,
      observationWindows: observations.length,
      reportPatterns: scenarios.filter((s) => s.type === "report").length,
      evidencePatterns: scenarios.filter((s) => s.type === "evidence").length,
      methods: Object.entries(methods).map(([id, label]) => {
        const caught = scenarios.filter((s) => s.caught.includes(id));
        return {
          id,
          label,
          caught: caught.length,
          report: caught.filter((s) => s.type === "report").length,
          evidence: caught.filter((s) => s.type === "evidence").length,
          cleanFlags: clean.filter((c) => c.flags[id]).length,
        };
      }),
    };
    return {
      version: 1,
      summary,
      scope:
        "Controlled fault types flagged in all comparison windows. No estimate of real-world accuracy. Observation-only windows and original reports are unscored.",
      windows,
      methods: { ...methods },
      originals,
      clean,
      scenarios,
      observations,
    };
  }
  return { run, example };
})(
  typeof module !== "undefined" && module.exports
    ? require("./recount.cjs")
    : window.Recount,
);
if (typeof module !== "undefined" && module.exports) {
  module.exports = RecountBenchmark;
  if (require.main === module) {
    try {
      const args = process.argv.slice(2);
      if (args.length && (args.length !== 3 || args[0] !== "--example"))
        throw Error(
          "Usage: node engine/benchmark.cjs [--example SCENARIO WINDOW]",
        );
      const output = args.length
        ? RecountBenchmark.example(undefined, args[1], args[2])
        : RecountBenchmark.run();
      console.log(JSON.stringify(output, null, 2));
    } catch (error) {
      console.error(error.message);
      process.exitCode = 2;
    }
  }
} else window.RecountBenchmark = RecountBenchmark;
