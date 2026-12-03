/**
 * Stick effects (T20): the stick cracks apart, the halves snap together or bump and
 * recoil, the SETTLED stamp slams down. Sounds are synthesized with WebAudio (no files).
 *
 * Rules every effect follows:
 * - The picture that remains after an effect is exactly the picture that was there before:
 *   inline styles are restored and temporary overlays are removed.
 * - prefers-reduced-motion: nothing moves, the final state is already on screen.
 * - Leaving the screen (hashchange, or the element is removed) cancels the effect. No
 *   timer or frame request stays behind, and nothing throws.
 * - Sounds play only after a user gesture, never when muted, and stay silent when
 *   AudioContext is missing or blocked.
 */

import { renderStick, type StickGeometry } from './draw';

export type FxMaterial = 'hazel' | 'glass' | 'ghost';

export interface FxHandle {
  /** Resolves when the effect has ended, was cancelled, or the screen went away. */
  readonly done: Promise<void>;
  /** True when the effect did not run to its end. */
  readonly cancelled: boolean;
  /** Stop now and put the final picture back. Safe to call any number of times. */
  cancel(): void;
}

/** Two canvases (stock above, foil below) inside a container that holds them. */
export interface FxPair {
  container: HTMLElement;
  stock: HTMLCanvasElement;
  foil: HTMLCanvasElement;
  /** Gives the crack and the seam flash the real split line. Optional. */
  geometry?: StickGeometry;
  material?: FxMaterial;
}

export interface JoinOptions {
  outcome?: 'verified' | 'rejected';
  /** How far apart the halves start, in px. */
  distance?: number;
}

export const SPLIT_MS = 900;
export const JOIN_MS = 700;
export const STAMP_MS = 500;

// -- Mute setting ------------------------------------------------------------

const MUTE_KEY = 'split-tally-muted';
let memoryMuted = false;

/** The saved choice. Falls back to this page visit when storage is unavailable. */
export function isMuted(): boolean {
  try {
    const stored = globalThis.localStorage?.getItem(MUTE_KEY);
    if (stored === '1') return true;
    if (stored === '0') return false;
  } catch {
    // Storage blocked: use the in-memory value.
  }
  return memoryMuted;
}

export function setMuted(muted: boolean): void {
  memoryMuted = muted;
  try {
    globalThis.localStorage?.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // Storage blocked: the choice lasts until the page closes.
  }
}

// -- Sound -------------------------------------------------------------------

type AudioCtor = new () => AudioContext;

let gestureSeen = false;
let audioCtx: AudioContext | null = null;

/** Browsers only allow sound after a tap, click or key press. */
export function noteUserGesture(): void {
  gestureSeen = true;
}

if (typeof document !== 'undefined') {
  for (const type of ['pointerdown', 'touchstart', 'mousedown', 'keydown', 'click']) {
    document.addEventListener(type, noteUserGesture, { capture: true, passive: true });
  }
}

function hasGesture(): boolean {
  if (gestureSeen) return true;
  try {
    const nav = (typeof navigator !== 'undefined' ? navigator : undefined) as unknown as
      | { userActivation?: { hasBeenActive?: boolean } }
      | undefined;
    return nav?.userActivation?.hasBeenActive === true;
  } catch {
    return false;
  }
}

