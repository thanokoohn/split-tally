// @vitest-environment jsdom
/**
 * T20 - stick effects and sounds. A fake AudioContext counts what gets scheduled.
 * Frames are driven by hand, so timing is exact and no real timer is left behind.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { describeStickWithSeed } from '../src/draw';
import type { FxPair } from '../src/stick-fx';

type Fx = typeof import('../src/stick-fx');

// -- Fakes -------------------------------------------------------------------

function param() {
  return { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} };
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  currentTime = 0;
  sampleRate = 8000;
  state = 'running';
  destination = {};
  started = 0;
  constructor() {
    FakeAudioContext.instances.push(this);
  }
  resume() {
    return Promise.resolve();
  }
  createGain() {
    return { gain: param(), connect() {} };
  }
  createOscillator() {
    const self = this;
    return { type: 'sine', frequency: param(), connect() {}, start() { self.started++; }, stop() {} };
  }
  createBuffer(_channels: number, length: number) {
    return { getChannelData: () => new Float32Array(length) };
  }
  createBufferSource() {
    const self = this;
    return { buffer: null as unknown, connect() {}, start() { self.started++; } };
  }
  createBiquadFilter() {
    return { type: 'lowpass', frequency: { value: 0 }, connect() {} };
  }
}

class FakePath2D {
  moveTo() {}
  lineTo() {}
  closePath() {}
}

/** A 2D context that accepts every call and every assignment. */
function fakeCtx(): unknown {
  const target: Record<string | symbol, unknown> = {};
  return new Proxy(target, {
    get: (t, key) => (key in t ? Reflect.get(t, key) : () => ({ addColorStop() {} })),
    set: (t, key, value) => {
      t[key] = value;
      return true;
    },
  });
}

// -- Frame driver ------------------------------------------------------------

let frames: Array<(t: number) => void> = [];
let clock = 1000;

function advance(ms: number, stepMs = 20): void {
  for (let elapsed = 0; elapsed < ms; elapsed += stepMs) {
    const pending = frames;
    frames = [];
    clock += stepMs;
    for (const cb of pending) cb(clock);
  }
}

function started(): number {
  return FakeAudioContext.instances.reduce((n, c) => n + c.started, 0);
}

async function loadFx(): Promise<Fx> {
  vi.resetModules();
  return import('../src/stick-fx');
}

function gesture(): void {
  document.dispatchEvent(new Event('pointerdown'));
}

function makePair(attach = true): FxPair {
  const container = document.createElement('div');
  const stock = document.createElement('canvas');
  const foil = document.createElement('canvas');
  foil.style.transform = 'translateX(15px)';
  container.appendChild(stock);
  container.appendChild(foil);
  if (attach) document.body.appendChild(container);
  return { container, stock, foil };
}

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '';
  FakeAudioContext.instances = [];
  frames = [];
  clock = 1000;
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => {
    frames.push(cb);
    return frames.length;
  });
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('Path2D', FakePath2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => fakeCtx()) as never);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// -- Sound -------------------------------------------------------------------

describe('sounds', () => {
  it('stay silent before any user gesture', async () => {
    const fx = await loadFx();
    expect(fx.playCrack()).toBe(false);
    expect(FakeAudioContext.instances).toHaveLength(0);
  });

  it('are scheduled after a gesture when unmuted', async () => {
    const fx = await loadFx();
    gesture();
    for (const play of [fx.playCrack, fx.playSnap, fx.playBuzz, fx.playBell]) {
      const before = started();
      expect(play()).toBe(true);
      expect(started()).toBeGreaterThan(before);
    }
  });

  it('are not scheduled when muted', async () => {
    const fx = await loadFx();
    fx.setMuted(true);
    gesture();
    for (const play of [fx.playCrack, fx.playSnap, fx.playBuzz, fx.playBell]) {
      expect(play()).toBe(false);
    }
    expect(FakeAudioContext.instances).toHaveLength(0);
    expect(started()).toBe(0);
  });

  it('stay silent when AudioContext is missing', async () => {
    vi.stubGlobal('AudioContext', undefined);
    const fx = await loadFx();
    gesture();
    expect(() => fx.playCrack()).not.toThrow();
    expect(fx.playBell()).toBe(false);
  });

  it('stay silent when AudioContext cannot be created', async () => {
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          throw new Error('blocked');
        }
      }
    );
    const fx = await loadFx();
    gesture();
    expect(() => fx.playSnap()).not.toThrow();
    expect(fx.playSnap()).toBe(false);
  });
});

