/**
 * Story mode - Halloween resurrection narrative (T16 Part A)
 * Three eras, six scenes each, in-memory keys only (never touches IndexedDB)
 */

import { generateKeypair, signOffer, signAcceptance, signSettlement, verifySettlementSignature, generateSecret, sha256, exportRawPublicKey } from '../crypto-v2';
import type { TallyOffer, TallyRecord, TallyHalf } from '../record-v2';
import { matchHalves } from '../match-v2';
import { computeV2DrawingSeed } from '../draw-adapter';
import { describeStickWithSeed, renderStick, type StickGeometry } from '../draw';
import { animateJoinFull, animateSplit, animateStamp } from '../stick-fx';

type Era = 'past' | 'today' | 'someday';
type Scene = 1 | 2 | 3 | 4 | 5 | 6;
type Material = 'hazel' | 'glass' | 'ghost';

export interface EraData {
  id: Era;
  title: string;
  creditor: string;
  debtor: string;
  amount: number;
  currency: string;
  memo: string;
  disputedAmount: number;
  material: Material;
  repaymentContext: string;
}

const ERAS: EraData[] = [
  {
    id: 'past',
    title: 'Halloween past \u2014 All Hallows\' Eve, a candlelit village',
    creditor: 'Agnes',
    debtor: 'Walter',
    amount: 23,
    currency: 'shilling',
    memo: 'Candles and grain',
    disputedAmount: 3,
    material: 'hazel',
    repaymentContext: 'One year later, All Hallows\' Eve. The settled stick is laid on the bonfire.',
  },
  {
    id: 'today',
    title: 'Halloween today',
    creditor: 'Alice',
    debtor: 'Bob',
    amount: 50,
    currency: 'USD',
    memo: 'Halloween costume',
    disputedAmount: 20,
    material: 'glass',
    repaymentContext: 'The orange glow turns green. SETTLED.',
  },
  {
    id: 'someday',
    title: 'Halloween someday \u2014 imagined, on Mars',
    creditor: 'Nova',
    debtor: 'Kai',
    amount: 40,
    currency: 'H2O',
    memo: 'Pumpkin water',
    disputedAmount: 10,
    material: 'ghost',
    repaymentContext: 'Checking the halves asks no server, so distance from Earth does not matter. The ghost stick rests and fades. SETTLED.',
  },
];

export { ERAS as STORY_ERAS };

export interface StoryStick {
  stock: TallyHalf;
  foil: TallyHalf;
  creditorKeyPair: CryptoKeyPair;
  debtorKeyPair: CryptoKeyPair;
  geometry: StickGeometry;
}

export interface StorySettlement {
  recordHash: Uint8Array;
  timestamp: string;
  amount: number;
  creditorSig: Uint8Array;
  debtorSig: Uint8Array;
  creditorOk: boolean;
  debtorOk: boolean;
}

let currentEra: Era = 'past';
let currentScene: Scene = 1;
let stickData: StoryStick | null = null;

const STORY_CSS = `
.story-flicker { animation: story-flicker 4s ease-in-out infinite; }
.story-fade { animation: story-fade 6s ease-in forwards; }
.story-glow-green { transition: filter 1.2s; }
.story-bonfire { background: radial-gradient(ellipse at 50% 100%, rgba(255,140,30,0.55), rgba(255,80,0,0) 70%); border-radius: 4px; padding-bottom: 0.5rem; }
@keyframes story-flicker { 0%, 100% { opacity: 1; } 45% { opacity: 0.82; } 55% { opacity: 0.95; } 70% { opacity: 0.86; } }
@keyframes story-fade { from { opacity: 1; } to { opacity: 0.55; } }
@media (prefers-reduced-motion: reduce) {
  .story-flicker, .story-fade { animation: none; }
  .story-glow-green { transition: none; }
}
`;

let storyCssInjected = false;
function injectStoryCss(): void {
  if (storyCssInjected) return;
  const s = document.createElement('style');
  s.textContent = STORY_CSS;
  document.head.appendChild(s);
  storyCssInjected = true;
}

/** Sign the settlement with both keys and verify both signatures. No DOM, no storage. */
export async function settleStory(stick: StoryStick, amount: number, timestamp: string): Promise<StorySettlement> {
  const recordHash = await computeV2DrawingSeed(stick.stock.record);
  const creditorSig = await signSettlement(recordHash, amount, timestamp, stick.creditorKeyPair.privateKey);
  const debtorSig = await signSettlement(recordHash, amount, timestamp, stick.debtorKeyPair.privateKey);
  const { creditorOk, debtorOk } = await verifyStorySettlement(stick, recordHash, amount, timestamp, creditorSig, debtorSig);
  return { recordHash, timestamp, amount, creditorSig, debtorSig, creditorOk, debtorOk };
}

