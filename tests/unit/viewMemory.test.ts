// Memory per view (r12fs/fs5, Robin N056 point 2, V284; Auftrag runde12-feinschliff Paket fs5 Anf. 1 and 11): parking and
// restoring for all four views, a jump replaces the target's memory, deleted items fall out, the columns edit mode only on the
// board, „nur Griffe“ only with its selection – and draftChanges (an unchanged draft over a changed item changes nothing, Z8) and
// followDrafts (r14-gf14: a typed field is never overwritten by a change of its item, Z-4).

import { describe, expect, it } from 'vitest';

import type { ViewKey } from '../../src/core/domain/types';
import { draftChanges, dropMissing, EMPTY_VIEW_MEMORY, followDrafts, handOver, type ViewMemory, type ViewState, viewStateFor } from '../../src/core/domain/viewMemory';

/** Walks through views like the topbar does: each step hands the live state over and returns what the stores then hold. */
function walk(steps: { to: ViewKey; set?: ViewState; select?: string }[], start: ViewKey = 'board'): { mem: ViewMemory; live: ViewState; restored: ViewState[] } {
  let mem: ViewMemory = { ...EMPTY_VIEW_MEMORY, shown: start };
  let live: ViewState = {};
  const restored: ViewState[] = [];
  for (const step of steps) {
    if (step.set) live = { ...live, ...step.set };
    const r = handOver(mem, step.to, live, step.select);
    mem = r.mem;
    live = r.restore;
    restored.push(r.restore);
  }
  return { mem, live, restored };
}

describe('handOver', () => {
  it('parks and restores the state of all four views', () => {
    const { restored, mem } = walk([
      { to: 'calendar', set: { itemId: 'a', columnsEdit: true } }, // board: card a, „Bearbeiten“ on
      { to: 'canvas', set: { itemId: 'b' } }, // calendar: block b
      { to: 'library' }, // pinboard: no item selection of its own (cards live in canvasUi)
      { to: 'board' },
      { to: 'calendar' },
      { to: 'canvas' },
      { to: 'library' },
    ]);
    // arriving in the calendar, the pinboard and the library for the first time: nothing of the board's
    expect(restored[0]).toEqual({});
    expect(restored[1]).toEqual({});
    expect(restored[2]).toEqual({});
    // back: every view as left
    expect(restored[3]).toEqual({ itemId: 'a', columnsEdit: true });
    expect(restored[4]).toEqual({ itemId: 'b' });
    expect(restored[5]).toEqual({});
    expect(restored[6]).toEqual({});
    expect(mem.shown).toBe('library');
    expect(mem.parked).toEqual({ board: { itemId: 'a', columnsEdit: true }, calendar: { itemId: 'b' } });
  });

  it('the shown view has no parked entry: its state lives in the stores alone', () => {
    const { mem } = walk([{ to: 'calendar', set: { itemId: 'a' } }, { to: 'board' }]);
    expect(mem.parked.board).toBeUndefined();
    expect(mem.parked.calendar).toBeUndefined();
  });

  it('V061: the target never gets the selection of the view left', () => {
    const r = handOver({ shown: 'board', parked: {} }, 'calendar', { itemId: 'a' });
    expect(r.restore.itemId).toBeUndefined();
    expect(r.mem.parked.board).toEqual({ itemId: 'a' });
  });

  it('a jump (select) replaces the memory of the target view and keeps the view left', () => {
    const mem: ViewMemory = { shown: 'library', parked: { board: { itemId: 'old', columnsEdit: true }, calendar: { itemId: 'c' } } };
    const r = handOver(mem, 'board', {}, 'new');
    expect(r.restore).toEqual({ itemId: 'new' });
    expect(r.mem.parked.board).toBeUndefined();
    expect(r.mem.parked.calendar).toEqual({ itemId: 'c' });
    expect(r.mem.shown).toBe('board');
  });

  it('to the view already shown: nothing parked, the live state stays (a jump replaces it)', () => {
    const mem: ViewMemory = { shown: 'board', parked: { calendar: { itemId: 'c' } } };
    expect(handOver(mem, 'board', { itemId: 'a', columnsEdit: true }).restore).toEqual({ itemId: 'a', columnsEdit: true });
    expect(handOver(mem, 'board', { itemId: 'a', columnsEdit: true }, 'b').restore).toEqual({ itemId: 'b' });
    expect(handOver(mem, 'board', { itemId: 'a' }).mem.parked).toEqual({ calendar: { itemId: 'c' } });
  });

  it('before the first scene (shown null) nothing is parked', () => {
    const r = handOver(EMPTY_VIEW_MEMORY, 'calendar', { itemId: 'a' });
    expect(r.mem).toEqual({ shown: 'calendar', parked: {} });
    expect(r.restore).toEqual({});
  });

  it('the columns edit mode belongs to the board alone', () => {
    // made on the board, it waits there; the calendar never switches it on
    const { restored } = walk([{ to: 'calendar', set: { columnsEdit: true } }, { to: 'board' }]);
    expect(restored[0]).toEqual({});
    expect(restored[1]).toEqual({ columnsEdit: true });
    // a stale flag from another view is not parked
    const r = handOver({ shown: 'calendar', parked: {} }, 'board', { columnsEdit: true });
    expect(r.mem.parked.calendar).toBeUndefined();
    expect(r.restore).toEqual({});
  });

  it('„nur Griffe“ is kept only together with its own selection', () => {
    const kept = handOver({ shown: 'calendar', parked: {} }, 'board', { itemId: 'b', handlesOnly: 'b' });
    expect(kept.mem.parked.calendar).toEqual({ itemId: 'b', handlesOnly: 'b' });
    const back = handOver(kept.mem, 'calendar', {});
    expect(back.restore).toEqual({ itemId: 'b', handlesOnly: 'b' });
    // handles of another item (or without selection) are not parked
    expect(handOver({ shown: 'calendar', parked: {} }, 'board', { itemId: 'b', handlesOnly: 'x' }).mem.parked.calendar).toEqual({ itemId: 'b' });
    expect(handOver({ shown: 'calendar', parked: {} }, 'board', { handlesOnly: 'x' }).mem.parked.calendar).toBeUndefined();
  });

  it('does not change the memory it was given', () => {
    const mem: ViewMemory = { shown: 'board', parked: { calendar: { itemId: 'c' } } };
    const copy = structuredClone(mem);
    handOver(mem, 'calendar', { itemId: 'a' });
    expect(mem).toEqual(copy);
  });
});

