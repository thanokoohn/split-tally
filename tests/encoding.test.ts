// encoding.test.ts — Tests for binary encoding and compression

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  encodeOffer,
  decodeOffer,
  encodeAcceptanceFromData,
  decodeAcceptance,
  encodeHalf,
  decodeHalf,
} from '../src/encoding';
import type { TallyOffer, TallyAcceptanceData, TallyHalf } from '../src/record-v2';

// ── Test offer helper ──
function createTestOffer(): TallyOffer {
  return {
    amount: 100,
    currency: 'USD',
    memo: 'Test debt',
    creditor: 'Alice',
    debtor: 'Bob',
    createdAt: '2026-10-15T12:00:00Z',
    creditorPublicKey: new Uint8Array(65).fill(1),
    stockHash: new Uint8Array(32).fill(2),
    creditorSignature: new Uint8Array(64).fill(3),
  };
}

function createTestAcceptanceData(): TallyAcceptanceData {
  return {
    offer: createTestOffer(),
    debtorPublicKey: new Uint8Array(65).fill(5),
    foilHash: new Uint8Array(32).fill(6),
    acceptanceSignature: new Uint8Array(64).fill(7),
  };
}

function createTestHalf(): TallyHalf {
  return {
    record: {
      offer: createTestOffer(),
      debtorPublicKey: new Uint8Array(65).fill(5),
      foilHash: new Uint8Array(32).fill(6),
      acceptanceSignature: new Uint8Array(64).fill(7),
    },
    role: 'stock',
    secret: new Uint8Array(32).fill(8),
  };
}

describe('encoding: basic roundtrip', () => {
  it('offer encoding roundtrip', async () => {
    const offer = createTestOffer();
    const encoded = await encodeOffer(offer);
    const decoded = await decodeOffer(encoded);

    expect(decoded).toEqual(offer);
  });

  it('acceptance encoding roundtrip', async () => {
    const acceptance = createTestAcceptanceData();
    const encoded = await encodeAcceptanceFromData(acceptance);
    const decoded = await decodeAcceptance(encoded);

    // Compare fields (decoded has offerHash, not full offer)
    const { encodeOffer, base64urlDecode } = await import('../src/encoding');
    const { sha256 } = await import('../src/crypto-v2');
    const offerEncoded = await encodeOffer(acceptance.offer);
    const offerBytes = base64urlDecode(offerEncoded);
    const expectedOfferHash = await sha256(offerBytes);

    expect(Array.from(decoded.offerHash)).toEqual(Array.from(expectedOfferHash));
    expect(Array.from(decoded.debtorPublicKey)).toEqual(Array.from(acceptance.debtorPublicKey));
    expect(Array.from(decoded.foilHash)).toEqual(Array.from(acceptance.foilHash));
    expect(Array.from(decoded.acceptanceSignature)).toEqual(Array.from(acceptance.acceptanceSignature));
  });

  it('half encoding roundtrip', async () => {
    const half = createTestHalf();
    const encoded = await encodeHalf(half);
    const decoded = await decodeHalf(encoded);

    expect(decoded).toEqual(half);
  });
});

describe('Property P-A-v2: decode(encode(x)) === x', () => {
  it('offer roundtrip with varying fields', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 9999 }),
        fc.string({ minLength: 1, maxLength: 8 }),
        fc.string({ minLength: 1, maxLength: 80 }),
        fc.string({ minLength: 1, maxLength: 30 }),
        fc.string({ minLength: 1, maxLength: 30 }),
        async (amount, currency, memo, creditor, debtor) => {
          const offer: TallyOffer = {
            amount,
            currency,
            memo,
            creditor,
            debtor,
            createdAt: '2026-10-15T12:00:00Z',
            creditorPublicKey: new Uint8Array(65).fill(1),
            stockHash: new Uint8Array(32).fill(2),
            creditorSignature: new Uint8Array(64).fill(3),
          };

          const encoded = await encodeOffer(offer);
          const decoded = await decodeOffer(encoded);

          return deepEqual(decoded, offer);
        }
      ),
      { numRuns: 50 }
    );
  });

  it('acceptance roundtrip is deterministic', async () => {
    const acceptance = createTestAcceptanceData();
    const encoded1 = await encodeAcceptanceFromData(acceptance);
    const encoded2 = await encodeAcceptanceFromData(acceptance);
    const decoded = await decodeAcceptance(encoded1);

    expect(encoded1).toBe(encoded2); // deterministic
    
    // Compare decoded fields
    const { encodeOffer, base64urlDecode } = await import('../src/encoding');
    const { sha256 } = await import('../src/crypto-v2');
    const offerEncoded = await encodeOffer(acceptance.offer);
    const offerBytes = base64urlDecode(offerEncoded);
    const expectedOfferHash = await sha256(offerBytes);

    expect(Array.from(decoded.offerHash)).toEqual(Array.from(expectedOfferHash));
    expect(Array.from(decoded.debtorPublicKey)).toEqual(Array.from(acceptance.debtorPublicKey));
    expect(Array.from(decoded.foilHash)).toEqual(Array.from(acceptance.foilHash));
    expect(Array.from(decoded.acceptanceSignature)).toEqual(Array.from(acceptance.acceptanceSignature));
  });
});

