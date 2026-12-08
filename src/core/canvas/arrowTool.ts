// The pinboard's tool „Pfeil“ (r13-gk4; Robin N187 „Die Pfeile sind eher als optionales Tool irgendwo aufzufinden, aber nicht
// ständig bei jeder Pinwand die 4 Punkte da. Das ergibt keinen Sinn.“; docs/runde13/n187/SPEZ.md §6.2, §6.4): which tool is on
// after a key or a button, which ONE card shows its four connection points, and from which side of a card a pull starts (the side
// nearest to the press). Without the tool no card ever shows points – not when chosen, hovered or chosen with others.
// Pure TypeScript, deterministic. nearestSide and sideDraftGeometry are worklets: the pull's gesture calls them (plain numbers in,
// one small object out, constants read in the bodies, L-01).

import type { Id } from '../domain/types';
import { type EdgeSideCode, sideAnchor } from './edges';

/** The tools of the pinboard's toolbar that stay on: „Auswählen“ (V) and „Pfeil“ (P). */
export type CanvasTool = 'select' | 'arrow';

/**
 * What changes the tool: the keys P, V and Esc, a press on „Pfeil“ or „Auswählen“ in the toolbar, and a press on one of the
 * buttons that put a new card there („Notiz“, „Dokument“, „Bild“ – the new card is written in, which the arrow does not do).
 */
export type ToolInput = 'key-p' | 'key-v' | 'escape' | 'press-arrow' | 'press-select' | 'create';

/**
 * The tool after an input (SPEZ §6.4 „An: Knopf, Taste P; aus: Esc, P, ein anderes Werkzeug“): P and the button „Pfeil“ switch
 * the arrow on and off, V, Esc, „Auswählen“ and a new card end it. The arrow stays on between pulls („bleibt an für mehrere Pfeile
 * hintereinander“) – a pull is no input here.
 */
export function toolAfter(tool: CanvasTool, input: ToolInput): CanvasTool {
  switch (input) {
    case 'key-p':
    case 'press-arrow':
      return tool === 'arrow' ? 'select' : 'arrow';
    case 'key-v':
    case 'escape':
    case 'press-select':
    case 'create':
      return 'select';
  }
}

/** Esc belongs to the tool first: while the arrow is on it ends the arrow, before it lets go of a choice or leaves the surface. */
export function escapeEndsTool(tool: CanvasTool): boolean {
  return tool === 'arrow';
}

export interface PointsInput {
  tool: CanvasTool;
  /** The card a pull runs from: it keeps its points until the release (the pulled point is filled). */
  pulling?: Id;
  /** The card under the mouse (canvasHover). */
  hovered?: Id;
  /** The card last touched (a tap or the press of a pull at the touch – no hover there). */
  touched?: Id;
  touch: boolean;
}

/**
 * The ONE card that shows its four points (SPEZ §6.2, §6.4, A12): none without the arrow – whatever is chosen or hovered; during a
 * pull its source; else the card under the mouse, at the touch the card touched last. Never more than one card.
 */
export function pointsCard({ tool, pulling, hovered, touched, touch }: PointsInput): Id | undefined {
  if (tool !== 'arrow') return undefined;
  if (pulling !== undefined) return pulling;
  return touch ? touched : hovered;
}

/**
 * The side of a card (x, y, w, h) nearest to a press (px, py), world units: the side whose line lies closest to the point (SPEZ
 * §6.4 „Startseite = die Kante, die dem Druckpunkt am nächsten liegt“). Equal distances go to the earlier side in the order top,
 * right, bottom, left (the middle of a square card: top).
 */
export function nearestSide(x: number, y: number, w: number, h: number, px: number, py: number): EdgeSideCode {
  'worklet';
  const top = Math.abs(py - y);
  const right = Math.abs(x + w - px);
  const bottom = Math.abs(y + h - py);
  const left = Math.abs(px - x);
  let side: EdgeSideCode = 0;
  let best = top;
  if (right < best) {
    side = 1;
    best = right;
  }
  if (bottom < best) {
    side = 2;
    best = bottom;
  }
  if (left < best) side = 3;
  return side;
}

/**
 * The line being drawn from a fixed side of a card (the side of the press) to the pointer, world units: from that side's middle,
 * 6 outwards (the end a connection has there), to the pointer.
 */
export function sideDraftGeometry(ax: number, ay: number, aw: number, ah: number, side: EdgeSideCode, px: number, py: number): { x1: number; y1: number; x2: number; y2: number; angle: number; length: number } {
  'worklet';
  const x1 = sideAnchor(ax, ay, aw, ah, side, 0);
  const y1 = sideAnchor(ax, ay, aw, ah, side, 1);
  const dx = px - x1;
  const dy = py - y1;
  return { x1, y1, x2: px, y2: py, angle: Math.atan2(dy, dx), length: Math.sqrt(dx * dx + dy * dy) };
}

/**
 * A connection point's middle outside its side's middle, screen px (SPEZ §6.4 „Mitte 9 px außerhalb der Kantenmitte“) – also the
 * place of a pull's snap point on its target: it stands where that side's point would (attrappe pinnwand-pfeil-1440).
 */
export const POINT_OUT = 9;
/** The snap point (SPEZ §6.4): 14 px filled, a halo of 4 px around it, screen px. */
export const SNAP_DOT = 14;
export const SNAP_HALO = 4;
/** Room between the draft's tip and the snap point's halo, screen px: the open head stands visibly before the point (attrappe). */
export const SNAP_CLEAR = 2;

/**
 * The draft over a target card (SPEZ §6.4, attrappe pinnwand-pfeil-1440; R13-GK4-B3, R13-GK4-G2): the snap point stands at the
 * place of the target side's point – its middle (sx, sy) POINT_OUT screen px outside the side's middle –, and the line from (x1, y1)
 * towards it ends before its halo (SNAP_DOT / 2 + SNAP_HALO + SNAP_CLEAR screen px from its middle) at (ex, ey): the open head
 * shows in front of the point, never under it, and the point lies off the card's text at every zoom. World units in and out;
 * `zoom` turns the screen px into them. A start nearer to the point than that reach ends at the start (`length` 0: no line).
 */
export function snapDraft(x1: number, y1: number, tx: number, ty: number, tw: number, th: number, side: EdgeSideCode, zoom: number): { sx: number; sy: number; ex: number; ey: number; length: number } {
  'worklet';
  const z = zoom > 0 ? zoom : 1;
  const out = POINT_OUT / z;
  const sx = side === 1 ? tx + tw + out : side === 3 ? tx - out : tx + tw / 2;
  const sy = side === 0 ? ty - out : side === 2 ? ty + th + out : ty + th / 2;
  const dx = sx - x1;
  const dy = sy - y1;
  const d = Math.sqrt(dx * dx + dy * dy);
  const reach = (SNAP_DOT / 2 + SNAP_HALO + SNAP_CLEAR) / z;
  const length = Math.max(0, d - reach);
  const k = d > 0 ? length / d : 0;
  return { sx, sy, ex: x1 + dx * k, ey: y1 + dy * k, length };
}

/**
 * The side of a target card (x, y, w, h) a line's end (ex, ey) lies at – the end sits EDGE_GAP outside a side's middle
 * (edgeGeometry): where the snap point of the pull stands (SPEZ §6.4 „ein Einrastpunkt … an der nächsten Kante“).
 */
export function endSide(x: number, y: number, w: number, h: number, ex: number, ey: number): EdgeSideCode {
  'worklet';
  if (ex > x + w) return 1;
  if (ex < x) return 3;
  if (ey < y) return 0;
  return 2;
}
