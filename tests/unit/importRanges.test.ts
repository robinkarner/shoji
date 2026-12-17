// Import „Zusammenführen“ lässt kein Kasterl still aus (r14-wn2, Auftrag runde14-1.1-web-nacharbeit Paket WN2 requirement 1;
// R14-WSCH-B3, the case of the web session): a time range of the file that overlaps one here does not come in, but what lies
// in it does – in the range here it shares the most minutes with; the summary before the import says what does not fit and
// where it goes. Red probe: the demo data of 1.0.10 (public/werbung/daten.json, unchanged since 1e34e87) into a fresh device –
// before r14-wn2 12 of 182 items and 2 time ranges were left out („Import · 223 neu · 1 aktualisiert · 14 ausgelassen“).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { defaultCanvas } from '../../src/core/canvas/cardRules';
import { defaultColumns, defaultTimeRanges } from '../../src/core/domain/defaults';
import { DEFAULT_SETTINGS, type Item, type TimeRange } from '../../src/core/domain/types';
import { rangeCounterpart, sharedMinutes } from '../../src/core/domain/rangeOverlap';
import { validateTimeRangeSet } from '../../src/core/domain/validate';
import { type ImportMode, importFitNotes, importOutcomeText, planImport } from '../../src/core/exchange/importModes';
import { type ExportBundle, parseExportBundle } from '../../src/core/store/repository';

const T0 = Date.UTC(2026, 11, 16, 8, 0, 0);

/** The demo data as the web session imported them (a JSON backup of 1.0.10's demo version). */
const DEMO = parseExportBundle(readFileSync(join(__dirname, '..', '..', 'public', 'werbung', 'daten.json'), 'utf8'));

function deps() {
  let next = 0;
  return { newId: () => `neu-${next++}`, label: () => 'Import', now: T0 };
}

/** A fresh device (new browser, iPad, after „Alles löschen“): the default columns and time ranges, the default pinboard. */
function freshDevice(): ExportBundle {
  let next = 0;
  const newId = () => `geraet-${next++}`;
  return {
    version: 1,
    exportedAt: T0,
    columns: defaultColumns(T0, newId),
    timeRanges: defaultTimeRanges(newId),
    settings: DEFAULT_SETTINGS,
    items: [],
    documents: [],
    itemDocuments: [],
    canvases: [defaultCanvas()],
    canvasCards: [],
    assets: [],
    labels: [],
    recurrences: [],
    recurrenceDays: [],
    canvasEdges: [],
  };
}

const span = (t: Pick<TimeRange, 'from' | 'to'>) => `${t.from}–${t.to}`;

