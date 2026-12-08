// Which browser tests a change touches (Auftrag runde12-tempo, Anf. 9): the changed files since a base (default HEAD, with
// the working tree and untracked files) → area tags from tests/web/bereiche.json (the only mapping) → the cases carrying them.
// A changed spec brings the area tags it carries; a path under "alle" (the test environment) selects the whole suite; a path
// under "knoten" (a file the whole app stands on) adds the cross-section @smoke to the areas and a hint to --alle; no hit →
// @smoke (P15-TEMPO-B4: the whole suite only for the test environment or with --alle, never per package).
//
//   node scripts/betroffen.mjs [basis]                  show the selection for the working tree
//   node scripts/betroffen.mjs --dateien a.tsx,b.ts     show the selection for these paths (no git; for checks)
//
// The run itself: npm run test:web:betroffen [basis] (scripts/test-web.mjs --betroffen).
// Closing run at the end of a package (E8-A, Paket r13-h3b; stage (a) by cases after Robin N135, Paket r13-t2): plan, cases
// and share below as pure functions („closing run“); npm run test:web:betroffen -- --abschluss [basis] [--projekt=<name>]
// [--nur-plan] counts and runs it.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MAP_FILE = join(REPO, 'tests', 'web', 'bereiche.json');
export const SMOKE_TAG = '@smoke';

/** Glob (** any path parts, * part of a name) → RegExp over a repo-relative path with forward slashes. */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      re += '.*';
      i++;
      if (glob[i + 1] === '/') i++;
    } else if (c === '*') re += '[^/]*';
    else re += c.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

export function loadAreas(file = MAP_FILE) {
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  return {
    all: raw.alle.map(globToRegExp),
    knots: (raw.knoten ?? []).map(globToRegExp),
    areas: Object.entries(raw.bereiche).map(([tag, a]) => ({ tag, title: a.titel, patterns: a.pfade.map(globToRegExp) })),
  };
}

const git = (args) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

/** Changed paths against `base` (working tree included) plus untracked files, repo-relative with forward slashes. */
export function changedFiles(base = 'HEAD') {
  const tracked = git(['diff', '--name-only', base]).split('\n');
  const untracked = git(['ls-files', '--others', '--exclude-standard']).split('\n');
  return [...new Set([...tracked, ...untracked].map((p) => p.trim()).filter(Boolean))].sort();
}

/**
 * Selection for the given paths. Returns { all, tags, perFile, knots, unmapped }: `all` when a path selects the whole suite;
 * `tags` the area tags (with @smoke for a knot file); `perFile` the reason per path; `knots` the changed knot files; `unmapped`
 * app paths (src/) no area claims (they fall back to @smoke). `specTags: false` leaves out the area tags a changed spec
 * carries (the closing run's stage (c): only the areas of the changed source files).
 */
