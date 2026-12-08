// Time-range sections of a calendar day column (Plan §6.4; r12fs/fs3 Anf. 2–3, Robin N056 point 9, V291: „muss es sich unten
// anschmieden aber das feld darf nicht komplett … den ganzen zeitbereichs … verdecken“): which items a section holds and in
// which order, how tall a compact block is, how many fit, where a dragged item will land (the landing place, FS-E8) and which
// sortKey makes a dropped item the last one without a time. One source for the day column (DayColumn), the calendar's drag
// geometry (Calendar → calendarDock) and the drop (Calendar.onDrop): preview and result cannot drift apart (W16).
// Pure TypeScript, deterministic; measures come as parameters (DayColumn builds them from the tokens, like ALL_DAY_METRICS).
// r13-kd2 (KV-10, KD-E9 A, CAL-19; CAL-02 reading C): an item with a clock time keeps it when it is dropped on a section
// (rangeDropTime) and stands among the timed ones above, where its landing place shows it (sectionIndexOf, rangeSlotRect); a full
// section's landing place is at least one block high, an outline over its last row that hides nothing (`over`).

import { hhmmOf, minutesOf } from '../domain/isoWeek';
import { appendKey, compareBySortKey, keyAbove } from '../domain/sortKeys';
import type { HHMM, Item } from '../domain/types';
import { MIN_DURATION_MIN } from '../domain/validate';
import { subColumnCount } from './cellColumns';
import { type SectionLayout, sectionIndexForMinute } from './timeRangeLayout';

/** Measures of a section in the band mode (DayColumn: SECTION_METRICS). */
export interface RangeSectionMetrics {
  /**
   * The day column's left line: the sections lie inside it, so a section is `width − edge` wide (r12fs/fs3 – laid out on the
   * full width, two blocks plus their gap were 1 px too wide for the section and wrapped into one column).
   */
  edge: number;
  /** Inner padding left/right, top, bottom and the gap between blocks (rows and the two columns). */
  padX: number;
  padTop: number;
  padBottom: number;
  gap: number;
  /** Line „+ n weitere“ below the visible blocks. */
  moreLineH: number;
  /** Compact block without a time line: frame 2 + padding 8 + title line. */
  blockH: number;
  /** Time line of a block with a clock time: margin 2 + line. */
  timeLineH: number;
  /** r13-u2: one more title line of a block whose title wraps (U-E6); without it every block has one line. */
  titleLineH?: number;
  /** Landing place: the height of one compact block. */
  dockH: number;
  /**
   * Smallest free room below the last block that still counts as room (r12fs/fs3). r13-kd2: a full section's place is no longer
   * this slim – it is one block high at the bottom (rangeDockRect `over`); the measure stays for the metrics' shape.
   */
  dockMinH: number;
  /** Two blocks side by side at most (Plan §6.4, the board's sub-column rule). */
  maxColumns: number;
}

/** What a section needs to know of an item. */
export type SectionItem = Pick<Item, 'id' | 'sortKey' | 'start' | 'end' | 'timeRangeId'>;

/** Rectangle in the section's own coordinates (top 0 = the section's top edge, left 0 = the day column's left edge). */
export interface SectionRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** Order in a section: items with a clock time first (by start), then the others by sortKey – binary, as the board (V291-B). */
export function compareInSection(a: SectionItem, b: SectionItem): number {
  if (a.start && b.start) return a.start < b.start ? -1 : a.start > b.start ? 1 : compareBySortKey(a, b);
  if (a.start) return -1;
  if (b.start) return 1;
  return compareBySortKey(a, b);
}

/**
 * Items of each section, in order: by time-range id, else by clock time (the containing or nearest section – no item is lost);
 * an item with neither belongs to none. `sections` in layout order.
 */
export function sectionMembers<T extends SectionItem>(items: readonly T[], sections: readonly Pick<SectionLayout, 'id' | 'fromMin' | 'toMin'>[]): T[][] {
  const out: T[][] = sections.map(() => []);
  for (const it of items) {
    let index = -1;
    if (it.timeRangeId) index = sections.findIndex((s) => s.id === it.timeRangeId);
    else if (it.start) index = sectionIndexForMinute(sections, minutesOf(it.start));
    if (index >= 0) out[index].push(it);
  }
  for (const list of out) list.sort(compareInSection);
  return out;
}

/** Where `item` will stand among a section's `members` (sorted by compareInSection, without it): the count of those before it. */
export function sectionIndexOf(members: readonly SectionItem[], item: SectionItem): number {
  let at = 0;
  for (const m of members) if (compareInSection(m, item) < 0) at += 1;
  return at;
}

