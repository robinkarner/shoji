// Kasterl im Board (Plan §6.1): absolut in der Zeile, Position aus SharedValues, Reflow über Federn, Pan-Geste je Kasterl.
// Bedienarten (Runde 11 D4): Maus (ganzes Kasterl ab 4 px, Zeiger „grab“, beim Ziehen „grabbing“) · Touch nativ (Halten 250 ms) ·
// Mobile-Web (Körper nach Halten wie nativ, ein Stift ab 4 px). r14-ks (E22, N236): kein Griff mehr, in keiner Bedienart.
// Ein Tipp ist Loslassen ohne Bewegung, egal wie lange gedrückt wurde.
// Druck-Rückmeldung am Touch (D5): das Kasterl gibt beim Aufsetzen leicht nach (scale 0,98) – SharedValue, kein React-Render.
// Gesten bleiben dieselben Instanzen, auch während der Titel bearbeitet wird (Sperre über eine SharedValue): ein Austausch
// des Tap-Handlers ließ das Kasterl im Web nach dem Bearbeiten taub zurück (Befund ipadquer-totes-kasterl).
// Worklets fangen nur einzelne SharedValues aus dem Drag-Kontext, nie das ganze Objekt (DragContext, Kopfkommentar): sonst
// liefe jede Reaktion und jeder Stil aller Kasterl bei jeder Änderung irgendeines Drag-Werts an – in jedem Frame.
// Checkbox (r12s/p04): the GestureDetector covers the card body only; the checkbox is its sibling inside the positioned view,
// so a press on it never reaches pan or tap (no drag, no selection, no double-tap count) – no hit test in the worklet.
// r12s/p07 (Prüfung 1, P07-B1), until Paket 7: a done card that came back with „Erledigte ausblenden“ off mounted invisible and
// faded in while the board made room in the same frame. Since r12s/p07n (P07-B9/B11) every card that appears – and since the
// Sammel-Nachbesserung of Los B (P07N-B3) one that moves to another week by „Rückgängig“ or „Woche vor“ – mounts invisible at its
// place: the neighbours glide out of its way first (reflow spring), then the board fades all of that publish in at once (`fade`,
// only opacity, core/layout/reveal).
// r12s/p11 (Nachbesserung, P11-B11): in the mobile web a swipe on the body or the checkbox scrolls the board in both axes while it
// scrolls sideways (since r14-gl1 by the board root's mark and one CSS rule, boardTouch.ts – no prop); the hold still lifts (r14-ks:
// the only way at the touch – the grip is gone).
// r13-u4 (U-E8, „Ziehen oder Text“): at rest and selected every pull drags the card, also over its title; once the title writes,
// a press exactly on its drawn lines belongs to the text – the field publishes them (`textZone`, the same wrap as the height) and
// the pan gives up in onTouchesDown, decided once per press (core/layout/titlePress); beside the text it drags as before.
// r13-w2 (W2 requirements 2, 3, 5): the week item of a routine with points draws its rows over the card as a sibling of the gesture
// area, like the checkbox (RoutineRows: the points and the today row with the circle) – a click there never drags or selects;
// the title wraps at routineTitleWidth, the width the board's layout used (useRoutineShape, one source).
// r14-ws (E36, N266): the chosen card's week step mounts it in its new row where it was drawn (initialX/Y from the board's
// stepFrom); the board drives its glide (its reaction leaves the first look to it, WeekStepMark) and reads its values when it is the
// chosen one (useChosenCardMotion). Neighbours move in the step's curve then (layoutStep, layoutMove). The chosen card lies above
// the other cards of its row (zIndex 1, as the keyboard-lifted one): it glides over them (Nachbesserung, R14-WS-G1).
// r14-gp (E35, N265): the corner dots top right (CardView `dotsOpacity`) – with the mouse while the card is hovered, at the
// touch (native and mobile web) always quiet; once on a routine's card, never per row. The board stands only outside the phone's
// operation (index.tsx: MobileBoard there), so the card never asks it. They follow the hover the card renders for anyway, never a
// drag frame.

