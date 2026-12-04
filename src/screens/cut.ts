/**
 * Cut screen - T5: generate offer, display QR
 */

import { generateKeypair, signOffer, generateSecret, sha256, exportRawPublicKey } from '../crypto-v2';
import { encodeOffer } from '../encoding';
import { storePendingOffer } from '../pending-offers';
import { generateQRDataURL } from '../qr-display';
import { createShareControls } from '../share-link';
import { mountVoiceInput } from '../voice';
import type { TallyOffer } from '../record-v2';

export async function renderCutScreen(root: HTMLElement): Promise<void> {
  root.innerHTML = `
    <div class="v2-container">
      <div class="hero">
        <p>A debt record neither side can quietly change. No server. No account. Just two phones.</p>
        <p class="tagline">Inspired by the English tally sticks, 1100s-1834.</p>
      </div>

      <div style="max-width: 600px; margin: 0 auto 2rem; padding: 0 1rem;">
        <button type="button" id="btn-story" class="btn-primary" style="width: 100%; font-size: 1rem; padding: 1rem;">
          Play the Halloween story \u2014 no second phone needed
        </button>
      </div>

      <div id="voice-area"></div>

      <div class="form-container">
        <h2>Cut a New Stick</h2>
        <div class="form-grid">
          <div class="field">
            <label for="f-amount">Amount (1-9999)</label>
            <input type="number" id="f-amount" min="1" max="9999" value="50" required>
            <div class="field-error" id="error-amount"></div>
          </div>
          <div class="field">
            <label for="f-currency">Currency (1-8 chars)</label>
            <input type="text" id="f-currency" maxlength="8" value="USD" required>
            <div class="field-error" id="error-currency"></div>
          </div>
          <div class="field full-width">
            <label for="f-memo">Memo (1-80 chars)</label>
            <input type="text" id="f-memo" maxlength="80" value="Lunch split" required>
            <div class="field-error" id="error-memo"></div>
          </div>
          <div class="field">
            <label for="f-creditor">Creditor nickname (you)</label>
            <input type="text" id="f-creditor" maxlength="30" value="Alice" required>
            <div class="field-error" id="error-creditor"></div>
          </div>
          <div class="field">
            <label for="f-debtor">Debtor nickname (them)</label>
            <input type="text" id="f-debtor" maxlength="30" value="Bob" required>
            <div class="field-error" id="error-debtor"></div>
          </div>
        </div>
        <div class="btn-wrapper">
          <button type="button" id="btn-demo" class="btn-secondary" style="margin-right: 1rem;">Fill demo values</button>
          <button type="submit" id="btn-cut" class="btn-primary">Cut the Stick</button>
        </div>
      </div>
      
      <div id="result-area"></div>
    </div>
  `;

  const btn = document.getElementById('btn-cut') as HTMLButtonElement;
  const demoBtn = document.getElementById('btn-demo') as HTMLButtonElement;
  const storyBtn = document.getElementById('btn-story') as HTMLButtonElement;

  mountVoiceInput(document.getElementById('voice-area') as HTMLElement);
  
  storyBtn.addEventListener('click', () => {
    location.hash = '#story';
  });
  
  demoBtn.addEventListener('click', () => {
    (document.getElementById('f-amount') as HTMLInputElement).value = '50';
    (document.getElementById('f-currency') as HTMLInputElement).value = 'USD';
    (document.getElementById('f-memo') as HTMLInputElement).value = 'Lunch split';
    (document.getElementById('f-creditor') as HTMLInputElement).value = 'Alice';
    (document.getElementById('f-debtor') as HTMLInputElement).value = 'Bob';
    clearErrors();
  });
  
  btn.addEventListener('click', async (e) => {
    e.preventDefault();
    
    clearErrors();
    
    // Validate first
    const validation = validateForm();
    if (!validation.valid) {
      showError(validation.field, validation.message);
      return;
    }
    
    btn.disabled = true;
    btn.textContent = 'Generating...';

    await handleCutSubmit();
    
    btn.disabled = false;
    btn.textContent = 'Cut the Stick';
  });
}

function clearErrors(): void {
  document.getElementById('error-amount')!.textContent = '';
  document.getElementById('error-currency')!.textContent = '';
  document.getElementById('error-memo')!.textContent = '';
  document.getElementById('error-creditor')!.textContent = '';
  document.getElementById('error-debtor')!.textContent = '';
}

function showError(field: string, message: string): void {
  const errorEl = document.getElementById(`error-${field}`);
  if (errorEl) {
    errorEl.textContent = message;
    errorEl.style.color = '#f87171';
    errorEl.style.fontSize = '0.875rem';
    errorEl.style.marginTop = '0.25rem';
  }
}

function validateForm(): { valid: boolean; field: string; message: string } {
  const amountInput = (document.getElementById('f-amount') as HTMLInputElement).value.trim();
  const currency = (document.getElementById('f-currency') as HTMLInputElement).value.trim();
  const memo = (document.getElementById('f-memo') as HTMLInputElement).value.trim();
  const creditor = (document.getElementById('f-creditor') as HTMLInputElement).value.trim();
  const debtor = (document.getElementById('f-debtor') as HTMLInputElement).value.trim();

  // Amount validation
  if (amountInput === '') {
    return { valid: false, field: 'amount', message: 'Amount is required' };
  }
  
  const amount = parseInt(amountInput);
  if (isNaN(amount)) {
    return { valid: false, field: 'amount', message: 'Amount must be a whole number' };
  }
  
  if (!Number.isInteger(parseFloat(amountInput))) {
    return { valid: false, field: 'amount', message: 'Amount must be a whole number (no decimals)' };
  }
  
  if (amount < 1 || amount > 9999) {
    return { valid: false, field: 'amount', message: 'Amount must be between 1 and 9999' };
  }

  // Currency validation
  if (currency.length < 1 || currency.length > 8) {
    return { valid: false, field: 'currency', message: 'Currency must be 1-8 characters' };
  }

  // Memo validation
  if (memo.length < 1 || memo.length > 80) {
    return { valid: false, field: 'memo', message: 'Memo must be 1-80 characters' };
  }

  // Creditor validation
  if (creditor.length < 1 || creditor.length > 30) {
    return { valid: false, field: 'creditor', message: 'Creditor nickname must be 1-30 characters' };
  }

  // Debtor validation
  if (debtor.length < 1 || debtor.length > 30) {
    return { valid: false, field: 'debtor', message: 'Debtor nickname must be 1-30 characters' };
  }

  return { valid: true, field: '', message: '' };
}

