/**
 * Settle screens: the creditor starts, the debtor signs, the creditor confirms.
 * All user text goes through textContent.
 */

import type { TallyRecord, TallySettlement } from '../record-v2';
import { showQRFullscreen } from '../qr-display';
import { retrievePrivateKey } from '../crypto-v2';
import { computeV2DrawingSeed } from '../draw-adapter';
import { describeStickWithSeed, renderStick } from '../draw';
import {
  MSG_NO_CREDITOR_KEY,
  MSG_NO_DEBTOR_KEY,
  MSG_WRONG_KEY,
  computeRecordHash,
  confirmProposal,
  createProposal,
  decodeConfirmation,
  decodeProposal,
  encodeConfirmation,
  encodeProposal,
  keyMatchesPublicKey,
  normalizeRecord,
  verifyProposal,
  verifySettlement,
  type RawRecord,
  type SettlementProposal,
} from '../settlement';
import { findLocalRecord, loadVerifiedSettlement, saveSettlement } from '../settlement-store';
import { animateStamp } from '../stick-fx';

// ── Small DOM helpers ──

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, css?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (css) node.style.cssText = css;
  return node;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : 'Unknown error';
}

function settlementUrl(prefix: 's' | 'c', encoded: string): string {
  return `${location.origin}${location.pathname}#${prefix}=${encoded}`;
}

/** The encoded part of the current #s= or #c= fragment. */
function fragmentValue(prefix: 's' | 'c'): string {
  const hash = location.hash;
  return hash.startsWith(`#${prefix}=`) ? hash.slice(3) : '';
}

