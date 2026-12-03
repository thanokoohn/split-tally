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
      
      <div id="attacks-grid" style="display: grid; gap: 0.75rem; margin: 2rem 0;">
        <button class="attack-btn" data-attack="honest" style="padding: 1rem; font-size: 1rem; background: #1a4d1a; color: #4ade80;">✓ Honest Pair</button>
        <button class="attack-btn" data-attack="changeAmountOneHalf" style="padding: 1rem; font-size: 1rem;">Change Amount (stock only)</button>
        <button class="attack-btn" data-attack="changeMemoOneHalf" style="padding: 1rem; font-size: 1rem;">Change Memo (stock only)</button>
        <button class="attack-btn" data-attack="flipCreditorSigBitOneHalf" style="padding: 1rem; font-size: 1rem;">Flip Creditor Sig (stock only)</button>
        <button class="attack-btn" data-attack="changeAmountBothHalves" style="padding: 1rem; font-size: 1rem;">Rewrite Amount (both halves)</button>
        <button class="attack-btn" data-attack="flipCreditorSigBitBothHalves" style="padding: 1rem; font-size: 1rem;">Flip Creditor Sig (both)</button>
        <button class="attack-btn" data-attack="changeStockHashBothHalves" style="padding: 1rem; font-size: 1rem;">Change Stock Hash (both)</button>
        <button class="attack-btn" data-attack="swapPublicKeyBothHalves" style="padding: 1rem; font-size: 1rem;">Swap Public Key (both)</button>
        <button class="attack-btn" data-attack="removeAcceptanceBothHalves" style="padding: 1rem; font-size: 1rem;">Remove Acceptance</button>
        <button class="attack-btn" data-attack="swapAcceptanceBothHalves" style="padding: 1rem; font-size: 1rem;">Swap Acceptance</button>
        <button class="attack-btn" data-attack="changeCreditorSigAfterAcceptance" style="padding: 1rem; font-size: 1rem;">Re-sign After Acceptance</button>
        <button class="attack-btn" data-attack="creditorForgesAcceptance" style="padding: 1rem; font-size: 1rem;">Creditor Forges Acceptance</button>
        <button class="attack-btn" data-attack="secondPersonAccepts" style="padding: 1rem; font-size: 1rem;">Second Person Accepts</button>
        <button class="attack-btn" data-attack="stockSecretFromOtherStick" style="padding: 1rem; font-size: 1rem;">Wrong Stock Secret</button>
        <button class="attack-btn" data-attack="bothStock" style="padding: 1rem; font-size: 1rem;">Both Stock (not foil)</button>
      </div>
      
      <button id="btn-reset" style="padding: 1rem 2rem; font-size: 1rem; display: none; margin: 1rem 0;">Reset</button>
      
      <div id="result-area"></div>
      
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

    // Show banner with REAL step and reason
    const banner = document.createElement('div');
    banner.style.cssText = `
      padding: 1rem;
      margin-bottom: 1rem;
      border-radius: 4px;
      font-size: 1.1rem;
      font-weight: bold;
    `;

    if (result.success) {
      banner.style.background = '#1a4d1a';
      banner.style.color = '#4ade80';
      banner.textContent = '✓ Verified';
    } else {
      banner.style.background = '#4d1a1a';
      banner.style.color = '#f87171';
      
      // Safe text rendering with REAL step and reason
      const bannerText = document.createTextNode(`✗ Not a match, step ${result.step}: `);
      const reason = document.createTextNode(result.reason);
      banner.appendChild(bannerText);
      banner.appendChild(reason);
    }

    resultArea.appendChild(banner);

    // Show explanation
    const explanation = document.createElement('div');
    explanation.style.cssText = `
      padding: 0.75rem;
      margin-bottom: 1rem;
      background: #2a2a2a;
      border-radius: 4px;
      border-left: 4px solid ${result.success ? '#4ade80' : '#f87171'};
      color: #ccc;
    `;
    explanation.textContent = getExplanation(attackType, result.step);
    resultArea.appendChild(explanation);

    // Show halves
    if (!result.success) {
      await renderMismatchedHalves(stock, foil, resultArea);
    } else {
      await renderMatchedHalves(stock, resultArea);
    }

    // Show reset button
    document.getElementById('btn-reset')!.style.display = 'block';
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
  }
}

function getExplanation(attackType: AttackType, step: number): string {
  switch (attackType) {
    case 'honest':
      return 'All 7 verification steps passed.';
    case 'changeAmountOneHalf':
    case 'changeMemoOneHalf':
    case 'flipCreditorSigBitOneHalf':
      return `Step ${step}: The halves no longer agree on the record content.`;
    case 'changeAmountBothHalves':
      return `Step ${step}: Creditor signature no longer verifies after rewriting the amount in both halves.`;
    case 'flipCreditorSigBitBothHalves':
      return `Step ${step}: Creditor signature corrupted in both halves.`;
    case 'changeStockHashBothHalves':
      return `Step ${step}: Stock hash changed in both halves, but creditor signature covers the original hash.`;
    case 'swapPublicKeyBothHalves':
      return `Step ${step}: Public key replaced in both halves, creditor signature no longer verifies.`;
    case 'removeAcceptanceBothHalves':
      return `Step ${step}: Acceptance signature removed from both halves.`;
    case 'swapAcceptanceBothHalves':
      return `Step ${step}: Acceptance signature from a different stick fails verification.`;
    case 'changeCreditorSigAfterAcceptance':
      return `Step ${step}: Creditor re-signed the offer after the debtor accepted; the acceptance signature no longer verifies because it covered the original creditor signature.`;
    case 'creditorForgesAcceptance':
      return `Step ${step}: Creditor created a fake stock using their own key as "debtor"; paired with the real foil, the debtor public keys do not match. (A creditor can build a whole fake stick for themselves, but the real foil held by the real debtor matters.)`;
    case 'secondPersonAccepts':
      return `Step ${step}: A different debtor accepted the same offer; their foil paired with the real stock fails because the debtor public keys differ.`;
    case 'stockSecretFromOtherStick':
      return `Step ${step}: Stock secret from a different stick does not hash to the committed stockHash.`;
    case 'bothStock':
      return `Step ${step}: Both halves claim to be stock (not foil).`;
    default:
      return 'Attack detected.';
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
