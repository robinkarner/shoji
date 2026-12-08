// Zielrechteck-Snapshot für den Hit-Test (Plan §5.4/§5.7): die Wahrheit kommt aus dem Layout, nicht aus measure().
// Plain Objects und Zahlenarrays, damit der Snapshot als SharedValue in den UI-Thread kopiert werden kann.
// Abweichung von §5.4 (Float32Array): die Objekt-Arrays bleiben, weil patchGeometry Zellen per Referenz weiterreicht –
// unveränderte Zellen, Ziele und Mitten behalten beim Zielwechsel ihre Identität, nur Betroffenes wird neu gebaut.
//
// Dazu die UI-seitige Positions-Map (Plan §5.5) als reine Worklets: Ziele der Kasterl, Zeilenlagen und die Mitten ohne das
// gezogene Kasterl werden aus der Delta-Liste von relayoutAffected fortgeschrieben (applyRelayoutDelta) statt bei jedem
// Zielwechsel komplett neu gerechnet. Äquivalenz zum Voll-Neubau: tests/unit/geometry.test.ts.

import type { Id, IsoWeek } from '../domain/types';
import type { BoardLayout } from './boardLayout';
import { autoScrollVelocity } from '../physics/autoScroll';
import { contentX, type SideScroll } from './boardScroll';
import { ADD_FIELD_H, CELL_PADDING } from './cellColumns';
import { patchGeometry, type CardDelta, type RelayoutDelta } from './relayoutWorklet';

export interface CellTarget {
  week: IsoWeek;
  columnId: Id;
  rowIndex: number;
  columnIndex: number;
  x: number;
  y: number;
  w: number;
  h: number;
  itemIds: Id[];
  midYs: number[]; // Mittelpunkte der Kasterl in Inhaltskoordinaten (für den Einfügeindex)
  /** r12s/p13: cards per section (compartments in order, then without one; itemIds in that order); absent without compartments. */
  sections?: number[];
  /** Compartment frames: top and height relative to the cell's top (= the row's); absent without compartments. */
  frameYs?: number[];
  frameHs?: number[];
  /**
   * r12fs/fs2: the area „Allgemein“ below the frames, top and height relative to the cell's top – its cards, or the band a drag
   * opens in its target cell (height 0 when empty at rest); absent without compartments.
   */
  freeY?: number;
  freeH?: number;
  /** r13-u8: the frames are a project's stages – no „Allgemein“ (core/physics/hitTest restSectionOf). */
  stages?: boolean;
}

export interface BoardGeometry {
  cells: CellTarget[];
  rects: { x: number; y: number; w: number; h: number }[]; // parallel zu cells
  rowTops: number[];
  rowHeights: number[];
  columnWidth: number;
  totalHeight: number;
}

export function boardGeometry(layout: BoardLayout): BoardGeometry {
  const cells: CellTarget[] = [];
  const rects: BoardGeometry['rects'] = [];
  layout.rows.forEach((row, rowIndex) => {
    row.cells.forEach((cell, columnIndex) => {
      const x = layout.cellX[columnIndex];
      const y = row.top;
      const w = layout.columnWidth;
      const h = row.height;
      const target: CellTarget = {
        week: row.week,
        columnId: cell.columnId,
        rowIndex,
        columnIndex,
        x,
        y,
        w,
        h,
        itemIds: cell.slots.map((s) => s.itemId),
        midYs: cell.slots.map((s) => y + s.y + s.height / 2),
      };
      if (cell.sections !== undefined) {
        target.sections = cell.sections;
        target.frameYs = cell.frameYs;
        target.frameHs = cell.frameHs;
        target.freeY = cell.freeY;
        target.freeH = cell.freeH;
        if (cell.stages === true) target.stages = true;
      }
      cells.push(target);
      rects.push({ x, y, w, h });
    });
  });
  return {
    cells,
    rects,
    rowTops: layout.rows.map((r) => r.top),
    rowHeights: layout.rows.map((r) => r.height),
    columnWidth: layout.columnWidth,
    totalHeight: layout.totalHeight,
  };
}

