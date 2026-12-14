# Consolidation notes

What was found in the supplied ZIPs and what was kept. Original ZIPs are untouched in `legacy/original_zips/`.

| ZIP | Found | Used |
|---|---|---|
| `DMD_Educational_Starter` | Early ledger and 4 tests | Superseded by Milestone 2 |
| `DMD_Core_Milestone2` | Ledger core, 6 tests | **`dmd_core.py` kept as the ledger core** |
| `DMD_Core_Milestone3` | Adds SQLite storage, 8 tests | Storage rewritten (see below) |
| `DMD_Core_Milestone4` | Adds explorer, 12 tests | Original tests kept; explorer extended with search and paging |
| `DMD_Core_Milestone5` | Wallet service, 5 tests, not connected to storage | Idea kept; rebuilt on the persistent ledger; its `verify()` bug fixed |
| `DMD_Milestone6_Premium_UI` | One static page with hand-typed data | Colour and layout direction kept; rebuilt as a working app |
| `DMD_Milestone7_Brand_App_Prototype` | The same static page plus an icon and a manifest | Navy and silver direction and the diamond idea kept; icon and logo redrawn as original geometry |

Milestone 4 and 5 test counts (12 and 5) were reproduced when rerun. No code from any outside project or brand was used.

## Changes to the ledger core

`dmd_core.py` is used unchanged from Milestone 2/5, so its original tests still apply. New behaviour lives in new modules that replay chains instead of mutating them.
