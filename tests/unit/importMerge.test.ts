// Import zusammenführen (r13-s1b Anforderung 4, DMG-14): nach Id, das jüngere updatedAt gewinnt (gleich: dieses Gerät),
// abweichender Dokumenttext als Konfliktkopie; Zeitbereiche und Verknüpfungen ohne Zeitstempel behalten die Fassung des Geräts;
// was nicht passt (überlappender Zeitbereich, Element ohne gültigen Platz, Karte ohne Pinnwand), bleibt draußen und wird gezählt.
// Einstellungen bleiben die des Geräts; das Ergebnis ist als Ganzes gültig (parseExportBundle).

import { describe, expect, it } from 'vitest';

import { appendConflictCopy } from '../../src/core/domain/markdownTasks';
import type { Canvas, CanvasCard, Column, Document, Item, TimeRange } from '../../src/core/domain/types';
import { DEFAULT_SETTINGS } from '../../src/core/domain/types';
import { mergeImportBundle } from '../../src/core/store/importMerge';
import { type ExportBundle, parseExportBundle } from '../../src/core/store/repository';

const T = Date.UTC(2026, 9, 26, 9, 0, 0);
const col = (id: string, order: number, updatedAt = T, name = id): Column => ({ id, name, colorKey: 'blue', order, createdAt: T, updatedAt });
const range = (id: string, from: string, to: string, order: number): TimeRange => ({ id, name: id, from, to, order });
const item = (id: string, over: Partial<Item> = {}): Item => ({ id, title: id, columnId: 'c1', week: '2026-W43', sortKey: 'a0', createdAt: T, updatedAt: T, ...over });
const doc = (id: string, markdown: string, updatedAt = T): Document => ({ id, title: id, markdown, kind: 'document', createdAt: T, updatedAt });
const canvas = (id: string, updatedAt = T, title = id): Canvas => ({ id, title, order: 0, createdAt: T, updatedAt });
const card = (canvasId: string, refId: string, updatedAt = T, x = 0): CanvasCard => ({
  id: `${canvasId}~item~${refId}`,
  canvasId,
  kind: 'item',
  refId,
  x,
  y: 0,
  width: 240,
  z: 'a0',
  collapsed: false,
  createdAt: T,
  updatedAt,
});

function bundle(over: Partial<ExportBundle>): ExportBundle {
  return { version: 1, exportedAt: T, columns: [], timeRanges: [], settings: DEFAULT_SETTINGS, items: [], documents: [], itemDocuments: [], canvases: [], canvasCards: [], assets: [], labels: [], recurrences: [], recurrenceDays: [], canvasEdges: [], ...over };
}

const LABEL = (origin: 'local' | 'import', at: number) => `${origin === 'local' ? 'dieses Gerät' : 'Import'} @${at - T}`;

