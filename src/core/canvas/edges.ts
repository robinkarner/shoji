// Connections between pinboard cards (r13-z0 requirement 1; Auftrag runde13-zeichnen Z-E2, Z-E4, Z-E6; Robin N069 „Pfeile“): the
// geometry of a connection from one card's side to the other's – which sides face each other (chosen anew from the two cards'
// places), the two ends 6 world units before the sides' middles, angle and length, the arrow heads, the place of the label, the
// distance of a point from the line (hits), the rectangle around it (culling) and the connections of a set of cards (lift, group,
// removal). Pure TypeScript, deterministic. The per-frame functions (edgeGeometry, liftedScale, draftGeometry, rectIndexAt) are
// worklets: the live layer of the pinboard calls them from the SharedValues of the moving cards (CanvasEdges.tsx), the pull from a
// connection point from its gesture (CanvasEdgeTools.tsx) – 'worklet' first, plain numbers in, one small object out, constants read
// in the bodies (L-01). Requirements 4 to 7: the hit of a press (edgeAt), a new record and its label (newEdge, edgeLabelValue,
// editedEdge), the connections that go with removed cards (Z-E5) or move to a card put in another's place, the words for a screen
// reader and the ends in a `.canvas` file (Z-E7).

import { type Rect, rectsMeet } from './geometry';
import { canvasEdgeId } from './cardRules';
import { GESTURE } from '../physics/springs';
import { CANVAS_EDGE_LABEL_MAX_CHARS } from '../domain/limits';
import type { CanvasEdge, CanvasEdgeEnds, Id, Millis, SectionEdit } from '../domain/types';

/** The sides of a card (numbers, for worklets): 0 top, 1 right, 2 bottom, 3 left. */
export const SIDE_TOP = 0;
export const SIDE_RIGHT = 1;
export const SIDE_BOTTOM = 2;
export const SIDE_LEFT = 3;
export type EdgeSideCode = 0 | 1 | 2 | 3;
/** The sides as JSON Canvas names them (`fromSide`/`toSide`, MZD-32; Z-E7). */
export const SIDE_NAMES = ['top', 'right', 'bottom', 'left'] as const;

/** Z-E2: an end lies this far (world units) before the middle of its card's side. */
export const EDGE_GAP = 6;
/** Z-E2: the line's stroke and a chosen line's (world units – both scale with the zoom). */
export const EDGE_STROKE = 2;
export const EDGE_STROKE_CHOSEN = 3;
/** Z-E2: the arrow head – its length along the line and half its base (world units). */
export const EDGE_HEAD = 10;
export const EDGE_HEAD_HALF = 5;
/** Z-E2: below this zoom a connection shows no label. */
export const EDGE_LABEL_MIN_ZOOM = 0.4;
/** Z-E4: a press this close to a line (screen px, each side) hits it – the mouse and touch. */
export const EDGE_HIT_MOUSE = 8;
export const EDGE_HIT_TOUCH = 22;

/** One connection as drawn: both ends (world units), their sides, the line's angle (radians) and length, its middle. */
export interface EdgeGeometry {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  fromSide: EdgeSideCode;
  toSide: EdgeSideCode;
  angle: number;
  length: number;
  mx: number;
  my: number;
}

/**
 * The sides of two cards that face each other (Z-E2), the cards as rectangles (x, y, width, height): apart on an axis, the axis
 * with the larger gap decides (A right of B → A's left, B's right; above → bottom and top); overlapping on both axes, the axis on
 * which the centres lie farther apart in relation to the cards' sizes. Equal shares go to the horizontal sides.
 */
export function facingSides(ax: number, ay: number, aw: number, ah: number, bx: number, by: number, bw: number, bh: number): { from: EdgeSideCode; to: EdgeSideCode } {
  'worklet';
  const dx = bx + bw / 2 - (ax + aw / 2);
  const dy = by + bh / 2 - (ay + ah / 2);
  const gapX = Math.max(bx - (ax + aw), ax - (bx + bw));
  const gapY = Math.max(by - (ay + ah), ay - (by + bh));
  let horizontal: boolean;
  if (gapX > 0 || gapY > 0) horizontal = gapX >= gapY;
  else horizontal = Math.abs(dx) / Math.max(1, aw + bw) >= Math.abs(dy) / Math.max(1, ah + bh);
  if (horizontal) return dx >= 0 ? { from: 1, to: 3 } : { from: 3, to: 1 };
  return dy >= 0 ? { from: 2, to: 0 } : { from: 0, to: 2 };
}