/** Last minute of the day (23:59, Entscheidung 7). */
const DAY_LAST_MIN = 23 * 60 + 59;

/**
 * r13-kd2 (KV-10, KD-E9 A, CAL-19): the clock time of an item dropped on section `index` in the band mode; null for an item
 * without one (it takes the range, placeInTimeRange). The section it stands in (by its start, sectionIndexForMinute – where the
 * day column shows it) keeps the time, only the day changes; another section takes it to that section's start with the same
 * duration, the end cut at 23:59 (a start so late that 15 min no longer fit moves back, MIN_DURATION_MIN). Without an end the
 * duration is `defaultDurationMin`. One rule for the drop, the ghost's label and the landing place (preview = result, W16), for
 * an item and for a routine day (moveRecurringDay).
 */
export function rangeDropTime(
  item: Pick<Item, 'start' | 'end'>,
  sections: readonly Pick<SectionLayout, 'fromMin' | 'toMin'>[],
  index: number,
  defaultDurationMin: number,
): { start: HHMM; end: HHMM } | null {
  if (!item.start || index < 0 || index >= sections.length) return null;
  const s = minutesOf(item.start);
  const dur = item.end ? Math.max(MIN_DURATION_MIN, minutesOf(item.end) - s) : Math.max(MIN_DURATION_MIN, Math.round(defaultDurationMin));
  if (sectionIndexForMinute(sections, s) === index) return { start: item.start, end: item.end ?? hhmmOf(Math.min(DAY_LAST_MIN, s + dur)) };
  const end = Math.min(DAY_LAST_MIN, sections[index].fromMin + dur);
  return { start: hhmmOf(Math.min(sections[index].fromMin, end - MIN_DURATION_MIN)), end: hhmmOf(end) };
}

/**
 * Height of a compact block in a section: 26 px, 42 px with a time line (W16: the only source of these heights); r13-u2 (U-E6,
 * requirement 2): each further title line adds `titleLineH` – `titleLines` comes from the title measured at the block's width
 * (DayColumn compactItemHeight, capped at 6 lines there).
 */
export function compactBlockHeight(item: Pick<Item, 'start' | 'end'>, m: RangeSectionMetrics, titleLines: number = 1): number {
  return m.blockH + (Math.max(1, Math.floor(titleLines)) - 1) * (m.titleLineH ?? 0) + (item.start && item.end ? m.timeLineH : 0);
}

/** One or two blocks side by side (two from 468 px and two items, subColumnCount). */
export function sectionColumns(width: number, count: number, m: RangeSectionMetrics): number {
  return subColumnCount(width, count, m.maxColumns);
}

/** Row heights of the first `count` blocks in `cols` columns (a row is as tall as its tallest block). */
function rowHeights(heights: readonly number[], cols: number, count: number): number[] {
  const rows: number[] = [];
  for (let i = 0; i < count; i += cols) {
    let h = 0;
    for (let j = i; j < Math.min(count, i + cols); j++) h = Math.max(h, heights[j]);
    rows.push(h);
  }
  return rows;
}

function stackHeight(rows: readonly number[], gap: number): number {
  let total = 0;
  for (let r = 0; r < rows.length; r++) total += (r > 0 ? gap : 0) + rows[r];
  return total;
}

/**
 * How many blocks fit into the inner height (row by row in `cols` columns)? If not all do, „+ n weitere“ needs a line of its own;
 * returns the number of visible blocks.
 */
export function sectionFit(heights: readonly number[], cols: number, innerH: number, m: RangeSectionMetrics): number {
  const rows = rowHeights(heights, cols, heights.length);
  if (stackHeight(rows, m.gap) <= innerH) return heights.length;
  let used = 0;
  let r = 0;
  for (; r < rows.length; r++) {
    const next = used + (r > 0 ? m.gap : 0) + rows[r];
    if (next + m.gap + m.moreLineH > innerH) break;
    used = next;
  }
  return r * cols;
}

/**
 * Columns, width of one block and number of visible blocks of a collapsed section – what DayColumn lays out. `width` = the day
 * column's width (the section inside its left line); `inner` = the blocks' row width.
 */
/**
 * Most title lines a block may take in a section of `count` blocks (r13-u2, U-E6): the section's height hangs on its time range,
 * not on its blocks – one long title must not hide the others behind „+ n weitere“ or stand alone over an empty section. A single
 * block takes the inner height, with two or more each takes at most half of it (with three or more, minus the „+ n weitere“
 * line), at least one line. The whole title is in the detail card (U-E7).
 */
