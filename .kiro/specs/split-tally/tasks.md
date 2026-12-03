# Tasks

Each task is independently testable. Complete them in order; run `npm test` after every task.

---

## T1 — Project scaffold

- Init Vite + TypeScript project (`vite`, `typescript`, `vitest`, `fast-check`).
- Add `qrcode` (or equivalent zero-dependency QR library).
- Create `index.html` at the project root with a `<main id="app">` mount point.
- Configure Vitest to run in a `node` environment (no jsdom needed; drawing is tested via geometry, not canvas).
- Confirm `npm test` and `npm run dev` both succeed with an empty test suite.

---

## T2 — Record type and URL encoding (`record.ts`)

- Define `TallyRecord` and `TallyHalf` types (see design).
- Implement `canonicalJSON(record: TallyRecord): string` — fixed field order, excluding `publicKey` and `signature`, no extra whitespace.
- Implement `encodeHalf(half: TallyHalf): string` → Base64url string.
- Implement `decodeHalf(fragment: string): TallyHalf`.
- **Property test P-A**: `decodeHalf(encodeHalf(h))` deep-equals `h` for arbitrary `TallyHalf`.

---

## T3 — Notch calculation (`notches.ts`)

- Implement `calcNotches(amount: number): NotchSequence` — greedy Exchequer decomposition (1000, 100, 20, 1).
- Implement `sumNotches(seq: NotchSequence): number`.
- **Property test P-B**: `sumNotches(calcNotches(n)) === n` for all integers 1–9 999.

---

## T4 — Crypto (`crypto.ts`)

- Implement `generateKeypair()` → `{ publicKey: JsonWebKey, privateKey: CryptoKey }`.
- Implement `generateSecret()` → `Uint8Array(32)` via `crypto.getRandomValues`.
- Implement `sha256(bytes: Uint8Array): Promise<Uint8Array>`.
- Implement `signRecord(record: TallyRecord, privateKey: CryptoKey): Promise<string>` — Base64url signature over `canonicalJSON`.
- Implement `verifyHalf(half: TallyHalf): Promise<boolean>` — ECDSA verify on the half's embedded public key and signature.
- Implement `hashRecord(record: TallyRecord): Promise<Uint8Array>` — SHA-256 of `canonicalJSON` bytes; used as drawing seed.
- Unit tests:
  - A freshly signed record verifies as `true`.
  - Mutating `amount` or any other canonical field makes `verifyHalf` return `false`.
  - `SHA-256(generateSecret())` matches the hash committed into the record.

---

## T5 — Match logic (`match.ts`)

- Implement `matchHalves(a: TallyHalf, b: TallyHalf): Promise<MatchResult>` per the five-step algorithm in the design.
- `MatchResult`: `{ ok: boolean; failedStep?: 1 | 2 | 3 | 4 | 5; message: string }`.
- **Property test P-C**: each of the following mutations on one half causes a fail:
  - change `amount`
  - flip one bit in `signature`
  - change `memo`
  - swap `publicKey` with another keypair's key
  - change `stockHash` or `foilHash`
- **Property test P-D**: halves from two independently generated records never match.
- **Property test P-F**: copying the foil half and setting `role = "stock"` fails (step 4 or step 5 depending on which copy is used as the second input).

---

## T6 — Geometry description (`draw.ts`)

- Implement `seedPRNG(seed: Uint8Array)` → xoshiro128\*\* PRNG (seeded from first 16 bytes of the SHA-256 hash).
- Implement `describeStick(record: TallyRecord): Promise<StickGeometry>` — pure function returning grain lines, notches (identical for both roles), and split path.
- Implement `renderStick(canvas: HTMLCanvasElement, geometry: StickGeometry, role: "stock" | "foil" | "full"): void` — paints the geometry; contains no logic.
- **Property test P-E**: `describeStick(r)` called twice with the same record returns deep-equal `StickGeometry` objects (run in Node, no canvas needed).

---

