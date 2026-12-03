import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Guards against mojibake and stray control characters in project files.
// Bad characters are built from char codes so this file never contains them.

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SCAN_DIRS = ['src', 'public', 'tests'];
const SCAN_FILES = ['index.html'];
const EXTENSIONS = new Set(['.ts', '.js', '.html', '.json', '.webmanifest', '.svg']);
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git']);

const REPLACEMENT_CHAR = String.fromCharCode(0xfffd);
const TAB = 0x09;
const LF = 0x0a;
const CR = 0x0d;

function isBadControl(code: number): boolean {
  if (code < 0x20) return code !== TAB && code !== LF && code !== CR;
  return code >= 0x7f && code <= 0x9f;
}

function walk(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(join(dir, entry.name), out);
    } else if (entry.isFile() && EXTENSIONS.has(extname(entry.name).toLowerCase())) {
      out.push(join(dir, entry.name));
    }
  }
}

function collectFiles(): string[] {
  const files: string[] = [];
  for (const d of SCAN_DIRS) {
    const full = join(ROOT, d);
    if (existsSync(full) && statSync(full).isDirectory()) walk(full, files);
  }
  for (const f of SCAN_FILES) {
    const full = join(ROOT, f);
    if (existsSync(full)) files.push(full);
  }
  return files;
}

function rel(file: string): string {
  return relative(ROOT, file).split('\\').join('/');
}

/** Line number (1-based) of the first line that is not valid UTF-8, or 0. */
function firstInvalidUtf8Line(buf: Buffer): number {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let line = 1;
  let start = 0;
  for (let i = 0; i <= buf.length; i++) {
    if (i === buf.length || buf[i] === LF) {
      try {
        decoder.decode(buf.subarray(start, i));
      } catch {
        return line;
      }
      line++;
      start = i + 1;
    }
  }
  return 0;
}

/**
 * Lines (1-based) where a string literal starts with two question marks.
 * A small scanner skips comments and regex literals so the nullish
 * operator and apostrophes in comments are not flagged.
 */
export function findQuestionMarkLiterals(text: string): number[] {
  const hits: number[] = [];
  const n = text.length;
  const regexPrefix = '(,=:[!&|?{};+-*%<>~^';
  let line = 1;
  let i = 0;
  let lastSig = '';

  while (i < n) {
    const c = text[i];
    const d = text[i + 1];

    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (c === '/' && d === '/') {
      while (i < n && text[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && d === '*') {
      i += 2;
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) {
        if (text[i] === '\n') line++;
        i++;
      }
      i += 2;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      if (text[i + 1] === '?' && text[i + 2] === '?') hits.push(line);
      i++;
      while (i < n) {
        const s = text[i];
        if (s === '\\') {
          if (text[i + 1] === '\n') line++;
          i += 2;
          continue;
        }
        if (s === c) {
          i++;
          break;
        }
        if (s === '\n') {
          if (c !== '`') break; // unterminated plain string
          line++;
        }
        i++;
      }
      lastSig = c;
      continue;
    }
    if (c === '/' && (lastSig === '' || regexPrefix.includes(lastSig))) {
      i++;
      let inClass = false;
      while (i < n) {
        const s = text[i];
        if (s === '\\') {
          i += 2;
          continue;
        }
        if (s === '\n') break;
        if (s === '[') inClass = true;
        else if (s === ']') inClass = false;
        else if (s === '/' && !inClass) {
          i++;
          break;
        }
        i++;
      }
      lastSig = ')';
      continue;
    }
    if (c !== ' ' && c !== '\t' && c !== '\r') lastSig = c;
    i++;
  }
  return hits;
}

/** Simple check for non-script files in src/: a quote directly followed by two question marks. */
function findQuestionMarkQuotesSimple(text: string): number[] {
  const hits: number[] = [];
  const lines = text.split('\n');
  const re = /["'`]\?\?/;
  lines.forEach((l, idx) => {
    if (re.test(l)) hits.push(idx + 1);
  });
  return hits;
}

function inSrc(file: string): boolean {
  return rel(file).startsWith('src/');
}

function checkFile(file: string): string[] {
  const name = rel(file);
  const problems: string[] = [];
  const buf = readFileSync(file);

  const badLine = firstInvalidUtf8Line(buf);
  if (badLine > 0) {
    problems.push(`${name}:${badLine}: not valid UTF-8`);
    return problems; // decoded text would be unreliable
  }

  const text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  const lines = text.split('\n');
  lines.forEach((l, idx) => {
    const lineNo = idx + 1;
    if (l.includes(REPLACEMENT_CHAR)) {
      problems.push(`${name}:${lineNo}: contains U+FFFD replacement character`);
    }
    for (let k = 0; k < l.length; k++) {
      const code = l.charCodeAt(k);
      if (isBadControl(code)) {
        const hex = code.toString(16).toUpperCase().padStart(4, '0');
        problems.push(`${name}:${lineNo}: control character U+${hex} at column ${k + 1}`);
        break;
      }
    }
  });

  if (inSrc(file)) {
    const ext = extname(file).toLowerCase();
    const hits =
      ext === '.ts' || ext === '.js'
        ? findQuestionMarkLiterals(text)
        : findQuestionMarkQuotesSimple(text);
    for (const lineNo of hits) {
      problems.push(`${name}:${lineNo}: string literal starts with "??" (likely mojibake)`);
    }
  }
  return problems;
}

const files = collectFiles();

describe('encoding guard', () => {
  it('finds the files to check', () => {
    const names = files.map(rel);
    expect(names).toContain('index.html');
    expect(names.some((n) => n.startsWith('src/'))).toBe(true);
    expect(names.some((n) => n.startsWith('tests/'))).toBe(true);
  });

  it.each(files.map((f) => [rel(f), f] as const))('%s is clean', (_name, file) => {
    const problems = checkFile(file);
    expect(problems, problems.join('\n')).toEqual([]);
  });
});

describe('question-mark literal scanner', () => {
  it('does not flag the nullish operator', () => {
    expect(findQuestionMarkLiterals("const a = x ?? 'y';")).toEqual([]);
    expect(findQuestionMarkLiterals("const a = b??'y';")).toEqual([]);
    expect(findQuestionMarkLiterals("const a = '';\nconst b = c ??'z';")).toEqual([]);
  });

  it('flags string literals that start with two question marks', () => {
    expect(findQuestionMarkLiterals('const a = "??";')).toEqual([1]);
    expect(findQuestionMarkLiterals("x\nconst a = '?? done';")).toEqual([2]);
    expect(findQuestionMarkLiterals("const a = 'a' + `?? x`;")).toEqual([1]);
  });

  it('ignores comments and regex literals', () => {
    expect(findQuestionMarkLiterals('// don\'t "?? here\nconst a = 1;')).toEqual([]);
    expect(findQuestionMarkLiterals('/* it\'s */ const a = 1;')).toEqual([]);
    expect(findQuestionMarkLiterals("const r = /['\"]/; const s = '??';")).toEqual([1]);
  });
});
