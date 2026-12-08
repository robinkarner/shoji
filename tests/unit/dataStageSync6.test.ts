// Data stage sync schema 6 (r13-g17; G17-E1 to E4, ADR 0021): the new fields and their checks with the limits of the Abnahme –
// a label's shade (LABEL_SHADE 1–10), an item's estimated duration (ITEM_DURATION 5–1439), the series' note (text; on a later
// section no error), the column kind „Heute“ (exactly one compartment without a weekday) – and two concurrent changes on two
// devices as the app writes them (diffToOps), merged in both orders: „Ab hier“ on A against the series' note on B (both go
// through), a duration on A against a clock time on B (the younger placement wins as a whole). The time ranges of the sync
// (CAL-26) are in timeRangeSettle.property.test.ts, the lines of an app with schema 5 in syncOldLines.test.ts.
// G17 requirements 5 and 6: exchange and backups with and without the new fields – JSON export, package (daten.json), the web
// repository (Dexie) and a daily backup in parts restored into a fresh database give back the same data set; the checks name the
// label or the item; „Als Kopie“ keeps the series' note, the duration and the shade; seriesNoteOf and shownNote/hasShortNote with
// the series' note (the calendar export with it: ics.test.ts).

import { describe, expect, it } from 'vitest';

import { defaultCanvas } from '../../src/core/canvas/cardRules';
import { APP_NAME } from '../../src/core/domain/appName';
import { hasShortNote, seriesNoteOf, shownNote } from '../../src/core/domain/shortNote';
import { columnSlotErrors, slotModeOf } from '../../src/core/domain/slots';
import { type Column, DEFAULT_SETTINGS, type Item, type Label, type Recurrence } from '../../src/core/domain/types';
import { validateItem, validateLabel, validateRecurrence } from '../../src/core/domain/validate';
import { buildPackageFiles } from '../../src/core/exchange/exportPackage';
import { planImport } from '../../src/core/exchange/importModes';
import { readImport } from '../../src/core/exchange/importPackage';
import { writeZip } from '../../src/core/exchange/zip';
import { splitSeries } from '../../src/core/recurrence/splitSeries';
import { rawTableCounts, type BackupMeta } from '../../src/core/store/backup';
import { assembleBackup, partHash, partText, planBackupParts } from '../../src/core/store/backups';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { type ExportBundle, parseExportBundle } from '../../src/core/store/repository';
import { canonicalJson } from '../../src/core/sync/canonical';
import { readBackupTables } from '../../src/platform/backups/tables.web';
import { packHlc } from '../../src/core/sync/hlc';
import { createLogLine } from '../../src/core/sync/logCodec';
import { materialize } from '../../src/core/sync/materialize';
import { mergeLines } from '../../src/core/sync/merge';
import { checkOp, diffToOps } from '../../src/core/sync/ops';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import type { LogLine } from '../../src/core/sync/types';

const T = Date.UTC(2026, 9, 9, 12, 0, 0);
const COLUMN: Column = { id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: T, updatedAt: T };
const ITEM: Item = { id: 'i1', title: 'Steuer machen', columnId: 'c1', week: '2026-W41', sortKey: 'a0', createdAt: T, updatedAt: T };
const LABEL: Label = { id: 'l1', name: 'Prüfung', icon: 'flag', columnId: 'c1', order: 0, createdAt: T, updatedAt: T };
const SECTION: Recurrence = { id: 'r1', seriesId: 'r1', title: 'Laufen', columnId: 'c1', unit: 'week', every: 1, weekdays: [1, 3], from: '2026-10-05', createdAt: T, updatedAt: T };
const ctx = { columns: [COLUMN], timeRanges: [] };

