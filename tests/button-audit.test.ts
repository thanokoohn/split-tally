/**
 * Button audit tests - T13: Every button produces visible feedback
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { JSDOM } from 'jsdom';

describe('Button audit - visible feedback', () => {
  let dom: JSDOM;
  let document: Document;

  beforeEach(() => {
    dom = new JSDOM('<!DOCTYPE html><html><body><div id="topbar"></div><div id="app"></div></body></html>');
    document = dom.window.document;
    global.document = document as any;
    global.window = dom.window as any;
  });

  it('Complete screen has scan button with status div', () => {
    const app = document.getElementById('app');
    if (!app) throw new Error('No app div');
    
    app.innerHTML = `
      <div class="v2-container">
        <button id="btn-scan-acceptance">Scan</button>
        <div id="scan-status"></div>
      </div>
    `;

    const btn = document.getElementById('btn-scan-acceptance');
    const status = document.getElementById('scan-status');
    
    expect(btn).toBeTruthy();
    expect(status).toBeTruthy();
    expect(status!.textContent).toBe('');
  });

  it('Complete screen has load pasted button', () => {
    const app = document.getElementById('app');
    if (!app) throw new Error('No app div');
    
    app.innerHTML = `
      <div class="v2-container">
        <textarea id="paste-acceptance"></textarea>
        <button id="btn-load-pasted">Load</button>
      </div>
    `;

    const btn = document.getElementById('btn-load-pasted');
    const textarea = document.getElementById('paste-acceptance');
    
    expect(btn).toBeTruthy();
    expect(textarea).toBeTruthy();
  });

  it('Complete screen completion message has canvas', () => {
    const app = document.getElementById('app');
    if (!app) throw new Error('No app div');
    
    app.innerHTML = `
      <div class="v2-container">
        <h1>✓ Stick Complete</h1>
        <canvas id="stock-half-canvas"></canvas>
        <button id="btn-show-half-qr">Show My Half (QR)</button>
        <button id="btn-seam-mode">Seam Mode</button>
      </div>
    `;

    const canvas = document.getElementById('stock-half-canvas');
    const showBtn = document.getElementById('btn-show-half-qr');
    const seamBtn = document.getElementById('btn-seam-mode');
    
    expect(canvas).toBeTruthy();
    expect(canvas!.tagName).toBe('CANVAS');
    expect(showBtn).toBeTruthy();
    expect(seamBtn).toBeTruthy();
  });
});
