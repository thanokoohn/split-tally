// fx.ts — Canvas animations: intro hero, cut blade, seam glow, burn.
// All drawing is pure canvas; no images, fonts or external assets.
// Respects prefers-reduced-motion throughout.

const reduced = (): boolean =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ─────────────────────────────────────────────────────────────────────────────
// Intro hero
// ─────────────────────────────────────────────────────────────────────────────

interface Ember { x: number; y: number; vx: number; vy: number; life: number; size: number; hue: number; }

/**
 * Start the animated intro hero on the given canvas.
 * Returns a stop function; call it when the screen is dismissed.
 */
export function startIntroAnimation(canvas: HTMLCanvasElement): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  let raf = 0;
  let running = true;

  // Resize canvas to its CSS size
  const resize = () => {
    canvas.width  = canvas.offsetWidth  || 760;
    canvas.height = canvas.offsetHeight || window.innerHeight;
  };
  resize();
  window.addEventListener('resize', resize);

  const embers: Ember[] = [];
  const MAX_EMBERS = reduced() ? 0 : 80;

  function spawnEmbers(): void {
    while (embers.length < MAX_EMBERS) {
      const W = canvas.width;
      const H = canvas.height;
      embers.push({
        x:    Math.random() * W,
        y:    H * 0.72 + Math.random() * H * 0.3,
        vx:   (Math.random() - 0.5) * 1.2,
        vy:   -(0.6 + Math.random() * 1.8),
        life: Math.random(),
        size: 1 + Math.random() * 2.5,
        hue:  Math.random() * 30,  // 0–30 → red to orange
      });
    }
  }

  function drawSkyAndGround(W: number, H: number): void {
    // Night sky gradient
    const sky = ctx!.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0,   '#050302');
    sky.addColorStop(0.6, '#120804');
    sky.addColorStop(1,   '#2a1004');
    ctx!.fillStyle = sky;
    ctx!.fillRect(0, 0, W, H);
  }

  // Simple silhouette: Parliament-like row of buildings
  function drawSilhouette(W: number, H: number, flickerSeed: number): void {
    const baseY = H * 0.72;

    // Fire glow behind buildings
    const glow = ctx!.createRadialGradient(W * 0.5, baseY, 0, W * 0.5, baseY, W * 0.55);
    const alpha = 0.18 + 0.06 * Math.sin(flickerSeed * 2.3);
    glow.addColorStop(0,   `rgba(220,80,0,${alpha + 0.1})`);
    glow.addColorStop(0.4, `rgba(180,50,0,${alpha})`);
    glow.addColorStop(1,   'rgba(0,0,0,0)');
    ctx!.fillStyle = glow;
    ctx!.fillRect(0, 0, W, H);

    // Windows glow (scattered orange dots)
    if (!reduced()) {
      const seed = 42;
      for (let i = 0; i < 28; i++) {
        const wx = ((seed * (i * 7 + 3)) % 1000) / 1000 * W;
        const wy = baseY - 20 - ((seed * (i * 11 + 7)) % 100) / 100 * baseY * 0.55;
        const a  = 0.3 + 0.5 * Math.abs(Math.sin(flickerSeed + i));
        ctx!.fillStyle = `rgba(255,160,20,${a})`;
        ctx!.fillRect(wx, wy, 3, 4);
      }
    }

    ctx!.save();
    ctx!.fillStyle = '#0a0502';

    // Draw several building silhouettes
    const buildings = [
      { x: W * 0.0,  w: W * 0.14, h: H * 0.22, turret: true  },
      { x: W * 0.12, w: W * 0.08, h: H * 0.30, turret: false },
      { x: W * 0.18, w: W * 0.20, h: H * 0.26, turret: true  },
      { x: W * 0.35, w: W * 0.06, h: H * 0.38, turret: true  }, // tower
      { x: W * 0.38, w: W * 0.22, h: H * 0.22, turret: false },
      { x: W * 0.57, w: W * 0.06, h: H * 0.32, turret: true  },
      { x: W * 0.60, w: W * 0.18, h: H * 0.20, turret: false },
      { x: W * 0.76, w: W * 0.14, h: H * 0.28, turret: true  },
      { x: W * 0.88, w: W * 0.12, h: H * 0.24, turret: false },
    ];

    for (const b of buildings) {
      const top = baseY - b.h;
      ctx!.fillRect(b.x, top, b.w, b.h + (H - baseY));
      // Battlement / turret
      if (b.turret) {
        const mw = Math.max(4, b.w * 0.12);
        const mh = b.h * 0.08;
        for (let mi = 0; mi < 5; mi++) {
          if (mi % 2 === 0) {
            ctx!.fillRect(b.x + mi * (b.w / 4.5), top - mh, mw, mh);
          }
        }
      }
    }
    // Ground
    ctx!.fillRect(0, baseY, W, H - baseY);
    ctx!.restore();

    // Animated fire licks at the base of buildings (not reduced-motion)
    if (!reduced()) {
      const fireCount = 12;
      for (let f = 0; f < fireCount; f++) {
        const fx = W * 0.1 + f * W * 0.07;
        const fh = 18 + 12 * Math.abs(Math.sin(flickerSeed * 1.7 + f));
        const fireGrad = ctx!.createLinearGradient(fx, baseY, fx, baseY - fh);
        fireGrad.addColorStop(0,   'rgba(255,120,0,0.9)');
        fireGrad.addColorStop(0.5, 'rgba(255,60,0,0.6)');
        fireGrad.addColorStop(1,   'rgba(200,20,0,0)');
        ctx!.fillStyle = fireGrad;
        ctx!.beginPath();
        ctx!.ellipse(fx, baseY, 7 + 3 * Math.sin(flickerSeed + f), fh, 0, 0, Math.PI * 2);
        ctx!.fill();
      }
    }
  }

  function drawEmbers(W: number, _H: number): void {
    for (let i = embers.length - 1; i >= 0; i--) {
      const e = embers[i];
      e.x   += e.vx;
      e.y   += e.vy;
      e.life -= 0.005;
      if (e.life <= 0 || e.y < -10 || e.x < -10 || e.x > W + 10) {
        embers.splice(i, 1);
        continue;
      }
      ctx!.save();
      ctx!.globalAlpha = Math.min(e.life * 2, 1) * 0.9;
      ctx!.fillStyle   = `hsl(${e.hue + 10}, 100%, 70%)`;
      ctx!.shadowColor = `hsl(${e.hue}, 100%, 60%)`;
      ctx!.shadowBlur  = 4;
      ctx!.beginPath();
      ctx!.arc(e.x, e.y, e.size, 0, Math.PI * 2);
      ctx!.fill();
      ctx!.restore();
    }
  }

  let frame = 0;
  function loop(): void {
    if (!running) return;
    const W = canvas.width;
    const H = canvas.height;
    frame++;
    const flicker = frame * 0.04;

    drawSkyAndGround(W, H);
    drawSilhouette(W, H, flicker);
    spawnEmbers();
    drawEmbers(W, H);

    raf = requestAnimationFrame(loop);
  }

  loop();

  return () => {
    running = false;
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', resize);
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Cut blade sweep
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Animate a blade sweeping left-to-right across the stick canvas,
 * then reveal the split. Returns a promise that resolves when done.
 */
export async function animateBlade(
  canvas: HTMLCanvasElement,
  drawFn: () => void,       // redraws the full stick
  splitY: (xFraction: number) => number  // canvas-space Y of the split at x=fraction*W
): Promise<void> {
  if (reduced()) { drawFn(); return; }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const W = canvas.width;
  const H = canvas.height;
  const DURATION = 600; // ms

  return new Promise<void>((resolve) => {
    const start = performance.now();

    function frame(now: number): void {
      const t = Math.min((now - start) / DURATION, 1);
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

      drawFn();

      // Blade glint — a thin diagonal highlight sweeping across
      const bladeX = eased * (W + 20) - 20;
      const gradient = ctx!.createLinearGradient(bladeX - 12, 0, bladeX + 12, 0);
      gradient.addColorStop(0,   'rgba(255,255,220,0)');
      gradient.addColorStop(0.4, 'rgba(255,255,200,0.75)');
      gradient.addColorStop(0.5, 'rgba(255,255,255,0.95)');
      gradient.addColorStop(0.6, 'rgba(255,255,200,0.75)');
      gradient.addColorStop(1,   'rgba(255,255,220,0)');
      ctx!.fillStyle = gradient;
      ctx!.fillRect(bladeX - 12, 0, 24, H);

      // Crack line following split path
      if (t > 0.1) {
        ctx!.save();
        ctx!.strokeStyle = 'rgba(60,20,0,0.8)';
        ctx!.lineWidth   = 1.5;
        ctx!.beginPath();
        const steps = Math.floor(eased * 100);
        for (let i = 0; i <= steps; i++) {
          const x = (i / 100) * W;
          const y = splitY(i / 100);
          if (i === 0) ctx!.moveTo(x, y);
          else         ctx!.lineTo(x, y);
        }
        ctx!.stroke();

        // Splintery highlight along the crack
        ctx!.strokeStyle = 'rgba(220,180,80,0.5)';
        ctx!.lineWidth   = 1;
        ctx!.beginPath();
        for (let i = 0; i <= steps; i += 3) {
          const x = (i / 100) * W;
          const y = splitY(i / 100) - 1;
          if (i === 0) ctx!.moveTo(x, y);
          else         ctx!.lineTo(x, y);
        }
        ctx!.stroke();
        ctx!.restore();
      }

      if (t < 1) {
        requestAnimationFrame(frame);
      } else {
        resolve();
      }
    }

    requestAnimationFrame(frame);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Seam glow (triggered by CSS class, but we also do a canvas pass)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Draw a travelling glow along the seam of the joined stick canvas.
 * canvas should be the overlaid canvas (480×120).
 */
export async function animateSeamGlow(canvas: HTMLCanvasElement, splitY: (xFraction: number) => number): Promise<void> {
  if (reduced()) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const W = canvas.width;
  const DURATION = 900;

  return new Promise<void>((resolve) => {
    const start = performance.now();

    function frame(now: number): void {
      const t = Math.min((now - start) / DURATION, 1);
      ctx!.clearRect(0, 0, W, 8); // clear just the seam band

      // Ghost light travelling along the seam
      const cx = t * W;
      const cy = splitY(t);
      const grd = ctx!.createRadialGradient(cx, cy, 0, cx, cy, 48);
      grd.addColorStop(0,   'rgba(255,240,120,0.70)');
      grd.addColorStop(0.3, 'rgba(255,200,60,0.30)');
      grd.addColorStop(1,   'rgba(255,160,0,0)');
      ctx!.fillStyle = grd;
      ctx!.beginPath();
      ctx!.arc(cx, cy, 48, 0, Math.PI * 2);
      ctx!.fill();

      if (t < 1) requestAnimationFrame(frame);
      else resolve();
    }

    requestAnimationFrame(frame);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Burn animation
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Animate fire consuming a stick canvas from bottom-centre upward,
 * leaving an ash image. Returns a promise that resolves when done.
 * The canvas should already contain the full stick (renderStick 'full').
 */
export async function animateBurn(canvas: HTMLCanvasElement): Promise<void> {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const W = canvas.width;
  const H = canvas.height;

  if (reduced()) {
    // Instant ash — just grey out
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#1a1410';
    ctx.fillRect(0, 0, W, H);
    // Ash text
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = '#888';
    ctx.font = `${Math.round(H * 0.22)}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.fillText('— ash —', W / 2, H * 0.6);
    ctx.globalAlpha = 1;
    return;
  }

  // Grab the stick pixels as the "fuel"
  const imgData = ctx.getImageData(0, 0, W, H);

  // Burn line moves from bottom to top; row by row is too slow for canvas,
  // so we use a full-frame approach with a particle system.
  interface Particle { x: number; y: number; vx: number; vy: number; life: number; }
  const particles: Particle[] = [];
  const DURATION = 2200;

  // Ash: grey-brown pixels that remain
  const ashData = ctx.createImageData(W, H);
  for (let i = 0; i < imgData.data.length; i += 4) {
    // desaturate toward ash colour
    const r = imgData.data[i];
    const g = imgData.data[i + 1];
    const b = imgData.data[i + 2];
    const lum = 0.2 * r + 0.7 * g + 0.1 * b;
    ashData.data[i]     = Math.min(255, lum * 0.4 + 10);
    ashData.data[i + 1] = Math.min(255, lum * 0.35 + 8);
    ashData.data[i + 2] = Math.min(255, lum * 0.3 + 6);
    ashData.data[i + 3] = imgData.data[i + 3];
  }

  return new Promise<void>((resolve) => {
    const start = performance.now();

    function spawnFireParticles(burnY: number): void {
      if (particles.length > 120) return;
      for (let i = 0; i < 4; i++) {
        particles.push({
          x:    Math.random() * W,
          y:    burnY + Math.random() * 10,
          vx:   (Math.random() - 0.5) * 1.5,
          vy:   -(1.5 + Math.random() * 2.5),
          life: 0.8 + Math.random() * 0.2,
        });
      }
    }

    function frame(now: number): void {
      const t  = Math.min((now - start) / DURATION, 1);
      // burnY sweeps top-to-bottom in terms of "cleared so far" but fire goes upward visually,
      // so we clear from the bottom of the image:
      const burnFraction = t;             // 0=nothing consumed, 1=fully consumed
      const burnPixelY   = H * (1 - burnFraction); // top of consumed region in canvas coords

      ctx!.clearRect(0, 0, W, H);

      // Draw ash in the already-burned region (top portion)
      if (burnPixelY < H) {
        ctx!.putImageData(ashData, 0, 0, 0, 0, W, burnPixelY);
      }

      // Draw original in the not-yet-burned region
      if (burnPixelY > 0) {
        ctx!.putImageData(imgData, 0, 0, 0, burnPixelY, W, H - burnPixelY);
      }

      // Fire line
      spawnFireParticles(burnPixelY);

      // Fire line gradient
      const lineGrad = ctx!.createLinearGradient(0, burnPixelY - 20, 0, burnPixelY + 8);
      lineGrad.addColorStop(0,   'rgba(255,160,0,0)');
      lineGrad.addColorStop(0.5, 'rgba(255,100,0,0.85)');
      lineGrad.addColorStop(1,   'rgba(200,40,0,0.5)');
      ctx!.fillStyle = lineGrad;
      ctx!.fillRect(0, burnPixelY - 20, W, 28);

      // Update and draw fire particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x   += p.vx;
        p.y   += p.vy;
        p.life -= 0.025;
        if (p.life <= 0) { particles.splice(i, 1); continue; }
        const alpha = p.life * 0.9;
        const size  = 2 + p.life * 3;
        ctx!.save();
        ctx!.globalAlpha = alpha;
        ctx!.fillStyle   = p.life > 0.5 ? '#ff8020' : '#ff4000';
        ctx!.shadowColor = '#ff6000';
        ctx!.shadowBlur  = 6;
        ctx!.beginPath();
        ctx!.arc(p.x, p.y, size, 0, Math.PI * 2);
        ctx!.fill();
        ctx!.restore();
      }

      if (t < 1) {
        requestAnimationFrame(frame);
      } else {
        // Final ash state
        ctx!.putImageData(ashData, 0, 0);
        // "ash" label
        ctx!.save();
        ctx!.globalAlpha = 0.45;
        ctx!.fillStyle   = '#c8b090';
        ctx!.font        = `italic ${Math.round(H * 0.22)}px Georgia, serif`;
        ctx!.textAlign   = 'center';
        ctx!.textBaseline = 'middle';
        ctx!.fillText('— ash —', W / 2, H / 2);
        ctx!.restore();
        resolve();
      }
    }

    requestAnimationFrame(frame);
  });
}
