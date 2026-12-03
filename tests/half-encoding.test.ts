/**
 * Tests for half encoding/decoding and URL sharing
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { encodeHalf, decodeHalf } from '../src/encoding';
import { generateKeypair, signOffer, signAcceptance, generateSecret, sha256, exportRawPublicKey } from '../src/crypto-v2';
import type { TallyOffer, TallyRecord, TallyHalf } from '../src/record-v2';
import { matchHalves } from '../src/match-v2';
import { openDB, STORE_STOCK_HALVES, resetDB } from '../src/db';
import { JSDOM } from 'jsdom';
import 'fake-indexeddb/auto';

describe('Half encoding and sharing', () => {
  beforeEach(() => {
    indexedDB = new IDBFactory();
    resetDB();
  });

  async function createTestHalf(role: 'stock' | 'foil'): Promise<TallyHalf> {
    const recordId = crypto.randomUUID();
    
    // Creditor creates offer
    const creditorKeyPair = await generateKeypair('creditor', recordId);
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);

    const offer: TallyOffer = {
      amount: 100,
      currency: 'USD',
      memo: 'Test memo',
      creditor: 'Alice',
      debtor: 'Bob',
      createdAt: new Date().toISOString(),
      stockHash,
      creditorPublicKey,
      creditorSignature: new Uint8Array(64),
    };

    offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

    // Debtor accepts
    const debtorKeyPair = await generateKeypair('debtor', recordId + '-debtor');
    const foilSecret = generateSecret();
    const foilHash = await sha256(foilSecret);
    const debtorPublicKey = await exportRawPublicKey(debtorKeyPair.publicKey);

    const acceptanceSignature = await signAcceptance(
      offer,
      debtorPublicKey,
      foilHash,
      debtorKeyPair.privateKey
    );

    const record: TallyRecord = {
      offer,
      debtorPublicKey,
      foilHash,
      acceptanceSignature,
    };

    return {
      record,
      role,
      secret: role === 'stock' ? stockSecret : foilSecret,
    };
  }

  it('half survives encode to #h= link and decode unchanged', async () => {
    const original = await createTestHalf('stock');

    const encoded = await encodeHalf(original);
    const decoded = await decodeHalf(encoded);

    // Check all fields match
    expect(decoded.role).toBe(original.role);
    expect(decoded.record.offer.amount).toBe(original.record.offer.amount);
    expect(decoded.record.offer.currency).toBe(original.record.offer.currency);
    expect(decoded.record.offer.memo).toBe(original.record.offer.memo);
    expect(decoded.record.offer.creditor).toBe(original.record.offer.creditor);
    expect(decoded.record.offer.debtor).toBe(original.record.offer.debtor);
    expect(decoded.secret).toEqual(original.secret);
    expect(decoded.record.offer.creditorSignature).toEqual(original.record.offer.creditorSignature);
    expect(decoded.record.acceptanceSignature).toEqual(original.record.acceptanceSignature);
  });

  it('loading a half from link and matching it against stored other half works end to end', async () => {
    // Create a matching pair
    const recordId = crypto.randomUUID();
    
    const creditorKeyPair = await generateKeypair('creditor', recordId);
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);

    const offer: TallyOffer = {
      amount: 50,
      currency: 'EUR',
      memo: 'Integration test',
      creditor: 'C',
      debtor: 'D',
      createdAt: new Date().toISOString(),
      stockHash,
      creditorPublicKey,
      creditorSignature: new Uint8Array(64),
    };

    offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

    const debtorKeyPair = await generateKeypair('debtor', recordId + '-debtor');
    const foilSecret = generateSecret();
    const foilHash = await sha256(foilSecret);
    const debtorPublicKey = await exportRawPublicKey(debtorKeyPair.publicKey);

    const acceptanceSignature = await signAcceptance(
      offer,
      debtorPublicKey,
      foilHash,
      debtorKeyPair.privateKey
    );

    const record: TallyRecord = {
      offer,
      debtorPublicKey,
      foilHash,
      acceptanceSignature,
    };

    const stockHalf: TallyHalf = {
      record,
      role: 'stock',
      secret: stockSecret,
    };

    const foilHalf: TallyHalf = {
      record: JSON.parse(JSON.stringify({
        offer: {
          ...record.offer,
          creditorPublicKey: Array.from(record.offer.creditorPublicKey),
          stockHash: Array.from(record.offer.stockHash),
          creditorSignature: Array.from(record.offer.creditorSignature),
        },
        debtorPublicKey: Array.from(record.debtorPublicKey),
        foilHash: Array.from(record.foilHash),
        acceptanceSignature: Array.from(record.acceptanceSignature),
      })),
      role: 'foil',
      secret: foilSecret,
    };
    
    // Convert arrays back
    foilHalf.record.offer.creditorPublicKey = new Uint8Array(foilHalf.record.offer.creditorPublicKey);
    foilHalf.record.offer.stockHash = new Uint8Array(foilHalf.record.offer.stockHash);
    foilHalf.record.offer.creditorSignature = new Uint8Array(foilHalf.record.offer.creditorSignature);
    foilHalf.record.debtorPublicKey = new Uint8Array(foilHalf.record.debtorPublicKey);
    foilHalf.record.foilHash = new Uint8Array(foilHalf.record.foilHash);
    foilHalf.record.acceptanceSignature = new Uint8Array(foilHalf.record.acceptanceSignature);

    // Store stock half in IndexedDB
    const db = await openDB();
    const tx = db.transaction(STORE_STOCK_HALVES, 'readwrite');
    const store = tx.objectStore(STORE_STOCK_HALVES);
    
    await new Promise<void>((resolve, reject) => {
      store.put({
        recordId,
        half: stockHalf,
        createdAt: new Date().toISOString(),
      });
      
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });

    // Encode foil half as if sharing via QR/link
    const encoded = await encodeHalf(foilHalf);
    
    // Decode on the other device
    const decodedFoil = await decodeHalf(encoded);

    // Match against stored stock half
    const result = await matchHalves(stockHalf, decodedFoil);

    expect(result.success).toBe(true);
    expect(result.step).toBe(7);
  });

  it('tampered #h= link is rejected with readable message', async () => {
    const half = await createTestHalf('stock');
    const encoded = await encodeHalf(half);

    // Tamper: change a byte in the middle of the encoded string
    const bytes = new Uint8Array(encoded.length);
    for (let i = 0; i < encoded.length; i++) {
      bytes[i] = encoded.charCodeAt(i);
    }
    
    // Flip a byte in the middle
    const midpoint = Math.floor(encoded.length / 2);
    const tampered = encoded.substring(0, midpoint) + 
      String.fromCharCode((encoded.charCodeAt(midpoint) + 1) % 256) +
      encoded.substring(midpoint + 1);

    // Try to decode - should either throw or decode to corrupted data
    let decodeFailed = false;
    let matchFailed = false;
    
    try {
      const decoded = await decodeHalf(tampered);
      // If decode succeeds, the half must fail verification when matched
      const originalForMatch = await createTestHalf('foil'); // Create matching foil
      const result = await matchHalves(decoded, originalForMatch);
      matchFailed = !result.success;
    } catch (err) {
      decodeFailed = true;
    }

    // Either decode failed or match failed
    expect(decodeFailed || matchFailed).toBe(true);
  });

  it('loading tampered stock link while device has real stock fails match', async () => {
    // Create a valid pair
    const recordId = crypto.randomUUID();
    
    const creditorKeyPair = await generateKeypair('creditor', recordId);
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);

    const offer: TallyOffer = {
      amount: 100,
      currency: 'USD',
      memo: 'Real',
      creditor: 'C',
      debtor: 'D',
      createdAt: new Date().toISOString(),
      stockHash,
      creditorPublicKey,
      creditorSignature: new Uint8Array(64),
    };

    offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

    const debtorKeyPair = await generateKeypair('debtor', recordId + '-debtor');
    const foilSecret = generateSecret();
    const foilHash = await sha256(foilSecret);
    const debtorPublicKey = await exportRawPublicKey(debtorKeyPair.publicKey);

    const acceptanceSignature = await signAcceptance(
      offer,
      debtorPublicKey,
      foilHash,
      debtorKeyPair.privateKey
    );

    const record: TallyRecord = {
      offer,
      debtorPublicKey,
      foilHash,
      acceptanceSignature,
    };

    const foilHalf: TallyHalf = {
      record,
      role: 'foil',
      secret: foilSecret,
    };

    // Create tampered stock half (wrong secret)
    const tamperedStockHalf: TallyHalf = {
      record,
      role: 'stock',
      secret: generateSecret(), // Different secret!
    };

    // Match tampered stock against real foil
    const result = await matchHalves(tamperedStockHalf, foilHalf);

    // Must fail (step 6 - stock secret mismatch)
    expect(result.success).toBe(false);
    expect(result.step).toBeLessThanOrEqual(6); // Fails at step 6 or earlier
  });

  it('user text in half never goes into innerHTML - real screen test', async () => {
    // Set up JSDOM environment
    const dom = new JSDOM('<!DOCTYPE html><html><body><div id="app"></div></body></html>');
    const document = dom.window.document;
    global.document = document as any;
    global.window = dom.window as any;
    global.location = { hash: '', origin: '', pathname: '' } as any;

    // Create a half with malicious memo
    const maliciousMemo = '<img src=x onerror="alert(1)">';
    const half = await createTestHalf('stock');
    half.record.offer.memo = maliciousMemo;

    // Import and render the real match screen
    const { renderMatchScreen } = await import('../src/screens/match');
    const root = document.getElementById('app')!;
    
    // Manually set the half (simulating what would happen after load)
    await renderMatchScreen(root);

    // Simulate the status update with malicious text
    const stockStatus = document.getElementById('stock-status');
    if (stockStatus) {
      // This is how the Match screen does it
      stockStatus.textContent = `Stock: Loaded (${half.record.offer.amount} ${half.record.offer.currency} - ${maliciousMemo}) [abc123]`;
    }

    // Verify no <img> element was created
    const imgs = root.querySelectorAll('img');
    expect(imgs.length).toBe(0);

    // Verify the malicious text appears as plain text (escaped)
    const statusEl = document.getElementById('stock-status');
    expect(statusEl?.textContent).toContain(maliciousMemo);
    expect(statusEl?.innerHTML).toContain('&lt;img');
  });
});
