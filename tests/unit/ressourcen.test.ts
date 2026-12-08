// Extra reserve for big foreign processes (lesson of 2026-11-06, docs/nachweise/runde13/los-h/NACHARBEIT-abnahme.md): the
// whole suite started at 17.6 GB free with 6 runs, DAZ Studio then grew from 8.6 to 13 GB and the commit ran full twice.
// scripts/ressourcen.mjs keeps half the private memory of every foreign process above 3 GB free on top of the reserve, for
// Playwright, Jest and Vitest, on Windows outside the CI only, and Playwright starts at most 4 runs while such a process
// runs; a failed query means no extra reserve, no limit and a note.
// r14-h1 (Anf. 5): every case runs without JEST_WORKERS, VITEST_WORKERS, PW_WORKERS and CI of the shell (workerUmgebung.ts);
// `override: undefined` below means „no override in the environment“, the last describe block sets the variables itself.

import { describe, expect, it, vi } from 'vitest';

import {
  FOREIGN_MAX_RUNS,
  foreignReserve,
  formulaFreeBytes,
  freeMemoryBytes,
  jestWorkers,
  LOAD_WAIT_MAX_MS,
  loadBound,
  loadFromWriter,
  loadWaitLeft,
  measureForeignReserve,
  measureLoad,
  mustWaitForLoad,
  parseFreeMemory,
  parseProcessLines,
  surelyOverLimit,
  vitestWorkers,
  waitForFloor,
  waitForLoad,
  workersFor,
} from '../../scripts/ressourcen.mjs';
import { ohneWorkerUmgebung } from './workerUmgebung';

ohneWorkerUmgebung();

const GB = 1024 ** 3;
const proc = (name: string, gb: number, pid = 100) => ({ name, pid, bytes: gb * GB });

describe('foreignReserve (pure)', () => {
  it('keeps half the private memory of every foreign process above 3 GB, rounded up to 0.1 GB', () => {
    expect(foreignReserve([proc('DAZStudio', 8.6)])).toEqual({ reserveGB: 4.3, big: [{ name: 'DAZStudio', pid: 100, privateGB: 8.6 }] });
    const two = foreignReserve([proc('qemu-system-x86_64', 4, 2), proc('DAZStudio', 13.1, 1)]);
    expect(two.reserveGB).toBe(8.6); // (13.1 + 4) / 2 = 8.55 → 8.6
    expect(two.big.map((p: { name: string }) => p.name)).toEqual(['DAZStudio', 'qemu-system-x86_64']); // largest first
  });

  it('ignores small processes, the run’s own (node, chrome, claude in any case, with .exe) and the own pid', () => {
    const r = foreignReserve([proc('Code', 3), proc('node', 9), proc('Chrome.exe', 5), proc('Claude', 4), proc('powershell', 4, 42)], { ownPid: 42 });
    expect(r).toEqual({ reserveGB: 0, big: [] }); // exactly 3 GB is not above the threshold
  });
});

describe('measureForeignReserve', () => {
  const daz = () => 'DAZStudio\t30548\t9234179686\r\nnode\t1\t9999999999\r\n';

  it('queries only on Windows outside the CI', () => {
    let calls = 0;
    const query = () => (calls++, daz());
    expect(measureForeignReserve({ platform: 'linux', ci: false, query }).reserveGB).toBe(0);
    expect(measureForeignReserve({ platform: 'win32', ci: true, query }).reserveGB).toBe(0);
    expect(calls).toBe(0);
    const r = measureForeignReserve({ platform: 'win32', ci: false, query });
    expect(calls).toBe(1);
    expect(r.reserveGB).toBe(4.3);
    expect(r.note).toBe('Zusatzreserve 4,3 GB für DAZStudio (8,6 GB privat)');
  });

  it('goes on without extra reserve and says so when the query fails', () => {
    const r = measureForeignReserve({ platform: 'win32', ci: false, query: () => { throw Object.assign(new Error('spawnSync powershell ETIMEDOUT'), { code: 'ETIMEDOUT' }); } });
    expect(r.reserveGB).toBe(0);
    expect(r.note).toMatch(/keine Zusatzreserve für fremde Programme: Abfrage der Prozesse gescheitert \(über 3 s\)/);
    expect(measureForeignReserve({ platform: 'win32', ci: false, query: () => '' })).toEqual({ reserveGB: 0, big: [], note: null });
  });

  it('parses only well-formed lines', () => {
    expect(parseProcessLines('DAZ Studio\t7\t5000000000\nkaputt\n\nx\ty\tz')).toEqual([{ name: 'DAZ Studio', pid: 7, bytes: 5e9 }]);
  });
});

