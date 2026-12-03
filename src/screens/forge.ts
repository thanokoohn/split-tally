/**
 * Forge Lab - T10B: Attack demonstrations with real matchHalves verification
 * Each attack builds from ONE honest pair and runs the real match algorithm.
 * T19: the screen explains itself (how it works, one line per cheat, verdict panel, counter).
 */

import { generateKeypair, signOffer, signAcceptance, generateSecret, sha256, exportRawPublicKey } from '../crypto-v2';
import type { TallyOffer, TallyRecord, TallyHalf } from '../record-v2';
import { matchHalves } from '../match-v2';
import { computeV2DrawingSeed } from '../draw-adapter';
import { describeStickWithSeed, renderStick, type StickGeometry } from '../draw';

export type AttackType = 
  | 'changeAmountOneHalf'
  | 'changeMemoOneHalf'
  | 'flipCreditorSigBitOneHalf'
  | 'changeAmountBothHalves'
  | 'flipCreditorSigBitBothHalves'
  | 'changeStockHashBothHalves'
  | 'swapPublicKeyBothHalves'
  | 'removeAcceptanceBothHalves'
  | 'swapAcceptanceBothHalves'
  | 'changeCreditorSigAfterAcceptance'
  | 'creditorForgesAcceptance'
  | 'secondPersonAccepts'
  | 'stockSecretFromOtherStick'
  | 'bothStock'
  | 'honest';

type CheatType = Exclude<AttackType, 'honest'>;

/** The practice debt. Used to build the demo stick and to write the "How it works" text. */
const DEMO = {
  amount: 100,
  currency: 'USD',
  memo: 'Hackathon Bounty',
  creditor: 'Alice',
  debtor: 'Bob',
} as const;

const TOTAL_CHECKS = 7;
const HONEST_LABEL = 'Show an honest pair first';
const HONEST_EXPLAIN = 'Nothing is changed. This is what an untouched pair looks like.';
const HONEST_TRIED = 'Nothing. This is an honest pair.';

interface CheatInfo {
  id: CheatType;
  label: string;
  /** One plain-English line shown under the button label. */
  explain: string;
  /** What the forger tried, shown in the result panel. */
  tried: string;
}

interface CheatGroup {
  title: string;
  cheats: CheatInfo[];
}

const CHEAT_GROUPS: CheatGroup[] = [
  {
    title: 'Change one half',
    cheats: [
      {
        id: 'changeAmountOneHalf',
        label: 'Change Amount (stock only)',
        explain: 'Alice raises the amount on her own half by 1. Bob\'s half stays the same.',
        tried: 'Change the amount on only the stock half.',
      },
      {
        id: 'changeMemoOneHalf',
        label: 'Change Memo (stock only)',
        explain: 'Alice adds extra words to the note on her own half only.',
        tried: 'Change the memo text on only the stock half.',
      },
      {
        id: 'flipCreditorSigBitOneHalf',
        label: 'Flip Creditor Sig (stock only)',
        explain: 'Alice damages her own signature on her half only.',
        tried: 'Corrupt the creditor signature on only the stock half.',
      },
    ],
  },
  {
    title: 'Rewrite both halves',
    cheats: [
      {
        id: 'changeAmountBothHalves',
        label: 'Rewrite Amount (both halves)',
        explain: 'Someone raises the amount by 1 on both halves so they still agree.',
        tried: 'Rewrite the amount on both halves to match.',
      },
      {
        id: 'flipCreditorSigBitBothHalves',
        label: 'Flip Creditor Sig (both)',
        explain: 'Someone damages Alice\'s signature on both halves.',
        tried: 'Corrupt the creditor signature on both halves.',
      },
      {
        id: 'changeStockHashBothHalves',
        label: 'Change Stock Hash (both)',
        explain: 'Someone swaps the fingerprint of Alice\'s secret on both halves.',
        tried: 'Change the stock hash on both halves to match.',
      },
      {
        id: 'swapPublicKeyBothHalves',
        label: 'Swap Public Key (both)',
        explain: 'Someone puts a stranger\'s signing key on both halves.',
        tried: 'Replace the creditor public key on both halves.',
      },
    ],
  },
  {
    title: 'Cheat with acceptance or secrets',
    cheats: [
      {
        id: 'removeAcceptanceBothHalves',
        label: 'Remove Acceptance',
        explain: 'Someone erases Bob\'s signed "yes" from both halves.',
        tried: 'Remove the acceptance signature from both halves.',
      },
      {
        id: 'swapAcceptanceBothHalves',
        label: 'Swap Acceptance',
        explain: 'Someone pastes in a "yes" that was signed for a different stick.',
        tried: 'Swap in an acceptance signature from a different stick.',
      },
      {
        id: 'changeCreditorSigAfterAcceptance',
        label: 'Re-sign After Acceptance',
        explain: 'Alice signs the offer again with a new key after Bob already said yes.',
        tried: 'Re-sign the offer after the debtor already accepted.',
      },
      {
        id: 'creditorForgesAcceptance',
        label: 'Creditor Forges Acceptance',
        explain: 'Alice pretends to be Bob and signs the "yes" herself.',
        tried: 'Creditor creates a fake stock using their own key as debtor.',
      },
      {
        id: 'secondPersonAccepts',
        label: 'Second Person Accepts',
        explain: 'A stranger signs the same offer and Alice shows that instead of Bob\'s "yes".',
        tried: 'A second person accepts the same offer with their own key.',
      },
      {
        id: 'stockSecretFromOtherStick',
        label: 'Wrong Stock Secret',
        explain: 'Alice uses the secret from some other stick instead of her own.',
        tried: 'Use a stock secret from a completely different stick.',
      },
      {
        id: 'bothStock',
        label: 'Both Stock (not foil)',
        explain: 'Both halves are labelled as Alice\'s half, and none is Bob\'s.',
        tried: 'Present two stock halves instead of stock and foil.',
      },
    ],
  },
];