/**
 * Delete zone of a cell (r12s/p05, Robin N038 point 2: „+ Element verwandelt sich zu löschen“): the „+ Element“ field at the foot
 * of the cell, as a hit rectangle in content coordinates. `cell` is the cell's rectangle (BoardGeometry.rects – as tall as its
 * row), `hitH` the field's hit height (mouse ADD_FIELD_H, touch ADD_FIELD_HIT). Same place as the board draws the field
 * (WeekRow AddField: inset CELL_PADDING left and right, the visible ADD_FIELD_H strip CELL_PADDING above the row's bottom, the
 * hit area centred on it).
 */
export function deleteZoneRect(cell: { x: number; y: number; w: number; h: number }, hitH: number): { x: number; y: number; w: number; h: number } {
  'worklet';
  const bottom = cell.y + cell.h - CELL_PADDING + (hitH - ADD_FIELD_H) / 2;
  return { x: cell.x + CELL_PADDING, y: bottom - hitH, w: cell.w - 2 * CELL_PADDING, h: hitH };
}

// ---------------------------------------------------------------------------------------------
// The card under a point (r12c/p16b1, Auftrag runde12-los-c Paket 16b Anf. 3: dropping a document chip on a card – the gesture
// comes with 16b2, the hit test is here already): cards only, never cells; world coordinates with the sideways scroll (B P11).
// ---------------------------------------------------------------------------------------------

/** A card's rectangle in content (world) coordinates. */
export interface CardBox {
  id: Id;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A row of the board for cardAt: its band in content coordinates and its cards. */
export interface CardRow {
  top: number;
  height: number;
  cards: readonly CardBox[];
}

/** cardAt's rows from a board layout – rows `from` up to (without) `to`, default all (the caller passes the visible ones). */
export function cardRows(layout: Pick<BoardLayout, 'rows' | 'cellX'>, from = 0, to = layout.rows.length): CardRow[] {
  const out: CardRow[] = [];
  for (let r = Math.max(0, from); r < Math.min(to, layout.rows.length); r++) {
    const row = layout.rows[r];
    const cards: CardBox[] = [];
    row.cells.forEach((cell, c) => {
      const left = layout.cellX[c];
      for (const s of cell.slots) cards.push({ id: s.itemId, x: left + s.x, y: row.top + s.y, w: s.width, h: s.height });
    });
    out.push({ top: row.top, height: row.height, cards });
  }
  return out;
}

/**
 * cardAt with the card's rectangle (content coordinates) – the drop's ring and landing need it (r12c/p16b2). Defined before
 * cardAt: a worklet captures the worklets it calls when it is defined (Reanimated's plugin), a later one is not there yet.
 */
export function cardBoxAt(point: { x: number; y: number }, rows: readonly CardRow[], scroll: { x: number; y: number }, side?: { side: SideScroll | null; viewEnd: number }): CardBox | undefined {
  'worklet';
  const x = side ? contentX(point.x, scroll.x, side.side, side.viewEnd, false) : point.x + scroll.x;
  const y = point.y + scroll.y;
  if (!Number.isFinite(x)) return undefined;
  // the row under y: the last whose top is at or above it
  let lo = 0;
  let hi = rows.length - 1;
  let at = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].top <= y) {
      at = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (at < 0) return undefined;
  const row = rows[at];
  if (y >= row.top + row.height) return undefined;
  for (const c of row.cards) if (x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h) return c;
  return undefined;
}

/**
 * The card under `point` (r12c/p16b1): `point` in the board's viewport (from the top left of its scroll area), `scroll` its
 * offsets, so the point in world coordinates is point + scroll. With `side` (the sideways scroll's frozen KW pane,
 * boardScroll.ts) a point over the frozen pane or beyond the viewport's right edge `viewEnd` hits nothing – the content under the
 * pane is hidden (contentX, as the board's drag does). Cards only: a point in a cell beside, between or below cards → undefined.
 * Edges: left and top belong to the card, right and bottom do not (two touching cards never both hit). Rows are sorted by top.
 */
