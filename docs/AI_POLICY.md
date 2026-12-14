# How AI is used in this project, and where it must stop

## Allowed (assistive)

Architecture drafts, code and test writing, code review, documentation, explaining errors, translation drafts, and finding bugs. A person reads and runs the result.

## Never allowed

- AI authorising or sending any transaction, moving project funds, or signing anything.
- AI holding, seeing or storing private keys, recovery phrases, passwords or API tokens. Keys are supplied by the owner through environment variables on their own device, never saved in the repository.
- AI making irreversible changes on a blockchain, including deploying a contract, without a person reviewing and running the step.
- AI claiming a result it did not run. "Written, not run" must be said plainly.

## In the product

"AI Guardian" and similar names describe readable rules and local checks, not a language model. Findings are suggestions with explanations. Guardian never blocks, freezes or moves funds, and "no findings" is never presented as proof of safety.

## Free-tool rule

No paid API, subscription or hosting is introduced silently. Anything needing money is marked in `ROADMAP.md`.