describe('mergeImportBundle', () => {
  it('nach Id: Neues kommt dazu, jüngeres updatedAt gewinnt, bei Gleichstand bleibt die Fassung des Geräts; nichts wird gelöscht', () => {
    const local = bundle({ columns: [col('c1', 0), col('c2', 1, T + 50, 'Hier neu')], items: [item('i1', { title: 'lokal', updatedAt: T + 5 }), item('i2')] });
    const file = bundle({
      columns: [col('c1', 0, T + 9, 'Aus der Datei'), col('c2', 1, T, 'alt'), col('c3', 2)],
      items: [item('i1', { title: 'Datei, jünger', updatedAt: T + 9 }), item('i2', { title: 'gleich alt' }), item('i3', { columnId: 'c3' })],
    });
    const { bundle: out, stats } = mergeImportBundle(local, file, LABEL);
    expect(out.columns.map((c) => [c.id, c.name])).toEqual([
      ['c1', 'Aus der Datei'],
      ['c2', 'Hier neu'],
      ['c3', 'c3'],
    ]);
    expect(out.items.map((i) => [i.id, i.title])).toEqual([
      ['i1', 'Datei, jünger'],
      ['i2', 'i2'],
      ['i3', 'i3'],
    ]);
    expect(stats).toEqual({ added: 2, updated: 2, copies: 0, skipped: 0 });
    expect(out.settings).toBe(local.settings);
    expect(() => parseExportBundle(JSON.stringify(out))).not.toThrow();
  });

  it('Dokumente: abweichender Text → jüngerer oben, älterer als Konfliktkopie (Herkunft und Zeit); gleicher Text → nur Felder', () => {
    const local = bundle({ documents: [doc('d1', 'lokal', T + 5), doc('d2', 'lokal neu', T + 9), doc('d3', 'gleich', T)] });
    const file = bundle({ documents: [doc('d1', 'Datei', T + 7), doc('d2', 'Datei alt', T + 1), { ...doc('d3', 'gleich', T + 3), title: 'Neuer Titel' }, doc('d4', 'neu')] });
    const { bundle: out, stats } = mergeImportBundle(local, file, LABEL);
    const byId = new Map(out.documents.map((d) => [d.id, d] as const));
    expect(byId.get('d1')).toMatchObject({ markdown: appendConflictCopy('Datei', 'lokal', 'dieses Gerät @5'), updatedAt: T + 7 });
    expect(byId.get('d2')).toMatchObject({ markdown: appendConflictCopy('lokal neu', 'Datei alt', 'Import @1'), updatedAt: T + 9 });
    expect(byId.get('d3')).toMatchObject({ markdown: 'gleich', title: 'Neuer Titel' });
    expect(byId.get('d4')?.markdown).toBe('neu');
    expect(stats).toEqual({ added: 1, updated: 1, copies: 2, skipped: 0 });
  });

  // r14-wn2 (R14-WSCH-B3, Robin's data path N394): an overlapping time range of the file stays out, but its items no longer do –
  // they go to the range here it overlaps (before: i4 was left out with t2, counted as skipped 4)
  it('Zeitbereiche, Verknüpfungen, Pinnwände, Karten: ohne Zeitstempel bleibt das Gerät; ein überlappender Bereich gibt seine Elemente ab', () => {
    const local = bundle({
      columns: [col('c1', 0)],
      timeRanges: [range('t1', '08:00', '10:00', 0)],
      items: [item('i1')],
      documents: [doc('d1', 'x')],
      itemDocuments: [{ itemId: 'i1', documentId: 'd1', sort: 0 }],
      canvases: [canvas('cv1')],
      canvasCards: [card('cv1', 'i1')],
    });
    const file = bundle({
      columns: [col('c1', 0)],
      timeRanges: [range('t1', '12:00', '13:00', 0), range('t2', '09:00', '11:00', 1), range('t3', '14:00', '15:00', 2)],
      items: [item('i1'), item('i4', { date: '2026-10-20', timeRangeId: 't2' }), item('i5', { date: '2026-10-20', timeRangeId: 't3' })],
      documents: [doc('d1', 'x')],
      itemDocuments: [
        { itemId: 'i1', documentId: 'd1', sort: 5 },
        { itemId: 'i5', documentId: 'd1', sort: 0 },
        { itemId: 'i4', documentId: 'd1', sort: 0 },
      ],
      canvases: [canvas('cv1', T + 4, 'Neu benannt')],
      canvasCards: [card('cv1', 'i1', T + 4, 64), card('cv-weg', 'i5')],
    });
    const { bundle: out, stats, joined } = mergeImportBundle(local, file, LABEL);
    expect(out.timeRanges.map((t) => [t.id, t.from])).toEqual([
      ['t1', '08:00'],
      ['t3', '14:00'],
    ]); // t2 überlappt t1 → draußen; t1 bleibt die Fassung des Geräts
    expect([...joined]).toEqual([['t2', 't1']]);
    expect(out.items.map((i) => [i.id, i.timeRangeId])).toEqual([
      ['i1', undefined],
      ['i4', 't1'],
      ['i5', 't3'],
    ]); // i4 hing am überlappenden t2 → liegt jetzt in t1
    expect(out.itemDocuments).toEqual([
      { itemId: 'i1', documentId: 'd1', sort: 0 },
      { itemId: 'i4', documentId: 'd1', sort: 0 },
      { itemId: 'i5', documentId: 'd1', sort: 0 },
    ]);
    expect(out.canvases[0].title).toBe('Neu benannt');
    expect(out.canvasCards.map((c) => [c.id, c.x])).toEqual([['cv1~item~i1', 64]]);
    expect(stats).toEqual({ added: 5, updated: 2, copies: 0, skipped: 1 });
    expect(() => parseExportBundle(JSON.stringify(out))).not.toThrow();
  });
});
