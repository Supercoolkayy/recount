"use strict";
// Use the same validator and blank report template as the browser.
const fs = require("node:fs");
const R = require("../../engine/recount.cjs");
const studio = require("../../web/scenarios.js");
const [input, destination] = process.argv.slice(2);
try {
  if (!input || !destination || process.argv.length !== 4)
    throw Error("Usage: node integrations/wallet-backend/request.cjs case.json request.json");
  if (fs.statSync(input).size > 16 * 1024 * 1024) throw Error("Case exceeds 16 MiB");
  const request = studio.requestReport(R.parseJSON(fs.readFileSync(input, "utf8")));
  fs.writeFileSync(destination, JSON.stringify(request, null, 2) + "\n", {flag: "wx", mode: 0o600});
  console.log("Requested " + Object.keys(request.balances).length + " balances at ledger " + request.end);
} catch (err) {
  console.error(err.message);
  process.exitCode = 2;
}
