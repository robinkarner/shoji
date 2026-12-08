// UI-seitige Positions-Map des Board-Drags (Plan §5.4/§5.5, Befunde full-relayout-per-target-change und
// relayout-delta-liste-fehlt): Zielwechsel per Delta (applyRelayoutDelta = patchGeometry + Ziele + Zeilen). Geprüft:
// Äquivalenz zum Voll-Neubau aus computeBoardLayout nach jedem Zielwechsel und zurück zur Ruhelage, und dass unveränderte
// Ziele und Zeilen ihre Identität behalten (die Reaktionen ihrer Kasterl/Zeilen bleiben dann still). The midpoints without the
// dragged card (liftMidYs, patchMidYs) went with P13-B12 – the drop spot takes them from the geometry (hitTest sectionMidYs).

import { describe, expect, it } from 'vitest';

import type { Id } from '../../src/core/domain/types';
import { computeBoardLayout, type BoardLayout, type BoardLayoutInput, type CardMeasure } from '../../src/core/layout/boardLayout';
import { DENSITY, cardHeight, type Density } from '../../src/core/layout/density';
import {
  applyRelayoutDelta,
  boardGeometry,
  type DragView,
  patchRowFrames,
  patchSlotTargets,
  type RowFrame,
  type SlotTarget,
} from '../../src/core/layout/geometry';
import { type LayoutParams, type MoveSpec, relayoutAffected, type RelayoutDelta } from '../../src/core/layout/relayoutWorklet';
import { DEFAULT_SEED, buildSeed, mulberry32 } from '../../src/core/store/seed';

// --- Fixture (wie tests/unit/relayoutDelta.test.ts) --------------------------------------------------------------------

function measures(spec: string, prefix: string): CardMeasure[] {
  // je Zeichen ein Kasterl: s = 1 Zeile, l = 2 Zeilen, m = 1 Zeile + Meta, L = 2 Zeilen + Meta
  return [...spec].map((ch, i) => ({ id: `${prefix}${i}`, titleLines: ch === 'l' || ch === 'L' ? 2 : 1, hasMeta: ch === 'm' || ch === 'L' }));
}

function fixture(density: Density): BoardLayoutInput {
  return {
    viewportWidth: 1920,
    viewportHeight: 1080,
    inspectorWidth: 0,
    density,
    settings: { stdColumnWidth: 480, maxSubColumns: 2 },
    columns: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }],
    weeks: [
      { week: '2026-W41', cells: { c1: measures('slm', 'a'), c2: measures('s', 'b'), c3: [] } },
      { week: '2026-W42', cells: { c1: [], c2: measures('Ls', 'd'), c3: measures('s', 'e') } },
      { week: '2026-W43', cells: { c1: measures('s', 'f'), c2: [], c3: measures('lmsL', 'g') } },
      { week: '2026-W44', cells: { c1: measures('m', 'h'), c2: measures('ss', 'k'), c3: [] } },
    ],
  };
}

function paramsOf(layout: BoardLayout, input: BoardLayoutInput): LayoutParams {
  const m = DENSITY[input.density];
  return { columnWidth: layout.columnWidth, maxSubColumns: input.settings.maxSubColumns, rowMinHeight: m.rowMinHeight, cardGap: m.cardGap };
}

/** Verschiebung auf Bestandsebene (Referenz): aus der Quellzelle nehmen, im Ziel an toIndex einsetzen. */
function applyMove(input: BoardLayoutInput, move: MoveSpec | null): BoardLayoutInput {
  if (!move) return input;
  let measure: CardMeasure | undefined;
  const weeks = input.weeks.map((w) => {
    const cells: Record<Id, CardMeasure[]> = {};
    for (const [col, list] of Object.entries(w.cells)) {
      cells[col] = list.filter((m) => {
        if (w.week === move.fromWeek && col === move.fromColumnId && m.id === move.itemId) {
          measure = m;
          return false;
        }
        return true;
      });
    }
    return { week: w.week, cells };
  });
  if (!measure) throw new Error(`Element ${move.itemId} nicht in der Quellzelle`);
  const list = weeks.find((w) => w.week === move.toWeek)!.cells[move.toColumnId];
  list.splice(Math.max(0, Math.min(list.length, move.toIndex)), 0, measure);
  return { ...input, weeks };
}

