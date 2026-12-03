// crypto-v2.test.ts — Tests for v2 crypto (non-extractable keys, IndexedDB)

import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vitest';
import {
  generateKeypair,
  retrievePrivateKey,
  exportRawPublicKey,
  importRawPublicKey,
  signOffer,
  verifyOfferSignature,
  signAcceptance,
  verifyAcceptanceSignature,
  sha256,
  generateSecret,
} from '../src/crypto-v2';
import type { TallyOffer } from '../src/record-v2';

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
    creditorSignature: new Uint8Array(64).fill(0), // placeholder
  };
}

describe('crypto-v2: keypair generation and storage', () => {
  it('generates and stores creditor keypair in IndexedDB', async () => {
    const recordId = 'test-record-1';
    const keyPair = await generateKeypair('creditor', recordId);

    expect(keyPair.publicKey).toBeDefined();
    expect(keyPair.privateKey).toBeDefined();

    // Verify stored in IndexedDB
    const retrieved = await retrievePrivateKey('creditor', recordId);
    expect(retrieved).toBeDefined();
  });

  it('generates and stores debtor keypair in IndexedDB', async () => {
    const recordId = 'test-record-2';
    const keyPair = await generateKeypair('debtor', recordId);

    expect(keyPair.publicKey).toBeDefined();
    expect(keyPair.privateKey).toBeDefined();

    const retrieved = await retrievePrivateKey('debtor', recordId);
    expect(retrieved).toBeDefined();
  });

  it('exports public key as 65-byte raw format', async () => {
    const recordId = 'test-record-3';
    const keyPair = await generateKeypair('creditor', recordId);
    const exported = await exportRawPublicKey(keyPair.publicKey);

    expect(exported).toBeInstanceOf(Uint8Array);
    expect(exported.length).toBe(65);
    expect(exported[0]).toBe(0x04); // uncompressed point marker
  });

  it('imports raw public key for verification', async () => {
    const recordId = 'test-record-4';
    const keyPair = await generateKeypair('creditor', recordId);
    const exported = await exportRawPublicKey(keyPair.publicKey);
    const imported = await importRawPublicKey(exported);

    expect(imported).toBeDefined();
    expect(imported.type).toBe('public');
  });
});

describe('crypto-v2: offer signing and verification', () => {
  it('signs and verifies offer', async () => {
    const recordId = 'test-record-5';
    const keyPair = await generateKeypair('creditor', recordId);

    const offer = createTestOffer();
    offer.creditorPublicKey = await exportRawPublicKey(keyPair.publicKey);
    offer.creditorSignature = await signOffer(offer, keyPair.privateKey);

    expect(offer.creditorSignature.length).toBe(64); // P1363 format: r || s

    const valid = await verifyOfferSignature(offer);
    expect(valid).toBe(true);
  });

  it('detects tampered offer (amount changed)', async () => {
    const recordId = 'test-record-6';
    const keyPair = await generateKeypair('creditor', recordId);

    const offer = createTestOffer();
    offer.creditorPublicKey = await exportRawPublicKey(keyPair.publicKey);
    offer.creditorSignature = await signOffer(offer, keyPair.privateKey);

    // Tamper with amount
    offer.amount = 200;

    const valid = await verifyOfferSignature(offer);
    expect(valid).toBe(false);
  });

  it('detects tampered offer (memo changed)', async () => {
    const recordId = 'test-record-7';
    const keyPair = await generateKeypair('creditor', recordId);

    const offer = createTestOffer();
    offer.creditorPublicKey = await exportRawPublicKey(keyPair.publicKey);
    offer.creditorSignature = await signOffer(offer, keyPair.privateKey);

    // Tamper with memo
    offer.memo = 'Different memo';

    const valid = await verifyOfferSignature(offer);
    expect(valid).toBe(false);
  });
});

