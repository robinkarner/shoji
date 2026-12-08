// Zeilen-Layout als Worklet (Plan §5.4/§5.5): dieselbe Funktion rechnet das volle Layout auf JS
// und das Delta beim Zielwechsel im UI-Thread. Eingabe sind kompakte Modelle (IDs + Höhen).
// r13-k2 (K-E2, AS-32 (b) Robin N094: „Was der Zeiger anpeilt, bleibt, wo es war, bis der Zeiger es erreicht“): in a cell with
// compartments only the target frame takes the gap – an empty frame below the pointer stays a narrow row until the pointer reaches
// it (slotOpenFrom; the lift's own opening of the source cell stays) – and a target change within the cell holds what lies above
// the new target (holdFramesAboveTarget, MoveSpec.frameHolds): the frame under the pointer only widens around it.
// r13-kh1 (KH1-E2): the models carry each card's own height; the results show the places (LayoutParams.restH raises those of a
// plain cell), so a gap that lands in a plain cell is as tall as the card shown there after the drop.

import type { Id, IsoWeek } from '../domain/types';
import { type CellSlots, layoutCell, CELL_FOOTER, SLOT_MIN_H } from './cellColumns';
import type { BoardGeometry, CellTarget } from './geometry';

export interface CellModel {
  columnId: Id;
  itemIds: Id[];
  heights: number[];
  /**
   * r12s/p13: cards per section of a cell with compartments – one entry per compartment in order, then the cards without one
   * (sum = itemIds.length; itemIds in that order). Absent = a cell without compartments.
   */
  sections?: number[];
  /** Least height of each compartment frame (the board's label length); missing entries → SLOT_MIN_H. */
  slotMinHeights?: readonly number[];
  /**
   * r12fs/fs2: least room below the frames for „Allgemein“ – the band the drag's target cell opens (MoveSpec.freeReserve; only
   * with compartments). Absent = none (the rest layout).
   */
  freeReserve?: number;
  /** r13-u8: the compartments are the stages of a project – no „Allgemein“, so a drag opens no band below them. */
  stages?: boolean;
  /** r13-u8: room for a line above the frames (a project's „holen“ in the current week, U8 requirement 6); absent = none. */
  lead?: number;
  /**
   * r13-u9: the drag's target cell opens its empty frames from this compartment on to `openH` (MoveSpec.openFrom); absent = none
   * (every empty frame is a narrow row, SLOT_EMPTY_H).
   */
  openFrom?: number;
  openH?: number;
  /** r13-u9: the last stage is folded (a past project cell, r13-u8) – that empty frame's height (cellColumns foldHeight). */
  foldH?: number;
  /** r13-k2: extra height per section the drag holds in its target cell (MoveSpec.frameHolds; frames, then „Allgemein“). */
  holds?: readonly number[];
}

export interface RowModel {
  week: IsoWeek;
  cells: CellModel[];
  /**
   * r14-gf15 (requirement 2): the least height of this row for its KW cell (core/layout/kwLabel kwRowMinHeight: a range on two
   * lines); absent = the density's rowMinHeight holds it. A drag never changes it (moveItemInRows carries it).
   */
  minHeight?: number;
}

export interface LayoutParams {
  columnWidth: number;
  maxSubColumns: number;
  rowMinHeight: number;
  cardGap: number;
  /** Fußzone der Zelle (Board: mit „+ Element“-Feld); fehlt sie, gilt CELL_FOOTER. */
  cellFooter?: number;
  /**
   * r13-kh1 (KH1-E2): the rest height of a large layout (core/layout/restHeight) – every place of a plain cell at least that tall;
   * absent or 0 = none (small layouts, the phone's replays).
   */
  restH?: number;
}

interface CellResult {
  columnId: Id;
  subColumns: number;
  slotWidth: number;
  itemIds: Id[];
  xs: number[];
  ys: number[];
  /** The height each place shows (r13-kh1: in a plain cell at least the rest height; the model keeps the cards' own). */
  heights: number[];
  cellHeight: number;
  /** Width of each card (parallel to itemIds; with compartments the sections may differ in sub-columns). */
  widths: number[];
  /** Cards per section (as CellModel.sections); absent without compartments. */
  sections?: number[];
  /** Compartment frames: top and height relative to the row (empty without compartments). */
  frameYs: number[];
  frameHs: number[];
  /** r12fs/fs2: the area „Allgemein“ below the frames, top and height relative to the row (0, 0 without compartments). */
  freeY: number;
  freeH: number;
  /** r13-u8: as CellModel.stages. */
  stages?: boolean;
}

