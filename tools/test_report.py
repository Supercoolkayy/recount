"""Exercise the handoff between a captured case and the optional operator report."""
import json
from pathlib import Path
import tempfile
import unittest

import from_rpc


class ReportTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "report.json"
        root = Path(__file__).resolve().parents[1]
        self.case = from_rpc.read_file(root / "evidence/standard.json")
        self.profile = self.case["profile"]
        self.archive = root / "evidence/testnet"
        self.report = self.case["report"]
        self.report.update(version=self.profile["version"],
                           provenance={"kind": "isolated-replay", "attested": False})

    def parse(self, value):
        self.path.write_text(json.dumps(value))
        return from_rpc.report(self.path, self.profile)

    def test_preserve_operator_metadata(self):
        self.assertEqual(self.parse(self.report), self.report)

    def test_reject_edited_bundle(self):
        with self.assertRaisesRegex(ValueError, "edited simulation"):
            self.parse({**self.case, "simulation": True})

    def test_different_contract_version(self):
        doc = self.parse({**self.report, "version": "0" * 64})
        with self.assertRaisesRegex(ValueError, "version mismatch"):
            from_rpc.capture(self.profile, self.archive, doc)

    def test_no_extra_fields(self):
        with self.assertRaisesRegex(ValueError, "envelope"):
            self.parse({**self.report, "hidden": True})
