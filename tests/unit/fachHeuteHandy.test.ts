// „Heute“ am Handy, in den Details und bei der Wahl der Art (Paket r13-g22; Auftrag runde13-los-m, Paket G22 mit G22-E1 bis E4;
// Robin V390, V414 „Nur in der aktuellen Woche sichtbar“). Kern und Store, ohne Oberfläche:
// - the phone's page reads each column as the cell of its week (pageSections, buildPageGeom with cellSlotSource): „Heute“ and
//   „Allgemein“ only on the page of today's week, every other page shows the column without compartments; without `today` the
//   column has no compartment anywhere (before G22 the page drew „Heute“ in every week with every card in it);
// - the phone's gap = the page after the commit for every card of today's page to every section and place, the commit through the
//   phone's own way (MobileBoard.onDrop: the cell's compartments, then boardPlacement with the store's day);
// - over the edge: the source closes as after the commit, the card lands in the next week's plain cell (and back into „Allgemein“);
// - withTodayView, slotChoiceShown (G22-E3), isKindStart of „Heute“, setColumnSlots to and from „Heute“ (where the cards stand).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { applyPatch } from '../../src/core/domain/moveRules';
import { cellSlotSource, effectiveSlotId, type SlotColumn, slotChoiceShown, slotListOf, todaySlot, withTodayView } from '../../src/core/domain/slots';
import { isKindStart } from '../../src/core/domain/stages';
import type { Column, Id, Item } from '../../src/core/domain/types';
import { makeReflowSpec, reflowCardShift, reflowGapTop, reflowSectionGrowth, reflowSectionShift, type ReflowSpec } from '../../src/core/layout/listReflow';
import { buildPageGeom, closeSourceSpec, MOBILE_PAGE, MOBILE_SLOT, type PageColumn, pageSections, SLOT_EMPTY_LIST_H } from '../../src/core/layout/mobileGeometry';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { listOffsetOf } from '../../src/core/physics/listHitTest';
import { boardPlacement, cellSourceOf, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

// Wednesday 4 Nov 2026 (KW 45: Mo 2 … So 8)
const TODAY = '2026-11-04';
const W44 = '2026-W44';
const W45 = '2026-W45';
const W46 = '2026-W46';
const MO = '2026-11-02';
const DO = '2026-11-05';
const M = MOBILE_PAGE;
const S = MOBILE_SLOT;
const PAD_BOTTOM = 9;
const HEUTE = todaySlot('heute');

const column = (id: string, over: Partial<Column> = {}): Column => ({ id, name: id, colorKey: 'blue', order: 0, createdAt: 0, updatedAt: 0, ...over });
const heuteColumn = (id = 'alltag'): Column => column(id, { slots: [{ ...HEUTE }], slotMode: 'today' });
let seq = 0;
const card = (id: string, columnId: string, week: string, extra: Partial<Item> = {}): Item => ({ id, title: id, columnId, week, sortKey: `a${(seq++).toString(36).padStart(3, '0')}`, createdAt: 0, updatedAt: 0, ...extra });

/** The cards of a page per column in board order (MobileBoard groupItems: sortKey, then id). */
function listsOf(items: readonly Item[], week: string): Map<Id, Item[]> {
  const out = new Map<Id, Item[]>();
  for (const it of items) {
    if (it.week !== week) continue;
    out.set(it.columnId, [...(out.get(it.columnId) ?? []), it]);
  }
  for (const list of out.values()) list.sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : a.id < b.id ? -1 : 1));
  return out;
}

