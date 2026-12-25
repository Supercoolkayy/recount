"use strict";
// Re-run on archive copies only. The workbench's private import never enters this page.
window.showComparison = (root, cases) => {
  const archive = Object.fromEntries(
    ["legacy", "standard", "hitz", "solv", "xsolv"].map((id) => [
      id,
      cases[id],
    ]),
  );
  const explain = {
    zeroStart: [
      "Lost opening balance",
      "The index starts the sender at zero. Both payments still count, so the sender ends up below zero.",
    ],
    missedCredit: [
      "Credit missing on one side",
      "Only the recipient’s last credit is missing. The sum of the two accounts changes.",
    ],
    missedPayment: [
      "Payment missing on both sides",
      "The wallet skipped a payment. The sum stays right because the sender and recipient are wrong by opposite amounts.",
    ],
    missingHolder: [
      "One account missing",
      "The report omits the recipient. Every method checks account coverage before comparing amounts.",
    ],
    ledgerGap: [
      "Missing ledger",
      "Remove one ledger while keeping the reported closing balances. A matching number cannot establish that the history is complete.",
    ],
    missingEvent: [
      "Transfer event missing",
      "The stored balances moved, but the transfer event is gone. The final report still agrees with storage.",
    ],
    offsetAcross: [
      "Two errors cancel later",
      "One payment event is too high by one raw unit. Another is too low. The final totals agree, but the movements disagree with storage at each step.",
    ],
    offsetWithin: [
      "Two errors cancel immediately",
      "Increase a payment by one raw unit and add a return transfer in that same operation. Every net change stays the same. Check the original transaction to detect this edit.",
    ],
  };
  const windows = {
    legacy: "Legacy credit",
    standard: "Standard credit",
    hitz: "HITZ",
  };
  const methods = {
    negative: "Negative balances",
    aggregate: "Total balance",
    account: "Each account",
    recount: "Recount",
  };
  const bench = window.RecountBenchmark;
  const get = (id) => root.querySelector("#" + id);
  function download(data, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2) + "\n"], {
        type: "application/json",
      }),
    );
    a.download = "recount-" + name + ".json";
    root.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  root.innerHTML = `
    <div class="bench-nav"><a href="#app">← Open app</a><a href="https://github.com/Supercoolkayy/recount/blob/main/engine/benchmark.cjs" rel="noopener" target="_blank">View source ↗</a></div>
    <h1>What slips past a balance check<span>?</span></h1>
    <p class="bench-intro">Compare four ways to spot a problem. Each runs on the same eight changes to three recorded Stellar histories.</p>
    <div class="bench-actions"><button class="primary" id="benchRun">Run comparison</button><button class="btn" id="benchData" disabled>Download results</button>
    <span role="status" id="benchStatus"></span></div>
    <div id="benchResults"></div>`;
  const runButton = get("benchRun"),
    status = get("benchStatus"),
    dataButton = get("benchData");
  let running = false;
  function run() {
    if (running) return;
    running = true;
    runButton.disabled = true;
    dataButton.disabled = true;
    status.textContent = "Checking recorded histories…";
    const prev = get("benchFault")?.value ?? "offsetAcross";
    const prior = get("benchWindow")?.value ?? "standard";
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (!root.contains(runButton)) return;
        try {
          const results = bench.run(archive);
          const { summary, scenarios } = results;
          const counts = summary.methods;
          const best = counts.find((m) => m.id === "recount");
          const clean = counts.every((m) => m.cleanFlags === 0);
          const options = scenarios
            .map((s) => `<option value="${s.id}">${explain[s.id][0]}</option>`)
            .join("");
          get("benchResults").innerHTML = `
        <div class="bench-grid">
          <section><h2>Problems flagged</h2>
            <p>Counted only when a check caught the same problem in all three histories.</p>
            <div class="bench-bars">${counts.map((m) => `<div class="bench-score ${m.id}"><div><span>${methods[m.id]}</span><b>${m.caught} / ${summary.patterns}</b></div><div class="bench-scale">${scenarios.map((s) => `<i class="${s.caught.includes(m.id) ? "hit" : ""}" title="${explain[s.id][0]}"></i>`).join("")}</div></div>`).join("")}</div>
            <p class="bench-limit">${clean ? "No check flagged an unchanged control." : "See the control flags in the results."} Recount missed ${summary.patterns - best.caught} of the ${summary.patterns} changes. <button id="benchBlind">See why</button></p>
          </section>
          <section><h2>Inspect a change</h2>
            <div class="bench-fields"><label>What changed<select id="benchFault">${options}</select></label>
            <label>History<select id="benchWindow">${Object.entries(windows)
              .map(([id, n]) => `<option value="${id}">${n}</option>`)
              .join("")}</select></label></div>
            <div aria-live="polite" id="benchDetail"></div>
            <div class="bench-bottom"><button id="benchCase" class="btn">Download case</button><span id="benchRange"></span></div>
          </section>
        </div>
        <details class="bench-more"><summary>How the comparison works</summary>
        <p>Each check starts with the same contract, ledger and account coverage checks. The first three then look for negative balances, a wrong total or a wrong amount on any account. Recount also checks ledger continuity and compares each operation’s events with changes in storage.</p>
        <p>For each history, we copy the closing balances from storage to make a clean starting point. We introduce each change separately. This measures coverage of these chosen situations. It cannot predict how often real wallets fail. Two histories share a transfer pattern. SolvBTC and xSolvBTC are separate observations with no wallet report and do not count toward the eight.</p>
        <p>The download includes the controlled edits. Run <code>node engine/audit.cjs --ci case.json</code> on a downloaded case. Every edited case blocks release, even when the arithmetic matches. <a href="https://github.com/Supercoolkayy/recount/blob/main/engine/SIGNED.md" target="_blank" rel="noopener">Set up a signed release check ↗</a></p>
        </details>`;
          const fault = get("benchFault"),
            history = get("benchWindow");
          fault.value = prev;
          history.value = prior;
          function show() {
            const s = scenarios.find((row) => row.id === fault.value);
            const check = s.checks.find((row) => row.window === history.value);
            const w = results.windows.find((row) => row.id === history.value);
            get("benchDetail").innerHTML = `<p>${explain[s.id][1]}</p>
          <div class="bench-flags">${counts.map((m) => `<div><span>${methods[m.id]}</span><b class="${check.flags[m.id] ? "caught" : "missed"}">${check.flags[m.id] ? "Flagged" : "Missed"}</b></div>`).join("")}</div>`;
            get("benchRange").textContent =
              "Ledgers " +
              w.start.toLocaleString("en-US") +
              "–" +
              w.end.toLocaleString("en-US");
          }
          get("benchBlind").onclick = () => {
            fault.value = "offsetWithin";
            show();
            fault.focus();
          };
          fault.onchange = history.onchange = show;
          get("benchCase").onclick = () =>
            download(
              bench.example(archive, fault.value, history.value),
              "case",
            );
          show();
          dataButton.onclick = () => download(results, "comparison");
          dataButton.disabled = false;
          status.textContent =
            summary.windows * summary.patterns +
            " altered cases · " +
            results.clean.length +
            " clean controls";
          runButton.textContent = "Run again";
        } catch {
          get("benchResults").textContent = "";
          status.textContent =
            "Couldn’t complete the comparison. Reload this page to restore the recorded cases.";
        } finally {
          runButton.disabled = false;
          running = false;
        }
      }),
    );
  }
  runButton.onclick = run;
  run();
};
