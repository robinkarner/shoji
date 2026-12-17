// r13-g21 (Auftrag runde13-los-m, Paket G21; G21-E1 to E3, Ableitung G18-E1/E2): the compartment „Heute“ on the week board.
// - Layout per week: a „Heute“ column lays out its cell of today's week with the frame „Heute“ and „Allgemein“, every other cell as a
//   cell without compartments (BoardLayoutInput.weeks[].plain) – no frame, no band, no section in the model and the geometry.
// - Hit test and drag (the board controller's loop, as tests/unit/boardHolds.test.ts): over the cells of other weeks the drop spot
//   never hits a frame (0 hits of „Heute“ outside today's week), into „Heute“ from „Allgemein“, from the next week and over several
//   weeks the target cell has its own sections; holds and openings only where a cell has compartments.
// - Store: the source with `today` (one object per column and day), the cell's sections per week, the drop's rules (into „Heute“:
//   today's date; out into „Allgemein“: the date goes with its toast; from the next week: today; sorting in „Heute“ keeps „seit Mo“),
//   „N“ beside a card in „Heute“, the keyboard drag through weeks with other sections, the landing height and „seit Mo“.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { metaLabel, sinceLabel } from '../../src/core/domain/placement';
import { cellSlotSource, effectiveSlotId, slotListOf, todaySince, todaySlot } from '../../src/core/domain/slots';
import type { Column, Item } from '../../src/core/domain/types';
import { computeBoardLayout, toRowModels, type BoardLayout, type BoardLayoutInput, type CardMeasure } from '../../src/core/layout/boardLayout';
import { CELL_FOOTER_ADD, freeBandReserve, SLOT_MIN_H, slotOpenHeight } from '../../src/core/layout/cellColumns';
import { DENSITY, cardHeight } from '../../src/core/layout/density';
import { applyRelayoutDelta, boardGeometry, type DragView, type RowFrame, type SlotTarget } from '../../src/core/layout/geometry';
import { compartmentDays, landHeight, landsWithMeta, type LandMeta } from '../../src/core/layout/landHeight';
import { holdFramesAboveTarget, type LayoutParams, type MoveSpec, relayoutAffected, slotOpenFrom } from '../../src/core/layout/relayoutWorklet';
import { boardDropSpot, type DropSpot, HYSTERESIS_PX, INSERT_DEADZONE_PX, slotHit, ZONE_HERE } from '../../src/core/physics/hitTest';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import {
  boardCellSections,
  boardPlacement,
  boardSpotOf,
  cellSourceOf,
  columnSlotSource,
  keyboardLiftStep,
  setRepositoryForTests,
  todaySinceOf,
  useAppStore,
} from '../../src/ui/state/appStore';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));

// Wednesday 4 Nov 2026 (KW 45: Mo 2 … So 8)
const TODAY = '2026-11-04';
const W44 = '2026-W44';
const W45 = '2026-W45';
const W46 = '2026-W46';
const MO = '2026-11-02';
const DO = '2026-11-05';

// ------------------------------------------------------------------------------------------------------------------------------
// Layout, hit test and drag (pure core)
// ------------------------------------------------------------------------------------------------------------------------------

const m = (id: string): CardMeasure => ({ id, titleLines: 1, hasMeta: true });

/** c1 without compartments, c2 „Heute“ (one frame); KW 45 is today's week: „Heute“ holds h1, „Allgemein“ a1 and x. */
function input(): BoardLayoutInput {
  return {
    viewportWidth: 1440,
    viewportHeight: 900,
    inspectorWidth: 0,
    density: 'compact',
    // G-E4: the fixture's columns at the standard width (columnFill 1; they fill the board since 1.1-WN)
    settings: { stdColumnWidth: 300, maxSubColumns: 2, columnFill: 1 },
    columns: [{ id: 'c1' }, { id: 'c2', slotMode: 'today' }],
    cellFooter: CELL_FOOTER_ADD,
    slotMinHeights: { c2: [SLOT_MIN_H] },
    weeks: [
      { week: W44, cells: { c1: [m('p1')], c2: [m('o1'), m('o2')] }, plain: { c2: true } },
      { week: W45, cells: { c1: [m('p2')], c2: [m('h1'), m('a1'), m('x')] }, sections: { c2: [1, 2] } },
      { week: W46, cells: { c1: [], c2: [m('n1'), m('y')] }, plain: { c2: true } },
    ],
  };
}

