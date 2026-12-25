"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const text = (p) =>
  fs.readFileSync(path.join(root, p), "utf8").replace(/\r\n/g, "\n");
const R = require("../engine/recount.cjs");
const pair = ["legacy", "standard"].map((key) =>
  R.parseJSON(text("evidence/" + key + ".json")),
);
const input = {
  pair,
  admin: R.parseJSON(text("evidence/testnet/run.json")).admin,
};
const files = {
  FONT: fs.readFileSync(path.join(root, "web/Inter.woff2")).toString("base64"),
  ENGINE: text("engine/recount.cjs"),
  REVIEW: text("web/review.js"),
  DATA: JSON.stringify(input).replace(/</g, "\\u003c"),
};
const html = text("web/review.html").replace(
  /\/\*(FONT|ENGINE|DATA|REVIEW)\*\//g,
  (_, name) => files[name],
);
const out = path.join(root, "docs/review.html");
assert.deepEqual(
  pair.map((b) => R.review(b).state),
  ["REVIEW", "MATCH"],
);
const gap = structuredClone(pair[1]);
gap.data.window.splice(1, 1);
assert.equal(R.review(gap).state, "INCOMPLETE");
if (process.argv.includes("--check"))
  assert.equal(
    text("docs/review.html") === html,
    true,
    "Rebuild with node tools/build_review.cjs",
  );
else fs.writeFileSync(out, html);
console.log(
  "Review page verified. Both original cases and the local gap control have distinct results.",
);
