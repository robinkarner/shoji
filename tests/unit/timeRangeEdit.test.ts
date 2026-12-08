// Boundaries of time ranges (r13-kd1, KV-06, KD-E1 A): divider and edges, pushing the neighbour instead of stopping at it (the
// earlier case „sperrt am Nachbarn“ held exactly the behaviour Robin reported as CAL-02 – changed after KD-E1, L-78), snap,
// minimum 15 min, day limits, never an overlap; free place for a new range.

import { describe, expect, it } from 'vitest';

import { minutesOf } from '../../src/core/domain/isoWeek';
import {
  applyBoundary,
  applyMove,
  BOUNDARY_DIVIDER,
  BOUNDARY_END,
  BOUNDARY_START,
  boundaryEdges,
  boundarySpan,
  byStart,
  dragRangeBoundary,
  fitBlockedText,
  fitNeighbours,
  fitNoticeText,
  fitRangeEdit,
  freeRangeSlot,
  GAP_ADD_MIN,
  moveEdges,
  moveRange,
  moveSpan,
  newRangeIn,
  RANGE_DAY_END,
  RANGE_MIN_MIN,
  rangeBoundaries,
  snapBoundary,
  snapMove,
} from '../../src/core/domain/timeRangeEdit';
import type { TimeRange } from '../../src/core/domain/types';
import { validateTimeRangeSet } from '../../src/core/domain/validate';
import { coverageTimeout } from './coverageRun';

const R = (id: string, from: string, to: string): TimeRange => ({ id, name: id, from, to, order: 0 });
const seed = [R('vor', '08:00', '12:00'), R('nach', '13:00', '17:00'), R('abend', '18:00', '22:00')];
/** Vormittag and Nachmittag without a gap (CAL-02 reading A: the state Robin reported). */
const closed = [R('vor', '08:00', '13:00'), R('nach', '13:00', '17:00'), R('abend', '18:00', '22:00')];
const span = (set: readonly TimeRange[], id: string) => set.map((r) => `${r.id} ${r.from}–${r.to}`).find((s) => s.startsWith(`${id} `));

describe('rangeBoundaries', () => {
  it('two edges per gap, one divider where two ranges meet, in time order', () => {
    expect(rangeBoundaries(seed).map((b) => [b.key, b.kind, b.minute])).toEqual([
      ['vor:from', BOUNDARY_START, 480],
      ['vor:to', BOUNDARY_END, 720],
      ['nach:from', BOUNDARY_START, 780],
      ['nach:to', BOUNDARY_END, 1020],
      ['abend:from', BOUNDARY_START, 1080],
      ['abend:to', BOUNDARY_END, 1320],
    ]);
    expect(rangeBoundaries([...closed].reverse()).map((b) => b.key)).toEqual(['vor:from', 'vor|nach', 'nach:to', 'abend:from', 'abend:to']);
    const d = rangeBoundaries(closed)[1];
    expect(d).toEqual({ key: 'vor|nach', kind: BOUNDARY_DIVIDER, minute: 780, above: 'vor', below: 'nach' });
  });
});

describe('dragRangeBoundary – edge with a gap', () => {
  it('snaps to the grid: end 17:00 + 22 min → 17:15, + 23 min → 17:30 (15-min grid)', () => {
    expect(span(dragRangeBoundary(seed, 'nach:to', 22, 15), 'nach')).toBe('nach 13:00–17:15');
    expect(span(dragRangeBoundary(seed, 'nach:to', 23, 15), 'nach')).toBe('nach 13:00–17:30');
  });

  it('KD-E1 A: pushes the neighbour instead of stopping at it, until the neighbour has 15 min', () => {
    const down = dragRangeBoundary(seed, 'nach:to', 90, 15);
    expect([span(down, 'nach'), span(down, 'abend')]).toEqual(['nach 13:00–18:30', 'abend 18:30–22:00']);
    const far = dragRangeBoundary(seed, 'nach:to', 1000, 15);
    expect([span(far, 'nach'), span(far, 'abend')]).toEqual(['nach 13:00–21:45', 'abend 21:45–22:00']);
    const up = dragRangeBoundary(seed, 'nach:from', -300, 15);
    expect([span(up, 'vor'), span(up, 'nach')]).toEqual(['vor 08:00–08:15', 'nach 08:15–17:00']);
  });

  it('pushed, never pulled: up to the neighbour and back, the neighbour stays where it was', () => {
    for (const d of [15, 30, 45, 60]) expect(span(dragRangeBoundary(seed, 'nach:to', d, 15), 'abend')).toBe('abend 18:00–22:00');
    expect(span(dragRangeBoundary(seed, 'nach:to', 75, 15), 'abend')).toBe('abend 18:15–22:00');
    expect(span(dragRangeBoundary(seed, 'nach:from', -45, 15), 'vor')).toBe('vor 08:00–12:00');
  });

  it('minimum 15 min of the range itself, day limits 00:00 and 23:59', () => {
    expect(span(dragRangeBoundary(seed, 'vor:to', -1000, 15), 'vor')).toBe('vor 08:00–08:15');
    expect(span(dragRangeBoundary(seed, 'vor:from', 1000, 15), 'vor')).toBe('vor 11:45–12:00');
    expect(span(dragRangeBoundary(seed, 'vor:from', -2000, 15), 'vor')).toBe('vor 00:00–12:00');
    expect(span(dragRangeBoundary(seed, 'abend:to', 2000, 15), 'abend')).toBe(`abend 18:00–23:59`);
    expect(minutesOf('23:59')).toBe(RANGE_DAY_END);
  });

  it('unknown key: the set unchanged', () => {
    expect(dragRangeBoundary(seed, 'x:to', 10, 15)).toEqual(seed);
  });
});

