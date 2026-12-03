/**
 * Settlement through the real screen functions.
 *
 * Two phones are two fake IndexedDB databases (usePhone swaps the global one).
 * The DOM is a jsdom window. Only the QR drawing is replaced: the tests record the
 * links and options the screens pass to it instead of painting a canvas.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { JSDOM, VirtualConsole } from 'jsdom';
import { decodeConfirmation, decodeProposal, encodeConfirmation } from '../src/settlement';

interface Shown {
  url: string;
  options: { errorCorrectionLevel?: string; title?: string };
}

const captured = vi.hoisted(() => ({
  generated: [] as string[],
  shown: [] as Array<{ url: string; options: { errorCorrectionLevel?: string; title?: string } }>,
}));

vi.mock('../src/qr-display', () => ({
  generateQRDataURL: async (data: string) => {
    captured.generated.push(data);
    return 'data:image/png;base64,AAAA';
  },
  generateQRCanvas: async () => {},
  showQRFullscreen: async (url: string, options: { errorCorrectionLevel?: string; title?: string } = {}) => {
    captured.shown.push({ url, options });
  },
}));

interface App {
  db: typeof import('../src/db');
  store: typeof import('../src/settlement-store');
  cut: typeof import('../src/screens/cut');
  accept: typeof import('../src/screens/accept');
  complete: typeof import('../src/screens/complete');
  match: typeof import('../src/screens/match');
  settle: typeof import('../src/screens/settle');
}

const g = globalThis as unknown as Record<string, unknown>;

let app: App;
let phoneA: IDBFactory; // creditor
let phoneB: IDBFactory; // debtor

beforeEach(async () => {
  captured.generated.length = 0;
  captured.shown.length = 0;

  const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
    url: 'https://tally.test/app/',
    virtualConsole: new VirtualConsole(),
  });
  g.window = dom.window;
  g.document = dom.window.document;
  g.location = dom.window.location;
  g.alert = () => {};
  g.requestAnimationFrame = (cb: () => void) => setTimeout(cb, 0);

  vi.resetModules();
  app = {
    db: await import('../src/db'),
    store: await import('../src/settlement-store'),
    cut: await import('../src/screens/cut'),
    accept: await import('../src/screens/accept'),
    complete: await import('../src/screens/complete'),
    match: await import('../src/screens/match'),
    settle: await import('../src/screens/settle'),
  };

  phoneA = new IDBFactory();
  phoneB = new IDBFactory();
});

// ── Helpers ──

function usePhone(factory: IDBFactory): void {
  g.indexedDB = factory;
  app.db.resetDB();
}

function freshRoot(): HTMLElement {
  document.body.innerHTML = '';
  const root = document.createElement('main');
  document.body.appendChild(root);
  return root;
}

async function waitFor(cond: () => boolean, label: string, ms = 10000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return;
    await new Promise(r => setTimeout(r, 10));
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

function findButton(text: string): HTMLButtonElement | undefined {
  return Array.from(document.querySelectorAll('button')).find(b => b.textContent === text);
}

async function click(text: string): Promise<void> {
  await waitFor(() => !!findButton(text), `button "${text}"`);
  findButton(text)!.click();
}

function setHash(url: string): void {
  location.hash = url.slice(url.indexOf('#'));
}

function stamp(root: HTMLElement): Element | null {
  return root.querySelector('[data-settled-stamp]');
}

async function wipeKeys(factory: IDBFactory): Promise<void> {
  usePhone(factory);
  const db = await app.db.openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('keys', 'readwrite');
    tx.objectStore('keys').clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ── Steps through the real screens ──

async function cutStick(): Promise<string> {
  usePhone(phoneA);
  const root = freshRoot();
  await app.cut.renderCutScreen(root);
  (document.getElementById('f-amount') as HTMLInputElement).value = '50';
  (document.getElementById('f-currency') as HTMLInputElement).value = 'USD';
  (document.getElementById('f-memo') as HTMLInputElement).value = 'Lunch split';
  (document.getElementById('f-creditor') as HTMLInputElement).value = 'Alice';
  (document.getElementById('f-debtor') as HTMLInputElement).value = 'Bob';

  const before = captured.generated.length;
  (document.getElementById('btn-cut') as HTMLButtonElement).click();
  await waitFor(() => captured.generated.length > before, 'offer QR');
  const offerUrl = captured.generated[captured.generated.length - 1];
  expect(offerUrl).toContain('#o=');
  await click('Close');
  await waitFor(() => !!document.getElementById('scan-acceptance-btn'), 'waiting for acceptance');
  return offerUrl;
}

async function acceptStick(offerUrl: string): Promise<{ acceptUrl: string; foilHalfUrl: string }> {
  usePhone(phoneB);
  const root = freshRoot();
  setHash(offerUrl);
  await app.accept.renderAcceptScreen(root);

  const beforeAccept = captured.generated.length;
  await click('Accept & Sign');
  await waitFor(() => captured.generated.length > beforeAccept, 'acceptance QR');
  const acceptUrl = captured.generated[captured.generated.length - 1];
  expect(acceptUrl).toContain('#a=');
  await click('Close');
  await waitFor(() => (root.textContent ?? '').includes('Acceptance Complete'), 'acceptance complete');

  const beforeHalf = captured.generated.length;
  await click('Show My Half (QR)');
  await waitFor(() => captured.generated.length > beforeHalf, 'half QR');
  const foilHalfUrl = captured.generated[captured.generated.length - 1];
  expect(foilHalfUrl).toContain('#h=');
  await click('Close');

  return { acceptUrl, foilHalfUrl };
}

async function completeStick(acceptUrl: string): Promise<void> {
  usePhone(phoneA);
  const root = freshRoot();
  setHash(acceptUrl);
  await app.complete.renderCompleteScreen(root);
  await waitFor(() => (root.textContent ?? '').includes('Stick Complete'), 'stick complete', 15000);
}

async function buildStick(): Promise<{ foilHalfUrl: string }> {
  const offerUrl = await cutStick();
  const { acceptUrl, foilHalfUrl } = await acceptStick(offerUrl);
  await completeStick(acceptUrl);
  return { foilHalfUrl };
}

/** Creditor phone: load the foil half by link, verify, return the match root. */
async function matchOnCreditor(foilHalfUrl: string): Promise<HTMLElement> {
  usePhone(phoneA);
  const root = freshRoot();
  setHash(foilHalfUrl);
  await app.match.renderMatchScreen(root);
  await waitFor(() => (root.textContent ?? '').includes('Verified'), 'verified match');
  return root;
}

