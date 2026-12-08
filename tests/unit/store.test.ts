// Store-Kern: Schema-Gleichschritt (Plan §5.7, §11), Seed, Dexie-Repository über fake-indexeddb, Undo, Import-Prüfung.
// Alle Daten hängen an einem festen Stichtag statt an der Uhr (CLAUDE.md Regel 4/5).

// TypeScript 6 bindet @types/node nicht mehr automatisch ein; der Schema-Test liest drizzle/meta per node:fs.
/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { getTableColumns, getTableName, is } from 'drizzle-orm';
import { getTableConfig, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { beforeEach, describe, expect, it } from 'vitest';

import { isoWeekOf, weekDays } from '../../src/core/domain/isoWeek';
import { beforeOf, placeOnDay } from '../../src/core/domain/moveRules';
import { type Column, DEFAULT_SETTINGS, type Item, type Patch, type TimeRange, type UndoEntry } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { type AppDb, createDb, getDb } from '../../src/core/store/db';
import { mergeSettings, parseExportBundle, type Repository, SEEDED_FLAG, SETTINGS_KEY, UNDO_MAX } from '../../src/core/store/repository';
import * as schema from '../../src/core/store/schema';
import { buildSeed, DEFAULT_SEED, mulberry32 } from '../../src/core/store/seed';
import { deserializeUndoPayload, invertPatches, serializeUndoPayload, UndoManager } from '../../src/core/store/undo';

import { describeRepositoryContract } from './repositoryContract';

/** Stichtag der Tests: Freitag, 9. Oktober 2026 → 2026-W41. */
const TODAY = '2026-10-09';
const CURRENT_WEEK = isoWeekOf(TODAY);

describe('Schema-Gleichschritt (Dexie ↔ Drizzle ↔ letzte Migration)', () => {
  const drizzleTables = (Object.values(schema) as unknown[]).filter((v): v is SQLiteTable => is(v, SQLiteTable));
  const drizzleByName = new Map(drizzleTables.map((t) => [getTableName(t), t]));
  const dexieTables = createDb('schema-check').tables;

  /** Neuester Snapshot laut Journal — so wie `drizzle-kit generate` ihn zuletzt geschrieben hat. */
  function latestSnapshot(): { tables: Record<string, { columns: Record<string, unknown> }> } {
    const meta = fileURLToPath(new URL('../../drizzle/meta/', import.meta.url));
    const journal = JSON.parse(readFileSync(`${meta}_journal.json`, 'utf8')) as { entries: { idx: number }[] };
    const last = journal.entries[journal.entries.length - 1].idx;
    return JSON.parse(readFileSync(`${meta}${String(last).padStart(4, '0')}_snapshot.json`, 'utf8'));
  }

  it('Dexie-Stores, Drizzle-Tabellen und Migrations-Snapshot tragen dieselbe Tabellenliste', () => {
    const dexie = dexieTables.map((t) => t.name).sort();
    const drizzle = [...drizzleByName.keys()].sort();
    const snapshot = Object.keys(latestSnapshot().tables).sort();
    expect(dexie).toEqual(['asset_refs', 'assets', 'canvas_cards', 'canvas_edges', 'canvases', 'columns', 'document_meta', 'documents', 'item_documents', 'items', 'labels', 'recurrence_days', 'recurrences', 'settings', 'time_ranges', 'undo_log']);
    expect(drizzle).toEqual(dexie);
    expect(snapshot).toEqual(dexie);
  });

  it('Drizzle-Indizes und zusammengesetzte Schlüssel stimmen mit dem Snapshot überein (r12c/p17a: auch die der Pinnwand)', () => {
    const snapshot = latestSnapshot() as unknown as { tables: Record<string, { indexes: Record<string, { columns: string[] }>; compositePrimaryKeys: Record<string, { columns: string[] }> }> };
    for (const [name, table] of drizzleByName) {
      const config = getTableConfig(table);
      const indexes = Object.fromEntries(config.indexes.map((ix) => [ix.config.name, ix.config.columns.map((c) => (c as { name: string }).name)]));
      expect(indexes, name).toEqual(Object.fromEntries(Object.entries(snapshot.tables[name].indexes).map(([k, v]) => [k, v.columns])));
      const keys = config.primaryKeys.map((pk) => pk.columns.map((c) => c.name).sort());
      expect(keys, name).toEqual(Object.values(snapshot.tables[name].compositePrimaryKeys).map((pk) => [...pk.columns].sort()));
    }
    expect(getTableConfig(schema.canvasCards).indexes.map((ix) => ix.config.name)).toEqual(['canvas_cards_canvas', 'canvas_cards_ref', 'canvas_cards_canvas_ref']);
  });

  it('Drizzle-Spalten stimmen mit dem Snapshot überein (nach Schema-Änderung lief drizzle-kit generate)', () => {
    const snapshot = latestSnapshot();
    for (const [name, table] of drizzleByName) {
      const columns = Object.values(getTableColumns(table)).map((c) => c.name).sort();
      expect(columns, name).toEqual(Object.keys(snapshot.tables[name].columns).sort());
    }
  });

  it('jeder Dexie-Schlüssel und -Index ist ein Feld der gleichnamigen Drizzle-Tabelle', () => {
    for (const t of dexieTables) {
      const fields = new Set(Object.keys(getTableColumns(drizzleByName.get(t.name)!)));
      const keyPaths = [t.schema.primKey, ...t.schema.indexes].flatMap((ix) => (Array.isArray(ix.keyPath) ? ix.keyPath : [ix.keyPath]));
      for (const kp of keyPaths) expect(fields.has(kp as string), `${t.name}.${String(kp)}`).toBe(true);
    }
  });
});

describe('Seed', () => {
  const currentWeek = CURRENT_WEEK;
  const bundle = buildSeed({ ...DEFAULT_SEED, currentWeek, now: 1_700_000_000_000 });
  it('ist deterministisch und liefert ~1070 Elemente in 26 Wochen × 4 Standardspalten', () => {
    const again = buildSeed({ ...DEFAULT_SEED, currentWeek, now: 1_700_000_000_000 });
    expect(again.items.map((i) => i.id)).toEqual(bundle.items.map((i) => i.id));
    expect(DEFAULT_SEED.cols).toBe(4);
    expect(bundle.columns).toHaveLength(4);
    expect(bundle.timeRanges).toHaveLength(3);
    expect(bundle.items.length).toBeGreaterThan(700);
    expect(bundle.items.length).toBeLessThan(1400);
    const weeks = new Set(bundle.items.map((i) => i.week));
    expect(weeks.size).toBe(26);
  });
  it('Eigentümer-Entscheid 2026-10-10: genau vier Standardspalten in fester Reihenfolge und Farbe; Haushalt erst ab der fünften', () => {
    expect(bundle.columns.map((c) => [c.id, c.name, c.colorKey])).toEqual([
      ['col-1', 'Interessen/Projekte', 'blue'],
      ['col-2', 'Medizin', 'red'],
      ['col-3', 'Sport', 'green'],
      ['col-4', 'Freunde und Unternehmungen', 'violet'],
    ]);
    const titles = new Set(bundle.items.map((i) => i.title));
    expect([...titles].some((t) => t.startsWith('Kino'))).toBe(true); // Titelvorrat von „Freunde und Unternehmungen“ (zuvor Freizeitgestaltung)
    expect([...titles].some((t) => t.startsWith('Einkaufen'))).toBe(false); // Haushalt fällt aus den Standard-Testdaten
    const more = buildSeed({ ...DEFAULT_SEED, weeks: 1, cols: 8, currentWeek, now: 1 });
    expect(more.columns.slice(4).map((c) => c.name)).toEqual(['Haushalt', 'Finanzen', 'Familie', 'Lernen']);
  });
  it('Perf-Last aus Plan §0 C (cols: 5) bleibt erreichbar: ≈ 1300 Elemente in 26 Wochen × 5 Spalten', () => {
    const load = buildSeed({ ...DEFAULT_SEED, cols: 5, currentWeek, now: 1_700_000_000_000 });
    expect(load.columns).toHaveLength(5);
    expect(load.columns[4].name).toBe('Haushalt');
    expect(load.items.length).toBeGreaterThan(900);
    expect(load.items.length).toBeLessThan(1700);
    expect(new Set(load.items.map((i) => i.week)).size).toBe(26);
  });
  it('alle Items halten die Invarianten', async () => {
    const { validateItem } = await import('../../src/core/domain/validate');
    for (const it of bundle.items) {
      expect(validateItem(it, { columns: bundle.columns, timeRanges: bundle.timeRanges })).toEqual([]);
    }
  });
  it('Platzierungsstufen sind gemischt', async () => {
    const { precisionOf } = await import('../../src/core/domain/placement');
    const counts = [0, 0, 0, 0];
    for (const it of bundle.items) counts[precisionOf(it)]++;
    expect(counts[0]).toBeGreaterThan(counts[1]);
    expect(counts[3]).toBeGreaterThan(0);
    expect(counts[2]).toBeGreaterThan(0);
  });
  it('Zeitbereiche des Seeds halten I7 und das Bundle besteht die Import-Prüfung', () => {
    const json = JSON.stringify({ version: 1, exportedAt: 1, settings: DEFAULT_SETTINGS, ...bundle });
    expect(parseExportBundle(json).items).toHaveLength(bundle.items.length);
  });
  it('Spaltenzahl wird auf 1–8 geklemmt; jede Spalte bekommt Titel aus ihrem eigenen Vorrat', () => {
    const one = buildSeed({ ...DEFAULT_SEED, weeks: 1, cols: 0, currentWeek: CURRENT_WEEK, now: 1 });
    expect(one.columns.map((c) => c.id)).toEqual(['col-1']);
    const all = buildSeed({ ...DEFAULT_SEED, weeks: 2, cols: 12, currentWeek: CURRENT_WEEK, now: 1 });
    expect(all.columns).toHaveLength(8);
    expect(new Set(all.items.map((i) => i.columnId)).size).toBe(8);
  });
  it('r12c/p15b requirement 7: 20 notes in alternating colours and 5 documents without a task, every document with its kind; docs adds a load', () => {
    const notes = bundle.documents.filter((d) => d.kind === 'note');
    expect(notes).toHaveLength(20);
    expect(new Set(notes.map((d) => d.colorKey)).size).toBe(8);
    expect(notes.every((d, i) => i === 0 || d.colorKey !== notes[i - 1].colorKey)).toBe(true);
    const linked = new Set(bundle.itemDocuments.map((l) => l.documentId));
    const library = bundle.documents.filter((d) => d.kind === 'document' && !linked.has(d.id));
    expect(library.map((d) => d.id)).toEqual(['lib-1', 'lib-2', 'lib-3', 'lib-4', 'lib-5']);
    expect(bundle.documents.every((d) => d.kind === 'note' || d.kind === 'document')).toBe(true);
    expect(buildSeed({ ...DEFAULT_SEED, currentWeek, now: 1_700_000_000_000 }).documents).toEqual(bundle.documents); // deterministic
    const load = buildSeed({ ...DEFAULT_SEED, weeks: 1, docs: 30, currentWeek, now: 1 });
    expect(load.documents.filter((d) => d.id.startsWith('load-'))).toHaveLength(30);
    expect(load.items).toEqual(buildSeed({ ...DEFAULT_SEED, weeks: 1, currentWeek, now: 1 }).items); // the items stay the same
  });
  it('mulberry32 ist deterministisch und liefert Werte in [0, 1)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const xs = Array.from({ length: 1000 }, () => a());
    expect(Array.from({ length: 1000 }, () => b())).toEqual(xs);
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(mulberry32(43)()).not.toBe(xs[0]);
  });
});