export interface RowResult {
  week: IsoWeek;
  height: number;
  cells: CellResult[];
}

/** One cell of a row model laid out (as layoutRow does it for each cell). */
function layoutModelCell(cell: CellModel, p: LayoutParams): CellSlots {
  'worklet';
  return layoutCell(
    cell.heights,
    p.columnWidth,
    p.maxSubColumns,
    p.cardGap,
    p.cellFooter ?? CELL_FOOTER,
    cell.sections,
    cell.slotMinHeights,
    cell.freeReserve ?? 0,
    cell.lead ?? 0,
    cell.openFrom ?? -1,
    cell.openH ?? SLOT_MIN_H,
    cell.foldH ?? 0,
    cell.holds,
    p.restH ?? 0,
  );
}

export function layoutRow(row: RowModel, p: LayoutParams): RowResult {
  'worklet';
  const cells: CellResult[] = [];
  let maxCell = 0;
  for (let i = 0; i < row.cells.length; i++) {
    const cell = row.cells[i];
    const r = layoutModelCell(cell, p);
    if (r.cellHeight > maxCell) maxCell = r.cellHeight;
    const result: CellResult = {
      columnId: cell.columnId,
      subColumns: r.subColumns,
      slotWidth: r.slotWidth,
      itemIds: cell.itemIds,
      xs: r.xs,
      ys: r.ys,
      heights: r.heights,
      cellHeight: r.cellHeight,
      widths: r.widths,
      frameYs: r.frameYs,
      frameHs: r.frameHs,
      freeY: r.freeY,
      freeH: r.freeH,
    };
    if (cell.sections !== undefined) result.sections = cell.sections;
    if (cell.stages === true) result.stages = true;
    cells.push(result);
  }
  // r14-gf15: a KW cell with its range on two lines keeps its row at least that tall
  const floor = row.minHeight !== undefined && row.minHeight > p.rowMinHeight ? row.minHeight : p.rowMinHeight;
  return { week: row.week, height: Math.max(floor, maxCell), cells };
}

export interface MoveSpec {
  itemId: Id;
  height: number;
  fromWeek: IsoWeek;
  fromColumnId: Id;
  /** Target cell; both '' = removed (removalMove): the card is in no cell. */
  toWeek: IsoWeek;
  toColumnId: Id;
  toIndex: number; // Einfügeindex in der Zielzelle (ohne das bewegte Element gezählt); with compartments: in the target section
  /**
   * r12s/p13: target section of a cell with compartments (0 … compartments − 1, or the last section = without one);
   * absent = the last section (and the whole cell of a cell without compartments).
   */
  toSection?: number;
  /**
   * Row heights this state keeps at least, parallel to the rows (r12s/p05). Absent = none. The board passes its lift heights with
   * every target (no row ever gets shorter during a drag, so no zone at a row's foot moves up – P05-B1); removalMove holds the
   * heights on entering a delete zone. The rows settle to their own heights with the commit.
   */
  holdHeights?: readonly number[];
  /**
   * r12fs/fs2 (Robin N056 point 5, FS-E4): the target cell, when it has compartments, keeps this much room below its frames for
   * „Allgemein“ (the band; freeBandReserve) – whichever of its sections the card goes into. Absent = none.
   */
  freeReserve?: number;
  /**
   * r13-u9 (U9 requirement 3): the target cell, when it has compartments, opens its empty frames from this compartment on to
   * `openH` (slotOpenHeight). Since r13-k2 (K-E2) only the lift's source cell does (slotOpenFrom with `lift`; the topmost reached
   * while the target stays in it); any other target cell opens none. Absent or < 0 = none.
   */
  openFrom?: number;
  openH?: number;
  /**
   * r13-k2 (K-E2): extra height per section of the target cell (compartments in order, then „Allgemein“) – the room
   * holdFramesAboveTarget keeps above the target so the frame under the pointer never moves away. Absent = none.
   */
  frameHolds?: readonly number[];
}