export function selectFor(files, map = loadAreas(), { specTags = true } = {}) {
  const areaTags = new Set(map.areas.map((a) => a.tag));
  const tags = new Set();
  const perFile = [];
  const unmapped = [];
  const knots = [];
  let all = false;
  for (const file of files) {
    const p = file.replace(/\\/g, '/');
    if (map.all.some((re) => re.test(p))) {
      all = true;
      perFile.push({ file: p, tags: ['alle'] });
      continue;
    }
    const hit = map.areas.filter((a) => a.patterns.some((re) => re.test(p))).map((a) => a.tag);
    if (specTags && /^tests\/web\/.+\.spec\.ts$/.test(p) && existsSync(join(REPO, p))) {
      // a changed spec: the area tags it carries
      const text = readFileSync(join(REPO, p), 'utf8');
      for (const m of text.matchAll(/'(@[a-z]+)'/g)) if (areaTags.has(m[1])) hit.push(m[1]);
    }
    if (map.knots.some((re) => re.test(p))) {
      knots.push(p);
      hit.push(SMOKE_TAG);
    }
    const unique = [...new Set(hit)];
    for (const t of unique) tags.add(t);
    if (unique.length) perFile.push({ file: p, tags: unique });
    else if (/^src\//.test(p)) unmapped.push(p);
  }
  return { all, tags: [...tags].sort(), perFile, knots, unmapped };
}

/** The grep for Playwright: null = whole suite. */
export function grepFor(selection) {
  if (selection.all) return null;
  return selection.tags.length ? selection.tags.join('|') : SMOKE_TAG;
}

/** One line per changed path with its areas (and the app paths no area claims). */
function fileLines(selection, files) {
  const lines = [];
  if (!files.length) lines.push('Keine geänderten Dateien.');
  for (const { file, tags } of selection.perFile) lines.push(`  ${file} → ${tags.join(' ')}`);
  for (const file of selection.unmapped) lines.push(`  ${file} → keinem Bereich zugeordnet (tests/web/bereiche.json ergänzen)`);
  return lines;
}

export function describeSelection(selection, files) {
  const lines = fileLines(selection, files);
  const grep = grepFor(selection);
  lines.push(grep === null ? 'Auswahl: ganze Suite (eine Datei der Testumgebung unter „alle“)' : grep === SMOKE_TAG && !selection.knots?.length ? 'Auswahl: kein Bereich getroffen – Querschnitt @smoke' : `Auswahl: ${grep}`);
  if (grep !== null && selection.knots?.length) {
    lines.push(`Hinweis: ${selection.knots.length === 1 ? 'eine Knotendatei' : `${selection.knots.length} Knotendateien`} geändert (Querschnitt @smoke dazu) – die ganze Suite läuft je Los oder mit npm run test:web -- --alle.`);
  }
  return lines.join('\n');
}

// ------------------------------------------------------------------------------------------------ closing run (E8-A)
// Once at the end of a package (Fahrplan §3.6 Punkt 2; E8-A, Robin N104): (a) the changed and new specs with the specs
// named on the command line (earlier fixes of the same function, L-78, L-82), by cases after Robin N135 (3) (below, „cases of
// stage (a)“): new and changed cases ×3 in all projects, the other cases ×3 in mobile, ipad and tablet and ×1 in desktop, all
// without retry; (b) the cross-section @smoke once in all projects; (c) the computed selection from the areas of the
// changed source files only (a changed spec's own area tags left out) once in desktop and the touched projects – but only
// while it covers at most half of the cases of those projects (counted by Playwright's --list, no browser, no server), else
// the whole suite at the end of the Los takes it over. Pure: paths, projects, spec texts and listed cases in, plan and lines
// out; scripts/test-web.mjs --abschluss lists and runs, the code map (H7) only calls these.

/** The Playwright projects (playwright.config.ts „projects“); desktop runs in stage (c) always, (a) and (b) run in all. */
export const PROJECTS = ['desktop', 'tablet', 'mobile', 'ipad'];
/** Stage (c) runs only up to this share of the cases (E8-A: „höchstens die Hälfte“). */
export const ABSCHLUSS_MAX_SHARE = 0.5;
/** Stage (a): runs of new and changed cases and of all cases on touch devices, without retry (N135 (3): „weiter dreimal“). */
export const ABSCHLUSS_REPEAT = 3;
/** „Am PC“ (H2-E4): its old cases run once in stage (a) (N135 (3): „Alte Tests am PC nur noch einmal“). */
export const PC_PROJECT = 'desktop';
/**
 * The touch devices of N135 (3) „(iPad, Handy, Tablet)“ (H2-E4): every case ×3 – tablet too, although playwright.config.ts
 * gives it no hasTouch (×1 for tablet only on Robin's word), so never derived from hasTouch. A project in neither list counts
 * as touch (×3, the safe side).
 */
export const TOUCH_PROJECTS = ['mobile', 'ipad', 'tablet'];

/**
 * Sammelrunde Los 1.0.2-A (R14-ABN-1; Fehlersuche Los 1.0.1): the whole suite (`--alle`) in one run per project, one after another,
 * when one run would not fit the local overall limit – its uncapped limit (`uncappedMs`: cases × mean / runs × reserve + fixed)
 * above `maxMs`. Before, the run stopped at the limit half way (2261 cases with 3 runs beside a big foreign program needed about
 * 79 min, the limit is 60). Each part has its own limit. Not in the CI (its job has its own limit and every core), not when the
 * command line names a project, a global timeout or a shard (the caller chose). Returns the projects in order, or null: one run.
 * @param {{ uncappedMs: number, maxMs: number, ci?: boolean, args?: readonly string[], projects?: readonly string[] }} o
 * @returns {string[] | null}
 */
export function wholeSuiteSplit({ uncappedMs, maxMs, ci = false, args = [], projects = PROJECTS }) {
  if (ci || !(uncappedMs > maxMs)) return null;
  if (args.some((a) => /^--(project|global-timeout|shard)\b/.test(a))) return null;
  return [...projects];
}

const SPEC_PATH = /^tests\/web\/.+\.spec\.ts$/;
const inRepo = (p) => existsSync(join(REPO, p));
const projectArgs = (projects) => projects.map((p) => `--project=${p}`);

// ------------------------------------------------------------------------------------------------ cases of stage (a) (N135)
// Robin N135 (3), 2026-11-07: „Alte Tests am PC nur noch einmal, neue und geänderte Tests sowie alle Touch-Geräte (iPad,
// Handy, Tablet) weiter dreimal.“ Terms (H2-E4): new or changed = a case of a new spec, a case with a new title or a case
// whose test body the diff touches; a diff outside every test body (helpers, hooks, describe options) changes all cases of
// the spec; named specs (earlier fixes, L-78, L-82) are old tests. Test bodies come from the TypeScript parser (no type check,
// loaded only when a spec changed), changed lines from git diff -U0, cases from Playwright's --list.

let typescript = null;
const tsLib = () => (typescript ??= createRequire(import.meta.url)('typescript'));
/** test(…) and its forms that declare a case (with a title first and a function after it). */
const BODY_CALLS = new Set(['test', 'test.only', 'test.skip', 'test.fixme', 'test.fail']);
const DESCRIBE_CALL = /^test\.describe(?:\.(?:only|skip|fixme|serial|parallel))*$/;

/**
 * The test bodies of a spec text: a call test(…), test.only, test.skip, test.fixme or test.fail with a title first and a
 * function after it (a modifier such as test.skip(cond, 'why') or test.fixme(true, 'H-5') is none; hooks are none). →
 * { bodies: [{ start, end, key, titles }], describes: [{ start, end, key }], code: Set<number> }: `start`/`end` the lines of
 * the whole call (1-based, title and options included), `key` the source text of the describe titles and the test title (the
 * same case in two versions of the file), `titles` per element of the title path a string, a RegExp (template literal) or
 * null (any other expression); `describes` the describe calls with the source text of their title path; `code` the lines
 * that hold a token (blank and comment-only lines hold none).
 * @param {string} text
 */
export function specBodies(text, ts = tsLib()) {
  const sf = ts.createSourceFile('spec.ts', String(text ?? ''), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const lineOf = (pos) => sf.getLineAndCharacterOfPosition(pos).line + 1;
  const isFn = (n) => !!n && (ts.isArrowFunction(n) || ts.isFunctionExpression(n));
  const nameOf = (e) => {
    if (ts.isIdentifier(e)) return e.text;
    if (!ts.isPropertyAccessExpression(e)) return null;
    const head = nameOf(e.expression);
    return head == null ? null : `${head}.${e.name.text}`;
  };
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const titleOf = (n) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return n.text;
    if (ts.isTemplateExpression(n)) return new RegExp(`^${esc(n.head.text)}${n.templateSpans.map((s) => `[\\s\\S]*${esc(s.literal.text)}`).join('')}$`);
    return null;
  };
  const bodies = [];
  const describes = [];
  const visit = (node, path) => {
    if (ts.isCallExpression(node)) {
      const name = nameOf(node.expression);
      const [first, ...rest] = node.arguments;
      if (name && BODY_CALLS.has(name) && first && !isFn(first) && rest.some(isFn)) {
        const key = [...path.map((p) => p.text), first.getText(sf)].join(' › ');
        bodies.push({ start: lineOf(node.getStart(sf)), end: lineOf(node.end), key, titles: [...path.map((p) => p.title), titleOf(first)] });
        return;
      }
      if (name && DESCRIBE_CALL.test(name)) {
        // an anonymous describe adds no title (Playwright leaves empty titles out of the title path)
        const inner = first && !isFn(first) ? [...path, { text: first.getText(sf), title: titleOf(first) }] : path;
        describes.push({ start: lineOf(node.getStart(sf)), end: lineOf(node.end), key: inner.map((p) => p.text).join(' › ') });
        for (const arg of node.arguments) visit(arg, isFn(arg) ? inner : path);
        return;
      }
    }
    ts.forEachChild(node, (child) => visit(child, path));
  };
  visit(sf, []);
  const code = new Set();
  const mark = (node) => {
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return;
    const kids = node.getChildren(sf);
    if (kids.length) {
      for (const kid of kids) mark(kid);
      return;
    }
    if (node.kind === ts.SyntaxKind.EndOfFileToken) return;
    for (let l = lineOf(node.getStart(sf)), end = lineOf(node.end); l <= end; l++) code.add(l);
  };
  mark(sf);
  return { bodies, describes, code };
}

/** The hunks of a git diff -U0 of one file → [{ oldStart, oldCount, newStart, newCount }] (a count left out is 1). */
export function parseHunks(diff) {
  const hunks = [];
  for (const m of String(diff ?? '').matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)) {
    hunks.push({ oldStart: Number(m[1]), oldCount: m[2] == null ? 1 : Number(m[2]), newStart: Number(m[3]), newCount: m[4] == null ? 1 : Number(m[4]) });
  }
  return hunks;
}