/** The scene of tests/web/heute.ts: „Uni“, „Alltag“ (Heute); KW 45 with Mi, Mo open (09–10), Mo done, Mo appointment, Do, one undated. */
function scene(): { columns: Column[]; items: Item[] } {
  return {
    columns: [column('uni'), heuteColumn()],
    items: [
      card('mi', 'alltag', W45, { date: TODAY }),
      card('mo', 'alltag', W45, { date: MO, start: '09:00', end: '10:00' }),
      card('mo-done', 'alltag', W45, { date: MO, doneAt: 1 }),
      card('mo-event', 'alltag', W45, { date: MO, kind: 'event', start: '18:00', end: '19:00' }),
      card('do', 'alltag', W45, { date: DO }),
      card('free', 'alltag', W45),
      card('prev', 'alltag', W44),
      card('next', 'alltag', W46),
      card('u1', 'uni', W45),
      card('u2', 'uni', W46),
    ],
  };
}

const ids = (list: readonly { id: string }[]) => list.map((c) => c.id);

describe('r13-g22: the page reads the cell of its week (pageSections, buildPageGeom with cellSlotSource)', () => {
  it('„Heute“ and „Allgemein“ only on the page of today’s week; every other page one section; the derivation decides the cards', () => {
    const { columns, items } = scene();
    const cols: PageColumn[] = columns.map((c) => withTodayView(c, TODAY));
    const here = pageSections(cols, listsOf(items, W45), {}, M, {}, W45);
    expect(here.map((s) => [s.columnId, s.slotId])).toEqual([
      ['uni', undefined],
      ['alltag', 'heute'],
      ['alltag', ''],
    ]);
    expect(ids(here[1].items)).toEqual(['mi', 'mo']);
    expect(ids(here[2].items)).toEqual(['mo-done', 'mo-event', 'do', 'free']);
    expect(here[1].listOffset).toBe(M.headerH + S.inset);
    expect(here[2].listOffset).toBe(S.freeGap);
    for (const week of [W44, W46]) {
      const other = pageSections(cols, listsOf(items, week), {}, M, {}, week);
      expect(other.filter((s) => s.columnId === 'alltag').map((s) => s.slotId), week).toEqual([undefined]);
      expect(other.find((s) => s.columnId === 'alltag')!.listOffset).toBe(M.headerH);
    }
    // counter case: without the view field the column has no compartment in any week (before G22 the page drew „Heute“ with every
    // card in it, in every week)
    for (const week of [W44, W45, W46]) expect(pageSections(columns, listsOf(items, week), {}, M, {}, week).map((s) => s.slotId)).toEqual([undefined, undefined]);
  });

  it('buildPageGeom: today’s page has the compartment (slot ids, its narrow empty row), the next page none (no slot ids)', () => {
    const { columns, items } = scene();
    const cols: PageColumn[] = columns.map((c) => withTodayView(c, TODAY));
    const g45 = buildPageGeom(W45, cols, listsOf(items, W45), {}, new Map(), new Map());
    expect(g45.slotIds).toEqual(['', 'heute', '']);
    expect(g45.emptyHs).toEqual([M.emptyListH, SLOT_EMPTY_LIST_H, M.emptyListH]);
    expect(g45.cardCounts).toEqual([1, 2, 4]);
    const g46 = buildPageGeom(W46, cols, listsOf(items, W46), {}, new Map(), new Map());
    expect(g46.slotIds).toBeUndefined();
    expect(g46.count).toBe(2);
    expect(g46.cardCounts).toEqual([1, 1]);
  });

  it('another kind is the same with and without the page’s week (its compartments in every week)', () => {
    const free = column('f', { slots: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] });
    const list = new Map([['f', [card('x', 'f', W45, { slotId: 'b' }), card('y', 'f', W45)]]]);
    expect(pageSections([free], list, {}, M, {}, W46)).toEqual(pageSections([free], list, {}));
  });
});

