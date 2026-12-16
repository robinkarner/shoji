// Time ranges after a sync (r13-g17, G17-E5, Durchsicht CAL-26): from/to are one group, and where ranges overlap after the merge
// the one with the younger span stays as written while materialize fits the older ones (settleRanges: „Übernehmen und anpassen“,
// else the first gap of 15 minutes). The examples pin the rules of settleRanges; the property test runs 2000 random cases of two
// devices that drag edges (pushing their neighbours), drag dividers and move whole ranges at the same time, with the app's own
// functions (dragRangeBoundary, moveRange) and its own ops (diffToOps), merged in every order: 0 lost ranges, 0 overlaps, 0 items
// without their range, every range the younger device wrote unchanged, A and B the same. Cases without a free gap of 15 minutes
// are counted apart (then the range stays out, as an overlap did before).

import { describe, expect, it } from 'vitest';

import { hhmmOf } from '../../src/core/domain/isoWeek';
import { dragRangeBoundary, freeRangeSlot, moveRange, RANGE_MIN_MIN, rangeBoundaries, settleRanges } from '../../src/core/domain/timeRangeEdit';
import type { Item, TimeRange } from '../../src/core/domain/types';
import { timeRangeErrors, validateTimeRanges } from '../../src/core/domain/validate';
import { packHlc } from '../../src/core/sync/hlc';
import { createLogLine } from '../../src/core/sync/logCodec';
import { materialize } from '../../src/core/sync/materialize';
import { mergeLines } from '../../src/core/sync/merge';
import { diffToOps } from '../../src/core/sync/ops';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import type { LogLine } from '../../src/core/sync/types';

const T = Date.UTC(2026, 9, 9, 12, 0, 0);
const tr = (id: string, from: string, to: string, order = 0): TimeRange => ({ id, name: id, from, to, order });
const spans = (ranges: readonly TimeRange[]) => ranges.map((r) => `${r.id} ${r.from}–${r.to}`).sort();

describe('settleRanges: the younger span stays, the older ones are fitted (G17-E5)', () => {
  it('no overlap: everything unchanged, nothing fitted', () => {
    const r = settleRanges([tr('b', '13:00', '17:00'), tr('a', '08:00', '12:00')]);
    expect(spans(r.ranges)).toEqual(['a 08:00–12:00', 'b 13:00–17:00']);
    expect(r.fitted).toEqual([]);
    expect(r.noRoom).toEqual([]);
  });

  it('an older range that starts before the younger one ends at its start; one that starts inside it begins at its end', () => {
    expect(spans(settleRanges([tr('young', '12:30', '16:30'), tr('old', '08:00', '13:30')]).ranges)).toEqual(['old 08:00–12:30', 'young 12:30–16:30']);
    expect(spans(settleRanges([tr('young', '08:00', '12:00'), tr('old', '11:00', '15:00')]).ranges)).toEqual(['old 12:00–15:00', 'young 08:00–12:00']);
  });

  it('blocked (less than 15 min left, or inside a younger one): the first gap, at most its own length – freeRangeSlot caps it at 2 h', () => {
    // 10 min would remain of „old“ – it moves to the first gap after „young“ (12:00), keeping its 2:10 h within the 2-h cap
    const short = settleRanges([tr('young', '08:10', '12:00'), tr('old', '08:00', '10:10')]);
    expect(spans(short.ranges)).toEqual(['old 12:00–14:00', 'young 08:10–12:00']);
    expect(short.fitted).toEqual(['old']);
    // inside a younger one: own length 30 min, the gap after „young“
    expect(spans(settleRanges([tr('young', '08:00', '12:00'), tr('old', '09:00', '09:30')]).ranges)).toEqual(['old 12:00–12:30', 'young 08:00–12:00']);
    // the first gap of 15 min between the fixed ones comes first
    expect(spans(settleRanges([tr('y1', '08:00', '10:00'), tr('y2', '10:20', '18:00'), tr('old', '09:00', '09:50')]).ranges)).toEqual(['old 10:00–10:20', 'y1 08:00–10:00', 'y2 10:20–18:00']);
  });

  it('several older ranges, each against the ones already fixed (youngest first)', () => {
    const r = settleRanges([tr('c', '10:00', '14:00'), tr('b', '09:00', '11:00'), tr('a', '08:00', '12:00')]);
    // b ends at 10:00 (c); a overlaps b and c: cut against b (starts before it: ends 09:00)
    expect(spans(r.ranges)).toEqual(['a 08:00–09:00', 'b 09:00–10:00', 'c 10:00–14:00']);
    expect(validateTimeRanges(r.ranges)).toEqual([]);
  });

  it('no gap of 15 min left in the day: the range stays out (noRoom), the others are kept', () => {
    const r = settleRanges([tr('y', '00:00', '23:59'), tr('old', '08:00', '09:00')]);
    expect(spans(r.ranges)).toEqual(['y 00:00–23:59']);
    expect(r.noRoom.map((x) => x.id)).toEqual(['old']);
    expect(freeRangeSlot(r.ranges, RANGE_MIN_MIN)).toBeUndefined();
  });
});

