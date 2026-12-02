import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { calcNotches, sumNotches } from '../src/notches';

describe('notches', () => {
  it('P-B: sumNotches(calcNotches(n)) === n for all integers 1–9999', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 9999 }), (n) => {
        expect(sumNotches(calcNotches(n))).toBe(n);
      }),
      { numRuns: 9999 }
    );
  });

  it('decomposes 1234 correctly', () => {
    const seq = calcNotches(1234);
    expect(seq).toEqual({ palms: 1, thumbs: 2, fingers: 1, barleycorns: 14 });
  });

  it('decomposes 9999 correctly', () => {
    const seq = calcNotches(9999);
    expect(seq).toEqual({ palms: 9, thumbs: 9, fingers: 4, barleycorns: 19 });
  });

  it('decomposes 1 correctly', () => {
    const seq = calcNotches(1);
    expect(seq).toEqual({ palms: 0, thumbs: 0, fingers: 0, barleycorns: 1 });
  });

  it('decomposes 1000 correctly', () => {
    const seq = calcNotches(1000);
    expect(seq).toEqual({ palms: 1, thumbs: 0, fingers: 0, barleycorns: 0 });
  });
});
