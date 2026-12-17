// Kalender (Plan §6.4): Kopf, Ablage (Stufe 0; r14-ka2, E15: daneben als Leiste oder als Schublade über dem Raster, TrayHull),
// Datumsleiste, Ganztägig (Stufe 1, aufklappbar), Tagesspalten mit Zeitbereichen als horizontale Zeitbänder (Stufe 2) oder
// Stundenraster (Stufe 3). Überholt durch r14-ka2: die Ablage-Zeile oben (einklappbar, bis drei Reihen) und der Streifen am Handy.
// Dieselben Elemente wie im Board, nie Kopien. Blättern über Pfeile, Wischen (Touch) und Rand-Verweilen beim Ziehen;
// Stundenhöhe per Pinch (nativ) bzw. Strg+Rad (Web). „Heute“ kommt aus dem Store (useToday, Tageswechsel über
// useDayChange), die Jetzt-Linie tickt zur vollen Minute. Die Spaltenbreite folgt der gemessenen Breite (Safe-Area-Polster
// der Route und Inspector in-flow sind darin schon abgezogen) ohne den Scrollbalken des Tageskörpers (r12fs/fs3, barW). Beim
// Ziehen über einen Zeitbereich kommen die Landeplätze von hier (rangeSections, drag.publish); ein Drop dort landet als letztes
// Element ohne Uhrzeit (rangeEndKey); r13-kd2: ein Element mit Uhrzeit behält sie bzw. rückt an den Bereichsbeginn (rangeDropTime).
// r13-w5 (W5 requirements 1, 4, 7): the routine days of the mounted pages' weeks (routineDays.ts) join the day lists as items –
// display, packing, „+ n weitere“, landing places and the drop read one source; computed per week and data state, never per frame
// or while dragging. The week item of a routine with points leaves the tray (its days stand in the calendar). A routine day dropped
// elsewhere in its week writes its move (moveRecurringDay); outside its week it springs back with a toast (lock in its source).

