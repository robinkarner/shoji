// r14-w1 (Auftrag runde14-1.1-web-betrieb W1-2, W1-4, Anforderung 8): the pure functions of the field-wise writes – a change lays
// only its fields on the stored row (another tab's fields stay), an undo or redo (guarded) only the fields still as the entry left
// them; the settings key by key.

import { describe, expect, it } from 'vitest';

import { DEFAULT_SETTINGS, type Settings } from '../../src/core/domain/types';
import { mergeSettings, settingsToStore } from '../../src/core/store/repository';
import { basesOf, byId, guardedMemoryRows, guardedPatch, guardedSettingsPatch, guardSkips, mergeRow, parentsWithForeignChildren, removableIds, rowToStore, sameRow, sameValue } from '../../src/core/store/rowMerge';

interface Row {
  id: string;
  title?: string;
  done?: boolean;
  week?: string;
  tags?: string[];
  updatedAt: number;
}

const base: Row = { id: 'a', title: 'Alt', done: false, week: '2026-W50', updatedAt: 1 };

describe('sameValue / sameRow', () => {
  it('compares deep, an absent field like null', () => {
    expect(sameValue({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(sameValue({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
    expect(sameValue(undefined, null)).toBe(true);
    expect(sameValue({ a: 1, b: null }, { a: 1 })).toBe(true);
    expect(sameValue(0, null)).toBe(false);
    expect(sameValue([1], { 0: 1 })).toBe(false);
  });

  it('sameRow leaves the revision out', () => {
    expect(sameRow({ ...base, updatedAt: 9 }, base)).toBe(true);
    expect(sameRow({ ...base, title: 'x' }, base)).toBe(false);
  });
});

describe('mergeRow', () => {
  it('lays only the changed fields on the stored row (the other tab’s field stays)', () => {
    const stored: Row = { ...base, done: true, updatedAt: 5 }; // the other tab ticked it
    const row: Row = { ...base, title: 'Neu', updatedAt: 6 }; // this tab renamed it from the old memory
    expect(mergeRow(stored, base, row)).toEqual({ ...base, title: 'Neu', done: true, updatedAt: 6 });
  });

  it('the later write wins on the same field; the revision is the written row’s (an undo’s goes back, as before W1)', () => {
    const stored: Row = { ...base, title: 'Von B', updatedAt: 7 };
    expect(mergeRow(stored, base, { ...base, title: 'Von A', updatedAt: 9 })).toEqual({ ...base, title: 'Von A', updatedAt: 9 });
    expect(mergeRow(stored, base, { ...base, title: 'Von A', updatedAt: 2 })?.updatedAt).toBe(2);
  });

  it('nothing to write when no field changes the stored row', () => {
    expect(mergeRow(base, base, { ...base, updatedAt: 4 })).toBeUndefined();
    const stored: Row = { ...base, title: 'Neu' };
    expect(mergeRow(stored, base, { ...base, title: 'Neu', updatedAt: 4 })).toBeUndefined();
  });

  it('a removed field is removed, an array compared deep', () => {
    const row: Row = { id: 'a', title: 'Alt', done: false, updatedAt: 2 }; // week removed
    expect(mergeRow(base, base, row)).toEqual({ id: 'a', title: 'Alt', done: false, updatedAt: 2 });
    const tagged: Row = { ...base, tags: ['x'] };
    expect(mergeRow(tagged, tagged, { ...tagged, tags: ['x'] })).toBeUndefined();
    expect(mergeRow(tagged, tagged, { ...tagged, tags: ['x', 'y'] })?.tags).toEqual(['x', 'y']);
  });

  it('guarded: a field only while the stored value is still the base’s', () => {
    const stored: Row = { ...base, title: 'Von B', updatedAt: 6 };
    // undo of this tab: title and done back – the title was changed by the other tab since and stays
    const row: Row = { ...base, title: 'Uralt', done: true, updatedAt: 8 };
    expect(mergeRow(stored, base, row, true)).toEqual({ ...base, title: 'Von B', done: true, updatedAt: 8 });
    expect(mergeRow(stored, base, { ...base, title: 'Uralt', updatedAt: 8 }, true)).toBeUndefined();
  });
});

describe('rowToStore', () => {
  it('with a base: merged; the row gone – nothing (the other tab removed it)', () => {
    const stored: Row = { ...base, done: true };
    expect(rowToStore(stored, base, { ...base, title: 'Neu' }, false)).toEqual({ write: { ...base, title: 'Neu', done: true }, stored: { ...base, title: 'Neu', done: true } });
    expect(rowToStore(undefined, base, { ...base, title: 'Neu' }, false)).toEqual({});
    expect(rowToStore(base, base, { ...base }, false)).toEqual({ write: undefined, stored: base });
  });

  it('without a base a new row: whole; guarded only while none is stored', () => {
    const row: Row = { ...base, title: 'Neu' };
    expect(rowToStore(undefined, undefined, row, false)).toEqual({ write: row, stored: row });
    expect(rowToStore(base, undefined, row, false)).toEqual({ write: row, stored: row });
    expect(rowToStore(undefined, undefined, row, true)).toEqual({ write: row, stored: row });
    // R14-W1-B4: the guard left the stored row – skipped
    expect(rowToStore(base, undefined, row, true)).toEqual({ stored: base, skipped: true });
    expect(rowToStore(row, undefined, row, true)).toEqual({ stored: row });
  });
});

describe('guardedPatch', () => {
  it('keeps the fields still at `before`, drops the others', () => {
    const stored = { ...base, title: 'Von B', done: true, updatedAt: 6 };
    const g = guardedPatch(stored, { title: 'Neu', done: true, updatedAt: 3 }, { title: 'Alt', done: false, updatedAt: 9 });
    expect(g).toEqual({ after: { done: false, updatedAt: 9 }, dropped: true });
  });

  it('all fields kept – nothing dropped; no field – no revision', () => {
    expect(guardedPatch(base, { title: 'Alt' }, { title: 'Neu', updatedAt: 4 })).toEqual({ after: { title: 'Neu', updatedAt: 4 }, dropped: false });
    expect(guardedPatch(base, { title: 'X' }, { title: 'Neu', updatedAt: 4 })).toEqual({ after: {}, dropped: true });
  });

  it('an absent field and null alike (the undo log stores undefined as null)', () => {
    const stored: Row = { id: 'a', updatedAt: 1 };
    expect(guardedPatch(stored, { week: null as unknown as string }, { week: '2026-W51' }).after).toEqual({ week: '2026-W51' });
  });
});

describe('basesOf', () => {
  it('the rows before of section edits (a new row has none)', () => {
    expect(basesOf([{ before: base }, { before: null }])).toEqual([base]);
    expect(basesOf(undefined)).toEqual([]);
  });
});

describe('settingsToStore', () => {
  const stored = (patch: Partial<Settings>) => JSON.stringify({ ...DEFAULT_SETTINGS, ...patch });

  it('only the keys this change made, on the stored settings (another tab’s key stays)', () => {
    const before: Settings = { ...DEFAULT_SETTINGS };
    const next: Settings = { ...before, theme: 'deep' };
    const raw = stored({ hideDone: !DEFAULT_SETTINGS.hideDone }); // the other tab changed hideDone
    const out = settingsToStore(raw, before, next);
    expect(out?.hideDone).toBe(!DEFAULT_SETTINGS.hideDone);
    expect(out?.theme).toBe('deep');
  });

  it('nothing to write when the change is stored already or none', () => {
    const before: Settings = { ...DEFAULT_SETTINGS };
    expect(settingsToStore(stored({}), before, { ...before })).toBeUndefined();
    const next = { ...before, hideDone: !before.hideDone };
    expect(settingsToStore(stored({ hideDone: next.hideDone }), before, next)).toBeUndefined();
  });

  it('keeps keys of a later version and fills the defaults of a missing row', () => {
    const before: Settings = { ...DEFAULT_SETTINGS };
    const next = { ...before, hideDone: !before.hideDone };
    const out = settingsToStore(JSON.stringify({ futureKey: 42 }), before, next);
    expect(out?.futureKey).toBe(42);
    expect(mergeSettings(out)).toEqual(next);
    expect(mergeSettings(settingsToStore(undefined, before, next))).toEqual(next);
  });

  it('guarded: a key only while the stored value is still the entry’s', () => {
    // undo of „Thema dunkel“ in this tab: back to 'auto' – unless the other tab chose the light one since
    const before: Settings = { ...DEFAULT_SETTINGS, theme: 'deep' };
    const next: Settings = { ...before, theme: 'auto' };
    expect(settingsToStore(stored({ theme: 'lite' }), before, next, true)).toBeUndefined();
    expect(settingsToStore(stored({ theme: 'deep' }), before, next, true)?.theme).toBe('auto');
  });
});

describe('guardSkips (R14-W1-B4)', () => {
  it('a field the undo would change that another tab set otherwise since – skipped; at the base or the target – not', () => {
    const stored: Row = { ...base, title: 'Von A' };
    expect(guardSkips(stored, base, { ...base, title: 'Undo' })).toBe(true);
    expect(guardSkips(stored, base, { ...base, title: 'Von A' })).toBe(false);
    expect(guardSkips(base, base, { ...base, title: 'Undo' })).toBe(false);
    // only the fields the undo changes count, the revision never
    expect(guardSkips({ ...stored, updatedAt: 9 }, base, { ...base, done: true })).toBe(false);
  });

  it('a guarded row with a base: `skipped` when the guard left a field, or the row is gone', () => {
    expect(rowToStore({ ...base, title: 'Von A' }, base, { ...base, title: 'Undo' }, true).skipped).toBe(true);
    expect(rowToStore(undefined, base, { ...base, title: 'Undo' }, true)).toEqual({ skipped: true });
    expect(rowToStore({ ...base, done: true }, base, { ...base, title: 'Undo' }, true).skipped).toBeUndefined();
    expect(rowToStore({ ...base, title: 'Von A' }, base, { ...base, title: 'Undo' }, false).skipped).toBeUndefined();
  });
});

describe('WN1 (RV-W1-2, RV-W1-6): guarded removals and memory of an undo', () => {
  it('removableIds: a row goes while it is stored as its guard (revision aside), without a guard, or stored no more – else it stays', () => {
    const guard = byId([base, { ...base, id: 'b' }, { ...base, id: 'c' }]);
    const stored = byId([{ ...base, updatedAt: 9 }, { ...base, id: 'b', title: 'Von A' }, { ...base, id: 'd' }]);
    expect(removableIds(['a', 'b', 'c', 'd'], guard, stored)).toEqual({ remove: ['a', 'c', 'd'], kept: ['b'] });
    // absent and null alike (the undo log stores an absent field as null)
    expect(removableIds(['a'], byId([{ ...base, tags: null as unknown as string[] }]), byId([base])).kept).toEqual([]);
  });

  it('guardedMemoryRows: put field by field where memory shows the base, removed only while memory shows it as its base', () => {
    const memory = byId([{ ...base, done: true, updatedAt: 3 }, { ...base, id: 'b', title: 'Von A' }, { ...base, id: 'c' }]);
    const out = guardedMemoryRows(memory, [{ ...base, title: 'Undo', updatedAt: 5 }, { ...base, id: 'e', title: 'Neu', updatedAt: 5 }], byId([base, { ...base, id: 'b' }, { ...base, id: 'c' }]), ['b', 'c', 'x']);
    // 'a': the undo's title on memory's row (its tick, another tab's, stays); 'e': new (no base, none in memory)
    expect(out.put).toEqual([{ ...base, title: 'Undo', done: true, updatedAt: 5 }, { ...base, id: 'e', title: 'Neu', updatedAt: 5 }]);
    // 'b' changed by another tab stays; 'x' is not in memory
    expect(out.remove).toEqual(['c']);
    // a row with a base that memory no longer holds: nothing (as rowToStore on the stored rows)
    expect(guardedMemoryRows(new Map(), [{ ...base, title: 'Undo' }], byId([base])).put).toEqual([]);
    // R14-WN1-B3: `skipped` – a field or a removal another tab's change kept; nothing kept, nothing skipped
    expect(out.skipped).toBe(true);
    expect(guardedMemoryRows(byId([base]), [{ ...base, title: 'Undo' }], byId([base])).skipped).toBe(false);
  });
});

describe('Nachbesserung WN1 (R14-WN1-B2, B4): children of a removal, settings in memory', () => {
  it('parentsWithForeignChildren: a parent with a child that is not the set’s own', () => {
    const children = [
      { parent: 'cv1', key: 'card:k1' },
      { parent: 'cv1', key: 'edge:e1' },
      { parent: 'cv2', key: 'card:k2' },
      { parent: 'cv2', key: 'card:k9' },
    ];
    expect([...parentsWithForeignChildren(children, new Set(['card:k1', 'edge:e1', 'card:k2']))]).toEqual(['cv2']);
    expect(parentsWithForeignChildren([], new Set()).size).toBe(0);
  });

  it('guardedSettingsPatch: a key only while memory shows it as the entry left it; one another tab changed stays (skipped)', () => {
    const current = { a: 1, b: 'von A', c: [1, 2], d: true };
    const out = guardedSettingsPatch(current, { a: 1, b: 'alt', c: [1, 2], d: true }, { a: 2, b: 'undo', c: [1], d: true });
    expect(out).toEqual({ patch: { a: 2, c: [1] }, skipped: true });
    // memory already shows the target: not skipped (nothing lost)
    expect(guardedSettingsPatch({ b: 'undo' }, { b: 'alt' }, { b: 'undo' })).toEqual({ patch: {}, skipped: false });
  });
});