export function sectionTitleCap(sectionHeight: number, count: number, timeLine: boolean, m: RangeSectionMetrics): number {
  const inner = sectionHeight - m.padTop - m.padBottom;
  const room = count <= 1 ? inner : (inner - m.gap - (count > 2 ? m.gap + m.moreLineH : 0)) / 2;
  const line = m.titleLineH ?? 0;
  if (line <= 0) return 1;
  return Math.max(1, 1 + Math.floor((room - m.blockH - (timeLine ? m.timeLineH : 0)) / line));
}

/** Width of one block in a section of `count` blocks (r13-u2: the width its title is measured at – before the heights). */
export function sectionSlotWidth(width: number, count: number, m: RangeSectionMetrics): number {
  const inner = Math.max(0, width - m.edge - 2 * m.padX);
  return sectionColumns(width, count, m) === 2 ? (inner - m.gap) / 2 : inner;
}

export function sectionBox(heights: readonly number[], width: number, sectionHeight: number, m: RangeSectionMetrics): { cols: number; itemWidth: number; inner: number; fit: number } {
  const cols = sectionColumns(width, heights.length, m);
  const inner = Math.max(0, width - m.edge - 2 * m.padX);
  return { cols, itemWidth: cols === 2 ? (inner - m.gap) / 2 : inner, inner, fit: sectionFit(heights, cols, sectionHeight - m.padTop - m.padBottom, m) };
}

/**
 * r13-kd7 (KD7-E1): the free height below the blocks of a collapsed section – 0 where „+ n weitere“ stands. The section's load text
 * shows only in a line that is free already: it never makes a section taller nor brings „+ n weitere“ sooner.
 */
export function sectionFreeHeight(heights: readonly number[], width: number, sectionHeight: number, m: RangeSectionMetrics): number {
  const { cols, fit } = sectionBox(heights, width, sectionHeight, m);
  if (fit < heights.length) return 0;
  return Math.max(0, sectionHeight - m.padTop - m.padBottom - stackHeight(rowHeights(heights, cols, heights.length), m.gap));
}

/** Landing place: the rectangle and whether the section's one block steps aside for it (the split preview). */
export interface DockRect extends SectionRect {
  /**
   * The section holds one block today and shows two side by side after the drop (r12fs/fs3, Frühprüfung FS3-ZIEHEN-KALENDER-B1):
   * the place is the free cell right of it and the block narrows to its cell while the target holds – the drop lands exactly
   * on the preview and nothing jumps afterwards (the board's reflow pattern). False everywhere else.
   */
  split: boolean;
  /**
   * r13-kd2: the place lies over blocks or „+ n weitere“ (a full section; a clock time among the timed ones above) – drawn above
   * them as an outline with a faint wash that hides nothing (the hour grid's time window), never below them. False: free room.
   */
  over: boolean;
}

/** Width of one block in two columns side by side, or 0 when the column is too narrow for two (subColumnCount, 468 px). */
export function sectionHalfWidth(width: number, m: RangeSectionMetrics): number {
  if (sectionColumns(width, 2, m) !== 2) return 0;
  return (Math.max(0, width - m.edge - 2 * m.padX) - m.gap) / 2;
}

/**
 * Landing place of an item dragged into the section (FS-E8, Analyse kalender.md A): where it will stand after the drop, on free
 * space, never over a block.
 * - empty: at the top, full width;
 * - one column: 4 px below the last block, full width;
 * - two columns (heights by today's count): an odd count → the free cell right of the last block, an even one → the next row on
 *   the left; with one block in a column wide enough for two (one column today, two after the drop) the cell right of it while
 *   the block narrows to the left cell (`split`; Frühprüfung B1: below it in full width the drop jumped to the right after it);
 * - full (a „+ n weitere“ stands, or there is no room below the last block): r13-kd2 (CAL-02 reading C) at the bottom, one
 *   block high (the dragged item's height, as far as the inner height goes); where that reaches over the last row or
 *   „+ n weitere“ it is an outline over them (`over`) – nothing is covered and nothing moves (before: a 12–26 px strip over
 *   „+ n weitere“).
 * `heights` = the section's blocks in order (compactBlockHeight), without the dragged item; `dockH` = the dragged item's own
 * height there (r13-u2), else `m.dockH`.
 */
