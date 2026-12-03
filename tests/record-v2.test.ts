// record-v2.test.ts — Tests for v2 data model and canonical format

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  canonicalOffer,
  canonicalAcceptance,
  canonicalSettlement,
  type TallyOffer,
} from '../src/record-v2';

// ── Helper: create a test offer ──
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

describe('record-v2 canonical format', () => {
  it('canonicalOffer produces deterministic output', () => {
    const offer = createTestOffer();
    const canonical1 = canonicalOffer(offer);
    const canonical2 = canonicalOffer(offer);

    expect(canonical1).toEqual(canonical2);
  });

  it('canonicalOffer includes version byte and domain tag', () => {
    const offer = createTestOffer();
    const canonical = canonicalOffer(offer);

    expect(canonical[0]).toBe(0x01); // version
    expect(canonical[1]).toBe(0x4f); // 'O'
    expect(canonical[2]).toBe(0x46); // 'F'
    expect(canonical[3]).toBe(0x52); // 'R'
    expect(canonical[4]).toBe(0x00); // null terminator
  });

  it('canonicalAcceptance includes offer + creditor signature', () => {
    const offer = createTestOffer();
    const debtorPubKey = new Uint8Array(65).fill(4);
    const foilHash = new Uint8Array(32).fill(5);

    const canonical = canonicalAcceptance(offer, debtorPubKey, foilHash);

    expect(canonical[0]).toBe(0x01); // version
    expect(canonical[1]).toBe(0x41); // 'A'
    expect(canonical[2]).toBe(0x43); // 'C'
    expect(canonical[3]).toBe(0x43); // 'C'
    expect(canonical[4]).toBe(0x00); // null terminator

    // Should include creditor signature bytes (all 3s from test offer)
    expect(canonical.includes(3)).toBe(true);
  });

  it('canonicalSettlement includes version and domain tag', () => {
    const recordHash = new Uint8Array(32).fill(6);
    const canonical = canonicalSettlement(recordHash, 100, '2026-10-20T10:00:00Z');

    expect(canonical[0]).toBe(0x01); // version
    expect(canonical[1]).toBe(0x53); // 'S'
    expect(canonical[2]).toBe(0x45); // 'E'
    expect(canonical[3]).toBe(0x54); // 'T'
    expect(canonical[4]).toBe(0x00); // null terminator
  });
});

describe('Property P-B-v2: length prefixes prevent field ambiguity', () => {
  it('different field tuples produce different canonical bytes', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 20 }),
        fc.string({ minLength: 1, maxLength: 20 }),
        (memoA, creditorA) => {
          // Create two offers that would be ambiguous without length prefixes
          // e.g., memo="ab" + creditor="c" vs memo="a" + creditor="bc"
          const offerA = createTestOffer();
          offerA.memo = memoA;
          offerA.creditor = creditorA;

          const offerB = createTestOffer();
          // Split the combined string differently
          const combined = memoA + creditorA;
          if (combined.length < 2) return true; // skip trivial case
          offerB.memo = combined.slice(0, 1);
          offerB.creditor = combined.slice(1);

          // If the split is different, canonical bytes should differ
          if (offerA.memo === offerB.memo && offerA.creditor === offerB.creditor) {
            return true; // same split, skip
          }

          const canonicalA = canonicalOffer(offerA);
          const canonicalB = canonicalOffer(offerB);

          // Different field tuples must produce different canonical bytes
          return !arraysEqual(canonicalA, canonicalB);
        }
      ),
      { numRuns: 100 }
    );
  });
});

describe('Property P-C-v2: domain tags prevent cross-type verification', () => {
  it('offer signature cannot verify as acceptance message', () => {
    const offer = createTestOffer();

    const offerCanonical = canonicalOffer(offer);
    const acceptanceCanonical = canonicalAcceptance(
      offer,
      new Uint8Array(65).fill(4),
      new Uint8Array(32).fill(5)
    );

    // Different domain tags mean different messages
    // Offer starts with [0x01, 'O', 'F', 'R', 0x00]
    // Acceptance starts with [0x01, 'A', 'C', 'C', 0x00]
    expect(offerCanonical[1]).toBe(0x4f); // 'O'
    expect(acceptanceCanonical[1]).toBe(0x41); // 'A'

    // The domain tags are different, so signatures won't cross-verify
    // This is a structural test; actual signature verification happens in crypto-v2
    expect(arraysEqual(offerCanonical.slice(0, 5), acceptanceCanonical.slice(0, 5))).toBe(false);
  });

  it('settlement signature cannot verify as offer message', () => {
    const offer = createTestOffer();
    const recordHash = new Uint8Array(32).fill(6);

    const offerCanonical = canonicalOffer(offer);
    const settlementCanonical = canonicalSettlement(recordHash, 100, '2026-10-20T10:00:00Z');

    // Different domain tags
    expect(offerCanonical[1]).toBe(0x4f); // 'O'
    expect(settlementCanonical[1]).toBe(0x53); // 'S'

    expect(arraysEqual(offerCanonical.slice(0, 5), settlementCanonical.slice(0, 5))).toBe(false);
  });
});

// ── Helpers ──
function arraysEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}
