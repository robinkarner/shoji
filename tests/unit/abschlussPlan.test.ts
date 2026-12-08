// r13-h3b (Auftrag runde13-harness Paket H3b requirement 1; E8-A, Robin N104): plan and share of the closing run at the end
// of a package as pure functions in scripts/betroffen.mjs – changed specs ×3, @smoke once, the selection from the areas of
// the changed source files only while it covers at most half of the cases. Counts come in as Playwright --list text; no
// git, no browser, no server.
// r13-t2 (Auftrag runde13-harness2 Paket T2 requirements 1–3; Robin N135 (3), H2-E4): stage (a) by cases – new and changed
// cases ×3 in all projects, the other cases ×3 in mobile, ipad and tablet and ×1 in desktop; test bodies from the TypeScript
// parser, changed lines from a git diff -U0 text.

// TypeScript 6 no longer includes @types/node by itself (types: []); the module under test uses node:fs and node:path.
/// <reference types="node" />

import { createRequire } from 'node:module';

import { describe, expect, it } from 'vitest';

import {
  ABSCHLUSS_MAX_SHARE,
  abschlussPlan,
  abschlussProjects,
  baseIdsOfRed,
  caseChange,
  changedSpecs,
  classifySpec,
  decideAbschluss,
  describeAbschluss,
  describeAbschlussEnd,
  excludable,
  formatShare,
  globToRegExp,
  grepFor,
  listedFromReport,
  loadAreas,
  parseHunks,
  parseList,
  PC_PROJECT,
  redCaseLine,
  redCases,
  reportCases,
  selectFor,
  shareDecision,
  specBodies,
  specChanges,
  teilEins,
  TOUCH_PROJECTS,
  wholeSuiteSplit,
} from '../../scripts/betroffen.mjs';

/** The measurement of the Los (scripts/messung/schritte.cjs) reads the plan lines of the closing run. */
const MESSUNG = createRequire(import.meta.url)('../../scripts/messung/schritte.cjs');

/** A small map in the shape of loadAreas(): one test-environment file, one knot, two areas. */
const MAP = {
  all: ['playwright.config.ts'].map(globToRegExp),
  knots: ['src/ui/state/appStore.ts'].map(globToRegExp),
  areas: [
    { tag: '@board', title: 'Board', patterns: ['src/ui/board/**'].map(globToRegExp) },
    { tag: '@kalender', title: 'Kalender', patterns: ['src/ui/calendar/**', 'src/core/physics/**'].map(globToRegExp) },
  ],
};
const ON_DISK = new Set(['tests/web/new-topic.spec.ts', 'tests/web/board.spec.ts']);
const exists = (p: string) => ON_DISK.has(p);

/** Playwright's list output for the given cases ([project, file] pairs). */
function listing(cases: [string, string][]) {
  const lines = cases.map(([project, file], i) => `  [${project}] › ${file}:${10 + i}:7 › Gruppe › Fall ${i}`);
  return ['Listing tests:', ...lines, `Total: ${cases.length} ${cases.length === 1 ? 'test' : 'tests'} in 1 file`].join('\n');
}
const many = (n: number, project = 'desktop', file = 'a.spec.ts') => Array.from({ length: n }, () => [project, file] as [string, string]);

describe('the whole suite in parts per project (R14-ABN-1)', () => {
  const MIN = 60_000;
  /** The local overall limit of a run: cases × 6.5 s / runs × 2 + 5 min (scripts/test-web.mjs prepareRun, uncapped). */
  const uncapped = (cases: number, runs: number) => Math.ceil(((cases * 6.5 * 1000) / runs) * 2 + 5 * MIN);

  it('the acceptance of Los 1.0.1: 2261 cases with 3 runs do not fit 60 min – one part per project, each fits', () => {
    expect(uncapped(2261, 3) / MIN).toBeGreaterThan(60);
    expect(wholeSuiteSplit({ uncappedMs: uncapped(2261, 3), maxMs: 60 * MIN })).toEqual(['desktop', 'tablet', 'mobile', 'ipad']);
    // a quarter of the suite per part: within the limit
    expect(uncapped(Math.ceil(2261 / 4), 3) / MIN).toBeLessThan(60);
  });

  it('one run where it fits, in the CI, or when the command line chose projects, a limit or a shard', () => {
    expect(uncapped(1000, 6) / MIN).toBeLessThan(60);
    expect(wholeSuiteSplit({ uncappedMs: uncapped(1000, 6), maxMs: 60 * MIN })).toBeNull();
    expect(wholeSuiteSplit({ uncappedMs: 61 * MIN, maxMs: 60 * MIN, ci: true })).toBeNull();
    for (const arg of ['--project=ipad', '--global-timeout=3600000', '--shard=1/2']) expect(wholeSuiteSplit({ uncappedMs: 90 * MIN, maxMs: 60 * MIN, args: [arg] }), arg).toBeNull();
    expect(wholeSuiteSplit({ uncappedMs: 90 * MIN, maxMs: 60 * MIN, args: ['--retries=0'] })).toEqual(['desktop', 'tablet', 'mobile', 'ipad']);
  });
});

