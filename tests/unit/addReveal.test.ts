// r13-u0 (Robin N065, U-E5): the rules behind the „+ Element“ face and the touch board's floating „+“ (core/layout/addReveal.ts).

import { describe, expect, it } from 'vitest';

import { ADD_REVEAL_IN_MS, ADD_REVEAL_OUT_MS, addCellKey, addFaceTarget, addFieldFaces, addFieldPress, createTarget, FAB_AIR, fabScrollReserve } from '@/core/layout/addReveal';
import { DELETE_ZONE_FADE_MS } from '@/core/layout/cellColumns';

// r13-g11 (G11-E2, requirement 2): the stages of the two buttons with fixed text widths – „Aufgabe“ 46 px, „Termin“ 40 px.
// r14-al1 (E47 „zwei gleich große Knöpfe“, L-78 with N283): always equal halves – stage B (a bare „+ Termin“ of its own width) is
// gone; A where the wider text fits its half, else C. Nachbesserung r14-al1 (R14-AL1-G3, L-78 with N283 „habe ich eben Aufgaben und
// Termin angezeigt“): between them W – the words without their symbols (until then C: a circle alone in a frame at 1024 px)
describe('addFieldFaces', () => {
  const texts = { task: 46, event: 40 };
  // A: 2 × (46 + 13 + 2 × 8) + 4 = 154; W: 2 × (46 + 2 × 8) + 4 = 128
  it('A from the width where both buttons fit with their text in equal halves', () => {
    expect(addFieldFaces(154, texts)).toBe('A');
    expect(addFieldFaces(153.5, texts)).toBe('W');
    expect(addFieldFaces(600, texts)).toBe('A');
  });

  it('A and W count on the wider text, whichever button carries it', () => {
    expect(addFieldFaces(2 * (60 + 13 + 16) + 4, { task: 46, event: 60 })).toBe('A');
    expect(addFieldFaces(2 * (60 + 13 + 16) + 3, { task: 46, event: 60 })).toBe('W');
    expect(addFieldFaces(2 * (60 + 16) + 4, { task: 46, event: 60 })).toBe('W');
    expect(addFieldFaces(2 * (60 + 16) + 3, { task: 46, event: 60 })).toBe('C');
  });

  it('the word goes before the symbol: W from 128 px, below it C, down to nothing – never unequal halves', () => {
    expect(addFieldFaces(128, texts)).toBe('W');
    expect(addFieldFaces(127.5, texts)).toBe('C');
    // the 1024-px board's cell (≈ 165 px, inner 149) with the measured semibold words (≈ 52 and 45 px): the words stay
    expect(addFieldFaces(149, { task: 52, event: 45 })).toBe('W');
    expect(addFieldFaces(107, texts)).toBe('C');
    expect(addFieldFaces(60, texts)).toBe('C');
    expect(addFieldFaces(0, texts)).toBe('C');
  });
});

describe('addCellKey', () => {
  it('is the delete zone mark of the cell: week/column', () => {
    expect(addCellKey('2026-W41', 'col-1')).toBe('2026-W41/col-1');
  });
});

describe('addFaceTarget', () => {
  it('rests invisible and shows when its cell is revealed – in quickly, out a little slower', () => {
    expect(addFaceTarget(false, false, false, false)).toEqual({ opacity: 0, durationMs: ADD_REVEAL_OUT_MS });
    expect(addFaceTarget(true, false, false, false)).toEqual({ opacity: 1, durationMs: ADD_REVEAL_IN_MS });
    expect(ADD_REVEAL_IN_MS).toBeLessThan(ADD_REVEAL_OUT_MS);
    expect(ADD_REVEAL_IN_MS).toBeLessThanOrEqual(300);
  });

  it('gives way to the delete zone of its armed cell, at the zone’s step', () => {
    expect(addFaceTarget(true, true, true, false)).toEqual({ opacity: 0, durationMs: DELETE_ZONE_FADE_MS });
    expect(addFaceTarget(false, true, true, true)).toEqual({ opacity: 0, durationMs: DELETE_ZONE_FADE_MS });
  });

  it('shows nowhere while a card is lifted, even under the pointer', () => {
    expect(addFaceTarget(true, false, true, false)).toEqual({ opacity: 0, durationMs: DELETE_ZONE_FADE_MS });
    expect(addFaceTarget(false, false, true, false).opacity).toBe(0);
  });

  it('stays visible with a screen reader, except where the zone is armed', () => {
    expect(addFaceTarget(false, false, false, true)).toEqual({ opacity: 1, durationMs: ADD_REVEAL_IN_MS });
    expect(addFaceTarget(false, false, true, true)).toEqual({ opacity: 1, durationMs: DELETE_ZONE_FADE_MS });
  });
});

// r14-al1: revealAfterTouchDown is gone – a press keeps the chosen area only on its own cell (core addArea areaInCell, its tests)

describe('addFieldPress', () => {
  it('creates with the mouse and on a showing field; a touch on a hidden one only chooses its area (E47)', () => {
    expect(addFieldPress(false, false)).toBe('create');
    expect(addFieldPress(false, true)).toBe('create');
    expect(addFieldPress(true, true)).toBe('create');
    expect(addFieldPress(true, false)).toBe('select');
  });
});

// r14-gf5 (requirement 7, Systemanalyse K1; until then boardFabAction with the current week): one rule for the board's „+“, its
// column choice, the key N and the phone's pair
describe('createTarget', () => {
  const cols = ['a', 'b', 'c'];
  it('creates in the chosen card’s cell and compartment (the key N’s way), whatever week is in view', () => {
    expect(createTarget({ week: '2026-W42', columnId: 'b', slotId: 's1' }, cols, '2026-W50')).toEqual({ kind: 'create', week: '2026-W42', columnId: 'b', slotId: 's1' });
    expect(createTarget({ week: '2026-W42', columnId: 'b' }, cols, '2026-W50', false)).toEqual({ kind: 'create', week: '2026-W42', columnId: 'b' });
  });
  it('without a chosen card in the week in view: the column choice, with one column right there, without any nothing', () => {
    expect(createTarget(undefined, cols, '2026-W50')).toEqual({ kind: 'choose' });
    expect(createTarget(undefined, ['a'], '2026-W50')).toEqual({ kind: 'create', week: '2026-W50', columnId: 'a' });
    expect(createTarget(undefined, [], '2026-W50')).toEqual({ kind: 'none' });
  });
  it('where no choice can open (the key N with the mouse): the first column of the week in view', () => {
    expect(createTarget(undefined, cols, '2026-W50', false)).toEqual({ kind: 'create', week: '2026-W50', columnId: 'a' });
    expect(createTarget(undefined, [], '2026-W50', false)).toEqual({ kind: 'none' });
  });
});

// The week at the top of the board's view (r14-gf5 `weekAtTop`) is since r14-wo the one „Woche im Blick“ of the view switch too:
// core/layout/weekInView boardWeekInView, its cases in weekInView.test.ts (exactly half a row no longer counts, Paket WO Anf. 1).

describe('fabScrollReserve', () => {
  // r14-gf7 (N215-6): the button's foot is 16 px or the safe area's edge (fabCorner), no longer 20 px above the safe area
  it('is the button’s foot (16, or the safe area where that is higher), its size and the air', () => {
    expect(fabScrollReserve(0)).toBe(16 + 56 + FAB_AIR);
    expect(fabScrollReserve(20)).toBe(20 + 56 + FAB_AIR);
    expect(fabScrollReserve(34)).toBe(34 + 56 + FAB_AIR);
    expect(fabScrollReserve(-5)).toBe(16 + 56 + FAB_AIR);
  });
});
