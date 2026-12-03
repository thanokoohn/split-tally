/**
 * voice-parse.ts - pure sentence parser for "Speak the deal" (Part E).
 *
 * parseDeal turns one spoken sentence into the Cut-screen fields it can recognise.
 * No DOM, no network, no randomness. Anything it cannot recognise is left out, so the
 * caller fills ONLY the fields that are present.
 */

export type VoiceLang = 'en-US' | 'ko-KR';

export interface ParsedDeal {
  amount?: number;
  currency?: string;
  memo?: string;
  creditor?: string;
  debtor?: string;
  /** True when the speaker is the borrower. The lender must cut the stick. */
  speakerBorrowed?: boolean;
  problem?: string;
}

export const AMOUNT_PROBLEM = 'Amount must be between 1 and 9999.';

// Same limits as the Cut form.
const MAX_CURRENCY = 8;
const MAX_MEMO = 80;
const MAX_NAME = 30;

/** 'speaker' = I / me / the speaker. A string is a nickname. undefined = not said or unusable. */
type Person = 'speaker' | string | undefined;

interface Draft {
  value: number;
  currency: string;
  memo?: string;
  creditor: Person;
  debtor: Person;
}

function unrecognised(lang: VoiceLang): string {
  const example = lang === 'ko-KR'
    ? '밥에게 점심값으로 50달러 빌려줬어'
    : 'I lent Bob 50 dollars for lunch';
  return `Could not understand that. Try something like "${example}".`;
}

