// encoding.ts — Compact binary encoding for Split Tally v2 QR payloads

import type { TallyOffer, TallyAcceptance, TallyAcceptanceData, TallyHalf } from './record-v2';
import { sha256 } from './crypto-v2';

// ── Binary format helpers ──

function writeUint16(buf: Uint8Array, offset: number, value: number): number {
  buf[offset] = (value >> 8) & 0xff;
  buf[offset + 1] = value & 0xff;
  return offset + 2;
}

function readUint16(buf: Uint8Array, offset: number): [number, number] {
  const value = (buf[offset] << 8) | buf[offset + 1];
  return [value, offset + 2];
}

function writeString(buf: Uint8Array, offset: number, str: string): number {
  const bytes = new TextEncoder().encode(str);
  offset = writeUint16(buf, offset, bytes.length);
  buf.set(bytes, offset);
  return offset + bytes.length;
}

function readString(buf: Uint8Array, offset: number): [string, number] {
  const [length, newOffset] = readUint16(buf, offset);
  const bytes = buf.slice(newOffset, newOffset + length);
  const str = new TextDecoder().decode(bytes);
  return [str, newOffset + length];
}

function writeBytes(buf: Uint8Array, offset: number, bytes: Uint8Array): number {
  offset = writeUint16(buf, offset, bytes.length);
  buf.set(bytes, offset);
  return offset + bytes.length;
}

function readBytes(buf: Uint8Array, offset: number): [Uint8Array, number] {
  const [length, newOffset] = readUint16(buf, offset);
  const bytes = buf.slice(newOffset, newOffset + length);
  return [bytes, newOffset + length];
}

// ── Compression helpers ──

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  // Convert to plain ArrayBuffer for Blob constructor
  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  const stream = new Blob([buffer]).stream().pipeThrough(new CompressionStream('deflate'));
  const compressed = await new Response(stream).arrayBuffer();
  return new Uint8Array(compressed);
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  // Convert to plain ArrayBuffer for Blob constructor
  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('deflate'));
  const decompressed = await new Response(stream).arrayBuffer();
  return new Uint8Array(decompressed);
}

