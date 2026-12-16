// sortKeys innerhalb einer Zelle (Woche × Spalte), fractional-indexing (Plan §5.2, I8).
// Jeder Zellwechsel hängt das Element ans Ende der Zielzelle an (`appendKey`); ein Drop zwischen zwei gleiche Schlüssel
// nummeriert die Zelle neu (`keyForInsert`) statt eine weitere Dublette zu erzeugen. Ein Drop in einen Kalender-Zeitbereich legt
// das Element über den größten Schlüssel des Bereichs (`keyAbove`, r12fs/fs3). Kasterl aus entfernten Fächern bekommen Schlüssel
// direkt unter dem ersten Kasterl von „Allgemein“ (`keysBelow`, r12fs/fs4).
// Reines TypeScript, deterministisch.

import { generateKeyBetween, generateNKeysBetween } from 'fractional-indexing';

import type { Id, IsoWeek, Item, Patch } from './types';

type Keyed = Pick<Item, 'id' | 'sortKey'>;

/** Elemente einer Zelle (optional ohne ein bewegtes Element), sortiert wie das Board: sortKey, dann Id. */
export function cellItems(items: Record<Id, Item> | readonly Item[], week: IsoWeek, columnId: Id, excludeId?: Id): Item[] {
  const list = Array.isArray(items) ? items : Object.values(items);
  return list.filter((i) => i.week === week && i.columnId === columnId && i.id !== excludeId).sort(compareBySortKey);
}

export function compareBySortKey(a: Keyed, b: Keyed): number {
  return a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function maxKey(cell: readonly Pick<Item, 'sortKey'>[]): string | null {
  let max: string | null = null;
  for (const it of cell) if (max === null || it.sortKey > max) max = it.sortKey;
  return max;
}

/** `n` Schlüssel hinter dem größten Schlüssel der Zelle (für mehrere Elemente, die gemeinsam ans Ende wandern). */
export function appendKeys(cell: readonly Pick<Item, 'sortKey'>[], n: number): string[] {
  if (n <= 0) return [];
  return generateNKeysBetween(maxKey(cell), null, n);
}

/** Schlüssel hinter dem letzten Element der Zelle — Standard für jeden Zellwechsel ohne Zielposition. */
export function appendKey(cell: readonly Pick<Item, 'sortKey'>[]): string {
  return generateKeyBetween(maxKey(cell), null);
}

/**
 * Key strictly above `floor` and unique in the cell (I8, r12fs/fs3 Anf. 3, W26): between `floor` and the cell's next greater key,
 * so the item moves in its board cell only as far as needed. `floor` may come from another cell (a calendar time range gathers
 * items of several columns). `cell` without the moved item; null `floor` = before the cell's first key. An invalid key in the
 * cell or as `floor` falls back to the end of the cell (appendKey).
 */
export function keyAbove(cell: readonly Pick<Item, 'sortKey'>[], floor: string | null): string {
  let hi: string | null = null;
  for (const it of cell) if ((floor === null || it.sortKey > floor) && (hi === null || it.sortKey < hi)) hi = it.sortKey;
  try {
    return generateKeyBetween(floor, hi);
  } catch {
    // invalid key below → end of the cell
  }
  try {
    return appendKey(cell);
  } catch {
    return generateKeyBetween(null, null);
  }
}

/**
 * `n` keys in ascending order strictly below `ceiling` and unique in the cell (I8, r12fs/fs4 Anf. 6, W26): between the cell's next
 * smaller key and `ceiling`, so the items that take them stand right before `ceiling` in this order. `cell` without those items;
 * null `ceiling` = after the cell's last key. An invalid key falls back to the end of the cell (appendKeys).
 */
export function keysBelow(cell: readonly Pick<Item, 'sortKey'>[], ceiling: string | null, n: number): string[] {
  if (n <= 0) return [];
  let lo: string | null = null;
  for (const it of cell) if ((ceiling === null || it.sortKey < ceiling) && (lo === null || it.sortKey > lo)) lo = it.sortKey;
  try {
    return generateNKeysBetween(lo, ceiling, n);
  } catch {
    // invalid key below or as the ceiling → end of the cell
  }
  try {
    return appendKeys(cell, n);
  } catch {
    return generateNKeysBetween(null, null, n);
  }
}

/**
 * Schlüssel für ein Element, das an `index` einer sortierten Zelle (ohne das Element selbst) eingefügt wird.
 * Trägt die Zelle Dubletten (irgendwo, nicht nur an der Drop-Stelle), bekommt die ganze Zelle neue Schlüssel und das
 * Element den am Index — so heilt der erste Drop eine Altlast; `rekey` enthält die dafür nötigen Patches
 * (mit dem Zielpatch in EINER Aktion anwenden).
 */
export function keyForInsert(cell: readonly Keyed[], index: number): { sortKey: string; rekey: Patch[] } {
  const idx = Math.max(0, Math.min(cell.length, index));
  const clean = cell.every((it, i) => i === 0 || cell[i - 1].sortKey < it.sortKey);
  if (clean) {
    const prev = idx > 0 ? cell[idx - 1].sortKey : null;
    const next = idx < cell.length ? cell[idx].sortKey : null;
    try {
      return { sortKey: generateKeyBetween(prev, next), rekey: [] };
    } catch {
      // ungültiger Schlüssel in der Zelle → unten neu nummerieren
    }
  }
  const keys = generateNKeysBetween(null, null, cell.length + 1);
  const rekey: Patch[] = [];
  cell.forEach((it, i) => {
    const key = keys[i < idx ? i : i + 1];
    if (it.sortKey !== key) rekey.push({ itemId: it.id, before: { sortKey: it.sortKey }, after: { sortKey: key } });
  });
  return { sortKey: keys[idx], rekey };
}

/**
 * Sicherheitsnetz für Patches, die Woche oder Spalte wechseln, ohne einen sortKey zu setzen: das Element wandert ans
 * Ende der Zielzelle. Mehrere Patches in dieselbe Zelle bekommen aufeinanderfolgende Schlüssel.
 */
export function ensureSortKeys(items: Record<Id, Item>, patches: Patch[]): Patch[] {
  const moving = new Set(patches.map((p) => p.itemId));
  const lastKeyByCell = new Map<string, string | null>();
  return patches.map((p) => {
    const cur = items[p.itemId];
    if (!cur || p.after.sortKey !== undefined) return p;
    const week = p.after.week ?? cur.week;
    const columnId = p.after.columnId ?? cur.columnId;
    if (week === cur.week && columnId === cur.columnId) return p;
    const cellKey = `${week}|${columnId}`;
    let last = lastKeyByCell.get(cellKey);
    if (last === undefined) last = maxKey(cellItems(items, week, columnId).filter((i) => !moving.has(i.id)));
    const sortKey = generateKeyBetween(last, null);
    lastKeyByCell.set(cellKey, sortKey);
    return { ...p, before: { ...p.before, sortKey: cur.sortKey }, after: { ...p.after, sortKey } };
  });
}
