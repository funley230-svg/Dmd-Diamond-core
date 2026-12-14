"""Carried over unchanged from Milestone 4 (original tests)."""
import _bootstrap  # noqa: F401
import tempfile, unittest
from pathlib import Path
from dmd_core import MAX_SUPPLY
from dmd_storage import PersistentEducationalLedger

class PersistentLedgerTests(unittest.TestCase):
    def test_survives_reopen(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / 'dmd-education.sqlite3'
            ledger = PersistentEducationalLedger(path, {'ALPHA-EDU': 1000, 'BETA-EDU': MAX_SUPPLY-1000})
            ledger.transfer('ALPHA-EDU', 'BETA-EDU', 30)
            reopened = PersistentEducationalLedger(path)
            self.assertEqual(reopened.balances()['ALPHA-EDU'], 970)
            self.assertTrue(reopened.verify())

    def test_rejects_reinitializing_existing_database(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / 'dmd.sqlite3'
            PersistentEducationalLedger(path, {'ALPHA-EDU': 1000, 'BETA-EDU': MAX_SUPPLY-1000})
            with self.assertRaises(ValueError):
                PersistentEducationalLedger(path, {'ALPHA-EDU': 1000, 'BETA-EDU': MAX_SUPPLY-1000})

if __name__ == '__main__':
    unittest.main()
