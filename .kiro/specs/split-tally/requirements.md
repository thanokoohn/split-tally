# Requirements

Requirements use EARS (Easy Approach to Requirements Syntax).

---

## Cut

**REQ-01** While the user is on the Cut screen, the system shall accept a whole-number amount (1–9 999), a currency label (1–8 characters), a memo (1–80 characters), and two nicknames (1–30 characters each).

**REQ-02** When the user submits the Cut form with valid inputs, the system shall:
  - generate an ECDSA P-256 keypair;
  - generate two independent random 32-byte secrets (`stockSecret`, `foilSecret`);
  - compute `stockHash = SHA-256(stockSecret)` and `foilHash = SHA-256(foilSecret)`;
  - produce a `TallyRecord` that includes: amount, currency, memo, creditor nickname, debtor nickname, ISO-8601 creation timestamp, public key (JWK), `stockHash` (Base64url), `foilHash` (Base64url), and a signature (Base64url) over the canonical JSON of all those fields.

**REQ-03** When the user submits the Cut form with invalid inputs, the system shall display inline validation messages and not generate a record.

**REQ-04** When a `TallyRecord` is created, the system shall compute a SHA-256 hash of its canonical JSON and use that hash as the seed for all deterministic drawing.

---

## Split

**REQ-05** When a record has been cut, the system shall render the full stick on a canvas and then animate it splitting into a stock half and a foil half.

**REQ-06** When the stick is split, the system shall encode each half as a URL fragment (`#`) and display it as both a copyable link and a QR code.

**REQ-07** When the user activates "Save image", the system shall export the visible half canvas as a PNG download.

**REQ-08** Each half URL shall carry: the full `TallyRecord` (including both hashes, public key and signature), the role field (`"stock"` or `"foil"`), and the plaintext secret for that role only (`stockSecret` in the stock half, `foilSecret` in the foil half). The other role's plaintext secret shall not be present.

**REQ-09** Notches represent the amount and are cut across the full stick before splitting, so the system shall draw identical notches on both the stock half and the foil half.

---

## Match

**REQ-10** When the user opens the Match screen, the system shall accept two half-URLs by paste or by auto-loading from the current URL fragment.

**REQ-11** When two halves are present, the system shall evaluate all five match conditions in order:
  1. The canonical JSON of both records is byte-for-byte identical.
  2. The public keys embedded in both halves are identical.
  3. The signature is cryptographically valid over the canonical JSON using the embedded public key (verified independently on each half).
  4. The two role fields are exactly `"stock"` and `"foil"` (one of each; two copies of the same role shall not match).
  5. Each half's plaintext secret hashes to the hash stored for its role in the record: `SHA-256(half.secret) === record[half.role + "Hash"]`.

**REQ-12** When all five match conditions pass, the system shall animate the halves snapping together and display a "Verified" banner.

**REQ-13** When any match condition fails, the system shall animate the halves misaligning, display a "Tampered" banner, and indicate which condition failed.

---

## Forge demo

**REQ-14** When the user activates the "Forge it yourself" demo button (available on the Match screen), the system shall load a pre-cut demo stick, alter the amount in one half's record, and run the match — causing a visible rejection with the message "Records differ".

---

## Drawing

**REQ-15** The system shall derive a pure geometry description of the stick (grain lines, notch positions and widths, split-edge path) deterministically from the SHA-256 hash of the record's canonical JSON. The canvas renders this description; no random decisions are made at render time.

**REQ-16** Notch widths shall follow the *Dialogue concerning the Exchequer* (12th century) scale: 1000 = palm's width, 100 = thumb-width, 20 = little-finger-width, 1 = barleycorn. The app shall display a footnote crediting this source and noting it has not been independently verified.

**REQ-17** The stock half shall show the upper portion of the split stick; the foil half shall show the lower portion. Both halves shall show identical notches. The split edge profile shall be complementary on both halves for a matching pair.

---

## Non-functional

**REQ-18** The app shall be a fully static site (no backend, no accounts, no analytics) deployable to any static host.

**REQ-19** The app shall be usable on a 375 px wide mobile viewport with touch controls.

**REQ-20** All cryptographic operations shall use the browser's native Web Crypto API; no third-party crypto library shall be used.

**REQ-21** The UI shall display a plain-language disclaimer: tampering is detected by comparing halves; this is not proof of authorship and not a legal document.

---

## Effects and sound (T20)

**REQ-22** When a stick is split (story "The Split", and when a stick is completed), the system shall shake the joined stick, run a bright crack along the split line, then move the halves apart with a few splinters, in about 900 ms.

**REQ-23** When two halves are verified as a match (story "The Truth", Match screen), the system shall slide the halves together and flash, in about 700 ms. When a pair is rejected, the system shall bump the halves, recoil them and flash red in the same time.

**REQ-24** When the SETTLED stamp appears, the system shall scale it from large to 1 and ring a bell.

**REQ-25** The system shall synthesize every sound with WebAudio (crack, snap, buzz, bell); no audio files and no new dependencies. Sound shall play only after a user gesture and only while unmuted. If AudioContext is missing or blocked, the system shall stay silent and raise no error.

**REQ-26** The top bar shall show a "Sound on" / "Sound off" button on the title row, so the navigation does not wrap at 390 px. The choice shall be stored in `localStorage` and shall still work for the current visit when storage is unavailable.

**REQ-27** While `prefers-reduced-motion: reduce` is set, the system shall show the final state immediately and run no animation.

**REQ-28** The picture left after an effect shall be identical to the picture shown without effects. When the screen changes during an effect, the system shall cancel the effect without error and leave no timer or frame request behind.

**REQ-29** The repository shall include a read-only MCP server (`mcp/server.ts`, stdio) with the tools `verify_halves`, `inspect_link` and `make_demo_pair`. The server shall reuse the app's decoding and 7-step match, hold no private keys beyond a single demo call, use no network and write no files.

**REQ-30** The MCP server shall write only protocol messages to stdout, return memo and nicknames only as JSON string values, state that nicknames are not identities, and reject input over 4096 characters or malformed input with a tool error instead of throwing.
