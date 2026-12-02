// main.ts — Split Tally app entry point

import { generateKeypair, generateSecret, sha256, signRecord, base64urlEncode } from './crypto';
import { encodeHalf, decodeHalf, DecodeError } from './record';
import { describeStick, renderStick } from './draw';
import { renderQR } from './qr';
import { THEME_CSS } from './theme';
import { startIntroAnimation, animateBlade, animateSeamGlow, animateBurn } from './fx';
import type { TallyRecord, TallyHalf } from './record';
import type { StickGeometry as Geo } from './draw';

// ── Inject global styles ───────────────────────────────────────────────────

function injectStyles(): void {
  const s = document.createElement('style');
  s.textContent = THEME_CSS;
  document.head.appendChild(s);
}

// ── Safe DOM helpers ───────────────────────────────────────────────────────

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, cls?: string, text?: string
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function buildRecordCard(record: TallyRecord, verified: boolean): HTMLElement {
  const card = el('div', 'record-card');
  const title = el('p');
  title.appendChild(el('strong', undefined, `${record.amount}\u00a0${record.currency}`));
  title.appendChild(el('span', verified ? 'verified-label' : 'unverified-label',
    verified ? 'Verified' : 'Unverified'));
  card.appendChild(title);
  const fields: Array<[string, string]> = [
    ['Memo',     record.memo],
    ['Creditor', record.creditor],
    ['Debtor',   record.debtor],
    ['Date',     new Date(record.createdAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })],
  ];
  for (const [label, value] of fields) {
    const row = el('div', 'record-field');
    row.appendChild(el('span', 'record-label', label));
    row.appendChild(el('span', undefined, value));
    card.appendChild(row);
  }
  return card;
}

// ── Router ─────────────────────────────────────────────────────────────────

function getRoute(): 'intro' | 'cut' | 'match' {
  const hash = location.hash;
  if (!hash || hash === '#' || hash === '#/') {
    // Show intro only once per session
    if (sessionStorage.getItem('intro-seen')) return 'cut';
    return 'intro';
  }
  if (hash === '#match' || hash === '#cut') return hash.slice(1) as 'cut' | 'match';
  if (hash.length > 10) return 'match'; // half-URL
  return 'cut';
}

// ── Validation ─────────────────────────────────────────────────────────────

function validateAmount(v: string): string {
  if (!v.trim()) return 'Amount is required';
  if (v.includes('.')) return 'Amount must be a whole number, not a decimal';
  const n = parseInt(v, 10);
  if (isNaN(n) || !Number.isInteger(n) || n < 1 || n > 9999) return 'Amount must be a whole number from 1 to 9999';
  return '';
}
function validateCurrency(v: string): string {
  if (!v.trim()) return 'Currency label is required';
  if (v.trim().length > 8) return 'Currency label must be 8 characters or fewer';
  return '';
}
function validateMemo(v: string): string {
  if (!v.trim()) return 'Memo is required';
  if (v.trim().length > 80) return 'Memo must be 80 characters or fewer';
  return '';
}
function validateNickname(v: string, name: string): string {
  if (!v.trim()) return `${name} nickname is required`;
  if (v.trim().length > 30) return `${name} nickname must be 30 characters or fewer`;
  return '';
}

// ── Intro screen ───────────────────────────────────────────────────────────

function buildIntroScreen(root: HTMLElement): void {
  root.innerHTML = '';

  const screen = el('div', '');
  screen.id = 'intro-screen';

  const introCanvas = document.createElement('canvas');
  introCanvas.id = 'intro-canvas';
  screen.appendChild(introCanvas);

  const skipBtn = el('button', 'intro-skip', 'Skip →') as HTMLButtonElement;
  screen.appendChild(skipBtn);

  const content = el('div', 'intro-content');
  content.appendChild(el('p', 'intro-date', '16 October 1834'));
  content.appendChild(el('h1', 'intro-title', 'Split Tally'));

  const body = el('p', 'intro-body',
    'Parliament burned its old tally sticks. The fire took Parliament with it. One came back.');
  content.appendChild(body);

  const raiseBtn = el('button', 'btn-primary', 'Raise the stick') as HTMLButtonElement;
  content.appendChild(raiseBtn);

  screen.appendChild(content);
  root.appendChild(screen);

  const stopAnim = startIntroAnimation(introCanvas);

  function proceed(): void {
    stopAnim();
    sessionStorage.setItem('intro-seen', '1');
    location.hash = '#cut';
  }

  raiseBtn.addEventListener('click', proceed);
  skipBtn.addEventListener('click', proceed);
}

