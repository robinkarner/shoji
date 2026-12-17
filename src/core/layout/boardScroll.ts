// Sideways scroll of the board (r12s/p11, N025
//). When the columns do not fit beside each other at their least width, the board shows every column
// and scrolls sideways instead of hiding some (Runde 11 D8 is overturned there). The KW column stays as a frozen pane on the left,
// the heads stay on top. These are the pure rules the drag controller (UI thread) and the board share: whether the board scrolls
// sideways, where a point of the screen lies in the board's content (world coordinates), how far it can scroll, and the sideways
// auto-scroll band of a drag. Every function runs as a worklet too.

import { autoScrollVelocity } from '../physics/autoScroll';
import { type BoardMetrics, COLUMN_GAP, columnsThatFit } from './breakpoints';

/**
 * Width of every column when the columns do not fit side by side at their least width and the board scrolls sideways – the
 * Leitung's decision 4 (c) after the early review (P11-B3, P11-B10): „nicht alle Spalten auf die Mindestbreite, sondern die
 * Standardbreite, solange sie passt, sonst so breit, dass ganze Spalten sichtbar bleiben (lesbare Titel), nie unter der
 * Mindestbreite“. As many columns as fit whole at the pointer's least width (columnsThatFit: 168 px with a mouse, 150 px at the
 * touch) share the board's visible width: at offset 0 they stand whole between the KW column and the right edge, and not one pixel
 * of the next column shows – the last of them ends min(margin, gap) before the edge (rounded up, so the next one begins at the edge
 * or beyond it). The same width as a board that shows exactly these columns, give or take the rounding (+0…2 px with the 16-px
 * margin: its last column ends a gap before the edge instead of a margin, ±1 px with the 8-px margin) – a column added beyond the
 * edge leaves the others as they are, instead of squeezing all of them to the least width (P11-B10). Never under the least width,
 * never over the standard width (320–640 px, always wider than this). `view` = the board's visible width: the window without the
 * details beside it and without a classic scroll bar drawn inside the board (15 px in Windows Chrome, else 0).
 */
export function overflowColumnWidth(view: number, stdColumnWidth: number, metrics: BoardMetrics): number {
  const k = columnsThatFit(view, metrics);
  const air = Math.min(metrics.margin, COLUMN_GAP);
  const fill = Math.ceil((view - metrics.kwWidth - metrics.margin - air - (k - 1) * COLUMN_GAP) / k);
  return Math.max(metrics.minColumnWidth, Math.min(stdColumnWidth, fill));
}

/** The board scrolls sideways: its content is `contentWidth` wide, the frozen pane covers the viewport's first `frozenLeft` px. */
export interface SideScroll {
  contentWidth: number;
  frozenLeft: number;
}

/**
 * Sideways scroll of a board whose content is `contentWidth` wide in a viewport `viewportWidth` wide; null when everything fits
 * (half a pixel of rounding is no overflow). `frozenLeft` = width of the frozen KW column.
 */
export function sideScrollOf(contentWidth: number, viewportWidth: number, frozenLeft: number): SideScroll | null {
  'worklet';
  if (!(viewportWidth > 0) || contentWidth <= viewportWidth + 0.5) return null;
  return { contentWidth, frozenLeft: Math.max(0, Math.min(frozenLeft, viewportWidth)) };
}

/** Largest sideways scroll offset: content beyond the viewport (0 without sideways scroll). */
export function maxScrollX(side: SideScroll | null, viewportWidth: number): number {
  'worklet';
  return side ? Math.max(0, side.contentWidth - viewportWidth) : 0;
}

/**
 * Largest scroll offset up and down (r13-g13): the rows (`totalHeight`), the room below the last row (`endReserve`, the touch
 * board's space above the floating „+“) and a sideways scroll bar (`barBottom`, web) minus the visible rows' height
 * (`scrollAreaH`, without the column heads).
 */
export function maxScrollY(totalHeight: number, endReserve: number, barBottom: number, scrollAreaH: number): number {
  'worklet';
  return Math.max(0, totalHeight + endReserve + barBottom - scrollAreaH);
}

