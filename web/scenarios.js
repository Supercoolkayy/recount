"use strict";
const Studio = ((R) => {
  const modes = {
    original: "As reported",
    mapped: "Rebuild index",
    event: "Drop event",
    ledger: "Remove ledger",
    amount: "Edit balance",
  };
  function parseAmount(value, decimals) {
    let v = String(value).trim().replace("−", "-");
    if (!/^-?\d{1,39}(?:\.\d{1,18})?$/.test(v))
      throw Error("Use a number without commas.");
    const [whole, part = ""] = v.replace("-", "").split(".");
    if (part.length > decimals)
      throw Error(
        decimals
          ? "Use at most " + decimals + " decimal places."
          : "This token only uses whole units.",
      );
    const n =
      BigInt(whole + part.padEnd(decimals, "0")) *
      (v.startsWith("-") ? -1n : 1n);
    if (n < -(1n << 127n) || n >= 1n << 127n)
      throw Error("Outside the supported amount range.");
    return String(n);
  }
  function options(bundle, r) {
    const keys = ["original"];
    if (r?.proposal?.length) keys.push("mapped");
    if (
      bundle.data.window.some((b) =>
        b.records.some((t) =>
          t.ops.some((o) =>
            o.events.some((e) => e.body.v0.topics[0].symbol === "transfer"),
          ),
        ),
      )
    )
      keys.push("event");
    if (bundle.data.window.length > 1) keys.push("ledger");
    if (bundle.report) keys.push("amount");
    return keys;
  }
  function run(bundle, mode = "original", owner, amount) {
    const baseline = R.review(bundle);
    if (baseline.state === "INCOMPLETE") throw Error(baseline.reason);
    if (!options(bundle, baseline).includes(mode))
      throw Error("Scenario unavailable for these inputs.");
    const data = structuredClone(bundle),
      p = data.profile;
    let note = "",
      affected = null;
    if (mode === "event") {
      outer: for (const row of [...data.data.window].reverse()) {
        for (const t of [...row.records].reverse())
          for (const op of [...t.ops].reverse()) {
            const i = op.events.findLastIndex(
              (e) => e.body.v0.topics[0].symbol === "transfer",
            );
            if (i < 0) continue;
            op.events.splice(i, 1);
            affected = row.sequence;
            note =
              "Removed one transfer event at ledger " +
              row.sequence.toLocaleString("en-US") +
              ". The storage entries are unchanged.";
            break outer;
          }
      }
    } else if (mode === "ledger") {
      const w = data.data.window;
      affected = w.splice(Math.floor(w.length / 2), 1)[0].sequence;
      note =
        "Removed ledger " +
        affected.toLocaleString("en-US") +
        " from the local copy. Retrieve the missing ledger before reviewing balances.";
    } else if (mode === "mapped") {
      // Independently recompute the report from opening balances and events. Do not copy closing values.
      const rebuilt = {};
      for (const h of baseline.holders) {
        const prior = baseline.opening?.holders.find(
          (a) => a.holder === h.holder,
        );
        const opening = prior
          ? BigInt(prior.opening) + BigInt(prior.fromZero)
          : BigInt(h.opening);
        rebuilt[h.holder] = String(opening + BigInt(h.fromZero));
      }
      data.report.balances = rebuilt;
      data.report.source = "Local simulation / version-aware replay";
      note = baseline.opening
        ? "Replayed the mapped opening events and both versions’ movements. Only this local index has changed."
        : "Replayed event changes from each holder’s first recorded balance. This is a local reconstruction.";
    } else if (mode === "amount") {
      if (!baseline.holders.some((a) => a.holder === owner))
        throw Error("Select a holder first.");
      data.report.balances[owner] = parseAmount(amount, p.decimals);
      data.report.source = "Local simulation / manual closing balance";
      note = "Edited one reported total. The ledger records are unchanged.";
    }
    const result = R.review(data);
    return {
      mode,
      simulation: mode !== "original",
      note,
      affected,
      result,
      bundle: data,
    };
  }
  return { run, modes, options, parseAmount };
})(
  typeof module !== "undefined" && module.exports
    ? require("../engine/recount.cjs")
    : Recount,
);
if (typeof module !== "undefined" && module.exports) module.exports = Studio;