/**
 * The dragged card over a delete zone (r12s/p05, requirement 2: „der Geist bekommt keine Einfüge-Lücke“): out of its cell and in
 * no other – every gap closes – while each row keeps at least the height in `holdHeights` (the geometry's row heights when the
 * pointer entered the zone). The delete zones sit at the rows' feet: had a row shrunk because a gap closed, the zone under the
 * pointer would have fled upwards and the pointer would have hit the next row instead (a target that runs away on entry).
 * Holding the heights keeps every zone where it is on entry; the rows settle to their own heights with the next state (leaving
 * the zone) or the commit (the deletion).
 */
export function removalMove(itemId: Id, height: number, fromWeek: IsoWeek, fromColumnId: Id, holdHeights: readonly number[]): MoveSpec {
  'worklet';
  return { itemId, height, fromWeek, fromColumnId, toWeek: '', toColumnId: '', toIndex: -1, holdHeights };
}

/** true for the state of removalMove (the card hovers over a delete zone). */
export function isRemovalMove(move: MoveSpec | null): boolean {
  'worklet';
  return move !== null && move.toColumnId === '' && move.toWeek === '';
}

/**
 * From which compartment the target cell (`toWeek`/`toColumnId`) opens its empty frames when the drag targets its section
 * `toSection`; -1 = none. The lift's own target (`lift`, openSourceBand) is the source cell: it opens from the card's compartment
 * on, so the band „Allgemein“ and „Löschen“ stand from the lift on where they stay for the drag (r13-u9, R13-U9-B2 looked at:
 * deferring that opening to the first target change moved both away from where the hand saw them at the lift). Within the same cell
 * (`prev` targets it with that opening) the opening stays, from the topmost compartment reached so far.
 * r13-k2 (K-E2, AS-32 (b) Robin N094: „leere Fächer zwischen Zeiger und Ziel gehen nicht auf, bevor der Zeiger sie erreicht“):
 * entering any other cell opens none – the target frame takes the card's gap (taller than an opened empty frame) and every other
 * empty frame stays a narrow row, so nothing below the pointer moves away before the pointer gets there (R13-U9-B4: before, every
 * empty frame below the entry opened, 6 px each with the mouse and 20 px at the touch, and the frame aimed at fled). As on the phone,
 * where only the section under the finger opens.
 */
export function slotOpenFrom(prev: MoveSpec | null, toWeek: IsoWeek, toColumnId: Id, toSection: number, lift = false): number {
  'worklet';
  if (lift) return toSection;
  if (prev !== null && prev.toWeek === toWeek && prev.toColumnId === toColumnId && prev.openFrom !== undefined && prev.openFrom >= 0) {
    return prev.openFrom < toSection ? prev.openFrom : toSection;
  }
  return -1;
}

/**
 * r13-u9 (U9 requirement 3, „Zeilen werden im Ziehen nie kürzer“): the hold after a target in a cell with compartments in row `row`
 * – that row keeps at least the height it has now (`rowHeights`, the opened cell and the card's gap included) for the rest of the
 * drag, so neither the next target in the cell nor the cell closing behind the pointer lets a row below move up (the zone at the
 * row's foot stays, the target the pointer enters below does not flee). Returns `hold` itself when nothing grows.
 */
export function holdRowAtLeast(hold: readonly number[], rowHeights: readonly number[], row: number): readonly number[] {
  'worklet';
  if (row < 0 || row >= rowHeights.length) return hold;
  const now = rowHeights[row];
  if (row < hold.length && hold[row] >= now) return hold;
  const out: number[] = [];
  for (let r = 0; r < rowHeights.length; r++) out.push(r < hold.length ? hold[r] : 0);
  out[row] = now;
  return out;
}

/** Height of row `r` in a state with `hold` (MoveSpec.holdHeights): at least `hold[r]`. */
function heldRowHeight(hold: readonly number[] | undefined, r: number, height: number): number {
  'worklet';
  return hold !== undefined && r < hold.length && hold[r] > height ? hold[r] : height;
}

