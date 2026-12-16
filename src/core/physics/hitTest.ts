// Hit-Test mit Hysterese (Plan §5.6): Eintritt = Mittelpunkt im Rechteck; Austritt erst, wenn der Mittelpunkt
// das um `hysteresis` vergrößerte Rechteck verlässt. Zittern ±3 px an einer Grenze erzeugt keinen Wechsel.
//
// Delete zones (r12s/p05, N038 point 2): while a card is dragged, a cell's „+ Element“ field is a delete zone. It is a
// small target (26 px, at touch 44 px), so the POINTER decides – where the hand aims – not the ghost's centre, which may lie half
// a card away from the grip; and a zone under the pointer wins over the cell under the ghost (boardDropTarget). The zone's
// rectangle comes from the layout (deleteZoneRect), the same place the board draws the field.
// One zone, at the hand (r12fs/fs2, N056 point 4
// FS-E2): only the field of the ARMED cell is a zone – the cell under the pointer (armedDeleteCell: the current
// one is kept while the pointer is in it or on its zone, with hysteresis; outside every cell it stays). At the lift that is the
// source cell. Only its zone is hit, drawn or at its lift place; the work per frame is one zone, not every cell's. The cell the
// card goes into is still the one under the ghost's centre: at a row's edge „Löschen“ (at the hand) and the gap (the landing)
// may stand in two cells – on purpose (W2). Order (W2): the armed zone's drawn strip under the pointer > a compartment band under
// the pointer > its lift place > the cell under the ghost's centre (boardDropSpot; since r14-gl8 the touch area above the strip
// is no zone any more, rule (b) below).
// A zone also stays a target where it stood when the card was lifted (P05-B1): on the way there the ghost leads the pointer into
// a cell, its gap makes the row taller and every zone of the row moves down – the hand, aiming at the „Löschen“ it saw at the
// lift, would land in that gap. So the pointer on a zone's lift place counts as that zone (ZONE_AT_LIFT), and the board then
// puts every row back to its lift height: the zone returns under the pointer. A zone drawn under the pointer wins over a lift
// place (ZONE_HERE): what the user sees there now is what the release does.
// But a lift place never overrides what its own cell draws there now (P05-B4): in a row's tallest cell the zone sits right under
// the last card, and the slot that opens at the end of that list covers exactly the zone's lift place – there the slot is the end
// of the list, as before the delete zones. So a lift place counts only below the cell's drawn cards – with the dragged card's
// slot in that cell: below the middle of the slot it has at the end of the list (the slot keeps its upper half, as a neighbour
// keeps its half in the insertion index) – and not at all when less than half of it is left (liftPlaceFloor). Only while the
// card is in a cell: over a zone the board shows the zones where they are drawn, and leaving one lands on what is drawn.
// Dropping by place, not by time (r14-gl8, GPV1, V1172; N038): a card let go over a cell lands
// there; only the card drawn onto the strip „Löschen“ is deleted. Before, the zone's touch area (44 px around the 26-px strip) and
// the hysteresis reached into the gap above the strip, and in an empty week the strip lies in the middle of the row – a card let
// go there was deleted, also after a natural pause. Now (zoneStripHit, boardDropTarget):
// (a) an empty cell's field counts only once the card's slot is open in that cell, and only below it (the landing place opens
//     first: in an empty week the strip lies in the slot's way) – and below the row as it stood at the lift once the slot made it
//     taller (what the hand saw as the week stays the week); held (the gap closed over the zone) below that old bottom; no lift
//     place;
// (b) the drawn strip counts, never above its top: no touch area and no hysteresis up into the slot (below and at its sides the
//     touch area and the hysteresis stay);
// (c) aimed straight at the field of a filled cell it deletes as before – drawn, or at its lift place (P05-B1, P05-B4), now with
//     the same strip-shaped hit area.

import type { Id } from '../domain/types';
import { ADD_FIELD_H, SLOT_FREE_GAP } from '../layout/cellColumns';
import { deleteZoneRect } from '../layout/geometry';
import { insertionIndex } from './insertionIndex';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function pointInRect(px: number, py: number, r: Rect, grow: number): boolean {
  'worklet';
  return px >= r.x - grow && px <= r.x + r.w + grow && py >= r.y - grow && py <= r.y + r.h + grow;
}

