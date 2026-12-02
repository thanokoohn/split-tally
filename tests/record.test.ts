import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { encodeHalf, decodeHalf, canonicalJSON, DecodeError } from '../src/record';
import type { TallyHalf, TallyRecord } from '../src/record';

// ── Arbitrary generators ───────────────────────────────────────────────────

const arbString = (min = 1, max = 20) =>
  fc.string({ minLength: min, maxLength: max }).filter(s => s.length >= min);

const arbBase64url32 = (): fc.Arbitrary<string> =>
  // 32 bytes → 43 base64url chars
  fc.uint8Array({ minLength: 32, maxLength: 32 }).map(bytes => {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  });

const arbJsonWebKey = (): fc.Arbitrary<JsonWebKey> =>
  fc.record({
    kty: fc.constant('EC'),
    crv: fc.constant('P-256'),
    x:   arbString(10, 50),
    y:   arbString(10, 50),
  });

// Arbitrary base64url string (variable length, no fixed decoded-byte constraint)
const arbBase64urlStr = (): fc.Arbitrary<string> =>
  fc.uint8Array({ minLength: 10, maxLength: 72 }).map(bytes => {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  });

const arbTallyRecord = (): fc.Arbitrary<TallyRecord> =>
  fc.record({
    amount:    fc.integer({ min: 1, max: 9999 }),
    currency:  arbString(1, 8),
    memo:      arbString(1, 80),
    creditor:  arbString(1, 30),
    debtor:    arbString(1, 30),
    createdAt: fc.integer({ min: 0, max: 2000000000000 }).map(ms => new Date(ms).toISOString()),
    stockHash: arbBase64url32(),
    foilHash:  arbBase64url32(),
    publicKey: arbJsonWebKey(),
    signature: arbBase64urlStr(),
  });

const arbTallyHalf = (): fc.Arbitrary<TallyHalf> =>
  fc.record({
    record: arbTallyRecord(),
    role:   fc.oneof(fc.constant('stock' as const), fc.constant('foil' as const)),
    secret: arbBase64url32(),
  });

// ── Tests ──────────────────────────────────────────────────────────────────

describe('record — encode/decode', () => {
  it('P-A: decodeHalf(encodeHalf(h)) deep-equals h', () => {
    fc.assert(
      fc.property(arbTallyHalf(), (half) => {
        const encoded = encodeHalf(half);
        const decoded = decodeHalf(encoded);
        expect(decoded).toEqual(half);
      }),
      { numRuns: 100 }
    );
  });

  it('canonicalJSON excludes publicKey and signature', () => {
    fc.assert(
      fc.property(arbTallyRecord(), (record) => {
        const json = canonicalJSON(record);
        const parsed = JSON.parse(json);
        expect(parsed).not.toHaveProperty('publicKey');
        expect(parsed).not.toHaveProperty('signature');
        expect(parsed).toHaveProperty('amount', record.amount);
        expect(parsed).toHaveProperty('stockHash', record.stockHash);
        expect(parsed).toHaveProperty('foilHash',  record.foilHash);
      }),
      { numRuns: 100 }
    );
  });

  it('canonicalJSON has stable field order', () => {
    const record: TallyRecord = {
      amount: 100, currency: 'GBP', memo: 'test', creditor: 'Alice',
      debtor: 'Bob', createdAt: '2024-01-01T00:00:00.000Z',
      stockHash: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      foilHash:  'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
      publicKey: { kty: 'EC' }, signature: 'sig',
    };
    const json = canonicalJSON(record);
    expect(json).toBe(
      '{"amount":100,"currency":"GBP","memo":"test","creditor":"Alice","debtor":"Bob",' +
      '"createdAt":"2024-01-01T00:00:00.000Z",' +
      '"stockHash":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",' +
      '"foilHash":"BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB"}'
    );
  });
});

describe('decodeHalf — validation', () => {
  it('throws DecodeError for empty string', () => {
    expect(() => decodeHalf('')).toThrow(DecodeError);
  });

  it('throws DecodeError for non-base64url characters', () => {
    expect(() => decodeHalf('not valid!!')).toThrow(DecodeError);
  });

  it('throws DecodeError for valid base64url that is not JSON', () => {
    // base64url of "hello"
    expect(() => decodeHalf('aGVsbG8')).toThrow(DecodeError);
  });

  it('throws DecodeError when role is not stock or foil', () => {
    // Build a valid half, re-encode with tampered role
    const [validHalf] = fc.sample(arbTallyHalf(), 1);
    if (!validHalf) return;
    // Manually construct JSON with invalid role
    const tampered = { record: validHalf.record, role: '<script>alert(1)</script>', secret: validHalf.secret };
    const json = JSON.stringify(tampered);
    const bytes = new TextEncoder().encode(json);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    const frag = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(() => decodeHalf(frag)).toThrow(DecodeError);
  });

  it('throws DecodeError when amount is out of range', () => {
    fc.assert(
      fc.property(arbTallyHalf(), (half) => {
        const tampered = { ...half, record: { ...half.record, amount: 10000 } };
        const encoded = encodeHalf(tampered as TallyHalf);
        expect(() => decodeHalf(encoded)).toThrow(DecodeError);
      }),
      { numRuns: 20 }
    );
  });

  it('throws DecodeError when amount is a decimal', () => {
    fc.assert(
      fc.property(arbTallyHalf(), (half) => {
        // JSON allows fractional numbers; our validator must reject them
        const json = JSON.stringify({ record: { ...half.record, amount: 1.5 }, role: half.role, secret: half.secret });
        const bytes = new TextEncoder().encode(json);
        let binary = '';
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        const frag = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        expect(() => decodeHalf(frag)).toThrow(DecodeError);
      }),
      { numRuns: 20 }
    );
  });

  it('throws DecodeError when publicKey has private scalar (d)', () => {
    fc.assert(
      fc.property(arbTallyHalf(), (half) => {
        const badKey: JsonWebKey = { ...half.record.publicKey, d: 'privateScalar' };
        const tampered = { ...half, record: { ...half.record, publicKey: badKey } };
        const encoded = encodeHalf(tampered as TallyHalf);
        expect(() => decodeHalf(encoded)).toThrow(DecodeError);
      }),
      { numRuns: 20 }
    );
  });

  it('never puts role into innerHTML — role is a plain string value', () => {
    // This test ensures that after decoding, role is exactly 'stock' or 'foil'
    fc.assert(
      fc.property(arbTallyHalf(), (half) => {
        const decoded = decodeHalf(encodeHalf(half));
        expect(['stock', 'foil']).toContain(decoded.role);
      }),
      { numRuns: 100 }
    );
  });
});