/** The end on a side of a rectangle: the side's middle, EDGE_GAP outwards (x and y in one call: `axis` 0 = x, 1 = y). */
export function sideAnchor(x: number, y: number, w: number, h: number, side: EdgeSideCode, axis: 0 | 1): number {
  'worklet';
  const gap = EDGE_GAP;
  if (axis === 0) return side === 1 ? x + w + gap : side === 3 ? x - gap : x + w / 2;
  return side === 2 ? y + h + gap : side === 0 ? y - gap : y + h / 2;
}

/**
 * R13-Z0-B4: two cards closer than this on every axis (twice EDGE_GAP, world units) – touching, overlapping, or a lifted card grown
 * up to its neighbour – draw no line: its ends would cross, the line would run back through the gap and its head point past the
 * other card. The connection stays (its card menu lists it); it shows again once the cards are apart.
 */
export const EDGE_MIN_GAP = 2 * EDGE_GAP;

/**
 * The connection between two rectangles (world units): facing sides, both ends, angle, length and middle. Length 0 when the cards
 * lie closer than EDGE_MIN_GAP (nothing of it is drawn, no hit; R13-Z0-B4).
 */
export function edgeGeometry(ax: number, ay: number, aw: number, ah: number, bx: number, by: number, bw: number, bh: number): EdgeGeometry {
  'worklet';
  const sides = facingSides(ax, ay, aw, ah, bx, by, bw, bh);
  const x1 = sideAnchor(ax, ay, aw, ah, sides.from, 0);
  const y1 = sideAnchor(ax, ay, aw, ah, sides.from, 1);
  const x2 = sideAnchor(bx, by, bw, bh, sides.to, 0);
  const y2 = sideAnchor(bx, by, bw, bh, sides.to, 1);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const gap = Math.max(bx - (ax + aw), ax - (bx + bw), by - (ay + ah), ay - (by + bh));
  const length = gap >= EDGE_MIN_GAP ? Math.sqrt(dx * dx + dy * dy) : 0;
  return { x1, y1, x2, y2, fromSide: sides.from, toSide: sides.to, angle: Math.atan2(dy, dx), length, mx: (x1 + x2) / 2, my: (y1 + y2) / 2 };
}

/**
 * The line being drawn from a card to the pointer (Z-E3: a pull from a point, the target mode on a computer): from the side of
 * the card that faces the pointer, 6 before its middle, to the pointer itself (world units).
 */
export function draftGeometry(ax: number, ay: number, aw: number, ah: number, px: number, py: number): { x1: number; y1: number; x2: number; y2: number; angle: number; length: number } {
  'worklet';
  const side = facingSides(ax, ay, aw, ah, px, py, 0, 0).from;
  const x1 = sideAnchor(ax, ay, aw, ah, side, 0);
  const y1 = sideAnchor(ax, ay, aw, ah, side, 1);
  const dx = px - x1;
  const dy = py - y1;
  return { x1, y1, x2: px, y2: py, angle: Math.atan2(dy, dx), length: Math.sqrt(dx * dx + dy * dy) };
}

/**
 * r14-pw (E27, requirement 1): the sides of each card where a connection begins or ends as drawn – bits 1 << side (SIDE_TOP …
 * SIDE_LEFT), from facingSides of both cards' rectangles (`rectOf`: as drawn, with their heights); a connection drawn as nothing
 * (its cards closer than EDGE_MIN_GAP, R13-Z0-B4), to itself or to a card not drawn gives none. Cards without one are absent. The
 * surface computes it when cards or connections change (never per frame); a card's size pills leave such a side's middle free.
 */
export function edgeSidesOf(edges: Iterable<Pick<CanvasEdge, 'fromCardId' | 'toCardId'>>, rectOf: (id: Id) => Rect | undefined): Map<Id, number> {
  const out = new Map<Id, number>();
  for (const e of edges) {
    if (e.fromCardId === e.toCardId) continue;
    const a = rectOf(e.fromCardId);
    const b = rectOf(e.toCardId);
    if (!a || !b) continue;
    const g = edgeBetween(a, b);
    if (g.length <= 0) continue;
    out.set(e.fromCardId, (out.get(e.fromCardId) ?? 0) | (1 << g.fromSide));
    out.set(e.toCardId, (out.get(e.toCardId) ?? 0) | (1 << g.toSide));
  }
  return out;
}

