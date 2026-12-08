// r13-g3 (Auftrag runde13-gestaltung Paket G3 requirement 1 and 1a; Robin N091 V398 „etiketten in kategorien umbenannt“, V400
// „facherarten zu Fächer“, N096 question 1 V412): the surface says „Kategorie“ and „Fächer“ – no string of src/** says „Etikett“ or
// „Fächer-Art“ any more, and no string of the measuring tools (tests/perf/tools/**, they search the surface's texts) looks for them.
// Strings, not comments: the TypeScript parser yields every string literal, template part, JSX text and regular expression
// (comments with Robin's quotes stay as they are). A string that is a plain key (lower case, digits, „-“, „_“ – a scenario's name,
// a data attribute) is no surface text. Code names (`label`, `labelId`, `LABELS_TITLE`) are identifiers and never looked at.
// r14-bg (Auftrag runde14-1.0.2-teil-c Paket BG requirement 3, E31; Robin N224 on question 11, N237): one word per thing – no
// text of src/** says „Kasterl“, none „Block“, „Blöcke“ or „Blocks“ as a word of its own (the item is the „Element“, the
// calendar's floating card the „Detailkarte“); no `hint` of an object literal (the menus' rows) names a gesture („Klick“,
// „Doppelklick“ …): a hint is a key. These rules read src only – tests/perf/tools/** keeps „Kasterl“ in its logs and descriptions.
// Fixed exceptions with their reason in WORD_EXCEPTIONS (the render probes' name „Block“, a key that specs count).

// TypeScript 6 no longer binds @types/node by itself (types: []); this test needs node:fs/node:path.
/// <reference types="node" />

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { coverageTimeout } from './coverageRun';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TREES = ['src', 'tests/perf/tools'];
const CODE_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);

/** The old words (case-insensitive, also inside a compound): „Etikett“, „Etiketten“, „Fächer-Art“, „Fächer-Arten“, „Fächerart“. */
const OLD_WORDS = /etikett|f(?:ä|ae)cher[- ]?art/i;
/** A plain key, no surface text (`'etiketten'`, the scenario of ziehen.cjs). */
const PLAIN_KEY = /^[a-z0-9_-]+$/;
/** r14-bg: „Kasterl“ in any case and compound („Kasterls“, „Wochen-Kasterl“). */
const KASTERL = /kasterl/i;
/**
 * r14-bg: „Block“, „Blöcke“, „Blocks“ as a word of its own – a German noun, so capital; part of a longer word („Blockquote“,
 * `markdownBlocks`, `./BlockSigns`, „blockiert“) or a lower-case key (`'block'`, `'blocked'`) is no hit.
 */
const BLOCK_WORD = /(?<![\p{L}\p{N}_])Bl(?:o|ö)ck(?:e|s)?(?![\p{L}\p{N}_])/u;
/** r14-bg: a gesture of the mouse or the finger, alone or in a compound („Rechtsklick“, „Doppeltipp“) – no key („erhalten“ is none). */
const GESTURE = /(?<!\p{L})(?:doppel|rechts|dreifach)?(?:klick|tipp(?:en)?)(?!\p{L})|(?<!\p{L})(?:halten|wischen|ziehen)(?!\p{L})/iu;

/** Texts under src that keep a word of the rules above, with their reason (r14-bg requirement 3: „Ausnahmen nur mit Grund“). */
const WORD_EXCEPTIONS: readonly { file: string; text: string; why: string }[] = [
  {
    file: 'src/ui/calendar/DayColumn.tsx',
    text: 'Block',
    why:
      'the name of the render probes useRenderProbe/useMountProbe – a key that seven specs count (kalender-dauer, kalender-kopf, ' +
      'kalender-sortieren, r12-fs-kalender, r12-p16a, r13-kd2, r13-kd6a); no surface text, not renamed',
  },
];

interface Text {
  file: string;
  line: number;
  text: string;
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
}

function scriptKind(file: string): ts.ScriptKind {
  const ext = extname(file);
  if (ext === '.tsx') return ts.ScriptKind.TSX;
  if (ext === '.ts') return ts.ScriptKind.TS;
  return ext === '.jsx' ? ts.ScriptKind.JSX : ts.ScriptKind.JS;
}

