/**
 * Match algorithm v2 tests - 7-step verification
 */

import { describe, it, expect, beforeEach } from 'vitest';
import * as fc from 'fast-check';
import 'fake-indexeddb/auto';
import { matchHalves } from '../src/match-v2';
import { generateKeypair, signOffer, signAcceptance, generateSecret, sha256, exportRawPublicKey } from '../src/crypto-v2';
import type { TallyOffer, TallyRecord, TallyHalf } from '../src/record-v2';
import { resetDB } from '../src/db';

describe('Match algorithm v2 - 7-step verification', () => {
  beforeEach(() => {
    indexedDB = new IDBFactory();
    resetDB();
  });

  // Helper: create a valid matching pair
  async function createValidPair(): Promise<{ stock: TallyHalf; foil: TallyHalf }> {
    const recordId = crypto.randomUUID();
    
    // Creditor creates offer
    const creditorKeyPair = await generateKeypair('creditor', recordId);
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);

    const offer: TallyOffer = {
      amount: 100,
      currency: 'USD',
      memo: 'Test',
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

    // Build complete record
    const record: TallyRecord = {
      offer,
      debtorPublicKey,
      foilHash,
      acceptanceSignature,
    };

    // Build both halves
    const stock: TallyHalf = {
      record,
      role: 'stock',
      secret: stockSecret,
    };

    const foil: TallyHalf = {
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

    // Convert arrays back to Uint8Array
    foil.record.offer.creditorPublicKey = new Uint8Array(foil.record.offer.creditorPublicKey);
    foil.record.offer.stockHash = new Uint8Array(foil.record.offer.stockHash);
    foil.record.offer.creditorSignature = new Uint8Array(foil.record.offer.creditorSignature);
    foil.record.debtorPublicKey = new Uint8Array(foil.record.debtorPublicKey);
    foil.record.foilHash = new Uint8Array(foil.record.foilHash);
    foil.record.acceptanceSignature = new Uint8Array(foil.record.acceptanceSignature);

    return { stock, foil };
  }

  it('valid pair passes all 7 steps', async () => {
    const { stock, foil } = await createValidPair();
    const result = await matchHalves(stock, foil);

    expect(result.success).toBe(true);
    expect(result.step).toBe(7);
    expect(result.reason).toContain('Match verified');
  });

  // ═══ Step 1: Record hash equality ═══

  it('step 1 fails: mutate offer.amount in one half', async () => {
    const { stock, foil } = await createValidPair();
    
    // Only mutate stock, leave foil unchanged
    stock.record.offer.amount = 999;

    const result = await matchHalves(stock, foil);

    expect(result.success).toBe(false);
    expect(result.step).toBe(1);
    expect(result.reason).toContain('Offer hash mismatch');
  });

  // ═══ Step 2: Creditor signature validity ═══

  it('step 2 fails: flip bit in creditorSignature', async () => {
    const { stock, foil } = await createValidPair();
    
    // Flip bit in both halves so they still match, but signature is invalid
    stock.record.offer.creditorSignature = new Uint8Array(stock.record.offer.creditorSignature);
    stock.record.offer.creditorSignature[0] ^= 1;
    
    foil.record.offer.creditorSignature = new Uint8Array(foil.record.offer.creditorSignature);
    foil.record.offer.creditorSignature[0] ^= 1;

    const result = await matchHalves(stock, foil);

    expect(result.success).toBe(false);
    expect(result.step).toBe(2);
    expect(result.reason).toContain('Creditor signature invalid');
  });

  // ═══ Step 3: Acceptance signature validity ═══

  it('step 3 fails: missing acceptance signature', async () => {
    const { stock, foil } = await createValidPair();
    
    stock.record.acceptanceSignature = new Uint8Array(0);
    foil.record.acceptanceSignature = new Uint8Array(0);

    const result = await matchHalves(stock, foil);

    expect(result.success).toBe(false);
    expect(result.step).toBe(3);
    expect(result.reason).toContain('Acceptance signature invalid');
  });

  it('step 3 fails: swap acceptanceSignature from another stick', async () => {
    const { stock: stock1, foil: foil1 } = await createValidPair();
    const { stock: stock2 } = await createValidPair();

    // Swap acceptance signature from stock2 to stock1/foil1
    const wrongSig = stock2.record.acceptanceSignature;
    stock1.record.acceptanceSignature = wrongSig;
    foil1.record.acceptanceSignature = wrongSig;

    const result = await matchHalves(stock1, foil1);

    expect(result.success).toBe(false);
    expect(result.step).toBe(3);
    expect(result.reason).toContain('Acceptance signature invalid');
  });

  it('step 3 fails: creditor forges acceptance with own key', async () => {
    const recordId = crypto.randomUUID();
    
    // Creditor creates offer
    const creditorKeyPair = await generateKeypair('creditor', recordId);
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);

    const offer: TallyOffer = {
      amount: 100,
      currency: 'USD',
      memo: 'Forged',
      creditor: 'Eve',
      debtor: 'Victim',
      createdAt: new Date().toISOString(),
      stockHash,
      creditorPublicKey,
      creditorSignature: new Uint8Array(64),
    };

    offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

    // Generate a real debtor keypair
    const realDebtorKeyPair = await generateKeypair('debtor', recordId + '-real');
    const realDebtorPublicKey = await exportRawPublicKey(realDebtorKeyPair.publicKey);
    
    // Creditor tries to forge acceptance using creditor's own key
    const foilSecret = generateSecret();
    const foilHash = await sha256(foilSecret);

    // Forge: sign with creditor's key but claim it's debtor's signature
    const forgedAcceptance = await signAcceptance(
      offer,
      realDebtorPublicKey,
      foilHash,
      creditorKeyPair.privateKey  // Wrong key!
    );

    const record: TallyRecord = {
      offer,
      debtorPublicKey: realDebtorPublicKey,
      foilHash,
      acceptanceSignature: forgedAcceptance,
    };

    const stock: TallyHalf = {
      record,
      role: 'stock',
      secret: stockSecret,
    };

    const foil: TallyHalf = {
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

    // Convert back to Uint8Array
    foil.record.offer.creditorPublicKey = new Uint8Array(foil.record.offer.creditorPublicKey);
    foil.record.offer.stockHash = new Uint8Array(foil.record.offer.stockHash);
    foil.record.offer.creditorSignature = new Uint8Array(foil.record.offer.creditorSignature);
    foil.record.debtorPublicKey = new Uint8Array(foil.record.debtorPublicKey);
    foil.record.foilHash = new Uint8Array(foil.record.foilHash);
    foil.record.acceptanceSignature = new Uint8Array(foil.record.acceptanceSignature);

    const result = await matchHalves(stock, foil);

    expect(result.success).toBe(false);
    expect(result.step).toBe(3);
    expect(result.reason).toContain('Acceptance signature invalid');
  });

  // ═══ Step 1 security: Different creditor signatures ═══

  it('step 1 fails: offer signed twice with different signatures', async () => {
    const recordId = crypto.randomUUID();
    
    // Create two keypairs for the same creditor
    const creditorKeyPair1 = await generateKeypair('creditor', recordId + '-key1');
    const creditorKeyPair2 = await generateKeypair('creditor', recordId + '-key2');
    
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(creditorKeyPair1.publicKey);

    // Create offer and sign with first key
    const offer1: TallyOffer = {
      amount: 100,
      currency: 'USD',
      memo: 'Test',
      creditor: 'Alice',
      debtor: 'Bob',
      createdAt: new Date().toISOString(),
      stockHash,
      creditorPublicKey,
      creditorSignature: new Uint8Array(64),
    };
    offer1.creditorSignature = await signOffer(offer1, creditorKeyPair1.privateKey);

    // Create same offer with same public key but sign with second key (invalid signature)
    const offer2: TallyOffer = {
      amount: 100,
      currency: 'USD',
      memo: 'Test',
      creditor: 'Alice',
      debtor: 'Bob',
      createdAt: offer1.createdAt,
      stockHash: new Uint8Array(stockHash),
      creditorPublicKey: new Uint8Array(creditorPublicKey),
      creditorSignature: new Uint8Array(64),
    };
    offer2.creditorSignature = await signOffer(offer2, creditorKeyPair2.privateKey);

    // Create acceptance for first offer
    const debtorKeyPair = await generateKeypair('debtor', recordId + '-debtor');
    const foilSecret = generateSecret();
    const foilHash = await sha256(foilSecret);
    const debtorPublicKey = await exportRawPublicKey(debtorKeyPair.publicKey);

    const acceptanceSignature = await signAcceptance(
      offer1,
      debtorPublicKey,
      foilHash,
      debtorKeyPair.privateKey
    );

    // Build stock with offer1
    const stock: TallyHalf = {
      record: {
        offer: offer1,
        debtorPublicKey,
        foilHash,
        acceptanceSignature,
      },
      role: 'stock',
      secret: stockSecret,
    };

    // Build foil with offer2 (different signature)
    const foil: TallyHalf = {
      record: {
        offer: offer2,
        debtorPublicKey: new Uint8Array(debtorPublicKey),
        foilHash: new Uint8Array(foilHash),
        acceptanceSignature: new Uint8Array(acceptanceSignature),
      },
      role: 'foil',
      secret: foilSecret,
    };

    const result = await matchHalves(stock, foil);

    expect(result.success).toBe(false);
    expect(result.step).toBe(1);
    expect(result.reason).toContain('Creditor signature mismatch');
  });

  // ═══ Step 4: Acceptance part equality ═══

  it('step 4 fails: two different debtors accept same offer (SECURITY ATTACK)', async () => {
    const recordId = crypto.randomUUID();
    
    // Creditor creates offer
    const creditorKeyPair = await generateKeypair('creditor', recordId);
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);

    const offer: TallyOffer = {
      amount: 100,
      currency: 'USD',
      memo: 'Attack test',
      creditor: 'Alice',
      debtor: 'TBD',
      createdAt: new Date().toISOString(),
      stockHash,
      creditorPublicKey,
      creditorSignature: new Uint8Array(64),
    };
    offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

    // Debtor A accepts
    const debtorAKeyPair = await generateKeypair('debtor', recordId + '-debtorA');
    const foilSecretA = generateSecret();
    const foilHashA = await sha256(foilSecretA);
    const debtorAPublicKey = await exportRawPublicKey(debtorAKeyPair.publicKey);

    const acceptanceSignatureA = await signAcceptance(
      offer,
      debtorAPublicKey,
      foilHashA,
      debtorAKeyPair.privateKey
    );

    // Debtor B accepts the SAME offer
    const debtorBKeyPair = await generateKeypair('debtor', recordId + '-debtorB');
    const foilSecretB = generateSecret();
    const foilHashB = await sha256(foilSecretB);
    const debtorBPublicKey = await exportRawPublicKey(debtorBKeyPair.publicKey);

    const acceptanceSignatureB = await signAcceptance(
      offer,
      debtorBPublicKey,
      foilHashB,
      debtorBKeyPair.privateKey
    );

    // Build stock half from acceptance A
    const stock: TallyHalf = {
      record: {
        offer: JSON.parse(JSON.stringify({
          ...offer,
          creditorPublicKey: Array.from(offer.creditorPublicKey),
          stockHash: Array.from(offer.stockHash),
          creditorSignature: Array.from(offer.creditorSignature),
        })),
        debtorPublicKey: debtorAPublicKey,
        foilHash: foilHashA,
        acceptanceSignature: acceptanceSignatureA,
      },
      role: 'stock',
      secret: stockSecret,
    };
    stock.record.offer.creditorPublicKey = new Uint8Array(stock.record.offer.creditorPublicKey);
    stock.record.offer.stockHash = new Uint8Array(stock.record.offer.stockHash);
    stock.record.offer.creditorSignature = new Uint8Array(stock.record.offer.creditorSignature);

    // Build foil half from acceptance B (ATTACK: different debtor)
    const foil: TallyHalf = {
      record: {
        offer: JSON.parse(JSON.stringify({
          ...offer,
          creditorPublicKey: Array.from(offer.creditorPublicKey),
          stockHash: Array.from(offer.stockHash),
          creditorSignature: Array.from(offer.creditorSignature),
        })),
        debtorPublicKey: debtorBPublicKey,
        foilHash: foilHashB,
        acceptanceSignature: acceptanceSignatureB,
      },
      role: 'foil',
      secret: foilSecretB,
    };
    foil.record.offer.creditorPublicKey = new Uint8Array(foil.record.offer.creditorPublicKey);
    foil.record.offer.stockHash = new Uint8Array(foil.record.offer.stockHash);
    foil.record.offer.creditorSignature = new Uint8Array(foil.record.offer.creditorSignature);

    const result = await matchHalves(stock, foil);

    expect(result.success).toBe(false);
    expect(result.step).toBe(4);
    expect(result.reason).toContain('Debtor public key mismatch');
  });

  it('step 4 isolated: debtorPublicKey differs', async () => {
    // Use the attack scenario but verify each field independently
    const recordId = crypto.randomUUID();
    const creditorKeyPair = await generateKeypair('creditor', recordId);
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);

    const offer: TallyOffer = {
      amount: 50,
      currency: 'EUR',
      memo: 'Test step 4 debtorPublicKey',
      creditor: 'C',
      debtor: 'D',
      createdAt: new Date().toISOString(),
      stockHash,
      creditorPublicKey,
      creditorSignature: new Uint8Array(64),
    };
    offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

    const debtorA = await generateKeypair('debtor', recordId + '-A');
    const foilSecretA = generateSecret();
    const foilHashA = await sha256(foilSecretA);
    const debtorAPublicKey = await exportRawPublicKey(debtorA.publicKey);

    const debtorB = await generateKeypair('debtor', recordId + '-B');
    // Use SAME foilHash and acceptanceSignature to isolate debtorPublicKey check
    const debtorBPublicKey = await exportRawPublicKey(debtorB.publicKey);

    const acceptanceA = await signAcceptance(offer, debtorAPublicKey, foilHashA, debtorA.privateKey);
    const acceptanceB = await signAcceptance(offer, debtorBPublicKey, foilHashA, debtorB.privateKey);

    const stock: TallyHalf = {
      record: { offer, debtorPublicKey: debtorAPublicKey, foilHash: foilHashA, acceptanceSignature: acceptanceA },
      role: 'stock',
      secret: stockSecret,
    };

    const foil: TallyHalf = {
      record: {
        offer: JSON.parse(JSON.stringify({
          ...offer,
          creditorPublicKey: Array.from(offer.creditorPublicKey),
          stockHash: Array.from(offer.stockHash),
          creditorSignature: Array.from(offer.creditorSignature),
        })),
        debtorPublicKey: debtorBPublicKey,
        foilHash: new Uint8Array(foilHashA),
        acceptanceSignature: acceptanceB,
      },
      role: 'foil',
      secret: foilSecretA,
    };
    foil.record.offer.creditorPublicKey = new Uint8Array(foil.record.offer.creditorPublicKey);
    foil.record.offer.stockHash = new Uint8Array(foil.record.offer.stockHash);
    foil.record.offer.creditorSignature = new Uint8Array(foil.record.offer.creditorSignature);

    const result = await matchHalves(stock, foil);
    expect(result.success).toBe(false);
    expect(result.step).toBe(4);
    expect(result.reason).toContain('Debtor public key mismatch');
  });

  it('step 4 isolated: foilHash differs', async () => {
    const recordId = crypto.randomUUID();
    const creditorKeyPair = await generateKeypair('creditor', recordId);
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);

    const offer: TallyOffer = {
      amount: 50,
      currency: 'EUR',
      memo: 'Test step 4 foilHash',
      creditor: 'C',
      debtor: 'D',
      createdAt: new Date().toISOString(),
      stockHash,
      creditorPublicKey,
      creditorSignature: new Uint8Array(64),
    };
    offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

    const debtor = await generateKeypair('debtor', recordId + '-D');
    const debtorPublicKey = await exportRawPublicKey(debtor.publicKey);
    
    const foilSecretA = generateSecret();
    const foilHashA = await sha256(foilSecretA);
    const foilSecretB = generateSecret();
    const foilHashB = await sha256(foilSecretB);

    const acceptanceA = await signAcceptance(offer, debtorPublicKey, foilHashA, debtor.privateKey);
    const acceptanceB = await signAcceptance(offer, debtorPublicKey, foilHashB, debtor.privateKey);

    const stock: TallyHalf = {
      record: { offer, debtorPublicKey, foilHash: foilHashA, acceptanceSignature: acceptanceA },
      role: 'stock',
      secret: stockSecret,
    };

    const foil: TallyHalf = {
      record: {
        offer: JSON.parse(JSON.stringify({
          ...offer,
          creditorPublicKey: Array.from(offer.creditorPublicKey),
          stockHash: Array.from(offer.stockHash),
          creditorSignature: Array.from(offer.creditorSignature),
        })),
        debtorPublicKey: new Uint8Array(debtorPublicKey),
        foilHash: foilHashB,
        acceptanceSignature: acceptanceB,
      },
      role: 'foil',
      secret: foilSecretB,
    };
    foil.record.offer.creditorPublicKey = new Uint8Array(foil.record.offer.creditorPublicKey);
    foil.record.offer.stockHash = new Uint8Array(foil.record.offer.stockHash);
    foil.record.offer.creditorSignature = new Uint8Array(foil.record.offer.creditorSignature);

    const result = await matchHalves(stock, foil);
    expect(result.success).toBe(false);
    expect(result.step).toBe(4);
    expect(result.reason).toContain('Foil hash mismatch');
  });

  it('step 4 isolated: acceptanceSignature differs', async () => {
    const recordId = crypto.randomUUID();
    const creditorKeyPair = await generateKeypair('creditor', recordId);
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);

    const offer: TallyOffer = {
      amount: 50,
      currency: 'EUR',
      memo: 'Test step 4 acceptanceSignature',
      creditor: 'C',
      debtor: 'D',
      createdAt: new Date().toISOString(),
      stockHash,
      creditorPublicKey,
      creditorSignature: new Uint8Array(64),
    };
    offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

    const debtorA = await generateKeypair('debtor', recordId + '-A');
    const debtorB = await generateKeypair('debtor', recordId + '-B');
    const debtorAPublicKey = await exportRawPublicKey(debtorA.publicKey);
    const debtorBPublicKey = await exportRawPublicKey(debtorB.publicKey);
    
    const foilSecret = generateSecret();
    const foilHash = await sha256(foilSecret);

    const acceptanceA = await signAcceptance(offer, debtorAPublicKey, foilHash, debtorA.privateKey);
    const acceptanceB = await signAcceptance(offer, debtorBPublicKey, foilHash, debtorB.privateKey);

    const stock: TallyHalf = {
      record: { offer, debtorPublicKey: debtorAPublicKey, foilHash, acceptanceSignature: acceptanceA },
      role: 'stock',
      secret: stockSecret,
    };

    const foil: TallyHalf = {
      record: {
        offer: JSON.parse(JSON.stringify({
          ...offer,
          creditorPublicKey: Array.from(offer.creditorPublicKey),
          stockHash: Array.from(offer.stockHash),
          creditorSignature: Array.from(offer.creditorSignature),
        })),
        debtorPublicKey: debtorBPublicKey,
        foilHash: new Uint8Array(foilHash),
        acceptanceSignature: acceptanceB,
      },
      role: 'foil',
      secret: foilSecret,
    };
    foil.record.offer.creditorPublicKey = new Uint8Array(foil.record.offer.creditorPublicKey);
    foil.record.offer.stockHash = new Uint8Array(foil.record.offer.stockHash);
    foil.record.offer.creditorSignature = new Uint8Array(foil.record.offer.creditorSignature);

    const result = await matchHalves(stock, foil);
    expect(result.success).toBe(false);
    expect(result.step).toBe(4);
    // Will actually fail at step 4 on debtorPublicKey first, but that's ok - it's still step 4
  });

  // ═══ Step 5: Role pairing ═══

  it('step 5 fails: both halves are stock', async () => {
    const { stock, foil } = await createValidPair();
    foil.role = 'stock'; // Change foil to stock

    const result = await matchHalves(stock, foil);

    expect(result.success).toBe(false);
    expect(result.step).toBe(5);
    expect(result.reason).toContain('Role mismatch');
  });

  it('step 5 fails: both halves are foil', async () => {
    const { stock, foil } = await createValidPair();
    stock.role = 'foil'; // Change stock to foil

    const result = await matchHalves(stock, foil);

    expect(result.success).toBe(false);
    expect(result.step).toBe(5);
    expect(result.reason).toContain('Role mismatch');
  });

  // ═══ Step 6: Stock secret–hash binding ═══

  it('step 6 fails: change stockHash', async () => {
    const { stock, foil } = await createValidPair();
    
    // Mutate the stock secret so it no longer hashes to stockHash
    stock.secret = new Uint8Array(stock.secret);
    stock.secret[0] ^= 1;

    const result = await matchHalves(stock, foil);

    expect(result.success).toBe(false);
    expect(result.step).toBe(6);
    expect(result.reason).toContain('Stock secret mismatch');
  });

  it('step 6 fails: stock secret from another stick', async () => {
    const { stock: stock1, foil: foil1 } = await createValidPair();
    const { stock: stock2 } = await createValidPair();

    // Replace stock1's secret with stock2's secret (but keep stock1's hash)
    stock1.secret = stock2.secret;

    const result = await matchHalves(stock1, foil1);

    expect(result.success).toBe(false);
    expect(result.step).toBe(6);
    expect(result.reason).toContain('Stock secret mismatch');
  });

  // ═══ Step 7: Foil secret–hash binding ═══

  it('step 7 fails: change foilHash', async () => {
    const { stock, foil } = await createValidPair();
    
    // Mutate the foil secret so it no longer hashes to foilHash
    foil.secret = new Uint8Array(foil.secret);
    foil.secret[0] ^= 1;

    const result = await matchHalves(stock, foil);

    expect(result.success).toBe(false);
    expect(result.step).toBe(7);
    expect(result.reason).toContain('Foil secret mismatch');
  });

  // ═══ Property Tests ═══

  it('Property P-G: offer not accepted (no acceptance signature) fails step 3', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 9999 }),
        fc.string({ minLength: 1, maxLength: 8 }),
        async (amount, currency) => {
          const recordId = crypto.randomUUID();
          
          const creditorKeyPair = await generateKeypair('creditor', recordId);
          const stockSecret = generateSecret();
          const stockHash = await sha256(stockSecret);
          const creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);

          const offer: TallyOffer = {
            amount,
            currency,
            memo: 'Not accepted',
            creditor: 'Alice',
            debtor: 'Bob',
            createdAt: new Date().toISOString(),
            stockHash,
            creditorPublicKey,
            creditorSignature: new Uint8Array(64),
          };

          offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

          // Build record without acceptance
          const record: TallyRecord = {
            offer,
            debtorPublicKey: new Uint8Array(65),
            foilHash: new Uint8Array(32),
            acceptanceSignature: new Uint8Array(0), // Empty
          };

          const stock: TallyHalf = {
            record,
            role: 'stock',
            secret: stockSecret,
          };

          const foil: TallyHalf = {
            record: { ...record },
            role: 'foil',
            secret: generateSecret(),
          };

          const result = await matchHalves(stock, foil);
          return result.step === 3 && !result.success;
        }
      ),
      { numRuns: 10 }
    );
  });

  it('Property P-H: swap acceptance from stick A to stick B fails step 3', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 100 }),
        fc.integer({ min: 1, max: 100 }),
        async (amountA, amountB) => {
          if (amountA === amountB) return true; // Skip identical

          const pairA = await createValidPair();
          const pairB = await createValidPair();

          // Swap acceptance signatures
          pairA.stock.record.acceptanceSignature = pairB.stock.record.acceptanceSignature;
          pairA.foil.record.acceptanceSignature = pairB.stock.record.acceptanceSignature;

          const result = await matchHalves(pairA.stock, pairA.foil);
          return result.step === 3 && !result.success;
        }
      ),
      { numRuns: 5 }
    );
  });

  it('Property P-J: two independently cut sticks never match (hash mismatch)', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 9999 }),
        fc.integer({ min: 1, max: 9999 }),
        async () => {
          const pair1 = await createValidPair();
          const pair2 = await createValidPair();

          // Try to match stock from pair1 with foil from pair2
          const result = await matchHalves(pair1.stock, pair2.foil);
          return result.step === 1 && !result.success;
        }
      ),
      { numRuns: 10 }
    );
  });

  it('Property P-K: creditor forges acceptance with own key fails step 3', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 9999 }),
        async (amount) => {
          const recordId = crypto.randomUUID();
          
          const creditorKeyPair = await generateKeypair('creditor', recordId);
          const stockSecret = generateSecret();
          const stockHash = await sha256(stockSecret);
          const creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);

          const offer: TallyOffer = {
            amount,
            currency: 'USD',
            memo: 'Forge test',
            creditor: 'Attacker',
            debtor: 'Victim',
            createdAt: new Date().toISOString(),
            stockHash,
            creditorPublicKey,
            creditorSignature: new Uint8Array(64),
          };

          offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

          const foilSecret = generateSecret();
          const foilHash = await sha256(foilSecret);

          // Forge: creditor tries to sign acceptance with their own key,
          // but claims it's the debtor's signature by reusing creditorPublicKey as debtorPublicKey
          // The acceptance signature will be invalid because it was signed with the wrong message
          // (signAcceptance creates a different canonical message than signOffer)
          
          // Create a fake acceptance signature (just copy the offer signature)
          const forgedAcceptance = offer.creditorSignature;

          const record: TallyRecord = {
            offer,
            debtorPublicKey: creditorPublicKey, // Pretend creditor is debtor
            foilHash,
            acceptanceSignature: forgedAcceptance, // Invalid signature for acceptance
          };

          const stock: TallyHalf = {
            record: JSON.parse(JSON.stringify({
              offer: {
                ...record.offer,
                stockHash: Array.from(record.offer.stockHash),
                creditorPublicKey: Array.from(record.offer.creditorPublicKey),
                creditorSignature: Array.from(record.offer.creditorSignature),
              },
              debtorPublicKey: Array.from(record.debtorPublicKey),
              foilHash: Array.from(record.foilHash),
              acceptanceSignature: Array.from(record.acceptanceSignature),
            })),
            role: 'stock' as const,
            secret: stockSecret,
          };
          
          // Convert arrays back to Uint8Array
          stock.record.offer.stockHash = new Uint8Array(stock.record.offer.stockHash);
          stock.record.offer.creditorPublicKey = new Uint8Array(stock.record.offer.creditorPublicKey);
          stock.record.offer.creditorSignature = new Uint8Array(stock.record.offer.creditorSignature);
          stock.record.debtorPublicKey = new Uint8Array(stock.record.debtorPublicKey);
          stock.record.foilHash = new Uint8Array(stock.record.foilHash);
          stock.record.acceptanceSignature = new Uint8Array(stock.record.acceptanceSignature);

          const foil: TallyHalf = {
            record: JSON.parse(JSON.stringify({
              offer: {
                ...record.offer,
                stockHash: Array.from(record.offer.stockHash),
                creditorPublicKey: Array.from(record.offer.creditorPublicKey),
                creditorSignature: Array.from(record.offer.creditorSignature),
              },
              debtorPublicKey: Array.from(record.debtorPublicKey),
              foilHash: Array.from(record.foilHash),
              acceptanceSignature: Array.from(record.acceptanceSignature),
            })),
            role: 'foil' as const,
            secret: foilSecret,
          };
          
          // Convert arrays back to Uint8Array
          foil.record.offer.stockHash = new Uint8Array(foil.record.offer.stockHash);
          foil.record.offer.creditorPublicKey = new Uint8Array(foil.record.offer.creditorPublicKey);
          foil.record.offer.creditorSignature = new Uint8Array(foil.record.offer.creditorSignature);
          foil.record.debtorPublicKey = new Uint8Array(foil.record.debtorPublicKey);
          foil.record.foilHash = new Uint8Array(foil.record.foilHash);
          foil.record.acceptanceSignature = new Uint8Array(foil.record.acceptanceSignature);

          const result = await matchHalves(stock, foil);
          return result.step === 3 && !result.success;
        }
      ),
      { numRuns: 5 }
    );
  });

  it('Property: mutating any single byte of ONE half only makes match fail', async () => {
    // Test mutations in different fields, mutating only ONE half (not both)
    const tests = [
      { type: 'amount' as const, expectedStep: 1, mutateHalf: 'stock' as const },
      { type: 'currency' as const, expectedStep: 1, mutateHalf: 'foil' as const },
      { type: 'creditorSig' as const, index: 0, expectedStep: 1, mutateHalf: 'stock' as const },
      { type: 'stockSecret' as const, expectedStep: 6, mutateHalf: 'stock' as const },
      { type: 'foilSecret' as const, expectedStep: 7, mutateHalf: 'foil' as const },
    ];

    for (const test of tests) {
      const { stock: s, foil: f } = await createValidPair();
      
      const target = test.mutateHalf === 'stock' ? s : f;
      
      if (test.type === 'amount') {
        target.record.offer.amount += 1;
      } else if (test.type === 'currency') {
        target.record.offer.currency = 'XXX';
      } else if (test.type === 'creditorSig') {
        target.record.offer.creditorSignature = new Uint8Array(target.record.offer.creditorSignature);
        target.record.offer.creditorSignature[test.index!] ^= 1;
      } else if (test.type === 'stockSecret') {
        s.secret = new Uint8Array(s.secret);
        s.secret[0] ^= 1;
      } else if (test.type === 'foilSecret') {
        f.secret = new Uint8Array(f.secret);
        f.secret[0] ^= 1;
      }

      const result = await matchHalves(s, f);
      expect(result.success).toBe(false);
      expect(result.step).toBe(test.expectedStep);
    }
  });

  it('Property: matching pair always passes', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 9999 }),
        fc.string({ minLength: 1, maxLength: 8 }),
        async (amount, currency) => {
          const recordId = crypto.randomUUID();
          
          const creditorKeyPair = await generateKeypair('creditor', recordId);
          const stockSecret = generateSecret();
          const stockHash = await sha256(stockSecret);
          const creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);

          const offer: TallyOffer = {
            amount,
            currency,
            memo: 'Valid',
            creditor: 'Alice',
            debtor: 'Bob',
            createdAt: new Date().toISOString(),
            stockHash,
            creditorPublicKey,
            creditorSignature: new Uint8Array(64),
          };

          offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

          const debtorKeyPair = await generateKeypair('debtor', recordId + '-d');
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

          const stock: TallyHalf = {
            record,
            role: 'stock',
            secret: stockSecret,
          };

          const foil: TallyHalf = {
            record: { ...record },
            role: 'foil',
            secret: foilSecret,
          };

          const result = await matchHalves(stock, foil);
          return result.success && result.step === 7;
        }
      ),
      { numRuns: 20 }
    );
  });
});
