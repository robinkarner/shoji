// 1.1-WN-GP1 (N370): after a new board width the
// cards follow the CSS glides' curve (layoutMotion layoutMove), so card, column, panel and the board's scroll move as one.
import { describe, expect, it } from 'vitest';

import { GLIDE_MS, glideEase, scrollBackAt } from '../../src/core/layout/boardScroll';

describe('glideEase: the cards’ progress along the CSS glides’ curve (1.1-WN-GP1)', () => {
  it('is the same progress the scroll glide takes (scrollBackAt, GLIDE_CURVE) at every frame of the glide', () => {
    for (let ms = 0; ms <= GLIDE_MS; ms += 4) {
      expect(glideEase(ms / GLIDE_MS)).toBeCloseTo(scrollBackAt(0, 1, ms, GLIDE_MS), 6);
    }
  });

  it('holds 0 before the start and 1 after the end (a frame timed before an animation’s start in the web)', () => {
    expect(glideEase(-0.2)).toBe(0);
    expect(glideEase(0)).toBe(0);
    expect(glideEase(1)).toBe(1);
    expect(glideEase(1.3)).toBe(1);
  });

  it('only moves forward: a card on it never runs back', () => {
    let last = 0;
    for (let t = 0; t <= 1.0001; t += 0.01) {
      const p = glideEase(t);
      expect(p).toBeGreaterThanOrEqual(last - 1e-9);
      expect(p).toBeLessThanOrEqual(1);
      last = p;
    }
  });
});