/** Liefert Kopien der betroffenen Zeilen mit dem Element an seiner neuen Stelle; andere Zeilen bleiben referenzgleich. */
export function moveItemInRows(rows: RowModel[], move: MoveSpec): RowModel[] {
  'worklet';
  const out: RowModel[] = [];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const touched = row.week === move.fromWeek || row.week === move.toWeek;
    if (!touched) {
      out.push(row);
      continue;
    }
    const cells: CellModel[] = [];
    for (let c = 0; c < row.cells.length; c++) {
      const cell = row.cells[c];
      const isFrom = row.week === move.fromWeek && cell.columnId === move.fromColumnId;
      const isTo = row.week === move.toWeek && cell.columnId === move.toColumnId;
      if (!isFrom && !isTo) {
        cells.push(cell);
        continue;
      }
      const ids: Id[] = [];
      const hs: number[] = [];
      const secs = cell.sections !== undefined ? cell.sections.slice() : undefined;
      let end = secs !== undefined ? secs[0] : 0;
      let k = 0;
      for (let i = 0; i < cell.itemIds.length; i++) {
        if (secs !== undefined) {
          while (k < secs.length - 1 && i >= end) end += secs[++k];
        }
        if (cell.itemIds[i] === move.itemId) {
          if (secs !== undefined) secs[k] -= 1;
          continue;
        }
        ids.push(cell.itemIds[i]);
        hs.push(cell.heights[i]);
      }
      if (isTo) {
        let idx: number;
        if (secs !== undefined) {
          const last = secs.length - 1;
          const s = move.toSection === undefined || move.toSection < 0 || move.toSection > last ? last : move.toSection;
          let start = 0;
          for (let q = 0; q < s; q++) start += secs[q];
          idx = start + Math.max(0, Math.min(secs[s], move.toIndex));
          secs[s] += 1;
        } else {
          idx = Math.max(0, Math.min(ids.length, move.toIndex));
        }
        ids.splice(idx, 0, move.itemId);
        hs.splice(idx, 0, move.height);
      }
      const moved: CellModel = { columnId: cell.columnId, itemIds: ids, heights: hs };
      if (secs !== undefined) moved.sections = secs;
      if (cell.slotMinHeights !== undefined) moved.slotMinHeights = cell.slotMinHeights;
      if (cell.lead !== undefined) moved.lead = cell.lead;
      if (cell.foldH !== undefined) moved.foldH = cell.foldH;
      // the band „Allgemein“ only in the target cell (r12fs/fs2) – a project has none (r13-u8)
      if (cell.stages === true) moved.stages = true;
      else if (isTo && secs !== undefined && move.freeReserve !== undefined && move.freeReserve > 0) moved.freeReserve = move.freeReserve;
      // r13-u9: only the target cell opens its empty frames (from openFrom on); the source cell closes again
      if (isTo && secs !== undefined && move.openFrom !== undefined && move.openFrom >= 0) {
        moved.openFrom = move.openFrom;
        if (move.openH !== undefined) moved.openH = move.openH;
      }
      // r13-k2: the room the drag holds in its target cell (holdFramesAboveTarget)
      if (isTo && secs !== undefined && move.frameHolds !== undefined) moved.holds = move.frameHolds;
      cells.push(moved);
    }
    // r14-gf15: the KW cell's least height stays with its row
    out.push(row.minHeight !== undefined ? { week: row.week, cells, minHeight: row.minHeight } : { week: row.week, cells });
  }
  return out;
}

/** Zeilen-Oberkanten aus Höhen (kumulativ). */
export function rowTops(heights: number[]): number[] {
  'worklet';
  const tops: number[] = [];
  let y = 0;
  for (let i = 0; i < heights.length; i++) {
    tops.push(y);
    y += heights[i];
  }
  return tops;
}

// ---------------------------------------------------------------------------------------------
// Delta-Relayout (Plan §5.4/§5.5): beim Zielwechsel nur die betroffenen Zeilen neu legen und die Kasterl melden,
// deren Slot sich in ihrer Zeile ändert. Die übrigen Zeilen verschieben sich nur über ihre Oberkante.
// ---------------------------------------------------------------------------------------------

