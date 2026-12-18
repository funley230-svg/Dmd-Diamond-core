# Test report

Run on 2026-12-12 in the build environment (Linux, Python 3.13, Node 22, Chromium via Playwright). Everything below was actually run; nothing is estimated.

## Results

| Suite | Command | Result |
|---|---|---|
| Backend unit and API tests | `python3 -m unittest discover -s tests` | **76 passed**, 0 failed, with `ResourceWarning` treated as an error (no leaked database connections) |
| JavaScript tests | `node --test tests/js/engine.test.js tests/js/chain.test.js tests/js/market.test.js` | **46 passed**, 0 failed (19 engine, 11 wallet and explainer, 16 market) |
| Real-browser checks | `python3 tests/e2e/browser_qa.py` | **222 passed**, 0 failed |

## What the backend tests cover

- Original Milestone 2 to 4 tests, carried over unchanged (core ledger, storage, explorer).
- Direct edits to the SQLite file: edited amount, edited hash, deleted block, garbage row, altered genesis allocations. Each is detected, with the failing block number.
- Audit log: edited and deleted entries detected; the known limit (deleting the newest entry is not detected) is tested and documented.
- Wallet service, including a regression test for the Milestone 5 bug where creating an account made `verify()` return false.
- Guardian: 16 labelled inputs against expected rules, secrets never echoed back, slow-input timing, self-checks passing on healthy data and failing on tampered data, bad file permissions, non-local bind and secret-looking columns.
- HTTP server on a real local port: security headers, wrong or missing client header, wrong content type, malformed and oversized bodies, cross-origin and foreign-host requests, path traversal, rejected transfers, reset confirmation, and a database edited while the server is running.

## What the browser-engine tests cover

SHA-256 against Node's own `crypto` on edge lengths and Unicode; canonical JSON and block hashes against values produced by the Python code; the Python-built chain verifies in JavaScript and the JavaScript engine rebuilds the identical chain; tamper detection; Guardian verdicts identical to Python; rejected inputs including `__proto__`, `NaN`, `Infinity`; persistence, corrupt-storage recovery and audit-log tampering.

## What the real-browser checks cover (run in both server mode and `file://` mode)

- All six screens render with one heading and pass an automated accessibility scan (button and link names, image alt text, field labels, landmarks, duplicate ids, page language).
- No console errors across all screens. The only console messages ignored are the browser's own notes about 4xx answers that the test triggers on purpose.
- No horizontal scrolling on any screen at 360, 390, 768, 1280 and 1600 pixels wide; navigation visible; tap targets at least 36 pixels on phone widths.
- Flows: sample activity, verify (every block turns verified), block detail dialog, demo transfer, validation errors (empty, overspend, decimal), rename, search (account, block, no match, script text shown as text), tamper demo, Guardian checks and text inspector, remembered checklist, activity filters and search, node simulation.
- Persistence across a page reload; data edited behind the app's back shows "Needs attention", fails verification at the right block, and pauses the wallet.
- Keyboard: skip link first, controls reachable, visible focus ring.
- Server mode: the Content-Security-Policy blocks an injected inline script; the service worker registers.

## Not tested

A physical Android phone, Safari, Firefox, a screen reader, load or stress, and any independent security review. See `KNOWN_LIMITATIONS.md`.

## Bugs found and fixed during this work

| Found in | Problem | Fix |
|---|---|---|
| Milestone 5 wallet | Creating an account made `verify()` return false | Wallet no longer edits balances outside the chain; regression test added |
| Milestone 5 wallet | Not connected to storage; data vanished on exit | Wallet now writes through the SQLite ledger |
| Milestone 4 storage | Database connections were never closed | Every connection is closed; tests run with warnings as errors |
| Milestone 4 storage | No test for edits made directly in the database | Added five tamper tests |
| Milestone 6/7 UI | All data was typed in by hand; most buttons did nothing | Rebuilt as a real app on the ledger |
| New UI | 2-pixel sideways scroll on 360-pixel phones in server mode | Shorter, shrinkable top badge |
| New UI | Wallet showed an empty error when the chain was edited | Clear "Wallet paused" screen |
| New code | A script-detection pattern could scan unbounded text | Bounded the pattern; timing test added |

## Added later: Learn, Developer Hub and the token contract

- **Learn (English and Urdu) and Developer Hub**: covered by the real-browser run above, in both server mode and `file://` mode. Checks include the known SHA-256 of "abc", the right-to-left Urdu switch, that the choice is remembered after a reload, and a read-only API call that returns the fixed supply.
- **Solidity contract (`chain/`)**: **compiled and tested on GitHub Actions.** GitHub Actions run 49237948648 (2026-12-14, Node 22): the contract compiled and all 8 tests passed (8 passing). Not audited, not deployed. The first two CI attempts failed on dependency installation (a native Hardhat library, then a peer-dependency conflict from a version pin I tried); the fix was Node 22 with the original version range. The native-library install failure came back once on 2026-12-17 (it is intermittent), so the workflow now retries the install.
- **Not tested**: a physical Android phone, Safari, Firefox, a screen reader, any independent security review.

## Testnet wallet page (read-only)

- Tested with a **fake wallet** that records every request. A real wallet extension (MetaMask, Coinbase Wallet and so on) has **not** been tried, and neither has a real Base Sepolia read.
- Proven by tests: the wallet wrapper only allows `eth_requestAccounts`, `eth_accounts`, `eth_chainId` and `eth_call`; signing and sending methods are blocked and never reach the wallet. The browser run asserts the fake wallet saw only read requests.
- The transaction explainer is rules, not AI. It understands transfer, approve (including unlimited and cancel), transferFrom, setApprovalForAll and plain coin sends, and it warns about mainnet, other networks and the zero address. Anything else is shown as "unknown" with a caution.

## Market Lab (education and paper trading)

- **What was tested**: indicator maths on known inputs (EMA of a constant, RSI of rising and falling series, ATR, VWAP), candle patterns on hand-made candles, breakout held/fakeout/too-recent classification, volatility level, swing structure on a hand-made uptrend, candle resampling, paper-trade outcomes (target, stop, both in one candle, still open, fees), input errors, determinism of the synthetic sample, and the browser flow in both modes.
- **What was NOT tested**: accuracy against real market data. No live data source is connected, so there was no comparison with an exchange or a charting program. The indicator formulas follow the usual definitions (Wilder RSI and ATR, standard EMA and MACD 12/26/9), but small differences from other tools are possible.
- **Honest limits**: the patterns and scenarios are readable rules, not predictions, and not advice. Synthetic data is always rated "Insufficient data". Leverage, futures, funding fees and order placement are deliberately not built.
