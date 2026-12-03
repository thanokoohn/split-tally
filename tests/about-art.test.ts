// @vitest-environment jsdom
/**
 * T19: About pictures. Two original SVG files, offline cache entry, and the About screen markup.
 */

import { describe, it, expect } from 'vitest';
import 'fake-indexeddb/auto';
import kiroweenRaw from '../public/art-kiroween.svg?raw';
import halloweenRaw from '../public/art-halloween.svg?raw';
import swRaw from '../public/sw.js?raw';
import { renderAboutScreen } from '../src/main-v2';

const FILES: Array<{ name: string; raw: string; caption: string }> = [
  { name: 'art-kiroween.svg', raw: kiroweenRaw, caption: 'Kiroween 2026' },
  { name: 'art-halloween.svg', raw: halloweenRaw, caption: "All Hallows' Eve" },
];

describe('About SVG files', () => {
  for (const file of FILES) {
    describe(file.name, () => {
      it('parses as SVG with the wide banner viewBox', () => {
        const doc = new DOMParser().parseFromString(file.raw, 'image/svg+xml');
        expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
        expect(doc.documentElement.localName).toBe('svg');
        expect(doc.documentElement.getAttribute('viewBox')).toBe('0 0 800 360');
      });

      it('is small, ASCII only and carries its caption and a title', () => {
        expect(file.raw.length).toBeLessThan(15 * 1024);
        expect(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(file.raw)).toBe(true);
        const doc = new DOMParser().parseFromString(file.raw, 'image/svg+xml');
        expect(doc.querySelector('title')!.textContent).toBe(file.caption);
        expect(doc.querySelector('text')!.textContent).toBe(file.caption);
      });

      it('has no external references', () => {
        const withoutNamespace = file.raw.replace('xmlns="http://www.w3.org/2000/svg"', '');
        expect(/https?:|\/\//.test(withoutNamespace)).toBe(false);
        expect(/@import|<script|<image|<foreignObject|<style|@font-face/i.test(file.raw)).toBe(false);

        const doc = new DOMParser().parseFromString(file.raw, 'image/svg+xml');
        for (const el of Array.from(doc.getElementsByTagName('*'))) {
          for (const attr of Array.from(el.attributes)) {
            if (attr.localName === 'href') {
              expect(attr.value.startsWith('#'), `${el.localName} ${attr.name}`).toBe(true);
            }
            if (attr.value.includes('url(')) {
              expect(/^url\(#[A-Za-z0-9_-]+\)$/.test(attr.value), `${el.localName} ${attr.name}`).toBe(true);
            }
          }
        }
      });
    });
  }
});

describe('offline cache', () => {
  it('the service worker caches both pictures', () => {
    for (const file of FILES) {
      expect(swRaw).toContain(file.name);
    }
  });
});

describe('About screen pictures', () => {
  it('shows the Kiroween banner first and the Halloween banner before the history text', () => {
    const root = document.createElement('div');
    renderAboutScreen(root);

    const imgs = Array.from(root.querySelectorAll('img'));
    expect(imgs).toHaveLength(2);
    expect(imgs[0].getAttribute('src')).toBe('./art-kiroween.svg');
    expect(imgs[1].getAttribute('src')).toBe('./art-halloween.svg');
    for (const img of imgs) {
      expect(img.style.width).toBe('100%');
      expect(img.alt.length).toBeGreaterThan(20);
    }

    const container = root.firstElementChild!;
    expect(container.firstElementChild).toBe(imgs[0]);

    const firstSection = root.querySelector('h2')!;
    expect(
      imgs[1].compareDocumentPosition(firstSection) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(root.textContent).toContain('resurrects the medieval tally stick');
  });
});
