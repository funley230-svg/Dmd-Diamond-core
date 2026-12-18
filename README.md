# MDIMER / DMD: educational ledger prototype

MDIMER is a **learning project** that shows how a hash-linked ledger, a demo wallet, a block explorer and simple defensive security checks fit together. It runs on one device and uses sample data.

**What it is not.** It is not a live blockchain, not a cryptocurrency, not an investment and not a payment system. There are no real keys, no deposits or withdrawals, no trading and no price. "DMD units" are demo numbers that carry no value. Nothing here should be presented to anyone as something to buy.

## Open it in 30 seconds

**Easiest (works on a phone, no setup):** open `frontend/index.html` in a browser. The app runs entirely in the browser and saves its demo ledger in that browser only.

**Full version (adds a real SQLite database):** needs Python 3.9 or newer and nothing else.

```
python3 backend/server.py
```

Then open `http://localhost:8080`. The server listens on your own device only. See `docs/ANDROID_GUIDE.md` for a step-by-step guide for an Android phone (English and Urdu).

## What is inside

| Screen | What it shows |
|---|---|
| Overview | Status of the chain, a row of linked blocks, verify button, recent activity |
| Wallet concept | Demo accounts, balances, demo transfers, history, plain-language key safety |
| Explorer | Blocks, hashes, search, integrity check, a tamper demo on a copy |
| AI Guardian | Self-checks with stated limits, text inspector, safe-habit checklist |
| Activity | Tamper-evident event log with filters and search |
| Learn | Short lessons in English and Urdu with a live hash demo |
| Developer Hub | API reference and read-only calls you can try |
| Testnet wallet | Read-only wallet connection, read a test token, explain a transaction with warnings |
| Market Lab | Education only: candle patterns, indicators, structure, support/resistance, scenarios, paper trading. No live data, no orders |
| Network | Block anatomy, agreement concepts, health from real tests, simulated nodes |

## Roadmap and testnet

- `docs/ROADMAP.md` lists all 15 modules with honest statuses. Several (Pay, Merchant, Community, AI Assistant) are concepts only.
- `chain/` holds a test token for Base Sepolia. It compiles and its 8 tests pass on GitHub Actions (run 49237948648). It is not audited and not deployed. See `docs/TESTNET_GUIDE.md`.
- `docs/MAINNET_READINESS.md`: not ready. `docs/AI_POLICY.md`: AI never moves funds or touches keys.

## Honest status

- The ledger uses SHA-256 hash links and replays every transfer to verify. A hash chain alone is not a production blockchain: there are no signatures, no peers, no consensus and no fees.
- "AI Guardian" is a set of readable rules and real local checks. It is not artificial intelligence and it cannot make anything unhackable.
- The simulated nodes run in one process on copies of the same data. They are not independent computers.
- See `docs/KNOWN_LIMITATIONS.md` for the full list and `docs/TEST_REPORT.md` for exactly what was tested.

## Tests

```
python3 -m unittest discover -s tests        # 76 backend tests
node --test tests/js/engine.test.js tests/js/chain.test.js tests/js/market.test.js   # 46 JavaScript tests (19 engine, 11 wallet, 16 market)
python3 tests/e2e/browser_qa.py              # 222 real-browser checks (needs Playwright + Chromium)
```

## Folder map

```
backend/    Python: ledger core, SQLite storage, audit log, explorer, wallet service, Guardian, server
frontend/   The web app (HTML, CSS, JavaScript, icons, manifest, offline cache)
shared/     Guardian rules used by both Python and the browser
tests/      Python, JavaScript and browser tests
tools/      Icon generator, rule builder, test-vector generator
docs/       Architecture, API, test report, limitations, checklist, guides
legacy/     Your original milestone ZIPs, untouched
```

## If this ever grows beyond a classroom demo

Launching a real coin, handling real money, or asking people to invest are regulated activities. They would need adult oversight, legal advice, compliance and independent security audits first. This prototype deliberately does none of that.
