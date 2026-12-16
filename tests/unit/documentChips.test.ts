// r12c/p16b1 (Auftrag runde12-los-c, Paket 16b Anf. 1–3 and 6): the core of „mehrere Dokumente je Aufgabe“ – the card under a
// point (cardAt: cards only, never cells; with the board scrolled down and sideways, the frozen KW pane hides what lies under it),
// the counts the cards subscribe to (linkCounts: identities kept where nothing changed), the board's cards with a paperclip-only
// meta line (clipOnlyItems), the chip menu's order by arrows
// (movedInOrder) and the paperclip's tooltip (attachedLabel). The store side: docCountByItem/docItems follow link, unlink, delete
// and undo without a new identity for an autosave or a reorder.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { attachedLabel, clipOnlyItems, linkCounts, movedInOrder } from '../../src/core/domain/documents';
import { isoWeekOf } from '../../src/core/domain/isoWeek';
import type { ItemDocument } from '../../src/core/domain/types';
import { computeBoardLayout, type BoardLayoutInput, type CardMeasure } from '../../src/core/layout/boardLayout';
import { sideScrollOf } from '../../src/core/layout/boardScroll';
import { cardAt, cardRows } from '../../src/core/layout/geometry';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { setRepositoryForTests, useAppStore, writesSettled } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

function measures(n: number, prefix: string): CardMeasure[] {
  return Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, titleLines: 1, hasMeta: i % 2 === 1 }));
}

/** Ten columns at 1440 px with the details closed: the board scrolls sideways (B P11). */
function wideBoard(): BoardLayoutInput {
  const columns = Array.from({ length: 10 }, (_, i) => ({ id: `c${i}` }));
  const cells = (w: number) => Object.fromEntries(columns.map((c, i) => [c.id, measures(i % 3 === 0 ? 0 : 2, `w${w}-${c.id}-`)]));
  return {
    viewportWidth: 1440,
    viewportHeight: 900,
    inspectorWidth: 0,
    density: 'comfortable',
    settings: { stdColumnWidth: 240, maxSubColumns: 2 },
    columns,
    weeks: Array.from({ length: 12 }, (_, w) => ({ week: `2026-W${String(40 + w).padStart(2, '0')}`, cells: cells(w) })),
  };
}

