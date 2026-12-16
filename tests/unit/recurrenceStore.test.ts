// r13-w2 (W2 requirement 1; grobe Kriterien (a) and (b)) in the store, against an injected Dexie repository (fake-indexeddb) as in
// appStore.test.ts: ensureRecurringWeeks creates the week items once (also after a reload and a second run: one per series and
// week, a start without due changes writes nothing); toggleRecurringDay writes one day entry and ONE undo entry with the week
// item's mirror (today, backfilling, undo and redo – also from the database); the key D on a routine card (W-E11).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addWeeks, isoWeekOf } from '../../src/core/domain/isoWeek';
import type { Recurrence, RecurrenceDay } from '../../src/core/domain/types';
import { weekItemId } from '../../src/core/recurrence/ids';
import { PLAN_WEEKS_AFTER } from '../../src/core/recurrence/weekPlan';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { ChangeSet, Repository } from '../../src/core/store/repository';
import { setDragBusy } from '../../src/ui/drag/dragBusy';
import type { SyncDataDiff } from '../../src/core/sync/materialize';
import { datasetMark, getRepository, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import { ROUTINE_DAYS_TOAST, ROUTINE_WEEK_TOAST } from '../../src/ui/state/recurrenceSlice';
import { circleOfCode, routineCircleCode, shownDoneOf } from '../../src/ui/state/routineView';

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
});
afterEach(() => {
  vi.useRealTimers();
});

/** Counts the repository's writes (applyChangeSet and the single put methods) from the moment it is armed. */
function countWrites(repo: Repository): { armed: () => void; writes: () => ChangeSet[] } {
  const seen: ChangeSet[] = [];
  let on = false;
  const apply = repo.applyChangeSet.bind(repo);
  repo.applyChangeSet = async (cs, undo) => {
    if (on) seen.push(cs);
    return apply(cs, undo);
  };
  const putItems = repo.putItems.bind(repo);
  repo.putItems = async (items) => {
    if (on) seen.push({ items });
    return putItems(items);
  };
  return { armed: () => (on = true), writes: () => seen };
}

async function storeWith(rules: Recurrence[], days: RecurrenceDay[] = [], dbName = `recur-${n++}`) {
  const repo = createRepository(createDb(dbName));
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await useAppStore.getState().init();
  const columnId = useAppStore.getState().columns[0].id;
  // the rules in the database, then a start that loads them
  await repo.applyChangeSet({ recurrences: rules.map((r) => ({ ...r, columnId })), recurrenceDays: days });
  return { repo: await reloadFrom(repo, dbName), dbName };
}