describe('dragRangeBoundary – divider (CAL-02 reading A)', () => {
  it('the shared line moves both ways, both ranges change', () => {
    const down = dragRangeBoundary(closed, 'vor|nach', 60, 15);
    expect([span(down, 'vor'), span(down, 'nach')]).toEqual(['vor 08:00–14:00', 'nach 14:00–17:00']);
    const up = dragRangeBoundary(closed, 'vor|nach', -60, 15);
    expect([span(up, 'vor'), span(up, 'nach')]).toEqual(['vor 08:00–12:00', 'nach 12:00–17:00']);
  });

  it('stops where one side would have less than 15 min', () => {
    expect(span(dragRangeBoundary(closed, 'vor|nach', -1000, 15), 'nach')).toBe('nach 08:15–17:00');
    expect(span(dragRangeBoundary(closed, 'vor|nach', 1000, 15), 'vor')).toBe('vor 08:00–16:45');
  });

  it('Alt moves only the side that shrinks: a gap opens', () => {
    const up = dragRangeBoundary(closed, 'vor|nach', -60, 15, true);
    expect([span(up, 'vor'), span(up, 'nach')]).toEqual(['vor 08:00–12:00', 'nach 13:00–17:00']);
    const down = dragRangeBoundary(closed, 'vor|nach', 60, 15, true);
    expect([span(down, 'vor'), span(down, 'nach')]).toEqual(['vor 08:00–13:00', 'nach 14:00–17:00']);
  });
});

describe('boundary worklet parts give the same result as the whole set', () => {
  it('snapBoundary + boundaryEdges + applyBoundary = dragRangeBoundary for every line, snap and offset', () => {
    const sets: TimeRange[][] = [seed, closed, [...closed].reverse(), [R('p', '06:00', '08:10'), R('q', '08:10', '08:25'), R('r', '08:25', '23:59')], [R('solo', '00:07', '23:52')]];
    for (const set of sets) {
      for (const b of rangeBoundaries(set)) {
        for (const snap of [0, 1, 5, 15, 30]) {
          const sp = boundarySpan(set, b, snap)!;
          for (const alt of [false, true]) {
            for (let d = -1500; d <= 1500; d += 7.3) {
              const lead = snapBoundary(sp, sp.base + d);
              const changed = applyBoundary(set, b, sp, lead, alt);
              const whole = dragRangeBoundary(set, b.key, d, snap, alt);
              for (const c of changed) expect(whole.find((r) => r.id === c.id)).toEqual(c);
              expect(whole.filter((r, i) => r !== set[i]).length).toBe(changed.length);
            }
          }
        }
      }
    }
    // the default limit (30 s since 2026-11-19), longer only while coverage is collected (R13-W3-B1)
  }, coverageTimeout(30_000));

  it('boundaryEdges: an edge pushes only past the neighbour, the divider moves both', () => {
    const end = boundarySpan(seed, rangeBoundaries(seed)[3], 15)!; // nach:to, neighbour abend at 18:00
    expect(boundaryEdges(end, 1080, false)).toEqual({ upperTo: 1080, lowerFrom: -1 });
    expect(boundaryEdges(end, 1095, false)).toEqual({ upperTo: 1095, lowerFrom: 1095 });
    const div = boundarySpan(closed, rangeBoundaries(closed)[1], 15)!;
    expect(boundaryEdges(div, 800, false)).toEqual({ upperTo: 800, lowerFrom: 800 });
    expect(boundaryEdges(div, 780, true)).toEqual({ upperTo: -1, lowerFrom: -1 });
  });
});

