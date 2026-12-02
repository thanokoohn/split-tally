import { describe, it, expect } from 'vitest';
import { matchHalves } from '../src/match';
import {
  generateKeypair,
  generateSecret,
  sha256,
  signRecord,
  base64urlEncode,
  base64urlDecode,
} from '../src/crypto';
import type { TallyRecord, TallyHalf } from '../src/record';

/** Build a valid matching pair of halves */
async function makeValidPair(): Promise<{ stock: TallyHalf; foil: TallyHalf }> {
  const { publicKey, privateKey } = await generateKeypair();
  const stockSecret = generateSecret();
  const foilSecret  = generateSecret();
  const stockHash   = base64urlEncode(await sha256(stockSecret));
  const foilHash    = base64urlEncode(await sha256(foilSecret));

  const recordBase: TallyRecord = {
    amount: 1234, currency: 'GBP', memo: 'rent', creditor: 'Alice', debtor: 'Bob',
    createdAt: '2024-01-15T12:00:00.000Z',
    stockHash, foilHash, publicKey, signature: '',
  };
  const signature = await signRecord(recordBase, privateKey);
  const record: TallyRecord = { ...recordBase, signature };

  const stock: TallyHalf = { record, role: 'stock', secret: base64urlEncode(stockSecret) };
  const foil:  TallyHalf = { record, role: 'foil',  secret: base64urlEncode(foilSecret)  };
  return { stock, foil };
}

describe('matchHalves', () => {
  it('a valid pair matches successfully', async () => {
    const { stock, foil } = await makeValidPair();
    const result = await matchHalves(stock, foil);
    expect(result.ok).toBe(true);
  });

  // ── P-C mutations ────────────────────────────────────────────────────────

  it('P-C: changing amount causes step 1 fail', async () => {
    const { stock, foil } = await makeValidPair();
    const tampered: TallyHalf = {
      ...stock,
      record: { ...stock.record, amount: stock.record.amount + 1 },
    };
    const result = await matchHalves(tampered, foil);
    expect(result.ok).toBe(false);
    expect(result.failedStep).toBe(1);
  });

  it('P-C: flipping a bit in signature causes step 3 fail', async () => {
    const { stock, foil } = await makeValidPair();
    const sigBytes = base64urlDecode(stock.record.signature);
    sigBytes[0] ^= 0x01;
    const tampered: TallyHalf = {
      ...stock,
      record: { ...stock.record, signature: base64urlEncode(sigBytes) },
    };
    const result = await matchHalves(tampered, foil);
    expect(result.ok).toBe(false);
    expect(result.failedStep).toBe(3);
  });

  it('P-C: changing memo causes step 1 fail (after canonicalJSON changes)', async () => {
    const { stock, foil } = await makeValidPair();
    const tampered: TallyHalf = {
      ...stock,
      record: { ...stock.record, memo: 'tampered memo' },
    };
    const result = await matchHalves(tampered, foil);
    expect(result.ok).toBe(false);
    // memo is in canonical JSON so step 1 fires
    expect(result.failedStep).toBe(1);
  });

  it('P-C: swapping publicKey causes step 2 or step 3 fail', async () => {
    const { stock, foil } = await makeValidPair();
    const { publicKey: otherKey } = await generateKeypair();
    const tampered: TallyHalf = {
      ...stock,
      record: { ...stock.record, publicKey: otherKey },
    };
    const result = await matchHalves(tampered, foil);
    expect(result.ok).toBe(false);
    // step 2 fires because public keys differ between the two halves
    expect(result.failedStep).toBeLessThanOrEqual(3);
  });

  it('P-C: changing stockHash causes step 1 fail (hash is in canonical JSON)', async () => {
    const { stock, foil } = await makeValidPair();
    const tampered: TallyHalf = {
      ...stock,
      record: { ...stock.record, stockHash: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' },
    };
    const result = await matchHalves(tampered, foil);
    expect(result.ok).toBe(false);
    expect(result.failedStep).toBe(1);
  });

  it('P-C: changing foilHash causes step 1 fail', async () => {
    const { stock, foil } = await makeValidPair();
    const tampered: TallyHalf = {
      ...stock,
      record: { ...stock.record, foilHash: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' },
    };
    const result = await matchHalves(tampered, foil);
    expect(result.ok).toBe(false);
    expect(result.failedStep).toBe(1);
  });

  // ── P-D: halves from different sticks never match ────────────────────────

  it('P-D: halves from two different records never match', async () => {
    const pair1 = await makeValidPair();
    const pair2 = await makeValidPair();
    const result = await matchHalves(pair1.stock, pair2.foil);
    expect(result.ok).toBe(false);
  });

  // ── P-F: role-flip attack ────────────────────────────────────────────────

  it('P-F: copying foil and setting role=stock fails at step 4', async () => {
    const { stock, foil } = await makeValidPair();
    // Both halves from the same record but both claim to be "stock"
    const roleCopy: TallyHalf = { ...foil, role: 'stock' };
    const result = await matchHalves(stock, roleCopy);
    expect(result.ok).toBe(false);
    // step 4 fires: two stocks, no foil
    expect(result.failedStep).toBe(4);
  });

  it('P-F: copying stock and setting role=foil fails at step 4', async () => {
    const { stock, foil } = await makeValidPair();
    const roleCopy: TallyHalf = { ...stock, role: 'foil' };
    const result = await matchHalves(roleCopy, foil);
    expect(result.ok).toBe(false);
    expect(result.failedStep).toBe(4);
  });

  it('step 5 catches mismatched secret even if roles look right', async () => {
    // Use foil half but swap in the stock secret — same record, roles correct (stock+foil),
    // but foilSecret won't hash to foilHash
    const { stock, foil } = await makeValidPair();
    const badFoil: TallyHalf = { ...foil, secret: stock.secret };
    const result = await matchHalves(stock, badFoil);
    expect(result.ok).toBe(false);
    expect(result.failedStep).toBe(5);
  });
});
