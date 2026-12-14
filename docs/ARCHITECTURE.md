# Architecture

## Two engines, one interface

The screens talk to a single adapter (`frontend/js/api.js`). Behind it:

| Mode | When | Where data lives |
|---|---|---|
| Server | The page is served by `backend/server.py` and `/api/health` answers | SQLite file `data/dmd-educational.sqlite3` |
| Browser | The page is opened as a file, or no server answers | This browser's site storage (`localStorage`) |

Both engines return identical shapes. `tests/js/engine.test.js` proves the browser engine produces the same hashes as Python by checking against `tests/vectors.json`, which is generated from the Python code by `tools/make_vectors.py`.

## Data model

**Block** (`dmd_core.Block`)

| Field | Meaning |
|---|---|
| `height` | Position, starting at 0 (genesis) |
| `previous_hash` | `block_hash` of the block before; 64 zeros for genesis |
| `transfers` | List of `{sender, recipient, amount}`. This prototype allows exactly one per block after genesis |
| `state_hash` | SHA-256 of every account balance after the block |
| `block_hash` | SHA-256 of the four fields above |

Hashing input is canonical JSON (sorted keys, compact separators, ASCII-escaped), so Python and JavaScript agree byte for byte.

**Tables** (SQLite): `metadata` (genesis allocations), `blocks` (one JSON payload per height), `profiles` (display names), `audit_log` (hash-chained events).

## Verification

`dmd_storage.replay_chain` rebuilds the ledger from the genesis allocations and re-applies each stored transfer. Every stored block must equal the block recomputed from the previous state. An edited amount, edited hash, deleted block, wrong order, edited genesis allocation or unreadable row all fail, and the first failing height is reported. Transfers are refused while the chain fails verification.

## Audit log

Each entry stores the hash of the previous entry. Editing or deleting a middle entry is detected. Deleting the newest entries is not, because nothing outside the log remembers its latest hash. This is documented and covered by a test.

## API routes (server mode)

| Method and path | Purpose |
|---|---|
| GET `/api/health`, `/api/overview` | Status and totals |
| GET `/api/accounts`, `/api/accounts/{id}`, `/api/accounts/{id}/history` | Demo accounts |
| GET `/api/blocks?limit&offset`, `/api/blocks/{height}` | Blocks, newest first |
| GET `/api/transactions`, `/api/search?q=` | Transfers and search |
| GET `/api/activity?category&q&limit` | Audit log |
| POST `/api/verify` | Replay and verify, recorded in the log |
| POST `/api/transfer` | Demo transfer |
| POST `/api/accounts/{id}/label` | Rename a demo account |
| POST `/api/guardian/checks`, `/api/guardian/inspect` | Guardian |
| POST `/api/network/simulate`, `/api/network/tamper-demo` | Simulations on copies |
| POST `/api/demo/seed`, `/api/demo/reset` | Sample data, reset (needs `confirm: "RESET"`) |

Errors use `{"error": {"code", "message"}}` with 400, 403, 404, 405, 409, 413, 415, 422, 429 or 500.

## Security choices (and their limits)

- Server binds to `127.0.0.1` by default and rejects foreign `Host` headers.
- Strict Content-Security-Policy (`script-src 'self'`, no inline scripts or styles), `nosniff`, no framing, no referrer.
- POST requires `Content-Type: application/json`, a custom `X-DMD-Client` header and a same-origin `Origin`; body size is capped at 4,096 bytes; 60 POSTs per minute per address.
- All SQL is parameterised. The UI builds pages with DOM nodes and `textContent`, never `innerHTML`.
- Static files are served only from `frontend/`, with traversal and dotfiles refused.
- Guardian never stores pasted text, only rule IDs.
- The database file is set to owner-only permissions on Linux and Android.

None of this makes the prototype unhackable. See `KNOWN_LIMITATIONS.md`.