function heightOf(input: BoardLayoutInput, id: Id): number {
  for (const w of input.weeks) for (const list of Object.values(w.cells)) for (const m of list) if (m.id === id) return cardHeight(m.titleLines, m.hasMeta, input.density);
  throw new Error(id);
}

function mv(input: BoardLayoutInput, itemId: Id, from: [string, string], to: [string, string], toIndex: number): MoveSpec {
  return { itemId, height: heightOf(input, itemId), fromWeek: from[0], fromColumnId: from[1], toWeek: to[0], toColumnId: to[1], toIndex };
}

// --- Referenz: der Voll-Neubau (was rebuildFromModels früher bei jedem Zielwechsel tat) ------------------------------

function fullView(layout: BoardLayout, activeId: Id): DragView {
  const geometry = boardGeometry(layout);
  const targets: Record<Id, SlotTarget> = {};
  const rows: Record<string, RowFrame> = {};
  layout.rows.forEach((row) => {
    rows[row.week] = { top: row.top, height: row.height };
    row.cells.forEach((cell, c) => {
      for (const s of cell.slots) targets[s.itemId] = { x: layout.cellX[c] + s.x, y: s.y, w: s.width, h: s.height, week: row.week };
    });
  });
  void activeId;
  return { geometry, targets, rows };
}

/** Sicht beim Lift: die Board-Veröffentlichung (Ziele, Zeilen, Geometrie). */
function liftView(layout: BoardLayout, activeId: Id, _source: [string, string]): DragView {
  return fullView(layout, activeId);
}

/** Ein Zielwechsel prev → next: Ergebnis = Voll-Neubau; Unverändertes behält seine Identität. */
function step(input: BoardLayoutInput, base: BoardLayout, view: DragView, prev: MoveSpec | null, next: MoveSpec | null, activeId: Id): DragView {
  const delta = relayoutAffected(base.models, base.rows.map((r) => r.height), prev, next, paramsOf(base, input), base.cellX);
  const after = applyRelayoutDelta(view, delta, base.models, activeId);
  expect(after).toEqual(fullView(computeBoardLayout(applyMove(input, next)), activeId));
  const moved = new Set(delta.deltas.map((d) => d.itemId));
  for (const id of Object.keys(view.targets)) if (!moved.has(id)) expect(after.targets[id]).toBe(view.targets[id]);
  if (delta.deltas.length === 0) expect(after.targets).toBe(view.targets);
  for (const week of Object.keys(view.rows)) {
    const a = after.rows[week];
    const b = view.rows[week];
    if (a.top === b.top && a.height === b.height) expect(a).toBe(b);
  }
  return after;
}

const W41 = '2026-W41';
const W42 = '2026-W42';
const W43 = '2026-W43';
const W44 = '2026-W44';

