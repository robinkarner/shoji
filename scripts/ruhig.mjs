// Quiet check (Paket r14-h1, Auftrag runde14-1.0.2-teil-a E9; lesson of r16 and r17: `npm run check` ran twice into a foreign
// full load on all 20 cores, and Vitest and Jest timed out cases that pass alone): `npm run check` calls this before its start
// and right before Vitest and Jest, and goes on only when the PC is not saturated. No PowerShell: the same on Windows and Linux.
//
//   node scripts/ruhig.mjs [--start] [--vor <schritt>] [--budget <datei>]
//
// - A probe measures the CPU of the whole PC over PROBE_MS (2 s) from os.cpus() (gesamtCpu of scripts/messung/last.mjs).
//   Below GRENZE_PROZENT (85 %) the first probe goes on at once. Above, a probe starts every TAKT_MS (10 s), and it goes on
//   after RUHIGE_PROBEN (2) probes below the limit in a row.
// - Budget: the three calls of one check share BUDGET_MS (6 min) of waiting, probes included. `--start` (the first call of the
//   check) writes a new budget to BUDGET_DATEI before it probes; each later call takes its waiting time off the rest. So a rest
//   left by an earlier or aborted check never counts for the next one. Without `--start`, a missing, unreadable or older file
//   (BUDGET_ALTER_MAX_MS) gives the call a budget of its own.
// - Budget used up: the line „Wartegrenze erreicht, starte trotzdem (CPU n %)“ and exit 0. It never turns the check red: wrong
//   options and its own errors end with a note and exit 0 too.
// - Never waits in the CI (CI set and not 0 or false) or with CHECK_OHNE_WARTEN=1: one line, no probe.
// - One line per probe (sign of life): time, CPU, time waited in this call, rest of the budget, what follows.
// The decision (nachProbe), the wait loop (warteAufRuhe), the budget (budgetFuer) and one call (ablauf) take probe, clock and
// file from outside: tests/unit/ruhig.test.ts runs them without real time.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { gesamtCpu } from './messung/last.mjs';

export const REPO = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

// The values come from E9 (Auftrag runde14-1.0.2-teil-a, decision of the Leitung after the halts of r16 and r17); the limits of
// the check's own run time are in CLAUDE.md „Grenzen und Zeitbudgets“ (Überwachung: hang after 15 min without growth while a tool
// runs).
/** CPU of the whole PC (%) from which the check waits: the halts had 98–100 % on all cores, normal work with agents stays below. */
export const GRENZE_PROZENT = 85;
/** Length of one probe: long enough to smooth single bursts, short enough for at most about 6 s more per quiet check. */
export const PROBE_MS = 2000;
/** While waiting a probe starts every 10 s: the check goes on at most about 30 s after a load ends (acceptance 8 (b)). */
export const TAKT_MS = 10_000;
/** Quiet probes in a row needed after a busy one: a single dip of a periodic foreign load (r17: python every quarter hour) is no end. */
export const RUHIGE_PROBEN = 2;
/** Waiting of one check over its three calls, probes included: the check with its own run time stays below the hang limit of 15 min. */
export const BUDGET_MS = 6 * 60_000;
/** A budget older than this belongs to no running check (a check lasts at most about 15 min, the hang limit; doubled). */
export const BUDGET_ALTER_MAX_MS = 30 * 60_000;
/** The rest of the budget between the calls of one check (npm scripts in an && chain share no environment variables). */
export const BUDGET_DATEI = path.join(REPO, '.werkstatt', 'ruhig', 'budget.json');

export const HILFE = `Aufruf: node scripts/ruhig.mjs [--start] [--vor <schritt>] [--budget <datei>]
  --start    erster Aufruf eines Prüfbefehls: neues Budget von ${BUDGET_MS / 60_000} min (ein alter Rest gilt nie)
  --vor      Name des folgenden Schritts für die Zeilen (etwa Vitest)
  --budget   andere Budgetdatei (Proben), sonst ${path.relative(REPO, BUDGET_DATEI).replace(/\\/g, '/')}
Wartet, solange die CPU des ganzen PCs bei ${GRENZE_PROZENT} % oder darüber liegt; nie in der CI oder mit CHECK_OHNE_WARTEN=1. Ausgang immer 0.`;

const runde = (x) => Math.round(x);
const sek = (ms) => Math.max(0, Math.round(ms / 1000));

// ------------------------------------------------------------------------------------------------ pure parts
/** A switch in the environment is on when it is set and not empty, 0, false or nein. */
const an = (v) => v != null && String(v).trim() !== '' && !/^(0|false|nein)$/i.test(String(v).trim());

