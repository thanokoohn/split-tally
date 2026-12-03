/**
 * "My sticks" screen: every stick stored on this device, newest first.
 * One card per stick and role. All user text goes through textContent.
 * A stick is SETTLED only when loadVerifiedSettlement succeeds (both signatures verify);
 * a stored settlement field alone never counts.
 */

import { computeV2DrawingSeed } from '../draw-adapter';
import { describeStickWithSeed, renderStick } from '../draw';
import type { TallyRecord } from '../record-v2';
import { listLocalRecords, loadVerifiedSettlement, type SettleRole } from '../settlement-store';
import { startSettlementProposal } from './settle';
import { selectStickForMatch } from '../match-selection';

export interface StickEntry {
  role: SettleRole;
  recordId: string;
  record: TallyRecord;
  recordHash: Uint8Array;
  settled: boolean;
}

export interface CurrencyTotal {
  currency: string;
  owedToYou: number;
  youOwe: number;
}

// ── Data ──

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

function timeOf(entry: StickEntry): number {
  const t = Date.parse(entry.record.offer.createdAt);
  return Number.isNaN(t) ? 0 : t;
}

/** Every stick on this device, one entry per stick and role, newest first. */
export async function loadStickEntries(): Promise<StickEntry[]> {
  const rows = [...(await listLocalRecords('creditor')), ...(await listLocalRecords('debtor'))];
  const seen = new Set<string>();
  const entries: StickEntry[] = [];

  for (const row of rows) {
    const id = `${row.role}:${hex(row.recordHash)}`;
    if (seen.has(id)) continue;
    seen.add(id);

    let settled = false;
    try {
      settled = (await loadVerifiedSettlement(row.record)) !== null;
    } catch {
      // A stick that cannot be verified counts as open.
    }
    entries.push({ role: row.role, recordId: row.recordId, record: row.record, recordHash: row.recordHash, settled });
  }

  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => timeOf(b.entry) - timeOf(a.entry) || a.index - b.index)
    .map(item => item.entry);
}

/** Open amounts per currency. Settled sticks are not counted. */
export function computeTotals(entries: StickEntry[]): CurrencyTotal[] {
  const byCurrency = new Map<string, CurrencyTotal>();
  for (const entry of entries) {
    if (entry.settled) continue;
    const currency = entry.record.offer.currency;
    let total = byCurrency.get(currency);
    if (!total) {
      total = { currency, owedToYou: 0, youOwe: 0 };
      byCurrency.set(currency, total);
    }
    if (entry.role === 'creditor') total.owedToYou += entry.record.offer.amount;
    else total.youOwe += entry.record.offer.amount;
  }
  return Array.from(byCurrency.values());
}

export function describeEntry(entry: StickEntry): string {
  const o = entry.record.offer;
  return entry.role === 'creditor'
    ? `${o.debtor} owes you ${o.amount} ${o.currency}`
    : `You owe ${o.creditor} ${o.amount} ${o.currency}`;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

// ── DOM ──

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, css?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (css) node.style.cssText = css;
  return node;
}

function goTo(hash: string): void {
  location.hash = hash;
}

function makeButton(label: string, className: string, onClick: () => void): HTMLButtonElement {
  const button = el('button', label);
  button.type = 'button';
  button.className = className;
  button.addEventListener('click', onClick);
  return button;
}

function renderTotals(entries: StickEntry[]): HTMLElement {
  const box = el('div', undefined, 'margin: 1rem 0; padding: 0.75rem 1rem; background: #1a1a1a; border: 1px solid #5a3a1a; border-radius: 4px;');
  box.setAttribute('data-sticks-totals', '');
  const totals = computeTotals(entries);
  if (totals.length === 0) {
    const none = el('p', 'Nothing open.', 'margin: 0;');
    none.setAttribute('data-total-none', '');
    box.appendChild(none);
    return box;
  }
  for (const total of totals) {
    const line = el('p', `${total.currency}: owed to you ${total.owedToYou}, you owe ${total.youOwe}`, 'margin: 0.2rem 0;');
    line.setAttribute('data-total-line', '');
    box.appendChild(line);
  }
  return box;
}

async function drawSmallStick(entry: StickEntry): Promise<HTMLElement> {
  const canvas = el('canvas', undefined, 'display: block; width: 100%; max-width: 240px; height: auto; margin: 0.5rem 0;');
  canvas.width = 480;
  canvas.height = 120;
  canvas.setAttribute('data-stick-drawing', '');
  try {
    const seed = await computeV2DrawingSeed(entry.record);
    renderStick(canvas, describeStickWithSeed(entry.record.offer.amount, seed), 'full');
  } catch {
    // The card still shows the facts when the drawing fails.
  }
  return canvas;
}

