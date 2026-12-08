// Rules of pinboard cards (r12c/p17a requirements 1 and 3): the default pinboard, the deterministic card id, the grid, the rows a
// new card starts with, and the edits (before → after) of the card actions – move, size, collapse, remove, stacking, place,
// duplicate, paste – that the store turns into ONE undo entry each. Pure TypeScript, deterministic (the clock and the ids come in
// as parameters).
//
// The card id names the pinboard, the kind of target and the target (`${canvasId}~${target}~${refId}`): placing the same target on
// the same pinboard on two devices yields the same record, so a sync can never make a duplicate (CARD_DUPLICATE). The target is
// 'doc' for notes and documents alike – a note may become a document (17c) and keeps its card –, 'item' for items and (r13-s6)
// 'asset' for image cards (`Pinnwand~asset~sha256-…`: the same picture on a pinboard is one card on every device). Removing a
// card and placing it again revives the same record by a younger put (src/core/sync/merge.ts). „~“ is not the „|“ of link ids;
// canvas ids never contain it (isCanvasId), so the first two parts are unambiguous and the target id may be anything.

import { CARD_SIZES, cardResizeMax, clampCardHeight, clampCardWidth } from './autoSize';
import type { Point } from './geometry';
import { restackKeys, topZ } from './zOrder';
import type { Canvas, CanvasCard, CanvasCardKind, Id, Millis, SectionEdit } from '../domain/types';
import { sha256Hex } from '../sync/sha256';

/** Fixed id of the default pinboard „Allgemein“ (C-E5 a): every device creates the same record. */
export const DEFAULT_CANVAS_ID = 'canvas-allgemein';
export const DEFAULT_CANVAS_TITLE = 'Allgemein';

/**
 * Time stamps of the default pinboard: fixed, so the record is the same on every device and older than any change of the user
 * (P17A-B1: a device that upgrades later sends it as a put; stamped from „now“ it would reset a name another device gave it).
 */
export const DEFAULT_CANVAS_AT: Millis = 0;

/** Grid of world coordinates and sizes (KONZEPT-LEINWAND §2). */
export const CANVAS_GRID = 8;

/** Separator of the parts of a card id. */
export const CARD_ID_SEPARATOR = '~';

/** Offset of a duplicate from its original, world units (requirement 4). */
export const DUPLICATE_OFFSET = 16;

/** What a card points at: a document (note or document), an item or (r13-s6) a medium. */
export type CardTarget = 'doc' | 'item' | 'asset';

/** A change of one card for an undo entry (`before: null` = placed, `after: null` = removed). */
export type CardEdit = SectionEdit<CanvasCard>;

export { topZ };

export function cardTarget(kind: CanvasCardKind): CardTarget {
  return kind === 'item' ? 'item' : kind === 'image' ? 'asset' : 'doc';
}

/** Does a card of this kind show a document (a note or a document card)? */
export function isDocCard(kind: CanvasCardKind): boolean {
  return kind === 'note' || kind === 'document';
}

/** Deterministic id of the card of `refId` (kind `kind`) on the pinboard `canvasId`. */
export function canvasCardId(canvasId: Id, kind: CanvasCardKind, refId: Id): Id {
  return `${canvasId}${CARD_ID_SEPARATOR}${cardTarget(kind)}${CARD_ID_SEPARATOR}${refId}`;
}

/**
 * The parts of a card id: pinboard, target, target id (which may itself contain „~“). undefined = not a card id (fewer than
 * three parts, an empty part, an unknown target).
 */
export function splitCanvasCardId(id: string): { canvasId: Id; target: CardTarget; refId: Id } | undefined {
  const first = id.indexOf(CARD_ID_SEPARATOR);
  if (first <= 0) return undefined;
  const second = id.indexOf(CARD_ID_SEPARATOR, first + 1);
  if (second < 0) return undefined;
  const target = id.slice(first + 1, second);
  const refId = id.slice(second + 1);
  if ((target !== 'doc' && target !== 'item' && target !== 'asset') || refId.length === 0) return undefined;
  return { canvasId: id.slice(0, first), target, refId };
}