/** The index of the topmost of `rects` (paint order: the last one is on top) that holds the point; -1 = none. */
export function rectIndexAt(rects: readonly Rect[], x: number, y: number): number {
  'worklet';
  for (let i = rects.length - 1; i >= 0; i--) {
    const r = rects[i];
    if (x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height) return i;
  }
  return -1;
}

/** The connection between two cards' rectangles. */
export function edgeBetween(a: Rect, b: Rect): EdgeGeometry {
  return edgeGeometry(a.x, a.y, a.width, a.height, b.x, b.y, b.width, b.height);
}

/**
 * The scale a card is drawn with while it moves (CanvasCardView): lifted 1.03, over the delete zone 0.7, vanishing 0.4 – the ends
 * of its connections sit at the sides of the card as drawn, scaled about its centre. One function for the card and its lines.
 */
export function liftedScale(lift: number, overZone: number, vanish: number): number {
  'worklet';
  return (1 + (GESTURE.liftScale - 1) * lift) * (1 - (1 - GESTURE.deleteHoverScale) * overZone) * (1 - (1 - GESTURE.vanishScale) * vanish);
}

/** One axis of a rectangle scaled by `s` about its centre: `part` 0 = the new start, 1 = the new size. */
export function scaledAbout(start: number, size: number, s: number, part: 0 | 1): number {
  'worklet';
  return part === 0 ? start + (size * (1 - s)) / 2 : size * s;
}

/** Arrow heads at the ends (`ends`): at the end only (default), at both, none. */
export function headAtEnd(ends: CanvasEdgeEnds): boolean {
  return ends !== 'none';
}
export function headAtStart(ends: CanvasEdgeEnds): boolean {
  return ends === 'both';
}

/**
 * The length of each arrow head on a line of `length` with `heads` heads (0, 1 or 2): EDGE_HEAD, shorter on a line too short for
 * its heads – two cards caught 16 apart leave a line of 4 – so a head never reaches back over the other card.
 */
export function headLength(length: number, heads: number): number {
  'worklet';
  if (heads <= 0) return 0;
  return Math.max(0, Math.min(EDGE_HEAD, length / heads));
}

/**
 * The visible line between the heads: from the start (moved by a head when there is one there) to the end (likewise). A line
 * no longer than its heads keeps its middle and no length.
 */
export function trimmedLine(g: EdgeGeometry, startHead: boolean, endHead: boolean): { x1: number; y1: number; x2: number; y2: number; length: number } {
  'worklet';
  const head = headLength(g.length, (startHead ? 1 : 0) + (endHead ? 1 : 0));
  const ux = g.length > 0 ? (g.x2 - g.x1) / g.length : 1;
  const uy = g.length > 0 ? (g.y2 - g.y1) / g.length : 0;
  const a = startHead ? head : 0;
  const b = endHead ? head : 0;
  if (g.length <= a + b) return { x1: g.mx, y1: g.my, x2: g.mx, y2: g.my, length: 0 };
  return { x1: g.x1 + ux * a, y1: g.y1 + uy * a, x2: g.x2 - ux * b, y2: g.y2 - uy * b, length: g.length - a - b };
}

/**
 * The three corners of an arrow head of length `head` (default EDGE_HEAD; its base keeps the proportion of EDGE_HEAD_HALF) whose
 * tip is (tx, ty), pointing along `angle` (radians): tip, then the base's two corners.
 */
export function headCorners(tx: number, ty: number, angle: number, head: number = EDGE_HEAD): [number, number, number, number, number, number] {
  const half = (head * EDGE_HEAD_HALF) / EDGE_HEAD;
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const bx = tx - ux * head;
  const by = ty - uy * head;
  return [tx, ty, bx - uy * half, by + ux * half, bx + uy * half, by - ux * half];
}

/** Z-E2: the label pill's width estimated from its characters (12 world units of type, padding and edge; world units). */
export function labelWidth(chars: number): number {
  'worklet';
  return chars * 6.6 + 14;
}

/**
 * Does the label fit on its line? Only then is it shown (a design rule of the build: between two cards close together the pill
 * would lie under their edges – the connection is drawn below every card); below 40 % zoom no label at all.
 */
export function labelFits(length: number, chars: number): boolean {
  'worklet';
  return chars > 0 && length >= labelWidth(chars);
}

