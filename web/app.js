(() => {
  "use strict";
  const $ = (k) => document.getElementById(k),
    R = Recount;
  const evidence = R.parseJSON($("inputs").textContent),
    cases = evidence.cases;
  const paths = {
    git: "M9 22v-3.7C5 19.5 5 16 3.5 15.5M15 22v-4c0-1-.3-1.5-.8-1.9 3.2-.4 6.3-1.6 6.3-7a5.5 5.5 0 00-1.6-3.9c.2-.6.7-2-.2-3.5-1.9-.1-3.2.9-4 1.4a14 14 0 00-5.8 0c-.9-.6-2.2-1.5-4-1.4-.8 1.6-.5 2.9-.2 3.5a5.4 5.4 0 00-1.6 4c0 5.3 3 6.5 6.3 6.9-.5.4-.8 1-.8 2.2",
    upload: "M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6",
    down: "M12 3v12m5-5-5 5-5-5M4 15v5h16v-5",
    arrow: "M5 12h14m-6-6 6 6-6 6",
    out: "M7 17 18 6M8 6h10v10",
    check: "M5 12l4 4L19 6",
    warn: "M12 8v5m0 3v.1 M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0",
    pass: "M7 12l3 3 6-6M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0",
    neutral: "M12 16v-5m0-3v-.1M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0",
    block: "M8 8l8 8m-8 0 8-8M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0",
    shield: "M12 2 4 5v6c0 6 4 9 8 11 4-2 8-5 8-11V5L12 2Zm-3 10 2 2 4-5",
    sheet: "M6 3h8l5 5v13H6z M14 3v5h5 M9 13h7m-7 4h5",
    swap: "M3 8h17l-5-5m6 13H4l5 5",
    layers: "M2 8l10-5 10 5-10 5L2 8zm1 5 9 5 9-5M3 17l9 5 9-5",
    plus: "M12 5v14M5 12h14",
    edit: "m4 16 11-11 4 4L8 20l-5 1 1-5Zm11-11 2-2 4 4-2 2",
    x: "M6 6l12 12M18 6 6 18",
    copy: "M9 9h11v12H9zM5 15H3V3h12v2",
    rotate: "M4 10a8 8 0 1 1 1 7M4 4v6h6",
    clock: "M12 6v6l4 2 M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0",
    up: "M12 21V4M5 11l7-7 7 7",
    search: "M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0zm-2 6 6 6",
    lens: "M3 18l5-6 4 3 6-9M3 4v16h18",
  };
  const icon = (key, n = 16) =>
    `<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`;
  const esc = (s) =>
    String(s ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const short = (s) => s.slice(0, 6) + "…" + s.slice(-5),
    sep = (n) => n.toLocaleString("en-US"),
    link = (href, name) =>
      `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(name)} ${icon("out", 13)}</a>`;
  const repo = "https://github.com/Supercoolkayy/recount",
    testnet = "stellar:testnet";
  const labels = {
    legacy: ["Legacy mint", "Upgrade replay"],
    standard: ["Standard mint", "Healthy control"],
    hitz: ["Gravity HITZ", "Historical report"],
    solv: ["SolvBTC", "Transfer check"],
    xsolv: ["xSolvBTC", "Transfer check"],
    custom: ["Imported case", "Local file"],
  };
  const titles = {
    legacy: "Legacy mint upgrade",
    standard: "Standard mint upgrade",
    hitz: "Gravity HITZ upgrade",
    solv: "SolvBTC transfers",
    xsolv: "xSolvBTC transfers",
    custom: "Imported case",
  };
  const statuses = {
    MATCH: ["pass", "Matched"],
    DIVERGENCE: ["block", "Event mismatch"],
    REVIEW: ["warn", "Review required"],
    NO_COMPLETE_REPORT: ["neutral", "No full report"],
    INCOMPLETE: ["block", "Incomplete evidence"],
  };
  const network = (n) =>
    n === testnet ? "Testnet" : n === "stellar:pubnet" ? "Mainnet" : "Local";
  const txLink = (id, n) =>
    n === "local"
      ? esc(short(id))
      : link(
          `https://horizon${n === testnet ? "-testnet" : ""}.stellar.org/transactions/${id}`,
          short(id),
        );
  let active = "legacy",
    page = "review",
    mode = "original",
    selected = "",
    editHolder = "",
    amount = "",
    packet,
    original,
    bundle,
    p,
    idx,
    toastTimer;
  const fmt = (s) => (s == null ? "—" : R.display(s, p.decimals));
  const num = (s) => fmt(s).replaceAll(",", "").replace("−", "-");
  function setCase(key) {
    active = key;
    page = "review";
    mode = "original";
    bundle = cases[key];
    p = bundle.profile;
    original = R.review(bundle);
    if (original.state === "INCOMPLETE") throw Error(original.reason);
    selected = (
      original.holders.find(
        (h) => h.difference !== null && h.difference !== "0",
      ) || original.holders[0]
    ).holder;
    editHolder = selected;
    amount = "";
    render(true);
  }
  function library() {
    const list = Object.keys(cases);
    const buttons = (ks) =>
      ks
        .map((k) => {
          const status = statuses[R.review(cases[k]).state][0];
          return `<button class="selectcase" aria-current="${active === k}" data-key="${k}"><span class="caseicon ${status}">${icon(status === "neutral" ? "layers" : status, 18)}</span><span><b>${labels[k][0]}</b><small>${labels[k][1]}</small></span></button>`;
        })
        .join("");
    $("drawer").innerHTML =
      `<div class="library"><div class="line"><h3>Case library</h3><span class="counter">${list.length}</span></div>
 ${cases.custom ? '<div class="category eyebrow">Local import</div>' + buttons(["custom"]) : ""}
 <div class="category eyebrow">Stellar Testnet</div>${buttons(["legacy", "standard"])}
 <div class="category eyebrow">Stellar Mainnet</div>${buttons(["hitz", "solv", "xsolv"])}
 <div class="privacy"><div class="line tight">${icon("shield", 16)}<b>Read-only workspace</b></div><p>Files stay in this browser. No wallet connection or signing required.</p></div></div>
 <label class="mobilepicker"><span class="eyebrow">Case library</span><select class="focusselect" id="selectCase">${list.map((k) => `<option value="${k}" ${k === active ? "selected" : ""}>${labels[k][0]} · ${network(cases[k].profile.network)}</option>`).join("")}</select></label>`;
    $("selectCase").onchange = (e) => setCase(e.target.value);
  }
  function owner(h) {
    if (active === "custom" || active === "solv" || active === "xsolv")
      return (
        "Holder " +
        (original.holders.findIndex((a) => a.holder === h.holder) + 1)
      );
    if (h.opening !== "0") return "Sender";
    return active === "hitz" ? "Receiving pool" : "Recipient";
  }
  function banner(title, desc) {
    return `<div class="mast"><div class="crumb">${icon("layers", 15)}<strong>Stellar ${network(p.network)}</strong> / ${esc(p.symbol || "Token")} / ${esc(short(p.token))}</div>
 <div class="line"><div class="line headrow"><h1>${esc(title)}</h1>${page === "review" ? `<span class="status ${idx[0]}">${icon(idx[0], 14)}${idx[1]}</span>` : ""}</div>
 <div class="tools"><button class="btn" data-action="export">${icon("down")}Export review</button></div></div><p class="sub">${esc(desc)}</p></div>`;
  }
  function statusMessage() {
    const r = packet.result;
    if (r.state === "INCOMPLETE")
      return [
        "Evidence gap",
        "The comparison stopped. " + r.reason + ". No correction is available.",
      ];
    if (r.state === "DIVERGENCE")
      return [
        "A movement is missing or inconsistent",
        "An event and the recorded balance change disagree. Restoring the opening alone cannot reconcile this case. Check the original transaction.",
      ];
    if (r.state === "NO_COMPLETE_REPORT") {
      const negative = r.holders.filter(
        (h) => BigInt(h.fromZero) < 0n && BigInt(h.closing) > 0n,
      ).length;
      return [
        "No complete index report",
        `${negative} of ${r.holders.length} positions have negative net flow but positive storage. The observed movements reconcile. A negative sum alone cannot establish an index error.`,
      ];
    }
    if (r.state === "MATCH")
      return [
        mode === "mapped"
          ? "The rebuilt index matches storage"
          : "Every reported balance matches",
        `${r.holders.length} holders checked. ${active === "standard" && mode === "original" ? "The index recognized the original mint and carried 100 units through the upgrade. " : ""}No correction suggested.`,
      ];
    if (!r.proposal.length)
      return [
        "The discrepancy needs investigation",
        "The supplied report differs from storage, but the difference does not fit a missing opening. No correction suggested.",
      ];
    if (active === "legacy" && mode === "original")
      return [
        "The index skipped the opening 100 units",
        "The old contract emitted mint_event. The standard-only index missed that credit and counted both transfers. Replaying the original mint restores the sender to 65. The recipient already matches.",
      ];
    return [
      "The difference fits a missing opening",
      `Starting from zero reproduces the mismatch for ${r.proposal.length} holder${r.proposal.length === 1 ? "" : "s"}. Verify the earlier history with the index operator. No records have been changed.`,
    ];
  }
  function scenarioBar() {
    const keys = Studio.options(bundle, original);
    return `<div class="line scenario"><div class="tabgroup" role="group" aria-label="Replay scenario">${keys.map((k) => `<button data-mode="${k}" aria-pressed="${mode === k}">${k === "amount" ? icon("edit", 13) : ""}${Studio.modes[k]}</button>`).join("")}</div>${mode === "original" ? '<span class="tagline">' + icon("clock", 14) + (bundle.simulation === true ? " Imported simulation</span>" : active === "custom" ? " Imported inputs</span>" : " Original inputs</span>") : '<span class="chip warn">Local simulation</span>'}</div>`;
  }
  function holderCard() {
    const r = packet.result,
      [title, description] = statusMessage();
    const notice = `<div class="callout ${idx[0]}">${icon(idx[0], 19)}<div><strong>${esc(title)}</strong><p>${esc(description)}</p></div>${r.proposal.length ? '<button class="btn" data-mode="mapped">Rebuild index ' + icon("arrow", 14) + "</button>" : mode !== "original" ? '<button class="btn" data-mode="original">Reset ' + icon("rotate", 14) + "</button>" : ""}</div>`;
    const note = packet.note ? `<p class="extra">${esc(packet.note)}</p>` : "";
    if (!r.holders)
      return `<section class="panel pad">${notice}${note}</section>`;
    const h = r.holders.find((a) => a.holder === selected) || r.holders[0];
    const symbol = esc(p.symbol || "units"),
      obs = h.reported === null,
      drift = r.state === "DIVERGENCE";
    const second = drift ? h.replay : obs ? h.fromZero : h.reported;
    const diff = drift
      ? String(BigInt(h.closing) - BigInt(h.replay))
      : obs
        ? h.opening
        : h.difference;
    let metrics = [
      ["Contract storage", h.closing, "good", "bullet"],
      [
        drift ? "Event replay" : obs ? "Net flow" : "Index report",
        second,
        BigInt(second) < 0n ? "negative" : "",
        "bullet index",
      ],
      [obs && !drift ? "Opening" : "Difference", diff, "", ""],
    ];
    const long = metrics.some((m) => fmt(m[1]).length > 10);
    return `<section class="panel pad"><div class="line"><h2>Balance comparison</h2><select id="focus" aria-label="Inspect holder" class="focusselect">${r.holders.map((a) => `<option ${a.holder === selected ? "selected" : ""} value="${esc(a.holder)}">${owner(a)} · ${esc(short(a.holder))}</option>`).join("")}</select></div>
 <div class="metrics ${long ? "longs" : ""}">${metrics.map(([label, value, color, dot]) => `<div class="metric"><small>${dot ? `<i class="${dot}"></i>` : ""}${label}</small><div class="value ${color} ${long ? "long" : ""}">${esc(fmt(value))}<span>${symbol}</span></div></div>`).join("")}</div>
 <div class="plot" id="chart"></div>${notice}${note}</section>`;
  }
  function plot() {
    const box = $("chart");
    if (!box) return;
    const r = packet.result,
      h = r.holders.find((a) => a.holder === selected) || r.holders[0],
      drift = r.state === "DIVERGENCE";
    const obs = h.reported === null;
    const series = [{ label: r.opening ? "Mint" : "Opening", x: h.opening }];
    let a = BigInt(h.opening),
      b = drift ? a : obs ? 0n : BigInt(h.reported) - BigInt(h.fromZero);
    series[0].y = String(b);
    let i = 0;
    for (const t of r.timeline) {
      const d = t.deltas.find((v) => v.holder === h.holder);
      if (!d && !t.upgrade) continue;
      if (d) {
        a = BigInt(d.closing);
        b += BigInt(d.eventDelta);
      }
      const tag = t.upgrade
        ? "Upgrade"
        : (t.rows[0]?.type === "transfer" || !t.rows.length
            ? "Transfer "
            : "Event ") + ++i;
      series.push({ label: tag, x: String(a), y: String(b) });
    }
    if (series.length === 1) series.push({ ...series[0], label: "Closing" });
    const w = box.clientWidth || 690,
      H = w < 520 ? 180 : 210,
      L = w < 480 ? 44 : 60,
      end = w - 35,
      T = 21,
      B = H - 37;
    const scale = 10 ** p.decimals,
      val = (n) => Number(n) / scale,
      values = series.flatMap((d) => [val(d.x), val(d.y)]);
    let lo = Math.min(0, ...values),
      hi = Math.max(0, ...values);
    if (lo === hi) hi = 1;
    const step = (hi - lo) / 4,
      unit = 10 ** Math.floor(Math.log10(step)),
      gap =
        [1, 2, 2.5, 5, 10].map((n) => n * unit).find((n) => n >= step) || step;
    lo = Math.floor(lo / gap) * gap;
    hi = Math.ceil(hi / gap) * gap;
    const x = (i) => L + (i * (end - L)) / (series.length - 1),
      y = (n) => B - ((n - lo) / (hi - lo)) * (B - T);
    const compact = (n) =>
      n === 0
        ? "0"
        : Math.abs(n) < 0.01 || Math.abs(n) > 1e11
          ? n.toExponential(1)
          : n.toLocaleString("en-US", {
              notation: "compact",
              maximumSignificantDigits: 3,
            });
    let svg = `<svg role="img" aria-label="Contract storage and ${obs ? "net flow" : drift ? "event replay" : "index reconstruction"} by movement. See the values in the event table." class="graph" viewBox="0 0 ${w} ${H}" style="height:${H}px"><defs><linearGradient id="shade" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#0b967e" stop-opacity=".12"/><stop offset="100%" stop-color="#eb9368" stop-opacity=".055"/></linearGradient></defs>`;
    for (let j = 0; j <= Math.round((hi - lo) / gap); j++) {
      let n = lo + j * gap;
      if (Math.abs(n) < gap * 1e-5) n = 0;
      svg += `<path d="M${L - 3} ${y(n)} H${end + 4}" stroke="${n === 0 ? "#ccd8d7" : "#e4eae9"}" stroke-dasharray="${n === 0 ? "0" : "4 4"}"/><text class="tick" text-anchor="end" x="${L - 12}" y="${y(n) + 4}">${esc(compact(n))}</text>`;
    }
    const coords = (k) => series.map((v, j) => x(j) + "," + y(val(v[k])));
    const pts = coords("x"),
      other = coords("y");
    const same = series.every((d) => d.x === d.y);
    svg += `<polygon points="${pts.concat(other.slice().reverse()).join(" ")}" fill="url(#shade)"/>`;
    const max = Math.max(2, Math.floor((end - L) / 76));
    series.forEach((d, j) => {
      if (
        j !== series.length - 1 &&
        j % Math.ceil(series.length / max) !== 0 &&
        series.length * 72 > end - L + 72
      )
        return;
      if (j > 0 && j < series.length - 1 && x(series.length - 1) - x(j) < 63)
        return;
      svg += `<path d="M${x(j)} ${T - 3}V${B + 5}" stroke="#dce5e4" stroke-dasharray="3 4"/><text x="${x(j)}" y="${H - 9}" text-anchor="middle">${esc(w < 405 ? d.label.replace("Transfer ", "Tx ") : d.label)}</text>`;
    });
    svg += `<polyline points="${pts.join(" ")}" fill="none" stroke="#098470" stroke-width="${same ? 4 : 3}" stroke-linejoin="round"/><polyline points="${other.join(" ")}" fill="none" stroke="#e16c35" stroke-width="${same ? 1.8 : 2.6}" stroke-dasharray="7 5" stroke-linejoin="round"/>`;
    series.forEach((d, j) => {
      if (
        series.length > 45 &&
        j % Math.ceil(series.length / 30) &&
        j !== series.length - 1
      )
        return;
      svg += `<g><title>${esc(d.label + " · " + fmt(d.x) + " / " + fmt(d.y))}</title><circle cx="${x(j)}" cy="${y(val(d.x))}" r="${same ? 6 : 4.6}" stroke="#098470" fill="white" stroke-width="2.7"/><rect width="8.5" height="8.5" x="${x(j) - 4.25}" y="${y(val(d.y)) - 4.25}" rx="2" fill="#e16c35" stroke="#fff" stroke-width="1.5"/></g>`;
    });
    const desc = obs
      ? "The dashed line shows cumulative event flow from zero."
      : drift
        ? "The dashed line uses the altered event list."
        : same
          ? "Both series overlap."
          : active === "legacy" && mode === "original"
            ? "Dashed line shows our simulated standard-only index."
            : "Earlier index points are inferred from the closing report and events.";
    box.innerHTML =
      svg + `</svg><p class="small" style="padding:0 0 15px">${desc}</p>`;
  }
  function holders() {
    const r = packet.result;
    if (!r.holders) return "";
    const label = {
      CONSISTENT_WITH_ZERO_START: ["warn", "Check opening"],
      AGREES: ["pass", "Matched"],
      CHECK_EVENTS: ["block", "Check events"],
      NO_REPORTED_VALUE: ["neutral", "Unreported"],
      UNEXPLAINED_REPORT_DIFFERENCE: ["warn", "Investigate"],
    };
    return `<section class="panel"><div class="line headcard"><h2>Holder balances</h2><span class="subtitle">${r.holders.length} positions · ${r.proposal.length} proposed change${r.proposal.length === 1 ? "" : "s"}</span></div>
 <div class="tablewrap"><table><thead><tr><th>Holder</th><th class="num">Opening</th><th class="num">Storage</th><th class="num">Reported</th><th class="num">Difference</th><th>Finding</th></tr></thead><tbody>${r.holders
   .map((h) => {
     const [style, msg] = label[h.finding];
     return `<tr class="${h.holder === selected ? "selrow" : ""}"><td><button class="rowbtn" data-owner="${h.holder}"><i class="bullet ${h.holder === selected ? "" : "none"}"></i><span><b>${owner(h)}</b><small class="mono">${short(h.holder)}</small></span></button></td>${[h.opening, h.closing, h.reported, h.difference].map((n) => `<td class="num ${n?.startsWith("-") ? "negative" : ""}">${fmt(n)}</td>`).join("")}<td><span class="chip ${style}">${msg}</span></td></tr>`;
   })
   .join("")}</tbody></table></div></section>`;
  }
  function trace(r) {
    if (!r.timeline) return "";
    const ts = [...(r.opening?.timeline || []), ...r.timeline];
    return `<section class="panel"><div class="line headcard"><h2>Event trace</h2><small>${r.ledgerCount + (r.opening?.ledgerCount || 0)} linked ledgers · ${sep(r.transactionsExamined + (r.opening?.transactionsExamined || 0))} transactions screened</small></div><div class="tablewrap"><table><thead><tr><th>Activity</th><th>Ledger</th><th class="num">Event change</th><th class="num">Storage change</th><th>Receipt</th></tr></thead><tbody>${ts
      .map((t) => {
        const d = t.deltas.find((x) => x.holder === selected),
          ev = t.events.join(", ") || (d ? "Missing event" : "Reference only"),
          name = t.upgrade ? "Code upgrade" : ev;
        return `<tr><td><div class="entry"><i class="caseicon">${icon(t.upgrade ? "up" : t.rows[0]?.type === "mint" ? "plus" : "swap", 15)}</i><span>${esc(name)}${t.upgrade ? `<small class="mono">${short(t.upgrade.from)} → ${short(t.upgrade.to)}</small>` : ""}</span></div></td><td>${sep(t.ledger)}</td><td class="num">${fmt(d?.eventDelta)}</td><td class="num">${fmt(d?.storageDelta)}</td><td class="mono">${txLink(t.tx, r.network)}</td></tr>`;
      })
      .join("")}</tbody></table></div></section>`;
  }
  function source() {
    return active === "custom"
      ? "Imported locally. Validate the supplied profile, archive and report source independently."
      : active === "hitz"
        ? `Third-party example from ${link("https://github.com/stellar/wallet-backend/issues/824", "tolgayayci’s wallet-backend reproduction")}. This historical report does not establish a present wallet error or a financial loss.`
        : active === "legacy" || active === "standard"
          ? "Real Testnet contract calls. The report comes from our simulated event index. UNIT has no monetary value."
          : "Public Mainnet records from December 25, 2026. No live wallet totals were collected.";
  }
  function evidenceView() {
    const r = original,
      m = evidence.run.cases.find(
        (c) => c.token === p.token && active === c.name,
      );
    const rows = [
      ["Contract", p.token],
      ["Previous Wasm", p.previousVersion],
      ["Current Wasm", p.version],
      ["Last ledger hash", p.lastHash],
      ...r.holders.map((h) => [owner(h), h.holder]),
    ];
    return (
      banner(
        "Evidence",
        "Original inputs for " +
          titles[active] +
          ". Scenario edits stay in the review tab.",
      ) +
      `<section class="panel pad">
 <div class="line"><h2>Source records</h2><div class="tools"><button class="btn" data-action="bundle">${icon("down")}Case JSON</button>${bundle.report ? `<button class="btn" data-action="report">${icon("down")}Index report</button>` : ""}</div></div>
 <p class="sub">${source()}</p><div class="keys"><div><small>Ledger range</small><span class="mono">${sep(r.opening?.start || p.start)} – ${sep(p.end)}</span></div><div><small>Report source</small><span class="mono">${esc(bundle.report?.source || "Not supplied")}</span></div>${rows
   .filter((v) => v[1])
   .map(
     ([k, v]) =>
       `<div><small>${esc(k)}</small><span class="mono">${esc(v)}</span><button class="flat" title="Copy ${esc(k)}" aria-label="Copy ${esc(k)}" data-copy="${esc(v)}">${icon("copy")}</button></div>`,
   )
   .join("")}</div>
 ${m ? `<div class="help">Deploy ${txLink(m.deploy.tx, p.network)} · Legacy code ${txLink(evidence.run.uploads.legacy.tx, p.network)} · Current code ${txLink(evidence.run.uploads.current.tx, p.network)}<p>Inspect all twelve archived ledgers and the deployment journal in ${link(repo + "/tree/main/evidence/testnet", "the repository")}. Testnet history can expire.</p></div>` : ""}
 <details><summary>Review the verification profile</summary><pre>${esc(JSON.stringify(p, null, 2))}</pre></details></section>${trace(r)}
 <section class="panel pad docs"><h2>Verify independently</h2><p>Recount checks the consistency of a supplied extract. The RPC provider and report author are trust assumptions. The archived Testnet verifier checks the original metadata and both uploaded Wasm hashes independently from the browser engine.</p>
 <pre>python tools/verify.py --bundles\npython tools/verify.py --refetch --bundles</pre><p>Re-fetch needs an internet connection and the original ledgers within RPC retention. The first command works offline. ${link(repo + "/blob/main/tools/VERIFY.md", "Verifier notes")}</p></section>`
    );
  }
  function guide() {
    return `<div class="mast"><h1>Review a token upgrade</h1><p class="sub">Compare one closed ledger across the token contract and the index that a wallet reads.</p></div>
 <section class="panel pad docs"><h2>Try a two-minute release check</h2><ol><li>Open <b>Legacy mint</b>. A real test token credited 100, changed its code, then sent 25 and 10. The simulated index knows only the new names. It shows −35. The contract stores 65.</li><li>Choose <b>Rebuild index</b>. Recount reads the old event under its original code version and adds later changes. Both balances now agree. No wallet is edited.</li><li>Choose <b>Drop event</b> or <b>Remove ledger</b>. The check withholds every proposed change. Use <b>Edit balance</b> to try an unexplained one-unit difference.</li><li>Compare <b>Standard mint</b>. Both versions emit familiar names. The same upgrade and transfers pass from the beginning.</li></ol><button class="primary" data-key="legacy">Start the replay ${icon("arrow")}</button></section>
 <section class="panel pad docs"><h2>Use your own records</h2><p>Prepare one JSON object with <code>data</code>, <code>profile</code> and <code>report</code>. An optional <code>opening</code> supplies the preceding version. You can also import an index report alone for the selected case. The report must identify the network, contract, precision, ledger, hash, source and raw balances as integer strings.</p>
 <div class="tools"><button class="btn" data-action="bundle">${icon("down")}Download case format</button><button class="btn" data-action="import">${icon("upload")}Import case</button></div>
 <h3>From a clean checkout</h3><pre>node engine/audit.cjs evidence/legacy.json\nnode engine/audit.cjs --ci evidence/standard.json</pre>
 <p>Run the second command with your own case in CI. A full match returns 0. Review, missing reports or event divergence return 1. Invalid or incomplete evidence returns 2. ${link(repo + "/blob/main/tools/from_rpc.md", "Collect another contract from RPC")}</p></section>
 <section class="panel pad docs"><h2>What the numbers mean</h2><p>For each holder, Recount compares event changes to persistent <code>Balance</code> changes in every observed operation. The difference in the holder table is closing storage minus the supplied report. A zero-start match is one possible explanation for a discrepancy.</p><p>A negative flow alone is normal. Unexplained differences, missing data or an unsupported layout require investigation. A proposed total is conditional on the report and pinned ledger. Recount never writes to a wallet, index or network.</p><p>These examples use a restricted Soroban storage profile. Offsetting errors inside one operation, omitted raw history and a dishonest report require independent checks. ${link(repo + "/blob/main/engine/README.md", "Read the scope and assumptions")}</p></section>`;
  }
  function render(top = false) {
    packet = Studio.run(bundle, mode, editHolder, amount);
    idx = statuses[packet.result.state];
    library();
    for (const b of document.querySelectorAll("nav button"))
      b.setAttribute(
        "aria-current",
        page === b.dataset.page ? "page" : "false",
      );
    $("main").innerHTML =
      page === "guide"
        ? guide()
        : page === "evidence"
          ? evidenceView()
          : banner(
              titles[active],
              active === "legacy" || active === "standard"
                ? "Compare real contract storage with a simulated index after two transfers."
                : active === "hitz"
                  ? "Historical Mainnet comparison using the reported balances from wallet-backend #824."
                  : active === "custom"
                    ? "Review the supplied records against the selected contract and ledger."
                    : "Check net movement against storage without assuming an opening of zero.",
            ) +
            scenarioBar() +
            holderCard() +
            holders() +
            trace(packet.result) +
            `<p class="source">${source()}</p>`;
    if ($("focus"))
      $("focus").onchange = (e) => {
        selected = e.target.value;
        render();
      };
    plot();
    if (top) window.scrollTo(0, 0);
  }
  function notify(msg) {
    clearTimeout(toastTimer);
    $("toast").hidden = false;
    $("toast").textContent = msg;
    toastTimer = setTimeout(() => ($("toast").hidden = true), 3300);
  }
  function save(obj, kind) {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(obj, null, 2) + "\n"], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "recount-" + active + "-" + kind + ".json";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }
  function modal(title, content) {
    const d = $("modal");
    d.innerHTML = `<div class="line"><h2 id="modalTitle">${title}</h2><button class="iconbtn" data-action="close" aria-label="Close">${icon("x", 20)}</button></div>${content}<div id="problem" class="error" role="alert"></div>`;
    d.showModal();
  }
  function edit() {
    const h = original.holders.find((a) => a.holder === selected);
    modal(
      "Simulate a report",
      `<p class="sub">Change only the closing total for ${owner(h).toLowerCase()} <span class="mono">${esc(short(h.holder))}</span>. All other totals start from the original report.</p>
 <label for="entry">Reported amount in ${esc(p.symbol || "token units")}</label><input id="entry" inputmode="text" maxlength="65" value="${num(h.reported ?? h.closing)}">
 <div class="tools"><button id="exact" class="btn">Use stored total</button><button id="minus" class="btn">One unit short</button></div>
 <p class="hint">${p.decimals} decimal places · This only affects the local comparison.</p><div class="line end"><button class="primary" id="apply">Run comparison ${icon("arrow")}</button></div>`,
    );
    $("exact").onclick = () => ($("entry").value = num(h.closing));
    $("minus").onclick = () =>
      ($("entry").value = num(BigInt(h.closing) - 10n ** BigInt(p.decimals)));
    $("apply").onclick = () => {
      try {
        const raw = $("entry").value;
        Studio.parseAmount(raw, p.decimals);
        editHolder = selected;
        amount = raw;
        mode = "amount";
        render();
        $("modal").close();
      } catch (e) {
        $("problem").textContent = e.message;
      }
    };
    $("entry").onkeydown = (e) => {
      if (e.key === "Enter") $("apply").click();
    };
    $("entry").select();
  }
  function importCase() {
    modal(
      "Import a case",
      `<p class="sub">Open a Recount case, or supply a new index report for <b>${esc(titles[active])}</b>. Files are processed locally.</p><label class="drop" id="drop" for="file" tabindex="0">${icon("upload", 25)}<b>Select or drop a JSON file</b><small>Up to 16 MiB · No private keys or personal data</small></label><input id="file" type="file" accept=".json,application/json" hidden>
 <details id="pastebox"><summary>Paste JSON instead</summary><textarea spellcheck="false" id="paste" placeholder="Paste a case or index report" aria-label="Paste JSON"></textarea><button id="pasteBtn" class="primary">Check input</button></details><div class="line spacer"><button class="flat" data-action="bundle">${icon("down")}Example case</button>${bundle.report ? '<button class="flat" data-action="report">Example report</button>' : ""}</div>`,
    );
    const input = (raw) => {
      try {
        const json = R.parseJSON(raw);
        const candidate = json?.balances ? { ...bundle, report: json } : json;
        const checked = R.review(candidate);
        if (checked.state === "INCOMPLETE") throw Error(checked.reason);
        if (checked.timeline.length > 1000 || checked.holders.length > 400)
          throw Error("Use the command line for larger cases.");
        cases.custom = candidate;
        setCase("custom");
        $("modal").close();
        notify("Imported locally · " + statuses[checked.state][1]);
      } catch (e) {
        $("problem").textContent =
          "Import stopped. " + String(e.message).slice(0, 250);
      }
    };
    const file = async (f) => {
      if (!f || f.size > 16 * 1024 * 1024) {
        $("problem").textContent = "Choose one JSON file up to 16 MiB.";
        return;
      }
      try {
        const raw = new TextDecoder("utf-8", { fatal: true }).decode(
          await f.arrayBuffer(),
        );
        if ($("modal").open && $("drop") === drop) input(raw);
      } catch (e) {
        if ($("problem"))
          $("problem").textContent = "Choose a readable UTF-8 file.";
      }
    };
    const drop = $("drop");
    drop.ondragover = (e) => {
      e.preventDefault();
      drop.classList.add("over");
    };
    drop.ondragleave = () => drop.classList.remove("over");
    drop.ondrop = (e) => {
      e.preventDefault();
      drop.classList.remove("over");
      file(e.dataTransfer.files[0]);
    };
    drop.onkeydown = (e) => {
      if (["Enter", " "].includes(e.key)) {
        e.preventDefault();
        $("file").click();
      }
    };
    $("file").onchange = (e) => file(e.target.files[0]);
    $("pasteBtn").onclick = () => input($("paste").value);
  }
  function exportReview() {
    const r = packet.result;
    modal(
      "Export review",
      `<p class="sub">${esc(titles[active])} · ${esc(Studio.modes[mode])}</p>
 <div class="callout ${idx[0]} spacer">${icon(idx[0])}<div><strong>${idx[1]}</strong><p>${esc(statusMessage()[1])}</p></div></div>
 ${r.proposal.map((c) => `<p class="spacer"><span class="mono">${short(c.holder)}</span> · ${fmt(c.ifReported)} → <b>${fmt(c.candidateAtEnd)}</b> ${esc(p.symbol || "")}</p>`).join("")}
 <p class="sub">The review records the diagnosis, holder IDs and exact amounts. The case file contains the original inputs for a new review. ${packet.simulation ? "The diagnosis is labeled as simulated." : ""}</p>
 <div class="tools spacer"><button class="primary" id="downloadReview">${icon("down")}Review JSON</button><button class="btn" data-action="bundle">Original case</button><button class="btn" id="print">Print / PDF</button></div>
 <div class="help spacer"><div class="line"><b>CI check · exit ${r.state === "INCOMPLETE" ? 2 : r.state === "MATCH" ? 0 : 1}</b>${packet.simulation ? '<button class="btn" id="saveSimulation">Save simulation</button>' : ""}</div>
 <p class="small spacer">Run this command from the project root with the downloaded ${packet.simulation ? "simulation" : "case"} file. Only an exact, complete match passes.</p>
 <div class="mono spacer">node engine/audit.cjs --ci recount-${active}-${packet.simulation ? "simulation" : "case"}.json</div></div>`,
    );
    if (packet.simulation) {
      $("saveSimulation").onclick = () =>
        save(
          {
            ...packet.bundle,
            simulation: true,
            scenario: mode,
            simulationNote: packet.note,
          },
          "simulation",
        );
    }
    $("downloadReview").onclick = () => {
      save(
        {
          format: "recount-review-v1",
          title: titles[active],
          scenario: mode,
          localSimulation: packet.simulation || bundle.simulation === true,
          caseSource:
            active === "custom"
              ? "User-supplied, unverified"
              : active === "legacy" || active === "standard"
                ? "Stellar Testnet receipts and simulated standard-only index"
                : "Public historical inputs",
          changes: packet.note,
          affectedLedger: packet.affected,
          network: p.network,
          contract: p.token,
          finalLedger: p.end,
          ledgerHash: p.lastHash,
          decimals: p.decimals,
          report: packet.bundle.report,
          result: r,
          scope:
            "Read-only comparison. Totals are raw integer strings. Recheck the original archive and report before acting.",
        },
        mode + "-review",
      );
      $("modal").close();
    };
    $("print").onclick = () => {
      $("modal").close();
      page = "review";
      render();
      window.print();
    };
  }
  $("repo").innerHTML = icon("git", 21);
  $("imp").innerHTML = icon("upload", 16) + "Import case";
  document.addEventListener("click", async (e) => {
    const el = e.target.closest("button");
    if (!el) return;
    const d = el.dataset;
    if (d.key) return setCase(d.key);
    if (d.page) {
      page = d.page;
      render(true);
      return;
    }
    if (d.mode) {
      if (d.mode === "amount") return edit();
      mode = d.mode;
      render();
      return;
    }
    if (d.owner) {
      selected = d.owner;
      render();
      $("focus")?.focus();
      return;
    }
    if (d.copy) {
      try {
        await navigator.clipboard.writeText(d.copy);
        notify("Copied to clipboard");
      } catch {
        notify("Select the text to copy it manually.");
      }
      return;
    }
    switch (d.action) {
      case "home":
        return setCase("legacy");
      case "close":
        return $("modal").close();
      case "export":
        return exportReview();
      case "import":
        return importCase();
      case "report":
        return save(bundle.report, "report");
      case "bundle":
        return save(bundle, "case");
    }
  });
  window.addEventListener("resize", plot);
  setCase("legacy");
})();