async function handleCutSubmit(): Promise<void> {
  // Get form values
  const amount = parseInt((document.getElementById('f-amount') as HTMLInputElement).value);
  const currency = (document.getElementById('f-currency') as HTMLInputElement).value.trim();
  const memo = (document.getElementById('f-memo') as HTMLInputElement).value.trim();
  const creditor = (document.getElementById('f-creditor') as HTMLInputElement).value.trim();
  const debtor = (document.getElementById('f-debtor') as HTMLInputElement).value.trim();

  // Generate recordId with crypto.randomUUID() - no user text
  const recordId = crypto.randomUUID();

  // Generate creditor keypair, store in IndexedDB
  const keyPair = await generateKeypair('creditor', recordId);

  // Generate stockSecret (32 bytes), compute stockHash
  const stockSecret = generateSecret();
  const stockHash = await sha256(stockSecret);

  // Export creditor public key
  const creditorPublicKey = await exportRawPublicKey(keyPair.publicKey);

  // Build TallyOffer with creditorSignature (empty placeholder)
  const offer: TallyOffer = {
    amount,
    currency,
    memo,
    creditor,
    debtor,
    createdAt: new Date().toISOString(),
    stockHash,
    creditorPublicKey,
    creditorSignature: new Uint8Array(64), // empty placeholder
  };

  // Sign offer
  offer.creditorSignature = await signOffer(offer, keyPair.privateKey);

  // Store pending offer (survives tab close, 24h expiry)
  await storePendingOffer(recordId, offer, stockSecret);

  // Encode offer
  const offerEncoded = await encodeOffer(offer);

  // Create full URL
  const fullURL = `${location.origin}${location.pathname}#o=${offerEncoded}`;

  // Display fullscreen QR
  await displayOfferQR(fullURL);

  // After QR dismissed, show "Waiting for debtor" message + "Scan acceptance QR" button
  showWaitingForAcceptance(recordId);
}

async function displayOfferQR(fullURL: string): Promise<void> {
  const qrDataURL = await generateQRDataURL(fullURL);

  // Create fullscreen overlay
  const overlay = document.createElement('div');
  overlay.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(0, 0, 0, 0.95);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    z-index: 10000;
  `;

  const title = document.createElement('div');
  title.textContent = 'Offer — debtor scans this';
  title.style.cssText = 'color: white; font-size: 24px; margin-bottom: 2rem;';
  overlay.appendChild(title);

  const img = document.createElement('img');
  img.src = qrDataURL;
  img.style.cssText = 'max-width: 400px; width: 90%; background: white; padding: 20px;';
  overlay.appendChild(img);

  overlay.appendChild(createShareControls(fullURL));

  const closeBtn = document.createElement('button');
  closeBtn.textContent = 'Close';
  closeBtn.style.cssText = 'margin-top: 2rem; padding: 1rem 2rem; font-size: 16px;';
  overlay.appendChild(closeBtn);

  document.body.appendChild(overlay);

  // Wait for close
  await new Promise<void>((resolve) => {
    closeBtn.addEventListener('click', () => {
      document.body.removeChild(overlay);
      resolve();
    });
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        document.body.removeChild(overlay);
        resolve();
      }
    });
  });
}

function showWaitingForAcceptance(recordId: string): void {
  const resultArea = document.getElementById('result-area');
  if (!resultArea) return;

  // Build DOM safely with textContent (no innerHTML)
  const container = document.createElement('div');
  container.style.cssText = 'background: #1d130a; color: var(--ink); border: 2px solid var(--candle); padding: 2rem; margin-top: 2rem; border-radius: 8px;';

  const heading = document.createElement('h2');
  heading.style.marginTop = '0';
  heading.style.color = 'var(--candle)';
  heading.textContent = '✓ Offer Created';
  container.appendChild(heading);

  const waitingText = document.createElement('p');
  waitingText.textContent = 'Waiting for debtor to accept…';
  container.appendChild(waitingText);

  const idPara = document.createElement('p');
  const idLabel = document.createElement('small');
  idLabel.textContent = `Record ID: ${recordId}`;
  idPara.appendChild(idLabel);
  container.appendChild(idPara);

  const scanBtn = document.createElement('button');
  scanBtn.id = 'scan-acceptance-btn';
  scanBtn.style.cssText = 'padding: 1rem 2rem; font-size: 1rem; margin-top: 1rem;';
  scanBtn.textContent = 'Scan Acceptance QR';
  scanBtn.addEventListener('click', () => {
    location.hash = '#a=';
  });
  container.appendChild(scanBtn);

  const backPara = document.createElement('p');
  backPara.style.marginTop = '1rem';
  const backLink = document.createElement('a');
  backLink.href = '#';
  backLink.style.color = 'var(--candle)';
  backLink.textContent = '← Back to form';
  backPara.appendChild(backLink);
  container.appendChild(backPara);

  resultArea.innerHTML = '';
  resultArea.appendChild(container);
}
