// Compartments on the phone board (r12s/p13 requirement 5 „Handy-Board ebenso“): a column with compartments is one panel with
// a frame per compartment and its cards without one below; in the page geometry each is a section of its own (pageSections),
// with its own list offset (listOffsets). Checked like tests/unit/mobileGeometry.test.ts: what MobilePage measures (heights per
// section key, cards per id), the phone's hit test with the gap (listHitTest), and that the gap shown equals the layout after
// the commit for every source and every target – into a compartment, out of one, between compartments and columns.
// r13-u9 (U9 requirement 5, U-E13): an empty compartment is a narrow row (its list SLOT_EMPTY_LIST_H), a compartment with cards at
// least as tall as its name on its side (its list's floor, PageGeom.floors), frames 4 apart and „Allgemein“ 8 below
// (MOBILE_SLOT.gap, freeGap) – the gap model takes the empty heights and floors per section (makeReflowSpec, closeSourceSpec).

import { describe, expect, it } from 'vitest';

import { weekDays } from '../../src/core/domain/isoWeek';
import { applyPatch } from '../../src/core/domain/moveRules';
import { makeSlot, slotDropPatch } from '../../src/core/domain/slots';
import type { ColumnSlot, Item } from '../../src/core/domain/types';
import { makeReflowSpec, reflowCardShift, reflowGapTop, reflowSectionGrowth, reflowSectionShift, type ReflowSpec } from '../../src/core/layout/listReflow';
import { buildPageGeom, closeSourceSpec, foldListHeight, MOBILE_PAGE, MOBILE_SLOT, pageSections, type PageGeom, sectionKey, SLOT_EMPTY_LIST_H } from '../../src/core/layout/mobileGeometry';
import { HYSTERESIS_PX, INSERT_DEADZONE_PX } from '../../src/core/physics/hitTest';
import { listHitTest, listOffsetOf } from '../../src/core/physics/listHitTest';

const M = MOBILE_PAGE;
const S = MOBILE_SLOT;
const PAD_BOTTOM = 9;
const WEEK = '2026-W41';
const DAYS = weekDays(WEEK);

const MO = makeSlot('mo', 'Mo');
const DI = makeSlot('di', 'Di');
const NOTES = makeSlot('no', 'Notizen');

type Card = Pick<Item, 'id'> & Partial<Pick<Item, 'slotId' | 'date'>> & { h: number };
interface Col {
  id: string;
  slots?: ColumnSlot[];
  cards: Card[];
}

/** r13-u9: the least list heights of compartments with cards (MobilePage: their names on their side) – „Notizen“ taller than its card. */
const FLOORS = new Map<string, number>([
  [sectionKey('b', NOTES.id), 70],
  [sectionKey('b', MO.id), 30],
]);

/** What MobilePage measures: per section key its height (head and frame insets as drawn), per card its height. */
function measured(cols: Col[], collapsed: Record<string, boolean> = {}): { sectionH: Map<string, number>; cardH: Map<string, number> } {
  const sectionH = new Map<string, number>();
  const cardH = new Map<string, number>();
  const listH = (cards: readonly { id: string }[], empty = M.emptyListH, floor = 0) =>
    cards.length === 0 ? empty : Math.max(floor, cards.reduce((a, c) => a + (c as Card).h, 0) + (cards.length - 1) * M.cardGap);
  for (const col of cols) {
    for (const c of col.cards) cardH.set(c.id, c.h);
    for (const sec of pageSections([col], new Map([[col.id, col.cards]]), collapsed)) {
      const folded = !!collapsed[col.id];
      let h: number;
      if (sec.slotId === undefined) h = M.headerH + (folded ? 0 : listH(sec.items)) + PAD_BOTTOM;
      else if (sec.slotId === '') h = S.freeGap + listH(sec.items) + PAD_BOTTOM;
      else h = (sec.first ? M.headerH : S.gap) + S.inset + listH(sec.items, SLOT_EMPTY_LIST_H, FLOORS.get(sec.key) ?? 0) + S.inset;
      sectionH.set(sec.key, h);
    }
  }
  return { sectionH, cardH };
}

