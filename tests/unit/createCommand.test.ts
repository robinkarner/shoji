// The key N (r12c/p18 requirement 3b): each view announces its answer, the last announced one of the scope answers, a withdrawn one
// is gone, an empty scope leaves the key unhandled. r13-g11 (G11-E6): the answer gets the kind too – 'task' for N, 'event' for
// Umschalt+N.

import { describe, expect, it, vi } from 'vitest';

import { emitCreateCommand, subscribeCreateCommand } from '../../src/ui/state/createCommand';

describe('createCommand', () => {
  it('an empty scope answers false and calls nothing', () => {
    expect(emitCreateCommand('board')).toBe(false);
    expect(emitCreateCommand('calendar', 'x')).toBe(false);
  });

  it('the answer of the scope gets the chosen item; the other scope is not asked', () => {
    const board = vi.fn();
    const calendar = vi.fn();
    const offBoard = subscribeCreateCommand('board', board);
    const offCalendar = subscribeCreateCommand('calendar', calendar);
    expect(emitCreateCommand('board', 'item-1')).toBe(true);
    expect(board).toHaveBeenCalledWith('item-1', 'task');
    expect(calendar).not.toHaveBeenCalled();
    expect(emitCreateCommand('calendar')).toBe(true);
    expect(calendar).toHaveBeenCalledWith(undefined, 'task');
    expect(emitCreateCommand('board', 'item-2', 'event')).toBe(true);
    expect(board).toHaveBeenLastCalledWith('item-2', 'event');
    expect(emitCreateCommand('calendar', undefined, 'event')).toBe(true);
    expect(calendar).toHaveBeenLastCalledWith(undefined, 'event');
    offBoard();
    offCalendar();
    expect(emitCreateCommand('board')).toBe(false);
  });

  it('the last announced of a scope answers; withdrawing it hands the key back to the one before; the same function twice is withdrawn twice', () => {
    const first = vi.fn();
    const second = vi.fn();
    const offFirst = subscribeCreateCommand('board', first);
    const offSecond = subscribeCreateCommand('board', second);
    emitCreateCommand('board');
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
    offSecond();
    emitCreateCommand('board');
    expect(first).toHaveBeenCalledTimes(1);
    const again = subscribeCreateCommand('board', first);
    const offAgain = subscribeCreateCommand('board', first);
    offAgain();
    emitCreateCommand('board');
    expect(first).toHaveBeenCalledTimes(2);
    again();
    offFirst();
    expect(emitCreateCommand('board')).toBe(false);
  });
});