/** Every string literal, template part, JSX text and regular expression of one file, with its line. */
function textsOf(file: string, source: string): Text[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, scriptKind(file));
  const out: Text[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node) ||
      ts.isRegularExpressionLiteral(node)
    ) {
      out.push({ file, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1, text: node.text });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** Surface texts with an old word. */
function oldWordHits(texts: readonly Text[]): Text[] {
  return texts.filter((t) => OLD_WORDS.test(t.text) && !PLAIN_KEY.test(t.text.trim()));
}

/** Is `t` one of the fixed exceptions? */
function excepted(t: Text): boolean {
  return WORD_EXCEPTIONS.some((e) => e.file === t.file && e.text === t.text);
}

/** r14-bg: surface texts with „Kasterl“ or „Block“ as a word (the fixed exceptions left out). */
function itemWordHits(texts: readonly Text[]): Text[] {
  return texts.filter((t) => (KASTERL.test(t.text) || BLOCK_WORD.test(t.text)) && !PLAIN_KEY.test(t.text.trim()) && !excepted(t));
}

/** r14-bg: the `hint` properties of object literals (the menus' rows) whose literal texts name a gesture. */
function gestureHints(file: string, source: string): Text[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, scriptKind(file));
  const out: Text[] = [];
  const literals = (node: ts.Node, into: string[]) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) into.push(node.text);
    ts.forEachChild(node, (c) => literals(c, into));
  };
  const visit = (node: ts.Node) => {
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === 'hint' && ts.isObjectLiteralExpression(node.parent)) {
      const texts: string[] = [];
      literals(node.initializer, texts);
      for (const text of texts.filter((x) => GESTURE.test(x))) out.push({ file, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1, text });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

const FILES = TREES.flatMap((tree) =>
  walk(join(ROOT, tree))
    .filter((p) => CODE_EXT.has(extname(p)))
    .map((p) => ({ rel: relative(ROOT, p).split(sep).join('/'), source: readFileSync(p, 'utf8') })),
);

describe('r13-g3: surface words „Kategorie“ and „Fächer“', () => {
  it('reads both trees (the check is not empty)', () => {
    expect(FILES.filter((f) => f.rel.startsWith('src/')).length).toBeGreaterThan(100);
    expect(FILES.some((f) => f.rel === 'tests/perf/tools/ziehen.cjs')).toBe(true);
  });

  it('the detector finds strings, regular expressions and JSX text, not comments and not plain keys', () => {
    const sample = [
      "// „Etikett“ in a comment",
      '/* Fächer-Arten */',
      "const a = 'Neues Etikett';",
      'const b = `Fächer-Art: ${x}`;',
      'const c = /^Fächer und Etiketten von/;',
      'const d = <T>Etiketten</T>;',
      "const e = 'etiketten';",
      "const f = 'Kategorie';",
      'const g = `${y} Fächerart`;',
    ].join('\n');
    const hits = oldWordHits(textsOf('sample.tsx', sample)).map((t) => t.line);
    expect(hits).toEqual([3, 4, 5, 6, 9]);
  });

  it('no string of src/** or tests/perf/tools/** says „Etikett“ or „Fächer-Art“', () => {
    const hits = FILES.flatMap((f) => oldWordHits(textsOf(f.rel, f.source))).map((t) => `${t.file}:${t.line} ${JSON.stringify(t.text)}`);
    expect(hits).toEqual([]);
    // the default limit (30 s since 2026-11-19), longer only while coverage is collected (R13-W3-B1)
  }, coverageTimeout(30_000));
});

/**
 * The files of src (the rules of r14-bg read only this tree). The counter-check of Abnahme (a) by hand:
 * `UIWORDS_PROBE=<file>` reads one more file as a source of src – a workshop file with „Kasterl“ turns the check red.
 */
const PROBE = process.env.UIWORDS_PROBE;
const SRC_FILES = [...FILES.filter((f) => f.rel.startsWith('src/')), ...(PROBE ? [{ rel: PROBE.split(sep).join('/'), source: readFileSync(PROBE, 'utf8') }] : [])];
const listed = (hits: readonly Text[]) => hits.map((t) => `${t.file}:${t.line} ${JSON.stringify(t.text)}`);

describe('r14-bg: one word per thing (E31) – „Element“, no „Kasterl“ or „Block“, menu hints are keys', () => {
  it('the detector finds „Kasterl“ and „Block“ as a word in strings and JSX text, not in comments, compounds of code or keys', () => {
    const sample = [
      "// „Kasterl“ and „Block“ in a comment",
      "const a = 'Kurznotizen im Kasterl';",
      'const b = `${n} Kasterl`;',
      'const c = <T>Karte des Blocks öffnen</T>;',
      "const d = 'Ausgewählten Block löschen';",
      "const e = 'Zwei Blöcke nebeneinander';",
      "const f = 'Blockquote';",
      "const g = 'block';",
      "const h = '@/core/layout/compactBlock';",
      "const i = './BlockSigns';",
      "const j = 'blockiert';",
      "const k = 'Element wählen';",
      "const l = 'des gewählten Kasterls';",
    ].join('\n');
    expect(itemWordHits(textsOf('sample.tsx', sample)).map((t) => t.line)).toEqual([2, 3, 4, 5, 6, 13]);
  });

  it('counter-case: a text „Kasterl“ in a file of the workshop, read as a source, turns the check red', () => {
    // the requirement's counter-check (Abnahme (a)): the same reading as the src files – a file on disk, parsed as source
    const dir = mkdtempSync(join(tmpdir(), 'uiwords-'));
    const file = join(dir, 'probe.tsx');
    try {
      writeFileSync(file, "export const NOTE = 'Ein Kasterl im Fach';\n// Kasterl in a comment\nexport const KEY = 'kasterl';\n", 'utf8');
      const hits = itemWordHits(textsOf('probe.tsx', readFileSync(file, 'utf8')));
      expect(listed(hits)).toEqual(['probe.tsx:1 "Ein Kasterl im Fach"']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('no text of src/** says „Kasterl“, none „Block“, „Blöcke“ or „Blocks“ as a word (the fixed exceptions aside)', () => {
    expect(listed(SRC_FILES.flatMap((f) => itemWordHits(textsOf(f.rel, f.source))))).toEqual([]);
  }, coverageTimeout(30_000));

  it('every fixed exception still stands where it names (else it is stale) and carries a reason', () => {
    for (const e of WORD_EXCEPTIONS) {
      const file = SRC_FILES.find((f) => f.rel === e.file);
      expect(file, e.file).toBeDefined();
      expect(textsOf(e.file, file!.source).some((t) => t.text === e.text), `${e.file} ${e.text}`).toBe(true);
      expect(e.why.length, e.file).toBeGreaterThan(20);
    }
  });

  it('the rules read src only: tests/perf/tools/** (read by the old words above) keeps „Kasterl“ in its logs and descriptions', () => {
    expect(FILES.some((f) => f.rel.startsWith('tests/perf/tools/'))).toBe(true);
    expect(SRC_FILES.some((f) => f.rel.startsWith('tests/perf/tools/'))).toBe(false);
  });

  it('the gesture detector: a hint „Klick“ / „Doppelklick“ / „Halten“ is found, a key or „bleibt erhalten“ is not', () => {
    const sample = [
      "const a = { label: 'Umbenennen', hint: 'Doppelklick' };",
      "const b = { label: 'Titel bearbeiten', hint: touch ? undefined : 'Klick' };",
      "const c = { label: 'Menü', hint: 'Halten' };",
      "const d = { label: 'Öffnen', hint: 'Enter' };",
      "const e = { label: 'Lösen', hint: 'bleibt erhalten' };",
      "const f = { label: 'Duplizieren', hint: `${MOD_KEY}+D` };",
      "const g = <Row hint=\"Welche Kante beim Ziehen\" />;",
    ].join('\n');
    expect(gestureHints('sample.tsx', sample).map((t) => t.line)).toEqual([1, 2, 3]);
  });

  it('no menu row of src/** carries a gesture as its hint (E31: the hints are keys)', () => {
    expect(listed(SRC_FILES.flatMap((f) => gestureHints(f.rel, f.source)))).toEqual([]);
  }, coverageTimeout(30_000));
});
