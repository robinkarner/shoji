// Native lines report (Paket r14-gf11, Auftrag runde14-1.0.1 Paket GF11 requirement 4; Systemanalyse M9a, template
// .werkstatt/r16/systemanalyse/methodik/cov.cjs): which changed lines under src/ui does Jest execute as the iOS app (jest-expo)?
// The evidence for „Nativ zuerst“ (Auftrag „Für alle Pakete“ 2): a package that changes native code names the native test that
// runs its lines; „web green“ does not count. Not blocking: the exit code is 0 whatever it finds, also when Jest fails.
//
//   node scripts/nativ-zeilen.mjs                       changes of the working tree against HEAD (with new files)
//   node scripts/nativ-zeilen.mjs --basis <rev>         changes against <rev> (e.g. HEAD~1 after the commit, main)
//   node scripts/nativ-zeilen.mjs --coverage <json>     use a coverage-final.json instead of running Jest (no run)
//
// It runs the whole Jest suite once with coverage collected from the changed native files only (about as long as
// npm run test:components; heavy – not beside a Playwright run). A line counts as executable when a statement starts on it
// (istanbul's line rule); report and raw coverage go to .werkstatt/nativ-zeilen/.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { listFiles, nativeSources } from './nativ-quellen.mjs';

export const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = join(REPO, '.werkstatt', 'nativ-zeilen');

/** Changed lines per file from a `git diff --unified=0` text: Map(file → Set(line numbers of the new version)). */
export function changedLines(diffText) {
  const out = new Map();
  let file = null;
  for (const line of diffText.split(/\r?\n/)) {
    const head = /^\+\+\+ (?:b\/)?(.*)$/.exec(line);
    if (head) {
      file = head[1] === '/dev/null' ? null : head[1];
      if (file && !out.has(file)) out.set(file, new Set());
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk && file) {
      const start = Number(hunk[1]);
      const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
      for (let i = 0; i < count; i++) out.get(file).add(start + i);
    }
  }
  for (const [f, set] of out) if (set.size === 0) out.delete(f);
  return out;
}

