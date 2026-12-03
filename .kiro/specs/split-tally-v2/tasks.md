# Split Tally v2 Tasks

Tasks ordered to deliver a working two-party handshake demo (intro → cut → offer QR → scan → accept → acceptance QR → scan → crack → match → seam → Forge Lab → settle → burn) early. Run `npm test` after tasks that add or modify logic; run `npm run build` after UI tasks to verify bundle size.

**Timeline**: 2 days (16 hours). Day 1 = T1–T9 (handshake + camera + match + Forge Lab). Day 2 = T10–T17 (settlement, MCP, polish, Kiro usage).

---

## Day 1: Two-party handshake + camera scanning + Forge Lab

### T1 — Data model v2: offer/acceptance handshake types (1 hour)

- Create `src/record-v2.ts` with new types: `TallyOffer`, `TallyAcceptance`, `TallyRecord`, `TallySettlement`, `TallyHalf` (see design).
- Implement canonical message builders with version byte + domain tag + length-prefixed fields:
  - `canonicalOffer(offer: TallyOffer): Uint8Array` — `[0x01] ["OFR\x00"] [length-prefixed fields: amount, currency, memo, creditor, debtor, createdAt, creditorPublicKey, stockHash]`
  - `canonicalAcceptance(offer: TallyOffer, debtorPublicKey: Uint8Array, foilHash: Uint8Array): Uint8Array` — `[0x01] ["ACC\x00"] [canonicalOffer] [creditorSignature] [debtorPublicKey] [foilHash]`
  - `canonicalSettlement(recordHash: Uint8Array, amount: number, timestamp: string): Uint8Array` — `[0x01] ["SET\x00"] [recordHash] [amount] [timestamp]`
- Helper functions: `writeField(buf: Uint8Array, offset: number, data: Uint8Array | string | number): number` — writes 2-byte length prefix + data.
- **Property test P-B-v2**: Two different field tuples (e.g., `{memo: "ab", creditor: "c"}` vs `{memo: "a", creditor: "bc"}`) produce different canonical bytes (length prefixes prevent ambiguity).
- **Property test P-C-v2**: A signature for domain "OFR\x00" never verifies when the message is re-prefixed with domain "ACC\x00" (domain tags prevent cross-type attacks).
- **Decision**: keep v1 files (`src/record.ts`, `src/crypto.ts`, `src/match.ts`) as-is for now; v2 logic in parallel files (`src/record-v2.ts`, `src/crypto-v2.ts`, `src/match-v2.ts`).
- Run `npm test` → 43 v1 tests + 2 new property tests = 45 passing.
- Run `npx tsc --noEmit` → no TypeScript errors.

---

### T2 — Compact binary encoding + compression (1.5 hours)

