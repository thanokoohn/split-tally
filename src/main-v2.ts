/**
 * main-v2.ts — Router for Split Tally v2 (two-party handshake)
 */

import { renderCutScreen } from './screens/cut';
import { renderAcceptScreen } from './screens/accept';
import { renderCompleteScreen } from './screens/complete';
import { renderMatchScreen } from './screens/match';
import { renderForgeScreen } from './screens/forge';
import { THEME_CSS } from './theme';

let themeInjected = false;

function injectTheme(): void {
  if (themeInjected) return;
  const s = document.createElement('style');
  s.textContent = THEME_CSS;
  document.head.appendChild(s);
  themeInjected = true;
}

function renderTopbar(): void {
  const topbar = document.getElementById('topbar');
  if (!topbar) return;

  topbar.innerHTML = '';

  const wrapper = document.createElement('div');
  wrapper.style.cssText = `
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0.75rem 1rem;
    background: #0d0a07;
    border-bottom: 1px solid #5a3a1a;
    max-width: 100%;
  `;

  const appName = document.createElement('div');
  appName.textContent = 'Split Tally';
  appName.style.cssText = `
    font-size: 1.3rem;
    font-weight: bold;
    color: #f5c842;
    text-shadow: 0 0 10px rgba(245, 200, 66, 0.3);
  `;
  wrapper.appendChild(appName);

  const nav = document.createElement('nav');
  nav.style.cssText = `
    display: flex;
    gap: 1rem;
    align-items: center;
    flex-wrap: wrap;
  `;

  const links = [
    { href: '#', label: 'Cut', route: 'cut' },
    { href: '#match', label: 'Match', route: 'match' },
    { href: '#forge', label: 'Forge Lab', route: 'forge' },
    { href: '#about', label: 'About', route: 'about' },
  ];

  for (const link of links) {
    const a = document.createElement('a');
    a.href = link.href;
    a.textContent = link.label;
    a.style.cssText = `
      text-decoration: none;
      padding: 0.4rem 0.8rem;
      border-radius: 4px;
      color: #a89070;
      font-size: 0.9rem;
      cursor: pointer;
      transition: color 0.15s, background 0.15s;
    `;
    
    if (getRoute() === link.route) {
      a.classList.add('active');
      a.style.cssText += `
        background: #3a2008;
        color: #fce98a;
        border: 1px solid #5a3a1a;
      `;
    } else {
      a.style.cssText += `
        border: 1px solid transparent;
      `;
    }
    
    a.addEventListener('mouseover', () => {
      if (getRoute() !== link.route) {
        a.style.color = '#f5c842';
      }
    });
    a.addEventListener('mouseout', () => {
      if (getRoute() !== link.route) {
        a.style.color = '#a89070';
      }
    });

    nav.appendChild(a);
  }

  wrapper.appendChild(nav);
  topbar.appendChild(wrapper);

  // Chat-app browsers keep their own storage, so a half saved in Chrome or Safari is missing there
  if (/KAKAOTALK/i.test(navigator.userAgent)) {
    const warn = document.createElement('a');
    warn.href = `kakaotalk://web/openExternal?url=${encodeURIComponent(location.href)}`;
    warn.textContent = 'You are inside KakaoTalk. Tap to open in your normal browser, where your half is saved.';
    warn.style.cssText = 'display: block; padding: 0.75rem 1rem; background: #f5c842; color: #1a1005; font-weight: bold; text-align: center;';
    topbar.appendChild(warn);
  }
}

// Router
function getRoute(): string {
  const hash = location.hash;
  if (!hash || hash === '#' || hash === '#/') return 'cut';
  if (hash.startsWith('#o=')) return 'accept'; // Offer URL (T6)
  if (hash.startsWith('#a=')) return 'complete'; // Acceptance URL (T7)
  if (hash.startsWith('#h=')) return 'match'; // Half URL (T9)
  if (hash === '#match') return 'match'; // Match screen direct link
  if (hash === '#forge') return 'forge'; // Forge Lab (T10)
  if (hash === '#about') return 'about'; // About screen
  return 'cut';
}

async function render() {
  injectTheme();
  renderTopbar();
  
  const root = document.getElementById('app');
  if (!root) return;

  const route = getRoute();

  switch (route) {
    case 'cut':
      root.innerHTML = '';
      await renderCutScreen(root);
      break;
    case 'accept':
      root.innerHTML = '';
      await renderAcceptScreen(root);
      break;
    case 'complete':
      root.innerHTML = '';
      await renderCompleteScreen(root);
      break;
    case 'match':
      root.innerHTML = '';
      await renderMatchScreen(root);
      break;
    case 'forge':
      root.innerHTML = '';
      await renderForgeScreen(root);
      break;
    case 'about':
      root.innerHTML = '';
      renderAboutScreen(root);
      break;
  }
}

function renderAboutScreen(root: HTMLElement): void {
  const container = document.createElement('div');
  container.style.cssText = 'max-width: 600px; margin: 0 auto; padding: 2rem 1rem;';

  const h1 = document.createElement('h1');
  h1.textContent = 'About Split Tally';
  container.appendChild(h1);

  const sections = [
    {
      title: 'What it is',
      text: 'Split Tally resurrects the medieval tally stick as a tamper-evident debt record. Two parties each hold half the stick. If either half is altered, they no longer fit together.',
    },
    {
      title: 'How it works',
      text: 'Cut: Create a record with amount, currency, memo, and two nicknames. The app generates a unique notched stick. Split: Share the offer as a QR code. Scan: The debtor scans and accepts, creating two halves. Match: Bring the halves together—they snap together if unchanged, or visibly misalign if tampered.',
    },
    {
      title: 'What it proves',
      text: 'That both parties agreed on the amount, currency, memo, and date. That neither half has been altered since creation. That both halves share cryptographic binding through signatures.',
    },
    {
      title: 'What it does NOT prove',
      text: 'That nicknames are real identities. That payment was made. That the debt is legal or enforceable. A creditor can build a whole fake stick for themselves—which is why the debtor\'s foil half held by the real debtor matters. If you lose your device, your private key is lost forever and cannot be recovered.',
    },
    {
      title: 'Built with Kiro',
      text: 'Product design via steering specs. Test-driven development via Vitest + fast-check property tests. Keyboard-driven hooks and automation. Vibe coding and flow.',
    },
  ];

  for (const sec of sections) {
    const h2 = document.createElement('h2');
    h2.textContent = sec.title;
    h2.style.cssText = 'margin-top: 1.5rem; margin-bottom: 0.5rem;';
    container.appendChild(h2);

    const p = document.createElement('p');
    p.textContent = sec.text;
    p.style.cssText = 'line-height: 1.65;';
    container.appendChild(p);
  }

  root.appendChild(container);
}

// Initialize
window.addEventListener('hashchange', render);
window.addEventListener('DOMContentLoaded', render);


