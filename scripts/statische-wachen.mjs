// Static guards (Paket r14-gf11, Auftrag runde14-1.0.1 Paket GF11; Systemanalyse M3 in
// .werkstatt/r16/systemanalyse/methodik/BERICHT.md; N222
//). Part of npm run check (blocking): npm run check:statisch. Five rules over the native
// sources of src (TypeScript parser, syntax only, about 0.5 s), each for a class of fault the web and Jest never show:
//
//   tap-max-duration       Gesture.Tap() sets maxDuration in its chain, or a comment gives the reason. RNGH fails a tap held
//                          longer than its default 500 ms – a slow tap does nothing (N214-2, diagnosis anlegen-touch).
//   frame-callback-inline  useFrameCallback never gets an inline function: a new function each render registers the frame
//                          callback anew on every render (diagnosis ziehen-touch, N215-2 side finding).
//   scroll-persist-taps    every scroll surface (ScrollView, FlatList, SectionList, VirtualizedList, also as Animated.* or from
//                          react-native-gesture-handler) sets keyboardShouldPersistTaps as its own attribute; the default
//                          „never“ swallows the first tap while the keyboard is open (N214-2, N215-4). A spread does not count.
//   hold-gesture           activateAfterLongPress only in the shared hold gesture of GF2 (HOLD_GESTURE_HOMES): RNGH's long-press
//                          activation can stay lifted without an end (N214-3, diagnosis ziehen-touch).
//   mixed-animated-style   (r14-gl7, KP-1 step 0 of the core study .werkstatt/kernpruefung/BERICHT.md) a useAnimatedStyle never
//                          returns layout values (width, height, top, left, right, bottom, min/max sizes, margin, padding) together
//                          with values of the fast path (transform, opacity, zIndex, backgroundColor, border colours): Reanimated
//                          4.5.1 updates a view without partial updates – one layout value sends the whole update, the transform
//                          with it, through the shadow-tree commit every frame. One style for the layout, one for the motion.
//
// Exception with a reason (recipe in docs/CODEKARTE.md §7): a comment `guard-ok(<rule>): <reason>` on the line of the finding or
// in the comment lines directly above it or above its statement; the reason needs at least two words and 12 characters.
// Known violations (KNOWN) wait for their package: a group (rule, file, place) may hold at most its known number. More is red
// (a new violation); fewer is red as well until the entry is lowered – the list only shrinks.
//
//   npm run check:statisch          check; exit code 1 on a new violation or a stale entry
//   node scripts/statische-wachen.mjs --liste   every finding with its place, the allowed ones with their reason

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { listFiles, nativeSources } from './nativ-quellen.mjs';

const require = createRequire(import.meta.url);

export const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));

/** The rules: id → what is wrong (German, for the report). */
export const RULES = {
  'tap-max-duration': 'Gesture.Tap() ohne maxDuration (RNGH bricht einen Tipp nach 500 ms ab); maxDuration setzen oder Grund als Kommentar',
  'frame-callback-inline': 'useFrameCallback mit einer Inline-Funktion (bei jedem Render neu angemeldet); stabile Funktion übergeben (useCallback)',
  'scroll-persist-taps': 'Scroll-Fläche ohne eigenes keyboardShouldPersistTaps (Vorgabe „never“ schluckt den ersten Tipp bei offener Tastatur)',
  'hold-gesture': 'activateAfterLongPress außerhalb der gemeinsamen Halte-Geste aus GF2 (Heben ohne Ende möglich, N214-3)',
  'mixed-animated-style':
    'useAnimatedStyle mischt Layout-Werte (width, height, top …) mit transform, opacity, zIndex oder Farben – Reanimated schickt dann jedes Bild ganz über den Schattenbaum; in einen Stil für das Layout und einen für die Bewegung teilen (KP-1)',
};

/**
 * Files that may call activateAfterLongPress: the shared hold gesture of GF2 (Auftrag runde14-1.0.1, Paket GF2 requirement 2) –
 * its liftAfterHold keeps it for the web only (Gesture Handler's web pan activates only from BEGAN); natively all nine places
 * lift with the LongPress of holdToDrag.
 * @type {Set<string>}
 */
export const HOLD_GESTURE_HOMES = new Set(['src/ui/drag/holdGesture.ts']);

