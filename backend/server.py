#!/usr/bin/env python3
"""MDIMER / DMD educational prototype: local web server (standard library only).

Serves the web app and a small JSON API backed by the SQLite educational
ledger. It binds to this device only (127.0.0.1) by default. Local learning
prototype: no keys, no payments, no real network, no real money.
"""
from __future__ import annotations

import argparse
import json
import mimetypes
import re
import sys
import threading
import time
from collections import defaultdict, deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))

from dmd_audit import AuditLog  # noqa: E402
from dmd_config import (APP_NAME, CATEGORIES, DEFAULT_ALLOCATIONS, MAX_AUDIT_PAGE, MAX_BODY_BYTES,  # noqa: E402
                        MAX_INSPECT_CHARS, NETWORK_NAME)
from dmd_explorer import EducationalExplorer  # noqa: E402
from dmd_guardian import Guardian  # noqa: E402
from dmd_network import simulate_nodes, tamper_demo  # noqa: E402
from dmd_storage import PersistentEducationalLedger  # noqa: E402
from dmd_wallet_service import DemoWalletService  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
FRONTEND = ROOT / "frontend"
LOOPBACK = ("127.0.0.1", "localhost", "::1")
POST_LIMIT_PER_MINUTE = 60

CSP = ("default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; "
       "manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
SECURITY_HEADERS = {
    "Content-Security-Policy": CSP,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}
MIME = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
        ".js": "text/javascript; charset=utf-8", ".json": "application/json",
        ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml",
        ".png": "image/png", ".ico": "image/x-icon"}


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, log: bool = True):
        super().__init__(message)
        self.status, self.code, self.message, self.log = status, code, message, log


class MdimerApp:
    """All application logic; the HTTP handler only routes and validates."""

    def __init__(self, db_path, bind_host: str = "127.0.0.1", clock=time.time):
        self.bind_host = bind_host
        self.lock = threading.RLock()
        db_path = Path(db_path)
        db_path.parent.mkdir(parents=True, exist_ok=True)
        self.audit = AuditLog(db_path, clock)
        try:
            self.ledger = PersistentEducationalLedger(db_path, strict=False)
        except ValueError as err:
            if "First run" not in str(err):
                raise
            self.ledger = PersistentEducationalLedger(db_path, DEFAULT_ALLOCATIONS, strict=False)
            self.audit.append("ledger_initialized", {"accounts": len(DEFAULT_ALLOCATIONS)})
        self.explorer = EducationalExplorer(self.ledger)
        self.wallet = DemoWalletService(self.ledger, self.audit)
        self.guardian = Guardian()
        self.audit.append("server_started", {"host": bind_host if bind_host in LOOPBACK else "non-local"})

    # --- reads ---
    def health(self):
        return {"status": "ok", "mode": "server", "app": APP_NAME, "network": NETWORK_NAME, "is_demo": True}

    def overview(self):
        with self.lock:
            data = self.explorer.overview()
            data["audit"] = self.audit.verify()
            data["storage"] = "sqlite-file"
            data["mode"] = "server"
            return data

    def activity(self, category, q, limit):
        if category and category not in CATEGORIES:
            raise ApiError(400, "bad_request", "Unknown activity category.")
        with self.lock:
            try:
                entries = self.audit.entries(limit=limit, category=category, q=q)
            except ValueError as err:
                raise ApiError(400, "bad_request", str(err))
            return {"entries": entries, "audit": self.audit.verify(), "is_demo": True}

    # --- actions that are recorded in the audit log ---
    def verify(self):
        with self.lock:
            report = self.ledger.integrity_report()
            self.audit.append("verify_run", {"ok": report["ok"], "blocks": report["block_count"],
                                              "first_bad_height": report["first_bad_height"]})
            return report

    def guardian_checks(self):
        with self.lock:
            result = self.guardian.run_checks(self.ledger, self.audit, self.bind_host)
            self.audit.append("guardian_checks_run", result["summary"])
            return result

    def guardian_inspect(self, text):
        if not isinstance(text, str):
            raise ApiError(400, "bad_request", "Field 'text' must be a string.")
        if len(text) > MAX_INSPECT_CHARS * 5:
            raise ApiError(413, "too_large", "Text is too long to inspect.")
        result = self.guardian.inspect(text)
        with self.lock:
            # Only rule IDs are stored, never the pasted text.
            self.audit.append("guardian_input_inspected", {
                "verdict": result["verdict"], "rules": [f["id"] for f in result["findings"]][:10]})
        return result

    def simulate(self, tamper):
        with self.lock:
            result = simulate_nodes(self.ledger.allocations(), self.ledger.blocks(), bool(tamper))
            self.audit.append("node_simulation_run", {"tampered": bool(tamper), "in_sync": result["in_sync"]})
            return result

    def tamper_demo(self):
        with self.lock:
            result = tamper_demo(self.ledger.allocations(), self.ledger.blocks())
            self.audit.append("tamper_demo_run", {"detected": not result["report"]["ok"]})
            return result

    def transfer(self, body):
        with self.lock:
            try:
                return self.wallet.transfer(body.get("sender"), body.get("recipient"), body.get("amount"))
            except ValueError as err:
                raise ApiError(422, "transfer_rejected", str(err))

    def set_label(self, account_id, body):
        with self.lock:
            try:
                return self.wallet.set_label(account_id, body.get("label"))
            except ValueError as err:
                raise ApiError(422, "invalid_label", str(err))

    def seed(self):
        with self.lock:
            try:
                return self.wallet.seed_sample_activity()
            except ValueError as err:
                raise ApiError(409, "not_empty", str(err))

    def reset(self, body):
        if body.get("confirm") != "RESET":
            raise ApiError(400, "confirmation_required", "Send confirm: \"RESET\" to erase the demo ledger.")
        with self.lock:
            self.ledger.reset(DEFAULT_ALLOCATIONS)
            self.audit.append("ledger_reset", {"accounts": len(DEFAULT_ALLOCATIONS)})
            return {"reset": True}


