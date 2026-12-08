// The neighbour rule of sorting in a calendar list (r13-kd6b, Auftrag runde13-los-m Paket KD6b requirement 1; KD6b-E2 after Robin
// N112 „würde eher gemeknsam aber wenn irgendwie möglich gut sortieren am board“): a time-range section and the all-day row show
// items of several board cells (week × column) in ONE order by their board key (KD-E11 B: no day order of their own, no new
// field), so a drop at a shown place has to find a sortKey that
//   (1) puts the item exactly at the shown place of the list – also after a reload (preview = result);
//   (2) in the board puts it directly before the next following item of its own cell in the list, without one directly behind the
//       next preceding one; where (1) does not allow that, between those two (the nearest board place to that wish);
//   (3) without such neighbours keeps its board place where (1) allows it (an item from another cell: the cell's end, the rule of
//       every cell change), else the nearest place;
//   (4) never moves another item in its board cell – where keys tie (CAL-22: the first item of each empty cell gets „a0“, so
//       items of different cells share a key and only the id decides), the tied neighbours get new keys that keep their place in
//       their own cells (fewest of them; the ones after the place, or else the ones before it).
// A key never repeats in its cell (the board heals duplicates: keyForInsert). Positions in a cell and in the list compare by key,
// then id (compareBySortKey), as the board and compareInSection do. Pure TypeScript, deterministic; JS at the drop, never per frame.

import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';

import { compareBySortKey, keyForInsert } from '../domain/sortKeys';
import type { Id, IsoWeek, Patch } from '../domain/types';

/** An item of the board: its cell (week × column) and its key. */
export interface BoardEntry {
  id: Id;
  sortKey: string;
  week: IsoWeek;
  columnId: Id;
}

/**
 * An item of the shown list. `fixed`: it does not sort and the place never lies among such items – 'lead' stands before the
 * sortable ones (a clock time, a routine day of a section), 'trail' after them (a routine day of the all-day row).
 */
export interface ListEntry extends BoardEntry {
  fixed?: 'lead' | 'trail';
}

export interface ListInsertInput {
  /** The shown list without the moved item, in its shown order: the 'lead' items, the sortable ones by key and id, the 'trail' ones. */
  list: readonly ListEntry[];
  /** The shown place: the number of list items before the moved one (clamped to the sortable part). */
  index: number;
  /** The moved item after the drop: its target cell; `sortKey` = its key now. */
  item: BoardEntry;
  /** The item lies in its target cell now (its key is a place there): rule (3) keeps it. */
  inCell: boolean;
  /** Every item of the board, hidden ones included (other columns, hidden done ones, placed ones of other days); the moved one is ignored. */
  board: readonly BoardEntry[];
}

export interface ListInsertResult {
  /** The new key; undefined = the key it has does it already (no board change). */
  sortKey?: string;
  /** New keys of tied neighbours (rule 4), each within its own cell's place – apply with the item's patch in ONE action. */
  rekey: Patch[];
  /** Where the item stands in the list afterwards (the clamped index). */
  index: number;
  /** false only where rule (1) could not be met (keys out of order or invalid; the board rule of keyForInsert stands then). */
  exact: boolean;
}

type Keyed = Pick<BoardEntry, 'id' | 'sortKey'>;

function cellOf(board: readonly BoardEntry[], week: IsoWeek, columnId: Id, skip: Id): BoardEntry[] {
  return board.filter((e) => e.week === week && e.columnId === columnId && e.id !== skip).sort(compareBySortKey);
}

/** Lower of two bounds (null = none) by key, then id. */
function maxBound(a: Keyed | null, b: Keyed | null): Keyed | null {
  if (a === null) return b;
  if (b === null) return a;
  return compareBySortKey(a, b) >= 0 ? a : b;
}

function minBound(a: Keyed | null, b: Keyed | null): Keyed | null {
  if (a === null) return b;
  if (b === null) return a;
  return compareBySortKey(a, b) <= 0 ? a : b;
}

/**
 * A key `k` with lo < (k, id) < hi (by key, then id) that no item of the cell carries; null when there is none. Between two different
 * keys a fractional key strictly between always exists; on equal keys only that key itself, if the ids allow it and the cell does
 * not hold it yet.
 */
function keyBetween(lo: Keyed | null, hi: Keyed | null, id: Id, cellKeys: ReadonlySet<string>): string | null {
  const lk = lo ? lo.sortKey : null;
  const hk = hi ? hi.sortKey : null;
  if (lk !== null && hk !== null) {
    if (lk > hk) return null;
    if (lk === hk) return lo !== null && hi !== null && lo.id < id && id < hi.id && !cellKeys.has(lk) ? lk : null;
  }
  try {
    return generateKeyBetween(lk, hk);
  } catch {
    return null; // an invalid key at a bound
  }
}

/** Rules (1) to (3) without new keys for others; null when no board place meets (1) (tied neighbours, rule 4). */
function place(sortable: readonly ListEntry[], q: number, cell: readonly BoardEntry[], wish: number, keep: { pos: number; ok: boolean } | null, id: Id): string | undefined | null {
  const lo = q > 0 ? sortable[q - 1] : null;
  const hi = q < sortable.length ? sortable[q] : null;
  const keys = new Set(cell.map((e) => e.sortKey));
  const keyAt = (p: number) => keyBetween(maxBound(lo, p > 0 ? cell[p - 1] : null), minBound(hi, p < cell.length ? cell[p] : null), id, keys);
  // the feasible board place nearest to the wish (on a tie the lower one)
  let best = -1;
  let bestKey: string | null = null;
  for (let d = 0; d <= cell.length && best < 0; d++) {
    for (const p of d === 0 ? [wish] : [wish - d, wish + d]) {
      if (p < 0 || p > cell.length) continue;
      const k = keyAt(p);
      if (k !== null) {
        best = p;
        bestKey = k;
        break;
      }
    }
  }
  if (best < 0 || bestKey === null) return null;
  if (keep && keep.ok && keep.pos === best) return undefined;
  return bestKey;
}