// r14-wo (Auftrag runde14-1.0.2-teil-a, Paket WO, requirements 2 and 3; Robin N224 question 10 „Ich würde es synken“, E5)
describe('handOver: the week in view goes along', () => {
  const at = (shown: ViewKey, week?: string): ViewMemory => (week === undefined ? { shown, parked: {} } : { shown, parked: {}, week });

  it('board on KW+3 → calendar on another week: the calendar is to show KW+3; the memory carries it', () => {
    const r = handOver(at('board'), 'calendar', {}, undefined, { shown: '2026-W50', target: '2026-W47' });
    expect(r.week).toBe('2026-W50');
    expect(r.mem.week).toBe('2026-W50');
  });

  it('the same week moves nothing – the target stays exactly as it was (GF4)', () => {
    const r = handOver(at('calendar'), 'board', {}, undefined, { shown: '2026-W45', target: '2026-W45' });
    expect(r.week).toBeUndefined();
    expect(r.mem.week).toBe('2026-W45');
  });

  it('pinboard, editor and day plan have no week: a way through them keeps the last one shown (requirement 3)', () => {
    let r = handOver(at('board'), 'canvas', {}, undefined, { shown: '2026-W50' });
    expect(r.week).toBeUndefined();
    expect(r.mem.week).toBe('2026-W50');
    // a week read in a view without one does not count
    r = handOver(r.mem, 'library', {}, undefined, { shown: '2026-W01' });
    r = handOver(r.mem, 'dayplan', {}, undefined, {});
    expect(r.mem.week).toBe('2026-W50');
    r = handOver(r.mem, 'calendar', {}, undefined, { target: '2026-W47' });
    expect(r.week).toBe('2026-W50');
  });

  it('a target not mounted yet (no week of its own) is to show the carried week – it starts there', () => {
    expect(handOver(at('calendar'), 'board', {}, undefined, { shown: '2026-W45' }).week).toBe('2026-W45');
  });

  it('at the start nothing is carried: every view shows the current week as before; nothing without a switch', () => {
    expect(handOver(at('canvas'), 'calendar', {}, undefined, { target: '2026-W47' }).week).toBeUndefined();
    expect(handOver({ shown: null, parked: {} }, 'board', {}, undefined, { target: '2026-W47' }).week).toBeUndefined();
    const same = handOver(at('board', '2026-W40'), 'board', {}, undefined, { shown: '2026-W50', target: '2026-W50' });
    expect(same.week).toBeUndefined();
    expect(same.mem.week).toBe('2026-W40');
  });

  it('a board that cannot tell its week yet carries the week before on', () => {
    const r = handOver(at('board', '2026-W44'), 'calendar', {}, undefined, { target: '2026-W47' });
    expect(r.mem.week).toBe('2026-W44');
    expect(r.week).toBe('2026-W44');
  });

  it('a jump to an item shows no week (the item brings its place) but carries the week of the view left', () => {
    const r = handOver(at('calendar'), 'board', {}, 'item-1', { shown: '2026-W50', target: '2026-W47' });
    expect(r.week).toBeUndefined();
    expect(r.restore).toEqual({ itemId: 'item-1' });
    expect(r.mem.week).toBe('2026-W50');
  });

  it('selection, details and edit mode per view stay as before (fs5, requirement 4)', () => {
    const r = handOver({ shown: 'board', parked: { calendar: { itemId: 'c' } } }, 'calendar', { itemId: 'a', columnsEdit: true }, undefined, { shown: '2026-W50', target: '2026-W47' });
    expect(r.restore).toEqual({ itemId: 'c' });
    expect(r.mem.parked).toEqual({ board: { itemId: 'a', columnsEdit: true } });
  });

  it('dropMissing keeps the carried week', () => {
    const mem: ViewMemory = { shown: 'library', parked: { board: { itemId: 'gone' } }, week: '2026-W50' };
    expect(dropMissing(mem, () => false).week).toBe('2026-W50');
  });
});

