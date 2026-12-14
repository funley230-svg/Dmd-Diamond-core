"""Wallet service tests. Includes a regression test for the Milestone 5 bug where
creating an account made ledger.verify() return False."""
import _bootstrap  # noqa: F401
import tempfile
import unittest
from pathlib import Path

from dmd_audit import AuditLog
from dmd_config import DEFAULT_ALLOCATIONS
from dmd_core import MAX_SUPPLY
from dmd_explorer import EducationalExplorer
from dmd_storage import PersistentEducationalLedger
from dmd_wallet_service import DemoWalletService


class WalletTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "w.sqlite3"
        self.audit = AuditLog(self.path)
        self.ledger = PersistentEducationalLedger(self.path, DEFAULT_ALLOCATIONS)
        self.wallet = DemoWalletService(self.ledger, self.audit)

    def tearDown(self):
        self.tmp.cleanup()

    def test_account_listing_has_labels_and_fixed_supply(self):
        accounts = self.wallet.list_accounts()
        self.assertEqual(sum(a["balance"] for a in accounts), MAX_SUPPLY)
        self.assertTrue(all(a["is_demo"] for a in accounts))
        self.assertEqual(self.wallet.get_account("DEMO-ALPHA")["balance"], 1000)

    def test_transfer_history_and_chain_stay_valid(self):
        result = self.wallet.transfer("DEMO-ALPHA", "DEMO-BETA", 75)
        self.assertEqual(result["status"], "DEMO_CONFIRMED")
        self.assertEqual(self.wallet.get_account("DEMO-ALPHA")["balance"], 925)
        self.assertEqual(self.wallet.get_account("DEMO-BETA")["balance"], 1075)
        hist = self.wallet.history("DEMO-ALPHA")
        self.assertEqual(len(hist), 1)
        self.assertEqual(hist[0]["direction"], "out")
        self.assertTrue(self.ledger.verify())  # regression: M5 broke this

    def test_wallet_txid_matches_explorer_txid(self):
        result = self.wallet.transfer("DEMO-ALPHA", "DEMO-BETA", 5)
        explorer = EducationalExplorer(self.ledger)
        self.assertEqual(explorer.find_transaction(result["txid"])["amount"], 5)

    def test_state_survives_reopen(self):
        self.wallet.transfer("DEMO-ALPHA", "DEMO-GAMMA", 10)
        self.wallet.set_label("DEMO-GAMMA", "Saved label")
        ledger2 = PersistentEducationalLedger(self.path)
        wallet2 = DemoWalletService(ledger2, AuditLog(self.path))
        self.assertEqual(wallet2.get_account("DEMO-GAMMA")["balance"], 510)
        self.assertEqual(wallet2.get_account("DEMO-GAMMA")["label"], "Saved label")

    def test_rejections_raise_and_are_audited_without_free_text(self):
        bad = [("DEMO-ALPHA", "DEMO-BETA", 10 ** 9), ("DEMO-ALPHA", "DEMO-ALPHA", 1),
               ("DEMO-ALPHA", "NOPE-NOPE", 1), ("DEMO-ALPHA", "DEMO-BETA", 0),
               ("DEMO-ALPHA", "DEMO-BETA", -5), ("DEMO-ALPHA", "DEMO-BETA", 1.5),
               ("DEMO-ALPHA", "DEMO-BETA", True), ("DEMO-ALPHA", "DEMO-BETA", "5"),
               (None, "DEMO-BETA", 1), ("<script>alert(1)</script>", "DEMO-BETA", 1)]
        for s, r, a in bad:
            with self.assertRaises(ValueError, msg=repr((s, r, a))):
                self.wallet.transfer(s, r, a)
        events = self.audit.entries(limit=50, category="error")
        self.assertEqual(len(events), len(bad))
        blob = str(events)
        self.assertNotIn("<script>", blob)  # untrusted text never reaches the log
        self.assertEqual(len(self.ledger.blocks()), 1)  # nothing was written
        self.assertTrue(self.ledger.verify())

    def test_label_validation(self):
        for label in ("", "   ", "x" * 41, "tab\there", None, 5):
            with self.assertRaises(ValueError):
                self.wallet.set_label("DEMO-ALPHA", label)
        with self.assertRaises(ValueError):
            self.wallet.set_label("UNKNOWN-ONE", "ok")
        self.assertEqual(self.wallet.set_label("DEMO-ALPHA", "  Mine  ")["label"], "Mine")

    def test_unknown_account(self):
        with self.assertRaises(ValueError):
            self.wallet.get_account("NOT-REAL")
        with self.assertRaises(ValueError):
            self.wallet.history("NOT-REAL")

    def test_sample_activity_only_on_empty_ledger(self):
        self.assertEqual(self.wallet.seed_sample_activity()["created"], 5)
        self.assertEqual(len(self.ledger.blocks()), 6)
        self.assertTrue(self.ledger.verify())
        with self.assertRaises(ValueError):
            self.wallet.seed_sample_activity()
        self.assertTrue(self.audit.verify()["ok"])

    def test_audit_event_written_for_transfer(self):
        self.wallet.transfer("DEMO-ALPHA", "DEMO-BETA", 1)
        self.assertTrue(any(e["event"] == "transfer_confirmed" for e in self.audit.entries()))


if __name__ == "__main__":
    unittest.main()