describe('closing run: changed specs and projects', () => {
  it('keeps changed and new specs on disk, sorted, with forward slashes; a deleted spec and other paths drop out', () => {
    expect(changedSpecs(['tests\\web\\new-topic.spec.ts', 'tests/web/gone.spec.ts', 'tests/web/board.spec.ts', 'tests/web/fixtures.ts', 'src/ui/board/Card.tsx'], exists)).toEqual([
      'tests/web/board.spec.ts',
      'tests/web/new-topic.spec.ts',
    ]);
  });

  it('puts desktop first and every named project once, comma lists included; an unknown name throws', () => {
    expect(abschlussProjects()).toEqual(['desktop']);
    expect(abschlussProjects(['mobile'])).toEqual(['desktop', 'mobile']);
    expect(abschlussProjects(['Mobile,ipad', 'desktop', 'ipad'])).toEqual(['desktop', 'mobile', 'ipad']);
    expect(() => abschlussProjects(['handy'])).toThrow(/Unbekanntes Projekt „handy“/);
  });
});

describe('closing run: plan', () => {
  it('runs changed specs ×3 without retry in all projects, @smoke once, the areas of the source files once in desktop and the touched project', () => {
    const plan = abschlussPlan(['src/ui/calendar/DayColumn.tsx', 'tests/web/board.spec.ts', 'docs/STAND.md'], { projects: ['desktop', 'mobile'], map: MAP, exists });
    expect(plan.stages.map((s) => s.key)).toEqual(['specs', 'smoke', 'auswahl']);
    // Anf. 1 (a) names no project: a changed spec's mobile-only case runs too (R13-H3B-B2); the args list its cases once,
    // decideAbschluss splits them by N135 into the runs ×3 and ×1 (r13-t2)
    expect(plan.stages[0].args).toEqual(['tests/web/board.spec.ts', '--retries=0']);
    // without git (a stand-in disk) the diff is unknown: every case counts as changed
    expect(plan.changes).toBeNull();
    expect(plan.stages[1].args).toEqual(['--grep', '@smoke', '--retries=0']);
    expect(plan.stages[2].args).toEqual(['--grep', '@kalender', '--retries=0', '--project=desktop', '--project=mobile']);
    expect(plan.stages[2].totalArgs).toEqual(['--project=desktop', '--project=mobile']);
  });

  it('leaves out the area tags a changed spec carries (stage c) while the plain selection still takes them', () => {
    const map = loadAreas();
    expect(selectFor(['tests/web/board.spec.ts'], map).tags).toContain('@board');
    expect(selectFor(['tests/web/board.spec.ts'], map, { specTags: false }).tags).toEqual([]);
    const plan = abschlussPlan(['tests/web/board.spec.ts'], { map });
    expect(plan.stages[2].skip).toBe('kein Bereich aus den geänderten Quelldateien');
    expect(plan.stages[0].args?.[0]).toBe('tests/web/board.spec.ts');
  });

  it('runs named specs (earlier fixes of the same function, L-78, L-82) along in stage (a), each once', () => {
    const plan = abschlussPlan(['tests/web/board.spec.ts'], { named: ['tests\\web\\new-topic.spec.ts', 'tests/web/board.spec.ts'], map: MAP, exists });
    expect(plan.specs).toEqual(['tests/web/board.spec.ts', 'tests/web/new-topic.spec.ts']);
    expect(plan.named).toEqual(['tests/web/new-topic.spec.ts']);
    expect(plan.stages[0].title).toBe('Geänderte, neue und genannte Specs');
    expect(plan.stages[0].args).toEqual(['tests/web/board.spec.ts', 'tests/web/new-topic.spec.ts', '--retries=0']);
    const decided = decideAbschluss(plan, { specs: parseList(listing([...many(3, 'desktop', 'board.spec.ts'), ...many(3, 'desktop', 'new-topic.spec.ts')])), smoke: parseList(listing(many(25))) });
    // named specs are old tests (H2-E4): their desktop cases run once
    expect(describeAbschluss(plan, ['tests/web/board.spec.ts'], decided)).toContain('  tests/web/new-topic.spec.ts → Teil 1 (genannt: 3 alte Fälle)');
    expect(decided.stages[0].teil1.pc.map((c: { file: string }) => c.file)).toEqual(Array(3).fill('tests/web/new-topic.spec.ts'));
  });

  it('skips stage (a) without a changed spec and stage (c) for knot files only; @smoke always runs', () => {
    const plan = abschlussPlan(['src/ui/state/appStore.ts', 'scripts/betroffen.mjs'], { map: MAP, exists });
    expect(plan.stages[0].skip).toBe('keine geänderte oder neue Spec');
    expect(plan.stages[1].args).toEqual(['--grep', '@smoke', '--retries=0']);
    expect(plan.stages[2].skip).toBe('kein Bereich aus den geänderten Quelldateien');
    const decided = decideAbschluss(plan, { smoke: parseList(listing(many(25))) });
    expect(decided.notes.join('\n')).toMatch(/eine Knotendatei geändert – die ganze Suite läuft am Losende/);
  });

  it('a changed file of the test environment hands stage (c) to the whole suite without counting', () => {
    const plan = abschlussPlan(['playwright.config.ts', 'src/ui/board/Card.tsx'], { map: MAP, exists });
    expect(plan.stages[2].wholeSuite).toBe(true);
    const decided = decideAbschluss(plan, { smoke: parseList(listing(many(25))) });
    expect(decided.stages[2].runs).toBe(false);
    expect(decided.stages[2].line).toContain('Auswahl 100,0 % > 50 % – übernimmt die ganze Suite am Losende');
  });

  it('matches the plain selection of the real map for a source file (same areas, @smoke for knots aside)', () => {
    const map = loadAreas();
    const files = ['src/ui/board/Card.tsx', 'src/ui/state/appStore.ts'];
    const plan = abschlussPlan(files, { map, exists: () => false });
    // r13-gk1 (N187): every file of src/ui also selects the design guard (area @waechter in tests/web/bereiche.json)
    expect(grepFor(selectFor(files, map))).toBe(`@board|@smoke|@waechter`);
    expect(plan.stages[2].grep).toBe('@board|@waechter');
  });
});