/** mulberry32: a small deterministic random stream (the same 2000 cases on every run). */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const int = (rnd: () => number, lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));

/** 2 to 5 ranges without overlap on the 15-min grid, some without a gap (a divider), each 15 min to 4 h. */
function baseRanges(rnd: () => number): TimeRange[] {
  const n = int(rnd, 2, 5);
  const out: TimeRange[] = [];
  let cursor = 15 * int(rnd, 0, 40);
  for (let i = 0; i < n; i++) {
    const from = cursor + (rnd() < 0.4 ? 0 : 15 * int(rnd, 1, 8));
    const to = from + 15 * int(rnd, 1, 16);
    if (to > 23 * 60 + 45) break;
    out.push(tr(`t${i}`, hhmmOf(from), hhmmOf(to), i));
    cursor = to;
  }
  if (out.length < 2) return [tr('t0', '08:00', '12:00', 0), tr('t1', '13:00', '17:00', 1)];
  return out;
}

/** One edit of a device on its own state: an edge or a divider dragged (pushing), or a whole range moved (pushing). */
function edit(rnd: () => number, ranges: readonly TimeRange[]): TimeRange[] {
  const delta = 15 * int(rnd, -16, 16);
  if (rnd() < 0.5) {
    const lines = rangeBoundaries(ranges);
    const b = lines[int(rnd, 0, lines.length - 1)];
    return dragRangeBoundary(ranges, b.key, delta, 15, rnd() < 0.3);
  }
  return moveRange(ranges, ranges[int(rnd, 0, ranges.length - 1)].id, delta, 15);
}

const COLUMN = { id: 'c1', name: 'Arbeit', colorKey: 'blue' as const, order: 0, createdAt: T, updatedAt: T };
const itemIn = (range: TimeRange): Item => ({ id: `i-${range.id}`, title: `In ${range.id}`, columnId: 'c1', week: '2026-W41', date: '2026-10-09', timeRangeId: range.id, sortKey: `a${range.order}`, createdAt: T, updatedAt: T });

function linesOf(ops: ReturnType<typeof diffToOps>, seqs: Map<string, number>): LogLine[] {
  return ops.map((op) => {
    const seq = (seqs.get(op.deviceId) ?? 0) + 1;
    seqs.set(op.deviceId, seq);
    return createLogLine(op, seq);
  });
}

