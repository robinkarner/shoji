// Tagesspalte (Plan §6.4): Kopf (Wochentag + Zahl; heute wie die aktuelle Woche im Board: TodayMark.tsx), Ganztägig-Zeile (aufklappbar),
// Körper mit Zeitbereich-Abschnitten (ab 468 px zwei nebeneinander, Überlauf „+ n weitere“; Zuordnung, Reihenfolge und Maße aus
// core/layout/rangeSections) oder Stundenraster, Blöcke mit Extended-Griffen, beim Ziehen im Zeitbereich Umriss und Landeplatz
// (TargetMarks, r12fs/fs3), im Stundenraster der Snap-Geist, Jetzt-Linie. Die Quelle eines Drags bleibt nach dem Rand-Blättern montiert, weil der
// Kalender ihre ganze Seite in der Spur hält (Plan §5.6, pinnedRow-Äquivalent) – dieselbe Instanz, kein Neumontieren.
//
// Tipp (D4): Loslassen ohne Bewegung (< 10 px) ist ein Tipp, egal wie lange gedrückt wurde (kein maxDuration). Am Touch zeigt
// ein leiser Druck-Zustand (D5, Skalierung + Wash über eine SharedValue) nach kurzer Verzögerung, dass der Finger angekommen
// ist – beim Scrollen bleibt er aus. r13-u4 (U-E8, „Ziehen oder Text“): während der Titelbearbeitung (ein neuer Block, ein
// Doppeltipp – der Titel schreibt) bleiben die Gesten dieselben Instanzen wie am Kasterl: der Tipp scheitert über eine
// SharedValue, der Zug gehört genau auf dem Text dem Text (der Pan gibt in onTouchesDown auf, `textZone`), daneben zieht er den
// Block; das Heben speichert den Titel, die Bearbeitung endet nach dem Ablegen (das Feld behält bis dahin den Pointer-Capture,
// R13-U4-B1). Vorher trug der Block beim Bearbeiten gar keine Geste und hing danach per key neu
// an (RNGH Web ließ einen deaktiviert montierten, dann eingeschalteten Tap stumm, Befund) –
// ohne Ein- und Ausschalten braucht es den key nicht mehr.
// Checkbox (r12s/p04): top right in the block (where the old done tick sat), centred at the end of one-row blocks; a sibling
// of the block's button and gesture area – a press on it toggles done and never selects, lifts or resizes the block.
// r13-w5: a routine day (routineDays.ts, computed) is a block like any other – its circle checks its day (today and past, never
// a future one: then it only shows the state), missed is grey with an empty circle; it has no grips and no title editing, and it
// moves within its week only (the lock in its drag source, W-E10).
// r14-zz (KE14): the time line takes the circle's column (the circle stands beside the title) and shows what fits whole – the note's
// sign goes first, then the category, then the end of the time (core/layout/secondLine blockLine); never a half sign or time.
// r14-gk (E41, N293): a block carries no corner dots (r14-gp had them in its padding) –
// with the mouse, at the touch, in every width; hovering shows its frame alone, as before r14-gp.

