// Äquivalenz Worklet-Relayout ↔ computeBoardLayout (Plan §11) inklusive Slots (x, y, Breite, Höhe), die
// Delta-Liste aus relayoutAffected (Plan §5.4/§5.5): nur betroffene Zeilen, ≤ 50 Kasterl, verlustfrei über Zielfolgen,
// und der Geometrie-Schnappschuss per patchGeometry = boardGeometry des vollen Layouts nach jedem Zielwechsel.

import { describe, expect, it } from 'vitest';

import type { Id } from '../../src/core/domain/types';
import { computeBoardLayout, rowResultToLayout, type BoardLayout, type BoardLayoutInput, type CardMeasure } from '../../src/core/layout/boardLayout';
import { DENSITY, cardHeight, type Density } from '../../src/core/layout/density';
import { boardGeometry, type BoardGeometry } from '../../src/core/layout/geometry';
import {
  layoutRow,
  moveItemInRow,
  moveItemInRows,
  patchGeometry,
  relayoutAffected,
  type LayoutParams,
  type MoveSpec,
  type RelayoutDelta,
} from '../../src/core/layout/relayoutWorklet';
import { DEFAULT_SEED, buildSeed, mulberry32 } from '../../src/core/store/seed';

interface Pos {
  x: number;
  y: number;
  w: number;
  h: number;
  row: number;
}

function paramsOf(layout: BoardLayout, input: BoardLayoutInput): LayoutParams {
  const m = DENSITY[input.density];
  return { columnWidth: layout.columnWidth, maxSubColumns: input.settings.maxSubColumns, rowMinHeight: m.rowMinHeight, cardGap: m.cardGap, restH: input.restHeight ?? 0 };
}

/** Verschiebung auf Bestandsebene (Referenz): Element aus der Quellzelle nehmen, im Ziel an toIndex einsetzen. */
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
  const target = weeks.find((w) => w.week === move.toWeek)!;
  const list = (target.cells[move.toColumnId] ??= []);
  list.splice(Math.max(0, Math.min(list.length, move.toIndex)), 0, measure);
  return { ...input, weeks };
}

/** Slot je Kasterl: x in Inhaltskoordinaten, y zeilenlokal (wie CardTarget/CardDelta). */
function positions(layout: BoardLayout): Map<Id, Pos> {
  const out = new Map<Id, Pos>();
  layout.rows.forEach((row, r) =>
    row.cells.forEach((cell, c) => {
      for (const s of cell.slots) out.set(s.itemId, { x: layout.cellX[c] + s.x, y: s.y, w: s.width, h: s.height, row: r });
    }),
  );
  return out;
}

/** Delta-Liste auf die laufende Positions-Map anwenden; prüft dabei, dass dx/dy/dw/dh zum vorigen Stand passen. */
function applyDeltas(map: Map<Id, Pos>, delta: RelayoutDelta): void {
  for (const d of delta.deltas) {
    const old = map.get(d.itemId)!;
    expect(old.x + d.dx).toBe(d.x);
    expect(old.y + d.dy).toBe(d.y);
    expect(old.w + d.dw).toBe(d.w);
    expect(old.h + d.dh).toBe(d.h);
    map.set(d.itemId, { x: d.x, y: d.y, w: d.w, h: d.h, row: d.rowIndex });
  }
}

/** Laufender Stand eines Drags im UI-Thread: Positions-Map der Kasterl und Geometrie-Schnappschuss für den Hit-Test. */
interface Track {
  map: Map<Id, Pos>;
  geo: BoardGeometry;
}

function track(base: BoardLayout): Track {
  return { map: positions(base), geo: boardGeometry(base) };
}

function expectBase(t: Track, base: BoardLayout): void {
  expect(t.map).toEqual(positions(base));
  expect(t.geo).toEqual(boardGeometry(base));
}

/** Geometrie per patchGeometry nachziehen: gleich dem vollen Neubau, unberührte Zellen referenzgleich. */
function checkGeometry(t: Track, delta: RelayoutDelta, reference: BoardLayout): void {
  const geo = patchGeometry(t.geo, delta);
  expect(geo).toEqual(boardGeometry(reference));
  geo.cells.forEach((cell, i) => {
    const old = t.geo.cells[i];
    if (!delta.rowIndices.includes(cell.rowIndex) && cell.y === old.y) {
      expect(cell).toBe(old);
      expect(geo.rects[i]).toBe(t.geo.rects[i]);
    }
  });
  t.geo = geo;
}

