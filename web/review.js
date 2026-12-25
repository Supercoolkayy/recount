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
      "The earlier mint_event credited 100. The simulated index skipped it, then counted two debits of 25 and 10. That explains −35. Replay from the verified opening balance and compare with 65 before changing anything.",
    ],
    MATCH: [
      "pass",
      "The reported balances agree",
      "The index counted the 100-unit mint and both transfers. The recorded events, contract storage and both simulated reports agree within this window. Other release checks still apply.",
    ],
    INCOMPLETE: [
      "block",
      "Ask for the missing ledger",
      "This local exercise removed the middle ledger from the replay. The final balances still agree, but an operation could be missing. Restore the ledger and check again before passing the release.",
    ],
  };
  const el = (id) => document.getElementById(id),
    stage = el("stage");
  const start = Date.now();
  let elapsed;
  function show(step, label, title, intro, content) {
    stage.innerHTML = `<div class="flow" aria-hidden="true">${Array.from({ length: 5 }, (_, i) => `<b class="${step > i ? "on" : ""}"></b>`).join("")}</div><div class="eyebrow k">${label}</div><h1 id="title" tabindex="-1">${title}</h1><p class="lede">${intro}</p>${content}`;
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
      `Decision ${ix + 1} / 3 &nbsp; · &nbsp; Stellar Testnet &nbsp; · &nbsp; ~3 min total`,
      "Would you clear this upgrade?",
      ix === 0
        ? "You own the wallet balance check. Make three calls before seeing Recount’s findings. The Stellar receipts are real. The index is simulated and we’ve varied the evidence. No wallet needed."
        : "Assess this case independently. The index tracks standard event names. The storage snapshot comes from the closing ledger, independently of the supplied replay.",
      `<section class="panel pad"><div class="line" style="justify-content:space-between;gap:6px;flex-wrap:wrap"><h2 style="margin:0">Closing balances</h2><span class="tag">Ledger ${b.profile.end.toLocaleString("en-US")}</span></div>
 <div class="tablewrap"><table><thead><tr><th>Holder</th><th>Simulated index</th><th>Storage</th></tr></thead>
 <tbody>${snapshot.map((h) => `<tr><td>${h.holder === admin ? "Sender" : "Recipient"}</td><td>${b.report.balances[h.holder]}</td><td>${h.closing}</td></tr>`).join("")}</tbody></table></div>
 <div class="receipts"><p>Before upgrade &nbsp; <code>${event.topics[0].symbol}</code> &nbsp; +${event.data.i128} to sender</p>
 <p class="minor">Replay window &nbsp; ${b.profile.start.toLocaleString("en-US")} – ${b.profile.end.toLocaleString("en-US")} inclusive<br>Supplied ledgers &nbsp; <span class="mono">${ledgers}</span></p></div>
 <details><summary>How to read the evidence</summary><p class="minor">The simulated index counts standard event names. Storage values are raw units from a separately retained end snapshot. The replay should cover every ledger within the window. Each check concerns only this token and these two holders.</p><p class="mono">${b.report.token}</p></details></section>
 <section class="panel pad"><h2>What’s your next step?</h2>${actions.map((s, i) => `<button class="btn choice" id="pick${i}" aria-pressed="${item.before === i}"><b aria-hidden="true">${"ABCDE"[i]}</b>${s}</button>`).join("")}
 <div class="tail">${ix > 0 ? '<button id="back">← Back</button>' : '<span class="minor">Your calls stay on this device.</span>'}<button id="next" class="primary" ${item.before === null ? "disabled" : ""}>${ix === 2 ? "See Recount’s findings" : "Next case"} →</button></div></section>`,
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
      "Review &nbsp; · &nbsp; 3 decisions",
      "Would you change any calls?",
      "Keep or change each decision below. Disagreement is useful. Recount has no permission to edit the index.",
      samples
        .map((item, i) => {
          const { state } = item.result,
            [style, title, reason] = outcomes[state];
          return `<section class="panel pad"><div class="eyebrow">Case ${i + 1} &nbsp; / &nbsp; ${item.name}</div>
 <p style="margin-top:9px">Your call &nbsp; <b>${actions[item.before]}</b></p>
 <div class="reveal ${style}"><h3>${state} &nbsp;·&nbsp; ${title}</h3><p>${reason}</p></div>
 <label for="after${i}">Your decision after review</label><select id="after${i}"><option value="">Keep or change your call…</option>${options(actions, item.after)}</select></section>`;
        })
        .join("") +
        `<div class="tail" style="margin-bottom:25px"><span class="minor" role="status" id="warning"></span><button id="finish" class="primary">Give feedback →</button></div>`,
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
      "Feedback &nbsp; · &nbsp; Final step",
      "Where would this fail for you?",
      "Give one concrete criticism, a step you’d replace or a reason you’d skip Recount. A negative result is useful.",
      `<section class="panel pad"><label for="role" style="margin-top:0">Which role fits best?</label><select id="role"><option value="">Choose a role</option>${options(roles)}</select>
 <label for="use">Would it fit your workflow?</label><select id="use"><option value="">Choose a response</option>${options(use)}</select>
 <label for="note">One thing to fix or test</label><textarea id="note" rows="3" maxlength="420" placeholder="Before I would rely on this, I would check…"></textarea>
 <label for="project">Public project, PR or issue you’ve worked on (optional)</label><input type="text" id="project" maxlength="150" placeholder="A public link or project name">
 <label class="check"><input type="checkbox" id="quote"> You may quote my criticism anonymously in the hackathon submission.</label>
 <p class="minor">Use public examples only. Leave out keys, private logs, customer data and confidential balances. Nothing is submitted automatically.</p><div class="tail"><span id="warning" role="status"></span><button id="preview" class="primary">Preview my feedback ↓</button></div></section>
 <section class="panel pad" id="output" hidden><h2>Review before sharing</h2><textarea id="summary" aria-label="Your feedback" readonly></textarea>
 <p class="minor">Copy and paste in the thread that brought you here. GitHub comments are public and require sign-in. You can also keep this review private.</p>
 <div class="tail"><button id="copy" class="primary">Copy feedback</button><a id="thread" href="https://github.com/Supercoolkayy/recount/issues/1" target="_blank" rel="noopener noreferrer">Open GitHub discussion ↗</a></div>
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
            "Please complete your role, workflow and criticism.";
          el(id).focus();
          return;
        }
      el("summary").value = [
        "Recount · Testnet review v1 · " + roles[val("role")],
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
