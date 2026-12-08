// Cards onto another pinboard (r14-pt, Auftrag runde14-1.0.2-teil-d Paket PT, E61; Robin N222 „im Großen und Ganzen von den
// Funktionen bleibt das ident“): which of the chosen cards go („Auf Pinnwand kopieren …“, „Auf Pinnwand verschieben …“), where they
// land and – for a move – the edits of cards and connections that make ONE undo entry. Pure TypeScript, deterministic.
//
// - Copying follows the paste (canvasSlice): a note becomes a new note, a document, an item and an image put a second card of the
//   same target on the other pinboard; connections stay behind.
// - Moving takes the card itself: same target, size, fold and shape. Connections between two moved cards go with them (new records:
//   the id names the pinboard and the pair), one to a card that stays goes away, as when a card is removed.
// - A target that lies on the other pinboard already gets no second card there (CARD_DUPLICATE); a moved card of it stays where it is.
// - The place: the arrangement kept, its middle in the middle of the other pinboard's view (the rule of placementOrigin); where cards
//   lie there, the nearest free place.

import { cardResizeMax } from './autoSize';
import { arrangedAt, CANVAS_GRID, canvasEdgeId, type CardEdit, cardTarget, type CardTarget, copiedCard, snapToGrid } from './cardRules';
import { edgesTouching } from './edges';
import { boundsOf, type Camera, fitAll, type Point, type Rect, rectsMeet, type Size } from './geometry';
import { viewCentre } from './placement';
import { byZ, topKeys } from './zOrder';
import type { CanvasCard, CanvasCardKind, CanvasEdge, Id, Millis, SectionEdit } from '../domain/types';

export type TransferMode = 'copy' | 'move';

/** What happens to the chosen cards on the way to another pinboard. */
export interface TransferSplit {
  /** The cards that go, from the bottom of the stack to its top. */
  go: CanvasCard[];
  /** The cards of the other pinboard that show a chosen target already: no second one is laid there. */
  existing: CanvasCard[];
}

/**
 * Which of `cards` go to the pinboard whose cards are `there`. A card without its target (a sync removed it) never goes; a target
 * that lies there already does not go again – except a note that is copied: its copy is a new note.
 */
export function transferSplit(cards: readonly CanvasCard[], there: readonly CanvasCard[], mode: TransferMode, exists: (target: CardTarget, refId: Id) => boolean): TransferSplit {
  const onIt = new Map(there.map((c) => [`${cardTarget(c.kind)}~${c.refId}`, c]));
  const go: CanvasCard[] = [];
  const existing: CanvasCard[] = [];
  for (const card of [...cards].sort(byZ)) {
    const target = cardTarget(card.kind);
    if (!exists(target, card.refId)) continue;
    const known = mode === 'copy' && card.kind === 'note' ? undefined : onIt.get(`${target}~${card.refId}`);
    if (known) existing.push(known);
    else go.push(card);
  }
  return { go, existing };
}

/** Free world units around a card or group laid on another pinboard (the gap of a document laid beside its item card). */
export const TRANSFER_GAP = 24;
/** The search for a free place goes outwards by this step (a multiple of the grid), at most this many rings. */
const SEARCH_STEP = 3 * CANVAS_GRID;
const SEARCH_RINGS = 120;

/**
 * The free place for a rectangle of `size` nearest to `wanted` (its top-left corner): `wanted` itself where no card lies within
 * TRANSFER_GAP, else the nearest place of the rings around it – right, below, left, above in this order where two are equally far –,
 * and right of everything where the rings find none.
 */
export function freePlace(wanted: Point, size: Size, taken: readonly Rect[]): Point {
  const free = (x: number, y: number): boolean => {
    const area = { x: x - TRANSFER_GAP, y: y - TRANSFER_GAP, width: size.width + 2 * TRANSFER_GAP, height: size.height + 2 * TRANSFER_GAP };
    for (const r of taken) if (rectsMeet(area, r)) return false;
    return true;
  };
  if (free(wanted.x, wanted.y)) return wanted;
  for (let ring = 1; ring <= SEARCH_RINGS; ring++) {
    let best: Point | undefined;
    let bestD = Infinity;
    const look = (dx: number, dy: number) => {
      const d = dx * dx + dy * dy;
      if (d >= bestD || !free(wanted.x + dx * SEARCH_STEP, wanted.y + dy * SEARCH_STEP)) return;
      best = { x: wanted.x + dx * SEARCH_STEP, y: wanted.y + dy * SEARCH_STEP };
      bestD = d;
    };
    // the ring's four sides, from the middle of each outwards: the nearest free place of the ring
    for (let i = 0; i <= ring; i++) {
      for (const k of i === 0 ? [0] : [i, -i]) {
        look(ring, k);
        look(k, ring);
        look(-ring, k);
        look(k, -ring);
      }
    }
    if (best) return best;
  }
  const bounds = boundsOf(taken);
  return bounds ? { x: snapToGrid(bounds.x + bounds.width + TRANSFER_GAP), y: wanted.y } : wanted;
}

