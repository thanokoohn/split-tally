// record-v2.ts — Two-party handshake data model for Split Tally v2

// ── Offer: creditor's proposal ──
export interface TallyOffer {
  amount: number; // 1–9999
  currency: string; // 1–8 chars
  memo: string; // 1–80 chars
  creditor: string; // nickname
  debtor: string; // nickname
  createdAt: string; // ISO-8601
  creditorPublicKey: Uint8Array; // ECDSA P-256 raw key (65 bytes uncompressed)
  stockHash: Uint8Array; // SHA-256(stockSecret) — 32 bytes
  creditorSignature: Uint8Array; // ECDSA signature (64 bytes P1363)
}

// ── Acceptance: debtor's countersignature ──
export interface TallyAcceptance {
  offerHash: Uint8Array; // SHA-256(canonicalOffer) — 32 bytes
  debtorPublicKey: Uint8Array; // ECDSA P-256 raw key (65 bytes)
  foilHash: Uint8Array; // SHA-256(foilSecret) — 32 bytes
  acceptanceSignature: Uint8Array; // ECDSA signature (64 bytes)
}

// ── Full acceptance data (used during signing, before hashing offer) ──
export interface TallyAcceptanceData {
  offer: TallyOffer; // Full offer (for signature verification)
  debtorPublicKey: Uint8Array;
  foilHash: Uint8Array;
  acceptanceSignature: Uint8Array;
}

// ── Complete record after acceptance ──
export interface TallyRecord {
  offer: TallyOffer;
  debtorPublicKey: Uint8Array;
  foilHash: Uint8Array;
  acceptanceSignature: Uint8Array;
  settlement?: TallySettlement;
}

// ── Settlement: dual signatures ──
export interface TallySettlement {
  timestamp: string; // ISO-8601
  amount: number; // agreed settlement amount
  recordHash: Uint8Array; // SHA-256(canonical record) — 32 bytes
  creditorSignature: Uint8Array; // signature over (recordHash + amount + timestamp)
  debtorSignature: Uint8Array; // signature over same message
}

// ── Half: one side's view of the complete stick ──
export interface TallyHalf {
  record: TallyRecord;
  role: 'stock' | 'foil';
  secret: Uint8Array; // 32-byte secret for this role ONLY
}

// ── Canonical message format helpers ──

const VERSION = 0x01;
const DOMAIN_OFFER = new TextEncoder().encode('OFR\x00'); // 0x4F465200
const DOMAIN_ACCEPTANCE = new TextEncoder().encode('ACC\x00'); // 0x41434300
const DOMAIN_SETTLEMENT = new TextEncoder().encode('SET\x00'); // 0x53455400

/**
 * Write a length-prefixed field to a buffer.
 * Format: [2-byte length] [data]
 * Returns new offset.
 */
function writeField(buf: Uint8Array, offset: number, data: Uint8Array | string | number): number {
  let bytes: Uint8Array;

  if (typeof data === 'string') {
    bytes = new TextEncoder().encode(data);
  } else if (typeof data === 'number') {
    bytes = new TextEncoder().encode(data.toString());
  } else {
    bytes = data;
  }

  // Write 2-byte length (big-endian)
  buf[offset] = (bytes.length >> 8) & 0xff;
  buf[offset + 1] = bytes.length & 0xff;

  // Write data
  buf.set(bytes, offset + 2);

  return offset + 2 + bytes.length;
}

/**
 * Canonical offer message for signing.
 * Format: [version] [domain "OFR\x00"] [length-prefixed fields]
 * Fields: amount, currency, memo, creditor, debtor, createdAt, creditorPublicKey, stockHash
 */
export function canonicalOffer(offer: TallyOffer): Uint8Array {
  const buf = new Uint8Array(2048); // scratch buffer
  let offset = 0;

  // Version byte
  buf[offset++] = VERSION;

  // Domain tag
  buf.set(DOMAIN_OFFER, offset);
  offset += DOMAIN_OFFER.length;

  // Length-prefixed fields
  offset = writeField(buf, offset, offer.amount);
  offset = writeField(buf, offset, offer.currency);
  offset = writeField(buf, offset, offer.memo);
  offset = writeField(buf, offset, offer.creditor);
  offset = writeField(buf, offset, offer.debtor);
  offset = writeField(buf, offset, offer.createdAt);
  offset = writeField(buf, offset, offer.creditorPublicKey);
  offset = writeField(buf, offset, offer.stockHash);

  return buf.slice(0, offset);
}

/**
 * Canonical acceptance message for signing.
 * Format: [version] [domain "ACC\x00"] [canonicalOffer] [creditorSignature] [debtorPublicKey] [foilHash]
 * This ensures acceptance covers the entire signed offer including the creditor signature.
 */
export function canonicalAcceptance(
  offer: TallyOffer,
  debtorPublicKey: Uint8Array,
  foilHash: Uint8Array
): Uint8Array {
  const buf = new Uint8Array(4096); // larger buffer
  let offset = 0;

  // Version byte
  buf[offset++] = VERSION;

  // Domain tag
  buf.set(DOMAIN_ACCEPTANCE, offset);
  offset += DOMAIN_ACCEPTANCE.length;

  // Canonical offer (without version/domain, since we already added them)
  const offerCanonical = canonicalOffer(offer);
  // Skip version + domain from offer canonical (1 + 4 = 5 bytes)
  buf.set(offerCanonical.slice(5), offset);
  offset += offerCanonical.length - 5;

  // Creditor signature (covers offer)
  offset = writeField(buf, offset, offer.creditorSignature);

  // Debtor public key
  offset = writeField(buf, offset, debtorPublicKey);

  // Foil hash
  offset = writeField(buf, offset, foilHash);

  return buf.slice(0, offset);
}

/**
 * Canonical settlement message for signing.
 * Format: [version] [domain "SET\x00"] [recordHash] [amount] [timestamp]
 */
export function canonicalSettlement(
  recordHash: Uint8Array,
  amount: number,
  timestamp: string
): Uint8Array {
  const buf = new Uint8Array(1024);
  let offset = 0;

  // Version byte
  buf[offset++] = VERSION;

  // Domain tag
  buf.set(DOMAIN_SETTLEMENT, offset);
  offset += DOMAIN_SETTLEMENT.length;

  // Length-prefixed fields
  offset = writeField(buf, offset, recordHash);
  offset = writeField(buf, offset, amount);
  offset = writeField(buf, offset, timestamp);

  return buf.slice(0, offset);
}
