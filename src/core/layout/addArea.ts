// r14-al1 (Auftrag runde14-1.0.2-teil-d Paket AL1, E40, E47; N283
// N224 zu Frage 6
//): the free area a first
// tap or click on the board chooses – a cell or one of its compartments – and the place of the two buttons „Aufgabe“ and „Termin“
// at its foot. Pure TypeScript, deterministic; the key helpers are worklets (the board's mappers compare the chosen area).
//
// Key of a chosen area: a cell's key `<week>/<column id>` (addCellKey), a compartment's `<week>/<column id>/<compartment id>` (the
// same text as the board's web mark of a frame, data-slotframe); '' = none. One string, so every mapper compares it with its own.

import type { Id, IsoWeek } from '../domain/types';
import { ADD_FIELD_H, ADD_FIELD_HIT, CELL_PADDING } from './cellColumns';

/** The key of a chosen area: the cell, or its compartment `slotId`. */
export function addAreaKey(week: IsoWeek, columnId: Id, slotId?: Id): string {
  'worklet';
  return slotId === undefined ? `${week}/${columnId}` : `${week}/${columnId}/${slotId}`;
}

/** The chosen `area` lies in the cell `cellKey` – the cell itself or one of its compartments. */
export function areaInCell(area: string, cellKey: string): boolean {
  'worklet';
  if (area === cellKey) return true;
  return area.length > cellKey.length + 1 && area.slice(0, cellKey.length + 1) === `${cellKey}/`;
}

/**
 * The place of a chosen area's key (r14-gl9: a typed character creates there): week, column and – for a compartment – its id;
 * undefined for '' or a key without a column. The week holds no „/“; a compartment's id is the rest after the column's.
 */
export function parseAreaKey(area: string): { week: IsoWeek; columnId: Id; slotId?: Id } | undefined {
  const a = area.indexOf('/');
  if (a <= 0) return undefined;
  const b = area.indexOf('/', a + 1);
  const columnId = b < 0 ? area.slice(a + 1) : area.slice(a + 1, b);
  const slotId = b < 0 ? undefined : area.slice(b + 1);
  if (columnId === '' || slotId === '') return undefined;
  const week = area.slice(0, a);
  return slotId === undefined ? { week, columnId } : { week, columnId, slotId };
}

/** The compartment of a chosen area in the cell `cellKey` (undefined: the cell itself, or the area lies elsewhere). */
export function areaSlotId(area: string, cellKey: string): Id | undefined {
  return area !== cellKey && areaInCell(area, cellKey) ? area.slice(cellKey.length + 1) : undefined;
}

/**
 * The compartment a tap at `y` (from the row's top, as the frames' tops) chooses: its section, or -1 for the cell's own area – below
 * the frames, the band „Allgemein“, the gaps. A frame takes its whole height (its narrow row too).
 */
export function freeAreaSection(y: number, frameYs: readonly number[], frameHs: readonly number[]): number {
  for (let i = 0; i < frameYs.length; i++) {
    const top = frameYs[i];
    const h = frameHs[i] ?? 0;
    if (y >= top && y <= top + h) return i;
  }
  return -1;
}

/**
 * The ring of a chosen area (E47 „Akzentkante innen“, the mock-up's mark): 2 px in the accent, 1 px inside the cell's or the frame's
 * edge – drawn over the tone, nothing in the layout moves.
 */
export const AREA_RING = { inset: 1, width: 2 } as const;

/**
 * The visible face of the two buttons (E47 „Höhe Maus 28, Touch 44“): with the mouse 28 px – face and target; at the touch the
 * target is the field's 44-px hit (ADD_FIELD_HIT) and the face 32 px: under the last card of a row's tallest cell lie only
 * CELL_FOOTER_ADD_TOUCH + CELL_PADDING = 43 px, and the row must not grow (E47 „ohne die Zeile zu erhöhen“) – a 44-px face would
 * cover the card above or the week's line below.
 */
export const ADD_BUTTON_FACE = { mouse: 28, touch: 32 } as const;

/** Where the field of a cell stands (px; `bottom` from the row's foot, the others inside the field's box from its foot). */
export interface AddFieldBox {
  /** The box's height: the buttons' target (mouse 28, touch 44). */
  hitH: number;
  /** The box's foot above the row's foot (negative: below it – the touch's hit reaches 1 px into the gap under the row). */
  bottom: number;
  /** The buttons' face and its foot inside the box. */
  faceH: number;
  faceBottom: number;
  /** The delete zone of a drag (the strip ADD_FIELD_H, unchanged since r12s/p05): its foot inside the box. */
  stripBottom: number;
}

/**
 * The field's box (r14-al1): the strip of „+ Element“ keeps its place – its foot CELL_PADDING above the row's foot (geometry
 * deleteZoneRect, the drag's hit test) –, and the buttons' face stands on that foot: with the mouse the box is the face (28 px), at
 * the touch the 44-px hit centred on the strip as before (r11 D7) with the 32-px face on the strip's foot.
 */
export function addFieldBox(touch: boolean): AddFieldBox {
  const hitH = touch ? ADD_FIELD_HIT : ADD_BUTTON_FACE.mouse;
  const bottom = touch ? CELL_PADDING - (ADD_FIELD_HIT - ADD_FIELD_H) / 2 : CELL_PADDING;
  const stripBottom = CELL_PADDING - bottom;
  return { hitH, bottom, faceH: touch ? ADD_BUTTON_FACE.touch : ADD_BUTTON_FACE.mouse, faceBottom: stripBottom, stripBottom };
}