describe('Import „Zusammenführen“ into a fresh device: no item left out (R14-WSCH-B3)', () => {
  it('the demo data of 1.0.10 hold 182 items, 12 of them in „Nachmittag“ 13–17 and „Abend“ 18–21 (the case of the web session)', () => {
    expect(DEMO.items).toHaveLength(182);
    const inRange = (name: string) => DEMO.items.filter((i) => DEMO.timeRanges.find((t) => t.id === i.timeRangeId)?.name === name).length;
    expect([inRange('Nachmittag'), inRange('Abend')]).toEqual([6, 6]);
  });

  for (const mode of ['merge', 'copy'] as const satisfies readonly ImportMode[]) {
    it(`${mode}: every item of the file comes in exactly once; the ones of an overlapping range lie in the range here it overlaps`, () => {
      const local = freshDevice();
      const { bundle, stats } = planImport(local, { kind: 'backup', bundle: DEMO }, mode, deps());
      // nothing missing, nothing doubled: the file's items by title and week (a copy has new ids)
      const key = (i: Pick<Item, 'title' | 'week' | 'date'>) => `${i.title}|${i.week}|${i.date ?? ''}`;
      const count = (list: readonly Item[]) => list.reduce((m, i) => m.set(key(i), (m.get(key(i)) ?? 0) + 1), new Map<string, number>());
      expect(bundle.items).toHaveLength(182);
      expect(count(bundle.items)).toEqual(count(DEMO.items));
      expect(stats.skipped).toBe(0);
      // the time ranges here stay; the file's „Mittagspause“ 12–13 overlaps none and comes in; the set stays valid (I7)
      expect(bundle.timeRanges.map((t) => `${t.name} ${span(t)}`).sort()).toEqual(['Abendaktivität 18:00–22:00', 'Mittagspause 12:00–13:00', 'Nachmittagsschicht 13:00–17:00', 'Vormittag 08:00–12:00']);
      expect(validateTimeRangeSet(bundle.timeRanges)).toEqual([]);
      // where they lie: the range here with the most shared minutes
      const rangeOf = (i: Item) => bundle.timeRanges.find((t) => t.id === i.timeRangeId)?.name;
      const fileRangeOf = new Map(DEMO.items.map((i) => [key(i), DEMO.timeRanges.find((t) => t.id === i.timeRangeId)?.name] as const));
      const moved = bundle.items.filter((i) => ['Nachmittag', 'Abend'].includes(fileRangeOf.get(key(i)) ?? ''));
      expect(moved).toHaveLength(12);
      expect(new Set(moved.map((i) => `${fileRangeOf.get(key(i))} → ${rangeOf(i)}`))).toEqual(new Set(['Nachmittag → Nachmittagsschicht', 'Abend → Abendaktivität']));
      expect(() => parseExportBundle(JSON.stringify(bundle))).not.toThrow();
    });
  }

  it('before the import the summary says what does not fit and where it goes; the toast counts the items placed elsewhere', () => {
    const merge = planImport(freshDevice(), { kind: 'backup', bundle: DEMO }, 'merge', deps());
    expect(importFitNotes(merge.fit)).toEqual([
      'Zeitbereich „Nachmittag“ 13:00–17:00 überschneidet sich mit „Nachmittagsschicht“ 13:00–17:00: 6 Elemente kommen in „Nachmittagsschicht“',
      'Zeitbereich „Abend“ 18:00–21:00 überschneidet sich mit „Abendaktivität“ 18:00–22:00: 6 Elemente kommen in „Abendaktivität“',
    ]);
    expect(merge.stats.moved).toBe(12);
    expect(importOutcomeText(merge.stats)).not.toContain('ausgelassen');
    expect(importOutcomeText(merge.stats)).toContain('12 in anderem Zeitbereich');
    // „Als Kopie“ maps „Nachmittag“ onto the range with the same from–to here and joins „Abend“ – both named the same way
    const copy = planImport(freshDevice(), { kind: 'backup', bundle: DEMO }, 'copy', deps());
    expect(importFitNotes(copy.fit)).toEqual(importFitNotes(merge.fit));
    expect(copy.stats.moved).toBe(12);
    // „Ersetzen“ takes the file as it is: nothing to fit
    const replace = planImport(freshDevice(), { kind: 'backup', bundle: DEMO }, 'replace', deps());
    expect(replace.fit).toEqual({ moves: [], leftOutItems: [], leftOutOther: 0 });
    expect(replace.bundle.items).toHaveLength(182);
  });

  it('an own backup (same ids) fits as it is: no note, nothing moved', () => {
    const own = { ...DEMO, items: DEMO.items.slice(0, 20) };
    const { fit, stats } = planImport(own, { kind: 'backup', bundle: DEMO }, 'merge', deps());
    expect(importFitNotes(fit)).toEqual([]);
    expect(stats.moved).toBeUndefined();
  });

  it('a range overlapping two here goes to the one with more shared minutes; on a tie the first in order', () => {
    const local = freshDevice(); // 08–12, 13–17, 18–22
    const item = (id: string, timeRangeId: string): Item => ({ id, title: id, columnId: local.columns[0].id, week: '2026-W51', date: '2026-12-16', timeRangeId, sortKey: 'a0', createdAt: T0, updatedAt: T0 });
    const file: ExportBundle = {
      ...local,
      columns: local.columns,
      timeRanges: [
        { id: 'f1', name: 'Mittag', from: '11:00', to: '15:00', order: 0 }, // 60 min with 08–12, 120 min with 13–17
        { id: 'f2', name: 'Spät', from: '16:00', to: '19:00', order: 1 }, // 60 min each: the first in order, 13–17
      ],
      items: [item('a', 'f1'), item('b', 'f2')],
    };
    const { bundle, fit } = planImport(local, { kind: 'backup', bundle: file }, 'merge', deps());
    const nameOf = (id: string) => bundle.timeRanges.find((t) => t.id === bundle.items.find((i) => i.id === id)?.timeRangeId)?.name;
    expect([nameOf('a'), nameOf('b')]).toEqual(['Nachmittagsschicht', 'Nachmittagsschicht']);
    expect(fit.moves.map((m) => [m.from.name, m.to?.name, m.items])).toEqual([
      ['Mittag', 'Nachmittagsschicht', 1],
      ['Spät', 'Nachmittagsschicht', 1],
    ]);
  });

  it('a range that fits nowhere (invalid by itself): its items keep their day without a range; an invalid item is named', () => {
    const local = freshDevice();
    const base = { columnId: local.columns[0].id, week: '2026-W51', date: '2026-12-16', sortKey: 'a0', createdAt: T0, updatedAt: T0 } as const;
    const file: ExportBundle = {
      ...local,
      timeRanges: [{ id: 'kaputt', name: 'Kaputt', from: '23:00', to: '22:00', order: 0 }],
      items: [
        { ...base, id: 'x', title: 'Im kaputten Bereich', timeRangeId: 'kaputt' },
        { ...base, id: 'y', title: 'Ohne Woche', week: 'keine' as Item['week'], date: undefined },
      ],
    };
    const { bundle, fit, stats } = planImport(local, { kind: 'backup', bundle: file }, 'merge', deps());
    const x = bundle.items.find((i) => i.id === 'x');
    expect(x).toMatchObject({ date: '2026-12-16' });
    expect(x?.timeRangeId).toBeUndefined();
    expect(bundle.items.some((i) => i.id === 'y')).toBe(false);
    expect(stats.skipped).toBe(1);
    expect(importFitNotes(fit)).toEqual(['Zeitbereich „Kaputt“ 23:00–22:00 passt nicht: 1 Element bleibt an seinem Tag ohne Zeitbereich', '1 Element ist hier ungültig und bleibt weg: „Ohne Woche“']);
  });
});

describe('sharedMinutes and rangeCounterpart (rangeOverlap.ts)', () => {
  const r = (id: string, from: string, to: string, order: number): TimeRange => ({ id, name: id, from, to, order });
  it('shared minutes: 0 when they only touch; the same from–to wins over the most overlap; none without a shared minute', () => {
    expect(sharedMinutes(r('a', '08:00', '12:00', 0), r('b', '12:00', '13:00', 1))).toBe(0);
    expect(sharedMinutes(r('a', '13:00', '17:00', 0), r('b', '16:00', '19:00', 1))).toBe(60);
    const targets = [r('t2', '10:00', '20:00', 1), r('t1', '09:00', '11:00', 0)];
    expect(rangeCounterpart({ from: '09:00', to: '11:00' }, targets)).toBe('t1');
    expect(rangeCounterpart({ from: '12:00', to: '14:00' }, targets)).toBe('t2');
    expect(rangeCounterpart({ from: '21:00', to: '22:00' }, targets)).toBeUndefined();
  });
});
