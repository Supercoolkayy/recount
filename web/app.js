(() => {
  "use strict";
  const $ = (k) => document.getElementById(k),
    R = Recount;
  const evidence = R.parseJSON($("inputs").textContent),
    cases = evidence.cases;
  cases.missed = Studio.missedPayment(cases.standard);
  if (evidence.upstreamReport)
    cases.upstream = Studio.readInput(
      JSON.stringify(evidence.upstreamReport),
      cases.hitz,
    ).bundle;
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

  paths.chevron = "M6 9l6 6 6-6";
  paths.adjust = "M4 7h10m4 0h2M4 17h2m4 0h10M14 5h4v4h-4zM6 15h4v4H6z";
  paths.folder = "M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v10H3z";
  paths.info = "M12 11v5m0-9v.1M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0";
  const titles = {
    legacy: "Missed credit",
    standard: "Standard credit",
    missed: "Missed payment",
    hitz: "Gravity HITZ",
    upstream: "Upstream replay",
    solv: "SolvBTC",
    xsolv: "xSolvBTC",
    custom: "My import",
  };
  const statuses = {
    MATCH: ["pass", "Balances match"],
    DIVERGENCE: ["block", "Event mismatch"],
    REVIEW: ["warn", "Balance mismatch"],
    NO_COMPLETE_REPORT: ["neutral", "Report needed"],
    INCOMPLETE: ["block", "Missing records"],
  };
  const modes = {
    original: "As reported",
    mapped: "Rebuild index",
    event: "Remove a payment event",
    ledger: "Remove a ledger",
    amount: "Edit reported balance",
  };
  const txLink = (id, n) =>
    n === "local"
      ? esc(short(id))
      : link(
          `https://horizon${n === testnet ? "-testnet" : ""}.stellar.org/transactions/${id}`,
          short(id),
        );
  let active,
    mode,
    selected,
    editHolder,
    amount,
    packet,
    original,
    bundle,
    p,
    idx,
    toastTimer,
    section = "holders";
  const fmt = (s) => (s == null ? "—" : R.display(s, p.decimals)),
    num = (s) => fmt(s).replaceAll(",", "").replace("−", "-");
  function setCase(k, top = true) {
    const next = cases[k],
      base = R.review(next);
    if (base.state === "INCOMPLETE") throw Error(base.reason);
    active = k;
    // Link only to built-in examples. Keep imported accounts and adjustments local.
    const route = Object.keys(sharedCases).find((hash) => sharedCases[hash] === k) || "#app";
    if (location.hash !== route && location.protocol !== "file:")
      history.replaceState(null, "", route);
    bundle = next;
    p = bundle.profile;
    original = base;
    selected = (Studio.mismatch(original) || original.holders[0]).holder;
    mode = "original";
    section = "holders";
    editHolder = selected;
    amount = "";
    render(top);
  }
  function owner(h) {
    if (active === "custom" || active === "solv" || active === "xsolv")
      return (
        "Holder " +
        (original.holders.findIndex((a) => a.holder === h.holder) + 1)
      );
    if (h.opening !== "0") return "Sender";
    return active === "hitz" || active === "upstream"
      ? "Receiving pool"
      : "Recipient";
  }
  const focused = () =>
    packet.result.holders?.find((a) => a.holder === selected) ||
    packet.result.holders?.[0];
  const affectedByEvent = (h) =>
    packet.result.timeline.some((t) =>
      t.deltas.some((d) => d.holder === h.holder && d.residual !== "0"),
    );
  const missed = () => active === "missed" && mode === "original";
  const requestButton = (style = "btn") =>
    Studio.canRequest(bundle)
      ? `<button class="${style}" data-action="request">${icon("sheet")}Request wallet report</button>`
      : "";
  function statusMessage() {
    const r = packet.result,
      h = focused();
    if (r.state === "INCOMPLETE")
      return [
        "A ledger is missing",
        mode === "ledger"
          ? `Ledger ${sep(packet.affected)} is missing. Restore it to check the full history.`
          : `The check stopped. ${r.reason}`,
      ];
    if (r.state === "DIVERGENCE" && !affectedByEvent(h))
      return [
        "These events agree",
        "A different account has an event mismatch. Resolve it before comparing wallet balances.",
      ];
    if (r.state === "DIVERGENCE")
      return [
        mode === "event" ? "Missing payment event" : "Events don’t add up",
        mode === "event"
          ? `The balance changed on Stellar, but the payment event at ledger ${sep(packet.affected)} is missing.`
          : "The recorded events don’t explain the change on Stellar. Check the transaction receipts.",
      ];
    if (p.observationOnly)
      return [
        "Observation only",
        "This case checks events against storage. Net transfers can be negative even when the balance is positive. Wallet comparisons are disabled.",
      ];
    if (r.state === "NO_COMPLETE_REPORT" && h.reported === null)
      return [
        "Wallet report needed",
        Studio.canRequest(bundle)
          ? "Net transfers alone don’t tell you the balance. Request every touched account’s total at this ledger."
          : "This simulation has no reported balance for this account. Use the original case to request a report.",
      ];
    if (r.state === "MATCH")
      return [
        "Balances match",
        mode === "mapped" && active === "upstream"
          ? "Starting with the stored opening balance makes both accounts match. This local replay still needs an operator report for release."
          : mode === "mapped"
          ? "Counting the opening balance brings the local replay in line with Stellar. The release check still needs an operator report."
          : `The reported totals agree with Stellar for ${r.holders.length === 1 ? "this account" : r.holders.length === 2 ? "both accounts" : `all ${r.holders.length} accounts`}. ${r.gate.pass ? "The operator attested to this snapshot. Verify its source separately." : "This comparison alone can’t clear the release check."}`,
      ];
    if (h.finding === "AGREES")
      return [
        "This balance matches",
        r.state === "NO_COMPLETE_REPORT"
          ? "At least one other account is missing from the report."
          : "Another account has a difference. Select it below to see what changed.",
      ];
    if (h.difference === null)
      return [
        "No balance reported",
        "Import a wallet report that includes this account.",
      ];
    const delta = BigInt(h.difference),
      size = fmt(String(delta < 0n ? -delta : delta));
    const title =
      size +
      (size === "1" || size === "1.0" ? " unit " : " units ") +
      (delta > 0n ? "short" : "over");
    if (missed())
      return [
        title,
        "The simulated wallet missed the last 10-unit payment. Both balances stayed positive, and the total still adds up.",
      ];
    if (r.state === "NO_COMPLETE_REPORT")
      return [
        title,
        "This account differs, and the report is incomplete. Obtain all balances before drawing conclusions.",
      ];
    if (h.finding === "CONSISTENT_WITH_ZERO_START" && !r.proposal.length)
      return [
        title,
        "This gap matches the opening balance. Another account has an unexplained difference, so no rebuild is suggested.",
      ];
    if (h.finding === "UNEXPLAINED_REPORT_DIFFERENCE")
      return [
        title,
        "The difference doesn’t match the opening balance. Check the report against the transaction history.",
      ];
    if (active === "upstream" && mode === "original")
      return [
        title,
        "Stellar’s wallet processor started at zero in this replay. The sender already held HITZ. Rebuild from that opening balance to see the difference.",
      ];
    if (active === "legacy" && mode === "original")
      return [
        title,
        "The wallet index missed the first credit of 100. It only counted the two outgoing payments.",
      ];
    return [
      title,
      "The gap matches the opening balance. Replay the account from that point to check the result.",
    ];
  }
  const pickCase = () =>
    `<label class="picker">${icon("folder", 19)}<span>${esc(titles[active])}</span>${icon("chevron", 16)}<select id="selectCase" aria-label="Select a case">${cases.custom ? '<option value="custom" ' + (active === "custom" ? "selected" : "") + ">My import</option>" : ""}${[
      ["Example reports", ["legacy", "standard", "missed"]],
      [
        "Historical records",
        ["hitz", "solv", "xsolv", ...(cases.upstream ? ["upstream"] : [])],
      ],
    ]
      .map(
        ([name, keys]) =>
          `<optgroup label="${name}">${keys.map((k) => `<option value="${k}" ${active === k ? "selected" : ""}>${titles[k]}</option>`).join("")}</optgroup>`,
      )
      .join("")}</select></label>`;
  function toolbar() {
    const changed = mode !== "original";
    const context = changed
      ? "Local simulation · " + modes[mode]
      : active === "hitz"
        ? "Historical replay"
        : Studio.reportLabel(bundle);
    return `<section class="toolbar"><div class="leftside">${pickCase()}<span class="context">${esc(context)}</span></div><div class="tools">
  <details class="menu"><summary class="btn" aria-label="Change inputs">${icon("adjust", 17)}<span>Change inputs</span>${icon("chevron", 15)}</summary><div class="pop">${Studio.options(
    bundle,
    original,
  )
    .map(
      (k) =>
        `<button data-mode="${k}" aria-pressed="${mode === k}">${icon({ original: "rotate", amount: "edit", event: "swap", ledger: "layers", mapped: "lens" }[k])}${modes[k]}${mode === k ? icon("check") : ""}</button>`,
    )
    .join("")}</div></details>
  <button class="btn" data-action="export" aria-label="Export review">${icon("down", 17)}<span>Export</span></button></div></section>`;
  }
  function resultPanel() {
    const r = packet.result,
      h = focused(),
      [title, desc] = statusMessage();
    const drift = r.state === "DIVERGENCE",
      noReport = h?.reported === null;
    const good = h?.finding === "AGREES" && r.state !== "MATCH",
      other =
        good || (drift && !affectedByEvent(h))
          ? Studio.mismatch(r, selected)
          : null;
    const tone = good ? "pass" : drift && other ? "neutral" : idx[0],
      status = good
        ? "Account matched"
        : drift && other
          ? "Check another account"
          : r.state === "MATCH"
            ? r.gate.pass
              ? "Release check passed"
              : "Arithmetic match only"
            : idx[1],
      activeAccount = h
        ? `<label class="picker owner"><span>${esc(owner(h))}</span>${icon("chevron", 16)}<select id="focus" aria-label="Inspect account">${r.holders.map((a) => `<option value="${esc(a.holder)}" ${a.holder === selected ? "selected" : ""}>${esc(owner(a))} · ${esc(short(a.holder))}</option>`).join("")}</select></label>`
        : "";
    const reported = h
      ? drift
        ? h.replay
        : noReport
          ? h.fromZero
          : h.reported
      : null;
    const label = drift
      ? "Event total"
      : noReport
        ? "Net transfers"
        : mode === "mapped"
          ? "Local replay"
          : mode === "amount" || missed()
            ? "Simulated report"
            : "Wallet report";
    const canRebuild = h && r.proposal.some((a) => a.holder === h.holder);
    const action = other
      ? `<button class="primary" data-owner="${other.holder}">${other.reported === null && !drift ? "View missing account" : "View mismatch"} ${icon("arrow")}</button>`
      : mode !== "original"
        ? `<button class="primary" data-mode="original">${icon("rotate", 16)}${mode === "ledger" ? "Restore ledger" : mode === "event" ? "Restore event" : "Reset"}</button>`
        : canRebuild
          ? `<button class="primary" data-mode="mapped">${icon("rotate", 17)} Rebuild index</button>`
          : r.state === "NO_COMPLETE_REPORT" && Studio.canRequest(bundle)
            ? requestButton("primary")
            : `<button class="primary" data-jump="activity">View activity ${icon("arrow")}</button>`;
    return `<section class="panel result ${!h ? "gap" : ""}"><div class="summary"><div class="resulttop">${activeAccount}<span class="state ${tone}">${icon(tone === "pass" ? "pass" : tone === "neutral" ? "info" : tone === "block" ? "block" : "warn", 17)}${status}</span></div>
    <h1 class="${title.length > 21 ? "reduced" : ""}" aria-live="polite">${esc(title)}</h1><p>${esc(desc)}</p>
    <div class="actions">${action}${canRebuild ? '<button class="explain" data-jump="activity">See activity</button>' : r.state === "NO_COMPLETE_REPORT" && Studio.canRequest(bundle) && mode === "original" ? '<button class="explain" data-action="import">Import report</button>' : ""}</div></div>
    ${
      h
        ? `<div class="comparison"><div class="readings ${Math.max(fmt(reported).length, fmt(h.closing).length) > 9 ? "largevalues" : ""}">
    <div><span><i></i>Stellar ledger</span><b>${esc(fmt(h.closing))}</b></div><div><span><i class="wallet"></i>${label}</span><b>${esc(fmt(reported))}</b></div></div><div id="chart"></div></div>`
        : `<div class="missing">${[p.start, packet.affected, p.end].map((a, i) => (i === 1 ? `<span>${icon("block", 23)} Missing</span>` : `<span>${icon("layers", 23)}${sep(a)}</span>`)).join("")}</div>`
    }</section>`;
  }
  function plot() {
    const box = $("chart");
    if (!box) return;
    const r = packet.result,
      h = r.holders.find((a) => a.holder === selected) || r.holders[0],
      drift = r.state === "DIVERGENCE";
    const obs = h.reported === null;
    // Only the examples, explicit local replay and event checks have a known
    // path. A wallet export supplies one point at the close, not a history.
    const closingOnly =
      !obs &&
      !drift &&
      mode !== "mapped" &&
      (mode === "amount" ||
        active === "custom" ||
        active === "hitz" ||
        active === "upstream");
    const series = [{ label: r.opening ? "Credit" : "Opening", x: h.opening }];
    let a = BigInt(h.opening),
      b =
        drift || missed() || closingOnly
          ? a
          : obs
            ? 0n
            : BigInt(h.reported) - BigInt(h.fromZero);
    series[0].y = String(b);
    let i = 0;
    for (const t of r.timeline) {
      const d = t.deltas.find((v) => v.holder === h.holder);
      if (!d && !t.upgrade) continue;
      if (d) {
        a = BigInt(d.closing);
        if (!missed() || t !== r.timeline.at(-1)) b += BigInt(d.eventDelta);
      }
      const tag = t.upgrade
        ? "Upgrade"
        : (t.rows[0]?.type === "transfer" || !t.rows.length
            ? "Transfer "
            : "Event ") + ++i;
      series.push({ label: tag, x: String(a), y: String(b) });
    }
    if (series.length === 1) series.push({ ...series[0], label: "Closing" });
    if (closingOnly) series.at(-1).y = h.reported;
    const w = box.clientWidth || 690,
      H = w < 520 ? 146 : 163,
      L = w < 480 ? 42 : 49,
      end = w - 30,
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
    const chartLabel = closingOnly
      ? "Contract storage by movement and the reported closing balance"
      : "Contract storage and " +
        (drift ? "event replay" : obs ? "net flow" : "index reconstruction") +
        " by movement";
    let svg = `<svg role="img" aria-label="${chartLabel}. See the values in the event table." class="graph" viewBox="0 0 ${w} ${H}" style="height:${H}px"><defs><linearGradient id="shade" x1="0%" y1="0%" x2="0%" y2="100%"><stop offset="0%" stop-color="#0b967e" stop-opacity=".12"/><stop offset="100%" stop-color="#eb9368" stop-opacity=".055"/></linearGradient></defs>`;
    for (let j = 0; j <= Math.round((hi - lo) / gap); j++) {
      let n = lo + j * gap;
      if (Math.abs(n) < gap * 1e-5) n = 0;
      svg += `<path d="M${L - 3} ${y(n)} H${end + 4}" stroke="${n === 0 ? "#ccd8d7" : "#e4eae9"}" stroke-dasharray="${n === 0 ? "0" : "4 4"}"/><text class="tick" text-anchor="end" x="${L - 12}" y="${y(n) + 4}">${esc(compact(n))}</text>`;
    }
    const coords = (k) => series.map((v, j) => x(j) + "," + y(val(v[k])));
    const pts = coords("x"),
      other = coords("y");
    const same = series.every((d) => d.x === d.y);
    if (!closingOnly)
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
    svg += `<polyline points="${pts.join(" ")}" fill="none" stroke="#007a66" stroke-width="${same ? 4 : 3}" stroke-linejoin="round"/>`;
    if (!closingOnly)
      svg += `<polyline points="${other.join(" ")}" fill="none" stroke="#ee592b" stroke-width="${same ? 1.8 : 2.6}" stroke-dasharray="7 5" stroke-linejoin="round"/>`;
    series.forEach((d, j) => {
      if (
        series.length > 45 &&
        j % Math.ceil(series.length / 30) &&
        j !== series.length - 1
      )
        return;
      const showOther = !closingOnly || j === series.length - 1;
      svg += `<g><title>${esc(d.label + " · " + fmt(d.x) + (showOther ? " / " + fmt(d.y) : ""))}</title><circle cx="${x(j)}" cy="${y(val(d.x))}" r="${same ? 6 : 4.6}" stroke="#007a66" fill="white" stroke-width="2.7"/>`;
      if (showOther)
        svg += `<rect width="8.5" height="8.5" x="${x(j) - 4.25}" y="${y(val(d.y)) - 4.25}" rx="2" fill="#ee592b" stroke="#fff" stroke-width="1.5"/>`;
      svg += "</g>";
    });
    box.innerHTML = svg + "</svg>";
  }
  function holders() {
    const r = packet.result;
    if (!r.holders) return "";
    const label = {
      CONSISTENT_WITH_ZERO_START: ["warn", "Check credit"],
      AGREES: ["pass", "Matched"],
      CHECK_EVENTS: ["block", "Check events"],
      NO_REPORTED_VALUE: ["neutral", "Unreported"],
      UNEXPLAINED_REPORT_DIFFERENCE: ["warn", "Investigate"],
    };
    return `<section><div class="tablewrap accounts"><table><thead><tr><th>Account</th><th class="num">Opening</th><th class="num">Stellar</th><th class="num">Wallet</th><th class="num">Difference</th><th>Status</th></tr></thead><tbody>${r.holders
      .map((h) => {
        const [style, msg] =
          h.finding === "CHECK_EVENTS" && !affectedByEvent(h)
            ? ["neutral", "Events agree"]
            : label[h.finding];
        return `<tr class="${h.holder === selected ? "selrow" : ""}"><td><button class="rowbtn" data-owner="${h.holder}"><i class="bullet ${h.holder === selected ? "" : "none"}"></i><span><b>${owner(h)}</b><small class="mono">${short(h.holder)}</small></span></button></td>${[h.opening, h.closing, h.reported, h.difference].map((n) => `<td class="num ${n?.startsWith("-") ? "negative" : ""}">${fmt(n)}</td>`).join("")}<td><span class="chip ${style}">${msg}</span></td></tr>`;
      })
      .join("")}</tbody></table></div></section>`;
  }
  function trace(r) {
    if (!r.timeline) return "";
    const ts = [...(r.opening?.timeline || []), ...r.timeline];
    return `<section><div class="tablewrap activity"><table><thead><tr><th>Activity</th><th>Ledger</th><th class="num">In events</th><th class="num">On Stellar</th><th>Receipt</th></tr></thead><tbody>${ts
      .map((t) => {
        const d = t.deltas.find((x) => x.holder === selected),
          ev = t.events.join(", ") || (d ? "Missing event" : "Reference only"),
          name = t.upgrade
            ? "Contract upgrade"
            : ev === "mint_event"
              ? "Opening credit · mint_event"
              : ev === "mint"
                ? "Opening credit"
                : ev === "transfer"
                  ? "Payment"
                  : ev;
        const missed =
          d &&
          mode === "original" &&
          ((active === "legacy" && ev === "mint_event") ||
            (active === "missed" && t === r.timeline.at(-1)));
        return `<tr${missed ? ' class="missed"' : ""}><td><div class="entry"><i class="caseicon">${icon(t.upgrade ? "up" : t.rows[0]?.type === "mint" ? "plus" : "swap", 15)}</i><span>${esc(name)}${missed ? "<small>Skipped by wallet index</small>" : ""}${t.upgrade ? `<small class="mono">${short(t.upgrade.from)} → ${short(t.upgrade.to)}</small>` : ""}</span></div></td><td>${sep(t.ledger)}</td><td class="num">${fmt(d?.eventDelta)}</td><td class="num">${fmt(d?.storageDelta)}</td><td class="mono">${txLink(t.tx, r.network)}</td></tr>`;
      })
      .join("")}</tbody></table></div></section>`;
  }

  function source() {
    if (p.observationOnly)
      return "This profile checks event changes against storage only. It cannot accept wallet reports or clear a release.";
    if (active === "missed")
      return "The standard Testnet receipts are unchanged. The simulated wallet kept its balances from before the last payment.";
    if (active === "upstream")
      return `We ran Stellar’s SEP-41 processor twice on the same 197 ledgers. Starting at zero produced this gap. Starting with the recorded balance matched both holders. These are isolated runs. A live wallet may have a different history. ${link(repo + "/tree/main/integrations/wallet-backend/replay", "Reproduce both runs")}`;
    if (Studio.reportLabel(bundle) === "Isolated replay")
      return "These totals come from an isolated replay. They can test the arithmetic, but they cannot establish what a live wallet showed or clear the release check.";
    if (
      active === "custom" &&
      Studio.reportLabel(bundle) === "Operator attested"
    )
      return "Operator-supplied report. Recount checks ledger references and arithmetic. Verify the operator’s identity and snapshot independently.";
    if (active === "custom")
      return "Imported from your file. Compare the source and ledger with the original records.";
    if (active === "hitz")
      return `The reported balance comes from a historical replay in ${link("https://github.com/stellar/wallet-backend/issues/824", "the Gravity HITZ investigation")}. This is not a live wallet export.`;
    return active === "legacy" || active === "standard"
      ? "Archived Stellar transactions paired with an example wallet report. The report counts standard event names only."
      : "Historical Stellar transactions. Supply a wallet report for the same ledger to compare balances.";
  }
  function interfaceEvidence() {
    if (active !== "upstream" && active !== "hitz") return "";
    const c = evidence.classification;
    const row = (id, title) => {
      const module = c.modules[id];
      const names = module.declaredFirstTopics.filter(name => /^(mint|transfer|burn)(_event)?$/.test(name));
      return `<div><b>${title}</b><span>${module.matchedSEP41 ? "Functions match SEP-41" : "Review functions"}</span>
        <code>${names.map(esc).join(" · ")}</code>${txLink(c.upgrade.code[id].transaction,p.network)}</div>`;
    };
    return `<section class="interface-proof">
      <h3>Same token interface, different event names</h3>
      <div>${row("before","Before the upgrade")}${row("after","After the upgrade")}</div>
      <p>Both code versions passed the wallet backend’s function check. An index listening for <code>mint</code> can miss a credit named <code>mint_event</code>. These names come from the contract declarations. Check the transactions for what actually ran.</p>
      ${link(repo+"/blob/main/integrations/wallet-backend/replay/classification.json","Compare the two contracts")}
    </section>`;
  }
  function records() {
    const r = original,
      m = evidence.run.cases.find(
        (c) =>
          c.token === p.token &&
          (active === "missed" ? "standard" : active) === c.name,
      );
    const rows = [
      ["Contract", p.token],
      ["Prior version", p.previousVersion],
      ["Current version", p.version],
      ["Closing hash", p.lastHash],
      ["Report source", bundle.report?.source],
      ["System", bundle.report?.provenance?.system],
      ["Snapshot", bundle.report?.provenance?.snapshot],
      ["Captured at", bundle.report?.provenance?.capturedAt],
      ...r.holders.map((h) => [owner(h), h.holder]),
    ];
    return `<div class="records"><div class="line"><h2>Original records</h2><div class="tools"><button class="btn" data-action="bundle">${icon("down")}Case JSON</button>${bundle.report ? `<button class="btn" data-action="report">${icon("down")}Wallet report</button>` : ""}</div></div>
   <p class="sub">${source()}</p>${interfaceEvidence()}${requestButton()}<div class="keys"><div><small>Ledgers</small><span>${sep(r.opening?.start || p.start)} – ${sep(p.end)}</span></div>
   ${rows
     .filter((x) => x[1])
     .map(
       ([k, v]) =>
         `<div><small>${esc(k)}</small><span class="mono">${esc(v)}</span><button class="iconbtn" title="Copy ${esc(k)}" aria-label="Copy ${esc(k)}" data-copy="${esc(v)}">${icon("copy", 17)}</button></div>`,
     )
     .join("")}</div>
   ${m ? `<div class="receipts">Deployment ${txLink(m.deploy.tx, p.network)} · Earlier code ${txLink(evidence.run.uploads.legacy.tx, p.network)} · Current code ${txLink(evidence.run.uploads.current.tx, p.network)}</div>` : ""}
   <details><summary>Contract settings</summary><pre>${esc(JSON.stringify({ ...p, network: undefined }, null, 2))}</pre></details>
   <p class="sub">${link(repo + "/blob/main/tools/VERIFY.md", "Verify the original records")}</p></div>`;
  }
  function details() {
    const r = packet.result;
    const content =
      section === "records"
        ? records()
        : r.state === "INCOMPLETE"
          ? `<div class="placeholder">Restore the missing ledger to view the complete history.</div>`
          : section === "holders"
            ? holders()
            : trace(r);
    return `<section id="details" class="panel below"><div class="line"><div class="switch">${[
      ["holders", "Accounts"],
      ["activity", "Activity"],
      ["records", "Records"],
    ]
      .map(
        ([k, name]) =>
          `<button data-section="${k}" aria-pressed="${section === k}">${name}</button>`,
      )
      .join("")}</div>
  <span class="period">Ledger ${sep(p.end)}${p.symbol ? " · " + esc(p.symbol) : ""}</span></div>${content}</section>`;
  }
  function guide() {
    modal(
      "How it works",
      `<ol class="steps">
   <li><b>Choose a wallet report.</b><p>Open an example or import a case file. Recount compares each reported balance with the amount on Stellar at the same ledger.</p></li>
   <li><b>Find the difference.</b><p>Select an account, then open Activity to check each credit and payment. Records links you to the original transactions.</p></li>
   <li><b>Check the fix.</b><p>If an opening credit is missing, rebuild the index locally. Export the findings for your team. Your wallet stays untouched.</p></li></ol>
   <div class="line"><button class="primary" data-action="start">${onApp() ? "Back to app" : "Open app"} ${icon("arrow", 18)}</button>${link(repo + "/blob/main/tools/from_rpc.md", "Prepare a case")}</div>
   <p class="sub"><a href="#compare" data-compare>Compare eight failure cases</a> · ${link("review.html", "Try three decisions")}</p>`,
    );
  }
  function watch() {
    modal(
      "Recount in action",
      `<video controls autoplay playsinline preload="metadata" src="walkthrough.mp4" aria-label="Recount balance walkthrough"></video><p class="sub" id="mediaerror" hidden>Video unavailable. ${link("https://supercoolkayy.github.io/recount/walkthrough.mp4", "Open the video")}</p>`,
    );
    const clip = $("modal").querySelector("video");
    clip.onerror = () => {
      $("mediaerror").hidden = false;
    };
  }
  const sharedCases = { "#upstream": "upstream", "#missed-payment": "missed" };
  const onApp = () => location.hash === "#app" || Object.hasOwn(sharedCases, location.hash);
  function routing() {
    const open = onApp();
    const compare = location.hash === "#compare";
    $("modal").close();
    document.body.classList.toggle("inapp", open);
    document.body.classList.toggle("comparing", compare);
    $("home").hidden = open || compare;
    $("compare").hidden = !compare;
    $("main").hidden = !open;
    if (compare) {
      document.title = "Recount — Compare balance checks";
      window.showComparison($("compare"), cases);
      window.scrollTo(0, 0);
      return;
    }
    document.title = open
      ? "Recount — Balance check"
      : "Recount — Find wallet balance errors";
    if (open && Object.hasOwn(sharedCases, location.hash)) setCase(sharedCases[location.hash]);
    else if (open) active ? render(true) : setCase("legacy");
    else window.scrollTo(0, 0);
  }
  function render(top = false) {
    packet = Studio.run(bundle, mode, editHolder, amount);
    idx = statuses[packet.result.state];
    if (p.observationOnly && packet.result.state === "NO_COMPLETE_REPORT")
      idx = ["neutral", "Event check only"];
    $("main").innerHTML = toolbar() + resultPanel() + details();
    sizeAmounts();
    $("selectCase").onchange = (e) => setCase(e.target.value);
    if ($("focus"))
      $("focus").onchange = (e) => {
        selected = e.target.value;
        render();
        $("focus")?.focus({ preventScroll: true });
      };
    plot();
    if (top) window.scrollTo(0, 0);
  }
  function sizeAmounts() {
    for (const cell of document.querySelectorAll("td.num")) {
      if (cell.textContent.length > 7) cell.classList.add("wide");
    }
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
      "Edit reported balance",
      `<p class="sub">Enter a closing balance for ${owner(h).toLowerCase()} <span class="mono">${esc(short(h.holder))}</span>.</p>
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
  function requestReport() {
    const template = Studio.requestReport(bundle);
    const n = Object.keys(template.balances).length;
    modal(
      "Request wallet report",
      `<p class="sub">${esc(p.network)} · Ledger ${sep(p.end)} · ${n} ${n === 1 ? "account" : "accounts"}<br>
       <span class="mono">${esc(p.token)}</span></p>
       <ol class="steps">
        <li><b>Share the blank JSON with your wallet operator.</b><p>It lists the contract, code version, ledger hash and accounts. It contains no balances. Nothing is sent automatically.</p></li>
        <li><b>Use the wallet’s snapshot at this exact close.</b><p>Fill every balance as a quoted raw integer (${p.decimals} decimals). Use the wallet’s own records. Leave the ledger identifiers unchanged.</p></li>
        <li><b>Record the source.</b><p>Fill system, snapshot ID and capturedAt in UTC (ISO 8601 ending in Z). Set attested to true only if the operator confirms this export.</p></li>
       </ol>
       <div class="tools"><button class="primary" id="downloadRequest">${icon("down")}Download template</button>
       <button class="btn" data-action="import">${icon("upload")}Import report</button></div>
       <p class="small">Recount checks the submitted fields. Verify the operator’s identity and the export independently. ${link(repo + "/tree/main/integrations/wallet-backend", "Export from wallet-backend")}</p>`,
    );
    $("downloadRequest").onclick = () => save(template, "wallet-request");
  }
  function importCase() {
    const help = p.observationOnly
      ? "Choose a new Recount case. This observation-only profile cannot accept wallet reports."
      : `Choose a Recount case or a wallet report for <b>${esc(titles[active])}</b> at ledger ${sep(p.end)}. Reports are checked against the original records.`;
    modal(
      "Import file",
      `<p class="sub">${help} Your file stays in this browser.</p><label class="drop" id="drop" for="file" tabindex="0">${icon("upload", 25)}<b>Choose or drop a JSON file</b><small>Up to 16 MiB</small></label><input id="file" type="file" accept=".json,application/json" hidden>
 <details id="pastebox"><summary>Paste JSON instead</summary><textarea spellcheck="false" id="paste" placeholder="Paste JSON" aria-label="Paste JSON"></textarea><button id="pasteBtn" class="primary">Check input</button></details><div class="tools spacer">${requestButton()}<button class="flat" data-action="bundle">${icon("down")}Case JSON</button>${bundle.report ? '<button class="flat" data-action="report">Current report</button>' : ""}</div>`,
    );
    const input = (raw) => {
      try {
        const { bundle: candidate } = Studio.readInput(raw, bundle);
        cases.custom = candidate;
        setCase("custom");
        $("modal").close();
        notify(
          "Imported · " +
            idx[1] +
            (original.gate.pass
              ? " · Release check passed"
              : " · Release blocked"),
        );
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
    const edited = mode !== "original";
    const reportType = Studio.reportLabel(packet.bundle);
    const simulation =
      reportType === "Local simulation" || reportType === "Example index";
    const summary = r.holders
      ? `${r.holders.length} accounts in scope · ${r.holders.filter((h) => h.reported === null).length} unreported · ${r.holders.filter((h) => h.difference !== null && h.difference !== "0").length} with different totals.`
      : r.reason;
    modal(
      "Export review",
      `<p class="sub">${esc(titles[active])} · ${esc(reportType)}${edited ? " · " + esc(modes[mode]) : ""}</p>
 <div class="callout ${idx[0]} spacer">${icon(idx[0])}<div><strong>${idx[1]}</strong><p>${esc(summary)}</p></div></div>
 ${r.proposal.map((c) => `<p class="spacer"><span class="mono">${short(c.holder)}</span> · ${fmt(c.ifReported)} → <b>${fmt(c.candidateAtEnd)}</b> ${esc(p.symbol || "")}</p>`).join("")}
 <p class="sub">Download the findings or the original records. ${edited ? "Your edits are saved separately." : ""}</p>
 <div class="tools spacer"><button class="primary" id="downloadReview">${icon("down")}Review JSON</button><button class="btn" data-action="bundle">Original case</button><button class="btn" id="print">Print / PDF</button></div>
 <div class="help spacer"><div class="line"><b>Release ${r.gate.pass ? "check passed" : "blocked"} · CI exit ${r.gate.code}</b>${edited ? '<button class="btn" id="saveSimulation">Save changes</button>' : ""}</div>
 <p class="small spacer">${esc(r.gate.reason)} Only a complete match with an operator-attested export passes. Run from the project root with the downloaded ${edited ? "edited" : "case"} file.</p>
 <div class="mono spacer">node engine/audit.cjs --ci recount-${active}-${edited ? "edited" : "case"}.json</div></div>
 ${Studio.canRequest(bundle) ? '<div class="tools spacer">' + requestButton() + "</div>" : ""}`,
    );
    if (edited) {
      $("saveSimulation").onclick = () =>
        save(
          {
            ...packet.bundle,
            simulation: true,
            scenario: mode,
            simulationNote: packet.note,
          },
          "edited",
        );
    }
    $("downloadReview").onclick = () => {
      save(
        {
          format: "recount-review-v1",
          title: titles[active],
          scenario: missed() ? "missed" : mode,
          localSimulation: simulation,
          reportType,
          caseSource:
            active === "upstream"
              ? "Archived Stellar records and an isolated wallet-backend replay"
              : active === "custom"
                ? "User-supplied, unverified"
                : active === "missed"
                  ? "Stellar Testnet receipts and a simulated wallet missing the final payment"
                  : active === "legacy" || active === "standard"
                    ? "Stellar Testnet receipts and simulated standard-only index"
                    : "Public historical inputs",
          changes: missed() ? bundle.simulationNote : packet.note,
          affectedLedger: missed() ? p.end : packet.affected,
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
      section = "holders";
      render();
      window.print();
    };
  }

  $("repo").innerHTML =
    icon("git", 20) + "<span>GitHub</span>" + icon("out", 15);
  $("imp").innerHTML = icon("upload", 17) + "Import file";
  document.addEventListener("click", async (e) => {
    if (e.target.closest("[data-compare]")) $("modal").close();
    const el = e.target.closest("button"),
      opened = document.querySelector(".menu[open]");
    if (opened && !opened.contains(e.target)) opened.open = false;
    if (!el) return;
    const d = el.dataset;
    if (d.section || d.jump) {
      section = d.section || d.jump;
      $("details").outerHTML = details();
      sizeAmounts();
      if (d.jump)
        $("details").scrollIntoView({
          block: "start",
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
            .matches
            ? "instant"
            : "smooth",
        });
      else
        document
          .querySelector(`[data-section="${section}"]`)
          .focus({ preventScroll: true });
      return;
    }
    if (d.mode) {
      if (opened) opened.open = false;
      if (d.mode === "amount") return edit();
      mode = d.mode;
      if (mode === "event") section = "activity";
      else if (mode === "mapped" || mode === "original") section = "holders";
      render(true);
      return;
    }
    if (d.owner) {
      selected = d.owner;
      render(true);
      $("focus")?.focus({ preventScroll: true });
      return;
    }
    if (d.copy) {
      try {
        await navigator.clipboard.writeText(d.copy);
        notify("Copied");
      } catch {
        notify("Select the text to copy it manually.");
      }
      return;
    }
    switch (d.action) {
      case "start":
        $("modal").close();
        location.hash = "app";
        return;
      case "help":
        return guide();
      case "watch":
        return watch();
      case "close":
        return $("modal").close();
      case "export":
        return exportReview();
      case "import":
        return importCase();
      case "request":
        return requestReport();
      case "report":
        return save(bundle.report, "report");
      case "bundle":
        return save(bundle, "case");
    }
  });
  $("modal").addEventListener("close", () => {
    if (!$("modal").open) $("modal").replaceChildren();
  });
  $("modal").onclick = (e) => {
    if (e.target !== $("modal")) return;
    const b = e.target.getBoundingClientRect();
    if (
      e.clientX < b.left ||
      e.clientX > b.right ||
      e.clientY < b.top ||
      e.clientY > b.bottom
    )
      $("modal").close();
  };
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      let menu = document.querySelector(".menu[open]");
      if (menu) {
        menu.open = false;
        menu.querySelector("summary").focus();
      }
    }
  });
  window.addEventListener("hashchange", routing);
  window.addEventListener("resize", () => {
    if (onApp() && packet) plot();
  });
  routing();
})();