describe('cardAt (Anf. 3, core only in 16b1)', () => {
  const layout = computeBoardLayout(wideBoard());
  const rows = cardRows(layout);

  it('hits the card under the point, in world coordinates', () => {
    const row = layout.rows[0];
    const slot = row.cells[1].slots[0];
    const x = layout.cellX[1] + slot.x + slot.width / 2;
    const y = row.top + slot.y + slot.height / 2;
    expect(cardAt({ x, y }, rows, { x: 0, y: 0 })).toBe(slot.itemId);
  });

  it('never a cell: beside, between and below cards, and in an empty cell → nothing', () => {
    const row = layout.rows[0];
    const cell = row.cells[1];
    const [a, b] = cell.slots;
    const left = layout.cellX[1];
    // between the two cards (the gap) and below the last one (the cell's foot)
    const gapY = row.top + a.y + a.height + (b.y - a.y - a.height) / 2;
    expect(b.y).toBeGreaterThan(a.y + a.height);
    expect(cardAt({ x: left + a.x + 4, y: gapY }, rows, { x: 0, y: 0 })).toBeUndefined();
    expect(cardAt({ x: left + b.x + 4, y: row.top + row.height - 2 }, rows, { x: 0, y: 0 })).toBeUndefined();
    // an empty cell (column 0 holds no card) and the KW column
    expect(row.cells[0].slots).toHaveLength(0);
    expect(cardAt({ x: layout.cellX[0] + 20, y: row.top + 20 }, rows, { x: 0, y: 0 })).toBeUndefined();
    expect(cardAt({ x: 10, y: row.top + 20 }, rows, { x: 0, y: 0 })).toBeUndefined();
    // beyond the last row
    expect(cardAt({ x: left + a.x + 4, y: layout.totalHeight + 50 }, rows, { x: 0, y: 0 })).toBeUndefined();
  });

  it('left and top edges belong to the card, right and bottom do not', () => {
    const row = layout.rows[1];
    const slot = row.cells[2].slots[0];
    const x0 = layout.cellX[2] + slot.x;
    const y0 = row.top + slot.y;
    expect(cardAt({ x: x0, y: y0 }, rows, { x: 0, y: 0 })).toBe(slot.itemId);
    expect(cardAt({ x: x0 + slot.width, y: y0 + 1 }, rows, { x: 0, y: 0 })).not.toBe(slot.itemId);
    expect(cardAt({ x: x0 + 1, y: y0 + slot.height }, rows, { x: 0, y: 0 })).not.toBe(slot.itemId);
  });

  it('with the board scrolled down and sideways: the 9th of 10 columns, the point in the viewport plus the offsets', () => {
    expect(layout.overflow).toBe(true);
    const side = sideScrollOf(layout.contentWidth, 1440, layout.kwColumnWidth);
    expect(side).not.toBeNull();
    const rowIndex = 7;
    const row = layout.rows[rowIndex];
    const slot = row.cells[8].slots[1];
    const scroll = { x: Math.round(layout.contentWidth - 1440), y: Math.round(row.top - 120) };
    const world = { x: layout.cellX[8] + slot.x + slot.width / 2, y: row.top + slot.y + slot.height / 2 };
    const point = { x: world.x - scroll.x, y: world.y - scroll.y };
    expect(point.x).toBeGreaterThan(side!.frozenLeft);
    expect(point.x).toBeLessThan(1440);
    expect(cardAt(point, rows, scroll, { side, viewEnd: 1440 })).toBe(slot.itemId);
    // the same point without the sideways offset lies elsewhere – never this card
    expect(cardAt(point, rows, { x: 0, y: scroll.y })).not.toBe(slot.itemId);
  });

  it('the frozen KW pane hides the content under it: a point there hits nothing, also over a scrolled card', () => {
    const side = sideScrollOf(layout.contentWidth, 1440, layout.kwColumnWidth)!;
    const row = layout.rows[0];
    const slot = row.cells[1].slots[0];
    // scrolled so far right that column 1's card lies under the frozen pane
    const scroll = { x: layout.cellX[1] + slot.x + 10 - 20, y: 0 };
    const point = { x: 20, y: row.top + slot.y + 5 };
    expect(point.x).toBeLessThan(side.frozenLeft);
    expect(cardAt(point, rows, scroll)).toBe(slot.itemId); // without the pane rule the card would count
    expect(cardAt(point, rows, scroll, { side, viewEnd: 1440 })).toBeUndefined();
  });

  it('works on a window of the rows (the visible ones only)', () => {
    const visible = cardRows(layout, 5, 8);
    expect(visible).toHaveLength(3);
    const row = layout.rows[6];
    const slot = row.cells[4].slots[0];
    expect(cardAt({ x: layout.cellX[4] + slot.x + 2, y: row.top + slot.y + 2 }, visible, { x: 0, y: 0 })).toBe(slot.itemId);
    // a row outside the window is not hit
    const far = layout.rows[1].cells[4].slots[0];
    expect(cardAt({ x: layout.cellX[4] + far.x + 2, y: layout.rows[1].top + far.y + 2 }, visible, { x: 0, y: 0 })).toBeUndefined();
  });
});

describe('linkCounts (Anf. 2: the cards subscribe to a number)', () => {
  const link = (itemId: string, documentId: string, sort = 0): ItemDocument => ({ itemId, documentId, sort });
  const group = (links: ItemDocument[]) => {
    const m = new Map<string, ItemDocument[]>();
    for (const l of links) m.set(l.itemId, [...(m.get(l.itemId) ?? []), l]);
    return m;
  };

  it('counts per item and the items with documents', () => {
    const c = linkCounts(group([link('a', 'd1'), link('a', 'd2', 1), link('b', 'd1')]));
    expect([...c.counts]).toEqual([
      ['a', 2],
      ['b', 1],
    ]);
    expect([...c.items].sort()).toEqual(['a', 'b']);
  });

  it('keeps both identities when no count changes (a reorder), the item set when only a count changes', () => {
    const before = linkCounts(group([link('a', 'd1'), link('a', 'd2', 1)]));
    expect(linkCounts(group([link('a', 'd2'), link('a', 'd1', 1)]), before)).toBe(before);
    const more = linkCounts(group([link('a', 'd1'), link('a', 'd2', 1), link('a', 'd3', 2)]), before);
    expect(more).not.toBe(before);
    expect(more.counts.get('a')).toBe(3);
    expect(more.items).toBe(before.items);
  });

  it('a new item set when an item gains its first or loses its last document', () => {
    const before = linkCounts(group([link('a', 'd1')]));
    const gained = linkCounts(group([link('a', 'd1'), link('b', 'd1')]), before);
    expect(gained.items).not.toBe(before.items);
    expect(gained.items.has('b')).toBe(true);
    const lost = linkCounts(group([link('b', 'd1')]), gained);
    expect(lost.items.has('a')).toBe(false);
    // an empty list counts as none
    expect(linkCounts(new Map([['a', []]])).items.size).toBe(0);
  });
});

