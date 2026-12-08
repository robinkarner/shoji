// „+ Element“ shown only where it is wanted (r13-u0, Robin N065 „bei hovern mit der maus geht ganz dezent aber schnell im feld ein
// + element los zum drücken, sonst mechanik bleibt“; U-E5): the rules behind the field's face, without React or a platform. The
// field keeps its place, its size and its hit area in every state – only its face fades. Mouse: the field of the cell under the
// pointer (its cards included); touch: the field of the cell last tapped, until a tap elsewhere, a scroll or a drag; the keyboard
// focus and a screen reader show it too. While a card is lifted no field shows „+ Element“ – only the armed cell its delete zone.
// r14-al1 (E47): the tapped cell is the chosen area (core/layout/addArea.ts) – a first click with the mouse chooses it as well; the
// field of the chosen area shows its buttons framed, the pointed one quietly.

import type { Id, IsoWeek } from '../domain/types';
import { DELETE_ZONE_FADE_MS } from './cellColumns';
import { FAB_SIZE, fabBottom } from './fabCorner';

/** Fade-in of the face when the pointer enters a cell (U-E5 „in etwa 90 ms ein“): quick, so it is there when the hand arrives. */
export const ADD_REVEAL_IN_MS = 90;
/** Fade-out after the pointer has left (U-E5 „in etwa 160 ms aus“): a little slower, so a pass across the board stays calm. */
export const ADD_REVEAL_OUT_MS = 160;

// r13-g11 (Robin V393 „+ element aufteilen in plus termin und plus aufgabe“, V410 „Zwei Knöpfe“; G11-E1, G11-E2): the field is
// two buttons side by side in the same strip – „Aufgabe“ left, „Termin“ right, 4 px between their faces. r14-al1 (E47 „zwei gleich
// große Knöpfe … mit den Zeichen, die auch die Elemente tragen“; Robin N214 „wieso ein Icon ein Plus ist und das andere ein Kalender
// Plus“): always equal halves, each with the symbol its elements carry (the task's circle, the appointment's calendar); what they
// show depends on the room, measured with the font (labelWidth): A both with text, C both only their symbols. Stage B („+ Aufgabe“
// with text, „+ Termin“ a bare symbol of its own width) is gone with the equal halves – where the longer text fits its half, the
// shorter fits too. Nachbesserung r14-al1 (R14-AL1-G3; Robin N283 „habe ich eben Aufgaben und Termin angezeigt“): the word goes
// before the symbol – where symbol and word do not fit but the word does (W, the 1024-px board), the symbol gives way; a circle
// alone in a framed button read as an empty check box.

/** The texts of the two buttons (measured by the board with the face's font). */
export const ADD_TASK_TEXT = 'Aufgabe';
export const ADD_EVENT_TEXT = 'Termin';
/** The symbol in front of a text (Circle, Calendar). */
export const ADD_ICON_PX = 13;
/** Room left and right of a face's content that the thresholds keep (G11-E2 „je Text + Plus + 2 × 8 px“). */
export const ADD_FACE_PAD = 8;
/** Between the two faces (G11-E1); the two hit areas meet in its middle – no gap that hits neither. */
export const ADD_FACES_GAP = 4;

/** What the two faces show: A both symbol and text, W both only their text (R14-AL1-G3), C both bare symbols. */
export type AddFaces = 'A' | 'W' | 'C';

/** The measured widths of the two texts (px, in the face's font). */
export interface AddTextWidths {
  task: number;
  event: number;
}

/**
 * The stage of a field `innerWidth` wide (the cell's width less its padding on both sides): A when both buttons with their text
 * fit in equal halves – each the wider text, its symbol and 8 px on both sides; W when only the text with 8 px on both sides fits
 * (the word goes before the symbol, R14-AL1-G3); else C.
 */
export function addFieldFaces(innerWidth: number, texts: AddTextWidths): AddFaces {
  const wider = Math.max(texts.task, texts.event);
  const fits = (half: number) => innerWidth >= 2 * (half + 2 * ADD_FACE_PAD) + ADD_FACES_GAP;
  if (fits(wider + ADD_ICON_PX)) return 'A';
  return fits(wider) ? 'W' : 'C';
}