export function parseDeal(text: string, lang: VoiceLang): ParsedDeal {
  const raw = (text ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
  const draft = raw ? (lang === 'ko-KR' ? parseKorean(raw) : parseEnglish(raw)) : null;
  return draft ? finish(draft) : { problem: unrecognised(lang) };
}

function finish(d: Draft): ParsedDeal {
  const out: ParsedDeal = {};
  if (Number.isInteger(d.value) && d.value >= 1 && d.value <= 9999) out.amount = d.value;
  else out.problem = AMOUNT_PROBLEM;

  if (d.currency && d.currency.length <= MAX_CURRENCY) out.currency = d.currency;

  const memo = (d.memo ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_MEMO).trim();
  if (memo) out.memo = memo;

  if (d.creditor && d.creditor !== 'speaker') out.creditor = d.creditor;
  if (d.debtor && d.debtor !== 'speaker') out.debtor = d.debtor;
  if (d.debtor === 'speaker') out.speakerBorrowed = true;
  return out;
}

// ── Shared helpers ─────────────────────────────────────────────────────────

const EDGE_PUNCT = /^[\s.,!?;:"'\u201c\u201d\u2018\u2019]+|[\s.,!?;:"'\u201c\u201d\u2018\u2019]+$/g;

function cleanEdges(s: string): string {
  return s.replace(EDGE_PUNCT, '').replace(/\s+/g, ' ');
}

/** A usable nickname: 1-30 chars, at most 3 words, no digits. Otherwise undefined. */
function cleanName(s: string | undefined, capitalise: boolean): string | undefined {
  if (!s) return undefined;
  let n = cleanEdges(s);
  if (!n || n.length > MAX_NAME || /\d/.test(n) || n.split(' ').length > 3) return undefined;
  if (capitalise && n === n.toLowerCase()) {
    n = n.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }
  return n;
}

// ── English ────────────────────────────────────────────────────────────────

const EN_SMALL = new Map<string, number>([
  ['zero', 0], ['one', 1], ['two', 2], ['three', 3], ['four', 4], ['five', 5], ['six', 6],
  ['seven', 7], ['eight', 8], ['nine', 9], ['ten', 10], ['eleven', 11], ['twelve', 12],
  ['thirteen', 13], ['fourteen', 14], ['fifteen', 15], ['sixteen', 16], ['seventeen', 17],
  ['eighteen', 18], ['nineteen', 19],
  ['twenty', 20], ['thirty', 30], ['forty', 40], ['fourty', 40], ['fifty', 50],
  ['sixty', 60], ['seventy', 70], ['eighty', 80], ['ninety', 90],
]);

const EN_CURRENCY = new Map<string, string>([
  ['dollar', 'USD'], ['dollars', 'USD'], ['buck', 'USD'], ['bucks', 'USD'],
  ['euro', 'EUR'], ['euros', 'EUR'],
  ['pound', 'GBP'], ['pounds', 'GBP'],
  ['won', 'KRW'], ['yen', 'JPY'],
  ['shilling', 'shilling'], ['shillings', 'shilling'],
  ['usd', 'USD'], ['eur', 'EUR'], ['gbp', 'GBP'], ['krw', 'KRW'], ['jpy', 'JPY'],
]);

const byLengthDesc = (a: string, b: string): number => b.length - a.length;
const EN_NUM_WORDS = [...EN_SMALL.keys(), 'hundred', 'thousand'].sort(byLengthDesc).join('|');
const EN_NUM_PHRASE =
  `(?:\\d+|(?:a\\s+(?=hundred|thousand)\\s*)?(?:${EN_NUM_WORDS})(?:[\\s-]+(?:and\\s+)?(?:${EN_NUM_WORDS}))*)`;
const EN_CUR_WORDS = [...EN_CURRENCY.keys()].sort(byLengthDesc).join('|');
const EN_AMOUNT = new RegExp(`(?<![\\w.])(${EN_NUM_PHRASE})\\s*(${EN_CUR_WORDS})(?!\\w)`, 'i');

const EN_VERB = /^(?:(.+?)\s+)?(lent|loaned|owes|owe|borrowed)\b(?:\s+(.+))?$/i;
const EN_AFTER = /^(?:(?:to|from)\s+(.+?)(?=\s+for\s|$))?\s*(?:for\s+(.+))?$/i;
const EN_FILLER = /^(?:(?:so|well|okay|ok|hey|um|uh|yes|yeah|and|then)[\s,]+)+/i;
const EN_SPEAKER = /^(?:i|me|myself)$/i;

function preprocessEnglish(s: string): string {
  return s
    .replace(/(\d),(?=\d{3}(?!\d))/g, '$1')
    .replace(/\$\s*(\d+)/g, '$1 dollars')
    .replace(/\u20ac\s*(\d+)/g, '$1 euros')
    .replace(/\u00a3\s*(\d+)/g, '$1 pounds')
    .replace(/\u20a9\s*(\d+)/g, '$1 won')
    .replace(/\u00a5\s*(\d+)/g, '$1 yen');
}

function englishNumber(phrase: string): number {
  const p = phrase.trim().toLowerCase();
  if (/^\d+$/.test(p)) return parseInt(p, 10);
  let total = 0;
  let current = 0;
  for (const w of p.split(/[\s-]+/)) {
    const small = EN_SMALL.get(w);
    if (small !== undefined) current += small;
    else if (w === 'hundred') current = (current || 1) * 100;
    else if (w === 'thousand') { total += (current || 1) * 1000; current = 0; }
  }
  return total + current;
}

function enPerson(s: string | undefined): Person {
  if (!s) return undefined;
  const t = cleanEdges(s).replace(/^(?:to|from)\s+/i, '');
  if (EN_SPEAKER.test(t)) return 'speaker';
  return cleanName(t, true);
}

function enArticleless(s: string): string {
  return s.replace(/^(?:a|an|the|my|some)\s+/i, '');
}

function parseEnglish(raw: string): Draft | null {
  const text = preprocessEnglish(raw);
  const m = EN_AMOUNT.exec(text);
  if (!m) return null;

  const before = cleanEdges(text.slice(0, m.index)).replace(EN_FILLER, '');
  const after = cleanEdges(text.slice(m.index + m[0].length));

  const vm = EN_VERB.exec(before);
  if (!vm) return null;

  const verb = vm[2].toLowerCase();
  const am = EN_AFTER.exec(after);

  const subject: Person = vm[1] ? enPerson(vm[1]) : 'speaker';
  const other: Person = (vm[3] ? enPerson(vm[3]) : undefined) ?? (am?.[1] ? enPerson(am[1]) : undefined);
  const memo = am?.[2] ? enArticleless(cleanEdges(am[2])) : undefined;

  const lender = verb === 'lent' || verb === 'loaned';
  return {
    value: englishNumber(m[1]),
    currency: EN_CURRENCY.get(m[2].toLowerCase()) ?? '',
    memo,
    creditor: lender ? subject : other,
    debtor: lender ? other : subject,
  };
}

// ── Korean ─────────────────────────────────────────────────────────────────

const KO_CURRENCY = new Map<string, string>([
  ['달러', 'USD'], ['불', 'USD'], ['유로', 'EUR'], ['파운드', 'GBP'], ['원', 'KRW'], ['엔', 'JPY'],
]);

const KO_DIGITS = new Map<string, number>([
  ['영', 0], ['공', 0], ['일', 1], ['이', 2], ['삼', 3], ['사', 4],
  ['오', 5], ['육', 6], ['칠', 7], ['팔', 8], ['구', 9],
]);
const KO_UNITS = new Map<string, number>([['십', 10], ['백', 100], ['천', 1000]]);

const KO_PIECE = '(?:\\d[\\d,]*|[영공일이삼사오육칠팔구십백천만])';
// Whitespace inside a number is allowed only after a unit (5만 3천), so "밥이 50달러" is not read as "이 50".
const KO_AMOUNT_SRC = `(${KO_PIECE}(?:(?:(?<=[십백천만])\\s*)?${KO_PIECE})*)\\s*(달러|유로|파운드|원|엔|불)`;

const KO_LENT = /빌려\s*줬|빌려\s*주|빌려\s*드|꿔\s*줬|꿔\s*주|빌려줌/;
const KO_BORROWED = /빌렸|빌려\s*왔|빌려\s*받|꿨|꿔\s*왔|꿔\s*받|빌림/;
const KO_RECIPIENT = /(^|\s)([^\s]+?)(에게서|한테서|에게|한테|께)(?=\s|$)/;
const KO_SUBJECT = /(^|\s)([^\s]+?)(이|가|은|는)(?=\s|$)/;
const KO_SPEAKER_WORDS = new Set(['나', '저', '내', '제', '난', '전', '우리']);
const HANGUL = /[\uAC00-\uD7A3]/;

function koreanNumber(run: string): number {
  const s = run.replace(/[\s,]/g, '');
  let total = 0;
  let section = 0;
  let num = 0;
  let buf = '';
  const flush = (): void => {
    if (buf) { num = parseInt(buf, 10); buf = ''; }
  };
  for (const ch of s) {
    if (ch >= '0' && ch <= '9') { buf += ch; continue; }
    const digit = KO_DIGITS.get(ch);
    if (digit !== undefined) { flush(); num = digit; continue; }
    const unit = KO_UNITS.get(ch);
    if (unit !== undefined) { flush(); section += (num || 1) * unit; num = 0; continue; }
    if (ch === '만') { flush(); section += num; total += (section || 1) * 10000; section = 0; num = 0; }
  }
  flush();
  return total + section + num;
}

function findKoreanAmount(text: string): { value: number; currency: string; index: number; length: number } | null {
  const re = new RegExp(KO_AMOUNT_SRC, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const run = m[1];
    const prev = m.index > 0 ? text.charAt(m.index - 1) : '';
    const value = koreanNumber(run);
    // "공원" (park) is not 0 won, and a numeral glued to the end of a word is not a number.
    const gluedToWord = HANGUL.test(run.charAt(0)) && HANGUL.test(prev);
    if (value === 0 || gluedToWord) { re.lastIndex = m.index + 1; continue; }
    return { value, currency: KO_CURRENCY.get(m[2]) ?? '', index: m.index, length: m[0].length };
  }
  return null;
}

function koPerson(s: string | undefined): Person {
  if (!s) return undefined;
  const t = cleanEdges(s);
  if (KO_SPEAKER_WORDS.has(t)) return 'speaker';
  return cleanName(t, false);
}

function parseKorean(raw: string): Draft | null {
  const text = raw.replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
  const amt = findKoreanAmount(text);
  if (!amt) return null;

  const before = text.slice(0, amt.index).trim();
  const after = text.slice(amt.index + amt.length).trim();

  const lentAt = KO_LENT.exec(after);
  const borrowedAt = lentAt ? null : KO_BORROWED.exec(after);
  const verbAt = lentAt ?? borrowedAt;
  if (!verbAt) return null;

  const afterBody = after.slice(0, verbAt.index).replace(/^(?:만큼|를|을|만|씩)\s*/, '').trim();
  let body = `${before} ${afterBody}`.replace(/\s+/g, ' ').trim();

  // Other party: "밥에게", "민수한테", "나한테", "밥한테서"
  let other: Person;
  const rm = KO_RECIPIENT.exec(body);
  if (rm) {
    other = koPerson(rm[2]);
    body = `${body.slice(0, rm.index)} ${body.slice(rm.index + rm[0].length)}`.replace(/\s+/g, ' ').trim();
  }

  // Subject: "내가", "제가", "밥이". The speaker is assumed when none is said.
  let subject: Person = 'speaker';
  const sm = KO_SUBJECT.exec(body);
  if (sm) {
    subject = koPerson(sm[2]);
    body = `${body.slice(0, sm.index)} ${body.slice(sm.index + sm[0].length)}`.replace(/\s+/g, ' ').trim();
  }
  body = body.split(' ').filter(w => !KO_SPEAKER_WORDS.has(w)).join(' ');

  const memo = body.replace(/(?:으로|로)$/, '').trim();

  const lender = lentAt !== null;
  return {
    value: amt.value,
    currency: amt.currency,
    memo,
    creditor: lender ? subject : other,
    debtor: lender ? other : subject,
  };
}
