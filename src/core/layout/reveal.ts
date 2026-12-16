// Cards that appear in a board that already shows their neighbours (r12s/p07n, Prüfung 2 P07-B9/B11): „Erledigte ausblenden“
// switched off brings dozens back, „Rückgängig“ after a check-off with the filter on or after a delete brings one back. The
// neighbours glide out of the way with the reflow spring (cards, rows and the „+ Element“ strip at the row's foot alike); a card
// that appears stands at its place from the start but stays invisible until nothing can lie on it any more, then fades in.
// Before, it showed at full strength at once while the cards below it still sprang out of its place (32 px over 8 frames for
// one card, 84 px for the reveal), or the reveal snapped everything in one frame (154 px). Pure functions, no React.

import type { Id } from '../domain/types';
import { type SpringParams, springWithinMs } from '../physics/springs';
import type { BoardLayout } from './boardLayout';

/** Ids laid out in `next` that `prev` does not lay out anywhere (they appear); `skip` leaves out an id (a fresh card). */
export function appearingIds(prev: BoardLayout, next: BoardLayout, skip?: (id: Id) => boolean): Set<Id> {
  const before = new Set<Id>();
  for (const row of prev.rows) for (const cell of row.cells) for (const s of cell.slots) before.add(s.itemId);
  const out = new Set<Id>();
  for (const row of next.rows) for (const cell of row.cells) for (const s of cell.slots) if (!before.has(s.itemId) && !skip?.(s.itemId)) out.add(s.itemId);
  return out;
}

/**
 * The cards that mount anew in this publish and so take the fade (Sammel-Nachbesserung Los B, P07N-B3): the appearing ones
 * (appearingIds) and those that move to another week – their row mounts them fresh at the new place, at full strength, while the
 * neighbours there still make room (a card back by „Rückgängig“ in another week lay 32 px on its neighbour, the same fault class
 * as P07-B9). A move within its row is not among them: the card glides there. `skip` leaves out a fresh card, a dropped card and
 * the keyboard-lifted one (the caller knows them).
 */
export function revealIds(prev: BoardLayout, next: BoardLayout, skip?: (id: Id) => boolean): Set<Id> {
  const out = appearingIds(prev, next, skip);
  const weekOf = new Map<Id, string>();
  for (const row of prev.rows) for (const cell of row.cells) for (const s of cell.slots) weekOf.set(s.itemId, row.week);
  for (const row of next.rows)
    for (const cell of row.cells)
      for (const s of cell.slots) {
        const was = weekOf.get(s.itemId);
        if (was !== undefined && was !== row.week && !skip?.(s.itemId)) out.add(s.itemId);
      }
  return out;
}

/**
 * The longest way anything that could lie on an appearing card still has to go when the board springs from `prev` to `next`,
 * in px: for each row in view (`viewTop`–`viewBottom`, content y of `next`) that holds an appearing card, every card of that
 * row that is laid out in both – the largest way of one of its edges (left/right/top/bottom), relative to the row, whose top
 * moves all its cards alike – and the change of the row's height (the „+ Element“ strip rides on the row's foot). 0 when no
 * appearing card is in view.
 */
export function revealTravel(prev: BoardLayout, next: BoardLayout, appearing: ReadonlySet<Id>, viewTop: number, viewBottom: number): number {
  if (appearing.size === 0) return 0;
  let travel = 0;
  for (const row of next.rows) {
    if (row.top >= viewBottom || row.top + row.height <= viewTop) continue;
    if (!row.cells.some((cell) => cell.slots.some((s) => appearing.has(s.itemId)))) continue;
    const old = prev.rows.find((r) => r.week === row.week);
    if (!old) continue;
    travel = Math.max(travel, Math.abs(row.height - old.height));
    const was = new Map<Id, { x: number; y: number; w: number; h: number }>();
    old.cells.forEach((cell, c) => {
      for (const s of cell.slots) was.set(s.itemId, { x: prev.cellX[c] + s.x, y: s.y, w: s.width, h: s.height });
    });
    row.cells.forEach((cell, c) => {
      for (const s of cell.slots) {
        const a = was.get(s.itemId);
        if (!a) continue;
        const dx = next.cellX[c] + s.x - a.x;
        const dy = s.y - a.y;
        travel = Math.max(travel, Math.abs(dx), Math.abs(dx + s.width - a.w), Math.abs(dy), Math.abs(dy + s.height - a.h));
      }
    });
  }
  return travel;
}

/**
 * Delay in ms before the appearing cards may fade in: the time after which every neighbour (all springing with `spring`, from
 * rest, starting together) stays closer to its target than `clearance` px – the smallest room between two cards or between a
 * card and the „+ Element“ strip – for good. 0 when the way is shorter than the room.
 */
export function revealDelayMs(travel: number, clearance: number, spring: SpringParams): number {
  const room = Math.max(0, clearance);
  if (travel <= room) return 0;
  return springWithinMs(spring, room / travel);
}