/** Ein Kasterl mit neuem Slot in seiner Zeile; die Delta-Liste setzt damit die Federn im UI-Thread (Plan §5.5). */
export interface CardDelta {
  itemId: Id;
  /** '' with rowIndex -1: the dragged card in the removal state, in no row (hidden, r12s/p05). */
  week: IsoWeek;
  rowIndex: number;
  x: number; // Inhaltskoordinate (cellX + Slot-x), wie CardTarget.x
  y: number; // relativ zur Zeilenoberkante, wie CardTarget.y
  w: number;
  h: number;
  // Änderung gegenüber dem vorigen Stand (`prev`) im selben Bezug; beim gezogenen Kasterl über Zeilen hinweg
  // ist dy der Unterschied zweier Zeilen-Bezüge (die Landung nimmt x/y/rowIndex, nicht dy).
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

export interface RelayoutDelta {
  rowIndices: number[]; // neu gelegte Zeilen, aufsteigend (Quelle und Ziele von prev und next, ≤ 4)
  rows: RowResult[]; // parallel zu rowIndices: Layout dieser Zeilen für `next`
  rowTops: number[]; // alle Zeilen, Stand `next`
  rowHeights: number[];
  firstChangedRow: number; // kleinste Zeile mit anderer Höhe als bei `prev`; Oberkanten ändern sich ab der Zeile danach; −1 = keine
  deltas: CardDelta[]; // nur Kasterl mit geändertem Slot (x, y, Breite, Höhe) oder neuer Zeile gegenüber `prev`
}

/** Eine Zeile mit dem Element an seiner neuen Stelle (wie moveItemInRows); unberührt → dieselbe Referenz. */
export function moveItemInRow(row: RowModel, move: MoveSpec): RowModel {
  'worklet';
  return moveItemInRows([row], move)[0];
}

/** Top (`edge` 0) or bottom (1) of section `s` of a laid-out cell relative to its row: a frame, or „Allgemein“ (s = frame count). */
function sectionEdge(c: CellSlots, s: number, edge: number): number {
  'worklet';
  const n = c.frameYs.length;
  if (s < n) return edge === 0 ? c.frameYs[s] : c.frameYs[s] + c.frameHs[s];
  return edge === 0 ? c.freeY : c.freeY + c.freeH;
}

/**
 * r13-k2 (K-E2, AS-32 (b) Robin N094; R13-U9-B3 at the board): `next` – the drag's new target, without holds – with what lies above
 * its section held against `prev` (the state shown so far, with its holds), when both target the same cell with compartments; else
 * `next` itself. The section under the pointer only ever widens around it: its top never moves down and its bottom never moves up.
 * The frames above the new target keep as much of the height they showed as the target grows less than they give back – first what
 * a frame held already (a held room stays where it is), then the nearest above (the one the gap leaves), each at most what it showed
 * more than now, together at most what keeps the target's top – and where that is not enough the target keeps the rest as its own
 * room. Below the target nothing moves unless the new gap is taller than what the old one gives back. A gap that moves down from a
 * filled compartment into the empty one below it thus slides: the empty one grows upwards into the place the gap leaves, the
 * frame the pointer aims at stays (KW 40 → KW 41 „Mi“ under a filled „Di“). Moving up (the new target above the old one) every
 * room held above the new target stays – those frames keep their height while the pointer is below them, so what it aims at above
 * does not move up either; the target grows downwards. The same rule as the phone's holdAboveTarget (listReflow.ts), on the frames
 * of a cell; `models` = the rows at the lift, `p` = their layout parameters.
 */
export function holdFramesAboveTarget(models: readonly RowModel[], prev: MoveSpec | null, next: MoveSpec, p: LayoutParams): MoveSpec {
  'worklet';
  if (prev === null || isRemovalMove(prev) || prev.toWeek !== next.toWeek || prev.toColumnId !== next.toColumnId) return next;
  let row = -1;
  for (let r = 0; r < models.length; r++) {
    if (models[r].week === next.toWeek) {
      row = r;
      break;
    }
  }
  if (row < 0) return next;
  const cells = models[row].cells;
  let c = -1;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i].columnId === next.toColumnId) {
      c = i;
      break;
    }
  }
  if (c < 0 || cells[c].sections === undefined) return next;
  const bare: MoveSpec = { ...next };
  delete bare.frameHolds;
  const shown = layoutModelCell(moveItemInRow(models[row], prev).cells[c], p);
  const now = layoutModelCell(moveItemInRow(models[row], bare).cells[c], p);
  const n = now.frameYs.length;
  if (shown.frameYs.length !== n) return bare;
  const b = next.toSection === undefined || next.toSection < 0 || next.toSection > n ? n : next.toSection;
  let deficit = sectionEdge(shown, b, 1) - sectionEdge(now, b, 1);
  // moving up: what is held above the new target stays, whatever the target needs
  const a = prev.toSection === undefined || prev.toSection < 0 || prev.toSection > n ? n : prev.toSection;
  const up = b < a;
  if (!(deficit > 0) && !up) return bare;
  // the frames above may add at most this much together, or the target's top would move down
  let topRoom = sectionEdge(shown, b, 0) - sectionEdge(now, b, 0);
  const holds: number[] = [];
  for (let i = 0; i <= n; i++) holds.push(0);
  const had = prev.frameHolds;
  let any = false;
  // first the holds that stand already (nothing else moves), then the nearest frame above; each at most what it showed more
  for (let pass = 0; pass < 2 && topRoom > 0 && (deficit > 0 || (up && pass === 0)); pass++) {
    for (let i = b - 1; i >= 0 && topRoom > 0 && (deficit > 0 || (up && pass === 0)); i--) {
      let room = shown.frameHs[i] - now.frameHs[i] - holds[i];
      if (pass === 0) {
        const kept = had !== undefined && i < had.length ? had[i] : 0;
        if (kept < room) room = kept;
      }
      if (!(room > 0)) continue;
      let take = up && pass === 0 ? room : room < deficit ? room : deficit;
      if (take > topRoom) take = topRoom;
      holds[i] += take;
      deficit -= take;
      topRoom -= take;
      any = true;
    }
  }
  // what the frames above cannot keep, the target keeps as its own room (its bottom stays)
  if (deficit > 0) {
    holds[b] += deficit;
    any = true;
  }
  return any ? { ...bare, frameHolds: holds } : bare;
}

