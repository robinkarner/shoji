import { describe, expect, it } from 'vitest';

import type { Id } from '../../src/core/domain/types';
import {
  cellLeft,
  computeBoardLayout,
  computeColumnWidth,
  rowResultToLayout,
  toRowModels,
  type CardMeasure,
} from '../../src/core/layout/boardLayout';
import { BOARD_METRICS, boardMetricsFor, DETAILS_ROUTE_BELOW, inspectorPlacement, modeFor, INSPECTOR_INFLOW_MIN } from '../../src/core/layout/breakpoints';
import { packOverlaps } from '../../src/core/layout/calendarPacking';
import { layoutCell, subColumnCount } from '../../src/core/layout/cellColumns';
import { cardHeight, DENSITY, type Density } from '../../src/core/layout/density';
import { boardGeometry } from '../../src/core/layout/geometry';
import { layoutRow, moveItemInRows } from '../../src/core/layout/relayoutWorklet';
import { layoutTimeRanges } from '../../src/core/layout/timeRangeLayout';
import { viewWidthBeside } from '../../src/core/layout/viewWidth';
import { visibleRows } from '../../src/core/layout/visibleRows';

// r14-gl7 (KP-7): computeColumnWidth takes the view's width beside the panel (viewWidthBeside) – the same cases, the panel taken off
// by the rule before (1920 − 320 = 1600, 1024 − 320 = 704)
describe('Spaltenbreite', () => {
  it('1920 px, 5 Spalten: 350 ohne Panel, 286 mit Panel', () => {
    expect(computeColumnWidth(1920, 5, 480).columnWidth).toBe(350);
    expect(computeColumnWidth(viewWidthBeside(1920, 0, 0, 320), 5, 480).columnWidth).toBe(286);
  });
  it('1920 px, 4 Spalten: 441 / 361', () => {
    expect(computeColumnWidth(1920, 4, 480).columnWidth).toBe(441);
    expect(computeColumnWidth(viewWidthBeside(1920, 0, 0, 320), 4, 480).columnWidth).toBe(361);
  });
  // G-E4 (1.1-WN-GP3, N371): fitting columns fill the board up to twice the standard width – before, 400 capped at 1920 with
  // 4 columns (400); the expectation changes with Robin's word, not to make it pass
  it('G-E4: passende Spalten füllen die Breite, höchstens doppelte Standardbreite (Tabelle der Abnahme)', () => {
    expect(computeColumnWidth(2560, 4, 480).columnWidth).toBe(601);
    expect(computeColumnWidth(2560, 5, 480).columnWidth).toBe(478);
    expect(computeColumnWidth(1920, 3, 480).columnWidth).toBe(592);
    expect(computeColumnWidth(1920, 4, 480).columnWidth).toBe(441);
    expect(computeColumnWidth(1440, 4, 480).columnWidth).toBe(321);
    expect(computeColumnWidth(2560, 1, 480).columnWidth).toBe(960);
    expect(computeColumnWidth(1920, 4, 400).columnWidth).toBe(441);
    expect(computeColumnWidth(2560, 2, 320).columnWidth).toBe(640);
    expect(computeColumnWidth(2560, 3, 640).columnWidth).toBe(805);
    expect(computeColumnWidth(2560, 2, 640).columnWidth).toBe(1214);
    for (const [w, n] of [
      [2560, 4],
      [1920, 3],
    ] as const)
      expect(computeColumnWidth(w, n, 480).overflow).toBe(false);
  });
  it('G-E4: die letzte Spalte endet am rechten Rand (Rest aus dem Abrunden unter der Spaltenzahl)', () => {
    for (const [w, n] of [
      [2560, 3],
      [2560, 4],
      [2560, 5],
      [1920, 3],
      [1920, 4],
      [1920, 5],
    ] as const) {
      const { columnWidth } = computeColumnWidth(w, n, 480);
      const lastRight = cellLeft(n - 1, columnWidth) + columnWidth;
      const inner = w - BOARD_METRICS.margin;
      expect(inner - lastRight, `${w} × ${n}`).toBeGreaterThanOrEqual(0);
      expect(inner - lastRight, `${w} × ${n}`).toBeLessThan(n);
    }
  });
  it('G-E4: iPad quer und hoch mit und ohne Leiste wie vorher (die Spalten erreichen die Standardbreite dort nie)', () => {
    for (const [w, touch] of [
      [1180, true],
      [820, true],
      [viewWidthBeside(1180, 0, 0, 384), true],
      [viewWidthBeside(820, 0, 0, 384), true],
    ] as const) {
      const m = boardMetricsFor(w, touch);
      for (const n of [3, 4, 5]) {
        const now = computeColumnWidth(w, n, 480, m);
        const available = w - m.kwWidth - 2 * m.margin;
        const fit = Math.floor((available - (n - 1) * 12) / n);
        expect(fit, `${w} × ${n}`).toBeLessThanOrEqual(480);
        if (!now.overflow) expect(now.columnWidth, `${w} × ${n}`).toBe(fit);
      }
    }
  });
  it('meldet Überlauf und gibt dann ganzen Spalten die sichtbare Breite (r12s/p11, Entscheidung 4 (c); vorher: Klemme auf 168)', () => {
    // 1024 minus 320 px Details: drei ganze Spalten zu 188 px statt fünf zu 168 px – das Board scrollt seitwärts
    const r = computeColumnWidth(viewWidthBeside(1024, 0, 0, 320), 5, 480);
    expect(r.columnWidth).toBe(188);
    expect(r.overflow).toBe(true);
    expect(computeColumnWidth(1024, 5, 480)).toEqual({ columnWidth: 171, overflow: false });
  });
});

