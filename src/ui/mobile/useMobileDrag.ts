// Drag-Controller des Mobile-Boards (Plan §6.3, §5.5, §5.6): Lift per measure(), Hit-Test über listHitTest (Kern, mit
// Hysterese und Totzone) gegen die Ruhe-Geometrie der AKTIVEN Seite, federnde Lücke statt Einfügelinie, Auto-Scroll mit
// Klemme auf das Inhaltsende, Kanten-Paging über edgeStep (350 ms Verweilen, seit r14-gf3 eine Woche je Besuch der Kante) in
// Pager-Koordinaten.
//
// Zustände (DragContext, Plan §5.6): idle → pressing (onBegin) → lifted (onStart) → dragging (erste verarbeitete
// Bewegung; erst dann laufen Kanten und Auto-Scroll) → dropping (onEnd mit Ziel) | cancelling (Esc, App-Pause, zweiter
// Finger, onEnd ohne Erfolg, kein Ziel, abgelehnter Drop) → idle. Ein Druck ohne Lift (Tipp, Scroll-Beginn, Pager-Wischen)
// endet pressing → idle und blockiert niemanden. Der Drag-Kontext ist app-weit (Board und Kalender teilen `phase`):
// Frame-Schleife, Esc, App-Pause, Auto-Scroll und Kanten betreffen nur den EIGENEN Drag (`owner`). Der Druckpunkt
// (downX/downY) gehört dem Kasterl in `downId`: drückt ein zweiter Finger während der Haltezeit ein anderes Kasterl, hebt
// das erste nicht mehr (sein Griff-Offset käme sonst vom fremden Finger) – wie am Board.
//
// Tastatur-Drag (Web, appStore.keyboardLift; gilt auch am Handy-Board im schmalen Fenster): der Zeiger gewinnt wie am
// Board – ein Lift beendet das Heben. Steht dessen Vorschau nicht am Ursprung, hebt der Griff nichts und beendet nur das
// Heben: der Abbruch stellt Lage und sortKeys her, die Geometrie änderte sich sonst unter dem Drag.
//
// Seitenmodell: jede Wochenseite baut ihre Ruhe-Geometrie selbst (MobilePage über buildPageGeom aus dem Kern, aus Daten +
// gemessenen Höhen) und meldet sie beim Aktivwerden mit Scroll-Offset und Inhaltshöhe hier an (`onPageActivated`, danach
// `publishGeometry`). Der Scroll-Ref hängt nur an der aktiven Seite. Der Baum einer Seite ändert beim Blättern nie seine
// Form, damit ein aktiver Handler montiert bleibt.
//
// Lücke (Plan §6.3, §5.5 Reflow = Transform-Deltas): eine ReflowSpec (listReflow.ts)
// als SharedValue. Beim Lift ist das Ziel die Quelle selbst (keine Bewegung), bei jedem Zielwechsel entsteht sie neu;
// Kasterl, Abschnitte und der Lücken-Platzhalter lesen sie in eigenen Reaktionen und federn nur per translateY bzw. scaleY.
// Das React-Layout bleibt während des Drags in Ruhe – darum meldet onLayout nie das Wachstum, und der Hit-Test zählt es
// nicht doppelt. Die Quelle bleibt montiert und unsichtbar (`hiddenId`), bis der Ghost gelandet ist.
// Drop: der Commit ändert das Layout; sobald die Seite den neuen Datenstand gerendert hat (useLayoutEffect →
// onDataCommitted), geht die Spec auf Ruhe und jede View basiert um (REFLOW_REBASE): das neue Ruhe-Layout trägt den
// bisherigen Zielversatz; die View verschiebt nur ihre Basis (`base`, siehe reflowTo), eine noch laufende Feder läuft mit
// ihrer Geschwindigkeit weiter (Plan §5.5). Ein Griff, solange der Commit noch aussteht
// (Ghost schon gelandet, langsamer Commit-Render), hebt nicht – wie am Board (`stale`): Geometrie und Quellindex gehörten
// noch zum alten Layout. Drop während des Blätterns (r14-gf3, requirement 3; before: the card faded where it was and landed at
// the column's end of the column the finger had left – it looked like a cancel, N215-2): the drop waits for the new page
// (`dropAfterFlip`, the ghost rests under the finger) and is resolved a frame after the page is active (activate →
// resolveWaiting, after the activation's own onDataCommitted: R14-GF3-B2), at the finger there, exactly as a release after the
// flip. Abgelehnter Drop (Toast) oder No-op: Ziel zurück auf die Quelle, Ghost und Nachbarn
// federn zurück (§5.6). Loslassen am Ort nach dem Heben (r14-gf3, E1, N215-3): mit der Maus ein Klick, am Touch ein Abbruch.
//
// Löschen (r12s/p05, N038 Punkt 2): while a card is lifted the floating „+“ turns into the „Löschen“ bar at the bottom
// (DeleteBar, measured at the lift). The bar is fixed on the screen and wins over every section, the week edges and the
// auto-scroll (core: fixedZoneHit); the auto-scroll band at the bottom sits right above it (viewEndAbove). Over the bar the card
// is in no section – its source closes, no gap opens (closeSourceSpec, exactly the layout after the deletion) – and the ghost
// shrinks towards the finger (ghostHover). Releasing there deletes through the store's deleteItem (the same action as Entf and
// the menu, undo toast) while the ghost shrinks into the bar and fades (SPRINGS.vanish); the deletion re-renders the page, which
// rebases the closed source without a jump (onDataCommitted). A deletion that fails reopens the source and shows the card again.
// New worklets here capture single SharedValues (DragShared destructured below), not `d`.
//
// Holds (r13-k2, K-E2, AS-32 (b) N094): each target the finger hits (hit, gapMeasured) holds what lies above it against the
// spec shown so far (core holdAboveTarget) – the section under the finger only widens around it, a gap that leaves a filled
// compartment for an empty one below slides into it instead of letting it pass under the finger (R13-U9-B3). The ghost flies to
// where the card stands without them (withoutHolds). A drop with a commit keeps them until dataCommitted: its rebase lets them go
// once (ReflowSpec.released, reflowTo) and the next frame drops `released` from the rest spec (dropReleased, R13-K2-B1), so a page
// activated later never rebases by it again. Any other end of the drag lets them go at once (releaseHolds: drop without a commit);
// lift, cancel, flip and the bar set specs without holds.
//
// Compartments (r12s/p13 requirement 5 „Handy-Board ebenso“): a column with compartments is several sections of the page geometry
// (one per compartment, then its cards without one – pageSections); hit test, gap and landing work on them unchanged, the
// landing with the section's own list offset (listOffsetOf). The source is found again by its column AND compartment (sourceSlot),
// and the drop hands the compartment to the board (MobileDropIntent.slotId), which commits cell and compartment in one action.
// The gap of a section has the height the card lands with there (P13-B6): each placeholder draws the card as it will stand in
// its section (droppedItem – a weekday compartment gives an undated card its date line, a frame is narrower) and reports its
// height (reportGapHeight → gapHeights); the new layout then carries exactly the gap and the commit rebases without a jump.
//
// Die Maße der Seite (Kopf, Abstände) kommen aus dem Kern (MOBILE_PAGE) und liegen hier, nicht in MobilePage: MobilePage
// und MobileCard importieren Werte aus diesem Modul, ein Rückimport schlösse einen Laufzeit-Zyklus (Werte auf Modulebene
// wären beim Laden noch undefined).

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import { type ComposedGesture, Gesture, MouseButton, type NativeGesture, type PanGesture, PointerType } from 'react-native-gesture-handler';
import Animated, {
  type AnimatedRef,
  cancelAnimation,
  type FrameInfo,
  measure,
  scrollTo,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedRef,
  useFrameCallback,
  useSharedValue,
  withDelay,
  withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import type { StageLock } from '@/core/domain/stages';
import type { Id, IsoWeek } from '@/core/domain/types';
import { holdAboveTarget, makeReflowSpec, REST_REFLOW, reflowGapTop, reflowSectionShift, type ReflowSpec, withoutHolds } from '@/core/layout/listReflow';
import { closeSourceSpec, type GapHeights, landedGapHeight, MOBILE_PAGE, NO_GAP_HEIGHTS, type PageGeom, stageLockedHit, withGapHeight } from '@/core/layout/mobileGeometry';
import { AUTO_SCROLL, autoScrollStep, autoScrollVelocity, heldAtEdge, viewEndAbove } from '@/core/physics/autoScroll';
import { EDGE, edgeArmStep, type EdgeSide, edgeSideAt, edgeStep } from '@/core/physics/edgePaging';
import { deleteHoverLift, deleteHoverShiftX, fixedZoneHit } from '@/core/physics/hitTest';
import { listHitTest, listOffsetOf } from '@/core/physics/listHitTest';
import { farthestTravel, liftReleaseOpensMenu, liftReleaseTaps } from '@/core/physics/liftRelease';
import { LIFT_NOW, LIFT_WAIT, liftTiming } from '@/core/physics/pendingLift';
import { GESTURE, SPRINGS } from '@/core/physics/springs';
import { clampVelocity, tiltDeg } from '@/core/physics/tilt';
import { POINT_CANCEL, POINT_DOWN, POINT_MOVE, POINT_UP, recordBegin, recordEnd, recordPoint, recordTarget } from '@/dev/gestureRecorder';
import { probeDragEnd, probeDragStart, probeTargetChange, probeViewAnimEnd, probeViewAnimStart, probeWorkBegin, probeWorkEnd } from '@/dev/perfProbe';
import { classifyGesture } from '@/dev/perfStats';
import { tunedDeadzone, tunedHysteresis, tunedReflowSpring, useTunedHoldMs } from '@/dev/tuning';
import { haptics } from '@/platform/haptics';
import { onPause } from '@/platform/lifecycle';
import {
  type DragShared,
  isDragActive,
  PHASE_CANCELLING,
  PHASE_DRAGGING,
  PHASE_DROPPING,
  PHASE_IDLE,
  PHASE_LIFTED,
  PHASE_PRESSING,
  useDragJs,
  useDragShared,
} from '@/ui/drag/DragContext';
import { detectDragMode, type DragMode } from '@/ui/drag/useBoardDrag';
import { useGhostStore } from '@/ui/drag/ghostStore';
import { liftAfterHold } from '@/ui/drag/holdGesture';
import { useLiftNet } from '@/ui/drag/liftNet';
import { keyboardLiftMoved, useAppStore } from '@/ui/state/appStore';
import { selectingShared, useBoardSelection } from '@/ui/state/boardSelection';
import { requestHoldMenu } from '@/ui/state/itemUi';

/** Kopf eines Abschnitts; der Drag-Controller rechnet mit genau diesem Versatz zwischen Abschnitts- und Listenoberkante. */
export const SECTION_HEADER_H = MOBILE_PAGE.headerH;
/** Abstand zwischen zwei Kasterln einer Liste (ReflowSpec.spacing). */
export const CARD_GAP = MOBILE_PAGE.cardGap;
/** Höhe der leeren Liste („+“-Feld; ReflowSpec.emptyHeight). */
export const EMPTY_LIST_H = MOBILE_PAGE.emptyListH;

/** Gehoben und ohne nennenswerte Bewegung losgelassen: mit der Maus ein (langer) Klick (D4, wie am Board; liftReleaseTaps). */
const TAP_SLOP_PX = 10;
/** Druck-Rückmeldung (D5): erst nach dieser Verzögerung – ein Scroll-Beginn bricht den Druck vorher ab, nichts flackert. */
const PRESS_DELAY_MS = 120;
/** Gedrückt gibt das Kasterl um so viel nach (scale 1 − PRESS_SCALE um die Mitte, MobileCard). */
export const PRESS_SCALE = 0.02;

/** Druck beginnt (Kasterl): nach PRESS_DELAY_MS federt `pressed` auf 1 (MobileCard zeichnet scale 0,98). */
export function pressIn(pressed: SharedValue<number>): void {
  'worklet';
  pressed.value = withDelay(PRESS_DELAY_MS, withSpring(1, { ...SPRINGS.tilt, velocity: 0 }));
}

/** Druck endet (Loslassen, Abbruch, Lift): zurück auf 0; endet er vor der Verzögerung, bleibt es unsichtbar. */
export function pressOut(pressed: SharedValue<number>): void {
  'worklet';
  pressed.value = withSpring(0, { ...SPRINGS.tilt, velocity: 0 });
}

/** Wie die Views die nächste Änderung der Spec übernehmen (`reflowSnap`, siehe reflowTo). */
const REFLOW_SPRING = 0;
export const REFLOW_SNAP = 1;
export const REFLOW_REBASE = 2;
/** `dropAfterFlip`: the page the drop waited for is active, it resolves in the next frame (resolveWaiting, R14-GF3-B2). */
const DROP_RESOLVING = 2;

export interface MobileDropIntent {
  itemId: Id;
  week: IsoWeek;
  columnId: Id;
  /** r12s/p13: the compartment of the target section ('' = none / the cards without one). */
  slotId: string;
  /** Einfügeindex ohne das gehobene Element gezählt (an der Fingerstelle, auch nach einem Blättern: r14-gf3). */
  index: number;
}

/** Ergebnis eines Drops: angewendet (der Speicher hat sich synchron geändert), abgelehnt (Toast) oder nichts zu tun. */
export type MobileDropResult = 'applied' | 'invalid' | 'noop';

const EMPTY_PAGE_GEOM: PageGeom = { week: '', columnIds: [], tops: [], heights: [], count: 0, listOffset: SECTION_HEADER_H, cardYs: [], cardHs: [], cardCounts: [] };

export interface MobileDragController {
  /** Hängt immer an der AKTIVEN Seite. */
  scrollRef: AnimatedRef<Animated.ScrollView>;
  mode: DragMode;
  /** 1 = der laufende Drag gehört diesem Controller (Wochen-Kanten heben sich nur dann). */
  owner: SharedValue<number>;
  /** Ziel-Abschnitt (−1 = keins) – für den Akzent-Wash des Abschnitts und den Platzhalter in der Lücke. */
  hoverSection: SharedValue<number>;
  /** Aktuelle Lücke (Quelle geschlossen, Ziel offen); REST_REFLOW = Ruhe. */
  reflow: SharedValue<ReflowSpec>;
  /** Wie die Views die nächste Änderung der Spec übernehmen: REFLOW_SPRING, REFLOW_SNAP (Lift, Seitenwechsel), REFLOW_REBASE (Commit). */
  reflowSnap: SharedValue<number>;
  /** Element, dessen Kasterl gerade der Ghost bzw. die Lücke vertritt ('' = keins). */
  hiddenId: SharedValue<string>;
  /** Ruhe-Geometrie der aktiven Seite. */
  geom: SharedValue<PageGeom>;
  /** Die aktive Seite meldet ihre Geometrie nach jeder Änderung (Daten, gemessene Höhen). */
  publishGeometry: (g: PageGeom) => void;
  /** Inhaltshöhe der aktiven Seite (Klemme des Auto-Scrolls). */
  setContentHeight: (h: number) => void;
  /**
   * Nach dem Blättern: Scroll-Offset, Inhaltshöhe und Geometrie der neuen aktiven Seite übernehmen, Container messen, Treffer
   * neu rechnen. `pageActive` (SharedValue der Seite) wird im selben UI-Job auf 1 gesetzt: kein Frame zeigt die neue Seite mit
   * der Lücke der alten.
   */
  onPageActivated: (pageScrollY: SharedValue<number>, pageActive: SharedValue<number>, contentHeight: number, g: PageGeom) => void;
  /** Die aktive Seite hat einen neuen Datenstand gerendert (useLayoutEffect): wartet ein Drop-Commit, Lücke auf Ruhe umbasieren. */
  onDataCommitted: () => void;
  /**
   * r12s/p13 P13-B6: the placeholder of section `section` on page `week` measured the lifted card `itemId` as it will land there
   * (height `h`); the gap in that section takes this height (landedGapHeight), the current target's gap springs to it.
   */
  reportGapHeight: (itemId: Id, week: IsoWeek, section: number, h: number) => void;
  /**
   * `pressed` = Druck-Rückmeldung des Kasterls (pressIn/pressOut, nur Touch). r13-u8: `lock` = the stages of a project the card may
   * enter (core/domain/stages stageLockOf: an appointment and an open routine card with points not the last, a done one only it).
   */
  makeCardGesture: (
    itemId: Id,
    week: IsoWeek,
    columnId: Id,
    sectionIndex: number,
    index: number,
    ref: AnimatedRef<Animated.View>,
    pageNative: NativeGesture,
    pressed: SharedValue<number>,
    lock?: StageLock,
  ) => PanGesture | ComposedGesture;
  /** Kasterl wird abgebaut (Unmount, per scheduleOnUI): bricht dessen laufenden Drag ab bzw. beendet dessen Druck. */
  releaseCard: (itemId: Id) => void;
}

/** Steps of a card vanishing into the delete bar (r12s/p05), as bits – as on the board (useBoardDrag). */
const VANISH_RUNNING = 1;
const VANISH_SETTLED = 2;
const VANISH_DELETED = 4;
/** The deletion did not take the card out of the store: the source reopens, the card shows again. */
const VANISH_FAILED = 8;
/** Least distance of the ghost hovering over the delete bar from the screen's edges (P05-B7). */
const GHOST_SCREEN_GAP = 8;

/**
 * Reflow-Versatz einer View setzen (Kasterl, Abschnitt, Lücken-Platzhalter). Gezeichnet wird `v + base`: `v` trägt die
 * Feder, `base` den Versatz eines Umbasierens, der noch nicht in `v` eingerechnet ist. `mode` = reflowSnap, auf inaktiven
 * Seiten REFLOW_SNAP.
 * - Erster Lauf der Reaktion und REFLOW_SNAP: sofort, `base` auf 0 (die Zuweisung bricht eine laufende Feder ab).
 * - REFLOW_SPRING: mit der Nachbarn-Feder (Plan §5.5, Tuning-Regler) auf `target − base`; eine laufende Feder wird
 *   umgelenkt (Reanimated übernimmt ihre Geschwindigkeit), nicht neu gestartet.
 * - REFLOW_REBASE (nach dem Drop-Commit): das neue Ruhe-Layout trägt den bisherigen Zielversatz `prev` schon. Nur `base`
 *   wandert um −prev; die laufende Feder von `v` bleibt, wie sie ist – ihr Ziel ergibt mit der neuen Basis genau `target`
 *   (Invariante in tests/unit/listReflow.test.ts). Lage UND Geschwindigkeit bleiben stetig (Plan §5.5 „umgelenkt, nie neu
 *   gestartet“); eine Zuweisung an `v` bräche die Feder ab, und die nächste begänne bei Geschwindigkeit 0. Der
 *   withSpring-Aufruf auf dasselbe Ziel setzt die laufende Feder nahtlos fort (Reanimated: „triggered twice“) bzw.
 *   endet sofort, wenn `v` schon ruht.
 * - Ruht die Feder, rechnet ihr Callback `base` in `v` ein (die gezeichnete Summe bleibt; beide Werte im selben Worklet,
 *   der Stil-Mapper sieht nur das Paar).
 * Die Reaktion behält `prev` auch, wenn sie mit neuen Abhängigkeiten (neuer Index) neu angelegt wird (useAnimatedReaction
 * hält es in einem eigenen SharedValue).
 * `axes` zählt die laufenden Federn der View für das Perf-HUD (probeViewAnimStart/End, ≤ 50 gleichzeitig animiert).
 * r13-k2: `released` = the view's part of the holds the rebase lets go (ReflowSpec.released: releasedShift, releasedGrowth). The new
 * layout carries only `prev − released`; `base` moves by that, and the spring takes the view from where it stands (the held place)
 * to `target` – the held room closes after the commit render, never with a jump. Without holds 0: as before.
 */
export function reflowTo(v: SharedValue<number>, base: SharedValue<number>, target: number, prev: number | null, mode: number, axes: SharedValue<number>, released = 0): void {
  'worklet';
  if (prev === null || mode === REFLOW_SNAP) {
    // auch bei gleichem Wert zuweisen: das beendet eine laufende Feder (ohne Mapper-Lauf, wenn sich nichts ändert)
    base.value = 0;
    v.value = target;
    return;
  }
  const carried = mode === REFLOW_REBASE ? prev - released : 0;
  if (target === prev && carried === 0) return;
  if (mode === REFLOW_REBASE) base.value = base.value - carried;
  probeViewAnimStart(axes);
  // eine laufende Feder meldet beim Umlenken finished = false (Achse herunter, Basis bleibt für die nächste)
  v.value = withSpring(target - base.value, tunedReflowSpring(), (finished) => {
    'worklet';
    probeViewAnimEnd(axes);
    if (finished && base.value !== 0) {
      v.value = v.value + base.value;
      base.value = 0;
    }
  });
}

export function useMobileDrag(opts: {
  /** Pager (selbst nicht verschoben, trägt die Seiten-Spur): Lage und Breite der Kanten-Zonen, beim Lift gemessen. */
  pagerRef: AnimatedRef<Animated.View>;
  /** 'applied' = ein Patch wurde angewendet (der Store hat sich synchron geändert); sonst abgelehnt bzw. nichts zu tun. */
  onDrop: (intent: MobileDropIntent) => MobileDropResult;
  onFlip: (dir: -1 | 1) => void;
  onLift: (week: IsoWeek, itemId: Id) => void;
  onRelease: () => void;
  /** Mit der Maus gehoben und ohne Bewegung losgelassen: ein langer Klick, er wählt aus (D4; am Touch ein Abbruch, r14-gf3 E1). */
  onTap?: (itemId: Id) => void;
  /** The „Löschen“ bar (DeleteBar), measured at the lift; without it the phone has no delete target. */
  deleteBarRef?: AnimatedRef<Animated.View>;
  /** Released over the bar: delete (the store's deleteItem); its promise ends the drag together with the ghost's vanish. */
  onDeleteDrop?: (itemId: Id) => Promise<void> | void;
}): MobileDragController {
  const d = useDragShared();
  const js = useDragJs();
  // single SharedValues for the delete bar's worklets (rule 3: never the whole `d` in a new closure)
  const { pointerX, pointerY, containerY, viewportH, ghostX, ghostY, ghostW, ghostH, grabX, grabY, scale, shadow, tilt, deleteCell, deleteHover, ghostOpacity, ghostHover, ghostHoverDy, ghostHoverDx } = d;
  // … and for the drop and the page activation (r14-gf3)
  const { activeId, downX, downY, travel, containerX, scrollY, sourceWeek, sourceColumnId, sourceIndex, edgeSide, edgeProgress, edgeEnteredAt } = d;
  // … and for the menu of a hold let go without a move (r14-mt)
  const { liftX, liftY, liftTravel, ghostHomeX, ghostHomeY } = d;
  const deleteBarRef = opts.deleteBarRef;
  /** The bar's screen rectangle, measured at the lift (w 0 = none). */
  const barX = useSharedValue(0);
  const barY = useSharedValue(0);
  const barW = useSharedValue(0);
  const barH = useSharedValue(0);
  /** Vanish into the bar (VANISH_* bits; 0 = none). */
  const vanish = useSharedValue(0);
  // Mapper (useAnimatedReaction) lesen einzelne SharedValues, nie das ganze `d`: Reanimated nimmt jede SharedValue der
  // Closure als Eingabe – mit `d` liefe der Mapper bei jedem der ~40 Drag-Werte an (ghostX/Y, pointerX/Y … je Frame).
  const phaseSv = d.phase;
  const cancelRequestedSv = d.cancelRequested;
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const pagerRef = opts.pagerRef;
  const geom = useSharedValue<PageGeom>(EMPTY_PAGE_GEOM);
  const contentH = useSharedValue(0);
  const hoverSection = useSharedValue(-1);
  const insertIndex = useSharedValue(-1);
  const reflow = useSharedValue<ReflowSpec>({ ...REST_REFLOW });
  const reflowSnap = useSharedValue(REFLOW_SNAP);
  const hiddenId = useSharedValue('');
  // r13-u8 (R13-U8-B4/B5): the stages of a project the lifted card may enter (core/domain/stages StageLock), set at the lift
  const stageLock = useSharedValue(0);
  // Quelle in den Koordinaten der AKTIVEN Seite (−1 = die Quellwoche ist gerade nicht aktiv)
  const specSrcSection = useSharedValue(-1);
  const specSrcIndex = useSharedValue(-1);
  // the source's compartment ('' = none): with the column it finds the source section again on another page (r12s/p13)
  const sourceSlot = useSharedValue('');
  // r12s/p13 P13-B6: per section of the active page the height the lifted card lands with (measured by the placeholders)
  const gapHeights = useSharedValue<GapHeights>(NO_GAP_HEIGHTS);
  // Kanten-Paging: Sperre nach einem Flip, Zahl der Flips (Geste 4), laufender Flip (Kanten-Richtung, bis die neue Seite aktiv ist),
  // Scharfschalten erst nach dem ersten Verlassen der Kanten (ein Kasterl am Rand wird in der 44-px-Zone gehoben) oder, in der
  // Zone gehoben, wenn der Finger seitwärts um die Haltetoleranz zum Rand drückt (r13-k5, R13-K5-D1/B1: edgeArmStep; edgeArmX/Y =
  // Bezugspunkt, beim Lift der Aufsetzpunkt, folgt dem Finger beim senkrechten Ziehen). r14-gf3: 1 = losgelassen, während die
  // Seite blätterte – der Drop wartet auf die neue Seite (activate löst ihn an der Fingerstelle auf); DROP_RESOLVING = die Seite ist
  // aktiv, der Drop löst sich im nächsten Frame (resolveWaiting, R14-GF3-B2)
  const edgeLockUntil = useSharedValue(0);
  const flips = useSharedValue(0);
  const flipPending = useSharedValue(0);
  const dropAfterFlip = useSharedValue(0);
  const edgeArmed = useSharedValue(0);
  const edgeArmX = useSharedValue(0);
  const edgeArmY = useSharedValue(0);
  // the window width: the screen edge ends a push towards the right edge (R13-K5-B4, edgeArmStep)
  const { width: windowWidth } = useWindowDimensions();
  const screenW = useSharedValue(windowWidth);
  useEffect(() => {
    screenW.value = windowWidth;
  }, [screenW, windowWidth]);
  // Pager in Fensterkoordinaten (beim Lift gemessen): im Querformat ist er um die Safe-Area schmaler als das Fenster
  const pagerX = useSharedValue(0);
  const pagerW = useSharedValue(0);
  // 1 = Drop-Commit geschickt, das neue Layout steht noch aus
  const pendingCommit = useSharedValue(0);
  // 1 = der laufende Drag gehört diesem Controller (vom Lift bis zum Aufräumen)
  const owner = useSharedValue(0);
  // 1 = das laufende `pressing` hat ein Kasterl dieses Controllers gesetzt (Aufräumen beim Abbau)
  const pressMine = useSharedValue(0);
  // 1 = die Vorschau eines Tastatur-Drags steht nicht am Ursprung (Spiegel des Stores; nativ bleibt sie 0)
  const keyboardMoved = useSharedValue(0);
  const optsRef = useRef(opts);
  useLayoutEffect(() => {
    optsRef.current = opts;
  });
  const mode = useMemo(() => detectDragMode(), []);
  // r14-gf3 (E1): only a lift of the mouse let go in place is a click
  const mouse = mode === 'mouse';
  const holdMs = useTunedHoldMs();
  const scrollZone = mode === 'mouse' ? AUTO_SCROLL.zoneMouse : AUTO_SCROLL.zoneTouch;
  const scrollVmax = mode === 'mouse' ? AUTO_SCROLL.vmaxMouse : AUTO_SCROLL.vmaxTouch;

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

  const publishGeometry = useCallback(
    (g: PageGeom) => {
      geom.value = g;
    },
    [geom],
  );
  const setContentHeight = useCallback(
    (h: number) => {
      contentH.value = h;
    },
    [contentH],
  );

  // --- JS-Seite: genau ein Aufruf je Lift, Flip, Drop und Aufräumen ---------------------------------------------------

  const flip = useCallback((dir: -1 | 1) => optsRef.current.onFlip(dir), []);
  const setGhost = js.setGhostItemId;
  /**
   * Lift: Ghost und gehobenes Element in EINEM Render (React bündelt beide Setter eines Aufrufs), Haptik. Ein Tastatur-Heben
   * endet (der Zeiger gewinnt); stand seine Vorschau doch woanders (onStart weist das sonst ab), bricht auch dieser Drag ab –
   * die Frame-Schleife räumt im nächsten Frame auf.
   */
  const liftJs = useCallback(
    (week: IsoWeek, itemId: Id) => {
      const s = useAppStore.getState();
      if (s.keyboardLift) {
        if (keyboardLiftMoved(s.keyboardLift)) cancelRequestedSv.value = 1;
        s.cancelKeyboardLift();
      }
      setGhost(itemId);
      // r13-u12: a pull at a card lets the multiple choice go – only this card moves
      useBoardSelection.getState().clear();
      optsRef.current.onLift(week, itemId);
      haptics.light();
    },
    [cancelRequestedSv, setGhost],
  );
  const releaseJs = useCallback(() => {
    setGhost(undefined);
    // the copy of a card that vanished into the delete bar (r12s/p05) goes with its ghost
    useGhostStore.getState().setVanishing(undefined);
    optsRef.current.onRelease();
  }, [setGhost]);
  const cancelKeyboardJs = useCallback(() => useAppStore.getState().cancelKeyboardLift(), []);
  const tapJs = useCallback((itemId: Id) => optsRef.current.onTap?.(itemId), []);
  // r14-mt (E26): held and let go without a move – the card's menu at its place (the phone edits the title on the card's page)
  const holdMenuJs = useCallback((itemId: Id, x: number, y: number, width: number, height: number) => requestHoldMenu(itemId, { x, y, width, height }, false), []);

  // --- UI-Thread ----------------------------------------------------------------------------------------------------

  /**
   * Spec für das Ziel (Abschnitt, Index) der aktiven Seite neu bilden; `snap` = ohne Feder übernehmen. The gap has the height the
   * card lands with in that section (r12s/p13 P13-B6: measured by its placeholder; until then the ghost's height) – so the layout
   * after the drop carries exactly the gap, and the commit rebases without a jump.
   */
  const setSpec = useCallback(
    (dst: number, idx: number, snap: boolean, hold = false) => {
      'worklet';
      const g = geom.value;
      const gapH = landedGapHeight(gapHeights.value, g.week, dst, d.ghostH.value);
      reflowSnap.value = snap ? REFLOW_SNAP : REFLOW_SPRING;
      const next = makeReflowSpec(g.cardHs, g.cardCounts, g.count, specSrcSection.value, specSrcIndex.value, dst, idx, gapH, CARD_GAP, EMPTY_LIST_H, g.emptyHs, g.floors);
      // r13-k2 (K-E2): a target the finger hit holds what lies above it (holdAboveTarget) – the section under the finger never
      // moves away; lift, cancel, flip and drop set their spec without holds
      reflow.value = hold ? holdAboveTarget(reflow.value, next) : next;
    },
    [d, geom, reflow, reflowSnap, specSrcSection, specSrcIndex, gapHeights],
  );

  /**
   * A placeholder measured the lifted card as it lands in its section (reportGapHeight) – only for the running drag of that card;
   * a measurement of another page replaces the old ones (the placeholders draw on the active page only). Is that section the
   * current target, its gap springs to the new height: a measurement can come after the gap opened (right after the lift or a
   * flip). Not once the drop is decided – the commit rebases on the spec the views have already seen (dataCommitted).
   */
  const gapMeasured = useCallback(
    (itemId: Id, week: IsoWeek, section: number, h: number) => {
      'worklet';
      if (owner.value !== 1 || d.activeId.value !== itemId) return;
      gapHeights.value = withGapHeight(gapHeights.value, week, section, h);
      const s = reflow.value;
      if (!isDragActive(d.phase.value) || flipPending.value !== 0 || geom.value.week !== week || s.dstSection !== section || hoverSection.value !== section) return;
      if (landedGapHeight(gapHeights.value, week, section, d.ghostH.value) === s.gapHeight) return;
      // the finger is still on this target: its holds stay (r13-k2)
      setSpec(section, insertIndex.value, false, true);
    },
    [d, owner, gapHeights, reflow, flipPending, geom, hoverSection, insertIndex, setSpec],
  );
  const reportGapHeight = useCallback(
    (itemId: Id, week: IsoWeek, section: number, h: number) => {
      if (Platform.OS === 'web') gapMeasured(itemId, week, section, h);
      else scheduleOnUI(gapMeasured, itemId, week, section, h);
    },
    [gapMeasured],
  );

  /** Lücke auf Ruhe: federnd (kein Commit), sofort (Notbremse) oder umbasiert (das Layout trägt sie jetzt selbst). */
  const restSpec = useCallback(
    (how: number) => {
      'worklet';
      reflowSnap.value = how;
      reflow.value = { ...REST_REFLOW };
    },
    [reflow, reflowSnap],
  );

  /**
   * r13-k2 (K-E2): a drop without a commit lets the holds go – the views spring back without them. A drop with a commit keeps them
   * until dataCommitted, whose rebase releases them (ReflowSpec.released): the held room closes after the commit render, so a long
   * commit frame cannot turn the closing into a jump.
   */
  const releaseHolds = useCallback(() => {
    'worklet';
    const s = reflow.value;
    if (s.holds === undefined) return;
    reflowSnap.value = REFLOW_SPRING;
    reflow.value = withoutHolds(s);
  }, [reflow, reflowSnap]);

  /**
   * R13-K2-B1: one frame after a commit's rebase, the rest spec without its `released` room (the rebase has used it). Only while
   * the spec is still that rest spec – a new lift meanwhile set its own. The views see target = prev = 0 and stay as they are.
   */
  const dropReleased = useCallback(() => {
    'worklet';
    const s = reflow.value;
    if (s.released === undefined || s.dstSection >= 0) return;
    reflow.value = { ...REST_REFLOW };
  }, [reflow]);

  /** Gehört der laufende Drag diesem Kasterl (und diesem Controller)? */
  const ownsDrag = useCallback(
    (itemId: Id) => {
      'worklet';
      return owner.value === 1 && isDragActive(d.phase.value) && d.activeId.value === itemId;
    },
    [d, owner],
  );

  /**
   * The finger entered the delete bar (r12s/p05): no section is the target any more – the source closes, no gap opens
   * (closeSourceSpec) – and the bar shows its hover; the ghost shrinks towards the finger. While the page flips, the spec waits
   * for the new page (activate hits again).
   */
  const enterBar = useCallback(() => {
    'worklet';
    probeTargetChange();
    deleteHover.value = 0;
    ghostHover.value = withSpring(1, { ...SPRINGS.lift, velocity: 0 });
    // the shrunk ghost floats just above the bar, its bin and label in sight (P05-B2)
    ghostHoverDy.value = deleteHoverLift(pointerY.value, barY.value, ghostH.value, grabY.value, GESTURE.deleteHoverScale, GESTURE.liftScale, GESTURE.deleteHoverGap);
    // and wholly in the screen (P05-B7): shrunk towards the grip at the card's right edge it reached past the left edge; the bar
    // stands centred, so the screen ends as far beyond its right edge as it begins before its left one (kept up to date while
    // the finger moves along the bar, see hit)
    ghostHoverDx.value = deleteHoverShiftX(pointerX.value, ghostW.value, grabX.value, GESTURE.deleteHoverScale, GESTURE.liftScale, GHOST_SCREEN_GAP, 2 * barX.value + barW.value - GHOST_SCREEN_GAP);
    hoverSection.value = -1;
    insertIndex.value = -1;
    if (flipPending.value !== 0) return;
    const g = geom.value;
    reflowSnap.value = REFLOW_SPRING;
    reflow.value = closeSourceSpec(g.cardHs, g.cardCounts, g.count, specSrcSection.value, specSrcIndex.value, CARD_GAP, EMPTY_LIST_H, g.emptyHs, g.floors);
  }, [deleteHover, ghostHover, ghostHoverDy, ghostHoverDx, pointerX, pointerY, barX, barW, barY, ghostW, ghostH, grabX, grabY, hoverSection, insertIndex, flipPending, geom, reflow, reflowSnap, specSrcSection, specSrcIndex]);

  /** Hit-Test: Abschnitt und Einfügeindex aus der Fingerposition (Inhaltskoordinaten der aktiven Seite, Plan §5.6). */
  const hit = useCallback(() => {
    'worklet';
    // r12s/p05: the delete bar (screen coordinates, fixed) wins over every section
    const onBar = fixedZoneHit(pointerX.value, pointerY.value, { x: barX.value, y: barY.value, w: barW.value, h: barH.value }, deleteHover.value >= 0, tunedHysteresis());
    if (onBar) {
      if (deleteHover.value < 0) enterBar();
      // the finger moves along the bar: the shrunk ghost stays wholly in the screen (P05-B7) – one SharedValue, no render
      else ghostHoverDx.value = deleteHoverShiftX(pointerX.value, ghostW.value, grabX.value, GESTURE.deleteHoverScale, GESTURE.liftScale, GHOST_SCREEN_GAP, 2 * barX.value + barW.value - GHOST_SCREEN_GAP);
      return;
    }
    if (deleteHover.value >= 0) {
      // off the bar: the ghost back to its size; the section under the finger becomes the target below (from the closed source)
      deleteHover.value = -1;
      ghostHover.value = withSpring(0, { ...SPRINGS.lift, velocity: 0 });
    }
    // Seite blättert gerade: die Geometrie gehört noch zur alten Seite, das Ziel bleibt bis zum Aktivwerden stehen
    if (flipPending.value !== 0) return;
    const g = geom.value;
    const y = d.pointerY.value - d.containerY.value + d.scrollY.value;
    const hitNow = listHitTest(y, g, reflow.value, hoverSection.value, insertIndex.value, tunedHysteresis(), tunedDeadzone(), true);
    // r13-u8 (R13-U8-B4/B5): a stage the card may not enter gives the nearest one it may, at its end (as the board's hit test)
    const locked = [hitNow.section, hitNow.index];
    stageLockedHit(g, hitNow.section, hitNow.index, stageLock.value, reflow.value.srcSection, locked);
    const r = { section: locked[0], index: locked[1] };
    if (r.section === hoverSection.value && r.index === insertIndex.value) return;
    probeTargetChange();
    recordTarget({ section: r.section, index: r.index });
    hoverSection.value = r.section;
    insertIndex.value = r.index;
    setSpec(r.section, r.index, false, true);
  }, [d, geom, reflow, hoverSection, insertIndex, flipPending, setSpec, pointerX, pointerY, barX, barY, barW, barH, deleteHover, ghostHover, ghostHoverDx, ghostW, grabX, enterBar, stageLock]);

  /** Fingerposition übernehmen (Ghost folgt direkt) und neu treffen; die erste Bewegung nach dem Lift beginnt das Ziehen. */
  const moveTo = useCallback(
    (x: number, y: number) => {
      'worklet';
      d.pointerX.value = x;
      d.pointerY.value = y;
      d.travel.value = farthestTravel(d.travel.value, x - d.downX.value, y - d.downY.value);
      liftTravel.value = farthestTravel(liftTravel.value, x - liftX.value, y - liftY.value);
      d.ghostX.value = x - d.grabX.value;
      d.ghostY.value = y - d.grabY.value;
      if (d.phase.value === PHASE_LIFTED) d.phase.value = PHASE_DRAGGING;
      hit();
    },
    [d, hit, liftTravel, liftX, liftY],
  );

  const dataCommitted = useCallback(() => {
    'worklet';
    if (pendingCommit.value === 0) return;
    pendingCommit.value = 0;
    // Das neue Layout trägt die Lücke jetzt selbst: Spec auf Ruhe, jede View basiert um (kein Sprung um den Federrest).
    // Die Reaktionen haben die letzte Spec gesehen: sie liegt seit onEnd fest, ihr Mapper-Lauf (Mikrotask bzw. UI-Job)
    // kommt vor dem Commit, der erst über JS und einen React-Render zurückkehrt.
    // r13-k2: the room held above the target goes with this rebase (ReflowSpec.released, reflowTo)
    const held = reflow.value.holds;
    reflowSnap.value = REFLOW_REBASE;
    reflow.value = held !== undefined ? { ...REST_REFLOW, released: held } : { ...REST_REFLOW };
    // R13-K2-B1: the release counts once. The views rebase by it in the mapper run of this change (a microtask after this job);
    // from the next frame on the rest spec carries none, so neither a page activated later (activate: its reactions run again with
    // target = prev = 0) nor any other run of a reaction rebases by it a second time. The mode stays REFLOW_REBASE as before r13-k2.
    if (held !== undefined) requestAnimationFrame(dropReleased);
    // Ghost schon gelandet (langsamer Commit): das Kasterl an seinem neuen Platz sofort zeigen
    if (owner.value === 0) hiddenId.value = '';
  }, [owner, pendingCommit, reflow, reflowSnap, hiddenId, dropReleased]);

  // Im Web läuft der UI-Teil auf dem JS-Thread: direkt im useLayoutEffect setzen, damit neues Layout und Ruhe-Versätze
  // im selben Frame gezeichnet werden. Nativ über die UI-Warteschlange.
  const onDataCommitted = useCallback(() => {
    if (Platform.OS === 'web') dataCommitted();
    else scheduleOnUI(dataCommitted);
  }, [dataCommitted]);

  const finish = useCallback(() => {
    'worklet';
    if (owner.value !== 1) return;
    d.phase.value = PHASE_IDLE;
    owner.value = 0;
    d.activeId.value = '';
    hoverSection.value = -1;
    insertIndex.value = -1;
    flipPending.value = 0;
    dropAfterFlip.value = 0;
    d.edgeSide.value = 0;
    d.edgeProgress.value = 0;
    d.edgeEnteredAt.value = -1;
    d.autoScrollEnteredAt.value = -1;
    d.cancelRequested.value = 0;
    // the delete bar (r12s/p05): back to „+“; after a vanish the ghost stands shrunk and faded – back to rest for the next drag
    if (vanish.value !== 0) {
      scale.value = 1;
      shadow.value = 0;
      tilt.value = 0;
    }
    vanish.value = 0;
    ghostOpacity.value = 1;
    ghostHover.value = 0;
    ghostHoverDy.value = 0;
    ghostHoverDx.value = 0;
    deleteCell.value = -1;
    deleteHover.value = -1;
    // Wartet der Commit noch, bleibt die Lücke offen und die Quelle verborgen, bis das neue Layout steht (dataCommitted).
    // Nach dem Commit ist die Spec schon Ruhe (die Views basieren gerade um): nur eine offene Lücke federt hier zurück.
    if (pendingCommit.value === 0) {
      if (reflow.value.dstSection >= 0) restSpec(REFLOW_SPRING);
      hiddenId.value = '';
    }
    scheduleOnRN(releaseJs);
  }, [d, hoverSection, insertIndex, flipPending, dropAfterFlip, pendingCommit, reflow, restSpec, hiddenId, owner, releaseJs, vanish, scale, shadow, tilt, ghostOpacity, ghostHover, ghostHoverDy, ghostHoverDx, deleteCell, deleteHover]);

  // Sicherheitsnetz: hängt die Drop-/Cancel-Phase (unterbrochene Feder, Worklet-Fehler) oder bleibt der Commit aus, nach 1,2 s aufräumen.
  const unstick = useCallback(() => {
    'worklet';
    const p = d.phase.value;
    if (owner.value === 1 && (p === PHASE_DROPPING || p === PHASE_CANCELLING)) finish();
    if (pendingCommit.value === 1) {
      pendingCommit.value = 0;
      restSpec(REFLOW_SNAP);
      hiddenId.value = '';
    }
  }, [d, owner, finish, pendingCommit, restSpec, hiddenId]);
  const finishTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const armFinishFallback = useCallback(() => {
    if (finishTimer.current) clearTimeout(finishTimer.current);
    finishTimer.current = setTimeout(() => {
      finishTimer.current = null;
      scheduleOnUI(unstick);
    }, 1200);
  }, [unstick]);
  useEffect(
    () => () => {
      if (finishTimer.current) clearTimeout(finishTimer.current);
    },
    [],
  );

  const settle = useCallback(
    (vx: number, vy: number) => {
      'worklet';
      d.scale.value = withSpring(1, { ...SPRINGS.drop, velocity: 0 });
      d.shadow.value = withSpring(0, { ...SPRINGS.drop, velocity: 0 });
      d.tilt.value = withSpring(0, { ...SPRINGS.tilt, velocity: 0 });
      // Ziel: Oberkante der Lücke im Zielabschnitt (dieselbe Rechnung wie die Anzeige), x wie beim Lift (volle Breite).
      // Ein laufender Flug (Umkehr nach abgelehntem Drop) wird umgelenkt; sein Callback meldet finished = false.
      const g = geom.value;
      // r13-k2: where the card stands once the held room above it is closed (the commit's rebase lets the holds go)
      const s = withoutHolds(reflow.value);
      const dst = s.dstSection;
      if (flipPending.value === 0 && dst >= 0 && dst < g.count && g.heights[dst] > 0) {
        const gapTop = reflowGapTop(g.cardHs[dst], g.cardCounts[dst], dst === s.srcSection ? s.srcIndex : -1, s.dstIndex, s.spacing);
        const top = g.tops[dst] + reflowSectionShift(dst, s) + listOffsetOf(g, dst) + gapTop;
        const destY = d.containerY.value + top - d.scrollY.value;
        // R13-U11-B1: the gap has the height the card lands with there (a label that does not apply, a new date line) – the ghost
        // takes it on the way, so the card it hands over to has its size
        if (s.gapHeight !== d.ghostH.value) d.ghostH.value = withSpring(s.gapHeight, { ...SPRINGS.drop, velocity: 0 });
        d.ghostX.value = withSpring(d.ghostHomeX.value, { ...SPRINGS.drop, velocity: clampVelocity(vx) });
        d.ghostY.value = withSpring(destY, { ...SPRINGS.drop, velocity: clampVelocity(vy) }, (f) => {
          if (f) finish();
        });
      } else {
        // kein bekanntes Ziel (Seite blättert, Quelle auf einer anderen Seite): an Ort und Stelle ausblenden; ein laufender
        // Flug endet hier (sonst landete der Ghost doch noch im alten Ziel und räumte dort auf)
        cancelAnimation(d.ghostX);
        cancelAnimation(d.ghostY);
        d.scale.value = withSpring(0.96, { ...SPRINGS.drop, velocity: 0 }, (f) => {
          if (f) finish();
        });
      }
      scheduleOnRN(armFinishFallback);
    },
    [d, geom, reflow, flipPending, finish, armFinishFallback],
  );

  /**
   * One step of a vanish into the bar is done (VANISH_SETTLED, VANISH_DELETED); with both the drag ends. VANISH_FAILED: the card
   * is still in the store – no commit comes: the source reopens and the card shows again (P05-B3, as on the board).
   */
  const vanishStep = useCallback(
    (bit: number) => {
      'worklet';
      if (vanish.value === 0) return; // cleaned up meanwhile (safety net, unmount)
      if (bit === VANISH_FAILED) {
        pendingCommit.value = 0;
        restSpec(REFLOW_SPRING);
        hiddenId.value = '';
        finish();
        return;
      }
      const v = vanish.value | bit;
      vanish.value = v;
      if ((v & VANISH_SETTLED) !== 0 && (v & VANISH_DELETED) !== 0) finish();
    },
    [vanish, pendingCommit, restSpec, hiddenId, finish],
  );

  /**
   * Released over the delete bar (r12s/p05: „der Geist schrumpft auf die Fläche zu und verblasst“): the ghost's centre springs
   * onto the bar's centre while it shrinks to GESTURE.vanishScale and fades – one critically damped spring (SPRINGS.vanish),
   * only transform and opacity; the hovered ghost is drawn shrunk towards the grip (DragLayer), its centre lies that offset away.
   */
  const vanishIntoBar = useCallback(
    (vx: number, vy: number) => {
      'worklet';
      const k = 1 - GESTURE.deleteHoverScale;
      const cx = barX.value + barW.value / 2 - ghostW.value / 2 - k * (grabX.value - ghostW.value / 2) - ghostHoverDx.value;
      const cy = barY.value + barH.value / 2 - ghostH.value / 2 - k * (grabY.value - ghostH.value / 2) - ghostHoverDy.value;
      ghostX.value = withSpring(cx, { ...SPRINGS.vanish, velocity: clampVelocity(vx) });
      ghostY.value = withSpring(cy, { ...SPRINGS.vanish, velocity: clampVelocity(vy) });
      scale.value = withSpring(GESTURE.vanishScale, { ...SPRINGS.vanish, velocity: 0 });
      shadow.value = withSpring(0, { ...SPRINGS.vanish, velocity: 0 });
      tilt.value = withSpring(0, { ...SPRINGS.tilt, velocity: 0 });
      ghostOpacity.value = withSpring(0, { ...SPRINGS.vanish, velocity: 0 }, (finished) => {
        'worklet';
        if (finished) vanishStep(VANISH_SETTLED);
      });
      scheduleOnRN(armFinishFallback);
    },
    [barX, barY, barW, barH, ghostW, ghostH, grabX, grabY, ghostHoverDy, ghostHoverDx, ghostX, ghostY, scale, shadow, tilt, ghostOpacity, vanishStep, armFinishFallback],
  );

  /**
   * JS side of a drop on the bar: the ghost layer keeps a copy of the item while the deletion takes it out of the store, then the
   * store deletes it (the same action as Entf and the menu, toast with „Rückgängig“). Still in the store afterwards → failed.
   */
  const deleteJs = useCallback(
    (itemId: Id) => {
      haptics.success();
      const item = useAppStore.getState().items[itemId];
      if (item) useGhostStore.getState().setVanishing(item);
      const done = () => scheduleOnUI(vanishStep, useAppStore.getState().items[itemId] ? VANISH_FAILED : VANISH_DELETED);
      Promise.resolve(optsRef.current.onDeleteDrop?.(itemId)).then(done, done);
    },
    [vanishStep],
  );

  /** Ziel zurück auf die Quelle (Plan §5.6 Cancel): Nachbarn federn zurück, der Ghost fliegt in die Quell-Lücke. */
  const returnToSource = useCallback(() => {
    'worklet';
    const src = flipPending.value === 0 ? specSrcSection.value : -1;
    const idx = src >= 0 ? specSrcIndex.value : -1;
    hoverSection.value = src;
    insertIndex.value = idx;
    setSpec(src, idx, false);
    // the bar turns back into „+“ with the cancel (r12s/p05)
    deleteHover.value = -1;
    deleteCell.value = -1;
    ghostHover.value = withSpring(0, { ...SPRINGS.lift, velocity: 0 });
    settle(0, 0);
  }, [flipPending, specSrcSection, specSrcIndex, hoverSection, insertIndex, setSpec, settle, deleteHover, deleteCell, ghostHover]);

  /**
   * Drop ohne Commit (abgelehnt oder No-op, Plan §5.6 „ungültiges Ziel: Feder zurück, Nachbarn zurück“): fliegt der Ghost
   * noch, kehrt er zur Quelle um (cancelling); ist er schon gelandet (langsamer JS-Thread), federt die Lücke zu und die
   * Quelle erscheint.
   */
  const noCommit = useCallback(() => {
    'worklet';
    if (pendingCommit.value === 0) return;
    pendingCommit.value = 0;
    if (owner.value === 1) {
      const p = d.phase.value;
      if (p === PHASE_DROPPING || p === PHASE_CANCELLING) {
        d.phase.value = PHASE_CANCELLING;
        returnToSource();
      }
      return;
    }
    restSpec(REFLOW_SPRING);
    hiddenId.value = '';
  }, [d, owner, pendingCommit, returnToSource, restSpec, hiddenId]);

  // Der Drop gilt immer der aktiven Seite: einer während des Blätterns wartet auf die neue (r14-gf3, dropAfterFlip).
  const commit = useCallback(
    (w: MobileDropIntent) => {
      const result = optsRef.current.onDrop(w);
      // Haptik erst nach einem echten Patch (Plan §6.7 Nr. 8); abgelehnt = Warnung (Plan §5.6), No-op = still
      if (result === 'applied') {
        haptics.success();
        return;
      }
      if (result === 'invalid') haptics.warning();
      scheduleOnUI(noCommit);
    },
    [noCommit],
  );

  /** Zentraler Abbruch (Esc, App-Pause, zweiter Finger, Handler-Cancel): Nachbarn und Ghost zurück zur Quelle. */
  const cancelDrag = useCallback(() => {
    'worklet';
    if (owner.value !== 1 || !isDragActive(d.phase.value)) return; // nur der eigene Drag (Board/Kalender haben eigene)
    probeDragEnd(0);
    d.phase.value = PHASE_CANCELLING;
    returnToSource();
  }, [d, owner, returnToSource]);

  /**
   * The drop of the lifted card `itemId` on the active page, at the last hit (onEnd; r14-gf3: a release during a flip once the new
   * page is active). At its own place nothing is committed; a lift of the mouse let go there without travel (`dx`, `dy` from the
   * press) is a click (liftReleaseTaps, D4) – at the touch a cancel (E1, N215-3): the card glides back, nothing is chosen. r14-mt
   * (E26): a lift of a hold (`held`) let go there without a move since the lift opens the card's menu – true then (the gesture
   * measures the card and asks for it).
   */
  const resolveDrop = useCallback(
    (itemId: Id, vx: number, vy: number, dx: number, dy: number, held = false): boolean => {
      'worklet';
      const g = geom.value;
      const hs = hoverSection.value;
      const idx = insertIndex.value;
      const targetColumn = hs >= 0 && hs < g.count && g.heights[hs] > 0 ? g.columnIds[hs] : '';
      const targetSlot = hs >= 0 && g.slotIds !== undefined && hs < g.slotIds.length ? g.slotIds[hs] : '';
      const hasTarget = targetColumn !== '';
      // Ausgangsstelle (gleiche Woche, Spalte, Fach, Index) → kein Commit
      const unchanged = g.week === sourceWeek.value && targetColumn === sourceColumnId.value && targetSlot === sourceSlot.value && idx === sourceIndex.value;
      const doCommit = hasTarget && !unchanged;
      probeDragEnd(classifyGesture('mobile', { weekChanged: g.week !== sourceWeek.value, columnChanged: hasTarget && targetColumn !== sourceColumnId.value, viaEdge: flips.value > 0 }) ?? 0, doCommit);
      if (!hasTarget) {
        // kein Ziel (Abschnitte eingeklappt bzw. noch nicht gemessen): zurück zur Quelle, keine Warn-Haptik (Plan §5.6)
        phaseSv.value = PHASE_CANCELLING;
        returnToSource();
        return false;
      }
      phaseSv.value = PHASE_DROPPING;
      // R14-NA-B2: the farthest way from the press point, its release included (out and back is a drag, not a click)
      if (liftReleaseTaps(mouse, unchanged, farthestTravel(travel.value, dx, dy), TAP_SLOP_PX)) scheduleOnRN(tapJs, itemId);
      if (doCommit) {
        pendingCommit.value = 1;
        scheduleOnRN(commit, { itemId, week: g.week, columnId: targetColumn, slotId: targetSlot, index: idx });
      } else releaseHolds();
      settle(vx, vy);
      // r14-mt (E26): from the lift point, its release included (out and back is a drag)
      return liftReleaseOpensMenu(held, unchanged, farthestTravel(liftTravel.value, pointerX.value - liftX.value, pointerY.value - liftY.value));
    },
    [geom, hoverSection, insertIndex, sourceWeek, sourceColumnId, sourceSlot, sourceIndex, flips, phaseSv, returnToSource, mouse, travel, tapJs, pendingCommit, commit, releaseHolds, settle, liftTravel, liftX, liftY, pointerX, pointerY],
  );

  /**
   * r14-gf3 (requirement 3): released while the page flips – the new page has no geometry yet. The drop waits for it (activate
   * resolves it at the finger there); the ghost rests under the finger without fading, the edge stops counting. The safety net
   * of the landing (unstick, 1.2 s) ends the drag should the page never come.
   */
  const deferDrop = useCallback(() => {
    'worklet';
    probeDragEnd(classifyGesture('mobile', { weekChanged: true, columnChanged: false, viaEdge: true }) ?? 0, true);
    phaseSv.value = PHASE_DROPPING;
    dropAfterFlip.value = 1;
    edgeSide.value = 0;
    edgeProgress.value = 0;
    edgeEnteredAt.value = -1;
    tilt.value = withSpring(0, { ...SPRINGS.tilt, velocity: 0 });
    scheduleOnRN(armFinishFallback);
  }, [phaseSv, dropAfterFlip, edgeSide, edgeProgress, edgeEnteredAt, tilt, armFinishFallback]);

  /** The waiting drop at the finger on the page that is active now, as if the finger had let go there (a frame after activate). */
  const resolveWaiting = useCallback(() => {
    'worklet';
    // finished meanwhile (safety net) or already resolved by an earlier frame
    if (owner.value !== 1 || dropAfterFlip.value !== DROP_RESOLVING) return;
    dropAfterFlip.value = 0;
    resolveDrop(activeId.value, 0, 0, pointerX.value - downX.value, pointerY.value - downY.value);
  }, [owner, dropAfterFlip, resolveDrop, activeId, pointerX, pointerY, downX, downY]);

  const activate = useCallback(
    (pageScroll: SharedValue<number>, pageActive: SharedValue<number>, contentHeight: number, g: PageGeom) => {
      'worklet';
      geom.value = g;
      contentH.value = contentHeight;
      scrollY.value = pageScroll.value;
      // R13-K2-B1: a commit's released room belongs to the page that rebased by it – never to this one (dropReleased does it a frame
      // after the rebase; here in case a page becomes active sooner)
      if (reflow.value.released !== undefined && reflow.value.dstSection < 0) reflow.value = { ...REST_REFLOW };
      pageActive.value = 1;
      flipPending.value = 0;
      // r14-gf3: a drop that waits for this page (released during the flip) is resolved from here, like a drag that goes on
      const waiting = owner.value === 1 && dropAfterFlip.value !== 0;
      if (!waiting && (owner.value !== 1 || !isDragActive(phaseSv.value))) {
        // Seitenwechsel während der Landung (Abbruch während des Blätterns): die Lücke gehörte zur alten Seite
        if (owner.value === 1) {
          specSrcSection.value = -1;
          specSrcIndex.value = -1;
          hoverSection.value = -1;
          insertIndex.value = -1;
          setSpec(-1, -1, true);
        }
        // Messen nur im Drag (die Seite war als Nachbarseite schon montiert); beim ersten Start ist der Scroll-Container nativ
        // evtl. noch nicht montiert, und der Lift misst ohnehin selbst.
        return;
      }
      const m = measure(scrollRef);
      if (m) {
        containerX.value = m.pageX;
        containerY.value = m.pageY;
        viewportH.value = m.height;
      }
      // Quelle auf dieser Seite (Rückkehr in die Quellwoche)? Sonst öffnet sich nur die Ziel-Lücke.
      let src = -1;
      if (g.week === sourceWeek.value) {
        for (let i = 0; i < g.count; i++) {
          if (g.columnIds[i] === sourceColumnId.value && (g.slotIds === undefined ? '' : g.slotIds[i]) === sourceSlot.value) {
            src = i;
            break;
          }
        }
      }
      specSrcSection.value = src;
      specSrcIndex.value = src >= 0 ? sourceIndex.value : -1;
      hoverSection.value = -1;
      insertIndex.value = -1;
      setSpec(-1, -1, true);
      // still on the delete bar (r12s/p05): enter it again on the new page, so its source closes there too; off it now, the
      // ghost springs back to its size
      const wasOnBar = deleteHover.value >= 0;
      deleteHover.value = -1;
      hit();
      if (wasOnBar && deleteHover.value < 0) ghostHover.value = withSpring(0, { ...SPRINGS.lift, velocity: 0 });
      if (!waiting) return;
      // the waiting drop at the finger on this page – a frame later (R14-GF3-B2): MobilePage's activation effect reports the page's
      // data right after this (natively onDataCommitted is the next UI job of the same effect). Resolved now, that report would
      // take the drop's commit for rendered and close the gap before the card stands in the new layout – the neighbours would jump
      // twice. The web reports the data first, then activates; one order for both.
      dropAfterFlip.value = DROP_RESOLVING;
      requestAnimationFrame(resolveWaiting);
    },
    [
      geom,
      contentH,
      scrollY,
      reflow,
      flipPending,
      owner,
      dropAfterFlip,
      phaseSv,
      specSrcSection,
      specSrcIndex,
      hoverSection,
      insertIndex,
      setSpec,
      scrollRef,
      containerX,
      containerY,
      viewportH,
      sourceWeek,
      sourceColumnId,
      sourceSlot,
      sourceIndex,
      deleteHover,
      hit,
      ghostHover,
      resolveWaiting,
    ],
  );

  const onPageActivated = useCallback(
    (pageScroll: SharedValue<number>, pageActive: SharedValue<number>, contentHeight: number, g: PageGeom) => scheduleOnUI(activate, pageScroll, pageActive, contentHeight, g),
    [activate],
  );

  // r14-gf2 (GF2 requirement 1): a lift that gets no end any more – its finger left without one, a press comes meanwhile, or (touch)
  // it never moved and stayed silent – is cancelled like Esc (src/ui/drag/liftNet.ts); cancelDrag checks the ownership itself
  const cancelStale = useCallback(() => {
    'worklet';
    recordPoint(POINT_CANCEL, d.pointerX.value, d.pointerY.value, d.scrollY.value);
    cancelDrag();
  }, [d, cancelDrag]);
  const { lifted: netLifted, live: netLive, gone: netGone, staleOnPress: netStaleOnPress } = useLiftNet(phaseSv, owner, cancelStale, mode !== 'mouse');

  // Abbruch-Anforderung (gehoben oder ziehend), Kanten-Paging und Auto-Scroll (erst ab der ersten Bewegung) – nur der eigene Drag
  const onFrame = useCallback(
    (info: FrameInfo) => {
      'worklet';
      if (owner.value !== 1 || !isDragActive(d.phase.value)) return;
      if (d.cancelRequested.value) {
        d.cancelRequested.value = 0;
        cancelDrag();
        return;
      }
      // Schleifen erst ab der ersten Bewegung (Plan §5.6: lifted → dragging)
      if (d.phase.value !== PHASE_DRAGGING) return;
      const now = info.timestamp;
      // Kanten-Zonen relativ zum Pager: dort liegen die gezeichneten WeekEdges (nicht unter den Safe-Area-Rändern)
      let side: EdgeSide = edgeSideAt(d.pointerX.value - pagerX.value, pagerW.value, EDGE.activeWidth);
      // the delete bar wins over the week edges (r12s/p05; they do not overlap, but a narrow screen must not flip over the bar)
      if (deleteHover.value >= 0) side = 0;
      if (edgeArmed.value === 0) {
        const arm = edgeArmStep({ armed: false, refX: edgeArmX.value, refY: edgeArmY.value }, side, d.pointerX.value, d.pointerY.value, GESTURE.holdToleranceMobile, 0, screenW.value - 1);
        if (arm.armed) edgeArmed.value = 1;
        else if (arm.refY !== edgeArmY.value || arm.refX !== edgeArmX.value) {
          edgeArmX.value = arm.refX;
          edgeArmY.value = arm.refY;
        }
      }
      if (edgeArmed.value === 0) side = 0;
      // Solange die neue Seite noch nicht aktiv ist, hält der Countdown bei 1 (kein zweiter Flip auf alter Geometrie)
      const lockUntil = flipPending.value !== 0 ? Number.POSITIVE_INFINITY : edgeLockUntil.value;
      const st = edgeStep({ side: d.edgeSide.value as EdgeSide, enteredAt: d.edgeEnteredAt.value, lockUntil }, side, now, EDGE.dwellMs, EDGE.flipLockMs);
      d.edgeSide.value = st.state.side;
      d.edgeEnteredAt.value = st.state.enteredAt;
      d.edgeProgress.value = st.progress;
      if (st.flip !== 0) {
        edgeLockUntil.value = st.state.lockUntil;
        flips.value += 1;
        flipPending.value = st.flip;
        recordEnd('Kanten-Blättern: Aufnahme endet beim Seitenwechsel (Format v1 kennt keinen Geometrie-Wechsel)');
        scheduleOnRN(flip, st.flip);
      }
      // an der Kante, über der Löschleiste oder während des Blätterns (der Scroll-Ref hängt noch an der alten Seite) kein Auto-Scroll
      if (side !== 0 || flipPending.value !== 0 || deleteHover.value >= 0) {
        d.autoScrollEnteredAt.value = -1;
        return;
      }
      const dt = info.timeSincePreviousFrame ?? 16;
      // the bottom band sits right above the delete bar (r12s/p05): the bar covers the bottom of the page during a drag
      const viewEnd = viewEndAbove(viewportH.value, barH.value > 0 ? barY.value - containerY.value : 0);
      // r14-gl8 (GPV4): the speed ramps up with the time at the edge (about 150 px/s at the start)
      const v = autoScrollVelocity(pointerY.value - containerY.value, 0, viewEnd, scrollZone, scrollVmax, heldAtEdge(d.autoScrollEnteredAt.value, now));
      const step = autoScrollStep(d.autoScrollEnteredAt.value, v, now, AUTO_SCROLL.startDelayMs);
      d.autoScrollEnteredAt.value = step.enteredAt;
      if (!step.active) return;
      // Klemme auf [0, Inhaltshöhe − Viewport]: scrollTo klemmt selbst, onScroll käme dann nicht mehr und der Hit-Test verrutschte
      const maxY = Math.max(0, contentH.value - d.viewportH.value);
      const next = Math.min(maxY, Math.max(0, d.scrollY.value + (v * dt) / 1000));
      if (next === d.scrollY.value) return;
      const t0 = probeWorkBegin();
      d.scrollY.value = next;
      scrollTo(scrollRef, 0, next, false);
      recordPoint(POINT_MOVE, d.pointerX.value, d.pointerY.value, next);
      hit();
      probeWorkEnd(t0);
    },
    [d, pagerX, pagerW, screenW, scrollZone, scrollVmax, cancelDrag, edgeArmed, edgeArmX, edgeArmY, flipPending, edgeLockUntil, flips, flip, contentH, scrollRef, owner, hit, deleteHover, viewportH, barY, barH, containerY, pointerY],
  );
  const frame = useFrameCallback(onFrame, false);
  const setFrameActive = frame.setActive;
  useAnimatedReaction(
    () => owner.value === 1 && isDragActive(phaseSv.value),
    (on, prev) => {
      if (on !== prev) scheduleOnRN(setFrameActive, on);
    },
    [setFrameActive],
  );

  // App-Pause / Anruf → Abbruch (Plan §6.7 Nr. 7)
  useEffect(() => onPause(() => scheduleOnUI(cancelDrag)), [cancelDrag]);

  // Handy-Board verschwindet mitten in Druck oder Drag (Drehen auf ≥ 768 dp, Routenwechsel): nichts bleibt hängen – eine
  // hängende Phase oder ein Ghost ohne Controller sperrte sonst die Gesten von Board und Kalender.
  const releaseOnUnmount = useCallback(() => {
    'worklet';
    if (owner.value === 1) {
      if (isDragActive(d.phase.value)) probeDragEnd(0);
      pendingCommit.value = 0;
      d.scale.value = 1;
      d.shadow.value = 0;
      d.tilt.value = 0;
      finish();
    } else if (d.phase.value === PHASE_PRESSING && pressMine.value === 1) {
      d.phase.value = PHASE_IDLE;
      d.pressId.value = '';
    }
    pressMine.value = 0;
  }, [d, owner, pendingCommit, pressMine, finish]);
  useEffect(() => () => scheduleOnUI(releaseOnUnmount), [releaseOnUnmount]);

  // Ein Kasterl verschwindet mitten im eigenen Druck oder Drag (Rückgängig mit dem zweiten Finger verschiebt es in einen
  // anderen Abschnitt, gelöscht): RNGH Web schickt beim Abbau eines Detektors kein Cancel (NodeManager.dropGestureHandler
  // ruft nur onDestroy), onEnd und onFinalize kämen nie – die Phase bliebe dragging, isDragBusy sperrte Pager, Wischen und
  // jeden Lift. Wie Card.tsx am Board: Abbruch anfordern, die Frame-Schleife räumt im nächsten Frame auf (der Ghost federt
  // zur Quelle); ein eigener Druck endet wie in onFinalize. Nativ kommt zusätzlich onFinalize – was zuerst greift, beendet,
  // das andere findet nichts mehr. Ein Drop (dropping) bleibt unberührt: beim Commit montiert das Kasterl gerade deshalb neu.
  /** r13-zh1 (ZH1-E2): the card whose press waits to lift ('' = none) and where its pointer is now. */
  const pendingId = useSharedValue('');
  const pendingX = useSharedValue(0);
  const pendingY = useSharedValue(0);

  const releaseCard = useCallback(
    (itemId: Id) => {
      'worklet';
      // r13-zh1: a press of it waiting to lift is forgotten
      if (pendingId.value === itemId) pendingId.value = '';
      if (ownsDrag(itemId)) d.cancelRequested.value = 1;
      else if (d.phase.value === PHASE_PRESSING && d.pressId.value === itemId && pressMine.value === 1) {
        d.phase.value = PHASE_IDLE;
        d.pressId.value = '';
        pressMine.value = 0;
      }
    },
    [d, ownsDrag, pressMine, pendingId],
  );

  /** What each card's latest gesture knows for its lift (makeCardGesture writes it): a waiting press lifts with its card's place now. */
  const liftArgs = useRef(new Map<Id, MobileLift>());

  /**
   * Lift the card of `a` with the pointer at (x, y) – from its pan's activation or, for a press that had to wait (r13-zh1, ZH1-E2),
   * once the previous drop has landed and its data stand. LIFT_WAIT: not yet; LIFT_NOW: lifted or refused for good (Esc while
   * pressing, a keyboard preview, nothing measured, a second finger took over).
   */
  const tryLift = useCallback(
    (a: MobileLift, x: number, y: number): number => {
      'worklet';
      const { itemId, week, columnId, sectionIndex, index, ref, pressed, lock } = a;
      const p = d.phase.value;
      // Commit des vorigen Drops steht noch aus (Ghost gelandet, Render langsam): Geometrie, Quellindex und Lücke gehören noch
      // zum alten Layout, das Umbasieren fiele aus – warten (wie am Board); das Sicherheitsnetz (unstick) gibt nach 1,2 s frei
      const timing = liftTiming(p === PHASE_IDLE || p === PHASE_PRESSING, isDragActive(p), pendingCommit.value === 1, true);
      if (timing === LIFT_WAIT) return LIFT_WAIT;
      if (timing !== LIFT_NOW) return LIFT_NOW;
      // Der letzte Pointer-Down gehört einem anderen Kasterl (zweiter Finger während der Haltezeit): dessen Druck hat
      // übernommen (pressId), downX/downY gälten hier nicht – kein Lift, sein Druck bleibt unberührt (wie am Board)
      if (d.downId.value !== itemId) return LIFT_NOW;
      // Esc während des Drückens oder Tastatur-Vorschau nicht am Ursprung (der Griff beendet nur das Heben,
      // Kopfkommentar): kein Lift – ebenso ohne Messung (Kasterl oder Scroll-Fläche nicht montiert)
      const keyboardPreview = keyboardMoved.value === 1;
      const raw = keyboardPreview || d.cancelRequested.value ? null : measure(ref);
      // Gedrückt ist das Kasterl um die Mitte verkleinert (D5): die Bildschirmlage auf die volle Größe zurückrechnen, sonst
      // stünde der Ghost beim Lift um den halben Schwund versetzt (Breite und Höhe misst measure ohne Transform)
      const shrink = PRESS_SCALE * pressed.value;
      const m = raw ? { ...raw, pageX: raw.pageX - (raw.width * shrink) / 2, pageY: raw.pageY - (raw.height * shrink) / 2 } : null;
      const sc = m ? measure(scrollRef) : null;
      if (!m || !sc) {
        d.cancelRequested.value = 0;
        if (p === PHASE_PRESSING && d.pressId.value === itemId) {
          d.phase.value = PHASE_IDLE;
          d.pressId.value = '';
          pressMine.value = 0;
        }
        if (keyboardPreview) scheduleOnRN(cancelKeyboardJs);
        return LIFT_NOW;
      }
      // the delete bar's screen rectangle (r12s/p05; fixed during the drag) – unmeasured, the phone has no delete target
      const bar = deleteBarRef ? measure(deleteBarRef) : null;
      barX.value = bar ? bar.pageX : 0;
      barY.value = bar ? bar.pageY : 0;
      barW.value = bar ? bar.width : 0;
      barH.value = bar ? bar.height : 0;
      // Pager-Lage für die Kanten-Zonen; ohne Messung die Scroll-Fläche der aktiven Seite (sie liegt in Ruhe genau darauf)
      const pg = measure(pagerRef);
      pagerX.value = pg ? pg.pageX : sc.pageX;
      pagerW.value = pg ? pg.width : sc.width;
      d.containerX.value = sc.pageX;
      d.containerY.value = sc.pageY;
      d.viewportH.value = sc.height;
      d.activeId.value = itemId;
      d.sourceWeek.value = week;
      d.sourceColumnId.value = columnId;
      d.sourceIndex.value = index;
      sourceSlot.value = geom.value.slotIds === undefined || sectionIndex >= geom.value.slotIds.length ? '' : geom.value.slotIds[sectionIndex];
      d.ghostW.value = m.width;
      d.ghostH.value = m.height;
      d.ghostHomeX.value = m.pageX;
      d.ghostHomeY.value = m.pageY;
      d.grabX.value = d.downX.value - m.pageX;
      d.grabY.value = d.downY.value - m.pageY;
      d.ghostX.value = x - d.grabX.value;
      d.ghostY.value = y - d.grabY.value;
      d.pointerX.value = x;
      d.pointerY.value = y;
      d.travel.value = farthestTravel(d.travel.value, x - d.downX.value, y - d.downY.value);
      // r14-mt (E26): the lift point, from which a release without a move counts
      liftX.value = x;
      liftY.value = y;
      liftTravel.value = 0;
      d.cancelRequested.value = 0;
      d.pressId.value = '';
      pressMine.value = 0;
      // der Ghost übernimmt (Lift-Feder 1,03); das Kasterl an der Quelle ist ab jetzt verborgen
      pressed.value = 0;
      owner.value = 1;
      d.phase.value = PHASE_LIFTED;
      netLifted();
      probeDragStart('mobile');
      // the „+“ turns into the „Löschen“ bar – once per drag (r12s/p05); the ghost is fully opaque
      vanish.value = 0;
      ghostOpacity.value = 1;
      ghostHover.value = 0;
      ghostHoverDy.value = 0;
      ghostHoverDx.value = 0;
      deleteHover.value = -1;
      deleteCell.value = barW.value > 0 ? 0 : -1;
      flips.value = 0;
      flipPending.value = 0;
      edgeArmed.value = 0;
      // where the finger went down (the pan may activate only after it has moved: the press is the first reference, r13-k5)
      edgeArmX.value = d.downX.value;
      edgeArmY.value = d.downY.value;
      edgeLockUntil.value = 0;
      hiddenId.value = itemId;
      stageLock.value = lock;
      // the placeholders of this lift measure afresh (r12s/p13 P13-B6); until then every gap has the ghost's height
      gapHeights.value = NO_GAP_HEIGHTS;
      // Ziel = Quelle: die Lücke steht an der Quellstelle, sichtbar ändert sich nichts (kein Sprung ohne Bewegung)
      specSrcSection.value = sectionIndex;
      specSrcIndex.value = index;
      hoverSection.value = sectionIndex;
      insertIndex.value = index;
      setSpec(sectionIndex, index, true);
      // gehoben steht der Ghost gerade, bis die erste Bewegung neigt (keine Restneigung eines abgebrochenen Drags)
      d.tilt.value = 0;
      d.scale.value = withSpring(GESTURE.liftScale, { ...SPRINGS.lift, velocity: 0 });
      d.shadow.value = withSpring(1, { ...SPRINGS.lift, velocity: 0 });
      const g = geom.value;
      recordBegin({
        view: 'mobile',
        geometry: {
          sectionIds: g.columnIds,
          tops: g.tops,
          heights: g.heights,
          count: g.count,
          listOffset: g.listOffset,
          cardYs: g.cardYs,
          cardHs: g.cardHs,
          cardCounts: g.cardCounts,
          gapHeight: m.height,
          spacing: CARD_GAP,
          emptyHeight: EMPTY_LIST_H,
          source: { section: sectionIndex, index },
          hitPoint: 'finger',
          containerY: sc.pageY,
          scrollY: d.scrollY.value,
          grabY: d.grabY.value,
          ghostH: m.height,
        },
        params: { hysteresisPx: tunedHysteresis(), deadzonePx: tunedDeadzone(), nearest: true },
      });
      scheduleOnRN(liftJs, week, itemId);
      return LIFT_NOW;
    },
    [
      d,
      pendingCommit,
      keyboardMoved,
      scrollRef,
      pressMine,
      cancelKeyboardJs,
      deleteBarRef,
      barX,
      barY,
      barW,
      barH,
      pagerRef,
      pagerX,
      pagerW,
      sourceSlot,
      geom,
      owner,
      vanish,
      ghostOpacity,
      ghostHover,
      ghostHoverDy,
      ghostHoverDx,
      deleteHover,
      deleteCell,
      flips,
      flipPending,
      edgeArmed,
      edgeArmX,
      edgeArmY,
      edgeLockUntil,
      hiddenId,
      stageLock,
      gapHeights,
      specSrcSection,
      specSrcIndex,
      hoverSection,
      insertIndex,
      setSpec,
      liftJs,
      netLifted,
      liftX,
      liftY,
      liftTravel,
    ],
  );

  // r13-zh1 (ZH1-E2): the waiting press lifts once the previous drop has landed and its data are laid out. The card's place comes
  // from its latest gesture (liftArgs, JS side: after the commit its index may have changed), so the lift goes JS → UI thread.
  const liftPendingUi = useCallback(
    (a: MobileLift) => {
      'worklet';
      // released meanwhile, or another press waits now
      if (pendingId.value !== a.itemId) return;
      if (tryLift(a, pendingX.value, pendingY.value) !== LIFT_WAIT) pendingId.value = '';
    },
    [pendingId, pendingX, pendingY, tryLift],
  );
  const liftPendingJs = useCallback(
    (itemId: Id) => {
      const a = liftArgs.current.get(itemId);
      if (a) scheduleOnUI(liftPendingUi, a);
    },
    [liftPendingUi],
  );
  // inputs of the mapper: the pending press, the phase and the commit (single SharedValues, never the drag context)
  const { phase: phaseOf } = d;
  useAnimatedReaction(
    () => {
      if (pendingId.value === '') return false;
      const p = phaseOf.value;
      return liftTiming(p === PHASE_IDLE || p === PHASE_PRESSING, isDragActive(p), pendingCommit.value === 1, true) !== LIFT_WAIT;
    },
    (ready, prev) => {
      if (ready && prev !== true) scheduleOnRN(liftPendingJs, pendingId.value);
    },
    [liftPendingJs],
  );

  const makeCardGesture = useCallback(
    (itemId: Id, week: IsoWeek, columnId: Id, sectionIndex: number, index: number, ref: AnimatedRef<Animated.View>, pageNative: NativeGesture, pressed: SharedValue<number>, lock: StageLock = 0) => {
      // the card's place as this gesture knows it – a press of it waiting to lift lifts with it (r13-zh1)
      liftArgs.current.set(itemId, { itemId, week, columnId, sectionIndex, index, ref, pressed, lock });
      const pan = Gesture.Pan().maxPointers(1);
      // the hold comes last (r14-gf2: liftAfterHold – natively the shared hold gesture, in the web Gesture Handler's own)
      if (mode === 'touch') pan.blocksExternalGesture(pageNative);
      // r14-ks (E22, N236): in the mobile web the whole card lifts after the hold, as on the board – a move before it (scrolling
      // with the thumb, swiping to the next week) lets the pan fail (Gesture Handler beyond 15 px); a stylus lifts from 4 px
      else if (mode === 'mouse') pan.minDistance(GESTURE.mouseMinDistance).mouseButton(MouseButton.LEFT).activeCursor('grabbing');
      const stylusLift = mode === 'grip';
      const feedback = mode !== 'mouse';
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
          const p = d.phase.value;
          if (p === PHASE_IDLE) return;
          // Drücken blockiert niemanden (auch nicht das des Boards unter dem Kalender); ein zweiter Finger beendet es
          if (p === PHASE_PRESSING) {
            if (e.numberOfTouches > 1) manager.fail();
            return;
          }
          // r13-zh1 (ZH1-E2): a drag that only lands or springs back blocks no one either – a press on another card begins and
          // lifts once the landing is done and the drop's data stand (tryLift, pendingId)
          if (!isDragActive(p)) {
            if (e.numberOfTouches > 1) manager.fail();
            return;
          }
          // ein Drag läuft: fremde Handler gar nicht erst aktiv werden lassen; zweiter Finger = Abbruch (onEnd ohne Erfolg)
          if (d.activeId.value !== itemId || e.numberOfTouches > 1) manager.fail();
        })
        // Zeiger auch aus den Touch-Ereignissen nachführen: im Web meldet der Pan die Bewegung, mit der der Finger das
        // Kasterl verlässt, weder in onUpdate noch in onEnd (tests/perf/PROTOKOLL.md §5); onTouchesUp trägt die echte Endposition.
        .onTouchesMove((e, manager) => {
          'worklet';
          // r14-ks: a stylus (Pencil) on the body lifts like the mouse without the hold – from 4 px (before the pan's fail at 15 px)
          if (stylusLift && e.pointerType === PointerType.STYLUS && d.phase.value === PHASE_PRESSING && d.pressId.value === itemId) {
            const s = e.allTouches[0];
            if (s) {
              const dx = s.absoluteX - d.downX.value;
              const dy = s.absoluteY - d.downY.value;
              if (dx * dx + dy * dy >= GESTURE.mouseMinDistance * GESTURE.mouseMinDistance) manager.activate();
            }
            return;
          }
          if (!ownsDrag(itemId)) return;
          netLive();
          const t = e.changedTouches.length > 0 ? e.changedTouches[0] : e.allTouches[0];
          if (!t || (t.absoluteX === d.pointerX.value && t.absoluteY === d.pointerY.value)) return;
          recordPoint(POINT_MOVE, t.absoluteX, t.absoluteY, d.scrollY.value);
          const t0 = probeWorkBegin();
          moveTo(t.absoluteX, t.absoluteY);
          probeWorkEnd(t0);
        })
        .onTouchesUp((e) => {
          'worklet';
          if (!ownsDrag(itemId)) return;
          // r14-gf2: the finger left – the end follows at once; if it does not, the net cancels after its grace
          netGone();
          const t = e.changedTouches.length > 0 ? e.changedTouches[0] : e.allTouches[0];
          if (!t || (t.absoluteX === d.pointerX.value && t.absoluteY === d.pointerY.value)) return;
          recordPoint(POINT_MOVE, t.absoluteX, t.absoluteY, d.scrollY.value);
          moveTo(t.absoluteX, t.absoluteY);
        })
        .onTouchesCancelled(() => {
          'worklet';
          // r14-gf2: natively also what a failed recognizer sends when iOS resets it at the end of the touch sequence – for a lift
          // without an end the only sign that the finger left
          if (ownsDrag(itemId)) netGone();
        })
        .onBegin((e) => {
          'worklet';
          const p = d.phase.value;
          const free = p === PHASE_IDLE || p === PHASE_PRESSING;
          // Ein anderes Kasterl während eines Drags überschreibt den Down-Punkt nicht. Während der Landung darf jedes Kasterl neu
          // gegriffen werden (r13-zh1: bis dahin nur das eigene): sein Lift rechnet mit diesem Down-Punkt (sonst Ghost versetzt).
          if (isDragActive(p) && d.activeId.value !== itemId) return;
          // `downId` sagt, wessen Punkt es ist: ein zweiter Finger auf einem anderen Kasterl überschreibt ihn (siehe onStart)
          d.downX.value = e.absoluteX;
          d.downY.value = e.absoluteY;
          d.downId.value = itemId;
          d.travel.value = 0;
          // die Aufnahme des vorigen Drags hat onFinalize schon beendet: hier beginnt eine neue
          recordPoint(POINT_DOWN, e.absoluteX, e.absoluteY, d.scrollY.value);
          // Druck markieren (blockiert niemanden); während der eigenen Landung bleibt die Phase bei dropping/cancelling
          if (!free) return;
          if (feedback) pressIn(pressed);
          d.cancelRequested.value = 0;
          d.pressId.value = itemId;
          d.phase.value = PHASE_PRESSING;
          pressMine.value = 1;
        })
        .onStart((e) => {
          'worklet';
          // r13-zh1 (ZH1-E2): while the previous drop still lands or its data are not laid out, the press waits and lifts as soon
          // as they stand (the reaction in the controller, with the card's place as its latest render knows it)
          if (tryLift({ itemId, week, columnId, sectionIndex, index, ref, pressed, lock }, e.absoluteX, e.absoluteY) !== LIFT_WAIT) return;
          pendingId.value = itemId;
          pendingX.value = e.absoluteX;
          pendingY.value = e.absoluteY;
        })
        .onUpdate((e) => {
          'worklet';
          if (pendingId.value === itemId) {
            // r13-zh1: a waiting press lifts where its pointer is then
            pendingX.value = e.absoluteX;
            pendingY.value = e.absoluteY;
            return;
          }
          if (!ownsDrag(itemId)) return;
          netLive();
          d.tilt.value = withSpring(tiltDeg(e.velocityX), { ...SPRINGS.tilt, velocity: 0 });
          // Nativ meldet RNGH dasselbe Ereignis zuerst als Touch (onTouchesMove hat es schon verarbeitet), dann als Update:
          // gleiche Lage → nicht noch einmal aufzeichnen und treffen (im Web kommt onUpdate zuerst, dann greift dort der Guard)
          if (e.absoluteX === d.pointerX.value && e.absoluteY === d.pointerY.value) return;
          recordPoint(POINT_MOVE, e.absoluteX, e.absoluteY, d.scrollY.value);
          const t0 = probeWorkBegin();
          moveTo(e.absoluteX, e.absoluteY);
          probeWorkEnd(t0);
        })
        .onEnd((e, success) => {
          'worklet';
          if (!ownsDrag(itemId)) return;
          // zweiter Finger, System-Cancel: kein Drop (Plan §5.6)
          if (!success) {
            recordPoint(POINT_CANCEL, d.pointerX.value, d.pointerY.value, d.scrollY.value);
            cancelDrag();
            return;
          }
          // Ziel = letzter Hit-Test-Stand (onUpdate, onTouchesUp, Auto-Scroll) – NICHT aus e.absoluteX/Y neu rechnen: im Web
          // kann das die Startposition sein (verlorene Grenz-Bewegung, tests/perf/PROTOKOLL.md §5).
          recordPoint(POINT_UP, d.pointerX.value, d.pointerY.value, d.scrollY.value);
          // released over the delete bar (r12s/p05): delete with the vanish; the bar keeps its hover until the ghost is gone. The
          // deletion re-renders the page: the closed source is then its new layout (pendingCommit → onDataCommitted rebases)
          if (deleteHover.value >= 0) {
            probeDragEnd(0, true);
            d.phase.value = PHASE_DROPPING;
            pendingCommit.value = 1;
            vanish.value = VANISH_RUNNING;
            scheduleOnRN(deleteJs, itemId);
            vanishIntoBar(e.velocityX, e.velocityY);
            return;
          }
          // the bar turns back into „+“ with the release (r12s/p05)
          deleteCell.value = -1;
          // r14-gf3 (requirement 3): the page flips – the drop waits for the new page and lands at the finger there (activate)
          if (flipPending.value !== 0) {
            deferDrop();
            return;
          }
          // r14-mt (E26, N235): a lift of a hold let go at its place without a move opens the card's menu at the card (it
          // stays mounted at its place, invisible, while the ghost springs onto it); a stylus of the mobile web lifts by moving
          const held = mode === 'touch' || (stylusLift && e.pointerType !== PointerType.STYLUS);
          if (resolveDrop(itemId, e.velocityX, e.velocityY, d.pointerX.value - d.downX.value, d.pointerY.value - d.downY.value, held)) {
            const m = measure(ref);
            if (m && m.width > 0) scheduleOnRN(holdMenuJs, itemId, m.pageX, m.pageY, m.width, m.height);
            else scheduleOnRN(holdMenuJs, itemId, ghostHomeX.value, ghostHomeY.value, ghostW.value, ghostH.value);
          }
        })
        .onFinalize((e) => {
          'worklet';
          // r13-zh1: released (or cancelled) before it could lift – it never lifts
          if (pendingId.value === itemId) pendingId.value = '';
          if (feedback) pressOut(pressed);
          if (ownsDrag(itemId)) {
            // Abbruch ohne onEnd (Handler nie aktiv, nativ auch Detector abgeräumt – im Web nicht: dort releaseCard): zurück zur Quelle
            recordPoint(POINT_CANCEL, e.absoluteX, e.absoluteY, d.scrollY.value);
            cancelDrag();
          }
          // Besitzerprüfung: der fehlgeschlagene Handler eines anderen Kasterls beendet weder Messung noch Aufnahme des laufenden Drags
          const mine = owner.value === 1 && d.activeId.value === itemId;
          if (mine) probeDragEnd(0);
          // Druck ohne Lift (Tipp, Scroll-Beginn, Pager-Wischen): zurück auf idle
          if (d.phase.value === PHASE_PRESSING && d.pressId.value === itemId) {
            d.phase.value = PHASE_IDLE;
            d.pressId.value = '';
            pressMine.value = 0;
          }
          if (mine || d.phase.value === PHASE_IDLE) recordEnd();
        });
      // r14-gf2 (GF2 requirement 2): natively the shared hold gesture lifts (a LongPress) and hands the moves to this pan
      return mode === 'mouse' ? built : liftAfterHold(built, holdMs, 'phone');
    },
    [
      d,
      mode,
      holdMs,
      ownsDrag,
      moveTo,
      deferDrop,
      resolveDrop,
      cancelDrag,
      flipPending,
      pendingCommit,
      pressMine,
      owner,
      vanish,
      deleteCell,
      deleteHover,
      deleteJs,
      vanishIntoBar,
      tryLift,
      pendingId,
      pendingX,
      pendingY,
      netStaleOnPress,
      cancelStale,
      netLive,
      netGone,
      holdMenuJs,
      ghostHomeX,
      ghostHomeY,
      ghostW,
      ghostH,
    ],
  );

  return useMemo<MobileDragController>(
    () => ({ scrollRef, mode, owner, hoverSection, reflow, reflowSnap, hiddenId, geom, publishGeometry, setContentHeight, onPageActivated, onDataCommitted, reportGapHeight, makeCardGesture, releaseCard }),
    [scrollRef, mode, owner, hoverSection, reflow, reflowSnap, hiddenId, geom, publishGeometry, setContentHeight, onPageActivated, onDataCommitted, reportGapHeight, makeCardGesture, releaseCard],
  );
}

export type { DragShared };

/** r13-zh1 (ZH1-E2): what the lift of a card needs from its gesture – kept per card for a press that waits to lift. */
interface MobileLift {
  itemId: Id;
  week: IsoWeek;
  columnId: Id;
  sectionIndex: number;
  index: number;
  ref: AnimatedRef<Animated.View>;
  pressed: SharedValue<number>;
  lock: StageLock;
}

