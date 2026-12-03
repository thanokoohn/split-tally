/**
 * Forge Lab - T10B: Attack demonstrations with real matchHalves verification
 * Each attack builds from ONE honest pair and runs the real match algorithm.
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

let demoStick: { stock: TallyHalf; foil: TallyHalf } | null = null;
let secondStick: { stock: TallyHalf; foil: TallyHalf } | null = null;
let demoStockGeometry: StickGeometry | null = null;

export async function renderForgeScreen(root: HTMLElement): Promise<void> {
  root.innerHTML = `
    <div class="v2-container">
      <h1>Forge Lab</h1>
      <p>Try to cheat. Watch the app catch it.</p>
      
      <div id="init-status" style="margin: 1rem 0; padding: 0.5rem; background: #1a1a1a; border-radius: 4px; min-height: 1.5rem; color: #a89070;">
        Loading demo stick...
      </div>
      
      <div style="margin: 2rem 0; padding: 1rem; background: #1a3a1a; border-radius: 4px;">
        <p style="margin: 0.5rem 0; color: #4ade80; font-weight: bold;">Demo Stick: "Hackathon Bounty" - 100 USD from Alice to Bob</p>
      </div>
      
      <div id="result-area" style="margin: 2rem 0; scroll-margin-top: 100px;"></div>
      
      <button id="btn-reset" class="btn-secondary" style="display: none; margin: 1rem 0; width: 100%;">Reset</button>
      
      <button class="attack-btn btn-primary" data-attack="honest" style="width: 100%;">✓ Honest Pair (no cheating)</button>
      
      <h3 style="margin: 2rem 0 1rem 0; color: #d4a574;">Change one half</h3>
      <div class="attack-group" style="display: flex; flex-direction: column; gap: 0.5rem; margin-bottom: 1.5rem;">
        <button class="attack-btn btn-secondary" data-attack="changeAmountOneHalf">Change Amount (stock only)</button>
        <button class="attack-btn btn-secondary" data-attack="changeMemoOneHalf">Change Memo (stock only)</button>
        <button class="attack-btn btn-secondary" data-attack="flipCreditorSigBitOneHalf">Flip Creditor Sig (stock only)</button>
      </div>
      
      <h3 style="margin: 2rem 0 1rem 0; color: #d4a574;">Rewrite both halves</h3>
      <div class="attack-group" style="display: flex; flex-direction: column; gap: 0.5rem; margin-bottom: 1.5rem;">
        <button class="attack-btn btn-secondary" data-attack="changeAmountBothHalves">Rewrite Amount (both halves)</button>
        <button class="attack-btn btn-secondary" data-attack="flipCreditorSigBitBothHalves">Flip Creditor Sig (both)</button>
        <button class="attack-btn btn-secondary" data-attack="changeStockHashBothHalves">Change Stock Hash (both)</button>
        <button class="attack-btn btn-secondary" data-attack="swapPublicKeyBothHalves">Swap Public Key (both)</button>
      </div>
      
      <h3 style="margin: 2rem 0 1rem 0; color: #d4a574;">Cheat with acceptance or secrets</h3>
      <div class="attack-group" style="display: flex; flex-direction: column; gap: 0.5rem; margin-bottom: 1.5rem;">
        <button class="attack-btn btn-secondary" data-attack="removeAcceptanceBothHalves">Remove Acceptance</button>
        <button class="attack-btn btn-secondary" data-attack="swapAcceptanceBothHalves">Swap Acceptance</button>
        <button class="attack-btn btn-secondary" data-attack="changeCreditorSigAfterAcceptance">Re-sign After Acceptance</button>
        <button class="attack-btn btn-secondary" data-attack="creditorForgesAcceptance">Creditor Forges Acceptance</button>
        <button class="attack-btn btn-secondary" data-attack="secondPersonAccepts">Second Person Accepts</button>
        <button class="attack-btn btn-secondary" data-attack="stockSecretFromOtherStick">Wrong Stock Secret</button>
        <button class="attack-btn btn-secondary" data-attack="bothStock">Both Stock (not foil)</button>
      </div>
      
      <div id="status-line" style="margin-top: 2rem; padding: 0.5rem; text-align: center; color: #a89070; font-size: 0.85rem; border-top: 1px solid #5a3a1a;">
        Ready
      </div>
    </div>
  `;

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
    amount: 100,
    currency: 'USD',
    memo: 'Hackathon Bounty',
    creditor: 'Alice',
    debtor: 'Bob',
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

    resultArea.innerHTML = '';

    // Show two-line plain English explanation
    const explanation = document.createElement('div');
    explanation.style.cssText = `
      padding: 1rem;
      margin-bottom: 1rem;
      background: ${result.success ? '#1a4d1a' : '#4d1a1a'};
      border-radius: 4px;
      border-left: 4px solid ${result.success ? '#4ade80' : '#f87171'};
    `;

    const whatLine = document.createElement('p');
    whatLine.style.cssText = 'margin: 0 0 0.5rem 0; color: #e0e0e0; font-weight: 500;';
    whatLine.textContent = getWhatForgerTried(attackType);
    explanation.appendChild(whatLine);

    const caughtLine = document.createElement('p');
    caughtLine.style.cssText = `margin: 0; color: ${result.success ? '#4ade80' : '#f87171'}; font-weight: bold;`;
    caughtLine.textContent = result.success 
      ? '✓ All 7 verification steps passed.'
      : `Caught at step ${result.step}: ${result.reason}`;
    explanation.appendChild(caughtLine);

    resultArea.appendChild(explanation);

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
  switch (attackType) {
    case 'honest':
      return 'What the forger tried: Nothing — this is an honest pair.';
    case 'changeAmountOneHalf':
      return 'What the forger tried: Change the amount on only the stock half.';
    case 'changeMemoOneHalf':
      return 'What the forger tried: Change the memo text on only the stock half.';
    case 'flipCreditorSigBitOneHalf':
      return 'What the forger tried: Corrupt the creditor signature on only the stock half.';
    case 'changeAmountBothHalves':
      return 'What the forger tried: Rewrite the amount on both halves to match.';
    case 'flipCreditorSigBitBothHalves':
      return 'What the forger tried: Corrupt the creditor signature on both halves.';
    case 'changeStockHashBothHalves':
      return 'What the forger tried: Change the stock hash on both halves to match.';
    case 'swapPublicKeyBothHalves':
      return 'What the forger tried: Replace the creditor public key on both halves.';
    case 'removeAcceptanceBothHalves':
      return 'What the forger tried: Remove the acceptance signature from both halves.';
    case 'swapAcceptanceBothHalves':
      return 'What the forger tried: Swap in an acceptance signature from a different stick.';
    case 'changeCreditorSigAfterAcceptance':
      return 'What the forger tried: Re-sign the offer after the debtor already accepted.';
    case 'creditorForgesAcceptance':
      return 'What the forger tried: Creditor creates a fake stock using their own key as debtor.';
    case 'secondPersonAccepts':
      return 'What the forger tried: A second person accepts the same offer with their own key.';
    case 'stockSecretFromOtherStick':
      return 'What the forger tried: Use a stock secret from a completely different stick.';
    case 'bothStock':
      return 'What the forger tried: Present two stock halves instead of stock and foil.';
    default:
      return 'What the forger tried: Unknown attack.';
  }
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