// ── Cut screen ─────────────────────────────────────────────────────────────

function buildCutScreen(root: HTMLElement): void {
  root.innerHTML = '';

  root.appendChild(el('h1', undefined, '✂ Split Tally'));
  root.appendChild(el('p', undefined, 'Cut a tamper-evident debt record as a medieval tally stick.'));
  root.appendChild(buildNav('cut'));
  root.appendChild(el('h2', undefined, 'Cut a New Stick'));

  const form = document.createElement('form');
  form.id = 'cut-form';
  form.setAttribute('autocomplete', 'off');
  form.setAttribute('novalidate', '');

  const grid = el('div', 'form-grid');
  grid.appendChild(buildField('f-amount',   'e-amount',   'Amount (1–9999)',                 'number', 'e.g. 500', '1', '9999'));
  grid.appendChild(buildField('f-currency', 'e-currency', 'Currency (1–8 chars)',            'text',   'e.g. GBP'));
  const memoF = buildField('f-memo', 'e-memo', 'Memo (1–80 chars)', 'text', 'e.g. three months rent');
  memoF.classList.add('full-width');
  grid.appendChild(memoF);
  grid.appendChild(buildField('f-creditor', 'e-creditor', 'Creditor nickname (1–30 chars)', 'text', 'e.g. Alice'));
  grid.appendChild(buildField('f-debtor',   'e-debtor',   'Debtor nickname (1–30 chars)',   'text', 'e.g. Bob'));
  form.appendChild(grid);

  const btnRow = el('div');
  btnRow.style.marginTop = '1rem';
  const btnCut = el('button', 'btn-primary', 'Cut the stick') as HTMLButtonElement;
  btnCut.type = 'submit'; btnCut.id = 'btn-cut'; btnCut.disabled = true;
  btnRow.appendChild(btnCut);
  form.appendChild(btnRow);
  root.appendChild(form);

  const resultArea = el('div');
  resultArea.id = 'result-area';
  resultArea.style.marginTop = '2rem';
  root.appendChild(resultArea);

  root.appendChild(buildFooter());
  wireValidation();
}

function buildField(id: string, errId: string, labelText: string, type: string,
                    placeholder: string, min?: string, max?: string): HTMLElement {
  const field = el('div', 'field');
  const label = el('label', undefined, labelText);
  label.htmlFor = id;
  field.appendChild(label);
  const input = document.createElement('input');
  input.id = id; input.type = type; input.placeholder = placeholder;
  if (min) input.min = min;
  if (max) input.max = max;
  if (type === 'number') input.step = '1';
  field.appendChild(input);
  const err = el('span', 'error'); err.id = errId;
  field.appendChild(err);
  return field;
}

function buildNav(active: 'cut' | 'match'): HTMLElement {
  const nav = document.createElement('nav');
  const cutLink = el('a', active === 'cut' ? 'active' : '', 'Cut');
  cutLink.href = '#cut';
  const matchLink = el('a', active === 'match' ? 'active' : '', 'Match');
  matchLink.href = '#match';
  nav.appendChild(cutLink);
  nav.appendChild(matchLink);
  return nav;
}

function buildFooter(): HTMLElement {
  const footer = document.createElement('footer');
  const licLink = el('a', undefined, 'MIT License');
  licLink.href = 'LICENSE.txt';
  footer.appendChild(licLink);
  footer.appendChild(el('span', undefined, 'Split Tally — a Kiroween 2026 entry'));
  return footer;
}

function wireValidation(): void {
  const form = document.getElementById('cut-form') as HTMLFormElement;
  const btn  = document.getElementById('btn-cut')  as HTMLButtonElement;
  const fields = ['amount', 'currency', 'memo', 'creditor', 'debtor'] as const;

  function validate(): boolean {
    const vals = {
      amount:   (document.getElementById('f-amount')   as HTMLInputElement).value,
      currency: (document.getElementById('f-currency') as HTMLInputElement).value,
      memo:     (document.getElementById('f-memo')     as HTMLInputElement).value,
      creditor: (document.getElementById('f-creditor') as HTMLInputElement).value,
      debtor:   (document.getElementById('f-debtor')   as HTMLInputElement).value,
    };
    const errors = {
      amount:   validateAmount(vals.amount),
      currency: validateCurrency(vals.currency),
      memo:     validateMemo(vals.memo),
      creditor: validateNickname(vals.creditor, 'Creditor'),
      debtor:   validateNickname(vals.debtor,   'Debtor'),
    };
    for (const f of fields) {
      (document.getElementById(`e-${f}`) as HTMLElement).textContent = errors[f];
    }
    return Object.values(errors).every(e => e === '');
  }

  form.addEventListener('input', () => { btn.disabled = !validate(); });
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!validate()) return;
    btn.disabled = true;
    btn.textContent = '';
    btn.appendChild(el('span', 'spinner'));
    btn.appendChild(document.createTextNode(' Cutting\u2026'));
    await cutStick();
    btn.textContent = 'Cut the stick';
    btn.disabled = false;
  });
}

