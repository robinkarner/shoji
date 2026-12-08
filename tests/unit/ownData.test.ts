// „Eigene Daten“ und „Zusammenführen“ mit dem Stand im Ordner (r13-sr1, core/exchange/ownData.ts und defaultLists.ts; Auftrag
// runde13-release-1.0 Paket SR1 Anforderungen 2 und 5, P-SR1-3, P-SR1-5, P-SR1-6): die Regel für eigene Daten (Vorgabe ohne Ids und
// Zeitstempel verglichen), die Vorwahl der ersten Wahl, das Weglassen unveränderter Standard-Spalten und -Zeitbereiche samt
// Umhängen der Verweise (auch beim Import einer Datei eines anderen Geräts mit „Zusammenführen“) und das Zusammenführen über
// planImport (ohne Doppelte, Einstellungen des Ordners, zu viele Spalten werfen vorher).

import { describe, expect, it } from 'vitest';

import { RECOVERED_COLUMN_AT, RECOVERED_COLUMN_ID } from '../../src/core/domain/columns';
import { DEFAULT_COLUMNS, DEFAULT_TIME_RANGES, defaultColumns, defaultTimeRanges } from '../../src/core/domain/defaults';
import type { Column, Item, Label, Recurrence, TimeRange } from '../../src/core/domain/types';
import { isDefaultColumnList, isDefaultTimeRangeList, withoutUnchangedDefaults } from '../../src/core/exchange/defaultLists';
import { planImport } from '../../src/core/exchange/importModes';
import { bundleOfSyncData, firstSyncPreset, hasOwnData, mergeOwnIntoFolder } from '../../src/core/exchange/ownData';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';

const T0 = Date.UTC(2026, 9, 9, 8, 0, 0);
let next = 0;
const newId = () => `id-${next++}`;
const deps = { newId, label: (origin: 'local' | 'import') => (origin === 'local' ? 'Ordner' : 'dieses Gerät'), now: T0 };

/** A fresh device: the defaults and nothing else. */
function fresh(): SyncData {
  return { ...emptySyncData(), columns: defaultColumns(T0, newId), timeRanges: defaultTimeRanges(newId) };
}

const column = (id: string, name: string, order: number, colorKey: Column['colorKey'] = 'blue'): Column => ({ id, name, colorKey, order, createdAt: T0, updatedAt: T0 });
const item = (id: string, title: string, columnId: string, extra: Partial<Item> = {}): Item => ({ id, title, columnId, week: '2026-W45', sortKey: 'a0', createdAt: T0, updatedAt: T0, ...extra });
const range = (id: string, name: string, from: string, to: string, order: number): TimeRange => ({ id, name, from, to, order });

/** The PC's state: „Arbeit“ (its first default renamed), „Medizin“, one time range of its own, one item. */
function pc(): SyncData {
  return {
    ...emptySyncData(),
    columns: [column('pc-c1', 'Arbeit', 0), column('pc-c2', 'Medizin', 1, 'red')],
    timeRanges: [range('pc-t1', 'Morgens', '07:00', '09:00', 0), range('pc-t2', 'Nachmittagsschicht', '13:00', '17:00', 1)],
    items: [item('pc-i1', 'Vom PC', 'pc-c1')],
    settings: { weekStartsOn: 1 } as unknown as SyncData['settings'],
  };
}

describe('Vorgaben (core/domain/defaults.ts)', () => {
  it('eine Quelle: die Datensätze folgen den Listen, neue Ids, gleiche Zeit', () => {
    const cols = defaultColumns(T0, newId);
    expect(cols.map((c) => [c.name, c.colorKey, c.order])).toEqual(DEFAULT_COLUMNS.map((d, i) => [d.name, d.colorKey, i]));
    expect(cols.every((c) => c.createdAt === T0 && c.updatedAt === T0)).toBe(true);
    expect(new Set(cols.map((c) => c.id)).size).toBe(cols.length);
    expect(defaultTimeRanges(newId).map((t) => [t.name, t.from, t.to, t.order])).toEqual(DEFAULT_TIME_RANGES.map((d, i) => [d.name, d.from, d.to, i]));
  });
});

