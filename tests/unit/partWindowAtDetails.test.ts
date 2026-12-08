// r14-kf (Auftrag runde14-1.0.2-teil-c Paket KF, E33): the window of a column's part opened from the details' links stands at the
// details by the menus' rule (partWindowAtElement over placeMenuAtElement): beside them on the side with more room, never on them
// (an overlap of at most 0.5 px), the head bar kept free; clamped only where nothing fits; its height the measured one, growing to
// the room's bottom.

import { describe, expect, it } from 'vitest';

import { PART_WINDOW_LIFT, partWindowAtElement, partWindowReserve } from '../../src/core/layout/columnEditor';
import type { AnchorRect } from '../../src/core/layout/menuPlacement';

const overlap = (a: AnchorRect, b: AnchorRect) => {
  const x = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const y = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return x > 0 && y > 0 ? Math.min(x, y) : 0;
};

describe('partWindowAtElement (r14-kf, E33)', () => {
  const vp = { width: 1440, height: 900 };

  it('board at 1440, details left (16–384, under the 56-px head bar): the window right beside them, below the bar', () => {
    const details = { x: 0, y: 56, width: 384, height: 844 };
    const f = partWindowAtElement(details, 380, 420, 300, vp, { top: 56, free: 900 });
    expect(f.side).toBe('right');
    expect(f.left).toBe(388);
    expect(f.top).toBeGreaterThanOrEqual(64);
    expect(overlap(details, { x: f.left, y: f.top, width: f.width, height: 420 })).toBeLessThanOrEqual(0.5);
    // it may grow to the whole room, moving up (its list scrolls beyond; until r14-kr2 only down to the edge from where it stood)
    expect(f.maxHeight).toBe(900 - 8 - 64);
  });

  // Nachbesserung r14-kr2 (R14-KR2-G1; E57 (2), Robin N257 „muss man schon voll bedienen können“): opened low in the calendar's tray
  describe('beside the tray from a button far down: the window moves up until its content is whole', () => {
    for (const [name, vw, vh] of [
      ['iPad across 1180 × 820', 1180, 820],
      ['iPad across 1366 × 1024', 1366, 1024],
      ['mouse 1440 × 900', 1440, 900],
      ['mouse 1366 × 768', 1366, 768],
    ] as const) {
      const tray = { x: 0, y: 122, width: 248, height: vh - 122 };
      const button = { x: 91, y: vh - 78, width: 106, height: 44 };
      const at = (measured: number | undefined, held = 0) => partWindowAtElement(tray, 380, measured, 300, { width: vw, height: vh }, { top: 122, free: vh }, button, held);
      const room = vh - 8 - 130;

      it(`${name}: whole at every height up to the room's, then from its top to its bottom edge`, () => {
        for (const h of [undefined, 266, 314, 328, 362, 410, room, room + 200]) {
          const f = at(h);
          const height = Math.min(h ?? 300, f.maxHeight);
          expect(f.side).toBe('right');
          // the height it may take never holds it lower than its content (that cut the list to 10 of 56 px)
          expect(f.maxHeight).toBe(room);
          expect(f.top).toBeGreaterThanOrEqual(130);
          expect(f.top + height).toBeLessThanOrEqual(vh - 8);
          if (h !== undefined && h >= room) expect(f.top).toBe(130);
        }
      });

      // Sammelrunde Los 1.0.2-D (R14-KR2-B3): the „+“ stays under the pointer while three rows are added
      it(`${name}: opened with the room for three more rows it stays where it is while they come`, () => {
        for (const touch of [false, true]) {
          const row = touch ? 48 : 34;
          expect(partWindowReserve(touch)).toBe(3 * row);
          const opened = 266;
          const held = opened + partWindowReserve(touch);
          const tops = [0, 1, 2, 3].map((n) => at(opened + n * row, held).top);
          expect(new Set(tops).size, `${touch ? 'touch' : 'mouse'}: ${tops.join(', ')}`).toBe(1);
          // whole in the window from the first frame to the last, and the fourth row moves it as before
          expect(tops[0] + opened + 3 * row).toBeLessThanOrEqual(vh - 8);
          expect(at(opened + 4 * row, held).top).toBe(Math.max(130, tops[0] - row));
        }
      });

      it(`${name}: getting lower again it stays where it was, getting taller it moves up`, () => {
        // the suggestion closed with the first category (328 → 266), the next two fill it up again and go beyond
        expect(at(266, 328).top).toBe(at(328).top);
        expect(at(314, 328).top).toBe(at(328).top);
        expect(at(362, 362).top).toBe(at(328).top - 34);
      });
    }
  });

  it('clamped (no room beside): it grows up from the bottom edge too', () => {
    const details = { x: 380, y: 56, width: 440, height: 1124 };
    const f = partWindowAtElement(details, 380, 700, 300, { width: 820, height: 1180 }, { top: 56, free: 1180 });
    expect(f.side).toBe('clamped');
    expect(f.maxHeight).toBe(1180 - 8 - 64);
    expect(f.top + 700).toBeLessThanOrEqual(1180 - 8);
  });

  it('calendar at 1440, details right: the window left beside them', () => {
    const details = { x: 1056, y: 56, width: 384, height: 844 };
    const f = partWindowAtElement(details, 380, 300, 300, vp, { top: 56, free: 900 });
    expect(f.side).toBe('left');
    expect(f.left + f.width).toBe(1056 - 4);
  });

  it('a short window over a low panel (the pinboard’s overlay with room below): under it', () => {
    const details = { x: 1000, y: 80, width: 400, height: 300 };
    const f = partWindowAtElement(details, 380, 200, 300, vp, { top: 56, free: 900 });
    expect(f.side).toBe('below');
    expect(f.top).toBe(384);
  });

  it('no room anywhere (the iPad held upright, details over most of the width): clamped, at least 8 from the edges', () => {
    const details = { x: 380, y: 56, width: 440, height: 1124 };
    const f = partWindowAtElement(details, 380, 500, 300, { width: 820, height: 1180 }, { top: 56, free: 1180 });
    expect(f.side).toBe('clamped');
    expect(f.left).toBeGreaterThanOrEqual(8);
    expect(f.top).toBeGreaterThanOrEqual(64);
  });

  it('measured taller than the room: placed with the room’s height, its list scrolls', () => {
    const details = { x: 0, y: 56, width: 384, height: 844 };
    const f = partWindowAtElement(details, 380, 2000, 300, vp, { top: 56, free: 900 });
    expect(f.top).toBe(64);
    expect(f.maxHeight).toBe(900 - 8 - 64);
  });

  it('beside the details at the link’s height (its title on the link’s line), kept whole in the room', () => {
    const details = { x: 0, y: 56, width: 384, height: 844 };
    const link = { x: 270, y: 285, width: 100, height: 24 };
    const f = partWindowAtElement(details, 380, 300, 300, vp, { top: 56, free: 900 }, link);
    expect(f.side).toBe('right');
    expect(f.top).toBe(285 + 12 - PART_WINDOW_LIFT);
    // a link low in the details: the window ends at the bottom edge instead
    const low = partWindowAtElement(details, 380, 300, 300, vp, { top: 56, free: 900 }, { ...link, y: 860 });
    expect(low.top).toBe(900 - 8 - 300);
    // under or over the details the link changes nothing
    const short = { x: 1000, y: 80, width: 400, height: 300 };
    expect(partWindowAtElement(short, 380, 200, 300, vp, { top: 56, free: 900 }, link).top).toBe(384);
  });

  it('before it is measured: the estimate', () => {
    const details = { x: 0, y: 56, width: 384, height: 844 };
    const f = partWindowAtElement(details, 380, undefined, 300, vp, { top: 56, free: 900 });
    // centred on the details' part in view (R14-MF-G2)
    expect(f.top).toBe(Math.round((56 + 900) / 2 - 150));
  });
});