import { memo, use, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { type SharedValue, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { shownDone } from '@/core/domain/doneFilter';
import { estimateShown } from '@/core/domain/duration';
import { boundLabelOf } from '@/core/domain/labels';
import { isoWeekday } from '@/core/domain/isoWeek';
import type { CategoryColorKey, Id, IsoWeek, Item, TimeRange, Weekday } from '@/core/domain/types';
import { isEvent } from '@/core/domain/itemKind';
import { sameCardItem } from '@/core/domain/shortNote';
import { stageLockOf } from '@/core/domain/stages';
import { CARD_BORDER, CARD_PAD_LEFT, gripDotsOpacity } from '@/core/layout/cardCheckbox';
import { cardNoteExtra } from '@/core/layout/cardNote';
import { DENSITY, type Density } from '@/core/layout/density';
import { type CarriedMeta, hasMetaLine, keepsMetaLine } from '@/core/layout/metaLine';
import { routineExtraHeight, routineMetaLine, routineTitleWidth } from '@/core/layout/routineCard';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { onTitleText, type TitleZone } from '@/core/layout/titlePress';
import { probeViewAnimEnd, probeViewAnimStart, useMountProbe, useRenderProbe } from '@/dev/renderProbe';
import { ViewActiveContext, ViewKeyContext } from '@/ui/app/viewScene';
import { useShownLabel } from '@/ui/common/LabelTag';
import { caretAtTextPoint } from '@/ui/common/clickToWrite';
import { reportMeasuredLines } from '@/ui/common/measureText';
import { whenNotPressed } from '@/ui/common/pressedPointers';
import { ringedMark } from '@/ui/common/selectionSign';
import { isDragActive, PHASE_IDLE, PHASE_PRESSING, useDragShared } from '@/ui/drag/DragContext';
import { grabMark } from '@/ui/drag/grabCursor';
import { useHoldPageScroll } from '@/ui/drag/holdPageScroll';
import { chooseKeyAtPress } from '@/ui/drag/modifierKeys';
import { type BoardDragController, type CardLand, TAP_SLOP_PX } from '@/ui/drag/useBoardDrag';
import { KEEP_OPEN_TOUCH } from '@/ui/inspector/keepOpen';
import { useAppStore } from '@/ui/state/appStore';
import { useChosen } from '@/ui/state/boardSelection';
import { useCardNoteFace } from '@/ui/state/cardNotesPref';
import { titleFieldHere, useTitleEdit } from '@/ui/state/itemUi';
import { useRoutineNote, useRoutineShape } from '@/ui/state/routineView';
import { useShownNoteKind } from '@/ui/state/seriesNotes';
import { titleDraftOf, useTitleSession } from '@/ui/state/titleSession';
import { useNearToday } from '@/ui/state/useToday';
import { RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { SIDEWAYS_TOUCH_DATA } from './boardTouch';
import { CardCheckbox } from './CardCheckbox';
import { CardChoiceEdge } from './CardChoiceEdge';
import { handleCardTap } from './cardTap';
import { CardView, cardA11yLabel, type CardRoutine, useDocCount } from './CardView';
import { InlineTitle, type TitleZoneTarget } from './InlineTitle';
import { type CardMotion, layoutMove, RowMotionContext, useChosenCardMotion } from './layoutMotion';
import { anchorOf } from './popupFocus';
import { RoutineRows } from './RoutineRows';
import { useBoardRestLayout, useBoardTitleLines, useFieldLines, useShownTitle } from './shownTitles';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

/** Ein Tipp darf beliebig lange dauern (D4) – die Grenze ist der Weg, nicht die Zeit. Obergrenze nur gegen hängende Timer. */
const TAP_MAX_MS = 600_000;
/** Druck-Zustand am Touch (D5): leichtes Nachgeben beim Aufsetzen, zurück beim Loslassen. */
const PRESS_SCALE = 0.98;
const PRESS_IN = { duration: 90 };
const PRESS_OUT = { duration: 140 };
/** r14-gl7 (KP-10): the card's width stands at its goal (the spring has settled) – a measured title counts only then. */
const WIDTH_SETTLED_PX = 0.5;
/** Web: kein Kontextmenü/Lupe beim langen Druck am iPad (Safari), damit Halten zum Heben frei bleibt. */
const NO_CALLOUT = (Platform.OS === 'web' ? { WebkitTouchCallout: 'none' } : {}) as object;

/**
 * Web, while the title is edited (r13-u4, U-E8): a press on the card's own body beside the field keeps the field's focus – it is
 * the card's press (it drags from 4 px), not a click away. Before, the focusable wrapper took the focus at the mousedown: the
 * title saved and the board laid out anew under the pull, and a pull at the rim of a written card did not lift.
 */
function keepTitleFocus(e: { target?: unknown; preventDefault?: () => void }): void {
  const tag = (e.target as { tagName?: string } | null)?.tagName;
  if (tag !== 'TEXTAREA' && tag !== 'INPUT') e.preventDefault?.();
}

/**
 * Fokus wählt nicht aus (Maus-Down setzt im Web ebenfalls den Fokus und würde den Inspector mitten im Drag öffnen);
 * Enter auf dem per Tab fokussierten Kasterl wählt es – useKeyboardShortcuts.web.ts liest dafür data-itemid.
 * Der Wrapper ist das EINZIGE fokussierbare Element des Kasterls (Rolle + Label hier, CardView-Wurzel stumm): so
 * landet auch ein Mausklick auf dem Element mit data-itemid, und H / Leertaste / Strg+Shift+Pfeile greifen danach.
 */
function webDataSet(itemId: Id, grab: boolean, ringed: boolean, emptyPlace: boolean): object {
  // inline: der Titel lässt sich hier direkt bearbeiten – das Kontextmenü (ItemMenu) bietet dann „Titel bearbeiten“ im Kasterl an;
  // r14-ks (E22): with the mouse the open hand over the card (grabCursor.ts), not while its title writes; r14-ma1: ringed – its
  // keyboard focus joins the ring (selectionSign)
  return { dataSet: { itemid: itemId, inline: '1', ...grabMark(grab), ...ringedMark(ringed, emptyPlace) } };
}

export interface CardProps {
  item: Item;
  week: IsoWeek;
  columnId: Id;
  /** r13-g21 (G21-E2): the card stands in „Heute“ as an open task of this earlier day – its meta line reads „seit Mo“. */
  since?: Weekday;
  /**
   * The column's offset and lift while a column head is dragged in the edit mode (r12s/p12, columnMotion): stable objects per
   * column id, so memo holds; the card's style adds the offset and rises above the neighbours while its column is lifted.
   */
  colShift: SharedValue<number>;
  colLift: SharedValue<number>;
  colorKey: CategoryColorKey;
  columnName?: string;
  /** Startgeometrie (nur Anfangswerte der SharedValues) – als Primitive, damit memo bei unveränderter Lage hält. */
  initialX: number;
  initialY: number;
  initialW: number;
  initialH: number;
  /**
   * Opacity of a card that appears in a board already showing its neighbours (r12s/p07, P07-B1; r12s/p07n, P07-B9/B11: the
   * done items shown again, a card back by „Rückgängig“): the neighbours glide out of its way, and the board springs this one
   * value from 0 to 1 for all cards of that publish once their places are free (SPRINGS.toggle after a delay) – one animation
   * instead of one per card (on the web each runs its own frame loop and mapper pass). A new value per publish, so a later one
   * never touches cards already shown. A start value like initialX: taken at mount only, renders no card when it changes.
   */
  fade: SharedValue<number> | undefined;
  timeRanges: readonly TimeRange[];
  theme: Theme;
  density: Density;
  selected: boolean;
  /** Dieses Kasterl ist gerade gehoben: Platzhalter-Darstellung (gestrichelt, 40 %). */
  placeholder: boolean;
  /** Tastatur-Drag (appStore.keyboardLift): am Platz gehoben – Lift-Schatten und Akzent-Rahmen, keine Neigung. */
  lifted: boolean;
  // r14-gl1 (Schritt 1): no `sideways` prop any more – the board root's mark and one CSS rule give body and checkbox both axes while
  // the board scrolls sideways (boardTouch ensureSidewaysTouchRule); a prop rendered every card when the panel opened
  controller: BoardDragController;
  onSelect: (id: Id) => void;
  onMeasured: () => void;
}

function CardImpl({ item, week, columnId, since, colShift, colLift, colorKey, columnName, initialX, initialY, initialW, initialH, fade: fadeProp, timeRanges, theme, density, selected, placeholder, lifted, controller, onSelect, onMeasured }: CardProps) {
  // r14-gl1: per element id as well (the general window: which card rendered)
  useRenderProbe('Card', 'all', item.id);
  useMountProbe('Card');
  // r12c/p16b1: the number of its documents (a primitive) – linking a document renders this card and no other
  const docCount = useDocCount(item.id);
  // r13-u11: its column's label (the meta line, the board's layout counts it by the same rule)
  const label = useShownLabel(item);
  // R13-U11-B1: its stored label when a column decides whether it shows – dragged into another column the landing place has the
  // card's height there and shows the label only where it applies (the same object while unchanged: no extra render)
  const bound = useAppStore((s) => boundLabelOf(s.labels, item));
  // r13-w2: the week item of a routine – its shape from the series' sections (the same as the board's layout reads)
  const routineShape = useRoutineShape(item.recurrenceId, week);
  // r13-u12: chosen together with others (the selection's ring) – a change of the choice renders only this card; r14-ma1 (E52): the
  // strong left edge is a layer of its own (CardChoiceEdge)
  const chosen = useChosen(item.id);
  const ringed = selected || chosen;
  const routine = useMemo<CardRoutine | undefined>(() => (routineShape && item.recurrenceId ? { seriesId: item.recurrenceId, week, shape: routineShape } : undefined), [routineShape, item.recurrenceId, week]);
  // the fade of the publish this card appeared with, kept for good: a later render (selection, title) passes undefined and must
  // not show the card at full strength before its place is free (r12s/p07n)
  const [fade] = useState(() => fadeProp);
  // nur die SharedValues, die die Worklets unten lesen (Kopfkommentar)
  const { phase, activeId, pressId, cancelRequested, cardTargets, layoutSnap, layoutStep, weekStep } = useDragShared();
  const x = useSharedValue(initialX);
  const y = useSharedValue(initialY);
  const w = useSharedValue(initialW);
  const h = useSharedValue(initialH);
  /** r14-gl7 (KP-10): the width the board's layout gives the card (the goal of w's spring) – a measured title belongs to it. */
  const goalW = useSharedValue(initialW);
  /** r14-ws (E36): the last week step (WeekStepMark seq) this mount took from the board. */
  const stepSeen = useSharedValue(0);
  // 1 = das Ziel liegt in einer anderen Zeile (Wochenwechsel): der Platzhalter bleibt unsichtbar statt in fremde Koordinaten zu federn
  const away = useSharedValue(0);
  // laufende Federn dieser View (x, y) für den Zähler gleichzeitig federnder Views (renderProbe, Plan §10.1)
  const axes = useSharedValue(0);
  // Druck-Zustand (D5) und Sperre während der Titelbearbeitung (Spiegel von useTitleEdit, für die Gesten-Worklets)
  const pressed = useSharedValue(0);
  const blocked = useSharedValue(0);
  // r13-u4: the title's drawn lines while it writes (null otherwise) – read by the pan once per press
  const textZone = useSharedValue<TitleZone | null>(null);

  useAnimatedReaction(
    () => cardTargets.value[item.id],
    (t, prev) => {
      if (!t) return;
      if (t.week !== week) {
        away.value = 1;
        return;
      }
      away.value = 0;
      goalW.value = t.w;
      // erste Lage, Startphase und Nachmessung (layoutSnap, Runde 11 D9): sofort an die Stelle, keine Feder
      if (!prev || prev.week !== week || layoutSnap.value === 1) {
        // r14-ws (E36): mounted in its new row by the chosen card's week step – the board drives its glide from where it was drawn
        // (Board startWeekStep); set onto the target here, it would stand there for a frame first
        const mark = weekStep.value;
        if (mark !== null && mark.id === item.id && mark.week === week && mark.seq !== stepSeen.value && layoutSnap.value !== 1) {
          stepSeen.value = mark.seq;
          return;
        }
        // r14-ws (E36 4): the first run of a card mounted by the commit before – its mapper starts in a passive effect, and the
        // publish of a quick week step may come first: it goes from where it mounted (as WeekRow's rows), set at once it jumped
        if (!prev && layoutStep.value === 1 && layoutSnap.value !== 1) {
          if (t.x !== x.value) x.value = layoutMove(t.x, 1);
          if (t.y !== y.value) y.value = layoutMove(t.y, 1);
          if (t.w !== w.value) w.value = layoutMove(t.w, 1);
          if (t.h !== h.value) h.value = layoutMove(t.h, 1);
          return;
        }
        x.value = t.x;
        y.value = t.y;
        w.value = t.w;
        h.value = t.h;
        return;
      }
      // Nachbarn-Feder aus dem Tuning (Default = SPRINGS.reflow): der HUD-Regler verstellt Card und WeekRow gleich; r14-ws: in a
      // week step the step's curve and time (layoutMove), as the gliding card and the scroll
      const step = layoutStep.value;
      if (t.x !== prev.x) {
        probeViewAnimStart(axes);
        x.value = layoutMove(t.x, step, () => {
          'worklet';
          probeViewAnimEnd(axes);
        });
      }
      if (t.y !== prev.y) {
        probeViewAnimStart(axes);
        y.value = layoutMove(t.y, step, () => {
          'worklet';
          probeViewAnimEnd(axes);
        });
      }
      // Breite und Höhe federn mit (Detail-Leiste auf/zu, Fensterbreite): vorher sprangen sie, während die Lage federte
      if (t.w !== prev.w) w.value = layoutMove(t.w, step);
      if (t.h !== prev.h) h.value = layoutMove(t.h, step);
    },
    [item.id, week],
  );

  // r14-gl7 (KP-1 step 0): the size in a style of its own, apart from the motion – Reanimated updates a view without partial
  // updates, one layout value in the same style sent every frame of a move (transform alone) through the shadow tree's commit;
  // the same SharedValues, no new spring
  const size = useAnimatedStyle(() => ({ width: w.value, height: h.value }));
  const style = useAnimatedStyle(() => ({
    // the returning card's fade (P07-B1) – read already in the first paint, so it never shows at full strength first
    opacity: activeId.value === item.id && away.value ? 0 : fade ? fade.value : 1,
    // above the neighbours while its column is dragged (r12s/p12), else as before (keyboard-lifted: 1). Nachbesserung r14-ws
    // (R14-WS-G1): the chosen card too – in a week step it glides over the cards of its new cell (a step back into „Heute“ passed
    // under the cards rendered after it); at rest cards do not overlap
    zIndex: colLift.value === 1 ? 3 : lifted || selected ? 1 : 0,
    transform: [{ translateX: x.value + colShift.value }, { translateY: y.value }, { scale: 1 - (1 - PRESS_SCALE) * pressed.value }],
  }));

  // Kasterl verschwindet mitten in Druck oder Drag (Element gelöscht, Zeile abgebaut, Neumontage in einer anderen Zeile):
  // der eigene Drag bricht ab – der Controller räumt im nächsten Frame auf, der Ghost federt zur Quelle –, ein eigener Druck
  // endet wie in onFinalize. Ohne Handler blieben Ghost bzw. `pressing` sonst stehen. Ein Drop (dropping) bleibt unberührt:
  // beim Wochenwechsel montiert das Kasterl gerade deshalb in der Zielzeile neu.
  // r13-zh1: a press of it that waits to lift (ZH1-E2) is forgotten too
  const releasePending = controller.releasePending;
  useEffect(() => {
    const id = item.id;
    return () =>
      scheduleOnUI(() => {
        'worklet';
        releasePending(id);
        if (activeId.value === id && isDragActive(phase.value)) cancelRequested.value = 1;
        else if (phase.value === PHASE_PRESSING && pressId.value === id) {
          phase.value = PHASE_IDLE;
          pressId.value = '';
        }
      });
  }, [item.id, phase, activeId, pressId, cancelRequested, releasePending]);

  // Titel in Bearbeitung: the tap is blocked (a click into the field sets the caret instead of selecting again); the pan is NOT
  // (r12s/p10: every tap opens the edit now, so the card being edited must still move – „Ziehen ab 4 px (Maus) bzw. nach dem
  // Halten (Touch) gewinnt weiter gegen den Tipp“; the lift ends the edit and saves it, see `placeholder` below).
  // Nur in der Szene, die die Bearbeitung festhält (Reiter bleiben montiert, Runde 11, useTitleEdit.scene): useTitleEdit gilt
  // app-weit, und das Board montierte sonst für das im Kalender angelegte Element ein zweites Titelfeld – auch das erst mitten in
  // der Bearbeitung montierte (lazy, erster Besuch). Die eigene Szene (ViewKeyContext) ist fest je Reiter und kostet keinen
  // Render; ob sie sichtbar ist (ViewActiveContext), liest nur das Kasterl, dessen Titel gerade bearbeitet wird (use() darf
  // bedingt stehen) – abonnierten das alle, renderte jeder Reiterwechsel jedes Kasterl neu (memo hält Kontext nicht auf).
  // Verborgen (Reiter gewechselt) or lifted (the source is a placeholder while its ghost moves): das Feld baut ab und speichert
  // dabei (InlineTitle, auch ohne Blur).
  const scene = use(ViewKeyContext);
  const editingHere = useTitleEdit((st) => titleFieldHere(st, item.id, scene));
  // r14-tz (E56): the title's field in this card – open, or held by a lift until the drag is over. The lift ends the writing (saved,
  // no keyboard), but a field whose press lifted stays mounted: it is the drag's pointer target, and a field that left under the
  // pointer left the drag hanging – the touch lost its finger, a quick pull of the mouse its ghost (until r14-tz the lift took it
  // away; with a press beside the field it still does, InlineTitle onUnheld). R14-TZ-B1: it also outlives a drag that ended while
  // the pointer is still down (Esc) and goes with the release; a title opened anew before that gets a field of its own
  const titleOpen = editingHere && use(ViewActiveContext);
  const [held, setHeld] = useState(false);
  const [fieldNo, setFieldNo] = useState(0);
  if (placeholder && titleOpen && !held) setHeld(true);
  else if (!placeholder && titleOpen && held) {
    setHeld(false);
    setFieldNo(fieldNo + 1);
  }
  const onUnheld = useCallback(() => setHeld(false), []);
  useLayoutEffect(() => (held && !placeholder ? whenNotPressed(item.id, onUnheld) : undefined), [held, placeholder, item.id, onUnheld]);
  const editing = titleOpen && !placeholder;
  const field = editing || held;
  const stopEdit = useTitleEdit((st) => st.stop);
  useEffect(() => {
    blocked.value = editing ? 1 : 0;
  }, [editing, blocked]);

  const mode = controller.mode;
  const touch = controller.isTouch;
  // r13-w2 (W-E10): a routine's week item with points stays in its week
  const weekLocked = !!routineShape?.points;
  // r13-u8 (U8 requirement 4; R13-U8-B4): an appointment never goes into a project's last stage, a routine card with points
  // neither into it nor out of it (its done mark follows its points) – the hit test leaves those stages out
  const lock = stageLockOf(item, weekLocked);
  // r13-g31 (G31-E4): only whether the item shows a note – a boolean; its text never renders the card (sameCardProps below);
  // r13-g24: its own or its series' (useShownNoteKind: the series' note subscribed as one boolean)
  const noted = useShownNoteKind(item) !== undefined;
  // r13-g32 (G32-E2, E3): with „Kurznotizen im Kasterl“ on, the note's line below the title instead of the sign – a boolean of
  // its own (a switch renders only cards with a note); the line travels with the card as a fixed addition (`extra`)
  const noteFace = useCardNoteFace(noted);
  // the meta line by the one rule (core/layout/metaLine; until r13-g31 `metaOther` here): what travels with the card (documents, a
  // routine's signs, a note's sign), its date and the label where it shows – the same facts as the board's layout and the view
  const docs = docCount > 0;
  const routineMeta = routineMetaLine(routineShape);
  const dated = !!item.date;
  // r13-kd7: an estimate „~1 h“ travels with the card like its note (it keeps the line wherever it lands)
  const estimated = estimateShown(item) !== undefined;
  const carried = useMemo<CarriedMeta>(() => ({ docs, routine: routineMeta, note: noteFace.sign, duration: estimated }), [docs, routineMeta, noteFace.sign, estimated]);
  // R13-U11-B1, R13-U11-B5: what gives the card its meta line after a drop – the landing place has that height (a label bound to
  // another column hides the line, a day's compartment dates an undated card); a label shown in every column keeps it like documents
  const unboundLabel = !!label && bound === undefined;
  // r13-g21: an open task (no appointment, not done) – on an earlier day of today's week it stands in „Heute“, whose „Allgemein“
  // takes its date (landHeight)
  const open = item.kind !== 'event' && item.doneAt === undefined;
  const land = useMemo<CardLand>(
    () => ({
      meta: { fixed: keepsMetaLine(carried) || unboundLabel, day: item.date ? isoWeekday(item.date) : 0, labelColumn: bound?.columnId ?? '', open },
      hasMeta: hasMetaLine({ ...carried, dated, label: !!label }),
      density,
      extra: routineExtraHeight(routineShape?.rows ?? 0, density) + cardNoteExtra(noteFace.line, density),
    }),
    [carried, unboundLabel, item.date, dated, bound, label, routineShape, density, noteFace.line, open],
  );
  // r14-ks (E22): the whole card lifts in every input mode – the mouse from 4 px, natively and in the mobile web after the hold
  const pan = useMemo(
    () => controller.makeCardGesture(item.id, week, columnId, { textZone, weekLocked, stageLock: lock, land }),
    [controller, item.id, week, columnId, textZone, weekLocked, lock, land],
  );
  // r14-gl4 (requirement 7): natively the caret a tap at (x, y) of the card sets on the title it reads (the draft while the details
  // write it) – the web reads the character under the pointer itself (cardTap titleOffsetAt). The latest title and face from a ref:
  // the tap gesture stays the same instance (a new one left the card deaf after an edit, head comment)
  const tapFace = useRef({ title: item.title, density, routineShape });
  useLayoutEffect(() => {
    tapFace.current = { title: item.title, density, routineShape };
  });
  const onTapJs = useMemo(
    () => (absX: number, absY: number, left: number, right: number, x: number, y: number) =>
      handleCardTap(item.id, absX, absY, onSelect, { left, right }, () => {
        const f = tapFace.current;
        const m = DENSITY[f.density];
        const text = titleDraftOf(item.id) ?? f.title;
        return caretAtTextPoint(text, routineTitleWidth(w.value, f.routineShape), x - CARD_BORDER - CARD_PAD_LEFT, y - m.cardPaddingVertical, { weight: 'medium', size: TYPE.cardTitle, lineHeight: m.titleLineHeight });
      }),
    [item.id, onSelect, w],
  );
  const tap = useMemo(
    () =>
      Gesture.Tap()
        .maxDuration(TAP_MAX_MS)
        .maxDistance(TAP_SLOP_PX)
        .onTouchesDown((e, manager) => {
          'worklet';
          if (blocked.value !== 1) return;
          // r13-u12: a Strg/Cmd- or Umschalt-click chooses even while the title is open (chooseByTap saves it first)
          if (chooseKeyAtPress.value === 0) {
            manager.fail();
            return;
          }
          // R13-U12-B1 (U-E8): … but not exactly on the writing title's text – that press is the text's, as for the pan (Umschalt
          // extends the marking there)
          const zone = textZone.value;
          const t = e.allTouches[0];
          if (zone && t && e.numberOfTouches === 1 && onTitleText(zone, t.x, t.y)) manager.fail();
        })
        .onBegin(() => {
          'worklet';
          if (touch) pressed.value = withTiming(1, PRESS_IN);
        })
        .onFinalize(() => {
          'worklet';
          // immer zurück: ein schneller Tipp endet oft, bevor die Einfeder-Animation den ersten Wert geschrieben hat
          if (touch) pressed.value = withTiming(0, PRESS_OUT);
        })
        .onEnd((e, success) => {
          'worklet';
          if (!success) return;
          // Mitten im Drag keine Auswahl; landet nur das eigene Kasterl noch (Drop-Feder), ist nur es gesperrt – ein anderes
          // Kasterl lässt sich sofort wählen (Befund tipp-klick-nach-drop-gesperrt)
          if (isDragActive(phase.value) || (activeId.value === item.id && phase.value !== PHASE_IDLE && phase.value !== PHASE_PRESSING)) return;
          // the card's edges in the window (r12s/p10: the overlay may lie over it – then the details' title is edited; r13-g5: the
          // overlay stands on the right, its right edge decides)
          const left = e.absoluteX - e.x;
          scheduleOnRN(onTapJs, e.absoluteX, e.absoluteY, left, left + w.value, e.x, e.y);
        }),
    [blocked, textZone, pressed, touch, phase, activeId, item.id, onTapJs, w],
  );
  // Exklusiv: zieht das Kasterl (Maus ab 4 px, Touch nach dem Halten), scheitert der Tipp
  const bodyGesture = useMemo(() => Gesture.Exclusive(pan, tap), [pan, tap]);

  // Gemessene Titelzeilen (nativ onTextLayout, Web Textfeld-Höhe) korrigieren die Messung; nur bei Abweichung neu layouten
  // r14-gl7 (KP-10): the title width a count belongs to – the one the board's layout gave the card (goalW; the start values initial*
  // do not follow after the mount, memo below); undefined while the width still springs towards it: a count at a width in between
  // says nothing about the layout (natively every frame of the spring wrapped the text anew and reported)
  const settledTitleWidth = (): number | undefined => {
    const goal = goalW.value;
    return Math.abs(w.value - goal) > WIDTH_SETTLED_PX ? undefined : routineTitleWidth(goal, routineShape);
  };
  const onTextLayout = (lines: number) => {
    const at = settledTitleWidth();
    if (at !== undefined && reportMeasuredLines(item.title, at, lines)) onMeasured();
  };

  // web touch (r12s/p11, P11-B11, decision 4 (b) „überall seitwärts wischen, wo kein Kasterl gezogen wird“): while the board scrolls
  // sideways a swipe on the body scrolls in both axes like one beside the card – the pan still lifts after the hold, and from the
  // lift DragContext blocks the browser's scroll. With the mouse (a touch screen beside it) and natively as before.
  // r14-gl1 (Schritt 1): the value is fixed per mode; in the mobile web (`grip`) the body carries SIDEWAYS_TOUCH_DATA and the board's
  // rule adds the sideways axis while it scrolls sideways – no render of the card for it (before: a prop, P11-B14's live write)
  const bodyTouch = mode === 'touch' ? 'none' : 'pan-y';
  const bodyRef = useRef<View>(null);
  // r14-ws (E36): the chosen card hands its values and its row's to the board, which starts a week step from where it is drawn; in
  // the web also its positioned node (the animated wrapper: its ref is the element there) for the first frame of a new mount
  const rowMotion = use(RowMotionContext);
  const wrapRef = useRef<View>(null);
  const motion = useMemo<CardMotion | null>(
    () => (rowMotion ? { id: item.id, week, x, y, w, h, row: rowMotion, node: Platform.OS === 'web' ? () => wrapRef.current : undefined, colShift, pressed } : null),
    [item.id, week, x, y, w, h, rowMotion, colShift, pressed],
  );
  useChosenCardMotion(selected, motion);
  // web touch (r13-zh1, ZH1-E1): from the lift on a touch that began on this body does not scroll the page – the listener that may
  // cancel its moves hangs on the body, so a touch elsewhere scrolls without waiting for the JS thread (holdPageScroll.ts)
  useHoldPageScroll(bodyRef, () => isDragActive(phase.value));
  // natively the field's place from the card's layout numbers (the web measures the field): border + padding and the wrap width
  const zoneTarget = useMemo<TitleZoneTarget>(() => {
    const m = DENSITY[density];
    return {
      shared: textZone,
      // natively the delete question stands at the card (U-E9, R13-U4-B3): its window rectangle
      anchor: (done: (rect?: AnchorRect) => void) => (bodyRef.current ? anchorOf(bodyRef.current, (rect) => done(rect)) : done()),
      // r13-k1: no height – the card grows with the typed lines (Board lays it out with the draft), every line is drawn
      native: () => ({
        left: CARD_BORDER + CARD_PAD_LEFT,
        top: m.cardPaddingVertical,
        width: routineTitleWidth(w.value, routineShape),
      }),
      // r14-tz (E56): held beside the text the card lifts (the field's parent, the card's body, has no border)
      touch,
    };
  }, [textZone, density, w, bodyRef, routineShape, touch]);
  // r13-k1, natively: the lines the open title field wraps into correct the layout's count (as onTextLayout does at rest) – for
  // the text the field shows (R13-K1-B1: the board counts it where it has more lines than the title the save writes)
  const onContentLines = useCallback(
    (title: string, lines: number) => {
      // r14-gl7 (KP-10): as onTextLayout – the layout's width, nothing while the width springs
      const goal = goalW.value;
      if (Math.abs(w.value - goal) > WIDTH_SETTLED_PX) return false;
      const changed = reportMeasuredLines(title, routineTitleWidth(goal, routineShape), lines);
      if (changed) onMeasured();
      return changed;
    },
    [w, goalW, routineShape, onMeasured],
  );

  // r13-si1 (SI-E1): the title as the board measured it at this card's title width (soft hyphens only in a word that does not fit
  // a line alone) – a string: the card renders only when it changes, never per frame of a width spring
  const shownTitle = useShownTitle(item.id, item.title, routineTitleWidth(initialW, routineShape));
  // r14-gl4 (G-E9 requirements 2 and 6): while another place writes the title (the details, the calendar, the pinboard) the card
  // reads the session's draft live, plain as its field would wrap it (the board counts it so) – one render per key, this card only
  const draft = useTitleSession((s) => (!field && s.id === item.id ? s.text : undefined));
  // natively the draft's measured lines correct the board's count as the field's own do (onContentLines)
  const onDraftLines = (lines: number) => {
    if (draft !== undefined) onContentLines(draft, lines);
  };
  // r13-kh1 (KH1-E1, KH1-E3): a routine card's title lines in the board's layout (the lines `Repeat` touches keep its reserve) and
  // whether the layout has a rest height (content in the middle of any room above it) – the card renders only when they change
  const titleLines = useBoardTitleLines(item.id);
  const restLayout = useBoardRestLayout();
  // r13-gk1 (N187 R9, SPEZ §8.1 c): the open title field is as tall as the lines the board gave this card (only while it edits)
  const fieldLines = useFieldLines(field ? item.id : undefined);

  // the card keeps its hover while the pointer is on its checkbox (a sibling: the wrapper sees the pointer leave)
  const [checkHovered, setCheckHovered] = useState(false);
  const renderView = (state?: HoverState) => (
    <CardView
      dotsOpacity={gripDotsOpacity({ input: mode, phone: false, hovered: !!state?.hovered || checkHovered })}
      item={item}
      since={since}
      colorKey={colorKey}
      columnName={columnName}
      timeRanges={timeRanges}
      theme={theme}
      density={density}
      selected={ringed}
      placeholder={placeholder}
      // R13-U11-B1: the landing place shows its bound label only in that label's column (the drag writes where it stands)
      landLabel={placeholder && bound ? { label: bound, at: controller.landColumn } : undefined}
      keyboardLifted={lifted}
      hovered={!!state?.hovered || checkHovered}
      onTextLayout={field ? undefined : draft !== undefined ? onDraftLines : onTextLayout}
      shownTitle={draft ?? shownTitle}
      boardWidth={routineTitleWidth(initialW, routineShape)}
      a11yOnWrapper
      externalCheckbox
      routine={routine}
      restLayout={restLayout}
      titleLines={titleLines || undefined}
      titleHeld={held}
      titleEditor={field ? <InlineTitle key={fieldNo} item={item} theme={theme} lineHeight={DENSITY[density].titleLineHeight} onDone={stopEdit} zone={zoneTarget} onContentLines={onContentLines} lines={fieldLines} held={held} onUnheld={onUnheld} shown={shownTitle} /> : undefined}
    />
  );

  // RN-Web 0.21 übernimmt accessibilityState am Pressable nicht (kein aria-selected/-checked): der Zustand steht im Label;
  // r13-kb2 (KB2-E2): a routine's week skipped as a whole or after the end in the name (a primitive: renders only on a change)
  const weekNote = useRoutineNote(routine?.seriesId, week);
  // r14-gf9: „heute“/„morgen“ in the name as in the meta line (a primitive: renders only when the card's word changes)
  const nearToday = useNearToday(item.date);
  const a11yLabel = `${cardA11yLabel(item, timeRanges, columnName, docCount, label?.name, noted, since, weekNote, nearToday)}${shownDone(item) ? ', erledigt' : ''}${ringed ? ', ausgewählt' : ''}${lifted ? ', gehoben' : ''}`;

  return (
    // gehoben über den Nachbarn der Zeile – sonst verdecken sie den Lift-Schatten
    <Animated.View ref={wrapRef} style={[styles.wrap, NO_CALLOUT, size, style]}>
      {/* RNGH writes the touch-action into the view only when its handlers start: later values via bodyRef (no key, P11-B14) */}
      <GestureDetector gesture={bodyGesture} touchAction={bodyTouch} userSelect="none" enableContextMenu={false}>
        {/* r14-gf13: natively the body keeps the open details overlay (keepOpen, the web's data-itemid on the Pressable below) */}
        <View ref={bodyRef} style={styles.fill} {...(Platform.OS === 'web' ? ({ ...(editing ? { onMouseDown: keepTitleFocus } : null), ...(mode === 'grip' ? { dataSet: SIDEWAYS_TOUCH_DATA } : null) } as object) : KEEP_OPEN_TOUCH)}>
          {Platform.OS === 'web' ? (
            <Pressable focusable style={styles.focusFace} accessibilityRole="button" accessibilityLabel={a11yLabel} {...webDataSet(item.id, mode === 'mouse' && !editing, ringed, placeholder)}>
              {(state: HoverState) => renderView(state)}
            </Pressable>
          ) : (
            renderView()
          )}
        </View>
      </GestureDetector>
      {/* r14-ma1 (E52): the edge of a card chosen together with others – not on the landing place (the ghost has none either) */}
      {placeholder ? null : <CardChoiceEdge itemId={item.id} theme={theme} />}
      {/* the lifted source is a dashed placeholder: no checkbox there (the ghost shows one) */}
      {placeholder || !routine?.shape.rows ? null : (
        <RoutineRows seriesId={routine.seriesId} week={week} title={item.title} shape={routine.shape} theme={theme} density={density} place="card" touch={touch} boardId={item.id} />
      )}
      {/* a routine with points has its circle in the today row; an appointment series' days line keeps the sign beside it */}
      {placeholder || routine?.shape.points ? null : (
        <CardCheckbox itemId={item.id} title={item.title} done={shownDone(item)} event={isEvent(item)} theme={theme} density={density} touch={touch} grip={mode === 'grip'} onHoverChange={setCheckHovered} />
      )}
    </Animated.View>
  );
}

/**
 * memo ohne die Startgeometrie: Lage und Größe folgen nach dem Montieren allein cardTargets (SharedValues, Reaktion oben). Ein
 * Relayout (Details-Leiste auf/zu, Fensterbreite) rendert so kein einziges Kasterl neu – vorher alle ~180 (×4: Long Tasks
 * 60–150 ms je Öffnen/Schließen, Befund messer-details-leiste-x4). r14-gl1: that holds again where the board starts or stops
 * scrolling sideways – the card has no prop for it any more (boardTouch ensureSidewaysTouchRule); tests/components/leisteBreite.
 * r13-g31 (G31-E4): the item counts as the same while only its note's text changed and the note stays (sameCardItem) – the card
 * shows only whether there is one, so writing in a note renders it only when the note comes or goes. What it reads of the item
 * besides (title, date, kind, done, label …) is compared field by field; savers read the item from the store, never this prop.
 */
function sameCardProps(a: CardProps, b: CardProps): boolean {
  for (const key of Object.keys(b) as (keyof CardProps)[]) {
    if (key === 'initialX' || key === 'initialY' || key === 'initialW' || key === 'initialH' || key === 'fade') continue;
    if (key === 'item') {
      if (!sameCardItem(a.item, b.item)) return false;
      continue;
    }
    if (a[key] !== b[key]) return false;
  }
  return Object.keys(a).length === Object.keys(b).length;
}

export const Card = memo(CardImpl, sameCardProps);

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, top: 0 },
  fill: { flex: 1 },
  // r14-ma1 (1a, N283): the element that takes the focus is as round as the card –
  // without a radius the focus ring (after Enter or Esc in the title) was a box with sharp corners around the round ring
  focusFace: { flex: 1, borderRadius: RADIUS.card },
});
