/**
 * draw-adapter.ts — Adapter to generate v1-compatible stick geometry from v2 records
 * 
 * The v2 record shape is different from v1, but we want deterministic drawing:
 * - Same record → same wood grain, notches, split edge
 * - Different records → different visual appearance
 * 
 * Strategy: Hash the canonical offer + acceptance part to get a seed for the v1 PRNG.
 */

import type { TallyRecord as V1Record } from './record';
import type { TallyRecord as V2Record } from './record-v2';
import { canonicalOffer } from './record-v2';
import { sha256 } from './crypto-v2';

/**
 * Convert a v2 TallyRecord to a v1-compatible TallyRecord for drawing purposes.
 * The v1 drawing code expects certain fields that v2 structures differently.
 * 
 * Key insight: The v1 describeStick() function only uses record.amount and
 * the hash of the entire record for seeding the PRNG. We provide:
 * - amount (from offer)
 * - Other fields (from offer for display)
 * - Hash seed derived from SHA-256(canonicalOffer + acceptance parts)
 */
export async function adaptV2RecordForDrawing(v2Record: V2Record): Promise<V1Record> {
  // The v1 record structure expects these fields:
  return {
    amount: v2Record.offer.amount,
    currency: v2Record.offer.currency,
    memo: v2Record.offer.memo,
    creditor: v2Record.offer.creditor,
    debtor: v2Record.offer.debtor,
    createdAt: v2Record.offer.createdAt,
    // For v1 compatibility, convert Uint8Array hashes to Base64url strings
    stockHash: btoa(String.fromCharCode(...v2Record.offer.stockHash))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, ''),
    foilHash: btoa(String.fromCharCode(...v2Record.foilHash))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, ''),
    // The publicKey and signature fields are used by v1's hashRecord() to generate the seed.
    // We'll provide dummy values and override hashRecord() behavior via a custom hash function.
    publicKey: { kty: 'EC', crv: 'P-256', x: '', y: '' }, // Dummy JWK
    signature: '', // Dummy signature
  };
}

/**
 * Compute a deterministic hash seed for drawing from a v2 record.
 * This seed is used to initialize the PRNG for wood grain, split edge, etc.
 * 
 * The seed must be:
 * 1. Deterministic (same record → same seed)
 * 2. Unique (different records → different seeds with high probability)
 * 3. Include both offer and acceptance data
 * 
 * Strategy: SHA-256(canonicalOffer || debtorPublicKey || foilHash || acceptanceSignature)
 */
export async function computeV2DrawingSeed(v2Record: V2Record): Promise<Uint8Array> {
  const canonical = canonicalOffer(v2Record.offer);
  
  // Concatenate: canonicalOffer + debtorPublicKey + foilHash + acceptanceSignature
  const totalLength = canonical.length 
    + v2Record.debtorPublicKey.length 
    + v2Record.foilHash.length 
    + v2Record.acceptanceSignature.length;
  
  const combined = new Uint8Array(totalLength);
  let offset = 0;
  
  combined.set(canonical, offset);
  offset += canonical.length;
  
  combined.set(v2Record.debtorPublicKey, offset);
  offset += v2Record.debtorPublicKey.length;
  
  combined.set(v2Record.foilHash, offset);
  offset += v2Record.foilHash.length;
  
  combined.set(v2Record.acceptanceSignature, offset);
  
  return await sha256(combined);
}