## T7 — Cut screen (`main.ts` + `index.html`)

- Build the Cut form: amount, currency, memo, creditor nickname, debtor nickname.
- Inline validation (REQ-01, REQ-03); Submit button disabled until inputs are valid.
- On submit: generate keypair + secrets, sign, call `describeStick`, render full stick preview, animate split.
- After split: show stock and foil half-canvases; each has copy-link, QR code, and save-PNG button.
- Two-column layout on desktop, single-column stacked on mobile (≤ 480 px).

---

## T8 — Match screen

- Add a Match view (hash-based navigation: `/#match`).
- Two paste inputs for half-URLs. Auto-fill a slot if the page loads with a half-URL fragment.
- "Verify" button: runs `matchHalves`, renders both half-canvases, animates snap-together or misalign.
- Result banner: "Verified ✓" or "Tampered ✗ — [step message]".
- Disclaimer text visible on the Match screen (REQ-21).

---

## T9 — Forge demo button

- Add "Forge it yourself" button on the Match screen.
- Load a hardcoded demo `TallyHalf` pair (pre-generated at build time or hard-coded as a constant).
- Alter `amount` in one half's record, pre-fill both inputs, and auto-trigger the match.
- User sees the misalign animation and "Records differ" banner.

---

## T10 — Mobile layout and polish

- Responsive CSS: single-column at ≤ 480 px; buttons ≥ 44 px; QR codes ≥ 180 × 180 px; canvases scale to viewport width.
- Exchequer scale footnote with source attribution and "not independently verified" note (REQ-16).
- Honest-limits disclaimer on both Split and Match screens (REQ-21).
- MIT `LICENSE` file at repo root; About link in footer.
- Manual smoke-test at 375 px viewport width.

---

## T20 — Crack, snap and sound (`stick-fx.ts`)

- New `src/stick-fx.ts`: `animateSplit`, `animateJoin` (verified or rejected), `animateJoinFull` (single stick canvas), `animateStamp`, `playCrack`, `playSnap`, `playBuzz`, `playBell`, `isMuted` / `setMuted`, `createSoundToggle`, `cancelAllStickFx`. Sounds come from WebAudio; no audio files, no dependencies.
- Use: story "The Split" (split), story "The Truth" (join), story "Repaid" and the settlement screen (stamp), completion screen (split), Match screen (join verified or rejected, then stamp).
- Top bar: "Sound on / off" button on the title row (REQ-26).
- `prefers-reduced-motion` skips the animation (REQ-27). Effects cancel on route change or when their element leaves the page (REQ-28).
- Tests (`tests/stick-fx.test.ts`, fake AudioContext): sounds scheduled only when unmuted and after a gesture; silent without AudioContext; reduced motion ends at once in the final state; leaving the screen mid-animation throws nothing and leaves no timer; the mute choice persists.

---

## T21 — Read-only MCP server (`mcp/`)

- `mcp/server.ts` (run with `npx vite-node mcp/server.ts`): MCP over stdio, newline-delimited JSON-RPC 2.0. Stdout carries protocol messages only; logs go to stderr.
- `mcp/protocol.ts`: pure `handleMessage(msg)` (plus `handleLine` for raw lines). Handles `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`; unknown method gives -32601, bad JSON gives -32700.
- Tools, all read-only and reusing the app's decoding and 7-step match: `verify_halves { stock, foil }`, `inspect_link { link }`, `make_demo_pair { tamper? }`. No private keys, network or file writes. Memo and nicknames are returned only as JSON string values. Input over 4096 characters is a tool error.
- `.kiro/settings/mcp.json` registers the server (`npx vite-node mcp/server.ts`, no env, empty `autoApprove`). `mcp/README.md` explains use.
- Tests (`tests/mcp.test.ts`, through `handleMessage`): initialize, tools/list, demo pair verifies, tampered pair fails with a step number, inspect_link on an offer and a half, oversized and garbage input give tool errors, unknown method error.