describe('hasOwnData (Anforderung 5)', () => {
  it('nur die Vorgaben: keine eigenen Daten – auch mit anderen Ids, Zeitstempeln und einer unberührten Auffangspalte', () => {
    const d = fresh();
    expect(hasOwnData(d)).toBe(false);
    const touched = { ...d, columns: d.columns.map((c) => ({ ...c, id: `x-${c.id}`, updatedAt: T0 + 99 })) };
    expect(hasOwnData(touched)).toBe(false);
    const recovery = { ...d, columns: [...d.columns, { ...column(RECOVERED_COLUMN_ID, 'Wiederhergestellt', 9, 'olive'), createdAt: RECOVERED_COLUMN_AT, updatedAt: RECOVERED_COLUMN_AT }] };
    expect(hasOwnData(recovery)).toBe(false);
    // „nur“: a category or a series alone is no own data by the rule (the older rule in syncStore still asks then)
    const onlyLabel: SyncData = { ...d, labels: [{ id: 'l', name: 'K', columnId: d.columns[0].id, order: 0, createdAt: T0, updatedAt: T0 } as unknown as Label] };
    expect(hasOwnData(onlyLabel)).toBe(false);
  });

  it('Elemente, Dokumente, Pinnwand-Karten, Bilder, eine abweichende Spalten- oder Zeitbereichsliste: eigene Daten', () => {
    const d = fresh();
    expect(hasOwnData({ ...d, items: [item('i', 'x', d.columns[0].id)] })).toBe(true);
    expect(hasOwnData({ ...d, documents: [{ id: 'doc', title: 'x', markdown: '', kind: 'document', createdAt: T0, updatedAt: T0 }] })).toBe(true);
    expect(hasOwnData({ ...d, canvasCards: [{ id: 'c' } as unknown as SyncData['canvasCards'][number]] })).toBe(true);
    expect(hasOwnData({ ...d, assets: [{ id: 'a' } as unknown as SyncData['assets'][number]] })).toBe(true);
    expect(hasOwnData({ ...d, columns: d.columns.map((c, i) => (i === 0 ? { ...c, name: 'Job' } : c)) })).toBe(true);
    expect(hasOwnData({ ...d, columns: d.columns.map((c, i) => (i === 1 ? { ...c, colorKey: 'green' as const } : c)) })).toBe(true);
    expect(hasOwnData({ ...d, columns: d.columns.slice(1) })).toBe(true);
    expect(hasOwnData({ ...d, columns: d.columns.map((c) => ({ ...c, order: 3 - c.order })) })).toBe(true); // other order
    expect(hasOwnData({ ...d, columns: d.columns.map((c, i) => (i === 0 ? { ...c, slots: [{ id: 's', label: 'Mo' }] } : c)) })).toBe(true);
    expect(hasOwnData({ ...d, timeRanges: d.timeRanges.map((t, i) => (i === 0 ? { ...t, to: '11:00' } : t)) })).toBe(true);
    expect(hasOwnData({ ...d, timeRanges: d.timeRanges.slice(1) })).toBe(true);
    expect(isDefaultColumnList(d.columns)).toBe(true);
    expect(isDefaultTimeRangeList(d.timeRanges)).toBe(true);
  });
});

describe('firstSyncPreset (Anforderung 5, P-SR1-5, P-SR1-6)', () => {
  it('eigene Daten → Zusammenführen, nur Vorgaben → übernehmen; früher an einen anderen Arbeitsbereich gebunden → übernehmen; Großteil gelöscht → nur mit eigenen offenen Änderungen Zusammenführen', () => {
    expect(firstSyncPreset({ previousWorkspace: false, ownData: true })).toBe('merge');
    expect(firstSyncPreset({ previousWorkspace: false, ownData: false })).toBe('adopt');
    expect(firstSyncPreset({ previousWorkspace: true, ownData: true })).toBe('adopt');
    expect(firstSyncPreset({ previousWorkspace: false, ownData: true, massRemoval: true, pendingChanges: false })).toBe('adopt');
    expect(firstSyncPreset({ previousWorkspace: false, ownData: true, massRemoval: true, pendingChanges: true })).toBe('merge');
  });
});