/** Ein Schritt prev → next: Delta-Relayout gegen das volle Layout des verschobenen Bestands. */
function checkStep(input: BoardLayoutInput, base: BoardLayout, t: Track, prev: MoveSpec | null, next: MoveSpec | null): RelayoutDelta {
  const params = paramsOf(base, input);
  const heights = base.rows.map((r) => r.height);
  const delta = relayoutAffected(base.models, heights, prev, next, params, base.cellX);
  const reference = computeBoardLayout(applyMove(input, next));
  const before = computeBoardLayout(applyMove(input, prev));
  // nur Quelle und Ziele von prev/next neu gelegt, jede davon slotgenau gleich dem vollen Layout
  const touched = new Set([prev?.fromWeek, prev?.toWeek, next?.fromWeek, next?.toWeek].filter(Boolean));
  expect(delta.rowIndices.every((r) => touched.has(base.rows[r].week))).toBe(true);
  expect(delta.rowIndices.length).toBeLessThanOrEqual(4);
  delta.rowIndices.forEach((r, k) => expect(rowResultToLayout(delta.rows[k], delta.rowTops[r])).toEqual(reference.rows[r]));
  expect(delta.rowTops).toEqual(reference.rows.map((r) => r.top));
  expect(delta.rowHeights).toEqual(reference.rows.map((r) => r.height));
  // erste Zeile mit neuer Höhe gegenüber prev
  const firstChanged = reference.rows.findIndex((r, i) => r.height !== before.rows[i].height);
  expect(delta.firstChangedRow).toBe(firstChanged);
  // Delta-Liste ≤ 50 und verlustfrei: angewandt ergibt sie alle Slots des vollen Layouts
  expect(delta.deltas.length).toBeLessThanOrEqual(50);
  applyDeltas(t.map, delta);
  expect(t.map).toEqual(positions(reference));
  checkGeometry(t, delta, reference);
  return delta;
}

function measures(spec: string, prefix: string): CardMeasure[] {
  // je Zeichen ein Kasterl: s = 1 Zeile, l = 2 Zeilen, m = 1 Zeile + Meta, L = 2 Zeilen + Meta
  return [...spec].map((ch, i) => ({ id: `${prefix}${i}`, titleLines: ch === 'l' || ch === 'L' ? 2 : 1, hasMeta: ch === 'm' || ch === 'L' }));
}

function fixture(density: Density, viewportWidth = 1920, inspectorWidth: 0 | 320 = 0): BoardLayoutInput {
  return {
    viewportWidth,
    viewportHeight: 1080,
    inspectorWidth,
    density,
    settings: { stdColumnWidth: 480, maxSubColumns: 2 },
    columns: [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }],
    weeks: [
      { week: '2026-W41', cells: { c1: measures('slm', 'a'), c2: measures('s', 'b'), c3: [] } },
      { week: '2026-W42', cells: { c1: [], c2: measures('Ls', 'd'), c3: measures('s', 'e') } },
      { week: '2026-W43', cells: { c1: measures('s', 'f'), c2: [], c3: measures('lmsL', 'g') } },
    ],
  };
}

function heightOf(input: BoardLayoutInput, id: Id): number {
  for (const w of input.weeks) for (const list of Object.values(w.cells)) for (const m of list) if (m.id === id) return cardHeight(m.titleLines, m.hasMeta, input.density);
  throw new Error(id);
}

function mv(input: BoardLayoutInput, itemId: Id, from: [string, string], to: [string, string], toIndex: number): MoveSpec {
  return { itemId, height: heightOf(input, itemId), fromWeek: from[0], fromColumnId: from[1], toWeek: to[0], toColumnId: to[1], toIndex };
}

const W41 = '2026-W41';
const W42 = '2026-W42';
const W43 = '2026-W43';

