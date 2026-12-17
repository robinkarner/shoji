// Eine Woche = eine Zeile (Plan §6.1/§6.2): KW-Zelle, Zellen je Spalte, Kasterl absolut; Zeilengeometrie als SharedValues.
// Darstellung (Design-Runde 3): Zeile transparent über den Lane-Bahnen des Boards, Wochentrenner 1 px border je Lane
// (nicht über die Tisch-Lücken); aktuelle Woche: KW-Label semibold mit Heute-Punkt und 3-px-Marke links (kein Kasten);
// vergangene Zellen auf lanePast.
// r12s/p07 (N038 point 7, N042): every week has the
// same structure – lane with its edges. A past row paints its band itself, one quiet step lighter: the table around the lanes
// (groundPast, the row's base), the lane fill (lanePast) and the lane edges (laneEdgePast) in its cells – before, a past cell
// covered the lane and its edges with a flat tone, so the lanes looked like boxes that only began at the current week. The last
// past row closes the band with one hairline (laneEdge) across the table; within the lanes the usual week separator sits there.
// Rows spring in screen space (RowGeom.scrollCorr) and their height springs with the same spring as their top, so neighbouring
// rows stay flush while a relayout settles (Erledigte ausblenden, details panel): no gap, no overlap, and the "+ Element"
// fields ride with the row's bottom.
// Bedienung (Runde 11): ein Tipp auf freie Fläche (Zelle, KW-Spalte, Tisch-Lücke) hebt die Auswahl auf (D11); r14-al1 (E40, E47):
// a tap or click on a cell's free area also chooses it (tone and ring, the buttons at its foot) – the double tap that created a task
// is gone. „+ Element“ steht als eigenes Feld NACH den Kasterln (Tab-Reihenfolge = Lesereihenfolge) und
// außerhalb der Zellen-Geste – jeder Klick darauf legt ein weiteres Element an (r12s/p10, N044; until then D17: a double
// click laid on exactly one). Am Touch ist das Feld 44 px hoch
// treffbar (D7), sichtbar bleibt der schmale gestrichelte Streifen.
// Render-Budget: beim Heben rendert nur die Zeile des gehobenen Kasterls (placeholderId nur dort) und darin nur dieses
// Kasterl – alle Card-Props sind Primitive oder stabile Referenzen, sonst fällt Cards memo bei jedem Zeilen-Render.
// Tastatur-Drag (appStore.keyboardLift): dasselbe Budget – nur die Zeile, in der das gehobene Element gerade liegt, liest
// dessen Id (der Selector liefert sonst undefined) und reicht `lifted` als Primitive genau diesem Kasterl.
// Worklets fangen nur einzelne SharedValues aus dem Drag-Kontext (DragContext, Kopfkommentar), nie das ganze Objekt.
// r12s/p05: while a card is lifted the „+ Element“ field shows its delete zone (AddField; hit test and drop in useBoardDrag) – since
// r12fs/fs2 only in the armed cell (deleteCell: the source cell at the lift, then the cell under the pointer).
// r12s/p12: while a column head is dragged in the edit mode, each cell, „+ Element“ field and card follows its column's offset
// (columnMotion: two SharedValues per column, each view captures only those of its own column); the lifted column is opaque and
// raised above its neighbours, its edges in `accent`.
// r12s/p13 (N038 point 6
//): in a column with compartments every cell shows a frame per compartment, its
// name small on its side in the strip on the left (SlotFrame). Since r12fs/fs2 (N056 point 7
//) a frame is a quiet hollow (slotFill, no visible edge) without „+“ –
// before, dashed like „+ Element“ with a „+“ in each empty one. The cards without one („Allgemein“) stand below the frames over
// the whole width of the cell (N056 point 5), with no room at rest when there are none; while a drag targets the cell
// its band opens there with a quiet „Allgemein“ (FreeBand). The frames follow the geometry of a drag (top and height from
// BoardGeometry, springing like the rows – no render per frame); the frame a drag targets shows the cell's hover (accent wash,
// accent edge), the cell itself only for the cards without one. The compartments are edited in the row under the column heads
// while „Bearbeiten“ is on (r12fs/fs4, HeadSlotsRow; N056 point 6) – until then every „+ Element“ field read „Fächer“ in
// the mode and opened the window in the weeks.
// r13-u0 (N065
// U-E5): the „+ Element“ field rests invisible – place, size and hit area unchanged – and shows where it is wanted: with
// the mouse in the cell under the pointer (its cards included), at the touch in the cell last tapped (a tap on the cell reveals,
// a tap on the shown field creates; the board's floating „+“ is the way that is always visible), with the keyboard focus, and
// always with a screen reader. One value says which cell (addFieldReveal.ts); each field's mapper compares it with its own key.
// r13-g11 (V393, V410): the field holds two buttons, „+ Aufgabe“ and „+ Termin“ (AddField); place, reveal and
// delete zone unchanged.
// r13-u7 (U7 requirement 2): in a column of the kind „Wochentage“ a frame's name carries the row's date („Mi 28.“, slotFrameLabel),
// today's a step stronger (ink, semibold); the frame's least height counts on the widest such name (Board, „Mi 00.“).
// r13-u8 (U8 requirements 6 and 7): a project cell of the current week with open tasks left in past weeks shows a quiet line above
// its stages, (StageCarryLine; the layout keeps its room, CellModel.lead); a tap on „holen“ brings them
// (store fetchStageCarry, one undo entry). In a past week the last stage is folded: the frame shows „✓ Done · 5“ in place of its
// name on its side, its done tasks are not laid out (Board foldDone), and a tap opens it for the session (openStageFold).
// r13-u9 (N073 questions 15 and 16, N061 V335–V338; U-E13, VORGABE r13-u9a): an empty compartment is a narrow row with its
// name across (SlotFrame; only the drag's target cell opens empty frames), the hollow is the card column widened by 4 px, corners
// 12 (6 for a narrow row). Weeks: one joint across the whole row (KW column, lanes, gaps) instead of a bottom edge per lane and
// the hairline under the past band; the current week a quiet band without an edge (laneCurrent, groundCurrent, slotFillCurrent,
// its joints in borderCurrent) instead of the 3-px mark; the KW column a hair clearer; „+ Element“ shows without a dashed edge.
// r12s/p11 (N025, sideways scroll): while the board scrolls sideways (`frozen`) the KW cell is a frozen pane – in the web
// `position: sticky` at the scroll area's left edge, opaque in the row's table tone and above the row's cells and cards, so the
// lanes slide under it. The browser keeps it in place in the same frame as the content (no scroll listener, no render). It is its
// own table box beside the table, not inside it: every RN-Web view carries z-index 0, so the table is a stacking layer of its own
// and nothing in it can rise above the cards that follow it. At the touch the free surface (table, cells, gaps, KW pane) takes a
// swipe in both axes while the board scrolls sideways (PAN_BOTH, P11-B1) – and so do the cards (Card, P11-B11; since r14-gl1 by the
// board root's mark and one CSS rule, boardTouch.ts – no prop: it rendered every card when the panel opened): their hold-to-lift
// keeps the precedence through DragContext, which blocks the browser's scroll once a card is lifted. Natively the pane slides by
// +scrollX on the UI thread instead (NativeKwPane, P11-B9).
// r14-wt (N267, N271
// E37): the joint is a 2-px line in weekLine for every week (WEEK_JOINT_PX; also the frozen pane's foot, a lifted
// column's foot and the bar's lane), no height of its own; every week's KW number semibold, 16 px where it fits (kwLabelSize).

