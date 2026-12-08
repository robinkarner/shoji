// r14-ma1 (E52; Robin N283): the geometry of a chosen element's signs (core/layout/choiceSign.ts). The edge's contrast against every
// tone: tests/unit/contrast.test.ts „Rand der Mehrfachauswahl“.

import { describe, expect, it } from 'vitest';

import { CARD_BORDER, CARD_PAD_LEFT } from '../../src/core/layout/cardCheckbox';
import { CHOICE_EDGE, CHOICE_EDGE_CONTRAST, CHOICE_EDGE_GAP, FOCUSED_RING_WIDTH, SELECT_RING } from '../../src/core/layout/choiceSign';

describe('the ring', () => {
  it('one stroke of 2 px, half outside and half inside the element’s edge', () => {
    expect(SELECT_RING.width).toBe(2);
    expect(SELECT_RING.offset).toBe(-SELECT_RING.width / 2);
  });
  it('with the keyboard’s focus it is stronger, from the same inner edge – one ring, not two', () => {
    expect(FOCUSED_RING_WIDTH).toBeGreaterThan(SELECT_RING.width);
  });
  it('covers the card’s border, so no other colour shows in it', () => {
    expect(-SELECT_RING.offset).toBeGreaterThanOrEqual(CARD_BORDER);
  });
});

describe('the edge of an element chosen together with others', () => {
  it('covers the column’s stripe: 1 px border and 3 px stripe at the card, the 3-px border at block and chip', () => {
    expect(CHOICE_EDGE).toBe(CARD_BORDER + 3);
    expect(CHOICE_EDGE).toBeGreaterThan(3);
  });
  // Sammelrunde Los 1.0.2-D (R14-MA1-G1, L-78: until then only beside a tone below 3:1)
  it('always has its line beside it, before the text begins', () => {
    expect(CHOICE_EDGE_CONTRAST).toBe(3);
    for (const gap of Object.values(CHOICE_EDGE_GAP)) {
      expect(gap).toBeGreaterThanOrEqual(1);
      expect(CHOICE_EDGE + gap).toBeLessThan(CARD_BORDER + CARD_PAD_LEFT);
    }
  });
});
