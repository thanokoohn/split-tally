/**
 * Complete screen - T7: creditor scans acceptance QR, verifies, stores stock half
 * T13: Show real stick animation and stock half picture
 */

import { decodeAcceptance, encodeHalf } from '../encoding';
import { verifyAcceptanceSignature } from '../crypto-v2';
import { retrieveByOfferHash, markAccepted } from '../pending-offers';
import { startScanning } from '../scan';
import type { TallyRecord, TallyHalf } from '../record-v2';
import { openDB, STORE_STOCK_HALVES } from '../db';
import { showQRFullscreen } from '../qr-display';
import { HALF_LINK_WARNING } from '../share-link';
import { drawHalfPicture } from '../draw-half';
import { computeV2DrawingSeed } from '../draw-adapter';
import { describeStickWithSeed, renderStick } from '../draw';
import { animateSplit } from '../stick-fx';

let currentStockHalf: TallyHalf | null = null;

export async function renderCompleteScreen(root: HTMLElement): Promise<void> {
  // Check if URL has acceptance fragment (#a=...)
  const fragment = location.hash.slice(1);
  if (fragment.startsWith('a=')) {
    const acceptanceEncoded = fragment.slice(2);
    await loadAcceptanceFromURL(root, acceptanceEncoded);
  } else {
    showScanPrompt(root);
  }
}

function showScanPrompt(root: HTMLElement): void {
  root.innerHTML = '';
  
  const container = document.createElement('div');
  container.className = 'v2-container';

  const heading = document.createElement('h1');
  heading.textContent = 'Complete Stick';
  container.appendChild(heading);

  const description = document.createElement('p');
  description.textContent = 'Scan the debtor\'s acceptance QR code to complete the tally stick.';
  container.appendChild(description);

  const scanBtn = document.createElement('button');
  scanBtn.className = 'btn-primary';
  scanBtn.style.marginTop = '2rem';
  scanBtn.textContent = 'Scan Acceptance QR';
  scanBtn.id = 'btn-scan-acceptance';
  scanBtn.addEventListener('click', async () => {
    try {
      const statusDiv = document.getElementById('scan-status');
      if (statusDiv) statusDiv.textContent = 'Opening camera...';
      await startScanningForAcceptance(root);
    } catch (err) {
      showError(root, `Camera error: ${(err as Error).message}`);
    }
  });
  container.appendChild(scanBtn);

  const statusDiv = document.createElement('div');
  statusDiv.id = 'scan-status';
  statusDiv.style.cssText = 'margin-top: 1rem; color: #a89070; min-height: 1.5rem;';
  container.appendChild(statusDiv);

  // Fallback: paste link
  const fallbackHeading = document.createElement('h3');
  fallbackHeading.textContent = 'Or paste the link instead';
  fallbackHeading.style.marginTop = '2rem';
  container.appendChild(fallbackHeading);

  const pasteInput = document.createElement('textarea');
  pasteInput.id = 'paste-acceptance';
  pasteInput.placeholder = 'Paste acceptance URL or encoded data here';
  pasteInput.style.cssText = 'width: 100%; min-height: 80px; padding: 0.5rem; font-family: monospace; font-size: 0.85rem; margin-top: 0.5rem;';
  container.appendChild(pasteInput);

  const loadBtn = document.createElement('button');
  loadBtn.className = 'btn-secondary';
  loadBtn.textContent = 'Load';
  loadBtn.style.marginTop = '0.5rem';
  loadBtn.id = 'btn-load-pasted';
  loadBtn.addEventListener('click', async () => {
    const input = (document.getElementById('paste-acceptance') as HTMLTextAreaElement).value.trim();
    if (!input) {
      showError(root, 'Please paste an acceptance link or data');
      return;
    }
    
    try {
      let acceptanceEncoded = input;
      if (input.startsWith('http') || input.startsWith('#')) {
        const url = new URL(input.startsWith('#') ? `http://dummy${input}` : input);
        const fragment = url.hash.slice(1);
        if (!fragment.startsWith('a=')) {
          showError(root, 'Invalid acceptance URL: missing "a=" fragment');
          return;
        }
        acceptanceEncoded = fragment.slice(2);
      }
      await loadAcceptanceFromURL(root, acceptanceEncoded);
    } catch (err) {
      showError(root, `Failed to load: ${(err as Error).message}`);
    }
  });
  container.appendChild(loadBtn);

  root.appendChild(container);
}