import { Calendar, Circle, Trash2 } from 'lucide-react-native';
import { memo, type ReactNode, useCallback, useMemo, useRef, useState } from 'react';
import { type GestureResponderEvent, Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { type SharedValue, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { weekLabel } from '@/core/domain/isoWeek';
import type { KindChoice } from '@/core/domain/itemKind';
import { slotDateIn, slotFrameLabel, slotModeOf, slotsOf, todayFrameLabel, todaySince } from '@/core/domain/slots';
import { stageFoldLabel } from '@/core/domain/stages';
import type { Column, ColumnSlot, Id, IsoWeek, Item, TimeRange } from '@/core/domain/types';
import { addAreaKey, addFieldBox, AREA_RING, areaInCell, areaSlotId, freeAreaSection } from '@/core/layout/addArea';
import { ADD_EVENT_TEXT, ADD_FACES_GAP, ADD_ICON_PX, ADD_TASK_TEXT, addCellKey, addFaceTarget, type AddFaces, addFieldPress, type AddTextWidths } from '@/core/layout/addReveal';
import { type RowLayout, sameRowShape } from '@/core/layout/boardLayout';
import { ADD_FIELD_H, ADD_FIELD_HIT, CELL_PADDING, DELETE_ZONE_FADE_MS, SLOT_EDGE, SLOT_EMPTY_H, SLOT_LABEL_W } from '@/core/layout/cellColumns';
import { DENSITY, type Density } from '@/core/layout/density';
import { KW_DOT, KW_DOT_GAP, KW_DOT_GAP_NARROW, KW_LABEL_LINE, KW_NARROW_BELOW, KW_RANGE_GAP, KW_TEXT_LEFT, KW_TEXT_LEFT_NARROW, KW_YEAR_GAP, kwLabelSize, kwRangeLabel, kwYearLabel } from '@/core/layout/kwLabel';
import { TAP_ANY_DURATION_MS } from '@/core/physics/springs';
import { useMountProbe, useRenderProbe } from '@/dev/renderProbe';
import { AnimatedText, Text } from '@/ui/common/AppText';
import { labelWidth } from '@/ui/common/measureText';
import { DOUBLE_TAP_MS } from '@/ui/common/tapSequence';
import { useWebTitleRef } from '@/ui/common/webTitle';
import { useDragShared } from '@/ui/drag/DragContext';
import { type BoardDragController, SPLIT_AXES, TAP_SLOP_PX } from '@/ui/drag/useBoardDrag';
import { useAppStore } from '@/ui/state/appStore';
import { useColumnsEditor } from '@/ui/state/itemUi';
import { openStageFold } from '@/ui/state/stageView';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';
import { WEB_TRANSITION_MS, webTransition } from '@/ui/theme/webTransition';

import { addCellData, addFocusKey, addRevealKey, blurAddField, chooseArea, chosenArea, clearArea, focusAddField, screenReaderOn, useChosenArea } from './addFieldReveal';
import { Card } from './Card';
import { FREE_SURFACE_TOUCH, SIDEWAYS_TOUCH_DATA } from './boardTouch';
import { layoutMove, type RowMotion, RowMotionContext, useRowGlide } from './layoutMotion';
import { consumeDismissTap, endEditForTap, freeTapCompletesDoubleTap } from './cardTap';
import type { ColumnMotion, ColumnMotionValues } from './columnMotion';

/** Zustand der RN-Web-Pressables (hovered, focused); nativ fehlen beide. */
type HoverState = PressableStateCallbackType & { hovered?: boolean; focused?: boolean };

/**
 * Cells glide with the board's lanes when the widths change (details panel, window): a past cell paints its lane itself and
 * would otherwise stand at the target while the lane strip beside it is still gliding (Board LANE_SLIDE, web only).
 */
const CELL_SLIDE = webTransition('left, width');

/** Height of the column heads above the rows (ColumnHeader; r13-gk3: no table strip above them any more, HEAD_GAP 0). */
export const COLUMN_HEAD_H = 44;

/**
 * r14-wt (E37; N267, N271): the line between two weeks, 2 px at
 * the row's foot where the 1-px joint lay – inside the row's bottom padding, so it costs no height. One value for the row's joint,
 * the frozen KW pane's foot, a lifted column's foot and the lane of the scroll bar (Board BarLane).
 */
export const WEEK_JOINT_PX = 2;
/** Web mark of a row's joint (tests): `data-weekjoint`. */
const JOINT_MARK = (Platform.OS === 'web' ? { dataSet: { weekjoint: '1' } } : {}) as object;

/**
 * Web: the current week's KW label is a programmatic focus target (no tab stop): when "Aktuelle KW" fades out under the
 * keyboard focus, the focus lands here and the next Tab goes on into this week (r12s/p06, Prüfung 1 P06-B3).
 */
export const CURRENT_KW_FOCUS_TARGET = 'kwcurrent';
const CURRENT_KW_FOCUS = (Platform.OS === 'web' ? { tabIndex: -1, dataSet: { focustarget: CURRENT_KW_FOCUS_TARGET } } : {}) as object;
/** Web mark of the short year beside the KW label (R14-GL5-G1, tests/web/wochen-beschriftung.spec.ts). */
const KW_YEAR_MARK = (Platform.OS === 'web' ? { dataSet: { kwyear: '1' } } : {}) as object;
/**
 * Web marks for the tests (r12s/p07): a row carries its week (`data-boardweek`), a cell background `data-boardcell`. r14-gl7 (KP-4):
 * the cell also SIDEWAYS_TOUCH_DATA – the board's rule gives it both axes while the board scrolls sideways (boardTouch.ts).
 */
const rowMark = (week: IsoWeek): object => (Platform.OS === 'web' ? { dataSet: { boardweek: week } } : {});
const cellMark = (week: IsoWeek, columnId: Id): object => (Platform.OS === 'web' ? { dataSet: { boardcell: '1', ...addCellData(week, columnId), ...SIDEWAYS_TOUCH_DATA } } : {});
/**
 * Web mark of a „+ Element“ field's place (r13-u0): its cell's key – pointing at the field keeps its cell revealed; r13-g11: its
 * stage (`data-addfaces` A, W or C; B until r14-al1), and each button its kind (`data-addkind` task or event).
 */
const addMark = (week: IsoWeek, columnId: Id, faces: AddFaces): object => (Platform.OS === 'web' ? { dataSet: { ...addCellData(week, columnId), addfaces: faces } } : {});
/** Web tooltips of the two buttons with their keys (G11-E4). */
const ADD_TASK_TOOLTIP = 'Neue Aufgabe (N)';
const ADD_EVENT_TOOLTIP = 'Neuer Termin (Umschalt+N)';
const ADD_TASK_MARK = (Platform.OS === 'web' ? { dataSet: { addkind: 'task' } } : {}) as object;
const ADD_EVENT_MARK = (Platform.OS === 'web' ? { dataSet: { addkind: 'event' } } : {}) as object;
/** Mark of a button's face (r14-gf5): the layer that fades – the tests read whether the field shows from it (natively its kind). */
const ADD_FACE_MARK: Record<KindChoice, object> = {
  task: Platform.OS === 'web' ? { dataSet: { addface: '1' } } : { testID: 'addface-task' },
  event: Platform.OS === 'web' ? { dataSet: { addface: '1' } } : { testID: 'addface-event' },
};
/** Web mark of a delete zone (r12s/p05): `data-deletezone="<week>/<column id>"`. */
const zoneMark = (week: IsoWeek, columnId: Id): object => (Platform.OS === 'web' ? { dataSet: { deletezone: `${week}/${columnId}` } } : {});
/** Web mark of a compartment frame (r12s/p13): `data-slotframe="<week>/<column id>/<compartment id>"`; today's day `data-slottoday` (r13-u7). */
const slotMark = (week: IsoWeek, columnId: Id, slotId: Id, today: boolean): object =>
  Platform.OS === 'web' ? { dataSet: today ? { slotframe: `${week}/${columnId}/${slotId}`, slottoday: '1' } : { slotframe: `${week}/${columnId}/${slotId}` } } : {};
/**
 * Web, sideways scroll (r12s/p11): the KW column's frozen pane – in the row's flow (a sticky box needs it), as tall as the row,
 * held at the scroll area's left edge by the browser, above the cells, frames, fields and cards of its row (theirs reach 3).
 */
const KW_FROZEN = (Platform.OS === 'web' ? { position: 'sticky', left: 0, height: '100%', zIndex: 5 } : { flex: 1 }) as object;

/**
 * Natively (r12s/p11, P11-B9 – no sticky there): the KW column's frozen pane slides by +scrollX on the UI thread, so it stays at
 * the board's left edge while the matrix scrolls sideways in its horizontal view; opaque and above the row's cells, frames, fields
 * and cards (theirs reach 3). Mounted only natively and only while the board scrolls sideways: one mapper per mounted row, only
 * the one SharedValue (in the web scrollX changes in every frame of a sideways scroll – no mapper there).
 */
function NativeKwPane({ width, children }: { width: number; children: ReactNode }) {
  const { scrollX } = useDragShared();
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: scrollX.value }] }));
  return <Animated.View style={[styles.kwPane, { width }, style]}>{children}</Animated.View>;
}
/**
 * Web mark of the frozen pane: focus scrolling never moves the board sideways for it (Board, ensureScrollMarginRule); r14-gl7 (KP-4)
 * with SIDEWAYS_TOUCH_DATA as the table's (TABLE_MARK).
 */
const KW_PANE_MARK = (Platform.OS === 'web' ? { dataSet: { kwpane: '1', ...SIDEWAYS_TOUCH_DATA } } : {}) as object;
/** r14-gl7 (KP-4): the table under a row pans in both axes by the board's rule while the board scrolls sideways (boardTouch.ts). */
const TABLE_MARK = (Platform.OS === 'web' ? { dataSet: SIDEWAYS_TOUCH_DATA } : {}) as object;
// Web touch on the board's free surface while it scrolls sideways (r12s/p11, P11-B1; the cards too since P11-B11): boardTouch.ts

/** A compartment's name (r12s/p13): small and quiet (TYPE.eyebrow, muted), on its side in the frame's label strip. */
export const SLOT_LABEL_FONT = TYPE.eyebrow;
/** Room above and below the name on its side: the frame is at least the name's length plus twice this. */
export const SLOT_LABEL_PAD = 4;
/**
 * The box of a frame's name on its side (SlotFrame): the name measured in the medium face plus 2 px of air, today's semibold 2 px
 * more. R13-G21-B1: the least height of a „Heute“ frame (Board slotMinHeights) is measured with this same box of the name it shows.
 */
export function slotNameBoxWidth(label: string, today: boolean): number {
  return labelWidth(label, SLOT_LABEL_FONT) + (today ? 4 : 2);
}
/** r13-u9 (VORGABE r13-u9a §1): the name across an empty compartment's narrow row starts this far from the hollow's left edge. */
export const SLOT_NAME_ACROSS_LEFT = 8;
/**
 * Least height of an empty frame at the touch: an empty frame with half the gap above and below is a 44-px drop target (38 + 6),
 * as the foot's field takes its 44 px there (the Frühprüfung's hint on requirement 4). With the mouse SLOT_MIN_H (26).
 */
export const SLOT_MIN_H_TOUCH = 38;

const WEB = Platform.OS === 'web';
/**
 * Cross-fade „+ Element“ ↔ delete zone (r12s/p05): in the web a CSS transition – the mapper sets the end value once per lift,
 * release or hover change, the browser fades (no JS per frame for the dozens of fields); natively withTiming in the mapper.
 */
const REST_FADE = webTransition('opacity', DELETE_ZONE_FADE_MS);
/** Web: CSS transitions are on (off with „Bewegung reduzieren“) – only then the face's mapper sets the duration of its step. */
const FADES_ON = WEB_TRANSITION_MS > 0;

/** Web: the focus came from the keyboard (`:focus-visible`) – a click or a tap that focuses the field does not reveal it. */
function focusIsVisible(e: unknown): boolean {
  if (!WEB) return true;
  const target = (e as { nativeEvent?: { target?: unknown }; target?: unknown }).nativeEvent?.target ?? (e as { target?: unknown }).target;
  const el = target as { matches?: (q: string) => boolean } | undefined;
  try {
    return el?.matches?.(':focus-visible') ?? true;
  } catch {
    return true;
  }
}
const ZONE_FADE = webTransition('opacity, background-color', DELETE_ZONE_FADE_MS);
/** Size of the delete zone's „Löschen“ (r12s/p05; until r14-al1 the buttons' texts too). */
export const ADD_TEXT_FONT = TYPE.eyebrow;
/** r14-al1 (E47): the buttons' words „Aufgabe“ and „Termin“ – the chips' size, semibold in the chosen area. */
export const ADD_BUTTON_FONT = TYPE.chip;

/** r13-g11: the widths of the two buttons' texts in their font (labelWidth: the loaded font, provisional before it is there). */
export function addTextWidths(): AddTextWidths {
  return { task: labelWidth(ADD_TASK_TEXT, ADD_BUTTON_FONT, true), event: labelWidth(ADD_EVENT_TEXT, ADD_BUTTON_FONT, true) };
}

