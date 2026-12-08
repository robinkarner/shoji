// Board am Handy (Plan §6.3): Spalten untereinander, Wochen-Pager, Wochen-Kanten mit Vorschau,
// Halten + Ziehen → Spaltenwechsel vertikal (federnde Lücke) oder Wochenwechsel über die Kante (350 ms Verweilen).
// r14-hw (Auftrag runde14-1.0.2-teil-d Paket HW; Robin N215-7, N273): the week edges stand only while an element is dragged (E38,
// WeekEdge); which edge is the next week follows settings.weekEdgeDirection, by default the right one (Robin N305); the week title
// in the head opens the calendar's window „Springen zu“ (E43, WeekTitleButton) – the arrows stay fixed (left = Vorwoche, P06-B1).
// r14-nf (E63): the title carries the calendar title's ˅; where „Aktuelle KW“ beside it leaves no room, the ˅ gives way first
// (core/layout/currentWeekCue weekTitleChevron).
// Eingeklappte Abschnitte liegen in den Settings (collapsedColumnIds); der FAB fragt bei mehreren Spalten die Spalte ab.
// „Heute“ und die aktuelle Woche ziehen über Mitternacht nach (useDayChange): stand die Seite auf der alten aktuellen
// Woche, folgt sie der neuen.
// r12s/p06 (Robin N038 Punkt 3): kein „Heute“ in der Kopfzeile mehr – außerhalb der aktuellen Woche steht im Wochenkopf neben
// dem Pfeil, der zu ihr führt, der Knopf „Aktuelle KW ‹/›“ (in der aktuellen Woche nichts); Überblendung per Opacity.
// r12s/p05 (Robin N038 Punkt 2): while a card is lifted the floating „+“ fades and the „Löschen“ bar (DeleteBar) takes its place
// at the bottom; dropped there the card is deleted with the store's deleteItem (useMobileDrag). r13-g12: the „+“ is a pair with
// „Termin“ beside it (CreateFab); both fade together.
// r13-u8 (R13-U8-B5): projects as on the board – the current week's page shows the line „holen“ (carryLabels), a past week's page
// its „Done“ folded (foldDone, the done tasks counted, not laid out); a selection moving into a folded „Done“ opens it.
//
// Pager (Runde 11, D13) wie die Seiten-Spur des Kalenders: jede Woche hat einen festen Platz in der Spur (Index ab dem
// Ursprung = Woche beim Start), geblättert wird nur der Versatz der Spur (`trackX`, px, UI-Thread). Die Zielwoche – Kopf,
// aktive Seite, Kanten – gilt sofort beim Tipp bzw. Loslassen; dabei ändert sich nur `active` zweier Seiten, keine Seite
// montiert neu und keine rückt um. Montiert ist ein Vorrat von zwei Wochen je Richtung um die Ruheseite (`settled`): kommt die
// Feder auf der nächsten Woche an, liegt deren Nachbar schon bereit. Der Vorrat wandert erst in Ruhe nach (Auf- und Abbau
// getrennt, unterbrechbar, jede Seite gestaffelt – MobilePage). Gemessen (Dev-Server, 390 px, rAF-Logger): Wischen und Pfeile
// ohne ausgelassenen Frame bei CPU ×1 (vorher ein Frame von 50–67 ms nach der Feder), bei ×4 höchstens 33–50 ms (vorher bis
// 417 ms). Schnelle Tipps zählen einzeln: jeder lenkt die Feder auf die nächste Woche um, Reanimated übernimmt die
// Geschwindigkeit.