/** Verify both settlement signatures against the public keys in the record. */
export async function verifyStorySettlement(
  stick: StoryStick,
  recordHash: Uint8Array,
  amount: number,
  timestamp: string,
  creditorSig: Uint8Array,
  debtorSig: Uint8Array
): Promise<{ creditorOk: boolean; debtorOk: boolean }> {
  const creditorOk = await verifySettlementSignature(
    recordHash, amount, timestamp, stick.stock.record.offer.creditorPublicKey, creditorSig
  );
  const debtorOk = await verifySettlementSignature(
    recordHash, amount, timestamp, stick.stock.record.debtorPublicKey, debtorSig
  );
  return { creditorOk, debtorOk };
}

/** The creditor's honest stock paired with the borrower's foil altered to a smaller amount. */
export function buildDisputedPair(stick: StoryStick, disputedAmount: number): { stock: TallyHalf; foil: TallyHalf } {
  const foil = deepClone(stick.foil);
  foil.record.offer.amount = disputedAmount;
  return { stock: stick.stock, foil };
}

export async function renderStoryScreen(root: HTMLElement): Promise<void> {
  injectStoryCss();
  // Reset to start
  currentEra = 'past';
  currentScene = 1;
  stickData = null;

  await renderCurrentScene(root);
}

async function renderCurrentScene(root: HTMLElement, scrollTo: 'none' | 'scene' | 'top' = 'none'): Promise<void> {
  const era = ERAS.find(e => e.id === currentEra)!;

  root.innerHTML = '';

  // Full-width stage carries the era mood; the inner column holds the content
  const stage = document.createElement('div');
  stage.style.cssText = `width: 100%; min-height: 100vh; scroll-margin-top: ${SCROLL_MARGIN_TOP}; background: ${eraBackground(era.id)};`;

  const container = document.createElement('div');
  container.className = 'v2-container';
  container.style.cssText = 'max-width: 600px; margin: 0 auto; padding: 1rem; box-sizing: border-box;';
  stage.appendChild(container);

  // Era picker
  const eraPicker = document.createElement('div');
  eraPicker.style.cssText = 'display: flex; gap: 0.5rem; margin-bottom: 1rem; flex-wrap: wrap;';
  for (const e of ERAS) {
    const btn = document.createElement('button');
    btn.textContent = e.id === 'past' ? 'Past' : e.id === 'today' ? 'Today' : 'Mars';
    btn.className = e.id === currentEra ? 'btn-primary' : 'btn-secondary';
    btn.style.cssText = 'flex: 1; min-width: 80px; font-size: 0.85rem; padding: 0.4rem;';
    btn.addEventListener('click', async () => {
      currentEra = e.id;
      currentScene = 1;
      stickData = null;
      await renderCurrentScene(root);
    });
    eraPicker.appendChild(btn);
  }
  container.appendChild(eraPicker);

  // Era title and theme line
  const eraTitle = document.createElement('div');
  eraTitle.style.cssText = 'text-align: center; color: #f5c842; font-weight: bold; margin-top: 0.5rem;';
  eraTitle.textContent = era.title;
  container.appendChild(eraTitle);

  const theme = document.createElement('div');
  theme.style.cssText = 'text-align: center; color: #a89070; font-style: italic; font-size: 0.85rem; margin-top: 0.25rem;';
  theme.textContent = 'The wood is gone. The notches come back.';
  container.appendChild(theme);

  // Progress
  const progress = document.createElement('div');
  progress.style.cssText = `text-align: center; margin: 0.75rem 0; color: #a89070; font-size: 0.9rem; scroll-margin-top: ${SCROLL_MARGIN_TOP};`;
  progress.textContent = `Then ${currentScene}/6`;
  container.appendChild(progress);

  // Scene content
  const sceneContent = document.createElement('div');
  sceneContent.style.cssText = 'margin: 1rem 0;';
  await renderScene(sceneContent, era, root);
  container.appendChild(sceneContent);

  // Navigation
  const nav = document.createElement('div');
  nav.style.cssText = 'display: flex; gap: 0.75rem; margin-top: 1rem;';

  if (currentScene > 1) {
    const backBtn = document.createElement('button');
    backBtn.textContent = 'Back';
    backBtn.className = 'btn-secondary';
    backBtn.style.flex = '1';
    backBtn.addEventListener('click', async () => {
      if (currentScene > 1) {
        currentScene = (currentScene - 1) as Scene;
        await renderCurrentScene(root, 'scene');
      }
    });
    nav.appendChild(backBtn);
  }

  if (currentScene < 6) {
    const nextBtn = document.createElement('button');
    nextBtn.textContent = 'Next';
    nextBtn.className = 'btn-primary';
    nextBtn.style.flex = '1';
    nextBtn.addEventListener('click', async () => {
      if (currentScene < 6) {
        currentScene = (currentScene + 1) as Scene;
        await renderCurrentScene(root, 'scene');
      }
    });
    nav.appendChild(nextBtn);
  }

  container.appendChild(nav);

  root.appendChild(stage);

  if (scrollTo === 'scene') progress.scrollIntoView?.();
  else if (scrollTo === 'top') stage.scrollIntoView?.();
}