async function cutStick(): Promise<void> {
  const amount   = parseInt((document.getElementById('f-amount')   as HTMLInputElement).value, 10);
  const currency = (document.getElementById('f-currency') as HTMLInputElement).value.trim();
  const memo     = (document.getElementById('f-memo')     as HTMLInputElement).value.trim();
  const creditor = (document.getElementById('f-creditor') as HTMLInputElement).value.trim();
  const debtor   = (document.getElementById('f-debtor')   as HTMLInputElement).value.trim();

  const { publicKey, privateKey } = await generateKeypair();
  const stockSec = generateSecret();
  const foilSec  = generateSecret();
  const stockHash = base64urlEncode(await sha256(stockSec));
  const foilHash  = base64urlEncode(await sha256(foilSec));

  const recordBase: TallyRecord = {
    amount, currency, memo, creditor, debtor,
    createdAt: new Date().toISOString(),
    stockHash, foilHash, publicKey, signature: '',
  };
  const signature = await signRecord(recordBase, privateKey);
  const record: TallyRecord = { ...recordBase, signature };

  const stockHalf: TallyHalf = { record, role: 'stock', secret: base64urlEncode(stockSec) };
  const foilHalf:  TallyHalf = { record, role: 'foil',  secret: base64urlEncode(foilSec) };

  const geometry = await describeStick(record);

  const result = document.getElementById('result-area')!;
  result.innerHTML = '';
  result.appendChild(el('h2', undefined, 'Your Tally Stick'));

  // Full stick canvas for the blade animation
  const fullWrap = el('div', 'canvas-wrap');
  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = 480; fullCanvas.height = 120;
  fullWrap.appendChild(fullCanvas);
  result.appendChild(fullWrap);

  const footnote = el('p', 'footnote');
  footnote.innerHTML = 'Notch widths follow the 12th-century <em>Dialogue concerning the Exchequer</em> (source not independently verified).';
  result.appendChild(footnote);

  // Build a splitY lookup for the blade animation
  const H = fullCanvas.height;
  const segCount = geometry.splitPath.length;
  const splitYFn = (xFraction: number) => {
    const i = Math.min(Math.floor(xFraction * segCount), segCount - 1);
    return (H / 2) + geometry.splitPath[i] * (H / geometry.stickHeight);
  };

  // Animate blade sweep
  await animateBlade(
    fullCanvas,
    () => renderStick(fullCanvas, geometry, 'full'),
    splitYFn
  );

  // Briefly show the full stick, then reveal halves
  const halvesArea = el('div');
  halvesArea.id = 'halves-area';
  halvesArea.style.display = 'none';
  result.appendChild(halvesArea);

  setTimeout(async () => {
    await buildHalves(halvesArea, stockHalf, foilHalf, geometry);
    halvesArea.style.display = '';
  }, 300);
}

