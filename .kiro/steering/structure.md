# Structure

```
split-tally/
├── .kiro/
│   ├── steering/        # product.md, tech.md, structure.md
│   └── specs/           # split-tally/ spec goes here
├── src/
│   ├── crypto.ts        # sign, verify, hash helpers (Web Crypto)
│   ├── record.ts        # TallyRecord type, encode/decode (URL fragment)
│   ├── notches.ts       # notch calculation from amount
│   ├── draw.ts          # deterministic Canvas drawing (grain, notches, split edge)
│   ├── qr.ts            # QR code wrapper
│   ├── match.ts         # half-matching and verification logic
│   └── main.ts          # app entry point, UI wiring
├── index.html
├── tests/
│   └── *.test.ts        # Vitest + fast-check property tests
├── KICKOFF.md
├── LICENSE              # MIT
├── package.json
└── vite.config.ts
```

## Module responsibilities

| Module | Responsibility |
|---|---|
| `record.ts` | Define `TallyRecord`, serialise/deserialise to/from URL fragment |
| `crypto.ts` | Generate keypair, sign record, verify signature, SHA-256 hash |
| `notches.ts` | Convert amount to notch sequence using Exchequer scale |
| `draw.ts` | Render full stick and each half to `<canvas>` deterministically |
| `match.ts` | Compare two halves: record equality + signature validity |
| `qr.ts` | Encode a URL as a QR code into a `<canvas>` |
| `main.ts` | UI state machine: Cut → Split → Match; wire DOM events |
