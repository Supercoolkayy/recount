"use strict";
const fs = require("node:fs"),
  path = require("node:path");
const base = path.resolve(__dirname, "..");
const text = (file) =>
  fs.readFileSync(path.join(base, file), "utf8").replaceAll("\r\n", "\n");
const R = require("../engine/recount.cjs");
const json = (file) => R.parseJSON(text(file));
const cases = {
  legacy: json("evidence/legacy.json"),
  standard: json("evidence/standard.json"),
  hitz: {
    data: json("engine/snapshot.json"),
    profile: json("engine/v2.json"),
    report: json("engine/report.json"),
  },
  solv: {
    data: json("engine/control/controlA.json"),
    profile: json("engine/control/controlA.profile.json"),
    report: null,
  },
  xsolv: {
    data: json("engine/control/controlB.json"),
    profile: json("engine/control/controlB.profile.json"),
    report: null,
  },
};
for (const [key, item] of Object.entries(cases)) {
  const r = R.review(item),
    expected = {
      legacy: "REVIEW",
      standard: "MATCH",
      hitz: "REVIEW",
      solv: "NO_COMPLETE_REPORT",
      xsolv: "NO_COMPLETE_REPORT",
    };
  if (r.state !== expected[key])
    throw Error(key + " " + r.state + " " + r.reason);
}
const upstreamReport = json("integrations/wallet-backend/replay/results.json").cases.hitz;
const studio = require("../web/scenarios.js");
const replay = studio.readInput(JSON.stringify(upstreamReport), cases.hitz).reviewed;
const stale = R.review(studio.missedPayment(cases.standard));
if (replay.state !== "REVIEW" || replay.gate.pass || stale.state !== "REVIEW" || stale.gate.pass)
  throw Error("Unexpected upstream or missed payment outcome");
const classification = json("integrations/wallet-backend/replay/classification.json");
const { before, after } = classification.modules;
const hp = cases.hitz.profile;
if (classification.upgrade.ledger !== hp.start ||
    classification.upgrade.token !== hp.token ||
    !hp.receipts.includes(classification.upgrade.transaction) ||
    before.sha256 !== hp.previousVersion || after.sha256 !== hp.version ||
    !before.matchedSEP41 || !after.matchedSEP41 ||
    !["mint","transfer","burn"].every(name => before.declaredFirstTopics.includes(name+"_event") &&
      after.declaredFirstTopics.includes(name) && classification.comparison.balanceTopicsChanged.includes(name)))
  throw Error("HITZ interface evidence differs from the archived upgrade");
const data = { cases, upstreamReport, classification, run: json("evidence/testnet/run.json") };
const parts = {
  FONT: fs.readFileSync(path.join(base, "web/Inter.woff2")).toString("base64"),
  HERO: fs
    .readFileSync(path.join(base, "web/receipts.webp"))
    .toString("base64"),
  CSS: text("web/style.css") + "\n" + text("web/compare.css"),
  BENCHMARK: text("engine/benchmark.cjs"),
  COMPARE: text("web/compare.js"),
  ENGINE: text("engine/recount.cjs"),
  LOGIC: text("web/scenarios.js"),
  UI: text("web/app.js"),
  DATA: JSON.stringify(data).replaceAll("<", "\\u003c"),
};
const html = text("web/shell.html").replace(
  /\/\*(FONT|HERO|CSS|ENGINE|LOGIC|UI|DATA|BENCHMARK|COMPARE)\*\//g,
  (_, name) => parts[name],
);
const output = path.join(base, "docs", "index.html");
if (process.argv.includes("--check")) {
  if (!fs.existsSync(output) || text("docs/index.html") !== html)
    throw Error("Rebuild with node tools/build.cjs");
} else {
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, html);
}
console.log(
  "Validated 7 built-in cases. Single-file application " +
    Buffer.byteLength(html) +
    " bytes.",
);
