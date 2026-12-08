// r13-u12 (U12 requirements 4 and 8, grobes Kriterium (b)): the bar's three actions on several chosen cards in the store, against an
// injected Dexie repository (fake-indexeddb) like recurrenceDeleteStore.test.ts – „Erledigt“, „Verschieben nach …“ and „Löschen“
// are ONE undo entry each, one undo takes the whole action back; appointments and routines follow their rules (G3: a week item
// counts for its week only, the bar never asks for the three ways).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addWeeks, isoWeekOf } from '../../src/core/domain/isoWeek';
import { effectiveSlotId, slotsOf } from '../../src/core/domain/slots';
import { defaultStages } from '../../src/core/domain/stages';
import { cellItems } from '../../src/core/domain/sortKeys';
import type { Recurrence } from '../../src/core/domain/types';
import { weekItemId } from '../../src/core/recurrence/ids';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { getRepository, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import { useRecurrenceAsk } from '../../src/ui/state/recurrenceAsk';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

let n = 0;
let k = 0;
// Friday 2026-10-09 (2026-W41), like the web specs
const TODAY = '2026-10-09';
const WEEK = isoWeekOf(TODAY);
const T0 = new Date(2026, 9, 9, 12, 0, 0).getTime();
const W43 = addWeeks(WEEK, 2);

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
async function freshStore(rules: Recurrence[] = []) {
  await new Promise((resolve) => setTimeout(resolve, 5));
  dbName = `multi-u12-${n++}`;
  const repo = createRepository(createDb(dbName));
  useAppStore.setState(EMPTY);
  setRepositoryForTests(repo);
  await state().init();
  const columnId = state().columns[0].id;
  if (rules.length) {
    await repo.applyChangeSet({ recurrences: rules.map((r) => ({ ...r, columnId })) });
    await reload();
  }
  return { columnId, other: state().columns[1].id };
}

async function reload() {
  useAppStore.setState(EMPTY);
  setRepositoryForTests(createRepository(createDb(dbName)));
  await state().init();
  await state().ensureRecurringWeeks();
}

const daily = (over: Partial<Recurrence> = {}): Recurrence => ({ id: 'r1', seriesId: 'r1', title: 'Meditieren', columnId: 'c', counts: true, unit: 'day', every: 1, from: '2026-09-28', createdAt: T0, updatedAt: T0, ...over });
const weekly = (over: Partial<Recurrence> = {}): Recurrence => daily({ id: 'r2', seriesId: 'r2', title: 'Laufen', unit: 'week', every: 1, weekdays: [3], ...over });

async function three(columnId: string) {
  const a = await state().createItem({ title: 'A', columnId, week: WEEK });
  const b = await state().createItem({ title: 'B', columnId, week: WEEK });
  const c = await state().createItem({ title: 'C', columnId, week: WEEK });
  return [a.id, b.id, c.id];
}

describe('„Erledigt“ of the bar (setItemsDone)', () => {
  it('checks every open task as ONE entry; the appointment stays and the toast names it; one undo opens all again', async () => {
    const { columnId } = await freshStore();
    const [a, b, c] = await three(columnId);
    await state().setItemKind(c, 'event');
    await state().toggleItemDone(b);
    const before = await entries();
    expect(await state().setItemsDone([a, b, c])).toBe(true);
    expect((await entries()) - before).toBe(1);
    expect(state().items[a].doneAt).toBeDefined();
    expect(state().items[b].doneAt).toBeDefined();
    expect(state().items[c].doneAt).toBeUndefined();
    expect(state().toast?.text).toBe('Erledigt · 1 Termin bleibt');
    await state().undo();
    expect(state().items[a].doneAt).toBeUndefined();
    expect(state().items[b].doneAt).toBeDefined();
  });

  it('all chosen tasks done: it reopens them all („2 wieder offen“); only appointments: nothing written, the quiet toast', async () => {
    const { columnId } = await freshStore();
    const [a, b, c] = await three(columnId);
    await state().setItemsDone([a, b]);
    expect(state().toast?.text).toBe('2 erledigt');
    const before = await entries();
    expect(await state().setItemsDone([a, b])).toBe(true);
    expect(state().toast?.text).toBe('2 wieder offen');
    expect(state().items[a].doneAt).toBeUndefined();
    await state().setItemKind(c, 'event');
    const mid = await entries();
    expect(await state().setItemsDone([c])).toBe(false);
    expect(state().toast?.text).toBe('Termine werden nicht abgehakt');
    expect((await entries()) - mid).toBe(0);
    expect(mid - before).toBe(2);
  });

  it('a routine card with points stays (its points decide); in a project two cards of one cell go to the end of „Done“ apart', async () => {
    const { columnId } = await freshStore([daily()]);
    const column = state().columns.find((c) => c.id === columnId)!;
    await state().setColumnSlots(columnId, defaultStages(() => `st${++k}`), 'Stufen', 'stages');
    const routine = weekItemId('r1', WEEK);
    expect(state().items[routine]).toBeDefined();
    const [a, b] = await three(column.id);
    expect(await state().setItemsDone([a, b, routine])).toBe(true);
    expect(state().toast?.text).toBe('2 erledigt · 1 Routine über ihre Punkte');
    expect(state().items[routine].doneAt).toBeUndefined();
    const keys = cellItems(state().items, WEEK, columnId).map((i) => i.sortKey);
    expect(new Set(keys).size).toBe(keys.length);
    const col = state().columns.find((c) => c.id === columnId)!;
    const last = slotsOf(col).at(-1)!.id;
    expect(effectiveSlotId(state().items[a], col)).toBe(last);
    expect(effectiveSlotId(state().items[b], col)).toBe(last);
    // in board order at the end of „Done“: A before B
    const done = cellItems(state().items, WEEK, columnId).filter((i) => effectiveSlotId(i, col) === last).map((i) => i.title);
    expect(done.slice(-2)).toEqual(['A', 'B']);
  });
});

describe('„Verschieben nach …“ of the bar (moveItems)', () => {
  it('a week: all three in KW 43 as ONE entry, their order kept; one undo brings all back', async () => {
    const { columnId } = await freshStore();
    const ids = await three(columnId);
    const before = await entries();
    expect(await state().moveItems(ids, { kind: 'week', week: W43 })).toBe(true);
    expect((await entries()) - before).toBe(1);
    expect(state().toast?.text).toBe('3 Elemente in KW 43 verschoben');
    expect(cellItems(state().items, W43, columnId).map((i) => i.title)).toEqual(['A', 'B', 'C']);
    await state().undo();
    expect(ids.map((id) => state().items[id].week)).toEqual([WEEK, WEEK, WEEK]);
  });

  it('a column: ONE entry; a routine with points stays in its week on a week move, the toast says so (W-E10)', async () => {
    const { columnId, other } = await freshStore([daily()]);
    const [a, b] = await three(columnId);
    const routine = weekItemId('r1', WEEK);
    const before = await entries();
    expect(await state().moveItems([a, b, routine], { kind: 'column', columnId: other })).toBe(true);
    expect((await entries()) - before).toBe(1);
    expect([a, b, routine].map((id) => state().items[id].columnId)).toEqual([other, other, other]);
    expect(state().toast?.text).toBe('3 Elemente umkategorisiert');
    expect(await state().moveItems([a, routine], { kind: 'week', week: W43 })).toBe(true);
    expect(state().items[a].week).toBe(W43);
    expect(state().items[routine].week).toBe(WEEK);
    expect(state().toast?.text).toBe('In KW 43 verschoben · 1 Routine bleibt in ihrer Woche');
    expect((await entries()) - before).toBe(2);
  });

  it('a time range: cards without a day stay (named in the toast); a day: each gets the weekday of its own week', async () => {
    const { columnId } = await freshStore();
    const [a, b] = await three(columnId);
    const range = state().timeRanges[0];
    expect(await state().moveItems([a, b], { kind: 'day', weekday: 3 })).toBe(true);
    expect(state().items[a].date).toBe('2026-10-07');
    expect(state().toast?.text).toBe('2 Elemente: Tag gesetzt');
    const c = await state().createItem({ title: 'D', columnId, week: WEEK });
    expect(await state().moveItems([a, b, c.id], { kind: 'timeRange', timeRangeId: range.id })).toBe(true);
    expect(state().items[a].timeRangeId).toBe(range.id);
    expect(state().items[c.id].timeRangeId).toBeUndefined();
    expect(state().toast?.text).toBe('2 Elemente: Zeitbereich gesetzt · 1 ohne Tag bleibt');
  });
});

describe('„Löschen“ of the bar (deleteItemsTogether)', () => {
  it('ordinary cards and a routine week item: ONE entry, the routine only for its week, a document stays; one undo brings all', async () => {
    const { columnId } = await freshStore([daily(), weekly()]);
    const [a, b] = await three(columnId);
    const routine = weekItemId('r1', addWeeks(WEEK, 1));
    const weekOnce = weekItemId('r2', addWeeks(WEEK, 2));
    expect(state().items[routine]).toBeDefined();
    expect(state().items[weekOnce]).toBeDefined();
    const doc = await state().createDocument({ kind: 'document', title: 'Notizen', markdown: 'x', linkTo: a });
    const before = await entries();
    expect(await state().deleteItemsTogether([a, b, routine, weekOnce], '4 Elemente gelöscht')).toBe(true);
    expect((await entries()) - before).toBe(1);
    expect(useRecurrenceAsk.getState().seq).toBe(0);
    for (const id of [a, b, routine, weekOnce]) expect(state().items[id]).toBeUndefined();
    expect(state().toast?.text).toBe('4 Elemente gelöscht · 1 Dokument bleibt unter „Markdown“');
    expect(state().docIndex.has(doc!)).toBe(true);
    // the series go on: their weeks skipped, nothing comes back after an ensure run and a reload
    expect(state().seriesSections.has('r1')).toBe(true);
    expect(await state().ensureRecurringWeeks()).toBe(0);
    await reload();
    for (const id of [a, b, routine, weekOnce]) expect(state().items[id]).toBeUndefined();
    await state().undo();
    for (const id of [a, b, routine, weekOnce]) expect(state().items[id]).toBeDefined();
    expect(state().docLinks.get(a)?.map((l) => l.documentId)).toEqual([doc]);
    expect(state().toast?.text).toMatch(/^Rückgängig/);
  });
});
