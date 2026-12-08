// Zelle: Unterspalten-Regel und Masonry-Verteilung (Plan §5.4, Konzept §8).
// Worklet-fähig: wird vom JS-Layout und vom Worklet-Relayout gleichermaßen genutzt.
// r13-kh1 (KH1-E2): the rest height of a large layout lives here, in layoutCell – a plain cell raises each place to it, a cell with
// compartment frames never (core/layout/restHeight.ts); CellSlots.heights carries what each place shows.

export const CELL_PADDING = 8; // oben/unten/links/rechts
/**
 * r13-u8 (U8 requirement 6): room of the quiet line „2 offen aus KW 43 · holen“ above a project's stages in the current week – one
 * eyebrow line with air; at the touch taller, its button reaches 44 px through its hit slop.
 */
export const CARRY_LINE_H = 22;
export const CARRY_LINE_H_TOUCH = 32;
/**
 * Niedriges Feld „+ Element“ ganz unten in jeder Zelle, immer sichtbar (Eigentümer 2026-10-10; vorher „+“ nur bei Hover). Overruled
 * by Robin N065 (r13-u0): its place stays, its face shows only when pointed at or tapped (core/layout/addReveal.ts).
 */
export const ADD_FIELD_H = 26;
/** Fußzone unter dem letzten Kasterl mit dem Feld: Abstand + Feld (der untere Innenabstand kommt dazu); das Board nutzt sie. */
export const CELL_FOOTER_ADD = 6 + ADD_FIELD_H;
/** Trefferhöhe des Felds am Touch (Plan §7.2, Runde 11 D7): 44 px, mittig um den sichtbaren 26-px-Streifen. */
export const ADD_FIELD_HIT = 44;
/**
 * Fußzone am Touch: der Abstand zum letzten Kasterl wächst auf die halbe Mehrhöhe der Trefferfläche (9 px), damit die
 * 44-px-Fläche das Kasterl darüber nicht überdeckt; unten reicht sie in den Innenabstand der Zelle.
 */
export const CELL_FOOTER_ADD_TOUCH = (ADD_FIELD_HIT - ADD_FIELD_H) / 2 + ADD_FIELD_H;
/**
 * Cross-fade of the field into its delete zone and back (r12s/p05: „Wechsel mit Fade ≤ 160 ms“) – the same short step as the
 * corner's „Aktuelle KW“ (CURRENT_WEEK_FADE_MS); the hover fill of the zone takes the same time.
 */
export const DELETE_ZONE_FADE_MS = 140;
/** Fußzone ohne Feld (Kern-Standard; aufgezeichnete Gesten und Layout-Tests rechnen damit). */
export const CELL_FOOTER = 8;
export const SUB_GAP = 12; // zwischen Unterspalten
// Schwelle für die Unterspalten-Entscheidung. War 160 (Plan §5.4, Entscheidung 19); seit 2026-10-09 220, weil das Board
// den vollen Titel zeigt: zwei schmale Kasterl nebeneinander ergaben hohe, zerrissene Titel (Eigentümer: „schneller von
// 2 Elementen auf 1 Element nebeneinander“).
const CARD_MIN_WIDTH = 220;

/** n = min(maxSub, ⌊(Zellbreite − 16 + 12) / (220 + 12)⌋); ≤ 1 Element → 1. Grenze: 467 → 1, 468 → 2. */
export function subColumnCount(cellWidth: number, itemCount: number, maxSub: number): number {
  'worklet';
  if (itemCount <= 1) return 1;
  const n = Math.floor((cellWidth - 2 * CELL_PADDING + SUB_GAP) / (CARD_MIN_WIDTH + SUB_GAP));
  return Math.max(1, Math.min(maxSub, n));
}

/**
 * Width of one slot (card) in a cell with `subColumns` sub-columns. Layout and the board's title measurement (cardTextWidth)
 * both take it from here – a second copy of the formula let the measured width drift from the laid-out one (core:K08).
 */
export function cellSlotWidth(cellWidth: number, subColumns: number): number {
  'worklet';
  const inner = cellWidth - 2 * CELL_PADDING;
  return subColumns <= 1 ? inner : (inner - (subColumns - 1) * SUB_GAP) / subColumns;
}