describe('worker formulas with the extra reserve', () => {
  const daz = { reserveGB: 4.3, big: [{ name: 'DAZStudio', pid: 1, privateGB: 8.6 }], note: 'Zusatzreserve 4,3 GB für DAZStudio (8,6 GB privat)' };

  it('Playwright: beside a big foreign process at most 4 runs, and the start line names reserve and limit', () => {
    const at17 = workersFor({ freeGB: 17.6, cores: 20, ci: false, foreign: daz });
    expect(at17.workers).toBe(4); // the run of 2026-11-06: the reserve alone gave 7, capped at the measured 6 – now 4 (Robin N234)
    expect(at17.reason).toBe('frei 17,6 GB, 20 Kerne: min(10, (17,6 − 4 − 4,3) / 1,3 = 7, gemessen höchstens 6, neben großen fremden Programmen höchstens 4); Zusatzreserve 4,3 GB für DAZStudio (8,6 GB privat)');
    expect(FOREIGN_MAX_RUNS).toBe(4);
    expect(workersFor({ freeGB: 9.5, cores: 20, ci: false, foreign: daz }).workers).toBe(1); // (9.5 − 4 − 4.3) / 1.3 = 0.9 → at least 1
    expect(workersFor({ freeGB: 15, cores: 20, ci: false }).workers).toBe(6);
    // without a big foreign process the start line stays as before
    expect(workersFor({ freeGB: 17.6, cores: 20, ci: false }).reason).toBe('frei 17,6 GB, 20 Kerne: min(10, (17,6 − 4) / 1,3 = 10, gemessen höchstens 6)');
  });

  it('Playwright: a failed query sets no limit; the CI never queries; against the dev server both limits hold', () => {
    const failed = { reserveGB: 0, big: [], note: 'keine Zusatzreserve für fremde Programme: Abfrage der Prozesse gescheitert (über 3 s)' };
    expect(workersFor({ freeGB: 17.6, cores: 20, ci: false, foreign: failed }).workers).toBe(6);
    expect(workersFor({ freeGB: 17.6, cores: 20, ci: false, target: 'dev' }).workers).toBe(4);
    expect(workersFor({ freeGB: 17.6, cores: 20, ci: false, target: 'dev', foreign: daz }).workers).toBe(4); // DEV_SERVER_MAX and FOREIGN_MAX_RUNS are both 4
    expect(workersFor({ freeGB: 12.6, cores: 20, ci: false, foreign: daz }).workers).toBe(3); // the memory formula still wins below the limit: (12.6 − 4 − 4.3) / 1.3 = 3.3
    // in the CI measureForeignReserve gives no process, so the CI keeps all cores (here 4 runs at 2 + 2 GB)
    expect(workersFor({ freeGB: 8, cores: 4, ci: true, foreign: measureForeignReserve({ platform: 'win32', ci: true }) }).workers).toBe(4);
  });

  it('Jest and Vitest: the same reserve, at least one worker', () => {
    const jest = jestWorkers({ freeGB: 10, cores: 20, ci: false, override: undefined, foreign: daz });
    expect(jest.workers).toBe(3); // (10 − 4 − 4.3) / 0.5 = 3.4
    expect(jest.reason).toContain('(10 − 4 − 4,3) / 0,5 = 3); Zusatzreserve 4,3 GB für DAZStudio');
    expect(vitestWorkers({ freeGB: 10, cores: 20, ci: false, override: undefined, foreign: daz }).workers).toBe(5); // 1.7 / 0.3
    expect(vitestWorkers({ freeGB: 6, cores: 20, ci: false, override: undefined, foreign: daz }).workers).toBe(1);
    // with freeGB given and no foreign, nothing is queried and nothing is added
    expect(jestWorkers({ freeGB: 10, cores: 20, ci: false, override: undefined }).workers).toBe(10);
    expect(vitestWorkers({ freeGB: 10, cores: 20, ci: false, override: '4', foreign: daz })).toEqual({ workers: 4, reason: 'VITEST_WORKERS=4' });
  });
});