describe('clipOnlyItems (P16B1-B1: the board reads only cards whose meta line comes from the paperclip)', () => {
  const dated = new Set(['d1', 'd2']);
  const hasDate = (id: string) => dated.has(id);

  it('keeps the undated items with documents, never the dated ones', () => {
    expect([...clipOnlyItems(new Set(['d1', 'u1', 'u2']), hasDate)].sort()).toEqual(['u1', 'u2']);
    expect(clipOnlyItems(new Set(['d1', 'd2']), hasDate).size).toBe(0);
  });

  it('the same set while it holds the same ids: a first document on a dated task never changes it', () => {
    const before = clipOnlyItems(new Set(['u1']), hasDate);
    expect(clipOnlyItems(new Set(['u1', 'd1']), hasDate, before)).toBe(before);
    expect(clipOnlyItems(new Set(['u1', 'd1', 'd2']), hasDate, before)).toBe(before);
    // an undated task gains its first document or loses its last one: a new set
    const gained = clipOnlyItems(new Set(['u1', 'u2']), hasDate, before);
    expect(gained).not.toBe(before);
    expect([...gained].sort()).toEqual(['u1', 'u2']);
    const lost = clipOnlyItems(new Set(['d1']), hasDate, gained);
    expect(lost.size).toBe(0);
    // a task loses its date while it has documents: its card keeps the meta line through the paperclip
    expect([...clipOnlyItems(new Set(['d1']), () => false, lost)]).toEqual(['d1']);
  });
});

describe('movedInOrder and attachedLabel (chip menu, paperclip tooltip)', () => {
  it('moves one place left or right; at the ends and for a stranger nothing', () => {
    expect(movedInOrder(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(movedInOrder(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'c', 'b']);
    expect(movedInOrder(['a', 'b', 'c'], 'a', -1)).toBeUndefined();
    expect(movedInOrder(['a', 'b', 'c'], 'c', 1)).toBeUndefined();
    expect(movedInOrder(['a'], 'x', 1)).toBeUndefined();
  });

  it('names the number and the titles in their order', () => {
    expect(attachedLabel(['Packliste', 'Route'])).toBe('2 Dokumente:\nPackliste\nRoute');
    expect(attachedLabel(['Ärztebrief'])).toBe('1 Dokument:\nÄrztebrief');
    expect(attachedLabel([])).toBe('0 Dokumente');
  });
});

describe('store: docCountByItem and docItems follow the links', () => {
  let n = 0;
  beforeEach(async () => {
    vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
    setRepositoryForTests(createRepository(createDb(`chips-${n++}`)));
    useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
    await useAppStore.getState().init();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('link, second link, autosave, reorder, unlink, delete and undo', async () => {
    const s = () => useAppStore.getState();
    const item = await s().createItem({ title: 'Wandern', columnId: s().columns[0].id, week: isoWeekOf('2026-10-09') });
    const itemId = item.id;
    const d1 = (await s().createDocument({ kind: 'document', title: 'Packliste', markdown: 'a' }))!;
    const d2 = (await s().createDocument({ kind: 'document', title: 'Route', markdown: 'b' }))!;
    expect(s().docCountByItem.get(itemId)).toBeUndefined();
    const items0 = s().docItems;

    await s().linkDocument(itemId, d1);
    expect(s().docCountByItem.get(itemId)).toBe(1);
    const items1 = s().docItems;
    expect(items1).not.toBe(items0);
    expect(items1.has(itemId)).toBe(true);

    await s().linkDocument(itemId, d2);
    expect(s().docCountByItem.get(itemId)).toBe(2);
    expect(s().docItems).toBe(items1); // the board's heights stay: the meta line was there already

    const counts2 = s().docCountByItem;
    await s().saveDocumentText(d1, 'a und mehr');
    expect(s().docCountByItem).toBe(counts2);
    await s().reorderItemDocuments(itemId, [d2, d1]);
    expect(s().docCountByItem).toBe(counts2);

    await s().unlinkDocument(itemId, d2);
    expect(s().docCountByItem.get(itemId)).toBe(1);
    await s().deleteDocument(d1);
    expect(s().docCountByItem.get(itemId)).toBeUndefined();
    expect(s().docItems.has(itemId)).toBe(false);
    await s().undo();
    await writesSettled();
    expect(s().docCountByItem.get(itemId)).toBe(1);
    expect(s().docItems.has(itemId)).toBe(true);
  });
});
