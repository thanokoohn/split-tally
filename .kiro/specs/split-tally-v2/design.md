# Split Tally v2 Design

---

## Data model (v2: two-party handshake)

```ts
// ── Offer: creditor's proposal ──
interface TallyOffer {
  amount:            number;       // 1–9999
  currency:          string;       // 1–8 chars
  memo:              string;       // 1–80 chars
  creditor:          string;       // nickname
  debtor:            string;       // nickname
  createdAt:         string;       // ISO-8601
  creditorPublicKey: Uint8Array;   // ECDSA P-256 raw key (65 bytes uncompressed)
  stockHash:         Uint8Array;   // SHA-256(stockSecret) — 32 bytes
  creditorSignature: Uint8Array;   // ECDSA signature over canonical offer — ~72 bytes
}

// ── Acceptance: debtor's countersignature ──
interface TallyAcceptance {
  offer:              TallyOffer;  // the entire signed offer
  debtorPublicKey:    Uint8Array;  // ECDSA P-256 raw key (65 bytes)
  foilHash:           Uint8Array;  // SHA-256(foilSecret) — 32 bytes
  acceptanceSignature: Uint8Array; // ECDSA signature over (canonicalOffer + debtorPubKey + foilHash)
}

// ── Complete record after acceptance ──
interface TallyRecord {
  offer:               TallyOffer;
  debtorPublicKey:     Uint8Array;
  foilHash:            Uint8Array;
  acceptanceSignature: Uint8Array;
  settlement?:         TallySettlement;
}

// ── Settlement: dual signatures ──
interface TallySettlement {
  timestamp:           string;     // ISO-8601
  amount:              number;     // agreed settlement amount
  recordHash:          Uint8Array; // SHA-256(canonical record) — 32 bytes
  creditorSignature:   Uint8Array; // signature over (recordHash + amount + timestamp)
  debtorSignature:     Uint8Array; // signature over same message
}

// ── Half: one side's view of the complete stick ──
interface TallyHalf {
  record: TallyRecord;
  role:   "stock" | "foil";
  secret: Uint8Array;              // 32-byte secret for this role ONLY
}
```

**Canonical byte format** (for signature verification):

All messages use a fixed format with version byte, domain tag, and length-prefixed fields:

```
[1 byte version] [4 byte domain tag] [fields...]

Field encoding:
- Uint8Array: [2 byte length] [data]
- string: [2 byte UTF-8 length] [UTF-8 bytes]
- number: [2 byte length] [UTF-8 string of decimal number]
```

**Offer canonical message**:
```
version = 0x01
domain = "OFR\x00" (0x4F465200)
fields = amount | currency | memo | creditor | debtor | createdAt | creditorPublicKey | stockHash
```

**Acceptance canonical message**:
```
version = 0x01
domain = "ACC\x00" (0x41434300)
fields = canonicalOffer | creditorSignature | debtorPublicKey | foilHash
```
(Note: acceptance covers the entire signed offer, including the creditor signature)

**Settlement canonical message**:
```
version = 0x01
domain = "SET\x00" (0x53455400)
fields = recordHash | amount | timestamp
```

**Why length-prefixed**: Prevents ambiguity. `memo="ab" + creditor="c"` has different length prefix than `memo="a" + creditor="bc"`.

**Why domain tags**: A signature for one message type (e.g., offer) will never verify as another type (e.g., acceptance), because the domain tag is part of the signed message.

**Honest limits**:
- Each party's private key is stored as a **non-extractable CryptoKey** in IndexedDB, never in a URL or QR code.
- **Nicknames are not verified identities**: the app does not verify that "Alice" is really Alice. Whoever scans the offer can accept it.
- **Timestamps are self-asserted**: each party sets their own device time; no trusted timestamp authority.
- **Losing the device means losing the ability to sign**: no key recovery mechanism. Cannot sign settlements or disputes after device loss.
- **Holding a half link means holding that half**: anyone with the link has access to that half's secret. Links should be shared securely (e.g., QR code scan in person, not posted publicly).
- No private key is ever transmitted; only public keys and signatures travel in QR codes.

---

## Crypto operations (v2: handshake protocol)

### Cut flow (creditor, Phone A)

1. **Generate creditor keypair** on Phone A's device:
   ```ts
   const creditorKeyPair = await crypto.subtle.generateKey(
     { name: 'ECDSA', namedCurve: 'P-256' },
     false,  // NON-EXTRACTABLE
     ['sign', 'verify']
   );
   ```
   Store `creditorKeyPair.privateKey` in IndexedDB (key: `creditor-key-${recordId}`).

2. **Generate stock secret** (32 bytes):
   ```ts
   const stockSecret = crypto.getRandomValues(new Uint8Array(32));
   const stockHash = await crypto.subtle.digest('SHA-256', stockSecret);
   ```