function geomOf(cols: Col[], collapsed: Record<string, boolean> = {}): PageGeom {
  const { sectionH, cardH } = measured(cols, collapsed);
  return buildPageGeom(WEEK, cols, new Map(cols.map((c) => [c.id, c.cards] as const)), collapsed, sectionH, cardH, M, FLOORS);
}

/** The cards of each section in display order (as the page renders them). */
function sectionsOf(cols: Col[]): Card[][] {
  return pageSections(cols, new Map(cols.map((c) => [c.id, c.cards] as const)), {}).map((s) => s.items as Card[]);
}

/** Positions of every card in content coordinates; `spec` = shown offsets (null = rest). */
function positions(cols: Col[], g: PageGeom, spec: ReflowSpec | null, skipId = ''): Map<string, number> {
  const out = new Map<string, number>();
  sectionsOf(cols).forEach((list, s) =>
    list.forEach((c, i) => {
      if (c.id === skipId) return;
      const dy = spec ? reflowSectionShift(s, spec) + reflowCardShift(s, i, spec) : 0;
      out.set(c.id, g.tops[s] + listOffsetOf(g, s) + g.cardYs[s][i] + dy);
    }),
  );
  return out;
}

/** The data after the drop of `id` into section `dst` at `index` (as MobileBoard.onDrop: column, compartment, place). */
function dropped(cols: Col[], id: string, dst: number, index: number): Col[] {
  const secs = pageSections(cols, new Map(cols.map((c) => [c.id, c.cards] as const)), {});
  const target = secs[dst];
  let card: Card | undefined;
  const without = cols.map((c) => ({ ...c, cards: c.cards.filter((x) => (x.id === id ? ((card = x), false) : true)) }));
  if (!card) throw new Error(id);
  const slot = target.slotId;
  const col = without.find((c) => c.id === target.columnId)!;
  // into the target as the drop does it (slotDropPatch: a weekday compartment sets the date, below the compartments a binding
  // date goes)
  const it: Item = { id, title: id, columnId: col.id, week: WEEK, sortKey: 'a0', createdAt: 0, updatedAt: 0, ...(card.date ? { date: card.date } : {}), ...(card.slotId ? { slotId: card.slotId } : {}) };
  const after = applyPatch(it, slotDropPatch(it, col.slots ?? [], slot === undefined || slot === '' ? null : slot));
  const moved: Card = { id, h: card.h, ...(after.date ? { date: after.date } : {}), ...(after.slotId ? { slotId: after.slotId } : {}) };
  const list = pageSections([col], new Map([[col.id, col.cards]]), {});
  // rebuild the column's cards section by section with the card inserted at its index
  const k = list.findIndex((s) => s.slotId === slot);
  const parts = list.map((s) => [...(s.items as Card[])]);
  parts[k].splice(Math.max(0, Math.min(parts[k].length, index)), 0, moved);
  col.cards = parts.flat();
  return without;
}

function expectGapMatchesCommit(cols: Col[], id: string, src: [number, number], spec: ReflowSpec): void {
  const g = geomOf(cols);
  const after = dropped(cols, id, spec.dstSection, spec.dstIndex);
  const g2 = geomOf(after);
  // landing as useMobileDrag.settle: the gap's top in the target section
  const dst = spec.dstSection;
  const gapTop = reflowGapTop(g.cardHs[dst], g.cardCounts[dst], dst === spec.srcSection ? spec.srcIndex : -1, spec.dstIndex, spec.spacing);
  const landing = g.tops[dst] + reflowSectionShift(dst, spec) + listOffsetOf(g, dst) + gapTop;
  expect(landing, `${id} → ${dst}/${spec.dstIndex}`).toBeCloseTo(positions(after, g2, null).get(id)!, 6);
  const shown = positions(cols, g, spec, id);
  const rest = positions(after, g2, null, id);
  expect(shown.size).toBe(rest.size);
  for (const [cid, y] of shown) expect(y, `${id} → ${dst}/${spec.dstIndex}: ${cid}`).toBeCloseTo(rest.get(cid)!, 6);
  for (let s = 0; s < g.count; s++) {
    expect(g.tops[s] + reflowSectionShift(s, spec)).toBeCloseTo(g2.tops[s], 6);
    expect(g.heights[s] + reflowSectionGrowth(s, spec)).toBeCloseTo(g2.heights[s], 6);
  }
  void src;
}