function getAudio(): AudioContext | null {
  if (isMuted() || !hasGesture()) return null;
  try {
    if (!audioCtx) {
      const g = globalThis as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
      const Ctor = g.AudioContext ?? g.webkitAudioContext;
      if (!Ctor) return null;
      audioCtx = new Ctor();
    }
    if (audioCtx.state === 'suspended') {
      Promise.resolve(audioCtx.resume()).catch(() => {
        // Still blocked: stay silent.
      });
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function envelope(ctx: AudioContext, t0: number, peak: number, attack: number, decay: number): GainNode {
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(peak, t0 + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  gain.connect(ctx.destination);
  return gain;
}

function tone(
  ctx: AudioContext, type: OscillatorType, from: number, to: number, t0: number, dur: number, peak: number
): void {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t0);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  const gain = envelope(ctx, t0, peak, 0.005, dur);
  osc.connect(gain);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noise(
  ctx: AudioContext, t0: number, dur: number, peak: number, filterType: BiquadFilterType, freq: number
): void {
  const length = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  const rnd = lcg(12345);
  for (let i = 0; i < length; i++) data[i] = (rnd() * 2 - 1) * (1 - i / length);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.value = freq;
  const gain = envelope(ctx, t0, peak, 0.002, dur);
  source.connect(filter);
  filter.connect(gain);
  source.start(t0);
}

/** Returns true when a sound was scheduled. */
function play(build: (ctx: AudioContext, t0: number) => void): boolean {
  const ctx = getAudio();
  if (!ctx) return false;
  try {
    build(ctx, ctx.currentTime);
    return true;
  } catch {
    return false;
  }
}

/** Dry wood crack: a sharp noise burst and a low knock. */
export function playCrack(): boolean {
  return play((ctx, t) => {
    noise(ctx, t, 0.16, 0.55, 'highpass', 1800);
    noise(ctx, t, 0.32, 0.3, 'bandpass', 700);
    tone(ctx, 'triangle', 190, 60, t, 0.25, 0.4);
  });
}

/** Two halves meeting: a short click and a soft thunk. */
export function playSnap(): boolean {
  return play((ctx, t) => {
    noise(ctx, t, 0.05, 0.5, 'highpass', 2500);
    tone(ctx, 'square', 900, 300, t, 0.06, 0.18);
    tone(ctx, 'sine', 140, 90, t, 0.14, 0.45);
  });
}

/** Rejection: a low, rough double tone. */
export function playBuzz(): boolean {
  return play((ctx, t) => {
    tone(ctx, 'sawtooth', 120, 100, t, 0.28, 0.22);
    tone(ctx, 'square', 126, 104, t, 0.28, 0.12);
  });
}

/** Settled: a struck bell with inharmonic partials. */
export function playBell(): boolean {
  return play((ctx, t) => {
    const partials: Array<[number, number]> = [[1, 0.3], [2, 0.18], [2.76, 0.12], [4.07, 0.08], [5.4, 0.05]];
    partials.forEach(([ratio, peak], i) => {
      const f = 660 * ratio;
      tone(ctx, 'sine', f, f, t, 1.6 / (1 + i * 0.4), peak);
    });
    noise(ctx, t, 0.04, 0.2, 'highpass', 3000);
  });
}

// -- Motion helpers ----------------------------------------------------------

export function prefersReducedMotion(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

interface Vec { x: number; y: number }
interface Rect { left: number; top: number; width: number; height: number }

const ZERO: Vec = { x: 0, y: 0 };

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const easeInQuad = (x: number): number => x * x;
const easeInCubic = (x: number): number => x * x * x;
const easeOutCubic = (x: number): number => 1 - Math.pow(1 - x, 3);
const lerpV = (a: Vec, b: Vec, e: number): Vec => ({ x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e });

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/** requestAnimationFrame with a timer fallback. Returns the cancel function. */
function schedule(cb: (t: number) => void): () => void {
  if (typeof requestAnimationFrame === 'function') {
    const id = requestAnimationFrame(cb);
    return () => {
      try {
        cancelAnimationFrame(id);
      } catch {
        // Nothing to cancel.
      }
    };
  }
  const id = setTimeout(() => cb(nowMs()), 16);
  return () => clearTimeout(id);
}

function instantHandle(): FxHandle {
  return { done: Promise.resolve(), cancelled: false, cancel() { /* nothing is running */ } };
}

const liveHandles = new Set<FxHandle>();

/** Cancel every running effect and put each final picture back. */
export function cancelAllStickFx(): void {
  for (const handle of Array.from(liveHandles)) handle.cancel();
}

if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', cancelAllStickFx);
}

/**
 * True while the node is still in the tree it was in when the effect started.
 * A node that was never attached is judged from its first frame on.
 */
function aliveWatcher(node: Node): () => boolean {
  let root: Node | null = node.isConnected ? node.getRootNode() : null;
  return () => {
    const current = node.getRootNode();
    if (root === null) {
      root = current;
      return true;
    }
    return root === current;
  };
}

/**
 * Run `step(elapsedMs)` once per frame for `duration` ms, then `cleanup()`.
 * A safety timer ends the run if frames stop (hidden tab), so `done` always resolves.
 */
function runTimeline(
  duration: number,
  step: (t: number) => void,
  cleanup: () => void,
  alive: () => boolean
): FxHandle {
  let finished = false;
  let wasCancelled = false;
  let startTime: number | null = null;
  let cancelFrame: (() => void) | null = null;
  let safety: ReturnType<typeof setTimeout> | null = null;
  let resolveDone: () => void = () => {};
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
  });

  const finish = (): void => {
    if (finished) return;
    finished = true;
    if (cancelFrame) cancelFrame();
    cancelFrame = null;
    if (safety !== null) clearTimeout(safety);
    safety = null;
    liveHandles.delete(handle);
    try {
      cleanup();
    } catch {
      // The screen may already be gone.
    }
    resolveDone();
  };

  const handle: FxHandle = {
    done,
    get cancelled() {
      return wasCancelled;
    },
    cancel() {
      if (finished) return;
      wasCancelled = true;
      finish();
    },
  };

  const tick = (now: number): void => {
    cancelFrame = null;
    if (finished) return;
    if (startTime === null) startTime = now;
    if (!alive()) {
      wasCancelled = true;
      finish();
      return;
    }
    const elapsed = Math.max(0, now - startTime);
    try {
      step(Math.min(elapsed, duration));
    } catch {
      wasCancelled = true;
      finish();
      return;
    }
    if (elapsed >= duration) {
      finish();
      return;
    }
    cancelFrame = schedule(tick);
  };

  liveHandles.add(handle);
  safety = setTimeout(finish, duration + 400);
  cancelFrame = schedule(tick);
  return handle;
}

// -- Overlay canvas (crack line, flash, splinters) ---------------------------

const PAD_Y = 36;

interface Overlay {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  /** CSS size of the overlay, including the vertical padding. */
  w: number;
  h: number;
  /** CSS size of the stick the overlay sits on. */
  stickW: number;
  stickH: number;
  dpr: number;
  /** The split line in overlay coordinates. */
  pts: Array<[number, number]>;
}

const FX_COLORS: Record<FxMaterial, { crack: string; glow: string; bits: string[] }> = {
  hazel: { crack: '#fff3c4', glow: 'rgba(255,200,90,0.9)', bits: ['#c07838', '#8a5020', '#d89050', '#4a2410'] },
  glass: { crack: '#ffe0b0', glow: 'rgba(255,120,20,0.95)', bits: ['#ff7a14', '#ffd6a0', '#ffb060', '#ff5a00'] },
  ghost: { crack: '#e8ffff', glow: 'rgba(150,235,255,0.95)', bits: ['#bff6ff', '#c8b0ff', '#e8ffff', '#9ad8ff'] },
};

function crackPoints(w: number, h: number, geometry?: StickGeometry): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const cy = PAD_Y + h / 2;
  if (geometry && geometry.splitPath.length > 1) {
    const n = geometry.splitPath.length;
    const sy = h / geometry.stickHeight;
    for (let i = 0; i < n; i++) pts.push([(i / n) * w, cy + geometry.splitPath[i] * sy]);
    pts.push([w, pts[n - 1][1]]);
    return pts;
  }
  const rnd = lcg(7);
  const n = 24;
  for (let i = 0; i <= n; i++) pts.push([(i / n) * w, cy + (rnd() - 0.5) * 8 * (h / 120)]);
  return pts;
}

function createOverlay(container: HTMLElement, rect: Rect, at: Vec, geometry?: StickGeometry): Overlay {
  const canvas = document.createElement('canvas');
  const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
  const w = Math.max(0, rect.width);
  const stickH = Math.max(0, rect.height);
  const h = stickH + 2 * PAD_Y;
  canvas.width = Math.max(1, Math.round(w * dpr));
  canvas.height = Math.max(1, Math.round(h * dpr));
  canvas.setAttribute('data-stick-fx', '');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText =
    `position: absolute; left: ${(rect.left + at.x).toFixed(1)}px; top: ${(rect.top + at.y - PAD_Y).toFixed(1)}px; ` +
    `width: ${w.toFixed(1)}px; height: ${h.toFixed(1)}px; pointer-events: none; z-index: 5;`;
  container.appendChild(canvas);
  return { canvas, ctx: canvas.getContext('2d'), w, h, stickW: w, stickH, dpr, pts: crackPoints(w, stickH, geometry) };
}

/** Clear the overlay and return its context, or null when there is nothing to draw on. */
function beginDraw(o: Overlay): CanvasRenderingContext2D | null {
  const ctx = o.ctx;
  if (!ctx) return null;
  ctx.setTransform(o.dpr, 0, 0, o.dpr, 0, 0);
  ctx.clearRect(0, 0, o.w, o.h);
  return ctx;
}

/** Trace the split line from its left end to `fraction` of its length. */
function tracePath(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>, fraction: number): void {
  const limit = fraction * pts[pts.length - 1][0];
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const [x, y] = pts[i];
    const [px, py] = pts[i - 1];
    if (x <= limit) {
      ctx.lineTo(x, y);
    } else {
      const k = x === px ? 0 : Math.max(0, (limit - px) / (x - px));
      ctx.lineTo(px + (x - px) * k, py + (y - py) * k);
      break;
    }
  }
}