export function cardAt(point: { x: number; y: number }, rows: readonly CardRow[], scroll: { x: number; y: number }, side?: { side: SideScroll | null; viewEnd: number }): Id | undefined {
  'worklet';
  const box = cardBoxAt(point, rows, scroll, side);
  return box ? box.id : undefined;
}

/** A rectangle in window coordinates. */
export interface ScreenRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The card under a pointer in window coordinates (r12c/p16b2, Auftrag runde12-los-c Paket 16b Anf. 3: a document chip dragged
 * onto a card). `view` is the board's rows' viewport on screen – its left edge, where the rows begin below the head strip, the
 * client width and height (without the scroll bars drawn inside); `scroll` the area's offsets. A pointer outside the viewport
 * (over the head strip, a scroll bar, the details beside the board, the top bar) or inside `blocked` (the details lying over the
 * board, 768–1327 px) hits nothing; over the frozen KW pane neither (cardAt with `side`). Cards only, never cells.
 */
export function cardUnderPointer(
  pointer: { x: number; y: number },
  view: ScreenRect,
  rows: readonly CardRow[],
  scroll: { x: number; y: number },
  side: SideScroll | null,
  blocked: ScreenRect | null,
): CardBox | undefined {
  'worklet';
  const lx = pointer.x - view.x;
  const ly = pointer.y - view.y;
  if (!(lx >= 0 && lx < view.w && ly >= 0 && ly < view.h)) return undefined;
  if (blocked && pointer.x >= blocked.x && pointer.x < blocked.x + blocked.w && pointer.y >= blocked.y && pointer.y < blocked.y + blocked.h) return undefined;
  return cardBoxAt({ x: lx, y: ly }, rows, scroll, { side, viewEnd: view.w });
}

/** Where a card (content coordinates) stands on screen in `view` at the offsets `scroll` – the inverse of cardUnderPointer. */
export function cardOnScreen(box: { x: number; y: number; w: number; h: number }, view: { x: number; y: number }, scroll: { x: number; y: number }): ScreenRect {
  'worklet';
  return { x: view.x + box.x - scroll.x, y: view.y + box.y - scroll.y, w: box.w, h: box.h };
}

/**
 * The ring's clip on screen (r12c/p16b2, P16B2-B3): the rows' viewport right of the frozen KW pane, without what the details
 * cover when they lie over one side of the board (768–1327 px) – a card half under the panel never gets a ring drawn over it.
 * r13-g5 (Robin N083/V408): the board's overlay stands at the right edge – then the clip ends at its left edge (the mirror);
 * details beside the board (in flow, either side) shorten nothing.
 */
export function ringClip(view: ScreenRect, frozenLeft: number, blocked: ScreenRect | null): ScreenRect {
  'worklet';
  let left = view.x + frozenLeft;
  let right = view.x + view.w;
  if (blocked && blocked.y < view.y + view.h && blocked.y + blocked.h > view.y) {
    if (blocked.x <= left) left = Math.max(left, blocked.x + blocked.w);
    else if (blocked.x + blocked.w >= right) right = Math.min(right, blocked.x);
  }
  return { x: left, y: view.y, w: Math.max(0, right - left), h: view.h };
}

/**
 * A drop area of a surface without board rows (r12c/p16b2 Anf. 3: the calendar – its hour grid, which scrolls, and the rows
 * above it, which do not): `clip` is the area's visible part on screen, `boxes` its targets in area coordinates – where they
 * stood on screen at the lift plus the area's offsets then, so the place on screen is box − the offsets now.
 */
export interface DropArea {
  clip: ScreenRect;
  boxes: readonly CardBox[];
}

/**
 * The target under a pointer in window coordinates among drop areas (the calendar's blocks and chips): only inside an area's
 * clip and outside `blocked` (the details over the view), the last area first and in an area the last box first (drawn on top).
 * `scrolls[i]` = area i's offsets now. Edges as cardAt: left and top belong to the box. Returns the area and the box (area
 * coordinates).
 */
