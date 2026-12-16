// Dev-Schalter für Testdaten, Perf-HUD und Gesten-Recorder (src/dev/seedSwitch.ts; Plan §9 URL-Parameter `?seed=42&weeks=26&
// cols=5&perCell=10`, `?hud=1`, `?record=1`; §2 „dieselbe Seed-Datenbank über einen Dev-Schalter“): Parameter lesen, die
// Adresse im Web bereinigen, einmal je Sitzung anwenden (Freigabe nur in der Entwicklung oder mit eingeschaltetem HUD) und
// die Export-Meta `seed` (settings.seedQuery; null = keine Testdaten, nur ohne Schlüssel der in dieser Sitzung geladene Seed).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { weeksBetween } from '../../src/core/domain/isoWeek';
import { DEFAULT_SETTINGS } from '../../src/core/domain/types';
import { buildSeed, DEFAULT_SEED } from '../../src/core/store/seed';
import {
  applyDevParams,
  applyDevParamsOnce,
  applySeedSwitch,
  clampSeedParams,
  DEV_CANVAS_RANGE,
  DEV_DOCS_RANGE,
  DEV_SEED_DEFAULTS,
  DEV_SEED_KEYS,
  DEV_SEED_PRESETS,
  DEV_SEED_RANGES,
  type DevSeedParams,
  exportSeedQuery,
  formatSeedQuery,
  lastSeedQuery,
  parseDevParams,
  parseFlag,
  readLocationSearch,
  removeSeedFromUrl,
  resetSeedSwitchForTests,
  type SeedSwitchDeps,
  seedSwitchQuestion,
  seedUrlQuestion,
  stripSeedQuery,
} from '../../src/dev/seedSwitch';

describe('r14-bg: the questions before test data replace the stock name the items „Elemente“ (E31)', () => {
  it('the address (StoreBoot) and the measuring display (PerfHud) – L-78: before „Kasterl“', () => {
    expect(seedUrlQuestion('seed=7&weeks=2&cols=4&perCell=10')).toBe(
      'Die Adresse enthält seed=7&weeks=2&cols=4&perCell=10. Das ersetzt alle Elemente durch Testdaten und leert den Verlauf für Rückgängig; die Einstellungen bleiben. Vorher exportieren, was bleiben soll.',
    );
    expect(seedSwitchQuestion('seed=42&weeks=26&cols=5&perCell=10')).toBe(
      'Alle Elemente durch Testdaten ersetzen (seed=42&weeks=26&cols=5&perCell=10)? Leert auch den Verlauf für Rückgängig; Einstellungen bleiben. Vorher exportieren, was bleiben soll.',
    );
  });
});