/** The zone's face is decoration over the field's buttons: hidden from assistive tech (they keep their names, addButtonLabel). */
const ZONE_A11Y = (WEB ? { 'aria-hidden': true } : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' }) as object;

/** Letzter einfacher Tipp auf freie Fläche: der zweite Tipp eines Doppeltipps hebt nicht noch einmal auf. */
let lastFreeTapAt = 0;

/**
 * Tipp auf freie Fläche: Bearbeitung beenden oder Auswahl aufheben (nicht beim zweiten Tipp eines Doppeltipps). r12s/p08: the
 * details open with the first tap on a card and the board glides – a slow second tap may land on free space; it then completes
 * the double tap (the first-tapped card's title edit runs on, the word under the first tap marked) instead of clearing the
 * selection. r12s/p10: that check comes first – the first tap has opened the edit already, ending it here would undo it. A
 * title edit this tap ends is saved and the tap closes the details all the same (every tap on a card opens an edit now; two taps
 * to close would be the „es passiert nichts“ of N024); the end of the column edit mode or a column name only ends that (D6/D10).
 * r14-al1: returns whether the tap was one on the free area (it may choose the area, E47) – false when it completed a card's
 * double tap or only ended a column's edit. A double tap on free space creates nothing any more (E40 (4)
 * until then Runde 11 D6/D17: it created a task).
 * Nachbesserung r14-al1 (R14-AL1-G2; G5, N187): a tap that closes an element's details only
 * does that (D11) – the board takes the panel's width back and glides, the cell under the finger was another one a moment later
 * (380–400 px off, with the mouse a second row „Aufgabe | Termin“ under the pointer); the next tap chooses.
 */
function freeTap(x: number, y: number, onDeselect: () => void): boolean {
  const now = Date.now();
  if (freeTapCompletesDoubleTap(x, y)) return false;
  const ended = endEditForTap();
  if (ended === 'other') return false;
  if (now - lastFreeTapAt < DOUBLE_TAP_MS) return true;
  lastFreeTapAt = now;
  const closesDetails = useAppStore.getState().selectedItemId !== undefined;
  onDeselect();
  return !closesDetails;
}

/**
 * The area a tap at `y` (from the row's top) on the free surface of a cell chooses (E47): the compartment it hits – not in a
 * project's stages (a new card always starts in the first, slotCreateFields) nor in a folded „Done“ – else the cell itself.
 */
function areaAt(week: IsoWeek, column: Column | undefined, cell: { frameYs?: readonly number[]; frameHs?: readonly number[] } | undefined, y: number): string {
  const columnId = column?.id ?? '';
  const mode = column ? slotModeOf(column) : undefined;
  if (!column || !cell?.frameYs || !cell.frameHs || mode === 'stages') return addAreaKey(week, columnId);
  const s = freeAreaSection(y, cell.frameYs, cell.frameHs);
  const slot = s >= 0 ? slotsOf(column)[s] : undefined;
  return addAreaKey(week, columnId, slot?.id);
}

/** In the column edit mode a tap chooses no area (E47 Anforderung 1 „im Bearbeitungsmodus der Spalten nicht“). */
function mayChooseArea(): boolean {
  return !useColumnsEditor.getState().active;
}

export interface WeekRowProps {
  row: RowLayout;
  rowIndex: number;
  cellX: number[];
  columnWidth: number;
  /** Breite der KW-Spalte (88, schmales Board 56 – D8). */
  kwWidth: number;
  columns: Column[];
  items: Record<Id, Item>;
  timeRanges: readonly TimeRange[];
  theme: Theme;
  density: Density;
  isCurrent: boolean;
  isPast: boolean;
  /**
   * r14-gl5 (requirement 8, GPV6): the current week, set only for a row outside its ISO year – the KW cell names the row's year
   * (kwRangeLabel; the layout counted its line, kwRowMinHeight). Undefined for every row of the current year: a new week renders none.
   */
  yearOf?: IsoWeek;
  /** The board scrolls sideways (r12s/p11): the KW cell is a frozen pane, opaque in the row's table tone. */
  frozen: boolean;
  /**
   * Set while this render brings cards back into a board that shows their neighbours (r12s/p07n: the done items shown again, a
   * card back by „Rückgängig“): the fade of this publish – a card in `fadeIds` mounted now takes it (Card `fade`) and stays
   * invisible until its place is free. Both only read when the row renders anyway – going back to undefined renders no row (memo).
   */
  fadeIn: SharedValue<number> | undefined;
  fadeIds: ReadonlySet<Id> | undefined;
  /**
   * r14-ws (E36): set while this render steps the chosen card into this row (its week changed) – where it was drawn, relative to
   * this row's drawn top: the card mounts there (its first frame), and the board glides it to its slot. Read only when the row
   * renders anyway (its cells changed); going back to undefined renders no row (memo).
   */
  stepFrom?: { id: Id; x: number; y: number; w: number; h: number };
  /** Id des gehobenen Kasterls (Platzhalter-Darstellung), sonst undefined. */
  placeholderId?: Id;
  controller: BoardDragController;
  /** Column motion of the edit mode (r12s/p12) – stable for the board's life; each cell and card takes its column's values. */
  motion: ColumnMotion;
  onSelect: (id: Id) => void;
  onMeasured: () => void;
  /** r13-g11: `kind` from the field's two buttons („+ Aufgabe“, „+ Termin“); the double tap on a cell creates a task. */
  onAddItem: (week: IsoWeek, columnId: Id, slotId?: Id, kind?: KindChoice) => void;
  /** r13-g11 (G11-E2): what the fields' two buttons show – the board's one answer for the column width (Board, addFieldFaces). */
  addFaces: AddFaces;
  /** Tipp auf freie Fläche: Auswahl aufheben (Details schließen). */
  onDeselect: () => void;
  /**
   * r13-u8 (U8 requirement 6), only the current week's row: per project column the line „2 offen aus KW 43“ (its room is the cell's
   * lead in the layout); undefined = none.
   */
  carries?: Readonly<Record<Id, string>>;
  /** r13-u8 (U8 requirement 7), only a past week's row: per project column the done tasks its folded last stage holds. */
  folds?: Readonly<Record<Id, number>>;
}

interface CellBackgroundProps {
  index: number;
  x: number;
  width: number;
  theme: Theme;
  isPast: boolean;
  /** r13-u9: the current week – the cell repaints the lane in the band's tone (laneCurrent). */
  isCurrent: boolean;
  /** r13-u9: the week's joint at the row's foot (WeekRow jointColor) – the lifted column carries it over its neighbours. */
  joint: string;
  week: IsoWeek;
  columnId: Id;
  /** The column's offset and lift (r12s/p12) – stable objects per column. */
  column: ColumnMotionValues;
  /**
   * Section of the cards without a compartment (r12s/p13: the number of the column's compartments; 0 without): the cell shows
   * the drag's hover only when that section is the target – a compartment shows its own (SlotFrame).
   */
  freeSection: number;
  /** r14-al1 (E47): the column of a cell with compartments – a tap on a compartment's free part chooses that compartment. */
  slotColumn?: Column;
  onDeselect: () => void;
}

/** Web mark of a chosen area's ring (r14-al1; tests read its opacity): `data-arearing="<area key>"`. */
const ringMark = (key: string): object => (Platform.OS === 'web' ? { dataSet: { arearing: key } } : {});

function CellBackgroundImpl({ index, x, width, theme, isPast, isCurrent, joint, week, columnId, column, freeSection, slotColumn, onDeselect }: CellBackgroundProps) {
  useRenderProbe('CellBackground');
  useMountProbe('CellBackground');
  // Eingabe des Stil-Mappers ist nur hoverCell (Kopfkommentar) – and the two values of this cell's column (r12s/p12), the
  // section of the target (r12s/p13) and the chosen area (r14-al1) – each changes at a cell change or a tap, never per move
  const { hoverCell, hoverSection, geometry } = useDragShared();
  const { shift, lift } = column;
  // Rest: future weeks are transparent over the board's lane (fill and edges are the lane's); a past cell repaints the lane one
  // step lighter – fill lanePast, edges laneEdgePast – because its row's base (groundPast) lies over the lane (r12s/p07); the
  // current week's cell repaints it in the band's tone with the lane's own edges (r13-u9, laneCurrent). Hover: accent wash and
  // accent edges. Colours as strings into the worklet, not the whole theme (copied per cell)
  const restBackground = isPast ? theme.c.lanePast : isCurrent ? theme.c.laneCurrent : 'transparent';
  const restEdge = isPast ? theme.c.laneEdgePast : isCurrent ? theme.c.laneEdge : 'transparent';
  // r14-fa (ME3): the target's wash says it alone – accentWash, apart from every week's band
  const hoverBackground = theme.c.accentWash;
  const hoverEdge = theme.c.accent;
  // lifted column (r12s/p12): opaque paper over the neighbours it passes, edges in accent, the week's joint at its foot
  const liftBackground = isPast ? theme.c.lanePast : isCurrent ? theme.c.laneCurrent : theme.c.lane;
  // r14-gf5 (requirement 5, N214-2): the tapped cell is one quiet step raised
  // (laneRaised, one tone for every week; its hollows give up their fill, SlotFrame). r14-al1 (E47
  // the mock-up's mark): the chosen area, with the mouse too – the tone and a
  // 2-px ring in the accent 1 px inside the cell (its own view, a mapper of the one value; nothing in the layout moves)
  const cellKey = addCellKey(week, columnId);
  // R14-GF5-G1: one tone for every week, apart from each band (in Deep also from the past band)
  const raisedBackground = theme.c.laneRaised;
  // nur die Seitenkanten animieren – the foot is the row's joint (r13-u9: one hairline across the row, WeekRow), drawn here only
  // while the column is lifted above its neighbours
  const style = useAnimatedStyle(() => {
    const hover = hoverCell.value === index && hoverSection.value === freeSection;
    const lifted = lift.value === 1;
    // the cell itself chosen (its hollows sink one step below it, SlotFrame). Nachbesserung r14-al1 (R14-AL1-B4): a chosen
    // compartment rises alone – the cell keeps its rest tone, so what rises is what the ring marks (before, the whole cell rose too)
    const raised = chosenArea.value === cellKey;
    return {
      backgroundColor: hover ? hoverBackground : lifted ? liftBackground : raised ? raisedBackground : restBackground,
      // Seitenkanten in accent: accentLine erreichte gegen lane nur 1,6–2,1:1
      borderLeftColor: hover || lifted ? hoverEdge : restEdge,
      borderRightColor: hover || lifted ? hoverEdge : restEdge,
      borderBottomColor: lifted ? joint : 'transparent',
      zIndex: lifted ? 2 : 0,
      transform: [{ translateX: shift.value }],
    };
  });
  // the ring only where the cell's own area is chosen (a chosen compartment draws its own, SlotFrame); hidden while a drag targets it
  const ringStyle = useAnimatedStyle(() => ({ opacity: chosenArea.value === cellKey && !(hoverCell.value === index && hoverSection.value === freeSection) ? 1 : 0 }));
  // stabile Referenzen aus Primitiven: memo hält, die Gesten werden nicht bei jedem Zeilen-Render neu gebaut
  const onSingle = useCallback(
    (x: number, y: number, rowY: number) => {
      // r14-al1 (E40 (1), E40 (4), E47): with the mouse and at the touch the first tap or click chooses the area – the cell, or the
      // compartment it hits – and shows „Aufgabe“ and „Termin“ at its foot; the selection goes as before (D11)
      const area = slotColumn ? areaAt(week, slotColumn, geometry.value?.cells[index], rowY) : cellKey;
      if (freeTap(x, y, onDeselect) && mayChooseArea()) chooseArea(area);
    },
    [onDeselect, week, cellKey, slotColumn, geometry, index],
  );
  const gesture = useMemo(
    () =>
      // r14-gf5 (requirement 2): no time limit – no hold competes on a cell; Gesture Handler's 500 ms failed a slow tap (N214-2).
      // r14-al1: one tap only – the double tap that created a task is gone (E40 (4), E47 Abnahme (e))
      Gesture.Tap()
        .maxDuration(TAP_ANY_DURATION_MS)
        .maxDistance(TAP_SLOP_PX)
        .runOnJS(true)
        .onEnd((e, ok) => {
          if (ok) onSingle(e.absoluteX, e.absoluteY, e.y);
        }),
    [onSingle],
  );
  return (
    // r14-gl7 (KP-4): one touch-action for good (the sideways axis by the board's rule and the cell's mark) – before, the detector was
    // keyed by a value that followed the sideways scroll (RNGH writes it only when the handler starts) and the cell mounted anew
    <GestureDetector gesture={gesture} touchAction={FREE_SURFACE_TOUCH}>
      <Animated.View style={[styles.cell, CELL_SLIDE, { left: x, width }, style]} {...cellMark(week, columnId)}>
        <Animated.View style={[styles.areaRing, { borderColor: theme.c.accent }, REST_FADE, ringStyle]} {...ringMark(cellKey)} />
      </Animated.View>
    </GestureDetector>
  );
}

const CellBackground = memo(CellBackgroundImpl);

interface AddFieldProps {
  /** Index of the cell in the board geometry (row × columns + column): the delete zone hovered is `deleteHover === index`. */
  index: number;
  x: number;
  width: number;
  theme: Theme;
  touch: boolean;
  week: IsoWeek;
  columnId: Id;
  /** The column's offset and lift (r12s/p12). */
  column: ColumnMotionValues;
  /** r13-g11 (G11-E2): A both buttons with text, B „+ Termin“ a bare symbol, C both bare symbols. */
  faces: AddFaces;
  onAddItem: (week: IsoWeek, columnId: Id, slotId?: Id, kind?: KindChoice) => void;
  /** A touch on a field that was not showing is a tap on its cell (r13-u0): the selection goes. */
  onDeselect: () => void;
  /** Nachbesserung r14-al1 (R14-AL1-B3, Anforderung 6): the column's name – the buttons' names „Aufgabe in Sport, KW 48 anlegen“. */
  columnName: string;
}

/**
 * The name of a cell's button for assistive technology (Anforderung 6, E31; the sheet „Neu“ names its buttons alike,
 * newSheetKindLabel): „Aufgabe in Sport, KW 48 anlegen“ – before R14-AL1-B3 every cell's were „Aufgabe anlegen“, a screen reader
 * could not tell them apart.
 */
export function addButtonLabel(kind: KindChoice, columnName: string, week: IsoWeek): string {
  return `${kind === 'task' ? ADD_TASK_TEXT : ADD_EVENT_TEXT} in ${columnName}, ${weekLabel(week)} anlegen`;
}

/**
 * „+ Element“ unten in der Zelle (Eigentümer 2026-10-10): niedrig, gestrichelt, leise – Hover hebt es an. Jeder Klick legt genau
 * ein weiteres Element an (r12s/p10, N044 – überholt D17 und, für
 * eine Titelbearbeitung, D6; leaving the column edit mode still only
 * ends that). Am Touch ist die Trefferfläche 44 px hoch (D7), der sichtbare Streifen bleibt 26 px.
 * r12s/p05 (N038 point 2): while a card is lifted the field turns into its
 * delete zone – same place and size, dashed edge, bin and „Löschen“ in `bad`; under the pointer it fills with `bad` itself, framed
 * by a solid edge, bin and „Löschen“ in `badContrast` (P05-B6: the badSoft fill was 1.02–1.20:1 on the lane – in past weeks the
 * hover was all but invisible). Only the field of the armed cell does (r12fs/fs2, N056 point 4
 *) – the source cell at the lift, then the cell under the pointer; the others
 * stay „+ Element“, the change cross-fades (DELETE_ZONE_FADE_MS). Driven by two SharedValues of the drag context (deleteCell,
 * deleteHover): no render, the mappers run on lift, release and when the armed cell or the hovered zone changes.
 * r12fs/fs4 (N056 point 6): the field is „+ Element“ in
 * the edit mode as well – the compartments are edited in the row under the heads (HeadSlotsRow). A click on it there ends only
 * the mode (as every press outside the heads: in the web the mode's „click outside“ ends it at the press and marks it, natively
 * the field ends it itself) and creates nothing. Until then the field read „Fächer“ in the mode and opened the window here.
 * r13-u0 (N065, U-E5): the face („+ Element“) rests invisible and shows when its cell is revealed (addFieldReveal.ts: the
 * mouse over the cell, a tap on it at the touch), under the keyboard focus and always with a screen reader – in about 90 ms, out
 * in about 160 ms (core addFaceTarget); while a card is lifted no face shows, only the armed cell's delete zone. Place, size and
 * hit area never change. At the touch a press on a field that was not showing when the finger went down only reveals it (and
 * clears the selection like a tap on the cell); a press on a shown one creates.
 * r13-g11 (V393, V410; G11-E1 to E7): the strip holds two
 * buttons side by side – „+ Aufgabe“ left, „+ Termin“ right, their faces 4 px apart; their hit areas meet in the middle of that
 * gap (each takes half of it as padding), so no point of the strip hits neither. Place, height, hit area, the reveal, the one
 * delete zone over the whole strip and the edit mode stay as they were: the mappers are the same four (the faces' fade is one
 * mapper for both faces – on their row until r14-gf5, see below) and read the same single SharedValues; each button has its own hover and
 * press (Pressable state, no render of this field). What the faces show is the board's one answer for the column width
 * (`faces`, core addFieldFaces): A both with text, B „+ Termin“ only its symbol (28 px, at the touch 44 px), C both symbols only.
 * „+ Termin“ creates an appointment (`kind` 'event', „Neuer Termin“) the same way as „+ Aufgabe“ a task.
 * r14-gf5 (N214;
 * diagnosis anlegen-touch): the fade sits on each button's face, never on the buttons or the row that holds them – iOS takes a
 * view whose alpha is below 0.01 out of the hit test with its whole subtree, so with the row at opacity 0 the lower 43 of 72 px
 * of an empty cell were dead on the iPad (the browser hits such elements, the tests stayed green). Both faces share the one
 * mapper; the buttons stay at full opacity and hit at rest (tests/components/anlegenTouch.test.tsx, expectHitTestable).
 * r14-al1 (E40, E47; N283, N214): stage B is gone – two equal halves „Aufgabe“ (the task's circle) and „Termin“ (the
 * appointment's calendar), with text or both bare. In the chosen area (a cell, or one of its compartments – the new item goes
 * there) they are two framed buttons; pointed at with the mouse the quiet face as before. The box is the buttons' target – with
 * the mouse 28 px, at the touch 44 as before –, the face stands on the strip's foot (core addFieldBox); the delete zone stays on
 * the strip.
 */
function AddFieldImpl({ index, x, width, theme, touch, week, columnId, column, faces, onAddItem, onDeselect, columnName }: AddFieldProps) {
  useRenderProbe('AddField');
  const cellKey = addCellKey(week, columnId);
  /**
   * Nachbesserung r14-al1 (R14-AL1-B2, R14-AL1-G7): the focus came from the keyboard (web `:focus-visible`) – only then the focused
   * face fills. A tap on the hidden field (web, touch) leaves the focus on the button it hit: grey beside a white neighbour, it read
   * as chosen in advance. Renders this field only at a focus or blur.
   */
  const [keyFocus, setKeyFocus] = useState(false);
  /** Whether the face showed when the finger went down (the touch press creates only then). */
  const shownAtPressIn = useRef(false);
  /** r14-al1: the area chosen when the press began – a compartment of this cell takes the new item. */
  const areaAtPressIn = useRef('');
  // r14-al1 (E47): this cell holds the chosen area – its buttons framed („zwei gleich große Knöpfe“); only the fields that gain or
  // lose the area render (a store selector), never per move
  const chosenHere = useChosenArea((s) => areaInCell(s.area, cellKey));
  // single SharedValues from the drag context – never the whole object in a worklet (rule 3)
  const { deleteCell, deleteHover } = useDragShared();
  // the column's offset while a head is dragged (r12s/p12): the field rides with its column, above the neighbours when lifted
  const { shift, lift } = column;
  const placeStyle = useAnimatedStyle(() => ({ zIndex: lift.value === 1 ? 3 : 0, transform: [{ translateX: shift.value }] }));
  // colour as a string into the worklet, not the theme object
  const zoneFill = theme.c.bad;
  // inputs: the pointed cell (mouse), the chosen area (r14-al1), the focused field, the screen reader and the armed cell – each
  // changes at a cell change or a tap, never per move
  const restStyle = useAnimatedStyle(() => {
    const armed = deleteCell.value;
    const shown = addRevealKey.value === cellKey || areaInCell(chosenArea.value, cellKey) || addFocusKey.value === cellKey;
    const t = addFaceTarget(shown, armed === index, armed >= 0, screenReaderOn.value === 1);
    if (!WEB) return { opacity: withTiming(t.opacity, { duration: t.durationMs }) };
    // the step's duration in the same style write as its end value: the browser takes the new duration for this transition
    return FADES_ON ? { opacity: t.opacity, transitionDuration: `${t.durationMs}ms` } : { opacity: t.opacity };
  });
  const zoneStyle = useAnimatedStyle(() => {
    const target = deleteCell.value === index ? 1 : 0;
    return {
      opacity: WEB ? target : withTiming(target, { duration: DELETE_ZONE_FADE_MS }),
      backgroundColor: deleteHover.value === index ? zoneFill : 'transparent',
    };
  });
  // the hovered zone's face (P05-B6): solid edge, bin and „Löschen“ in badContrast over the filled zone
  const hoverStyle = useAnimatedStyle(() => ({ opacity: deleteHover.value === index ? 1 : 0 }));
  const onPressIn = useCallback(() => {
    // read before anything of this press can change it (the focus a tap gives the field does not count: focusIsVisible)
    areaAtPressIn.current = chosenArea.value;
    shownAtPressIn.current = addRevealKey.value === cellKey || areaInCell(areaAtPressIn.current, cellKey) || addFocusKey.value === cellKey || screenReaderOn.value === 1;
  }, [cellKey]);
  // the keyboard focus on either button shows the face (requirement 2; r13-g11 requirement 4); one focused field at a time
  const onFocus = useCallback(
    (e: unknown) => {
      const visible = focusIsVisible(e);
      focusAddField(cellKey, visible);
      setKeyFocus(visible);
    },
    [cellKey],
  );
  const onBlur = useCallback(() => {
    blurAddField(cellKey);
    setKeyFocus(false);
  }, [cellKey]);
  const press = useCallback(
    (e: GestureResponderEvent, kind: KindChoice) => {
      // in the edit mode a click here ends only the mode (r12fs/fs4); in the web the mode's „click outside“ has ended it already and
      // marked the press – consumeDismissTap below takes that mark
      const editor = useColumnsEditor.getState();
      if (editor.active) {
        editor.setActive(false);
        return;
      }
      // at the touch a field nobody could see only chooses its cell (r14-al1, E40 (1), E47: the first tap chooses the area and
      // shows „Aufgabe“ and „Termin“; until then r13-u0 U-E5 (2) „reveals“); a tap that ended the column edit mode or a column
      // name only ends that
      if (addFieldPress(touch, shownAtPressIn.current) === 'select') {
        if (consumeDismissTap(true)) return;
        if (freeTap(e.nativeEvent.pageX, e.nativeEvent.pageY, onDeselect) && mayChooseArea()) chooseArea(cellKey);
        return;
      }
      // every click adds one more (r12s/p10, N044; before, the second click of a double click added nothing, D17): a title
      // edit running in a card – the previous new item's, say – ends with it and is saved, the new item opens next. r14-al1: into
      // the compartment chosen in this cell; the area goes with it (E47) – at the
      // touch the next tap on the hidden buttons chooses again, so a quick double tap makes one item (Abnahme (e)); the mouse's
      // pointing keeps the buttons in view, every click one more (N044)
      if (consumeDismissTap(true)) return;
      const slotId = areaSlotId(areaAtPressIn.current, cellKey);
      clearArea();
      onAddItem(week, columnId, slotId, kind);
    },
    [onAddItem, onDeselect, touch, week, columnId, cellKey],
  );
  const onPressTask = useCallback((e: GestureResponderEvent) => press(e, 'task'), [press]);
  const onPressEvent = useCallback((e: GestureResponderEvent) => press(e, 'event'), [press]);
  // web tooltips with the keys (G11-E4; a bare symbol always names itself, G3)
  const taskTitle = useWebTitleRef<View>(undefined, ADD_TASK_TOOLTIP);
  const eventTitle = useWebTitleRef<View>(undefined, ADD_EVENT_TOOLTIP);
  // r14-al1 (core addFieldBox): the box is the buttons' target (mouse 28, touch 44 as before), the face stands on the strip's foot
  const box = addFieldBox(touch);
  const buttonStyle = { paddingBottom: box.faceBottom };
  // the focus counts only when it came from the keyboard (R14-AL1-B2)
  const shownFocus = (focused: boolean | undefined) => !!focused && keyFocus;
  const faceStyle = (hovered: boolean | undefined, pressed: boolean, focused: boolean | undefined) => [
    styles.addFace,
    { height: box.faceH },
    // r14-al1 (E47, the mock-up's buttons): in the chosen area two framed buttons of the app's controls (controlBg); pointed at
    // with the mouse (or focused, or for a screen reader) the quiet face as before – r13-u9 (U-E13) no edge, the fill under the
    // pointer or the keyboard focus (controlHover), pressed controlPressed; one 1-px edge in both, so nothing moves. Nachbesserung
    // r14-al1 (R14-AL1-G5: the buttons were the quietest mark of the chosen area – light a white face on the white tone with a
    // 1.6:1 edge, dark a ghost edge): the edge of the fields and chips (controlEdge, ≥ 3:1 on the raised tone in both themes,
    // WCAG 1.4.11; the details' chips since r14-dz E45) – the ring stays the strongest mark, the two buttons read as buttons
    chosenHere
      ? { borderColor: theme.c.controlEdge, backgroundColor: pressed ? theme.c.controlPressed : hovered || shownFocus(focused) ? theme.c.controlHover : theme.c.controlBg }
      : { borderColor: 'transparent', backgroundColor: pressed ? theme.c.controlPressed : hovered || shownFocus(focused) ? theme.c.controlHover : 'transparent' },
  ];
  // r14-gf5 (R14-GF5-G1): on the raised tone of the chosen area (and at the touch with a screen reader, on the lane) ink2 – muted
  // would stay below 4.5:1 on that tone; framed, the words in ink (the mock-up). r14-bf (P62): ink2 with the mouse too – pointed at,
  // the thin 12-px words in muted came to 3.7:1 (light) and 4.2:1 (dark) as painted; the button under the pointer shows by its fill
  const iconInk = theme.c.ink2;
  const textInk = chosenHere ? theme.c.ink : iconInk;
  const textFont = chosenHere ? FONT.uiSemibold : FONT.uiMedium;
  // the symbols only where symbol and word fit (A) or no word fits (C); W: the words alone (R14-AL1-G3)
  const symbols = faces !== 'W';
  const words = faces !== 'C';
  return (
    // glides with its cell when the columns' places change (details panel, window, an undone column move; r12s/p12) – before,
    // the field stood at its new place at once while the cell beside it was still gliding
    <Animated.View style={[styles.addHit, CELL_SLIDE, { left: x + CELL_PADDING, width: width - 2 * CELL_PADDING, height: box.hitH, bottom: box.bottom }, placeStyle]} {...addMark(week, columnId, faces)}>
      {/* the two buttons, always at full opacity (r14-gf5); their faces fade together (one mapper) – Tab order: the cards, then
          „Aufgabe“, then „Termin“; r14-al1: equal halves with the symbols the elements carry (circle, calendar) */}
      <View style={styles.addRow}>
        <Pressable ref={taskTitle} onPress={onPressTask} onPressIn={onPressIn} onFocus={onFocus} onBlur={onBlur} accessibilityRole="button" accessibilityLabel={addButtonLabel('task', columnName, week)} style={[styles.addButton, styles.addButtonLeft, styles.addHalf, buttonStyle]} {...ADD_TASK_MARK}>
          {({ hovered, pressed, focused }: HoverState) => (
            <Animated.View style={[faceStyle(hovered, pressed, focused), REST_FADE, restStyle]} {...ADD_FACE_MARK.task}>
              {symbols ? <Circle size={ADD_ICON_PX} color={iconInk} strokeWidth={2} /> : null}
              {words ? <Text style={[styles.addButtonText, { fontFamily: textFont, color: textInk }]}>{ADD_TASK_TEXT}</Text> : null}
            </Animated.View>
          )}
        </Pressable>
        <Pressable ref={eventTitle} onPress={onPressEvent} onPressIn={onPressIn} onFocus={onFocus} onBlur={onBlur} accessibilityRole="button" accessibilityLabel={addButtonLabel('event', columnName, week)} style={[styles.addButton, styles.addButtonRight, styles.addHalf, buttonStyle]} {...ADD_EVENT_MARK}>
          {({ hovered, pressed, focused }: HoverState) => (
            <Animated.View style={[faceStyle(hovered, pressed, focused), REST_FADE, restStyle]} {...ADD_FACE_MARK.event}>
              {symbols ? <Calendar size={ADD_ICON_PX} color={iconInk} strokeWidth={2} /> : null}
              {words ? <Text style={[styles.addButtonText, { fontFamily: textFont, color: textInk }]}>{ADD_EVENT_TEXT}</Text> : null}
            </Animated.View>
          )}
        </Pressable>
      </View>
      {/* the delete zone over the whole strip (r12s/p05; r13-g11: one zone over both buttons) – where the strip always stood */}
      <Animated.View style={[styles.addField, styles.zone, { bottom: box.stripBottom, borderColor: theme.c.bad }, ZONE_FADE, zoneStyle]} {...ZONE_A11Y} {...zoneMark(week, columnId)}>
        <Trash2 size={13} color={theme.c.bad} strokeWidth={2.2} />
        {width >= 150 ? <Text style={[styles.addText, { fontFamily: FONT.uiMedium, color: theme.c.bad }]}>Löschen</Text> : null}
      </Animated.View>
      <Animated.View style={[styles.addField, styles.zone, styles.zoneHover, { bottom: box.stripBottom, borderColor: theme.c.bad }, REST_FADE, hoverStyle]} {...ZONE_A11Y}>
        <Trash2 size={13} color={theme.c.badContrast} strokeWidth={2.2} />
        {width >= 150 ? <Text style={[styles.addText, { fontFamily: FONT.uiMedium, color: theme.c.badContrast }]}>Löschen</Text> : null}
      </Animated.View>
    </Animated.View>
  );
}

interface SlotFrameProps {
  /** Index of the cell in the board geometry (as CellBackground): the frame follows that cell's frames during a drag. */
  index: number;
  /** Compartment index in the cell (= its section). */
  section: number;
  slot: ColumnSlot;
  /** The name on its side (r13-u7: in „Wochentage“ with the row's date, „Mi 28.“ – slotFrameLabel). */
  label: string;
  /** Its day is today (r13-u7: the name a step stronger, ink and semibold – no new colour). */
  today: boolean;
  x: number;
  width: number;
  /** Start geometry (relative to the row), from the layout – afterwards the frame follows BoardGeometry (no render). */
  initialY: number;
  initialH: number;
  /** A past week (r12s/p07): the hollow takes the past lane's step (slotFillPast). */
  isPast: boolean;
  /** r13-u9: the current week – the hollow takes the band's step (slotFillCurrent). */
  isCurrent: boolean;
  theme: Theme;
  week: IsoWeek;
  columnId: Id;
  column: ColumnMotionValues;
  /** r13-u8 (U8 requirement 7): the folded last stage of a past project cell holds this many done tasks (0 = not folded). */
  folded?: number;
  /** r13-u9: the compartment holds no card in the rest layout (its first face: the narrow row with its name across). */
  emptyAtRest?: boolean;
}

/**
 * A compartment in a cell – a hollow („Mulde“, r12fs/fs2, N056 point 7
 * V289a, FS-E5, G5): a
 * quiet sunken fill in the lane (slotFill, in a past week slotFillPast; ≈ 1.05–1.07:1 against the lane), no visible edge at
 * rest (1 px, transparent, so the hover moves nothing), corners like the cards in it (RADIUS.card); its name small (TYPE.eyebrow,
 * muted) on its side in the strip on the left. While a drag targets it: accent edge on the accent wash, like the cell. No „+“
 * (until r12fs/fs2 an empty one had a quiet „+“ that created a card in it): „+ Element“ creates without a compartment, a double
 * tap on a frame reaches the cell below and does the same; `N` and „Duplizieren“ create beside the selected card, in its
 * compartment (W25). Top and height follow the cell's frames in BoardGeometry with the rows' spring (a card entering a
 * compartment makes it and the ones below move; layoutSnap = at once) – the mapper's inputs are the geometry, the drag target
 * and the column's offset, never per frame. The frame takes no pointer (the cell below keeps its taps).
 * r13-u9 (N073 question 16, U-E13; VORGABE r13-u9a §1): while the compartment holds no card – at rest, and in a drag's
 * geometry (its last card dragged out, or none dragged in) – it is one narrow row with its name across (SLOT_EMPTY_H, corner
 * RADIUS.block; the drag's target cell opens it to the drop height, the name stays at its top); with cards the name stands on its
 * side as before. One text node switches between both faces in the UI thread at a target change (across), never per frame. The
 * hollow is the cell's card column widened by 4 px (SLOT_EDGE; before CELL_PADDING 8), its corner with cards RADIUS.slot (12 =
 * the card's 8 + the inset 4; before 8), in the current week the band's step (slotFillCurrent). The folded „Done“ is a narrow row
 * as well (r13-u9, R13-U9-B1; at the touch 44 px, foldHeight).
 */
function SlotFrameImpl({ index, section, slot, label, today, x, width, initialY, initialH, isPast, isCurrent, theme, week, columnId, column, folded = 0, emptyAtRest = false }: SlotFrameProps) {
  useRenderProbe('SlotFrame');
  // single SharedValues (rule 3)
  const { geometry, layoutSnap, layoutStep, hoverCell, hoverSection } = useDragShared();
  const { shift, lift } = column;
  const top = useSharedValue(initialY);
  const height = useSharedValue(initialH);
  // r13-u9: 1 = no card in the compartment (the name across), and 1 = a narrow row (the small corner)
  const across = useSharedValue(emptyAtRest ? 1 : 0);
  const narrow = useSharedValue(emptyAtRest && initialH <= SLOT_EMPTY_H + 0.25 ? 1 : 0);
  useAnimatedReaction(
    () => {
      const g = geometry.value;
      const c = g !== null && index < g.cells.length ? g.cells[index] : undefined;
      const ys = c === undefined ? undefined : c.frameYs;
      const hs = c === undefined ? undefined : c.frameHs;
      if (ys === undefined || hs === undefined || section >= ys.length) return -1;
      const secs = c === undefined ? undefined : c.sections;
      const empty = secs !== undefined && section < secs.length && secs[section] === 0 ? 1 : 0;
      // one number for all three (ys and hs are whole pixels or halves; rows are far below 10⁶ px)
      return (Math.round(ys[section] * 2) * 1e7 + Math.round(hs[section] * 2)) * 2 + empty;
    },
    (code, prev) => {
      if (code < 0 || code === prev) return;
      const empty = code % 2;
      const base = (code - empty) / 2;
      const y = Math.floor(base / 1e7) / 2;
      const h = (base % 1e7) / 2;
      if (empty !== across.value) across.value = empty;
      const row = empty === 1 && h <= SLOT_EMPTY_H + 0.25 ? 1 : 0;
      if (row !== narrow.value) narrow.value = row;
      if (prev === null || layoutSnap.value === 1) {
        top.value = y;
        height.value = h;
        return;
      }
      // r14-ws (E36): in the chosen card's week step the step's curve and time, as the cards and rows
      if (y !== top.value) top.value = layoutMove(y, layoutStep.value);
      if (h !== height.value) height.value = layoutMove(h, layoutStep.value);
    },
    [index, section],
  );
  // colours as strings into the worklet, not the theme object; at rest the hollow's fill and no visible edge (G5)
  const hoverFill = theme.c.accentWash;
  const hoverEdge = theme.c.accent;
  const restFill = isPast ? theme.c.slotFillPast : isCurrent ? theme.c.slotFillCurrent : theme.c.slotFill;
  // r14-gf5 (R14-GF5-G2): in the tapped cell (the same one SharedValue as the cell's tone) the hollow has no fill of its own – the
  // cell rises as one surface; with its fill it stood as a dark island in it. r14-al1 (E47): the chosen area – with the mouse too;
  // a chosen compartment takes the raised tone itself and its own ring (the cell's own ring stays off then). Nachbesserung r14-al1
  // (R14-AL1-G4: a chosen project cell lost its stages' surfaces – „Do“ and „Done“ stood loose on the raised tone): in the chosen
  // cell the hollow sinks one step below the raised tone (surface2: in both themes the step below laneRaised, ≈ 1.1:1 as the hollow
  // below its lane) – its surface stays, no dark island; R14-AL1-B4: a chosen compartment rises alone (the cell keeps its tone)
  const cellKey = addCellKey(week, columnId);
  const frameKey = addAreaKey(week, columnId, slot.id);
  const chosenFill = theme.c.laneRaised;
  const sunkFill = theme.c.surface2;
  // r14-gl7 (KP-1 step 0): place and height in a style of their own, apart from the look and the motion (no partial updates in
  // Reanimated: one layout value in the same style sent each frame of a column's shift through the shadow tree's commit)
  const frameBox = useAnimatedStyle(() => ({ top: top.value, height: height.value }));
  const frameStyle = useAnimatedStyle(() => {
    const hover = hoverCell.value === index && hoverSection.value === section;
    const area = chosenArea.value;
    return {
      // the narrow row like „+ Element“ (6), an open or filled hollow round its cards (12)
      borderRadius: narrow.value === 1 ? RADIUS.block : RADIUS.slot,
      borderColor: hover ? hoverEdge : 'transparent',
      backgroundColor: hover ? hoverFill : area === frameKey ? chosenFill : area === cellKey ? sunkFill : restFill,
      zIndex: lift.value === 1 ? 2 : 0,
      transform: [{ translateX: shift.value }],
    };
  });
  // the chosen compartment's ring (E47), over the frame's 1-px edge, with the frame's corner less nothing (it lies on the edge)
  const ringStyle = useAnimatedStyle(() => ({
    opacity: chosenArea.value === frameKey && !(hoverCell.value === index && hoverSection.value === section) ? 1 : 0,
    borderRadius: narrow.value === 1 ? RADIUS.block : RADIUS.slot,
  }));
  // the name on its side: a box as long as the name, turned by −90° around its centre, at the top of the label strip
  // (measured in the medium face; today's semibold is a hair wider: 2 px more, which the frame's reserve „Mi 00.“ holds)
  // r13-u8: an empty frame as tall as its name (Board: name + 2 × SLOT_LABEL_PAD) gives the box its 2 px of air too – before, the
  // box was capped 2 px short and a short name ellipsized („Pl…“ for „Plan“). r13-u9: no cap by the start height any more – the
  // name stands on its side only while the frame holds cards, and such a frame is at least name + 2 × SLOT_LABEL_PAD tall
  // (slotMinHeights); an empty one shows it across
  const nameW = slotNameBoxWidth(label, today);
  const left = x + SLOT_EDGE;
  const frameW = width - 2 * SLOT_EDGE;
  // r13-u9: the name across, 8 px from the hollow's left edge, in the middle of the narrow row (the text box is the name + 2 as on
  // its side, its centred text 1 px in; left counts inside the 1-px edge) – at most the hollow's width less 8 on each side
  const acrossW = Math.min(nameW, frameW - 2 * SLOT_NAME_ACROSS_LEFT);
  // r14-gf5 (R14-GF5-G1/G2): on the raised tone of the tapped cell the name one step stronger (ink2) – muted would stay below 4.5:1
  const nameInk = theme.c.muted;
  const nameInkRaised = theme.c.ink2;
  // r14-gl7 (KP-1 step 0): box and colour (neither on Reanimated's synchronous path) apart from the turn
  const nameStyle = useAnimatedStyle(() => {
    const area = chosenArea.value;
    const color = area === cellKey || area === frameKey ? nameInkRaised : nameInk;
    return across.value === 1
      ? { color, width: acrossW, left: SLOT_NAME_ACROSS_LEFT - 2, top: (SLOT_EMPTY_H - 2 - LINE.eyebrow) / 2 }
      : { color, width: nameW, left: (SLOT_LABEL_W - 2) / 2 - nameW / 2, top: SLOT_LABEL_PAD - 1 + nameW / 2 - LINE.eyebrow / 2 };
  });
  const nameTurn = useAnimatedStyle(() => ({ transform: [{ rotate: across.value === 1 ? '0deg' : '-90deg' }] }));
  if (folded > 0) {
    // r13-u8: the folded „Done“ of a past week – its name and number across the hollow, a tap opens it; r13-u9: a narrow row, its
    // text 8 px in, the face over the whole frame (border included: at the touch the full 44 px)
    const text = stageFoldLabel(slot, folded);
    return (
      <Animated.View style={[styles.slotFrame, styles.slotFolded, CELL_SLIDE, { left, width: frameW }, frameBox, frameStyle]} {...slotMark(week, columnId, slot.id, false)}>
        <Pressable
          onPress={() => openStageFold(week, columnId)}
          accessibilityRole="button"
          accessibilityLabel={`${slot.label} aufklappen, ${folded} erledigt`}
          hitSlop={4}
          style={({ hovered }: HoverState) => [styles.foldFace, hovered ? { backgroundColor: theme.c.controlHover } : null]}
          {...(Platform.OS === 'web' ? { dataSet: { stagefold: `${week}/${columnId}` } } : {})}
        >
          <Text numberOfLines={1} style={[styles.foldText, { fontFamily: FONT.uiMedium, color: theme.c.ink2 }]}>
            {text}
          </Text>
        </Pressable>
      </Animated.View>
    );
  }
  return (
    <Animated.View style={[styles.slotFrame, CELL_SLIDE, { left, width: frameW }, frameBox, frameStyle]} {...slotMark(week, columnId, slot.id, today)}>
      {today ? (
        <TodayName label={label} nameW={nameW} acrossW={acrossW} index={index} top={top} height={height} across={across} theme={theme} />
      ) : (
        <AnimatedText numberOfLines={1} style={[styles.slotLabel, { fontFamily: FONT.uiMedium }, nameStyle, nameTurn]}>
          {label}
        </AnimatedText>
      )}
      <Animated.View style={[styles.slotRing, { borderColor: theme.c.accent }, REST_FADE, ringStyle]} {...ringMark(frameKey)} />
    </Animated.View>
  );
}

interface TodayNameProps {
  label: string;
  nameW: number;
  acrossW: number;
  /** Index of the cell in the board geometry (its row's top in content coordinates). */
  index: number;
  top: SharedValue<number>;
  height: SharedValue<number>;
  across: SharedValue<number>;
  theme: Theme;
}

/**
 * The name of today's compartment (R13-GK3-B8, R13-GK3-G4; SPEZ N187 §8.3
 *): while its row is scrolled up under the column heads, the name on its
 * side moves down by what is hidden – at most to the frame's foot (its pad below kept) – instead of reading „He…“. A transform of
 * the text only (the frame, its hit area and the cards stay); it follows the scroll on the UI thread, no render. Only today's
 * frames read the scroll (one per column of the current week); CSS sticky broke the hit tests of five specs (r13-gk3).
 */
function TodayName({ label, nameW, acrossW, index, top, height, across, theme }: TodayNameProps) {
  const { geometry, scrollY } = useDragShared();
  // r14-gl7 (KP-1 step 0): the box (changes only when the name turns) apart from the move that follows the scroll every frame
  const box = useAnimatedStyle(() =>
    across.value === 1
      ? { width: acrossW, left: SLOT_NAME_ACROSS_LEFT - 2, top: (SLOT_EMPTY_H - 2 - LINE.eyebrow) / 2 }
      : { width: nameW, left: (SLOT_LABEL_W - 2) / 2 - nameW / 2, top: SLOT_LABEL_PAD - 1 + nameW / 2 - LINE.eyebrow / 2 },
  );
  const style = useAnimatedStyle(() => {
    if (across.value === 1) return { transform: [{ translateY: 0 }, { rotate: '0deg' }] };
    const g = geometry.value;
    const cell = g !== null && index < g.cells.length ? g.cells[index] : undefined;
    // rows count from their own origin; the heads cover what lies above the scroll offset there (web: the sticky strip of the heads
    // is that origin's inset, natively the heads stand outside the scroll view) – and the name keeps its pad clear of the heads'
    // line (measured: without it the last letters touched the line)
    const hidden = cell === undefined ? -Infinity : scrollY.value - (cell.y + top.value) + SLOT_LABEL_PAD;
    const room = height.value - nameW - 2 * SLOT_LABEL_PAD;
    const shift = Math.max(0, Math.min(hidden, room));
    return { transform: [{ translateY: shift }, { rotate: '-90deg' }] };
  });
  return (
    <AnimatedText numberOfLines={1} {...TODAY_NAME_MARK} style={[styles.slotLabel, { fontFamily: FONT.uiSemibold, color: theme.c.ink }, box, style]}>
      {label}
    </AnimatedText>
  );
}

/** Web: today's compartment name (tests read its place). */
const TODAY_NAME_MARK = (Platform.OS === 'web' ? { dataSet: { todayname: '1' } } : {}) as object;

/**
 * The quiet line above a project's stages in the current week (r13-u8, U8 requirement 6): „2 offen aus KW 43 · holen“. Only „holen“
 * is a button (44 px tall at the touch through its hit slop); it brings the open tasks of the past weeks into this week, in their
 * stages, at the end – one undo entry (store fetchStageCarry). It moves with its column in the edit mode.
 */
function StageCarryLine({ text, x, width, height, touch, theme, columnId, column }: { text: string; x: number; width: number; height: number; touch: boolean; theme: Theme; columnId: Id; column: ColumnMotionValues }) {
  const { shift } = column;
  const move = useAnimatedStyle(() => ({ transform: [{ translateX: shift.value }] }));
  // r13-g23: at the touch „holen“ is a 44-px box reaching beyond the line (RN-Web has no hitSlop: in Safari on the iPad it was
  // 32 × 16 px) – the line keeps its height, nothing in the layout moves
  const slop = touch ? 0 : 2;
  return (
    // r13-u9: from the hollows' top edge (SLOT_EDGE), left-aligned with the cards in a frame
    <Animated.View style={[styles.carry, CELL_SLIDE, { left: x + SLOT_EDGE + SLOT_LABEL_W, width: width - 2 * SLOT_EDGE - SLOT_LABEL_W, top: SLOT_EDGE, height }, move]} {...(Platform.OS === 'web' ? { dataSet: { stagecarry: columnId } } : {})}>
      <Text numberOfLines={1} style={[styles.carryText, { fontFamily: FONT.ui, color: theme.c.muted }]}>
        {`${text} · `}
      </Text>
      <Pressable
        onPress={() => void useAppStore.getState().fetchStageCarry(columnId)}
        accessibilityRole="button"
        accessibilityLabel={`${text} holen`}
        hitSlop={{ top: slop, bottom: slop, left: touch ? 0 : 6, right: touch ? 0 : 6 }}
        style={touch ? [styles.carryButtonTouch, { marginVertical: (height - ADD_FIELD_HIT) / 2 }] : styles.carryButton}
      >
        {({ hovered }: HoverState) => <Text style={[styles.carryText, styles.carryVerb, { fontFamily: FONT.uiSemibold, color: theme.c.ink2 }, hovered ? styles.carryHover : null]}>holen</Text>}
      </Pressable>
    </Animated.View>
  );
}

const SlotFrame = memo(SlotFrameImpl, (a, b) => {
  // memo without the start geometry: afterwards the frame follows the geometry (as Card)
  for (const key of Object.keys(b) as (keyof SlotFrameProps)[]) {
    if (key === 'initialY' || key === 'initialH') continue;
    if (a[key] !== b[key]) return false;
  }
  return Object.keys(a).length === Object.keys(b).length;
});

/** Exported for its component test (tests/components/AddField.test.tsx); the board mounts it only through WeekRow. */
export const AddField = memo(AddFieldImpl);

interface FreeBandProps {
  /** Index of the cell in the board geometry (as CellBackground). */
  index: number;
  x: number;
  width: number;
  theme: Theme;
  column: ColumnMotionValues;
  /** r13-g21: its cell (web mark `data-freeband`, counted per row by tests/web/fach-heute.spec.ts). */
  week: IsoWeek;
  columnId: Id;
}

/** Web mark of a band „Allgemein“ (r13-g21): `data-freeband="<week>/<column id>"`. */
const freeBandMark = (week: IsoWeek, columnId: Id): object => (Platform.OS === 'web' ? { dataSet: { freeband: `${week}/${columnId}` } } : {});

/**
 * The quiet name of the band „Allgemein“ (r12fs/fs2, N056 point 5, FS-E4): while a
 * drag opens the band below the frames of this cell (its „Allgemein“ empty, the band's height in the geometry), „Allgemein“ shows
 * small and muted in the middle of it, so the target has a name; hidden at rest and as soon as a card stands there. Place and
 * opacity follow BoardGeometry (top with the rows' spring, like SlotFrame) – the mappers run at a target change, never per frame;
 * no render. The band itself is the cell's own area (CellBackground shows the drag's hover there).
 */
function FreeBandImpl({ index, x, width, theme, column, week, columnId }: FreeBandProps) {
  useRenderProbe('FreeBand');
  // single SharedValues (rule 3)
  const { geometry, layoutSnap, layoutStep } = useDragShared();
  const { shift, lift } = column;
  const top = useSharedValue(0);
  const shown = useSharedValue(0);
  useAnimatedReaction(
    () => {
      const g = geometry.value;
      const c = g !== null && index < g.cells.length ? g.cells[index] : undefined;
      const secs = c === undefined ? undefined : c.sections;
      if (c === undefined || secs === undefined || c.freeY === undefined || c.freeH === undefined) return -1;
      const open = c.freeH > 0 && secs[secs.length - 1] === 0 ? 1 : 0;
      // one number for place and state (freeY in whole or half pixels, rows far below 10⁶ px)
      return Math.round((c.freeY + (c.freeH - LINE.eyebrow) / 2) * 2) * 10 + open;
    },
    (code, prev) => {
      if (code < 0 || code === prev) return;
      const open = code % 10;
      const y = Math.floor(code / 10) / 2;
      shown.value = open;
      if (prev === null || prev < 0 || layoutSnap.value === 1 || open === 0) top.value = y;
      else if (y !== top.value) top.value = layoutMove(y, layoutStep.value);
    },
    [index],
  );
  // r14-gl7 (KP-1 step 0): the place apart from fade, layer and shift
  const place = useAnimatedStyle(() => ({ top: top.value }));
  const style = useAnimatedStyle(() => ({
    opacity: WEB ? shown.value : withTiming(shown.value, { duration: DELETE_ZONE_FADE_MS }),
    zIndex: lift.value === 1 ? 2 : 0,
    transform: [{ translateX: shift.value }],
  }));
  return (
    <Animated.View style={[styles.freeBand, REST_FADE, { left: x + CELL_PADDING, width: width - 2 * CELL_PADDING }, place, style]} {...ZONE_A11Y} {...freeBandMark(week, columnId)}>
      <Text numberOfLines={1} style={[styles.freeBandText, { fontFamily: FONT.uiMedium, color: theme.c.muted }]}>
        Allgemein
      </Text>
    </Animated.View>
  );
}

const FreeBand = memo(FreeBandImpl);

/**
 * Tisch unter der Zeile (KW-Spalte samt Beschriftung, Lücken zwischen den Lanes): ein Tipp hebt die Auswahl auf (D11). In a
 * past row it carries the band's table tone (`background`, r12s/p07), in the current week the band's (groundCurrent, r13-u9).
 * `frozenWidth` (r12s/p11): the KW column's frozen pane instead of the whole row's table – the same tap, opaque in `background`,
 * with the week's joint at its foot (`edge`, r13-u9: the row's joint lies under the pane).
 */
function TableTapImpl({ onDeselect, background, edge, frozenWidth, children }: { onDeselect: () => void; background?: string; edge?: string; frozenWidth?: number; children?: ReactNode }) {
  const gesture = useMemo(
    () =>
      Gesture.Tap()
        // r14-gf5 (requirement 2): no time limit, as on the cell (no hold competes on the table)
        .maxDuration(TAP_ANY_DURATION_MS)
        .maxDistance(TAP_SLOP_PX)
        .runOnJS(true)
        .onEnd((e, ok) => {
          if (!ok) return;
          // a tap beside the cells lets the chosen area go (r14-al1, E47; in the web the press's down has done it already)
          clearArea();
          freeTap(e.absoluteX, e.absoluteY, onDeselect);
        }),
    [onDeselect],
  );
  return (
    // r14-gl7 (KP-4): one touch-action for good, as the cell's (the sideways axis by the board's rule and the table's mark)
    <GestureDetector gesture={gesture} touchAction={FREE_SURFACE_TOUCH}>
      <View style={[frozenWidth === undefined ? styles.table : [KW_FROZEN, { width: frozenWidth }], background ? { backgroundColor: background } : null, edge ? { borderBottomWidth: WEEK_JOINT_PX, borderBottomColor: edge } : null]} {...(frozenWidth === undefined ? TABLE_MARK : KW_PANE_MARK)}>
        {children}
      </View>
    </GestureDetector>
  );
}

const TableTap = memo(TableTapImpl);

function WeekRowImpl(props: WeekRowProps) {
  useRenderProbe('WeekRow');
  useMountProbe('WeekRow');
  const { row, rowIndex, cellX, columnWidth, kwWidth, columns, items, timeRanges, theme, density, isCurrent, isPast, yearOf, frozen, fadeIn, fadeIds, stepFrom, placeholderId, controller, motion, onSelect, onMeasured, onAddItem, addFaces, onDeselect, carries, folds } = props;
  // Auswahl wie das Tastatur-Heben: nur die Zeile, in der das ausgewählte Element liegt, liest seine Id – ein Auswahlwechsel
  // rendert die zwei betroffenen Zeilen (und darin die zwei Kasterl), nicht das Board (Befund messer-details-leiste-x4)
  const selectedItemId = useAppStore((s) => {
    const id = s.selectedItemId;
    return id && s.items[id]?.week === row.week ? id : undefined;
  });
  // Tastatur-Drag: Id des gehobenen Elements nur in der Zeile, in der es gerade liegt (Kopfkommentar)
  const liftedId = useAppStore((s) => {
    const id = s.keyboardLift?.itemId;
    return id && s.items[id]?.week === row.week ? id : undefined;
  });
  // today only in the current week (r13-u7: its day's compartment is marked) – a day change renders this row and the next only
  const today = useAppStore((s) => (isCurrent ? s.today : undefined));
  // the row's glide to a new geometry (r14-bf: layoutMotion useRowGlide, shared with the scroll bar's lane)
  const { top, height, shift } = useRowGlide(row.week, row.top, row.height, true);

  // r14-gl7 (KP-1 step 0): place and height apart from the shift (the same SharedValues; Reanimated sent the shift of a week step
  // through the shadow tree's commit with the layout values of the same style)
  const box = useAnimatedStyle(() => ({ top: top.value, height: height.value }));
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: shift.value }] }));
  // r14-ws (E36): the row's drawn top for its cards – the chosen card's week step starts from where it is drawn
  const rowMotion = useMemo<RowMotion>(() => ({ top, shift }), [top, shift]);

  const cellIndexBase = rowIndex * columns.length;

  // Grundlinie des KW-Labels auf der des ersten Kasterl-Titels: Zelle 8 + Rahmen 1 + Innenabstand − 1 (beide Texte 14/18; r14-wt:
  // the number 16 px on the same 18-px line – its baseline about 0.7 px lower, the row's height unchanged)
  const kwPaddingTop = CELL_PADDING + DENSITY[density].cardPaddingVertical;
  // r13-u9 (N061 V336, U-E13; VORGABE r13-u9a §3): the KW column a hair clearer – „KW 42“ of future weeks in ink (was ink2),
  // the date range in ink2 (was muted); past weeks unchanged (muted, BM-10)
  const kwLabelColor = isPast ? theme.c.muted : theme.c.ink;
  const kwRangeColor = isPast ? theme.c.muted : theme.c.ink2;
  // schmale KW-Spalte (D8): enger am Punkt, damit „KW 42 •“ in eine Zeile passt
  const narrow = kwWidth < KW_NARROW_BELOW;
  const kwTextLeft = narrow ? KW_TEXT_LEFT_NARROW : KW_TEXT_LEFT;
  const shortYear = kwYearLabel(row.week, kwWidth, yearOf);
  // r13-u9: the row's table tone – the past band (groundPast), the current week's band (groundCurrent), else the board's ground
  const tableTone = isPast ? theme.c.groundPast : isCurrent ? theme.c.groundCurrent : undefined;
  // r14-wt (E37, N267, N271): the week's joint at the row's foot – one 2-px line across the whole row in one tone for every
  // week (weekLine); until then a hairline in border, above and below the current week's band in borderCurrent (r13-u9)
  const joint = theme.c.weekLine;

  const kwCell = (
    <View style={[styles.kw, { width: kwWidth, paddingTop: kwPaddingTop, paddingLeft: kwTextLeft }]}>
      {/* the focus target is the label line, not the whole KW cell (as tall as the row): the ring frames "KW 41 •"; r13-u9: the 3-px
          mark on the left is gone – the band shows the week, without an edge (N042) */}
      <View style={[styles.kwLine, narrow ? styles.kwLineNarrow : null]} {...(isCurrent ? CURRENT_KW_FOCUS : null)}>
        {/* r14-wt (E37, N271): every week's number semibold, 16 px where „KW 53 •“ fits the column, in the
            narrow one 13 px as before (kwLabelSize); before only the current week was semibold, 14 px (narrow 13) */}
        <Text numberOfLines={1} style={[styles.kwLabel, { fontSize: kwLabelSize(kwWidth), fontFamily: FONT.monoSemibold, color: kwLabelColor }]}>
          {weekLabel(row.week)}
        </Text>
        {isCurrent ? <View style={[styles.todayDot, { backgroundColor: theme.c.accent }]} accessibilityLabel="Heute" /> : null}
        {/* r14-gl5 Sammelrunde (R14-GL5-G1): a week of another year names its year beside the label where it fits („KW 49 ’25“,
            the calendar head's form) – the row keeps the height of its neighbours */}
        {shortYear ? (
          <Text numberOfLines={1} style={[styles.kwYear, { fontFamily: FONT.ui, color: kwRangeColor }]} {...KW_YEAR_MARK}>
            {shortYear}
          </Text>
        ) : null}
      </View>
      {/* r14-gf15: the range in the first stage that fits the cell (core/layout/kwLabel), on at most two lines – the row is that
          tall (RowModel.minHeight); numberOfLines is the net, reached by no week. r14-gl5 (requirement 8): a week of another year
          ends in its year on a line of its own where it does not fit beside the label (the narrow column) – its net one line more */}
      <Text numberOfLines={yearOf ? 3 : 2} style={[styles.kwRange, { fontFamily: FONT.ui, color: kwRangeColor }]}>
        {kwRangeLabel(row.week, kwWidth, yearOf).text}
      </Text>
    </View>
  );

  return (
    // Zeile mit dem per Tastatur gehobenen Kasterl über den Nachbarzeilen: deren Kasterl verdeckten sonst den Lift-Schatten. r14-ws
    // (E36): so is the row of the chosen card – in a week step it glides into this row over the rows it passes (a step back comes
    // from a row below, later in the tree); at rest rows do not overlap, nothing changes on screen
    <Animated.View style={[styles.row, liftedId || selectedItemId ? styles.raised : null, box, style]} {...rowMark(row.week)}>
      <RowMotionContext value={rowMotion}>
      {/* KW-Beschriftung liegt auf dem Tisch: ein Tipp darauf hebt die Auswahl auf wie auf die freie Fläche. Sideways scroll
          (r12s/p11): the label stands in the frozen pane beside the table – the same tap, opaque in the row's table tone */}
      <TableTap onDeselect={onDeselect} background={tableTone}>
        {frozen ? null : kwCell}
      </TableTap>
      {frozen && SPLIT_AXES ? (
        // natively (P11-B9): the pane slides by +scrollX on the UI thread – at the board's left edge while the matrix scrolls
        <NativeKwPane width={kwWidth}>
          <TableTap onDeselect={onDeselect} background={tableTone ?? theme.c.ground} edge={joint} frozenWidth={kwWidth}>
            {kwCell}
          </TableTap>
        </NativeKwPane>
      ) : frozen ? (
        <TableTap onDeselect={onDeselect} background={tableTone ?? theme.c.ground} edge={joint} frozenWidth={kwWidth}>
          {kwCell}
        </TableTap>
      ) : null}
      {row.cells.map((cell, c) => (
        <CellBackground
          key={cell.columnId}
          index={cellIndexBase + c}
          x={cellX[c]}
          width={columnWidth}
          theme={theme}
          isPast={isPast}
          isCurrent={isCurrent}
          joint={joint}
          week={row.week}
          columnId={cell.columnId}
          column={motion.of(cell.columnId)}
          freeSection={cell.frameYs.length}
          slotColumn={cell.sections !== undefined ? columns[c] : undefined}
          onDeselect={onDeselect}
        />
      ))}
      {/* r13-u9: the week's joint – one line across the whole row (KW column, lanes and gaps), over the cells' fills; r14-wt: 2 px */}
      <View style={[styles.joint, { backgroundColor: joint }]} {...JOINT_MARK} />
      {/* compartment frames (r12s/p13) over the cell, under its cards; in „Wochentage“ with the row's date (r13-u7); only in a cell
          with compartments (r13-g21: a „Heute“ column has them in today's week only – every other cell is plain, no frame) */}
      {row.cells.flatMap((cell, c) => {
        if (cell.sections === undefined) return [];
        const mode = slotModeOf(columns[c]);
        return slotsOf(columns[c]).map((slot, s) => (
          <SlotFrame
            key={`slot-${cell.columnId}-${slot.id}`}
            index={cellIndexBase + c}
            section={s}
            slot={slot}
            // r13-g21 (G21-E1): „Heute · Mi 4.“, marked like today's day in „Wochentage“
            label={mode === 'today' ? todayFrameLabel(today) : slotFrameLabel(slot, mode, row.week)}
            today={mode === 'today' || (today !== undefined && slotDateIn(slot, mode, row.week) === today)}
            x={cellX[c]}
            width={columnWidth}
            initialY={cell.frameYs[s] ?? 0}
            initialH={cell.frameHs[s] ?? 0}
            emptyAtRest={(cell.sections?.[s] ?? 0) === 0}
            isPast={isPast}
            isCurrent={isCurrent}
            theme={theme}
            week={row.week}
            columnId={cell.columnId}
            column={motion.of(cell.columnId)}
            folded={s === slotsOf(columns[c]).length - 1 ? (folds?.[cell.columnId] ?? 0) : 0}
          />
        ));
      })}
      {/* r13-u8: „2 offen aus KW 43 · holen“ above a project's stages in the current week (its room: the cell's lead) */}
      {carries
        ? row.cells.map((cell, c) => {
            const text = carries[cell.columnId];
            const lead = (cell.frameYs[0] ?? SLOT_EDGE) - SLOT_EDGE;
            return text !== undefined && lead > 0 ? (
              <StageCarryLine key={`carry-${cell.columnId}`} text={text} x={cellX[c]} width={columnWidth} height={lead} touch={controller.isTouch} theme={theme} columnId={cell.columnId} column={motion.of(cell.columnId)} />
            ) : null;
          })
        : null}
      {/* the band „Allgemein“'s name while a drag opens it (r12fs/fs2), one per cell with compartments – a project has none (r13-u8) */}
      {row.cells.map((cell, c) =>
        cell.sections !== undefined && slotModeOf(columns[c]) !== 'stages' ? (
          <FreeBand key={`free-${cell.columnId}`} index={cellIndexBase + c} x={cellX[c]} width={columnWidth} theme={theme} column={motion.of(cell.columnId)} week={row.week} columnId={cell.columnId} />
        ) : null,
      )}
      {row.cells.flatMap((cell, c) =>
        cell.slots.map((slot) => {
          const item = items[slot.itemId];
          if (!item) return null;
          const column = columns[c];
          const columnMotion = motion.of(cell.columnId);
          // r14-ws (E36): the chosen card's week step mounts it here where it was drawn in its old row (the board then glides it)
          const start = stepFrom?.id === slot.itemId ? stepFrom : undefined;
          return (
            <Card
              key={slot.itemId}
              item={item}
              week={row.week}
              columnId={cell.columnId}
              // r13-g21 (G21-E2): an open task of an earlier day in „Heute“ reads „seit Mo“ (today's week only)
              since={today !== undefined && column?.slotMode === 'today' ? todaySince(item, today) : undefined}
              colShift={columnMotion.shift}
              colLift={columnMotion.lift}
              colorKey={column?.colorKey ?? 'blue'}
              columnName={column?.name}
              initialX={start ? start.x : cellX[c] + slot.x}
              initialY={start ? start.y : slot.y}
              initialW={start ? start.w : slot.width}
              initialH={start ? start.h : slot.height}
              fade={fadeIds?.has(slot.itemId) ? fadeIn : undefined}
              timeRanges={timeRanges}
              theme={theme}
              density={density}
              selected={selectedItemId === slot.itemId}
              placeholder={placeholderId === slot.itemId}
              lifted={liftedId === slot.itemId}
              controller={controller}
              onSelect={onSelect}
              onMeasured={onMeasured}
            />
          );
        }),
      )}
      {/* „+ Element“ nach den Kasterln: Tab erreicht zuerst die Kasterl einer Zeile, dann deren Anlege-Felder */}
      {row.cells.map((cell, c) => (
        <AddField
          key={`add-${cell.columnId}`}
          index={cellIndexBase + c}
          x={cellX[c]}
          width={columnWidth}
          theme={theme}
          touch={controller.isTouch}
          week={row.week}
          columnId={cell.columnId}
          column={motion.of(cell.columnId)}
          faces={addFaces}
          onAddItem={onAddItem}
          onDeselect={onDeselect}
          columnName={columns.find((k) => k.id === cell.columnId)?.name ?? ''}
        />
      ))}
      </RowMotionContext>
    </Animated.View>
  );
}

