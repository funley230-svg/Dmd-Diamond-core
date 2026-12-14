"""End-to-end tests: a real HTTP server on an ephemeral localhost port."""
import _bootstrap  # noqa: F401
from _bootstrap import raw_db
import http.client
import json
import tempfile
import threading
import unittest
from pathlib import Path

from server import MdimerApp, create_server


class ApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        base = Path(cls.tmp.name)
        cls.web = base / "web"
        (cls.web / "js").mkdir(parents=True)
        (cls.web / "index.html").write_text("<!doctype html><title>t</title>")
        (cls.web / "js" / "a.js").write_text("console.log(1)")
        (cls.web / ".secret").write_text("hidden")
        (base / "outside.txt").write_text("outside")
        cls.db = base / "api.sqlite3"
        cls.app = MdimerApp(cls.db)
        cls.server = create_server(cls.app, "127.0.0.1", 0, frontend=cls.web)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.tmp.cleanup()

    def req(self, method, path, body=None, headers=None, raw=None, host=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        h = {"Host": host or f"localhost:{self.port}"}
        if method == "POST":
            h.update({"Content-Type": "application/json", "X-DMD-Client": "web"})
        h.update(headers or {})
        payload = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
        if method == "POST" and payload is None:
            payload = b"{}"
        conn.request(method, path, body=payload, headers=h)
        resp = conn.getresponse()
        data = resp.read()
        conn.close()
        try:
            parsed = json.loads(data) if resp.getheader("Content-Type", "").startswith("application/json") else data
        except ValueError:
            parsed = data
        return resp.status, parsed, resp

    # ----- basics -------------------------------------------------------------
    def test_health_and_security_headers(self):
        status, data, resp = self.req("GET", "/api/health")
        self.assertEqual(status, 200)
        self.assertTrue(data["is_demo"])
        self.assertIn("default-src 'self'", resp.getheader("Content-Security-Policy"))
        self.assertEqual(resp.getheader("X-Content-Type-Options"), "nosniff")
        self.assertEqual(resp.getheader("Cache-Control"), "no-store")

    def test_overview_blocks_accounts(self):
        status, data, _ = self.req("GET", "/api/overview")
        self.assertEqual(status, 200)
        self.assertTrue(data["verified"] and data["is_demo"])
        self.assertEqual(data["fixed_supply"], 100_000_000)
        _, accounts, _ = self.req("GET", "/api/accounts")
        self.assertEqual(len(accounts["accounts"]), 4)
        status, block, _ = self.req("GET", "/api/blocks/0")
        self.assertEqual(status, 200)
        self.assertEqual(block["height"], 0)

    # ----- full demo flow -------------------------------------------------------
    def test_transfer_flow_persists_and_is_audited(self):
        status, result, _ = self.req("POST", "/api/transfer",
                                     {"sender": "DEMO-ALPHA", "recipient": "DEMO-BETA", "amount": 7})
        self.assertEqual(status, 200)
        self.assertEqual(result["status"], "DEMO_CONFIRMED")
        _, hist, _ = self.req("GET", "/api/accounts/DEMO-ALPHA/history")
        self.assertEqual(hist["history"][0]["amount"], 7)
        _, found, _ = self.req("GET", "/api/search?q=" + result["txid"][:12])
        self.assertEqual(found["results"][0]["type"], "transaction")
        _, act, _ = self.req("GET", "/api/activity?category=transfer")
        self.assertTrue(act["audit"]["ok"])
        self.assertTrue(any(e["detail"].get("txid") == result["txid"] for e in act["entries"]))
        # a brand-new app instance on the same file sees the same state
        again = MdimerApp(self.db)
        self.assertEqual(again.ledger.head_hash(), self.app.ledger.head_hash())

    def test_rejected_transfers_return_422_with_clear_message(self):
        for body in ({"sender": "DEMO-ALPHA", "recipient": "DEMO-BETA", "amount": 10 ** 9},
                     {"sender": "DEMO-ALPHA", "recipient": "DEMO-ALPHA", "amount": 1},
                     {"sender": "DEMO-ALPHA", "recipient": "NOPE-NOPE", "amount": 1},
                     {"sender": "DEMO-ALPHA", "recipient": "DEMO-BETA", "amount": "5"},
                     {"sender": "DEMO-ALPHA", "recipient": "DEMO-BETA", "amount": 0},
                     {"sender": "DEMO-ALPHA", "recipient": "DEMO-BETA"},
                     {}):
            status, data, _ = self.req("POST", "/api/transfer", body)
            self.assertEqual(status, 422, body)
            self.assertEqual(data["error"]["code"], "transfer_rejected")

    def test_label_update_and_validation(self):
        status, data, _ = self.req("POST", "/api/accounts/DEMO-GAMMA/label", {"label": "My Gamma"})
        self.assertEqual((status, data["label"]), (200, "My Gamma"))
        status, _, _ = self.req("POST", "/api/accounts/DEMO-GAMMA/label", {"label": ""})
        self.assertEqual(status, 422)
        status, _, _ = self.req("POST", "/api/accounts/NOT-A-REAL-ONE/label", {"label": "x"})
        self.assertEqual(status, 422)

    def test_verify_guardian_and_network_endpoints(self):
        _, report, _ = self.req("POST", "/api/verify")
        self.assertTrue(report["ok"])
        _, checks, _ = self.req("POST", "/api/guardian/checks")
        self.assertEqual(checks["summary"]["fail"], 0)
        _, insp, _ = self.req("POST", "/api/guardian/inspect", {"text": "<script>alert(1)</script>"})
        self.assertEqual(insp["verdict"], "high_risk")
        status, _, _ = self.req("POST", "/api/guardian/inspect", {"text": 5})
        self.assertEqual(status, 400)
        _, sim, _ = self.req("POST", "/api/network/simulate", {"tamper": True})
        self.assertFalse(sim["all_agree"])
        _, demo, _ = self.req("POST", "/api/network/tamper-demo")
        self.assertFalse(demo["report"]["ok"])
        _, still, _ = self.req("POST", "/api/verify")
        self.assertTrue(still["ok"])  # demos only edited copies

    def test_inspected_text_is_not_stored_in_audit_log(self):
        marker = "UNIQUEMARKER-xyz"
        self.req("POST", "/api/guardian/inspect", {"text": "password " + marker})
        _, act, _ = self.req("GET", "/api/activity?category=guardian")
        self.assertNotIn(marker, json.dumps(act))

    # ----- validation / hardening ---------------------------------------------
    def test_bad_query_params_and_routes(self):
        self.assertEqual(self.req("GET", "/api/blocks?limit=0")[0], 400)
        self.assertEqual(self.req("GET", "/api/blocks?limit=abc")[0], 400)
        self.assertEqual(self.req("GET", "/api/blocks/9999")[0], 404)
        self.assertEqual(self.req("GET", "/api/accounts/NOT-HERE")[0], 404)
        self.assertEqual(self.req("GET", "/api/nope")[0], 404)
        self.assertEqual(self.req("GET", "/api/activity?category=bogus")[0], 400)
        self.assertEqual(self.req("PUT", "/api/transfer")[0], 405)
        self.assertEqual(self.req("DELETE", "/api/transfer")[0], 405)

    def test_post_requires_client_header_json_type_and_object(self):
        ok = {"sender": "DEMO-ALPHA", "recipient": "DEMO-BETA", "amount": 1}
        self.assertEqual(self.req("POST", "/api/transfer", ok, headers={"X-DMD-Client": "nope"})[0], 403)
        self.assertEqual(self.req("POST", "/api/transfer", ok, headers={"Content-Type": "text/plain"})[0], 415)
        self.assertEqual(self.req("POST", "/api/transfer", raw=b"{bad json")[0], 400)
        self.assertEqual(self.req("POST", "/api/transfer", raw=b"[1,2]")[0], 400)
        self.assertEqual(self.req("POST", "/api/transfer", raw=b"\xff\xfe")[0], 400)

    def test_cross_origin_post_refused(self):
        ok = {"sender": "DEMO-ALPHA", "recipient": "DEMO-BETA", "amount": 1}
        status, _, _ = self.req("POST", "/api/transfer", ok, headers={"Origin": "https://evil.example"})
        self.assertEqual(status, 403)
        status, _, _ = self.req("POST", "/api/transfer", ok, headers={"Origin": f"http://localhost:{self.port}"})
        self.assertEqual(status, 200)

    def test_oversized_body_refused(self):
        status, data, _ = self.req("POST", "/api/guardian/inspect", raw=b'{"text":"' + b"a" * 5000 + b'"}')
        self.assertEqual(status, 413)

    def test_foreign_host_header_refused(self):
        self.assertEqual(self.req("GET", "/api/health", host="evil.example")[0], 403)
        self.assertEqual(self.req("GET", "/", host="evil.example:80")[0], 403)

    def test_reset_requires_confirmation(self):
        self.assertEqual(self.req("POST", "/api/demo/reset", {})[0], 400)
        self.assertEqual(self.req("POST", "/api/demo/reset", {"confirm": "yes"})[0], 400)

    # ----- static files -------------------------------------------------------
    def test_static_serving_and_path_traversal(self):
        status, body, resp = self.req("GET", "/")
        self.assertEqual(status, 200)
        self.assertTrue(resp.getheader("Content-Type").startswith("text/html"))
        self.assertEqual(self.req("GET", "/js/a.js")[2].getheader("Content-Type").split(";")[0], "text/javascript")
        for bad in ("/../outside.txt", "/%2e%2e/outside.txt", "/js/../../outside.txt", "/.secret",
                    "/%2e%2e%2foutside.txt", "/js", "/nonexistent.html", "//etc/passwd"):
            self.assertEqual(self.req("GET", bad)[0], 404, bad)
        self.assertEqual(self.req("POST", "/index.html")[0], 405)

    def test_zz_tampered_database_is_reported_not_hidden(self):
        """Runs last (name sorts last): edit the file under the running server."""
        with raw_db(self.db) as db:
            db.execute("UPDATE blocks SET payload='garbage' WHERE height=0")
        _, ov, _ = self.req("GET", "/api/overview")
        self.assertFalse(ov["verified"])
        status, data, _ = self.req("POST", "/api/transfer",
                                   {"sender": "DEMO-ALPHA", "recipient": "DEMO-BETA", "amount": 1})
        self.assertEqual(status, 422)
        _, checks, _ = self.req("POST", "/api/guardian/checks")
        self.assertGreater(checks["summary"]["fail"], 0)
        status, _, _ = self.req("GET", "/api/blocks")
        self.assertIn(status, (400, 500))  # reading blocks of a corrupt store must not crash the server
        self.assertEqual(self.req("GET", "/api/health")[0], 200)


if __name__ == "__main__":
    unittest.main()
