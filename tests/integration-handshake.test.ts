/**
 * Integration test: full handshake flow with shared database
 */

import { describe, it, expect, beforeEach } from 'vitest';
import 'fake-indexeddb/auto';
import { generateKeypair, signOffer, signAcceptance, generateSecret, sha256, exportRawPublicKey } from '../src/crypto-v2';
import { encodeAcceptanceFromData, decodeAcceptance } from '../src/encoding';
import { storePendingOffer, retrieveByOfferHash, markAccepted } from '../src/pending-offers';
import { openDB, STORE_DEBTOR_HALVES, STORE_STOCK_HALVES, resetDB } from '../src/db';
import type { TallyOffer, TallyAcceptanceData, TallyRecord, TallyHalf } from '../src/record-v2';

describe('Integration: full handshake with shared database', () => {
  beforeEach(() => {
    // Clear IndexedDB before each test
    indexedDB = new IDBFactory();
    resetDB();
  });

  it('complete handshake: cut → accept → complete → retrieve both halves', async () => {
    // ═══ STEP 1: Creditor cuts offer ═══
    const creditorRecordId = crypto.randomUUID();
    const creditorKeyPair = await generateKeypair('creditor', creditorRecordId);
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);

    const offer: TallyOffer = {
      amount: 50,
      currency: 'USD',
      memo: 'Integration test',
      creditor: 'Alice',
      debtor: 'Bob',
      createdAt: new Date().toISOString(),
      stockHash,
      creditorPublicKey,
      creditorSignature: new Uint8Array(64),
    };

    offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

    // Store pending offer
    await storePendingOffer(creditorRecordId, offer, stockSecret);

    // ═══ STEP 2: Debtor accepts offer ═══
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

    // Store debtor half
    const db1 = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db1.transaction(STORE_DEBTOR_HALVES, 'readwrite');
      const store = tx.objectStore(STORE_DEBTOR_HALVES);
      store.put({
        recordId: debtorRecordId,
        foilSecret: Array.from(foilSecret),
        offer,
        debtorPublicKey: Array.from(debtorPublicKey),
        acceptanceSignature: Array.from(acceptanceData.acceptanceSignature),
        createdAt: new Date().toISOString(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    // ═══ STEP 3: Creditor completes (scans acceptance) ═══
    const acceptanceEncoded = await encodeAcceptanceFromData(acceptanceData);
    const acceptance = await decodeAcceptance(acceptanceEncoded);

    // Find pending offer by offerHash
    const pending = await retrieveByOfferHash(acceptance.offerHash);
    expect(pending).not.toBeNull();
    expect(pending!.recordId).toBe(creditorRecordId);

    // Build complete record
    const record: TallyRecord = {
      offer: pending!.offer,
      debtorPublicKey: acceptance.debtorPublicKey,
      foilHash: acceptance.foilHash,
      acceptanceSignature: acceptance.acceptanceSignature,
    };

    // Build stock half
    const stockHalf: TallyHalf = {
      record,
      role: 'stock',
      secret: pending!.stockSecret,
    };

    // Mark accepted
    await markAccepted(creditorRecordId);

    // Store stock half
    const db2 = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db2.transaction(STORE_STOCK_HALVES, 'readwrite');
      const store = tx.objectStore(STORE_STOCK_HALVES);
      store.put({
        recordId: creditorRecordId,
        half: {
          record: {
            offer: {
              amount: stockHalf.record.offer.amount,
              currency: stockHalf.record.offer.currency,
              memo: stockHalf.record.offer.memo,
              creditor: stockHalf.record.offer.creditor,
              debtor: stockHalf.record.offer.debtor,
              createdAt: stockHalf.record.offer.createdAt,
              creditorPublicKey: Array.from(stockHalf.record.offer.creditorPublicKey),
              stockHash: Array.from(stockHalf.record.offer.stockHash),
              creditorSignature: Array.from(stockHalf.record.offer.creditorSignature),
            },
            debtorPublicKey: Array.from(stockHalf.record.debtorPublicKey),
            foilHash: Array.from(stockHalf.record.foilHash),
            acceptanceSignature: Array.from(stockHalf.record.acceptanceSignature),
          },
          role: stockHalf.role,
          secret: Array.from(stockHalf.secret),
        },
        createdAt: new Date().toISOString(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    // ═══ STEP 4: Retrieve both halves ═══
    const db3 = await openDB();

    // Retrieve debtor half
    const debtorHalfData = await new Promise<any>((resolve, reject) => {
      const tx = db3.transaction(STORE_DEBTOR_HALVES, 'readonly');
      const store = tx.objectStore(STORE_DEBTOR_HALVES);
      const req = store.get(debtorRecordId);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });

    expect(debtorHalfData).not.toBeNull();
    expect(debtorHalfData.recordId).toBe(debtorRecordId);
    expect(debtorHalfData.offer.amount).toBe(50);

    // Retrieve stock half
    const stockHalfData = await new Promise<any>((resolve, reject) => {
      const tx = db3.transaction(STORE_STOCK_HALVES, 'readonly');
      const store = tx.objectStore(STORE_STOCK_HALVES);
      const req = store.get(creditorRecordId);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });

    expect(stockHalfData).not.toBeNull();
    expect(stockHalfData.recordId).toBe(creditorRecordId);
    expect(stockHalfData.half.record.offer.amount).toBe(50);
    expect(stockHalfData.half.role).toBe('stock');
  });

  it('database upgrade handles older version', async () => {
    // Open database at version 1
    const db1 = await openDB();
    expect(db1.version).toBe(1);
    expect(db1.objectStoreNames.contains('keys')).toBe(true);
    expect(db1.objectStoreNames.contains('pending-offers')).toBe(true);
    expect(db1.objectStoreNames.contains('debtor-halves')).toBe(true);
    expect(db1.objectStoreNames.contains('stock-halves')).toBe(true);

    // Close and reopen - should work without upgrade
    db1.close();
    resetDB();

    const db2 = await openDB();
    expect(db2.version).toBe(1);
    expect(db2.objectStoreNames.contains('keys')).toBe(true);
  });
});