const COLS: Col[] = [
  { id: 'a', cards: [{ id: 'a0', h: 44 }, { id: 'a1', h: 60 }] },
  {
    id: 'b',
    slots: [MO, DI, NOTES],
    cards: [
      { id: 'b0', h: 44, date: DAYS[0] },
      { id: 'b1', h: 60, slotId: NOTES.id },
      { id: 'b2', h: 44 },
      { id: 'b3', h: 44, date: DAYS[0] },
    ],
  },
  { id: 'c', slots: [MO], cards: [] },
];

describe('pageSections and buildPageGeom with compartments', () => {
  it('a column with compartments: one section per compartment, then the cards without one; offsets as drawn', () => {
    const secs = pageSections(COLS, new Map(COLS.map((c) => [c.id, c.cards] as const)), {});
    expect(secs.map((s) => s.key)).toEqual(['a', sectionKey('b', MO.id), sectionKey('b', DI.id), sectionKey('b', NOTES.id), 'b/', 'c/mo', 'c/']);
    expect(secs.map((s) => s.items.map((i) => i.id))).toEqual([['a0', 'a1'], ['b0', 'b3'], [], ['b1'], ['b2'], [], []]);
    expect(secs.map((s) => s.listOffset)).toEqual([M.headerH, M.headerH + S.inset, S.gap + S.inset, S.gap + S.inset, S.freeGap, M.headerH + S.inset, S.freeGap]);
    expect(secs.map((s) => [s.first, s.last])).toEqual([
      [true, true],
      [true, false],
      [false, false],
      [false, false],
      [false, true],
      [true, false],
      [false, true],
    ]);
    // a dated card stands in its weekday's compartment by itself
    const dated = pageSections([{ id: 'b', slots: [MO, DI] }], new Map([['b', [{ id: 'x', date: DAYS[1] }]]]), {});
    expect(dated.map((s) => s.items.map((i) => i.id))).toEqual([[], ['x'], []]);
  });

  it('the sections of a panel follow each other, the gap between columns after the last; slot ids and offsets per section', () => {
    const g = geomOf(COLS);
    const { sectionH } = measured(COLS);
    const h = (k: string) => sectionH.get(k)!;
    expect(g.count).toBe(7);
    expect(g.columnIds).toEqual(['a', 'b', 'b', 'b', 'b', 'c', 'c']);
    expect(g.slotIds).toEqual(['', MO.id, DI.id, NOTES.id, '', MO.id, '']);
    const t0 = M.padTop;
    const t1 = t0 + h('a') + M.sectionGap;
    expect(g.tops.slice(0, 5)).toEqual([t0, t1, t1 + h('b/mo'), t1 + h('b/mo') + h('b/di'), t1 + h('b/mo') + h('b/di') + h('b/no')]);
    expect(g.tops[5]).toBe(g.tops[4] + h('b/') + M.sectionGap);
    expect(g.listOffsets).toEqual([M.headerH, M.headerH + S.inset, S.gap + S.inset, S.gap + S.inset, S.freeGap, M.headerH + S.inset, S.freeGap]);
    expect(listOffsetOf(g, 4)).toBe(S.freeGap);
    // r13-u9: empty heights and floors per section – compartments their narrow row and their name, every other section the „+“ field
    expect(g.emptyHs).toEqual([M.emptyListH, SLOT_EMPTY_LIST_H, SLOT_EMPTY_LIST_H, SLOT_EMPTY_LIST_H, M.emptyListH, SLOT_EMPTY_LIST_H, M.emptyListH]);
    expect(g.floors).toEqual([0, 30, 0, 70, 0, 0, 0]);
    expect([S.gap, S.freeGap, S.emptyH, SLOT_EMPTY_LIST_H]).toEqual([4, 8, 20, 12]);
    expect(listOffsetOf({ listOffset: 44 }, 3)).toBe(44);
  });

  it('a page without compartments is exactly as before (no slot ids, one offset); a folded panel is one section', () => {
    const plain = geomOf([COLS[0]]);
    expect(plain.slotIds).toBeUndefined();
    expect(plain.listOffsets).toBeUndefined();
    const { sectionH, cardH } = measured(COLS, { b: true });
    const folded = buildPageGeom(WEEK, COLS, new Map(COLS.map((c) => [c.id, c.cards] as const)), { b: true }, sectionH, cardH);
    expect(folded.columnIds).toEqual(['a', 'b', 'c', 'c']);
    expect(folded.heights[1]).toBe(0);
    expect(folded.cardCounts[1]).toBe(0);
  });
});