/** Liefert den Index des Zielrechtecks oder -1. `current` ist der bisherige Index (oder -1). */
export function hitTest(px: number, py: number, rects: readonly Rect[], current: number, hysteresis: number): number {
  'worklet';
  if (current >= 0 && current < rects.length && pointInRect(px, py, rects[current], hysteresis)) {
    return current;
  }
  for (let i = 0; i < rects.length; i++) {
    if (pointInRect(px, py, rects[i], 0)) return i;
  }
  return -1;
}

/**
 * true when the point (content coordinates) is on the delete zone of the cell with rectangle `cell` (BoardGeometry.rects).
 * `inside` = it was on it before: then it is left only `hysteresis` px outside; entered exactly at its edge. `zoneHitH` = hit
 * height of the field (deleteZoneRect).
 */
export function zoneHit(px: number, py: number, cell: Rect, inside: boolean, hysteresis: number, zoneHitH: number): boolean {
  'worklet';
  return pointInRect(px, py, deleteZoneRect(cell, zoneHitH), inside ? hysteresis : 0);
}

/**
 * The armed cell of a board drag (r12fs/fs2, V286): the one cell whose „+ Element“ field shows „Löschen“ – the cell under the
 * pointer (content coordinates). The current one (`current`, -1 = none) is checked first (W13) and kept while the pointer is in
 * its rectangle or on its zone, both grown by `hysteresis` (at the touch the zone's hit area reaches 1 px below its cell; without
 * the zone the „Löschen“ would go away right at its lower edge); else the cell under the pointer; outside every cell (the KW
 * column, the gap between columns, the head, a pointer under the frozen KW pane: NaN) the current one stays – no flicker.
 */
export function armedDeleteCell(px: number, py: number, cells: readonly Rect[], current: number, hysteresis: number, zoneHitH: number): number {
  'worklet';
  if (current >= 0 && current < cells.length) {
    const c = cells[current];
    if (pointInRect(px, py, c, hysteresis) || zoneHit(px, py, c, true, hysteresis, zoneHitH)) return current;
  }
  for (let i = 0; i < cells.length; i++) if (pointInRect(px, py, cells[i], 0)) return i;
  return current;
}

/**
 * r14-gl8 (GPV1): the least band (px) at the bottom of an empty cell's strip that counts while its row stands taller than at the
 * lift (boardDropTarget rule (a)) – a fully empty week grows by at least 16 px when the card's slot opens in it (compact, mouse),
 * so there the line is the row's old bottom; only where it grows by less does this band stay a target.
 */
export const GROWN_STRIP_MIN_BAND = 8;

/**
 * r14-gl8 (GPV1): is the point (content coordinates) on the board zone of the cell with rectangle `cell` – its drawn strip
 * (ADD_FIELD_H)? Never above the strip's top, nor above `line` (an empty cell's row grown since the lift: its old bottom); below
 * the strip the touch area reaches (zoneHitH − ADD_FIELD_H) / 2 further (the finger covers its lower edge); `inside` (it was on it
 * before) grows it by `hysteresis` to the sides and downwards only – never up into the slot above.
 */
export function zoneStripHit(px: number, py: number, cell: Rect, inside: boolean, hysteresis: number, zoneHitH: number, line = -Infinity): boolean {
  'worklet';
  const z = deleteZoneRect(cell, ADD_FIELD_H);
  const grow = inside ? hysteresis : 0;
  const below = zoneHitH > ADD_FIELD_H ? (zoneHitH - ADD_FIELD_H) / 2 : 0;
  return px >= z.x - grow && px <= z.x + z.w + grow && py >= Math.max(z.y, line) && py <= z.y + z.h + below + grow;
}

/** r14-gl8: a cell that draws nothing but the dragged card's slot – no other card, no compartment frame. */
export function emptyCell(cell: DrawnCell, activeId: Id): boolean {
  'worklet';
  if (cell.frameYs !== undefined && cell.frameYs.length > 0) return false;
  const ids = cell.itemIds;
  for (let i = 0; i < ids.length; i++) if (ids[i] !== activeId) return false;
  return true;
}

