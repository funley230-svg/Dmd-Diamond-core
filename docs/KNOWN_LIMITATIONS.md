# Known limitations

Read this before showing the project to anyone.

## What this project is not

- It is **not a blockchain network**. One program on one device writes every block. There are no peers, no consensus, no fees and no mining or staking.
- It is **not a cryptocurrency**. No coin has been issued. "DMD units" are demo numbers with no value and no market.
- It is **not a wallet for real funds**. No keys are generated, nothing is signed, nothing is sent anywhere.
- It does **not** accept deposits or withdrawals, trade, take payments or show prices.

## Ledger

- A SHA-256 hash chain detects edits to stored blocks, but there are **no digital signatures**, so it cannot show who authorised a transfer. Anyone using the app can move demo units between demo accounts.
- Someone with write access to the database file (or the browser's site data) who recomputes every hash can rebuild a self-consistent chain. Verification detects careless edits, not a determined rewrite.
- One transfer per block after genesis; no mempool, no ordering rules, no fees.
- Account IDs are labels, not addresses.
- Verification replays the whole chain every time. That is fine for hundreds of blocks and would be slow for millions. The browser mode is capped at 5,000 blocks.

## Audit log

- Editing or deleting a middle entry is detected. **Deleting the newest entries is not** unless a copy of the latest hash is kept elsewhere. A test documents this.
- In browser mode the log keeps the latest 1,000 entries.

## AI Guardian

- It is a list of readable pattern rules plus real local checks. It is **not artificial intelligence**.
- "No findings" means only that these rules did not match. It is not a safety guarantee, and findings can be false alarms.
- It does not check authorisation, network attacks, browser or operating-system flaws, phishing outside pasted text, or someone with access to the device. The app lists these in the interface too.

## Simulated nodes

- The three nodes replay copies of the same chain in one process. They demonstrate how a bad copy is rejected, not how a network behaves.

## Platform

- Browser mode needs `localStorage`. If it is blocked, the app still works but forgets everything when the page closes (and says so).
- Clearing site data erases the browser-mode ledger.
- Opening `index.html` from some Android file managers may not load the other files. Use the local server (Termux) or a browser that opens local files. See `ANDROID_GUIDE.md`.
- The service worker (offline cache) only runs on `http(s)`, not when opened as a file.
- Fonts are the system fonts, so the look varies slightly between devices.

## Testing gaps

- Browser testing used Chromium with phone, tablet and desktop screen sizes. It was **not** run on a physical Android phone, Safari or Firefox.
- Accessibility testing is a basic automated scan plus keyboard checks. It is not a screen-reader audit or a full WCAG review.
- There has been no independent security review or penetration test.

## If the project ever goes further

Anything involving a real coin, real money, public fundraising or trading is regulated. It needs adult oversight, legal advice, compliance and independent audits first. Never present this prototype as live, safe, profitable or guaranteed.