function fullView(layout: BoardLayout): DragView {
  const geometry = boardGeometry(layout);
  const targets: Record<string, SlotTarget> = {};
  const rows: Record<string, RowFrame> = {};
  layout.rows.forEach((row) => {
    rows[row.week] = { top: row.top, height: row.height };
    row.cells.forEach((cell, ci) => {
      for (const s of cell.slots) targets[s.itemId] = { x: layout.cellX[ci] + s.x, y: s.y, w: s.width, h: s.height, week: row.week };
    });
  });
  return { geometry, targets, rows };
}

const cellOf = (v: DragView, week: string, col: string) => v.geometry.cells.findIndex((c) => c.week === week && c.columnId === col);

interface Sim {
  move: MoveSpec | null;
  view: DragView;
  spot: DropSpot;
}

/** The board controller's loop (useBoardDrag.relayout): drop spot, opening only in a cell with sections, holds within a cell. */
function drag(base: BoardLayout, itemId: string, fromWeek: string, path: { x: number; y: number }[]): { sim: Sim; spots: DropSpot[] } {
  const params: LayoutParams = { columnWidth: base.columnWidth, maxSubColumns: 2, rowMinHeight: DENSITY.compact.rowMinHeight, cardGap: DENSITY.compact.cardGap, cellFooter: CELL_FOOTER_ADD };
  const heights = base.rows.map((r) => r.height);
  let sim: Sim = { move: null, view: fullView(base), spot: { zone: -1, anchor: ZONE_HERE, cell: cellOf(fullView(base), fromWeek, 'c2'), section: -1, index: -1 } };
  const spots: DropSpot[] = [];
  for (const p of path) {
    const g = sim.view.geometry;
    const t = boardDropSpot(p.x, p.y, p.x, p.y, g.cells, null, -1, sim.spot, HYSTERESIS_PX, 26, sim.view.targets, itemId, INSERT_DEADZONE_PX, false);
    spots.push(t);
    if (t.cell < 0 || (t.cell === sim.spot.cell && t.section === sim.spot.section && t.index === sim.spot.index)) continue;
    const c = g.cells[t.cell];
    const sectioned = c.sections !== undefined;
    const bare: MoveSpec = {
      itemId,
      height: cardHeight(1, true, 'compact'),
      fromWeek,
      fromColumnId: 'c2',
      toWeek: c.week,
      toColumnId: c.columnId,
      toSection: t.section,
      toIndex: t.index,
      holdHeights: heights,
      freeReserve: freeBandReserve(false),
      openFrom: sectioned ? slotOpenFrom(sim.move, c.week, c.columnId, t.section) : -1,
      openH: slotOpenHeight(false),
    };
    const next = sectioned ? holdFramesAboveTarget(base.models, sim.move, bare, params) : bare;
    const delta = relayoutAffected(base.models, heights, sim.move, next, params, base.cellX);
    sim = { move: next, view: applyRelayoutDelta(sim.view, delta, base.models, itemId), spot: t };
  }
  return { sim, spots };
}