describe('mute choice', () => {
  it('persists across page loads', async () => {
    const first = await loadFx();
    expect(first.isMuted()).toBe(false);
    first.setMuted(true);

    const second = await loadFx();
    expect(second.isMuted()).toBe(true);
    second.setMuted(false);

    const third = await loadFx();
    expect(third.isMuted()).toBe(false);
  });

  it('still works for this visit when storage is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const fx = await loadFx();
    expect(() => fx.setMuted(true)).not.toThrow();
    expect(fx.isMuted()).toBe(true);
  });

  it('is switched by the Sound button, which shows the current state', async () => {
    const fx = await loadFx();
    const button = fx.createSoundToggle();
    expect(button.textContent).toBe('Sound on');
    button.click();
    expect(button.textContent).toBe('Sound off');
    expect(fx.isMuted()).toBe(true);
    button.click();
    expect(button.textContent).toBe('Sound on');
    expect(fx.isMuted()).toBe(false);
  });
});

// -- Effects -----------------------------------------------------------------

describe('reduced motion', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
  });

  it('shows the final state at once for split and join', async () => {
    const fx = await loadFx();
    const pair = makePair();
    const handles = [
      fx.animateSplit(pair),
      fx.animateJoin(pair, { outcome: 'verified' }),
      fx.animateJoin(pair, { outcome: 'rejected' }),
    ];
    for (const handle of handles) {
      await handle.done;
      expect(handle.cancelled).toBe(false);
    }
    expect(pair.container.querySelector('[data-stick-fx]')).toBeNull();
    expect(pair.foil.style.transform).toBe('translateX(15px)');
    expect(pair.stock.style.transform).toBe('');
    expect(frames).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves the stamp and the single stick untouched', async () => {
    const fx = await loadFx();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const stamp = document.createElement('div');
    stamp.style.transform = 'translate(-50%, -50%) rotate(-10deg)';
    const before = stamp.style.transform;
    host.appendChild(stamp);
    const full = document.createElement('canvas');
    host.appendChild(full);
    const geometry = describeStickWithSeed(23, new Uint8Array(32).fill(5));

    await fx.animateStamp(stamp).done;
    await fx.animateJoinFull(full, geometry).done;

    expect(stamp.style.transform).toBe(before);
    expect(stamp.style.opacity).toBe('');
    expect(full.style.visibility).toBe('');
    expect(host.querySelector('[data-stick-fx]')).toBeNull();
    expect(frames).toHaveLength(0);
  });

  it('still plays the sound cue when unmuted', async () => {
    const fx = await loadFx();
    gesture();
    const stamp = document.createElement('div');
    document.body.appendChild(stamp);
    await fx.animateStamp(stamp).done;
    expect(started()).toBeGreaterThan(0);
  });
});

