// Drag-Kontext (Plan §5.6): alle SharedValues leben einmal am App-Root, damit Board, Kalender und der Ghost-Layer
// denselben Zustand sehen. Pro Frame schreibt nur der UI-Thread; React erfährt nur Lift, Zielwechsel-Index und Drop.
// Das Objekt `DragShared` entsteht genau einmal (stabile Identität), sonst würden alle Worklets und Gesten bei jedem
// Lift/Drop neu erzeugt (Re-Render aller Kasterl, native Handler-Updates mitten im Drag).
//
// Worklets fangen nie das ganze `DragShared` (~40 SharedValues): Reanimated nimmt jede SharedValue eines gefangenen
// Plain-Objects als Mapper-Eingabe (mappers.ts extractInputs) – ein useAnimatedStyle/useAnimatedReaction/useDerivedValue mit
// `d` in der Closure liefe bei jeder Änderung irgendeines Werts an, also in jedem Drag-Frame (ghostX/Y, pointerX/Y), und jede
// Geste trüge beim Anlegen den ganzen Kontext mit. Vor dem Worklet destrukturieren (`const { phase, activeId } = d`);
// Hilfs-Worklets bekommen die einzelnen SharedValues als Argumente. Muster: useBoardDrag.ts.
//
// Zustände (Plan §5.6): idle → pressing → lifted → dragging → dropping | cancelling → idle. Die Zahlenwerte sind
// historisch (0/2/3 zuerst) und werden nie umnummeriert; abgefragt wird nur auf Gleichheit bzw. über isDragActive,
// isDragBusy und isDragFinished.
//   pressing   – Finger/Maus unten, Haltezeit bzw. Mindestweg läuft (nur Markierung: blockiert keine anderen Handler).
//                Jeder Klick, Tipp und Scroll-Beginn auf einem Kasterl läuft idle → pressing → idle: wer auf ein Drag-Ende
//                reagiert, prüft isDragFinished, nicht „zurück auf idle“.
//   lifted     – gehoben (Ghost, Ziel = Quelle), noch keine Bewegung verarbeitet
//   dragging   – Schleifen laufen: Zielwechsel, Auto-Scroll, Kanten-Paging
//   dropping   – Ghost federt ins Ziel (Commit ist unterwegs)
//   cancelling – Ghost federt zurück zur Quelle (Esc, App-Pause, zweiter Finger, Handler-Abbruch)

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { type SharedValue, useSharedValue } from 'react-native-reanimated';

import type { SideScroll } from '@/core/layout/boardScroll';
import type { BoardGeometry } from '@/core/layout/geometry';
import type { LayoutParams, RowModel } from '@/core/layout/relayoutWorklet';
import { holdSyncApply } from '@/ui/state/syncStore';

import { setDragBusy } from './dragBusy';
import { setItemDragCursor } from './grabCursor';

export const PHASE_IDLE = 0;
export const PHASE_PRESSING = 1;
export const PHASE_DRAGGING = 2;
export const PHASE_DROPPING = 3;
export const PHASE_LIFTED = 4;
export const PHASE_CANCELLING = 5;

/** Gehoben oder ziehend: der Drag gehört dem Controller (Hit-Test, Auto-Scroll, Abbruch per Esc/App-Pause). */
export function isDragActive(phase: number): boolean {
  'worklet';
  return phase === PHASE_LIFTED || phase === PHASE_DRAGGING;
}

/** Ein Drag läuft oder federt noch (gehoben bis aufgeräumt); bloßes Drücken zählt nicht. */
export function isDragBusy(phase: number): boolean {
  'worklet';
  return phase !== PHASE_IDLE && phase !== PHASE_PRESSING;
}

/**
 * Übergang „Drag zu Ende“ für Reaktionen auf `phase` (Board: zurückgehaltenes Layout nachziehen): idle nach einem
 * gehobenen Drag – nicht nach einem bloßen Druck (Klick, Tipp oder Scroll-Beginn auf einem Kasterl: pressing → idle).
 */
