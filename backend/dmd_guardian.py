"""AI Guardian (educational, defensive): transparent local checks only.

This is a set of readable rules and real local checks. It is NOT artificial
intelligence, NOT a firewall and NOT proof that anything is safe. "No findings"
only means these specific rules did not match. It never blocks, freezes or
moves funds, and it never attacks anything.
"""
from __future__ import annotations

import contextlib
import json
import os
import re
import sqlite3
from pathlib import Path

from dmd_audit import AuditLog
from dmd_config import MAX_BODY_BYTES, MAX_INSPECT_CHARS, MAX_LABEL_LEN
from dmd_core import MAX_SUPPLY
from dmd_storage import PersistentEducationalLedger

RULES_PATH = Path(__file__).resolve().parent.parent / "shared" / "guardian_rules.json"
SEVERITY_ORDER = {"high": 3, "medium": 2, "low": 1}

DISCLAIMER = ("Guardian applies a short list of readable pattern rules. No findings does not mean the text is safe, "
              "and findings can be false alarms.")

NOT_CHECKED = [
    "Whether a transfer was really authorised by its owner (this prototype has no signatures or keys).",
    "Attacks over a network, denial-of-service, or anything outside this one local process.",
    "Weaknesses in Python, SQLite, your browser or your phone's operating system.",
    "Someone with physical or file access to this device who rebuilds a self-consistent database.",
    "Real-world scams, fake websites or phishing outside text you paste here.",
]

_SECRET_COLUMN_RE = re.compile(r"priv|seed|mnemonic|passw|secret", re.I)


def load_rules(path: Path = RULES_PATH) -> dict:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    compiled = []
    for rule in data["rules"]:
        flags = re.ASCII | (re.IGNORECASE if "i" in rule.get("flags", "") else 0)
        compiled.append({**rule, "_re": re.compile(rule["pattern"], flags)})
    return {"max_input_chars": data["max_input_chars"], "rules": compiled}