/**
 * Slot eines Kasterls in den alten Zeilen-Layouts suchen (nur für das gezogene Kasterl nötig).
 * Schreibt x, y, Breite, Höhe und den Index in `results` nach `out`.
 */
function findSlot(results: RowResult[], itemId: Id, cellX: ArrayLike<number>, out: number[]): boolean {
  'worklet';
  for (let k = 0; k < results.length; k++) {
    const cells = results[k].cells;
    for (let c = 0; c < cells.length; c++) {
      const cell = cells[c];
      for (let i = 0; i < cell.itemIds.length; i++) {
        if (cell.itemIds[i] !== itemId) continue;
        out[0] = cellX[c] + cell.xs[i];
        out[1] = cell.ys[i];
        out[2] = cell.widths[i];
        out[3] = cell.heights[i];
        out[4] = k;
        return true;
      }
    }
  }
  return false;
}

/**
 * Delta-Relayout für einen Zielwechsel `prev` → `next` (je null = Ruhelage beim Lift). Beide Stände werden von den
 * committeten Modellen (`models`, Stand beim Lift) aus gerechnet, nie aufeinander gestapelt; neu gelegt werden nur die
 * Zeilen, die prev oder next berühren, und darin nur Zellen, die sich zwischen beiden unterscheiden. Unberührte Zellen
 * erkennt moveItemInRows an der Referenz. `baseHeights` = Zeilenhöhen der Modelle (Schnappschuss beim Lift, parallel
 * zu `models`), `cellX` = linke Kante je Spalte. Ergebnis gleich computeBoardLayout des verschobenen Bestands
 * (Äquivalenztest in tests/unit/relayoutDelta.test.ts).
 * r12s/p05: a state may hold row heights (MoveSpec.holdHeights, removalMove): its rows are at least that tall, and a row held
 * above its own height is laid out anew whenever the hold comes or goes, even if no card moves in it. In the removal state the
 * dragged card is in no cell; its target gets the week '' (hidden – the board's placeholder then stays invisible), and when it
 * comes back from there it always gets a delta (tests/unit/deleteZone.test.ts).
 */
