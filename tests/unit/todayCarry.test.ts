// „Heute“ im Tageslauf (r13-g23; Auftrag runde13-los-m, Paket G23 mit G23-E1 bis E3; Robin V099, V390, V414, V415):
// - the derivation over a run of 8 days (Tue 27 Oct … Tue 3 Nov 2026): per day which cards stand in „Heute“ (in their order),
//   which say „seit …“, which cell has the compartment at all, and what „holen“ would bring – a new day changes no stored field;
// - todayCarry / todayFetchPatches: only open tasks with a date of earlier weeks (0 appointments, 0 routine week items, nothing
//   undated, nothing done), with today's date, keys at the end of the cell, a stale compartment reference goes; carryOf takes a
//   project's „holen“ unchanged;
// - the store: „holen“ in a „Heute“ column is ONE undo entry with the toast, it moves, never copies, undo brings all back;
// - the day clock (G23-E1): a new day waits while a card is dragged, lifted by the keyboard or its title edited, and turns right
//   after (one wait however many ticks come); stopped, it waits no more;
// - sameRowShape: a row that only moves (its top) is the same row; a changed card is not (WeekRow renders only changed rows).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addDays, isoWeekOf, isoWeekday } from '../../src/core/domain/isoWeek';
import { applyPatch } from '../../src/core/domain/moveRules';
import { cellSections, cellSlotSource, effectiveSlotId, type SlotColumn, slotListOf, todayFrameLabel, todaySince } from '../../src/core/domain/slots';
import { compareBySortKey } from '../../src/core/domain/sortKeys';
import { stageCarry, stageCarryLabel, stageFetchPatches, stageFetchToast } from '../../src/core/domain/stages';
import { carryOf, carryPatchesOf, isTodaySource, todayCarry, todayFetchPatches } from '../../src/core/domain/todayCarry';
import type { Column, ColumnSlot, IsoDate, Item } from '../../src/core/domain/types';
import { computeBoardLayout, type BoardLayoutInput, sameRowShape } from '../../src/core/layout/boardLayout';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { setDragBusy } from '../../src/ui/drag/dragBusy';
import { DAY_DRAG_WAIT_MS, getRepository, setRepositoryForTests, startDayClock, useAppStore } from '../../src/ui/state/appStore';
import { useTitleEdit } from '../../src/ui/state/itemUi';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

const T = Date.UTC(2026, 9, 20, 10, 0, 0);
const W44 = '2026-W44';
const W45 = '2026-W45';
const FIRST = '2026-W01';
const HEUTE: ColumnSlot = { id: 'fach-heute', label: 'Heute' };
const COLUMN: Column = { id: 'h', name: 'Alltag', colorKey: 'violet', order: 0, slots: [HEUTE], slotMode: 'today', createdAt: T, updatedAt: T };
const item = (id: string, over: Partial<Item> = {}): Item => ({ id, title: id, columnId: 'h', week: W44, sortKey: 'a0', createdAt: T, updatedAt: T, ...over });

/** The scene: KW 44 (Mo 26 Oct … So 1 Nov) and KW 45 (Mo 2 Nov …) of one „Heute“ column. */
function scene(): Item[] {
  return [
    item('a', { sortKey: 'a0', date: '2026-10-27' }), // open, Tuesday
    item('b', { sortKey: 'a1', date: '2026-10-27', doneAt: T }), // done, Tuesday
    item('c', { sortKey: 'a2', date: '2026-10-28', kind: 'event', start: '18:00', end: '19:00' }), // appointment, Wednesday
    item('d', { sortKey: 'a3', date: '2026-10-29' }), // open, Thursday
    item('e', { sortKey: 'a4' }), // open, no date
    item('r', { sortKey: 'a5', date: '2026-10-28', recurrenceId: 'rec' }), // a routine's week item, Wednesday
    item('f', { sortKey: 'a0', week: W45, date: '2026-11-02' }), // open, next Monday
  ];
}

const sourceOn = (today: IsoDate): SlotColumn => ({ slots: COLUMN.slots, slotMode: 'today', today });