import { useFocusEffect } from 'expo-router';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { startTransition, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedRef, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { useShallow } from 'zustand/react/shallow';

import { addWeeks, compareWeeks, weekLabel, weekRangeOneForm, weeksBetween, widestNamedStage } from '@/core/domain/isoWeek';
import type { KindChoice } from '@/core/domain/itemKind';
import { slotListOf } from '@/core/domain/slots';
import type { CategoryColorKey, Column, Id, IsoWeek, Item } from '@/core/domain/types';
import { newSheetColumn, topWholeSection } from '@/core/layout/newSheet';
import { PHONE_PAGE_MAX_WIDTH } from '@/core/layout/breakpoints';
import { DELETE_ZONE_FADE_MS } from '@/core/layout/cellColumns';
import { pagerCueSide, phoneTitlePlace, weekTitleChevron } from '@/core/layout/currentWeekCue';
import { FAB_SIZE, fabBottom } from '@/core/layout/fabCorner';
import { textWidth } from '@/core/layout/textWidth';
import { GESTURE, SPRINGS } from '@/core/physics/springs';
import { clampVelocity } from '@/core/physics/tilt';
import { useRenderProbe } from '@/dev/renderProbe';
import { haptics } from '@/platform/haptics';
import { arrivalWeek, registerWeekView } from '@/ui/app/weekViews';
import { foldDone, groupItems } from '@/ui/board/Board';
import { CurrentWeekButton, useCueFade } from '@/ui/board/CurrentWeekButton';
import { CreateFab, type CreateFabHandle, type NewSheetSource } from '@/ui/common/CreateFab';
import { lastNewSheetColumn } from '@/ui/common/NewSheet';
import { IconButton } from '@/ui/common/IconButton';
import { scrollBarLane } from '@/ui/common/scrollArea';
import { setToastBottomInset } from '@/ui/common/toastInset';
import { BoardBottom } from '@/ui/board/SelectionBar';
import { isDragBusy, useDragShared } from '@/ui/drag/DragContext';
import { chooseAtPress } from '@/ui/drag/modifierKeys';
import { boardPlacement, cellSourceOf, selectHiddenColumns, selectVisibleColumns, useAppStore } from '@/ui/state/appStore';
import { useBoardSelection } from '@/ui/state/boardSelection';
import { subscribeCreateCommand } from '@/ui/state/createCommand';
import { hasFinePointer, TOUCH_TARGET_MIN, useDensity } from '@/ui/state/density';
import { carryLabels, useFoldFollowsSelection, useStageFolds } from '@/ui/state/stageView';
import { useDayChange } from '@/ui/state/useToday';
import { TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

import { DeleteBar } from './DeleteBar';
import { type LiftedCard, LiftedCardContext, MobilePage } from './MobilePage';
import { type MobileDropIntent, type MobileDropResult, useMobileDrag } from './useMobileDrag';
import { EDGE_PREVIEW_MAX, WeekEdge } from './WeekEdge';
import { WeekTitleButton } from './WeekTitleButton';

export interface MobileBoardProps {
  /** Creates in the cell (and compartment): `kind` a task (absent) or an appointment (r13-g12, G12-E2). */
  onAddItem: (week: IsoWeek, columnId: Id, slotId?: Id, kind?: KindChoice) => void;
  onSelect: (id: Id) => void;
}

/** Kopfzeile des Wochen-Pagers (Design-Runde 2 §6): 56 px, Pfeile als 44-px-Icon-Knöpfe. */
const HEAD_H = 56;
const ARROW_BUTTON = 44;
/** Head padding left and right. */
const HEAD_PAD = 8;
/**
 * "Aktuelle KW" next to the arrow towards the current week (r12s/p06): its place beside the arrow and the room it takes – the
 * week title keeps its centre and gets at most what is left (a long range across the turn of the year is cut short then).
 */
const CUE_INSET = HEAD_PAD + ARROW_BUTTON + 6;
// r13-g10 (R13-K5-D11): the pill with its arrow beside both lines is about 74 px wide (Inter 12 px)
const CUE_ROOM = 74 + 8;

/**
 * The title's width estimate: the advance table is Inter medium, the title is drawn in the regular face – about 4 % narrower
 * (R14-GF15-B3: „28.12.–3.1.27“ drawn 76.5 px, the medium table 80.9 px; with the medium width the stage with the year lost its
 * place at 360 px by 2 px).
 */
const REGULAR_OF_MEDIUM = 0.96;
const headWidth = (range: string): number => textWidth(range, 'medium', TYPE.chip) * REGULAR_OF_MEDIUM;

/**
 * The week's range in the head (r14-gf15 requirement 3): the first stage that stands whole in `room` px (TYPE.chip) – at 360 px
 * beside „Aktuelle KW“ „30.11.–6.12.“ instead of „30. Nov – 6. D…“, across the turn of a year „28.12.–3.1.27“.
 */
function headRange(week: IsoWeek, room: number, formRoom: number): string {
  // Sammelrunde Los 1.0.1: one form for every week at this width (R14-GF15-G2) – names where the widest named stage of an ordinary
  // week fits beside „Aktuelle KW“ (formRoom, the narrower of the two rooms, so the form stays while paging to and from the
  // current week), else numbers; across the turn of a year the year stays (R14-GF15-B3)
  return weekRangeOneForm(week, (range) => headWidth(range) <= room - 1, widestNamedStage(headWidth) <= formRoom - 1);
}
/** Erstes Zeichnen: nur die Seite, auf der die Spur ruht; die Nachbarn folgen unterbrechbar. */
const NO_PAGES: readonly number[] = [];
/**
 * Vorrat: so viele Seiten je Richtung bleiben um die Ruheseite montiert. Mit zwei liegt die übernächste Woche schon bereit,
 * wenn die Feder auf der nächsten ankommt – Auf- und Abbau einer Seite (je ≈ 30 ms im Dev-Build, Reanimated-Stile und
 * RNGH-Handler) laufen dann nie im Anschluss an das Blättern, sondern in Ruhe und getrennt voneinander.
 */
const PREFETCH = 2;
/** Nach so viel Ruhe montiert der Vorrat nach … */
const IDLE_MOUNT_MS = 400;
/** … und erst danach, in einem eigenen Durchgang, baut er ab, was weiter als PREFETCH entfernt liegt. */
const IDLE_PRUNE_MS = 1600;

/** Vorrat um die Ruheseite `s`: s − PREFETCH … s + PREFETCH. */
function near(s: number): number[] {
  const out: number[] = [];
  for (let i = s - PREFETCH; i <= s + PREFETCH; i++) out.push(i);
  return out;
}

/** Web: Wochenseite als data-mpage markieren (Tests und Messung finden so die Seite einer Woche, wie data-calpage im Kalender). */
function pageMark(week: IsoWeek): object {
  return Platform.OS === 'web' ? { dataSet: { mpage: week } } : {};
}

/**
 * Seiten, die montiert sein sollen (Indizes ab dem Ursprung): die Ruheseite mit beiden Nachbarn und der Weg bis zur Zielseite.
 * Die Nachbarn der Zielseite kommen erst, wenn die Feder dort ruht – so montiert während des Blätterns nichts.
 */
function pagerSpan(settled: number, target: number): number[] {
  const lo = Math.min(settled - 1, target);
  const hi = Math.max(settled + 1, target);
  const out: number[] = [];
  for (let i = lo; i <= hi; i++) out.push(i);
  return out;
}

/**
 * Ziel eines Wischs in Seiten (Index ab dem Ursprung): `start` = Seite beim Aufsetzen, `moved` = Wischweg in Seiten (positiv =
 * zur Folgewoche), `vx` = Wurf in px/s. Schneller Wurf blättert in seine Richtung – gegen den Wischweg zurück nur bis zur
 * Startseite; langsam blättert erst ein Weg über GESTURE.pagerFlipFraction.
 */
function swipeTarget(start: number, moved: number, vx: number, success: boolean): number {
  'worklet';
  if (!success) return start;
  if (Math.abs(vx) > GESTURE.pagerFlipVelocity) {
    const dir = vx < 0 ? 1 : -1;
    return dir * moved >= -0.05 ? start + dir : start;
  }
  if (Math.abs(moved) > GESTURE.pagerFlipFraction) return start + (moved > 0 ? 1 : -1);
  return start;
}

/** Vorschau-Striche einer Woche: Elemente flach in Spaltenreihenfolge, max. 12 (Plan §6.3 R21). */
function previewFor(grouped: Map<IsoWeek, Map<Id, Item[]>>, week: IsoWeek, columns: Column[]): CategoryColorKey[] {
  const byCol = grouped.get(week);
  if (!byCol) return [];
  const out: CategoryColorKey[] = [];
  for (const col of columns) {
    for (const _ of byCol.get(col.id) ?? []) {
      void _;
      out.push(col.colorKey);
      if (out.length >= EDGE_PREVIEW_MAX) return out;
    }
  }
  return out;
}

export function MobileBoard({ onAddItem: addItem, onSelect: selectItem }: MobileBoardProps) {
  useRenderProbe('MobileBoard');
  // r13-u12 (U12 requirement 2): in the mode „Auswählen“ a tap chooses (with a mouse in a narrow window also Strg/Cmd- or
  // Umschalt-click) instead of opening the details' route, and creating rests; any other tap lets the multiple choice go
  const onSelect = useCallback(
    (id: Id) => {
      const sel = useBoardSelection.getState();
      if (sel.mode || (hasFinePointer() && chooseAtPress())) {
        sel.toggle(id);
        return;
      }
      sel.clear();
      selectItem(id);
    },
    [selectItem],
  );
  const onAddItem = useCallback(
    (week: IsoWeek, columnId: Id, slotId?: Id, kind?: KindChoice) => {
      const sel = useBoardSelection.getState();
      if (sel.mode) return;
      sel.clear();
      addItem(week, columnId, slotId, kind);
    },
    [addItem],
  );
  const theme = useTheme();
  const density = useDensity();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Nachbesserung r14-gf7 (R14-GF7-G2): the „+“ stands 16 px beside the pages' scroll bar, as in the calendar (web with classic bars)
  const [barLane] = useState(scrollBarLane);
  // einzelne SharedValues statt des ganzen Drag-Objekts in Worklets (Mapper-Eingaben, siehe MobilePage)
  const { phase: phaseSv, viewportH, viewportW, deleteCell, scrollY: pageScrollY } = useDragShared();
  const items = useAppStore((s) => s.items);
  const itemsVersion = useAppStore((s) => s.itemsVersion);
  const columns = useAppStore(useShallow(selectVisibleColumns));
  const hiddenColumns = useAppStore(useShallow(selectHiddenColumns));
  const timeRanges = useAppStore((s) => s.timeRanges);
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const currentWeek = useAppStore((s) => s.currentWeek);
  const selectedId = useAppStore((s) => s.selectedItemId);
  const applyAction = useAppStore((s) => s.applyAction);
  const toggleHidden = useAppStore((s) => s.toggleHiddenColumn);
  // released over the „Löschen“ bar (r12s/p05): the same store action as Entf and the menu – toast „Element gelöscht“ with undo
  const deleteItem = useAppStore((s) => s.deleteItem);
  // Ursprung der Spur: Seite 0. Er bleibt, solange das Board lebt – jede Woche behält ihren Platz. r14-wo (Robin N224 question 10,
  // E5): the week a switch handed the phone's board before it was mounted (its first visit) is its first page; else the current week
  const [origin] = useState<IsoWeek>(() => arrivalWeek('board') ?? currentWeek);
  // Zielwoche (Kopf, aktive Seite, Kanten, FAB) – gilt sofort beim Tipp bzw. Loslassen
  const [week, setWeek] = useState<IsoWeek>(origin);
  // Woche, auf der die Spur ruht (nach der Feder): bestimmt das Fenster der montierten Seiten
  const [settled, setSettled] = useState<IsoWeek>(origin);
  // Index der Zielseite – Pfeile, Kanten und Wischen rechnen von hier weiter, auch während die Feder noch läuft
  const targetRef = useRef(0);
  // Gehobenes Element und seine Woche: die Quellseite bleibt montiert, das Kasterl zeigt den Platzhalter
  const [lifted, setLifted] = useState<{ week: IsoWeek; itemId: Id } | undefined>(undefined);
  // the floating pair (CreateFab) owns whether its choice is open: a press that opens it renders only the pair (r13-g12)
  const fabRef = useRef<CreateFabHandle>(null);
  const allGrouped = useMemo(() => groupItems(items, settings.hideDone), [items, settings.hideDone, itemsVersion]);
  // r13-u8 (R13-U8-B5): „Done“ of past project cells folded, „holen“ in the current week – the board's rules (foldDone, carryLabels)
  const foldOpened = useStageFolds((s) => s.opened);
  const folding = useMemo(() => foldDone(allGrouped, columns, currentWeek, foldOpened, settings.hideDone), [allGrouped, columns, currentWeek, foldOpened, settings.hideDone]);
  const grouped = folding.shown;
  // R14-GF15-B4: from the board's fixed first week (stageView carryLabels), not the loaded window
  const carries = useMemo(() => carryLabels(items, columns, currentWeek), [items, columns, currentWeek]);
  useFoldFollowsSelection();
  // Spur: Versatz der Feder (px, −Index × Seitenbreite in Ruhe) und des Fingers beim Wischen
  const trackX = useSharedValue(0);
  const swipeX = useSharedValue(0);
  // Seitenbreite = gemessene Pager-Breite: im Querformat ist der Pager um die Safe-Area (links/rechts) schmaler als das
  // Fenster. Bis zur ersten Messung die Fensterbreite abzüglich der Insets (so legt src/app/index.tsx den Rahmen an).
  const [pagerWidth, setPagerWidth] = useState(0);
  // R14-FO-G1: the list at most PHONE_PAGE_MAX_WIDTH wide (a wide low window, 1440 × 480: in the middle, as the settings)
  const pageW = Math.max(1, pagerWidth > 0 ? pagerWidth : Math.min(width - insets.left - insets.right, PHONE_PAGE_MAX_WIDTH));
  const pagerRef = useAnimatedRef<Animated.View>();
  const deleteBarRef = useAnimatedRef<Animated.View>();

  // Neue Seitenbreite (Drehen, erste Messung): die Spur steht sofort auf der Zielseite
  useLayoutEffect(() => {
    trackX.value = -targetRef.current * pageW;
  }, [pageW, trackX]);

  // Einklapp-Zustand persistent (Plan §6.3 „eingeklappt merkt sich den Zustand“)
  const collapsedIds = settings.collapsedColumnIds;
  const collapsed = useMemo(() => {
    const out: Record<string, boolean> = {};
    for (const id of collapsedIds) out[id] = true;
    return out;
  }, [collapsedIds]);
  const toggleCollapse = useCallback(
    (id: Id) => {
      const cur = useAppStore.getState().settings.collapsedColumnIds;
      void updateSettings({ collapsedColumnIds: cur.includes(id) ? cur.filter((c) => c !== id) : [...cur, id] });
    },
    [updateSettings],
  );
  // Einblenden („n ausgeblendet“); stabil, damit MobilePage memo hält. Ausblenden läuft über das Spalten-Menü (langer Druck).
  const toggleColumnHidden = useCallback((id: Id) => void toggleHidden(id), [toggleHidden]);

  /** Die Feder ruht auf Seite `idx`: das Fenster der montierten Seiten wandert nach – unterbrechbar, nach dem Blättern. */
  const settle = useCallback(
    (idx: number) => {
      if (idx !== targetRef.current) return; // schon überholt (weiter getippt oder gewischt)
      startTransition(() => setSettled(addWeeks(origin, idx)));
    },
    [origin],
  );

  /** Neue Zielwoche (sofort sichtbar: Kopf, aktive Seite); die Spur folgt über die Feder bzw. springt. */
  const setTarget = useCallback(
    (idx: number) => {
      if (idx === targetRef.current) return false;
      targetRef.current = idx;
      setWeek(addWeeks(origin, idx));
      haptics.tick();
      return true;
    },
    [origin],
  );

  /**
   * Blättern zu Seite `idx` (Pfeile, Kanten, „Aktuelle KW“, Tageswechsel). Mit Feder: eine laufende wird umgelenkt (Reanimated übernimmt ihre
   * Geschwindigkeit), so zählt jeder schnelle Tipp. Ohne Feder (weiter Sprung): Spur und Fenster stehen sofort dort.
   */
  const goPage = useCallback(
    (idx: number, animate: boolean) => {
      if (!setTarget(idx)) return;
      if (!animate) {
        setSettled(addWeeks(origin, idx));
        trackX.value = -idx * pageW;
        return;
      }
      trackX.value = withSpring(-idx * pageW, { ...SPRINGS.pager, velocity: 0 }, (finished) => {
        if (finished) scheduleOnRN(settle, idx);
      });
    },
    [setTarget, origin, trackX, pageW, settle],
  );

  /** Pfeile und Kanten: eine Woche weiter, gerechnet von der Zielwoche (nicht von der, die gerade noch zu sehen ist). */
  const flip = useCallback((dir: -1 | 1) => goPage(targetRef.current + dir, true), [goPage]);

  /** „Aktuelle KW“ / Sprung: bis zwei Wochen weit blättert die Spur animiert, alles andere springt direkt. */
  const goToWeek = useCallback(
    (target: IsoWeek) => {
      const idx = weeksBetween(origin, target);
      const delta = idx - targetRef.current;
      if (delta === 0) return;
      goPage(idx, Math.abs(delta) <= 2);
    },
    [origin, goPage],
  );
  const goToCurrentWeek = useCallback(() => goToWeek(useAppStore.getState().currentWeek), [goToWeek]);

  // r14-wo (Robin N224 question 10, E5; requirements 1 and 2): the phone's week in view is the week it shows (the target page, as
  // the arrows reckon); a switch that hands it another week shows that week at once – page, head and window in the commit of the
  // navigation, the track without a spring and without the tick of paging (the view is still hidden)
  const pageWRef = useRef(pageW);
  useLayoutEffect(() => {
    pageWRef.current = pageW;
  }, [pageW]);
  useEffect(
    () =>
      registerWeekView('board', {
        read: () => addWeeks(origin, targetRef.current),
        show: (target) => {
          const idx = weeksBetween(origin, target);
          if (idx === targetRef.current) return;
          targetRef.current = idx;
          setWeek(target);
          setSettled(target);
          trackX.value = -idx * pageWRef.current;
        },
      }),
    [origin, trackX],
  );

  // Mitternacht / Rückkehr in den Vordergrund: stand die Seite auf der alten aktuellen Woche, folgt sie der neuen
  useDayChange((prev, next) => {
    if (addWeeks(origin, targetRef.current) === prev.currentWeek) goToWeek(next.currentWeek);
  });

  /**
   * Drop: 'applied', wenn ein Patch angewendet wurde (applyAction ändert den Speicher synchron vor dem ersten await);
   * 'invalid', wenn der Speicher ihn abgelehnt hat (Toast „Nicht gespeichert: …“); sonst 'noop'.
   * Synchron ist der Speicherteil nur, solange keine ganze Operation (Undo, Redo, Löschen, Neuaufbau) in der Schreib-Kette
   * wartet (appStore runStaged); sonst kommt hier 'noop' an, der Ghost federt heim, und die Aktion läuft erst nach dieser
   * Operation (das Element springt dann ans Ziel oder sie wird dort abgelehnt).
   */
  const onDrop = useCallback(
    (intent: MobileDropIntent): MobileDropResult => {
      const state = useAppStore.getState();
      const item = state.items[intent.itemId];
      if (!item) return 'noop';
      // cell and compartment in ONE action as on the board (appStore.boardPlacement, r12s/p13): the sortKey against the FULL cell
      // (done items hidden count too), duplicates renumbered in the same action (I8), a weekday compartment's date; at the place it
      // came from: no patch, no undo entry, no toast. `index` counts in the target section (a compartment or the cards without one)
      // r13-g22: the compartments of the target CELL – a „Heute“ column has its compartment only in today's week (cellSourceOf)
      const slots = slotListOf(cellSourceOf(state.columns, intent.columnId, intent.week, state.today));
      const section = slots.length === 0 ? undefined : intent.slotId === '' ? slots.length : Math.max(0, slots.findIndex((s) => s.id === intent.slotId));
      const placed = boardPlacement(state.items, state.settings, state.columns, item.id, { week: intent.week, columnId: intent.columnId, ...(section === undefined ? {} : { section }), index: intent.index }, state);
      if (!placed) return 'noop';
      const version = state.itemsVersion;
      const toastSeq = state.toast?.seq;
      void applyAction(placed.label, placed.patches);
      const now = useAppStore.getState();
      if (now.itemsVersion !== version) return 'applied';
      // Speicher unverändert: ein neuer Toast ist die Ablehnung (I1–I8 verletzt), sonst war es ein No-op. Ghost und Lücke
      // kehren in beiden Fällen zur Quelle zurück; nur die Ablehnung meldet sich mit Warn-Haptik (Plan §5.6).
      return now.toast !== undefined && now.toast.seq !== toastSeq ? 'invalid' : 'noop';
    },
    [applyAction],
  );

  const rightIsNext = settings.weekEdgeDirection === 'rightIsNext';
  const drag = useMobileDrag({
    pagerRef,
    onDrop,
    onFlip: (side) => flip(rightIsNext ? side : (-side as -1 | 1)),
    onLift: (w, itemId) => setLifted({ week: w, itemId }),
    onRelease: () => setLifted(undefined),
    onTap: onSelect,
    deleteBarRef,
    onDeleteDrop: deleteItem,
  });
  // the „+“ gives way to the „Löschen“ bar while the phone's own drag runs (r12s/p05); single SharedValues in the worklet
  const dragOwner = drag.owner;
  const fabFade = useAnimatedStyle(() => {
    const target = dragOwner.value === 1 && deleteCell.value >= 0 ? 0 : 1;
    return { opacity: Platform.OS === 'web' ? target : withTiming(target, { duration: DELETE_ZONE_FADE_MS }) };
  });

  // Wischen ohne Element: Pager exklusiv zur vertikalen Liste. Während ein Kasterl gehoben ist oder landet, darf der Pager
  // nicht aktiv werden (er würde den aktiven Kasterl-Handler abbrechen und die Spur unter dem Ghost wegziehen). Ein bloßer
  // Druck auf ein Kasterl (pressing) sperrt nicht: waagrecht gewischt blättert der Pager, das Kasterl gibt auf.
  // Greift der Finger in eine laufende Feder (gerade getippt oder gewischt), hält sie an und der Finger übernimmt von dort.
  const pagerPan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-10, 10])
        .failOffsetY([-10, 10])
        .maxPointers(1)
        .onTouchesDown((_e, manager) => {
          'worklet';
          if (isDragBusy(phaseSv.value)) manager.fail();
        })
        .onTouchesMove((_e, manager) => {
          'worklet';
          if (isDragBusy(phaseSv.value)) manager.fail();
        })
        .onStart(() => {
          'worklet';
          // Zuweisung bricht eine laufende Feder ab (ihr Callback meldet finished = false: kein settle)
          trackX.value = trackX.value;
        })
        .onUpdate((e) => {
          'worklet';
          swipeX.value = e.translationX;
        })
        .onEnd((e, success) => {
          'worklet';
          // Startseite = nächste Seite zur Lage beim Aufsetzen; Wischweg in Seiten (positiv = zur Folgewoche)
          const start = Math.round(-trackX.value / pageW);
          const moved = -swipeX.value / pageW;
          const target = swipeTarget(start, moved, e.velocityX, success);
          // Fingerversatz in die Spur falten (optisch unverändert), dann mit dem Wurf (px/s, gekappt ±2000, Plan §5.5) federn
          trackX.value = trackX.value + swipeX.value;
          swipeX.value = 0;
          scheduleOnRN(setTarget, target);
          trackX.value = withSpring(-target * pageW, { ...SPRINGS.pager, velocity: clampVelocity(e.velocityX) }, (finished) => {
            'worklet';
            if (finished) scheduleOnRN(settle, target);
          });
        }),
    [phaseSv, trackX, swipeX, pageW, setTarget, settle],
  );

  const trackStyle = useAnimatedStyle(() => ({ transform: [{ translateX: trackX.value + swipeX.value }] }));

  // Montierte Seiten (Indizes ab dem Ursprung): die Ruheseite sofort, ihre Nachbarn, der Weg zur Zielseite und der Vorrat
  // unterbrechbar nach (beim Start erst nach dem ersten Zeichnen). Dazu die Quellseite eines laufenden Drags: sie bleibt montiert, damit ihr
  // aktiver Handler überlebt (Plan §6.3 „Quellseite bleibt montiert“). Jede Seite liegt fest bei Index × Seitenbreite.
  // Chronologisch, damit React bestehende Seiten nie umsortiert: Hängte die Liste eine Seite hinten an, die davor gehört,
  // verschöbe React ihren DOM-Knoten (appendChild). Der Browser hebt dabei die Pointer-Capture des Kasterls auf, RNGH Web wertet
  // lostpointercapture als Abbruch, und der Drop ginge verloren.
  const settledIdx = weeksBetween(origin, settled);
  const targetIdx = weeksBetween(origin, week);
  const wantedPages = useMemo(() => pagerSpan(settledIdx, targetIdx), [settledIdx, targetIdx]);
  const deferredPages = useDeferredValue<readonly number[]>(wantedPages, NO_PAGES);
  // Vorrat (PREFETCH): in Ruhe erst ergänzen, später abbauen – zwei getrennte, unterbrechbare Durchgänge; während eines
  // Drags nie (ein Auf- oder Abbau mitten im Ziehen kostete einen Frame unter dem Finger). Beim Start gleich der ganze Vorrat
  // (unterbrechbar nach dem ersten Zeichnen, jede Seite gestaffelt): so ist der Aufbau kurz nach dem Laden fertig und läuft
  // nicht in die ersten Bedienungen hinein.
  const [kept, setKept] = useState<readonly number[]>(() => near(0));
  const deferredKept = useDeferredValue(kept, NO_PAGES);
  const dragging = lifted !== undefined;
  const sourceIdx = lifted ? weeksBetween(origin, lifted.week) : undefined;
  const pagesToMount = useMemo(() => {
    const set = new Set<number>([settledIdx, ...deferredPages, ...deferredKept]);
    if (sourceIdx !== undefined) set.add(sourceIdx);
    return [...set].sort((a, b) => a - b);
  }, [settledIdx, deferredPages, deferredKept, sourceIdx]);
  // Ergänzen: nach etwas Ruhe die übernächsten Wochen der neuen Ruheseite (jede Seite baut gestaffelt auf)
  useEffect(() => {
    if (dragging) return;
    const s = settledIdx;
    const t = setTimeout(
      () =>
        startTransition(() =>
          setKept((k) => {
            const next = new Set([...k, ...near(s)]);
            return next.size === k.length ? k : [...next].sort((a, b) => a - b);
          }),
        ),
      IDLE_MOUNT_MS,
    );
    return () => clearTimeout(t);
  }, [settledIdx, dragging]);
  // Abbauen: später und für sich, was weiter als PREFETCH von der Ruheseite liegt
  useEffect(() => {
    if (dragging) return;
    const s = settledIdx;
    const t = setTimeout(
      () =>
        startTransition(() =>
          setKept((k) => {
            const close = k.filter((i) => Math.abs(i - s) <= PREFETCH);
            return close.length === k.length ? k : close;
          }),
        ),
      IDLE_PRUNE_MS,
    );
    return () => clearTimeout(t);
  }, [settledIdx, dragging]);
  const leftWeek = addWeeks(week, rightIsNext ? -1 : 1);
  const rightWeek = addWeeks(week, rightIsNext ? 1 : -1);
  const leftPreview = useMemo(() => previewFor(grouped, leftWeek, columns), [grouped, leftWeek, columns]);
  const rightPreview = useMemo(() => previewFor(grouped, rightWeek, columns), [grouped, rightWeek, columns]);
  // Platzhalter in der Lücke (Plan §7.4): das gehobene Kasterl, gezeichnet nur von den Lücken der aktiven Woche
  const liftedItem = lifted ? items[lifted.itemId] : undefined;
  const liftedCard = useMemo<LiftedCard | undefined>(() => {
    if (!liftedItem) return undefined;
    const col = columns.find((c) => c.id === liftedItem.columnId);
    return { week, item: liftedItem, colorKey: col?.colorKey ?? 'blue', columnName: col?.name };
  }, [liftedItem, columns, week]);

  const onPagerLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { width: w, height } = e.nativeEvent.layout;
      // r14-gf4 (requirement 4, as the board): a hidden or detached pager may report 0 × 0 – it keeps its last size
      if (w < 1 || height < 1) return;
      viewportH.value = height;
      viewportW.value = w;
      setPagerWidth(w);
    },
    [viewportH, viewportW],
  );

  // FAB (Plan §6.3): legt in der gezeigten Woche an. r14-al1 (E48, E49; Robin N215-8, N283 „weiter über das Plus unten im Eck zu
  // bleiben“): the one „+“ opens the sheet „Neu“ (CreateFab, NewSheet) – the column of the topmost section wholly in view offered
  // first (core/layout/newSheet topWholeSection; the active page's geometry and scroll, read at the press – no render), else the one
  // chosen last, else the first; a button creates in the shown week. Until r14-al1 (r13-g12, G12-E2) a pair with the column choice.
  const columnIds = columns.map((c) => c.id);
  const newSheet: NewSheetSource = {
    open: () => {
      const g = drag.geom.value;
      const top = g.week === week ? topWholeSection(g.tops, g.heights, pageScrollY.value, viewportH.value) : -1;
      return { week, columnId: newSheetColumn(columnIds, lastNewSheetColumn(), top >= 0 ? g.columnIds[top] : undefined) };
    },
    create: (kind, columnId, w) => onAddItem(w, columnId, undefined, kind),
  };
  // The keys N and Umschalt+N (r12c/p18 Anf. 3b; a keyboard at the phone or tablet in portrait): as a press on the „+“ – the sheet
  // „Neu“ opens (r14-al1; before, G12-E6, the pair's button of that kind); an open one closes
  useEffect(
    () =>
      subscribeCreateCommand('board', (_anchorId, kind = 'task') => {
        const fab = fabRef.current;
        // the bar of the multiple choice stands in the „+“'s place: creating rests
        if (!fab) return;
        fab.setChoice(fab.choice() ? null : kind);
      }),
    [],
  );
  // Seite verlässt den Fokus (Details, andere Ansicht): Menü zu, der Toast steht wieder am FAB
  useFocusEffect(
    useCallback(
      () => () => {
        setToastBottomInset(null);
        fabRef.current?.setChoice(null);
      },
      [],
    ),
  );

  const isCurrent = week === currentWeek;
  // "Aktuelle KW ‹/›" (r12s/p06): off the current week, beside the arrow that leads towards it; the side stays while it fades out
  // the header arrows are fixed (left = Vorwoche): weekEdgeDirection only flips the drag edges, not this side (P06-B1)
  const cueSide = pagerCueSide(week, currentWeek);
  // remembered from the last week off the current one (React's "state from the previous render" pattern, no extra commit)
  const [lastCueSide, setLastCueSide] = useState<'left' | 'right'>(cueSide ?? 'left');
  if (cueSide && cueSide !== lastCueSide) setLastCueSide(cueSide);
  const shownSide = cueSide ?? lastCueSide;
  const cueFade = useCueFade(!!cueSide);
  const cueStyle = useAnimatedStyle(() => ({ opacity: cueFade.value }));
  // the week title's room: between the arrows, beside „Aktuelle KW“ the part the pill leaves on both sides (the title keeps its centre)
  // (r14-kw, R14-NF-B3: under 360 px wide it keeps its least room and moves away from the pill)
  const cuePlace = phoneTitlePlace(pageW - 2 * (CUE_INSET + CUE_ROOM));
  const cueRoom = cuePlace.room;
  const titleRoom = cueSide ? cueRoom : pageW - 2 * (HEAD_PAD + ARROW_BUTTON);
  const towardsPast = compareWeeks(currentWeek, week) < 0;
  // keyboard (web): the button fades out under the focus once the pager is back – the focus goes to the arrow it stood beside
  // (P06-B3), not to <body>; lastCueSide is the side it showed on and stays while it fades out
  const prevArrowRef = useRef<View | null>(null);
  const nextArrowRef = useRef<View | null>(null);
  const cueFocusAfterHide = useCallback(
    () => ((lastCueSide === 'left' ? prevArrowRef : nextArrowRef).current as unknown as HTMLElement | null) ?? null,
    [lastCueSide],
  );

  return (
    <View style={[styles.wrap, { backgroundColor: theme.c.ground }]}>
      {/* Wochenkopf im Tisch-Ton (Design-Runde 6) */}
      <View style={[styles.head, { borderBottomColor: theme.c.border, backgroundColor: theme.c.ground }]}>
        <IconButton ref={prevArrowRef} onPress={() => flip(-1)} label="Vorwoche" theme={theme} size={ARROW_BUTTON}>
          {(c) => <ChevronLeft size={22} color={c} />}
        </IconButton>
        {/* r14-hw (E43): the title opens the calendar's window „Springen zu“; the picked week becomes the page (goToWeek) */}
        <WeekTitleButton
          theme={theme}
          week={week}
          label={weekLabel(week)}
          range={headRange(week, titleRoom, cueRoom)}
          current={isCurrent}
          chevron={weekTitleChevron(isCurrent, titleRoom)}
          touch={!hasFinePointer()}
          onPick={goToWeek}
          style={cueSide ? { maxWidth: cueRoom, ...(cuePlace.away > 0 ? { left: cueSide === 'left' ? cuePlace.away : -cuePlace.away } : null) } : null}
        />
        <IconButton ref={nextArrowRef} onPress={() => flip(1)} label="Folgewoche" theme={theme} size={ARROW_BUTTON}>
          {(c) => <ChevronRight size={22} color={c} />}
        </IconButton>
        <Animated.View style={[styles.cue, shownSide === 'left' ? { left: CUE_INSET } : { right: CUE_INSET }, cueStyle, !cueSide && styles.noHit]}>
          <CurrentWeekButton
            theme={theme}
            arrow={shownSide}
            onPress={goToCurrentWeek}
            interactive={!!cueSide}
            touch
            accessibilityLabel={`Aktuelle ${weekLabel(currentWeek)}, ${towardsPast ? 'zurück' : 'vor'}`}
            focusAfterHide={cueFocusAfterHide}
          />
        </Animated.View>
      </View>
      <GestureDetector gesture={pagerPan} touchAction="pan-y">
        <Animated.View ref={pagerRef} style={styles.pager} onLayout={onPagerLayout}>
          {/* Kontext statt Prop: beim Lift zeichnen nur die Lücken neu, die Abschnitte bleiben memo */}
          <LiftedCardContext.Provider value={liftedCard}>
            <Animated.View style={[styles.track, { width: pageW }, trackStyle]}>
              {pagesToMount.map((idx) => {
                const w = addWeeks(origin, idx);
                return (
                  // nur die Zielwoche ist für Bedienhilfen da (wie die Seiten des Kalenders); der Vorrat liegt außerhalb des Bildes
                  <View key={w} {...pageMark(w)} aria-hidden={w !== week} style={[styles.pageSlot, { width: pageW, left: idx * pageW }]}>
                    <MobilePage
                      week={w}
                      width={pageW}
                      active={w === week}
                      columns={columns}
                      grouped={grouped}
                      timeRanges={timeRanges}
                      theme={theme}
                      density={density}
                      collapsed={collapsed}
                      onToggleCollapse={toggleCollapse}
                      onSelect={onSelect}
                      drag={drag}
                      hiddenColumns={hiddenColumns}
                      onShowColumn={toggleColumnHidden}
                      selectedId={selectedId}
                      placeholderId={lifted && lifted.week === w ? lifted.itemId : undefined}
                      carries={w === currentWeek ? carries : undefined}
                      folds={folding.folds.get(w)}
                    />
                  </View>
                );
              })}
            </Animated.View>
          </LiftedCardContext.Provider>
          <WeekEdge side="left" label={weekLabel(leftWeek)} theme={theme} preview={leftPreview} owner={drag.owner} />
          <WeekEdge side="right" label={weekLabel(rightWeek)} theme={theme} preview={rightPreview} owner={drag.owner} />
        </Animated.View>
      </GestureDetector>
      {/* the bar takes no pointer (DeleteBar): under the scrim of an open choice as before, invisible at rest */}
      <DeleteBar theme={theme} owner={drag.owner} barRef={deleteBarRef} bottom={fabBottom(insets.bottom)} height={FAB_SIZE} />
      {/* r13-u12: the bar of the multiple choice at the place of the „+“ (its own child) */}
      <BoardBottom theme={theme} insetBottom={insets.bottom} fab={<CreateFab ref={fabRef} theme={theme} columns={columns} sheet={newSheet} insetBottom={insets.bottom} barRight={barLane} fadeStyle={fabFade} />} />
    </View>
  );
}

const styles = StyleSheet.create({
  // R14-FO-G1: head, list and „+“ in one column of at most PHONE_PAGE_MAX_WIDTH, in the middle of a wider window
  wrap: { flex: 1, width: '100%', maxWidth: PHONE_PAGE_MAX_WIDTH, alignSelf: 'center' },
  head: { height: HEAD_H, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: HEAD_PAD, borderBottomWidth: 1 },
  cue: { position: 'absolute', top: (HEAD_H - TOUCH_TARGET_MIN) / 2, height: TOUCH_TARGET_MIN, justifyContent: 'center' },
  noHit: { pointerEvents: 'none' },
  pager: { flex: 1, overflow: 'hidden' },
  track: { flex: 1 },
  pageSlot: { position: 'absolute', top: 0, bottom: 0 },
});

export type { Column, Item };
