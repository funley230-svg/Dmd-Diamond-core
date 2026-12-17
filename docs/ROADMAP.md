# Ecosystem roadmap: 15 modules, honest status

Status words used here and nowhere else:

- **Tested**: built, and an automated test I ran covers it.
- **Written, not run**: source exists but I could not run it in this environment (no Solidity compiler). It must be run before anyone relies on it.
- **Demo concept**: shown in the app as an explanation or local demo only.
- **Not started**: nothing exists.
- **Needs money or adults**: cannot be done at zero budget or by a minor alone.

Everything is **testnet and educational**. No module handles real funds.

| # | Module | Status | What exists today | What it would take to go further |
|---|---|---|---|---|
| 1 | AI Assistant | Demo concept | Guardian and Learn explain ideas with fixed, readable text. No language model is connected | A hosted language model costs money per use. Free option: ship the written lessons, add a small local FAQ search |
| 2 | Smart Wallet | Tested (read-only, fake wallet) | Demo accounts and transfers (tested), plus a read-only testnet wallet page: connect, read a token, explain a transaction. It cannot sign or send. Tested only against a fake wallet | Try it with a real wallet on Base Sepolia; add sending only with a reviewed, tested confirmation step the user signs themselves |
| 3 | Pay | Demo concept | Demo transfer between demo accounts only | Real payments are regulated. Not for a minor to build or run |
| 4 | Explorer | Tested | Blocks, hashes, search, verify, tamper demo for the local ledger | Reading Base Sepolia needs a block-explorer link (free) and a read-only RPC (free tier) |
| 5 | Security Center | Tested (rules) | AI Guardian: self-checks and text inspector (phishing patterns, secrets, injection, scam wording) | Token and contract warnings need real chain data and a reviewed rule set |
| 6 | Portfolio | Demo concept | Wallet history and balance for demo accounts | Real tracking needs wallet connection; no prices will ever be shown without a reliable, cited source |
| 7 | Learn | Tested | Bilingual (English and Urdu) lessons with a live SHA-256 demo | More lessons; review by a teacher |
| 8 | Merchant | Not started | None | Needs Pay, legal review, tax and consumer rules. Adult-led |
| 9 | Developer Hub | Tested | API reference with read-only live "Try it" calls | Contract ABI page after the contract is compiled |
| 10 | Community | Not started | None | Governance with real tokens has legal and security issues. A feedback form on GitHub Discussions is free |
| 11 | Notifications | Demo concept | The Activity log records every event | Push or email alerts need a server and, for scale, money |
| 12 | Multilingual | Partly built | Learn is English and Urdu. The rest of the app is English | Translate every screen; have a native speaker review |
| 13 | Accessibility | Tested (basic) | Keyboard, focus, labels, contrast, reduced motion, phone layout | Screen-reader audit by a real user |
| 14 | AI Workflow Engine | Tested (partly) | Test suites, a real-browser QA run, tamper checks, a GitHub Actions file for contracts | Free GitHub Actions can run these on every change (see `.github/workflows`) |
| 15 | Analytics | Tested (local) | Supply, block and transfer counts from the local ledger. No prices or market data | Public testnet stats need a read-only RPC |

## Token contract (testnet)

`chain/contracts/DMDTestToken.sol`: a fixed supply of 100,000,000 tokens named "DMD Test Token" (symbol `tDMD`) for **Base Sepolia only**. **Compiled and 8 tests passing on GitHub Actions (run 49237948648). Not audited, not deployed.** See `docs/TESTNET_GUIDE.md`.

## Order of work

1. Done: local educational ledger, wallet concept, explorer, Guardian, activity, network, Learn, Developer Hub.
2. Next (free): run the contract tests on GitHub Actions; fix whatever they find.
3. Then (free, optional): deploy `tDMD` to Base Sepolia with a throwaway test wallet an adult agrees to; link the explorer.
4. Later, only with adults, legal advice and an independent audit: anything touching real value. See `MAINNET_READINESS.md`.

## Costs marked clearly

Everything above is free except: a hosted AI model, push or email alerts at scale, an independent security audit, legal advice, and any mainnet gas. None of these have been introduced.