/**
 * What a diff changed in one spec (rule H2-E4) → { status, why, bodies }: status 'neu' (no base: every case new), 'ganz' (a
 * code line outside every test body changed, in the new or the old version: every case changed), 'faelle' (some bodies) or
 * 'unveraendert'; `bodies` those of the current text, each with `changed` and `why`. A body counts as changed when a line of
 * the hunk lies in it (new version) or in the body with the same key (old version), or when its key is new (new title).
 * Blank and comment-only lines outside the bodies change nothing (a new test brings its blank line).
 * @param {{ current: string, base: string|null, diff: string }} texts
 */
export function classifySpec({ current, base, diff }, ts = tsLib()) {
  const now = specBodies(current, ts);
  if (base == null) return { status: 'neu', why: 'neue Spec', bodies: now.bodies.map((b) => ({ ...b, changed: true, why: 'neue Spec' })) };
  const old = specBodies(base, ts);
  const inBody = (bodies, l) => bodies.find((b) => b.start <= l && l <= b.end);
  const touchedNow = new Set();
  const touchedKeys = new Set();
  let outside = null;
  for (const h of parseHunks(diff)) {
    for (let l = h.newStart; l < h.newStart + h.newCount; l++) {
      const b = inBody(now.bodies, l);
      if (b) touchedNow.add(b.start);
      else if (now.code.has(l)) outside ??= `Zeile ${l}`;
    }
    for (let l = h.oldStart; l < h.oldStart + h.oldCount; l++) {
      const b = inBody(old.bodies, l);
      if (b) touchedKeys.add(b.key);
      else if (old.code.has(l)) outside ??= `Zeile ${l} der alten Fassung`;
    }
  }
  if (outside) {
    const why = `außerhalb eines Testkörpers geändert (${outside})`;
    return { status: 'ganz', why, bodies: now.bodies.map((b) => ({ ...b, changed: true, why })) };
  }
  const oldKeys = new Set(old.bodies.map((b) => b.key));
  const bodies = now.bodies.map((b) => {
    const why = touchedNow.has(b.start) || touchedKeys.has(b.key) ? 'Testkörper geändert' : oldKeys.has(b.key) ? null : 'neuer Titel';
    return { ...b, changed: why != null, why };
  });
  return { status: bodies.some((b) => b.changed) ? 'faelle' : 'unveraendert', why: null, bodies };
}

