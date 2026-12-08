// r13-u12 (U12 requirements 1, 2, 4 and 5): the pure rules of the board's multiple choice – which cards a choosing click takes,
// when the bar shows, what Esc does, the texts of the question and the plans of the bar's actions (core/domain/multiSelect).

import { describe, expect, it } from 'vitest';

import { choiceMarked, chooseInto, chosenLabel, deletedManyLabel, deleteManyPrompt, deleteManyTitle, doneManyPlan, inBoardOrder, moveManyPlan, selectionBarShown, selectionEscape, toggleChosen } from '../../src/core/domain/multiSelect';
import type { Item } from '../../src/core/domain/types';

const item = (id: string, over: Partial<Item> = {}): Item => ({ id, title: id, columnId: 'c1', week: '2026-W41', sortKey: id, createdAt: 0, updatedAt: 0, ...over });
const byId = (...list: Item[]) => Object.fromEntries(list.map((i) => [i.id, i]));

describe('toggleChosen', () => {
  it('the first choosing click takes the card chosen alone along; a second one on a chosen card takes it out', () => {
    expect(toggleChosen([], 'b', 'a')).toEqual(['a', 'b']);
    expect(toggleChosen(['a', 'b'], 'a')).toEqual(['b']);
    expect(toggleChosen(['b'], 'c', 'x')).toEqual(['b', 'c']);
  });
  it('on the card chosen alone it takes that one out; without any it chooses the card', () => {
    expect(toggleChosen([], 'a', 'a')).toEqual([]);
    expect(toggleChosen([], 'a')).toEqual(['a']);
  });
});

// r14-ma1 (E52, E53; Robin N283, N217-1)
describe('the strong left edge and „Auswählen“ in the element’s menu', () => {
  it('in the mode from the first chosen card, with the mouse from the second – one chosen alone keeps the ring only', () => {
    expect(choiceMarked(1, false)).toBe(false);
    expect(choiceMarked(2, false)).toBe(true);
    expect(choiceMarked(1, true)).toBe(true);
    expect(choiceMarked(0, true)).toBe(false);
  });
  it('„Auswählen“ is a Strg-click: the card chosen alone so far comes along, a chosen one goes out', () => {
    expect(chooseInto([], 'b', 'a')).toEqual(['a', 'b']);
    expect(chooseInto(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
    expect(chooseInto(['a', 'b'], 'a')).toEqual(['b']);
  });
  it('„Auswählen“ on the card chosen alone starts the choice with it (the click would take it out)', () => {
    expect(chooseInto([], 'a', 'a')).toEqual(['a']);
    expect(toggleChosen([], 'a', 'a')).toEqual([]);
  });
});

describe('bar and Esc', () => {
  it('the bar from two chosen, in the mode from its start', () => {
    expect(selectionBarShown(1, false)).toBe(false);
    expect(selectionBarShown(2, false)).toBe(true);
    expect(selectionBarShown(0, true)).toBe(true);
  });
  it('Esc: first the choice, then the mode', () => {
    expect(selectionEscape(2, true)).toBe('clear');
    expect(selectionEscape(0, true)).toBe('end');
    expect(selectionEscape(0, false)).toBeUndefined();
  });
  it('texts', () => {
    expect(chosenLabel(3)).toBe('3 ausgewählt');
    expect(deleteManyTitle(3)).toBe('3 Elemente löschen?');
    expect(deletedManyLabel(1)).toBe('Element gelöscht');
    expect(deletedManyLabel(4)).toBe('4 Elemente gelöscht');
    expect(deleteManyPrompt(0, 0, 0)).toBe('Lässt sich danach rückgängig machen.');
    expect(deleteManyPrompt(2, 1, 1)).toBe('2 Dokumente bleiben unter „Markdown“. 1 Pinnwand-Karte geht mit. Die Routine nur in dieser Woche.');
  });
});

describe('plans', () => {
  const opts = { now: 5, sourceOf: () => undefined, pointLocked: (it: Item) => it.recurrenceId === 'pts', eventsOnly: 'E', pointsOnly: 'P' };

  it('board order: week, then the cell order – whatever order they were chosen in', () => {
    const items = byId(item('b', { sortKey: 'b' }), item('a', { sortKey: 'a' }), item('z', { week: '2026-W40', sortKey: 'z' }));
    expect(inBoardOrder(items, ['b', 'a', 'z', 'gone']).map((i) => i.id)).toEqual(['z', 'a', 'b']);
  });

  it('Erledigt: checks the open ones, leaves appointments and point routines, refuses when nothing is left', () => {
    const items = byId(item('a'), item('b', { doneAt: 1 }), item('e', { kind: 'event' }), item('r', { recurrenceId: 'pts' }));
    const plan = doneManyPlan(items, ['a', 'b', 'e', 'r'], opts);
    expect(plan).toMatchObject({ label: 'Erledigt', toast: 'Erledigt · 1 Termin bleibt · 1 Routine über ihre Punkte' });
    expect('patches' in plan && plan.patches.map((p) => p.itemId)).toEqual(['a']);
    expect(doneManyPlan(items, ['e'], opts)).toEqual({ none: 'E' });
    expect(doneManyPlan(items, ['e', 'r'], opts)).toEqual({ none: 'P' });
    expect(doneManyPlan(items, ['b'], opts)).toMatchObject({ label: 'Wieder offen' });
  });

  it('Verschieben: a week leaves point routines in their week; already there = nothing to do', () => {
    const items = byId(item('a'), item('b'), item('r', { recurrenceId: 'pts' }));
    const plan = moveManyPlan(items, ['a', 'b', 'r'], { kind: 'week', week: '2026-W43' }, { weekLocked: (it) => it.recurrenceId === 'pts', weekOnly: 'W' });
    expect(plan).toMatchObject({ label: '2 Elemente in KW 43 verschoben', toast: '2 Elemente in KW 43 verschoben · 1 Routine bleibt in ihrer Woche' });
    expect(moveManyPlan(items, ['r'], { kind: 'week', week: '2026-W43' }, { weekLocked: () => true, weekOnly: 'W' })).toEqual({ none: 'W' });
    expect(moveManyPlan(items, ['a', 'b'], { kind: 'column', columnId: 'c1' }, { weekLocked: () => false, weekOnly: 'W' })).toBeUndefined();
  });
});