describe('crypto-v2: acceptance signing and verification', () => {
  it('signs and verifies acceptance', async () => {
    const recordId = 'test-record-8';
    const creditorKeyPair = await generateKeypair('creditor', recordId);
    const debtorKeyPair = await generateKeypair('debtor', recordId);

    const offer = createTestOffer();
    offer.creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);
    offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

    const debtorPublicKey = await exportRawPublicKey(debtorKeyPair.publicKey);
    const foilHash = new Uint8Array(32).fill(5);

    const acceptanceSignature = await signAcceptance(offer, debtorPublicKey, foilHash, debtorKeyPair.privateKey);

    expect(acceptanceSignature.length).toBe(64);

    const valid = await verifyAcceptanceSignature(offer, debtorPublicKey, foilHash, acceptanceSignature);
    expect(valid).toBe(true);
  });

  it('acceptance covers creditor signature (P-D-v2)', async () => {
    const recordId = 'test-record-9';
    const creditorKeyPair = await generateKeypair('creditor', recordId);
    const debtorKeyPair = await generateKeypair('debtor', recordId);

    const offer = createTestOffer();
    offer.creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);
    offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

    const debtorPublicKey = await exportRawPublicKey(debtorKeyPair.publicKey);
    const foilHash = new Uint8Array(32).fill(5);

    // Debtor signs acceptance
    const acceptanceSignature = await signAcceptance(offer, debtorPublicKey, foilHash, debtorKeyPair.privateKey);

    // Verify acceptance is valid
    let valid = await verifyAcceptanceSignature(offer, debtorPublicKey, foilHash, acceptanceSignature);
    expect(valid).toBe(true);

    // Tamper with creditor signature (flip one bit)
    offer.creditorSignature[0] ^= 0x01;

    // Acceptance signature should now be invalid (proves it covers creditor signature)
    valid = await verifyAcceptanceSignature(offer, debtorPublicKey, foilHash, acceptanceSignature);
    expect(valid).toBe(false);
  });

  it('detects creditor trying to forge acceptance with own key (P-K)', async () => {
    const recordId = 'test-record-10';
    const creditorKeyPair = await generateKeypair('creditor', recordId);

    const offer = createTestOffer();
    offer.creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);
    offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

    // Creditor tries to forge debtor's acceptance using creditor's own key
    const fakeDebtorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey); // same as creditor
    const foilHash = new Uint8Array(32).fill(5);

    const forgedAcceptance = await signAcceptance(offer, fakeDebtorPublicKey, foilHash, creditorKeyPair.privateKey);

    // Now create a real debtor key
    const realDebtorKeyPair = await generateKeypair('debtor', recordId);
    const realDebtorPublicKey = await exportRawPublicKey(realDebtorKeyPair.publicKey);

    // Try to verify forged acceptance against real debtor's public key
    const valid = await verifyAcceptanceSignature(offer, realDebtorPublicKey, foilHash, forgedAcceptance);
    expect(valid).toBe(false);
  });
});

describe('crypto-v2: property tests', () => {
  it('changing one byte of creditor signature breaks acceptance (P-D-v2 extended)', async () => {
    const recordId = 'test-prop-1';
    const creditorKeyPair = await generateKeypair('creditor', recordId);
    const debtorKeyPair = await generateKeypair('debtor', recordId);

    const offer = createTestOffer();
    offer.creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);
    offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

    const debtorPublicKey = await exportRawPublicKey(debtorKeyPair.publicKey);
    const foilHash = new Uint8Array(32).fill(5);
    const acceptanceSignature = await signAcceptance(offer, debtorPublicKey, foilHash, debtorKeyPair.privateKey);

    // Original acceptance should verify
    let valid = await verifyAcceptanceSignature(offer, debtorPublicKey, foilHash, acceptanceSignature);
    expect(valid).toBe(true);

    // Flip every byte of creditor signature one at a time
    for (let i = 0; i < offer.creditorSignature.length; i++) {
      const originalByte = offer.creditorSignature[i];
      offer.creditorSignature[i] ^= 0x01; // flip one bit

      valid = await verifyAcceptanceSignature(offer, debtorPublicKey, foilHash, acceptanceSignature);
      expect(valid, `Flipping byte ${i} should break acceptance verification`).toBe(false);

      offer.creditorSignature[i] = originalByte; // restore
    }
  });

  it('signature made for offer never verifies as acceptance', async () => {
    const recordId = 'test-prop-2';
    const creditorKeyPair = await generateKeypair('creditor', recordId);

    const offer = createTestOffer();
    offer.creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);
    offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

    // Offer signature should verify as offer
    const offerValid = await verifyOfferSignature(offer);
    expect(offerValid).toBe(true);

    // Try to use offer signature as acceptance signature
    const fakeDebtorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);
    const foilHash = new Uint8Array(32).fill(5);

    // Should fail because domain tags differ ("OFR\x00" vs "ACC\x00")
    const acceptanceValid = await verifyAcceptanceSignature(offer, fakeDebtorPublicKey, foilHash, offer.creditorSignature);
    expect(acceptanceValid).toBe(false);
  });
});

describe('crypto-v2: helpers', () => {
  it('sha256 produces 32-byte hash', async () => {
    const data = new TextEncoder().encode('test data');
    const hash = await sha256(data);

    expect(hash).toBeInstanceOf(Uint8Array);
    expect(hash.length).toBe(32);
  });

  it('generateSecret produces 32-byte random secret', () => {
    const secret1 = generateSecret();
    const secret2 = generateSecret();

    expect(secret1).toBeInstanceOf(Uint8Array);
    expect(secret1.length).toBe(32);
    expect(secret2.length).toBe(32);

    // Should be different (extremely unlikely to be same)
    expect(secret1).not.toEqual(secret2);
  });
});
