"""Tamper-detection tests that edit the SQLite file directly (the case the old suite never covered)."""
import _bootstrap  # noqa: F401
from _bootstrap import raw_db
import json
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path

from dmd_core import MAX_SUPPLY
from dmd_storage import PersistentEducationalLedger, check_chain, validate_allocations

ALLOC = {"ALPHA-EDU": 1000, "BETA-EDU": MAX_SUPPLY - 1000}


class StorageTamperTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "t.sqlite3"
        self.ledger = PersistentEducationalLedger(self.path, ALLOC)
        for amount in (10, 20, 30):
            self.ledger.transfer("ALPHA-EDU", "BETA-EDU", amount)

    def tearDown(self):
        self.tmp.cleanup()

    def _edit_block(self, height, mutate):
        with raw_db(self.path) as db:
            payload = json.loads(db.execute("SELECT payload FROM blocks WHERE height=?", (height,)).fetchone()[0])
            mutate(payload)
            db.execute("UPDATE blocks SET payload=? WHERE height=?", (json.dumps(payload, sort_keys=True), height))

    def test_clean_chain_verifies(self):
        report = self.ledger.integrity_report()
        self.assertTrue(report["ok"])
        self.assertEqual(report["block_count"], 4)

    def test_edited_amount_is_detected_with_height(self):
        self._edit_block(2, lambda p: p["transfers"][0].__setitem__("amount", 999))
        report = self.ledger.integrity_report()
        self.assertFalse(report["ok"])
        self.assertEqual(report["first_bad_height"], 2)

    def test_edited_hash_is_detected(self):
        self._edit_block(3, lambda p: p.__setitem__("block_hash", "0" * 64))
        self.assertFalse(self.ledger.verify())

    def test_deleted_middle_block_is_detected(self):
        with raw_db(self.path) as db:
            db.execute("DELETE FROM blocks WHERE height=2")
        report = self.ledger.integrity_report()
        self.assertFalse(report["ok"])
        self.assertEqual(report["first_bad_height"], 2)

    def test_garbage_payload_is_detected_not_crashing(self):
        with raw_db(self.path) as db:
            db.execute("UPDATE blocks SET payload='not json' WHERE height=1")
        self.assertFalse(self.ledger.verify())

    def test_transfer_refused_on_broken_chain(self):
        self._edit_block(1, lambda p: p["transfers"][0].__setitem__("amount", 5))
        with self.assertRaises(ValueError):
            self.ledger.transfer("ALPHA-EDU", "BETA-EDU", 1)

    def test_strict_open_refuses_tampered_file_but_lenient_open_reports_it(self):
        self._edit_block(1, lambda p: p["transfers"][0].__setitem__("amount", 5))
        with self.assertRaises(ValueError):
            PersistentEducationalLedger(self.path)
        lenient = PersistentEducationalLedger(self.path, strict=False)
        self.assertFalse(lenient.verify())

    def test_altered_genesis_allocations_detected(self):
        with raw_db(self.path) as db:
            db.execute("UPDATE metadata SET value=? WHERE key='allocations'",
                       (json.dumps({"ALPHA-EDU": 2000, "BETA-EDU": MAX_SUPPLY - 2000}),))
        self.assertFalse(self.ledger.verify())

    def test_check_chain_does_not_modify_input(self):
        allocations, blocks = self.ledger.allocations(), self.ledger.blocks()
        before = [b.block_hash for b in blocks]
        check_chain(allocations, blocks)
        self.assertEqual(before, [b.block_hash for b in blocks])

    def test_reset_starts_fresh_genesis(self):
        self.ledger.reset(ALLOC)
        self.assertEqual(len(self.ledger.blocks()), 1)
        self.assertTrue(self.ledger.verify())

    def test_rejects_bad_account_ids_and_supply(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ValueError):
                PersistentEducationalLedger(Path(d) / "a.sqlite3", {"bad id": MAX_SUPPLY})
            with self.assertRaises(ValueError):
                PersistentEducationalLedger(Path(d) / "b.sqlite3", {"OK-ACCOUNT": 5})
            with self.assertRaises(ValueError):
                PersistentEducationalLedger(Path(d) / "c.sqlite3")  # first run needs allocations
        with self.assertRaises(ValueError):
            validate_allocations({})

    @unittest.skipUnless(os.name == "posix", "file modes are POSIX only")
    def test_database_file_is_private(self):
        self.assertEqual(os.stat(self.path).st_mode & 0o077, 0)


if __name__ == "__main__":
    unittest.main()