describe('r13-g21: the cells of a „Heute“ column per week (layout)', () => {
  it('toRowModels: only the cell of today’s week has sections and least heights; the others are plain cells', () => {
    const models = toRowModels(input());
    const c2 = (w: number) => models[w].cells[1];
    expect(c2(1).sections).toEqual([1, 2]);
    expect(c2(1).slotMinHeights).toEqual([SLOT_MIN_H]);
    for (const w of [0, 2]) {
      expect(c2(w).sections, `row ${w}`).toBeUndefined();
      expect(c2(w).slotMinHeights, `row ${w}`).toBeUndefined();
      expect(c2(w).itemIds.length).toBeGreaterThan(0);
    }
    // counter case: without `plain` every week of the column has the frame (the rule before G21)
    const before = toRowModels({ ...input(), weeks: input().weeks.map(({ plain: _p, ...w }) => w) });
    expect(before.map((r) => r.cells[1].sections !== undefined)).toEqual([true, true, true]);
  });

  it('computeBoardLayout: one frame „Heute“ in today’s week, 0 in the others – no band, laid out like a column without compartments', () => {
    const layout = computeBoardLayout(input());
    const frames = layout.rows.map((r) => r.cells[1].frameYs.length);
    expect(frames).toEqual([0, 1, 0]);
    expect(layout.rows.map((r) => r.cells[1].freeH)).toEqual([0, layout.rows[1].cells[1].freeH, 0]);
    // a plain cell of the „Heute“ column lays out exactly as the same cards in a column without compartments
    const plain = computeBoardLayout({ ...input(), columns: [{ id: 'c1' }, { id: 'c2' }], slotMinHeights: {} });
    expect(layout.rows[0].cells[1].slots).toEqual(plain.rows[0].cells[1].slots);
    expect(layout.rows[2].cells[1].height).toBe(plain.rows[2].cells[1].height);
  });
});

describe('r13-g21: hit test and drag over the cells of a „Heute“ column', () => {
  it('a sweep over every point of the other weeks’ cells hits a „Heute“ frame 0 times; in today’s week it does', () => {
    const base = computeBoardLayout(input());
    const g = boardGeometry(base);
    let hits = 0;
    let points = 0;
    for (const week of [W44, W46]) {
      const c = g.cells[g.cells.findIndex((k) => k.week === week && k.columnId === 'c2')];
      for (let y = c.y; y < c.y + c.h; y += 2) {
        for (let x = c.x; x <= c.x + c.w; x += 10) {
          points++;
          const h = slotHit(x, y, g.cells, -1, -1, HYSTERESIS_PX);
          if (h.cell >= 0) hits++;
        }
      }
    }
    expect(points).toBeGreaterThan(500);
    expect(hits).toBe(0);
    const today = g.cells[g.cells.findIndex((k) => k.week === W45 && k.columnId === 'c2')];
    const hit = slotHit(today.x + today.w / 2, today.y + today.frameYs![0] + today.frameHs![0] / 2, g.cells, -1, -1, HYSTERESIS_PX);
    expect(hit).toEqual({ cell: g.cells.indexOf(today), section: 0 });
  });

  it('from „Allgemein“ up into „Heute“ – the target is „Heute“, the gap opens there; back down – „Allgemein“', () => {
    const base = computeBoardLayout(input());
    const v = fullView(base);
    const c = v.geometry.cells[cellOf(v, W45, 'c2')];
    const x = c.x + c.w / 2;
    const from = v.rows[W45].top + v.targets.x.y + v.targets.x.h / 2;
    const heute = c.y + c.frameYs![0] + c.frameHs![0] / 2;
    const up = Array.from({ length: 20 }, (_, i) => ({ x, y: from + ((heute - from) * (i + 1)) / 20 }));
    const { sim } = drag(base, 'x', W45, up);
    expect(sim.spot.cell).toBe(cellOf(v, W45, 'c2'));
    expect(sim.spot.section).toBe(0);
    expect(sim.move?.toSection).toBe(0);
    // the gap is in „Heute“: its frame grew by the card
    const shown = sim.view.geometry.cells[cellOf(v, W45, 'c2')];
    expect(shown.frameHs![0]).toBeGreaterThan(c.frameHs![0]);
    const down = Array.from({ length: 20 }, (_, i) => ({ x, y: heute + ((from + 30 - heute) * (i + 1)) / 20 }));
    const back = drag(base, 'x', W45, [...up, ...down]);
    expect(back.sim.spot.section).toBe(1);
  });

  it('from the next week (a plain cell) into „Heute“, and over several weeks: each target cell has its own sections', () => {
    const base = computeBoardLayout(input());
    const v = fullView(base);
    const src = v.geometry.cells[cellOf(v, W46, 'c2')];
    const today = v.geometry.cells[cellOf(v, W45, 'c2')];
    const x = src.x + src.w / 2;
    const from = v.rows[W46].top + v.targets.y.y + v.targets.y.h / 2;
    const top = v.rows[W44].top + 4;
    // up through „Allgemein“ and „Heute“ of KW 45 into KW 44, then back down into „Heute“ where it stands then (KW 44 holds the gap)
    const up = Array.from({ length: 40 }, (_, i) => ({ x, y: from + ((top - from) * (i + 1)) / 40 }));
    const seen = drag(base, 'y', W46, up).sim.view.geometry.cells[cellOf(v, W45, 'c2')];
    expect(today.frameYs!.length).toBe(1);
    const heute = seen.y + seen.frameYs![0] + seen.frameHs![0] / 2;
    const way = [...up, ...Array.from({ length: 20 }, (_, i) => ({ x, y: top + ((heute - top) * (i + 1)) / 20 }))];
    const { sim, spots } = drag(base, 'y', W46, way);
    for (const s of spots) {
      if (s.cell < 0) continue;
      const cell = v.geometry.cells[s.cell];
      // a cell of another week of the column: never a section of a frame (it has none), only its one plain section 0
      if (cell.columnId === 'c2' && cell.week !== W45) expect(s.section, `${cell.week}`).toBe(0);
    }
    expect(spots.some((s) => s.cell === cellOf(v, W44, 'c2'))).toBe(true);
    expect(sim.spot.cell).toBe(cellOf(v, W45, 'c2'));
    expect(sim.spot.section).toBe(0);
    // in a plain cell the move carries no opening and no holds
    const plainMoves = drag(base, 'y', W46, way.slice(0, 41)).sim.move;
    expect(plainMoves?.toWeek).toBe(W44);
    expect(plainMoves?.openFrom).toBe(-1);
    expect(plainMoves?.frameHolds).toBeUndefined();
  });
});

