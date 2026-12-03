/**
 * Notch layout test - T14
 * Verify notches are readable and spread across the stick
 */

import { describe, it, expect } from 'vitest';
import { describeStickWithSeed } from '../src/draw';

describe('Notch layout readability', () => {
  it('notches for amount 50 span more than half of stick width', () => {
    // Use a deterministic seed
    const seed = new Uint8Array(32);
    for (let i = 0; i < 32; i++) seed[i] = i;

    const geometry = describeStickWithSeed(50, seed);

    // Find leftmost and rightmost notch positions
    let minX = Infinity;
    let maxX = -Infinity;
    for (const notch of geometry.notches) {
      const leftEdge = notch.x;
      const rightEdge = notch.x + notch.width;
      minX = Math.min(minX, leftEdge);
      maxX = Math.max(maxX, rightEdge);
    }

    const span = maxX - minX;
    const stickWidth = geometry.stickWidth;
    
    // Notches should span more than half of the stick
    expect(span).toBeGreaterThan(stickWidth / 2);

    // Verify notches are within stick bounds
    expect(minX).toBeGreaterThanOrEqual(0);
    expect(maxX).toBeLessThanOrEqual(stickWidth);
  });

  it('notches for amount 9999 fit inside stick width', () => {
    const seed = new Uint8Array(32);
    for (let i = 0; i < 32; i++) seed[i] = i * 2;

    const geometry = describeStickWithSeed(9999, seed);

    // All notches must fit inside the stick
    for (const notch of geometry.notches) {
      const leftEdge = notch.x;
      const rightEdge = notch.x + notch.width;
      
      expect(leftEdge).toBeGreaterThanOrEqual(0);
      expect(rightEdge).toBeLessThanOrEqual(geometry.stickWidth);
    }

    // Check that notches were scaled to fit
    const hasNotches = geometry.notches.length > 0;
    expect(hasNotches).toBe(true);
  });

  it('notches maintain size order: 1000 > 100 > 20 > 1', () => {
    const seed = new Uint8Array(32);
    for (let i = 0; i < 32; i++) seed[i] = 42 + i;

    // Amount with all denominations: 1234
    const geometry = describeStickWithSeed(1234, seed);

    const widthsByDenom: Record<number, number[]> = {
      1000: [],
      100: [],
      20: [],
      1: [],
    };

    for (const notch of geometry.notches) {
      widthsByDenom[notch.denomination].push(notch.width);
    }

    // Check that larger denominations have larger widths
    if (widthsByDenom[1000].length > 0 && widthsByDenom[100].length > 0) {
      expect(widthsByDenom[1000][0]).toBeGreaterThan(widthsByDenom[100][0]);
    }
    if (widthsByDenom[100].length > 0 && widthsByDenom[20].length > 0) {
      expect(widthsByDenom[100][0]).toBeGreaterThan(widthsByDenom[20][0]);
    }
    if (widthsByDenom[20].length > 0 && widthsByDenom[1].length > 0) {
      expect(widthsByDenom[20][0]).toBeGreaterThan(widthsByDenom[1][0]);
    }
  });
});
