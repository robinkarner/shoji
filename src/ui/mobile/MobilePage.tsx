// Eine Wochenseite am Handy: Abschnitte je Spalte untereinander, Kasterl in voller Breite.
// Die Seite baut ihre Ruhe-Geometrie selbst – buildPageGeom (Kern, mobileGeometry.ts) aus den Daten (Spalten, Listen,
// Einklappen) und den gemessenen Höhen (Abschnitte und Kasterl je Id) – und meldet sie beim Aktivwerden mit Scroll-Offset
// und Inhaltshöhe an den Controller. Die Lagen werden aufsummiert statt einzeln gemeldet: im Web feuert onLayout nur bei
// Größenänderung (ResizeObserver), ein nur verschobener Abschnitt oder ein umsortiertes Kasterl meldete sonst nie seine
// neue Lage.
// Mapper (useAnimatedStyle/useAnimatedReaction) lesen einzelne SharedValues, nie das ganze Drag-Objekt `d`: Reanimated
// nähme jede seiner ~40 SharedValues als Eingabe, und jeder Abschnitt, jede Kappe und jede Lücke liefe in jedem Drag-Frame.
// Die Baumform ist unabhängig von `active` (kein Remount beim Blättern – der aktive Drag-Handler bleibt montiert).
// Section titles (round 11, D10): a tap folds in/out; a long press opens the column menu (rename, hide with undo, manage
// columns – since r12s/p06 it no longer adds a column) instead of hiding silently. Renaming edits the name in the head of the
// active page (useColumnEdit), as on the board.
// Optik (Design-Runde 2 §6): Seite auf dem Tisch (ground), jeder Abschnitt ein Lane-Panel (lane, 1-px-Rahmen, 3-px-Farbkante).
// Lücke beim Ziehen (Plan §6.3, §5.5): Kasterl, Abschnitte und der Platzhalter in der Lücke federn nur per Transform; der
// Abschnittshintergrund wächst über drei Teile (Kappe oben, Körper per scaleY, Kappe unten per translateY), damit das
// React-Layout während des Drags in Ruhe bleibt. Der Platzhalter ist das gehobene Kasterl im Zustand §7.4 „placeholder“
// (gestrichelter neutraler Rahmen, 40 %, ohne Füllung) wie am Board; er kommt über LiftedCardContext (MobileBoard).
// r12s/p13 (Robin N038 point 6, requirement 5 „Handy-Board ebenso“): a column with compartments is one panel with a frame per
// compartment (its name small on its side) and its cards without one below; each is a section of the page geometry
// (pageSections) – the phone's hit test, gap and landing work on them unchanged (SubSection). r12fs/fs2 (Robin N056 point 7,
// V289a/b): a frame is a quiet hollow like on the board (slotFill, no visible edge, RADIUS.card) and has no „+“; the dashed
// area of an empty „Allgemein“ stays the phone's „+ Element“ of the column (creates without a compartment; since r13-g12 two areas).
// r13-u8 (requirements 6 and 7 „auch am Handy“, R13-U8-B5): a project shows the board's quiet line „2 offen aus KW 43 · holen“ in
// the current week between its head and its first stage (CarryLine; its height is part of the first section's list offset), and
// in a past week its last stage folded – a narrow row „✓ Done · 5“ whose tap opens it for the session (openStageFold); its done
// tasks are not laid out (MobileBoard foldDone). At the touch both are 44 px tall (their faces are buttons, the web has no hit slop).
// r13-g12 (Robin V410 „Zwei Knöpfe“, G12-E3, E4): two ways to create everywhere on the page – the head carries the symbols Plus
// („Aufgabe anlegen“) and CalendarPlus („Termin anlegen“), 44 px each, in the board's order; an empty section and an empty
// „Allgemein“ show two dashed areas side by side, „+ Aufgabe“ and „+ Termin“ with their text (AddPair), as tall as before.
// r14-al1 (E49; Robin N215-8, N283 „weiter über das Plus unten im Eck zu bleiben“): one way to create – the one „+“ in the corner and
// its sheet „Neu“ (MobileBoard, CreateFab); the head has no create buttons, an empty list is one quiet area (EmptyArea) without a
// press, a tap on a section's free space chooses nothing.
// r13-g22 (G22-E2; Robin V390, V414 „Nur in der aktuellen Woche sichtbar“): a page reads each column as the cell of its week – a
// „Heute“ column carries `today` (withTodayView) and shows „Heute · Mi 4.“ (marked as today's day) above „Allgemein“ only on the
// page of today's week; on every other page it is a column without compartments. An open task of an earlier day in „Heute“ says
// „seit Mo“ as on the board (todaySince → MobileCard `since`), the gap's placeholder too.