async function creditorProposes(root: HTMLElement): Promise<Shown> {
  const button = root.querySelector('#btn-settle') as HTMLButtonElement | null;
  expect(button).not.toBeNull();
  const before = captured.shown.length;
  button!.click();
  await waitFor(() => captured.shown.length > before, 'proposal QR');
  return captured.shown[captured.shown.length - 1];
}

async function debtorSigns(
  proposalUrl: string
): Promise<{ root: HTMLElement; shown: Shown; question: string | null | undefined }> {
  usePhone(phoneB);
  const root = freshRoot();
  setHash(proposalUrl);
  await app.settle.renderSettleProposalScreen(root);
  const sign = root.querySelector('#btn-settle-sign') as HTMLButtonElement | null;
  expect(sign).not.toBeNull();
  // The question is only on screen until the debtor signs; read it before clicking.
  const question = root.querySelector('#settle-question')?.textContent;
  const before = captured.shown.length;
  sign!.click();
  await waitFor(() => captured.shown.length > before, 'confirmation QR');
  return { root, shown: captured.shown[captured.shown.length - 1], question };
}

async function creditorOpens(confirmationUrl: string): Promise<HTMLElement> {
  usePhone(phoneA);
  const root = freshRoot();
  setHash(confirmationUrl);
  await app.settle.renderSettleConfirmScreen(root);
  return root;
}

async function storedSettlement(role: 'creditor' | 'debtor', factory: IDBFactory) {
  usePhone(factory);
  const rows = await app.store.listLocalRecords(role);
  expect(rows.length).toBe(1);
  return rows[0].settlement;
}

// ── Tests ──