function strokeSeam(
  ctx: CanvasRenderingContext2D, o: Overlay, width: number, style: string, glow: string, blur: number
): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = width;
  ctx.strokeStyle = style;
  ctx.shadowColor = glow;
  ctx.shadowBlur = blur;
  tracePath(ctx, o.pts, 1);
  ctx.stroke();
  ctx.restore();
}

interface Bit { x: number; y: number; vx: number; vy: number; rot: number; vr: number; len: number; color: string }

function makeBits(pts: Array<[number, number]>, colors: string[], count: number): Bit[] {
  const rnd = lcg(0x5eed);
  const bits: Bit[] = [];
  for (let i = 0; i < count; i++) {
    const [x, y] = pts[Math.floor(rnd() * pts.length)];
    const dir = rnd() < 0.5 ? -1 : 1;
    bits.push({
      x,
      y,
      vx: (rnd() - 0.5) * 170,
      vy: dir * (40 + rnd() * 150),
      rot: rnd() * Math.PI,
      vr: (rnd() - 0.5) * 20,
      len: 3 + rnd() * 7,
      color: colors[Math.floor(rnd() * colors.length)],
    });
  }
  return bits;
}

/** Splinters and sparks. `tau` is seconds since they flew off. */
function drawBits(ctx: CanvasRenderingContext2D, bits: Bit[], tau: number): void {
  const alpha = 1 - clamp01(tau / 0.4);
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  for (const b of bits) {
    ctx.save();
    ctx.translate(b.x + b.vx * tau, b.y + b.vy * tau + 350 * tau * tau);
    ctx.rotate(b.rot + b.vr * tau);
    ctx.fillStyle = b.color;
    ctx.fillRect(-b.len / 2, -1, b.len, 2);
    ctx.restore();
  }
  ctx.restore();
}

