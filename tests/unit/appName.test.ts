// Guard for the product name (r13-sn1 requirement 6, Robin N177): what people read says „Shoji“ from one source
// (src/core/domain/appName.ts); what programs must find again has a neutral fixed name since r13-rb1 (Robin N191) – „boardy“ only
// where the browser keeps Robin's data (R6-E3), in the ICS UID (R6-E7) and in old spellings of legacyNames.ts; the internal
// identifiers are neutral since r13-rb4, every kept pattern is limited to files (R6-E4). The guard over all files (comments,
// Markdown, file names) is altname.test.ts. (a) no „boardy“/„boardi“ in any spelling
// in the strings of the shipped sources (src/**/*.ts(x) without comments, public/index.html, public/manifest.json,
// public/werbung/*.json, console lines of scripts/serve-*.mjs) outside the kept list below; (b) „Shoji“/„shoji“ as a literal in
// src/ only in appName.ts; (c) the web manifest names APP_NAME; (d) app.json (r13-rv0): display names say APP_NAME, slug, schemes,
// bundle id and Android package say APP_FILE, and no string of it says „boardy“. The stored names themselves are pinned in
// storedNames.test.ts (DMG-12).

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';

import { APP_FILE, APP_NAME } from '../../src/core/domain/appName';
import { coverageTimeout } from './coverageRun';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

/** A string piece of a source: its text and the line it starts on. */
interface Piece {
  file: string;
  line: number;
  text: string;
}

/** What stays „boardy“/„boardi“ and why (r13-sn1 „Was bleibt“); `files` limits a pattern to the files that may use it (R6-E4). */
interface Kept {
  group: 1 | 3 | 5;
  pattern: RegExp;
  files: readonly string[];
  reason: string;
}

export const KEPT: readonly Kept[] = [
  // (1) stored names in the browser (DMG-12, R6-E3): Robin's real data on 8085 hang on them – renamed, the app would open empty; a
  // move is a package of its own. Since r13-rb1 (N191) the native names, the formats and the volatile names are neutral (no group)
  { group: 1, pattern: /^boardy$/, files: ['src/core/store/db.ts'], reason: 'IndexedDB of the stock (DB_NAME)' },
  { group: 1, pattern: /^boardy-backups$/, files: ['src/platform/backups/types.ts'], reason: 'IndexedDB of the backups' },
  { group: 1, pattern: /^boardy-sync$/, files: ['src/platform/sync/transport.web.ts'], reason: 'IndexedDB of the sync folder handle (not the picker id, r13-rb1)' },
  { group: 1, pattern: /^boardy-keys$/, files: ['src/platform/sync/keyStore.web.ts'], reason: 'IndexedDB of the keys (web)' },
  { group: 1, pattern: /^boardy-assets$/, files: ['src/platform/assets/types.ts'], reason: 'IndexedDB of the media bytes' },
  { group: 1, pattern: /^boardy\.schreiben$/, files: ['src/ui/markdown/styledField.ts', 'src/ui/markdown/styledField.web.ts'], reason: 'localStorage key of the writing field switch' },
  { group: 1, pattern: /^boardy\.safariHintAt$/, files: ['src/ui/settings/SyncSection.tsx'], reason: 'localStorage key of the Safari hint' },
  { group: 1, pattern: /^boardy-oauth$/, files: ['src/platform/sync/oauth.ts', 'src/platform/sync/oauth.web.ts'], reason: 'sessionStorage: the sign-in under way' },
  // (2) r13-sic2 requirement 7: new GitHub and WebDAV connections get the folder APP_FILE (SYNC_DEFAULT_DIR); an existing one keeps
  // the „boardy“ it saved with its connection – nothing in the sources names it any more, so the group is empty (removed, not kept
  // „just in case“)
  // (3) calendar apps would double every event of a new export
  { group: 3, pattern: /^boardy$/, files: ['src/core/calendar/ics.ts'], reason: 'ICS UID domain …@boardy' },
  // (4) internal identifiers (globals of probes and command registers, test switches, DOM ids, CSS classes): neutral since
  // r13-rb4 (__app…, __APP_…__, app-…), so the group is empty (removed, not kept „just in case“)
  // (5) Altnamen (r13-rb1, R6-E4): old spellings the app still reads or cleans up – only in legacyNames.ts, each exactly once
  { group: 5, pattern: /^boardi-(sync|export)$/, files: ['src/core/domain/legacyNames.ts'], reason: 'formats of sync folders and export packages made before 1.0 (read, never written)' },
  { group: 5, pattern: /^boardy-keys\.$/, files: ['src/core/domain/legacyNames.ts'], reason: 'keychain prefix of a probe app before 1.0 (cleaned at the first start)' },
];