// r13-t3 Anf. 8 (Robin N137/N139): with the 16 GB page file the commit limit is 47.8 GB, so the formulas take the smaller of
// free physical and free commit memory; freeCommitBytes stays the crash wall (L-25).
describe('free memory of the formulas: min(free physical, free commit)', () => {
  const none = { reserveGB: 0, big: [], note: null };
  const kb = (gb: number) => String(Math.round((gb * GB) / 1024));
  const query = (physGB: number, commitGB: number) => () => `${kb(physGB)} ${kb(commitGB)}\r\n`;

  it('takes free physical when it is smaller than free commit, else free commit as before', () => {
    expect(formulaFreeBytes({ physicalBytes: 4 * GB, commitBytes: 20 * GB })).toBe(4 * GB);
    expect(formulaFreeBytes({ physicalBytes: 20 * GB, commitBytes: 9 * GB })).toBe(9 * GB);
    expect(formulaFreeBytes({ physicalBytes: null, commitBytes: 9 * GB })).toBe(9 * GB); // a missing value is left out
    expect(formulaFreeBytes({ physicalBytes: 0, commitBytes: Number.NaN })).toBeNull();
    expect(parseFreeMemory('20946392 30915204')).toEqual({ physicalBytes: 20946392 * 1024, commitBytes: 30915204 * 1024 });
    expect(parseFreeMemory('kaputt')).toEqual({ physicalBytes: null, commitBytes: null });
  });

  it('measures both in one query on Windows and falls back to os.freemem elsewhere or when the query fails', () => {
    expect(freeMemoryBytes({ platform: 'win32', query: query(4, 20) })).toBe(Number(kb(4)) * 1024);
    expect(freeMemoryBytes({ platform: 'win32', query: query(20, 9) })).toBe(Number(kb(9)) * 1024);
    let calls = 0;
    expect(freeMemoryBytes({ platform: 'linux', query: () => (calls++, '1 1') })).toBeGreaterThan(0);
    expect(calls).toBe(0);
    expect(freeMemoryBytes({ platform: 'win32', query: () => { throw new Error('ETIMEDOUT'); } })).toBeGreaterThan(0);
  });

  it('the formulas count free physical: Jest, Vitest and the free memory waitForFloor hands to test-web.mjs', () => {
    const phys = () => freeMemoryBytes({ platform: 'win32', query: query(6, 29.5) });
    const commit = () => freeMemoryBytes({ platform: 'win32', query: query(29.5, 29.5) });
    // with physical 6 GB below commit 29.5 GB the formula computes with 6 GB
    expect(vitestWorkers({ cores: 20, ci: false, override: undefined, foreign: none, free: phys })).toEqual({ workers: 6, reason: 'frei 6 GB, 20 Kerne: min(10, (6 − 4) / 0,3 = 6)' });
    expect(jestWorkers({ cores: 20, ci: false, override: undefined, foreign: none, free: phys }).workers).toBe(4); // (6 − 4) / 0.5
    // otherwise unchanged: free commit as before
    expect(vitestWorkers({ cores: 20, ci: false, override: undefined, foreign: none, free: commit }).workers).toBe(10);
    expect(waitForFloor({ free: phys, log: () => {} })).toBe(6);
    expect(waitForFloor({ free: commit, log: () => {} })).toBe(29.5);
    expect(workersFor({ freeGB: waitForFloor({ free: phys, log: () => {} }), cores: 20, ci: false }).workers).toBe(1); // (6 − 4) / 1.3
    expect(workersFor({ freeGB: waitForFloor({ free: commit, log: () => {} }), cores: 20, ci: false }).workers).toBe(6);
  });
});

