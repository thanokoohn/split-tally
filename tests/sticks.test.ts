// @vitest-environment jsdom
/**
 * T18: "My sticks" screen. fake-indexeddb + jsdom, real keys and real settlement signatures.
 */

import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import 'fake-indexeddb/auto';
import {
  generateKeypair,
  signOffer,
  signAcceptance,
  generateSecret,
  sha256,
  exportRawPublicKey,
} from '../src/crypto-v2';
import type { TallyOffer, TallyRecord, TallySettlement } from '../src/record-v2';
import { MSG_NO_CREDITOR_KEY, confirmProposal, createProposal } from '../src/settlement';
import {
  openDB,
  STORE_KEYS,
  STORE_PENDING_OFFERS,
  STORE_DEBTOR_HALVES,
  STORE_STOCK_HALVES,
} from '../src/db';
import { saveSettlement } from '../src/settlement-store';
import { renderSticksScreen, computeTotals, type StickEntry } from '../src/screens/sticks';
import { renderMatchScreen } from '../src/screens/match';

beforeAll(async () => {
  // The jsdom environment can hide Node's Web Crypto. Restore it when it is missing.
  if (!globalThis.crypto?.subtle) {
    const nodeCrypto = await import('node:' + 'crypto');
    Object.defineProperty(globalThis, 'crypto', { value: nodeCrypto.webcrypto, configurable: true });
  }
});

interface Stick {
  record: TallyRecord;
  creditorKey: CryptoKey;
  debtorKey: CryptoKey;
  stockSecret: Uint8Array;
  foilSecret: Uint8Array;
}

interface StickOptions {
  amount?: number;
  currency?: string;
  memo?: string;
  creditor?: string;
  debtor?: string;
  createdAt?: string;
}

async function makeStick(options: StickOptions = {}): Promise<Stick> {
  const creditor = await generateKeypair('creditor', 'c', true);
  const debtor = await generateKeypair('debtor', 'd', true);
  const stockSecret = generateSecret();
  const foilSecret = generateSecret();

  const offer: TallyOffer = {
    amount: options.amount ?? 50,
    currency: options.currency ?? 'USD',
    memo: options.memo ?? 'Lunch split',
    creditor: options.creditor ?? 'Alice',
    debtor: options.debtor ?? 'Bob',
    createdAt: options.createdAt ?? '2026-12-03T12:00:00.000Z',
    stockHash: await sha256(stockSecret),
    creditorPublicKey: await exportRawPublicKey(creditor.publicKey),
    creditorSignature: new Uint8Array(64),
  };
  offer.creditorSignature = await signOffer(offer, creditor.privateKey);

  const debtorPublicKey = await exportRawPublicKey(debtor.publicKey);
  const foilHash = await sha256(foilSecret);
  const record: TallyRecord = {
    offer,
    debtorPublicKey,
    foilHash,
    acceptanceSignature: await signAcceptance(offer, debtorPublicKey, foilHash, debtor.privateKey),
  };
  return { record, creditorKey: creditor.privateKey, debtorKey: debtor.privateKey, stockSecret, foilSecret };
}

function put(storeName: string, value: unknown): Promise<void> {
  return openDB().then(
    db =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(value);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      })
  );
}

