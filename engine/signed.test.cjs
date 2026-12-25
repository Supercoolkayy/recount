"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { digest, message, evaluate, run } = require("./signed.cjs");
const { requestReport } = require("../web/scenarios.js");
const encode = (obj) => Buffer.from(JSON.stringify(obj));
const signer = crypto.generateKeyPairSync("ed25519");
const publicKey = (pair) =>
  pair.publicKey.export({ type: "spki", format: "der" }).toString("base64");
const key = publicKey(signer);
const sign = (a, b) => crypto.sign(null, message(a, b), signer.privateKey);

// A positive unit-test control only. No third-party declaration exists.
// The ephemeral private key never leaves this process.
const bundle = structuredClone(require("../evidence/standard.json"));
const totals = bundle.report.balances;
bundle.report = null;
const report = requestReport(bundle);
report.balances = totals;
Object.assign(report.provenance, {
  system: "CI unit test only",
  snapshot: "ephemeral CI positive control",
  capturedAt: new Date(
    Number(bundle.data.window.at(-1).timestamp) * 1000,
  ).toISOString(),
  attested: true,
});
const a = encode(bundle),
  b = encode(report),
  sig = sign(a, b),
  pin = digest(a);

if (process.argv[2] === "--exercise-action") {
  // Only the *unattested* control may be written for the CI integration check.
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  const dir = fs.mkdtempSync(path.join(process.cwd(), "unattested-"));
  const file = (name, bytes) =>
    fs.writeFileSync(path.join(dir, name), bytes, { flag: "wx", mode: 0o600 });
  const incomplete = structuredClone(report);
  incomplete.provenance.attested = false;
  const r = encode(incomplete);
  file("case.json", a);
  file("report.json", r);
  file("operator.sig", sign(a, r));
  fs.appendFileSync(
    process.env.GITHUB_OUTPUT,
    "dir=" + path.basename(dir) + "\nkey=" + key + "\npin=" + pin + "\n",
  );
} else {
  test("A matching signed report, trusted key and approved evidence all agree", () => {
    assert.deepEqual(evaluate(a, b, sig, key, pin), {
      decision: "PASS",
      reason: "VERIFIED_MATCH",
      code: 0,
    });
  });
  test("Changing the report by even one space invalidates its signature", () => {
    assert.equal(
      evaluate(a, Buffer.concat([b, Buffer.from(" ")]), sig, key, pin).reason,
      "SIGNATURE_MISMATCH",
    );
  });
  test("A valid signature cannot substitute a different contract case", () => {
    const other = encode({ ...bundle, name: "changed case" });
    assert.equal(
      evaluate(other, b, sign(other, b), key, pin).reason,
      "DIFFERENT_CASE",
    );
    assert.equal(
      evaluate(other, b, sig, key, digest(other)).reason,
      "SIGNATURE_MISMATCH",
    );
    assert.equal(evaluate(a, b, sig, key, "").code, 2);
  });
  test("An untrusted key and malformed signatures never clear a release", () => {
    assert.equal(
      evaluate(a, b, sig, publicKey(crypto.generateKeyPairSync("ed25519")), pin)
        .code,
      1,
    );
    assert.equal(evaluate(a, b, sig.subarray(1), key, pin).code, 2);
    assert.equal(evaluate(a, b, sig, "untrusted", pin).code, 2);
  });
  test("Even the approved signer cannot override wrong or incomplete balances", () => {
    const id = Object.keys(totals)[0];
    for (const [balances, reason] of [
      [{ ...totals, [id]: "67" }, "REVIEW"],
      [{ [id]: totals[id] }, "NO_COMPLETE_REPORT"],
    ]) {
      const bytes = encode({ ...report, balances });
      assert.equal(evaluate(a, bytes, sign(a, bytes), key, pin).reason, reason);
    }
  });
  test("A missing declaration, simulation or ledger gap still blocks a signed report", () => {
    for (const change of [
      { simulation: true },
      { provenance: { ...report.provenance, attested: false } },
      { source: "isolated replay" },
    ]) {
      const bytes = encode({ ...report, ...change });
      assert.equal(
        evaluate(a, bytes, sign(a, bytes), key, pin).reason,
        "DECLARATION_REQUIRED",
      );
    }
    const gap = structuredClone(bundle);
    gap.data.window.splice(1, 1);
    const data = encode(gap);
    assert.equal(
      evaluate(data, b, sign(data, b), key, digest(data)).reason,
      "INCOMPLETE_EVIDENCE",
    );
  });
  test("Untrusted report text and malformed JSON never appear in the result", () => {
    const bad = Buffer.from(
      '{"balances":{}, "balances":"private report values"}',
    );
    assert.deepEqual(evaluate(a, bad, sign(a, bad), key, pin), {
      decision: "INVALID",
      reason: "INVALID_INPUT",
      code: 2,
    });
  });
  test("The action confines input files to its checkout", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "recount-"));
    try {
      assert.equal(
        run([__filename, "absent", "absent"], key, pin, root).reason,
        "INPUT_UNAVAILABLE",
      );
    } finally {
      fs.rmdirSync(root);
    }
  });
  test("The CLI prepares a stable message and verifies a separate signature", () => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "recount-"));
    const exec = (...args) =>
      spawnSync(
        process.execPath,
        [path.join(__dirname, "signed.cjs"), ...args],
        {
          cwd,
          encoding: "utf8",
          env: {
            ...process.env,
            RECOUNT_PUBLIC_KEY: key,
            RECOUNT_CASE_SHA256: pin,
          },
        },
      );
    // Only the negative control is written to disk.
    const incomplete = encode({ ...report, simulation: true });
    const files = ["case", "report", "sig", "message"];
    try {
      [a, incomplete, sign(a, incomplete)].forEach((bytes, i) =>
        fs.writeFileSync(path.join(cwd, files[i]), bytes),
      );
      assert.equal(exec("prepare", "case", "report", "message").status, 0);
      assert.deepEqual(
        fs.readFileSync(path.join(cwd, "message")),
        message(a, incomplete),
      );
      assert.equal(exec("prepare", "case", "report", "message").status, 2);
      const result = exec("verify", "case", "report", "sig");
      assert.equal(result.status, 1);
      assert.equal(JSON.parse(result.stdout).reason, "DECLARATION_REQUIRED");
      assert.ok(!result.stdout.includes(Object.keys(totals)[0]));
    } finally {
      for (const file of files)
        if (fs.existsSync(path.join(cwd, file)))
          fs.unlinkSync(path.join(cwd, file));
      fs.rmdirSync(cwd);
    }
  });
}
