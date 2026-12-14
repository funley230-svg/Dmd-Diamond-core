"""Educational network demonstrations.

Everything here runs inside ONE local process on COPIES of the chain. The
"nodes" are simulations that replay the same data; they are not independent
computers and this is not a live network.
"""
from __future__ import annotations

from dataclasses import asdict

from dmd_core import Block
from dmd_storage import check_chain

NODE_NAMES = ("SIM-NODE-A", "SIM-NODE-B", "SIM-NODE-C")
NOTE = ("Simulated nodes replay the same local data in one process. "
        "They are not independent machines and no network exists.")


def copy_blocks(blocks) -> list[Block]:
    return [Block(**asdict(b)) for b in blocks]


def tamper_copy(blocks):
    """Edit one value in a COPY of the chain and describe what changed."""
    blocks = copy_blocks(blocks)
    for block in reversed(blocks[1:]):
        if block.transfers:
            old = block.transfers[0]["amount"]
            block.transfers[0]["amount"] = old + 1
            return blocks, {"height": block.height, "field": "transfer amount", "from": str(old), "to": str(old + 1)}
    old = blocks[0].state_hash
    flipped = old[:-1] + ("0" if old[-1] != "0" else "1")
    blocks[0].state_hash = flipped
    return blocks, {"height": 0, "field": "state hash", "from": old[:12] + "...", "to": flipped[:12] + "..."}


def tamper_demo(allocations, blocks) -> dict:
    edited, change = tamper_copy(blocks)
    return {"simulated": True, "change": change, "report": check_chain(allocations, edited),
            "original_report": check_chain(allocations, blocks),
            "note": "Only a copy in memory was edited. The stored ledger was not touched."}


def simulate_nodes(allocations, blocks, tamper_one: bool = False) -> dict:
    nodes = []
    change = None
    for index, name in enumerate(NODE_NAMES):
        node_blocks = copy_blocks(blocks)
        if tamper_one and index == len(NODE_NAMES) - 1:
            node_blocks, change = tamper_copy(node_blocks)
        report = check_chain(allocations, node_blocks)
        nodes.append({"name": name, "simulated": True, "height": node_blocks[-1].height,
                      "head_hash": node_blocks[-1].block_hash, "verified": report["ok"],
                      "status": "in_sync" if report["ok"] else "rejected_chain",
                      "reason": report["reason"], "first_bad_height": report["first_bad_height"]})
    in_sync = sum(1 for n in nodes if n["verified"])
    return {"simulated": True, "nodes": nodes, "in_sync": in_sync, "total": len(nodes),
            "all_agree": in_sync == len(nodes), "tampered": change, "note": NOTE}