const CHEAT_COUNT = CHEAT_GROUPS.reduce((n, g) => n + g.cheats.length, 0);
const CHEAT_BY_ID: Record<string, CheatInfo> = {};
for (const g of CHEAT_GROUPS) {
  for (const c of g.cheats) CHEAT_BY_ID[c.id] = c;
}

let demoStick: { stock: TallyHalf; foil: TallyHalf } | null = null;
let secondStick: { stock: TallyHalf; foil: TallyHalf } | null = null;
let demoStockGeometry: StickGeometry | null = null;

// Which cheats were tried in this visit to the screen, and which of those were caught.
let triedCheats = new Set<string>();
let caughtCheats = new Set<string>();

function updateCounter(): void {
  const el = document.getElementById('cheat-counter');
  if (el) {
    el.textContent = `Cheats tried: ${triedCheats.size} of ${CHEAT_COUNT} - caught: ${caughtCheats.size}`;
  }
}

function makeAttackButton(id: AttackType, label: string, explain: string, variant: string): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.className = `attack-btn ${variant}`;
  btn.setAttribute('data-attack', id);
  btn.style.cssText = 'width: 100%; display: flex; flex-direction: column; align-items: flex-start; gap: 0.2rem; text-align: left;';

  const labelEl = document.createElement('span');
  labelEl.className = 'attack-label';
  labelEl.textContent = label;
  btn.appendChild(labelEl);

  const explainEl = document.createElement('span');
  explainEl.className = 'attack-explain';
  explainEl.style.cssText = 'font-size: 0.85rem; font-weight: normal; opacity: 0.85;';
  explainEl.textContent = explain;
  btn.appendChild(explainEl);

  return btn;
}

