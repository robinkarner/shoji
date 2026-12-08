// r13-w3 (W3 requirements 1 and 4 to 7; Abnahme in Zahlen „1 Rückgängig-Eintrag je Anlegen und je Änderung“, „0 Fenster bei den
// Kleinigkeiten aus W-E6, genau 1 bei Regeländerungen“) in the store, against an injected Dexie repository (fake-indexeddb) as in
// recurrenceStore.test.ts: a template makes the item a series with its week and 8 more in ONE undo entry, and one undo takes it all
// back (memory and database); „Ab hier“ splits the series (same series, the streak goes on), „Ganze Routine“ changes every
// section and the week items concerned; „Nur diese Woche“; the title over every week in one entry; the toast „Nur diese Woche
// geändert“ with „Ab hier übernehmen“ after a change at the card, no window; the kind of a week item asks (one window).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addWeeks, isoWeekOf } from '../../src/core/domain/isoWeek';
import type { Recurrence } from '../../src/core/domain/types';
import { weekItemId } from '../../src/core/recurrence/ids';
import { seriesStats } from '../../src/core/recurrence/seriesStats';
import { templatePattern } from '../../src/core/recurrence/templates';
import { PLAN_WEEKS_AFTER } from '../../src/core/recurrence/weekPlan';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { getRepository, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import { useRecurrenceAsk } from '../../src/ui/state/recurrenceAsk';
import { RECURRENCE_ASK_TEXT_EVENT } from '../../src/ui/state/recurrenceCommands';
import { ADOPT_FROM_HERE, ONLY_THIS_WEEK_TOAST } from '../../src/ui/state/recurrenceSlice';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

let n = 0;
// Friday 2026-10-09 (2026-W41), like the web specs
const TODAY = '2026-10-09';
const WEEK = isoWeekOf(TODAY);
const MONDAY = '2026-10-05';
const T0 = new Date(2026, 9, 9, 12, 0, 0).getTime();

beforeEach(() => {
  vi.setSystemTime(new Date(T0));
  useRecurrenceAsk.setState({ request: undefined, seq: 0 });
});
afterEach(() => {
  vi.useRealTimers();
});

const state = () => useAppStore.getState();
const labels = async () => (await getRepository().undo.all()).map((e) => e.label);
const weekItemsOf = (seriesId: string) => Object.values(state().items).filter((i) => i.recurrenceId === seriesId);

/** An empty store state: the rules of the test before must not plan into this one's database (a creation waits for idle). */
const EMPTY = { ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined, recurrences: new Map(), recurrenceDays: new Map(), seriesSections: new Map(), seriesDays: new Map() };

async function freshStore(rules: Recurrence[] = []) {
  // the idle creation a test's last undo scheduled runs first, on its own data
  await new Promise((resolve) => setTimeout(resolve, 5));
  const dbName = `recur-edit-${n++}`;
  const repo = createRepository(createDb(dbName));
  useAppStore.setState(EMPTY);
  setRepositoryForTests(repo);
  await state().init();
  const columnId = state().columns[0].id;
  if (rules.length) {
    await repo.applyChangeSet({ recurrences: rules.map((r) => ({ ...r, columnId })) });
    const again = createRepository(createDb(dbName));
    useAppStore.setState(EMPTY);
    setRepositoryForTests(again);
    await state().init();
    await state().ensureRecurringWeeks();
  }
  return { columnId, other: state().columns[1].id };
}

const daily = (over: Partial<Recurrence> = {}): Recurrence => ({ id: 'r1', seriesId: 'r1', title: 'Meditieren', columnId: 'c', counts: true, unit: 'day', every: 1, from: MONDAY, createdAt: T0, updatedAt: T0, ...over });

describe('a template makes a series (W3 requirement 1; grobes Kriterium (a))', () => {
  it('„Täglich“: the item is its week item, weekPlan the 8 weeks after – ONE undo entry, and one undo takes everything back', async () => {
    const { columnId } = await freshStore();
    const item = await state().createItem({ title: 'Lesen', columnId, week: WEEK, date: TODAY });
    const before = (await labels()).length;
    expect(await state().createRecurrence(item.id, templatePattern('daily', TODAY))).toBe(true);
    expect((await labels()).length - before).toBe(1);
    expect((await labels()).at(-1)).toBe('Wiederholung: Täglich');
    expect(state().toast).toMatchObject({ text: 'Wiederholung: Täglich', canUndo: true });
    const weeks = weekItemsOf(item.id).map((i) => i.week).sort();
    expect(weeks).toEqual(Array.from({ length: PLAN_WEEKS_AFTER + 1 }, (_, k) => addWeeks(WEEK, k)));
    expect(state().items[item.id]).toMatchObject({ recurrenceId: item.id, title: 'Lesen' });
    expect(state().items[item.id].date).toBeUndefined();
    expect(state().seriesSections.get(item.id)?.map((s) => [s.id, s.unit, s.from])).toEqual([[item.id, 'day', TODAY]]);
    expect((await getRepository().allItems()).filter((i) => i.recurrenceId === item.id)).toHaveLength(PLAN_WEEKS_AFTER + 1);
    // nothing left to create afterwards
    expect(await state().ensureRecurringWeeks()).toBe(0);
    await state().undo();
    expect(weekItemsOf(item.id)).toEqual([]);
    expect(state().items[item.id]).toMatchObject({ date: TODAY });
    expect(state().items[item.id].recurrenceId).toBeUndefined();
    expect(state().seriesSections.has(item.id)).toBe(false);
    expect(await getRepository().recurrences.list()).toEqual([]);
    expect((await getRepository().allItems()).map((i) => i.id)).toContain(item.id);
    expect((await getRepository().allItems()).filter((i) => i.recurrenceId)).toEqual([]);
    expect(await state().ensureRecurringWeeks()).toBe(0);
    // redo brings it all again
    await state().redo();
    expect(weekItemsOf(item.id)).toHaveLength(PLAN_WEEKS_AFTER + 1);
    expect(state().seriesSections.get(item.id)).toHaveLength(1);
  });

  it('an invalid rule writes nothing and says why', async () => {
    const { columnId } = await freshStore();
    const item = await state().createItem({ title: 'Lesen', columnId, week: WEEK });
    expect(await state().createRecurrence(item.id, { unit: 'week', every: 1, weekdays: [], from: TODAY })).toBe(false);
    expect(state().toast?.text).toMatch(/^Nicht gespeichert: Wochentage/);
    expect(state().seriesSections.size).toBe(0);
  });

  it('„Als Routine zählen“ with a goal since today (W-E5)', async () => {
    const { columnId } = await freshStore();
    const item = await state().createItem({ title: 'Lesen', columnId, week: WEEK });
    await state().createRecurrence(item.id, templatePattern('weekNoDay', TODAY), { counts: true, goal: { target: 12, atGoal: 'continue' } });
    expect(state().seriesSections.get(item.id)?.[0]).toMatchObject({ counts: true, goal: { target: 12, since: TODAY, atGoal: 'continue' } });
  });
});

describe('changing a series (W3 requirement 4, W-E6; grobes Kriterium (c))', () => {
  const days = ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08'];

  it('„Ab hier“: a new section of the same series from today, the streak unchanged, ONE undo entry', async () => {
    await freshStore([daily()]);
    for (const d of days) await state().toggleRecurringDay('r1', d, false);
    const streak = () => seriesStats(state().seriesSections.get('r1')!, state().seriesDays.get('r1') ?? [], [], TODAY).streak;
    expect(streak()).toBe(4);
    const before = (await labels()).length;
    expect(await state().editRecurrence('r1', 'fromHere', TODAY, { change: { unit: 'day', every: 2 } }, 'Wiederholung geändert')).toBe(true);
    expect((await labels()).length - before).toBe(1);
    expect(state().seriesSections.get('r1')?.map((s) => [s.id, s.seriesId, s.from, s.until, s.every])).toEqual([
      ['r1', 'r1', MONDAY, '2026-10-08', 1],
      ['r1~2026-10-09', 'r1', TODAY, undefined, 2],
    ]);
    expect(streak()).toBe(4);
    expect((await getRepository().recurrences.list()).map((s) => s.id).sort()).toEqual(['r1', 'r1~2026-10-09']);
    await state().undo();
    expect(state().seriesSections.get('r1')?.map((s) => s.id)).toEqual(['r1']);
    expect(state().seriesSections.get('r1')?.[0].until).toBeUndefined();
  });

  it('„Ganze Routine“: every section and every week item, also a moved one; note and checks stay', async () => {
    const { other } = await freshStore([daily({ unit: 'week', weekdays: [3], counts: undefined })]);
    const id = weekItemId('r1', WEEK);
    await state().applyAction('Notiz', [{ itemId: id, before: {}, after: { note: 'Halle 2' } }], false);
    expect(await state().editRecurrence('r1', 'whole', TODAY, { change: { columnId: other } }, 'Spalte geändert')).toBe(true);
    expect(state().seriesSections.get('r1')?.every((s) => s.columnId === other)).toBe(true);
    expect(weekItemsOf('r1').every((i) => i.columnId === other)).toBe(true);
    expect(state().items[id].note).toBe('Halle 2');
  });

  it('„Nur diese Woche“: the time of a week with points as moves in the day entries, one entry', async () => {
    await freshStore([daily({ start: '07:00', end: '07:30' })]);
    const before = (await labels()).length;
    expect(await state().setWeekTime(weekItemId('r1', WEEK), { start: '08:00', end: '08:30' }, 'Uhrzeit 08:00–08:30')).toBe(true);
    expect((await labels()).length - before).toBe(1);
    expect(state().seriesDays.get('r1')?.map((d) => d.movedStart)).toEqual(Array(7).fill('08:00'));
    expect(state().seriesSections.get('r1')?.[0].start).toBe('07:00');
  });

  it('a later start of the whole series past a split (R13-W3-B5): the section before falls away in the same entry, undo brings it back', async () => {
    await freshStore([daily({ from: '2026-09-14', until: '2026-10-08' }), daily({ id: 'r1~2026-10-09', from: TODAY, every: 2 })]);
    const before = (await labels()).length;
    expect(await state().editRecurrence('r1', 'whole', TODAY, { change: {}, start: '2026-10-20' }, 'Beginn geändert')).toBe(true);
    expect((await labels()).length - before).toBe(1);
    expect(state().seriesSections.get('r1')?.map((s) => [s.id, s.from, s.every])).toEqual([['r1', '2026-10-20', 2]]);
    expect((await getRepository().recurrences.list()).map((s) => s.id)).toEqual(['r1']);
    expect(state().toast?.text).toBe('Beginn geändert');
    await state().undo();
    expect(state().seriesSections.get('r1')?.map((s) => [s.id, s.from])).toEqual([
      ['r1', '2026-09-14'],
      ['r1~2026-10-09', TODAY],
    ]);
    expect((await getRepository().recurrences.list()).map((s) => s.id).sort()).toEqual(['r1', 'r1~2026-10-09']);
  });

  it('„nach n Mal“ below what the series already had (R13-W3-B4): nothing written, the reason in the toast', async () => {
    await freshStore([daily({ from: '2026-09-14', until: '2026-10-08' }), daily({ id: 'r1~2026-10-09', from: TODAY, every: 2, count: 5 })]);
    const before = (await labels()).length;
    expect(await state().editRecurrence('r1', 'whole', TODAY, { change: {}, end: { count: 20 } }, 'Ende geändert')).toBe(false);
    expect(state().toast?.text).toBe('Nicht gespeichert: Die Serie hatte schon 25 Vorkommen, „nach … Mal“ muss mehr sein');
    expect((await labels()).length).toBe(before);
    expect(state().seriesSections.get('r1')?.at(-1)?.count).toBe(5);
  });

  it('„Als Routine zählen“ and the goal without a question', async () => {
    await freshStore([daily({ counts: undefined })]);
    expect(await state().setRecurrenceFields('r1', { counts: true })).toBe(true);
    expect(state().seriesSections.get('r1')?.[0].counts).toBe(true);
    expect(await state().setRecurrenceFields('r1', { goal: { target: 30, atGoal: 'end' } })).toBe(true);
    expect(state().seriesSections.get('r1')?.[0].goal).toEqual({ target: 30, since: TODAY, atGoal: 'end' });
    expect(useRecurrenceAsk.getState().seq).toBe(0);
  });
});

describe('the title belongs to the series (W3 requirement 5)', () => {
  it('a title written on one week item: every section and every week item, ONE entry, no question; undo takes all back', async () => {
    await freshStore([daily()]);
    const id = weekItemId('r1', WEEK);
    const before = (await labels()).length;
    await state().applyAction('Titel geändert', [{ itemId: id, before: { title: 'Meditieren' }, after: { title: 'Atmen' } }], false);
    expect((await labels()).length - before).toBe(1);
    expect(weekItemsOf('r1').every((i) => i.title === 'Atmen')).toBe(true);
    expect(state().seriesSections.get('r1')?.[0].title).toBe('Atmen');
    expect((await getRepository().recurrences.list())[0].title).toBe('Atmen');
    expect(useRecurrenceAsk.getState().seq).toBe(0);
    await state().undo();
    expect(weekItemsOf('r1').every((i) => i.title === 'Meditieren')).toBe(true);
    expect(state().seriesSections.get('r1')?.[0].title).toBe('Meditieren');
  });

  it('r13-u11: the label chosen on one week item likewise – every section and every week item, ONE entry; undo takes all back', async () => {
    const { columnId } = await freshStore([daily()]);
    const label = (await state().createLabel(columnId, { name: 'Gesundheit' }))!;
    const id = weekItemId('r1', WEEK);
    const before = (await labels()).length;
    expect(await state().setItemLabel(id, label.id, false)).toBe(true);
    expect((await labels()).length - before).toBe(1);
    expect(weekItemsOf('r1').length).toBeGreaterThan(1);
    expect(weekItemsOf('r1').every((i) => i.labelId === label.id)).toBe(true);
    expect(state().seriesSections.get('r1')?.[0].labelId).toBe(label.id);
    expect((await getRepository().recurrences.list())[0].labelId).toBe(label.id);
    expect(useRecurrenceAsk.getState().seq).toBe(0);
    await state().undo();
    expect(weekItemsOf('r1').every((i) => i.labelId === undefined)).toBe(true);
    expect(state().seriesSections.get('r1')?.[0].labelId).toBeUndefined();
  });
});

describe('a change at the card (W3 requirement 6, W-E6 first row): no window, the quiet toast', () => {
  it('another column: only this week, the toast with „Ab hier übernehmen“, which takes it over from here', async () => {
    const { columnId, other } = await freshStore([daily({ unit: 'week', weekdays: [5], counts: undefined })]);
    const id = weekItemId('r1', WEEK);
    await state().applyAction('Umkategorisiert', [{ itemId: id, before: { columnId }, after: { columnId: other } }], false);
    expect(state().items[id].columnId).toBe(other);
    expect(state().items[weekItemId('r1', addWeeks(WEEK, 1))].columnId).toBe(columnId);
    expect(state().toast).toMatchObject({ text: ONLY_THIS_WEEK_TOAST, canUndo: true, action: { label: ADOPT_FROM_HERE } });
    expect(useRecurrenceAsk.getState().seq).toBe(0);
    state().toast?.action?.run();
    await vi.waitFor(() => expect(state().items[weekItemId('r1', addWeeks(WEEK, 1))].columnId).toBe(other));
    expect(state().seriesSections.get('r1')?.at(-1)?.columnId).toBe(other);
    expect(state().seriesSections.get('r1')?.[0].columnId).toBe(columnId);
    await vi.waitFor(async () => expect((await labels()).at(-1)).toBe('Ab hier übernommen'));
  });

  it('only the order: no toast of its own', async () => {
    const { columnId } = await freshStore([daily({ unit: 'week', weekdays: [5], counts: undefined })]);
    const id = weekItemId('r1', WEEK);
    await state().applyAction('Verschoben', [{ itemId: id, before: { sortKey: state().items[id].sortKey }, after: { sortKey: 'Zz' } }], false);
    expect(state().toast).toBeUndefined();
    expect(state().items[id].columnId).toBe(columnId);
  });
});

describe('the kind of a week item asks (W-E6: „Nur <Tag> · Ab hier · Ganze Routine“, exactly one window)', () => {
  it('the key K opens the window with three ways, „Ab hier“ chosen; „Nur …“ changes only this item', async () => {
    await freshStore([daily({ unit: 'week', weekdays: [5], counts: undefined })]);
    const id = weekItemId('r1', WEEK);
    expect(await state().setItemKind(id)).toBe(false);
    const ask = useRecurrenceAsk.getState();
    expect(ask.seq).toBe(1);
    expect(ask.request?.choices.map((c) => c.label)).toEqual(['Nur Fr 9.10.', 'Ab hier', 'Ganze Wiederholung']);
    expect(ask.request?.initial).toBe('fromHere');
    // „Als Termin“: its own sentence – an appointment has no check (R13-W3-B3)
    expect(ask.request?.text).toBe(RECURRENCE_ASK_TEXT_EVENT);
    ask.request?.run('only');
    await vi.waitFor(() => expect(state().items[id].kind).toBe('event'));
    expect(state().items[weekItemId('r1', addWeeks(WEEK, 1))].kind).toBeUndefined();
    expect(state().seriesSections.get('r1')?.[0].kind).toBeUndefined();
  });

  it('„Ganze Routine“ makes every section and week item an appointment', async () => {
    await freshStore([daily({ unit: 'week', weekdays: [5] })]);
    await state().setItemKind(weekItemId('r1', WEEK), 'event');
    expect(useRecurrenceAsk.getState().request?.choices.at(-1)?.label).toBe('Ganze Routine');
    useRecurrenceAsk.getState().request?.run('whole');
    await vi.waitFor(() => expect(weekItemsOf('r1').every((i) => i.kind === 'event')).toBe(true));
    expect(state().seriesSections.get('r1')?.every((s) => s.kind === 'event')).toBe(true);
  });
});