describe('parseExportBundle', () => {
  const col: Column = { id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: 1, updatedAt: 1 };
  const tr = (id: string, from: string, to: string): TimeRange => ({ id, name: id, from, to, order: 0 });
  const it0: Item = { id: 'i1', title: 'Laufen', columnId: 'c1', week: CURRENT_WEEK, sortKey: 'a0', createdAt: 1, updatedAt: 1 };
  const bundle = (over: Record<string, unknown> = {}) =>
    JSON.stringify({ version: 1, columns: [col], timeRanges: [], items: [it0], documents: [], itemDocuments: [], ...over });

  it('normalisiert: exportedAt fehlt → 0, Settings mit Defaults gemischt', () => {
    const b = parseExportBundle(bundle({ settings: { theme: 'deep' } }));
    expect(b.exportedAt).toBe(0);
    expect(b.settings).toEqual({ ...DEFAULT_SETTINGS, theme: 'deep' });
    expect(b.items).toEqual([it0]);
    expect(parseExportBundle(bundle({ exportedAt: 1_790_000_000_000 })).exportedAt).toBe(1_790_000_000_000);
  });
  it('lehnt Nicht-Objekte und unvollständige Datensätze ab', () => {
    expect(() => parseExportBundle('[]')).toThrow(/kein Shoji-Export-Objekt/);
    expect(() => parseExportBundle('null')).toThrow(/kein Shoji-Export-Objekt/);
    expect(() => parseExportBundle(bundle({ version: 2 }))).toThrow(/Export-Version: 2/);
    expect(() => parseExportBundle(bundle({ columns: [{ id: 'c1' }] }))).toThrow(/Spalte ohne Id oder Name/);
    expect(() => parseExportBundle(bundle({ timeRanges: [{ id: 't', from: '08:00' }] }))).toThrow(/Zeitbereich ohne Id oder Von\/Bis/);
    expect(() => parseExportBundle(bundle({ items: [{ ...it0, sortKey: undefined }] }))).toThrow(/Element ohne Id, Titel oder sortKey/);
    expect(() => parseExportBundle(bundle({ items: [{ ...it0, date: '2026-10-07', timeRangeId: 'weg' }] }))).toThrow(/Zeitbereich existiert nicht/);
  });
  it('I7: überlappende oder verkehrte Zeitbereiche werfen, berührende sind gültig', () => {
    expect(parseExportBundle(bundle({ timeRanges: [tr('a', '08:00', '12:00'), tr('b', '12:00', '13:00')] })).timeRanges).toHaveLength(2);
    expect(() => parseExportBundle(bundle({ timeRanges: [tr('a', '08:00', '12:30'), tr('b', '12:00', '13:00')] }))).toThrow(
      'Zeitbereiche „a“ und „b“ überschneiden sich',
    );
    expect(() => parseExportBundle(bundle({ timeRanges: [tr('a', '14:00', '13:00')] }))).toThrow('Zeitbereich „a“: Bis muss nach Von liegen');
    expect(() => parseExportBundle(bundle({ timeRanges: [tr('a', '8 Uhr', '13:00')] }))).toThrow(/HH:MM/);
  });
  it('Grenzfälle: frühe Jahre melden den Invarianten-Text, Emoji-Titel zählen Zeichen statt UTF-16-Einheiten', () => {
    expect(() => parseExportBundle(bundle({ items: [{ ...it0, week: '0999-W53' }] }))).toThrow('Element „Laufen“: Woche ist keine ISO-Woche');
    expect(parseExportBundle(bundle({ items: [{ ...it0, week: '0999-W01', date: '0999-01-04' }] })).items).toHaveLength(1);
    expect(parseExportBundle(bundle({ items: [{ ...it0, title: '🏃'.repeat(120) }] })).items).toHaveLength(1);
    expect(() => parseExportBundle(bundle({ items: [{ ...it0, title: '🏃'.repeat(121) }] }))).toThrow(/Titel muss 1–120 Zeichen haben/);
  });
  it('I8 wird beim Import absichtlich nicht geprüft: doppelte sortKeys in einer Zelle sind erlaubt', () => {
    const twin = { ...it0, id: 'i2' };
    expect(parseExportBundle(bundle({ items: [it0, twin] })).items).toHaveLength(2);
  });
});

