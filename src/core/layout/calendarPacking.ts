// Überlappungs-Packing im Stundenraster wie Google Kalender (Plan §5.4):
// zusammenhängende Cluster, Spalten greedy first-fit, Breite 1/columnCount.
// r13-kf2 (Auftrag runde13-los-m, Paket KF2, Variante A): the hour grid holds only items with a clock time; the items of a time
// range stand in the hour view's all-day row (calendarOrder sortHourAllDay) – no containers, no bands, no range zones (r13-kd8).

import { hhmmOf, minutesOf } from '../domain/isoWeek';
import type { Item } from '../domain/types';

interface PackBlock {
  id: string;
  startMin: number;
  endMin: number;
}

interface PackedBlock {
  id: string;
  column: number;
  columnCount: number;
}

export function packOverlaps(blocks: readonly PackBlock[]): PackedBlock[] {
  const sorted = [...blocks].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
  const out: PackedBlock[] = [];
  let cluster: { block: PackBlock; column: number }[] = [];
  let columnsEnd: number[] = [];
  let clusterEnd = -Infinity;

  const flush = () => {
    const count = columnsEnd.length;
    for (const entry of cluster) out.push({ id: entry.block.id, column: entry.column, columnCount: count });
    cluster = [];
    columnsEnd = [];
    clusterEnd = -Infinity;
  };

  for (const b of sorted) {
    if (cluster.length > 0 && b.startMin >= clusterEnd) flush();
    let col = columnsEnd.findIndex((end) => end <= b.startMin);
    if (col < 0) {
      col = columnsEnd.length;
      columnsEnd.push(b.endMin);
    } else {
      columnsEnd[col] = b.endMin;
    }
    cluster.push({ block: b, column: col });
    if (b.endMin > clusterEnd) clusterEnd = b.endMin;
  }
  if (cluster.length > 0) flush();
  return out;
}

/**
 * r13-kd2 (KV-16, CAL-02 reading B; Abweichung 5, a yes-or-no question to Robin): the fine gap between two blocks of the hour
 * grid that follow each other directly (09–10 and 10–11 read as one block before). Gestaltungsdetail (Leitung, N043): 2 px – the
 * time geometry stays, the later block starts 2 px lower; 0 takes it back.
 */
export const BLOCK_JOINT_PX = 2;

interface JointBlock {
  id: string;
  startMin: number;
  endMin: number;
  column: number;
  columnCount: number;
}

/**
 * Blocks that start exactly where another one ends and stand over it (their packed widths overlap): these start a joint lower
 * (BLOCK_JOINT_PX). Fractions of the day column as packOverlaps lays them out (column / columnCount).
 */
export function blockJoints(blocks: readonly JointBlock[]): Set<string> {
  const out = new Set<string>();
  const byEnd = new Map<number, JointBlock[]>();
  for (const b of blocks) {
    const list = byEnd.get(b.endMin);
    if (list) list.push(b);
    else byEnd.set(b.endMin, [b]);
  }
  for (const b of blocks) {
    const before = byEnd.get(b.startMin);
    if (!before) continue;
    const left = b.column / b.columnCount;
    const right = (b.column + 1) / b.columnCount;
    if (before.some((a) => a.id !== b.id && a.column / a.columnCount < right && left < (a.column + 1) / a.columnCount)) out.add(b.id);
  }
  return out;
}

/** Where a block stands in its day column: its packed column, the cluster's column count and the joint. */
export interface HourSlot {
  column: number;
  columnCount: number;
  /** It starts where another block above it ends (blockJoints): BLOCK_JOINT_PX lower. */
  joint: boolean;
}

/** What the hour grid packs: an item's id and its clock time (an item without one stands in no column). */
type HourItem = Pick<Item, 'id' | 'start' | 'end'>;

/**
 * The hour grid of one day column: every item with a clock time (start and end) as a block over its time, packed (packOverlaps),
 * with the joint where a block starts as another one above it ends (blockJoints). Items without a clock time stand in none. By id;
 * deterministic.
 */
export function packHourGrid(items: readonly HourItem[]): Map<string, HourSlot> {
  const timed: { id: string; startMin: number; endMin: number }[] = [];
  for (const it of items) if (it.start && it.end) timed.push({ id: it.id, startMin: minutesOf(it.start), endMin: minutesOf(it.end) });
  const packed = new Map(packOverlaps(timed).map((p) => [p.id, p]));
  const joints = BLOCK_JOINT_PX > 0 ? blockJoints(timed.map((b) => ({ ...b, ...(packed.get(b.id) ?? { column: 0, columnCount: 1 }) }))) : new Set<string>();
  const out = new Map<string, HourSlot>();
  for (const b of timed) {
    const p = packed.get(b.id);
    out.set(b.id, { column: p?.column ?? 0, columnCount: p?.columnCount ?? 1, joint: joints.has(b.id) });
  }
  return out;
}

/** The day's last minute: a dropped block ends at 23:59 at the latest (the drop keeps start + duration within it). */
const DAY_LAST_MINUTE = 24 * 60 - 1;

/**
 * r13-kd2 (R13-KD2-B3): the clock times at which `dragged`, dropped into this day's hour grid as a block of `durationMin`, would
 * start a joint lower – it starts where another block ends and stands over it (packHourGrid, blockJoints). The time window of the
 * drop stands as the block will (Vorschau gleich Ergebnis). Only the ends of the other blocks can be such a start; each is packed
 * once with the item placed there. Sorted, deterministic.
 */
export function hourJointStarts<T extends HourItem>(items: readonly T[], dragged: T, durationMin: number): number[] {
  const without = items.filter((x) => x.id !== dragged.id);
  const ends = new Set<number>();
  for (const it of without) if (it.start && it.end) ends.add(minutesOf(it.end));
  const out: number[] = [];
  for (const end of [...ends].sort((a, b) => a - b)) {
    if (!(durationMin > 0) || end + durationMin > DAY_LAST_MINUTE) continue;
    const placed = { ...dragged, start: hhmmOf(end), end: hhmmOf(end + durationMin) };
    if (packHourGrid([...without, placed]).get(dragged.id)?.joint) out.push(end);
  }
  return out;
}

/** A rectangle in a day column of the hour grid – top in content coordinates, left relative to the column. */
export interface HourRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** Measures of the hour grid's blocks (DayColumn): the joint (BLOCK_JOINT_PX) and the smallest height of a block. */
export interface HourEntryMetrics {
  jointPx: number;
  minH: number;
}

/**
 * Where a block of the hour grid stands in a day column `width` wide – its packed column of the cluster's count over (width − 4)
 * with 2 px at the edges, from start to end at `pxPerMin`, a joint lower where it starts as another one ends. Alone in its cluster
 * it takes the whole column (r13-kf2, Anf. 5c).
 */
export function hourEntryRect(slot: HourSlot, startMin: number, endMin: number, width: number, pxPerMin: number, m: HourEntryMetrics): HourRect {
  const colW = (width - 4) / Math.max(1, slot.columnCount);
  const joint = slot.joint ? m.jointPx : 0;
  return { top: startMin * pxPerMin + joint, left: 2 + slot.column * colW, width: colW - 2, height: Math.max(m.minH, (endMin - startMin) * pxPerMin - joint) };
}
