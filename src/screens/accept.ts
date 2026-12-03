/**
 * Accept screen - T6: scan offer, verify, accept, display acceptance QR
 */

import { decodeOffer, encodeAcceptanceFromData, encodeHalf } from '../encoding';
import {
  generateKeypair,
  signAcceptance,
  verifyOfferSignature,
  generateSecret,
  sha256,
  exportRawPublicKey,
} from '../crypto-v2';
import { generateQRDataURL } from '../qr-display';
import { createShareControls, HALF_LINK_WARNING } from '../share-link';
import type { TallyOffer, TallyAcceptanceData, TallyHalf } from '../record-v2';
import { startScanning } from '../scan';
import { openDB, STORE_DEBTOR_HALVES } from '../db';
import { drawHalfPicture } from '../draw-half';

let currentOffer: TallyOffer | null = null;
let currentRecordId: string | null = null;

export async function renderAcceptScreen(root: HTMLElement): Promise<void> {
  // Check if URL has offer fragment (#o=...)
  const fragment = location.hash.slice(1);
  if (fragment.startsWith('o=')) {
    const offerEncoded = fragment.slice(2);
    await loadOfferFromURL(root, offerEncoded);
  } else {
    showScanPrompt(root);
  }
}

function showScanPrompt(root: HTMLElement): void {
  root.innerHTML = '';
  
  const container = document.createElement('div');
  container.style.cssText = 'max-width: 600px; margin: 2rem auto; padding: 1rem;';

  const heading = document.createElement('h1');
  heading.textContent = 'Accept Offer';
  container.appendChild(heading);

  const description = document.createElement('p');
  description.textContent = 'Scan the creditor\'s offer QR code to review and accept the debt record.';
  container.appendChild(description);

  const scanBtn = document.createElement('button');
  scanBtn.className = 'btn-primary';
  scanBtn.style.marginTop = '2rem';
  scanBtn.textContent = 'Scan Offer QR';
  scanBtn.addEventListener('click', async () => {
    try {
      await startScanningForOffer(root);
    } catch (err) {
      showError(root, `Camera error: ${(err as Error).message}`);
    }
  });
  container.appendChild(scanBtn);

  root.appendChild(container);
}

async function startScanningForOffer(root: HTMLElement): Promise<void> {
  // Show scanning UI
  root.innerHTML = '';
  
  const container = document.createElement('div');
  container.style.cssText = 'max-width: 600px; margin: 2rem auto; padding: 1rem;';

  const heading = document.createElement('h2');
  heading.textContent = 'Scanning...';
  container.appendChild(heading);

  const video = document.createElement('video');
  video.style.cssText = 'width: 100%; max-width: 400px; display: block; margin: 1rem auto;';
  container.appendChild(video);

  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'btn-secondary';
  cancelBtn.style.marginTop = '1rem';
  cancelBtn.textContent = 'Cancel';
  container.appendChild(cancelBtn);

  root.appendChild(container);

  // Start scanning
  const { result, stop } = await startScanning(video);

  cancelBtn.addEventListener('click', () => {
    stop();
    showScanPrompt(root);
  });

  // Wait for result
  try {
    const scanResult = await result;
    stop();
    await handleScannedOffer(root, scanResult.data);
  } catch (err) {
    stop();
    showError(root, `Scan failed: ${(err as Error).message}`);
  }
}

async function handleScannedOffer(root: HTMLElement, data: string): Promise<void> {
  try {
    // Parse URL or raw data
    let offerEncoded: string;
    if (data.startsWith('http') || data.startsWith('#')) {
      const url = new URL(data.startsWith('#') ? `http://dummy${data}` : data);
      const fragment = url.hash.slice(1);
      if (!fragment.startsWith('o=')) {
        showError(root, 'Invalid offer URL: missing "o=" fragment');
        return;
      }
      offerEncoded = fragment.slice(2);
    } else {
      offerEncoded = data;
    }

    await loadOfferFromURL(root, offerEncoded);
  } catch (err) {
    showError(root, `Failed to decode offer: ${(err as Error).message}`);
  }
}

async function loadOfferFromURL(root: HTMLElement, offerEncoded: string): Promise<void> {
  try {
    // Decode offer
    const offer = await decodeOffer(offerEncoded);

    // Verify creditor signature
    const isValid = await verifyOfferSignature(offer);
    if (!isValid) {
      showError(root, 'Invalid offer: creditor signature verification failed');
      return;
    }

    // Check if offer has expired (24h)
    const createdAt = new Date(offer.createdAt);
    const now = new Date();
    const ageHours = (now.getTime() - createdAt.getTime()) / (1000 * 60 * 60);
    if (ageHours > 24) {
      showError(root, 'Offer has expired (older than 24 hours)');
      return;
    }

    // Store offer for acceptance
    currentOffer = offer;
    currentRecordId = crypto.randomUUID(); // Generate new recordId for debtor

    // Show offer preview
    showOfferPreview(root, offer);
  } catch (err) {
    showError(root, `Failed to load offer: ${(err as Error).message}`);
  }
}

