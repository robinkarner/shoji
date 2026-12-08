// Item actions of Paket 18 (core, no store): the patch of each „Verschieben nach …“ choice, the week list and the typed week of
// „Andere …“, the copy of an item (duplicateItem, duplicatePlan) and the count behind the question before a time range goes.

import { describe, expect, it } from 'vitest';

import { weekDays } from '../../src/core/domain/isoWeek';
import { allDayPlan, dayChoices, deleteItemPrompt, duplicateItem, duplicatePlan, moveItemTo, weekChoices, weekFromInput, weekOffsetHint, weekOrDayPlan } from '../../src/core/domain/itemActions';
import { applyPatch } from '../../src/core/domain/moveRules';
import { effectiveSlotId, makeSlot } from '../../src/core/domain/slots';
import { cellItems } from '../../src/core/domain/sortKeys';
import { itemsInTimeRange, rangeRemovalHint } from '../../src/core/domain/timeRangeEdit';
import type { Item } from '../../src/core/domain/types';
import { validateItem } from '../../src/core/domain/validate';

const W41 = '2026-W41'; // Mo 5 … So 11 Oct 2026
const DAYS = weekDays(W41);
const MORNING = { id: 'tr-m', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 };
const NOON = { id: 'tr-n', name: 'Nachmittag', from: '13:00', to: '17:00', order: 1 };

function item(over: Partial<Item> = {}): Item {
  return { id: 'a', title: 'Zahnarzt', columnId: 'c1', week: W41, sortKey: 'a1', createdAt: 1, updatedAt: 1, ...over };
}

const moved = (it: Item, patch: Partial<Item> | undefined) => applyPatch(it, patch ?? {});

describe('moveItemTo', () => {
  it('week: the date moves by whole weeks, so weekday, range and clock time stay (Konzept §12 Nr. 4)', () => {
    const it = item({ date: DAYS[1], start: '09:00', end: '10:00' });
    const plan = moveItemTo(it, { kind: 'week', week: '2026-W43' })!;
    expect(plan.label, 'the toast names the week (FS8-DETAILS-LEISTE-B4)').toBe('In KW 43 verschoben');
    expect(moved(it, plan.patch)).toMatchObject({ week: '2026-W43', date: '2026-10-20', start: '09:00', end: '10:00' });
    // an undated item only changes the week; the same week is nothing to do
    expect(moved(item(), moveItemTo(item(), { kind: 'week', week: '2026-W39' })!.patch).week).toBe('2026-W39');
    expect(moveItemTo(it, { kind: 'week', week: W41 })).toBeUndefined();
  });

  it('column: only the column (the store appends the card to the end of the target cell); the own column is nothing to do', () => {
    expect(moveItemTo(item(), { kind: 'column', columnId: 'c2' })).toEqual({ label: 'Umkategorisiert', patch: { columnId: 'c2' } });
    expect(moveItemTo(item(), { kind: 'column', columnId: 'c1' })).toBeUndefined();
  });

  it('day: Monday … Sunday of the item\'s week keep a range and a clock time; „Kein Tag“ clears day, range and time', () => {
    const it = item({ date: DAYS[0], start: '09:00', end: '10:00' });
    const toThu = moveItemTo(it, { kind: 'day', weekday: 4 })!;
    expect(toThu.label).toBe('Tag gesetzt');
    expect(moved(it, toThu.patch)).toMatchObject({ date: DAYS[3], week: W41, start: '09:00', end: '10:00' });
    expect(moveItemTo(it, { kind: 'day', weekday: 1 })).toBeUndefined();
    const none = moveItemTo(it, { kind: 'day', weekday: null })!;
    expect(none.label).toBe('Tag entfernt');
    expect(moved(it, none.patch)).not.toHaveProperty('date');
    expect(moved(it, none.patch)).not.toHaveProperty('start');
    expect(moveItemTo(item(), { kind: 'day', weekday: null })).toBeUndefined();
  });

  it('time range: needs a day, replaces a clock time, „Keiner“ only takes an existing range away', () => {
    expect(moveItemTo(item(), { kind: 'timeRange', timeRangeId: MORNING.id })).toBeUndefined();
    const dated = item({ date: DAYS[2], start: '09:00', end: '10:00' });
    const set = moveItemTo(dated, { kind: 'timeRange', timeRangeId: MORNING.id })!;
    expect(moved(dated, set.patch)).toMatchObject({ date: DAYS[2], timeRangeId: MORNING.id });
    expect(moved(dated, set.patch)).not.toHaveProperty('start');
    const inRange = item({ date: DAYS[2], timeRangeId: MORNING.id });
    expect(moveItemTo(inRange, { kind: 'timeRange', timeRangeId: MORNING.id })).toBeUndefined();
    expect(moved(inRange, moveItemTo(inRange, { kind: 'timeRange', timeRangeId: NOON.id })!.patch).timeRangeId).toBe(NOON.id);
    expect(moved(inRange, moveItemTo(inRange, { kind: 'timeRange', timeRangeId: null })!.patch)).not.toHaveProperty('timeRangeId');
    expect(moveItemTo(dated, { kind: 'timeRange', timeRangeId: null })).toBeUndefined();
  });

  it('time: a clock time with duration on the day, never without one', () => {
    expect(moveItemTo(item(), { kind: 'time', startMin: 540, durationMin: 60 })).toBeUndefined();
    const dated = item({ date: DAYS[2], timeRangeId: MORNING.id });
    const plan = moveItemTo(dated, { kind: 'time', startMin: 540, durationMin: 60 })!;
    expect(plan.label).toBe('Uhrzeit gesetzt');
    expect(moved(dated, plan.patch)).toMatchObject({ start: '09:00', end: '10:00' });
    expect(moved(dated, plan.patch)).not.toHaveProperty('timeRangeId');
  });

  it('every choice leaves a valid item (validateItem), also for an item with a compartment reference', () => {
    const columns = [
      { id: 'c1', name: 'Arbeit', colorKey: 'blue' as const, order: 0, createdAt: 1, updatedAt: 1 },
      { id: 'c2', name: 'Privat', colorKey: 'green' as const, order: 1, createdAt: 1, updatedAt: 1 },
    ];
    const meta = { columns, timeRanges: [MORNING, NOON] };
    const it = item({ date: DAYS[1], start: '09:00', end: '10:00' });
    for (const target of [
      { kind: 'week', week: '2026-W42' },
      { kind: 'column', columnId: 'c2' },
      { kind: 'day', weekday: 6 },
      { kind: 'day', weekday: null },
      { kind: 'timeRange', timeRangeId: NOON.id },
    ] as const) {
      const plan = moveItemTo(it, target)!;
      expect(validateItem(moved(it, plan.patch), meta)).toEqual([]);
    }
  });
});