/** Per week cell on `today`: the cards in „Heute“ in board order with their „seit“ day, or null for a cell without it. */
function dayView(items: readonly Item[], today: IsoDate): Record<string, { heute: string[]; since: Record<string, number> } | null> {
  const out: Record<string, { heute: string[]; since: Record<string, number> } | null> = {};
  for (const week of [W44, W45]) {
    const source = cellSlotSource(sourceOn(today), week);
    if (slotListOf(source).length === 0) {
      out[week] = null;
      continue;
    }
    const cell = items.filter((i) => i.week === week).sort(compareBySortKey);
    const { ordered, counts } = cellSections(cell, source);
    const heute = ordered.slice(0, counts[0]);
    const since: Record<string, number> = {};
    for (const i of heute) {
      const s = todaySince(i, today);
      if (s !== undefined) since[i.id] = s;
    }
    out[week] = { heute: heute.map((i) => i.id), since };
  }
  return out;
}

describe('the derivation over 8 days (G23-E1, G18-E1a): the cards change places, nothing stored changes', () => {
  it('Tue 27 Oct … Tue 3 Nov: „Heute“ per day, „seit …“, the compartment only in today’s week, „holen“ from Monday on', () => {
    const items = scene();
    const stored = JSON.stringify(items);
    const days = Array.from({ length: 8 }, (_, k) => addDays('2026-10-27', k));
    const want: Record<IsoDate, { week: string; heute: string[]; since: Record<string, number>; carry?: string }> = {
      // Tuesday: today's open and done task; Wednesday's cards wait in „Allgemein“
      '2026-10-27': { week: W44, heute: ['a', 'b'], since: {} },
      // Wednesday: the open Tuesday task stays with „seit Di“, the done one goes; the appointment and the routine card of the day come
      '2026-10-28': { week: W44, heute: ['a', 'c', 'r'], since: { a: 2 } },
      // Thursday: yesterday's appointment goes, the routine card stays open („seit Mi“), Thursday's task comes
      '2026-10-29': { week: W44, heute: ['a', 'd', 'r'], since: { a: 2, r: 3 } },
      '2026-10-30': { week: W44, heute: ['a', 'd', 'r'], since: { a: 2, d: 4, r: 3 } },
      '2026-10-31': { week: W44, heute: ['a', 'd', 'r'], since: { a: 2, d: 4, r: 3 } },
      '2026-11-01': { week: W44, heute: ['a', 'd', 'r'], since: { a: 2, d: 4, r: 3 } },
      // Monday: „Heute“ moves to KW 45 and starts with Monday's card; what stayed open stays in KW 44 – „holen“ offers it
      '2026-11-02': { week: W45, heute: ['f'], since: {}, carry: '2 offen aus KW 44' },
      '2026-11-03': { week: W45, heute: ['f'], since: { f: 1 }, carry: '2 offen aus KW 44' },
    };
    for (const day of days) {
      const w = want[day];
      const view = dayView(items, day);
      const other = w.week === W44 ? W45 : W44;
      expect(view[other], `${day}: ${other} has no compartment`).toBeNull();
      expect(view[w.week], `${day}: „Heute“ in ${w.week}`).toEqual({ heute: w.heute, since: w.since });
      expect(todayFrameLabel(day)).toMatch(new RegExp(`^Heute · \\w\\w ${Number(day.slice(8))}\\.$`));
      const carry = carryOf(items, 'h', COLUMN, isoWeekOf(day), FIRST);
      expect(carry ? stageCarryLabel(carry) : undefined, `${day}: „holen“`).toBe(w.carry);
      if (carry) expect(carry.items.map((i) => i.id)).toEqual(['a', 'd']);
    }
    expect(isoWeekday('2026-11-02')).toBe(1);
    // a new day writes nothing: the same stored cards before and after the whole run
    expect(JSON.stringify(items), '0 changed records').toBe(stored);
  });
});

