// Drag-Controller des Boards (Plan §5.6): Druck → Lift → Folgen → Hit-Test → Delta-Relayout im Worklet → Drop/Cancel-Feder.
// Der Ghost folgt dem Finger ohne Verzögerung; Nachbarn federn über Transform-Deltas; React rendert nur beim Lift (EIN
// Update: Ghost + gepinnte Quellzeile) und beim Drop.
//
// Drei Bedienarten (Plan §5.6/§6.7 Nr. 2, Runde 11 D4):
//   mouse – Desktop-Web: Pan ohne Haltezeit am ganzen Kasterl (minDistance 4, nur linke Maustaste)
//   touch – nativ: Pan nach der Haltezeit (250 ms, Regler im HUD) am ganzen Kasterl, blockiert den Scroll (Gesture.Native);
//           since r14-gf2 the shared hold gesture lifts (holdGesture.ts: a LongPress, then the pan takes over), no longer
//           activateAfterLongPress; a lift without an end is caught by the net (liftNet.ts)
//   grip  – Mobile-Web (der Name blieb aus der Zeit des 44-px-Griffs; r14-ks, E22, N236: kein Griff mehr): am Körper (pan-y,
//           seitwärts pan-x pan-y) hebt Halten wie nativ: ein Wischen vor Ablauf der Haltezeit scrollt (der Pan scheitert ab
//           15 px), danach verhindert der Hörer am Körper das Seiten-Scrollen (holdPageScroll.ts, touchmove preventDefault,
//           solange ein Drag läuft). Ein Stift (Pencil) hebt ohne Halten ab 4 px.
// Tipp-Regel (D4): Loslassen ohne Bewegung (< TAP_SLOP_PX) wählt aus, egal wie lange gedrückt wurde. Nach dem Heben gilt das
// seit r14-gf3 nur noch für die Maus (E1, N215-3): am Touch ist Loslassen ohne Ziel ein Abbruch (core/physics/liftRelease).
//
// Zustände (DragContext): idle → pressing (onBegin) → lifted (onStart) → dragging (erste Bewegung; erst dann Auto-Scroll)
// → dropping (onEnd mit Ziel) | cancelling (Esc, App-Pause, zweiter Finger, onEnd ohne Erfolg, kein Ziel) → idle.
// Ein Druck ohne Lift (Klick, Tipp, Scroll-Beginn) endet pressing → idle; ein Drag-Ende erkennt isDragFinished.
//
// Besitz: Frame-Schleife, Abbruch (Esc über cancelRequested, App-Pause, Aufräumen beim Unmount) und Auto-Scroll betreffen nur
// den eigenen Drag (`owning` vom Lift bis zum Aufräumen) bzw. den eigenen Druck (`ownPressId`) – Kalender und Handy-Board
// teilen denselben Kontext und können gleichzeitig montiert sein (Stack). Der Druckpunkt (downX/downY) gehört dem Kasterl in
// `downId`: drückt ein zweiter Finger während der Haltezeit ein anderes Kasterl, hat dessen Druck übernommen, und das erste
// hebt nicht mehr (sein Griff-Offset käme sonst vom fremden Finger).
//
// Worklet-Closures fangen nur einzelne SharedValues, nie das ganze `d` (DragShared, ~40 Werte): Reanimated nimmt jede
// SharedValue eines gefangenen Plain-Objects als Mapper-Eingabe (mappers.ts extractInputs), und jede Kasterl-Geste trüge
// beim Anlegen sonst den ganzen Kontext mit. Darum wird `d` unten einmal destrukturiert.
//
// Tastatur-Drag (Web, appStore.keyboardLift): der Zeiger gewinnt – ein Lift beendet ein Tastatur-Heben. Steht dessen
// Vorschau nicht am Ursprung, hebt der Griff nichts und beendet nur das Heben: der Abbruch stellt Lage und sortKeys her,
// die Geometrie änderte sich unter dem Drag, und das Kasterl montierte womöglich in seiner Ursprungszelle neu.
//
// Zielwechsel (Plan §5.4/§5.5): relayoutAffected rechnet nur die Zeilen von altem und neuem Ziel neu, immer von den Modellen
// beim Lift aus; applyRelayoutDelta schreibt Geometrie, Ziele, Zeilen und Mitten nur dort fort, wo sich etwas ändert.
// Unveränderte Einträge behalten ihre Identität, die Reaktionen ihrer Kasterl und Zeilen bleiben still. Der Lift selbst
// rechnet nichts neu (nur die Mitten der Quellzelle ohne das Kasterl); Abbruch = relayoutAffected(letztes Ziel → Ruhelage).
//
// Drop-Ziel = letzter Hit-Test-Stand (onUpdate, onTouchesUp, Auto-Scroll), nie neu aus der Position von onEnd: Gesture
// Handler 2.32 im Web verliert die Bewegung, mit der der Zeiger das Kasterl verlässt (onPointerLeave trackt der Pan nicht).
// Ist sie die letzte vor pointerup, melden onUpdate und onEnd die Startposition (tests/perf/PROTOKOLL.md §5: bei CPU ×4
// 0 von 10 Drops). pointerup trägt die echte Position in den Touch-Daten: onTouchesUp trifft dort ein letztes Mal, und
// onTouchesMove führt pointerX/Y auch aus den Touch-Daten nach (Auto-Scroll-Zone).
//
// Delete zones (r12s/p05, N038 point 2
//): while a card is lifted, the „+ Element“ field of ONE cell is a delete zone (r12fs/fs2, N056 point 4:
// FS-E2): deleteCell, read by
// WeekRow's field – the source cell at the lift, then the cell under the pointer (core armedDeleteCell, the current one first,
// with hysteresis; outside every cell it stays). It is frozen while the board auto-scrolls under the pointer (else „Löschen“
// would wander with every row passing by), -1 while Shift takes documents, at the release and the cancel.
// The target is boardDropTarget from the core: the armed zone under the POINTER wins over the cell under the ghost's centre. Over a
// zone the card is in no cell (removalMove: every gap closes, the rows keep their heights – the zone stays under the pointer)
// and the zone shows its hover (deleteHover); the ghost shrinks towards the pointer and fades a little (ghostHover, P05-B2), so
// the filled zone shows around it. Releasing there deletes through the store's deleteItem – the same action as Entf and the
// menu, with its undo toast – while the ghost shrinks towards the zone and fades (SPRINGS.vanish, transform/opacity); the drag
// is cleaned up once both the vanish and the deletion are done (the store change re-publishes the board: the held rows settle
// with the reflow springs). A deletion that fails puts the board back to rest with the card in its place (P05-B3). Esc over a
// zone cancels as everywhere. The keyboard drag is untouched.
// Approach (P05-B1): every target holds the rows at least at their lift heights (no zone moves up), and a zone's place at the
// lift stays a target (boardDropTarget, ZONE_AT_LIFT) – entering there puts every row back to its lift height (removalMove with
// the lift heights), so the „Löschen“ the hand aimed at returns under the pointer even when a gap had pushed it down meanwhile.
// The end of a list (P05-B4): a lift place never overrides its own cell's list – its cards, the upper half of the slot the card
// has at the end of that list (liftPlaceFloor) –, so in a row's tallest cell, whose „Löschen“ sits right under the last card,
// the slot at the end of the list is the end of the list as before, and „Löschen“ is where it is drawn, right below it. Lift
// places count only while the card is in a cell; over a zone (removal state) the zones count where they are drawn.
//
// Compartments (r12s/p13 requirement 5): the target is
// boardDropSpot from the core – a delete zone under the pointer, else the compartment band under the pointer, else the cell under
// the ghost's centre, there below its compartments (hoverSection; the index counts in that section). The relayout puts the card
// into that section (MoveSpec.toSection); the frames follow the geometry (WeekRow SlotFrame). The drop hands the section to the
// board (DropIntent.section), which commits cell and compartment in one action (appStore.boardPlacement).
// Back at the start (r14-na, R14-L2): the place of the lift (startSlot, taken after openSourceBand) goes to boardDropSpot – with
// the ghost's centre over it the card takes its own index again, before the dead zone (past the next card and back, that card
// stood in its place: „Umsortiert“ without a move).
// The band „Allgemein“ (r12fs/fs2, N056 point 5, FS-E4): at rest an empty „Allgemein“ takes no room; every target the drag
// relays out carries freeReserve, so the target cell (whichever section) opens a band below its frames – no render, only at a
// target change. The source cell's band belongs to the lift geometry (W1): openSourceBand relays the source out as its own
// target right after the lift (and after a publish mid-drag), BEFORE the lift heights and the zones' lift places are taken from
// it – else the zone's lift place (ZONE_AT_LIFT) would lie where the band opens, and straight down from a compartment into
// „Allgemein“ would delete. A release at the place it came from closes the band again (applyMove(null)).
// Project stages (r13-u8, U8 requirement 4): a project cell has no „Allgemein“ – its cell model carries `stages`, so it opens no
// band, and the hit test takes the stage under the ghost's centre where no band is under the pointer; an appointment
// and a routine card with points (`stageLock`, held from the lift; R13-U8-B4) only target the stages they may enter
// (core/physics/hitTest stageBounds).
//
// Sideways scroll (r12s/p11, requirement 2):
// the board's content x of a screen point is page x − containerX + scrollX (core/layout/boardScroll contentX), as its y is page y
// − containerY + scrollY. In the web the head strip lies inside the scroll area, so the rows' origin is `scrollInsetTop` below the
// area's top. What lies under the frozen KW column is hidden: a ghost's centre there targets the first visible column, a pointer
// there hits no delete zone and no compartment. The ghost lands where its slot is drawn (screen x = origin + content x − scrollX).
// Rand-Verweilen also sideways: the auto-scroll band at the frozen pane and at the right edge (sideAutoScrollVelocity, the same
// cubic band and start delay as the vertical one), both axes in one scrollTo per frame – no render per frame.
// Natively (Nachbesserung, P11-B9, the Leitung's decision 4 (a)) the two axes scroll in two
// nested scroll views (SPLIT_AXES): the vertical one (scrollRef, measured as the rows' viewport as before) holds a horizontal one
// (scrollRefX) with the matrix – the pattern of a horizontal list inside a vertical one, on iOS and Android alike. Its offset is
// scrollX (scrollHandlerX), the vertical view's own x stays 0. The card's pan after the hold blocks both (blocksExternalGesture);
// the edge band scrolls each axis in its own view. The world coordinates stay the same: the vertical view does not move sideways.
//
// Shift-drop (r12c/p16b2, requirement 5; Konzept §15
//): with the mouse, a lifted card that carries documents watches Shift (docTake.ts). While
// it is held the hit test takes the card under the pointer (core cardAmongTargets: cards only, never a cell, never the frozen
// pane or the details over the board) and puts the board back to rest – no gap, no delete zone; the drop on a card that lacks
// one of the documents links them (adoptDocuments, one undo entry) and the card flies home like a cancel. Ring and pill are
// drawn by the document drop layer (DocChipDragLayer) from docTake's own values; the drag context is untouched.

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Platform } from 'react-native';
import { type ComposedGesture, Gesture, MouseButton, type PanGesture, PointerType } from 'react-native-gesture-handler';
import Animated, {
  type FrameInfo,
  type SharedValue,
  measure,
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useFrameCallback,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import type { StageLock } from '@/core/domain/stages';
import type { Id, IsoWeek } from '@/core/domain/types';
import { contentX, maxScrollX, screenX, scrollStep, sideAutoScrollVelocity } from '@/core/layout/boardScroll';
import { ADD_FIELD_H, ADD_FIELD_HIT, freeBandReserve, slotOpenHeight } from '@/core/layout/cellColumns';
import { cardHeightOtherMeta, type Density } from '@/core/layout/density';
import { applyRelayoutDelta, type BoardGeometry, cardAmongTargets, deleteZoneRect } from '@/core/layout/geometry';
import { compartmentDays, landHeight, type LandMeta } from '@/core/layout/landHeight';
import { liftHeight } from '@/core/layout/restHeight';
import { holdFramesAboveTarget, holdRowAtLeast, isRemovalMove, type MoveSpec, relayoutAffected, removalMove, slotOpenFrom } from '@/core/layout/relayoutWorklet';
import { onTitleText, type TitleZone } from '@/core/layout/titlePress';
import { AUTO_SCROLL, autoScrollStep, autoScrollVelocity, heldAtEdge, scrollsUnderPointer } from '@/core/physics/autoScroll';
import { armedDeleteCell, boardDropSpot, deleteHoverLift, type Rect, ZONE_AT_LIFT, ZONE_HERE } from '@/core/physics/hitTest';
import { farthestTravel, liftReleaseOpensMenu, liftReleaseTaps } from '@/core/physics/liftRelease';
import { LIFT_NOW, LIFT_WAIT, liftTiming } from '@/core/physics/pendingLift';
import { GESTURE, SPRINGS } from '@/core/physics/springs';
import { clampVelocity, tiltDeg } from '@/core/physics/tilt';
import { POINT_CANCEL, POINT_DOWN, POINT_MOVE, POINT_UP, recordBegin, recordEnd, recordPoint, recordTarget } from '@/dev/gestureRecorder';
import { probeDragEnd, probeDragStart, probeTargetChange, probeWorkBegin, probeWorkEnd } from '@/dev/perfProbe';
import { classifyGesture } from '@/dev/perfStats';
import { tunedDeadzone, tunedHysteresis, useTunedHoldMs } from '@/dev/tuning';
import { haptics } from '@/platform/haptics';
import { onPause } from '@/platform/lifecycle';
import { keyboardLiftMoved, useAppStore } from '@/ui/state/appStore';
import { selectingShared, useBoardSelection } from '@/ui/state/boardSelection';
import { requestHoldMenu } from '@/ui/state/itemUi';
import { ROUTINE_WEEK_TOAST } from '@/ui/state/recurrenceSlice';
import { hasFinePointer } from '@/ui/state/density';

import {
  type CardTarget,
  isDragActive,
  PHASE_CANCELLING,
  PHASE_DRAGGING,
  PHASE_DROPPING,
  PHASE_IDLE,
  PHASE_LIFTED,
  PHASE_PRESSING,
  useDragJs,
  useDragShared,
} from './DragContext';
import { adoptWithinLimit, docTakeTargetJs, docTakeValues, releaseTakeFocus, startDocTake, stopDocTake } from './docTake';
import { useGhostStore } from './ghostStore';
import { liftAfterHold } from './holdGesture';
import { useLiftNet } from './liftNet';

export type DragMode = 'mouse' | 'touch' | 'grip';

/**
 * Natively the board scrolls up and down in one scroll view and sideways in a horizontal one inside it (r12s/p11, P11-B9); in the
 * web one scroll area takes both axes (its sticky panes need that). Every scroll the board sets goes to the view of its axis.
 */
export const SPLIT_AXES = Platform.OS !== 'web';

export function detectDragMode(): DragMode {
  if (Platform.OS !== 'web') return 'touch';
  return hasFinePointer() ? 'mouse' : 'grip';
}

export interface DropIntent {
  itemId: Id;
  week: IsoWeek;
  columnId: Id;
  /** r12s/p13: section of the target cell (compartment index, or the number of compartments = without one; 0 in a plain cell). */
  section: number;
  /** Index in that section, without the dragged card. */
  index: number;
}

export interface BoardDragController {
  scrollRef: ReturnType<typeof useAnimatedRef<Animated.ScrollView>>;
  scrollNative: ReturnType<typeof Gesture.Native>;
  scrollHandler: ReturnType<typeof useAnimatedScrollHandler>;
  /**
   * The view that scrolls sideways (r12s/p11): natively the horizontal scroll view inside the vertical one, with its own native
   * gesture and scroll handler (SPLIT_AXES); in the web the one scroll area (= scrollRef, the handler and gesture unused).
   */
  scrollRefX: ReturnType<typeof useAnimatedRef<Animated.ScrollView>>;
  scrollNativeX: ReturnType<typeof Gesture.Native>;
  scrollHandlerX: ReturnType<typeof useAnimatedScrollHandler>;
  /** The card's drag gesture: natively the shared hold gesture over the pan (r14-gf2, holdGesture.ts), in the web the pan. */
  makeCardGesture: (itemId: Id, week: IsoWeek, columnId: Id, options?: CardGestureOptions) => PanGesture | ComposedGesture;
  /** r13-zh1 (worklet): the card `itemId` unmounted – a press of it waiting to lift (ZH1-E2) is forgotten. */
  releasePending: (itemId: Id) => void;
  mode: DragMode;
  /** true für nativ und Mobile-Web (Haptik, Zonen, 44-px-Ziele). */
  isTouch: boolean;
  /**
   * R13-U11-B1: the column the lifted card's landing place stands in – its source at the lift, the target cell's column after each
   * target change (written per target, never per frame). The placeholder shows its bound label only there (CardView landLabel).
   */
  landColumn: SharedValue<string>;
}

/**
 * R13-U11-B1, R13-U11-B5: what gives a card its meta line (core/layout/landHeight LandMeta: documents, routine signs and – r13-g31 –
 * a short note in `fixed` (core/layout/metaLine keepsMetaLine), its date's weekday, the column of its bound label) – the gap and the
 * landing place have the height the card lands with in the target section (landHeight: a label bound to another column hides the
 * line, a compartment of a day dates an undated card, „Allgemein“ takes a date its compartment had). `hasMeta` = the line now (the
 * one rule core/layout/metaLine hasMetaLine, as the board's layout counts it); `density` and `extra` (routine rows) give the other
 * height (cardHeightOtherMeta). The ghost draws the card's own view (CardView, the same rule) at the card's height.
 */
export interface CardLand {
  meta: LandMeta;
  hasMeta: boolean;
  density: Density;
  extra: number;
}

/** Without a CardLand the card lands with its own height (something keeps its line everywhere). */
const KEEP_HEIGHT: LandMeta = { fixed: true, day: 0, labelColumn: '', open: false };

/**
 * r13-zh1 (ZH1-E2): a press whose pan activated while the previous drop still landed or its data were not laid out – what its card's
 * gesture knew (plain data only: the lift finds the card's place in the geometry). It lifts once they stand, while it is held.
 */
interface PendingLift {
  itemId: Id;
  week: IsoWeek;
  columnId: Id;
  weekLocked: boolean;
  lock: StageLock;
  land: CardLand | undefined;
}

/**
 * Der Pan sitzt am ganzen Kasterl (Card.tsx; r14-ks, E22: kein Griff mehr). r12s/p10: nothing blocks it any more while the title is
 * edited in the card – the edit opens with every tap, and the card must still be dragged from 4 px (mouse) or after the hold
 * (touch); the lift ends the edit.
 */
export interface CardGestureOptions {
  /**
   * r13-u4 (U-E8): the drawn lines of the card's title while it writes (null otherwise) – a press exactly on them belongs to the
   * text, the pan gives up in onTouchesDown (core/layout/titlePress onTitleText); beside them it drags as always.
   */
  textZone?: SharedValue<TitleZone | null>;
  /**
   * r13-w2 (W-E10): the week item of a routine with points stays in its week – over another week's cells the board rests (no gap
   * opens there), and a release there springs back with the toast „Einzelne Tage verschiebst du im Kalender“.
   */
  weekLocked?: boolean;
  /**
   * r13-u8 (U8 requirement 4; R13-U8-B4): the stages of a project the card may enter (core/domain/stages stageLockOf) – 1 not the
   * last (an appointment, an open routine card with points: the card lands in the last open stage), 2 only the last (a done
   * routine card with points); the hit test leaves the others out (core/physics/hitTest slotHit, restSectionOf).
   */
  stageLock?: StageLock;
  /** R13-U11-B1, R13-U11-B5: what decides its meta line after the drop (undefined: it keeps its height). */
  land?: CardLand;
}

/** Sicherheitsnetz der Drop-/Cancel-Feder: hängt sie (unterbrochen, Fehler im Worklet), räumt der Controller danach auf. */
const SETTLE_FALLBACK_MS = 1200;

/**
 * Weg, bis zu dem Loslassen ein Tipp ist (Design-Runde 9, D4). Gehoben gilt das seit r14-gf3 nur mit der Maus (liftReleaseTaps):
 * am Touch ist Loslassen ohne Ziel nach dem Heben ein Abbruch (E1, N215-3).
 */
export const TAP_SLOP_PX = 10;

/** Steps of a card vanishing into a delete zone (r12s/p05), as bits: the vanish runs, its spring is done, the store deleted. */
const VANISH_RUNNING = 1;
const VANISH_SETTLED = 2;
const VANISH_DELETED = 4;
/** The deletion did not take the card out of the store (P05-B3): the board goes back to rest, the card stays. */
const VANISH_FAILED = 8;

/**
 * `onDeleteDrop` (r12s/p05): a card released over a delete zone – the board deletes it (the store's deleteItem). Its promise
 * ends the drag together with the ghost's vanish; without it the card is not deleted and only the vanish runs.
 * `scrollInsetTop` (r12s/p11): how far below the scroll area's top the rows begin – in the web the head strip lies inside it.
 */
export function useBoardDrag(
  onDrop: (intent: DropIntent) => void,
  onTapSelect?: (itemId: Id, cardLeft: number, cardRight: number) => void,
  onDeleteDrop?: (itemId: Id) => Promise<void> | void,
  scrollInsetTop = 0,
  /** r14-gl3 (DS-1): web – the compartments row's room below the head strip in „Spalten bearbeiten“; the rows begin that much lower. */
  headRoom?: SharedValue<number>,
): BoardDragController {
  const d = useDragShared();
  const noRoom = useSharedValue(0);
  const room = headRoom ?? noRoom;
  // Einzelne SharedValues statt `d` in jeder Worklet-Closure (Kopfkommentar); das Objekt ist stabil, die Werte auch
  const {
    phase,
    activeId,
    sourceWeek,
    sourceColumnId,
    sourceIndex,
    downX,
    downY,
    downId,
    pointerX,
    pointerY,
    travel,
    liftX,
    liftY,
    liftTravel,
    grabX,
    grabY,
    ghostX,
    ghostY,
    ghostW,
    ghostH,
    ghostHomeX,
    ghostHomeY,
    scale,
    tilt,
    shadow,
    geometry,
    rowModels,
    layoutParams,
    cellX,
    rowGeom,
    cardTargets,
    layoutSnap,
    layoutStep,
    hoverCell,
    hoverSection,
    insertIndex,
    containerX,
    containerY,
    scrollY,
    scrollX,
    sideScroll,
    scrollBars,
    totalHeight,
    viewportH,
    viewportW,
    autoScrollEnteredAt,
    cancelRequested,
    pressId,
    deleteCell,
    deleteHover,
    ghostOpacity,
    ghostHover,
    ghostHoverDy,
  } = d;
  const js = useDragJs();
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollNative = useMemo(() => Gesture.Native(), []);
  // natively the horizontal scroll view inside the vertical one (SPLIT_AXES); in the web the one scroll area
  const ownRefX = useAnimatedRef<Animated.ScrollView>();
  const scrollRefX = SPLIT_AXES ? ownRefX : scrollRef;
  const scrollNativeX = useMemo(() => Gesture.Native(), []);
  const holdMs = useTunedHoldMs();
  const dropRef = useRef(onDrop);
  dropRef.current = onDrop;
  const tapSelectRef = useRef(onTapSelect);
  tapSelectRef.current = onTapSelect;
  const deleteDropRef = useRef(onDeleteDrop);
  deleteDropRef.current = onDeleteDrop;
  const setGhostAndPinned = js.setGhostAndPinned;
  const mode = useMemo(() => detectDragMode(), []);
  const isTouch = mode !== 'mouse';
  /** Hit height of a delete zone: the field's visible strip with the mouse, its 44-px area at touch (as WeekRow draws it). */
  const zoneHitH = isTouch ? ADD_FIELD_HIT : ADD_FIELD_H;
  /** The band „Allgemein“ every drag target keeps in its cell (r12fs/fs2): gap + 26 px with the mouse, + 38 px at touch. */
  const freeReserve = freeBandReserve(isTouch);
  /** r13-u9: an empty compartment in the drag's target cell opens to this height (26 px with the mouse, the 44-px band at touch). */
  const openH = slotOpenHeight(isTouch);

  // Stand des laufenden Drags im UI-Thread (nur dieser Controller liest und schreibt ihn)
  /** Aktuelles Ziel gegenüber der Ruhelage beim Lift (null = Quelle); Eingabe `prev` des nächsten Delta-Relayouts. */
  const lastMove = useSharedValue<MoveSpec | null>(null);
  /** Zeilenhöhen der Modelle beim Lift (parallel zu rowModels). */
  const baseHeights = useSharedValue<number[]>([]);
  /**
   * r13-u9 (U9 requirement 3): the heights every target holds the rows at – the lift heights, raised for a row to the height it had
   * while the target was a cell with compartments in it (holdRowAtLeast, holdTargetRow): no such row gets shorter during the drag.
   */
  const heldHeights = useSharedValue<readonly number[]>([]);
  /** Geometrie, die der Controller zuletzt übernommen oder geschrieben hat; jede andere hat React veröffentlicht. */
  const ownGeometry = useSharedValue<BoardGeometry | null>(null);
  /** Ziele, die der Controller zuletzt geschrieben hat (die Reaktion unten zielt nur auf Veröffentlichungen von React nach). */
  const ownTargets = useSharedValue<Record<string, CardTarget> | null>(null);
  /** Höhe des gezogenen Kasterls (Slot beim Lift). */
  const activeH = useSharedValue(0);
  // R13-U11-B1, R13-U11-B5: its height with the meta line toggled, what decides the line after the drop (written at the lift), and
  // the column its landing place stands in now
  const activeHOther = useSharedValue(0);
  const liftMeta = useSharedValue<LandMeta>(KEEP_HEIGHT);
  const liftHasMeta = useSharedValue(1);
  const landColumn = useSharedValue('');
  // R13-U11-B5: the weekdays of every column's compartments (core/layout/landHeight compartmentDays) – written when the columns
  // change, never per frame; the relayout reads the target section's day from it. r13-g21: and when the day changes („Heute“)
  const slotDays = useSharedValue<Record<string, number[]>>({});
  useEffect(() => {
    let last: unknown;
    let lastDay: unknown;
    const write = (s: Pick<ReturnType<typeof useAppStore.getState>, 'columns' | 'today'>) => {
      if (s.columns === last && s.today === lastDay) return;
      last = s.columns;
      lastDay = s.today;
      slotDays.value = compartmentDays(s.columns, s.today);
    };
    write(useAppStore.getState());
    return useAppStore.subscribe(write);
  }, [slotDays]);
  /** 1 = Drop committet, das Board hat die neue Geometrie noch nicht veröffentlicht (Modelle und Geometrie passen nicht). */
  const commitPending = useSharedValue(0);
  /** r13-zh1 (ZH1-E2): the press waiting to lift (null = none) and where its pointer is now. */
  const pendingLift = useSharedValue<PendingLift | null>(null);
  const pendingX = useSharedValue(0);
  const pendingY = useSharedValue(0);
  /** 1 = der laufende Drag gehört diesem Controller (vom Lift bis zum Aufräumen). */
  const owning = useSharedValue(0);
  /**
   * Kasterl, dessen Druck dieser Controller gerade meldet (pressId stammt dann von hier, nicht vom Handy-Board); '' ohne
   * eigenen Druck. Lokal, nicht im Kontext: releaseOnUnmount räumt nur damit den eigenen Druck auf.
   */
  const ownPressId = useSharedValue('');
  /** 1 = die Vorschau eines Tastatur-Drags steht nicht am Ursprung (Spiegel des Stores; nativ bleibt sie 0). */
  const keyboardMoved = useSharedValue(0);
  /** Vanish into a delete zone (VANISH_* bits; 0 = none): the drag ends when the spring is done AND the store has deleted. */
  const vanish = useSharedValue(0);
  /** Cell rectangles at the lift (the adopted rest geometry): the zones' lift places stay targets (P05-B1). */
  const liftRects = useSharedValue<Rect[]>([]);
  /** The card's section in its source cell and its index there (r12s/p13; a plain cell: 0 and the cell index). */
  const sourceSection = useSharedValue(0);
  // r13-w2 (W-E10): the lifted card stays in its week (1); the last hit lay in another week (1: no target, the release springs back)
  const liftLocked = useSharedValue(0);
  const lockedOut = useSharedValue(0);
  // r13-u8: the stages of a project the lifted card may enter (core/domain/stages StageLock: 1 not the last, 2 only the last)
  const stageLock = useSharedValue(0);
  const sourceSecIndex = useSharedValue(0);
  /**
   * R14-L2 (r14-na): the card's place at the lift – its target there (x in content coordinates, y relative to the row of `week`), its
   * cell in the geometry, its section and index; the hit test reads it as a StartPlace (core boardDropSpot, backAtStart). cell −1 =
   * none. Row-relative, so a row above that grows during the drag moves it along.
   */
  const startSlot = useSharedValue({ cell: -1, section: -1, index: -1, x: 0, y: 0, w: 0, h: 0, week: '' });
  /** Sideways auto-scroll band entered at (frame clock, -1 = outside; r12s/p11) – its own start delay beside the vertical one. */
  const autoScrollEnteredAtX = useSharedValue(-1);
  // r12c/p16b2 (Anf. 5): Shift-drop onto a card takes the card's documents there – its own values (docTake.ts), single ones
  const { armed: takeArmed, shift: takeShift, target: takeTarget, ok: takeOk, ring: takeRing, blocked: takeBlocked } = docTakeValues();
  /** The hit test, for a change of Shift while the card is lifted (set below, once hitAndRelayout exists). */
  const rehitRef = useRef<() => void>(() => {});

  // Store → UI-Thread nur bei einem Wechsel (nativ gibt es kein Tastatur-Heben: dort schreibt das nie)
  useEffect(() => {
    let last = 0; // Anfangswert der SharedValue
    const mirror = (moved: boolean) => {
      const v = moved ? 1 : 0;
      if (v === last) return;
      last = v;
      keyboardMoved.value = v;
    };
    mirror(keyboardLiftMoved(useAppStore.getState().keyboardLift));
    return useAppStore.subscribe((s, prev) => {
      if (s.keyboardLift !== prev.keyboardLift) mirror(keyboardLiftMoved(s.keyboardLift));
    });
  }, [keyboardMoved]);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (e) => {
      // each axis written only when it changes (r12s/p11): scrolling sideways wakes none of the readers of scrollY (windowing,
      // corner, legend, head shadow), scrolling up and down none of scrollX
      const y = e.contentOffset.y;
      if (y !== scrollY.value) scrollY.value = y;
      // natively this view only scrolls up and down (its x stays 0): the sideways offset comes from the horizontal view below
      if (SPLIT_AXES) return;
      const x = e.contentOffset.x;
      if (x !== scrollX.value) scrollX.value = x;
    },
  });
  /** Natively (SPLIT_AXES): the horizontal scroll view's offset is the board's sideways offset. */
  const scrollHandlerX = useAnimatedScrollHandler({
    onScroll: (e) => {
      const x = e.contentOffset.x;
      if (x !== scrollX.value) scrollX.value = x;
    },
  });

  // --- JS-Seite: genau ein Aufruf je Lift, Drop und Aufräumen ---------------------------------------------------------

  /**
   * Lift: Ghost und Quellzeile in EINEM Render, Haptik; ein laufender Tastatur-Drag endet (der Zeiger gewinnt). Stand seine
   * Vorschau doch woanders (onStart weist das sonst ab), bricht auch dieser Drag ab: die Frame-Schleife räumt im nächsten
   * Frame auf, auch wenn der Handler mit der neu montierten Karte verschwunden ist.
   */
  const liftJs = useCallback(
    (itemId: string, week: string) => {
      const s = useAppStore.getState();
      if (s.keyboardLift) {
        if (keyboardLiftMoved(s.keyboardLift)) cancelRequested.value = 1;
        s.cancelKeyboardLift();
      }
      setGhostAndPinned(itemId, week);
      // r13-u12 (U12 requirement 5): a pull at a card lets the multiple choice go – only this card moves
      useBoardSelection.getState().clear();
      haptics.light();
      // r12c/p16b2 (Anf. 5): with the mouse a card carrying documents may take them to another card with Shift – watched from now
      if (mode === 'mouse') startDocTake(itemId, () => scheduleOnUI(rehitRef.current));
    },
    [cancelRequested, setGhostAndPinned, mode],
  );
  const cancelKeyboardJs = useCallback(() => useAppStore.getState().cancelKeyboardLift(), []);
  /**
   * Shift-drop released (r12c/p16b2 Anf. 5): on a card (`targetId`) its documents hang on the target too, elsewhere ('') nothing
   * changes; the card flies home. Its focus ring goes at once (P16B2-B6), not only when the flight ends.
   */
  const takeJs = useCallback((sourceId: Id, targetId: Id) => {
    releaseTakeFocus(sourceId);
    if (!targetId) return;
    haptics.success();
    void adoptWithinLimit(sourceId, targetId);
  }, []);
  const clearJs = useCallback(() => {
    stopDocTake();
    setGhostAndPinned(undefined, undefined);
    // the copy of a card that vanished into a delete zone (r12s/p05) goes with its ghost
    useGhostStore.getState().setVanishing(undefined);
  }, [setGhostAndPinned]);
  const commitJs = useCallback((intent: DropIntent) => {
    haptics.success();
    dropRef.current(intent);
  }, []);
  const tapSelectJs = useCallback((itemId: Id, cardLeft: number, cardRight: number) => tapSelectRef.current?.(itemId, cardLeft, cardRight), []);
  // r14-mt (E26): held and let go without a move – the card's menu at its place (the board card edits its title in place)
  const holdMenuJs = useCallback((itemId: Id, x: number, y: number, width: number, height: number) => requestHoldMenu(itemId, { x, y, width, height }, true), []);
  const lockedJs = useCallback(() => useAppStore.getState().showToast(ROUTINE_WEEK_TOAST), []);

  // --- UI-Thread ----------------------------------------------------------------------------------------------------

  /**
   * Ruhelage übernehmen (Lift, oder React hat mitten im Drag neu veröffentlicht): Quelle in der Geometrie suchen,
   * Höhen-Schnappschuss, Mitten ohne das Kasterl nur für die Quellzelle. false = Kasterl nicht (mehr) in der Quellzelle.
   */
  const adoptGeometry = useCallback(
    (g: BoardGeometry, itemId: string): boolean => {
      'worklet';
      let cell = -1;
      for (let i = 0; i < g.cells.length; i++) {
        if (g.cells[i].week === sourceWeek.value && g.cells[i].columnId === sourceColumnId.value) {
          cell = i;
          break;
        }
      }
      if (cell < 0) return false;
      const ids = g.cells[cell].itemIds;
      let index = -1;
      for (let i = 0; i < ids.length; i++) {
        if (ids[i] === itemId) {
          index = i;
          break;
        }
      }
      if (index < 0) return false;
      ownGeometry.value = g;
      baseHeights.value = g.rowHeights;
      heldHeights.value = g.rowHeights;
      liftRects.value = g.rects;
      lastMove.value = null;
      // the landing place stands at the source (R13-U11-B1)
      if (landColumn.value !== sourceColumnId.value) landColumn.value = sourceColumnId.value;
      sourceIndex.value = index;
      // r12s/p13: the section the card stands in (itemIds are in section order) and its index there
      const secs = g.cells[cell].sections;
      let section = 0;
      let start = 0;
      if (secs !== undefined) {
        while (section < secs.length - 1 && index >= start + secs[section]) {
          start += secs[section];
          section++;
        }
      }
      sourceSection.value = section;
      sourceSecIndex.value = index - start;
      hoverCell.value = cell;
      hoverSection.value = section;
      insertIndex.value = index - start;
      // the rest state of the new geometry: no delete zone hovered (the next hit test finds it again; the ghost springs back
      // meanwhile and, still on a zone, shrinks again)
      if (deleteHover.value >= 0) ghostHover.value = withSpring(0, { ...SPRINGS.lift, velocity: 0 });
      deleteHover.value = -1;
      return true;
    },
    [sourceWeek, sourceColumnId, sourceIndex, sourceSection, sourceSecIndex, hoverCell, hoverSection, insertIndex, ownGeometry, baseHeights, heldHeights, liftRects, lastMove, deleteHover, ghostHover, landColumn],
  );

  /** Zielwechsel prev → next als Delta-Relayout; der Scroll-Anker hält die Zeile am oberen Viewport-Rand. */
  const applyMove = useCallback(
    (next: MoveSpec | null) => {
      'worklet';
      const g = geometry.value;
      if (!g || (next === null && lastMove.value === null)) return;
      const delta = relayoutAffected(rowModels.value, baseHeights.value, lastMove.value, next, layoutParams.value, cellX.value);
      lastMove.value = next;
      // R13-U11-B1: the landing place's column – the target's, the source's at rest; a delete zone leaves it where it was
      const land = next === null ? sourceColumnId.value : next.toColumnId;
      if (land !== '' && land !== landColumn.value) landColumn.value = land;
      // Reflow im Drag federt immer (eine Veröffentlichung der Startphase hatte layoutSnap gesetzt; r14-ws: a week step layoutStep)
      layoutSnap.value = 0;
      layoutStep.value = 0;
      const view = applyRelayoutDelta(
        { geometry: g, targets: cardTargets.value, rows: rowGeom.value },
        delta,
        rowModels.value,
        activeId.value,
      );
      ownGeometry.value = view.geometry;
      geometry.value = view.geometry;
      if (view.targets !== cardTargets.value) {
        ownTargets.value = view.targets;
        cardTargets.value = view.targets;
      }
      if (view.rows !== rowGeom.value) rowGeom.value = view.rows;
      if (view.geometry.totalHeight !== totalHeight.value) totalHeight.value = view.geometry.totalHeight;
      if (delta.firstChangedRow < 0) return; // keine Zeile hat ihre Höhe geändert → keine Oberkante verschoben
      // Scroll-Anker: die Zeile am oberen Viewport-Rand behält ihre Oberkante (kein Sprung unter dem Finger).
      const oldTops = g.rowTops;
      const oldHeights = g.rowHeights;
      const sy = scrollY.value;
      let anchor = -1;
      for (let i = 0; i < oldTops.length; i++) {
        if (sy >= oldTops[i] && sy < oldTops[i] + oldHeights[i]) {
          anchor = i;
          break;
        }
      }
      if (anchor > 0) {
        const shift = view.geometry.rowTops[anchor] - oldTops[anchor];
        if (shift !== 0) {
          scrollY.value = sy + shift;
          // natively the vertical view has no sideways offset (SPLIT_AXES): its x stays 0
          scrollTo(scrollRef, SPLIT_AXES ? 0 : scrollX.value, sy + shift, false);
        }
      }
    },
    [
      geometry,
      rowModels,
      layoutParams,
      cellX,
      cardTargets,
      rowGeom,
        activeId,
      totalHeight,
      scrollY,
      scrollX,
      scrollRef,
      lastMove,
      baseHeights,
      ownGeometry,
      ownTargets,
      layoutSnap,
      layoutStep,
      sourceColumnId,
      landColumn,
    ],
  );

  /**
   * r13-u9 (U9 requirement 3): before the next target, the row of the target so far keeps the height it has now when that target was
   * a cell with compartments – opened frames, held room (r13-k2) and the card's gap included, for the rest of the drag
   * (holdRowAtLeast): no row below moves up under the pointer, neither within the cell nor when the cell closes behind it.
   */
  const holdTargetRow = useCallback(
    (prev: MoveSpec | null, g: BoardGeometry) => {
      'worklet';
      if (prev === null || isRemovalMove(prev)) return;
      for (let i = 0; i < g.cells.length; i++) {
        const c = g.cells[i];
        if (c.week !== prev.toWeek || c.columnId !== prev.toColumnId) continue;
        // r13-k2: a cell with compartments (since K-E2 a target there opens no frame, so its opening no longer tells)
        if (c.sections === undefined) return;
        const held = holdRowAtLeast(heldHeights.value, g.rowHeights, c.rowIndex);
        if (held !== heldHeights.value) heldHeights.value = held;
        return;
      }
    },
    [heldHeights],
  );

  /**
   * Relayout für ein Hover-Ziel (Zelle + Einfügeindex ohne das Kasterl gezählt). The rows stay at least at their lift heights
   * (P05-B1: a row the card leaves does not get shorter during the drag, so no zone at a row's foot moves up); they settle to
   * their own heights with the commit. `toSection` = the section in a cell with compartments (r12s/p13; ignored in a plain one).
   * `lift` = the lift's own target (openSourceBand). r13-k2 (K-E2): a target change within a cell with compartments holds what
   * lies above the new target (holdFramesAboveTarget) – one more layout of the target cell per target change, none per frame.
   */
  const relayout = useCallback(
    (toCell: number, toSection: number, toIndex: number, lift: boolean) => {
      'worklet';
      const g = geometry.value;
      if (!g) return;
      const target = g.cells[toCell];
      // r13-u9: at the lift the source cell opens its empty frames from the card's own compartment on, and keeps that while the
      // target stays in it (slotOpenFrom); r13-k2: any other cell opens none, only its target frame takes the gap. The row of the
      // target so far keeps its height (holdTargetRow).
      const prev = lastMove.value;
      holdTargetRow(prev, g);
      const sectioned = target.sections !== undefined;
      const openFrom = sectioned ? slotOpenFrom(prev, target.week, target.columnId, toSection, lift) : -1;
      const next: MoveSpec = {
        itemId: activeId.value,
        // R13-U11-B1, R13-U11-B5: the height it lands with in the target section (its bound label shows there or not, a day's
        // compartment dates it, „Allgemein“ takes the date of its compartment's day)
        // (r13-g21: a cell without compartments of a column with them – „Heute“ outside today's week – reads none)
        height: landHeight(activeH.value, activeHOther.value, liftHasMeta.value === 1, liftMeta.value, target.columnId, sectioned ? slotDays.value[target.columnId] : undefined, toSection),
        fromWeek: sourceWeek.value,
        fromColumnId: sourceColumnId.value,
        toWeek: target.week,
        toColumnId: target.columnId,
        toSection,
        toIndex,
        holdHeights: heldHeights.value,
        // the band „Allgemein“ in the target cell (r12fs/fs2)
        freeReserve,
        openFrom,
        openH,
      };
      // r13-k2 (K-E2): within the same cell the frame under the pointer only widens around it (the frames above keep room)
      applyMove(sectioned && !lift ? holdFramesAboveTarget(rowModels.value, prev, next, layoutParams.value) : next);
      hoverCell.value = toCell;
      hoverSection.value = toSection;
      insertIndex.value = toIndex;
    },
    [geometry, activeId, sourceWeek, sourceColumnId, hoverCell, hoverSection, insertIndex, applyMove, activeH, activeHOther, liftMeta, liftHasMeta, slotDays, heldHeights, lastMove, holdTargetRow, freeReserve, openH, rowModels, layoutParams],
  );

  /**
   * The source cell's band „Allgemein“ in the lift geometry (r12fs/fs2, W1; header): with compartments, the source is relaid out
   * as the drag's first target (the card where it stands, the cell with its band) and only then are the lift heights and the
   * zones' lift places taken – one relayout at the lift (and after a publish mid-drag), none per frame. Without compartments
   * nothing changes. Runs after adoptGeometry, with activeId/activeH set. r13-u9: as the drag's first target the source cell also
   * opens its empty compartments below the card's own (slotOpenFrom) – the band and „Löschen“ stand from the lift on where they
   * stay (R13-U9-B2 looked at, nachweis r13-u9).
   */
  const openSourceBand = useCallback(() => {
    'worklet';
    const g = geometry.value;
    const cell = hoverCell.value;
    if (!g || cell < 0 || cell >= g.cells.length || g.cells[cell].sections === undefined) return;
    relayout(cell, sourceSection.value, sourceSecIndex.value, true);
    const now = geometry.value;
    if (!now) return;
    baseHeights.value = now.rowHeights;
    heldHeights.value = now.rowHeights;
    liftRects.value = now.rects;
  }, [geometry, hoverCell, sourceSection, sourceSecIndex, relayout, baseHeights, heldHeights, liftRects]);

  /**
   * R14-L2 (r14-na): the start place of the drag – after adoptGeometry and openSourceBand (the lift, or a publish mid-drag), when
   * the card's target is its own place and hoverCell its source cell.
   */
  const takeStartPlace = useCallback(() => {
    'worklet';
    const t = cardTargets.value[activeId.value];
    startSlot.value = t
      ? { cell: hoverCell.value, section: sourceSection.value, index: sourceSecIndex.value, x: t.x, y: t.y, w: t.w, h: t.h, week: t.week }
      : { cell: -1, section: -1, index: -1, x: 0, y: 0, w: 0, h: 0, week: '' };
  }, [cardTargets, activeId, startSlot, hoverCell, sourceSection, sourceSecIndex]);

  /**
   * The pointer entered the delete zone of cell `zone` (r12s/p05): the card leaves every cell – no gap anywhere – and no cell is
   * the target any more. Where the zone is drawn now (ZONE_HERE) the rows keep their current heights, so this zone (and every
   * other) stays where it is; at a zone's lift place (ZONE_AT_LIFT, P05-B1) they go back to their lift heights, so every zone
   * returns to where it stood at the lift – the one aimed at under the pointer. Coming from another zone (the card is out
   * already), only the hover moves (lift places count only while the card is in a cell, P05-B4). The ghost shrinks towards the
   * pointer (P05-B2).
   */
  const enterDeleteZone = useCallback(
    (zone: number, anchor: number) => {
      'worklet';
      const g = geometry.value;
      if (!g) return;
      if (deleteHover.value < 0) ghostHover.value = withSpring(1, { ...SPRINGS.lift, velocity: 0 });
      deleteHover.value = zone;
      hoverCell.value = -1;
      hoverSection.value = -1;
      insertIndex.value = -1;
      if (!isRemovalMove(lastMove.value)) {
        holdTargetRow(lastMove.value, g);
        applyMove(removalMove(activeId.value, activeH.value, sourceWeek.value, sourceColumnId.value, anchor === ZONE_AT_LIFT ? baseHeights.value : g.rowHeights));
      }
      // the shrunk ghost floats just above the zone where it stands now (after the rows went back), its bin and label in sight –
      // above the drawn strip, not the touch area around it (r14-gl8, GPV1: lifted into the slot above, it looked like landing)
      const now = geometry.value;
      if (now && zone < now.rects.length) {
        const zoneTop = containerY.value + deleteZoneRect(now.rects[zone], ADD_FIELD_H).y - scrollY.value;
        ghostHoverDy.value = deleteHoverLift(pointerY.value, zoneTop, ghostH.value, grabY.value, GESTURE.deleteHoverScale, GESTURE.liftScale, GESTURE.deleteHoverGap);
      }
    },
    [geometry, deleteHover, ghostHover, ghostHoverDy, hoverCell, hoverSection, insertIndex, lastMove, applyMove, holdTargetRow, activeId, activeH, sourceWeek, sourceColumnId, baseHeights, containerY, scrollY, pointerY, ghostH, grabY],
  );

  /** The pointer left the delete zones (r12s/p05): no hover, the ghost back to its size. The card stays out until a cell is hit. */
  const leaveDeleteZone = useCallback(() => {
    'worklet';
    if (deleteHover.value < 0) return;
    deleteHover.value = -1;
    ghostHover.value = withSpring(0, { ...SPRINGS.lift, velocity: 0 });
  }, [deleteHover, ghostHover]);

  const finishIdle = useCallback(() => {
    'worklet';
    // after a vanish into a delete zone the ghost stands shrunk and faded: back to rest for the next drag (any controller)
    if (vanish.value !== 0) {
      scale.value = 1;
      shadow.value = 0;
      tilt.value = 0;
    }
    vanish.value = 0;
    ghostOpacity.value = 1;
    ghostHover.value = 0;
    ghostHoverDy.value = 0;
    deleteCell.value = -1;
    deleteHover.value = -1;
    phase.value = PHASE_IDLE;
    activeId.value = '';
    hoverCell.value = -1;
    hoverSection.value = -1;
    insertIndex.value = -1;
    autoScrollEnteredAt.value = -1;
    autoScrollEnteredAtX.value = -1;
    cancelRequested.value = 0;
    lastMove.value = null;
    owning.value = 0;
    scheduleOnRN(clearJs);
  }, [vanish, scale, shadow, tilt, ghostOpacity, ghostHover, ghostHoverDy, deleteCell, deleteHover, phase, activeId, hoverCell, hoverSection, insertIndex, autoScrollEnteredAt, autoScrollEnteredAtX, cancelRequested, lastMove, owning, clearJs]);

  /** Sicherheitsnetz (im UI-Thread geprüft): federt der Ghost nach SETTLE_FALLBACK_MS noch, aufräumen. */
  const finishIfStuck = useCallback(() => {
    'worklet';
    const p = phase.value;
    if (owning.value === 1 && (p === PHASE_DROPPING || p === PHASE_CANCELLING)) finishIdle();
  }, [phase, owning, finishIdle]);

  // Bleibt die Drop-Phase hängen (unterbrochene Feder, Fehler im Worklet), sonst bleibt der Ghost stehen und jeder weitere
  // Drag wird abgewiesen.
  const finishTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const armFinishFallback = useCallback(() => {
    if (finishTimer.current) clearTimeout(finishTimer.current);
    finishTimer.current = setTimeout(() => {
      finishTimer.current = null;
      scheduleOnUI(finishIfStuck);
    }, SETTLE_FALLBACK_MS);
  }, [finishIfStuck]);
  useEffect(
    () => () => {
      if (finishTimer.current) clearTimeout(finishTimer.current);
    },
    [],
  );

  /** Ghost in seinen Slot federn (Ziel beim Drop, Quelle beim Abbruch) und danach aufräumen. */
  const settleGhost = useCallback(
    (itemId: string, vx: number, vy: number) => {
      'worklet';
      const t = cardTargets.value[itemId];
      const row = t ? rowGeom.value[t.week] : undefined;
      if (!t || !row) {
        finishIdle();
        return;
      }
      const destX = screenX(t.x, containerX.value, scrollX.value);
      const destY = containerY.value + row.top + t.y - scrollY.value;
      // R13-U11-B1, R13-U11-B5: into a column where its label does not show (or does), into a day's compartment (a date) or out of
      // it the card lands shorter (taller) – the ghost takes that height on the way, its meta line slides under its edge, and the
      // card it hands over to has the same size
      if (t.h !== ghostH.value) ghostH.value = withSpring(t.h, { ...SPRINGS.drop, velocity: 0 });
      scale.value = withSpring(1, { ...SPRINGS.drop, velocity: 0 });
      shadow.value = withSpring(0, { ...SPRINGS.drop, velocity: 0 });
      tilt.value = withSpring(0, { ...SPRINGS.tilt, velocity: 0 });
      ghostX.value = withSpring(destX, { ...SPRINGS.drop, velocity: clampVelocity(vx) });
      ghostY.value = withSpring(destY, { ...SPRINGS.drop, velocity: clampVelocity(vy) }, (finished) => {
        'worklet';
        if (finished) finishIdle();
      });
      scheduleOnRN(armFinishFallback);
    },
    [cardTargets, rowGeom, containerX, containerY, scrollX, scrollY, ghostH, scale, shadow, tilt, ghostX, ghostY, finishIdle, armFinishFallback],
  );

  /**
   * One step of a vanish is done (VANISH_SETTLED or VANISH_DELETED); with both the drag is cleaned up. VANISH_FAILED (P05-B3):
   * the card is still in the store – nothing re-publishes the board, so the controller itself puts it back to rest (every gap and
   * hold goes, the card's hidden target returns to its slot) and ends the drag at once; no commit is pending any more.
   */
  const vanishStep = useCallback(
    (bit: number) => {
      'worklet';
      if (vanish.value === 0) return; // cleaned up meanwhile (safety net, unmount)
      if (bit === VANISH_FAILED) {
        applyMove(null);
        commitPending.value = 0;
        finishIdle();
        return;
      }
      const v = vanish.value | bit;
      vanish.value = v;
      if ((v & VANISH_SETTLED) !== 0 && (v & VANISH_DELETED) !== 0) finishIdle();
    },
    [vanish, applyMove, commitPending, finishIdle],
  );

  /**
   * Released over the delete zone of cell `zone` (r12s/p05, requirement 3: „der Geist schrumpft auf die Fläche zu und
   * verblasst“): the ghost's centre springs onto the field's centre while it shrinks to GESTURE.vanishScale and fades out – one
   * critically damped spring for position, scale and opacity (SPRINGS.vanish, ≤ 240 ms), only transform and opacity.
   */
  const vanishGhost = useCallback(
    (zone: number, vx: number, vy: number) => {
      'worklet';
      const g = geometry.value;
      if (!g || zone < 0 || zone >= g.rects.length) {
        vanishStep(VANISH_SETTLED);
        return;
      }
      const z = deleteZoneRect(g.rects[zone], zoneHitH);
      const centerX = screenX(z.x + z.w / 2, containerX.value, scrollX.value);
      const centerY = containerY.value + z.y + z.h / 2 - scrollY.value;
      // the hovered ghost is drawn shrunk towards the grip and floating above the zone (DragLayer, ghostHover → 1): its centre
      // lies that offset away
      const k = 1 - GESTURE.deleteHoverScale;
      const offX = k * (grabX.value - ghostW.value / 2);
      const offY = k * (grabY.value - ghostH.value / 2) + ghostHoverDy.value;
      ghostX.value = withSpring(centerX - ghostW.value / 2 - offX, { ...SPRINGS.vanish, velocity: clampVelocity(vx) });
      ghostY.value = withSpring(centerY - ghostH.value / 2 - offY, { ...SPRINGS.vanish, velocity: clampVelocity(vy) });
      scale.value = withSpring(GESTURE.vanishScale, { ...SPRINGS.vanish, velocity: 0 });
      shadow.value = withSpring(0, { ...SPRINGS.vanish, velocity: 0 });
      tilt.value = withSpring(0, { ...SPRINGS.tilt, velocity: 0 });
      ghostOpacity.value = withSpring(0, { ...SPRINGS.vanish, velocity: 0 }, (finished) => {
        'worklet';
        if (finished) vanishStep(VANISH_SETTLED);
      });
      scheduleOnRN(armFinishFallback);
    },
    [geometry, zoneHitH, containerX, containerY, scrollX, scrollY, grabX, grabY, ghostX, ghostY, ghostW, ghostH, ghostHoverDy, scale, shadow, tilt, ghostOpacity, vanishStep, armFinishFallback],
  );

  /**
   * JS side of a drop on a delete zone: the ghost layer keeps a copy of the item while the deletion takes it out of the store,
   * then the board deletes it (deleteItem – the same action as Entf and the menu, toast with „Rückgängig“). When the deletion is
   * through, the UI thread learns it (VANISH_DELETED); if the card is still in the store afterwards – the deletion failed or
   * there is none – it learns that instead (VANISH_FAILED, P05-B3).
   */
  const deleteJs = useCallback(
    (itemId: Id) => {
      haptics.success();
      const item = useAppStore.getState().items[itemId];
      if (item) useGhostStore.getState().setVanishing(item);
      const done = () => scheduleOnUI(vanishStep, useAppStore.getState().items[itemId] ? VANISH_FAILED : VANISH_DELETED);
      Promise.resolve(deleteDropRef.current?.(itemId)).then(done, done);
    },
    [vanishStep],
  );

  // Schreibt React nach dem Drop die committete Geometrie, zielt der Ghost auf die neue Position nach (sonst landet er neben
  // dem Kasterl, wenn Unterspalten/Zeilenhöhen sich beim Commit geändert haben). Eigene Schreibvorgänge zählen nicht.
  // Eingabe des Mappers ist nur `cardTargets` (die Vorbereitung liest sonst nichts). A card vanishing into a delete zone has
  // no target any more (deleted) – its ghost keeps vanishing (r12s/p05).
  useAnimatedReaction(
    () => cardTargets.value,
    (targets, prev) => {
      const p = phase.value;
      if (!prev || targets === prev || targets === ownTargets.value || vanish.value !== 0) return;
      if (owning.value === 1 && (p === PHASE_DROPPING || p === PHASE_CANCELLING) && activeId.value) settleGhost(activeId.value, 0, 0);
    },
    [settleGhost],
  );

  /** Zentraler Abbruch (Esc, App-Pause, zweiter Finger, Handler-Cancel, kein Ziel): Nachbarn zurück, Ghost zur Quelle. */
  const cancelDrag = useCallback(
    (vx: number, vy: number) => {
      'worklet';
      if (owning.value !== 1 || !isDragActive(phase.value)) return; // nur der eigene Drag (Kalender/Handy haben eigene)
      probeDragEnd(0);
      const itemId = activeId.value;
      phase.value = PHASE_CANCELLING;
      applyMove(null);
      hoverCell.value = -1;
      hoverSection.value = -1;
      insertIndex.value = -1;
      // the fields turn back into „+ Element“ with the cancel (r12s/p05)
      deleteHover.value = -1;
      deleteCell.value = -1;
      ghostHover.value = withSpring(0, { ...SPRINGS.lift, velocity: 0 });
      settleGhost(itemId, vx, vy);
    },
    [owning, phase, activeId, hoverCell, hoverSection, insertIndex, deleteHover, deleteCell, ghostHover, applyMove, settleGhost],
  );

  // r14-gf2 (GF2 requirement 1): a lift that gets no end any more – its finger left without one, a press comes meanwhile, or (touch)
  // it never moved and stayed silent – is cancelled like Esc: the ghost springs home, ghost, pinned row and dragBusy are freed with
  // the cleanup (clearJs). cancelDrag checks the ownership itself.
  const cancelStale = useCallback(() => {
    'worklet';
    recordPoint(POINT_CANCEL, pointerX.value, pointerY.value, scrollY.value);
    cancelDrag(0, 0);
  }, [pointerX, pointerY, scrollY, cancelDrag]);
  const { lifted: netLifted, live: netLive, gone: netGone, staleOnPress: netStaleOnPress } = useLiftNet(phase, owning, cancelStale, isTouch);

  /** Hit-Test am Ghost-Mittelpunkt (Inhaltskoordinaten) und Relayout beim Zielwechsel. */
  const hitAndRelayout = useCallback(() => {
    'worklet';
    if (owning.value !== 1 || !isDragActive(phase.value)) return;
    const g = geometry.value;
    if (!g) return;
    // React hat mitten im Drag neu veröffentlicht (Board hält das Layout nur in `dragging` zurück): neue Ruhelage übernehmen;
    // der Treffer unten legt das Ziel darauf neu an. Steht das Kasterl nicht mehr in seiner Zelle, endet der Drag.
    if (g !== ownGeometry.value) {
      if (!adoptGeometry(g, activeId.value)) {
        // die veröffentlichte Lage gilt, nichts mehr zurückrechnen (die Modelle sind neu) – nur der Ghost federt heim
        ownGeometry.value = g;
        lastMove.value = null;
        cancelDrag(0, 0);
        return;
      }
      // the new rest geometry's lift state: the source cell's band before the lift places are taken again (r12fs/fs2, W1)
      openSourceBand();
      takeStartPlace();
    }
    // world coordinates (r12s/p11): the sideways offset added, hidden content under the frozen KW column not hit (contentX)
    const side = sideScroll.value;
    const sx = scrollX.value;
    const vw = viewportW.value;
    // r12c/p16b2 (Anf. 5, Konzept §15): Shift held with the mouse while the card carries documents – the target is the card under
    // the POINTER, never a cell: the board rests as at the lift (no gap, no delete zone), the drop takes the documents over
    // (docTake.ts). Only inside the rows' viewport, never over the frozen KW pane or the details lying over the board.
    if (takeArmed.value === 1 && takeShift.value === 1) {
      const lx = pointerX.value - containerX.value;
      const ly = pointerY.value - containerY.value;
      const bl = takeBlocked.value;
      const overDetails = bl !== null && pointerX.value >= bl.x && pointerX.value < bl.x + bl.w && pointerY.value >= bl.y && pointerY.value < bl.y + bl.h;
      const inside = lx >= 0 && lx < vw && ly >= 0 && ly < viewportH.value && !overDetails;
      const box = inside ? cardAmongTargets(contentX(lx, sx, side, vw, false), ly + scrollY.value, cardTargets.value, rowGeom.value, activeId.value) : undefined;
      // the „Löschen“ field turns back into „+ Element“ while Shift is held: nothing is deleted in this mode
      leaveDeleteZone();
      if (deleteCell.value !== -1) deleteCell.value = -1;
      if (lastMove.value !== null) applyMove(null);
      hoverCell.value = -1;
      hoverSection.value = -1;
      insertIndex.value = -1;
      const id = box ? box.id : '';
      if (box) takeRing.value = { x: box.x, y: box.y, w: box.w, h: box.h };
      if (id !== takeTarget.value) {
        probeTargetChange();
        takeTarget.value = id;
        takeOk.value = 0;
        scheduleOnRN(docTakeTargetJs, id);
      }
      return;
    }
    if (takeTarget.value !== '') {
      takeTarget.value = '';
      takeOk.value = 0;
      scheduleOnRN(docTakeTargetJs, '');
    }
    const cx = contentX(ghostX.value + ghostW.value / 2 - containerX.value, sx, side, vw, true);
    const cy = ghostY.value + ghostH.value / 2 - containerY.value + scrollY.value;
    // r12s/p05: a delete zone under the pointer – drawn there or at its lift place (P05-B1), the latter only while the card is in
    // a cell and only below what that cell draws there now (P05-B4, P13-B1) – wins over a compartment band under the pointer, and
    // that over the cell under the ghost's centre, there below its compartments (core: boardDropSpot, r12s/p13)
    const px = contentX(pointerX.value - containerX.value, sx, side, vw, false);
    const py = pointerY.value - containerY.value + scrollY.value;
    const lift = isRemovalMove(lastMove.value) ? null : liftRects.value;
    const current = { zone: deleteHover.value, anchor: ZONE_HERE, cell: hoverCell.value, section: hoverSection.value, index: insertIndex.value };
    // P05-B5: in an auto-scroll band that moves the board under the pointer no delete zone counts (the same bands as autoScroll
    // below; at the start or end of the content nothing moves there, the zones count)
    const band = isTouch ? AUTO_SCROLL.zoneTouch : AUTO_SCROLL.zoneMouse;
    const vy = autoScrollVelocity(pointerY.value - containerY.value, 0, viewportH.value, band, 1);
    const vx = sideAutoScrollVelocity(pointerX.value - containerX.value, side, vw, band, 1);
    const moving = scrollsUnderPointer(vy, scrollY.value, Math.max(0, totalHeight.value - viewportH.value)) || scrollsUnderPointer(vx, sx, maxScrollX(side, vw));
    // r12fs/fs2 (V286): the armed cell follows the pointer – frozen while the board moves under it (P05-B5: rows pass by about
    // three times a second); after Shift (-1) the cell under the pointer takes it again. Written only when it changes.
    if (!moving) {
      const armed = armedDeleteCell(px, py, g.rects, deleteCell.value, tunedHysteresis(), zoneHitH);
      if (armed !== deleteCell.value) deleteCell.value = armed;
    }
    // R14-L2: the start place in content coordinates (its row's top now)
    const sp = startSlot.value;
    const startRow = sp.cell >= 0 ? rowGeom.value[sp.week] : undefined;
    const start = startRow ? { cell: sp.cell, section: sp.section, index: sp.index, x: sp.x, y: startRow.top + sp.y, w: sp.w, h: sp.h } : undefined;
    // r14-gl8 (GPV1): the lift rectangles also over a zone – an empty cell's strip counts below its row's old bottom there too
    const target = boardDropSpot(px, py, cx, cy, g.cells, lift, deleteCell.value, current, tunedHysteresis(), zoneHitH, cardTargets.value, activeId.value, tunedDeadzone(), !moving, stageLock.value, start, liftRects.value);
    if (target.zone >= 0) {
      if (target.zone !== deleteHover.value) {
        probeTargetChange();
        enterDeleteZone(target.zone, target.anchor);
      }
      return;
    }
    // off the zone: no hover; the card stays out of every cell until a cell is hit (the zone does not move back under the pointer)
    leaveDeleteZone();
    const cell = target.cell;
    if (cell < 0) return;
    // r13-w2 (W-E10): a week item with points stays in its week – another week's cell is no target, the board rests there
    if (liftLocked.value === 1 && g.cells[cell].week !== sourceWeek.value) {
      if (lockedOut.value === 0) {
        probeTargetChange();
        lockedOut.value = 1;
        if (lastMove.value !== null) applyMove(null);
        hoverCell.value = -1;
        hoverSection.value = -1;
        insertIndex.value = -1;
      }
      return;
    }
    lockedOut.value = 0;
    if (cell !== hoverCell.value || target.section !== hoverSection.value || target.index !== insertIndex.value) {
      probeTargetChange();
      recordTarget({ week: g.cells[cell].week, columnId: g.cells[cell].columnId, index: target.index });
      relayout(cell, target.section, target.index, false);
    }
  }, [
    owning,
    phase,
    geometry,
    activeId,
    ghostX,
    ghostY,
    ghostW,
    ghostH,
    containerX,
    containerY,
    scrollY,
    scrollX,
    sideScroll,
    viewportW,
    viewportH,
    totalHeight,
    isTouch,
    pointerX,
    pointerY,
    hoverCell,
    hoverSection,
    insertIndex,
    ownGeometry,
    lastMove,
    deleteHover,
    liftRects,
    cardTargets,
    zoneHitH,
    adoptGeometry,
    openSourceBand,
    cancelDrag,
    relayout,
    enterDeleteZone,
    leaveDeleteZone,
    applyMove,
    rowGeom,
    deleteCell,
    takeArmed,
    takeShift,
    takeBlocked,
    takeTarget,
    takeOk,
    takeRing,
    liftLocked,
    lockedOut,
    stageLock,
    sourceWeek,
    startSlot,
    takeStartPlace,
  ]);
  useEffect(() => {
    rehitRef.current = hitAndRelayout;
  }, [hitAndRelayout]);

  // Auto-Scroll und Abbruch-Anforderung nur während eines eigenen Drags (sonst keine Frame-Schleife: Akku, Wärme). r14-gf3
  // (requirement 4): one stable function – Reanimated unregisters a frame callback and registers it anew whenever the function
  // changes (its effect depends on it), and the board renders while an auto-scroll moves the window of weeks
  const onAutoScrollFrame = useCallback(
    (frame: FrameInfo) => {
      'worklet';
      if (owning.value !== 1 || !isDragActive(phase.value)) return;
      if (cancelRequested.value) {
        cancelRequested.value = 0;
        cancelDrag(0, 0);
        return;
      }
      // Auto-Scroll erst ab der ersten Bewegung (Plan §5.6: lifted → dragging), wie Handy und Kalender: wer in der Zone
      // hebt und hält, scrollt nicht von selbst, und das Ziel wechselt nicht ohne Fingerbewegung
      if (phase.value !== PHASE_DRAGGING) return;
      const dt = frame.timeSincePreviousFrame ?? 16;
      const zone = isTouch ? AUTO_SCROLL.zoneTouch : AUTO_SCROLL.zoneMouse;
      const vmax = isTouch ? AUTO_SCROLL.vmaxTouch : AUTO_SCROLL.vmaxMouse;
      const localY = pointerY.value - containerY.value;
      // r14-gl8 (GPV4): up and down the speed ramps up with the time at the edge (about 150 px/s at the start)
      const v = autoScrollVelocity(localY, 0, viewportH.value, zone, vmax, heldAtEdge(autoScrollEnteredAt.value, frame.timestamp));
      const step = autoScrollStep(autoScrollEnteredAt.value, v, frame.timestamp, AUTO_SCROLL.startDelayMs);
      if (step.enteredAt !== autoScrollEnteredAt.value) autoScrollEnteredAt.value = step.enteredAt;
      // sideways (r12s/p11, „Rand-Verweilen auch waagrecht“): the same band at the frozen KW column and the right edge, own delay
      const side = sideScroll.value;
      const vw = viewportW.value;
      const vx = sideAutoScrollVelocity(pointerX.value - containerX.value, side, vw, zone, vmax);
      const stepX = autoScrollStep(autoScrollEnteredAtX.value, vx, frame.timestamp, AUTO_SCROLL.startDelayMs);
      if (stepX.enteredAt !== autoScrollEnteredAtX.value) autoScrollEnteredAtX.value = stepX.enteredAt;
      if (!step.active && !stepX.active) return;
      const maxY = Math.max(0, totalHeight.value - viewportH.value);
      const nextY = step.active ? scrollStep(scrollY.value, v, dt, maxY) : scrollY.value;
      const nextX = stepX.active ? scrollStep(scrollX.value, vx, dt, maxScrollX(side, vw)) : scrollX.value;
      const movedY = nextY !== scrollY.value;
      const movedX = nextX !== scrollX.value;
      if (!movedY && !movedX) return;
      const t0 = probeWorkBegin();
      scrollY.value = nextY;
      scrollX.value = nextX;
      if (SPLIT_AXES) {
        // natively each axis in its own view (r12s/p11, P11-B9), only the one that moves
        if (movedY) scrollTo(scrollRef, 0, nextY, false);
        if (movedX) scrollTo(scrollRefX, nextX, 0, false);
      } else scrollTo(scrollRef, nextX, nextY, false);
      recordPoint(POINT_MOVE, pointerX.value, pointerY.value, nextY);
      hitAndRelayout();
      probeWorkEnd(t0);
    },
    [owning, phase, cancelRequested, cancelDrag, isTouch, pointerX, pointerY, containerX, containerY, viewportW, viewportH, autoScrollEnteredAt, autoScrollEnteredAtX, sideScroll, totalHeight, scrollX, scrollY, scrollRef, scrollRefX, hitAndRelayout],
  );
  const autoScroll = useFrameCallback(onAutoScrollFrame, false);
  const setAutoScrollActive = autoScroll.setActive;
  // Eingaben des Mappers: nur `owning` und `phase`
  useAnimatedReaction(
    () => owning.value === 1 && isDragActive(phase.value),
    (on, prev) => {
      if (on !== prev) scheduleOnRN(setAutoScrollActive, on);
    },
    [setAutoScrollActive],
  );

  // App-Pause / Anruf → Abbruch (Plan §6.7 Nr. 7); cancelDrag prüft den Besitz
  useEffect(() => onPause(() => scheduleOnUI(cancelDrag, 0, 0)), [cancelDrag]);

  // Board verschwindet mitten in Druck oder Drag (Routen- oder Breitenwechsel): nichts bleibt hängen – ein liegengebliebenes
  // `pressing` oder ein Ghost ohne Controller sperrte sonst die Gesten von Handy-Board und Kalender. Nur der eigene Druck bzw.
  // Drag wird aufgeräumt: auch das Handy-Board setzt PHASE_PRESSING, und beim Breitenwechsel sind beide kurz montiert – ein
  // laufender Druck dort (pressId ≠ ownPressId) bleibt unberührt. ownPressId gilt nur, solange der eigene Druck läuft
  // (onStart und onFinalize leeren es). Beim eigenen Drag Hub, Schatten und Neigung direkt zurück (bricht laufende Federn
  // ab) wie Handy und Kalender: sonst erschiene der nächste Ghost am Handy mit der alten Drehung, bis er sich bewegt.
  const releaseOnUnmount = useCallback(() => {
    'worklet';
    if (phase.value === PHASE_PRESSING && pressId.value !== '' && pressId.value === ownPressId.value) {
      phase.value = PHASE_IDLE;
      pressId.value = '';
    } else if (owning.value === 1) {
      scale.value = 1;
      shadow.value = 0;
      tilt.value = 0;
      finishIdle();
    }
    ownPressId.value = '';
  }, [phase, pressId, ownPressId, owning, scale, shadow, tilt, finishIdle]);
  useEffect(() => () => scheduleOnUI(releaseOnUnmount), [releaseOnUnmount]);

  /**
   * Lift the card of `lift` with the pointer at (x, y) – from its pan's activation (onStart) or, for a press that had to wait
   * (r13-zh1, ZH1-E2), from the reaction below once the previous drop has landed and its data stand. LIFT_WAIT: not yet (the
   * caller keeps the press pending); LIFT_NOW: lifted or refused for good (Esc while pressing, no geometry, the card left its
   * cell, a keyboard preview, a second finger took over).
   */
  const tryLift = useCallback(
    (lift: PendingLift, x: number, y: number): number => {
      'worklet';
      const { itemId, week, columnId, weekLocked, lock, land } = lift;
      const p = phase.value;
      const g = geometry.value;
      // after a committed drop models and geometry match again only once the board has published (`stale` until then)
      const timing = liftTiming(p === PHASE_IDLE || p === PHASE_PRESSING, isDragActive(p), commitPending.value === 1, g === ownGeometry.value);
      if (timing === LIFT_WAIT) return LIFT_WAIT;
      if (timing !== LIFT_NOW) return LIFT_NOW;
      // Der letzte Pointer-Down gehört einem anderen Kasterl (zweiter Finger während der Haltezeit): dessen Druck hat
      // übernommen (pressId), downX/downY gälten hier nicht – kein Lift, sein Druck bleibt unberührt
      if (downId.value !== itemId) return LIFT_NOW;
      const t = cardTargets.value[itemId];
      const row = t ? rowGeom.value[week] : undefined;
      // Tastatur-Vorschau nicht am Ursprung: dieser Griff beendet nur das Heben (Kopfkommentar), erst der nächste hebt
      const keyboardPreview = keyboardMoved.value === 1;
      sourceWeek.value = week;
      sourceColumnId.value = columnId;
      if (keyboardPreview || cancelRequested.value || !g || !t || !row || !adoptGeometry(g, itemId)) {
        // Esc während des Drückens, keine Geometrie oder Kasterl nicht in seiner Zelle: kein Lift
        cancelRequested.value = 0;
        if (p === PHASE_PRESSING && pressId.value === itemId) {
          phase.value = PHASE_IDLE;
          pressId.value = '';
          ownPressId.value = '';
        }
        if (keyboardPreview) scheduleOnRN(cancelKeyboardJs);
        return LIFT_NOW;
      }
      commitPending.value = 0;
      const m = measure(scrollRef);
      if (m) {
        // the rows' viewport: in the web the head strip lies in the scroll area above them (in „Spalten bearbeiten“ with the
        // compartments row's room, r14-gl3), and the client box ends at the scroll bars drawn inside it (r12s/p11, P11-B7)
        const bars = scrollBars.value;
        const inset = scrollInsetTop + room.value;
        containerX.value = m.pageX;
        containerY.value = m.pageY + inset;
        viewportH.value = m.height - inset - bars.bottom;
        viewportW.value = m.width - bars.right;
      }
      const boxX = screenX(t.x, containerX.value, scrollX.value);
      const boxY = containerY.value + row.top + t.y - scrollY.value;
      activeId.value = itemId;
      grabX.value = downX.value - boxX;
      grabY.value = downY.value - boxY;
      ghostW.value = t.w;
      // the ghost as tall as the card shows (r13-kh1: a raised one too – no jump at the lift), kept over any cell while it moves
      ghostH.value = t.h;
      // r13-kh1 (KH1-E2): the card's own height from the models (the rest height only raises its place in a plain cell): the gap
      // and the landing place start from it, and the layout raises them again where they land in a plain cell
      const liftCell = g.cells[hoverCell.value];
      const own = liftHeight(rowModels.value, liftCell.rowIndex, liftCell.columnIndex, sourceIndex.value, t.h);
      activeH.value = own;
      // R13-U11-B1, R13-U11-B5: what decides its meta line after the drop, and its height with the line toggled – read back from
      // its own height, never the raised one (a 48-px place without a meta line would count two title lines)
      liftMeta.value = land ? land.meta : KEEP_HEIGHT;
      liftHasMeta.value = land && !land.hasMeta ? 0 : 1;
      activeHOther.value = land ? cardHeightOtherMeta(own, land.hasMeta, land.density, land.extra) : own;
      liftLocked.value = weekLocked ? 1 : 0;
      stageLock.value = lock;
      lockedOut.value = 0;
      ghostHomeX.value = boxX;
      ghostHomeY.value = boxY;
      ghostX.value = x - grabX.value;
      ghostY.value = y - grabY.value;
      pointerX.value = x;
      pointerY.value = y;
      travel.value = farthestTravel(travel.value, x - downX.value, y - downY.value);
      // r14-mt (E26): the lift point, from which a release without a move counts
      liftX.value = x;
      liftY.value = y;
      liftTravel.value = 0;
      autoScrollEnteredAt.value = -1;
      autoScrollEnteredAtX.value = -1;
      pressId.value = '';
      ownPressId.value = '';
      owning.value = 1;
      phase.value = PHASE_LIFTED;
      netLifted();
      probeDragStart('board');
      // the source cell's „+ Element“ field becomes the delete zone (r12s/p05; one zone at the hand, r12fs/fs2: adoptGeometry
      // put the source cell into hoverCell); the ghost is fully opaque
      vanish.value = 0;
      ghostOpacity.value = 1;
      ghostHover.value = 0;
      ghostHoverDy.value = 0;
      deleteHover.value = -1;
      deleteCell.value = hoverCell.value;
      // the source cell's band „Allgemein“ before the lift heights and lift places are taken (r12fs/fs2, W1)
      openSourceBand();
      // R14-L2: the place the card goes back to when the ghost returns over it
      takeStartPlace();
      // gehoben steht der Ghost gerade, bis die erste Bewegung neigt (keine Restneigung eines abgebrochenen Drags)
      tilt.value = 0;
      scale.value = withSpring(GESTURE.liftScale, { ...SPRINGS.lift, velocity: 0 });
      shadow.value = withSpring(1, { ...SPRINGS.lift, velocity: 0 });
      recordBegin({
        view: 'board',
        geometry: {
          layoutParams: layoutParams.value,
          cellX: cellX.value,
          rowModels: rowModels.value,
          activeId: itemId,
          source: { week, columnId, index: sourceIndex.value },
          containerX: containerX.value,
          containerY: containerY.value,
          scrollY: scrollY.value,
          grabX: grabX.value,
          grabY: grabY.value,
          ghostW: ghostW.value,
          ghostH: ghostH.value,
        },
        params: { hysteresisPx: tunedHysteresis(), deadzonePx: tunedDeadzone() },
      });
      scheduleOnRN(liftJs, itemId, week);
      return LIFT_NOW;
    },
    [
      phase,
      geometry,
      commitPending,
      ownGeometry,
      downId,
      cardTargets,
      rowGeom,
      keyboardMoved,
      sourceWeek,
      sourceColumnId,
      cancelRequested,
      adoptGeometry,
      pressId,
      ownPressId,
      cancelKeyboardJs,
      scrollRef,
      scrollBars,
      containerX,
      containerY,
      scrollInsetTop,
      room,
      viewportH,
      viewportW,
      scrollX,
      scrollY,
      activeId,
      grabX,
      grabY,
      downX,
      downY,
      ghostW,
      ghostH,
      activeH,
      liftMeta,
      liftHasMeta,
      activeHOther,
      liftLocked,
      stageLock,
      lockedOut,
      ghostHomeX,
      ghostHomeY,
      ghostX,
      ghostY,
      pointerX,
      pointerY,
      travel,
      liftX,
      liftY,
      liftTravel,
      autoScrollEnteredAt,
      autoScrollEnteredAtX,
      owning,
      vanish,
      ghostOpacity,
      ghostHover,
      ghostHoverDy,
      deleteHover,
      deleteCell,
      hoverCell,
      openSourceBand,
      takeStartPlace,
      tilt,
      scale,
      shadow,
      layoutParams,
      cellX,
      rowModels,
      sourceIndex,
      liftJs,
      netLifted,
    ],
  );

  // r13-zh1 (ZH1-E2): a waiting press lifts once the previous drop has landed and the board has laid out its data – looked at
  // again whenever the phase, the commit or the geometry changes (inputs of the mapper: these and the pending press, never a
  // per-frame value: the geometry changes only with a target or a publish). It lifts where its pointer is now.
  useAnimatedReaction(
    () => {
      if (pendingLift.value === null) return false;
      const p = phase.value;
      return liftTiming(p === PHASE_IDLE || p === PHASE_PRESSING, isDragActive(p), commitPending.value === 1, geometry.value === ownGeometry.value) !== LIFT_WAIT;
    },
    (ready, prev) => {
      if (!ready || prev === true) return;
      const lift = pendingLift.value;
      if (lift === null) return;
      pendingLift.value = null;
      tryLift(lift, pendingX.value, pendingY.value);
    },
    [tryLift],
  );

  /** r13-zh1: the card of a waiting press is gone (unmounted mid-press; natively its handler, in the web no finalize): forget it. */
  const releasePending = useCallback(
    (itemId: Id) => {
      'worklet';
      const lift = pendingLift.value;
      if (lift !== null && lift.itemId === itemId) pendingLift.value = null;
    },
    [pendingLift],
  );

  const makeCardGesture = useCallback(
    (itemId: Id, week: IsoWeek, columnId: Id, options: CardGestureOptions = {}) => {
      const { textZone, weekLocked = false, stageLock: lock = 0, land } = options;
      const pan = Gesture.Pan().maxPointers(1);
      // natively the hold-to-lift blocks both scroll views (r12s/p11: the horizontal one inside the vertical one, P11-B9); the hold
      // itself comes last (r14-gf2: liftAfterHold – natively the shared hold gesture, at the web body Gesture Handler's own)
      if (mode === 'touch') pan.blocksExternalGesture(scrollNative, scrollNativeX);
      else if (mode === 'mouse') pan.minDistance(GESTURE.mouseMinDistance).mouseButton(MouseButton.LEFT).activeCursor('grabbing');
      // r14-ks (E22): in the mobile web the body is the only place a card lifts – after the hold, a stylus from 4 px
      const stylusLift = mode === 'grip';
      // a hold lifts natively and in the mobile web (the mouse from 4 px)
      const holds = mode === 'touch' || stylusLift;
      // r14-gf3 (E1): only a lift of the mouse let go in place is a click
      const mouse = mode === 'mouse';
      const built = pan
        .onTouchesDown((e, manager) => {
          'worklet';
          // r14-gf2: a lift whose finger left without an end is stale – this press ends it (the net) and goes on as after a cancel
          if (netStaleOnPress()) cancelStale();
          // r13-u12: in the mode „Auswählen“ dragging rests – a tap chooses, a swipe scrolls
          if (selectingShared.value === 1) {
            manager.fail();
            return;
          }
          // r13-u4: the title writes and the press is exactly on its text – the text's (a pull marks, holding shows the loupe)
          const zone = textZone ? textZone.value : null;
          if (zone && e.numberOfTouches === 1) {
            const t = e.allTouches[0];
            if (t && onTitleText(zone, t.x, t.y)) {
              manager.fail();
              return;
            }
          }
          const p = phase.value;
          if (p === PHASE_IDLE) return;
          // Drücken blockiert niemanden (bleibt ein Druck hängen, übernimmt der nächste); zweiter Finger beendet ihn. r13-zh1
          // (ZH1-E2): neither does a drag that only lands or springs back – a press on another card begins and lifts once the
          // landing is done and the drop's data stand (tryLift, pendingLift)
          if (!isDragActive(p)) {
            if (e.numberOfTouches > 1) manager.fail();
            return;
          }
          // fremde Handler während eines Drags gar nicht erst aktiv werden lassen; zweiter Finger = Abbruch (onEnd ohne Erfolg)
          if (activeId.value !== itemId || e.numberOfTouches > 1) manager.fail();
        })
        .onBegin((e) => {
          'worklet';
          // Pointer-Down merken: der Griff-Offset bezieht sich auf den Startpunkt, nicht auf die Aktivierung (Pan setzt seine
          // translation beim Aktivieren zurück, sie taugt dafür nicht). Auch während eine Drop-Feder läuft – endet sie vor
          // der Aktivierung, hebt dieser Druck; `downId` sagt, wessen Punkt es ist.
          downX.value = e.absoluteX;
          downY.value = e.absoluteY;
          downId.value = itemId;
          travel.value = 0;
          const p = phase.value;
          if (p !== PHASE_IDLE && p !== PHASE_PRESSING) return; // ein Drag läuft oder federt: dessen Aufnahme nicht stören
          recordPoint(POINT_DOWN, e.absoluteX, e.absoluteY, scrollY.value);
          cancelRequested.value = 0;
          pressId.value = itemId;
          ownPressId.value = itemId;
          phase.value = PHASE_PRESSING;
        })
        .onStart((e) => {
          'worklet';
          // r13-zh1 (ZH1-E2): while the previous drop still lands or its data are not laid out, the press waits and lifts as soon
          // as they stand (the reaction above), at the pointer of its latest move
          const lift: PendingLift = { itemId, week, columnId, weekLocked, lock, land };
          if (tryLift(lift, e.absoluteX, e.absoluteY) !== LIFT_WAIT) return;
          pendingLift.value = lift;
          pendingX.value = e.absoluteX;
          pendingY.value = e.absoluteY;
        })
        .onTouchesMove((e, manager) => {
          'worklet';
          // Stift (Pencil) am Körper: wie die Maus ohne Haltezeit – ab 4 px Weg heben (vor der Fehlgrenze des Pans bei 15 px)
          if (stylusLift && e.pointerType === PointerType.STYLUS && phase.value === PHASE_PRESSING && pressId.value === itemId) {
            const t = e.allTouches[0];
            if (t) {
              const dx = t.absoluteX - downX.value;
              const dy = t.absoluteY - downY.value;
              if (dx * dx + dy * dy >= GESTURE.mouseMinDistance * GESTURE.mouseMinDistance) manager.activate();
            }
            return;
          }
          // Zeigerposition auch aus den Touch-Daten (Auto-Scroll-Zone); der Treffer bleibt bei onUpdate. Eine echte
          // Bewegung zählt als erste Bewegung (lifted → dragging), auch wenn onUpdate sie im Web verliert (Kopfkommentar)
          const waiting = pendingLift.value;
          if (waiting !== null && waiting.itemId === itemId) {
            // r13-zh1: a waiting press lifts where its pointer is then
            const w = e.allTouches[0];
            if (w) {
              pendingX.value = w.absoluteX;
              pendingY.value = w.absoluteY;
            }
            return;
          }
          if (!isDragActive(phase.value) || activeId.value !== itemId) return;
          netLive();
          const touch = e.allTouches[0];
          if (!touch || (touch.absoluteX === pointerX.value && touch.absoluteY === pointerY.value)) return;
          pointerX.value = touch.absoluteX;
          pointerY.value = touch.absoluteY;
          travel.value = farthestTravel(travel.value, touch.absoluteX - downX.value, touch.absoluteY - downY.value);
          liftTravel.value = farthestTravel(liftTravel.value, touch.absoluteX - liftX.value, touch.absoluteY - liftY.value);
          if (phase.value === PHASE_LIFTED) phase.value = PHASE_DRAGGING;
        })
        .onUpdate((e) => {
          'worklet';
          const waiting = pendingLift.value;
          if (waiting !== null && waiting.itemId === itemId) {
            pendingX.value = e.absoluteX;
            pendingY.value = e.absoluteY;
            return;
          }
          if (!isDragActive(phase.value) || activeId.value !== itemId) return;
          netLive();
          if (phase.value === PHASE_LIFTED) phase.value = PHASE_DRAGGING;
          recordPoint(POINT_MOVE, e.absoluteX, e.absoluteY, scrollY.value);
          const t0 = probeWorkBegin();
          pointerX.value = e.absoluteX;
          pointerY.value = e.absoluteY;
          travel.value = farthestTravel(travel.value, e.absoluteX - downX.value, e.absoluteY - downY.value);
          liftTravel.value = farthestTravel(liftTravel.value, e.absoluteX - liftX.value, e.absoluteY - liftY.value);
          ghostX.value = e.absoluteX - grabX.value;
          ghostY.value = e.absoluteY - grabY.value;
          tilt.value = withSpring(tiltDeg(e.velocityX), { ...SPRINGS.tilt, velocity: 0 });
          hitAndRelayout();
          probeWorkEnd(t0);
        })
        .onTouchesUp((e) => {
          'worklet';
          // Loslassen: pointerup trägt die echte Endposition (die Bewegung über den Kasterl-Rand fehlt onUpdate/onEnd im Web);
          // hier ein letztes Mal treffen – onEnd übernimmt diesen Stand. Nativ kommt nichts Neues hinzu.
          if (!isDragActive(phase.value) || activeId.value !== itemId) return;
          // r14-gf2: the finger left – the end follows at once; if it does not, the net cancels after its grace
          netGone();
          const touch = e.changedTouches.length > 0 ? e.changedTouches[0] : e.allTouches[0];
          if (!touch) return;
          const gx = touch.absoluteX - grabX.value;
          const gy = touch.absoluteY - grabY.value;
          if (gx === ghostX.value && gy === ghostY.value) return; // an dieser Stelle schon getroffen
          if (phase.value === PHASE_LIFTED) phase.value = PHASE_DRAGGING;
          recordPoint(POINT_MOVE, touch.absoluteX, touch.absoluteY, scrollY.value);
          const t0 = probeWorkBegin();
          pointerX.value = touch.absoluteX;
          pointerY.value = touch.absoluteY;
          travel.value = farthestTravel(travel.value, touch.absoluteX - downX.value, touch.absoluteY - downY.value);
          liftTravel.value = farthestTravel(liftTravel.value, touch.absoluteX - liftX.value, touch.absoluteY - liftY.value);
          ghostX.value = gx;
          ghostY.value = gy;
          hitAndRelayout();
          probeWorkEnd(t0);
        })
        .onTouchesCancelled(() => {
          'worklet';
          // r14-gf2: natively also what a failed recognizer sends when iOS resets it at the end of the touch sequence (the pointer
          // tracker cancels the pointers it still holds) – for a lift without an end the only sign that the finger left
          if (isDragActive(phase.value) && activeId.value === itemId) netGone();
        })
        .onEnd((e, success) => {
          'worklet';
          if (!isDragActive(phase.value) || activeId.value !== itemId) return;
          if (!success) {
            // Handler abgebrochen (zweiter Finger → manager.fail(), System-Cancel): nie als Drop speichern
            recordPoint(POINT_CANCEL, pointerX.value, pointerY.value, scrollY.value);
            cancelDrag(e.velocityX, e.velocityY);
            return;
          }
          // Ziel = letzter Hit-Test-Stand, nicht e.absoluteX/Y (Kopfkommentar); hat React inzwischen neu veröffentlicht,
          // an der letzten Ghost-Position neu treffen
          recordPoint(POINT_UP, pointerX.value, pointerY.value, scrollY.value);
          if (geometry.value !== ownGeometry.value) hitAndRelayout();
          if (!isDragActive(phase.value)) return; // dabei abgebrochen (Kasterl verschwunden)
          // r12c/p16b2 (Anf. 5): released with Shift – on a card that lacks one of its documents they hang on it too (the last
          // hit of the moves), the card itself flies home; anywhere else nothing changes
          if (takeArmed.value === 1 && takeShift.value === 1) {
            const to = takeOk.value === 1 ? takeTarget.value : '';
            takeTarget.value = '';
            takeOk.value = 0;
            scheduleOnRN(docTakeTargetJs, '');
            deleteCell.value = -1;
            cancelDrag(e.velocityX, e.velocityY);
            scheduleOnRN(takeJs, itemId, to);
            return;
          }
          const g = geometry.value;
          // released over a delete zone (r12s/p05): delete with the vanish; the zone keeps its hover until the ghost is gone
          const zone = deleteHover.value;
          if (g && zone >= 0 && zone < g.rects.length) {
            probeDragEnd(0, true);
            phase.value = PHASE_DROPPING;
            commitPending.value = 1;
            vanish.value = VANISH_RUNNING;
            scheduleOnRN(deleteJs, itemId);
            vanishGhost(zone, e.velocityX, e.velocityY);
            return;
          }
          // the field turns back into „+ Element“ with the release (r12s/p05)
          deleteCell.value = -1;
          // r13-w2 (W-E10): released over another week with a week item that has points – back home, the toast says why
          if (lockedOut.value === 1) {
            lockedOut.value = 0;
            cancelDrag(e.velocityX, e.velocityY);
            scheduleOnRN(lockedJs);
            return;
          }
          const cell = hoverCell.value;
          if (!g || cell < 0 || cell >= g.cells.length) {
            // kein Ziel: zurück zur Quelle (kein ungültiges Ziel → keine Warn-Haptik)
            cancelDrag(e.velocityX, e.velocityY);
            return;
          }
          const target = g.cells[cell];
          const index = insertIndex.value;
          const section = hoverSection.value;
          const weekChanged = target.week !== sourceWeek.value;
          const columnChanged = target.columnId !== sourceColumnId.value;
          const unchanged = !weekChanged && !columnChanged && section === sourceSection.value && index === sourceSecIndex.value;
          probeDragEnd(classifyGesture('board', { weekChanged, columnChanged }) ?? 0, !unchanged);
          phase.value = PHASE_DROPPING;
          // Mit der Maus ab 4 px gehoben und ohne Bewegung losgelassen: ein langsamer Klick – Auswahl statt stillem Drop. Am Touch
          // (r14-gf3, E1, N215-3) ist Loslassen ohne Ziel nach dem Halten ein Abbruch: das Kasterl gleitet heim, nichts wird gewählt.
          // R14-NA-B2: „ohne Bewegung“ ist der weiteste Weg vom Druckpunkt, nicht der Loslasspunkt (hin und zurück ist ein Zug)
          const moved = farthestTravel(travel.value, pointerX.value - downX.value, pointerY.value - downY.value);
          // with the card's edges in the window at the lift (r12s/p10: under the overlay the details' title is edited; r13-g5: the
          // right edge for the overlay on the right)
          if (liftReleaseTaps(mouse, unchanged, moved, TAP_SLOP_PX)) scheduleOnRN(tapSelectJs, itemId, ghostHomeX.value, ghostHomeX.value + ghostW.value);
          if (!unchanged) {
            commitPending.value = 1;
            scheduleOnRN(commitJs, { itemId, week: target.week, columnId: target.columnId, section, index });
          } else if (lastMove.value !== null) {
            // nothing to commit, so no publish follows: the board goes back to rest itself – the band „Allgemein“ of the source
            // cell closes, held rows settle (r12fs/fs2)
            applyMove(null);
          }
          // r14-mt (E26, N235): held at the touch and let go at its place without a move since the lift – the card's menu at
          // the place the ghost springs back to (settleGhost's, after the board went back to rest); a stylus of the mobile web lifts
          // by moving, like the mouse, and opens none
          const held = mode === 'touch' || (stylusLift && e.pointerType !== PointerType.STYLUS);
          if (liftReleaseOpensMenu(held, unchanged, farthestTravel(liftTravel.value, pointerX.value - liftX.value, pointerY.value - liftY.value))) {
            const rest = cardTargets.value[itemId];
            const restRow = rest ? rowGeom.value[rest.week] : undefined;
            if (rest && restRow) scheduleOnRN(holdMenuJs, itemId, screenX(rest.x, containerX.value, scrollX.value), containerY.value + restRow.top + rest.y - scrollY.value, rest.w, rest.h);
          }
          settleGhost(itemId, e.velocityX, e.velocityY);
        })
        .onFinalize((e) => {
          'worklet';
          // r13-zh1: released (or cancelled) before it could lift – it never lifts
          const waiting = pendingLift.value;
          if (waiting !== null && waiting.itemId === itemId) pendingLift.value = null;
          if (isDragActive(phase.value) && activeId.value === itemId) {
            // Abbruch ohne onEnd (Handler nie aktiv, nativ auch Detector abgeräumt – im Web nicht: dort Card.tsx): zurück zur Quelle
            recordPoint(POINT_CANCEL, e.absoluteX, e.absoluteY, scrollY.value);
            cancelDrag(0, 0);
          }
          if (activeId.value === itemId) probeDragEnd(0);
          if (phase.value === PHASE_PRESSING && pressId.value === itemId) {
            phase.value = PHASE_IDLE;
            pressId.value = '';
          }
          // Der eigene Druck ist vorbei: ein späterer Druck desselben Elements am Handy-Board (gleiche Id) ist nicht mehr
          // „unserer“ – sonst setzte releaseOnUnmount ihn zurück
          if (ownPressId.value === itemId) ownPressId.value = '';
          // Aufnahme beenden – nur die eigene: der abgewiesene Handler eines zweiten Fingers schlösse sonst die laufende
          const p = phase.value;
          if (p === PHASE_IDLE || p === PHASE_PRESSING || activeId.value === itemId) recordEnd();
        });
      // r14-gf2 (GF2 requirement 2): natively the shared hold gesture lifts (a LongPress) and hands the moves to this pan
      return holds ? liftAfterHold(built, holdMs, 'board') : built;
    },
    [
      phase,
      activeId,
      sourceWeek,
      sourceColumnId,
      downX,
      downY,
      downId,
      pointerX,
      pointerY,
      travel,
      liftX,
      liftY,
      liftTravel,
      grabX,
      grabY,
      ghostX,
      ghostY,
      ghostW,
      ghostHomeX,
      tilt,
      geometry,
      hoverCell,
      hoverSection,
      insertIndex,
      sourceSection,
      sourceSecIndex,
      scrollY,
      cancelRequested,
      pressId,
      mode,
      holdMs,
      scrollNative,
      scrollNativeX,
      applyMove,
      lastMove,
      hitAndRelayout,
      settleGhost,
      cancelDrag,
      commitJs,
      tapSelectJs,
      holdMenuJs,
      cardTargets,
      rowGeom,
      containerX,
      containerY,
      scrollX,
      commitPending,
      ownGeometry,
      ownPressId,
      vanish,
      deleteCell,
      deleteHover,
      deleteJs,
      vanishGhost,
      takeArmed,
      takeShift,
      takeTarget,
      takeOk,
      takeJs,
      lockedOut,
      lockedJs,
      tryLift,
      pendingLift,
      pendingX,
      pendingY,
      netStaleOnPress,
      cancelStale,
      netLive,
      netGone,
    ],
  );

  return useMemo(
    () => ({ scrollRef, scrollNative, scrollHandler, scrollRefX, scrollNativeX, scrollHandlerX, makeCardGesture, releasePending, mode, isTouch, landColumn }),
    [scrollRef, scrollNative, scrollHandler, scrollRefX, scrollNativeX, scrollHandlerX, makeCardGesture, releasePending, mode, isTouch, landColumn],
  );
}