describe('week and day choices', () => {
  it('weekChoices: four weeks either side, the item\'s own in the middle (offset 0), across the year end', () => {
    const list = weekChoices('2026-W52');
    expect(list.map((c) => c.week)).toEqual(['2026-W48', '2026-W49', '2026-W50', '2026-W51', '2026-W52', '2026-W53', '2027-W01', '2027-W02', '2027-W03']);
    expect(list[4]).toEqual({ week: '2026-W52', offset: 0 });
    expect(weekChoices('2026-W41', 1).map((c) => c.offset)).toEqual([-1, 0, 1]);
  });

  it('weekOffsetHint: −2, +1, nothing for the own week', () => {
    expect([weekOffsetHint(-2), weekOffsetHint(0), weekOffsetHint(1)]).toEqual(['−2', '', '+1']);
  });

  it('weekFromInput: a number with an optional year; a week the year does not have is named, never bent', () => {
    expect(weekFromInput('42', '', 2026)).toBe('2026-W42');
    expect(weekFromInput(' KW 7 ', '2027', 2026)).toBe('2027-W07');
    expect(weekFromInput('53', '', 2026)).toBe('2026-W53');
    expect(weekFromInput('53', '2027', 2026)).toEqual({ error: '2027 hat die Kalenderwochen 1 bis 52.' });
    expect(weekFromInput('0', '', 2026)).toMatchObject({ error: expect.stringContaining('1 bis 53') });
    expect(weekFromInput('abc', '', 2026)).toMatchObject({ error: expect.stringContaining('Zahl') });
    expect(weekFromInput('12', '26', 2026)).toMatchObject({ error: expect.stringContaining('vierstellig') });
  });

  it('dayChoices: Monday to Sunday with the weekday and the date', () => {
    const days = dayChoices(W41);
    expect(days).toHaveLength(7);
    expect(days[0]).toEqual({ weekday: 1, date: '2026-10-05', label: 'Mo' });
    expect(days[6]).toEqual({ weekday: 7, date: '2026-10-11', label: 'So' });
  });
});