/** Distance of a point from the segment (x1, y1)–(x2, y2) (hits, Z-E4: 8 screen px with the mouse, 22 at touch). */
export function distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  'worklet';
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2)) : 0;
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.sqrt((px - cx) * (px - cx) + (py - cy) * (py - cy));
}

/**
 * The rectangle around a connection (Z-E6: the culling asks it, not the cards' – a line between two cards outside the view that
 * crosses it stays drawn): both ends, the heads' half base and `margin` around (a label's half width, say).
 */
export function edgeHull(g: EdgeGeometry, margin = 0): Rect {
  const m = EDGE_HEAD_HALF + margin;
  const x = Math.min(g.x1, g.x2) - m;
  const y = Math.min(g.y1, g.y2) - m;
  return { x, y, width: Math.abs(g.x2 - g.x1) + 2 * m, height: Math.abs(g.y2 - g.y1) + 2 * m };
}

/** Does the connection meet the area (world units)? */
export function edgeMeets(g: EdgeGeometry, area: Rect, margin = 0): boolean {
  return rectsMeet(edgeHull(g, margin), area);
}

/** The connections that touch one of `cardIds` (a lift, a group, a removal of cards). */
export function edgesTouching<E extends Pick<CanvasEdge, 'fromCardId' | 'toCardId'>>(edges: Iterable<E>, cardIds: ReadonlySet<Id>): E[] {
  const out: E[] = [];
  for (const e of edges) if (cardIds.has(e.fromCardId) || cardIds.has(e.toCardId)) out.push(e);
  return out;
}

/** A connection with its geometry (the drawing of the resting layer). */
export interface DrawnEdge<E> {
  edge: E;
  geometry: EdgeGeometry;
}

/**
 * The connections the resting layer draws (Z-E5, Z-E6): both cards present (a connection whose card is missing – EDGE_CARD_MISSING
 * – is not drawn and stays in the data), not one the live layer draws (`live`, ids), the line meeting `area` (the culling's
 * rectangle; `undefined` = everywhere). `rectOf` gives a card's drawn rectangle.
 */
export function restingEdges<E extends Pick<CanvasEdge, 'id' | 'fromCardId' | 'toCardId'>>(
  edges: Iterable<E>,
  rectOf: (id: Id) => Rect | undefined,
  live: ReadonlySet<Id>,
  area?: Rect,
  margin = 0,
): DrawnEdge<E>[] {
  const out: DrawnEdge<E>[] = [];
  for (const e of edges) {
    if (live.has(e.id) || e.fromCardId === e.toCardId) continue;
    const a = rectOf(e.fromCardId);
    const b = rectOf(e.toCardId);
    if (!a || !b) continue;
    const g = edgeBetween(a, b);
    if (area && !edgeMeets(g, area, margin)) continue;
    out.push({ edge: e, geometry: g });
  }
  return out;
}

/**
 * Most connections the live layer moves at once (Risiken in Z0: „eine Obergrenze der lebenden Schicht als Konstante nach Messung,
 * Vorschlag 64“): the ones above it stay in the resting layer at their old place until the landing.
 */
export const LIVE_EDGES_MAX = 64;

/**
 * The connections the live layer draws while `moving` cards move (Z-E6): those touching them with both cards present, at most
 * `limit` (in the order of `edges`). Both layers ask this with the same input, so a line is always in exactly one of them.
 */
export function liveEdges<E extends Pick<CanvasEdge, 'fromCardId' | 'toCardId'>>(edges: Iterable<E>, has: (id: Id) => boolean, moving: ReadonlySet<Id>, limit = LIVE_EDGES_MAX): E[] {
  if (moving.size === 0) return [];
  const out: E[] = [];
  for (const e of edges) {
    if (out.length >= limit) break;
    if ((moving.has(e.fromCardId) || moving.has(e.toCardId)) && e.fromCardId !== e.toCardId && has(e.fromCardId) && has(e.toCardId)) out.push(e);
  }
  return out;
}

// ── hits, records and words (r13-z0 requirements 4 to 7) ──

/**
 * The drawn connection a press hits (Z-E4): the nearest whose line lies within `tolerance` of the point (world units – 8 screen px
 * with the mouse, 22 at touch, divided by the zoom); a connection drawn without a line (R13-Z0-B4) is never hit. Cards lie above
 * the lines and win – the caller asks them first.
 */
