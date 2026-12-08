// The time chip's words in the calendar's detail card (r14-kg2, ME14 requirement 6; ANFORDERUNGEN 30): the load's sentence where it is at
// most 160 px wide beside the name column, else the short form – never cut. Replaces the tests of core/calendar/whenRow (whenRowPlan).

import { describe, expect, it } from 'vitest';

import { CARD_LOAD_ROOM, cardLoadLabel } from '../../src/core/calendar/cardLoad';
import type { RangeLoad } from '../../src/core/layout/rangeLoad';
import { textWidth } from '../../src/core/layout/textWidth';

const SIZE = 13;
const load = (plannedMin: number, capacityMin: number, overMin = 0): RangeLoad => ({ plannedMin, capacityMin, withoutDuration: 0, fill: Math.min(1, plannedMin / capacityMin), overMin });

describe('cardLoadLabel – the load in the card’s time chip', () => {
  it('the room is 160 px (beside the card’s name column)', () => {
    expect(CARD_LOAD_ROOM).toBe(160);
  });

  it('a short name keeps the whole sentence where it fits 160 px', () => {
    const text = cardLoadLabel('Yoga', load(60, 120), SIZE);
    expect(text).toBe('Yoga · 1 h von 2 h geplant');
    expect(textWidth(text, 'medium', SIZE)).toBeLessThanOrEqual(160);
  });

  it('„Abend · 1 h von 3 h geplant“ is wider than 160 px: the short form', () => {
    expect(textWidth('Abend · 1 h von 3 h geplant', 'medium', SIZE)).toBeGreaterThan(160);
    expect(cardLoadLabel('Abend', load(60, 180), SIZE)).toBe('Abend · 1 h / 3 h');
  });

  it('a sentence wider than 160 px takes the short form', () => {
    const sentence = 'Nachmittag · 2 h 30 von 4 h geplant';
    expect(textWidth(sentence, 'medium', SIZE)).toBeGreaterThan(160);
    expect(cardLoadLabel('Nachmittag', load(150, 240), SIZE)).toBe('Nachmittag · 2 h 30 / 4 h');
  });

  it('the short form names what is too much, never the items without a duration', () => {
    expect(cardLoadLabel('Nachmittagsschicht', load(300, 240, 60), SIZE)).toBe('Nachmittagsschicht · 5 h / 4 h +1 h');
  });

  it('a wider room keeps the sentence (the rule is the width, not the name)', () => {
    expect(cardLoadLabel('Nachmittag', load(150, 240), SIZE, 400)).toBe('Nachmittag · 2 h 30 von 4 h geplant');
  });
});