describe('duplicateItem', () => {
  const original = item({ note: 'Zahnstein', date: DAYS[3], start: '14:00', end: '15:00', slotId: 's-x', doneAt: 99, sortKey: 'a1', createdAt: 5, updatedAt: 6 });

  it('same cell: a new id and key, everything else equal – open, created now; no document is part of it', () => {
    const copy = duplicateItem(original, { id: 'b', week: W41, sortKey: 'a2' }, 1000);
    expect(copy).toEqual({
      id: 'b',
      title: 'Zahnarzt',
      note: 'Zahnstein',
      columnId: 'c1',
      week: W41,
      date: DAYS[3],
      start: '14:00',
      end: '15:00',
      slotId: 's-x',
      sortKey: 'a2',
      createdAt: 1000,
      updatedAt: 1000,
    });
    expect(copy).not.toHaveProperty('doneAt');
  });

  it('next week: the date moves by 7 days (same weekday, same time), the compartment reference stays', () => {
    const copy = duplicateItem(original, { id: 'b', week: '2026-W42', sortKey: 'a0' }, 1000);
    expect(copy).toMatchObject({ week: '2026-W42', date: '2026-10-15', start: '14:00', end: '15:00', slotId: 's-x' });
    // an undated item stays undated
    expect(duplicateItem(item(), { id: 'b', week: '2026-W42', sortKey: 'a0' }, 1)).not.toHaveProperty('date');
  });

  it('duplicatePlan, same cell: the key lies directly after the original among its neighbours; the label says so', () => {
    const items = [item({ id: 'a', sortKey: 'a0' }), item({ id: 'b', sortKey: 'a1' }), item({ id: 'z', columnId: 'c2', sortKey: 'a0' })];
    const plan = duplicatePlan(items, 'a', 'cell', 'n', 10)!;
    expect(plan.label).toBe('Element dupliziert');
    expect(plan.rekey).toEqual([]);
    expect(plan.copy.sortKey > 'a0' && plan.copy.sortKey < 'a1').toBe(true);
    expect(cellItems([...items, plan.copy], W41, 'c1').map((i) => i.id)).toEqual(['a', 'n', 'b']);
  });

  it('duplicatePlan, same cell, duplicate keys in the cell: the cell is renumbered in the same plan (as a drop heals it)', () => {
    const items = [item({ id: 'a', sortKey: 'a1' }), item({ id: 'b', sortKey: 'a1' })];
    const plan = duplicatePlan(items, 'a', 'cell', 'n', 10)!;
    const keys = new Map(items.map((i) => [i.id, i.sortKey]));
    for (const p of plan.rekey) keys.set(p.itemId, p.after.sortKey as string);
    keys.set('n', plan.copy.sortKey);
    expect(new Set(keys.values()).size).toBe(3);
    const order = [...keys.entries()].sort((x, y) => (x[1] < y[1] ? -1 : 1)).map(([id]) => id);
    expect(order.indexOf('n')).toBe(order.indexOf('a') + 1);
  });

  it('duplicatePlan, next week: the end of the same column one week on, over the year end too', () => {
    const items = [item({ id: 'a', week: '2026-W53', date: '2026-12-31' }), item({ id: 'x', week: '2027-W01', sortKey: 'a5' })];
    const plan = duplicatePlan(items, 'a', 'nextWeek', 'n', 10)!;
    // r12fs/fs8 (Anf. 4): the toast names the week the copy went to
    expect(plan.label).toBe('In KW 1 dupliziert');
    expect(plan.copy).toMatchObject({ week: '2027-W01', date: '2027-01-07', columnId: 'c1' });
    expect(plan.copy.sortKey > 'a5').toBe(true);
    expect(duplicatePlan(items, 'gone', 'cell', 'n', 10)).toBeUndefined();
  });

  it('the copy stands where the original stands: same compartment by date, validateItem holds', () => {
    const slots = [makeSlot('s-mo', 'Mo'), makeSlot('s-di', 'Di')];
    const di = item({ date: DAYS[1] });
    const copy = duplicateItem(di, { id: 'b', week: '2026-W42', sortKey: 'a0' }, 1);
    expect(effectiveSlotId(copy, slots)).toBe('s-di');
    expect(effectiveSlotId(di, slots)).toBe('s-di');
    const meta = { columns: [{ id: 'c1', slots }], timeRanges: [] };
    expect(validateItem(copy, meta)).toEqual([]);
  });
});