// not inside a word: „keyboardInset“ (an import path) is no name
const NAME = /(?<![a-z])board[yi]/gi;

/** The string pieces of a TS/TSX/JS source without comments: literals, template parts, JSX text, regular expressions. */
export function codePieces(file: string, text: string, only?: (node: ts.Node) => boolean): Piece[] {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : /\.m?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const out: Piece[] = [];
  const visit = (node: ts.Node, inside: boolean) => {
    const counts = inside || !only || only(node);
    if (
      counts &&
      (ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node) ||
        ts.isJsxText(node) ||
        ts.isRegularExpressionLiteral(node))
    ) {
      out.push({ file, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, text: node.text });
    }
    ts.forEachChild(node, (child) => visit(child, counts));
  };
  visit(source, false);
  return out;
}

/** Each line of an HTML file without its comments. */
function htmlPieces(file: string, text: string): Piece[] {
  const plain = text.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '));
  return plain.split('\n').map((line, i) => ({ file, line: i + 1, text: line }));
}

/** Every key and string value of a JSON file. */
function jsonPieces(file: string, text: string): Piece[] {
  const out: Piece[] = [];
  const walk = (v: unknown) => {
    if (typeof v === 'string') out.push({ file, line: 0, text: v });
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) {
        out.push({ file, line: 0, text: k });
        walk(x);
      }
  };
  walk(JSON.parse(text));
  return out;
}

const isConsoleCall = (node: ts.Node) =>
  ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ts.isIdentifier(node.expression.expression) && node.expression.expression.text === 'console';

/** The occurrences of „boardy“/„boardi“ in a piece that no kept pattern (for this file) covers. */
export function uncovered(piece: Piece, kept: readonly Kept[] = KEPT): string[] {
  const ranges: [number, number][] = [];
  for (const k of kept) {
    if (!k.files.includes(piece.file)) continue;
    for (const m of piece.text.matchAll(new RegExp(k.pattern.source, `${k.pattern.flags.replace('g', '')}g`))) ranges.push([m.index, m.index + m[0].length]);
  }
  return [...piece.text.matchAll(NAME)].filter((m) => !ranges.some(([a, b]) => m.index >= a && m.index + m[0].length <= b)).map((m) => m[0]);
}

function walkDir(dir: string, test: (p: string) => boolean): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const p = `${dir}/${e.name}`;
    return e.isDirectory() ? walkDir(p, test) : test(p) ? [p] : [];
  });
}

const SRC = walkDir('src', (p) => /\.tsx?$/.test(p));

function shippedPieces(src: Piece[]): Piece[] {
  const werbung = readdirSync(join(ROOT, 'public/werbung')).filter((f) => f.endsWith('.json')).map((f) => `public/werbung/${f}`);
  const serve = readdirSync(join(ROOT, 'scripts')).filter((f) => /^serve-.*\.mjs$/.test(f)).map((f) => `scripts/${f}`);
  return [
    ...src,
    ...htmlPieces('public/index.html', read('public/index.html')),
    ...['public/manifest.json', ...werbung].flatMap((f) => jsonPieces(f, read(f))),
    ...serve.flatMap((f) => codePieces(f, read(f), isConsoleCall)),
  ];
}