describe('the phone’s gap with compartments = the layout after the commit', () => {
  /** A drag along `path` (finger y, content coordinates) from section/index `src`; the last spec. */
  function drag(cols: Col[], src: [number, number], path: number[]): ReflowSpec {
    const g = geomOf(cols);
    const ghostH = sectionsOf(cols)[src[0]][src[1]].h;
    const specFor = (s: number, i: number) => makeReflowSpec(g.cardHs, g.cardCounts, g.count, src[0], src[1], s, i, ghostH, M.cardGap, M.emptyListH, g.emptyHs, g.floors);
    let cur = { section: src[0], index: src[1] };
    let spec = specFor(src[0], src[1]);
    for (const y of path) {
      const r = listHitTest(y, g, spec, cur.section, cur.index, HYSTERESIS_PX, INSERT_DEADZONE_PX, true);
      if (r.section === cur.section && r.index === cur.index) continue;
      cur = r;
      spec = specFor(r.section, r.index);
    }
    return spec;
  }

  it('every source to every target section and index', () => {
    const g = geomOf(COLS);
    const secs = sectionsOf(COLS);
    let n = 0;
    secs.forEach((l, ss) =>
      l.forEach((c, si) => {
        secs.forEach((dl, ds) => {
          const dstCount = dl.length - (ds === ss ? 1 : 0);
          for (let di = 0; di <= dstCount; di++) {
            const spec = makeReflowSpec(g.cardHs, g.cardCounts, g.count, ss, si, ds, di, c.h, M.cardGap, M.emptyListH, g.emptyHs, g.floors);
            expectGapMatchesCommit(COLS, c.id, [ss, si], spec);
            n++;
          }
        });
      }),
    );
    expect(n).toBeGreaterThan(60);
  });

  it('a finger moving down from column a through the compartments of b: every compartment is a target on the way, then below them', () => {
    const g = geomOf(COLS);
    const y0 = g.tops[0] + M.headerH + g.cardYs[0][0] + 20;
    const end = g.tops[4] + listOffsetOf(g, 4) + 30;
    const seen: number[] = [];
    let cur = { section: 0, index: 0 };
    const specFor = (s: number, i: number) => makeReflowSpec(g.cardHs, g.cardCounts, g.count, 0, 0, s, i, 44, M.cardGap, M.emptyListH, g.emptyHs, g.floors);
    let spec = specFor(0, 0);
    for (let y = y0; y <= end + 200; y += 3) {
      const r = listHitTest(y, g, spec, cur.section, cur.index, HYSTERESIS_PX, INSERT_DEADZONE_PX, true);
      if (r.section !== cur.section || r.index !== cur.index) {
        cur = r;
        spec = specFor(r.section, r.index);
      }
      if (seen[seen.length - 1] !== cur.section) seen.push(cur.section);
    }
    expect(seen.slice(0, 5)).toEqual([0, 1, 2, 3, 4]);
    // and the shown layout at the end is the one after the commit
    expectGapMatchesCommit(COLS, 'a0', [0, 0], drag(COLS, [0, 0], Array.from({ length: 80 }, (_, k) => y0 + ((end - y0) * (k + 1)) / 80)));
  });
});

