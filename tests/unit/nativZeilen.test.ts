// r14-gf11 (Auftrag runde14-1.0.1 Paket GF11 requirement 4; Systemanalyse M9a „Nativ zuerst“): the pure parts of the native
// lines report (scripts/nativ-zeilen.mjs) – changed lines from a git diff, istanbul's line rule (a statement starts on the
// line) and the text the package's evidence quotes.

// TypeScript 6 no longer includes @types/node by itself (types: []); the report runs git and Jest.
/// <reference types="node" />

import { describe, expect, it } from 'vitest';

import { changedLines, linesReport, ranges, reportText } from '../../scripts/nativ-zeilen.mjs';

const DIFF = [
  'diff --git a/src/ui/a.tsx b/src/ui/a.tsx',
  '--- a/src/ui/a.tsx',
  '+++ b/src/ui/a.tsx',
  '@@ -3,0 +4,3 @@ export function A() {',
  '+  const x = 1;',
  '+  // a comment',
  '+  return x;',
  '@@ -10 +13 @@',
  '+  done();',
  'diff --git a/src/ui/gone.tsx b/src/ui/gone.tsx',
  '--- a/src/ui/gone.tsx',
  '+++ /dev/null',
  '@@ -1,2 +0,0 @@',
  '-x',
  '-y',
  'diff --git a/src/ui/only-deleted.tsx b/src/ui/only-deleted.tsx',
  '--- a/src/ui/only-deleted.tsx',
  '+++ b/src/ui/only-deleted.tsx',
  '@@ -5,2 +4,0 @@',
].join('\n');

const statement = (line: number) => ({ start: { line, column: 0 }, end: { line, column: 10 } });

describe('native lines report', () => {
  it('reads the new line numbers of every hunk; deleted files and pure deletions have no changed line', () => {
    const changed = changedLines(DIFF);
    expect([...changed.keys()]).toEqual(['src/ui/a.tsx']);
    expect([...changed.get('src/ui/a.tsx')!]).toEqual([4, 5, 6, 13]);
  });

  it('counts a changed line when a statement starts on it, executed when Jest ran it; a file Jest never loaded is named', () => {
    const changed = new Map([
      ['src/ui/a.tsx', new Set([4, 5, 6, 13])],
      ['src/ui/b.tsx', new Set([1])],
    ]);
    const coverage = new Map([['src/ui/a.tsx', { statementMap: { 0: statement(4), 1: statement(6), 2: statement(13) }, s: { 0: 3, 1: 0, 2: 1 } }]]);
    const files = linesReport(changed, coverage);
    expect(files).toEqual([
      { file: 'src/ui/a.tsx', loaded: true, executable: 3, executed: 2, missed: [6] },
      { file: 'src/ui/b.tsx', loaded: false, executable: null, executed: 0, missed: [] },
    ]);
    const text = reportText(files, { basis: 'HEAD', webOnly: ['src/ui/a.web.tsx'] });
    expect(text).toContain('src/ui/a.tsx: 2 von 3 geänderten Zeilen mit Anweisung ausgeführt; nicht ausgeführt: 6');
    expect(text).toContain('src/ui/b.tsx: von Jest nie geladen');
    expect(text).toContain('src/ui/a.web.tsx: nur Web');
    expect(text).toContain('Summe: 2 von 3 geänderten Zeilen mit Anweisung nativ ausgeführt (67 %)');
  });

  it('writes line ranges compactly', () => {
    expect(ranges([7, 3, 4, 5, 9])).toEqual(['3–5', '7', '9']);
  });
});