async function startScanningForAcceptance(root: HTMLElement): Promise<void> {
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
    await handleScannedAcceptance(root, scanResult.data);
  } catch (err) {
    stop();
    showError(root, `Scan failed: ${(err as Error).message}`);
  }
}

async function handleScannedAcceptance(root: HTMLElement, data: string): Promise<void> {
  try {
    // Parse URL or raw data
    let acceptanceEncoded: string;
    if (data.startsWith('http') || data.startsWith('#')) {
      const url = new URL(data.startsWith('#') ? `http://dummy${data}` : data);
      const fragment = url.hash.slice(1);
      if (!fragment.startsWith('a=')) {
        showError(root, 'Invalid acceptance URL: missing "a=" fragment');
        return;
      }
      acceptanceEncoded = fragment.slice(2);
    } else {
      acceptanceEncoded = data;
    }

    await loadAcceptanceFromURL(root, acceptanceEncoded);
  } catch (err) {
    showError(root, `Failed to decode acceptance: ${(err as Error).message}`);
  }
}

async function loadAcceptanceFromURL(root: HTMLElement, acceptanceEncoded: string): Promise<void> {
  try {
    // Decode acceptance (has offerHash, not full offer)
    const acceptance = await decodeAcceptance(acceptanceEncoded);

    // Find pending offer by offerHash
    const pending = await retrieveByOfferHash(acceptance.offerHash);
    if (!pending) {
      showError(root, 'Offer not found or expired. The offer may have been created more than 24 hours ago.');
      return;
    }

    // Check if already accepted
    if (pending.accepted) {
      // Check if stock half is already stored
      const db = await openDB();
      const stockExists = await new Promise<boolean>((resolve) => {
        const tx = db.transaction(STORE_STOCK_HALVES, 'readonly');
        const store = tx.objectStore(STORE_STOCK_HALVES);
        const req = store.get(pending.recordId);
        req.onsuccess = () => resolve(!!req.result);
        req.onerror = () => resolve(false);
      });

      if (stockExists) {
        // Already complete - show friendly message
        showAlreadyComplete(root);
        return;
      }
      
      showError(root, 'This offer has already been accepted.');
      return;
    }

    // Verify acceptance signature
    const isValid = await verifyAcceptanceSignature(
      pending.offer,
      acceptance.debtorPublicKey,
      acceptance.foilHash,
      acceptance.acceptanceSignature
    );
    
    if (!isValid) {
      showError(root, 'Invalid acceptance: signature verification failed');
      return;
    }

    // Build complete record
    const record: TallyRecord = {
      offer: pending.offer,
      debtorPublicKey: acceptance.debtorPublicKey,
      foilHash: acceptance.foilHash,
      acceptanceSignature: acceptance.acceptanceSignature,
    };

    // Build stock half (creditor's half with stockSecret)
    const stockHalf: TallyHalf = {
      record,
      role: 'stock',
      secret: pending.stockSecret,
    };

    // Store for showing QR later
    currentStockHalf = stockHalf;

    // Mark offer as accepted
    await markAccepted(pending.recordId);

    // Store stock half in IndexedDB
    await storeStockHalf(pending.recordId, stockHalf);

    // Show crack animation
    const stillHere = await showCrackAnimation(root, stockHalf);
    if (!stillHere) return;

    // Show completion message
    await showCompletionMessage(root, stockHalf);
  } catch (err) {
    const errorMsg = (err as Error).message;
    showError(root, `Failed to complete stick: ${errorMsg}`);
  }
}