describe('r13-u9: the source closes (a drop into another week) – every section as after the commit, floors and narrow rows included', () => {
  it('each card of the page leaves it: tops and heights shown = the page without it', () => {
    const g = geomOf(COLS);
    const secs = sectionsOf(COLS);
    let n = 0;
    secs.forEach((l, ss) =>
      l.forEach((c, si) => {
        const spec = closeSourceSpec(g.cardHs, g.cardCounts, g.count, ss, si, M.cardGap, M.emptyListH, g.emptyHs, g.floors);
        expect(spec.close).toBe(1);
        const after = COLS.map((col) => ({ ...col, cards: col.cards.filter((x) => x.id !== c.id) }));
        const g2 = geomOf(after);
        for (let s = 0; s < g.count; s++) {
          expect(g.tops[s] + reflowSectionShift(s, spec), `${c.id} out: top ${s}`).toBeCloseTo(g2.tops[s], 6);
          expect(g.heights[s] + reflowSectionGrowth(s, spec), `${c.id} out: height ${s}`).toBeCloseTo(g2.heights[s], 6);
        }
        n++;
      }),
    );
    expect(n).toBe(6);
  });

  it('an empty compartment as the target grows from its narrow row to the gap; one with a floor only beyond the floor', () => {
    const g = geomOf(COLS);
    // section 2 (b/di) is empty: the gap of 44 replaces its 12-px list
    const into = makeReflowSpec(g.cardHs, g.cardCounts, g.count, 0, 0, 2, 0, 44, M.cardGap, M.emptyListH, g.emptyHs, g.floors);
    expect(reflowSectionGrowth(2, into)).toBe(44 - SLOT_EMPTY_LIST_H);
    // section 3 (b/no) holds a 60-px card under a 70-px floor: a 44-px gap adds 60 + 8 + 44 − 70
    const notes = makeReflowSpec(g.cardHs, g.cardCounts, g.count, 0, 0, 3, 1, 44, M.cardGap, M.emptyListH, g.emptyHs, g.floors);
    expect(reflowSectionGrowth(3, notes)).toBe(60 + M.cardGap + 44 - 70);
    // without per-section values everything is as before
    const old = makeReflowSpec(g.cardHs, g.cardCounts, g.count, 0, 0, 2, 0, 44, M.cardGap, M.emptyListH);
    expect(reflowSectionGrowth(2, old)).toBe(44 - M.emptyListH);
  });
});