// ---------------------------------------------------------------------------------------------
// Compartments („Fächer“, r12s/p13): a cell of a column with compartments is split into sections – one frame per compartment,
// in order, then the cards without one („Allgemein“, r12fs/fs2: no room at rest when empty, the drag's band while a drag targets
// the cell – SLOT_FREE_DROP_H); the „+ Element“ foot stays at the bottom for those. The cards in frames share one card area,
// indented by the label strip on the left (the frame's label sits there) and SLOT_INSET on the right. „Allgemein“ takes the
// whole width of the cell, as in a column without compartments (r12fs/fs2, Robin N056 point 5: „noch keinem fach zugeorndete
// lemente (darunter) auf ganze breite der spalte (wie die ohne fächer)“; FS-E4) – so a card moving between a frame and
// „Allgemein“ changes its width by 24 px: during a drag its gap keeps the height measured at the lift, the board measures it
// anew with the drop (Z3, as between cells of different sub-column counts). Each section stacks its cards like a cell (masonry,
// sub-columns by its own count, the plain cell's rule).
// ---------------------------------------------------------------------------------------------

/** Strip on the left of a frame for its small label (TYPE.chip); the card area of the whole cell is indented by it. */
export const SLOT_LABEL_W = 20;
/** Frame border to its cards: top, right and bottom; the card area of the whole cell ends this much earlier on the right. */
export const SLOT_INSET = 4;
/**
 * r13-u9 (VORGABE r13-u9a §1, one 4-px grid): the hollow is the cell's card column widened by 4 px on each side – this far from the
 * cell's left, right and top edge (before: CELL_PADDING 8). So cards in a frame end at the same right edge as the cards below the
 * frames and in plain cells, and the first card of a week stands 8 px below the joint in every column.
 */
export const SLOT_EDGE = 4;
/** Between two frames (r13-u9: 4, the grid's step; before 6). */
export const SLOT_GAP = 4;
/** r13-u9: between the last frame and the cards without one („Allgemein“) – the cards' own gap (DENSITY cardGap 8). */
export const SLOT_FREE_GAP = 8;
/**
 * Least height of a frame with cards, and of an empty one while a drag opens it with the mouse (requirement 3 of r12s/p13:
 * „Mindesthöhe eines leeren Fachs = Höhe des „+ Element“-Feldes“; at rest an empty frame is SLOT_EMPTY_H since r13-u9).
 */
export const SLOT_MIN_H = ADD_FIELD_H;
/**
 * r13-u9 (Robin N073 question 16, U-E13; VORGABE r13-u9a §1): an empty compartment at rest is one narrow row with its name across.
 * Only the drag's target cell opens its empty frames to the full drop height (slotOpenHeight) – since r13-k2 (K-E2) only the lift's
 * source cell, from the card's own compartment on (CellModel.openFrom, relayoutWorklet slotOpenFrom); in any other cell only the
 * frame under the pointer takes the gap and every other empty frame stays a narrow row until the pointer reaches it.
 */
export const SLOT_EMPTY_H = 20;
/**
 * Height of an empty frame the drag opens at the touch: with the gap to its neighbours a 44-px drop target (40 + 4), as the empty
 * frame was at rest before r13-u9 (38 + 6, SLOT_MIN_H_TOUCH in WeekRow).
 */
export const SLOT_OPEN_H_TOUCH = 44 - SLOT_GAP;

/** Height of an empty frame in the drag's target cell (r13-u9): 26 px with the mouse, the 44-px band at the touch. */
export function slotOpenHeight(touch: boolean): number {
  'worklet';
  return touch ? SLOT_OPEN_H_TOUCH : SLOT_MIN_H;
}
/**
 * The band „Allgemein“ (r12fs/fs2, Robin N056 point 5: „wenn fächer erstellt abstand zu + element nicht so groß“; FS-E4): at rest
 * an empty „Allgemein“ takes no room – „+ Element“ stands right below the last frame, as below the last card of a plain cell.
 * While a card is dragged, the drag's target cell (any of its sections) opens a band below its frames when „Allgemein“ is empty
 * there – the drop target „Allgemein“ must stay reachable on the way down from a compartment (P13-B1). Its height: the frame gap
 * and SLOT_FREE_DROP_H with the mouse, SLOT_FREE_DROP_H_TOUCH at the touch (an empty frame's touch height). Only the drag's
 * relayout asks for it (CellModel.freeReserve, freeBandReserve); the rest layout never does.
 */
export const SLOT_FREE_DROP_H = ADD_FIELD_H;
export const SLOT_FREE_DROP_H_TOUCH = 38;

/** Room the drag's target cell keeps below its frames for „Allgemein“ (CellModel.freeReserve): gap plus band. */
export function freeBandReserve(touch: boolean): number {
  'worklet';
  return SLOT_FREE_GAP + (touch ? SLOT_FREE_DROP_H_TOUCH : SLOT_FREE_DROP_H);
}

