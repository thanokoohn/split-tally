/**
 * Settlement tests: two keypairs, signing, verification and link size
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  generateKeypair,
  signOffer,
  signAcceptance,
  signSettlement,
  generateSecret,
  sha256,
  exportRawPublicKey,
} from '../src/crypto-v2';
import type { TallyOffer, TallyRecord, TallySettlement } from '../src/record-v2';
import {
  SettlementError,
  computeRecordHash,
  confirmProposal,
  createProposal,
  decodeConfirmation,
  decodeProposal,
  encodeConfirmation,
  encodeProposal,
  keyMatchesPublicKey,
  verifyProposal,
  verifySettlement,
} from '../src/settlement';

async function makeStick(amount = 50) {
  const creditor = await generateKeypair('creditor', 'c', true);
  const debtor = await generateKeypair('debtor', 'd', true);

  const stockSecret = generateSecret();
  const foilSecret = generateSecret();

  const offer: TallyOffer = {
    amount,
    currency: 'USD',
    memo: 'Lunch split',
    creditor: 'Alice',
    debtor: 'Bob',
    createdAt: '2026-10-15T12:00:00.000Z',
    stockHash: await sha256(stockSecret),
    creditorPublicKey: await exportRawPublicKey(creditor.publicKey),
    creditorSignature: new Uint8Array(64),
  };
  offer.creditorSignature = await signOffer(offer, creditor.privateKey);

  const debtorPublicKey = await exportRawPublicKey(debtor.publicKey);
  const foilHash = await sha256(foilSecret);
  const record: TallyRecord = {
    offer,
    debtorPublicKey,
    foilHash,
    acceptanceSignature: await signAcceptance(offer, debtorPublicKey, foilHash, debtor.privateKey),
  };

  return { record, creditor, debtor };
}

describe('settlement: full flow with two keypairs', () => {
  it('creditor proposes, debtor confirms, both signatures verify', async () => {
    const { record, creditor, debtor } = await makeStick();

    const proposal = await createProposal(record, creditor.privateKey);
    const sent = decodeProposal(encodeProposal(proposal));
    expect(await verifyProposal(record, sent)).toEqual({ ok: true });

    const settlement = await confirmProposal(record, sent, debtor.privateKey);
    const received = decodeConfirmation(encodeConfirmation(settlement));
    expect(await verifySettlement(record, received)).toEqual({ ok: true });
    expect(received.amount).toBe(50);
  });

  it('recordHash is the SHA-256 returned by computeV2DrawingSeed', async () => {
    const { record, creditor } = await makeStick();
    const { computeV2DrawingSeed } = await import('../src/draw-adapter');
    const proposal = await createProposal(record, creditor.privateKey);
    expect(Array.from(proposal.recordHash)).toEqual(Array.from(await computeV2DrawingSeed(record)));
    expect(Array.from(await computeRecordHash(record))).toEqual(Array.from(proposal.recordHash));
  });

  it('keyMatchesPublicKey tells the right key from the wrong one', async () => {
    const { record, creditor, debtor } = await makeStick();
    expect(await keyMatchesPublicKey(creditor.privateKey, record.offer.creditorPublicKey)).toBe(true);
    expect(await keyMatchesPublicKey(debtor.privateKey, record.offer.creditorPublicKey)).toBe(false);
  });
});

describe('settlement: changed amount fails', () => {
  it('a proposal with a changed amount is rejected', async () => {
    const { record, creditor } = await makeStick();
    const proposal = await createProposal(record, creditor.privateKey);
    const verdict = await verifyProposal(record, { ...proposal, amount: proposal.amount + 1 });
    expect(verdict.ok).toBe(false);
  });

  it('a confirmation with a changed amount is rejected', async () => {
    const { record, creditor, debtor } = await makeStick();
    const settlement = await confirmProposal(record, await createProposal(record, creditor.privateKey), debtor.privateKey);
    const verdict = await verifySettlement(record, { ...settlement, amount: settlement.amount - 1 });
    expect(verdict.ok).toBe(false);
  });

  it('both parties signing a different amount does not settle the stick', async () => {
    const { record, creditor, debtor } = await makeStick();
    const recordHash = await computeRecordHash(record);
    const timestamp = new Date().toISOString();
    const forged: TallySettlement = {
      recordHash,
      amount: 49,
      timestamp,
      creditorSignature: await signSettlement(recordHash, 49, timestamp, creditor.privateKey),
      debtorSignature: await signSettlement(recordHash, 49, timestamp, debtor.privateKey),
    };
    expect((await verifySettlement(record, forged)).ok).toBe(false);
  });

  it('a stick whose amount was edited cannot be settled', async () => {
    const { record, creditor } = await makeStick();
    const edited: TallyRecord = { ...record, offer: { ...record.offer, amount: 500 } };
    await expect(createProposal(edited, creditor.privateKey)).rejects.toBeInstanceOf(SettlementError);
  });
});

describe('settlement: wrong key fails', () => {
  it('the debtor key cannot sign the creditor proposal', async () => {
    const { record, debtor } = await makeStick();
    await expect(createProposal(record, debtor.privateKey)).rejects.toMatchObject({ code: 'wrong-key' });
  });

  it('a stranger key cannot sign the creditor proposal', async () => {
    const { record } = await makeStick();
    const stranger = await generateKeypair('creditor', 'x', true);
    await expect(createProposal(record, stranger.privateKey)).rejects.toMatchObject({ code: 'wrong-key' });
  });

  it('the creditor key cannot countersign as the debtor', async () => {
    const { record, creditor } = await makeStick();
    const proposal = await createProposal(record, creditor.privateKey);
    await expect(confirmProposal(record, proposal, creditor.privateKey)).rejects.toMatchObject({ code: 'wrong-key' });
  });

  it('a proposal signed by a stranger does not verify', async () => {
    const { record } = await makeStick();
    const stranger = await generateKeypair('creditor', 'x', true);
    const recordHash = await computeRecordHash(record);
    const timestamp = new Date().toISOString();
    const forged = {
      recordHash,
      amount: record.offer.amount,
      timestamp,
      creditorSignature: await signSettlement(recordHash, record.offer.amount, timestamp, stranger.privateKey),
    };
    expect((await verifyProposal(record, forged)).ok).toBe(false);
  });

  it('a confirmation with a stranger debtor signature does not verify', async () => {
    const { record, creditor, debtor } = await makeStick();
    const stranger = await generateKeypair('debtor', 'x', true);
    const settlement = await confirmProposal(record, await createProposal(record, creditor.privateKey), debtor.privateKey);
    const forged: TallySettlement = {
      ...settlement,
      debtorSignature: await signSettlement(settlement.recordHash, settlement.amount, settlement.timestamp, stranger.privateKey),
    };
    expect((await verifySettlement(record, forged)).ok).toBe(false);
  });

  it('a settlement for another stick does not verify', async () => {
    const one = await makeStick();
    const two = await makeStick();
    const settlement = await confirmProposal(one.record, await createProposal(one.record, one.creditor.privateKey), one.debtor.privateKey);
    expect((await verifySettlement(two.record, settlement)).ok).toBe(false);
  });
});

describe('settlement: one signature is never enough', () => {
  it('a proposal without the debtor signature is not settled', async () => {
    const { record, creditor } = await makeStick();
    const proposal = await createProposal(record, creditor.privateKey);

    const unsigned: TallySettlement = { ...proposal, debtorSignature: new Uint8Array(64) };
    expect((await verifySettlement(record, unsigned)).ok).toBe(false);

    const missing = { ...proposal, debtorSignature: new Uint8Array(0) };
    expect((await verifySettlement(record, missing)).ok).toBe(false);
  });

  it('a proposal link cannot be read as a confirmation, and the reverse', async () => {
    const { record, creditor, debtor } = await makeStick();
    const proposal = await createProposal(record, creditor.privateKey);
    const settlement = await confirmProposal(record, proposal, debtor.privateKey);

    expect(() => decodeConfirmation(encodeProposal(proposal))).toThrow(SettlementError);
    expect(() => decodeProposal(encodeConfirmation(settlement))).toThrow(SettlementError);
  });

  it('garbage links are rejected, not crashed on', () => {
    for (const text of ['', 'abc', '!!!!', 'AAAA', 'U'.repeat(300)]) {
      expect(() => decodeProposal(text)).toThrow(SettlementError);
      expect(() => decodeConfirmation(text)).toThrow(SettlementError);
    }
  });
});

describe('settlement: QR payload size', () => {
  it('proposal and confirmation links stay under 800 characters', async () => {
    const { record, creditor, debtor } = await makeStick(9999);
    const proposal = await createProposal(record, creditor.privateKey);
    const settlement = await confirmProposal(record, proposal, debtor.privateKey);

    const base = 'https://some-long-account-name.github.io/split-tally/';
    const proposalUrl = `${base}#s=${encodeProposal(proposal)}`;
    const confirmationUrl = `${base}#c=${encodeConfirmation(settlement)}`;

    expect(proposalUrl.length).toBeLessThan(800);
    expect(confirmationUrl.length).toBeLessThan(800);
  });
});

describe('settlement: property tests', () => {
  it('flipping any bit of a confirmation never yields a valid settlement', async () => {
    const { record, creditor, debtor } = await makeStick();
    const settlement = await confirmProposal(record, await createProposal(record, creditor.privateKey), debtor.privateKey);
    const bytes = Uint8Array.from(
      atob(encodeConfirmation(settlement).replace(/-/g, '+').replace(/_/g, '/')),
      c => c.charCodeAt(0)
    );

    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: bytes.length * 8 - 1 }), async bit => {
        const copy = bytes.slice();
        copy[bit >> 3] ^= 1 << (bit & 7);
        const encoded = btoa(String.fromCharCode(...copy)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        try {
          const decoded = decodeConfirmation(encoded);
          return !(await verifySettlement(record, decoded)).ok;
        } catch (err) {
          return err instanceof SettlementError;
        }
      }),
      { numRuns: 30 }
    );
  });
});