/**
 * r14-gl8, rule (a): the bottom of the dragged card's slot in an empty cell (content coordinates); Infinity when the slot is not
 * open in that cell (its list does not hold the card, or the card has no slot: the gap closed over a zone).
 */
export function emptySlotBottom(cell: DrawnCell, targets: Readonly<Record<Id, SlotLike>>, activeId: Id): number {
  'worklet';
  const t = targets[activeId];
  const ids = cell.itemIds;
  if (t === undefined || ids.length === 0 || ids[0] !== activeId) return Infinity;
  return cell.y + t.y + t.h;
}

/**
 * r14-gl8, rule (a): the line in an empty cell below which its strip counts – the cell's bottom as it stood at the lift
 * (`liftH`, measured from its top now) when the slot made it taller, at most GROWN_STRIP_MIN_BAND px above the strip's bottom;
 * -Infinity when it is not taller (the strip stands where it stood).
 */
export function grownStripLine(cell: Rect, liftH: number): number {
  'worklet';
  if (!(cell.h > liftH)) return -Infinity;
  const z = deleteZoneRect(cell, ADD_FIELD_H);
  return Math.min(cell.y + liftH, z.y + z.h - GROWN_STRIP_MIN_BAND);
}

/** The zone was hit where it is drawn now (the rows keep their heights on entry). */
export const ZONE_HERE = 0;
/** The zone was hit at its place at the lift (the rows go back to their lift heights on entry – the zone returns there). */
export const ZONE_AT_LIFT = 1;

/** Drop target of a board drag: a delete zone or a cell, never both. */
interface BoardDropTarget {
  /** Cell whose delete zone is under the pointer; -1 = none. */
  zone: number;
  /** With a zone: ZONE_HERE or ZONE_AT_LIFT (which rows the board holds on entry); ZONE_HERE without one. */
  anchor: number;
  /** Cell under the ghost's centre; -1 when a zone is hit or nothing is. */
  cell: number;
}

/** A cell of the current board geometry as the drop target reads it: its rectangle and its items now (BoardGeometry.cells). */
interface DrawnCell extends Rect {
  itemIds: readonly Id[];
  /** r12s/p13: cards per section (compartments in order, then without one; itemIds in that order); absent without compartments. */
  sections?: readonly number[];
  /** Compartment frames relative to the cell's top; absent without compartments. */
  frameYs?: readonly number[];
  frameHs?: readonly number[];
  /** r12fs/fs2: the area „Allgemein“ below the frames relative to the cell's top (its cards or the drag's band; 0 high when empty). */
  freeY?: number;
  freeH?: number;
  /** r13-u8: the frames are the stages of a project – no „Allgemein“ (no band, no section after the frames as a target). */
  stages?: boolean;
}

/** A card's slot as the board holds it during a drag (y relative to its row's top, as CardTarget/SlotTarget). */
interface SlotLike {
  y: number;
  h: number;
}

/**
 * P05-B4: the y (content coordinates) below which the lift place of `cell`'s zone may count – the lowest bottom the cell draws
 * now, and when the dragged card's slot (`activeId`) is in it, less half that card: the middle of the slot the card has at the
 * end of the list (the slot keeps its upper half, wherever in the list it stands now – the decision does not hang on the
 * insertion index of the moment). Without the slot: below its cards. -Infinity for a cell that draws nothing. `targets` = the
 * cards' slots now. A cell with compartments draws at least down to the end of the area „Allgemein“ below its frames (P13-B1,
 * below).
 */
