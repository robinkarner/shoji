import { describe, expect, it } from 'vitest';

import { cardClearOfPanel, WRITE_OVER_ROOM } from '../../src/core/layout/writeOver';

// GP1 (Gebrauchsprobe 1.1-GL, GP-01): the PC 1440 of the probe – the board's columns at 105 + 333 each, the panel 384 wide.
describe('cardClearOfPanel (GP1: the details lie over the board only where the card being written stays clear of them)', () => {
  it('the panel on the left: a card in the second column (x 447) is clear, one in the first column (x 113) is not', () => {
    expect(cardClearOfPanel({ left: 447, width: 303 }, 'left', 384, 1440)).toBe(true);
    expect(cardClearOfPanel({ left: 113, width: 303 }, 'left', 384, 1440)).toBe(false);
    // the room between them counts
    expect(cardClearOfPanel({ left: 384 + WRITE_OVER_ROOM, width: 300 }, 'left', 384, 1440)).toBe(true);
    expect(cardClearOfPanel({ left: 384 + WRITE_OVER_ROOM - 1, width: 300 }, 'left', 384, 1440)).toBe(false);
  });

  it('the panel on the right: a card in the last column is covered, one further left is clear', () => {
    expect(cardClearOfPanel({ left: 1112, width: 303 }, 'right', 384, 1440)).toBe(false);
    // its right edge at 1440 − 384 − 8 = 1048 at most
    expect(cardClearOfPanel({ left: 779, width: 269 }, 'right', 384, 1440)).toBe(true);
    expect(cardClearOfPanel({ left: 779, width: 270 }, 'right', 384, 1440)).toBe(false);
  });

  it('a panel of no width never covers', () => {
    expect(cardClearOfPanel({ left: 0, width: 300 }, 'left', 0, 1440)).toBe(true);
  });
});
