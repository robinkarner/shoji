// The pinboard's tool „Pfeil“ (r13-gk4; Robin N187; docs/runde13/n187/SPEZ.md §6.2, §6.4, A12): the tool after keys and buttons,
// the ONE card with points, the side a pull starts from and the side of its snap point.

import { describe, expect, it } from 'vitest';

import { type CanvasTool, endSide, escapeEndsTool, nearestSide, POINT_OUT, pointsCard, SNAP_CLEAR, SNAP_DOT, SNAP_HALO, sideDraftGeometry, snapDraft, toolAfter } from '@/core/canvas/arrowTool';
import { edgeGeometry } from '@/core/canvas/edges';

describe('the tool after an input (SPEZ §6.4)', () => {
  it('P and the button „Pfeil“ switch the arrow on and off', () => {
    expect(toolAfter('select', 'key-p')).toBe('arrow');
    expect(toolAfter('arrow', 'key-p')).toBe('select');
    expect(toolAfter('select', 'press-arrow')).toBe('arrow');
    expect(toolAfter('arrow', 'press-arrow')).toBe('select');
  });

  it('V, Esc, „Auswählen“ and a new card end the arrow and never switch it on', () => {
    for (const input of ['key-v', 'escape', 'press-select', 'create'] as const) {
      expect(toolAfter('arrow', input), input).toBe('select');
      expect(toolAfter('select', input), input).toBe('select');
    }
  });

  it('Esc belongs to the tool first only while the arrow is on', () => {
    expect(escapeEndsTool('arrow')).toBe(true);
    expect(escapeEndsTool('select')).toBe(false);
  });
});

describe('the one card with points (SPEZ §6.2, A12)', () => {
  it('without the arrow no card shows points – whatever is chosen, hovered or touched', () => {
    for (const touch of [false, true]) {
      expect(pointsCard({ tool: 'select', hovered: 'a', touched: 'b', touch })).toBeUndefined();
      expect(pointsCard({ tool: 'select', pulling: 'a', hovered: 'a', touch })).toBeUndefined();
    }
  });

  it('with the arrow: the card under the mouse, at the touch the card touched last', () => {
    expect(pointsCard({ tool: 'arrow', hovered: 'a', touched: 'b', touch: false })).toBe('a');
    expect(pointsCard({ tool: 'arrow', hovered: 'a', touched: 'b', touch: true })).toBe('b');
    expect(pointsCard({ tool: 'arrow', touch: false })).toBeUndefined();
    expect(pointsCard({ tool: 'arrow', hovered: 'a', touch: true })).toBeUndefined();
  });

  it('during a pull its source keeps them, wherever the pointer is', () => {
    const tool: CanvasTool = 'arrow';
    expect(pointsCard({ tool, pulling: 's', hovered: 't', touch: false })).toBe('s');
    expect(pointsCard({ tool, pulling: 's', touched: 't', touch: true })).toBe('s');
  });
});

describe('the side a pull starts from (SPEZ §6.4 „Startseite“)', () => {
  // a card of 200 × 100 at (0, 0)
  it('the side nearest to the press', () => {
    expect(nearestSide(0, 0, 200, 100, 100, 5)).toBe(0);
    expect(nearestSide(0, 0, 200, 100, 195, 50)).toBe(1);
    expect(nearestSide(0, 0, 200, 100, 100, 97)).toBe(2);
    expect(nearestSide(0, 0, 200, 100, 3, 50)).toBe(3);
    // the middle of a wide card: top and bottom are nearer than the sides
    expect(nearestSide(0, 0, 200, 100, 100, 49)).toBe(0);
    expect(nearestSide(0, 0, 200, 100, 100, 51)).toBe(2);
    // near a corner the nearer line decides
    expect(nearestSide(0, 0, 200, 100, 190, 8)).toBe(0);
    expect(nearestSide(0, 0, 200, 100, 196, 8)).toBe(1);
  });

  it('equal distances: top before right before bottom before left; a point outside counts by its distance to the lines', () => {
    expect(nearestSide(0, 0, 100, 100, 50, 50)).toBe(0);
    expect(nearestSide(0, 0, 100, 100, 100, 100)).toBe(1);
    expect(nearestSide(0, 0, 100, 100, 0, 100)).toBe(2);
    expect(nearestSide(0, 0, 200, 100, 230, 50)).toBe(1);
    expect(nearestSide(0, 0, 200, 100, 100, -20)).toBe(0);
  });

  it('the draft from that side’s middle, 6 outwards, to the pointer – also when the pointer lies behind the card', () => {
    expect(sideDraftGeometry(0, 0, 200, 100, 1, 500, 50)).toMatchObject({ x1: 206, y1: 50, x2: 500, y2: 50, length: 294 });
    expect(sideDraftGeometry(0, 0, 200, 100, 0, 100, -300)).toMatchObject({ x1: 100, y1: -6, x2: 100, y2: -300, length: 294 });
    // pulled from the right side to the left of the card: the line still starts on the right
    const g = sideDraftGeometry(0, 0, 200, 100, 1, -100, 50);
    expect([g.x1, g.y1, g.x2]).toEqual([206, 50, -100]);
    expect(g.angle).toBeCloseTo(Math.PI, 12);
  });
});