describe('seedSwitch – URL-Parameter lesen (Plan §9)', () => {
  it('Defaults kommen aus dem Kern-Seed; jede Stufe im HUD liegt im Bereich, die Defaults sind wählbar', () => {
    expect(DEV_SEED_DEFAULTS).toEqual({ seed: DEFAULT_SEED.seed, weeks: DEFAULT_SEED.weeks, cols: DEFAULT_SEED.cols, perCell: DEFAULT_SEED.perCell });
    for (const k of ['weeks', 'cols', 'perCell'] as const) {
      expect(DEV_SEED_PRESETS[k]).toContain(DEV_SEED_DEFAULTS[k]);
      for (const v of DEV_SEED_PRESETS[k]) expect(v >= DEV_SEED_RANGES[k].min && v <= DEV_SEED_RANGES[k].max, `${k} ${v}`).toBe(true);
    }
    expect(DEV_SEED_KEYS).toEqual(['seed', 'weeks', 'cols', 'perCell']);
  });
  it('Eigentümer-Entscheid 2026-10-10: Standard sind vier Spalten; die Perf-Last (5 Spalten, Plan §0 C) bleibt im HUD wählbar', () => {
    expect(DEV_SEED_DEFAULTS.cols).toBe(4);
    expect(DEV_SEED_PRESETS.cols).toEqual([1, 3, 4, 5, 8]);
    expect(DEV_SEED_RANGES.cols.max).toBeGreaterThanOrEqual(5);
  });
  it('?seed=42&weeks=26&cols=5&perCell=10 aus Plan §9 (Perf-Last, weicht vom Standard mit vier Spalten ab)', () => {
    expect(parseDevParams('?seed=42&weeks=26&cols=5&perCell=10')).toEqual({ seed: { seed: 42, weeks: 26, cols: 5, perCell: 10 }, hud: null, record: null });
    expect(parseDevParams('seed=7&weeks=4&cols=3&perCell=5&hud=1&record=1')).toEqual({ seed: { seed: 7, weeks: 4, cols: 3, perCell: 5 }, hud: true, record: true });
  });
  it('?seed ohne Wert = Kern-Defaults; Unsinn → Default; Grenzen und Runden', () => {
    expect(parseDevParams('?seed')?.seed).toEqual(DEV_SEED_DEFAULTS);
    expect(parseDevParams('?seed=abc&weeks=&cols=x')?.seed).toEqual(DEV_SEED_DEFAULTS);
    expect(parseDevParams('?seed=-3&weeks=999&cols=0&perCell=12.6')?.seed).toEqual({ seed: 0, weeks: 57, cols: 1, perCell: 13 });
    expect(clampSeedParams({ seed: 2 ** 40, weeks: Number.NaN, cols: Infinity })).toEqual({ seed: 0xffffffff, weeks: 26, cols: 4, perCell: 10 });
    expect(clampSeedParams({ seed: 3 }, { seed: 1, weeks: 4, cols: 3, perCell: 5 })).toEqual({ seed: 3, weeks: 4, cols: 3, perCell: 5 });
  });
  it('Wochen-Grenze aus dem Board-Fenster (−8 … +52, Plan §5.7): ab startOffset −4 höchstens 57, die letzte Seed-Woche ist +52', () => {
    const max = DEV_SEED_RANGES.weeks.max;
    expect(max).toBe(52 - DEFAULT_SEED.startOffset + 1);
    expect(max).toBe(57);
    const currentWeek = '2026-W41';
    const bundle = buildSeed({ ...DEFAULT_SEED, weeks: max, cols: 1, perCell: 4, currentWeek, now: 0 });
    const offsets = bundle.items.map((it) => weeksBetween(currentWeek, it.week));
    expect(Math.min(...offsets)).toBe(DEFAULT_SEED.startOffset);
    expect(Math.max(...offsets)).toBe(52); // kein Kasterl jenseits der letzten Board-Zeile
  });
  it('weeks/cols/perCell ohne seed laden nichts; ohne Dev-Parameter → null', () => {
    expect(parseDevParams('?weeks=13&cols=3')).toEqual({ seed: null, hud: null, record: null });
    expect(parseDevParams('')).toBeNull();
    expect(parseDevParams('?item=it-1&view=week')).toBeNull();
  });
  it('Schalter: leer/1/true/on/ja → an, 0/false/off/nein → aus, sonst ignoriert', () => {
    expect(parseFlag(undefined)).toBeNull();
    for (const v of ['', '1', 'true', 'TRUE', ' on ', 'ja']) expect(parseFlag(v), v).toBe(true);
    for (const v of ['0', 'false', 'off', 'nein']) expect(parseFlag(v), v).toBe(false);
    expect(parseFlag('vielleicht')).toBeNull();
    expect(parseDevParams('?hud&record=0')).toEqual({ seed: null, hud: true, record: false });
    expect(parseDevParams('?hud=2')).toEqual({ seed: null, hud: null, record: null });
  });
  it('Kodierung, Fragment, erster Wert je Schlüssel', () => {
    expect(parseDevParams('?%73eed=%34%32&weeks=1%33#seed=1')?.seed).toEqual({ seed: 42, weeks: 13, cols: 4, perCell: 10 });
    expect(parseDevParams('?seed=5&seed=6')?.seed?.seed).toBe(5);
    expect(parseDevParams('?seed=%E0%A4%A')?.seed).toEqual(DEV_SEED_DEFAULTS); // kaputte Kodierung wirft nicht
  });
  it('formatSeedQuery ist kanonisch und wieder lesbar', () => {
    const p: DevSeedParams = { seed: 42, weeks: 26, cols: 5, perCell: 10 };
    expect(formatSeedQuery(p)).toBe('seed=42&weeks=26&cols=5&perCell=10');
    expect(parseDevParams(`?${formatSeedQuery(p)}`)?.seed).toEqual(p);
  });
  it('stripSeedQuery nimmt nur die Seed-Parameter heraus (Neuladen ersetzt nicht noch einmal)', () => {
    expect(stripSeedQuery('?seed=42&weeks=26&cols=5&perCell=10')).toBe('');
    expect(stripSeedQuery('?item=a&seed=42&hud=1&perCell=3')).toBe('?item=a&hud=1');
    expect(stripSeedQuery('?hud=1')).toBe('?hud=1');
    expect(stripSeedQuery('')).toBe('');
    expect(stripSeedQuery('?seed=1#x')).toBe('');
  });
  it('docs (r12c/p15b requirement 7): 1–5000 library documents, with or without seed; canonical, read back and removed from the address', () => {
    expect(DEV_DOCS_RANGE).toEqual({ min: 1, max: 5000 });
    expect(parseDevParams('?seed=42&docs=2000')?.seed).toEqual({ ...DEV_SEED_DEFAULTS, docs: 2000 });
    expect(parseDevParams('?docs=2000')?.seed).toEqual({ ...DEV_SEED_DEFAULTS, docs: 2000 });
    expect(parseDevParams('?seed=1&docs=0')?.seed?.docs).toBe(1);
    expect(parseDevParams('?seed=1&docs=99999')?.seed?.docs).toBe(5000);
    expect(parseDevParams('?seed=1&docs=viele')?.seed).toEqual({ ...DEV_SEED_DEFAULTS, seed: 1 });
    expect(parseDevParams('?docs=')).toEqual({ seed: null, hud: null, record: null }); // without a number nothing loads
    const p: DevSeedParams = { seed: 42, weeks: 26, cols: 4, perCell: 10, docs: 2000 };
    expect(formatSeedQuery(p)).toBe('seed=42&weeks=26&cols=4&perCell=10&docs=2000');
    expect(parseDevParams(`?${formatSeedQuery(p)}`)?.seed).toEqual(p);
    expect(stripSeedQuery('?item=a&seed=42&docs=2000&hud=1')).toBe('?item=a&hud=1');
  });
  it('canvas (r12c/p17a requirement 5): 1–1000 pinboard cards by the same rule as docs; the seed lays them on „Allgemein“', () => {
    expect(DEV_CANVAS_RANGE).toEqual({ min: 1, max: 1000 });
    expect(parseDevParams('?seed=42&canvas=500')?.seed).toEqual({ ...DEV_SEED_DEFAULTS, canvas: 500 });
    expect(parseDevParams('?canvas=500')?.seed).toEqual({ ...DEV_SEED_DEFAULTS, canvas: 500 });
    expect(parseDevParams('?seed=1&canvas=0')?.seed?.canvas).toBe(1);
    expect(parseDevParams('?seed=1&canvas=5000')?.seed?.canvas).toBe(1000);
    expect(parseDevParams('?seed=1&canvas=viele')?.seed).toEqual({ ...DEV_SEED_DEFAULTS, seed: 1 });
    expect(parseDevParams('?canvas=')).toEqual({ seed: null, hud: null, record: null });
    const p: DevSeedParams = { seed: 42, weeks: 26, cols: 4, perCell: 10, docs: 20, canvas: 500 };
    expect(formatSeedQuery(p)).toBe('seed=42&weeks=26&cols=4&perCell=10&docs=20&canvas=500');
    expect(parseDevParams(`?${formatSeedQuery(p)}`)?.seed).toEqual(p);
    expect(stripSeedQuery('?item=a&canvas=500&hud=1')).toBe('?item=a&hud=1');
    // the core: the default seed has 12 cards; canvas=1000 has 1000 with unique targets, all on the default pinboard
    const currentWeek = '2026-W43';
    expect(buildSeed({ ...DEFAULT_SEED, weeks: 1, cols: 1, perCell: 4, currentWeek, now: 0 }).canvasCards).toHaveLength(12);
    const load = buildSeed({ ...DEFAULT_SEED, currentWeek, now: 0, canvas: 1000 });
    expect(load.canvasCards).toHaveLength(1000);
    expect(new Set(load.canvasCards.map((c) => c.id)).size).toBe(1000);
    expect(new Set(load.canvasCards.map((c) => c.canvasId))).toEqual(new Set(['canvas-allgemein']));
    const docs = new Set(load.documents.map((d) => d.id));
    const items = new Set(load.items.map((i) => i.id));
    expect(load.canvasCards.every((c) => (c.kind === 'item' ? items.has(c.refId) : docs.has(c.refId)))).toBe(true);
  });

  it('routines (r13-w2 requirement 9): 1–50 daily routines by the same rule as docs', () => {
    expect(parseDevParams('?seed=42&routines=20')?.seed).toEqual({ ...DEV_SEED_DEFAULTS, routines: 20 });
    expect(parseDevParams('?routines=3')?.seed).toEqual({ ...DEV_SEED_DEFAULTS, routines: 3 });
    expect(parseDevParams('?seed=1&routines=0')?.seed?.routines).toBe(1);
    expect(parseDevParams('?seed=1&routines=99')?.seed?.routines).toBe(50);
    expect(parseDevParams('?routines=')).toEqual({ seed: null, hud: null, record: null });
    expect(formatSeedQuery({ seed: 42, weeks: 26, cols: 4, perCell: 10, routines: 20 })).toBe('seed=42&weeks=26&cols=4&perCell=10&routines=20');
    expect(stripSeedQuery('?routines=20&hud=1')).toBe('?hud=1');
  });

  it('links (r13-z0 requirement 10): 0–1000 connections by the same rule as docs; 0 = none in the canonical form', () => {
    expect(parseDevParams('?seed=42&canvas=500&links=200')?.seed).toEqual({ ...DEV_SEED_DEFAULTS, canvas: 500, links: 200 });
    expect(parseDevParams('?links=12')?.seed).toEqual({ ...DEV_SEED_DEFAULTS, links: 12 });
    expect(parseDevParams('?seed=1&links=-5')?.seed?.links).toBe(0);
    expect(parseDevParams('?seed=1&links=5000')?.seed?.links).toBe(1000);
    expect(parseDevParams('?links=')).toEqual({ seed: null, hud: null, record: null });
    expect(formatSeedQuery({ seed: 42, weeks: 26, cols: 4, perCell: 10, canvas: 500, links: 200 })).toBe('seed=42&weeks=26&cols=4&perCell=10&canvas=500&links=200');
    expect(formatSeedQuery({ seed: 42, weeks: 26, cols: 4, perCell: 10, links: 0 })).toBe('seed=42&weeks=26&cols=4&perCell=10');
    expect(stripSeedQuery('?links=200&hud=1')).toBe('?hud=1');
  });

  it('notes (r13-g32 requirement 1): 1–100 % of the items with a short note by the same rule as docs', () => {
    expect(parseDevParams('?seed=42&notes=33')?.seed).toEqual({ ...DEV_SEED_DEFAULTS, notes: 33 });
    expect(parseDevParams('?notes=50')?.seed).toEqual({ ...DEV_SEED_DEFAULTS, notes: 50 });
    expect(parseDevParams('?seed=1&notes=0')?.seed?.notes).toBe(1);
    expect(parseDevParams('?seed=1&notes=300')?.seed?.notes).toBe(100);
    expect(parseDevParams('?notes=')).toEqual({ seed: null, hud: null, record: null });
    expect(formatSeedQuery({ seed: 42, weeks: 26, cols: 4, perCell: 10, notes: 33 })).toBe('seed=42&weeks=26&cols=4&perCell=10&notes=33');
    expect(stripSeedQuery('?notes=33&hud=1')).toBe('?hud=1');
  });

  it('notes in the seed: a third of the items, evenly spread, and every other value as without them', () => {
    const base = { ...DEFAULT_SEED, currentWeek: '2026-W41' as const, now: 1_760_000_000_000, today: '2026-10-09' as const };
    const plain = buildSeed(base);
    const noted = buildSeed({ ...base, notes: 33 });
    expect(plain.items.some((i) => i.note !== undefined), 'the default seed has no notes').toBe(false);
    const share = noted.items.filter((i) => (i.note ?? '').trim() !== '').length / noted.items.length;
    expect(share).toBeGreaterThan(0.32);
    expect(share).toBeLessThan(0.34);
    // no random number drawn: titles, dates, done marks and documents as in the default seed
    expect(noted.items.map(({ note: _n, ...rest }) => rest)).toEqual(plain.items);
    expect(noted.documents).toEqual(plain.documents);
    // spread: no ten items in a row without a note
    let run = 0;
    for (const i of noted.items) {
      run = i.note ? 0 : run + 1;
      expect(run).toBeLessThan(10);
    }
  });
});