/** Why this call never waits: 'CI', 'CHECK_OHNE_WARTEN' or null. Pure (takes the environment as an object). */
export function ohneWarten(env) {
  if (an(env.CI)) return 'CI';
  if (an(env.CHECK_OHNE_WARTEN)) return 'CHECK_OHNE_WARTEN';
  return null;
}

/** Options → { start, vor, budget, hilfe } (throws on a wrong call). */
export function parseArgs(argv) {
  const o = { start: false, vor: null, budget: null, hilfe: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const eq = a.indexOf('=');
    const [k, inline] = a.startsWith('--') && eq > 0 ? [a.slice(0, eq), a.slice(eq + 1)] : [a, null];
    const wert = () => {
      const v = inline != null ? inline : argv[++i];
      if (v == null || v === '') throw new Error(`${k} braucht einen Wert`);
      return v;
    };
    if (k === '--start') o.start = true;
    else if (k === '--vor') o.vor = wert();
    else if (k === '--budget') o.budget = wert();
    else if (k === '--hilfe' || k === '-h' || k === '--help') o.hilfe = true;
    else throw new Error(`unbekannte Option ${a}`);
  }
  return o;
}

/**
 * The budget of this call. `--start` gives a new one whatever the file says; otherwise the rest of the file when it belongs to
 * a running check (readable, not older than BUDGET_ALTER_MAX_MS, not from the future), else a new one. Pure.
 * → { restMs, angelegtMs, aufrufe, letzteCpu, neu } – `neu` names why the budget is new (null: taken from the file).
 *
 * @param {{ start: boolean, text: string | null, jetztMs: number }} s
 */
export function budgetFuer({ start, text, jetztMs }) {
  const frisch = (neu) => ({ restMs: BUDGET_MS, angelegtMs: jetztMs, aufrufe: 0, letzteCpu: null, neu });
  if (start) return frisch('start');
  if (text == null) return frisch('keine Budgetdatei');
  let b;
  try {
    b = JSON.parse(text);
  } catch {
    return frisch('Budgetdatei unlesbar');
  }
  if (!b || !Number.isFinite(b.restMs) || !Number.isFinite(b.angelegtMs)) return frisch('Budgetdatei unlesbar');
  const alter = jetztMs - b.angelegtMs;
  if (alter < 0 || alter > BUDGET_ALTER_MAX_MS) return frisch('Budget veraltet');
  return {
    restMs: Math.min(BUDGET_MS, Math.max(0, b.restMs)),
    angelegtMs: b.angelegtMs,
    aufrufe: Number.isInteger(b.aufrufe) ? b.aufrufe : 0,
    letzteCpu: Number.isFinite(b.letzteCpu) ? b.letzteCpu : null,
    neu: null,
  };
}

/**
 * The file text of a budget (budgetFuer reads it back).
 *
 * @param {{ angelegtMs: number, restMs: number, aufrufe: number, letzteCpu?: number | null, vor?: string | null }} b
 */
export function budgetText({ angelegtMs, restMs, aufrufe, letzteCpu = null, vor = null }) {
  return `${JSON.stringify({ angelegt: new Date(angelegtMs).toISOString(), angelegtMs, restMs: Math.max(0, Math.round(restMs)), aufrufe, letzteCpu: letzteCpu == null ? null : runde(letzteCpu), zuletzt: vor })}\n`;
}

/**
 * After one probe: go on, wait or stop at the budget. Pure.
 * - quiet (cpu below GRENZE_PROZENT) at the first probe of the call, or RUHIGE_PROBEN quiet probes in a row → 'weiter'
 * - otherwise, with no budget left after `vergangenMs` → 'grenze'
 * - otherwise 'warten' until the next probe is due (TAKT_MS after the start of this one), at most the rest of the budget.
 *
 * @param {{ cpu: number, erste: boolean, ruhigInFolge: number, restMs: number, vergangenMs: number, probeMs?: number }} s
 * @returns {{ aktion: 'weiter' | 'warten' | 'grenze', ruhigInFolge: number, schlafMs: number }}
 */
export function nachProbe({ cpu, erste, ruhigInFolge, restMs, vergangenMs, probeMs = PROBE_MS }) {
  const ruhig = cpu < GRENZE_PROZENT;
  const folge = ruhig ? ruhigInFolge + 1 : 0;
  if (ruhig && (erste || folge >= RUHIGE_PROBEN)) return { aktion: 'weiter', ruhigInFolge: folge, schlafMs: 0 };
  const uebrig = restMs - vergangenMs;
  if (uebrig <= 0) return { aktion: 'grenze', ruhigInFolge: folge, schlafMs: 0 };
  return { aktion: 'warten', ruhigInFolge: folge, schlafMs: Math.min(Math.max(0, TAKT_MS - probeMs), uebrig) };
}

