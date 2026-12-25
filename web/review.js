(function developerReview() {
  "use strict";
  const { pair, admin } = Recount.parseJSON(
    document.getElementById("cases").textContent,
  );
  const samples = [
    "Legacy mint",
    "Standard mint",
    "Standard mint · local ledger omission",
  ].map((name, i) => {
    const original = pair[i === 0 ? 0 : 1];
    const bundle = structuredClone(original);
    if (i === 2) bundle.data.window.splice(1, 1);
    const result = Recount.review(bundle);
    const snapshot = Recount.review(original).holders;
    return { name, bundle, result, snapshot, before: null, after: null };
  });
  for (let n = samples.length - 1; n > 0; n--) {
    const j = Math.floor(Math.random() * (n + 1));
    [samples[n], samples[j]] = [samples[j], samples[n]];
  }
  const actions = [
    "Pass this balance check",
    "Investigate the sender’s report",
    "Investigate the recipient’s report",
    "Stop and request more evidence",
    "I’m unsure",
  ];
  const outcomes = {
    REVIEW: [
      "warn",
      "Investigate the sender’s index",
      "The example index missed the 100 units credited by mint_event. It counted only the transfers of 25 and 10, leaving −35. Replay from the opening balance of 100 and compare the result with the recorded 65.",
    ],
    MATCH: [
      "pass",
      "The reported balances agree",
      "The example index counted the 100-unit mint and both transfers. All three ledgers are present. The sender’s 65 and the recipient’s 35 agree with contract storage.",
    ],
    INCOMPLETE: [
      "block",
      "Ask for the missing ledger",
      "We deliberately left the middle ledger out of this replay. Both balances agree, but the gap could hide a transfer. Restore the missing ledger and run the comparison again.",
    ],
  };
  const el = (id) => document.getElementById(id),
    stage = el("stage");
  const start = Date.now();
  let elapsed;
  function show(step, label, title, intro, content) {
    stage.className = step > 3 ? "narrow" : "";
    stage.innerHTML = `<div class="step"><span class="flow" aria-hidden="true">${Array.from({ length: 3 }, (_, i) => `<span class="${step > i ? "on" : ""}"></span>`).join("")}</span>${label}</div>
      <h1 id="title" tabindex="-1">${title}</h1>
      <p class="lede">${intro}</p>${content}`;
    el("title").focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  function choices(ix) {
    const item = samples[ix],
      { bundle: b, snapshot } = item;
    const event = b.opening.data.window[0].records[0].ops[0].events[0].body.v0;
    const ledgers = b.data.window
      .map((w) => w.sequence.toLocaleString("en-US"))
      .join(" · ");
    show(
      ix + 1,
      `Decision ${ix + 1} of 3`,
      "Would you clear this upgrade?",
      ix === 0
        ? "Compare the example index with the recorded balances and check the ledger history. You’ll see Recount’s findings after all three decisions."
        : "Check both balances and the ledgers included in this replay before you decide.",
      `<div class="spread">
      <section aria-labelledby="balances">
        <div class="row"><h2 id="balances">Closing balances</h2><span class="tag">Ledger ${b.profile.end.toLocaleString("en-US")}</span></div>
        <table aria-labelledby="balances">
          <thead><tr><th scope="col">Holder</th><th scope="col">Example index</th><th scope="col">Recorded balance</th></tr></thead>
          <tbody>${snapshot.map((h) => `<tr><th scope="row">${h.holder === admin ? "Sender" : "Recipient"}</th>
            <td>${b.report.balances[h.holder].replace(/^-/, "−")}</td><td>${h.closing}</td></tr>`).join("")}</tbody>
        </table>
        <dl class="receipts">
          <dt>Before upgrade</dt><dd><code>${event.topics[0].symbol}</code> &nbsp; +${event.data.i128} to sender</dd>
          <dt>Ledger range</dt><dd>${b.profile.start.toLocaleString("en-US")} – ${b.profile.end.toLocaleString("en-US")}</dd>
          <dt>Included ledgers</dt><dd>${ledgers}</dd>
        </dl>
        <details><summary>How to read the evidence</summary>
          <p class="minor">The example index counts standard event names. Recorded balances come from contract storage at the closing ledger. A complete replay includes every ledger in the range.</p>
          <p class="minor">Stellar contract</p><div class="mono">${b.report.token}</div>
        </details>
      </section>
      <section aria-labelledby="choose">
        <h2 id="choose">What’s your next step?</h2>
        <div class="choices" role="group" aria-labelledby="choose">${actions.map((s, i) => `<button class="choice" id="pick${i}" aria-pressed="${item.before === i}"><b aria-hidden="true">${"ABCDE"[i]}</b>${s}</button>`).join("")}</div>
        <div class="tail">${ix > 0 ? '<button id="back">← Back</button>' : ''}<button id="next" class="primary" ${item.before === null ? "disabled" : ""}>${ix === 2 ? "See findings" : "Next case"} →</button></div>
      </section></div>`,
    );
    if (ix > 0) el("back").onclick = () => choices(ix - 1);
    actions.forEach(
      (_, i) =>
        (el("pick" + i).onclick = () => {
          item.before = i;
          actions.forEach((_, j) =>
            el("pick" + j).setAttribute("aria-pressed", String(i === j)),
          );
          el("next").disabled = false;
        }),
    );
    el("next").onclick = () => {
      if (item.before === null) return;
      if (ix < 2) return choices(ix + 1);
      elapsed = Math.round((Date.now() - start) / 1000);
      findings();
    };
  }
  const options = (items, index = -1) =>
    items
      .map(
        (s, i) =>
          `<option value="${i}" ${index === i ? "selected" : ""}>${s}</option>`,
      )
      .join("");
  function findings() {
    show(
      4,
      "3 decisions complete",
      "Would you decide differently?",
      "Compare your decisions with Recount’s findings. Choose what you would do now for each case.",
      samples
        .map((item, i) => {
          const { state } = item.result,
            [style, title, reason] = outcomes[state];
          return `<section class="panel"><div class="eyebrow">Case ${i + 1} &nbsp; / &nbsp; ${item.name}</div>
 <p class="yours">Your decision &nbsp; <b>${actions[item.before]}</b></p>
 <div class="reveal ${style}"><h3>${state} &nbsp;·&nbsp; ${title}</h3><p>${reason}</p></div>
 <label for="after${i}">Your decision after review</label><select id="after${i}"><option value="">Choose your next step</option>${options(actions, item.after)}</select></section>`;
        })
        .join("") +
        `<div class="tail"><span role="status" id="warning"></span><button id="finish" class="primary">Give feedback →</button></div>`,
    );
    el("finish").onclick = () => {
      for (let i = 0; i < 3; i++) {
        const v = el("after" + i).value;
        if (v === "") {
          el("warning").textContent =
            "Choose your decision for case " + (i + 1) + ".";
          el("after" + i).focus();
          return;
        }
        samples[i].after = Number(v);
      }
      feedback();
    };
  }
  const roles = [
    "Wallet developer",
    "Indexer or data engineer",
    "Soroban contract developer",
    "Other Stellar developer",
    "Other reviewer",
  ];
  const use = [
    "I’d try this on a specific upgrade",
    "I’d use this to investigate an incident",
    "I need more evidence first",
    "I already have a better check",
    "I wouldn’t use this",
    "Unsure",
  ];
  function feedback() {
    show(
      5,
      "Feedback",
      "Would you use Recount?",
      "Describe a step Recount could replace or a reason you’d keep your current process.",
      `<section class="panel"><label for="role">Which role fits best?</label><select id="role"><option value="">Choose a role</option>${options(roles)}</select>
 <label for="use">Would it fit your workflow?</label><select id="use"><option value="">Choose a response</option>${options(use)}</select>
 <label for="note">What should we change or check?</label><textarea id="note" rows="3" maxlength="420" placeholder="Before I would rely on this, I would check…"></textarea>
 <label for="project">Public project, PR or issue you’ve worked on (optional)</label><input type="text" id="project" maxlength="150" placeholder="A public link or project name">
 <label class="check"><input type="checkbox" id="quote"> You may quote my criticism anonymously in the hackathon submission.</label>
 <p class="minor">Use public examples only. Keep private keys, logs and customer data out of your review. Nothing is sent automatically.</p><div class="tail"><span id="warning" role="status"></span><button id="preview" class="primary">Preview my feedback ↓</button></div></section>
 <section class="panel" id="output" hidden><h2>Review before sharing</h2><textarea id="summary" aria-label="Your feedback" readonly></textarea>
 <p class="minor">You can keep this private or paste it into the original thread. GitHub comments are public and require sign-in.</p>
 <div class="tail"><button id="copy" class="primary">Copy feedback</button><a id="thread" href="https://github.com/Supercoolkayy/recount/issues/1" target="_blank" rel="noopener noreferrer">Open feedback thread ↗</a></div>
 <p class="minor" id="copied" role="status"></p>
 <details><summary>Try an independent case</summary><p class="minor">Have a compatible Soroban upgrade? Follow the <a target="_blank" rel="noopener noreferrer" href="https://github.com/Supercoolkayy/recount/blob/main/tools/from_rpc.md">collector guide</a> and run a comparison locally. Share the expected and observed result. Please keep your data on your device.</p></details></section>`,
    );
    const output = el("output");
    for (const id of ["role", "use", "note", "project", "quote"])
      el(id).oninput = () => {
        output.hidden = true;
        el("warning").textContent = "";
      };
    el("preview").onclick = () => {
      const val = (id) => el(id).value.trim().replace(/\s+/g, " ");
      for (const id of ["role", "use", "note"])
        if (!val(id)) {
          el("warning").textContent =
            "Choose a role and workflow, then add your feedback.";
          el(id).focus();
          return;
        }
      el("summary").value = [
        "Recount · Developer review v1 · " + roles[val("role")],
        val("project") ? "Public work · " + val("project") : "",
        `First three decisions · ${elapsed}s elapsed in browser`,
        ...samples.map(
          (s, i) =>
            `${i + 1}. ${s.name} (${s.result.state}) · ${actions[s.before]} → ${actions[s.after]}`,
        ),
        "Workflow · " + use[val("use")],
        "Feedback · " + val("note"),
        "Anonymous quotation in submission · " +
          (el("quote").checked ? "allowed" : "no"),
      ]
        .filter(Boolean)
        .join("\n");
      output.hidden = false;
      el("copied").textContent = "";
      output.scrollIntoView({ block: "start" });
      el("summary").focus({ preventScroll: true });
    };
    el("copy").onclick = async () => {
      try {
        await navigator.clipboard.writeText(el("summary").value);
        el("copied").textContent =
          "Copied. Paste your review in the original thread to share it.";
      } catch {
        el("summary").select();
        el("copied").textContent =
          "Text selected. Use your device’s copy command.";
      }
    };
  }
  choices(0);
})();
