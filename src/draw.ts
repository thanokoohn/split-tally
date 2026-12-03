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

// Notch widths per denomination (Exchequer scale) - increased for visibility
const NOTCH_WIDTHS: Record<number, number> = { 1000: 32, 100: 20, 20: 12, 1: 7 };
const NOTCH_DEPTH  = 28;   // V-notch depth into stick from each edge (increased)
const NOTCH_GAP    = 6;    // Increased gap between notches
const NOTCH_MARGIN = 30;   // Smaller margins to spread notches across stick
const GROUP_GAP    = 14;
const MAX_SPREAD   = 30;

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
  // A wider gap wherever the denomination changes, so the groups can be counted
  const groupBreaks = denominations.filter((d, i) => i > 0 && d !== denominations[i - 1]).length;
  const rawSpan =
    denominations.reduce((s, d) => s + NOTCH_WIDTHS[d], 0) +
    Math.max(0, denominations.length - 1) * NOTCH_GAP +
    groupBreaks * GROUP_GAP;
  const scale = rawSpan > availableWidth ? availableWidth / rawSpan : 1;

  // Spread small amounts along the stick instead of bunching them at one end
  const spare = availableWidth * 0.9 - rawSpan * scale;
  const spread = denominations.length > 1
    ? Math.min(MAX_SPREAD, Math.max(0, spare / (denominations.length - 1)))
    : 0;

  const notches: Notch[] = [];
  let cursorX = NOTCH_MARGIN;
  denominations.forEach((denom, i) => {
    if (i > 0 && denom !== denominations[i - 1]) cursorX += GROUP_GAP * scale;
    const scaledWidth = NOTCH_WIDTHS[denom] * scale;
    const jitter = rngRange(next, -1, 1) * scale;
    notches.push({ x: cursorX + jitter, width: scaledWidth, depth: NOTCH_DEPTH, denomination: denom });
    cursorX += scaledWidth + NOTCH_GAP * scale + spread;
  });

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
 * material:
 *  - 'hazel' (default): medieval wood tally
 *  - 'glass': translucent, cold, hard-edged
 *  - 'ghost': ethereal, faint, spectral
 *
 * Canvas should be 480×120 for both halves so the two transparent images
 * overlap perfectly when stacked.
 */
