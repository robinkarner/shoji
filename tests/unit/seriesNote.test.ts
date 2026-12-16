// r13-g24 (Auftrag runde13-los-m Paket G24; G24-E1, E3, E5, E6, requirement 4): the core of a series' short note – the rows of
// „Für alle Wochen“ (the text on the first section, the item's own note goes, „Ersetzen“ the other weeks' own notes, unchanged =
// nothing), the count of the question, weekPlan's „touched“ unchanged by a series' note, and the first section that keeps the
// series' note on every way that rewrites it (a later start of the whole series; „Ab hier“; „Ab hier beenden“ never removes it).
// Dates: 2026-10-09 („today“) is a Friday in 2026-W41.

import { describe, expect, it } from 'vitest';

import { seriesNoteOf, shownNote } from '../../src/core/domain/shortNote';
import type { Item, Recurrence } from '../../src/core/domain/types';
import { editSeries } from '../../src/core/recurrence/editSeries';
import { endFromRows } from '../../src/core/recurrence/exceptions';
import { weekItemId } from '../../src/core/recurrence/ids';
import { ownNoteWeeks, seriesNoteRows, withSeriesNote } from '../../src/core/recurrence/seriesNote';
import { resumeSeries, splitSeries } from '../../src/core/recurrence/splitSeries';
import { weekPlan } from '../../src/core/recurrence/weekPlan';

const T = Date.UTC(2026, 9, 9, 10, 0, 0);
const TODAY = '2026-10-09';

const sec = (over: Partial<Recurrence> = {}): Recurrence => ({ id: 's1', seriesId: 's1', title: 'Laufen', columnId: 'c1', unit: 'day', every: 1, from: '2026-10-05', createdAt: T, updatedAt: T, ...over });
const weekItem = (week: string, over: Partial<Item> = {}): Item => ({ id: weekItemId('s1', week), title: 'Laufen', columnId: 'c1', week, sortKey: 'a0', recurrenceId: 's1', createdAt: T, updatedAt: T, ...over });

describe('„Für alle Wochen“ (G24-E3, E5)', () => {
  const a = weekItem('2026-W41');
  const b = weekItem('2026-W42', { note: 'Nur B' });
  const c = weekItem('2026-W43');
  const own = [a, b, c];

  it('on: the text becomes the series’ note on the first section, the item’s own note goes, the others keep theirs („Behalten“)', () => {
    const r = seriesNoteRows(sec(), [{ ...a, note: 'eigen' }, b, c], a.id, 'Gilt immer', 'keep', T + 1)!;
    expect(r.section).toMatchObject({ id: 's1', note: 'Gilt immer', updatedAt: T + 1 });
    expect(r.patches).toEqual([{ itemId: a.id, before: { note: 'eigen' }, after: { note: undefined } }]);
  });

  it('„Ersetzen“ removes the other weeks’ own notes in the same rows; white space alone is no note and stays', () => {
    const blank = weekItem('2026-W44', { note: '  ' });
    const r = seriesNoteRows(sec(), [...own, blank], c.id, 'Neu', 'replace', T + 1)!;
    expect(r.section?.note).toBe('Neu');
    expect(r.patches).toEqual([{ itemId: b.id, before: { note: 'Nur B' }, after: { note: undefined } }]);
  });

  it('unchanged: nothing (no section, no patch)', () => {
    expect(seriesNoteRows(sec({ note: 'Gilt immer' }), own, a.id, 'Gilt immer', 'keep', T + 1)).toBeUndefined();
    expect(seriesNoteRows(sec({ note: 'Gilt immer' }), own, a.id, '  Gilt immer ', 'keep', T + 1)).toBeUndefined();
    expect(withSeriesNote(sec(), '', T)).toBeUndefined();
  });

  it('emptied with „on“: the series’ note goes (no key left), a week with its own note keeps it', () => {
    const r = seriesNoteRows(sec({ note: 'Gilt immer' }), own, c.id, '', 'keep', T + 1)!;
    expect(r.section).toBeDefined();
    expect('note' in (r.section as Recurrence)).toBe(false);
    expect(r.patches).toEqual([]);
  });

  it('another series’ items and an item of no series are never touched', () => {
    const stranger = { ...weekItem('2026-W42', { note: 'fremd' }), id: 'x', recurrenceId: 's9' };
    const plain: Item = { id: 'p', title: 'P', columnId: 'c1', week: '2026-W42', sortKey: 'a1', note: 'p', createdAt: T, updatedAt: T };
    const r = seriesNoteRows(sec(), [...own, stranger, plain], a.id, 'N', 'replace', T + 1)!;
    expect(r.patches.map((p) => p.itemId)).toEqual([b.id]);
  });

  it('the question counts the other weeks with a note of their own (G24-E5)', () => {
    expect(ownNoteWeeks(own, a.id)).toBe(1);
    expect(ownNoteWeeks(own, b.id)).toBe(0);
    expect(ownNoteWeeks([...own, weekItem('2026-W44', { note: 'x' }), weekItem('2026-W45', { note: ' ' })], a.id)).toBe(2);
  });
});