export function liftPlaceFloor(cell: DrawnCell, targets: Readonly<Record<Id, SlotLike>>, activeId: Id): number {
  'worklet';
  let bottom = -Infinity;
  let half = 0;
  const ids = cell.itemIds;
  // r12s/p13 (P13-B1): a cell with compartments draws down to the end of the area below its frames – its cards without one, or
  // the band a drag opens there (r12fs/fs2: freeY/freeH of the geometry; nothing below the frames at rest when it is empty) –
  // and all of that area is the target „Allgemein“ (a target of its own, not the end of a list: the dragged card's slot there
  // counts whole, no half-card rule). Before, only the cards counted: in a row's tallest cell, a card that had been in one of its
  // frames grew the cell, the zone's lift place lay over the room below the frames, and „ohne Fach“ was out of reach on the way
  // down from a compartment (1 px at the mouse, none at the touch).
  const fys = cell.frameYs;
  const fhs = cell.frameHs;
  const sectioned = cell.sections !== undefined && fys !== undefined && fhs !== undefined && fys.length > 0;
  if (sectioned) {
    const last = fys.length - 1;
    bottom = cell.y + (cell.freeY !== undefined && cell.freeH !== undefined ? cell.freeY + cell.freeH : fys[last] + fhs[last] + SLOT_FREE_GAP);
  }
  for (let i = 0; i < ids.length; i++) {
    const t = targets[ids[i]];
    if (t === undefined) continue;
    const y = cell.y + t.y + t.h;
    if (y > bottom) bottom = y;
    if (ids[i] === activeId && !sectioned) half = t.h / 2;
  }
  return bottom - half;
}

/**
 * The board's drop target (r12s/p05, requirement 2
 *): a delete zone under the pointer (px, py) wins – first one drawn there now (`cells`, the current geometry; the
 * current zone is kept until `hysteresis` px outside), then a zone's place at the lift (`liftCells`, the cell rectangles when
 * the card was lifted, parallel to `cells`; P05-B1) – but only below its own cell's list (its cards, the upper half of the card's
 * slot at the end of the list) and only while at least half of that place is left (liftPlaceFloor, P05-B4; `targets` = the
 * cards' slots now, `activeId` = the dragged card).
 * `liftCells` null = no lift places (the card is over a zone: the board shows the zones where they are drawn). Only without a
 * zone does the ghost's centre (cx, cy) pick a cell, as before. All in content coordinates; `currentZone`/`currentCell` are
 * the targets so far. `zones` false (P05-B5): the pointer stands in an auto-scroll band that moves the board under it
 * (scrollsUnderPointer) – no zone counts there, only the cell.
 * r12fs/fs2 (V286): only the zone of the `armed` cell counts (armedDeleteCell; -1 = none, e.g. while Shift takes documents) –
 * drawn there now or at its lift place.
 * r14-gl8 (GPV1): by place, rules (a) to (c) in the head of this file – a zone's hit area is its drawn strip (zoneStripHit; the
 * touch area `zoneHitH` only below it), an empty cell's only under the card's slot (emptySlotBottom) and below its row's old
 * bottom (grownStripLine), never at a lift place. `restCells` = the cells' rectangles at the lift for that line, also while the
 * lift places are off (the card over a zone: `liftCells` null); absent = `liftCells`.
 */
export function boardDropTarget(
  px: number,
  py: number,
  cx: number,
  cy: number,
  cells: readonly DrawnCell[],
  liftCells: readonly Rect[] | null,
  armed: number,
  currentZone: number,
  currentCell: number,
  hysteresis: number,
  zoneHitH: number,
  targets: Readonly<Record<Id, SlotLike>>,
  activeId: Id,
  zones = true,
  restCells: readonly Rect[] | null = liftCells,
): BoardDropTarget {
  'worklet';
  if (!zones || armed < 0 || armed >= cells.length) return { zone: -1, anchor: ZONE_HERE, cell: hitTest(cx, cy, cells, currentCell, hysteresis) };
  const c = cells[armed];
  const inside = currentZone === armed;
  if (emptyCell(c, activeId)) {
    // (a) the landing place opens first: the field counts only once the card's slot is open in this cell, below it and below the
    // row's old bottom once that slot made it taller; held (the gap closed over the zone, the rows at their heights) below that
    // old bottom
    const slot = emptySlotBottom(c, targets, activeId);
    const grown = restCells !== null && armed < restCells.length ? grownStripLine(c, restCells[armed].h) : -Infinity;
    const line = slot === Infinity ? (inside ? grown : Infinity) : Math.max(slot, grown);
    if (zoneStripHit(px, py, c, inside, hysteresis, zoneHitH, line)) return { zone: armed, anchor: ZONE_HERE, cell: -1 };
    return { zone: -1, anchor: ZONE_HERE, cell: hitTest(cx, cy, cells, currentCell, hysteresis) };
  }
  // (b) the drawn strip, never above its top; (c) its lift place where the cell draws nothing now (P05-B1, P05-B4)
  if (zoneStripHit(px, py, c, inside, hysteresis, zoneHitH)) return { zone: armed, anchor: ZONE_HERE, cell: -1 };
  if (liftCells !== null && armed < liftCells.length && zoneStripHit(px, py, liftCells[armed], false, 0, zoneHitH)) {
    const z = deleteZoneRect(liftCells[armed], ADD_FIELD_H);
    const floor = liftPlaceFloor(c, targets, activeId);
    if (py >= floor && floor <= z.y + z.h / 2) return { zone: armed, anchor: ZONE_AT_LIFT, cell: -1 };
  }
  return { zone: -1, anchor: ZONE_HERE, cell: hitTest(cx, cy, cells, currentCell, hysteresis) };
}