/** Space kept above a scrolled-to element so the top bar does not cover it. */
const SCROLL_MARGIN_TOP = '6rem';

/** Currency as shown in story text. The signed record keeps the singular "shilling". */
function storyCurrency(era: EraData): string {
  return era.id === 'past' ? 'shillings' : era.currency;
}

/** Era that follows the given one, or null after the last. */
function nextEraOf(id: Era): { id: Era; label: string } | null {
  if (id === 'past') return { id: 'today', label: 'Continue to Halloween today' };
  if (id === 'today') return { id: 'someday', label: 'Continue to Halloween on Mars' };
  return null;
}

async function renderScene(container: HTMLElement, era: EraData, root: HTMLElement): Promise<void> {
  const h2 = document.createElement('h2');
  h2.style.cssText = 'margin-bottom: 0.75rem; color: #f5c842;';

  const p = document.createElement('p');
  p.style.cssText = 'line-height: 1.6; margin-bottom: 1rem;';

  switch (currentScene) {
    case 1: { // Loan
      h2.textContent = 'The Loan';
      p.textContent = `${era.creditor} lends ${era.debtor} ${era.amount} ${storyCurrency(era)} for \u201c${era.memo}\u201d.`;
      container.appendChild(h2);
      container.appendChild(p);
      break;
    }

    case 2: { // Cut
      h2.textContent = 'The Cut';
      p.textContent = `${era.creditor} cuts the stick and signs the offer. The notch widths follow the old Exchequer sizes.`;
      container.appendChild(h2);
      container.appendChild(p);

      if (!stickData) {
        stickData = await generateStoryStick(era);
      }

      container.appendChild(makeStickCanvas(stickData.geometry, 'full', era.material));
      break;
    }

    case 3: { // Split
      h2.textContent = 'The Split';
      p.textContent = `${era.debtor} signs. The stick splits into two halves and they move apart: stock (${era.creditor}'s) and foil (${era.debtor}'s).`;
      container.appendChild(h2);
      container.appendChild(p);

      if (!stickData) {
        stickData = await generateStoryStick(era);
      }

      const wrapper = document.createElement('div');
      wrapper.style.cssText = 'display: flex; flex-direction: column; gap: 1.5rem; margin: 1rem 0;';
      const stockCanvas = makeStickCanvas(stickData.geometry, 'stock', era.material);
      const foilCanvas = makeStickCanvas(stickData.geometry, 'foil', era.material);
      wrapper.appendChild(stockCanvas);
      wrapper.appendChild(foilCanvas);
      container.appendChild(wrapper);
      // The stick cracks and the halves move apart; the stacked halves are the final picture
      animateSplit({
        container: wrapper,
        stock: stockCanvas,
        foil: foilCanvas,
        geometry: stickData.geometry,
        material: era.material,
      });
      break;
    }

    case 4: { // Dispute
      h2.textContent = 'The Dispute';
      p.textContent = `${era.debtor} claims they owe only ${era.disputedAmount} ${storyCurrency(era)}. Here is what the app says about the altered pair:`;
      container.appendChild(h2);
      container.appendChild(p);

      if (!stickData) {
        stickData = await generateStoryStick(era);
      }

      // Altered pair, checked by the REAL matchHalves
      const pair = buildDisputedPair(stickData, era.disputedAmount);
      const result = await matchHalves(pair.stock, pair.foil);

      const resultBox = document.createElement('div');
      resultBox.style.cssText = 'padding: 1rem; background: #4d1a1a; border-left: 4px solid #f87171; border-radius: 4px; margin: 1rem 0;';

      const resultText = document.createElement('p');
      resultText.style.cssText = 'margin: 0; color: #f87171; font-weight: bold;';
      resultText.textContent = result.success
        ? `Unexpected: the altered pair matched (step ${result.step}).`
        : `\u2717 Rejected at step ${result.step}: ${result.reason}`;
      resultBox.appendChild(resultText);

      container.appendChild(resultBox);

      // The two halves of the altered pair, each drawn from its own record
      container.appendChild(await makeMisalignedHalves(pair, era.material));
      break;
    }

    case 5: { // Truth
      h2.textContent = 'The Truth';
      p.textContent = 'The honest halves are brought together:';
      container.appendChild(h2);
      container.appendChild(p);

      if (!stickData) {
        stickData = await generateStoryStick(era);
      }

      // Run REAL matchHalves
      const truth = await matchHalves(stickData.stock, stickData.foil);

      const truthBox = document.createElement('div');
      truthBox.style.cssText = truth.success
        ? 'padding: 1rem; background: #1a4d1a; border-left: 4px solid #4ade80; border-radius: 4px; margin: 1rem 0;'
        : 'padding: 1rem; background: #4d1a1a; border-left: 4px solid #f87171; border-radius: 4px; margin: 1rem 0;';

      const truthText = document.createElement('p');
      truthText.style.cssText = `margin: 0 0 0.5rem 0; font-weight: bold; color: ${truth.success ? '#4ade80' : '#f87171'};`;
      truthText.textContent = truth.success
        ? `\u2713 The halves snap together. All 7 checks passed.`
        : `\u2717 Rejected at step ${truth.step}: ${truth.reason}`;
      truthBox.appendChild(truthText);

      if (truth.success) {
        const debtText = document.createElement('p');
        debtText.style.cssText = 'margin: 0; color: #e0e0e0;';
        debtText.textContent = `${era.debtor} owes ${era.creditor} ${era.amount} ${storyCurrency(era)}`;
        truthBox.appendChild(debtText);
      }

      container.appendChild(truthBox);

      // Joined stick. On a verified match the halves slide together and flash first.
      const joinedCanvas = makeStickCanvas(stickData.geometry, 'full', era.material);
      container.appendChild(joinedCanvas);
      if (truth.success) animateJoinFull(joinedCanvas, stickData.geometry, era.material);

      // Notch legend
      const counts: Record<number, number> = { 1000: 0, 100: 0, 20: 0, 1: 0 };
      for (const notch of stickData.geometry.notches) {
        counts[notch.denomination]++;
      }
      const parts: string[] = [];
      if (counts[1000] > 0) parts.push(`${counts[1000]} \u00d7 1000`);
      if (counts[100] > 0) parts.push(`${counts[100]} \u00d7 100`);
      if (counts[20] > 0) parts.push(`${counts[20]} \u00d7 20`);
      if (counts[1] > 0) parts.push(`${counts[1]} \u00d7 1`);

      const legend = document.createElement('div');
      legend.style.cssText = 'text-align: center; color: #a89070; font-size: 0.9rem; margin-top: 0.5rem;';
      legend.textContent = parts.join('  +  ') + `  =  ${era.amount} ${storyCurrency(era)}`;
      container.appendChild(legend);
      break;
    }

    case 6: { // Repaid
      h2.textContent = 'Repaid';

      const contextP = document.createElement('p');
      contextP.style.cssText = 'line-height: 1.6; margin-bottom: 1rem;';
      contextP.textContent = era.repaymentContext;
      container.appendChild(h2);
      container.appendChild(contextP);

      if (!stickData) {
        stickData = await generateStoryStick(era);
      }
      const stick = stickData;

      // Both sign the settlement, then both signatures are verified
      const settlement = await settleStory(stick, era.amount, new Date().toISOString());

      if (settlement.creditorOk && settlement.debtorOk) {
        // SETTLED stamp only when both signatures verify
        const settledWrapper = document.createElement('div');
        settledWrapper.style.cssText = 'position: relative; margin: 1rem 0;';
        if (era.id === 'past') settledWrapper.className = 'story-bonfire';

        const settledCanvas = makeStickCanvas(stick.geometry, 'full', era.material);
        if (era.id === 'today') {
          // Orange glow turns green
          settledCanvas.classList.add('story-glow-green');
          settledCanvas.style.filter = 'hue-rotate(0deg)';
          setTimeout(() => { settledCanvas.style.filter = 'hue-rotate(90deg)'; }, 50);
        }
        if (era.id === 'someday') {
          settledCanvas.classList.remove('story-flicker');
          settledCanvas.classList.add('story-fade');
        }
        settledWrapper.appendChild(settledCanvas);

        const stamp = document.createElement('div');
        stamp.style.cssText = 'position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%) rotate(-6deg); font-size: 2rem; font-weight: bold; color: #4ade80; border: 3px solid #4ade80; padding: 0.1rem 0.6rem; border-radius: 4px; background: rgba(0,0,0,0.45); text-shadow: 0 0 10px rgba(74, 222, 128, 0.8); pointer-events: none;';
        stamp.textContent = 'SETTLED';
        settledWrapper.appendChild(stamp);
        animateStamp(stamp);

        container.appendChild(settledWrapper);

        const verified = document.createElement('p');
        verified.style.cssText = 'text-align: center; color: #4ade80; font-size: 0.9rem; margin: 0.5rem 0;';
        verified.textContent = `\u2713 ${era.creditor} and ${era.debtor} both signed. Both signatures verify.`;
        container.appendChild(verified);

        // Try to fake: change the settled amount and verify again (real result)
        const fakeBtn = document.createElement('button');
        fakeBtn.textContent = 'Try to fake the repayment';
        fakeBtn.className = 'btn-secondary';
        fakeBtn.style.cssText = 'width: 100%; margin-top: 0.5rem;';

        const fakeBox = document.createElement('div');
        fakeBox.style.cssText = 'display: none; padding: 1rem; background: #4d1a1a; border-left: 4px solid #f87171; border-radius: 4px; margin-top: 1rem;';
        const fakeText = document.createElement('p');
        fakeText.style.cssText = 'margin: 0; color: #f87171;';
        fakeBox.appendChild(fakeText);

        fakeBtn.addEventListener('click', async () => {
          const fakeAmount = settlement.amount + 1;
          const fake = await verifyStorySettlement(
            stick, settlement.recordHash, fakeAmount, settlement.timestamp, settlement.creditorSig, settlement.debtorSig
          );
          fakeText.textContent = `\u2717 Settled amount changed to ${fakeAmount}. ${era.creditor}'s signature verifies: ${fake.creditorOk}. ${era.debtor}'s signature verifies: ${fake.debtorOk}.`;
          fakeBox.style.display = 'block';
          fakeBox.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
        });

        container.appendChild(fakeBtn);
        container.appendChild(fakeBox);
      } else {
        const failBox = document.createElement('div');
        failBox.style.cssText = 'padding: 1rem; background: #4d1a1a; border-left: 4px solid #f87171; border-radius: 4px; margin: 1rem 0; color: #f87171;';
        failBox.textContent = '\u2717 A settlement signature did not verify, so there is no SETTLED stamp.';
        container.appendChild(failBox);
      }

      // Past and today lead on to the next era. The end card shows only after Mars.
      const nextEra = nextEraOf(era.id);
      if (nextEra) {
        const continueBtn = document.createElement('button');
        continueBtn.textContent = nextEra.label;
        continueBtn.className = 'btn-primary';
        continueBtn.style.cssText = 'width: 100%; margin-top: 1.5rem;';
        continueBtn.addEventListener('click', async () => {
          currentEra = nextEra.id;
          currentScene = 1;
          stickData = null;
          await renderCurrentScene(root, 'top');
        });
        container.appendChild(continueBtn);
        break;
      }

      // End screen
      const endTitle = document.createElement('h3');
      endTitle.style.cssText = 'margin-top: 2rem; text-align: center; color: #f5c842;';
      endTitle.textContent = 'Wood, glass, light. Same four moves: cut, split, match, settle.';
      container.appendChild(endTitle);

      const btnWrapper = document.createElement('div');
      btnWrapper.style.cssText = 'display: flex; flex-direction: column; gap: 0.75rem; margin-top: 1rem;';

      const cutBtn = document.createElement('button');
      cutBtn.textContent = 'Cut your own stick';
      cutBtn.className = 'btn-primary';
      cutBtn.addEventListener('click', () => { location.hash = '#'; });
      btnWrapper.appendChild(cutBtn);

      const forgeBtn = document.createElement('button');
      forgeBtn.textContent = 'Forge Lab';
      forgeBtn.className = 'btn-secondary';
      forgeBtn.addEventListener('click', () => { location.hash = '#forge'; });
      btnWrapper.appendChild(forgeBtn);

      const replayBtn = document.createElement('button');
      replayBtn.textContent = 'Replay the story';
      replayBtn.className = 'btn-secondary';
      replayBtn.addEventListener('click', async () => {
        currentEra = 'past';
        currentScene = 1;
        stickData = null;
        await renderCurrentScene(root, 'top');
      });
      btnWrapper.appendChild(replayBtn);

      container.appendChild(btnWrapper);
      break;
    }
  }
}

