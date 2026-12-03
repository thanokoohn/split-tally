// @vitest-environment jsdom
/**
 * T19: Forge Lab explains itself. jsdom, real keys, real matchHalves.
 */

import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { renderForgeScreen } from '../src/screens/forge';

beforeAll(async () => {
  // The jsdom environment can hide Node's Web Crypto. Restore it when it is missing.
  if (!globalThis.crypto?.subtle) {
    const nodeCrypto = await import('node:' + 'crypto');
    Object.defineProperty(globalThis, 'crypto', { value: nodeCrypto.webcrypto, configurable: true });
  }
});

let root: HTMLElement;

beforeEach(async () => {
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app')!;
  await renderForgeScreen(root);
});

function button(attack: string): HTMLButtonElement {
  const btn = root.querySelector<HTMLButtonElement>(`[data-attack="${attack}"]`);
  expect(btn).not.toBeNull();
  return btn!;
}

async function clickAndWait(attack: string): Promise<HTMLElement> {
  button(attack).click();
  await vi.waitFor(
    () => {
      expect(document.getElementById('verdict-panel')).not.toBeNull();
    },
    { timeout: 15000, interval: 25 }
  );
  return document.getElementById('verdict-panel')!;
}

describe('Forge Lab intro', () => {
  it('shows the title, the subtitle and the three How-it-works lines', () => {
    expect(root.querySelector('h1')!.textContent).toBe('Forge Lab');
    expect(root.textContent).toContain('A safe place to try cheating on a tally stick.');
    expect(root.textContent).toContain('How it works');

    const steps = Array.from(root.querySelectorAll('#how-it-works ol li')).map(li => li.textContent);
    expect(steps).toEqual([
      'We made a practice debt: Bob owes Alice 100 USD.',
      'Pick a cheat below. The app changes the practice stick that way.',
      'The app runs its checks and shows where the cheat is caught.',
    ]);
  });

  it('starts the counter at zero of 14', () => {
    expect(document.getElementById('cheat-counter')!.textContent).toBe('Cheats tried: 0 of 14 - caught: 0');
  });

  it('gives all 14 cheat buttons a plain-English explanation', () => {
    const cheats = Array.from(root.querySelectorAll<HTMLElement>('[data-attack]')).filter(
      el => el.getAttribute('data-attack') !== 'honest'
    );
    expect(cheats).toHaveLength(14);
    const explanations = new Set<string>();
    for (const el of cheats) {
      const text = el.querySelector('.attack-explain')?.textContent ?? '';
      expect(text.length, el.getAttribute('data-attack')!).toBeGreaterThan(10);
      explanations.add(text);
    }
    expect(explanations.size).toBe(14);
  });

  it('labels the honest button and explains it', () => {
    const honest = button('honest');
    expect(honest.querySelector('.attack-label')!.textContent).toBe('Show an honest pair first');
    expect(honest.querySelector('.attack-explain')!.textContent!.length).toBeGreaterThan(10);
  });
});

describe('Forge Lab results', () => {
  it('honest pair shows the green pass message and leaves the counter alone', async () => {
    const panel = await clickAndWait('honest');
    expect(panel.getAttribute('data-verdict')).toBe('honest-pass');
    expect(panel.querySelector('.verdict-heading')!.textContent).toBe('No cheating: all 7 checks pass.');
    expect(document.getElementById('cheat-counter')!.textContent).toBe('Cheats tried: 0 of 14 - caught: 0');
  }, 20000);

  it('a cheat shows CAUGHT, what was tried, the step, and updates the counter', async () => {
    const panel = await clickAndWait('changeAmountOneHalf');
    expect(panel.getAttribute('data-verdict')).toBe('caught');
    expect(panel.querySelector('.verdict-heading')!.textContent).toBe('CAUGHT');
    expect(panel.querySelector('.verdict-tried')!.textContent).toContain('What the forger tried');
    expect(panel.querySelector('.verdict-check')!.textContent).toMatch(
      /^Which check caught it: step 1 of 7 - .+/
    );
    expect(document.getElementById('cheat-counter')!.textContent).toBe('Cheats tried: 1 of 14 - caught: 1');
  }, 20000);

  it('counts the same cheat only once', async () => {
    await clickAndWait('removeAcceptanceBothHalves');
    document.getElementById('result-area')!.innerHTML = '';
    await clickAndWait('removeAcceptanceBothHalves');
    expect(document.getElementById('cheat-counter')!.textContent).toBe('Cheats tried: 1 of 14 - caught: 1');
  }, 20000);
});
