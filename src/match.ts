// match.ts — Five-step matching algorithm for two TallyHalf objects

import { canonicalJSON } from './record';
import type { TallyHalf } from './record';
import { verifyHalf, sha256, base64urlDecode } from './crypto';

export interface MatchResult {
  ok:          boolean;
  failedStep?: 1 | 2 | 3 | 4 | 5;
  message:     string;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Match two halves using the five-step algorithm.
 * Never throws — all errors are returned as MatchResult with ok: false.
 *
 * Steps:
 * 1. canonicalJSON equality
 * 2. publicKey equality
 * 3. signature validity on BOTH halves
 * 4. role pairing (one stock, one foil)
 * 5. secret–hash binding (each half's secret hashes to its role's hash in the record)
 */
export async function matchHalves(a: TallyHalf, b: TallyHalf): Promise<MatchResult> {
  try {
    // Step 1 — canonical JSON equality
    if (canonicalJSON(a.record) !== canonicalJSON(b.record)) {
      return { ok: false, failedStep: 1, message: 'Records differ' };
    }

    // Step 2 — public key equality
    if (JSON.stringify(a.record.publicKey) !== JSON.stringify(b.record.publicKey)) {
      return { ok: false, failedStep: 2, message: 'Public keys differ' };
    }

    // Step 3 — signature validity (both halves)
    const [aValid, bValid] = await Promise.all([verifyHalf(a), verifyHalf(b)]);
    if (!aValid) {
      return { ok: false, failedStep: 3, message: 'Signature invalid on first half' };
    }
    if (!bValid) {
      return { ok: false, failedStep: 3, message: 'Signature invalid on second half' };
    }

    // Step 4 — role pairing: must be exactly one stock and one foil
    const roles = new Set([a.role, b.role]);
    if (!roles.has('stock') || !roles.has('foil') || roles.size !== 2) {
      return { ok: false, failedStep: 4, message: 'Must have one stock and one foil' };
    }

    // Step 5 — secret–hash binding
    const aSecretBytes = base64urlDecode(a.secret);
    const aHashBytes   = await sha256(aSecretBytes);
    const aStoredHash  = base64urlDecode(a.record[`${a.role}Hash` as 'stockHash' | 'foilHash']);
    if (!bytesEqual(aHashBytes, aStoredHash)) {
      return { ok: false, failedStep: 5, message: 'Secret does not match hash for first half' };
    }

    const bSecretBytes = base64urlDecode(b.secret);
    const bHashBytes   = await sha256(bSecretBytes);
    const bStoredHash  = base64urlDecode(b.record[`${b.role}Hash` as 'stockHash' | 'foilHash']);
    if (!bytesEqual(bHashBytes, bStoredHash)) {
      return { ok: false, failedStep: 5, message: 'Secret does not match hash for second half' };
    }

    return { ok: true, message: 'All checks passed' };
  } catch (err) {
    return {
      ok: false,
      message: `Verification error: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