3. **Build offer**:
   ```ts
   const offer: TallyOffer = {
     amount, currency, memo, creditor, debtor,
     createdAt: new Date().toISOString(),
     creditorPublicKey: await exportRawPublicKey(creditorKeyPair.publicKey),
     stockHash: new Uint8Array(stockHash),
     creditorSignature: new Uint8Array(0),  // placeholder
   };
   ```

4. **Sign offer**:
   ```ts
   const canonical = canonicalOffer(offer);  // version + domain "OFRE" + length-prefixed fields
   const sigBuf = await crypto.subtle.sign(
     { name: 'ECDSA', hash: 'SHA-256' },
     creditorKeyPair.privateKey,
     canonical
   );
   offer.creditorSignature = new Uint8Array(sigBuf);  // 64 bytes (P1363 raw format)
   ```

5. **Persist offer**: Store `{ offer, stockSecret, expiresAt: Date.now() + 24*3600*1000 }` in IndexedDB under `pending-offer-${recordId}`. The creditor will accept exactly one acceptance for this offer.

6. **Encode offer as QR**: binary encoding (optional deflate if it helps), Base64url. Display fullscreen QR on Phone A.

### Accept flow (debtor, Phone B)

1. **Scan offer QR** with in-app camera (BarcodeDetector or jsQR).

2. **Decode and verify offer**:
   - Decompress, decode binary format → `TallyOffer`.
   - Verify `creditorSignature` over `canonicalOffer`.
   - Display offer details (amount, memo, creditor, debtor, date).

3. **User taps "Accept"**:
   - **Generate debtor keypair** on Phone B's device:
     ```ts
     const debtorKeyPair = await crypto.subtle.generateKey(
       { name: 'ECDSA', namedCurve: 'P-256' },
       false,  // NON-EXTRACTABLE
       ['sign', 'verify']
     );
     ```
     Store `debtorKeyPair.privateKey` in IndexedDB (key: `debtor-key-${recordId}`).

   - **Generate foil secret** (32 bytes):
     ```ts
     const foilSecret = crypto.getRandomValues(new Uint8Array(32));
     const foilHash = await crypto.subtle.digest('SHA-256', foilSecret);
     ```

   - **Build acceptance**:
     ```ts
     const offerHash = await crypto.subtle.digest('SHA-256', canonicalOffer(offer));
     const acceptance: TallyAcceptance = {
       offerHash: new Uint8Array(offerHash),
       debtorPublicKey: await exportRawPublicKey(debtorKeyPair.publicKey),
       foilHash: new Uint8Array(foilHash),
       acceptanceSignature: new Uint8Array(0),  // placeholder
     };
     ```

   - **Sign acceptance** (covers entire offer including creditor signature):
     ```ts
     // Acceptance message = domain "ACC\x00" + canonicalOffer + creditorSignature + debtorPublicKey + foilHash
     const canonical = canonicalAcceptance(offer, acceptance);
     const sigBuf = await crypto.subtle.sign(
       { name: 'ECDSA', hash: 'SHA-256' },
       debtorKeyPair.privateKey,
       canonical
     );
     acceptance.acceptanceSignature = new Uint8Array(sigBuf);  // 64 bytes
     ```

4. **Encode acceptance as QR**: 
   ```
   payload = offerHash (32) + debtorPublicKey (65) + foilHash (32) + acceptanceSignature (64)
   total = 194 bytes (fixed, no compression needed)
   ```
   Display fullscreen QR on Phone B.

### Completion (creditor scans acceptance, Phone A)

1. **Phone A scans acceptance QR** from Phone B.

2. **Verify acceptance**:
   - Decode acceptance: `{ offerHash, debtorPublicKey, foilHash, acceptanceSignature }`.
   - Load pending offer from IndexedDB by computing `SHA-256(canonicalOffer(pendingOffer))` and matching against `offerHash`.
   - Check offer not expired (24 hours) and not already accepted.
   - Verify acceptance signature over `(version + domain "ACC\x00" + canonicalOffer + creditorSignature + debtorPublicKey + foilHash)`.

3. **Build complete record**:
   ```ts
   const record: TallyRecord = {
     offer: pendingOffer.offer,
     debtorPublicKey: acceptance.debtorPublicKey,
     foilHash: acceptance.foilHash,
     acceptanceSignature: acceptance.acceptanceSignature,
   };
   ```

4. **Mark offer as accepted**: Update IndexedDB entry for `pending-offer-${recordId}` with `acceptedAt: Date.now()`. Reject any further acceptances for this offer.

5. **Animate crack**: stick splits on both phones, play crack sound.