describe('r13-g21: the landing height with „Heute“ (landHeight)', () => {
  const columns: Pick<Column, 'id' | 'slots' | 'slotMode'>[] = [
    { id: 'h', slots: [todaySlot('t')], slotMode: 'today' },
    { id: 'w', slots: [{ id: 'mo', label: 'Mo', weekday: 1 }], slotMode: 'weekdays' },
  ];
  const undated: LandMeta = { fixed: false, day: 0, labelColumn: '', open: true };

  it('compartmentDays: „Heute“ is the negative weekday of today; without today it has none', () => {
    expect(compartmentDays(columns, TODAY)).toEqual({ h: [-3], w: [1] });
    expect(compartmentDays(columns)).toEqual({ w: [1] });
  });

  it('into „Heute“ an undated card gets its line (today’s date); „Allgemein“ takes the date of a card that stood in „Heute“', () => {
    const days = compartmentDays(columns, TODAY);
    expect(landsWithMeta(undated, 'h', days.h, 0)).toBe(true);
    expect(landHeight(32, 48, false, undated, 'h', days.h, 0)).toBe(48);
    // „Allgemein“: today's own (Wed) and an open task of Mon lose the date; a done Mon task, a Thu task keep it
    expect(landsWithMeta({ ...undated, day: 3 }, 'h', days.h, 1)).toBe(false);
    expect(landsWithMeta({ ...undated, day: 1 }, 'h', days.h, 1)).toBe(false);
    expect(landsWithMeta({ ...undated, day: 1, open: false }, 'h', days.h, 1)).toBe(true);
    expect(landsWithMeta({ ...undated, day: 4 }, 'h', days.h, 1)).toBe(true);
    // a plain cell of the column (another week) reads no entry: the date stays
    expect(landsWithMeta({ ...undated, day: 3 }, 'h', undefined, 0)).toBe(true);
    expect(landsWithMeta(undated, 'h', undefined, 0)).toBe(false);
    // „Wochentage“ unchanged
    expect(landsWithMeta({ ...undated, day: 1 }, 'w', days.w, 1)).toBe(false);
    expect(landsWithMeta(undated, 'w', days.w, 0)).toBe(true);
  });
});

