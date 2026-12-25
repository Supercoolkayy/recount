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
  // A second counterexample uses the same receipts as the standard case.
  // Freeze the simulated wallet immediately before its last transfer, while
  // keeping the closing ledger and the actual event in the records.
  function missedPayment(standard) {
    const reviewed = R.review(standard),
      last = reviewed.timeline?.at(-1);
    if (
      reviewed.state !== "MATCH" ||
      last.rows.length !== 1 ||
      last.rows[0].type !== "transfer" ||
      last.deltas.length !== 2
    )
      throw Error("Expected the standard example ending in a payment.");
    const copy = structuredClone(standard);
    copy.name = "missed";
    for (const d of last.deltas) copy.report.balances[d.holder] = d.prior;
    copy.report.source = "Local simulation / omitted final payment";
    copy.report.simulation = true;
    delete copy.report.provenance;
    copy.simulation = true;
    copy.scenario = "missed";
    copy.simulationNote =
      "The simulated wallet missed the last payment. Both balances stayed positive. The ledger records are unchanged.";
    return copy;
  }

  function simulatedRecords(bundle) {
    return [
      bundle,
      bundle.profile,
      bundle.data,
      bundle.opening,
      bundle.opening?.data,
      bundle.opening?.profile,
    ].some(R.simulated);
  }
  function canRequest(bundle) {
    return (
      !bundle.profile.observationOnly &&
      !simulatedRecords(bundle) &&
      ["stellar:testnet", "stellar:pubnet"].includes(bundle.profile.network)
    );
  }
  function requestReport(bundle) {
    if (!canRequest(bundle))
      throw Error("Use original records that support wallet comparisons.");
    const r = R.review(bundle);
    if (r.state === "INCOMPLETE") throw Error(r.reason);
    const { network, token, version, end, lastHash, decimals } = bundle.profile;
    // Never seed the response with either party's totals or a prior attestation.
    return {
      source: "Wallet operator export",
      network,
      token,
      version,
      end,
      lastHash,
      decimals,
      units: "raw",
      balances: Object.fromEntries(r.holders.map((h) => [h.holder, ""])),
      provenance: {
        kind: "operator-export",
        system: "",
        capturedAt: "",
        ledger: end,
        ledgerHash: lastHash,
        snapshot: "",
        attested: false,
      },
    };
  }

  function readInput(raw, current) {
    const file = R.parseJSON(raw);
    const standalone =
      file && typeof file === "object" && Object.hasOwn(file, "balances");
    if (standalone && current.profile.observationOnly)
      throw Error(
        "This case is observation only. Import a separate case instead.",
      );
    if (standalone && (file.data || file.profile || file.report))
      throw Error("Import one case or one wallet report at a time.");
    const bundle = standalone ? { ...current, report: file } : file;
    const report = bundle?.report;
    if (report?.balances && Object.values(report.balances).includes(""))
      throw Error(
        "Fill every blank balance with a raw integer string from the wallet export.",
      );
    const reviewed = R.review(bundle);
    if (reviewed.state === "INCOMPLETE") throw Error(reviewed.reason);
    if (reviewed.timeline.length > 1000 || reviewed.holders.length > 400)
      throw Error("Use the command line for larger cases.");
    if (standalone || (report && Object.hasOwn(report, "provenance"))) {
      if (reviewed.holders.some((h) => h.reported === null))
        throw Error("Include every requested account in the wallet report.");
      const a = report.provenance;
      if (a?.kind === "isolated-replay") {
        if (
          a.attested !== false ||
          a.ledger !== report.end ||
          a.ledgerHash !== report.lastHash
        )
          throw Error(
            "An isolated replay must be unattested and identify the closing ledger and hash.",
          );
      } else if (
        Object.hasOwn(report, "provenance") ||
        report.source === "Wallet operator export"
      ) {
        const check = R.checkProvenance(report, bundle.data, bundle.profile);
        if (!check.valid) {
          if (!a || (a.attested !== true && a.kind === "operator-export"))
            throw Error(
              check.reason +
                " Ask the operator for a completed, attested export.",
            );
          throw Error(check.reason);
        }
      }
    }
    return { bundle, reviewed };
  }

  function reportLabel(bundle) {
    const report = bundle.report;
    if (simulatedRecords(bundle) || report?.simulation)
      return "Local simulation";
    if (bundle.profile.observationOnly) return "Observation only";
    if (!report) return "No wallet report";
    if (report.source.startsWith("Recount standard-name index"))
      return "Example index";
    if (report.provenance?.kind === "isolated-replay") return "Isolated replay";
    if ([report, report.provenance].some(R.simulated))
      return "Local simulation";
    if (
      report.provenance &&
      R.checkProvenance(report, bundle.data, bundle.profile).valid
    )
      return "Operator attested";
    return "Unattested report";
  }

  // A case-wide problem does not mean that every selected account has it.
  function mismatch(r, except) {
    const candidates = r.holders.filter((h) => h.holder !== except);
    if (r.state === "DIVERGENCE") {
      const bad = new Set(
        r.timeline.flatMap((t) =>
          t.deltas.filter((d) => d.residual !== "0").map((d) => d.holder),
        ),
      );
      return candidates.find((h) => bad.has(h.holder));
    }
    return (
      candidates.find((h) => h.difference != null && h.difference !== "0") ||
      candidates.find((h) => h.reported === null)
    );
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
    if (mode !== "original") {
      data.simulation = true;
      if (data.report) {
        delete data.report.provenance;
        data.report.simulation = true;
      }
    }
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
      simulation: mode !== "original" || simulatedRecords(bundle),
      note,
      affected,
      result,
      bundle: data,
    };
  }
  return {
    run,
    modes,
    options,
    parseAmount,
    missedPayment,
    canRequest,
    requestReport,
    readInput,
    reportLabel,
    mismatch,
  };
})(
  typeof module !== "undefined" && module.exports
    ? require("../engine/recount.cjs")
    : Recount,
);
if (typeof module !== "undefined" && module.exports) module.exports = Studio;