export async function renderForgeScreen(root: HTMLElement): Promise<void> {
  triedCheats = new Set<string>();
  caughtCheats = new Set<string>();

  root.innerHTML = `
    <div class="v2-container">
      <h1>Forge Lab</h1>
      <p id="forge-subtitle">A safe place to try cheating on a tally stick.</p>

      <section id="how-it-works" style="margin: 1.5rem 0; padding: 1rem; background: #120d07; border: 1px solid #5a3a1a; border-radius: 8px;">
        <h2 style="margin-bottom: 0.5rem;">How it works</h2>
        <ol style="margin: 0; padding-left: 1.4rem; line-height: 1.65;">
          <li id="how-step-1"></li>
          <li id="how-step-2"></li>
          <li id="how-step-3"></li>
        </ol>
      </section>
      
      <div id="init-status" style="margin: 1rem 0; padding: 0.5rem; background: #1a1a1a; border-radius: 4px; min-height: 1.5rem; color: #a89070;">
        Loading demo stick...
      </div>

      <div id="honest-slot" style="margin-bottom: 1rem;"></div>

      <p id="cheat-counter" style="margin: 0.5rem 0; font-weight: bold; color: #f5c842;"></p>
      
      <div id="result-area" aria-live="polite" style="margin: 1rem 0 2rem 0; scroll-margin-top: 100px;"></div>
      
      <button id="btn-reset" class="btn-secondary" style="display: none; margin: 1rem 0; width: 100%;">Reset</button>
      
      <div id="cheat-groups"></div>
      
      <div id="status-line" style="margin-top: 2rem; padding: 0.5rem; text-align: center; color: #a89070; font-size: 0.85rem; border-top: 1px solid #5a3a1a;">
        Ready
      </div>
    </div>
  `;

  // Plain-English intro (textContent, values come from the demo stick constants)
  document.getElementById('how-step-1')!.textContent =
    `We made a practice debt: ${DEMO.debtor} owes ${DEMO.creditor} ${DEMO.amount} ${DEMO.currency}.`;
  document.getElementById('how-step-2')!.textContent =
    'Pick a cheat below. The app changes the practice stick that way.';
  document.getElementById('how-step-3')!.textContent =
    'The app runs its checks and shows where the cheat is caught.';

  // Buttons: the honest case first, then every cheat with its one-line explanation
  document.getElementById('honest-slot')!.appendChild(
    makeAttackButton('honest', HONEST_LABEL, HONEST_EXPLAIN, 'btn-primary')
  );

  const groupsEl = document.getElementById('cheat-groups')!;
  for (const group of CHEAT_GROUPS) {
    const h3 = document.createElement('h3');
    h3.style.cssText = 'margin: 2rem 0 1rem 0; color: #d4a574;';
    h3.textContent = group.title;
    groupsEl.appendChild(h3);

    const list = document.createElement('div');
    list.className = 'attack-group';
    list.style.cssText = 'display: flex; flex-direction: column; gap: 0.5rem; margin-bottom: 1.5rem;';
    for (const cheat of group.cheats) {
      list.appendChild(makeAttackButton(cheat.id, cheat.label, cheat.explain, 'btn-secondary'));
    }
    groupsEl.appendChild(list);
  }

  updateCounter();

  // Register ALL click handlers SYNCHRONOUSLY before any await
  document.querySelectorAll('.attack-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const statusLine = document.getElementById('status-line');
      if (!demoStick || !demoStockGeometry) {
        if (statusLine) statusLine.textContent = 'Still loading, one moment...';
        await new Promise(resolve => setTimeout(resolve, 100));
        if (!demoStick || !demoStockGeometry) {
          if (statusLine) statusLine.textContent = 'Demo stick not ready. Reload the page.';
          return;
        }
      }
      const attack = (btn as HTMLElement).getAttribute('data-attack') as AttackType;
      await runAttack(attack);
    });
  });

  document.getElementById('btn-reset')!.addEventListener('click', async () => {
    const statusLine = document.getElementById('status-line');
    try {
      if (statusLine) statusLine.textContent = 'Resetting...';
      demoStick = await loadDemoStick();
      secondStick = await loadDemoStick();
      if (demoStick) {
        demoStockGeometry = await computeStockGeometry(demoStick.stock);
      }
      document.getElementById('result-area')!.innerHTML = '';
      document.getElementById('btn-reset')!.style.display = 'none';
      if (statusLine) statusLine.textContent = 'Ready';
    } catch (err) {
      if (statusLine) {
        statusLine.textContent = `Reset failed: ${(err as Error).message}`;
        statusLine.style.color = '#f08070';
      }
    }
  });

  // Now do async init with error handling
  const initStatus = document.getElementById('init-status');
  const statusLine = document.getElementById('status-line');
  
  try {
    // Load demo sticks (memory-only keys, no IndexedDB)
    demoStick = await Promise.race([
      loadDemoStick(),
      new Promise<{ stock: TallyHalf; foil: TallyHalf }>((_, reject) => 
        setTimeout(() => reject(new Error('Demo stick generation timeout')), 5000)
      )
    ]);
    
    secondStick = await loadDemoStick();
    
    if (demoStick) {
      demoStockGeometry = await computeStockGeometry(demoStick.stock);
    }

    if (initStatus) initStatus.textContent = 'Demo stick ready';
    if (statusLine) statusLine.textContent = 'Ready';
  } catch (err) {
    const errorMsg = `Could not create demo: ${(err as Error).message}`;
    if (initStatus) {
      initStatus.textContent = errorMsg;
      initStatus.style.color = '#f08070';
    }
    if (statusLine) {
      statusLine.textContent = errorMsg;
      statusLine.style.color = '#f08070';
    }
  }
}