describe('withoutUnchangedDefaults (Anforderung 5: nie die unveränderten Standard-Spalten und -Zeitbereiche des beitretenden Geräts)', () => {
  it('Regel „join“: lässt sie weg und hängt alles Abhängige um: Spalte nach Name, sonst nach Platz; Zeitbereich nach von–bis, sonst nach Überschneidung, sonst ohne Bereich', () => {
    const d = fresh();
    const [projekte, medizin] = [...d.columns].sort((a, b) => a.order - b.order);
    const [vormittag, nachmittag, abend] = [...d.timeRanges].sort((a, b) => a.order - b.order);
    const own = bundleOfSyncData({
      ...d,
      columns: [...d.columns, column('own-c', 'Eigene', 4, 'petrol')],
      items: [
        item('i1', 'In Medizin', medizin.id, { date: '2026-11-04', timeRangeId: nachmittag.id }),
        item('i2', 'In Projekte', projekte.id, { date: '2026-11-04', timeRangeId: vormittag.id }),
        item('i3', 'Eigene Spalte', 'own-c', { date: '2026-11-04', timeRangeId: abend.id }),
      ],
      labels: [{ id: 'l1', name: 'Arzt', columnId: medizin.id, order: 0, createdAt: T0, updatedAt: T0 } as unknown as Label],
      recurrences: [{ id: 'r1', seriesId: 'r1', columnId: projekte.id, timeRangeId: abend.id } as unknown as Recurrence],
    });
    const out = withoutUnchangedDefaults(own, pc(), 'join');
    expect(out.columns.map((c) => c.name)).toEqual(['Eigene']);
    expect(out.timeRanges).toEqual([]);
    const byTitle = (t: string) => out.items.find((i) => i.title === t)!;
    expect(byTitle('In Medizin')).toMatchObject({ columnId: 'pc-c2', timeRangeId: 'pc-t2' }); // same name; same from–to
    // same place (first); „Vormittag“ 08–12 overlaps the PC's „Morgens“ 07–09
    expect(byTitle('In Projekte')).toMatchObject({ columnId: 'pc-c1', timeRangeId: 'pc-t1' });
    expect(byTitle('Eigene Spalte')).toMatchObject({ columnId: 'own-c', date: '2026-11-04' });
    expect(byTitle('Eigene Spalte').timeRangeId).toBeUndefined(); // „Abendaktivität“ 18–22: no PC range shares a minute – the reference goes
    expect(out.labels[0].columnId).toBe('pc-c2');
    expect(out.recurrences[0]).toMatchObject({ columnId: 'pc-c1' });
    expect(out.recurrences[0].timeRangeId).toBeUndefined();
  });

  it('bleibt, was das Ziel unter derselben Id hält (beide Geräte schon abgeglichen), und ohne Spalten im Ziel bleiben die Spalten', () => {
    const d = fresh();
    const own = bundleOfSyncData(d);
    expect(withoutUnchangedDefaults(own, { columns: d.columns, timeRanges: d.timeRanges }, 'join')).toBe(own);
    expect(withoutUnchangedDefaults(own, { columns: d.columns, timeRanges: d.timeRanges }, 'import')).toBe(own);
    const out = withoutUnchangedDefaults(own, { columns: [], timeRanges: [] }, 'join');
    expect(out.columns).toHaveLength(4);
    expect(out.timeRanges).toEqual([]);
    // the import keeps what has no counterpart: nothing is dropped
    expect(withoutUnchangedDefaults(own, { columns: [], timeRanges: [] }, 'import')).toBe(own);
  });

  it('Zeitbereich nie nach Platz oder Name: bei mehreren Überschneidungen der mit der längsten; ohne Überschneidung „join“ ohne Bereich, „import“ behält ihn', () => {
    const d = fresh();
    const [vormittag, nachmittag] = [...d.timeRanges].sort((a, b) => a.order - b.order);
    const own = bundleOfSyncData({ ...d, items: [item('i1', 'Früh', d.columns[0].id, { date: '2026-11-04', timeRangeId: vormittag.id }), item('i2', '14 Uhr', d.columns[0].id, { date: '2026-11-04', timeRangeId: nachmittag.id })] });
    // „Vormittag“ 08–12: „Morgen“ 06–09 shares 1 h, „Mittag“ 10–13 shares 2 h → „Mittag“; „Nachmittagsschicht“ 13–17: none shares a minute
    const target = { columns: d.columns, timeRanges: [range('m', 'Morgen', '06:00', '09:00', 0), range('n', 'Mittag', '10:00', '13:00', 1), range('a', 'Abend', '19:00', '22:00', 2)] };
    const join = withoutUnchangedDefaults(own, target, 'join');
    expect(join.items.find((i) => i.id === 'i1')?.timeRangeId).toBe('n');
    expect(join.items.find((i) => i.id === 'i2')).toMatchObject({ date: '2026-11-04' });
    expect(join.items.find((i) => i.id === 'i2')?.timeRangeId).toBeUndefined();
    const imported = withoutUnchangedDefaults(own, target, 'import');
    expect(imported.items.find((i) => i.id === 'i1')?.timeRangeId).toBe('n');
    expect(imported.items.find((i) => i.id === 'i2')?.timeRangeId).toBe(nachmittag.id); // kept: no counterpart
    // „Abendaktivität“ 18–22 shares 19–22 with „Abend“ – dropped like „Vormittag“; only „Nachmittagsschicht“ stays
    expect(imported.timeRanges.map((t) => t.name)).toEqual(['Nachmittagsschicht']);
  });
});