export function areaBoxUnderPointer(
  pointer: { x: number; y: number },
  areas: readonly DropArea[],
  scrolls: readonly { x: number; y: number }[],
  blocked: ScreenRect | null,
): { area: number; box: CardBox } | undefined {
  'worklet';
  if (blocked && pointer.x >= blocked.x && pointer.x < blocked.x + blocked.w && pointer.y >= blocked.y && pointer.y < blocked.y + blocked.h) return undefined;
  for (let a = areas.length - 1; a >= 0; a--) {
    const c = areas[a].clip;
    if (!(pointer.x >= c.x && pointer.x < c.x + c.w && pointer.y >= c.y && pointer.y < c.y + c.h)) continue;
    const s = a < scrolls.length ? scrolls[a] : { x: 0, y: 0 };
    const x = pointer.x + s.x;
    const y = pointer.y + s.y;
    const boxes = areas[a].boxes;
    // the later box first: overlapping blocks (packed side by side, stacked) draw the later one on top
    for (let i = boxes.length - 1; i >= 0; i--) {
      const b = boxes[i];
      if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return { area: a, box: b };
    }
  }
  return undefined;
}

/**
 * The card under a point of the board drag (r12c/p16b2 Anf. 5: a card dragged with Shift onto another): `x`, `y` in content
 * coordinates (NaN = under the frozen KW pane: nothing), `targets` the drag's card targets (x in content coordinates, y relative
 * to the row of `week`), `rowTops` the rows' tops. The dragged card itself (`exclude`) is never a target. Cards only, edges as
 * cardAt.
 */
export function cardAmongTargets(
  x: number,
  y: number,
  targets: Readonly<Record<string, { x: number; y: number; w: number; h: number; week: string }>>,
  rowTops: Readonly<Record<string, { top: number }>>,
  exclude: string,
): CardBox | undefined {
  'worklet';
  if (!(x === x) || !(y === y)) return undefined;
  const ids = Object.keys(targets);
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (id === exclude) continue;
    const t = targets[id];
    const row = rowTops[t.week];
    if (!row) continue;
    const top = row.top + t.y;
    if (x >= t.x && x < t.x + t.w && y >= top && y < top + t.h) return { id, x: t.x, y: top, w: t.w, h: t.h };
  }
  return undefined;
}

/**
 * Edge scrolling of a dragged document chip (P16B2-B2): the board's cubic band (core autoScroll, the same zone and speed as a
 * card drag with the mouse) at the viewport's edges – sideways at the frozen KW pane and the right edge (sideAutoScrollVelocity's
 * band). Only while the pointer is inside the viewport and not over the details lying over it: a chip starts in the details
 * beside the board, a pointer there scrolls nothing. Velocities in px/s (negative = up/left).
 */
export function edgeScrollVelocity(
  pointer: { x: number; y: number },
  view: ScreenRect,
  frozenLeft: number,
  blocked: ScreenRect | null,
  zone: number,
  vmax: number,
): { vx: number; vy: number } {
  'worklet';
  const lx = pointer.x - view.x;
  const ly = pointer.y - view.y;
  if (!(lx >= frozenLeft && lx < view.w && ly >= 0 && ly < view.h)) return { vx: 0, vy: 0 };
  if (blocked && pointer.x >= blocked.x && pointer.x < blocked.x + blocked.w && pointer.y >= blocked.y && pointer.y < blocked.y + blocked.h) return { vx: 0, vy: 0 };
  return { vx: autoScrollVelocity(lx, frozenLeft, view.w, zone, vmax), vy: autoScrollVelocity(ly, 0, view.h, zone, vmax) };
}

// ---------------------------------------------------------------------------------------------
// UI-seitige Positions-Map (Plan §5.5): fortschreiben statt neu bauen
// ---------------------------------------------------------------------------------------------

/** Ziel eines Kasterls: x in Inhaltskoordinaten (Spaltenversatz + Slot), y relativ zur Zeilenoberkante (wie CardDelta). */
export interface SlotTarget {
  x: number;
  y: number;
  w: number;
  h: number;
  week: IsoWeek;
}