async function storeStockHalf(recordId: string, stockHalf: TallyHalf): Promise<void> {
  const db = await openDB();
  
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_STOCK_HALVES, 'readwrite');
    const store = tx.objectStore(STORE_STOCK_HALVES);
    
    store.put({
      recordId,
      half: {
        record: {
          offer: {
            amount: stockHalf.record.offer.amount,
            currency: stockHalf.record.offer.currency,
            memo: stockHalf.record.offer.memo,
            creditor: stockHalf.record.offer.creditor,
            debtor: stockHalf.record.offer.debtor,
            createdAt: stockHalf.record.offer.createdAt,
            creditorPublicKey: Array.from(stockHalf.record.offer.creditorPublicKey),
            stockHash: Array.from(stockHalf.record.offer.stockHash),
            creditorSignature: Array.from(stockHalf.record.offer.creditorSignature),
          },
          debtorPublicKey: Array.from(stockHalf.record.debtorPublicKey),
          foilHash: Array.from(stockHalf.record.foilHash),
          acceptanceSignature: Array.from(stockHalf.record.acceptanceSignature),
        },
        role: stockHalf.role,
        secret: Array.from(stockHalf.secret),
      },
      createdAt: new Date().toISOString(),
    });
    
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function showCrackAnimation(root: HTMLElement, stockHalf: TallyHalf): Promise<boolean> {
  root.innerHTML = '';
  
  const container = document.createElement('div');
  container.className = 'v2-container';
  container.style.textAlign = 'center';

  const heading = document.createElement('h2');
  heading.textContent = '\uD83E\uDE93 Splitting...';
  heading.style.cssText = 'font-size: 2rem; margin: 2rem 0;';
  container.appendChild(heading);

  // The stick as its two halves, stacked. The crack animation starts them joined.
  const stage = document.createElement('div');
  stage.style.cssText = 'display: flex; flex-direction: column; gap: 16px; max-width: 480px; margin: 0 auto;';
  container.appendChild(stage);

  const makeHalfCanvas = (): HTMLCanvasElement => {
    const c = document.createElement('canvas');
    c.width = 480;
    c.height = 120;
    c.style.cssText = 'width: 100%; height: auto; display: block;';
    return c;
  };
  const stockCanvas = makeHalfCanvas();
  stockCanvas.id = 'crack-canvas';
  const foilCanvas = makeHalfCanvas();
  stage.appendChild(stockCanvas);
  stage.appendChild(foilCanvas);

  root.appendChild(container);

  const seed = await computeV2DrawingSeed(stockHalf.record);
  const geometry = describeStickWithSeed(stockHalf.record.offer.amount, seed);
  renderStick(stockCanvas, geometry, 'stock');
  renderStick(foilCanvas, geometry, 'foil');

  // Crack, then the halves move apart (about 900 ms)
  const fx = animateSplit({ container: stage, stock: stockCanvas, foil: foilCanvas, geometry });

  // Keep the picture on screen a little longer than the animation
  await Promise.all([fx.done, new Promise<void>(resolve => setTimeout(resolve, 1500))]);

  // False when the person left this screen meanwhile
  return root.contains(container);
}

async function showCompletionMessage(root: HTMLElement, stockHalf: TallyHalf): Promise<void> {
  root.innerHTML = '';

  const container = document.createElement('div');
  container.className = 'v2-container';

  const heading = document.createElement('h1');
  heading.textContent = '✓ Stick Complete';
  container.appendChild(heading);

  const message = document.createElement('p');
  message.textContent = 'The tally stick has been split. Your stock half is stored securely on this device.';
  container.appendChild(message);

  // Draw the stock half picture
  const canvas = document.createElement('canvas');
  canvas.id = 'stock-half-canvas';
  canvas.style.cssText = 'max-width: 100%; display: block; margin: 1.5rem auto;';
  container.appendChild(canvas);
  
  await drawHalfPicture(stockHalf, canvas);

  // Button wrapper
  const btnWrapper = document.createElement('div');
  btnWrapper.className = 'btn-wrapper';
  btnWrapper.style.marginTop = '1.5rem';

  // Show My Half button
  const showHalfBtn = document.createElement('button');
  showHalfBtn.className = 'btn-primary';
  showHalfBtn.textContent = 'Show My Half (QR)';
  showHalfBtn.id = 'btn-show-half-qr';
  showHalfBtn.addEventListener('click', async () => {
    await showStockHalfQR();
  });
  btnWrapper.appendChild(showHalfBtn);

  // Go to Match button
  const matchBtn = document.createElement('button');
  matchBtn.className = 'btn-secondary';
  matchBtn.textContent = 'Go to Match';
  matchBtn.addEventListener('click', () => {
    location.hash = '#match';
  });
  btnWrapper.appendChild(matchBtn);

  // Seam mode button
  const seamBtn = document.createElement('button');
  seamBtn.className = 'btn-secondary';
  seamBtn.textContent = 'Seam Mode';
  seamBtn.id = 'btn-seam-mode';
  seamBtn.addEventListener('click', () => {
    enterSeamMode(stockHalf);
  });
  btnWrapper.appendChild(seamBtn);

  // Forge Lab button
  const forgeBtn = document.createElement('button');
  forgeBtn.style.cssText = 'padding: 1rem 2rem; margin: 0 0.5rem; font-size: 1rem; background: #3a2a1a; color: #d97706;';
  forgeBtn.textContent = 'Visit Forge Lab';
  forgeBtn.addEventListener('click', () => {
    location.hash = '#forge';
  });
  btnWrapper.appendChild(forgeBtn);

  container.appendChild(btnWrapper);

  const warning = document.createElement('p');
  warning.textContent = '⚠️ Anyone who scans the QR gets your stock half';
  warning.style.cssText = 'color: #888; font-size: 0.9rem; margin-top: 1rem; text-align: center;';
  container.appendChild(warning);

  root.appendChild(container);
}