function showOfferPreview(root: HTMLElement, offer: TallyOffer): void {
  root.innerHTML = '';

  const container = document.createElement('div');
  container.style.cssText = 'max-width: 600px; margin: 2rem auto; padding: 1rem;';

  const heading = document.createElement('h1');
  heading.textContent = 'Review Offer';
  container.appendChild(heading);

  const description = document.createElement('p');
  description.textContent = 'Review the offer details below. If you agree, tap Accept to sign and generate your half.';
  container.appendChild(description);

  // Offer details card
  const card = document.createElement('div');
  card.className = 'record-card';

  const fields = [
    ['Amount', `${offer.amount} ${offer.currency}`],
    ['Memo', offer.memo],
    ['Creditor', offer.creditor],
    ['Debtor', offer.debtor],
    ['Date', new Date(offer.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })],
  ];

  for (const [label, value] of fields) {
    const fieldDiv = document.createElement('div');
    fieldDiv.className = 'record-field';

    const labelSpan = document.createElement('span');
    labelSpan.className = 'record-label';
    labelSpan.textContent = `${label}:`;
    fieldDiv.appendChild(labelSpan);

    const valueSpan = document.createElement('span');
    valueSpan.textContent = value;
    fieldDiv.appendChild(valueSpan);

    card.appendChild(fieldDiv);
  }

  container.appendChild(card);

  // Accept button
  const acceptBtn = document.createElement('button');
  acceptBtn.className = 'btn-primary';
  acceptBtn.style.cssText = 'margin-top: 2rem; width: 100%;';
  acceptBtn.textContent = 'Accept & Sign';
  acceptBtn.addEventListener('click', async () => {
    acceptBtn.disabled = true;
    acceptBtn.textContent = 'Generating...';
    await handleAccept(root);
  });
  container.appendChild(acceptBtn);

  // Cancel button
  const cancelBtn = document.createElement('button');
  cancelBtn.className = 'btn-secondary';
  cancelBtn.style.cssText = 'margin-top: 1rem; width: 100%;';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', () => {
    currentOffer = null;
    currentRecordId = null;
    showScanPrompt(root);
  });
  container.appendChild(cancelBtn);

  root.appendChild(container);
}

async function handleAccept(root: HTMLElement): Promise<void> {
  if (!currentOffer || !currentRecordId) {
    showError(root, 'No offer to accept');
    return;
  }

  const acceptBtn = document.querySelector('button.btn-primary') as HTMLButtonElement | null;

  try {
    // Generate debtor keypair, store in IndexedDB
    const keyPair = await generateKeypair('debtor', currentRecordId);

    // Generate foilSecret (32 bytes), compute foilHash
    const foilSecret = generateSecret();
    const foilHash = await sha256(foilSecret);

    // Export debtor public key
    const debtorPublicKey = await exportRawPublicKey(keyPair.publicKey);

    // Build TallyAcceptanceData with acceptanceSignature (empty placeholder)
    const acceptance: TallyAcceptanceData = {
      offer: currentOffer,
      debtorPublicKey,
      foilHash,
      acceptanceSignature: new Uint8Array(64), // empty placeholder
    };

    // Sign acceptance
    acceptance.acceptanceSignature = await signAcceptance(
      currentOffer,
      debtorPublicKey,
      foilHash,
      keyPair.privateKey
    );

    // Store foil half in IndexedDB (for later retrieval)
    await storeDebtorHalf(currentRecordId, foilSecret, currentOffer, debtorPublicKey, acceptance.acceptanceSignature);

    // Build TallyHalf for rendering
    const foilHalf = {
      record: {
        offer: currentOffer,
        debtorPublicKey,
        foilHash,
        acceptanceSignature: acceptance.acceptanceSignature,
      },
      role: 'foil' as const,
      secret: foilSecret,
    };

    // Encode acceptance
    const acceptanceEncoded = await encodeAcceptanceFromData(acceptance);

    // Create full URL
    const fullURL = `${location.origin}${location.pathname}#a=${acceptanceEncoded}`;

    // Display fullscreen QR
    await displayAcceptanceQR(fullURL);

    // After QR dismissed, show foil half picture and options
    await showAcceptanceComplete(root, foilHalf);
  } catch (err) {
    // Re-enable button on error
    if (acceptBtn) {
      acceptBtn.disabled = false;
      acceptBtn.textContent = 'Accept & Sign';
    }
    showError(root, `Failed to accept offer: ${(err as Error).message}`);
  }
}

