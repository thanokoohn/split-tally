/**
 * Pending offers storage - survives tab close, 24h expiry
 * Indexed by recordId (UUID) and offerHash (SHA-256 of canonical signed offer)
 */

import type { TallyOffer } from './record-v2';
import { sha256 } from './crypto-v2';
import { encodeOffer, base64urlDecode } from './encoding';
import { openDB, STORE_PENDING_OFFERS } from './db';

const EXPIRY_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface PendingOffer {
  recordId: string; // UUID (no user text)
  offerHash: Uint8Array; // SHA-256(canonical signed offer)
  offer: TallyOffer;
  stockSecret: Uint8Array;
  createdAt: number; // timestamp
  accepted: boolean; // true after first acceptance
}

/**
 * Store pending offer under recordId (UUID) and index by offerHash
 */
export async function storePendingOffer(
  recordId: string,
  offer: TallyOffer,
  stockSecret: Uint8Array
): Promise<void> {
  // Compute offerHash (SHA-256 of canonical signed offer)
  const offerEncoded = await encodeOffer(offer);
  const offerBytes = base64urlDecode(offerEncoded);
  const offerHash = await sha256(offerBytes);
  
  const db = await openDB();
  
  const pending: PendingOffer = {
    recordId,
    offerHash,
    offer,
    stockSecret,
    createdAt: Date.now(),
    accepted: false,
  };
  
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PENDING_OFFERS, 'readwrite');
    const store = tx.objectStore(STORE_PENDING_OFFERS);
    const request = store.put(pending);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve();
  });
}

/**
 * Retrieve pending offer by recordId
 */
export async function retrievePendingOffer(recordId: string): Promise<PendingOffer | null> {
  const db = await openDB();
  
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PENDING_OFFERS, 'readonly');
    const store = tx.objectStore(STORE_PENDING_OFFERS);
    const request = store.get(recordId);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const pending = request.result as PendingOffer | undefined;
      
      if (!pending) {
        resolve(null);
        return;
      }
      
      // Check expiry
      const age = Date.now() - pending.createdAt;
      if (age > EXPIRY_MS) {
        // Delete expired offer
        const deleteTx = db.transaction(STORE_PENDING_OFFERS, 'readwrite');
        const deleteStore = deleteTx.objectStore(STORE_PENDING_OFFERS);
        deleteStore.delete(recordId);
        resolve(null);
        return;
      }
      
      resolve(pending);
    };
  });
}

/**
 * Retrieve pending offer by offerHash (for T7: creditor scans acceptance QR)
 */
export async function retrieveByOfferHash(offerHash: Uint8Array): Promise<PendingOffer | null> {
  const db = await openDB();
  
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PENDING_OFFERS, 'readonly');
    const store = tx.objectStore(STORE_PENDING_OFFERS);
    
    // IDB can't directly compare Uint8Arrays, so we get all and filter
    const request = store.getAll();
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const all = request.result as PendingOffer[];
      
      // Find matching offerHash
      const pending = all.find(p => {
        if (!p.offerHash || p.offerHash.length !== offerHash.length) return false;
        return p.offerHash.every((byte, i) => byte === offerHash[i]);
      });
      
      if (!pending) {
        resolve(null);
        return;
      }
      
      // Check expiry
      const age = Date.now() - pending.createdAt;
      if (age > EXPIRY_MS) {
        // Delete expired offer
        const deleteTx = db.transaction(STORE_PENDING_OFFERS, 'readwrite');
        const deleteStore = deleteTx.objectStore(STORE_PENDING_OFFERS);
        deleteStore.delete(pending.recordId);
        resolve(null);
        return;
      }
      
      resolve(pending);
    };
  });
}

/**
 * Mark offer as accepted (prevents double-acceptance)
 */
export async function markAccepted(recordId: string): Promise<void> {
  const db = await openDB();
  const pending = await retrievePendingOffer(recordId);
  
  if (!pending) {
    throw new Error('Offer not found');
  }
  
  if (pending.accepted) {
    throw new Error('Offer already accepted');
  }
  
  pending.accepted = true;
  
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PENDING_OFFERS, 'readwrite');
    const store = tx.objectStore(STORE_PENDING_OFFERS);
    const request = store.put(pending);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve();
  });
}

/**
 * Delete pending offer
 */
export async function deletePendingOffer(recordId: string): Promise<void> {
  const db = await openDB();
  
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PENDING_OFFERS, 'readwrite');
    const store = tx.objectStore(STORE_PENDING_OFFERS);
    const request = store.delete(recordId);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve();
  });
}