/**
 * memo without `fadeIn`/`fadeIds` and `stepFrom` (r14-ws): they matter only to the cards mounted in the render that brings cards
 * back or steps the chosen one into this row (every row renders
 * then – its layout changed); going back to undefined later must not render all rows (e.g. at the next lift).
 * r13-g23 (G23-E1): `row` by what it shows (sameRowShape) – a new layout object with the same cards, frames and band is the same
 * row; its top and height reach it on the UI thread (rowGeom). A new day renders the rows of the current (and last) week only.
 * r14-gl7 (KP-2): `items` only for the row's own cards (sameRowItems) – the store gives a new map at every change of any item, and a
 * card checked off rendered every mounted row (M8: 4 of 4); now the row with that card.
 */
function sameRowProps(a: WeekRowProps, b: WeekRowProps): boolean {
  for (const key of Object.keys(b) as (keyof WeekRowProps)[]) {
    if (key === 'fadeIn' || key === 'fadeIds' || key === 'stepFrom') continue;
    if (key === 'row' ? !sameRowShape(a.row, b.row) : key === 'items' ? !sameRowItems(a, b) : a[key] !== b[key]) return false;
  }
  return Object.keys(a).length === Object.keys(b).length;
}

/** r14-gl7 (KP-2): the same item objects for every card the row shows – the only items it reads (its slots' cards). */
function sameRowItems(a: WeekRowProps, b: WeekRowProps): boolean {
  if (a.items === b.items) return true;
  for (const cell of b.row.cells) for (const slot of cell.slots) if (a.items[slot.itemId] !== b.items[slot.itemId]) return false;
  return true;
}