/** The hint when the budget is used up (wording of Anf. 1). */
export const grenzeText = (cpu) => `Wartegrenze erreicht, starte trotzdem (CPU ${cpu == null ? '?' : runde(cpu)} %)`;

/**
 * One line per probe: „<name>: 14:03:12 CPU 92 % · gewartet 12 s · Rest 348 s · warte (unter 85 %: 1 von 2 Proben in Folge)“.
 *
 * @param {{ name: string, uhr: string, cpu: number, vergangenMs: number, restMs: number, aktion: string, ruhigInFolge: number }} z
 */
export function probeZeile({ name, uhr, cpu, vergangenMs, restMs, aktion, ruhigInFolge }) {
  const folgt =
    aktion === 'weiter'
      ? 'weiter'
      : aktion === 'grenze'
        ? 'Budget aufgebraucht'
        : `warte (unter ${GRENZE_PROZENT} %: ${ruhigInFolge} von ${RUHIGE_PROBEN} Proben in Folge)`;
  return `${name}: ${uhr} CPU ${runde(cpu)} % · gewartet ${sek(vergangenMs)} s · Rest ${sek(restMs)} s · ${folgt}`;
}

/**
 * Waits for quiet within `restMs`. `probe()` measures the CPU (resolves after PROBE_MS), `schlafe(ms)` waits, `jetzt()` is the
 * time in ms, `uhr()` the time of day for the lines, `beiProbe({ cpu, vergangenMs })` runs after each probe (the file). With no
 * budget left no probe starts (the hint names `letzteCpu`, the last CPU of the check), so a check waits at most BUDGET_MS plus
 * one probe. → { ergebnis: 'ruhig' | 'grenze', gewartetMs, cpu, proben }
 *
 * @param {{ probe: () => Promise<number>, schlafe: (ms: number) => Promise<unknown>, jetzt: () => number, restMs: number,
 *   letzteCpu?: number | null, name?: string, log?: (zeile: string) => unknown, uhr?: () => string,
 *   beiProbe?: (p: { cpu: number, vergangenMs: number }) => unknown }} s
 * @returns {Promise<{ ergebnis: 'ruhig' | 'grenze', gewartetMs: number, cpu: number | null, proben: number }>}
 */
export async function warteAufRuhe({ probe, schlafe, jetzt, restMs, letzteCpu = null, name = 'ruhig', log = () => {}, uhr = () => '', beiProbe = () => {} }) {
  const start = jetzt();
  let ruhigInFolge = 0;
  let proben = 0;
  let cpu = letzteCpu;
  for (;;) {
    const vorher = jetzt() - start;
    if (restMs - vorher <= 0) {
      log(`${name}: ${grenzeText(cpu)}`);
      return { ergebnis: 'grenze', gewartetMs: vorher, cpu, proben };
    }
    const t0 = jetzt();
    cpu = await probe();
    proben++;
    const vergangenMs = jetzt() - start;
    const d = nachProbe({ cpu, erste: proben === 1, ruhigInFolge, restMs, vergangenMs, probeMs: jetzt() - t0 });
    ruhigInFolge = d.ruhigInFolge;
    log(probeZeile({ name, uhr: uhr(), cpu, vergangenMs, restMs: restMs - vergangenMs, aktion: d.aktion, ruhigInFolge }));
    beiProbe({ cpu, vergangenMs });
    if (d.aktion === 'weiter') return { ergebnis: 'ruhig', gewartetMs: vergangenMs, cpu, proben };
    if (d.aktion === 'grenze') {
      log(`${name}: ${grenzeText(cpu)}`);
      return { ergebnis: 'grenze', gewartetMs: vergangenMs, cpu, proben };
    }
    await schlafe(d.schlafMs);
  }
}

/**
 * One call of the check, everything from outside: `datei` = { lies() → text | null, schreibe(text) }. Writes the new budget
 * of `--start` before the first probe, the rest after each probe and at the end. Never throws for the file.
 * → { ergebnis: 'aus' | 'ruhig' | 'grenze', grund?, gewartetMs, proben, restMs, budgetNeu }
 *
 * @param {{ optionen: { start: boolean, vor?: string | null }, env: Record<string, string | undefined>, jetztMs: number,
 *   datei: { lies: () => string | null, schreibe: (text: string) => unknown }, probe: () => Promise<number>,
 *   schlafe: (ms: number) => Promise<unknown>, jetzt: () => number, log?: (zeile: string) => unknown, uhr?: () => string }} s
 * @returns {Promise<{ ergebnis: 'aus' | 'ruhig' | 'grenze', grund?: string, gewartetMs: number, proben: number, restMs: number | null, budgetNeu: string | null }>}
 */