// -- Pair effects (split, join) ----------------------------------------------

interface Measure { layout: Vec; rect: Rect }
interface Pose { stock: Vec; foil: Vec }
interface Plan {
  /** Where the overlay sits, relative to the stock canvas at rest. */
  overlayAt: Vec;
  /** Pose for time t (ms) as offsets from the resting layout. Draws the overlay. */
  frame(t: number, overlay: Overlay | null): Pose;
}

function measure(pair: FxPair): Measure {
  const c = pair.container.getBoundingClientRect();
  const s = pair.stock.getBoundingClientRect();
  const f = pair.foil.getBoundingClientRect();
  return {
    layout: { x: f.left - s.left, y: f.top - s.top },
    rect: {
      left: s.left - c.left - pair.container.clientLeft,
      top: s.top - c.top - pair.container.clientTop,
      width: s.width,
      height: s.height,
    },
  };
}

function compose(offset: Vec, base: string): string {
  const move = `translate(${offset.x.toFixed(2)}px, ${offset.y.toFixed(2)}px)`;
  return base ? `${move} ${base}` : move;
}

function startPairFx(pair: FxPair, duration: number, plan: (m: Measure) => Plan): FxHandle {
  const { container, stock, foil } = pair;
  const origStock = stock.style.transform;
  const origFoil = foil.style.transform;
  const origPosition = container.style.position;
  let overlay: Overlay | null = null;
  let current: Plan | null = null;

  const setup = (): Plan => {
    if (current) return current;
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    const m = measure(pair);
    const p = plan(m);
    overlay = createOverlay(container, m.rect, p.overlayAt, pair.geometry);
    current = p;
    return p;
  };

  const render = (t: number): void => {
    const pose = setup().frame(t, overlay);
    stock.style.transform = compose(pose.stock, origStock);
    foil.style.transform = compose(pose.foil, origFoil);
  };

  const cleanup = (): void => {
    stock.style.transform = origStock;
    foil.style.transform = origFoil;
    container.style.position = origPosition;
    if (overlay) overlay.canvas.remove();
    overlay = null;
  };

  const handle = runTimeline(duration, render, cleanup, aliveWatcher(container));
  // Already on screen: show the first pose now so the final picture does not flash first.
  if (container.isConnected) {
    try {
      render(0);
    } catch {
      handle.cancel();
    }
  }
  return handle;
}