describe('never an overlap (I7), every range keeps 15 min', () => {
  it('for every line of many sets, every offset, with and without Alt', () => {
    let seedN = 7;
    const rnd = () => {
      seedN = (seedN * 1103515245 + 12345) % 2147483648;
      return seedN / 2147483648;
    };
    const hh = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    for (let n = 0; n < 60; n++) {
      // 1 to 5 ranges, each ≥ 15 min, gaps 0 to 120 min (0 often: dividers)
      const set: TimeRange[] = [];
      let t = Math.floor(rnd() * 600);
      const count = 1 + Math.floor(rnd() * 5);
      for (let i = 0; i < count && t < RANGE_DAY_END - 30; i++) {
        const dur = RANGE_MIN_MIN + Math.floor(rnd() * 200);
        const to = Math.min(RANGE_DAY_END, t + dur);
        if (to - t < RANGE_MIN_MIN) break;
        set.push(R(`r${i}`, hh(t), hh(to)));
        t = to + (rnd() < 0.4 ? 0 : Math.floor(rnd() * 120));
      }
      expect(validateTimeRangeSet(set)).toEqual([]);
      for (const b of rangeBoundaries(set)) {
        for (const alt of [false, true]) {
          for (let d = -900; d <= 900; d += 37) {
            const next = dragRangeBoundary(set, b.key, d, 15, alt);
            expect(validateTimeRangeSet(next)).toEqual([]);
            for (const r of next) expect(minutesOf(r.to) - minutesOf(r.from)).toBeGreaterThanOrEqual(RANGE_MIN_MIN);
          }
        }
      }
    }
  });
});

describe('freeRangeSlot', () => {
  it('without ranges 08:00–12:00', () => {
    expect(freeRangeSlot([])).toEqual({ from: 480, to: 720 });
  });

  it('first gap ≥ 60 min, at most 2 h long', () => {
    expect(freeRangeSlot([R('a', '08:00', '10:00'), R('b', '13:00', '14:00')])).toEqual({ from: 600, to: 720 });
    // seed: gaps only 60 min (12–13, 17–18) → the first
    expect(freeRangeSlot(seed)).toEqual({ from: 720, to: 780 });
  });

  it('else after the last, else before the first, else no room', () => {
    expect(freeRangeSlot([R('a', '06:00', '20:00')])).toEqual({ from: 1200, to: 1320 });
    expect(freeRangeSlot([R('a', '06:00', '23:30')])).toEqual({ from: 240, to: 360 });
    expect(freeRangeSlot([R('a', '00:30', '23:30')], 60)).toBeUndefined();
  });
});

// ── KV-07: a whole range moves, the window fits its neighbours, one rule for new ranges ──

const hh = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

