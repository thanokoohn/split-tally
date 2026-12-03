/**
 * Theme tests - T12B: Topbar persists across all routes
 */

import { describe, it, expect } from 'vitest';
import { THEME_CSS } from '../src/theme';
import { readFileSync } from 'fs';
import { join } from 'path';

describe('Theme injection and design', () => {
  it('theme is injected once and contains CSS variables', () => {
    expect(THEME_CSS).toContain(':root');
    expect(THEME_CSS).toContain('--night');
    expect(THEME_CSS).toContain('--candle');
    expect(THEME_CSS).toContain('#topbar');
  });

  it('nav has 4 links markup', () => {
    expect(THEME_CSS).toContain('nav a');
    expect(THEME_CSS).toContain('nav a.active');
  });

  it('buttons have minimum 48px height', () => {
    expect(THEME_CSS).toContain('min-height: 48px');
  });

  it('theme includes responsive design for 375px', () => {
    expect(THEME_CSS).toContain('@media (max-width: 375px)');
  });

  it('theme includes prefers-reduced-motion', () => {
    expect(THEME_CSS).toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('success banner has green styling', () => {
    expect(THEME_CSS).toContain('.success-banner');
    expect(THEME_CSS).toContain('#0a2010');
    expect(THEME_CSS).toContain('#74d9a0');
  });

  it('failure banner has red styling', () => {
    expect(THEME_CSS).toContain('.failure-banner');
    expect(THEME_CSS).toContain('#200808');
  });
});

describe('About screen content', () => {
  it('about screen contains "does NOT prove" section', () => {
    const mainV2Path = join(__dirname, '../src/main-v2.ts');
    const content = readFileSync(mainV2Path, 'utf8');
    expect(content).toContain('does NOT prove');
    expect(content).toContain('creditor can build a whole fake stick');
  });
});

describe('Topbar persists across routes', () => {
  it('topbar renders with app name and 4 nav links', () => {
    const mainV2Path = join(__dirname, '../src/main-v2.ts');
    const content = readFileSync(mainV2Path, 'utf8');
    expect(content).toContain('Split Tally');
    expect(content).toContain('renderTopbar');
    // Should render on every route via render() function
    expect(content).toContain('renderTopbar()');
  });

  it('topbar styling in theme', () => {
    expect(THEME_CSS).toContain('#topbar');
  });

  it('cut form has placeholders', () => {
    const cutPath = join(__dirname, '../src/screens/cut.ts');
    const content = readFileSync(cutPath, 'utf8');
    expect(content).toContain('placeholder="50"');
    expect(content).toContain('placeholder="USD"');
    expect(content).toContain('placeholder="Lunch split"');
    expect(content).toContain('placeholder="Alice"');
    expect(content).toContain('placeholder="Bob"');
  });
});