6. **Store halves**:
   - Phone A (creditor): stores `{ record, role: 'stock', secret: stockSecret }` + `creditorPrivateKey` in IndexedDB. Delete pending offer.
   - Phone B (debtor): stores `{ record, role: 'foil', secret: foilSecret }` + `debtorPrivateKey` in IndexedDB.

**Result**: each party has their half (with their own secret), and can generate a sharable link/QR for verification. No private keys in links.

---

## Compact binary encoding and QR optimization

**Key sizes** (corrected):
- ECDSA P-256 public key: 65 bytes (uncompressed point: 0x04 || x || y)
- SHA-256 hash: 32 bytes
- ECDSA signature (P1363 raw format from Web Crypto): **64 bytes** (r || s, not DER)
- Strings: UTF-8 bytes, 2-byte length prefix
- Numbers: UTF-8 decimal string, 2-byte length prefix

**QR payload optimization**:

Since keys, hashes, and signatures are random and do not compress well, we minimize what travels in each QR:

1. **Offer QR** (Phone A → Phone B):
   ```
   [1 byte: flags (bit 0 = compressed)]
   [payload: TallyOffer]
   
   TallyOffer fields: amount, currency, memo, creditor, debtor, createdAt, 
                      creditorPublicKey (65 bytes), stockHash (32 bytes), 
                      creditorSignature (64 bytes)
   ```
   Typical size: ~250-350 bytes (strings vary). Deflate only if it saves >10 bytes.

2. **Acceptance QR** (Phone B → Phone A):
   ```
   [1 byte: flags]
   [payload: offerHash (32), debtorPublicKey (65), foilHash (32), acceptanceSignature (64)]
   ```
   Fixed size: **194 bytes** (1 + 32 + 65 + 32 + 64). Creditor already has the offer, so we send only the hash + debtor's additions. Deflate unlikely to help (random bytes).

3. **Settlement proposal QR** (Phone A → Phone B):
   ```
   [1 byte: flags]
   [payload: recordHash (32), amount, timestamp, creditorSignature (64)]
   ```
   Size: ~110-130 bytes.

4. **Settlement confirmation QR** (Phone B → Phone A):
   ```
   [1 byte: flags]
   [payload: recordHash (32), amount, timestamp, creditorSignature (64), debtorSignature (64)]
   ```
   Size: ~170-190 bytes.

**Compression strategy**:
```ts
async function encode(payload: Uint8Array): Promise<string> {
  const compressed = await deflate(payload);
  if (compressed.length + 1 < payload.length) {
    // Compression helped
    return base64urlEncode(concat([0x01], compressed));  // flag bit 0 = compressed
  } else {
    // No compression
    return base64urlEncode(concat([0x00], payload));
  }
}
```

**Property test**: `decode(encode(x)) === x` for arbitrary offers, acceptances, halves (both compressed and uncompressed paths).

**QR code size requirement**: Every QR payload shall be ≤ 400 bytes (after optional compression), fitting in a QR code version 10 (57×57 modules, ~430 byte capacity with error correction level L).

---

## Match algorithm (v2)

```
matchHalves(a: TallyHalf, b: TallyHalf): Promise<MatchResult>

  step 1: record hash equality
    hashA = SHA-256(canonicalRecord(a.record))
    hashB = SHA-256(canonicalRecord(b.record))
    if hashA !== hashB → FAIL "Records differ"

  step 2: creditor signature validity (both halves)
    canonicalOffer = canonicalOffer(a.record.offer)
    if !verifyECDSA(a.record.offer.creditorPublicKey, a.record.offer.creditorSignature, canonicalOffer)
      → FAIL "Creditor signature invalid on first half"
    // (same for b)

  step 3: acceptance signature validity (both halves)
    canonicalAcceptance = canonicalOffer || a.record.debtorPublicKey || a.record.foilHash
    if !verifyECDSA(a.record.debtorPublicKey, a.record.acceptanceSignature, canonicalAcceptance)
      → FAIL "Acceptance signature invalid on first half"
    // (same for b)

  step 4: acceptance covers creditor signature
    // The acceptance signature is over canonicalOffer, which INCLUDES creditorSignature.
    // If creditorSignature is altered after acceptance, step 3 will fail.
    // No separate check needed; already verified by step 3.

  step 5: role pairing
    if !({a.role, b.role} set-equals {"stock", "foil"})
      → FAIL "Must have one stock and one foil"

  step 6: secret–hash binding (stock)
    stockHalf = (a.role === 'stock') ? a : b
    if SHA-256(stockHalf.secret) !== stockHalf.record.offer.stockHash
      → FAIL "Stock secret does not match committed hash"

  step 7: secret–hash binding (foil)
    foilHalf = (a.role === 'foil') ? a : b
    if SHA-256(foilHalf.secret) !== foilHalf.record.foilHash
      → FAIL "Foil secret does not match committed hash"

  PASS
```

