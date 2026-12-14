"""Tamper-evident audit log for the MDIMER / DMD educational prototype.

Each entry stores the hash of the previous entry, so editing or deleting a row
in the middle of the log is detected. Removing entries from the END of the log
cannot be detected without an external copy of the latest hash; this is a known
limitation of any purely local hash chain.
"""
from __future__ import annotations

import contextlib
import json
import sqlite3
import threading
import time

from dmd_config import EVENT_CATEGORY, MAX_AUDIT_PAGE
from dmd_core import digest

GENESIS_HASH = "0" * 64


class AuditLog:
    def __init__(self, db_path, clock=time.time):
        self.db_path = str(db_path)
        self._clock = clock
        self._lock = threading.RLock()
        with self._db() as db:
            db.execute(
                "CREATE TABLE IF NOT EXISTS audit_log ("
                "seq INTEGER PRIMARY KEY, ts INTEGER NOT NULL, event TEXT NOT NULL, "
                "detail TEXT NOT NULL, prev_hash TEXT NOT NULL, entry_hash TEXT NOT NULL)"
            )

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

    @staticmethod
    def _hash(seq, ts, event, detail_text, prev_hash):
        return digest({"seq": seq, "ts": ts, "event": event, "detail": detail_text, "prev_hash": prev_hash})

    def append(self, event: str, detail: dict | None = None) -> dict:
        if not isinstance(event, str) or event not in EVENT_CATEGORY:
            raise ValueError("Unknown audit event type.")
        detail_text = json.dumps(detail or {}, sort_keys=True, separators=(",", ":"))
        if len(detail_text) > 1000:
            raise ValueError("Audit detail is too large.")
        with self._lock:
            with self._db() as db:
                last = db.execute("SELECT seq, entry_hash FROM audit_log ORDER BY seq DESC LIMIT 1").fetchone()
                seq, prev = (last[0] + 1, last[1]) if last else (1, GENESIS_HASH)
                ts = int(self._clock())
                entry_hash = self._hash(seq, ts, event, detail_text, prev)
                db.execute("INSERT INTO audit_log(seq,ts,event,detail,prev_hash,entry_hash) VALUES(?,?,?,?,?,?)",
                           (seq, ts, event, detail_text, prev, entry_hash))
        return self._row({"seq": seq, "ts": ts, "event": event, "detail": detail_text,
                          "prev_hash": prev, "entry_hash": entry_hash})

    @staticmethod
    def _row(r: dict) -> dict:
        try:
            detail = json.loads(r["detail"])
        except ValueError:
            detail = {}
        return {"seq": r["seq"], "ts": r["ts"], "event": r["event"],
                "category": EVENT_CATEGORY.get(r["event"], "system"),
                "detail": detail, "entry_hash": r["entry_hash"], "prev_hash": r["prev_hash"]}

    def entries(self, limit: int = 100, category: str | None = None, q: str | None = None) -> list[dict]:
        if not isinstance(limit, int) or isinstance(limit, bool) or not 1 <= limit <= MAX_AUDIT_PAGE:
            raise ValueError(f"limit must be a whole number from 1 to {MAX_AUDIT_PAGE}")
        with self._lock, self._db() as db:
            db.row_factory = sqlite3.Row
            rows = [dict(r) for r in db.execute("SELECT * FROM audit_log ORDER BY seq DESC")]
        out = []
        needle = q.strip().lower() if isinstance(q, str) and q.strip() else None
        for r in rows:
            item = self._row(r)
            if category and item["category"] != category:
                continue
            if needle:
                hay = (item["event"] + " " + json.dumps(item["detail"], sort_keys=True)).lower()
                if needle not in hay:
                    continue
            out.append(item)
            if len(out) >= limit:
                break
        return out

    def verify(self) -> dict:
        with self._lock, self._db() as db:
            db.row_factory = sqlite3.Row
            rows = [dict(r) for r in db.execute("SELECT * FROM audit_log ORDER BY seq")]
        prev = GENESIS_HASH
        for index, r in enumerate(rows, start=1):
            expected = self._hash(r["seq"], r["ts"], r["event"], r["detail"], prev)
            if r["seq"] != index or r["prev_hash"] != prev or r["entry_hash"] != expected:
                return {"ok": False, "count": len(rows), "first_bad_seq": r["seq"], "head_hash": None}
            prev = r["entry_hash"]
        return {"ok": True, "count": len(rows), "first_bad_seq": None,
                "head_hash": prev if rows else None}
