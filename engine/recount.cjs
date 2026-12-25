/* Recount | Read-only review of a bounded Soroban token history.
 * The input is an extract, not a cryptographic proof. Re-fetch for independent review.
 * Uses BigInt throughout. No keys, signing, network calls or write operations here.
 */
"use strict";
const Recount = (() => {
  const need = (ok, msg) => {
    if (!ok) throw new Error(msg);
  };
  const isHash = (s) => typeof s === "string" && /^[0-9a-f]{64}$/.test(s);
  const object = (v) =>
    v !== null && typeof v === "object" && !Array.isArray(v);
  const variant = (v, key) =>
    object(v) && Object.hasOwn(v, key) && Object.keys(v).length === 1;
  const uint32 = (n) => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
  const symbol = (v) => typeof v === "string" && /^[A-Za-z0-9_]{1,32}$/.test(v);
  const supported = ["transfer", "mint", "burn", "clawback"];
  const blocked = new Set([...supported, "executable_update", "approve"]);

  // Validate standard G and C StrKeys, including the little-endian CRC-16/XMODEM
  // checksum. This catches typos only. It says nothing about account ownership.
  function address(s) {
    if (typeof s !== "string" || !/^[GC][A-Z2-7]{55}$/.test(s)) return false;
    const bytes = [];
    let bits = 0,
      buffer = 0;
    for (const ch of s) {
      buffer = (buffer << 5) | "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(ch);
      bits += 5;
      if (bits >= 8) {
        bits -= 8;
        bytes.push((buffer >>> bits) & 255);
      }
    }
    if (bytes[0] !== (s[0] === "G" ? 48 : 16)) return false;
    let crc = 0;
    for (const b of bytes.slice(0, 33)) {
      crc ^= b << 8;
      for (let i = 0; i < 8; i++)
        crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
    }
    return crc === (bytes[33] | (bytes[34] << 8));
  }

  // Standard JSON.parse accepts the final value for a repeated key. Check keys
  // on the wire as well, including equivalent escaped spellings. Only raw
  // integer literals fit the schema. Large token amounts must be strings.
  function parseJSON(text) {
    need(
      typeof text === "string" && text.length <= 16 * 1024 * 1024,
      "Expected JSON text up to 16 Mi characters",
    );
    let result;
    try {
      result = JSON.parse(text);
    } catch {
      throw Error("Invalid JSON");
    }
    const containers = [];
    const number = /-?[\d.eE+-]+/y;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === "{" || ch === "[") {
        need(containers.length < 96, "JSON nesting too deep");
        containers.push(ch === "{" ? new Set() : null);
      } else if (ch === "}" || ch === "]") containers.pop();
      else if (ch === '"') {
        const start = i;
        while (text[++i] !== '"') if (text[i] === "\\") i++;
        let next = i + 1;
        while (next < text.length && /\s/.test(text[next])) next++;
        if (text[next] === ":") {
          const key = JSON.parse(text.slice(start, i + 1)),
            keys = containers.at(-1);
          need(
            !["__proto__", "prototype", "constructor"].includes(key),
            "Disallowed JSON field",
          );
          need(!keys.has(key), "Duplicate JSON field");
          keys.add(key);
        }
      } else if (ch === "-" || (ch >= "0" && ch <= "9")) {
        number.lastIndex = i;
        const token = number.exec(text)[0];
        need(
          /^(?:0|-?[1-9]\d*)$/.test(token) &&
            Number.isSafeInteger(Number(token)),
          "Use safe JSON integers and decimal strings for token amounts",
        );
        i = number.lastIndex - 1;
      }
    }
    return result;
  }
  const unit = (value) => {
    need(
      typeof value === "string" && /^(?:0|-?[1-9]\d{0,38})$/.test(value),
      "Expected a decimal string in raw token units",
    );
    const x = BigInt(value);
    need(x >= -(1n << 127n) && x < 1n << 127n, "Outside signed i128 range");
    return x;
  };
  function display(value, decimals) {
    need(uint32(decimals) && decimals <= 18, "Unsupported decimals");
    const n = BigInt(value),
      sign = n < 0n ? "−" : "";
    const s = (n < 0n ? -n : n).toString().padStart(decimals + 1, "0");
    const parts = decimals ? [s.slice(0, -decimals), s.slice(-decimals)] : [s];
    return (
      sign +
      parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",") +
      (parts[1] ? "." + parts[1] : "")
    );
  }
  function rules(p) {
    const reservedKeys = [
      "Balance",
      "Allowance",
      "ledger_key_contract_instance",
    ];
    for (const [items, reserved] of [
      [p.neutralKeys, reservedKeys],
      [p.neutralEvents, [...blocked]],
    ]) {
      if (items === undefined) continue;
      need(
        Array.isArray(items) &&
          new Set(items).size === items.length &&
          items.every((k) => symbol(k) && !reserved.includes(k)),
        "Invalid or unsafe neutral rule",
      );
    }
    if (p.aliases !== undefined) {
      need(object(p.aliases), "Aliases must be an object");
      for (const [alias, target] of Object.entries(p.aliases))
        need(
          symbol(alias) &&
            !blocked.has(alias) &&
            !p.neutralEvents?.includes(alias) &&
            supported.includes(target),
          "Invalid or ambiguous event alias",
        );
    }
    if (p.observationOnly !== undefined)
      need(typeof p.observationOnly === "boolean", "Invalid observation flag");
    if (p.symbol !== undefined)
      need(
        typeof p.symbol === "string" && /^[A-Za-z0-9_.-]{1,32}$/.test(p.symbol),
        "Invalid token symbol",
      );
    if (p.previousVersion !== undefined)
      need(
        isHash(p.previousVersion) && p.previousVersion !== p.version,
        "Invalid previous code version",
      );
    need(
      isHash(p.firstHash) &&
        isHash(p.lastHash) &&
        Array.isArray(p.receipts) &&
        p.receipts.length > 0,
      "Pin the first and last ledger hashes and the ordered transaction IDs",
    );
    need(
      p.requireSuccessfulReceipts === undefined ||
        p.requireSuccessfulReceipts === true,
      "Only successful receipts may be included",
    );
  }
  function capturedAt(text) {
    need(
      typeof text === "string" &&
        /^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,9})?(Z|\+00:00)$/.test(
          text,
        ),
      "Expected UTC capture time",
    );
    const when = Date.parse(text);
    need(
      Number.isFinite(when) &&
        new Date(when).toISOString().slice(0, 19) === text.slice(0, 19),
      "Invalid UTC capture date",
    );
    return when / 1000;
  }
  function checkWindow(data, policy) {
    need(
      object(data) && Array.isArray(data.window) && object(policy),
      "Missing archive window or profile",
    );
    rules(policy);
    need(
      data.network === policy.network &&
        ["stellar:pubnet", "stellar:testnet", "local"].includes(policy.network),
      "Wrong network",
    );
    need(
      address(policy.token) &&
        policy.token[0] === "C" &&
        data.token === policy.token,
      "Wrong token or profile",
    );
    need(isHash(policy.version), "A pinned code version is required");
    need(
      uint32(policy.start) &&
        uint32(policy.end) &&
        policy.end >= policy.start &&
        policy.start > 0,
      "Invalid ledger bounds",
    );
    need(
      Number.isInteger(policy.decimals) &&
        policy.decimals >= 0 &&
        policy.decimals <= 18,
      "Unsupported decimals",
    );
    need(
      data.window.length === policy.end - policy.start + 1,
      "Missing or extra ledger in the requested range",
    );
    const txs = new Set(),
      seenHashes = new Set([data.window[0].prior]);
    let previous,
      close = 0;
    for (let i = 0; i < data.window.length; i++) {
      const block = data.window[i];
      need(
        object(block) && Array.isArray(block.records),
        "Invalid ledger records",
      );
      const ts = block.timestamp;
      need(
        (typeof ts === "string" || Number.isSafeInteger(ts)) &&
          /^[1-9]\d{0,11}$/.test(String(ts)) &&
          Number(ts) <= 253402300799 &&
          Number(ts) > close,
        "Invalid or regressing ledger timestamp",
      );
      close = Number(ts);
      need(
        block.sequence === policy.start + i &&
          isHash(block.hash) &&
          isHash(block.prior),
        "Ledger gap, invalid hash or wrong order",
      );
      if (i)
        need(
          block.prior === previous,
          "Broken link to prior ledger at " + block.sequence,
        );
      need(!seenHashes.has(block.hash), "Repeated ledger hash");
      seenHashes.add(block.hash);
      previous = block.hash;
      need(uint32(block.transactions), "Invalid transaction count");
      let last = -1;
      for (const r of block.records) {
        need(
          object(r) && Array.isArray(r.ops) && r.ops.length > 0,
          "Missing transaction operations",
        );
        need(
          isHash(r.tx) && !txs.has(r.tx),
          "Duplicate or invalid transaction",
        );
        need(
          Number.isInteger(r.index) &&
            r.index > last &&
            r.index < block.transactions,
          "Record order or index invalid",
        );
        need(r.success === true, "Expected a successful receipt");
        need(
          policy.receipts[txs.size] === r.tx,
          "Unexpected or out-of-order transaction",
        );
        last = r.index;
        txs.add(r.tx);
      }
    }
    need(
      policy.firstHash === data.window[0].hash,
      "First ledger outside pinned range",
    );
    need(policy.lastHash === previous, "Last ledger outside pinned range");
    need(
      txs.size === policy.receipts.length,
      "Required receipts missing or unexpected",
    );
    if (data.fetched !== undefined)
      need(capturedAt(data.fetched) >= close, "Capture predates final ledger");
  }

  // The supported profile is deliberately narrow. Never interpret arbitrary keys as balances.
  function readChanges(op, p, seq, { writes, start }) {
    const before = new Map(),
      after = new Map(),
      code = {};
    // A prior state must come from the previous observed write, or from
    // before this interval on first touch. This also detects an omitted
    // intermediate write that happened to leave the numeric value unchanged.
    function checkWrite(id, kind, modified) {
      if (kind === "state") {
        need(
          writes.has(id) ? writes.get(id) === modified : modified < start,
          "Unobserved write or stale pre-state",
        );
      } else {
        if (kind === "created")
          need(!writes.has(id), "Previously seen balance was recreated");
        writes.set(id, seq);
      }
    }
    for (const change of op.changes) {
      need(
        object(change) && Object.keys(change).length === 1,
        "Malformed ledger change",
      );
      const [kind, entry] = Object.entries(change)[0];
      need(
        ["state", "created", "updated"].includes(kind),
        "Unsupported entry transition",
      );
      need(
        variant(entry?.data, "contract_data") &&
          object(entry.data.contract_data),
        "Expected a contract data change",
      );
      const d = entry.data.contract_data;
      need(
        address(d.contract) && d.contract[0] === "C",
        "Invalid storage contract",
      );
      if (d.contract !== p.token) continue;
      const modified = entry.last_modified_ledger_seq;
      need(
        uint32(modified) &&
          modified > 0 &&
          (kind === "state" ? modified <= seq : modified === seq),
        "Ledger change has an invalid modification sequence",
      );
      if (d.key === "ledger_key_contract_instance") {
        need(
          kind !== "created" &&
            d.durability === "persistent" &&
            variant(d.val, "contract_instance") &&
            variant(d.val.contract_instance.executable, "wasm"),
          "Unsupported contract instance",
        );
        need(kind === "state" || code.old, "Instance update missing pre-state");
        checkWrite("instance", kind, modified);
        const key = kind === "state" ? "old" : "new";
        need(!code[key], "Multiple code transitions in one operation");
        code[key] = d.val.contract_instance.executable.wasm;
        need(isHash(code[key]), "Unsupported executable");
        continue;
      }
      const key = d.key?.vec;
      need(
        variant(d.key, "vec") &&
          Array.isArray(key) &&
          variant(key[0], "symbol"),
        "Malformed storage key",
      );
      if (p.neutralKeys?.includes(key?.[0]?.symbol)) continue;
      if (
        p.observationOnly &&
        key?.[0]?.symbol === "Allowance" &&
        d.durability === "temporary" &&
        key.length === 2 &&
        key[1].map?.length === 2 &&
        d.val.map?.length === 2
      )
        continue;
      need(
        key?.length === 2 &&
          key[0]?.symbol === "Balance" &&
          variant(key[1], "address") &&
          address(key[1].address) &&
          variant(d.val, "i128") &&
          d.durability === "persistent",
        "Unsupported storage layout, review contract adapter",
      );
      const a = key[1].address;
      need(
        kind !== "updated" || before.has(a),
        "Balance update missing pre-state",
      );
      checkWrite(a, kind, modified);
      const n = unit(d.val.i128);
      need(n >= 0n, "Negative storage value outside supported profile");
      if (kind === "created") {
        need(!before.has(a), "Conflicting creation");
        before.set(a, 0n);
      }
      const dst = kind === "state" ? before : after;
      need(!dst.has(a), "Multiple changes to the same key");
      dst.set(a, n);
    }
    for (const a of new Set([...before.keys(), ...after.keys()]))
      need(before.has(a) && after.has(a), "Incomplete balance pre/post state");
    return { before, after, code };
  }

  // For a comparison-only profile, accept a later instance read that has not
  // changed since before the whole range. A stale or modified record fails closed.
  function asOfVersion(data, p) {
    if (!p.observationOnly) return false;
    need(
      !p.aliases && !p.previousVersion && !p.neutralKeys && !p.neutralEvents,
      "This control only supports standard activity without an upgrade",
    );
    const w = data.witness;
    need(
      uint32(w?.latestLedger) &&
        w.latestLedger >= p.end &&
        Array.isArray(w.entries),
      "Missing recent instance witness",
    );
    const records = w.entries.filter(
      (e) => e.keyJson.contract_data.contract === p.token,
    );
    need(records.length === 1, "Missing or duplicate instance record");
    const r = records[0],
      key = r.keyJson.contract_data,
      cd = r.dataJson.contract_data;
    need(
      cd.contract === p.token &&
        key.key === "ledger_key_contract_instance" &&
        key.key === cd.key &&
        key.durability === "persistent" &&
        key.durability === cd.durability,
      "Wrong instance witness",
    );
    need(
      uint32(r.liveUntilLedgerSeq) &&
        r.liveUntilLedgerSeq >= w.latestLedger &&
        uint32(r.lastModifiedLedgerSeq) &&
        r.lastModifiedLedgerSeq > 0 &&
        r.lastModifiedLedgerSeq < p.start,
      "Version not established for this interval",
    );
    need(
      cd.val.contract_instance.executable.wasm === p.version,
      "Different executable in version witness",
    );
    return true;
  }
  function operation(op, p, witnessed, seq, history) {
    need(
      object(op) &&
        Array.isArray(op.events) &&
        Array.isArray(op.changes) &&
        op.changes.length > 0,
      "Missing event list or storage evidence",
    );
    const { before, after, code } = readChanges(op, p, seq, history);
    need(
      !witnessed || !(code.old || code.new),
      "Version witness conflicts with instance write",
    );
    const amounts = new Map(),
      rows = [],
      names = [];
    const add = (a, n) => {
      need(address(a), "Unsupported participant");
      amounts.set(a, (amounts.get(a) || 0n) + n);
    };
    let upgrade = null;
    for (const event of op.events) {
      need(event.contract_id === p.token, "Different token in event");
      need(
        event.ext === "v0" &&
          variant(event.body, "v0") &&
          Array.isArray(event.body.v0.topics) &&
          variant(event.body.v0.topics[0], "symbol") &&
          symbol(event.body.v0.topics[0].symbol),
        "Malformed event topics",
      );
      const { topics, data } = event.body.v0,
        name = topics[0].symbol;
      names.push(name);
      if (name === "executable_update") {
        need(
          event.type === "system" &&
            !upgrade &&
            topics.length === 3 &&
            topics
              .slice(1)
              .every(
                (t) =>
                  variant(t, "vec") &&
                  Array.isArray(t.vec) &&
                  t.vec.length === 2 &&
                  variant(t.vec[0], "symbol") &&
                  t.vec[0].symbol === "Wasm" &&
                  variant(t.vec[1], "bytes"),
              ),
          "Invalid upgrade record",
        );
        upgrade = { from: topics[1].vec[1].bytes, to: topics[2].vec[1].bytes };
        need(
          isHash(upgrade.from) &&
            isHash(upgrade.to) &&
            upgrade.from !== upgrade.to &&
            code.old === upgrade.from &&
            code.new === upgrade.to,
          "Upgrade and instance records disagree",
        );
        continue;
      }
      need(event.type === "contract", "Unsupported event type");
      if (p.neutralEvents?.includes(name)) continue;
      if (
        p.observationOnly &&
        name === "approve" &&
        topics.length === 3 &&
        address(topics[1].address) &&
        address(topics[2].address) &&
        data.vec?.length === 2 &&
        unit(data.vec[0].i128) >= 0n &&
        Number.isInteger(data.vec[1].u32)
      )
        continue;
      const type =
        p.aliases && Object.hasOwn(p.aliases, name) ? p.aliases[name] : name;
      need(
        supported.includes(type),
        "Unsupported event " + name + " requires a version-specific rule",
      );
      need(
        variant(data, "i128") &&
          topics.slice(1).every((t) => variant(t, "address")),
        "Invalid token event data or participants",
      );
      const n = unit(data.i128);
      need(
        n > 0n && topics.length === (type === "transfer" ? 3 : 2),
        "Unsupported token event shape",
      );
      const from = type === "mint" ? null : topics[1].address;
      const to =
        type === "transfer"
          ? topics[2].address
          : type === "mint"
            ? topics[1].address
            : null;
      if (type !== "mint") add(from, -n);
      if (type === "mint" || type === "transfer") add(to, n);
      rows.push({ type, original: name, amount: String(n), from, to });
    }
    if (upgrade)
      need(
        !before.size &&
          !rows.length &&
          p.version === upgrade.to &&
          p.previousVersion === upgrade.from,
        "Mixed upgrade or unexpected version",
      );
    else {
      if (code.old || code.new)
        need(
          code.new === p.version && code.old === p.version,
          "Unexpected code version",
        );
      if (before.size || rows.length)
        need(
          witnessed || code.old === p.version,
          "Unverified code version for balance change",
        );
    }
    const deltas = [];
    for (const holder of new Set([...before.keys(), ...amounts.keys()])) {
      need(before.has(holder), "Transfer without complete storage evidence");
      const event = amounts.get(holder) || 0n,
        actual = after.get(holder) - before.get(holder);
      deltas.push({
        holder,
        prior: String(before.get(holder)),
        closing: String(after.get(holder)),
        eventDelta: String(event),
        storageDelta: String(actual),
        residual: String(actual - event),
      });
    }
    return { upgrade, events: names, rows, deltas };
  }

  // A reported closing balance is explicitly supplied, never inferred from a missing observation.
  // An event sum starting at zero is only a counterfactual unless a source confirms that seed.
  function examine(data, p, reported = {}) {
    return replay(data, p, reported, { start: p?.start, writes: new Map() });
  }
  function replay(data, p, reported, history) {
    try {
      need(object(reported), "Expected reported balances");
      checkWindow(data, p);
      const witnessed = asOfVersion(data, p);
      if (witnessed)
        need(
          !Object.keys(reported).length,
          "Observation profile cannot suggest changes",
        );
      let count = 0,
        seenUpgrade = false,
        drift = false;
      const holders = new Map(),
        timeline = [];
      for (const block of data.window) {
        count += block.transactions;
        for (const t of block.records) {
          for (const op of t.ops) {
            const a = operation(op, p, witnessed, block.sequence, history);
            if (a.upgrade) {
              need(
                !seenUpgrade && !holders.size && block.sequence === p.start,
                "Unexpected upgrade boundary",
              );
              seenUpgrade = true;
            }
            for (const d of a.deltas) {
              const h = holders.get(d.holder) || {
                opening: d.prior,
                closing: d.prior,
                eventSum: 0n,
                firstObserved: block.sequence,
              };
              need(
                h.closing === d.prior,
                "Discontinuous storage for " + d.holder.slice(0, 8),
              );
              h.closing = d.closing;
              h.eventSum += unit(d.eventDelta);
              if (unit(d.residual) !== 0n) drift = true;
              holders.set(d.holder, h);
            }
            timeline.push({ ledger: block.sequence, tx: t.tx, ...a });
          }
        }
      }
      need(!p.previousVersion || seenUpgrade, "Expected upgrade missing");
      need(holders.size > 0, "No supported holder evidence");
      for (const key of Object.keys(reported))
        need(holders.has(key), "Reported holder is outside this replay");
      let mismatch = false;
      const accounts = [...holders].map(([holder, h]) => {
        const { opening, closing, eventSum, firstObserved } = h;
        const rebuilt = unit(opening) + eventSum;
        const shown = Object.hasOwn(reported, holder)
          ? unit(reported[holder])
          : null;
        const difference = shown === null ? null : unit(closing) - shown;
        if (difference !== null && difference !== 0n) mismatch = true;
        return {
          holder,
          firstObserved,
          opening,
          closing,
          fromZero: String(eventSum),
          replay: String(rebuilt),
          reported: shown === null ? null : String(shown),
          difference: difference === null ? null : String(difference),
        };
      });
      const completeReport = Object.keys(reported).length === holders.size;
      const state = drift
        ? "DIVERGENCE"
        : !completeReport
          ? "NO_COMPLETE_REPORT"
          : mismatch
            ? "REVIEW"
            : "MATCH";
      for (const h of accounts) {
        h.finding =
          state === "DIVERGENCE"
            ? "CHECK_EVENTS"
            : h.reported === null
              ? "NO_REPORTED_VALUE"
              : h.difference === "0"
                ? "AGREES"
                : h.reported === h.fromZero && h.opening !== "0"
                  ? "CONSISTENT_WITH_ZERO_START"
                  : "UNEXPLAINED_REPORT_DIFFERENCE";
      }
      // A generic discrepancy is an investigation lead. A single unexplained
      // holder blocks the complete candidate set even if another holder fits.
      const proposal =
        state !== "REVIEW" ||
        accounts.some((h) => h.finding === "UNEXPLAINED_REPORT_DIFFERENCE")
          ? []
          : accounts
              .filter((h) => h.finding === "CONSISTENT_WITH_ZERO_START")
              .map((h) => ({
                holder: h.holder,
                ifReported: h.reported,
                candidateAtEnd: h.closing,
                difference: h.difference,
                finding: h.finding,
              }));
      return {
        state,
        network: p.network,
        token: p.token,
        version: p.version,
        start: p.start,
        end: p.end,
        ledgerCount: data.window.length,
        transactionsExamined: count,
        holders: accounts,
        timeline,
        proposal,
        note: "Dry run for touched holders at the end ledger only. Review opening state with the data provider. No changes made.",
      };
    } catch (error) {
      return { state: "INCOMPLETE", reason: error.message, proposal: [] };
    }
  }
  function readStatement(doc, data, profile) {
    // Require the caller to identify the same closed ledger. Do not compare
    // balances queried at "latest" to a historical report.
    need(
      object(doc) &&
        typeof doc.source === "string" &&
        doc.source.trim().length > 0 &&
        doc.source.length <= 512 &&
        !/[\x00-\x1f]/.test(doc.source),
      "Identify the source of the reported totals",
    );
    need(
      doc.network === data.network && doc.network === profile.network,
      "Wrong report network",
    );
    need(
      doc.token === data.token && doc.token === profile.token,
      "Wrong report contract",
    );
    need(
      doc.version === undefined ||
        (isHash(doc.version) && doc.version === profile.version),
      "Report version differs from the contract at the closing ledger",
    );
    need(
      doc.end === profile.end &&
        doc.end === data.window.at(-1).sequence &&
        doc.lastHash === profile.lastHash &&
        doc.lastHash === data.window.at(-1).hash &&
        isHash(doc.lastHash),
      "Report must match the final ledger and hash",
    );
    need(
      doc.decimals === profile.decimals && doc.units === "raw",
      "Specify raw token units and the correct precision",
    );
    need(
      doc.balances &&
        typeof doc.balances === "object" &&
        !Array.isArray(doc.balances),
      "Missing balances object",
    );
    for (const [holder, amount] of Object.entries(doc.balances)) {
      need(address(holder), "Unsupported holder in report");
      unit(amount);
    }
    return doc.balances;
  }

  // Arithmetic and release approval are separate decisions. The caller must
  // establish the operator's identity and secure delivery outside this engine.
  // A declaration in a JSON document is never a signature.
  const simulationName = (value) =>
    typeof value === "string" &&
    /\b(?:simulat(?:ed|ion|or)|demo|mock|fixture|synthetic|isolated[ _-]+replay)\b|recount standard-name index|make_cases\.py/i.test(
      value,
    );
  function simulated(item) {
    return (
      object(item) &&
      ([
        item.simulation,
        item.localSimulation,
        item.simulated,
        item.synthetic,
      ].some((v) => v !== undefined && v !== false) ||
        item.simulationNote !== undefined ||
        item.classification === "explicitly tracked for this test" ||
        (item.scenario !== undefined && item.scenario !== "original") ||
        [item.source, item.kind, item.system, item.snapshot].some(
          simulationName,
        ))
    );
  }
  function label(value) {
    return (
      typeof value === "string" &&
      value === value.trim() &&
      value.length <= 160 &&
      !/[\x00-\x1f\x7f<>]/.test(value) &&
      /[\p{Letter}\p{Number}]/u.test(value) &&
      !/^(?:unknown|pending|none|template|n\/a|tbd|todo)$/i.test(value)
    );
  }
  function checkProvenance(report, data, profile) {
    try {
      need(
        report !== null && report !== undefined,
        "Supply an operator report for this ledger.",
      );
      readStatement(report, data, profile);
      need(
        !profile.observationOnly &&
          ["stellar:testnet", "stellar:pubnet"].includes(report.network),
        "A supported Stellar comparison is required.",
      );
      need(
        ![report, profile, data, report.provenance].some(simulated),
        "Simulations cannot clear the release check.",
      );
      need(
        report.source.trim() !==
          "https://github.com/stellar/wallet-backend/issues/824",
        "The historical reproduction is not an operator export.",
      );
      const a = report.provenance;
      need(
        object(a) && a.kind === "operator-export",
        "An operator export with provenance is required.",
      );
      need(
        isHash(report.version) && report.version === profile.version,
        "The operator export must identify the closing contract code.",
      );
      need(
        label(a.system) && label(a.snapshot),
        "Name the source system and the exact read snapshot.",
      );
      need(
        a.ledger === report.end && a.ledgerHash === report.lastHash,
        "The operator snapshot points to a different ledger.",
      );
      const captured = capturedAt(a.capturedAt);
      const closed = Number(data.window.at(-1).timestamp);
      need(
        Number.isSafeInteger(closed) && closed > 0 && captured >= closed,
        "The operator export predates ledger close.",
      );
      need(
        captured <= Date.now() / 1000,
        "The operator export is dated in the future.",
      );
      need(
        a.attested === true,
        "The operator must explicitly attest to the exported totals.",
      );
      return {
        valid: true,
        reason:
          "Operator-declared snapshot. Operator identity is not authenticated.",
      };
    } catch (error) {
      return { valid: false, reason: error.message };
    }
  }
  function releaseGate(bundle, result) {
    if (result.state === "INCOMPLETE")
      return { pass: false, code: 2, reason: result.reason };
    if (result.state !== "MATCH")
      return {
        pass: false,
        code: 1,
        reason: "A complete arithmetic match is required.",
      };
    if (
      [
        bundle,
        bundle.opening,
        bundle.opening?.data,
        bundle.opening?.profile,
      ].some(simulated)
    )
      return {
        pass: false,
        code: 1,
        reason: "Simulations cannot clear the release check.",
      };
    const check = checkProvenance(bundle.report, bundle.data, bundle.profile);
    return {
      pass: check.valid,
      code: check.valid ? 0 : 1,
      reason: check.reason,
    };
  }
  // Optionally carry storage continuity across two adjacent code versions.
  // This separately checks the earlier interval under its own event rules.
  function openPrior(early, data, profile, history) {
    need(
      object(early) &&
        early.report === null &&
        early.opening === undefined &&
        !early.profile?.observationOnly,
      "Expected one opening window without a report",
    );
    const result = replay(early.data, early.profile, {}, history);
    need(
      result.state === "NO_COMPLETE_REPORT",
      result.reason || "Opening events disagree with storage",
    );
    const last = early.data.window.at(-1),
      first = data.window[0];
    need(
      result.end + 1 === profile.start &&
        last.hash === first.prior &&
        Number(last.timestamp) < Number(first.timestamp),
      "Opening interval does not connect to upgrade",
    );
    need(
      result.token === profile.token &&
        result.network === profile.network &&
        early.profile.decimals === profile.decimals &&
        result.version === profile.previousVersion,
      "Opening contract, network, units or version mismatch",
    );
    const receipts = new Set(early.profile.receipts);
    need(
      profile.receipts.every((id) => !receipts.has(id)),
      "Receipt reused across the upgrade",
    );
    return result;
  }
  function review(bundle) {
    try {
      need(
        object(bundle) &&
          object(bundle.data) &&
          object(bundle.profile) &&
          (bundle.report === null || object(bundle.report)),
        "Expected a bundle with data, profile and an explicit report or null",
      );
      const { data, profile, report } = bundle;
      need(
        !profile.observationOnly || report === null,
        "Observation-only profiles cannot compare reports",
      );
      const totals =
        report === null ? {} : readStatement(report, data, profile);
      const history = {
        start: bundle.opening?.profile?.start ?? profile.start,
        writes: new Map(),
      };
      const opening =
        bundle.opening === undefined
          ? null
          : openPrior(bundle.opening, data, profile, history);
      const result = replay(data, profile, totals, history);
      if (result.state !== "INCOMPLETE" && opening) {
        const before = new Map(
          opening.holders.map((h) => [h.holder, h.closing]),
        );
        for (const h of result.holders)
          need(
            !before.has(h.holder) || before.get(h.holder) === h.opening,
            "Balance changed across the upgrade",
          );
        result.opening = opening;
      }
      if (result.state !== "INCOMPLETE" && report) {
        const { source, lastHash, decimals, units } = report;
        result.report = { source, lastHash, decimals, units };
      }
      result.gate = releaseGate(bundle, result);
      return result;
    } catch (error) {
      return {
        state: "INCOMPLETE",
        reason: error.message,
        proposal: [],
        gate: { pass: false, code: 2, reason: error.message },
      };
    }
  }
  return {
    examine,
    display,
    readStatement,
    parseJSON,
    review,
    checkProvenance,
    simulated,
  };
})();
if (typeof module !== "undefined") module.exports = Recount;
else if (typeof window !== "undefined") window.Recount = Recount;
