// The double action of each view (r12c/p15a Anf. 3): the second-tap guard runs the action of the visible view – board and
// calendar edit the title as built, a view without an action (pinboard until 17b) gets nothing.

import { describe, expect, it, vi } from 'vitest';

import { noteActiveView } from '../../src/ui/app/views';
import { runSecondTapAction, setSecondTapAction } from '../../src/ui/common/secondTapAction';

describe('runSecondTapAction', () => {
  it('runs the action of the visible view with the first-tapped id', () => {
    const board = vi.fn();
    const calendar = vi.fn();
    setSecondTapAction('board', board);
    setSecondTapAction('calendar', calendar);
    noteActiveView('calendar');
    expect(runSecondTapAction('it-1')).toBe(true);
    expect(calendar).toHaveBeenCalledWith('it-1');
    expect(board).not.toHaveBeenCalled();
    noteActiveView('board');
    expect(runSecondTapAction('it-2')).toBe(true);
    expect(board).toHaveBeenCalledWith('it-2');
    // r13-u1: the guard hands the second press's point along (a pinboard note takes the caret there)
    expect(runSecondTapAction('it-3', { x: 10, y: 20 })).toBe(true);
    expect(board).toHaveBeenLastCalledWith('it-3', { x: 10, y: 20 });
  });

  it('a view without an action (or after it was removed) does nothing', () => {
    noteActiveView('canvas');
    expect(runSecondTapAction('card-1')).toBe(false);
    setSecondTapAction('board', undefined);
    noteActiveView('board');
    expect(runSecondTapAction('it-3')).toBe(false);
  });
});

// r13-u4 (R13-U4-B2): the third press of a triple tap hands `presses` 3 to the view's action (board and calendar mark the whole title)
describe('runSecondTapAction – the triple tap', () => {
  it('passes presses 3 along, the double tap keeps its call', () => {
    const board = vi.fn();
    setSecondTapAction('board', board);
    noteActiveView('board');
    expect(runSecondTapAction('it-1', { x: 1, y: 2 }, 3)).toBe(true);
    expect(board).toHaveBeenLastCalledWith('it-1', { x: 1, y: 2 }, 3);
    expect(runSecondTapAction('it-1', { x: 1, y: 2 })).toBe(true);
    expect(board).toHaveBeenLastCalledWith('it-1', { x: 1, y: 2 });
  });
});
