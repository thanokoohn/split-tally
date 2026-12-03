/**
 * Shared IndexedDB module - single database with all object stores
 * Database: 'split-tally' v1
 * Stores: keys, pending-offers, debtor-halves, stock-halves
 */

const DB_NAME = 'split-tally';
const DB_VERSION = 1;

export const STORE_KEYS = 'keys';
export const STORE_PENDING_OFFERS = 'pending-offers';
export const STORE_DEBTOR_HALVES = 'debtor-halves';
export const STORE_STOCK_HALVES = 'stock-halves';

let dbPromise: Promise<IDBDatabase> | null = null;

/**
 * Open the shared database with all stores
 */
export function openDB(): Promise<IDBDatabase> {
  // Return cached promise if already opening/opened
  if (dbPromise) {
    return dbPromise;
  }

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    
    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      
      // Create all stores in one place
      
      // Keys store: { keyType, recordId, privateKey }
      if (!db.objectStoreNames.contains(STORE_KEYS)) {
        db.createObjectStore(STORE_KEYS, { keyPath: ['keyType', 'recordId'] });
      }
      
      // Pending offers store: { recordId, offerHash, offer, stockSecret, createdAt, accepted }
      if (!db.objectStoreNames.contains(STORE_PENDING_OFFERS)) {
        const pendingStore = db.createObjectStore(STORE_PENDING_OFFERS, { keyPath: 'recordId' });
        pendingStore.createIndex('offerHash', 'offerHash', { unique: false });
        pendingStore.createIndex('createdAt', 'createdAt', { unique: false });
      }
      
      // Debtor halves store: { recordId, foilSecret, offer, debtorPublicKey, acceptanceSignature, createdAt }
      if (!db.objectStoreNames.contains(STORE_DEBTOR_HALVES)) {
        db.createObjectStore(STORE_DEBTOR_HALVES, { keyPath: 'recordId' });
      }
      
      // Stock halves store: { recordId, half, createdAt }
      if (!db.objectStoreNames.contains(STORE_STOCK_HALVES)) {
        db.createObjectStore(STORE_STOCK_HALVES, { keyPath: 'recordId' });
      }
    };
  });

  return dbPromise;
}

/**
 * Reset the database promise (for testing)
 */
export function resetDB(): void {
  dbPromise = null;
}