describe('r13-g21: „seit Mo“ (metaLabel, todaySince)', () => {
  it('reads „seit Mo“ with the time range and the start of a clock time (never longer than the plain line); spoken „seit Montag“', () => {
    const tr = [{ id: 'vm', name: 'Vormittag', start: '08:00', end: '12:00', order: 0, createdAt: 0, updatedAt: 0 }];
    expect(metaLabel({ date: MO }, [], false, 1)).toBe('seit Mo');
    expect(metaLabel({ date: MO, timeRangeId: 'vm' }, tr as never, false, 1)).toBe('seit Mo · Vormittag');
    const timed = { date: MO, start: '09:00', end: '10:00' };
    expect(metaLabel(timed, [], false, 1)).toBe('seit Mo 09:00');
    expect(metaLabel(timed, [], false, 1).length).toBeLessThanOrEqual(metaLabel(timed, []).length);
    expect(metaLabel(timed, [], false, 1, true)).toBe('seit Montag 09:00–10:00');
    expect(metaLabel({ date: MO }, [], false, 1, true)).toBe('seit Montag');
    expect(metaLabel({ date: MO }, [])).toBe('Mo');
    expect(sinceLabel(5)).toBe('seit Fr');
    // todaySince: only an open task of an earlier day of today's week (G18-E1)
    expect(todaySince({ date: MO, week: W45 }, TODAY)).toBe(1);
    expect(todaySince({ date: TODAY, week: W45 }, TODAY)).toBeUndefined();
    expect(todaySince({ date: MO, week: W45, doneAt: 1 }, TODAY)).toBeUndefined();
    expect(todaySince({ date: MO, week: W45, kind: 'event' }, TODAY)).toBeUndefined();
    expect(todaySince({ date: DO, week: W45 }, TODAY)).toBeUndefined();
  });
});

// ------------------------------------------------------------------------------------------------------------------------------
// Store: the source with today and every way of the board
// ------------------------------------------------------------------------------------------------------------------------------

let n = 0;
const state = () => useAppStore.getState();

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 10, 4, 12, 0, 0));
});
afterEach(() => {
  vi.useRealTimers();
});

/** A store whose second column is „Heute“ (setColumnSlots with the kind 'today', as specs do it) and cards of KW 45 and 46. */
async function heuteBoard() {
  const repo = createRepository(createDb(`fach-heute-${n++}`));
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined, keyboardLift: undefined });
  await state().init();
  const [c1, c2] = state().columns;
  await state().setColumnSlots(c2.id, [todaySlot('heute')], 'Fächer: Heute', 'today');
  const mi = await state().createItem({ title: 'Mi', columnId: c2.id, week: W45, date: TODAY });
  const mo = await state().createItem({ title: 'Mo offen', columnId: c2.id, week: W45, date: MO, start: '09:00', end: '10:00' });
  const moDone = await state().createItem({ title: 'Mo erledigt', columnId: c2.id, week: W45, date: MO });
  await state().setItemsDone([moDone.id]);
  const moEvent = await state().createItem({ title: 'Mo Termin', columnId: c2.id, week: W45, date: MO, kind: 'event' });
  const doo = await state().createItem({ title: 'Do', columnId: c2.id, week: W45, date: DO });
  const free = await state().createItem({ title: 'Allgemein', columnId: c2.id, week: W45 });
  const next = await state().createItem({ title: 'Nächste Woche', columnId: c2.id, week: W46 });
  const other = await state().createItem({ title: 'Andere Spalte', columnId: c1.id, week: W45 });
  return { c1: c1.id, c2: c2.id, mi: mi!.id, mo: mo!.id, moDone: moDone!.id, moEvent: moEvent!.id, doo: doo!.id, free: free!.id, next: next!.id, other: other!.id };
}

const cur = (id: string): Item => state().items[id];
const titles = (list: Item[]) => list.map((i) => i.title).sort();

