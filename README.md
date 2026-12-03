# Split Tally

A debt record neither side can quietly change. No server, no account, just two phones.

**Live app:** https://thanokoohn.github.io/split-tally/
**Kiroween 2026 entry, category: Resurrection.**

For centuries the English Exchequer recorded debts on tally sticks: cut notches for the amount, split the stick lengthwise, and give each side one half. The creditor kept the *stock*, the debtor kept the *foil*, and only the true halves fitted. The system was abolished in 1826, and in 1834 burning the leftover sticks set the Houses of Parliament on fire. Split Tally brings the idea back as a browser app.

## Try it alone in one minute

Open the live app and press **Play the Halloween story**. One kind of debt is lent, cut, split, disputed, proven and repaid in three Halloweens:

| Halloween | The stick is | Characters (invented) |
|---|---|---|
| Past, a candlelit village | hazel wood | Agnes lends Walter 23 shillings |
| Today | glowing phone glass | Alice lends Bob 50 USD for a costume |
| Someday, on Mars (imagined) | ghost light | Nova lends Kai water for a pumpkin |

The story uses the app's real matching and signature code with throwaway in-memory keys.

## With two phones

1. **Cut**: type the deal, or tap **Speak the deal** (English or Korean, where the browser supports speech recognition). You always check the fields before cutting.
2. **Accept**: the debtor opens the offer by QR code or shared link and counter-signs.
3. **Complete**: the creditor reads the acceptance and the stick cracks into two halves.
4. **Match**: bring both halves together. Seven checks must pass.
5. **Settle**: the creditor signs a repayment proposal, the debtor countersigns, and only when both signatures verify is the stick stamped **SETTLED**.

**My sticks** lists the debts on this device as open or settled. The **Forge Lab** offers 14 ways to cheat and shows which check catches each one. After one online visit the app also opens without a network.

## How it works

- Web Crypto: ECDSA P-256 signatures and SHA-256. Private keys are generated on the device and kept in IndexedDB.
- The notches and wood grain are drawn from the signed record, so a changed record no longer lines up.
- Data travels in QR codes and URL fragments. The app has no backend and no database server.

## Honest limits

- Nicknames are not identities. The app does not prove who someone is.
- It records what two people agreed. It does not show that money moved, and it is not legal advice or a legal document.
- Losing a device or clearing browser data loses the key, and that stick can no longer be settled from it.
- Amounts are whole numbers from 1 to 9999.
- Voice input uses the browser's speech service, which may send audio to its vendor.
- Use demo data only.

## Built with Kiro

Everything under [`.kiro/`](.kiro) is part of the project:

- **Steering** (`.kiro/steering/`): product, structure and tech rules.
- **Specs** (`.kiro/specs/`): requirements, design and tasks for version 1 and version 2. Not every planned task shipped.
- **MCP** (`.kiro/settings/mcp.json`, `mcp/`): a small read-only server so an AI agent can check a tally stick (verify halves, inspect a link, make a demo pair). No private keys, no network.
- **Hooks** (`.kiro/hooks/`): run the tests on save, and an encoding guard added after broken characters slipped into UI text.
- **Kiro IDE and Kiro CLI**: features were implemented task by task, the later ones unattended from the command line with only file tools trusted.

Kiro did not get everything right on its own. A second AI assistant (Claude Code) helped write task instructions, reviewed the output, ran the tests and fixed some defects by hand; commit messages say where. Testing on a real iPhone and a Galaxy phone found camera and button bugs that automated tests had missed.

## Run

```
npm install
npm run dev
npm test
npm run build
```

Phone cameras need HTTPS or localhost. See `docs/phone-test.md`.

Known test noise: Vitest reports two unhandled "indexedDB is not defined" errors from the `cut-validation` and `storage-failure` tests although all test cases pass.

License: MIT
