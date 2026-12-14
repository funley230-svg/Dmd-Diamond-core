"""SQLite persistence for the MDIMER / DMD educational ledger.

Local, single-device, learning prototype only. The hash chain detects edits to
stored blocks by replaying the whole chain; it does not prove WHO authorised a
transfer (there are no signatures), and anyone with write access to the file
could rebuild a self-consistent chain.
"""
from __future__ import annotations

import contextlib
import json
import os
import sqlite3
import threading
from dataclasses import asdict
from pathlib import Path

from dmd_config import ACCOUNT_RE
from dmd_core import Block, EducationalLedger, MAX_SUPPLY


class ChainError(ValueError):
    """Raised when a stored or supplied chain fails replay verification."""

    def __init__(self, height, reason):
        super().__init__(reason)
        self.height = height
        self.reason = reason


def replay_chain(allocations, blocks) -> EducationalLedger:
    """Rebuild a ledger from genesis allocations and require every stored block
    to equal the block recomputed from the previous state."""
    if not isinstance(allocations, dict) or not allocations:
        raise ChainError(None, "Genesis allocations are missing.")
    try:
        ledger = EducationalLedger(allocations)
    except (ValueError, TypeError):
        raise ChainError(None, "Genesis allocations are invalid or do not equal the fixed educational supply.")
    if not blocks:
        raise ChainError(0, "The ledger has no blocks.")
    if blocks[0] != ledger.blocks[0]:
        raise ChainError(0, "Genesis block does not match the stored allocations.")
    for expected_height, stored in enumerate(blocks[1:], start=1):
        if stored.height != expected_height:
            raise ChainError(expected_height, "Block height is out of sequence (a block may be missing).")
        transfers = stored.transfers
        if not isinstance(transfers, list) or len(transfers) != 1 or not isinstance(transfers[0], dict):
            raise ChainError(expected_height, "Block must contain exactly one transfer.")
        t = transfers[0]
        try:
            ledger.transfer(t["sender"], t["recipient"], t["amount"])
        except (ValueError, KeyError, TypeError):
            raise ChainError(expected_height, "Block holds a transfer that is not valid at this point in the chain.")
        if ledger.blocks[-1] != stored:
            raise ChainError(expected_height, "Block hashes or links do not match the recomputed block.")
    if not ledger.verify():
        raise ChainError(None, "Final consistency check failed.")
    return ledger


def check_chain(allocations, blocks) -> dict:
    """Pure verification used for the real chain and for in-memory demos."""
    head = blocks[-1].block_hash if blocks else None
    try:
        replay_chain(allocations, blocks)
    except ChainError as err:
        return {"ok": False, "block_count": len(blocks), "first_bad_height": err.height,
                "reason": err.reason, "head_hash": head}
    return {"ok": True, "block_count": len(blocks), "first_bad_height": None,
            "reason": None, "head_hash": head}


def validate_allocations(allocations) -> None:
    if not isinstance(allocations, dict) or not allocations:
        raise ValueError("Allocations must be a non-empty mapping of account IDs to whole numbers.")
    for account in allocations:
        if not isinstance(account, str) or not ACCOUNT_RE.fullmatch(account):
            raise ValueError("Account IDs must be 3-32 characters: A-Z, 0-9, hyphen or underscore.")


class PersistentEducationalLedger:
    def __init__(self, db_path, allocations: dict | None = None, strict: bool = True):
        self.db_path = str(db_path)
        self._lock = threading.RLock()
        with self._lock:
            with self._db() as db:
                db.execute("CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
                db.execute("CREATE TABLE IF NOT EXISTS blocks (height INTEGER PRIMARY KEY, payload TEXT NOT NULL)")
                row = db.execute("SELECT value FROM metadata WHERE key='allocations'").fetchone()
                if row is None:
                    if allocations is None:
                        raise ValueError("First run requires educational account allocations.")
                    self._initialize(db, allocations)
                elif allocations is not None:
                    raise ValueError("Database already exists; do not overwrite its initial allocations.")
            self._restrict_permissions()
        if strict:
            report = self.integrity_report()
            if not report["ok"]:
                raise ValueError("Stored ledger failed integrity verification: " + str(report["reason"]))

    # ----- connection helpers -------------------------------------------------
    @contextlib.contextmanager
    def _db(self):
        conn = sqlite3.connect(self.db_path, timeout=10)
        try:
            yield conn
            conn.commit()
        except BaseException:
            conn.rollback()
            raise
        finally:
            conn.close()

    def _restrict_permissions(self):
        if os.name == "posix":
            try:
                os.chmod(self.db_path, 0o600)
            except OSError:
                pass

    @staticmethod
    def _initialize(db, allocations):
        validate_allocations(allocations)
        ledger = EducationalLedger(allocations)  # validates supply and values
        db.execute("INSERT INTO metadata(key,value) VALUES('allocations',?)",
                   (json.dumps(allocations, sort_keys=True),))
        for block in ledger.blocks:
            db.execute("INSERT INTO blocks(height,payload) VALUES(?,?)",
                       (block.height, json.dumps(asdict(block), sort_keys=True)))

    def _load(self):
        try:
            with self._db() as db:
                row = db.execute("SELECT value FROM metadata WHERE key='allocations'").fetchone()
                rows = db.execute("SELECT payload FROM blocks ORDER BY height").fetchall()
            allocations = json.loads(row[0])
            blocks = [Block(**json.loads(r[0])) for r in rows]
        except (sqlite3.Error, TypeError, ValueError, KeyError, IndexError):
            raise ChainError(None, "Stored ledger data could not be read.")
        return allocations, blocks

    # ----- public read API ----------------------------------------------------
    def allocations(self) -> dict:
        with self._lock:
            return dict(self._load()[0])

    def blocks(self) -> list[Block]:
        with self._lock:
            return self._load()[1]

    def head_hash(self):
        blocks = self.blocks()
        return blocks[-1].block_hash if blocks else None

    def balances(self) -> dict:
        with self._lock:
            allocations, blocks = self._load()
            try:
                return dict(replay_chain(allocations, blocks).balances)
            except ChainError:
                raise ValueError("Ledger integrity check failed.")

    def integrity_report(self) -> dict:
        with self._lock:
            try:
                allocations, blocks = self._load()
            except ChainError as err:
                return {"ok": False, "block_count": 0, "first_bad_height": err.height,
                        "reason": err.reason, "head_hash": None}
            return check_chain(allocations, blocks)

    def verify(self) -> bool:
        return self.integrity_report()["ok"]

    # ----- writes -------------------------------------------------------------
    def transfer(self, sender: str, recipient: str, amount: int):
        """Validate with the core rules, then append exactly one block."""
        with self._lock:
            try:
                allocations, blocks = self._load()
                ledger = replay_chain(allocations, blocks)
            except ChainError:
                raise ValueError("Ledger integrity check failed.")
            ledger.transfer(sender, recipient, amount)
            new_block = ledger.blocks[-1]
            with self._db() as db:
                db.execute("INSERT INTO blocks(height,payload) VALUES(?,?)",
                           (new_block.height, json.dumps(asdict(new_block), sort_keys=True)))
            return new_block

    def reset(self, allocations: dict) -> None:
        """Erase all blocks and start a fresh genesis. Demo data only."""
        with self._lock:
            with self._db() as db:
                db.execute("DELETE FROM blocks")
                db.execute("DELETE FROM metadata")
                self._initialize(db, allocations)