const gitText = (args) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });

/**
 * classifySpec for each spec against `base` (working tree included): the text on disk, the base version from git show (none:
 * a new spec) and git diff -U0. → Map<spec, classification>. `read` and `run` stand in for the disk and git in checks.
 */
export function specChanges(specs, base = 'HEAD', { read = (p) => readFileSync(join(REPO, p), 'utf8'), run = gitText } = {}) {
  const out = new Map();
  for (const spec of specs) {
    let old = null;
    try {
      old = run(['show', `${base}:${spec}`]);
    } catch {
      old = null; // not in the base: a new spec
    }
    const diff = old == null ? '' : run(['diff', '--no-color', '--no-ext-diff', '-U0', base, '--', spec]);
    out.set(spec, classifySpec({ current: read(spec), base: old, diff }));
  }
  return out;
}

/** Does a body's title path fit a listed case's (same length, every known element equal or matching)? */
const titlesFit = (body, titlePath) =>
  !Array.isArray(titlePath) || (body.titles.length === titlePath.length && body.titles.every((m, i) => m == null || (typeof m === 'string' ? m === titlePath[i] : m.test(titlePath[i]))));

/**
 * The body of a listed case: the one around its line when the title fits, else the only body with that title (the replay
 * reads older listings whose lines moved), else the one around the line; null without any.
 */
export function findBody(bodies, c) {
  const byLine = bodies.find((b) => b.start <= c.line && c.line <= b.end);
  if (byLine && titlesFit(byLine, c.titlePath)) return byLine;
  const byTitle = bodies.filter((b) => titlesFit(b, c.titlePath) && b.titles.every((m) => typeof m === 'string'));
  if (byTitle.length === 1) return byTitle[0];
  return byLine ?? null;
}

/** New or changed (H2-E4)? → { changed, why } for a listed case of a plan's spec; unknown counts as changed (×3, safe side). */
export function caseChange(plan, c) {
  if (plan.named?.includes(c.file)) return { changed: false, why: 'genannt' };
  const spec = plan.changes?.get?.(c.file);
  if (!spec) return { changed: true, why: 'Änderung nicht bestimmt' };
  if (spec.status === 'neu' || spec.status === 'ganz') return { changed: true, why: spec.why };
  const body = findBody(spec.bodies, c);
  if (!body) return { changed: true, why: 'kein Testkörper zur Zeile' };
  return { changed: body.changed, why: body.why };
}

const caseKey = (c) => `${c.project}|${c.file}:${c.line}:${c.column ?? 0}|${(c.titlePath ?? [c.title]).join(' › ')}`;
/** Can a case stand in a Playwright test list? Its loader splits a line at „›“ and trims every part. */
const listable = (c) => Array.isArray(c.titlePath) && c.titlePath.length > 0 && c.titlePath.every((t) => !!t && t === t.trim() && !t.includes('›'));
/**
 * One line of a Playwright test list (--test-list, --test-list-invert): project, file relative to the config's rootDir – the
 * testDir tests/web, not the repo root – and title path.
 */
export const testListLine = (c, testDir = 'tests/web') => `[${c.project}] › ${c.file.startsWith(`${testDir}/`) ? c.file.slice(testDir.length + 1) : c.file} › ${c.titlePath.join(' › ')}`;

/**
 * The cases of `targets` a --test-list-invert can leave out of a run over `scope`: listable, and their line no prefix of the
 * title path of a case in scope that stays (the loader matches title prefixes: a test „A“ would also drop a describe „A“).
 * The others stay in the run – more runs, never fewer.
 */
export function excludable(targets, scope) {
  const out = new Set(targets.map(caseKey));
  return targets.filter(
    (t) =>
      listable(t) &&
      !scope.some((o) => !out.has(caseKey(o)) && o.project === t.project && o.file === t.file && Array.isArray(o.titlePath) && o.titlePath.length >= t.titlePath.length && t.titlePath.every((x, i) => o.titlePath[i] === x)),
  );
}

const perProjectOf = (cases) => {
  const m = new Map();
  for (const p of PROJECTS) if (cases.some((c) => c.project === p)) m.set(p, 0);
  for (const c of cases) m.set(c.project, (m.get(c.project) ?? 0) + 1);
  return m;
};

/**
 * Stage (a) by cases (N135 (3)) for the plan's specs and the listed cases (one listing in all projects, no repetition) →
 * { cases, neu, touch, pc, perSpec, runs, today, planned }: `neu` new and changed cases (×3, all projects), `touch` the
 * other cases outside desktop (×3), `pc` the other cases in desktop (×1); `runs` the two Playwright runs – 'specs' ×3 over
 * the specs without the old desktop cases (--test-list-invert), 'pc' ×1 in desktop without the cases already ×3 – each with
 * `args` (without the list), `invert` (lines of the list) and `cases` (planned runs of cases); `extra` old desktop cases a
 * list cannot leave out (they run ×3); `today` and `planned` the runs of cases before N135 (all ×3) and now.
 */