export function edgeAt<E>(drawn: Iterable<DrawnEdge<E>>, x: number, y: number, tolerance: number): DrawnEdge<E> | undefined {
  let best: DrawnEdge<E> | undefined;
  let bestD = tolerance;
  for (const d of drawn) {
    const g = d.geometry;
    if (g.length <= 0) continue;
    const dist = distanceToSegment(x, y, g.x1, g.y1, g.x2, g.y2);
    if (dist <= bestD) {
      best = d;
      bestD = dist;
    }
  }
  return best;
}

/** A new connection from one card to another (Z-E3): an arrow at the end, no label, no colour; its id from the pinboard and the pair. */
export function newEdge(canvasId: Id, fromCardId: Id, toCardId: Id, at: Millis): CanvasEdge {
  return { id: canvasEdgeId(canvasId, fromCardId, toCardId), canvasId, fromCardId, toCardId, ends: 'end', createdAt: at, updatedAt: at };
}

/**
 * A label as stored (Z-E2, Z-E4): one line (line breaks and tabs become spaces, runs of space one), trimmed, at most
 * CANVAS_EDGE_LABEL_MAX_CHARS characters (whole characters, never half a surrogate pair); empty = no label.
 */
export function edgeLabelValue(text: string): string | undefined {
  const line = text.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  if (line === '') return undefined;
  const chars = Array.from(line);
  return chars.length > CANVAS_EDGE_LABEL_MAX_CHARS ? chars.slice(0, CANVAS_EDGE_LABEL_MAX_CHARS).join('').trimEnd() : line;
}

/** A connection changed by an action: a new revision (a sync orders it after the old one). */
export function editedEdge(edge: CanvasEdge, change: Partial<Pick<CanvasEdge, 'ends' | 'label' | 'colorKey' | 'fromCardId' | 'toCardId'>>, at: Millis): CanvasEdge {
  const next: CanvasEdge = { ...edge, ...change, updatedAt: Math.max(at, edge.updatedAt + 1) };
  if (next.label === undefined) delete next.label;
  if (next.colorKey === undefined) delete next.colorKey;
  return next;
}

/** Z-E5: the connections that go with removed cards – their edits for the one undo entry (before → nothing). */
export function edgeRemovalEdits(edges: Iterable<CanvasEdge>, cardIds: ReadonlySet<Id>): SectionEdit<CanvasEdge>[] {
  return edgesTouching(edges, cardIds).map((e) => ({ id: e.id, before: e, after: null }));
}

/**
 * „Als Aufgabe anlegen …“ puts another card in a card's place (a note card becomes an item card, r12c/p17c): its connections go to
 * the new card – new records (the id follows the pair), the old ones removed, in the same entry. One that would join the new card
 * with itself or meet a connection the new card has already is dropped (its old record still goes: nothing is lost on undo).
 */
export function retargetedEdgeEdits(edges: Iterable<CanvasEdge>, fromId: Id, toId: Id, at: Millis): SectionEdit<CanvasEdge>[] {
  const all = [...edges];
  const taken = new Set(all.filter((e) => e.fromCardId !== fromId && e.toCardId !== fromId).map((e) => e.id));
  const out: SectionEdit<CanvasEdge>[] = [];
  for (const e of all) {
    if (e.fromCardId !== fromId && e.toCardId !== fromId) continue;
    out.push({ id: e.id, before: e, after: null });
    const from = e.fromCardId === fromId ? toId : e.fromCardId;
    const to = e.toCardId === fromId ? toId : e.toCardId;
    if (from === to) continue;
    const id = canvasEdgeId(e.canvasId, from, to);
    if (taken.has(id)) continue;
    taken.add(id);
    out.push({ id, before: null, after: { ...e, id, fromCardId: from, toCardId: to, createdAt: at, updatedAt: at } });
  }
  return out;
}

/** Z-E4 (screen reader): „Verbindung von „A“ nach „B““ – with the label after a comma. */
export function edgeAccessibleName(fromTitle: string, toTitle: string, label?: string): string {
  return `Verbindung von „${fromTitle}“ nach „${toTitle}“${label ? `, „${label}“` : ''}`;
}

/** JSON Canvas 1.0 (Z-E7, MZD-32): the ends as `fromEnd`/`toEnd` – an arrow where the connection shows one. */
export function canvasFileEnds(ends: CanvasEdgeEnds): { fromEnd: 'none' | 'arrow'; toEnd: 'none' | 'arrow' } {
  return { fromEnd: headAtStart(ends) ? 'arrow' : 'none', toEnd: headAtEnd(ends) ? 'arrow' : 'none' };
}