export function renderStick(
  canvas: HTMLCanvasElement,
  geometry: StickGeometry,
  role: 'full' | 'stock' | 'foil',
  material: 'hazel' | 'glass' | 'ghost' = 'hazel'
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

  // ── Material palette ────────────────────────────────────────────
  type Palette = {
    cylStops:    Array<{ pos: number; color: string }>;
    barkTop:     string;
    barkBottom:  string;
    barkLine:    string;
    endGrain:    (ring: number) => { stroke: string; alpha: number };
    grainLine:   (opacity: number) => string;
    notchFill:   string;
    notchLight:  string;
    notchDark:   string;
    specular:    { light: string; mid: string };
    splitDash:   string;
    splitMain:   string;
    splitLight:  string;
    splitDark:   string;
    splitDarkSoft?: string; // outer fibre line, if fainter than the middle one
    shadowAlpha: number;
    glow?:       string;   // shadow colour for notches and split edge (absent for hazel)
    scanLines?:  boolean;  // thin horizontal scan lines (ghost)
  };

  const palettes: Record<'hazel' | 'glass' | 'ghost', Palette> = {
    hazel: {
      cylStops: [
        { pos: 0,    color: '#4a2410' },
        { pos: 0.10, color: '#8a5020' },
        { pos: 0.25, color: '#c07838' },
        { pos: 0.45, color: '#d89050' },
        { pos: 0.55, color: '#d89050' },
        { pos: 0.75, color: '#c07838' },
        { pos: 0.90, color: '#8a5020' },
        { pos: 1,    color: '#4a2410' },
      ],
      barkTop:     '#3a1c08',
      barkBottom:  '#2a1404',
      barkLine:    'rgba(20,10,2,0.3)',
      endGrain:    (ring) => ({ stroke: `hsl(30,${35 + ring * 6}%,${18 + ring * 8}%)`, alpha: 0.6 }),
      grainLine:   (opacity) => `rgba(60,25,5,${opacity})`,
      notchFill:   '#0a0400',
      notchLight:  'rgba(240,160,60,0.7)',
      notchDark:   'rgba(5,2,0,0.9)',
      specular:    { light: 'rgba(255,240,200,0.12)', mid: 'rgba(255,240,200,0.07)' },
      splitDash:   'rgba(80,40,10,0.5)',
      splitMain:   'rgba(30,12,2,0.95)',
      splitLight:  'rgba(240,180,80,0.25)',
      splitDark:   'rgba(15,6,0,0.5)',
      splitDarkSoft: 'rgba(15,6,0,0.25)',
      shadowAlpha: 0.30,
    },
    // Black phone glass; notches and split edge glow jack-o'-lantern orange.
    glass: {
      cylStops: [
        { pos: 0,    color: '#030407' },
        { pos: 0.10, color: '#080a10' },
        { pos: 0.25, color: '#0f121a' },
        { pos: 0.45, color: '#161a24' },
        { pos: 0.55, color: '#161a24' },
        { pos: 0.75, color: '#0f121a' },
        { pos: 0.90, color: '#080a10' },
        { pos: 1,    color: '#030407' },
      ],
      barkTop:     '#020305',
      barkBottom:  '#020305',
      barkLine:    'rgba(255,255,255,0.04)',
      endGrain:    (ring) => ({ stroke: `hsl(25,90%,${28 + ring * 6}%)`, alpha: 0.35 }),
      grainLine:   (opacity) => `rgba(255,255,255,${opacity * 0.25})`,
      notchFill:   '#ff7a14',
      notchLight:  'rgba(255,214,140,0.95)',
      notchDark:   'rgba(190,60,0,0.9)',
      specular:    { light: 'rgba(255,255,255,0.12)', mid: 'rgba(255,255,255,0.05)' },
      splitDash:   'rgba(255,130,30,0.65)',
      splitMain:   'rgba(255,130,30,0.95)',
      splitLight:  'rgba(255,205,130,0.75)',
      splitDark:   'rgba(255,90,0,0.55)',
      shadowAlpha: 0.20,
      glow:        'rgba(255,120,20,0.9)',
    },
    // Translucent stick made of light: pale cyan and violet, soft glow, scan lines.
    ghost: {
      cylStops: [
        { pos: 0,    color: 'rgba(160,130,255,0.30)' },
        { pos: 0.10, color: 'rgba(150,170,255,0.34)' },
        { pos: 0.25, color: 'rgba(150,220,255,0.40)' },
        { pos: 0.45, color: 'rgba(190,245,255,0.46)' },
        { pos: 0.55, color: 'rgba(190,245,255,0.46)' },
        { pos: 0.75, color: 'rgba(150,220,255,0.40)' },
        { pos: 0.90, color: 'rgba(150,170,255,0.34)' },
        { pos: 1,    color: 'rgba(160,130,255,0.30)' },
      ],
      barkTop:     'rgba(170,140,255,0.35)',
      barkBottom:  'rgba(170,140,255,0.35)',
      barkLine:    'rgba(220,235,255,0.15)',
      endGrain:    (ring) => ({ stroke: `hsl(270,${60 + ring * 8}%,${75 + ring * 5}%)`, alpha: 0.4 }),
      grainLine:   (opacity) => `rgba(210,240,255,${opacity * 0.8})`,
      notchFill:   'rgba(110,70,220,0.55)',
      notchLight:  'rgba(190,250,255,0.95)',
      notchDark:   'rgba(180,150,255,0.8)',
      specular:    { light: 'rgba(255,255,255,0.18)', mid: 'rgba(255,255,255,0.08)' },
      splitDash:   'rgba(190,240,255,0.55)',
      splitMain:   'rgba(200,245,255,0.9)',
      splitLight:  'rgba(220,255,255,0.7)',
      splitDark:   'rgba(180,140,255,0.6)',
      shadowAlpha: 0.10,
      glow:        'rgba(150,235,255,0.85)',
      scanLines:   true,
    },
  };

  const pal = palettes[material];

  // ── Cylinder shading ────────────────────────────────────────────
  const cylGrad = ctx.createLinearGradient(0, 0, 0, H);
  for (const stop of pal.cylStops) {
    cylGrad.addColorStop(stop.pos, stop.color);
  }
  ctx.fillStyle = cylGrad;
  ctx.fillRect(0, 0, W, H);

  // ── Bark edge texture (top and bottom bands) ────────────────────
  const barkH = Math.round(H * 0.07);  // thinner bark bands (less tube-like)
  const bjCount = geometry.barkJitter.length;

  function drawBarkBand(edgeY: number, dir: 1 | -1): void {
    c.save();
    c.fillStyle = dir === 1 ? pal.barkTop : pal.barkBottom;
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
    // Fewer bark texture lines
    c.strokeStyle = pal.barkLine;
    c.lineWidth = 0.8;
    const barkLineSpacing = 4;
    for (let i = 0; i < bjCount; i += barkLineSpacing) {
      const idx = Math.min(i, bjCount - 1);
      const x  = (i / bjCount) * W + (geometry.barkJitter[idx] * 0.5);
      const y0 = edgeY;
      const len = 2 + Math.abs(geometry.barkJitter[idx]) * 2;
      c.beginPath();
      c.moveTo(x, y0);
      c.lineTo(x + 0.5, y0 + dir * len);
      c.stroke();
    }
    c.restore();
  }

  drawBarkBand(barkH, 1);                // top bark
  drawBarkBand(H - barkH, -1);           // bottom bark

  // ── End grain circles at left and right ends ────────────────────
  // Subtle end grain (less prominent to reduce tube appearance)
  function drawEndGrain(cx: number): void {
    const ry = H * 0.4;
    const rx = W * 0.012;
    for (let ring = 2; ring >= 0; ring--) {
      const f   = ring / 2;
      const { stroke: col, alpha } = pal.endGrain(ring);
      c.save();
      c.strokeStyle = col;
      c.lineWidth   = 0.8;
      c.globalAlpha = alpha;
      c.beginPath();
      c.ellipse(cx, H * 0.5, rx * (1 - f * 0.3), ry * (0.80 - f * 0.15), 0, 0, Math.PI * 2);
      c.stroke();
      c.restore();
    }
  }
  drawEndGrain(W * 0.015);
  drawEndGrain(W * 0.985);

  // ── Grain lines ─────────────────────────────────────────────────
  ctx.save();
  for (const grain of geometry.grainLines) {
    const lineY = grain.y * H;
    ctx.strokeStyle = pal.grainLine(grain.opacity);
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
  // Higher contrast, clearly visible
  ctx.save();
  if (pal.glow) { ctx.shadowColor = pal.glow; ctx.shadowBlur = 8; }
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
    ctx.fillStyle = pal.notchFill;
    ctx.fill();
    // Left face highlight (brighter)
    ctx.strokeStyle = pal.notchLight;
    ctx.lineWidth   = 1.2;
    ctx.beginPath(); ctx.moveTo(nx, 0); ctx.lineTo(nx + half, nd); ctx.stroke();
    // Right face shadow (deeper)
    ctx.strokeStyle = pal.notchDark;
    ctx.lineWidth   = 1.2;
    ctx.beginPath(); ctx.moveTo(nx + half, nd); ctx.lineTo(nx + nw, 0); ctx.stroke();

    // Bottom notch: V opens upward
    ctx.beginPath();
    ctx.moveTo(nx,          H);
    ctx.lineTo(nx + half,   H - nd);
    ctx.lineTo(nx + nw,     H);
    ctx.closePath();
    ctx.fillStyle = pal.notchFill;
    ctx.fill();
    ctx.strokeStyle = pal.notchLight;
    ctx.lineWidth   = 1.2;
    ctx.beginPath(); ctx.moveTo(nx, H); ctx.lineTo(nx + half, H - nd); ctx.stroke();
    ctx.strokeStyle = pal.notchDark;
    ctx.lineWidth   = 1.2;
    ctx.beginPath(); ctx.moveTo(nx + half, H - nd); ctx.lineTo(nx + nw, H); ctx.stroke();
  }
  ctx.restore();

  // ── Specular highlight (top-centre horizontal stripe) ───────────
  const specGrad = ctx.createLinearGradient(0, H * 0.3, 0, H * 0.6);
  specGrad.addColorStop(0,   pal.specular.light);
  specGrad.addColorStop(0.4, pal.specular.mid);
  specGrad.addColorStop(1,   'rgba(0,0,0,0)');
  ctx.fillStyle = specGrad;
  ctx.fillRect(0, H * 0.3, W, H * 0.3);

  // ── Scan lines (ghost only) ─────────────────────────────────────
  if (pal.scanLines) {
    ctx.save();
    ctx.fillStyle = 'rgba(210,240,255,0.12)';
    for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1);
    ctx.restore();
  }

  // ── Split edge treatment ─────────────────────────────────────────
  if (role === 'full') {
    ctx.save();
    if (pal.glow) { ctx.shadowColor = pal.glow; ctx.shadowBlur = 8; }
    ctx.strokeStyle = pal.splitDash;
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
    // Torn wood fiber appearance — multiple fine lines
    ctx.save();
    if (pal.glow) { ctx.shadowColor = pal.glow; ctx.shadowBlur = 8; }
    
    // Main dark split line
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = pal.splitMain;
    ctx.beginPath();
    ctx.moveTo(0, spY(0));
    for (let i = 0; i < segCount; i++) ctx.lineTo(i * segW, spY(i));
    ctx.lineTo(W, spY(segCount - 1));
    ctx.stroke();

    // Wood fiber strands (multiple light/dark lines)
    for (let pass = 0; pass < 3; pass++) {
      const offset = pass - 1;  // -1, 0, 1
      ctx.lineWidth = 0.6;
      ctx.strokeStyle = offset < 0 ? pal.splitLight : offset > 0 ? (pal.splitDarkSoft ?? pal.splitDark) : pal.splitDark;
      ctx.beginPath();
      ctx.moveTo(0, spY(0) + offset);
      for (let i = 0; i < segCount; i++) {
        const y = spY(i) + offset;
        // Add micro-jaggedness to simulate torn fibers
        const fiberJag = (i % 2 === 0 ? 0.3 : -0.3) * offset;
        ctx.lineTo(i * segW, y + fiberJag);
      }
      ctx.lineTo(W, spY(segCount - 1) + offset);
      ctx.stroke();
    }

    // Shadow gradient along the torn edge
    if (pal.glow) ctx.shadowBlur = 0;
    const isStock = role === 'stock';
    const shadowGrad = ctx.createLinearGradient(0, splitCY - 14 * sy, 0, splitCY + 14 * sy);
    if (isStock) {
      shadowGrad.addColorStop(0, 'rgba(0,0,0,0)');
      shadowGrad.addColorStop(1, `rgba(0,0,0,${pal.shadowAlpha})`);
    } else {
      shadowGrad.addColorStop(0, `rgba(0,0,0,${pal.shadowAlpha})`);
      shadowGrad.addColorStop(1, 'rgba(0,0,0,0)');
    }
    ctx.fillStyle = shadowGrad;
    ctx.fill(halfPath);
    ctx.restore();
  }

  if (role !== 'full') ctx.restore(); // restore clip
}