export async function loadDemoStick(): Promise<{ stock: TallyHalf; foil: TallyHalf }> {
  const recordId = 'forge-demo-' + Date.now();

  // Creditor creates offer (memory-only keys, no IndexedDB writes)
  const creditorKeyPair = await generateKeypair('creditor', recordId, true);
  const stockSecret = generateSecret();
  const stockHash = await sha256(stockSecret);
  const creditorPublicKey = await exportRawPublicKey(creditorKeyPair.publicKey);

  const offer: TallyOffer = {
    amount: DEMO.amount,
    currency: DEMO.currency,
    memo: DEMO.memo,
    creditor: DEMO.creditor,
    debtor: DEMO.debtor,
    createdAt: new Date().toISOString(),
    stockHash,
    creditorPublicKey,
    creditorSignature: new Uint8Array(64),
  };

  offer.creditorSignature = await signOffer(offer, creditorKeyPair.privateKey);

  // Debtor accepts (memory-only keys)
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

  // ONE record shared by both halves
  const record: TallyRecord = {
    offer,
    debtorPublicKey,
    foilHash,
    acceptanceSignature,
  };

  return {
    stock: { record, role: 'stock', secret: stockSecret },
    foil: { record, role: 'foil', secret: foilSecret },
  };
}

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

async function computeStockGeometry(stock: TallyHalf): Promise<StickGeometry> {
  const seed = await computeV2DrawingSeed(stock.record);
  return describeStickWithSeed(stock.record.offer.amount, seed);
}

type Verdict = 'honest-pass' | 'honest-fail' | 'caught' | 'not-caught';

interface VerdictStyle {
  heading: string;
  background: string;
  border: string;
  color: string;
}

const VERDICT_STYLES: Record<Verdict, VerdictStyle> = {
  'honest-pass': {
    heading: `No cheating: all ${TOTAL_CHECKS} checks pass.`,
    background: '#0a2010',
    border: '#4ade80',
    color: '#4ade80',
  },
  'honest-fail': {
    heading: 'Unexpected: the honest pair was rejected.',
    background: '#2a1a05',
    border: '#fbbf24',
    color: '#fbbf24',
  },
  caught: {
    heading: 'CAUGHT',
    background: '#140404',
    border: '#f87171',
    color: '#ff5a4d',
  },
  'not-caught': {
    heading: 'NOT CAUGHT',
    background: '#2a1a05',
    border: '#fbbf24',
    color: '#fbbf24',
  },
};