/**
 * Draw the stock and foil of a pair, each from its own record, with the foil
 * shifted sideways so the split edges visibly fail to meet.
 */
async function makeMisalignedHalves(
  pair: { stock: TallyHalf; foil: TallyHalf },
  material: Material
): Promise<HTMLElement> {
  const stockGeometry = describeStickWithSeed(
    pair.stock.record.offer.amount,
    await computeV2DrawingSeed(pair.stock.record)
  );
  const foilGeometry = describeStickWithSeed(
    pair.foil.record.offer.amount,
    await computeV2DrawingSeed(pair.foil.record)
  );

  const wrap = document.createElement('div');
  wrap.setAttribute('data-misaligned-halves', 'true');
  wrap.style.cssText = 'margin: 1.5rem 0; padding-right: 20px; overflow: hidden;';

  const stockCanvas = makeStickCanvas(stockGeometry, 'stock', material);
  stockCanvas.style.marginBottom = '12px';
  wrap.appendChild(stockCanvas);

  const foilCanvas = makeStickCanvas(foilGeometry, 'foil', material);
  foilCanvas.style.transform = 'translateX(18px) rotate(1.2deg)';
  wrap.appendChild(foilCanvas);

  return wrap;
}

/** Create a 480x120 canvas with the stick drawn in the given material. */
function makeStickCanvas(
  geometry: StickGeometry,
  role: 'full' | 'stock' | 'foil',
  material: Material
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 120;
  canvas.style.cssText = 'width: 100%; height: auto; display: block;';
  if (material === 'ghost') canvas.classList.add('story-flicker');
  renderStick(canvas, geometry, role, material);
  return canvas;
}