describe('Unterspalten', () => {
  it('Grenze 467 → 1, 468 → 2 (Kasterl-Mindestbreite 220, volle Titel)', () => {
    expect(subColumnCount(467, 5, 2)).toBe(1);
    expect(subColumnCount(468, 5, 2)).toBe(2);
    expect(subColumnCount(350, 5, 2)).toBe(1);
    expect(subColumnCount(286, 5, 2)).toBe(1);
  });
  it('≤ 1 Element → 1; maxSub deckelt', () => {
    expect(subColumnCount(600, 1, 2)).toBe(1);
    expect(subColumnCount(600, 5, 2)).toBe(2);
    expect(subColumnCount(600, 5, 3)).toBe(2);
    expect(subColumnCount(720, 5, 3)).toBe(3);
  });
  it('Masonry füllt die niedrigste Unterspalte, Gleichstand links', () => {
    const r = layoutCell([40, 60, 40, 40], 468, 2, 8);
    expect(r.subColumns).toBe(2);
    expect(r.xs).toEqual([8, 8 + r.slotWidth + 12, 8, 8 + r.slotWidth + 12]);
    expect(r.ys).toEqual([8, 8, 8 + 40 + 8, 8 + 60 + 8]);
    expect(r.cellHeight).toBe(8 + 60 + 8 + 40 + 8 + 8);
  });
  it('eine Unterspalte: Kasterl füllt die Innenbreite', () => {
    const r = layoutCell([44, 44], 168, 2, 8);
    expect(r.subColumns).toBe(1);
    expect(r.slotWidth).toBe(152);
    expect(r.cellHeight).toBe(8 + 44 + 8 + 44 + 8 + 8);
  });
});

describe('Kasterl-Höhen je Dichte', () => {
  it('komfortabel 44/60 (+20), kompakt 32/48 (+18)', () => {
    expect(cardHeight(1, false, 'comfortable')).toBe(44);
    expect(cardHeight(2, false, 'comfortable')).toBe(60);
    expect(cardHeight(2, true, 'comfortable')).toBe(80);
    expect(cardHeight(1, false, 'compact')).toBe(32);
    expect(cardHeight(2, false, 'compact')).toBe(48);
    expect(cardHeight(2, true, 'compact')).toBe(66);
  });
  it('volle Titel: jede weitere Zeile +18 px, ohne Obergrenze (keine Kürzung)', () => {
    expect(cardHeight(3, false, 'comfortable')).toBe(78);
    expect(cardHeight(4, true, 'comfortable')).toBe(116);
    expect(cardHeight(5, false, 'compact')).toBe(102);
    expect(cardHeight(0, false, 'comfortable')).toBe(44);
  });
});

