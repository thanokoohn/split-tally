import { describe, it, expect } from 'vitest';
import { encodeOfferURL, encodeAcceptanceURL, encodeHalfURL, parseFragment } from '../src/url-v2';
import type { TallyOffer, TallyAcceptance, TallyHalf, TallyRecord } from '../src/record-v2';

describe('url-v2', () => {
  const mockOffer: TallyOffer = {
    amount: 100,
    currency: 'USD',
    memo: 'Test offer',
    creditor: 'Alice',
    debtor: 'Bob',
    createdAt: '2024-01-01T00:00:00.000Z',
    stockHash: new Uint8Array(32).fill(1),
    creditorPublicKey: new Uint8Array(65).fill(3),
    creditorSignature: new Uint8Array(64).fill(4),
  };

  const mockAcceptance: TallyAcceptance = {
    offerHash: new Uint8Array(32).fill(6),
    debtorPublicKey: new Uint8Array(65).fill(7),
    foilHash: new Uint8Array(32).fill(2),
    acceptanceSignature: new Uint8Array(64).fill(8),
  };

  const mockRecord: TallyRecord = {
    offer: mockOffer,
    debtorPublicKey: new Uint8Array(65).fill(12),
    foilHash: new Uint8Array(32).fill(10),
    acceptanceSignature: new Uint8Array(64).fill(14),
  };

  const mockHalf: TallyHalf = {
    record: mockRecord,
    role: 'stock',
    secret: new Uint8Array(32).fill(15),
  };

  describe('encodeOfferURL', () => {
    it('should encode offer with o= prefix', async () => {
      const url = await encodeOfferURL(mockOffer);
      expect(url).toMatch(/^#o=/);
    });

    it('should roundtrip offer through URL encoding', async () => {
      const url = await encodeOfferURL(mockOffer);
      const parsed = await parseFragment(url);
      
      expect(parsed).not.toBeNull();
      expect(parsed!.type).toBe('offer');
      
      const decoded = parsed!.data as TallyOffer;
      expect(decoded.amount).toBe(mockOffer.amount);
      expect(decoded.currency).toBe(mockOffer.currency);
      expect(decoded.memo).toBe(mockOffer.memo);
    });
  });

  describe('encodeAcceptanceURL', () => {
    it('should encode acceptance with a= prefix', async () => {
      const url = await encodeAcceptanceURL(mockAcceptance);
      expect(url).toMatch(/^#a=/);
    });

    it('should roundtrip acceptance through URL encoding', async () => {
      const url = await encodeAcceptanceURL(mockAcceptance);
      const parsed = await parseFragment(url);
      
      expect(parsed).not.toBeNull();
      expect(parsed!.type).toBe('acceptance');
      
      const decoded = parsed!.data as TallyAcceptance;
      expect(Array.from(decoded.offerHash)).toEqual(Array.from(mockAcceptance.offerHash));
    });
  });

  describe('encodeHalfURL', () => {
    it('should encode half with h= prefix', async () => {
      const url = await encodeHalfURL(mockHalf);
      expect(url).toMatch(/^#h=/);
    });

    it('should roundtrip half through URL encoding', async () => {
      const url = await encodeHalfURL(mockHalf);
      const parsed = await parseFragment(url);
      
      expect(parsed).not.toBeNull();
      expect(parsed!.type).toBe('half');
      
      const decoded = parsed!.data as TallyHalf;
      expect(decoded.record.offer.amount).toBe(mockHalf.record.offer.amount);
      expect(decoded.role).toBe(mockHalf.role);
    });
  });

  describe('parseFragment', () => {
    it('should return null for invalid fragment', async () => {
      expect(await parseFragment('')).toBeNull();
      expect(await parseFragment('#')).toBeNull();
      expect(await parseFragment('#invalid')).toBeNull();
      expect(await parseFragment('#x=abc')).toBeNull();
    });

    it('should parse fragment with or without leading #', async () => {
      const url = await encodeOfferURL(mockOffer);
      const withHash = await parseFragment(url);
      const withoutHash = await parseFragment(url.slice(1));
      
      expect(withHash).not.toBeNull();
      expect(withoutHash).not.toBeNull();
      expect(withHash!.type).toBe(withoutHash!.type);
    });
  });
});
