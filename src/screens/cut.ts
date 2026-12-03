/**
 * Cut screen - T5: generate offer, display QR
 */

import { generateKeypair, signOffer, generateSecret, sha256, exportRawPublicKey } from '../crypto-v2';
import { encodeOffer } from '../encoding';
import { storePendingOffer } from '../pending-offers';
import { generateQRDataURL } from '../qr-display';
import type { TallyOffer } from '../record-v2';

export async function renderCutScreen(root: HTMLElement): Promise<void> {
  root.innerHTML = `
    <div class="v2-container">
      <div class="hero">
        <p>A debt record nobody can forge. No server. No account. Just two phones.</p>
        <p class="tagline">Inspired by the English tally sticks, 1100s-1834.</p>
      </div>

      <div class="form-container">
        <h2>Cut a New Stick</h2>
        <div class="form-grid">
          <div class="field">
            <label for="f-amount">Amount (1-9999)</label>
            <input type="number" id="f-amount" min="1" max="9999" placeholder="50" required>
          </div>
          <div class="field">
            <label for="f-currency">Currency (1-8 chars)</label>
            <input type="text" id="f-currency" maxlength="8" placeholder="USD" required>
          </div>
          <div class="field full-width">
            <label for="f-memo">Memo (1-80 chars)</label>
            <input type="text" id="f-memo" maxlength="80" placeholder="Lunch split" required>
          </div>
          <div class="field">
            <label for="f-creditor">Creditor nickname (you)</label>
            <input type="text" id="f-creditor" maxlength="30" placeholder="Alice" required>
          </div>
          <div class="field">
            <label for="f-debtor">Debtor nickname (them)</label>
            <input type="text" id="f-debtor" maxlength="30" placeholder="Bob" required>
          </div>
        </div>
        <div class="btn-wrapper">
          <button type="submit" id="btn-cut" class="btn-primary">Cut the Stick</button>
        </div>
      </div>
      
      <div id="result-area"></div>
    </div>
  `;

  const btn = document.getElementById('btn-cut') as HTMLButtonElement;
  
  btn.addEventListener('click', async (e) => {
    e.preventDefault();
    
    btn.disabled = true;
    btn.textContent = 'Generating...';

    await handleCutSubmit();
    
    btn.disabled = false;
    btn.textContent = 'Cut the Stick';
  });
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
  container.style.cssText = 'background: #f5f5f5; padding: 2rem; margin-top: 2rem; border-radius: 8px;';

  const heading = document.createElement('h2');
  heading.style.marginTop = '0';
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
  backLink.style.color = '#666';
  backLink.textContent = '← Back to form';
  backPara.appendChild(backLink);
  container.appendChild(backPara);

  resultArea.innerHTML = '';
  resultArea.appendChild(container);
}
