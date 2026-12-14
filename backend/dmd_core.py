"""DMD educational ledger core.

This is a local learning prototype only. It is NOT a cryptocurrency,
wallet, payment system, blockchain network, or production security software.
"""
from __future__ import annotations
from dataclasses import dataclass, asdict
from hashlib import sha256
import json
from typing import Iterable

MAX_SUPPLY = 100_000_000
SYSTEM_ACCOUNT = "DMD-EDU-TREASURY"

@dataclass(frozen=True)
class Transfer:
    sender: str
    recipient: str
    amount: int

@dataclass
class Block:
    height: int
    previous_hash: str
    transfers: list[dict]
    state_hash: str
    block_hash: str

def canonical(obj) -> bytes:
    return json.dumps(obj, sort_keys=True, separators=(",", ":")).encode()

def digest(obj) -> str:
    return sha256(canonical(obj)).hexdigest()

class EducationalLedger:
    def __init__(self, allocations: dict[str, int]):
        if not allocations or any(not isinstance(v, int) or v < 0 for v in allocations.values()):
            raise ValueError("Allocations must be non-negative whole numbers.")
        if sum(allocations.values()) != MAX_SUPPLY:
            raise ValueError("Initial allocations must equal the fixed educational supply.")
        self.balances = dict(allocations)
        self.blocks: list[Block] = []
        self._append_block([])

    def _append_block(self, transfers: list[Transfer]):
        prev = self.blocks[-1].block_hash if self.blocks else "0" * 64
        payload = [asdict(t) for t in transfers]
        state_hash = digest(self.balances)
        body = {
            "height": len(self.blocks),
            "previous_hash": prev,
            "transfers": payload,
            "state_hash": state_hash,
        }
        self.blocks.append(Block(**body, block_hash=digest(body)))

    def transfer(self, sender: str, recipient: str, amount: int):
        if not sender or not recipient or sender == recipient:
            raise ValueError("Sender and recipient must be different named accounts.")
        if not isinstance(amount, int) or isinstance(amount, bool) or amount <= 0:
            raise ValueError("Amount must be a positive whole number.")
        if sender not in self.balances or recipient not in self.balances:
            raise ValueError("Both accounts must already exist in this learning prototype.")
        if self.balances[sender] < amount:
            raise ValueError("Insufficient educational balance.")
        self.balances[sender] -= amount
        self.balances[recipient] += amount
        self._append_block([Transfer(sender, recipient, amount)])

    def verify(self) -> bool:
        if not self.blocks:
            return False
        expected_prev = "0" * 64
        for i, block in enumerate(self.blocks):
            body = {
                "height": block.height,
                "previous_hash": block.previous_hash,
                "transfers": block.transfers,
                "state_hash": block.state_hash,
            }
            if block.height != i or block.previous_hash != expected_prev:
                return False
            if digest(body) != block.block_hash:
                return False
            expected_prev = block.block_hash
        return self.blocks[-1].state_hash == digest(self.balances)

    def total_supply(self) -> int:
        return sum(self.balances.values())
