import { beforeEach, describe, expect, it } from 'vitest';

import {
  DOUBLE_TAP_DIST,
  DOUBLE_TAP_MS,
  noteSecondPress,
  peekSecondTap,
  registerTap,
  resetTapSequence,
  SECOND_TAP_STILL_PX,
  secondTapTakes,
  takeSecondTap,
  takeThirdTap,
  thirdTapTakes,
  travelFromFirstTap,
} from '../../src/ui/common/tapSequence';

describe('registerTap – Doppeltipp', () => {
  beforeEach(() => resetTapSequence());

  it('der erste Tipp ist einfach und meint das getippte Element', () => {
    expect(registerTap('a', 10, 10, 1000)).toEqual({ double: false, id: 'a' });
  });

  it('zweiter Tipp in Frist und Nähe: Doppeltipp, gemeint ist das ZUERST getippte Element', () => {
    registerTap('a', 10, 10, 1000);
    expect(registerTap('b', 14, 12, 1000 + DOUBLE_TAP_MS - 1)).toEqual({ double: true, id: 'a' });
  });

  it('nach dem Doppeltipp beginnt eine neue Folge (kein Dreifach-Tipp)', () => {
    registerTap('a', 0, 0, 1000);
    registerTap('a', 0, 0, 1100);
    expect(registerTap('a', 0, 0, 1200)).toEqual({ double: false, id: 'a' });
  });

  it('zu spät: einfacher Tipp', () => {
    registerTap('a', 0, 0, 1000);
    expect(registerTap('a', 0, 0, 1000 + DOUBLE_TAP_MS)).toEqual({ double: false, id: 'a' });
  });

  it('zu weit entfernt: einfacher Tipp auf das andere Element', () => {
    registerTap('a', 0, 0, 1000);
    expect(registerTap('b', DOUBLE_TAP_DIST, 0, 1100)).toEqual({ double: false, id: 'b' });
  });

  it('der einfache Tipp merkt sich das neue Element für die nächste Folge', () => {
    registerTap('a', 0, 0, 1000);
    registerTap('b', 200, 200, 1100);
    expect(registerTap('b', 201, 200, 1200)).toEqual({ double: true, id: 'b' });
  });
});

// r12s/p08: the details open with the first tap and the view glides away under the pointer – a second tap on free space
// completes the double tap for the first-tapped element
describe('takeSecondTap – free-space tap after a card tap', () => {
  beforeEach(() => resetTapSequence());

  it('within the window and distance: the first-tapped id, and the sequence ends', () => {
    registerTap('a', 10, 10, 1000);
    expect(takeSecondTap(14, 12, 1000 + DOUBLE_TAP_MS - 1)).toBe('a');
    expect(takeSecondTap(14, 12, 1000 + DOUBLE_TAP_MS + 5)).toBeUndefined();
    expect(registerTap('a', 14, 12, 1000 + DOUBLE_TAP_MS + 10)).toEqual({ double: false, id: 'a' });
  });

  it('too late or too far: nothing, and the sequence stays for a card tap', () => {
    registerTap('a', 0, 0, 1000);
    expect(takeSecondTap(0, 0, 1000 + DOUBLE_TAP_MS)).toBeUndefined();
    registerTap('a', 0, 0, 2000);
    expect(takeSecondTap(DOUBLE_TAP_DIST, 0, 2100)).toBeUndefined();
    expect(registerTap('b', 1, 0, 2200)).toEqual({ double: true, id: 'a' });
  });

  it('without a first tap: nothing', () => {
    expect(takeSecondTap(0, 0, 1000)).toBeUndefined();
  });
});

// Nachbesserung P08-B10: the window guard only looks first – a press on the first-tapped card itself (double tap via registerTap,
// drag via the pan) must leave the sequence untouched
describe('peekSecondTap – look without ending the sequence', () => {
  beforeEach(() => resetTapSequence());

  it('names the first-tapped id within window and distance, and the sequence stays', () => {
    registerTap('a', 10, 10, 1000);
    expect(peekSecondTap(12, 11, 1100)).toBe('a');
    expect(peekSecondTap(12, 11, 1200)).toBe('a');
    expect(registerTap('a', 12, 11, 1300)).toEqual({ double: true, id: 'a' });
  });

  it('too late, too far or without a first tap: undefined', () => {
    expect(peekSecondTap(0, 0, 1000)).toBeUndefined();
    registerTap('a', 0, 0, 1000);
    expect(peekSecondTap(0, 0, 1000 + DOUBLE_TAP_MS)).toBeUndefined();
    expect(peekSecondTap(DOUBLE_TAP_DIST, 0, 1100)).toBeUndefined();
  });
});