async function buildHalves(container: HTMLElement, stockHalf: TallyHalf, foilHalf: TallyHalf, geometry: Geo): Promise<void> {
  const halvesGrid = el('div', 'halves');

  for (const half of [stockHalf, foilHalf]) {
    const isStock = half.role === 'stock';
    const panel = el('div', 'half-panel');
    panel.appendChild(el('h3', undefined, isStock ? 'Stock \u2014 creditor\u2019s half' : 'Foil \u2014 debtor\u2019s half'));

    const canvasWrap = el('div', 'canvas-wrap');
    const halfCanvas = document.createElement('canvas');
    halfCanvas.width = 480; halfCanvas.height = 120;
    canvasWrap.appendChild(halfCanvas);
    panel.appendChild(canvasWrap);
    renderStick(halfCanvas, geometry, half.role);

    const url = `${location.origin}${location.pathname}#${encodeHalf(half)}`;
    const actions = el('div', 'half-actions');

    const copyBtn = el('button', 'btn-secondary', '\uD83D\uDCCB Copy Link') as HTMLButtonElement;
    const copyFb  = el('span', 'copy-feedback');
    copyBtn.addEventListener('click', () => {
      navigator.clipboard.writeText(url).then(() => {
        copyFb.textContent = 'Copied!';
        setTimeout(() => { copyFb.textContent = ''; }, 2000);
      });
    });
    actions.appendChild(copyBtn);
    actions.appendChild(copyFb);

    const saveBtn = el('button', 'btn-secondary', '\uD83D\uDCBE Save PNG') as HTMLButtonElement;
    saveBtn.addEventListener('click', () => saveCanvas(halfCanvas, `tally-${half.role}.png`));
    actions.appendChild(saveBtn);
    panel.appendChild(actions);

    const qrWrap = el('div', 'qr-wrap');
    const qrCanvas = document.createElement('canvas');
    qrWrap.appendChild(qrCanvas);
    panel.appendChild(qrWrap);
    await renderQR(qrCanvas, url);

    halvesGrid.appendChild(panel);
  }

  container.appendChild(halvesGrid);

  const disclaimer = el('div', 'disclaimer');
  disclaimer.textContent = 'Honest limits: Tampering is detected by comparing both halves and verifying the cryptographic signature. This is not proof of authorship and not a legal document.';
  container.appendChild(disclaimer);
}

function saveCanvas(canvas: HTMLCanvasElement, filename: string): void {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
  }, 'image/png');
}

// ── Match screen ───────────────────────────────────────────────────────────

function buildMatchScreen(root: HTMLElement, prefilledFragment?: string): void {
  root.innerHTML = '';
  root.appendChild(el('h1', undefined, '✂ Split Tally'));
  root.appendChild(el('p', undefined, 'Bring two halves together to verify they match.'));
  root.appendChild(buildNav('match'));
  root.appendChild(el('h2', undefined, 'Match Halves'));

  const rowA = buildPasteRow('paste-a', 'First half URL', 'preview-a');
  const rowB = buildPasteRow('paste-b', 'Second half URL', 'preview-b');
  root.appendChild(rowA);
  root.appendChild(rowB);

  const btnRow = el('div');
  btnRow.style.cssText = 'display:flex;gap:0.75rem;flex-wrap:wrap;';
  const verifyBtn = el('button', 'btn-primary', 'Verify') as HTMLButtonElement;
  verifyBtn.id = 'btn-verify';
  const forgeBtn = el('button', 'btn-danger', '\uD83D\uDD28 Forge it yourself') as HTMLButtonElement;
  forgeBtn.id = 'btn-forge';
  btnRow.appendChild(verifyBtn);
  btnRow.appendChild(forgeBtn);
  root.appendChild(btnRow);

  const matchResult = el('div');
  matchResult.id = 'match-result';
  matchResult.style.marginTop = '1rem';
  root.appendChild(matchResult);

  const disclaimer = el('div', 'disclaimer');
  disclaimer.textContent = 'Honest limits: Tampering is detected by comparing both halves and verifying the cryptographic signature. This is not proof of authorship and not a legal document.';
  root.appendChild(disclaimer);
  root.appendChild(buildFooter());

  if (prefilledFragment) {
    const ta = document.getElementById('paste-a') as HTMLTextAreaElement;
    ta.value = `${location.origin}${location.pathname}#${prefilledFragment}`;
    updateHalfPreview('preview-a', prefilledFragment);
  }

  (document.getElementById('paste-a') as HTMLTextAreaElement).addEventListener('input', (e) => {
    updateHalfPreview('preview-a', fragmentFromURL((e.target as HTMLTextAreaElement).value.trim()));
  });
  (document.getElementById('paste-b') as HTMLTextAreaElement).addEventListener('input', (e) => {
    updateHalfPreview('preview-b', fragmentFromURL((e.target as HTMLTextAreaElement).value.trim()));
  });

  verifyBtn.addEventListener('click', runMatch);
  forgeBtn.addEventListener('click', runForge);
}

function buildPasteRow(inputId: string, labelText: string, previewId: string): HTMLElement {
  const row = el('div', 'paste-row');
  const lbl = el('label', undefined, labelText);
  lbl.htmlFor = inputId;
  row.appendChild(lbl);
  const ta = document.createElement('textarea');
  ta.id = inputId;
  ta.placeholder = 'Paste a half-URL \u2014 https://\u2026#eyJ\u2026';
  row.appendChild(ta);
  const preview = el('div');
  preview.id = previewId;
  row.appendChild(preview);
  return row;
}

