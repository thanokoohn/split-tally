/**
 * Forge Lab tests - T10B: Verify all attack scenarios
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { loadDemoStick, type AttackType } from '../src/screens/forge';
import { matchHalves } from '../src/match-v2';
import { generateKeypair, signOffer, signAcceptance, generateSecret, sha256, exportRawPublicKey } from '../src/crypto-v2';
import type { TallyHalf } from '../src/record-v2';
import 'fake-indexeddb/auto';

beforeAll(() => {
  // Ensure indexedDB is available
  if (typeof globalThis.indexedDB === 'undefined') {
    // @ts-ignore
    globalThis.indexedDB = require('fake-indexeddb');
  }
});

function deepCloneHalf(half: TallyHalf): TallyHalf {
  return {
    record: {
      offer: {
        amount: half.record.offer.amount,
        currency: half.record.offer.currency,
        memo: half.record.offer.memo,
        creditor: half.record.offer.creditor,
        debtor: half.record.offer.debtor,
        createdAt: half.record.offer.createdAt,
        stockHash: new Uint8Array(half.record.offer.stockHash),
        creditorPublicKey: new Uint8Array(half.record.offer.creditorPublicKey),
        creditorSignature: new Uint8Array(half.record.offer.creditorSignature),
      },
      debtorPublicKey: new Uint8Array(half.record.debtorPublicKey),
      foilHash: new Uint8Array(half.record.foilHash),
      acceptanceSignature: new Uint8Array(half.record.acceptanceSignature),
    },
    role: half.role,
    secret: new Uint8Array(half.secret),
  };
}

async function applyAttack(
  stock: TallyHalf,
  foil: TallyHalf,
  attack: AttackType,
  secondStick: { stock: TallyHalf; foil: TallyHalf }
): Promise<void> {
  switch (attack) {
    case 'changeAmountOneHalf':
      stock.record.offer.amount += 1;
      break;

    case 'changeMemoOneHalf':
      stock.record.offer.memo += ' (forged)';
      break;

    case 'flipCreditorSigBitOneHalf':
      stock.record.offer.creditorSignature[0] ^= 1;
      break;

    case 'changeAmountBothHalves':
      stock.record.offer.amount += 1;
      foil.record.offer.amount += 1;
      break;

    case 'flipCreditorSigBitBothHalves':
      stock.record.offer.creditorSignature[0] ^= 1;
      foil.record.offer.creditorSignature[0] ^= 1;
      break;

    case 'changeStockHashBothHalves':
      stock.record.offer.stockHash[0] ^= 1;
      foil.record.offer.stockHash[0] ^= 1;
      break;

    case 'swapPublicKeyBothHalves':
      stock.record.offer.creditorPublicKey = new Uint8Array(secondStick.stock.record.offer.creditorPublicKey);
      foil.record.offer.creditorPublicKey = new Uint8Array(secondStick.foil.record.offer.creditorPublicKey);
      break;

    case 'removeAcceptanceBothHalves':
      stock.record.acceptanceSignature = new Uint8Array(0);
      foil.record.acceptanceSignature = new Uint8Array(0);
      break;

    case 'swapAcceptanceBothHalves':
      stock.record.acceptanceSignature = new Uint8Array(secondStick.stock.record.acceptanceSignature);
      foil.record.acceptanceSignature = new Uint8Array(secondStick.foil.record.acceptanceSignature);
      break;

    case 'changeCreditorSigAfterAcceptance': {
      const recordId = 'forge-attack-' + Date.now();
      const newCreditorKeyPair = await generateKeypair('creditor', recordId);
      const newCreditorPublicKey = await exportRawPublicKey(newCreditorKeyPair.publicKey);
      
      stock.record.offer.creditorPublicKey = newCreditorPublicKey;
      foil.record.offer.creditorPublicKey = new Uint8Array(newCreditorPublicKey);
      
      const newSig = await signOffer(stock.record.offer, newCreditorKeyPair.privateKey);
      stock.record.offer.creditorSignature = newSig;
      foil.record.offer.creditorSignature = new Uint8Array(newSig);
      break;
    }

    case 'creditorForgesAcceptance': {
      const recordId = 'forge-attack-creditor-' + Date.now();
      const fakeDebtorKeyPair = await generateKeypair('creditor', recordId);
      const fakeDebtorPublicKey = await exportRawPublicKey(fakeDebtorKeyPair.publicKey);
      
      const fakeFoilHash = await sha256(generateSecret());
      const fakeAcceptanceSignature = await signAcceptance(
        stock.record.offer,
        fakeDebtorPublicKey,
        fakeFoilHash,
        fakeDebtorKeyPair.privateKey
      );

      stock.record.debtorPublicKey = fakeDebtorPublicKey;
      stock.record.foilHash = fakeFoilHash;
      stock.record.acceptanceSignature = fakeAcceptanceSignature;
      break;
    }

    case 'secondPersonAccepts': {
      const recordId = 'forge-attack-second-debtor-' + Date.now();
      const secondDebtorKeyPair = await generateKeypair('debtor', recordId);
      const secondDebtorPublicKey = await exportRawPublicKey(secondDebtorKeyPair.publicKey);
      const secondFoilSecret = generateSecret();
      const secondFoilHash = await sha256(secondFoilSecret);
      
      const secondAcceptanceSignature = await signAcceptance(
        stock.record.offer,
        secondDebtorPublicKey,
        secondFoilHash,
        secondDebtorKeyPair.privateKey
      );
      
      stock.record.debtorPublicKey = secondDebtorPublicKey;
      stock.record.foilHash = secondFoilHash;
      stock.record.acceptanceSignature = secondAcceptanceSignature;
      break;
    }

    case 'stockSecretFromOtherStick':
      stock.secret = new Uint8Array(secondStick.stock.secret);
      break;

    case 'bothStock':
      foil.role = 'stock';
      break;
  }
}

describe('Forge Lab attacks', () => {
  it('honest pair passes all 7 steps', async () => {
    const demoStick = await loadDemoStick();
    const result = await matchHalves(demoStick.stock, demoStick.foil);
    
    expect(result.success).toBe(true);
  });

  it('honest pair shares the same record object', async () => {
    const demoStick = await loadDemoStick();
    
    // Verify both halves share the same record
    expect(demoStick.stock.record).toBe(demoStick.foil.record);
  });

  it('changeAmountOneHalf: step 1 (halves disagree)', async () => {
    const demoStick = await loadDemoStick();
    const secondStick = await loadDemoStick();
    const stock = deepCloneHalf(demoStick.stock);
    const foil = deepCloneHalf(demoStick.foil);
    
    await applyAttack(stock, foil, 'changeAmountOneHalf', secondStick);
    const result = await matchHalves(stock, foil);
    
    expect(result.success).toBe(false);
    expect(result.step).toBe(1);
  });

  it('changeMemoOneHalf: step 1 (halves disagree)', async () => {
    const demoStick = await loadDemoStick();
    const secondStick = await loadDemoStick();
    const stock = deepCloneHalf(demoStick.stock);
    const foil = deepCloneHalf(demoStick.foil);
    
    await applyAttack(stock, foil, 'changeMemoOneHalf', secondStick);
    const result = await matchHalves(stock, foil);
    
    expect(result.success).toBe(false);
    expect(result.step).toBe(1);
  });

  it('flipCreditorSigBitOneHalf: step 1 (halves disagree)', async () => {
    const demoStick = await loadDemoStick();
    const secondStick = await loadDemoStick();
    const stock = deepCloneHalf(demoStick.stock);
    const foil = deepCloneHalf(demoStick.foil);
    
    await applyAttack(stock, foil, 'flipCreditorSigBitOneHalf', secondStick);
    const result = await matchHalves(stock, foil);
    
    expect(result.success).toBe(false);
    expect(result.step).toBe(1);
  });

  it('changeAmountBothHalves: step 2 (creditor signature no longer verifies)', async () => {
    const demoStick = await loadDemoStick();
    const secondStick = await loadDemoStick();
    const stock = deepCloneHalf(demoStick.stock);
    const foil = deepCloneHalf(demoStick.foil);
    
    await applyAttack(stock, foil, 'changeAmountBothHalves', secondStick);
    const result = await matchHalves(stock, foil);
    
    expect(result.success).toBe(false);
    expect(result.step).toBe(2);
  });

  it('flipCreditorSigBitBothHalves: step 2 (signature corrupted)', async () => {
    const demoStick = await loadDemoStick();
    const secondStick = await loadDemoStick();
    const stock = deepCloneHalf(demoStick.stock);
    const foil = deepCloneHalf(demoStick.foil);
    
    await applyAttack(stock, foil, 'flipCreditorSigBitBothHalves', secondStick);
    const result = await matchHalves(stock, foil);
    
    expect(result.success).toBe(false);
    expect(result.step).toBe(2);
  });

  it('changeStockHashBothHalves: step 2 (signature covers original hash)', async () => {
    const demoStick = await loadDemoStick();
    const secondStick = await loadDemoStick();
    const stock = deepCloneHalf(demoStick.stock);
    const foil = deepCloneHalf(demoStick.foil);
    
    await applyAttack(stock, foil, 'changeStockHashBothHalves', secondStick);
    const result = await matchHalves(stock, foil);
    
    expect(result.success).toBe(false);
    expect(result.step).toBe(2);
  });

  it('swapPublicKeyBothHalves: step 2 (signature no longer verifies)', async () => {
    const demoStick = await loadDemoStick();
    const secondStick = await loadDemoStick();
    const stock = deepCloneHalf(demoStick.stock);
    const foil = deepCloneHalf(demoStick.foil);
    
    await applyAttack(stock, foil, 'swapPublicKeyBothHalves', secondStick);
    const result = await matchHalves(stock, foil);
    
    expect(result.success).toBe(false);
    expect(result.step).toBe(2);
  });

  it('removeAcceptanceBothHalves: step 3 (acceptance missing)', async () => {
    const demoStick = await loadDemoStick();
    const secondStick = await loadDemoStick();
    const stock = deepCloneHalf(demoStick.stock);
    const foil = deepCloneHalf(demoStick.foil);
    
    await applyAttack(stock, foil, 'removeAcceptanceBothHalves', secondStick);
    const result = await matchHalves(stock, foil);
    
    expect(result.success).toBe(false);
    expect(result.step).toBe(3);
  });

  it('swapAcceptanceBothHalves: step 3 (acceptance from different stick)', async () => {
    const demoStick = await loadDemoStick();
    const secondStick = await loadDemoStick();
    const stock = deepCloneHalf(demoStick.stock);
    const foil = deepCloneHalf(demoStick.foil);
    
    await applyAttack(stock, foil, 'swapAcceptanceBothHalves', secondStick);
    const result = await matchHalves(stock, foil);
    
    expect(result.success).toBe(false);
    expect(result.step).toBe(3);
  });

  it('changeCreditorSigAfterAcceptance: step 3 (acceptance covers original signature)', async () => {
    const demoStick = await loadDemoStick();
    const secondStick = await loadDemoStick();
    const stock = deepCloneHalf(demoStick.stock);
    const foil = deepCloneHalf(demoStick.foil);
    
    await applyAttack(stock, foil, 'changeCreditorSigAfterAcceptance', secondStick);
    const result = await matchHalves(stock, foil);
    
    expect(result.success).toBe(false);
    expect(result.step).toBe(3);
  });

  it('creditorForgesAcceptance: step 4 (debtor public key mismatch)', async () => {
    const demoStick = await loadDemoStick();
    const secondStick = await loadDemoStick();
    const stock = deepCloneHalf(demoStick.stock);
    const foil = deepCloneHalf(demoStick.foil);
    
    await applyAttack(stock, foil, 'creditorForgesAcceptance', secondStick);
    const result = await matchHalves(stock, foil);
    
    expect(result.success).toBe(false);
    expect(result.step).toBe(4);
  });

  it('secondPersonAccepts: step 4 (different debtor accepted)', async () => {
    const demoStick = await loadDemoStick();
    const secondStick = await loadDemoStick();
    const stock = deepCloneHalf(demoStick.stock);
    const foil = deepCloneHalf(demoStick.foil);
    
    await applyAttack(stock, foil, 'secondPersonAccepts', secondStick);
    const result = await matchHalves(stock, foil);
    
    expect(result.success).toBe(false);
    expect(result.step).toBe(4);
  });

  it('bothStock: step 5 (not stock + foil pair)', async () => {
    const demoStick = await loadDemoStick();
    const secondStick = await loadDemoStick();
    const stock = deepCloneHalf(demoStick.stock);
    const foil = deepCloneHalf(demoStick.foil);
    
    await applyAttack(stock, foil, 'bothStock', secondStick);
    const result = await matchHalves(stock, foil);
    
    expect(result.success).toBe(false);
    expect(result.step).toBe(5);
  });

  it('stockSecretFromOtherStick: step 6 (secret does not hash to committed hash)', async () => {
    const demoStick = await loadDemoStick();
    const secondStick = await loadDemoStick();
    const stock = deepCloneHalf(demoStick.stock);
    const foil = deepCloneHalf(demoStick.foil);
    
    await applyAttack(stock, foil, 'stockSecretFromOtherStick', secondStick);
    const result = await matchHalves(stock, foil);
    
    expect(result.success).toBe(false);
    expect(result.step).toBe(6);
  });
});