/** A scroll offset moved by `v` px/s over `dtMs`, held within 0 … `max`. */
export function scrollStep(offset: number, v: number, dtMs: number, max: number): number {
  'worklet';
  return Math.max(0, Math.min(Math.max(0, max), offset + (v * dtMs) / 1000));
}

/**
 * Content x (world coordinate) of a point `localX` px from the viewport's left edge at sideways offset `scrollX`. What lies under
 * the frozen pane or beyond the viewport's end is hidden: `clamp` = the nearest visible content x (a ghost's centre over the KW
 * column targets the first visible column), otherwise NaN (a pointer over the KW column hits no delete zone and no compartment –
 * every rectangle test with NaN is false). Without sideways scroll every point counts as it is.
 */
export function contentX(localX: number, scrollX: number, side: SideScroll | null, viewEnd: number, clamp: boolean): number {
  'worklet';
  if (!side) return localX + scrollX;
  const lo = side.frozenLeft;
  const hi = Math.max(lo, viewEnd);
  if (localX >= lo && localX <= hi) return localX + scrollX;
  if (!clamp) return NaN;
  return (localX < lo ? lo : hi) + scrollX;
}

/** Air beside a card the board brings into view sideways (keyboard drag, selection): one gap between two columns. */
export const REVEAL_SIDE_AIR = COLUMN_GAP;

/**
 * Smallest sideways scroll that brings the content span `left` … `left + width` (a card, with REVEAL_SIDE_AIR on both sides)
 * between the frozen KW pane and `viewEnd`, where the visible room ends (requirement 1 „Tastatur-Drag … auch waagrecht“; the
 * selection brought into view): the viewport's right edge – or, r13-ts1 (TS1-E3a), the inner edge of an overlay standing over the
 * board at the right. `viewportWidth` (default `viewEnd`) is the viewport's width: the largest offset counts from it. undefined
 * when it is in view already, when the board does not scroll sideways, or for less than a pixel. A span wider than the room shows
 * its left edge.
 */
export function revealScrollX(left: number, width: number, scrollX: number, side: SideScroll | null, viewEnd: number, viewportWidth: number = viewEnd): number | undefined {
  if (!side) return undefined;
  const lo = left - REVEAL_SIDE_AIR;
  const hi = left + width + REVEAL_SIDE_AIR;
  const room = viewEnd - side.frozenLeft;
  let x = scrollX;
  if (hi - lo > room || lo < scrollX + side.frozenLeft) x = lo - side.frozenLeft;
  else if (hi > scrollX + viewEnd) x = hi - viewEnd;
  x = Math.max(0, Math.min(maxScrollX(side, viewportWidth), x));
  return Math.abs(x - scrollX) < 1 ? undefined : x;
}

/**
 * r13-ts1 (TS1-E3a): the room a board that scrolls sideways must keep after its last column so that the content span ending at
 * `right` (a card in a right column) can lie whole before `viewEnd` – the inner edge of an overlay at the right, with REVEAL_SIDE_AIR
 * – whole pixels, 0 when its largest offset (from `viewportWidth`) reaches that already or when it does not scroll sideways.
 */
export function revealRoom(right: number, side: SideScroll | null, viewEnd: number, viewportWidth: number): number {
  if (!side) return 0;
  return Math.max(0, Math.ceil(right + REVEAL_SIDE_AIR - viewEnd - maxScrollX(side, viewportWidth)));
}

/** r13-ts1 (TS1-E3a): the sideways scroll with `room` px more after the last column; a board that fits (null) gets none. */
export function withEndRoom(side: SideScroll | null, room: number): SideScroll | null {
  return side && room > 0 ? { contentWidth: side.contentWidth + room, frozenLeft: side.frozenLeft } : side;
}

/** Screen x of a content x: the inverse of `contentX` for a visible point (the ghost lands where its slot is drawn). */
export function screenX(contentLeft: number, originX: number, scrollX: number): number {
  'worklet';
  return originX + contentLeft - scrollX;
}

