"""Mutation and replay tests. Work exclusively on copies of the on-disk case."""

from copy import deepcopy
import gzip
import unittest
from unittest.mock import patch

import verify


class TestnetProof(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with (verify.EVIDENCE / "run.json").open("rb") as stream:
            cls.manifest = verify.load(stream)
        cls.refs, cls.tokens = verify.validate_manifest(cls.manifest, verify.ROOT / "contract")
        cls.headers = {}
        cls.receipts = verify.collect(verify.EVIDENCE, cls.refs, cls.tokens, False, cls.headers)
        cls.legacy = next(c for c in cls.manifest["cases"] if c["name"] == "legacy")
        cls.first = min(cls.refs.values())

    def edited(self, ref):
        altered = self.receipts.copy()
        tx = ref["tx"]
        seq, index, op, tx_set = self.receipts[tx]
        edited = deepcopy(op)
        altered[tx] = (seq, index, edited, tx_set)
        return altered, edited

    def check_legacy(self, receipts):
        return verify.verify_case(self.manifest, self.legacy, receipts)

    def test_both_runs(self):
        result = verify.verify(bundles=verify.EVIDENCE.parent)
        cases = {c["case"]: c for c in result["cases"]}
        self.assertEqual(result["receipts"], 12)
        self.assertEqual(cases["legacy"]["gap"], 100)
        self.assertEqual(cases["standard"]["gap"], 0)
        self.assertEqual(cases["legacy"]["standard_only_sender"], -35)
        for case in cases.values():
            self.assertEqual([(r["sender"], r["recipient"]) for r in case["steps"]],
                             [(75, 25), (65, 35)])

    def test_wrong_network_or_local_code_hash_or_duplicate_receipt(self):
        for field in ("network", "hash", "duplicate"):
            run = deepcopy(self.manifest)
            if field == "network":
                run["network"] = "stellar:pubnet"
            elif field == "hash":
                run["wasm"]["current"] = "a" * 64
            else:
                run["uploads"]["current"] = run["uploads"]["legacy"]
            with self.subTest(field=field), self.assertRaises(ValueError):
                verify.validate_manifest(run, verify.ROOT / "contract")

    def test_wrong_seed_topic(self):
        altered, op = self.edited(self.legacy["seed"])
        op["events"][0]["body"]["v0"]["topics"][0] = {"symbol": "mint"}
        with self.assertRaisesRegex(ValueError, "unexpected mint_event"):
            self.check_legacy(altered)

    def test_swapped_upgrade_hash(self):
        altered, op = self.edited(self.legacy["upgrade"])
        op["events"][0]["body"]["v0"]["topics"][2]["vec"][1]["bytes"] = "f" * 64
        with self.assertRaisesRegex(ValueError, "executable_update"):
            self.check_legacy(altered)

    def test_deleted_transfer_event(self):
        altered, op = self.edited(self.legacy["transfers"][0])
        op["events"].clear()
        with self.assertRaises(ValueError):
            self.check_legacy(altered)

    def test_incorrect_amount(self):
        altered, op = self.edited(self.legacy["transfers"][1])
        op["events"][0]["body"]["v0"]["data"]["i128"] = "11"
        with self.assertRaisesRegex(ValueError, "transfer"):
            self.check_legacy(altered)

    def test_discontinuous_storage(self):
        altered, op = self.edited(self.legacy["transfers"][1])
        before = next(row["state"]["data"]["contract_data"]["val"] for row in op["changes"]
                      if "state" in row and "i128" in
                      row["state"]["data"].get("contract_data", {}).get("val", {}))
        before["i128"] = "1"
        with self.assertRaisesRegex(ValueError, "pre-state"):
            self.check_legacy(altered)

    def test_missing_ledger(self):
        with patch.object(verify.gzip, "open", side_effect=FileNotFoundError):
            with self.assertRaises(FileNotFoundError):
                verify.collect(verify.EVIDENCE, self.refs, self.tokens, False)

    def test_different_storage_enumeration_preserves_multiplicity(self):
        ref = self.legacy["transfers"][0]["tx"]
        entries = self.receipts[ref][2]["changes"]
        ordered = verify.canonical_changes(entries)
        self.assertEqual(ordered, verify.canonical_changes(reversed(entries)))
        self.assertNotEqual(ordered, verify.canonical_changes(entries + entries[:1]))

    def test_modified_report_and_browser_event_fail_independently(self):
        with (verify.EVIDENCE.parent / "legacy.json").open("rb") as stream:
            bundle = verify.load(stream)
        original = self.check_legacy(self.receipts)
        for mode in ("report", "event"):
            changed = deepcopy(bundle)
            if mode == "report":
                changed["report"]["balances"][self.manifest["admin"]] = "65"
            else:
                changed["data"]["window"][-1]["records"][0]["ops"][0]["events"].clear()
            with self.subTest(mode=mode), self.assertRaises(ValueError):
                verify.check_bundle(changed, self.manifest, self.legacy, original,
                                    self.receipts, self.headers)

    def test_node_diagnostics_do_not_hide_committed_events(self):
        seq = self.legacy["seed"]["ledger"]
        with gzip.open(verify.EVIDENCE / f"{seq}.json.gz", "rb") as stream:
            row = verify.load(stream)
        original = verify.selected(row, self.refs)
        tx = next(r for r in row["metadataJson"]["v2"]["tx_processing"]
                  if r["result"]["transaction_hash"] == self.legacy["seed"]["tx"])
        data = tx["tx_apply_processing"]["v4"]
        data["diagnostic_events"] = []
        self.assertEqual(original, verify.selected(row, self.refs))
        data["operations"][0]["events"] = []
        self.assertNotEqual(original, verify.selected(row, self.refs))

    def test_refetch_checks_result_payload_even_if_header_matches(self):
        with gzip.open(verify.EVIDENCE / f"{self.first}.json.gz", "rb") as stream:
            row = verify.load(stream)
        tx = next(r for r in row["metadataJson"]["v2"]["tx_processing"]
                  if r["result"]["transaction_hash"] in self.refs)
        tx["result"]["result"]["fee_charged"] = "-1"
        with patch.object(verify, "rpc", return_value={"passphrase": "Test SDF Network ; September 2015"}):
            with patch.object(verify, "fetch", return_value=row):
                with self.assertRaisesRegex(ValueError, "RPC evidence differs"):
                    verify.collect(verify.EVIDENCE, self.refs, self.tokens, True)


if __name__ == "__main__":
    unittest.main()
