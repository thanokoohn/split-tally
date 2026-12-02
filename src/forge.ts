// forge.ts — Pre-generated demo pair for the "Forge it yourself" demo

import { generateKeypair, generateSecret, sha256, signRecord, base64urlEncode } from './crypto';
import type { TallyRecord, TallyHalf } from './record';

let _cached: { stockHalf: TallyHalf; foilHalf: TallyHalf } | null = null;

/**
 * Returns a lazily-generated demo pair (cached after first call).
 * The demo uses fixed friendly names and a recognisable amount so it's
 * obviously demo data.
 */
export async function getDemoPair(): Promise<{ stockHalf: TallyHalf; foilHalf: TallyHalf }> {
  if (_cached) return _cached;

  const { publicKey, privateKey } = await generateKeypair();
  const stockSecretBytes = generateSecret();
  const foilSecretBytes  = generateSecret();
  const stockHash = base64urlEncode(await sha256(stockSecretBytes));
  const foilHash  = base64urlEncode(await sha256(foilSecretBytes));

  const recordBase: TallyRecord = {
    amount:    42,
    currency:  'DEMO',
    memo:      'Demo debt — not real',
    creditor:  'Demo Creditor',
    debtor:    'Demo Debtor',
    createdAt: '2024-01-01T00:00:00.000Z',
    stockHash,
    foilHash,
    publicKey,
    signature: '',
  };
  const signature = await signRecord(recordBase, privateKey);
  const record: TallyRecord = { ...recordBase, signature };

  const stockHalf: TallyHalf = { record, role: 'stock', secret: base64urlEncode(stockSecretBytes) };
  const foilHalf:  TallyHalf = { record, role: 'foil',  secret: base64urlEncode(foilSecretBytes)  };

  _cached = { stockHalf, foilHalf };
  return _cached;
}