/**
 * Over a delete zone the ghost floats just above it (P05-B2): shrunk to `hoverScale` around the grip (which stays under the
 * pointer) it would still cover the zone's bin and „Löschen“, so it rises until its bottom edge lies `gap` px above the zone's
 * top. Returns that vertical offset (≤ 0; 0 when the shrunk ghost already ends above the zone, e.g. gripped at its bottom).
 * `pointerY`, `zoneTop` in the same (screen) coordinates; `ghostH`/`grabY` are the ghost's height and the grip's offset from its
 * top at scale 1; `liftScale` is the lift's extra scale (GESTURE.liftScale).
 */
export function deleteHoverLift(pointerY: number, zoneTop: number, ghostH: number, grabY: number, hoverScale: number, liftScale: number, gap: number): number {
  'worklet';
  const s = hoverScale * liftScale;
  // the grip stays at pointerY; scaled around it, the ghost's bottom lies (ghostH − grabY)·s below it
  const bottom = pointerY + (ghostH - grabY) * s;
  const dy = zoneTop - gap - bottom;
  return dy < 0 ? dy : 0;
}

/**
 * Over the phone's „Löschen“ bar the ghost shrinks towards the point it is held at (P05-B2) – near the right edge of a full-width
 * card (the mobile web's grip until r14-ks) its left part reached past the screen's left edge (P05-B7: 19 px cut with the finger in
 * the middle, 43 % of the card with it at 109 px, the title read „op-Konzept“); held near its left edge (r14-ks: the body, no grip)
 * its right part reaches past the right one. Returns the sideways offset (px; positive to the right, negative to the left) that
 * keeps the shrunk ghost's edges at least `minLeft` and at most `maxRight` – a ghost wider than the room keeps the edge it was
 * pushed from (never past the other). Computed once on entering, like deleteHoverLift; `pointerX`, `minLeft`, `maxRight` in screen
 * coordinates, `ghostW`/`grabX` at scale 1.
 */
export function deleteHoverShiftX(pointerX: number, ghostW: number, grabX: number, hoverScale: number, liftScale: number, minLeft: number, maxRight: number): number {
  'worklet';
  const s = hoverScale * liftScale;
  // the held point stays at pointerX; scaled around it, the ghost spans pointerX − grabX·s … pointerX + (ghostW − grabX)·s
  const left = pointerX - grabX * s;
  const right = pointerX + (ghostW - grabX) * s;
  if (left < minLeft) return Math.max(0, Math.min(minLeft - left, maxRight - right));
  if (right > maxRight) return Math.min(0, Math.max(maxRight - right, minLeft - left));
  return 0;
}

/**
 * A fixed delete zone (r12s/p05, phone board: the „Löschen“ bar that replaces the „+“ button while a card is lifted): true while
 * the point (screen coordinates) is on `zone`. `inside` = it was on it before: then it stays until `hysteresis` px outside;
 * entered exactly at its edge. Nothing moves the bar during a drag, so it needs no lift place.
 */