export function teilEins(plan, listedCases = []) {
  const uniq = [...new Map(listedCases.map((c) => [caseKey(c), c])).values()];
  const perSpec = new Map(plan.specs.map((s) => [s, { named: !!plan.named?.includes(s), status: plan.changes?.get?.(s)?.status ?? null, why: plan.changes?.get?.(s)?.why ?? null, total: 0, changed: 0 }]));
  const neu = [];
  const touch = [];
  const pc = [];
  const cases = uniq.map((c) => {
    const kind = caseChange(plan, c);
    const out = { ...c, ...kind };
    const entry = perSpec.get(c.file);
    if (entry) {
      entry.total++;
      if (kind.changed) entry.changed++;
    }
    (kind.changed ? neu : c.project === PC_PROJECT ? pc : touch).push(out);
    return out;
  });
  const left = excludable(pc, cases); // old desktop cases the ×3 run leaves out
  const leftKeys = new Set(left.map(caseKey));
  const desktop = cases.filter((c) => c.project === PC_PROJECT);
  const already = desktop.filter((c) => !leftKeys.has(caseKey(c))); // desktop cases in the ×3 run
  const notTwice = excludable(already, desktop);
  const runs = [];
  const triple = cases.length - left.length;
  if (triple > 0) {
    runs.push({ key: 'specs', label: `×${ABSCHLUSS_REPEAT}`, how: `(a) und (b) ×${ABSCHLUSS_REPEAT}, alle Projekte`, repeat: ABSCHLUSS_REPEAT, args: [...plan.specs, `--repeat-each=${ABSCHLUSS_REPEAT}`, '--retries=0'], invert: left.map((c) => testListLine(c)), cases: triple * ABSCHLUSS_REPEAT });
  }
  if (left.length) {
    runs.push({ key: 'pc', label: `×1 ${PC_PROJECT}`, how: `(c) ×1 in ${PC_PROJECT}`, repeat: 1, args: [...plan.specs, `--project=${PC_PROJECT}`, '--retries=0'], invert: notTwice.map((c) => testListLine(c)), cases: desktop.length - notTwice.length });
  }
  return {
    cases,
    neu,
    touch,
    pc,
    perSpec,
    runs,
    extra: pc.length - left.length,
    today: cases.length * ABSCHLUSS_REPEAT,
    planned: runs.reduce((sum, r) => sum + r.cases, 0),
  };
}

/** Changed and new specs among the paths, sorted; a deleted spec (no longer on disk) is left out. */
export function changedSpecs(files, exists = inRepo) {
  return [...new Set(files.map((f) => f.replace(/\\/g, '/')))].filter((p) => SPEC_PATH.test(p) && exists(p)).sort();
}

/** Projects of stage (c): desktop first, then each named one once (values of --projekt, comma lists too). */
export function abschlussProjects(named = []) {
  const projects = ['desktop'];
  for (const name of named.flatMap((v) => String(v).split(',')).map((s) => s.trim().toLowerCase())) {
    if (!PROJECTS.includes(name)) throw new Error(`Unbekanntes Projekt „${name}“ für --projekt (erlaubt: ${PROJECTS.join(', ')}).`);
    if (!projects.includes(name)) projects.push(name);
  }
  return projects;
}

/**
 * Plan of the closing run for the changed paths: { projects, specs, named, changes, selection, stages }. `named` are specs
 * given on the command line that run along in stage (a) (specs guarding earlier fixes of the same function, L-78, L-82; old
 * tests after H2-E4); `changes` what the diff changed in each changed spec (classifySpec; from git against `base` when the
 * disk is the repo's, else `options.changes` – a Map, a function of the changed specs, or null: then every case counts as
 * changed). Each stage has `key` ('specs', 'smoke', 'auswahl'), `title`, `how` and the Playwright `args`, or `skip` (reason)
 * when it does not apply; the args of 'specs' list its cases once (decideAbschluss splits them by N135 into two runs).
 * Stage 'auswahl' also has `grep` and `totalArgs` (the same projects without a grep: the cases its share counts against),
 * or `wholeSuite` when a file of the test environment („alle“) changed – then the share is 100 % without counting.
 *
 * @typedef {{ key: string, title: string, how: string, args?: string[], totalArgs?: string[], grep?: string, skip?: string,
 *   wholeSuite?: boolean }} AbschlussStage
 * @param {string[]} files
 * @param {{ projects?: string[], named?: string[], map?: ReturnType<typeof loadAreas>, exists?: (p: string) => boolean,
 *   base?: string, changes?: Map<string, any> | ((specs: string[]) => Map<string, any>) | null }} [options]
 * @returns {{ projects: string[], specs: string[], named: string[], changes: Map<string, any> | null,
 *   selection: ReturnType<typeof selectFor>, stages: AbschlussStage[] }}
 */
