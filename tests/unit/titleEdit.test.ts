// r12s/p10: where a tap's title edit runs, and what a double click on the title selects (core/layout/titleEdit).
import { describe, expect, it } from 'vitest';

import { INSPECTOR_WIDTH } from '../../src/core/layout/breakpoints';
import { overlaySpan, titleEditPlace, wordRangeAt } from '../../src/core/layout/titleEdit';

/** A card of 220 px from `left`. */
const card = (left: number, width = 220) => ({ left, right: left + width });

describe('titleEditPlace – overlay on the left (the pinboard until G7, as before)', () => {
  const left1024 = overlaySpan('left', 1024, INSPECTOR_WIDTH);
  const left820 = overlaySpan('left', 820, INSPECTOR_WIDTH);

  it('edits in the card in-flow, wherever the card is', () => {
    expect(titleEditPlace('inflow', card(112), left1024)).toBe('card');
    expect(titleEditPlace('inflow', undefined, left1024)).toBe('card');
  });

  it('edits in the details when the overlay will lie over the card’s left edge', () => {
    // 1024 px: the first column starts at 104 – under the 320-px overlay; the second at 333 – beside it
    expect(titleEditPlace('overlay', card(104), left1024)).toBe('panel');
    expect(titleEditPlace('overlay', card(333), left1024)).toBe('card');
    // 820 px portrait: the second column starts at 254 – its start is covered
    expect(titleEditPlace('overlay', card(254), left820)).toBe('panel');
    expect(titleEditPlace('overlay', card(INSPECTOR_WIDTH), left820)).toBe('card');
  });

  it('edits in the card when the card’s place is unknown, and nowhere as a route', () => {
    expect(titleEditPlace('overlay', undefined, left1024)).toBe('card');
    expect(titleEditPlace('route', card(40), left1024)).toBe('none');
  });
});

// r13-g5 (G5-E4, Robin N083/V408): on the board the overlay stands on the right – the card's right edge decides
describe('titleEditPlace – overlay on the right (board)', () => {
  const right1024 = overlaySpan('right', 1024, INSPECTOR_WIDTH);
  const right820 = overlaySpan('right', 820, INSPECTOR_WIDTH);

  it('places the inner edge at the window width minus the overlay', () => {
    expect(right1024).toEqual({ edge: 'right', inner: 1024 - INSPECTOR_WIDTH });
    expect(overlaySpan('left', 1024, INSPECTOR_WIDTH)).toEqual({ edge: 'left', inner: INSPECTOR_WIDTH });
  });

  it('edits in the card far left – the first column lies beside the overlay', () => {
    expect(titleEditPlace('overlay', card(104), right1024)).toBe('card');
    expect(titleEditPlace('overlay', card(80), right820)).toBe('card');
  });

  it('edits in the details at the right edge – the last column lies under the overlay', () => {
    expect(titleEditPlace('overlay', card(790), right1024)).toBe('panel');
    expect(titleEditPlace('overlay', card(560), right820)).toBe('panel');
  });

  it('edits in the details when the card is half covered, in the card when it ends exactly at the overlay', () => {
    expect(titleEditPlace('overlay', card(600), right1024)).toBe('panel');
    expect(titleEditPlace('overlay', card(1024 - INSPECTOR_WIDTH - 220), right1024)).toBe('card');
    expect(titleEditPlace('overlay', card(1024 - INSPECTOR_WIDTH - 219), right1024)).toBe('panel');
  });

  it('edits in the card in-flow and without the card’s place; nowhere as a route', () => {
    expect(titleEditPlace('inflow', card(1100), overlaySpan('right', 1440, 346))).toBe('card');
    expect(titleEditPlace('overlay', undefined, right1024)).toBe('card');
    expect(titleEditPlace('route', card(300), right1024)).toBe('none');
  });
});

describe('wordRangeAt', () => {
  const title = 'Fotos sortieren';

  it('selects the word around the offset', () => {
    expect(wordRangeAt(title, 0)).toEqual({ start: 0, end: 5 });
    expect(wordRangeAt(title, 2)).toEqual({ start: 0, end: 5 });
    expect(wordRangeAt(title, 9)).toEqual({ start: 6, end: 15 });
  });

  it('takes a click right behind the last letter as part of that word', () => {
    expect(wordRangeAt(title, 5)).toEqual({ start: 0, end: 5 });
    expect(wordRangeAt(title, 15)).toEqual({ start: 6, end: 15 });
  });

  it('puts only the caret on a space between words or past the end', () => {
    expect(wordRangeAt('a  b', 2)).toEqual({ start: 2, end: 2 });
    expect(wordRangeAt('Arzt ', 5)).toEqual({ start: 5, end: 5 });
    expect(wordRangeAt('', 0)).toEqual({ start: 0, end: 0 });
  });

  it('ends a word at a hyphen or punctuation, like a browser text field', () => {
    expect(wordRangeAt('Zahnarzt-Kontrolle', 3)).toEqual({ start: 0, end: 8 });
    expect(wordRangeAt('Zahnarzt-Kontrolle', 12)).toEqual({ start: 9, end: 18 });
    expect(wordRangeAt('Ja, gut', 1)).toEqual({ start: 0, end: 2 });
    expect(wordRangeAt('(x)', 0)).toEqual({ start: 0, end: 0 });
  });

  it('knows letters of any script and digits; clamps the offset', () => {
    expect(wordRangeAt('Größe 42', 2)).toEqual({ start: 0, end: 5 });
    expect(wordRangeAt('Größe 42', 7)).toEqual({ start: 6, end: 8 });
    expect(wordRangeAt('Größe', -3)).toEqual({ start: 0, end: 5 });
    expect(wordRangeAt('Größe', 99)).toEqual({ start: 0, end: 5 });
    expect(wordRangeAt('Größe', 2.4)).toEqual({ start: 0, end: 5 });
  });
});
