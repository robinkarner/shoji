// The sheet „Neu“ of the one floating „+“ (r14-al1, Auftrag runde14-1.0.2-teil-d Paket AL1, E48, E49; Robin N214 „Ich würde auf
// jeden Fall das Plus unten in irgendeiner Form lassen, weil das ist dann die Notlösung“, N283 „Vom Gefühl her macht es da vielleicht
// schon Sinn, weiter über das Plus unten im Eck zu bleiben“): which column it offers first. Its place is the sheet „Verschieben
// nach“'s rule (core/layout/moveSheet placeMoveSheet: over the button, else beside it; at the phone from below) – no rule of its own.
// Pure TypeScript, deterministic.

import type { Id } from '../domain/types';

/**
 * The column the sheet offers first (E48, E49): `prefer` where it is one of the shown columns (the phone: the column of the topmost
 * section wholly in view; the board: the chosen card's), else the column chosen last in the sheet, else the first shown one – never
 * a hidden column (`columnIds` are the shown ones, as createTarget's). undefined without a column.
 */
export function newSheetColumn(columnIds: readonly Id[], last?: Id, prefer?: Id): Id | undefined {
  if (prefer !== undefined && columnIds.includes(prefer)) return prefer;
  if (last !== undefined && columnIds.includes(last)) return last;
  return columnIds[0];
}

/**
 * The topmost section wholly in view (E49): `tops`/`heights` in the list's coordinates, the view from `scrollY` for `viewH` px. Where
 * none stands whole (a section taller than the view), the first one in view; -1 without sections.
 */
export function topWholeSection(tops: readonly number[], heights: readonly number[], scrollY: number, viewH: number): number {
  const lo = scrollY;
  const hi = scrollY + viewH;
  let partly = -1;
  for (let i = 0; i < tops.length; i++) {
    const top = tops[i];
    const bottom = top + (heights[i] ?? 0);
    if (top >= lo - 0.5 && bottom <= hi + 0.5) return i;
    if (partly < 0 && bottom > lo && top < hi) partly = i;
  }
  return partly >= 0 ? partly : tops.length > 0 ? 0 : -1;
}
