import { describe, it, expect } from 'vitest';
import {
  generateKeypair,
  generateSecret,
  sha256,
  signRecord,
  verifyHalf,
  base64urlEncode,
  base64urlDecode,
} from '../src/crypto';
import type { TallyRecord, TallyHalf } from '../src/record';

/** Build a minimal valid record after signing */
async function makeSignedHalf(overrides: Partial<TallyRecord> = {}): Promise<{ half: TallyHalf; privateKey: CryptoKey }> {
  const { publicKey, privateKey } = await generateKeypair();
  const stockSecret = generateSecret();
  const foilSecret  = generateSecret();
  const stockHash   = base64urlEncode(await sha256(stockSecret));
  const foilHash    = base64urlEncode(await sha256(foilSecret));

  // Build the record (signature placeholder, overrides first so we can override fields)
  const baseRecord: TallyRecord = {
    amount:    100,
    currency:  'GBP',
    memo:      'Test debt',
    creditor:  'Alice',
    debtor:    'Bob',
    createdAt: new Date().toISOString(),
    stockHash,
    foilHash,
    publicKey,
    signature: '',
    ...overrides,
  };

  const signature = await signRecord(baseRecord, privateKey);
  const record: TallyRecord = { ...baseRecord, signature };

  const half: TallyHalf = {
    record,
    role:   'stock',
    secret: base64urlEncode(stockSecret),
  };

  return { half, privateKey };
}

describe('crypto', () => {
  it('a freshly signed record verifies as true', async () => {
    const { half } = await makeSignedHalf();
    expect(await verifyHalf(half)).toBe(true);
  });

  it('mutating amount makes verifyHalf return false', async () => {
    const { half } = await makeSignedHalf();
    const tampered: TallyHalf = {
      ...half,
      record: { ...half.record, amount: half.record.amount + 1 },
    };
    expect(await verifyHalf(tampered)).toBe(false);
  });

  it('mutating memo makes verifyHalf return false', async () => {
    const { half } = await makeSignedHalf();
    const tampered: TallyHalf = {
      ...half,
      record: { ...half.record, memo: 'tampered memo' },
    };
    expect(await verifyHalf(tampered)).toBe(false);
  });

  it('SHA-256(stockSecret) equals stockHash stored in record', async () => {
    const { publicKey, privateKey } = await generateKeypair();
    const stockSecret = generateSecret();
    const foilSecret  = generateSecret();
    const stockHash   = base64urlEncode(await sha256(stockSecret));
    const foilHash    = base64urlEncode(await sha256(foilSecret));

    const record: TallyRecord = {
      amount: 50, currency: 'USD', memo: 'hash test',
      creditor: 'C', debtor: 'D',
      createdAt: new Date().toISOString(),
      stockHash, foilHash, publicKey, signature: '',
    };
    record.signature = await signRecord(record, privateKey);

    // Recompute hash from the secret and compare
    const recomputed = base64urlEncode(await sha256(stockSecret));
    expect(recomputed).toBe(stockHash);
  });

  it('base64urlEncode and base64urlDecode are inverse', () => {
    const bytes = new Uint8Array(32);
    for (let i = 0; i < 32; i++) bytes[i] = i;
    const encoded = base64urlEncode(bytes);
    expect(encoded).not.toContain('+');
    expect(encoded).not.toContain('/');
    expect(encoded).not.toContain('=');
    const decoded = base64urlDecode(encoded);
    expect(decoded).toEqual(bytes);
  });

  it('flipping a bit in signature makes verifyHalf return false', async () => {
    const { half } = await makeSignedHalf();
    const sigBytes = base64urlDecode(half.record.signature);
    sigBytes[0] ^= 0x01;
    const tampered: TallyHalf = {
      ...half,
      record: { ...half.record, signature: base64urlEncode(sigBytes) },
    };
    expect(await verifyHalf(tampered)).toBe(false);
  });
});
