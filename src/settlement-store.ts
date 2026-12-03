/**
 * settlement-store.ts - find this phone's own stick and keep the settlement on it.
 *
 * No new store and no database version bump: the settlement is saved as an extra
 * `settlement` field on the existing stock-halves row (creditor) or debtor-halves row (debtor).
 * Private keys already live in the `keys` store under [role, recordId], where recordId is the
 * same recordId as the stock-halves / debtor-halves row.
 */

import { openDB, STORE_STOCK_HALVES, STORE_DEBTOR_HALVES } from './db';
import { sha256 } from './crypto-v2';
import type { TallyHalf, TallyRecord, TallySettlement } from './record-v2';
import {
  bytesEqual,
  computeRecordHash,
  normalizeRecord,
  normalizeSettlement,
  verifySettlement,
  type ByteLike,
  type RawRecord,
  type RawSettlement,
} from './settlement';

export type SettleRole = 'creditor' | 'debtor';

export interface LocalRecord {
  role: SettleRole;
  recordId: string;
  record: TallyRecord;
  recordHash: Uint8Array;
  settlement: TallySettlement | null;
}

interface StoredStock {
  recordId: string;
  half: { record: RawRecord; secret?: ByteLike };
  settlement?: RawSettlement;
}

interface StoredDebtor {
  recordId: string;
  offer: RawRecord['offer'];
  debtorPublicKey: ByteLike;
  foilHash?: ByteLike;
  foilSecret: ByteLike;
  acceptanceSignature: ByteLike;
  settlement?: RawSettlement;
}

function storeName(role: SettleRole): string {
  return role === 'creditor' ? STORE_STOCK_HALVES : STORE_DEBTOR_HALVES;
}

async function readAll(name: string): Promise<unknown[]> {
  const db = await openDB();
  return new Promise<unknown[]>((resolve, reject) => {
    const request = db.transaction(name, 'readonly').objectStore(name).getAll();
    request.onsuccess = () => resolve(request.result as unknown[]);
    request.onerror = () => reject(request.error);
  });
}

async function toLocal(role: SettleRole, row: unknown): Promise<LocalRecord> {
  let record: TallyRecord;
  let recordId: string;
  let rawSettlement: RawSettlement | undefined;

  if (role === 'creditor') {
    const r = row as StoredStock;
    recordId = r.recordId;
    record = normalizeRecord(r.half.record);
    rawSettlement = r.settlement;
  } else {
    const r = row as StoredDebtor;
    recordId = r.recordId;
    const foilHash = r.foilHash ? Uint8Array.from(r.foilHash) : await sha256(Uint8Array.from(r.foilSecret));
    record = normalizeRecord({
      offer: r.offer,
      debtorPublicKey: r.debtorPublicKey,
      foilHash,
      acceptanceSignature: r.acceptanceSignature,
    });
    rawSettlement = r.settlement;
  }

  return {
    role,
    recordId,
    record,
    recordHash: await computeRecordHash(record),
    settlement: rawSettlement ? normalizeSettlement(rawSettlement) : null,
  };
}

/** Every stick of this role stored on this phone. Unreadable rows are skipped. */
export async function listLocalRecords(role: SettleRole): Promise<LocalRecord[]> {
  const rows = await readAll(storeName(role));
  const out: LocalRecord[] = [];
  for (const row of rows) {
    try {
      out.push(await toLocal(role, row));
    } catch {
      // A damaged row must not hide the others.
    }
  }
  return out;
}

/** This phone's own copy of the stick with the given recordHash, or null. */
export async function findLocalRecord(role: SettleRole, recordHash: ByteLike): Promise<LocalRecord | null> {
  const all = await listLocalRecords(role);
  return all.find(item => bytesEqual(item.recordHash, recordHash)) ?? null;
}

/**
 * The half this phone holds for the stick with the given recordHash and role
 * (creditor = stock half, debtor = foil half), or null. Used to open Match on one exact stick.
 */
export async function findLocalHalf(role: SettleRole, recordHash: ByteLike): Promise<TallyHalf | null> {
  const rows = await readAll(storeName(role));
  for (const row of rows) {
    try {
      const local = await toLocal(role, row);
      if (!bytesEqual(local.recordHash, recordHash)) continue;
      if (role === 'creditor') {
        const secret = (row as StoredStock).half.secret;
        return { record: local.record, role: 'stock', secret: secret ? Uint8Array.from(secret) : new Uint8Array(0) };
      }
      return { record: local.record, role: 'foil', secret: Uint8Array.from((row as StoredDebtor).foilSecret) };
    } catch {
      // A damaged row must not hide the others.
    }
  }
  return null;
}

/** Save a settlement on the stored stick row. Existing fields are kept. */
export async function saveSettlement(role: SettleRole, recordId: string, settlement: TallySettlement): Promise<void> {
  const db = await openDB();
  const name = storeName(role);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(name, 'readwrite');
    const store = tx.objectStore(name);
    const getRequest = store.get(recordId);
    getRequest.onsuccess = () => {
      const row = getRequest.result as Record<string, unknown> | undefined;
      if (!row) {
        reject(new Error('The stored stick was not found on this phone.'));
        return;
      }
      store.put({
        ...row,
        settlement: {
          timestamp: settlement.timestamp,
          amount: settlement.amount,
          recordHash: Uint8Array.from(settlement.recordHash),
          creditorSignature: Uint8Array.from(settlement.creditorSignature),
          debtorSignature: Uint8Array.from(settlement.debtorSignature),
        },
      });
    };
    getRequest.onerror = () => reject(getRequest.error);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Saving the settlement was aborted.'));
  });
}

/**
 * The settlement stored for this stick on this phone, but only if both signatures verify
 * against the stick. A stored value that fails verification is ignored.
 */
export async function loadVerifiedSettlement(record: RawRecord): Promise<TallySettlement | null> {
  const plain = normalizeRecord(record);
  const hash = await computeRecordHash(plain);
  for (const role of ['creditor', 'debtor'] as const) {
    const local = await findLocalRecord(role, hash);
    if (local?.settlement) {
      const verdict = await verifySettlement(plain, local.settlement);
      if (verdict.ok) return local.settlement;
    }
  }
  return null;
}