/** Ranges „a–b“ of sorted line numbers. */
export function ranges(lines) {
  const out = [];
  for (const n of [...lines].sort((a, b) => a - b)) {
    const last = out[out.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else out.push([n, n]);
  }
  return out.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`));
}

/**
 * Per file: the changed lines with a statement (`executable`), those Jest ran (`executed`) and the rest (`missed`).
 * `coverage`: Map(file → istanbul file coverage { statementMap, s }) or nothing when Jest never loaded the file.
 */
export function linesReport(changed, coverage) {
  const files = [];
  for (const [file, lines] of changed) {
    const cov = coverage.get(file);
    if (!cov) {
      files.push({ file, loaded: false, executable: null, executed: 0, missed: [] });
      continue;
    }
    const hitsByLine = new Map();
    for (const [id, loc] of Object.entries(cov.statementMap)) {
      const line = loc.start.line;
      hitsByLine.set(line, Math.max(hitsByLine.get(line) ?? 0, cov.s[id] ?? 0));
    }
    const executable = [...lines].filter((l) => hitsByLine.has(l));
    const missed = executable.filter((l) => hitsByLine.get(l) === 0);
    files.push({ file, loaded: true, executable: executable.length, executed: executable.length - missed.length, missed });
  }
  return files;
}

/**
 * Text of the report (German, like the other guards).
 * @param {{ file: string, loaded: boolean, executable: number | null, executed: number, missed: number[] }[]} files
 * @param {{ basis?: string, webOnly?: string[], jestFailed?: boolean }} [opts]
 */
export function reportText(files, { basis, webOnly = [], jestFailed = false } = {}) {
  const lines = [`Nativ ausgeführte Zeilen unter src/ui (Jest als iOS-App, Basis ${basis}):`];
  let total = 0;
  let done = 0;
  for (const f of files) {
    if (!f.loaded) {
      lines.push(`  ${f.file}: von Jest nie geladen – kein nativer Test führt die Änderung aus`);
      continue;
    }
    total += f.executable;
    done += f.executed;
    if (f.executable === 0) lines.push(`  ${f.file}: keine geänderte Zeile mit Anweisung`);
    else lines.push(`  ${f.file}: ${f.executed} von ${f.executable} geänderten Zeilen mit Anweisung ausgeführt${f.missed.length ? `; nicht ausgeführt: ${ranges(f.missed).join(', ')}` : ''}`);
  }
  for (const w of webOnly) lines.push(`  ${w}: nur Web (zählt nicht als nativ)`);
  if (!files.length && !webOnly.length) lines.push('  keine geänderten Dateien unter src/ui');
  if (files.length) lines.push(`Summe: ${done} von ${total} geänderten Zeilen mit Anweisung nativ ausgeführt${total ? ` (${Math.round((100 * done) / total)} %)` : ''}; nicht blockierend.`);
  if (jestFailed) lines.push('Hinweis: Jest war rot oder brach ab – der Bericht ist unvollständig.');
  return lines.join('\n');
}

function git(args) {
  return execFileSync('git', args, { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

/** Changed native files under src/ui against `basis` (with untracked new files) and the .web files among the changes. */
function collectChanges(basis) {
  const changed = changedLines(git(['diff', '--unified=0', '--no-color', '--no-ext-diff', basis, '--', 'src/ui']));
  if (basis === 'HEAD') {
    for (const f of git(['ls-files', '--others', '--exclude-standard', '--', 'src/ui']).split(/\r?\n/).filter(Boolean)) {
      const n = readFileSync(join(REPO, f), 'utf8').split(/\r?\n/).length;
      changed.set(f, new Set(Array.from({ length: n }, (_, i) => i + 1)));
    }
  }
  const native = new Set(nativeSources(listFiles(join(REPO, 'src')).map((f) => `src/${f}`)));
  const nativeChanged = new Map([...changed].filter(([f]) => native.has(f)));
  const webOnly = [...changed.keys()].filter((f) => !native.has(f) && /\.(tsx?|jsx?)$/.test(f));
  return { nativeChanged, webOnly };
}

/** Runs the whole Jest suite with coverage from `files` only; returns the coverage-final.json path and whether Jest failed. */
function runJest(files) {
  mkdirSync(OUT, { recursive: true });
  const dir = join(OUT, 'coverage');
  const args = ['jest', '--coverage', '--coverageReporters=json', `--coverageDirectory=${dir}`, ...files.map((f) => `--collectCoverageFrom=${f}`)];
  console.log(`Jest mit Abdeckung für ${files.length} geänderte native Datei(en) …`);
  const run = spawnSync('npx', args, { cwd: REPO, stdio: ['ignore', 'inherit', 'inherit'], shell: process.platform === 'win32' });
  return { json: join(dir, 'coverage-final.json'), failed: run.status !== 0 };
}

function main(argv) {
  const at = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const basis = at('--basis') ?? 'HEAD';
  const { nativeChanged, webOnly } = collectChanges(basis);
  let jestFailed = false;
  let coverage = new Map();
  if (nativeChanged.size) {
    let json = at('--coverage');
    if (!json) ({ json, failed: jestFailed } = runJest([...nativeChanged.keys()]));
    if (existsSync(json)) {
      const raw = JSON.parse(readFileSync(json, 'utf8'));
      coverage = new Map(Object.entries(raw).map(([abs, cov]) => [relative(REPO, abs).replace(/\\/g, '/'), cov]));
    } else jestFailed = true;
  }
  const text = reportText(linesReport(nativeChanged, coverage), { basis, webOnly, jestFailed });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'bericht.txt'), `${text}\n`);
  console.log(text);
  console.log(`(Bericht auch in ${relative(REPO, join(OUT, 'bericht.txt')).replace(/\\/g, '/')})`);
  process.exit(0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main(process.argv.slice(2));