// r14-pr2 (Auftrag runde14-1.1-marke-1 Paket PR2 Anf. 1 and 5 (a); plan M2, Robin N225/N227): the load bound
// ⌊cores × (1 − load) / 1.4⌋ only lowers the count, a big run waits from 85 % for at most 5 min, a targeted run and the CI never.
describe('CPU load (M2)', () => {
  const quiet = (percent: number) => ({ percent, source: 'Probe 1 s' });

  it('the load bound at 0, 50, 85 and 100 % for 4, 8 and 20 cores', () => {
    expect([0, 50, 85, 100].map((p) => loadBound(20, p))).toEqual([14, 7, 2, 0]);
    expect([0, 50, 85, 100].map((p) => loadBound(8, p))).toEqual([5, 2, 0, 0]);
    expect([0, 50, 85, 100].map((p) => loadBound(4, p))).toEqual([2, 1, 0, 0]);
    // never below 0, a load over 100 or below 0 counts as 100 or 0
    expect(loadBound(20, 130)).toBe(0);
    expect(loadBound(20, -5)).toBe(14);
  });

  it('without load the same count as before, on 4, 8 and 20 cores (grobes Kriterium (a))', () => {
    for (const cores of [4, 8, 20]) {
      for (const freeGB of [5, 9.3, 12, 20.6, 40]) {
        const before = workersFor({ freeGB, cores, ci: false });
        expect(workersFor({ freeGB, cores, ci: false, load: quiet(0) }).workers).toBe(before.workers);
      }
    }
  });

  it('the count under load: lower, never above 6, at least one run', () => {
    const at = (cores: number, percent: number, freeGB = 20) => workersFor({ freeGB, cores, ci: false, load: quiet(percent) }).workers;
    expect([0, 50, 85, 100].map((p) => at(20, p))).toEqual([6, 6, 2, 1]);
    expect([0, 50, 85, 100].map((p) => at(8, p))).toEqual([4, 2, 1, 1]);
    expect([0, 50, 85, 100].map((p) => at(4, p))).toEqual([2, 1, 1, 1]);
    // many cores and much memory: still at most MEASURED_MAX
    expect(at(64, 0, 60)).toBe(6);
    // the start line names the bound (scripts/messung/lastfaktor.cjs reads it)
    expect(workersFor({ freeGB: 17.6, cores: 20, ci: false, load: { percent: 88, source: 'Probe 3 × 1 s' } }).reason).toBe(
      'frei 17,6 GB, 20 Kerne: min(10, (17,6 − 4) / 1,3 = 10, Last 88 % (Probe 3 × 1 s): 20 × 0,12 / 1,4 = 1, gemessen höchstens 6)',
    );
  });

  it('the CI is unchanged: no load bound, all cores', () => {
    const before = workersFor({ freeGB: 8, cores: 4, ci: true });
    const loaded = workersFor({ freeGB: 8, cores: 4, ci: true, load: quiet(100) });
    expect(loaded).toEqual(before);
    expect(loaded.workers).toBe(4);
  });

  it('only a big run of a waiting mode waits, from 85 %, never in the CI', () => {
    const big = { cases: 13, workers: 6, percent: 85 };
    expect(mustWaitForLoad({ mode: 'alle', ...big })).toBe(true);
    expect(mustWaitForLoad({ mode: 'abschluss', ...big })).toBe(true);
    expect(mustWaitForLoad({ mode: 'betroffen', ...big })).toBe(true);
    expect(mustWaitForLoad({ mode: 'gezielt', ...big, cases: 2000 })).toBe(false); // a targeted run never waits
    expect(mustWaitForLoad({ mode: 'rot', ...big })).toBe(false);
    expect(mustWaitForLoad({ mode: 'alle', ...big, cases: 12 })).toBe(false); // not more than 2 × runs
    expect(mustWaitForLoad({ mode: 'alle', ...big, percent: 84 })).toBe(false);
    expect(mustWaitForLoad({ mode: 'alle', ...big, percent: 100, ci: true })).toBe(false);
  });

  it('the wait ends: on quiet after a probe every 30 s, else after 5 min with the last load (grobes Kriterium (b))', async () => {
    let clock = 0;
    const lines: string[] = [];
    const sleep = async (ms: number) => {
      clock += ms;
    };
    const readings = [90, 50];
    const quietSoon = await waitForLoad({ load: quiet(92), measure: async () => quiet(readings.shift() ?? 50), sleep, now: () => clock, log: (l) => lines.push(l) });
    expect(quietSoon).toEqual({ load: quiet(50), waitedMs: 60_000, ended: 'ruhig' });
    expect(lines).toHaveLength(3); // two waits, one „weiter“
    expect(lines[0]).toMatch(/^Last 92 % \(Probe 1 s\) ab 85 % – großer Lauf: warte 30 s \(gewartet 0 s, höchstens 5 min\)$/);

    clock = 0;
    lines.length = 0;
    const busy = await waitForLoad({ load: quiet(99), measure: async () => quiet(97), sleep, now: () => clock, log: (l) => lines.push(l) });
    expect(busy).toEqual({ load: quiet(97), waitedMs: LOAD_WAIT_MAX_MS, ended: 'Grenze' });
    expect(lines).toHaveLength(11); // ten waits of 30 s, a sign of life each, then the limit
    expect(lines.at(-1)).toMatch(/Wartegrenze 5 min erreicht, weiter mit weniger Läufen$/);

    // below 85 % no wait and no line
    lines.length = 0;
    expect(await waitForLoad({ load: quiet(40), sleep, now: () => clock, log: (l) => lines.push(l) })).toMatchObject({ waitedMs: 0, ended: 'ruhig' });
    expect(lines).toEqual([]);
  });

  // R14-PR2-B1: 5 min per call of test-web.mjs, not per part (a closing run of three parts waited 298 + 99 s)
  it('one wait budget for the whole call: a later part waits only what is left, then not at all', async () => {
    let clock = 0;
    const lines: string[] = [];
    const sleep = async (ms: number) => {
      clock += ms;
    };
    expect(loadWaitLeft(0)).toBe(LOAD_WAIT_MAX_MS);
    expect(loadWaitLeft(298_000)).toBe(2_000);
    expect(loadWaitLeft(397_000)).toBe(0);
    const first = await waitForLoad({ load: quiet(99), measure: async () => quiet(97), sleep, now: () => clock, log: (l) => lines.push(l), maxMs: loadWaitLeft(0) });
    const startSecond = clock;
    const second = await waitForLoad({ load: quiet(99), measure: async () => quiet(97), sleep, now: () => clock, log: (l) => lines.push(l), maxMs: loadWaitLeft(first.waitedMs) });
    expect(first.waitedMs + second.waitedMs, 'the call waits 5 min in all').toBe(LOAD_WAIT_MAX_MS);
    expect(clock - startSecond).toBe(0);
    expect(lines.at(-1)).toMatch(/Wartegrenze 0 min erreicht/);
    const rest = await waitForLoad({ load: quiet(99), measure: async () => quiet(97), sleep, now: () => clock, log: (l) => lines.push(l), maxMs: loadWaitLeft(200_000) });
    expect(rest.waitedMs).toBe(100_000);
    expect(lines.at(-2)).toMatch(/höchstens 100 s\)$/);
  });

  it('the load: the writer’s mean of 3 min while it runs, else a probe of 1 s, from 70 % three and their mean', async () => {
    const now = Date.parse('2026-12-04T10:00:00Z');
    const line = (sAgo: number, cpuFremd: number) => ({ t: new Date(now - sAgo * 1000).toISOString(), cpuFremd });
    const writer = [line(400, 100), line(170, 80), line(120, 60), line(60, 40), line(20, 20)];
    expect(loadFromWriter(writer, now)).toEqual({ percent: 50, source: 'Lastschreiber, Mittel 3 min' }); // the line 400 s ago is outside
    expect(loadFromWriter([line(45, 20)], now)).toBeNull(); // older than 30 s: the writer stopped
    expect(loadFromWriter([{ t: 'kaputt', cpuFremd: 5 }], now)).toBeNull();

    const probes: number[] = [];
    const probe = (values: number[]) => async (ms: number) => (probes.push(ms), values.shift() ?? 0);
    expect(await measureLoad({ nowMs: now, lines: () => writer, probe: probe([10]) })).toEqual({ percent: 50, source: 'Lastschreiber, Mittel 3 min' });
    expect(probes).toEqual([]);
    expect(await measureLoad({ nowMs: now, lines: () => [], probe: probe([40]) })).toEqual({ percent: 40, source: 'Probe 1 s' });
    expect(await measureLoad({ nowMs: now, lines: () => [], probe: probe([80, 90, 100]) })).toEqual({ percent: 90, source: 'Probe 3 × 1 s' });
    expect(await measureLoad({ writer: false, nowMs: now, lines: () => writer, probe: probe([30]) })).toEqual({ percent: 30, source: 'Probe 1 s' });
    expect(probes).toEqual([1000, 1000, 1000, 1000, 1000]);
  });

  it('a suite part that surely exceeds the limit with its runs (L-75)', () => {
    expect(surelyOverLimit({ cases: 700, workers: 1, caseSeconds: 6.5, limitMs: 60 * 60_000 })).toBe(true); // 76 min
    expect(surelyOverLimit({ cases: 500, workers: 1, caseSeconds: 6.5, limitMs: 60 * 60_000 })).toBe(false); // 54 min
    expect(surelyOverLimit({ cases: 700, workers: 2, caseSeconds: 6.5, limitMs: 60 * 60_000 })).toBe(false);
  });
});

