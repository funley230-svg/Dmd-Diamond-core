"""Read-only explorer for the MDIMER / DMD educational ledger.

No real addresses, assets, network access or financial operations. Every
identifier here is local demo data.
"""
from __future__ import annotations

import re
from dataclasses import asdict

from dmd_config import ACCOUNT_RE, MAX_PAGE, MAX_SEARCH_CHARS, MAX_TX_PAGE, NETWORK_NAME
from dmd_core import MAX_SUPPLY, digest

HEX_RE = re.compile(r"^[0-9a-f]{4,64}$")


def demo_tx_id(block_height: int, index: int, transfer: dict) -> str:
    """Deterministic demo transaction ID (a hash of its position and content)."""
    return digest({"block_height": block_height, "index": index, **transfer})


def _check_limit(value, maximum):
    if not isinstance(value, int) or isinstance(value, bool) or not 1 <= value <= maximum:
        raise ValueError(f"limit must be a whole number from 1 to {maximum}")


def _check_offset(value):
    if not isinstance(value, int) or isinstance(value, bool) or value < 0:
        raise ValueError("offset must be a whole number of 0 or more")


class EducationalExplorer:
    def __init__(self, ledger):
        self.ledger = ledger

    def overview(self) -> dict:
        report = self.ledger.integrity_report()
        blocks = self.ledger.blocks() if report["ok"] else []
        try:
            balances = self.ledger.balances()
        except ValueError:
            balances = None
        tx_count = sum(len(b.transfers) for b in blocks)
        return {
            "network": NETWORK_NAME,
            "is_demo": True,
            "verified": report["ok"],
            "integrity": report,
            "block_count": report["block_count"],
            "latest_height": blocks[-1].height if blocks else None,
            "head_hash": report["head_hash"],
            "transaction_count": tx_count,
            "fixed_supply": MAX_SUPPLY,
            "total_educational_supply": sum(balances.values()) if balances is not None else None,
            "account_count": len(balances) if balances is not None else None,
        }

    def blocks(self, limit: int = 20, offset: int = 0) -> list[dict]:
        _check_limit(limit, MAX_PAGE)
        _check_offset(offset)
        blocks = self.ledger.blocks()
        newest_first = list(reversed(blocks))
        return [self._block_dict(b) for b in newest_first[offset:offset + limit]]

    def block(self, height: int):
        if not isinstance(height, int) or isinstance(height, bool) or height < 0:
            raise ValueError("height must be a whole number of 0 or more")
        blocks = self.ledger.blocks()
        if height >= len(blocks):
            return None
        return self._block_dict(blocks[height])

    @staticmethod
    def _block_dict(block) -> dict:
        data = asdict(block)
        data["transfer_count"] = len(block.transfers)
        data["transfers"] = [
            {**t, "demo_transaction_id": demo_tx_id(block.height, i, t)}
            for i, t in enumerate(block.transfers)
        ]
        return data

    def account(self, account_id: str):
        if not isinstance(account_id, str) or not account_id:
            raise ValueError("A demo account ID is required")
        balances = self.ledger.balances()
        if account_id not in balances:
            return None
        return {"account_id": account_id, "is_demo": True, "balance": balances[account_id]}

    def transactions(self, limit: int = 50, offset: int = 0, account: str | None = None) -> list[dict]:
        _check_limit(limit, MAX_TX_PAGE)
        _check_offset(offset)
        found = []
        for block in self.ledger.blocks():
            for index, transfer in enumerate(block.transfers):
                if account and account not in (transfer["sender"], transfer["recipient"]):
                    continue
                tx = {"block_height": block.height, "index": index, **transfer}
                tx["demo_transaction_id"] = digest(tx)
                found.append(tx)
        found.reverse()
        return found[offset:offset + limit]

    def find_transaction(self, tx_id: str):
        if not isinstance(tx_id, str) or len(tx_id) != 64:
            return None
        for block in self.ledger.blocks():
            for index, transfer in enumerate(block.transfers):
                tx = {"block_height": block.height, "index": index, **transfer}
                tx["demo_transaction_id"] = digest(tx)
                if tx["demo_transaction_id"] == tx_id:
                    return tx
        return None

    def search(self, query: str) -> dict:
        """Find a block (height or hash prefix), transaction (ID prefix) or account."""
        if not isinstance(query, str):
            raise ValueError("Search text is required")
        q = query.strip()
        if len(q) > MAX_SEARCH_CHARS:
            raise ValueError(f"Search text must be at most {MAX_SEARCH_CHARS} characters")
        results = []
        if not q:
            return {"query": q, "results": results}
        blocks = self.ledger.blocks()
        lower = q.lower()
        if q.isdigit() and int(q) < len(blocks):
            results.append({"type": "block", "data": self._block_dict(blocks[int(q)])})
        if HEX_RE.fullmatch(lower):
            for b in blocks:
                if b.block_hash.startswith(lower) and not any(
                        r["type"] == "block" and r["data"]["height"] == b.height for r in results):
                    results.append({"type": "block", "data": self._block_dict(b)})
            if len(lower) >= 6:
                for b in blocks:
                    for i, t in enumerate(b.transfers):
                        txid = demo_tx_id(b.height, i, t)
                        if txid.startswith(lower):
                            results.append({"type": "transaction", "data": {
                                "block_height": b.height, "index": i, **t, "demo_transaction_id": txid}})
        upper = q.upper()
        if ACCOUNT_RE.fullmatch(upper):
            try:
                acct = self.account(upper)
            except ValueError:
                acct = None
            if acct:
                results.append({"type": "account", "data": acct})
        return {"query": q, "results": results[:25]}
