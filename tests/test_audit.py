import _bootstrap  # noqa: F401
from _bootstrap import raw_db
import sqlite3
import tempfile
import unittest
from pathlib import Path

from dmd_audit import AuditLog


class AuditLogTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "audit.sqlite3"
        self.clock = iter(range(1000, 2000))
        self.log = AuditLog(self.path, clock=lambda: next(self.clock))
        for i in range(4):
            self.log.append("verify_run", {"ok": True, "n": i})
        self.log.append("transfer_rejected", {"reason": "Insufficient educational balance."})

    def tearDown(self):
        self.tmp.cleanup()

    def test_chain_verifies_and_reports_head(self):
        report = self.log.verify()
        self.assertTrue(report["ok"])
        self.assertEqual(report["count"], 5)
        self.assertEqual(len(report["head_hash"]), 64)

    def test_empty_log_is_valid(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertTrue(AuditLog(Path(d) / "x.sqlite3").verify()["ok"])

    def test_newest_first_with_categories(self):
        entries = self.log.entries(limit=10)
        self.assertEqual(entries[0]["event"], "transfer_rejected")
        self.assertEqual(entries[0]["category"], "error")
        self.assertEqual(entries[1]["category"], "validation")

    def test_filter_by_category_and_text(self):
        self.assertEqual(len(self.log.entries(category="validation")), 4)
        self.assertEqual(len(self.log.entries(q="insufficient")), 1)
        self.assertEqual(self.log.entries(q="nothing-matches"), [])

    def test_edited_row_is_detected(self):
        with raw_db(self.path) as db:
            db.execute("UPDATE audit_log SET detail='{\"ok\":false}' WHERE seq=2")
        report = self.log.verify()
        self.assertFalse(report["ok"])
        self.assertEqual(report["first_bad_seq"], 2)

    def test_deleted_middle_row_is_detected(self):
        with raw_db(self.path) as db:
            db.execute("DELETE FROM audit_log WHERE seq=3")
        self.assertFalse(self.log.verify()["ok"])

    def test_deleting_the_newest_row_is_NOT_detected(self):
        """Documents a known limitation: tail truncation needs an external anchor."""
        with raw_db(self.path) as db:
            db.execute("DELETE FROM audit_log WHERE seq=5")
        self.assertTrue(self.log.verify()["ok"])

    def test_rejects_unknown_event_and_bad_limit(self):
        with self.assertRaises(ValueError):
            self.log.append("made_up_event")
        with self.assertRaises(ValueError):
            self.log.entries(limit=0)
        with self.assertRaises(ValueError):
            self.log.entries(limit=10_000)

    def test_oversized_detail_rejected(self):
        with self.assertRaises(ValueError):
            self.log.append("verify_run", {"x": "a" * 2000})


if __name__ == "__main__":
    unittest.main()
