// r13-g24 (Auftrag runde13-los-m Paket G24, requirement 1, Abnahme in Zahlen „die vier Fälle aus G24-E3 und die zwei Antworten
// aus G24-E5 über die Store-Aktion, je genau 1 Rückgängig-Eintrag“) in the store, against an injected Dexie repository
// (fake-indexeddb) as in recurrenceEditStore.test.ts: setItemNote writes the series' note on the first section or the week's own
// note, one undo entry over both tables, and one undo takes it back in memory and in the database.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { addWeeks, isoWeekOf } from '../../src/core/domain/isoWeek';
import { seriesNoteOf, shownNote } from '../../src/core/domain/shortNote';
import type { Id } from '../../src/core/domain/types';
import { weekItemId } from '../../src/core/recurrence/ids';
import { templatePattern } from '../../src/core/recurrence/templates';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { getRepository, NOTE_CHANGED_LABEL, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import { SERIES_NOTE_LABEL } from '../../src/ui/state/recurrenceSlice';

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
});
afterEach(() => {
  vi.useRealTimers();
});

const state = () => useAppStore.getState();
const labels = async () => (await getRepository().undo.all()).map((e) => e.label);
const EMPTY = { ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined, recurrences: new Map(), recurrenceDays: new Map(), seriesSections: new Map(), seriesDays: new Map() };

/** A weekly series made from an item of this week: A = this week (its id is the series id), B and C the two weeks after. */
async function weeklySeries() {
  await new Promise((resolve) => setTimeout(resolve, 5));
  const repo = createRepository(createDb(`series-note-${n++}`));
  useAppStore.setState(EMPTY);
  setRepositoryForTests(repo);
  await state().init();
  const columnId = state().columns[0].id;
  const item = await state().createItem({ title: 'Laufen', columnId, week: WEEK });
  expect(await state().createRecurrence(item.id, templatePattern('weekNoDay', TODAY))).toBe(true);
  const sid = item.id;
  const b = weekItemId(sid, addWeeks(WEEK, 1));
  const c = weekItemId(sid, addWeeks(WEEK, 2));
  expect(state().items[b]?.recurrenceId).toBe(sid);
  expect(state().items[c]?.recurrenceId).toBe(sid);
  return { sid, a: item.id, b, c };
}

const seriesNote = (sid: Id) => seriesNoteOf(state().recurrences, sid);
const shown = (sid: Id, id: Id) => shownNote(state().items[id], seriesNote(sid));
/** The undo entries one action adds (and its label). */
async function entriesOf(run: () => Promise<boolean>): Promise<{ ok: boolean; added: string[] }> {
  const before = (await labels()).length;
  const ok = await run();
  return { ok, added: (await labels()).slice(before) };
}
const storedNote = async (sid: Id) => (await getRepository().recurrences.list()).find((r) => r.id === sid)?.note;
const storedItemNote = async (id: Id) => (await getRepository().allItems()).find((i) => i.id === id)?.note;

