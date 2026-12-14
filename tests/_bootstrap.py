"""Puts backend/ on the import path for the tests."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

import contextlib
import sqlite3


@contextlib.contextmanager
def raw_db(path):
    """Direct database access for tamper tests; commits and always closes."""
    conn = sqlite3.connect(str(path))
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()