function buildVerdictPanel(
  verdict: Verdict,
  tried: string,
  result: { success: boolean; step: number; reason: string }
): HTMLElement {
  const style = VERDICT_STYLES[verdict];
  const panel = document.createElement('div');
  panel.id = 'verdict-panel';
  panel.setAttribute('data-verdict', verdict);
  panel.style.cssText = `
    padding: 1rem;
    margin-bottom: 1rem;
    background: ${style.background};
    border-radius: 4px;
    border: 2px solid ${style.border};
    border-left-width: 6px;
  `;

  const heading = document.createElement('h2');
  heading.className = 'verdict-heading';
  heading.textContent = style.heading;
  const big = verdict === 'caught' || verdict === 'not-caught';
  heading.style.cssText = `
    margin: 0 0 0.75rem 0;
    color: ${style.color};
    font-size: ${big ? '2.4rem' : '1.4rem'};
    letter-spacing: ${big ? '0.12em' : '0.02em'};
    text-shadow: none;
  `;
  panel.appendChild(heading);

  const triedLine = document.createElement('p');
  triedLine.className = 'verdict-tried';
  triedLine.style.cssText = 'margin: 0 0 0.5rem 0; color: #e0e0e0;';
  const triedLabel = document.createElement('strong');
  triedLabel.textContent = 'What the forger tried';
  triedLine.appendChild(triedLabel);
  triedLine.appendChild(document.createTextNode(`: ${tried}`));
  panel.appendChild(triedLine);

  const checkLine = document.createElement('p');
  checkLine.className = 'verdict-check';
  checkLine.style.cssText = `margin: 0; color: ${style.color}; font-weight: bold;`;
  if (verdict === 'caught') {
    checkLine.textContent = `Which check caught it: step ${result.step} of ${TOTAL_CHECKS} - ${result.reason}`;
  } else if (verdict === 'not-caught') {
    checkLine.textContent = `Which check caught it: none. This cheat passed all ${TOTAL_CHECKS} checks. That is a real gap, not part of the demo.`;
  } else if (verdict === 'honest-pass') {
    checkLine.textContent = `All ${TOTAL_CHECKS} checks passed because nothing was changed.`;
  } else {
    checkLine.textContent = `Failed at step ${result.step} of ${TOTAL_CHECKS} - ${result.reason}`;
  }
  panel.appendChild(checkLine);

  return panel;
}

async function runAttack(attackType: AttackType): Promise<void> {
  if (!demoStick || !secondStick || !demoStockGeometry) return;

  const resultArea = document.getElementById('result-area')!;
  resultArea.innerHTML = '<p>Running attack...</p>';

  try {
    // Clone the honest pair
    const stock = deepCloneHalf(demoStick.stock);
    const foil = deepCloneHalf(demoStick.foil);

    // Apply attack
    if (attackType !== 'honest') {
      await applyAttack(stock, foil, attackType, secondStick);
    }

    // Run matchHalves
    const result = await matchHalves(stock, foil);

    let verdict: Verdict;
    if (attackType === 'honest') {
      verdict = result.success ? 'honest-pass' : 'honest-fail';
    } else {
      verdict = result.success ? 'not-caught' : 'caught';
      triedCheats.add(attackType);
      if (result.success) caughtCheats.delete(attackType);
      else caughtCheats.add(attackType);
      updateCounter();
    }

    resultArea.innerHTML = '';
    resultArea.appendChild(buildVerdictPanel(verdict, getWhatForgerTried(attackType), result));

    // Show halves
    if (!result.success) {
      await renderMismatchedHalves(stock, foil, resultArea);
    } else {
      await renderMatchedHalves(stock, resultArea);
    }

    // Show reset button
    document.getElementById('btn-reset')!.style.display = 'block';
    
    // Scroll result into view
    resultArea.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    resultArea.innerHTML = '';
    const errorDiv = document.createElement('div');
    errorDiv.style.cssText = `
      padding: 1rem;
      background: #4d1a1a;
      color: #f87171;
      border-radius: 4px;
    `;
    errorDiv.textContent = `Error: ${err instanceof Error ? err.message : 'Unknown error'}`;
    resultArea.appendChild(errorDiv);
    resultArea.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }
}

function getWhatForgerTried(attackType: AttackType): string {
  if (attackType === 'honest') return HONEST_TRIED;
  return CHEAT_BY_ID[attackType]?.tried ?? 'Unknown attack.';
}