function splitPlan(m: Measure, pair: FxPair): Plan {
  const half: Vec = { x: m.layout.x / 2, y: m.layout.y / 2 };
  const colors = FX_COLORS[pair.material ?? 'hazel'];
  let cracked = false;
  let bits: Bit[] | null = null;

  return {
    overlayAt: half,
    frame(t, overlay) {
      if (!cracked && t >= 200) {
        cracked = true;
        playCrack();
      }
      // Shake as one stick, then settle just before the halves move apart.
      const calm = 1 - clamp01((t - 420) / 80);
      const amp = (1 + 2.5 * clamp01(t / 500)) * calm;
      const jx = t < 500 ? Math.sin(t * 0.09) * amp : 0;
      const jy = t < 500 ? Math.cos(t * 0.13) * amp * 0.6 : 0;
      const e = easeOutCubic(clamp01((t - 500) / 400));

      if (overlay) {
        const ctx = beginDraw(overlay);
        overlay.canvas.style.transform = `translate(${jx.toFixed(2)}px, ${jy.toFixed(2)}px)`;
        if (ctx) {
          const progress = clamp01((t - 200) / 300);
          const fade = 1 - clamp01((t - 500) / 350);
          if (progress > 0 && fade > 0) {
            ctx.save();
            ctx.globalAlpha = fade;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.shadowColor = colors.glow;
            ctx.shadowBlur = 12;
            ctx.strokeStyle = colors.crack;
            ctx.lineWidth = 3;
            tracePath(ctx, overlay.pts, progress);
            ctx.stroke();
            ctx.restore();
          }
          if (t >= 500 && t < 640) {
            const a = 1 - (t - 500) / 140;
            strokeSeam(ctx, overlay, 14, `rgba(255,244,196,${(a * 0.6).toFixed(3)})`, colors.glow, 18);
          }
          if (t >= 500) {
            if (!bits) bits = makeBits(overlay.pts, colors.bits, 16);
            drawBits(ctx, bits, (t - 500) / 1000);
          }
        }
      }

      return {
        stock: { x: half.x * (1 - e) + jx, y: half.y * (1 - e) + jy },
        foil: { x: -half.x * (1 - e) + jx, y: -half.y * (1 - e) + jy },
      };
    },
  };
}

