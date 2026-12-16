// r12s/p13 P13-B6 (Prüfung 1): on the phone an undated card dropped into a weekday compartment gets a date and so a date line –
// it lands 18 px taller than the gap it had while dragged (the ghost's height), and the frame and everything below grew by that
// in one frame. The gap of a section now has the height the card lands with there: each placeholder draws the card as it will
// stand in its section (droppedItem) and reports that height (gapHeights → landedGapHeight). Checked here:
// - droppedItem gives what the drop commit gives (appStore.boardPlacement, in the store) for every card, week, column, section;
// - the gap heights per page (withGapHeight, landedGapHeight);
// - with a card whose height depends on its date line and on the width of its section (a frame is narrower), the gap of the
//   landed height equals the layout after the commit for every source and target; with the ghost's height it does not (the bug).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { weekDays } from '../../src/core/domain/isoWeek';
import { applyPatch } from '../../src/core/domain/moveRules';
import { metaLabel } from '../../src/core/domain/placement';
import { droppedItem, effectiveSlotId, makeSlot, slotsOf } from '../../src/core/domain/slots';
import type { Column, ColumnSlot, Item } from '../../src/core/domain/types';
import { makeReflowSpec, reflowSectionGrowth, reflowSectionShift, type ReflowSpec } from '../../src/core/layout/listReflow';
import { buildPageGeom, landedGapHeight, MOBILE_PAGE, MOBILE_SLOT, NO_GAP_HEIGHTS, pageSections, type PageGeom, withGapHeight } from '../../src/core/layout/mobileGeometry';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { boardCellSections, boardPlacement, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

const M = MOBILE_PAGE;
const S = MOBILE_SLOT;
const PAD_BOTTOM = 9;
const W40 = '2026-W40';
const W41 = '2026-W41';
const W42 = '2026-W42';
const DAYS = weekDays(W41);
const MO = makeSlot('mo', 'Mo');
const DI = makeSlot('di', 'Di');
const NOTES = makeSlot('no', 'Notizen');

function item(id: string, columnId: string, extra: Partial<Item> = {}): Item {
  return { id, title: id, columnId, week: W41, sortKey: `a${id}`, createdAt: 0, updatedAt: 0, ...extra };
}

describe('droppedItem (the card as it lands in a section)', () => {
  const slots: ColumnSlot[] = [MO, DI, NOTES];

  it('an undated card into a weekday compartment gets that day of the target week – and so a date line', () => {
    const c = item('x', 'a');
    expect(metaLabel(c, [])).toBe('');
    const into = droppedItem(c, W41, 'b', slots, DI.id);
    expect(into).toMatchObject({ columnId: 'b', week: W41, date: DAYS[1] });
    expect(effectiveSlotId(into, slots)).toBe(DI.id);
    expect(metaLabel(into, [])).toBe('Di');
    // in the next week: Tuesday of that week
    expect(droppedItem(c, W42, 'b', slots, DI.id).date).toBe(weekDays(W42)[1]);
  });

  it('a dated card below the compartments loses date and time (requirement 9a) – and its date line; into a plain compartment it keeps them', () => {
    const c = item('x', 'b', { date: DAYS[0], start: '09:00', end: '10:00' });
    const below = droppedItem(c, W41, 'b', slots, null);
    expect(below.date).toBeUndefined();
    expect(below.start).toBeUndefined();
    expect(metaLabel(below, [])).toBe('');
    const notes = droppedItem(c, W41, 'b', slots, NOTES.id);
    expect(notes).toMatchObject({ date: DAYS[0], start: '09:00', slotId: NOTES.id });
  });

  it('a plain column: the card as it is, in another week its date moves along; its sort key stays', () => {
    const c = item('x', 'a', { date: DAYS[2] });
    expect(droppedItem(c, W41, 'c', [], null)).toEqual({ ...c, columnId: 'c' });
    expect(droppedItem(c, W40, 'a', [], null)).toMatchObject({ week: W40, date: weekDays(W40)[2], sortKey: c.sortKey });
  });
});

describe('droppedItem = the drop commit (boardPlacement) for every card, week, column and section', () => {
  let n = 0;
  beforeEach(() => {
    vi.setSystemTime(new Date(2026, 9, 9, 12, 0, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('display fields after the commit = droppedItem (without sort key)', async () => {
    const repo = createRepository(createDb(`mobile-landing-${n++}`));
    setRepositoryForTests(repo);
    useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined, keyboardLift: undefined });
    await useAppStore.getState().init();
    const s = () => useAppStore.getState();
    const [c1, c2] = s().columns;
    await s().setColumnSlots(c1.id, [MO, DI, NOTES], 'Fächer');
    const created = [
      await s().createItem({ title: 'a', columnId: c1.id, week: W41, date: DAYS[0], start: '09:00', end: '10:00' }),
      await s().createItem({ title: 'b', columnId: c1.id, week: W41, slotId: NOTES.id }),
      await s().createItem({ title: 'c', columnId: c1.id, week: W41 }),
      await s().createItem({ title: 'd', columnId: c2.id, week: W41, date: DAYS[1] }),
      await s().createItem({ title: 'e', columnId: c2.id, week: W41 }),
    ];
    let checked = 0;
    for (const it0 of created) {
      for (const week of [W40, W41, W42]) {
        for (const col of [c1, c2]) {
          const cur = s().columns.find((c) => c.id === col.id)!;
          const slots = slotsOf(cur);
          const sections = slots.length === 0 ? [undefined] : [...slots.map((_, i) => i), slots.length];
          for (const section of sections) {
            const target = section !== undefined && section < slots.length ? slots[section].id : null;
            const items = s().items;
            const placed = boardPlacement(items, s().settings, s().columns, it0.id, { week, columnId: col.id, ...(section === undefined ? {} : { section }), index: 0 });
            const after = placed ? applyPatch(items[it0.id], placed.patches.find((p) => p.itemId === it0.id)!.after) : items[it0.id];
            const landed = droppedItem(items[it0.id], week, col.id, slots, target);
            const { sortKey: _a, updatedAt: _b, ...want } = after;
            const { sortKey: _c, updatedAt: _d, ...got } = landed;
            expect(got, `${it0.title} → ${week} ${cur.name} ${section}`).toEqual(want);
            // and it stands in that section
            if (slots.length > 0) expect(effectiveSlotId(landed, slots) ?? null).toBe(target);
            checked++;
          }
        }
      }
    }
    expect(checked).toBe(5 * 3 * 5);
    // the store is untouched (boardPlacement only computes)
    expect(boardCellSections(s().items, s().settings, s().columns, W41, c1.id).lists.map((l) => l.length)).toEqual([1, 0, 1, 1]);
  });
});

describe('gap heights of a page (withGapHeight, landedGapHeight)', () => {
  it('a measured section gives its height; not measured, another page or a bad index give the ghost’s height', () => {
    let g = NO_GAP_HEIGHTS;
    expect(landedGapHeight(g, W41, 0, 44)).toBe(44);
    g = withGapHeight(g, W41, 3, 62);
    expect(g).toEqual({ week: W41, heights: [0, 0, 0, 62] });
    expect(landedGapHeight(g, W41, 3, 44)).toBe(62);
    expect(landedGapHeight(g, W41, 2, 44)).toBe(44); // not measured yet
    expect(landedGapHeight(g, W41, 9, 44)).toBe(44);
    expect(landedGapHeight(g, W41, -1, 44)).toBe(44);
    expect(landedGapHeight(g, W42, 3, 44)).toBe(44); // another page
    g = withGapHeight(g, W41, 1, 50);
    expect(g.heights).toEqual([0, 50, 0, 62]);
    // a measurement of another page replaces the old ones; 0 = gone again
    const h = withGapHeight(g, W42, 0, 70);
    expect(h).toEqual({ week: W42, heights: [70] });
    expect(landedGapHeight(withGapHeight(h, W42, 0, 0), W42, 0, 44)).toBe(44);
    expect(withGapHeight(h, W42, -1, 80)).toBe(h);
    // pure: the input stays
    expect(g.heights).toEqual([0, 50, 0, 62]);
  });
});

// --- the gap of the landed height = the layout after the commit -----------------------------------------------------------------

/** A card's height on the phone: one line, a second one for a long title in a frame (24 px narrower), the date line. */
function cardH(it: Item, inFrame: boolean): number {
  return 44 + (it.title.startsWith('long') && inFrame ? 20 : 0) + (metaLabel(it, []) ? 18 : 0);
}

type Cols = { col: Pick<Column, 'id' | 'slots'>; cards: Item[] }[];

function lists(cols: Cols) {
  return new Map(cols.map((c) => [c.col.id, c.cards] as const));
}

/** What MobilePage measures: per section its height (head and insets as drawn), per card its height in its section. */
function geomOf(cols: Cols): PageGeom {
  const sectionH = new Map<string, number>();
  const cardHs = new Map<string, number>();
  for (const { col, cards } of cols) {
    for (const sec of pageSections([col], new Map([[col.id, cards]]), {})) {
      const inFrame = sec.slotId !== undefined && sec.slotId !== '';
      const hs = sec.items.map((c) => cardH(c, inFrame));
      sec.items.forEach((c, i) => cardHs.set(c.id, hs[i]));
      const listH = hs.length === 0 ? M.emptyListH : hs.reduce((a, b) => a + b, 0) + (hs.length - 1) * M.cardGap;
      const h = sec.slotId === undefined ? M.headerH + listH + PAD_BOTTOM : sec.slotId === '' ? S.gap + listH + PAD_BOTTOM : (sec.first ? M.headerH : S.gap) + S.inset + listH + S.inset;
      sectionH.set(sec.key, h);
    }
  }
  return buildPageGeom(W41, cols.map((c) => c.col), lists(cols), {}, sectionH, cardHs);
}

/** The page after the drop of `id` into section `dst` at `index` – the card as droppedItem makes it (MobileBoard.onDrop). */
function afterDrop(cols: Cols, id: string, dst: number, index: number): { cols: Cols; landed: Item } {
  const secs = pageSections(cols.map((c) => c.col), lists(cols), {});
  const target = secs[dst];
  const card = cols.flatMap((c) => c.cards).find((c) => c.id === id)!;
  const without: Cols = cols.map((c) => ({ col: c.col, cards: c.cards.filter((x) => x.id !== id) }));
  const tc = without.find((c) => c.col.id === target.columnId)!;
  const landed = droppedItem(card, W41, tc.col.id, tc.col.slots ?? [], target.slotId === undefined || target.slotId === '' ? null : target.slotId);
  const parts = pageSections([tc.col], new Map([[tc.col.id, tc.cards]]), {}).map((s) => [...s.items]);
  const k = pageSections([tc.col], new Map([[tc.col.id, tc.cards]]), {}).findIndex((s) => s.slotId === target.slotId);
  parts[k].splice(Math.max(0, Math.min(parts[k].length, index)), 0, landed);
  tc.cards = parts.flat();
  return { cols: without, landed };
}

/** Does the shown layout (rest + gap) equal the layout after the commit? The largest difference of a section's top or height. */
function mismatch(cols: Cols, id: string, spec: ReflowSpec): number {
  const g = geomOf(cols);
  const g2 = geomOf(afterDrop(cols, id, spec.dstSection, spec.dstIndex).cols);
  let worst = 0;
  for (let s = 0; s < g.count; s++) {
    worst = Math.max(worst, Math.abs(g.tops[s] + reflowSectionShift(s, spec) - g2.tops[s]), Math.abs(g.heights[s] + reflowSectionGrowth(s, spec) - g2.heights[s]));
  }
  return worst;
}

describe('the phone’s gap of the landed height = the layout after the commit (P13-B6)', () => {
  const COLS: Cols = [
    { col: { id: 'a' }, cards: [item('a0', 'a'), item('long-a1', 'a'), item('a2', 'a', { date: DAYS[3] })] },
    { col: { id: 'b', slots: [MO, DI, NOTES] }, cards: [item('b0', 'b', { date: DAYS[0] }), item('long-b1', 'b', { slotId: NOTES.id }), item('b2', 'b'), item('long-b3', 'b', { date: DAYS[1] })] },
    { col: { id: 'c' }, cards: [] },
  ];

  it('every source to every target section and index: no difference with the landed height; with the ghost’s one there is', () => {
    const g = geomOf(COLS);
    const secs = pageSections(COLS.map((c) => c.col), lists(COLS), {});
    let cases = 0;
    let wrongWithGhost = 0;
    secs.forEach((src, ss) =>
      src.items.forEach((card, si) => {
        const ghostH = g.cardHs[ss][si];
        secs.forEach((dst, ds) => {
          const dstCount = dst.items.length - (ds === ss ? 1 : 0);
          for (let di = 0; di <= dstCount; di++) {
            const { landed } = afterDrop(COLS, card.id, ds, di);
            const landedH = cardH(landed, dst.slotId !== undefined && dst.slotId !== '');
            // what the placeholders report (their own section's measurement) and the controller takes for the gap
            const heights = withGapHeight(NO_GAP_HEIGHTS, W41, ds, landedH);
            const gapH = landedGapHeight(heights, W41, ds, ghostH);
            const spec = makeReflowSpec(g.cardHs, g.cardCounts, g.count, ss, si, ds, di, gapH, M.cardGap, M.emptyListH);
            expect(mismatch(COLS, card.id, spec), `${card.id} → ${ds}/${di}`).toBeCloseTo(0, 6);
            // before the fix: the gap had the ghost's height
            const old = makeReflowSpec(g.cardHs, g.cardCounts, g.count, ss, si, ds, di, ghostH, M.cardGap, M.emptyListH);
            const off = mismatch(COLS, card.id, old);
            expect(off).toBeCloseTo(Math.abs(landedH - ghostH), 6);
            if (off > 0) wrongWithGhost++;
            cases++;
          }
        });
      }),
    );
    expect(cases).toBeGreaterThan(80);
    // the cases P13-B6 found and their kin: into a weekday compartment (+ date line), below the compartments (− date line), a
    // long title into or out of a frame (± a line)
    expect(wrongWithGhost).toBeGreaterThan(20);
  });

  it('the case of Prüfung 1: an undated card from a plain column into the empty „Di“ – the frame’s new height is in the gap', () => {
    const g = geomOf(COLS);
    const di = 2; // a, b/mo, b/di …
    const ghostH = g.cardHs[0][0];
    const { landed } = afterDrop(COLS, 'a0', di, 0);
    expect(landed.date).toBe(DAYS[1]);
    const landedH = cardH(landed, true);
    expect(landedH - ghostH).toBe(18);
    const spec = makeReflowSpec(g.cardHs, g.cardCounts, g.count, 0, 0, di, 0, landedH, M.cardGap, M.emptyListH);
    const g2 = geomOf(afterDrop(COLS, 'a0', di, 0).cols);
    expect(g.heights[di] + reflowSectionGrowth(di, spec)).toBe(g2.heights[di]);
    expect(g.tops[di + 1] + reflowSectionShift(di + 1, spec)).toBe(g2.tops[di + 1]);
  });
});