describe('split and join', () => {
  it('split runs, then puts the original state back', async () => {
    const fx = await loadFx();
    gesture();
    const pair = makePair();
    const original = pair.foil.style.transform;
    const handle = fx.animateSplit(pair);

    advance(300);
    expect(pair.container.querySelector('[data-stick-fx]')).not.toBeNull();
    expect(pair.foil.style.transform).not.toBe(original);

    advance(1000);
    await handle.done;
    expect(handle.cancelled).toBe(false);
    expect(pair.container.querySelector('[data-stick-fx]')).toBeNull();
    expect(pair.foil.style.transform).toBe(original);
    expect(pair.stock.style.transform).toBe('');
    expect(pair.container.style.position).toBe('');
    expect(started()).toBeGreaterThan(0);
    expect(frames).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('join runs for both outcomes, then puts the original state back', async () => {
    const fx = await loadFx();
    gesture();
    for (const outcome of ['verified', 'rejected'] as const) {
      const pair = makePair();
      const original = pair.foil.style.transform;
      const before = started();
      const handle = fx.animateJoin(pair, { outcome });

      advance(200);
      expect(pair.container.querySelector('[data-stick-fx]')).not.toBeNull();

      advance(900);
      await handle.done;
      expect(handle.cancelled).toBe(false);
      expect(pair.container.querySelector('[data-stick-fx]')).toBeNull();
      expect(pair.foil.style.transform).toBe(original);
      expect(started()).toBeGreaterThan(before);
    }
    expect(frames).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('plays no sound when muted, but still animates', async () => {
    const fx = await loadFx();
    fx.setMuted(true);
    gesture();
    const pair = makePair();
    const handle = fx.animateSplit(pair);
    advance(1100);
    await handle.done;
    expect(handle.cancelled).toBe(false);
    expect(started()).toBe(0);
    expect(FakeAudioContext.instances).toHaveLength(0);
  });

  it('starts from the first frame when the container is attached later', async () => {
    const fx = await loadFx();
    const pair = makePair(false);
    const handle = fx.animateSplit(pair);
    document.body.appendChild(pair.container);
    advance(1100);
    await handle.done;
    expect(handle.cancelled).toBe(false);
    expect(pair.container.querySelector('[data-stick-fx]')).toBeNull();
  });

  it('ends by itself when frames never arrive (hidden tab)', async () => {
    const fx = await loadFx();
    const pair = makePair();
    const original = pair.foil.style.transform;
    const handle = fx.animateSplit(pair);
    vi.advanceTimersByTime(2000);
    await handle.done;
    expect(pair.container.querySelector('[data-stick-fx]')).toBeNull();
    expect(pair.foil.style.transform).toBe(original);
  });
});

describe('leaving the screen', () => {
  it('removing the container mid-animation throws nothing and leaves nothing behind', async () => {
    const fx = await loadFx();
    gesture();
    const pair = makePair();
    const handle = fx.animateJoin(pair, { outcome: 'rejected' });
    advance(100);
    pair.container.remove();
    expect(() => advance(1000)).not.toThrow();
    await handle.done;
    expect(handle.cancelled).toBe(true);
    expect(frames).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a route change cancels running effects, and cancel can be repeated', async () => {
    const fx = await loadFx();
    const pair = makePair();
    const original = pair.foil.style.transform;
    const handle = fx.animateSplit(pair);
    advance(100);

    window.dispatchEvent(new Event('hashchange'));
    await handle.done;
    expect(handle.cancelled).toBe(true);
    expect(pair.foil.style.transform).toBe(original);
    expect(pair.container.querySelector('[data-stick-fx]')).toBeNull();

    expect(() => handle.cancel()).not.toThrow();
    expect(() => fx.cancelAllStickFx()).not.toThrow();
    expect(() => advance(1000)).not.toThrow();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('the single-stick join gives the canvas back when the screen goes away', async () => {
    const fx = await loadFx();
    const host = document.createElement('div');
    const full = document.createElement('canvas');
    host.appendChild(full);
    document.body.appendChild(host);
    const geometry = describeStickWithSeed(23, new Uint8Array(32).fill(5));

    const handle = fx.animateJoinFull(full, geometry, 'glass');
    expect(full.style.visibility).toBe('hidden');
    advance(100);
    host.remove();
    expect(() => advance(1000)).not.toThrow();
    await handle.done;
    expect(full.style.visibility).toBe('');
    expect(handle.cancelled).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('single stick join and stamp', () => {
  it('join hides the stick, slides halves on an overlay, then shows the stick again', async () => {
    const fx = await loadFx();
    gesture();
    const host = document.createElement('div');
    const full = document.createElement('canvas');
    full.width = 480;
    full.height = 120;
    host.appendChild(full);
    document.body.appendChild(host);
    const geometry = describeStickWithSeed(23, new Uint8Array(32).fill(5));

    const handle = fx.animateJoinFull(full, geometry);
    expect(full.style.visibility).toBe('hidden');
    expect(host.querySelector('canvas[data-stick-fx]')).toBeNull();

    advance(100);
    expect(host.querySelector('canvas[data-stick-fx]')).not.toBeNull();

    advance(1000);
    await handle.done;
    expect(handle.cancelled).toBe(false);
    expect(full.style.visibility).toBe('');
    expect(host.querySelector('[data-stick-fx]')).toBeNull();
    expect(host.querySelectorAll('canvas')).toHaveLength(1);
    expect(started()).toBeGreaterThan(0);
  });

  it('stamp starts large and invisible, ends at its own transform with a bell', async () => {
    const fx = await loadFx();
    gesture();
    const host = document.createElement('div');
    const stamp = document.createElement('div');
    stamp.style.transform = 'translate(-50%, -50%) rotate(-10deg)';
    const original = stamp.style.transform;
    host.appendChild(stamp);
    document.body.appendChild(host);

    const handle = fx.animateStamp(stamp);
    expect(Number(stamp.style.opacity)).toBe(0);
    expect(stamp.style.opacity).not.toBe('');
    expect(started()).toBe(0);

    advance(1000);
    await handle.done;
    expect(handle.cancelled).toBe(false);
    expect(stamp.style.transform).toBe(original);
    expect(stamp.style.opacity).toBe('');
    expect(started()).toBeGreaterThan(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