describe('closing run: counts and share', () => {
  it('reads the total and the cases per file and per project from the list output', () => {
    const text = `${listing([...many(2, 'desktop', 'board.spec.ts'), ['mobile', 'sub\\handy.spec.ts']])}\n`;
    const { total, perFile, perProject } = parseList(text);
    expect(total).toBe(3);
    expect(perFile.get('tests/web/board.spec.ts')).toBe(2);
    expect(perFile.get('tests/web/sub/handy.spec.ts')).toBe(1);
    expect([...perProject]).toEqual([
      ['desktop', 2],
      ['mobile', 1],
    ]);
    expect(parseList('Error: No tests found\nListing tests:\nTotal: 0 tests in 0 files').total).toBe(0);
    expect(parseList('Error: kaputt').total).toBeNaN();
  });

  it('formats the share with one decimal, two when one would hide that it lies above the cap', () => {
    expect(formatShare(0.404)).toBe('40,4 %');
    expect(formatShare(1)).toBe('100,0 %');
    expect(formatShare(0.5)).toBe('50,0 %');
    expect(formatShare(510 / 1019)).toBe('50,05 %');
  });

  it('runs the selection up to half of the cases, exactly half included; never without cases', () => {
    expect(ABSCHLUSS_MAX_SHARE).toBe(0.5);
    expect(shareDecision(500, 1000).runs).toBe(true);
    expect(shareDecision(501, 1000).runs).toBe(false);
    expect(shareDecision(0, 1000).runs).toBe(false);
    expect(shareDecision(5, 0)).toMatchObject({ share: 0, runs: false });
  });

  it('prints the share in the plan line: runs at most 50 %, otherwise the whole suite at the end of the Los takes it over', () => {
    const plan = abschlussPlan(['src/ui/board/Card.tsx'], { map: MAP, exists });
    const alle = parseList(listing(many(1000)));
    const small = decideAbschluss(plan, { smoke: parseList(listing(many(25))), auswahl: parseList(listing(many(404))), alle });
    expect(small.stages[2]).toMatchObject({ runs: true, cases: 404 });
    expect(small.stages[2].line).toBe('3. Bereiche der geänderten Quelldateien einmal, in desktop: Auswahl 40,4 % ≤ 50 % (404 von 1000 Fällen in desktop; @board) – läuft');
    const big = decideAbschluss(plan, { smoke: parseList(listing(many(25))), auswahl: parseList(listing(many(740))), alle });
    expect(big.stages[2].runs).toBe(false);
    expect(big.stages[2].line).toBe('3. Bereiche der geänderten Quelldateien: Auswahl 74,0 % > 50 % – übernimmt die ganze Suite am Losende (740 von 1000 Fällen in desktop; @board)');
  });

  it('names a changed spec without cases in any project and does not run an empty stage', () => {
    const plan = abschlussPlan(['tests/web/new-topic.spec.ts', 'tests/web/board.spec.ts'], { map: MAP, exists });
    const decided = decideAbschluss(plan, { specs: parseList(listing([...many(6, 'desktop', 'board.spec.ts'), ...many(3, 'mobile', 'board.spec.ts')])), smoke: parseList(listing(many(25))) });
    // no diff known (stand-in disk): all nine cases count as changed, ×3 everywhere
    expect(decided.stages[0]).toMatchObject({ runs: true, cases: 27 });
    expect(decided.stages[0].line.split('\n')).toEqual([
      '1. Geänderte und neue Specs nach Fällen (N135): neue und geänderte ×3 in allen Projekten, übrige ×3 in mobile, ipad, tablet und ×1 in desktop, ohne Wiederholung bei Rot: tests/web/board.spec.ts, tests/web/new-topic.spec.ts – 27 Fälle mit Wiederholung statt 27 (100,0 %), 9 verschiedene',
      '   (a) neue und geänderte ×3, alle Projekte: 9 (desktop 6, mobile 3)',
      '   (b) übrige ×3 in mobile, ipad, tablet: 0',
      '   (c) übrige ×1 in desktop: 0',
    ]);
    expect(decided.notes).toContain('Hinweis: tests/web/new-topic.spec.ts hat in keinem Projekt Fälle (@timing, @visual, @perf, @store laufen nur eigens).');
    const none = decideAbschluss(plan, { specs: parseList('Total: 0 tests in 0 files'), smoke: parseList(listing(many(25))) });
    expect(none.stages[0]).toMatchObject({ runs: false, line: '1. Geänderte und neue Specs: keine Fälle in allen Projekten – entfällt' });
  });

  it('maps cases red only in a repetition to the ids a run without --repeat-each knows (R13-H3B-B3)', () => {
    type T = { projectName: string; status: string; expectedStatus?: string; results?: { status: string }[] };
    const spec = (title: string, line: number, id: string, tests: T[]) => ({ title, file: 'board.spec.ts', line, column: 7, id, tests });
    const ran = (status: string): T => ({ projectName: 'desktop', status, expectedStatus: 'passed', results: [{ status: status === 'unexpected' ? 'failed' : 'passed' }] });
    // the run report: three repetitions per case in desktop (merged into one spec, id of the first), one case in mobile
    const report = {
      suites: [
        {
          title: 'board.spec.ts',
          specs: [
            spec('A', 10, 'rep0-a', [ran('expected'), ran('unexpected'), ran('expected')]),
            spec('B', 20, 'rep0-b', [ran('expected'), ran('expected'), ran('expected')]),
            spec('C', 30, 'rep0-c', [{ projectName: 'mobile', status: 'skipped', expectedStatus: 'passed', results: [] }]),
          ],
          suites: [{ title: 'Gruppe', specs: [spec('A', 40, 'rep0-a2', [ran('unexpected'), ran('unexpected'), ran('expected')])] }],
        },
      ],
    };
    const red = reportCases(report).filter((c: { red: boolean }) => c.red);
    expect(red.map((c: { key: string }) => c.key)).toEqual([
      'desktop|tests/web/board.spec.ts:10:7|A',
      'mobile|tests/web/board.spec.ts:30:7|C',
      'desktop|tests/web/board.spec.ts:40:7|A',
      'desktop|tests/web/board.spec.ts:40:7|A',
    ]);
    const calls: [string, string[]][] = [];
    const listed = (project: string, files: string[]) => {
      calls.push([project, files]);
      const own = (title: string, line: number, id: string) => spec(title, line, id, [{ projectName: project, status: 'skipped' }]);
      return { suites: [{ title: 'board.spec.ts', specs: project === 'desktop' ? [own('A', 10, 'base-a'), own('B', 20, 'base-b')] : [own('C', 30, 'base-c')], suites: [{ title: 'Gruppe', specs: project === 'desktop' ? [own('A', 40, 'base-a2')] : [] }] }] };
    };
    expect(baseIdsOfRed(report, listed)).toEqual({ ids: ['base-a', 'base-a2', 'base-c'], red: 3, missing: 0 });
    expect(calls).toEqual([
      ['desktop', ['tests/web/board.spec.ts']],
      ['mobile', ['tests/web/board.spec.ts']],
    ]);
    expect(baseIdsOfRed(report, () => ({}))).toEqual({ ids: [], red: 3, missing: 3 });
  });

  it('describes the plan and the end of the run', () => {
    const files = ['src/ui/board/Card.tsx', 'tests/web/board.spec.ts'];
    const plan = abschlussPlan(files, { map: MAP, exists });
    const decided = decideAbschluss(plan, {
      specs: parseList(listing(many(6, 'desktop', 'board.spec.ts'))),
      smoke: parseList(listing(many(25))),
      auswahl: parseList(listing(many(700))),
      alle: parseList(listing(many(1000))),
    });
    const text = describeAbschluss(plan, files, decided);
    expect(text.split('\n')).toEqual([
      'Abschlusslauf (E8-A, N135) gegen HEAD; Teil 1 nach Fällen in allen Projekten, Teil 2 in allen Projekten, Teil 3 in desktop:',
      '  src/ui/board/Card.tsx → @board',
      '  tests/web/board.spec.ts → Teil 1 (geänderte Spec: 6 von 6 Fällen neu oder geändert)',
      '1. Geänderte und neue Specs nach Fällen (N135): neue und geänderte ×3 in allen Projekten, übrige ×3 in mobile, ipad, tablet und ×1 in desktop, ohne Wiederholung bei Rot: tests/web/board.spec.ts – 18 Fälle mit Wiederholung statt 18 (100,0 %), 6 verschiedene',
      '   (a) neue und geänderte ×3, alle Projekte: 6 (desktop 6)',
      '   (b) übrige ×3 in mobile, ipad, tablet: 0',
      '   (c) übrige ×1 in desktop: 0',
      '2. Querschnitt @smoke einmal, alle Projekte: 25 Fälle',
      '3. Bereiche der geänderten Quelldateien: Auswahl 70,0 % > 50 % – übernimmt die ganze Suite am Losende (700 von 1000 Fällen in desktop; @board)',
    ]);
    expect(describeAbschlussEnd(decided, { specs: 0, smoke: 1 })).toBe(
      'Abschluss: 1 Geänderte und neue Specs: ×3 grün · 2 Querschnitt @smoke: rot (Code 1) · 3 Bereiche der geänderten Quelldateien: ganze Suite am Losende',
    );
  });
});