**Why acceptance signature prevents forgery**:
- The acceptance signature covers `canonicalOffer || debtorPublicKey || foilHash`.
- `canonicalOffer` includes the **creditorSignature** bytes.
- An attacker who modifies the offer after the debtor signs will break the acceptance signature (step 3 fails).
- An attacker who tries to forge an acceptance signature without the debtor's private key (e.g., the creditor trying to fake debtor acceptance with a self-made key) will fail step 3: the forged signature won't verify against the real `debtorPublicKey` that the creditor doesn't control.
- Swapping an acceptance signature from stick A to stick B fails because the acceptance is bound to stick A's unique `canonicalOffer` (which includes A's `stockHash` and `creditorSignature`).

**Secret-hash role binding**:
- Stock secret is committed in the offer (signed by creditor).
- Foil secret is committed in the acceptance (signed by debtor).
- Neither party can forge the other's half because they don't know the other's secret.
- Steps 6 and 7 ensure each half's secret matches its committed hash.

---

## Settlement handshake

Settlement uses the same QR-based handshake as acceptance:

1. **Creditor initiates**: after match succeeds, tap "Settle" on Phone A.
   - Retrieve `creditorPrivateKey` from IndexedDB.
   - Build settlement message:
     ```ts
     const recordHash = SHA-256(canonicalRecord(record));
     const message = recordHash || amount.toString() || timestamp;
     ```
   - Sign with creditor key → `creditorSignature`.
   - Build `SettlementProposal`:
     ```ts
     { recordHash, amount, timestamp, creditorSignature }
     ```
   - Encode as QR, display fullscreen.

2. **Debtor countersigns**: Phone B scans settlement QR from Phone A.
   - Verify `creditorSignature` over settlement message.
   - Display settlement details: "Settle for [amount] [currency]?"
   - User taps "Accept settlement".
   - Retrieve `debtorPrivateKey` from IndexedDB.
   - Sign same message with debtor key → `debtorSignature`.
   - Build `TallySettlement`:
     ```ts
     { timestamp, amount, recordHash, creditorSignature, debtorSignature }
     ```
   - Encode as QR, display fullscreen.

3. **Creditor confirms**: Phone A scans settlement confirmation QR from Phone B.
   - Verify both signatures.
   - Update `record.settlement`.
   - Display "Settled ✓" banner.
   - Enable burn ceremony button.

**Result**: both parties have cryptographic proof that both signed the settlement. No unilateral settlement.

---

## Camera scanning (in-app QR detection)

### BarcodeDetector API (Chrome, Edge, Safari 17+)

```ts
if ('BarcodeDetector' in window) {
  const detector = new BarcodeDetector({ formats: ['qr_code'] });
  const video = document.createElement('video');
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
  video.srcObject = stream;
  video.play();
  
  const scanLoop = async () => {
    const barcodes = await detector.detect(video);
    if (barcodes.length > 0) {
      const data = barcodes[0].rawValue;
      if (isValidEncodedData(data)) {
        onDetect(data);
        stream.getTracks().forEach(t => t.stop());
        return;
      }
    }
    requestAnimationFrame(scanLoop);
  };
  scanLoop();
}
```

### Fallback: jsQR (pure JS, works everywhere)

```ts
import jsQR from 'jsqr';

const canvas = document.createElement('canvas');
const ctx = canvas.getContext('2d')!;
const video = document.createElement('video');
// ... (same getUserMedia setup)

const scanLoop = () => {
  if (video.readyState === video.HAVE_ENOUGH_DATA) {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    ctx.drawImage(video, 0, 0);
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(imageData.data, canvas.width, canvas.height);
    if (code) {
      onDetect(code.data);
      stream.getTracks().forEach(t => t.stop());
      return;
    }
  }
  requestAnimationFrame(scanLoop);
};
scanLoop();
```

**Capability detection**: try `BarcodeDetector` first; if not supported, dynamically import jsQR to keep main bundle small.

**Fullscreen QR display**: when showing offer/acceptance/settlement QR, enter fullscreen mode, display QR at maximum size (canvas fills viewport width, QR centered), dark background. User can exit with tap or Escape key.

---

## Story mode (T16, Part A)