import { CalendarCheck, ChevronUp, Clock, Eye, EyeOff, FoldHorizontal, PanelLeftClose, Plus, Rows3, UnfoldHorizontal } from 'lucide-react-native';
import { type ReactElement, type ReactNode, type RefObject, startTransition, useCallback, useContext, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from 'react';
import { Dimensions, type LayoutChangeEvent, Platform, Pressable, type PressableStateCallbackType, type ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { type ComposedGesture, Gesture, GestureDetector, type GestureType } from 'react-native-gesture-handler';
import Animated, { type AnimatedRef, type SharedValue, useAnimatedRef, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { hiddenAsDone } from '@/core/domain/doneFilter';
import { dragDuration } from '@/core/domain/duration';
import { freeRangeSlot, newRangeIn } from '@/core/domain/timeRangeEdit';
import { addDays, addWeeks, hhmmOf, isoWeekOf, minutesOf, MONTHS_LONG, MONTHS_SHORT, nowMinutesLocal, weekdayLabel, weekHeaderLabel, weekLabel, yearOutside } from '@/core/domain/isoWeek';
import { beforeOf, keepsRangeOnAllDay, placeAtTime, placeInTimeRange, placeOnAllDayRow, resizeEnd, resizeStart, unplace } from '@/core/domain/moveRules';
import { VIEW_NAMES } from '@/core/domain/viewNames';
import { byOrderThenId } from '@/core/domain/order';
import { PRECISION_LABELS, precisionOf } from '@/core/domain/placement';
import type { Id, IsoDate, Item, Patch } from '@/core/domain/types';
import type { DayTime } from '@/core/recurrence/calendarDays';
import { fabScrollReserve } from '@/core/layout/addReveal';
import { contentWithBarRoom, FAB_SIZE, fabBottom } from '@/core/layout/fabCorner';
import { mostPerDay } from '@/core/layout/calendarChrome';
import { phoneBarInlineFits, phoneLeadFits, topbarHeight } from '@/core/layout/topbarFit';
import {
  CALENDAR_HEAD,
  type CalendarHeadInput,
  calendarHeadLevel,
  type CalendarHeadParts,
  headBeside,
  type HeadBeside,
  type HeadBesideForm,
  HEAD_TEXT,
  type HeadLevel,
  handleFaceWidth,
  headControl,
  headParts,
  headShortYear,
  headTitleWidth,
  navJumpText,
  phoneHeadChevron,
  phoneHeadModes,
  phoneHeadNav,
  phoneInlineNeed,
  phoneTitleWidth,
} from '@/core/layout/calendarHead';
import { phoneLayoutLimits } from '@/core/layout/breakpoints';
import { drawerYieldsTo, trayAfterSwitch, trayDrawerWidth, type TrayPlace as TrayPlaceKind, trayPlace, trayStageWidth } from '@/core/layout/calendarSidebar';
import { trayDrawerSnaps, traySnaps, trayValueOf } from '@/core/layout/panelSnap';
import { panelClassFor, panelStageToggled, trayStageOf, trayToggleLabel } from '@/core/layout/panelWidth';
import { PAGE_STAGES, pageDates, pageDatesFrom, pageFirst, pageIndexOf, pageOfDate, pageStep, realignOrigin, stagedPages } from '@/core/layout/pager';
import { calendarAnchorFor, calendarStartAnchor, calendarWeekInView } from '@/core/layout/weekInView';
import { allDayLineBudget, compactShowsTime } from '@/core/layout/compactBlock';
import { hourRowMeta, sortAllDay, sortHourAllDay } from '@/core/layout/calendarOrder';
import { BLOCK_JOINT_PX, hourJointStarts } from '@/core/layout/calendarPacking';
import { hourGridOpenY } from '@/core/layout/hourZoom';
import { type DockRect, rangeDockRect, rangeDropTime, rangeSlotRect, sectionIndexOf, sectionMembers, sectionSlotWidth, sectionTitleCap } from '@/core/layout/rangeSections';
import type { CalendarStartView } from '@/core/layout/calendarStart';
import type { WordHyphenator } from '@/core/layout/hyphenation';
import { hoursInside, layoutTimeRanges, minuteToY, rangeLabelMinHeight, rangeStripWidth, sectionIndexForMinute, type SectionLayout, type TimeRangeLayout } from '@/core/layout/timeRangeLayout';
import { type TrayGroups, trayGroupsOf } from '@/core/layout/trayGroups';
import { TRAY_STACK, type TrayPackGeometry, trayPackGeometry } from '@/core/layout/trayReflow';
import { measuredWidthWins, viewWidthOf } from '@/core/layout/viewWidth';
import { flowMoved, startFlow } from '@/dev/deviceLog';
import { useRenderProbe } from '@/dev/renderProbe';
import { haptics } from '@/platform/haptics';
import { newId } from '@/platform/ids';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { SCROLL_AREA, SCROLL_AREA_STABLE, scrollBarLane } from '@/ui/common/scrollArea';
import { syllablesNow } from '@/ui/common/syllables';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { Eyebrow } from '@/ui/common/Eyebrow';
import { controlSize, IconButton, isTouchPointer } from '@/ui/common/IconButton';
import { labelWidth } from '@/ui/common/measureText';
import { Segmented, SEGMENT_ICON, type SegmentedProps } from '@/ui/common/Segmented';
import { ToolButton } from '@/ui/common/ToolButton';
import { useEscapeLayer } from '@/ui/common/useKeyboardShortcuts';
import { isDragActive, useDragShared } from '@/ui/drag/DragContext';
import { useSideCoverLeft, useSideCoverRight } from '@/ui/inspector/sideCover';
import { KEEP_OPEN_TOUCH } from '@/ui/inspector/keepOpen';
import { PanelEdge } from '@/ui/inspector/PanelEdge';
import { useGhostStore } from '@/ui/drag/ghostStore';
import { watchModifiers } from '@/ui/drag/modifierKeys';
import { DeleteBar, EDGE_GUTTER } from '@/ui/mobile/DeleteBar';
import { selectVisibleColumns, useAppStore } from '@/ui/state/appStore';
import { askDeleteItem } from '@/ui/state/itemCommands';
import { hasRule } from '@/ui/state/recurrenceCommands';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { panelWidthValueNow, setPanelWidth, usePanelWidthValue } from '@/ui/state/panelWidthPref';
import { setTopbarInline, setTopbarLead } from '@/ui/app/topbarInline';
import { useViewSceneActive } from '@/ui/app/viewScene';
import { arrivalWeek, registerWeekView } from '@/ui/app/weekViews';
import { scrollableNode, useDocDropSurface } from '@/ui/library/docDropSurface';
import { useDayChange, useToday } from '@/ui/state/useToday';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';
import { useLingerWhileGliding, useValueAfterPaint, useWiderWhileGliding, WEB_TRANSITION_MS, webTransition } from '@/ui/theme/webTransition';

import { subscribeCalendarCommands } from './calendarCommands';
import { registerCalendarPeriod } from './calendarPeriod';
import { DetailCardLayer } from './DetailCard';
import { EditLift } from './EditLift';
import { CalendarCreateFab, CreateButtons } from './CreateButtons';
import { CreateSpotLayer, spotMoved } from './CreateSpotPreview';
import { calendarMemory, type CalendarCreateContext, closeCardAndSpot, createColumnNow, dismissCreateSpot, holdCreateSpot, useCalendarCreate } from './createFlow';
import { closeDetailCard, openRoutineCard, veilDetailCard } from './detailCardState';
import { calendarDropSnapshot } from './calendarDropSurface';
import { CalendarNav } from './CalendarNav';
import { CalendarTitle } from './CalendarTitle';
import {
  ALL_DAY_GAP,
  ALL_DAY_PAD_Y,
  ALL_DAY_STACK_BELOW,
  allDayCellLayout,
  allDayItemLeft,
  allDayRowLayout,
  COMPACT_METRICS,
  compactItemSize,
  DayColumn,
  RANGE_SECTION_METRICS,
  rangeNameFits,
} from './DayColumn';
import { useMeasureEpoch } from './measureEpoch';
import { setNowMinute } from './nowMinute';
import { useOpenSections } from './openSections';
import { RangeAxis, rangeLabelsFor } from './RangeAxis';
import { isRoutineDay, ROUTINE_DAY_LOCK_LABEL, ROUTINE_DAY_LOCK_TOAST, ROUTINE_DAY_TIMED_LABEL, ROUTINE_DAY_TIMED_TOAST, type RoutineDayItem, type RoutineDays, routineDaysOf, weekItemInDays, weeksOf } from './routineDays';
import { RangeEditPopover, RangeListPopover } from './RangePopover';
import { askRoutineDelete } from './routineDayActions';
import { RoutineCardLayer } from './RoutineDayCard';
import { useSectionPacks } from './sectionPacks';
import { focusDaySpan } from './spanFocus';
import { dayRowMonthFits, PAGE, PAGER_ROW, TodayTone } from './TodayMark';
import { GridShift } from './GridShift';
import { setCalendarHeadModesAway, setCalendarHeadTitleMonth, useCalendarHeadModes } from './headModes';
import { TRAY_GAP, TrayChip } from './TrayChip';
import { TrayFilter, type TrayFilterValue } from './TrayFilter';
import { TrayHull } from './TrayHull';
import { cancelTrayChip, useTrayKeyboard } from './trayKeyboard';
import { TRAY_GROUP_GAP, TrayColumnGroup } from './TrayColumnGroup';
import { revealInTray } from './trayReveal';
import { TrayToggle } from './TrayToggle';
import { type TrayOffset, TrayWeekChip, trayWeekEntries, TrayWeekMenu } from './TrayWeekMenu';
import {
  type CalendarDragController,
  type CalendarDropIntent,
  EDGE_INSIDE_MOUSE,
  EDGE_INSIDE_TOUCH,
  type ResizeEdge,
  TRAY_SCROLL_SIDE,
  useCalendarDrag,
} from './useCalendarDrag';
import { type ListSortApi, useListSort } from './useListSort';
import { useHourZoom } from './useHourZoom';
import { useWeekWheel } from './useWeekWheel';

export interface CalendarProps {
  /** Ohne Id: Auswahl aufheben (Klick auf freie Fläche bei offener Auswahl). */
  onSelect: (id?: Id) => void;
  /**
   * r14-ka1 (E14): the view the calendar starts with in this window – the week where each day keeps 88 px, else three days
   * (calendarStartView). A view chosen in the session wins (calendarMemory.chosen); without one the calendar follows a new start
   * view when the device turns. Überholt durch E14: `mode` ('day' am Handy, sonst 'week').
   */
  startView: CalendarStartView;
  /**
   * Zielbreite des Kalenders (Route: Fenster ohne Safe-Area-Polster und ohne Details in-flow). Im Web rechnet der Kalender mit ihr
   * statt mit der Messung: die Details gleiten per Übergang auf und zu, gemessen käme jede Zwischenbreite als eigenes Rendern
   * (wie das Board, Design-Runde 8). Nativ gilt die Messung, bis dahin dieser Wert.
   */
  areaWidth?: number;
  /**
   * Width after the glide: the window without insets and without the TARGET width of the details hull (useSidePanel.targetWidth,
   * which `areaWidth` follows one painted frame later). The tray sidebar decides on it (K06) – in the same commit as the
   * selection, so its hull registers its width change in the same frame as the details hull and both glide together; decided
   * on `areaWidth`, the bar switched one commit later, inside the width commit of the details (measured: first step 29 %).
   */
  areaTargetWidth?: number;
}

type ViewMode = 'week' | '3day' | 'day';

const HOURS_START_FALLBACK = 7 * 60;
const DAY_HEADER_H = 48;
/** r14-ka1 (requirement 7): the day heads in one line („MO 16“) lower than 500 px in the phone's operation – at most 32 px. */
const DAY_HEADER_H_LOW = 32;
/**
 * r13-u2: the collapsed all-day row takes at most this share of the window's height for the items' title lines (U-E6: up to six
 * lines) – the share of the tray row (TRAY_ROWS_SHARE): 108 px at 900 px (five lines), four at 768, two each for two stacked
 * items on the phone; the card shows the rest.
 */
const ALL_DAY_SHARE = 0.12;
/**
 * Erste Schätzung der Körperhöhe vor jeder Messung (D14): Fenster minus Kopfzeile, Kalenderkopf, Ablage und Datumsleiste. Im Web
 * ersetzt die Messung vor dem ersten Zeichnen (useLayoutEffect) die Schätzung; nativ hält sie den ersten Frame nahe am Ziel.
 */
// r13-gk3 (SPEZ N187 §2.2, §4.2): the topbar 57 / 61 with its hairline (topbarHeight) and the calendar's head 56 + 1 / 60 + 1
// (r14-ka2: the tray takes no height any more – beside or as a drawer over the grid; überholt: TRAY_ESTIMATE_OPEN/CLOSED)
const CHROME_ESTIMATE_H = (touch: boolean) => topbarHeight(touch, false) + (touch ? CALENDAR_HEAD.rowHTouch : CALENDAR_HEAD.rowH) + 1 + DAY_HEADER_H + 36;
/**
 * Web: Übergänge bis nach dem ersten Bild aus (die Messung vor dem Zeichnen korrigiert Lagen, die sonst hinüberglitten). The
 * same style element clips the gliding tray sidebar with `overflow: clip` (a `hidden` box can still be scrolled programmatically
 * – focus into the clipped part, scrollIntoView – and would jump; same rule as the details hull, DetailsSide).
 */
const SETTLE_ATTR = 'data-calsettle';
let settleRuleAdded = false;
function ensureSettleRule(): void {
  if (settleRuleAdded || Platform.OS !== 'web' || typeof document === 'undefined') return;
  settleRuleAdded = true;
  const style = document.createElement('style');
  style.textContent = `[${SETTLE_ATTR}] * { transition: none !important; } [data-calside], [data-calsplit] { overflow: clip !important; }`;
  document.head.appendChild(style);
}
/** Zeitbereich hinzufügen (r14-ka1: am Ende des Streifens): Maus 28 px, Touch 44 px (D7). */
const RANGE_ADD_H = 28;
/** r14-ka1: the air between the last band and „+ Bereich“ at the strip's end. */
const RANGE_ADD_GAP = 4;
type HoverState = PressableStateCallbackType & { hovered?: boolean };
/**
 * Zeitachse: r14-ka1 (E12) im Band-Modus der Streifen (rangeStripWidth, 44 px am Touch, 36 mit Maus) mit gedrehtem Kürzel und
 * Startzeit, im Stundenmodus 56 px mit den Uhrzeiten – in jedem Format. Überholt durch E12: die Bereichsachse 88 px bzw. nach dem
 * längsten Namen bis 160 px und ab 768 px eine gemeinsame Achse beider Ansichten von mindestens 96 px für „GANZTÄGIG“ (r13-gk5, K3).
 */
const TIME_AXIS_W_HOURS = 56;
const BAND_OFFSET = 4;

// r14-ka2 (E15): the tray decides with the shown view's axis (the strip or the hours' axis). Überholt durch r14-ka2: die Brücke
// `trayDecisionAxis` aus r14-ka1 (die Leiste entschied mit der Achse von vorher, 88 bis 160 px).
/** KV-08: an hour line inside a band reaches this far into the axis (a ruler tick at its right edge), then over all days. */
const HOUR_TICK_IN_AXIS = 6;
/** Web: `data-hourtick` on the hour lines of the bands (tests count them). */
const HOUR_TICK_MARK = (Platform.OS === 'web' ? { dataSet: { hourtick: '1' } } : {}) as object;
/** r13-kd6a: the ghost's label of a chip sorting in its tray group – it moves, or it stays at its place. */
const TRAY_SORT_LABEL = 'Hier einsortieren';
const TRAY_STAY_LABEL = 'Bleibt an seinem Platz';
/*
 * Ablage (r14-ka2, E15, core/layout/calendarSidebar trayPlace): daneben als Leiste, solange jeder Tag der gezeigten Ansicht neben ihr
 * mindestens 110 px behält, sonst als Schublade von links über dem Raster; in der Handy-Bedienung immer Schublade. Eine Hülle für
 * beide (TrayHull): die Leiste gleitet in der Breite auf und zu wie die Details-Hülle (nur offen oder zu, r12s/p08 requirement 8),
 * die Schublade per transform und Feder. Überholt durch r14-ka2: ab 1280 px im Querformat, sonst die Zeile oben.
 */
/** Der Kopf der offenen Leiste gleitet mit ihr (nur Web). */
const SIDE_SLIDE = webTransition('width');
/** Bänder gleiten in ihre neue Lage, wenn sich die Körperhöhe ändert („+ n weitere“, Fenstergröße) – nur Web. */
const BAND_SLIDE = webTransition('top, height');
/** R13-GK5-B2 (SPEZ-N195 §9.1): the date bar shows the open hand to a mouse – the page can be dragged there. */
const GRAB_CURSOR = (Platform.OS === 'web' ? { cursor: 'grab' } : {}) as object;
/** r14-kr1 (E55): a sideways swipe over the grid pages the calendar (useWeekWheel), never the browser's history. */
const NO_HISTORY_SWIPE = (Platform.OS === 'web' ? { overscrollBehaviorX: 'none' } : {}) as object;
/** r14-ka2: the drawer's content stays this long after it closed – the spring (SPRINGS.drawer, ≈ 271 ms) and a frame of reserve. */
const DRAWER_LINGER_MS = 340;
/**
 * r14-ka2: the gap between the phone's tray handle and the view switcher after it (topbarInline lead) – with the switcher's own
 * 8 px before its symbol, 12 px from the handle's face to the calendar's symbol (R14-KA2-G3, Attrappe A 390 × 844).
 */
const LEAD_GAP = 4;
/** r14-ka2: no folded row to unfold for a lift by the keys any more (useListSort onKeyLift). */
const NO_KEY_LIFT = (): void => undefined;

/** Achse im Band-Modus: Zeitzeile oben (8 Rand + 16 Zeile), darunter 6 Fuge; senkrechter Name braucht mindestens 40 px. */
const NO_ITEMS: Item[] = [];
const NO_PAGES: number[] = [];
/** The tray's groups while its content is not mounted (r14-kr2: core/layout/trayGroups). */
const NO_GROUPS: TrayGroups<Item> = { filled: [], empty: [] };
/** r13-kd6a: the tray's packs for sorting (useCalendarDrag trayPacks) – a group of the bar or the drawer (r14-ka2: the row at the top and the phone's strip are gone). */
function sidePack(columnId: Id): string {
  return `side:${columnId}`;
}
interface TrayPackPlan {
  kind: number;
  ids: Id[];
}
/** A chip's place for sorting: its pack, its slot there, its column group [lo, hi) and the container it scrolls in (TRAY_SCROLL_*). */
interface TrayPlace {
  pack: string;
  slot: number;
  lo: number;
  hi: number;
  scroll: number;
}
/** Web: `data-caltray="head"` on the calendar's head while the tray's handle stands there (P08-B15; r14-ka2: every tray but the open bar). */
/**
 * Web: the calendar's head carries `data-calhead` (r13-gk2; tests measure its height and that nothing overflows it) and, while the
 * tray is in it, `data-caltray="head"` (one dataSet: two spread ones would overwrite each other).
 */
// r14-gf13: natively the head keeps the open details overlay (keepOpen) – the counterpart of the web's data-calhead
const HEAD_MARK: object = Platform.OS === 'web' ? { dataSet: { calhead: '1' } } : KEEP_OPEN_TOUCH;
/**
 * r13-gk5: `data-calsidehead` on the open bar's head cell inside the calendar's head row (tests: the tray's part of that row) and
 * `data-calheadmain` on the wide head's own part beside it.
 */
const SIDE_HEAD_MARK: object = Platform.OS === 'web' ? { dataSet: { calsidehead: '1' } } : {};
/** r14-sl1: the width of the tray's whole title „Ablage · <n> offen“ (semibold „Ablage“, the rest medium; TYPE.control). */
function trayTitleWidth(count: number): number {
  return labelWidth('Ablage', TYPE.control, true) + labelWidth(` · ${count} offen`, TYPE.control);
}

/** r14-sl1: `data-traywidth="narrow|wide"` on the tray's stage switch (tests read the stage it shows). */
const TRAY_STAGE_MARK: Readonly<Record<'narrow' | 'wide', Record<string, string>>> = { narrow: { traywidth: 'narrow' }, wide: { traywidth: 'wide' } };
/**
 * Nachbesserung r14-sl1 (R14-SL1-G1; G4 „nichts ragt aus seiner Leiste“, G5 Leiste links): `data-calsplit` on the row of tray and
 * grid – it clips what lies beyond it (`overflow: clip`, ensureSettleRule; not `hidden`: a hidden box can be scrolled by a focus).
 * The closed drawer waits beyond its left edge; with the details on the left it painted a 248-px block over them.
 */
const SPLIT_MARK: object = Platform.OS === 'web' ? { dataSet: { calsplit: '1' } } : {};
/** r14-ka2: `data-drawerhead` on the drawer's own head row (Ablage einklappen, Ablage · 4 offen, ⋯). */
const DRAWER_HEAD_MARK: object = Platform.OS === 'web' ? { dataSet: { drawerhead: '1' } } : {};
/** Web: `data-alldayrow` on the all-day row – its top border is the date bar's line the drawer's head continues (tests). */
const ALLDAY_ROW_MARK: object = Platform.OS === 'web' ? { dataSet: { alldayrow: '1' } } : {};
const HEAD_MAIN_MARK: object = Platform.OS === 'web' ? { dataSet: { calheadmain: '1' } } : {};
const HEAD_MARK_TRAY: object = Platform.OS === 'web' ? { dataSet: { calhead: '1', caltray: 'head' } } : KEEP_OPEN_TOUCH;
/**
 * Stundenraster: die Tagesspalten brauchen keine Abschnitte – ein festes Objekt statt des Band-Layouts, das an der Körperhöhe hängt.
 * Wechselt die Höhe (Details auf/zu: Spalten unter 120 px stapeln die Ganztägig-Zeile), rendert so keine Spalte neu (Runde 11c).
 */
const NO_SECTIONS: TimeRangeLayout = { sections: [], gaps: [], totalHeight: 0, pxPerMin: 0, scale: { from: [], to: [], top: [], height: [] } };

/** r13-w5: the weeks whose routine days the all-day row is measured by – those week items exist for (W-E9: 12 before, 8 after). */
const RESERVE_WEEKS_BEFORE = 12;
const RESERVE_WEEKS_AFTER = 8;

function daysFor(mode: ViewMode, anchor: IsoDate): IsoDate[] {
  return pageDatesFrom(mode, pageFirst(mode, anchor));
}

/** The view (day, 3 days, week) the calendar mounts with (E14): the one chosen in this session, else the window's start view. */
function startModeOf(startView: CalendarStartView): ViewMode {
  return calendarMemory.chosen ?? startView;
}

/**
 * r14-ka1 (E13): the word hyphenator for the short names, read when a long first word asks for it – natively the patterns are
 * built only then, in the web it is null until they loaded (then the short name cuts after nine characters, measureEpoch recounts).
 */
const lazyHyphenate: WordHyphenator = (word, minPart) => {
  const h = syllablesNow();
  return h ? h(word, minPart) : word;
};
/** Web: `data-calheadinline` on the head's part in the phone's one row across (tests measure the row). */
const HEAD_INLINE_MARK = (Platform.OS === 'web' ? { dataSet: { calheadinline: '1' } } : {}) as object;
/** Web: `data-calaxis` on the axis beside the day body – the strip of the ranges or the hours (r14-ka1, tests measure it). */
const AXIS_MARK = (Platform.OS === 'web' ? { dataSet: { calaxis: '1' } } : {}) as object;
/** Web: `data-rangeadd` on „+ Bereich“ at the strip's end (tests). */
const ADD_RANGE_MARK = (Platform.OS === 'web' ? { dataSet: { rangeadd: '1' } } : {}) as object;

/** Web: Markierung der sichtbaren Seite (Tests und Hilfen suchen nur dort); die Nachbarseiten sind für Bedienhilfen verborgen. */
function pageMark(current: boolean): object {
  return Platform.OS === 'web' ? { dataSet: { calpage: current ? 'current' : 'near' } } : {};
}

/**
 * Ohne Geste kein Detektor. Überholt durch N195 (r13-gk5) – die Maus blättert
 * jetzt per Zug an Datumsleiste und Tageskörper (useCalendarDrag makeMouseSwipe); nur ohne Pinch und Wischen fehlt der Detektor.
 */
function Detect({ gesture, touchAction, children }: { gesture: ComposedGesture | GestureType | null; touchAction: 'pan-y' | 'pan-x'; children: ReactElement }) {
  if (!gesture) return children;
  return (
    <GestureDetector gesture={gesture} touchAction={touchAction}>
      {children}
    </GestureDetector>
  );
}

/**
 * Scroll-Container als Gesture.Native() nur nativ (Plan §5.6, Muster aus Board.tsx): im Web konkurriert RNGHs
 * NativeViewGestureHandler selbst um Pointer-Bewegungen und würde den Maus-Drag abbrechen; dort scrollt das DOM.
 */
/**
 * r13-kd6a (requirement 3): while a tray chip is lifted by the keyboard, Esc is the topmost layer (above the detail card's) and
 * cancels the lift. Only this renders when a chip is lifted or put down, never the calendar.
 */
function TrayKeyEscape(): null {
  const lifted = useTrayKeyboard((s) => s.itemId !== undefined);
  useEscapeLayer(lifted, cancelTrayChip);
  return null;
}

/**
 * r14-ka2 (requirement 3): the drawer closes when the details open on its side (the device's choice „Details links“, overlay
 * 768–1327 px). Its own component: it reads what the overlay covers on the left (sideCover) – the calendar never renders for it.
 */
function DrawerYield({ open, onYield }: { open: boolean; onYield: () => void }): null {
  const coverLeft = useSideCoverLeft();
  const yields = open && drawerYieldsTo(coverLeft > 0 ? 'left' : undefined);
  useEffect(() => {
    if (yields) onYield();
  }, [yields, onYield]);
  return null;
}

function NativeScrollWrap({ gesture, touchAction, children }: { gesture: GestureType; touchAction: 'pan-y' | 'pan-x'; children: ReactElement }) {
  if (Platform.OS === 'web') return children;
  return (
    <GestureDetector gesture={gesture} touchAction={touchAction}>
      {children}
    </GestureDetector>
  );
}

/**
 * Rand-Verweilen (Plan §6.4): Zone am Rand des Tagesrasters, Akzent-Balken füllt sich in 350 ms (nur transform/opacity).
 * Nur für den eigenen Drag (`owner` des Kalender-Controllers); die Worklets fangen einzelne SharedValues, nie den ganzen
 * Drag-Kontext (sonst wachte der Mapper bei jeder Änderung irgendeines Drag-Werts auf).
 */
function EdgeZone({ side, inset, width, owner, theme }: { side: -1 | 1; inset: number; width: number; owner: SharedValue<number>; theme: Theme }) {
  const { phase, edgeSide, edgeProgress } = useDragShared();
  const wash = useAnimatedStyle(() => ({ opacity: owner.value === 1 && isDragActive(phase.value) && edgeSide.value === side ? 0.6 : 0 }));
  const fill = useAnimatedStyle(() => ({ transform: [{ scaleY: owner.value === 1 && edgeSide.value === side ? edgeProgress.value : 0 }] }));
  // `inset` from the side's edge: left the time axis, right the day body's scrollbar (r12fs/fs3 – the zone ends before the bar)
  return (
    <Animated.View style={[styles.edgeZone, side < 0 ? { left: inset } : { right: inset }, { width, backgroundColor: theme.c.accentWash }, wash]}>
      <Animated.View style={[styles.edgeBar, side < 0 ? { left: 0 } : { right: 0 }, { backgroundColor: theme.c.accent }, fill]} />
    </Animated.View>
  );
}

/**
 * r14-kl (requirement 2, (g)): the day body's scroll content – `height` (the grid and a pair's room) and, while the delete bar stands
 * (this calendar's drag, deleteCell ≥ 0), `room` more below it: the auto-scroll brings the last hour clear above the bar where no
 * floating pair keeps that room (the mouse from 768 px). The room stays while the body is scrolled into it (letting it go then would
 * pull the content under the pointer) and goes once the view lies above it. Single SharedValues in the mapper; a height, no render.
 */
function BarRoom({ height, room, viewport, owner, scrollY }: { height: number; room: number; viewport: number; owner: SharedValue<number>; scrollY: SharedValue<number> }) {
  const { deleteCell } = useDragShared();
  const style = useAnimatedStyle(() => ({ height: contentWithBarRoom(height, room, viewport, owner.value === 1 && deleteCell.value >= 0, scrollY.value) }));
  return <Animated.View style={[styles.barRoom, style]} />;
}

/**
 * r14-kl: the phone's „Löschen“ bar (DeleteBar) in the day body – at the floating pair's height (fabBottom, FAB_SIZE) between the day
 * edges (`left`, `right`); beside an open details overlay it ends before it (its own reader of the cover: the calendar does not
 * render when the overlay opens). Nachbesserung r14-kl (R14-KL-B1, G5 „Seitenleiste links und rechts“): on either side – the
 * details on the left („Ansicht › Details links“) cover the view's left edge from its start, the body begins `bodyLeft` (the
 * tray's bar) after it; a bar under the overlay was measured whole and deleted on a release over the details.
 */
function CalendarDeleteBar({ theme, owner, barRef, insetBottom, left, right, bodyLeft, drawer }: { theme: Theme; owner: SharedValue<number>; barRef: AnimatedRef<Animated.View>; insetBottom: number; left: number; right: number; bodyLeft: number; drawer: SharedValue<number> }) {
  const coverRight = useSideCoverRight();
  const coverLeft = useSideCoverLeft();
  return (
    <DeleteBar
      theme={theme}
      owner={owner}
      barRef={barRef}
      // Nachbesserung r14-ka2 (R14-KA2-G6): while the open drawer lies over its left end (a chip lifted in it still sorts there)
      // the bar waits – it shows once the drawer glided away
      covered={drawer}
      bottom={fabBottom(insetBottom)}
      height={FAB_SIZE}
      left={coverLeft > 0 ? Math.max(left, coverLeft - bodyLeft + EDGE_GUTTER) : left}
      right={coverRight > 0 ? Math.max(right, coverRight + EDGE_GUTTER) : right}
    />
  );
}

/**
 * Width of the day body's vertical scrollbar in CSS px (r12fs/fs3 Anf. 1): scroll node minus its content box, measured with
 * fractions (getBoundingClientRect; offsetWidth − clientWidth rounds to whole px and missed by up to 1 px at a browser zoom).
 * Before the paint and again whenever the node's content box changes – a bar coming or going, a zoom, a resize
 * (ResizeObserver); state only on a change (one render then, never during a drag: the bar does not change there). Overlay bars
 * (iPad, phones, macOS default) measure 0; native always 0.
 */
function useScrollbarWidth(scrollRef: { current: unknown }, measured: boolean): number {
  // Nachbesserung r14-sl1 (R14-SL1-G7): from the first render the lane the browser gives a bar (scrollBarLane: 10 px where bars take
  // room – the body keeps it while nothing scrolls, SCROLL_AREA_STABLE –, 0 where they float and natively). The tray's place counts
  // with it (trayPlace `lane`): measured only after the first render, a bar decided without it turned into the drawer before the paint
  const [barW, setBarW] = useState(scrollBarLane);
  // R13-KD3-B5: the observer fires in every frame the body's width changes (the details glide) – an unchanged bar must not reach
  // React: with a deferred render of the calendar pending, React skips its eager bail-out and rendered the whole calendar per
  // frame only to bail out (Calendar 9–19 renders per glide, after this 4: target width, width after the paint, the deferred
  // width, the neighbour pages' width)
  const asked = useRef(barW);
  useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = scrollableNode(scrollRef.current);
    if (!node) return;
    const read = () => {
      const inner = node.firstElementChild as HTMLElement | null;
      const raw = inner ? node.getBoundingClientRect().width - inner.getBoundingClientRect().width : node.offsetWidth - node.clientWidth;
      const next = Math.max(0, Math.round(raw * 100) / 100);
      if (Math.abs(asked.current - next) < 0.01) return;
      asked.current = next;
      setBarW(next);
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(node);
    return () => ro.disconnect();
  }, [scrollRef, measured]);
  return barW;
}

/**
 * Esc während Anlegen per Zug bzw. Kantenziehen (KAL-06, KAL-12): eine eigene Esc-Ebene (D18), solange eine der Gesten läuft –
 * Esc bricht nur sie ab (die Auswahl bleibt). Eigenes Blatt: nur es rendert bei Anfang und Ende einer Geste, nicht der Kalender.
 */
function GestureEscape({ drag }: { drag: CalendarDragController }) {
  // r13-gk5: also while the page is dragged with the mouse (Esc springs it back)
  const active = useStore(drag.ui, (s) => s.creating || s.resizing || s.swiping);
  useEscapeLayer(active, drag.cancelGesture);
  return null;
}

/**
 * Ansichts-Schalter (D15): zeigt die Wahl sofort (eigener, kleiner Zustand – nur der Schalter rendert dringend), der Kalender
 * wechselt in einer Transition. Vorher rendert jeder Klick erst den ganzen Kalender dringend, nur um das Segment umzufärben.
 */
function ViewSwitch<T extends string>({ value, onChange, ...rest }: SegmentedProps<T>) {
  const [pending, startPending] = useTransition();
  const [wanted, setWanted] = useState(value);
  return (
    <Segmented
      {...rest}
      value={pending ? wanted : value}
      onChange={(v) => {
        setWanted(v);
        startPending(() => onChange(v));
      }}
    />
  );
}

/** The mode switch's two values and their names (many specs press „Zeitbereiche anzeigen“ and „Stunden anzeigen“). */
const MODE_RANGES = 'ranges';
const MODE_HOURS = 'hours';
type CalendarModeValue = typeof MODE_RANGES | typeof MODE_HOURS;
/**
 * r13-gk2 (N187, SPEZ §4.2): Zeitbereiche | Stunden in the calendar's head, the same switch in the same size as Tag | 3 Tage |
 * Woche – with text only; where the head is tight and on the phone a pair of symbols that shows the CURRENT state (§4.3, §4.4).
 */
const MODE_OPTIONS_TEXT: SegmentedProps<CalendarModeValue>['options'] = [
  { value: MODE_RANGES, label: HEAD_TEXT.modes[0], accessibilityLabel: 'Zeitbereiche anzeigen' },
  { value: MODE_HOURS, label: HEAD_TEXT.modes[1], accessibilityLabel: 'Stunden anzeigen' },
];
const MODE_OPTIONS_SYMBOLS: SegmentedProps<CalendarModeValue>['options'] = [
  { ...MODE_OPTIONS_TEXT[0], icon: (c) => <Rows3 size={SEGMENT_ICON} color={c} strokeWidth={2} /> },
  { ...MODE_OPTIONS_TEXT[1], icon: (c) => <Clock size={SEGMENT_ICON} color={c} strokeWidth={2} /> },
];
const VIEW_OPTIONS: SegmentedProps<ViewMode>['options'] = [
  { value: 'day', label: HEAD_TEXT.views[0] },
  { value: '3day', label: HEAD_TEXT.views[1] },
  { value: 'week', label: HEAD_TEXT.views[2] },
];

/** The head's width stands once it has not changed for this long: then the level of a fresh head counts (R13-GK2-G2). */
const HEAD_SETTLE_MS = 200;
/** The head's left group glides beside a details overlay on the left, with the overlay (web). */
const HEAD_GLIDE = webTransition('transform');

/**
 * The wide head's level (core/layout/calendarHead, SPEZ §4.3): reckoned from the head's width and what it holds; the level shown
 * so far is its hysteresis (a richer level only 16 px above its threshold). A changed level renders the head once more in the
 * same pass – only when a threshold is crossed (a window resized, the details opened), never per frame.
 * R13-GK2-G2: the hysteresis only holds while the width moves. Once it stands for HEAD_SETTLE_MS, the level of a fresh head
 * counts – before, a head that had passed a narrower width on its way (1536 → 1440 px with the details: the panel's width
 * follows one commit later) kept both create buttons as symbols beside 155 px of empty room until the details closed.
 */
function useHeadLevel(input: Omit<CalendarHeadInput, 'cover'>): HeadLevel {
  const [shown, setShown] = useState<HeadLevel>(() => calendarHeadLevel(input));
  const level = calendarHeadLevel(input, shown);
  if (level !== shown) setShown(level);
  const fresh = calendarHeadLevel(input);
  const { areaWidth } = input;
  useEffect(() => {
    if (fresh === level) return;
    const timer = setTimeout(() => setShown(fresh), HEAD_SETTLE_MS);
    return () => clearTimeout(timer);
    // every change of the width starts the wait anew: the richer level comes only once the width stands
  }, [fresh, level, areaWidth]);
  return level;
}

/**
 * The wide head's two groups (from 768 px; r13-gk5, N198, SPEZ-N195 §5.1): the place group – the tray's handle, the title,
 * the week control – from the left, the view group – both switches – and the create buttons anchored to the right. Its own
 * component, because it reads how much of the calendar a details overlay covers (sideCover): opening and closing the overlay
 * render this head, never the calendar. Beside an overlay (R7-E6 c, the reverse of r13-gk2) the place group keeps its level and
 * its place; the create buttons step back and the switches move to the overlay's edge (as words, else the mode switch as a pair
 * of symbols, else they step back too: `headBeside`) – only a transform, gliding with the overlay. An overlay on the left moves
 * the place group beside it the same way.
 * Nachbesserung r14-ka2 (R14-KA2-G1): the head begins after the open bar's head cell (`lead`) – an overlay on the left covers
 * that cell first, the place group moves only by what the overlay covers beyond it (before: by the whole overlay, a 270-px hole
 * at 1180 px). Beside the overlay the week control shows its symbol before a switch steps back (`headBeside`); a mode switch
 * that is not in the head stands in the menu „Ansicht“ (headModes).
 */
function WideHead({
  input,
  lead,
  place,
  view,
  create,
}: {
  input: Omit<CalendarHeadInput, 'cover'>;
  /** Width of the open bar's head cell left of this head (0 without one). */
  lead: number;
  place: (parts: CalendarHeadParts, beside: HeadBesideForm) => ReactNode;
  view: (parts: CalendarHeadParts, beside: HeadBeside) => ReactNode;
  create: (parts: CalendarHeadParts) => ReactNode;
}) {
  const coverRight = useSideCoverRight();
  const coverLeft = Math.max(0, useSideCoverLeft() - lead);
  const cover = coverRight + coverLeft;
  const level = useHeadLevel(input);
  const parts = headParts(level, input.touch);
  const beside: HeadBesideForm = cover > 0 ? headBeside({ ...input, cover }, level) : { show: parts.modes ? 'switches' : 'views', navText: parts.navText, chevron: parts.chevron };
  // Nachbesserung r14-sl1 (R14-SL1-B1): beside the overlay the title may stand without its open-arrow (headBeside); r14-bf (P05): and
  // the week control without its arrows
  const navArrows = parts.navArrows && beside.nav !== 'middle';
  const placeParts = beside.chevron === parts.chevron && navArrows === parts.navArrows ? parts : { ...parts, chevron: beside.chevron, navArrows };
  const modesAway = beside.show !== 'switches' && beside.show !== 'pair';
  useEffect(() => setCalendarHeadModesAway(modesAway), [modesAway]);
  useEffect(() => () => setCalendarHeadModesAway(false), []);
  // r14-gl5 Sammelrunde (R14-GL5-G2): which month the title shows – the day row names it where the title does not
  const titleMonth = beside.title === 'kw' || beside.title === 'none' ? 'none' : parts.month;
  useEffect(() => setCalendarHeadTitleMonth(titleMonth), [titleMonth]);
  useEffect(() => () => setCalendarHeadTitleMonth('long'), []);
  return (
    <>
      <View style={[styles.headLeft, { transform: [{ translateX: coverLeft }] }, HEAD_GLIDE]}>{place(placeParts, beside)}</View>
      {beside.show === 'none' ? null : (
        // at once, not gliding: the overlay glides in over the head – a gliding group would lag behind its edge for some frames
        <View style={[styles.headRight, { transform: [{ translateX: -coverRight }] }]}>
          {view(parts, beside.show)}
          {cover > 0 || !parts.create ? null : <View style={styles.headCreate}>{create(parts)}</View>}
        </View>
      )}
    </>
  );
}

/**
 * r12c/p16b2 (Paket 16b Anf. 3): while its scene is shown the calendar is the drop surface of a dragged document chip – its
 * blocks and chips, read at the lift (calendarDropSurface.ts). Its own child: a switch of the view renders only it.
 */
function DocDropSurfaceHost({ root, scrollRef }: { root: RefObject<View | null>; scrollRef: { current: unknown } }) {
  // one function for the host's life: it reads both refs at the lift, never while rendering
  const [snapshot] = useState(() => () => calendarDropSnapshot(root.current, scrollRef.current));
  useDocDropSurface(useViewSceneActive(), snapshot);
  return null;
}

/**
 * r14-gl7 (KP-3): the now line's clock (Plan §6.4: the first tick at the next full minute, then every 60 s) – only while the
 * calendar's scene is shown; a hidden calendar rendered once a minute for a line nobody saw. Back in view it gives the minute at
 * once, before the paint. Its own child, as DocDropSurfaceHost: a switch of the view renders only it. Nachbesserung (R14-GL7-B1):
 * the minute lives in a small store (nowMinute.ts) that only the now line and its dot read – a tick, and the switch back after a
 * minute, render those two, not the calendar (the switch rendered it a second time before the paint: CPU ×4 128 against 67 ms).
 */
function NowClock() {
  const active = useViewSceneActive();
  useLayoutEffect(() => {
    if (!active) return;
    const tick = () => setNowMinute(nowMinutesLocal(new Date()));
    tick();
    let interval: ReturnType<typeof setInterval> | undefined;
    const timeout = setTimeout(() => {
      tick();
      interval = setInterval(tick, 60_000);
    }, 60_000 - (Date.now() % 60_000));
    return () => {
      clearTimeout(timeout);
      if (interval) clearInterval(interval);
    };
  }, [active]);
  return null;
}

export function Calendar({ onSelect, startView, areaWidth, areaTargetWidth }: CalendarProps) {
  useRenderProbe('Calendar');
  const theme = useTheme();
  const { width, height } = useWindowDimensions();
  const items = useAppStore((s) => s.items);
  const itemsVersion = useAppStore((s) => s.itemsVersion);
  // r13-w5: the routines (their lists change only when a series changes, recurrenceSlice)
  const seriesSections = useAppStore((s) => s.seriesSections);
  const seriesDays = useAppStore((s) => s.seriesDays);
  const columns = useAppStore(useShallow(selectVisibleColumns));
  const allColumns = useAppStore((s) => s.columns);
  const timeRanges = useAppStore((s) => s.timeRanges);
  const settings = useAppStore((s) => s.settings);
  const update = useAppStore((s) => s.updateSettings);
  const applyAction = useAppStore((s) => s.applyAction);
  // r13-u2 (requirement 2): which items carry the paperclip (room at the end of a compact block's title line) – changes only when
  // documents are linked; and a new measurement once the title font arrived late or (r13-g24) a series' note came or went
  const docCounts = useAppStore((s) => s.docCountByItem);
  // r13-u11: the labels (a label's symbol takes room in a compact block's title line, as the paperclip)
  const labels = useAppStore((s) => s.labels);
  const measureEpoch = useMeasureEpoch();
  const { today } = useToday();
  // r14-wo (N224 question 10, E5): a switch that handed the calendar a week before it was mounted (its first visit) – it
  // begins in that week (calendarStartAnchor: today when it lies in it, else its Monday); the same week keeps what it remembered
  const [anchor, setAnchor] = useState<IsoDate>(() =>
    calendarStartAnchor(calendarMemory.today === today && calendarMemory.anchor ? calendarMemory.anchor : today, startModeOf(startView), arrivalWeek('calendar'), today),
  );
  // Gewollter Anker (Runde 11c, Messung r11b „verlorene Schritte“): ‹ ›, Pfeiltasten, Heute, Wischen und Rand-Verweilen rechnen vom
  // zuletzt GEWOLLTEN Anker, nicht vom gerenderten. Der neue Anker kommt per Transition und ist oft noch offen, wenn die nächste
  // Taste kommt. Vorher setzte jedes Rendern den Ref auf den gerenderten Anker zurück: ein dringender Zwischen-Render (Feder am Ziel,
  // Körperhöhe) mit dem älteren Anker verwarf den Schritt der vorigen Taste – 5 × → endete auf KW 43–45 statt 46. Den Ref schreiben
  // nur die Navigationswege selbst, nie das Rendern; der Zustand holt ihn spätestens mit dem Commit der letzten Transition ein.
  const wantedAnchorRef = useRef(anchor);
  // r14-gl5 (requirement 5): the commit of a new anchor – its next frame is a swipe flow's first movement (nothing while the log is off)
  useLayoutEffect(() => flowMoved('wischen'), [anchor]);
  // Ansicht (Tag | 3 Tage | Woche): der Schalter (ViewSwitch) zeigt die Wahl sofort, der Kalender wechselt in einer Transition
  // (D15) – kein 70–100-ms-Frame mehr zwischen Klick und sichtbarem Schalter; schnelle Wechsel überspringen Zwischenstände
  // r14-ka1 (E14): the view is the one chosen in this session (the switch, the keys 1 / 3 / 7 – it holds over view switches and
  // turns), else the start of the format: without a choice it follows the device when it turns, without an effect
  const [chosenMode, setChosenMode] = useState<ViewMode | undefined>(() => calendarMemory.chosen);
  const mode: ViewMode = chosenMode ?? startView;
  // Gewollte Ansicht (Runde 11c, wie der Anker): ‹ ›, Pfeile, Heute, Wischen und Rand-Verweilen blättern um die Schrittweite der
  // zuletzt GEWÄHLTEN Ansicht, auch solange ihre Transition noch offen ist – vorher rechnete „→ → → 3 Tage → →“ ohne Pause die
  // letzten Schritte mit 7 statt 3 Tagen (Prüfung 11c). Schreiben nur die Wechselwege (chooseMode, Start nach Format), nie das Rendern.
  const wantedModeRef = useRef<ViewMode>(mode);
  const chooseMode = useCallback((next: ViewMode) => {
    // r13-u2 (U-E7): a change of the view (day, 3 days, week) closes the detail card
    closeDetailCard();
    calendarMemory.chosen = next;
    wantedModeRef.current = next;
    setChosenMode(next);
  }, []);
  // Zeitbereiche | Stunden: der Reiter-Schalter (Kopfzeile) bzw. der Knopf am Handy zeigen den Wert aus dem Store sofort, das
  // Raster wechselt aufgeschoben (D15)
  const rangesSetting = settings.timeRangesEnabled;
  const rangesMode = useDeferredValue(rangesSetting);
  const [filter, setFilter] = useState<Id | 'all'>(() => calendarMemory.filter ?? 'all');
  const [trayOffset, setTrayOffset] = useState<-1 | 0 | 1>(0);
  const [allDayExpanded, setAllDayExpanded] = useState(false);
  // r14-fo (E11): the phone's operation (isPhoneLayout) – also across below 500 px high
  const narrow = usePhoneLayout();
  // r14-ka2 (requirement 2): the phone's bar carries the tray's handle left of its switcher – its width counts there
  // Nachbesserung r14-ka2 (R14-KA2-G3): where the count would cut „Kalender“ (360 px), the handle shows its symbol alone
  const leadCount = phoneLeadFits('calendar', width, handleFaceWidth(true) + LEAD_GAP);
  const leadW = (leadCount ? handleFaceWidth(true) : headControl(true)) + LEAD_GAP;
  // r14-ka1 (requirement 7, Attrappe A 844 × 390): lower than 500 px in the phone's operation the day heads take one line, and the
  // calendar's head joins the phone's bar in ONE row where it fits there (phoneBarInlineFits; else bar and head as two rows)
  const sideInsets = useContext(SafeAreaInsetsContext);
  const low = narrow && phoneLayoutLimits(width, height).low;
  const oneRow = low && phoneBarInlineFits(width - (sideInsets?.left ?? 0) - (sideInsets?.right ?? 0), VIEW_NAMES.calendar, phoneInlineNeed() + leadW);
  const dayHeaderH = low ? DAY_HEADER_H_LOW : DAY_HEADER_H;
  // Ablage eingeklappt: Einstellung, sonst automatisch (Handy zu, Desktop offen) – r14-ka2: die Wahl der Leiste (daneben)
  const trayCollapsed = settings.trayCollapsed ?? narrow;
  // r14-sl1 (E17 d, E20): the tray's stage in the window's class – narrow (sidebarWidthFor) or wide (384), stored per device; the
  // phone's drawer stays narrow (no class)
  const trayClass = panelClassFor(width, height);
  const trayValue = usePanelWidthValue('tray', trayClass);
  // (a plain literal, not the call's result: the React Compiler would count every later call with the tray's values as a change)
  const trayStage: 'narrow' | 'wide' = trayStageOf(trayValue) === 'wide' ? 'wide' : 'narrow';
  // r14-sz (E17 d): a width dragged at the tray's edge (px between narrow and 384) – the bar shows it where every day keeps 110 px
  const trayWant: number | undefined = typeof trayValue === 'number' ? trayValue : undefined;
  const toggleTrayStage = useCallback(() => {
    if (trayClass) setPanelWidth('tray', trayClass, panelStageToggled(trayStageOf(panelWidthValueNow('tray', trayClass))));
  }, [trayClass]);
  // Körperhöhe beim ersten Zeichnen (D14): Schätzung aus dem Fenster, im Web vor dem ersten Bild gemessen (siehe useLayoutEffect
  // unten) – kein Platzhalter, von dem aus die Bänder nach dem Zeichnen auf Seitenhöhe wüchsen. Die Breite kommt im Web als
  // Zielbreite von der Route (areaWidth), nativ aus onLayout (layoutW)
  const [bodyHeight, setBodyHeight] = useState(() => Math.max(160, height - CHROME_ESTIMATE_H(isTouchPointer())));
  // r14-gl1: natively the measured width with the rule it was measured for (null: none, or within 1 px – viewWidthOf)
  const [layoutW, setLayoutW] = useState<{ rule: number; width: number } | null>(null);
  const layoutWRef = useRef(layoutW);
  /** Erstes Bild gezeichnet (Web): ab dann gleiten Breiten aufgeschoben (Seitenleiste), vorher gilt der Zielwert sofort. */
  const [settled, setSettled] = useState(Platform.OS !== 'web');
  // Gemessene Körperhöhe übernehmen (Bruchteile – Messung vor dem Zeichnen vs. onLayout – lösen kein neues Band-Layout aus). Vor
  // dem ersten Bild synchron (D14); danach im Web aufgeschoben (Runde 11e): wird die Ganztägig-Zeile beim Gleiten der Details
  // höher (Spalten unter 120 px stapeln), rechnete die Messung im Layout-Effekt sonst den ganzen Kalender synchron neu – zwischen
  // dem Start des Breiten-Übergangs und dem ersten Bild (gemessen: 33–67 ms bei ×1, 150–330 ms bei ×4; der erste sichtbare Schritt
  // der Tagesspalte war 31–75 % des Wegs). Der Körper selbst steht per flex sofort richtig, nur Bänder und Zoom folgen.
  // R13-KD3-B5: the body's onLayout also fires when only its WIDTH changes (the details glide) – an unchanged height must not reach
  // React: while the calendar has a deferred render pending (calDeferred, nearWidth) React skips its eager bail-out and runs the
  // whole calendar only to bail out (measured 1–2 such renders per glide; useScrollbarWidth had the same per frame). The last
  // height asked for is the one the state ends up with (the only setter is here), so the same height again asks nothing.
  const askedBodyH = useRef(bodyHeight);
  const applyBodyHeight = useCallback(
    (h: number) => {
      if (Math.abs(askedBodyH.current - h) < 0.5) return;
      askedBodyH.current = h;
      const set = () => setBodyHeight((prev) => (Math.abs(prev - h) < 0.5 ? prev : h));
      if (settled && Platform.OS === 'web') startTransition(set);
      else set();
    },
    [settled],
  );
  /** Maße vor dem ersten Bild gemessen (Web): erst dann entstehen die Seiten (Bänder, Blöcke) – nativ gilt die Schätzung. */
  const [measured, setMeasured] = useState(Platform.OS !== 'web');
  /** Quelle eines Drags nach dem Rand-Blättern: ihre Seite bleibt montiert (unsichtbar), bis der Ghost weg ist. */
  const [pinnedId, setPinnedId] = useState<Id | undefined>(undefined);
  const [pinnedRoutine, setPinnedRoutine] = useState<RoutineDayItem | undefined>(undefined);
  const setTrayCollapsed = useCallback((collapsed: boolean) => void update({ trayCollapsed: collapsed }), [update]);

  // r14-ka1 (E14): without a choice the view followed the new format (turning the device) – the wanted view goes with it and the
  // detail card closes as for any change of view. Überholt durch E14: der Modus sprang bei jedem Breakpoint-Wechsel (Handy Tag,
  // sonst Woche), auch nach einer Wahl
  const startSeen = useRef(startView);
  useLayoutEffect(() => {
    if (startSeen.current === startView) return;
    startSeen.current = startView;
    if (chosenMode !== undefined) return;
    closeDetailCard();
    wantedModeRef.current = startView;
  }, [startView, chosenMode]);
  useEffect(() => {
    calendarMemory.today = today;
    calendarMemory.anchor = anchor;
    calendarMemory.filter = filter;
  }, [today, anchor, filter]);

  // Tageswechsel (Mitternacht, Rückkehr in den Vordergrund): der Anker zieht nur nach, wenn er auf heute stand. r14-gf9
  // (Systemanalyse Z-11): then the pages move like paging (goAnchor, U-E7) – the detail card and the preview of creating go with
  // them instead of staying at the old day; an anchor elsewhere moves nothing, both stay
  useDayChange((prev, next) => {
    if (wantedAnchorRef.current !== prev.today) return;
    closeCardAndSpot();
    wantedAnchorRef.current = next.today;
    setAnchor(next.today);
  });
  // Navigation (Pfeile, Wischen, Heute): Anker als Transition; Ablage-Woche und „+ n weitere“ von Ablage und Ganztägig gehen
  // zurück – die Ablage folgt der angezeigten Woche, das Raster behält beim Blättern seine Höhe (core/layout/calendarChrome)
  const goAnchor = useCallback((next: IsoDate) => {
    // r13-u2 (U-E7): paging closes the detail card; R14-AK-B1: and lets go of a chosen place at once – the new week's commit comes
    // later (a transition), its ring would glide away from the bar until then
    closeCardAndSpot();
    wantedAnchorRef.current = next;
    startTransition(() => {
      setTrayOffset(0);
      setAllDayExpanded(false);
      setAnchor(next);
    });
  }, []);

  // r14-kr3 (E59; SA-K11, N310 „ja“): a day's head in „3 Tage“ and „Woche“ opens that day in „Tag“ – the view's change and the
  // paging as one step, so the new page stands where the old one stood (realignOrigin); a chosen place goes at once (E62)
  const spanFocusDue = useRef(false);
  const openDay = useCallback(
    (date: IsoDate, byKeys = false) => {
      dismissCreateSpot();
      spanFocusDue.current = byKeys;
      wantedAnchorRef.current = date;
      startTransition(() => {
        chooseMode('day');
        setTrayOffset(0);
        setAllDayExpanded(false);
        setAnchor(date);
      });
    },
    [chooseMode],
  );
  // R14-KR3-B4: opened with the keyboard, the focus goes on to „Tag“ in the switch as soon as the head's press layer is gone
  useLayoutEffect(() => {
    if (!spanFocusDue.current || mode !== 'day') return;
    spanFocusDue.current = false;
    focusDaySpan();
  }, [mode]);

  // Jetzt-Linie (Plan §6.4): erster Tick zur nächsten vollen Minute, dann alle 60 s – r14-gl7 (KP-3): only while the calendar is
  // shown, in its own child (NowClock)

  const days = useMemo<IsoDate[]>(() => daysFor(mode, anchor), [mode, anchor]);
  // Seiten (Design-Runde 10): Woche, 3 Tage und Tag blättern als Seiten einer Spur. Alle Seiten bleiben montiert, nichts wird beim
  // Blättern neu aufgebaut; nur der Versatz der Spur (pageX, UI-Thread) ändert sich. Der Ursprung legt Seite 0 fest.
  const [originState, setOriginState] = useState<{ mode: ViewMode; origin: IsoDate }>(() => ({ mode, origin: pageFirst(mode, anchor) }));
  const [settledIdx, setSettledIdx] = useState(0);
  // Ansichtswechsel oder unausgerichteter Anker (3 Tage: „Heute“ mitten in der Spur): neuer Ursprung, unter dem der Anker auf der
  // Seite liegt, zu der die Spur gerade steht bzw. federt – die Spur bleibt stehen, die neue Seite erscheint im selben Bild an
  // ihrer Stelle (vorher setzte ein Effekt die Spur nachträglich auf Seite 0: ein Bild lang die falsche Seite)
  const kept = originState.mode === mode ? pageIndexOf(mode, originState.origin, anchor) : undefined;
  const realign = !kept?.aligned;
  const origin = realign ? realignOrigin(mode, anchor, originState.mode !== mode ? pageIndexOf(originState.mode, originState.origin, anchor).index : settledIdx) : originState.origin;
  const curIdx = pageIndexOf(mode, origin, anchor).index;
  // Stufen nach einem Ansichts- oder Moduswechsel (D15): zuerst nur die sichtbare Seite, die Nachbarn in eigenen Durchgängen
  const stageKey = `${mode}|${rangesMode ? 'r' : 'h'}`;
  const [stageState, setStageState] = useState({ key: stageKey, stage: PAGE_STAGES });
  // ein Tag je Seite ist billig: ohne Stufen; 3 Tage ab Stufe 1 (aktuelle und folgende Seite), die Woche ab Stufe 0
  const stage = stageState.key === stageKey ? stageState.stage : mode === 'day' ? PAGE_STAGES : mode === '3day' ? 1 : 0;
  const wantedPages = useMemo(() => stagedPages(stage, settledIdx, curIdx), [stage, settledIdx, curIdx]);
  // die Nachbarseiten werden unterbrechbar nachgezogen (nur die aktuelle Seite ist dringend)
  const deferredPages = useDeferredValue(wantedPages, [curIdx]);
  // Quelle eines Drags nach dem Rand-Blättern: ihre Seite bleibt montiert (dieselbe Instanz – ein Neumontieren bräche den Drag ab)
  // r13-w5: the routine days of the last commit – the resolver of ids that are no stored item (a lifted routine day) for the
  // callbacks; a pinned routine day is kept with its id (it is no stored item)
  const routineRef = useRef<RoutineDays>({ byDate: new Map(), byId: new Map() });
  const pinnedItem = pinnedId ? (items[pinnedId] ?? (pinnedRoutine?.id === pinnedId ? pinnedRoutine : undefined)) : undefined;
  const pinnedPage = pinnedItem?.date ? pageOfDate(mode, origin, pinnedItem.date) : undefined;
  const shownPages = useMemo(() => {
    const set = new Set(stage < PAGE_STAGES ? [curIdx, ...wantedPages] : [settledIdx, curIdx, ...deferredPages]);
    if (pinnedPage !== undefined) set.add(pinnedPage);
    return Array.from(set).sort((a, b) => a - b);
  }, [stage, settledIdx, curIdx, wantedPages, deferredPages, pinnedPage]);
  // the dates of the mounted pages (the pinned source's page included) and their routine days (r13-w5, requirement 7): per week
  // and data state – paging inside the mounted weeks, scrolling and dragging compute nothing
  const shownDates = useMemo(() => shownPages.flatMap((idx) => pageDates(mode, origin, idx)), [shownPages, mode, origin]);
  const shownWeeks = weeksOf(shownDates).join(',');
  const routineDays = useMemo(() => routineDaysOf({ seriesSections, seriesDays, items, today }, shownWeeks ? shownWeeks.split(',') : []), [seriesSections, seriesDays, items, today, shownWeeks]);
  useLayoutEffect(() => {
    routineRef.current = routineDays;
  }, [routineDays]);
  const settledRef = useRef(settledIdx);
  settledRef.current = settledIdx;
  const week = isoWeekOf(anchor);
  const trayWeek = addWeeks(week, trayOffset);
  const showHidden = settings.showHiddenInCalendar;
  const trayColumns = useMemo(() => (showHidden ? [...allColumns].sort(byOrderThenId) : columns), [showHidden, allColumns, columns]);
  const visibleColumnIds = useMemo(() => new Set(trayColumns.map((c) => c.id)), [trayColumns]);
  const columnOf = useCallback((item: Item) => allColumns.find((c) => c.id === item.columnId), [allColumns]);

  // Anlegen (r13-kd4, createFlow.ts): Klick auf freie Fläche, Zug, „+ Aufgabe“/„+ Termin“, das Paar am Touch, N und Umschalt+N –
  // jeder Weg endet im Zustand nach dem Klick; was das Neue ist, sagt eine reine Regel (core/domain/calendarCreate). D6 bleibt:
  // ein Klick neben einer Bearbeitung oder Auswahl beendet nur sie.
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const createCtx = useRef<CalendarCreateContext | null>(null);
  const create = useCalendarCreate(onSelect, createCtx);
  const { onCreate, onCreateDrag } = create;

  // Ablage in Spaltenreihenfolge (wie Board und Filter), nicht nach Id
  const columnOrder = useMemo(() => new Map(allColumns.map((c) => [c.id, c.order])), [allColumns]);
  const trayItems = useMemo(
    () =>
      Object.values(items)
        // r13-w5: the week item of a routine with points stays out – its days stand in the calendar (x times a week stays, W-E14)
        .filter((i) => i.week === trayWeek && precisionOf(i) === 0 && visibleColumnIds.has(i.columnId) && (filter === 'all' || i.columnId === filter) && !(settings.hideDone && hiddenAsDone(i)) && !weekItemInDays({ seriesSections }, i))
        .sort((a, b) => (columnOrder.get(a.columnId) ?? 0) - (columnOrder.get(b.columnId) ?? 0) || (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : a.id < b.id ? -1 : 1)),
    [items, trayWeek, visibleColumnIds, filter, settings.hideDone, itemsVersion, columnOrder, seriesSections],
  );

  const byDay = useMemo(() => {
    const map = new Map<IsoDate, Item[]>();
    const add = (date: IsoDate, it: Item) => {
      if (!visibleColumnIds.has(it.columnId)) return;
      if (settings.hideDone && hiddenAsDone(it)) return;
      const list = map.get(date) ?? [];
      list.push(it);
      map.set(date, list);
    };
    for (const it of Object.values(items)) if (it.date) add(it.date, it);
    // r13-w5: the routine days after the day's own items (those stay in view before „+ n weitere“); in a time range they lead by
    // their sortKey, so the landing place below the last block is where a drop lands
    for (const [date, list] of routineDays.byDate) for (const it of list) add(date, it);
    return map;
  }, [items, visibleColumnIds, settings.hideDone, itemsVersion, routineDays]);

  // r13-w5: the stock the all-day row is measured by (allDayReserve, allDayLines: paging never changes the row) – every dated item,
  // and the routine days of the weeks week items exist for (W-E9: 12 before the current week to 8 after), not only the mounted
  // ones: paging to a week before a routine began kept the row's height. Per week and data state (the routine cache), never per
  // frame.
  const reserveWeeks = useMemo(() => Array.from({ length: RESERVE_WEEKS_BEFORE + RESERVE_WEEKS_AFTER + 1 }, (_, i) => addWeeks(isoWeekOf(today), i - RESERVE_WEEKS_BEFORE)), [today]);
  const stockByDay = useMemo(() => {
    const stock = routineDaysOf({ seriesSections, seriesDays, items, today }, reserveWeeks);
    if (stock.byId.size === 0) return byDay;
    const map = new Map<IsoDate, Item[]>();
    for (const [date, list] of byDay) map.set(date, list.filter((it) => !isRoutineDay(it)));
    for (const [date, list] of stock.byDate) {
      const own = map.get(date) ?? [];
      for (const it of list) if (visibleColumnIds.has(it.columnId) && !(settings.hideDone && hiddenAsDone(it))) own.push(it);
      map.set(date, own);
    }
    return map;
  }, [byDay, seriesSections, seriesDays, items, today, reserveWeeks, visibleColumnIds, settings.hideDone]);

  // Elemente ausgeblendeter Spalten, die in Ablage oder Tagen fehlen (R36) — Hinweis „n ausgeblendet“ mit Schalter.
  const hiddenCount = useMemo(() => {
    if (showHidden) return 0;
    const daySet = new Set(days);
    let n = 0;
    for (const it of Object.values(items)) {
      if (visibleColumnIds.has(it.columnId)) continue;
      if (settings.hideDone && hiddenAsDone(it)) continue;
      if ((it.week === trayWeek && precisionOf(it) === 0 && !weekItemInDays({ seriesSections }, it)) || (it.date && daySet.has(it.date))) n += 1;
    }
    return n;
  }, [items, visibleColumnIds, showHidden, days, trayWeek, settings.hideDone, itemsVersion, seriesSections]);

  // Neueste Tage für Callbacks, die vor dem nächsten Render laufen (Drop direkt nach dem Rand-Blättern)
  const daysRef = useRef(days);
  daysRef.current = days;
  // Ansicht und Ursprung der Spur, wie sie im Bild stehen (nach dem Commit gesetzt): goPage bewegt die gezeichnete Spur, ein
  // unterbrochener Render der neuen Ansicht darf das Ziel nicht vorwegnehmen
  const shownRef = useRef({ mode, origin });
  useLayoutEffect(() => {
    shownRef.current = { mode, origin };
  }, [mode, origin]);
  // Schritt während eines offenen Ansichtswechsels: die Spur der alten Ansicht bleibt stehen, der Commit stellt sie auf die Seite
  // des gewollten Ankers (Layout-Effekt unten)
  const alignOnCommitRef = useRef(false);
  const todayRef = useRef(today);
  todayRef.current = today;
  const dragRef = useRef<CalendarDragController | null>(null);
  // the laid-out time ranges for the drop (set where they are computed below)
  const rangeSectionsRef = useRef<readonly SectionLayout[]>([]);

  // r13-kd2 (KV-10, KD-E9 A, CAL-19): the item being dragged (set at the lift, cleared after the landing) and Umschalt held during
  // a mouse drag – a drop on a time range then sets only the range. Refs, no state: the lift renders nothing (the docks are
  // published to the controller directly, publishDocksRef below).
  const liftedRef = useRef<Id | undefined>(undefined);
  const rangeOnlyRef = useRef(false);
  // r13-kf2 (Anf. 5b): the hour view keeps a range item's range on the all-day row (keepsRangeOnAllDay; set in an effect below)
  const hourViewRef = useRef(false);
  /** The clock time a drop on section `index` gives `it` (rangeDropTime), null = the range only (no time, or Umschalt held). */
  const rangeTimeOf = useCallback(
    (it: Item, index: number) => (rangeOnlyRef.current ? null : rangeDropTime(it, rangeSectionsRef.current, index, useAppStore.getState().settings.defaultDurationMin)),
    [],
  );

  // r13-w5 (W5 requirement 4, W-E10): a routine day dropped on a day of its week – the move into its day entry, only this day,
  // without a question; the all-day row clears a moved time, a clock time keeps its duration (the default without one)
  // r13-kd2: on a time range a routine day with a clock time keeps it as an item does (rangeTimeOf), within its week (W5)
  const dropRoutineDay = useCallback(
    (it: RoutineDayItem, intent: CalendarDropIntent) => {
      if (intent.kind === 'tray') return;
      const date = daysRef.current[intent.day];
      if (!date) return;
      let time: DayTime;
      // r13-kf2 (Anf. 5b): in the hour view a routine day of a range keeps it on the all-day row, as an item does
      if (intent.kind === 'day') time = keepsRangeOnAllDay(it, hourViewRef.current) && it.timeRangeId ? { kind: 'range', timeRangeId: it.timeRangeId } : { kind: 'allDay' };
      else if (intent.kind === 'range') {
        const at = rangeTimeOf(it, rangeSectionsRef.current.findIndex((s) => s.id === intent.timeRangeId));
        time = at ? { kind: 'time', start: at.start, end: at.end } : { kind: 'range', timeRangeId: intent.timeRangeId };
      } else {
        const at = placeAtTime(it, date, intent.startMin, dragDuration(it, settings.defaultDurationMin));
        if (!at.start || !at.end) return;
        time = { kind: 'time', start: at.start, end: at.end };
      }
      void useAppStore.getState().moveRecurringDay(it.routineDay.seriesId, it.routineDay.key, { date, time });
    },
    [settings.defaultDurationMin, rangeTimeOf],
  );

  // r13-kd6a/r13-kd6b: saving a sort and the keyboard's cancel (useListSort, defined with the tray's packs below)
  const listSortRef = useRef<ListSortApi | null>(null);
  const onDrop = useCallback(
    (intent: CalendarDropIntent) => {
      // r13-kd6a/r13-kd6b: dropped at another slot of its tray group, section or all-day cell, it sorts there (its board key)
      if (intent.kind === 'tray' && intent.sort) return listSortRef.current?.sortInTray(intent.itemId, intent.sort);
      if ((intent.kind === 'range' || intent.kind === 'day') && intent.sort) return listSortRef.current?.sortInList(intent.itemId, intent.sort);
      const routine = routineRef.current.byId.get(intent.itemId);
      if (routine) return dropRoutineDay(routine, intent);
      const item = useAppStore.getState().items[intent.itemId];
      if (!item) return;
      let after: Partial<Item>;
      let label: string;
      let rekey: Patch[] = [];
      if (intent.kind === 'tray') {
        after = unplace(item);
        label = 'In die Ablage';
      } else {
        const date = daysRef.current[intent.day];
        if (!date) return;
        if (intent.kind === 'day') {
          // Ganztägig-Zeile = Stufe 1 genau (Plan §13): Zeitbereich und Uhrzeit fallen weg – r13-kf2 (Anf. 5b): außer in der
          // Stunden-Ansicht für ein Element mit Zeitbereich ohne Uhrzeit, das dort steht: es behält den Bereich, nur der Tag wechselt
          const keep = keepsRangeOnAllDay(item, hourViewRef.current);
          after = placeOnAllDayRow(item, date, hourViewRef.current);
          label = keep ? 'Tag geändert' : 'Ganztägig gelegt';
        } else if (intent.kind === 'range') {
          const index = rangeSectionsRef.current.findIndex((s) => s.id === intent.timeRangeId);
          const at = rangeTimeOf(item, index);
          if (at) {
            // r13-kd2 (KV-10, KD-E9 A): a clock time stays – the same range on another day keeps it, another range takes it to its
            // start with the same duration; it stands among the timed items, where its landing place showed it (rangeSlotRect)
            const startMin = minutesOf(at.start);
            after = placeAtTime(item, date, startMin, minutesOf(at.end) - startMin);
            label = sectionIndexForMinute(rangeSectionsRef.current, minutesOf(item.start ?? at.start)) === index ? 'Tag geändert' : 'Uhrzeit gesetzt';
          } else {
            after = placeInTimeRange(item, date, intent.timeRangeId);
            // r12fs/fs3 Anf. 3 (V291-B), r13-kd6b (KD-E11 B): the item lands where the landing place showed it – at the index shown,
            // else as the last one without a clock time; its key by the neighbour rule, tied neighbours in the same action
            const k = listSortRef.current?.rangeKey(item, after, date, intent.timeRangeId, intent.at);
            if (k?.sortKey !== undefined) after = { ...after, sortKey: k.sortKey };
            rekey = k?.rekey ?? [];
            label = 'In Zeitbereich gelegt';
          }
        } else {
          // r13-kd7 (KV-10 row 4): an item with a duration takes it into the grid (its clock time, else its estimate, else the default)
          after = placeAtTime(item, date, intent.startMin, dragDuration(item, settings.defaultDurationMin));
          label = 'Uhrzeit gesetzt';
        }
      }
      // No-op (Loslassen an der Ausgangsstelle) verwirft der Store: kein Patch, kein Undo-Eintrag, kein Toast
      void applyAction(label, [...rekey, { itemId: item.id, before: beforeOf(item, after), after }]);
    },
    [applyAction, settings.defaultDurationMin, dropRoutineDay, rangeTimeOf],
  );

  const onResize = useCallback(
    (itemId: Id, edge: ResizeEdge, min: number) => {
      const item = useAppStore.getState().items[itemId];
      if (!item) return Promise.resolve(false);
      const after = edge === 'end' ? resizeEnd(item, min) : resizeStart(item, min);
      return applyAction(edge === 'end' ? 'Dauer geändert' : 'Beginn geändert', [{ itemId, before: beforeOf(item, after), after }]);
    },
    [applyAction],
  );

  // Ziel-Label am Ghost (Plan §6.4 „Zeit-Label am Geist“): „Do 8. · Vormittag“, „Do 8. · 09:30–10:30“, „Zurück in die Ablage“
  const labelCtx = useRef<{ days: IsoDate[]; sections: { name: string }[] }>({ days, sections: [] });
  // r13-kd2: the last target the label named – Umschalt pressed or let go during the drag names it anew
  const lastSnapRef = useRef<[number, number, number, number, number] | null>(null);
  const onSnapTarget = useCallback(
    (kind: number, day: number, section: number, startMin: number, endMin: number) => {
      lastSnapRef.current = [kind, day, section, startMin, endMin];
      const { days: ds, sections } = labelCtx.current;
      const date = ds[day];
      const dayText = date ? `${weekdayLabel(date)} ${Number(date.slice(8))}.` : '';
      let text = '';
      if (kind === -1) text = ROUTINE_DAY_LOCK_LABEL;
      else if (kind === -2) text = ROUTINE_DAY_TIMED_LABEL;
      // r13-kd6a: a chip sorting in its group says whether it moves (section 1) or stays (0); −1 = no sort (back into the tray)
      else if (kind === 1) text = section === 1 ? TRAY_SORT_LABEL : section === 0 ? TRAY_STAY_LABEL : 'Zurück in die Ablage';
      else if (kind === 2 && date) {
        // r13-kf2 (Anf. 5b): a range item of the hour view names the range it keeps (the same rule as the drop)
        const id = liftedRef.current;
        const it = id ? (useAppStore.getState().items[id] ?? routineRef.current.byId.get(id)) : undefined;
        const kept = it && keepsRangeOnAllDay(it, hourViewRef.current) ? useAppStore.getState().timeRanges.find((r) => r.id === it.timeRangeId)?.name || PRECISION_LABELS[2] : '';
        text = `${dayText} · ${kept || 'ganztägig'}`;
      }
      else if (kind === 3 && date && sections[section]) {
        // r13-kd2 (KV-10): an item with a clock time names the time it will have there (the same rule as the drop)
        const id = liftedRef.current;
        const it = id ? (useAppStore.getState().items[id] ?? routineRef.current.byId.get(id)) : undefined;
        const at = it ? rangeTimeOf(it, section) : null;
        text = at ? `${dayText} · ${at.start}–${at.end}` : `${dayText} · ${sections[section].name}`;
      } else if (kind === 4 && date) text = `${dayText} · ${hhmmOf(startMin)}–${hhmmOf(Math.min(endMin, 24 * 60 - 1))}`;
      useGhostStore.getState().setMeta(text);
    },
    [rangeTimeOf],
  );

  // Zur Seite mit dem Anker `date` blättern: mit Feder, wenn sie in der Nähe liegt, sonst sofort (weiter Sprung). Steht noch die
  // alte Ansicht im Bild (Wechsel offen), bleibt die Spur stehen – ihre Seiten gehören zur alten Schrittweite; der Commit des
  // Wechsels stellt sie auf die Seite des gewollten Ankers
  const showAnchor = useCallback((date: IsoDate, animate: boolean) => {
    const shown = shownRef.current;
    if (shown.mode !== wantedModeRef.current) {
      alignOnCommitRef.current = true;
      return;
    }
    alignOnCommitRef.current = false; // die gewollte Ansicht steht: ab hier stellt die Feder die Spur
    const p = pageIndexOf(shown.mode, shown.origin, date);
    if (!p.aligned) return; // der Effekt weiter unten richtet den Ursprung neu aus
    dragRef.current?.goPage(p.index, animate && Math.abs(p.index - settledRef.current) <= 2);
  }, []);

  // Rand-Verweilen: Nachbartag/-woche, die Quelle bleibt montiert; Tage gelten sofort (Drop, Label), die Messung folgt
  const onEdgeFlip = useCallback(
    (dir: -1 | 1, itemId: Id) => {
      const next = addDays(wantedAnchorRef.current, dir * pageStep(wantedModeRef.current));
      const nextDays = daysFor(wantedModeRef.current, next);
      wantedAnchorRef.current = next;
      daysRef.current = nextDays;
      labelCtx.current = { ...labelCtx.current, days: nextDays };
      setPinnedId(itemId);
      setPinnedRoutine(routineRef.current.byId.get(itemId));
      setAnchor(next);
      showAnchor(next, false);
      dragRef.current?.publish({ days: nextDays, dayCount: nextDays.length });
      haptics.tick();
    },
    [showAnchor],
  );

  // Pfeile und Tasten: vom gewollten Anker in der gewollten Ansicht aus (jeder Druck zählt, auch vor dem Commit des vorigen)
  const step = useCallback(
    (dir: -1 | 1) => {
      const next = addDays(wantedAnchorRef.current, dir * pageStep(wantedModeRef.current));
      // die Feder startet sofort (UI-Thread), der React-Render des neuen Ankers darf unterbrechen und nachziehen
      showAnchor(next, true);
      goAnchor(next);
    },
    [showAnchor, goAnchor],
  );
  // r13-kk1: to `date` the way ‹ › page; beyond the mounted neighbours the track goes there with the commit that mounts the page
  // (alignOnCommit), never onto an empty page. „Aktuelle KW“/T (Konzept §5: the hour in view) also scroll the body to now
  const jumpTo = useCallback((date: IsoDate) => {
    const p = pageIndexOf(shownRef.current.mode, shownRef.current.origin, date);
    if (shownRef.current.mode === wantedModeRef.current && Math.abs(p.index - settledRef.current) > 1) alignOnCommitRef.current = true;
    else showAnchor(date, true);
    goAnchor(date);
  }, [showAnchor, goAnchor]);
  const scrollToNowRef = useRef<() => void>(() => undefined);
  const goToToday = useCallback(() => {
    jumpTo(todayRef.current);
    requestAnimationFrame(() => scrollToNowRef.current());
  }, [jumpTo]);
  // r14-wo (N224 question 10, E5; requirements 1 and 2): the calendar's week in view is the week of its first day shown (the
  // wanted anchor and view, as paging reckons); a switch that hands it another week keeps day, 3 days or week and begins there –
  // today when it lies in that week, else its Monday. Urgent, not a transition like paging, and the track does not move: the new
  // week's page takes the place the track rests at (a new origin, as a switch of day | 3 days | week does), in stages – the visible
  // page in the commit of the navigation, its neighbours after it (D15). A moved track came a frame late in the web (scheduleOnUI
  // runs in the next frame): one frame of the old week. The detail card and the preview of creating closed with the switch already
  // (transient layers); the selection stays (fs5).
  useEffect(
    () =>
      registerWeekView('calendar', {
        read: () => calendarWeekInView(wantedModeRef.current, wantedAnchorRef.current),
        show: (week) => {
          const next = calendarAnchorFor(week, todayRef.current);
          const shown = shownRef.current;
          wantedAnchorRef.current = next;
          if (shown.mode === wantedModeRef.current) {
            setOriginState({ mode: shown.mode, origin: realignOrigin(shown.mode, next, settledRef.current) });
            setStageState((s) => ({ key: s.key, stage: 0 }));
          } else alignOnCommitRef.current = true;
          setTrayOffset(0);
          setAllDayExpanded(false);
          setAnchor(next);
        },
      }),
    [],
  );
  // Wischen mit dem Finger: die Feder läuft schon im UI-Thread, hier nur der Anker (Wechsel offen: der Commit stellt die Spur)
  const onSwipe = useCallback(
    (dir: -1 | 1) => {
      // r14-gl5 (requirement 5, KP-5 a): the swipe's flow – from the release to the frame of the new week's commit (log off: nothing)
      startFlow('wischen', 'kalender');
      if (shownRef.current.mode !== wantedModeRef.current) alignOnCommitRef.current = true;
      goAnchor(addDays(wantedAnchorRef.current, dir * pageStep(wantedModeRef.current)));
    },
    [goAnchor],
  );
  const onPageSettled = useCallback((index: number) => setSettledIdx(index), []);
  // r13-u2 (U-E7): a drag closes the detail card – in the mobile web (grip mode) the card closes when the drag ends: until r14-ks the
  // block was dragged at its grip, which stood only at the selected block, and clearing the selection at the lift took the grip away
  // under the finger (RNGH: setPointerCapture on a removed element, the drag broke off); since then the hold lifts at the body and
  // the card is only veiled meanwhile (DetailCard's scroll-close leaves a running drag alone)
  const closeOnRelease = useRef(false);
  // r13-kd2: the landing places for the lifted item (set below, where they are computed) and the watch of Umschalt (mouse only)
  const publishDocksRef = useRef<() => void>(() => undefined);
  const stopModifiersRef = useRef<(() => void) | null>(null);
  const onGestureStart = useCallback(
    (kind: 'lift' | 'edge', itemId?: Id) => {
      // r13-kd6a: a pointer gesture ends a lift by the keyboard (the chip goes back to its place), like the board's grip; r13-kd4:
      // and the touch preview of creating (natively nothing else would discard it)
      listSortRef.current?.cancelKeySort();
      // r14-gf6 (picture 5): a lift also keeps any new preview away until it has landed (onRelease)
      if (kind === 'lift') holdCreateSpot(true);
      else dismissCreateSpot();
      // r13-w5: a lifted routine day is no stored item – the ghost takes it from here
      if (kind === 'lift') useGhostStore.getState().setStandIn(itemId ? routineRef.current.byId.get(itemId) : undefined);
      // R13-KD2-B2: meanwhile the card steps out of sight – it lay over the target and hid the landing place
      if (kind === 'lift' && dragRef.current?.mode === 'grip') {
        closeOnRelease.current = true;
        veilDetailCard(true);
      } else closeDetailCard();
      if (kind !== 'lift') return;
      // r13-kd2 (KV-10): the landing places now know the dragged item (its height, its clock time); Umschalt sets only the range –
      // a change re-publishes them and names the target anew (once per key, never per frame)
      liftedRef.current = itemId;
      rangeOnlyRef.current = false;
      stopModifiersRef.current?.();
      stopModifiersRef.current =
        dragRef.current?.mode === 'mouse'
          ? watchModifiers((m) => {
              if (rangeOnlyRef.current === m.shift) return;
              rangeOnlyRef.current = m.shift;
              publishDocksRef.current();
              const snap = lastSnapRef.current;
              if (snap) onSnapTarget(...snap);
            })
          : null;
      publishDocksRef.current();
    },
    [onSnapTarget],
  );
  const onLockedDrop = useCallback((_id: Id, reason: 1 | 2) => useAppStore.getState().showToast(reason === 2 ? ROUTINE_DAY_TIMED_TOAST : ROUTINE_DAY_LOCK_TOAST), []);
  // r14-kl (N224 question 7, E3, requirement 4): dropped on „Löschen“ – deleted without a question, „Rückgängig“ in the toast
  // (the store's deleteItem, as the board's zones and the phone's bar); the ghost keeps a copy while the item leaves the store
  const onDeleteDrop = useCallback((id: Id) => {
    const item = useAppStore.getState().items[id];
    if (!item) return false;
    useGhostStore.getState().setVanishing(item);
    return useAppStore
      .getState()
      .deleteItem(id)
      .then(() => !useAppStore.getState().items[id]);
  }, []);
  // a series element asks as on every other way of the calendar today: a routine day „Nur <Tag> · Ab hier beenden · Ganze Routine“
  // (askRoutineDelete), a week item of a series the bin's question with its ways (askDeleteItem) – in the middle of the window
  const onDeleteAsk = useCallback((id: Id) => {
    const routine = routineRef.current.byId.get(id);
    if (routine) return askRoutineDelete(routine.routineDay);
    const item = useAppStore.getState().items[id];
    if (!item) return;
    if (hasRule(item)) askDeleteItem(id, undefined);
    else void useAppStore.getState().deleteItem(id);
  }, []);
  // r14-kl: the „Löschen“ bar, measured by the controller at the lift
  const deleteBarRef = useAnimatedRef<Animated.View>();
  // r13-w5 (W5 requirement 3): a tap on a routine day opens its card (it is no stored item: no selection, no details, no address)
  const onSelectBlock = useCallback((id: Id) => {
    if (routineRef.current.byId.has(id)) return openRoutineCard(id);
    onSelectRef.current(id);
  }, []);
  // r14-ka2 (E15, requirements 1, 3 and 4): the drawer's state in this session – closed at the start; `drawerHeld` keeps its
  // content mounted while an item lifted in it is dragged after it glided away (its gesture lives there, RNGH: a removed element
  // loses the pointer capture), until the drag has ended (onRelease)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerHeld, setDrawerHeld] = useState(false);
  // the user opened or closed the drawer since the tray became the drawer (trayAfterSwitch: only then its state carries back)
  const [drawerChosen, setDrawerChosen] = useState(false);
  const onDrawerAway = useCallback(() => {
    setDrawerHeld(true);
    setDrawerOpen(false);
    setDrawerChosen(true);
  }, []);
  // r14-mt (E26): held and let go without a move after the drawer glided away – it comes back, the item's menu opens at it
  const onDrawerBack = useCallback(() => setDrawerOpen(true), []);
  const onRelease = useCallback(() => {
    holdCreateSpot(false);
    setPinnedId(undefined);
    setPinnedRoutine(undefined);
    setDrawerHeld(false);
    // r13-kd2: after the landing (the drop has read both): no dragged item, no Umschalt watch
    liftedRef.current = undefined;
    rangeOnlyRef.current = false;
    stopModifiersRef.current?.();
    stopModifiersRef.current = null;
    lastSnapRef.current = null;
    // the joint starts belong to the dragged item – the next lift measures without them (a cancelled drag changes no data,
    // nothing else would publish them away)
    publishDocksRef.current();
    if (closeOnRelease.current) {
      closeOnRelease.current = false;
      closeDetailCard();
    }
    // the card is closed now (in the same batch): lifting the veil shows nothing of it
    veilDetailCard(false);
  }, []);

  // r13-kd6a (R13-KD6A-B3): the tray's scroll containers – a sorting chip's place follows their scroll, the controller scrolls them
  const traySideRef = useAnimatedRef<Animated.ScrollView>();
  const trayRowRef = useAnimatedRef<Animated.ScrollView>();
  const trayStripRef = useAnimatedRef<Animated.ScrollView>();
  const trayScrollRefs = useMemo(() => ({ side: traySideRef, row: trayRowRef, strip: trayStripRef }), [traySideRef, trayRowRef, trayStripRef]);
  const drag = useCalendarDrag({
    onDrop,
    onResize,
    onSnapTarget,
    onEdgeFlip,
    onSwipe,
    onRelease,
    onTap: onSelectBlock,
    onPageSettled,
    onCreateDrag,
    onGestureStart,
    onLockedDrop,
    onScrollBegin: closeCardAndSpot,
    onSwipeBegin: dismissCreateSpot,
    trayScrollRefs,
    deleteBarRef,
    onDeleteDrop,
    onDeleteAsk,
    onDrawerAway,
    onDrawerBack,
  });
  dragRef.current = drag;

  // Neuer Ursprung (siehe `realign` oben) festhalten – vor dem Zeichnen, die Spur selbst bleibt stehen
  useLayoutEffect(() => {
    if (!realign) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- der im Rendern errechnete Ursprung wird einmal festgehalten (sonst rechnete jedes Blättern ihn neu)
    setOriginState({ mode, origin });
  }, [realign, mode, origin]);
  // Ansichtswechsel (D15) während einer noch laufenden Blätter-Feder: die Feder endet sofort auf ihrem Ziel – das ist die Seite der
  // neuen Ansicht (realignOrigin). Die neue Ansicht steht damit im ersten Bild an ihrer Stelle, statt die letzten Pixel der
  // Wochen-Feder als volle Tagesseite nachzugleiten (die Tagesspalten füllen ihre Seite sofort, DayColumn)
  const viewModeSeen = useRef(mode);
  useLayoutEffect(() => {
    if (viewModeSeen.current === mode) return;
    viewModeSeen.current = mode;
    dragRef.current?.goPage(curIdx, false);
  }, [mode, curIdx]);
  // Geblättert, während der Ansichtswechsel noch offen war (showAnchor ließ die alte Spur stehen): sobald die gewollte Ansicht im
  // Bild steht, sofort auf die Seite des Ankers – auch wenn Ansicht und Anker in getrennten Commits ankommen; erledigt, wenn der
  // gewollte Anker angekommen ist
  useLayoutEffect(() => {
    if (!alignOnCommitRef.current || mode !== wantedModeRef.current) return;
    dragRef.current?.goPage(curIdx, false);
    if (anchor === wantedAnchorRef.current) alignOnCommitRef.current = false;
  }, [mode, curIdx, anchor]);

  // Stufen weiterschalten (D15): je Bild eine Stufe, unterbrechbar – ein schneller zweiter Wechsel verwirft die alte Stufe
  const stageKeyKnown = stageState.key === stageKey;
  useEffect(() => {
    if (stage >= PAGE_STAGES) {
      // ohne Stufen (Tag): nur den Schlüssel merken, damit eine spätere Rückkehr zur Woche wieder gestuft beginnt
      // eslint-disable-next-line react-hooks/set-state-in-effect -- kein sichtbarer Wechsel, nur Buchführung der Stufe
      if (!stageKeyKnown) setStageState({ key: stageKey, stage });
      return;
    }
    const next = { key: stageKey, stage: stage + 1 };
    const id = requestAnimationFrame(() => startTransition(() => setStageState(next)));
    return () => cancelAnimationFrame(id);
  }, [stage, stageKey, stageKeyKnown]);

  const bodyRef = useRef<View>(null);
  const wrapRef = useRef<View>(null);
  // Mobile-Web, Anlegen per Zug (KAL-06): the page holds while a create drag runs – since r13-zh1 (ZH1-E1) by a listener on each
  // day's create layer (DayColumn Body), no longer on the whole body: a touch on a block, the axis or the all-day row scrolls
  // without waiting for the JS thread
  const zoom = useHourZoom({
    enabled: !rangesMode,
    hourHeight: settings.hourHeightPx,
    viewportHeight: bodyHeight,
    scrollRef: drag.scrollRef,
    scrollY: drag.scrollY,
    scrollNative: drag.scrollNative,
    targetRef: bodyRef,
    onCommit: (px) => void update({ hourHeightPx: px }),
    onPinchBegin: dismissCreateSpot,
  });
  // r14-kr1 (E55, SPEZ-N195 §9.4): the sideways wheel pages like ‹ › – and as they do it lets go of a chosen place (goAnchor)
  const gridRef = useRef<View>(null);
  useWeekWheel({ targetRef: gridRef, gestures: drag.ui, onStep: step });

  // r14-ka1 (E12, N224,
  // N235 Ansatz A R2): the ranges in a strip of 44 px at the touch, 36 with a mouse, in every format; the hours keep their 56 px.
  // Überholt durch E12 (r13-gk5, K3): from 768 px ONE axis for both views, as wide as the names and at least „GANZTÄGIG“.
  const axisW = rangesMode ? rangeStripWidth(drag.isTouch) : TIME_AXIS_W_HOURS;
  // r14-ka1 (E13, requirement 3): the short names, their turned lengths and each band's least height from them (the label and
  // 16 px); measured anew once the font or the syllables arrived (measureEpoch)
  const rangeLabels = useMemo(() => {
    void measureEpoch;
    return rangeLabelsFor(timeRanges, lazyHyphenate);
  }, [timeRanges, measureEpoch]);
  const rangeMins = useMemo(() => new Map([...rangeLabels].map(([id, l]) => [id, rangeLabelMinHeight(Math.max(l.shortW, l.short ? 0 : l.timeW))])), [rangeLabels]);
  const hourHeight = zoom.hourHeight;
  // r13-u2 (U-E7): the hour zoom closes the detail card
  const zoomSeen = useRef(hourHeight);
  useEffect(() => {
    if (zoomSeen.current === hourHeight) return;
    zoomSeen.current = hourHeight;
    closeDetailCard();
  }, [hourHeight]);
  const pxPerMin = hourHeight / 60;
  // Nachbesserung r14-gf7 (R14-GF7-B1, G1; grobes Kriterium, N215-6): where the pair floats
  // (touch, and below 768 px the mouse too) the body keeps the board's room below its grid (fabScrollReserve: the pair's foot, its
  // size, 16 px air) – in the scroll content only, the way Google's calendar and the board keep their floating button's room:
  // what lies under the pair at rest scrolls clear above it (before r14-gf7 a block there lay under it for good: nothing
  // scrolled). Sammelrunde Los 1.0.1 (R14-GF7-B4, major): the grid keeps the whole body height – „Zeitbereiche“ fill it as
  // before. Taking the room from the grid's height over the whole width (the Nachbesserung) cost every band a fifth at the iPad
  // across (1180 × 820): six blocks went behind „+ 2 weitere“ and most load lines lost their text, for a pair that covers one or
  // two day columns. The grid (bands, day columns, axis, hits) ends at the body's foot; only the scroll content takes the room.
  // the safe area below (home indicator); without a provider (component tests) none – as the board's
  const insetBottom = useContext(SafeAreaInsetsContext)?.bottom ?? 0;
  const fabRoom = narrow || drag.isTouch ? fabScrollReserve(insetBottom) : 0;
  // r14-kl (requirement 2, (g)): the delete bar stands at the pair's place while something is lifted – where no pair keeps its room
  // (the mouse from 768 px) the scroll content gains the same room for that time only (BarRoom), so the last hour scrolls clear
  // above the bar; at rest nothing changes there. R14-KL-B2: only a content that scrolls at rest (contentWithBarRoom)
  const barRoom = fabRoom > 0 ? 0 : fabScrollReserve(insetBottom);
  // r14-ka1: „+ Bereich“ stands at the strip's end (Attrappe A). Nachbesserung (R14-KA1-B1, G1; grobes Kriterium (d) „Blöcke wie
  // vorher“): the bands fill the body's height as before – taking the button's room from their height (the build) cost every band
  // 32 to 48 px, and evening cells showed „+ 2 weitere“ without a single block. Where the pair floats (touch, narrow) the button lies
  // below the last band in the pair's room of the scroll content (no scroll it did not have). With the mouse from 768 px there is no
  // such room: a room below the bands made „Zeitbereiche“ scroll at rest (R14-KL-B2, KV-08), one inside the last band took the
  // others its few px wherever that band is short for its short name (Robin's „Abendaktivität“ at 1024 × 768: 23 px) – there the
  // button stands at the strip's head, in the date bar's cell above it (addInHead), where it stood before r14-ka1.
  // Sammelrunde Los 1.0.2-B (R14-KA1-B7, V098, G1 Einheit): one place for every pointer
  // that is seen at rest and takes the bands no height – the date bar's cell above the strip, at the touch a 44 × 44 target in the
  // strip's 44 × 48 (below the last band it lay under the window's edge in every touch format: the bands fill the window). Only
  // the phone's low row (844 × 390: day heads 32 px, too low for 44) keeps it at the strip's end
  const addInHead = !low;
  const addRangeH = drag.isTouch ? TOUCH_TARGET_MIN : RANGE_ADD_H;
  const addRangeRoom = addInHead ? 0 : RANGE_ADD_GAP + addRangeH;
  const sectionsLayout = useMemo(() => layoutTimeRanges(timeRanges, bodyHeight - 2 * BAND_OFFSET, rangeMins), [timeRanges, bodyHeight, rangeMins]);
  const bandsFoot = Math.max(bodyHeight, sectionsLayout.totalHeight + 2 * BAND_OFFSET);
  // the grid holds the button (natively a press outside its parent's bounds would not arrive); the scroll content keeps the pair's
  // room below the bands as before, so where the pair floats the button costs no scroll at all
  const gridContentHeight = rangesMode ? Math.max(bandsFoot, sectionsLayout.totalHeight + 2 * BAND_OFFSET + addRangeRoom) : 24 * hourHeight;
  const scrollContentHeight = rangesMode ? Math.max(gridContentHeight, bandsFoot + fabRoom) : gridContentHeight + fabRoom;
  // Breite: im Web die Zielbreite der Route (areaWidth, Runde 11c) – die Details gleiten auf und zu, der Kalender rechnet im selben
  // Rendern mit dem Ziel (Seitenleiste offen ↔ Schiene, Spaltenbreiten aufgeschoben), statt erst die gemessene Zwischenbreite zu
  // übernehmen (vorher: Details ohne Übergang, Tagesspalten sprangen in einem Frame 147 → 98 px und glitten dann auf 126). Nativ
  // gemessen (Peer-Befund 10); bis zur ersten Messung die Zielbreite bzw. Fenster minus Inspector in-flow. r13-g6 (G6-E1,
  // N083/V408): the details stand RIGHT of the calendar (DetailsSide in the route, the hull after it) – from the left tray bar |
  // grid | details; the grid gives its room from the right, its left edge and the tray bar stay (r12s/p08 to r13-g5 the details
  // stood on the left and the bar lay between them and the grid) (the route always passes areaWidth; without it the whole window)
  const targetW = Math.max(1, areaWidth ?? width);
  // r14-gl1 (Paket GL1 requirement 6, G-E7): natively the same rule as on the web – the route's width (the window less the safe sides
  // and the panel, core/layout/viewWidth) in the commit that opens the panel; onLayout is a check that counts only beyond 1 px for
  // this very rule (split view, Stage Manager). Before: the measured width of the last layout – the days were laid out once more for
  // the old width while the panel already stood in the flow (1366 across: 153.3 px a day, then 133.9 px after onLayout).
  const fullW = Platform.OS === 'web' ? targetW : viewWidthOf(targetW, layoutW);
  /** The committed rule for the wrap's onLayout (natively: the layout comes after the commit). */
  const calRuleRef = useRef(targetW);
  useLayoutEffect(() => {
    calRuleRef.current = targetW;
  }, [targetW]);
  // r14-ka2 (E15, N214, N224, N235 Wahl A, Frage 3; core/layout/calendarSidebar trayPlace): the tray stands BESIDE as the
  // bar while every day of the shown view keeps 110 px next to it, else as the DRAWER from the left over the grid; in the phone's
  // operation always the drawer. fullW is the width beside in-flow details and includes the bar – the decision never acts back on
  // its input. Decided on the width AFTER the glide (web: the route's target; native: the measured width; see areaTargetWidth),
  // in the same commit as the selection, so the bar glides shut with the details hull. Überholt durch r14-ka2: ab 1280 px im
  // Querformat (sidebarPossible), sonst als Zeile oben; der Ort „Kopf“ und die gepinnte Zeile neben den Details (`rowPinned`).
  const decisionW = Platform.OS === 'web' ? Math.max(1, areaTargetWidth ?? targetW) : fullW;
  // r12fs/fs3 Anf. 1 (N056 point 9, V291
  //): in the web a classic scrollbar of the day body takes width inside the scroll area – the day columns of the
  // body were narrower than those of the date bar and the all-day row above. The bar is measured (before the paint, then by a
  // ResizeObserver when it comes or goes or the browser zoom changes it) and the columns are computed without it; date bar and
  // all-day row keep a joint of its width on the right, in `ground` (Board pattern P11-B7, as Google Calendar). Native: 0.
  // R13-GK5-B1: the lane stays while nothing scrolls (SCROLL_AREA_STABLE) – both views measure the same width
  const barW = useScrollbarWidth(drag.scrollRef, measured);
  // r14-sl1 (E17 a, d): in the chosen stage, else the narrower one that fits, else the drawer (in the chosen stage); Nachbesserung
  // R14-SL1-G7: every day keeps 110 px on the screen – the bar's lane counts
  const placed = trayPlace({ windowWidth: width, width: decisionW, axisWidth: axisW, dayCount: days.length, phone: narrow, stage: trayWant ?? trayStage, lane: barW });
  const place: TrayPlaceKind = placed.place;
  // r14-sl1: the stage shown, as a plain value (the React Compiler keeps the object `placed` out of closures and later reads); and
  // whether the wide stage would stand beside – computed here, before the memoized callbacks below read `days` (a call with the
  // view's values after them counts for the React Compiler as a later change of `days`)
  const trayShownStage: 'narrow' | 'wide' = placed.stage === 'wide' ? 'wide' : 'narrow';
  // r14-sz: the width value shown (a stage or the dragged px), as a plain value too
  const trayShownValue: 'narrow' | 'wide' | number = typeof placed.shown === 'number' ? placed.shown : placed.shown === 'wide' ? 'wide' : 'narrow';
  const trayBarW: number = placed.width;
  // r14-sz (requirement 1, E17 d): the tray's edge – its snap points (narrow, 48-px steps, 384, never a day under 110 px) and the
  // store of a snapped width (narrow, wide or px, per device and class)
  // (the snap points as a plain call: the React Compiler memoizes it and keeps `days` out of a manual dependency list)
  const traySnapList = traySnaps({ windowWidth: width, calendarWidth: decisionW, axisWidth: axisW, dayCount: days.length, lane: barW });
  // Nachbesserung r14-sz (R14-SZ-B5): the drawer's edge as well – narrow, 48-px steps, 384, at most the drawer's own limit
  const trayDrawerSnapList = trayDrawerSnaps(width);
  const commitTrayWidth = useCallback(
    (w: number) => {
      if (trayClass) setPanelWidth('tray', trayClass, trayValueOf(w, width));
    },
    [trayClass, width],
  );
  const trayToggleName = trayShownStage === 'wide' ? trayToggleLabel('wide') : trayToggleLabel('narrow');
  const trayWideFits = place === 'drawer' || trayPlace({ windowWidth: width, width: decisionW, axisWidth: axisW, dayCount: days.length, phone: narrow, stage: 'wide', lane: barW }).stage === 'wide';
  // the in-flow details take their room now (at least 320 px; safe areas are less) – a change of place by them alone is theirs
  const inflowDetails = width - decisionW >= 200;
  // Nachbesserung r14-sl1 (R14-SL1-G1): the room the details take in the same window – their new stage („Leiste breiter“) moves the
  // tray as their opening does; so does the bar's lane once measured (P08-B15: the details never make anything appear over the grid)
  const detailsRoom = Math.round(width - decisionW);
  // Requirement 7 (Lage halten) and P08-B15: when the place changes, what was shown stays shown – an open bar turns into an open
  // drawer when the iPad turns, and back – unless the in-flow details alone moved the tray: then the drawer stays closed and the
  // stored bar returns when they close (trayAfterSwitch). Adjusted during the render: no commit with the tray's content unmounted
  // in between (the list keeps its scroll); the bar's stored choice follows in an effect (collapsedNext shows it meanwhile).
  const [placeSeen, setPlaceSeen] = useState({ place, inflow: inflowDetails, room: detailsRoom, w: width, lane: barW });
  const [collapsedNext, setCollapsedNext] = useState<boolean | undefined>(undefined);
  const storedCollapsed = collapsedNext ?? trayCollapsed;
  if (placeSeen.place !== place) {
    const byDetails = placeSeen.inflow !== inflowDetails || (placeSeen.w === width && placeSeen.room !== detailsRoom) || placeSeen.lane !== barW;
    const next = trayAfterSwitch({ from: placeSeen.place, to: place, cause: byDetails ? 'details' : 'other', collapsed: storedCollapsed, drawerOpen, drawerChosen });
    setPlaceSeen({ place, inflow: inflowDetails, room: detailsRoom, w: width, lane: barW });
    if (next.drawerOpen !== drawerOpen) setDrawerOpen(next.drawerOpen);
    if (next.collapsed !== storedCollapsed) setCollapsedNext(next.collapsed);
    if (drawerChosen) setDrawerChosen(false);
  }
  useEffect(() => {
    if (collapsedNext === undefined) return;
    if (collapsedNext !== trayCollapsed) setTrayCollapsed(collapsedNext);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the stored choice arrived: the bridge for its one commit ends
    else setCollapsedNext(undefined);
  }, [collapsedNext, trayCollapsed, setTrayCollapsed]);
  const sideOpen = place === 'bar' && !storedCollapsed;
  // The bar's content stays mounted while it glides shut (r12s/p08 requirement 8: open or none); the hull takes the drawer's form
  // only once the bar has glided shut – opening the in-flow details at 1366 px glides the bar away as before, then the closed
  // drawer waits beyond the edge. An open drawer (the iPad turned with the bar open) takes its form at once, with the same list.
  const sideContent = useLingerWhileGliding(sideOpen);
  const hullAsDrawer = place === 'drawer' && (drawerOpen || !sideContent);
  const drawerShownNow = hullAsDrawer && drawerOpen;
  const drawerContent = useLingerWhileGliding(drawerShownNow, DRAWER_LINGER_MS);
  const hullContent = hullAsDrawer ? drawerContent || drawerHeld : sideContent;
  // r14-sl1 (E17 d): the content in the shown stage – narrower only once the bar has glided there (the wider list is clipped meanwhile)
  const hullInnerW = useWiderWhileGliding(hullAsDrawer ? trayDrawerWidth(width, trayShownValue) : trayStageWidth(width, trayShownValue));
  // the one handle (TrayToggle): beside it opens and closes the bar by the stored choice, else the drawer in the session
  // (the place through a ref: the callback stays the same while the place changes, the handle in the phone's bar keeps its node)
  const placeRef = useRef<TrayPlaceKind>(place);
  useLayoutEffect(() => {
    placeRef.current = place;
  }, [place]);
  const toggleTray = useCallback(() => {
    if (placeRef.current === 'bar') {
      setCollapsedNext(undefined);
      setTrayCollapsed(!(useAppStore.getState().settings.trayCollapsed ?? narrow));
    } else {
      setDrawerOpen((open) => !open);
      setDrawerChosen(true);
    }
  }, [narrow, setTrayCollapsed]);
  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    setDrawerChosen(true);
  }, []);
  // the details on the drawer's side close it by themselves – no choice of the user's (DrawerYield)
  const yieldDrawer = useCallback(() => setDrawerOpen(false), []);
  // the drag controller knows the open drawer (its rectangle is the tray then; a lifted item outside it lets it glide away) – the
  // controller sets its `drawerShown` from this, the drawer's transform follows
  const { drawerShown, publish: publishDrag } = drag;
  useLayoutEffect(() => publishDrag({ drawerShown: drawerShownNow ? 1 : 0 }), [drawerShownNow, publishDrag]);
  // r14-ak (E62 „Verwerfen“): another page, view, grid or hour height, or the drawer over the days – a chosen place goes with its
  // ring, in the same paint (never a bar without its ring; paging and a swipe let go of it before they move: goAnchor, onSwipeBegin)
  useLayoutEffect(() => dismissCreateSpot(), [days, rangesMode, hourHeight, drawerShownNow]);
  // Esc closes the open drawer (requirement 3); a lift's own Esc stands above it while it runs. Passive like the detail card: the
  // drawer holds no keys – Space still lifts a chip in it to sort (r13-kd6a), the calendar's keys still act
  useEscapeLayer(drawerShownNow, closeDrawer, { passive: true });
  // r13-kd4: what creating reads when it runs (createFlow.ts); the colour of the drawn span's preview is the new item's column
  const trayShown = sideOpen || drawerShownNow;
  const trayIds = trayColumns.map((c) => c.id);
  // (the tray's week computed here: handing over `trayWeek` itself made the React Compiler give up on publishGeometry)
  useLayoutEffect(() => {
    createCtx.current = {
      columnIds: trayIds,
      firstId: columns[0]?.id,
      trayShown,
      openTray: toggleTray,
      // r14-al2 (E51): the filter no longer chooses the column – a new item in the tray that it would hide shows all
      revealInTray: (id) => {
        if (filter !== 'all' && filter !== id) setFilter('all');
      },
      days,
      trayWeek: addWeeks(isoWeekOf(anchor), trayOffset),
      today,
      touch: drag.isTouch,
    };
  });
  // r14-kr3 (E58): the menu „Ansicht“ counts the done items of the period shown here
  useEffect(() => registerCalendarPeriod(() => createCtx.current), []);
  const createColorKey = allColumns.find((c) => c.id === createColumnNow({ columnIds: trayIds, firstId: columns[0]?.id }))?.colorKey ?? 'blue';
  const sideTargetW = sideOpen ? placed.width : 0;
  const sideW = useValueAfterPaint(sideTargetW);
  // (the day body's scroll bar `barW`: above, with the tray's place)
  // Zielbreite statt Messung: die Seitenleiste wächst bzw. schrumpft per Übergang – gemessen käme jede Zwischenbreite als
  // eigenes Rendern (das „Ruckeln“ beim Aus- und Einklappen der Ablage). Die Tagesspalten selbst folgen der gleitenden Leiste in jedem Frame
  // (flex in der Seite, DayColumn – keine Lücke, keine Nachbarwoche im Bild); aufgeschoben rendert nur ihr Inhalt (Blockbreiten),
  // der per Übergang nachgleitet. Details und Seitenleiste gleiten mit derselben Dauer und Kurve: schließt die Leiste beim Öffnen
  // der Details (K06), ändert sich die Breite des Rasters stetig (147 → 133 px je Tag), ohne Sprung.
  // Both widths one painted frame after the commit that changes them (fullW from the route's panel.width, sideW): the column
  // width then changes in ONE commit – with the target width of the bar it changed twice (Esc: 133 → 98 → 147 px, a wasted
  // relayout of all pages in the Esc commit that made it 70 ms long; Chrome dates a transition that starts in a long frame back
  // to the frame's begin – measured first step 51–65 % instead of 6 %).
  // Vor dem ersten Bild gilt der Zielwert sofort (sonst zöge die Messung vor dem Zeichnen erst nach dem Zeichnen nach, D14)
  const calTarget = Math.max(1, fullW - sideW - barW);
  const calDeferred = useDeferredValue(calTarget);
  // r14-gl1: natively no deferred day width – the panel stands in the flow in the same commit (no glide), a deferred width laid the
  // days out once more for the old width in the narrower box first (the panel over the right days for a frame)
  const calW = settled && Platform.OS === 'web' ? calDeferred : calTarget;
  const columnWidth = Math.max(1, (calW - axisW - 1) / days.length);
  // r14-gl1 (Paket GL1 requirement 6): the day width of each render in the general window (keyed) – a width the calendar laid out
  // for between the panel's commit and its onLayout shows as a key of its own (tests/components/leisteBreite.test.tsx)
  useRenderProbe('CalendarColumns', 'window', String(Math.round(columnWidth * 10) / 10));
  // Nachbarseiten übernehmen eine neue Spaltenbreite einen Durchgang später (Runde 11c): Details auf/zu, Seitenleiste oder Fenster
  // ändern die Breite, sichtbar ist nur die aktuelle Seite. Ihre verborgenen Nachbarn rendern im nächsten Bild unterbrechbar nach
  // (ihre Spalten stehen per flex schon richtig, nur der Inhalt – Blockbreiten – folgt) – das Stundenraster rechnete sonst alle
  // Blöcke dreier Seiten in einem Commit. Ein Ansichtswechsel (andere Tageszahl) gilt für alle Seiten sofort.
  const [nearWidthState, setNearWidthState] = useState({ width: columnWidth, dayCount: days.length });
  const nearWidth = nearWidthState.dayCount === days.length ? nearWidthState.width : columnWidth;
  useEffect(() => {
    if (nearWidthState.width === columnWidth && nearWidthState.dayCount === days.length) return;
    const next = { width: columnWidth, dayCount: days.length };
    const id = requestAnimationFrame(() => startTransition(() => setNearWidthState(next)));
    return () => cancelAnimationFrame(id);
  }, [columnWidth, days.length, nearWidthState]);
  labelCtx.current = { days, sections: sectionsLayout.sections };
  rangeSectionsRef.current = sectionsLayout.sections;
  scrollToNowRef.current = () => {
    const now = nowMinutesLocal(new Date());
    let y: number;
    if (rangesMode) {
      const sec = sectionsLayout.sections.find((x) => now < x.toMin) ?? sectionsLayout.sections[sectionsLayout.sections.length - 1];
      y = sec ? Math.max(0, sec.top) : 0;
    } else y = Math.max(0, (now - 60) * pxPerMin);
    drag.scrollRef.current?.scrollTo({ y, animated: true });
  };

  const { swipeWidth } = drag;
  useEffect(() => {
    swipeWidth.value = columnWidth * days.length;
  }, [swipeWidth, columnWidth, days.length]);


  // Ganztägig-Zeile: zwei nebeneinander und „+n“; in schmalen Spalten untereinander; aufgeklappt alle untereinander (Plan §6.4
  // „+ n weitere“). Am Touch ist „+n“ ein 44-px-Ziel (Plan §7.2). Höhe und Form rechnet allDayRowLayout für alle Tage gleich:
  // zugeklappt nach dem vollsten Tag des ganzen Bestands (allDayReserve, hängt nicht an der Woche – Blättern ändert die Höhe nicht),
  // aufgeklappt nach dem vollsten Tag der Seite (allDayMax)
  // r13-kf2 (Anf. 5a, KF-E5 A): in the hour view the range items stand in the all-day row too – counted by the same stock rule,
  // their range's name a line below the title where the row has two lines (hourRowMeta, the one rule for AllDay as well)
  const rangeRow = !rangesMode;
  useLayoutEffect(() => {
    hourViewRef.current = rangeRow;
  }, [rangeRow]);
  const inAllDay = useCallback((i: Item) => {
    const p = precisionOf(i);
    return p === 1 || (rangeRow && p === 2);
  }, [rangeRow]);
  const rangeNameOf = useMemo(() => (rangeRow ? new Map(timeRanges.map((r) => [r.id, r.name])) : undefined), [rangeRow, timeRanges]);
  /** 1 = the range's name takes one of the item's lines, at most `lines` (undefined = the open row), in a slot `slot` wide. */
  const rowMeta = useCallback((i: Item, lines: number | undefined, slot: number) => (hourRowMeta(i, rangeNameOf, lines, rangeNameFits(slot)).line ? 1 : 0), [rangeNameOf]);
  const allDayMax = useMemo(() => days.reduce((n, date) => Math.max(n, (byDay.get(date) ?? []).filter(inAllDay).length), 0), [days, byDay, inAllDay]);
  const stockReserve = useMemo(() => mostPerDay(Array.from(stockByDay.values(), (list) => list.reduce((n, i) => (inAllDay(i) ? n + 1 : n), 0))), [stockByDay, inAllDay]);
  // Sammelrunde Los 1.0.2-B (R14-KA1-B3, G4 Ruhe; Attrappe A 844 × 390: one row): in the phone's low row (below 500 px high) the
  // collapsed row holds the shown page's fullest day, not the stock's – at 844 × 390 the stock's reserve kept 84 of 390 px for a
  // single row of chips (55 px empty, the grid 170 px). There paging may change the row's height (as Google's calendar on the
  // phone); everywhere else it never does (Anf. 8)
  const allDayReserve = low ? allDayMax : stockReserve;
  // r13-u2 (U-E6, requirement 2): all-day items grow with their title. The collapsed row holds the most lines an all-day title of
  // the STOCK takes (like allDayReserve: paging never changes the row, Anf. 8), measured at the column width of the calendar's
  // rest layout – the window with its tray bar where the window allows one, without the details panel: opening the panel or
  // closing the bar never moves the grid (P08-B15); a narrower item cuts with „…“ instead. At most what fits into ALL_DAY_SHARE of
  // the window (the row is chrome above the scrolling grid; the card shows the whole title).
  // (r14-ka2: the tray's place in the rest layout by the same rule – beside where it fits, a drawer takes no width)
  const restPlace = trayPlace({ windowWidth: width, width, axisWidth: axisW, dayCount: days.length, phone: narrow, stage: trayWant ?? trayStage, lane: barW });
  const restColumnWidth = Math.max(1, (width - (restPlace.place === 'bar' ? restPlace.width : 0) - barW - axisW - 1) / days.length);
  const stackedRow = restColumnWidth < ALL_DAY_STACK_BELOW;
  const allDayBudget = allDayLineBudget(height, stackedRow && allDayReserve >= 2 ? 2 : 1, ALL_DAY_SHARE, ALL_DAY_PAD_Y, ALL_DAY_GAP, COMPACT_METRICS);
  const allDayLines = useMemo(() => {
    void measureEpoch;
    let most = 1;
    for (const list of stockByDay.values()) {
      const allDayList = list.filter(inAllDay);
      if (allDayList.length === 0) continue;
      // the all-day items before the range items, as the row shows them (sortHourAllDay)
      if (rangeRow) allDayList.sort((a, b) => precisionOf(a) - precisionOf(b));
      const cell = allDayCellLayout(restColumnWidth, allDayList.length, false, stackedRow, drag.isTouch, 'row');
      for (const it of allDayList.slice(0, cell.shown)) {
        const meta = rowMeta(it, allDayBudget, cell.slotWidth);
        const size = compactItemSize(it, cell.slotWidth, { docs: (docCounts.get(it.id) ?? 0) > 0, labels, cap: Math.max(1, allDayBudget - meta), meta: meta === 1 });
        most = Math.max(most, size.lines + meta + (size.labelLine ? 1 : 0)); // r13-kd3: a label's own line counts like the range's name
        if (most >= allDayBudget) return allDayBudget;
      }
    }
    return most;
  }, [stockByDay, restColumnWidth, stackedRow, drag.isTouch, docCounts, labels, allDayBudget, measureEpoch, inAllDay, rangeRow, rowMeta]);
  // expanded („+ n weitere“): the page's tallest day, its items one below the other at their own lines
  const allDayOpenHeight = useMemo(() => {
    if (!allDayExpanded) return undefined;
    void measureEpoch;
    let most = 0;
    for (const date of days) {
      const list = (byDay.get(date) ?? []).filter(inAllDay);
      if (list.length === 0) continue;
      const cell = allDayCellLayout(columnWidth, list.length, true, false, drag.isTouch, rangeRow ? 'hours' : 'ranges');
      const sum = list.reduce((h, it) => h + compactItemSize(it, cell.slotWidth, { docs: (docCounts.get(it.id) ?? 0) > 0, labels, meta: rowMeta(it, undefined, cell.slotWidth) === 1 }).height, 0);
      most = Math.max(most, sum + (list.length - 1) * ALL_DAY_GAP);
    }
    return most;
  }, [allDayExpanded, days, byDay, columnWidth, drag.isTouch, docCounts, labels, measureEpoch, inAllDay, rowMeta]);
  // R13-U2-B3: the collapsed row's form (side by side or stacked) comes from the rest layout as its lines do – with the panel open
  // the hour grid's columns are 112.8 px at 1440 (under ALL_DAY_STACK_BELOW): stacking there gave two items of five lines (190 px
  // instead of 99) and the grid jumped 92 px down; now the narrower items cut with „…“ inside the same height
  const allDay = allDayRowLayout({ columnWidth: restColumnWidth, maxItems: allDayMax, touch: drag.isTouch, expanded: allDayExpanded, reserveItems: allDayReserve, lines: allDayLines, openHeight: allDayOpenHeight });
  const allDayOpen = allDay.open;
  const allDayH = allDay.height;
  const expandAllDay = useCallback(() => setAllDayExpanded(true), []);

  // (r14-ka2: no tray row at the top any more – its rows by the window's height, „+ n weitere“ and the hidden chips went with it)

  // Gepinnte Quelle: ein Block behält seine Seite (shownPages, dieselbe Instanz), ein Ablage-Chip bleibt in der Ablage-Liste
  const pinnedTray = pinnedItem && precisionOf(pinnedItem) === 0 && !trayItems.some((i) => i.id === pinnedItem.id) ? pinnedItem : undefined;
  const trayList = pinnedTray ? [pinnedTray, ...trayItems] : trayItems;

  // Elemente je Tag, getrennt nach Ganztägig (Stufe 1) und Tageskörper (Stufe 2/3). Die Listen bleiben je Datum dieselben, solange
  // ihr Inhalt gleich ist: beim Blättern und bei Änderungen an anderen Tagen rendern diese Spalten nicht neu (memo).
  const dayItemsPrev = useRef(new Map<IsoDate, { allDay: Item[]; timed: Item[] }>());
  const dayItems = useMemo(() => {
    const prev = dayItemsPrev.current;
    const same = (a: Item[], b: Item[]) => a.length === b.length && a.every((x, i) => x === b[i]);
    const out = new Map<IsoDate, { allDay: Item[]; timed: Item[] }>();
    const add = (date: IsoDate, list: Item[]) => {
      // r13-kd2 (CAL-21), r13-kd6b (KD6b-E1): the sections' order (board key, id; no column groups), the routine days after the
      // day's own items; r13-kf2 (Anf. 2 A): in the hour view the range items after the all-day items, by the range's start
      const own = list.filter((i) => precisionOf(i) === 1);
      const allDay = rangeRow ? sortHourAllDay(own, list.filter((i) => precisionOf(i) === 2), isRoutineDay, timeRanges) : sortAllDay(own, isRoutineDay);
      const timed = list.filter((i) => precisionOf(i) >= (rangeRow ? 3 : 2));
      const old = prev.get(date);
      out.set(date, { allDay: old && same(old.allDay, allDay) ? old.allDay : allDay, timed: old && same(old.timed, timed) ? old.timed : timed });
    };
    for (const date of shownDates) add(date, byDay.get(date) ?? NO_ITEMS);
    return out;
  }, [shownDates, byDay, rangeRow, timeRanges]);
  useEffect(() => {
    dayItemsPrev.current = dayItems;
  }, [dayItems]);
  // r13-k1 (K-E1): an all-day item whose title is edited lets its block's overlay reach below the all-day row, over the day body –
  // the row's clip reaches down over the body (sideways it still clips the neighbouring pages; its pages keep the row's height and
  // the room below lets every press through) and the header strip lies above the body. One way on every platform (R13-K1-B5: the
  // web's overflow-x: clip left the sheet cut at the row natively). r13-kd3: at the start and end of such an edit only those views
  // render (EditLift), never the calendar – a click opens a title (blockTap.ts).
  const allDayIds = useMemo(() => {
    const ids = new Set<Id>();
    for (const day of dayItems.values()) for (const it of day.allDay) ids.add(it.id);
    return ids;
  }, [dayItems]);

  // Landing places of the visible page's time ranges (r12fs/fs3 Anf. 2, FS-E8): per day and section the place below the last
  // block (core/layout/rangeSections, the measures and order of DayColumn), flat by day · sections + section, top in content
  // coordinates like the sections. Published to the drag controller whenever items, widths or ranges change – during a drag only
  // when the data changes (sync) or after paging (the pinned source counts no more). No measuring, a few dozen rectangles.
  // r13-kd2 (KV-10, CAL-02 reading C): the places know the dragged item from its lift on (not only after paging): it counts in no
  // section, the place is as tall as it will stand there, and an item with a clock time lands among the timed ones above, at the
  // time the drop gives it there (rangeDropTime; Umschalt: the range only, at the end) – rangeSlotRect, an outline over the block
  // standing there now; a full section's place is one block high over its last row (`over`). Computed at the lift, on Umschalt
  // and when items, widths or ranges change – never per frame; published to the controller without a render.
  // r13-kf2: the hour grid has no landing places (the range items stand in the all-day row), only the joints of the dragged block
  // r13-kd6b: the lists' sorting packs (sectionPacks.ts, the same heights) and the sections an item from elsewhere takes an index in
  const sectionPlan = useSectionPacks(drag, { enabled: rangesMode, sections: sectionsLayout.sections, days, dayItems, columnWidth, touch: drag.isTouch, docCounts, labels, allDay: { expanded: allDayOpen, stacked: allDay.stacked, rowLines: allDayLines, rangeNames: rangeNameOf }, measureEpoch });
  const insertsFor = sectionPlan.insertsFor;
  const docksFor = useCallback(
    (draggedId: Id | undefined, rangeOnly: boolean) => {
      const sections = sectionsLayout.sections;
      const n = sections.length;
      const size = days.length * n;
      const dockTops = new Array<number>(size).fill(0);
      const dockLefts = new Array<number>(size).fill(0);
      const dockWidths = new Array<number>(size).fill(0);
      const dockHeights = new Array<number>(size).fill(0);
      const dockSplits = new Array<number>(size).fill(0);
      const dockOvers = new Array<number>(size).fill(0);
      // r13-kd2 (R13-KD2-B3): the clock times at which the dragged item would start a joint lower, per day (day · 1440 + minute)
      const jointStarts: number[] = [];
      void measureEpoch;
      const dragged = draggedId ? (useAppStore.getState().items[draggedId] ?? routineDays.byId.get(draggedId)) : undefined;
      if (!rangesMode) {
        if (dragged) {
          // as long as the block it will be (DayColumn Block: its duration, else the default – r13-kd7 dragDuration)
          const dur = dragDuration(dragged, settings.defaultDurationMin);
          days.forEach((date, d) => {
            for (const m of hourJointStarts(dayItems.get(date)?.timed ?? NO_ITEMS, dragged, dur)) jointStarts.push(d * 1440 + m);
          });
        }
        return { dockTops, dockLefts, dockWidths, dockHeights, dockSplits, dockOvers, jointStarts, jointPx: BLOCK_JOINT_PX, insertPacks: [] };
      }
      // as the dragged item stands after a drop without a clock time: the range only (Umschalt, or it has none)
      const asRange = dragged && dragged.start ? { ...dragged, start: undefined, end: undefined } : dragged;
      const insertPacks = insertsFor(asRange && (rangeOnly || !dragged?.start) && !isRoutineDay(dragged) ? asRange : undefined, sections.map((s) => s.top + BAND_OFFSET));
      const sizeOf = (it: Item, slot: number, cap: number) => compactItemSize(it, slot, { docs: (docCounts.get(it.id) ?? 0) > 0, labels, cap }).height;
      days.forEach((date, d) => {
        if (n === 0) return;
        const timed = dayItems.get(date)?.timed ?? NO_ITEMS;
        const members = sectionMembers(draggedId ? timed.filter((it) => it.id !== draggedId) : timed, sections);
        sections.forEach((s, i) => {
          // r13-u2 (requirement 2): the blocks' heights from the one source (compactItemSize at the section's slot width, as the
          // day column draws them); the place as tall as the dragged item will stand there
          const list = members[i];
          const capOf = (it: Item, count: number) => sectionTitleCap(s.height, count, compactShowsTime(!!(it.start && it.end), sectionSlotWidth(columnWidth, count, RANGE_SECTION_METRICS)), RANGE_SECTION_METRICS);
          const at = dragged && !rangeOnly ? rangeDropTime(dragged, sections, i, settings.defaultDurationMin) : null;
          let r: DockRect;
          if (dragged && at) {
            const placed = { ...dragged, start: at.start, end: at.end, timeRangeId: undefined };
            const index = sectionIndexOf(list, placed);
            const after = [...list.slice(0, index), placed, ...list.slice(index)];
            const slot = sectionSlotWidth(columnWidth, after.length, RANGE_SECTION_METRICS);
            r = rangeSlotRect({ heights: after.map((it) => sizeOf(it, slot, capOf(it, after.length))), at: index, width: columnWidth, sectionHeight: s.height }, RANGE_SECTION_METRICS);
          } else {
            const slot = sectionSlotWidth(columnWidth, list.length, RANGE_SECTION_METRICS);
            const heights = list.map((it) => sizeOf(it, slot, capOf(it, list.length)));
            const plain = rangeDockRect({ heights, width: columnWidth, sectionHeight: s.height }, RANGE_SECTION_METRICS);
            r = asRange ? rangeDockRect({ heights, width: columnWidth, sectionHeight: s.height, dockH: sizeOf(asRange, plain.width, capOf(asRange, list.length + 1)) }, RANGE_SECTION_METRICS) : plain;
          }
          const k = d * n + i;
          dockTops[k] = s.top + BAND_OFFSET + r.top;
          dockLefts[k] = r.left;
          dockWidths[k] = r.width;
          dockHeights[k] = r.height;
          dockSplits[k] = r.split ? 1 : 0;
          dockOvers[k] = r.over ? 1 : 0;
        });
      });
      return { dockTops, dockLefts, dockWidths, dockHeights, dockSplits, dockOvers, jointStarts, jointPx: BLOCK_JOINT_PX, insertPacks };
    },
    [rangesMode, sectionsLayout, days, dayItems, columnWidth, docCounts, labels, measureEpoch, routineDays, settings.defaultDurationMin, insertsFor],
  );
  useLayoutEffect(() => {
    publishDocksRef.current = () => drag.publish(docksFor(liftedRef.current, rangeOnlyRef.current));
  }, [drag, docksFor]);
  useEffect(() => drag.publish(docksFor(liftedRef.current, rangeOnlyRef.current)), [drag, docksFor]);
  // R13-KD6B-B4 (requirement 5): a section opened during a drag takes the lifted item's index too (its insert, sectionInsertsOf)
  useEffect(() => useOpenSections.subscribe((s, prev) => void (s.open !== prev.open && liftedRef.current !== undefined && publishDocksRef.current())), []);
  useEffect(
    () => () => {
      stopModifiersRef.current?.();
      veilDetailCard(false);
    },
    [],
  );

  // Geometrie für den Hit-Test: Fensterkoordinaten der Flächen (measureInWindow), Abschnitte in Inhaltskoordinaten
  const trayRef = useRef<View>(null);
  const headerRef = useRef<View>(null);
  // r14-ka2: the phone's handle in its bar (topbarInline lead) and the split row the drawer covers (its rectangle untransformed)
  const trayLeadRef = useRef<View>(null);
  const splitRef = useRef<View>(null);
  // r14-ka2 (requirement 6): the grid's shift beside the details over it (GridShift), px – the day columns' hits move with it
  const gridShiftRef = useRef(0);
  // r14-sl1 (E17 d): the drawer in the tray's stage (the phone's: narrow), at most the window − 88 px
  const drawerW = trayDrawerWidth(width, trayShownValue);
  const publishGeometry = useCallback(() => {
    // r14-ak: the head or the body was laid out (the all-day row grew) – the bar of a chosen place follows its ring
    spotMoved();
    const measureWin = (ref: React.RefObject<View | null>) =>
      new Promise<{ x: number; y: number; w: number; h: number }>((resolve) => {
        if (!ref.current) return resolve({ x: 0, y: 0, w: 0, h: 0 });
        ref.current.measureInWindow((x, y, w, h) => resolve({ x, y, w, h }));
      });
    void Promise.all([measureWin(trayRef), measureWin(headerRef), measureWin(bodyRef), measureWin(trayLeadRef), measureWin(splitRef)]).then(([head, header, body, lead, split]) => {
      const sections = sectionsLayout.sections;
      // r14-ka2: on the phone the tray's target is the band from its handle in the bar to the calendar's head below (one row
      // across: the bar alone) – „Ziehen auf den Knopf legt zurück“, and the head beside it is as good a target (Fitts)
      let tray = head;
      if (lead.h > 0) {
        const top = head.h > 0 ? Math.min(lead.y, head.y) : lead.y;
        const bottom = head.h > 0 ? Math.max(lead.y + lead.h, head.y + head.h) : lead.y + lead.h;
        tray = { x: 0, y: top, w: Math.max(width, head.w), h: bottom - top };
      }
      drag.publish({
        days,
        dayCount: days.length,
        columnWidth,
        gridLeft: body.x + axisW + gridShiftRef.current,
        gridTop: body.y,
        gridHeight: body.h,
        allDayTop: header.y + dayHeaderH,
        allDayHeight: allDayH,
        allDayLeft: allDayItemLeft(!rangesMode),
        trayTop: tray.y,
        trayHeight: tray.h,
        trayLeft: tray.x,
        trayWidth: tray.w,
        // the drawer's place when open: the split row's left part (its transform never enters – a measurement mid-slide is right)
        drawerTop: split.y,
        drawerHeight: split.h,
        drawerLeft: split.x,
        drawerWidth: drawerW,
        timeRangesEnabled: rangesMode,
        sectionTops: sections.map((s) => s.top + BAND_OFFSET),
        sectionHeights: sections.map((s) => s.height),
        sectionFromMin: sections.map((s) => s.fromMin),
        sectionToMin: sections.map((s) => s.toMin),
        sectionCount: sections.length,
        sectionIds: sections.map((s) => s.id),
        pxPerMin,
        snapMinutes: settings.snapMinutes,
        // the auto-scroll's end: the whole scroll content, the pair's room included (as the board's rows, r13-g13) – a section
        // under the pair comes up above it during a drag (R14-GF7-B4)
        contentHeight: scrollContentHeight,
        // r14-kl: and while the delete bar stands where no pair keeps its room, the bar's room (BarRoom)
        barRoom,
      });
    });
  }, [drag, days, columnWidth, axisW, dayHeaderH, allDayH, rangesMode, settings.snapMinutes, sectionsLayout, pxPerMin, scrollContentHeight, barRoom, width, drawerW]);
  // r14-ka2 (requirement 6): the grid moved beside the details – its hits move with it
  const onGridShift = useCallback(
    (px: number) => {
      gridShiftRef.current = px;
      publishGeometry();
    },
    [publishGeometry],
  );

  // nach Breitenwechseln ein zweites Mal, wenn die Übergänge gelaufen sind – mitten im Gleiten gemessen lägen die Spalten daneben
  useEffect(() => {
    const t = setTimeout(publishGeometry, 50);
    const t2 = setTimeout(publishGeometry, WEB_TRANSITION_MS + 120);
    return () => {
      clearTimeout(t);
      clearTimeout(t2);
    };
  }, [publishGeometry, width, areaWidth, layoutW, bodyHeight, place, sideOpen, hullAsDrawer, oneRow]);

  // D14 (Eigentümer 2026-10-14: „verschiebt sich die Kalenderansicht nach unten auf Seitenhöhe“): erstes Bild = endgültiges Bild.
  // Web: bis nach dem ersten Bild sind Übergänge im Kalender aus – die Messung vor dem Zeichnen korrigiert Lagen, die sonst
  // sichtbar von der Schätzung zur echten Höhe glitten (Bänder, Abschnitte, Spaltenbreiten).
  useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    const wrap = wrapRef.current as unknown as HTMLElement | null;
    if (!wrap?.setAttribute) return;
    ensureSettleRule();
    wrap.setAttribute(SETTLE_ATTR, '');
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        wrap.removeAttribute(SETTLE_ATTR);
        setSettled(true);
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
      wrap.removeAttribute(SETTLE_ATTR);
    };
  }, []);
  // Maße vor dem ersten Bild (Web): Höhe des Tageskörpers synchron aus dem DOM (onLayout käme erst nach dem Zeichnen); die Breite
  // kommt im Web als Zielbreite von der Route (areaWidth). Die Seiten mit Bändern und Blöcken entstehen erst mit diesen Maßen
  // (`measured`) – kein doppelter Aufbau. Läuft nach jeder Maßänderung erneut, bis die Messung steht; alles vor dem Zeichnen.
  // Blättern ändert keine der Abhängigkeiten (feste Höhen von Ablage-Zeile und Ganztägig, Runde 11c) und löst hier nichts aus.
  useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    const body = bodyRef.current as unknown as HTMLElement | null;
    if (!body?.getBoundingClientRect) return;
    const h = body.getBoundingClientRect().height;
    if (h > 0) applyBodyHeight(h);
    // nur einmal: ein gleicher Wert mit schon wartendem (aufgeschobenem) Update rechnete den Kalender sonst synchron durch
    // eslint-disable-next-line react-hooks/set-state-in-effect -- einmalige Messung vor dem ersten Bild (D14)
    if (!measured) setMeasured(true);
  }, [measured, bodyHeight, allDayH, oneRow, applyBodyHeight]);

  // Start: 07:00 bzw. erster Zeitbereich sichtbar – beim Wechsel ins Stundenraster; der Zoom hält seinen Anker selbst
  // Vor dem ersten Zeichnen (kein sichtbarer Sprung); die zweite Setzung nach 30 ms fängt nativ die noch nicht gemessene Inhaltshöhe ab
  // r13-kf2 (Anf. 5d): 30 min above the first range, without the room below the auto-scroll zone of r13-kd8 (R13-KD8-B5)
  // r14-gf4 (requirement 3): only on a real change of the grid – React runs every layout effect of a frozen view again when it
  // shows again (react-freeze, the tabs' former freezeOnBlur); that run is no change and keeps the hour the user scrolled to
  const hourStartFor = useRef<boolean | null>(null);
  useLayoutEffect(() => {
    const again = hourStartFor.current === rangesMode;
    hourStartFor.current = rangesMode;
    if (rangesMode || again) return;
    const first = timeRanges.length ? Math.min(...timeRanges.map((r) => minutesOf(r.from))) : HOURS_START_FALLBACK;
    const y = hourGridOpenY(first, pxPerMin, 30);
    const place = () => {
      drag.scrollRef.current?.scrollTo({ y, animated: false });
      drag.scrollY.value = y;
    };
    place();
    const t = setTimeout(place, 30);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur beim Wechsel ins Stundenraster, nicht bei jeder Zoom-Stufe
  }, [rangesMode]);

  // Zeitbereiche im Kalender bearbeiten (Design-Runde 7): die Liste aller Bereiche (das Fenster für einen Bereich weiter unten)
  const [rangeList, setRangeList] = useState<{ x: number; y: number } | null>(null);
  // the window's width at the press (the setter is stable: the calendar's command target keeps this one function)
  const openRangeList = useCallback(() => setRangeList({ x: Math.max(8, Dimensions.get('window').width - 480), y: 120 }), [setRangeList]);
  // Tastatur (KAL-07, calendarCommands.ts): ← / → blättern, T = aktuelle KW, 1 / 3 / 7 = Ansicht – dieselben Wege wie ‹ Aktuelle KW › und der Schalter
  // r13-gk3: „Zeitbereiche bearbeiten …“ is a row of the menu „Ansicht“ (every width, SPEZ §3.2) – it opens this list
  useEffect(
    () => subscribeCalendarCommands({ mode: 'week', step, today: goToToday, setView: (v) => startTransition(() => chooseMode(v)), editRanges: openRangeList }),
    [step, goToToday, chooseMode, openRangeList],
  );

  // Wischen: Kopf und Raster-Hintergrund; nativ teilt sich der Raster-Detektor Wischen und Pinch (wer zuerst greift)
  const bodyGesture = useMemo<ComposedGesture | GestureType | null>(() => {
    const parts: GestureType[] = [];
    if (zoom.pinch) parts.push(zoom.pinch);
    if (drag.swipeBody) parts.push(drag.swipeBody);
    if (parts.length === 0) return null;
    return parts.length === 1 ? parts[0] : Gesture.Race(...parts);
  }, [zoom.pinch, drag.swipeBody]);
  const { swipeX, pageX, owner: dragOwner, scrollY: dragScrollY } = drag;
  // r14-kl: the day edges' inner width – the delete bar stands between them
  const edgeInside = drag.isTouch ? EDGE_INSIDE_TOUCH : EDGE_INSIDE_MOUSE;
  // Spur: Seiteneinheiten (pageX) plus Wischversatz des Fingers. Im Web als Prozent der Spurbreite (unabhängig von Breitenwechseln),
  // nativ in px aus der gemessenen Spurbreite – alles auf dem UI-Thread, kein React-Render je Frame.
  const clipW = useSharedValue(1);
  // r14-ka2 (requirement 6, E16): the days' shift beside the details over the calendar (GridShift) – whole days, px, a spring
  const gridShiftX = useSharedValue(0);
  const pagerStyle = useAnimatedStyle(() => ({
    transform: Platform.OS === 'web' ? [{ translateX: `${pageX.value * 100}%` }, { translateX: swipeX.value + gridShiftX.value }] : [{ translateX: pageX.value * clipW.value + swipeX.value + gridShiftX.value }],
  }));
  const onClipLayout = useCallback((e: LayoutChangeEvent) => (clipW.value = e.nativeEvent.layout.width), [clipW]);

  // Breite messen nur nativ: im Web gilt die Zielbreite (areaWidth) – gleiten die Details, käme hier jede Zwischenbreite als Rendern.
  // r14-gl1: only a check against the rule the wrap was laid out for (no updater: an unchanged state renders nothing)
  const onWrapLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    const rule = calRuleRef.current;
    const next = measuredWidthWins(rule, w) ? { rule, width: w } : null;
    const cur = layoutWRef.current;
    const same = next === null ? cur === null || cur.rule !== rule : cur !== null && cur.rule === rule && Math.abs(cur.width - w) < 0.5;
    if (same) return;
    if (next && __DEV__) console.warn(`Kalender: gemessene Breite ${w} weicht von der Regel ${rule} ab (Fenster − sichere Ränder − Leiste)`);
    layoutWRef.current = next;
    setLayoutW(next);
  }, []);
  // Zeitbereiche im Kalender bearbeiten (Design-Runde 7): Fenster für einen Bereich (die Liste aller: openRangeList oben)
  const [rangeEdit, setRangeEdit] = useState<{ id: string; x: number; y: number } | null>(null);
  const openRangeEdit = (id: string, x: number, y: number) => setRangeEdit({ id, x, y });
  // one rule for a new range (E-29f A, KV-07): „+ Bereich“ takes freeRangeSlot, the „+“ in a gap exactly that gap
  const addRange = (x: number, y: number, at?: { from: number; to: number }) => {
    const s = useAppStore.getState();
    const slot = at ?? freeRangeSlot(s.timeRanges);
    if (!slot) {
      s.showToast('Kein Platz für einen weiteren Zeitbereich — zuerst einen bestehenden kürzen');
      return;
    }
    const range = newRangeIn(s.timeRanges, slot, newId());
    void s.updateTimeRanges([range], 'Zeitbereich angelegt').then((ok) => {
      if (ok) setRangeEdit({ id: range.id, x, y });
    });
  };
  const onBodyLayout = useCallback(
    (e: LayoutChangeEvent) => {
      applyBodyHeight(e.nativeEvent.layout.height);
      publishGeometry();
    },
    [publishGeometry, applyBodyHeight],
  );

  const titleMonth = useCalendarHeadModes((s) => s.titleMonth);
  const [kwPart, monthPart] = weekHeaderLabel(week).split(' · ');
  // r13-gk5 (K7, R7-E6 b): where the head is tight the month's short name without the year („Nov“), never no month. r14-gl5
  // (requirement 8, GPV6): a week outside the current ISO year shows its year in that place („KW 43 ’25“, headShortYear) – the short
  // form's fixed place holds the widest of both always (headMonthWidth), so paging over the year's edge moves nothing
  const [monthName, monthYear] = monthPart.split(' ');
  const monthShort = yearOutside(week, isoWeekOf(today)) && monthYear ? headShortYear(Number(monthYear)) : (MONTHS_SHORT[MONTHS_LONG.indexOf(monthName)] ?? monthPart);
  const hasHiddenColumns = settings.hiddenColumnIds.length > 0;

  // r14-ka2 (requirement 5, Attrappe A „Alle Spalten ▾“): one selector with the same choices as the chips had, beside and in the
  // drawer; the counts are read when its menu opens (the tray's week, without the filter itself)
  const filterCountOf = useCallback(
    (v: TrayFilterValue) => {
      const s = useAppStore.getState();
      return Object.values(s.items).filter((i) => i.week === trayWeek && precisionOf(i) === 0 && visibleColumnIds.has(i.columnId) && (v === 'all' || i.columnId === v) && !(settings.hideDone && hiddenAsDone(i)) && !weekItemInDays({ seriesSections: s.seriesSections }, i)).length;
    },
    [trayWeek, visibleColumnIds, settings.hideDone],
  );
  const trayFilter = <TrayFilter theme={theme} touch={drag.isTouch} columns={trayColumns} value={filter} countOf={filterCountOf} onChoose={setFilter} />;

  // r13-gk5 (N195, SPEZ-N195 §3.2 rule 1): ONE week control
  // ‹ │ ▣ Aktuelle KW │ ›, in the calendar's head right after the title, in every state – never in the tray. Below 768 px the
  // touch keeps „Heute“ alone (R5-E6), a mouse gets the whole control where it fits (K11).
  // Überholt durch N195: `navInTray` (‹ Aktuelle KW › in der offenen Ablage-Zeile und der Seitenleiste).
  const stepLabel = mode === 'week' ? 'Woche' : mode === '3day' ? '3 Tage' : 'Tag';
  // r13-gk5 (SPEZ-N195 §5.2, §7.1): the tray's handle stands in the head wherever the open bar does not (r14-ka2: the shut bar and
  // the drawer, open or closed; in the phone's operation in the phone's bar). Überholt durch N195: `headToggle` über 820 px.
  const trayCount = trayItems.length;
  const trayInHead = !sideOpen && !narrow;
  // r13-gk5: the head's level follows its width – the window minus the fixed side panels and the open tray bar (its target width:
  // the bar's own head cell glides, the rule reckons with where it ends, SPEZ-N195 §5.2) – and whether the handle stands
  // (core/layout/calendarHead). The level is the wide head's own state (WideHead), with what a details overlay covers.
  const headInput: Omit<CalendarHeadInput, 'cover'> = { areaWidth: Math.max(1, fullW - sideTargetW), touch: drag.isTouch, handle: trayInHead ? trayCount : undefined };
  const headH = headControl(drag.isTouch);
  // r14-gf17 (GF17 requirement 7): the middle says „Heute“ in „Tag“ and „3 Tage“ (where it goes), „Aktuelle KW“ in the week
  const navOf = (iconOnly: boolean, touchSize = drag.isTouch) => (
    <CalendarNav theme={theme} onPrev={() => step(-1)} onNext={() => step(1)} onToday={goToToday} stepLabel={stepLabel} jump={navJumpText(mode)} iconOnly={iconOnly} touch={touchSize} />
  );
  // the week control's middle alone [▣] – the phone's at the touch; r14-ka2 Nachbesserung: the wide head's level 6 (touch) / 7
  // (mouse) beside the open bar (the swipe and the title's jump page; with a mouse the keys and the pager's drag)
  const todayButton = (height: number) => (
    <ToolButton
      theme={theme}
      variant="outline"
      height={height}
      icon={(c) => <CalendarCheck size={SEGMENT_ICON} color={c} />}
      accessibilityLabel={navJumpText(mode).name}
      title={navJumpText(mode).name}
      onPress={goToToday}
    />
  );
  const modeValue: CalendarModeValue = rangesSetting ? MODE_RANGES : MODE_HOURS;
  const chooseRanges = useCallback((v: CalendarModeValue) => void update({ timeRangesEnabled: v === MODE_RANGES }), [update]);
  // r13-gk5 (K6, Anf. 5): the tray's week – at rest „⋯“ only (TrayWeekMenu), a chip while it shows another week; paging resets it
  const kwOfOffset = useCallback((o: TrayOffset) => weekLabel(addWeeks(week, o)), [week]);
  const trayCountOf = useCallback(
    (o: TrayOffset) => {
      const w = addWeeks(week, o);
      const s = useAppStore.getState();
      return Object.values(s.items).filter((i) => i.week === w && precisionOf(i) === 0 && visibleColumnIds.has(i.columnId) && (filter === 'all' || i.columnId === filter) && !(settings.hideDone && hiddenAsDone(i)) && !weekItemInDays({ seriesSections: s.seriesSections }, i)).length;
    },
    [week, visibleColumnIds, filter, settings.hideDone],
  );
  const trayWeekMenu = <TrayWeekMenu theme={theme} touch={drag.isTouch} offset={trayOffset} kwOf={kwOfOffset} countOf={trayCountOf} onChoose={setTrayOffset} />;
  // r14-ka2 Nachbesserung (R14-KA2-B4, G5; Attrappe A `kalender-A-Z1ablage-844x390`): the phone across (lower than 500 px) – the
  // drawer's head carries the filter as its symbol, its menu the tray's week (no „⋯“ beside it: „Ablage · 4 offen“ stays whole in
  // 248 px); no filter row, so the list shows three items under the head instead of one
  const drawerCompact = low;
  const trayWeekRows = useCallback(() => trayWeekEntries(theme, trayOffset, kwOfOffset, trayCountOf, setTrayOffset), [theme, trayOffset, kwOfOffset, trayCountOf]);
  const trayFilterCompact = <TrayFilter theme={theme} touch={drag.isTouch} columns={trayColumns} value={filter} countOf={filterCountOf} onChoose={setFilter} compact more={trayWeekRows} />;
  // R13-GK5-G5: below 768 the chip says only „KW 45 ✕“ – beside it „Ablage · 4 offen“ stands whole on the phone
  const trayWeekChip = trayOffset !== 0 ? <TrayWeekChip theme={theme} offset={trayOffset} kw={weekLabel(trayWeek)} compact={narrow} onReset={() => setTrayOffset(0)} /> : null;
  // „Ablage“ and „· 4 offen“ in the head's recipe (SPEZ-N195 §5.2, §7.2): one type for the bar's head, the row and the band
  // r14-sl1 (E17 d, requirement 4): the tray's stage switch in its head (bar and drawer, from 768 px: a class) – „Ablage breiter“
  // only where the wide stage keeps every day at 110 px beside it (else disabled; the stored value stays), „Ablage schmaler“ at wide
  const wideFits = trayWideFits;
  const trayWideShown = trayShownStage === 'wide';
  const trayStageButton = trayClass ? (
    <ToolButton
      theme={theme}
      height={headH}
      icon={(c) => (trayWideShown ? <FoldHorizontal size={CALENDAR_HEAD.buttonIcon} color={c} /> : <UnfoldHorizontal size={CALENDAR_HEAD.buttonIcon} color={c} />)}
      accessibilityLabel={trayToggleName}
      title={trayToggleName}
      disabled={!trayWideShown && !wideFits}
      webData={TRAY_STAGE_MARK[trayShownStage]}
      onPress={toggleTrayStage}
    />
  ) : null;
  // the head's title: „Ablage · 4 offen“ where it fits beside the three buttons, else „Ablage · 4“ (the narrow stage at 248 px – the
  // handle's name keeps „offen“); a word is never cut (N222)
  const trayHeadRoom = hullInnerW - CALENDAR_HEAD.sidePad - (drag.isTouch ? 4 : CALENDAR_HEAD.gap) - (trayStageButton ? 3 : 2) * controlSize(headH, drag.isTouch) - (trayStageButton ? 4 : 3) * (drag.isTouch ? 4 : CALENDAR_HEAD.gap);
  const trayWordsFit = !trayStageButton || trayTitleWidth(trayCount) <= trayHeadRoom;
  const trayTitle = (
    <Text numberOfLines={1} style={[styles.trayTitle, { fontFamily: FONT.uiSemibold, color: theme.c.ink }]}>
      Ablage
      <Text style={{ fontFamily: FONT.uiMedium, color: theme.c.ink2 }}>{trayWordsFit ? ` · ${trayCount} offen` : ` · ${trayCount}`}</Text>
    </Text>
  );
  // r14-ka1 (Attrappe A, E12 „+ Bereich am Ende des Streifens“): „+ Bereich“ at the strip's end below the last band, the strip's
  // width, 44 px high at the touch (D7) – in the pair's room of the scroll content (R14-KA1-B1: never taken from the bands' height).
  // With the mouse from 768 px (addInHead) a 28-px „+“ at the strip's head, in the date bar's cell above the strip.
  // Überholt durch r14-ka1: der Knopf mit Rahmen „+ Bereich“ in der Achszelle der Datumsleiste ab 80 px Achse.
  // Sammelrunde Los 1.0.2-B (R14-KA1-B7): in the date bar's cell wherever the day heads are 48 px – with a mouse the 28-px „+“, at
  // the touch the strip's whole width 44 × 44 (over the cell's 1-px line on the right, which shows through at rest); at the strip's
  // end only in the phone's low row
  const addRangeButton = (
    <Pressable
      onPress={(e) => addRange(e.nativeEvent.pageX, e.nativeEvent.pageY)}
      accessibilityRole="button"
      accessibilityLabel="Zeitbereich hinzufügen"
      {...ADD_RANGE_MARK}
      style={({ hovered, pressed }: HoverState) => [
        addInHead ? styles.rangeAddHead : styles.rangeAdd,
        addInHead
          ? drag.isTouch
            ? [styles.rangeAddHeadTouch, { top: (dayHeaderH - TOUCH_TARGET_MIN) / 2, width: axisW, height: TOUCH_TARGET_MIN }]
            : null
          : { top: BAND_OFFSET + sectionsLayout.totalHeight + RANGE_ADD_GAP, height: addRangeH },
        { backgroundColor: pressed ? theme.c.controlPressed : hovered ? theme.c.controlHover : 'transparent' },
      ]}
    >
      <Plus size={16} color={theme.c.ink2} strokeWidth={2.2} />
    </Pressable>
  );

  // Ausgeblendete Spalten (Plan §6.2, R36): Hinweis mit Schalter „im Kalender trotzdem zeigen“ direkt daneben
  const hiddenSwitch =
    hiddenCount > 0 ? (
      <Chip
        label={narrow ? `${hiddenCount} ausgeblendet` : `${hiddenCount} ausgeblendet · trotzdem zeigen`}
        theme={theme}
        size="s"
        icon={<Eye size={14} color={theme.c.ink2} />}
        accessibilityLabel={`${hiddenCount} Elemente ausgeblendeter Spalten im Kalender trotzdem zeigen`}
        onPress={() => void update({ showHiddenInCalendar: true })}
      />
    ) : showHidden && hasHiddenColumns ? (
      <Chip
        label={narrow ? 'verbergen' : 'Ausgeblendete verbergen'}
        theme={theme}
        size="s"
        icon={<EyeOff size={14} color={theme.c.ink2} />}
        accessibilityLabel="Elemente ausgeblendeter Spalten im Kalender wieder verbergen"
        onPress={() => void update({ showHiddenInCalendar: false })}
      />
    ) : null;

  // r14-ka2 (requirement 3, Attrappe A `kalender-A-Z1ablage-820x1180`): the drawer's own head – the open bar's head cell in the
  // calendar's head, as a row of the drawer: [Ablage einklappen] Ablage · 4 offen … [⋯] (touch and phone: trayHeadTouch,
  // drawerHeadNarrow – „Ablage · n offen“ stays whole beside the two 44-px buttons).
  // Nachbesserung r14-ka2 (R14-KA2-B3, G2 „Kanten fluchten“): the row is as high as the date bar beside it – its hairline continues
  // the date bar's line (before 60 + 1: a 12-px step in the line); across, lower than 500 px, where the date bar takes one line
  // (32), it keeps the 44-px buttons and 4 px of air: 48 + 1 (R14-KA2-G5)
  const drawerHeadH = Math.max(dayHeaderH, headH + 4) + 1;
  const drawerHead = (
    <View style={[styles.drawerHead, drag.isTouch && styles.trayHeadTouch, narrow && styles.drawerHeadNarrow, { height: drawerHeadH, borderBottomColor: theme.c.border }]} {...DRAWER_HEAD_MARK}>
      <ToolButton
        theme={theme}
        height={headH}
        icon={(c) => <PanelLeftClose size={CALENDAR_HEAD.buttonIcon} color={c} />}
        accessibilityLabel="Ablage einklappen"
        title="Ablage einklappen"
        onPress={closeDrawer}
      />
      {trayTitle}
      <View style={styles.flexFill} />
      {trayStageButton}
      {drawerCompact ? trayFilterCompact : trayWeekMenu}
    </View>
  );

  const trayEmpty = trayItems.length === 0 ? <Text style={[styles.trayEmpty, { fontFamily: FONT.ui, color: theme.c.muted }]}>Keine unplatzierten Elemente in {weekLabel(trayWeek)}.</Text> : null;

  // Ablage als Leiste oder Schublade (r14-ka2, TrayHull): Filter, dann die Elemente je Spalte untereinander in voller Breite. The
  // tray's handle in the calendar's head closes the bar (the hull glides shut, the handle with its count is the drop target;
  // P08-B15: nothing comes and goes vertically with it) and opens and closes the drawer.
  // r14-kr2 (E57 (3)): columns without elements have a group too, after the filled ones (core/layout/trayGroups: two lists)
  const trayGroups = useMemo(() => trayGroupsOf(trayColumns, trayList, filter), [trayColumns, trayList, filter]);
  // The hull is mounted whenever the window allows a sidebar (0 px wide when there is none); its content while the bar is open
  // or glides shut. The list of chips mounts deferred when the bar opens (as in the main build): the commit that opens the bar
  // (Esc on the details: selection gone, bar „open“) must stay short – ≈ 20 chips mounted there made it 70 ms long, and a
  // transition that starts in such a frame begins with a jump (see calTarget). Head, filters and count mount at once; the
  // deferred render yields to the width commit (useValueAfterPaint) and lands after the glide has begun.
  // The drop target „zurück in die Ablage“ (trayRef) is the hull only while the bar is open, otherwise the head with the handle
  // (r14-ka2: the open drawer is its own rectangle in the hit geometry, besides the handle).
  const shownGroups = useDeferredValue(hullContent ? trayGroups : NO_GROUPS);

  // r13-kd6a (KD6a requirement 2, KV-12 tray part): sorting in the tray. A pack is one container of chips – each column group of
  // the bar or the drawer (TRAY_STACK, its [lo, hi)). Its chips report their sizes into refs (never a render); the rest layout
  // comes from the sizes (trayPackGeometry – on the web onLayout fires only on size changes, measured places went stale when a
  // neighbour left) and is published with the geometry as `trayPacks`, coalesced to one frame per size or list change. The pinned
  // source (hidden, out of the flow) takes no slot. r14-ka2: the row at the top and the phone's strip (TRAY_FLOW) are gone.
  const trayPlan = useMemo(() => {
    const packs = new Map<string, TrayPackPlan>();
    const places = new Map<string, TrayPlace>();
    const add = (pack: string, kind: number, list: readonly Item[], scroll: number) => {
      if (list.length === 0) return;
      packs.set(pack, { kind, ids: list.map((i) => i.id) });
      for (let lo = 0; lo < list.length; ) {
        let hi = lo + 1;
        while (hi < list.length && list[hi].columnId === list[lo].columnId) hi++;
        for (let k = lo; k < hi; k++) places.set(`${pack}|${list[k].id}`, { pack, slot: k, lo, hi, scroll });
        lo = hi;
      }
    };
    for (const g of shownGroups.filled) add(sidePack(g.column.id), TRAY_STACK, g.items.filter((i) => i.id !== pinnedTray?.id), TRAY_SCROLL_SIDE);
    return { packs, places };
  }, [shownGroups, pinnedTray]);
  const packSizes = useRef(new Map<string, { w: number; h: number }>());
  // r14-kr2 (R14-KR2-B1): the measured head over each pack's first chip (the auto-scroll ends with the whole head in view)
  const packHeads = useRef(new Map<string, number>());
  const trayPlanRef = useRef(trayPlan);
  const packFrame = useRef(0);
  const publishPacks = useCallback(() => {
    packFrame.current = 0;
    const out: Record<string, TrayPackGeometry> = {};
    for (const [pack, p] of trayPlanRef.current.packs) {
      const ws: number[] = [];
      const hs: number[] = [];
      for (const id of p.ids) {
        const s = packSizes.current.get(`${pack}|${id}`);
        ws.push(s ? s.w : Number.NaN);
        hs.push(s ? s.h : Number.NaN);
      }
      // (a stack needs no width; r14-ka2: the row's measured width went with the row)
      out[pack] = trayPackGeometry(p.kind, ws, hs, TRAY_GAP, Number.NaN, packHeads.current.get(pack));
    }
    drag.publish({ trayPacks: out });
  }, [drag]);
  const schedulePacks = useCallback(() => {
    if (packFrame.current === 0) packFrame.current = requestAnimationFrame(publishPacks);
  }, [publishPacks]);
  const onPackSize = useCallback(
    (pack: string, id: Id, w: number, h: number) => {
      const key = `${pack}|${id}`;
      const s = packSizes.current.get(key);
      if (s && s.w === w && s.h === h) return;
      packSizes.current.set(key, { w, h });
      schedulePacks();
    },
    [schedulePacks],
  );
  const onGroupHead = useCallback(
    (columnId: Id, height: number) => {
      const pack = sidePack(columnId);
      if (packHeads.current.get(pack) === height) return;
      packHeads.current.set(pack, height);
      schedulePacks();
    },
    [schedulePacks],
  );
  useEffect(() => {
    trayPlanRef.current = trayPlan;
    schedulePacks();
  }, [trayPlan, schedulePacks]);
  useEffect(
    () => () => {
      if (packFrame.current !== 0) cancelAnimationFrame(packFrame.current);
    },
    [],
  );

  // r13-kd6a/r13-kd6b: saving a sort and sorting with the keyboard (useListSort.ts); r14-ka2: no folded row any more, nothing to
  // unfold for a lift by the keys (überholt: R13-KD6A-B4 „+ n weitere“ der Zeile)
  const listSort = useListSort({ drag, applyAction, trayPlan, listPlan: sectionPlan.planRef, dayItems, sections: sectionsLayout.sections, onKeyLift: NO_KEY_LIFT });
  useLayoutEffect(() => {
    listSortRef.current = listSort;
  }, [listSort]);

  // r14-kr2: a new element's chip comes into view in the list (r14-kg2: „+ Kategorie“ makes a category in its group's own field)
  const revealChip = useCallback((chip: View | null, head: View | null) => revealInTray(traySideRef.current as unknown as ScrollView | null, chip, head), [traySideRef]);

  // chips of the bar or the drawer (full width, no clipping); r13-kd6a: with their place for sorting
  const trayChip = (it: Item) => {
    const place = trayPlan.places.get(`${sidePack(it.columnId)}|${it.id}`);
    return (
      <TrayChip
        key={it.id}
        item={it}
        colorKey={columnOf(it)?.colorKey ?? 'blue'}
        theme={theme}
        drag={drag}
        onSelect={onSelect}
        defaultDuration={settings.defaultDurationMin}
        hidden={it.id === pinnedTray?.id}
        fill
        pack={place?.pack}
        slot={place?.slot}
        lo={place?.lo}
        hi={place?.hi}
        scroll={place?.scroll}
        onPackSize={onPackSize}
        onFresh={revealChip}
      />
    );
  };
  // r14-ka2: ONE hull for the bar and the drawer (TrayHull) – its content stays mounted across a change of place (requirement 7)
  const sidebarTray = (
    <TrayHull
      theme={theme}
      form={hullAsDrawer ? 'drawer' : 'bar'}
      width={hullAsDrawer ? drawerW : sideW}
      open={hullAsDrawer ? drawerShownNow : sideOpen}
      shown={drawerShown}
      hullRef={sideOpen && !hullAsDrawer ? trayRef : undefined}
      onLayout={sideOpen && !hullAsDrawer ? publishGeometry : undefined}
    >
      {/* the drawer's own head (the open bar's stands in the calendar's head, sideHeadCell) */}
      {hullAsDrawer && hullContent ? drawerHead : null}
      {hullContent ? (
        <View style={[styles.sideInner, { width: hullInnerW }]}>
          {/* r13-gk5 (SPEZ-N195 §5.2, §7.3): here the chip of another week and the filter, every row from x 16 (K10).
              Überholt durch N195: Eyebrow „ABLAGE“ mit ‹ KW 46 ›, ‹ Aktuelle KW › und „4 ohne Tag“ in der Leiste. */}
          {trayWeekChip ? <View style={styles.sideChip}>{trayWeekChip}</View> : null}
          {hullAsDrawer && drawerCompact ? null : <View style={styles.sideFilter}>{trayFilter}</View>}
          {hiddenSwitch ? <View style={styles.sideHidden}>{hiddenSwitch}</View> : null}
          <NativeScrollWrap gesture={drag.trayNative} touchAction="pan-y">
            {/* r13-kd6a (R13-KD6A-B3): its offset counts into a sorting chip's place, the controller scrolls it at its edges */}
            <Animated.ScrollView ref={traySideRef} {...SCROLL_AREA} onScroll={drag.traySideHandler} scrollEventThrottle={16} style={styles.sideScroll} contentContainerStyle={styles.sideList} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
              {trayEmpty}
              {/* r13-kd4 (requirement 4): each group with its „+ Aufgabe“ of a fixed column; r14-kg2 (ME16): „+ Kategorie“ beside it,
                  and after the filled groups those of the columns without elements (a list of its own: trayGroups.ts) */}
              {shownGroups.filled.map((g) => (
                <TrayColumnGroup key={g.column.id} column={g.column} count={g.items.length} theme={theme} touch={drag.isTouch} onAdd={() => create.createTask(g.column.id)} onHead={onGroupHead}>
                  {g.items.map((it) => trayChip(it))}
                </TrayColumnGroup>
              ))}
              {shownGroups.empty.map((c) => (
                <TrayColumnGroup key={c.id} column={c} theme={theme} touch={drag.isTouch} onAdd={() => create.createTask(c.id)} />
              ))}
            </Animated.ScrollView>
          </NativeScrollWrap>
        </View>
      ) : null}
    </TrayHull>
  );

  // vor der Messung (Web, erster Durchgang) keine Seiten: Bänder und Blöcke entstehen einmal, mit den echten Maßen (D14)
  const pages = measured ? shownPages : NO_PAGES;

  // r14-ka1 (requirement 7, N224, Attrappe A 844 × 390): lower than
  // 500 px the head joins the phone's bar – [Kalender ▾] KW 47 ▾ [▣] … [Tag | 3 Tage | Woche] [↶] [⚙] [R] in one row; the bar
  // draws it between its switcher and its tools (topbarInline). Zeitbereiche | Stunden stands in the menu „Ansicht“ there.
  const inlineHead = useMemo(
    () =>
      oneRow ? (
        <View style={styles.inlineHead} {...HEAD_INLINE_MARK}>
          {/* r14-fm2 (DURCHSICHT §3 „Neu gefunden“): in the bar its rule holds – the hollow 4, everything else 2; the view switch
              after them is a Segmented like every other (4 and 2) */}
          <CalendarTitle theme={theme} kw={kwPart} chevron snug width={phoneTitleWidth(true) + 8} mode={mode} anchor={anchor} today={today} touch={drag.isTouch} columns={visibleColumnIds} radius={RADIUS.part} onJump={jumpTo} />
          <ToolButton
            theme={theme}
            variant="outline"
            height={CALENDAR_HEAD.controlHTouch}
            icon={(c) => <CalendarCheck size={SEGMENT_ICON} color={c} />}
            accessibilityLabel={navJumpText(mode).name}
            title={navJumpText(mode).name}
            radius={RADIUS.part}
            onPress={goToToday}
          />
          <View style={styles.flexFill} />
          <ViewSwitch theme={theme} height={CALENDAR_HEAD.controlHTouch} value={mode} options={VIEW_OPTIONS} onChange={chooseMode} />
        </View>
      ) : null,
    [oneRow, theme, kwPart, mode, anchor, today, drag.isTouch, visibleColumnIds, jumpTo, goToToday, chooseMode],
  );
  useLayoutEffect(() => setTopbarInline('calendar', inlineHead), [inlineHead]);
  // r14-ka2 (requirement 2, Attrappe A 390 × 844 and 844 × 390): in the phone's operation the tray's handle stands left in the
  // phone's bar (topbarInline lead) – it opens and closes the drawer and is the drop target „zurück in die Ablage“ there
  const trayLead = useMemo(
    () =>
      narrow ? (
        // r14-fm2 (DURCHSICHT §3): beside the view switcher in the bar a part (2), its drop ring 4; in the calendar's head it stays 4
        <TrayToggle theme={theme} count={trayCount} touch={drag.isTouch} onPress={toggleTray} drag={drag} open={drawerShownNow} hostRef={trayLeadRef} onLayout={publishGeometry} bare={!leadCount} radius={RADIUS.part} />
      ) : null,
    [narrow, theme, trayCount, drag, toggleTray, drawerShownNow, publishGeometry, leadCount],
  );
  useLayoutEffect(() => setTopbarLead('calendar', trayLead ? { node: trayLead, width: leadW, gap: LEAD_GAP } : null), [trayLead, leadW]);
  useEffect(() => () => setTopbarLead('calendar', null), []);
  useEffect(() => () => setTopbarInline('calendar', null), []);

  return (
    <View ref={wrapRef} style={[styles.wrap, { backgroundColor: theme.c.ground }]} onLayout={Platform.OS === 'web' ? undefined : onWrapLayout}>
      <DocDropSurfaceHost root={wrapRef} scrollRef={drag.scrollRef} />
      <NowClock />
      <TrayKeyEscape />
      {/* Kopf mit Kante, KW als Mono-Marke, Monat als Lesetext; Kopf und Ablage im Tisch-Ton (ground): der Reiter der
          Kopfzeile mündet hier nahtlos in die Seite (Design-Runde 6). r14-ka1: in the phone's one row across it stands in the bar */}
      {oneRow ? null : (
      <View
        // the head is the drop target „zurück in die Ablage“ wherever the open bar is not (r14-ka2: on the phone with its handle above)
        ref={sideOpen ? undefined : trayRef}
        onLayout={sideOpen ? undefined : publishGeometry}
        style={[styles.head, narrow ? styles.headNarrow : drag.isTouch && styles.headTouch, { borderBottomColor: theme.c.border, backgroundColor: theme.c.ground }]}
        {...(sideOpen ? HEAD_MARK : HEAD_MARK_TRAY)}
      >
        {narrow ? (
          <>
            {/* r13-gk2 (N187, SPEZ §4.4; R5-E6) with r13-gk5 (N198, R7-E6 d: the title first in every width): the phone's head –
                KW 46 ▾ [Heute] … [Tag | 3 Tage] [Zeitbereiche | Stunden as a pair of symbols that shows the current state], every
                surface 44 px; no ‹ › at the touch (the swipe and the title's jump page); with a mouse ‹ │ ▣ │ › where it fits (K11).
                The title's place is KW 53's: paging never moves the button after it */}
            <CalendarTitle theme={theme} kw={kwPart} chevron={phoneHeadChevron(width)} snug width={phoneTitleWidth(phoneHeadChevron(width)) + 8} mode={mode} anchor={anchor} today={today} touch={drag.isTouch} columns={visibleColumnIds} onJump={jumpTo} />
            {phoneHeadNav(width, !drag.isTouch) ? (
              navOf(true, true)
            ) : (
              <ToolButton
                theme={theme}
                variant="outline"
                height={CALENDAR_HEAD.controlHTouch}
                icon={(c) => <CalendarCheck size={SEGMENT_ICON} color={c} />}
                accessibilityLabel={navJumpText(mode).name}
                title={navJumpText(mode).name}
                onPress={goToToday}
              />
            )}
            {/* r14-ka1 (E14, requirement 5): Tag | 3 Tage | Woche on the phone too; the pair of symbols only where it fits beside
                them (590 yes, 390 no) – it always stands in the menu „Ansicht“ in the phone's operation */}
            <View style={[styles.headRight, styles.headRightNarrow]}>
              <ViewSwitch theme={theme} height={CALENDAR_HEAD.controlHTouch} value={mode} options={VIEW_OPTIONS} onChange={chooseMode} />
              {phoneHeadModes(width, !drag.isTouch) ? <Segmented theme={theme} height={CALENDAR_HEAD.controlHTouch} iconOnly value={modeValue} options={MODE_OPTIONS_SYMBOLS} onChange={chooseRanges} /> : null}
            </View>
          </>
        ) : (
          <>
            {/* r13-gk5 (SPEZ-N195 §5.2, Umsetzung b): the open bar's head as the first cell of this row – as wide as the bar and
                gliding with it, its right edge the bar's line, the hairline the head's: Ablage einklappen (its edge where the
                handle stands when the bar is shut, K5), „Ablage · 4 offen“, ⋯ (the tray's week) */}
            {/* (r14-ka2: in every wide window – 0 px wide while the bar is shut or the tray is the drawer) */}
            {!hullAsDrawer ? (
              <View style={[styles.sideHeadCell, SIDE_SLIDE, { width: sideW, borderRightWidth: sideW > 0 ? 1 : 0, borderRightColor: theme.c.border }]} {...SIDE_HEAD_MARK}>
                {sideContent ? (
                  <View style={[styles.sideHeadInner, drag.isTouch && styles.trayHeadTouch, { width: hullInnerW }]}>
                    <ToolButton
                      theme={theme}
                      height={headH}
                      icon={(c) => <PanelLeftClose size={CALENDAR_HEAD.buttonIcon} color={c} />}
                      accessibilityLabel="Ablage einklappen"
                      title="Ablage einklappen"
                      onPress={toggleTray}
                    />
                    {trayTitle}
                    <View style={styles.flexFill} />
                    {trayStageButton}
                    {trayWeekMenu}
                  </View>
                ) : null}
              </View>
            ) : null}
            {/* r13-gk5 (N198; SPEZ-N195 §5.1 with the title first): [▯ 4] KW 46 November 2026 ▾ [‹ │ ▣ Aktuelle KW │ ›] ⟷
                [Tag | 3 Tage | Woche] 12 [Zeitbereiche | Stunden] 24 [+ Aufgabe] [Termin] – every surface 34 px with the mouse and
                44 at the touch, both switches the same Segmented; what yields when it gets tight: core/layout/calendarHead. The
                handle only where the bar is shut into the head; then the whole head is the drop target „zurück in die Ablage“. */}
            <View style={styles.headMain} {...HEAD_MAIN_MARK}>
              <WideHead
                input={headInput}
                lead={sideW}
                place={(head, beside) => (
                  <>
                    {trayInHead ? <TrayToggle theme={theme} count={trayCount} touch={drag.isTouch} onPress={toggleTray} drag={drag} open={drawerShownNow} /> : null}
                    {/* r13-kk1: the title opens the month to jump (its window is the title's own state, ADR 0020) */}
                    {/* r14-bf (P05): beside a very wide overlay what does not stand whole is not shown (headBeside `title`, `nav`) */}
                    {beside.title === 'none' ? null : (
                      <CalendarTitle
                        theme={theme}
                        kw={kwPart}
                        month={beside.title === 'kw' ? undefined : head.month === 'long' ? monthPart : monthShort}
                        chevron={head.chevron}
                        width={headTitleWidth(beside.title === 'kw' ? undefined : head.month, head.chevron)}
                        mode={mode}
                        anchor={anchor}
                        today={today}
                        touch={drag.isTouch}
                        columns={visibleColumnIds}
                        onJump={jumpTo}
                      />
                    )}
                    {beside.nav === 'none' ? null : head.navArrows ? navOf(!beside.navText) : todayButton(headH)}
                  </>
                )}
                view={(head, beside) => (
                  <>
                    <ViewSwitch theme={theme} height={headH} value={mode} options={VIEW_OPTIONS} onChange={chooseMode} />
                    {/* r14-ka2 Nachbesserung: where the head has no room for it, the mode switch stands in the menu „Ansicht“ */}
                    {beside === 'switches' || beside === 'pair' ? (
                      <View style={styles.headSwitchGap}>
                        <Segmented theme={theme} height={headH} iconOnly={!head.modeText || beside === 'pair'} value={modeValue} options={head.modeText && beside === 'switches' ? MODE_OPTIONS_TEXT : MODE_OPTIONS_SYMBOLS} onChange={chooseRanges} />
                      </View>
                    ) : null}
                  </>
                )}
                // r13-gk3: „Zeitbereiche bearbeiten …“ is the last row of the menu „Ansicht“ (SPEZ §2.8, §3.2; R13-GK2-B4 a)
                create={(head) => <CreateButtons theme={theme} text={head.createText} touch={drag.isTouch} onTask={() => create.createTask()} onEvent={create.createEvent} />}
              />
            </View>
          </>
        )}
      </View>
      )}

      {/* r14-ka2: the drawer closes when the details open on its side (the device's choice „Details links“) */}
      <DrawerYield open={drawerShownNow} onYield={yieldDrawer} />

      {/* Ablage links (Leiste daneben oder Schublade darüber, TrayHull), rechts Datumsleiste, Ganztägig und Tageskörper.
          Überholt durch r14-ka2: die Ablage-Zeile oben (Stufe 0, einklappbar) und der Streifen am Handy. */}
      <View ref={splitRef} style={styles.split} {...SPLIT_MARK}>
        {sidebarTray}
        {/* r14-sz (requirement 1): the open bar's edge, dragged with the mouse (PanelEdge; at the touch the switch in its head) */}
        {place === 'bar' && sideOpen && !hullAsDrawer && !drag.isTouch && Platform.OS === 'web' && sideW > 0 ? (
          <PanelEdge edge="left" at={sideW} snaps={traySnapList} width={trayBarW} onCommit={commitTrayWidth} label="Breite der Ablage" theme={theme} mark="tray" />
        ) : null}
        {/* Nachbesserung r14-sz (R14-SZ-B5; requirement 1 „und der Ablage im Kalender“): the open drawer's edge over the grid (at
            1440 with the details beside, E17 a, the tray is a drawer) – the same store; the phone's drawer stays narrow */}
        {drawerShownNow && !narrow && !drag.isTouch && Platform.OS === 'web' && drawerW > 0 ? (
          <PanelEdge edge="left" at={drawerW} snaps={trayDrawerSnapList} width={drawerW} onCommit={commitTrayWidth} label="Breite der Ablage" theme={theme} mark="tray" />
        ) : null}
        <View ref={gridRef} style={[styles.gridArea, NO_HISTORY_SWIPE]}>
          {/* Datumsleiste + Ganztägig (auf Lane-Fläche; die Achszelle liegt auf dem Tisch) */}
          <Detect gesture={drag.swipeHead} touchAction="pan-y">
            <EditLift holds={allDayIds} lifted={styles.headersLifted} ref={headerRef} style={[styles.dayHeaders, { height: dayHeaderH + allDayH, borderBottomColor: theme.c.border, backgroundColor: theme.c.lane }]} onLayout={publishGeometry}>
              <View style={[styles.axisCell, rangesMode && addInHead ? styles.axisCellAdd : null, { width: axisW, height: dayHeaderH, backgroundColor: theme.c.ground, borderRightColor: theme.c.border }]}>
                {rangesMode && addInHead ? addRangeButton : null}
              </View>
              <View style={[styles.clip, NO_HISTORY_SWIPE, { height: dayHeaderH }, !drag.isTouch && GRAB_CURSOR]}>
                <Animated.View style={[styles.pagerRow, pagerStyle]}>
                  {pages.map((idx) => {
                    const dates = pageDates(mode, origin, idx);
                    // r14-gl5 Sammelrunde (R14-GL5-G2): where the head's title names no month – its short form shows the year of a
                    // week outside the current ISO year („KW 38 ’25“), or beside an overlay only the week – the page's first day and
                    // the first of a month name theirs („15 Sep“), where the day columns hold it
                    const monthHere = !low && dayRowMonthFits((fullW - sideTargetW - axisW) / dates.length) && (titleMonth === 'none' || (titleMonth === 'short' && yearOutside(isoWeekOf(dates[0]), isoWeekOf(today))));
                    return (
                      <View key={idx} style={[styles.page, { left: `${idx * 100}%` }]} aria-hidden={idx !== curIdx} {...pageMark(idx === curIdx)}>
                        {dates.map((date, i) => (
                          <DayColumn.Header key={date} date={date} isToday={date === today} theme={theme} inline={low} current={idx === curIdx} onOpen={mode === 'day' ? undefined : openDay} consume={drag.consumeCreateClick} month={monthHere && (i === 0 || date.endsWith('-01')) ? MONTHS_SHORT[Number(date.slice(5, 7)) - 1] : undefined} />
                        ))}
                      </View>
                    );
                  })}
                </Animated.View>
              </View>
              {/* joint over the day body's scrollbar (r12fs/fs3 Anf. 1): date bar and all-day row end where the body's columns end */}
              {barW > 0 ? <View style={[styles.barJoint, { width: barW, backgroundColor: theme.c.ground }]} /> : null}
              <View style={[styles.allDayRow, { top: dayHeaderH, height: allDayH, right: barW, borderTopColor: theme.c.border }]} {...ALLDAY_ROW_MARK}>
                <View style={[styles.allDayAxis, { width: axisW, backgroundColor: theme.c.ground, borderRightColor: theme.c.border }]}>
                  {/* „GANZTÄGIG“ braucht als Eyebrow ≈ 90 px; schmale Achsen (Handy, Stundenmodus) sagen „Tag“ */}
                  <Eyebrow theme={theme} align="right">{axisW >= 96 ? 'Ganztägig' : 'Tag'}</Eyebrow>
                  {allDayOpen ? (
                    <IconButton onPress={() => setAllDayExpanded(false)} label="Ganztägig einklappen" theme={theme} size={28}>
                      {(c) => <ChevronUp size={16} color={c} />}
                    </IconButton>
                  ) : null}
                </View>
                {/* R14-KR1-B1: the row's own clip – only a container that clips holds the browser's history swipe (gridArea does not) */}
                <EditLift holds={allDayIds} lifted={[styles.clipOpenDown, { marginBottom: -bodyHeight }]} style={[styles.clip, NO_HISTORY_SWIPE]}>
                  <EditLift holds={allDayIds} lifted={{ bottom: bodyHeight }} animated style={[styles.pagerRow, pagerStyle]}>
                    {pages.map((idx) => (
                      <View key={idx} style={[styles.page, { left: `${idx * 100}%` }]} aria-hidden={idx !== curIdx} {...pageMark(idx === curIdx)}>
                        {pageDates(mode, origin, idx).map((date) => (
                          <DayColumn.AllDay
                            key={date}
                            date={date} isToday={date === today} dayIndex={days.indexOf(date)} dayCount={days.length}
                            width={idx === curIdx ? columnWidth : nearWidth}
                            items={dayItems.get(date)?.allDay ?? NO_ITEMS}
                            columnOf={columnOf}
                            theme={theme}
                            drag={drag}
                            onSelect={onSelectBlock}
                            defaultDuration={settings.defaultDurationMin}
                            expanded={allDayOpen}
                            stacked={allDay.stacked}
                            onExpand={expandAllDay}
                            onCreate={onCreate}
                            rowLines={allDayLines}
                            rangeNames={rangeNameOf}
                            docCounts={docCounts}
                            labels={labels}
                            measureEpoch={measureEpoch}
                            rowHeight={allDayH}
                          />
                        ))}
                      </View>
                    ))}
                  </EditLift>
                </EditLift>
              </View>
            </EditLift>
          </Detect>

          {/* Tageskörper: Tisch, darauf Zeitbänder über die volle Breite (Band-Modus) oder Stundenraster */}
          <Detect gesture={bodyGesture} touchAction="pan-y">
            <View ref={bodyRef} style={styles.body} onLayout={onBodyLayout}>
              <NativeScrollWrap gesture={drag.scrollNative} touchAction="pan-y">
                {/* R13-GK5-B1/G1 (N195, Anf. 6
): the body keeps its bar's lane while nothing scrolls (SCROLL_AREA_STABLE) – with Windows' bars „Stunden“
                    scrolls and „Zeitbereiche“ often not, and Sunday stood 9 px apart at 1440 */}
                {/* r14-gf5 (requirement 3, N214-5): with the keyboard up the default „never“ swallowed the first press on a button
                    inside (the preview „+ Aufgabe …“, a block's chip); the tray row above the same */}
                {/* r14-gf6 (requirement 4, N214-7): iOS insets the body by the on-screen keyboard – what is written below stays
                    reachable by scrolling instead of lying under the keys (the card itself is placed above them, useCardFrame) */}
                <Animated.ScrollView ref={drag.scrollRef} {...SCROLL_AREA_STABLE} style={NO_HISTORY_SWIPE} onScroll={drag.scrollHandler} scrollEventThrottle={16} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={{ backgroundColor: theme.c.ground }}>
                  {/* r14-kl: the content's height (scrollContentHeight), with the delete bar's room while it stands (barRoom) */}
                  <BarRoom height={scrollContentHeight} room={barRoom} viewport={bodyHeight} owner={dragOwner} scrollY={dragScrollY} />
                  {/* Nachbesserung r14-gf7, R14-GF7-B4: the grid ends at the body's foot, the pair's room (fabRoom) below is plain
                      ground in the scroll content (a set height wins over the layer's bottom: 0, in CSS and in Yoga) */}
                  <Animated.View style={[styles.zoomLayer, { height: gridContentHeight }, zoom.contentStyle]}>
                    {!measured ? null : rangesMode ? (
                      <View style={styles.passive}>
                        {sectionsLayout.sections.map((s) => (
                          <View
                            key={s.id}
                            // r13-gk5 (K3): the bands start right of the axis – the axis stands on `ground` in both views
                            style={[styles.band, BAND_SLIDE, { top: s.top + BAND_OFFSET, height: s.height, left: axisW, backgroundColor: theme.c.lane, borderTopColor: theme.c.border, borderBottomColor: theme.c.border }]}
                          />
                        ))}
                        <TodayTone pages={pages} mode={mode} origin={origin} today={today} track={pagerStyle} theme={theme} bands={sectionsLayout.sections} offset={BAND_OFFSET} left={axisW} />
                        {/* KV-08: quiet hour lines in every band (a 4-h range shows four fields), a short tick in the axis, a hairline over the days */}
                        {sectionsLayout.sections.flatMap((s) =>
                          hoursInside(s.fromMin, s.toMin).map((m) => (
                            <View
                              key={`${s.id}:${m}`}
                              {...HOUR_TICK_MARK}
                              style={[
                                styles.hourLine,
                                BAND_SLIDE,
                                { left: axisW - HOUR_TICK_IN_AXIS, top: BAND_OFFSET + minuteToY(m, sectionsLayout.scale.from, sectionsLayout.scale.to, sectionsLayout.scale.top, sectionsLayout.scale.height), backgroundColor: theme.c.border },
                              ]}
                            />
                          )),
                        )}
                      </View>
                    ) : (
                      // Stundenlinien einmal über alle Tage (wie die Bänder) statt je Spalte: 24 statt 3 × 7 × 24 Knoten – der Wechsel ins
                      // Stundenraster baut so nur noch die Blöcke auf (D15).
                      <View style={[styles.passive, { left: axisW, backgroundColor: theme.c.lane }]}>
                        <TodayTone pages={pages} mode={mode} origin={origin} today={today} track={pagerStyle} theme={theme} />
                        {Array.from({ length: 24 }, (_, h) => (
                          <View key={h} style={[styles.hourLine, { top: h * hourHeight, backgroundColor: theme.c.border }]} />
                        ))}
                      </View>
                    )}
                    {/* r14-ka1: the axis's right line drawn over it – the strip's targets take its whole 44 px (D7) */}
                    <View style={[styles.axisLine, { left: axisW - 1, backgroundColor: theme.c.border }]} />
                    <View style={[styles.axis, { width: axisW }]} {...AXIS_MARK}>
                      {!measured
                        ? null
                        : rangesMode
                        ? (
                            <>
                            <RangeAxis
                              sections={sectionsLayout.sections}
                              ranges={timeRanges}
                              labels={rangeLabels}
                              gaps={sectionsLayout.gaps}
                              scale={sectionsLayout.scale}
                              offset={BAND_OFFSET}
                              axisW={axisW}
                              gridWidth={columnWidth * days.length}
                              touch={drag.isTouch}
                              scrollGesture={drag.scrollNative}
                              snapMinutes={settings.snapMinutes}
                              theme={theme}
                              onEdit={openRangeEdit}
                              onAdd={(slot, x, y) => addRange(x, y, slot)}
                            />
                            {addInHead ? null : addRangeButton}
                            </>
                          )
                        : Array.from({ length: 24 }, (_, h) => (
                            <Text key={h} style={[styles.axisLabel, { top: h * hourHeight - 7, fontFamily: FONT.mono, color: theme.c.muted }]}>
                              {h === 0 ? '' : `${String(h).padStart(2, '0')}:00`}
                            </Text>
                          ))}
                    </View>
                    <View style={[styles.columnsClip, { left: axisW }]} onLayout={onClipLayout}>
                      <Animated.View style={[styles.pagerRow, pagerStyle]}>
                        {pages.map((idx) => (
                          <View key={idx} style={[styles.page, { left: `${idx * 100}%` }]} aria-hidden={idx !== curIdx} {...pageMark(idx === curIdx)}>
                            {pageDates(mode, origin, idx).map((date) => (
                              <DayColumn.Body
                                key={date}
                                date={date}
                                dayIndex={days.indexOf(date)} dayCount={days.length}
                                width={idx === curIdx ? columnWidth : nearWidth}
                                // R14-KA1-B1: the days end with the bands – the room of „+ Bereich“ below them is the strip's
                                // alone (nothing of a day under the pair, R14-GF7-B1)
                                height={rangesMode ? bandsFoot : gridContentHeight}
                                items={dayItems.get(date)?.timed ?? NO_ITEMS}
                                columnOf={columnOf}
                                timeRanges={timeRanges}
                                sections={rangesMode ? sectionsLayout : NO_SECTIONS}
                                timeRangesEnabled={rangesMode}
                                hourHeight={hourHeight}
                                theme={theme}
                                drag={drag}
                                onSelect={onSelectBlock}
                                nowLine={date === today}
                                defaultDuration={settings.defaultDurationMin}
                                onCreate={onCreate}
                                createColorKey={createColorKey}
                                docCounts={docCounts}
                                labels={labels}
                                measureEpoch={measureEpoch}
                              />
                            ))}
                          </View>
                        ))}
                      </Animated.View>
                    </View>
                  </Animated.View>
                </Animated.ScrollView>
              </NativeScrollWrap>
              <EdgeZone side={-1} inset={axisW} width={drag.isTouch ? EDGE_INSIDE_TOUCH : EDGE_INSIDE_MOUSE} owner={dragOwner} theme={theme} />
              <EdgeZone side={1} inset={barW} width={drag.isTouch ? EDGE_INSIDE_TOUCH : EDGE_INSIDE_MOUSE} owner={dragOwner} theme={theme} />
              {/* r14-kl (N224 question 7, E3): „Löschen“ while a block or chip is lifted – the phone's bar at the height of the
                  „+“, between the two day edges; it takes no pointer (the „+“ stays free at rest) */}
              <CalendarDeleteBar theme={theme} owner={dragOwner} barRef={deleteBarRef} insetBottom={insetBottom} left={axisW + edgeInside + EDGE_GUTTER} right={barW + edgeInside + EDGE_GUTTER} bodyLeft={sideW} drawer={drawerShown} />
            </View>
          </Detect>
          {/* r14-ka2 (requirement 6, E16): the days step aside for the details over the calendar, a shadow at the strip's edge */}
          <GridShift theme={theme} days={days} columnWidth={columnWidth} gridLeft={sideW + axisW} axisWidth={axisW} barWidth={barW} viewWidth={fullW} shiftX={gridShiftX} onShift={onGridShift} />
        </View>
      </View>
      <GestureEscape drag={drag} />
      {/* r14-ak (E62): the bar of a chosen place, its own layer over the calendar (renders on its own) */}
      <CreateSpotLayer touch={drag.isTouch} left={sideW} />
      {/* r13-u2: the detail card, its own layer over the calendar (renders on its own for open, switch and close) */}
      <DetailCardLayer />
      {/* r13-w5: the card of a routine day, the same place in a layer of its own */}
      <RoutineCardLayer />
      {rangeEdit ? <RangeEditPopover rangeId={rangeEdit.id} x={rangeEdit.x} y={rangeEdit.y} onClose={() => setRangeEdit(null)} /> : null}
      {rangeList ? <RangeListPopover x={rangeList.x} y={rangeList.y} onClose={() => setRangeList(null)} /> : null}
      {/* r14-gf7 (systemanalyse F-6): below 768 px the narrow head has no „+ Aufgabe“ or „+ Termin“ – the „+“ with the mouse too,
          as on the phone board; beside the day body's scroll bar (barW, classic bars with the mouse). r14-al2 (E48, E51): one „+“
          with the sheet „Neu“ (column and kind) instead of the pair; at the touch the only create button (the head has none) */}
      {narrow || drag.isTouch ? <CalendarCreateFab theme={theme} columns={trayColumns} sheet={create.newSheet} barRight={barW} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  // Nachbesserung r14-sl1 (R14-SL1-G1): the closed drawer waits beyond the split's left edge – clipped there, never over the details
  // on the left (web: `overflow: clip` by the settle rule, SPLIT_MARK; natively `hidden`)
  split: { flex: 1, flexDirection: 'row', ...(Platform.OS === 'web' ? null : { overflow: 'hidden' as const }) },
  gridArea: { flex: 1, minWidth: 0 },
  // the gliding hull clips its content (TrayHull; web: `overflow: clip` via ensureSettleRule); the content keeps the bar's width
  // and stays left. r13-gk5 (SPEZ-N195 §7.3, K10): under the head 12 px, every row of the bar from x 16 (before 14)
  sideInner: { flex: 1, paddingTop: 12 },
  sideChip: { paddingHorizontal: 16, paddingBottom: 10, alignItems: 'flex-start' },
  // r14-ka2 (requirement 5): the filter's selector over the tray's width, 12 px to the list (as the chips' row was)
  sideFilter: { paddingHorizontal: 16, paddingBottom: 12 },
  // r14-ka2: the drawer's own head row – the open bar's head cell (sideHeadInner) as a row of the drawer, with its hairline
  drawerHead: { flexDirection: 'row', alignItems: 'center', gap: CALENDAR_HEAD.gap, paddingLeft: CALENDAR_HEAD.sidePad, paddingRight: CALENDAR_HEAD.gap, borderBottomWidth: 1 },
  // r14-ka2: at the touch both buttons of the tray's head are 44 px – 4 px gaps leave „Ablage · 22 offen“ its 128 px in 248 (the
  // head's 8 cut it to „Ablage · 4 of…“ at 1180 × 820); on the phone its edge is the phone bar's 8 px, where the handle stands
  trayHeadTouch: { gap: 4, paddingRight: 4 },
  drawerHeadNarrow: { paddingLeft: CALENDAR_HEAD.phoneSidePad },
  sideHidden: { paddingHorizontal: 16, paddingBottom: 10, alignItems: 'flex-start' },
  sideScroll: { flex: 1 },
  sideList: { paddingHorizontal: 16, paddingBottom: 16, gap: TRAY_GROUP_GAP },
  // the gap between a group's chips is the one the tray's packs are laid out with (trayPackGeometry, r13-kd6a)
  // r13-gk2 (N187, SPEZ §4.2, A7): the head is 56 px and its hairline with the mouse and on the phone, 60 + 1 at the touch
  head: { height: CALENDAR_HEAD.rowH + 1, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1 },
  headTouch: { height: CALENDAR_HEAD.rowHTouch + 1 },
  headNarrow: { gap: CALENDAR_HEAD.phoneGap, paddingHorizontal: CALENDAR_HEAD.phoneSidePad },
  // r13-gk5: the wide head's own row beside the bar's head cell (side padding 16, gap 8)
  headMain: { flex: 1, minWidth: 0, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: CALENDAR_HEAD.gap, paddingHorizontal: CALENDAR_HEAD.sidePad },
  // the open bar's head in the calendar's head: clipped while it glides, its content as wide as the bar
  sideHeadCell: { alignSelf: 'stretch', overflow: 'hidden' },
  sideHeadInner: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: CALENDAR_HEAD.gap, paddingLeft: CALENDAR_HEAD.sidePad, paddingRight: CALENDAR_HEAD.gap },
  flexFill: { flex: 1 },
  // the place group (handle, title, week control): one row with the head's gap
  headLeft: { flexDirection: 'row', alignItems: 'center', gap: CALENDAR_HEAD.gap, flexShrink: 0 },
  // the view group and the create buttons take the free room before them (at least 16: the rule reckons it)
  headRight: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: CALENDAR_HEAD.gap, flexShrink: 0 },
  headRightNarrow: { gap: CALENDAR_HEAD.phoneGap },
  // r14-ka1: the head's part in the phone's one row across (the bar draws it between switcher and tools)
  inlineHead: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: CALENDAR_HEAD.phoneGap },
  // 12 px between the two switches: the row's gap and 4 more; 24 to the create buttons
  headSwitchGap: { marginLeft: CALENDAR_HEAD.switchGap - CALENDAR_HEAD.gap, flexShrink: 0 },
  headCreate: { marginLeft: CALENDAR_HEAD.groupGap - CALENDAR_HEAD.gap, flexShrink: 0 },
  // „Ablage“ Inter 600 14/20 ink, „· 4 offen“ 500 ink2 (SPEZ-N195 §5.2, §7.2: the bar's head and the drawer's alike)
  trayTitle: { fontSize: TYPE.control, lineHeight: LINE.control, flexShrink: 1 },
  trayEmpty: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  dayHeaders: { flexDirection: 'row', borderBottomWidth: 1 },
  // r13-k1: above the day body while an all-day item's edited title reaches over it
  headersLifted: { zIndex: 2 },
  // over the day body's scrollbar: the full height of date bar and all-day row (r12fs/fs3)
  barJoint: { alignSelf: 'stretch' },
  clip: { flex: 1, overflow: 'hidden' },
  // r13-k1 (R13-K1-B5): the all-day row's clip while an item's title is edited – as tall as row and body together (marginBottom −body
  // height, the stretch takes it), presses below the row go through to the body
  clipOpenDown: { pointerEvents: 'box-none' },
  pagerRow: PAGER_ROW,
  page: PAGE,
  allDayRow: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth },
  allDayAxis: { justifyContent: 'center', alignItems: 'flex-end', paddingRight: 6, borderRightWidth: 1 },
  axisCell: { borderRightWidth: 1, alignItems: 'flex-end', justifyContent: 'center', paddingRight: 6 },
  // r14-ka1: „+ Bereich“ at the strip's end – a bare symbol over the strip's width (Attrappe A), hover and press on control tones
  rangeAdd: { position: 'absolute', left: 0, right: 0, alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  // R14-KA1-B1: the mouse's „+“ in the date bar's cell above the strip – centred, the size of the head's icon buttons
  axisCellAdd: { alignItems: 'center', paddingRight: 0 },
  rangeAddHead: { width: RANGE_ADD_H, height: RANGE_ADD_H, borderRadius: RADIUS.control, alignItems: 'center', justifyContent: 'center' },
  rangeAddHeadTouch: { position: 'absolute', left: 0 },
  body: { flex: 1 },
  zoomLayer: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, transformOrigin: 'top' },
  // r14-kl: the scroll content's height (BarRoom) – it takes no press, the layers above it draw
  barRoom: { width: '100%', pointerEvents: 'none' },
  passive: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, pointerEvents: 'none' },
  // r14-ka1: above the day columns (react-native-web gives every view z-index 0) – what the strip shows beyond its 36 / 44 px
  // (the guide's line, a gap's shown „+ Bereich“) lies over the days
  axis: { position: 'absolute', left: 0, top: 0, bottom: 0, zIndex: 2 },
  // r14-ka1: the axis's line on its last pixel, above its bands (a hovered band keeps the line), never a target
  axisLine: { position: 'absolute', top: 0, bottom: 0, width: 1, zIndex: 3, pointerEvents: 'none' },
  hourLine: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth },
  axisLabel: { position: 'absolute', right: 8, fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, fontVariant: ['tabular-nums'] },
  band: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1, borderBottomWidth: 1 },
  columnsClip: { position: 'absolute', top: 0, right: 0, bottom: 0, overflow: 'hidden' },
  edgeZone: { position: 'absolute', top: 0, bottom: 0, pointerEvents: 'none' },
  edgeBar: { position: 'absolute', top: 0, bottom: 0, width: 4, transformOrigin: 'bottom' },
});