describe('r13-g22: view field, choice of compartments, the start of „Heute“', () => {
  it('withTodayView: a new object only for a „Heute“ column (never mutated); every other column and no day: itself', () => {
    const h = heuteColumn();
    const v = withTodayView(h, TODAY);
    expect(v).not.toBe(h);
    expect(v).toEqual({ ...h, today: TODAY });
    expect('today' in h).toBe(false);
    expect(withTodayView(v, TODAY)).toBe(v);
    expect(withTodayView(h, undefined)).toBe(h);
    const plain = column('uni');
    expect(withTodayView(plain, TODAY)).toBe(plain);
  });

  it('slotChoiceShown (G22-E3): „Eigene“ and „Projekt“ offer their compartments, „Wochentage“ and „Heute“ not (the day says it)', () => {
    expect(slotChoiceShown(column('a', { slots: [{ id: 's', label: 'Uni' }] }))).toBe(true);
    expect(slotChoiceShown(column('a', { slots: [{ id: 'p', label: 'Plan' }, { id: 'd', label: 'Done' }], slotMode: 'stages' }))).toBe(true);
    expect(slotChoiceShown(column('a', { slots: [{ id: 'm', label: 'Mo', weekday: 1 }], slotMode: 'weekdays' }))).toBe(false);
    expect(slotChoiceShown(heuteColumn())).toBe(false);
    expect(slotChoiceShown(withTodayView(heuteColumn(), TODAY))).toBe(false);
    expect(slotChoiceShown(column('a'))).toBe(false);
    expect(slotChoiceShown(undefined)).toBe(false);
  });

  it('isKindStart: „Heute“ is always its start (its one compartment), so a change without cards asks nothing', () => {
    expect(isKindStart([HEUTE], 'today', 'Neues Fach')).toBe(true);
    expect(isKindStart([HEUTE, { id: 'x', label: 'X' }], 'today', 'Neues Fach')).toBe(false);
    expect(isKindStart([{ id: 'n', label: 'Neues Fach' }], 'free', 'Neues Fach')).toBe(true);
  });
});

// ------------------------------------------------------------------------------------------------------------------------------
// The phone's drag on the page of today's week, committed the phone's way (MobileBoard.onDrop → boardPlacement)
// ------------------------------------------------------------------------------------------------------------------------------

let n = 0;
const state = () => useAppStore.getState();

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 10, 4, 12, 0, 0));
});
afterEach(() => {
  vi.useRealTimers();
});

/** A store with the scene's columns and cards (the second column „Heute“ through setColumnSlots, as the choice stores it). */
async function heuteStore(): Promise<{ uni: Id; alltag: Id }> {
  const repo = createRepository(createDb(`fach-heute-handy-${n++}`));
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined, keyboardLift: undefined });
  await state().init();
  const [c1, c2] = state().columns;
  await state().setColumnSlots(c2.id, [todaySlot('heute')], 'Fächer: Heute', 'today');
  const add = (title: string, columnId: Id, week: string, extra: Partial<Item> = {}) => state().createItem({ title, columnId, week, ...extra });
  await add('mi', c2.id, W45, { date: TODAY });
  await add('mo', c2.id, W45, { date: MO, start: '09:00', end: '10:00' });
  const done = await add('mo-done', c2.id, W45, { date: MO });
  await state().setItemsDone([done!.id]);
  await add('mo-event', c2.id, W45, { date: MO, kind: 'event' });
  await add('do', c2.id, W45, { date: DO });
  await add('free', c2.id, W45);
  await add('next', c2.id, W46);
  await add('u1', c1.id, W45);
  await add('u2', c1.id, W46);
  return { uni: c1.id, alltag: c2.id };
}

/** Card heights by title (some taller: a meta line). */
const HEIGHT: Record<string, number> = { mi: 60, mo: 60, 'mo-done': 60, 'mo-event': 60, do: 60, free: 44, next: 44, u1: 44, u2: 44 };

