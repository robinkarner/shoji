// Fensterung: nur Zeilen im Viewport ±overscan werden montiert; die Quellzeile eines Drags bleibt immer montiert
// (pinnedRow), sonst verliert der GestureDetector den aktiven Handler. Plan §5.6, §6.1.

import type { IsoWeek } from '../domain/types';

interface RowBand {
  week: IsoWeek;
  top: number;
  height: number;
}

export function visibleRows(
  rows: readonly RowBand[],
  scrollTop: number,
  viewportHeight: number,
  pinnedRow?: IsoWeek,
  overscan = 1,
): IsoWeek[] {
  if (rows.length === 0) return [];
  const viewStart = scrollTop;
  const viewEnd = scrollTop + viewportHeight;
  let first = -1;
  let last = -1;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const bottom = r.top + r.height;
    if (bottom > viewStart && r.top < viewEnd) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0) {
    // Viewport liegt außerhalb (z. B. vor dem ersten Laden): nächste Zeile nehmen
    first = scrollTop < rows[0].top ? 0 : rows.length - 1;
    last = first;
  }
  first = Math.max(0, first - overscan);
  last = Math.min(rows.length - 1, last + overscan);
  const out: IsoWeek[] = [];
  for (let i = first; i <= last; i++) out.push(rows[i].week);
  if (pinnedRow && !out.includes(pinnedRow) && rows.some((r) => r.week === pinnedRow)) {
    out.push(pinnedRow);
  }
  return out;
}