/**
 * Known violations (Systemanalyse scan.json, 2026-11-18) and the package that removes them: rule, file, place (enclosing
 * declaration, „outer/inner“) and how many. Lower or delete an entry as soon as its package fixes the place.
 */
export const KNOWN = [
  // GF5 requirements 3, 8 and 9 (r14-gf5): every tap sets maxDuration (no limit without a competing hold, else the hold's time) and
  // every scroll surface keyboardShouldPersistTaps – no entry left
  // GF2 requirement 2 (r14-gf2): every hold lifts through liftAfterHold (HOLD_GESTURE_HOMES) – no entry left
  // r14-gl7 (KP-1 step 0): the board and the drag ghost split their styles – no entry there; the 28 mixed styles of calendar,
  // pinboard, library and phone page wait for the later steps of KP-1 (Robin's question R1), counted at the state after GL6
  { rule: 'mixed-animated-style', file: 'src/ui/calendar/DayColumn.tsx', at: 'CreatePreview/style', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/calendar/DropMarks.tsx', at: 'SnapGhost/style', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/calendar/DropMarks.tsx', at: 'TargetMarks/outline', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/calendar/DropMarks.tsx', at: 'TargetMarks/dock', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/calendar/DropMarks.tsx', at: 'DockOver/style', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/canvas/CanvasCardControls.tsx', at: 'CanvasCardControlsImpl/pos', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/canvas/CanvasCardControls.tsx', at: 'OrphanRemove/style', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/canvas/CanvasCardControls.tsx', at: 'WholeButton/style', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/canvas/CanvasCardControls.tsx', at: 'MenuAbove/style', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/canvas/CanvasCardControls.tsx', at: 'FieldsButton/style', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/canvas/CanvasCardControls.tsx', at: 'FieldsButton/chevron', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/canvas/CanvasCardControls.tsx', at: 'Grips/pillV', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/canvas/CanvasCardControls.tsx', at: 'Grips/pillH', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/canvas/CanvasCardView.tsx', at: 'CanvasCardViewImpl/style', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/canvas/CanvasCardView.tsx', at: 'WriteBandRing/ring', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/canvas/CanvasEdgeTools.tsx', at: 'EdgeDraftLayer/line', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/canvas/CanvasEdgeTools.tsx', at: 'EdgeDraftLayer/ring', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/canvas/CanvasSurface.tsx', at: 'CanvasSurface/marqueeStyle', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/canvas/CanvasSurface.tsx', at: 'CanvasSurface/marqueeNoteStyle', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/canvas/CanvasSurface.tsx', at: 'DeleteZoneView/box', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/canvas/CanvasWriteToolbar.tsx', at: 'WriteToolbar/style', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/library/DocChipDragLayer.tsx', at: 'DocChipGhost/ghostStyle', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/library/DocChipDragLayer.tsx', at: 'DocChipGhost/clipStyle', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/library/DocChipDragLayer.tsx', at: 'DocChipGhost/ringStyle', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/library/DocChipDragLayer.tsx', at: 'DocTakeMark/clipStyle', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/library/DocChipDragLayer.tsx', at: 'DocTakeMark/ringStyle', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/mobile/MobilePage.tsx', at: 'SubSectionImpl/frameStyle', count: 1, pkg: 'KP-1' },
  { rule: 'mixed-animated-style', file: 'src/ui/mobile/MobilePage.tsx', at: 'SubSectionImpl/nameStyle', count: 1, pkg: 'KP-1' },
];

/** Cheap pre-filter: a file without any of these has nothing to check. */
const TRIGGER_RE = /Gesture\.Tap|useFrameCallback|activateAfterLongPress|ScrollView|FlatList|SectionList|VirtualizedList|useAnimatedStyle/;

/** mixed-animated-style: style keys that lay out (the shadow tree) and keys Reanimated updates on its synchronous path. */
const LAYOUT_KEY_RE = /^(width|height|top|left|right|bottom|minHeight|maxHeight|minWidth|maxWidth|margin\w*|padding\w*)$/;
const FAST_KEY_RE = /^(transform|opacity|zIndex|backgroundColor|border\w*Color)$/;

