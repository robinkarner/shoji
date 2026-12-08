// r13-w4 (W4 requirements 3 to 6 in the store; Abnahme in Zahlen „0 wiederaufgetauchte Vorkommen nach Neuladen und Abgleich“, „1
// Rückgängig-Eintrag je Aktion“) against an injected Dexie repository (fake-indexeddb), like recurrenceEditStore.test.ts: the three
// ways of deleting a week item (a document stays in the library and hangs on again with undo), the drop on „Löschen“ as „Nur
// diese Woche“, skipping and taking back, pausing and resuming – each ONE entry, nothing comes back after ensureRecurringWeeks and
// a reload; „Ziel erreicht“ once, with „danach beenden“ the end in the same entry.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addWeeks, isoWeekOf } from '../../src/core/domain/isoWeek';
import type { Recurrence } from '../../src/core/domain/types';
import { dayEntryId, weekItemId } from '../../src/core/recurrence/ids';
import { seriesStats } from '../../src/core/recurrence/seriesStats';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { getRepository, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import { useRecurrenceAsk } from '../../src/ui/state/recurrenceAsk';
import { GOAL_END_TOAST, GOAL_REACHED_TOAST } from '../../src/ui/state/recurrenceSlice';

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
const weekItemsOf = (seriesId: string) => Object.values(state().items).filter((i) => i.recurrenceId === seriesId);
const EMPTY = { ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined, recurrences: new Map(), recurrenceDays: new Map(), seriesSections: new Map(), seriesDays: new Map() };

let dbName = '';
async function freshStore(rules: Recurrence[]) {
  await new Promise((resolve) => setTimeout(resolve, 5));
  dbName = `recur-w4-${n++}`;
  const repo = createRepository(createDb(dbName));
  useAppStore.setState(EMPTY);
  setRepositoryForTests(repo);
  await state().init();
  const columnId = state().columns[0].id;
  await repo.applyChangeSet({ recurrences: rules.map((r) => ({ ...r, columnId })) });
  await reload();
  return { columnId };
}

/** A new store on the same database (a reload), the week items brought in line as after loading. */
async function reload() {
  useAppStore.setState(EMPTY);
  setRepositoryForTests(createRepository(createDb(dbName)));
  await state().init();
  await state().ensureRecurringWeeks();
}

const daily = (over: Partial<Recurrence> = {}): Recurrence => ({ id: 'r1', seriesId: 'r1', title: 'Meditieren', columnId: 'c', counts: true, unit: 'day', every: 1, from: '2026-09-28', createdAt: T0, updatedAt: T0, ...over });
const weekly = (over: Partial<Recurrence> = {}): Recurrence => daily({ unit: 'week', every: 1, weekdays: [3], ...over });
const NEXT = addWeeks(WEEK, 1);

describe('deleting a week item (W-E6, W-E7; grobes Kriterium (b))', () => {
  it('„Nur diese Woche“ of a routine with points: ONE entry, the week skipped, checks stay, nothing comes back after a reload', async () => {
    await freshStore([daily()]);
    await state().toggleRecurringDay('r1', '2026-10-05');
    const id = weekItemId('r1', NEXT);
    expect(state().items[id]).toBeDefined();
    const doc = await state().createDocument({ kind: 'document', title: 'Notizen', markdown: 'x', linkTo: id });
    const before = await entries();
    expect(await state().deleteRecurring(id, 'only')).toBe(true);
    expect((await entries()) - before).toBe(1);
    expect(state().items[id]).toBeUndefined();
    expect(state().toast?.text).toBe('Nur diese Woche gelöscht · 1 Dokument bleibt unter „Markdown“');
    expect(state().docIndex.has(doc!)).toBe(true);
    expect(state().seriesDays.get('r1')?.find((d) => d.key === NEXT)).toMatchObject({ skipped: true });
    expect(state().seriesDays.get('r1')?.find((d) => d.key === '2026-10-05')?.doneAt).toBeDefined();
    expect(await state().ensureRecurringWeeks()).toBe(0);
    await reload();
    expect(state().items[id]).toBeUndefined();
    // undo brings item and link back (memory and database)
    await state().undo();
    expect(state().items[id]).toBeDefined();
    expect(state().docLinks.get(id)?.map((l) => l.documentId)).toEqual([doc]);
    expect((await getRepository().documents.linksFor([id])).map((l) => l.documentId)).toEqual([doc]);
    expect(state().seriesDays.get('r1')?.find((d) => d.key === NEXT)).toBeUndefined();
  });

  it('the drop on „Löschen“ (deleteItem) is „Nur diese Woche“ without a question; one entry; the streak unchanged', async () => {
    await freshStore([daily()]);
    for (const d of ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08']) await state().toggleRecurringDay('r1', d);
    const streak = () => seriesStats(state().seriesSections.get('r1')!, state().seriesDays.get('r1')!, weekItemsOf('r1'), TODAY).streak;
    const s0 = streak();
    const before = await entries();
    await state().deleteItem(weekItemId('r1', NEXT));
    expect((await entries()) - before).toBe(1);
    expect(useRecurrenceAsk.getState().seq).toBe(0);
    expect(state().items[weekItemId('r1', NEXT)]).toBeUndefined();
    expect(streak()).toBe(s0);
    // the current week's item: its checks stay, the open days skipped – the streak does not break
    const current = weekItemId('r1', WEEK);
    expect(state().items[current]).toBeDefined();
    await state().deleteItem(current);
    expect(state().items[current]).toBeUndefined();
    expect(streak()).toBe(s0);
    await reload();
    expect(state().items[current]).toBeUndefined();
    expect(state().items[weekItemId('r1', NEXT)]).toBeUndefined();
  });

  it('„Ab hier beenden“: the end the day before today, later week items go, the history stays – ONE entry', async () => {
    await freshStore([weekly()]);
    const later = weekItemId('r1', addWeeks(WEEK, 3));
    const before = await entries();
    // „hier“ of a later week item is the first due day of its week: the series ends the day before
    const nextId = weekItemId('r1', NEXT);
    expect(await state().deleteRecurring(nextId, 'endFrom')).toBe(true);
    expect((await entries()) - before).toBe(1);
    expect(state().seriesSections.get('r1')?.map((s) => s.until)).toEqual(['2026-10-13']);
    expect(state().items[nextId]).toBeUndefined();
    expect(state().items[later]).toBeUndefined();
    expect(state().items[weekItemId('r1', WEEK)]).toBeDefined();
    expect(state().toast?.text).toBe('Routine beendet ab Mi 14. Okt');
    await reload();
    expect(weekItemsOf('r1').map((i) => i.week).sort().at(-1)).toBe(WEEK);
    await state().undo();
    expect(state().seriesSections.get('r1')?.[0].until).toBeUndefined();
    expect(state().items[nextId]).toBeDefined();
  });

  it('„Ganze Routine“: rule, day entries and week items in ONE entry; one undo brings them all', async () => {
    await freshStore([daily()]);
    await state().toggleRecurringDay('r1', '2026-10-05');
    const count = weekItemsOf('r1').length;
    const before = await entries();
    expect(await state().deleteRecurring(weekItemId('r1', NEXT), 'whole')).toBe(true);
    expect((await entries()) - before).toBe(1);
    expect(weekItemsOf('r1')).toEqual([]);
    expect(state().seriesSections.has('r1')).toBe(false);
    expect(state().seriesDays.has('r1')).toBe(false);
    expect(await getRepository().recurrences.list()).toEqual([]);
    await reload();
    expect(weekItemsOf('r1')).toEqual([]);
    await state().undo();
    expect(weekItemsOf('r1')).toHaveLength(count);
    expect(state().seriesDays.get('r1')?.map((d) => d.id)).toEqual([dayEntryId('r1', '2026-10-05')]);
    expect(await getRepository().recurrences.list()).toHaveLength(1);
  });
});

describe('skipping, pausing, resuming in the store (W4 requirements 3 and 4)', () => {
  it('„Diesen Tag auslassen“ of the one day of a weekly item: its untouched item goes; „Zurücknehmen“ brings it – one entry each', async () => {
    await freshStore([weekly()]);
    const far = addWeeks(WEEK, 8);
    const id = weekItemId('r1', far);
    expect(state().items[id]).toBeDefined();
    const before = await entries();
    expect(await state().skipRecurringDay('r1', state().items[id].date!, true)).toBe(true);
    expect((await entries()) - before).toBe(1);
    expect(state().items[id]).toBeUndefined();
    expect(state().toast?.text).toMatch(/^Ausgelassen: Mi /);
    await reload();
    expect(state().items[id]).toBeUndefined();
    expect(await state().unskipRecurrenceKey('r1', state().seriesDays.get('r1')![0].key)).toBe(true);
    expect(state().items[id]).toBeDefined();
    expect((await entries()) - before).toBe(2);
  });

  it('„Pausieren“ for a week and „Fortsetzen“: one entry each, untouched week items in the pause go, the streak unchanged', async () => {
    await freshStore([daily()]);
    for (const d of ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08']) await state().toggleRecurringDay('r1', d);
    const streak = () => seriesStats(state().seriesSections.get('r1')!, state().seriesDays.get('r1')!, weekItemsOf('r1'), TODAY).streak;
    const s0 = streak();
    const before = await entries();
    expect(await state().pauseRecurrence('r1', '2026-10-18')).toBe(true);
    expect((await entries()) - before).toBe(1);
    expect(state().toast?.text).toBe('Pausiert bis So 18. Okt');
    expect(state().items[weekItemId('r1', NEXT)]).toBeUndefined();
    expect(streak()).toBe(s0);
    await reload();
    expect(state().items[weekItemId('r1', NEXT)]).toBeUndefined();
    expect(await state().resumeRecurrence('r1')).toBe(true);
    expect((await entries()) - before).toBe(2);
    expect(state().items[weekItemId('r1', NEXT)]).toBeDefined();
    expect(streak()).toBe(s0);
  });
});

describe('„Ziel erreicht“ once (W-E5, W4 requirement 6)', () => {
  it('the check that reaches it toasts once; the next check does not; an ensure run does not', async () => {
    await freshStore([daily({ goal: { target: 2, since: '2026-10-07', atGoal: 'continue' } })]);
    await state().toggleRecurringDay('r1', '2026-10-07');
    expect(state().toast?.text).not.toBe(GOAL_REACHED_TOAST);
    await state().toggleRecurringDay('r1', '2026-10-08');
    expect(state().toast?.text).toBe(GOAL_REACHED_TOAST);
    state().dismissToast();
    await state().toggleRecurringDay('r1', TODAY);
    expect(state().toast?.text).toBe('Erledigt');
    state().dismissToast();
    await state().ensureRecurringWeeks();
    expect(state().toast).toBeUndefined();
  });

  it('„danach beenden“: the series ends today in the same entry; one undo takes check and end back', async () => {
    await freshStore([weekly({ weekdays: undefined, goal: { target: 1, since: '2026-10-05', atGoal: 'end' } })]);
    const before = await entries();
    const current = weekItemId('r1', WEEK);
    await state().toggleItemDone(current);
    expect((await entries()) - before).toBe(1);
    expect(state().toast?.text).toBe(GOAL_END_TOAST);
    expect(state().seriesSections.get('r1')?.[0].until).toBe(TODAY);
    expect(state().items[weekItemId('r1', NEXT)]).toBeUndefined();
    await state().undo();
    expect(state().items[current].doneAt).toBeUndefined();
    expect(state().seriesSections.get('r1')?.[0].until).toBeUndefined();
  });
});
