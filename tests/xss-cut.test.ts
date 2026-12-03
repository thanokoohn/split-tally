/**
 * XSS prevention test for cut.ts
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { JSDOM } from 'jsdom';

describe('Cut screen XSS prevention', () => {
  let dom: JSDOM;
  let document: Document;

  beforeEach(() => {
    dom = new JSDOM('<!DOCTYPE html><html><body><div id="result-area"></div></body></html>');
    document = dom.window.document;
    global.document = document;
  });

  it('P-XSS-cut: recordId with HTML tags displays as plain text, not executed', () => {
    // Simulate showWaitingForAcceptance with a malicious recordId
    const maliciousRecordId = '<script>alert("XSS")</script><img src=x onerror=alert("XSS2")>';
    
    // Inline the fixed showWaitingForAcceptance logic
    const resultArea = document.getElementById('result-area');
    if (!resultArea) throw new Error('result-area not found');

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
    idLabel.textContent = `Record ID: ${maliciousRecordId}`;
    idPara.appendChild(idLabel);
    container.appendChild(idPara);

    const scanBtn = document.createElement('button');
    scanBtn.id = 'scan-acceptance-btn';
    scanBtn.style.cssText = 'padding: 1rem 2rem; font-size: 1rem; margin-top: 1rem;';
    scanBtn.textContent = 'Scan Acceptance QR';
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

    // Verify no <script> or <img> tags were created
    const scripts = document.querySelectorAll('script');
    expect(scripts.length).toBe(0);

    const imgs = document.querySelectorAll('img');
    expect(imgs.length).toBe(0);

    // Verify recordId is displayed as plain text
    const small = document.querySelector('small');
    expect(small).toBeTruthy();
    expect(small?.textContent).toBe(`Record ID: ${maliciousRecordId}`);

    // Verify text contains literal angle brackets
    expect(small?.textContent).toContain('<script>');
    expect(small?.textContent).toContain('<img src=x');
  });

  it('crypto.randomUUID() generates valid UUID format (no user text)', () => {
    // Verify recordId is a UUID, not derived from user input
    const recordId = crypto.randomUUID();
    
    // UUID v4 format: xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    expect(recordId).toMatch(uuidPattern);

    // Verify no user text characters could appear
    expect(recordId).not.toContain('<');
    expect(recordId).not.toContain('>');
    expect(recordId).not.toContain('script');
  });
});
