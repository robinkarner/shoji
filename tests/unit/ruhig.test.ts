// r14-h1 (Auftrag runde14-1.0.2-teil-a, Paket H1, Anf. 4; E9): scripts/ruhig.mjs lets `npm run check` wait for a quiet PC before
// its start and before Vitest and Jest. The decision, the wait loop, the budget over the three calls and one call run here with a
// fake clock, scripted probes and a budget file in memory – no real time. Two CLI cases (CI, CHECK_OHNE_WARTEN) start the script
// for real: they never probe, so they take no 2 s.

// TypeScript 6 no longer includes @types/node by itself (types: []); the CLI cases use node:child_process, node:fs and node:os.
/// <reference types="node" />

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  ablauf,
  BUDGET_ALTER_MAX_MS,
  BUDGET_MS,
  budgetFuer,
  budgetText,
  cpuProbe,
  GRENZE_PROZENT,
  grenzeText,
  nachProbe,
  ohneWarten,
  parseArgs,
  PROBE_MS,
  REPO,
  RUHIGE_PROBEN,
  TAKT_MS,
  warteAufRuhe,
} from '../../scripts/ruhig.mjs';
import { ohneWorkerUmgebung } from './workerUmgebung';

ohneWorkerUmgebung();

const T0 = Date.parse('2026-11-19T15:00:00.000Z');

/**
 * A fake clock and probe: `probe()` takes PROBE_MS and returns the CPU of `last(t)` at the start of the probe (t in ms since the
 * start of the clock); `schlafe` moves the time. `stand` counts probes and keeps every sleep.
 */
function uhr(last: (t: number) => number) {
  let t = 0;
  const stand = { proben: 0, schlaefe: [] as number[] };
  return {
    stand,
    jetzt: () => t,
    probe: async () => {
      const cpu = last(t);
      t += PROBE_MS;
      stand.proben++;
      return cpu;
    },
    schlafe: async (ms: number) => {
      stand.schlaefe.push(ms);
      t += ms;
    },
  };
}

/** The budget file in memory, shared by the calls of one check. */
function speicher(text: string | null = null) {
  const d = { text, schreibt: 0 };
  return { d, datei: { lies: () => d.text, schreibe: (s: string) => ((d.text = s), d.schreibt++) } };
}

/** The three calls of `npm run check` in its order on one clock and one file: before the start, before Vitest, before Jest. */
async function pruefbefehl(last: (t: number) => number, { env = {}, datei = speicher().datei }: { env?: Record<string, string | undefined>; datei?: ReturnType<typeof speicher>['datei'] } = {}) {
  const c = uhr(last);
  const zeilen: string[] = [];
  const aufrufe = [];
  for (const optionen of [{ start: true, vor: 'Start' }, { start: false, vor: 'Vitest' }, { start: false, vor: 'Jest' }]) {
    aufrufe.push(await ablauf({ optionen, env, jetztMs: T0 + c.jetzt(), datei, probe: c.probe, schlafe: c.schlafe, jetzt: c.jetzt, log: (z: string) => zeilen.push(z) }));
  }
  return { c, zeilen, aufrufe, gewartetMs: aufrufe.reduce((s, a) => s + a.gewartetMs, 0) };
}

