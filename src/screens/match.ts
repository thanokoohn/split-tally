/**
 * Match screen - T9B: Load halves, verify, animate, seam mode
 */

import { matchHalves } from '../match-v2';
import { openDB, STORE_STOCK_HALVES, STORE_DEBTOR_HALVES } from '../db';
import type { TallyHalf } from '../record-v2';
import { encodeHalf, decodeHalf } from '../encoding';
import { computeV2DrawingSeed } from '../draw-adapter';
import { describeStickWithSeed, renderStick, type StickGeometry } from '../draw';
import { showQRFullscreen } from '../qr-display';
import { HALF_LINK_WARNING } from '../share-link';
import { startScanning, scanFromImage } from '../scan';
import { drawHalfPicture } from '../draw-half';
import { appendSettleSection, addSettledStampIfSettled } from './settle';
import { animateJoin, animateStamp } from '../stick-fx';
import { takeMatchSelection, type MatchSelection } from '../match-selection';
import { findLocalHalf } from '../settlement-store';

let stockHalf: TallyHalf | null = null;
let foilHalf: TallyHalf | null = null;
let isInSeamMode = false;
let myHalf: TallyHalf | null = null; // The half stored on THIS device
let stockFingerprint: string | null = null;
let foilFingerprint: string | null = null;
let qrOverlayOpen = false;
// True while the loaded halves came from a card on the My sticks screen
let showingChosenStick = false;

// Close any QR overlay when route changes
if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => {
    const overlay = document.querySelector('[data-qr-overlay]');
    if (overlay && overlay.parentNode) {
      overlay.parentNode.removeChild(overlay);
      qrOverlayOpen = false;
    }
  });
}