/**
 * Height of the folded last stage of a past project cell (r13-u8; r13-u9, VORGABE r13-u9a §1: a narrow row like an empty
 * compartment, R13-U9-B1) – at the touch a 44-px target (ADD_FIELD_HIT; its face is a button, and the web knows no hit slop).
 */
export function foldHeight(touch: boolean): number {
  'worklet';
  return touch ? ADD_FIELD_HIT : SLOT_EMPTY_H;
}

/**
 * Left edge of the card area (relative to the cell): in a compartment's frame (r13-u9: right of the hollow's edge and its label
 * strip, 24), or the whole cell (`inFrame` false).
 */
export function cardAreaLeft(inFrame: boolean): number {
  'worklet';
  return inFrame ? SLOT_EDGE + SLOT_LABEL_W : CELL_PADDING;
}

/**
 * Width of the card area in a cell of `cellWidth`: in a compartment's frame less the hollow's edges, the label strip and the
 * frame's right inset (r13-u9: it ends where the plain cell's ends); else (a plain cell, „Allgemein“ since r12fs/fs2) the cell
 * less its padding.
 */
export function cardAreaWidth(cellWidth: number, inFrame: boolean): number {
  'worklet';
  return inFrame ? cellWidth - 2 * SLOT_EDGE - SLOT_LABEL_W - SLOT_INSET : cellWidth - 2 * CELL_PADDING;
}

/** Width of one card in an area of `areaWidth` with `subColumns` sub-columns. */
function areaSlotWidth(areaWidth: number, subColumns: number): number {
  'worklet';
  return subColumns <= 1 ? areaWidth : (areaWidth - (subColumns - 1) * SUB_GAP) / subColumns;
}

/**
 * Card width the board measures a title with (cardTextWidth): the same formula the layout uses for the card's section –
 * `cellWidth` the column's width, `inFrame` the section is a compartment's frame (false: a plain cell, or „Allgemein“ below the
 * frames – full width since r12fs/fs2), `sectionCount` the cards in the card's section (the whole cell without compartments).
 * Sub-columns (P13-B2, requirement 3 „Zwei-Spalten-Modus bleibt innerhalb des Fachs“): a section takes as many as a plain cell
 * of the same column with that many cards (subColumnCount on the cell width) – only the card width comes from the narrower
 * card area. At the standard width 480 a compartment shows two sub-columns of 214 px like the plain cell (226 px); counted on
 * the 440-px card area it would have lost the two-column mode up to 492 px of column width.
 */
export function sectionSlotWidth(cellWidth: number, inFrame: boolean, sectionCount: number, maxSub: number): number {
  'worklet';
  return areaSlotWidth(cardAreaWidth(cellWidth, inFrame), subColumnCount(cellWidth, sectionCount, maxSub));
}

export interface CellSlots {
  subColumns: number;
  slotWidth: number;
  xs: number[];
  ys: number[];
  cellHeight: number; // Inhalt + Innenabstand + Fußzone
  /** Width of each card (parallel to xs); equal to slotWidth in a cell without compartments. */
  widths: number[];
  /** Compartment frames, top and height relative to the cell (empty without compartments). */
  frameYs: number[];
  frameHs: number[];
  /**
   * The area „Allgemein“ below the frames, top and height relative to the cell (r12fs/fs2): its cards, or the drag's band; height
   * 0 when it is empty at rest. Both 0 without compartments.
   */
  freeY: number;
  freeH: number;
  /**
   * r13-kh1 (KH1-E2): the height each card's place shows (parallel to xs) – in a plain cell at least the rest height (`restH` of
   * layoutCell), in a cell with compartment frames the cards' own heights.
   */
  heights: number[];
}

/**
 * Masonry of the cards `from` … `from + count − 1` in a section's card area (a compartment's frame, `inFrame`, or the whole cell)
 * from `top` down: writes their x, y and width into xs/ys/ws at those indices; returns the height used (0 for no card) in out[0]
 * and the sub-columns in out[1]. The sub-columns follow the plain cell's rule on `cellWidth` (P13-B2); the card width is
 * sectionSlotWidth's – the one function the board measures a title with (r14-na, R14-L1: no second composition of the formula).
 */
