// theme.ts — Dark candle-lit theme, all CSS as a string injected at boot.
// Respects prefers-reduced-motion throughout.

export const THEME_CSS = `
  :root {
    color-scheme: only light;

    /* Palette */
    --night:      #0d0a07;
    --night2:     #18120c;
    --ember:      #c44a00;
    --ember2:     #e87820;
    --candle:     #f5c842;
    --candle2:    #fce98a;
    --parchment:  #f2e8d0;
    --parchment2: #e8d8b0;
    --wood-dark:  #5a2d0c;
    --wood-mid:   #8b4513;
    --wood-light: #c8884a;
    --bark:       #3a1a06;
    --ink:        #f0e8d0;
    --ink-dim:    #a89070;
    --red:        #c0392b;
    --green:      #2e7d52;
    --seam-glow:  #ffe066;
    --border:     #5a3a1a;
  }

  * { box-sizing: border-box; margin: 0; padding: 0; }

  body {
    font-family: Georgia, 'Times New Roman', serif;
    background: var(--night);
    color: var(--ink);
    min-height: 100vh;
    /* Subtle vignette */
    background-image: radial-gradient(ellipse at 50% 20%, #1f140a 0%, #0d0a07 70%);
  }

  #app {
    max-width: 760px;
    margin: 0 auto;
    padding: 1.25rem 1rem 3rem;
  }

  /* ── Typography ───────────────────────────────────────────────── */
  h1 {
    font-size: clamp(1.6rem, 5vw, 2.4rem);
    color: var(--candle);
    text-shadow: 0 0 18px rgba(245,200,66,0.5);
    margin-bottom: 0.2rem;
    letter-spacing: 0.03em;
  }
  h2 {
    font-size: 1.3rem;
    color: var(--candle2);
    margin-bottom: 1rem;
    letter-spacing: 0.02em;
  }
  h3 {
    font-size: 1rem;
    color: var(--candle);
    margin: 0.8rem 0 0.4rem;
  }
  p  { line-height: 1.65; margin-bottom: 0.75rem; color: var(--ink); }
  a  { color: var(--candle2); }
  a:hover { color: var(--candle); }

  /* ── Nav ──────────────────────────────────────────────────────── */
  nav {
    display: flex;
    gap: 0.75rem;
    margin: 0.75rem 0 1.5rem;
    border-bottom: 1px solid var(--border);
    padding-bottom: 0.6rem;
  }
  nav a {
    text-decoration: none;
    font-weight: bold;
    padding: 0.3rem 0.7rem;
    border-radius: 4px;
    color: var(--ink-dim);
    font-size: 0.95rem;
    transition: color 0.15s, background 0.15s;
  }
  nav a:hover { color: var(--candle); }
  nav a.active {
    background: var(--wood-dark);
    color: var(--candle2);
    border: 1px solid var(--border);
  }

  /* ── Topbar (persistent header) ──────────────────────────────── */
  #topbar {
    position: sticky;
    top: 0;
    z-index: 100;
    background: var(--night);
    border-bottom: 1px solid var(--border);
  }
  #topbar div {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0.75rem 1rem;
    max-width: 100%;
  }
  #topbar nav {
    margin: 0;
    padding: 0;
    border: none;
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  #topbar nav a {
    margin: 0;
    padding: 0.4rem 0.8rem;
    font-size: 0.9rem;
  }

  /* ── Forms ────────────────────────────────────────────────────── */
  .form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; }
  @media (max-width: 480px) { .form-grid { grid-template-columns: 1fr; } }
  .field { display: flex; flex-direction: column; gap: 0.3rem; }
  .field.full-width { grid-column: 1 / -1; }
  label { font-size: 0.85rem; font-weight: bold; color: var(--ink-dim); letter-spacing: 0.03em; text-transform: uppercase; }
  input, textarea {
    padding: 0.5rem 0.65rem;
    border: 1px solid var(--border);
    border-radius: 5px;
    font-size: 1rem;
    font-family: inherit;
    background: #1e1308;
    color: var(--parchment);
    width: 100%;
    caret-color: var(--candle);
  }
  input::placeholder, textarea::placeholder { color: #6b4a28; }
  input:focus, textarea:focus {
    outline: none;
    border-color: var(--candle);
    box-shadow: 0 0 0 2px rgba(245,200,66,0.18);
  }
  .error { color: #e06040; font-size: 0.82rem; min-height: 1.1em; }

  /* ── Buttons ──────────────────────────────────────────────────── */
  button {
    min-height: 44px;
    padding: 0.5rem 1.25rem;
    border: none;
    border-radius: 5px;
    font-size: 1rem;
    font-family: inherit;
    cursor: pointer;
    transition: filter 0.15s, opacity 0.15s;
    font-weight: bold;
    letter-spacing: 0.02em;
  }
  button:disabled { opacity: 0.35; cursor: not-allowed; }
  button:not(:disabled):hover { filter: brightness(1.15); }

  .btn-primary {
    background: linear-gradient(160deg, #7a3a0a 0%, #5a2008 100%);
    color: var(--candle2);
    border: 1px solid #a05020;
    box-shadow: 0 0 10px rgba(196,74,0,0.35);
  }
  .btn-secondary {
    background: #1e1308;
    color: var(--parchment2);
    border: 1px solid var(--border);
  }
  .btn-danger {
    background: linear-gradient(160deg, #7a1a08 0%, #500808 100%);
    color: #ffbbaa;
    border: 1px solid #a03020;
  }
  .btn-burn {
    background: linear-gradient(160deg, #7a4000 0%, #3a1000 100%);
    color: var(--candle2);
    border: 1px solid #c86020;
    box-shadow: 0 0 14px rgba(240,120,0,0.4);
  }

  /* ── Canvas wrappers ──────────────────────────────────────────── */
  canvas { display: block; max-width: 100%; }
  .canvas-wrap { width: min(100%, 480px); margin: 0 auto; }

  /* ── Half panels ──────────────────────────────────────────────── */
  .halves { display: grid; grid-template-columns: 1fr 1fr; gap: 1.25rem; margin-top: 1rem; }
  @media (max-width: 480px) { .halves { grid-template-columns: 1fr; } }
  .half-panel {
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 1rem;
    background: #120d07;
  }
  .half-panel h3 { margin-top: 0; }
  .half-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.75rem; align-items: center; }
  .copy-feedback { font-size: 0.85rem; color: var(--candle); font-style: italic; }

  /* ── Banners ──────────────────────────────────────────────────── */
  .banner {
    padding: 0.75rem 1rem;
    border-radius: 7px;
    font-size: 1.05rem;
    font-weight: bold;
    margin: 1rem 0;
    letter-spacing: 0.02em;
  }
  .banner.ok   {
    background: #0a2010;
    color: #74d9a0;
    border: 1px solid var(--green);
    box-shadow: 0 0 12px rgba(46,125,82,0.35);
  }
  .banner.fail {
    background: #200808;
    color: #f08070;
    border: 1px solid #803020;
  }

  /* ── Record card ──────────────────────────────────────────────── */
  .record-card {
    border: 1px solid var(--border);
    border-radius: 7px;
    padding: 0.75rem 1rem;
    background: #120d07;
    margin: 0.75rem 0;
    font-size: 0.95rem;
    line-height: 1.75;
  }
  .unverified-label {
    display: inline-block;
    font-size: 0.72rem;
    background: #3a2800;
    color: #c8a040;
    border-radius: 3px;
    padding: 1px 5px;
    margin-left: 0.4rem;
    vertical-align: middle;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .verified-label {
    display: inline-block;
    font-size: 0.72rem;
    background: #0a2010;
    color: #74d9a0;
    border-radius: 3px;
    padding: 1px 5px;
    margin-left: 0.4rem;
    vertical-align: middle;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .record-field { display: grid; grid-template-columns: 7rem 1fr; gap: 0.2rem; }
  .record-label { font-weight: bold; color: var(--ink-dim); }

  /* ── Paste inputs ─────────────────────────────────────────────── */
  .paste-row { display: flex; flex-direction: column; gap: 0.3rem; margin-bottom: 0.9rem; }
  .paste-row textarea {
    font-size: 0.75rem;
    font-family: monospace;
    resize: vertical;
    min-height: 56px;
    color: var(--ink-dim);
  }

  /* ── Disclaimer ───────────────────────────────────────────────── */
  .disclaimer {
    font-size: 0.8rem;
    color: var(--ink-dim);
    border: 1px solid var(--border);
    border-radius: 5px;
    padding: 0.65rem 0.9rem;
    background: #120d07;
    margin-top: 1rem;
  }
  .ceremony-note {
    font-size: 0.82rem;
    color: var(--ink-dim);
    font-style: italic;
    margin-top: 0.4rem;
  }

  /* ── Footnote ─────────────────────────────────────────────────── */
  .footnote { font-size: 0.75rem; color: var(--ink-dim); margin-top: 0.5rem; font-style: italic; }

  /* ── Footer ───────────────────────────────────────────────────── */
  footer {
    margin-top: 2rem;
    padding-top: 1rem;
    border-top: 1px solid var(--border);
    font-size: 0.78rem;
    color: var(--ink-dim);
    display: flex;
    gap: 1rem;
    flex-wrap: wrap;
  }

  /* ── Spinner ──────────────────────────────────────────────────── */
  .spinner {
    display: inline-block;
    width: 16px; height: 16px;
    border: 2px solid #5a3a1a;
    border-top-color: var(--candle);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
    vertical-align: middle;
  }
  @keyframes spin { to { transform: rotate(360deg); } }

  /* ── Intro hero ───────────────────────────────────────────────── */
  #intro-screen {
    min-height: 100vh;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    padding: 2rem 1rem;
    position: relative;
    overflow: hidden;
  }
  #intro-canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .intro-content {
    position: relative;
    z-index: 2;
    max-width: 540px;
  }
  .intro-date {
    font-size: 0.85rem;
    color: var(--ember2);
    letter-spacing: 0.15em;
    text-transform: uppercase;
    margin-bottom: 0.5rem;
  }
  .intro-title {
    font-size: clamp(2rem, 7vw, 3.2rem);
    color: var(--candle);
    text-shadow: 0 0 30px rgba(245,200,66,0.6), 0 0 60px rgba(196,74,0,0.4);
    line-height: 1.1;
    margin-bottom: 1.2rem;
  }
  .intro-body {
    font-size: 1rem;
    color: var(--parchment2);
    line-height: 1.7;
    margin-bottom: 2rem;
    max-width: 420px;
    margin-left: auto;
    margin-right: auto;
  }
  .intro-skip {
    position: absolute;
    top: 1rem; right: 1rem;
    background: transparent;
    border: 1px solid var(--border);
    color: var(--ink-dim);
    font-size: 0.8rem;
    min-height: 36px;
    padding: 0.3rem 0.75rem;
    z-index: 3;
  }

  /* ── Match animation ──────────────────────────────────────────── */
  .match-canvases {
    position: relative;
    width: min(100%, 480px);
    margin: 0.75rem auto;
    overflow: visible;
  }
  .match-canvas-top,
  .match-canvas-bottom {
    position: absolute;
    top: 0; left: 0;
    width: 100%;
    transition: transform 0.65s cubic-bezier(0.4, 0, 0.2, 1);
    transform-origin: center center;
  }
  .match-canvas-top canvas,
  .match-canvas-bottom canvas { width: 100%; height: auto; display: block; }
  .match-canvas-top    { transform: translateY(-50%); }
  .match-canvas-bottom { transform: translateY(50%); }
  .match-canvases.verified .match-canvas-top    { transform: translateY(0); }
  .match-canvases.verified .match-canvas-bottom { transform: translateY(0); }
  .match-canvases.tampered .match-canvas-top    { transform: translateY(-40%) translateX(-10px) rotate(-4deg); }
  .match-canvases.tampered .match-canvas-bottom { transform: translateY(40%)  translateX(10px)  rotate(4deg); }

  /* Seam-glow overlay — shown after verified transition */
  .seam-glow {
    position: absolute;
    top: 50%; left: 0;
    width: 100%;
    height: 4px;
    margin-top: -2px;
    background: linear-gradient(90deg, transparent, var(--seam-glow), transparent);
    opacity: 0;
    pointer-events: none;
    z-index: 5;
    border-radius: 2px;
  }
  .match-canvases.verified .seam-glow {
    animation: seam-pulse 1.8s ease-in-out forwards;
  }
  @keyframes seam-pulse {
    0%   { opacity: 0; transform: scaleX(0.1); }
    40%  { opacity: 1; transform: scaleX(1); }
    100% { opacity: 0; transform: scaleX(1); }
  }

  /* ── QR ───────────────────────────────────────────────────────── */
  .qr-wrap { margin-top: 0.75rem; }
  .qr-wrap canvas { border-radius: 5px; width: 280px !important; height: 280px !important; }

  /* ── Burn canvas ──────────────────────────────────────────────── */
  .burn-wrap {
    width: min(100%, 480px);
    margin: 0.75rem auto 0;
    border-radius: 8px;
    overflow: hidden;
  }
  .burn-wrap canvas { width: 100%; height: auto; display: block; }

  /* ── Reduced motion overrides ─────────────────────────────────── */
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.01ms !important;
    }
    .match-canvases.verified .match-canvas-top,
    .match-canvases.verified .match-canvas-bottom { transform: translateY(0) !important; }
    .match-canvases.tampered .match-canvas-top    { transform: translateY(-40%) translateX(-10px) rotate(-4deg) !important; }
    .match-canvases.tampered .match-canvas-bottom { transform: translateY(40%)  translateX(10px)  rotate(4deg)  !important; }
  }

  /* ── V2 Screens ───────────────────────────────────────────────── */
  .v2-container {
    max-width: 600px;
    margin: 0 auto;
    padding: 2rem 1rem;
  }
  @media (max-width: 480px) {
    .v2-container {
      padding: 1.5rem 1rem;
    }
  }

  .hero {
    text-align: center;
    margin-bottom: 2rem;
    padding: 1.5rem;
    background: linear-gradient(160deg, rgba(122, 58, 10, 0.3) 0%, rgba(90, 32, 8, 0.3) 100%);
    border-radius: 8px;
    border: 1px solid var(--border);
  }
  .hero p {
    font-size: 1.1rem;
    color: var(--parchment2);
    margin-bottom: 0.5rem;
  }
  .hero .tagline {
    font-size: 0.95rem;
    color: var(--ink-dim);
    font-style: italic;
  }

  .form-container {
    background: #120d07;
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 1.5rem;
    margin-bottom: 1.5rem;
  }

  .btn-wrapper {
    display: flex;
    gap: 1rem;
    flex-wrap: wrap;
    margin: 1.5rem 0;
    justify-content: center;
  }
  .btn-wrapper button {
    min-height: 48px;
    flex: 1;
    min-width: 120px;
  }

  .success-banner {
    background: #0a2010;
    color: #74d9a0;
    border: 1px solid var(--green);
    border-radius: 8px;
    padding: 1rem;
    margin: 1.5rem 0;
    box-shadow: 0 0 12px rgba(46, 125, 82, 0.35);
    animation: glow-pulse 2s ease-in-out;
  }
  .failure-banner {
    background: #200808;
    color: #f08070;
    border: 1px solid #803020;
    border-radius: 8px;
    padding: 1rem;
    margin: 1.5rem 0;
  }
  @keyframes glow-pulse {
    0%, 100% { box-shadow: 0 0 12px rgba(46, 125, 82, 0.35); }
    50% { box-shadow: 0 0 24px rgba(46, 125, 82, 0.6); }
  }
  @media (prefers-reduced-motion: reduce) {
    .success-banner {
      animation: none;
    }
  }

  .qr-overlay {
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(0, 0, 0, 0.95);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    z-index: 10000;
    padding: 1rem;
  }
  .qr-overlay-content {
    text-align: center;
    max-width: 400px;
  }
  .qr-overlay-title {
    color: var(--candle);
    font-size: 1.2rem;
    margin-bottom: 1rem;
  }
  .qr-overlay-close {
    position: fixed;
    top: 1rem;
    right: 1rem;
    background: rgba(0, 0, 0, 0.8);
    border: 1px solid var(--border);
    color: var(--parchment);
    min-height: 44px;
    padding: 0.5rem 1rem;
    cursor: pointer;
    z-index: 10001;
  }
  .qr-overlay-close:hover {
    background: rgba(0, 0, 0, 0.9);
    border-color: var(--candle);
  }

  /* Responsive adjustments */
  @media (max-width: 375px) {
    h1 { font-size: 1.4rem; }
    h2 { font-size: 1.1rem; }
    button {
      min-height: 44px;
      padding: 0.4rem 1rem;
      font-size: 0.95rem;
    }
    .btn-wrapper {
      gap: 0.5rem;
    }
    .form-grid {
      grid-template-columns: 1fr;
    }
    input, textarea {
      font-size: 16px; /* Prevent zoom on iOS */
    }
  }
`;