export function relayoutAffected(
  models: readonly RowModel[],
  baseHeights: ArrayLike<number>,
  prev: MoveSpec | null,
  next: MoveSpec | null,
  p: LayoutParams,
  cellX: ArrayLike<number>,
): RelayoutDelta {
  'worklet';
  const heights: number[] = [];
  for (let r = 0; r < models.length; r++) {
    const h = r < baseHeights.length ? baseHeights[r] : NaN;
    heights.push(h === h ? h : layoutRow(models[r], p).height); // fehlender Schnappschuss → nachrechnen
  }
  const prevHold = prev !== null ? prev.holdHeights : undefined;
  const nextHold = next !== null ? next.holdHeights : undefined;
  const rowIndices: number[] = [];
  for (let r = 0; r < models.length; r++) {
    const w = models[r].week;
    const byPrev = prev !== null && (w === prev.fromWeek || w === prev.toWeek);
    const byNext = next !== null && (w === next.fromWeek || w === next.toWeek);
    // a row no card moves in still changes height when a hold above its own height comes or goes
    const held = heldRowHeight(prevHold, r, heights[r]) !== heights[r] || heldRowHeight(nextHold, r, heights[r]) !== heights[r];
    if (byPrev || byNext || held) rowIndices.push(r);
  }
  const prevModels: RowModel[] = [];
  const nextModels: RowModel[] = [];
  const prevResults: RowResult[] = [];
  const rows: RowResult[] = [];
  let firstChangedRow = -1;
  for (let k = 0; k < rowIndices.length; k++) {
    const r = rowIndices[k];
    const pm = prev ? moveItemInRow(models[r], prev) : models[r];
    const nm = next ? moveItemInRow(models[r], next) : models[r];
    const pr = layoutRow(pm, p);
    const free = pm === nm ? pr : layoutRow(nm, p);
    const prevHeight = heldRowHeight(prevHold, r, pr.height);
    const nextHeight = heldRowHeight(nextHold, r, free.height);
    const nr = nextHeight === free.height ? free : { week: free.week, height: nextHeight, cells: free.cells };
    prevModels.push(pm);
    nextModels.push(nm);
    prevResults.push(pr);
    rows.push(nr);
    heights[r] = nr.height;
    if (firstChangedRow < 0 && prevHeight !== nr.height) firstChangedRow = r;
  }
  const tops = rowTops(heights);
  const deltas: CardDelta[] = [];
  const old = [0, 0, 0, 0, 0]; // x, y, Breite, Höhe, Zeile (Index in rowIndices) im Stand `prev`
  for (let k = 0; k < rowIndices.length; k++) {
    const pm = prevModels[k];
    const nm = nextModels[k];
    const pr = prevResults[k];
    const nr = rows[k];
    for (let c = 0; c < nm.cells.length; c++) {
      if (pm.cells[c] === nm.cells[c]) continue; // Zelle in beiden Ständen unberührt → gleiches Layout
      const pc = pr.cells[c];
      const nc = nr.cells[c];
      for (let i = 0; i < nc.itemIds.length; i++) {
        const id = nc.itemIds[i];
        const x = cellX[c] + nc.xs[i];
        const y = nc.ys[i];
        const w = nc.widths[i];
        const h = nc.heights[i];
        let j = -1;
        for (let q = 0; q < pc.itemIds.length; q++) {
          if (pc.itemIds[q] === id) {
            j = q;
            break;
          }
        }
        if (j >= 0) {
          old[0] = cellX[c] + pc.xs[j];
          old[1] = pc.ys[j];
          old[2] = pc.widths[j];
          old[3] = pc.heights[j];
          old[4] = k;
        } else if (!findSlot(prevResults, id, cellX, old)) {
          // in no cell before: the dragged card coming back from a delete zone (prev = removal, r12s/p05) – always a delta, so
          // its target leaves the hidden state
          old[0] = x;
          old[1] = y;
          old[2] = w;
          old[3] = h;
          old[4] = -1;
        }
        // gleicher Slot in derselben Zeile → keine Feder; ein Zeilenwechsel (gezogenes Kasterl) zählt immer
        if (x === old[0] && y === old[1] && w === old[2] && h === old[3] && old[4] === k) continue;
        deltas.push({ itemId: id, week: nr.week, rowIndex: rowIndices[k], x, y, w, h, dx: x - old[0], dy: y - old[1], dw: w - old[2], dh: h - old[3] });
      }
    }
  }
  // into the removal state: the dragged card's target is hidden (week '', row -1) where it was – its placeholder stays invisible
  // instead of standing in a gap that no longer exists (r12s/p05)
  if (next !== null && isRemovalMove(next) && findSlot(prevResults, next.itemId, cellX, old)) {
    deltas.push({ itemId: next.itemId, week: '', rowIndex: -1, x: old[0], y: old[1], w: old[2], h: old[3], dx: 0, dy: 0, dw: 0, dh: 0 });
  }
  return { rowIndices, rows, rowTops: tops, rowHeights: heights, firstChangedRow, deltas };
}