- Route `#story`, file `src/screens/story.ts`. One engine, three eras as data (`STORY_ERAS`): past (hazel, Agnes/Walter, 23 shilling), today (glass, Alice/Bob, 50 USD), someday (ghost, Nova/Kai, 40 H2O).
- Six scenes per era: Loan, Cut, Split, Dispute, Truth, Repaid. Scene state is module-level (`currentEra`, `currentScene`) and the stick is built lazily in memory by `generateStoryStick`.
- Keys come from `generateKeypair(role, id, true)` (skipStorage). Story mode never touches IndexedDB.
- Dispute: `buildDisputedPair` clones the foil, sets `offer.amount` to the disputed claim, and the real `matchHalves` reports the step and reason (step 1, offer hash mismatch).
- Truth: real `matchHalves` on the honest pair, then the notch legend from `geometry.notches`.
- Repaid: `settleStory` signs with `signSettlement` over `recordHash = computeV2DrawingSeed(record)`, amount and timestamp for both parties, then verifies both with `verifySettlementSignature`. The SETTLED stamp shows only if both are true. "Try to fake the repayment" re-verifies with amount + 1 (`verifyStorySettlement`) and prints the real result.
- Materials: `renderStick(canvas, geometry, role, material = 'hazel')`. Geometry is shared. Only the palette differs. Glass and ghost add a shadow glow on notches and split edge; ghost adds scan lines. Hazel takes the same code path as before.
- Mood: full-width stage background per era (inline gradients), CSS classes injected once for ghost flicker, fade, green hue shift and bonfire glow. All animations are disabled under `prefers-reduced-motion: reduce`. No image files.
- Not changed: `canonicalOffer`, `canonicalAcceptance`, `canonicalSettlement`, encoding, `matchHalves`, scanning, stick geometry. The Cut screen only gets the story button.
- The two-phone settlement handshake is Part D, not Part A.

---

## Seam mode UI

```
┌─────────────────────────┐
│   [Phone A - top half]  │
│                         │
│   Stock half canvas     │
│   (480×120 px)          │
│                         │
├─────────────────────────┤  ← seam glow (2px linear gradient)
│                         │
│   Foil half canvas      │
│   (480×120 px)          │
│                         │
│   [Phone B - bottom]    │
└─────────────────────────┘
```

- Fullscreen API: `document.documentElement.requestFullscreen()`.
- Hide all UI chrome (header, buttons, text).
- Render two canvases in vertical alignment; add a 2px seam glow (reuse v1 seam glow shader from `src/fx.ts`).
- Background: dark (`#1a1410` from v1 theme).
- Tap to exit fullscreen; Escape key also exits.

**Two-phone setup**: Phone A (creditor) enters seam mode showing stock half at bottom of screen; Phone B (debtor) enters seam mode showing foil half at top of screen. Users place phones edge-to-edge vertically → seamless stick.

---

## Forge Lab UI flow