/** Lage einer Zeile in Inhaltskoordinaten. */
export interface RowFrame {
  top: number;
  height: number;
}

/**
 * Was der Drag-Controller im UI-Thread führt: Hit-Test-Geometrie, Ziele je Kasterl, Zeilen je Woche. (The midpoints per cell
 * without the dragged card – `mids`, liftMidYs, patchMidYs – went with the Sammel-Nachbesserung of Los B, P13-B12: since r12s/p13
 * the drop spot takes them from the geometry, per section – hitTest sectionMidYs –, nothing read the kept ones any more.)
 */
export interface DragView {
  geometry: BoardGeometry;
  targets: Record<Id, SlotTarget>;
  rows: Record<IsoWeek, RowFrame>;
}

/**
 * Ziele aus der Delta-Liste fortschreiben: ein neues Objekt nur für Kasterl mit Delta; alle anderen Einträge behalten ihre
 * Identität (die Reaktion eines Kasterls sieht dann denselben Eintrag und startet keine Feder). Ohne Delta → dieselbe Map.
 */
export function patchSlotTargets(targets: Record<Id, SlotTarget>, deltas: readonly CardDelta[]): Record<Id, SlotTarget> {
  'worklet';
  if (deltas.length === 0) return targets;
  const out: Record<Id, SlotTarget> = { ...targets };
  for (let i = 0; i < deltas.length; i++) {
    const c = deltas[i];
    out[c.itemId] = { x: c.x, y: c.y, w: c.w, h: c.h, week: c.week };
  }
  return out;
}

/**
 * Zeilenlagen fortschreiben: neue Objekte nur für Zeilen ab delta.firstChangedRow, deren Oberkante oder Höhe sich gegenüber
 * `prevTops`/`prevHeights` (Stand vor dem Wechsel) ändert. `rowsWeeks` parallel zu den Zeilen (RowModel). Ohne Änderung →
 * dieselbe Map.
 */
export function patchRowFrames(
  rows: Record<IsoWeek, RowFrame>,
  rowsWeeks: readonly { week: IsoWeek }[],
  prevTops: readonly number[],
  prevHeights: readonly number[],
  delta: RelayoutDelta,
): Record<IsoWeek, RowFrame> {
  'worklet';
  if (delta.firstChangedRow < 0) return rows;
  let out: Record<IsoWeek, RowFrame> | null = null;
  for (let r = delta.firstChangedRow; r < delta.rowTops.length && r < rowsWeeks.length; r++) {
    const top = delta.rowTops[r];
    const height = delta.rowHeights[r];
    if (top === prevTops[r] && height === prevHeights[r]) continue;
    if (out === null) out = { ...rows };
    out[rowsWeeks[r].week] = { top, height };
  }
  return out === null ? rows : out;
}

/**
 * Einen Zielwechsel (Delta-Liste aus relayoutAffected, Stand `prev` → `next`) auf die UI-Sicht anwenden: Geometrie per
 * patchGeometry, Ziele und Zeilen nur dort neu, wo sich etwas ändert. `view` = Stand `prev` desselben Deltas,
 * `models` = Zeilenmodelle beim Lift (parallel zu den Zeilen); `_itemId` (the dragged card) is no longer read since the midpoints
 * went (P13-B12) – kept so the callers stay as they are. Ergebnis gleich dem
 * Voll-Neubau aus computeBoardLayout des verschobenen Bestands (tests/unit/geometry.test.ts).
 */
export function applyRelayoutDelta(view: DragView, delta: RelayoutDelta, models: readonly { week: IsoWeek }[], _itemId: Id): DragView {
  'worklet';
  const prev = view.geometry;
  const geometry = patchGeometry(prev, delta);
  return {
    geometry,
    targets: patchSlotTargets(view.targets, delta.deltas),
    rows: patchRowFrames(view.rows, models, prev.rowTops, prev.rowHeights, delta),
  };
}