export function abschlussPlan(files, { projects = ['desktop'], named = [], map = loadAreas(), exists = inRepo, base = 'HEAD', changes } = {}) {
  const changed = changedSpecs(files, exists);
  const extra = changedSpecs(named, exists).filter((s) => !changed.includes(s));
  const specs = [...changed, ...extra];
  const selection = selectFor(files, map, { specTags: false });
  const where = projects.join(', ');
  const only = projectArgs(projects);
  const known = changes !== undefined ? (typeof changes === 'function' ? changes(changed) : changes) : exists === inRepo ? specChanges(changed, base) : null;
  // stage (a) names no project (Anf. 1 (a)): a changed spec runs wherever it has cases, a mobile-only case too (R13-H3B-B2)
  const specsStage = {
    key: 'specs',
    title: extra.length ? 'Geänderte, neue und genannte Specs' : 'Geänderte und neue Specs',
    how: `nach Fällen (N135): neue und geänderte ×${ABSCHLUSS_REPEAT} in allen Projekten, übrige ×${ABSCHLUSS_REPEAT} in ${TOUCH_PROJECTS.join(', ')} und ×1 in ${PC_PROJECT}, ohne Wiederholung bei Rot`,
  };
  const smokeStage = { key: 'smoke', title: 'Querschnitt @smoke', how: 'einmal, alle Projekte', args: ['--grep', SMOKE_TAG, '--retries=0'] };
  const auswahlStage = { key: 'auswahl', title: 'Bereiche der geänderten Quelldateien', how: `einmal, in ${where}` };
  const areaTags = selection.tags.filter((t) => t !== SMOKE_TAG);
  const grep = areaTags.join('|');
  return {
    projects,
    specs,
    named: extra,
    changes: known ?? null,
    selection,
    stages: [
      specs.length
        ? { ...specsStage, args: [...specs, '--retries=0'] }
        : { ...specsStage, skip: 'keine geänderte oder neue Spec' },
      smokeStage,
      selection.all
        ? { ...auswahlStage, wholeSuite: true }
        : areaTags.length
          ? { ...auswahlStage, grep, args: ['--grep', grep, '--retries=0', ...only], totalArgs: only }
          : { ...auswahlStage, skip: 'kein Bereich aus den geänderten Quelldateien' },
    ],
  };
}

/**
 * Playwright's --list output (reporter list) → { total, perFile, perProject, cases }: total NaN when the line is missing;
 * perFile with repo paths, perProject by project name (in listing order); `cases` one entry per listed line { project, file,
 * line, column, titlePath } (the reporter joins titles with „ › “, so a title holding it comes out split).
 */
export function parseList(stdout, testDir = 'tests/web') {
  const text = String(stdout ?? '');
  const total = Number(/Total: (\d+) tests?/.exec(text)?.[1] ?? NaN);
  const perFile = new Map();
  const perProject = new Map();
  const cases = [];
  for (const m of text.matchAll(/^\s*\[([^\]\n]+)\] › (.+?):(\d+):(\d+) › (.*)$/gm)) {
    const file = `${testDir}/${m[2].replace(/\\/g, '/')}`;
    perFile.set(file, (perFile.get(file) ?? 0) + 1);
    perProject.set(m[1], (perProject.get(m[1]) ?? 0) + 1);
    cases.push({ project: m[1], file, line: Number(m[3]), column: Number(m[4]), titlePath: m[5].replace(/\r$/, '').split(' › ') });
  }
  return { total, perFile, perProject, cases };
}

/**
 * The tests of a Playwright JSON report (reporter json; a run or a --list) → [{ key, project, file, line, column, title,
 * titlePath, id, red, notRun }], one entry per test of a spec and project, `file` as a repo path, `titlePath` the describe
 * titles and the title (empty titles left out, as Playwright does). `red` as in Playwright's last-run file: failed, or not
 * run although it should have (`notRun`: the run stopped). `id` is the spec's id – that of its first test, so only a listing
 * of one project without --repeat-each gives each case its own id. `key` = project, place and title: the same case in every
 * run.
 */
export function reportCases(report, testDir = 'tests/web') {
  const out = [];
  const walk = (suite, path) => {
    for (const spec of suite.specs ?? []) {
      const file = `${testDir}/${String(spec.file).replace(/\\/g, '/')}`;
      for (const t of spec.tests ?? []) {
        const results = t.results ?? [];
        const notRun = t.status === 'skipped' && !results.some((r) => r.status === 'interrupted') && (!results.length || t.expectedStatus !== 'skipped');
        out.push({
          key: `${t.projectName}|${file}:${spec.line}:${spec.column}|${spec.title}`,
          project: t.projectName,
          file,
          line: spec.line,
          column: spec.column,
          title: spec.title,
          titlePath: [...path, spec.title].filter(Boolean),
          id: spec.id,
          red: t.status === 'unexpected' || notRun,
          notRun,
        });
      }
    }
    for (const s of suite.suites ?? []) walk(s, [...path, s.title]);
  };
  // the top suites are the files: their titles are no part of the title path
  for (const s of report?.suites ?? []) walk(s, []);
  return out;
}

/** A JSON listing (--list --reporter=json) in the shape of parseList: { total, perFile, perProject, cases } with exact titles. */
export function listedFromReport(report, testDir = 'tests/web') {
  const cases = reportCases(report, testDir);
  const perFile = new Map();
  for (const c of cases) perFile.set(c.file, (perFile.get(c.file) ?? 0) + 1);
  return { total: cases.length, perFile, perProject: perProjectOf(cases), cases };
}

/**
 * The red cases of the closing run's reports (reportCases), each once, in report order → [{ project, file, line, title,
 * notRun }] and their lines „spec:Zeile [Projekt] Titel“ (Anf. 3).
 */
export function redCases(reports, testDir = 'tests/web') {
  const red = new Map();
  for (const report of reports) for (const c of reportCases(report, testDir)) if (c.red && !red.has(c.key)) red.set(c.key, c);
  return [...red.values()];
}
const RED_TITLE_MAX = 110;
export const redCaseLine = (c) => `  ${c.file}:${c.line} [${c.project}] ${c.title.length > RED_TITLE_MAX ? `${c.title.slice(0, RED_TITLE_MAX - 1)}…` : c.title}${c.notRun ? ' (nicht gelaufen, Lauf abgebrochen)' : ''}`;