1. User opens "Forge Lab" from main menu.
2. Load demo stick (preset "Hackathon bounty ($100)") with both halves pre-accepted (pre-generated keys + secrets stored in app constants).
3. Display attack buttons in a grid:
   - Change amount
   - Change memo
   - Flip creditor signature bit
   - Remove acceptance signature
   - Swap acceptance signature (from another pre-generated stick)
   - Change stockHash
   - Swap creditor public key (use a different pre-generated key)
   - **NEW**: Creditor tries to forge debtor acceptance (use creditor's own key to sign an "acceptance", fails because signature won't verify against debtor's public key)
   - **NEW**: Half link with no private key (simulate a half that has only the record + secret, no private key → cannot sign settlement → show honest limit)
4. User clicks an attack → apply mutation to foil half → auto-run match → show result:
   - Red crack animation (reuse v1 "forged" animation from `src/fx.ts`).
   - Banner: "Tampered ✗ — [step N] [reason]"
   - One-sentence explanation below.
5. "Reset" button: reload original demo stick.

**Attack explanations** (stored in `src/forge.ts` as a map):
- `changeAmount`: "Record hash mismatch — the amount is part of the signed offer."
- `removeAcceptance`: "Acceptance signature missing — both parties must sign."
- `swapAcceptance`: "Acceptance signature bound to offer — includes creditor's signature and unique hashes."
- `forgeAcceptanceCreditor`: "Acceptance signature invalid — creditor cannot sign as debtor without debtor's private key."
- `noPrivateKey`: "Cannot settle — private key required for signing, but it never leaves the device."
- `changeStockHash`: "Stock secret-hash binding broken — hash committed in creditor's signature."
- `swapPublicKey`: "Creditor signature invalid — public key mismatch."

---

## MCP server architecture (agent receipts)

**Purpose**: Let a Kiro agent hold ONE party's key and issue receipts (cut stick, accept, settle) that the agent's operator cannot unilaterally rewrite because the other party must countersign.

```
split-tally/
  mcp-server/
    index.ts           # MCP server entry point (Node.js, stdio transport)
    tools.ts           # Tool definitions (propose_offer, accept_offer, verify_pair, sign_settlement)
    package.json       # { "type": "module", "engines": { "node": ">=24" } }
    tsconfig.json      # Node 24 type stripping (--experimental-strip-types)
    README.md          # Setup + demo transcript
  agent-key.json       # Git-ignored, lives OUTSIDE .kiro, holds ONE party's EXPORTABLE key
  .gitignore           # Ignore agent-key.json
```

**Crypto logic**: MCP server **imports** `src/crypto-v2.ts`, `src/record-v2.ts` etc. directly (no duplication). Use Node 24's `--experimental-strip-types` or `tsx` to run TypeScript directly.

**Key storage**: `agent-key.json` (git-ignored, **outside** `.kiro/`):
```json
{
  "role": "creditor",
  "recordId": "abc123",
  "privateKeyJWK": { ... }
}
```

**Honest limit**: The agent key is **exportable** (unlike user keys in IndexedDB which are non-extractable). The agent operator can sign as the agent. This is stated clearly in the MCP server README.

**Tools**:

### `propose_offer`
```json
{
  "name": "propose_offer",
  "description": "Agent (as creditor) creates a tally offer and signs it. Returns offer QR data.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "amount": { "type": "number" },
      "currency": { "type": "string" },
      "memo": { "type": "string" },
      "creditor": { "type": "string" },
      "debtor": { "type": "string" }
    }
  }
}
```
**Output**: `{ offerEncoded: string, recordId: string }` — returns encoded offer (for QR display), does NOT print private key.

### `accept_offer`
```json
{
  "name": "accept_offer",
  "description": "Agent (as debtor) accepts an offer by scanning QR, generates debtor key, signs acceptance.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "offerEncoded": { "type": "string" }
    }
  }
}
```
**Output**: `{ acceptanceEncoded: string, recordId: string }`.

### `verify_pair`
```json
{
  "name": "verify_pair",
  "description": "Match two half-URLs and return verification result.",
  "inputSchema": {
    "type": "object",
    "properties": {
      "stockHalfEncoded": { "type": "string" },
      "foilHalfEncoded": { "type": "string" }
    }
  }
}
```
**Output**: `{ ok: boolean, failedStep?: number, message: string }`.

### `sign_settlement`
```json
{
  "name": "sign_settlement",
  "description": "Agent signs a settlement message (creditor or debtor role).",
  "inputSchema": {
    "type": "object",
    "properties": {
      "recordId": { "type": "string" },
      "amount": { "type": "number" },
      "timestamp": { "type": "string" }
    }
  }
}
```
**Output**: `{ settlementProposalEncoded: string }` (if agent is creditor) or `{ settlementEncoded: string }` (if agent is debtor, after scanning creditor's proposal).

**Demo transcript** (README.md):
```
User: "Create a tally for $50 owed by Alice to Agent."
Kiro (as creditor): [calls propose_offer(50, "USD", "Dinner split", "Agent", "Alice")]
                    "Offer created. Show this QR to Alice: [data]"

Alice: [scans QR on her phone, taps Accept, her phone generates debtor key + foil secret, signs acceptance, shows QR]

Kiro: [user pastes Alice's acceptance QR data]
      [calls accept_offer(...) — wait, Kiro is creditor, not debtor]
      [correct: Kiro calls verify_pair with Alice's encoded acceptance]
      "✓ Alice accepted. Stick is complete."

User: "Settle for $50."
Kiro (as creditor): [calls sign_settlement("abc123", 50, "2026-10-20T10:00:00Z")]
                    "Settlement proposal signed. Show this QR to Alice: [data]"

Alice: [scans settlement QR, signs, shows confirmation QR]

Kiro: [user pastes Alice's settlement confirmation]
      [verifies both signatures]
      "✓ Settled. Both parties signed."
```

**Security property**: The agent operator (who has access to `agent-key.json`) cannot unilaterally forge Alice's acceptance or settlement signature, because Alice holds her own private key on her device. The agent can only sign as the creditor (or debtor, depending on configuration).

---

## PWA setup (vite-plugin-pwa)

## PWA setup (vite-plugin-pwa)

Install `vite-plugin-pwa`:
```bash
npm install -D vite-plugin-pwa
```

**vite.config.ts**:
```ts
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Split Tally',
        short_name: 'Split Tally',
        description: 'Serverless two-party cryptographic promise app',
        start_url: './',  // relative, not absolute
        display: 'standalone',
        background_color: '#1a1410',
        theme_color: '#ff6b35',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,json}'],
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.destination === 'document',
            handler: 'NetworkFirst',
          },
        ],
      },
    }),
  ],
});
```

**Icons**: generate from canvas (hazel wood texture + V-notch silhouette) in a Node script (`scripts/generate-icons.ts`).

The plugin auto-generates a service worker precache manifest at build time, so hashed asset filenames are handled correctly.

---

## WebAudio synthesis

No external audio files; all sounds synthesized with WebAudio.

### Crack sound (cut)

```ts
const ctx = new AudioContext();
const osc = ctx.createOscillator();
const gain = ctx.createGain();
osc.connect(gain).connect(ctx.destination);
osc.frequency.value = 180;
osc.type = 'sawtooth';
gain.gain.setValueAtTime(0.3, ctx.currentTime);
gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.15);
osc.start();
osc.stop(ctx.currentTime + 0.15);
```

### Snap sound (match)

```ts
const osc = ctx.createOscillator();
const gain = ctx.createGain();
osc.connect(gain).connect(ctx.destination);
osc.frequency.value = 440;
osc.type = 'sine';
gain.gain.setValueAtTime(0.5, ctx.currentTime);
gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.1);
osc.start();
osc.stop(ctx.currentTime + 0.1);
```

### Burn sound (whoosh)

```ts
const bufferSize = ctx.sampleRate * 0.5;
const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
const data = buffer.getChannelData(0);
for (let i = 0; i < bufferSize; i++) {
  data[i] = (Math.random() * 2 - 1) * Math.exp(-i / bufferSize * 5);
}
const source = ctx.createBufferSource();
source.buffer = buffer;
const filter = ctx.createBiquadFilter();
filter.type = 'lowpass';
filter.frequency.value = 800;
source.connect(filter).connect(ctx.destination);
source.start();
```

---

## Presets

```ts
// src/presets.ts
export const presets = {
  coffee: {
    amount: 5,
    currency: 'USD',
    memo: 'Morning coffee',
    creditor: 'Alice',
    debtor: 'Bob',
  },
  dinner: {
    amount: 40,
    currency: 'EUR',
    memo: 'Italian dinner split',
    creditor: 'Charlie',
    debtor: 'Dana',
  },
  loan: {
    amount: 200,
    currency: 'GBP',
    memo: 'Short-term loan',
    creditor: 'Eve',
    debtor: 'Frank',
  },
  hackathon: {
    amount: 100,
    currency: 'USD',
    memo: 'Hackathon bounty',
    creditor: 'Kiro',
    debtor: 'Hacker',
  },
};
```

---

## Sources panel content

```
# Sources

In 1834, the British Parliament burned its medieval debt records — wooden tally sticks stored 
in the House of Lords. The fire destroyed most of the Palace of Westminster. We resurrect the 
tally stick as serverless two-party trust: a promise two phones can prove and nobody can forge.

(Historical details to be verified against primary sources.)

## References

- [Tally stick (Wikipedia)](https://en.wikipedia.org/wiki/Tally_stick)
- [Burning of Parliament, 1834 (Wikipedia)](https://en.wikipedia.org/wiki/Burning_of_Parliament)
- [_Dialogue concerning the Exchequer_](https://en.wikipedia.org/wiki/Dialogue_concerning_the_Exchequer) 
  (12th century source for notch scale; not independently verified)

## Technology

- BarcodeDetector API (Chrome, Edge, Safari 17+)
- jsQR (fallback for other browsers)
- Web Crypto API (ECDSA P-256, SHA-256, non-extractable keys in IndexedDB)
- Canvas 2D (hazel wood rendering, V-notches, seam glow)
- WebAudio (crack, snap, burn sounds)
- Vite + TypeScript + Vitest + fast-check + vite-plugin-pwa

## About

Split Tally v2 — built for **Kiroween 2026**, Resurrection category.  
[View source on GitHub](https://github.com/...)

© 2026 — MIT License
```

---

## Part E: Speak the deal (voice input)

- `src/voice-parse.ts`: pure `parseDeal(text, lang)`. English: find "<number> <currency>" (digits or number words up to 9999, plus larger values only so they can be rejected), then read the words before it as "<subject> <lent|loaned|owes|owe|borrowed> [<object>]" and the words after it as "[to|from <name>] [for <memo>]". Korean: find "<number><currency>" with 천/백/십/만 units, then read "<name>에게/한테/께" as the other party, 빌려줬 (lent) or 빌렸 (borrowed) as the verb, and the leftover words as the memo (trailing 으로/로 removed). Speaker words (I, me, 나, 내가, ...) map to "leave unchanged".
- `src/voice.ts`: `mountVoiceInput(container)` builds the button, language select, privacy line, and output area with `textContent` only. It reads the Cut form inputs by id (`f-amount`, `f-currency`, `f-memo`, `f-creditor`, `f-debtor`), sets only recognised ones, and adds the `voice-filled` class and an outline. The highlight is removed when the user edits that field. It never clicks `#btn-cut`.
- State machine: idle -> listening -> idle. Every path ends in idle: result, error, end, a `start()` exception, a 20 s watchdog while listening, and a 4 s watchdog after the user taps stop.
- `src/screens/cut.ts` adds `<div id="voice-area">` above the form container and mounts the block there.
- Tests: `tests/voice-parse.test.ts` (node) and `tests/voice-input.test.ts` (jsdom, fake SpeechRecognition).

---

## Part F: My sticks (REQ-V2-78..85)

- `src/screens/sticks.ts`: `renderSticksScreen(root)`, plus pure helpers `loadStickEntries()`, `computeTotals(entries)`, `describeEntry(entry)`.
- Data: `listLocalRecords('creditor')` and `listLocalRecords('debtor')` from `src/settlement-store.ts`. No new store, no database version change. Entries are deduplicated by role + record hash and sorted by `offer.createdAt`, newest first.
- Status: `loadVerifiedSettlement(record)` per entry. A throw counts as OPEN. The stored `settlement` field is never read directly by this screen.
- Drawing: `describeStickWithSeed(amount, computeV2DrawingSeed(record))` rendered with `renderStick(..., 'full')` on a 480x120 canvas shown at most 240 px wide.
- Settle: `startSettlementProposal(record, recordId)` in `src/screens/settle.ts` checks the saved creditor key, signs the proposal and shows its QR through the same `showProposalQR` helper that the Match screen uses. It returns a message instead of throwing.
- Totals: a `Map` keyed by currency text (so a currency named `__proto__` is harmless), one line per currency.
- Routing: `main-v2.ts` maps `#sticks` to the screen and adds the link. Nav links use `gap: 0.25rem`, `padding: 0.35rem 0.45rem`, `font-size: 0.8rem`, `flex-wrap: nowrap`.
- Tests: `tests/sticks.test.ts` (jsdom, fake-indexeddb, real signatures).
- Check the halves (REQ-V2-86): the card calls `selectStickForMatch({ role, recordHash })` from `src/match-selection.ts`, then sets `#match`. `renderMatchScreen` reads it once with `takeMatchSelection()`. When present it clears the loaded halves and calls `loadChosenStick`, which uses the new `findLocalHalf(role, recordHash)` in `src/settlement-store.ts` for this role and for the other role, and skips the newest-stick auto-load. A `showingChosenStick` flag makes the next plain `#match` visit (nav) clear the halves first, so it loads the newest stick as before. A `#h=` link keeps what is loaded.

---

## Task ordering strategy (for 2-day timeline)

**Goal**: working end-to-end demo (intro → cut → offer QR → scan → accept → acceptance QR → scan → crack → match → seam → Forge Lab → settle → burn) by end of Day 1.

**Day 1 priorities**:
1. Data model v2 + compact binary encoding.
2. Crypto (non-extractable keys in IndexedDB, offer/acceptance handshake).
3. Camera scanning (BarcodeDetector + jsQR).
4. Cut flow → offer QR → scan → accept flow → acceptance QR → scan → completion.
5. Match algorithm v2 (7 steps).
6. Seam mode.
7. Forge Lab (attacks including creditor-forged-acceptance).

**Day 2 priorities**:
1. Settlement handshake (QR-based, same as acceptance).
2. MCP server (imports app code, holds ONE party's key).
3. WebAudio sounds.
4. PWA (vite-plugin-pwa).
5. Presets.
6. Sources panel.
7. Kiro usage tasks (steering update, review hook, journal).
8. Property tests (P-G through P-L, plus compact encoding roundtrip).

**Cut from bottom if time runs out**: Sources panel, presets, PWA installability (but keep service worker for offline).

---

## Relationship to v1

**Preserved from v1**:
- Dark candle-lit theme (`src/theme.ts`).
- Hazel wood cylinder rendering with V-notches (`src/draw.ts`).
- Blade sweep, seam glow, burn ceremony (`src/fx.ts`).
- Intro hero with 1834 Parliament fire animation.
- Notch encoding (Exchequer scale, `src/notches.ts`).
- Property tests P-A through P-F (all adapted to v2 data model).

**New in v2**:
- Two-party signing handshake (offer → acceptance).
- Non-extractable private keys stored in IndexedDB, never in URLs.
- Compact binary encoding + deflate compression.
- In-app camera scanning (BarcodeDetector + jsQR), fullscreen QR display.
- Seam mode (fullscreen two-phone view).
- Forge Lab (attack buttons, including creditor-forged-acceptance and no-private-key scenarios).
- MCP server (imports app code, holds ONE party's key, agent receipts).
- Settlement handshake (QR-based, dual signatures).
- WebAudio synthesis.
- PWA (vite-plugin-pwa, relative start_url).
- Presets (`src/presets.ts`).
- Sources panel (corrected historical text).

**Migration strategy**: v2 is a parallel implementation; v1 code remains in `src/` but is extended/replaced file-by-file. The v1 spec in `.kiro/specs/split-tally/` is never modified; v2 spec lives in `.kiro/specs/split-tally-v2/`.

