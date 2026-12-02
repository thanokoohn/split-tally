import { describe, it, expect } from 'vitest';
import { describeStick, STICK_WIDTH } from '../src/draw';
import type { TallyRecord } from '../src/record';
import {
  generateKeypair,
  generateSecret,
  sha256,
  signRecord,
  base64urlEncode,
} from '../src/crypto';

/** Build a valid signed TallyRecord */
async function makeRecord(overrides: Partial<TallyRecord> = {}): Promise<TallyRecord> {
  const { publicKey, privateKey } = await generateKeypair();
  const stockSecret = generateSecret();
  const foilSecret  = generateSecret();
  const stockHash   = base64urlEncode(await sha256(stockSecret));
  const foilHash    = base64urlEncode(await sha256(foilSecret));

  const base: TallyRecord = {
    amount: 1234, currency: 'GBP', memo: 'rent',
    creditor: 'Alice', debtor: 'Bob',
    createdAt: '2024-01-15T12:00:00.000Z',
    stockHash, foilHash, publicKey, signature: '',
    ...overrides,
  };
  base.signature = await signRecord(base, privateKey);
  return base;
}

/** Deep-equality for StickGeometry */
function geometryEqual(
  a: Awaited<ReturnType<typeof describeStick>>,
  b: Awaited<ReturnType<typeof describeStick>>
): boolean {
  if (a.seed.length !== b.seed.length) return false;
  for (let i = 0; i < a.seed.length; i++) {
    if (a.seed[i] !== b.seed[i]) return false;
  }
  return (
    JSON.stringify({ grainLines: a.grainLines, notches: a.notches, splitPath: a.splitPath }) ===
    JSON.stringify({ grainLines: b.grainLines, notches: b.notches, splitPath: b.splitPath })
  );
}

describe('draw', () => {
  it('P-E: describeStick called twice returns identical StickGeometry', async () => {
    const record = await makeRecord();
    const g1 = await describeStick(record);
    const g2 = await describeStick(record);
    expect(geometryEqual(g1, g2)).toBe(true);
  });

  it('P-E: determinism holds for multiple different amounts', async () => {
    for (const amount of [1, 42, 999, 1234, 9999]) {
      const record = await makeRecord({ amount });
      const g1 = await describeStick(record);
      const g2 = await describeStick(record);
      expect(geometryEqual(g1, g2)).toBe(true);
    }
  });

  it('different records produce different geometries', async () => {
    const r1 = await makeRecord({ amount: 100 });
    const r2 = await makeRecord({ amount: 200 });
    const g1 = await describeStick(r1);
    const g2 = await describeStick(r2);
    expect(geometryEqual(g1, g2)).toBe(false);
  });

  it('splitPath has 100 entries', async () => {
    const record = await makeRecord();
    const g = await describeStick(record);
    expect(g.splitPath.length).toBe(100);
  });

  it('grainLines count is between 12 and 18', async () => {
    const record = await makeRecord();
    const g = await describeStick(record);
    expect(g.grainLines.length).toBeGreaterThanOrEqual(12);
    expect(g.grainLines.length).toBeLessThanOrEqual(18);
  });

  it('notches sum to amount', async () => {
    const record = await makeRecord({ amount: 1234 });
    const g = await describeStick(record);
    const total = g.notches.reduce((sum, n) => sum + n.denomination, 0);
    expect(total).toBe(1234);
  });

  it('P-notch-fit: every notch x and x+width is within [0, STICK_WIDTH] for all amounts 1–9999', async () => {
    // Test a representative spread of amounts including the worst case (9999)
    const amounts = [1, 19, 20, 99, 100, 999, 1000, 1999, 9999];
    for (const amount of amounts) {
      const record = await makeRecord({ amount });
      const g = await describeStick(record);
      for (const notch of g.notches) {
        const left  = notch.x;
        const right = notch.x + notch.width;
        expect(left).toBeGreaterThanOrEqual(0);
        expect(right).toBeLessThanOrEqual(STICK_WIDTH);
      }
    }
  });
});