describe('settlement through the real screens', () => {
  it('two phones settle: proposal, debtor signature, creditor confirmation, SETTLED stamp', async () => {
    const { foilHalfUrl } = await buildStick();

    // Creditor: verified match offers "Settle the debt"
    const matchRoot = await matchOnCreditor(foilHalfUrl);
    expect(findButton('Settle the debt')).toBeDefined();
    expect(stamp(matchRoot)).toBeNull();

    // Creditor signs; the proposal QR uses level L and stays small
    const proposal = await creditorProposes(matchRoot);
    expect(proposal.url).toContain('#s=');
    expect(proposal.options.errorCorrectionLevel).toBe('L');
    expect(proposal.url.length).toBeLessThan(800);
    expect(stamp(matchRoot)).toBeNull();
    expect(await storedSettlement('creditor', phoneA)).toBeNull();

    // Debtor: asked "Settle 50 USD?", signs
    const { root: debtorRoot, shown: confirmation, question } = await debtorSigns(proposal.url);
    expect(question).toBe('Settle 50 USD?');
    // After signing, the question is replaced by the "Signed" view
    expect(debtorRoot.querySelector('#settle-question')).toBeNull();
    expect(debtorRoot.textContent).toContain('Signed');
    expect(confirmation.url).toContain('#c=');
    expect(confirmation.options.errorCorrectionLevel).toBe('L');
    expect(confirmation.url.length).toBeLessThan(800);
    expect(stamp(debtorRoot)).toBeNull();

    // The creditor has not opened the confirmation yet: still not settled there
    expect(await storedSettlement('creditor', phoneA)).toBeNull();

    // Creditor opens the confirmation: both signatures verify, SETTLED
    const settledRoot = await creditorOpens(confirmation.url);
    expect(stamp(settledRoot)?.textContent).toBe('SETTLED');
    expect(await storedSettlement('creditor', phoneA)).not.toBeNull();

    // The stamp also shows over the joined stick on the Match screen
    usePhone(phoneA);
    const again = freshRoot();
    setHash('#match');
    await app.match.renderMatchScreen(again);
    (again.querySelector('#btn-verify') as HTMLButtonElement).click();
    await waitFor(() => !!stamp(again), 'stamp on the Match screen');
    expect(again.querySelector('#btn-settle')).toBeNull();
  }, 60000);

  it('a confirmation with a changed amount is rejected and nothing is stored', async () => {
    const { foilHalfUrl } = await buildStick();
    const matchRoot = await matchOnCreditor(foilHalfUrl);
    const proposal = await creditorProposes(matchRoot);
    const { shown } = await debtorSigns(proposal.url);

    const real = decodeConfirmation(shown.url.slice(shown.url.indexOf('#c=') + 3));
    const forgedUrl = `https://tally.test/app/#c=${encodeConfirmation({ ...real, amount: real.amount + 1 })}`;

    const root = await creditorOpens(forgedUrl);
    expect(stamp(root)).toBeNull();
    expect(root.querySelector('[data-settle-error]')).not.toBeNull();
    expect(await storedSettlement('creditor', phoneA)).toBeNull();
  }, 60000);

  it('a proposal without the debtor signature never shows SETTLED', async () => {
    const { foilHalfUrl } = await buildStick();
    const matchRoot = await matchOnCreditor(foilHalfUrl);
    const proposal = await creditorProposes(matchRoot);

    const fake = {
      ...decodeProposal(proposal.url.slice(proposal.url.indexOf('#s=') + 3)),
      debtorSignature: new Uint8Array(64),
    };
    const root = await creditorOpens(`https://tally.test/app/#c=${encodeConfirmation(fake)}`);
    expect(stamp(root)).toBeNull();
    expect(root.querySelector('[data-settle-error]')).not.toBeNull();
    expect(await storedSettlement('creditor', phoneA)).toBeNull();

    // The proposal link opened on the creditor phone does not sign either
    usePhone(phoneA);
    const creditorView = freshRoot();
    setHash(proposal.url);
    await app.settle.renderSettleProposalScreen(creditorView);
    expect(creditorView.querySelector('#btn-settle-sign')).toBeNull();
    expect(stamp(creditorView)).toBeNull();
  }, 60000);

  it('a phone without the right private key cannot sign', async () => {
    const { foilHalfUrl } = await buildStick();
    const matchRoot = await matchOnCreditor(foilHalfUrl);
    const proposal = await creditorProposes(matchRoot);

    // A stranger phone has no debtor half at all
    usePhone(new IDBFactory());
    const stranger = freshRoot();
    setHash(proposal.url);
    await app.settle.renderSettleProposalScreen(stranger);
    expect(stranger.querySelector('#btn-settle-sign')).toBeNull();
    expect(stranger.querySelector('[data-settle-error]')).not.toBeNull();

    // The debtor phone lost its key (an old stick): clear message, no sign button
    await wipeKeys(phoneB);
    const oldDebtor = freshRoot();
    setHash(proposal.url);
    await app.settle.renderSettleProposalScreen(oldDebtor);
    expect(oldDebtor.querySelector('#btn-settle-sign')).toBeNull();
    expect(oldDebtor.querySelector('[data-settle-error]')?.textContent).toContain('no saved debtor key');
  }, 60000);

  it('an old stick without a stored creditor key shows a message instead of the Settle button', async () => {
    const { foilHalfUrl } = await buildStick();
    await wipeKeys(phoneA);

    const root = await matchOnCreditor(foilHalfUrl);
    expect(root.querySelector('#btn-settle')).toBeNull();
    expect(findButton('Settle the debt')).toBeUndefined();
    expect(root.querySelector('[data-settle-note="no-key"]')?.textContent).toContain('no saved creditor key');
  }, 60000);
});
