#!/usr/bin/env python3
"""Generate tests/vectors.json from the PYTHON implementation. The browser engine
must reproduce every value exactly (hashes, chain, search, Guardian verdicts)."""
from __future__ import annotations
import json, sys, tempfile
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend")); sys.path.insert(0, str(ROOT / "tests"))
from dmd_audit import AuditLog
from dmd_config import DEFAULT_ALLOCATIONS
from dmd_core import digest
from dmd_explorer import EducationalExplorer
from dmd_guardian import Guardian
from dmd_network import simulate_nodes, tamper_demo
from dmd_storage import PersistentEducationalLedger, check_chain
from dmd_wallet_service import DemoWalletService
from test_guardian_network import GUARDIAN_CASES

def build():
    with tempfile.TemporaryDirectory() as d:
        path = Path(d) / "v.sqlite3"
        audit = AuditLog(path, clock=lambda: 1_700_000_000)
        ledger = PersistentEducationalLedger(path, DEFAULT_ALLOCATIONS)
        wallet = DemoWalletService(ledger, audit)
        wallet.seed_sample_activity()
        ex = EducationalExplorer(ledger)
        from dataclasses import asdict
        blocks = [asdict(b) for b in ledger.blocks()]
        g = Guardian()
        digests = [
            {"in": {"b": 1, "a": [1, "x", None, True], "z": {"k": "v"}}},
            {"in": {"text": "café ☃ \"quoted\" \\ slash"}},
            {"in": {"n": 12345678, "neg": -5, "empty": {}, "list": []}},
            {"in": {"emoji": "\U0001F48E", "ctl": "a\tb\nc"}},
        ]
        for item in digests:
            item["out"] = digest(item["in"])
        tx = blocks[2]["transfers"][0]
        return {
            "allocations": DEFAULT_ALLOCATIONS, "blocks": blocks,
            "head_hash": blocks[-1]["block_hash"], "digests": digests,
            "sha256": [{"in": s, "out": __import__("hashlib").sha256(s.encode()).hexdigest()}
                       for s in ["", "abc", "a" * 55, "a" * 56, "a" * 64, "a" * 1000, "é☃\U0001F48E"]],
            "txid_block2": ex.block(2)["transfers"][0]["demo_transaction_id"],
            "search": {"hash_prefix": blocks[3]["block_hash"][:10], "tx_prefix": ex.block(2)["transfers"][0]["demo_transaction_id"][:12],
                       "result_hash": [r["type"] for r in ex.search(blocks[3]["block_hash"][:10])["results"]],
                       "result_account": [r["type"] for r in ex.search("demo-alpha")["results"]]},
            "guardian": [{"text": t, "ids": [f["id"] for f in g.inspect(t)["findings"]], "verdict": g.inspect(t)["verdict"]} for t, _ in GUARDIAN_CASES],
            "tamper": tamper_demo(DEFAULT_ALLOCATIONS, ledger.blocks()),
            "nodes_clean": {k: v for k, v in simulate_nodes(DEFAULT_ALLOCATIONS, ledger.blocks()).items() if k in ("in_sync", "all_agree")},
            "nodes_tampered": {k: v for k, v in simulate_nodes(DEFAULT_ALLOCATIONS, ledger.blocks(), True).items() if k in ("in_sync", "all_agree", "tampered")},
            "tx_example": {"block_height": 2, "index": 0, **tx},
            "tx_example_digest": digest({"block_height": 2, "index": 0, **tx}),
        }

if __name__ == "__main__":
    out = ROOT / "tests" / "vectors.json"
    out.write_text(json.dumps(build(), indent=1, sort_keys=True), encoding="utf-8")
    print("wrote", out.relative_to(ROOT))