describe('deleteItemPrompt (r12fs/fs8 Anf. 2): the second line of the bin’s question', () => {
  it('says what stays and where; without documents and cards that the step can be undone', () => {
    expect(deleteItemPrompt(0, 0)).toBe('Lässt sich danach rückgängig machen.');
    expect(deleteItemPrompt(1, 0)).toBe('1 Dokument bleibt unter „Markdown“.');
    expect(deleteItemPrompt(2, 0)).toBe('2 Dokumente bleiben unter „Markdown“.');
    expect(deleteItemPrompt(0, 1)).toBe('Die Karte auf 1 Pinnwand geht mit.');
    expect(deleteItemPrompt(0, 3)).toBe('Die Karten auf 3 Pinnwänden gehen mit.');
    expect(deleteItemPrompt(2, 1)).toBe('2 Dokumente bleiben unter „Markdown“. Die Karte auf 1 Pinnwand geht mit.');
    expect(deleteItemPrompt(1, 2)).toBe('1 Dokument bleibt unter „Markdown“. Die Karten auf 2 Pinnwänden gehen mit.');
  });

  it('never names „Bibliothek“ (G8)', () => {
    for (const [d, c] of [
      [0, 0],
      [1, 1],
      [5, 2],
    ])
      expect(deleteItemPrompt(d, c)).not.toMatch(/Bibliothek/);
  });
});

describe('time range removal', () => {
  it('itemsInTimeRange counts the items of one range', () => {
    const items = [item({ id: '1', timeRangeId: 'r1' }), item({ id: '2', timeRangeId: 'r1' }), item({ id: '3', timeRangeId: 'r2' }), item({ id: '4' })];
    expect(itemsInTimeRange(items, 'r1')).toBe(2);
    expect(itemsInTimeRange(Object.fromEntries(items.map((i) => [i.id, i])), 'r2')).toBe(1);
    expect(itemsInTimeRange(items, 'r3')).toBe(0);
  });

  it('rangeRemovalHint names the number (Robin V068) and is silent without items', () => {
    expect(rangeRemovalHint(3)).toBe('3 Elemente verlieren den Zeitbereich und bleiben am Tag');
    expect(rangeRemovalHint(1)).toBe('1 Element verliert den Zeitbereich und bleibt am Tag');
    expect(rangeRemovalHint(0)).toBeUndefined();
  });
});

describe('weekOrDayPlan and allDayPlan (r13-kd3, KD3-E1): one rule for the details and the detail card', () => {
  it('a week: weekday and clock time stay, the toast names the week, the target week is handed on', () => {
    const it = item({ date: DAYS[2], start: '09:00', end: '10:00' });
    const plan = weekOrDayPlan(it, { week: '2026-W43' })!;
    expect(plan.label).toBe('In KW 43 verschoben');
    expect(plan.toast).toBe(true);
    expect(plan.week).toBe('2026-W43');
    const after = moved(it, plan.patch);
    expect([after.week, after.start, after.end]).toEqual(['2026-W43', '09:00', '10:00']);
    expect(weekOrDayPlan(it, { week: W41 }), 'the own week changes nothing').toBeUndefined();
  });

  it('a day of the same week: quiet „Tag gesetzt“, range and clock time stay; another week names it', () => {
    const it = item({ date: DAYS[0], timeRangeId: 'tr-m' });
    const same = weekOrDayPlan(it, { date: DAYS[4] })!;
    expect([same.label, same.toast, same.week]).toEqual(['Tag gesetzt', false, undefined]);
    expect(moved(it, same.patch).timeRangeId).toBe('tr-m');
    const other = weekOrDayPlan(it, { date: '2026-10-14' })!;
    expect([other.label, other.toast, other.week]).toEqual(['In KW 42 verschoben', true, '2026-W42']);
    expect(weekOrDayPlan(it, { date: DAYS[0] }), 'the own day changes nothing').toBeUndefined();
    expect(weekOrDayPlan(it, { none: true })).toBeUndefined();
  });

  it('allDayPlan: range and clock time go, the day stays; nothing without a day or when all-day already', () => {
    const timed = item({ date: DAYS[1], start: '09:00', end: '10:00' });
    const plan = allDayPlan(timed)!;
    expect(plan.label).toBe('Zeit entfernt');
    const after = moved(timed, plan.patch);
    expect([after.date, after.start, after.end, after.timeRangeId]).toEqual([DAYS[1], undefined, undefined, undefined]);
    expect(moved(item({ date: DAYS[1], timeRangeId: 'tr-n' }), allDayPlan(item({ date: DAYS[1], timeRangeId: 'tr-n' }))!.patch).timeRangeId).toBeUndefined();
    expect(allDayPlan(item({ date: DAYS[1] }))).toBeUndefined();
    expect(allDayPlan(item())).toBeUndefined();
  });
});
