// r13-w5 (W5 requirements 3 and 4 in the store; Abnahme in Zahlen „1 Rückgängig-Eintrag je Aktion“) against an injected Dexie
// repository (fake-indexeddb), like recurrenceDeleteStore.test.ts: a routine day moved to another time offers „Ab hier
// übernehmen“ in its toast (a move to another day only does not), taking it over changes the rule from the day's original date;
// deleting one routine day of the calendar – „Nur <Tag>“ (the day skipped, where it lies now), „Ab hier beenden“ (from the day
// clicked), „Ganze Routine“ – each ONE entry, nothing comes back after ensureRecurringWeeks and a reload.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isoWeekOf } from '../../src/core/domain/isoWeek';
import type { Recurrence } from '../../src/core/domain/types';
import { calendarDaysOfWeek } from '../../src/core/recurrence/calendarDays';
import { dayEntryId } from '../../src/core/recurrence/ids';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { getRepository, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import { useRecurrenceAsk } from '../../src/ui/state/recurrenceAsk';
import { ADOPT_FROM_HERE } from '../../src/ui/state/recurrenceSlice';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

let n = 0;
// Friday 2026-10-09 (2026-W41), like the web specs
const TODAY = '2026-10-09';
const WEEK = isoWeekOf(TODAY);
const T0 = new Date(2026, 9, 9, 12, 0, 0).getTime();

beforeEach(() => {
  vi.setSystemTime(new Date(T0));
  useRecurrenceAsk.setState({ request: undefined, seq: 0 });
});
afterEach(() => {
  vi.useRealTimers();
});

const state = () => useAppStore.getState();
const entries = async () => (await getRepository().undo.all()).length;
const EMPTY = { ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined, recurrences: new Map(), recurrenceDays: new Map(), seriesSections: new Map(), seriesDays: new Map() };

let dbName = '';
async function freshStore(rules: Recurrence[]) {
  await new Promise((resolve) => setTimeout(resolve, 5));
  dbName = `recur-w5-${n++}`;
  const repo = createRepository(createDb(dbName));
  useAppStore.setState(EMPTY);
  setRepositoryForTests(repo);
  await state().init();
  const columnId = state().columns[0].id;
  await repo.applyChangeSet({ recurrences: rules.map((r) => ({ ...r, columnId })) });
  await reload();
}

async function reload() {
  useAppStore.setState(EMPTY);
  setRepositoryForTests(createRepository(createDb(dbName)));
  await state().init();
  await state().ensureRecurringWeeks();
}

const daily = (over: Partial<Recurrence> = {}): Recurrence => ({ id: 'r1', seriesId: 'r1', title: 'Morgenlauf', columnId: 'c', counts: true, unit: 'day', every: 1, from: '2026-09-28', start: '07:00', end: '07:30', createdAt: T0, updatedAt: T0, ...over });
/** The routine days of r1 in the week of `date` as the calendar shows them. */
const daysOf = (date: string) => calendarDaysOfWeek({ seriesId: 'r1', sections: state().seriesSections.get('r1')!, days: state().seriesDays.get('r1') ?? [] }, Object.values(state().items), isoWeekOf(date), TODAY);
const entryOf = (key: string) => state().seriesDays.get('r1')?.find((d) => d.id === dayEntryId('r1', key));

describe('moving a routine day (requirement 4, W-E6 „Ab hier übernehmen“)', () => {
  it('to another time: ONE entry, the toast „Nur Mi 7.10. geändert“ with „Ab hier übernehmen“; taking it over sets the rule from that day', async () => {
    await freshStore([daily()]);
    const before = await entries();
    expect(await state().moveRecurringDay('r1', '2026-10-07', { date: '2026-10-08', time: { kind: 'time', start: '09:00', end: '09:30' } })).toBe(true);
    expect((await entries()) - before).toBe(1);
    expect(entryOf('2026-10-07')).toMatchObject({ movedDate: '2026-10-08', movedStart: '09:00', movedEnd: '09:30' });
    const toast = state().toast;
    expect(toast?.text).toBe('Nur Mi 7.10. geändert');
    expect(toast?.action?.label).toBe(ADOPT_FROM_HERE);
    toast?.action?.run();
    await vi.waitFor(() => expect(state().toast?.text).toBe('Ab hier übernommen'));
    // from Wednesday on 09:00–09:30 (the days before keep 07:00), one more entry
    expect((await entries()) - before).toBe(2);
    expect(daysOf('2026-10-06').find((d) => d.key === '2026-10-06')?.time).toEqual({ kind: 'time', start: '07:00', end: '07:30' });
    expect(daysOf('2026-10-09').find((d) => d.key === '2026-10-09')?.time).toEqual({ kind: 'time', start: '09:00', end: '09:30' });
    await reload();
    expect(daysOf('2026-10-10').find((d) => d.key === '2026-10-10')?.time).toEqual({ kind: 'time', start: '09:00', end: '09:30' });
  });

  it('to another day at the same time: the toast without „Ab hier übernehmen“; undo takes the move back', async () => {
    await freshStore([daily()]);
    expect(await state().moveRecurringDay('r1', '2026-10-06', { date: '2026-10-08', time: { kind: 'time', start: '07:00', end: '07:30' } })).toBe(true);
    expect(state().toast?.text).toBe('Nur Di 6.10. geändert');
    expect(state().toast?.action).toBeUndefined();
    expect(entryOf('2026-10-06')).toMatchObject({ movedDate: '2026-10-08' });
    expect(entryOf('2026-10-06')?.movedStart).toBeUndefined();
    await state().undo();
    expect(entryOf('2026-10-06')).toBeUndefined();
    // another week is refused (W-E10), nothing written
    const before = await entries();
    expect(await state().moveRecurringDay('r1', '2026-10-06', { date: '2026-10-13', time: { kind: 'time', start: '07:00', end: '07:30' } })).toBe(false);
    expect(await entries()).toBe(before);
  });
});

describe('deleting a routine day of the calendar (requirement 3, W-E6 three ways)', () => {
  it('„Nur <Tag>“: the day skipped where it lies now (a moved one by its key), ONE entry, it does not come back', async () => {
    await freshStore([daily({ start: undefined, end: undefined })]);
    await state().moveRecurringDay('r1', '2026-10-06', { date: '2026-10-08', time: { kind: 'allDay' } });
    const before = await entries();
    expect(await state().deleteRoutineDay('r1', '2026-10-06', 'only')).toBe(true);
    expect((await entries()) - before).toBe(1);
    expect(entryOf('2026-10-06')).toMatchObject({ skipped: true, movedDate: '2026-10-08' });
    // Thursday's own day stays
    expect(daysOf('2026-10-08').map((d) => d.key)).toEqual(['2026-10-05', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10', '2026-10-11']);
    await reload();
    expect(daysOf('2026-10-08').some((d) => d.key === '2026-10-06')).toBe(false);
  });

  it('„Ab hier beenden“ from the day clicked: the series ends the day before, the history stays – ONE entry', async () => {
    await freshStore([daily({ start: undefined, end: undefined })]);
    await state().toggleRecurringDay('r1', '2026-10-05');
    const before = await entries();
    expect(await state().deleteRoutineDay('r1', '2026-10-08', 'endFrom')).toBe(true);
    expect((await entries()) - before).toBe(1);
    expect(state().toast?.text).toBe('Routine beendet ab Do 8. Okt');
    expect(daysOf(TODAY).map((d) => d.key)).toEqual(['2026-10-05', '2026-10-06', '2026-10-07']);
    expect(entryOf('2026-10-05')?.doneAt).toBeDefined();
    await reload();
    expect(daysOf('2026-10-12')).toEqual([]);
  });

  it('„Ganze Routine“: rule, day entries and week items in ONE entry; undo brings them back', async () => {
    await freshStore([daily()]);
    await state().toggleRecurringDay('r1', '2026-10-05');
    const own = () => Object.values(state().items).filter((i) => i.recurrenceId === 'r1').length;
    expect(own()).toBeGreaterThan(0);
    const before = await entries();
    expect(await state().deleteRoutineDay('r1', '2026-10-07', 'whole')).toBe(true);
    expect((await entries()) - before).toBe(1);
    expect(state().seriesSections.has('r1')).toBe(false);
    expect(own()).toBe(0);
    await state().undo();
    expect(state().seriesSections.has('r1')).toBe(true);
    expect(entryOf('2026-10-05')?.doneAt).toBeDefined();
    expect(state().items[`r1~${WEEK}`]).toBeDefined();
  });
});
