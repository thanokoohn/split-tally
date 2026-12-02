// crypto.ts — Web Crypto API helpers for Split Tally

import { canonicalJSON } from './record';
import type { TallyRecord, TallyHalf } from './record';

const subtle = globalThis.crypto.subtle;

// ── Base64url helpers ──────────────────────────────────────────────────────

export function base64urlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function base64urlDecode(s: string): Uint8Array {
  const padded = s.replace(/-/g, '+').replace(/_/g, '/');
  const pad = (4 - (padded.length % 4)) % 4;
  const base64 = padded + '='.repeat(pad);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

// ── Core crypto operations ─────────────────────────────────────────────────

/**
 * Generate an ECDSA P-256 keypair for signing and verification.
 */
export async function generateKeypair(): Promise<{ publicKey: JsonWebKey; privateKey: CryptoKey }> {
  const { publicKey: pubCrypto, privateKey } = await subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,          // extractable
    ['sign', 'verify']
  );
  const publicKey = await subtle.exportKey('jwk', pubCrypto);
  return { publicKey, privateKey };
}

/**
 * Generate a random 32-byte secret.
 */
export function generateSecret(): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(32));
}

/**
 * SHA-256 hash of raw bytes.
 */
export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  const buf = await subtle.digest('SHA-256', bytes as unknown as ArrayBuffer);
  return new Uint8Array(buf);
}

/**
 * Sign a TallyRecord (over its canonical JSON) with the private key.
 * Returns a Base64url-encoded signature.
 */
export async function signRecord(record: TallyRecord, privateKey: CryptoKey): Promise<string> {
  const json = canonicalJSON(record);
  const bytes = new TextEncoder().encode(json);
  const sigBuf = await subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    bytes
  );
  return base64urlEncode(new Uint8Array(sigBuf));
}

/**
 * Verify a TallyHalf: imports the public key from the record and checks the
 * signature over the canonical JSON.
 */
export async function verifyHalf(half: TallyHalf): Promise<boolean> {
  try {
    const pubKey = await subtle.importKey(
      'jwk',
      half.record.publicKey,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const json = canonicalJSON(half.record);
    const bytes = new TextEncoder().encode(json);
    const sigBytes = base64urlDecode(half.record.signature);
    return await subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pubKey,
      sigBytes as unknown as ArrayBuffer,
      bytes as unknown as ArrayBuffer
    );
  } catch {
    return false;
  }
}

/**
 * SHA-256 hash of the canonical JSON — used as the drawing seed.
 */
export async function hashRecord(record: TallyRecord): Promise<Uint8Array> {
  const json = canonicalJSON(record);
  const bytes = new TextEncoder().encode(json);
  return sha256(bytes);
}