export function fixedZoneHit(px: number, py: number, zone: Rect, inside: boolean, hysteresis: number): boolean {
  'worklet';
  return zone.w > 0 && zone.h > 0 && pointInRect(px, py, zone, inside ? hysteresis : 0);
}

export const HYSTERESIS_PX = 8;
export const INSERT_DEADZONE_PX = 4;

// ---------------------------------------------------------------------------------------------
// Compartments (r12s/p13 requirement 5: „Fächer sind Drop-Ziele (Kern: Treffer je Fach-Rechteck, Einfügeindex im Fach;
// Vorrang Löschfläche > Fach > Zelle)“). A frame is a small target (an empty one is 26 px, like the delete zone), so – like the
// delete zone – the POINTER decides whether the card goes into a compartment, not the ghost's centre that leads it by the grip.
// Each compartment owns a band of its cell: its frame and half of the gap to each neighbour, the first one from the cell's top,
// the last one to half the gap below it; the rest of the cell (the cards without a compartment – „Allgemein“, during a drag at
// least the band its target cell opens, r12fs/fs2 – and the foot) is the cell itself. Order: the armed zone's drawn strip under
// the pointer > the compartment band under the pointer > the rest of that zone (touch area, lift place; boardDropSpot) > the cell
// under the ghost's centre, there below the compartments. The insertion index inside a section comes from
// the ghost's centre and the middles of that section's cards, as in a cell (insertionIndex).
// ---------------------------------------------------------------------------------------------

/** A cell as the compartment hit reads it (BoardGeometry.cells): drawn rectangle, cards, their middles, sections, frames. */
interface SectionCell extends DrawnCell {
  midYs: readonly number[];
}

/** Number of compartments of a cell (0 without). */
function slotCountOf(cell: SectionCell): number {
  'worklet';
  return cell.sections !== undefined && cell.frameYs !== undefined && cell.frameHs !== undefined ? cell.frameYs.length : 0;
}

/** Section of a cell's cards without a compartment (= the number of compartments; 0 in a cell without compartments). */
export function freeSectionOf(cell: SectionCell): number {
  'worklet';
  return slotCountOf(cell);
}

/** Band of compartment `s` in content coordinates: out[0] = top, out[1] = bottom (exclusive). */
export function slotBand(cell: SectionCell, s: number, out: number[]): void {
  'worklet';
  const ys = cell.frameYs as readonly number[];
  const hs = cell.frameHs as readonly number[];
  const last = ys.length - 1;
  out[0] = s === 0 ? cell.y : cell.y + (ys[s - 1] + hs[s - 1] + ys[s]) / 2;
  // the last frame's band ends in the middle of the gap to „Allgemein“ (r13-u9: SLOT_FREE_GAP)
  out[1] = s === last ? cell.y + ys[s] + hs[s] + SLOT_FREE_GAP / 2 : cell.y + (ys[s] + hs[s] + ys[s + 1]) / 2;
}

/** A compartment under the pointer: its cell and section; both -1 = none. */
interface SlotHit {
  cell: number;
  section: number;
}

/**
 * The stages [out[0], out[1]] a card may enter in a project cell (r13-u8, U8 requirement 4; R13-U8-B4) by its `lock` – the values
 * of core/domain/stages stageLockOf and stageRange: 0 every stage; 1 all but the last (an appointment, an open routine card with
 * points); 2 only the last (a done routine card with points). false for any other cell (the section after the frames is its own).
 */
function stageBounds(cell: SectionCell, lock: number, out: number[]): boolean {
  'worklet';
  if (cell.stages !== true) return false;
  const n = slotCountOf(cell);
  out[0] = lock === 2 ? n - 1 : 0;
  out[1] = lock === 1 && n > 1 ? n - 2 : n - 1;
  return true;
}