/** Accept a whole pasted link or just the encoded part. */
function extractEncoded(input: string, prefix: 's' | 'c'): string | null {
  const text = input.trim();
  const at = text.indexOf(`#${prefix}=`);
  if (at >= 0) return text.slice(at + 3).trim() || null;
  return /^[A-Za-z0-9_-]+$/.test(text) ? text : null;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function makeBox(root: HTMLElement, title: string): HTMLElement {
  const box = el('div', undefined, 'max-width: 600px; margin: 2rem auto; padding: 1rem;');
  box.className = 'v2-container';
  box.setAttribute('data-settle-screen', '');
  box.appendChild(el('h1', title));
  root.appendChild(box);
  return box;
}

function showProblem(box: HTMLElement, text: string, heading = 'Not settled'): void {
  box.querySelectorAll('[data-settle-dynamic]').forEach(n => n.remove());
  const wrap = el('div');
  wrap.setAttribute('data-settle-dynamic', '');
  wrap.appendChild(el('h2', heading));
  const banner = el('div', text);
  banner.className = 'banner fail';
  banner.setAttribute('data-settle-error', '');
  wrap.appendChild(banner);
  const back = el('button', 'Go to Match');
  back.className = 'btn-secondary';
  back.style.marginTop = '1.5rem';
  back.addEventListener('click', () => {
    location.hash = '#match';
  });
  wrap.appendChild(back);
  box.appendChild(wrap);
}

// ── Settled stamp ──

/** The SETTLED stamp. Only call this with a settlement that passed verifySettlement. */
export function createSettledStamp(): HTMLElement {
  const stamp = el(
    'div',
    'SETTLED',
    'position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%) rotate(-10deg); ' +
      'padding: 0.2rem 1rem; border: 4px double #4ade80; border-radius: 6px; color: #4ade80; ' +
      'background: rgba(13, 10, 7, 0.7); font-size: 2rem; font-weight: bold; letter-spacing: 0.2em; ' +
      'pointer-events: none;'
  );
  stamp.setAttribute('data-settled-stamp', '');
  return stamp;
}

export function describeSettlement(settlement: TallySettlement, currency: string): HTMLElement {
  const p = el(
    'p',
    `Settled: ${settlement.amount} ${currency} on ${formatDate(settlement.timestamp)}. The creditor and the debtor both signed.`
  );
  p.setAttribute('data-settlement-note', '');
  p.style.cssText = 'margin: 0 0 0.5rem; color: #4ade80;';
  return p;
}

/** Put the stamp on the joined stick if this phone holds a settlement that verifies. Returns the stamp, or null. */
export async function addSettledStampIfSettled(wrapper: HTMLElement, record: RawRecord): Promise<HTMLElement | null> {
  try {
    const settled = await loadVerifiedSettlement(record);
    if (!settled) return null;
    const stamp = createSettledStamp();
    wrapper.appendChild(stamp);
    return stamp;
  } catch {
    // No stamp when the state cannot be read.
    return null;
  }
}

async function appendSettledStick(box: HTMLElement, record: TallyRecord, settlement: TallySettlement): Promise<void> {
  const wrap = el('div', undefined, 'position: relative; max-width: 480px; width: 100%; margin: 1.5rem auto;');
  const canvas = el('canvas', undefined, 'display: block; width: 100%; height: auto;');
  canvas.width = 480;
  canvas.height = 120;
  const seed = await computeV2DrawingSeed(record);
  renderStick(canvas, describeStickWithSeed(record.offer.amount, seed), 'full');
  wrap.appendChild(canvas);
  const stamp = createSettledStamp();
  wrap.appendChild(stamp);
  box.appendChild(wrap);
  box.appendChild(describeSettlement(settlement, record.offer.currency));
  animateStamp(stamp);
}

// ── Creditor: start a settlement proposal ──

async function showProposalQR(record: TallyRecord, proposal: SettlementProposal): Promise<void> {
  const url = settlementUrl('s', encodeProposal(proposal));
  await showQRFullscreen(url, {
    title: `Settle ${record.offer.amount} ${record.offer.currency}`,
    subtitle: 'The debtor scans this with their phone camera and opens the link',
    warning: 'Show this only to the debtor',
    errorCorrectionLevel: 'L',
  });
}

/**
 * Start the proposal flow for one stick held by this phone as creditor: check the saved key,
 * sign the proposal and show its QR. Returns a message for the person when it cannot start,
 * or null once the QR was shown. Never throws.
 */
export async function startSettlementProposal(record: TallyRecord, recordId: string): Promise<string | null> {
  try {
    const key = await retrievePrivateKey('creditor', recordId);
    if (!key) return MSG_NO_CREDITOR_KEY;
    if (!(await keyMatchesPublicKey(key, record.offer.creditorPublicKey))) return MSG_WRONG_KEY;
    const proposal = await createProposal(record, key);
    await showProposalQR(record, proposal);
    return null;
  } catch (err) {
    return `Could not create the settlement: ${messageOf(err)}`;
  }
}

// ── Creditor: the Settle section on the Match screen ──

/** Add the settle section under a verified match. Never throws. */
export async function appendSettleSection(parent: HTMLElement, rawRecord: RawRecord): Promise<void> {
  const section = el(
    'div',
    undefined,
    'margin-top: 1.5rem; padding: 1rem; background: #1a1a1a; border: 1px solid #5a3a1a; border-radius: 4px; line-height: 1.6;'
  );
  section.setAttribute('data-settle-section', '');
  parent.appendChild(section);

  const note = (kind: string, text: string): void => {
    const p = el('p', text, 'margin: 0;');
    p.setAttribute('data-settle-note', kind);
    section.appendChild(p);
  };

  try {
    const record = normalizeRecord(rawRecord);

    const settled = await loadVerifiedSettlement(record);
    if (settled) {
      section.appendChild(describeSettlement(settled, record.offer.currency));
      return;
    }

    const recordHash = await computeRecordHash(record);
    const mine = await findLocalRecord('creditor', recordHash);
    if (!mine) {
      note('not-creditor', "Only the creditor's phone can start settling this debt.");
      return;
    }

    const key = await retrievePrivateKey('creditor', mine.recordId);
    if (!key) {
      note('no-key', MSG_NO_CREDITOR_KEY);
      return;
    }
    if (!(await keyMatchesPublicKey(key, record.offer.creditorPublicKey))) {
      note('wrong-key', MSG_WRONG_KEY);
      return;
    }

    const button = el('button', 'Settle the debt');
    button.type = 'button';
    button.id = 'btn-settle';
    button.className = 'btn-primary';
    const status = el('p', '', 'margin: 0.5rem 0 0; color: #a89070;');
    status.setAttribute('data-settle-status', '');

    button.addEventListener('click', async () => {
      button.disabled = true;
      status.textContent = 'Signing...';
      try {
        const proposal = await createProposal(record, key);
        status.textContent =
          'Show this QR to the debtor. Their phone checks it and shows a confirmation QR. Open that link here to finish.';
        await showProposalQR(record, proposal);
      } catch (err) {
        status.textContent = `Could not create the settlement: ${messageOf(err)}`;
      } finally {
        button.disabled = false;
      }
    });

    section.appendChild(button);
    section.appendChild(status);

    // Fallback when the camera route is awkward: paste the debtor's confirmation link.
    const pasteLabel = el('label', "Debtor's confirmation link", 'display: block; margin-top: 1rem; font-size: 0.85rem; color: #a89070;');
    const paste = el('textarea', undefined, 'width: 100%; min-height: 60px; margin-top: 0.25rem; font-family: monospace; font-size: 0.8rem;');
    paste.id = 'settle-paste';
    pasteLabel.htmlFor = 'settle-paste';
    const openBtn = el('button', 'Open confirmation');
    openBtn.type = 'button';
    openBtn.id = 'btn-open-confirmation';
    openBtn.className = 'btn-secondary';
    openBtn.style.marginTop = '0.5rem';
    openBtn.addEventListener('click', () => {
      const encoded = extractEncoded(paste.value, 'c');
      if (!encoded) {
        status.textContent = 'That is not a confirmation link.';
        return;
      }
      location.hash = `#c=${encoded}`;
    });
    section.appendChild(pasteLabel);
    section.appendChild(paste);
    section.appendChild(openBtn);
  } catch (err) {
    note('error', `Could not check the settlement state: ${messageOf(err)}`);
  }
}

// ── Debtor: #s= ──

async function showConfirmationQR(record: TallyRecord, settlement: TallySettlement): Promise<void> {
  const url = settlementUrl('c', encodeConfirmation(settlement));
  await showQRFullscreen(url, {
    title: `Confirmed: ${record.offer.amount} ${record.offer.currency}`,
    subtitle: 'The creditor scans this with their phone camera and opens the link',
    warning: 'Show this only to the creditor',
    errorCorrectionLevel: 'L',
  });
}

function addConfirmationButtons(box: HTMLElement, record: TallyRecord, settlement: TallySettlement): void {
  const wrap = el('div', undefined, 'display: flex; flex-direction: column; gap: 0.75rem; margin-top: 1.5rem;');
  wrap.setAttribute('data-settle-dynamic', '');

  const qrBtn = el('button', 'Show confirmation QR');
  qrBtn.type = 'button';
  qrBtn.id = 'btn-show-confirmation';
  qrBtn.className = 'btn-primary';
  qrBtn.addEventListener('click', async () => {
    try {
      await showConfirmationQR(record, settlement);
    } catch (err) {
      alert(`Error generating QR: ${messageOf(err)}`);
    }
  });
  wrap.appendChild(qrBtn);

  const matchBtn = el('button', 'Go to Match');
  matchBtn.type = 'button';
  matchBtn.className = 'btn-secondary';
  matchBtn.addEventListener('click', () => {
    location.hash = '#match';
  });
  wrap.appendChild(matchBtn);

  box.appendChild(wrap);
}

export async function renderSettleProposalScreen(root: HTMLElement): Promise<void> {
  root.innerHTML = '';
  const box = makeBox(root, 'Settle the debt');

  try {
    const proposal = decodeProposal(fragmentValue('s'));

    const local = await findLocalRecord('debtor', proposal.recordHash);
    if (!local) {
      showProblem(
        box,
        'This phone does not hold the debtor half of that stick. Open the link in the browser where you accepted the stick.'
      );
      return;
    }
    const { record } = local;

    const already = await loadVerifiedSettlement(record);
    if (already) {
      const wrap = el('div');
      wrap.setAttribute('data-settle-dynamic', '');
      wrap.appendChild(el('h2', 'Already signed'));
      wrap.appendChild(
        el('p', 'You already signed this settlement on this phone. Show the confirmation QR to the creditor if they still need it.')
      );
      box.appendChild(wrap);
      addConfirmationButtons(box, record, already);
      return;
    }

    const verdict = await verifyProposal(record, proposal);
    if (!verdict.ok) {
      showProblem(box, `This settlement request cannot be used: ${verdict.reason}`);
      return;
    }

    const key = await retrievePrivateKey('debtor', local.recordId);
    if (!key) {
      showProblem(box, MSG_NO_DEBTOR_KEY);
      return;
    }
    if (!(await keyMatchesPublicKey(key, record.debtorPublicKey))) {
      showProblem(box, MSG_WRONG_KEY);
      return;
    }

    const wrap = el('div');
    wrap.setAttribute('data-settle-dynamic', '');

    const question = el('h2', `Settle ${record.offer.amount} ${record.offer.currency}?`);
    question.id = 'settle-question';
    wrap.appendChild(question);

    const card = el('div');
    card.className = 'record-card';
    const rows: Array<[string, string]> = [
      ['Memo', record.offer.memo],
      ['Creditor', record.offer.creditor],
      ['Debtor', record.offer.debtor],
      ['Agreed on', formatDate(record.offer.createdAt)],
      ['Settlement requested', formatDate(proposal.timestamp)],
    ];
    for (const [label, value] of rows) {
      const row = el('div');
      row.className = 'record-field';
      const l = el('span', `${label}:`);
      l.className = 'record-label';
      row.appendChild(l);
      row.appendChild(el('span', value));
      card.appendChild(row);
    }
    wrap.appendChild(card);

    wrap.appendChild(
      el(
        'p',
        'The creditor signature is valid. If you sign, you confirm this debt is paid. It does not prove that money moved.',
        'margin-top: 1rem; color: #a89070;'
      )
    );

    const status = el('p', '', 'color: #f87171;');
    status.setAttribute('data-settle-status', '');

    const signBtn = el('button', 'Sign and confirm');
    signBtn.type = 'button';
    signBtn.id = 'btn-settle-sign';
    signBtn.className = 'btn-primary';
    signBtn.style.cssText = 'margin-top: 1rem; width: 100%;';
    signBtn.addEventListener('click', async () => {
      signBtn.disabled = true;
      status.textContent = '';
      try {
        const settlement = await confirmProposal(record, proposal, key);
        await saveSettlement('debtor', local.recordId, settlement);

        box.querySelectorAll('[data-settle-dynamic]').forEach(n => n.remove());
        const done = el('div');
        done.setAttribute('data-settle-dynamic', '');
        done.appendChild(el('h2', 'Signed'));
        done.appendChild(
          el('p', 'Show the confirmation QR to the creditor. Their phone checks both signatures before it marks the stick settled.')
        );
        box.appendChild(done);
        addConfirmationButtons(box, record, settlement);
        await showConfirmationQR(record, settlement);
      } catch (err) {
        status.textContent = `Could not sign: ${messageOf(err)}`;
        signBtn.disabled = false;
      }
    });

    const cancelBtn = el('button', 'Cancel');
    cancelBtn.type = 'button';
    cancelBtn.id = 'btn-settle-cancel';
    cancelBtn.className = 'btn-secondary';
    cancelBtn.style.cssText = 'margin-top: 0.75rem; width: 100%;';
    cancelBtn.addEventListener('click', () => {
      location.hash = '#match';
    });

    wrap.appendChild(signBtn);
    wrap.appendChild(cancelBtn);
    wrap.appendChild(status);
    box.appendChild(wrap);
  } catch (err) {
    showProblem(box, messageOf(err));
  }
}

// ── Creditor: #c= ──

export async function renderSettleConfirmScreen(root: HTMLElement): Promise<void> {
  root.innerHTML = '';
  const box = makeBox(root, 'Settlement');

  try {
    const confirmation = decodeConfirmation(fragmentValue('c'));

    const local = await findLocalRecord('creditor', confirmation.recordHash);
    if (!local) {
      showProblem(
        box,
        'This phone does not hold the creditor half of that stick. Open the link in the browser where you cut the stick.'
      );
      return;
    }

    // Both signatures must verify before anything is stored or stamped.
    const verdict = await verifySettlement(local.record, confirmation);
    if (!verdict.ok) {
      showProblem(box, `This confirmation is not valid, so the stick is not settled: ${verdict.reason}`);
      return;
    }

    const alreadyStored = local.settlement ? await verifySettlement(local.record, local.settlement) : null;
    const settlement = alreadyStored && alreadyStored.ok && local.settlement ? local.settlement : confirmation;
    if (settlement === confirmation) {
      await saveSettlement('creditor', local.recordId, confirmation);
    }

    const wrap = el('div');
    wrap.setAttribute('data-settle-dynamic', '');
    wrap.appendChild(el('h2', 'Both signatures verified'));
    box.appendChild(wrap);
    await appendSettledStick(box, local.record, settlement);

    const matchBtn = el('button', 'Go to Match');
    matchBtn.type = 'button';
    matchBtn.className = 'btn-secondary';
    matchBtn.style.marginTop = '1rem';
    matchBtn.addEventListener('click', () => {
      location.hash = '#match';
    });
    box.appendChild(matchBtn);
  } catch (err) {
    showProblem(box, messageOf(err));
  }
}
