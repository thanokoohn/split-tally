/**
 * voice.ts - "Speak the deal" button for the Cut screen (Part E).
 *
 * Uses the browser's SpeechRecognition (or webkitSpeechRecognition). Recognised words are
 * parsed by voice-parse.ts and written into the existing Cut form fields. The form is
 * never submitted from here: the user checks the fields and presses "Cut the Stick".
 * All user and transcript text is written with textContent.
 */

import { parseDeal } from './voice-parse';
import type { ParsedDeal, VoiceLang } from './voice-parse';

// Minimal typings: SpeechRecognition is not part of lib.dom.
interface SpeechRecAlternative { transcript: string }
interface SpeechRecEvent { results: ArrayLike<ArrayLike<SpeechRecAlternative>> }
interface SpeechRecErrorEvent { error?: string }
interface SpeechRec {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechRecEvent) => void) | null;
  onerror: ((e: SpeechRecErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type SpeechRecCtor = new () => SpeechRec;

export function getSpeechRecognition(): SpeechRecCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecCtor;
    webkitSpeechRecognition?: SpeechRecCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const IDLE_LABEL = 'Speak the deal';
const LISTENING_LABEL = 'Listening... tap to stop';
const PRIVACY_TEXT =
  'Voice uses your browser\'s speech service, which may send audio to its vendor. The stick itself uses no server.';
const CHECK_TEXT = 'Check the fields, then press Cut the Stick.';

const LISTEN_LIMIT_MS = 20000;
const STOP_LIMIT_MS = 4000;

const FIELD_IDS: ReadonlyArray<[keyof ParsedDeal, string]> = [
  ['amount', 'f-amount'],
  ['currency', 'f-currency'],
  ['memo', 'f-memo'],
  ['creditor', 'f-creditor'],
  ['debtor', 'f-debtor'],
];

const HIGHLIGHT_CLASS = 'voice-filled';

function errorMessage(code: string | undefined): string | null {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone access was blocked. Allow the microphone for this site, then try again.';
    case 'no-speech':
      return 'I did not hear anything. Tap the button and speak again.';
    case 'network':
      return 'The browser\'s speech service could not be reached. Check your connection and try again.';
    case 'audio-capture':
      return 'No microphone was found. Connect one, or type the values.';
    case 'aborted':
      return null;
    default:
      return `Voice input failed${code ? ` (${code})` : ''}. Try again, or type the values.`;
  }
}

export function mountVoiceInput(container: HTMLElement): void {
  container.textContent = '';

  const box = document.createElement('div');
  box.style.cssText = 'max-width: 600px; margin: 0 auto 2rem; padding: 0 1rem;';
  container.appendChild(box);

  const Ctor = getSpeechRecognition();
  if (!Ctor) {
    const p = document.createElement('p');
    p.id = 'voice-unavailable';
    p.style.cssText = 'font-size: 0.8rem; opacity: 0.75; margin: 0;';
    p.textContent = 'Voice input is not available in this browser.';
    box.appendChild(p);
    return;
  }

  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'btn-voice';
  button.className = 'btn-primary';
  button.style.cssText = 'width: 100%; font-size: 1.15rem; padding: 1.1rem;';
  button.textContent = IDLE_LABEL;
  box.appendChild(button);

  const langRow = document.createElement('div');
  langRow.style.cssText = 'margin-top: 0.5rem; font-size: 0.85rem;';
  const langLabel = document.createElement('label');
  langLabel.htmlFor = 'voice-lang';
  langLabel.textContent = 'Language: ';
  const select = document.createElement('select');
  select.id = 'voice-lang';
  select.style.cssText = 'font-size: 0.85rem; padding: 0.2rem;';
  const options: Array<[VoiceLang, string]> = [
    ['en-US', 'English (en-US)'],
    ['ko-KR', '\ud55c\uad6d\uc5b4 (ko-KR)'],
  ];
  for (const [value, label] of options) {
    const o = document.createElement('option');
    o.value = value;
    o.textContent = label;
    select.appendChild(o);
  }
  langRow.appendChild(langLabel);
  langRow.appendChild(select);
  box.appendChild(langRow);

  const privacy = document.createElement('p');
  privacy.id = 'voice-privacy';
  privacy.style.cssText = 'font-size: 0.8rem; opacity: 0.75; margin: 0.5rem 0 0;';
  privacy.textContent = PRIVACY_TEXT;
  box.appendChild(privacy);

  const output = document.createElement('div');
  output.id = 'voice-output';
  output.setAttribute('aria-live', 'polite');
  output.style.cssText = 'margin-top: 0.75rem;';
  box.appendChild(output);

  // ── State ────────────────────────────────────────────────────────────────

  let rec: SpeechRec | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let gotResult = false;
  let gotError = false;

  function clearTimer(): void {
    if (timer !== null) { clearTimeout(timer); timer = null; }
  }

  function setIdle(): void {
    clearTimer();
    rec = null;
    button.disabled = false;
    button.textContent = IDLE_LABEL;
    button.setAttribute('aria-pressed', 'false');
    select.disabled = false;
  }

  function setListening(): void {
    button.disabled = false;
    button.textContent = LISTENING_LABEL;
    button.setAttribute('aria-pressed', 'true');
    select.disabled = true;
  }

  /** Last resort so the button can never stay stuck on "Listening...". */
  function armWatchdog(ms: number): void {
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      const stuck = rec;
      setIdle();
      try { stuck?.abort(); } catch { /* already stopped */ }
      showMessage('Voice input timed out. Tap the button to try again.', 'error');
    }, ms);
  }

  function clearOutput(): void {
    output.textContent = '';
  }

  function showMessage(text: string, kind: 'heard' | 'note' | 'warn' | 'error'): void {
    const p = document.createElement('p');
    p.className = `voice-${kind}`;
    p.style.cssText = 'margin: 0.35rem 0; font-size: 0.9rem;';
    if (kind === 'error') p.style.color = '#f87171';
    if (kind === 'warn') p.style.color = '#f5c842';
    if (kind === 'heard') p.style.fontStyle = 'italic';
    p.textContent = text;
    output.appendChild(p);
  }

  function clearHighlights(): void {
    for (const [, id] of FIELD_IDS) {
      const input = document.getElementById(id);
      if (input) unhighlight(input);
    }
  }

  function unhighlight(input: HTMLElement): void {
    input.classList.remove(HIGHLIGHT_CLASS);
    input.style.outline = '';
    input.style.boxShadow = '';
  }

  function highlight(input: HTMLInputElement): void {
    input.classList.add(HIGHLIGHT_CLASS);
    input.style.outline = '2px solid #f5c842';
    input.style.boxShadow = '0 0 8px rgba(245, 200, 66, 0.6)';
    // The user edits the field: it is theirs again.
    input.addEventListener('input', () => unhighlight(input), { once: true });
  }

  function applyParsed(parsed: ParsedDeal): number {
    let filled = 0;
    for (const [key, id] of FIELD_IDS) {
      const value = parsed[key];
      if (value === undefined) continue;
      const input = document.getElementById(id) as HTMLInputElement | null;
      if (!input) continue;
      input.value = String(value);
      highlight(input);
      filled++;
    }
    return filled;
  }

  function handleTranscript(transcript: string, lang: VoiceLang): void {
    clearOutput();
    clearHighlights();
    showMessage(`Heard: ${transcript}`, 'heard');

    const parsed = parseDeal(transcript, lang);
    const filled = applyParsed(parsed);

    if (parsed.problem) showMessage(parsed.problem, 'error');
    if (parsed.speakerBorrowed) {
      const lender = parsed.creditor ? parsed.creditor : 'the lender';
      showMessage(`The lender cuts the stick. Ask ${lender} to cut it.`, 'warn');
    }
    if (filled > 0) showMessage(CHECK_TEXT, 'note');
  }

  function start(): void {
    clearOutput();
    clearHighlights();
    gotResult = false;
    gotError = false;

    const lang = (select.value === 'ko-KR' ? 'ko-KR' : 'en-US') as VoiceLang;
    let r: SpeechRec;
    try {
      r = new Ctor!();
      r.lang = lang;
      r.continuous = false;
      r.interimResults = false;
      r.maxAlternatives = 1;

      r.onresult = (e) => {
        if (rec !== r) return;
        const parts: string[] = [];
        for (let i = 0; i < e.results.length; i++) {
          const alt = e.results[i][0];
          if (alt && alt.transcript) parts.push(alt.transcript);
        }
        const transcript = parts.join(' ').replace(/\s+/g, ' ').trim();
        if (!transcript) return;
        gotResult = true;
        setIdle();
        handleTranscript(transcript, lang);
      };
      r.onerror = (e) => {
        if (rec !== r) return;
        gotError = true;
        setIdle();
        const msg = errorMessage(e.error);
        if (msg) showMessage(msg, 'error');
      };
      r.onend = () => {
        if (rec !== r) return;
        const silent = !gotResult && !gotError;
        setIdle();
        if (silent) showMessage(errorMessage('no-speech') as string, 'error');
      };

      rec = r;
      setListening();
      armWatchdog(LISTEN_LIMIT_MS);
      r.start();
    } catch {
      setIdle();
      showMessage('Could not start voice input. Try again, or type the values.', 'error');
    }
  }

  button.addEventListener('click', () => {
    if (rec) {
      // Second tap: stop listening. Results (if any) still arrive through onresult.
      const current = rec;
      armWatchdog(STOP_LIMIT_MS);
      try { current.stop(); } catch { setIdle(); }
      return;
    }
    start();
  });
}