function stackSection(heights: readonly number[], from: number, count: number, inFrame: boolean, cellWidth: number, top: number, maxSub: number, cardGap: number, xs: number[], ys: number[], ws: number[], out: number[]): void {
  'worklet';
  const left = cardAreaLeft(inFrame);
  const n = subColumnCount(cellWidth, count, maxSub);
  const w = sectionSlotWidth(cellWidth, inFrame, count, maxSub);
  const colHeights: number[] = [];
  for (let i = 0; i < n; i++) colHeights.push(0);
  for (let i = from; i < from + count; i++) {
    let best = 0;
    for (let c = 1; c < n; c++) if (colHeights[c] < colHeights[best]) best = c;
    const y = top + colHeights[best] + (colHeights[best] > 0 ? cardGap : 0);
    xs[i] = left + best * (w + SUB_GAP);
    ys[i] = y;
    ws[i] = w;
    colHeights[best] = y - top + heights[i];
  }
  let maxCol = 0;
  for (let c = 0; c < n; c++) if (colHeights[c] > maxCol) maxCol = colHeights[c];
  out[0] = maxCol;
  out[1] = n;
}

/**
 * Cell with compartments: `sections` = cards per section (compartments in order, then the cards without one; heights in that
 * order), `minHeights` = least height of each frame with cards (the board's label length; missing → SLOT_MIN_H). Frames start at
 * SLOT_EDGE (r13-u9; before CELL_PADDING), SLOT_GAP apart; a frame holds its cards SLOT_INSET inside, in the card area right of the
 * label strip; below the last frame (SLOT_FREE_GAP) the cards without a compartment („Allgemein“) over the whole width of the cell
 * (r12fs/fs2, as a plain cell), then the inner padding and the foot. An empty „Allgemein“ takes no room at rest (r12fs/fs2): the
 * foot follows the last frame directly. `reserve` (the drag's band, freeBandReserve) = least room below the last frame, gap
 * included.
 * r13-u9: an empty frame is SLOT_EMPTY_H at rest; from `openFrom` on (≥ 0: the drag's target cell, CellModel.openFrom) it is
 * `openH`. `foldH` (> 0): the folded last stage of a past project cell (r13-u8) – that height, opened like an empty frame.
 * r13-k2 (K-E2): `holds` – extra height per section while a drag holds it (CellModel.holds): a frame that much taller, its cards
 * where they stand; the last entry adds to the room of „Allgemein“. Absent = none.
 */
function layoutSectionedCell(
  heights: number[],
  cellWidth: number,
  maxSub: number,
  cardGap: number,
  footer: number,
  sections: readonly number[],
  minHeights: readonly number[] | undefined,
  reserve: number,
  lead: number,
  openFrom: number,
  openH: number,
  foldH: number,
  holds: readonly number[] | undefined,
): CellSlots {
  'worklet';
  const freeWidth = cardAreaWidth(cellWidth, false);
  const xs: number[] = [];
  const ys: number[] = [];
  const ws: number[] = [];
  for (let i = 0; i < heights.length; i++) {
    xs.push(0);
    ys.push(0);
    ws.push(0);
  }
  const frameYs: number[] = [];
  const frameHs: number[] = [];
  const out = [0, 1];
  const slotCount = sections.length - 1;
  // r13-u8: a line above the frames (a project's „holen“, U8 requirement 6) – the frames start below it
  let y = SLOT_EDGE + lead;
  let from = 0;
  for (let s = 0; s < slotCount; s++) {
    const count = sections[s];
    stackSection(heights, from, count, true, cellWidth, y + SLOT_INSET, maxSub, cardGap, xs, ys, ws, out);
    const least = minHeights !== undefined && s < minHeights.length && minHeights[s] > SLOT_MIN_H ? minHeights[s] : SLOT_MIN_H;
    // r13-u9: an empty frame is a narrow row (the folded „Done“ its own height) – open (full drop height) only in the drag's
    // target cell, from openFrom on
    const opened = openFrom >= 0 && s >= openFrom;
    const rest = foldH > 0 && s === slotCount - 1 ? foldH : SLOT_EMPTY_H;
    let h: number;
    if (count > 0) h = out[0] + 2 * SLOT_INSET > least ? out[0] + 2 * SLOT_INSET : least;
    else h = opened && openH > rest ? openH : rest;
    // r13-k2: the room a drag holds in this frame (K-E2)
    if (holds !== undefined && s < holds.length && holds[s] > 0) h += holds[s];
    frameYs.push(y);
    frameHs.push(h);
    y += h + SLOT_GAP;
    from += count;
  }
  // „Allgemein“: the whole width of the cell, sub-columns as in a plain cell (r12fs/fs2), SLOT_FREE_GAP below the last frame
  const lastBottom = y - SLOT_GAP;
  const freeY = lastBottom + SLOT_FREE_GAP;
  const free = sections[slotCount];
  stackSection(heights, from, free, false, cellWidth, freeY, maxSub, cardGap, xs, ys, ws, out);
  // below the last frame: nothing for an empty „Allgemein“ at rest, else the gap and its cards – at least the drag's band
  const used = free > 0 ? SLOT_FREE_GAP + out[0] : 0;
  const held = holds !== undefined && slotCount < holds.length && holds[slotCount] > 0 ? holds[slotCount] : 0;
  const room = (used > reserve ? used : reserve) + held;
  const freeH = room > SLOT_FREE_GAP ? room - SLOT_FREE_GAP : 0;
  // r13-kh1 (KH1-E2): a cell with frames keeps the cards' own heights (no rest height)
  return { subColumns: out[1], slotWidth: areaSlotWidth(freeWidth, out[1]), xs, ys, widths: ws, cellHeight: lastBottom + room + CELL_PADDING + footer, frameYs, frameHs, freeY, freeH, heights };
}

