// Aligning a dragged card (r12c/p17a requirement 3, KONZEPT-LEINWAND §4 „Ausrichten statt Raster-Zwang“): its edges catch the
// edges of other cards and the 16-px spacing next to them within 6 screen px (at any zoom the same feel under the pointer); with
// Alt held nothing is caught. Where nothing catches, the card lies on the 8-px grid of the data model. Returns the position and
// the guide lines to draw. Pure TypeScript, deterministic; a worklet (a drag asks per frame, 17b): constants in the body (L-01),
// no calls of functions that are not worklets.
//
// Per axis on its own (x from left and right edges, y from top and bottom edges) – so the result does not depend on the order the
// axes are looked at, and snapping is idempotent: a position it returns is returned again unchanged.
//   candidates for x: other.left, other.right (edges meet), other.left − width, other.right − width (edges in line), and the gaps
//   other.right + 16, other.left − 16 − width; all rounded to whole numbers (positions are whole numbers in the data).
//   x near a candidate (≤ 6 px / zoom) → the nearest candidate (a tie → the smaller one); else the grid point of x, and if that
//   grid point itself is near a candidate, that candidate (so the grid never lands just beside an edge it would catch next time).

import type { Rect } from './geometry';

/** Catch distance in screen px (KONZEPT-LEINWAND §4); snapPosition carries the same number in its body (worklet). */
export const SNAP_DISTANCE_PX = 6;
/** Spacing between neighbouring cards that is caught, world units. */
export const SNAP_GAP = 16;

/** A guide line: at world coordinate `at` on `axis` ('x' = a vertical line), drawn from `from` to `to` along the other axis. */
export interface SnapGuide {
  axis: 'x' | 'y';
  at: number;
  from: number;
  to: number;
  /** 'edge' = edges in line or meeting; 'gap' = the 16-px spacing (the line marks the gap's middle). */
  kind: 'edge' | 'gap';
}

export interface SnapResult {
  x: number;
  y: number;
  /** Did an edge or gap catch the axis (else the grid placed it)? */
  caughtX: boolean;
  caughtY: boolean;
  guides: SnapGuide[];
}

/**
 * Where the card `moving` (its rectangle at the raw drag position, world units) comes to lie among the cards `others` (the
 * dragged cards themselves not among them; the caller passes the cards in view) at `zoom`. `disabled` (Alt held) = grid only.
 */
export function snapPosition(moving: Rect, others: readonly Rect[], zoom: number, disabled = false): SnapResult {
  'worklet';
  const grid = 8;
  const gap = 16;
  const reach = 6 / (zoom > 0 && Number.isFinite(zoom) ? zoom : 1);
  const toGrid = (v: number) => {
    const g = Math.round(v / grid) * grid;
    return g === 0 ? 0 : g;
  };
  // candidate positions for one axis: [position, other index, kind]
  const candidates = (axisX: boolean): [number, number, 'edge' | 'gap'][] => {
    const out: [number, number, 'edge' | 'gap'][] = [];
    const size = axisX ? moving.width : moving.height;
    for (let i = 0; i < others.length; i++) {
      const o = others[i];
      const lo = axisX ? o.x : o.y;
      const hi = lo + (axisX ? o.width : o.height);
      out.push([Math.round(lo), i, 'edge'], [Math.round(hi), i, 'edge'], [Math.round(lo - size), i, 'edge'], [Math.round(hi - size), i, 'edge']);
      out.push([Math.round(hi + gap), i, 'gap'], [Math.round(lo - gap - size), i, 'gap']);
    }
    return out;
  };
  const nearest = (v: number, list: [number, number, 'edge' | 'gap'][]): number | undefined => {
    let best: number | undefined;
    for (const [p] of list) {
      const d = Math.abs(p - v);
      if (d > reach) continue;
      if (best === undefined || d < Math.abs(best - v) || (d === Math.abs(best - v) && p < best)) best = p;
    }
    return best;
  };
  const axis = (v: number, axisX: boolean): { at: number; caught: boolean; list: [number, number, 'edge' | 'gap'][] } => {
    if (disabled || others.length === 0) return { at: toGrid(v), caught: false, list: [] };
    const list = candidates(axisX);
    const direct = nearest(v, list);
    if (direct !== undefined) return { at: direct, caught: true, list };
    const g = toGrid(v);
    const viaGrid = nearest(g, list);
    return viaGrid !== undefined ? { at: viaGrid, caught: true, list } : { at: g, caught: false, list };
  };
  const sx = axis(moving.x, true);
  const sy = axis(moving.y, false);
  const guides: SnapGuide[] = [];
  // guides: every other card one of whose candidates is the chosen position, one line per coordinate and kind, spanning the card
  // at its final place and that other card
  const placed = { x: sx.at, y: sy.at, width: moving.width, height: moving.height };
  const addGuides = (axisX: boolean, at: number, list: [number, number, 'edge' | 'gap'][]) => {
    const size = axisX ? moving.width : moving.height;
    const lines = new Map<string, SnapGuide>();
    for (const [p, i, kind] of list) {
      if (p !== at) continue;
      const o = others[i];
      const oLo = axisX ? o.x : o.y;
      const oHi = oLo + (axisX ? o.width : o.height);
      // the line lies on the shared edge, or in the middle of the gap
      let line: number;
      if (kind === 'gap') line = Math.round(oHi + gap) === at ? oHi + gap / 2 : oLo - gap / 2;
      else if (Math.round(oLo) === at || Math.round(oHi) === at) line = at;
      else line = at + size;
      const mLo = axisX ? placed.y : placed.x;
      const mHi = mLo + (axisX ? placed.height : placed.width);
      const pLo = axisX ? o.y : o.x;
      const pHi = pLo + (axisX ? o.height : o.width);
      const key = `${kind}:${line}`;
      const prev = lines.get(key);
      const from = Math.min(mLo, pLo, prev ? prev.from : Infinity);
      const to = Math.max(mHi, pHi, prev ? prev.to : -Infinity);
      lines.set(key, { axis: axisX ? 'x' : 'y', at: line, from, to, kind });
    }
    for (const g of lines.values()) guides.push(g);
  };
  if (sx.caught) addGuides(true, sx.at, sx.list);
  if (sy.caught) addGuides(false, sy.at, sy.list);
  return { x: sx.at, y: sy.at, caughtX: sx.caught, caughtY: sy.caught, guides };
}