/** Scroll components by name and the packages they come from (as imported name or as a member of an imported `Animated`). */
const SCROLLERS = new Set(['ScrollView', 'FlatList', 'SectionList', 'VirtualizedList']);
const SCROLLER_PACKAGES = new Set(['react-native', 'react-native-reanimated', 'react-native-gesture-handler']);

const ALLOW_RE = /guard-ok\(([a-z-]+)\):\s*(.*)/;

/** A reason worth the name: at least two words and 12 characters. */
const goodReason = (text) => text.trim().length >= 12 && text.trim().split(/\s+/).length >= 2;

let tsModule;
function ts() {
  tsModule ??= require('typescript');
  return tsModule;
}

/** Names imported from a package: local name → { pkg, name } (name = the exported name; 'default' or '*' for those imports). */
function importsOf(sf) {
  const t = ts();
  const out = new Map();
  for (const st of sf.statements) {
    if (!t.isImportDeclaration(st) || !t.isStringLiteral(st.moduleSpecifier) || !st.importClause) continue;
    const pkg = st.moduleSpecifier.text;
    const c = st.importClause;
    if (c.name) out.set(c.name.text, { pkg, name: 'default' });
    if (c.namedBindings && t.isNamespaceImport(c.namedBindings)) out.set(c.namedBindings.name.text, { pkg, name: '*' });
    if (c.namedBindings && t.isNamedImports(c.namedBindings)) {
      for (const el of c.namedBindings.elements) out.set(el.name.text, { pkg, name: (el.propertyName ?? el.name).text });
    }
  }
  return out;
}

/** Method names of a builder chain that starts at `node` (Gesture.Tap() → .a().b() …). */
function chainOf(node) {
  const t = ts();
  const names = [];
  let cur = node;
  while (cur.parent && t.isPropertyAccessExpression(cur.parent) && cur.parent.expression === cur && cur.parent.parent && t.isCallExpression(cur.parent.parent)) {
    names.push(cur.parent.name.text);
    cur = cur.parent.parent;
  }
  return names;
}

/** Name of a declaration-like node, or null. */
function nameOf(n) {
  const t = ts();
  if ((t.isVariableDeclaration(n) || t.isFunctionDeclaration(n) || t.isMethodDeclaration(n) || t.isPropertyAssignment(n) || t.isClassDeclaration(n)) && n.name && t.isIdentifier(n.name)) return n.name.text;
  return null;
}

/** The place of a node: its outermost named declaration and the nearest one, „outer/inner“ (one name when they are the same). */
function placeOf(node) {
  let near = null;
  let outer = null;
  for (let n = node.parent; n; n = n.parent) {
    const name = nameOf(n);
    if (!name) continue;
    near ??= name;
    outer = name;
  }
  if (!outer) return '(Modul)';
  return near === outer ? outer : `${outer}/${near}`;
}

/** The statement a node belongs to (for comments above it). */
function statementOf(node) {
  const t = ts();
  let n = node;
  while (n.parent && !t.isSourceFile(n.parent) && !t.isBlock(n.parent) && !t.isCaseClause(n.parent)) n = n.parent;
  return n;
}

const COMMENT_LINE_RE = /^\s*(\/\/|\/\*|\*|\{\s*\/\*)/;

/** The reason of an exception for `rule` at `node`: the comment on its line or directly above it or above its statement. */
function allowedReason(sf, lines, node, rule) {
  const startLines = new Set([sf.getLineAndCharacterOfPosition(node.getStart(sf)).line, sf.getLineAndCharacterOfPosition(statementOf(node).getStart(sf)).line]);
  const candidates = [];
  for (const start of startLines) {
    candidates.push(lines[start]);
    for (let i = start - 1; i >= 0 && COMMENT_LINE_RE.test(lines[i]); i--) candidates.push(lines[i]);
  }
  for (const text of candidates) {
    const m = ALLOW_RE.exec(text ?? '');
    if (m && m[1] === rule) return { reason: m[2].replace(/\*\/\s*\}?\s*$/, '').trim() };
  }
  return null;
}

/**
 * The findings of one file: [{ rule, file, line, at, allowed?: reason, badReason?: text }]. `file` is repo-relative with '/'.
 * Pure: only the text is read. `holdHomes`: the files of the shared hold gesture (tests pass their own).
 */