/** The store's visible columns as the phone's page holds them (withTodayView) and the cards of `week` in board order. */
function page(items: Record<Id, Item>, week: string, cols: readonly Id[]) {
  const columns = cols.map((id) => withTodayView(state().columns.find((c) => c.id === id)!, state().today) as PageColumn);
  const lists = listsOf(Object.values(items), week);
  const sections = pageSections(columns, lists, {}, M, {}, week);
  const sectionH = new Map<string, number>();
  const cardH = new Map<string, number>();
  const listH = (cards: readonly Item[], empty: number) => (cards.length === 0 ? empty : cards.reduce((a, c) => a + HEIGHT[c.title], 0) + (cards.length - 1) * M.cardGap);
  for (const it of Object.values(items)) cardH.set(it.id, HEIGHT[it.title]);
  // what MobilePage measures per section (head and the frame's insets as drawn)
  for (const sec of sections) {
    let h: number;
    if (sec.slotId === undefined) h = M.headerH + listH(sec.items, M.emptyListH) + PAD_BOTTOM;
    else if (sec.slotId === '') h = S.freeGap + listH(sec.items, M.emptyListH) + PAD_BOTTOM;
    else h = (sec.first ? M.headerH : S.gap) + S.inset + listH(sec.items, SLOT_EMPTY_LIST_H) + S.inset;
    sectionH.set(sec.key, h);
  }
  const g = buildPageGeom(week, columns, lists, {}, sectionH, cardH);
  return { sections, g };
}

/** Content y of every card on the page; `spec` = the gap's offsets (null = rest). */
function positions(p: ReturnType<typeof page>, spec: ReflowSpec | null, skipId = ''): Map<string, number> {
  const out = new Map<string, number>();
  p.sections.forEach((sec, s) =>
    sec.items.forEach((c, i) => {
      if (c.id === skipId) return;
      const dy = spec ? reflowSectionShift(s, spec) + reflowCardShift(s, i, spec) : 0;
      out.set(c.id, p.g.tops[s] + listOffsetOf(p.g, s) + p.g.cardYs[s][i] + dy);
    }),
  );
  return out;
}

/** The phone's drop (MobileBoard.onDrop): the compartments of the target CELL, then boardPlacement; the items after its patches. */
function phoneDrop(items: Record<Id, Item>, id: Id, intent: { week: string; columnId: Id; slotId: string; index: number }): Record<Id, Item> {
  const s = state();
  const slots = slotListOf(cellSourceOf(s.columns, intent.columnId, intent.week, s.today));
  const section = slots.length === 0 ? undefined : intent.slotId === '' ? slots.length : Math.max(0, slots.findIndex((x) => x.id === intent.slotId));
  const placed = boardPlacement(items, s.settings, s.columns, id, { week: intent.week, columnId: intent.columnId, ...(section === undefined ? {} : { section }), index: intent.index }, s);
  if (!placed) return items;
  const next = { ...items };
  for (const p of placed.patches) next[p.itemId] = applyPatch(next[p.itemId], p.after);
  return next;
}