describe('patchSlotTargets / patchRowFrames', () => {
  const t = (x: number, week = W41): SlotTarget => ({ x, y: 0, w: 10, h: 10, week });
  const delta = (over: Partial<RelayoutDelta>): RelayoutDelta => ({ rowIndices: [], rows: [], rowTops: [0, 80, 160], rowHeights: [80, 80, 80], firstChangedRow: -1, deltas: [], ...over });

  it('Ziele: ohne Delta dieselbe Map; sonst nur die Kasterl mit Delta neu', () => {
    const targets = { a: t(0), b: t(10), c: t(20) };
    expect(patchSlotTargets(targets, [])).toBe(targets);
    const next = patchSlotTargets(targets, [{ itemId: 'b', week: W42, rowIndex: 1, x: 5, y: 6, w: 7, h: 8, dx: -5, dy: 6, dw: -3, dh: -2 }]);
    expect(next).not.toBe(targets);
    expect(next.b).toEqual({ x: 5, y: 6, w: 7, h: 8, week: W42 });
    expect(next.a).toBe(targets.a);
    expect(next.c).toBe(targets.c);
    expect(targets.b).toEqual(t(10)); // Eingabe unverändert
  });

  it('Zeilen: ohne Höhenwechsel dieselbe Map; sonst nur Zeilen mit anderer Lage neu', () => {
    const rows = { [W41]: { top: 0, height: 80 }, [W42]: { top: 80, height: 80 }, [W43]: { top: 160, height: 80 } };
    const weeks = [{ week: W41 }, { week: W42 }, { week: W43 }];
    expect(patchRowFrames(rows, weeks, [0, 80, 160], [80, 80, 80], delta({}))).toBe(rows);
    const next = patchRowFrames(rows, weeks, [0, 80, 160], [80, 80, 80], delta({ firstChangedRow: 1, rowTops: [0, 80, 200], rowHeights: [80, 120, 80] }));
    expect(next[W41]).toBe(rows[W41]);
    expect(next[W42]).toEqual({ top: 80, height: 120 });
    expect(next[W43]).toEqual({ top: 200, height: 80 });
  });

  it('Zeilen: geänderte Zeilen ab firstChangedRow ohne neue Lage → dieselbe Map', () => {
    const rows = { [W41]: { top: 0, height: 80 }, [W42]: { top: 80, height: 80 }, [W43]: { top: 160, height: 80 } };
    const weeks = [{ week: W41 }, { week: W42 }, { week: W43 }];
    // ein Kasterl wechselt die Zelle, keine Zeile ändert Oberkante oder Höhe
    expect(patchRowFrames(rows, weeks, [0, 80, 160], [80, 80, 80], delta({ firstChangedRow: 0 }))).toBe(rows);
  });

  it('Zeilen: A wächst, B schrumpft um gleich viel (ΔA = −ΔB) – Zeilen danach bleiben referenzgleich', () => {
    const rows = { [W41]: { top: 0, height: 80 }, [W42]: { top: 80, height: 80 }, [W43]: { top: 160, height: 80 } };
    const weeks = [{ week: W41 }, { week: W42 }, { week: W43 }];
    // Zeile 0 behält ihre Lage (continue vor dem ersten Treffer), Zeile 1 rückt und schrumpft, Zeile 2 bleibt (continue danach)
    const shift = patchRowFrames(rows, weeks, [0, 80, 160], [80, 80, 80], delta({ firstChangedRow: 0, rowTops: [0, 120, 160], rowHeights: [80, 40, 80] }));
    expect(shift).not.toBe(rows);
    expect(shift[W41]).toBe(rows[W41]);
    expect(shift[W42]).toEqual({ top: 120, height: 40 });
    expect(shift[W43]).toBe(rows[W43]);
    // ΔA = −ΔB: Zeile 0 wächst, Zeile 1 rückt um dasselbe und schrumpft; Zeile 2 behält ihre Lage
    const swap = patchRowFrames(rows, weeks, [0, 80, 160], [80, 80, 80], delta({ firstChangedRow: 0, rowTops: [0, 120, 160], rowHeights: [120, 40, 80] }));
    expect(swap[W41]).toEqual({ top: 0, height: 120 });
    expect(swap[W42]).toEqual({ top: 120, height: 40 });
    expect(swap[W43]).toBe(rows[W43]);
    expect(rows[W41]).toEqual({ top: 0, height: 80 }); // Eingabe unverändert
  });
});

