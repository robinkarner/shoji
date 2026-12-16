// How wide the window „Zeitbereiche“ stands beside what opened it (r14-ko, KE4; core/layout/rangeWindow): never on the panel – wide, as
// wide as a column's window, as wide as the side holds, or not beside at all.

import { describe, expect, it } from 'vitest';

import { partWindowAtElement } from '../../src/core/layout/columnEditor';
import { RANGE_WINDOW, rangeWindowWidth } from '../../src/core/layout/rangeWindow';

const at = (x: number, width: number) => ({ x, y: 120, width, height: 700 });

describe('rangeWindowWidth', () => {
  it('beside the details at 1440 and 1024 wide, at 820 (iPad upright) as a column’s window', () => {
    expect(rangeWindowWidth(at(0, 384), 1440)).toBe(RANGE_WINDOW.wide);
    expect(rangeWindowWidth(at(0, 384), 1024)).toBe(RANGE_WINDOW.wide);
    expect(rangeWindowWidth(at(0, 384), 820)).toBe(RANGE_WINDOW.normal);
  });

  it('beside the sheet „Verschieben nach“ at 820: as wide as the side holds', () => {
    expect(rangeWindowWidth(at(72, 402), 820)).toBe(820 - 474 - 12);
  });

  it('a card in the middle at 820: neither side holds it', () => {
    expect(rangeWindowWidth(at(230, 360), 820)).toBeUndefined();
  });

  it('whatever the panel’s place: the window of that width stands beside it, never on it', () => {
    for (const [vw, w] of [
      [820, 360],
      [820, 402],
      [1024, 360],
      [1180, 402],
      [1440, 682],
    ] as const)
      for (let x = 0; x <= vw - w; x += 7) {
        const panel = at(x, w);
        const width = rangeWindowWidth(panel, vw);
        if (width === undefined) continue;
        const f = partWindowAtElement(panel, width, 520, 300, { width: vw, height: 820 }, { top: 60, free: 820 });
        const apart = f.left >= x + w || f.left + f.width <= x || f.top >= panel.y + panel.height || f.top + 520 <= panel.y;
        expect(apart, `${vw}: ${x}, ${w} breit → ${f.left} (${f.width})`).toBe(true);
        expect(f.left).toBeGreaterThanOrEqual(0);
        expect(f.left + f.width).toBeLessThanOrEqual(vw);
      }
  });
});