describe('seedSwitch – Adresse im Web', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('Node/nativ ohne location: nichts zu lesen, nichts zu ändern', () => {
    expect(readLocationSearch()).toBeNull();
    expect(() => removeSeedFromUrl()).not.toThrow();
  });
  it('Web: liest location.search; replaceState ohne Seed-Parameter, Pfad, andere Parameter und Fragment bleiben', () => {
    const replaceState = vi.fn();
    vi.stubGlobal('location', { search: '?seed=42&weeks=26&hud=1', pathname: '/calendar', hash: '#oben' });
    vi.stubGlobal('history', { state: { k: 1 }, replaceState });
    expect(readLocationSearch()).toBe('?seed=42&weeks=26&hud=1');
    removeSeedFromUrl();
    expect(replaceState).toHaveBeenCalledWith({ k: 1 }, '', '/calendar?hud=1#oben');
  });
  it('Web ohne Seed-Parameter: kein replaceState', () => {
    const replaceState = vi.fn();
    vi.stubGlobal('location', { search: '?hud=1', pathname: '/', hash: '' });
    vi.stubGlobal('history', { state: null, replaceState });
    removeSeedFromUrl();
    expect(replaceState).not.toHaveBeenCalled();
  });
});

describe('seedSwitch – anwenden (einmal je Sitzung, Freigabe)', () => {
  beforeEach(() => resetSeedSwitchForTests());

  function fakeDeps(log: string[], fail = false): SeedSwitchDeps {
    return {
      loadSeed: async (p) => {
        log.push(`seed ${formatSeedQuery(p)}`);
        if (fail) throw new Error('DB voll');
      },
      setHud: async (on) => {
        log.push(`hud ${on}`);
      },
      setRecorder: (on) => {
        log.push(`record ${on}`);
      },
    };
  }

  it('Entwicklung: erst HUD und Recorder, dann die Testdaten; Seed für den Export gemerkt', async () => {
    const log: string[] = [];
    const out = await applyDevParams(parseDevParams('?seed=42&weeks=4&cols=3&perCell=5&hud=1&record=1')!, fakeDeps(log), { dev: true, hudOn: false });
    expect(log).toEqual(['hud true', 'record true', 'seed seed=42&weeks=4&cols=3&perCell=5']);
    expect(out).toEqual({ blocked: false, seeded: 'seed=42&weeks=4&cols=3&perCell=5', pendingSeed: null, hud: true, record: true });
    expect(lastSeedQuery()).toBe('seed=42&weeks=4&cols=3&perCell=5');
  });
  it('Web-Export ohne eingeschaltetes HUD: gesperrt, nichts geändert', async () => {
    const log: string[] = [];
    const params = parseDevParams('?seed=42&hud=1')!;
    expect(await applyDevParams(params, fakeDeps(log), { dev: false, hudOn: false })).toEqual({ blocked: true, seeded: null, pendingSeed: null, hud: null, record: null });
    expect(log).toEqual([]);
    expect(lastSeedQuery()).toBeNull();
  });
  it('Web-Export mit HUD: Schalter wirken sofort, Testdaten warten auf die Rückfrage (ein Link ersetzt nie den Bestand)', async () => {
    const log: string[] = [];
    const out = await applyDevParams(parseDevParams('?seed=7&weeks=4&hud=1&record=1')!, fakeDeps(log), { dev: false, hudOn: true });
    expect(out).toEqual({ blocked: false, seeded: null, pendingSeed: { seed: 7, weeks: 4, cols: 4, perCell: 10 }, hud: true, record: true });
    expect(log).toEqual(['hud true', 'record true']); // kein loadSeed
    expect(lastSeedQuery()).toBeNull();
    // erst die bestätigte Rückfrage lädt (StoreBoot → applySeedSwitch)
    await applySeedSwitch(out.pendingSeed!, fakeDeps(log).loadSeed);
    expect(log.at(-1)).toBe('seed seed=7&weeks=4&cols=4&perCell=10');
    expect(lastSeedQuery()).toBe('seed=7&weeks=4&cols=4&perCell=10');
  });
  it('Web-Export mit HUD ohne ?seed: nichts wartet', async () => {
    const log: string[] = [];
    expect(await applyDevParams(parseDevParams('?record=0')!, fakeDeps(log), { dev: false, hudOn: true })).toEqual({
      blocked: false,
      seeded: null,
      pendingSeed: null,
      hud: null,
      record: false,
    });
    expect(log).toEqual(['record false']);
  });
  it('nur Schalter, keine Testdaten', async () => {
    const log: string[] = [];
    expect(await applyDevParams(parseDevParams('?record=1')!, fakeDeps(log), { dev: true, hudOn: false })).toEqual({
      blocked: false,
      seeded: null,
      pendingSeed: null,
      hud: null,
      record: true,
    });
    expect(log).toEqual(['record true']);
  });
  it('einmal je Sitzung: ein zweiter Start (Erneut versuchen, Neu-Montieren) wendet nichts mehr an', async () => {
    const log: string[] = [];
    const first = await applyDevParamsOnce('?seed=1', fakeDeps(log), { dev: true, hudOn: false });
    expect(first?.seeded).toBe('seed=1&weeks=26&cols=4&perCell=10');
    expect(await applyDevParamsOnce('?seed=2', fakeDeps(log), { dev: true, hudOn: false })).toBeNull();
    expect(log).toEqual(['seed seed=1&weeks=26&cols=4&perCell=10']);
  });
  it('ohne Adresse oder ohne Dev-Parameter: null, die Einmal-Sperre greift trotzdem', async () => {
    const log: string[] = [];
    expect(await applyDevParamsOnce(null, fakeDeps(log), { dev: true, hudOn: false })).toBeNull();
    expect(await applyDevParamsOnce('?seed=3', fakeDeps(log), { dev: true, hudOn: false })).toBeNull();
    resetSeedSwitchForTests();
    expect(await applyDevParamsOnce('?item=x', fakeDeps(log), { dev: true, hudOn: false })).toBeNull();
    expect(log).toEqual([]);
  });
  it('HUD-Seed-Schalter: klemmt, lädt, merkt sich den Seed erst nach Erfolg', async () => {
    const log: string[] = [];
    expect(await applySeedSwitch({ seed: 42, weeks: 99, cols: 3 }, fakeDeps(log).loadSeed)).toEqual({ seed: 42, weeks: 57, cols: 3, perCell: 10 });
    expect(lastSeedQuery()).toBe('seed=42&weeks=57&cols=3&perCell=10');
    resetSeedSwitchForTests();
    await expect(applySeedSwitch({ seed: 5 }, fakeDeps(log, true).loadSeed)).rejects.toThrow('DB voll');
    expect(lastSeedQuery()).toBeNull();
  });
});

