// draw.ts — Deterministic stick geometry and canvas rendering.
// All geometry is derived from the record hash; renderStick contains no logic.

import { hashRecord } from './crypto';
import { calcNotches } from './notches';
import type { TallyRecord } from './record';

// ── Types ──────────────────────────────────────────────────────────────────

export interface GrainLine {
  y:          number;   // 0–1 fractional position within stick height
  amplitude:  number;   // px
  wavelength: number;   // px
  opacity:    number;
}

export interface Notch {
  x:            number;   // px from left, in STICK_WIDTH coordinate space
  width:         number;   // px
  depth:         number;   // px
  denomination:  1000 | 100 | 20 | 1;
}

export interface StickGeometry {
  seed:        Uint8Array;
  grainLines:  GrainLine[];
  notches:     Notch[];          // identical on both halves
  splitPath:   number[];         // 100 y-offsets relative to stick centre (px, STICK_HEIGHT coords)
  barkJitter:  number[];         // 60 y-offsets for bark edge waviness, top and bottom
  stickWidth:  number;
  stickHeight: number;
}

// ── PRNG — xoshiro128** ────────────────────────────────────────────────────

function rotl32(x: number, k: number): number {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

export function seedPRNG(seed: Uint8Array): () => number {
  const view = new DataView(seed.buffer, seed.byteOffset, Math.min(seed.byteLength, 16));
  let s0 = view.getUint32(0,  true);
  let s1 = view.getUint32(4,  true);
  let s2 = view.getUint32(8,  true);
  let s3 = view.getUint32(12, true);
  if (s0 === 0 && s1 === 0 && s2 === 0 && s3 === 0) s0 = 1;

  return function next(): number {
    const result = Math.imul(rotl32(Math.imul(s1, 5) >>> 0, 7), 9) >>> 0;
    const t = (s1 << 9) >>> 0;
    s2 = (s2 ^ s0) >>> 0;
    s3 = (s3 ^ s1) >>> 0;
    s1 = (s1 ^ s2) >>> 0;
    s0 = (s0 ^ s3) >>> 0;
    s2 = (s2 ^ t)  >>> 0;
    s3 = rotl32(s3, 11);
    return result / 0x1_0000_0000;
  };
}

function rngRange(next: () => number, min: number, max: number): number {
  return min + next() * (max - min);
}

// ── Canonical dimensions ───────────────────────────────────────────────────

export const STICK_WIDTH  = 480;
export const STICK_HEIGHT = 120;

// Notch widths per denomination (Exchequer scale)
const NOTCH_WIDTHS: Record<number, number> = { 1000: 24, 100: 14, 20: 8, 1: 3 };
const NOTCH_DEPTH  = 18;   // V-notch depth into stick from each edge
const NOTCH_GAP    = 3;
const NOTCH_MARGIN = 20;

// ── describeStick ──────────────────────────────────────────────────────────

export async function describeStick(record: TallyRecord): Promise<StickGeometry> {
  const seed = await hashRecord(record);
  const next = seedPRNG(seed);

  // Grain lines
  const lineCount = 12 + Math.floor(next() * 7);
  const grainLines: GrainLine[] = [];
  for (let i = 0; i < lineCount; i++) {
    grainLines.push({
      y:          rngRange(next, 0.08, 0.92),
      amplitude:  rngRange(next, 1.5, 7),
      wavelength: rngRange(next, 40, 130),
      opacity:    rngRange(next, 0.03, 0.10),
    });
  }

  // Notches — with scaling to fit
  const seq = calcNotches(record.amount);
  const denominations: Array<1000 | 100 | 20 | 1> = [
    ...Array<1000>(seq.palms).fill(1000),
    ...Array<100>(seq.thumbs).fill(100),
    ...Array<20>(seq.fingers).fill(20),
    ...Array<1>(seq.barleycorns).fill(1),
  ];

  const availableWidth = STICK_WIDTH - NOTCH_MARGIN * 2;
  const rawSpan =
    denominations.reduce((s, d) => s + NOTCH_WIDTHS[d], 0) +
    Math.max(0, denominations.length - 1) * NOTCH_GAP;
  const scale = rawSpan > availableWidth ? availableWidth / rawSpan : 1;

  const scaledGap = NOTCH_GAP * scale;
  const notches: Notch[] = [];
  let cursorX = NOTCH_MARGIN;
  for (const denom of denominations) {
    const scaledWidth = NOTCH_WIDTHS[denom] * scale;
    const jitter = rngRange(next, -1, 1) * scale;
    notches.push({ x: cursorX + jitter, width: scaledWidth, depth: NOTCH_DEPTH, denomination: denom });
    cursorX += scaledWidth + scaledGap;
  }

  // Split path
  const splitPath: number[] = [];
  for (let i = 0; i < 100; i++) {
    splitPath.push(rngRange(next, -10, 10));
  }

  // Bark edge jitter (60 values, top+bottom share the same array)
  const barkJitter: number[] = [];
  for (let i = 0; i < 60; i++) {
    barkJitter.push(rngRange(next, -1.5, 1.5));
  }

  return { seed, grainLines, notches, splitPath, barkJitter, stickWidth: STICK_WIDTH, stickHeight: STICK_HEIGHT };
}

/**
 * describeStickWithSeed — Generate stick geometry with a custom seed.
 * Used by the v2 adapter to provide a deterministic seed from v2 records.
 */
export function describeStickWithSeed(amount: number, seed: Uint8Array): StickGeometry {
  const next = seedPRNG(seed);

  // Grain lines
  const lineCount = 12 + Math.floor(next() * 7);
  const grainLines: GrainLine[] = [];
  for (let i = 0; i < lineCount; i++) {
    grainLines.push({
      y:          rngRange(next, 0.08, 0.92),
      amplitude:  rngRange(next, 1.5, 7),
      wavelength: rngRange(next, 40, 130),
      opacity:    rngRange(next, 0.03, 0.10),
    });
  }

  // Notches — with scaling to fit
  const seq = calcNotches(amount);
  const denominations: Array<1000 | 100 | 20 | 1> = [
    ...Array<1000>(seq.palms).fill(1000),
    ...Array<100>(seq.thumbs).fill(100),
    ...Array<20>(seq.fingers).fill(20),
    ...Array<1>(seq.barleycorns).fill(1),
  ];

  const availableWidth = STICK_WIDTH - NOTCH_MARGIN * 2;
  const rawSpan =
    denominations.reduce((s, d) => s + NOTCH_WIDTHS[d], 0) +
    Math.max(0, denominations.length - 1) * NOTCH_GAP;
  const scale = rawSpan > availableWidth ? availableWidth / rawSpan : 1;

  const scaledGap = NOTCH_GAP * scale;
  const notches: Notch[] = [];
  let cursorX = NOTCH_MARGIN;
  for (const denom of denominations) {
    const scaledWidth = NOTCH_WIDTHS[denom] * scale;
    const jitter = rngRange(next, -1, 1) * scale;
    notches.push({ x: cursorX + jitter, width: scaledWidth, depth: NOTCH_DEPTH, denomination: denom });
    cursorX += scaledWidth + scaledGap;
  }

  // Split path
  const splitPath: number[] = [];
  for (let i = 0; i < 100; i++) {
    splitPath.push(rngRange(next, -10, 10));
  }

  // Bark edge jitter (60 values, top+bottom share the same array)
  const barkJitter: number[] = [];
  for (let i = 0; i < 60; i++) {
    barkJitter.push(rngRange(next, -1.5, 1.5));
  }

  return { seed, grainLines, notches, splitPath, barkJitter, stickWidth: STICK_WIDTH, stickHeight: STICK_HEIGHT };
}

// ── renderStick ────────────────────────────────────────────────────────────

/**
 * Paint geometry onto a canvas. Contains NO logic.
 *
 * role "full"  → entire stick with dashed split guide
 * role "stock" → top half, transparent below the jagged split edge
 * role "foil"  → bottom half, transparent above the jagged split edge
 *
 * Canvas should be 480×120 for both halves so the two transparent images
 * overlap perfectly when stacked.
 */
export function renderStick(
  canvas: HTMLCanvasElement,
  geometry: StickGeometry,
  role: 'full' | 'stock' | 'foil'
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  const sx = W / geometry.stickWidth;
  const sy = H / geometry.stickHeight;

  // Keep a typed non-null alias for use inside nested functions
  const c = ctx;

  // ── Split path helpers ──────────────────────────────────────────
  const segCount = geometry.splitPath.length;
  const segW     = W / segCount;
  const splitCY  = H / 2;
  const spY = (i: number) => splitCY + geometry.splitPath[i] * sy;

  // ── Clip path for half roles ────────────────────────────────────
  const halfPath = new Path2D();
  if (role === 'stock') {
    halfPath.moveTo(0, 0);
    halfPath.lineTo(W, 0);
    halfPath.lineTo(W, spY(segCount - 1));
    for (let i = segCount - 1; i >= 0; i--) halfPath.lineTo(i * segW, spY(i));
    halfPath.closePath();
  } else if (role === 'foil') {
    halfPath.moveTo(0, spY(0));
    for (let i = 0; i < segCount; i++) halfPath.lineTo(i * segW, spY(i));
    halfPath.lineTo(W, spY(segCount - 1));
    halfPath.lineTo(W, H);
    halfPath.lineTo(0, H);
    halfPath.closePath();
  }

  if (role !== 'full') { ctx.save(); ctx.clip(halfPath); }

  // ── Cylinder shading: hazel wood ────────────────────────────────
  // The stick is a cylinder; we simulate it with a horizontal radial gradient
  // giving a highlight down the middle and darker bark at the top and bottom edges.

  // Base wood colour: warm hazel
  const cylGrad = ctx.createLinearGradient(0, 0, 0, H);
  cylGrad.addColorStop(0,    '#3a1c06');   // dark bark top
  cylGrad.addColorStop(0.08, '#7a3a0e');   // bark-to-sapwood
  cylGrad.addColorStop(0.22, '#b06030');   // sapwood
  cylGrad.addColorStop(0.42, '#d4904a');   // mid-highlight
  cylGrad.addColorStop(0.50, '#e8b060');   // brightest point (top of cylinder)
  cylGrad.addColorStop(0.62, '#c07838');   // receding
  cylGrad.addColorStop(0.80, '#7a3a0e');   // lower sapwood
  cylGrad.addColorStop(0.92, '#4a1e08');   // bark
  cylGrad.addColorStop(1,    '#2a0e02');   // dark bottom
  ctx.fillStyle = cylGrad;
  ctx.fillRect(0, 0, W, H);

  // ── Bark edge texture (top and bottom bands) ────────────────────
  const barkH = Math.round(H * 0.09);  // height of visible bark at each edge
  const bjCount = geometry.barkJitter.length;

  function drawBarkBand(edgeY: number, dir: 1 | -1): void {
    c.save();
    c.fillStyle = dir === 1 ? '#2a0e04' : '#1a0a02';
    c.beginPath();
    c.moveTo(0, edgeY);
    for (let i = 0; i <= bjCount; i++) {
      const x = (i / bjCount) * W;
      const jitter = i < bjCount ? geometry.barkJitter[i] * sy * 2 : 0;
      c.lineTo(x, edgeY + jitter);
    }
    if (dir === 1) { c.lineTo(W, 0); c.lineTo(0, 0); }
    else           { c.lineTo(W, H); c.lineTo(0, H); }
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(10,4,0,0.35)';
    c.lineWidth = 1;
    for (let i = 0; i < bjCount; i += 3) {
      const x  = (i / bjCount) * W + Math.random() * (W / bjCount);
      const y0 = edgeY;
      const len = 2 + Math.abs(geometry.barkJitter[i]) * 3;
      c.beginPath();
      c.moveTo(x, y0);
      c.lineTo(x + 1, y0 + dir * len);
      c.stroke();
    }
    c.restore();
  }

  drawBarkBand(barkH, 1);                // top bark
  drawBarkBand(H - barkH, -1);           // bottom bark

  // ── End grain circles at left and right ends ────────────────────
  // Small ellipses suggesting a cut end of a branch
  function drawEndGrain(cx: number): void {
    const ry = H * 0.5;
    const rx = W * 0.016;
    for (let ring = 3; ring >= 0; ring--) {
      const f   = ring / 3;
      const col = `hsl(25,${40 + ring * 8}%,${12 + ring * 10}%)`;
      c.save();
      c.strokeStyle = col;
      c.lineWidth   = 1.2 - ring * 0.2;
      c.beginPath();
      c.ellipse(cx, H * 0.5, rx * (1 - f * 0.4), ry * (0.85 - f * 0.2), 0, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }
    c.save();
    c.fillStyle = '#1a0802';
    c.beginPath();
    c.ellipse(cx, H * 0.5, rx * 0.15, ry * 0.08, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
  drawEndGrain(W * 0.012);
  drawEndGrain(W * 0.988);

  // ── Grain lines ─────────────────────────────────────────────────
  ctx.save();
  for (const grain of geometry.grainLines) {
    const lineY = grain.y * H;
    ctx.strokeStyle = `rgba(60,25,5,${grain.opacity})`;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 2) {
      const y = lineY + grain.amplitude * Math.sin((x / (grain.wavelength * sx)) * Math.PI * 2);
      x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();

  // ── Notches — V-shaped cuts, identical on both halves ───────────
  ctx.save();
  for (const notch of geometry.notches) {
    const nx = notch.x * sx;
    const nw = notch.width * sx;
    const nd = notch.depth * sy;
    const half = nw / 2;

    // Top notch: V opens downward
    ctx.beginPath();
    ctx.moveTo(nx,          0);
    ctx.lineTo(nx + half,   nd);
    ctx.lineTo(nx + nw,     0);
    ctx.closePath();
    ctx.fillStyle = '#160800';
    ctx.fill();
    // Left face highlight
    ctx.strokeStyle = 'rgba(220,140,40,0.5)';
    ctx.lineWidth   = 0.8;
    ctx.beginPath(); ctx.moveTo(nx, 0); ctx.lineTo(nx + half, nd); ctx.stroke();
    // Right face shadow
    ctx.strokeStyle = 'rgba(10,4,0,0.6)';
    ctx.beginPath(); ctx.moveTo(nx + half, nd); ctx.lineTo(nx + nw, 0); ctx.stroke();

    // Bottom notch: V opens upward
    ctx.beginPath();
    ctx.moveTo(nx,          H);
    ctx.lineTo(nx + half,   H - nd);
    ctx.lineTo(nx + nw,     H);
    ctx.closePath();
    ctx.fillStyle = '#160800';
    ctx.fill();
    ctx.strokeStyle = 'rgba(220,140,40,0.5)';
    ctx.lineWidth   = 0.8;
    ctx.beginPath(); ctx.moveTo(nx, H); ctx.lineTo(nx + half, H - nd); ctx.stroke();
    ctx.strokeStyle = 'rgba(10,4,0,0.6)';
    ctx.beginPath(); ctx.moveTo(nx + half, H - nd); ctx.lineTo(nx + nw, H); ctx.stroke();
  }
  ctx.restore();

  // ── Specular highlight (top-centre horizontal stripe) ───────────
  const specGrad = ctx.createLinearGradient(0, H * 0.3, 0, H * 0.6);
  specGrad.addColorStop(0,   'rgba(255,240,200,0.12)');
  specGrad.addColorStop(0.4, 'rgba(255,240,200,0.07)');
  specGrad.addColorStop(1,   'rgba(0,0,0,0)');
  ctx.fillStyle = specGrad;
  ctx.fillRect(0, H * 0.3, W, H * 0.3);

  // ── Split edge treatment ─────────────────────────────────────────
  if (role === 'full') {
    ctx.save();
    ctx.strokeStyle = 'rgba(60,30,5,0.5)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    for (let i = 0; i < segCount; i++) {
      const x = i * segW; const y = spY(i);
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.lineTo(W, spY(segCount - 1));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  } else {
    // Jagged exposed split edge — dark line + light splinter highlight
    ctx.save();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(25,10,2,0.95)';
    ctx.beginPath();
    ctx.moveTo(0, spY(0));
    for (let i = 0; i < segCount; i++) ctx.lineTo(i * segW, spY(i));
    ctx.lineTo(W, spY(segCount - 1));
    ctx.stroke();

    ctx.lineWidth = 0.8;
    ctx.strokeStyle = 'rgba(220,160,60,0.4)';
    ctx.beginPath();
    ctx.moveTo(0, spY(0) - 1);
    for (let i = 0; i < segCount; i++) ctx.lineTo(i * segW, spY(i) - 1);
    ctx.lineTo(W, spY(segCount - 1) - 1);
    ctx.stroke();

    // Shadow gradient along the torn edge
    const isStock = role === 'stock';
    const shadowGrad = ctx.createLinearGradient(0, splitCY - 14 * sy, 0, splitCY + 14 * sy);
    if (isStock) {
      shadowGrad.addColorStop(0, 'rgba(0,0,0,0)');
      shadowGrad.addColorStop(1, 'rgba(0,0,0,0.30)');
    } else {
      shadowGrad.addColorStop(0, 'rgba(0,0,0,0.30)');
      shadowGrad.addColorStop(1, 'rgba(0,0,0,0)');
    }
    ctx.fillStyle = shadowGrad;
    ctx.fill(halfPath);
    ctx.restore();
  }

  if (role !== 'full') ctx.restore(); // restore clip
}