/**
 * The compartment band under the pointer (content coordinates), or none. The current one (`currentCell`/`currentSection`) is
 * kept until the pointer is `hysteresis` px outside its band (the cell's width grown alike); a new one is entered at its edge.
 * r13-u8: in a project cell a card that may not enter the last stage (`lock` 1) takes the last but one over the last's band – the
 * stage it can land in, never the delete zone's touch area beside it; one that may not leave it (`lock` 2) takes the last over
 * every band (stageBounds).
 */
export function slotHit(px: number, py: number, cells: readonly SectionCell[], currentCell: number, currentSection: number, hysteresis: number, lock = 0): SlotHit {
  'worklet';
  const band = [0, 0];
  const range = [0, 0];
  // the current band holds only while the card may stand there (a lift from a stage it may not enter again: B4)
  if (
    currentCell >= 0 &&
    currentCell < cells.length &&
    currentSection >= 0 &&
    currentSection < slotCountOf(cells[currentCell]) &&
    (!stageBounds(cells[currentCell], lock, range) || (currentSection >= range[0] && currentSection <= range[1]))
  ) {
    const c = cells[currentCell];
    slotBand(c, currentSection, band);
    if (px >= c.x - hysteresis && px <= c.x + c.w + hysteresis && py >= band[0] - hysteresis && py < band[1] + hysteresis) return { cell: currentCell, section: currentSection };
  }
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    const n = slotCountOf(c);
    if (n === 0 || px < c.x || px > c.x + c.w || py < c.y || py > c.y + c.h) continue;
    const staged = stageBounds(c, lock, range);
    for (let s = 0; s < n; s++) {
      slotBand(c, s, band);
      if (py >= band[0] && py < band[1]) return { cell: i, section: staged ? Math.max(range[0], Math.min(range[1], s)) : s };
    }
  }
  return { cell: -1, section: -1 };
}

/**
 * The section of a cell under the ghost's centre `cy` when no band is under the pointer (r13-u8): a plain cell with compartments
 * takes „Allgemein“ (the section after the frames); a project cell has none – the stage whose band holds `cy` among those the card
 * may enter (`lock`, stageBounds), below the frames the last of them.
 */
export function restSectionOf(cell: SectionCell, cy: number, lock = 0): number {
  'worklet';
  const range = [0, 0];
  if (!stageBounds(cell, lock, range)) return freeSectionOf(cell);
  const band = [0, 0];
  for (let s = range[0]; s < range[1]; s++) {
    slotBand(cell, s, band);
    if (cy < band[1]) return s;
  }
  return range[1];
}

/** Middles of section `section`'s cards in `cell` without the dragged card (`excludeId`) – input of insertionIndex. */
export function sectionMidYs(cell: SectionCell, section: number, excludeId: Id): number[] {
  'worklet';
  const out: number[] = [];
  const secs = cell.sections;
  if (secs === undefined) {
    for (let i = 0; i < cell.itemIds.length; i++) if (cell.itemIds[i] !== excludeId) out.push(cell.midYs[i]);
    return out;
  }
  let start = 0;
  for (let s = 0; s < section && s < secs.length; s++) start += secs[s];
  const end = section < secs.length ? start + secs[section] : start;
  for (let i = start; i < end && i < cell.itemIds.length; i++) if (cell.itemIds[i] !== excludeId) out.push(cell.midYs[i]);
  return out;
}

/**
 * The place a board card was lifted from (r14-na, R14-L2): its cell (index in the geometry's cells), section and insertion index
 * there (without the card – the cards before it), and its rectangle at the lift in content coordinates. `cell` −1 = none.
 */