function measures(n: number, prefix: string): CardMeasure[] {
  return Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${i}`, titleLines: 1 as const, hasMeta: false }));
}

describe('computeBoardLayout', () => {
  const columns = [{ id: 'c1' }, { id: 'c2' }];
  const input = {
    viewportWidth: 1920,
    viewportHeight: 1080,
    inspectorWidth: 0 as const,
    density: 'comfortable' as const,
    // G-E4: the cases are about the layout at the standard width – columnFill 1 keeps the columns at 480 (they fill since 1.1-WN)
    settings: { stdColumnWidth: 480, maxSubColumns: 2 as const, columnFill: 1 },
    columns,
    weeks: [
      { week: '2026-W41', cells: { c1: measures(3, 'a'), c2: measures(0, 'b') } },
      { week: '2026-W42', cells: { c1: measures(0, 'c'), c2: measures(1, 'd') } },
    ],
  };
  it('Zeilenhöhe = max über Zellen, Mindesthöhe 72, totalHeight = Summe', () => {
    const l = computeBoardLayout(input);
    expect(l.columnWidth).toBe(480);
    expect(l.rows[0].cells[0].subColumns).toBe(2);
    expect(l.rows[0].height).toBe(8 + 44 + 8 + 44 + 8 + 8);
    expect(l.rows[1].height).toBe(72);
    expect(l.rows[1].top).toBe(l.rows[0].height);
    expect(l.totalHeight).toBe(l.rows[0].height + 72);
    expect(l.cellX).toEqual([88 + 16, 88 + 16 + 480 + 12]);
  });
  it('Geometrie liefert Zellrechtecke und Mittelpunkte', () => {
    const g = boardGeometry(computeBoardLayout(input));
    expect(g.cells).toHaveLength(4);
    expect(g.rects[0]).toEqual({ x: 104, y: 0, w: 480, h: 120 });
    expect(g.cells[0].midYs[0]).toBe(0 + 8 + 22);
  });
  it('Worklet-Relayout entspricht dem vollen Layout nach einem Umzug', () => {
    const full = computeBoardLayout(input);
    const moved = moveItemInRows(full.models, {
      itemId: 'a-0',
      height: 44,
      fromWeek: '2026-W41',
      fromColumnId: 'c1',
      toWeek: '2026-W42',
      toColumnId: 'c2',
      toIndex: 0,
    });
    const params = { columnWidth: full.columnWidth, maxSubColumns: 2, rowMinHeight: 72, cardGap: 8 };
    const r0 = layoutRow(moved[0], params);
    const r1 = layoutRow(moved[1], params);
    const reference = computeBoardLayout({
      ...input,
      weeks: [
        { week: '2026-W41', cells: { c1: measures(3, 'a').slice(1), c2: [] } },
        { week: '2026-W42', cells: { c1: [], c2: [{ id: 'a-0', titleLines: 1, hasMeta: false }, ...measures(1, 'd')] } },
      ],
    });
    expect(r0.height).toBe(reference.rows[0].height);
    expect(r1.height).toBe(reference.rows[1].height);
    expect(r1.cells[1].itemIds).toEqual(['a-0', 'd-0']);
    expect(moved[0]).not.toBe(full.models[0]);
  });

  it.each<[Density, number, number]>([
    ['comfortable', 72, 44],
    ['compact', 64, 32],
  ])('Mindesthöhe je Dichte (%s): Zeile ≥ %i px, Kasterl %i px', (density, rowMin, card) => {
    expect(DENSITY[density].rowMinHeight).toBe(rowMin);
    const l = computeBoardLayout({
      ...input,
      density,
      weeks: [
        { week: '2026-W41', cells: { c1: measures(3, 'a') } }, // 2 Unterspalten: a-0/a-2 übereinander, a-1 daneben
        { week: '2026-W42', cells: { c2: measures(1, 'd') } }, // ein Kasterl: 8 + card + 8 + 8 < Mindesthöhe
        { week: '2026-W43', cells: {} }, // leer
      ],
    });
    expect(l.rows[0].cells[0].slots.map((s) => s.height)).toEqual([card, card, card]);
    expect(l.rows[0].height).toBe(8 + card + 8 + card + 8 + 8);
    expect(card + 24).toBeLessThan(rowMin);
    expect(l.rows[1].height).toBe(rowMin);
    expect(l.rows[2].height).toBe(rowMin);
    expect(l.rows.map((r) => r.top)).toEqual([0, l.rows[0].height, l.rows[0].height + rowMin]);
    expect(l.totalHeight).toBe(l.rows[0].height + 2 * rowMin);
  });

  it('cellLeft: KW-Spalte + Rand + Index · (Breite + Abstand), gleich computeBoardLayout.cellX', () => {
    expect(cellLeft(0, 350)).toBe(104);
    expect(cellLeft(2, 350)).toBe(104 + 2 * 362);
    const l = computeBoardLayout(input);
    expect(l.cellX).toEqual([cellLeft(0, l.columnWidth), cellLeft(1, l.columnWidth)]);
    expect(l.contentWidth).toBe(88 + 32 + 2 * 480 + 12);
  });

  it('toRowModels: je Woche alle Spalten in Spaltenreihenfolge, fehlende Zelle leer, Höhen je Dichte', () => {
    const models = toRowModels({
      columns,
      density: 'compact',
      weeks: [{ week: '2026-W41', cells: { c2: [{ id: 'x', titleLines: 2, hasMeta: true }] } }],
    });
    expect(models).toEqual([
      {
        week: '2026-W41',
        cells: [
          { columnId: 'c1', itemIds: [], heights: [] },
          { columnId: 'c2', itemIds: ['x'], heights: [66] },
        ],
      },
    ]);
  });

  it('rowResultToLayout übersetzt ein Worklet-Ergebnis in genau die Zeile des vollen Layouts', () => {
    const l = computeBoardLayout(input);
    const params = { columnWidth: l.columnWidth, maxSubColumns: 2, rowMinHeight: 72, cardGap: 8 };
    l.models.forEach((m, i) => {
      expect(rowResultToLayout(layoutRow(m, params), l.rows[i].top)).toEqual(l.rows[i]);
    });
    const shifted = rowResultToLayout(layoutRow(l.models[0], params), 500);
    expect(shifted.top).toBe(500);
    expect(shifted.cells[0].slots[1]).toEqual({ itemId: 'a-1', x: 8 + l.rows[0].cells[0].slots[0].width + 12, y: 8, width: (480 - 16 - 12) / 2, height: 44 });
  });
});

describe('visibleRows', () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ week: `2026-W${40 + i}`, top: i * 100, height: 100 }));
  it('Fenster ±1 um den Viewport', () => {
    expect(visibleRows(rows, 250, 200)).toEqual(['2026-W41', '2026-W42', '2026-W43', '2026-W44', '2026-W45']);
  });
  it('pinnedRow bleibt montiert', () => {
    const v = visibleRows(rows, 800, 200, '2026-W40');
    expect(v).toContain('2026-W40');
    expect(v).toContain('2026-W48');
  });
  it('Overscan 0 ohne Pin', () => {
    expect(visibleRows(rows, 250, 200, undefined, 0)).toEqual(['2026-W42', '2026-W43', '2026-W44']);
  });
  it('Viewport außerhalb der Zeilen: nächste Zeile ±Overscan; leer bleibt leer; unbekannter Pin wird ignoriert', () => {
    expect(visibleRows(rows, 5000, 200)).toEqual(['2026-W48', '2026-W49']);
    expect(visibleRows([{ week: '2026-W41', top: 100, height: 100 }], 0, 50, undefined, 0)).toEqual(['2026-W41']);
    expect(visibleRows([], 0, 500, '2026-W41')).toEqual([]);
    expect(visibleRows(rows, 250, 200, '2030-W01', 0)).toEqual(['2026-W42', '2026-W43', '2026-W44']);
  });
});

describe('packOverlaps', () => {
  it('drei überlappende → drei Spalten', () => {
    const p = packOverlaps([
      { id: 'a', startMin: 60, endMin: 180 },
      { id: 'b', startMin: 90, endMin: 150 },
      { id: 'c', startMin: 120, endMin: 200 },
    ]);
    expect(p.map((x) => x.columnCount)).toEqual([3, 3, 3]);
    expect(p.map((x) => x.column)).toEqual([0, 1, 2]);
  });
  it('Kette A–B, B–C → zwei Spalten', () => {
    const p = packOverlaps([
      { id: 'a', startMin: 60, endMin: 120 },
      { id: 'b', startMin: 100, endMin: 160 },
      { id: 'c', startMin: 130, endMin: 200 },
    ]);
    expect(p.find((x) => x.id === 'c')?.column).toBe(0);
    expect(p.map((x) => x.columnCount)).toEqual([2, 2, 2]);
  });
  it('gleicher Beginn: der längere Block kommt zuerst (Spalte 0)', () => {
    const p = packOverlaps([
      { id: 'kurz', startMin: 60, endMin: 90 },
      { id: 'lang', startMin: 60, endMin: 180 },
    ]);
    expect(p).toEqual([
      { id: 'lang', column: 0, columnCount: 2 },
      { id: 'kurz', column: 1, columnCount: 2 },
    ]);
    expect(packOverlaps([])).toEqual([]);
  });
  it('getrennte Cluster teilen keine Breite', () => {
    const p = packOverlaps([
      { id: 'a', startMin: 60, endMin: 120 },
      { id: 'b', startMin: 120, endMin: 180 },
    ]);
    expect(p.map((x) => x.columnCount)).toEqual([1, 1]);
  });
});

describe('layoutTimeRanges', () => {
  const ranges = [
    { id: 'v', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 },
    { id: 'n', name: 'Nachmittag', from: '13:00', to: '17:00', order: 1 },
    { id: 'a', name: 'Abend', from: '18:00', to: '22:00', order: 2 },
  ];
  it('Höhe proportional, Lücken ≥ 8, Mindesthöhe 64', () => {
    const l = layoutTimeRanges(ranges, 600);
    expect(l.sections).toHaveLength(3);
    expect(l.gaps).toHaveLength(2);
    expect(l.sections[0].height).toBeGreaterThanOrEqual(64);
    expect(l.gaps[0].height).toBeGreaterThanOrEqual(8);
    expect(l.sections[1].top).toBe(l.sections[0].height + l.gaps[0].height);
    expect(l.totalHeight).toBeCloseTo(l.sections[2].top + l.sections[2].height);
  });
  it('kurze Bereiche bekommen 64 px', () => {
    const l = layoutTimeRanges([{ id: 'k', name: 'kurz', from: '08:00', to: '08:30', order: 0 }], 100);
    expect(l.sections[0].height).toBeGreaterThanOrEqual(64);
  });
});

describe('Breakpoints', () => {
  // r14-fo (E11): both take the window's height too – a tall window keeps the earlier answers
  it('modeFor und Inspector-Platzierung', () => {
    expect(modeFor(1920, 1080)).toBe('desktopWide');
    expect(modeFor(1024, 768)).toBe('desktop');
    expect(modeFor(800, 1180)).toBe('tablet');
    expect(modeFor(390, 844)).toBe('mobile');
    expect(modeFor(844, 390)).toBe('mobile');
    expect(INSPECTOR_INFLOW_MIN).toBe(1328);
    expect(inspectorPlacement(1440, 900)).toBe('inflow');
    expect(inspectorPlacement(1024, 768)).toBe('overlay');
    // r12s/p10 (1a): the route only below 768 px (the phone) – the boundary is DETAILS_ROUTE_BELOW
    expect(inspectorPlacement(900, 1180)).toBe('overlay');
    expect(DETAILS_ROUTE_BELOW).toBe(768);
    expect(inspectorPlacement(768, 1024)).toBe('overlay');
    expect(inspectorPlacement(767, 1024)).toBe('route');
    expect(inspectorPlacement(390, 844)).toBe('route');
  });
});

const _unusedId: Id = 'x';
void _unusedId;

describe('Fußzone mit „+ Element“-Feld (Design-Runde 9)', () => {
  it('layoutCell rechnet die übergebene Fußzone ein, ohne Angabe die alte', async () => {
    const { layoutCell: cell, CELL_FOOTER: base, CELL_FOOTER_ADD: add, ADD_FIELD_H } = await import('../../src/core/layout/cellColumns');
    expect(cell([44], 300, 2, 8).cellHeight).toBe(8 + 44 + 8 + base);
    expect(cell([44], 300, 2, 8, add).cellHeight).toBe(8 + 44 + 8 + add);
    expect(add).toBe(6 + ADD_FIELD_H);
    // leere Zelle: das Feld hat trotzdem Platz
    expect(cell([], 300, 2, 8, add).cellHeight).toBe(8 + 8 + add);
  });
});