import { memo, type ReactElement, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, type GestureResponderEvent, type LayoutChangeEvent, Platform, Pressable, type StyleProp, StyleSheet, type TextStyle, View } from 'react-native';
import { Gesture, GestureDetector, type PanGesture } from 'react-native-gesture-handler';
import Animated, { type SharedValue, useAnimatedRef, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';
import { useStore } from 'zustand';

import { shownDone } from '@/core/domain/doneFilter';
import { dragDuration, estimateSpoken, estimateText } from '@/core/domain/duration';
import { hhmmOf, minutesOf, weekDays } from '@/core/domain/isoWeek';
import { freshTitle, isEvent } from '@/core/domain/itemKind';
import { keepsRangeOnAllDay, type NewItemSpot } from '@/core/domain/moveRules';
import { precisionOf } from '@/core/domain/placement';
import { shownLabelOf } from '@/core/domain/labels';
import { NOTE_SIGN_SPOKEN } from '@/core/domain/shortNote';
import type { CategoryColorKey, Column, Id, IsoDate, Item, Label, TimeRange } from '@/core/domain/types';
import { ALL_DAY_CELL_LINE, allDayPads, type AllDayRow, allDayRow, type AllDayRowInput } from '@/core/layout/calendarChrome';
import { type BlockTextMetrics, blockStackMin, blockTextLayout, blockTitleRows } from '@/core/layout/blockTextLayout';
import type { TitleZone } from '@/core/layout/titlePress';
import { BLOCK_BORDER, BLOCK_CHECKBOX_MIN_WIDTH, BLOCK_CHECKBOX_RESERVE, BLOCK_PAD_Y, BLOCK_PAD_Y_COMPACT, blockCheckboxGeometry, SMALL_CHECKBOX_HIT_MOUSE } from '@/core/layout/cardCheckbox';
import { type CompactBlockMetrics, compactHeight, compactLines, compactLineWidth, compactRows, compactShowsTime, compactTextWidth, compactWraps, durationSignFits, type LabelFace, labelFace, NARROW_ROWS_BELOW, NARROW_ROWS_MAX, NARROW_ROWS_PAD_LEFT, NARROW_ROWS_PAD_RIGHT, quietSignFits } from '@/core/layout/compactBlock';
import { BLOCK_JOINT_PX, type HourEntryMetrics, hourEntryRect, type HourSlot, packHourGrid } from '@/core/layout/calendarPacking';
import { allDayGroupKey, hourRowMeta } from '@/core/layout/calendarOrder';
import type { SpotRect, SpotSpan } from '@/core/layout/createSpot';
import { anchorWithSheet, endGripClearance, sheetInDay, titleWritePlace } from '@/core/layout/detailCardPlacement';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { rangeLoads } from '@/core/layout/rangeLoad';
import { type RangeSectionMetrics, sectionBox, sectionFreeHeight, sectionHalfWidth, sectionMembers, sectionSlotWidth, sectionTitleCap } from '@/core/layout/rangeSections';
import { allDayPackId, groupRun, sectionPackId, sectionSortGroup } from '@/core/layout/sectionReflow';
import { type BlockLine, blockLine, blockSignAir } from '@/core/layout/secondLine';
import { minuteToY, type TimeRangeLayout } from '@/core/layout/timeRangeLayout';
import { CAL_ALL_DAY, CAL_RANGE, CAL_TIME, CAL_TRAY } from '@/core/physics/calendarHit';
import { TAP_ANY_DURATION_MS } from '@/core/physics/springs';
import { useMountProbe, useRenderProbe } from '@/dev/renderProbe';
import { useViewSceneActive } from '@/ui/app/viewScene';
import { toggleDoneFromView } from '@/ui/board/cardTap';
import { InlineTitle, type InlineTitleProps, type TitleZoneTarget } from '@/ui/board/InlineTitle';
import { anchorOf } from '@/ui/board/popupFocus';
import { Text } from '@/ui/common/AppText';
import { Checkbox } from '@/ui/common/Checkbox';
import { DOC_CLIP_SIZE } from '@/ui/common/DocClip';
import { durationSignWidth } from '@/ui/common/DurationSign';
import { usePastEvent } from '@/ui/common/EventMark';
import { LABEL_GLYPH_GAP, LABEL_GLYPH_SIZE, LabelTag, useShownLabel, useShownShade } from '@/ui/common/LabelTag';
import { controlSize } from '@/ui/common/IconButton';
import { ringedMark, selectionRing } from '@/ui/common/selectionSign';
import { struckStyle } from '@/ui/common/struckText';
import { blockTitleCut, blockTitleHyphenates, blockTitleLines, blockTitleSyllableLines, blockTitleSyllableRows, blockTitleWordLines, labelWidth, monoTextWidth, shownText, uiTextWidth, widestPiece } from '@/ui/common/measureText';
import { isDragActive, useDragShared } from '@/ui/drag/DragContext';
import { grabMark } from '@/ui/drag/grabCursor';
import { useHoldPageScroll } from '@/ui/drag/holdPageScroll';
import { KEEP_OPEN_TOUCH } from '@/ui/inspector/keepOpen';
import { useAppStore } from '@/ui/state/appStore';
import { useTitleEdit } from '@/ui/state/itemUi';
import { useTitleSession } from '@/ui/state/titleSession';
import { notedSeriesNow, showsNote, useShownNoteKind } from '@/ui/state/seriesNotes';
import { useStageAdvance } from '@/ui/board/stageArrow';
import { webTransition } from '@/ui/theme/webTransition';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { BLOCK_LINE_GAP, BlockSigns } from './BlockSigns';
import { handleBlockTap } from './blockTap';
import { CreateSpotPreview } from './CreateSpotPreview';
import { hostTitleInCard, type MeasurableView, registerCardAnchor, titleHostsNow, useRoutineCard } from './detailCardState';
import { DockOver, HoverWash, SnapGhost, TargetMarks } from './DropMarks';
import { EditLift } from './EditLift';
import { useNowMinute } from './nowMinute';
import { setOpenSection, setOpenSectionHeight, useOpenSections } from './openSections';
import { isRoutineDay, toggleRoutineDayFromView } from './routineDays';
import { SectionLoad } from './SectionLoad';
import { SectionSlot } from './SectionSlot';
import { pagePoint, TAP_SLOP_PX, useTapPress } from './tapPress';
import { DAY_COLUMN, DayHeader, todayFill } from './TodayMark';
import { useTrayKeyboard } from './trayKeyboard';
import { type CalendarDragController, type DragSource, type ResizeEdge, selectHovered, TRAY_SCROLL_ALLDAY, TRAY_SCROLL_BODY } from './useCalendarDrag';

/*
 * Breite der Tagesspalten (Kopf, Ganztägig, Körper): sie teilen sich die Seite der Spur zu gleichen Teilen (styles.column, flex),
 * statt eine feste Pixelbreite zu tragen. Gleitet die Seitenleiste (Ablage auf/zu, Details in-flow), folgen sie so in jedem
 * Frame der Breite der Spur – ohne React-Render, ohne Lücke rechts und ohne dass Spalten über ihre Seite hinausragen (vorher
 * glitten Leiste und Spalten zeitversetzt: die Nachbarwoche lag 150–300 ms über Mo/Di, Runde 11 K06). Die `width`-Props bleiben
 * für den Inhalt (Blockbreiten, zwei Spalten im Abschnitt), der aufgeschoben nachzieht.
 */
/** Breitenwechsel der Blöcke (Ablage auf/zu, Inspector, Fenster) gleiten statt zu springen – nur Web, nur Lage und Breite. */
const SLIDE_LW = webTransition('left, width');
/** Abschnitte gleiten mit den Bändern in ihre neue Lage (Körperhöhe ändert sich je Woche mit der Ablage). */
const SLIDE_TH = webTransition('top, height');

const RESIZE_CURSOR = (Platform.OS === 'web' ? { cursor: 'ns-resize' } : {}) as object;
/** Extended-Griffe (Plan §6.4): Maus 8 px im Block (bei kurzen Blöcken 5), Touch 44 px um die Kante, nur nach Tap. */
const HANDLE_MOUSE = 8;
const HANDLE_MOUSE_SHORT = 5;
const HANDLE_TOUCH = 44;
/** The part of the touch's 44-px grip target inside the block (at most a quarter of a short block); the rest lies outside. */
const HANDLE_TOUCH_INSIDE = 14;
/** r13-kd3: the circle of the touch's end grip over an open sheet (its zone stays HANDLE_TOUCH). */
const HANDLE_DOT = 12;
/**
 * r14-gf6 (N214-5 „im Vortag“, Robin's pictures 1 and 7): at the touch the open title wraps in at least this width inside its own
 * day (sheetInDay) – the readability floor of the touch (tests/web/lesbarkeitRegeln.ts, about 18 letters a line); before, a target
 * of 160 let the sheet of Robin's 173-pt day (131 pt for the title) reach 33 pt into the day before. The checkbox leaves the sheet
 * while the title is written where the day gives less. R14-GF6-B1/G1/G2: it is the floor too – a day that cannot give it (88 px
 * broke „Hausverwaltung“ at the iPad's 1180 across) writes the title in the card's head or the panel (titleWritePlace).
 */
const SHEET_TEXT_MIN_TOUCH = 120;
/** Druck-Zustand am Touch (D5): erst nach dieser Verzögerung (beim Scrollen bricht der Tipp vorher ab), dann kurz eingeblendet. */
const PRESS_DELAY_MS = 70;
const PRESS_IN_MS = 90;
const PRESS_OUT_MS = 140;
const PRESS_SCALE = 0.03;
const PRESS_WASH = 0.07;
const BLOCK_PAD_X = 8;
/** The block's coloured left border (styles.block borderLeftWidth). */
const BLOCK_BORDER_LEFT = 3;
const BLOCK_PAD_X_NARROW = 5;
const BLOCK_MIN_H = 18;
/** Below this width a block in the hour grid is narrow (packed beside others): no time, the narrow padding. */
const NARROW_BLOCK_W = 84;
/**
 * Below this text width no title breaks inside a word (r13-u2): a compact block keeps one line with „…“, a block in the hour grid
 * breaks only between words (R13-U2-B4) – two or three items side by side leave 15 to 50 px, and every word broke letter by letter.
 */
const MIN_WRAP_WIDTH = 60;
/** The hour grid's text rule (r13-u2, U-E6, core/layout/blockTextLayout): border, padding and lines from the tokens. */
const BLOCK_TEXT: BlockTextMetrics = {
  border: BLOCK_BORDER,
  padY: BLOCK_PAD_Y,
  titleLine: LINE.block,
  timeLine: 2 + LINE.blockMeta,
  narrowBelow: NARROW_BLOCK_W,
  padX: BLOCK_PAD_X,
  padXNarrow: BLOCK_PAD_X_NARROW,
  checkboxReserve: BLOCK_CHECKBOX_RESERVE,
  minWrapWidth: MIN_WRAP_WIDTH,
};
/**
 * Compact blocks (all-day row, time-range sections, r13-u2 requirement 2): frame 2 + padding 8 + one 16-px title line (26 px),
 * each further title line 16 px, the time line 2 + 14; at most 6 title lines, then „…“ (U-E6). Borders 3 left (the column colour)
 * and 1 right, padding and checkbox reserve as in the hour grid.
 */
export const COMPACT_METRICS: CompactBlockMetrics = {
  borderLeft: 3,
  borderRight: BLOCK_BORDER,
  padX: BLOCK_PAD_X,
  padXNarrow: BLOCK_PAD_X_NARROW,
  narrowBelow: NARROW_BLOCK_W,
  checkboxReserve: BLOCK_CHECKBOX_RESERVE,
  checkboxMinWidth: BLOCK_CHECKBOX_MIN_WIDTH,
  clipReserve: DOC_CLIP_SIZE + 4,
  oneLineH: 2 * BLOCK_BORDER + 2 * BLOCK_PAD_Y_COMPACT + LINE.block,
  titleLine: LINE.block,
  timeLine: 2 + LINE.blockMeta,
  maxLines: 6,
  minWrapWidth: MIN_WRAP_WIDTH,
};

/** A compact block's title lines and height (r13-u2, requirement 2). */
export interface CompactSize {
  lines: number;
  height: number;
  /** r13-kd3 (requirement 9): how it shows its label (labelFace) – with `labelLine` the name takes a line of its own below the title. */
  label: LabelFace;
  labelLine: boolean;
  /** r13-kd7: the estimate „~1 h“ that stands at the title's end ('' = none or no room: durationSignFits, it costs no line). */
  duration: string;
  /** r13-si1: the width the title wraps in (0 = one line with „…“) – the block draws the title hyphenated for it (shownText). */
  textWidth: number;
  /** r14-ka1 (requirement 6): the width of the title's syllable rows in a narrow day (compactRows), 0 = none. */
  rowsWidth: number;
}

/**
 * Title lines and height of a compact block in a slot this wide – THE one height source of the all-day row, the sections, their
 * fit („+ n weitere“) and the landing place (Calendar → drag geometry). The title is measured like the board's (measureText:
 * canvas with the loaded face); the paperclip (documents, no time line) takes its room (r14-ks: no grip in any input mode). `cap` =
 * the collapsed all-day row's lines per item (the label's line counts into it). r13-u11: `labels` – the item's label; r13-kd3 (requirement 9, KV-14): its NAME stands in the meta line (after the time or the range's name) or in a line of its
 * own below the title where `cap` leaves two lines (labelFace), its symbol alone at the title's end only where no line is free;
 * r13-g31: a short note's sign takes room at the title's end where it fits (quietSignFits); r13-g24: a series' one too (useMeasureEpoch).
 */
export function compactItemSize(item: Pick<Item, 'title' | 'start' | 'end' | 'kind' | 'recurrenceId' | 'labelId' | 'columnId' | 'note' | 'durationMin'>, slotWidth: number, o: { docs: boolean; labels?: ReadonlyMap<Id, Label>; cap?: number; meta?: boolean }): CompactSize {
  // r14-ka1 (requirement 6): no time line in a narrow day (the block's view: restTime) – the title takes its row
  const timeLine = compactShowsTime(!!(item.start && item.end), slotWidth);
  // r13-kf2 (A, B): a range item in the hour view's all-day row carries its range's name in the time line's place (`meta`)
  const shownMeta = timeLine || !!o.meta;
  // an appointment's block carries no checkbox (r13-u6, U-E10): its title takes the width – the same rule as the block's view
  // r13-w5: a week item of a series (one day a week) carries `Repeat` where the paperclip stands (BlockSigns)
  const hasLabel = !!o.labels && shownLabelOf(o.labels, item) !== undefined;
  const cap = o.cap === undefined ? Number.POSITIVE_INFINITY : Math.floor(o.cap);
  const label = labelFace({ label: hasLabel, width: slotWidth, metaLine: shownMeta, lineRoom: cap >= 2 }, COMPACT_METRICS);
  const labelLine = label === 'name' && !shownMeta;
  const text = { width: slotWidth, clip: o.docs && !timeLine, repeat: !!item.recurrenceId && !timeLine, label: label === 'sign' && !shownMeta, note: showsNote(item, notedSeriesNow()) && !timeLine, checkbox: !isEvent(item) };
  const plainW = compactTextWidth(text, COMPACT_METRICS);
  // r14-ka1 (requirement 6): in a narrow day the title takes up to two rows broken at words and syllables (compactRows)
  const rows = compactRows(slotWidth, plainW, COMPACT_METRICS);
  const rawLines = (w: number) => (compactWraps(w, COMPACT_METRICS) ? blockTitleLines(item.title, w) : rows ? Math.min(NARROW_ROWS_MAX, blockTitleSyllableLines(item.title, w).length) : 1);
  const hyphenated = rawLines(plainW);
  const lineCap = labelLine ? cap - 1 : cap;
  // r13-si1 (SI-E2, R13-SI1-B2): a title whose shown lines hold fewer characters hyphenated than plain is drawn plain (Block, the
  // same rule: blockTitleHyphenates) – counted plain
  const raw =
    compactWraps(plainW, COMPACT_METRICS) && !blockTitleHyphenates(item.title, plainW, compactLines(hyphenated, COMPACT_METRICS, lineCap))
      ? blockTitleLines(item.title, plainW, true)
      : hyphenated;
  const lines = compactLines(raw, COMPACT_METRICS, lineCap);
  // r13-kd7 (KV-09, KD7-E1): the estimate at the title's end only where the whole title keeps its lines – no height changes, no „…“
  const estimate = estimateText(item);
  const withW = estimate ? compactTextWidth({ ...text, duration: durationSignWidth(estimate) }, COMPACT_METRICS) : 0;
  const duration = estimate && durationSignFits({ width: slotWidth, textWidth: withW, lines: blockTitleLines(item.title, withW), linesWithout: raw }, COMPACT_METRICS) ? estimate : '';
  // r13-si1: the title wraps in the box beside the estimate where that stands (the same lines, durationSignFits), else in plainW
  const textWidth = compactWraps(plainW, COMPACT_METRICS) ? (duration ? withW : plainW) : 0;
  return { lines, height: compactHeight(lines, shownMeta || labelLine, COMPACT_METRICS), label, labelLine, duration, textWidth, rowsWidth: rows ? plainW : 0 };
}

/**
 * r14-zz (R14-ZZ-G2): does a range's name stand whole in the line below the title of a block in a slot this wide (hour view, all-day
 * row)? hourRowMeta asks it for the drawing (AllDay), the row's height (Calendar) and the sorting packs (sectionPacks) alike.
 */
export function rangeNameFits(slotWidth: number): (name: string) => boolean {
  const room = compactLineWidth(slotWidth, COMPACT_METRICS);
  return (name) => uiTextWidth(name, TYPE.eyebrow) <= room;
}

/** Web: the title wraps with hyphens (German) over the lines it has (U-E6). */
const HYPHENATE = (Platform.OS === 'web' ? { hyphens: 'auto', WebkitHyphens: 'auto' } : null) as object | null;
const GERMAN = (Platform.OS === 'web' ? { lang: 'de' } : null) as object | null;
/** HYPHENATE for the title drawn over its unchanged field (r14-kt, InlineTitle `drawnStyle`). */
const DRAWN_AUTO = (HYPHENATE ?? undefined) as TextStyle | undefined;
/** Abschnitt im Band-Modus: Innenabstand und Abstand der Blöcke (Höhenschätzung für „+ n weitere“). */
const SECTION_PAD_X = 4;
const SECTION_PAD_TOP = 6;
const SECTION_PAD_BOTTOM = 4;
/** The open section card's border (R13-KD6B-B4: it takes the padding's first pixel, the blocks stay where they stood). */
const SECTION_OPEN_BORDER = 1;
const SECTION_GAP = 4;
const MORE_LINE_H = 18;
/**
 * Ganztägig-Zeile (Calendar): 36 px; am Touch 44 px, damit „+n“ ein 44 × 44-Ziel ist (Plan §7.2) – in jeder Woche gleich, sobald
 * irgendein Tag des Bestands „+n“ braucht (allDayRowLayout).
 */
export const ALL_DAY_ROW_H = 36;
export const ALL_DAY_ROW_H_TOUCH_MORE = TOUCH_TARGET_MIN;
/**
 * Ganztägig-Zelle: Innenabstand und Abstand der Elemente. r14-kw (KE12): the items' edges are those of the items below them, per mode
 * (until then 2 px on both sides in both modes: in „Zeitbereiche“ 2 px wider than the blocks on each side).
 */
const ALL_DAY_PADS = { ranges: allDayPads(StyleSheet.hairlineWidth, SECTION_PAD_X), hours: allDayPads(StyleSheet.hairlineWidth) };
/**
 * What the collapsed row's height leaves out of a column's width (2 px on both sides, as before KE12): the row is as high as ever – a
 * title that needs a line more in the drawn cell ends in „…“, as the narrower items beside the open details do (R13-U2-B3).
 */
const ALL_DAY_ROW_ROOM = 4;
export const ALL_DAY_PAD_Y = 4;
export const ALL_DAY_GAP = 4;
/** Am Touch stehen zwei Elemente plus „+n“ (44 px) erst ab diesem Platz nebeneinander (je ≥ 44 px), sonst eins. */
const ALL_DAY_TWO_MIN_TOUCH = 3 * TOUCH_TARGET_MIN + 2 * ALL_DAY_GAP;
/** R13-W5-B2: the least title width of two items side by side beside „+n“ (about six letters), else one item takes both places. */
const ALL_DAY_TWO_MIN_TEXT = 40;
/** Höhe eines kompakten Blocks in der Ganztägig-Zeile (für die aufgeklappte bzw. gestapelte Zeile). */
export const ALL_DAY_ITEM_H = 2 + 8 + LINE.block;
/** „+n“ mit der Maus: schmal (Breite der Zahl). */
const MORE_BUTTON_MIN_W = 24;

/**
 * Fokus (Tab) und Enter: useKeyboardShortcuts.web.ts liest data-itemid (wie am Kasterl); data-selected und data-calhover (Hover,
 * KAL-16) für Tests und Hilfen.
 */
function webDataSet(itemId: Id, selected: boolean, hovered: boolean, extra?: Record<string, string>): object {
  return { dataSet: { itemid: itemId, selected: selected ? 'true' : 'false', calhover: hovered ? 'true' : 'false', ...ringedMark(selected), ...extra } };
}

/**
 * Hover (KAL-16, nur Web mit Maus): Ein- und Austritt an den Controller (drag.ui.hoverId); Stift und Finger lösen keinen Hover
 * aus (Touch unverändert). Nativ keine Hörer. Gemeinsam für Block, Griffzonen und Ablage-Chip.
 */
export function hoverHandlers(itemId: Id, drag: Pick<CalendarDragController, 'hoverIn' | 'hoverOut'>): object | null {
  if (Platform.OS !== 'web') return null;
  return {
    onPointerEnter: (e: { nativeEvent: { pointerType?: string } }) => {
      if (e.nativeEvent.pointerType === 'mouse') drag.hoverIn(itemId);
    },
    onPointerLeave: () => drag.hoverOut(itemId),
  };
}

/** The border of the edited title's sheet (styles.editSheet), inside which its field's surroundings are laid out (r14-tz). */
const SHEET_BORDER = { left: BLOCK_BORDER_LEFT, top: BLOCK_BORDER };
/**
 * Web (R14-TZ-B2): the sheet of an edited title with a drag gesture of its own. A long title's sheet reaches out of a short block,
 * and Gesture Handler's web asks a view only about presses inside its own box – there nothing lifted, with the mouse and by holding.
 * The gesture takes only those presses (makeDragGesture `overhang`). Mounted with the open sheet, so a block at rest builds one
 * gesture. Natively the block's gesture gets them anyway.
 */
function SheetDrag({ drag, itemId, host, dur, source, zone, touchAction, children }: { drag: CalendarDragController; itemId: Id; host: ReturnType<typeof useAnimatedRef<Animated.View>>; dur: number; source: DragSource; zone: SharedValue<TitleZone | null>; touchAction: 'none' | 'pan-y'; children: ReactElement }) {
  const pan = useMemo(() => drag.makeDragGesture(itemId, host, dur, source, zone, true), [drag, itemId, host, dur, source, zone]);
  return (
    <GestureDetector gesture={pan} touchAction={touchAction} userSelect="none" enableContextMenu={false}>
      {children}
    </GestureDetector>
  );
}

/** Web: `data-blockedit` on the overlay of a block's edited title (r13-k1, tests). */
const EDIT_SHEET_MARK = (Platform.OS === 'web' ? { dataSet: { blockedit: '1' } } : {}) as object;
/** Web: `data-blockmeta` on the range name of a compact block in the hour view's all-day row (r13-kf2, tests). */
const META_MARK = (Platform.OS === 'web' ? { dataSet: { blockmeta: '1' } } : {}) as object;
/** r14-bf: the now line under the elements, its dot over them, the line under „TAG“ at today (tests). */
const NOW_LINE_MARK = (Platform.OS === 'web' ? { dataSet: { nowline: '1' } } : { testID: 'now-line' }) as object;
const NOW_DOT_MARK = (Platform.OS === 'web' ? { dataSet: { nowdot: '1' } } : { testID: 'now-dot' }) as object;
const ALL_DAY_FOOT_MARK = (Platform.OS === 'web' ? { dataSet: { alldayfoot: '1' } } : { testID: 'all-day-foot' }) as object;
/** Web: `data-blocktime` on a block's time (the spec of the second line, r14-zz). */
const TIME_MARK = (Platform.OS === 'web' ? { dataSet: { blocktime: '1' } } : {}) as object;
/** Never „…“ in a clock time (r14-zz): what does not fit is left out before (core/layout/secondLine blockLine). */
const NO_ELLIPSIS = (Platform.OS === 'web' ? { textOverflow: 'clip' } : null) as TextStyle | null;

/**
 * Titelfeld im Block nur in der Ansicht, in der die Bearbeitung begann (Runde 11, Reiter bleiben montiert): useTitleEdit gilt
 * app-weit, Wochenboard und Kalender zeigen dasselbe Element. Ein zweites Feld im verborgenen Reiter schrieb beim Abbau seinen
 * alten Entwurf zurück (Board umbenannt → der verborgene Kalender setzte den alten Titel wieder). Verborgen oder erst später
 * sichtbar geworden: nur der Titel als Text.
 */
export function SceneInlineTitle({ wrap, ...props }: InlineTitleProps & { wrap?: (field: ReactNode) => ReactNode }) {
  const active = useViewSceneActive();
  const [startedHere] = useState(active);
  // r13-k1: the field in its sheet (the block's overlay), only where the field is
  if (startedHere && active) return wrap ? wrap(<InlineTitle {...props} />) : <InlineTitle {...props} />;
  return (
    <Text numberOfLines={1} style={[styles.blockTitle, { fontFamily: FONT.uiMedium, color: props.theme.c.ink }]}>
      {props.item.title}
    </Text>
  );
}

/**
 * Freie Fläche, deren Klick ein Element anlegt (Körper und Ganztägig, Plan §6.4):
 * - kein Tab-Halt: RN-Web gibt jedem Pressable tabindex 0, auch mit focusable={false} – je Zeile sieben stumme Tab-Halte;
 * - nur per Zeiger: auf der per Klick fokussierten Fläche ruft RN-Web onPress bei Enter/Leertaste mit dem rohen KeyboardEvent
 *   ohne nativeEvent auf (vorher TypeError in pressY);
 * - Tipp-Regel (D4): ein Klick, dem ein Weg ab 10 px vorausging, ist keiner – ein waagrechter Zug, einer über Spaltengrenzen
 *   oder aus der Lücke zwischen Zeitbändern legte sonst an der Spalte des Drucks mit der Höhe des Loslassens an (KAL-06; useTapPress).
 * `consume` (Körper): der Klick, den der Browser nach einem Anlege-Zug noch schickt, gehört zum Zug.
 */
function useFreeAreaPress(onPress: (e: GestureResponderEvent) => void, consume?: () => boolean): object {
  const tap = useTapPress(onPress, consume);
  return {
    ...tap,
    tabIndex: -1,
    ...(Platform.OS === 'web' ? { dataSet: { calfree: '' } } : null),
    onPress: (e: GestureResponderEvent) => {
      if ((e as { nativeEvent?: unknown }).nativeEvent) tap.onPress(e);
    },
  };
}

/** Höhe des Klicks relativ zur angeklickten Fläche: nativ locationY, im Web (DOM-Klick ohne locationY) aus clientY und der Fläche. */
function pressY(e: GestureResponderEvent): number {
  // ohne nativeEvent (RN-Web: Tastatur-Druck mit dem rohen KeyboardEvent) gilt die Oberkante
  const ne = (e.nativeEvent ?? {}) as unknown as { locationY?: number; clientY?: number };
  if (Platform.OS !== 'web') return ne.locationY ?? 0;
  const el = e.currentTarget as unknown as HTMLElement | null;
  const top = el?.getBoundingClientRect?.().top ?? 0;
  return (ne.clientY ?? 0) - top;
}

/** R14-AK-B2: what of the day body is in sight at a press `y` px in it, scrolled by `scrollTop` (it reaches to the window's foot). */
function sightAt(e: GestureResponderEvent, y: number, scrollTop: number): SpotSpan | undefined {
  const p = pagePoint(e);
  return p ? { top: scrollTop, bottom: y + Dimensions.get('window').height - p.y } : undefined;
}

/** Zielart der Quelle aus der Platzierungsstufe (0 Ablage · 1 Ganztägig · 2 Zeitbereich · 3 Uhrzeit). */
function sourceKindOf(precision: number): number {
  return precision === 1 ? CAL_ALL_DAY : precision === 2 ? CAL_RANGE : precision === 3 ? CAL_TIME : CAL_TRAY;
}

interface LiveResize {
  edge: ResizeEdge;
  min: number;
  /** start|end, für die der Wert gilt – nach Commit, Undo oder Verschieben verfällt er von selbst. */
  base: string;
}

interface BlockProps {
  item: Item;
  column?: Column;
  theme: Theme;
  drag: CalendarDragController;
  onSelect: (id: Id) => void;
  style: { top?: number; height?: number; left?: number; width?: number };
  /** Stundenraster: px je Minute (Live-Resize). */
  pxPerMin?: number;
  compact?: boolean;
  /** Kompakte Blöcke im Fluss (Ganztägig, Abschnitt): verfügbare Breite – bestimmt nur die Griffbreite im Mobile-Web. */
  slotWidth?: number;
  resizable?: boolean;
  defaultDuration: number;
  /** r13-u2 (requirement 2): a compact block in the flow (all-day row, section) – its title lines and height (compactItemSize). */
  size?: CompactSize;
  /** r13-kd2 (KV-16): hour grid – the fine gap above a block that starts where another ends (px; in style.top and .height). */
  joint?: number;
  /** r13-kf2: a range item in the hour view's all-day row – its range's name (in the label; as a line where `metaLine`). */
  meta?: string;
  /** r13-kf2: the name stands in the time line's place (hourRowMeta: only where the row has two lines). */
  metaLine?: boolean;
  /** r13-kd3 (R13-KD3-B3), r14-gf6: the room beside the block in its own day and in the page (blockRoom); none on a neighbouring page. */
  room?: BlockRoom;
  /** r13-kd6b: the block's place in its list's pack (sectionReflow.ts) – lifted, it sorts there; missing = it does not sort. */
  sort?: { pack: string; slot: number; lo: number; hi: number; scroll: number };
  /**
   * The block stands in the all-day row (AllDay): its drag source is that row, whatever its stage (R13-KF2-B4: a range item of the
   * hour view stands there and does not scroll with the grid).
   */
  allDayRow?: boolean;
  /** A drop on the all-day row keeps its range (keepsRangeOnAllDay; R13-KF2-B3: a routine day of a range may move there too). */
  keepsRange?: boolean;
}

/** Room left and right of a block (px to the edges). */
interface Room {
  left: number;
  right: number;
}

/** The room beside a block in its own day (r14-gf6, N214-5: the sheet stays there) and in the visible page (the narrowest days). */
interface BlockRoom {
  day: Room;
  page: Room;
}

/**
 * The room beside a block at `x` in its day `dayW` wide, `w` wide, on the day `dayIndex` of `dayCount` (−1: a neighbouring page,
 * none): in its own day and in the visible page.
 */
function blockRoom(dayIndex: number, dayCount: number, dayW: number, x: number, w: number): BlockRoom | undefined {
  return dayIndex < 0 ? undefined : { day: { left: x, right: dayW - x - w }, page: { left: dayIndex * dayW + x, right: (dayCount - dayIndex) * dayW - x - w } };
}

/** Druck-Zustand an (D5): verzögert – beginnt der Finger zu scrollen, bricht der Tipp vorher ab und nichts blitzt auf. */
export function pressIn(pressed: SharedValue<number>): void {
  pressed.value = withDelay(PRESS_DELAY_MS, withTiming(1, { duration: PRESS_IN_MS }));
}

/** Druck-Zustand aus (Loslassen, Abbruch, Lift). */
export function pressOut(pressed: SharedValue<number>): void {
  pressed.value = withTiming(0, { duration: PRESS_OUT_MS });
}

/** Web: ein Druck auf den Block neben dem Titelfeld nimmt dem Feld nicht den Fokus (Kompatibilitäts-mousedown nach dem Doppeltipp). */
function keepEditorFocus(e: { target?: unknown; preventDefault?: () => void }): void {
  const tag = (e.target as { tagName?: string } | null)?.tagName;
  if (tag !== 'TEXTAREA' && tag !== 'INPUT') e.preventDefault?.();
}

function Block({ item, column, theme, drag, onSelect, style, pxPerMin = 1, compact, slotWidth, resizable, defaultDuration, size, joint = 0, meta, metaLine, room, sort, allDayRow, keepsRange }: BlockProps) {
  useRenderProbe('Block');
  useMountProbe('Block');
  // r13-u2: the block subscribes to its own selection – a selection change renders the two blocks, never their day column; r13-w5: a routine day is „selected“ while its card is open
  const itemSelected = useAppStore((s) => s.selectedItemId === item.id);
  const routineSelected = useRoutineCard((s) => s.id === item.id);
  const selected = itemSelected || routineSelected;
  // r12c/p16b1: only whether the item has documents (a primitive) – the block shows the symbol without the number
  const hasDocs = useAppStore((s) => (s.docCountByItem.get(item.id) ?? 0) > 0);
  // r13-u11: its column's label – the symbol alone, where the block is wide enough (quietSignFits; compactItemSize reserves it)
  const label = useShownLabel(item);
  // r13-g31 (G31-E3): whether the item shows a short note (a boolean; r13-g24: its own or its series'; the tooltip reads at hover)
  const noted = useShownNoteKind(item) !== undefined;
  // r13-u8 (U8 requirement 8): an open task of a project column shows the arrow in the circle's place, its press = the next stage
  const advance = useStageAdvance(item.id);
  // nur activeId und die Id in den Mapper: der ganze Drag-Kontext machte jede seiner SharedValues zur Eingabe – jeder
  // Block wachte dann bei jedem Drag-Frame auf (Zeiger, Ghost, Kanten); das ganze Item wäre nur Ballast in der Closure
  const { activeId, phase } = useDragShared();
  const itemId = item.id;
  const ref = useAnimatedRef<Animated.View>();
  const startMin = item.start ? minutesOf(item.start) : -1;
  const endMin = item.end ? minutesOf(item.end) : -1;
  const timedItem = startMin >= 0 && endMin >= 0;
  // r13-kd7 (KV-10 row 4): into the grid it takes its duration – the clock time's, else its estimate, else the default
  const dur = dragDuration(item, defaultDuration);
  const precision = precisionOf(item);
  // nur das Gebiet der Quelle; die Ausgangsstelle (Leerdrop) misst der Controller beim Lift an der angezeigten Lage
  // r13-w5: a routine day moves within its week (W-E10); into the all-day row only when its rule has no time – R13-KF2-B3: or
  // where the row keeps its range (the hour view, the day of a range: only the day changes, moveDay takes the range)
  const routine = isRoutineDay(item) ? item.routineDay : undefined;
  const lockWeek = routine?.week;
  const lockAllDay = routine ? routine.ruleTime.kind === 'allDay' || !!keepsRange : true;
  // R13-KF2-B4: a block of the all-day row lifts from that row (it does not scroll with the grid), whatever its stage
  const sourceKind = allDayRow ? CAL_ALL_DAY : sourceKindOf(precision);
  // r13-kd6b: a block with a place in its list's pack sorts there (the tray's machinery: a section scrolls with the day body, the
  // all-day cell not); Space lifts it by the keyboard (data-traychip, trayKeyboard.ts), raised like the board's card meanwhile
  const [sortPack, sortSlot, sortLo, sortHi, sortScroll] = sort ? [sort.pack, sort.slot, sort.lo, sort.hi, sort.scroll] : ['', -1, 0, 0, 0];
  // r14-kl (requirement 4): a series element asks before the delete bar deletes it – a routine day, a week item of a series
  const series = !!item.recurrenceId;
  const source = useMemo<DragSource>(() => {
    const tray = sortPack ? { pack: sortPack, slot: sortSlot, lo: sortLo, hi: sortHi, scroll: sortScroll } : undefined;
    if (!lockWeek) return { kind: sourceKind, tray, asks: series };
    const week = weekDays(lockWeek);
    return { kind: sourceKind, lock: { from: week[0], to: week[6], allDay: lockAllDay }, asks: true };
  }, [sourceKind, lockWeek, lockAllDay, sortPack, sortSlot, sortLo, sortHi, sortScroll, series]);
  const keyLifted = useTrayKeyboard((st) => st.itemId === item.id);
  const isRoutine = routine !== undefined;
  const canResize = !!resizable && !isRoutine;
  // r13-u4: the title's drawn lines while it writes (null otherwise) – read by the pan once per press; the tap is blocked while
  // the title is edited (the same gesture instances, no key)
  const textZone = useSharedValue<TitleZone | null>(null);
  const tapBlocked = useSharedValue(0);
  const pan = useMemo(() => drag.makeDragGesture(item.id, ref, dur, source, textZone), [drag, item.id, ref, dur, source, textZone]);
  // Block verschwindet mitten im eigenen Drag (Tageswechsel, gelöscht): im Web käme kein Cancel – Abbruch anfordern
  const releaseSource = drag.releaseSource;
  useEffect(() => {
    const id = itemId;
    return () => scheduleOnUI(releaseSource, id);
  }, [releaseSource, itemId]);
  // Hover (KAL-16): nur dieser Block rendert bei Ein- und Austritt; abgebaut hinterlässt er keinen Hover-Rest
  const hovered = useStore(drag.ui, (s) => selectHovered(s, itemId));
  const hoverOut = drag.hoverOut;
  useEffect(() => () => hoverOut(itemId), [hoverOut, itemId]);
  const hoverProps = useMemo(() => hoverHandlers(itemId, drag), [itemId, drag]);
  const touch = drag.isTouch;
  const pressed = useSharedValue(0);
  // Touch am Handy (Plan §6.4 „Griffe 44 px nach Tap“): der erste Tipp auf einen Block mit Uhrzeit wählt nur aus – die Griffe
  // erscheinen; erst der zweite öffnet die Details-Route (blockTap.ts)
  const gripsFirst = drag.mode !== 'mouse' && canResize && style.top !== undefined && timedItem && !selected;
  // r13-kd3: the board's tap rule (blockTap.ts – selects, card, the title open in the block). Kein Zeitlimit (D4).
  const tap = useMemo(
    () =>
      Gesture.Tap()
        .maxDuration(TAP_ANY_DURATION_MS)
        .maxDistance(TAP_SLOP_PX)
        .runOnJS(true)
        .onTouchesDown((_e, manager) => {
          // the title is edited: a click into the field sets the caret, it does not select again (as at the card)
          if (tapBlocked.value === 1) manager.fail();
        })
        .onBegin(() => {
          if (touch) pressIn(pressed);
        })
        .onFinalize(() => {
          if (touch) pressOut(pressed);
        })
        .onEnd((e, ok) => {
          if (ok) handleBlockTap(item.id, e.absoluteX, e.absoluteY, onSelect, { routine: isRoutine, gripsFirst });
        }),
    [item.id, onSelect, gripsFirst, touch, pressed, tapBlocked, isRoutine],
  );
  // Titel in Bearbeitung: kein Tipp am Block (Cursor setzen statt auswählen); gezogen wird neben dem Text (r13-u4). R14-GF6-G1:
  // the edit may run in the card's head instead (titleWritePlace) – then the block keeps its face (`sheetOpen` below)
  const editing = useTitleEdit((st) => st.editingId === item.id);
  const stopEdit = useTitleEdit((st) => st.stop);
  const grip = drag.mode === 'grip';
  // r14-ks (E22, N236, ADR 0024): the whole block lifts in every input mode – in the mobile web after the hold, as natively
  // (until then only its grip); its body keeps pan-y there, a swipe scrolls, and from the lift the listener on the block keeps the
  // page still (holdPageScroll.ts)
  const gesture = useMemo(() => Gesture.Exclusive(pan, tap), [pan, tap]);
  useHoldPageScroll(ref, () => isDragActive(phase.value) && activeId.value === itemId, grip);

  // Live-Resize: Wert gilt nur für den Stand, an dem er gezogen wurde (Peer-Befund 2: kein hängender Rest nach Undo)
  const base = `${item.start ?? ''}|${item.end ?? ''}`;
  const [live, setLive] = useState<LiveResize | null>(null);
  const liveOk = live !== null && live.base === base;
  const shownStart = liveOk && live.edge === 'start' ? live.min : startMin;
  const shownEnd = liveOk && live.edge === 'end' ? live.min : endMin;
  const onLive = useCallback((edge: ResizeEdge, min: number | null) => setLive(min === null ? null : { edge, min, base }), [base]);
  const commitResize = drag.commitResize;
  const onCommit = useCallback(
    (edge: ResizeEdge, min: number) => {
      setLive({ edge, min, base });
      const clear = () => setLive(null);
      void commitResize(item.id, edge, min).then(clear, clear);
    },
    [commitResize, item.id, base],
  );
  const timed = style.top !== undefined;
  // Touch: Griffe nur am ausgewählten Block. Ein Druck auf einen Griff bei offenem Details-Overlay schließt die Details schon im
  // pointerdown (Tipp daneben, InspectorOverlay, Capture-Phase) – die Auswahl fällt, bevor RNGH den Druck am Griff sieht. Die
  // Griffe bleiben deshalb nach dem Auswahlverlust bis nach dem laufenden Ereignis stehen und, kommt der Druck auf einem an, bis
  // zu seinem Ende: der Zug ändert die Dauer (Tipp daneben wirkt am Ziel), statt dass RNGH auf dem eben abgebauten Griff
  // setPointerCapture versucht (InvalidStateError) und nichts geschieht (Runde 11).
  const [linger, setLinger] = useState(false);
  const [prevSelected, setPrevSelected] = useState(!!selected);
  if (prevSelected !== !!selected) {
    setPrevSelected(!!selected);
    setLinger(!selected && drag.mode !== 'mouse' && canResize && timed && timedItem);
  }
  const gripHeld = useRef(false);
  useEffect(() => {
    if (!linger) return;
    const t = setTimeout(() => {
      if (!gripHeld.current) setLinger(false);
    }, 0);
    return () => clearTimeout(t);
  }, [linger]);
  const onGripHeld = useCallback((held: boolean) => {
    gripHeld.current = held;
    if (!held) setLinger(false);
  }, []);
  const handlesFor = !!selected || linger;
  // Griffe nach Tap (Plan §6.4, Peer-Befund 1): am Touch nur am ausgewählten Block – sonst kapert die Zone den Scroll. r13-kd3
  // (requirements 2 and 4): they stay while the title is open – one click or tap opens it; the end grip lies over the sheet
  const resizeOn = canResize && timed && timedItem && (handlesFor || drag.mode === 'mouse');
  const resizeEndGesture = useMemo(
    () => (resizeOn ? drag.makeResizeGesture(item.id, 'end', startMin, endMin, onLive, onCommit, onGripHeld) : null),
    [resizeOn, drag, item.id, startMin, endMin, onLive, onCommit, onGripHeld],
  );
  const resizeStartGesture = useMemo(
    () => (resizeOn ? drag.makeResizeGesture(item.id, 'start', startMin, endMin, onLive, onCommit, onGripHeld) : null),
    [resizeOn, drag, item.id, startMin, endMin, onLive, onCommit, onGripHeld],
  );
  // Griff abgebaut mitten im Kantenziehen (Block gelöscht, Woche weg): RNGH Web schickt dann kein onFinalize – der Controller
  // räumt den Zug auf (sonst blieben resizeActive und die Esc-Ebene stehen und sperrten Anlegen und Esc app-weit)
  const releaseGesture = drag.releaseGesture;
  useEffect(() => {
    const gs = [resizeEndGesture, resizeStartGesture];
    return () => gs.forEach((g) => g && releaseGesture(g));
  }, [resizeEndGesture, resizeStartGesture, releaseGesture]);

  // gezogen: halb durchsichtig; gedrückt (Touch): leicht kleiner – beides nur transform/opacity auf dem UI-Thread
  const anim = useAnimatedStyle(() => ({ opacity: activeId.value === itemId ? 0.35 : 1, transform: [{ scale: 1 - PRESS_SCALE * pressed.value }] }));
  const wash = useAnimatedStyle(() => ({ opacity: PRESS_WASH * pressed.value }));
  // the checkbox beside the block dims with it while it is the drag source (opacity only, no press scale)
  const checkAnim = useAnimatedStyle(() => ({ opacity: activeId.value === itemId ? 0.35 : 1 }));
  // r13-w5 (W5 requirement 1): a missed routine day is grey – the quiet stripe, never red; R13-W5-B5: its fill is the quiet sunken tone of the past
  // (`slotFillPast`), never the white `surface` that read louder than the open days in the light theme (an appointment series' past day is no missed
  // one, R13-W5-B4: it keeps its column's colours like any past appointment); r13-g19 (G19-E1): else the shade of its category, a number per block
  const missed = routine?.state === 'missed';
  const cat = column && !missed ? theme.cat(column.colorKey) : theme.c.muted;
  const shade = useShownShade(missed || !column ? undefined : item);
  const soft = missed ? theme.c.slotFillPast : column ? theme.catShade(column.colorKey, shade) : theme.c.surface;
  const done = shownDone(item);
  // r13-u6 (U-E10): an appointment's block shows neither circle nor sign (the title takes the width); on a past day it reads
  // quieter, its title in ink2 without the strike (BM-10)
  const event = isEvent(item);
  const pastEvent = usePastEvent(item);
  const titleInk = done || pastEvent || missed ? theme.c.ink2 : theme.c.ink;
  const blockTop = timed && liveOk && style.top !== undefined ? style.top + (shownStart - startMin) * pxPerMin : style.top;
  const blockH = timed && liveOk ? Math.max(BLOCK_MIN_H, (shownEnd - shownStart) * pxPerMin - joint) : style.height;
  const timeText = timedItem ? `${hhmmOf(shownStart)}–${hhmmOf(shownEnd)}` : '';
  const startText = timedItem ? hhmmOf(shownStart) : '';
  // Form nach Platz (Stundenraster): schmale Blöcke (Überlappung) einzeilig mit „…“ und nur Startzeit, schmal UND kurz nur
  // der Titel (Peer-Befund 3); kurze Blöcke (< 44 px) als eine Zeile „Titel  14:15“ (Peer-Befund 4); sonst Titel mit so
  // vielen Zeilen, wie neben der Zeitzeile Platz ist. Kompakte Blöcke (Ganztägig, Abschnitt) messen an ihrem Platz.
  // r13-u2 (U-E6, N069): in the hour grid the block is as tall as its duration; from 44 px title and time stand one below
  // the other, the title wrapping over every line with room; below that one row, the title one step smaller, without the time;
  // narrow blocks (under 84 px) use the height the same way, without the time (core/layout/blockTextLayout). Compact blocks in
  // the flow (all-day row, sections) keep one title line here (their height after the title: U2 requirement 2).
  const blockW = style.width ?? slotWidth;
  const narrowBlock = blockW !== undefined && blockW < NARROW_BLOCK_W;
  const shortBlock = timed && blockH !== undefined && blockH < blockStackMin(BLOCK_TEXT);
  // Checkbox (r12s/p04): at the top right in the middle of the first title line (r12fs/fs7: from the block's
  // padding, normal or compact); a short timed block (one row „Titel 14:15“) centres it at the end of the row; too narrow a block
  // (many overlaps) shows none, and where its 44-px touch area would cover the block's middle it only shows the state (done is
  // toggled in the details then); an appointment none at all (r13-u6). r13-kd3: it stays while the title is open (one click opens
  // it) – the title keeps its width and wraps as at rest, nothing jumps under the second click of a double click
  const check = event
    ? null
    : blockCheckboxGeometry({ width: blockW, oneRow: shortBlock, hitSize: controlSize(SMALL_CHECKBOX_HIT_MOUSE, touch), compact: !!compact, titleLine: LINE.block });
  // r13-w5: a future routine day's circle only shows its state (no check ahead of the day)
  const checkLive = !!check && check.interactive && routine?.state !== 'upcoming';
  const gridText = timed && blockH !== undefined ? blockTextLayout({ height: blockH, width: blockW, hasTime: timedItem, checkbox: !!check }, BLOCK_TEXT) : null;
  // r13-kd3: while the title is open its sheet carries the time line below the field (as at rest), the block shows none
  // r14-ka1 (requirement 6): a compact block in a narrow day shows no time – its line is the title's second syllable row
  // (compactItemSize counts it so: the height stays), as a narrow block of the hour grid (blockTextLayout)
  const restTime = gridText ? (gridText.showTime ? timeText : '') : (blockW ?? 0) < NARROW_ROWS_BELOW ? '' : narrowBlock ? startText : timeText;
  // r14-ka1 (requirement 6): a compact block in a narrow day keeps 2 px after its edge and 1 px before its right border
  // (R14-KA1-G2; compactTextWidth reckons the same)
  const rowsBlock = !!compact && blockW !== undefined && blockW < NARROW_ROWS_BELOW;
  const padX = rowsBlock ? NARROW_ROWS_PAD_LEFT : narrowBlock ? BLOCK_PAD_X_NARROW : BLOCK_PAD_X;
  const padXRight = rowsBlock ? NARROW_ROWS_PAD_RIGHT : padX;
  // r14-ks (E22): no grip in any input mode – the title runs up to the checkbox (before: the mobile web's 32/44-px grip beside it)
  const padRight = padXRight + (check ? BLOCK_CHECKBOX_RESERVE : 0);
  // natively where the field's text starts in the block and how wide it wraps (the web measures the field): the 3-px left border
  // and the padding (r13-k1: the field's sheet below keeps both)
  const padLeft = padX;
  // r13-kd3 (R13-KD3-B3): at the touch the open title of a narrow block takes room to be read; the checkbox goes to its right
  // edge. r14-gf6 (N214-5 „im Vortag“): inside its own day (sheetInDay) – where the day gives less than SHEET_TEXT_MIN_TOUCH, the
  // checkbox leaves the sheet while the title is written (not where a timed block's end circle needs that column natively: there it
  // would win nothing). R14-GF6-G1/G2/B1: a day that cannot give the field 120 px and every word of the title a line of its own
  // writes it in the card's head (or the details' title, titleWritePlace: the open panel, below 768 px the details page) – the block
  // stays in its column, nothing lies over the day before (R14-GF6-B7: the phone's old sheet over the neighbours is gone, the page
  // writes there). With the mouse it keeps the block's width: the second click of a double click lands on the text it saw.
  const textW = Math.max(0, (blockW ?? 0) - BLOCK_BORDER_LEFT - BLOCK_BORDER - padLeft - padRight);
  const freeable = !!check && !resizeOn;
  const inDay = editing && touch && room && blockW !== undefined ? sheetInDay({ width: blockW, textWidth: textW, minText: SHEET_TEXT_MIN_TOUCH, floor: SHEET_TEXT_MIN_TOUCH, roomLeft: room.day.left, roomRight: room.day.right, checkReserve: freeable ? BLOCK_CHECKBOX_RESERVE : 0 }) : null;
  const hosts = inDay ? titleHostsNow(inDay) : null;
  // r14-gl4 (G-E9): titleWritePlace only says where the caret goes first; a click into the card's title moved the item's title
  // session there – the card's head writes, the block shows the draft
  const ruled = inDay && hosts ? titleWritePlace({ inDay, widestWord: widestPiece(item.title, 'chip'), card: hosts.card }) : 'block';
  // R14-GL2-B1 (web, touch): this block's own day gives its title no field (titleWritePlace would not say 'block') – a tap writes in
  // the open details' title; blockTap reads the mark before the tap can blur that title (blockWritesInPanelNow)
  const awayAtTouch = useMemo(
    () =>
      Platform.OS === 'web' && touch && !!room && blockW !== undefined
        ? titleWritePlace({ inDay: sheetInDay({ width: blockW, textWidth: textW, minText: SHEET_TEXT_MIN_TOUCH, floor: SHEET_TEXT_MIN_TOUCH, roomLeft: room.day.left, roomRight: room.day.right, checkReserve: freeable ? BLOCK_CHECKBOX_RESERVE : 0 }), widestWord: widestPiece(item.title, 'chip'), card: false }) !== 'block'
        : false,
    [touch, room, blockW, textW, freeable, item.title],
  );
  const sessionAt = useTitleSession((s) => (s.session?.itemId === itemId ? s.session.place : undefined));
  const place = editing && sessionAt === 'card' ? 'card' : ruled;
  const onPage = !!hosts?.page;
  // the field is in the block (its sheet); otherwise the block keeps its face while the card's head or the panel writes
  const sheetOpen = editing && place === 'block';
  const spread = sheetOpen ? inDay : null;
  const spreadL = spread?.left ?? 0;
  const spreadR = spread && blockW !== undefined ? spread.left + spread.width - blockW : 0;
  const freeCheck = sheetOpen && !!inDay?.fits && inDay.freeCheck;
  const sheetPadRight = freeCheck ? padRight - BLOCK_CHECKBOX_RESERVE : padRight;
  const sheetTextW = textW + padRight - sheetPadRight;
  useLayoutEffect(() => {
    if (place === 'card') return hostTitleInCard(itemId);
    if (place !== 'panel') return;
    // the details' title writes – the open panel's, or (below 768 px) the details page's, which the block opens like the phone's tap
    // (a new item fully marked, as on the phone's page)
    const edit = useTitleEdit.getState();
    if (edit.editingId !== itemId) return;
    if (edit.freshId === itemId) edit.markFresh(itemId);
    else edit.startInPanel(itemId);
    if (onPage) onSelect(itemId);
  }, [place, itemId, onPage, onSelect]);
  // R14-GF6-B8: the tap is blocked while the title is edited in its sheet or where the day cannot give a field (the card's head, the
  // details by titleWritePlace) – a tap on the own block mid-writing neither saves nor selects again; the field keeps writing.
  // r14-gl4 (G-E9): not where the card's head writes by a click into it – a tap on the block moves the caret back (blockTap)
  const blocksTap = editing && (sheetOpen || ruled !== 'block');
  useEffect(() => {
    tapBlocked.set(blocksTap ? 1 : 0);
  }, [blocksTap, tapBlocked]);
  // R14-GF6-G4: the touch's end grip on the time edge (its circle over an open sheet, else its bar) – the card below keeps clear of
  // the circle and of the middle of its 44-px target (endGripClearance; web: `data-endclear` on the block, natively in the anchor)
  const endClear = drag.mode !== 'mouse' && resizeOn && blockH !== undefined && style.top !== undefined ? endGripClearance(HANDLE_TOUCH / 2 - Math.min(HANDLE_TOUCH_INSIDE, blockH / 4)) : 0;
  // native: the selected block is the view the detail card stands at (the web finds it by data-itemid)
  useEffect(() => {
    if (Platform.OS === 'web' || !selected) return;
    return registerCardAnchor(itemId, () => {
      const view = ref.current as unknown as MeasurableView | null;
      const measure = view?.measureInWindow;
      if (!measure || !(endClear > 0)) return view;
      return {
        measureInWindow: (done) =>
          measure.call(view, (x, y, width, height) => {
            const a = anchorWithSheet({ x, y, width, height }, null, endClear);
            done(a.x, a.y, a.width, a.height);
          }),
      };
    });
  }, [selected, itemId, ref, endClear]);
  // R14-GF6-G1, r14-gl4 (G-E9 requirement 6): while another place writes (the card's head, the details), the block shows the title
  // session's draft (one render per key, this block only); while its own sheet writes, the field shows it
  const draft = useTitleSession((s) => (!sheetOpen && s.id === itemId ? s.text : undefined));
  const titleText = draft || item.title;
  // beim Bearbeiten kein Hover-Rahmen (das Feld füllt den Block)
  const hoverShown = hovered && !sheetOpen;
  // r13-w5 (W5 requirement 1): a week item of a series (one day a week) is a real item and carries the quiet `Repeat` there too
  const repeats = !!item.recurrenceId;
  const quietFits = blockW !== undefined && quietSignFits(blockW, COMPACT_METRICS);
  // r13-kd3 (requirement 9, KV-14, V399): the label's name small in the block – in the time line where it fits beside the time or
  // the range's name and the other signs (measured: never a cut „A…“), else in a line of its own (a compact block: compactItemSize
  // reserves it; a grid block of two title lines and more gives one of them up), else the symbol alone at the title's end
  const metaWords = restTime && !shortBlock ? monoTextWidth(restTime, TYPE.eyebrow) : meta && metaLine ? labelWidth(meta, TYPE.eyebrow) : 0;
  const metaRoom = (blockW ?? 0) - BLOCK_BORDER_LEFT - BLOCK_BORDER - (narrowBlock ? BLOCK_PAD_X_NARROW : BLOCK_PAD_X) - padRight - metaWords - 4 - ((hasDocs ? 1 : 0) + (repeats ? 1 : 0) + (noted ? 1 : 0)) * COMPACT_METRICS.clipReserve;
  const nameFits = !label || metaRoom >= LABEL_GLYPH_SIZE + 3 + labelWidth(label.name, TYPE.eyebrow);
  const ownRow = !compact && !!label && quietFits && !nameFits && !!gridText?.showTime && gridText.titleLines >= 2;
  // compact blocks in the flow: the lines the one height source gave (r13-u2, requirement 2)
  const titleLines = gridText ? gridText.titleLines - (ownRow ? 1 : 0) : (size?.lines ?? 1);
  const smallTitle = !!gridText?.small;
  // compact blocks: the width the one height source wrapped the title in (compactItemSize; r14-ks: selected or not, no grip takes
  // a part of it any more – R14-GF6-G2/B9 are gone with the mobile web's grip)
  const compactW = !gridText && size ? size.textWidth : undefined;
  // R13-U2-B4: narrow text of several lines breaks only between words – one row per line, cut with „…“ (core blockTitleRows)
  // r14-ka1 (requirement 6): a compact block in a narrow day draws its title in rows broken at words and syllables (compactRows)
  // (only compact blocks: a narrow block of the hour grid keeps its word rows, R13-U2-B4 – side by side on the desktop as well)
  const syllableRows = !gridText && !!size && size.rowsWidth > 0;
  const wordsOnly = gridText ? !!gridText.wordsOnly && gridText.textWidth !== undefined : syllableRows;
  const wordWidth = gridText ? (gridText.textWidth ?? 0) : syllableRows ? (size?.rowsWidth ?? 0) : (compactW ?? 0);
  // Nachbesserung R14-KA1-G2: syllable rows come as drawn (blockTitleSyllableRows: a cut last row with „…“ only where it has room)
  const wordRows = !wordsOnly || sheetOpen ? null : syllableRows ? { rows: blockTitleSyllableRows(titleText, wordWidth, titleLines), cut: false } : blockTitleRows(blockTitleWordLines(titleText, wordWidth), titleLines);
  // r13-si1 (SI-E2): a word that does not fit its line alone gets soft hyphens on top of the browser's hyphens auto with lang de –
  // the compact block counted its lines with them (blockTitleLines); the assistive name keeps the plain title (SI-E3)
  // R13-SI1-B2: wherever its shown lines then hold at least as many characters as plain (blockTitleHyphenates) – a title that fits
  // its lines hyphenated always, one cut with „…“ too unless the syllable breaks pack its lines emptier: the block never shows less
  // of it than before (SI-E2, „Kalender-Blöcke“), and no word breaks between two letters where hyphens show the same
  const titleWidth = wordsOnly ? 0 : gridText ? (gridText.textWidth ?? 0) : (compactW ?? 0);
  const hyphenates = titleWidth > 0 && !shortBlock && blockTitleHyphenates(titleText, titleWidth, titleLines);
  // Sammelrunde Los 1.0.2-C (R14-SCHLUSS-B-P1): cut at a syllable, the last line ends with „…“ alone (blockTitleCut)
  const shownTitle = hyphenates ? blockTitleCut(shownText(titleText, titleWidth, 'chip'), titleWidth, titleLines) : titleText;
  const titleRows = wordRows ? (
    <TitleRows rows={wordRows.rows} cut={wordRows.cut} rowStyle={[styles.blockTitle, { fontFamily: FONT.uiMedium, color: titleInk }, done ? styles.done : null]} />
  ) : null;
  const timeShown = sheetOpen ? '' : restTime;
  const touchAction = drag.mode === 'touch' ? 'none' : 'pan-y';
  // r12c/p16b1 (Anf. 2: „im Kalender-Block nur das Symbol“): the paperclip of an item with documents – after the time, else at the
  // end of the title line; never while the title is edited
  // R13-KD3-B4: a short block in the hour grid is compact too but has no `size` – it measures here (its symbol at the row's end)
  const sized: LabelFace = size ? size.label : labelFace({ label: !!label, width: blockW ?? 0, metaLine: !!restTime && !shortBlock, lineRoom: false, nameFits }, COMPACT_METRICS);
  const face: LabelFace = ownRow ? 'name' : sized === 'name' && compact && !size?.labelLine && !nameFits ? 'sign' : sized;
  const labelSign = face === 'sign' ? label : undefined;
  const labelName = face === 'name' ? label : undefined;
  const nameInTime = !!labelName && !!restTime && !shortBlock && !ownRow;
  // r13-g31 (G31-E3): the sign of a short note before `Repeat` and the paperclip, by the label's rule (compactItemSize reserves it)
  const noteSign = noted && quietFits;
  // r13-kd7 (KV-09): the estimate „~1 h“ where the one height source found room for it (compactItemSize, it costs no line)
  const estimate = size?.duration ?? '';
  // R13-KH1-B1: without a time line the signs stand on the title's first line (the circle's line), one title line high – a title
  // of several lines no longer puts `Repeat` between its lines (V527)
  const signsOnTitle = shortBlock || !timeShown;
  // r14-ka1 (requirement 6): in a narrow day (a compact block under 56 px, the week on the phone) the signs give way like the
  // label's – the title needs every pixel there (compactTextWidth reckons the same); the card and the assistive name keep them
  const narrowDay = rowsBlock;
  // r14-zz (KE14): what stands in the time line, reckoned before it is drawn (core/layout/secondLine blockLine): the note's sign goes
  // first, then the category, then the end of the time – never a half sign or a half time. The circle stands beside the title's first
  // line only (a block with a time line is never one row), so the time line takes its column too (`lineOut`); while the title writes
  // at the touch with the end grip's circle in that column (the sheet), it keeps it free.
  const checkRoom = check ? BLOCK_CHECKBOX_RESERVE : 0;
  const lineRoom = blockW === undefined ? Number.POSITIVE_INFINITY : textW + checkRoom;
  // R14-ZZ-G3: a sign at the line's end may stand in the padding, at least 4 px before the block's edge
  const signAir = blockSignAir(padXRight, BLOCK_BORDER);
  const timeLine = (room: number) =>
    blockLine({
      room,
      air: signAir,
      whole: monoTextWidth(restTime, TYPE.eyebrow),
      start: monoTextWidth(startText, TYPE.eyebrow),
      sign: DOC_CLIP_SIZE,
      gap: BLOCK_LINE_GAP,
      labelName: nameInTime && label ? LABEL_GLYPH_SIZE + LABEL_GLYPH_GAP + labelWidth(label.name, TYPE.eyebrow) : 0,
      label: nameInTime || !!labelSign,
      note: noteSign,
      repeat: repeats && !narrowDay,
      docs: hasDocs && !narrowDay,
    });
  const restLine = restTime && !shortBlock ? timeLine(lineRoom) : null;
  // the title's line keeps its own rule (compactItemSize reserves its signs); the time's line shows what fits
  const signs = signsOnTitle || !restLine ? { docs: hasDocs, repeat: repeats, label: nameInTime ? labelName : labelSign, named: nameInTime, note: noteSign } : { docs: restLine.docs, repeat: restLine.repeat, label: restLine.label === 'none' ? undefined : label, named: restLine.label === 'name', note: restLine.note };
  const clip =
    (signs.docs || signs.repeat || signs.label || signs.note || estimate) && !sheetOpen && !narrowDay ? (
      <BlockSigns itemId={itemId} theme={theme} docs={signs.docs} repeat={signs.repeat} label={signs.label} named={signs.named} note={signs.note} duration={estimate} lineHeight={signsOnTitle ? LINE.block : LINE.blockMeta} />
    ) : null;
  const lineOut = checkRoom ? { marginRight: -checkRoom } : null;
  // the row of the time reaches as far as its last sign may (the named category in it gives way by layout, not for those few px)
  const timeOut = checkRoom + signAir > 0 ? { marginRight: -(checkRoom + signAir) } : null;
  const timeOf = (line: BlockLine | null) => (line?.time === 'start' ? startText : restTime);
  const shownTime = timeShown ? timeOf(restLine) : '';
  // the open title's sheet: its time line beside the label's name alone; the sheet may be wider than the block (`spread`)
  const sheetGrip = drag.mode !== 'mouse' && resizeOn;
  const sheetOut = checkRoom && !freeCheck && !sheetGrip ? checkRoom : 0;
  const sheetTime = timeOf(restTime ? timeLine(sheetTextW + spreadR - spreadL + sheetOut) : null);
  // the meta line without a time: the range's name (r13-kf2) and the label's name, or the label's name in its own line
  // (r14-zz, R14-ZZ-G2: the name stands whole or not at all – hourRowMeta –, and its line takes the circle's column)
  const metaText =
    meta && metaLine ? (
      <Text numberOfLines={1} {...META_MARK} style={[styles.blockTime, labelName ? styles.blockMetaText : styles.blockTimeRow, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>
        {meta}
      </Text>
    ) : null;
  const metaRow =
    labelName && !nameInTime ? (
      <View style={[styles.blockClipRow, styles.blockTimeLine, lineOut]}>
        {metaText}
        <LabelTag label={labelName} theme={theme} lineHeight={LINE.blockMeta} fontSize={TYPE.eyebrow} />
      </View>
    ) : metaText ? (
      <View style={[styles.blockClipRow, styles.blockTimeLine, lineOut]}>{metaText}</View>
    ) : null;
  // R14-GF6-B8: also while the title writes in the card's head or the details (`editing`, the block keeps its face) – a press on
  // the block leaves the focus in that field instead of taking it (the field's blur saved the title, „Titel geändert“)
  const webEditing = Platform.OS === 'web' && editing ? ({ onMouseDown: keepEditorFocus } as object) : null;
  // R13-KD3-B3: on a wide sheet the checkbox stands at its right end (a timed one by a transform: the slide of `left` would draw it
  // across the text)
  const checkBox =
    check === null
      ? null
      : timed && blockTop !== undefined && blockH !== undefined && style.left !== undefined && style.width !== undefined
        ? {
            top: blockTop + (check.hit.top ?? 0),
            height: check.hit.height === undefined ? blockH : Math.min(check.hit.height, blockH - (check.hit.top ?? 0)),
            left: style.left + style.width - check.hit.right - check.hit.width,
            width: check.hit.width,
          }
        : // in the flow (all-day row, band): the item's wrapper is the frame; never taller than the block
          { top: check.hit.top ?? 0, height: check.hit.height, maxHeight: '100%' as const, right: check.hit.right - spreadR, width: check.hit.width };
  // r13-k1 (K-E1): while the title is edited the field grows as an overlay over the block – a sheet in the block's look from its
  // top edge, as tall as the block or as the title's lines need; the block keeps its time height (blockH, LINE.block), after the
  // save the time geometry shows again. The first line stays where it stood (a short block's row in the middle).
  const sheetPadTop = shortBlock && blockH !== undefined ? Math.max(0, (blockH - 2 * BLOCK_BORDER - LINE.block) / 2) : compact ? BLOCK_PAD_Y_COMPACT : BLOCK_PAD_Y;
  const sheetMinH = timed ? blockH : size?.height;
  const sheet = (field: ReactNode) => (
    <View
      style={[
        styles.editSheet,
        spread ? { left: spreadL - BLOCK_BORDER_LEFT, right: -BLOCK_BORDER - spreadR } : null,
        {
          minHeight: sheetMinH,
          paddingTop: sheetPadTop,
          paddingBottom: sheetPadTop,
          paddingLeft: padLeft,
          paddingRight: sheetPadRight,
          backgroundColor: soft,
          borderColor: selected ? theme.c.accent : theme.c.borderStrong,
          borderLeftColor: cat,
          boxShadow: theme.c.shadow2,
        },
        // r14-ma1 (1a): the ring as at the block beneath
        selected ? selectionRing(theme.c.accent) : null,
      ]}
      {...EDIT_SHEET_MARK}
      {...GERMAN}
    >
      {field}
      {restTime && !shortBlock ? (
        nameInTime && labelName ? (
          // r13-kd3 (requirement 9): the time line as at rest, the label's name after the time
          <View style={[styles.blockClipRow, styles.blockTimeLine]}>
            <Text numberOfLines={1} style={[styles.blockTime, styles.blockTimeRow, { fontFamily: FONT.mono, color: theme.c.ink2 }]}>
              {sheetTime}
            </Text>
            <LabelTag label={labelName} theme={theme} lineHeight={LINE.blockMeta} fontSize={TYPE.eyebrow} />
          </View>
        ) : (
          <View style={[styles.blockClipRow, styles.blockTimeLine, sheetOut ? { marginRight: -sheetOut } : null]}>
            <Text numberOfLines={1} ellipsizeMode="clip" style={[styles.blockTime, styles.blockTimeRow, NO_ELLIPSIS, { fontFamily: FONT.mono, color: theme.c.ink2 }]}>
              {sheetTime}
            </Text>
          </View>
        )
      ) : (
        metaRow
      )}
      {ownRow && restTime ? metaRow : null}
    </View>
  );
  const zoneTarget = useMemo<TitleZoneTarget>(
    () => ({
      shared: textZone,
      // natively the delete question stands at the block (U-E9, R13-U4-B3): its window rectangle, where its view can be measured
      anchor: (done: (rect?: AnchorRect) => void) => {
        const node = ref.current as unknown as View | null;
        if (node && typeof (node as { measureInWindow?: unknown }).measureInWindow === 'function') anchorOf(node, (rect) => done(rect));
        else done();
      },
      // r13-k1: no height – the field grows in its sheet, every line is drawn
      native: () => ({ left: BLOCK_BORDER_LEFT + padLeft + spreadL, top: BLOCK_BORDER + sheetPadTop, width: sheetTextW - spreadL + spreadR }),
      // r14-tz (E56): held beside the text the block lifts (the field's parent is the sheet with its border)
      touch,
      border: SHEET_BORDER,
    }),
    [textZone, ref, sheetPadTop, padLeft, sheetTextW, spreadL, spreadR, touch],
  );

  const handle = (edge: ResizeEdge, g: PanGesture | null) => {
    if (!g || blockTop === undefined || blockH === undefined) return null;
    // Maus: Zone im Block (Hover-Cursor); Touch: 44 px um die Kante, überwiegend außerhalb, damit der Körper ziehbar bleibt
    const mouse = drag.mode === 'mouse';
    if (mouse && edge === 'start' && blockH < 30) return null;
    const zone = mouse ? (blockH >= 40 ? HANDLE_MOUSE : HANDLE_MOUSE_SHORT) : HANDLE_TOUCH;
    const inner = mouse ? zone : Math.min(HANDLE_TOUCH_INSIDE, blockH / 4);
    const top = edge === 'end' ? blockTop + blockH - inner : blockTop - (zone - inner);
    const barY = edge === 'end' ? blockTop + blockH - 6 : blockTop + 2;
    // Griff-Balken: am ausgewählten Block immer, sonst bei Hover über dem Block oder seiner Kante (KAL-16, Plan §6.4 „Griffe 8 px
    // (Hover)“); die Griffzone meldet Hover wie der Block, sonst endete er genau beim Erreichen der Kante
    const barShown = handlesFor || hoverShown;
    // r13-kd3 (requirement 4): while the title's sheet is open the grips lie over it (zIndex above the lifted block) on the real
    // time edge; at the touch the end grip is a circle on the edge (as in Google Calendar), its zone 44 px
    const dot = !mouse && sheetOpen && edge === 'end';
    // R13-KD3-B3: the circle and its 44-px zone at the sheet's right end, in the column of checkbox and grip – never over the text
    // (in the middle of a sheet reaching out it covered letters, its zone took the presses on the lines below the time edge)
    const dotAt = dot && style.left !== undefined && style.width !== undefined ? { left: style.left + style.width + spreadR - HANDLE_TOUCH, width: HANDLE_TOUCH } : null;
    return (
      <GestureDetector key={edge} gesture={g} touchAction="none">
        <View
          style={[styles.handle, { top, height: zone, left: dotAt?.left ?? style.left, width: dotAt?.width ?? style.width, zIndex: handlesFor ? (sheetOpen ? 4 : 3) : 1 }, mouse ? RESIZE_CURSOR : null]}
          accessibilityLabel={edge === 'end' ? 'Ende ändern' : 'Beginn ändern'}
          {...(Platform.OS === 'web' ? { dataSet: { calhandle: barShown ? (dot ? 'dot' : 'shown') : 'idle' } } : null)}
          {...hoverProps}
        >
          {barShown ? (
            dot ? (
              <View style={[styles.handleDot, { top: blockTop + blockH - top - HANDLE_DOT / 2, right: Math.max(2, sheetPadRight / 2 - HANDLE_DOT / 2), borderColor: cat, backgroundColor: theme.c.surface }]} />
            ) : (
              <View style={[styles.handleBar, { top: barY - top, backgroundColor: cat }]} />
            )
          ) : null}
        </View>
      </GestureDetector>
    );
  };

  return (
    <>
      {/* the same gesture while the title is edited (r13-u4, Kopfkommentar): no key, no switch */}
      <GestureDetector gesture={gesture} touchAction={touchAction} userSelect="none" enableContextMenu={false}>
        <Animated.View
          ref={ref}
          accessible
          focusable
          accessibilityRole="button"
          accessibilityLabel={`${item.title}${routine ? (routine.counts ? ', Routine' : ', Wiederholung') : ''}${repeats ? ', Wiederholung' : ''}${event ? ', Termin' : ''}${label ? `, Kategorie ${label.name}` : ''}${timeText ? `, ${timeText}` : ''}${estimateSpoken(item)}${meta ? `, ${meta}` : ''}${column ? `, ${column.name}` : ''}${noted ? `, ${NOTE_SIGN_SPOKEN}` : ''}`}
          accessibilityState={event ? { selected: !!selected } : { selected: !!selected, checked: done }}
          {...webDataSet(item.id, !!selected, hoverShown, { shade: String(shade), ...(endClear > 0 ? { endclear: String(endClear) } : {}), ...(awayAtTouch ? { titleaway: '1' } : {}), ...(routine ? { routineday: `${routine.seriesId}|${routine.key}`, daystate: routine.state } : sortPack ? { traychip: sortPack, ...(keyLifted ? { traylifted: 'true' } : {}) } : {}), ...grabMark(drag.mode === 'mouse' && !sheetOpen) })}
          // r14-gf13: natively the block keeps the open details overlay (keepOpen; the web's data-itemid)
          {...KEEP_OPEN_TOUCH}
          {...webEditing}
          {...hoverProps}
          style={[
            styles.block,
            compact ? styles.blockCompact : null,
            shortBlock ? styles.blockRow : null,
            // r14-ma1 (1a, N283): the ring is one outline on the edge, as at the card (no jump of the content) – until then a
            // 1-px border and a 1-px shadow, of which the left edge with the column's colour showed only the shadow; sonst leiser
            // Kasterl-Schatten.
            // Hover (KAL-16, Zustandsleiter Plan §7.1, wie das Kasterl am Board): Fläche bleibt, Rahmen borderStrong und Schatten shadow2
            {
              paddingLeft: padX,
              paddingRight: padRight,
              backgroundColor: soft,
              borderColor: selected || keyLifted ? theme.c.accent : hoverShown ? theme.c.borderStrong : theme.c.border,
              borderLeftColor: cat,
              boxShadow: keyLifted ? theme.c.shadowLift : hoverShown ? theme.c.shadow2 : selected ? undefined : theme.c.shadow1,
            },
            // (the open title's sheet wears it instead: it covers the block and may reach further down)
            selected && !sheetOpen ? selectionRing(theme.c.accent) : null,
            timed ? { position: 'absolute', top: blockTop, height: blockH, left: style.left, width: style.width } : null,
            // a compact block is exactly as tall as the one height source says (display = fit = landing place)
            !timed && size ? { height: size.height } : null,
            timed ? SLIDE_LW : null,
            // r13-k1: the sheet of the edited title reaches below the block, over the blocks after it
            sheetOpen ? styles.blockEditing : null,
            anim,
          ]}
        >
          {touch ? <Animated.View style={[styles.pressWash, { backgroundColor: theme.c.ink }, wash]} /> : null}
          {sheetOpen ? (
            <SceneInlineTitle
              item={item}
              theme={theme}
              lineHeight={LINE.block}
              fontSize={TYPE.chip}
              onDone={stopEdit}
              zone={zoneTarget}
              grow
              wrap={Platform.OS === 'web' ? (field) => <SheetDrag drag={drag} itemId={itemId} host={ref} dur={dur} source={source} zone={textZone} touchAction={touchAction}>{sheet(field)}</SheetDrag> : sheet}
              style={[styles.blockEditor, HYPHENATE]}
              // r14-kt (KE2): the lines as the block draws them where the sheet keeps its text width, else from the sheet's own
              shown={titleWidth > 0 && Math.abs(sheetTextW - titleWidth) < 1 ? (hyphenates ? shownText(titleText, titleWidth, 'chip') : titleText) : undefined}
              face="chip"
              drawnStyle={titleLines > 1 ? DRAWN_AUTO : undefined}
            />
          ) : clip && !timeShown && !shortBlock ? (
            // r12c/p16b1: without a time line the paperclip stands at the end of the title line (R13-KH1-B1: of its first line)
            <View style={[styles.blockClipRow, styles.blockClipRowTop]}>
              {titleRows ?? (
                <Text numberOfLines={titleLines} {...GERMAN} style={[styles.blockTitle, styles.blockTitleRow, titleLines > 1 ? HYPHENATE : null, { fontFamily: FONT.uiMedium, color: titleInk }, done ? struckStyle(titleText, titleLines) : null]}>
                  {shownTitle}
                </Text>
              )}
              {clip}
            </View>
          ) : titleRows ? (
            titleRows
          ) : (
            <Text
              numberOfLines={shortBlock ? 1 : titleLines}
              {...GERMAN}
              style={[styles.blockTitle, shortBlock && styles.blockTitleRow, smallTitle ? styles.blockTitleSmall : null, !shortBlock && titleLines > 1 ? HYPHENATE : null, { fontFamily: FONT.uiMedium, color: titleInk }, done ? struckStyle(titleText, shortBlock ? 1 : titleLines) : null]}
            >
              {shownTitle}
            </Text>
          )}
          {timeShown && !shortBlock ? (
            // the signs after the time (the time line keeps its height); r14-zz: also without signs – the line takes the circle's column
            // too (a Text of one line is never wider than its box)
            <View style={[styles.blockClipRow, styles.blockTimeLine, timeOut]}>
              <Text numberOfLines={1} ellipsizeMode="clip" {...TIME_MARK} style={[styles.blockTime, styles.blockTimeRow, NO_ELLIPSIS, { fontFamily: FONT.mono, color: theme.c.ink2 }]}>
                {shownTime}
              </Text>
              {clip}
            </View>
          ) : timeShown ? (
            <Text numberOfLines={1} {...TIME_MARK} style={[styles.blockTime, styles.blockTimeRow, { fontFamily: FONT.mono, color: theme.c.ink2 }]}>
              {shownTime}
            </Text>
          ) : !sheetOpen ? (
            // r13-kf2: the range's name where a timed block shows its time (the board's meta line „Do · Abend“); r13-kd3: the
            // label's name after it or in a line of its own
            metaRow
          ) : null}
          {/* r13-kd3: a grid block of two title lines and more whose time line has no room for the label's name: its own line */}
          {ownRow && timeShown ? metaRow : null}
          {shortBlock && clip ? clip : null}
        </Animated.View>
      </GestureDetector>
      {handle('start', resizeStartGesture)}
      {handle('end', resizeEndGesture)}
      {check && checkBox && !freeCheck ? (
        // after the grips and above them: in its own small area the checkbox wins over the start grip; it reports hover like
        // the block (KAL-16), otherwise the block's hover would end on reaching its checkbox (r14-gf6: not while a day too narrow
        // gave its reserve to the title)
        <Animated.View
          style={[styles.checkHost, checkBox, timed ? SLIDE_LW : null, timed && spreadR ? { transform: [{ translateX: spreadR }] } : null, checkLive ? null : styles.passThrough, checkAnim]}
          {...(checkLive ? hoverProps : null)}
          {...(Platform.OS === 'web' ? { dataSet: { checkhost: itemId } } : null)}
        >
          <Checkbox
            checked={done}
            theme={theme}
            size={check.visual.size}
            onToggle={checkLive ? () => (routine ? toggleRoutineDayFromView(routine) : toggleDoneFromView(itemId)) : undefined}
            hitStyle={StyleSheet.absoluteFill}
            inset={{ right: check.visual.right - check.hit.right, top: check.visual.top === undefined ? undefined : check.visual.top - (check.hit.top ?? 0) }}
            touchAction={touchAction}
            description={item.title}
            dataSet={{ checkfor: itemId }}
            advance={routine ? undefined : advance}
          />
        </Animated.View>
      ) : null}
    </>
  );
}

interface AllDayProps {
  date: IsoDate;
  /** r13-kk2: today's cell lies in the band's lane (todayFill, KK2-E1). */
  isToday: boolean;
  /** Its day on the visible page (−1: a neighbouring page) and the page's days (blockRoom, R13-KD3-B3). */
  dayIndex: number;
  dayCount: number;
  width: number;
  items: Item[];
  columnOf: (i: Item) => Column | undefined;
  theme: Theme;
  drag: CalendarDragController;
  onSelect: (id: Id) => void;
  defaultDuration: number;
  /** Alle Elemente untereinander (Zeile aufgeklappt); sonst zwei nebeneinander bzw. untereinander (stacked) und „+n“. */
  expanded: boolean;
  /** Schmale Spalte (allDayRowLayout): höchstens zwei Reihen untereinander statt nebeneinander. */
  stacked?: boolean;
  onExpand: () => void;
  /** Klick auf freie Fläche der Zelle: neues Element ganztägig (Eigentümer 2026-10-10); r13-kd4: am Touch erst die Vorschau. */
  onCreate: (spot: NewItemSpot, y?: number, seen?: SpotSpan) => void;
  /** r13-u2: title lines each item of the collapsed row may take (Calendar, from the stock: the same for every day and page). */
  rowLines: number;
  /** r13-kf2: the hour view's range names – a range item carries its range's name below its title (hourRowMeta). */
  rangeNames?: ReadonlyMap<Id, string>;
  /** r13-u2: items with documents (the paperclip takes room at the end of the title line). */
  docCounts: ReadonlyMap<Id, number>;
  /** r13-u11: the labels (a label's symbol takes room there too). */
  labels: ReadonlyMap<Id, Label>;
  /** r13-u2: a new value when the title font arrived after a provisional measurement – the heights are counted again. */
  measureEpoch: number;
  /** The row's height (r14-al2): the ring of a chosen place stays in it. */
  rowHeight?: number;
}

/** r14-kw (KE12): where the all-day row's first item begins in its day's column (a drag lands there). */
export function allDayItemLeft(hours: boolean): number {
  return ALL_DAY_CELL_LINE + (hours ? ALL_DAY_PADS.hours : ALL_DAY_PADS.ranges).left;
}

/** How a day's all-day cell lays out its items: how many show, how many hide behind „+n“, and how wide each slot is. */
export interface AllDayCellLayout {
  /** One below the other (expanded or stacked). */
  column: boolean;
  shown: number;
  more: number;
  slotWidth: number;
}

/**
 * Form of a day's all-day cell (r13-u2: one function for the cell and for the row's height in Calendar): two side by side and
 * „+n“ (at touch „+n“ needs 44 px, in narrow columns only one beside it); stacked (narrow columns) up to two, else one and
 * „+ n weitere“ below in the full width; expanded all one below the other. `grid` – the cell as it is drawn over the ranges or the
 * hours; 'row' – the room the collapsed row's height is reckoned with (Calendar).
 */
export function allDayCellLayout(width: number, count: number, expanded: boolean, stacked: boolean, touch: boolean, grid: 'ranges' | 'hours' | 'row'): AllDayCellLayout {
  const column = expanded || stacked;
  const inner = width - (grid === 'row' ? ALL_DAY_ROW_ROOM : ALL_DAY_CELL_LINE + ALL_DAY_PADS[grid].left + ALL_DAY_PADS[grid].right);
  const moreButton = (touch ? TOUCH_TARGET_MIN : MORE_BUTTON_MIN_W) + ALL_DAY_GAP;
  // R13-W5-B2: beside „+n“ two items only while each keeps a readable title (at 1440 with the tray bar two read „Z…“, „V…“ –
  // with routines a full day is the rule); else one in the width of both. The row's height does not change.
  // r14-kw: one or two as ever (the row's room, not the drawn cell's: below 56 px a title takes the narrow day's form, its text is wider)
  const tight = !column && count > 2 && compactTextWidth({ width: (width - ALL_DAY_ROW_ROOM - moreButton - ALL_DAY_GAP) / 2, clip: false }, COMPACT_METRICS) < ALL_DAY_TWO_MIN_TEXT;
  const perRow = column || tight ? 1 : touch && inner < ALL_DAY_TWO_MIN_TOUCH ? 1 : 2;
  const shown = expanded || count <= 2 ? count : perRow;
  const more = count - shown;
  const moreW = more > 0 && !column ? moreButton : 0;
  const slotWidth = column ? inner : (inner - moreW - (shown - 1) * ALL_DAY_GAP) / Math.max(1, shown);
  return { column, shown, more, slotWidth };
}

function AllDay({ date, isToday, dayIndex, dayCount, width, items, columnOf, theme, drag, onSelect, defaultDuration, expanded, stacked, onExpand, onCreate, rowLines, rangeNames, docCounts, labels, measureEpoch, rowHeight }: AllDayProps) {
  const touch = drag.isTouch;
  // (the hour view hands its range names on; KE12: its blocks stand 2 px after the line, the sections' 4)
  const grid = rangeNames !== undefined ? 'hours' : 'ranges';
  const pads = ALL_DAY_PADS[grid];
  const layout = allDayCellLayout(width, items.length, expanded, !!stacked, touch, grid);
  const column = layout.column;
  const shown = layout.shown === items.length ? items : items.slice(0, layout.shown);
  const more = layout.more;
  const slotW = layout.slotWidth;
  // r13-u2 (requirement 2): each item as tall as its title, up to the row's lines (collapsed) or six (expanded); the measurement is
  // cached per title and width (measureText) – a new measureEpoch renders the cell once the title font is there
  void measureEpoch;
  // r13-kf2 (Anf. 5a): a range item's name takes one of the row's lines – the one rule Calendar counts the row by (hourRowMeta)
  const metas = shown.map((it) => hourRowMeta(it, rangeNames, expanded ? undefined : rowLines, rangeNameFits(slotW)));
  const sizes = shown.map((it, i) => {
    const meta = metas[i].line;
    return compactItemSize(it, slotW, { docs: (docCounts.get(it.id) ?? 0) > 0, labels, cap: expanded ? undefined : Math.max(1, rowLines - (meta ? 1 : 0)), meta });
  });
  // r14-ak (E62): the cell's items for the chosen place (its ring fills none, its bar keeps clear of them) – one below the other and
  // „+ n weitere“ under them, or side by side: at the top where the row has more lines, else centred in the row
  // (the cell lies under the row's hairline: Calendar styles.allDayRow)
  const cellHeight = rowHeight === undefined ? undefined : rowHeight - StyleSheet.hairlineWidth;
  const spotBusy: SpotRect[] = [];
  let below = ALL_DAY_PAD_Y;
  for (let i = 0; i < sizes.length; i++) {
    const h = sizes[i].height;
    const left = pads.left + (column ? 0 : i * (slotW + ALL_DAY_GAP));
    const top = column ? below : rowLines > 1 || cellHeight === undefined ? ALL_DAY_PAD_Y : (cellHeight - h) / 2;
    spotBusy.push({ left, right: left + slotW, top, bottom: top + h });
    below += h + ALL_DAY_GAP;
  }
  if (column && more > 0) spotBusy.push({ left: pads.left, right: pads.left + slotW, top: below, bottom: below + (touch ? TOUCH_TARGET_MIN : ALL_DAY_ITEM_H) });
  const hostRef = useRef<View>(null);
  const freePress = useFreeAreaPress((e) => onCreate({ kind: 'allDay', date }, pressY(e)));
  const holds = useMemo(() => new Set(shown.map((it) => it.id)), [shown]);
  // r13-kd6b (requirements 3 and 4, KD6b-E1/E3): the visible page's cell is a pack (sectionPacks.ts); its items sort in their group
  const pack = dayIndex >= 0 ? allDayPackId(date) : '';
  const keys = shown.map((it) => allDayGroupKey(it, isRoutineDay(it)));
  return (
    // R13-KD3-B3: the cell of an edited item lies over the days after it (its sheet may reach out over them at the touch)
    <EditLift ref={hostRef} holds={holds} lifted={styles.dayEditing} style={[styles.allDayCell, { paddingLeft: pads.left, paddingRight: pads.right }, styles.column, column && styles.allDayCellOpen, !column && rowLines > 1 ? styles.allDayCellTop : null, { borderLeftColor: theme.c.border }, todayFill(theme, isToday)]}>
      <Pressable focusable={false} accessible={false} style={styles.createLayer} {...freePress} />
      {/* r14-bf (P06): the row's line stands under today too – the cell lies over the head block's bottom border, today's tone hid it */}
      {isToday ? <View style={[styles.allDayFoot, { backgroundColor: theme.c.border }]} {...ALL_DAY_FOOT_MARK} /> : null}
      <CreateSpotPreview date={date} dayIndex={dayIndex} place="allDay" host={hostRef} width={width} height={cellHeight} items={spotBusy} />
      {shown.map((it, i) => {
        // r13-k1: the item whose title is edited lies with its overlay over the items after it (r13-kd3: only its wrapper renders)
        const run = pack ? groupRun(keys, i) : null;
        const col = columnOf(it);
        return (
          <SectionSlot key={it.id} drag={drag} dayIndex={dayIndex} sectionIndex={-1} half={0} itemId={it.id} pack={pack} slot={i} flow={!column} markColor={col ? theme.cat(col.colorKey) : undefined} style={column ? styles.allDayItemOpen : styles.allDayItem}>
            <Block item={it} column={col} theme={theme} drag={drag} onSelect={onSelect} style={{}} compact slotWidth={slotW} defaultDuration={defaultDuration} size={sizes[i]} meta={metas[i].spoken || undefined} metaLine={metas[i].line} allDayRow keepsRange={keepsRangeOnAllDay(it, rangeNames !== undefined)} room={blockRoom(dayIndex, dayCount, width, pads.left + (column ? 0 : i * (slotW + ALL_DAY_GAP)), slotW)} sort={run ? { pack, slot: i, lo: run.lo, hi: run.hi, scroll: TRAY_SCROLL_ALLDAY } : undefined} />
          </SectionSlot>
        );
      })}
      {more > 0 ? (
        // „+ n weitere“ (Plan §6.4 Standardprobleme): klappt die Ganztägig-Zeile für alle Tage auf; am Touch 44 px hoch
        // (nebeneinander volle Zeilenhöhe, untereinander eine eigene Reihe – allDayRowLayout rechnet die Zeile danach)
        <Pressable
          onPress={onExpand}
          accessibilityRole="button"
          accessibilityLabel={`${more} weitere ganztägig zeigen`}
          style={column ? [styles.moreRow, { height: touch ? TOUCH_TARGET_MIN : ALL_DAY_ITEM_H }] : [styles.moreButton, touch ? styles.moreButtonTouch : null]}
        >
          <Text numberOfLines={1} style={[styles.more, { fontFamily: FONT.uiMedium, color: theme.c.ink2 }]}>
            {column ? `+${more} weitere` : `+${more}`}
          </Text>
        </Pressable>
      ) : null}
    </EditLift>
  );
}

/** Unter dieser Spaltenbreite stehen ganztägige Elemente untereinander (iPad hoch, Handy 3 Tage): nebeneinander blieb nur der Griff. */
export const ALL_DAY_STACK_BELOW = 120;

const ALL_DAY_METRICS = {
  rowH: ALL_DAY_ROW_H,
  rowHTouch: ALL_DAY_ROW_H_TOUCH_MORE,
  itemH: ALL_DAY_ITEM_H,
  moreHTouch: TOUCH_TARGET_MIN,
  padY: ALL_DAY_PAD_Y,
  gap: ALL_DAY_GAP,
  stackBelow: ALL_DAY_STACK_BELOW,
  // r13-u2: one more title line (U-E6)
  lineH: LINE.block,
};

/**
 * Form und Höhe der Ganztägig-Zeile, gleich für alle Tage und Seiten (core/layout/calendarChrome, Runde 11c): zugeklappt hängt die
 * Höhe nicht an der Woche, sondern am vollsten Tag des Bestands (reserveItems) – eine Reihe (am Touch 44 px, sobald ein Tag „+n“
 * braucht), schmale Spalten zwei Reihen, sobald ein Tag zwei Elemente hat (die zweite am Touch 44 px, dort steht ggf.
 * „+ n weitere“); aufgeklappt alle untereinander.
 */
export function allDayRowLayout(o: AllDayRowInput): AllDayRow {
  return allDayRow(o, ALL_DAY_METRICS);
}

/** Web: `data-titlerows` on a narrow block's title rows (r14-ka1, tests read them row by row). */
const TITLE_ROWS_MARK = (Platform.OS === 'web' ? { dataSet: { titlerows: '1' } } : {}) as object;

/**
 * R13-U2-B4: the title of a narrow block in the hour grid, broken only between words – one row per line, each cut at the edge with
 * „…“ by the platform (a word wider than the row), the last ending with „…“ when more words follow (`cut`). A space ends every row
 * but the last, so the block's text reads as its title (the rows' trailing spaces take no room). r14-ka1 (requirement 6): a narrow
 * day's syllable rows come as drawn (blockTitleSyllableRows, `cut` false).
 */
function TitleRows({ rows, cut, rowStyle }: { rows: string[]; cut: boolean; rowStyle: StyleProp<TextStyle> }) {
  const last = rows.length - 1;
  return (
    <View style={styles.titleRows} {...TITLE_ROWS_MARK}>
      {rows.map((row, i) => (
        <Text key={i} numberOfLines={1} {...GERMAN} style={rowStyle}>
          {i < last ? `${row} ` : cut ? `${row}…` : row}
        </Text>
      ))}
    </View>
  );
}

/**
 * Measures of a time-range section (core/layout/rangeSections, r12fs/fs3): the compact block is frame 2 + padding 8 + title line
 * (26 px), with a clock time + 2 + time line (42 px, W16); the landing place is one block high, at the bottom of a full section
 * too (r13-kd2: an outline over its last line, DockOver). Calendar computes the landing places with the same measures.
 */
export const RANGE_SECTION_METRICS: RangeSectionMetrics = {
  // the body's left line (styles.body): the sections lie inside it
  edge: StyleSheet.hairlineWidth,
  padX: SECTION_PAD_X,
  padTop: SECTION_PAD_TOP,
  padBottom: SECTION_PAD_BOTTOM,
  gap: SECTION_GAP,
  moreLineH: MORE_LINE_H,
  blockH: 2 + 8 + LINE.block,
  timeLineH: 2 + LINE.blockMeta,
  titleLineH: LINE.block,
  dockH: 2 + 8 + LINE.block,
  dockMinH: 12,
  maxColumns: 2,
};

/** The hour grid's blocks (core hourEntryRect): the joint and the smallest block. */
const HOUR_ENTRY_METRICS: HourEntryMetrics = { jointPx: BLOCK_JOINT_PX, minH: BLOCK_MIN_H };

const NO_MEMBERS: Item[] = [];
const NO_SECTION_LISTS: Item[][] = [];
const NO_RECTS: readonly SpotRect[] = [];
/** A block alone in its time (packHourGrid names only the packed ones). */
const WHOLE_SLOT: HourSlot = { column: 0, columnCount: 1, joint: false };
const NO_HOUR_GRID: ReadonlyMap<string, HourSlot> = new Map();

interface BodyProps {
  date: IsoDate;
  dayIndex: number;
  /** The visible page's days (blockRoom, R13-KD3-B3). */
  dayCount: number;
  width: number;
  height: number;
  items: Item[];
  columnOf: (i: Item) => Column | undefined;
  timeRanges: readonly TimeRange[];
  sections: TimeRangeLayout;
  timeRangesEnabled: boolean;
  hourHeight: number;
  theme: Theme;
  drag: CalendarDragController;
  onSelect: (id: Id) => void;
  /** This day shows the now line (today); its minute comes from the clock (nowMinute.ts, R14-GL7-B1). */
  nowLine: boolean;
  defaultDuration: number;
  /** Klick auf freie Fläche: neues Element an dieser Stelle (Stunden: Rasterminute, Zeitbereich: der Bereich und die Höhe). */
  onCreate: (spot: NewItemSpot, y?: number, seen?: SpotSpan) => void;
  /** Colour of the drawn span's preview (KAL-06; r14-al2: the column chosen last where one sees it, else the first visible one). */
  createColorKey: CategoryColorKey;
  /** r13-u2: items with documents (the paperclip takes room at the end of a compact block's title line). */
  docCounts: ReadonlyMap<Id, number>;
  /** r13-u11: the labels (a label's symbol takes room there too). */
  labels: ReadonlyMap<Id, Label>;
  /** r13-u2: a new value when the title font arrived after a provisional measurement – the heights are counted again. */
  measureEpoch: number;
}

/** Vorschau beim Anlegen per Zug (KAL-06): „Neuer Termin“ (r13-kd4) und „09:00–10:30“ in der Farbe der Spalte; Lage und Höhe aus SharedValues
 * (nur bei einem Rasterwechsel geschrieben), der Text über `drag.ui` – nur die aktive Spalte rendert, je Rasterschritt eine Zeile. */
function CreatePreview({ dayIndex, drag, theme, colorKey, inset, width }: { dayIndex: number; drag: CalendarDragController; theme: Theme; colorKey: CategoryColorKey; inset: number; width: number }) {
  const { createActive, createShown, createDay, createTop, createHeight } = drag;
  const span = useStore(drag.ui, (s) => (s.createLabel.day === dayIndex ? s.createLabel.text : ''));
  // r14-zz (KE14): in a day too narrow for the whole time its start alone, never „09:00–1…“
  const room = width - 2 * (2 + inset) - BLOCK_BORDER_LEFT - BLOCK_BORDER - 2 * BLOCK_PAD_X;
  const text = monoTextWidth(span, TYPE.eyebrow) <= room ? span : span.split('–')[0];
  // der Titel nur, solange angelegt wird: im Ruhezustand kein Text in den Spalten (auch nicht für die Suche im Browser), ein Wechsel je Zug
  const creating = useStore(drag.ui, (s) => s.creating);
  const style = useAnimatedStyle(() => ({
    opacity: createActive.value === 1 && createShown.value === 1 && createDay.value === dayIndex ? 1 : 0,
    height: Math.max(BLOCK_MIN_H, createHeight.value),
    transform: [{ translateY: createTop.value }],
  }));
  return (
    // nur Vorschau: für Bedienhilfen verborgen (das angelegte Element meldet sich danach selbst, mit Titelfeld)
    <Animated.View
      aria-hidden
      {...(Platform.OS === 'web' ? { dataSet: { calcreate: text ? 'shown' : 'idle' } } : null)}
      style={[
        styles.block,
        styles.createPreview,
        { left: 2 + inset, right: 2 + inset, backgroundColor: theme.catSoft(colorKey), borderColor: theme.c.border, borderLeftColor: theme.cat(colorKey), boxShadow: theme.c.shadow2 },
        style,
      ]}
    >
      {creating || text ? (
        <Text numberOfLines={1} style={[styles.blockTitle, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>
          {freshTitle('event')}
        </Text>
      ) : null}
      {text ? (
        <Text numberOfLines={1} style={[styles.blockTime, { fontFamily: FONT.mono, color: theme.c.ink2 }]}>
          {text}
        </Text>
      ) : null}
    </Animated.View>
  );
}

/**
 * Top of the now line in a day's body (Plan §6.4), null where it has none: in hours by the minute; with bands in proportion inside
 * its section or gap, by the map of the bands' places (r13-kd1, KV-08: each band has its own scale); none before the first and after
 * the last range.
 */
function nowLineTop(nowMin: number, timeRangesEnabled: boolean, sections: TimeRangeLayout, pxPerMin: number): number | null {
  if (nowMin < 0) return null;
  if (!timeRangesEnabled) return nowMin * pxPerMin;
  const sc = sections.scale;
  if (sc.from.length === 0) return null;
  const inside = nowMin >= sc.from[0] && nowMin < sc.to[sc.to.length - 1];
  const y = inside ? minuteToY(nowMin, sc.from, sc.to, sc.top, sc.height) : null;
  return y === null ? null : y + 4;
}

interface NowMarkProps {
  /** The day shows the line (today). */
  on: boolean;
  timeRangesEnabled: boolean;
  sections: TimeRangeLayout;
  pxPerMin: number;
  theme: Theme;
}

/** r14-gl7 Nachbesserung (R14-GL7-B1): the now line (under the elements) – it reads the clock's minute itself (nowMinute.ts). */
const NowLine = memo(function NowLine({ on, timeRangesEnabled, sections, pxPerMin, theme }: NowMarkProps) {
  useRenderProbe('NowLine');
  const top = nowLineTop(useNowMinute(on), timeRangesEnabled, sections, pxPerMin);
  return top === null ? null : <View style={[styles.nowLine, { top, backgroundColor: theme.c.now }]} {...NOW_LINE_MARK} />;
});

/** Its dot at the left edge (over the elements), the same minute. */
const NowDot = memo(function NowDot({ on, timeRangesEnabled, sections, pxPerMin, theme }: NowMarkProps) {
  const top = nowLineTop(useNowMinute(on), timeRangesEnabled, sections, pxPerMin);
  return top === null ? null : <View style={[styles.nowDot, { top: top - 3, backgroundColor: theme.c.now }]} {...NOW_DOT_MARK} />;
});

function Body({ date, dayIndex, dayCount, width, height, items, columnOf, timeRanges, sections, timeRangesEnabled, hourHeight, theme, drag, onSelect, nowLine, defaultDuration, onCreate, createColorKey, docCounts, labels, measureEpoch }: BodyProps) {
  useRenderProbe('DayColumn');
  const pxPerMin = hourHeight / 60;
  // R13-KD6B-B4: the section open over the bands lives in a store – the lists' plan makes it a pack and the drag's hit area
  const openSection = useOpenSections((st) => st.open[date]?.id ?? null);
  // Anlegen per Zug (KAL-06): nur Spalten der sichtbaren Seite (Nachbarseiten tragen −1)
  const createGesture = useMemo(() => (dayIndex >= 0 ? drag.makeCreateGesture(dayIndex) : null), [drag, dayIndex]);
  // Abbau mitten im Zug (Seite wird Nachbarseite, Spalte weg): RNGH Web schickt dann kein onFinalize – der Controller räumt auf
  // (sonst blieben createActive und die Esc-Ebene stehen: Esc, Kantenziehen, Wischen und im Mobile-Web das Scrollen gesperrt)
  const releaseGesture = drag.releaseGesture;
  useEffect(() => {
    if (!createGesture) return;
    const g = createGesture;
    return () => releaseGesture(g);
  }, [createGesture, releaseGesture]);
  // A click chooses the place (r14-al2, E51: the ghost with „Aufgabe“, „Termin“ and the column – until then a mouse click created;
  // useFreeAreaPress: no tab stop, pointer only, the tap rule); the click after a create pull belongs to the pull
  const freePress = useFreeAreaPress((e) => {
    const y = pressY(e);
    if (timeRangesEnabled) {
      const hit = sections.sections.find((x) => y >= x.top + 4 && y < x.top + 4 + x.height);
      if (hit) onCreate({ kind: 'range', date, timeRangeId: hit.id }, y, sightAt(e, y, drag.scrollY.value));
    } else if (pxPerMin > 0) onCreate({ kind: 'time', date, minute: y / pxPerMin });
  }, drag.consumeCreateClick);
  // Mobile-Web (KAL-06, r13-zh1 ZH1-E1): the layer is pan-y – after the hold the browser would take every vertical move of the
  // create drag; a touch that began here does not scroll while it runs (createActive). The listener sits on the layer the drag
  // begins at, not on the whole calendar body (holdPageScroll.ts)
  const createRef = useRef<View>(null);
  const createActive = drag.createActive;
  useHoldPageScroll(createRef, () => createActive.value === 1, !!createGesture && drag.mode === 'grip');
  const createLayer = <Pressable ref={createRef} focusable={false} accessible={false} style={styles.createLayer} {...freePress} />;
  const members = useMemo(() => (timeRangesEnabled ? sectionMembers(items, sections.sections) : NO_SECTION_LISTS), [items, sections, timeRangesEnabled]);
  // r13-kd7 (requirement 6): each section's load on this day – per data state, never per frame (SectionLoad)
  const loads = useMemo(() => (timeRangesEnabled ? rangeLoads(items, sections.sections) : []), [items, sections, timeRangesEnabled]);
  // r13-k1: the section whose block's title is edited lets the block's overlay reach out below it – r13-kd3: the section and the
  // block's wrapper subscribe themselves (EditLift); the day renders for no edit (a click opens one, blockTap.ts)
  const sectionOf = useMemo(() => {
    const map = new Map<Id, number>();
    members.forEach((list, index) => list.forEach((it) => map.set(it.id, index)));
    return map;
  }, [members]);
  // a block's width beside a landing place where two fit side by side (the day view), else 0 (r12fs/fs3, SectionSlot)
  const halfW = timeRangesEnabled ? sectionHalfWidth(width, RANGE_SECTION_METRICS) : 0;
  // the hour grid: the timed blocks, packed (core/layout/calendarPacking packHourGrid); r13-kd2 (KV-16): a block that starts where
  // another one ends starts BLOCK_JOINT_PX lower; r13-kf2: the range items stand in the all-day row (no containers)
  const grid = useMemo(() => (timeRangesEnabled ? NO_HOUR_GRID : packHourGrid(items)), [items, timeRangesEnabled]);
  const dayIds = useMemo(() => new Set(items.map((it) => it.id)), [items]);
  // r14-ak (E62): the day's elements for the chosen place – the hour grid's blocks; in the ranges each block of a section and its
  // „+ n weitere“ (filled below where the sections lay out their blocks: no second measurement)
  const hourBusy = useMemo<readonly SpotRect[]>(
    () =>
      timeRangesEnabled
        ? NO_RECTS
        : items.flatMap((it) => {
            if (!it.start || !it.end) return [];
            const r = hourEntryRect(grid.get(it.id) ?? WHOLE_SLOT, minutesOf(it.start), minutesOf(it.end), width, pxPerMin, HOUR_ENTRY_METRICS);
            return [{ left: r.left, right: r.left + r.width, top: r.top, bottom: r.top + r.height }];
          }),
    [items, grid, width, pxPerMin, timeRangesEnabled],
  );
  const rangeBusy: SpotRect[] = [];
  const hostRef = useRef<View>(null);
  // r14-bf (P04, KE16): the line lies under the elements in both modes – through a title it read as struck out, as done –, its dot at
  // the left edge stays over them. r14-gl7 Nachbesserung (R14-GL7-B1): line and dot read the clock's minute themselves (NowLine,
  // NowDot) – a tick renders them, not this day
  const nowDot = <NowDot on={nowLine} timeRangesEnabled={timeRangesEnabled} sections={sections} pxPerMin={pxPerMin} theme={theme} />;

  return (
    // R13-KD3-B3: the day of an edited block lets its sheet out over the days beside it (at the touch it may reach out sideways)
    <EditLift ref={hostRef} holds={dayIds} lifted={styles.bodyEditing} style={[styles.body, styles.column, { height, borderLeftColor: theme.c.border }]}>
      <HoverWash dayIndex={dayIndex} drag={drag} theme={theme} />
      {/* r12fs/fs3: outline and landing place below the blocks – they never cover one */}
      {timeRangesEnabled && dayIndex >= 0 ? <TargetMarks dayIndex={dayIndex} drag={drag} theme={theme} /> : null}
      {/* Ein Klick auf freie Fläche legt ein Element an (wie Google Kalender), ein senkrechter Zug zieht seine Dauer auf (KAL-06):
          die Fläche liegt UNTER den Blöcken, die Zeitbereiche lassen Klicks auf ihre leere Fläche durch (box-none). Die Fläche
          bleibt pan-y (Touch scrollt; gezogen wird erst nach dem Halten) */}
      {createGesture ? (
        <GestureDetector key="create" gesture={createGesture} touchAction="pan-y" userSelect="none">
          {createLayer}
        </GestureDetector>
      ) : (
        createLayer
      )}
      <NowLine on={nowLine} timeRangesEnabled={timeRangesEnabled} sections={sections} pxPerMin={pxPerMin} theme={theme} />
      {timeRangesEnabled ? (
        <>
          {/* Zeitbänder (Plan §6.4): Band-Fläche, Linien und Namen zeichnet der Kalender über alle Tage hinweg;
              hier liegen nur die transparenten Drop-Zonen mit den Blöcken – keine Kästen je Tag (sonst Monats-Grammatik). */}
          {sections.sections.map((s, sectionIndex) => {
            // Zuordnung und Reihenfolge (core/layout/rangeSections, r12fs/fs3): Zeitbereich-Id, sonst Uhrzeit → enthaltender bzw.
            // nächstliegender Abschnitt (kein Element verschwindet); Uhrzeit zuerst, dann sortKey binär wie im Board
            const inSection = members[sectionIndex] ?? NO_MEMBERS;
            // Zwei nebeneinander ab 468 px Spaltenbreite (Plan §6.4; dieselbe Grenze wie die Unterspalten im Board); dieselbe
            // Rechnung liefert den Landeplatz (rangeDockRect)
            // r13-u2 (requirement 2): each block as tall as its title (up to six lines) – the same sizes Calendar gives the landing
            // places (compactItemSize at sectionSlotWidth); measureEpoch renders anew once the title font is there
            void measureEpoch;
            const slotWidth = sectionSlotWidth(width, inSection.length, RANGE_SECTION_METRICS);
            const sizes = inSection.map((it) =>
              compactItemSize(it, slotWidth, { docs: (docCounts.get(it.id) ?? 0) > 0, labels, cap: sectionTitleCap(s.height, inSection.length, compactShowsTime(!!(it.start && it.end), slotWidth), RANGE_SECTION_METRICS) }),
            );
            const box = sectionBox(sizes.map((z) => z.height), width, s.height, RANGE_SECTION_METRICS);
            const load = loads[sectionIndex];
            const cols = box.cols;
            const itemW = cols === 2 ? box.itemWidth : undefined;
            const fitCollapsed = box.fit;
            const open = openSection === s.id && fitCollapsed < inSection.length;
            const visible = open ? inSection : inSection.slice(0, fitCollapsed);
            const more = inSection.length - visible.length;
            const slotW = itemW ?? box.inner;
            // R13-KD6B-B4: an open section is a pack of all its blocks (sectionPacks.ts listPlanOf, the same condition)
            const pack = dayIndex >= 0 ? sectionPackId(date, s.id) : '';
            const group = sectionSortGroup(visible.map((it) => !!it.start || isRoutineDay(it)));
            let rowTop = s.top + 4 + SECTION_PAD_TOP;
            for (let i = 0; i < visible.length; i += cols) {
              let rowH = 0;
              for (let j = i; j < Math.min(visible.length, i + cols); j++) {
                const left = SECTION_PAD_X + (j - i) * (slotW + SECTION_GAP);
                rangeBusy.push({ left, right: left + slotW, top: rowTop, bottom: rowTop + sizes[j].height });
                rowH = Math.max(rowH, sizes[j].height);
              }
              rowTop += rowH + SECTION_GAP;
            }
            if (more > 0 || open) rangeBusy.push({ left: SECTION_PAD_X, right: SECTION_PAD_X + box.inner, top: rowTop, bottom: s.top + 4 + s.height });
            return (
              <EditLift
                key={s.id}
                holds={(id) => sectionOf.get(id) === sectionIndex}
                lifted={styles.sectionEditing}
                accessibilityLabel={s.name}
                style={[
                  styles.section,
                  SLIDE_TH,
                  open ? [styles.sectionOpen, { top: s.top + 4, minHeight: s.height, backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }] : { top: s.top + 4, height: s.height },
                ]}
              >
                {open ? (
                  // R13-KD6B-B4: the open card's height for the lists' plan and the drag's hit area – its own view, mounted with the
                  // card (react-native-web observes a view's layout only when it mounts with onLayout; the section's view mounts closed)
                  <View
                    style={styles.openMeasure}
                    onLayout={(e: LayoutChangeEvent) => setOpenSectionHeight(date, s.id, e.nativeEvent.layout.height + 2 * SECTION_OPEN_BORDER)}
                  />
                ) : null}
                {/* r13-kd7: the load line in the bottom padding, its text only in a line that is free already (KD7-E1). R14-GF6-B4:
                    drawn before the blocks – an open title's sheet reaching below the section lies over it, never under it */}
                <SectionLoad date={date} name={s.name} load={load} textRoom={!open && sectionFreeHeight(sizes.map((z) => z.height), width, s.height, RANGE_SECTION_METRICS) >= SECTION_GAP + LINE.eyebrow} inner={box.inner} padX={SECTION_PAD_X} padBottom={SECTION_PAD_BOTTOM} theme={theme} />
                <View style={[styles.sectionList, cols === 2 ? styles.sectionListTwo : null]}>
                  {visible.map((it, i) => {
                    const x = SECTION_PAD_X + (cols === 2 ? (i % 2) * (slotW + SECTION_GAP) : 0);
                    // r13-kd6b: the visible page's collapsed section is a pack (Calendar publishes its geometry); its sortable blocks
                    // move in it, the clock-time and routine ones lead it and stay
                    const sort = pack && i >= group.lo && i < group.hi ? { pack, slot: i, lo: group.lo, hi: group.hi, scroll: TRAY_SCROLL_BODY } : undefined;
                    const col = columnOf(it);
                    // where two fit side by side, a one-block section previews the split beside a landing place (r12fs/fs3, B1)
                    return (
                      <SectionSlot key={it.id} drag={drag} dayIndex={dayIndex} sectionIndex={sectionIndex} full={halfW > 0 ? slotW : undefined} half={halfW > 0 && inSection.length === 1 ? halfW : 0} itemId={it.id} pack={pack} slot={i} flow={cols === 2} markColor={col ? theme.cat(col.colorKey) : undefined}>
                        <Block item={it} column={col} theme={theme} drag={drag} onSelect={onSelect} style={{}} compact slotWidth={slotW} defaultDuration={defaultDuration} size={sizes[i]} room={blockRoom(dayIndex, dayCount, width, x, slotW)} sort={sort} />
                      </SectionSlot>
                    );
                  })}
                </View>
                {more > 0 ? (
                  // „+ n weitere“ (Plan §6.4, R22): der Abschnitt klappt über den Bändern auf. Am Touch füllt die Fläche den
                  // Rest des Abschnitts in voller Breite samt Fuge und Innenabstand (kein Überlappen der Blöcke, keine
                  // Zeile weniger): ≥ 26 px hoch, meist mehr – volle 44 px kosteten in kleinen Bändern den letzten Block.
                  <Pressable
                    onPress={() => setOpenSection(date, s.id)}
                    hitSlop={drag.isTouch ? 0 : 6}
                    accessibilityRole="button"
                    accessibilityLabel={`${more} weitere in ${s.name} zeigen`}
                    style={drag.isTouch ? styles.moreFillTouch : styles.moreLine}
                  >
                    {/* r14-ka1 (requirement 6): in a narrow day „+2“ – „weitere“ would break in the middle („weite|re“) */}
                    <Text numberOfLines={1} style={[styles.more, { fontFamily: FONT.uiMedium, color: theme.c.ink2 }]}>{slotW < NARROW_ROWS_BELOW ? `+${more}` : `+ ${more} weitere`}</Text>
                  </Pressable>
                ) : null}
                {open ? (
                  // aufgeklappt wächst die Karte: am Touch 44 px hoch in voller Breite
                  <Pressable
                    onPress={() => setOpenSection(date, null)}
                    hitSlop={drag.isTouch ? 0 : 6}
                    accessibilityRole="button"
                    accessibilityLabel={`${s.name} einklappen`}
                    style={[styles.moreLine, drag.isTouch ? styles.moreLineTouch : null]}
                  >
                    <Text style={[styles.more, { fontFamily: FONT.uiMedium, color: theme.c.ink2 }]}>weniger</Text>
                  </Pressable>
                ) : null}
              </EditLift>
            );
          })}
          {nowDot}
          {/* r13-kd2: a landing place over blocks lies above them (an outline that hides nothing) */}
          {dayIndex >= 0 ? <DockOver dayIndex={dayIndex} drag={drag} theme={theme} /> : null}
        </>
      ) : (
        <>
          {items.map((it) => {
            if (!it.start || !it.end) return null;
            const startMin = minutesOf(it.start);
            const endMin = minutesOf(it.end);
            const p = grid.get(it.id) ?? WHOLE_SLOT;
            const r = hourEntryRect(p, startMin, endMin, width, pxPerMin, HOUR_ENTRY_METRICS);
            const joint = p.joint ? BLOCK_JOINT_PX : 0;
            return (
              <Block
                key={it.id}
                item={it}
                column={columnOf(it)}
                theme={theme}
                drag={drag}
                onSelect={onSelect}
                style={r}
                joint={joint}
                pxPerMin={pxPerMin}
                compact={(endMin - startMin) * pxPerMin < 40}
                resizable={precisionOf(it) === 3}
                defaultDuration={defaultDuration}
                room={blockRoom(dayIndex, dayCount, width, r.left, r.width)}
              />
            );
          })}
          {nowDot}
        </>
      )}
      {timeRangesEnabled ? null : <SnapGhost dayIndex={dayIndex} drag={drag} theme={theme} />}
      {createGesture ? <CreatePreview dayIndex={dayIndex} drag={drag} theme={theme} colorKey={createColorKey} inset={timeRangesEnabled ? 3 : 0} width={width} /> : null}
      <CreateSpotPreview date={date} dayIndex={dayIndex} place="body" host={hostRef} width={width} pxPerMin={pxPerMin} sections={timeRangesEnabled ? sections.sections : undefined} inset={4} height={height} items={timeRangesEnabled ? rangeBusy : hourBusy} />
    </EditLift>
  );
}

export const DayColumn = { Header: memo(DayHeader), AllDay: memo(AllDay), Body: memo(Body) };


const styles = StyleSheet.create({
  // gleiche Teile der Seite (siehe Kopfkommentar zu den Spaltenbreiten); r13-kk2: one geometry with the head and today's tone
  column: DAY_COLUMN,
  allDayCell: { flexDirection: 'row', gap: ALL_DAY_GAP, paddingVertical: ALL_DAY_PAD_Y, borderLeftWidth: ALL_DAY_CELL_LINE, alignItems: 'center' },
  allDayCellOpen: { flexDirection: 'column', alignItems: 'stretch', justifyContent: 'flex-start' },
  // r13-u2: items of several lines side by side start at the top (one line stays centred as before)
  allDayCellTop: { alignItems: 'flex-start' },
  allDayFoot: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 1, pointerEvents: 'none' },
  allDayItem: { flex: 1, minWidth: 0 },
  allDayItemOpen: { minWidth: 0 },
  // untereinander: „+ n weitere“ als eigene Reihe über die volle Breite
  moreRow: { alignSelf: 'stretch', justifyContent: 'center' },
  moreButton: { minWidth: MORE_BUTTON_MIN_W, alignItems: 'center', justifyContent: 'center' },
  // Touch: 44 breit, volle Zeilenhöhe (in den Innenabstand der Zelle hinein)
  moreButtonTouch: { minWidth: TOUCH_TARGET_MIN, alignSelf: 'stretch', marginVertical: -ALL_DAY_PAD_Y },
  more: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, paddingHorizontal: 4 },
  // Tageslinie 1 px (tragend): läuft über Bänder und Lücken und bildet mit den Band-Linien das Raster
  body: { borderLeftWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  section: { position: 'absolute', left: 0, right: 0, paddingHorizontal: SECTION_PAD_X, paddingTop: SECTION_PAD_TOP, paddingBottom: SECTION_PAD_BOTTOM, overflow: 'hidden', pointerEvents: 'box-none' },
  // aufgeklappt: Papierkarte über den folgenden Bändern
  // R13-KD6B-B4: the border takes the padding's first pixel – opened (also by a rest during a drag) no block moves
  sectionOpen: {
    zIndex: 5,
    overflow: 'visible',
    borderWidth: SECTION_OPEN_BORDER,
    borderRadius: RADIUS.surface,
    pointerEvents: 'auto',
    paddingHorizontal: SECTION_PAD_X - SECTION_OPEN_BORDER,
    paddingTop: SECTION_PAD_TOP - SECTION_OPEN_BORDER,
    paddingBottom: SECTION_PAD_BOTTOM - SECTION_OPEN_BORDER,
  },
  openMeasure: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, pointerEvents: 'none' },
  sectionList: { gap: SECTION_GAP, pointerEvents: 'box-none' },
  sectionListTwo: { flexDirection: 'row', flexWrap: 'wrap' },
  moreLine: { height: MORE_LINE_H, marginTop: SECTION_GAP, justifyContent: 'center', alignSelf: 'flex-start' },
  moreLineTouch: { height: TOUCH_TARGET_MIN, alignSelf: 'stretch' },
  // Touch, zugeklappt: Rest des Abschnitts samt Fuge oben und Innenabstand unten; Text an derselben Stelle wie moreLine
  moreFillTouch: {
    flexGrow: 1,
    alignSelf: 'stretch',
    minHeight: SECTION_GAP + MORE_LINE_H + SECTION_PAD_BOTTOM,
    marginBottom: -SECTION_PAD_BOTTOM,
    paddingTop: SECTION_GAP + (MORE_LINE_H - LINE.eyebrow) / 2,
    paddingBottom: SECTION_PAD_BOTTOM,
  },
  // R14-AK-B5, G6: no target of the keyboard – the browser's focus frame around the whole day (after Esc) is none of the app's
  createLayer: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null) },
  // the padding places the checkbox on the first title line (blockCheckboxTop in core/layout/cardCheckbox.ts)
  block: { borderRadius: RADIUS.block, paddingVertical: BLOCK_PAD_Y, borderWidth: BLOCK_BORDER, borderLeftWidth: BLOCK_BORDER_LEFT, overflow: 'hidden' },
  blockCompact: { paddingVertical: BLOCK_PAD_Y_COMPACT },
  blockRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 0 },
  blockTitle: { fontSize: TYPE.chip, lineHeight: LINE.block },
  // r13-u2 (U-E6): the one-row form of a short block, one type step smaller (Robin's picture)
  blockTitleSmall: { fontSize: TYPE.eyebrow, lineHeight: LINE.blockMeta },
  // Titelfeld beim Bearbeiten: füllt die Breite, mindestens 44 px breit; r13-k1: as tall as its lines, in the sheet below
  blockEditor: { alignSelf: 'stretch', minWidth: 44, minHeight: LINE.block },
  // r13-k1 (K-E1): the overlay of the edited title – from the block's outer edge, its look, growing downward with the lines
  editSheet: { position: 'absolute', top: -BLOCK_BORDER, left: -BLOCK_BORDER_LEFT, right: -BLOCK_BORDER, borderRadius: RADIUS.block, borderWidth: BLOCK_BORDER, borderLeftWidth: BLOCK_BORDER_LEFT },
  blockEditing: { overflow: 'visible', zIndex: 3 },
  // r13-k1: the wrapper and the section of an edited block let its overlay out, over what follows
  itemEditing: { zIndex: 3 },
  sectionEditing: { zIndex: 5, overflow: 'visible' },
  // R13-KD3-B3: the day (body, all-day cell) of an edited item over the days beside it, its sheet let out sideways
  bodyEditing: { zIndex: 1, overflow: 'visible' },
  dayEditing: { zIndex: 1 },
  // Druck-Zustand (D5): leiser Wash über dem Block, unter dem Text
  pressWash: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, pointerEvents: 'none' },
  blockTitleRow: { flexShrink: 1 },
  // R13-U2-B4: the rows of a narrow title (TitleRows) – as wide as the text room, each row cut in it
  titleRows: { flexShrink: 1, minWidth: 0, alignSelf: 'stretch' },
  blockTime: { fontSize: TYPE.eyebrow, lineHeight: LINE.blockMeta, marginTop: 2, fontVariant: ['tabular-nums'] },
  blockTimeRow: { marginTop: 0, flexShrink: 0 },
  blockClipRow: { flexDirection: 'row', alignItems: 'center', gap: BLOCK_LINE_GAP, minWidth: 0 },
  // R13-KH1-B1: the title's row – the signs (one title line high) on its first line
  blockClipRowTop: { alignItems: 'flex-start' },
  blockTimeLine: { marginTop: 2, height: LINE.blockMeta },
  done: { textDecorationLine: 'line-through' },
  checkHost: { position: 'absolute', zIndex: 3 },
  // the state-only checkbox lets every press through to the block (pointerEvents as a style, Plan §6.7 Nr. 9)
  passThrough: { pointerEvents: 'none' },
  handle: { position: 'absolute', alignItems: 'center' },
  handleBar: { position: 'absolute', width: 24, height: 4, borderRadius: 2, opacity: 0.8 },
  // r13-kd3: the touch's end grip over an open sheet – a circle centred on the time edge
  handleDot: { position: 'absolute', width: HANDLE_DOT, height: HANDLE_DOT, borderRadius: HANDLE_DOT / 2, borderWidth: 2 },
  // r13-kd3: a range's name before the label's name in one meta line (the name gives way after the label's)
  blockMetaText: { flexShrink: 1, minWidth: 0 },
  // Anlege-Vorschau (KAL-06): wie ein Block, über allem, nimmt keine Zeiger
  createPreview: { position: 'absolute', top: 0, zIndex: 4, paddingHorizontal: BLOCK_PAD_X, pointerEvents: 'none' },
  nowLine: { position: 'absolute', left: 0, right: 0, height: 2, pointerEvents: 'none' },
  nowDot: { position: 'absolute', left: -3, width: 8, height: 8, borderRadius: 4, pointerEvents: 'none' },
});
