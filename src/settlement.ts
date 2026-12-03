// settlement.ts - two-phone repayment: signing, verification and link encoding.
//
// Flow:
//   1. The creditor signs a proposal (#s=) with the creditor private key.
//   2. The debtor checks it against their own stored stick, signs the same message
//      (#c= confirmation carries both signatures).
//   3. The creditor opens the confirmation. Only when BOTH signatures verify does
//      the stick count as settled.
//
// Both parties sign canonicalSettlement(recordHash, amount, timestamp), where
// recordHash is the SHA-256 returned by computeV2DrawingSeed for the stick.
// The existing offer/acceptance/half encodings are not touched.

import type { TallyOffer, TallyRecord, TallySettlement } from './record-v2';
import { computeV2DrawingSeed } from './draw-adapter';
import {
  signSettlement,
  verifySettlementSignature,
  verifyOfferSignature,
  verifyAcceptanceSignature,
  importRawPublicKey,
} from './crypto-v2';
import { base64urlEncode, base64urlDecode } from './encoding';

// ── Types ──

/** A settlement that carries only the creditor signature (the #s= payload). */
export type SettlementProposal = Omit<TallySettlement, 'debtorSignature'>;

export type SettlementVerdict = { ok: true } | { ok: false; reason: string };

export type SettlementErrorCode = 'wrong-key' | 'invalid' | 'malformed';

export class SettlementError extends Error {
  readonly code: SettlementErrorCode;
  constructor(code: SettlementErrorCode, message: string) {
    super(message);
    this.name = 'SettlementError';
    this.code = code;
  }
}

/** Anything indexable as bytes. IndexedDB may hand back plain number arrays. */
export type ByteLike = ArrayLike<number>;

export interface RawRecord {
  offer: Omit<TallyOffer, 'creditorPublicKey' | 'stockHash' | 'creditorSignature'> & {
    creditorPublicKey: ByteLike;
    stockHash: ByteLike;
    creditorSignature: ByteLike;
  };
  debtorPublicKey: ByteLike;
  foilHash: ByteLike;
  acceptanceSignature: ByteLike;
}

export interface RawSettlement {
  timestamp: string;
  amount: number;
  recordHash: ByteLike;
  creditorSignature: ByteLike;
  debtorSignature: ByteLike;
}

// ── Messages shown to people ──

export const MSG_NO_CREDITOR_KEY =
  'This phone has no saved creditor key for this stick. It was probably cut before keys were saved, or the browser data was cleared, so it cannot be settled from here.';
export const MSG_NO_DEBTOR_KEY =
  'This phone has no saved debtor key for this stick. It was probably accepted before keys were saved, or the browser data was cleared, so it cannot sign a settlement.';
export const MSG_WRONG_KEY = 'The key saved on this phone does not belong to this stick, so it cannot sign.';

// ── Small helpers ──

const MAX_TIMESTAMP_LENGTH = 40;
const HASH_LENGTH = 32;
const SIGNATURE_LENGTH = 64;

function toBytes(b: ByteLike): Uint8Array {
  return Uint8Array.from(b);
}

export function bytesEqual(a: ByteLike, b: ByteLike): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function fail(reason: string): SettlementVerdict {
  return { ok: false, reason };
}

function validTimestamp(ts: unknown): ts is string {
  return typeof ts === 'string' && ts.length > 0 && ts.length <= MAX_TIMESTAMP_LENGTH && !Number.isNaN(Date.parse(ts));
}

/** Copy a stored or decoded record into plain Uint8Array fields and drop any settlement. */
export function normalizeRecord(raw: RawRecord): TallyRecord {
  return {
    offer: {
      amount: raw.offer.amount,
      currency: raw.offer.currency,
      memo: raw.offer.memo,
      creditor: raw.offer.creditor,
      debtor: raw.offer.debtor,
      createdAt: raw.offer.createdAt,
      creditorPublicKey: toBytes(raw.offer.creditorPublicKey),
      stockHash: toBytes(raw.offer.stockHash),
      creditorSignature: toBytes(raw.offer.creditorSignature),
    },
    debtorPublicKey: toBytes(raw.debtorPublicKey),
    foilHash: toBytes(raw.foilHash),
    acceptanceSignature: toBytes(raw.acceptanceSignature),
  };
}

export function normalizeSettlement(raw: RawSettlement): TallySettlement {
  return {
    timestamp: raw.timestamp,
    amount: raw.amount,
    recordHash: toBytes(raw.recordHash),
    creditorSignature: toBytes(raw.creditorSignature),
    debtorSignature: toBytes(raw.debtorSignature),
  };
}

/** recordHash for a stick: the SHA-256 returned by computeV2DrawingSeed. */
export async function computeRecordHash(record: RawRecord): Promise<Uint8Array> {
  return computeV2DrawingSeed(normalizeRecord(record));
}

// ── Key check ──

/**
 * True when the private key really is the counterpart of the public key.
 * Signs a random probe (not a settlement message) and verifies it.
 */