async function storeDebtorHalf(
  recordId: string,
  foilSecret: Uint8Array,
  offer: TallyOffer,
  debtorPublicKey: Uint8Array,
  acceptanceSignature: Uint8Array
): Promise<void> {
  // Store debtor's foil half in IndexedDB for later retrieval
  const db = await openDB();
  
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_DEBTOR_HALVES, 'readwrite');
    const store = tx.objectStore(STORE_DEBTOR_HALVES);
    
    store.put({
      recordId,
      foilSecret: Array.from(foilSecret),
      offer,
      debtorPublicKey: Array.from(debtorPublicKey),
      acceptanceSignature: Array.from(acceptanceSignature),
      createdAt: new Date().toISOString(),
    });
    
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function displayAcceptanceQR(fullURL: string): Promise<void> {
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
  title.textContent = 'Acceptance — creditor scans this';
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

async function showAcceptanceComplete(root: HTMLElement, foilHalf: TallyHalf): Promise<void> {
  root.innerHTML = '';

  const container = document.createElement('div');
  container.style.cssText = 'max-width: 600px; margin: 2rem auto; padding: 1rem;';

  const heading = document.createElement('h1');
  heading.textContent = '✓ Acceptance Complete';
  container.appendChild(heading);

  const message = document.createElement('p');
  message.textContent = 'Your half is saved on this phone.';
  message.style.cssText = 'font-size: 1.1rem; margin: 1rem 0;';
  container.appendChild(message);

  // Draw foil half canvas
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 120;
  canvas.style.cssText = 'width: 100%; height: auto; margin: 1rem 0; border: 1px solid #5a3a1a; border-radius: 4px;';
  await drawHalfPicture(foilHalf, canvas);
  container.appendChild(canvas);

  const caption = document.createElement('p');
  caption.textContent = 'Your foil half (debtor)';
  caption.style.cssText = 'text-align: center; color: #a89070; font-size: 0.875rem; margin-top: 0.5rem;';
  container.appendChild(caption);

  // Buttons
  const btnContainer = document.createElement('div');
  btnContainer.style.cssText = 'display: flex; flex-direction: column; gap: 0.75rem; margin-top: 2rem;';

  const showQRBtn = document.createElement('button');
  showQRBtn.className = 'btn-primary';
  showQRBtn.textContent = 'Show My Half (QR)';
  showQRBtn.addEventListener('click', async () => {
    const halfURL = `${location.origin}${location.pathname}#h=${await encodeHalf(foilHalf)}`;
    const qrDataURL = await generateQRDataURL(halfURL, { errorCorrectionLevel: 'L', size: 800 });
    await displayQROverlay(qrDataURL, 'Your Foil Half', halfURL);
  });
  btnContainer.appendChild(showQRBtn);

  const matchBtn = document.createElement('button');
  matchBtn.className = 'btn-primary';
  matchBtn.textContent = 'Go to Match';
  matchBtn.addEventListener('click', () => {
    location.hash = '#match';
  });
  btnContainer.appendChild(matchBtn);

  const seamBtn = document.createElement('button');
  seamBtn.className = 'btn-secondary';
  seamBtn.textContent = 'Seam mode';
  seamBtn.addEventListener('click', () => {
    enterSingleHalfSeamMode(foilHalf);
  });
  btnContainer.appendChild(seamBtn);

  container.appendChild(btnContainer);

  root.appendChild(container);
}

async function displayQROverlay(qrDataURL: string, title: string, shareUrl: string): Promise<void> {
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

  const titleEl = document.createElement('div');
  titleEl.textContent = title;
  titleEl.style.cssText = 'color: white; font-size: 24px; margin-bottom: 2rem;';
  overlay.appendChild(titleEl);

  const img = document.createElement('img');
  img.src = qrDataURL;
  img.style.cssText = 'max-width: 400px; width: 90%; background: white; padding: 20px;';
  overlay.appendChild(img);

  overlay.appendChild(createShareControls(shareUrl, { warning: HALF_LINK_WARNING }));

  const closeBtn = document.createElement('button');
  closeBtn.textContent = 'Close';
  closeBtn.style.cssText = 'margin-top: 2rem; padding: 1rem 2rem; font-size: 16px;';
  overlay.appendChild(closeBtn);

  document.body.appendChild(overlay);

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


function enterSingleHalfSeamMode(half: TallyHalf): void {
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: #3a2a1a; display: flex; align-items: center; justify-content: center; z-index: 10000;';
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 120;
  canvas.style.cssText = 'width: 100%; height: auto; max-width: 100vw;';
  drawHalfPicture(half, canvas, { seamMode: true });
  overlay.appendChild(canvas);
  overlay.addEventListener('click', () => { document.body.removeChild(overlay); });
  document.body.appendChild(overlay);
}


function showError(root: HTMLElement, message: string): void {
  root.innerHTML = '';
  const container = document.createElement('div');
  container.style.cssText = 'max-width: 600px; margin: 2rem auto; padding: 1rem;';
  const heading = document.createElement('h1');
  heading.textContent = 'Error';
  container.appendChild(heading);
  const banner = document.createElement('div');
  banner.className = 'banner fail';
  banner.textContent = message;
  container.appendChild(banner);
  const backBtn = document.createElement('button');
  backBtn.className = 'btn-secondary';
  backBtn.style.marginTop = '2rem';
  backBtn.textContent = 'Try Again';
  backBtn.addEventListener('click', () => { showScanPrompt(root); });
  container.appendChild(backBtn);
  root.appendChild(container);
}