class Guardian:
    def __init__(self, rules_path: Path = RULES_PATH):
        loaded = load_rules(rules_path)
        self.rules = loaded["rules"]
        self.max_chars = loaded["max_input_chars"]

    # ----- input inspection ---------------------------------------------------
    def inspect(self, text) -> dict:
        if not isinstance(text, str):
            raise ValueError("Text to inspect must be a string.")
        findings = []
        if len(text) > self.max_chars:
            findings.append({"id": "G-LENGTH", "severity": "medium", "category": "size",
                             "title": "Input is unusually long",
                             "explanation": f"Longer than {self.max_chars} characters. Apps should cap input size so one request cannot use up memory or hide content.",
                             "excerpt": ""})
        scan = text[: self.max_chars * 2]
        for rule in self.rules:
            match = rule["_re"].search(scan)
            if match:
                excerpt = "[hidden]" if rule["category"] == "secret" else match.group(0)[:40]
                findings.append({"id": rule["id"], "severity": rule["severity"], "category": rule["category"],
                                 "title": rule["title"], "explanation": rule["explanation"], "excerpt": excerpt})
        top = max((SEVERITY_ORDER[f["severity"]] for f in findings), default=0)
        verdict = "high_risk" if top == 3 else "review" if top else "no_findings"
        return {"verdict": verdict, "findings": findings, "rules_applied": len(self.rules) + 1,
                "length": len(text), "disclaimer": DISCLAIMER}

    # ----- local self-checks --------------------------------------------------
    def run_checks(self, ledger: PersistentEducationalLedger, audit: AuditLog, bind_host: str = "127.0.0.1") -> dict:
        checks = []

        def add(cid, title, status, evidence, covers, limits):
            checks.append({"id": cid, "title": title, "status": status, "evidence": evidence,
                           "covers": covers, "limits": limits})

        report = ledger.integrity_report()
        add("chain-integrity", "Ledger hash chain replays correctly",
            "pass" if report["ok"] else "fail",
            f"Replayed {report['block_count']} block(s)." if report["ok"]
            else f"Failed at block {report['first_bad_height']}: {report['reason']}",
            "Every block's hash, link to the previous block and balance state are recomputed from genesis.",
            "Does not show who authorised a transfer.")

        try:
            balances = ledger.balances()
            total = sum(balances.values())
            add("supply-invariant", "Total supply equals the fixed educational supply",
                "pass" if total == MAX_SUPPLY else "fail",
                f"Sum of balances = {total:,}; expected {MAX_SUPPLY:,}.",
                "Adds up every demo balance.", "Only checks arithmetic, not real-world value.")
            negative = [a for a, v in balances.items() if v < 0]
            add("no-negative-balances", "No account has a negative balance",
                "pass" if not negative else "fail",
                "All balances are zero or more." if not negative else f"{len(negative)} account(s) below zero.",
                "Reads the replayed balances.", "Does not check who owns an account.")
        except ValueError:
            for cid, title in (("supply-invariant", "Total supply equals the fixed educational supply"),
                               ("no-negative-balances", "No account has a negative balance")):
                add(cid, title, "fail", "Balances could not be computed because the chain failed verification.",
                    "Needs a valid chain.", "")

        audit_report = audit.verify()
        add("audit-integrity", "Audit log chain is intact",
            "pass" if audit_report["ok"] else "fail",
            f"{audit_report['count']} entries verified." if audit_report["ok"]
            else f"Chain broken at entry {audit_report['first_bad_seq']}.",
            "Each entry's hash and link to the previous entry are recomputed.",
            "Deleting the newest entries cannot be detected without an outside copy of the latest hash.")

        if os.name == "posix":
            try:
                mode = os.stat(ledger.db_path).st_mode & 0o777
                ok = mode & 0o077 == 0
                add("db-file-permissions", "Database file is private to this user",
                    "pass" if ok else "warn", f"File mode is {oct(mode)}.",
                    "Reads the file permission bits.", "Does not protect against other apps running as the same user.")
            except OSError:
                add("db-file-permissions", "Database file is private to this user", "warn",
                    "Could not read file permissions.", "Reads the file permission bits.", "")
        else:
            add("db-file-permissions", "Database file is private to this user", "warn",
                "Permission bits are not available on this operating system.", "", "")

        local = bind_host in ("127.0.0.1", "localhost", "::1")
        add("server-local-only", "Server listens on this device only",
            "pass" if local else "warn", f"Bound to {bind_host}.",
            "Reads the address the server was started with.",
            "Does not inspect your Wi-Fi, router or firewall.")

        bad_columns = []
        try:
            with contextlib.closing(sqlite3.connect(ledger.db_path)) as db:
                tables = [r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")]
                for table in tables:
                    for col in db.execute(f'PRAGMA table_info("{table}")'):
                        if _SECRET_COLUMN_RE.search(col[1]):
                            bad_columns.append(f"{table}.{col[1]}")
        except sqlite3.Error:
            bad_columns.append("unreadable")
        add("no-secret-columns", "Database has no key, seed or password columns",
            "pass" if not bad_columns else "fail",
            "No secret-looking column names." if not bad_columns else ", ".join(bad_columns),
            "Lists the column names of every table.", "Only checks names, not what is stored in text fields.")

        add("input-limits", "Request and input size limits are configured", "pass",
            f"Request bodies up to {MAX_BODY_BYTES} bytes, labels up to {MAX_LABEL_LEN} and inspected text up to {MAX_INSPECT_CHARS} characters.",
            "Reads the configured limits.", "Does not test how the limits behave under heavy load.")

        counts = {s: sum(1 for c in checks if c["status"] == s) for s in ("pass", "warn", "fail")}
        return {"checks": checks, "summary": counts, "not_checked": NOT_CHECKED, "disclaimer": DISCLAIMER}