describe('dropMissing', () => {
  it('a deleted item falls out of the memory, the edit mode stays', () => {
    const mem: ViewMemory = { shown: 'library', parked: { board: { itemId: 'gone', columnsEdit: true }, calendar: { itemId: 'gone', handlesOnly: 'gone' }, canvas: {} } };
    const out = dropMissing(mem, (id) => id !== 'gone');
    expect(out.parked).toEqual({ board: { columnsEdit: true }, canvas: {} });
    expect(out.shown).toBe('library');
    // back on the board: no selection, „Bearbeiten“ still on
    expect(handOver(out, 'board', {}).restore).toEqual({ columnsEdit: true });
  });

  it('returns the same memory when everything still exists', () => {
    const mem: ViewMemory = { shown: 'board', parked: { calendar: { itemId: 'c' } } };
    expect(dropMissing(mem, () => true)).toBe(mem);
  });
});

describe('viewStateFor', () => {
  it('keeps only what the view may hold', () => {
    expect(viewStateFor('calendar', { itemId: 'a', columnsEdit: true, handlesOnly: 'a' })).toEqual({ itemId: 'a', handlesOnly: 'a' });
    expect(viewStateFor('board', { columnsEdit: false })).toEqual({});
  });
});

describe('draftChanges', () => {
  const base = { title: 'Laufen', note: '', start: '09:00', end: '10:00' };

  it('an unchanged draft changes nothing, even when the item changed meanwhile (Z8)', () => {
    // the item got the title „Joggen“ in the other view; the frozen draft still holds its base
    expect(draftChanges(base, { ...base })).toEqual({});
  });

  it('returns only the fields the user changed', () => {
    expect(draftChanges(base, { ...base, title: 'Laufen 5 km' })).toEqual({ title: 'Laufen 5 km' });
    expect(draftChanges(base, { ...base, note: 'Park' })).toEqual({ note: 'Park' });
  });

  it('start and end come together', () => {
    expect(draftChanges(base, { ...base, end: '10:30' })).toEqual({ start: '09:00', end: '10:30' });
    expect(draftChanges(base, { ...base, start: '', end: '' })).toEqual({ start: '', end: '' });
  });
});