export interface StartPlace {
  cell: number;
  section: number;
  index: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** No start place (no drag, or a lift whose card has no target). */
export const NO_START_PLACE: StartPlace = { cell: -1, section: -1, index: -1, x: 0, y: 0, w: 0, h: 0 };

/**
 * R14-L2 (r14-na; N222): is the ghost's centre (cx, cy) back over the card's own
 * place? The insertion rule compares it with the neighbours' middles as they stand NOW – after a target change they have moved
 * with the gap: dragged past the next card and back, that card stands in the card's own place, its middle exactly at the card's
 * start centre (same height: the dead zone keeps the swap) or above it (a lower card: the rule itself keeps it). Over its own
 * place a card belongs there – checked before the dead zone, only within its own cell and section.
 */
export function backAtStart(cell: number, section: number, cx: number, cy: number, start: StartPlace): boolean {
  'worklet';
  return start.cell >= 0 && cell === start.cell && section === start.section && cx >= start.x && cx < start.x + start.w && cy >= start.y && cy < start.y + start.h;
}

/** Where a board drag would drop now: a delete zone, or a cell with section and insertion index. */
export interface DropSpot extends BoardDropTarget {
  /** Section in `cell` (compartment index, or the cell's section without one); -1 with a zone or without a cell. */
  section: number;
  /** Insertion index in that section, without the dragged card; -1 with a zone or without a cell. */
  index: number;
}

/**
 * The board's drop spot with compartments (r12s/p13): boardDropTarget first (the armed delete zone under the pointer, P05 rules
 * unchanged); else the compartment band under the pointer (slotHit); else the cell under the ghost's centre, below its
 * compartments. The index comes from the ghost's centre `cy` among the section's cards (insertionIndex with `deadZone`); the
 * current index is kept only within the same cell and section. `current` = the spot so far. `zones` false: no delete zone counts
 * (the pointer is in a moving auto-scroll band, P05-B5) – compartments and cells as always.
 * r12fs/fs2 (W2): a compartment band under the pointer wins over the zone where the zone is not drawn – the touch area above
 * its 26-px strip (it reaches up to the last frame when „Allgemein“ is empty) and its lift place; the drawn strip wins over a band
 * (with the mouse the hit area is the strip).
 * r13-u8 (U8 requirement 4): a project cell has no „Allgemein“ – without a band under the pointer the stage under the ghost's
 * centre (restSectionOf); `lock` (stageBounds: 1 an appointment or an open routine card with points, 2 a done one with points)
 * leaves out the stages the card may not enter.
 * r14-na (R14-L2): `start` – the place the card was lifted from (StartPlace; absent = none): with the ghost's centre back over it
 * in its own cell and section the index is the card's own, before the dead zone (backAtStart) – no reorder, no undo entry.
 * r14-gl8 (GPV1): a zone where it is drawn (ZONE_HERE) is its drawn strip now (boardDropTarget) – it wins over a band; `restCells`
 * as there.
 */
export function boardDropSpot(
  px: number,
  py: number,
  cx: number,
  cy: number,
  cells: readonly SectionCell[],
  liftCells: readonly Rect[] | null,
  armed: number,
  current: DropSpot,
  hysteresis: number,
  zoneHitH: number,
  targets: Readonly<Record<Id, SlotLike>>,
  activeId: Id,
  deadZone: number,
  zones = true,
  lock = 0,
  start?: StartPlace,
  restCells: readonly Rect[] | null = liftCells,
): DropSpot {
  'worklet';
  const t = boardDropTarget(px, py, cx, cy, cells, liftCells, armed, current.zone, current.cell, hysteresis, zoneHitH, targets, activeId, zones, restCells);
  const hit = slotHit(px, py, cells, current.cell, current.section, hysteresis, lock);
  if (t.zone >= 0 && (t.anchor === ZONE_HERE || hit.cell < 0)) return { zone: t.zone, anchor: t.anchor, cell: -1, section: -1, index: -1 };
  // here with a zone only when a band took its place: the band's cell
  const cell = hit.cell >= 0 ? hit.cell : t.cell;
  if (cell < 0) return { zone: -1, anchor: ZONE_HERE, cell: -1, section: -1, index: -1 };
  const section = hit.cell >= 0 ? hit.section : restSectionOf(cells[cell], cy, lock);
  // R14-L2: over its own place the card's own index, before the dead zone and the moved neighbours' middles
  if (start !== undefined && backAtStart(cell, section, cx, cy, start)) return { zone: -1, anchor: ZONE_HERE, cell, section, index: start.index };
  const mids = sectionMidYs(cells[cell], section, activeId);
  const keep = cell === current.cell && section === current.section ? current.index : -1;
  return { zone: -1, anchor: ZONE_HERE, cell, section, index: insertionIndex(cy, mids, keep, deadZone) };
}
