# Tech

## Stack

- **Language**: TypeScript (strict)
- **Rendering**: Canvas API for stick drawing; no UI framework required
- **Crypto**: Web Crypto API (SHA-256 for deterministic generation; ECDSA P-256 for signing)
- **Sharing**: URL fragments (`#`) carry the full record; no server round-trip
- **QR**: a small zero-dependency library (e.g. `qrcode`) for QR generation
- **Build**: Vite (static output, no SSR)
- **Tests**: Vitest with property-based tests (fast-check)
- **Hosting**: any static host (Netlify / GitHub Pages / Cloudflare Pages) — free tier

## Key constraints

- No backend, no accounts, no third-party analytics or tracking scripts.
- All logic runs client-side.
- Wood grain, split edge, and notches are generated **deterministically** from SHA-256 of the record, so the same record always produces the same drawing.
- Notch scale follows the 12th-century *Dialogue concerning the Exchequer* (verify before presenting as historical fact): 1000 = palm's width, 100 = thumb, 20 = little finger, 1 = barleycorn.
- Works on mobile (responsive, touch-friendly).
- No third-party trademarks, music, or copyrighted images.

## Encoding guard

`tests/encoding-guard.test.ts` scans `src/`, `public/`, `tests/` and `index.html` (.ts, .js, .html, .json, .webmanifest, .svg). It fails on invalid UTF-8, U+FFFD, control characters other than tab, CR and LF, and (in `src/`) string literals that start with `??`, which is what mojibake in UI strings looks like. The failure message gives file and line. Fix the file; never loosen the guard. A save hook (`.kiro/hooks/encoding-guard.json`) runs only this test.