describe('r13-g22: the phone’s gap on the page of today’s week = the page after the commit', () => {
  it('every card of KW 45 to every section and place of its page – into „Heute“ dated today, out of it into „Allgemein“ undated', async () => {
    const b = await heuteStore();
    const items = state().items;
    const p = page(items, W45, [b.uni, b.alltag]);
    expect(p.sections.map((s) => s.slotId)).toEqual([undefined, 'heute', '']);
    let cases = 0;
    p.sections.forEach((src, ss) =>
      src.items.forEach((c, si) => {
        p.sections.forEach((dst, ds) => {
          const dstCount = dst.items.length - (ds === ss ? 1 : 0);
          for (let di = 0; di <= dstCount; di++) {
            const spec = makeReflowSpec(p.g.cardHs, p.g.cardCounts, p.g.count, ss, si, ds, di, HEIGHT[c.title], M.cardGap, M.emptyListH, p.g.emptyHs, p.g.floors);
            const after = phoneDrop(items, c.id, { week: W45, columnId: dst.columnId, slotId: dst.slotId ?? '', index: di });
            const q = page(after, W45, [b.uni, b.alltag]);
            const label = `${c.title} → ${ds}/${di}`;
            // the card stands in the target section at its place
            expect(ids(q.sections[ds].items).indexOf(c.id), label).toBe(di);
            // the landing (the gap's top) and every other card as after the commit
            const gapTop = reflowGapTop(p.g.cardHs[ds], p.g.cardCounts[ds], ds === ss ? si : -1, di, spec.spacing);
            expect(p.g.tops[ds] + reflowSectionShift(ds, spec) + listOffsetOf(p.g, ds) + gapTop, label).toBeCloseTo(positions(q, null).get(c.id)!, 6);
            const shown = positions(p, spec, c.id);
            const rest = positions(q, null, c.id);
            for (const [id, y] of shown) expect(y, `${label}: ${state().items[id].title}`).toBeCloseTo(rest.get(id)!, 6);
            for (let s = 0; s < p.g.count; s++) expect(p.g.heights[s] + reflowSectionGrowth(s, spec), `${label}: height ${s}`).toBeCloseTo(q.g.heights[s], 6);
            // the date: into „Heute“ today (sorting within it keeps „seit Mo“), out of it into „Allgemein“ none
            const moved = after[c.id];
            if (dst.slotId === 'heute' && src.slotId !== 'heute') expect(moved.date, label).toBe(TODAY);
            if (dst.slotId === 'heute' && src.slotId === 'heute') expect(moved.date, label).toBe(items[c.id].date);
            if (dst.slotId === '' && src.slotId === 'heute') expect(moved.date, label).toBeUndefined();
            cases++;
          }
        });
      }),
    );
    expect(cases).toBeGreaterThan(40);
  });

  it('over the edge: the source closes as after the commit; the card lands in the next week’s plain cell, back into „Allgemein“', async () => {
    const b = await heuteStore();
    const items = state().items;
    const p = page(items, W45, [b.uni, b.alltag]);
    const mi = Object.values(items).find((i) => i.title === 'mi')!;
    const [ss, si] = [1, ids(p.sections[1].items).indexOf(mi.id)];
    const spec = closeSourceSpec(p.g.cardHs, p.g.cardCounts, p.g.count, ss, si, M.cardGap, M.emptyListH, p.g.emptyHs, p.g.floors);
    // the drop while the edge flips: the old page's target (its compartment „Heute“), the week after the flip, at the end
    const after = phoneDrop(items, mi.id, { week: W46, columnId: b.alltag, slotId: 'heute', index: Number.MAX_SAFE_INTEGER });
    expect(after[mi.id]).toMatchObject({ week: W46, date: '2026-11-11' });
    expect(after[mi.id].slotId).toBeUndefined();
    const q45 = page(after, W45, [b.uni, b.alltag]);
    for (let s = 0; s < p.g.count; s++) {
      expect(p.g.tops[s] + reflowSectionShift(s, spec), `top ${s}`).toBeCloseTo(q45.g.tops[s], 6);
      expect(p.g.heights[s] + reflowSectionGrowth(s, spec), `height ${s}`).toBeCloseTo(q45.g.heights[s], 6);
    }
    const q46 = page(after, W46, [b.uni, b.alltag]);
    expect(q46.g.slotIds).toBeUndefined();
    expect(ids(q46.sections[1].items)).toEqual([...ids(page(items, W46, [b.uni, b.alltag]).sections[1].items), mi.id]);
    // back from the plain page of KW 46 over the edge: „Allgemein“ of KW 45 at its end (no compartment named there: ''), its date
    // moves back with the week – Wednesday is today again, so the derivation puts it into „Heute“ (as on the board)
    const back = phoneDrop(after, mi.id, { week: W45, columnId: b.alltag, slotId: '', index: Number.MAX_SAFE_INTEGER });
    expect(back[mi.id]).toMatchObject({ week: W45 });
    const next = Object.values(items).find((i) => i.title === 'next')!;
    const free = phoneDrop(items, next.id, { week: W45, columnId: b.alltag, slotId: '', index: Number.MAX_SAFE_INTEGER });
    expect(free[next.id]).toMatchObject({ week: W45 });
    expect(free[next.id].date).toBeUndefined();
    expect(effectiveSlotId(free[next.id], cellSourceOf(state().columns, b.alltag, W45, state().today))).toBeUndefined();
    expect(ids(page(free, W45, [b.uni, b.alltag]).sections[2].items).at(-1)).toBe(next.id);
  });
});