/**
 * Sideways auto-scroll of a drag (requirement 1, „Rand-Verweilen auch waagrecht“): the same cubic band as the vertical one
 * (core/physics/autoScroll), its left edge at the frozen pane – the hand that pushes a card against the KW column scrolls left,
 * against the right edge right. 0 without sideways scroll. `localX` from the viewport's left edge, `viewEnd` its width.
 */
export function sideAutoScrollVelocity(localX: number, side: SideScroll | null, viewEnd: number, zone: number, vmax: number): number {
  'worklet';
  if (!side) return 0;
  return autoScrollVelocity(localX, side.frozenLeft, viewEnd, zone, vmax);
}

/**
 * The glide curve of the web transitions (ui/theme/webTransition: cubic-bezier(0.2, 0, 0, 1)), as numbers: the one source for the
 * CSS string and for glides driven by script (P11-B6, below).
 */
export const GLIDE_CURVE = [0.2, 0, 0, 1] as const;
/** The glide's duration (BM-09, N037): one source for the web transitions and the native glides (r13-kb1). */
export const GLIDE_MS = 260;

/** y of the CSS cubic-bezier (x1, y1, x2, y2) at progress x (0…1): x(u) solved by bisection, deterministic. */
function cubicBezierAt(x: number, x1: number, y1: number, x2: number, y2: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bez = (u: number, a: number, b: number) => 3 * (1 - u) * (1 - u) * u * a + 3 * (1 - u) * u * u * b + u * u * u;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (bez(mid, x1, x2) < x) lo = mid;
    else hi = mid;
  }
  return bez((lo + hi) / 2, y1, y2);
}

/**
 * 1.1-WN-GP1 (N370: the board ran one way, then back): progress (0 … 1) along GLIDE_CURVE – the CSS glides' cubic-bezier – at
 * `t` (0 … 1 of the glide's time), held at 0 before the start and at 1 after the end (as weekStepEase: a frame can be timed before
 * an animation's start in the web). After a new board width the cards follow it (Board publish, layoutMotion layoutMove), so a card,
 * its column, the panel and the board's scroll move as one: their sum moves one way. A worklet (Reanimated's easing).
 */
export function glideEase(t: number): number {
  'worklet';
  const x = Math.max(0, Math.min(1, t));
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const x1 = GLIDE_CURVE[0];
  const y1 = GLIDE_CURVE[1];
  const x2 = GLIDE_CURVE[2];
  const y2 = GLIDE_CURVE[3];
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 30; i++) {
    const u = (lo + hi) / 2;
    if (3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u < x) lo = u;
    else hi = u;
  }
  const u = (lo + hi) / 2;
  return 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u;
}

/**
 * P11-B6: a new layout that ends the board's sideways overflow – or shortens it – while the board stands beyond its new end (the
 * details closed after scrolling to the right, 7 columns at 1440): the browser would clamp the offset in that commit and the content
 * jump back against the glide of the lanes (54 px one way, then 24 px the other). Instead the board keeps the old sideways content
 * and eases the offset to the new end with the glide's duration and curve – lanes and offset move in the same frames, one way.
 * True when the offset `offset` lies more than half a pixel beyond the new end `newMax` and a last sideways state exists.
 */
export function needsScrollBack(offset: number, newMax: number, hadSide: boolean): boolean {
  return hadSide && offset > newMax + 0.5;
}

/** The eased offset `elapsedMs` into a scroll-back from `from` to `to` over `durationMs` (GLIDE_CURVE). */
export function scrollBackAt(from: number, to: number, elapsedMs: number, durationMs: number): number {
  if (durationMs <= 0 || elapsedMs >= durationMs) return to;
  const p = cubicBezierAt(Math.max(0, elapsedMs) / durationMs, GLIDE_CURVE[0], GLIDE_CURVE[1], GLIDE_CURVE[2], GLIDE_CURVE[3]);
  return from + (to - from) * p;
}