/** Does the card's id match its pinboard, kind and target? (a card whose id says another target is broken data) */
export function cardIdMatches(card: Pick<CanvasCard, 'id' | 'canvasId' | 'kind' | 'refId'>): boolean {
  return card.id === canvasCardId(card.canvasId, card.kind, card.refId);
}

/** The middle part of a connection id (`${canvasId}~edge~…`): never a card target, so splitCanvasCardId rejects it. */
export const EDGE_ID_PART = 'edge';

/**
 * Deterministic id of the connection between two cards of a pinboard (r13-u5w1, Z0 data part 2): the pinboard and the unordered
 * pair, `${canvasId}~edge~<32 hex>` – the first 128 bits of the SHA-256 of both card ids, sorted and joined by a line break (a
 * character no id contains). At most one connection per pair and pinboard, the same for both directions, and two devices that
 * connect the same pair meet the same record. The hash keeps the id short (two card ids of image cards alone come near the
 * 200 characters a record id may have) and contains no „|“.
 */
export function canvasEdgeId(canvasId: Id, cardA: Id, cardB: Id): Id {
  const [a, b] = cardA <= cardB ? [cardA, cardB] : [cardB, cardA];
  return `${canvasId}${CARD_ID_SEPARATOR}${EDGE_ID_PART}${CARD_ID_SEPARATOR}${sha256Hex(`${a}\n${b}`).slice(0, 32)}`;
}

/** A world coordinate on the grid: the nearest multiple of CANVAS_GRID (a tie goes up, as Math.round; never -0). */
export function snapToGrid(v: number): number {
  const snapped = Math.round(v / CANVAS_GRID) * CANVAS_GRID;
  return snapped === 0 ? 0 : snapped; // never -0
}

/** The default pinboard as a new record (C-E5 a), with the fixed time stamps DEFAULT_CANVAS_AT. */
export function defaultCanvas(): Canvas {
  return { id: DEFAULT_CANVAS_ID, title: DEFAULT_CANVAS_TITLE, order: 0, createdAt: DEFAULT_CANVAS_AT, updatedAt: DEFAULT_CANVAS_AT };
}

/**
 * A new card of `kind` for `refId` on `canvasId` with its top-left corner at the world point (x, y) – on the grid, with the
 * kind's default width, its height from the content (no fixed height), above `others`. r13-pw1 (PW1-E2): with `size` (a note
 * drawn as a marquee) the corner stays where it is given, never on the grid, and the card takes that width and a fixed height
 * (whole world units within the kind's limits – noteFromMarquee gives them so; the store validates the card).
 */
export function newCard(input: { canvasId: Id; kind: CanvasCardKind; refId: Id; x: number; y: number; at: Millis; others: Iterable<Pick<CanvasCard, 'z'>>; size?: { width: number; height: number } }): CanvasCard {
  const card: CanvasCard = {
    id: canvasCardId(input.canvasId, input.kind, input.refId),
    canvasId: input.canvasId,
    kind: input.kind,
    refId: input.refId,
    x: input.size ? input.x : snapToGrid(input.x),
    y: input.size ? input.y : snapToGrid(input.y),
    width: input.size ? input.size.width : CARD_SIZES[input.kind].width,
    z: topZ(input.others),
    collapsed: false,
    createdAt: input.at,
    updatedAt: input.at,
  };
  if (input.size) card.height = input.size.height;
  return card;
}

/** The card that shows this target on the pinboard (at most one: CARD_DUPLICATE). */
export function cardOfTarget(cards: Iterable<CanvasCard>, kind: CanvasCardKind, refId: Id): CanvasCard | undefined {
  const target = cardTarget(kind);
  for (const c of cards) if (c.refId === refId && cardTarget(c.kind) === target) return c;
  return undefined;
}

