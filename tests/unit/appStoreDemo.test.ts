// The demo data set in the store (r13-ad1, Auftrag runde13-los-m Paket AD1 requirement 3 and „Abnahme in Zahlen“): with the
// marker the first start replaces the store with the data set moved to today's week (every item there, undo empty, both flags,
// seedQuery null, no toast; after ensureRecurringWeeks at most one week item per series and week; the picture in the byte store);
// the same stamp keeps a change, a new one replaces it; data that were there without a stored set are replaced too; a failed load
// starts like a production build with one toast and tries again next time. Without the marker init leaves data, settings and
// flags as they are and fetches nothing.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEMO_FLAGS, type DemoMarker, demoForToday, parseDemoKennung } from '../../src/core/exchange/demoData';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { parseExportBundle, type Repository } from '../../src/core/store/repository';
import type { DemoSource } from '../../src/platform/demo';
import { setDemoSourceForTests, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
// the byte store of the web (IndexedDB over fake-indexeddb); without a canvas no preview is made
vi.mock('@/platform/assets', async () => {
  const web = await import('../../src/platform/assets/assetStore.web');
  const store = web.createAssetStore('demo-assets-test');
  return {
    assetStore: store,
    assetUrl: async () => undefined,
    canDecodeAhead: () => false,
    canProcessImages: () => false,
    decodeImage: async () => undefined,
    makePreview: async () => undefined,
    pickImages: async () => [],
    processImage: async () => ({ reason: 'unsupported', message: 'nicht hier' }),
    shownImageUrl: () => undefined,
  };
});

const DIR = join(process.cwd(), 'public', 'werbung');
const FILES = new Map<string, Uint8Array>();
for (const name of ['kennung.json', 'daten.json']) FILES.set(name, new Uint8Array(readFileSync(join(DIR, name))));
const BUNDLE = parseExportBundle(new TextDecoder().decode(FILES.get('daten.json')));
const KENNUNG = parseDemoKennung(new TextDecoder().decode(FILES.get('kennung.json')));
for (const a of BUNDLE.assets) {
  const path = `assets/${a.id}.png`;
  FILES.set(path, new Uint8Array(readFileSync(join(DIR, path))));
}

const TODAY = '2026-10-09';

/** A demo source over the files of public/werbung (or other texts), counting every request. */
function source(marker: DemoMarker | undefined, texts: Record<string, string> = {}) {
  const calls: string[] = [];
  const s: DemoSource = {
    marker: () => marker,
    text: async (name) => {
      calls.push(name);
      if (name in texts) return texts[name];
      const bytes = FILES.get(name);
      if (!bytes) throw new Error(`${name} fehlt`);
      return new TextDecoder().decode(bytes);
    },
    bytes: async (name) => {
      calls.push(name);
      const bytes = FILES.get(name);
      if (!bytes) throw new Error(`${name} fehlt`);
      return bytes;
    },
  };
  return { s, calls };
}

let n = 0;
const state = () => useAppStore.getState();

async function freshStore(src: DemoSource): Promise<Repository> {
  const repo = createRepository(createDb(`demo-store-${n++}`));
  setRepositoryForTests(repo);
  setDemoSourceForTests(src);
  // the series too: a week-item run the previous test scheduled must find none of its series in the next database
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined, seriesSections: new Map(), seriesDays: new Map() });
  await state().init();
  return repo;
}

/** The next start of the same device (same database): init again. */
async function restart(src: DemoSource): Promise<void> {
  setDemoSourceForTests(src);
  useAppStore.setState({ ready: false, toast: undefined });
  await state().init();
}

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
});
afterEach(() => {
  setDemoSourceForTests();
  vi.useRealTimers();
});

