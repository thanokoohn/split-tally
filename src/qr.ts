// qr.ts — QR code wrapper around the qrcode library

import QRCode from 'qrcode';

/**
 * Render a QR code for the given URL into a canvas element.
 * Size is 280px for reliable scanning on mobile.
 */
export async function renderQR(canvas: HTMLCanvasElement, url: string): Promise<void> {
  await QRCode.toCanvas(canvas, url, {
    width: 280,
    margin: 2,
    color: { dark: '#1a0a00', light: '#f5e6c8' },
  });
}