- Create `src/encoding.ts`:
  - `encodeOffer(offer: TallyOffer): Promise<string>` — serialize offer fields in order, optionally deflate (flag byte 0x01 if compressed, 0x00 if not), Base64url.
  - `decodeOffer(encoded: string): Promise<TallyOffer>` — Base64url decode, check flag byte, optionally inflate, parse binary.
  - `encodeAcceptance(offerHash: Uint8Array, debtorPublicKey: Uint8Array, foilHash: Uint8Array, acceptanceSignature: Uint8Array): Promise<string>` — fixed 194 bytes (1 flag + 32 + 65 + 32 + 64), no compression (random bytes don't compress).
  - `decodeAcceptance(encoded: string): Promise<{ offerHash, debtorPublicKey, foilHash, acceptanceSignature }>`.
  - `encodeHalf(half: TallyHalf): Promise<string>`.
  - `decodeHalf(encoded: string): Promise<TallyHalf>`.
- Compression strategy: `if (compressed.length + 1 < uncompressed.length) use compressed else use uncompressed`.
- Binary format helpers: `writeUint16`, `writeString` (UTF-8, 2-byte length prefix), `writeBytes` (2-byte length + raw bytes), `readUint16`, `readString`, `readBytes`.
- **Property test P-A-v2**: `decodeOffer(await encodeOffer(offer))` deep-equals `offer` for arbitrary offers. Test both compressed and uncompressed paths (use small offer that compresses, large random memo that doesn't).
- **Property test P-E-v2**: Every encoded QR payload (offer, acceptance) ≤ 400 bytes (after optional compression). Generate 100 random offers, encode, verify size.
- Unit test: Acceptance payload is exactly 194 bytes (1 flag + 32 + 65 + 32 + 64).
- Run `npm test` → 48 tests passing (43 v1 + 5 encoding tests).
- Run `npx tsc --noEmit` → no errors.
- Run `npm run build` → verify no errors.

---

### T3 — Crypto v2: non-extractable keys + IndexedDB (1.5 hours)

- Create `src/crypto-v2.ts`:
  - `generateKeypair(role: "creditor" | "debtor", recordId: string): Promise<CryptoKeyPair>` — ECDSA P-256, **non-extractable**, store private key in IndexedDB with key `${role}-key-${recordId}`.
  - `retrievePrivateKey(role: "creditor" | "debtor", recordId: string): Promise<CryptoKey | null>` — load from IndexedDB.
  - `exportRawPublicKey(key: CryptoKey): Promise<Uint8Array>` — 65 bytes (uncompressed P-256 point).
  - `importRawPublicKey(bytes: Uint8Array): Promise<CryptoKey>`.
  - `signOffer(offer: TallyOffer, privateKey: CryptoKey): Promise<Uint8Array>` — ECDSA signature over `canonicalOffer`.
  - `verifyOfferSignature(offer: TallyOffer): Promise<boolean>` — import public key from offer, verify signature.
  - `signAcceptance(acceptance: TallyAcceptance, privateKey: CryptoKey): Promise<Uint8Array>` — ECDSA signature over `canonicalAcceptance`.
  - `verifyAcceptanceSignature(acceptance: TallyAcceptance): Promise<boolean>`.
- IndexedDB helpers: `openDB()`, `storeKey(role, recordId, privateKey)`, `loadKey(role, recordId)`.
- Unit tests:
  - Generate keypair, store in IndexedDB, retrieve → returns same CryptoKey.
  - Sign offer, verify → true.
  - Mutate offer.amount after signing, verify → false.
  - Acceptance signature covers entire offer (including creditor signature).
- Run `npm test` → 50 tests passing (43 v1 + 7 crypto-v2 tests).

---

### T4 — Camera scanning: BarcodeDetector + jsQR (1.5 hours)

- Install `jsqr` package.
- Create `src/scan.ts`:
  - `startQRScan(onDetect: (data: string) => void, onError: (err: Error) => void): () => void` — returns cleanup function.
  - Try `BarcodeDetector` first; if not supported, dynamically import jsQR.
  - Request camera with `facingMode: 'environment'`.
  - Scan loop: detect QR → call `onDetect(data)` → stop stream.
- Unit test: mock `BarcodeDetector` and `getUserMedia` → verify scan loop logic (no real camera needed).
- Create `src/qr-display.ts`:
  - `displayFullscreenQR(data: string, label: string): void` — enter fullscreen, display QR at max size, dark background, label (e.g., "Offer" or "Acceptance").
  - Tap or Escape to exit fullscreen.
- Manual test: call `displayFullscreenQR("test-data", "Test")` → see fullscreen QR, tap to exit.
- Run `npm test` → 51 tests passing (1 new scan test).

---

### T5 — Cut flow: generate offer, display QR (1 hour)

- Update `src/main.ts` Cut form handler:
  - On submit: generate creditor keypair (`generateKeypair("creditor", recordId)`), store in IndexedDB.
  - Generate `stockSecret` (32 bytes), compute `stockHash`.
  - Build `TallyOffer` with `creditorPublicKey`, `stockHash`, `creditorSignature` (empty placeholder).
  - Sign offer: `offer.creditorSignature = await signOffer(offer, creditorPrivateKey)`.
  - Encode offer: `const offerEncoded = await encodeOffer(offer)`.
  - Display fullscreen QR: `displayFullscreenQR(offerEncoded, "Offer — debtor scans this")`.
- After QR is dismissed: show "Waiting for debtor to accept…" message + "Scan acceptance QR" button.
- Manual test: cut stick → see fullscreen offer QR → dismiss → see "Scan acceptance QR" button.
- Run `npm test` → all passing.

---

### T6 — Accept flow: scan offer, generate debtor key, sign acceptance, display QR (1.5 hours)

- Add "Accept" screen (hash nav: `/#accept`).
- On load: show "Scan offer QR" button.
- On "Scan offer QR" click: call `startQRScan(...)`.
- On QR detected:
  - Decode offer: `const offer = await decodeOffer(data)`.
  - Verify creditor signature: `if (!await verifyOfferSignature(offer)) { showError("Invalid offer"); return; }`.
  - Display offer preview: amount, currency, memo, creditor, debtor, date.
  - Show "Accept" button.
- On "Accept" click:
  - Generate debtor keypair (`generateKeypair("debtor", recordId)`), store in IndexedDB.
  - Generate `foilSecret` (32 bytes), compute `foilHash`.
  - Build `TallyAcceptance`: `{ offer, debtorPublicKey, foilHash, acceptanceSignature: empty }`.
  - Sign acceptance: `acceptance.acceptanceSignature = await signAcceptance(acceptance, debtorPrivateKey)`.
  - Encode acceptance: `const acceptanceEncoded = await encodeAcceptance(acceptance)`.
  - Display fullscreen QR: `displayFullscreenQR(acceptanceEncoded, "Acceptance — creditor scans this")`.
- Manual test: cut stick (Phone A) → scan offer QR (Phone B) → accept → see acceptance QR.
- Run `npm test` → all passing.

---

### T7 — Completion: scan acceptance, verify, animate crack, store halves (1 hour)

- Update Cut flow (after "Scan acceptance QR" button):
  - On QR detected:
    - Decode acceptance: `const acceptance = await decodeAcceptance(data)`.
    - Verify acceptance signature: `if (!await verifyAcceptanceSignature(acceptance)) { showError("Invalid acceptance"); return; }`.
    - Check embedded offer matches: `if (SHA-256(acceptance.offer) !== SHA-256(originalOffer)) { showError("Offer mismatch"); return; }`.
  - Build complete record:
    ```ts
    const record: TallyRecord = {
      offer: acceptance.offer,
      debtorPublicKey: acceptance.debtorPublicKey,
      foilHash: acceptance.foilHash,
      acceptanceSignature: acceptance.acceptanceSignature,
    };
    ```
  - Animate crack: blade sweep + crack sound (reuse v1 `src/fx.ts` blade animation, add `src/audio.ts` crack sound).
  - Store halves:
    - Creditor (Phone A): store stock half in IndexedDB: `{ record, role: 'stock', secret: stockSecret }`.
    - Debtor (Phone B): after acceptance QR dismissed, store foil half in IndexedDB: `{ record, role: 'foil', secret: foilSecret }`.
  - Show "✓ Stick complete" message + "Match" button (goes to Match screen with pre-loaded stock half).
- Manual test: cut → scan offer → accept → scan acceptance → see crack animation + hear sound → see "Stick complete".
- Run `npm test` → all passing.

---

### T8 — Match algorithm v2: 7-step verification (1.5 hours)

- Create `src/match-v2.ts`:
  - `matchHalves(a: TallyHalf, b: TallyHalf): Promise<MatchResult>` — 7 steps (see design):
    1. Record hash equality
    2. Creditor signature validity (both halves)
    3. Acceptance signature validity (both halves)
    4. (Implicit: acceptance covers creditor signature — already verified in step 3)
    5. Role pairing (stock + foil)
    6. Stock secret–hash binding
    7. Foil secret–hash binding
- Unit tests:
  - Valid pair (both signed, correct secrets) → PASS.
  - Missing acceptance signature → FAIL step 3.
  - Mutate `offer.amount` in one half → FAIL step 1 (hash mismatch).
  - Flip bit in `creditorSignature` → FAIL step 2.
  - Swap `acceptanceSignature` from another stick → FAIL step 3 (signature bound to unique offer).
  - Forge acceptance (creditor signs with own key pretending to be debtor) → FAIL step 3 (signature won't verify against debtor's real public key).
  - Change `stockHash` → FAIL step 6.
  - Change `foilHash` → FAIL step 7.
- **Property test P-G**: stick offer created but not accepted (no acceptance signature) → match FAIL step 3.
- **Property test P-H**: swap acceptance signature from stick A to stick B → FAIL step 3.
- **Property test P-J**: two independently cut sticks never match (hash mismatch).
- **Property test P-K**: creditor forges acceptance with own key → FAIL step 3.
- Run `npm test` → 59 tests passing (43 v1 + 16 v2).

---

### T9 — Match screen + seam mode (1 hour)

- Update Match screen (`src/main.ts`, hash nav `/#match`):
  - Two buttons: "Load stock half" and "Load foil half" → each opens camera to scan half QR (halves are encoded separately for verification).
  - Or: auto-load from IndexedDB if user just completed a cut/accept flow.
  - "Verify" button: call `matchHalves(stock, foil)`, render both canvases, animate snap-together (reuse v1 animation) or misalign (if match fails).
  - Result banner: "Verified ✓" or "Tampered ✗ — [step N] [reason]".
  - Play snap sound on success.
- Add "Seam mode" button (enabled after successful verification):
  - On click: enter fullscreen, hide UI chrome, render two canvases vertically aligned (stock top, foil bottom), add 2px seam glow (reuse v1 `src/fx.ts` seam glow).
  - Tap or Escape to exit.
- Manual test: complete handshake → match → see "Verified ✓" + snap animation + snap sound → enter seam mode → see unified stick → place two phones edge-to-edge.
- Run `npm test` → all passing.

---

### T10 — Forge Lab: attack buttons + new attacks (1.5 hours)

- Create `src/forge.ts`:
  - `loadDemoStick(): { stock: TallyHalf, foil: TallyHalf, creditorKey: CryptoKey, debtorKey: CryptoKey }` — pre-cut "Hackathon bounty" preset (amount 100), pre-generated keys + secrets stored as constants (not in IndexedDB).
  - `applyAttack(half: TallyHalf, attack: AttackType, extraData?: any): TallyHalf` — returns mutated copy.
  - Attack types:
    1. `changeAmount`: `half.record.offer.amount += 1`.
    2. `changeMemo`: `half.record.offer.memo += " (forged)"`.
    3. `flipCreditorSigBit`: flip bit 0 in `half.record.offer.creditorSignature`.
    4. `removeAcceptance`: `half.record.acceptanceSignature = new Uint8Array(0)`.
    5. `swapAcceptance`: load second demo stick, copy its `acceptanceSignature`.
    6. `changeStockHash`: flip byte 0 in `half.record.offer.stockHash`.
    7. `swapPublicKey`: replace `half.record.offer.creditorPublicKey` with different pre-generated key.
    8. **NEW**: `forgeAcceptanceCreditor`: creditor signs an "acceptance" with creditor's own key (simulate creditor trying to fake debtor signature).
    9. **NEW**: `noPrivateKey`: return a half with no entry in IndexedDB (simulate honest limit: device lost, cannot sign settlement).
    10. **NEW**: `changeCreditorSigAfterAcceptance`: mutate `offer.creditorSignature` byte after acceptance is signed → verify acceptance signature fails (proves acceptance covers creditor signature).
- Add Forge Lab screen (hash nav: `/#forge`):
  - Load demo stick, display both halves.
  - Grid of 10 attack buttons.
  - On attack click: apply mutation → auto-run `matchHalves` → animate red crack (reuse v1 "forged" animation) → show banner "Tampered ✗ — [step N] [reason]" + one-sentence explanation.
  - "Reset" button: reload original demo stick.
- Explanations (stored in `src/forge.ts` as a map):
  - `changeAmount`: "Record hash mismatch — amount is part of the signed offer."
  - `removeAcceptance`: "Acceptance signature missing — both parties must sign."
  - `swapAcceptance`: "Acceptance signature bound to offer — includes creditor's signature and unique hashes."
  - `forgeAcceptanceCreditor`: "Acceptance signature invalid — creditor cannot sign as debtor without debtor's private key."
  - `noPrivateKey`: "Cannot settle — private key required for signing, but it never leaves the device. (Honest limit: device lost.)"
  - `changeStockHash`: "Stock secret-hash binding broken — hash committed in creditor's signature."
  - `swapPublicKey`: "Creditor signature invalid — public key mismatch."
  - `changeCreditorSigAfterAcceptance`: "Acceptance signature invalid — acceptance covers the entire signed offer including creditor signature."
- Manual test: open Forge Lab → click each attack → verify red crack + correct explanation.
- Run `npm test` → all passing.

---

### T11 — Day 1 checkpoint: end-to-end demo (0.5 hours)

- Manual smoke test of full demo script:
  1. Intro hero (skip or watch).
  2. Cut stick (amount 50, USD, "Lunch split", Alice, Bob).
  3. Phone A displays offer QR fullscreen.
  4. Phone B: open Accept screen, scan offer QR, see details, tap "Accept".
  5. Phone B displays acceptance QR fullscreen.
  6. Phone A: scan acceptance QR, see crack animation + crack sound, see "Stick complete".
  7. Match screen: auto-loaded stock + foil halves, tap "Verify" → see "Verified ✓" + snap animation + snap sound.
  8. Enter seam mode → see unified stick (place two phones edge-to-edge if available).
  9. Exit seam mode, open Forge Lab.
  10. Click "Change amount" → see red crack + "Record hash mismatch".
  11. Reset, click "Creditor forges acceptance" → see red crack + "Acceptance signature invalid — creditor cannot sign as debtor".
  12. Reset, click "Change creditor sig after acceptance" → see red crack + "Acceptance signature invalid — acceptance covers creditor signature".
  13. Reset, click "No private key" → see message "Cannot settle — private key required".
- Fix any issues found.
- Run `npm test` && `npx tsc --noEmit` && `npm run build` → all tests passing, no TypeScript errors, bundle < 150 kB gzipped.
- Commit: "Day 1 complete: two-party handshake + camera scanning + Forge Lab working".

**End of Day 1** — working demo of core v2 handshake (offer → acceptance → completion), camera scanning (BarcodeDetector + jsQR fallback), Match algorithm, seam mode, Forge Lab with new attacks. Ready for Day 2 settlement + MCP + polish.

**IMPORTANT**: The camera scanning feature requires HTTPS to work on real phones. See next task (T11a) for HTTPS testing setup.

---

### T11a — Production build + HTTPS testing setup (0.5 hours)

**Goal**: Test the two-party handshake on two real phones over HTTPS.

#### Production build:
1. Run `npm run build` → generates `dist/` with optimized assets.

#### HTTPS testing options (choose one):

**Option A: ngrok (simplest for local testing)**
```bash
# Install ngrok (or use npx)
npx ngrok http 5173

# Serve dist/ locally
npx serve dist -p 5173

# ngrok gives you an HTTPS URL like: https://abc123.ngrok.io
# Open this URL on both phones
```

**Option B: Cloudflare Tunnel**
```bash
# Install cloudflared
# Run tunnel
cloudflared tunnel --url http://localhost:5173

# Serve dist/ locally
npx serve dist -p 5173

# Cloudflare gives you an HTTPS URL
```

**Option C: GitHub Pages (requires deployment)**
- Push to GitHub, enable GitHub Pages on `gh-pages` branch.
- Use GitHub Actions to deploy `dist/`.
- Access via `https://<username>.github.io/<repo>/`.

#### Exact testing steps:

1. **Build**: `npm run build`
2. **Serve locally**: `npx serve dist -p 5173`
3. **Create HTTPS tunnel**: `npx ngrok http 5173` (or use Cloudflare Tunnel)
4. **Copy HTTPS URL** (e.g., `https://abc123.ngrok.io`)
5. **Phone A** (creditor):
   - Open HTTPS URL in browser
   - Navigate to Cut screen
   - Fill: amount 10, USD, "Coffee", Alice, Bob
   - Tap "Cut"
   - See offer QR fullscreen
6. **Phone B** (debtor):
   - Open same HTTPS URL in browser
   - Navigate to Accept screen
   - Tap "Scan QR"
   - Grant camera permission
   - Point camera at Phone A's QR
   - See offer details, tap "Accept"
   - See acceptance QR fullscreen
7. **Phone A**:
   - Tap "Scan acceptance QR"
   - Point camera at Phone B's QR
   - See crack animation + sound
   - See "Stick complete"
8. **Match** (either phone):
   - Navigate to Match screen
   - See auto-loaded halves
   - Tap "Verify" → see "Verified ✓" + snap sound
9. **Seam mode**:
   - Tap "Seam mode"
   - Place phones edge-to-edge vertically → see unified stick

**Expected result**: Full handshake works on real phones over HTTPS with camera scanning.

**Manual test only** — no automated test for this task. Document the HTTPS URL and testing results in `docs/kiro-journal.md`.

---

## Day 2: Settlement handshake, MCP, polish, Kiro usage

### T12 — Settlement handshake: QR-based dual signatures (2 hours)

- Create `src/settlement.ts`:
  - `buildSettlementMessage(recordHash: Uint8Array, amount: number, timestamp: string): Uint8Array` — `recordHash || amount.toString() || timestamp` (UTF-8).
  - `signSettlement(message: Uint8Array, privateKey: CryptoKey): Promise<Uint8Array>` — ECDSA signature.
  - `verifySettlementSignature(message: Uint8Array, publicKey: Uint8Array, signature: Uint8Array): Promise<boolean>`.
- Update Match screen (after successful verification):
  - Show "Settle" button.
  - On creditor click "Settle":
    - Retrieve `creditorPrivateKey` from IndexedDB.
    - Build settlement message: `recordHash = SHA-256(canonicalRecord(record))`, `message = buildSettlementMessage(recordHash, amount, timestamp)`.
    - Sign with creditor key: `creditorSignature = await signSettlement(message, creditorPrivateKey)`.
    - Build `SettlementProposal`: `{ recordHash, amount, timestamp, creditorSignature }`.
    - Encode as QR: `const encoded = await encodeSettlementProposal(proposal)`.
    - Display fullscreen QR: `displayFullscreenQR(encoded, "Settlement — debtor scans to countersign")`.
  - On debtor scan settlement proposal QR:
    - Decode proposal, verify creditor signature.
    - Display "Settle for [amount] [currency]?" with "Accept settlement" button.
  - On debtor click "Accept settlement":
    - Retrieve `debtorPrivateKey` from IndexedDB.
    - Sign same message: `debtorSignature = await signSettlement(message, debtorPrivateKey)`.
    - Build `TallySettlement`: `{ timestamp, amount, recordHash, creditorSignature, debtorSignature }`.
    - Encode as QR: `const encoded = await encodeSettlement(settlement)`.
    - Display fullscreen QR: `displayFullscreenQR(encoded, "Settlement complete — creditor scans to confirm")`.
  - On creditor scan settlement confirmation QR:
    - Decode settlement, verify both signatures.
    - Update `record.settlement = settlement`.
    - Display "Settled ✓" banner.
    - Enable burn ceremony button.
- **Property test P-I**: settlement with only creditor signature (debtor signature missing) → not marked as settled.
- Manual test: match → creditor settles → debtor scans, countersigns → creditor scans → see "Settled ✓" → burn.
- Run `npm test` → 61 tests passing (2 new settlement tests).

---

### T13 — MCP server: imports app code, holds ONE party's key (3 hours)

- Create `mcp-server/` directory:
  - `package.json`: `{ "type": "module", "engines": { "node": ">=24" } }`.
  - `tsconfig.json`: enable Node 24 type stripping (`--experimental-strip-types`).
  - `.gitignore`: add `agent-key.json`.
  - `agent-key.json.example`: template for agent key storage.
- Create `mcp-server/index.ts`:
  - MCP server entry point (stdio transport).
  - Load agent key from `agent-key.json` (git-ignored).
  - Import app modules: `import { generateKeypair, signOffer, ... } from '../src/crypto-v2.ts'` (use Node 24's `--experimental-strip-types` or `tsx` to run directly).
- Create `mcp-server/tools.ts`:
  - **Tool: `propose_offer`**:
    - Input: `{ amount, currency, memo, creditor, debtor }`.
    - Agent generates creditor keypair (or loads from `agent-key.json` if already exists for this party).
    - Build offer, sign with creditor key.
    - Return: `{ offerEncoded: string, recordId: string }` (never print private key).
  - **Tool: `accept_offer`**:
    - Input: `{ offerEncoded: string }`.
    - Agent decodes offer, generates debtor keypair, signs acceptance.
    - Return: `{ acceptanceEncoded: string, recordId: string }`.
  - **Tool: `verify_pair`**:
    - Input: `{ stockHalfEncoded: string, foilHalfEncoded: string }`.
    - Decode both halves, call `matchHalves`.
    - Return: `{ ok: boolean, failedStep?: number, message: string }`.
  - **Tool: `sign_settlement`**:
    - Input: `{ recordId: string, amount: number, timestamp: string }`.
    - Load agent key from `agent-key.json`, sign settlement message.
    - Return: `{ settlementProposalEncoded: string }` (if agent is creditor) or `{ settlementEncoded: string }` (if agent is debtor, after scanning creditor's proposal).
- Create `mcp-server/README.md` with demo transcript (see design).
- Unit test: mock `agent-key.json`, call `propose_offer` → verify output includes valid encoded offer (decode it, verify signature).
- Manual test: `tsx mcp-server/index.ts` → call `propose_offer` via MCP stdio → verify JSON response.
- Run `npm test` → 63 tests passing (2 new MCP tests).

---

### T14 — WebAudio synthesis (0.5 hours)

- Create `src/audio.ts`:
  - `playCrack()`: sawtooth wave, 180 Hz, 0.15s decay (see design).
  - `playSnap()`: sine wave, 440 Hz, 0.1s decay.
  - `playBurn()`: white noise buffer, lowpass filter 800 Hz, 0.5s.
- Call `playCrack()` after creditor scans acceptance QR and stick cracks.
- Call `playSnap()` after snap-together animation in Match flow.
- Call `playBurn()` during burn ceremony.
- Manual test: complete handshake → hear crack; match → hear snap; burn → hear whoosh.
- No unit tests (audio synthesis hard to test; manual verification sufficient).
- Run `npm run build` → verify no external audio files in bundle.

---

### T15 — PWA: vite-plugin-pwa (1 hour)

- Install `vite-plugin-pwa`.
- Update `vite.config.ts`:
  - Add `VitePWA({ ... })` plugin with manifest (relative `start_url: './'`), auto-generated workbox precache.
  - Manifest fields: name, short_name, description, display: 'standalone', background_color: '#1a1410', theme_color: '#ff6b35', icons.
- Generate icons (`public/icon-192.png`, `public/icon-512.png`):
  - Use canvas: draw hazel wood texture (brown gradient) + white V-notch silhouette in center.
  - Export as PNG via Node script (`scripts/generate-icons.ts`).
- Manual test: `npm run build` → serve `dist/` → open in Chrome → see "Install app" prompt → install → verify offline works.
- Run `npm run build` → verify manifest + precache manifest in `dist/`.

---

### T16 — Presets + Sources panel (1 hour)

- Create `src/presets.ts` with four presets (see design): `coffee`, `dinner`, `loan`, `hackathon`.
- Update Cut screen: add "Load preset" dropdown above form → on select, auto-fill form fields.
- Create Sources panel (hash nav: `/#sources`):
  - Render content (see design): pitch (corrected historical text), disclaimer "(Historical details to be verified against primary sources.)", links, tech credits, About.
  - Link from footer: "About • Sources".
- Manual test: cut screen → select "Coffee debt" → verify form auto-fills with $5, USD, "Morning coffee", Alice, Bob.
- Run `npm test` → all passing.

---

### T16b — Halloween story mode, Part A (REQ-V2-52..60)

- [x] `src/screens/story.ts`: route `#story`, three eras as data, six scenes, era picker, Next/Back, "Then n/6" progress.
- [x] `renderStick(canvas, geometry, role, material = 'hazel' | 'glass' | 'ghost')` in `src/draw.ts`; geometry unchanged, default output unchanged.
- [x] Route `#story` in `src/main-v2.ts`; large button at the top of the Cut screen.
- [x] Dispute and Truth scenes call the real `matchHalves`. Repaid scene uses `signSettlement` / `verifySettlementSignature` on `computeV2DrawingSeed` hash for both parties; "Try to fake the repayment" re-verifies with amount + 1.
- [x] Keys in memory only (`skipStorage`); no IndexedDB writes.
- [x] `tests/story.test.ts`: per era honest match true and disputed match false; both settlement signatures verify and amount + 1 fails creditor verification; all four IndexedDB stores stay empty.
- [ ] Run `npx tsc --noEmit`, `npx vitest run`, `npm run build` (done by the maintainer; expect exactly 2 known "indexedDB is not defined" unhandled errors).
- Not started: Parts B, C, D (including the two-phone settlement handshake).

---

### T16c — Part E: Speak the deal (REQ-V2-70..77)

- [x] `src/voice-parse.ts`: pure `parseDeal(text, lang)` for English and Korean.
- [x] `src/voice.ts`: `mountVoiceInput` (button, language choice, privacy line, "Heard:" output, field highlight, lender warning, error handling, watchdog).
- [x] `src/screens/cut.ts`: `#voice-area` above the form, mounted on render.
- [x] `tests/voice-parse.test.ts`: every example sentence, the 50000 won range case, nonsense input.
- [x] `tests/voice-input.test.ts`: fake SpeechRecognition in jsdom (result fills fields and does not submit, error re-enables the button, API missing shows the unavailable line).
- [ ] Run `npx tsc --noEmit`, `npx vitest run`, `npm run build` (done by the maintainer).

---

### T17 — Kiro usage tasks (2 hours)

#### T17a — Update steering files

- Update `.kiro/steering/product.md`:
  - Add: "v2 adds two-party signing handshake (offer → acceptance), non-extractable private keys stored in IndexedDB (never in URLs), compact binary encoding + deflate compression, in-app camera QR scanning (BarcodeDetector + jsQR fallback), Forge Lab (interactive attack demos including creditor-forged-acceptance), MCP server for Kiro agents (agent receipts: agent holds ONE party's key, cannot unilaterally forge the other party's signature), settlement handshake (QR-based, dual signatures), seam mode (two-phone edge-to-edge display)."
- Update `.kiro/steering/tech.md`:
  - Add: "ECDSA P-256 non-extractable CryptoKeys in IndexedDB, offer/acceptance handshake protocol, compact binary encoding (raw bytes for keys/hashes/signatures, deflate compression), BarcodeDetector API + jsQR fallback, 7-step match algorithm (record hash equality, creditor sig, acceptance sig covering offer, role pairing, secret-hash binding), WebAudio synthesis, PWA (vite-plugin-pwa, relative start_url, auto-generated precache manifest), MCP server (Node 24 type stripping or tsx, imports app code directly)."
- Update `.kiro/steering/structure.md`:
  - Add: `src/record-v2.ts`, `src/crypto-v2.ts`, `src/encoding.ts`, `src/scan.ts`, `src/qr-display.ts`, `src/match-v2.ts`, `src/settlement.ts`, `src/audio.ts`, `mcp-server/index.ts`, `mcp-server/tools.ts`, `mcp-server/agent-key.json` (git-ignored).

#### T17b — Create review-crypto-changes hook

- Create `.kiro/hooks/review-crypto-changes.json`:
  ```json
  {
    "on": "file_save",
    "if": "path matches src/crypto-v2.ts OR src/match-v2.ts OR src/encoding.ts OR mcp-server/*.ts",
    "do": "Review this change for cryptographic correctness: signature binding (acceptance covers entire offer including creditor signature), non-extractable key handling (never export or transmit private keys), role-flip resistance, secret-hash binding. Flag any risk."
  }
  ```
- Test: modify `src/crypto-v2.ts` (add comment) → save → verify hook fires (check Kiro IDE output).

#### T17c — Create kiro-journal.md

- Create `docs/kiro-journal.md` with initial entry:
  ```markdown
  # Kiro Journal — Split Tally v2

  ## 2026-10-15 — Day 1 complete: two-party handshake working
  Implemented offer/acceptance handshake protocol. Private keys stored as non-extractable CryptoKeys in IndexedDB, never in URLs. Compact binary encoding + deflate compression fits in phone-scannable QR. In-app camera scanning (BarcodeDetector + jsQR fallback) works on mobile. Forge Lab live with 9 attack buttons including "creditor forges acceptance" (fails because creditor's signature won't verify against debtor's real public key). Seam mode tested with two phones edge-to-edge. Kiro handled all crypto tests (59 passing).

  ## 2026-10-16 — Settlement + MCP server done
  Settlement handshake (QR-based, dual signatures) implemented. MCP server imports app code directly (Node 24 type stripping), holds ONE party's key in git-ignored agent-key.json, exposes propose_offer, accept_offer, verify_pair, sign_settlement tools for Kiro agents (agent receipts: cannot unilaterally forge other party's signature). PWA installable with vite-plugin-pwa (auto-generated precache manifest). All 63 tests passing. Demo video ready.
  ```
- Commit: "Kiro usage tasks complete: steering updated, review hook added, journal started".

---

### T18 — Property tests P-M + P-L + final verification (1.5 hours)

#### T18a — Property test P-M (no-private-key honest limit)

- **P-M**: when a half is shared without a private key (record + secret only, no private key in IndexedDB), attempting to sign a settlement shall fail with an honest error.
- Implement in `tests/settlement.test.ts`:
  - Create a valid record + stock half (with secret).
  - Delete creditor private key from IndexedDB (simulate device lost).
  - Attempt to sign settlement → assert error: "Private key required for signing — stored on original device only."
- Run `npm test` → 64 tests passing.

#### T18b — Property test P-L (stateful flow)

- **P-L**: full stateful flow test: cut (creditor generates offer) → creditor displays offer QR → debtor scans, accepts (generates debtor key, signs acceptance) → debtor displays acceptance QR → creditor scans, verifies → both halves match → creditor initiates settlement → debtor countersigns → both signatures verified → burn ceremony completes.
- Implement in `tests/flow.test.ts`:
  - `cut()` → verify offer generated, creditor signature valid, creditor private key in IndexedDB.
  - `accept(offerEncoded)` → verify acceptance generated, debtor signature valid, debtor private key in IndexedDB.
  - `complete(acceptanceEncoded)` → verify record built, both keys stored, both halves available.
  - `match(stock, foil)` → verify PASS.
  - `settlementHandshake(creditor, debtor)` → verify both signatures added.
  - `burn(record)` → verify ceremony callable (no crash).
- Run `npm test` → 65 tests passing.

#### T18c — Final verification

- Run `npm test` → 65 tests passing (43 v1 + 22 v2).
- Run `npm run build` → bundle size < 180 kB gzipped (acceptable for all features, includes jsQR as optional chunk).
- Manual smoke test: full demo script (intro → cut → offer QR → scan → accept → acceptance QR → scan → crack → match → seam → Forge Lab → settle → burn → show Kiro usage in journal).
- Confirm all requirements REQ-V2-01 through REQ-V2-65 met (review checklist).
- Commit: "Split Tally v2 complete: all tests passing, demo ready".

**End of Day 2** — v2 fully implemented, all tests passing, demo video ready, Kiro journal documented.

---

### T18d — "My sticks" screen (REQ-V2-78..85)

- [x] `src/screens/sticks.ts`: route `#sticks`, cards per stick and role, totals per currency, empty state, no delete.
- [x] `src/screens/settle.ts`: `startSettlementProposal` and the shared `showProposalQR` helper (Match screen behaviour unchanged).
- [x] `src/main-v2.ts`: `#sticks` route and "My sticks" link; compact nav so five links fit one row at 390 px.
- [x] `tests/sticks.test.ts`: empty state, creditor and debtor sentences, newest first, duplicates, SETTLED from a verified settlement, OPEN for a tampered or half-signed one, totals, HTML not interpreted.
- [x] Follow-up (REQ-V2-86): "Check the halves" opens Match on that card's stick (`src/match-selection.ts`, `findLocalHalf`, `loadChosenStick` in `match.ts`). Tests with two sticks click the older card; a debtor card; the other half loaded too; nav afterwards loads the newest again.
- [ ] Run `npx tsc --noEmit`, `npx vitest run`, `npm run build` (done by the maintainer). Check the nav at 390 px by eye.

---

### T18e — About pictures and a Forge Lab that explains itself (NEXT.md "T19"; REQ-V2-87..91)

- [x] `public/art-kiroween.svg`, `public/art-halloween.svg`: original ASCII-only banners (viewBox 800x360, under 15 KB, no external references).
- [x] `src/main-v2.ts`: About shows the Kiroween banner first and the Halloween banner before the history text (`<img src="./...">`, width 100%, alt text). `renderAboutScreen` is exported for tests.
- [x] `public/sw.js`: both pictures are cached together with `index.html`.
- [x] `src/screens/forge.ts`: title and subtitle, three-line "How it works" (values from the demo stick), "Show an honest pair first" with a green pass message, one explanation line under every cheat button, CAUGHT / NOT CAUGHT panel with "What the forger tried" and "Which check caught it: step N of 7", counter "Cheats tried: X of 14 - caught: Y". `data-attack` attributes and attack logic unchanged.
- [x] `tests/forge-lab.test.ts`, `tests/about-art.test.ts`.
- [ ] Run `npx tsc --noEmit`, `npx vitest run`, `npm run build` (done by the maintainer). Look at both banners in a browser; they were drawn without a preview.

---

## Optional polish (if time remains)

### T19 — Accessibility audit (1 hour)

- Run axe DevTools on all screens (Cut, Accept, Match, Seam, Forge Lab, Sources).
- Fix issues: missing alt text, insufficient contrast, missing ARIA labels, keyboard navigation.
- Manual test: Tab through all interactive elements, verify screen reader announcements (macOS VoiceOver or NVDA).

### T20 — Performance optimization (0.5 hours)

- Lazy-load jsQR only when BarcodeDetector not supported: `const { default: jsQR } = await import('jsqr')`.
- Defer service worker registration until `window.addEventListener('load', ...)`.
- Run Lighthouse audit → verify Performance score > 90, PWA score 100, Accessibility score > 90.

### T21 — Demo video script refinement (0.5 hours)

- Write shot-by-shot demo video script in `docs/demo-script.md`:
  1. (0:00–0:15) Cold open: "October 1834. Parliament burns its debt records — wooden tally sticks. The fire destroys most of the Palace of Westminster." [Show v1 intro animation]
  2. (0:15–0:45) "We resurrect the tally stick. Serverless. Two-party. Cryptographic. No backend. No blockchain. Just two phones." [Cut stick on Phone A, show offer QR fullscreen]
  3. (0:45–1:15) "Phone B scans, generates its own key, countersigns." [Scan offer QR, tap Accept, show acceptance QR fullscreen]
  4. (1:15–1:30) "Phone A scans, verifies. The stick cracks." [Scan acceptance QR, crack animation + sound]
  5. (1:30–1:50) "Match verified. Place phones edge-to-edge." [Seam mode, two phones side-by-side showing unified stick]
  6. (1:50–2:20) "Try to forge it. Creditor tries to fake debtor's signature." [Forge Lab: click "Creditor forges acceptance" → red crack, "Signature invalid — creditor cannot sign as debtor without debtor's private key"]
  7. (2:20–2:35) "Settlement. Both sign. QR handshake." [Creditor settles → QR → debtor scans, countersigns → QR → creditor scans → "Settled ✓"]
  8. (2:35–2:50) "Burn ceremony." [Burn animation, embers fade]
  9. (2:50–3:00) "Built with Kiro in 2 days. Code + tests + crypto review. Private keys never leave the device. Honest limits declared." [Show `docs/kiro-journal.md` in IDE, 65 tests passing, honest-limits disclaimer]
- Review for pacing, cut if over 3 minutes.

---

## Summary

**Day 1** (8 hours): T1–T11 — data model v2, compact encoding, non-extractable keys in IndexedDB, camera scanning, two-party handshake (offer → acceptance → completion), match algorithm, seam mode, Forge Lab with new attacks. Working end-to-end demo.

**Day 2** (8 hours): T12–T18 — settlement handshake (QR-based, dual signatures), MCP server (imports app code, holds ONE party's key), WebAudio, PWA (vite-plugin-pwa, auto-generated precache), presets, Sources panel (corrected historical text), Kiro usage (steering, review hook, journal), property tests P-M + P-L, final verification.

**Optional polish** (if time): T19–T21 — accessibility, performance, demo video script.

**Task count**: 18 core tasks (+ 3 optional). Each task independently testable. All ordered to deliver demo script early (T11 checkpoint: working handshake + Forge Lab). Estimated total: 16 hours (fits 2 days).