describe('moveRange – a whole range keeps its duration and pushes like an edge (KV-07)', () => {
  it('moves with its duration, snapped to the grid', () => {
    expect(span(moveRange(seed, 'nach', 30, 15), 'nach')).toBe('nach 13:30–17:30');
    expect(span(moveRange(seed, 'nach', -22, 15), 'nach')).toBe('nach 12:45–16:45');
  });

  it('pushes the neighbour it reaches until that one has 15 min; both sides', () => {
    const down = moveRange(seed, 'nach', 90, 15);
    expect([span(down, 'nach'), span(down, 'abend')]).toEqual(['nach 14:30–18:30', 'abend 18:30–22:00']);
    const far = moveRange(seed, 'nach', 1000, 15);
    expect([span(far, 'nach'), span(far, 'abend')]).toEqual(['nach 17:45–21:45', 'abend 21:45–22:00']);
    const up = moveRange(seed, 'nach', -600, 15);
    expect([span(up, 'vor'), span(up, 'nach')]).toEqual(['vor 08:00–08:15', 'nach 08:15–12:15']);
  });

  it('pushed, never pulled: a range moved away from its neighbour without a gap opens one (the way to a gap by touch)', () => {
    const up = moveRange(closed, 'nach', -30, 15);
    expect([span(up, 'vor'), span(up, 'nach')]).toEqual(['vor 08:00–12:30', 'nach 12:30–16:30']);
    const down = moveRange(closed, 'nach', 30, 15);
    expect([span(down, 'vor'), span(down, 'nach')]).toEqual(['vor 08:00–13:00', 'nach 13:30–17:30']);
  });

  it('day limits 00:00 and 23:59; unknown id: the set unchanged', () => {
    const edges = [R('a', '01:00', '03:00'), R('b', '20:00', '23:00')];
    expect(span(moveRange(edges, 'a', -300, 15), 'a')).toBe('a 00:00–02:00');
    expect(span(moveRange(edges, 'b', 300, 15), 'b')).toBe('b 20:59–23:59');
    expect(moveRange(seed, 'nix', 30, 15)).toEqual(seed);
  });

  it('worklet parts (moveSpan, snapMove, moveEdges, applyMove) give the same set; never an overlap, duration kept', () => {
    for (const set of [seed, closed, [R('k', '12:15', '12:30'), ...seed]]) {
      for (const r of set) {
        const s = moveSpan(set, r.id, 15)!;
        for (let d = -900; d <= 900; d += 29) {
          const from = snapMove(s, s.base + d);
          const changed = applyMove(set, r.id, s, from);
          const byId = new Map(changed.map((c) => [c.id, c]));
          const next = set.map((x) => byId.get(x.id) ?? x);
          expect(next).toEqual(moveRange(set, r.id, d, 15));
          expect(validateTimeRangeSet(next)).toEqual([]);
          for (const x of next) expect(minutesOf(x.to) - minutesOf(x.from)).toBeGreaterThanOrEqual(RANGE_MIN_MIN);
          const moved = next.find((x) => x.id === r.id)!;
          expect(minutesOf(moved.to) - minutesOf(moved.from)).toBe(minutesOf(r.to) - minutesOf(r.from));
          const { upperTo, lowerFrom } = moveEdges(s, from);
          expect(changed.length).toBe(from === s.base ? 0 : 1 + (upperTo >= 0 ? 1 : 0) + (lowerFrom >= 0 ? 1 : 0));
        }
      }
    }
  });
});

describe('fitNeighbours – „Übernehmen und anpassen“ instead of the stop (KV-07)', () => {
  it('a later end makes the neighbour below start there', () => {
    const r = fitNeighbours(seed, R('vor', '08:00', '13:30'));
    expect(r.blocked).toBeUndefined();
    expect(r.changed).toEqual([R('nach', '13:30', '17:00')]);
    expect(r.notes).toEqual([{ id: 'nach', name: 'nach', edge: 'from', minute: 810 }]);
  });

  it('an earlier start makes the neighbour above end there; both at once', () => {
    const r = fitNeighbours(seed, R('nach', '11:30', '18:30'));
    expect(r.changed).toEqual([R('vor', '08:00', '11:30'), R('abend', '18:30', '22:00')]);
    expect(r.notes.map((n) => [n.id, n.edge, n.minute])).toEqual([
      ['vor', 'to', 690],
      ['abend', 'from', 1110],
    ]);
  });

  it('blocked when a neighbour would keep less than 15 min or lie inside; touching is no overlap', () => {
    expect(fitNeighbours(seed, R('vor', '08:00', '16:50')).blocked?.id).toBe('nach');
    expect(fitNeighbours(seed, R('vor', '08:00', '17:30')).blocked?.id).toBe('nach');
    expect(fitNeighbours(seed, R('vor', '08:00', '16:45')).changed).toEqual([R('nach', '16:45', '17:00')]);
    expect(fitNeighbours(seed, R('vor', '08:00', '13:00'))).toEqual({ changed: [], notes: [], blocked: undefined });
  });

  it('the fitted set never overlaps', () => {
    for (let from = 0; from < 1380; from += 23) {
      for (let len = 15; len < 600 && from + len <= RANGE_DAY_END; len += 41) {
        const draft = R('nach', hh(from), hh(from + len));
        const r = fitNeighbours(seed, draft);
        if (r.blocked) continue;
        const byId = new Map([...r.changed, draft].map((c) => [c.id, c]));
        expect(validateTimeRangeSet(seed.map((x) => byId.get(x.id) ?? x))).toEqual([]);
      }
    }
  });
});