export function isDragFinished(phase: number, prev: number | null | undefined): boolean {
  'worklet';
  return phase === PHASE_IDLE && prev !== null && prev !== undefined && isDragBusy(prev);
}

export interface RowGeom {
  top: number;
  height: number;
  /**
   * Scroll correction (px, new − old scrollTop) the board's reading anchor applies together with this geometry (r12s/p07): a row
   * that springs to its new place starts from where it was on SCREEN, not in the content – otherwise the anchored week first
   * jumped by the correction and then glided back (measured with "Erledigte ausblenden": 838 px). Set only by the board's
   * publish, and only on the geometry object of that publish, so it applies exactly once; undefined = 0.
   */
  scrollCorr?: number;
}

export interface CardTarget {
  x: number; // relativ zur Zeile (inkl. Spaltenversatz)
  y: number;
  w: number;
  h: number;
  week: string;
}

/**
 * r14-ws (E36): the chosen card's week step the board drives itself – the card mounted in its new row (`week`) glides from where it
 * was drawn; its reaction to `cardTargets` must not set it onto the target first. A new `seq` per step; null = none.
 */
export interface WeekStepMark {
  id: string;
  week: string;
  seq: number;
}

/** Geteilter Drag-Zustand; in Worklets nur einzelne Felder fangen, nie das Objekt (Kopfkommentar). */
export interface DragShared {
  phase: SharedValue<number>;
  activeId: SharedValue<string>;
  sourceWeek: SharedValue<string>;
  sourceColumnId: SharedValue<string>;
  sourceIndex: SharedValue<number>;
  /** Pointer-Down-Position (onBegin), unabhängig von der Phase – Basis für den Griff-Offset beim Lift. */
  downX: SharedValue<number>;
  downY: SharedValue<number>;
  /**
   * Kasterl, dessen onBegin downX/downY zuletzt geschrieben hat. Ein Lift rechnet den Griff-Offset nur mit dem eigenen
   * Druckpunkt: tippt ein zweiter Finger während der Haltezeit auf ein anderes Kasterl, überschreibt er downX/downY (beide
   * Handler teilen keinen Pointer, RNGH bricht den ersten nicht ab) – der Ghost stünde sonst um den Fingerabstand versetzt.
   * Gilt in allen drei Controllern (Board, Handy, Kalender).
   */
  downId: SharedValue<string>;
  pointerX: SharedValue<number>;
  pointerY: SharedValue<number>;
  /**
   * The farthest the pointer was from the press point (downX/downY) during the gesture (farthestTravel) – a lift of the mouse let go
   * at its place is a click only when it never travelled (liftReleaseTaps, R14-NA-B2: out and back is a drag). Reset at the press.
   */
  travel: SharedValue<number>;
  /**
   * r14-mt (E26): where the element lifted (the pointer at the lift) and the farthest the pointer went from there since
   * (farthestTravel) – a lift of a hold let go within HOLD_SLOP of it opens the element's menu (liftReleaseOpensMenu). Set at the lift.
   */
  liftX: SharedValue<number>;
  liftY: SharedValue<number>;
  liftTravel: SharedValue<number>;
  grabX: SharedValue<number>;
  grabY: SharedValue<number>;
  ghostX: SharedValue<number>;
  ghostY: SharedValue<number>;
  ghostW: SharedValue<number>;
  ghostH: SharedValue<number>;
  /** Fensterposition des Kasterls beim Lift (Mobile/Kalender: Landeziel, wenn das Layout keine Zielbox kennt). */
  ghostHomeX: SharedValue<number>;
  ghostHomeY: SharedValue<number>;
  scale: SharedValue<number>;
  tilt: SharedValue<number>;
  shadow: SharedValue<number>;
  geometry: SharedValue<BoardGeometry | null>;
  rowModels: SharedValue<RowModel[]>;
  layoutParams: SharedValue<LayoutParams>;
  cellX: SharedValue<number[]>;
  rowGeom: SharedValue<Record<string, RowGeom>>;
  cardTargets: SharedValue<Record<string, CardTarget>>;
  /**
   * 1 = die zuletzt veröffentlichte Board-Geometrie gilt ohne Feder (Startphase vor der ersten Bedienung, Nachmessung der
   * Titel): Kasterl und Zeilen springen an ihre Lage statt hinzufedern (Runde 11 D9). Jede Veröffentlichung setzt den Wert
   * ausdrücklich; das Relayout eines Drags setzt 0.
   */
  layoutSnap: SharedValue<number>;
  /**
   * r14-ws (E36): 1 = the last published board geometry is the chosen card's week step – cards, rows, frames and fields move to it
   * in the step's curve and time (WEEK_STEP_MS, `layoutMove`), the same as the card and the board's scroll; 0 = the reflow spring.
   * Set by every publish, like `layoutSnap`; read only in the bodies of the reactions (no mapper input).
   */
  layoutStep: SharedValue<number>;
  /** r14-ws (E36): the week step the board drives (WeekStepMark), null = none. Read in the body of the cards' reaction only. */
  weekStep: SharedValue<WeekStepMark | null>;
  hoverCell: SharedValue<number>;
  /**
   * r12s/p13: section of `hoverCell` a board drag targets – a compartment's index, or the number of compartments for the cards
   * without one (0 in a cell without compartments); -1 without a target. The frame of that compartment shows the hover, the cell
   * only for the cards without one. `insertIndex` counts in this section.
   */
  hoverSection: SharedValue<number>;
  insertIndex: SharedValue<number>;
  containerX: SharedValue<number>;
  containerY: SharedValue<number>;
  scrollY: SharedValue<number>;
  /**
   * Sideways scroll offset of the board (r12s/p11; the scroll handler writes it, 0 without sideways scroll): content x = page x −
   * containerX + scrollX, as content y = page y − containerY + scrollY.
   */
  scrollX: SharedValue<number>;
  /** The board's sideways scroll as its last publish laid it out (content width, frozen KW pane); null = everything fits. */
  sideScroll: SharedValue<SideScroll | null>;
  /**
   * Scroll bars the browser draws inside the board's scroll area (r12s/p11, P11-B7; classic bars on Windows 15 px each, overlay
   * bars 0): the drag's viewport is the client box – its sideways end, the edge bands and the hit test stop at the bars.
   */
  scrollBars: SharedValue<{ right: number; bottom: number }>;
  /** Inhaltshöhe des Board-Scrolls im UI-Thread (folgt dem Relayout, nicht nur dem React-Layout). */
  totalHeight: SharedValue<number>;
  viewportH: SharedValue<number>;
  viewportW: SharedValue<number>;
  edgeEnteredAt: SharedValue<number>;
  edgeSide: SharedValue<number>; // -1 links, 1 rechts, 0 keine
  edgeProgress: SharedValue<number>;
  autoScrollEnteredAt: SharedValue<number>;
  /** 1 = Abbruch angefordert (Esc, App-Pause); der aktive Controller räumt im nächsten Frame auf. */
  cancelRequested: SharedValue<number>;
  /** Kasterl, das gerade gedrückt wird (PHASE_PRESSING), sonst ''. Der Drag selbst gehört `activeId`. */
  pressId: SharedValue<string>;
  /**
   * The armed delete zone while a card is lifted (r12s/p05, N038 point 2; one zone at the hand since r12fs/fs2, N056
   * point 4): the board's cell (index in geometry.cells) whose „+ Element“ field shows
   * „Löschen“ – the source cell at the lift, then the cell under the pointer (core armedDeleteCell); -1 = none. Written only when
   * the armed cell changes, at the release or cancel (after a deletion: when the ghost has vanished) – never per frame. The phone
   * board's one bar is armed with 0.
   */
  deleteCell: SharedValue<number>;
  /** Cell (index in geometry.cells) whose delete zone is under the pointer, -1 = none; changes only when a zone is entered or left. */
  deleteHover: SharedValue<number>;
  /** Opacity of the ghost: 1, except while it vanishes into a delete zone (r12s/p05); back to 1 when the drag is cleaned up. */
  ghostOpacity: SharedValue<number>;
  /**
   * 0..1: the ghost over a delete zone (P05-B2) – the ghost layer shrinks it towards the grip and fades it a little
   * (GESTURE.deleteHoverScale/Opacity), springing only when a zone is entered or left; 0 when the drag is cleaned up.
   */
  ghostHover: SharedValue<number>;
  /** Vertical offset (px, ≤ 0) of the hovering ghost above the zone (hitTest.deleteHoverLift), applied with `ghostHover`. */
  ghostHoverDy: SharedValue<number>;
  /** Sideways offset (px, + right, − left) that keeps the hovering ghost in the screen (hitTest.deleteHoverShiftX, phone bar, P05-B7). */
  ghostHoverDx: SharedValue<number>;
}