// The scan reads and parses every source once for all cases (ENTSCHEIDE „CI nach RV0“, run 43520798204): per case it ran three
// times, and under v8 coverage on the 2-core CI runner each scan took 12.7 to 15.1 s, over the 5 s case limit. One scan takes
// about 1.3 s plain on Robin's machine; 10 s (the hook default) leaves room for a busy parallel run, and the coverage run gets
// COVERAGE_SLOWDOWN times that (40 s against the 15.1 s seen in CI).
const SCAN_MS = 10_000;
let srcPieces: Piece[] = [];
let shipped: Piece[] = [];
beforeAll(() => {
  srcPieces = SRC.flatMap((f) => codePieces(f, read(f)));
  shipped = shippedPieces(srcPieces);
}, coverageTimeout(SCAN_MS));

const report = (hits: { piece: Piece; words: string[] }[]) => hits.map(({ piece, words }) => `${piece.file}:${piece.line} ${words.join(',')} in ${JSON.stringify(piece.text.slice(0, 80))}`);

describe('product name Shoji (r13-sn1)', () => {
  it('one source: APP_NAME and APP_FILE', () => {
    expect([APP_NAME, APP_FILE]).toEqual(['Shoji', 'shoji']);
    expect(APP_FILE).toBe(APP_NAME.toLowerCase());
  });

  it('(a) no „boardy“/„boardi“ in the strings of the shipped sources outside the kept list', () => {
    const hits = shipped
      .map((piece) => ({ piece, words: uncovered(piece) }))
      .filter((h) => h.words.length > 0);
    expect(report(hits), `${hits.length} pieces`).toEqual([]);
  });

  it('(a) every kept pattern is still used (a pattern without a use is removed, not kept „just in case“)', () => {
    const pieces = shipped;
    const unused = KEPT.filter((k) => !pieces.some((p) => k.files.includes(p.file) && new RegExp(k.pattern.source).test(p.text)));
    expect(unused.map((k) => `${k.group} ${k.pattern}`)).toEqual([]);
  });

  it('(b) „Shoji“/„shoji“ as a literal in src/ only in appName.ts', () => {
    const literal = srcPieces.filter((p) => /shoji/i.test(p.text) && p.file !== 'src/core/domain/appName.ts');
    expect(literal.map((p) => `${p.file}:${p.line} ${JSON.stringify(p.text.slice(0, 80))}`)).toEqual([]);
    expect(codePieces('src/core/domain/appName.ts', read('src/core/domain/appName.ts')).map((p) => p.text)).toEqual(['Shoji', 'shoji']);
  });

  it('(c) the web shell names APP_NAME: manifest name and short name, home-screen title, no-script text', () => {
    const manifest = JSON.parse(read('public/manifest.json')) as { name: string; short_name: string };
    expect(manifest.short_name).toBe(APP_NAME);
    expect(manifest.name).toBe(`${APP_NAME}: Kalender mit Kanban`);
    const html = read('public/index.html');
    expect(html).toContain(`<meta name="apple-mobile-web-app-title" content="${APP_NAME}" />`);
    expect(html).toContain(`<noscript>${APP_NAME} braucht JavaScript.</noscript>`);
  });

  it('(d) app.json: display names say APP_NAME, slug, schemes, bundle id and package say APP_FILE, no string says „boardy“', () => {
    const { expo } = JSON.parse(read('app.json')) as {
      expo: { name: string; slug: string; scheme: string[]; ios: { bundleIdentifier: string }; android: { package: string }; web: { name: string; shortName: string } };
    };
    const id = `at.robinkarner.${APP_FILE}`;
    expect([expo.name, expo.web.name, expo.web.shortName]).toEqual([APP_NAME, APP_NAME, APP_NAME]);
    expect(expo.slug).toBe(APP_FILE);
    // the first scheme is the native sign-in return (appRedirectUri → shoji://oauth), the second the reverse-domain one
    expect(expo.scheme).toEqual([APP_FILE, id]);
    expect([expo.ios.bundleIdentifier, expo.android.package]).toEqual([id, id]);
    // nothing stored lives in app.json, so no kept pattern applies here
    const hits = jsonPieces('app.json', read('app.json'))
      .map((piece) => ({ piece, words: uncovered(piece, []) }))
      .filter((h) => h.words.length > 0);
    expect(report(hits)).toEqual([]);
  });

  it('counter-check: the scanner finds names in strings, template parts and JSX text, never in comments, and file limits hold', () => {
    const code = [
      "// boardy in a comment, /* boardy */ too",
      "const a = 'boardy-2026-11-13.zip';",
      'const b = `Boardy ${a} BOARDY`;',
      'const c = <Text>boardy lädt</Text>;',
      "const d = ['boardy-keys', '__boardyProbe', 'boardi-export'];",
      "const e = 'boardy';",
    ].join('\n');
    const pieces = codePieces('src/x.tsx', code);
    // r13-rb1: stored names and old spellings count only in their own files – in src/x.tsx „boardy-keys“ and „boardi-export“ are hits;
    // r13-rb4: so is a global of the old name („__boardyProbe“), group 4 is gone
    expect(pieces.flatMap((p) => uncovered(p))).toEqual(['boardy', 'Boardy', 'BOARDY', 'boardy', 'boardy', 'boardy', 'boardi', 'boardy']);
    expect(uncovered({ file: 'src/platform/sync/keyStore.web.ts', line: 1, text: 'boardy-keys' })).toEqual([]);
    // the old spellings only in legacyNames.ts (group 5): the format in workspace.ts or the prefix in keyStore.ts are hits again
    expect(uncovered({ file: 'src/core/domain/legacyNames.ts', line: 1, text: 'boardi-sync' })).toEqual([]);
    expect(uncovered({ file: 'src/core/sync/workspace.ts', line: 1, text: 'boardi-sync' })).toEqual(['boardi']);
    expect(uncovered({ file: 'src/platform/sync/keyStore.ts', line: 1, text: 'boardy-keys.' })).toEqual(['boardy']);
    // the bare name is kept only where its file needs it
    expect(uncovered({ file: 'src/core/store/db.ts', line: 1, text: 'boardy' })).toEqual([]);
    // r13-sic2: github.ts no longer names „boardy“ (SYNC_DEFAULT_DIR = APP_FILE) – the bare name is not kept there any more
    expect(uncovered({ file: 'src/core/sync/github.ts', line: 1, text: 'boardy' })).toEqual(['boardy']);
    expect(uncovered({ file: 'src/ui/app/Brand.tsx', line: 1, text: 'boardy' })).toEqual(['boardy']);
    // a stored name inside a sentence is a visible mention
    expect(uncovered({ file: 'src/x.ts', line: 1, text: 'Auf github.com ein Repo „boardy-sync“ anlegen' })).toEqual(['boardy']);
    // console lines only, in scripts
    const script = "const PORT = 'boardy-x';\nconsole.log(`boardy läuft auf ${PORT}`);";
    expect(codePieces('scripts/serve-x.mjs', script, isConsoleCall).flatMap((p) => uncovered(p))).toEqual(['boardy']);
    // JSON: keys and nested values, as (d) reads app.json
    const json = '{"expo":{"name":"Shoji","scheme":["boardy","at.robinkarner.boardy"],"boardyKey":1}}';
    expect(jsonPieces('app.json', json).flatMap((p) => uncovered(p, []))).toEqual(['boardy', 'boardy', 'boardy']);
  });

  it('the scan reaches all of src/ (a broken walk would make (a) and (b) green for nothing)', () => {
    expect(SRC.length).toBeGreaterThan(300);
    // the pieces are read once in beforeAll: an empty cache would make (a) and (b) green for nothing as well
    expect(srcPieces.length).toBeGreaterThan(SRC.length);
    expect(SRC).toContain('src/core/domain/appName.ts');
    expect(SRC).toContain('src/ui/app/Brand.tsx');
  });
});