export async function ablauf({ optionen, env, jetztMs, datei, probe, schlafe, jetzt, log = () => {}, uhr = () => '' }) {
  const name = `ruhig vor ${optionen.vor ?? (optionen.start ? 'Start' : 'Schritt')}`;
  const grund = ohneWarten(env);
  if (grund) {
    log(`${name}: kein Warten (${grund})`);
    return { ergebnis: 'aus', grund, gewartetMs: 0, proben: 0, restMs: null, budgetNeu: null };
  }
  let text = null;
  if (!optionen.start) {
    try {
      text = datei.lies();
    } catch {
      text = null;
    }
  }
  const b = budgetFuer({ start: optionen.start, text, jetztMs });
  if (b.neu && b.neu !== 'start') log(`${name}: ${b.neu}, eigenes Budget ${sek(BUDGET_MS)} s`);
  let schreibfehler = false;
  const schreibe = (restMs, letzteCpu) => {
    try {
      datei.schreibe(budgetText({ angelegtMs: b.angelegtMs, restMs, aufrufe: b.aufrufe + 1, letzteCpu, vor: optionen.vor }));
    } catch (e) {
      if (!schreibfehler) log(`${name}: Budgetdatei nicht geschrieben (${String((e && e.message) || e).split(/\r?\n/)[0]})`);
      schreibfehler = true;
    }
  };
  if (optionen.start) schreibe(b.restMs, null);
  const r = await warteAufRuhe({
    probe,
    schlafe,
    jetzt,
    restMs: b.restMs,
    letzteCpu: b.letzteCpu,
    name,
    log,
    uhr,
    beiProbe: ({ cpu, vergangenMs }) => schreibe(b.restMs - vergangenMs, cpu),
  });
  const restMs = Math.max(0, b.restMs - r.gewartetMs);
  schreibe(restMs, r.cpu);
  return { ergebnis: r.ergebnis, gewartetMs: r.gewartetMs, proben: r.proben, restMs, budgetNeu: b.neu };
}

// ------------------------------------------------------------------------------------------------ real probe and run
const schlafe = (ms) => new Promise((ok) => setTimeout(ok, ms));

/**
 * CPU of the whole PC in % over `dauerMs` (busy ÷ all processor time of all cores between two readings of os.cpus()).
 *
 * @param {{ dauerMs?: number, lies?: () => { times: { user: number, nice: number, sys: number, irq: number, idle: number } }[],
 *   warte?: (ms: number) => Promise<unknown> }} [o]
 */
export async function cpuProbe({ dauerMs = PROBE_MS, lies = os.cpus, warte = schlafe } = {}) {
  const vorher = lies();
  await warte(dauerMs);
  return gesamtCpu(vorher, lies());
}

/** The budget file on disk: read (null when missing), write (with its folder). */
export function dateiAuf(pfad) {
  return {
    lies: () => (fs.existsSync(pfad) ? fs.readFileSync(pfad, 'utf8') : null),
    schreibe: (text) => {
      fs.mkdirSync(path.dirname(pfad), { recursive: true });
      fs.writeFileSync(pfad, text);
    },
  };
}

async function main(argv) {
  let optionen;
  try {
    optionen = parseArgs(argv);
  } catch (e) {
    console.log(`ruhig: ${e.message} – starte ohne Warten\n${HILFE}`);
    return 0;
  }
  if (optionen.hilfe) {
    console.log(HILFE);
    return 0;
  }
  try {
    await ablauf({
      optionen,
      env: process.env,
      jetztMs: Date.now(),
      datei: dateiAuf(optionen.budget ? path.resolve(optionen.budget) : BUDGET_DATEI),
      probe: () => cpuProbe(),
      schlafe,
      jetzt: () => performance.now(),
      log: (zeile) => console.log(zeile),
      uhr: () => new Date().toTimeString().slice(0, 8),
    });
  } catch (e) {
    console.log(`ruhig: Fehler (${String((e && e.message) || e).split(/\r?\n/)[0]}) – starte ohne weiteres Warten`);
  }
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    () => {
      process.exitCode = 0;
    },
  );
}
