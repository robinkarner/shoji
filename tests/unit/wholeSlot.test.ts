import { describe, expect, it } from 'vitest';

import { textLines, wholeSlot } from '@/core/canvas/wholeSlot';

// The note „Ideen fürs Cover“ 96 high (bildblatt Z3f): a paragraph, then a list of three – the text boxes as the web draws them
// (13 px type in 20 px lines: 16 px boxes, the list 4 px apart, a block 10 px after the paragraph)
const COVER = [
  { top: 14, bottom: 30 }, // Ideen fürs Cover
  { top: 44, bottom: 60 }, // • (the bullet)
  { top: 45, bottom: 59 }, // Foto vom See
  { top: 68, bottom: 84 }, // Titel in Weiß
  { top: 92, bottom: 108 }, // Leinen statt Hochglanz
];

describe('„Ganz zeigen“ in the line grid (R14-GL6-G6)', () => {
  it('joins the pieces of a line and sorts the lines from the top', () => {
    expect(textLines([COVER[3]!, COVER[2]!, COVER[0]!, COVER[1]!, { top: 5, bottom: 5 }])).toEqual([
      { top: 14, bottom: 30 },
      { top: 44, bottom: 60 },
      { top: 68, bottom: 84 },
    ]);
  });

  it('takes the slot of the lowest line its text fits in: the third line of the note 96 high, the two above it whole', () => {
    const slot = wholeSlot(textLines(COVER), 96, 18, 4);
    expect(slot).toEqual({ center: 76, footTop: 68 });
    // the line above ends over the foot: it stays whole
    expect(textLines(COVER)[1]!.bottom).toBeLessThanOrEqual(slot!.footTop);
  });

  it('moves up a line when the card is too low for the text in the next slot', () => {
    // 88 high: the third line's middle 76 + 9 > 88 − 4
    expect(wholeSlot(textLines(COVER), 88, 18, 4)).toEqual({ center: 52, footTop: 44 });
    // and down one when it is higher
    expect(wholeSlot(textLines(COVER), 120, 18, 4)).toEqual({ center: 100, footTop: 92 });
  });

  it('never takes the first line: one whole line stays – else no slot (the button stays on the bottom edge)', () => {
    expect(wholeSlot(textLines(COVER), 60, 18, 4)).toBeUndefined();
    expect(wholeSlot([], 96, 18, 4)).toBeUndefined();
    expect(wholeSlot([{ top: 14, bottom: 30 }], 96, 18, 4)).toBeUndefined();
  });
});