describe('secondTapTakes – what the second-tap guard takes (P08-B16)', () => {
  it('leaves the first element itself and its own checkbox alone', () => {
    expect(secondTapTakes('a', 'a', null)).toBe(false);
    expect(secondTapTakes('a', 'a', 'a')).toBe(false);
  });

  it('takes a neighbour card – the view glided, the neighbour lies where the first card was', () => {
    expect(secondTapTakes('a', 'b', null)).toBe(true);
  });

  it('takes a neighbour checkbox – the checkbox decides, not the element around it', () => {
    expect(secondTapTakes('a', 'b', 'b')).toBe(true);
    expect(secondTapTakes('a', 'a', 'b')).toBe(true);
  });

  it('takes free space and the details panel (no element under the press)', () => {
    expect(secondTapTakes('a', null, null)).toBe(true);
  });

  // r13-g5 (R13-G5-B2): the panel on the right shrinks the card under a pointer that stands still
  it('leaves the own checkbox alone when the pointer went there from the first tap (a click beside it, then on it)', () => {
    expect(secondTapTakes('a', 'a', 'a', 20)).toBe(false);
    expect(secondTapTakes('a', 'a', 'a', SECOND_TAP_STILL_PX)).toBe(false);
  });

  it('takes the own checkbox under a pointer that stood still – the card shrank beneath it, the user aimed at the body', () => {
    expect(secondTapTakes('a', 'a', 'a', 0)).toBe(true);
    expect(secondTapTakes('a', 'a', 'a', SECOND_TAP_STILL_PX - 0.5)).toBe(true);
  });

  it('the travel changes nothing for the first element’s body, a neighbour or free space', () => {
    expect(secondTapTakes('a', 'a', null, 0)).toBe(false);
    expect(secondTapTakes('a', 'b', 'b', 20)).toBe(true);
    expect(secondTapTakes('a', null, null, 20)).toBe(true);
  });

  it('measures the travel from the pending first tap (Infinity without one)', () => {
    resetTapSequence();
    expect(travelFromFirstTap(0, 0)).toBe(Number.POSITIVE_INFINITY);
    registerTap('a', 100, 50, 1000);
    expect(travelFromFirstTap(103, 54)).toBe(5);
    registerTap('a', 103, 54, 1100);
    expect(travelFromFirstTap(0, 0)).toBe(Number.POSITIVE_INFINITY);
  });
});

// r13-u4 (R13-U4-B2, U-E8): the third press of a triple click marks the whole title – the guard notes every second press and
// takes the third wherever the board glided
describe('takeThirdTap – the third press of a triple tap', () => {
  beforeEach(() => resetTapSequence());

  it('within the window of the noted second press and near it: the first-tapped id, and the sequence ends', () => {
    registerTap('a', 10, 10, 1000);
    noteSecondPress('a', 12, 10, 1100);
    expect(takeThirdTap(14, 12, 1100 + DOUBLE_TAP_MS - 1)).toBe('a');
    expect(takeThirdTap(14, 12, 1100 + DOUBLE_TAP_MS - 1)).toBeUndefined();
  });

  it('ends a first tap that no one took as the second (its tap was blocked): a fourth press is no second', () => {
    registerTap('a', 0, 0, 1000);
    noteSecondPress('a', 0, 0, 1080);
    expect(takeThirdTap(0, 0, 1160)).toBe('a');
    expect(peekSecondTap(0, 0, 1240)).toBeUndefined();
  });

  it('too late, too far or without a second press: undefined', () => {
    expect(takeThirdTap(0, 0, 1000)).toBeUndefined();
    noteSecondPress('a', 0, 0, 1000);
    expect(takeThirdTap(0, 0, 1000 + DOUBLE_TAP_MS)).toBeUndefined();
    noteSecondPress('a', 0, 0, 2000);
    expect(takeThirdTap(DOUBLE_TAP_DIST, 0, 2100)).toBeUndefined();
    resetTapSequence();
    expect(takeThirdTap(0, 0, 2100)).toBeUndefined();
  });

  it('the guard takes it except on the first element’s own text field and its own checkbox', () => {
    expect(thirdTapTakes('a', null, false)).toBe(true);
    expect(thirdTapTakes('a', null, true)).toBe(false);
    expect(thirdTapTakes('a', 'a', false)).toBe(false);
    expect(thirdTapTakes('a', 'b', false)).toBe(true);
  });
});