export function checkSource(file, text, { holdHomes = HOLD_GESTURE_HOMES } = {}) {
  if (!TRIGGER_RE.test(text)) return [];
  const t = ts();
  const sf = t.createSourceFile(file, text, t.ScriptTarget.ESNext, true, /x$/.test(file) ? t.ScriptKind.TSX : t.ScriptKind.TS);
  const lines = text.split(/\r?\n/);
  const imports = importsOf(sf);
  const out = [];
  const add = (rule, node) => {
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
    const finding = { rule, file, line, at: placeOf(node) };
    const allow = allowedReason(sf, lines, node, rule);
    if (allow && goodReason(allow.reason)) finding.allowed = allow.reason;
    else if (allow) finding.badReason = allow.reason;
    out.push(finding);
  };
  const fromPackage = (local, pkgs) => {
    const imp = imports.get(local);
    return imp !== undefined && pkgs.has(imp.pkg) ? imp : null;
  };
  const isScroller = (tag) => {
    // ScrollView, or an alias of it, imported from React Native, Reanimated or Gesture Handler
    if (t.isIdentifier(tag)) return SCROLLERS.has(fromPackage(tag.text, SCROLLER_PACKAGES)?.name);
    // Animated.ScrollView with Animated imported from one of them (Reanimated's default, React Native's named export)
    if (t.isPropertyAccessExpression(tag) && t.isIdentifier(tag.expression)) return SCROLLERS.has(tag.name.text) && fromPackage(tag.expression.text, SCROLLER_PACKAGES) !== null;
    return false;
  };
  const GESTURE_PACKAGES = new Set(['react-native-gesture-handler']);
  const REANIMATED_PACKAGES = new Set(['react-native-reanimated']);
  // the keys of the object literals a style callback builds (also nested: transform's entries are none of the listed keys)
  const mixesLayoutAndFast = (fn) => {
    let layout = false;
    let fast = false;
    const walk = (k) => {
      if ((t.isPropertyAssignment(k) || t.isShorthandPropertyAssignment(k)) && (t.isIdentifier(k.name) || t.isStringLiteral(k.name))) {
        const key = k.name.text;
        if (LAYOUT_KEY_RE.test(key)) layout = true;
        if (FAST_KEY_RE.test(key)) fast = true;
      }
      t.forEachChild(k, walk);
    };
    walk(fn);
    return layout && fast;
  };
  const visit = (n) => {
    if (t.isCallExpression(n)) {
      const callee = n.expression;
      // Gesture.Tap() of react-native-gesture-handler without maxDuration in its chain
      if (t.isPropertyAccessExpression(callee) && t.isIdentifier(callee.expression) && callee.expression.text === 'Gesture' && callee.name.text === 'Tap' && fromPackage('Gesture', GESTURE_PACKAGES)?.name === 'Gesture') {
        if (!chainOf(n).includes('maxDuration')) add('tap-max-duration', n);
      }
      if (t.isIdentifier(callee) && callee.text === 'useFrameCallback') {
        const fn = n.arguments[0];
        if (fn && (t.isArrowFunction(fn) || t.isFunctionExpression(fn))) add('frame-callback-inline', n);
      }
      if (t.isPropertyAccessExpression(callee) && callee.name.text === 'activateAfterLongPress' && !holdHomes.has(file)) add('hold-gesture', n);
      // useAnimatedStyle of Reanimated whose callback returns layout and fast-path values together
      if (t.isIdentifier(callee) && fromPackage(callee.text, REANIMATED_PACKAGES)?.name === 'useAnimatedStyle') {
        const fn = n.arguments[0];
        if (fn && mixesLayoutAndFast(fn)) add('mixed-animated-style', n);
      }
    }
    if ((t.isJsxOpeningElement(n) || t.isJsxSelfClosingElement(n)) && isScroller(n.tagName)) {
      const own = n.attributes.properties.some((p) => t.isJsxAttribute(p) && p.name.getText(sf) === 'keyboardShouldPersistTaps');
      if (!own) add('scroll-persist-taps', n);
    }
    t.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** Findings of all files: `sources` = [{ file, text }]. */
export function checkSources(sources, opts) {
  return sources.flatMap(({ file, text }) => checkSource(file, text, opts));
}

const groupKey = (rule, file, at) => `${rule}|${file}|${at}`;

/**
 * Findings against the known list: `fresh` = violations beyond the known number of their group (all lines of the group, since
 * which one is new cannot be told), `stale` = known entries with fewer findings than listed, `bad` = exception comments whose
 * reason is too thin, `known` and `allowed` for the report.
 */
export function compareKnown(findings, known = KNOWN) {
  const groups = new Map();
  const bad = [];
  const allowed = [];
  for (const f of findings) {
    if (f.allowed) {
      allowed.push(f);
      continue;
    }
    if (f.badReason !== undefined) bad.push(f);
    const key = groupKey(f.rule, f.file, f.at);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }
  const knownCount = new Map(known.map((k) => [groupKey(k.rule, k.file, k.at), k]));
  const fresh = [];
  const knownFindings = [];
  for (const [key, list] of groups) {
    const k = knownCount.get(key);
    if (!k || list.length > k.count) fresh.push({ rule: list[0].rule, file: list[0].file, at: list[0].at, lines: list.map((f) => f.line), count: list.length, known: k?.count ?? 0 });
    else knownFindings.push(...list.map((f) => ({ ...f, pkg: k.pkg })));
  }
  const stale = [];
  for (const k of known) {
    const n = groups.get(groupKey(k.rule, k.file, k.at))?.length ?? 0;
    if (n < k.count) stale.push({ ...k, found: n });
  }
  return { fresh, stale, bad, known: knownFindings, allowed };
}

/** Text of a result for the console (German, like the other guards). */
export function reportText(result, stats) {
  const lines = [];
  for (const f of result.fresh) {
    lines.push(`Neu: ${f.file}:${f.lines.join(', ')} (${f.at}) [${f.rule}] ${RULES[f.rule]}${f.known ? ` – ${f.count} statt bekannt ${f.known}` : ''}`);
  }
  for (const f of result.bad) lines.push(`Ausnahme ohne Grund: ${f.file}:${f.line} [${f.rule}] „guard-ok(${f.rule}): ${f.badReason}“ – der Grund braucht mindestens zwei Wörter und 12 Zeichen`);
  for (const k of result.stale) {
    lines.push(`Liste verkleinern: ${k.file} (${k.at}) [${k.rule}] steht mit ${k.count} in KNOWN, gefunden ${k.found} – Eintrag in scripts/statische-wachen.mjs auf ${k.found} setzen oder streichen (${k.pkg})`);
  }
  const byPkg = {};
  for (const f of result.known) byPkg[f.pkg] = (byPkg[f.pkg] ?? 0) + 1;
  const pkgText = Object.entries(byPkg).sort().map(([p, n]) => `${p} ${n}`).join(', ');
  const failed = result.fresh.length + result.stale.length + result.bad.length;
  lines.push(
    `Statische Wachen: ${stats.files} native Dateien, ${stats.parsed} geparst; bekannt ${result.known.length}${pkgText ? ` (${pkgText})` : ''}, Ausnahmen mit Grund ${result.allowed.length}, neu ${result.fresh.length}, Liste zu verkleinern ${result.stale.length}, Ausnahmen ohne Grund ${result.bad.length}${failed ? ' – rot' : ''}${stats.ms === undefined ? '' : `, ${(stats.ms / 1000).toFixed(1)} s`}.`,
  );
  return lines.join('\n');
}

function main(argv) {
  const started = Date.now();
  const files = nativeSources(listFiles(join(REPO, 'src')).map((f) => `src/${f}`));
  const sources = files.map((file) => ({ file, text: readFileSync(join(REPO, file), 'utf8') }));
  const findings = checkSources(sources);
  const result = compareKnown(findings);
  if (argv.includes('--liste')) {
    for (const f of findings) {
      const k = KNOWN.find((e) => e.rule === f.rule && e.file === f.file && e.at === f.at);
      console.log(`${f.allowed ? 'Ausnahme' : k ? `bekannt ${k.pkg}` : 'NEU'} ${f.file}:${f.line} (${f.at}) [${f.rule}]${f.allowed ? `: ${f.allowed}` : ''}`);
    }
  }
  const parsed = sources.filter((s) => TRIGGER_RE.test(s.text)).length;
  console.log(reportText(result, { files: files.length, parsed, ms: Date.now() - started }));
  process.exit(result.fresh.length + result.stale.length + result.bad.length ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main(process.argv.slice(2));