export function rangeDockRect(input: { heights: readonly number[]; width: number; sectionHeight: number; dockH?: number }, m: RangeSectionMetrics): DockRect {
  const { heights, width, sectionHeight } = input;
  // r13-u2 (requirement 2): the place is as tall as the dragged item will stand there (its title lines), else one compact block
  if (input.dockH !== undefined && input.dockH !== m.dockH) return rangeDockRect({ heights, width, sectionHeight }, { ...m, dockH: input.dockH });
  const n = heights.length;
  const { cols, itemWidth, inner, fit } = sectionBox(heights, width, sectionHeight, m);
  const bottom = sectionHeight - m.padBottom;
  if (n === 0) return { top: m.padTop, left: m.padX, width: inner, height: Math.max(0, Math.min(m.dockH, bottom - m.padTop)), split: false, over: false };
  const half = sectionHalfWidth(width, m);
  if (n === 1 && half > 0 && fit === 1 && m.padTop + Math.max(heights[0], m.dockH) <= bottom) {
    // one block, two after the drop: the right cell of its row, the block steps into the left one (split)
    return { top: m.padTop, left: m.padX + half + m.gap, width: half, height: m.dockH, split: true, over: false };
  }
  const rows = rowHeights(heights, cols, fit);
  const listEnd = m.padTop + stackHeight(rows, m.gap);
  const atBottom = (): DockRect => {
    const height = Math.max(0, Math.min(m.dockH, bottom - m.padTop));
    const top = bottom - height;
    // what stands in the section: the visible rows and, below them, the line „+ n weitere“
    const contentEnd = fit < n ? listEnd + m.gap + m.moreLineH : listEnd;
    return { top, left: m.padX, width: inner, height, split: false, over: top < contentEnd - 0.5 };
  };
  if (fit < n) return atBottom();
  if (cols === 2 && n % 2 === 1) {
    // the free cell right of the last block: its row is at least one block high
    return { top: listEnd - rows[rows.length - 1], left: m.padX + itemWidth + m.gap, width: itemWidth, height: m.dockH, split: false, over: false };
  }
  const top = listEnd + m.gap;
  if (top + m.dockH > bottom) return atBottom();
  return { top, left: m.padX, width: cols === 2 ? itemWidth : inner, height: m.dockH, split: false, over: false };
}

/**
 * r13-kd2 (KV-10): the landing place of an item that will stand at `at` among the section's blocks rather than at their end – a
 * clock time sorts it among the timed ones above. `heights` = the blocks after the drop, in order, the dragged item's at `at`
 * (each at the slot width of that count). Its cell in that layout is where it stands after the drop: over the block standing
 * there now (`over`, an outline that hides nothing). At the end, or behind „+ n weitere“, the place of rangeDockRect.
 */
export function rangeSlotRect(input: { heights: readonly number[]; at: number; width: number; sectionHeight: number }, m: RangeSectionMetrics): DockRect {
  const { heights, at, width, sectionHeight } = input;
  const own = heights[at] ?? m.dockH;
  const others = heights.filter((_, i) => i !== at);
  if (at < 0 || at >= others.length) return rangeDockRect({ heights: others, width, sectionHeight, dockH: own }, m);
  const { cols, itemWidth, inner, fit } = sectionBox(heights, width, sectionHeight, m);
  if (at >= fit) return rangeDockRect({ heights: others, width, sectionHeight, dockH: own }, m);
  const rows = rowHeights(heights, cols, fit);
  const row = Math.floor(at / cols);
  const top = m.padTop + (row > 0 ? stackHeight(rows.slice(0, row), m.gap) + m.gap : 0);
  const two = cols === 2;
  return { top, left: m.padX + (two && at % 2 === 1 ? itemWidth + m.gap : 0), width: two ? itemWidth : inner, height: own, split: false, over: true };
}

/**
 * sortKey for an item dropped into a time range of a day (r12fs/fs3 Anf. 3, V291-B): the item lands as the last one without a
 * clock time. `floorItems` = the items without a time in the target section of that day (the item itself may be among them);
 * `cell` = the target board cell (week × column) without the item; `inCell` = the item already lies in that cell. Returns
 * undefined when the current key already does it (no board change), else a key above the section's largest one, unique in the
 * cell (keyAbove; without a floor the end of the cell, as every other cell change, ensureSortKeys).
 */
export function sectionEndKey(item: Pick<Item, 'id' | 'sortKey'>, inCell: boolean, floorItems: readonly Pick<Item, 'id' | 'sortKey'>[], cell: readonly Pick<Item, 'sortKey'>[]): string | undefined {
  let floor: string | null = null;
  for (const it of floorItems) if (it.id !== item.id && (floor === null || it.sortKey > floor)) floor = it.sortKey;
  if (inCell && (floor === null || item.sortKey > floor)) return undefined;
  return floor === null ? appendKey(cell) : keyAbove(cell, floor);
}

/** The items without a clock time of section `index` (the floor of sectionEndKey). */
export function untimedMembers<T extends SectionItem>(members: readonly T[][], index: number): T[] {
  return (members[index] ?? []).filter((it) => !it.start);
}
