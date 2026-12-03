/**
 * Match algorithm v2 - 7-step verification
 * Pure functions, no DOM, no IndexedDB
 */

import type { TallyHalf } from './record-v2';
import { verifyOfferSignature, verifyAcceptanceSignature, sha256 } from './crypto-v2';
import { canonicalOffer } from './record-v2';

export interface MatchResult {
  success: boolean;
  step: number;
  reason: string;
}

/**
 * Match two halves using 7-step verification:
 * 1. Offer part equality (canonical offer + creditor signature)
 * 2. Creditor signature validity (both halves)
 * 3. Acceptance signature validity (both halves)
 * 4. Acceptance part equality (debtorPublicKey + foilHash + acceptanceSignature)
 * 5. Role pairing (stock + foil)
 * 6. Stock secret–hash binding
 * 7. Foil secret–hash binding
 */
export async function matchHalves(a: TallyHalf, b: TallyHalf): Promise<MatchResult> {
  // Step 1: Offer part equality (canonical offer + creditor signature)
  const hashA = await computeRecordHash(a);
  const hashB = await computeRecordHash(b);
  
  if (!arraysEqual(hashA, hashB)) {
    return {
      success: false,
      step: 1,
      reason: 'Offer hash mismatch — the offer records do not match'
    };
  }

  // Also check creditorSignature equality
  if (!arraysEqual(a.record.offer.creditorSignature, b.record.offer.creditorSignature)) {
    return {
      success: false,
      step: 1,
      reason: 'Creditor signature mismatch — different signatures on same offer'
    };
  }

  // Step 2: Creditor signature validity (both halves)
  const creditorValidA = await verifyOfferSignature(a.record.offer);
  const creditorValidB = await verifyOfferSignature(b.record.offer);
  
  if (!creditorValidA || !creditorValidB) {
    return {
      success: false,
      step: 2,
      reason: 'Creditor signature invalid — offer signature verification failed'
    };
  }

  // Step 3: Acceptance signature validity (both halves)
  const acceptanceValidA = await verifyAcceptanceSignature(
    a.record.offer,
    a.record.debtorPublicKey,
    a.record.foilHash,
    a.record.acceptanceSignature
  );
  
  const acceptanceValidB = await verifyAcceptanceSignature(
    b.record.offer,
    b.record.debtorPublicKey,
    b.record.foilHash,
    b.record.acceptanceSignature
  );
  
  if (!acceptanceValidA || !acceptanceValidB) {
    return {
      success: false,
      step: 3,
      reason: 'Acceptance signature invalid — debtor signature verification failed'
    };
  }

  // Step 4: Acceptance part equality (debtorPublicKey + foilHash + acceptanceSignature)
  if (!arraysEqual(a.record.debtorPublicKey, b.record.debtorPublicKey)) {
    return {
      success: false,
      step: 4,
      reason: 'Debtor public key mismatch — different debtors accepted'
    };
  }

  if (!arraysEqual(a.record.foilHash, b.record.foilHash)) {
    return {
      success: false,
      step: 4,
      reason: 'Foil hash mismatch — different foil secrets'
    };
  }

  if (!arraysEqual(a.record.acceptanceSignature, b.record.acceptanceSignature)) {
    return {
      success: false,
      step: 4,
      reason: 'Acceptance signature mismatch — different acceptance signatures'
    };
  }

  // Step 5: Role pairing (one stock, one foil)
  const hasStock = a.role === 'stock' || b.role === 'stock';
  const hasFoil = a.role === 'foil' || b.role === 'foil';
  const bothDifferent = a.role !== b.role;
  
  if (!hasStock || !hasFoil || !bothDifferent) {
    return {
      success: false,
      step: 5,
      reason: 'Role mismatch — need one stock and one foil half'
    };
  }

  // Identify which is stock and which is foil
  const stock = a.role === 'stock' ? a : b;
  const foil = a.role === 'foil' ? a : b;

  // Step 6: Stock secret–hash binding (check against stock half's own record)
  const stockSecretHash = await sha256(stock.secret);
  const expectedStockHash = stock.record.offer.stockHash;
  
  if (!arraysEqual(stockSecretHash, expectedStockHash)) {
    return {
      success: false,
      step: 6,
      reason: 'Stock secret mismatch — secret does not hash to stockHash'
    };
  }

  // Step 7: Foil secret–hash binding (use record that step 4 proved equal)
  const foilSecretHash = await sha256(foil.secret);
  const expectedFoilHash = foil.record.foilHash;
  
  if (!arraysEqual(foilSecretHash, expectedFoilHash)) {
    return {
      success: false,
      step: 7,
      reason: 'Foil secret mismatch — secret does not hash to foilHash'
    };
  }

  // All steps passed
  return {
    success: true,
    step: 7,
    reason: 'Match verified — all checks passed'
  };
}

/**
 * Compute record hash (SHA-256 of canonical offer)
 */
async function computeRecordHash(half: TallyHalf): Promise<Uint8Array> {
  const canonical = canonicalOffer(half.record.offer);
  return await sha256(canonical);
}

/**
 * Compare two Uint8Arrays for equality
 */
function arraysEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  return a.every((byte, i) => byte === b[i]);
}