// ------------------------------------------------------------------------------------------------ stage (a) by cases (r13-t2)
/** A spec before the change: a helper, a describe with two cases. */
const BASE = [
  "import { expect, test } from './fixtures';", // 1
  '', // 2
  'const open = async () => {};', // 3
  '', // 4
  "test.describe('Gruppe', () => {", // 5
  "  test('alt bleibt', async () => {", // 6
  '    await open();', // 7
  '  });', // 8
  '', // 9
  "  test('wird geändert', async () => {", // 10
  '    expect(1).toBe(1);', // 11
  '  });', // 12
  '});', // 13
  '',
].join('\n');
/** After: one body changed, a new case with its blank line and a comment between the cases. */
const NOW = [
  "import { expect, test } from './fixtures';", // 1
  '', // 2
  'const open = async () => {};', // 3
  '', // 4
  "test.describe('Gruppe', () => {", // 5
  "  test('alt bleibt', async () => {", // 6
  '    await open();', // 7
  '  });', // 8
  '', // 9
  "  test('wird geändert', async () => {", // 10
  '    expect(2).toBe(2);', // 11
  '  });', // 12
  '', // 13
  '  // a comment between the cases', // 14
  "  test('neu dazu', async () => {", // 15
  '    await open();', // 16
  '  });', // 17
  '});', // 18
  '',
].join('\n');
const DIFF = ['@@ -11 +11 @@', '-    expect(1).toBe(1);', '+    expect(2).toBe(2);', '@@ -12,0 +13,5 @@', '+', '+  // a comment between the cases', "+  test('neu dazu', async () => {", '+    await open();', '+  });'].join('\n');
const SPEC = 'tests/web/thema.spec.ts';
const NAMED = 'tests/web/frueher.spec.ts';
type Case = { project: string; file: string; line: number; column?: number; titlePath: string[] };
const at = (project: string, line: number, title: string, file = SPEC): Case => ({ project, file, line, column: 7, titlePath: ['Gruppe', title] });
const ALL = ['desktop', 'tablet', 'mobile', 'ipad'];
const casesOfNow = (projects = ALL) =>
  projects.flatMap((p) => [at(p, 6, 'alt bleibt'), at(p, 10, 'wird geändert'), at(p, 15, 'neu dazu')]);