describe('R13-SR1-B1: Import und Wiederherstellen mit „Zusammenführen“ holen zurück, was fehlt; nichts landet zu einer anderen Tageszeit', () => {
  /** This device's history: the defaults under fixed ids (an own backup or export carries the same ids). */
  function history(): SyncData {
    return {
      ...emptySyncData(),
      columns: DEFAULT_COLUMNS.map((c, i) => ({ ...column(`c${i + 1}`, c.name, i, c.colorKey) })),
      timeRanges: DEFAULT_TIME_RANGES.map((t, i) => range(`t${i + 1}`, t.name, t.from, t.to, i)),
    };
  }

  it('gleiche Historie: die hier gelöschte Standard-Spalte „Medizin“ kommt aus der eigenen Sicherung mit ihrem Element zurück', () => {
    const backup = bundleOfSyncData({ ...history(), items: [item('i2', 'Arzt', 'c2')] });
    const here = history();
    const local = bundleOfSyncData({ ...here, columns: here.columns.filter((c) => c.id !== 'c2') });
    const { bundle, stats } = planImport(local, { kind: 'backup', bundle: backup }, 'merge', deps);
    expect([...bundle.columns].sort((a, b) => a.order - b.order).map((c) => c.name)).toEqual(DEFAULT_COLUMNS.map((c) => c.name));
    expect(bundle.items.find((i) => i.id === 'i2')?.columnId).toBe('c2');
    expect(stats.skipped).toBe(0);
  });

  it('gleiche Historie: der hier gelöschte Standard-Zeitbereich „Vormittag“ kommt mit dem Termin um 9 Uhr zurück', () => {
    const backup = bundleOfSyncData({ ...history(), items: [item('i3', 'Termin 9 Uhr', 'c1', { date: '2026-11-02', timeRangeId: 't1' })] });
    const here = history();
    const local = bundleOfSyncData({ ...here, timeRanges: here.timeRanges.filter((t) => t.id !== 't1') });
    const { bundle, stats } = planImport(local, { kind: 'backup', bundle: backup }, 'merge', deps);
    expect(bundle.timeRanges.map((t) => t.name).sort()).toEqual(['Abendaktivität', 'Nachmittagsschicht', 'Vormittag']);
    expect(bundle.items.find((i) => i.id === 'i3')?.timeRangeId).toBe('t1');
    expect(stats.skipped).toBe(0);
  });

  it('ein 14-Uhr-Element bleibt beim Import und beim Beitritt in seiner Tageszeit: hier nur „Morgen“ 06–09 und „Abend“ 19–22', () => {
    const ownRanges = [range('r1', 'Morgen', '06:00', '09:00', 0), range('r2', 'Abend', '19:00', '22:00', 1)];
    const ipad = fresh();
    const sport = ipad.columns.find((c) => c.name === 'Sport')!;
    const nachmittag = ipad.timeRanges.find((t) => t.name === 'Nachmittagsschicht')!;
    const training = item('i4', 'Training 14 Uhr', sport.id, { date: '2026-11-03', timeRangeId: nachmittag.id });
    const here: SyncData = { ...history(), timeRanges: ownRanges };
    // import of the other device's file: „Nachmittagsschicht“ 13–17 has no counterpart here – it comes in with the training
    const { bundle, stats } = planImport(bundleOfSyncData(here), { kind: 'backup', bundle: bundleOfSyncData({ ...ipad, items: [training] }) }, 'merge', deps);
    const imported = bundle.items.find((i) => i.id === 'i4')!;
    const rangeOf = bundle.timeRanges.find((t) => t.id === imported.timeRangeId);
    expect(rangeOf && [rangeOf.from, rangeOf.to]).toEqual(['13:00', '17:00']);
    expect(imported.columnId).toBe('c3'); // „Sport“ by name
    expect(stats.skipped).toBe(0);
    // joining with the same item: the joining device's default range never comes in – the training keeps its day, without a range
    const { data } = mergeOwnIntoFolder(here, { ...ipad, items: [training] }, deps);
    const joined = data.items.find((i) => i.id === 'i4')!;
    expect(joined).toMatchObject({ date: '2026-11-03', columnId: 'c3' });
    expect(joined.timeRangeId).toBeUndefined();
    expect(data.timeRanges.map((t) => t.id)).toEqual(['r1', 'r2']);
  });
});

