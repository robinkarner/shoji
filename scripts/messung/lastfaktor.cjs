// Load at the PC after N157 (Paket r13-wk3, Auftrag runde13-werkzeug): the review of
// earlier Lose (Anf. 3) and the cleaning of tool times (Anf. 4) for scripts/messung/auswertung.cjs. Pure functions over the
// Playwright reports, the Jest and Vitest outputs in logs and transcripts, the lock protocol, the load writer
// (scripts/messung/last.mjs) and the reference runs (scripts/messung/referenz.mjs); IO only in the loaders at the end.
//
// Taken over, not re-invented (docs/runde13/last-n157/):
// - machbarkeit.cjs: the case factor of a report (per case the median of its repeats; ratio to the leave-one-out median of
//   the same case over the other reports, from 5 reports; log ratio clipped to [1/3, 3]; factor = exp(median), usable from
//   10 cases), divided by the median factor of the reports with the same number of parallel runs; split-half; the start
//   lines of scripts/test-web.mjs („Läufe: N (frei …)“, then „Bericht:“); effective parallelism; the parallelism loss.
// - check-sonde.cjs: the start lines of Jest and Vitest, their durations and test counts (full runs: Jest from 300, Vitest
//   from 1,000 tests); factor = duration per test ÷ the median of the fastest quarter of the full runs with the SAME worker
//   count in the 7 days before (from 4); loss = duration × (1 − T(N0) ÷ T(N)) with T(w) from 3 runs, else the next smaller w.
// New: Jest and Vitest outputs in the tool results of the transcripts (agenten.cjs takes them per agent with agentLast), the
// assignment to the runs of the agents (scripts/messung/schritte.cjs zeitachse) and the cleaning
//   cleaned = (raw − lock wait − loss) ÷ max(1, factor) + lock wait, never above raw, never below the lock wait;
// factors under the quiet threshold count as 1. Only the tool time an agent waited for cleans its wall time (foreground and
// „wartend:“ of the timeline); model time, tokens and cost stay as they are.
'use strict';

const fs = require('fs');
const path = require('path');

const S = require('./schritte.cjs');
// one source of the start formula (CLAUDE.md „Parallele Testläufe“, Jest-Worker); Node 24 loads the ES module synchronously
const R = require('../ressourcen.mjs');

const REPO = path.resolve(module.path, '..', '..');
const MIN = 60000;

// ------------------------------------------------------------------------------------------------ constants
/** Playwright case factor (machbarkeit.cjs): runs per case, clip of the log ratio, cases per usable report, split-half. */
const PW = Object.freeze({ MIN_RUNS: 5, CLIP: Math.log(3), MIN_CASES: 10, MIN_SPLIT: 20 });
/** CPU probe (check-sonde.cjs): full runs, reference runs, table runs, reference window. */
const SONDE = Object.freeze({ FULL: Object.freeze({ jest: 300, vitest: 1000 }), MIN_REF: 4, MIN_TABLE: 3, WEEK: 7 * 864e5 });
/**
 * Quiet thresholds (Anf. 4): a factor below counts as 1. CPU 1.25 ≈ p95 of quiet full runs at the same worker count
 * (check-sonde.md: Jest 1.27, Vitest 1.25); Browser 1.10 ≈ p90 of all report factors (machbarkeit.md 1.09 to 1.10).
 */
const RUHE = Object.freeze({ cpu: 1.25, browser: 1.1 });
/** A reference run or probe counts for a tool run within this distance (Anf. 4: ± 30 min). */
const FENSTER_MS = 30 * MIN;
/** The linear fit of reference factor on foreign CPU needs this many runs and this spread of load (percentage points). */
const FIT = Object.freeze({ MIN_RUNS: 3, MIN_SPANNE: 5 });
/** Tool classes (W3-E1): CPU and Browser by the categories of scripts/messung/schritte.cjs; everything else stays raw. */
const KLASSE_CPU = new Set(['check', 'check-docs', 'vitest', 'jest', 'tsc', 'lint', 'export-test', 'export-sonst', 'perf-dist', 'stable', 'karte']);
const KLASSE_BROWSER = new Set(['pw-suite', 'pw-abschluss', 'pw-bereich', 'pw-gezielt', 'pw-betroffen', 'pw-rot', 'pw-timing', 'pw-visual', 'pw-smoke', 'test-skript']);
const klasseVon = (cat) => (KLASSE_CPU.has(cat) ? 'cpu' : KLASSE_BROWSER.has(cat) ? 'browser' : null);
/**
 * Which runs a Jest or Vitest output can belong to: any unit-test run – the timeline names a command by its first match, so
 * `… npx jest … > …/jest.log` after a mention of vitest counts as 'vitest' (r13-g22); the time window decides.
 */
const UNIT_LAEUFE = new Set(['jest', 'vitest', 'check']);
const PASST = { jest: UNIT_LAEUFE, vitest: UNIT_LAEUFE };

