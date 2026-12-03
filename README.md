# Split Tally

A serverless two-party debt record, revived from the English Exchequer tally stick (split lengthwise: the creditor keeps the **stock**, the debtor keeps the **foil**; only the true halves fit; the old sticks were burned in 1834).

Kiroween 2026 entry, category **Resurrection**.

- No server, no account, no blockchain. Two phones, QR codes and Web Crypto (ECDSA P-256, SHA-256).
- The creditor signs an offer; the debtor scans it and counter-signs an acceptance; the stick "cracks" into two halves that only match each other.
- A 7-step match check detects any tampering. The **Forge Lab** lets you try to cheat and shows which step catches you.
- Honest limits: nicknames are not identities, a lost device means a lost key, and this is not a legal document.

## Run

```
npm install
npm run dev
npm test
npm run build
```

Phone cameras need HTTPS or localhost. See `docs/phone-test.md`.

## Built with Kiro

Steering files, specs and hooks live in `.kiro/`.

License: MIT
