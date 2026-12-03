# Split Tally v2 Spec — Revision Summary

## Security Defects Fixed

### 1. ✅ Creditor no longer generates debtor's key or foil secret
**Before**: Creditor generated both keypairs and both secrets at cut time, so creditor could forge debtor acceptance.

**After**: 
- Creditor generates only creditor keypair + stock secret.
- Debtor generates their own keypair + foil secret on their own device when accepting.
- Neither party can forge the other's signature because they don't hold the other's private key.

### 2. ✅ Private keys never in URLs or QR codes
**Before**: Private keys embedded in half URLs.

**After**:
- Private keys stored as **non-extractable** CryptoKeys in IndexedDB.
- URLs/QR codes contain only: record (offer + acceptance) + role + secret.
- Honest limit stated: losing device means losing ability to sign.

### 3. ✅ MCP server holds ONE party's key, imports app code
**Before**: MCP server held both parties' keys and duplicated crypto logic.

**After**:
- MCP server stores ONE party's key in `agent-key.json` (git-ignored, never printed).
- Imports app's TypeScript modules directly (Node 24 type stripping or tsx).
- Purpose: agent receipts (agent cannot unilaterally forge other party's signature).

### 4. ✅ PWA uses relative start_url and auto-generated precache
**Before**: Hardcoded asset filenames in service worker, absolute start_url.

**After**:
- Use `vite-plugin-pwa` with `start_url: './'` (relative).
- Auto-generated precache manifest handles Vite's hashed asset filenames.

### 5. ✅ Compact encoding to fit QR codes
**Before**: Two public keys + two signatures in JWK format → potentially too large for phone-scannable QR.

**After**:
- Raw binary encoding: ECDSA P-256 public keys as 65-byte uncompressed points, hashes as 32-byte raw values, varints for numbers.
- Deflate compression via CompressionStream.
- Target: ≤ 400 bytes uncompressed, ≤ 300 bytes compressed → fits QR version 10.
- Property test: `decode(encode(x)) === x`.

### 6. ✅ Corrected 1834 fire historical text
**Before**: "burned down the House of Commons"

**After**: "destroyed most of the Palace of Westminster, after the Exchequer tally sticks were burned in the Lords' stoves"

**Disclaimer added**: "(Historical details to be verified against primary sources.)"

---

## New Design: Two-Party Signing Handshake

### Protocol Flow

```
1. CUT (Phone A, creditor)
   ↓
   Generate creditor keypair (non-extractable, in IndexedDB)
   Generate stock secret (32 bytes)
   Build OFFER = { amount, currency, memo, creditor, debtor, createdAt, 
                   creditorPublicKey, stockHash, creditorSignature }
   Sign offer with creditor key
   Display fullscreen QR (compressed binary)

2. SCAN OFFER (Phone B, debtor)
   ↓
   Camera scans offer QR
   Verify creditor signature
   Display offer details + "Accept" button

3. ACCEPT (Phone B)
   ↓
   Generate debtor keypair (non-extractable, in IndexedDB)
   Generate foil secret (32 bytes)
   Build ACCEPTANCE = { offer (entire signed offer), 
                        debtorPublicKey, foilHash, acceptanceSignature }
   Sign acceptance (covers entire offer including creditor signature)
   Display fullscreen QR

4. SCAN ACCEPTANCE (Phone A)
   ↓
   Camera scans acceptance QR
   Verify acceptance signature
   Check embedded offer matches original
   CRACK ANIMATION + SOUND
   Store halves:
     - Phone A: { record, role: 'stock', secret: stockSecret } + creditor key in IndexedDB
     - Phone B: { record, role: 'foil', secret: foilSecret } + debtor key in IndexedDB

5. MATCH (either phone)
   ↓
   Load stock half + foil half (from IndexedDB or scan QRs)
   Verify: record hash equal, creditor sig valid, acceptance sig valid, 
           acceptance covers creditor sig, role pairing, secret-hash binding
   Display "Verified ✓" + snap animation + sound

6. SEAM MODE
   ↓
   Fullscreen, two canvases vertically aligned, seam glow
   Place phones edge-to-edge → unified stick

7. SETTLEMENT (QR handshake, same as acceptance)
   ↓
   Creditor signs settlement message → QR
   Debtor scans, countersigns → QR
   Creditor scans, verifies both signatures → "Settled ✓"
   Enable burn ceremony
```

### Why This Is Secure

1. **Acceptance signature covers entire offer** (including creditor signature):
   - If creditor modifies offer after debtor signs, acceptance signature breaks.
   - Canonical acceptance = `canonicalOffer || debtorPublicKey || foilHash`.

2. **Creditor cannot forge debtor acceptance**:
   - Creditor doesn't have debtor's private key (debtor generates it on their own device).
   - If creditor signs an "acceptance" with creditor's own key, the signature won't verify against debtor's public key.

3. **Neither party can forge the other's half**:
   - Stock secret known only to creditor, foil secret known only to debtor.
   - Secret-hash binding: `SHA-256(stockSecret) === stockHash` (committed in creditor signature), `SHA-256(foilSecret) === foilHash` (committed in acceptance signature).

4. **Swapping acceptance signature from stick A to stick B fails**:
   - Acceptance signature is bound to stick A's unique offer (which includes A's `stockHash` and `creditorSignature`).

---

## Match Algorithm (7 Steps)

