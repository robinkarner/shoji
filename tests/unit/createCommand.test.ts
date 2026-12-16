// The key N (r12c/p18 requirement 3b): each view announces its answer, the last announced one of the scope answers, a withdrawn one
// is gone, an empty scope leaves the key unhandled. r13-g11 (G11-E6): the answer gets the kind too – 'task' for N, 'event' for
// Umschalt+N.

import { describe, expect, it, vi } from 'vitest';

import { chosenSpotKind, createAtSpot, emitCreateCommand, spotKey, subscribeCreateCommand, subscribeCreateSpot, typedCharacter, type TypedKeyLike } from '../../src/ui/state/createCommand';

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

// r14-gl9 (GL9 requirement 1, GPV2): at a chosen place a typed character creates there; the table in docs/nachweise/runde14/r14-gl9
const key = (k: string, mods: Partial<TypedKeyLike> = {}): TypedKeyLike => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

describe('spotKey', () => {
  it('every printable character types – small and capital letters, digits, T, umlauts, signs and an emoji', () => {
    for (const k of ['z', 'Z', 'a', 'T', 't', '1', '3', '7', 'n', 'N', 'h', 'd', 'k', 'w', 'i', 'ä', 'Ü', 'ß', '-', '.', '€', '😀']) {
      expect(spotKey(key(k, { shiftKey: k !== k.toLowerCase() })), k).toBe('type');
    }
    // AltGr (Windows: Strg and Alt set) types „@“ and „€“
    expect(spotKey(key('@', { ctrlKey: true, altKey: true, altGraph: true }))).toBe('type');
  });

  it('Enter creates there, Space does nothing; Esc, the arrows, Tab, Entf, Rücktaste and every Strg/Cmd/Alt combination stay commands', () => {
    expect(spotKey(key('Enter'))).toBe('create');
    expect(spotKey(key(' '))).toBe('swallow');
    for (const k of ['Escape', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Tab', 'Delete', 'Backspace', 'Shift', 'F5', 'Home']) expect(spotKey(key(k)), k).toBeUndefined();
    expect(spotKey(key('z', { ctrlKey: true }))).toBeUndefined();
    expect(spotKey(key('z', { metaKey: true }))).toBeUndefined();
    expect(spotKey(key('d', { ctrlKey: true }))).toBeUndefined();
    expect(spotKey(key('1', { altKey: true }))).toBeUndefined();
    expect(spotKey(key('Enter', { shiftKey: true }))).toBeUndefined();
    expect(spotKey(key('a', { isComposing: true }))).toBeUndefined();
  });

  it('typedCharacter: one printable code point without Strg, Cmd or Alt', () => {
    expect(typedCharacter(key('a'))).toBe(true);
    expect(typedCharacter(key(' '))).toBe(true);
    expect(typedCharacter(key('Enter'))).toBe(false);
    expect(typedCharacter(key('a', { ctrlKey: true }))).toBe(false);
    expect(typedCharacter(key('€', { ctrlKey: true, altKey: true, altGraph: true }))).toBe(true);
  });
});

describe('the chosen place', () => {
  it('the shown view’s last announced place answers with its kind while one stands; create goes there; withdrawn, nothing answers', () => {
    let kind: 'task' | 'event' | undefined;
    const create = vi.fn();
    const older = vi.fn();
    const offOlder = subscribeCreateSpot('calendar', { kind: () => 'task', create: older });
    const off = subscribeCreateSpot('calendar', { kind: () => kind, create });
    expect(chosenSpotKind('calendar')).toBeUndefined();
    expect(createAtSpot('calendar', 'task')).toBe(false);
    kind = 'event';
    expect(chosenSpotKind('calendar')).toBe('event');
    expect(chosenSpotKind('board')).toBeUndefined();
    expect(createAtSpot('calendar', 'event')).toBe(true);
    expect(create).toHaveBeenCalledWith('event');
    expect(older).not.toHaveBeenCalled();
    off();
    expect(chosenSpotKind('calendar')).toBe('task');
    offOlder();
    expect(chosenSpotKind('calendar')).toBeUndefined();
  });
});