const CASES: [string, (i: BoardLayoutInput) => MoveSpec][] = [
  ['Zellwechsel über Wochen', (i) => mv(i, 'a0', [W41, 'c1'], [W42, 'c2'], 0)],
  ['Spaltenwechsel in derselben Woche', (i) => mv(i, 'a1', [W41, 'c1'], [W41, 'c3'], 0)],
  ['Umsortieren in der Zelle an den Anfang', (i) => mv(i, 'g2', [W43, 'c3'], [W43, 'c3'], 0)],
  ['Umsortieren in der Zelle in die Mitte', (i) => mv(i, 'g0', [W43, 'c3'], [W43, 'c3'], 2)],
  ['Umsortieren in der Zelle ans Ende', (i) => mv(i, 'g1', [W43, 'c3'], [W43, 'c3'], 3)],
  ['Unterspalten 1 → 2 im Ziel', (i) => mv(i, 'e0', [W42, 'c3'], [W41, 'c2'], 1)],
  ['Unterspalten 2 → 1 in der Quelle', (i) => mv(i, 'd1', [W42, 'c2'], [W43, 'c2'], 0)],
  ['in eine leere Zelle nach oben', (i) => mv(i, 'g3', [W43, 'c3'], [W41, 'c3'], 0)],
];

describe('Äquivalenz layoutRow/moveItemInRows ↔ computeBoardLayout inklusive Slots', () => {
  for (const density of ['comfortable', 'compact'] as const) {
    // r13-kh1 (KH1-E2): with the rest height of a large layout the drag's relayout raises the same places as the full layout
    for (const [vw, insp, rest] of [
      [1920, 0, 0],
      [1024, 320, 0],
      [1920, 0, 48],
    ] as const) {
      it.each(CASES)(`%s (${density}, ${vw} px${insp ? ' mit Panel' : ''}${rest ? `, Ruhehöhe ${rest}` : ''})`, (_name, make) => {
        const input = { ...fixture(density, vw, insp), restHeight: rest };
        const base = computeBoardLayout(input);
        const move = make(input);
        const moved = moveItemInRows(base.models, move);
        const reference = computeBoardLayout(applyMove(input, move));
        let top = 0;
        moved.forEach((model, r) => {
          const res = layoutRow(model, paramsOf(base, input));
          expect(rowResultToLayout(res, top)).toEqual(reference.rows[r]);
          top += res.height;
        });
        expect(top).toBe(reference.totalHeight);
        // unberührte Zeilen bleiben referenzgleich, die Zeile allein liefert dasselbe wie der Array-Weg
        moved.forEach((model, r) => {
          const week = base.models[r].week;
          if (week !== move.fromWeek && week !== move.toWeek) expect(model).toBe(base.models[r]);
          else expect(moveItemInRow(base.models[r], move)).toEqual(model);
        });
      });
    }
  }

  it('Fixture deckt Unterspaltenwechsel wirklich ab', () => {
    const input = fixture('comfortable');
    const base = computeBoardLayout(input);
    expect(base.rows[0].cells[1].subColumns).toBe(1);
    expect(computeBoardLayout(applyMove(input, CASES[5][1](input))).rows[0].cells[1].subColumns).toBe(2);
    expect(base.rows[1].cells[1].subColumns).toBe(2);
    expect(computeBoardLayout(applyMove(input, CASES[6][1](input))).rows[1].cells[1].subColumns).toBe(1);
  });
});

describe('relayoutAffected – Delta-Liste statt Voll-Relayout', () => {
  for (const density of ['comfortable', 'compact'] as const) {
    it.each(CASES)(`Ruhe → %s → Ruhe (${density})`, (_name, make) => {
      const input = fixture(density);
      const base = computeBoardLayout(input);
      const t = track(base);
      const move = make(input);
      const there = checkStep(input, base, t, null, move);
      expect(there.deltas.some((d) => d.itemId === move.itemId) || move.fromWeek === move.toWeek).toBe(true);
      const back = checkStep(input, base, t, move, null);
      expectBase(t, base);
      // Hin- und Rückweg sind spiegelbildlich
      expect(back.deltas.map((d) => d.itemId).sort()).toEqual(there.deltas.map((d) => d.itemId).sort());
    });
  }

  it('Zielfolge eines Drags: jeder Wechsel rechnet von der Basis, Deltas summieren sich verlustfrei', () => {
    const input = fixture('comfortable');
    const base = computeBoardLayout(input);
    const t = track(base);
    const from: [string, string] = [W41, 'c1'];
    const targets: (MoveSpec | null)[] = [
      mv(input, 'a1', from, [W41, 'c1'], 0),
      mv(input, 'a1', from, [W41, 'c1'], 2),
      mv(input, 'a1', from, [W42, 'c2'], 1),
      mv(input, 'a1', from, [W43, 'c3'], 4),
      mv(input, 'a1', from, [W43, 'c3'], 0),
      mv(input, 'a1', from, [W41, 'c3'], 0),
      null,
    ];
    let prev: MoveSpec | null = null;
    for (const next of targets) {
      checkStep(input, base, t, prev, next);
      prev = next;
    }
    expectBase(t, base);
  });

  it('kein Wechsel → keine Deltas; ohne prev/next → Basis', () => {
    const input = fixture('comfortable');
    const base = computeBoardLayout(input);
    const params = paramsOf(base, input);
    const heights = base.rows.map((r) => r.height);
    const move = CASES[0][1](input);
    const same = relayoutAffected(base.models, heights, move, { ...move }, params, base.cellX);
    expect(same.deltas).toEqual([]);
    expect(same.firstChangedRow).toBe(-1);
    const rest = relayoutAffected(base.models, heights, null, null, params, base.cellX);
    expect(rest).toEqual({ rowIndices: [], rows: [], rowTops: base.rows.map((r) => r.top), rowHeights: heights, firstChangedRow: -1, deltas: [] });
  });

  it('fehlender Höhen-Schnappschuss wird nachgerechnet', () => {
    const input = fixture('compact');
    const base = computeBoardLayout(input);
    const move = CASES[1][1](input);
    const delta = relayoutAffected(base.models, [], null, move, paramsOf(base, input), base.cellX);
    expect(delta.rowHeights).toEqual(computeBoardLayout(applyMove(input, move)).rows.map((r) => r.height));
  });
});