function joinPlan(m: Measure, outcome: 'verified' | 'rejected', distance: number): Plan {
  const rejected = outcome === 'rejected';
  const hitAt = rejected ? 380 : 450;
  const bounce = 14;
  const contactStock: Vec = rejected ? { x: 0, y: m.layout.y / 2 } : ZERO;
  const contactFoil: Vec = rejected ? { x: 0, y: -m.layout.y / 2 } : ZERO;
  let hit = false;

  return {
    overlayAt: contactStock,
    frame(t, overlay) {
      if (!hit && t >= hitAt) {
        hit = true;
        if (rejected) playBuzz();
        else playSnap();
      }

      let stock: Vec;
      let foil: Vec;
      let tau = 0;
      if (t < hitAt) {
        const e = easeInQuad(t / hitAt);
        stock = lerpV({ x: 0, y: -distance }, contactStock, e);
        foil = lerpV({ x: 0, y: distance }, contactFoil, e);
      } else if (!rejected) {
        stock = ZERO;
        foil = ZERO;
        tau = clamp01((t - hitAt) / (JOIN_MS - hitAt));
      } else {
        tau = clamp01((t - hitAt) / (JOIN_MS - hitAt));
        const k = easeOutCubic(tau);
        const bump = bounce * Math.sin(Math.PI * tau) * (1 - tau);
        const wobble = 3 * Math.sin(tau * 40) * (1 - tau);
        stock = { x: contactStock.x * (1 - k) + wobble, y: contactStock.y * (1 - k) - bump };
        foil = { x: contactFoil.x * (1 - k) + wobble, y: contactFoil.y * (1 - k) + bump };
      }

      if (overlay) {
        const ctx = beginDraw(overlay);
        if (ctx && t >= hitAt) {
          const a = 1 - tau;
          if (rejected) {
            ctx.fillStyle = `rgba(248,113,113,${(a * 0.25).toFixed(3)})`;
            ctx.fillRect(0, PAD_Y, overlay.stickW, overlay.stickH);
            strokeSeam(ctx, overlay, 3, `rgba(248,113,113,${a.toFixed(3)})`, 'rgba(248,113,113,0.9)', 12);
          } else {
            strokeSeam(ctx, overlay, 14, `rgba(255,250,210,${(a * 0.6).toFixed(3)})`, 'rgba(255,250,210,0.9)', 16);
            strokeSeam(ctx, overlay, 2.5, `rgba(74,222,128,${a.toFixed(3)})`, 'rgba(74,222,128,0.9)', 12);
          }
        }
      }
      return { stock, foil };
    },
  };
}

/** The joined stick cracks and the two halves move apart. About 900 ms. */
export function animateSplit(pair: FxPair): FxHandle {
  if (prefersReducedMotion()) {
    playCrack();
    return instantHandle();
  }
  try {
    return startPairFx(pair, SPLIT_MS, (m) => splitPlan(m, pair));
  } catch {
    return instantHandle();
  }
}

/**
 * The halves slide together. Verified: they flash. Rejected: they bump, recoil and flash red.
 * The canvases end at their resting layout. About 700 ms.
 */
export function animateJoin(pair: FxPair, options: JoinOptions = {}): FxHandle {
  const outcome = options.outcome ?? 'verified';
  if (prefersReducedMotion()) {
    if (outcome === 'rejected') playBuzz();
    else playSnap();
    return instantHandle();
  }
  try {
    return startPairFx(pair, JOIN_MS, (m) => joinPlan(m, outcome, options.distance ?? 60));
  } catch {
    return instantHandle();
  }
}

/**
 * Join animation for a single "full" stick canvas (the verified stick shown as one picture).
 * The full canvas is hidden while two temporary halves slide together on an overlay, then
 * it is shown again. Nothing is added to the page until the first frame.
 */