/**
 * Ids of the red cases of a run with --repeat-each as a run without it knows them (R13-H3B-B3): a repetition has an id of
 * its own, which npm run test:web:rot (--last-failed) never finds. `listed(project, files)` returns the JSON listing of one
 * project (no repetition: one test per spec, its own id). → { ids, red, missing }: `red` distinct red cases, `missing` those
 * without an id in the listing.
 */
export function baseIdsOfRed(report, listed, testDir = 'tests/web') {
  const red = [...new Map(reportCases(report, testDir).filter((c) => c.red).map((c) => [c.key, c])).values()];
  const ids = new Set();
  let missing = 0;
  for (const project of new Set(red.map((c) => c.project))) {
    const mine = red.filter((c) => c.project === project);
    const byKey = new Map(reportCases(listed(project, [...new Set(mine.map((c) => c.file))]), testDir).map((c) => [c.key, c.id]));
    for (const c of mine) {
      const id = byKey.get(c.key);
      if (id) ids.add(id);
      else missing++;
    }
  }
  return { ids: [...ids], red: red.length, missing };
}

/** A share as „40,4 %“; two decimals when one would hide that it lies above `max` (50,04 % instead of 50,0 %). */
export function formatShare(share, max = ABSCHLUSS_MAX_SHARE) {
  const one = Math.round(share * 1000) / 10;
  const text = share > max && one <= max * 100 ? (Math.round(share * 10000) / 100).toFixed(2) : one.toFixed(1);
  return `${text.replace('.', ',')} %`;
}

/** Share of the selected cases in all cases of the same projects; stage (c) runs while it is at most `max`. */
export function shareDecision(selected, total, max = ABSCHLUSS_MAX_SHARE) {
  const share = total > 0 ? selected / total : 0;
  return { selected, total, share, runs: total > 0 && selected > 0 && share <= max };
}

const perProjectText = (cases) => [...perProjectOf(cases)].map(([p, n]) => `${p} ${n}`).join(', ');

/** Stage (a) by cases: the decided stage with its two runs (`teil1.runs`) and its lines (Anf. 1). */
function decideSpecs(stage, head, plan, listed, notes) {
  const perFile = listed?.perFile ?? new Map();
  for (const spec of plan.specs) {
    if (!perFile.get(spec)) notes.push(`Hinweis: ${spec} hat in keinem Projekt Fälle (@timing, @visual, @perf, @store laufen nur eigens).`);
  }
  if (!listed?.total) return { ...stage, runs: false, cases: 0, line: `${head}: keine Fälle in allen Projekten – entfällt` };
  // without a case list (a caller counting only totals) every case counts as new: ×3 everywhere, as before N135
  const cases = listed.cases ?? [];
  const teil1 = cases.length
    ? teilEins(plan, cases)
    : { cases: [], neu: [], touch: [], pc: [], perSpec: new Map(), extra: 0, today: listed.total * ABSCHLUSS_REPEAT, planned: listed.total * ABSCHLUSS_REPEAT, runs: [{ key: 'specs', label: `×${ABSCHLUSS_REPEAT}`, how: `×${ABSCHLUSS_REPEAT}, alle Projekte (ohne Fall-Liste)`, repeat: ABSCHLUSS_REPEAT, args: [...plan.specs, `--repeat-each=${ABSCHLUSS_REPEAT}`, '--retries=0'], invert: [], cases: listed.total * ABSCHLUSS_REPEAT }] };
  const n = teil1.cases.length || listed.total;
  // the runs come first as „n Fälle mit Wiederholung“, as before N135: scripts/messung/schritte.cjs (T2 line) counts them
  const lines = [
    `${head} ${stage.how}: ${plan.specs.join(', ')} – ${teil1.planned} Fälle mit Wiederholung statt ${teil1.today} (${formatShare(teil1.today ? teil1.planned / teil1.today : 0, 1)}), ${n} verschiedene`,
    `   (a) neue und geänderte ×${ABSCHLUSS_REPEAT}, alle Projekte: ${teil1.neu.length}${teil1.neu.length ? ` (${perProjectText(teil1.neu)})` : ''}`,
    `   (b) übrige ×${ABSCHLUSS_REPEAT} in ${TOUCH_PROJECTS.join(', ')}: ${teil1.touch.length}${teil1.touch.length ? ` (${perProjectText(teil1.touch)})` : ''}`,
    `   (c) übrige ×1 in ${PC_PROJECT}: ${teil1.pc.length}`,
  ];
  if (!cases.length) lines.splice(1, 3, `   ohne Fall-Liste: alle ${listed.total} Fälle wie neu ×${ABSCHLUSS_REPEAT}`);
  if (teil1.extra) lines.push(`   davon ${teil1.extra} in ${PC_PROJECT} ×${ABSCHLUSS_REPEAT} statt ×1 (Titel mit „›“ oder Vorsilbe eines anderen Falls: keine Zeile in der Testliste)`);
  return { ...stage, runs: teil1.runs.some((r) => r.cases > 0), cases: teil1.planned, teil1, line: lines.join('\n') };
}