describe('Dexie-Repository', () => {
  let n = 0;
  const make = () => createRepository(createDb(`test-${n++}`));

  it('speichert Meta, Items, Patches und Undo', async () => {
    const repo = make();
    const currentWeek = CURRENT_WEEK;
    const bundle = buildSeed({ ...DEFAULT_SEED, weeks: 2, cols: 2, perCell: 4, currentWeek, now: 1 });
    await repo.putColumns(bundle.columns);
    await repo.putTimeRanges(bundle.timeRanges);
    await repo.putSettings({ ...DEFAULT_SETTINGS, theme: 'deep' });
    await repo.putItems(bundle.items);
    const meta = await repo.loadMeta();
    expect(meta.columns).toHaveLength(2);
    expect(meta.settings.theme).toBe('deep');
    expect(await repo.countItems()).toBe(bundle.items.length);

    const first = bundle.items[0];
    const patch: Patch = { itemId: first.id, before: { title: first.title }, after: { title: 'Neu' } };
    await repo.applyPatches([patch]);
    const all = await repo.allItems();
    expect(all.find((i) => i.id === first.id)?.title).toBe('Neu');

    const undo = new UndoManager(repo, (ps) => repo.applyPatches(ps), 50);
    await undo.push({ id: 'u1', at: 1, label: 'Titel', patches: [patch] });
    expect(undo.canUndo).toBe(true);
    await undo.undo();
    expect((await repo.allItems()).find((i) => i.id === first.id)?.title).toBe(first.title);
    expect(undo.canRedo).toBe(true);
    await undo.redo();
    expect((await repo.allItems()).find((i) => i.id === first.id)?.title).toBe('Neu');
    expect(await repo.undo.all()).toHaveLength(1);
  });

  it('itemsInWeeks filtert nach Wochenbereich; Export/Import ist verlustfrei', async () => {
    const repo = make();
    const currentWeek = CURRENT_WEEK;
    const bundle = buildSeed({ ...DEFAULT_SEED, weeks: 4, startOffset: 0, cols: 1, perCell: 4, currentWeek, now: 1 });
    await repo.putColumns(bundle.columns);
    await repo.putTimeRanges(bundle.timeRanges);
    await repo.putItems(bundle.items);
    for (const d of bundle.documents) await repo.documents.put(d);
    for (const l of bundle.itemDocuments) await repo.documents.link(l);
    const two = await repo.itemsInWeeks(currentWeek, currentWeek);
    expect(two.every((i) => i.week === currentWeek)).toBe(true);
    expect(two.length).toBeGreaterThan(0);
    const json = await repo.exportJson();
    const repo2 = make();
    await repo2.importJson(json);
    expect(await repo2.countItems()).toBe(bundle.items.length);
    expect(JSON.parse(await repo2.exportJson()).items).toHaveLength(bundle.items.length);
  });

  it('Undo-Stapel wird auf 50 begrenzt', async () => {
    const repo = make();
    const undo = new UndoManager(repo, async () => {}, 50);
    for (let i = 0; i < 55; i++) await undo.push({ id: `u${i}`, at: i, label: 'x', patches: [] });
    expect(await repo.undo.all()).toHaveLength(50);
  });

  it('Undo nach Neustart: eine Löschung (before: undefined) überlebt die Persistenz und entfernt das Feld wieder', async () => {
    const name = `test-reopen-${n++}`;
    const repo = createRepository(createDb(name));
    const currentWeek = CURRENT_WEEK;
    const base: Item = { id: 'i1', title: 'Ohne Tag', columnId: 'c1', week: currentWeek, sortKey: 'a0', createdAt: 1, updatedAt: 1 };
    await repo.putItems([base]);
    const date = weekDays(currentWeek)[2];
    const after = placeOnDay(base, date);
    const patch: Patch = { itemId: 'i1', before: beforeOf(base, after), after };
    expect(patch.before).toEqual({ date: undefined, week: currentWeek });
    await repo.applyPatches([patch]);
    const undo1 = new UndoManager(repo, (ps) => repo.applyPatches(ps));
    await undo1.push({ id: 'u1', at: 1, label: 'Tag gesetzt', patches: [patch] });

    // Repository neu öffnen (gleiche Datenbank) — wie nach einem App-Neustart
    const repo2 = createRepository(createDb(name));
    const undo2 = new UndoManager(repo2, (ps) => repo2.applyPatches(ps));
    await undo2.load();
    expect(undo2.canUndo).toBe(true);
    const loaded = (await repo2.undo.all())[0];
    expect(loaded.patches[0].before).toEqual({ date: null, week: currentWeek }); // null statt verlorenem Schlüssel
    await undo2.undo();
    const restored = (await repo2.allItems()).find((i) => i.id === 'i1')!;
    expect(restored.date).toBeUndefined();
    expect('date' in restored).toBe(false);
    expect(await repo2.undo.all()).toHaveLength(0);
  });

  it('Undo-Eintrag mit Meta und Schnappschuss (kind delete) geht verlustfrei durchs Log; Altformat wird gelesen', async () => {
    const repo = make();
    const col: Column = { id: 'c9', name: 'Alt', colorKey: 'blue', order: 1, createdAt: 1, updatedAt: 1 };
    const snap: Item = { id: 'i9', title: 'Weg', columnId: 'c9', week: '2026-W41', sortKey: 'a0', createdAt: 1, updatedAt: 1 };
    const entry: UndoEntry = { id: 'u9', at: 9, label: 'Spalte gelöscht', kind: 'delete', patches: [], items: [snap], itemDocuments: [{ itemId: 'i9', documentId: 'd1', sort: 0 }], meta: { columns: [col] } };
    await repo.undo.push(entry);
    expect(await repo.undo.all()).toEqual([entry]);
    expect(deserializeUndoPayload('[{"itemId":"x","before":{},"after":{"title":"y"}}]')).toEqual({ patches: [{ itemId: 'x', before: {}, after: { title: 'y' } }] });
    expect(JSON.parse(serializeUndoPayload({ id: 'a', at: 1, label: 'l', patches: [{ itemId: 'x', before: { date: undefined }, after: { date: '2026-10-07' } }] }))).toEqual({
      patches: [{ itemId: 'x', before: { date: null }, after: { date: '2026-10-07' } }],
    });
  });

  it('UndoManager: scheitert das Anwenden, bleibt der Eintrag im Log', async () => {
    const repo = make();
    const undo = new UndoManager(repo, async () => {
      throw new Error('kaputt');
    });
    await undo.push({ id: 'u1', at: 1, label: 'x', patches: [{ itemId: 'i', before: {}, after: {} }] });
    await expect(undo.undo()).rejects.toThrow('kaputt');
    expect(undo.canUndo).toBe(true);
    expect(await repo.undo.all()).toHaveLength(1);
  });

  it('loadMeta mischt alte Settings-Zeilen mit den Defaults und übersteht korrupte Werte', async () => {
    const db = createDb(`test-settings-${n++}`);
    const repo = createRepository(db);
    await db.settings.put({ key: 'settings', value: '{"theme":"deep","unbekannt":1}' });
    const meta = await repo.loadMeta();
    expect(meta.settings.theme).toBe('deep');
    expect(Object.keys(meta.settings).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
    expect((meta.settings as unknown as Record<string, unknown>).unbekannt).toBeUndefined();
    await db.settings.put({ key: 'settings', value: '{kaputt' });
    expect((await repo.loadMeta()).settings).toEqual(DEFAULT_SETTINGS);
    expect(mergeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(mergeSettings({ snapMinutes: 5 }).snapMinutes).toBe(5);
    // Flags liegen neben dem Settings-Datensatz und tauchen nicht in den Settings auf
    await repo.writeFlag('seeded', '1');
    expect(await repo.readFlag('seeded')).toBe('1');
    expect(await repo.readFlag('gibt-es-nicht')).toBeUndefined();
  });

  it('r14-nf (Robin N305; L-78): the default edge is the right one again; a stored value stays – the settings are stored as a whole', async () => {
    expect(DEFAULT_SETTINGS.weekEdgeDirection).toBe('rightIsNext');
    // a device without stored settings, or with a record from before the field: the default
    expect(mergeSettings(undefined).weekEdgeDirection).toBe('rightIsNext');
    expect(mergeSettings({ snapMinutes: 5 }).weekEdgeDirection).toBe('rightIsNext');
    // a device that stored its settings once stored the whole object – its edge stays as it was (also one stored between r14-hw and
    // r14-nf)
    const db = createDb(`test-settings-${n++}`);
    const repo = createRepository(db);
    await repo.putSettings({ ...DEFAULT_SETTINGS, weekEdgeDirection: 'leftIsNext', hiddenColumnIds: ['c1'] });
    const stored = JSON.parse((await db.settings.get('settings'))!.value) as Record<string, unknown>;
    expect(stored.weekEdgeDirection).toBe('leftIsNext');
    expect((await repo.loadMeta()).settings.weekEdgeDirection).toBe('leftIsNext');
  });

  it('importJson prüft vor dem Löschen: ungültige Bundles lassen den Bestand unverändert', async () => {
    const repo = make();
    const currentWeek = CURRENT_WEEK;
    const bundle = buildSeed({ ...DEFAULT_SEED, weeks: 1, startOffset: 0, cols: 1, perCell: 4, currentWeek, now: 1 });
    await repo.putColumns(bundle.columns);
    await repo.putItems(bundle.items);
    const before = await repo.countItems();
    await expect(repo.importJson('{}')).rejects.toThrow(/Version/);
    await expect(repo.importJson('nicht json')).rejects.toThrow(/JSON/);
    await expect(repo.importJson(JSON.stringify({ version: 1, columns: [], timeRanges: [], items: [], documents: [] }))).rejects.toThrow(/itemDocuments/);
    const broken = JSON.parse(await repo.exportJson());
    broken.items[0].date = 'kein-datum';
    await expect(repo.importJson(JSON.stringify(broken))).rejects.toThrow(/Datum/);
    expect(await repo.countItems()).toBe(before);
    expect((await repo.loadMeta()).columns).toHaveLength(1);
  });

  it('importJson mit überlappenden Zeitbereichen wirft (I7); Bestand und Zeitbereiche bleiben', async () => {
    const repo = make();
    const bundle = buildSeed({ ...DEFAULT_SEED, weeks: 1, startOffset: 0, cols: 1, perCell: 4, currentWeek: CURRENT_WEEK, now: 1 });
    await repo.putColumns(bundle.columns);
    await repo.putTimeRanges(bundle.timeRanges);
    await repo.putItems(bundle.items);
    const good = JSON.parse(await repo.exportJson());
    const overlapping = { ...good, timeRanges: [...good.timeRanges, { id: 'tr-x', name: 'Mittag', from: '11:00', to: '14:00', order: 9 }] };
    await expect(repo.importJson(JSON.stringify(overlapping))).rejects.toThrow(/überschneiden sich/);
    const reversed = { ...good, timeRanges: good.timeRanges.map((t: TimeRange, i: number) => (i === 0 ? { ...t, from: t.to, to: t.from } : t)) };
    await expect(repo.importJson(JSON.stringify(reversed))).rejects.toThrow(/Bis muss nach Von liegen/);
    expect(await repo.countItems()).toBe(bundle.items.length);
    expect((await repo.loadMeta()).timeRanges).toEqual(bundle.timeRanges);
    // berührende Bereiche (12:00–13:00 zwischen Vormittag und Nachmittag) sind gültig
    const touching = { ...good, timeRanges: [...good.timeRanges, { id: 'tr-m', name: 'Mittag', from: '12:00', to: '13:00', order: 9 }] };
    await repo.importJson(JSON.stringify(touching));
    expect((await repo.loadMeta()).timeRanges).toHaveLength(4);
  });

  it('Dokumente: forItem sortiert nach sort, linksFor, unlink; deleteItems räumt Verknüpfungen ab', async () => {
    const repo = make();
    const doc = (id: string) => ({ id, title: id, markdown: `# ${id}`, createdAt: 1, updatedAt: 1 });
    const base: Item = { id: 'i1', title: 'A', columnId: 'c1', week: CURRENT_WEEK, sortKey: 'a0', createdAt: 1, updatedAt: 1 };
    await repo.putItems([base, { ...base, id: 'i2', sortKey: 'a1' }]);
    for (const id of ['d1', 'd2', 'd3']) await repo.documents.put(doc(id));
    await repo.documents.link({ itemId: 'i1', documentId: 'd2', sort: 2 });
    await repo.documents.link({ itemId: 'i1', documentId: 'd1', sort: 1 });
    await repo.documents.link({ itemId: 'i1', documentId: 'gibt-es-nicht', sort: 3 }); // verwaiste Verknüpfung
    await repo.documents.link({ itemId: 'i2', documentId: 'd3', sort: 0 });
    expect((await repo.documents.forItem('i1')).map((d) => d.id)).toEqual(['d1', 'd2']);
    expect(await repo.documents.get('d3')).toEqual(doc('d3'));
    expect(await repo.documents.get('weg')).toBeUndefined();
    expect(await repo.documents.linksFor([])).toEqual([]);
    expect((await repo.documents.linksFor(['i1', 'i2'])).map((l) => l.documentId).sort()).toEqual(['d1', 'd2', 'd3', 'gibt-es-nicht']);

    await repo.documents.unlink('i1', 'd2');
    expect((await repo.documents.forItem('i1')).map((d) => d.id)).toEqual(['d1']);
    expect(await repo.documents.get('d2')).toBeDefined(); // unlink löscht nur die Verknüpfung

    await repo.deleteItems(['i1']);
    expect((await repo.allItems()).map((i) => i.id)).toEqual(['i2']);
    expect(await repo.documents.linksFor(['i1'])).toEqual([]);
    expect(await repo.documents.linksFor(['i2'])).toHaveLength(1);
  });

  it('deleteColumn, deleteTimeRange und reset', async () => {
    const repo = make();
    const bundle = buildSeed({ ...DEFAULT_SEED, weeks: 1, startOffset: 0, cols: 3, perCell: 2, currentWeek: CURRENT_WEEK, now: 1 });
    await repo.putColumns(bundle.columns);
    await repo.putTimeRanges(bundle.timeRanges);
    await repo.putItems(bundle.items);
    await repo.writeFlag(SEEDED_FLAG, '1');
    await repo.deleteColumn(bundle.columns[1].id);
    await repo.deleteTimeRange(bundle.timeRanges[0].id);
    const meta = await repo.loadMeta();
    expect(meta.columns.map((c) => c.id)).toEqual([bundle.columns[0].id, bundle.columns[2].id]); // nach order
    expect(meta.timeRanges.map((t) => t.id)).toEqual(bundle.timeRanges.slice(1).map((t) => t.id));
    await repo.undo.push({ id: 'u1', at: 1, label: 'x', patches: [] });
    await repo.reset();
    expect(await repo.countItems()).toBe(0);
    expect((await repo.loadMeta()).columns).toEqual([]);
    expect(await repo.readFlag(SEEDED_FLAG)).toBeUndefined();
    expect(await repo.undo.all()).toEqual([]);
    expect(await repo.undo.pop()).toBeUndefined();
  });

  it('exportJson: Perf-HUD wandert nicht mit, Flags stehen nicht im Export', async () => {
    const repo = make();
    await repo.putSettings({ ...DEFAULT_SETTINGS, hud: true, theme: 'lite' });
    await repo.writeFlag(SEEDED_FLAG, '1');
    const exported = JSON.parse(await repo.exportJson());
    expect(exported.version).toBe(1);
    expect(exported.settings.hud).toBe(false);
    expect(exported.settings.theme).toBe('lite');
    expect(Object.keys(exported.settings)).not.toContain(SEEDED_FLAG);
    expect(SETTINGS_KEY).toBe('settings');
  });

  it('getDb liefert einen Singleton mit Namen „boardy“', () => {
    const db = getDb();
    expect(getDb()).toBe(db);
    expect(db.name).toBe('boardy');
  });
});

// Vertrag beider Implementierungen (repositoryContract.ts): applyPatches samt Undo-Eintrag, undo.trim, documents.delete –
// hier gegen Dexie; gegen den nativen Adapter in nativeRepository.test.ts (node:sqlite, r12fs/fs10).
let contractDb = 0;
const contractDbs = new WeakMap<Repository, AppDb>();
describeRepositoryContract(
  'Dexie (fake-indexeddb)',
  () => {
    const db = createDb(`contract-${contractDb++}`);
    const repo = createRepository(db);
    contractDbs.set(repo, db);
    return repo;
  },
  async (repo, id, preview) => {
    await contractDbs.get(repo)?.document_meta.update(id, { preview });
  },
);

describe('UndoManager', () => {
  let n = 0;
  const make = () => createRepository(createDb(`undo-${n++}`));
  const entry = (id: string, label = id): UndoEntry => ({ id, at: 1, label, patches: [{ itemId: 'i', before: { title: 'alt' }, after: { title: id } }] });

  it('invertPatches tauscht Vorher/Nachher und kehrt die Reihenfolge um', () => {
    const ps: Patch[] = [
      { itemId: 'a', before: { title: 'A0' }, after: { title: 'A1' } },
      { itemId: 'b', before: { date: undefined }, after: { date: '2026-10-07' } },
    ];
    expect(invertPatches(ps)).toEqual([
      { itemId: 'b', before: { date: '2026-10-07' }, after: { date: undefined } },
      { itemId: 'a', before: { title: 'A1' }, after: { title: 'A0' } },
    ]);
    expect(invertPatches(invertPatches(ps))).toEqual(ps);
  });

  it('lastLabel, peek und subscribe folgen dem Stapel; push leert Redo', async () => {
    const undo = new UndoManager(make(), async () => {});
    let calls = 0;
    const off = undo.subscribe(() => calls++);
    expect(undo.lastLabel).toBeUndefined();
    expect(undo.peek()).toBeUndefined();
    expect(await undo.undo()).toBeUndefined();
    expect(await undo.redo()).toBeUndefined();
    await undo.push(entry('u1', 'Verschoben'));
    await undo.push(entry('u2', 'Titel geändert'));
    expect(undo.lastLabel).toBe('Titel geändert');
    expect(undo.peek()?.id).toBe('u2');
    expect((await undo.undo())?.id).toBe('u2');
    expect(undo.lastLabel).toBe('Verschoben');
    expect(undo.canRedo).toBe(true);
    await undo.push(entry('u3'));
    expect(undo.canRedo).toBe(false);
    expect(calls).toBe(4);
    off();
    await undo.push(entry('u4'));
    expect(calls).toBe(4);
  });

  it('push mit logged: schreibt den Eintrag nicht noch einmal ins Log, kürzt aber, leert Redo und meldet', async () => {
    const repo = make();
    const undo = new UndoManager(repo, async () => {}, 3);
    let calls = 0;
    undo.subscribe(() => calls++);
    // wie applyAction: Patches und Eintrag in EINER Transaktion, danach nur noch auf den Stapel
    for (let i = 0; i < 4; i++) {
      const e = entry(`u${i}`);
      await repo.applyPatches([], e);
      await undo.push(e, { logged: true });
    }
    expect((await repo.undo.all()).map((e) => e.id)).toEqual(['u1', 'u2', 'u3']); // keine Dublette, auf max gekürzt
    expect(undo.peek()?.id).toBe('u3');
    expect(calls).toBe(4);
    // Undo nimmt ihn aus dem Log, Redo schreibt ihn wieder (ohne logged); ein neuer geloggter Eintrag leert Redo
    await undo.undo();
    expect((await repo.undo.all()).map((e) => e.id)).toEqual(['u1', 'u2']);
    await undo.redo();
    expect((await repo.undo.all()).map((e) => e.id)).toEqual(['u1', 'u2', 'u3']);
    await undo.undo();
    const e4 = entry('u4');
    await repo.applyPatches([], e4);
    await undo.push(e4, { logged: true });
    expect(undo.canRedo).toBe(false);
    expect((await repo.undo.all()).map((e) => e.id)).toEqual(['u1', 'u2', 'u4']);
    // ohne logged schreibt push selbst (wie bisher)
    await undo.push(entry('u5'));
    expect((await repo.undo.all()).map((e) => e.id)).toEqual(['u2', 'u4', 'u5']);
  });

  it('discardUndo/discardRedo verwerfen den obersten Eintrag ohne Anwenden (Ziel ungültig); peekRedo zeigt den nächsten Redo', async () => {
    const repo = make();
    const applied: string[] = [];
    const undo = new UndoManager(repo, async (ps) => {
      applied.push(...ps.map((p) => String(p.after.title)));
    });
    let calls = 0;
    undo.subscribe(() => calls++);
    expect(await undo.discardUndo()).toBeUndefined();
    expect(undo.discardRedo()).toBeUndefined();
    expect(undo.peekRedo()).toBeUndefined();
    expect(calls).toBe(0); // nichts verworfen, nichts gemeldet
    await undo.push(entry('u1'));
    await undo.push(entry('u2'));
    await undo.push(entry('u3'));
    await undo.undo(); // u3 → Redo
    expect(undo.peekRedo()?.id).toBe('u3');
    applied.length = 0;
    calls = 0;

    expect((await undo.discardUndo())?.id).toBe('u2');
    expect(applied).toEqual([]); // nicht angewandt
    expect(undo.peek()?.id).toBe('u1');
    expect((await repo.undo.all()).map((e) => e.id)).toEqual(['u1']); // auch aus dem Log
    expect(undo.peekRedo()?.id).toBe('u3'); // Redo bleibt unberührt
    expect(undo.discardRedo()?.id).toBe('u3');
    expect(undo.canRedo).toBe(false);
    expect(applied).toEqual([]);
    expect(calls).toBe(2);
  });

  it('begrenzt auch im Speicher auf max und lädt den persistierten Stapel', async () => {
    const repo = make();
    const undo = new UndoManager(repo, async () => {}, 3);
    for (let i = 0; i < 5; i++) await undo.push(entry(`u${i}`));
    expect((await repo.undo.all()).map((e) => e.id)).toEqual(['u2', 'u3', 'u4']);
    const reloaded = new UndoManager(repo, async () => {}, 3);
    expect(reloaded.canUndo).toBe(false);
    await reloaded.load();
    expect(reloaded.lastLabel).toBe('u4');
    expect(UNDO_MAX).toBe(50);
  });

  it('Löschung (kind delete, Meta): Undo stellt Stammdaten und Elemente VOR den Patches her, Redo löscht danach', async () => {
    const calls: string[] = [];
    const col: Column = { id: 'c9', name: 'Alt', colorKey: 'blue', order: 1, createdAt: 1, updatedAt: 1 };
    const snap: Item = { id: 'i9', title: 'Weg', columnId: 'c9', week: CURRENT_WEEK, sortKey: 'a0', createdAt: 1, updatedAt: 1 };
    const undo = new UndoManager(make(), {
      applyPatches: (ps) => void calls.push(`patches:${ps.map((p) => p.after.title).join(',')}`),
      restoreMeta: (m) => void calls.push(`restoreMeta:${m.columns?.map((c) => c.id).join(',')}`),
      deleteMeta: (m) => void calls.push(`deleteMeta:${m.columns?.map((c) => c.id).join(',')}`),
      restoreItems: (items, links) => void calls.push(`restoreItems:${items.map((i) => i.id).join(',')}/${links.length}`),
      deleteItems: (ids) => void calls.push(`deleteItems:${ids.join(',')}`),
    });
    await undo.push({
      id: 'u1',
      at: 1,
      label: 'Spalte gelöscht',
      kind: 'delete',
      meta: { columns: [col] },
      items: [snap],
      itemDocuments: [{ itemId: 'i9', documentId: 'd1', sort: 0 }],
      patches: [{ itemId: 'i1', before: { title: 'vorher' }, after: { title: 'nachher' } }],
    });
    await undo.undo();
    expect(calls).toEqual(['restoreMeta:c9', 'restoreItems:i9/1', 'patches:vorher']);
    calls.length = 0;
    await undo.redo();
    expect(calls).toEqual(['patches:nachher', 'deleteItems:i9', 'deleteMeta:c9']);
  });

  it('Löschung ohne Schnappschuss: Hooks bekommen leere Listen; fehlende Hooks werden übersprungen', async () => {
    const calls: string[] = [];
    const withHooks = new UndoManager(make(), {
      applyPatches: () => void calls.push('patches'),
      restoreItems: (items, links) => void calls.push(`restore:${items.length}/${links.length}`),
      deleteItems: (ids) => void calls.push(`delete:${ids.length}`),
    });
    await withHooks.push({ id: 'u1', at: 1, label: 'Gelöscht', kind: 'delete', patches: [] });
    await withHooks.undo();
    await withHooks.redo();
    expect(calls).toEqual(['restore:0/0', 'patches', 'patches', 'delete:0']);

    const bare = new UndoManager(make(), async () => {});
    await bare.push({ id: 'u2', at: 1, label: 'Spalte gelöscht', kind: 'delete', meta: { columns: [] }, patches: [] });
    expect((await bare.undo())?.id).toBe('u2');
    expect((await bare.redo())?.id).toBe('u2');
  });

  it('deserializeUndoPayload übersteht null und kaputte Patch-Felder', () => {
    expect(deserializeUndoPayload('null')).toEqual({ patches: [] });
    expect(deserializeUndoPayload('{"patches":"kaputt","kind":"unbekannt"}')).toEqual({ patches: [] });
    expect(deserializeUndoPayload('{"patches":[],"kind":"delete","items":[],"itemDocuments":[],"meta":{}}')).toEqual({
      patches: [],
      kind: 'delete',
      items: [],
      itemDocuments: [],
      meta: {},
    });
  });
});

beforeEach(() => {
  // fake-indexeddb ist global; jede Repository-Instanz bekommt einen eigenen DB-Namen.
});