function enterSeamMode(half: TallyHalf): void {
  const overlay = document.createElement('div');
  overlay.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: #0a0a0a;
    z-index: 10000;
    display: flex;
    align-items: center;
    justify-content: ${half.role === 'stock' ? 'flex-start' : 'flex-end'};
    padding: 0;
  `;

  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 120;
  canvas.style.cssText = `
    width: 100%;
    max-width: 100vw;
    height: auto;
  `;
  
  drawHalfPicture(half, canvas, { showCaption: false }).then(() => {
    // Canvas drawn
  });

  overlay.appendChild(canvas);

  const exitBtn = document.createElement('button');
  exitBtn.textContent = 'Exit';
  exitBtn.style.cssText = `
    position: fixed;
    top: 1rem;
    right: 1rem;
    padding: 0.5rem 1rem;
    background: rgba(0, 0, 0, 0.8);
    color: #f2e8d0;
    border: 1px solid #5a3a1a;
    border-radius: 4px;
    cursor: pointer;
    z-index: 10001;
  `;
  exitBtn.addEventListener('click', () => {
    document.body.removeChild(overlay);
  });
  overlay.appendChild(exitBtn);

  document.body.appendChild(overlay);
}

async function showStockHalfQR(): Promise<void> {
  if (!currentStockHalf) {
    alert('No stock half available');
    return;
  }

  try {
    const encoded = await encodeHalf(currentStockHalf);
    const url = `${location.origin}${location.pathname}#h=${encoded}`;
    
    await showQRFullscreen(url, {
      title: 'Your Stock Half',
      subtitle: 'Debtor scans this to load your half for matching',
      warning: HALF_LINK_WARNING,
      errorCorrectionLevel: 'L',
    });
  } catch (err) {
    alert(`Error generating QR: ${err instanceof Error ? err.message : 'Unknown error'}`);
  }
}

function showAlreadyComplete(root: HTMLElement): void {
  root.innerHTML = '';

  const container = document.createElement('div');
  container.style.cssText = 'max-width: 600px; margin: 2rem auto; padding: 1rem;';

  const heading = document.createElement('h1');
  heading.textContent = 'Already Complete';
  container.appendChild(heading);

  const message = document.createElement('p');
  message.textContent = 'This stick is already complete. Your stock half has been stored.';
  container.appendChild(message);

  const banner = document.createElement('div');
  banner.className = 'banner ok';
  banner.textContent = 'You can use Match to verify your halves.';
  container.appendChild(banner);

  const matchBtn = document.createElement('button');
  matchBtn.className = 'btn-primary';
  matchBtn.style.marginTop = '2rem';
  matchBtn.style.marginRight = '1rem';
  matchBtn.textContent = 'Go to Match';
  matchBtn.addEventListener('click', () => {
    location.hash = '#match';
  });
  container.appendChild(matchBtn);

  const forgeBtn = document.createElement('button');
  forgeBtn.style.cssText = 'padding: 1rem 2rem; margin-top: 2rem; background: #3a2a1a; color: #d97706;';
  forgeBtn.textContent = 'Visit Forge Lab';
  forgeBtn.addEventListener('click', () => {
    location.hash = '#forge';
  });
  container.appendChild(forgeBtn);

  const homeLink = document.createElement('a');
  homeLink.href = '#';
  homeLink.style.cssText = 'display: block; margin-top: 1rem; color: var(--candle2);';
  homeLink.textContent = '← Back to home';
  container.appendChild(homeLink);

  root.appendChild(container);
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
  backBtn.addEventListener('click', () => {
    showScanPrompt(root);
  });
  container.appendChild(backBtn);

  root.appendChild(container);
}
