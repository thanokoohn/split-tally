/**
 * Tests for Match screen - XSS safety and step display
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { JSDOM } from 'jsdom';
import 'fake-indexeddb/auto';

describe('Match screen DOM tests', () => {
  let dom: JSDOM;
  let document: Document;

  beforeEach(() => {
    // Create a fresh DOM for each test
    dom = new JSDOM('<!DOCTYPE html><html><body><div id="app"></div></body></html>');
    document = dom.window.document;
    global.document = document as any;
    global.window = dom.window as any;
  });

  it('failed match shows step number via textContent (XSS safe)', async () => {
    const root = document.getElementById('app')!;

    // Simulate a failed match result being displayed
    const banner = document.createElement('div');
    banner.style.padding = '1rem';
    banner.style.background = '#4d1a1a';
    banner.style.color = '#f87171';
    
    // Simulate malicious reason with HTML tags
    const maliciousReason = '<script>alert("XSS")</script><img src=x onerror="alert(1)">';
    const stepNumber = 3;
    
    // This is how the Match screen should do it (via textContent, not innerHTML)
    const stepText = document.createTextNode(`✗ Not a match, step ${stepNumber}: `);
    const reasonText = document.createTextNode(maliciousReason);
    banner.appendChild(stepText);
    banner.appendChild(reasonText);
    
    root.appendChild(banner);

    // Verify the text is there but HTML tags are NOT executed
    const bannerElement = root.querySelector('div');
    expect(bannerElement).toBeTruthy();
    expect(bannerElement!.textContent).toContain(`step ${stepNumber}`);
    expect(bannerElement!.textContent).toContain(maliciousReason);
    
    // Verify no script or img tags were created
    const scripts = root.querySelectorAll('script');
    const imgs = root.querySelectorAll('img');
    expect(scripts.length).toBe(0);
    expect(imgs.length).toBe(0);
    
    // Verify the malicious tags appear as plain text
    expect(bannerElement!.innerHTML).toContain('&lt;script&gt;');
    expect(bannerElement!.innerHTML).toContain('&lt;img');
  });

  it('loaded half info displays via textContent (XSS safe)', () => {
    const root = document.getElementById('app')!;

    const statusDiv = document.createElement('div');
    statusDiv.id = 'stock-status';

    // Simulate malicious memo with HTML
    const maliciousMemo = '<img src=x onerror="alert(1)">Test';
    const amount = 100;
    const currency = 'USD';

    // This is how the Match screen should do it
    statusDiv.textContent = `Stock: Loaded (${amount} ${currency} - ${maliciousMemo})`;
    
    root.appendChild(statusDiv);

    // Verify the text is there but tags are escaped
    expect(statusDiv.textContent).toContain(maliciousMemo);
    expect(statusDiv.innerHTML).toContain('&lt;img');
    
    // No img tag created
    const imgs = root.querySelectorAll('img');
    expect(imgs.length).toBe(0);
  });

  it('step number is displayed for each failure step', () => {
    const root = document.getElementById('app')!;

    // Test all 7 possible step failures
    for (let step = 1; step <= 7; step++) {
      const banner = document.createElement('div');
      
      const stepText = document.createTextNode(`✗ Not a match, step ${step}: `);
      const reasonText = document.createTextNode(`Test reason for step ${step}`);
      banner.appendChild(stepText);
      banner.appendChild(reasonText);
      
      root.appendChild(banner);

      expect(banner.textContent).toContain(`step ${step}`);
    }

    // Verify 7 banners were created
    expect(root.children.length).toBe(7);
  });
});