describe('todayCarry and todayFetchPatches (G23-E2)', () => {
  it('only open tasks with a date of earlier weeks: 0 appointments, 0 routine week items, nothing undated or done, nothing of this week', () => {
    const items = [...scene(), item('old', { sortKey: 'a0', week: '2026-W40', date: '2026-09-29' }), item('other', { columnId: 'u', date: '2026-10-27' })];
    const carry = todayCarry(items, 'h', COLUMN, W45, FIRST)!;
    expect(carry.items.map((i) => i.id), 'oldest week first, then board order').toEqual(['old', 'a', 'd']);
    expect(carry.weeks).toEqual(['2026-W40', W44]);
    expect(carry.items.filter((i) => i.kind === 'event')).toHaveLength(0);
    expect(carry.items.filter((i) => i.recurrenceId)).toHaveLength(0);
    expect(stageCarryLabel(carry)).toBe('3 offen aus früheren Wochen');
    expect(stageFetchToast(carry)).toBe('3 aus früheren Wochen geholt');
    // the board's first week bounds it
    expect(todayCarry(items, 'h', COLUMN, W45, W44)!.items.map((i) => i.id)).toEqual(['a', 'd']);
    // not a „Heute“ column, or nothing to fetch
    expect(todayCarry(items, 'h', { slots: [HEUTE] }, W45, FIRST)).toBeUndefined();
    expect(todayCarry(scene(), 'h', COLUMN, W44, FIRST)).toBeUndefined();
    expect(isTodaySource(COLUMN)).toBe(true);
    expect(isTodaySource([HEUTE])).toBe(false);
  });

  it('into „Heute“ with today’s date, keys at the end of the cell, time stays, a stale reference goes; one patch per card, exact undo', () => {
    const today = '2026-11-03';
    const items = [...scene().map((i) => (i.id === 'd' ? { ...i, slotId: 'alt', start: '09:00', end: '10:00' } : i)), item('g', { sortKey: 'a7', week: W45 })];
    const carry = todayCarry(items, 'h', COLUMN, W45, FIRST)!;
    const patches = todayFetchPatches(items, carry, today);
    expect(patches.map((p) => p.itemId)).toEqual(['a', 'd']);
    for (const p of patches) expect(p.after).toMatchObject({ week: W45, date: today });
    expect(patches[1].after).toHaveProperty('slotId', undefined);
    expect(patches[1].after).not.toHaveProperty('start');
    expect(patches[0].after).not.toHaveProperty('slotId');
    const byId = new Map(items.map((i) => [i.id, i] as const));
    const after = items.map((i) => {
      const p = patches.find((x) => x.itemId === i.id);
      return p ? applyPatch(i, p.after) : i;
    });
    // at the end of the cell (behind „g“, the cell's last key), in carry order
    const keys = after.filter((i) => i.week === W45).sort(compareBySortKey).map((i) => i.id);
    expect(keys).toEqual(['f', 'g', 'a', 'd']);
    // in „Heute“, at its end: Monday's card first, the fetched ones after it
    expect(dayView(after, today)[W45]).toEqual({ heute: ['f', 'a', 'd'], since: { f: 1 } });
    expect(after.find((i) => i.id === 'd')).toMatchObject({ start: '09:00', end: '10:00' });
    // moved, never copied; undo (the `before` of each patch) gives every card back as it was
    expect(after).toHaveLength(items.length);
    for (const p of patches) expect(applyPatch(applyPatch(byId.get(p.itemId)!, p.after), p.before)).toEqual(byId.get(p.itemId));
    expect(carryPatchesOf(items, carry, COLUMN, W45, today)).toEqual(patches);
    expect(todayFetchPatches(items, { items: [], weeks: [] }, today)).toEqual([]);
  });

  it('carryOf takes a project’s „holen“ unchanged (stageCarry, stageFetchPatches)', () => {
    const project: SlotColumn = { slots: [{ id: 'p1', label: 'Plan' }, { id: 'p2', label: 'Do' }, { id: 'p3', label: 'Done' }], slotMode: 'stages' };
    const items = [item('p', { columnId: 'p', sortKey: 'a0' }), item('q', { columnId: 'p', week: W45, sortKey: 'a0' })];
    const carry = carryOf(items, 'p', project, W45, FIRST)!;
    expect(carry).toEqual(stageCarry(items, 'p', project, W45, FIRST));
    expect(carryPatchesOf(items, carry, project, W45, '2026-11-03')).toEqual(stageFetchPatches(items, carry, W45));
  });
});