describe('the decision after a probe (pure)', () => {
  const basis = { erste: false, ruhigInFolge: 0, restMs: BUDGET_MS, vergangenMs: PROBE_MS, probeMs: PROBE_MS };

  it('keeps the values of E9: 85 %, 2 s, 10 s, two probes, 6 min', () => {
    expect([GRENZE_PROZENT, PROBE_MS, TAKT_MS, RUHIGE_PROBEN, BUDGET_MS]).toEqual([85, 2000, 10_000, 2, 360_000]);
  });

  it('goes on at once when the first probe is below 85 %; 85 % itself is busy', () => {
    expect(nachProbe({ ...basis, cpu: 84.9, erste: true })).toEqual({ aktion: 'weiter', ruhigInFolge: 1, schlafMs: 0 });
    expect(nachProbe({ ...basis, cpu: 85, erste: true })).toEqual({ aktion: 'warten', ruhigInFolge: 0, schlafMs: TAKT_MS - PROBE_MS });
  });

  it('after a busy probe needs two quiet probes in a row; a busy one in between starts the count again', () => {
    expect(nachProbe({ ...basis, cpu: 40, ruhigInFolge: 0 })).toMatchObject({ aktion: 'warten', ruhigInFolge: 1 });
    expect(nachProbe({ ...basis, cpu: 40, ruhigInFolge: 1 })).toMatchObject({ aktion: 'weiter', ruhigInFolge: 2 });
    expect(nachProbe({ ...basis, cpu: 97, ruhigInFolge: 1 })).toMatchObject({ aktion: 'warten', ruhigInFolge: 0 });
  });

  it('starts the next probe 10 s after the start of this one, never past the rest of the budget', () => {
    expect(nachProbe({ ...basis, cpu: 99, probeMs: 2600 }).schlafMs).toBe(7400);
    expect(nachProbe({ ...basis, cpu: 99, restMs: 5000, vergangenMs: 2000 }).schlafMs).toBe(3000);
    expect(nachProbe({ ...basis, cpu: 99, restMs: 5000, vergangenMs: 5000 })).toEqual({ aktion: 'grenze', ruhigInFolge: 0, schlafMs: 0 });
    // a quiet probe in waiting still counts towards two in a row when the budget is used up: the limit wins
    expect(nachProbe({ ...basis, cpu: 10, restMs: 4000, vergangenMs: 4000 })).toMatchObject({ aktion: 'grenze', ruhigInFolge: 1 });
  });
});

describe('waiting within one call (fake clock)', () => {
  it('quiet: one probe of 2 s, then on', async () => {
    const c = uhr(() => 12);
    const zeilen: string[] = [];
    const r = await warteAufRuhe({ probe: c.probe, schlafe: c.schlafe, jetzt: c.jetzt, restMs: BUDGET_MS, name: 'ruhig vor Vitest', log: (z: string) => zeilen.push(z), uhr: () => '15:00:02' });
    expect(r).toEqual({ ergebnis: 'ruhig', gewartetMs: PROBE_MS, cpu: 12, proben: 1 });
    expect(zeilen).toEqual(['ruhig vor Vitest: 15:00:02 CPU 12 % · gewartet 2 s · Rest 358 s · weiter']);
  });

  it('busy: a probe every 10 s, one line each, on after two quiet probes in a row', async () => {
    const folge = [95, 50, 95, 40, 30];
    const c = uhr((t) => folge[Math.round(t / TAKT_MS)]);
    const zeilen: string[] = [];
    const r = await warteAufRuhe({ probe: c.probe, schlafe: c.schlafe, jetzt: c.jetzt, restMs: BUDGET_MS, log: (z: string) => zeilen.push(z) });
    expect(r).toEqual({ ergebnis: 'ruhig', gewartetMs: 4 * TAKT_MS + PROBE_MS, cpu: 30, proben: 5 });
    expect(c.stand.schlaefe).toEqual([8000, 8000, 8000, 8000]);
    expect(zeilen).toHaveLength(5);
    expect(zeilen[0]).toContain('CPU 95 % · gewartet 2 s · Rest 358 s · warte (unter 85 %: 0 von 2 Proben in Folge)');
    expect(zeilen[3]).toContain('warte (unter 85 %: 1 von 2 Proben in Folge)');
    expect(zeilen[4]).toMatch(/CPU 30 % · gewartet 42 s · Rest 318 s · weiter$/);
  });

  it('a load that ends: on at most 30 s later (acceptance 8 (b))', async () => {
    for (const ende of [15_000, 21_500, 60_000, 61_900, 62_100]) {
      const c = uhr((t) => (t < ende ? 100 : 5));
      const r = await warteAufRuhe({ probe: c.probe, schlafe: c.schlafe, jetzt: c.jetzt, restMs: BUDGET_MS });
      expect(r.ergebnis).toBe('ruhig');
      expect(r.gewartetMs - ende, `Last bis ${ende} ms`).toBeLessThanOrEqual(30_000);
    }
  });

  it('a lasting load: stops at the budget with at most one probe more and names the CPU', async () => {
    const c = uhr(() => 100);
    const zeilen: string[] = [];
    const r = await warteAufRuhe({ probe: c.probe, schlafe: c.schlafe, jetzt: c.jetzt, restMs: BUDGET_MS, name: 'ruhig vor Start', log: (z: string) => zeilen.push(z) });
    expect(r.ergebnis).toBe('grenze');
    expect(r.gewartetMs).toBeGreaterThanOrEqual(BUDGET_MS);
    expect(r.gewartetMs).toBeLessThanOrEqual(BUDGET_MS + PROBE_MS);
    expect(zeilen.at(-1)).toBe('ruhig vor Start: Wartegrenze erreicht, starte trotzdem (CPU 100 %)');
    expect(grenzeText(null)).toBe('Wartegrenze erreicht, starte trotzdem (CPU ? %)');
  });

  it('no budget left: no probe, the hint with the last CPU of the check', async () => {
    const c = uhr(() => 100);
    const zeilen: string[] = [];
    const r = await warteAufRuhe({ probe: c.probe, schlafe: c.schlafe, jetzt: c.jetzt, restMs: 0, letzteCpu: 97.4, log: (z: string) => zeilen.push(z) });
    expect(r).toEqual({ ergebnis: 'grenze', gewartetMs: 0, cpu: 97.4, proben: 0 });
    expect(zeilen).toEqual(['ruhig: Wartegrenze erreicht, starte trotzdem (CPU 97 %)']);
  });
});