/** A fresh store on the same database (a reload of the app). */
async function reloadFrom(_repo: Repository, dbName: string): Promise<Repository> {
  const repo = createRepository(createDb(dbName));
  setRepositoryForTests(repo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await useAppStore.getState().init();
  return repo;
}

const state = () => useAppStore.getState();
const daily = (over: Partial<Recurrence> = {}): Recurrence => ({ id: 'r1', seriesId: 'r1', title: 'Meditieren', columnId: 'c', counts: true, unit: 'day', every: 1, from: MONDAY, createdAt: T0, updatedAt: T0, ...over });
const weekItemsOf = (seriesId: string) => Object.values(state().items).filter((i) => i.recurrenceId === seriesId);
const labels = async () => (await getRepository().undo.all()).map((e) => e.label);

describe('ensureRecurringWeeks (W2 requirement 1, W-E9; grobes Kriterium (a))', () => {
  it('creates one week item per week from the start week to 8 weeks after the current one', async () => {
    await storeWith([daily()]);
    expect(await state().ensureRecurringWeeks()).toBe(PLAN_WEEKS_AFTER + 1);
    const weeks = weekItemsOf('r1').map((i) => i.week).sort();
    expect(weeks).toEqual(Array.from({ length: PLAN_WEEKS_AFTER + 1 }, (_, k) => addWeeks(WEEK, k)));
    expect(new Set(weekItemsOf('r1').map((i) => i.id)).size).toBe(weeks.length);
    expect(weekItemsOf('r1').every((i) => i.id === weekItemId('r1', i.week) && i.title === 'Meditieren' && i.date === undefined)).toBe(true);
    // stored as well
    expect((await getRepository().allItems()).filter((i) => i.recurrenceId === 'r1')).toHaveLength(weeks.length);
  });

  it('a second run and a reload create nothing more: exactly one per series and week, no write at the start', async () => {
    const { repo, dbName } = await storeWith([daily(), daily({ id: 'r2', seriesId: 'r2', title: 'Zahnseide' })]);
    await state().ensureRecurringWeeks();
    expect(await state().ensureRecurringWeeks()).toBe(0);
    const again = await reloadFrom(repo, dbName);
    const counter = countWrites(again);
    counter.armed();
    expect(await state().ensureRecurringWeeks()).toBe(0);
    expect(counter.writes()).toEqual([]);
    for (const sid of ['r1', 'r2']) {
      const byWeek = new Map<string, number>();
      for (const it of weekItemsOf(sid)) byWeek.set(it.week, (byWeek.get(it.week) ?? 0) + 1);
      expect([...byWeek.values()].every((c) => c === 1)).toBe(true);
      expect(byWeek.size).toBe(PLAN_WEEKS_AFTER + 1);
    }
    const stored = (await getRepository().allItems()).filter((i) => i.recurrenceId);
    expect(stored).toHaveLength(2 * (PLAN_WEEKS_AFTER + 1));
  });

  it('writes no undo entry (like a sync)', async () => {
    await storeWith([daily()]);
    await state().ensureRecurringWeeks();
    expect(await labels()).toEqual([]);
  });

  it('never during a drag: it writes nothing while a ghost is up and runs right after the drop', async () => {
    await storeWith([daily()]);
    setDragBusy(true);
    expect(await state().ensureRecurringWeeks()).toBe(0);
    expect(weekItemsOf('r1')).toEqual([]);
    setDragBusy(false);
    await vi.waitFor(() => expect(weekItemsOf('r1')).toHaveLength(PLAN_WEEKS_AFTER + 1));
  });
});

describe('toggleRecurringDay (W2 requirement 1; grobes Kriterium (b))', () => {
  const entries = async () => (await getRepository().recurrences.days()).filter((d) => d.seriesId === 'r1');

  it('today: ONE day entry and ONE undo entry, the toast with „Rückgängig“; undo and redo, also stored', async () => {
    await storeWith([daily()]);
    await state().ensureRecurringWeeks();
    expect(await state().toggleRecurringDay('r1', TODAY)).toBe(true);
    expect(state().seriesDays.get('r1')).toEqual([{ id: 'r1~2026-10-09', seriesId: 'r1', key: TODAY, doneAt: T0, updatedAt: T0 }]);
    expect(await entries()).toEqual([{ id: 'r1~2026-10-09', seriesId: 'r1', key: TODAY, doneAt: T0, updatedAt: T0 }]);
    expect(await labels()).toEqual(['Erledigt']);
    expect(state().toast).toMatchObject({ text: 'Erledigt', canUndo: true });
    // the week is not through: no mirror
    expect(state().items[weekItemId('r1', WEEK)].doneAt).toBeUndefined();
    await state().undo();
    expect(state().seriesDays.get('r1')).toBeUndefined();
    expect(await entries()).toEqual([]);
    await state().redo();
    expect(state().seriesDays.get('r1')?.[0].doneAt).toBe(T0);
    expect((await entries())[0].doneAt).toBe(T0);
  });

  it('unchecking keeps the entry without its doneAt (G2 no. 2)', async () => {
    await storeWith([daily()]);
    await state().toggleRecurringDay('r1', TODAY);
    await state().toggleRecurringDay('r1', TODAY);
    expect(await entries()).toEqual([{ id: 'r1~2026-10-09', seriesId: 'r1', key: TODAY, updatedAt: T0 }]);
    expect(await labels()).toEqual(['Erledigt', 'Wieder offen']);
  });

  it('backfilling a past day: one entry, its label names the day; future days do nothing', async () => {
    await storeWith([daily()]);
    expect(await state().toggleRecurringDay('r1', '2026-10-07')).toBe(true);
    expect(await labels()).toEqual(['Nachgetragen: Mi 7. Okt']);
    expect(await state().toggleRecurringDay('r1', '2026-10-10')).toBe(false);
    expect(await labels()).toEqual(['Nachgetragen: Mi 7. Okt']);
    expect((await entries()).map((d) => d.key)).toEqual(['2026-10-07']);
  });

  it('the last open day of a week sets the mirror in the SAME entry; undo takes both back (also stored)', async () => {
    // a routine that ends on Friday: Mon to Thu checked, Friday closes the week
    const days = ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08'].map((key) => ({ id: `r1~${key}`, seriesId: 'r1', key, doneAt: T0 - 1000, updatedAt: T0 - 1000 }));
    await storeWith([daily({ until: TODAY })], days);
    await state().ensureRecurringWeeks();
    const id = weekItemId('r1', WEEK);
    expect(state().items[id].doneAt).toBeUndefined();
    await state().toggleRecurringDay('r1', TODAY);
    expect(state().items[id].doneAt).toBe(T0);
    expect((await getRepository().allItems()).find((i) => i.id === id)?.doneAt).toBe(T0);
    const entry = (await getRepository().undo.all()).at(-1);
    expect(entry?.patches).toHaveLength(1);
    expect(entry?.recurrenceDays).toHaveLength(1);
    expect(await state().ensureRecurringWeeks()).toBe(0);
    await state().undo();
    expect(state().items[id].doneAt).toBeUndefined();
    expect((await getRepository().allItems()).find((i) => i.id === id)?.doneAt).toBeUndefined();
    expect(state().seriesDays.get('r1')?.some((d) => d.key === TODAY)).toBe(false);
    expect(await state().ensureRecurringWeeks()).toBe(0);
  });

  it('the key D on a routine card (W-E11): today in the current week, a toast in another week', async () => {
    await storeWith([daily()]);
    await state().ensureRecurringWeeks();
    expect(await state().toggleItemDone(weekItemId('r1', WEEK))).toBe(true);
    expect(state().seriesDays.get('r1')?.[0].key).toBe(TODAY);
    expect(await state().toggleItemDone(weekItemId('r1', addWeeks(WEEK, 1)))).toBe(false);
    expect(state().toast?.text).toBe(ROUTINE_DAYS_TOAST);
  });
});

describe('W-E10 in the store: a week item with points stays in its week on every way (R13-W2-B1)', () => {
  const weekly = (over: Partial<Recurrence> = {}) => daily({ id: 'w1', seriesId: 'w1', title: 'Rückblick', unit: 'week', every: 1, weekdays: [3], ...over });

  it('menu („Verschieben nach … › Woche“), nudge and a drop with another week: nothing written, the toast says why', async () => {
    await storeWith([daily()]);
    await state().ensureRecurringWeeks();
    const id = weekItemId('r1', WEEK);
    const before = state().items[id];
    const next = addWeeks(WEEK, 1);
    expect(await state().moveItem(id, { kind: 'week', week: next })).toBe(false);
    expect(state().toast?.text).toBe(ROUTINE_WEEK_TOAST);
    expect(await state().nudgeItem(id, 'weekDown')).toBe(false);
    expect(await state().applyAction('In KW 42 verschoben', [{ itemId: id, before: { week: WEEK }, after: { week: next } }])).toBe(false);
    expect(state().items[id]).toBe(before);
    expect((await getRepository().allItems()).find((i) => i.id === id)?.week).toBe(WEEK);
    expect(await labels()).toEqual([]);
    // the column stays free (W-E10: column, compartment and order)
    const other = state().columns[1].id;
    expect(await state().moveItem(id, { kind: 'column', columnId: other })).toBe(true);
    expect(state().items[id].columnId).toBe(other);
  });

  it('the keyboard lift does not step out of its week; an item with one day moves freely into another week', async () => {
    await storeWith([daily(), weekly()]);
    await state().ensureRecurringWeeks();
    const id = weekItemId('r1', WEEK);
    expect(state().liftKeyboard(id)).toBe(true);
    expect(state().moveKeyboardLift('weekDown')).toBe(false);
    expect(state().toast?.text).toBe(ROUTINE_WEEK_TOAST);
    expect(state().keyboardLift?.target.week).toBe(WEEK);
    state().cancelKeyboardLift();
    // one due day a week: free (it keeps its id, the target week keeps its own)
    const one = weekItemId('w1', WEEK);
    expect(state().items[one].date).toBe('2026-10-07');
    expect(await state().moveItem(one, { kind: 'week', week: addWeeks(WEEK, 1) })).toBe(true);
    expect(state().items[one].week).toBe(addWeeks(WEEK, 1));
    expect(state().items[weekItemId('w1', addWeeks(WEEK, 1))]).toBeDefined();
    expect(await state().ensureRecurringWeeks()).toBe(0);
    expect(state().items[one].week).toBe(addWeeks(WEEK, 1));
  });
});

describe('the sync guard knows series and day entries (R13-W2-B5)', () => {
  const table = () => ({ put: [], remove: [] });
  const emptyDiff = (): SyncDataDiff => ({ columns: table(), timeRanges: table(), items: table(), documents: table(), itemDocuments: table(), canvases: table(), canvasCards: table(), assets: table(), labels: table(), recurrences: table(), recurrenceDays: table(), canvasEdges: table(), settings: {}, changes: 0 });

  it('a check between reading and applying a sync stays; an older foreign version of its day entry is deferred', async () => {
    await storeWith([daily()]);
    await state().ensureRecurringWeeks();
    const mark = datasetMark();
    expect(await state().toggleRecurringDay('r1', TODAY)).toBe(true);
    const diff = emptyDiff();
    // the other device's older state of that day: open (no doneAt)
    diff.recurrenceDays.put = [{ id: `r1~${TODAY}`, seriesId: 'r1', key: TODAY, updatedAt: T0 - 5000 }] as never[];
    diff.changes = 1;
    const report = await state().applySyncDiff(diff, { mark, documents: new Map() });
    expect(report.deferred).toEqual([{ entity: 'recurrenceDay', id: `r1~${TODAY}` }]);
    expect(state().recurrenceDays.get(`r1~${TODAY}`)?.doneAt).toBe(T0);
    expect((await getRepository().recurrences.days()).find((d) => d.id === `r1~${TODAY}`)?.doneAt).toBe(T0);
  });

  it('a section changed since reading stays as well; untouched rows of the diff are applied', async () => {
    await storeWith([daily(), daily({ id: 'r2', seriesId: 'r2', title: 'Zahnseide' })]);
    const mark = datasetMark();
    // a local change of r1's section after reading (as W3's rule changes will do; here through the slice's memory)
    useAppStore.setState({ recurrences: new Map([...state().recurrences, ['r1', { ...state().recurrences.get('r1')!, title: 'Meditieren lokal' }]]) });
    const diff = emptyDiff();
    diff.recurrences.put = [{ ...daily(), title: 'Meditieren fremd', updatedAt: T0 + 1 }, { ...daily({ id: 'r2', seriesId: 'r2', title: 'Zahnseide fremd' }), updatedAt: T0 + 1 }] as never[];
    diff.changes = 2;
    const report = await state().applySyncDiff(diff, { mark, documents: new Map() });
    expect(report.deferred).toEqual([{ entity: 'recurrence', id: 'r1' }]);
    expect(state().recurrences.get('r2')?.title).toBe('Zahnseide fremd');
  });

  it('a rule a sync brings creates its week items after the sync (W-E9), without an undo entry', async () => {
    await storeWith([]);
    const diff = emptyDiff();
    diff.recurrences.put = [{ ...daily(), columnId: state().columns[0].id }] as never[];
    diff.changes = 1;
    await state().applySyncDiff(diff);
    await vi.waitFor(() => expect(weekItemsOf('r1')).toHaveLength(PLAN_WEEKS_AFTER + 1));
    expect(await labels()).toEqual([]);
  });
});

describe('W-E11: the circle outside the today row (pinboard card, tray chip, details, menus)', () => {
  it('today due in the item’s week: it switches today and shows today’s check; another week: a display of the mirror', async () => {
    await storeWith([daily()]);
    await state().ensureRecurringWeeks();
    const now = state().items[weekItemId('r1', WEEK)];
    const next = state().items[weekItemId('r1', addWeeks(WEEK, 1))];
    expect(routineCircleCode(state(), now)).toBe('t0');
    expect(circleOfCode(routineCircleCode(state(), next))).toEqual({ mode: 'display', done: false });
    await state().toggleRecurringDay('r1', TODAY);
    expect(routineCircleCode(state(), state().items[now.id])).toBe('t1');
    expect(shownDoneOf(state(), state().items[now.id])).toBe(true);
    // the week item itself is not done (the week is not through): its mirror stays open
    expect(state().items[now.id].doneAt).toBeUndefined();
    // an ordinary item: no code, its own done mark
    expect(routineCircleCode(state(), { week: WEEK, doneAt: 5 })).toBe('');
    expect(shownDoneOf(state(), { week: WEEK, doneAt: 5 })).toBe(true);
  });
});