export const WeekRow = memo(WeekRowImpl, sameRowProps);

/** R13-G23-B3: how far the touch box of „holen“ reaches left over „· “ (the dot and its space), and the word's gap after the dot. */
const CARRY_REACH = 12;
const CARRY_GAP = 3;

const styles = StyleSheet.create({
  row: { position: 'absolute', left: 0, right: 0 },
  raised: { zIndex: 1 },
  table: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  kw: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  // natively (r12s/p11): the frozen pane's place in the row, above its cells and cards
  kwPane: { position: 'absolute', left: 0, top: 0, bottom: 0, zIndex: 5 },
  kwLine: { flexDirection: 'row', alignItems: 'center', gap: KW_DOT_GAP },
  kwLineNarrow: { gap: KW_DOT_GAP_NARROW },
  // r14-wt: the size per column (kwLabelSize, TYPE.kwNumber or TYPE.chip), the line as before
  kwLabel: { lineHeight: KW_LABEL_LINE, fontVariant: ['tabular-nums'] },
  kwRange: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, marginTop: KW_RANGE_GAP },
  // R14-GL5-G1: the short year beside the label – the range's type on the label's line, KW_YEAR_GAP after it (the line's gap is
  // the dot's), 1 px down so its baseline sits on the label's (Inter 12 against JetBrains Mono 16 in an 18-px line)
  kwYear: { fontSize: TYPE.eyebrow, lineHeight: KW_LABEL_LINE, marginLeft: KW_YEAR_GAP - KW_DOT_GAP, marginTop: 1 },
  todayDot: { width: KW_DOT, height: KW_DOT, borderRadius: KW_DOT / 2 },
  // the foot keeps the joint's height (transparent at rest, the joint's colour while the column is lifted): nothing moves when it shows
  cell: { position: 'absolute', top: 0, bottom: 0, borderLeftWidth: 1, borderRightWidth: 1, borderBottomWidth: WEEK_JOINT_PX, borderBottomColor: 'transparent' },
  // r13-u9: the week's joint across the whole row (r14-wt: 2 px)
  joint: { position: 'absolute', left: 0, right: 0, bottom: 0, height: WEEK_JOINT_PX, pointerEvents: 'none' },
  // Trefferfläche des Anlege-Felds (am Touch 44 px), der sichtbare Streifen sitzt mittig darin; the wrapper places it and rides
  // with the column's offset (r12s/p12), the button fills it
  addHit: { position: 'absolute' },
  // r13-g11: the row of the two buttons fills the hit area; each button is as tall as it. The faces' gap is the buttons' inner
  // padding, half on each side, so the two hit areas meet without a gap (G11 requirement 1). r14-al1: the face stands on the
  // strip's foot (paddingBottom, core addFieldBox), equal halves
  addRow: { flex: 1, flexDirection: 'row' },
  addButton: { justifyContent: 'flex-end' },
  addButtonLeft: { paddingRight: ADD_FACES_GAP / 2 },
  addButtonRight: { paddingLeft: ADD_FACES_GAP / 2 },
  addHalf: { flex: 1, flexBasis: 0, minWidth: 0 },
  // r14-al1 (E47): a button's face – the app's control corner (r14-fm1, N309: RADIUS.control, no longer the cards'), one solid
  // 1-px edge
  addFace: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderRadius: RADIUS.control },
  addButtonText: { fontSize: ADD_BUTTON_FONT, lineHeight: LINE.chip },
  // r14-al1 (E47 „Akzentkante innen (keine Layoutänderung)“, core AREA_RING): the chosen cell's ring, inside its edges and above
  // the week's line; it takes no pointer
  areaRing: { position: 'absolute', left: AREA_RING.inset, right: AREA_RING.inset, top: AREA_RING.inset, bottom: AREA_RING.inset, borderWidth: AREA_RING.width, borderRadius: RADIUS.card, pointerEvents: 'none' },
  // a chosen compartment's ring over the frame's own 1-px edge (its border box), the frame's corner
  slotRing: { position: 'absolute', left: -1, right: -1, top: -1, bottom: -1, borderWidth: AREA_RING.width, pointerEvents: 'none' },
  addField: {
    height: ADD_FIELD_H,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: RADIUS.block,
  },
  addText: { fontSize: ADD_TEXT_FONT, lineHeight: LINE.eyebrow },
  // the delete zone lies exactly on the visible strip, never takes a pointer (the field's button stays the target)
  zone: { position: 'absolute', left: 0, right: 0, pointerEvents: 'none' },
  // the hovered zone's face over the filled zone (P05-B6): a solid edge instead of the dashed one
  zoneHover: { borderStyle: 'solid' },
  // compartments (r12s/p13): the frame is decoration (no pointer – the cell keeps its taps); a hollow since r12fs/fs2 – fill, an
  // edge that shows only as the drag's target; r13-u9: the corner from the frame's style (RADIUS.slot, a narrow row RADIUS.block)
  slotFrame: { position: 'absolute', borderWidth: 1, borderStyle: 'solid', borderRadius: RADIUS.slot, pointerEvents: 'none' },
  // r13-u8: a folded „Done“ takes the tap on its face (the hollow itself stays without one); r13-u9: a narrow row, the face over the
  // frame's border box (the whole 44 px at the touch), its text 8 px from the hollow's edge
  slotFolded: { pointerEvents: 'box-none' },
  foldFace: { position: 'absolute', left: -1, right: -1, top: -1, bottom: -1, borderRadius: RADIUS.block, justifyContent: 'center', paddingHorizontal: SLOT_NAME_ACROSS_LEFT, pointerEvents: 'auto' },
  foldText: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, letterSpacing: 0.2 },
  carry: { position: 'absolute', flexDirection: 'row', alignItems: 'center' },
  carryText: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, flexShrink: 1 },
  carryVerb: { flexShrink: 0 },
  carryButton: { flexShrink: 0, marginLeft: 4 },
  // R13-G23-B3: the 44-px box reaches left over „· “ (its padding lies on it) instead of beside the text – the line keeps for its
  // text more room than before the box: „holen“ 3 px after the dot (the text's trailing space collapses at the line's end), at
  // 820 „12 offen aus früheren Wochen“ stays whole
  carryButtonTouch: { flexShrink: 0, minWidth: ADD_FIELD_HIT, height: ADD_FIELD_HIT, marginLeft: -CARRY_REACH, paddingLeft: CARRY_REACH + CARRY_GAP, alignItems: 'flex-start', justifyContent: 'center' },
  carryHover: { textDecorationLine: 'underline' },
  // at least one line high (r14-rb1: with the system's text size up to MAX_FONT_SCALE the line is 19.2 – a box of 16 could drop it)
  slotLabel: { position: 'absolute', fontSize: SLOT_LABEL_FONT, lineHeight: LINE.eyebrow, minHeight: LINE.eyebrow, textAlign: 'center', letterSpacing: 0.2 },
  // Sammelrunde Los 1.0.2-A (R14-RB1-B1): minHeight like slotLabel – the system's text size (× 1.2) grows the band, at normal size 16
  freeBand: { position: 'absolute', minHeight: LINE.eyebrow, alignItems: 'center', pointerEvents: 'none' },
  freeBandText: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, letterSpacing: 0.2 },
});