```
matchHalves(a: TallyHalf, b: TallyHalf): Promise<MatchResult>

  step 1: record hash equality
    if SHA-256(canonicalRecord(a.record)) !== SHA-256(canonicalRecord(b.record))
      → FAIL "Records differ"

  step 2: creditor signature validity (both halves)
    if !verifyECDSA(a.record.offer.creditorPublicKey, a.record.offer.creditorSignature, canonicalOffer(a.record.offer))
      → FAIL "Creditor signature invalid"

  step 3: acceptance signature validity (both halves)
    canonicalAcceptance = canonicalOffer(a.record.offer) || a.record.debtorPublicKey || a.record.foilHash
    if !verifyECDSA(a.record.debtorPublicKey, a.record.acceptanceSignature, canonicalAcceptance)
      → FAIL "Acceptance signature invalid"

  step 4: (implicit) acceptance covers creditor signature
    // Already verified by step 3, because canonicalOffer includes creditorSignature

  step 5: role pairing
    if !({a.role, b.role} set-equals {"stock", "foil"})
      → FAIL "Must have one stock and one foil"

  step 6: stock secret–hash binding
    stockHalf = (a.role === 'stock') ? a : b
    if SHA-256(stockHalf.secret) !== stockHalf.record.offer.stockHash
      → FAIL "Stock secret does not match committed hash"

  step 7: foil secret–hash binding
    foilHalf = (a.role === 'foil') ? a : b
    if SHA-256(foilHalf.secret) !== foilHalf.record.foilHash
      → FAIL "Foil secret does not match committed hash"

  PASS
```

---

## Forge Lab New Attacks

1. **Creditor tries to forge debtor acceptance**: Sign an "acceptance" with creditor's own key → fails step 3 (signature won't verify against debtor's real public key).

2. **Half link with no private key**: Simulate honest limit (device lost, no private key in IndexedDB) → cannot sign settlement → show error "Private key required for signing — stored on original device only."

---

## MCP Server: Agent Receipts

**Purpose**: Let a Kiro agent hold ONE party's key and issue receipts that the agent's operator cannot unilaterally rewrite.

**Architecture**:
- Imports app code directly: `import { ... } from '../src/crypto-v2.ts'` (Node 24 type stripping or tsx).
- Stores ONE party's key in `agent-key.json` (git-ignored).
- Never prints private key to stdout.

**Tools**:
- `propose_offer`: Agent (as creditor) generates offer, returns encoded QR data.
- `accept_offer`: Agent (as debtor) scans offer, generates debtor key, signs acceptance.
- `verify_pair`: Match two halves, return verification result.
- `sign_settlement`: Agent signs settlement message (creditor or debtor role).

**Security property**: Agent operator cannot forge the other party's signature (the other party holds their own key on their device).

---

## Correctness Properties (New in v2)

- **P-A-v2**: `decode(encode(x))` deep-equals `x` for compact binary encoding.
- **P-G**: Offer without acceptance → match fails.
- **P-H**: Swap acceptance signature from stick A to stick B → match fails.
- **P-I**: Settlement with only one signature → not marked as settled.
- **P-J**: Two independently cut sticks never cross-match.
- **P-K**: Creditor forges acceptance with own key → signature invalid.
- **P-L**: Full stateful flow test (cut → accept → match → settle → burn).
- **P-M**: Half without private key → cannot sign settlement (honest limit).

---

## Task Ordering Changes

**Before**: Data model → crypto → cut → accept → match → camera → seam → Forge Lab → settlement → MCP.

**After**: Data model → encoding → crypto (non-extractable keys + IndexedDB) → **camera first** → cut (offer QR) → accept (scan + acceptance QR) → completion (scan + crack) → match → seam → Forge Lab (new attacks) → settlement (QR handshake) → MCP (imports app code).

**Rationale**: Camera scanning is critical for the two-phone handshake flow, so it's implemented early (Day 1, T4) before the cut/accept flows.

---

## Files Changed

### New Files
- `src/record-v2.ts` — `TallyOffer`, `TallyAcceptance`, `TallyRecord`, `TallyHalf`
- `src/encoding.ts` — Compact binary encoding + deflate compression
- `src/crypto-v2.ts` — Non-extractable keys in IndexedDB, offer/acceptance signing
- `src/scan.ts` — BarcodeDetector + jsQR fallback
- `src/qr-display.ts` — Fullscreen QR display
- `src/match-v2.ts` — 7-step match algorithm
- `src/settlement.ts` — Settlement handshake
- `src/audio.ts` — WebAudio synthesis (crack, snap, burn)
- `mcp-server/index.ts` — MCP server (Node 24, imports app code)
- `mcp-server/tools.ts` — MCP tools (propose_offer, accept_offer, verify_pair, sign_settlement)
- `mcp-server/agent-key.json` — Git-ignored, holds ONE party's key
- `docs/kiro-journal.md` — Journal entries for each milestone

### Modified Files
- `.kiro/steering/product.md` — Added v2 features
- `.kiro/steering/tech.md` — Added handshake protocol, non-extractable keys, compact encoding
- `.kiro/steering/structure.md` — Added new files
- `.kiro/hooks/review-crypto-changes.json` — New hook for crypto review
- `vite.config.ts` — Added `vite-plugin-pwa`

### Preserved from v1
- `src/theme.ts` — Dark candle-lit theme
- `src/draw.ts` — Hazel wood cylinder rendering with V-notches
- `src/fx.ts` — Blade sweep, seam glow, burn ceremony, red crack (forged animation)
- `src/notches.ts` — Exchequer scale notch encoding
- All 43 v1 tests

---

## Timeline

**Day 1** (8 hours): Handshake protocol, camera scanning, match, seam mode, Forge Lab → working end-to-end demo (T1–T11).

**Day 2** (8 hours): Settlement handshake, MCP server, WebAudio, PWA, presets, Sources panel, Kiro usage, property tests → production-ready (T12–T18).

**Total**: 16 hours, 65 tests passing.