// ------------------------------------------------------------------------------------------------ helpers
const median = (a) => {
  const s = a.filter((x) => x != null && !Number.isNaN(x)).sort((x, y) => x - y);
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const sum = (a) => a.reduce((s, x) => s + (x || 0), 0);
const num = (s) => Number(String(s).replace(',', '.'));
const strip = (s) => String(s).replace(/\x1b\[[0-9;]*m/g, '').replace(/\r/g, '');
const pearson = (x, y) => {
  const n = x.length;
  const mx = x.reduce((a, b) => a + b, 0) / n;
  const my = y.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxy / Math.sqrt(sxx * syy);
};
const hash = (s) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
/** The tree a path belongs to: 'wt:<name>' for .worktrees/<name>, else 'haupt' (null without a path). */
function baumVon(p) {
  if (!p) return null;
  const m = /\.worktrees\/([^/]+)/i.exec(String(p).replace(/\\/g, '/'));
  return m ? `wt:${m[1].toLowerCase()}` : 'haupt';
}
const gleicherBaum = (a, b) => a == null || b == null || a === b;

// ------------------------------------------------------------------------------------------------ start lines
/**
 * The cap of runs of a start line before „gemessen höchstens N“ was printed: 6 since r12c2/p15-tempo. r14-pr2 (plan M1): a line
 * names its own cap, so a later MEASURED_MAX (9 on Robin's word) never changes N0 of earlier runs and the number of earlier Lose.
 */
const MEASURED_MAX_FRUEHER = 6;
/**
 * Workers on a quiet PC: without the extra reserve for big foreign programs and without the load bound (scripts/ressourcen.mjs
 * workersFor), capped at `cap` – the cap the start line names (default MEASURED_MAX_FRUEHER). Pure.
 */
function n0Playwright(freeGB, cores, cap = MEASURED_MAX_FRUEHER) {
  return Math.max(1, Math.min(Math.floor(cores / 2), Math.floor((freeGB - R.RESERVE_GB) / R.DEMAND_PER_RUN_GB), cap));
}
/**
 * A start line „Läufe: N (frei X GB, C Kerne: …)“ of scripts/test-web.mjs → { workers, freeGB, cores, fremd, fremdGenannt, n0,
 * last, lastGebunden } or null. r14-pr2: `last` the load of the line's load bound („Last P % (…): … = L“, M2) and `lastGebunden`
 * whether that bound lay below N0 – the line lost runs to foreign load (pwVerlust counts it like the extra reserve).
 */
function pwStartZeile(line) {
  const l = /Läufe: (\d+) \(frei ([\d,]+) GB(.*)$/.exec(line);
  if (!l) return null;
  const foreign = [];
  for (const m of l[3].matchAll(/Zusatzreserve [\d,]+ GB für ([^;]+?)(?:\)|;|$)/g)) {
    for (const part of m[1].split(/, (?=[A-Za-z])/)) {
      const pm = /^(.+?) \(([\d,]+) GB privat/.exec(part.trim() + ')');
      if (pm) foreign.push({ name: pm[1], privGB: num(pm[2]) });
    }
  }
  const cm = /, (\d+) Kerne/.exec(l[3]);
  const cores = cm ? Number(cm[1]) : 20;
  const freeGB = num(l[2]);
  const capM = /gemessen höchstens (\d+)/.exec(l[3]);
  const n0 = n0Playwright(freeGB, cores, capM ? Number(capM[1]) : MEASURED_MAX_FRUEHER);
  const lm = /Last (\d+) % \([^)]*\): [^=]*= (\d+)/.exec(l[3]);
  const last = lm ? Number(lm[1]) : null;
  return { workers: Number(l[1]), freeGB, cores, fremd: foreign, fremdGenannt: /fremden Programmen/.test(l[3]) || foreign.length > 0, n0, last, lastGebunden: lm ? Number(lm[2]) < n0 : false };
}
/** Start lines and the following „Bericht:“ of a text → [{ bericht (file name), …start }] (machbarkeit.cjs A). Pure. */
function pwStartsAusText(text) {
  const out = [];
  let pending = null;
  for (const line of strip(text).split('\n')) {
    const s = pwStartZeile(line);
    if (s) {
      pending = s;
      continue;
    }
    const b = /Bericht: (\S+\.json)/.exec(line);
    if (b && pending) {
      out.push({ bericht: path.basename(b[1].replace(/\\/g, '/')), ...pending });
      pending = null;
    }
  }
  return out;
}
/** The rest of a Jest or Vitest start line „(frei X GB, C Kerne: min(c, (X − R[ − Z]) / D = m)…“ (check-sonde.cjs parseStart). Pure. */
function unitStart(rest) {
  const m = /^\(frei ([\d,]+) GB, (\d+) Kerne[^:]*: min\((\d+), \(([\d,]+) − ([\d,]+)(?: − ([\d,]+))?\) \/ ([\d,]+) = (-?\d+)\)(.*)$/.exec(rest);
  if (!m) {
    const f = /^\(frei ([\d,]+) GB/.exec(rest);
    return f ? { freeGB: num(f[1]), n0: null } : null;
  }
  const [, free, cores, byCores, , reserve, extra, demand, , tail] = m;
  const foreign = /Zusatzreserve [\d,]+ GB für ([^(;]+?) \(([\d,]+) GB privat/.exec(tail || '');
  const freeGB = num(free);
  const n0 = Math.max(1, Math.min(Number(byCores), Math.max(0, Math.floor((freeGB - num(reserve)) / num(demand)))));
  return { freeGB, cores: Number(cores), extraGB: extra ? num(extra) : 0, fremd: foreign ? `${foreign[1].trim()} ${foreign[2]} GB` : null, n0 };
}
/**
 * The Jest and Vitest runs of one output (a log or a tool result), like check-sonde.cjs: the first match of each line kind.
 * → [{ tool, s, tests, worker, freiGB, n0, fremd }] (empty without a duration). Pure.
 */
function sondeAusText(raw) {
  const text = strip(raw);
  if (!text.includes('Vitest-Worker:') && !text.includes(' Worker (frei')) return [];
  const vw = /Vitest-Worker: (\d+) (\(frei [^\n]*)/.exec(text);
  const vd = /^\s*Duration\s+([\d.]+)s/m.exec(text);
  const jw = /Jest: (\d+) Worker (\(frei [^\n]*)/.exec(text);
  const jt = /^Time:\s+([\d.]+) s/m.exec(text);
  const jn = /^Tests:\s+.*?(\d+) total/m.exec(text);
  const vn = /^\s+Tests\s+(\d+) passed/m.exec(text);
  const out = [];
  const add = (tool, w, d, n) => {
    const st = w ? unitStart(w[2].trim()) : null;
    out.push({ tool, s: num(d[1]), tests: n ? Number(n[1]) : null, worker: w ? Number(w[1]) : null, freiGB: st ? st.freeGB : null, n0: st ? st.n0 : null, fremd: st ? st.fremd || null : null });
  };
  if (vd) add('vitest', vw, vd, vn);
  if (jt) add('jest', jw, jt, jn);
  return out;
}

// ------------------------------------------------------------------------------------------------ transcripts (per agent)
/**
 * What one agent's transcript holds for the review (Anf. 3 (b), (c)): the Jest and Vitest outputs and the Playwright start
 * lines in its tool results (time = the result line) and the logs its commands write. Pure, small.
 * → { sonde: [{ tool, s, tests, worker, freiGB, n0, fremd, tMs }], pw: [{ bericht, …start }], schreibt: [path] }
 */
function agentLast(ev) {
  const sonde = [];
  const pw = [];
  const schreibt = new Set();
  for (const o of ev) {
    if (o.type === 'assistant' && o.message && Array.isArray(o.message.content)) {
      for (const b of o.message.content) if (b.type === 'tool_use' && b.input && typeof b.input.command === 'string') for (const p of S.writesOf(b.input.command)) schreibt.add(p.toLowerCase());
    } else if (o.type === 'user' && o.message && Array.isArray(o.message.content)) {
      const t = o.timestamp ? Date.parse(o.timestamp) : NaN;
      for (const b of o.message.content) {
        if (b.type !== 'tool_result') continue;
        const tx = S.textOf(b.content);
        if (!tx) continue;
        if (tx.includes('Läufe: ')) pw.push(...pwStartsAusText(tx));
        if (Number.isFinite(t)) for (const m of sondeAusText(tx)) sonde.push({ ...m, tMs: t });
      }
    }
  }
  return { sonde, pw, schreibt: [...schreibt] };
}

// ------------------------------------------------------------------------------------------------ (a) Playwright reports
/** One parsed report → { file, start, startMs, wallS, workers, target, baum, faelle: [{ key, ms }], sumS }. Pure. */
function berichtAus(r, file) {
  const c = (r && r.config) || {};
  const ws = c.webServer && (Array.isArray(c.webServer) ? c.webServer[0] : c.webServer);
  const url = (ws && ws.url) || '';
  const run = {
    file,
    start: r.stats && r.stats.startTime,
    startMs: r.stats && r.stats.startTime ? Date.parse(r.stats.startTime) : NaN,
    wallS: r.stats ? r.stats.duration / 1000 : NaN,
    workers: (c.metadata && c.metadata.actualWorkers) || c.workers || null,
    target: /:808[28]\b/.test(url) ? 'dev' : url ? 'test' : 'unbekannt', // the dev server: 8082 until N368, 8088 since
    baum: c.rootDir ? baumVon(c.rootDir) : null,
    faelle: [],
    sumS: 0,
  };
  const visit = (suite, trail) => {
    const t = suite.title ? [...trail, suite.title] : trail;
    for (const s of suite.suites || []) visit(s, t);
    for (const spec of suite.specs || []) {
      for (const test of spec.tests || []) {
        for (const res of test.results || []) {
          if (res.status !== 'passed' || (res.retry || 0) !== 0 || !(res.duration > 0)) continue;
          run.faelle.push({ key: `${spec.file}|${[...t, spec.title].join(' › ')}|${test.projectName}`, ms: res.duration });
          run.sumS += res.duration / 1000;
        }
      }
    }
  };
  for (const s of (r && r.suites) || []) visit(s, []);
  return run;
}
/**
 * Case factors of all reports (machbarkeit.cjs C): sets n, faktor and – usable from 10 cases – faktorBereinigt (÷ median factor
 * of the usable reports with the same workers) on each run; drops the cases. → { workerEffekt, wirksam, splitHalf }. Pure.
 */
function pwFaktoren(runs) {
  const byKey = new Map();
  runs.forEach((run, idx) => {
    for (const c of run.faelle) {
      let m = byKey.get(c.key);
      if (!m) byKey.set(c.key, (m = new Map()));
      let a = m.get(idx);
      if (!a) m.set(idx, (a = []));
      a.push(c.ms);
    }
  });
  const perRun = runs.map(() => ({ g: [], keys: [] }));
  const clip = (x) => Math.max(-PW.CLIP, Math.min(PW.CLIP, x));
  for (const [key, m] of byKey) {
    if (m.size < PW.MIN_RUNS) continue;
    const vals = [...m.entries()].map(([i, a]) => [i, median(a)]).sort((p, q) => p[0] - q[0]);
    const sorted = vals.map((v) => v[1]).sort((x, y) => x - y);
    const n = sorted.length;
    for (const [i, v] of vals) {
      const at = sorted.indexOf(v);
      const rest = (k) => (k < at ? sorted[k] : sorted[k + 1]);
      const mm = n - 1;
      const loo = mm % 2 ? rest(mm >> 1) : (rest(mm / 2 - 1) + rest(mm / 2)) / 2;
      perRun[i].g.push(clip(Math.log(v / loo)));
      perRun[i].keys.push(key);
    }
  }
  runs.forEach((run, i) => {
    run.n = perRun[i].g.length;
    run.faktor = run.n ? Math.exp(median(perRun[i].g)) : null;
    delete run.faelle;
  });
  const usable = runs.filter((r) => r.n >= PW.MIN_CASES);
  const byWorkers = new Map();
  for (const r of usable) {
    const w = r.workers || 0;
    if (!byWorkers.has(w)) byWorkers.set(w, []);
    byWorkers.get(w).push(r.faktor);
  }
  const workerEffekt = new Map([...byWorkers].map(([w, a]) => [w, median(a)]));
  for (const r of runs) r.faktorBereinigt = r.n >= PW.MIN_CASES ? r.faktor / (workerEffekt.get(r.workers || 0) || 1) : null;
  const halves = [];
  runs.forEach((r, i) => {
    if (r.n < PW.MIN_SPLIT) return;
    const a = [];
    const b = [];
    perRun[i].keys.forEach((k, j) => (hash(k) % 2 ? a : b).push(perRun[i].g[j]));
    if (a.length >= 8 && b.length >= 8) halves.push([median(a), median(b)]);
  });
  const effPar = new Map();
  for (const r of usable) {
    if (r.n < PW.MIN_SPLIT || !(r.wallS > 0)) continue;
    if (!effPar.has(r.workers)) effPar.set(r.workers, []);
    effPar.get(r.workers).push(r.sumS / r.wallS);
  }
  const wirksam = new Map([...effPar].map(([w, a]) => [w, median(a)]));
  const splitHalf = { laeufe: halves.length, pearsonLog: halves.length > 2 ? pearson(halves.map((h) => h[0]), halves.map((h) => h[1])) : null };
  return { workerEffekt, wirksam, splitHalf };
}
/**
 * Parallelism loss of one report in s (Anf. 3 (c), machbarkeit.cjs): only with a start line that names the extra reserve – or,
 * r14-pr2, whose load bound lay below N0 – and N0 above N, for usable reports: wall − Σ case durations × factor(N0) ÷ factor(N)
 * ÷ effective parallelism(N0), never below 0.
 */
function pwVerlust(run, start, { workerEffekt, wirksam }) {
  if (!start || !(start.fremdGenannt || start.lastGebunden) || !(run.n >= PW.MIN_CASES) || !(run.wallS > 0)) return 0;
  const n0 = start.n0;
  if (!(n0 > (run.workers || 0))) return 0;
  const est = (run.sumS * (workerEffekt.get(n0) || 1)) / (workerEffekt.get(run.workers || 0) || 1) / (wirksam.get(n0) || n0);
  return Math.max(0, run.wallS - est);
}

// ------------------------------------------------------------------------------------------------ (b), (c) Jest and Vitest
/**
 * Factor and loss of every full Jest and Vitest run (check-sonde.cjs probe): sets faktor (or null: „kein Bezug“), bezugJeTestMs
 * and verlustS on the measurements in place. `ms` = [{ tool, s, tests, worker, n0, tMs }]. → { jest, vitest } with the table. Pure.
 */
function sondeBewerten(ms) {
  const out = {};
  for (const tool of ['jest', 'vitest']) {
    const full = ms.filter((m) => m.tool === tool && m.s != null && m.tests >= SONDE.FULL[tool] && m.worker != null);
    const perTest = (r) => r.s / r.tests;
    const byW = new Map();
    for (const r of full) (byW.get(r.worker) || byW.set(r.worker, []).get(r.worker)).push(r);
    const table = [...byW].sort((a, b) => a[0] - b[0]).map(([w, a]) => ({ worker: w, n: a.length, jeTestMs: median(a.map(perTest)) * 1000 }));
    const T = (w) => {
      for (let k = w; k >= 1; k--) {
        const row = table.find((x) => x.worker === k && x.n >= SONDE.MIN_TABLE);
        if (row) return row.jeTestMs / 1000;
      }
      return NaN;
    };
    for (const r of full) {
      r.voll = true;
      const prev = full.filter((x) => x.worker === r.worker && x.tMs < r.tMs && x.tMs >= r.tMs - SONDE.WEEK).map(perTest).sort((a, b) => a - b);
      r.faktor = null;
      if (prev.length >= SONDE.MIN_REF) {
        r.bezugJeTestMs = median(prev.slice(0, Math.ceil(prev.length / 4))) * 1000;
        r.faktor = perTest(r) / (r.bezugJeTestMs / 1000);
      }
      r.verlustS = null;
      if (r.n0 != null) {
        const ratio = r.n0 > r.worker ? T(r.n0) / T(r.worker) : 1;
        r.verlustS = Number.isFinite(ratio) ? Math.max(0, r.s * (1 - ratio)) : null;
      }
    }
    out[tool] = { voll: full.length, mitFaktor: full.filter((r) => r.faktor != null).length, jeWorker: table };
  }
  return out;
}
/**
 * One list of Jest and Vitest runs from logs and transcripts: the same run (tool, duration, tests within 30 min) once; a log
 * keeps its time (end of writing) and gets the agent from the transcript or from the command that wrote it. Pure.
 */
function messungenVereinen(logs, aufz) {
  const out = logs.map((m) => ({ ...m }));
  const key = (m) => `${m.tool}|${m.s}|${m.tests}`;
  for (const m of aufz) {
    const twin = out.find((x) => key(x) === key(m) && Math.abs(x.tMs - m.tMs) <= FENSTER_MS);
    if (twin) {
      if (!twin.agent) twin.agent = m.agent;
      continue;
    }
    out.push({ ...m });
  }
  return out.sort((a, b) => a.tMs - b.tMs);
}

// ------------------------------------------------------------------------------------------------ reference and writer
/** Least squares y = a + b·x (null under 3 points or without spread). Pure. */
const ols = S.ols;
/** The quiet reference: bezug.json, else the median of the fastest quarter of all reference runs (from 4). Pure. */
function bezugAus(referenz, datei = null) {
  if (datei && datei.vitestMs > 0 && datei.pwMs > 0) return { vitestMs: datei.vitestMs, pwMs: datei.pwMs, quelle: 'bezug.json' };
  const ok = referenz.filter((r) => r.vitestMs > 0 && r.pwMs > 0);
  if (ok.length < 4) return null;
  const viertel = (k) => median(ok.map((r) => r[k]).sort((a, b) => a - b).slice(0, Math.ceil(ok.length / 4)));
  return { vitestMs: viertel('vitestMs'), pwMs: viertel('pwMs'), quelle: `schnellstes Viertel von ${ok.length} Läufen` };
}
/** Reference runs as points { tMs, cpu (Vitest factor), browser (Playwright factor), cpuFremd }. Pure. */
function referenzPunkte(referenz, bezug) {
  if (!bezug) return [];
  return referenz
    .filter((r) => r.vitestMs > 0 && Number.isFinite(Date.parse(r.t)))
    .map((r) => ({ tMs: Date.parse(r.t), cpu: r.vitestMs / bezug.vitestMs, browser: r.pwMs > 0 ? r.pwMs / bezug.pwMs : null, cpuFremd: r.last && Number.isFinite(r.last.cpuFremd) ? r.last.cpuFremd : null }));
}
/** The fit of the Vitest factor on foreign CPU (from FIT.MIN_RUNS runs over FIT.MIN_SPANNE points of load), or null. Pure. */
function referenzFit(punkte) {
  const p = punkte.filter((x) => x.cpuFremd != null);
  if (p.length < FIT.MIN_RUNS) return null;
  const xs = p.map((x) => x.cpuFremd);
  if (Math.max(...xs) - Math.min(...xs) < FIT.MIN_SPANNE) return null;
  return ols(xs, p.map((x) => x.cpu));
}
const naechster = (pts, t, max = Infinity, f = () => true) => {
  let best = null;
  let bd = Infinity;
  for (const p of pts) {
    if (!f(p)) continue;
    const d = Math.abs(p.tMs - t);
    if (d <= max && d < bd) {
      best = p;
      bd = d;
    }
  }
  return best;
};
/**
 * CPU factor at a time (Anf. 4): a reference run within ± 30 min; else the writer's foreign CPU at that time through the fit
 * on the reference runs (or the nearest reference run); else the probe (the run's own full Jest/Vitest runs, else the nearest
 * within ± 30 min); else none. → { faktor, quelle: 'Referenz' | 'Lastschreiber' | 'Sonde' | 'keine' }. Pure.
 */
function cpuFaktorZu(t, { referenz = [], schreiber = [], fit = null, sonde = [], eigene = [] } = {}) {
  const r = naechster(referenz, t, FENSTER_MS);
  if (r) return { faktor: r.cpu, quelle: 'Referenz' };
  const z = naechster(schreiber, t, Infinity, (x) => Math.abs(x.tMs - t) <= (x.taktMs || 60000));
  if (z && referenz.length) {
    if (fit) return { faktor: fit.a + fit.b * z.cpuFremd, quelle: 'Lastschreiber' };
    return { faktor: naechster(referenz, t).cpu, quelle: 'Lastschreiber' };
  }
  const own = eigene.filter((x) => x != null);
  if (own.length) return { faktor: median(own), quelle: 'Sonde' };
  const s = naechster(sonde, t, FENSTER_MS);
  if (s) return { faktor: s.faktor, quelle: 'Sonde' };
  return { faktor: null, quelle: 'keine' };
}
/** Browser factor: the reports of the run (wall-weighted), else the Playwright part of a reference run within ± 30 min. Pure. */
function browserFaktorZu(t, berichte, referenz = []) {
  const mit = berichte.filter((b) => b.faktorBereinigt != null && b.wallS > 0);
  if (mit.length) return { faktor: sum(mit.map((b) => b.faktorBereinigt * b.wallS)) / sum(mit.map((b) => b.wallS)), quelle: 'Bericht' };
  const r = naechster(referenz, t, FENSTER_MS, (x) => x.browser != null);
  if (r) return { faktor: r.browser, quelle: 'Referenz' };
  return { faktor: null, quelle: 'keine' };
}
/** A factor under the quiet threshold of its class counts as 1 (none → 1). Pure. */
const wirksamerFaktor = (f, klasse) => (f == null || !Number.isFinite(f) || f < RUHE[klasse] ? 1 : f);
/** cleaned = (raw − lock wait − loss) ÷ max(1, factor) + lock wait, within [lock wait, raw] (Anf. 4). Pure. */
function bereinige({ rohMs, sperrMs = 0, verlustMs = 0, faktor = 1 }) {
  const s = Math.min(Math.max(0, sperrMs || 0), rohMs);
  const v = (rohMs - s - Math.max(0, verlustMs || 0)) / Math.max(1, faktor || 1) + s;
  return Math.min(rohMs, Math.max(s, v));
}

// ------------------------------------------------------------------------------------------------ per package
/**
 * The figures of Anf. 4 for the counted packages: per tool run of the agents (timeline of schritte.cjs) the factor with its
 * source, the loss and the lock wait, raw and cleaned; per package the wall time raw and cleaned (only waited tool time),
 * the model time, „sonst“ (active time without the model). `daten` = loadDaten(); `messungen` = messungenVereinen(…) and
 * sondeBewerten(…) applied. Pure. → { pakete, summe, … }
 */
function lastKennzahlen({ eng, pkgs, daten, messungen, sperrZeilen = [] }) {
  const refPunkte = referenzPunkte(daten.referenz, daten.bezug);
  const fit = referenzFit(refPunkte);
  const sondePunkte = messungen.filter((m) => m.faktor != null).map((m) => ({ tMs: m.tMs, faktor: m.faktor }));
  // the wait of a run that is not the agent's own: for the lock, for memory, and (r14-pr2, M2) for the load
  const sperren = (sperrZeilen || []).filter((l) => !l.verschachtelt && Number.isFinite(Date.parse(l.start))).map((l) => ({ tMs: Date.parse(l.start), ms: (Number(l.warteMs) || 0) + (Number(l.speicherMs) || 0) + (Number(l.lastMs) || 0), baum: baumVon(l.baum) }));
  const berichteFrei = new Set();
  const messFrei = new Set();
  const pakete = [];
  for (const p of pkgs) {
    const agenten = eng.filter((r) => r.pkey === p.key);
    const laeufe = [];
    let wanduhrRoh = 0;
    let gewartetRoh = 0;
    let gewartetBer = 0;
    let modell = 0;
    let modellNeben = 0;
    for (const a of agenten) {
      wanduhrRoh += a.activeMs || 0;
      const z = (a.t1 && a.t1.zeit) || { cat: {}, laeufe: [] };
      for (const [k, v] of Object.entries(z.cat || {})) {
        const g = S.taetigkeitVon(k);
        if (g === 'modell') modell += v;
        else if (g === 'modellNeben') modellNeben += v;
      }
      const baum = baumVon(a.cwd);
      const runs = (z.laeufe || []).filter((x) => x.ms != null && x.ms >= 0).map((x) => ({ cat: x.cat, t: x.t, ms: x.ms, bg: !!x.bg }));
      const tS = Date.parse(a.tStart);
      const tE = Date.parse(a.tEnd);
      if ((z.cat || {}).karte) runs.push({ cat: 'karte', t: (tS + tE) / 2, ms: z.cat.karte, bg: false });
      // Jest and Vitest outputs of this agent: from its tool results, or from a log one of its commands wrote
      const eigene = messungen.filter((m) => !messFrei.has(m) && m.agent === a.agentId);
      for (const run of runs) {
        run.klasse = klasseVon(run.cat);
        const bs = run.klasse === 'browser' ? daten.berichte.filter((b) => !berichteFrei.has(b) && b.startMs >= run.t - 5000 && b.startMs <= run.t + run.ms + 5000 && gleicherBaum(baum, b.baum)) : [];
        for (const b of bs) berichteFrei.add(b);
        // a background run's duration in the timeline can be shorter than its reports, or 0 (R13-WK3-B1): then their wall time
        const berichtMs = sum(bs.map((b) => (b.wallS > 0 ? b.wallS * 1000 : 0)));
        if (berichtMs > run.ms) Object.assign(run, { zeitachseMs: run.ms, ms: berichtMs });
        run.sperrMs = sum(sperren.filter((l) => l.tMs >= run.t - 5000 && l.tMs <= run.t + run.ms && gleicherBaum(baum, l.baum)).map((l) => l.ms));
        run.verlustMs = 0;
        if (run.klasse === 'browser') {
          run.berichte = bs.length;
          run.verlustMs = sum(bs.map((b) => (b.verlustS || 0) * 1000));
          const f = browserFaktorZu(run.t + run.ms / 2, bs, refPunkte);
          Object.assign(run, { faktor: f.faktor, quelle: f.quelle });
        } else if (run.klasse === 'cpu') {
          const own = PASST.jest.has(run.cat) || PASST.vitest.has(run.cat) ? eigene.filter((m) => !messFrei.has(m) && PASST[m.tool].has(run.cat) && m.tMs >= run.t && m.tMs <= run.t + run.ms + 60000) : [];
          for (const m of own) messFrei.add(m);
          run.messungen = own.length;
          run.verlustMs = sum(own.map((m) => (m.verlustS || 0) * 1000));
          const f = cpuFaktorZu(run.t + run.ms / 2, { referenz: refPunkte, schreiber: daten.schreiber, fit, sonde: sondePunkte, eigene: own.map((m) => m.faktor) });
          Object.assign(run, { faktor: f.faktor, quelle: f.quelle });
        } else {
          Object.assign(run, { faktor: null, quelle: null });
        }
        run.wirksam = run.klasse ? wirksamerFaktor(run.faktor, run.klasse) : 1;
        run.berMs = run.klasse ? bereinige({ rohMs: run.ms, sperrMs: run.sperrMs, verlustMs: run.verlustMs, faktor: run.wirksam }) : run.ms;
      }
      // outputs read later (a log read with tail, a background run's output): the latest fitting run before them, up to 10 min
      for (const m of eigene.filter((x) => !messFrei.has(x))) {
        const run = runs.filter((r) => r.klasse === 'cpu' && PASST[m.tool].has(r.cat) && r.t <= m.tMs && m.tMs <= r.t + r.ms + 10 * MIN).sort((x, y) => y.t - x.t)[0];
        if (!run) continue;
        messFrei.add(m);
        run.messungen = (run.messungen || 0) + 1;
        run.verlustMs += (m.verlustS || 0) * 1000;
        if (run.quelle === 'keine' && m.faktor != null) Object.assign(run, { faktor: m.faktor, quelle: 'Sonde' });
        run.wirksam = wirksamerFaktor(run.faktor, 'cpu');
        run.berMs = bereinige({ rohMs: run.ms, sperrMs: run.sperrMs, verlustMs: run.verlustMs, faktor: run.wirksam });
      }
      // the wall time cleans only what the agent waited for: the category in front and „wartend:“ (timeline of schritte.cjs),
      // never by more than the tool time of the category was cleaned (R13-WK3-B1: waited longer than the runs lasted)
      for (const k of new Set(runs.filter((r) => r.klasse).map((r) => r.cat))) {
        const rs = runs.filter((r) => r.cat === k);
        const roh = sum(rs.map((r) => r.ms));
        const ber = sum(rs.map((r) => r.berMs));
        const ratio = roh > 0 ? ber / roh : 1;
        const w = ((z.cat || {})[k] || 0) + ((z.cat || {})[`wartend:${k}`] || 0);
        gewartetRoh += w;
        gewartetBer += w - Math.min(w * (1 - ratio), roh - ber);
      }
      laeufe.push(...runs);
    }
    const kl = (k) => laeufe.filter((r) => r.klasse === k);
    const faktoren = (k) => kl(k).filter((r) => r.faktor != null).map((r) => r.faktor);
    const nicht = laeufe.filter((r) => !r.klasse || (r.quelle === 'keine' && !r.verlustMs));
    const quellen = { Referenz: 0, Lastschreiber: 0, Sonde: 0, Bericht: 0, keine: 0 };
    for (const r of laeufe) if (r.klasse) quellen[r.quelle] = (quellen[r.quelle] || 0) + 1;
    const wanduhrBer = wanduhrRoh - (gewartetRoh - gewartetBer);
    pakete.push({
      key: p.key,
      start: p.start || null,
      cpu: { median: median(faktoren('cpu')), n: faktoren('cpu').length, laeufe: kl('cpu').length },
      browser: { median: median(faktoren('browser')), n: faktoren('browser').length, laeufe: kl('browser').length },
      verlust: { cpuMin: sum(kl('cpu').map((r) => r.verlustMs)) / MIN, browserMin: sum(kl('browser').map((r) => r.verlustMs)) / MIN },
      sperreMin: sum(laeufe.map((r) => r.sperrMs || 0)) / MIN,
      quellen,
      werkzeug: {
        rohMin: sum(laeufe.map((r) => r.ms)) / MIN, berMin: sum(laeufe.map((r) => r.berMs)) / MIN,
        cpuRohMin: sum(kl('cpu').map((r) => r.ms)) / MIN, cpuBerMin: sum(kl('cpu').map((r) => r.berMs)) / MIN,
        browserRohMin: sum(kl('browser').map((r) => r.ms)) / MIN, browserBerMin: sum(kl('browser').map((r) => r.berMs)) / MIN,
        nichtMin: sum(nicht.map((r) => r.ms)) / MIN,
      },
      gewartet: { rohMin: gewartetRoh / MIN, berMin: gewartetBer / MIN },
      wanduhr: { rohMin: wanduhrRoh / MIN, berMin: wanduhrBer / MIN },
      modellMin: modell / MIN,
      modellNebenMin: modellNeben / MIN,
      // „sonst“ = active time without any model time (alone or beside a background test, T3)
      sonst: { rohMin: (wanduhrRoh - modell - modellNeben) / MIN, berMin: (wanduhrBer - modell - modellNeben) / MIN },
      laeufe: laeufe.filter((r) => r.klasse).map((r) => ({
        cat: r.cat, start: new Date(r.t).toISOString(), rohS: r.ms / 1000, ...(r.zeitachseMs != null ? { zeitachseS: r.zeitachseMs / 1000 } : {}), berS: r.berMs / 1000, faktor: r.faktor, quelle: r.quelle, verlustS: r.verlustMs / 1000, sperrS: r.sperrMs / 1000, ...(r.berichte != null ? { berichte: r.berichte } : {}), ...(r.messungen ? { messungen: r.messungen } : {}),
      })),
    });
  }
  const n = pakete.length;
  const spanne = (a) => {
    const s = a.filter((x) => x != null);
    return { median: median(s), min: s.length ? Math.min(...s) : null, max: s.length ? Math.max(...s) : null, n: s.length };
  };
  const quellen = { Referenz: 0, Lastschreiber: 0, Sonde: 0, Bericht: 0, keine: 0 };
  for (const p of pakete) for (const [k, v] of Object.entries(p.quellen)) quellen[k] = (quellen[k] || 0) + v;
  const tot = (f) => sum(pakete.map(f));
  return {
    pakete,
    n,
    cpu: spanne(pakete.map((p) => p.cpu.median)),
    browser: spanne(pakete.map((p) => p.browser.median)),
    verlust: { cpuMin: tot((p) => p.verlust.cpuMin), browserMin: tot((p) => p.verlust.browserMin), jePaketMin: n ? tot((p) => p.verlust.cpuMin + p.verlust.browserMin) / n : null },
    quellen,
    werkzeug: Object.fromEntries(Object.keys(pakete[0] ? pakete[0].werkzeug : { rohMin: 0, berMin: 0, cpuRohMin: 0, cpuBerMin: 0, browserRohMin: 0, browserBerMin: 0, nichtMin: 0 }).map((k) => [k, tot((p) => p.werkzeug[k])])),
    gewartet: { rohMin: tot((p) => p.gewartet.rohMin), berMin: tot((p) => p.gewartet.berMin) },
    wanduhr: { rohJePaket: n ? tot((p) => p.wanduhr.rohMin) / n : null, berJePaket: n ? tot((p) => p.wanduhr.berMin) / n : null, modellJePaket: n ? tot((p) => p.modellMin) / n : null },
    bezug: daten.bezug,
    fit: fit && { a: fit.a, b: fit.b, r2: fit.r2, n: fit.n },
    quellenDaten: { berichte: daten.berichte.length, berichteMitFaktor: daten.berichte.filter((b) => b.faktorBereinigt != null).length, messungen: messungen.length, messungenMitFaktor: sondePunkte.length, referenz: daten.referenz.length, schreiberZeilen: daten.schreiber.length, splitHalf: daten.splitHalf },
  };
}

// ------------------------------------------------------------------------------------------------ loaders (IO)
/** Folders the walk leaves out (both templates). */
const SKIP = new Set(['pw', 'roh', 'alt-sitzung-d911839a', 'node_modules', 'export-test', 'perf-dist', '.git']);
/** Report folders: .werkstatt/pw of the main tree and of every work tree. */
function pwOrdner(repo = REPO) {
  const out = [path.join(repo, '.werkstatt', 'pw')];
  const wt = path.join(repo, '.worktrees');
  if (fs.existsSync(wt)) for (const d of fs.readdirSync(wt)) out.push(path.join(wt, d, '.werkstatt', 'pw'));
  return out.filter((d) => fs.existsSync(d));
}
/** Log folders: .werkstatt of the main tree and of every work tree. */
function logOrdner(repo = REPO) {
  const out = [path.join(repo, '.werkstatt')];
  const wt = path.join(repo, '.worktrees');
  if (fs.existsSync(wt)) for (const d of fs.readdirSync(wt)) out.push(path.join(wt, d, '.werkstatt'));
  return out.filter((d) => fs.existsSync(d));
}
/** The reports (one at a time, a name twice counts once, the first folder wins) with factors and the analysis. */
function lesePwBerichte(dirs) {
  const fileDir = new Map();
  for (const d of dirs) for (const f of fs.readdirSync(d).filter((x) => /^20\d\d-.*\.json$/.test(x))) if (!fileDir.has(f)) fileDir.set(f, d);
  const runs = [];
  for (const f of [...fileDir.keys()].sort()) {
    let r;
    try {
      r = JSON.parse(fs.readFileSync(path.join(fileDir.get(f), f), 'utf8'));
    } catch {
      continue;
    }
    runs.push(berichtAus(r, f));
  }
  return { runs, ...pwFaktoren(runs) };
}
/**
 * One walk over the logs (.log, .txt up to 30 MB) of the given folders for both templates: Playwright start lines by report
 * and Jest/Vitest runs (time = file time; the tree; the path relative to the tree, as commands write it).
 */
function leseProtokolle(dirs) {
  const pwStarts = new Map();
  const sonde = [];
  const seen = new Set();
  const walk = (dir, root) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP.has(e.name)) walk(p, root);
        continue;
      }
      if (!/\.(log|txt)$/i.test(e.name)) continue;
      let st;
      try {
        st = fs.statSync(p);
      } catch {
        continue;
      }
      if (st.size > 30 * 1024 * 1024) continue;
      const text = fs.readFileSync(p, 'utf8');
      if (text.includes('Läufe: ')) for (const s of pwStartsAusText(text)) if (!pwStarts.has(s.bericht)) pwStarts.set(s.bericht, { ...s, log: p });
      const ms = sondeAusText(text);
      if (!ms.length) continue;
      const key = `${st.mtimeMs}|${ms.map((m) => `${m.tool}${m.s}`).join(',')}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const rel = path.relative(path.dirname(root), p).replace(/\\/g, '/').toLowerCase();
      for (const m of ms) sonde.push({ ...m, tMs: st.mtimeMs, quelle: 'log', log: rel, baum: baumVon(p) });
    }
  };
  for (const d of dirs) walk(d, d);
  return { pwStarts, sonde };
}
/** A JSON-lines file, read line by line in chunks (agenten.cjs readJsonl); missing → []. */
function leseJsonl(file) {
  if (!fs.existsSync(file)) return [];
  return require('./agenten.cjs').readJsonl(file);
}
/** Reference runs, quiet reference and writer lines under .werkstatt/last/ (or the files of --last). */
function leseLast({ repo = REPO, lastDateien = [] } = {}) {
  const dir = path.join(repo, '.werkstatt', 'last');
  const referenz = leseJsonl(path.join(dir, 'referenz.jsonl')).filter((r) => r && r.t);
  let bezugDatei = null;
  try {
    bezugDatei = JSON.parse(fs.readFileSync(path.join(dir, 'bezug.json'), 'utf8'));
  } catch {
    // no quiet reference yet
  }
  const dateien = lastDateien.length ? lastDateien.map((f) => path.resolve(f)) : fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl') && f !== 'referenz.jsonl').map((f) => path.join(dir, f)) : [];
  const schreiber = dateien.flatMap((f) => leseJsonl(f)).filter((z) => z && z.t && Number.isFinite(z.cpuFremd)).map((z) => ({ tMs: Date.parse(z.t), taktMs: (z.takt || 30) * 1000, cpuFremd: z.cpuFremd }));
  return { referenz, bezug: bezugAus(referenz, bezugDatei), schreiber, dateien: dateien.map((f) => path.relative(repo, f)) };
}
let CACHE = null;
/**
 * Everything the selections of one call share (memoised): reports with factor and loss, the log runs, reference and writer.
 * → { berichte, pwStarts, sondeLogs, splitHalf, workerEffekt, referenz, bezug, schreiber, dateien, ms }
 */
function ladeDaten({ repo = REPO, lastDateien = [] } = {}) {
  const key = `${repo}|${lastDateien.join(',')}`;
  if (CACHE && CACHE.key === key) return CACHE.daten;
  const t0 = performance.now();
  const pw = lesePwBerichte(pwOrdner(repo));
  const prot = leseProtokolle(logOrdner(repo));
  const last = leseLast({ repo, lastDateien });
  const daten = { berichte: pw.runs, pwStarts: prot.pwStarts, sondeLogs: prot.sonde, splitHalf: pw.splitHalf, workerEffekt: pw.workerEffekt, wirksam: pw.wirksam, ...last, ms: 0 };
  daten.ms = performance.now() - t0;
  CACHE = { key, daten };
  return daten;
}
/**
 * The figures of a selection end to end: transcript outputs of its agents with the logs, the loss of each report from its
 * start line (logs and transcripts), factors, then lastKennzahlen. Pure apart from the loaded `daten`.
 */
function auswertenLast({ records, eng, pkgs, daten, sperrZeilen }) {
  const starts = new Map(daten.pwStarts);
  const aufz = [];
  const schreiber = new Map(); // log path (tree|relative) → the agents whose commands write it, with their time spans
  for (const r of records) {
    const l = r.last;
    if (!l) continue;
    for (const s of l.pw || []) if (!starts.has(s.bericht)) starts.set(s.bericht, s);
    for (const m of l.sonde || []) aufz.push({ ...m, quelle: 'aufzeichnung', agent: r.agentId, baum: baumVon(r.cwd) });
    for (const p of l.schreibt || []) {
      const k = `${baumVon(r.cwd) || 'haupt'}|${p}`;
      (schreiber.get(k) || schreiber.set(k, []).get(k)).push({ agent: r.agentId, a: Date.parse(r.tStart), b: Date.parse(r.tEnd) });
    }
  }
  // a log holds its last run (file time): the writer active then, else the last one that started before
  const schreiberVon = (m) => {
    const c = schreiber.get(`${m.baum}|${m.log}`) || [];
    const drin = c.find((x) => x.a <= m.tMs && m.tMs <= x.b + 60000);
    if (drin) return drin.agent;
    const vor = c.filter((x) => x.a <= m.tMs).sort((x, y) => y.a - x.a)[0];
    return vor ? vor.agent : null;
  };
  const logs = daten.sondeLogs.map((m) => ({ ...m, agent: schreiberVon(m) }));
  const messungen = messungenVereinen(logs, aufz);
  const sonde = sondeBewerten(messungen);
  const berichte = daten.berichte.map((b) => ({ ...b, verlustS: pwVerlust(b, starts.get(b.file), daten) }));
  const out = lastKennzahlen({ eng, pkgs, daten: { ...daten, berichte }, messungen, sperrZeilen });
  out.sonde = sonde;
  out.ladeMs = daten.ms;
  return out;
}

module.exports = {
  PW, SONDE, RUHE, FENSTER_MS, FIT, KLASSE_CPU, KLASSE_BROWSER, klasseVon,
  baumVon, n0Playwright, pwStartZeile, pwStartsAusText, unitStart, sondeAusText, agentLast,
  berichtAus, pwFaktoren, pwVerlust, sondeBewerten, messungenVereinen,
  bezugAus, referenzPunkte, referenzFit, cpuFaktorZu, browserFaktorZu, wirksamerFaktor, bereinige, lastKennzahlen,
  pwOrdner, logOrdner, lesePwBerichte, leseProtokolle, leseLast, ladeDaten, auswertenLast, median,
};