// r14-h1 (Anf. 5; r17, GF9): the defaults of override and ci come from the environment – the cause of the red cases under
// JEST_WORKERS=1. The formulas are unchanged; the cases above are independent of the shell, these set the variables themselves.
describe('defaults from the environment', () => {
  const none = { reserveGB: 0, big: [], note: null };

  it('override defaults to JEST_WORKERS or VITEST_WORKERS, also for an explicit undefined; an empty value means none', () => {
    vi.stubEnv('JEST_WORKERS', '1');
    vi.stubEnv('VITEST_WORKERS', '2');
    expect(jestWorkers({ freeGB: 10, cores: 20, ci: false, foreign: none })).toEqual({ workers: 1, reason: 'JEST_WORKERS=1' });
    expect(jestWorkers({ freeGB: 10, cores: 20, ci: false, override: undefined, foreign: none })).toEqual({ workers: 1, reason: 'JEST_WORKERS=1' });
    expect(vitestWorkers({ freeGB: 10, cores: 20, ci: false, override: undefined, foreign: none })).toEqual({ workers: 2, reason: 'VITEST_WORKERS=2' });
    expect(jestWorkers({ freeGB: 10, cores: 20, ci: false, override: '', foreign: none }).workers).toBe(10); // (10 − 4) / 0.5 = 12, half the cores
    expect(vitestWorkers({ freeGB: 10, cores: 20, ci: false, override: '0', foreign: none }).workers).toBe(10); // not a number ≥ 1
  });

  it('ci defaults to CI=true: all cores and the CI reserve', () => {
    vi.stubEnv('CI', 'true');
    expect(workersFor({ freeGB: 8, cores: 4 })).toMatchObject({ workers: 4 }); // (8 − 1) / 1.3 = 5, all 4 cores
    expect(jestWorkers({ freeGB: 8, cores: 4, override: undefined, foreign: none }).reason).toContain('(CI: alle Kerne, Reserve 1 GB)');
    vi.stubEnv('CI', undefined);
    expect(workersFor({ freeGB: 8, cores: 4 })).toMatchObject({ workers: 2 }); // half the cores outside the CI
  });
});