export async function keyMatchesPublicKey(privateKey: CryptoKey, publicKey: ByteLike): Promise<boolean> {
  try {
    const subtle = globalThis.crypto.subtle;
    const probe = globalThis.crypto.getRandomValues(new Uint8Array(32));
    const sig = await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, probe);
    const pub = await importRawPublicKey(toBytes(publicKey));
    return await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, sig, probe);
  } catch {
    return false;
  }
}

// ── Verification ──

/** Both original signatures on the stick must be valid before anything is settled. */
export async function verifyRecord(raw: RawRecord): Promise<SettlementVerdict> {
  const record = normalizeRecord(raw);
  if (!(await verifyOfferSignature(record.offer))) {
    return fail('The creditor signature on the stick is not valid.');
  }
  const accepted = await verifyAcceptanceSignature(
    record.offer,
    record.debtorPublicKey,
    record.foilHash,
    record.acceptanceSignature
  );
  if (!accepted) {
    return fail('The debtor acceptance on the stick is not valid.');
  }
  return { ok: true };
}

async function checkSettlement(
  raw: RawRecord,
  s: SettlementProposal,
  debtorSignature: ByteLike | null
): Promise<SettlementVerdict> {
  const record = normalizeRecord(raw);

  const recordCheck = await verifyRecord(record);
  if (!recordCheck.ok) return recordCheck;

  const expectedHash = await computeRecordHash(record);
  if (!bytesEqual(s.recordHash, expectedHash)) {
    return fail('This settlement belongs to a different stick.');
  }
  if (s.amount !== record.offer.amount) {
    return fail(`The settlement amount (${s.amount}) is not the amount on the stick (${record.offer.amount}).`);
  }
  if (!validTimestamp(s.timestamp)) {
    return fail('The settlement time is not valid.');
  }

  const creditorOk = await verifySettlementSignature(
    expectedHash,
    s.amount,
    s.timestamp,
    record.offer.creditorPublicKey,
    toBytes(s.creditorSignature)
  );
  if (!creditorOk) {
    return fail('The creditor signature on this settlement is not valid.');
  }

  if (debtorSignature !== null) {
    if (debtorSignature.length !== SIGNATURE_LENGTH) {
      return fail('The debtor has not signed this settlement.');
    }
    const debtorOk = await verifySettlementSignature(
      expectedHash,
      s.amount,
      s.timestamp,
      record.debtorPublicKey,
      toBytes(debtorSignature)
    );
    if (!debtorOk) {
      return fail('The debtor signature on this settlement is not valid.');
    }
  }

  return { ok: true };
}

/** Check a proposal: stick valid, same stick, same amount, creditor signature valid. */
export async function verifyProposal(record: RawRecord, proposal: SettlementProposal): Promise<SettlementVerdict> {
  return checkSettlement(record, proposal, null);
}

/** Check a full settlement. Both signatures must verify; one alone never passes. */
export async function verifySettlement(record: RawRecord, settlement: TallySettlement): Promise<SettlementVerdict> {
  return checkSettlement(record, settlement, settlement.debtorSignature);
}

// ── Signing ──

/** Creditor side: sign a proposal for the full amount on the stick. */
export async function createProposal(
  raw: RawRecord,
  creditorPrivateKey: CryptoKey,
  now: Date = new Date()
): Promise<SettlementProposal> {
  const record = normalizeRecord(raw);
  const recordCheck = await verifyRecord(record);
  if (!recordCheck.ok) throw new SettlementError('invalid', recordCheck.reason);

  const recordHash = await computeRecordHash(record);
  const amount = record.offer.amount;
  const timestamp = now.toISOString();

  let creditorSignature: Uint8Array;
  try {
    creditorSignature = await signSettlement(recordHash, amount, timestamp, creditorPrivateKey);
  } catch {
    throw new SettlementError('wrong-key', MSG_WRONG_KEY);
  }
  const ok = await verifySettlementSignature(
    recordHash,
    amount,
    timestamp,
    record.offer.creditorPublicKey,
    creditorSignature
  );
  if (!ok) throw new SettlementError('wrong-key', MSG_WRONG_KEY);

  return { recordHash, amount, timestamp, creditorSignature };
}

/** Debtor side: check the proposal against the stored stick, then countersign. */
export async function confirmProposal(
  raw: RawRecord,
  proposal: SettlementProposal,
  debtorPrivateKey: CryptoKey
): Promise<TallySettlement> {
  const record = normalizeRecord(raw);
  const verdict = await verifyProposal(record, proposal);
  if (!verdict.ok) throw new SettlementError('invalid', verdict.reason);

  const recordHash = toBytes(proposal.recordHash);
  let debtorSignature: Uint8Array;
  try {
    debtorSignature = await signSettlement(recordHash, proposal.amount, proposal.timestamp, debtorPrivateKey);
  } catch {
    throw new SettlementError('wrong-key', MSG_WRONG_KEY);
  }
  const ok = await verifySettlementSignature(
    recordHash,
    proposal.amount,
    proposal.timestamp,
    record.debtorPublicKey,
    debtorSignature
  );
  if (!ok) throw new SettlementError('wrong-key', MSG_WRONG_KEY);

  return {
    recordHash,
    amount: proposal.amount,
    timestamp: proposal.timestamp,
    creditorSignature: toBytes(proposal.creditorSignature),
    debtorSignature,
  };
}