// r14-gf14 (GF14 requirement 2, Systemanalyse Z-4): a change of the item never overwrites what the user typed
describe('followDrafts', () => {
  const base = { title: 'Laufen', note: 'Park', start: '09:00', end: '10:00' };

  it('untouched fields follow the stock, the base is the stock now', () => {
    const next = { title: 'Joggen', note: 'Wald', start: '11:00', end: '12:00' };
    expect(followDrafts(base, { ...base }, next)).toEqual({ draft: next, base: next, kept: [] });
  });

  it('a typed title stays when another device changes the title (Z-4)', () => {
    const r = followDrafts(base, { ...base, title: 'Laufen 5 km' }, { ...base, title: 'Joggen' });
    expect(r.draft.title).toBe('Laufen 5 km');
    expect(r.kept).toEqual(['title']);
    // leaving the details saves it: against the new base it is still a change
    expect(draftChanges(r.base, r.draft)).toEqual({ title: 'Laufen 5 km' });
  });

  it('only the touched field stays, the others follow', () => {
    const next = { title: 'Joggen', note: 'Wald', start: '11:00', end: '12:00' };
    const r = followDrafts(base, { ...base, note: 'Park, dann See' }, next);
    expect(r.draft).toEqual({ ...next, note: 'Park, dann See' });
    expect(r.kept).toEqual(['note']);
  });

  it('start and end are one edit: a typed start keeps the end as it was typed against', () => {
    const r = followDrafts(base, { ...base, start: '09:30' }, { ...base, start: '14:00', end: '15:00' });
    expect(r.draft).toEqual({ ...base, start: '09:30', end: '10:00' });
    expect(r.kept).toEqual(['start', 'end']);
  });

  it('a draft the store now holds is untouched – its own save came back, also with white space the save removed', () => {
    const own = followDrafts(base, { ...base, title: '  Laufen   5 km ', note: 'Park ' }, { ...base, title: 'Laufen 5 km', note: 'Park' });
    expect(own.kept).toEqual([]);
    expect(own.draft).toEqual({ ...base, title: 'Laufen 5 km', note: 'Park' });
    const time = followDrafts(base, { ...base, start: '09:30', end: '10:30' }, { ...base, start: '09:30', end: '10:30' });
    expect(time.kept).toEqual([]);
  });

  // R14-GF14-B1: only „Von“ saved, the app set the end itself – the own save came back, „Bis“ follows (before, the pair was kept:
  // „Bis“ showed the old end, and leaving it was refused as „Das Ende muss mindestens 15 Minuten nach dem Start liegen“)
  it('only Von typed and saved, the app moved the end: the clock time came back, Bis follows', () => {
    const later = followDrafts(base, { ...base, start: '14:30' }, { ...base, start: '14:30', end: '15:30' });
    expect(later).toEqual({ draft: { ...base, start: '14:30', end: '15:30' }, base: { ...base, start: '14:30', end: '15:30' }, kept: [] });
    // a day without a clock time: only „Von“ typed, the end comes from the item's duration
    const none = { ...base, start: '', end: '' };
    const first = followDrafts(none, { ...none, start: '14:30' }, { ...none, start: '14:30', end: '15:00' });
    expect(first.draft).toEqual({ ...none, start: '14:30', end: '15:00' });
    expect(first.kept).toEqual([]);
  });

  it('a typed end the store does not hold keeps the pair, even when the start matches', () => {
    const r = followDrafts(base, { ...base, start: '14:30', end: '16:00' }, { ...base, start: '14:30', end: '17:00' });
    expect(r.draft).toEqual({ ...base, start: '14:30', end: '16:00' });
    expect(r.kept).toEqual(['start', 'end']);
  });

  it('white space alone is no change of the title or the note', () => {
    const r = followDrafts(base, { ...base, title: 'Laufen ', note: ' Park' }, { ...base, title: 'Joggen', note: 'Wald' });
    expect(r.draft.title).toBe('Joggen');
    expect(r.draft.note).toBe('Wald');
    expect(r.kept).toEqual([]);
  });
});