async function applyAttack(stock: TallyHalf, foil: TallyHalf, attack: AttackType, secondStick: { stock: TallyHalf; foil: TallyHalf }): Promise<void> {
  switch (attack) {
    // 1. changeAmountOneHalf, changeMemoOneHalf, flipCreditorSigBitOneHalf applied to stock only: step 1
    case 'changeAmountOneHalf':
      stock.record.offer.amount += 1;
      break;

    case 'changeMemoOneHalf':
      stock.record.offer.memo += ' (forged)';
      break;

    case 'flipCreditorSigBitOneHalf':
      stock.record.offer.creditorSignature[0] ^= 1;
      break;

    // 2. "Forger rewrites BOTH halves" variants: step 2 (creditor signature no longer verifies)
    case 'changeAmountBothHalves':
      stock.record.offer.amount += 1;
      foil.record.offer.amount += 1;
      break;

    case 'flipCreditorSigBitBothHalves':
      stock.record.offer.creditorSignature[0] ^= 1;
      foil.record.offer.creditorSignature[0] ^= 1;
      break;

    // 3. changeStockHashBothHalves: step 2
    case 'changeStockHashBothHalves':
      stock.record.offer.stockHash[0] ^= 1;
      foil.record.offer.stockHash[0] ^= 1;
      break;

    // 4. swapPublicKeyBothHalves: step 2
    case 'swapPublicKeyBothHalves':
      stock.record.offer.creditorPublicKey = new Uint8Array(secondStick.stock.record.offer.creditorPublicKey);
      foil.record.offer.creditorPublicKey = new Uint8Array(secondStick.foil.record.offer.creditorPublicKey);
      break;

    // 5. removeAcceptanceBothHalves: step 3
    case 'removeAcceptanceBothHalves':
      stock.record.acceptanceSignature = new Uint8Array(0);
      foil.record.acceptanceSignature = new Uint8Array(0);
      break;

    // 6. swapAcceptanceBothHalves: step 3
    case 'swapAcceptanceBothHalves':
      stock.record.acceptanceSignature = new Uint8Array(secondStick.stock.record.acceptanceSignature);
      foil.record.acceptanceSignature = new Uint8Array(secondStick.foil.record.acceptanceSignature);
      break;

    // 7. changeCreditorSigAfterAcceptance: creditor re-signs validly in both halves AFTER acceptance: step 3
    case 'changeCreditorSigAfterAcceptance': {
      // Re-generate a valid creditor signature for the SAME offer
      // This simulates the creditor re-signing AFTER the debtor accepted
      const recordId = 'forge-attack-' + Date.now();
      const newCreditorKeyPair = await generateKeypair('creditor', recordId, true); // Memory-only
      const newCreditorPublicKey = await exportRawPublicKey(newCreditorKeyPair.publicKey);
      
      // Update the public key first
      stock.record.offer.creditorPublicKey = newCreditorPublicKey;
      foil.record.offer.creditorPublicKey = new Uint8Array(newCreditorPublicKey);
      
      // Now sign with the new key
      const newSig = await signOffer(stock.record.offer, newCreditorKeyPair.privateKey);
      stock.record.offer.creditorSignature = newSig;
      foil.record.offer.creditorSignature = new Uint8Array(newSig);
      
      // The acceptance signature was based on the OLD creditor signature,
      // so it no longer verifies (step 3)
      break;
    }

    // 8. creditorForgesAcceptance: creditor builds fake stock with own key as "debtor"; paired with real foil: step 4
    case 'creditorForgesAcceptance': {
      // Keep the SAME offer as the real foil
      // The creditor creates a new acceptance using their own key as "debtor"
      const recordId = 'forge-attack-creditor-' + Date.now();
      const fakeDebtorKeyPair = await generateKeypair('creditor', recordId, true); // Memory-only
      const fakeDebtorPublicKey = await exportRawPublicKey(fakeDebtorKeyPair.publicKey);
      
      // Keep the same offer (from foil), but fake the acceptance
      const fakeFoilHash = await sha256(generateSecret());
      const fakeAcceptanceSignature = await signAcceptance(
        stock.record.offer, // Use the same offer
        fakeDebtorPublicKey,
        fakeFoilHash,
        fakeDebtorKeyPair.privateKey
      );

      // Replace acceptance in stock
      stock.record.debtorPublicKey = fakeDebtorPublicKey;
      stock.record.foilHash = fakeFoilHash;
      stock.record.acceptanceSignature = fakeAcceptanceSignature;
      
      // Keep real foil unchanged
      // Now the debtor public keys differ → step 4
      break;
    }

    // 9. secondPersonAccepts: different debtor's public key/foil/acceptance: step 4
    case 'secondPersonAccepts': {
      // A second person (different debtor) accepts the SAME offer
      // We need to generate a second valid acceptance for the same offer
      const recordId = 'forge-attack-second-debtor-' + Date.now();
      const secondDebtorKeyPair = await generateKeypair('debtor', recordId, true); // Memory-only
      const secondDebtorPublicKey = await exportRawPublicKey(secondDebtorKeyPair.publicKey);
      const secondFoilSecret = generateSecret();
      const secondFoilHash = await sha256(secondFoilSecret);
      
      // Sign acceptance for the SAME offer with second debtor's key
      const secondAcceptanceSignature = await signAcceptance(
        stock.record.offer,
        secondDebtorPublicKey,
        secondFoilHash,
        secondDebtorKeyPair.privateKey
      );
      
      // Replace acceptance in stock
      stock.record.debtorPublicKey = secondDebtorPublicKey;
      stock.record.foilHash = secondFoilHash;
      stock.record.acceptanceSignature = secondAcceptanceSignature;
      
      // Keep real foil unchanged
      // Now the debtor public keys differ → step 4
      break;
    }

    // 10. stockSecretFromOtherStick: step 6
    case 'stockSecretFromOtherStick':
      stock.secret = new Uint8Array(secondStick.stock.secret);
      break;

    // 11. bothStock: step 5
    case 'bothStock':
      foil.role = 'stock';
      break;
  }
}

