// r14-gf16 (Auftrag runde14-1.0.1 Paket GF16, Systemanalyse Z-3): writing above the on-screen keyboard – how far it covers a view,
// the smallest scroll that brings a band above it, and the caret's place in a field whose lines natively cannot be measured.

import { describe, expect, it } from 'vitest';

import { caretBand, caretShare, charsPerLineAt, coveredBelow, KEYBOARD_GAP, scrollAboveKeyboard } from '../../src/core/layout/keyboardReveal';

describe('coveredBelow', () => {
  it('the part of the view below the keyboard’s top edge', () => {
    // iPad landscape: the board's scroll view ends at the window's foot (820), the keyboard (42 %) starts at 476
    expect(coveredBelow(820, 476, 344)).toBe(344);
    // a view that ends above the keyboard (Android resized the window) is not covered
    expect(coveredBelow(470, 476, 344)).toBe(0);
    // a view ending inside the keyboard
    expect(coveredBelow(600, 476, 344)).toBe(124);
  });

  it('a keyboard of no height covers nothing (hidden, floating, cross-fade) and never more than its height', () => {
    expect(coveredBelow(820, 820, 0)).toBe(0);
    expect(coveredBelow(820, 300, 0)).toBe(0);
    expect(coveredBelow(1200, 476, 344)).toBe(344);
    expect(coveredBelow(Number.NaN, 476, 344)).toBe(0);
  });
});

describe('scrollAboveKeyboard', () => {
  const view = { viewportH: 700, covered: 300, maxScrollY: 5000 };

  it('a band that would fall under the keyboard is scrolled just above it, the gap kept', () => {
    // visible above the keyboard: [scrollY, scrollY + 400]; the band 500–560 lies under it
    const y = scrollAboveKeyboard({ top: 500, bottom: 560 }, { ...view, scrollY: 0 });
    expect(y).toBe(560 - (700 - 300 - KEYBOARD_GAP));
    // afterwards its bottom stands the gap above the keyboard's edge
    expect(560 - (y ?? 0)).toBe(700 - 300 - KEYBOARD_GAP);
  });

  it('a band that shows already moves nothing', () => {
    expect(scrollAboveKeyboard({ top: 100, bottom: 160 }, { ...view, scrollY: 0 })).toBeUndefined();
    // just within the gap on both sides
    expect(scrollAboveKeyboard({ top: KEYBOARD_GAP, bottom: 400 - KEYBOARD_GAP }, { ...view, scrollY: 0 })).toBeUndefined();
  });

  it('a band above the view comes down to its top, the gap kept', () => {
    expect(scrollAboveKeyboard({ top: 200, bottom: 260 }, { ...view, scrollY: 400 })).toBe(200 - KEYBOARD_GAP);
  });

  it('a band taller than the space above the keyboard keeps its top in view', () => {
    expect(scrollAboveKeyboard({ top: 1000, bottom: 1500 }, { ...view, scrollY: 0 })).toBe(1000 - KEYBOARD_GAP);
  });

  it('never beyond the content (with the room) and never below 0', () => {
    expect(scrollAboveKeyboard({ top: 900, bottom: 960 }, { ...view, scrollY: 0, maxScrollY: 500 })).toBe(500);
    expect(scrollAboveKeyboard({ top: 4, bottom: 60 }, { ...view, scrollY: 300 })).toBe(0);
  });

  it('without a keyboard the band only has to be inside the view', () => {
    expect(scrollAboveKeyboard({ top: 500, bottom: 560 }, { ...view, covered: 0, scrollY: 0 })).toBeUndefined();
    expect(scrollAboveKeyboard({ top: 700, bottom: 760 }, { ...view, covered: 0, scrollY: 0 })).toBe(760 - (700 - KEYBOARD_GAP));
  });

  it('no space at all above the keyboard: nothing is scrolled', () => {
    expect(scrollAboveKeyboard({ top: 500, bottom: 560 }, { ...view, covered: 690, scrollY: 0 })).toBeUndefined();
  });
});

describe('caretShare and caretBand', () => {
  it('the end of the text is the bottom of the last line, its start the top of the first', () => {
    const text = 'Erste Zeile\nZweite Zeile\nDritte';
    expect(caretShare(text, text.length)).toBe(1);
    expect(caretShare(text, 0)).toBe(0);
    expect(caretShare('', 0)).toBe(0);
  });

  it('a caret at the start of a line stands at that line’s share, inside a line by its place in it', () => {
    const text = 'aaaa\nbbbb\ncccc\ndddd';
    expect(caretShare(text, 5)).toBe(1 / 4);
    expect(caretShare(text, 7)).toBe((1 + 2 / 4) / 4);
    // after a closing line break: the new, empty last line
    expect(caretShare('abc\n', 4)).toBe(1 / 2);
  });

  it('R14-GF16-B1: with the characters a row holds, each logical line counts by the rows it wraps into', () => {
    // a heading, a paragraph of 25 characters at 10 a row (3 rows), two short points: 1 + 3 + 1 + 1 = 6 rows
    const para = 'abcdefghij'.repeat(2) + 'klmno';
    const text = ['# T', para, '- a', '- b'].join('\n');
    const end = (s: string) => text.indexOf(s) + s.length;
    // the end of the paragraph: the bottom of its third row – 4 of 6 rows (one row per logical line said 2 of 4)
    expect(caretShare(text, end(para), 10)).toBeCloseTo(4 / 6, 10);
    expect(caretShare(text, end(para))).toBeCloseTo(2 / 4, 10);
    // the end of the text stays exact; the start of the paragraph's second row is that row's top
    expect(caretShare(text, text.length, 10)).toBe(1);
    expect(caretShare(text, text.indexOf(para) + 10, 10)).toBeCloseTo(2 / 6, 10);
    // the point after the paragraph: below its three rows
    expect(caretShare(text, end('- a'), 10)).toBeCloseTo(5 / 6, 10);
    // no width known (or lines shorter than a row): as before, one row per line
    expect(caretShare('aaaa\nbbbb', 7, 100)).toBe(caretShare('aaaa\nbbbb', 7));
  });

  it('R14-GF16-B1: charsPerLineAt – the field’s text width over the average glyph, at least 8', () => {
    expect(charsPerLineAt(734, 15.5)).toBe(91);
    expect(charsPerLineAt(20, 15.5)).toBe(8);
    expect(charsPerLineAt(-5, 15.5)).toBe(8);
  });

  it('the band holds the caret’s line one line up and down, inside the field', () => {
    // field 100–400 in the content, 10 px padding, line 26
    const end = caretBand(100, 300, 10, 1, 26);
    expect(end).toEqual({ top: 390 - 26, bottom: 400 });
    const start = caretBand(100, 300, 10, 0, 26);
    expect(start).toEqual({ top: 100, bottom: 110 + 26 });
    const mid = caretBand(100, 300, 10, 0.5, 26);
    expect(mid).toEqual({ top: 250 - 26, bottom: 250 + 26 });
  });
});
