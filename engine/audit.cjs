#!/usr/bin/env node
"use strict";
const { readFileSync, statSync } = require("node:fs");
const { resolve } = require("node:path");
const { parseJSON, review } = require("./recount.cjs");
const args = process.argv.slice(2);
function json(path) {
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > 16 * 1024 * 1024)
    throw Error("Choose a JSON file up to 16 MiB");
  return parseJSON(
    new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(path)),
  );
}
const builtIn = (name) => json(resolve(__dirname, name));
if (args.includes("--help")) {
  console.log(
    "node audit.cjs [--ci] [--early | BUNDLE.json | EXTRACT.json RULES.json [INDEX.json]]\nDefault: historical HITZ. --ci passes only MATCH. Exit 2 means unusable input.",
  );
  process.exit(0);
}
function input() {
  const paths = args.filter((x) => !x.startsWith("--"));
  if (paths.length > 3) throw Error("Use --help for supported arguments.");
  const early = args.includes("--early");
  if (
    args.some((a) => a.startsWith("--") && !["--early", "--ci"].includes(a)) ||
    (paths.length && early)
  )
    throw Error("Unexpected argument. Use --help.");
  if (paths.length === 1) return json(paths[0]);
  const data = paths.length ? json(paths[0]) : builtIn("snapshot.json");
  const profile = paths.length
    ? json(paths[1])
    : builtIn(early ? "v1.json" : "v2.json");
  const doc = paths.length
    ? paths[2]
      ? json(paths[2])
      : null
    : early
      ? null
      : builtIn("report.json");
  if (early) data.window = [data.earlier];
  return { data, profile, report: doc };
}
try {
  const r = review(input());
  console.log(JSON.stringify(r, null, 2));
  if (r.state === "INCOMPLETE") process.exitCode = 2;
  else if (args.includes("--ci") && r.state !== "MATCH") process.exitCode = 1;
} catch (e) {
  console.log(
    JSON.stringify({ state: "INCOMPLETE", reason: e.message, proposal: [] }),
  );
  process.exitCode = 2;
}