describe('applyRelayoutDelta = Voll-Neubau, Unverändertes referenzgleich', () => {
  const CASES: [string, (i: BoardLayoutInput) => MoveSpec][] = [
    ['Zellwechsel über Wochen (Zeilen dazwischen rücken)', (i) => mv(i, 'a0', [W41, 'c1'], [W43, 'c2'], 0)],
    ['Spaltenwechsel in derselben Woche', (i) => mv(i, 'a1', [W41, 'c1'], [W41, 'c3'], 0)],
    ['Umsortieren in der Zelle', (i) => mv(i, 'g2', [W43, 'c3'], [W43, 'c3'], 0)],
    ['Unterspalten 1 → 2 im Ziel', (i) => mv(i, 'e0', [W42, 'c3'], [W41, 'c2'], 1)],
    ['in eine leere Zelle nach oben', (i) => mv(i, 'g3', [W43, 'c3'], [W41, 'c3'], 0)],
    ['in die letzte Zeile', (i) => mv(i, 'd0', [W42, 'c2'], [W44, 'c3'], 0)],
  ];

  for (const density of ['comfortable', 'compact'] as const) {
    it.each(CASES)(`Lift → %s → zurück zur Ruhelage (${density})`, (_name, make) => {
      const input = fixture(density);
      const base = computeBoardLayout(input);
      const move = make(input);
      const lift = liftView(base, move.itemId, [move.fromWeek, move.fromColumnId]);
      // Lift ohne Neubau = Voll-Neubau mit Mitten ohne das Kasterl
      expect(lift).toEqual(fullView(base, move.itemId));
      const there = step(input, base, lift, null, move, move.itemId);
      const back = step(input, base, there, move, null, move.itemId);
      expect(back).toEqual(fullView(base, move.itemId));
    });
  }

  it('Zielfolge eines Drags: jeder Wechsel vom Stand davor, verlustfrei bis zurück zur Quelle', () => {
    const input = fixture('comfortable');
    const base = computeBoardLayout(input);
    const from: [string, string] = [W41, 'c1'];
    const targets: (MoveSpec | null)[] = [
      mv(input, 'a1', from, [W41, 'c1'], 0),
      mv(input, 'a1', from, [W42, 'c2'], 1),
      mv(input, 'a1', from, [W43, 'c3'], 4),
      mv(input, 'a1', from, [W44, 'c2'], 2),
      mv(input, 'a1', from, [W41, 'c3'], 0),
      null,
    ];
    let view = liftView(base, 'a1', from);
    let prev: MoveSpec | null = null;
    for (const next of targets) {
      view = step(input, base, view, prev, next, 'a1');
      prev = next;
    }
    expect(view).toEqual(fullView(base, 'a1'));
  });

  it('Seed (≈ 1300 Kasterl): Zufalls-Drags bleiben gleich dem Voll-Neubau; ein Zielwechsel erneuert ≤ 50 Ziele', () => {
    // Perf-Last aus Plan §0 C (26 Wochen × 5 Spalten × 10); der Standard-Seed hat seit 2026-10-10 vier Spalten
    const seed = buildSeed({ ...DEFAULT_SEED, cols: 5, currentWeek: W41, now: Date.UTC(2026, 9, 9) });
    const weeks: string[] = [];
    for (const it of seed.items) if (!weeks.includes(it.week)) weeks.push(it.week);
    const input: BoardLayoutInput = {
      viewportWidth: 1920,
      viewportHeight: 1080,
      inspectorWidth: 0,
      density: 'comfortable',
      settings: { stdColumnWidth: 480, maxSubColumns: 2 },
      columns: seed.columns.map((c) => ({ id: c.id })),
      weeks: weeks.map((week) => {
        const cells: Record<Id, CardMeasure[]> = {};
        for (const col of seed.columns) {
          cells[col.id] = seed.items
            .filter((i) => i.week === week && i.columnId === col.id)
            .sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0))
            .map((i) => ({ id: i.id, titleLines: i.title.length > 28 ? 2 : 1, hasMeta: Boolean(i.start || i.timeRangeId) }));
        }
        return { week, cells };
      }),
    };
    expect(seed.items.length).toBeGreaterThan(1000);
    const base = computeBoardLayout(input);
    const rnd = mulberry32(7);
    for (let drag = 0; drag < 8; drag++) {
      const fromW = input.weeks[Math.floor(rnd() * input.weeks.length)];
      const cols = Object.keys(fromW.cells).filter((c) => fromW.cells[c].length > 0);
      const fromC = cols[Math.floor(rnd() * cols.length)];
      const item = fromW.cells[fromC][Math.floor(rnd() * fromW.cells[fromC].length)];
      let view = liftView(base, item.id, [fromW.week, fromC]);
      let prev: MoveSpec | null = null;
      for (let hop = 0; hop < 3; hop++) {
        const wi = Math.max(0, Math.min(input.weeks.length - 1, input.weeks.indexOf(fromW) + Math.floor(rnd() * 5) - 2));
        const next = mv(input, item.id, [fromW.week, fromC], [input.weeks[wi].week, input.columns[Math.floor(rnd() * input.columns.length)].id], Math.floor(rnd() * 12));
        const before = view.targets;
        view = step(input, base, view, prev, next, item.id);
        const renewed = Object.keys(view.targets).filter((id) => view.targets[id] !== before[id]).length;
        expect(renewed).toBeLessThanOrEqual(50);
        prev = next;
      }
      view = step(input, base, view, prev, null, item.id);
      expect(view).toEqual(fullView(base, item.id));
    }
  });
});

describe('Worklet-Direktive (Plan §4.2: erste Anweisung, UI-Thread-fähig)', () => {
  it.each([
    ['patchSlotTargets', patchSlotTargets],
    ['patchRowFrames', patchRowFrames],
    ['applyRelayoutDelta', applyRelayoutDelta],
  ] as const)('%s', (_name, fn) => {
    expect(fn.toString()).toMatch(/^[^{]*\{\s*["']worklet["']/);
  });
});
