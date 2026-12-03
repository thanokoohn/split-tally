import { describe, it, expect } from 'vitest';
import manifestRaw from '../public/manifest.webmanifest?raw';
import swRaw from '../public/sw.js?raw';
import iconRaw from '../public/icon.svg?raw';

interface Manifest {
  name: string;
  start_url: string;
  scope: string;
  display: string;
  icons: Array<{ src: string; type: string; sizes: string }>;
}

describe('web app manifest', () => {
  const manifest = JSON.parse(manifestRaw) as Manifest;

  it('parses and has a name and display mode', () => {
    expect(manifest.name).toBe('Split Tally');
    expect(manifest.display).toBe('standalone');
  });

  it('uses a relative start_url and scope', () => {
    for (const value of [manifest.start_url, manifest.scope]) {
      expect(typeof value).toBe('string');
      expect(value.startsWith('/')).toBe(false);
      expect(/^[a-z][a-z0-9+.-]*:/i.test(value)).toBe(false);
    }
    // Resolved under a sub-path, both stay inside it.
    const base = 'https://example.org/split-tally/index.html';
    expect(new URL(manifest.start_url, base).pathname.startsWith('/split-tally/')).toBe(true);
    expect(new URL(manifest.scope, base).pathname).toBe('/split-tally/');
  });

  it('points icons at relative paths and ships an SVG icon', () => {
    expect(manifest.icons.length).toBeGreaterThan(0);
    for (const icon of manifest.icons) {
      expect(icon.src.startsWith('/')).toBe(false);
      expect(icon.type).toBe('image/svg+xml');
    }
    expect(iconRaw).toContain('<svg');
  });
});

describe('service worker source', () => {
  it('uses no root-absolute URL string literals', () => {
    expect(/['"]\/[A-Za-z]/.test(swRaw)).toBe(false);
  });

  it('only handles same-origin GET requests', () => {
    expect(swRaw).toContain("request.method !== 'GET'");
    expect(swRaw).toContain('url.origin !== self.location.origin');
  });
});