async function renderCard(entry: StickEntry): Promise<HTMLElement> {
  const card = el('article', undefined, 'margin: 1rem 0; padding: 1rem; background: #120d07; border: 1px solid #5a3a1a; border-radius: 8px;');
  card.setAttribute('data-stick-card', '');
  card.setAttribute('data-role', entry.role);
  card.setAttribute('data-status', entry.settled ? 'settled' : 'open');

  const head = el('div', undefined, 'display: flex; justify-content: space-between; align-items: flex-start; gap: 0.75rem;');
  const sentence = el('p', describeEntry(entry), 'margin: 0; font-size: 1.1rem; color: #fce98a; line-height: 1.4;');
  sentence.setAttribute('data-stick-sentence', '');
  const badge = el(
    'span',
    entry.settled ? 'SETTLED' : 'OPEN',
    'flex: none; padding: 0.1rem 0.5rem; border-radius: 4px; font-size: 0.75rem; font-weight: bold; letter-spacing: 0.08em; ' +
      (entry.settled ? 'border: 1px solid #4ade80; color: #4ade80;' : 'border: 1px solid #f5c842; color: #f5c842;')
  );
  badge.setAttribute('data-stick-badge', '');
  head.append(sentence, badge);
  card.appendChild(head);

  const memo = el('p', entry.record.offer.memo, 'margin: 0.4rem 0 0; color: #f0e8d0;');
  memo.setAttribute('data-stick-memo', '');
  const date = el('p', formatDate(entry.record.offer.createdAt), 'margin: 0; color: #a89070; font-size: 0.85rem;');
  date.setAttribute('data-stick-date', '');
  card.append(memo, date);

  card.appendChild(await drawSmallStick(entry));

  const status = el('p', '', 'margin: 0.5rem 0 0; color: #a89070; font-size: 0.85rem;');
  status.setAttribute('data-stick-status', '');

  const actions = el('div', undefined, 'display: flex; flex-wrap: wrap; gap: 0.5rem;');
  if (entry.role === 'creditor' && !entry.settled) {
    const settle = makeButton('Settle this debt', 'btn-primary', () => {
      settle.disabled = true;
      status.textContent = 'Signing...';
      startSettlementProposal(entry.record, entry.recordId)
        .then(problem => {
          status.textContent =
            problem ?? 'Show the QR to the debtor. When their phone shows a confirmation, open that link here to finish.';
        })
        .finally(() => {
          settle.disabled = false;
        });
    });
    settle.setAttribute('data-action', 'settle');
    actions.appendChild(settle);
  }
  const check = makeButton('Check the halves', 'btn-secondary', () => {
    selectStickForMatch({ role: entry.role, recordHash: entry.recordHash });
    goTo('#match');
  });
  check.setAttribute('data-action', 'check');
  actions.appendChild(check);
  card.append(actions, status);

  return card;
}

function renderEmpty(): HTMLElement {
  const box = el('div', undefined, 'margin: 1.5rem 0; padding: 1rem; background: #120d07; border: 1px solid #5a3a1a; border-radius: 8px;');
  box.setAttribute('data-sticks-empty', '');
  box.appendChild(
    el(
      'p',
      'No sticks on this device yet. A stick shows up here after you cut one and the other person accepts it, or after you accept one yourself. Sticks are saved only in this browser.'
    )
  );
  const buttons = el('div', undefined, 'display: flex; flex-wrap: wrap; gap: 0.75rem;');
  const cut = makeButton('Cut a stick', 'btn-primary', () => goTo('#'));
  cut.setAttribute('data-action', 'cut');
  const story = makeButton('Play the Halloween story', 'btn-secondary', () => goTo('#story'));
  story.setAttribute('data-action', 'story');
  buttons.append(cut, story);
  box.appendChild(buttons);
  return box;
}

export async function renderSticksScreen(root: HTMLElement): Promise<void> {
  root.innerHTML = '';
  const container = el('div');
  container.className = 'v2-container';
  container.setAttribute('data-sticks-screen', '');
  container.appendChild(el('h1', 'My sticks'));
  root.appendChild(container);

  try {
    const entries = await loadStickEntries();
    if (entries.length === 0) {
      container.appendChild(renderEmpty());
      return;
    }
    container.appendChild(renderTotals(entries));
    for (const entry of entries) {
      container.appendChild(await renderCard(entry));
    }
  } catch (err) {
    const problem = el(
      'p',
      `Could not read the sticks on this device: ${err instanceof Error ? err.message : 'Unknown error'}`,
      'color: #f08070;'
    );
    problem.setAttribute('data-sticks-error', '');
    container.appendChild(problem);
  }
}