/**
 * Build a full in-memory stick: offer signed by the creditor, accepted by the debtor.
 * Keys are generated with skipStorage = true, so nothing is written to IndexedDB.
 * Exported for tests (no DOM needed).
 */
export async function generateStoryStick(era: EraData): Promise<StoryStick> {
  const recordId = `story-${era.id}-${Date.now()}`;

  const creditorKeyPair = await generateKeypair('creditor', recordId, true);
  const stockSecret = generateSecret();
  const stockHash = await sha256(stockSecret);
  const creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);

  const offer: TallyOffer = {
    amount: era.amount,
    currency: era.currency,
    memo: era.memo,
    creditor: era.creditor,
    debtor: era.debtor,
    createdAt: new Date().toISOString(),
    stockHash,
    creditorPublicKey,
    creditorSignature: new Uint8Array(64),
  };

  offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

  // Debtor accepts
  const debtorKeyPair = await generateKeypair('debtor', recordId + '-debtor', true);
  const foilSecret = generateSecret();
  const foilHash = await sha256(foilSecret);
  const debtorPublicKey = await exportRawPublicKey(debtorKeyPair.publicKey);

  const acceptanceSignature = await signAcceptance(
    offer,
    debtorPublicKey,
    foilHash,
    debtorKeyPair.privateKey
  );

  const record: TallyRecord = {
    offer,
    debtorPublicKey,
    foilHash,
    acceptanceSignature,
  };

  const stock: TallyHalf = { record, role: 'stock', secret: stockSecret };
  const foil: TallyHalf = { record, role: 'foil', secret: foilSecret };

  const seed = await computeV2DrawingSeed(record);
  const geometry = describeStickWithSeed(era.amount, seed);

  return { stock, foil, creditorKeyPair, debtorKeyPair, geometry };
}

function eraBackground(era: Era): string {
  switch (era) {
    case 'past': // candlelit village
      return 'radial-gradient(ellipse at 50% 0%, #3a2008 0%, #0d0a07 65%)';
    case 'today': // pumpkin glow
      return 'radial-gradient(ellipse at 50% 0%, #4a2200 0%, #120800 65%)';
    case 'someday': // Mars night
      return 'linear-gradient(180deg, #0a0515 0%, #2a0f1a 80%, #4a1a14 100%)';
  }
}

function deepClone(half: TallyHalf): TallyHalf {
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