describe('setItemNote: the four cases of G24-E3, one undo entry each', () => {
  it('on: the text becomes the series’ note on the first section, the week’s own note goes; every week shows it', async () => {
    const { sid, a, b, c } = await weeklySeries();
    await state().setItemNote(a, 'eigen');
    const r = await entriesOf(() => state().setItemNote(a, '  Gilt immer ', { series: true }));
    expect(r).toEqual({ ok: true, added: [SERIES_NOTE_LABEL] });
    expect(seriesNote(sid)).toBe('Gilt immer');
    expect(state().items[a].note).toBeUndefined();
    expect([a, b, c].map((id) => shown(sid, id))).toEqual(['Gilt immer', 'Gilt immer', 'Gilt immer']);
    // only the first section carries it (one source), in memory and in the database
    expect(state().seriesSections.get(sid)?.filter((s) => s.note !== undefined).map((s) => s.id)).toEqual([sid]);
    expect(await storedNote(sid)).toBe('Gilt immer');
    expect(await storedItemNote(a)).toBeUndefined();
    // one undo: both tables as before
    await state().undo();
    expect(seriesNote(sid)).toBeUndefined();
    expect(state().items[a].note).toBe('eigen');
    expect(await storedNote(sid)).toBeUndefined();
    expect(await storedItemNote(a)).toBe('eigen');
  });

  it('off: the week’s own note („Notiz geändert“), the series’ note stays; the other weeks still show the series’ note', async () => {
    const { sid, a, b, c } = await weeklySeries();
    await state().setItemNote(a, 'Gilt immer', { series: true });
    const r = await entriesOf(() => state().setItemNote(b, 'Nur B', { series: false }));
    expect(r).toEqual({ ok: true, added: [NOTE_CHANGED_LABEL] });
    expect(seriesNote(sid)).toBe('Gilt immer');
    expect([a, b, c].map((id) => shown(sid, id))).toEqual(['Gilt immer', 'Nur B', 'Gilt immer']);
    await state().undo();
    expect(state().items[b].note).toBeUndefined();
    expect(seriesNote(sid)).toBe('Gilt immer');
  });

  it('unchanged: nothing written, no undo entry (on with the series’ text, off with the own text, white space only)', async () => {
    const { a, b, c } = await weeklySeries();
    await state().setItemNote(a, 'Gilt immer', { series: true });
    await state().setItemNote(b, 'Nur B');
    expect(await entriesOf(() => state().setItemNote(c, 'Gilt immer ', { series: true }))).toEqual({ ok: false, added: [] });
    expect(await entriesOf(() => state().setItemNote(b, ' Nur B'))).toEqual({ ok: false, added: [] });
    expect(await entriesOf(() => state().setItemNote(c, '', { series: false }))).toEqual({ ok: false, added: [] });
  });

  it('emptied: with „on“ the series’ note goes, with „off“ the own one – the week shows the series’ note again', async () => {
    const { sid, a, b, c } = await weeklySeries();
    await state().setItemNote(a, 'Gilt immer', { series: true });
    await state().setItemNote(b, 'Nur B');
    const off = await entriesOf(() => state().setItemNote(b, ''));
    expect(off).toEqual({ ok: true, added: [NOTE_CHANGED_LABEL] });
    expect(shown(sid, b)).toBe('Gilt immer');
    const on = await entriesOf(() => state().setItemNote(c, '', { series: true }));
    expect(on).toEqual({ ok: true, added: [SERIES_NOTE_LABEL] });
    expect(seriesNote(sid)).toBeUndefined();
    expect(await storedNote(sid)).toBeUndefined();
    expect([a, b, c].map((id) => shown(sid, id))).toEqual(['', '', '']);
    await state().undo();
    expect(seriesNote(sid)).toBe('Gilt immer');
  });
});

describe('setItemNote: the two answers of G24-E5, one undo entry each', () => {
  it('„Behalten“ (the default): the series follows, a week with its own note keeps it', async () => {
    const { sid, a, b, c } = await weeklySeries();
    await state().setItemNote(a, 'Gilt immer', { series: true });
    await state().setItemNote(b, 'Nur B');
    const r = await entriesOf(() => state().setItemNote(c, 'Neu für alle', { series: true }));
    expect(r).toEqual({ ok: true, added: [SERIES_NOTE_LABEL] });
    expect([a, b, c].map((id) => shown(sid, id))).toEqual(['Neu für alle', 'Nur B', 'Neu für alle']);
  });

  it('„Ersetzen“: the other weeks’ own notes go in the same entry; one undo brings them and the series’ note back', async () => {
    const { sid, a, b, c } = await weeklySeries();
    await state().setItemNote(a, 'Gilt immer', { series: true });
    await state().setItemNote(b, 'Nur B');
    const r = await entriesOf(() => state().setItemNote(c, 'Neu für alle', { series: true, others: 'replace' }));
    expect(r).toEqual({ ok: true, added: [SERIES_NOTE_LABEL] });
    expect([a, b, c].map((id) => shown(sid, id))).toEqual(['Neu für alle', 'Neu für alle', 'Neu für alle']);
    expect(await storedItemNote(b)).toBeUndefined();
    await state().undo();
    expect(state().items[b].note).toBe('Nur B');
    expect(seriesNote(sid)).toBe('Gilt immer');
    expect(await storedItemNote(b)).toBe('Nur B');
    expect(await storedNote(sid)).toBe('Gilt immer');
    // and redo once more
    await state().redo();
    expect([a, b, c].map((id) => shown(sid, id))).toEqual(['Neu für alle', 'Neu für alle', 'Neu für alle']);
  });
});

describe('setItemNote outside a series', () => {
  it('an ordinary item: „on“ has no series to write – its own note, as before', async () => {
    await weeklySeries();
    const columnId = state().columns[0].id;
    const plain = await state().createItem({ title: 'Post', columnId, week: WEEK });
    const r = await entriesOf(() => state().setItemNote(plain.id, 'Briefmarken', { series: true }));
    expect(r).toEqual({ ok: true, added: [NOTE_CHANGED_LABEL] });
    expect(state().items[plain.id].note).toBe('Briefmarken');
  });
});