def _int_param(qs, name, default):
    raw = qs.get(name, [None])[0]
    if raw is None:
        return default
    if not re.fullmatch(r"\d{1,6}", raw):
        raise ApiError(400, "bad_request", f"Query parameter '{name}' must be a whole number.")
    return int(raw)


def make_handler(app: MdimerApp, frontend: Path = FRONTEND):
    frontend_root = frontend.resolve()
    post_times = defaultdict(deque)
    rate_lock = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        server_version = "MDIMER-edu"
        sys_version = ""
        protocol_version = "HTTP/1.0"  # one request per connection: no unread-body confusion on rejected requests

        def log_message(self, fmt, *args):  # no request logging: avoids writing user input to terminals/logs
            pass

        # ----- plumbing -----
        def _send(self, status, body: bytes, ctype: str, extra=None):
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            for k, v in SECURITY_HEADERS.items():
                self.send_header(k, v)
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def _json(self, status, obj):
            self._send(status, json.dumps(obj).encode(), "application/json", {"Cache-Control": "no-store"})

        def _error(self, status, code, message):
            self._json(status, {"error": {"code": code, "message": message}})

        def _host_ok(self):
            if app.bind_host not in LOOPBACK:
                return True
            host = urlsplit("//" + (self.headers.get("Host") or "")).hostname
            return host in LOOPBACK

        def _body(self):
            if self.headers.get("X-DMD-Client") != "web":
                raise ApiError(403, "forbidden", "Missing client header.")
            origin = self.headers.get("Origin")
            if origin and urlsplit(origin).netloc != self.headers.get("Host"):
                raise ApiError(403, "forbidden", "Cross-origin request refused.")
            if not (self.headers.get("Content-Type") or "").lower().startswith("application/json"):
                raise ApiError(415, "unsupported_media_type", "Content-Type must be application/json.")
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                raise ApiError(400, "bad_request", "Invalid Content-Length.")
            if length < 0 or length > MAX_BODY_BYTES:
                raise ApiError(413, "too_large", f"Request body must be at most {MAX_BODY_BYTES} bytes.")
            raw = self.rfile.read(length) if length else b"{}"
            try:
                data = json.loads(raw.decode("utf-8"))
            except (UnicodeDecodeError, ValueError):
                raise ApiError(400, "bad_json", "Body must be valid JSON.")
            if not isinstance(data, dict):
                raise ApiError(400, "bad_json", "Body must be a JSON object.")
            return data

        def _rate_ok(self):
            now = time.time()
            with rate_lock:
                q = post_times[self.client_address[0]]
                while q and now - q[0] > 60:
                    q.popleft()
                if len(q) >= POST_LIMIT_PER_MINUTE:
                    return False
                q.append(now)
                return True

        # ----- routing -----
        def _route(self, method, path, qs):
            m = re.fullmatch
            if method == "GET":
                if path == "/api/health":
                    return app.health()
                if path == "/api/overview":
                    return app.overview()
                if path == "/api/accounts":
                    return {"accounts": app.wallet.list_accounts(), "is_demo": True}
                g = m(r"/api/accounts/([A-Z0-9_-]{3,32})", path)
                if g:
                    try:
                        return app.wallet.get_account(g.group(1))
                    except ValueError:
                        raise ApiError(404, "not_found", "Unknown demo account.")
                g = m(r"/api/accounts/([A-Z0-9_-]{3,32})/history", path)
                if g:
                    try:
                        return {"history": app.wallet.history(g.group(1)), "is_demo": True}
                    except ValueError:
                        raise ApiError(404, "not_found", "Unknown demo account.")
                if path == "/api/blocks":
                    return {"blocks": app.explorer.blocks(_int_param(qs, "limit", 20), _int_param(qs, "offset", 0)),
                            "total": app.overview()["block_count"], "is_demo": True}
                g = m(r"/api/blocks/(\d{1,9})", path)
                if g:
                    block = app.explorer.block(int(g.group(1)))
                    if block is None:
                        raise ApiError(404, "not_found", "No such block.")
                    return block
                if path == "/api/transactions":
                    account = qs.get("account", [None])[0]
                    return {"transactions": app.explorer.transactions(
                        _int_param(qs, "limit", 50), _int_param(qs, "offset", 0), account), "is_demo": True}
                if path == "/api/search":
                    return app.explorer.search(qs.get("q", [""])[0])
                if path == "/api/activity":
                    return app.activity(qs.get("category", [None])[0], qs.get("q", [None])[0],
                                        _int_param(qs, "limit", 100))
            elif method == "POST":
                if path == "/api/verify":
                    self._body()
                    return app.verify()
                if path == "/api/transfer":
                    return app.transfer(self._body())
                g = m(r"/api/accounts/([A-Z0-9_-]{3,32})/label", path)
                if g:
                    return app.set_label(g.group(1), self._body())
                if path == "/api/guardian/checks":
                    self._body()
                    return app.guardian_checks()
                if path == "/api/guardian/inspect":
                    return app.guardian_inspect(self._body().get("text"))
                if path == "/api/network/simulate":
                    return app.simulate(self._body().get("tamper"))
                if path == "/api/network/tamper-demo":
                    self._body()
                    return app.tamper_demo()
                if path == "/api/demo/seed":
                    self._body()
                    return app.seed()
                if path == "/api/demo/reset":
                    return app.reset(self._body())
            raise ApiError(404, "not_found", "No such API route.")

        def _static(self, path):
            if self.command not in ("GET", "HEAD"):
                raise ApiError(405, "method_not_allowed", "Method not allowed.")
            rel = unquote(path).lstrip("/") or "index.html"
            target = (frontend_root / rel).resolve()
            if (frontend_root not in target.parents and target != frontend_root) or not target.is_file() \
                    or any(part.startswith(".") for part in target.relative_to(frontend_root).parts):
                raise ApiError(404, "not_found", "Not found.")
            ctype = MIME.get(target.suffix.lower()) or mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            self._send(200, target.read_bytes(), ctype, {"Cache-Control": "no-cache"})

        def _handle(self):
            try:
                if not self._host_ok():
                    raise ApiError(403, "forbidden", "Host not allowed.", log=False)
                parts = urlsplit(self.path)
                if parts.path.startswith("/api/"):
                    if self.command == "POST" and not self._rate_ok():
                        raise ApiError(429, "rate_limited", "Too many requests. Please wait a moment.")
                    if self.command not in ("GET", "POST"):
                        raise ApiError(405, "method_not_allowed", "Method not allowed.")
                    self._json(200, self._route(self.command, parts.path, parse_qs(parts.query)))
                else:
                    self._static(parts.path)
            except ApiError as err:
                if err.log and err.status in (400, 403, 413, 415):
                    try:
                        app.audit.append("request_rejected", {"code": err.code})
                    except Exception:
                        pass
                self._error(err.status, err.code, err.message)
            except ValueError as err:  # validation errors from read paths
                self._error(400, "bad_request", str(err))
            except Exception as err:  # never leak internals
                try:
                    app.audit.append("server_error", {"type": type(err).__name__})
                except Exception:
                    pass
                self._error(500, "server_error", "Something went wrong on the local server.")

        do_GET = do_POST = do_HEAD = do_PUT = do_DELETE = do_PATCH = _handle

    return Handler


def create_server(app: MdimerApp, host: str = "127.0.0.1", port: int = 8080,
                  frontend: Path = FRONTEND) -> ThreadingHTTPServer:
    server = ThreadingHTTPServer((host, port), make_handler(app, frontend))
    server.daemon_threads = True
    return server


def main(argv=None):
    parser = argparse.ArgumentParser(description="MDIMER / DMD educational prototype (local only).")
    parser.add_argument("--host", default="127.0.0.1", help="address to listen on (default: this device only)")
    parser.add_argument("--port", type=int, default=8080)
    parser.add_argument("--db", default=str(ROOT / "data" / "dmd-educational.sqlite3"))
    args = parser.parse_args(argv)
    app = MdimerApp(args.db, bind_host=args.host)
    server = create_server(app, args.host, args.port)
    shown = "localhost" if args.host in LOOPBACK else args.host
    print(f"\n  {APP_NAME} educational prototype is running.\n  Open in your browser:  http://{shown}:{server.server_address[1]}\n"
          f"  Data file: {args.db}\n  Local learning demo only. Press Ctrl+C to stop.\n")
    if args.host not in LOOPBACK:
        print("  WARNING: listening beyond this device. Other devices on your network can reach this demo.\n")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n  Stopped.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