// ------------------------------------------------------------------------------------------------------------------------------
// The choice of the kind in the store (setColumnSlots with the store's day)
// ------------------------------------------------------------------------------------------------------------------------------

describe('r13-g22: setColumnSlots to and from „Heute“ – where the cards stand counts with the store’s day', () => {
  it('to „Heute“: no reference stays, cards of today stand in it, the others come to the top of „Allgemein“; undo brings all back', async () => {
    const repo = createRepository(createDb(`fach-heute-handy-${n++}`));
    setRepositoryForTests(repo);
    useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined, keyboardLift: undefined });
    await state().init();
    const c = state().columns[0].id;
    await state().setColumnSlots(c, [{ id: 'uni', label: 'Uni' }, { id: 'arbeit', label: 'Arbeit' }], 'Fächer: Eigene', 'free');
    const free = await state().createItem({ title: 'frei', columnId: c, week: W45 });
    const uni = await state().createItem({ title: 'uni', columnId: c, week: W45, slotId: 'uni' });
    const today = await state().createItem({ title: 'heute', columnId: c, week: W45, slotId: 'arbeit', date: TODAY });
    const before = { ...state().items };
    expect(await state().setColumnSlots(c, [todaySlot('h')], 'Fächer: Heute', 'today')).toBe(true);
    const col = state().columns.find((x) => x.id === c)!;
    expect(col).toMatchObject({ slots: [{ id: 'h', label: 'Heute' }], slotMode: 'today' });
    expect('today' in col).toBe(false);
    const src = cellSourceOf(state().columns, c, W45, state().today) as SlotColumn;
    for (const id of [free!.id, uni!.id, today!.id]) expect(state().items[id].slotId).toBeUndefined();
    expect(effectiveSlotId(state().items[today!.id], src)).toBe('h');
    expect(effectiveSlotId(state().items[uni!.id], src)).toBeUndefined();
    // the card that left „Uni“ stands at the top of „Allgemein“ (above the one that was there)
    expect(state().items[uni!.id].sortKey < state().items[free!.id].sortKey).toBe(true);
    await state().undo();
    for (const id of [free!.id, uni!.id, today!.id]) {
      expect(state().items[id].slotId).toBe(before[id].slotId);
      expect(state().items[id].sortKey).toBe(before[id].sortKey);
    }
    // „Eigene“ is stored without a kind (storedSlotMode)
    expect(state().columns.find((x) => x.id === c)).toMatchObject({ slots: [{ id: 'uni' }, { id: 'arbeit' }] });
    expect(state().columns.find((x) => x.id === c)).not.toHaveProperty('slotMode');
  });

  it('from „Heute“: the cards that stood in it (by the store’s day) come to the top of „Allgemein“ of the new kind', async () => {
    const b = await heuteStore();
    const byTitle = (t: string) => Object.values(state().items).find((i) => i.title === t)!;
    const freeKey = byTitle('free').sortKey;
    expect(await state().setColumnSlots(b.alltag, [{ id: 'neu', label: 'Neues Fach' }], 'Fächer: Eigene', 'free')).toBe(true);
    // Wednesday and Monday's open task stood in „Heute“ and stand in „Allgemein“ now, above the cards that were there
    expect(byTitle('mi').sortKey < byTitle('mo-done').sortKey).toBe(true);
    expect(byTitle('mo').sortKey < byTitle('mo-done').sortKey).toBe(true);
    expect(byTitle('free').sortKey).toBe(freeKey);
    expect(byTitle('mi').date).toBe(TODAY);
    // „Eigene“ in every week (stored without a kind), its one „Neues Fach“
    expect(slotListOf(cellSlotSource(state().columns.find((c) => c.id === b.alltag), W46))).toEqual([{ id: 'neu', label: 'Neues Fach' }]);
    expect(state().columns.find((c) => c.id === b.alltag)).not.toHaveProperty('slotMode');
  });
});
