// Index and offset of sorting in a time-range section (r13-kd6b, Auftrag runde13-los-m Paket KD6b requirement 4; Durchsicht KV-12):
// the section lays its blocks out row by row in one or two columns (sectionColumns, from 468 px), each row as tall as its tallest
// block, `gap` between rows and columns (DayColumn sectionList). Two columns are a flow of blocks of one width in a container two
// blocks and a gap wide – a TRAY_FLOW pack of the tray's sorting (trayReflow.ts); one column is a TRAY_LIST (a stack without the
// band around its group: the section bounds it). Per drag frame traySlotAt (against the shown layout, a line tested by its tallest
// block), once per slot change trayShifts (dx and dy per block, the pack laid out again in the new order). One machinery for the
// tray and the sections; the controller (useCalendarDrag) knows a pack by its id.
// The pack holds the section's VISIBLE blocks (collapsed: the first `fit`, sectionBox) in their order, the clock-time and routine
// blocks at its start included – they never move, as they stand before the sortable group [lo, hi). Its rest geometry comes from
// the same block heights DayColumn draws (compactItemSize at sectionSlotWidth, W16), so it needs no measuring.
// Pure TypeScript, deterministic; JS once per data state, never per frame.

import { type RangeSectionMetrics, sectionBox, sectionColumns } from './rangeSections';
import { TRAY_FLOW, TRAY_LIST, type TrayPackGeometry, trayPackGeometry } from './trayReflow';

/**
 * The pack of a collapsed section: its first `fit` blocks (all where they fit) with `heights` in section order, `width` = the day
 * column's width, `sectionHeight` = the section's. Rest rectangles relative to the first block, row by row in sectionColumns.
 */
export function sectionPackGeometry(heights: readonly number[], width: number, sectionHeight: number, m: RangeSectionMetrics): TrayPackGeometry {
  const box = sectionBox(heights, width, sectionHeight, m);
  const shown = heights.slice(0, box.fit);
  const w = box.cols === 2 ? box.itemWidth : box.inner;
  return trayPackGeometry(
    box.cols === 2 ? TRAY_FLOW : TRAY_LIST,
    shown.map(() => w),
    shown,
    m.gap,
    box.inner,
  );
}

/** The sortable group of a section's shown blocks: after the leading fixed ones (a clock time, a routine day) up to the next fixed. */
export function sectionSortGroup(fixed: readonly boolean[]): { lo: number; hi: number } {
  let lo = 0;
  while (lo < fixed.length && fixed[lo]) lo++;
  let hi = lo;
  while (hi < fixed.length && !fixed[hi]) hi++;
  return { lo, hi };
}

/** The pack id of a day's section (the controller's `sectionPacks` key, a block's DragSource place). */
export function sectionPackId(date: string, timeRangeId: string): string {
  return `s|${date}|${timeRangeId}`;
}

/** The pack id of a day's all-day cell (r13-kd6b: it sorts like a section). */
export function allDayPackId(date: string): string {
  return `a|${date}`;
}

/**
 * The sortable run [lo, hi) around `i` of a list whose items carry a sorting group (`keys`; null = the item does not sort): the
 * neighbours of `i` with the same key, without crossing another key or a fixed item. null where `i` itself does not sort.
 */
export function groupRun(keys: readonly (string | null)[], i: number): { lo: number; hi: number } | null {
  const key = keys[i];
  if (key === null || key === undefined) return null;
  let lo = i;
  while (lo > 0 && keys[lo - 1] === key) lo--;
  let hi = i + 1;
  while (hi < keys.length && keys[hi] === key) hi++;
  return { lo, hi };
}

/**
 * r13-kd6b (requirement 3, „auch ein Kasterl von außen nimmt den Index“): the pack of a section an item from elsewhere is dragged
 * into – the section's blocks (`heights`, as shown now) and the dragged one appended as slot n (`dragH`, its height there). Moving
 * that last slot to an index opens the gap there (trayShifts), its shown rectangle is the landing place; at rest it stands where
 * rangeDockRect puts it (below the last block: V291-B). null where the drop changes the layout otherwise (no block yet, one block
 * that splits into two columns, a section that is or becomes full: there the landing place of rangeDockRect stays).
 */
export function sectionInsertPack(heights: readonly number[], dragH: number, width: number, sectionHeight: number, m: RangeSectionMetrics): TrayPackGeometry | null {
  const n = heights.length;
  if (n === 0 || !(dragH > 0)) return null;
  const after = [...heights, dragH];
  if (sectionColumns(width, n, m) !== sectionColumns(width, n + 1, m)) return null;
  if (sectionBox(heights, width, sectionHeight, m).fit < n || sectionBox(after, width, sectionHeight, m).fit < n + 1) return null;
  return sectionPackGeometry(after, width, sectionHeight, m);
}
