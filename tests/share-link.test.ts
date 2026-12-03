/**
 * Share link tests: the copied or shared text equals the URL the QR encodes
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { JSDOM, VirtualConsole } from 'jsdom';

vi.mock('qrcode', () => ({
  default: {
    toCanvas: vi.fn(async () => undefined),
    toDataURL: vi.fn(async () => 'data:image/png;base64,AAAA'),
  },
}));

import QRCode from 'qrcode';
import { showQRFullscreen } from '../src/qr-display';
import {
  createShareControls,
  HALF_LINK_WARNING,
  LINK_COPIED_TEXT,
  LINK_COPY_ERROR_TEXT,
  LINK_SHARE_ERROR_TEXT,
} from '../src/share-link';

const URL_UNDER_TEST = 'https://example.test/split-tally/#h=AbC_123-xyz';

let dom: JSDOM;
let originalNavigator: PropertyDescriptor | undefined;

function setNavigator(value: unknown): void {
  Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true });
}

async function flush(): Promise<void> {
  await new Promise(r => setTimeout(r, 0));
  await new Promise(r => setTimeout(r, 0));
}

function qrData(): unknown {
  const fn = QRCode.toCanvas as unknown as { mock: { calls: unknown[][] } };
  return fn.mock.calls[0][1];
}

function action(root: ParentNode, name: 'copy-link' | 'share-link'): HTMLButtonElement {
  return root.querySelector(`[data-action="${name}"]`) as HTMLButtonElement;
}

function statusText(root: ParentNode): string {
  return (root.querySelector('[data-share-status]') as HTMLElement).textContent ?? '';
}

beforeEach(() => {
  dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { virtualConsole: new VirtualConsole() });
  (globalThis as any).document = dom.window.document;
  (globalThis as any).window = dom.window;
  originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  vi.mocked(QRCode.toCanvas).mockClear();
});

afterEach(() => {
  delete (globalThis as any).document;
  delete (globalThis as any).window;
  if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
  else delete (globalThis as any).navigator;
});

describe('Share link controls', () => {
  it('the copied text equals the URL the QR encodes', async () => {
    const writeText = vi.fn(async () => undefined);
    setNavigator({ clipboard: { writeText } });

    await showQRFullscreen(URL_UNDER_TEST, { title: 'Test', errorCorrectionLevel: 'L' });

    const qr = qrData();
    const overlay = document.querySelector('[data-qr-overlay]') as HTMLElement;
    action(overlay, 'copy-link').click();
    await flush();

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(qr);
    expect(qr).toBe(URL_UNDER_TEST);
    expect(statusText(overlay)).toBe(LINK_COPIED_TEXT);
  });

  it('Share link passes exactly the QR URL to navigator.share', async () => {
    const share = vi.fn(async () => undefined);
    setNavigator({ share, clipboard: { writeText: vi.fn() } });

    await showQRFullscreen(URL_UNDER_TEST);
    const qr = qrData();
    const overlay = document.querySelector('[data-qr-overlay]') as HTMLElement;
    action(overlay, 'share-link').click();
    await flush();

    expect(share).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledWith({ url: qr });
    expect(qr).toBe(URL_UNDER_TEST);
  });

  it('Share link copies the same URL when navigator.share is missing', async () => {
    const writeText = vi.fn(async () => undefined);
    setNavigator({ clipboard: { writeText } });

    const controls = createShareControls(URL_UNDER_TEST);
    document.body.appendChild(controls);
    action(controls, 'share-link').click();
    await flush();

    expect(writeText).toHaveBeenCalledWith(URL_UNDER_TEST);
    expect(statusText(controls)).toBe(LINK_COPIED_TEXT);
  });

  it('shows error text when copying fails', async () => {
    setNavigator({ clipboard: { writeText: vi.fn(async () => { throw new Error('denied'); }) } });

    const controls = createShareControls(URL_UNDER_TEST);
    document.body.appendChild(controls);
    action(controls, 'copy-link').click();
    await flush();

    expect(statusText(controls)).toBe(LINK_COPY_ERROR_TEXT);
  });

  it('shows error text when sharing fails, and stays quiet when the user cancels', async () => {
    const share = vi.fn(async () => { throw new Error('boom'); });
    setNavigator({ share });

    const controls = createShareControls(URL_UNDER_TEST);
    document.body.appendChild(controls);
    action(controls, 'share-link').click();
    await flush();
    expect(statusText(controls)).toBe(LINK_SHARE_ERROR_TEXT);

    const abort = Object.assign(new Error('cancelled'), { name: 'AbortError' });
    share.mockImplementation(async () => { throw abort; });
    action(controls, 'share-link').click();
    await flush();
    expect(statusText(controls)).toBe('');
  });

  it('shows the half warning only when given', () => {
    setNavigator({});
    const withWarning = createShareControls(URL_UNDER_TEST, { warning: HALF_LINK_WARNING });
    expect(withWarning.querySelector('[data-share-warning]')!.textContent).toBe('Anyone who gets this link gets this half');

    const without = createShareControls(URL_UNDER_TEST);
    expect(without.querySelector('[data-share-warning]')).toBeNull();
  });

  it('QR overlay carries the warning and both buttons', async () => {
    setNavigator({});
    await showQRFullscreen(URL_UNDER_TEST, { warning: HALF_LINK_WARNING });
    const overlay = document.querySelector('[data-qr-overlay]') as HTMLElement;
    expect(overlay.textContent).toContain('Anyone who gets this link gets this half');
    expect(action(overlay, 'share-link').textContent).toBe('Share link');
    expect(action(overlay, 'copy-link').textContent).toBe('Copy link');
  });
});