export function animateJoinFull(full: HTMLCanvasElement, geometry: StickGeometry, material: FxMaterial = 'hazel'): FxHandle {
  if (prefersReducedMotion()) {
    playSnap();
    return instantHandle();
  }
  const host = full.parentElement;
  if (!host) return instantHandle();

  const origVisibility = full.style.visibility;
  const origPosition = host.style.position;
  let overlay: Overlay | null = null;
  let halves: { stock: HTMLCanvasElement; foil: HTMLCanvasElement } | null = null;
  let hit = false;

  const half = (role: 'stock' | 'foil'): HTMLCanvasElement => {
    const c = document.createElement('canvas');
    c.width = full.width;
    c.height = full.height;
    renderStick(c, geometry, role, material);
    return c;
  };

  const frame = (t: number): void => {
    if (!overlay) {
      if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
      const h = host.getBoundingClientRect();
      const f = full.getBoundingClientRect();
      const rect: Rect = {
        left: f.left - h.left - host.clientLeft,
        top: f.top - h.top - host.clientTop,
        width: f.width,
        height: f.height,
      };
      overlay = createOverlay(host, rect, ZERO, geometry);
      halves = { stock: half('stock'), foil: half('foil') };
    }
    const apart = 60 * (1 - easeInQuad(clamp01(t / 450)));
    const ctx = beginDraw(overlay);
    if (ctx && halves) {
      ctx.drawImage(halves.stock, 0, PAD_Y - apart, overlay.stickW, overlay.stickH);
      ctx.drawImage(halves.foil, 0, PAD_Y + apart, overlay.stickW, overlay.stickH);
      if (t >= 450) {
        const a = 1 - clamp01((t - 450) / 250);
        strokeSeam(ctx, overlay, 14, `rgba(255,250,210,${(a * 0.6).toFixed(3)})`, 'rgba(255,250,210,0.9)', 16);
        strokeSeam(ctx, overlay, 2.5, `rgba(74,222,128,${a.toFixed(3)})`, 'rgba(74,222,128,0.9)', 12);
      }
    }
    if (!hit && t >= 450) {
      hit = true;
      playSnap();
    }
  };

  const cleanup = (): void => {
    full.style.visibility = origVisibility;
    host.style.position = origPosition;
    if (overlay) overlay.canvas.remove();
    overlay = null;
  };

  try {
    full.style.visibility = 'hidden';
    return runTimeline(JOIN_MS, frame, cleanup, aliveWatcher(host));
  } catch {
    cleanup();
    return instantHandle();
  }
}

// -- SETTLED stamp -----------------------------------------------------------

/** The stamp slams down (scale from large to 1) and a bell rings. About 500 ms. */
export function animateStamp(stamp: HTMLElement): FxHandle {
  if (prefersReducedMotion()) {
    playBell();
    return instantHandle();
  }
  try {
    const baseTransform = stamp.style.transform;
    const baseOpacity = stamp.style.opacity;
    const slamMs = 240;
    let rang = false;

    const show = (scale: number, opacity: number): void => {
      stamp.style.transform = `${baseTransform} scale(${scale.toFixed(3)})`;
      stamp.style.opacity = opacity.toFixed(2);
    };
    const restore = (): void => {
      stamp.style.transform = baseTransform;
      stamp.style.opacity = baseOpacity;
    };

    const alive = aliveWatcher(stamp);
    show(3.2, 0);
    return runTimeline(
      STAMP_MS,
      (t) => {
        if (t < slamMs) {
          show(3.2 - 2.2 * easeInCubic(t / slamMs), clamp01(t / 120));
          return;
        }
        if (!rang) {
          rang = true;
          playBell();
        }
        const tau = clamp01((t - slamMs) / (STAMP_MS - slamMs));
        show(1 - 0.06 * Math.sin(Math.PI * tau) * (1 - tau), 1);
      },
      restore,
      alive
    );
  } catch {
    return instantHandle();
  }
}

// -- Top bar button ----------------------------------------------------------

/** Small "Sound on" / "Sound off" button. The label shows the current state. */
export function createSoundToggle(): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'btn-sound-toggle';
  button.style.cssText =
    'flex: none; min-height: 32px; padding: 0.2rem 0.6rem; font-size: 0.75rem; font-weight: normal; ' +
    'letter-spacing: 0; background: transparent; color: #a89070; border: 1px solid #5a3a1a; ' +
    'border-radius: 4px; white-space: nowrap;';
  const paint = (): void => {
    button.textContent = isMuted() ? 'Sound off' : 'Sound on';
  };
  button.addEventListener('click', () => {
    noteUserGesture();
    setMuted(!isMuted());
    paint();
  });
  paint();
  return button;
}