async function renderMatchedHalves(_stock: TallyHalf, resultArea: HTMLElement): Promise<void> {
  if (!demoStockGeometry) return;

  const canvasContainer = document.createElement('div');
  canvasContainer.style.cssText = `
    position: relative;
    margin: 2rem auto;
    max-width: 480px;
    width: 100%;
  `;

  const stockCanvas = document.createElement('canvas');
  stockCanvas.width = 480;
  stockCanvas.height = 120;
  stockCanvas.style.cssText = 'display: block; width: 100%; height: auto;';
  renderStick(stockCanvas, demoStockGeometry, 'stock');

  const foilCanvas = document.createElement('canvas');
  foilCanvas.width = 480;
  foilCanvas.height = 120;
  foilCanvas.style.cssText = 'display: block; width: 100%; height: auto;';
  renderStick(foilCanvas, demoStockGeometry, 'foil');

  canvasContainer.appendChild(stockCanvas);
  canvasContainer.appendChild(foilCanvas);
  resultArea.appendChild(canvasContainer);
}

async function renderMismatchedHalves(stock: TallyHalf, foil: TallyHalf, resultArea: HTMLElement): Promise<void> {
  const stockSeed = await computeV2DrawingSeed(stock.record);
  const stockGeometry = describeStickWithSeed(stock.record.offer.amount, stockSeed);

  const foilSeed = await computeV2DrawingSeed(foil.record);
  const foilGeometry = describeStickWithSeed(foil.record.offer.amount, foilSeed);

  const canvasContainer = document.createElement('div');
  canvasContainer.style.cssText = `
    position: relative;
    margin: 2rem auto;
    max-width: 480px;
    width: 100%;
  `;

  const stockCanvas = document.createElement('canvas');
  stockCanvas.width = 480;
  stockCanvas.height = 120;
  stockCanvas.style.cssText = 'display: block; width: 100%; height: auto; margin-bottom: 20px;';
  renderStick(stockCanvas, stockGeometry, 'stock');

  const foilCanvas = document.createElement('canvas');
  foilCanvas.width = 480;
  foilCanvas.height = 120;
  foilCanvas.style.cssText = 'display: block; width: 100%; height: auto; transform: translateX(15px); opacity: 0.9;';
  renderStick(foilCanvas, foilGeometry, 'foil');

  canvasContainer.appendChild(stockCanvas);
  canvasContainer.appendChild(foilCanvas);
  resultArea.appendChild(canvasContainer);
}