describe('relayoutAffected mit dem Seed (≈ 1300 Kasterl)', () => {
  const now = Date.UTC(2026, 9, 9);
  // Perf-Last aus Plan §0 C (26 Wochen × 5 Spalten × 10); der Standard-Seed hat seit 2026-10-10 vier Spalten
  const seed = buildSeed({ ...DEFAULT_SEED, cols: 5, currentWeek: '2026-W41', now });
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

  it('Zufalls-Drags: Delta-Liste ≤ 50, Ergebnis = volles Layout nach jedem Zielwechsel', () => {
    expect(seed.items.length).toBeGreaterThan(1000);
    const base = computeBoardLayout(input);
    expect(base.columnWidth).toBe(350); // 2 Unterspalten
    const t = track(base);
    const rnd = mulberry32(3);
    let maxDeltas = 0;
    for (let drag = 0; drag < 25; drag++) {
      const fromW = input.weeks[Math.floor(rnd() * input.weeks.length)];
      const cols = Object.keys(fromW.cells).filter((c) => fromW.cells[c].length > 0);
      const fromC = cols[Math.floor(rnd() * cols.length)];
      const item = fromW.cells[fromC][Math.floor(rnd() * fromW.cells[fromC].length)];
      let prev: MoveSpec | null = null;
      for (let hop = 0; hop < 4; hop++) {
        // Zielwechsel wie beim Ziehen: meist Nachbarwoche/-spalte, gelegentlich weiter weg
        const wi = Math.max(0, Math.min(input.weeks.length - 1, input.weeks.indexOf(fromW) + Math.floor(rnd() * 5) - 2));
        const toW = input.weeks[wi];
        const toC = input.columns[Math.floor(rnd() * input.columns.length)].id;
        const next: MoveSpec = mv(input, item.id, [fromW.week, fromC], [toW.week, toC], Math.floor(rnd() * 18));
        const delta = checkStep(input, base, t, prev, next);
        maxDeltas = Math.max(maxDeltas, delta.deltas.length);
        prev = next;
      }
      checkStep(input, base, t, prev, null);
    }
    expectBase(t, base);
    expect(maxDeltas).toBeGreaterThan(0);
    expect(maxDeltas).toBeLessThanOrEqual(50);
  });

  it('ungünstigster Fall: oberstes Kasterl der vollsten Zelle über die nächstvollen Zellen (Index 0)', () => {
    const base = computeBoardLayout(input);
    const t = track(base);
    const cells = input.weeks
      .flatMap((w) => Object.entries(w.cells).map(([col, list]) => ({ week: w.week, col, list })))
      .sort((a, b) => b.list.length - a.list.length);
    const [src, t1, t2] = cells;
    expect(src.list.length).toBeGreaterThanOrEqual(14);
    const id = src.list[0].id;
    const hops = [mv(input, id, [src.week, src.col], [t1.week, t1.col], 0), mv(input, id, [src.week, src.col], [t2.week, t2.col], 0)];
    let prev: MoveSpec | null = null;
    for (const next of hops) {
      checkStep(input, base, t, prev, next);
      prev = next;
    }
    checkStep(input, base, t, prev, null);
  });
});
