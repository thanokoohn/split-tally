/**
 * Story flow tests: era hand-off buttons, end card, dispute halves, wording, scrolling
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { JSDOM, VirtualConsole } from 'jsdom';
import { renderStoryScreen } from '../src/screens/story';

let dom: JSDOM;
let root: HTMLElement;
const scrollSpy = vi.fn();

async function waitFor(cond: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (cond()) return;
    await new Promise(r => setTimeout(r, 10));
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

function buttons(): HTMLButtonElement[] {
  return Array.from(root.querySelectorAll('button')) as HTMLButtonElement[];
}

function findButton(text: string): HTMLButtonElement | undefined {
  return buttons().find(b => b.textContent === text);
}

async function clickButton(text: string, expectText: string): Promise<void> {
  const btn = findButton(text);
  if (!btn) throw new Error(`No button "${text}"`);
  btn.click();
  await waitFor(() => (root.textContent ?? '').includes(expectText), expectText);
}

async function goToScene(target: number): Promise<void> {
  for (let n = 2; n <= target; n++) {
    await clickButton('Next', `Then ${n}/6`);
  }
}

beforeEach(async () => {
  dom = new JSDOM('<!DOCTYPE html><html><body><main id="app"></main></body></html>', {
    virtualConsole: new VirtualConsole(),
  });
  (globalThis as any).document = dom.window.document;
  (globalThis as any).window = dom.window;
  (dom.window as any).Element.prototype.scrollIntoView = scrollSpy;
  scrollSpy.mockClear();
  root = dom.window.document.getElementById('app') as HTMLElement;
  await renderStoryScreen(root);
});

afterEach(() => {
  delete (globalThis as any).document;
  delete (globalThis as any).window;
});

describe('Story flow', () => {
  it('past scene 1 says shillings', () => {
    expect(root.textContent).toContain('23 shillings');
  });

  it('past scene 6 shows only the Halloween today button, no end card', async () => {
    await goToScene(6);
    await waitFor(() => !!findButton('Continue to Halloween today'), 'continue button');
    expect(findButton('Cut your own stick')).toBeUndefined();
    expect(findButton('Forge Lab')).toBeUndefined();
    expect(findButton('Replay the story')).toBeUndefined();
    expect(root.textContent).not.toContain('Wood, glass, light');
  }, 20000);

  it('continuing from past starts scene 1 of today and scrolls to the top', async () => {
    await goToScene(6);
    await waitFor(() => !!findButton('Continue to Halloween today'), 'continue button');
    scrollSpy.mockClear();
    await clickButton('Continue to Halloween today', 'Then 1/6');
    expect(root.textContent).toContain('Halloween today');
    expect(root.textContent).toContain('Alice lends Bob 50 USD');
    expect(scrollSpy).toHaveBeenCalled();
  }, 20000);

  it('today scene 6 leads to Mars, and only Mars scene 6 shows the end card', async () => {
    await goToScene(6);
    await clickButton('Continue to Halloween today', 'Then 1/6');
    await goToScene(6);
    await waitFor(() => !!findButton('Continue to Halloween on Mars'), 'Mars button');
    expect(root.textContent).not.toContain('Wood, glass, light');
    expect(findButton('Cut your own stick')).toBeUndefined();

    await clickButton('Continue to Halloween on Mars', 'Then 1/6');
    expect(root.textContent).toContain('Nova lends Kai 40 H2O');
    await goToScene(6);
    await waitFor(() => !!findButton('Cut your own stick'), 'end card');
    expect(root.textContent).toContain('Wood, glass, light');
    expect(findButton('Forge Lab')).toBeDefined();
    expect(findButton('Replay the story')).toBeDefined();
    expect(buttons().some(b => (b.textContent ?? '').startsWith('Continue to'))).toBe(false);
  }, 60000);

  it('dispute scene draws the two altered halves under the rejection box', async () => {
    await goToScene(4);
    const halves = root.querySelector('[data-misaligned-halves]');
    expect(halves).not.toBeNull();
    expect(halves!.querySelectorAll('canvas').length).toBe(2);
    expect(root.textContent).toContain('3 shillings');
    expect(root.textContent).toContain('Rejected');
  }, 20000);

  it('truth scene says all 7 checks passed, not a step number', async () => {
    await goToScene(5);
    expect(root.textContent).toContain('All 7 checks passed.');
    expect(root.textContent).not.toContain('(step 7)');
  }, 20000);

  it('Next and Back scroll the scene top into view', async () => {
    scrollSpy.mockClear();
    await clickButton('Next', 'Then 2/6');
    expect(scrollSpy).toHaveBeenCalledTimes(1);
    scrollSpy.mockClear();
    await clickButton('Back', 'Then 1/6');
    expect(scrollSpy).toHaveBeenCalledTimes(1);
  }, 20000);
});