/**
 * Masonry: jedes Kasterl in Reihenfolge in die niedrigste Unterspalte, Gleichstand links. With `sections` (r12s/p13: cards per
 * section, compartments then without one; at least two entries) the cell is split into compartment frames – see
 * layoutSectionedCell; without, the cell is as before. `freeReserve` (r12fs/fs2): the drag's band „Allgemein“ (only with
 * compartments; 0 = none). r13-u9: `openFrom` (≥ 0) and `openH` – the drag's target cell opens its empty frames from that one on;
 * `foldH` – the folded last stage's height (0 = none; layoutSectionedCell). r13-k2: `holds` – the room a drag holds per section.
 * r13-kh1 (KH1-E2): `restH` – the rest height of a large layout (core/layout/restHeight; 0 = none): in a plain cell every place is
 * at least that tall (CellSlots.heights), the rest layout, the drag's gap and landing place alike; a cell with frames ignores it.
 * `footer` (default CELL_FOOTER) and `openH` (default SLOT_MIN_H) are read in the body (L-01, r14-gf1): a module value as a
 * parameter default is no part of a worklet's closure, natively a ReferenceError on the UI thread.
 */
export function layoutCell(
  heights: number[],
  cellWidth: number,
  maxSub: number,
  cardGap: number,
  footerOrDefault?: number,
  sections?: readonly number[],
  minHeights?: readonly number[],
  freeReserve = 0,
  lead = 0,
  openFrom = -1,
  openHOrDefault?: number,
  foldH = 0,
  holds?: readonly number[],
  restH = 0,
): CellSlots {
  'worklet';
  const footer = footerOrDefault ?? CELL_FOOTER;
  const openH = openHOrDefault ?? SLOT_MIN_H;
  if (sections !== undefined && sections.length > 1) return layoutSectionedCell(heights, cellWidth, maxSub, cardGap, footer, sections, minHeights, freeReserve, lead, openFrom, openH, foldH, holds);
  const n = subColumnCount(cellWidth, heights.length, maxSub);
  // r14-na (R14-L1): the width the board measures each title with (sectionSlotWidth, one function for layout and measurement)
  const slotWidth = sectionSlotWidth(cellWidth, false, heights.length, maxSub);
  const colHeights: number[] = [];
  for (let i = 0; i < n; i++) colHeights.push(0);
  const xs: number[] = [];
  const ys: number[] = [];
  // r13-kh1 (KH1-E2): each place at least the rest height (restHeight shownHeight, inlined: one comparison per card)
  const shown: number[] = [];
  for (let i = 0; i < heights.length; i++) {
    let best = 0;
    for (let c = 1; c < n; c++) {
      if (colHeights[c] < colHeights[best]) best = c;
    }
    const h = heights[i] < restH ? restH : heights[i];
    const y = CELL_PADDING + colHeights[best] + (colHeights[best] > 0 ? cardGap : 0);
    xs.push(CELL_PADDING + best * (slotWidth + SUB_GAP));
    ys.push(y);
    shown.push(h);
    colHeights[best] = y - CELL_PADDING + h;
  }
  let maxCol = 0;
  for (let c = 0; c < n; c++) if (colHeights[c] > maxCol) maxCol = colHeights[c];
  const widths: number[] = [];
  for (let i = 0; i < heights.length; i++) widths.push(slotWidth);
  return { subColumns: n, slotWidth, xs, ys, cellHeight: maxCol + 2 * CELL_PADDING + footer, widths, frameYs: [], frameHs: [], freeY: 0, freeH: 0, heights: shown };
}