describe('weekPlan: a series’ note touches no week item (G24-E6)', () => {
  // weekly on Fridays, ended before 2026-W41: the item of W41 is kept only when it is touched
  const ended = (over: Partial<Recurrence> = {}) => sec({ unit: 'week', weekdays: [5], from: '2026-09-04', until: '2026-10-02', ...over });
  const late = (over: Partial<Item> = {}) => weekItem('2026-W41', { date: TODAY, ...over });
  const plan = (sections: Recurrence[], items: Item[]) => weekPlan({ seriesId: 's1', sections, days: [] }, items, TODAY, { now: T });

  it('an untouched week item after the end goes – also when the series has a note', () => {
    expect(plan([ended()], [late()]).deleteItemIds).toEqual([late().id]);
    expect(plan([ended({ note: 'Gilt immer' })], [late()]).deleteItemIds).toEqual([late().id]);
  });

  it('its own note keeps it, as before', () => {
    expect(plan([ended({ note: 'Gilt immer' })], [late({ note: 'eigen' })]).deleteItemIds).toEqual([]);
    expect(plan([ended()], [late({ note: 'eigen' })]).deleteItemIds).toEqual([]);
  });
});

describe('the first section keeps the series’ note (G24-E1, requirement 4)', () => {
  it('a later start of the whole series past its first section: the first takes the governing rule but keeps its own note', () => {
    const two = [sec({ from: '2026-09-14', until: '2026-10-08', note: 'Gilt immer' }), sec({ id: 's1~2026-10-09', from: TODAY, every: 2, note: 'alte Kopie' })];
    const r = editSeries(two, 'whole', TODAY, { change: {}, start: '2026-10-20' }, T + 1)!;
    expect(r.remove).toEqual(['s1~2026-10-09']);
    expect(r.put).toHaveLength(1);
    expect(r.put[0]).toMatchObject({ id: 's1', from: '2026-10-20', every: 2, note: 'Gilt immer' });
    expect(seriesNoteOf(r.put, 's1')).toBe('Gilt immer');
    // without a note on the first section, a later section's copy does not move up
    const none = editSeries([{ ...two[0], note: undefined }, two[1]], 'whole', TODAY, { change: {}, start: '2026-10-20' }, T + 1)!;
    expect('note' in none.put[0]).toBe(false);
  });

  it('„Ab hier“ splits behind the first section: the series’ note stays readable there only', () => {
    const rows = splitSeries([sec({ note: 'Gilt immer' })], '2026-10-14', { now: T + 1, change: { every: 2 } })!;
    expect(rows.map((s) => s.id)).toEqual(['s1', 's1~2026-10-14']);
    expect(seriesNoteOf(rows, 's1')).toBe('Gilt immer');
    // R13-G24-B2: the new section carries no copy (one stored source); its week item shows the series' note
    expect('note' in rows[1]).toBe(false);
    expect(shownNote({ note: undefined }, seriesNoteOf(rows, 's1'))).toBe('Gilt immer');
  });

  it('R13-G24-B2: pausing with a resume day and resuming make new sections without the note; the first keeps it', () => {
    const paused = splitSeries([sec({ note: 'Gilt immer' })], '2026-10-14', { now: T + 1, pause: { resumeOn: '2026-10-20' } })!;
    expect(paused.map((s) => s.id)).toEqual(['s1', 's1~2026-10-20']);
    expect(paused[0].note).toBe('Gilt immer');
    expect('note' in paused[1]).toBe(false);
    const open = splitSeries([sec({ note: 'Gilt immer' })], '2026-10-14', { now: T + 1, pause: {} })!;
    expect(open.map((s) => [s.id, s.note])).toEqual([['s1', 'Gilt immer']]);
    const resumed = resumeSeries(open, '2026-10-22', T + 2)!;
    expect(resumed).toHaveLength(1);
    expect(resumed[0].id).not.toBe('s1');
    expect('note' in resumed[0]).toBe(false);
    expect(seriesNoteOf([...open, ...resumed], 's1')).toBe('Gilt immer');
  });

  it('„Ab hier beenden“ never removes the first section alone (no such way: from its first day there is nothing to keep)', () => {
    const two = [sec({ from: '2026-09-14', until: '2026-10-08', note: 'Gilt immer' }), sec({ id: 's1~2026-10-09', from: TODAY, every: 2 })];
    expect(endFromRows(two, '2026-09-14', T + 1)).toBeUndefined();
    expect(endFromRows(two, '2026-09-01', T + 1)).toBeUndefined();
    const later = endFromRows(two, '2026-09-20', T + 1)!;
    expect(later.remove).toEqual(['s1~2026-10-09']);
    expect(later.put.map((s) => [s.id, s.note])).toEqual([['s1', 'Gilt immer']]);
  });
});
