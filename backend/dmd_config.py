"""Shared constants for the MDIMER / DMD educational prototype.

Everything here is configuration for a LOCAL LEARNING PROTOTYPE. The 100,000,000
figure is a fixed number used to teach supply-invariant checks; no coin has
been issued and nothing here is a financial product.
"""
from __future__ import annotations
import re

from dmd_core import MAX_SUPPLY

APP_NAME = "MDIMER"
NETWORK_NAME = "DMD-EDUCATIONAL-LOCAL"
SCHEMA_VERSION = 1

# Demo accounts created in the genesis block on the first run.
# Account IDs are labels, NOT cryptographic addresses.
TREASURY = "DMD-EDU-TREASURY"
DEFAULT_ALLOCATIONS = {
    TREASURY: MAX_SUPPLY - 2_500,
    "DEMO-ALPHA": 1_000,
    "DEMO-BETA": 1_000,
    "DEMO-GAMMA": 500,
}
DEFAULT_LABELS = {
    TREASURY: "Educational treasury",
    "DEMO-ALPHA": "Alpha demo wallet",
    "DEMO-BETA": "Beta demo wallet",
    "DEMO-GAMMA": "Gamma demo wallet",
}

ACCOUNT_RE = re.compile(r"^[A-Z0-9][A-Z0-9_-]{2,31}$")

# Input and output limits (defence against oversized requests).
MAX_BODY_BYTES = 4096
MAX_LABEL_LEN = 40
MAX_INSPECT_CHARS = 2000
MAX_SEARCH_CHARS = 64
MAX_PAGE = 100
MAX_TX_PAGE = 200
MAX_AUDIT_PAGE = 200

# Events written to the tamper-evident audit log, grouped for the Activity view.
# The category is derived when reading, so it is not part of the hashed data.
EVENT_CATEGORY = {
    "ledger_initialized": "system",
    "ledger_reset": "system",
    "sample_activity_created": "system",
    "server_started": "system",
    "transfer_confirmed": "transfer",
    "transfer_rejected": "error",
    "request_rejected": "error",
    "server_error": "error",
    "label_updated": "wallet",
    "verify_run": "validation",
    "tamper_demo_run": "validation",
    "node_simulation_run": "validation",
    "guardian_checks_run": "guardian",
    "guardian_input_inspected": "guardian",
}
CATEGORIES = ("transfer", "validation", "guardian", "wallet", "system", "error")
