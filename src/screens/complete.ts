/**
 * Complete screen - T7: creditor scans acceptance QR, verifies, stores stock half
 */

import { decodeAcceptance, encodeHalf } from '../encoding';
import { verifyAcceptanceSignature } from '../crypto-v2';
import { retrieveByOfferHash, markAccepted } from '../pending-offers';
import { startScanning } from '../scan';
import type { TallyRecord, TallyHalf } from '../record-v2';
import { openDB, STORE_STOCK_HALVES } from '../db';
import { showQRFullscreen } from '../qr-display';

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
  container.style.cssText = 'max-width: 600px; margin: 2rem auto; padding: 1rem;';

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
  scanBtn.addEventListener('click', async () => {
    try {
      await startScanningForAcceptance(root);
    } catch (err) {
      showError(root, `Camera error: ${(err as Error).message}`);
    }
  });
  container.appendChild(scanBtn);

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
    await showCrackAnimation(root);

    // Show completion message
    showCompletionMessage(root);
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

async function showCrackAnimation(root: HTMLElement): Promise<void> {
  // Clear root and show crack animation (reuse v1 effect)
  root.innerHTML = '';
  
  const container = document.createElement('div');
  container.style.cssText = 'max-width: 600px; margin: 2rem auto; padding: 1rem; text-align: center;';

  const heading = document.createElement('h2');
  heading.textContent = '🪓 Splitting...';
  heading.style.cssText = 'font-size: 2rem; margin: 2rem 0;';
  container.appendChild(heading);

  // Create canvas for crack animation
  const canvas = document.createElement('canvas');
  canvas.width = 400;
  canvas.height = 200;
  canvas.style.cssText = 'max-width: 100%; display: block; margin: 0 auto;';
  container.appendChild(canvas);

  root.appendChild(container);

  // Simple crack animation (blade sweep)
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#8b4513'; // wood color
    ctx.fillRect(0, 80, 400, 40);
    
    // Animate blade sweep
    let x = 0;
    const animate = () => {
      if (x >= 400) return;
      
      ctx.fillStyle = '#333'; // blade
      ctx.fillRect(x, 70, 4, 60);
      x += 20;
      
      if (x < 400) {
        requestAnimationFrame(animate);
      }
    };
    animate();
  }

  // Play crack sound (if available)
  try {
    const audio = new Audio('data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvmwhBjaR1vTOfC0FKHzJ8N2RQQoVXrTp66hVFApGn+DyvmwhBjaR1vTOfC0FKHzJ8N2RQQoVXrTp66hVFApGn+DyvmwhBjaR');
    audio.volume = 0.3;
    await audio.play().catch(() => {}); // Ignore if audio fails
  } catch {}

  // Wait for animation to complete
  await new Promise(resolve => setTimeout(resolve, 1000));
}

function showCompletionMessage(root: HTMLElement): void {
  root.innerHTML = '';

  const container = document.createElement('div');
  container.style.cssText = 'max-width: 600px; margin: 2rem auto; padding: 1rem;';

  const heading = document.createElement('h1');
  heading.textContent = '✓ Stick Complete';
  container.appendChild(heading);

  const message = document.createElement('p');
  message.textContent = 'The tally stick has been split. Your stock half is stored securely.';
  container.appendChild(message);

  // Show My Half button
  const showHalfBtn = document.createElement('button');
  showHalfBtn.textContent = 'Show My Half (QR)';
  showHalfBtn.style.cssText = 'padding: 1rem 2rem; margin: 1rem 0.5rem 1rem 0; font-size: 1rem; background: #2d4a2d; color: #4ade80;';
  showHalfBtn.addEventListener('click', async () => {
    await showStockHalfQR();
  });
  container.appendChild(showHalfBtn);

  const warning = document.createElement('p');
  warning.textContent = '⚠️ Anyone who scans this gets your stock half';
  warning.style.cssText = 'color: #888; font-size: 0.9rem; margin-top: 0.5rem;';
  container.appendChild(warning);

  // Go to Match button (existing code continues...)
  const banner = document.createElement('div');
  banner.className = 'banner ok';
  banner.textContent = 'Both parties now have their halves. Use Match to verify later.';
  container.appendChild(banner);

  const actionsDiv = document.createElement('div');
  actionsDiv.style.marginTop = '2rem';

  const matchBtn = document.createElement('button');
  matchBtn.className = 'btn-primary';
  matchBtn.style.marginRight = '1rem';
  matchBtn.textContent = 'Go to Match';
  matchBtn.addEventListener('click', () => {
    location.hash = '#match';
  });
  actionsDiv.appendChild(matchBtn);

  const forgeBtn = document.createElement('button');
  forgeBtn.style.cssText = 'padding: 1rem 2rem; margin: 0 0.5rem; font-size: 1rem; background: #3a2a1a; color: #d97706;';
  forgeBtn.textContent = 'Visit Forge Lab';
  forgeBtn.addEventListener('click', () => {
    location.hash = '#forge';
  });
  actionsDiv.appendChild(forgeBtn);

  const homeLink = document.createElement('a');
  homeLink.href = '#';
  homeLink.style.cssText = 'color: var(--candle2); text-decoration: none; padding: 1rem;';
  homeLink.textContent = '← Back to home';
  actionsDiv.appendChild(homeLink);

  container.appendChild(actionsDiv);

  root.appendChild(container);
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
