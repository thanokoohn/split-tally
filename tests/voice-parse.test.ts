/**
 * Part E - Speak the deal: parseDeal (pure sentence parser)
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { parseDeal, AMOUNT_PROBLEM } from '../src/voice-parse';

describe('parseDeal - English examples', () => {
  it('"I lent Bob 50 dollars for lunch"', () => {
    expect(parseDeal('I lent Bob 50 dollars for lunch', 'en-US')).toEqual({
      amount: 50, currency: 'USD', memo: 'lunch', debtor: 'Bob',
    });
  });

  it('"Bob owes me twenty five euros for tickets"', () => {
    expect(parseDeal('Bob owes me twenty five euros for tickets', 'en-US')).toEqual({
      amount: 25, currency: 'EUR', memo: 'tickets', debtor: 'Bob',
    });
  });

  it('"Alice lent Bob 12 pounds for pizza"', () => {
    expect(parseDeal('Alice lent Bob 12 pounds for pizza', 'en-US')).toEqual({
      amount: 12, currency: 'GBP', memo: 'pizza', creditor: 'Alice', debtor: 'Bob',
    });
  });

  it('"I borrowed 20 dollars from Alice for a taxi" marks the speaker as borrower', () => {
    expect(parseDeal('I borrowed 20 dollars from Alice for a taxi', 'en-US')).toEqual({
      amount: 20, currency: 'USD', memo: 'taxi', creditor: 'Alice', speakerBorrowed: true,
    });
  });
});

describe('parseDeal - English details', () => {
  it('leaves the nickname unchanged for "me" and "I"', () => {
    const lent = parseDeal('I lent Bob 50 dollars for lunch', 'en-US');
    expect(lent.creditor).toBeUndefined();
    const owes = parseDeal('Bob owes me 5 dollars', 'en-US');
    expect(owes.creditor).toBeUndefined();
    expect(owes.speakerBorrowed).toBeUndefined();
  });

  it('reads "Alice lent me ..." as the speaker borrowing', () => {
    const r = parseDeal('Alice lent me 8 euros for coffee', 'en-US');
    expect(r).toEqual({ amount: 8, currency: 'EUR', memo: 'coffee', creditor: 'Alice', speakerBorrowed: true });
  });

  it('reads "I owe Alice ..." as the speaker borrowing', () => {
    const r = parseDeal('I owe Alice 9 pounds', 'en-US');
    expect(r).toEqual({ amount: 9, currency: 'GBP', creditor: 'Alice', speakerBorrowed: true });
  });

  it('accepts "to Bob" after the amount', () => {
    expect(parseDeal('I lent 50 dollars to Bob for lunch', 'en-US')).toEqual({
      amount: 50, currency: 'USD', memo: 'lunch', debtor: 'Bob',
    });
  });

  it('maps every currency word', () => {
    const cur = (s: string) => parseDeal(`I lent Bob ${s}`, 'en-US').currency;
    expect(cur('1 dollar')).toBe('USD');
    expect(cur('2 euros')).toBe('EUR');
    expect(cur('3 pounds')).toBe('GBP');
    expect(cur('4000 won')).toBe('KRW');
    expect(cur('500 yen')).toBe('JPY');
    expect(cur('three shillings')).toBe('shilling');
    expect(cur('1 shilling')).toBe('shilling');
  });

  it('reads number words up to 9999', () => {
    const amt = (s: string) => parseDeal(`I lent Bob ${s} dollars`, 'en-US').amount;
    expect(amt('one')).toBe(1);
    expect(amt('nineteen')).toBe(19);
    expect(amt('twenty-five')).toBe(25);
    expect(amt('one hundred')).toBe(100);
    expect(amt('a hundred')).toBe(100);
    expect(amt('one hundred and five')).toBe(105);
    expect(amt('two thousand five hundred')).toBe(2500);
    expect(amt('nine thousand nine hundred ninety nine')).toBe(9999);
  });

  it('handles lower-case speech output, punctuation and a dollar sign', () => {
    expect(parseDeal('i lent bob $50 for lunch.', 'en-US')).toEqual({
      amount: 50, currency: 'USD', memo: 'lunch', debtor: 'Bob',
    });
  });

  it('strips an article from the memo', () => {
    expect(parseDeal('I lent Bob 5 dollars for the tickets', 'en-US').memo).toBe('tickets');
  });

  it('respects the field length limits', () => {
    const longMemo = 'x'.repeat(120);
    expect(parseDeal(`I lent Bob 5 dollars for ${longMemo}`, 'en-US').memo).toHaveLength(80);
    const longName = 'A'.repeat(31);
    expect(parseDeal(`I lent ${longName} 5 dollars for lunch`, 'en-US').debtor).toBeUndefined();
    const nameOk = 'A'.repeat(30);
    expect(parseDeal(`I lent ${nameOk} 5 dollars for lunch`, 'en-US').debtor).toBe(nameOk);
  });

  it('digits 1-9999 round-trip', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 9999 }), (n) => {
      const r = parseDeal(`I lent Bob ${n} dollars for lunch`, 'en-US');
      return r.amount === n && r.problem === undefined;
    }));
  });
});

describe('parseDeal - range', () => {
  it('"I lent Bob 50000 won for dinner" does not fill the amount and reports the range', () => {
    const r = parseDeal('I lent Bob 50000 won for dinner', 'en-US');
    expect(r.amount).toBeUndefined();
    expect(r.problem).toBe('Amount must be between 1 and 9999.');
    expect(r.problem).toBe(AMOUNT_PROBLEM);
  });

  it('rejects 0 and 10000, in digits and in words', () => {
    for (const s of ['0 dollars', '10000 dollars', 'zero dollars', 'ten thousand dollars']) {
      const r = parseDeal(`I lent Bob ${s}`, 'en-US');
      expect(r.amount).toBeUndefined();
      expect(r.problem).toBe(AMOUNT_PROBLEM);
    }
  });

  it('still fills the other recognised fields', () => {
    const r = parseDeal('I lent Bob 50000 won for dinner', 'en-US');
    expect(r.currency).toBe('KRW');
    expect(r.debtor).toBe('Bob');
    expect(r.memo).toBe('dinner');
  });
});

describe('parseDeal - Korean', () => {
  it('"밥에게 점심값으로 50달러 빌려줬어"', () => {
    expect(parseDeal('밥에게 점심값으로 50달러 빌려줬어', 'ko-KR')).toEqual({
      amount: 50, currency: 'USD', memo: '점심값', debtor: '밥',
    });
  });

  it('"민수한테 택시비 8000원 빌려줬어"', () => {
    expect(parseDeal('민수한테 택시비 8000원 빌려줬어', 'ko-KR')).toEqual({
      amount: 8000, currency: 'KRW', memo: '택시비', debtor: '민수',
    });
  });

  it('supports 천 and 백 number units', () => {
    const amt = (s: string) => parseDeal(`민수한테 택시비 ${s} 빌려줬어`, 'ko-KR').amount;
    expect(amt('팔천원')).toBe(8000);
    expect(amt('삼천오백원')).toBe(3500);
    expect(amt('5천원')).toBe(5000);
    expect(amt('이백 원')).toBe(200);
    expect(amt('오십 달러')).toBe(50);
    expect(amt('3,500원')).toBe(3500);
    expect(amt('9천9백9십9원')).toBe(9999);
  });

  it('flags amounts outside 1-9999', () => {
    const r = parseDeal('민수한테 택시비 5만원 빌려줬어', 'ko-KR');
    expect(r.amount).toBeUndefined();
    expect(r.problem).toBe(AMOUNT_PROBLEM);
    expect(r.debtor).toBe('민수');
  });

  it('is not fooled by a word that ends in a number character', () => {
    expect(parseDeal('공원에서 만난 민수한테 5000원 빌려줬어', 'ko-KR').amount).toBe(5000);
  });

  it('reads a speaker who borrowed', () => {
    expect(parseDeal('민수한테 5000원 빌렸어', 'ko-KR')).toEqual({
      amount: 5000, currency: 'KRW', creditor: '민수', speakerBorrowed: true,
    });
    expect(parseDeal('민수가 나한테 5000원 빌려줬어', 'ko-KR')).toEqual({
      amount: 5000, currency: 'KRW', creditor: '민수', speakerBorrowed: true,
    });
  });

  it('leaves the speaker nickname unchanged', () => {
    const r = parseDeal('내가 밥에게 점심값으로 50달러 빌려줬어', 'ko-KR');
    expect(r.creditor).toBeUndefined();
    expect(r.debtor).toBe('밥');
    expect(r.memo).toBe('점심값');
  });

  it('digits 1-9999 with 원 round-trip', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 9999 }), (n) => {
      const r = parseDeal(`민수한테 ${n}원 빌려줬어`, 'ko-KR');
      return r.amount === n && r.currency === 'KRW' && r.problem === undefined;
    }));
  });
});

describe('parseDeal - unrecognised input', () => {
  const nonsense: Array<[string, 'en-US' | 'ko-KR']> = [
    ['', 'en-US'],
    ['   ', 'en-US'],
    ['purple monkey dishwasher', 'en-US'],
    ['what time is it', 'en-US'],
    ['I lent Bob some money', 'en-US'],
    ['50 dollars', 'en-US'],
    ['I won 50 dollars', 'en-US'],
    ['안녕하세요', 'ko-KR'],
    ['밥에게 점심값으로 빌려줬어', 'ko-KR'],
    ['50달러', 'ko-KR'],
  ];

  for (const [text, lang] of nonsense) {
    it(`changes nothing for ${JSON.stringify(text)} (${lang})`, () => {
      const r = parseDeal(text, lang);
      expect(Object.keys(r)).toEqual(['problem']);
      expect(typeof r.problem).toBe('string');
      expect(r.problem!.length).toBeGreaterThan(0);
    });
  }

  it('never throws and never sets a field together with a non-range problem', () => {
    fc.assert(fc.property(fc.string(), fc.constantFrom('en-US' as const, 'ko-KR' as const), (s, lang) => {
      const r = parseDeal(s, lang);
      if (r.problem === undefined) return true;
      return r.problem === AMOUNT_PROBLEM || Object.keys(r).length === 1;
    }));
  });
});
