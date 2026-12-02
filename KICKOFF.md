# Split Tally: kickoff brief

Kiroween 2026, category: **Resurrection**. Solo entry. Submit by **Dec 4, 2:00 PM PT** (Dec 5, 07:00 KST).

How to use: open this folder in Kiro and paste the prompts below one at a time. Kiro writes the specs and the code.

## The idea

For centuries the English Exchequer recorded debts on a hazel stick: notches showed the amount, then the stick was split lengthwise. The creditor kept the **stock**, the debtor kept the **foil**. Only the true halves fit. In 1834 the obsolete sticks were burned in the furnaces under the House of Lords, and the fire destroyed the Houses of Parliament. Split Tally brings the stick back from that fire.

## What the app does

1. **Cut**: enter a whole-number amount, a currency label, a short memo and two nicknames. A unique wooden stick is drawn and notched.
2. **Split**: the stick cracks lengthwise into stock and foil. Each half travels as a link (data after `#`) or QR code, and can be saved as an image.
3. **Match**: bring both halves together. They snap shut if the records agree and the signature is valid, and visibly misalign if not.
4. **Forge it yourself**: a demo button that alters one half so a visitor sees the rejection.

## Rules of the build

- Static web app, no backend, no accounts, no analytics. TypeScript. Free to host.
- Wood grain, split edge and notches are generated deterministically from a SHA-256 hash of the record.
- The record is signed with Web Crypto at cutting time; each half carries record, public key and signature.
- Notch sizes follow the 12th-century *Dialogue concerning the Exchequer*: 1000 = a palm's width, 100 = a thumb, 20 = a little finger, 1 = a barleycorn. Verify these against a source before showing them as historical fact.
- Honest limits, shown in the app: tampering is detected by comparing with the other half; it does not prove who made the stick; it is not a legal document.
- English UI. Works on a phone. No third-party trademarks, music or copyrighted images.
- Demo data only. No real names or debts.

## Out of scope

Payments, accounts, a database, notifications, blockchain.

## Prompt 1: steering

> Read KICKOFF.md. Create steering files in .kiro/steering for product, tech and structure. Keep each short. Do not write app code yet.

## Prompt 2: spec

> Using KICKOFF.md, create a spec in .kiro/specs/split-tally with requirements (EARS), design and tasks. Include correctness properties for property-based testing: (a) a record encodes and decodes without change; (b) the notches always sum to the amount; (c) any change to one half makes matching fail; (d) halves from different sticks never match; (e) the same record always draws the same stick. Stop for my review before implementing.

## Prompt 3: hook

> Add a Kiro hook that runs the tests whenever a source file is saved.

## Prompt 4: build

> Implement the tasks in order. After each task run the tests and tell me in plain words what I can now try in the browser.

## Before submitting

- [ ] Public GitHub repo, open-source license visible in About (MIT), `.kiro/` at the root and not gitignored
- [ ] Live URL, free to use until Jan 29, 2027
- [ ] YouTube video under 3 minutes, public: the 1834 fire, cut and split, forgery rejected
- [ ] English description and a write-up of how Kiro was used (steering, spec, hook, property tests)
- [ ] State that planning notes (this file) were drafted with another AI assistant and the app was built with Kiro
- [ ] Bonus: blog post mentioning Kiroween 2026; social post starting with #KiroweenHackathon26
