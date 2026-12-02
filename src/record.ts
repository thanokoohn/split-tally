// record.ts — TallyRecord / TallyHalf types and URL-fragment encoding

export interface TallyRecord {
  amount:    number;
  currency:  string;
  memo:      string;
  creditor:  string;
  debtor:    string;
  createdAt: string;
  stockHash: string;   // Base64url — SHA-256 of the stock secret
  foilHash:  string;   // Base64url — SHA-256 of the foil secret
  publicKey: JsonWebKey;
  signature: string;   // Base64url — ECDSA signature over canonicalJSON
}

export interface TallyHalf {
  record: TallyRecord;
  role:   'stock' | 'foil';
  secret: string;  // Base64url — plaintext 32-byte secret for this role only
}

/** Error thrown when a half-URL fails validation. Message is user-readable. */
export class DecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DecodeError';
  }
}

/**
 * Canonical JSON: fixed field order, no publicKey, no signature.
 * Used as the signed payload and as the drawing seed input.
 */
export function canonicalJSON(record: TallyRecord): string {
  const obj = {
    amount:    record.amount,
    currency:  record.currency,
    memo:      record.memo,
    creditor:  record.creditor,
    debtor:    record.debtor,
    createdAt: record.createdAt,
    stockHash: record.stockHash,
    foilHash:  record.foilHash,
  };
  return JSON.stringify(obj);
}

/** Base64url encode (no padding) */
function b64urlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** Base64url decode — returns null on invalid input instead of throwing */
function b64urlDecodeSafe(s: string): Uint8Array | null {
  try {
    if (!/^[A-Za-z0-9\-_]*$/.test(s)) return null;
    const padded = s.replace(/-/g, '+').replace(/_/g, '/');
    const pad = (4 - (padded.length % 4)) % 4;
    const base64 = padded + '='.repeat(pad);
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

/** Regex for Base64url strings (non-empty) */
const BASE64URL_RE = /^[A-Za-z0-9\-_]+$/;

/** Validate a Base64url string of expected decoded length in bytes */
function isBase64url(s: unknown, expectedBytes?: number): s is string {
  if (typeof s !== 'string' || !BASE64URL_RE.test(s)) return false;
  if (expectedBytes !== undefined) {
    // Base64url encodes 3 bytes per 4 chars (no padding), rough check
    const decoded = b64urlDecodeSafe(s);
    if (!decoded || decoded.length !== expectedBytes) return false;
  }
  return true;
}

/** Validate that a JsonWebKey has the expected shape for an ECDSA P-256 public key */
function isValidPublicKey(k: unknown): k is JsonWebKey {
  if (typeof k !== 'object' || k === null || Array.isArray(k)) return false;
  const obj = k as Record<string, unknown>;
  return (
    obj['kty'] === 'EC' &&
    obj['crv'] === 'P-256' &&
    typeof obj['x'] === 'string' &&
    typeof obj['y'] === 'string' &&
    // key_ops must not contain private operations if present
    (!('d' in obj))  // no private scalar
  );
}

/**
 * Strictly validate a parsed TallyRecord. Returns an error string or null.
 */
function validateRecord(r: unknown): string | null {
  if (typeof r !== 'object' || r === null || Array.isArray(r)) return 'Record is not an object';
  const rec = r as Record<string, unknown>;

  if (!Number.isInteger(rec['amount']) || (rec['amount'] as number) < 1 || (rec['amount'] as number) > 9999)
    return 'amount must be a whole number from 1 to 9999';

  if (typeof rec['currency'] !== 'string' || rec['currency'].length < 1 || rec['currency'].length > 8)
    return 'currency must be 1–8 characters';

  if (typeof rec['memo'] !== 'string' || rec['memo'].length < 1 || rec['memo'].length > 80)
    return 'memo must be 1–80 characters';

  if (typeof rec['creditor'] !== 'string' || rec['creditor'].length < 1 || rec['creditor'].length > 30)
    return 'creditor must be 1–30 characters';

  if (typeof rec['debtor'] !== 'string' || rec['debtor'].length < 1 || rec['debtor'].length > 30)
    return 'debtor must be 1–30 characters';

  if (typeof rec['createdAt'] !== 'string' || isNaN(Date.parse(rec['createdAt'] as string)))
    return 'createdAt must be a valid ISO-8601 date';

  if (!isBase64url(rec['stockHash'], 32))
    return 'stockHash must be a 32-byte Base64url string';

  if (!isBase64url(rec['foilHash'], 32))
    return 'foilHash must be a 32-byte Base64url string';

  if (!isValidPublicKey(rec['publicKey']))
    return 'publicKey must be a valid ECDSA P-256 JWK public key';

  if (!isBase64url(rec['signature']))
    return 'signature must be a Base64url string';

  return null;
}

/**
 * Encode a TallyHalf to a Base64url string suitable for a URL fragment.
 * Field order: record, role, secret.
 */
export function encodeHalf(half: TallyHalf): string {
  const obj = {
    record: half.record,
    role:   half.role,
    secret: half.secret,
  };
  const json = JSON.stringify(obj);
  const bytes = new TextEncoder().encode(json);
  return b64urlEncode(bytes);
}

/**
 * Decode and strictly validate a Base64url fragment into a TallyHalf.
 * Throws DecodeError with a user-readable message on any invalid input.
 * Never returns a half that could be used to inject HTML or cause type errors downstream.
 */
export function decodeHalf(fragment: string): TallyHalf {
  if (typeof fragment !== 'string' || fragment.length === 0) {
    throw new DecodeError('The link is empty. Please paste the full URL.');
  }

  const bytes = b64urlDecodeSafe(fragment);
  if (!bytes) {
    throw new DecodeError('The link contains invalid characters. Please paste the full URL without modifications.');
  }

  let parsed: unknown;
  try {
    const json = new TextDecoder().decode(bytes);
    parsed = JSON.parse(json);
  } catch {
    throw new DecodeError('The link could not be decoded. Please paste the full URL without modifications.');
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new DecodeError('The link data is malformed.');
  }

  const obj = parsed as Record<string, unknown>;

  // Validate role first — must be exactly 'stock' or 'foil'
  if (obj['role'] !== 'stock' && obj['role'] !== 'foil') {
    throw new DecodeError('The link has an invalid role. Expected "stock" or "foil".');
  }
  const role = obj['role'] as 'stock' | 'foil';

  // Validate secret — must be a Base64url string of exactly 32 decoded bytes
  if (!isBase64url(obj['secret'], 32)) {
    throw new DecodeError('The link has an invalid secret. It may have been truncated or modified.');
  }
  const secret = obj['secret'] as string;

  // Validate record
  const recordError = validateRecord(obj['record']);
  if (recordError) {
    throw new DecodeError(`The link has an invalid record: ${recordError}.`);
  }

  // Safe to cast after full validation
  const record = obj['record'] as TallyRecord;

  return { record, role, secret };
}
