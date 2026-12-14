"""Carried over unchanged from Milestone 4 (original tests)."""
import _bootstrap  # noqa: F401
import unittest
from dmd_core import EducationalLedger, MAX_SUPPLY

class LedgerTests(unittest.TestCase):
    def setUp(self):
        self.ledger = EducationalLedger({"ALPHA-EDU": 1000, "BETA-EDU": MAX_SUPPLY-1000})

    def test_initial_supply_and_genesis(self):
        self.assertEqual(self.ledger.total_supply(), MAX_SUPPLY)
        self.assertTrue(self.ledger.verify())

    def test_transfer_updates_balances(self):
        self.ledger.transfer("ALPHA-EDU", "BETA-EDU", 25)
        self.assertEqual(self.ledger.balances["ALPHA-EDU"], 975)
        self.assertEqual(self.ledger.balances["BETA-EDU"], MAX_SUPPLY-975)
        self.assertTrue(self.ledger.verify())

    def test_rejects_overspend(self):
        with self.assertRaises(ValueError):
            self.ledger.transfer("ALPHA-EDU", "BETA-EDU", 1001)

    def test_rejects_zero_and_negative(self):
        for amount in (0, -1):
            with self.assertRaises(ValueError):
                self.ledger.transfer("ALPHA-EDU", "BETA-EDU", amount)

    def test_rejects_unknown_account(self):
        with self.assertRaises(ValueError):
            self.ledger.transfer("UNKNOWN", "BETA-EDU", 1)

    def test_detects_tampering(self):
        self.ledger.transfer("ALPHA-EDU", "BETA-EDU", 10)
        self.ledger.blocks[1].transfers[0]["amount"] = 999
        self.assertFalse(self.ledger.verify())

if __name__ == "__main__":
    unittest.main()