function updateHalfPreview(containerId: string, fragment: string): void {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = '';
  if (!fragment) return;

  let half: TallyHalf;
  try {
    half = decodeHalf(fragment);
  } catch (err) {
    if (err instanceof DecodeError) {
      const msg = el('p', 'error'); msg.textContent = err.message;
      container.appendChild(msg);
    }
    return;
  }

  describeStick(half.record).then((geometry) => {
    const wrap = el('div', 'canvas-wrap');
    wrap.style.marginTop = '0.5rem';
    const c = document.createElement('canvas');
    c.width = 480; c.height = 120;
    wrap.appendChild(c);
    container.appendChild(wrap);
    renderStick(c, geometry, half.role);
  }).catch(() => {});

  container.appendChild(buildRecordCard(half.record, false));
}

function fragmentFromURL(url: string): string {
  const idx = url.indexOf('#');
  return idx === -1 ? url.trim() : url.slice(idx + 1).trim();
}

async function runMatch(): Promise<void> {
  const { matchHalves } = await import('./match');
  const rawA = (document.getElementById('paste-a') as HTMLTextAreaElement).value.trim();
  const rawB = (document.getElementById('paste-b') as HTMLTextAreaElement).value.trim();
  const resultDiv = document.getElementById('match-result')!;

  if (!rawA || !rawB) {
    resultDiv.innerHTML = '';
    resultDiv.appendChild(el('div', 'banner fail', 'Please paste both half-URLs first.'));
    return;
  }

  let halfA: TallyHalf, halfB: TallyHalf;
  try { halfA = decodeHalf(fragmentFromURL(rawA)); }
  catch (err) {
    resultDiv.innerHTML = '';
    resultDiv.appendChild(el('div', 'banner fail',
      `First half: ${err instanceof DecodeError ? err.message : 'Could not decode.'}`));
    return;
  }
  try { halfB = decodeHalf(fragmentFromURL(rawB)); }
  catch (err) {
    resultDiv.innerHTML = '';
    resultDiv.appendChild(el('div', 'banner fail',
      `Second half: ${err instanceof DecodeError ? err.message : 'Could not decode.'}`));
    return;
  }

  resultDiv.innerHTML = '';
  resultDiv.appendChild(el('span', 'spinner'));

  const [geoA, geoB, matchResult] = await Promise.all([
    describeStick(halfA.record).catch(() => null),
    describeStick(halfB.record).catch(() => null),
    matchHalves(halfA, halfB),
  ]);

  resultDiv.innerHTML = '';

  const banner = el('div', matchResult.ok ? 'banner ok' : 'banner fail');
  banner.textContent = matchResult.ok
    ? '\u2713 Verified \u2014 the halves match.'
    : `\u2717 Tampered \u2014 ${matchResult.message} (step ${matchResult.failedStep})`;
  resultDiv.appendChild(banner);

  resultDiv.appendChild(buildRecordCard(halfA.record, matchResult.ok));

  if (geoA && geoB) {
    // Identify stock/foil so we always render stock on top
    const stockHalf = halfA.role === 'stock' ? halfA : halfB;
    const foilHalf  = halfA.role === 'foil'  ? halfA : halfB;
    const stockGeo  = halfA.role === 'stock' ? geoA  : geoB;
    const foilGeo   = halfA.role === 'foil'  ? geoA  : geoB;

    const matchCanvases = el('div', 'match-canvases');

    // Invisible spacer sets container flow height
    const spacer = document.createElement('canvas');
    spacer.width = 480; spacer.height = 120;
    spacer.style.cssText = 'width:100%;height:auto;display:block;visibility:hidden;';
    matchCanvases.appendChild(spacer);

    const topWrap = el('div', 'match-canvas-top');
    const topCanvas = document.createElement('canvas');
    topCanvas.width = 480; topCanvas.height = 120;
    topWrap.appendChild(topCanvas);
    renderStick(topCanvas, stockGeo, stockHalf.role);

    const botWrap = el('div', 'match-canvas-bottom');
    const botCanvas = document.createElement('canvas');
    botCanvas.width = 480; botCanvas.height = 120;
    botWrap.appendChild(botCanvas);
    renderStick(botCanvas, foilGeo, foilHalf.role);

    // Seam glow canvas (overlaid, transparent)
    const seamCanvas = document.createElement('canvas');
    seamCanvas.width = 480; seamCanvas.height = 120;
    seamCanvas.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:auto;pointer-events:none;z-index:6;';
    const seamDiv = el('div', 'seam-glow');

    matchCanvases.appendChild(topWrap);
    matchCanvases.appendChild(botWrap);
    matchCanvases.appendChild(seamDiv);
    matchCanvases.appendChild(seamCanvas);
    resultDiv.appendChild(matchCanvases);

    // Build splitY function for seam glow
    const H = topCanvas.height;
    const segCount = stockGeo.splitPath.length;
    const seamSplitY = (xFraction: number) => {
      const i = Math.min(Math.floor(xFraction * segCount), segCount - 1);
      return (H / 2) + stockGeo.splitPath[i] * (H / stockGeo.stickHeight);
    };

    // Trigger CSS transitions
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        matchCanvases.classList.add(matchResult.ok ? 'verified' : 'tampered');
        if (matchResult.ok) {
          // After the CSS transition, run the canvas glow
          setTimeout(() => {
            animateSeamGlow(seamCanvas, seamSplitY).then(() => {
              // Show "Settle the debt: burn the stick" button
              showBurnButton(resultDiv, stockGeo);
            });
          }, 700);
        }
      });
    });
  }
}