const changed = (before: CanvasCard, after: CanvasCard) =>
  before.x !== after.x || before.y !== after.y || before.width !== after.width || before.height !== after.height || before.z !== after.z || before.collapsed !== after.collapsed;

/** Edits of the cards whose fields `change` alters (unchanged ones leave no edit), stamped `at`. */
function editsOf(cards: readonly CanvasCard[], ids: Iterable<Id>, change: (c: CanvasCard) => CanvasCard, at: Millis): CardEdit[] {
  const wanted = new Set(ids);
  const out: CardEdit[] = [];
  for (const c of cards) {
    if (!wanted.has(c.id)) continue;
    const next = change(c);
    if (changed(c, next)) out.push({ id: c.id, before: c, after: { ...next, updatedAt: at } });
  }
  return out;
}

/**
 * Moving cards of one pinboard (`cards` = all its cards) by (dx, dy) world units – rounded to whole numbers, the arrangement
 * of a selection kept – and, in the SAME edits, onto the top of the stack (dragging lifts a card to the front, requirement 4).
 * A zero move gives no edit at all: a click changes neither place nor z. A pinboard with broken z keys is renumbered (zOrder).
 */
export function moveCardsEdits(cards: readonly CanvasCard[], ids: readonly Id[], delta: Point, at: Millis): CardEdit[] {
  const dx = Number.isFinite(delta.x) ? Math.round(delta.x) : 0;
  const dy = Number.isFinite(delta.y) ? Math.round(delta.y) : 0;
  const moving = new Set(ids.filter((id) => cards.some((c) => c.id === id)));
  if ((dx === 0 && dy === 0) || moving.size === 0) return [];
  const keys = restackKeys(cards, moving, true);
  return editsOf(cards, new Set([...moving, ...keys.keys()]), (c) => (moving.has(c.id) ? { ...c, x: c.x + dx, y: c.y + dy, z: keys.get(c.id) ?? c.z } : { ...c, z: keys.get(c.id) ?? c.z }), at);
}

/** „Nach vorn“ / „Nach hinten“ (menu): only z changes; none when the cards lie there already. */
export function restackEdits(cards: readonly CanvasCard[], ids: readonly Id[], front: boolean, at: Millis): CardEdit[] {
  const keys = restackKeys(cards, ids, front);
  return editsOf(cards, keys.keys(), (c) => ({ ...c, z: keys.get(c.id) ?? c.z }), at);
}

/**
 * A new size: `width` on the grid from the kind's least width up to the write limit `maxWidth` (r14-pw, E28 (2): cardWriteMaxWidth
 * of the card's kind) – never below the card's width now („nie schmaler“: a card read wider keeps it, cardResizeMax); `height` a
 * number = a fixed height (clamped), null = from the content again, undefined = unchanged. undefined when nothing changes.
 */
export function resizeCardEdit(card: CanvasCard, size: { width?: number; height?: number | null }, at: Millis, maxWidth: number): CardEdit | undefined {
  const next: CanvasCard = { ...card };
  if (size.width !== undefined) next.width = clampCardWidth(card.kind, size.width, cardResizeMax(maxWidth, card.width));
  if (size.height === null) delete next.height;
  else if (size.height !== undefined) next.height = clampCardHeight(card.kind, size.height);
  return changed(card, next) ? { id: card.id, before: card, after: { ...next, updatedAt: at } } : undefined;
}

export function collapseEdits(cards: readonly CanvasCard[], ids: readonly Id[], collapsed: boolean, at: Millis): CardEdit[] {
  return editsOf(cards, ids, (c) => ({ ...c, collapsed }), at);
}

/** Taking cards off their pinboard (the documents and items stay). */
export function removeCardsEdits(cards: readonly CanvasCard[], ids: readonly Id[]): CardEdit[] {
  const wanted = new Set(ids);
  return cards.filter((c) => wanted.has(c.id)).map((c) => ({ id: c.id, before: c, after: null }));
}