describe('store: „holen“ in a „Heute“ column (G23-E2)', () => {
  let n = 0;
  const state = () => useAppStore.getState();
  beforeEach(async () => {
    vi.setSystemTime(new Date(2026, 10, 2, 10, 0, 0)); // Monday 2 Nov 2026, local
    const repo = createRepository(createDb(`today-carry-${n++}`));
    await repo.putColumns([COLUMN]);
    // without the routine card: a week item without its series is repaired by the store (the core test above keeps it)
    await repo.putItems(scene().filter((i) => i.id !== 'r'));
    setRepositoryForTests(repo);
    useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
    await state().init();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('one undo entry with the toast; Monday’s date at the end of „Heute“; moved, never copied; undo brings them back', async () => {
    expect(state()).toMatchObject({ today: '2026-11-02', currentWeek: W45 });
    const count = Object.keys(state().items).length;
    const entries = (await getRepository().undo.all()).length;
    expect(await state().fetchStageCarry('h')).toBe(true);
    expect((await getRepository().undo.all()).length, 'one undo entry').toBe(entries + 1);
    expect(state().toast).toMatchObject({ text: '2 aus KW 44 geholt', canUndo: true });
    expect(Object.keys(state().items).length, 'moved, never copied').toBe(count);
    for (const id of ['a', 'd']) expect(state().items[id]).toMatchObject({ week: W45, date: '2026-11-02' });
    for (const id of ['b', 'c', 'e']) expect(state().items[id].week, `${id} stays`).toBe(W44);
    expect(dayView(Object.values(state().items), '2026-11-02')[W45]?.heute).toEqual(['f', 'a', 'd']);
    expect(effectiveSlotId(state().items.a, sourceOn('2026-11-02'))).toBe(HEUTE.id);
    expect(await state().fetchStageCarry('h'), 'nothing left to fetch').toBe(false);
    await state().undo();
    expect(state().items.a).toMatchObject({ week: W44, date: '2026-10-27', sortKey: 'a0' });
    expect(state().items.d).toMatchObject({ week: W44, date: '2026-10-29', sortKey: 'a3' });
  });
});

describe('the day clock waits for a drag, a keyboard lift and a title edit (G23-E1)', () => {
  let n = 0;
  const state = () => useAppStore.getState();
  beforeEach(async () => {
    const repo = createRepository(createDb(`today-clock-${n++}`));
    await repo.putColumns([COLUMN]);
    setRepositoryForTests(repo);
    await state().init();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(new Date(2026, 10, 3, 23, 59, 30)); // Tuesday 3 Nov, half a minute before midnight
    useAppStore.setState({ today: '2026-11-03', currentWeek: W45, keyboardLift: undefined });
    useTitleEdit.getState().stop();
    setDragBusy(false);
  });
  afterEach(() => {
    setDragBusy(false);
    useTitleEdit.getState().stop();
    useAppStore.setState({ keyboardLift: undefined });
    vi.useRealTimers();
  });

  it('a drag: midnight passes, the day stays until the drop, then turns at once – one wait for many ticks', () => {
    const stop = startDayClock();
    setDragBusy(true);
    vi.advanceTimersByTime(30_000); // 00:00:00
    expect(state().today).toBe('2026-11-03');
    // r14-gf2: more ticks while the card is held, within the longest wait for a drag (DAY_DRAG_WAIT_MS, before: three ticks)
    vi.advanceTimersByTime(DAY_DRAG_WAIT_MS - 1_000);
    expect(state().today).toBe('2026-11-03');
    const set = vi.spyOn(state(), 'refreshToday');
    setDragBusy(false);
    expect(state()).toMatchObject({ today: '2026-11-04', currentWeek: W45 });
    expect(set).toHaveBeenCalledTimes(1);
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a title edited in its card and a keyboard lift hold it the same way; a drag ending into a title edit still waits', () => {
    const stop = startDayClock();
    useTitleEdit.getState().start('a');
    vi.advanceTimersByTime(30_000);
    expect(state().today).toBe('2026-11-03');
    useTitleEdit.getState().stop();
    expect(state().today).toBe('2026-11-04');
    // the next night: a keyboard lift
    vi.setSystemTime(new Date(2026, 10, 4, 23, 59, 59));
    useAppStore.setState({ keyboardLift: { itemId: 'a' } as never });
    vi.advanceTimersByTime(60_000);
    expect(state().today).toBe('2026-11-04');
    useAppStore.setState({ keyboardLift: undefined });
    expect(state().today).toBe('2026-11-05');
    // a drag that ends while a title is edited: the day waits for the edit too
    vi.setSystemTime(new Date(2026, 10, 5, 23, 59, 59));
    setDragBusy(true);
    vi.advanceTimersByTime(60_000);
    useTitleEdit.getState().start('a');
    setDragBusy(false);
    expect(state().today).toBe('2026-11-05');
    useTitleEdit.getState().stop();
    expect(state().today).toBe('2026-11-06');
    stop();
  });

  it('a lift without an end (r14-gf2, Z-5): the day turns after the longest wait for a drag, the drop later turns nothing again', () => {
    const stop = startDayClock();
    setDragBusy(true);
    vi.advanceTimersByTime(30_000); // 00:00:00 – the day waits
    expect(state().today).toBe('2026-11-03');
    expect(DAY_DRAG_WAIT_MS).toBeLessThanOrEqual(150_000);
    vi.advanceTimersByTime(DAY_DRAG_WAIT_MS);
    expect(state()).toMatchObject({ today: '2026-11-04', currentWeek: W45 });
    const set = vi.spyOn(state(), 'refreshToday');
    setDragBusy(false);
    expect(state().today).toBe('2026-11-04');
    stop();
    expect(vi.getTimerCount()).toBe(0);
    set.mockRestore();
  });

  it('stopped while it waits: it waits no more (the drop after the stop turns nothing)', () => {
    const stop = startDayClock();
    setDragBusy(true);
    vi.advanceTimersByTime(30_000);
    stop();
    setDragBusy(false);
    expect(state().today).toBe('2026-11-03');
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('sameRowShape (G23-E1: a new day renders the changed rows only)', () => {
  const base = (first: number): BoardLayoutInput => ({
    viewportWidth: 1440,
    viewportHeight: 900,
    inspectorWidth: 0,
    density: 'comfortable',
    settings: { stdColumnWidth: 240, maxSubColumns: 2 },
    columns: [{ id: 'h' }, { id: 'u' }],
    weeks: [
      { week: W44, cells: { h: Array.from({ length: first }, (_, i) => ({ id: `x${i}`, titleLines: 1, hasMeta: true })), u: [] } },
      { week: W45, cells: { h: [{ id: 'y', titleLines: 1, hasMeta: false }], u: [{ id: 'z', titleLines: 2, hasMeta: false }] } },
    ],
  });
  it('a row that only moves down is the same; the row whose cards changed is not', () => {
    const a = computeBoardLayout(base(1));
    const b = computeBoardLayout(base(3));
    expect(b.rows[1].top).toBeGreaterThan(a.rows[1].top);
    expect(sameRowShape(a.rows[1], b.rows[1]), 'KW 45 only moved').toBe(true);
    expect(sameRowShape(a.rows[0], b.rows[0]), 'KW 44 has new cards').toBe(false);
    expect(sameRowShape(a.rows[0], a.rows[1]), 'another week').toBe(false);
    const moved = computeBoardLayout({ ...base(1), weeks: [base(1).weeks[0], { ...base(1).weeks[1], cells: { h: [], u: [{ id: 'z', titleLines: 2, hasMeta: false }, { id: 'y', titleLines: 1, hasMeta: false }] } }] });
    expect(sameRowShape(a.rows[1], moved.rows[1]), 'a card went to another cell').toBe(false);
  });
});