function showBurnButton(resultDiv: HTMLElement, geometry: Geo): void {
  // Avoid adding it twice
  if (document.getElementById('burn-section')) return;

  const section = el('div');
  section.id = 'burn-section';
  section.style.marginTop = '1.5rem';

  section.appendChild(el('h3', undefined, 'Settle the debt'));

  const note = el('p', 'ceremony-note',
    'This is a ceremony only. It does not delete any links; both half-URLs remain valid.');
  section.appendChild(note);

  const burnBtn = el('button', 'btn-burn', '\uD83D\uDD25 Burn the stick') as HTMLButtonElement;
  section.appendChild(burnBtn);

  const burnWrap = el('div', 'burn-wrap');
  burnWrap.style.display = 'none';
  const burnCanvas = document.createElement('canvas');
  burnCanvas.width = 480; burnCanvas.height = 120;
  burnWrap.appendChild(burnCanvas);
  section.appendChild(burnWrap);

  burnBtn.addEventListener('click', async () => {
    burnBtn.disabled = true;
    burnWrap.style.display = '';
    renderStick(burnCanvas, geometry, 'full');
    await animateBurn(burnCanvas);
    burnBtn.style.display = 'none';

    const ashMsg = el('p', 'ceremony-note',
      'The debt is ceremonially settled. The links still exist \u2014 keep them as a record.');
    section.appendChild(ashMsg);
  });

  resultDiv.appendChild(section);
}

// ── Forge demo ─────────────────────────────────────────────────────────────

async function runForge(): Promise<void> {
  const { getDemoPair } = await import('./forge');
  const { stockHalf, foilHalf } = await getDemoPair();

  const forgedRecord = { ...stockHalf.record, amount: stockHalf.record.amount + 1 };
  const forgedStock: TallyHalf = { ...stockHalf, record: forgedRecord };

  const stockURL = `${location.origin}${location.pathname}#${encodeHalf(forgedStock)}`;
  const foilURL  = `${location.origin}${location.pathname}#${encodeHalf(foilHalf)}`;

  (document.getElementById('paste-a') as HTMLTextAreaElement).value = stockURL;
  (document.getElementById('paste-b') as HTMLTextAreaElement).value = foilURL;
  updateHalfPreview('preview-a', fragmentFromURL(stockURL));
  updateHalfPreview('preview-b', fragmentFromURL(foilURL));
  await runMatch();
}

// ── Bootstrap ──────────────────────────────────────────────────────────────

function bootstrap(): void {
  injectStyles();
  const root = document.getElementById('app')!;

  function render(): void {
    const hash = location.hash;
    const route = getRoute();

    if (route === 'intro') {
      buildIntroScreen(root);
      return;
    }
    if (route === 'match') {
      const fragment = hash.startsWith('#') ? hash.slice(1) : '';
      const prefill = (fragment && fragment !== 'match') ? fragment : undefined;
      buildMatchScreen(root, prefill);
      return;
    }
    buildCutScreen(root);
  }

  render();
  window.addEventListener('hashchange', render);
}

bootstrap();
