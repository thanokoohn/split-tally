/**
 * Complete screen tests (T7)
 */

import { describe, it, expect, beforeEach } from 'vitest';
import 'fake-indexeddb/auto';
import { generateKeypair, signOffer, signAcceptance, generateSecret, sha256, exportRawPublicKey } from '../src/crypto-v2';
import { encodeAcceptanceFromData, decodeAcceptance } from '../src/encoding';
import { storePendingOffer, retrieveByOfferHash } from '../src/pending-offers';
import type { TallyOffer, TallyAcceptanceData } from '../src/record-v2';
import { resetDB } from '../src/db';

describe('Complete flow (T7)', () => {
  beforeEach(() => {
    // Clear IndexedDB before each test
    indexedDB = new IDBFactory();
    resetDB();
  });

  it('creditor finds pending offer by offerHash from acceptance QR', async () => {
    // Creditor creates offer
    const recordId = crypto.randomUUID();
    const creditorKeyPair = await generateKeypair('creditor', recordId);
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);

    const offer: TallyOffer = {
      amount: 50,
      currency: 'USD',
      memo: 'Lunch split',
      creditor: 'Alice',
      debtor: 'Bob',
      createdAt: new Date().toISOString(),
      stockHash,
      creditorPublicKey,
      creditorSignature: new Uint8Array(64),
    };

    offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

    // Store pending offer
    await storePendingOffer(recordId, offer, stockSecret);

    // Debtor accepts
    const debtorRecordId = crypto.randomUUID();
    const debtorKeyPair = await generateKeypair('debtor', debtorRecordId);
    const foilSecret = generateSecret();
    const foilHash = await sha256(foilSecret);
    const debtorPublicKey = await exportRawPublicKey(debtorKeyPair.publicKey);

    const acceptanceData: TallyAcceptanceData = {
      offer,
      debtorPublicKey,
      foilHash,
      acceptanceSignature: new Uint8Array(64),
    };

    acceptanceData.acceptanceSignature = await signAcceptance(
      offer,
      debtorPublicKey,
      foilHash,
      debtorKeyPair.privateKey
    );

    // Encode acceptance (contains only offerHash, not full offer)
    const acceptanceEncoded = await encodeAcceptanceFromData(acceptanceData);
    const acceptance = await decodeAcceptance(acceptanceEncoded);

    // Creditor retrieves pending offer by offerHash
    const pending = await retrieveByOfferHash(acceptance.offerHash);
    expect(pending).not.toBeNull();
    expect(pending!.recordId).toBe(recordId);
    expect(pending!.offer.amount).toBe(50);
  });

  it('verifies acceptance signature before completing', async () => {
    // Creditor creates offer
    const recordId = crypto.randomUUID();
    const creditorKeyPair = await generateKeypair('creditor', recordId);
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);

    const offer: TallyOffer = {
      amount: 100,
      currency: 'EUR',
      memo: 'Dinner',
      creditor: 'Charlie',
      debtor: 'Diana',
      createdAt: new Date().toISOString(),
      stockHash,
      creditorPublicKey,
      creditorSignature: new Uint8Array(64),
    };

    offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

    // Store pending offer
    await storePendingOffer(recordId, offer, stockSecret);

    // Debtor accepts
    const debtorRecordId = crypto.randomUUID();
    const debtorKeyPair = await generateKeypair('debtor', debtorRecordId);
    const foilSecret = generateSecret();
    const foilHash = await sha256(foilSecret);
    const debtorPublicKey = await exportRawPublicKey(debtorKeyPair.publicKey);

    const acceptanceData: TallyAcceptanceData = {
      offer,
      debtorPublicKey,
      foilHash,
      acceptanceSignature: new Uint8Array(64),
    };

    acceptanceData.acceptanceSignature = await signAcceptance(
      offer,
      debtorPublicKey,
      foilHash,
      debtorKeyPair.privateKey
    );

    // Encode and decode acceptance
    const acceptanceEncoded = await encodeAcceptanceFromData(acceptanceData);
    const acceptance = await decodeAcceptance(acceptanceEncoded);

    // Retrieve pending offer
    const pending = await retrieveByOfferHash(acceptance.offerHash);
    expect(pending).not.toBeNull();

    // Verify acceptance signature
    const { verifyAcceptanceSignature } = await import('../src/crypto-v2');
    const isValid = await verifyAcceptanceSignature(
      pending!.offer,
      acceptance.debtorPublicKey,
      acceptance.foilHash,
      acceptance.acceptanceSignature
    );

    expect(isValid).toBe(true);
  });

  it('rejects tampered acceptance (flipped bit in signature)', async () => {
    // Creditor creates offer
    const recordId = crypto.randomUUID();
    const creditorKeyPair = await generateKeypair('creditor', recordId);
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);

    const offer: TallyOffer = {
      amount: 75,
      currency: 'GBP',
      memo: 'Coffee',
      creditor: 'Eve',
      debtor: 'Frank',
      createdAt: new Date().toISOString(),
      stockHash,
      creditorPublicKey,
      creditorSignature: new Uint8Array(64),
    };

    offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

    // Store pending offer
    await storePendingOffer(recordId, offer, stockSecret);

    // Debtor accepts
    const debtorRecordId = crypto.randomUUID();
    const debtorKeyPair = await generateKeypair('debtor', debtorRecordId);
    const foilSecret = generateSecret();
    const foilHash = await sha256(foilSecret);
    const debtorPublicKey = await exportRawPublicKey(debtorKeyPair.publicKey);

    const acceptanceData: TallyAcceptanceData = {
      offer,
      debtorPublicKey,
      foilHash,
      acceptanceSignature: new Uint8Array(64),
    };

    acceptanceData.acceptanceSignature = await signAcceptance(
      offer,
      debtorPublicKey,
      foilHash,
      debtorKeyPair.privateKey
    );

    // Encode and decode acceptance
    const acceptanceEncoded = await encodeAcceptanceFromData(acceptanceData);
    const acceptance = await decodeAcceptance(acceptanceEncoded);

    // Tamper with signature (flip one bit)
    acceptance.acceptanceSignature[0] ^= 1;

    // Retrieve pending offer
    const pending = await retrieveByOfferHash(acceptance.offerHash);
    expect(pending).not.toBeNull();

    // Verify acceptance signature - should fail
    const { verifyAcceptanceSignature } = await import('../src/crypto-v2');
    const isValid = await verifyAcceptanceSignature(
      pending!.offer,
      acceptance.debtorPublicKey,
      acceptance.foilHash,
      acceptance.acceptanceSignature
    );

    expect(isValid).toBe(false);
  });
});
