/**
 * draw-half.ts - Draw a single half (stock or foil) with caption
 */

import { computeV2DrawingSeed } from './draw-adapter';
import { describeStickWithSeed, renderStick } from './draw';
import type { TallyHalf } from './record-v2';

export interface DrawHalfOptions {
  showCaption?: boolean;
  captionColor?: string;
  seamMode?: boolean;
}

/**
 * Compute the 8-hex fingerprint for a half
 */
export async function computeFingerprint(half: TallyHalf): Promise<string> {
  const seed = await computeV2DrawingSeed(half.record);
  return Array.from(seed.slice(0, 4))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Draw a half picture with caption
 */
export async function drawHalfPicture(
  half: TallyHalf,
  canvas: HTMLCanvasElement,
  opts: DrawHalfOptions = {}
): Promise<void> {
  const { showCaption = true, captionColor = '#f2e8d0' } = opts;

  // Set canvas size
  canvas.width = 480;
  canvas.height = showCaption ? 180 : 120;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Clear canvas
  ctx.fillStyle = '#0d0a07';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Get geometry and render the stick half
  const seed = await computeV2DrawingSeed(half.record);
  const geometry = describeStickWithSeed(half.record.offer.amount, seed);
  
  // Create a temporary canvas for the stick
  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = 480;
  tempCanvas.height = 120;
  renderStick(tempCanvas, geometry, half.role);

  // Draw the stick portion
  ctx.drawImage(tempCanvas, 0, 0);

  // Add caption if requested
  if (showCaption) {
    const fingerprint = await computeFingerprint(half);
    const roleLabel = half.role === 'stock' ? 'Stock' : 'Foil';
    
    ctx.fillStyle = captionColor;
    ctx.font = 'bold 14px Georgia, serif';
    ctx.textAlign = 'left';
    
    const y = 140;
    const info = `${half.record.offer.amount} ${half.record.offer.currency} · ${half.record.offer.memo}`;
    const people = `${half.record.offer.creditor} → ${half.record.offer.debtor}`;
    const meta = `${roleLabel} · ${fingerprint}`;
    
    ctx.fillText(info, 10, y);
    ctx.fillText(people, 10, y + 18);
    
    ctx.font = '12px Georgia, serif';
    ctx.fillStyle = '#a89070';
    ctx.fillText(meta, 10, y + 36);
  }
}
