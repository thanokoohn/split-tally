/**
 * Accept screen tests (T6)
 */

import { describe, it, expect, beforeEach } from 'vitest';
import 'fake-indexeddb/auto';
import { generateKeypair, signOffer, generateSecret, sha256, exportRawPublicKey, verifyAcceptanceSignature } from '../src/crypto-v2';
import { encodeOffer, encodeAcceptanceFromData, decodeAcceptance, base64urlDecode } from '../src/encoding';
import type { TallyOffer, TallyAcceptanceData } from '../src/record-v2';
import { resetDB } from '../src/db';

describe('Accept flow (T6)', () => {
  beforeEach(() => {
    // Clear IndexedDB before each test
    indexedDB = new IDBFactory();
    resetDB();
  });

  it('should accept valid offer and generate acceptance signature', async () => {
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

    // Debtor accepts offer
    const debtorRecordId = crypto.randomUUID();
    const debtorKeyPair = await generateKeypair('debtor', debtorRecordId);
    const foilSecret = generateSecret();
    const foilHash = await sha256(foilSecret);
    const debtorPublicKey = await exportRawPublicKey(debtorKeyPair.publicKey);

    const acceptance: TallyAcceptanceData = {
      offer,
      debtorPublicKey,
      foilHash,
      acceptanceSignature: new Uint8Array(64),
    };

    // Sign acceptance
    const { signAcceptance } = await import('../src/crypto-v2');
    acceptance.acceptanceSignature = await signAcceptance(
      offer,
      debtorPublicKey,
      foilHash,
      debtorKeyPair.privateKey
    );

    // Verify acceptance signature
    const isValid = await verifyAcceptanceSignature(
      offer,
      debtorPublicKey,
      foilHash,
      acceptance.acceptanceSignature
    );
    expect(isValid).toBe(true);
  });

  it('should reject tampered offer (signature verification fails)', async () => {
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

    // Tamper with offer (change amount)
    offer.amount = 100;

    // Verify signature should fail
    const { verifyOfferSignature } = await import('../src/crypto-v2');
    const isValid = await verifyOfferSignature(offer);
    expect(isValid).toBe(false);
  });

  it('should encode acceptance under 400 bytes for QR (T6 requirement)', async () => {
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

    // Debtor accepts
    const debtorRecordId = crypto.randomUUID();
    const debtorKeyPair = await generateKeypair('debtor', debtorRecordId);
    const foilSecret = generateSecret();
    const foilHash = await sha256(foilSecret);
    const debtorPublicKey = await exportRawPublicKey(debtorKeyPair.publicKey);

    const acceptance: TallyAcceptanceData = {
      offer,
      debtorPublicKey,
      foilHash,
      acceptanceSignature: new Uint8Array(64),
    };

    const { signAcceptance } = await import('../src/crypto-v2');
    acceptance.acceptanceSignature = await signAcceptance(
      offer,
      debtorPublicKey,
      foilHash,
      debtorKeyPair.privateKey
    );

    // Encode acceptance
    const acceptanceEncoded = await encodeAcceptanceFromData(acceptance);

    // Verify size under 400 bytes (should be exactly 194 bytes according to spec)
    expect(acceptanceEncoded.length).toBeLessThanOrEqual(400);
  });

  it('should decode acceptance and verify hash matches', async () => {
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

    // Debtor accepts
    const debtorRecordId = crypto.randomUUID();
    const debtorKeyPair = await generateKeypair('debtor', debtorRecordId);
    const foilSecret = generateSecret();
    const foilHash = await sha256(foilSecret);
    const debtorPublicKey = await exportRawPublicKey(debtorKeyPair.publicKey);

    const acceptance: TallyAcceptanceData = {
      offer,
      debtorPublicKey,
      foilHash,
      acceptanceSignature: new Uint8Array(64),
    };

    const { signAcceptance } = await import('../src/crypto-v2');
    acceptance.acceptanceSignature = await signAcceptance(
      offer,
      debtorPublicKey,
      foilHash,
      debtorKeyPair.privateKey
    );

    // Encode and decode
    const acceptanceEncoded = await encodeAcceptanceFromData(acceptance);
    const decoded = await decodeAcceptance(acceptanceEncoded);

    // Verify decoded acceptance has correct hashes and keys
    // (Note: decoded only has offerHash, not full offer)
    const offerEncoded = await encodeOffer(offer);
    const offerBytes = base64urlDecode(offerEncoded);
    const expectedOfferHash = await sha256(offerBytes);

    expect(Array.from(decoded.offerHash)).toEqual(Array.from(expectedOfferHash));
    expect(Array.from(decoded.debtorPublicKey)).toEqual(Array.from(debtorPublicKey));
    expect(Array.from(decoded.foilHash)).toEqual(Array.from(foilHash));
    expect(Array.from(decoded.acceptanceSignature)).toEqual(Array.from(acceptance.acceptanceSignature));
  });

  it('P-K: creditor cannot forge acceptance (lacks debtor private key)', async () => {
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

    // Creditor tries to forge acceptance
    // Generate a fake debtor key (but creditor will sign with their own key)
    const fakeDebtorRecordId = crypto.randomUUID();
    const fakeDebtorKeyPair = await generateKeypair('debtor', fakeDebtorRecordId);
    const fakeDebtorPublicKey = await exportRawPublicKey(fakeDebtorKeyPair.publicKey);
    
    const foilSecret = generateSecret();
    const foilHash = await sha256(foilSecret);

    // Creditor signs with their own private key (not the debtor's)
    const { signAcceptance } = await import('../src/crypto-v2');
    const forgedSignature = await signAcceptance(
      offer,
      fakeDebtorPublicKey,
      foilHash,
      creditorKeyPair.privateKey  // Using creditor's key instead of debtor's
    );

    // Verification should fail because signature doesn't match fakeDebtorPublicKey
    const isValid = await verifyAcceptanceSignature(
      offer,
      fakeDebtorPublicKey,
      foilHash,
      forgedSignature
    );
    expect(isValid).toBe(false);
  });
});