describe('loadDemo through init (with the marker)', () => {
  it('the first start loads the moved data set: every item, undo empty, both flags, seedQuery null, no toast; one week item per series and week', async () => {
    const { s, calls } = source({ neu: null });
    const repo = await freshStore(s);
    const expected = demoForToday(BUNDLE, KENNUNG.anker, TODAY, Date.now());
    for (const it of expected.items) expect(state().items[it.id]?.title, it.id).toBe(it.title);
    expect(state().columns.map((c) => c.name)).toEqual(BUNDLE.columns.map((c) => c.name));
    expect(state().canUndo).toBe(false);
    expect(state().toast).toBeUndefined();
    expect(state().settings.seedQuery).toBeNull();
    expect(await repo.readFlag(DEMO_FLAGS.kennung)).toBe(KENNUNG.kennung);
    expect(await repo.readFlag(DEMO_FLAGS.neu)).toBe('');
    expect(calls).toEqual(['kennung.json', 'daten.json', ...BUNDLE.assets.map((a) => `assets/${a.id}.png`)]);
    // the picture: its record in the store, its bytes in the byte store
    const { assetStore } = await import('@/platform/assets');
    for (const a of BUNDLE.assets) {
      expect(state().assets.get(a.id)?.mime).toBe(a.mime);
      expect(await assetStore.has(a.id, 'full')).toBe(true);
    }
    await state().ensureRecurringWeeks();
    const perWeek = new Map<string, number>();
    for (const it of Object.values(state().items)) if (it.recurrenceId) perWeek.set(`${it.recurrenceId}|${it.week}`, (perWeek.get(`${it.recurrenceId}|${it.week}`) ?? 0) + 1);
    expect(perWeek.size).toBeGreaterThan(0);
    expect([...perWeek.values()].every((c) => c === 1)).toBe(true);
    // the current week of the store is the data set's current week
    expect(Object.values(state().items).filter((i) => i.week === '2026-W41').length).toBe(BUNDLE.items.filter((i) => i.week === KENNUNG.anker).length);
  });

  it('the same stamp keeps a change (F5, restart without „neu“), a new stamp replaces it', async () => {
    const first = source({ neu: '111' });
    const repo = await freshStore(first.s);
    expect(await repo.readFlag(DEMO_FLAGS.neu)).toBe('111');
    const id = 'el-konzept';
    const before = state().items[id].title;
    await state().applyAction('Titel', [{ itemId: id, before: { title: before }, after: { title: 'Geändert' } }], false);
    const same = source({ neu: '111' });
    await restart(same.s);
    expect(state().items[id].title).toBe('Geändert');
    expect(same.calls).toEqual([]);
    const none = source({ neu: null });
    await restart(none.s);
    expect(state().items[id].title).toBe('Geändert');
    expect(none.calls).toEqual([]);
    const fresh = source({ neu: '222' });
    await restart(fresh.s);
    expect(state().items[id].title).toBe(before);
    expect(state().canUndo).toBe(false);
    expect(await repo.readFlag(DEMO_FLAGS.neu)).toBe('222');
    expect(fresh.calls.length).toBeGreaterThan(0);
  });

  it('data that were there without a stored set (a failed first load, data from before): the data set replaces them', async () => {
    const without = source(undefined);
    await freshStore(without.s);
    const own = await state().createItem({ title: 'Eigenes', columnId: state().columns[0].id, week: '2026-W41' });
    const { s } = source({ neu: null });
    await restart(s);
    expect(state().items[own.id]).toBeUndefined();
    expect(state().items['el-konzept']).toBeDefined();
  });

  it('a failed load: standard columns, no test data, one toast with the reason, no flag; the next start loads', async () => {
    const bad = source({ neu: null }, { 'daten.json': '{"version":1,"columns":"kaputt"}' });
    const repo = await freshStore(bad.s);
    expect(state().toast?.text).toMatch(/^Beispieldaten nicht geladen: /);
    expect(state().columns).toHaveLength(4);
    expect(Object.keys(state().items)).toHaveLength(0);
    expect(await repo.readFlag(DEMO_FLAGS.kennung)).toBeUndefined();
    const good = source({ neu: null });
    await restart(good.s);
    expect(state().items['el-konzept']).toBeDefined();
    expect(await repo.readFlag(DEMO_FLAGS.kennung)).toBe(KENNUNG.kennung);
  });

  it('a picture that does not fit its hash fails the load before anything is replaced', async () => {
    const { s } = source({ neu: null });
    const broken: DemoSource = { ...s, bytes: async () => new Uint8Array([1, 2, 3]) };
    await freshStore(broken);
    expect(state().toast?.text).toMatch(/passt nicht zu seinem Datensatz/);
    expect(state().items['el-konzept']).toBeUndefined();
  });
});

describe('without the marker (8085, test build, apps)', () => {
  it('init leaves items, settings and flags as they are, writes no werbung.* flag and fetches nothing', async () => {
    const { s, calls } = source(undefined);
    const repo = await freshStore(s);
    const item = await state().createItem({ title: 'Robins Aufgabe', columnId: state().columns[0].id, week: '2026-W41' });
    await state().updateSettings({ snapMinutes: 30 });
    const items = JSON.stringify(state().items);
    const settings = JSON.stringify(state().settings);
    await restart(s);
    expect(JSON.stringify(state().items)).toBe(items);
    expect(JSON.stringify(state().settings)).toBe(settings);
    expect(state().items[item.id].title).toBe('Robins Aufgabe');
    expect(await repo.readFlag(DEMO_FLAGS.kennung)).toBeUndefined();
    expect(await repo.readFlag(DEMO_FLAGS.neu)).toBeUndefined();
    expect(calls).toEqual([]);
  });
});
