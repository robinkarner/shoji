// Old range edges beside new spans (r13-sr2 requirement 2, P-SR2-2, R13-G17-B2): an app with sync schema 5 writes one edge of a
// range alone (`from` or `to`), schema 6 writes the span as a whole. Field by field that can give from ≥ to; materialize keeps the
// younger edge and moves the older one to it ∓ RANGE_MIN_MIN within the day (edgesInOrder), before settleRanges – never an invalid
// pair, the range stays (ADR 0021 point 6), every order of the lines alike. Property, 2000 cases.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { hhmmOf, minutesOf } from '../../src/core/domain/isoWeek';
import { RANGE_DAY_END, RANGE_MIN_MIN } from '../../src/core/domain/timeRangeEdit';
import { compareHlc, packHlc } from '../../src/core/sync/hlc';
import { materialize } from '../../src/core/sync/materialize';
import { mergeLines } from '../../src/core/sync/merge';
import { LOG_VERSION, type LogLine, type SyncOp } from '../../src/core/sync/types';

const RUNS = 2000;
const SEED = 13_2202;
const T = Date.UTC(2026, 10, 2, 8, 0, 0);
const RANGE = { name: 'Vormittag', from: '08:00', to: '12:00', order: 0, colorKey: null };

type Write = { kind: 'from' | 'to' | 'span'; dev: 'dev-a' | 'dev-b' | 'dev-o'; wall: number; a: number; b: number };
const arbWrite: fc.Arbitrary<Write> = fc.record({
  kind: fc.constantFrom<Write['kind']>('from', 'to', 'span'),
  dev: fc.constantFrom<Write['dev']>('dev-a', 'dev-b', 'dev-o'),
  wall: fc.integer({ min: 1, max: 40 }),
  // minutes of the day, at the borders often
  a: fc.oneof(fc.integer({ min: 0, max: RANGE_DAY_END }), fc.constantFrom(0, RANGE_DAY_END, 8 * 60, 12 * 60)),
  b: fc.oneof(fc.integer({ min: 0, max: RANGE_DAY_END }), fc.constantFrom(0, RANGE_DAY_END, 8 * 60, 12 * 60)),
});

function linesOf(writes: readonly Write[]): LogLine[] {
  const seqs = new Map<string, number>();
  const line = (deviceId: string, op: Omit<SyncOp, 'deviceId'>): LogLine => {
    const seq = (seqs.get(deviceId) ?? 0) + 1;
    seqs.set(deviceId, seq);
    return { ...op, deviceId, v: LOG_VERSION, seq, sha256: '' } as LogLine;
  };
  const out = [line('dev-c', { hlc: packHlc({ wall: T, counter: 0, node: 'dev-c' }), entity: 'timeRange', id: 't1', kind: 'put', fields: RANGE })];
  for (const w of writes) {
    const hlc = packHlc({ wall: T + w.wall * 1000, counter: 0, node: w.dev });
    // the old app writes an edge alone; the new app the span, always a valid one
    const fields =
      w.kind === 'from' ? { from: hhmmOf(w.a) } : w.kind === 'to' ? { to: hhmmOf(w.a) } : { from: hhmmOf(Math.min(w.a, w.b, RANGE_DAY_END - 1)), to: hhmmOf(Math.max(Math.max(w.a, w.b), Math.min(w.a, w.b, RANGE_DAY_END - 1) + 1)) };
    out.push(line(w.dev, { hlc, entity: 'timeRange', id: 't1', kind: 'patch', fields }));
  }
  return out;
}

/** The register of a field after all writes: the line with the highest stamp that wrote it. */
function winner(lines: readonly LogLine[], field: 'from' | 'to'): LogLine {
  const writing = lines.filter((l) => l.fields && field in l.fields);
  return writing.reduce((best, l) => ((compareHlc(l.hlc, best.hlc) || l.seq - best.seq) > 0 ? l : best));
}

describe('P-SR2-2 old range edges beside new spans: property (2000 cases)', () => {
  it('never an invalid pair; the younger edge stays, the older one goes to it ∓ 15 minutes within the day; every order alike', () => {
    let fixed = 0;
    let border = 0;
    fc.assert(
      fc.property(fc.array(arbWrite, { minLength: 1, maxLength: 6 }), fc.integer({ min: 0, max: 2 ** 31 - 1 }), (writes, shuffleSeed) => {
        const lines = linesOf(writes);
        // three orders: as written, reversed, shuffled
        const shuffled = [...lines];
        let s = shuffleSeed;
        for (let i = shuffled.length - 1; i > 0; i--) {
          s = (s * 1103515245 + 12345) % 2 ** 31;
          const j = s % (i + 1);
          [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        const results = [lines, [...lines].reverse(), shuffled].map((ls) => materialize(mergeLines(undefined, ls)));
        expect(results[1].data.timeRanges).toEqual(results[0].data.timeRanges);
        expect(results[2].data.timeRanges).toEqual(results[0].data.timeRanges);
        const r = results[0];
        expect(r.invalid.filter((i) => i.entity === 'timeRange')).toEqual([]);
        expect(r.data.timeRanges).toHaveLength(1);
        const range = r.data.timeRanges[0];
        expect(minutesOf(range.from)).toBeLessThan(minutesOf(range.to));
        const wf = winner(lines, 'from');
        const wt = winner(lines, 'to');
        const from = wf.fields!.from as string;
        const to = wt.fields!.to as string;
        if (minutesOf(from) < minutesOf(to)) {
          // a valid pair is never touched
          expect([range.from, range.to]).toEqual([from, to]);
          return;
        }
        fixed++;
        const toYounger = (compareHlc(wt.hlc, wf.hlc) || wt.seq - wf.seq) > 0;
        if (toYounger && minutesOf(to) > 0) expect([range.from, range.to]).toEqual([hhmmOf(Math.max(0, minutesOf(to) - RANGE_MIN_MIN)), to]);
        else if (!toYounger && minutesOf(from) < RANGE_DAY_END) expect([range.from, range.to]).toEqual([from, hhmmOf(Math.min(RANGE_DAY_END, minutesOf(from) + RANGE_MIN_MIN))]);
        else {
          // at the day's border the younger edge yields as little as needed
          border++;
          expect([range.from, range.to]).toEqual(toYounger ? ['00:00', hhmmOf(RANGE_MIN_MIN)] : [hhmmOf(RANGE_DAY_END - RANGE_MIN_MIN), hhmmOf(RANGE_DAY_END)]);
        }
      }),
      { numRuns: RUNS, seed: SEED },
    );
    console.info(`P-SR2-2 Statistik: ${JSON.stringify({ cases: RUNS, fixed, border })}`);
    expect(fixed).toBeGreaterThan(RUNS / 10);
    expect(border).toBeGreaterThan(0);
  });
});
