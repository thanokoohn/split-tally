# Product

Split Tally is a static web app that resurrects the medieval tally stick as a tamper-evident debt record.

## Core flow

1. **Cut** – user enters an amount (whole number), currency label, memo, and two nicknames. The app draws a unique notched wooden stick.
2. **Split** – the stick cracks into two halves (stock / foil). Each half is shared as a URL fragment (`#`-encoded) or QR code, and can be saved as an image.
3. **Match** – bring both halves together. They snap shut on agreement; they visibly misalign if tampered.
4. **Forge demo** – a one-click demo that alters one half so the visitor sees rejection in action.

## Honest limits (shown in-app)

- Tampering is detected by comparing halves and verifying the cryptographic signature.
- The app does not prove authorship and is not a legal document.
- Demo data only; no real names or debts.

## Out of scope

Payments, accounts, database, notifications, blockchain, analytics.
