# PART B — Share links
On every QR display (offer, acceptance, half, and the settlement QRs of part D) add "Share link" (navigator.share when available) and "Copy link" buttons with visible feedback ("Link copied" / error text). The half QR keeps a warning: "Anyone who gets this link gets this half". Share exactly the same URL that the QR contains. Test: the copied text equals the QR URL.

# PART C — Installable and offline
Add public/manifest.webmanifest, an SVG icon, and public/sw.js, registered only in production builds. The site is served from a sub-path (/split-tally/), vite base is './': use relative paths only. Network-first for index.html, cache-first for hashed assets, delete old caches on activate. Registration failure must never break the app. Test: the manifest parses and uses relative start_url and scope.

# PART D — Real two-phone repayment (REQ-V2-40..44)
- After a verified match, show "Settle the debt" only on a device that holds the creditor private key for that record.
- Creditor signs with signSettlement and shows a proposal QR/link (#s=). Debtor opens it, the app verifies the creditor signature and the record, shows "Settle <amount> <currency>?", signs, and shows a confirmation QR/link (#c=). Creditor opens it; only when BOTH signatures verify is the record marked SETTLED (stamp over the joined stick) and stored.
- One signature alone must never show SETTLED. A device without the right private key cannot sign.
- Put the new encoding in a new file src/settlement.ts. Do NOT change existing encodings or bump the database version (store the settlement on the existing stored objects).
- recordHash is the SHA-256 returned by computeV2DrawingSeed.
- Tests: full flow with two keypairs succeeds; changed amount fails; wrong key fails; proposal without debtor signature is not settled; proposal and confirmation QR payloads stay under 800 characters.

Verify (final): npx tsc --noEmit, npx vitest run, npm run build. All tests pass; exactly 2 known "indexedDB is not defined" unhandled errors, no new ones.
Report per part what works and what does not, then stop.