export async function renderMatchScreen(root: HTMLElement): Promise<void> {
  // A card on My sticks picks one exact stick. Opening Match from the nav starts fresh again,
  // so it loads the newest stick as before. A half link (#h=) keeps what is already loaded.
  const chosen = takeMatchSelection();
  if (chosen || (showingChosenStick && !location.hash.startsWith('#h='))) {
    stockHalf = null;
    foilHalf = null;
    myHalf = null;
    stockFingerprint = null;
    foilFingerprint = null;
    showingChosenStick = false;
  }

  root.innerHTML = `
    <div class="v2-container">
      <h1>Match</h1>
      <p>Disagree later about what was owed? Bring both halves together. Only the original pair fits.</p>
      
      <div id="init-status" style="margin: 1rem 0; padding: 0.5rem; background: #1a1a1a; border-radius: 4px; min-height: 1.5rem; color: #a89070;">
        Loading...
      </div>
      
      <div id="halves-visual" style="margin: 2rem 0;">
        <div id="stock-canvas-container" style="margin-bottom: 1rem;">
          <canvas id="stock-canvas" width="480" height="120" style="width: 100%; height: auto; border: 2px dashed #5a3a1a; border-radius: 4px; display: none;"></canvas>
          <div id="stock-placeholder" style="width: 100%; height: 120px; border: 2px dashed #5a3a1a; border-radius: 4px; display: flex; align-items: center; justify-content: center; color: #888; font-size: 0.875rem;">
            Scan the other phone's half (stock)
          </div>
        </div>
        <div id="foil-canvas-container">
          <canvas id="foil-canvas" width="480" height="120" style="width: 100%; height: auto; border: 2px dashed #5a3a1a; border-radius: 4px; display: none;"></canvas>
          <div id="foil-placeholder" style="width: 100%; height: 120px; border: 2px dashed #5a3a1a; border-radius: 4px; display: flex; align-items: center; justify-content: center; color: #888; font-size: 0.875rem;">
            Scan the other phone's half (foil)
          </div>
        </div>
      </div>
      
      <div id="my-half-section" style="margin: 2rem 0; display: none;">
        <button id="btn-show-my-half" class="btn-primary">
          Show My Half (QR)
        </button>
        <button id="btn-seam-mode" class="btn-secondary" style="margin-left: 0.5rem;">
          Seam mode
        </button>
        <p style="color: #888; font-size: 0.9rem; margin-top: 0.5rem;">
          ⚠️ Anyone who scans this gets this half
        </p>
      </div>
      
      <div id="load-section" style="margin: 2rem 0;">
        <h2>Load Halves</h2>
        <div class="btn-wrapper">
          <button id="btn-load-stock" class="btn-secondary">Load Stock Half</button>
          <button id="btn-load-foil" class="btn-secondary">Load Foil Half</button>
        </div>
        
        <div id="loaded-info" style="margin: 1rem 0; padding: 1rem; background: #1a1a1a; border-radius: 4px;">
          <div id="stock-status">Stock: Not loaded</div>
          <div id="foil-status">Foil: Not loaded</div>
        </div>
      </div>
      
      <div id="verify-section" style="margin: 2rem 0;">
        <button id="btn-verify" disabled class="btn-primary">Verify</button>
        <p id="verify-reason" style="color: #888; font-size: 0.9rem; margin-top: 0.5rem;">Load both halves first</p>
      </div>
      
      <div id="result-area"></div>
      
      <div id="status-line" style="margin-top: 2rem; padding: 0.5rem; text-align: center; color: #a89070; font-size: 0.85rem; border-top: 1px solid #5a3a1a;">
        Ready
      </div>
    </div>
  `;

  // Register ALL click handlers SYNCHRONOUSLY before any await
  document.getElementById('btn-show-my-half')!.addEventListener('click', showMyHalfQR);
  document.getElementById('btn-seam-mode')!.addEventListener('click', () => {
    if (myHalf) {
      enterSingleHalfSeamMode(myHalf);
    }
  });
  document.getElementById('btn-load-stock')!.addEventListener('click', () => {
    showLoadMenu('stock');
  });
  document.getElementById('btn-load-foil')!.addEventListener('click', () => {
    showLoadMenu('foil');
  });
  document.getElementById('btn-verify')!.addEventListener('click', handleVerify);

  // Now do async init with timeout and error handling
  const initStatus = document.getElementById('init-status');
  const statusLine = document.getElementById('status-line');
  
  try {
    // Check if we arrived via #h= link
    const hash = location.hash;
    if (hash.startsWith('#h=')) {
      const encoded = hash.slice(3);
      await Promise.race([
        loadHalfFromLink(encoded),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Link loading timeout')), 5000))
      ]);
    }

    // Try to auto-load MY half from IndexedDB with timeout
    await Promise.race([
      chosen ? loadChosenStick(chosen) : autoLoadMyHalf(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Storage is blocked or slow. Close other tabs of this site and reload.')), 5000))
    ]);

    if (initStatus) initStatus.textContent = 'Ready';
    if (statusLine) statusLine.textContent = 'Ready';
  } catch (err) {
    const errorMsg = `Could not open storage: ${(err as Error).message}`;
    if (initStatus) {
      initStatus.textContent = errorMsg;
      initStatus.style.color = '#f08070';
    }
    if (statusLine) {
      statusLine.textContent = errorMsg;
      statusLine.style.color = '#f08070';
    }
  }

  updateUI();
  if (location.hash.startsWith('#h=')) {
    await showLoadResult();
  }
}

// After a half arrives from a link, scan or photo, make the outcome impossible to miss
async function showLoadResult(): Promise<void> {
  updateUI();
  const resultArea = document.getElementById('result-area');
  if (!resultArea) return;
  if (stockHalf && foilHalf) {
    await handleVerify();
  } else if (stockHalf || foilHalf) {
    resultArea.querySelectorAll('[data-one-half]').forEach(n => n.remove());
    const note = document.createElement('p');
    note.setAttribute('data-load-note', '');
    note.setAttribute('data-one-half', '');
    note.textContent = 'One half received. This browser has no matching half yet: load the other one, or open this link in the browser you used to make or accept the stick.';
    note.style.cssText = 'padding: 1rem; background: #3a2a1a; border-radius: 4px;';
    resultArea.appendChild(note);
  }
  resultArea.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
}

// IndexedDB returns records in key (random UUID) order, so pick by creation time.
function newestStored<T extends { createdAt?: string }>(items: T[]): T {
  return items.reduce((a, b) => (String(b.createdAt ?? '') > String(a.createdAt ?? '') ? b : a));
}

async function autoLoadMyHalf(): Promise<void> {
  try {
    const db = await openDB();

    // Try to load stock half (I am the creditor) - only if stock slot is empty
    if (!stockHalf) {
      const stockTx = db.transaction(STORE_STOCK_HALVES, 'readonly');
      const stockStore = stockTx.objectStore(STORE_STOCK_HALVES);
      const stockRequest = stockStore.getAll();
      
      await new Promise<void>((resolve, reject) => {
        stockRequest.onsuccess = () => {
          const halves = stockRequest.result;
          if (halves && halves.length > 0) {
            // Take the most recent
            const data = newestStored(halves);
            myHalf = data.half;
            stockHalf = data.half;
            
            // Show "Show My Half" button
            const myHalfSection = document.getElementById('my-half-section');
            if (myHalfSection) {
              myHalfSection.style.display = 'block';
            }
          }
          resolve();
        };
        stockRequest.onerror = () => reject(stockRequest.error);
      });
    }

    // If no stock, try to load foil half (I am the debtor) - only if foil slot is empty
    if (!myHalf && !foilHalf) {
      const foilTx = db.transaction(STORE_DEBTOR_HALVES, 'readonly');
      const foilStore = foilTx.objectStore(STORE_DEBTOR_HALVES);
      const foilRequest = foilStore.getAll();
      
      // Wait for IndexedDB request (plain promise, no async executor)
      await new Promise<void>((resolve, reject) => {
        foilRequest.onsuccess = () => resolve();
        foilRequest.onerror = () => reject(foilRequest.error);
      });

      // Now do async work outside the Promise executor
      const halves = foilRequest.result;
      if (halves && halves.length > 0) {
        // Build TallyHalf from stored data
        const data = newestStored(halves);
        const { sha256: sha256Fn } = await import('../crypto-v2');
        myHalf = {
          record: {
            offer: data.offer,
            debtorPublicKey: new Uint8Array(data.debtorPublicKey),
            foilHash: new Uint8Array(data.foilHash || await sha256Fn(new Uint8Array(data.foilSecret))),
            acceptanceSignature: new Uint8Array(data.acceptanceSignature),
          },
          role: 'foil',
          secret: new Uint8Array(data.foilSecret),
        };
        foilHalf = myHalf;
        
        // Show "Show My Half" button
        const myHalfSection = document.getElementById('my-half-section');
        if (myHalfSection) {
          myHalfSection.style.display = 'block';
        }
      }
    }

    // Compute fingerprints for loaded halves
    if (stockHalf) {
      stockFingerprint = await computeFingerprint(stockHalf);
    }
    if (foilHalf) {
      foilFingerprint = await computeFingerprint(foilHalf);
    }
  } catch (err) {
    console.error('Failed to auto-load my half:', err);
    // Re-throw so outer catch can display it
    throw err;
  }
}

// Load exactly the stick picked on the My sticks screen: this phone's half for that role,
// plus the half for the other role when this phone holds it for the same record.
async function loadChosenStick(chosen: MatchSelection): Promise<void> {
  const mine = await findLocalHalf(chosen.role, chosen.recordHash);
  if (!mine) throw new Error('That stick is no longer stored on this phone.');
  const other = await findLocalHalf(chosen.role === 'creditor' ? 'debtor' : 'creditor', chosen.recordHash);

  myHalf = mine;
  for (const half of [mine, other]) {
    if (!half) continue;
    if (half.role === 'stock') stockHalf = half;
    else foilHalf = half;
  }
  showingChosenStick = true;

  const myHalfSection = document.getElementById('my-half-section');
  if (myHalfSection) myHalfSection.style.display = 'block';

  if (stockHalf) stockFingerprint = await computeFingerprint(stockHalf);
  if (foilHalf) foilFingerprint = await computeFingerprint(foilHalf);
}

async function computeFingerprint(half: TallyHalf): Promise<string> {
  const seed = await computeV2DrawingSeed(half.record);
  // Convert first 4 bytes to hex
  const hex = Array.from(seed.slice(0, 4))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
  return hex;
}

async function showMyHalfQR(): Promise<void> {
  if (!myHalf || qrOverlayOpen) return;

  try {
    qrOverlayOpen = true;
    const encoded = await encodeHalf(myHalf);
    const url = `${location.origin}${location.pathname}#h=${encoded}`;
    
    await showQRFullscreen(url, {
      title: `My ${myHalf.role === 'stock' ? 'Stock' : 'Foil'} Half`,
      subtitle: 'Other person scans this to load your half',
      warning: HALF_LINK_WARNING,
      errorCorrectionLevel: 'L',
    });
    qrOverlayOpen = false;
  } catch (err) {
    qrOverlayOpen = false;
    alert(`Error generating QR: ${err instanceof Error ? err.message : 'Unknown error'}`);
  }
}

function clearLoadNotes(): void {
  document.querySelectorAll('[data-load-note]').forEach(n => n.remove());
}

async function loadHalfFromLink(encoded: string, wanted?: 'stock' | 'foil'): Promise<void> {
  clearLoadNotes();
  try {
    const half = await decodeHalf(encoded);
    const fingerprint = await computeFingerprint(half);
    
    // Assign to the appropriate slot
    if (half.role === 'stock') {
      stockHalf = half;
      stockFingerprint = fingerprint;
    } else {
      foilHalf = half;
      foilFingerprint = fingerprint;
    }
    
    // Show success message
    const resultArea = document.getElementById('result-area');
    if (resultArea) {
      const msg = document.createElement('div');
      msg.setAttribute('data-load-note', '');
      msg.style.padding = '1rem';
      msg.style.marginBottom = '1rem';
      msg.style.background = '#1a4d1a';
      msg.style.color = '#4ade80';
      msg.style.borderRadius = '4px';
      const label = half.role === 'stock' ? 'Stock' : 'Foil';
      msg.textContent = `✓ ${label} half loaded (fingerprint: ${fingerprint})`;
      if (wanted && wanted !== half.role) {
        msg.textContent += `. That QR was the ${label} half; the ${wanted === 'stock' ? 'Stock' : 'Foil'} half is on the other person's phone.`;
        msg.style.background = '#3a2a1a';
        msg.style.color = '#f5c842';
      }
      resultArea.appendChild(msg);
    }
  } catch (err) {
    const resultArea = document.getElementById('result-area');
    if (resultArea) {
      const errorDiv = document.createElement('div');
      errorDiv.setAttribute('data-load-note', '');
      errorDiv.style.padding = '1rem';
      errorDiv.style.background = '#4d1a1a';
      errorDiv.style.color = '#f87171';
      errorDiv.style.borderRadius = '4px';
      
      // Safe text rendering
      const errorText = document.createTextNode(
        `Error loading half: ${err instanceof Error ? err.message : 'Invalid or tampered link'}`
      );
      errorDiv.appendChild(errorText);
      resultArea.appendChild(errorDiv);
    }
  }
}

function showLoadMenu(role: 'stock' | 'foil'): void {
  // Create modal overlay
  const overlay = document.createElement('div');
  overlay.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(0, 0, 0, 0.9);
    z-index: 9999;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 1rem;
  `;
  
  const modal = document.createElement('div');
  modal.style.cssText = `
    background: #1a1a1a;
    border-radius: 8px;
    padding: 2rem;
    max-width: 400px;
    width: 100%;
  `;
  
  const title = document.createElement('h2');
  title.textContent = `Load ${role === 'stock' ? 'Stock' : 'Foil'} Half`;
  title.style.marginTop = '0';
  modal.appendChild(title);
  
  // Easiest path: the phone's own camera app. A web page cannot open it in live QR mode,
  // so say it plainly; the half link then opens this screen and verifies by itself.
  const hint = document.createElement('p');
  hint.textContent =
    "Scan below, or open your phone's normal camera, point it at the other phone's half QR, and tap the link. " +
    'It checks the match by itself. Open the link in the same browser you used here.';
  hint.style.cssText = 'padding: 0.75rem; margin: 0.5rem 0 1rem; background: #3a2a1a; border-radius: 4px; line-height: 1.5;';
  modal.appendChild(hint);
  
  const buttonCss = 'display: block; box-sizing: border-box; width: 100%; padding: 1rem; margin: 0.5rem 0; font-size: 1rem; text-align: center; cursor: pointer;';
  
  // Scan inside the page
  const scanBtn = document.createElement('button');
  scanBtn.textContent = 'Scan with the camera';
  scanBtn.className = 'btn-primary';
  scanBtn.style.cssText = buttonCss;
  scanBtn.addEventListener('click', () => {
    document.body.removeChild(overlay);
    startScanForHalf(role);
  });
  modal.appendChild(scanBtn);
  
  // Load from device button
  const loadBtn = document.createElement('button');
  loadBtn.textContent = 'Load from This Device';
  loadBtn.className = 'btn-secondary';
  loadBtn.style.cssText = `
    width: 100%;
    margin: 0.5rem 0;
  `;
  loadBtn.addEventListener('click', async () => {
    document.body.removeChild(overlay);
    await loadFromDevice(role);
  });
  modal.appendChild(loadBtn);
  
  // Cancel button
  const cancelBtn = document.createElement('button');
  cancelBtn.textContent = 'Cancel';
  cancelBtn.className = 'btn-secondary';
  cancelBtn.style.cssText = `
    width: 100%;
    margin: 0.5rem 0;
  `;
  cancelBtn.addEventListener('click', () => {
    document.body.removeChild(overlay);
  });
  modal.appendChild(cancelBtn);
  
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
}

async function startScanForHalf(role: 'stock' | 'foil'): Promise<void> {
  // The camera preview must be on screen: without it the user cannot aim.
  const overlay = document.createElement('div');
  overlay.setAttribute('data-qr-overlay', 'scan');
  overlay.style.cssText =
    'position: fixed; inset: 0; background: #0d0a07; z-index: 10000; display: flex; ' +
    'flex-direction: column; align-items: center; justify-content: center; padding: 1rem; text-align: center;';

  const title = document.createElement('p');
  title.textContent = "Point the camera at the other phone's half QR. Your phone's own camera app also works: scan, then tap the link.";
  overlay.appendChild(title);

  const video = document.createElement('video');
  video.muted = true;
  video.setAttribute('playsinline', 'true');
  video.style.cssText = 'width: 100%; max-width: 420px; max-height: 60vh; margin: 1rem 0; background: #000;';
  overlay.appendChild(video);

  const status = document.createElement('p');
  status.textContent = 'Opening camera...';
  overlay.appendChild(status);

  const cancel = document.createElement('button');
  cancel.className = 'btn-secondary';
  cancel.textContent = 'Cancel';
  overlay.appendChild(cancel);

  let closed = false;
  let stopCamera: (() => void) | null = null;
  const close = () => {
    closed = true;
    stopCamera?.();
    overlay.remove();
    window.removeEventListener('hashchange', close);
  };
  // Fallback for phones without automatic still capture
  const photoLabel = document.createElement('label');
  photoLabel.className = 'btn-secondary';
  photoLabel.style.cssText = 'display: inline-block; margin-bottom: 0.75rem; cursor: pointer;';
  photoLabel.textContent = 'Camera trouble? Take a photo instead';
  const photoInput = document.createElement('input');
  photoInput.type = 'file';
  photoInput.accept = 'image/*';
  photoInput.setAttribute('capture', 'environment');
  photoInput.style.display = 'none';
  photoLabel.appendChild(photoInput);
  overlay.insertBefore(photoLabel, cancel);
  photoInput.addEventListener('change', async () => {
    const file = photoInput.files?.[0];
    if (!file) return;
    status.textContent = 'Reading photo...';
    try {
      const { data } = await scanFromImage(file);
      const at = data.indexOf('#h=');
      if (at < 0) {
        status.textContent = 'That photo is not a half QR. Try again.';
        return;
      }
      close();
      await loadHalfFromLink(data.slice(at + 3), role);
      await showLoadResult();
    } catch (err) {
      status.textContent = `Could not read the photo: ${err instanceof Error ? err.message : 'Unknown error'}`;
    }
    photoInput.value = '';
  });

  cancel.addEventListener('click', close);
  window.addEventListener('hashchange', close);
  document.body.appendChild(overlay);

  try {
    const { result, stop } = await startScanning(video);
    stopCamera = stop;
    if (closed) {
      stop();
      return;
    }
    status.textContent = 'Scanning... hold about 20-30 cm away and keep still for a few seconds';

    const { data } = await result;
    if (closed) return;
    const at = data.indexOf('#h=');
    if (at < 0) {
      stop();
      status.textContent = 'That is not a half QR. Ask the other phone to tap "Show My Half (QR)", then try again.';
      return;
    }
    close();
    await loadHalfFromLink(data.slice(at + 3), role);
    await showLoadResult();
  } catch (err) {
    if (closed) return;
    stopCamera?.();
    status.textContent = `Camera error: ${err instanceof Error ? err.message : 'Unknown error'}`;
  }
}

async function loadFromDevice(role: 'stock' | 'foil'): Promise<void> {
  try {
    const db = await openDB();
    
    if (role === 'stock') {
      const tx = db.transaction(STORE_STOCK_HALVES, 'readonly');
      const store = tx.objectStore(STORE_STOCK_HALVES);
      const request = store.getAll();
      
      await new Promise<void>((resolve, reject) => {
        request.onsuccess = async () => {
          const halves = request.result;
          if (halves && halves.length > 0) {
            // Show selection if multiple, otherwise just load the one
            if (halves.length === 1) {
              stockHalf = halves[0].half;
              if (stockHalf) {
                stockFingerprint = await computeFingerprint(stockHalf);
              }
              updateUI();
              resolve();
            } else {
              // For now, take the most recent
              stockHalf = newestStored(halves).half;
              if (stockHalf) {
                stockFingerprint = await computeFingerprint(stockHalf);
              }
              updateUI();
              resolve();
            }
          } else {
            alert('No stock half stored on this device');
            resolve();
          }
        };
        request.onerror = () => reject(request.error);
      });
    } else {
      const tx = db.transaction(STORE_DEBTOR_HALVES, 'readonly');
      const store = tx.objectStore(STORE_DEBTOR_HALVES);
      const request = store.getAll();
      
      // Wait for IndexedDB request (plain promise, no async executor)
      await new Promise<void>((resolve, reject) => {
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
      });

      // Now do async work outside the Promise executor
      const halves = request.result;
      if (halves && halves.length > 0) {
        // Build TallyHalf from stored data
        const data = newestStored(halves);
        const { sha256: sha256Fn } = await import('../crypto-v2');
        foilHalf = {
          record: {
            offer: data.offer,
            debtorPublicKey: new Uint8Array(data.debtorPublicKey),
            foilHash: new Uint8Array(data.foilHash || await sha256Fn(new Uint8Array(data.foilSecret))),
            acceptanceSignature: new Uint8Array(data.acceptanceSignature),
          },
          role: 'foil',
          secret: new Uint8Array(data.foilSecret),
        };
        foilFingerprint = await computeFingerprint(foilHalf);
        updateUI();
      } else {
        alert('No foil half stored on this device');
      }
    }
  } catch (err) {
    alert(`Error loading from device: ${err instanceof Error ? err.message : 'Unknown error'}`);
  }
}

function updateUI(): void {
  const stockStatus = document.getElementById('stock-status');
  const foilStatus = document.getElementById('foil-status');
  const verifyBtn = document.getElementById('btn-verify') as HTMLButtonElement;
  const stockCanvas = document.getElementById('stock-canvas') as HTMLCanvasElement;
  const stockPlaceholder = document.getElementById('stock-placeholder');
  const foilCanvas = document.getElementById('foil-canvas') as HTMLCanvasElement;
  const foilPlaceholder = document.getElementById('foil-placeholder');

  // Update stock canvas/placeholder
  if (stockHalf) {
    if (stockCanvas && stockPlaceholder) {
      drawHalfPicture(stockHalf, stockCanvas);
      stockCanvas.style.display = 'block';
      stockPlaceholder.style.display = 'none';
    }
    if (stockStatus) {
      const amount = stockHalf.record.offer.amount;
      const memo = stockHalf.record.offer.memo;
      const fp = stockFingerprint || '?';
      stockStatus.textContent = `Stock: Loaded (${amount} ${stockHalf.record.offer.currency} - ${memo}) [${fp}]`;
    }
  } else {
    if (stockCanvas && stockPlaceholder) {
      stockCanvas.style.display = 'none';
      stockPlaceholder.style.display = 'flex';
    }
    if (stockStatus) {
      stockStatus.textContent = 'Stock: Not loaded';
    }
  }

  // Update foil canvas/placeholder
  if (foilHalf) {
    if (foilCanvas && foilPlaceholder) {
      drawHalfPicture(foilHalf, foilCanvas);
      foilCanvas.style.display = 'block';
      foilPlaceholder.style.display = 'none';
    }
    if (foilStatus) {
      const amount = foilHalf.record.offer.amount;
      const memo = foilHalf.record.offer.memo;
      const fp = foilFingerprint || '?';
      foilStatus.textContent = `Foil: Loaded (${amount} ${foilHalf.record.offer.currency} - ${memo}) [${fp}]`;
    }
  } else {
    if (foilCanvas && foilPlaceholder) {
      foilCanvas.style.display = 'none';
      foilPlaceholder.style.display = 'flex';
    }
    if (foilStatus) {
      foilStatus.textContent = 'Foil: Not loaded';
    }
  }

  if (verifyBtn) {
    verifyBtn.disabled = !(stockHalf && foilHalf);
    const reason = document.getElementById('verify-reason');
    if (reason) reason.textContent = verifyBtn.disabled ? 'Load both halves first' : '';
  }
}

async function handleVerify(): Promise<void> {
  if (!stockHalf || !foilHalf) return;

  const resultArea = document.getElementById('result-area')!;
  resultArea.innerHTML = '<p>Verifying...</p>';

  try {
    const result = await matchHalves(stockHalf, foilHalf);

    // Clear result area
    resultArea.innerHTML = '';

    // Show result banner
    const banner = document.createElement('div');
    banner.style.padding = '1rem';
    banner.style.marginBottom = '1rem';
    banner.style.borderRadius = '4px';
    banner.style.fontSize = '1.1rem';
    banner.style.fontWeight = 'bold';

    if (result.success) {
      banner.style.background = '#1a4d1a';
      banner.style.color = '#4ade80';
      banner.textContent = '✓ Verified';
      resultArea.appendChild(banner);
      resultArea.appendChild(describeAgreement(stockHalf));

      // Render canvases and animate
      await renderVerifiedMatch();

      // Creditor-only "Settle the debt" (or a clear message when this phone cannot sign)
      await appendSettleSection(resultArea, stockHalf.record);
    } else {
      banner.style.background = '#4d1a1a';
      banner.style.color = '#f87171';
      
      // Use plain text for step number and reason (XSS safety)
      const stepText = document.createTextNode(`✗ Not a match, step ${result.step}: `);
      const reasonText = document.createTextNode(result.reason);
      banner.appendChild(stepText);
      banner.appendChild(reasonText);
      
      resultArea.appendChild(banner);

      // Render misaligned halves
      await renderMismatchedHalves();
    }
  } catch (err) {
    resultArea.innerHTML = '';
    const errorDiv = document.createElement('div');
    errorDiv.style.padding = '1rem';
    errorDiv.style.background = '#4d1a1a';
    errorDiv.style.color = '#f87171';
    errorDiv.style.borderRadius = '4px';
    errorDiv.textContent = `Error: ${err instanceof Error ? err.message : 'Unknown error'}`;
    resultArea.appendChild(errorDiv);
  }
}

// Plain-language meaning of a successful match
function describeAgreement(half: TallyHalf): HTMLElement {
  const o = half.record.offer;
  const date = new Date(o.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const box = document.createElement('div');
  box.setAttribute('data-agreement', '');
  box.style.cssText = 'padding: 1rem; background: #1a1a1a; border: 1px solid #5a3a1a; border-radius: 4px; line-height: 1.6;';
  const main = document.createElement('p');
  main.style.cssText = 'font-size: 1.15rem; color: #fce98a; margin: 0 0 0.5rem;';
  main.textContent = `${o.debtor} owes ${o.creditor} ${o.amount} ${o.currency} for "${o.memo}", agreed on ${date}.`;
  const proof = document.createElement('p');
  proof.style.margin = '0 0 0.5rem';
  proof.textContent = 'Both signatures are valid and the two halves fit: the amount, memo and date are what both sides signed.';
  const limit = document.createElement('p');
  limit.style.cssText = 'margin: 0; color: #888; font-size: 0.85rem;';
  limit.textContent = 'It does not prove payment, and nicknames are not verified identities.';
  box.append(main, proof, limit);
  return box;
}

function createNotchLegend(geometry: StickGeometry, amount: number, currency: string): HTMLElement {
  const div = document.createElement('div');
  
  // Count notches by denomination
  const counts: Record<number, number> = { 1000: 0, 100: 0, 20: 0, 1: 0 };
  for (const notch of geometry.notches) {
    counts[notch.denomination]++;
  }
  
  // Build legend text showing only present denominations
  const parts: string[] = [];
  if (counts[1000] > 0) parts.push(`${counts[1000]} × 1000`);
  if (counts[100] > 0) parts.push(`${counts[100]} × 100`);
  if (counts[20] > 0) parts.push(`${counts[20]} × 20`);
  if (counts[1] > 0) parts.push(`${counts[1]} × 1`);
  
  const legendText = parts.join('  +  ') + `  =  ${amount} ${currency}`;
  div.textContent = legendText;
  
  return div;
}

async function renderVerifiedMatch(): Promise<void> {
  if (!stockHalf || !foilHalf) return;

  const resultArea = document.getElementById('result-area')!;

  // Generate geometry for both halves using v2 adapter
  const seed = await computeV2DrawingSeed(stockHalf.record);
  const geometry = describeStickWithSeed(stockHalf.record.offer.amount, seed);

  // Create canvas container for snap animation
  const canvasContainer = document.createElement('div');
  canvasContainer.style.position = 'relative';
  canvasContainer.style.margin = '1.5rem auto 0';
  canvasContainer.style.maxWidth = '480px';
  canvasContainer.style.width = '100%';

  // Stock canvas (top)
  const stockCanvas = document.createElement('canvas');
  stockCanvas.width = 480;
  stockCanvas.height = 120;
  stockCanvas.style.display = 'block';
  stockCanvas.style.width = '100%';
  stockCanvas.style.height = 'auto';
  stockCanvas.style.position = 'absolute';
  stockCanvas.style.top = '0';
  stockCanvas.style.left = '0';
  stockCanvas.style.transform = 'translateY(0)';
  renderStick(stockCanvas, geometry, 'stock');

  // Foil canvas (bottom)
  const foilCanvas = document.createElement('canvas');
  foilCanvas.width = 480;
  foilCanvas.height = 120;
  foilCanvas.style.display = 'block';
  foilCanvas.style.width = '100%';
  foilCanvas.style.height = 'auto';
  foilCanvas.style.position = 'absolute';
  foilCanvas.style.top = '0';
  foilCanvas.style.left = '0';
  foilCanvas.style.transform = 'translateY(0)';
  renderStick(foilCanvas, geometry, 'foil');

  // Wrapper to hold both canvases
  const wrapper = document.createElement('div');
  wrapper.style.position = 'relative';
  wrapper.style.width = '100%';
  wrapper.style.height = '120px'; // Final height

  wrapper.appendChild(stockCanvas);
  wrapper.appendChild(foilCanvas);
  // SETTLED stamp over the joined stick, only when both settlement signatures verify
  const stamp = await addSettledStampIfSettled(wrapper, stockHalf.record);
  if (stamp) stamp.style.opacity = '0'; // shown by the slam after the halves join
  canvasContainer.appendChild(wrapper);
  resultArea.appendChild(canvasContainer);

  // The halves slide together and flash (sound included)
  const join = animateJoin({ container: wrapper, stock: stockCanvas, foil: foilCanvas, geometry }, { outcome: 'verified' });
  if (stamp) {
    void join.done.then(() => {
      stamp.style.opacity = '';
      if (!join.cancelled) animateStamp(stamp);
    });
  }

  // Add notch legend explaining the amount
  const legend = createNotchLegend(geometry, stockHalf.record.offer.amount, stockHalf.record.offer.currency);
  legend.style.marginTop = '0.5rem';
  legend.style.textAlign = 'center';
  legend.style.fontSize = '0.9rem';
  legend.style.color = '#a89070';
  resultArea.appendChild(legend);

  // Add Seam Mode button after animation
  setTimeout(() => {
    const seamBtn = document.createElement('button');
    seamBtn.textContent = 'Enter Seam Mode';
    seamBtn.className = 'btn-secondary';
    seamBtn.style.cssText = 'width: 100%; margin-top: 1rem;';
    seamBtn.addEventListener('click', () => enterSeamMode(geometry));
    resultArea.appendChild(seamBtn);

    // Add Forge Lab button
    const forgeBtn = document.createElement('button');
    forgeBtn.textContent = 'Visit Forge Lab';
    forgeBtn.className = 'btn-secondary';
    forgeBtn.style.cssText = 'width: 100%; margin-top: 0.5rem;';
    forgeBtn.style.background = '#3a2a1a';
    forgeBtn.style.color = '#d97706';
    forgeBtn.addEventListener('click', () => {
      location.hash = '#forge';
    });
    resultArea.appendChild(forgeBtn);
  }, 700);
}

async function renderMismatchedHalves(): Promise<void> {
  if (!stockHalf || !foilHalf) return;

  const resultArea = document.getElementById('result-area')!;

  // Generate geometry for both halves (they may differ)
  const stockSeed = await computeV2DrawingSeed(stockHalf.record);
  const stockGeometry = describeStickWithSeed(stockHalf.record.offer.amount, stockSeed);

  const foilSeed = await computeV2DrawingSeed(foilHalf.record);
  const foilGeometry = describeStickWithSeed(foilHalf.record.offer.amount, foilSeed);

  // Create canvas container with visible misalignment
  const canvasContainer = document.createElement('div');
  canvasContainer.style.position = 'relative';
  canvasContainer.style.margin = '2rem auto';
  canvasContainer.style.maxWidth = '480px';
  canvasContainer.style.width = '100%';

  // Stock canvas
  const stockCanvas = document.createElement('canvas');
  stockCanvas.width = 480;
  stockCanvas.height = 120;
  stockCanvas.style.display = 'block';
  stockCanvas.style.width = '100%';
  stockCanvas.style.height = 'auto';
  stockCanvas.style.marginBottom = '20px'; // Gap between halves
  renderStick(stockCanvas, stockGeometry, 'stock');

  // Foil canvas (offset to show misalignment)
  const foilCanvas = document.createElement('canvas');
  foilCanvas.width = 480;
  foilCanvas.height = 120;
  foilCanvas.style.display = 'block';
  foilCanvas.style.width = '100%';
  foilCanvas.style.height = 'auto';
  foilCanvas.style.transform = 'translateX(15px)'; // Horizontal offset
  foilCanvas.style.opacity = '0.9';
  renderStick(foilCanvas, foilGeometry, 'foil');

  canvasContainer.appendChild(stockCanvas);
  canvasContainer.appendChild(foilCanvas);
  resultArea.appendChild(canvasContainer);

  // The halves bump, recoil and flash red
  animateJoin(
    { container: canvasContainer, stock: stockCanvas, foil: foilCanvas, geometry: stockGeometry },
    { outcome: 'rejected' }
  );
}

function enterSeamMode(geometry: StickGeometry): void {
  if (isInSeamMode || !stockHalf || !foilHalf) return;
  isInSeamMode = true;

  // Create fullscreen overlay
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
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 0;
    margin: 0;
  `;

  // Stock canvas (top half)
  const stockCanvas = document.createElement('canvas');
  stockCanvas.width = 480;
  stockCanvas.height = 120;
  stockCanvas.style.width = '100%';
  stockCanvas.style.maxWidth = '480px';
  stockCanvas.style.height = 'auto';
  stockCanvas.style.display = 'block';
  renderStick(stockCanvas, geometry, 'stock');

  // Seam glow (thin line between halves)
  const seam = document.createElement('div');
  seam.style.width = '100%';
  seam.style.maxWidth = '480px';
  seam.style.height = '2px';
  seam.style.background = 'linear-gradient(to right, transparent, #4ade80, transparent)';
  seam.style.boxShadow = '0 0 10px #4ade80';
  seam.style.margin = '0';

  // Foil canvas (bottom half)
  const foilCanvas = document.createElement('canvas');
  foilCanvas.width = 480;
  foilCanvas.height = 120;
  foilCanvas.style.width = '100%';
  foilCanvas.style.maxWidth = '480px';
  foilCanvas.style.height = 'auto';
  foilCanvas.style.display = 'block';
  renderStick(foilCanvas, geometry, 'foil');

  overlay.appendChild(stockCanvas);
  overlay.appendChild(seam);
  overlay.appendChild(foilCanvas);

  // Exit on tap or Escape
  const exitSeamMode = () => {
    if (isInSeamMode && overlay.parentNode) {
      document.body.removeChild(overlay);
      isInSeamMode = false;
      document.removeEventListener('keydown', handleKeyDown);
      overlay.removeEventListener('click', exitSeamMode);
    }
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      exitSeamMode();
    }
  };

  overlay.addEventListener('click', exitSeamMode);
  document.addEventListener('keydown', handleKeyDown);

  document.body.appendChild(overlay);
}



function enterSingleHalfSeamMode(half: TallyHalf): void {
  const overlay = document.createElement('div');
  overlay.style.cssText = `position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: #3a2a1a; display: flex; align-items: center; justify-content: center; z-index: 10000;`;

  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 120;
  canvas.style.cssText = 'width: 100%; height: auto; max-width: 100vw;';
  
  drawHalfPicture(half, canvas, { seamMode: true });
  
  overlay.appendChild(canvas);

  overlay.addEventListener('click', () => {
    document.body.removeChild(overlay);
  });

  document.body.appendChild(overlay);
}