describe('Import mit „Zusammenführen“ (Anforderung 2: der Weg für die Daten der alten iPad-App)', () => {
  it('die Datei eines anderen Geräts bringt ihre unveränderten Standard-Spalten und -Zeitbereiche nicht noch einmal – ihre Elemente landen in den gleichnamigen, auch im Zeitbereich', () => {
    const here = fresh();
    const ipad = fresh();
    const sport = ipad.columns.find((c) => c.name === 'Sport')!;
    const abend = ipad.timeRanges.find((t) => t.name === 'Abendaktivität')!;
    const file = bundleOfSyncData({ ...ipad, items: [item('ipad-1', 'Laufen', sport.id, { date: '2026-11-04', timeRangeId: abend.id }), item('ipad-2', 'Arzt', ipad.columns[1].id)] });
    const { bundle, stats } = planImport(bundleOfSyncData(here), { kind: 'backup', bundle: file }, 'merge', deps);
    expect(bundle.columns.map((c) => c.id).sort()).toEqual(here.columns.map((c) => c.id).sort());
    expect(bundle.timeRanges.map((t) => t.id).sort()).toEqual(here.timeRanges.map((t) => t.id).sort());
    const laufen = bundle.items.find((i) => i.id === 'ipad-1')!;
    expect(laufen.columnId).toBe(here.columns.find((c) => c.name === 'Sport')!.id);
    expect(laufen.timeRangeId).toBe(here.timeRanges.find((t) => t.name === 'Abendaktivität')!.id);
    expect(stats).toMatchObject({ added: 2, skipped: 0 });
    // an own export (the same history): nothing is dropped, by id as before
    const own = bundleOfSyncData({ ...here, items: [item('x', 'Hier', here.columns[0].id)] });
    expect(planImport(bundleOfSyncData(here), { kind: 'backup', bundle: own }, 'merge', deps).bundle.columns).toEqual(here.columns);
  });
});

describe('mergeOwnIntoFolder (P-SR1-3)', () => {
  it('Ordner plus eigener Stand ohne Doppelte; die jüngere Änderung gewinnt; die Einstellungen bleiben die des Ordners', () => {
    const d = fresh();
    const medizin = d.columns.find((c) => c.name === 'Medizin')!;
    const own: SyncData = {
      ...d,
      items: [item('ipad-1', 'Vom iPad', medizin.id), item('pc-i1', 'Vom PC, später geändert', 'pc-c1', { updatedAt: T0 + 5 })],
      settings: { weekStartsOn: 0 } as unknown as SyncData['settings'],
    };
    const { data, stats } = mergeOwnIntoFolder(pc(), own, deps);
    expect(data.columns.map((c) => c.id)).toEqual(['pc-c1', 'pc-c2']);
    expect(data.timeRanges.map((t) => t.id)).toEqual(['pc-t1', 'pc-t2']);
    expect(data.items.map((i) => [i.id, i.title, i.columnId]).sort()).toEqual([
      ['ipad-1', 'Vom iPad', 'pc-c2'],
      ['pc-i1', 'Vom PC, später geändert', 'pc-c1'],
    ]);
    expect(data.settings).toEqual(pc().settings);
    expect(stats).toMatchObject({ added: 1, updated: 1 });
    // a second time: nothing new
    const again = mergeOwnIntoFolder(data, own, deps);
    expect(again.stats).toMatchObject({ added: 0, updated: 0 });
  });

  it('ein abweichender Text bleibt als Konfliktkopie mit der Herkunft; zu viele Spalten werfen, bevor etwas entsteht', () => {
    const doc = { id: 'doc', title: 'Notiz', markdown: 'Ordner-Text', kind: 'document' as const, createdAt: T0, updatedAt: T0 + 1 };
    const folder: SyncData = { ...pc(), documents: [doc] };
    const own: SyncData = { ...fresh(), documents: [{ ...doc, markdown: 'Geräte-Text', updatedAt: T0 + 2 }] };
    const { data } = mergeOwnIntoFolder(folder, own, deps);
    expect(data.documents[0].markdown).toContain('Geräte-Text');
    expect(data.documents[0].markdown).toContain('Ordner-Text');
    expect(data.documents[0].markdown).toContain('Ordner');
    const eight: SyncData = { ...pc(), columns: Array.from({ length: 8 }, (_, i) => column(`pc-c${i}`, `PC ${i}`, i)) };
    const mine: SyncData = { ...fresh(), columns: [column('own', 'Eigene', 0, 'petrol')] };
    expect(() => mergeOwnIntoFolder(eight, mine, deps)).toThrow(/Spalten/);
  });
});