import { ChevronDown, ChevronRight, EyeOff } from 'lucide-react-native';
import { createContext, memo, type ReactNode, startTransition, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type GestureResponderEvent, type LayoutChangeEvent, Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';
import { Gesture, type NativeGesture } from 'react-native-gesture-handler';
import Animated, { type SharedValue, useAnimatedReaction, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { shownDone } from '@/core/domain/doneFilter';
import { cellSlotSource, droppedItem, effectiveSlotId, type SlotColumn, slotDateIn, slotFrameLabel, slotListOf, slotModeOf, todayFrameLabel, todaySince, withTodayView } from '@/core/domain/slots';
import { stageFoldLabel } from '@/core/domain/stages';
import type { CategoryColorKey, Column, ColumnSlot, Id, IsoDate, IsoWeek, Item, TimeRange, Weekday } from '@/core/domain/types';
import { fabScrollReserve } from '@/core/layout/addReveal';
import { ADD_FIELD_HIT, CARRY_LINE_H, foldHeight } from '@/core/layout/cellColumns';
import type { Density } from '@/core/layout/density';
import { reflowGapTop, reflowSectionGrowth, reflowSectionShift, type ReflowSpec, releasedGrowth, releasedShift } from '@/core/layout/listReflow';
import { buildPageGeom, foldListHeight, MOBILE_PAGE, MOBILE_SLOT, type PageExtras, type PageGeom, type PageSection, pageSections, sectionKey, SLOT_EMPTY_LIST_H } from '@/core/layout/mobileGeometry';
import { MENU_HOLD_MS } from '@/core/physics/springs';
import { useMountProbe, useRenderProbe } from '@/dev/renderProbe';
import { haptics } from '@/platform/haptics';
import { NativeScrollWrap } from '@/ui/board/Board';
import { SLOT_NAME_ACROSS_LEFT } from '@/ui/board/WeekRow';
import { CardView } from '@/ui/board/CardView';
import { AnimatedText, Text, TextInput } from '@/ui/common/AppText';
import { SCROLL_AREA } from '@/ui/common/scrollArea';
import { labelWidth } from '@/ui/common/measureText';
import { NO_OUTLINE } from '@/ui/common/platformProps';
import { isDragBusy, useDragShared } from '@/ui/drag/DragContext';
import { useAppStore } from '@/ui/state/appStore';
import { useColumnEdit, useColumnMenu } from '@/ui/state/itemUi';
import { openStageFold } from '@/ui/state/stageView';
import { FONT, LINE, RADIUS, TRACKING, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { swallowClickAfterLongPress } from './ghostClick';
import { MOBILE_CARD_MIN_H, MobileCard } from './MobileCard';
import { CARD_GAP, EMPTY_LIST_H, type MobileDragController, REFLOW_REBASE, REFLOW_SNAP, reflowTo, SECTION_HEADER_H } from './useMobileDrag';

/** Das gehobene Kasterl für den Platzhalter in der Lücke; nur die Lücken der aktiven Woche (`week`) zeichnen es. */
export interface LiftedCard {
  week: IsoWeek;
  item: Item;
  colorKey: CategoryColorKey;
  columnName?: string;
}

export const LiftedCardContext = createContext<LiftedCard | undefined>(undefined);

export interface MobilePageProps {
  week: IsoWeek;
  width: number;
  active: boolean;
  columns: Column[];
  hiddenColumns: Column[];
  grouped: Map<IsoWeek, Map<Id, Item[]>>;
  timeRanges: readonly TimeRange[];
  theme: Theme;
  density: Density;
  collapsed: Record<string, boolean>;
  onToggleCollapse: (id: Id) => void;
  onShowColumn: (id: Id) => void;
  onSelect: (id: Id) => void;
  drag: MobileDragController;
  /** Ausgewähltes Element (Ring nach §7.4). */
  selectedId?: Id;
  /** Gehobenes Element dieser Seite: das Quell-Kasterl zeigt den Platzhalter, solange es kein Ziel bzw. noch keinen Lücken-Platzhalter gibt. */
  placeholderId?: Id;
  /** r13-u8 (R13-U8-B5), only the current week's page: per project column the line „2 offen aus KW 43“ of „holen“. */
  carries?: Readonly<Record<Id, string>>;
  /** r13-u8 (R13-U8-B5), only a past week's page: per project column the done tasks its folded „Done“ holds. */
  folds?: Readonly<Record<Id, number>>;
}

/** Innenabstand oben und Abstand zwischen den Abschnitten im Scroll-Inhalt (buildPageGeom summiert mit denselben Werten auf). */
const CONTENT_PAD_TOP = MOBILE_PAGE.padTop;
const SECTION_GAP = MOBILE_PAGE.sectionGap;
/** Farbkante links am Lane-Panel. */
const SECTION_EDGE_WIDTH = 3;
/** Ecken des Lane-Panels; Kappen sind 1 px höher, damit sie den Körper ohne Naht überlappen. */
const CAP_R = RADIUS.card;
const CAP_H = CAP_R + 1;
/** Spalten-Menü nach langem Druck: so weit unter dem Finger, dass er es nicht verdeckt. */
const MENU_BELOW_FINGER = 28;
/** Room above and below a compartment's name on its side (as on the board). */
const SLOT_LABEL_PAD_M = 4;

/** A compartment's name box (its name in TYPE.eyebrow + 2, today's semibold + 4 – as on the board). */
function slotNameWidth(label: string, today: boolean): number {
  return labelWidth(label, TYPE.eyebrow) + (today ? 4 : 2);
}

/** r13-g22: a column of a page – a „Heute“ column with the view field `today` (withTodayView; never stored). */
type PageColumn = Column & Pick<SlotColumn, 'today'>;

/** r13-g22: the page's columns, a „Heute“ column with `today` (the same list when there is none). */
function pageColumnsOf(columns: Column[], today: IsoDate): PageColumn[] {
  return columns.some((c) => c.slotMode === 'today') ? columns.map((c) => withTodayView<PageColumn>(c, today)) : columns;
}

/**
 * A compartment's frame name on the page of `week` and whether it is marked as today's (as on the board, WeekRow): „Heute · Mi 4.“
 * in „Heute“ (r13-g22, always today's), in „Wochentage“ the day with its date, else its own name.
 */
function frameNameOf(slot: ColumnSlot, column: PageColumn, week: IsoWeek, today: IsoDate): { label: string; today: boolean } {
  const mode = slotModeOf(column);
  if (mode === 'today') return { label: todayFrameLabel(column.today), today: true };
  return { label: slotFrameLabel(slot, mode, week), today: slotDateIn(slot, mode, week) === today };
}

/** „seit Mo“ of a card on the phone (r13-g22, G22-E2 as G21-E2): only in „Heute“ of today's week; undefined everywhere else. */
function sinceOf(item: Item, column: PageColumn): Weekday | undefined {
  return column.slotMode === 'today' ? todaySince(item, column.today) : undefined;
}

/**
 * r13-u9 (R13-U9A-B5): the least list height of a compartment with cards – its frame (list + inset above and below) as tall as the
 * name on its side plus SLOT_LABEL_PAD_M above and below, as on the board (slotMinHeights). The page geometry carries it
 * (PageGeom.floors), so the gap model knows it.
 */
function slotListFloor(nameW: number): number {
  return Math.max(0, nameW + 2 * SLOT_LABEL_PAD_M - 2 * MOBILE_SLOT.inset);
}

/**
 * r13-u9: the cards a compartment section shows now – its own at rest; while a drag on the active page has a target, less the
 * lifted one when it leaves this section and plus it when this section is the target (0 = a narrow row with its name across).
 */
function cardsNow(count: number, index: number, r: ReflowSpec, active: number, phase: number): number {
  'worklet';
  if (active !== 1 || !isDragBusy(phase) || r.dstSection < 0) return count;
  return count - (r.srcSection === index ? 1 : 0) + (r.dstSection === index ? 1 : 0);
}
/** Panel padding below its last list (1 px frame + 8) – with compartments it belongs to the section of the cards without one. */
const PANEL_PAD_BOTTOM = 1 + 8;
/** Web mark of a compartment frame on the phone (r12s/p13): `data-mslotframe="<week>/<column id>/<compartment id>"`; today's day `data-slottoday` (r13-u7). */
const mobileSlotMark = (week: IsoWeek, columnId: Id, slotId: Id, today: boolean): object =>
  Platform.OS === 'web' ? { dataSet: today ? { mslotframe: `${week}/${columnId}/${slotId}`, slottoday: '1' } : { mslotframe: `${week}/${columnId}/${slotId}` } } : {};

type PressState = PressableStateCallbackType & { hovered?: boolean };

/** Web mark of an empty list's quiet area (r14-al1; until then `data-emptyadds` on the two create areas). */
const EMPTY_MARK = (Platform.OS === 'web' ? { dataSet: { emptysection: '1' } } : {}) as object;

/**
 * An empty list (r14-al1, E49; Robin N215-8 „Du hast in einem leeren Zustand, hast du Aufgabe, Termin und dann in der Ecke nochmal
 * plus Aufgabe, Termin“, N283 „weiter über das Plus unten im Eck zu bleiben“): one quiet area as tall as before (EMPTY_LIST_H, V101 –
 * the gap's model counts on it), nothing in it and no press – creating is the one „+“ in the corner. Until r14-al1 the two areas
 * „+ Aufgabe“ and „+ Termin“ (r13-g12, G12-E4). Nachbesserung r14-al1 (R14-AL1-G6; G4 „kein Rahmen im Rahmen“, E49 „ruhige
 * Fläche“): filled like an empty stage (slotFill, no edge) – the dashed edge was a frame in the section's frame and the sign of
 * „drop here“ or „tap here“, though a tap does nothing.
 */
function EmptyArea({ theme }: { theme: Theme }) {
  return <View style={[styles.empty, { backgroundColor: theme.c.slotFill }]} {...EMPTY_MARK} />;
}

const NO_ITEMS: Item[] = [];
const NO_EXTRAS: PageExtras = {};

interface PageData {
  columns: PageColumn[];
  byCol: Map<Id, Item[]> | undefined;
  collapsed: Record<string, boolean>;
  extras: PageExtras;
}

/** Akzent-Wash: Ziel-Abschnitt eines laufenden (oder landenden) Drags auf der aktiven Seite; bloßes Drücken zählt nicht. */
function washed(pageActive: number, hover: number, index: number, phase: number): boolean {
  'worklet';
  return pageActive === 1 && hover === index && isDragBusy(phase);
}

/** Reflow-Modus einer View: auf inaktiven Seiten immer sofort (dort gilt keine Lücke), sonst wie der Controller vorgibt. */
function viewMode(pageActive: number, snap: number): number {
  'worklet';
  return pageActive !== 1 ? REFLOW_SNAP : snap;
}

interface GapSlotProps {
  week: IsoWeek;
  sectionIndex: number;
  /** The section's column and compartment (`null` = none: a plain column or the cards below the compartments). */
  column: PageColumn;
  slotTarget: Id | null;
  theme: Theme;
  density: Density;
  timeRanges: readonly TimeRange[];
  drag: MobileDragController;
  pageActive: SharedValue<number>;
  slotReady: SharedValue<number>;
}

/**
 * Platzhalter in der Lücke (Plan §7.4 placeholder, wie am Board): das gehobene Kasterl gestrichelt mit neutralem Rahmen,
 * 40 %, ohne Füllung – zeigt, wo es landet. Den Inhalt liefert LiftedCardContext (der React-Commit des Lifts); sobald er
 * montiert ist, meldet `slotReady` das der Seite und das Quell-Kasterl tritt zurück. Bis dahin vertritt es sich an der
 * Quelle selbst (MobileCard), damit es zwischen Lift und Commit nicht verschwindet. Sichtbar nur, solange der Abschnitt
 * auch das Ziel ist (`hoverSection`): gibt die Seite ihr Kasterl beim Drop an eine andere Woche ab, schließt sich die
 * Quelle ohne Platzhalter (closeSourceSpec).
 * r12s/p13 P13-B6: it draws the card as it will stand in THIS section (droppedItem – in a weekday compartment an undated card
 * already shows its date line, below the compartments a card can lose its date) at the section's width, in its natural height,
 * and reports that height: the gap there takes it (useMobileDrag gapHeights). So the gap is exactly the card that lands, and
 * after the commit nothing grows or shrinks (before, the frame grew by the new date line in one frame).
 * r13-g22: the cell of the page's week (cellSlotSource; „Heute“ gives today's date); sorting within „Heute“ changes no date, as the
 * drop (appStore boardPlacement) – the card lands as it stands, with its „seit Mo“.
 */
function GapSlot({ week, sectionIndex, column, slotTarget, theme, density, timeRanges, drag, pageActive, slotReady }: GapSlotProps) {
  // rendert beim Lift als Verbraucher von LiftedCardContext mit (Platzhalter-Inhalt): gehört in „Renders Lift“
  useRenderProbe('GapSlot');
  useMountProbe('GapSlot');
  const { phase } = useDragShared();
  const lifted = useContext(LiftedCardContext);
  const card = lifted !== undefined && lifted.week === week ? lifted : undefined;
  // the column with its kind (a project's last stage draws the card done, as the drop will make it; the drawing needs only
  // „done or not“, so the card's own stamp stands in for the time of the drop)
  const landed = useMemo(() => {
    if (!card) return undefined;
    const source = cellSlotSource(column, week);
    const sorting = slotTarget !== null && column.slotMode === 'today' && card.item.week === week && card.item.columnId === column.id && effectiveSlotId(card.item, source) === slotTarget;
    return sorting ? card.item : droppedItem(card.item, week, column.id, source, slotTarget, card.item.updatedAt);
  }, [card, week, column, slotTarget]);
  const since = landed ? sinceOf(landed, column) : undefined;
  const landedId = landed?.id;
  const { reportGapHeight } = drag;
  const onCardLayout = useCallback(
    (e: LayoutChangeEvent) => {
      if (landedId !== undefined) reportGapHeight(landedId, week, sectionIndex, e.nativeEvent.layout.height);
    },
    [landedId, reportGapHeight, week, sectionIndex],
  );
  useLayoutEffect(() => {
    if (!card) return;
    slotReady.value = 1;
    return () => {
      slotReady.value = 0;
    };
  }, [card, slotReady]);
  // nur SharedValues in die Worklets nehmen – das Controller-Objekt selbst ist nicht kopierbar
  const { reflow, reflowSnap, geom, hoverSection } = drag;
  const y = useSharedValue(0);
  // Umbasier-Versatz (reflowTo); hier bleibt er 0, da die Lücke nach dem Commit zu ist – gezeichnet wird trotzdem y + yBase
  const yBase = useSharedValue(0);
  const shown = useSharedValue(0);
  const axes = useSharedValue(0);
  useAnimatedReaction(
    () => {
      const s = reflow.value;
      if (pageActive.value !== 1 || s.dstSection !== sectionIndex || hoverSection.value !== sectionIndex || !isDragBusy(phase.value)) return -1;
      const g = geom.value;
      if (sectionIndex >= g.cardHs.length) return -1;
      return reflowGapTop(g.cardHs[sectionIndex], g.cardCounts[sectionIndex], s.srcSection === sectionIndex ? s.srcIndex : -1, s.dstIndex, s.spacing);
    },
    (top, prev) => {
      if (top < 0) {
        shown.value = 0;
        return;
      }
      // eben erst sichtbar: an Ort und Stelle erscheinen, nicht aus einer alten Lage herfedern. Nach dem Commit ist die
      // Lücke zu (top < 0), ein Umbasieren gibt es hier nicht.
      const fresh = prev === null || prev < 0;
      shown.value = 1;
      reflowTo(y, yBase, top, fresh ? null : prev, reflowSnap.value, axes);
    },
    [sectionIndex],
  );
  // the height is the card's own (it changes only with the lift's React commit, never per frame); the gap counts the same height
  const move = useAnimatedStyle(() => ({ opacity: shown.value, transform: [{ translateY: y.value + yBase.value }] }));
  return (
    <Animated.View aria-hidden style={[styles.gapSlot, move]}>
      {card && landed ? (
        // as the card's own view (MobileCard: least height, the card filling it), so the measured height is the landed card's
        <View onLayout={onCardLayout} style={styles.gapCard}>
          <CardView
            item={landed}
            since={since}
            colorKey={card.colorKey}
            columnName={card.columnName}
            timeRanges={timeRanges}
            theme={theme}
            density={density}
            placeholder
          />
        </View>
      ) : null}
    </Animated.View>
  );
}

/** Was unter den Abschnitten liegt („n ausgeblendet“), rückt mit dem Gesamtwachstum der Lücke mit. */
function TrailingShift({ count, drag, pageActive, children }: { count: number; drag: MobileDragController; pageActive: SharedValue<number>; children: ReactNode }) {
  const { reflow, reflowSnap } = drag;
  const shift = useSharedValue(0);
  const shiftBase = useSharedValue(0);
  const axes = useSharedValue(0);
  useAnimatedReaction(
    () => (pageActive.value === 1 ? reflowSectionShift(count, reflow.value) : 0),
    // r13-k2: a commit's rebase lets the holds go (ReflowSpec.released) – this view's part of them
    (t, prev) => reflowTo(shift, shiftBase, t, prev, viewMode(pageActive.value, reflowSnap.value), axes, releasedShift(count, reflow.value)),
    [count],
  );
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: shift.value + shiftBase.value }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

/**
 * Spaltenname im Abschnittskopf bearbeiten (Spalten-Menü „Umbenennen“): gleiche Schrift wie der Titel, markiert – Tippen
 * ersetzt ihn. Fertig/Enter oder Tipp daneben speichert (leer bleibt beim alten Namen), Esc verwirft; danach steht wieder
 * der Titel da. Fokus im Effekt (nicht im Layout-Effekt): das Menü-Modal gibt beim Schließen in seinem Effekt-Abbau den Fokus
 * zurück, das liefe sonst danach und nähme dem Feld den Fokus gleich wieder.
 */
function SectionNameInput({ column, theme }: { column: Column; theme: Theme }) {
  const [text, setText] = useState(column.name);
  const textRef = useRef(column.name);
  const done = useRef(false);
  const ref = useRef<TextInput>(null);
  const columnId = column.id;
  const finish = useCallback(
    (keep: boolean) => {
      if (done.current) return;
      done.current = true;
      if (keep) {
        const name = textRef.current.replace(/\s+/g, ' ').trim();
        const s = useAppStore.getState();
        const cur = s.columns.find((c) => c.id === columnId);
        if (cur && name && name !== cur.name) {
          void s.putColumn({ ...cur, name, updatedAt: Date.now() });
          s.showToast(`Spalte umbenannt: ${name}`);
        }
      }
      if (useColumnEdit.getState().editingId === columnId) useColumnEdit.getState().stop();
    },
    [columnId],
  );
  useEffect(() => {
    ref.current?.focus();
    if (Platform.OS === 'web') (ref.current as unknown as HTMLInputElement | null)?.select?.();
    // Abbau mitten in der Bearbeitung (Blättern, Ansichtswechsel): das Getippte bleibt
    return () => finish(true);
  }, [finish]);
  return (
    <TextInput
      ref={ref}
      value={text}
      maxLength={40}
      onChangeText={(v) => {
        textRef.current = v;
        setText(v);
      }}
      onBlur={() => finish(true)}
      onSubmitEditing={() => finish(true)}
      onKeyPress={(e) => {
        if (e.nativeEvent.key === 'Escape') finish(false);
      }}
      selectTextOnFocus
      returnKeyType="done"
      enterKeyHint="done"
      accessibilityLabel={`Spalte ${column.name} umbenennen`}
      selectionColor={theme.c.accentLine}
      style={[styles.sectionTitle, styles.nameInput, NO_OUTLINE, { fontFamily: FONT.display, color: theme.c.ink, borderBottomColor: theme.c.accent }]}
    />
  );
}

interface SectionProps {
  week: IsoWeek;
  column: PageColumn;
  list: Item[];
  /** Index of the column's (first) section in the page geometry. */
  sectionIndex: number;
  /**
   * r12s/p13: the sections of a column with compartments (unfolded) – one per compartment, then the cards without one
   * (pageSections); absent for a column without (or folded): the column is one section.
   */
  subs?: PageSection<Item>[];
  theme: Theme;
  density: Density;
  timeRanges: readonly TimeRange[];
  collapsed: boolean;
  /** Name wird gerade im Kopf bearbeitet (nur auf der aktiven Seite). */
  editing: boolean;
  onToggleCollapse: (id: Id) => void;
  onSelect: (id: Id) => void;
  drag: MobileDragController;
  pageActive: SharedValue<number>;
  /** 1 = der Platzhalter der Lücke ist montiert (GapSlot); bis dahin vertritt sich das Quell-Kasterl selbst. */
  slotReady: SharedValue<number>;
  pageNative: NativeGesture;
  reportSection: (key: string, h: number) => void;
  reportCardHeight: (id: Id, h: number) => void;
  selectedId?: Id;
  placeholderId?: Id;
  /** r13-u8 (R13-U8-B5): a project in the current week – the text of its line „holen“ (above its first stage). */
  carry?: string;
  /** r13-u8: height of the line „holen“ and of a folded „Done“ (44 at the touch, else 22 and 20). */
  carryH: number;
  foldRowH: number;
}

function SectionImpl({
  week,
  column,
  list,
  sectionIndex,
  subs,
  theme,
  density,
  timeRanges,
  collapsed,
  editing,
  onToggleCollapse,
  onSelect,
  drag,
  pageActive,
  slotReady,
  pageNative,
  reportSection,
  reportCardHeight,
  selectedId,
  placeholderId,
  carry,
  carryH,
  foldRowH,
}: SectionProps) {
  useRenderProbe('Section');
  const { phase } = useDragShared();
  const empty = !collapsed && list.length === 0 && subs === undefined;
  // Abschnitt, Kappe oben, Körper, Kappe unten; dazu das „+“-Feld einer leeren Liste
  useMountProbe('Section', empty ? 5 : 4);
  const { hoverSection, reflow, reflowSnap } = drag;
  // r12s/p13: the sections of this panel (one without compartments) and the one of its cards without a compartment
  const count = subs === undefined ? 1 : subs.length;
  const freeIndex = sectionIndex + count - 1;
  const restH = useSharedValue(0);
  // gezeichnet wird je Achse Feder + Umbasier-Versatz (reflowTo): shift + shiftBase, grow + growBase
  const shift = useSharedValue(0);
  const shiftBase = useSharedValue(0);
  const grow = useSharedValue(0);
  const growBase = useSharedValue(0);
  const axes = useSharedValue(0);
  useAnimatedReaction(
    () => (pageActive.value === 1 ? reflowSectionShift(sectionIndex, reflow.value) : 0),
    (t, prev) => reflowTo(shift, shiftBase, t, prev, viewMode(pageActive.value, reflowSnap.value), axes, releasedShift(sectionIndex, reflow.value)),
    [sectionIndex],
  );
  useAnimatedReaction(
    () => {
      if (pageActive.value !== 1) return 0;
      // the panel grows by what all its sections grow (with compartments: each frame and the cards without one)
      let g = 0;
      for (let k = 0; k < count; k++) g += reflowSectionGrowth(sectionIndex + k, reflow.value);
      return g;
    },
    (t, prev) => {
      const how = viewMode(pageActive.value, reflowSnap.value);
      // r13-k2: the panel's part of the holds a commit's rebase lets go (the new layout carries the growth without them)
      let released = 0;
      for (let k = 0; k < count; k++) released += releasedGrowth(sectionIndex + k, reflow.value);
      // Commit: das Panel hat im neuen Layout schon die Höhe mit Lücke, onLayout meldet sie aber erst danach. Die Ruhehöhe
      // des Körpers (Basis von scaleY) gleich mitziehen, sonst stauchte die umbasierte Feder ihn bis zur Meldung falsch.
      if (how === REFLOW_REBASE && prev !== null && prev - released !== t) restH.value = restH.value + prev - released - t;
      reflowTo(grow, growBase, t, prev, how, axes, released);
    },
    [sectionIndex, count],
  );
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const h = e.nativeEvent.layout.height;
      restH.value = h;
      // with compartments the sections report themselves (SubSection); the panel's height is only the body's rest height
      if (subs === undefined) reportSection(column.id, h);
    },
    [restH, reportSection, column.id, subs],
  );
  // Ruhe: Lane-Papier; Ziel eines laufenden Drags: Akzent-Wash (with compartments: only for the cards without one – a
  // compartment shows its own)
  const lane = theme.c.lane;
  const wash = theme.c.accentWash;
  const shiftStyle = useAnimatedStyle(() => ({ transform: [{ translateY: shift.value + shiftBase.value }] }));
  const capTopStyle = useAnimatedStyle(() => ({ backgroundColor: washed(pageActive.value, hoverSection.value, freeIndex, phase.value) ? wash : lane }));
  const bodyStyle = useAnimatedStyle(() => {
    // scaleY um die Mitte, dann um das halbe Wachstum nach unten: die Oberkante bleibt bei CAP_R
    const base = restH.value - 2 * CAP_R;
    const g = grow.value + growBase.value;
    return {
      backgroundColor: washed(pageActive.value, hoverSection.value, freeIndex, phase.value) ? wash : lane,
      transform: [{ translateY: g / 2 }, { scaleY: base > 0 ? Math.max(0, base + g) / base : 1 }],
    };
  });
  const capBottomStyle = useAnimatedStyle(() => ({
    backgroundColor: washed(pageActive.value, hoverSection.value, freeIndex, phase.value) ? wash : lane,
    transform: [{ translateY: grow.value + growBase.value }],
  }));
  // Leere Liste als Ziel: die Lücke ersetzt das „+“-Feld (ReflowSpec.emptyHeight)
  const emptyStyle = useAnimatedStyle(() => ({ opacity: pageActive.value === 1 && reflow.value.dstSection === sectionIndex && isDragBusy(phase.value) ? 0 : 1 }));
  const frame = { borderColor: theme.c.border, borderLeftColor: theme.cat(column.colorKey) };
  const toggle = useCallback(() => onToggleCollapse(column.id), [onToggleCollapse, column.id]);
  // Langer Druck (MENU_HOLD_MS, r14-gf17; vorher RN/RNW-Standard 500 ms): Spalten-Menü unter dem Finger; der click beim Loslassen schließt es nicht wieder
  const openMenu = useCallback(
    (e: GestureResponderEvent) => {
      const { pageX, pageY } = e.nativeEvent;
      swallowClickAfterLongPress();
      haptics.light();
      useColumnMenu.getState().show({ columnId: column.id, x: Math.max(8, pageX - 24), y: pageY + MENU_BELOW_FINGER });
    },
    [column.id],
  );
  // Maus im schmalen Fenster: Rechtsklick öffnet dasselbe Menü an der Zeigerstelle (am Touch hat der lange Druck den
  // contextmenu-Standard schon verhindert, dann bleibt es beim langen Druck)
  const contextMenu = useMemo(
    () =>
      Platform.OS === 'web'
        ? {
            onContextMenu: (e: { defaultPrevented: boolean; preventDefault: () => void; nativeEvent: { clientX: number; clientY: number } }) => {
              if (e.defaultPrevented) return;
              e.preventDefault();
              useColumnMenu.getState().show({ columnId: column.id, x: e.nativeEvent.clientX, y: e.nativeEvent.clientY });
            },
          }
        : {},
    [column.id],
  );
  const titleStyle = useCallback(
    ({ pressed }: PressState) => [styles.sectionTitleBtn, { backgroundColor: pressed ? theme.c.controlPressed : 'transparent' }],
    [theme],
  );
  const cardProps = { week, column, timeRanges, theme, density, drag, pageNative, pageActive, slotReady, reportCardHeight, onSelect };
  return (
    <Animated.View onLayout={onLayout} style={[styles.section, subs !== undefined ? styles.sectionSlotted : null, shiftStyle]}>
      {/* Hintergrund und Rahmen in drei Teilen statt als Layout-Rahmen: so beginnt die Liste exakt SECTION_HEADER_H unter der
          Abschnittsoberkante (Treffer, Landeposition), und das Panel wächst während des Drags ohne Layout-Änderung. */}
      <Animated.View style={[styles.capTop, frame, capTopStyle]} />
      <Animated.View style={[styles.body, frame, bodyStyle]} />
      <Animated.View style={[styles.capBottom, frame, capBottomStyle]} />
      {/* Kopf: Titel-Pressable und „+“ als Geschwister (kein Button im Button – im Web ungültiges HTML) */}
      <View style={styles.sectionHead}>
        {editing ? (
          <View style={styles.sectionTitleBtn}>
            {collapsed ? <ChevronRight size={18} color={theme.c.muted} /> : <ChevronDown size={18} color={theme.c.muted} />}
            <SectionNameInput column={column} theme={theme} />
          </View>
        ) : (
          <Pressable
            onPress={toggle}
            onLongPress={openMenu}
            // r14-gf17 (GF17 requirement 8): the one time until a menu (before RN's 500 ms)
            delayLongPress={MENU_HOLD_MS}
            {...contextMenu}
            style={titleStyle}
            accessibilityRole="button"
            accessibilityLabel={`${column.name}, ${collapsed ? 'eingeklappt' : 'ausgeklappt'}`}
          >
            {collapsed ? <ChevronRight size={18} color={theme.c.muted} /> : <ChevronDown size={18} color={theme.c.muted} />}
            <Text numberOfLines={1} selectable={false} style={[styles.sectionTitle, { fontFamily: FONT.display, color: theme.c.ink }]}>
              {column.name}
            </Text>
            {/* ink2: muted lag auf dem Akzent-Wash (accentWash) unter 4,5:1 */}
            <Text selectable={false} style={[styles.sectionCount, { fontFamily: FONT.mono, color: theme.c.ink2 }]}>
              {list.filter((i) => !shownDone(i)).length}
            </Text>
          </Pressable>
        )}
        {/* r14-al1 (E49; N215-8 „in dieser Zeile von den Spaltenüberschriften weg damit“): no create buttons in the head any more
            – until then r13-g12 (G12-E3) „+“ and the calendar-plus, each a 44-px target */}
      </View>
      {collapsed ? null : subs !== undefined ? (
        subs.map((sub, k) => (
          // the section renders its own cards (P13-B10: as children they were new elements in every render, and memo never held –
          // six sections rendered on every commit of the panel); selection and placeholder only where they stand
          <SubSection
            key={sub.key}
            week={week}
            column={column}
            sub={sub}
            index={sectionIndex + k}
            firstIndex={sectionIndex}
            theme={theme}
            density={density}
            timeRanges={timeRanges}
            drag={drag}
            pageActive={pageActive}
            slotReady={slotReady}
            pageNative={pageNative}
            reportSection={reportSection}
            reportCardHeight={reportCardHeight}
            onSelect={onSelect}
            selectedId={selectedId !== undefined && sub.items.some((it) => it.id === selectedId) ? selectedId : undefined}
            placeholderId={placeholderId !== undefined && sub.items.some((it) => it.id === placeholderId) ? placeholderId : undefined}
            carry={sub.lead ? carry : undefined}
            carryH={carryH}
            foldRowH={foldRowH}
          />
        ))
      ) : (
        <View style={styles.list}>
          {empty ? (
            <Animated.View style={emptyStyle}>
              <EmptyArea theme={theme} />
            </Animated.View>
          ) : null}
          <SectionCards items={list} sectionIndex={sectionIndex} selectedId={selectedId} placeholderId={placeholderId} {...cardProps} />
          <GapSlot week={week} sectionIndex={sectionIndex} column={column} slotTarget={null} theme={theme} density={density} timeRanges={timeRanges} drag={drag} pageActive={pageActive} slotReady={slotReady} />
        </View>
      )}
    </Animated.View>
  );
}

const Section = memo(SectionImpl);

interface SectionCardsProps {
  items: readonly Item[];
  sectionIndex: number;
  week: IsoWeek;
  column: PageColumn;
  timeRanges: readonly TimeRange[];
  theme: Theme;
  density: Density;
  drag: MobileDragController;
  pageNative: NativeGesture;
  pageActive: SharedValue<number>;
  slotReady: SharedValue<number>;
  reportCardHeight: (id: Id, h: number) => void;
  onSelect: (id: Id) => void;
  selectedId?: Id;
  placeholderId?: Id;
}

/** The cards of one section (a column without compartments, a compartment, or the cards without one), in display order. */
function SectionCards({ items, sectionIndex, week, column, timeRanges, theme, density, drag, pageNative, pageActive, slotReady, reportCardHeight, onSelect, selectedId, placeholderId }: SectionCardsProps) {
  return (
    <>
      {items.map((item, i) => (
        <MobileCard
          key={item.id}
          item={item}
          since={sinceOf(item, column)}
          index={i}
          sectionIndex={sectionIndex}
          week={week}
          columnId={column.id}
          colorKey={column.colorKey}
          columnName={column.name}
          timeRanges={timeRanges}
          theme={theme}
          density={density}
          drag={drag}
          pageNative={pageNative}
          pageActive={pageActive}
          slotReady={slotReady}
          selected={item.id === selectedId}
          placeholder={item.id === placeholderId}
          reportHeight={reportCardHeight}
          onSelect={onSelect}
        />
      ))}
    </>
  );
}

interface SubSectionProps {
  week: IsoWeek;
  column: PageColumn;
  sub: PageSection<Item>;
  /** This section's index in the page geometry, and the panel's first one (the panel moves by that one's shift). */
  index: number;
  firstIndex: number;
  theme: Theme;
  density: Density;
  timeRanges: readonly TimeRange[];
  drag: MobileDragController;
  pageActive: SharedValue<number>;
  slotReady: SharedValue<number>;
  pageNative: NativeGesture;
  reportSection: (key: string, h: number) => void;
  reportCardHeight: (id: Id, h: number) => void;
  onSelect: (id: Id) => void;
  /** Only when the selected card (the lifted card's placeholder) stands in this section – else undefined, so memo holds. */
  selectedId?: Id;
  placeholderId?: Id;
  /** r13-u8 (R13-U8-B5): the first stage of a project in the current week – the text of the line „holen“ above its frame. */
  carry?: string;
  carryH: number;
  /** r13-u8: the height of a folded „Done“ (sub.folded). */
  foldRowH: number;
}

/**
 * r13-u8 (U8 requirement 6 „auch am Handy“, R13-U8-B5): the quiet line above a project's stages in the current week – „2 offen aus
 * KW 43 · holen“ as on the board (WeekRow StageCarryLine), left-aligned with the cards in a frame. Only „holen“ is a button: the
 * line's height (44 at the touch, the web knows no hit slop) and at least 44 wide. It brings the open tasks of the past weeks into
 * this week, in their stages, at the end – one undo entry (store fetchStageCarry).
 */
function CarryLine({ text, columnId, height, theme }: { text: string; columnId: Id; height: number; theme: Theme }) {
  return (
    <View style={[styles.carry, { height }]} {...(Platform.OS === 'web' ? { dataSet: { stagecarry: columnId } } : {})}>
      <Text numberOfLines={1} style={[styles.carryText, { fontFamily: FONT.ui, color: theme.c.muted }]}>
        {`${text} · `}
      </Text>
      <Pressable
        onPress={() => void useAppStore.getState().fetchStageCarry(columnId)}
        accessibilityRole="button"
        accessibilityLabel={`${text} holen`}
        style={({ pressed }: PressState) => [styles.carryButton, { height }, pressed ? { backgroundColor: theme.c.controlPressed } : null]}
      >
        {({ hovered }: PressState) => <Text style={[styles.carryText, styles.carryVerb, { fontFamily: FONT.uiSemibold, color: theme.c.ink2 }, hovered ? styles.carryHover : null]}>holen</Text>}
      </Pressable>
    </View>
  );
}

/**
 * One section of a panel with compartments (r12s/p13 requirement 5 „Handy-Board ebenso“): a compartment's frame – a quiet
 * hollow like on the board (r12fs/fs2: slotFill, the edge transparent at rest, RADIUS.card; no „+“ in an empty one), its name
 * small on its side in the strip on the left – or the cards without one below the frames. It measures itself (the first one
 * with the panel's head above it: pageSections' offsets), moves by its shift within the panel and its frame grows with its gap
 * (reflowSectionShift/-Growth – transforms and the frame's own bottom, the React layout rests during a drag). The frame a drag
 * targets shows the wash (accentWash, r14-fa) with the accent edge.
 * r13-u9 (U9 requirement 5, Robin N073 question 16, N065 „gleichwertig“; U-E13, VORGABE r13-u9a §2): an empty compartment is one
 * narrow row with its name across (its list SLOT_EMPTY_LIST_H, corner RADIUS.block) – the gap of a drag opens only in the section
 * under the finger and turns the name on its side; with cards the frame is at least as tall as its name on its side (its list's
 * floor, slotListFloor – the gap model counts on it, PageGeom.floors). The hollow is the cards' column widened by 4 px on the left
 * and 3 on the right (R13-U9A-B3), corner RADIUS.slot; frames 4 apart, „Allgemein“ 8 below.
 * r13-u8 (R13-U8-B5): the first stage of a project in the current week carries the line „holen“ above its frame (`sub.lead`); the
 * folded last stage of a past week is a narrow row of `foldRowH` with „✓ Done · 5“ across – a tap opens it; as the target of a drag
 * it is an empty compartment (the face goes, the name turns on its side, the gap opens).
 */
function SubSectionImpl({ week, column, sub, index, firstIndex, theme, density, timeRanges, drag, pageActive, slotReady, pageNative, reportSection, reportCardHeight, onSelect, selectedId, placeholderId, carry, carryH, foldRowH }: SubSectionProps) {
  useRenderProbe('SubSection');
  const { phase } = useDragShared();
  const { hoverSection, reflow, reflowSnap } = drag;
  const isFree = sub.slotId === '';
  const slot = isFree ? undefined : column.slots?.find((s) => s.id === sub.slotId);
  const empty = sub.items.length === 0;
  const shift = useSharedValue(0);
  const shiftBase = useSharedValue(0);
  const grow = useSharedValue(0);
  const growBase = useSharedValue(0);
  const axes = useSharedValue(0);
  useAnimatedReaction(
    () => (pageActive.value === 1 ? reflowSectionShift(index, reflow.value) - reflowSectionShift(firstIndex, reflow.value) : 0),
    (t, prev) => reflowTo(shift, shiftBase, t, prev, viewMode(pageActive.value, reflowSnap.value), axes, releasedShift(index, reflow.value) - releasedShift(firstIndex, reflow.value)),
    [index, firstIndex],
  );
  useAnimatedReaction(
    () => (pageActive.value === 1 ? reflowSectionGrowth(index, reflow.value) : 0),
    (t, prev) => reflowTo(grow, growBase, t, prev, viewMode(pageActive.value, reflowSnap.value), axes, releasedGrowth(index, reflow.value)),
    [index],
  );
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => reportSection(sub.key, e.nativeEvent.layout.height + (sub.first ? SECTION_HEADER_H : 0)),
    [reportSection, sub.key, sub.first],
  );
  const wash = theme.c.accentWash;
  const fill = theme.c.slotFill;
  const hoverEdge = theme.c.accent;
  const count = sub.items.length;
  const moveStyle = useAnimatedStyle(() => ({ transform: [{ translateY: shift.value + shiftBase.value }] }));
  // r13-u8 (found with R13-U8-B5): a project's last stage closes the panel – its section carries the panel's bottom padding
  // (subLast), its frame ends above it (before, „Done“ was 9 px taller than its list: an empty one 29 px instead of the 20-px row)
  const frameBottom = !isFree && sub.last ? PANEL_PAD_BOTTOM : 0;
  const frameStyle = useAnimatedStyle(() => {
    const hover = washed(pageActive.value, hoverSection.value, index, phase.value);
    // r13-u9: a narrow row (no card now – at rest, or its last card dragged out) has the small corner
    const narrow = cardsNow(count, index, reflow.value, pageActive.value, phase.value) === 0;
    return { bottom: frameBottom - (grow.value + growBase.value), backgroundColor: hover ? wash : fill, borderColor: hover ? hoverEdge : 'transparent', borderRadius: narrow ? RADIUS.block : RADIUS.slot };
  });
  // an empty list as the target: the gap takes the place of its „+“ (ReflowSpec.emptyHeight)
  const emptyStyle = useAnimatedStyle(() => ({ opacity: pageActive.value === 1 && reflow.value.dstSection === index && isDragBusy(phase.value) ? 0 : 1 }));
  // r13-u7 (U7 requirement 2): the same names as on the board – in „Wochentage“ with the page's date, today a step stronger;
  // r13-g22: „Heute · Mi 4.“, always marked as today's day (it stands only on the page of today's week)
  const mode = slotModeOf(column);
  const todayKind = mode === 'today';
  const label = slot ? (todayKind ? todayFrameLabel(column.today) : slotFrameLabel(slot, mode, week)) : '';
  const day = slot && !todayKind ? slotDateIn(slot, mode, week) : undefined;
  const todayDay = useAppStore((s) => day !== undefined && s.today === day);
  const today = todayKind || todayDay;
  const children = <SectionCards items={sub.items} sectionIndex={index} week={week} column={column} timeRanges={timeRanges} theme={theme} density={density} drag={drag} pageNative={pageNative} pageActive={pageActive} slotReady={slotReady} reportCardHeight={reportCardHeight} onSelect={onSelect} selectedId={selectedId} placeholderId={placeholderId} />;
  // the name on its side (r13-u9, R13-U9A-B5: no cap any more – a frame with cards is at least as tall as it, slotListFloor), and
  // across in the narrow row while the compartment holds no card; one text node, its face switched in the UI thread at a target
  // change (cardsNow), never per frame
  const nameW = slot ? slotNameWidth(label, today) : 0;
  // r13-u8: a folded „Done“ – its row is taller at the touch, its face („✓ Done · 5“) stands in for the name while it holds no card
  const folded = sub.folded ?? 0;
  const rowH = folded > 0 ? foldRowH : MOBILE_SLOT.emptyH;
  const nameStyle = useAnimatedStyle(() =>
    cardsNow(count, index, reflow.value, pageActive.value, phase.value) === 0
      ? { width: nameW, left: SLOT_NAME_ACROSS_LEFT - 2, top: (rowH - 2 - LINE.eyebrow) / 2, opacity: folded > 0 ? 0 : 1, transform: [{ rotate: '0deg' }] }
      : { width: nameW, left: (MOBILE_SLOT.labelW - 2) / 2 - nameW / 2, top: SLOT_LABEL_PAD_M - 1 + nameW / 2 - LINE.eyebrow / 2, opacity: 1, transform: [{ rotate: '-90deg' }] },
  );
  const faceStyle = useAnimatedStyle(() => ({ opacity: cardsNow(count, index, reflow.value, pageActive.value, phase.value) === 0 ? 1 : 0 }));
  // r13-u8: the line „holen“ above the first stage (current week); the frame starts below it
  const lead = sub.lead ?? 0;
  const frameTop = sub.first ? lead : MOBILE_SLOT.gap;
  return (
    <Animated.View onLayout={onLayout} style={[isFree ? styles.subFree : sub.first ? styles.subFirst : styles.subNext, sub.first && lead > 0 ? { paddingTop: lead } : null, !isFree && sub.last ? styles.subLast : null, moveStyle]}>
      {carry && lead > 0 ? <CarryLine text={carry} columnId={column.id} height={carryH} theme={theme} /> : null}
      {slot ? (
        <>
          <Animated.View style={[styles.slotFrame, frameTop > 0 ? { top: frameTop } : null, frameStyle]} {...mobileSlotMark(week, column.id, slot.id, today)}>
            <AnimatedText aria-hidden={folded > 0} numberOfLines={1} style={[styles.slotLabel, { fontFamily: today ? FONT.uiSemibold : FONT.uiMedium, color: today ? theme.c.ink : theme.c.muted }, nameStyle]}>
              {label}
            </AnimatedText>
          </Animated.View>
          <View style={styles.slotList}>
            <View style={[styles.list, empty ? null : { minHeight: slotListFloor(nameW) }]}>
            {/* an empty hollow is a narrow row (its list SLOT_EMPTY_LIST_H – the gap's model counts on it), no „+“ in it (r12fs/fs2);
                a folded „Done“ its own row (foldListHeight – PageGeom.emptyHs) */}
            {empty ? <View style={folded > 0 ? { height: foldListHeight(foldRowH) } : styles.slotEmpty} /> : null}
            {children}
            <GapSlot week={week} sectionIndex={index} column={column} slotTarget={slot.id} theme={theme} density={density} timeRanges={timeRanges} drag={drag} pageActive={pageActive} slotReady={slotReady} />
            </View>
          </View>
          {folded > 0 ? (
            <Pressable
              onPress={() => openStageFold(week, column.id)}
              accessibilityRole="button"
              accessibilityLabel={`${slot.label} aufklappen, ${folded} erledigt`}
              style={({ hovered, pressed }: PressState) => [styles.foldFace, { top: frameTop, height: foldRowH }, pressed ? { backgroundColor: theme.c.controlPressed } : hovered ? { backgroundColor: theme.c.controlHover } : null]}
              {...(Platform.OS === 'web' ? { dataSet: { stagefold: `${week}/${column.id}` } } : {})}
            >
              <AnimatedText numberOfLines={1} style={[styles.foldText, { fontFamily: FONT.uiMedium, color: theme.c.ink2 }, faceStyle]}>
                {stageFoldLabel(slot, folded)}
              </AnimatedText>
            </Pressable>
          ) : null}
        </>
      ) : (
        <View style={styles.list}>
          {empty ? (
            <Animated.View style={emptyStyle}>
              <EmptyArea theme={theme} />
            </Animated.View>
          ) : null}
          {children}
          <GapSlot week={week} sectionIndex={index} column={column} slotTarget={null} theme={theme} density={density} timeRanges={timeRanges} drag={drag} pageActive={pageActive} slotReady={slotReady} />
        </View>
      )}
    </Animated.View>
  );
}

