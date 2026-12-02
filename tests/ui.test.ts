import { describe, it, expect } from 'vitest';
import { encodeHalf, decodeHalf } from '../src/record';
import {
  generateKeypair,
  generateSecret,
  sha256,
  signRecord,
  base64urlEncode,
} from '../src/crypto';
import type { TallyRecord, TallyHalf } from '../src/record';

async function makeRealisticHalf(): Promise<TallyHalf> {
  const { publicKey, privateKey } = await generateKeypair();
  const stockSecret = generateSecret();
  const foilSecret  = generateSecret();
  const stockHash   = base64urlEncode(await sha256(stockSecret));
  const foilHash    = base64urlEncode(await sha256(foilSecret));

  const recordBase: TallyRecord = {
    amount: 500, currency: 'GBP', memo: 'Three months rent',
    creditor: 'Alice', debtor: 'Bob',
    createdAt: new Date().toISOString(),
    stockHash, foilHash, publicKey, signature: '',
  };
  const signature = await signRecord(recordBase, privateKey);
  const record: TallyRecord = { ...recordBase, signature };
  return { record, role: 'stock', secret: base64urlEncode(stockSecret) };
}

describe('UI smoke tests (no DOM)', () => {
  it('encodeHalf and decodeHalf round-trip a realistic record', async () => {
    const half = await makeRealisticHalf();
    const encoded = encodeHalf(half);
    const decoded = decodeHalf(encoded);
    expect(decoded.record.amount).toBe(500);
    expect(decoded.record.currency).toBe('GBP');
    expect(decoded.role).toBe('stock');
  });

  it('encoded half produces a URL-safe string', async () => {
    const half = await makeRealisticHalf();
    const encoded = encodeHalf(half);
    expect(encoded).not.toContain('+');
    expect(encoded).not.toContain('/');
    expect(encoded).not.toContain('=');
    expect(encoded).not.toContain(' ');
  });

  it('decoded half has all required fields', async () => {
    const half = await makeRealisticHalf();
    const decoded = decodeHalf(encodeHalf(half));
    expect(decoded).toHaveProperty('record');
    expect(decoded).toHaveProperty('role');
    expect(decoded).toHaveProperty('secret');
    expect(decoded.record).toHaveProperty('amount');
    expect(decoded.record).toHaveProperty('signature');
    expect(decoded.record).toHaveProperty('publicKey');
    expect(decoded.record).toHaveProperty('stockHash');
    expect(decoded.record).toHaveProperty('foilHash');
  });
});