/** Key of a board cell: `<week>/<column id>` – the same text as the cell's delete-zone mark (`data-deletezone`). */
export function addCellKey(week: IsoWeek, columnId: Id): string {
  'worklet';
  return `${week}/${columnId}`;
}

/** What the face of one „+ Element“ field shows and how long the step there takes. */
export interface AddFaceTarget {
  opacity: 0 | 1;
  durationMs: number;
}

/**
 * The face of a field. `shown`: its cell is the revealed one (pointer or tap) or the field has the keyboard focus; `armedHere`: a
 * lifted card has armed this cell's delete zone (r12fs/fs2 – the face gives way to „Löschen“); `dragging`: a card is lifted on the
 * board (some cell is armed); `always`: a screen reader runs (the fields stay visible for it, as before r13-u0).
 */
export function addFaceTarget(shown: boolean, armedHere: boolean, dragging: boolean, always: boolean): AddFaceTarget {
  'worklet';
  if (armedHere) return { opacity: 0, durationMs: DELETE_ZONE_FADE_MS };
  if (always) return { opacity: 1, durationMs: dragging ? DELETE_ZONE_FADE_MS : ADD_REVEAL_IN_MS };
  // while a card is lifted pointing reveals nothing (requirement 1): the lifted card's way stays quiet
  if (dragging) return { opacity: 0, durationMs: DELETE_ZONE_FADE_MS };
  return shown ? { opacity: 1, durationMs: ADD_REVEAL_IN_MS } : { opacity: 0, durationMs: ADD_REVEAL_OUT_MS };
}

/**
 * A press on a field: at the touch a field that was not showing when the finger went down only chooses its cell (r14-al1, E40 (1),
 * E47: the first tap chooses the area and shows „Aufgabe“ and „Termin“, a second one on a button creates; a tap where nothing could
 * be seen must not create an item); everywhere else – the mouse (its pointing shows the buttons, E40 (4)), a showing field, the
 * keyboard – it creates (Robin N044: every press one more).
 */
export function addFieldPress(touch: boolean, shownAtPressIn: boolean): 'create' | 'select' {
  return touch && !shownAtPressIn ? 'select' : 'create';
}

/** The card a create command starts from: its cell and compartment. */
export interface CreateAnchor {
  week: IsoWeek;
  columnId: Id;
  slotId?: Id;
}

/** Where a create command without a field of its own goes (U-E5 (1); r14-gf5 createTarget). */
export type CreateTarget = { kind: 'create'; week: IsoWeek; columnId: Id; slotId?: Id } | { kind: 'choose' } | { kind: 'none' };

/**
 * Where the board's and the phone's create commands without a field go – the floating „+“ and its column choice, the key N (r14-gf5,
 * requirement 7, Systemanalyse K1; until then `boardFabAction` with the current week): in the cell of the chosen card, else in the
 * week in view – the week at the top of the board's view (core/layout/weekInView boardWeekInView since r14-wo, the one rule the
 * view switch carries too), the phone's shown week –, not in the current week, which may
 * lie outside the mounted rows (the new card and its open title were then nowhere to be seen). With one column right there; with
 * several through the column choice (`choose`, the touch's pair), or in the first one where no choice can open (the key N with the
 * mouse); without a column nothing. The board brings the new card into view afterwards, also without a selection.
 */
export function createTarget(anchor: CreateAnchor | undefined, columnIds: readonly Id[], viewWeek: IsoWeek, choose = true): CreateTarget {
  if (anchor) return { kind: 'create', week: anchor.week, columnId: anchor.columnId, ...(anchor.slotId === undefined ? {} : { slotId: anchor.slotId }) };
  if (columnIds.length === 0) return { kind: 'none' };
  if (columnIds.length === 1 || !choose) return { kind: 'create', week: viewWeek, columnId: columnIds[0] };
  return { kind: 'choose' };
}


/** Air between the floating „+“ and the last cell scrolled fully up (as the phone's page keeps below its last section). */
export const FAB_AIR = 16;

/**
 * Scroll room below the last row at the touch (the board's rows, the phone's page): the last cell can be scrolled clear above
 * the floating „+“ – its foot (r14-gf7: in the corner, on the safe area's edge, fabCorner.ts), its size and some air.
 */
export function fabScrollReserve(insetBottom: number): number {
  return fabBottom(insetBottom) + FAB_SIZE + FAB_AIR;
}