/**
 * memo by content (P13-B10): `sub` is built anew whenever the page's items change (pageSections) – equal when its key, place and
 * cards (the same item objects, the store's are immutable) are; every other prop by identity.
 */
function sameSubSection(a: SubSectionProps, b: SubSectionProps): boolean {
  for (const key of Object.keys(b) as (keyof SubSectionProps)[]) {
    if (key === 'sub') continue;
    if (a[key] !== b[key]) return false;
  }
  const [x, y] = [a.sub, b.sub];
  if (x !== y) {
    if (x.key !== y.key || x.slotId !== y.slotId || x.first !== y.first || x.last !== y.last || x.listOffset !== y.listOffset || x.lead !== y.lead || x.folded !== y.folded || x.items.length !== y.items.length) return false;
    for (let i = 0; i < x.items.length; i++) if (x.items[i] !== y.items[i]) return false;
  }
  return Object.keys(a).length === Object.keys(b).length;
}

const SubSection = memo(SubSectionImpl, sameSubSection);


function MobilePageImpl(props: MobilePageProps) {
  useRenderProbe('MobilePage');
  const { week, width, active, columns: storeColumns, hiddenColumns, grouped, timeRanges, theme, density, collapsed, onToggleCollapse, onShowColumn, onSelect, drag, selectedId, placeholderId, carries, folds } = props;
  const { scrollY, viewportH } = useDragShared();
  // r13-g22: a „Heute“ column with today's date – the page reads the cell of its week (pageSections, buildPageGeom)
  const today = useAppStore((s) => s.today);
  const columns = useMemo(() => pageColumnsOf(storeColumns, today), [storeColumns, today]);
  // Umbenennen (Spalten-Menü) gilt nur auf der aktiven Seite – die Nachbarwochen zeigen denselben Kopf
  const editingId = useColumnEdit((s) => (active ? s.editingId : undefined));
  const insets = useSafeAreaInsets();
  const byCol = grouped.get(week);
  const pageNative = useMemo(() => Gesture.Native(), []);
  // r13-u8 (R13-U8-B5): the projects' line „holen“ (current week) and folded „Done“ (past weeks) – 44 px at the touch
  const touch = drag.mode !== 'mouse';
  const carryH = touch ? ADD_FIELD_HIT : CARRY_LINE_H;
  const foldRowH = foldHeight(touch);
  const extras = useMemo<PageExtras>(() => {
    if (!carries && !folds) return NO_EXTRAS;
    const leads: Record<Id, number> = {};
    if (carries) for (const id of Object.keys(carries)) leads[id] = carryH;
    return { leads, folds, foldListH: foldListHeight(foldRowH) };
  }, [carries, folds, carryH, foldRowH]);
  // Gestaffelter Aufbau (Runde 11, D13): eine Seite, die nicht aktiv montiert (Vorrat des Pagers, außerhalb des Bildes), baut je
  // Durchgang nur EINEN Abschnitt auf – unterbrechbar, jeder in eigener Aufgabe. Ein Seitenaufbau (Reanimated-Stile, RNGH-Handler
  // je Kasterl) kostet so keinen langen Frame. Wird die Seite aktiv, steht sofort alles.
  const [built, setBuilt] = useState(() => (active ? Number.POSITIVE_INFINITY : 1));
  const shownSections = active ? columns.length : Math.min(built, columns.length);
  useEffect(() => {
    if (built >= columns.length) return;
    const t = setTimeout(() => startTransition(() => setBuilt((b) => b + 1)), 0);
    return () => clearTimeout(t);
  }, [built, columns.length]);
  // false bis zum ersten Layout-Effekt: das erste Aktivwerden meldet sich wie ein Blättern an
  const activeRef = useRef(false);
  const pageScrollY = useSharedValue(0);
  const isActive = useSharedValue(active ? 1 : 0);
  const slotReady = useSharedValue(0);
  const sectionH = useRef(new Map<string, number>());
  const cardH = useRef(new Map<Id, number>());
  const contentH = useRef(0);
  const data = useRef<PageData>({ columns, byCol, collapsed, extras });
  const publishQueued = useRef(false);

  const geomNow = useCallback((): PageGeom => {
    const { columns: cols, byCol: lists, collapsed: folded, extras: more } = data.current;
    // r13-u9: each compartment's least list height with cards (its name on its side) – as SubSection draws it; r13-g22: the
    // compartments of the cell of this page's week
    const today = useAppStore.getState().today;
    const floors = new Map<string, number>();
    for (const col of cols) {
      for (const slot of slotListOf(cellSlotSource(col, week))) {
        const name = frameNameOf(slot, col, week, today);
        floors.set(sectionKey(col.id, slot.id), slotListFloor(slotNameWidth(name.label, name.today)));
      }
    }
    return buildPageGeom(week, cols, lists, folded, sectionH.current, cardH.current, MOBILE_PAGE, floors, more);
  }, [week]);
  const publishNow = useCallback(() => {
    publishQueued.current = false;
    if (activeRef.current) drag.publishGeometry(geomNow());
  }, [drag, geomNow]);
  // Gemessene Höhen kommen einzeln (onLayout je Abschnitt und Kasterl): je Ereignis-Schub einmal veröffentlichen
  const publishSoon = useCallback(() => {
    if (publishQueued.current) return;
    publishQueued.current = true;
    queueMicrotask(publishNow);
  }, [publishNow]);

  const reportSection = useCallback(
    (key: string, h: number) => {
      if (sectionH.current.get(key) === h) return;
      sectionH.current.set(key, h);
      publishSoon();
    },
    [publishSoon],
  );
  const reportCardHeight = useCallback(
    (id: Id, h: number) => {
      if (cardH.current.get(id) === h) return;
      cardH.current.set(id, h);
      publishSoon();
    },
    [publishSoon],
  );

  // Aktivwerden und neuer Datenstand (Spalten, Listen, Einklappen): Geometrie sofort neu melden. Wartet ein Drop-Commit,
  // geht die Lücke danach auf Ruhe und die Views basieren um – das neue Layout trägt sie jetzt selbst (vor dem Zeichnen).
  useLayoutEffect(() => {
    data.current = { columns, byCol, collapsed, extras };
    const wasActive = activeRef.current;
    activeRef.current = active;
    if (!active) {
      if (wasActive) isActive.value = 0;
      return;
    }
    // isActive = 1 setzt der Controller im selben UI-Job wie die neue Geometrie und Lücke
    if (!wasActive) drag.onPageActivated(pageScrollY, isActive, contentH.current, geomNow());
    else drag.publishGeometry(geomNow());
    drag.onDataCommitted();
  }, [active, columns, byCol, collapsed, extras, drag, isActive, pageScrollY, geomNow]);

  // r12s/p13: the sections of each column (with compartments: one per compartment and the cards without one) and the index of
  // each column's first section in the page geometry (the last entry = the number of sections)
  const { sectionsOf, firstSection } = useMemo(() => {
    const per = columns.map((c) => pageSections([c], byCol, collapsed, MOBILE_PAGE, extras, week));
    const first: number[] = [];
    let n = 0;
    for (const subs of per) {
      first.push(n);
      n += subs.length;
    }
    first.push(n);
    return { sectionsOf: per, firstSection: first };
  }, [columns, byCol, collapsed, extras, week]);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (e) => {
      pageScrollY.value = e.contentOffset.y;
      if (isActive.value) scrollY.value = e.contentOffset.y;
    },
  });

  const onScrollLayout = useCallback(
    (e: LayoutChangeEvent) => {
      // r14-gf4 (requirement 4): a hidden or detached page may report a height of 0 – the drag keeps the last one
      if (activeRef.current && e.nativeEvent.layout.height >= 1) viewportH.value = e.nativeEvent.layout.height;
    },
    [viewportH],
  );
  const onContentSize = useCallback(
    (_w: number, h: number) => {
      contentH.current = h;
      if (activeRef.current) drag.setContentHeight(h);
    },
    [drag],
  );

  return (
    <NativeScrollWrap gesture={pageNative}>
      <Animated.ScrollView
        ref={active ? drag.scrollRef : undefined}
        {...SCROLL_AREA}
        // r14-gf5 (requirement 9): a press on a button of the page counts at once with the keyboard up (default „never“ swallowed it)
        keyboardShouldPersistTaps="handled"
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        style={{ width, flex: 1 }}
        contentContainerStyle={styles.content}
        onLayout={onScrollLayout}
        onContentSizeChange={onContentSize}
      >
        {columns.slice(0, shownSections).map((col, i) => {
          const list = byCol?.get(col.id) ?? NO_ITEMS;
          const subs = sectionsOf[i];
          return (
            <Section
              key={col.id}
              week={week}
              column={col}
              list={list}
              sectionIndex={firstSection[i]}
              subs={subs.length > 1 || subs[0]?.slotId !== undefined ? subs : undefined}
              theme={theme}
              density={density}
              timeRanges={timeRanges}
              collapsed={!!collapsed[col.id]}
              editing={editingId === col.id}
              onToggleCollapse={onToggleCollapse}
              onSelect={onSelect}
              drag={drag}
              pageActive={isActive}
              slotReady={slotReady}
              pageNative={pageNative}
              reportSection={reportSection}
              reportCardHeight={reportCardHeight}
              // nur der Abschnitt mit dem Element bekommt die Id: die übrigen bleiben beim Wechsel unberührt (memo)
              selectedId={selectedId !== undefined && list.some((it) => it.id === selectedId) ? selectedId : undefined}
              placeholderId={placeholderId !== undefined && list.some((it) => it.id === placeholderId) ? placeholderId : undefined}
              carry={carries?.[col.id]}
              carryH={carryH}
              foldRowH={foldRowH}
            />
          );
        })}
        {hiddenColumns.length > 0 ? (
          <TrailingShift count={firstSection[columns.length]} drag={drag} pageActive={isActive}>
            <View style={[styles.hiddenRow, { backgroundColor: theme.c.lane, borderColor: theme.c.border }]}>
              <EyeOff size={14} color={theme.c.muted} />
              <Text style={[styles.hiddenText, { fontFamily: FONT.ui, color: theme.c.muted }]}>{hiddenColumns.length} ausgeblendet:</Text>
              {/* Einblenden: Touch-Ziel 44 px hoch (Plan §7.2) statt nur der 18-px-Textzeile; hitSlop wirkt im Web nicht */}
              {hiddenColumns.map((c) => (
                <Pressable key={c.id} onPress={() => onShowColumn(c.id)} style={styles.hiddenLink} accessibilityRole="button" accessibilityLabel={`${c.name} einblenden`}>
                  <Text style={[styles.hiddenText, { fontFamily: FONT.uiMedium, color: theme.c.accentInk }]}>{c.name}</Text>
                </Pressable>
              ))}
            </View>
          </TrailingShift>
        ) : null}
        {/* Scroll-Ende frei vom FAB und vom Home-Indicator (Plan §6.7 Nr. 6); r14-gf7: one rule with the board's rows (fabScrollReserve) */}
        <View style={{ height: fabScrollReserve(insets.bottom) }} />
      </Animated.ScrollView>
    </NativeScrollWrap>
  );
}