describe('closing run, stage (a) by cases (N135, H2-E4)', () => {
  it('finds the test bodies with the TypeScript parser: test forms with a function, not modifiers or hooks', () => {
    const text = [
      "test.beforeEach(async () => {});",
      "test.skip(({ isMobile }) => isMobile, 'nur Desktop');",
      "test.describe.serial('S', () => {",
      "  test.fixme('later', async () => {});",
      "  test(`viewport ${1}`, { tag: '@x' }, async () => {",
      "    test.skip(true, 'inside a body');",
      '  });',
      '});',
      "test.describe(() => { test.only('anonym', async () => {}); });",
    ].join('\n');
    const { bodies, code } = specBodies(text);
    expect(bodies.map((b: { start: number; end: number; key: string }) => [b.start, b.end, b.key])).toEqual([
      [4, 4, "'S' › 'later'"],
      [5, 7, "'S' › `viewport ${1}`"],
      [9, 9, "'anonym'"],
    ]);
    expect(bodies[1].titles[1]).toBeInstanceOf(RegExp);
    expect(bodies[1].titles[1].test('viewport 820')).toBe(true);
    expect(specBodies('// nur ein Kommentar\n\nconst a = `x\ny`;\n').code).toEqual(new Set([3, 4]));
    expect(code.has(1)).toBe(true);
  });

  it('reads the hunks of git diff -U0, a count left out being 1', () => {
    expect(parseHunks(DIFF)).toEqual([
      { oldStart: 11, oldCount: 1, newStart: 11, newCount: 1 },
      { oldStart: 12, oldCount: 0, newStart: 13, newCount: 5 },
    ]);
  });

  it('a changed test body: only that case is changed; blank and comment lines between the cases change nothing', () => {
    const c = classifySpec({ current: NOW, base: BASE, diff: DIFF });
    expect(c.status).toBe('faelle');
    expect(c.bodies.map((b: { key: string; changed: boolean; why: string | null }) => [b.key, b.changed, b.why])).toEqual([
      ["'Gruppe' › 'alt bleibt'", false, null],
      ["'Gruppe' › 'wird geändert'", true, 'Testkörper geändert'],
      ["'Gruppe' › 'neu dazu'", true, 'Testkörper geändert'],
    ]);
  });

  it('a new title counts as new even without a changed line in its body', () => {
    const renamed = BASE.replace("'alt bleibt'", "'umbenannt'");
    const c = classifySpec({ current: renamed, base: BASE, diff: '' });
    expect(c.bodies.map((b: { why: string | null }) => b.why)).toEqual(['neuer Titel', null]);
  });

  it('a change outside every test body (helper, hook, describe options; also in the old version) changes all cases', () => {
    const helper = classifySpec({ current: NOW.replace('async () => {};', 'async () => { await 1; };'), base: NOW, diff: '@@ -3 +3 @@' });
    expect(helper).toMatchObject({ status: 'ganz', why: 'außerhalb eines Testkörpers geändert (Zeile 3)' });
    expect(helper.bodies.every((b: { changed: boolean }) => b.changed)).toBe(true);
    // a removed hook: only the old version has the line
    const hook = classifySpec({ current: BASE, base: `${BASE}test.beforeEach(async () => {});\n`, diff: '@@ -14 +13,0 @@' });
    expect(hook).toMatchObject({ status: 'ganz', why: 'außerhalb eines Testkörpers geändert (Zeile 14 der alten Fassung)' });
    // a removed case (lines of an old body only) leaves the others old
    expect(classifySpec({ current: BASE, base: NOW, diff: '@@ -13,5 +12,0 @@' }).status).toBe('unveraendert');
  });

  it('a new spec: every case new', () => {
    const c = classifySpec({ current: NOW, base: null, diff: '' });
    expect(c).toMatchObject({ status: 'neu', why: 'neue Spec' });
    expect(c.bodies).toHaveLength(3);
  });

  it('reads the spec from disk and its base and diff from git; a spec git does not know is new', () => {
    const calls: string[][] = [];
    const run = (args: string[]) => {
      calls.push(args);
      if (args[0] === 'show' && args[1].endsWith(NAMED)) throw new Error('not in base');
      return args[0] === 'show' ? BASE : DIFF;
    };
    const read = (p: string) => (p === SPEC ? NOW : BASE);
    const changes = specChanges([SPEC, NAMED], 'HEAD~1', { read, run });
    expect(changes.get(SPEC).status).toBe('faelle');
    expect(changes.get(NAMED).status).toBe('neu');
    expect(calls).toEqual([
      ['show', `HEAD~1:${SPEC}`],
      ['diff', '--no-color', '--no-ext-diff', '-U0', 'HEAD~1', '--', SPEC],
      ['show', `HEAD~1:${NAMED}`],
    ]);
  });

  it('runs new and changed cases ×3 everywhere, old ones ×3 on touch devices (tablet too) and ×1 in desktop; named specs are old', () => {
    expect(PC_PROJECT).toBe('desktop');
    expect(TOUCH_PROJECTS).toEqual(['mobile', 'ipad', 'tablet']);
    const plan = { specs: [SPEC, NAMED], named: [NAMED], changes: new Map([[SPEC, classifySpec({ current: NOW, base: BASE, diff: DIFF })]]) };
    const named = ALL.map((p) => at(p, 4, 'früher behoben', NAMED));
    const t = teilEins(plan, [...casesOfNow(), ...named, at('desktop', 6, 'alt bleibt')]); // a repeated line counts once
    const short = (cs: Case[]) => cs.map((c) => `${c.project} ${c.file === NAMED ? 'genannt' : c.titlePath[1]}`);
    expect(short(t.neu)).toEqual(ALL.flatMap((p) => [`${p} wird geändert`, `${p} neu dazu`]));
    expect(short(t.touch)).toEqual(['tablet alt bleibt', 'mobile alt bleibt', 'ipad alt bleibt', 'tablet genannt', 'mobile genannt', 'ipad genannt']);
    expect(short(t.pc)).toEqual(['desktop alt bleibt', 'desktop genannt']);
    expect(caseChange(plan, at('tablet', 6, 'alt bleibt'))).toEqual({ changed: false, why: null });
    expect(caseChange(plan, named[0])).toEqual({ changed: false, why: 'genannt' });
    // run 'specs' ×3 leaves the old desktop cases out, run 'pc' ×1 in desktop leaves out those already ×3
    expect(t.runs).toEqual([
      {
        key: 'specs',
        label: '×3',
        how: '(a) und (b) ×3, alle Projekte',
        repeat: 3,
        args: [SPEC, NAMED, '--repeat-each=3', '--retries=0'],
        invert: ['[desktop] › thema.spec.ts › Gruppe › alt bleibt', '[desktop] › frueher.spec.ts › Gruppe › früher behoben'],
        cases: 42,
      },
      {
        key: 'pc',
        label: '×1 desktop',
        how: '(c) ×1 in desktop',
        repeat: 1,
        args: [SPEC, NAMED, '--project=desktop', '--retries=0'],
        invert: ['[desktop] › thema.spec.ts › Gruppe › wird geändert', '[desktop] › thema.spec.ts › Gruppe › neu dazu'],
        cases: 2,
      },
    ]);
    expect([t.today, t.planned, t.extra]).toEqual([48, 44, 0]);
    // a desktop-only change set: the old desktop cases alone run once, nothing ×3
    const onlyOld = teilEins({ specs: [NAMED], named: [NAMED], changes: new Map() }, [at('desktop', 4, 'früher behoben', NAMED)]);
    expect(onlyOld.runs.map((r: { key: string; cases: number }) => [r.key, r.cases])).toEqual([['pc', 1]]);
  });

  it('keeps a case a test list cannot leave out in the run ×3: „›“ in the title or a prefix of another case', () => {
    const old = (title: string[]) => ({ project: 'desktop', file: NAMED, line: 3, column: 7, titlePath: title });
    const keep = { project: 'desktop', file: NAMED, line: 9, column: 7, titlePath: ['Kalender', 'neu'] };
    const targets = [old(['Rechtsklick › „Als Termin“']), old(['Kalender']), old(['Gruppe', 'alt'])];
    expect(excludable(targets, [...targets, keep]).map((c: { titlePath: string[] }) => c.titlePath.join('|'))).toEqual(['Gruppe|alt']);
    const plan = { specs: [NAMED], named: [NAMED], changes: new Map() };
    const t = teilEins(plan, [old(['Rechtsklick › „Als Termin“']), old(['Gruppe', 'alt'])]);
    expect(t.extra).toBe(1);
    expect(t.runs.map((r: { key: string; cases: number }) => [r.key, r.cases])).toEqual([
      ['specs', 3],
      ['pc', 2],
    ]);
    const decided = decideAbschluss({ ...plan, projects: ['desktop'], selection: { knots: [] }, stages: [{ key: 'specs', title: 'Specs', how: 'nach Fällen', args: [] }] }, { specs: { total: 2, perFile: new Map([[NAMED, 2]]), perProject: new Map(), cases: t.cases } });
    expect(decided.stages[0].line).toContain('davon 1 in desktop ×3 statt ×1');
  });

  it('decides stage (a) from a JSON listing with exact titles and names the cases per spec', () => {
    const plan = abschlussPlan([SPEC], { map: MAP, exists: () => true, changes: new Map([[SPEC, classifySpec({ current: NOW, base: BASE, diff: DIFF })]]) });
    const test = (projectName: string) => ({ projectName, status: 'expected' });
    const spec = (title: string, line: number) => ({ title, file: 'thema.spec.ts', line, column: 7, id: `id-${line}`, tests: ['desktop', 'ipad'].map(test) });
    const listing = { suites: [{ title: 'thema.spec.ts', specs: [], suites: [{ title: 'Gruppe', specs: [spec('alt bleibt', 6), spec('wird geändert', 10), spec('neu dazu', 15)] }] }] };
    const listed = listedFromReport(listing);
    expect(listed.cases[0]).toMatchObject({ project: 'desktop', file: SPEC, line: 6, titlePath: ['Gruppe', 'alt bleibt'] });
    const decided = decideAbschluss(plan, { specs: listed, smoke: parseList(listing0(25)) });
    expect(decided.stages[0].cases).toBe(16); // (a) 4 cases ×3 + (b) ipad 1 ×3 + (c) desktop 1 ×1
    const text = describeAbschluss(plan, [SPEC], decided);
    expect(text).toContain(`  ${SPEC} → Teil 1 (geänderte Spec: 4 von 6 Fällen neu oder geändert)`);
    expect(text).toContain('16 Fälle mit Wiederholung statt 18 (88,9 %), 6 verschiedene');
    // the measurement of the lever (npm run messung, line „T2 Abschlusslauf“) reads the runs of part 1 from this plan line
    expect(MESSUNG.abschlussFaelle(text).plan['1']).toMatchObject({ n: 16 });
    expect(MESSUNG.abschlussFaelle(text).plan['2']).toMatchObject({ n: 25 });
    expect(text).toContain('   (a) neue und geänderte ×3, alle Projekte: 4 (desktop 2, ipad 2)');
    expect(text).toContain('   (b) übrige ×3 in mobile, ipad, tablet: 1 (ipad 1)');
    expect(text).toContain('   (c) übrige ×1 in desktop: 1');
    expect(describeAbschlussEnd(decided, { specs: 1, pc: 0, smoke: 0 })).toBe(
      'Abschluss: 1 Geänderte und neue Specs: ×3 rot (Code 1), ×1 desktop grün · 2 Querschnitt @smoke: grün · 3 Bereiche der geänderten Quelldateien: entfällt',
    );
  });

  it('lists the red cases of all reports once as „spec:Zeile [Projekt] Titel“ (Anf. 3)', () => {
    const red = (projectName: string) => ({ projectName, status: 'unexpected', expectedStatus: 'passed', results: [{ status: 'failed' }] });
    const report = (projects: string[]) => ({ suites: [{ title: 'kalender-kopf.spec.ts', specs: [{ title: 'Tasten', file: 'kalender-kopf.spec.ts', line: 249, column: 3, id: 'x', tests: projects.map(red) }] }] });
    const cases = redCases([report(['desktop', 'desktop', 'desktop']), report(['ipad']), {}]);
    expect(cases.map(redCaseLine)).toEqual(['  tests/web/kalender-kopf.spec.ts:249 [desktop] Tasten', '  tests/web/kalender-kopf.spec.ts:249 [ipad] Tasten']);
  });
});

/** Playwright's list output with n desktop cases (for the smoke counts). */
function listing0(n: number) {
  return listing(many(n));
}