describe('r13-g21: the store’s source with today', () => {
  it('columnSlotSource: one object per column and day, never one per call; another column is itself; a new day a new one', async () => {
    const b = await heuteBoard();
    const s = state();
    expect(s.today).toBe(TODAY);
    const a = columnSlotSource(s.columns, b.c2, s.today);
    expect(columnSlotSource(s.columns, b.c2, s.today)).toBe(a);
    expect((a as { today?: string }).today).toBe(TODAY);
    expect(columnSlotSource(s.columns, b.c1, s.today)).toBe(s.columns.find((c) => c.id === b.c1));
    // cellSourceOf: the cell of another week has no compartment, today's week the same source
    expect(cellSourceOf(s.columns, b.c2, W46, s.today)).toEqual([]);
    expect(cellSourceOf(s.columns, b.c2, W45, s.today)).toBe(a);
    expect(cellSlotSource(a, W44)).toEqual([]);
    // a new day: a new source (the one kept per column is the latest day's)
    const tomorrow = columnSlotSource(s.columns, b.c2, '2026-11-05');
    expect(tomorrow).not.toBe(a);
    expect((tomorrow as { today?: string }).today).toBe('2026-11-05');
    // the view field is never stored: the column in the store has no `today`
    expect('today' in (s.columns.find((c) => c.id === b.c2) as object)).toBe(false);
  });

  it('boardCellSections: „Heute“ holds Mi and the open Mon task, „Allgemein“ the rest; other weeks one section', async () => {
    const b = await heuteBoard();
    const s = state();
    const cell = boardCellSections(s.items, s.settings, s.columns, W45, b.c2, undefined, s.today);
    expect(cell.slots.map((x) => x.label)).toEqual(['Heute']);
    expect(titles(cell.lists[0])).toEqual(['Mi', 'Mo offen']);
    expect(titles(cell.lists[1])).toEqual(['Allgemein', 'Do', 'Mo Termin', 'Mo erledigt']);
    const next = boardCellSections(s.items, s.settings, s.columns, W46, b.c2, undefined, s.today);
    expect(next.slots).toEqual([]);
    expect(next.lists.length).toBe(1);
    // counter case: without today (the store before G21) the column has no compartment anywhere
    expect(boardCellSections(s.items, s.settings, s.columns, W45, b.c2).slots).toEqual([]);
    expect(boardSpotOf(s.items, s.settings, s.columns, b.mo, s.today)).toMatchObject({ week: W45, columnId: b.c2, section: 0 });
    expect(todaySinceOf(s, cur(b.mo))).toBe(1);
    expect(todaySinceOf(s, cur(b.moDone))).toBeUndefined();
    expect(todaySinceOf(s, cur(b.mi))).toBeUndefined();
  });

  it('drop: „Allgemein“ → „Heute“ dates the card today; back → the date goes with its toast; undo is one entry each', async () => {
    const b = await heuteBoard();
    const into = boardPlacement(state().items, state().settings, state().columns, b.free, { week: W45, columnId: b.c2, section: 0, index: 0 }, state())!;
    expect(into.patches.at(-1)!.after).toMatchObject({ date: TODAY });
    expect(await state().applyAction(into.label, into.patches)).toBe(true);
    expect(cur(b.free).date).toBe(TODAY);
    expect(effectiveSlotId(cur(b.free), columnSlotSource(state().columns, b.c2, state().today))).toBe('heute');
    expect(cur(b.free).slotId).toBeUndefined();
    const out = boardPlacement(state().items, state().settings, state().columns, b.free, { week: W45, columnId: b.c2, section: 1, index: 0 }, state())!;
    expect(out.label).toBe('Aus Fach „Heute“ genommen · Datum entfernt');
    expect(out.dateTaken).toBe(true);
    await state().applyAction(out.label, out.patches);
    expect(cur(b.free).date).toBeUndefined();
    // the open Mon task out of „Heute“: date and time go
    const mo = boardPlacement(state().items, state().settings, state().columns, b.mo, { week: W45, columnId: b.c2, section: 1, index: 0 }, state())!;
    expect(mo.patches.at(-1)!.after).toMatchObject({ date: undefined, start: undefined, end: undefined });
  });

  it('drop: from the next week into „Heute“ – the week moves first, then today; into another week’s cell no date changes', async () => {
    const b = await heuteBoard();
    const into = boardPlacement(state().items, state().settings, state().columns, b.next, { week: W45, columnId: b.c2, section: 0, index: 0 }, state())!;
    expect(into.patches.at(-1)!.after).toMatchObject({ week: W45, date: TODAY });
    // the Thursday card into the next week (a plain cell, a section given anyway): its date moves with the week, no compartment rule
    const away = boardPlacement(state().items, state().settings, state().columns, b.doo, { week: W46, columnId: b.c2, section: 0, index: 0 }, state())!;
    expect(away.patches.at(-1)!.after).toMatchObject({ week: W46, date: '2026-11-12' });
    expect(away.label).toBe('In KW 46 verschoben');
  });

  it('sorting within „Heute“ keeps „seit Mo“ (no date of today); the counter case – a drop from „Allgemein“ – dates it', async () => {
    const b = await heuteBoard();
    const s = state();
    // Mo offen sits behind Mi in „Heute“ (board order); put it first
    const sorted = boardPlacement(s.items, s.settings, s.columns, b.mo, { week: W45, columnId: b.c2, section: 0, index: 0 }, s);
    if (sorted) {
      expect(sorted.patches.at(-1)!.after).not.toHaveProperty('date');
      expect(sorted.label).toBe('Umsortiert');
    }
    const order = boardCellSections(s.items, s.settings, s.columns, W45, b.c2, undefined, s.today).lists[0].map((i) => i.id);
    const at = order.indexOf(b.mo) === 0 ? 1 : 0;
    const moved = boardPlacement(s.items, s.settings, s.columns, b.mo, { week: W45, columnId: b.c2, section: 0, index: at }, s)!;
    expect(moved.patches.at(-1)!.after).not.toHaveProperty('date');
  });

  it('„N“ beside a card in „Heute“ creates in „Heute“ (today); „+ Aufgabe“ of the cell in „Allgemein“ without a date', async () => {
    const b = await heuteBoard();
    const slot = effectiveSlotId(cur(b.mo), cellSourceOf(state().columns, b.c2, W45, state().today));
    expect(slot).toBe('heute');
    const created = await state().addFreshItem(W45, b.c2, 'details', slot);
    expect(created?.date).toBe(TODAY);
    expect(created?.slotId).toBeUndefined();
    const plain = await state().addFreshItem(W45, b.c2, 'details');
    expect(plain?.date).toBeUndefined();
  });

  it('keyboard drag: down out of KW 44 into the first section of KW 45 („Heute“), up into the last („Allgemein“); KW 46 plain', async () => {
    const b = await heuteBoard();
    const s = state();
    const slotsOf = (columnId: string, week: string) => slotListOf(cellSourceOf(s.columns, columnId, week, s.today));
    const len = () => 0;
    const bounds = { from: W44, to: W46 };
    const down = keyboardLiftStep({ week: W44, columnId: b.c2, index: 0 }, 'down', [b.c1, b.c2], len, bounds, slotsOf);
    expect(down).toEqual({ week: W45, columnId: b.c2, section: 0, index: 0 });
    const up = keyboardLiftStep({ week: W46, columnId: b.c2, index: 0 }, 'up', [b.c1, b.c2], len, bounds, slotsOf);
    expect(up).toEqual({ week: W45, columnId: b.c2, section: 1, index: 0 });
    const out = keyboardLiftStep({ week: W45, columnId: b.c2, section: 1, index: 0 }, 'down', [b.c1, b.c2], len, bounds, slotsOf);
    expect(out).toEqual({ week: W46, columnId: b.c2, index: 0 });
    const week = keyboardLiftStep({ week: W46, columnId: b.c2, index: 0 }, 'weekUp', [b.c1, b.c2], len, bounds, slotsOf);
    expect(week).toEqual({ week: W45, columnId: b.c2, section: 1, index: 0 });
  });
});