describe('CAL-26 property: concurrent edge drags, pushes and moves on two devices (G17-E5)', () => {
  it('2000 cases: 0 lost ranges, 0 overlaps, 0 items without their range, the younger device’s ranges unchanged, A and B the same', () => {
    const rnd = random(0x17ca1);
    let fitted = 0;
    let withoutRoom = 0;
    let conflicts = 0;
    for (let k = 0; k < 2000; k++) {
      const base = baseRanges(rnd);
      const data: SyncData = { ...emptySyncData(), columns: [COLUMN], timeRanges: base, items: base.map(itemIn) };
      let a = edit(rnd, base);
      if (rnd() < 0.3) a = edit(rnd, a);
      let b = edit(rnd, base);
      if (rnd() < 0.3) b = edit(rnd, b);
      const wallA = T + 10 + int(rnd, 0, 20);
      const wallB = T + 10 + int(rnd, 0, 20);
      const seqs = new Map<string, number>();
      const lines = [
        ...linesOf(diffToOps(emptySyncData(), data, packHlc({ wall: T, counter: 0, node: 'dev-c' }), 'dev-c'), seqs),
        ...linesOf(diffToOps(data, { ...data, timeRanges: a }, packHlc({ wall: wallA, counter: 0, node: 'dev-a' }), 'dev-a'), seqs),
        ...linesOf(diffToOps(data, { ...data, timeRanges: b }, packHlc({ wall: wallB, counter: 0, node: 'dev-b' }), 'dev-b'), seqs),
      ];
      const results = [lines, [...lines].reverse(), [...lines].sort((x, y) => (x.deviceId < y.deviceId ? 1 : -1))].map((ls) => materialize(mergeLines(undefined, ls)));
      const r = results[0];
      const label = `case ${k}: base ${spans(base).join(', ')} · A@${wallA} ${spans(a).join(', ')} · B@${wallB} ${spans(b).join(', ')}`;
      // A and B the same: the merge is order-free, every device computes the same
      for (const other of results.slice(1)) expect(other.data, label).toEqual(r.data);
      const noRoom = r.invalid.filter((i) => i.entity === 'timeRange');
      if (noRoom.length > 0) {
        withoutRoom++;
        // only for want of a gap of 15 min, never for anything else
        expect(noRoom.every((i) => i.code === 'RANGE_OVERLAP'), label).toBe(true);
        expect(freeRangeSlot(r.data.timeRanges, RANGE_MIN_MIN), label).toBeUndefined();
        continue;
      }
      expect(r.invalid, label).toEqual([]);
      // 0 lost ranges, 0 overlaps, each valid
      expect(r.data.timeRanges.map((t) => t.id).sort(), label).toEqual(base.map((t) => t.id).sort());
      expect(validateTimeRanges(r.data.timeRanges), label).toEqual([]);
      for (const t of r.data.timeRanges) expect(timeRangeErrors(t), label).toEqual([]);
      // 0 items without their range
      expect(r.data.items.map((i) => i.timeRangeId).sort(), label).toEqual(base.map((t) => t.id).sort());
      // the younger device's written ranges stand as it wrote them (HLC ties: the higher device id is younger)
      const younger = wallA > wallB ? a : b;
      const youngerWrote = younger.filter((t) => base.find((x) => x.id === t.id)!.from !== t.from || base.find((x) => x.id === t.id)!.to !== t.to);
      for (const t of youngerWrote) expect(r.data.timeRanges.find((x) => x.id === t.id), label).toMatchObject({ from: t.from, to: t.to });
      const older = younger === a ? b : a;
      const olderWrote = older.filter((t) => base.find((x) => x.id === t.id)!.from !== t.from || base.find((x) => x.id === t.id)!.to !== t.to);
      if (youngerWrote.length > 0 && olderWrote.length > 0) conflicts++;
      const merged = new Map(r.data.timeRanges.map((t) => [t.id, t] as const));
      const naive = base.map((t) => younger.find((x) => x.id === t.id && youngerWrote.includes(x)) ?? olderWrote.find((x) => x.id === t.id) ?? t);
      if (naive.some((t) => merged.get(t.id)!.from !== t.from || merged.get(t.id)!.to !== t.to)) fitted++;
    }
    // the figures for the record (Nachweis r13-g17): cases where both devices changed spans, where materialize fitted, without room
    console.info(`CAL-26 property: 2000 cases, ${conflicts} with changes on both devices, ${fitted} fitted, ${withoutRoom} without a gap of 15 min`);
    expect(conflicts).toBeGreaterThan(500);
    expect(fitted).toBeGreaterThan(50);
  });
});
