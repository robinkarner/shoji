// Order of lists ordered by a number (r13-s1b requirement 3, DMG-08): two devices may write the same `order` or `sort` (both
// append a column offline, both link a document). Equal numbers are then ordered by id – the same on every device and in every
// view (board, calendar, details, export). Pure TypeScript, deterministic.

import type { Id } from './types';

const byId = (a: Id, b: Id) => (a < b ? -1 : a > b ? 1 : 0);

/** Columns, time ranges, pinboards: `order`, then id. */
export function byOrderThenId(a: { order: number; id: Id }, b: { order: number; id: Id }): number {
  return a.order - b.order || byId(a.id, b.id);
}

/** Document links of one item: `sort`, then the document id. */
export function byLinkSort(a: { sort: number; documentId: Id }, b: { sort: number; documentId: Id }): number {
  return a.sort - b.sort || byId(a.documentId, b.documentId);
}

/** All links: by item, then as byLinkSort (export, sync). */
export function byItemThenLinkSort(a: { itemId: Id; sort: number; documentId: Id }, b: { itemId: Id; sort: number; documentId: Id }): number {
  return byId(a.itemId, b.itemId) || byLinkSort(a, b);
}