describe('the snap point of the target (SPEZ §6.4 „ein Einrastpunkt an der nächsten Kante“)', () => {
  it('lies at the side the connection ends at', () => {
    const t = { x: 400, y: 0, w: 200, h: 100 };
    // the source left of the target: the line ends at the target's left side
    const g = edgeGeometry(0, 0, 200, 100, t.x, t.y, t.w, t.h);
    expect(endSide(t.x, t.y, t.w, t.h, g.x2, g.y2)).toBe(3);
    const below = edgeGeometry(400, 300, 200, 100, t.x, t.y, t.w, t.h);
    expect(endSide(t.x, t.y, t.w, t.h, below.x2, below.y2)).toBe(2);
    const above = edgeGeometry(400, -300, 200, 100, t.x, t.y, t.w, t.h);
    expect(endSide(t.x, t.y, t.w, t.h, above.x2, above.y2)).toBe(0);
    const right = edgeGeometry(900, 0, 200, 100, t.x, t.y, t.w, t.h);
    expect(endSide(t.x, t.y, t.w, t.h, right.x2, right.y2)).toBe(1);
  });

  it('R13-GK4-G2: stands where that side’s point stands – its middle 9 screen px outside the side’s middle, at every zoom', () => {
    const t = { x: 400, y: 0, w: 200, h: 100 };
    expect(POINT_OUT).toBe(9);
    for (const zoom of [0.5, 0.72, 1, 2]) {
      const left = snapDraft(0, 50, t.x, t.y, t.w, t.h, 3, zoom);
      expect([left.sx, left.sy]).toEqual([400 - 9 / zoom, 50]);
      const top = snapDraft(500, -300, t.x, t.y, t.w, t.h, 0, zoom);
      expect([top.sx, top.sy]).toEqual([500, -9 / zoom]);
      const rightSide = snapDraft(900, 50, t.x, t.y, t.w, t.h, 1, zoom);
      expect([rightSide.sx, rightSide.sy]).toEqual([600 + 9 / zoom, 50]);
      const bottom = snapDraft(500, 400, t.x, t.y, t.w, t.h, 2, zoom);
      expect([bottom.sx, bottom.sy]).toEqual([500, 100 + 9 / zoom]);
      // the halo (radius 7 + 4 screen px) never reaches the card's text: at most 2 screen px over its edge (the text starts 12 in)
      expect((SNAP_DOT / 2 + SNAP_HALO - POINT_OUT) / zoom).toBeLessThanOrEqual(2 / zoom);
    }
  });

  it('R13-GK4-B3: the draft ends before the snap point’s halo, on the line towards its middle – the open head stands in front of it', () => {
    const t = { x: 400, y: 0, w: 200, h: 100 };
    const reach = SNAP_DOT / 2 + SNAP_HALO + SNAP_CLEAR;
    for (const zoom of [0.5, 1, 2]) {
      // straight from the left: the end lies `reach` screen px before the point's middle
      const s = snapDraft(206, 50, t.x, t.y, t.w, t.h, 3, zoom);
      expect(s.ey).toBeCloseTo(50, 9);
      expect(s.sx - s.ex).toBeCloseTo(reach / zoom, 9);
      expect(s.length).toBeCloseTo(s.sx - 206 - reach / zoom, 9);
      // oblique: on the line from the start to the point's middle, `reach` before it
      const o = snapDraft(100, 300, t.x, t.y, t.w, t.h, 3, zoom);
      const d = Math.hypot(o.sx - 100, o.sy - 300);
      expect(Math.hypot(o.sx - o.ex, o.sy - o.ey)).toBeCloseTo(reach / zoom, 9);
      expect(o.length).toBeCloseTo(d - reach / zoom, 9);
      const cross = (o.ex - 100) * (o.sy - 300) - (o.ey - 300) * (o.sx - 100);
      expect(Math.abs(cross)).toBeLessThan(1e-6);
    }
  });

  it('a start within the reach of the point draws no line (length 0, the end at the start)', () => {
    const s = snapDraft(385, 50, 400, 0, 200, 100, 3, 1);
    expect(s.length).toBe(0);
    expect([s.ex, s.ey]).toEqual([385, 50]);
  });
});
