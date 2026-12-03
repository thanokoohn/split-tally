/**
 * Story mode tests - T16 Part A: three eras, real matchHalves, real settlement signatures
 */

import { describe, it, expect } from 'vitest';
import 'fake-indexeddb/auto';
import {
  STORY_ERAS,
  generateStoryStick,
  buildDisputedPair,
  settleStory,
  verifyStorySettlement,
} from '../src/screens/story';
import { matchHalves } from '../src/match-v2';
import { openDB, STORE_KEYS, STORE_PENDING_OFFERS, STORE_DEBTOR_HALVES, STORE_STOCK_HALVES } from '../src/db';

function countStore(db: IDBDatabase, name: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = db.transaction(name, 'readonly').objectStore(name).count();
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
}

describe('Story mode', () => {
  it('has the three eras with the specified data', () => {
    expect(STORY_ERAS.map(e => e.material)).toEqual(['hazel', 'glass', 'ghost']);
    expect(STORY_ERAS.map(e => [e.creditor, e.debtor, e.amount, e.currency, e.memo, e.disputedAmount])).toEqual([
      ['Agnes', 'Walter', 23, 'shilling', 'Candles and grain', 3],
      ['Alice', 'Bob', 50, 'USD', 'Halloween costume', 20],
      ['Nova', 'Kai', 40, 'H2O', 'Pumpkin water', 10],
    ]);
  });

  for (const era of STORY_ERAS) {
    describe(`era ${era.id}`, () => {
      it('honest pair matches (success true)', async () => {
        const stick = await generateStoryStick(era);
        const result = await matchHalves(stick.stock, stick.foil);
        expect(result.success).toBe(true);
      });

      it('disputed pair is rejected (success false)', async () => {
        const stick = await generateStoryStick(era);
        const pair = buildDisputedPair(stick, era.disputedAmount);
        const result = await matchHalves(pair.stock, pair.foil);
        expect(result.success).toBe(false);
        expect(result.step).toBeGreaterThanOrEqual(1);
        expect(result.reason.length).toBeGreaterThan(0);
      });

      it('both settlement signatures verify', async () => {
        const stick = await generateStoryStick(era);
        const settlement = await settleStory(stick, era.amount, new Date().toISOString());
        expect(settlement.creditorOk).toBe(true);
        expect(settlement.debtorOk).toBe(true);
      });

      it('settled amount changed by 1: creditor verification is false', async () => {
        const stick = await generateStoryStick(era);
        const settlement = await settleStory(stick, era.amount, new Date().toISOString());
        const fake = await verifyStorySettlement(
          stick,
          settlement.recordHash,
          era.amount + 1,
          settlement.timestamp,
          settlement.creditorSig,
          settlement.debtorSig
        );
        expect(fake.creditorOk).toBe(false);
      });
    });
  }

  it('does not write to IndexedDB', async () => {
    for (const era of STORY_ERAS) {
      const stick = await generateStoryStick(era);
      await matchHalves(stick.stock, stick.foil);
      const pair = buildDisputedPair(stick, era.disputedAmount);
      await matchHalves(pair.stock, pair.foil);
      await settleStory(stick, era.amount, new Date().toISOString());
    }

    const db = await openDB();
    expect(await countStore(db, STORE_KEYS)).toBe(0);
    expect(await countStore(db, STORE_PENDING_OFFERS)).toBe(0);
    expect(await countStore(db, STORE_DEBTOR_HALVES)).toBe(0);
    expect(await countStore(db, STORE_STOCK_HALVES)).toBe(0);
  });
});
