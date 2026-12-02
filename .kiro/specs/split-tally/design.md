# Design

## Data model

```ts
interface TallyRecord {
  amount:     number;       // positive integer, 1–9999
  currency:   string;       // 1–8 chars
  memo:       string;       // 1–80 chars
  creditor:   string;       // nickname
  debtor:     string;       // nickname
  createdAt:  string;       // ISO-8601
  stockHash:  string;       // Base64url — SHA-256 of the stock secret
  foilHash:   string;       // Base64url — SHA-256 of the foil secret
  publicKey:  JsonWebKey;   // ECDSA P-256 public key
  signature:  string;       // Base64url — over canonical JSON (see below)
}

interface TallyHalf {
  record: TallyRecord;
  role:   "stock" | "foil";
  secret: string;           // Base64url — the 32-byte plaintext secret for this role only
}
```

**Canonical JSON** is `JSON.stringify` of the record fields in this fixed insertion order:

```
amount, currency, memo, creditor, debtor, createdAt, stockHash, foilHash
```

`publicKey` and `signature` are excluded. No extra whitespace.

---

## Crypto

### Key generation and signing (at cut time)

1. `generateKeypair()` → ECDSA P-256, `sign` + `verify` usages.
2. Generate `stockSecretBytes` and `foilSecretBytes` via `crypto.getRandomValues(new Uint8Array(32))`.
3. Compute `stockHash = Base64url(SHA-256(stockSecretBytes))` and `foilHash = Base64url(SHA-256(foilSecretBytes))`.
4. Assemble the `TallyRecord` (without `publicKey`/`signature` yet).
5. `signature = Base64url(ECDSA-sign(UTF-8(canonicalJSON(record)), privateKey))`.
6. Embed `publicKey` (JWK export) and `signature` into the record.

### Verification (at match time, applied to each half independently)

```
verifyHalf(half: TallyHalf): Promise<boolean>
  bytes = UTF-8(canonicalJSON(half.record))
  return crypto.subtle.verify("ECDSA"/"P-256", import(half.record.publicKey), decode(half.record.signature), bytes)
```

### Hash seed for drawing

```
seed = SHA-256(UTF-8(canonicalJSON(record)))  // Uint8Array(32)
```

---

## Notch encoding

Denominations (Exchequer scale, 1000 ≥ amount ≥ 1; amount capped at 9999):

| Denomination | Mark           | Max count per stick |
|---|---|---|
| 1 000        | palm (wide)    | 9 |
| 100          | thumb          | 9 |
| 20           | little finger  | 4 |
| 1            | barleycorn     | 19 |

Notch sequence = greedy decomposition. Example: 1 234 → 1 palm, 2 thumbs, 1 little finger, 14 barleycorns.

The sequence is always recomputed from `amount`; it is not stored separately. Notches are part of the stick geometry description and appear on both halves identically.

---

## URL fragment encoding

```
https://example.com/#<Base64url(JSON(TallyHalf))>
```

`TallyHalf` is JSON-serialised (fields in insertion order: `record`, `role`, `secret`), UTF-8 encoded, then Base64url-encoded. No server ever sees the fragment. Decoding reverses the steps.

---

## Geometry description

`describeStick(record: TallyRecord): StickGeometry` is a pure function (no canvas, no randomness at call time) that derives all visual parameters from the PRNG seeded by `SHA-256(canonical JSON)`:

```ts
interface StickGeometry {
  seed:       Uint8Array;      // 32 bytes
  grainLines: GrainLine[];     // each: { y, amplitude, wavelength, opacity }
  notches:    Notch[];         // each: { x, width, depth, denomination }
  splitPath:  number[];        // y-offsets at each x pixel column, length = stickWidth
}
```

`describeStick` is the testable unit. `renderStick(canvas, geometry, role)` reads the geometry and paints it; it contains no logic and is not tested directly.

**PRNG**: xoshiro128\*\* seeded from the first 16 bytes of the SHA-256 hash (four 32-bit seeds). Each call to `nextFloat()` advances state deterministically.

**Grain lines**: 12–18 lines (count from seed byte 0 mod 7 + 12). Each line's y-position, amplitude (2–8 px), wavelength (40–120 px), and opacity (0.04–0.12) are drawn from successive PRNG calls.