describe('fields and checks of sync schema 6 (G17-E1 to E4)', () => {
  it('Item.durationMin: a whole number 5 to 1439 – 4, 1440 and 30.5 are errors; next to a clock time no error', () => {
    const codes = (durationMin: number) => validateItem({ ...ITEM, durationMin }, ctx).map((e) => e.code);
    for (const ok of [5, 30, 1439]) expect(codes(ok), String(ok)).toEqual([]);
    for (const bad of [4, 1440, 30.5, 0, -15, Number.NaN]) expect(codes(bad), String(bad)).toEqual(['DURATION_INVALID']);
    expect(validateItem({ ...ITEM, durationMin: 4 }, ctx)[0].message).toBe('Dauer muss 5 bis 1439 Minuten sein');
    expect(validateItem({ ...ITEM, date: '2026-10-07', start: '09:00', end: '10:00', durationMin: 45 }, ctx)).toEqual([]);
    expect(validateItem(ITEM, ctx)).toEqual([]);
  });

  it('Label.shade: a whole number 1 to 10 – 0, 11 and 2.5 are errors; absent = the default', () => {
    const codes = (shade: number) => validateLabel({ ...LABEL, shade }).map((e) => e.code);
    for (const ok of [1, 5, 10]) expect(codes(ok), String(ok)).toEqual([]);
    for (const bad of [0, 11, 2.5, -1]) expect(codes(bad), String(bad)).toEqual(['LABEL_SHADE']);
    expect(validateLabel({ ...LABEL, shade: 11 })[0].message).toBe('Stufe der Kategorie muss 1 bis 10 sein');
    expect(validateLabel(LABEL)).toEqual([]);
  });

  it('Recurrence.note: text like Item.note, no length rule; on a later section no error (it is passed over when read)', () => {
    expect(validateRecurrence({ ...SECTION, note: 'Laufschuhe mitnehmen' }, ctx)).toEqual([]);
    expect(validateRecurrence({ ...SECTION, note: 'x'.repeat(5000) }, ctx)).toEqual([]);
    const later: Recurrence = { ...SECTION, id: 'r1~2026-10-28', from: '2026-10-28', note: 'eine Notiz am späteren Abschnitt' };
    expect(validateRecurrence(later, ctx)).toEqual([]);
    expect(validateRecurrence({ ...SECTION, note: 42 as unknown as string }, ctx).map((e) => e.code)).toEqual(['REC_NOTE']);
  });

  it('the kind „Heute“: exactly one compartment without a weekday; read as „today“, an unknown kind still an error', () => {
    const today = (slots: Column['slots']) => columnSlotErrors({ slots, slotMode: 'today' });
    expect(today([{ id: 'h', label: 'Heute' }])).toEqual([]);
    expect(today([])).toEqual(['Heute: genau ein Fach ohne Wochentag']);
    expect(today([{ id: 'h', label: 'Heute' }, { id: 'x', label: 'Später' }])).toEqual(['Heute: genau ein Fach ohne Wochentag']);
    expect(today([{ id: 'h', label: 'Heute', weekday: 3 }])).toEqual(['Heute: genau ein Fach ohne Wochentag']);
    expect(slotModeOf({ slots: [{ id: 'h', label: 'Heute' }], slotMode: 'today' })).toBe('today');
    expect(columnSlotErrors({ slots: [{ id: 'h', label: 'Heute' }], slotMode: 'morgen' })).toEqual(['Art der Fächer ist unbekannt']);
    // the other kinds keep their rules (a „today“ value never reads as a project)
    expect(columnSlotErrors({ slots: [{ id: 'p', label: 'Plan' }], slotMode: 'stages' })).toEqual(['Projekt: 2 bis 6 Stufen']);
  });
});

/** Lines of a device: its ops (diffToOps, as the app writes a change) with running sequence numbers. */
function linesOf(before: SyncData, after: SyncData, wall: number, device: string, seqs: Map<string, number>): LogLine[] {
  return diffToOps(before, after, packHlc({ wall, counter: 0, node: device }), device).map((op) => {
    expect(checkOp(op)).toBeUndefined();
    const seq = (seqs.get(device) ?? 0) + 1;
    seqs.set(device, seq);
    return createLogLine(op, seq);
  });
}

/** The merged state in both orders of the lines (every device computes the same: A and B equal); nothing invalid. */
function merged(lines: readonly LogLine[]): SyncData {
  const results = [lines, [...lines].reverse()].map((ls) => materialize(mergeLines(undefined, ls)));
  expect(results[1].data).toEqual(results[0].data);
  for (const r of results) expect(r.invalid).toEqual([]);
  return results[0].data;
}

