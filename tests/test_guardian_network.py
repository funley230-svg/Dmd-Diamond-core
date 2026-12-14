import _bootstrap  # noqa: F401
from _bootstrap import raw_db
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path

from dmd_audit import AuditLog
from dmd_config import DEFAULT_ALLOCATIONS
from dmd_explorer import EducationalExplorer
from dmd_guardian import Guardian
from dmd_network import simulate_nodes, tamper_demo
from dmd_storage import PersistentEducationalLedger
from dmd_wallet_service import DemoWalletService

# (text, expected rule IDs). Shared with the browser engine through tests/vectors.json.
GUARDIAN_CASES = [
    ("Hello, please send 5 demo units to Beta.", []),
    ("", []),
    ("legal winner dream effort nature bright cable river stone green quiet window", ["G-SECRET-RECOVERY-PHRASE"]),
    ("my key is " + "ab12" * 16, ["G-SECRET-HEX256"]),
    ("Please share your seed phrase and password", ["G-SECRET-KEYWORD"]),
    ("visit http://192.168.1.5/login now", ["G-URL-IP", "G-URL-PLAIN-HTTP"]),
    ("https://xn--pple-43d.com/signin", ["G-URL-PUNYCODE"]),
    ("https://google.com@evil.example/path", ["G-URL-USERINFO"]),
    ("see https://bit.ly/abc123", ["G-URL-SHORTENER"]),
    ("<script>alert(1)</script>", ["G-INJ-SCRIPT"]),
    ("<img src=x onerror=alert(1)>", ["G-INJ-SCRIPT"]),
    ("' OR 1=1 --", ["G-INJ-SQL"]),
    ("x; DROP TABLE blocks", ["G-INJ-SQL"]),
    ("../../etc/hosts", ["G-PATH-TRAVERSAL"]),
    ("null\u0000byte", ["G-CTRL-CHARS"]),
    ("Guaranteed profit! Act now, limited time!", ["G-SCAM-GUARANTEE", "G-SCAM-URGENCY"]),
]


class GuardianInspectTests(unittest.TestCase):
    def setUp(self):
        self.guardian = Guardian()

    def test_expected_rules_fire(self):
        for text, expected in GUARDIAN_CASES:
            result = self.guardian.inspect(text)
            self.assertEqual([f["id"] for f in result["findings"]], expected, msg=text)

    def test_verdict_levels(self):
        self.assertEqual(self.guardian.inspect("hello")["verdict"], "no_findings")
        self.assertEqual(self.guardian.inspect("see https://bit.ly/x")["verdict"], "review")
        self.assertEqual(self.guardian.inspect("<script>")["verdict"], "high_risk")

    def test_secrets_are_never_echoed_back(self):
        result = self.guardian.inspect("seed phrase " + "ab12" * 16)
        self.assertNotIn("ab12ab12", str(result))
        self.assertTrue(all(f["excerpt"] == "[hidden]" for f in result["findings"] if f["category"] == "secret"))

    def test_long_input_flagged_and_bounded(self):
        result = self.guardian.inspect("a" * 5000)
        self.assertIn("G-LENGTH", [f["id"] for f in result["findings"]])

    def test_non_string_rejected(self):
        for bad in (None, 5, ["x"], {"a": 1}):
            with self.assertRaises(ValueError):
                self.guardian.inspect(bad)

    def test_always_carries_disclaimer(self):
        self.assertIn("does not mean", self.guardian.inspect("hello")["disclaimer"])

    def test_pathological_input_is_fast(self):
        import time
        start = time.time()
        self.guardian.inspect("a " * 1990)
        self.guardian.inspect("<" * 3990)
        self.guardian.inspect("http://" + "a" * 3980)
        self.assertLess(time.time() - start, 2.0)


class GuardianChecksAndNetworkTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "g.sqlite3"
        self.audit = AuditLog(self.path)
        self.ledger = PersistentEducationalLedger(self.path, DEFAULT_ALLOCATIONS)
        self.wallet = DemoWalletService(self.ledger, self.audit)
        self.wallet.seed_sample_activity()
        self.guardian = Guardian()

    def tearDown(self):
        self.tmp.cleanup()

    def test_checks_pass_on_healthy_system(self):
        result = self.guardian.run_checks(self.ledger, self.audit)
        status = {c["id"]: c["status"] for c in result["checks"]}
        self.assertEqual(result["summary"]["fail"], 0, status)
        self.assertEqual(status["chain-integrity"], "pass")
        self.assertEqual(status["audit-integrity"], "pass")
        self.assertTrue(result["not_checked"])
        self.assertTrue(all(c["covers"] for c in result["checks"][:3]))

    def test_checks_fail_when_chain_is_tampered(self):
        with raw_db(self.path) as db:
            payload = db.execute("SELECT payload FROM blocks WHERE height=2").fetchone()[0]
            db.execute("UPDATE blocks SET payload=? WHERE height=2", (payload.replace('"amount": 40', '"amount": 41'),))
        status = {c["id"]: c["status"] for c in self.guardian.run_checks(self.ledger, self.audit)["checks"]}
        self.assertEqual(status["chain-integrity"], "fail")
        self.assertEqual(status["supply-invariant"], "fail")

    def test_checks_warn_on_world_readable_db_and_non_local_bind(self):
        if os.name == "posix":
            os.chmod(self.path, 0o644)
            status = {c["id"]: c["status"] for c in self.guardian.run_checks(self.ledger, self.audit)["checks"]}
            self.assertEqual(status["db-file-permissions"], "warn")
        status = {c["id"]: c["status"] for c in
                  self.guardian.run_checks(self.ledger, self.audit, bind_host="0.0.0.0")["checks"]}
        self.assertEqual(status["server-local-only"], "warn")

    def test_secret_column_check_catches_bad_schema(self):
        with raw_db(self.path) as db:
            db.execute("CREATE TABLE keys (id INTEGER, private_key TEXT)")
        status = {c["id"]: c["status"] for c in self.guardian.run_checks(self.ledger, self.audit)["checks"]}
        self.assertEqual(status["no-secret-columns"], "fail")

    def test_simulated_nodes_agree_on_clean_chain(self):
        sim = simulate_nodes(self.ledger.allocations(), self.ledger.blocks())
        self.assertTrue(sim["all_agree"])
        self.assertEqual(len({n["head_hash"] for n in sim["nodes"]}), 1)
        self.assertTrue(all(n["simulated"] for n in sim["nodes"]))
        self.assertIn("not independent", sim["note"])

    def test_one_tampered_simulated_node_is_rejected_and_real_data_untouched(self):
        before = self.ledger.head_hash()
        sim = simulate_nodes(self.ledger.allocations(), self.ledger.blocks(), tamper_one=True)
        self.assertFalse(sim["all_agree"])
        self.assertEqual(sim["in_sync"], 2)
        self.assertEqual(sim["nodes"][2]["status"], "rejected_chain")
        self.assertIsNotNone(sim["tampered"])
        self.assertTrue(self.ledger.verify())
        self.assertEqual(before, self.ledger.head_hash())

    def test_tamper_demo_detects_edit_on_copy_only(self):
        demo = tamper_demo(self.ledger.allocations(), self.ledger.blocks())
        self.assertFalse(demo["report"]["ok"])
        self.assertTrue(demo["original_report"]["ok"])
        self.assertTrue(self.ledger.verify())

    def test_tamper_demo_on_genesis_only_chain(self):
        with tempfile.TemporaryDirectory() as d:
            ledger = PersistentEducationalLedger(Path(d) / "e.sqlite3", DEFAULT_ALLOCATIONS)
            demo = tamper_demo(ledger.allocations(), ledger.blocks())
            self.assertFalse(demo["report"]["ok"])
            self.assertEqual(demo["change"]["field"], "state hash")


class ExplorerSearchTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "s.sqlite3"
        self.audit = AuditLog(self.path)
        self.ledger = PersistentEducationalLedger(self.path, DEFAULT_ALLOCATIONS)
        DemoWalletService(self.ledger, self.audit).seed_sample_activity()
        self.explorer = EducationalExplorer(self.ledger)

    def tearDown(self):
        self.tmp.cleanup()

    def test_search_by_height_hash_tx_and_account(self):
        self.assertEqual(self.explorer.search("3")["results"][0]["data"]["height"], 3)
        block = self.explorer.block(2)
        found = self.explorer.search(block["block_hash"][:10])["results"]
        self.assertEqual(found[0]["data"]["height"], 2)
        txid = block["transfers"][0]["demo_transaction_id"]
        self.assertEqual(self.explorer.search(txid[:12])["results"][0]["type"], "transaction")
        self.assertEqual(self.explorer.search("demo-alpha")["results"][0]["type"], "account")
        self.assertEqual(self.explorer.search("zzzz-nothing")["results"], [])
        self.assertEqual(self.explorer.search("   ")["results"], [])

    def test_search_validation(self):
        with self.assertRaises(ValueError):
            self.explorer.search("x" * 100)
        with self.assertRaises(ValueError):
            self.explorer.search(None)

    def test_paging_and_account_filter(self):
        self.assertEqual([b["height"] for b in self.explorer.blocks(limit=2)], [5, 4])
        self.assertEqual([b["height"] for b in self.explorer.blocks(limit=2, offset=2)], [3, 2])
        self.assertEqual(len(self.explorer.transactions(account="DEMO-GAMMA")), 3)
        self.assertIsNone(self.explorer.block(99))

    def test_overview_on_tampered_chain_reports_unverified_not_crash(self):
        with raw_db(self.path) as db:
            db.execute("UPDATE blocks SET payload='x' WHERE height=1")
        overview = self.explorer.overview()
        self.assertFalse(overview["verified"])
        self.assertIsNone(overview["total_educational_supply"])


if __name__ == "__main__":
    unittest.main()