let idCounter = 0;
function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${idCounter}`;
}

/** Store the stick as this phone's creditor (stock) half. */
async function storeAsCreditor(stick: Stick, recordId = nextId('stock')): Promise<string> {
  await put(STORE_STOCK_HALVES, {
    recordId,
    half: { record: stick.record, role: 'stock', secret: stick.stockSecret },
    createdAt: stick.record.offer.createdAt,
  });
  return recordId;
}

/** Store the stick as this phone's debtor (foil) half. */
async function storeAsDebtor(stick: Stick, recordId = nextId('foil')): Promise<string> {
  await put(STORE_DEBTOR_HALVES, {
    recordId,
    offer: stick.record.offer,
    debtorPublicKey: stick.record.debtorPublicKey,
    foilHash: stick.record.foilHash,
    foilSecret: stick.foilSecret,
    acceptanceSignature: stick.record.acceptanceSignature,
    createdAt: stick.record.offer.createdAt,
  });
  return recordId;
}

async function fullSettlement(stick: Stick): Promise<TallySettlement> {
  const proposal = await createProposal(stick.record, stick.creditorKey);
  return confirmProposal(stick.record, proposal, stick.debtorKey);
}

async function clearAll(): Promise<void> {
  const db = await openDB();
  const names = [STORE_KEYS, STORE_PENDING_OFFERS, STORE_DEBTOR_HALVES, STORE_STOCK_HALVES];
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(names, 'readwrite');
    for (const name of names) tx.objectStore(name).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function render(): Promise<HTMLElement> {
  const root = document.createElement('div');
  document.body.appendChild(root);
  await renderSticksScreen(root);
  return root;
}

function cards(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('[data-stick-card]'));
}

function text(card: HTMLElement, selector: string): string {
  return card.querySelector(selector)?.textContent ?? '';
}

function buttonLabels(card: HTMLElement): string[] {
  return Array.from(card.querySelectorAll('button')).map(b => b.textContent ?? '');
}

beforeEach(async () => {
  await clearAll();
  location.hash = '#sticks';
  // jsdom has no canvas; renderStick returns early when there is no 2d context.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('My sticks: empty state', () => {
  it('explains itself and offers the two buttons', async () => {
    const root = await render();
    expect(cards(root)).toHaveLength(0);
    const empty = root.querySelector('[data-sticks-empty]');
    expect(empty).not.toBeNull();
    expect((empty?.textContent ?? '').length).toBeGreaterThan(40);
    const labels = Array.from(empty!.querySelectorAll('button')).map(b => b.textContent);
    expect(labels).toEqual(['Cut a stick', 'Play the Halloween story']);
    expect(root.querySelector('[data-sticks-totals]')).toBeNull();
  });

  it('"Play the Halloween story" goes to #story and "Cut a stick" leaves #sticks', async () => {
    const root = await render();
    root.querySelector<HTMLButtonElement>('[data-action="story"]')!.click();
    expect(location.hash).toBe('#story');
    location.hash = '#sticks';
    root.querySelector<HTMLButtonElement>('[data-action="cut"]')!.click();
    expect(location.hash).not.toBe('#sticks');
    expect(location.hash).not.toBe('#story');
  });
});

describe('My sticks: listing', () => {
  it('lists a creditor stick and a debtor stick with the right sentences, newest first', async () => {
    const older = await makeStick({
      amount: 20,
      currency: 'EUR',
      memo: 'Taxi home',
      creditor: 'Carol',
      debtor: 'Dave',
      createdAt: '2026-11-20T12:00:00.000Z',
    });
    const newer = await makeStick({ createdAt: '2026-12-03T12:00:00.000Z' });
    await storeAsDebtor(older);
    await storeAsCreditor(newer);

    const root = await render();
    const list = cards(root);
    expect(list).toHaveLength(2);

    expect(list[0].getAttribute('data-role')).toBe('creditor');
    expect(text(list[0], '[data-stick-sentence]')).toBe('Bob owes you 50 USD');
    expect(text(list[0], '[data-stick-memo]')).toBe('Lunch split');
    const expectedDate = new Date('2026-12-03T12:00:00.000Z').toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    expect(text(list[0], '[data-stick-date]')).toBe(expectedDate);
    expect(expectedDate).toMatch(/^\d{1,2} \w+ 2026$/);
    expect(text(list[0], '[data-stick-badge]')).toBe('OPEN');
    expect(list[0].querySelector('canvas')).not.toBeNull();
    expect(buttonLabels(list[0])).toEqual(['Settle this debt', 'Check the halves']);

    expect(list[1].getAttribute('data-role')).toBe('debtor');
    expect(text(list[1], '[data-stick-sentence]')).toBe('You owe Carol 20 EUR');
    expect(text(list[1], '[data-stick-memo]')).toBe('Taxi home');
    expect(text(list[1], '[data-stick-badge]')).toBe('OPEN');
    expect(buttonLabels(list[1])).toEqual(['Check the halves']);
  });

  it('shows one card per stick and role even when the same stick is stored twice', async () => {
    const stick = await makeStick();
    await storeAsCreditor(stick, 'stock-a');
    await storeAsCreditor(stick, 'stock-b');
    const root = await render();
    expect(cards(root)).toHaveLength(1);
  });

  it('"Check the halves" goes to #match', async () => {
    await storeAsDebtor(await makeStick());
    const root = await render();
    root.querySelector<HTMLButtonElement>('[data-action="check"]')!.click();
    expect(location.hash).toBe('#match');
  });

  it('"Settle this debt" reports a missing creditor key instead of failing silently', async () => {
    await storeAsCreditor(await makeStick());
    const root = await render();
    root.querySelector<HTMLButtonElement>('[data-action="settle"]')!.click();
    await vi.waitFor(() => {
      expect(text(cards(root)[0], '[data-stick-status]')).toBe(MSG_NO_CREDITOR_KEY);
    });
  });
});

describe('My sticks: settled and open', () => {
  it('shows SETTLED, and no settle button, when a stored settlement verifies', async () => {
    const stick = await makeStick();
    const id = await storeAsCreditor(stick);
    await saveSettlement('creditor', id, await fullSettlement(stick));

    const root = await render();
    const list = cards(root);
    expect(list).toHaveLength(1);
    expect(text(list[0], '[data-stick-badge]')).toBe('SETTLED');
    expect(list[0].getAttribute('data-status')).toBe('settled');
    expect(buttonLabels(list[0])).toEqual(['Check the halves']);
  });

  it('shows OPEN when the stored settlement has a different amount', async () => {
    const stick = await makeStick();
    const id = await storeAsCreditor(stick);
    const real = await fullSettlement(stick);
    await saveSettlement('creditor', id, { ...real, amount: real.amount - 1 });

    const root = await render();
    const list = cards(root);
    expect(text(list[0], '[data-stick-badge]')).toBe('OPEN');
    expect(buttonLabels(list[0])).toContain('Settle this debt');
  });

  it('shows OPEN when a signature in the stored settlement was altered', async () => {
    const stick = await makeStick();
    const id = await storeAsDebtor(stick);
    const real = await fullSettlement(stick);
    const debtorSignature = Uint8Array.from(real.debtorSignature);
    debtorSignature[0] ^= 0xff;
    await saveSettlement('debtor', id, { ...real, debtorSignature });

    const root = await render();
    expect(text(cards(root)[0], '[data-stick-badge]')).toBe('OPEN');
  });

  it('shows OPEN when only the creditor has signed', async () => {
    const stick = await makeStick();
    const id = await storeAsCreditor(stick);
    const real = await fullSettlement(stick);
    await saveSettlement('creditor', id, { ...real, debtorSignature: new Uint8Array(64) });

    const root = await render();
    expect(text(cards(root)[0], '[data-stick-badge]')).toBe('OPEN');
  });
});

describe('My sticks: totals', () => {
  it('adds up open amounts per currency and ignores settled sticks', async () => {
    const owed1 = await makeStick({ amount: 50, currency: 'USD', createdAt: '2026-12-01T12:00:00.000Z' });
    const owed2 = await makeStick({ amount: 30, currency: 'USD', createdAt: '2026-12-02T12:00:00.000Z' });
    const owe1 = await makeStick({ amount: 20, currency: 'USD', createdAt: '2026-12-03T12:00:00.000Z' });
    const owedEur = await makeStick({ amount: 7, currency: 'EUR', createdAt: '2026-12-04T12:00:00.000Z' });
    const paid = await makeStick({ amount: 100, currency: 'USD', createdAt: '2026-12-05T12:00:00.000Z' });

    await storeAsCreditor(owed1);
    await storeAsCreditor(owed2);
    await storeAsDebtor(owe1);
    await storeAsCreditor(owedEur);
    const paidId = await storeAsCreditor(paid);
    await saveSettlement('creditor', paidId, await fullSettlement(paid));

    const root = await render();
    expect(cards(root)).toHaveLength(5);
    const lines = Array.from(root.querySelectorAll('[data-total-line]')).map(n => n.textContent);
    expect(lines).toHaveLength(2);
    expect(lines).toContain('USD: owed to you 80, you owe 20');
    expect(lines).toContain('EUR: owed to you 7, you owe 0');
  });

  it('says nothing is open when every stick is settled', async () => {
    const stick = await makeStick();
    const id = await storeAsCreditor(stick);
    await saveSettlement('creditor', id, await fullSettlement(stick));
    const root = await render();
    expect(root.querySelector('[data-total-none]')).not.toBeNull();
    expect(root.querySelectorAll('[data-total-line]')).toHaveLength(0);
  });

  it('computeTotals keeps currencies with odd names apart', () => {
    const entry = (role: 'creditor' | 'debtor', currency: string, amount: number, settled = false): StickEntry =>
      ({
        role,
        recordId: 'x',
        recordHash: new Uint8Array(32),
        settled,
        record: { offer: { currency, amount } },
      }) as unknown as StickEntry;
    const totals = computeTotals([
      entry('creditor', '__proto__', 5),
      entry('debtor', '__proto__', 2),
      entry('creditor', 'usd', 9),
      entry('creditor', 'USD', 1),
      entry('debtor', 'USD', 4, true),
    ]);
    expect(totals).toEqual([
      { currency: '__proto__', owedToYou: 5, youOwe: 2 },
      { currency: 'usd', owedToYou: 9, youOwe: 0 },
      { currency: 'USD', owedToYou: 1, youOwe: 0 },
    ]);
  });
});

describe('My sticks: user text is plain text', () => {
  it('does not interpret HTML in memo, names or currency', async () => {
    const memo = '<img src=x onerror="alert(1)">';
    const debtor = '<b>Mallory</b>';
    const creditor = '<i>Eve</i>';
    const currency = '<u>USD';
    const mine = await makeStick({ memo, debtor, currency });
    const theirs = await makeStick({ memo, creditor, currency, createdAt: '2026-11-01T12:00:00.000Z' });
    await storeAsCreditor(mine);
    await storeAsDebtor(theirs);

    const root = await render();
    expect(cards(root)).toHaveLength(2);
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('b')).toBeNull();
    expect(root.querySelector('i')).toBeNull();
    expect(root.querySelector('u')).toBeNull();

    const list = cards(root);
    expect(text(list[0], '[data-stick-sentence]')).toBe(`${debtor} owes you 50 ${currency}`);
    expect(text(list[0], '[data-stick-memo]')).toBe(memo);
    expect(text(list[1], '[data-stick-sentence]')).toBe(`You owe ${creditor} 50 ${currency}`);
    expect(root.querySelector('[data-total-line]')?.textContent).toContain(currency);
  });
});

describe('My sticks: "Check the halves" opens Match on that exact stick', () => {
  const OLDER = { amount: 20, currency: 'EUR', memo: 'Older memo', createdAt: '2026-11-20T12:00:00.000Z' };
  const NEWER = { amount: 50, currency: 'USD', memo: 'Newer memo', createdAt: '2026-12-03T12:00:00.000Z' };

  function cardFor(root: HTMLElement, memo: string, role: 'creditor' | 'debtor'): HTMLElement {
    const found = cards(root).find(
      c => text(c, '[data-stick-memo]') === memo && c.getAttribute('data-role') === role
    );
    if (!found) throw new Error(`No ${role} card with memo ${memo}`);
    return found;
  }

  async function openMatch(): Promise<void> {
    document.body.innerHTML = '';
    const root = document.createElement('div');
    document.body.appendChild(root);
    await renderMatchScreen(root);
  }

  const stockStatus = () => document.getElementById('stock-status')?.textContent ?? '';
  const foilStatus = () => document.getElementById('foil-status')?.textContent ?? '';
  const verifyButton = () => document.getElementById('btn-verify') as HTMLButtonElement;

  it('clicking the older card loads the older stick, not the newest one', async () => {
    await storeAsCreditor(await makeStick(OLDER));
    await storeAsCreditor(await makeStick(NEWER));

    const root = await render();
    const list = cards(root);
    expect(text(list[0], '[data-stick-memo]')).toBe('Newer memo');
    expect(text(list[1], '[data-stick-memo]')).toBe('Older memo');
    list[1].querySelector<HTMLButtonElement>('[data-action="check"]')!.click();
    expect(location.hash).toBe('#match');

    await openMatch();
    expect(stockStatus()).toContain('Older memo');
    expect(stockStatus()).toContain('20 EUR');
    expect(stockStatus()).not.toContain('Newer memo');
    expect(foilStatus()).toBe('Foil: Not loaded');
    expect(verifyButton().disabled).toBe(true);
  });

  it('loads the other half too when this phone holds it for the same stick', async () => {
    const older = await makeStick(OLDER);
    await storeAsCreditor(older);
    await storeAsDebtor(older);
    await storeAsCreditor(await makeStick(NEWER));

    const root = await render();
    cardFor(root, 'Older memo', 'creditor').querySelector<HTMLButtonElement>('[data-action="check"]')!.click();

    await openMatch();
    expect(stockStatus()).toContain('Older memo');
    expect(foilStatus()).toContain('Older memo');
    expect(foilStatus()).toContain('20 EUR');
    expect(verifyButton().disabled).toBe(false);
  });

  it('a debtor card loads only that foil half, not the newest stock half', async () => {
    await storeAsDebtor(await makeStick(OLDER));
    await storeAsCreditor(await makeStick(NEWER));

    const root = await render();
    cardFor(root, 'Older memo', 'debtor').querySelector<HTMLButtonElement>('[data-action="check"]')!.click();

    await openMatch();
    expect(foilStatus()).toContain('Older memo');
    expect(stockStatus()).toBe('Stock: Not loaded');
    expect(verifyButton().disabled).toBe(true);
  });

  it('opening Match from the nav afterwards loads the newest stick again', async () => {
    await storeAsCreditor(await makeStick(OLDER));
    await storeAsCreditor(await makeStick(NEWER));

    const root = await render();
    cards(root)[1].querySelector<HTMLButtonElement>('[data-action="check"]')!.click();
    await openMatch();
    expect(stockStatus()).toContain('Older memo');

    location.hash = '#match';
    await openMatch();
    expect(stockStatus()).toContain('Newer memo');
    expect(stockStatus()).not.toContain('Older memo');
  });
});