describe('concurrent changes of sync schema 6 on two devices', () => {
  const base: SyncData = { ...emptySyncData(), columns: [COLUMN], items: [ITEM], recurrences: [SECTION] };

  it('„Ab hier“ on A against the series’ note on B: both go through, in either order of the writes', () => {
    const split = splitSeries([SECTION], '2026-10-26', { now: T + 10, change: { weekdays: [2, 4] } });
    expect(split?.map((s) => s.id)).toEqual(['r1', 'r1~2026-10-26']);
    for (const [wallA, wallB] of [
      [T + 10, T + 20],
      [T + 20, T + 10],
    ]) {
      const seqs = new Map<string, number>();
      const a: SyncData = { ...base, recurrences: split! };
      const b: SyncData = { ...base, recurrences: [{ ...SECTION, note: 'Laufschuhe mitnehmen', updatedAt: wallB }] };
      const data = merged([...linesOf(emptySyncData(), base, T, 'dev-c', seqs), ...linesOf(base, a, wallA, 'dev-a', seqs), ...linesOf(base, b, wallB, 'dev-b', seqs)]);
      const first = data.recurrences.find((r) => r.id === 'r1')!;
      expect(first.until, `A at ${wallA - T}`).toBe('2026-10-25');
      expect(first.note, `B at ${wallB - T}`).toBe('Laufschuhe mitnehmen');
      expect(data.recurrences.find((r) => r.id === 'r1~2026-10-26')).toMatchObject({ from: '2026-10-26', weekdays: [2, 4] });
    }
  });

  it('a duration on A against a clock time on B: the younger placement wins as a whole, A and B the same', () => {
    const a: SyncData = { ...base, items: [{ ...ITEM, durationMin: 45 }] };
    const b: SyncData = { ...base, items: [{ ...ITEM, date: '2026-10-07', start: '09:00', end: '10:30' }] };
    const run = (wallA: number, wallB: number) => {
      const seqs = new Map<string, number>();
      return merged([...linesOf(emptySyncData(), base, T, 'dev-c', seqs), ...linesOf(base, a, wallA, 'dev-a', seqs), ...linesOf(base, b, wallB, 'dev-b', seqs)]).items[0];
    };
    const clockYounger = run(T + 10, T + 20);
    expect(clockYounger).toMatchObject({ date: '2026-10-07', start: '09:00', end: '10:30' });
    expect(clockYounger.durationMin).toBeUndefined();
    const durationYounger = run(T + 20, T + 10);
    expect(durationYounger.durationMin).toBe(45);
    expect([durationYounger.date, durationYounger.start, durationYounger.end]).toEqual([undefined, undefined, undefined]);
  });
});

