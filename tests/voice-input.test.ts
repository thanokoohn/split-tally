// @vitest-environment jsdom
/**
 * Part E - Speak the deal: Cut-screen voice input with a fake SpeechRecognition
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { mountVoiceInput } from '../src/voice';

type Handler<T> = ((e: T) => void) | null;

class FakeRecognition {
  static instances: FakeRecognition[] = [];
  static throwOnStart = false;

  lang = '';
  continuous = true;
  interimResults = true;
  maxAlternatives = 0;
  onresult: Handler<unknown> = null;
  onerror: Handler<unknown> = null;
  onend: (() => void) | null = null;
  started = false;
  stopped = false;
  aborted = false;

  constructor() { FakeRecognition.instances.push(this); }
  start(): void {
    if (FakeRecognition.throwOnStart) throw new Error('InvalidStateError');
    this.started = true;
  }
  stop(): void { this.stopped = true; this.onend?.(); }
  abort(): void { this.aborted = true; }

  say(transcript: string): void {
    this.onresult?.({ results: [[{ transcript }]] });
  }
  fail(error: string): void { this.onerror?.({ error }); }
  end(): void { this.onend?.(); }
}

const w = window as unknown as Record<string, unknown>;

function installFake(): void {
  FakeRecognition.instances = [];
  FakeRecognition.throwOnStart = false;
  w.SpeechRecognition = FakeRecognition;
}

function removeApi(): void {
  delete w.SpeechRecognition;
  delete w.webkitSpeechRecognition;
}

const FIELD_HTML = `
  <input id="f-amount" type="number" value="50">
  <input id="f-currency" type="text" value="USD">
  <input id="f-memo" type="text" value="Lunch split">
  <input id="f-creditor" type="text" value="Alice">
  <input id="f-debtor" type="text" value="Bob">
  <button type="button" id="btn-cut">Cut the Stick</button>
`;

function field(id: string): HTMLInputElement {
  return document.getElementById(id) as HTMLInputElement;
}
function button(): HTMLButtonElement {
  return document.getElementById('btn-voice') as HTMLButtonElement;
}
function outputText(): string {
  return document.getElementById('voice-output')?.textContent ?? '';
}
function last(): FakeRecognition {
  return FakeRecognition.instances[FakeRecognition.instances.length - 1];
}

let cutClicks = 0;
let submits = 0;
const onSubmit = (): void => { submits++; };

beforeEach(() => {
  document.body.innerHTML = `<div id="voice-area"></div>${FIELD_HTML}`;
  cutClicks = 0;
  submits = 0;
  field('btn-cut').addEventListener('click', () => { cutClicks++; });
  document.addEventListener('submit', onSubmit, true);
  installFake();
  mountVoiceInput(document.getElementById('voice-area') as HTMLElement);
});

afterEach(() => {
  document.removeEventListener('submit', onSubmit, true);
  vi.useRealTimers();
  removeApi();
  document.body.innerHTML = '';
});

describe('voice input availability', () => {
  it('shows the unavailable line when the API is missing', () => {
    removeApi();
    mountVoiceInput(document.getElementById('voice-area') as HTMLElement);
    expect(document.getElementById('voice-unavailable')?.textContent)
      .toBe('Voice input is not available in this browser.');
    expect(button()).toBeNull();
    expect(document.getElementById('voice-lang')).toBeNull();
  });

  it('accepts the webkit-prefixed API', () => {
    removeApi();
    w.webkitSpeechRecognition = FakeRecognition;
    mountVoiceInput(document.getElementById('voice-area') as HTMLElement);
    expect(button()).not.toBeNull();
    expect(document.getElementById('voice-unavailable')).toBeNull();
  });

  it('shows the button, language choice and privacy line when available', () => {
    expect(button().textContent).toBe('Speak the deal');
    const select = document.getElementById('voice-lang') as HTMLSelectElement;
    expect(Array.from(select.options).map(o => o.value)).toEqual(['en-US', 'ko-KR']);
    expect(select.options[0].textContent).toBe('English (en-US)');
    expect(select.options[1].textContent).toContain('ko-KR');
    expect(document.getElementById('voice-privacy')?.textContent).toBe(
      'Voice uses your browser\'s speech service, which may send audio to its vendor. The stick itself uses no server.');
  });
});

describe('voice input result', () => {
  it('fills only the recognised fields, highlights them, and never submits', () => {
    button().click();
    expect(button().textContent).toBe('Listening... tap to stop');
    expect(last().started).toBe(true);
    expect(last().lang).toBe('en-US');
    expect(last().continuous).toBe(false);

    last().say('I lent Carl 75 euros for tickets');

    expect(field('f-amount').value).toBe('75');
    expect(field('f-currency').value).toBe('EUR');
    expect(field('f-memo').value).toBe('tickets');
    expect(field('f-debtor').value).toBe('Carl');
    expect(field('f-creditor').value).toBe('Alice'); // "I" leaves the creditor alone

    for (const id of ['f-amount', 'f-currency', 'f-memo', 'f-debtor']) {
      expect(field(id).classList.contains('voice-filled')).toBe(true);
    }
    expect(field('f-creditor').classList.contains('voice-filled')).toBe(false);

    expect(outputText()).toContain('Heard: I lent Carl 75 euros for tickets');
    expect(outputText()).toContain('Check the fields, then press Cut the Stick.');

    expect(cutClicks).toBe(0);
    expect(submits).toBe(0);
    expect(button().textContent).toBe('Speak the deal');
    expect(button().disabled).toBe(false);

    last().end(); // the late "end" event changes nothing
    expect(button().textContent).toBe('Speak the deal');
    expect(field('f-amount').value).toBe('75');
    expect(cutClicks).toBe(0);
  });

  it('removes the highlight when the user edits the field', () => {
    button().click();
    last().say('I lent Carl 75 euros for tickets');
    field('f-memo').dispatchEvent(new Event('input', { bubbles: true }));
    expect(field('f-memo').classList.contains('voice-filled')).toBe(false);
    expect(field('f-amount').classList.contains('voice-filled')).toBe(true);
  });

  it('uses the chosen language', () => {
    const select = document.getElementById('voice-lang') as HTMLSelectElement;
    select.value = 'ko-KR';
    button().click();
    expect(last().lang).toBe('ko-KR');
    last().say('민수한테 택시비 8000원 빌려줬어');
    expect(field('f-amount').value).toBe('8000');
    expect(field('f-currency').value).toBe('KRW');
    expect(field('f-memo').value).toBe('택시비');
    expect(field('f-debtor').value).toBe('민수');
    expect(field('f-creditor').value).toBe('Alice');
    expect(cutClicks).toBe(0);
  });

  it('warns that the lender cuts the stick when the speaker borrowed', () => {
    button().click();
    last().say('I borrowed 20 dollars from Carol for a taxi');
    expect(field('f-creditor').value).toBe('Carol');
    expect(field('f-debtor').value).toBe('Bob'); // the speaker's own field is unchanged
    expect(field('f-amount').value).toBe('20');
    expect(field('f-memo').value).toBe('taxi');
    expect(outputText()).toContain('The lender cuts the stick. Ask Carol to cut it.');
    expect(outputText()).toContain('Check the fields, then press Cut the Stick.');
    expect(cutClicks).toBe(0);
  });

  it('does not fill an amount outside 1-9999 and says so', () => {
    button().click();
    last().say('I lent Dave 50000 won for dinner');
    expect(field('f-amount').value).toBe('50'); // unchanged
    expect(field('f-amount').classList.contains('voice-filled')).toBe(false);
    expect(field('f-debtor').value).toBe('Dave');
    expect(outputText()).toContain('Amount must be between 1 and 9999.');
  });

  it('changes nothing for a sentence it cannot parse', () => {
    button().click();
    last().say('purple monkey dishwasher');
    expect(field('f-amount').value).toBe('50');
    expect(field('f-currency').value).toBe('USD');
    expect(field('f-memo').value).toBe('Lunch split');
    expect(field('f-creditor').value).toBe('Alice');
    expect(field('f-debtor').value).toBe('Bob');
    expect(document.querySelectorAll('.voice-filled')).toHaveLength(0);
    expect(outputText()).toContain('Heard: purple monkey dishwasher');
    expect(outputText()).toContain('Could not understand that.');
    expect(outputText()).not.toContain('Check the fields');
    expect(button().disabled).toBe(false);
  });

  it('shows the transcript as text, not markup', () => {
    button().click();
    last().say('<img src=x onerror=alert(1)>');
    expect(document.querySelector('#voice-output img')).toBeNull();
    expect(outputText()).toContain('Heard: <img src=x onerror=alert(1)>');
  });
});

describe('voice input errors', () => {
  const cases: Array<[string, RegExp]> = [
    ['not-allowed', /microphone/i],
    ['service-not-allowed', /microphone/i],
    ['no-speech', /did not hear/i],
    ['network', /speech service/i],
    ['audio-capture', /microphone/i],
    ['something-odd', /something-odd/],
  ];

  for (const [code, pattern] of cases) {
    it(`shows a message for "${code}" and re-enables the button`, () => {
      button().click();
      expect(button().textContent).toBe('Listening... tap to stop');

      last().fail(code);
      last().end(); // browsers fire end after error

      expect(outputText()).toMatch(pattern);
      expect(button().disabled).toBe(false);
      expect(button().textContent).toBe('Speak the deal');
      expect(field('f-amount').value).toBe('50');
      expect(cutClicks).toBe(0);

      // and the button works again
      button().click();
      expect(FakeRecognition.instances).toHaveLength(2);
      expect(button().textContent).toBe('Listening... tap to stop');
    });
  }

  it('shows a message when recognition ends without any result', () => {
    button().click();
    last().end();
    expect(outputText()).toMatch(/did not hear/i);
    expect(button().textContent).toBe('Speak the deal');
    expect(button().disabled).toBe(false);
  });

  it('recovers when start() throws', () => {
    FakeRecognition.throwOnStart = true;
    button().click();
    expect(outputText()).toMatch(/could not start/i);
    expect(button().textContent).toBe('Speak the deal');
    expect(button().disabled).toBe(false);
  });

  it('stops listening on the second tap', () => {
    button().click();
    const rec = last();
    button().click();
    expect(rec.stopped).toBe(true);
    expect(button().textContent).toBe('Speak the deal');
    expect(button().disabled).toBe(false);
  });

  it('never stays stuck: a watchdog resets the button if no event ever arrives', () => {
    vi.useFakeTimers();
    button().click();
    expect(button().textContent).toBe('Listening... tap to stop');
    vi.advanceTimersByTime(25000);
    expect(button().textContent).toBe('Speak the deal');
    expect(button().disabled).toBe(false);
    expect(last().aborted).toBe(true);
    expect(outputText()).toMatch(/timed out/i);
  });
});

describe('Cut screen wiring', () => {
  it('puts the voice block above the form', async () => {
    const { renderCutScreen } = await import('../src/screens/cut');
    const root = document.createElement('div');
    document.body.innerHTML = '';
    document.body.appendChild(root);
    await renderCutScreen(root);

    const voice = root.querySelector('#btn-voice') as HTMLElement;
    const form = root.querySelector('.form-container') as HTMLElement;
    expect(voice).not.toBeNull();
    expect(form).not.toBeNull();
    expect(voice.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows the unavailable line on the Cut screen without the API', async () => {
    removeApi();
    const { renderCutScreen } = await import('../src/screens/cut');
    const root = document.createElement('div');
    document.body.innerHTML = '';
    document.body.appendChild(root);
    await renderCutScreen(root);
    expect(root.querySelector('#voice-unavailable')?.textContent)
      .toBe('Voice input is not available in this browser.');
    expect(root.querySelector('#btn-voice')).toBeNull();
  });
});