describe('the budget over the three calls of a check', () => {
  it('quiet: three probes, 6 s in all', async () => {
    const p = await pruefbefehl(() => 20);
    expect(p.aufrufe.map((a) => a.ergebnis)).toEqual(['ruhig', 'ruhig', 'ruhig']);
    expect(p.gewartetMs).toBe(3 * PROBE_MS);
    expect(p.zeilen.map((z) => z.split(':')[0])).toEqual(['ruhig vor Start', 'ruhig vor Vitest', 'ruhig vor Jest']);
  });

  it('a lasting load: 6 min in all plus at most one probe, then the later calls start at once (acceptance 8 (c))', async () => {
    const p = await pruefbefehl(() => 100);
    expect(p.aufrufe.map((a) => a.ergebnis)).toEqual(['grenze', 'grenze', 'grenze']);
    expect(p.gewartetMs).toBeLessThanOrEqual(BUDGET_MS + PROBE_MS);
    expect(p.aufrufe.slice(1).map((a) => [a.proben, a.gewartetMs])).toEqual([[0, 0], [0, 0]]);
    expect(p.zeilen.filter((z) => z.includes('Wartegrenze erreicht, starte trotzdem (CPU 100 %)'))).toHaveLength(3);
  });

  it('each later call takes its wait off the rest: 100 s before the start leave 260 s for Vitest and Jest together', async () => {
    // busy until 100 s, quiet for two probes (100 s and 110 s), busy again from 112 s on (the second call) and never quiet again
    const p = await pruefbefehl((t) => (t < 100_000 || t >= 112_000 ? 99 : 10));
    const [start, vitest, jest] = p.aufrufe;
    expect(start).toMatchObject({ ergebnis: 'ruhig', gewartetMs: 112_000, restMs: BUDGET_MS - 112_000 });
    expect(vitest).toMatchObject({ ergebnis: 'grenze', restMs: 0 });
    expect(vitest.gewartetMs).toBeLessThanOrEqual(BUDGET_MS - 112_000 + PROBE_MS);
    expect(jest).toMatchObject({ ergebnis: 'grenze', gewartetMs: 0, proben: 0 });
    expect(p.gewartetMs).toBeLessThanOrEqual(BUDGET_MS + PROBE_MS);
  });

  it('a rest of an earlier or aborted check never counts: --start always gives a new budget', async () => {
    const alt = budgetText({ angelegtMs: T0 - 60_000, restMs: 0, aufrufe: 2, letzteCpu: 100 });
    const { d, datei } = speicher(alt);
    const p = await pruefbefehl(() => 20, { datei });
    expect(p.aufrufe[0]).toMatchObject({ ergebnis: 'ruhig', budgetNeu: 'start', proben: 1 });
    expect(JSON.parse(d.text ?? '')).toMatchObject({ angelegtMs: T0, aufrufe: 3, zuletzt: 'Jest', restMs: BUDGET_MS - 3 * PROBE_MS });
    expect(budgetFuer({ start: true, text: alt, jetztMs: T0 })).toMatchObject({ restMs: BUDGET_MS, angelegtMs: T0, neu: 'start' });
  });

  it('--start writes the new budget before its first probe, so an abort while waiting leaves no old rest', async () => {
    const { d, datei } = speicher(budgetText({ angelegtMs: T0 - 60_000, restMs: 0, aufrufe: 2 }));
    let gesehen: string | null = null;
    await ablauf({ optionen: { start: true, vor: 'Start' }, env: {}, jetztMs: T0, datei, probe: async () => ((gesehen = d.text), 10), schlafe: async () => {}, jetzt: () => 0 });
    expect(JSON.parse(gesehen ?? '')).toMatchObject({ angelegtMs: T0, restMs: BUDGET_MS, aufrufe: 1 });
  });

  it('without --start: the rest of a running check; a missing, unreadable, old or future file gives a budget of its own', () => {
    const laufend = budgetText({ angelegtMs: T0, restMs: 200_000, aufrufe: 1, letzteCpu: 91.6 });
    expect(budgetFuer({ start: false, text: laufend, jetztMs: T0 + 5 * 60_000 })).toEqual({ restMs: 200_000, angelegtMs: T0, aufrufe: 1, letzteCpu: 92, neu: null });
    expect(budgetFuer({ start: false, text: null, jetztMs: T0 }).neu).toBe('keine Budgetdatei');
    expect(budgetFuer({ start: false, text: '{kaputt', jetztMs: T0 }).neu).toBe('Budgetdatei unlesbar');
    expect(budgetFuer({ start: false, text: '{"restMs":"x"}', jetztMs: T0 }).neu).toBe('Budgetdatei unlesbar');
    expect(budgetFuer({ start: false, text: laufend, jetztMs: T0 + BUDGET_ALTER_MAX_MS + 1 })).toMatchObject({ restMs: BUDGET_MS, neu: 'Budget veraltet' });
    expect(budgetFuer({ start: false, text: laufend, jetztMs: T0 - 1 }).neu).toBe('Budget veraltet');
    // a rest is never more than the budget, never below 0
    expect(budgetFuer({ start: false, text: budgetText({ angelegtMs: T0, restMs: 9e9, aufrufe: 1 }), jetztMs: T0 }).restMs).toBe(BUDGET_MS);
  });

  it('a file that cannot be written: one note, the call still waits and ends', async () => {
    const zeilen: string[] = [];
    const datei = { lies: () => null, schreibe: () => { throw new Error('EACCES: permission denied'); } };
    const r = await ablauf({ optionen: { start: true, vor: 'Start' }, env: {}, jetztMs: T0, datei, probe: async () => 10, schlafe: async () => {}, jetzt: () => 0, log: (z: string) => zeilen.push(z) });
    expect(r.ergebnis).toBe('ruhig');
    expect(zeilen.filter((z) => z.includes('Budgetdatei nicht geschrieben (EACCES: permission denied)'))).toHaveLength(1);
  });
});

