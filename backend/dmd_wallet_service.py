"""MDIMER demo wallet service: an EDUCATIONAL layer over the persistent ledger.

Not a cryptocurrency wallet. It generates no keys, signs nothing, talks to no
network, holds no real funds and accepts no deposits. Demo account IDs are
labels, not blockchain addresses. Never send real money to them.
"""
from __future__ import annotations

import contextlib
import sqlite3

from dmd_audit import AuditLog
from dmd_config import ACCOUNT_RE, DEFAULT_LABELS, MAX_LABEL_LEN, NETWORK_NAME, TREASURY
from dmd_explorer import demo_tx_id
from dmd_storage import PersistentEducationalLedger

SAMPLE_TRANSFERS = [
    (TREASURY, "DEMO-ALPHA", 250),
    ("DEMO-ALPHA", "DEMO-BETA", 40),
    ("DEMO-BETA", "DEMO-GAMMA", 15),
    ("DEMO-GAMMA", "DEMO-ALPHA", 5),
    ("DEMO-ALPHA", "DEMO-GAMMA", 60),
]


def _safe_account(value) -> str:
    """Only well-formed account IDs may be copied into the audit log."""
    return value if isinstance(value, str) and ACCOUNT_RE.fullmatch(value) else "invalid"


class DemoWalletService:
    def __init__(self, ledger: PersistentEducationalLedger, audit: AuditLog):
        self.ledger = ledger
        self.audit = audit
        with self._db() as db:
            db.execute("CREATE TABLE IF NOT EXISTS profiles (account_id TEXT PRIMARY KEY, label TEXT NOT NULL)")

    @contextlib.contextmanager
    def _db(self):
        conn = sqlite3.connect(self.ledger.db_path, timeout=10)
        try:
            yield conn
            conn.commit()
        except BaseException:
            conn.rollback()
            raise
        finally:
            conn.close()

    def _labels(self) -> dict:
        with self._db() as db:
            stored = dict(db.execute("SELECT account_id, label FROM profiles").fetchall())
        return {**DEFAULT_LABELS, **stored}

    # ----- reads --------------------------------------------------------------
    def list_accounts(self) -> list[dict]:
        balances = self.ledger.balances()
        labels = self._labels()
        return [{"account_id": a, "label": labels.get(a, a), "balance": b,
                 "is_demo": True, "network": NETWORK_NAME}
                for a, b in sorted(balances.items())]

    def get_account(self, account_id: str) -> dict:
        for account in self.list_accounts():
            if account["account_id"] == account_id:
                return account
        raise ValueError("Unknown demo account.")

    def history(self, account_id: str) -> list[dict]:
        self.get_account(account_id)
        rows = []
        for block in self.ledger.blocks():
            for index, tx in enumerate(block.transfers):
                if account_id in (tx["sender"], tx["recipient"]):
                    rows.append({"block_height": block.height, "index": index, **tx,
                                 "demo_transaction_id": demo_tx_id(block.height, index, tx),
                                 "direction": "out" if tx["sender"] == account_id else "in"})
        rows.reverse()
        return rows

    # ----- writes -------------------------------------------------------------
    def set_label(self, account_id: str, label: str) -> dict:
        if not isinstance(label, str) or not label.strip() or len(label.strip()) > MAX_LABEL_LEN:
            raise ValueError(f"Label must contain 1-{MAX_LABEL_LEN} characters.")
        if any(ord(c) < 32 for c in label):
            raise ValueError("Label must not contain control characters.")
        self.get_account(account_id)  # raises for unknown accounts
        with self._db() as db:
            db.execute("INSERT INTO profiles(account_id,label) VALUES(?,?) "
                       "ON CONFLICT(account_id) DO UPDATE SET label=excluded.label",
                       (account_id, label.strip()))
        self.audit.append("label_updated", {"account_id": account_id})
        return self.get_account(account_id)

    def transfer(self, sender, recipient, amount, _sample: bool = False) -> dict:
        try:
            if not isinstance(sender, str) or not isinstance(recipient, str):
                raise ValueError("Sender and recipient must be demo account IDs.")
            self.get_account(sender)
            self.get_account(recipient)
            block = self.ledger.transfer(sender, recipient, amount)
        except ValueError as err:
            self.audit.append("transfer_rejected", {
                "reason": str(err)[:120], "sender": _safe_account(sender), "recipient": _safe_account(recipient)})
            raise
        tx = block.transfers[0]
        txid = demo_tx_id(block.height, 0, tx)
        self.audit.append("transfer_confirmed", {
            "txid": txid, "block_height": block.height, "sender": tx["sender"],
            "recipient": tx["recipient"], "amount": tx["amount"], "sample": bool(_sample)})
        return {"txid": txid, "block_height": block.height, "status": "DEMO_CONFIRMED",
                "sender": tx["sender"], "recipient": tx["recipient"], "amount": tx["amount"]}

    def seed_sample_activity(self) -> dict:
        if len(self.ledger.blocks()) != 1:
            raise ValueError("Sample activity can only be created on a ledger that has no transfers yet.")
        for sender, recipient, amount in SAMPLE_TRANSFERS:
            self.transfer(sender, recipient, amount, _sample=True)
        self.audit.append("sample_activity_created", {"transfers": len(SAMPLE_TRANSFERS)})
        return {"created": len(SAMPLE_TRANSFERS)}