interface DragJs {
  ghostItemId?: string;
  setGhostItemId: (id?: string) => void;
  pinnedRow?: string;
  /**
   * Ghost und gepinnte Quellzeile in EINEM State-Update (Lift und Aufräumen): zwei getrennte scheduleOnRN-Setter
   * lösten nativ zwei Lift-Renders aus (gemessen 135–170 ms je Lift im Web-Dev-Build, tests/perf/PROTOKOLL.md §5).
   */
  setGhostAndPinned: (itemId?: string, week?: string) => void;
}

interface GhostPin {
  ghostItemId?: string;
  pinnedRow?: string;
}

const SharedCtx = createContext<DragShared | null>(null);
const JsCtx = createContext<DragJs | null>(null);

export function DragProvider({ children }: { children: ReactNode }) {
  // Die Hooks liefern referenzstabile SharedValues; das Objekt wird einmalig zusammengesetzt.
  const phase = useSharedValue(PHASE_IDLE);
  const activeId = useSharedValue('');
  const sourceWeek = useSharedValue('');
  const sourceColumnId = useSharedValue('');
  const sourceIndex = useSharedValue(-1);
  const downX = useSharedValue(0);
  const downY = useSharedValue(0);
  const downId = useSharedValue('');
  const pointerX = useSharedValue(0);
  const pointerY = useSharedValue(0);
  const travel = useSharedValue(0);
  const liftX = useSharedValue(0);
  const liftY = useSharedValue(0);
  const liftTravel = useSharedValue(0);
  const grabX = useSharedValue(0);
  const grabY = useSharedValue(0);
  const ghostX = useSharedValue(0);
  const ghostY = useSharedValue(0);
  const ghostW = useSharedValue(0);
  const ghostH = useSharedValue(0);
  const ghostHomeX = useSharedValue(0);
  const ghostHomeY = useSharedValue(0);
  const scale = useSharedValue(1);
  const tilt = useSharedValue(0);
  const shadow = useSharedValue(0);
  const geometry = useSharedValue<BoardGeometry | null>(null);
  const rowModels = useSharedValue<RowModel[]>([]);
  const layoutParams = useSharedValue<LayoutParams>({ columnWidth: 280, maxSubColumns: 2, rowMinHeight: 72, cardGap: 8 });
  const cellX = useSharedValue<number[]>([]);
  const rowGeom = useSharedValue<Record<string, RowGeom>>({});
  const cardTargets = useSharedValue<Record<string, CardTarget>>({});
  const layoutSnap = useSharedValue(0);
  const layoutStep = useSharedValue(0);
  const weekStep = useSharedValue<WeekStepMark | null>(null);
  const hoverCell = useSharedValue(-1);
  const hoverSection = useSharedValue(-1);
  const insertIndex = useSharedValue(-1);
  const containerX = useSharedValue(0);
  const containerY = useSharedValue(0);
  const scrollY = useSharedValue(0);
  const scrollX = useSharedValue(0);
  const sideScroll = useSharedValue<SideScroll | null>(null);
  const scrollBars = useSharedValue({ right: 0, bottom: 0 });
  const totalHeight = useSharedValue(0);
  const viewportH = useSharedValue(0);
  const viewportW = useSharedValue(0);
  const edgeEnteredAt = useSharedValue(-1);
  const edgeSide = useSharedValue(0);
  const edgeProgress = useSharedValue(0);
  const autoScrollEnteredAt = useSharedValue(-1);
  const cancelRequested = useSharedValue(0);
  const pressId = useSharedValue('');
  const deleteCell = useSharedValue(-1);
  const deleteHover = useSharedValue(-1);
  const ghostOpacity = useSharedValue(1);
  const ghostHover = useSharedValue(0);
  const ghostHoverDy = useSharedValue(0);
  const ghostHoverDx = useSharedValue(0);

  const shared = useMemo<DragShared>(
    () => ({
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
      weekStep,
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
      edgeEnteredAt,
      edgeSide,
      edgeProgress,
      autoScrollEnteredAt,
      cancelRequested,
      pressId,
      deleteCell,
      deleteHover,
      ghostOpacity,
      ghostHover,
      ghostHoverDy,
      ghostHoverDx,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Ghost and pinned row in one state: setGhostAndPinned changes both with ONE render; the only single setter left is
  // setGhostItemId (calendar, phone). Unchanged values return the same state → no render.
  const [pin, setPin] = useState<GhostPin>({});
  const setGhostItemId = useCallback((id?: string) => setPin((p) => (p.ghostItemId === id ? p : { ...p, ghostItemId: id })), []);
  const setGhostAndPinned = useCallback(
    (itemId?: string, week?: string) => setPin((p) => (p.ghostItemId === itemId && p.pinnedRow === week ? p : { ghostItemId: itemId, pinnedRow: week })),
    [],
  );
  const { ghostItemId, pinnedRow } = pin;
  const js = useMemo(
    () => ({ ghostItemId, setGhostItemId, pinnedRow, setGhostAndPinned }),
    [ghostItemId, pinnedRow, setGhostItemId, setGhostAndPinned],
  );

  // Kein Abgleich schreibt mitten in einen Drag (Plan §4.2: kein Board-Render je Drag-Frame): solange ein Ghost steht,
  // hält der Sync das Anwenden zurück; die Freigabe kommt mit dem Aufräumen (Cleanup des Effekts).
  useEffect(() => (ghostItemId ? holdSyncApply() : undefined), [ghostItemId]);
  // r13-w2: neither does the creation of routine week items (ensureRecurringWeeks waits for the drop, dragBusy.ts); WN1: with
  // the card – rows another tab wrote come after DAY_DRAG_WAIT_MS of a drag, all but this one
  useEffect(() => {
    setDragBusy(!!ghostItemId, ghostItemId);
  }, [ghostItemId]);
  // r14-ks (E22): with the mouse the closed hand on the whole page while an element is dragged (grabCursor.ts)
  useEffect(() => {
    if (!ghostItemId) return;
    setItemDragCursor(true);
    return () => setItemDragCursor(false);
  }, [ghostItemId]);

  // Web touch (Runde 11 D4): while a drag runs the browser does not scroll the page under the finger. Since r13-zh1 (ZH1-E1) the
  // blocking touchmove listener sits on each element a drag begins at (holdPageScroll.ts: the board card's body, MobileCard's body,
  // the calendar's block and tray chip (r14-ks: no grip any more),
  // RangeBand, the calendar's create layer), no longer on the document – there it made every touch scroll wait for the JS thread.

  return (
    <SharedCtx.Provider value={shared}>
      <JsCtx.Provider value={js}>{children}</JsCtx.Provider>
    </SharedCtx.Provider>
  );
}

export function useDragShared(): DragShared {
  const v = useContext(SharedCtx);
  if (!v) throw new Error('DragProvider fehlt');
  return v;
}

/** The shared drag values where a provider may be missing (a view that also stands alone, e.g. a calendar card in a test). */
export function useDragSharedOptional(): DragShared | null {
  return useContext(SharedCtx);
}

export function useDragJs(): DragJs {
  const v = useContext(JsCtx);
  if (!v) throw new Error('DragProvider fehlt');
  return v;
}