**Notches**: positions are laid out left-to-right with fixed inter-notch spacing per denomination; widths are fixed by denomination (palm = 24 px, thumb = 14 px, little finger = 8 px, barleycorn = 3 px). Notch x-origin jitter (±2 px) is drawn from PRNG. Notches are drawn on the full stick and are visible on both halves after splitting.

**Split path**: 100 y-offsets (one per segment) drawn from PRNG; interpolated to the actual canvas width. The path runs through the vertical midpoint ± 10 px.

---

## Match algorithm

```
matchHalves(a: TallyHalf, b: TallyHalf): Promise<MatchResult>

  step 1: canonical JSON equality
    if canonicalJSON(a.record) !== canonicalJSON(b.record)
      → FAIL "Records differ"

  step 2: public key equality
    if JSON.stringify(a.record.publicKey) !== JSON.stringify(b.record.publicKey)
      → FAIL "Public keys differ"

  step 3: signature validity (both halves)
    if !verifyHalf(a) → FAIL "Signature invalid on first half"
    if !verifyHalf(b) → FAIL "Signature invalid on second half"

  step 4: role pairing
    if !({a.role, b.role} set-equals {"stock", "foil"})
      → FAIL "Must have one stock and one foil"

  step 5: secret–hash binding
    if SHA-256(decode(a.secret)) !== decode(a.record[a.role + "Hash"])
      → FAIL "Secret does not match hash for first half"
    if SHA-256(decode(b.secret)) !== decode(b.record[b.role + "Hash"])
      → FAIL "Secret does not match hash for second half"

  PASS
```

Steps 1–2 are synchronous. Steps 3 and 5 are async (Web Crypto). The first failure encountered is reported.

**Why step 5 prevents role-flip attacks**: the foil half carries `foilSecret` but the record stores `foilHash`. If an attacker copies the foil half and changes `role` to `"stock"`, step 4 passes (stock + stock is caught there), but even before that — if only one copy is modified — step 5 checks `SHA-256(foilSecret)` against `stockHash`, which will not match. The two hashes are independent random commitments, so neither secret satisfies the other's hash.

---

## UI screens

| Screen | Key elements |
|---|---|
| Cut (`/`) | Form: amount, currency, memo, creditor, debtor; Submit button |
| Split (after Cut) | Full stick preview animating into two halves; copy-link, QR, save-PNG per half |
| Match (`/#match`) | Two paste inputs; Verify button; result banner; Forge demo button; disclaimer |

Navigation is hash-based; no server routing needed. Opening a half-URL directly in the browser auto-navigates to the Match screen and pre-fills that half's input.

---

## Mobile layout

- Single-column, full-width at 375 px.
- Canvases scale to `min(viewport-width, 480px)` wide; height proportional (aspect ratio fixed by design).
- Buttons ≥ 44 px tall.
- QR codes ≥ 180 × 180 px.
- No camera/QR scanning in the app; the phone's default QR reader opens the link directly.

---

## Property-based test contracts

| ID | Property | Generator |
|---|---|---|
| P-A | `decodeHalf(encodeHalf(h))` deep-equals `h` | arbitrary `TallyHalf` |
| P-B | `sumNotches(calcNotches(n)) === n` | integer 1–9 999 |
| P-C | `matchHalves(mutate(half), other)` returns FAIL | valid pair + single-field mutation |
| P-D | `matchHalves(halfFromStick1, halfFromStick2)` returns FAIL | two independently cut records |
| P-E | `describeStick(r)` called twice returns deep-equal `StickGeometry` | arbitrary `TallyRecord` |
| P-F | `matchHalves(roleFlip(half), other)` returns FAIL | valid pair; role of one copy flipped |

**P-C mutations** include: change `amount`, flip one bit in `signature`, change `memo`, swap `publicKey` with one from a different keypair, change `stockHash`/`foilHash`.

**P-F**: take a valid `(stock, foil)` pair; create a copy of the foil half and set its `role` to `"stock"`; assert that `matchHalves(stockHalf, roleCopy)` fails at step 4 (duplicate role) or step 5 (secret–hash mismatch). Both paths are covered.

**P-E**: `describeStick` is a pure function returning a plain object — no canvas required. Vitest's node environment can run it without jsdom.