/**
 * The top-left corner (world units, on the grid) of the moved or copied cards on the other pinboard: the middle of their rectangles
 * (`rects`, as drawn) in the middle of the pinboard's view – `view` its remembered camera, undefined = „Einpassen“ over `there` – and
 * on free ground (freePlace).
 */
export function transferOrigin(rects: readonly Rect[], there: readonly Rect[], view: Camera | undefined, area: Size): Point {
  const size = { width: Math.max(1, area.width), height: Math.max(1, area.height) };
  const group = boundsOf(rects) ?? { x: 0, y: 0, width: 0, height: 0 };
  const centre = viewCentre(view ?? fitAll(there, size), size);
  return freePlace({ x: snapToGrid(centre.x - group.width / 2), y: snapToGrid(centre.y - group.height / 2) }, group, there);
}

export interface MoveInput {
  /** The cards that move, from the bottom of the stack to its top (transferSplit `go`). */
  go: readonly CanvasCard[];
  /** The connections of the pinboard they leave. */
  edges: Iterable<CanvasEdge>;
  /** The pinboard they go to, its cards and its connections. */
  canvasId: Id;
  there: readonly CanvasCard[];
  thereEdges: Iterable<CanvasEdge>;
  /** Where the top-left corner of the group lands. */
  point: Point;
  at: Millis;
  /** The write limit of a kind's width now (cardWriteMaxWidth). */
  maxWidth: (kind: CanvasCardKind) => number;
}

export interface MovePlan {
  cardEdits: CardEdit[];
  edgeEdits: SectionEdit<CanvasEdge>[];
  /** The cards on the other pinboard, in the order of `go`. */
  ids: Id[];
}

/**
 * The edits of a move: each card leaves its pinboard and stands on the other one (a new record – the id names the pinboard) with its
 * width, fixed height, fold and shape, above the cards there, the order of the stack kept. The connections between moved cards come
 * along with direction, ends, label and colour; every other connection of a moved card goes away.
 */
export function movePlan(input: MoveInput): MovePlan {
  const { go, canvasId, at } = input;
  const spots = arrangedAt(go, input.point);
  const keys = topKeys(input.there, go.length);
  const cardEdits: CardEdit[] = [];
  const ids: Id[] = [];
  const newId = new Map<Id, Id>();
  go.forEach((source, i) => {
    // the card itself, not a copy: a width read wider than this version writes stays (cardResizeMax, „nie schmaler“, r14-pw)
    const card = copiedCard(source, { canvasId, kind: source.kind, refId: source.refId, x: spots[i].x, y: spots[i].y, z: keys[i], at, maxWidth: cardResizeMax(input.maxWidth(source.kind), source.width) });
    if (source.shape !== undefined) card.shape = source.shape;
    newId.set(source.id, card.id);
    ids.push(card.id);
    cardEdits.push({ id: source.id, before: source, after: null }, { id: card.id, before: null, after: card });
  });
  const known = new Map([...input.thereEdges].map((e) => [e.id, e]));
  const edgeEdits: SectionEdit<CanvasEdge>[] = [];
  for (const e of edgesTouching(input.edges, new Set(newId.keys()))) {
    edgeEdits.push({ id: e.id, before: e, after: null });
    const from = newId.get(e.fromCardId);
    const to = newId.get(e.toCardId);
    if (!from || !to || from === to) continue;
    const id = canvasEdgeId(canvasId, from, to);
    // a connection a sync left there without its cards (EDGE_CARD_MISSING) has this id: it is replaced, undo brings it back
    const before = known.get(id) ?? null;
    edgeEdits.push({ id, before, after: { ...e, id, canvasId, fromCardId: from, toCardId: to, createdAt: at, updatedAt: Math.max(at, (before?.updatedAt ?? 0) + 1) } });
  }
  return { cardEdits, edgeEdits, ids };
}