describe('never waits in the CI or with CHECK_OHNE_WARTEN', () => {
  it('reads the switches from the given environment only', () => {
    expect(ohneWarten({ CI: 'true' })).toBe('CI');
    expect(ohneWarten({ CI: '1' })).toBe('CI');
    expect(ohneWarten({ CHECK_OHNE_WARTEN: '1' })).toBe('CHECK_OHNE_WARTEN');
    for (const aus of [{}, { CI: '' }, { CI: 'false' }, { CI: '0' }, { CHECK_OHNE_WARTEN: '0' }, { CHECK_OHNE_WARTEN: ' ' }]) expect(ohneWarten(aus), JSON.stringify(aus)).toBeNull();
  });

  it('0 s, no probe, no file under a lasting load (acceptance 8 (e))', async () => {
    for (const env of [{ CI: 'true' }, { CHECK_OHNE_WARTEN: '1' }]) {
      const { d, datei } = speicher();
      const p = await pruefbefehl(() => 100, { env, datei });
      expect(p.gewartetMs).toBe(0);
      expect(p.c.stand.proben).toBe(0);
      expect(d.schreibt).toBe(0);
      expect(p.zeilen).toEqual(['Start', 'Vitest', 'Jest'].map((s) => `ruhig vor ${s}: kein Warten (${Object.keys(env)[0]})`));
    }
  });

  it('the script itself: exit 0 and one line, without a probe and without the budget file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ruhig-'));
    try {
      const budget = join(dir, 'budget.json');
      const env = { ...process.env, CHECK_OHNE_WARTEN: undefined };
      for (const [name, wert] of [['CI', 'true'], ['CHECK_OHNE_WARTEN', '1']]) {
        const r = spawnSync(process.execPath, ['scripts/ruhig.mjs', '--start', '--vor', 'Vitest', '--budget', budget], { cwd: REPO, env: { ...env, [name]: wert }, encoding: 'utf8' });
        expect(r.status).toBe(0);
        expect(r.stdout.trim()).toBe(`ruhig vor Vitest: kein Warten (${name})`);
      }
      expect(existsSync(budget)).toBe(false);
      // a wrong option never turns the check red
      const falsch = spawnSync(process.execPath, ['scripts/ruhig.mjs', '--foo'], { cwd: REPO, env: { ...env, CI: 'true' }, encoding: 'utf8' });
      expect(falsch.status).toBe(0);
      expect(falsch.stdout).toContain('ruhig: unbekannte Option --foo – starte ohne Warten');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('options and the probe', () => {
  it('takes --start, --vor, --budget (also with =) and refuses the rest', () => {
    expect(parseArgs([])).toEqual({ start: false, vor: null, budget: null, hilfe: false });
    expect(parseArgs(['--start', '--vor', 'Vitest', '--budget=x.json'])).toEqual({ start: true, vor: 'Vitest', budget: 'x.json', hilfe: false });
    expect(parseArgs(['--hilfe']).hilfe).toBe(true);
    expect(() => parseArgs(['--vor'])).toThrow(/--vor braucht einen Wert/);
    expect(() => parseArgs(['--foo'])).toThrow(/unbekannte Option --foo/);
  });

  it('measures the whole PC from two readings of os.cpus() over the probe time', async () => {
    const lesungen = [
      [{ times: { user: 0, nice: 0, sys: 0, irq: 0, idle: 0 } }, { times: { user: 0, nice: 0, sys: 0, irq: 0, idle: 0 } }],
      [{ times: { user: 1800, nice: 0, sys: 100, irq: 0, idle: 100 } }, { times: { user: 1000, nice: 0, sys: 0, irq: 0, idle: 1000 } }],
    ];
    const gewartet: number[] = [];
    const cpu = await cpuProbe({ lies: () => lesungen.shift() ?? [], warte: async (ms: number) => void gewartet.push(ms) });
    expect(cpu).toBe(72.5); // (1900 + 1000) busy of 4000
    expect(gewartet).toEqual([PROBE_MS]);
  });
});