describe('seedSwitch – Export-Meta `seed` (settings.seedQuery; Rückfall auf den Seed dieser Sitzung nur ohne Schlüssel)', () => {
  beforeEach(() => resetSeedSwitchForTests());

  it('gespeicherter Wert gilt und wird kanonisch; mit Fragezeichen oder Unsinn', () => {
    expect(exportSeedQuery({ seedQuery: 'seed=42&weeks=26&cols=5&perCell=10' })).toBe('seed=42&weeks=26&cols=5&perCell=10');
    expect(exportSeedQuery({ seedQuery: '?perCell=5&seed=3' })).toBe('seed=3&weeks=26&cols=4&perCell=5');
    expect(exportSeedQuery({ seedQuery: 'weeks=4' })).toBeNull(); // ohne seed keine Testdaten
    expect(exportSeedQuery({ seedQuery: '' })).toBeNull();
    expect(exportSeedQuery({ seedQuery: 42 })).toBeNull();
  });
  it('gespeicherter Wert schlägt die Sitzung; null („Alles löschen“, Import) heißt keine Testdaten, auch nach einem Seed dieser Sitzung', async () => {
    await applySeedSwitch({ seed: 9 }, async () => undefined);
    expect(exportSeedQuery({ seedQuery: 'seed=1' })).toBe('seed=1&weeks=26&cols=4&perCell=10');
    expect(exportSeedQuery({ seedQuery: null })).toBeNull();
    expect(exportSeedQuery({ seedQuery: 'weeks=4' })).toBeNull(); // Unsinn nennt keine Testdaten, kein Rückfall
    expect(exportSeedQuery({ seedQuery: '' })).toBeNull();
  });
  it('nur ohne Schlüssel (Einstellungen ohne das Feld) gilt der Seed dieser Sitzung', async () => {
    expect(exportSeedQuery({})).toBeNull();
    await applySeedSwitch({ seed: 9 }, async () => undefined);
    expect(exportSeedQuery({})).toBe('seed=9&weeks=26&cols=4&perCell=10');
    expect(exportSeedQuery({ seedQuery: undefined })).toBe('seed=9&weeks=26&cols=4&perCell=10');
    resetSeedSwitchForTests();
    expect(exportSeedQuery({})).toBeNull();
  });
  it('liest die Einstellungen des Stores direkt (Feld seedQuery, Standard null)', async () => {
    expect(DEFAULT_SETTINGS.seedQuery).toBeNull();
    expect(exportSeedQuery(DEFAULT_SETTINGS)).toBeNull();
    expect(exportSeedQuery({ ...DEFAULT_SETTINGS, seedQuery: 'seed=42&weeks=4&cols=3&perCell=5' })).toBe('seed=42&weeks=4&cols=3&perCell=5');
    // HUD lädt seed=7, danach „Alles löschen“ bzw. Import: der Store steht wieder auf null – der Export nennt keinen Seed
    await applySeedSwitch({ seed: 7, weeks: 4 }, async () => undefined);
    expect(exportSeedQuery(DEFAULT_SETTINGS)).toBeNull();
  });
});