describe('Property P-E-v2: QR payload size ≤ 400 bytes', () => {
  it('encoded offer fits in 400 bytes', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 9999 }),
        fc.string({ minLength: 1, maxLength: 8 }),
        fc.string({ minLength: 1, maxLength: 80 }),
        fc.string({ minLength: 1, maxLength: 30 }),
        fc.string({ minLength: 1, maxLength: 30 }),
        async (amount, currency, memo, creditor, debtor) => {
          const offer: TallyOffer = {
            amount,
            currency,
            memo,
            creditor,
            debtor,
            createdAt: '2026-10-15T12:00:00Z',
            creditorPublicKey: crypto.getRandomValues(new Uint8Array(65)),
            stockHash: crypto.getRandomValues(new Uint8Array(32)),
            creditorSignature: crypto.getRandomValues(new Uint8Array(64)),
          };

          const encoded = await encodeOffer(offer);
          // Base64url encoding: each 3 bytes → 4 chars, so max ~533 chars for 400 bytes
          // Actual payload is the decoded bytes
          const decoded = base64urlDecode(encoded);

          return decoded.length <= 400;
        }
      ),
      { numRuns: 100 }
    );
  });

  it('encoded acceptance is exactly 194 bytes', async () => {
    const acceptance = createTestAcceptanceData();
    const encoded = await encodeAcceptanceFromData(acceptance);
    const decoded = base64urlDecode(encoded);

    // 1 flag + 32 offerHash + 65 debtorPubKey + 32 foilHash + 64 acceptanceSig = 194
    expect(decoded.length).toBe(194);
  });

  it('encoded half with random data is reasonable size', async () => {
    // Test with random data
    // Note: Halves don't need to be as compact as QR codes since they're shared after handshake
    // Target: < 600 bytes (still fits in a QR code version 15)
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1, maxLength: 20 }),
        async (memo) => {
          const half = createTestHalf();
          half.record.offer.memo = memo;
          half.record.offer.creditorPublicKey = crypto.getRandomValues(new Uint8Array(65));
          half.record.offer.stockHash = crypto.getRandomValues(new Uint8Array(32));
          half.record.offer.creditorSignature = crypto.getRandomValues(new Uint8Array(64));
          half.record.debtorPublicKey = crypto.getRandomValues(new Uint8Array(65));
          half.record.foilHash = crypto.getRandomValues(new Uint8Array(32));
          half.record.acceptanceSignature = crypto.getRandomValues(new Uint8Array(64));
          half.secret = crypto.getRandomValues(new Uint8Array(32));

          const encoded = await encodeHalf(half);
          const decoded = base64urlDecode(encoded);

          // Halves are larger but still reasonable (< 600 bytes for QR version 15)
          return decoded.length <= 600;
        }
      ),
      { numRuns: 50 }
    );
  });
});

// ── Helpers ──
function deepEqual(a: any, b: any): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a instanceof Uint8Array && b instanceof Uint8Array) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }
  if (typeof a === 'object' && a !== null && b !== null) {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (const key of keysA) {
      if (!deepEqual(a[key], b[key])) return false;
    }
    return true;
  }
  return false;
}

function base64urlDecode(s: string): Uint8Array {
  const padded = s.replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (padded.length % 4)) % 4;
  const base64 = padded + '='.repeat(pad);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
