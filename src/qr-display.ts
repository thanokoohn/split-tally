/**
 * Fullscreen QR code display
 */

import QRCode from 'qrcode';
import { createShareControls } from './share-link';

export interface QRDisplayOptions {
  title?: string;
  subtitle?: string;
  /** Warning shown above the Share link / Copy link buttons. */
  warning?: string;
  errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H';
}

/**
 * Show QR code in fullscreen overlay
 */
export async function showQRFullscreen(
  data: string,
  options: QRDisplayOptions = {}
): Promise<void> {
  const overlay = document.createElement('div');
  overlay.setAttribute('data-qr-overlay', 'true');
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
    padding: 20px;
    box-sizing: border-box;
  `;
  
  // Title
  if (options.title) {
    const title = document.createElement('div');
    title.textContent = options.title;
    title.style.cssText = `
      color: white;
      font-size: 24px;
      font-weight: bold;
      margin-bottom: 10px;
      text-align: center;
    `;
    overlay.appendChild(title);
  }
  
  // Subtitle
  if (options.subtitle) {
    const subtitle = document.createElement('div');
    subtitle.textContent = options.subtitle;
    subtitle.style.cssText = `
      color: rgba(255, 255, 255, 0.7);
      font-size: 16px;
      margin-bottom: 20px;
      text-align: center;
    `;
    overlay.appendChild(subtitle);
  }
  
  // QR code container
  const qrContainer = document.createElement('div');
  qrContainer.style.cssText = `
    background: white;
    padding: 20px;
    border-radius: 10px;
    max-width: 90%;
    max-height: 60%;
    display: flex;
    align-items: center;
    justify-content: center;
  `;
  
  const canvas = document.createElement('canvas');
  await QRCode.toCanvas(canvas, data, {
    errorCorrectionLevel: options.errorCorrectionLevel ?? 'M',
    margin: 0,
    width: Math.min(400, window.innerWidth * 0.8),
  });
  
  qrContainer.appendChild(canvas);
  overlay.appendChild(qrContainer);

  // Share / copy exactly the data the QR encodes
  overlay.appendChild(createShareControls(data, { warning: options.warning }));
  
  // Close button
  const closeBtn = document.createElement('button');
  closeBtn.textContent = 'Close';
  closeBtn.style.cssText = `
    margin-top: 20px;
    padding: 12px 24px;
    font-size: 16px;
    background: white;
    border: none;
    border-radius: 5px;
    cursor: pointer;
  `;
  
  closeBtn.addEventListener('click', () => {
    document.body.removeChild(overlay);
  });
  
  overlay.appendChild(closeBtn);
  
  // Close on overlay click (but not on QR code)
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      document.body.removeChild(overlay);
    }
  });
  
  // Close on ESC key
  const handleKeydown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      document.body.removeChild(overlay);
      document.removeEventListener('keydown', handleKeydown);
    }
  };
  document.addEventListener('keydown', handleKeydown);
  
  document.body.appendChild(overlay);
}

/**
 * Generate QR code as data URL
 */
export async function generateQRDataURL(
  data: string,
  options: { size?: number; errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' } = {}
): Promise<string> {
  return QRCode.toDataURL(data, {
    errorCorrectionLevel: options.errorCorrectionLevel ?? 'M',
    margin: 1,
    width: options.size ?? 400,
  });
}

/**
 * Generate QR code on canvas
 */
export async function generateQRCanvas(
  canvas: HTMLCanvasElement,
  data: string,
  options: { size?: number; errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' } = {}
): Promise<void> {
  await QRCode.toCanvas(canvas, data, {
    errorCorrectionLevel: options.errorCorrectionLevel ?? 'M',
    margin: 1,
    width: options.size ?? 400,
  });
}
