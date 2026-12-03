/**
 * Tests for draw-adapter.ts — v2 record to v1 drawing seed conversion
 */

import { describe, it, expect } from 'vitest';
import { computeV2DrawingSeed } from '../src/draw-adapter';
import { generateKeypair, signOffer, signAcceptance, generateSecret, sha256, exportRawPublicKey } from '../src/crypto-v2';
import type { TallyOffer, TallyRecord } from '../src/record-v2';
import 'fake-indexeddb/auto';

describe('draw-adapter', () => {
  async function createTestRecord(amount: number, memo: string): Promise<TallyRecord> {
    const recordId = crypto.randomUUID();
    
    // Creditor creates offer
    const creditorKeyPair = await generateKeypair('creditor', recordId);
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);

    const offer: TallyOffer = {
      amount,
      currency: 'USD',
      memo,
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

    return {
      offer,
      debtorPublicKey,
      foilHash,
      acceptanceSignature,
    };
  }

  it('same record produces same drawing seed', async () => {
    const record = await createTestRecord(100, 'Test memo');

    const seed1 = await computeV2DrawingSeed(record);
    const seed2 = await computeV2DrawingSeed(record);

    expect(seed1).toEqual(seed2);
  });

  it('different records produce different seeds', async () => {
    const record1 = await createTestRecord(100, 'First memo');
    const record2 = await createTestRecord(100, 'Second memo');

    const seed1 = await computeV2DrawingSeed(record1);
    const seed2 = await computeV2DrawingSeed(record2);

    expect(seed1).not.toEqual(seed2);
  });

  it('changing amount produces different seed', async () => {
    const record1 = await createTestRecord(100, 'Same memo');
    const record2 = await createTestRecord(101, 'Same memo');

    const seed1 = await computeV2DrawingSeed(record1);
    const seed2 = await computeV2DrawingSeed(record2);

    expect(seed1).not.toEqual(seed2);
  });

  it('seed includes acceptance data (not just offer)', async () => {
    const recordId = crypto.randomUUID();
    
    // Create same offer twice
    const creditorKeyPair = await generateKeypair('creditor', recordId);
    const stockSecret = generateSecret();
    const stockHash = await sha256(stockSecret);
    const creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);

    const offer: TallyOffer = {
      amount: 50,
      currency: 'EUR',
      memo: 'Test',
      creditor: 'C',
      debtor: 'D',
      createdAt: new Date().toISOString(),
      stockHash,
      creditorPublicKey,
      creditorSignature: new Uint8Array(64),
    };

    offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

    // Two different debtors accept the same offer
    const debtor1 = await generateKeypair('debtor', recordId + '-1');
    const foilSecret1 = generateSecret();
    const foilHash1 = await sha256(foilSecret1);
    const debtorPublicKey1 = await exportRawPublicKey(debtor1.publicKey);
    const acceptanceSig1 = await signAcceptance(offer, debtorPublicKey1, foilHash1, debtor1.privateKey);

    const debtor2 = await generateKeypair('debtor', recordId + '-2');
    const foilSecret2 = generateSecret();
    const foilHash2 = await sha256(foilSecret2);
    const debtorPublicKey2 = await exportRawPublicKey(debtor2.publicKey);
    const acceptanceSig2 = await signAcceptance(offer, debtorPublicKey2, foilHash2, debtor2.privateKey);

    const record1: TallyRecord = {
      offer,
      debtorPublicKey: debtorPublicKey1,
      foilHash: foilHash1,
      acceptanceSignature: acceptanceSig1,
    };

    const record2: TallyRecord = {
      offer,
      debtorPublicKey: debtorPublicKey2,
      foilHash: foilHash2,
      acceptanceSignature: acceptanceSig2,
    };

    const seed1 = await computeV2DrawingSeed(record1);
    const seed2 = await computeV2DrawingSeed(record2);

    // Different acceptances should produce different seeds
    expect(seed1).not.toEqual(seed2);
  });
});
