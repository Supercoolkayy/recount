#!/usr/bin/env node
"use strict";
const { readFileSync, readSync, statSync } = require("node:fs");
const { resolve } = require("node:path");
const { parseJSON, review } = require("./recount.cjs");
const args = process.argv.slice(2);
const limit = 16 * 1024 * 1024;
const decode = (bytes) =>
  parseJSON(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
function fromStdin() {
  const parts = [];
  let length = 0;
  for (;;) {
    const chunk = Buffer.alloc(65536);
    const count = readSync(0, chunk, 0, chunk.length, null);
    if (!count) break;
    length += count;
    if (length > limit) throw Error("Bundle exceeds 16 MiB");
    parts.push(chunk.subarray(0, count));
  }
  return decode(Buffer.concat(parts, length));
}
function json(path) {
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > limit)
    throw Error("Choose a JSON file up to 16 MiB");
  return decode(readFileSync(path));
}
const builtIn = (name) => json(resolve(__dirname, name));
if (args.length === 1 && args[0] === "--help") {
  console.log(
    "node audit.cjs [--ci] [--early | BUNDLE.json | - | EXTRACT.json RULES.json [INDEX.json]]\nUse - to read a bundle from stdin. Default: historical HITZ. --ci requires MATCH and a non-simulated, operator-attested snapshot. Exit 1 blocks release. Exit 2 means unusable input.",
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
  if (paths.length === 1)
    return paths[0] === "-" ? fromStdin() : json(paths[0]);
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
  if (args.includes("--ci")) process.exitCode = r.gate.code;
  else if (r.state === "INCOMPLETE") process.exitCode = 2;
} catch (e) {
  console.log(
    JSON.stringify({
      state: "INCOMPLETE",
      reason: e.message,
      proposal: [],
      gate: { pass: false, code: 2, reason: e.message },
    }),
  );
  process.exitCode = 2;
}
