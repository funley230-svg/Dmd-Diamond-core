"""Carried over unchanged from Milestone 4 (original tests)."""
import _bootstrap  # noqa: F401
import tempfile
import unittest
from pathlib import Path
from dmd_storage import PersistentEducationalLedger
from dmd_core import MAX_SUPPLY
from dmd_explorer import EducationalExplorer

class ExplorerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = Path(self.tmp.name) / 'dmd.sqlite'
        self.ledger = PersistentEducationalLedger(self.db, {'ALI-DEMO': 1000, 'TREASURY-DEMO': MAX_SUPPLY-1000})
        self.ledger.transfer('ALI-DEMO', 'TREASURY-DEMO', 25)
        self.explorer = EducationalExplorer(self.ledger)

    def tearDown(self):
        self.tmp.cleanup()

    def test_overview_is_demo_and_verified(self):
        data = self.explorer.overview()
        self.assertTrue(data['is_demo'])
        self.assertTrue(data['verified'])
        self.assertEqual(data['block_count'], 2)

    def test_account_lookup(self):
        self.assertEqual(self.explorer.account('ALI-DEMO')['balance'], 975)
        self.assertIsNone(self.explorer.account('NOT-FOUND'))

    def test_transaction_lookup(self):
        tx = self.explorer.transactions()[0]
        self.assertEqual(tx['amount'], 25)
        self.assertEqual(self.explorer.find_transaction(tx['demo_transaction_id']), tx)

    def test_rejects_bad_limits(self):
        with self.assertRaises(ValueError):
            self.explorer.blocks(0)
        with self.assertRaises(ValueError):
            self.explorer.transactions(999)

if __name__ == '__main__':
    unittest.main()
