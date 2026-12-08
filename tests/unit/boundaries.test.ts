// Grenzregeln aus Plan §4.2 als Grep-Check (Plan §11: „Grep: keine Farbwerte außerhalb tokens.ts“):
// Farbwerte nur in src/ui/theme/tokens.ts, die Wörter „Amber“/„Orange“ nie im UI-Code, Importgrenzen für src/core und src/app,
// pointerEvents nur als Stil (keine JSX-Prop, Plan §6.7 Nr. 9).
// Zweites Netz neben eslint.config.js (no-restricted-imports): erfasst auch require()/import() und löst relative Pfade auf.

// TypeScript 6 bindet @types/node nicht mehr automatisch ein (types: []); nur dieser Test braucht node:fs/node:path.
/// <reference types="node" />

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
const TOKENS = 'ui/theme/tokens.ts';
const TEXT_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.css', '.json', '.html', '.svg']);

interface SourceFile {
  /** Pfad relativ zu src/, mit „/“ */
  rel: string;
  text: string;
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
}

const FILES: SourceFile[] = walk(SRC)
  .filter((p) => TEXT_EXT.has(extname(p)))
  .map((p) => ({ rel: relative(SRC, p).split(sep).join('/'), text: readFileSync(p, 'utf8') }));

interface Hit {
  line: number;
  match: string;
}

function findAll(text: string, re: RegExp): Hit[] {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
  return [...text.matchAll(g)].map((m) => ({ line: text.slice(0, m.index).split('\n').length, match: m[0] }));
}

// ---------------------------------------------------------------------------------------------
// Detektoren
// ---------------------------------------------------------------------------------------------