describe('r13-u8 (R13-U8-B5): a project on the phone – the line „holen“ above its stages, its folded „Done“', () => {
  const PLAN = makeSlot('pl', 'Plan');
  const DO = makeSlot('do', 'Do');
  const DONE = makeSlot('dn', 'Done');
  const project = { id: 'p', slots: [PLAN, DO, DONE], slotMode: 'stages' as const };
  // the folded „Done“'s done tasks are not in the lists (MobileBoard foldDone): its section holds no card
  const lists = new Map([['p', [{ id: 'p0' }, { id: 'p1', slotId: DO.id }]]]);
  const EXTRAS = { leads: { p: 44 }, folds: { p: 3 }, foldListH: foldListHeight(44) };

  it('the line moves the first stage’s list down by its height; the last stage carries the folded count; without extras as before', () => {
    const secs = pageSections([project], lists, {}, M, EXTRAS);
    expect(secs.map((s) => s.slotId)).toEqual([PLAN.id, DO.id, DONE.id]);
    expect(secs.map((s) => s.items.map((i) => i.id))).toEqual([['p0'], ['p1'], []]);
    expect(secs.map((s) => s.listOffset)).toEqual([M.headerH + 44 + S.inset, S.gap + S.inset, S.gap + S.inset]);
    expect(secs.map((s) => [s.lead, s.folded])).toEqual([
      [44, undefined],
      [undefined, undefined],
      [undefined, 3],
    ]);
    const plain = pageSections([project], lists, {}, M);
    expect(plain.map((s) => s.listOffset)).toEqual([M.headerH + S.inset, S.gap + S.inset, S.gap + S.inset]);
    expect(plain.some((s) => s.lead !== undefined || s.folded !== undefined)).toBe(false);
    // a column that is no project ignores both (its compartments have no line and no fold)
    const other = pageSections([{ id: 'p', slots: [PLAN, DO, DONE] }], lists, {}, M, EXTRAS);
    expect(other[0].listOffset).toBe(M.headerH + S.inset);
    expect(other.some((s) => s.lead !== undefined || s.folded !== undefined)).toBe(false);
    // r13-g23 (G23-E2): „Heute“ on the page of today's week has the line above its compartment (never a fold); elsewhere no section
    const heute = { id: 'p', slots: [{ id: 'h', label: 'Heute' }], slotMode: 'today' as const, today: '2026-10-07' };
    const todayLists = new Map([['p', [{ id: 'p0', date: '2026-10-07', week: '2026-W41' }, { id: 'p1', week: '2026-W41' }]]]);
    const here = pageSections([heute], todayLists, {}, M, EXTRAS, '2026-W41');
    expect(here.map((s) => [s.slotId, s.lead, s.folded, s.listOffset])).toEqual([
      ['h', 44, undefined, M.headerH + 44 + S.inset],
      ['', undefined, undefined, S.freeGap],
    ]);
    expect(pageSections([heute], todayLists, {}, M, EXTRAS, '2026-W42').some((s) => s.lead !== undefined)).toBe(false);
  });

  it('the folded row is a target like an empty compartment: its empty list is the row less the frame’s inner room; a gap replaces it', () => {
    expect(foldListHeight(44)).toBe(44 - 2 * S.inset);
    expect(foldListHeight(S.emptyH)).toBe(SLOT_EMPTY_LIST_H);
    const sectionH = new Map([
      [sectionKey('p', PLAN.id), M.headerH + 44 + S.inset + 40 + S.inset],
      [sectionKey('p', DO.id), S.gap + S.inset + 40 + S.inset],
      [sectionKey('p', DONE.id), S.gap + 44 + PAD_BOTTOM],
    ]);
    const cardH = new Map([
      ['p0', 40],
      ['p1', 40],
    ]);
    const g = buildPageGeom(WEEK, [project], lists, {}, sectionH, cardH, M, undefined, EXTRAS);
    expect(g.listOffsets).toEqual([M.headerH + 44 + S.inset, S.gap + S.inset, S.gap + S.inset]);
    expect(g.emptyHs).toEqual([SLOT_EMPTY_LIST_H, SLOT_EMPTY_LIST_H, foldListHeight(44)]);
    expect(g.heights[2], 'the folded row is a target').toBeGreaterThan(0);
    expect(g.stageAt).toEqual([0, 1, 2]);
    // the finger over the folded row hits it (the last stage), at index 0
    const rest = makeReflowSpec(g.cardHs, g.cardCounts, g.count, 0, 0, -1, -1, 0, M.cardGap, M.emptyListH, g.emptyHs, g.floors);
    const hit = listHitTest(g.tops[2] + S.gap + 22, g, rest, -1, -1, HYSTERESIS_PX, INSERT_DEADZONE_PX, true);
    expect(hit).toEqual({ section: 2, index: 0 });
    // the gap of a 40-px card replaces the folded row's list
    const into = makeReflowSpec(g.cardHs, g.cardCounts, g.count, 0, 0, 2, 0, 40, M.cardGap, M.emptyListH, g.emptyHs, g.floors);
    expect(reflowSectionGrowth(2, into)).toBe(40 - foldListHeight(44));
  });
});
