// Pinboard gestures (r12c/p17b requirements 2 and 4, early check (c)/(d)): zoom about the pointer by wheel and pinch (the world
// point under the pointer resp. the focal point stays), wheel pan, the dragged card's position and its landing place.
// Property tests with fast-check, a fixed seed.

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { type Camera, screenToWorld, worldToScreen, ZOOM_MAX, ZOOM_MIN } from '../../src/core/canvas/geometry';
import { dragPosition, heldPosition, pinchCamera, WHEEL_MAX_PX, wheelPanCamera, wheelZoomCamera, wheelZoomFactor } from '../../src/core/canvas/gestures';
import { snapPosition } from '../../src/core/canvas/snapping';

const opts = (n = 400) => ({ numRuns: n, seed: 20261023 });
const coord = fc.double({ min: -50_000, max: 50_000, noNaN: true, noDefaultInfinity: true });
const zoom = fc.double({ min: ZOOM_MIN, max: ZOOM_MAX, noNaN: true, noDefaultInfinity: true });
const camera = fc.record({ x: coord, y: coord, zoom });
const point = fc.record({ x: fc.double({ min: 0, max: 2000, noNaN: true }), y: fc.double({ min: 0, max: 1200, noNaN: true }) });
const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));

describe('wheel: Ctrl/Cmd+wheel zooms about the pointer, the plain wheel pans', () => {
  it('a notch is × 1.2; in and out cancel; travel beyond 300 px per event counts as 300; non-numbers do nothing', () => {
    expect(wheelZoomFactor(-100)).toBeCloseTo(1.2, 12);
    expect(wheelZoomFactor(100)).toBeCloseTo(1 / 1.2, 12);
    expect(wheelZoomFactor(-37) * wheelZoomFactor(37)).toBeCloseTo(1, 12);
    expect(wheelZoomFactor(-10_000)).toBe(wheelZoomFactor(-WHEEL_MAX_PX));
    expect(wheelZoomFactor(Number.NaN)).toBe(1);
    // many small trackpad events zoom as far as one notch over the same travel
    let f = 1;
    for (let i = 0; i < 25; i++) f *= wheelZoomFactor(-4);
    expect(f).toBeCloseTo(wheelZoomFactor(-100), 12);
  });

  it('property: the world point under the pointer stays under it (inside the zoom limits)', () => {
    fc.assert(
      fc.property(camera, point, fc.double({ min: -300, max: 300, noNaN: true }), (cam, p, d) => {
        const before = screenToWorld(cam, p);
        const next = wheelZoomCamera(cam, p, d);
        const after = worldToScreen(next, before);
        expect(near(after.x, p.x, 1e-9)).toBe(true);
        expect(near(after.y, p.y, 1e-9)).toBe(true);
        expect(next.zoom).toBeGreaterThanOrEqual(ZOOM_MIN);
        expect(next.zoom).toBeLessThanOrEqual(ZOOM_MAX);
      }),
      opts(),
    );
  });

  it('the plain wheel moves the view by its travel in screen px; Shift turns a vertical wheel sideways', () => {
    const cam: Camera = { x: 100, y: 200, zoom: 2 };
    expect(wheelPanCamera(cam, 0, 120, false)).toEqual({ x: 100, y: 260, zoom: 2 }); // down: the content further down
    expect(wheelPanCamera(cam, 40, -80, false)).toEqual({ x: 120, y: 160, zoom: 2 });
    expect(wheelPanCamera(cam, 0, 120, true)).toEqual({ x: 160, y: 200, zoom: 2 });
    expect(wheelPanCamera(cam, 50, 0, true)).toEqual({ x: 125, y: 200, zoom: 2 }); // the browser sent deltaX already
    expect(wheelPanCamera(cam, Number.NaN, Number.NaN, false)).toEqual(cam);
  });
});

describe('pinch: two fingers zoom about their focal point and move the view with it', () => {
  it('property: the world point under the start focal point lies under the current focal point', () => {
    fc.assert(
      fc.property(camera, point, point, fc.double({ min: 0.05, max: 20, noNaN: true }), (start, f0, f1, scale) => {
        const anchor = screenToWorld(start, f0);
        const cam = pinchCamera(start, f0, f1, scale);
        const at = worldToScreen(cam, anchor);
        expect(near(at.x, f1.x, 1e-9)).toBe(true);
        expect(near(at.y, f1.y, 1e-9)).toBe(true);
      }),
      opts(),
    );
  });

  it('scale 1 without movement changes nothing; an invalid scale counts as 1; the zoom is clamped', () => {
    const start: Camera = { x: 10, y: 20, zoom: 1 };
    expect(pinchCamera(start, { x: 300, y: 200 }, { x: 300, y: 200 }, 1)).toEqual(start);
    expect(pinchCamera(start, { x: 300, y: 200 }, { x: 300, y: 200 }, Number.NaN)).toEqual(start);
    expect(pinchCamera(start, { x: 0, y: 0 }, { x: 0, y: 0 }, 100).zoom).toBe(ZOOM_MAX);
    expect(pinchCamera(start, { x: 0, y: 0 }, { x: 0, y: 0 }, 0.001).zoom).toBe(ZOOM_MIN);
  });
});

describe('a dragged card: under the pointer, caught edges hold, the release lands on the snapped place', () => {
  it('the pointer travel divided by the zoom', () => {
    expect(dragPosition({ x: 100, y: 50 }, { x: 400, y: 300 }, { x: 460, y: 240 }, 2)).toEqual({ x: 130, y: 20 });
    expect(dragPosition({ x: 100, y: 50 }, { x: 0, y: 0 }, { x: 10, y: 10 }, 0)).toEqual({ x: 110, y: 60 }); // no zoom = 1
  });

  it('held: a caught axis stands on the edge, a free axis follows the pointer exactly; the release takes the snap', () => {
    const others = [{ x: 0, y: 0, width: 240, height: 96 }];
    const raw = { x: 244.3, y: 131.7 }; // 4.3 px right of the other card's right edge: caught; y free (no edge within 6 px)
    const snap = snapPosition({ ...raw, width: 240, height: 96 }, others, 1);
    expect(snap.caughtX).toBe(true);
    expect(snap.x).toBe(240);
    expect(snap.caughtY).toBe(false);
    expect(snap.y).toBe(128); // the grid at the release
    expect(heldPosition(raw, snap)).toEqual({ x: 240, y: 131.7 });
  });
});
