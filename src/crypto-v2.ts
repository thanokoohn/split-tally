// crypto-v2.ts — Web Crypto with non-extractable keys for Split Tally v2

import { canonicalOffer, canonicalAcceptance, canonicalSettlement, type TallyOffer } from './record-v2';
import { openDB, STORE_KEYS } from './db';

const subtle = globalThis.crypto.subtle;

// ── Helper to ensure plain ArrayBuffer for Web Crypto API ──

/**
 * Copy Uint8Array into a fresh ArrayBuffer-backed Uint8Array.
 * Web Crypto API can be strict about ArrayBuffer vs ArrayBufferLike.
 */
function toArrayBuffer(data: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(data.length);
  new Uint8Array(buffer).set(data);
  return buffer;
}

// ── IndexedDB key storage ──

export async function storePrivateKey(role: 'creditor' | 'debtor', recordId: string, key: CryptoKey): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_KEYS, 'readwrite');
    const store = tx.objectStore(STORE_KEYS);
    const request = store.put({ keyType: role, recordId, privateKey: key });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve();
  });
}

export async function retrievePrivateKey(role: 'creditor' | 'debtor', recordId: string): Promise<CryptoKey | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_KEYS, 'readonly');
    const store = tx.objectStore(STORE_KEYS);
    const request = store.get([role, recordId]);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const result = request.result;
      resolve(result ? result.privateKey : null);
    };
  });
}

// ── Keypair generation ──

/**
 * Generate ECDSA P-256 keypair (non-extractable).
 * Store private key in IndexedDB unless skipStorage is true.
 * @param skipStorage - If true, do not write to IndexedDB (for demos/tests)
 */
export async function generateKeypair(
  role: 'creditor' | 'debtor',
  recordId: string,
  skipStorage: boolean = false
): Promise<CryptoKeyPair> {
  const keyPair = await subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    false, // NON-EXTRACTABLE
    ['sign', 'verify']
  );

  if (!skipStorage) {
    await storePrivateKey(role, recordId, keyPair.privateKey);
  }

  return keyPair;
}

// ── Public key import/export ──

/**
 * Export public key as raw 65-byte uncompressed point (0x04 || x || y).
 */
export async function exportRawPublicKey(key: CryptoKey): Promise<Uint8Array> {
  const exported = await subtle.exportKey('raw', key);
  return new Uint8Array(exported);
}

/**
 * Import raw public key from 65-byte uncompressed point.
 */
export async function importRawPublicKey(bytes: Uint8Array): Promise<CryptoKey> {
  return await subtle.importKey(
    'raw',
    toArrayBuffer(bytes),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify']
  );
}

// ── Offer signing/verification ──

/**
 * Sign offer with creditor private key.
 * Returns 64-byte ECDSA signature (P1363 format: r || s).
 */
export async function signOffer(offer: TallyOffer, privateKey: CryptoKey): Promise<Uint8Array> {
  const canonical = canonicalOffer(offer);
  const sigBuf = await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, toArrayBuffer(canonical));
  return new Uint8Array(sigBuf);
}

/**
 * Verify offer signature.
 */
export async function verifyOfferSignature(offer: TallyOffer): Promise<boolean> {
  try {
    const pubKey = await importRawPublicKey(offer.creditorPublicKey);
    const canonical = canonicalOffer(offer);
    return await subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pubKey,
      toArrayBuffer(offer.creditorSignature),
      toArrayBuffer(canonical)
    );
  } catch {
    return false;
  }
}

// ── Acceptance signing/verification ──

/**
 * Sign acceptance with debtor private key.
 * Acceptance message covers: canonicalOffer + creditorSignature + debtorPublicKey + foilHash.
 */
export async function signAcceptance(
  offer: TallyOffer,
  debtorPublicKey: Uint8Array,
  foilHash: Uint8Array,
  privateKey: CryptoKey
): Promise<Uint8Array> {
  const canonical = canonicalAcceptance(offer, debtorPublicKey, foilHash);
  const sigBuf = await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, toArrayBuffer(canonical));
  return new Uint8Array(sigBuf);
}

/**
 * Verify acceptance signature.
 */
export async function verifyAcceptanceSignature(
  offer: TallyOffer,
  debtorPublicKey: Uint8Array,
  foilHash: Uint8Array,
  acceptanceSignature: Uint8Array
): Promise<boolean> {
  try {
    const pubKey = await importRawPublicKey(debtorPublicKey);
    const canonical = canonicalAcceptance(offer, debtorPublicKey, foilHash);
    return await subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pubKey,
      toArrayBuffer(acceptanceSignature),
      toArrayBuffer(canonical)
    );
  } catch {
    return false;
  }
}

// ── Settlement signing/verification ──

/**
 * Sign settlement message with private key.
 */
export async function signSettlement(
  recordHash: Uint8Array,
  amount: number,
  timestamp: string,
  privateKey: CryptoKey
): Promise<Uint8Array> {
  const canonical = canonicalSettlement(recordHash, amount, timestamp);
  const sigBuf = await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, toArrayBuffer(canonical));
  return new Uint8Array(sigBuf);
}

/**
 * Verify settlement signature.
 */
export async function verifySettlementSignature(
  recordHash: Uint8Array,
  amount: number,
  timestamp: string,
  publicKey: Uint8Array,
  signature: Uint8Array
): Promise<boolean> {
  try {
    const pubKey = await importRawPublicKey(publicKey);
    const canonical = canonicalSettlement(recordHash, amount, timestamp);
    return await subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pubKey,
      toArrayBuffer(signature),
      toArrayBuffer(canonical)
    );
  } catch {
    return false;
  }
}

// ── Helpers ──

/**
 * SHA-256 hash.
 */
export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  const buf = await subtle.digest('SHA-256', toArrayBuffer(bytes));
  return new Uint8Array(buf);
}

/**
 * Generate random 32-byte secret.
 */
export function generateSecret(): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(32));
}