function base64urlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64urlDecode(s: string): Uint8Array {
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

// Export for URL encoding
export { base64urlEncode, base64urlDecode };

// ── Offer encoding ──

export async function encodeOffer(offer: TallyOffer): Promise<string> {
  // Safety check: amount must be integer in valid range for uint16
  if (!Number.isInteger(offer.amount) || offer.amount < 0 || offer.amount > 65535) {
    throw new Error(`Invalid offer amount: ${offer.amount} (must be integer 0-65535)`);
  }

  const buf = new Uint8Array(2048);
  let offset = 0;

  // Write fields in order
  offset = writeUint16(buf, offset, offer.amount);
  offset = writeString(buf, offset, offer.currency);
  offset = writeString(buf, offset, offer.memo);
  offset = writeString(buf, offset, offer.creditor);
  offset = writeString(buf, offset, offer.debtor);
  offset = writeString(buf, offset, offer.createdAt);
  offset = writeBytes(buf, offset, offer.creditorPublicKey);
  offset = writeBytes(buf, offset, offer.stockHash);
  offset = writeBytes(buf, offset, offer.creditorSignature);

  const payload = buf.slice(0, offset);

  // Try compression
  const compressed = await deflate(payload);

  // Use compression only if it saves at least 10 bytes
  if (compressed.length + 1 < payload.length - 10) {
    const result = new Uint8Array(1 + compressed.length);
    result[0] = 0x01; // flag: compressed
    result.set(compressed, 1);
    return base64urlEncode(result);
  } else {
    const result = new Uint8Array(1 + payload.length);
    result[0] = 0x00; // flag: uncompressed
    result.set(payload, 1);
    return base64urlEncode(result);
  }
}

export async function decodeOffer(encoded: string): Promise<TallyOffer> {
  const data = base64urlDecode(encoded);
  const flag = data[0];
  let payload: Uint8Array;

  if (flag === 0x01) {
    // Compressed
    payload = await inflate(data.slice(1));
  } else {
    // Uncompressed
    payload = data.slice(1);
  }

  let offset = 0;
  const [amount, o1] = readUint16(payload, offset);
  offset = o1;
  const [currency, o2] = readString(payload, offset);
  offset = o2;
  const [memo, o3] = readString(payload, offset);
  offset = o3;
  const [creditor, o4] = readString(payload, offset);
  offset = o4;
  const [debtor, o5] = readString(payload, offset);
  offset = o5;
  const [createdAt, o6] = readString(payload, offset);
  offset = o6;
  const [creditorPublicKey, o7] = readBytes(payload, offset);
  offset = o7;
  const [stockHash, o8] = readBytes(payload, offset);
  offset = o8;
  const [creditorSignature, o9] = readBytes(payload, offset);
  offset = o9;

  return {
    amount,
    currency,
    memo,
    creditor,
    debtor,
    createdAt,
    creditorPublicKey,
    stockHash,
    creditorSignature,
  };
}

// ── Acceptance encoding ──
// Acceptance QR carries only: offerHash (32), debtorPublicKey (65), foilHash (32), acceptanceSignature (64)
// Fixed size: 194 bytes (1 flag + 32 + 65 + 32 + 64), no compression (random bytes don't compress)

export async function encodeAcceptance(acceptance: TallyAcceptance): Promise<string> {
  const buf = new Uint8Array(194);
  let offset = 0;

  buf[offset++] = 0x00; // flag: no compression (random bytes)

  // Fixed-size fields (no length prefixes needed)
  buf.set(acceptance.offerHash, offset);
  offset += 32;
  buf.set(acceptance.debtorPublicKey, offset);
  offset += 65;
  buf.set(acceptance.foilHash, offset);
  offset += 32;
  buf.set(acceptance.acceptanceSignature, offset);

  return base64urlEncode(buf);
}

/**
 * Encode acceptance from full data (with offer) by computing offerHash
 */
export async function encodeAcceptanceFromData(acceptance: TallyAcceptanceData): Promise<string> {
  // Compute offerHash from the full offer
  const offerEncoded = await encodeOffer(acceptance.offer);
  const offerBytes = base64urlDecode(offerEncoded);
  const offerHash = await sha256(offerBytes);

  // Build TallyAcceptance with hash
  const acceptanceWithHash: TallyAcceptance = {
    offerHash,
    debtorPublicKey: acceptance.debtorPublicKey,
    foilHash: acceptance.foilHash,
    acceptanceSignature: acceptance.acceptanceSignature,
  };

  return encodeAcceptance(acceptanceWithHash);
}

export async function decodeAcceptance(encoded: string): Promise<TallyAcceptance> {
  const data = base64urlDecode(encoded);
  const flag = data[0];
  if (flag !== 0x00) {
    throw new Error('Acceptance should not be compressed');
  }

  let offset = 1;
  const offerHash = data.slice(offset, offset + 32);
  offset += 32;
  const debtorPublicKey = data.slice(offset, offset + 65);
  offset += 65;
  const foilHash = data.slice(offset, offset + 32);
  offset += 32;
  const acceptanceSignature = data.slice(offset, offset + 64);

  return {
    offerHash,
    debtorPublicKey,
    foilHash,
    acceptanceSignature,
  };
}

// ── Half encoding ──
// Half = complete record + role + secret
// For now, simplified encoding (will be used for Match screen and verification)

export async function encodeHalf(half: TallyHalf): Promise<string> {
  const buf = new Uint8Array(4096);
  let offset = 0;

  // Encode offer
  offset = writeUint16(buf, offset, half.record.offer.amount);
  offset = writeString(buf, offset, half.record.offer.currency);
  offset = writeString(buf, offset, half.record.offer.memo);
  offset = writeString(buf, offset, half.record.offer.creditor);
  offset = writeString(buf, offset, half.record.offer.debtor);
  offset = writeString(buf, offset, half.record.offer.createdAt);
  offset = writeBytes(buf, offset, half.record.offer.creditorPublicKey);
  offset = writeBytes(buf, offset, half.record.offer.stockHash);
  offset = writeBytes(buf, offset, half.record.offer.creditorSignature);

  // Encode debtor fields
  offset = writeBytes(buf, offset, half.record.debtorPublicKey);
  offset = writeBytes(buf, offset, half.record.foilHash);
  offset = writeBytes(buf, offset, half.record.acceptanceSignature);

  // Encode role
  offset = writeString(buf, offset, half.role);

  // Encode secret
  offset = writeBytes(buf, offset, half.secret);

  const payload = buf.slice(0, offset);

  // Try compression
  const compressed = await deflate(payload);

  if (compressed.length + 1 < payload.length - 10) {
    const result = new Uint8Array(1 + compressed.length);
    result[0] = 0x01;
    result.set(compressed, 1);
    return base64urlEncode(result);
  } else {
    const result = new Uint8Array(1 + payload.length);
    result[0] = 0x00;
    result.set(payload, 1);
    return base64urlEncode(result);
  }
}

export async function decodeHalf(encoded: string): Promise<TallyHalf> {
  const data = base64urlDecode(encoded);
  const flag = data[0];
  let payload: Uint8Array;

  if (flag === 0x01) {
    payload = await inflate(data.slice(1));
  } else {
    payload = data.slice(1);
  }

  let offset = 0;

  // Decode offer
  const [amount, o1] = readUint16(payload, offset);
  offset = o1;
  const [currency, o2] = readString(payload, offset);
  offset = o2;
  const [memo, o3] = readString(payload, offset);
  offset = o3;
  const [creditor, o4] = readString(payload, offset);
  offset = o4;
  const [debtor, o5] = readString(payload, offset);
  offset = o5;
  const [createdAt, o6] = readString(payload, offset);
  offset = o6;
  const [creditorPublicKey, o7] = readBytes(payload, offset);
  offset = o7;
  const [stockHash, o8] = readBytes(payload, offset);
  offset = o8;
  const [creditorSignature, o9] = readBytes(payload, offset);
  offset = o9;

  // Decode debtor fields
  const [debtorPublicKey, o10] = readBytes(payload, offset);
  offset = o10;
  const [foilHash, o11] = readBytes(payload, offset);
  offset = o11;
  const [acceptanceSignature, o12] = readBytes(payload, offset);
  offset = o12;

  // Decode role
  const [role, o13] = readString(payload, offset);
  offset = o13;

  // Decode secret
  const [secret] = readBytes(payload, offset);

  return {
    record: {
      offer: {
        amount,
        currency,
        memo,
        creditor,
        debtor,
        createdAt,
        creditorPublicKey,
        stockHash,
        creditorSignature,
      },
      debtorPublicKey,
      foilHash,
      acceptanceSignature,
    },
    role: role as 'stock' | 'foil',
    secret,
  };
}