/**
 * The plan with the listed counts (`counts[key]` = parseList of the stage's args – for 'specs' with its `cases`, from a JSON
 * listing with exact titles in scripts/test-web.mjs – and `counts.alle` = of 'auswahl'.totalArgs): { stages, notes }, each
 * stage with `runs`, `cases` (runs of cases) and its plan `line`; 'specs' also with `teil1` (teilEins: the cases by N135 and
 * its two runs); `notes` are hints (a changed spec without cases in any project, a knot file).
 */
export function decideAbschluss(plan, counts = {}) {
  const max = `${Math.round(ABSCHLUSS_MAX_SHARE * 100)} %`;
  const where = plan.projects.join(', ');
  const notes = [];
  const stages = plan.stages.map((stage, i) => {
    const head = `${i + 1}. ${stage.title}`;
    if (stage.skip) return { ...stage, runs: false, cases: 0, line: `${head}: ${stage.skip} – entfällt` };
    if (stage.key === 'specs') return decideSpecs(stage, head, plan, counts.specs, notes);
    if (stage.key === 'auswahl') {
      if (stage.wholeSuite) {
        return { ...stage, runs: false, cases: 0, share: 1, line: `${head}: Auswahl ${formatShare(1)} > ${max} – übernimmt die ganze Suite am Losende (eine Datei der Testumgebung unter „alle“ geändert)` };
      }
      const d = shareDecision(counts.auswahl?.total ?? 0, counts.alle?.total ?? 0);
      const of = `${d.selected} von ${d.total} Fällen in ${where}; ${stage.grep}`;
      return {
        ...stage,
        runs: d.runs,
        cases: d.selected,
        share: d.share,
        line: d.runs
          ? `${head} ${stage.how}: Auswahl ${formatShare(d.share)} ≤ ${max} (${of}) – läuft`
          : d.selected > 0
            ? `${head}: Auswahl ${formatShare(d.share)} > ${max} – übernimmt die ganze Suite am Losende (${of})`
            : `${head}: keine Fälle in ${where} (${stage.grep}) – entfällt`,
      };
    }
    const cases = counts[stage.key]?.total ?? 0;
    return { ...stage, runs: cases > 0, cases, line: cases > 0 ? `${head} ${stage.how}: ${cases} Fälle` : `${head}: keine Fälle in allen Projekten – entfällt` };
  });
  if (plan.selection.knots?.length) {
    notes.push(`Hinweis: ${plan.selection.knots.length === 1 ? 'eine Knotendatei' : `${plan.selection.knots.length} Knotendateien`} geändert – die ganze Suite läuft am Losende (oder mit npm run test:web -- --alle).`);
  }
  return { stages, notes };
}

/** Why a spec runs in stage (a), with its cases by N135 when the decision has them. */
function specReason(plan, spec, decided) {
  const info = decided?.stages?.find((s) => s.key === 'specs')?.teil1?.perSpec?.get(spec);
  if (plan.named?.includes(spec)) return info?.total ? `genannt: ${info.total} alte Fälle` : 'genannt';
  if (!info?.total) return 'geänderte Spec';
  if (info.status === 'neu') return `neue Spec: alle ${info.total} Fälle neu`;
  if (info.status === 'ganz') return `geänderte Spec, ${info.why}: alle ${info.total} Fälle geändert`;
  return `geänderte Spec: ${info.changed} von ${info.total} Fällen neu oder geändert`;
}

/** The plan as printed before the run (and by --nur-plan). */
export function describeAbschluss(plan, files, decided, base = 'HEAD') {
  return [
    `Abschlusslauf (E8-A, N135) gegen ${base}; Teil 1 nach Fällen in allen Projekten, Teil 2 in allen Projekten, Teil 3 in ${plan.projects.join(', ')}:`,
    ...fileLines(plan.selection, files),
    ...plan.specs.map((s) => `  ${s} → Teil 1 (${specReason(plan, s, decided)})`),
    ...decided.stages.map((s) => s.line),
    ...decided.notes,
  ].join('\n');
}

/**
 * The closing line: per stage green, red (code), not run (reason). `codes[key]` = exit code of a run: 'specs' (stage (a) ×3)
 * and 'pc' (stage (a) ×1 in desktop), 'smoke', 'auswahl'.
 */
export function describeAbschlussEnd(decided, codes = {}) {
  const state = (key) => (!(key in codes) ? 'nicht gelaufen' : codes[key] === 0 ? 'grün' : `rot (Code ${codes[key]})`);
  const parts = decided.stages.map((s, i) => {
    const n = `${i + 1} ${s.title}`;
    if (!s.runs) return `${n}: ${s.wholeSuite || s.share > ABSCHLUSS_MAX_SHARE ? 'ganze Suite am Losende' : 'entfällt'}`;
    if (s.teil1) return `${n}: ${s.teil1.runs.filter((r) => r.cases > 0).map((r) => `${r.label} ${state(r.key)}`).join(', ')}`;
    return `${n}: ${state(s.key)}`;
  });
  return `Abschluss: ${parts.join(' · ')}`;
}

function main(argv) {
  let files;
  const i = argv.indexOf('--dateien');
  if (i >= 0) files = argv[i + 1].split(',').map((s) => s.trim()).filter(Boolean);
  else files = changedFiles(argv.find((a) => !a.startsWith('-')) ?? 'HEAD');
  console.log(describeSelection(selectFor(files), files));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main(process.argv.slice(2));