describe('the series’ note as it is read (G17-E3, requirement 6)', () => {
  const first: Recurrence = { ...SECTION, note: 'Laufschuhe mitnehmen' };
  const later: Recurrence = { ...SECTION, id: 'r1~2026-10-28', from: '2026-10-28', note: 'eine alte Notiz am späteren Abschnitt' };

  it('seriesNoteOf reads the first section only (id = series id), from a list or the store’s map; a later section’s note is passed over', () => {
    expect(seriesNoteOf([later, first], 'r1')).toBe('Laufschuhe mitnehmen');
    expect(seriesNoteOf(new Map([first, later].map((r) => [r.id, r] as const)), 'r1')).toBe('Laufschuhe mitnehmen');
    expect(seriesNoteOf([later], 'r1')).toBeUndefined();
    expect(seriesNoteOf([SECTION, later], 'r1')).toBeUndefined();
    expect(seriesNoteOf([first], undefined)).toBeUndefined();
    expect(seriesNoteOf([first], 'r2')).toBeUndefined();
    // „Ab hier“: the first section stays the one read. R13-G24-B2 (L-78; before: the new section carried a copy of the note,
    // now it carries none – one stored source); an old copy from a stand before is still passed over
    const split = splitSeries([first], '2026-10-26', { now: T + 10, change: { weekdays: [2, 4] } })!;
    expect('note' in split[1]).toBe(false);
    expect(seriesNoteOf(split, 'r1')).toBe('Laufschuhe mitnehmen');
    expect(seriesNoteOf([{ ...split[1], note: 'später geändert' }, split[0]], 'r1')).toBe('Laufschuhe mitnehmen');
  });

  it('shownNote and hasShortNote: the item’s own note first (white space is none), else the series’; without it exactly as before', () => {
    expect(shownNote({}, 'Laufschuhe')).toBe('Laufschuhe');
    expect(shownNote({ note: 'Mit Anna' }, 'Laufschuhe')).toBe('Mit Anna');
    expect(shownNote({ note: ' \n ' }, 'Laufschuhe')).toBe('Laufschuhe');
    expect(hasShortNote({}, 'Laufschuhe')).toBe(true);
    expect(hasShortNote({}, '  ')).toBe(false);
    expect(hasShortNote({ note: 'x' }, undefined)).toBe(true);
    // the callers of today (no second argument): unchanged
    expect(shownNote({ note: ' \n ' })).toBe(' \n ');
    expect(shownNote({})).toBe('');
    expect(hasShortNote({})).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// Exchange and backups (requirement 5)
// ---------------------------------------------------------------------------------------------------------------------------

const TODAY_COLUMN: Column = { id: 'c2', name: 'Tag', colorKey: 'red', order: 1, slots: [{ id: 'h', label: 'Heute' }], slotMode: 'today', createdAt: T, updatedAt: T };

/** A data set with every field of sync schema 6: a label with a shade, a column „Heute“, a series with its note (and a stale one on a later section), an item with a duration. */
function g17Bundle(): ExportBundle {
  const [first, tail] = splitSeries([{ ...SECTION, note: 'Laufschuhe mitnehmen' }], '2026-10-26', { now: T + 10, change: { weekdays: [2, 4] } })!;
  return {
    version: 1,
    exportedAt: T,
    columns: [COLUMN, TODAY_COLUMN],
    timeRanges: [{ id: 't1', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 }],
    settings: DEFAULT_SETTINGS,
    items: [
      { ...ITEM, durationMin: 45, labelId: 'l1' },
      { ...ITEM, id: 'i2', title: 'Heute erledigen', columnId: 'c2', date: '2026-10-09', sortKey: 'a1' },
      { ...ITEM, id: 'i3', title: 'Anruf', date: '2026-10-08', start: '09:00', end: '09:30', durationMin: 20, sortKey: 'a2' },
      { ...ITEM, id: 'r1', title: 'Laufen', recurrenceId: 'r1', sortKey: 'a3' },
    ],
    documents: [],
    itemDocuments: [],
    canvases: [defaultCanvas()],
    canvasCards: [],
    assets: [],
    labels: [{ ...LABEL, shade: 7 }],
    recurrences: [first, { ...tail, note: 'eine alte Notiz am späteren Abschnitt' }],
    recurrenceDays: [],
    canvasEdges: [],
  };
}

/** The same data set as an app before sync schema 6 writes it: no duration, shade or series' note, the column with its own compartment. */
function oldBundle(): ExportBundle {
  const b = g17Bundle();
  return {
    ...b,
    columns: b.columns.map(({ slotMode: _m, ...c }) => (c.id === 'c2' ? { ...c, slots: [{ id: 'h', label: 'Heute' }] } : c)),
    items: b.items.map(({ durationMin: _d, ...it }) => it),
    labels: b.labels.map(({ shade: _s, ...l }) => l),
    recurrences: b.recurrences.map(({ note: _n, ...r }) => r),
  };
}

const LIST_KEYS = ['columns', 'timeRanges', 'items', 'labels', 'recurrences', 'recurrenceDays', 'canvasEdges'] as const;
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/** The lists of a data set in a canonical form (sorted by id): equal = 0 differences. */
const listsOf = (b: ExportBundle) => canonicalJson(LIST_KEYS.map((k) => [...(b[k] as { id: string }[])].sort(byId)));

let dbs = 0;

describe('exchange and backups with and without the new fields (requirement 5)', () => {
  for (const [name, make] of [
    ['with the fields of sync schema 6', g17Bundle],
    ['without them (an export of an older app)', oldBundle],
  ] as const) {
    it(`${name}: JSON export → import, package (daten.json) → import: 0 differences, no field skipped`, () => {
      const b = make();
      expect(listsOf(parseExportBundle(JSON.stringify(b)))).toBe(listsOf(b));
      const { files, manifest } = buildPackageFiles({ bundle: b, exportedAt: T, app: { name: APP_NAME, version: 'test' }, exportedLabel: '09.10.2026' });
      expect(manifest.formatVersion).toBe(2);
      const source = readImport([{ name: 'paket.zip', bytes: writeZip(files, T) }]);
      expect(source.kind).toBe('package');
      if (source.kind !== 'package') return;
      expect(source.skippedFields).toEqual([]);
      expect(listsOf(source.bundle)).toBe(listsOf(b));
    });

    it(`${name}: the web database (import, export) and a daily backup in parts restored into a fresh database: 0 differences`, async () => {
      const b = make();
      const db = createDb(`g17-backup-${dbs++}`);
      const repo = createRepository(db);
      await repo.importJson(JSON.stringify(b));
      expect(listsOf(parseExportBundle(await repo.exportJson()))).toBe(listsOf(b));
      // the daily backup (r13-k3): the raw tables in parts, put together, restored the way „Wiederherstellen“ does (importJson)
      const { version, tables } = await readBackupTables(undefined, db);
      const plan = planBackupParts(tables);
      const texts = plan.map((p) => partText(p.rows));
      const head: BackupMeta = {
        id: 'b',
        kind: 'taeglich',
        name: 'taeglich',
        at: T,
        fromVersion: version,
        toVersion: version,
        counts: rawTableCounts(tables),
        parts: plan.map((p, i) => ({ key: p.key, rows: p.rows.length, chars: texts[i].length, hash: partHash(texts[i]) })),
      };
      const restored = createRepository(createDb(`g17-restore-${dbs++}`));
      await restored.importJson(JSON.stringify(assembleBackup(head, texts)));
      expect(listsOf(parseExportBundle(await restored.exportJson()))).toBe(listsOf(b));
      db.close();
    });
  }

  it('the checks: a shade outside 1–10 names the label, a duration outside 5–1439 the item – in JSON and in a package; missing fields are fine', () => {
    const withShade = (shade: number) => ({ ...g17Bundle(), labels: [{ ...LABEL, shade }] });
    const withDuration = (durationMin: number) => ({ ...g17Bundle(), items: [{ ...ITEM, durationMin }] });
    for (const shade of [0, 11, 2.5]) expect(() => parseExportBundle(JSON.stringify(withShade(shade))), String(shade)).toThrow('Kategorie „Prüfung“: Stufe der Kategorie muss 1 bis 10 sein');
    for (const d of [4, 1440, 30.5]) expect(() => parseExportBundle(JSON.stringify(withDuration(d))), String(d)).toThrow('Element „Steuer machen“: Dauer muss 5 bis 1439 Minuten sein');
    for (const shade of [1, 10]) expect(parseExportBundle(JSON.stringify(withShade(shade))).labels[0].shade).toBe(shade);
    for (const d of [5, 1439]) expect(parseExportBundle(JSON.stringify(withDuration(d))).items[0].durationMin).toBe(d);
    const pack = (bundle: ExportBundle) => readImport([{ name: 'paket.zip', bytes: writeZip(buildPackageFiles({ bundle, exportedAt: T, app: { name: APP_NAME, version: 'test' }, exportedLabel: '' }).files, T) }]);
    expect(() => pack(withShade(11))).toThrow('Kategorie „Prüfung“: Stufe der Kategorie muss 1 bis 10 sein');
    expect(() => pack(withDuration(1440))).toThrow('Element „Steuer machen“: Dauer muss 5 bis 1439 Minuten sein');
    // missing = the default (shade), none (note, duration); a series' note on a later section is no error
    const parsed = parseExportBundle(JSON.stringify(oldBundle()));
    expect(parsed.labels[0].shade).toBeUndefined();
    expect(parsed.items.every((i) => i.durationMin === undefined)).toBe(true);
    expect(parseExportBundle(JSON.stringify(g17Bundle())).recurrences.map((r) => r.note)).toEqual(['Laufschuhe mitnehmen', 'eine alte Notiz am späteren Abschnitt']);
  });

  it('„Als Kopie“ keeps the series’ note on the copy’s first section, the duration, the shade and the column „Heute“', () => {
    let k = 0;
    const empty: ExportBundle = { ...g17Bundle(), columns: [], timeRanges: [], items: [], labels: [], recurrences: [] };
    const { bundle } = planImport(empty, { kind: 'backup', bundle: g17Bundle() }, 'copy', { newId: () => `n${++k}`, label: () => '', now: T });
    const sid = bundle.recurrences[0].seriesId;
    expect(sid).not.toBe('r1');
    expect(seriesNoteOf(bundle.recurrences, sid)).toBe('Laufschuhe mitnehmen');
    expect(bundle.items.find((i) => i.title === 'Steuer machen')?.durationMin).toBe(45);
    expect(bundle.items.find((i) => i.title === 'Anruf')?.durationMin).toBe(20);
    expect(bundle.labels.map((l) => l.shade)).toEqual([7]);
    expect(bundle.columns.find((c) => c.name === 'Tag')).toMatchObject({ slotMode: 'today', slots: [{ id: 'h', label: 'Heute' }] });
    expect(parseExportBundle(JSON.stringify(bundle)).items).toHaveLength(4);
  });
});