// ── Link encoding (#s= and #c=) ──
// Layout: kind(1) | recordHash(32) | amount(2) | timestampLength(1) | timestamp | creditorSignature(64) [| debtorSignature(64)]
// Kind 0x53 'S' = proposal, 0x43 'C' = confirmation. A proposal cannot be read as a confirmation.

const KIND_PROPOSAL = 0x53;
const KIND_CONFIRMATION = 0x43;
const MALFORMED = 'This settlement link is damaged or incomplete.';

function pack(kind: number, p: SettlementProposal, debtorSignature: ByteLike | null): string {
  if (p.recordHash.length !== HASH_LENGTH) throw new SettlementError('malformed', MALFORMED);
  if (p.creditorSignature.length !== SIGNATURE_LENGTH) throw new SettlementError('malformed', MALFORMED);
  if (!Number.isInteger(p.amount) || p.amount < 1 || p.amount > 65535) throw new SettlementError('malformed', MALFORMED);
  if (debtorSignature !== null && debtorSignature.length !== SIGNATURE_LENGTH) {
    throw new SettlementError('malformed', MALFORMED);
  }
  const ts = new TextEncoder().encode(p.timestamp);
  if (ts.length === 0 || ts.length > MAX_TIMESTAMP_LENGTH) throw new SettlementError('malformed', MALFORMED);

  const total = 1 + HASH_LENGTH + 2 + 1 + ts.length + SIGNATURE_LENGTH + (debtorSignature ? SIGNATURE_LENGTH : 0);
  const buf = new Uint8Array(total);
  let o = 0;
  buf[o++] = kind;
  buf.set(p.recordHash, o);
  o += HASH_LENGTH;
  buf[o++] = (p.amount >> 8) & 0xff;
  buf[o++] = p.amount & 0xff;
  buf[o++] = ts.length;
  buf.set(ts, o);
  o += ts.length;
  buf.set(p.creditorSignature, o);
  o += SIGNATURE_LENGTH;
  if (debtorSignature) buf.set(toBytes(debtorSignature), o);
  return base64urlEncode(buf);
}

function unpack(encoded: string, kind: number, withDebtor: boolean): TallySettlement | (SettlementProposal & { debtorSignature: null }) {
  try {
    const bytes = base64urlDecode(encoded.trim());
    if (bytes.length < 1 + HASH_LENGTH + 2 + 1 || bytes[0] !== kind) throw new Error('kind');

    let o = 1;
    const recordHash = bytes.slice(o, o + HASH_LENGTH);
    o += HASH_LENGTH;
    const amount = (bytes[o] << 8) | bytes[o + 1];
    o += 2;
    const tsLength = bytes[o++];
    if (amount < 1 || tsLength === 0 || tsLength > MAX_TIMESTAMP_LENGTH) throw new Error('fields');

    const expected = o + tsLength + SIGNATURE_LENGTH + (withDebtor ? SIGNATURE_LENGTH : 0);
    if (bytes.length !== expected) throw new Error('length');

    const timestamp = new TextDecoder('utf-8', { fatal: true }).decode(bytes.slice(o, o + tsLength));
    o += tsLength;
    if (!validTimestamp(timestamp)) throw new Error('timestamp');

    const creditorSignature = bytes.slice(o, o + SIGNATURE_LENGTH);
    o += SIGNATURE_LENGTH;
    if (withDebtor) {
      const debtorSignature = bytes.slice(o, o + SIGNATURE_LENGTH);
      return { recordHash, amount, timestamp, creditorSignature, debtorSignature };
    }
    return { recordHash, amount, timestamp, creditorSignature, debtorSignature: null };
  } catch {
    throw new SettlementError('malformed', MALFORMED);
  }
}

export function encodeProposal(proposal: SettlementProposal): string {
  return pack(KIND_PROPOSAL, proposal, null);
}

export function decodeProposal(encoded: string): SettlementProposal {
  const d = unpack(encoded, KIND_PROPOSAL, false);
  return {
    recordHash: d.recordHash,
    amount: d.amount,
    timestamp: d.timestamp,
    creditorSignature: d.creditorSignature,
  };
}

export function encodeConfirmation(settlement: TallySettlement): string {
  return pack(KIND_CONFIRMATION, settlement, settlement.debtorSignature);
}

export function decodeConfirmation(encoded: string): TallySettlement {
  const d = unpack(encoded, KIND_CONFIRMATION, true);
  if (d.debtorSignature === null) throw new SettlementError('malformed', MALFORMED);
  return {
    recordHash: d.recordHash,
    amount: d.amount,
    timestamp: d.timestamp,
    creditorSignature: d.creditorSignature,
    debtorSignature: d.debtorSignature,
  };
}