/**
 * New keys for the tied run of the list around the place (rule 4): the items after the place that share the key of the item before it
 * move up into (t, X), or the items before it that share the key of the item after it move down into (Y, t) – each X / Y the nearest
 * key of their cells and of the list beyond the run, so every one keeps its place in its cell and in the list. The variant with fewer
 * new keys; null when neither fits (keys out of order, invalid, or a duplicate in a cell next to the run).
 */
function untie(sortable: readonly ListEntry[], q: number, board: readonly BoardEntry[], skip: Id): Map<Id, string> | null {
  const lo = sortable[q - 1];
  const hi = sortable[q];
  if (!lo || !hi || lo.sortKey !== hi.sortKey) return null;
  const t = lo.sortKey;
  const tryRun = (from: number, to: number, up: boolean): Map<Id, string> | null => {
    const run = sortable.slice(from, to);
    const inRun = new Set(run.map((e) => e.id));
    let bound: string | null = up ? (to < sortable.length ? sortable[to].sortKey : null) : from > 0 ? sortable[from - 1].sortKey : null;
    for (const e of run) {
      const cell = cellOf(board, e.week, e.columnId, skip);
      const at = cell.findIndex((c) => c.id === e.id);
      let k = at + (up ? 1 : -1);
      while (k >= 0 && k < cell.length && inRun.has(cell[k].id)) k += up ? 1 : -1;
      const near = k >= 0 && k < cell.length ? cell[k].sortKey : null;
      if (near !== null) bound = bound === null ? near : up ? (near < bound ? near : bound) : near > bound ? near : bound;
    }
    if (bound !== null && (up ? bound <= t : bound >= t)) return null;
    try {
      const keys = up ? generateNKeysBetween(t, bound, run.length) : generateNKeysBetween(bound, t, run.length);
      return new Map(run.map((e, i) => [e.id, keys[i]]));
    } catch {
      return null;
    }
  };
  let end = q;
  while (end < sortable.length && sortable[end].sortKey === t) end++;
  let start = q;
  while (start > 0 && sortable[start - 1].sortKey === t) start--;
  const up = tryRun(q, end, true);
  const down = tryRun(start, q, false);
  if (up && down) return up.size <= down.size ? up : down;
  return up ?? down;
}

/**
 * The sortKey for an item dropped at `index` of a shown calendar list (KD6b-E2, see the head comment), with the new keys of tied
 * neighbours. The list and the board come without the drop applied; the item's target cell is `item.week` × `item.columnId`.
 */
export function listInsertKey(input: ListInsertInput): ListInsertResult {
  const { item, inCell, board } = input;
  const list = input.list.filter((e) => e.id !== item.id);
  const lead = list.filter((e) => e.fixed === 'lead').length;
  const trail = list.filter((e) => e.fixed === 'trail').length;
  const index = Math.max(lead, Math.min(list.length - trail, Math.floor(input.index)));
  let sortable: ListEntry[] = list.filter((e) => !e.fixed);
  const q = index - lead;
  const cell = cellOf(board, item.week, item.columnId, item.id);
  // the wish of rules (2) and (3): before the next following item of the cell in the list, else behind the next preceding one,
  // else its own place (an item from another cell: the end, as every cell change)
  const wishOf = (c: readonly BoardEntry[]): { wish: number; keep: { pos: number; ok: boolean } | null } => {
    const ids = c.map((e) => e.id);
    const next = list.slice(index).find((e) => ids.includes(e.id));
    const prev = [...list.slice(0, index)].reverse().find((e) => ids.includes(e.id));
    const own = inCell ? c.filter((e) => compareBySortKey(e, item) < 0).length : -1;
    const lo = q > 0 ? sortable[q - 1] : null;
    const hi = q < sortable.length ? sortable[q] : null;
    const ok = inCell && (lo === null || compareBySortKey(lo, item) < 0) && (hi === null || compareBySortKey(item, hi) < 0);
    const wish = next ? ids.indexOf(next.id) : prev ? ids.indexOf(prev.id) + 1 : inCell ? own : c.length;
    return { wish, keep: inCell ? { pos: own, ok } : null };
  };
  const first = wishOf(cell);
  const plain = place(sortable, q, cell, first.wish, first.keep, item.id);
  if (plain !== null) return { sortKey: plain, rekey: [], index, exact: true };
  // rule (4): tied neighbours (CAL-22) get keys that keep their places, then the item takes its place between them
  const fresh = untie(sortable, q, board, item.id);
  if (fresh) {
    const keyOf = (e: BoardEntry) => fresh.get(e.id) ?? e.sortKey;
    const rekey: Patch[] = sortable.filter((e) => fresh.has(e.id)).map((e) => ({ itemId: e.id, before: { sortKey: e.sortKey }, after: { sortKey: keyOf(e) } }));
    sortable = sortable.map((e) => ({ ...e, sortKey: keyOf(e) }));
    const untied = cell.map((e) => ({ ...e, sortKey: keyOf(e) }));
    const again = wishOf(untied);
    const after = place(sortable, q, untied, again.wish, again.keep, item.id);
    if (after !== null) return { sortKey: after, rekey, index, exact: true };
  }
  // no key meets (1): the board rule at the wish (heals duplicates of the cell; nothing else moves in it)
  const fallback = keyForInsert(cell, first.wish);
  return { sortKey: fallback.sortKey, rekey: fallback.rekey, index, exact: false };
}
