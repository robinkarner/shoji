// Stacking order of pinboard cards (r12c/p17a requirement 3, KONZEPT-LEINWAND §2 and §4): `z` is a fractional-indexing key like
// Item.sortKey, so „nach vorn“ changes only the cards that move. A pinboard paints its cards in `byZ` order (key, then id – two
// devices may give two new cards the same key; the id decides on both alike). Pure TypeScript, deterministic.
//
// A key that is not a fractional-indexing key (broken data from an import) cannot be built on: the cards of the pinboard then get
// new keys in their current order, and the move heals the pinboard (as keyForInsert does for a cell, sortKeys.ts).

import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';

import type { CanvasCard, Id } from '../domain/types';

type Stacked = Pick<CanvasCard, 'id' | 'z'>;

/** Painting order: lower z first, ties by id. */
export function byZ(a: Stacked, b: Stacked): number {
  return a.z < b.z ? -1 : a.z > b.z ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Is `z` a key fractional-indexing can build on? */
export function isZKey(z: unknown): z is string {
  if (typeof z !== 'string' || z.length === 0) return false;
  try {
    generateKeyBetween(z, null);
    return true;
  } catch {
    return false;
  }
}

function extreme(cards: Iterable<Pick<CanvasCard, 'z'>>, top: boolean): string | null {
  let out: string | null = null;
  for (const c of cards) {
    if (!isZKey(c.z)) continue;
    if (out === null || (top ? c.z > out : c.z < out)) out = c.z;
  }
  return out;
}

/** A key above every card (a new card lies on top). Broken keys are passed over (that card may then lie above it). */
export function topZ(cards: Iterable<Pick<CanvasCard, 'z'>>): string {
  return generateKeyBetween(extreme(cards, true), null);
}

/** `n` keys above every card, ascending (new cards of one action, stacked in the order they are given). */
export function topKeys(cards: Iterable<Pick<CanvasCard, 'z'>>, n: number): string[] {
  return n > 0 ? generateNKeysBetween(extreme(cards, true), null, n) : [];
}

/** A key below every card. */
export function bottomZ(cards: Iterable<Pick<CanvasCard, 'z'>>): string {
  return generateKeyBetween(null, extreme(cards, false));
}

/**
 * New keys that put the cards `ids` of the pinboard on top of all others (`front`) or below them, in their current order. Empty
 * when they lie there already in that order (no change, no undo entry). Ids that are not among `cards` are ignored. With a broken
 * key on the pinboard every card gets a new key (the map then holds them all).
 */
export function restackKeys(cards: readonly Stacked[], ids: Iterable<Id>, front: boolean): Map<Id, string> {
  const wanted = new Set(ids);
  const sorted = [...cards].sort(byZ);
  const moving = sorted.filter((c) => wanted.has(c.id));
  if (moving.length === 0) return new Map();
  if (sorted.every((c) => isZKey(c.z))) {
    // already there in painting order (a tie of keys counts as painted: byZ decides on every device alike)
    const inPlace = front ? sorted.slice(sorted.length - moving.length) : sorted.slice(0, moving.length);
    if (inPlace.every((c, i) => c.id === moving[i].id)) return new Map();
    const keys = front ? generateNKeysBetween(sorted[sorted.length - 1].z, null, moving.length) : generateNKeysBetween(null, sorted[0].z, moving.length);
    return new Map(moving.map((c, i) => [c.id, keys[i]]));
  }
  const rest = sorted.filter((c) => !wanted.has(c.id));
  const order = front ? [...rest, ...moving] : [...moving, ...rest];
  const keys = generateNKeysBetween(null, null, order.length);
  return new Map(order.map((c, i) => [c.id, keys[i]]));
}