/** Result of placing a target on a pinboard: the new card, or the one that shows the target there already (CARD_DUPLICATE). */
export type PlaceOutcome = { card: CanvasCard; existing?: undefined } | { card?: undefined; existing: CanvasCard };

/** Placing `refId` on the pinboard at (x, y): a new card above the others, or the card that is there already. */
export function placeCard(cards: readonly CanvasCard[], input: { canvasId: Id; kind: CanvasCardKind; refId: Id; x: number; y: number; at: Millis }): PlaceOutcome {
  const existing = cardOfTarget(cards, input.kind, input.refId);
  if (existing) return { existing };
  return { card: newCard({ ...input, others: cards }) };
}

/**
 * Where pasted or duplicated cards land: their arrangement kept, the top-left corner of their bounds at `point` (on the grid).
 * In the order of `cards`; the z keys follow that order, all above `others`.
 */
export function arrangedAt(cards: readonly Pick<CanvasCard, 'x' | 'y'>[], point: Point): Point[] {
  if (cards.length === 0) return [];
  const minX = Math.min(...cards.map((c) => c.x));
  const minY = Math.min(...cards.map((c) => c.y));
  const ox = snapToGrid(point.x);
  const oy = snapToGrid(point.y);
  return cards.map((c) => ({ x: ox + Math.round(c.x - minX), y: oy + Math.round(c.y - minY) }));
}

/** A width a new card of `kind` may take as it is: whole, from the kind's least width up to the write limit `maxWidth` (r14-pw). */
const validWidth = (kind: CanvasCardKind, w: number, maxWidth: number) => Number.isInteger(w) && w >= CARD_SIZES[kind].minWidth && w <= maxWidth;

/**
 * The card a copy of `source` gets on `canvasId` for the target `refId` at (x, y): the source's width, fixed height and collapsed
 * state, z = `z`. (A duplicate lies DUPLICATE_OFFSET right and down of its original; a paste lies where `arrangedAt` says.)
 * r14-pw (E28 (2)): a copy is a new card – its width at most the write limit `maxWidth` of its kind (cardWriteMaxWidth); a source
 * read wider than that gives a copy at the limit (the source keeps its width).
 */
export function copiedCard(source: CanvasCard, input: { canvasId: Id; kind: CanvasCardKind; refId: Id; x: number; y: number; z: string; at: Millis; maxWidth: number }): CanvasCard {
  const card: CanvasCard = {
    id: canvasCardId(input.canvasId, input.kind, input.refId),
    canvasId: input.canvasId,
    kind: input.kind,
    refId: input.refId,
    x: Math.round(input.x),
    y: Math.round(input.y),
    // the source's width as it is when the kind allows it (an item card's 220 is off the grid), else the nearest allowed one
    width: validWidth(input.kind, source.width, input.maxWidth) ? source.width : clampCardWidth(input.kind, source.width, input.maxWidth),
    z: input.z,
    collapsed: source.collapsed,
    createdAt: input.at,
    updatedAt: input.at,
  };
  if (source.height !== undefined) card.height = clampCardHeight(input.kind, source.height);
  return card;
}

/**
 * Cards per document (notes and documents; r12c/p17c requirement 4: the library row shows a pinboard symbol with this number).
 * One card per pinboard at most (CARD_DUPLICATE), so the number is also the number of pinboards it lies on.
 */
export function docCardCounts(cards: Iterable<Pick<CanvasCard, 'kind' | 'refId'>>): Map<Id, number> {
  const out = new Map<Id, number>();
  for (const c of cards) if (isDocCard(c.kind)) out.set(c.refId, (out.get(c.refId) ?? 0) + 1);
  return out;
}

/** Cards whose target is gone (removed by a sync on another device): shown as placeholders, never removed silently. */
export function orphanCardsOf(cards: Iterable<CanvasCard>, exists: (target: CardTarget, refId: Id) => boolean): CanvasCard[] {
  const out: CanvasCard[] = [];
  for (const c of cards) if (!exists(cardTarget(c.kind), c.refId)) out.push(c);
  return out;
}
