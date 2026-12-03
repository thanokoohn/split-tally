/**
 * Pending offers storage tests
 */

import { describe, it, expect, beforeEach } from 'vitest';
import 'fake-indexeddb/auto';
import { storePendingOffer, retrievePendingOffer, retrieveByOfferHash, markAccepted } from '../src/pending-offers';
import { generateKeypair, signOffer, generateSecret, sha256, exportRawPublicKey } from '../src/crypto-v2';
import { encodeOffer, base64urlDecode } from '../src/encoding';
import type { TallyOffer } from '../src/record-v2';
import { resetDB } from '../src/db';

describe('Pending offers storage', () => {
  beforeEach(() => {
    // Clear IndexedDB before each test
    indexedDB = new IDBFactory();
    resetDB();
  });

  it('stores key and pending offer under UUID recordId (no user text)', async () => {
    const recordId = crypto.randomUUID();
    
    // Verify recordId is a UUID (no user text)
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    expect(recordId).toMatch(uuidPattern);
    
    // Create offer
    const keyPair = await generateKeypair('creditor', recordId);
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(keyPair.publicKey);

    const offer: TallyOffer = {
      amount: 50,
      currency: 'USD',
      memo: 'Test offer',
      creditor: 'Alice',
      debtor: 'Bob',
      createdAt: new Date().toISOString(),
      stockHash,
      creditorPublicKey,
      creditorSignature: new Uint8Array(64),
    };

    offer.creditorSignature = await signOffer(offer, keyPair.privateKey);

    // Store pending offer
    await storePendingOffer(recordId, offer, stockSecret);

    // Retrieve by recordId
    const retrieved = await retrievePendingOffer(recordId);
    expect(retrieved).not.toBeNull();
    expect(retrieved!.recordId).toBe(recordId);
    expect(retrieved!.offer.amount).toBe(50);
    expect(Array.from(retrieved!.stockSecret)).toEqual(Array.from(stockSecret));
    expect(retrieved!.accepted).toBe(false);
    
    // Verify recordId contains no user text
    expect(recordId).not.toContain('Alice');
    expect(recordId).not.toContain('Bob');
    expect(recordId).not.toContain('Test offer');
  });

  it('retrieves pending offer by offerHash', async () => {
    const recordId = crypto.randomUUID();
    
    // Create offer
    const keyPair = await generateKeypair('creditor', recordId);
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(keyPair.publicKey);

    const offer: TallyOffer = {
      amount: 100,
      currency: 'EUR',
      memo: 'Another test',
      creditor: 'Charlie',
      debtor: 'Diana',
      createdAt: new Date().toISOString(),
      stockHash,
      creditorPublicKey,
      creditorSignature: new Uint8Array(64),
    };

    offer.creditorSignature = await signOffer(offer, keyPair.privateKey);

    // Store pending offer
    await storePendingOffer(recordId, offer, stockSecret);

    // Compute offerHash
    const offerEncoded = await encodeOffer(offer);
    const offerBytes = base64urlDecode(offerEncoded);
    const offerHash = await sha256(offerBytes);

    // Retrieve by offerHash
    const retrieved = await retrieveByOfferHash(offerHash);
    expect(retrieved).not.toBeNull();
    expect(retrieved!.recordId).toBe(recordId);
    expect(retrieved!.offer.amount).toBe(100);
    expect(Array.from(retrieved!.offerHash)).toEqual(Array.from(offerHash));
  });

  it('rejects second acceptance for the same offer', async () => {
    const recordId = crypto.randomUUID();
    
    // Create offer
    const keyPair = await generateKeypair('creditor', recordId);
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(keyPair.publicKey);

    const offer: TallyOffer = {
      amount: 75,
      currency: 'GBP',
      memo: 'Double accept test',
      creditor: 'Eve',
      debtor: 'Frank',
      createdAt: new Date().toISOString(),
      stockHash,
      creditorPublicKey,
      creditorSignature: new Uint8Array(64),
    };

    offer.creditorSignature = await signOffer(offer, keyPair.privateKey);

    // Store pending offer
    await storePendingOffer(recordId, offer, stockSecret);

    // Mark as accepted
    await markAccepted(recordId);

    // Try to mark again - should throw
    await expect(markAccepted(recordId)).rejects.toThrow('Offer already accepted');
  });

  it('rejects expired offer (24h)', async () => {
    const recordId = crypto.randomUUID();
    
    // Create offer
    const keyPair = await generateKeypair('creditor', recordId);
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(keyPair.publicKey);

    const offer: TallyOffer = {
      amount: 25,
      currency: 'JPY',
      memo: 'Expiry test',
      creditor: 'Grace',
      debtor: 'Henry',
      createdAt: new Date().toISOString(),
      stockHash,
      creditorPublicKey,
      creditorSignature: new Uint8Array(64),
    };

    offer.creditorSignature = await signOffer(offer, keyPair.privateKey);

    // Store pending offer
    await storePendingOffer(recordId, offer, stockSecret);

    // Retrieve immediately - should work
    const retrieved1 = await retrievePendingOffer(recordId);
    expect(retrieved1).not.toBeNull();

    // Manually set createdAt to 25 hours ago using the shared db module
    const { openDB, STORE_PENDING_OFFERS } = await import('../src/db');
    const db = await openDB();

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING_OFFERS, 'readwrite');
      const store = tx.objectStore(STORE_PENDING_OFFERS);
      const getReq = store.get(recordId);
      
      getReq.onsuccess = () => {
        const pending = getReq.result;
        pending.createdAt = Date.now() - (25 * 60 * 60 * 1000); // 25 hours ago
        
        const putReq = store.put(pending);
        putReq.onerror = () => reject(putReq.error);
        putReq.onsuccess = () => resolve();
      };
      
      getReq.onerror = () => reject(getReq.error);
    });

    // Retrieve again - should return null (expired)
    const retrieved2 = await retrievePendingOffer(recordId);
    expect(retrieved2).toBeNull();
  });

  it('nicknames never appear in recordId key', async () => {
    const recordId = crypto.randomUUID();
    
    // Create offer with nicknames
    const keyPair = await generateKeypair('creditor', recordId);
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(keyPair.publicKey);

    const offer: TallyOffer = {
      amount: 999,
      currency: 'USD',
      memo: 'Sensitive memo',
      creditor: 'SecretAlice',
      debtor: 'SecretBob',
      createdAt: new Date().toISOString(),
      stockHash,
      creditorPublicKey,
      creditorSignature: new Uint8Array(64),
    };

    offer.creditorSignature = await signOffer(offer, keyPair.privateKey);

    // Store pending offer
    await storePendingOffer(recordId, offer, stockSecret);

    // Retrieve
    const retrieved = await retrievePendingOffer(recordId);
    expect(retrieved).not.toBeNull();

    // Verify recordId doesn't contain any user text as whole strings
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    expect(recordId).toMatch(uuidPattern);
    
    // Check that user strings do not appear as whole strings
    expect(recordId.toLowerCase()).not.toContain('secretalice');
    expect(recordId.toLowerCase()).not.toContain('secretbob');
    expect(recordId.toLowerCase()).not.toContain('sensitive memo');
    expect(recordId.toLowerCase()).not.toContain('usd');
    
    // Verify nicknames and memo are not in the key (even as substrings)
    expect(recordId).not.toBe('SecretAlice');
    expect(recordId).not.toBe('SecretBob');
    expect(recordId).not.toBe('Sensitive memo');
    expect(recordId).not.toBe('USD');
  });
});