describe('fitRangeEdit – one rule for the window and the list in the settings (r13-kb1, KB1-E1, R13-KD1-B8)', () => {
  const apply = (set: readonly TimeRange[], write: readonly TimeRange[]) => {
    const byId = new Map(write.map((w) => [w.id, w]));
    return set.map((x) => byId.get(x.id) ?? x).map((x) => `${x.id} ${x.from}–${x.to}`);
  };

  it('the six inputs of the Abnahme: front, back, inside, a neighbour below 15 min, a gap, the end 23:59', () => {
    const cases: [string, TimeRange, string[] | 'blocked', string][] = [
      ['overlap at the front', R('nach', '11:00', '17:00'), ['vor 08:00–11:00', 'nach 11:00–17:00', 'abend 18:00–22:00'], 'vor endet dann 11:00'],
      ['overlap at the back', R('vor', '08:00', '13:30'), ['vor 08:00–13:30', 'nach 13:30–17:00', 'abend 18:00–22:00'], 'nach beginnt dann 13:30'],
      ['wholly inside a neighbour', R('abend', '14:00', '16:00'), ['vor 08:00–12:00', 'nach 13:00–14:00', 'abend 14:00–16:00'], 'nach endet dann 14:00'],
      ['a neighbour would keep less than 15 min', R('vor', '08:00', '16:50'), 'blocked', ''],
      ['into the gap', R('vor', '08:00', '12:30'), ['vor 08:00–12:30', 'nach 13:00–17:00', 'abend 18:00–22:00'], ''],
      ['the end 23:59', R('abend', '18:00', '23:59'), ['vor 08:00–12:00', 'nach 13:00–17:00', 'abend 18:00–23:59'], ''],
    ];
    for (const [title, draft, want, notice] of cases) {
      const fit = fitRangeEdit(seed, draft);
      if (want === 'blocked') {
        expect(fit.blocked?.id, title).toBe('nach');
        expect(fit.write, title).toEqual([]);
        expect(fitBlockedText(fit.blocked!), title).toBe('„nach“ hätte dann weniger als 15 Minuten');
        continue;
      }
      expect(fit.blocked, title).toBeUndefined();
      expect(fit.write[0], `${title}: the draft first`).toEqual(draft);
      expect(apply(seed, fit.write), title).toEqual(want);
      expect(fitNoticeText(fit.notes), title).toBe(notice);
      expect(validateTimeRangeSet(seed.map((x) => fit.write.find((w) => w.id === x.id) ?? x)), title).toEqual([]);
    }
  });

  it('the undo label names a fitted neighbour; two neighbours in the plural; the hint joins them with „ · “', () => {
    expect(fitRangeEdit(seed, R('vor', '08:00', '12:30')).label).toBe('Zeitbereich geändert');
    expect(fitRangeEdit(seed, R('vor', '08:00', '13:30')).label).toBe('Zeitbereich geändert, Nachbar angepasst');
    const both = fitRangeEdit(seed, R('nach', '11:30', '18:30'));
    expect(both.label).toBe('Zeitbereich geändert, Nachbarn angepasst');
    expect(fitNoticeText(both.notes)).toBe('vor endet dann 11:30 · abend beginnt dann 18:30');
    expect(both.write.map((w) => w.id)).toEqual(['nach', 'vor', 'abend']);
  });
});

describe('one rule for a new range (E-29f A) and the order of the list', () => {
  it('newRangeIn: „Neuer Bereich“ on the slot with the next order', () => {
    const set = [
      { ...R('a', '08:00', '10:00'), order: 4 },
      { ...R('b', '13:00', '14:00'), order: 1 },
    ];
    expect(newRangeIn(set, freeRangeSlot(set)!, 'x')).toEqual({ id: 'x', name: 'Neuer Bereich', from: '10:00', to: '12:00', order: 5 });
    expect(newRangeIn([], { from: 480, to: 720 }, 'y').order).toBe(0);
  });

  it('byStart: in time order, whatever the order of creation', () => {
    const set = [
      { ...R('spät', '18:00', '20:00'), order: 0 },
      { ...R('mittag', '12:00', '13:00'), order: 2 },
      { ...R('früh', '08:00', '12:00'), order: 1 },
    ];
    expect([...set].sort(byStart).map((r) => r.id)).toEqual(['früh', 'mittag', 'spät']);
  });

  it('a gap of 30 min and more takes „+“ (GAP_ADD_MIN)', () => {
    expect(GAP_ADD_MIN).toBe(30);
  });
});