export const MobilePage = memo(MobilePageImpl);

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16, paddingTop: CONTENT_PAD_TOP, gap: SECTION_GAP },
  // Innenabstände wie ein echter Rahmen (1 px rundum, 3 px links) plus die Panel-Abstände 12/6/8 der Spezifikation
  section: { borderRadius: RADIUS.card, paddingLeft: SECTION_EDGE_WIDTH + 12, paddingRight: 1 + 6, paddingBottom: PANEL_PAD_BOTTOM },
  // with compartments (r12s/p13) the panel's bottom padding belongs to the section of the cards without one
  sectionSlotted: { paddingBottom: 0 },
  subFirst: {},
  subNext: { paddingTop: MOBILE_SLOT.gap },
  // r13-u9: „Allgemein“ 8 below the last frame (MOBILE_SLOT.freeGap; pageSections' list offset)
  subFree: { paddingTop: MOBILE_SLOT.freeGap, paddingBottom: PANEL_PAD_BOTTOM },
  // r13-u8: a project's last stage closes its panel (it has no „Allgemein“)
  subLast: { paddingBottom: PANEL_PAD_BOTTOM },
  // the frame: decoration over its section (no pointer), its bottom grows with the gap during a drag; a hollow (r12fs/fs2); r13-u9:
  // the cards' column widened into the panel's padding – 4 px left, 3 right (R13-U9A-B3); the corner from its style
  slotFrame: { position: 'absolute', left: -MOBILE_SLOT.edge, right: -MOBILE_SLOT.edgeRight, top: 0, bottom: 0, borderWidth: 1, borderStyle: 'solid', borderRadius: RADIUS.slot, pointerEvents: 'none' },
  // at least one line high (r14-rb1: with the system's text size up to MAX_FONT_SCALE the line is 19.2 – a box of 16 could drop it)
  slotLabel: { position: 'absolute', fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, minHeight: LINE.eyebrow, textAlign: 'center', letterSpacing: 0.2 },
  // the list inside a frame: past the label strip (from the hollow's edge), MOBILE_SLOT.inset from its top and bottom, flush with
  // the cards of „Allgemein“ on the right (listOffsets count on it)
  slotList: { paddingLeft: MOBILE_SLOT.labelW - MOBILE_SLOT.edge, paddingRight: 0, paddingTop: MOBILE_SLOT.inset, paddingBottom: MOBILE_SLOT.inset },
  // r13-u9: an empty compartment's list – its narrow row less the inner room (the gap model's emptyHeights)
  slotEmpty: { height: SLOT_EMPTY_LIST_H },
  capTop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: CAP_H,
    borderTopWidth: 1,
    borderLeftWidth: SECTION_EDGE_WIDTH,
    borderRightWidth: 1,
    borderTopLeftRadius: CAP_R,
    borderTopRightRadius: CAP_R,
    pointerEvents: 'none',
  },
  body: { position: 'absolute', left: 0, right: 0, top: CAP_R, bottom: CAP_R, borderLeftWidth: SECTION_EDGE_WIDTH, borderRightWidth: 1, pointerEvents: 'none' },
  capBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: CAP_H,
    borderBottomWidth: 1,
    borderLeftWidth: SECTION_EDGE_WIDTH,
    borderRightWidth: 1,
    borderBottomLeftRadius: CAP_R,
    borderBottomRightRadius: CAP_R,
    pointerEvents: 'none',
  },
  sectionHead: { height: SECTION_HEADER_H, flexDirection: 'row', alignItems: 'center', gap: 8 },
  // 8 px in den Innenrand hinein: die Druck-Fläche (D5) hat Luft um den Pfeil, die Lage des Inhalts bleibt
  sectionTitleBtn: { flex: 1, height: SECTION_HEADER_H, flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: -8, paddingLeft: 8, borderRadius: RADIUS.control },
  sectionTitle: { fontSize: TYPE.body, lineHeight: LINE.control, letterSpacing: TRACKING.display, flexShrink: 1 },
  nameInput: { flex: 1, height: 32, paddingVertical: 0, paddingHorizontal: 0, borderBottomWidth: 2 },
  sectionCount: { fontSize: TYPE.chip, lineHeight: LINE.chip, fontVariant: ['tabular-nums'] },
  list: { gap: CARD_GAP, position: 'relative' },
  // r14-al1 (E49): the empty list's one quiet area – no content, no press (until then the two create areas); filled like an empty
  // stage, no edge (R14-AL1-G6)
  empty: { height: EMPTY_LIST_H, borderRadius: RADIUS.card },
  // Rahmen, Deckkraft und Füllung trägt die CardView im Zustand placeholder (§7.4)
  gapSlot: { position: 'absolute', left: 0, right: 0, top: 0, pointerEvents: 'none' },
  gapCard: { minHeight: MOBILE_CARD_MIN_H },
  hiddenRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: 12, borderRadius: RADIUS.card, borderWidth: 1 },
  hiddenText: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  // auch kurze Namen („Sport“) treffen sich am Touch auf mindestens 44 × 44 px (D7)
  hiddenLink: { minHeight: 44, minWidth: 44, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  // r13-u8 (R13-U8-B5): the line „holen“ at the top of the first stage's section, left-aligned with the cards in a frame
  carry: { position: 'absolute', top: 0, left: MOBILE_SLOT.labelW - MOBILE_SLOT.edge, right: 0, flexDirection: 'row', alignItems: 'center' },
  carryText: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, flexShrink: 1 },
  carryVerb: { flexShrink: 0 },
  // „holen“: at least 44 wide, its text 4 px after the dot as on the board (6 px inner room less 2)
  carryButton: { flexShrink: 0, minWidth: 44, marginLeft: -2, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', borderRadius: RADIUS.control },
  carryHover: { textDecorationLine: 'underline' },
  // r13-u8: the folded „Done“'s face over its narrow row (the hollow's width, as slotFrame), its text 8 px in
  foldFace: { position: 'absolute', left: -MOBILE_SLOT.edge, right: -MOBILE_SLOT.edgeRight, borderRadius: RADIUS.block, justifyContent: 'center', paddingLeft: SLOT_NAME_ACROSS_LEFT },
  foldText: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, letterSpacing: 0.2 },
});