/**
 * Geometrie-Schnappschuss (boardGeometry) auf den Stand `next` eines Delta-Relayouts bringen, ohne Voll-Neubau:
 * Zellen der neu gelegten Zeilen (delta.rowIndices) entstehen aus delta.rows, Zellen der übrigen Zeilen rücken nur um
 * das Δ ihrer Zeilenoberkante, Zellen ohne Änderung bleiben referenzgleich. `g` = Schnappschuss im Stand `prev`
 * desselben Deltas (beim Lift die Ruhelage). Ergebnis gleich boardGeometry(computeBoardLayout(verschobener Bestand))
 * (Äquivalenztest in tests/unit/relayoutDelta.test.ts). midYs enthält wie dort alle Kasterl der Zelle; für
 * insertionIndex nimmt der Aufrufer das gezogene heraus (itemIds parallel zu midYs).
 */
export function patchGeometry(g: BoardGeometry, delta: RelayoutDelta): BoardGeometry {
  'worklet';
  const cells: CellTarget[] = g.cells.slice();
  const rects = g.rects.slice();
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    const r = cell.rowIndex;
    const top = r < delta.rowTops.length ? delta.rowTops[r] : cell.y;
    let k = -1;
    for (let q = 0; q < delta.rowIndices.length; q++) {
      if (delta.rowIndices[q] === r) {
        k = q;
        break;
      }
    }
    if (k >= 0) {
      const row = delta.rows[k];
      const c = row.cells[cell.columnIndex];
      const midYs: number[] = [];
      for (let j = 0; j < c.itemIds.length; j++) midYs.push(top + c.ys[j] + c.heights[j] / 2);
      const next: CellTarget = { ...cell, y: top, h: row.height, itemIds: c.itemIds.slice(), midYs };
      if (c.sections !== undefined) {
        // r12s/p13: the sections and frames of the newly laid cell (frames relative to the row: a shifted row keeps them)
        next.sections = c.sections;
        next.frameYs = c.frameYs;
        next.frameHs = c.frameHs;
        // r12fs/fs2: the area „Allgemein“ as laid out now (with the drag's band in the target cell)
        next.freeY = c.freeY;
        next.freeH = c.freeH;
      }
      cells[i] = next;
      rects[i] = { x: cell.x, y: top, w: cell.w, h: row.height };
    } else if (top !== cell.y) {
      const dy = top - cell.y;
      const midYs: number[] = [];
      for (let j = 0; j < cell.midYs.length; j++) midYs.push(cell.midYs[j] + dy);
      cells[i] = { ...cell, y: top, midYs };
      rects[i] = { x: cell.x, y: top, w: cell.w, h: cell.h };
    }
  }
  const n = delta.rowTops.length;
  const totalHeight = n > 0 ? delta.rowTops[n - 1] + delta.rowHeights[n - 1] : 0;
  return { ...g, cells, rects, rowTops: delta.rowTops, rowHeights: delta.rowHeights, totalHeight };
}