/** Hex-Farbe #rgb, #rgba, #rrggbb, #rrggbbaa – nicht mitten im Wort, nicht als HTML-Entität (&#123;), nicht vor weiteren Wortzeichen. */
const HEX_COLOR = /(?<![\w&#])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi;
/** CSS-Farbfunktionen. */
const COLOR_FN = /(?<![\w-])(?:rgba?|hsla?|hwb|oklch|oklab|color-mix)\s*\(/gi;
/** Benannte CSS-Farben in Farb-Props (color: 'white', tintColor="black"); 'transparent' ist keine Farbe. */
const NAMED_COLOR =
  /\b\w*colou?r\s*[:=]\s*\{?\s*['"`](?:white|black|red|green|blue|yellow|orange|purple|gray|grey|pink|brown|cyan|magenta|silver|gold|navy|teal|maroon|olive|lime|aqua|fuchsia)['"`]/gi;

/** Ausnahmen mit Begründung (Datei relativ zu src + exakter Treffer). Derzeit keine nötig. */
const COLOR_ALLOWLIST: { file: string; match: string; reason: string }[] = [];

function colorHits(file: SourceFile): Hit[] {
  return [...findAll(file.text, HEX_COLOR), ...findAll(file.text, COLOR_FN), ...findAll(file.text, NAMED_COLOR)].filter(
    (h) => !COLOR_ALLOWLIST.some((a) => a.file === file.rel && a.match === h.match),
  );
}

/** camelCase und snake_case in Wörter zerlegen, damit auch `accentOrange` oder `AMBER_SOFT` auffallen (Zeilen bleiben gleich). */
function splitWords(text: string): string {
  return text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
}
const FORBIDDEN_WORD = /\b(?:amber|orange)\b/gi;

/**
 * JSX-Prop `pointerEvents=` (Plan §6.7 Nr. 9): react-native-web 0.21 meldet die Prop als veraltet, RN 0.86 nimmt dasselbe
 * als Stil (`style={{ pointerEvents: 'none' }}`). Nur JSX-Dateien; nicht nach „.“ (DOM: `el.style.pointerEvents = …`),
 * nicht als Vergleich (`==`), nicht als Stil-Schlüssel (`pointerEvents: …`).
 */
const POINTER_EVENTS_PROP = /(?<![\w.$])pointerEvents\s*=(?!=)/g;
const JSX_EXT = new Set(['.tsx', '.jsx']);

/** Treffer in Kommentaren zählen nicht (Zeile beginnt mit //, /* oder *, bzw. „ // “ steht vor dem Treffer). */
function inComment(text: string, line: number, match: string): boolean {
  const src = text.split('\n')[line - 1] ?? '';
  const before = src.slice(0, Math.max(0, src.indexOf(match)));
  return /^\s*(\/\/|\/\*|\*)/.test(before) || /(^|\s)\/\//.test(before);
}

/**
 * G8 (runde12-feinschliff): the area is „Markdown“ (r14-ze; before „Markdown-Editor“, r13-gk3, and „Editor & Dateien“), never „Bibliothek“ in a visible text. Every string, JSX text and
 * seed title lives in src, so outside comments the word must not appear at all (FS11-ABNAHME-B4: the list eyebrow said it).
 */
const LIBRARY_WORD = /bibliothek/gi;

function libraryWordHits(file: SourceFile): Hit[] {
  return findAll(file.text, LIBRARY_WORD).filter((h) => !inComment(file.text, h.line, h.match));
}

/** r14-ze (ME19, Robin N315 „markdown statz markdown-editor“): the old name only inside comments (the history of a name). */
const OLD_LIBRARY_NAME = /Markdown-Editor/g;

function oldLibraryNameHits(file: SourceFile): Hit[] {
  return findAll(file.text, OLD_LIBRARY_NAME).filter((h) => !inComment(file.text, h.line, h.match));
}

/**
 * Ausnahmen mit Begründung (Datei relativ zu src + Zeile). Derzeit keine nötig: mobile/*, calendar/* und dev/PerfHud.tsx
 * setzen pointerEvents seit der Umstellung als Stil.
 */
const POINTER_EVENTS_ALLOWLIST: { file: string; line: number; reason: string }[] = [];

function pointerEventsHits(file: SourceFile): Hit[] {
  if (!JSX_EXT.has(extname(file.rel))) return [];
  return findAll(file.text, POINTER_EVENTS_PROP).filter(
    (h) => !inComment(file.text, h.line, h.match) && !POINTER_EVENTS_ALLOWLIST.some((a) => a.file === file.rel && a.line === h.line),
  );
}

/**
 * r13-gk1 (N187 R9; SPEZ §8.2): a textarea scrolls in the browser by itself (overflow auto) – react-native-web sets no overflow on
 * it (node_modules/react-native-web/dist/exports/TextInput/index.js). One px too little and Windows' Chrome draws a 15-px bar,
 * at a card title's height only its two arrows (Robin N187-5.png). So every `TextInput` with `multiline` in src/ui says on the web
 * what happens to its overflow: in its own tag, or through a style (`styles.x`) or an UPPER_CASE constant of the same file whose
 * definition names `overflow`; otherwise it stands in MULTILINE_ALLOWLIST with its reason.
 */
const MULTILINE_ALLOWLIST: { file: string; reason: string }[] = [];

/** The opening tags `<Name …>` of a JSX element: up to the `>` outside braces and strings (arrow functions in props included). */
function jsxOpeningTags(text: string, name: string): Hit[] {
  const out: Hit[] = [];
  const start = new RegExp(`<${name}\\b`, 'g');
  for (const m of text.matchAll(start)) {
    let depth = 0;
    let quote: string | null = null;
    let i = m.index + m[0].length;
    for (; i < text.length; i++) {
      const c = text[i];
      if (quote) {
        if (c === '\\') i++;
        else if (c === quote) quote = null;
      } else if (c === '"' || c === "'" || c === '`') quote = c;
      else if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '>' && depth === 0) break;
    }
    out.push({ line: text.slice(0, m.index).split('\n').length, match: text.slice(m.index, i + 1) });
  }
  return out;
}

/** Does `tag` (an opening tag of `file`) name overflow – itself, through `styles.<key>` or through an UPPER_CASE constant? */
function namesOverflow(text: string, tag: string): boolean {
  if (/\boverflow[XY]?\b/.test(tag)) return true;
  for (const m of tag.matchAll(/\bstyles\.(\w+)/g)) {
    // a style entry stands on one line (StyleSheet.create in this code base)
    const entry = text.match(new RegExp(`\\n\\s*${m[1]}:\\s*\\{([^\\n]*)`));
    if (entry && /\boverflow[XY]?\b/.test(entry[1])) return true;
  }
  for (const m of tag.matchAll(/\b([A-Z][A-Z0-9_]{2,})\b/g)) {
    const def = text.match(new RegExp(`const ${m[1]}\\b[^=]*=([\\s\\S]*?);\\s*\\n`));
    if (def && /\boverflow[XY]?\b/.test(def[1])) return true;
  }
  return false;
}

/** Multiline TextInputs of a file that leave their overflow to the browser. */
function multilineHits(file: SourceFile): Hit[] {
  if (!JSX_EXT.has(extname(file.rel))) return [];
  return jsxOpeningTags(file.text, 'TextInput').filter((t) => /\bmultiline\b(?!\s*=\s*\{\s*false\s*\})/.test(t.match) && !namesOverflow(file.text, t.match));
}

/** Import-Quellen: import … from, export … from, import 'x', import('x'), require('x'). */
const IMPORT_SOURCE = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(['"])([^'"\n]+)\1/g;

/** Ziel eines Imports: Paketname oder „src:<pfad>“ (Alias @/ und relative Pfade aufgelöst). */
function importTarget(fromRel: string, spec: string): string {
  if (spec.startsWith('@/')) return `src:${spec.slice(2)}`;
  if (spec.startsWith('.')) {
    const r = relative(SRC, resolve(SRC, dirname(fromRel), spec)).split(sep).join('/');
    return r.startsWith('..') ? `outside:${r}` : `src:${r}`;
  }
  return spec;
}

function imports(file: SourceFile): (Hit & { target: string })[] {
  return [...file.text.matchAll(IMPORT_SOURCE)].map((m) => ({
    line: file.text.slice(0, m.index).split('\n').length,
    match: m[2],
    target: importTarget(file.rel, m[2]),
  }));
}

interface Rule {
  re: RegExp;
  why: string;
}

/** Kern: reines TypeScript (Plan §4.2, §4.3 Regel 4) – gleiche Liste wie eslint.config.js. */
const CORE_FORBIDDEN: Rule[] = [
  { re: /^react(-dom)?(\/|$)/, why: 'React' },
  { re: /react-native/, why: 'React Native, Reanimated, Worklets, Gesture Handler' },
  { re: /^(@expo\/|expo($|\/|-))/, why: 'Expo' },
  { re: /^zustand(\/|$)/, why: 'zustand (UI-Zustand)' },
  { re: /^drizzle-orm(\/|$)/, why: 'Drizzle außerhalb der Store-Adapter' },
  { re: /^dexie(\/|$)/, why: 'Dexie außerhalb der Store-Adapter' },
  { re: /^src:(ui|platform|dev|app)(\/|$)/, why: 'src/ui, src/platform, src/dev, src/app' },
];

/** Ausnahmen nach Plan §4.2 (Store-Adapter) und §4.1 (schema.ts mit Drizzle-Tabellen, nur sqlite-core). */
const CORE_EXCEPTIONS: Record<string, RegExp[]> = {
  'core/store/createRepository.native.ts': [/^expo-sqlite$/, /^drizzle-orm(\/|$)/],
  'core/store/db.native.ts': [/^expo-sqlite$/, /^drizzle-orm(\/|$)/],
  'core/store/createRepository.ts': [/^dexie$/],
  'core/store/db.ts': [/^dexie$/],
  'core/store/schema.ts': [/^drizzle-orm\/sqlite-core$/],
};

/** Routen: nur DbGate und createRepository, nie ein Datenbanktreiber (Plan §4.2). */
const APP_FORBIDDEN: Rule[] = [
  { re: /^expo-sqlite(\/|$)/, why: 'expo-sqlite' },
  { re: /^drizzle-orm(\/|$)/, why: 'drizzle-orm' },
  { re: /^dexie(\/|$)/, why: 'Dexie' },
  { re: /^src:core\/store\/(db|schema)(\.native)?(\.ts)?$/, why: 'Datenbank-Modul direkt' },
];

function violations(files: SourceFile[], rules: Rule[], exceptions: Record<string, RegExp[]> = {}): string[] {
  return files.flatMap((f) =>
    imports(f).flatMap((imp) => {
      const rule = rules.find((r) => r.re.test(imp.target));
      if (!rule || (exceptions[f.rel] ?? []).some((e) => e.test(imp.target))) return [];
      return [`src/${f.rel}:${imp.line}  '${imp.match}' (${rule.why})`];
    }),
  );
}

// ---------------------------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------------------------

describe('Grenzregeln Plan §4.2', () => {
  it('liest den Quellbaum (Prüfung ist nicht leer)', () => {
    expect(FILES.length).toBeGreaterThan(50);
    expect(FILES.some((f) => f.rel === TOKENS)).toBe(true);
    expect(FILES.filter((f) => f.rel.startsWith('core/')).flatMap(imports).length).toBeGreaterThan(20);
    expect(FILES.filter((f) => f.rel.startsWith('app/')).flatMap(imports).length).toBeGreaterThan(20);
    for (const file of Object.keys(CORE_EXCEPTIONS)) expect(FILES.some((f) => f.rel === file), `Ausnahme für fehlende Datei: ${file}`).toBe(true);
  });

  it('Detektoren treffen, was sie sollen', () => {
    const hit = (re: RegExp, s: string) => findAll(s, re).length > 0;
    for (const s of ["'#1e1c17'", "'#fff'", "'#FFFA'", "'#1e1c17cc'", 'color: #abc;']) expect(hit(HEX_COLOR, s), s).toBe(true);
    for (const s of ['Befund #12', '&#1234;', "'#tabelle'", 'a#bcd', "'#12345'", '#1e1c17-x']) expect(hit(HEX_COLOR, s), s).toBe(false);
    for (const s of ['rgba(0,0,0,.5)', 'rgb (1, 2, 3)', 'hsl(10 20% 30%)', 'color-mix(in srgb, x, y)']) expect(hit(COLOR_FN, s), s).toBe(true);
    for (const s of ['shrgb(1)', 'my-rgb(1)']) expect(hit(COLOR_FN, s), s).toBe(false);
    for (const s of ["color: 'white'", 'tintColor="black"', "backgroundColor: { 'red' }"]) expect(hit(NAMED_COLOR, s), s).toBe(true);
    for (const s of ["colorKey: 'red'", "backgroundColor: 'transparent'"]) expect(hit(NAMED_COLOR, s), s).toBe(false);
    for (const s of ['Orange', 'amber', 'accentOrange', 'AMBER_SOFT', 'ein orange Ton']) expect(hit(FORBIDDEN_WORD, splitWords(s)), s).toBe(true);
    for (const s of ['Orangerie', 'Ambersand', 'chamber']) expect(hit(FORBIDDEN_WORD, splitWords(s)), s).toBe(false);
    const jsx = (text: string): SourceFile => ({ rel: 'ui/probe.tsx', text });
    for (const s of ['<View pointerEvents="none" />', '<Animated.View\n  pointerEvents={open ? "auto" : "none"}\n/>', '<View pointerEvents = "box-none">']) {
      expect(pointerEventsHits(jsx(s)), s).toHaveLength(1);
    }
    for (const s of [
      "const s = { pointerEvents: 'none' };",
      "el.style.pointerEvents = 'none';",
      'if (pointerEvents === "none") {}',
      '// statt pointerEvents="none" als Prop',
      ' * <View pointerEvents="none"> ist veraltet',
      'const x = 1; // pointerEvents="none"',
      'const noPointerEvents = true;',
    ]) {
      expect(pointerEventsHits(jsx(s)), s).toHaveLength(0);
    }
    expect(pointerEventsHits({ rel: 'ui/probe.ts', text: "el.pointerEvents = 'none'; pointerEvents = 1;" })).toHaveLength(0);
    const words = (text: string) => libraryWordHits({ rel: 'ui/probe.tsx', text }).length;
    for (const s of ['<Eyebrow>{`Bibliothek · ${n}`}</Eyebrow>', "label: 'Aus Bibliothek'", '<Text>Bibliotheks-Ansicht</Text>']) expect(words(s), s).toBe(1);
    for (const s of ['// „Aus Bibliothek“ in Konzept §15', ' * die Bibliothek (Konzept)', "const x = 1; // never „Bibliothek“"]) expect(words(s), s).toBe(0);
    const probe: SourceFile = {
      rel: 'core/domain/probe.ts',
      text: "import { a } from 'react-native-reanimated';\nimport type { B } from '../../ui/theme/tokens';\nconst c = require('expo-crypto');\nimport { d } from './types';",
    };
    expect(violations([probe], CORE_FORBIDDEN)).toHaveLength(3);
  });

  it('keine Farbwerte außerhalb src/ui/theme/tokens.ts', () => {
    const found = FILES.filter((f) => f.rel !== TOKENS).flatMap((f) => colorHits(f).map((h) => `src/${f.rel}:${h.line}  ${h.match}`));
    expect(found, 'Farben gehören nach src/ui/theme/tokens.ts').toEqual([]);
  });

  // r14-fa (Robin N291 „das Orange … ist noch alt“, N292 „Bengara ruhig, also B“; Auftrag runde14-1.1-marke-2, „Abnahme in Zahlen“):
  // the seven values of the former accent family are gone from src, scripts, public and app.json
  it('r14-fa: no former accent value (#B4552D, #E28A5D, #9E441C, #EEE1D9, #3A2A1F, #DCBEAC, #6E452E) in src, scripts, public, app.json', () => {
    const OLD = /#(?:b4552d|e28a5d|9e441c|eee1d9|3a2a1f|dcbeac|6e452e)\b/gi;
    const ROOT = fileURLToPath(new URL('../../', import.meta.url));
    const more = ['scripts', 'public']
      .flatMap((d) => walk(join(ROOT, d)))
      .filter((p) => TEXT_EXT.has(extname(p)))
      .concat(join(ROOT, 'app.json'))
      .map((p) => ({ rel: relative(ROOT, p).split(sep).join('/'), text: readFileSync(p, 'utf8') }));
    const found = [...FILES.map((f) => ({ ...f, rel: `src/${f.rel}` })), ...more].flatMap((f) => findAll(f.text, OLD).map((h) => `${f.rel}:${h.line}  ${h.match}`));
    expect(found, 'N292: Bengara B statt der alten Akzentwerte').toEqual([]);
  });

  it('die Wörter „Amber“/„Orange“ kommen in src/ui und src/app nicht vor', () => {
    const found = FILES.filter((f) => f.rel.startsWith('ui/') || f.rel.startsWith('app/')).flatMap((f) =>
      findAll(splitWords(f.text), FORBIDDEN_WORD).map((h) => `src/${f.rel}:${h.line}  ${h.match}`),
    );
    expect(found).toEqual([]);
  });

  it('never shows „Bibliothek“: the word appears in src only inside comments (G8)', () => {
    const found = FILES.flatMap((f) => libraryWordHits(f).map((h) => `src/${f.rel}:${h.line}  ${h.match}`));
    expect(found, 'G8: „Markdown“, nie „Bibliothek“ in sichtbaren Texten').toEqual([]);
  });

  it('never shows „Markdown-Editor“: the view is „Markdown“ (r14-ze, N315) – the old name in src only inside comments', () => {
    const found = FILES.flatMap((f) => oldLibraryNameHits(f).map((h) => `src/${f.rel}:${h.line}  ${h.match}`));
    expect(found, 'N315: „Markdown“ statt „Markdown-Editor“').toEqual([]);
    // the guard bites: a string with the old name is a hit, a comment is none
    const probe = { rel: 'ui/probe.tsx', text: "// the old „Markdown-Editor“\nconst t = 'Im Markdown-Editor öffnen';\n" } as SourceFile;
    expect(oldLibraryNameHits(probe).map((h) => h.line)).toEqual([2]);
  });

  it('pointerEvents nur als Stil, nie als JSX-Prop (RNW-Deprecation, Plan §6.7 Nr. 9)', () => {
    const found = FILES.flatMap((f) => pointerEventsHits(f).map((h) => `src/${f.rel}:${h.line}  ${h.match}`));
    expect(found, "pointerEvents gehört in den Stil: style={{ pointerEvents: 'none' }}").toEqual([]);
    // Ausnahmen bleiben ehrlich: Datei existiert, Zeile trägt die Prop noch, Grund ist ausgeschrieben
    for (const a of POINTER_EVENTS_ALLOWLIST) {
      const file = FILES.find((f) => f.rel === a.file);
      expect(file, `Ausnahme für fehlende Datei: ${a.file}`).toBeDefined();
      const line = file!.text.split('\n')[a.line - 1] ?? '';
      expect(findAll(line, POINTER_EVENTS_PROP).length, `src/${a.file}:${a.line} setzt die Prop nicht mehr – Ausnahme entfernen`).toBeGreaterThan(0);
      expect(a.reason.length).toBeGreaterThan(20);
    }
  });

  it('every multiline TextInput in src/ui sets its overflow on the web, or is listed with its reason (r13-gk1, N187 R9)', () => {
    // the detector: a field without a word on overflow is found, one with it (inline, styles.x, a constant) is not
    const probe = (text: string) => multilineHits({ rel: 'ui/probe.tsx', text }).length;
    expect(probe('<TextInput multiline style={styles.input} />\nconst styles = StyleSheet.create({\n  input: { flex: 1 },\n});')).toBe(1);
    expect(probe('<TextInput\n  value={v}\n  onChangeText={(t) => set(t)}\n  multiline\n/>')).toBe(1);
    expect(probe('<TextInput multiline style={styles.input} />\nconst styles = StyleSheet.create({\n  input: { flex: 1, overflow: "hidden" },\n});')).toBe(0);
    expect(probe("<TextInput multiline style={[a, NO_SCROLL]} />\nconst NO_SCROLL = (Platform.OS === 'web' ? { overflow: 'hidden' } : {}) as object;\n")).toBe(0);
    expect(probe("<TextInput multiline style={{ overflowY: 'auto' }} onBlur={() => a > b} />")).toBe(0);
    expect(probe('<TextInput multiline={false} style={styles.input} />')).toBe(0);
    expect(probe('<TextInput value={v} style={styles.input} />')).toBe(0);
    expect(multilineHits({ rel: 'ui/probe.ts', text: '<TextInput multiline />' })).toHaveLength(0);
    // the source tree
    const ui = FILES.filter((f) => f.rel.startsWith('ui/'));
    expect(ui.flatMap((f) => jsxOpeningTags(f.text, 'TextInput')).filter((t) => /\bmultiline\b/.test(t.match)).length, 'the check sees the multiline fields').toBeGreaterThan(3);
    const found = ui.flatMap((f) => multilineHits(f).filter(() => !MULTILINE_ALLOWLIST.some((a) => a.file === f.rel)).map((h) => `src/${f.rel}:${h.line}`));
    expect(found, 'a multiline TextInput sets overflow on the web (hidden for a field that grows, auto with data-scrollarea for one that scrolls)').toEqual([]);
    for (const a of MULTILINE_ALLOWLIST) {
      const file = FILES.find((f) => f.rel === a.file);
      expect(file, `Ausnahme für fehlende Datei: ${a.file}`).toBeDefined();
      expect(multilineHits(file!).length, `src/${a.file} needs no exception any more`).toBeGreaterThan(0);
      expect(a.reason.length).toBeGreaterThan(20);
    }
  });

  it('src/app importiert keine Datenbanktreiber (nur DbGate und createRepository)', () => {
    expect(violations(FILES.filter((f) => f.rel.startsWith('app/')), APP_FORBIDDEN)).toEqual([]);
  });

  it('src/core bleibt reines TypeScript (Ausnahmen nur in den Store-Adaptern)', () => {
    expect(violations(FILES.filter((f) => f.rel.startsWith('core/')), CORE_FORBIDDEN, CORE_EXCEPTIONS)).toEqual([]);
  });

  // r14-rb1 (E6, Überläufe Fund 10): Text and TextInput only through the text shell, which caps the system's text size natively.
  // The second net beside eslint.config.js: what no import rule sees – Reanimated's Animated.Text, an animated component made of
  // React Native's Text, a require() of it.
  it('Text and TextInput in src/ui and src/app come only through the text shell src/ui/common/AppText (r14-rb1, E6)', () => {
    const shell = /^ui\/common\/AppText(\.native|\.web)?\.tsx$/;
    const scope = FILES.filter((f) => /^(ui|app)\/.*\.(ts|tsx)$/.test(f.rel) && !shell.test(f.rel));
    const bypass = /\bAnimated\.Text\b|createAnimatedComponent\(\s*(?:RN)?(?:Text|TextInput)\b|require\(\s*'react-native'\s*\)\s*\.\s*(?:Text|TextInput)\b/;
    const hit = (re: RegExp, s: string) => findAll(s, re).length > 0;
    for (const s of ['<Animated.Text style={a}>', 'Animated.createAnimatedComponent(TextInput)', "require('react-native').Text"]) expect(hit(bypass, s), s).toBe(true);
    for (const s of ['<AnimatedText>', 'Animated.View', "require('react-native').View"]) expect(hit(bypass, s), s).toBe(false);
    expect(scope.filter((f) => f.text.includes("from '@/ui/common/AppText'")).length, 'the shell is in use').toBeGreaterThan(100);
    expect(scope.flatMap((f) => findAll(f.text, bypass).map((h) => `src/${f.rel}:${h.line} ${h.match}`))).toEqual([]);
  });
});
