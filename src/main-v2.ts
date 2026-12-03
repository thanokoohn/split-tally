/**
 * main-v2.ts — Router for Split Tally v2 (two-party handshake)
 */

import { renderCutScreen } from './screens/cut';
import { renderAcceptScreen } from './screens/accept';
import { renderCompleteScreen } from './screens/complete';
import { renderMatchScreen } from './screens/match';
import { renderSettleProposalScreen, renderSettleConfirmScreen } from './screens/settle';
import { renderForgeScreen } from './screens/forge';
import { renderStoryScreen } from './screens/story';
import { renderSticksScreen } from './screens/sticks';
import { THEME_CSS } from './theme';
import { registerServiceWorker } from './pwa';
import { createSoundToggle } from './stick-fx';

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
    display: block;
    padding: 0.5rem 1rem;
    background: #0d0a07;
    border-bottom: 1px solid #5a3a1a;
  `;

  // Title row: the name on the left, the sound switch on the right (keeps the nav on one line)
  const titleRow = document.createElement('div');
  titleRow.style.cssText = `
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    padding: 0;
    margin-bottom: 0.4rem;
  `;

  const appName = document.createElement('div');
  appName.textContent = 'Split Tally';
  appName.style.cssText = `
    display: block;
    padding: 0;
    font-size: 1.1rem;
    font-weight: bold;
    color: #f5c842;
    text-shadow: 0 0 10px rgba(245, 200, 66, 0.3);
  `;
  titleRow.appendChild(appName);
  titleRow.appendChild(createSoundToggle());
  wrapper.appendChild(titleRow);

  const nav = document.createElement('nav');
  nav.style.cssText = `
    display: flex;
    gap: 0.25rem;
    align-items: center;
    flex-wrap: nowrap;
  `;

  const links = [
    { href: '#', label: 'Cut', route: 'cut' },
    { href: '#match', label: 'Match', route: 'match' },
    { href: '#sticks', label: 'My sticks', route: 'sticks' },
    { href: '#forge', label: 'Forge Lab', route: 'forge' },
    { href: '#about', label: 'About', route: 'about' },
  ];

  for (const link of links) {
    const a = document.createElement('a');
    a.href = link.href;
    a.textContent = link.label;
    a.style.cssText = `
      text-decoration: none;
      padding: 0.35rem 0.45rem;
      border-radius: 4px;
      color: #a89070;
      font-size: 0.8rem;
      cursor: pointer;
      transition: color 0.15s, background 0.15s;
      white-space: nowrap;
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
  if (hash.startsWith('#s=')) return 'settle-propose'; // Settlement proposal from the creditor
  if (hash.startsWith('#c=')) return 'settle-confirm'; // Settlement confirmation from the debtor
  if (hash === '#match') return 'match'; // Match screen direct link
  if (hash === '#forge') return 'forge'; // Forge Lab (T10)
  if (hash === '#story') return 'story'; // Story mode (T16)
  if (hash === '#about') return 'about'; // About screen
  if (hash === '#sticks') return 'sticks'; // My sticks (T18)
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
    case 'settle-propose':
      root.innerHTML = '';
      await renderSettleProposalScreen(root);
      break;
    case 'settle-confirm':
      root.innerHTML = '';
      await renderSettleConfirmScreen(root);
      break;
    case 'forge':
      root.innerHTML = '';
      await renderForgeScreen(root);
      break;
    case 'story':
      root.innerHTML = '';
      await renderStoryScreen(root);
      break;
    case 'sticks':
      root.innerHTML = '';
      await renderSticksScreen(root);
      break;
    case 'about':
      root.innerHTML = '';
      renderAboutScreen(root);
      break;
  }
}

function createAboutPicture(file: string, alt: string): HTMLImageElement {
  const img = document.createElement('img');
  // Relative path: the app is served from a sub-path such as /split-tally/
  img.src = './' + file;
  img.alt = alt;
  img.width = 800;
  img.height = 360;
  img.style.cssText = 'display: block; width: 100%; height: auto; border-radius: 8px; border: 1px solid #5a3a1a; margin: 0 0 1rem 0;';
  return img;
}

export function renderAboutScreen(root: HTMLElement): void {
  const container = document.createElement('div');
  container.style.cssText = 'max-width: 600px; margin: 0 auto; padding: 2rem 1rem;';

  container.appendChild(createAboutPicture(
    'art-kiroween.svg',
    'Kiroween 2026 banner: a night sky with a full moon, a glowing jack-o\'-lantern whose carved teeth look like tally notches, and a friendly ghost holding half of a notched wooden stick.',
  ));

  const h1 = document.createElement('h1');
  h1.textContent = 'About Split Tally';
  container.appendChild(h1);

  const historyPicture = createAboutPicture(
    'art-halloween.svg',
    'All Hallows\' Eve banner: a candlelit table with a tally stick split into two notched halves, three candles, a carved pumpkin and bats.',
  );
  historyPicture.style.marginTop = '1rem';
  container.appendChild(historyPicture);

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
      text: 'Steering docs in .kiro/steering define the product, tech stack, and structure. Specs in .kiro/specs guide development. A hook (.kiro/hooks/test-on-save.json) runs unit and property tests with Vitest and fast-check on every file save.',
      link: { text: 'View source on GitHub', href: 'https://github.com/thanokoohn/split-tally' },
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
    
    if ('link' in sec && sec.link) {
      const a = document.createElement('a');
      a.href = sec.link.href;
      a.textContent = sec.link.text;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.style.cssText = 'color: #f5c842; text-decoration: underline;';
      container.appendChild(a);
    }
  }

  const offlineNote = document.createElement('p');
  offlineNote.textContent = 'After one visit it also opens without a network.';
  offlineNote.style.cssText = 'line-height: 1.65; margin-top: 1.5rem;';
  container.appendChild(offlineNote);

  root.appendChild(container);
}

// Initialize
window.addEventListener('hashchange', render);
window.addEventListener('DOMContentLoaded', render);
registerServiceWorker();


