// Board Desktop/Tablet (Plan §6.1/§6.2): Matrix Wochen × Spalten, Fensterung ±1 Zeile + pinnedRow, Drag-Controller.
// Worklets fangen nur einzelne SharedValues aus dem Drag-Kontext, nie das ganze `d` (DragContext, Kopfkommentar): eine
// Reaktion mit `d` in der Closure liefe sonst bei jeder Änderung irgendeines Drag-Werts an, in jedem Frame.
// Tastatur-Drag (appStore.keyboardLift): das Board scrollt knapp nach, bis das gehobene Kasterl ganz im Bild ist.
// Laden ohne Nachfedern (Runde 11 D9): Titelzeilen per Canvas-Messung vor dem ersten Zeichnen (measureText.web.ts, gleiche
// Textbreite wie das Kasterl: cardTextWidth), Start-Scroll in useLayoutEffect vor dem Zeichnen; Veröffentlichungen der
// Startphase und Nachmessungen gelten ohne Feder (layoutSnap). Beim Abbau merkt sich das Board seine Lage (boardMemory).
// r12s/p07 (N038 point 5): the reading anchor corrected
// the scroll at once while every row sprang from its old place in the CONTENT – so the anchored week jumped by the whole
// correction and glided back (measured: 838 px when hiding the done items of two past weeks). Now the anchor is worked out
// in the same step as the geometry it answers, and the rows get the correction with it (RowGeom.scrollCorr): they spring from
// where they were on the screen. "Erledigte ausblenden" reaches the board as a deferred value – showing the done items again
// mounts dozens of cards, which React now renders in slices instead of one long task.
// r12s/p07n (Prüfung 2, P07-B9/B10/B11): cards that appear in a board already showing their neighbours (the done items shown
// again, a card back by „Rückgängig“) stand invisible at their places while everything else glides out of the way, then fade in
// once nothing can lie on them (core/layout/reveal); the filter toggle glides in the start position too. Such a publish waits for
// the mount work of its commit and starts in a frame callback, all springs with one start time (startTogether).
// r12s/p12 (N024/V049, column reorder by dragging a head in the edit mode): the board owns the column motion (columnMotion.ts)
// – per column id a shift and a lift value that the head, the lane strip, the cells, the „+ Element“ fields and the cards of that
// column read. When the dragged column has settled in its target slot, the board commits the new order and, in the layout effect
// of that very commit, publishes the geometry without springs and sets every shift back to 0; the CSS glides of left/width are off
// for that one commit (data-colfreeze) – the frame after the drop shows the columns exactly where they stood. Any other pure
// reorder of the shown columns (undo, redo, the column manager, a sync) glides the same way: each column starts at the offset to
// where it stood and springs to 0 (a DOM-reordered element would start no CSS transition). The edit mode no longer keeps a
// reserve at the right edge (r12s/p12 req. 7: entering and leaving moves no column): „+ am Ende“ lies over the margin.
// r12s/p13 (N038 point 6, compartments of a column): a column with compartments lays out each cell in sections – its
// frames, then the cards without one (cellSections; boardLayout `sections` and `slotMinHeights`: an empty frame as tall as „+
// Element“, at the touch 38 px so that two frames and their gap give a 44-px target each, longer when its name, standing on its
// side, needs more). A card's title is measured with the width of its section (boardTitleWidth: sectionSlotWidth – the function of
// the layout – and the card's own insets, r14-na; „Allgemein“ below the frames over the whole width since r12fs/fs2, N056 point 5).
// The drop commits cell and compartment in one action (appStore.boardPlacement). r12fs/fs2 (N056 point 7
// FS-E5): a frame has no „+“ any more – „+ Element“ and the
// double tap on the cell (also on a frame) create in „Allgemein“; `N` and „Duplizieren“ stay in the selected card's compartment.
// r12s/p11 (N025): the board shows every column; when they do
// not fit at their least width it scrolls sideways (core/layout/boardScroll) instead of hiding some (Runde 11 D8 overturned on
// every platform, the Leitung's decision 4 (a); the hint „Zu wenig Platz“ is gone). Web: one scroll area for both axes – the heads
// are its sticky top strip, the KW column (each row's KW cell and the corner) a sticky frozen pane at its left edge; the browser
// moves them in the same frame as the lanes, nothing is driven from a scroll listener and nothing renders per scroll frame. Row
// coordinates stay as they were (scrollTop = the rows' offset; the rows begin below the head strip), the drag adds the head strip
// to its origin and `scrollX` to its hit test. Every scroll the board sets itself keeps the sideways offset (scrollBoard).
// Natively (Nachbesserung, P11-B9) there is no sticky: the vertical scroll view holds a horizontal one with the matrix (SPLIT_AXES),
// the heads stay above it as before and slide by −scrollX, the KW panes in the rows by +scrollX (transforms on the UI thread, no
// render), and the edge shadows lie over the board. Overflowing columns share the visible width as whole columns, never under the
// least width (overflowColumnWidth, decision 4 (c), P11-B10); the keyboard drag and the selection are brought into view sideways
// too (revealScrollX; a new board width – the details opening – brings a selection pushed out sideways back); the scroll bars drawn
// inside the area are measured, the drag's viewport is the client box (P11-B7); a soft shadow at the right edge shows that columns
// lie beyond it.
// r12c/p16b2: while its scene is shown the board is the drop surface of a dragged document chip (DocDropSurfaceHost, docSnapshot:
// read from refs at the lift; the chip drag never touches the drag context).
// r13-u0 (N065, U-E5): the „+ Element“ fields rest invisible (WeekRow AddField, addFieldReveal.ts). With the mouse the board
// reveals the field of the cell under the pointer (delegated pointerover on its scroll area); at the touch a tap on a cell does,
// and a finger down elsewhere, a scroll and a lift clear it. The touch board carries the phone's floating „+“ (CreateFab) bottom
// right – in the chosen card's cell, else in the current week through the column choice – and keeps scroll room below the last
// row so that the last cell can be scrolled clear above it. r13-g12: the „+“ is a pair with „Termin“ (CreateFab), each its kind.
// r13-u12 (U-E14): the multiple choice (boardSelection.ts) – its bar stands at the place of the „+“ (BoardBottom, its own child:
// a change of the choice never renders the board); in the mode „Auswählen“ creating and a tap beside the cards rest.
// r13-ts1 (N148 V500
// N152 V511): the first character typed or pasted into the title of a card just created
// opens the details – the board's subscription to the draft chooses the card as a click does (selectItem; opensDetailsOnInput,
// once per item); focus, caret and marking stay in the card's field, also where the overlay covers it (TS1-E3). With an overlay at
// the right edge of a board that scrolls sideways the reveal ends at the overlay's inner edge and the content keeps the room after
// its last column that this needs (revealRoom, web) until the details close (TS1-E3a; the board then eases back, P11-B6).
// r13-k1 (N093, K-E1): while a card's title is typed, the layout counts that
// card with the lines of the draft (core/layout/titleDraft, cleaned as the save cleans it) – the card grows downward with its text
// instead of scrolling inside. The board subscribes to the draft itself and renders only when the line count changes (one layout,
// published without springs, as text in an editor moves), never per character; the rows above stay where they are.
// r14-ws (N266, E36): the chosen card's week step (‹ › in the details, the sheet, a key, the menu, „Rückgängig“ while the board
// shows it) – before, the reading anchor kept the card on its screen spot and the board slid by a whole week. Now the card glides from
// where it is drawn into its new cell, cards, rows and the scroll in one curve and time (publishWeekStep, startWeekStep, layoutMotion);
// the board scrolls only where the new place would leave the view, just to the edge (core/layout/weekStep). No render per frame.

import { memo, type ReactElement, startTransition, useCallback, useContext, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, type LayoutChangeEvent, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { type Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, makeMutable, scrollTo, type SharedValue, useAnimatedReaction, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { useShallow } from 'zustand/react/shallow';

import { clipOnlyItems } from '@/core/domain/documents';
import { shownLabelOf } from '@/core/domain/labels';
import { hiddenAsDone, shownDone } from '@/core/domain/doneFilter';
import { estimateShown } from '@/core/domain/duration';
import { compareWeeks, weekLabel, yearOutside } from '@/core/domain/isoWeek';
import type { KindChoice } from '@/core/domain/itemKind';
import { byOrderThenId } from '@/core/domain/order';
import { cellSections, effectiveSlotId, slotFrameLabel, slotListOf, slotModeOf, slotsOf, todayFrameLabel } from '@/core/domain/slots';
import { inFoldedDone, isStageSource, stageFolded, stageFoldKey } from '@/core/domain/stages';
import { addFieldFaces, type CreateAnchor, createTarget, fabScrollReserve } from '@/core/layout/addReveal';
import { newSheetColumn } from '@/core/layout/newSheet';
import { parseAreaKey } from '@/core/layout/addArea';
import { maxScrollX, maxScrollY, needsScrollBack, revealRoom, revealScrollX, scrollBackAt, type SideScroll, sideScrollOf, withEndRoom } from '@/core/layout/boardScroll';
import type { Column, Id, IsoWeek, Item } from '@/core/domain/types';
import { type BoardLayout, type CardMeasure, computeBoardLayout, computeColumnWidth } from '@/core/layout/boardLayout';
import { boardTitleWidth, routineExtraHeight, routineMetaLine, routineShapeOf } from '@/core/layout/routineCard';
import { boardMetricsFor, columnsThatFit, selectionPlacement } from '@/core/layout/breakpoints';
import { cardClearOfPanel } from '@/core/layout/writeOver';
import { topbarHeight } from '@/core/layout/topbarFit';
import { columnReorderOffsets, columnsReordered, fullIndexForShownMove, type ShownColumns } from '@/core/layout/columnReorder';
import { cardNoteExtra, cardNoteFace } from '@/core/layout/cardNote';
import { ADD_FIELD_H, CARRY_LINE_H, CARRY_LINE_H_TOUCH, CELL_FOOTER_ADD, CELL_PADDING, CELL_FOOTER_ADD_TOUCH, DELETE_ZONE_FADE_MS, foldHeight, SLOT_MIN_H } from '@/core/layout/cellColumns';
import { DENSITY } from '@/core/layout/density';
import { restHeight } from '@/core/layout/restHeight';
import { boardGeometry, cardRows } from '@/core/layout/geometry';
import { layoutChangeTop, selectionAnchorTop } from '@/core/layout/layoutChange';
import { scrollAboveKeyboard } from '@/core/layout/keyboardReveal';
import { hasMetaLine } from '@/core/layout/metaLine';
import { revealDelayMs, revealIds, revealTravel } from '@/core/layout/reveal';
import { type DraftCount, nextDraftCount, opensDetailsOnInput } from '@/core/layout/titleDraft';
import { overlaySpan } from '@/core/layout/titleEdit';
import { measuredWidthWins, viewWidthBeside, viewWidthOf } from '@/core/layout/viewWidth';
import { visibleRows } from '@/core/layout/visibleRows';
import { boardWeekInView, rowSpanAt } from '@/core/layout/weekInView';
import { windowForTop } from '@/core/layout/weekWindow';
import { keyEndsWeekStep, REVEAL_BOTTOM, revealScrollY, slotBoxOf, type WeekStep, weekStepBottomRoom, weekStepOf, weekStepScroll } from '@/core/layout/weekStep';
import { SPRINGS, WEEK_STEP_MS, weekStepEase } from '@/core/physics/springs';
import { countWork, logDevice } from '@/dev/deviceLog';
import { useRenderProbe } from '@/dev/renderProbe';
import { getTuning, tunedReflowSpring } from '@/dev/tuning';
import { reflowSpringConfig } from '@/dev/tuningRanges';
import { CreateFab, type CreateFabHandle, FAB_RIGHT, type FabPress, type NewSheetSource } from '@/ui/common/CreateFab';
import { lastNewSheetColumn } from '@/ui/common/NewSheet';
import { SCROLL_AREA, SCROLL_AREA_LANE, SCROLL_BAR_PX } from '@/ui/common/scrollArea';
import { isTouchPointer } from '@/ui/common/IconButton';
import { useKeyboardCover } from '@/ui/common/keyboardInset';
import { placesOfLabels } from '@/ui/common/LabelTag';
import { useBoardSelection } from '@/ui/state/boardSelection';
import { notifyBoardTitleWidths, setBoardCardFaces, setBoardFieldLines, setBoardTitleWidths } from '@/ui/board/shownTitles';
import { labelWidth, subscribeTitleMetrics, titleLinesFor, titleLinesPlain } from '@/ui/common/measureText';
import { isDragBusy, isDragFinished, PHASE_DRAGGING, PHASE_IDLE, type RowGeom, useDragJs, useDragShared } from '@/ui/drag/DragContext';
import { type BoardDragController, detectDragMode, type DropIntent, SPLIT_AXES, useBoardDrag } from '@/ui/drag/useBoardDrag';
import { type AppState, boardPlacement, cellSourceOf, selectVisibleColumns, useAppStore } from '@/ui/state/appStore';
import { useEscapeLayer, userHasActed } from '@/ui/common/useKeyboardShortcuts';
import { subscribeCreateCommand, subscribeCreateSpot } from '@/ui/state/createCommand';
import { titleFieldHere, useColumnsEditor, useTitleEdit } from '@/ui/state/itemUi';
import { useTitleSession } from '@/ui/state/titleSession';
import { carryLabels, useFoldFollowsSelection, useStageFolds } from '@/ui/state/stageView';
import { useJumpCount, useOwnItemId } from '@/ui/app/viewMemory';
import { arrivalWeek, registerWeekView } from '@/ui/app/weekViews';
import { useViewSceneActive, ViewKeyContext } from '@/ui/app/viewScene';
import { type DocDropSnapshot, type DocDropSurface, listenScroll, useDocDropSurface } from '@/ui/library/docDropSurface';
import { useCardNotesOn } from '@/ui/state/cardNotesPref';
import { panelWidthNow } from '@/ui/inspector/useSidePanel';
import { useWriteOver } from '@/ui/inspector/writeOver';
import { selectionEdgeNow, usePanelSidePref } from '@/ui/state/panelSidePref';
import { selectNotedSeries, showsNote } from '@/ui/state/seriesNotes';
import { useDensity } from '@/ui/state/density';
import { wheelSnapAllowed } from '@/ui/state/wheelSnapPref';
import { type Theme, useTheme } from '@/ui/theme/useTheme';
import { glidesFromWhereDrawn, heldGlideDuration, heldGlideStart, WEB_TRANSITION_MS, webTransition, whenHeldGlidesStart } from '@/ui/theme/webTransition';

import { chosenArea, clearArea, useAreaDismiss, useChosenArea, useMouseAddReveal, useSelectionClearsArea, watchScreenReader } from './addFieldReveal';
import { boardRootMark, ensureSidewaysTouchRule } from './boardTouch';
import { consumeDismissTap, detailsAsRoute, handleLongTap } from './cardTap';
import { COLUMN_HEADER_H, ColumnHeader } from './ColumnHeader';
import { type ColumnMotion, type ColumnMotionValues, columnDragBusy, createColumnMotion } from './columnMotion';
import { type CardMotion, chosenCardMotion, flushMappers, LAYOUT_GLIDE_MIN, paintCardFrames, paintCardStart, useRowGlide, weekStepTiming } from './layoutMotion';
import { BoardBottom } from './SelectionBar';
import { addTextWidths, CURRENT_KW_FOCUS_TARGET, SLOT_LABEL_FONT, SLOT_LABEL_PAD, SLOT_MIN_H_TOUCH, slotNameBoxWidth, WEEK_JOINT_PX, WeekRow } from './WeekRow';
import { useWeekList } from './useWeekList';
import { useWheelSnap } from './wheelSnap';

/**
 * Estimate of the topbar above the board for the first render (r13-gk3, SPEZ N187 §2.2: 57 px with its hairline, 61 at the touch;
 * core/layout/topbarFit topbarHeight); onLayout gives the real size afterwards.
 */
const TOPBAR_ESTIMATE = (touch: boolean) => topbarHeight(touch, false);
/** Lanes gleiten bei Breitenwechseln (Detail-Leiste, Fenster) in ihre neue Lage (nur Web, nur Lage und Breite). */
const LANE_SLIDE = webTransition('left, width');
/**
 * Web: the frozen panes are sticky (r12s/p11) – one scroll area for both axes, the heads its top strip. Natively there is no
 * sticky: the axes scroll in two nested views (SPLIT_AXES) and the panes move by transforms.
 */
const STICKY = !SPLIT_AXES;
/** Nachbesserung r14-sl1: how long a glide of the board's offsets keeps going after the details' glide while it is held back. */
const GLIDE_TAIL_MS = 150;
/**
 * r14-gl5 (requirement 7): how long before a publish an input of the user still counts as his scroll – Chrome runs a wheel step
 * over about 100–150 ms (the rest of it landed after a deferred publish); 400 ms with reserve.
 */
const USER_INPUT_GRACE_MS = 400;
/**
 * r14-gl5 (requirement 7): how long after a touch its fling may still carry the board – Chrome's fling of a fast swipe decays within
 * about 2–3 s (the Abschlusslauf under load: a growth published 0.4 s after the last touchmove, the settling set the fling 9 px
 * back); only a deviation the way the user scrolled counts as his.
 */
const USER_FLING_MS = 3000;
/** Web: the head strip lies in the scroll area above the rows – the drag's origin of the rows lies this far below its top. */
const SCROLL_INSET_TOP = STICKY ? COLUMN_HEADER_H : 0;
/** Web: the head strip sticks to the top of the scroll area, above the rows (whose transforms make them their own layers). */
const STICKY_HEAD = (STICKY ? { position: 'sticky', top: 0, zIndex: 3 } : {}) as object;

/**
 * Web: scroll behaviour of the board's scroll area (r12s/p11). Sideways only while the content is wider; the browser's own
 * back-swipe and scroll chaining stay off at the sideways ends.
 */
function scrollAreaStyle(side: SideScroll | null): object | null {
  if (!STICKY) return null;
  return { overflowX: side ? 'auto' : 'hidden', overscrollBehaviorX: side ? 'contain' : 'auto' };
}

interface BarLaneProps {
  rows: readonly { week: IsoWeek; top: number; height: number }[];
  visible: ReadonlySet<IsoWeek>;
  currentWeek: IsoWeek;
  theme: Theme;
  /** r14-gl3 (DS-1): the compartments row's room below the heads – the rows and their lane begin that much lower. */
  headRoom: SharedValue<number>;
}

/**
 * R13-GK1-G3 (SPEZ N187 §8.3, mock-up w-1440-*-seitenleiste.png: band and week line run to the window's edge, only the thumb lies
 * over them). Web, where bars take room: the board's thin bar has a lane of its own beside the content, and its transparent track
 * showed the scroll area's flat ground – a 10-px strip in front of the tinted bands of the past and current weeks, the week lines
 * ending 10 px early. The scroll area paints its ground only inside its padding box now (SCROLL_AREA_LANE), and behind its bar's lane
 * this lane draws each mounted row's tone and joint
 * (WeekRow: tableTone, joint) under the track: one transform per scroll frame on the UI thread (scrollY), a render only with a new
 * layout or window. Where bars float (touch) the content covers it. r14-wt (E37): the joint as the row's – 2 px in weekLine for every
 * week. r14-bf (P70): each piece glides as its row does (BarLaneRow; überholt).
 */
function BarLane({ rows, visible, currentWeek, theme, headRoom }: BarLaneProps) {
  const { scrollY } = useDragShared();
  const move = useAnimatedStyle(() => ({ transform: [{ translateY: headRoom.value - scrollY.value }] }));
  return (
    <View style={[styles.barLane, { top: SCROLL_INSET_TOP, width: SCROLL_BAR_PX }]} {...BAR_LANE_MARK}>
      <Animated.View style={move}>
        {rows.map((r) => {
          if (!visible.has(r.week)) return null;
          const order = compareWeeks(r.week, currentWeek);
          const tone = order < 0 ? theme.c.groundPast : order === 0 ? theme.c.groundCurrent : theme.c.ground;
          return <BarLaneRow key={r.week} week={r.week} top={r.top} height={r.height} tone={tone} joint={theme.c.weekLine} />;
        })}
      </Animated.View>
    </View>
  );
}

/**
 * r14-bf (P70): one row's piece of the lane with the row's own glide (useRowGlide) – line and tone move with the board, in a week step
 * as in a drag's reflow; before, they stood at the goal while the board still glided. Renders only with a new layout or window.
 */
const BarLaneRow = memo(function BarLaneRow({ week, top, height, tone, joint }: { week: IsoWeek; top: number; height: number; tone: string; joint: string }) {
  const glide = useRowGlide(week, top, height, false);
  const [rowTop, rowHeight, rowShift] = [glide.top, glide.height, glide.shift];
  // r14-gl7 (KP-1 step 0): place and height apart from the shift (no partial updates in Reanimated)
  const box = useAnimatedStyle(() => ({ top: rowTop.value, height: rowHeight.value }));
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: rowShift.value }] }));
  return (
    <Animated.View style={[styles.barLaneRow, { backgroundColor: tone }, box, style]}>
      <View style={[styles.barLaneJoint, { backgroundColor: joint }]} />
    </Animated.View>
  );
});

/** Web: the lane's mark (tests). */
const BAR_LANE_MARK = (Platform.OS === 'web' ? { dataSet: { barlane: '1' } } : {}) as object;

/**
 * Web (r12s/p11): focus scrolling (keyboard) keeps a focused card, field or label clear of the head strip and of the frozen KW
 * column – as a scroll margin on everything in the rows' body (`data-boardbody` = the frozen width, 0 without), not as the scroll
 * area's padding: with a padding the browser scrolled the board by ≈ 400 px whenever a field in the sticky head strip took the
 * focus (measured on a plain page: scrollTop 1000 → 586). The frozen pane itself scrolls nowhere sideways. One rule per width.
 */
const scrollMarginRules = new Set<number>();
function ensureScrollMarginRule(frozenLeft: number): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined' || scrollMarginRules.has(frozenLeft)) return;
  const first = scrollMarginRules.size === 0;
  scrollMarginRules.add(frozenLeft);
  const style = document.createElement('style');
  style.textContent =
    (first ? `[data-boardbody] * { scroll-margin-top: ${COLUMN_HEADER_H}px; } [data-boardbody] [data-kwpane], [data-boardbody] [data-kwpane] * { scroll-margin-left: 0 !important; } ` : '') +
    (frozenLeft > 0 ? `[data-boardbody="${frozenLeft}"] * { scroll-margin-left: ${frozenLeft}px; }` : '');
  document.head.appendChild(style);
}

/** Web mark of a lane strip for the tests (r12s/p07: past and present weeks share the lane structure). */
const LANE_MARK = (Platform.OS === 'web' ? { dataSet: { boardlane: '1' } } : {}) as object;

/**
 * Web (r12s/p12): while the board root carries `data-colfreeze`, no CSS transition runs inside it – set for the one commit that
 * puts a dragged column's new order into the layout (left changes, the shifts go to 0 in the same frame; a glide of `left` would
 * start from the old place). One rule, added once like DetailsSide's clip rule.
 */
let freezeRuleAdded = false;
function ensureFreezeRule(): void {
  if (freezeRuleAdded || Platform.OS !== 'web' || typeof document === 'undefined') return;
  freezeRuleAdded = true;
  const style = document.createElement('style');
  style.textContent = '[data-colfreeze] * { transition-property: none !important; }';
  document.head.appendChild(style);
}

/**
 * A lane strip (Plan §6.2, Design-Runde 2 §3): paper of one column over the whole height of the matrix, its height from the UI
 * thread like the spacer – the lanes grow with a relayout during a drag without a React render; moves with its column while a
 * head is dragged (r12s/p12). (This text stood above `ensureFreezeRule` until the Sammel-Nachbesserung of Los B, P12-B7.)
 */
function LaneStrip({ left, width, theme, totalHeight, motion }: { left: number; width: number; theme: Theme; totalHeight: SharedValue<number>; motion: ColumnMotionValues }) {
  // single SharedValues only (rule 3): the matrix height and this column's offset
  const { shift } = motion;
  // r14-gl7 (KP-1 step 0): the height apart from the column's shift
  const tall = useAnimatedStyle(() => ({ height: totalHeight.value }));
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: shift.value }] }));
  return <Animated.View style={[styles.lane, { left, width, backgroundColor: theme.c.lane, borderColor: theme.c.laneEdge }, LANE_SLIDE, tall, style]} {...LANE_MARK} />;
}

/**
 * Scroll-Container als Gesture.Native() nur nativ (Plan §5.6): im Web konkurriert RNGHs NativeViewGestureHandler
 * selbst um Pointer-Bewegungen und würde den Maus-Drag der Kasterl abbrechen; dort reicht das DOM-Scrollen.
 */
export function NativeScrollWrap({ gesture, children }: { gesture: ReturnType<typeof Gesture.Native>; children: ReactElement }) {
  if (Platform.OS === 'web') return children;
  return (
    <GestureDetector gesture={gesture} touchAction="pan-y">
      {children}
    </GestureDetector>
  );
}

export interface BoardProps {
  inspectorWidth: number;
  /** URL-synchrone Auswahl der Route (Plan §6.5: Klick schreibt ?item=); ohne sie nur der Store. */
  onSelect?: (id?: Id) => void;
  /**
   * 1.1-WN-GP1: the panel width the committed layout is for – told in the layout effect of that commit (the route holds a new
   * stage's hull until then and gives it in the same frame, index.tsx).
   */
  onLaidOut?: (panelWidth: number) => void;
}

// Lage eines Kasterls im Scroll-Inhalt und kleinster Scroll, der es samt Rand (REVEAL_TOP, REVEAL_BOTTOM) ins Bild holt: seit r14-ws
// im Kern (core/layout/weekStep: slotBoxOf, revealScrollY), mit der Rechnung des Wochenschritts (weekStepOf, weekStepScroll).

/** A card's place in its row (x with the column's offset, y from the row's top) and size. */
interface RowBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * r14-ws (E36): the chosen card's week step as the board's render found it – its boxes before and after (core weekStepOf), the
 * layout it was worked out against (`prev`, the one shown then), where it is drawn at that moment (`drawn`, content coordinates)
 * and where it mounts in its new row (`start`: the same, relative to that row's drawn top; WeekRow stepFrom).
 */
type ChosenWeekStep = WeekStep & { id: Id; prev: BoardLayout; drawn: RowBox; start: RowBox & { id: Id } };

/** The board's scroll glide of a week step: its value, whether it runs, and where it writes the scroll (the drag's scroll values). */
interface StepGlide {
  value: SharedValue<number>;
  running: SharedValue<number>;
  scrollY: SharedValue<number>;
  scrollX: SharedValue<number>;
  ref: BoardDragController['scrollRef'];
}

/** Writes a scroll offset the board's week step glides to (both axes in one call on the web, the vertical view alone natively). */
function writeStepScroll(g: StepGlide, y: number): void {
  'worklet';
  scrollTo(g.ref, SPLIT_AXES ? 0 : g.scrollX.value, y, false);
  g.scrollY.value = y;
}

/**
 * r14-ws (E36 1, 3, 4): starts the chosen card's week step in one moment for the card and the scroll, so a card fixed at the edge
 * stays put while the board scrolls under it. The card (`card`: its new mount) starts where it is drawn – the old mount's values
 * (`before`, in the middle of a step before) or its place at rest (`from`, content coordinates) – relative to its new row's drawn
 * top, and glides to `to` (in its row); the scroll glides from where it stands to `target` (a glide still running goes on from
 * there), or a glide of a step before stops where it is when this step needs none (no rest of an old scroll). Natively it runs on
 * the UI thread in a frame callback, before the rows' reactions of that frame (same frame time), with the values drawn there; in the
 * web in the publish itself (startTogether gives the frame's time to all of it and to the rows' mapper pass that follows).
 */
function startWeekStep(card: CardMotion | undefined, before: CardMotion | undefined, from: RowBox, to: RowBox, glide: StepGlide, target: number): void {
  'worklet';
  if (card) {
    const fx = before ? before.x.value : from.x;
    const fy = before ? before.row.top.value + before.row.shift.value + before.y.value : from.y;
    const fw = before ? before.w.value : from.w;
    const fh = before ? before.h.value : from.h;
    const rowTop = card.row.top.value + card.row.shift.value;
    card.x.value = fx;
    card.y.value = fy - rowTop;
    card.w.value = fw;
    card.h.value = fh;
    card.x.value = weekStepTiming(to.x);
    card.y.value = weekStepTiming(to.y);
    if (card.w.value !== to.w) card.w.value = weekStepTiming(to.w);
    if (card.h.value !== to.h) card.h.value = weekStepTiming(to.h);
  }
  if (Math.abs(target - glide.scrollY.value) >= 0.5) {
    if (glide.running.value !== 1) glide.value.value = glide.scrollY.value;
    glide.running.value = 1;
    glide.value.value = weekStepTiming(target, (finished) => {
      'worklet';
      if (!finished) return;
      // the last frame's value: the reaction below may run after this callback, when the glide no longer counts as running
      writeStepScroll(glide, target);
      glide.running.value = 0;
    });
  } else if (glide.running.value === 1) {
    glide.running.value = 0;
    cancelAnimation(glide.value);
  }
}

/**
 * Lage des Boards beim Abbau (Rückkehr aus den Details-Route am Tablet, Breiten- oder Ansichtswechsel): oberste sichtbare
 * Woche und der Anteil darin. Montiert das Board neu, steht es wieder dort – nur solange die aktuelle Woche dieselbe ist;
 * sonst gilt der Start-Anker (aktuelle Woche oben, Plan §6.1 R9).
 */
const boardMemory: { week?: IsoWeek; frac: number; currentWeek?: IsoWeek } = { frac: 0 };

/**
 * R13-AB-B1: what the title field and the draft read from each computed layout – each card's title width and lines. Kept beside
 * the layout and handed on only when that layout commits (a layout effect): a layout computed in a render React throws away (the
 * deferred width of the details closing, interrupted by the click that opens them again) never reaches the field.
 */
const editFacesOf = new WeakMap<BoardLayout, { widths: ReadonlyMap<Id, number>; lines: ReadonlyMap<Id, number> }>();

/**
 * Scroll-Ziel beim Montieren: gemerkte Lage oder Oberkante der aktuellen Woche; undefined ohne passende Zeile. r14-wo (N224
 * question 10): `startWeek` – the week a switch handed the board before it was mounted (weekViews arrivalWeek) – stands on top
 * instead; the remembered place only when it lies in that same week.
 */
function anchorTop(layout: BoardLayout, currentWeek: IsoWeek, startWeek?: IsoWeek): number | undefined {
  if (boardMemory.week && boardMemory.currentWeek === currentWeek && (startWeek === undefined || boardMemory.week === startWeek)) {
    const row = layout.rows.find((r) => r.week === boardMemory.week);
    if (row) return Math.max(0, Math.round(row.top + boardMemory.frac * row.height));
  }
  const start = startWeek === undefined ? undefined : layout.rows.find((r) => r.week === startWeek);
  return start ? start.top : layout.rows.find((r) => r.week === currentWeek)?.top;
}

/** r14-gl5 (requirement 9): the weeks of a row span (indices into `rows`); null where an index names no row. */
function windowWeeks(rows: readonly { week: IsoWeek }[], span: readonly [number, number]): [IsoWeek, IsoWeek] | null {
  const first = rows[span[0]]?.week;
  const last = rows[span[1]]?.week;
  return first !== undefined && last !== undefined ? [first, last] : null;
}

/**
 * r14-gl5 (requirement 9): the window's weeks as indices into `rows` (top to bottom in week order) – from the first row not before
 * `from` to the last not after `to`; null where no row lies between them (a list that no longer holds the window).
 */
function spanOfWeeks(rows: readonly { week: IsoWeek }[], from: IsoWeek, to: IsoWeek): [number, number] | null {
  let first = -1;
  let last = -1;
  for (let i = 0; i < rows.length; i++) {
    if (first < 0 && compareWeeks(rows[i].week, from) >= 0) first = i;
    if (compareWeeks(rows[i].week, to) <= 0) last = i;
  }
  return first >= 0 && last >= first ? [first, last] : null;
}

/**
 * r12c/p16b2: registers the board as the drop surface of a dragged document chip while its scene is shown (docChipDrag). Its own
 * child, as SelectionKeeper: a switch of the view renders only it, never the board.
 */
function DocDropSurfaceHost({ snapshot }: { snapshot: DocDropSurface }) {
  useDocDropSurface(useViewSceneActive(), snapshot);
  return null;
}

/**
 * r13-u0: closes the touch board's open column choice (CreateFab) when its scene goes out of view. Its own child, as
 * DocDropSurfaceHost: a switch of the view renders only it, never the board (fs5, V284); `onHide` is stable and a closed choice
 * stays closed without a render.
 */
function FabSceneCloser({ onHide }: { onHide: () => void }) {
  const shown = useViewSceneActive();
  useEffect(() => {
    if (!shown) onHide();
  }, [shown, onHide]);
  return null;
}

/**
 * r14-al1 (E47 „Esc hebt die Wahl auf“): Esc lets the chosen area go – an Esc layer only while one is chosen. Its own child: the
 * choice renders only it, never the board (here, not in addFieldReveal.ts: that module stays out of the keyboard module's cycle).
 */
function ChosenAreaEscape() {
  const chosen = useChosenArea((s) => s.area !== '');
  // r14-gl9: the layer of a place – the keys rest as under any layer, but a typed character creates at it (createCommand spotKey)
  useEscapeLayer(chosen, clearArea, { place: true });
  return null;
}

/**
 * Hält die Auswahl im Blick (Befund desk-auswahl-nicht-im-bild): wechselt das ausgewählte Element oder seine Lage (Deep-Link,
 * „Woche vor“, Rückgängig), holt das Board es ins Bild; verschwindet es aus dem Board (Erledigte ausblenden, Spalte
 * ausgeblendet), endet die Auswahl. Nur, solange das Wochenboard der gewählte Reiter ist – die Auswahl einer anderen Ansicht
 * bleibt unberührt. Eigenes Kind: ein Reiterwechsel rendert nur es, nicht das Board.
 * r12fs/fs5 (N056 point 2, Anf. 6): the board's OWN selection (useOwnItemId – parked while another view is shown, so a
 * selection made there does not render this keeper), and coming back with the same key (`lastKey`: the selection and its place
 * as last handled while shown) brings nothing into view – a user who scrolled away finds the board where they left it.
 */
function SelectionKeeper({ hasLayout, hideDone, hiddenColumnIds, widthKey, onReveal, onDeselect, onOwn, onShown }: { hasLayout: boolean; hideDone: boolean; hiddenColumnIds: Id[]; widthKey: number; onReveal: (id: Id, sidewaysOnly?: boolean) => void; onDeselect: () => void; onOwn: (id: Id | undefined) => void; onShown: (shown: boolean) => void }) {
  const active = useViewSceneActive();
  // r14-ws (E36): whether the board is the shown view, for its layout effect (a week step glides only while the board shows it) –
  // a layout effect: it runs before the board's of the same commit
  useLayoutEffect(() => onShown(active), [active, onShown]);
  const view = useContext(ViewKeyContext);
  const ownId = useOwnItemId(view);
  const jump = useJumpCount(view);
  const sel = useAppStore((s) => (ownId ? s.items[ownId] : undefined));
  const hidden = !!sel && ((hideDone && hiddenAsDone(sel)) || hiddenColumnIds.includes(sel.columnId));
  // r14-gf15 (requirement 4): a selection in a week outside the board's rows (a jump to an older element from the calendar, the
  // phone, a search) widens the window first; the reveal follows once its row is laid out
  const outside = useAppStore((s) => !!sel && (compareWeeks(sel.week, s.loadedFrom) < 0 || compareWeeks(sel.week, s.loadedTo) > 0));
  const key = sel ? `${sel.id}|${sel.week}|${sel.columnId}` : '';
  const lastKey = useRef('');
  const lastJump = useRef(jump);
  useEffect(() => {
    if (!active) return;
    // no selection while shown, or a jump to an item („Zur Aufgabe“, goToItem): the next selection is new, even the same item
    if (!sel || jump !== lastJump.current) lastKey.current = '';
    lastJump.current = jump;
    if (!sel || !hasLayout) return;
    if (hidden) {
      onDeselect();
      return;
    }
    if (outside) {
      useAppStore.getState().reachBoardWeek(sel.week);
      return;
    }
    if (key === lastKey.current) return; // back from another view with the same selection: the board stays as left
    lastKey.current = key;
    onReveal(sel.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on a new selection, a new place, visibility, a jump or a wider window
  }, [key, hidden, active, hasLayout, jump, outside]);
  // r12s/p11: a new board width – the details opening beside the board for this selection, the window – can push the selection
  // out sideways under the KW pane or beyond the edge: back into view, sideways only (the vertical reveal belongs to the
  // selection itself, a user who scrolled away up or down stays there)
  useEffect(() => {
    if (!active || !sel || !hasLayout || hidden) return;
    onReveal(sel.id, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only for a new width
  }, [widthKey]);
  // r13-ts1 (TS1-E3a): the board's own selection after its reveal above – the details closed (none): the room beside the overlay goes
  const ownNow = sel?.id;
  useEffect(() => {
    onOwn(ownNow);
  }, [ownNow, onOwn]);
  return null;
}

/** Items je Woche und Spalte, sortiert nach sortKey. */
export function groupItems(items: Record<Id, Item>, hideDone: boolean): Map<IsoWeek, Map<Id, Item[]>> {
  const map = new Map<IsoWeek, Map<Id, Item[]>>();
  for (const it of Object.values(items)) {
    if (hideDone && hiddenAsDone(it)) continue;
    let byCol = map.get(it.week);
    if (!byCol) {
      byCol = new Map();
      map.set(it.week, byCol);
    }
    let list = byCol.get(it.columnId);
    if (!list) {
      list = [];
      byCol.set(it.columnId, list);
    }
    list.push(it);
  }
  // Tiebreak über die Id: gleiche sortKeys dürfen die Reihenfolge nicht zwischen Renders springen lassen
  for (const byCol of map.values()) for (const list of byCol.values()) list.sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return map;
}

/**
 * r13-u8 (U8 requirement 7): „Done“ of a project cell in a past week is folded – its done tasks are taken out of the cells the
 * layout lays out and counted per week and column („✓ Done · 5“ on the frame). Opened cells (`opened`, stageFoldKey) and „Erledigte
 * ausblenden“ fold nothing. `grouped` stays untouched: the weeks that fold get new maps, the others are shared.
 */
export function foldDone(
  grouped: Map<IsoWeek, Map<Id, Item[]>>,
  columns: readonly Pick<Column, 'id' | 'slots' | 'slotMode'>[],
  currentWeek: IsoWeek,
  opened: Readonly<Record<string, true>>,
  hideDone: boolean,
): { shown: Map<IsoWeek, Map<Id, Item[]>>; folds: Map<IsoWeek, Record<Id, number>> } {
  const projects = columns.filter((c) => isStageSource(c));
  const folds = new Map<IsoWeek, Record<Id, number>>();
  if (projects.length === 0 || hideDone) return { shown: grouped, folds };
  let shown = grouped;
  for (const [week, byCol] of grouped) {
    let copy: Map<Id, Item[]> | undefined;
    for (const c of projects) {
      const list = byCol.get(c.id);
      if (!list || !stageFolded(c, week, currentWeek, !!opened[stageFoldKey(week, c.id)], hideDone)) continue;
      const kept = list.filter((i) => !inFoldedDone(i));
      if (kept.length === list.length) continue;
      if (!copy) copy = new Map(byCol);
      copy.set(c.id, kept);
      const counts = folds.get(week) ?? {};
      counts[c.id] = list.length - kept.length;
      folds.set(week, counts);
    }
    if (copy) {
      if (shown === grouped) shown = new Map(grouped);
      shown.set(week, copy);
    }
  }
  return { shown, folds };
}

/** The same record while its entries are the same (a row's props stay equal, its memo holds). */
function sameRecord<T>(prev: Readonly<Record<Id, T>> | undefined, next: Readonly<Record<Id, T>>): boolean {
  if (!prev) return false;
  const a = Object.keys(prev);
  const b = Object.keys(next);
  return a.length === b.length && b.every((k) => prev[k] === next[k]);
}

/**
 * The board's selector of the items whose card has its meta line only through the paperclip (clipOnlyItems, P16B1-B1): computed
 * again only when the items with documents or the items change, and the same set while it holds the same ids.
 */
function clipOnlySelector(): (s: AppState) => ReadonlySet<Id> {
  let docItems: ReadonlySet<Id> | undefined;
  let items: AppState['items'] | undefined;
  let out: ReadonlySet<Id> | undefined;
  return (s) => {
    if (out === undefined || s.docItems !== docItems || s.items !== items) {
      docItems = s.docItems;
      items = s.items;
      out = clipOnlyItems(s.docItems, (id) => !!s.items[id]?.date, out);
    }
    return out;
  };
}

export function Board({ inspectorWidth, onSelect, onLaidOut }: BoardProps) {
  useRenderProbe('Board');
  const theme = useTheme();
  const density = useDensity();
  // `d` nur in reinem JS (Effekte, publishGeometry, onLayout); die Worklets fangen die einzelnen Werte (Kopfkommentar)
  const d = useDragShared();
  const { phase, geometry, scrollY, scrollX, viewportH, totalHeight } = d;
  const { pinnedRow, ghostItemId } = useDragJs();
  const items = useAppStore((s) => s.items);
  const itemsVersion = useAppStore((s) => s.itemsVersion);
  // r12c/p16b1: undated items with documents get their meta line from the paperclip alone (dated ones have it anyway) – a new set
  // only when such an item gains its first or loses its last document (P16B1-B1); any other link renders its card alone
  const selectClipOnly = useMemo(clipOnlySelector, []);
  const clipOnly = useAppStore(selectClipOnly);
  // nicht ausgeblendete Spalten – alle gezeigt (r12s/p11: das Board scrollt seitwärts, statt welche wegzulassen)
  const visibleColumns = useAppStore(useShallow(selectVisibleColumns));
  const timeRanges = useAppStore((s) => s.timeRanges);
  const settings = useAppStore((s) => s.settings);
  const currentWeek = useAppStore((s) => s.currentWeek);
  // r13-g21 (G21-E1): today – a „Heute“ column has its compartment in today's week only (a new day lays the board out anew)
  const today = useAppStore((s) => s.today);
  // r13-w2: the sections per series – a routine card's rows and its title's reserve (a check changes none of them, a rule does)
  const seriesSections = useAppStore((s) => s.seriesSections);
  // r13-u11: the labels – a card with its column's label has its meta line (shownLabelOf: the same rule as the card's view);
  // r13-g20: a new list only when a label comes, goes or changes its column (placesOfLabels) – a shade renders only its cards
  const labels = useAppStore((s) => placesOfLabels(s.labels));
  // r13-g32 (G32-E1, E3): the device's choice „Kurznotizen im Kasterl“ – on, a card with a note has the line below its title (a
  // fixed addition through `extra`) instead of the sign in its meta line; switching it is one new layout
  const noteLines = useCardNotesOn();
  // r13-g24 (G24-E1): the series with a note – a week item without its own shows theirs (sign or line); a new set only when one
  // comes or goes, never for its text
  const notedSeries = useAppStore(selectNotedSeries);
  const storeSelect = useAppStore((s) => s.select);
  const selectItem = onSelect ?? storeSelect;
  const applyAction = useAppStore((s) => s.applyAction);
  const liveWeeks = useWeekList();
  // r14-gl5 (requirement 9, GPV5): the weeks of a growth at the load edge come in a transition – the store's new window renders at
  // once with the weeks shown so far (`heldWeeks`, the same array: the layout's memo holds, the rows hold), the new layout with its 52
  // weeks more and the rows in view under their new tops render in a background render that yields to the frames (before: one
  // synchronous render, long task 164 ms at CPU ×4 after the window held its weeks, 466 ms before). The scroll keeps its place by
  // the delta of the kept row (keptRow). Only a growth (set where the board asked for it); every other change of the window – a jump,
  // a handed week, the current week – at once. (Not useDeferredValue: its value lagged behind a window the hidden board had taken at
  // a view switch, and a growth then showed those older weeks.)
  const [heldWeeks, setHeldWeeks] = useState<IsoWeek[] | null>(null);
  const weeks = heldWeeks ?? liveWeeks;
  /** The weeks of the last committed render – what a growth holds while its layout renders. */
  const committedWeeks = useRef(weeks);
  useLayoutEffect(() => {
    committedWeeks.current = weeks;
  }, [weeks]);
  // Erstes Rendern schon mit dem Fenstermaß (Schätzung: Fenster minus Inspector, Höhe minus Kopfzeile), damit das Board ab dem
  // ersten Frame Zeilen zeigt – onLayout liefert danach das genaue Maß. Vorher blieb es bis zum ersten onLayout leer.
  const win = useWindowDimensions();
  // r14-gl7 Nachbesserung (R14-GL7-B5): the width by the one rule (viewWidthBeside; the estimate without the safe sides, as before)
  const [viewport, setViewport] = useState(() => ({ width: viewWidthBeside(win.width, 0, 0, inspectorWidth), height: Math.max(0, win.height - TOPBAR_ESTIMATE(isTouchPointer())) }));
  /** The size last handed to setViewport (onLayout decides against it, no updater: see there). */
  const viewportSet = useRef(viewport);
  const [measureTick, setMeasureTick] = useState(0);
  // r13-k1: the title typed in a card of this board, counted with its draft's lines (null: every card by its saved title); it
  // changes only with the line count (nextDraftCount) – the subscription further down sets it
  const [draftCount, setDraftCount] = useState<DraftCount | null>(null);
  /** The width each card's title wraps at in the last layout: a draft's lines are counted at its card's width. */
  const titleWidths = useRef<ReadonlyMap<Id, number>>(new Map());
  // R13-SI1-B1: the card whose title is typed in its field on this board – the field shows the title without soft hyphens (SI-E3),
  // so the layout counts that card's title (and its draft) plain (titleLinesPlain); the board lays out anew (fieldTick) only when
  // the first input or the save changes that card's lines (r14-kt: until then the title is drawn over the field as at rest)
  const fieldIdRef = useRef<Id | undefined>(undefined);
  const [fieldTick, setFieldTick] = useState(0);
  /** Höhe des Boards (Schätzung, dann onLayout) für Rechnungen außerhalb des Renders. */
  const viewportHRef = useRef(viewport.height);
  /** Visible height of the scroll area below the column heads – the corner's "Aktuelle KW" rule reads it on the UI thread. */
  const scrollAreaH = useSharedValue(Math.max(0, viewport.height - COLUMN_HEADER_H));
  // r14-gl3 part E (DS-1): web – the room the compartments row takes below the heads in „Spalten bearbeiten“ (ColumnHeader writes
  // it); the rows begin that much lower in the window (the drag's container, the bar's lane, a document's drop)
  const headRoom = useSharedValue(0);
  // null = noch kein Fenster aus dem Scroll gemeldet: dann gilt der Start-Anker (aktuelle Woche), nie die ersten Zeilen.
  // r14-gl5 (requirement 9, GPV5): the window's first and last week, not their indices – the UI thread reports indices of the
  // geometry it read, and a layout with weeks added above (the growth at the load edge) gave the old indices to rows 52 weeks
  // earlier: its first render mounted those rows, the publish's span the right ones again (two mounts in one long task, 466 ms at
  // CPU ×4). As weeks the rows in view stay mounted through the growth.
  const [window, setWindow] = useState<[IsoWeek, IsoWeek] | null>(null);
  // r14-wo (N224 question 10, E5): the week a switch handed the board before it was mounted (its first visit) – the start
  // anchor puts it on top instead of the current week; undefined at the start of the app (the current week as before)
  const [startWeek] = useState(() => arrivalWeek('board'));
  // Fensterwechsel als Transition (React 19, unterbrechbares Rendern): eine neu ins Fenster kommende Wochenzeile kann ~70
  // Kasterl montieren – synchron war das beim Auto-Scroll ein Block von ≈ 75 ms (CPU ×4: 400–450 ms). Als Transition rendert
  // React in Häppchen und gibt dazwischen Frames frei; die Zeile liegt durch den Überhang (±1) vor dem Sichtbarwerden bereit.
  // r14-gl5: `count` is the number of rows of the geometry the indices came from – indices of another geometry than the published
  // layout's (a publish between the UI thread's read and this call) are dropped; the new geometry's own report follows.
  const setWindowDeferred = useCallback((w: [number, number], count: number) => {
    const rows = publishedLayout.current?.rows;
    const weeks = rows && rows.length === count ? windowWeeks(rows, w) : null;
    // the same weeks under new indices (the growth): no render
    if (weeks) startTransition(() => setWindow((prev) => (prev && prev[0] === weeks[0] && prev[1] === weeks[1] ? prev : weeks)));
  }, []);

  // deferred (React 19, interruptible): showing the done items again mounts dozens of cards – synchronously one long task of
  // 120–140 ms at CPU ×1 (r12s/p07); the top bar's toggle shows its new state at once, the board follows in slices
  const hideDone = useDeferredValue(settings.hideDone);
  const allGrouped = useMemo(() => groupItems(items, hideDone), [items, hideDone, itemsVersion]);
  // r13-u8 (U8 requirement 7): „Done“ of past project cells folded – its done tasks are not laid out, the frame counts them
  const foldOpened = useStageFolds((s) => s.opened);
  const folding = useMemo(() => foldDone(allGrouped, visibleColumns, currentWeek, foldOpened, hideDone), [allGrouped, visibleColumns, currentWeek, foldOpened, hideDone]);
  const grouped = folding.shown;
  const folds = folding.folds;
  // r13-u8 (U8 requirement 6): „2 offen aus KW 43 · holen“ per project column of the current week (the same object while it says
  // the same – the current row's memo holds)
  // R14-GF15-B4: counted from the board's fixed first week, not the loaded window (a jump to an old item widens that)
  const carryRef = useRef<Readonly<Record<Id, string>> | undefined>(undefined);
  const carries = useMemo(() => {
    const next = carryLabels(items, visibleColumns, currentWeek);
    if (next && sameRecord(carryRef.current, next)) return carryRef.current;
    carryRef.current = next;
    return next;
  }, [items, visibleColumns, currentWeek]);
  // r13-u8: a selection inside a folded „Done“ opens it; R13-U8-B6: so does the chosen card moving into one (stageView)
  useFoldFollowsSelection();
  // the pointer: touch (natively and the mobile web) or the mouse – the title width is the card's in every mode (r14-ks: no grip)
  const dragMode = useMemo(() => detectDragMode(), []);
  const touch = dragMode !== 'mouse';

  // Das Board misst nur seine eigene Breite (ohne den in-flow Inspector). r14-gl7 (KP-7): the columns' width comes from that width
  // itself (computeColumnWidth); the layout's input describes the scene – the window less the safe sides and the panel (windowWidth).
  // Web: Breite aus Fenster minus Leiste (Zielmaß) statt aus der Messung – die Detail-Leiste wächst per Übergang, gemessen
  // käme jede Zwischenbreite als eigenes Relayout. So rechnet das Board einmal, die Kasterl federn, Lanes und Köpfe gleiten.
  // r14-gl1 (G-E7, N367): the same rule in the app – the
  // window less the safe sides (ViewShell pads the body by them) and the panel (core/layout/viewWidth). Before, natively the width
  // came from onLayout one pass after the panel: the first layout ran with the old width in a box narrower by the panel (1564 − 384
  // at the iPad across), the panel covered the right columns until the second. onLayout is a check now: a width more than 1 px off
  // the rule for this very rule (split view, Stage Manager) counts – in the development build with a warning (GL5 hands it to the
  // device log, G-E13).
  const safe = useContext(SafeAreaInsetsContext);
  const ruleWidth = viewWidthBeside(win.width, safe?.left ?? 0, safe?.right ?? 0, inspectorWidth);
  const [measuredWidth, setMeasuredWidth] = useState<{ rule: number; width: number } | null>(null);
  /** The measured width last handed to setMeasuredWidth (onLayout decides against it, no updater). */
  const measuredWidthRef = useRef(measuredWidth);
  /** The committed rule for onLayout (it decides against the rule its box was laid out for; the layout comes after the commit). */
  const ruleWidthRef = useRef(ruleWidth);
  useLayoutEffect(() => {
    ruleWidthRef.current = ruleWidth;
  }, [ruleWidth]);
  const targetWidth = viewWidthOf(ruleWidth, measuredWidth);
  // Web: deferred (React 19) – the hull glides first, the board's relayout renders afterwards, interruptibly (synchronously it
  // blocked the transition's frames: a head jumped 148 → 481 px in one frame); r14-gl1 (G-E8, Weg b): the hull takes its width in the
  // first frame, index.tsx hands the board the new width once the hull stands (useValueAfterGlide) – the board runs under the hull
  // until then. Natively the board lays out in the same commit as the panel (G-E7: one layout with the end width, no frame with the
  // panel over the columns). Überholt durch 1.1-WN-GP1/GP2 (N370, N367): index.tsx hands the width on at once as a transition
  // (useValueAsTransition) – the columns end their glide with the hull's (opening, closing) or start with it (a new stage).
  const deferredTarget = useDeferredValue(targetWidth);
  const deferredInspectorWeb = useDeferredValue(inspectorWidth);
  const boardWidth = Platform.OS === 'web' ? deferredTarget : targetWidth;
  const deferredInspector = Platform.OS === 'web' ? deferredInspectorWeb : inspectorWidth;
  const windowWidth = boardWidth + deferredInspector;

  // Kein horizontaler Überlauf (Runde 11 D8): unter 1024 px schmale KW-Spalte und Ränder, am Touch Spalten ab 150 px; passen
  // nicht alle, zeigt das Board die ersten, die passen – die übrigen meldet es der Kopfzeile („n Spalten ausgeblendet“).
  // – überholt durch r12s/p11 (Leitung 2026-10-20, Entscheidung 4 (a)): siehe unten.
  // r12s/p12 (req. 7, V024): the edit mode keeps no reserve at the right edge any more – it narrowed every column at the touch
  // (28 px at 1024) when entering and widened them when leaving; „+ am Ende“ now lies over the margin and the last head's edge.
  // r12s/p11: overturned on every platform (decision 4 (a)) – every column is shown and the board scrolls sideways; overflowing
  // columns share the visible width as whole columns, never under the least width (overflowColumnWidth, decision 4 (c), P11-B10)
  // r14-sl1 (E19): the measures by the board's own width – beside the panel at 1180 px (796) the narrow KW column and margins
  const metrics = useMemo(() => boardMetricsFor(boardWidth, touch), [boardWidth, touch]);
  const columns = visibleColumns;
  // r12s/p11 (P11-B7): scroll bars the browser draws inside the scroll area (classic bars on Windows, 15 px each; overlay bars,
  // headless and natively 0) – the client box is the drag's viewport and the end of the sideways reveal and of the right edge's
  // shadow, and the overflowing columns fill the width beside the bar (P11-B10)
  const [bars, setBars] = useState({ right: 0, bottom: 0 });
  /** The shown columns in their order – the commit of a dragged column's new order is recognised by it (r12s/p12). */
  const columnsKey = columns.map((c) => c.id).join(',');
  /** Column motion of the edit mode (r12s/p12): one shift and one lift value per column id, stable for the board's life. */
  const [motion] = useState<ColumnMotion>(createColumnMotion);
  /** The shown columns of the last publish and the offsets of a pure reorder in the current commit (r12s/p12). */
  const shownColumns = useRef<ShownColumns | null>(null);
  const reorderGlide = useRef<Record<Id, number> | null>(null);
  /** A dropped column waits for the commit of its new order (`key` = the shown ids it produces). */
  const pendingReorder = useRef<{ key: string; timer: ReturnType<typeof setTimeout> | null } | null>(null);
  /** Web: the board's root element – carries `data-colfreeze` for the commit of a new column order. */
  const rootRef = useRef<View>(null);
  const cellFooter = touch ? CELL_FOOTER_ADD_TOUCH : CELL_FOOTER_ADD;
  const barRight = bars.right;
  // r13-kh1 (KH1-E2): the rest height of a large layout – the density „kompakt“ with the mouse in a window from 1024 px; 0 elsewhere
  const restH = restHeight({ density, finePointer: !touch, windowWidth });

  const layout = useMemo(() => {
    if (boardWidth === 0) return null;
    // r14-gl7 (KP-7): the view's width itself (before: the window rebuilt from it, and the panel taken off once more)
    const { columnWidth: colW } = computeColumnWidth(boardWidth, columns.length, settings.stdColumnWidth, metrics, barRight);
    // r12s/p13: least height of each frame – an empty one as tall as „+ Element“ (at the touch 38 px), more when its name needs it
    const slotMinHeights: Record<Id, number[]> = {};
    for (const c of columns) {
      const slots = slotsOf(c);
      if (slots.length === 0) continue;
      const base = touch ? SLOT_MIN_H_TOUCH : SLOT_MIN_H;
      // r13-u7: the name as the frame shows it – in „Wochentage“ the widest with a date („Mi 00.“), the same in every week; r13-g21:
      // „Heute“ – R13-G21-B1: the name of today as shown („Heute · Mo 30.“ is wider than „Mi 00.“) in its semibold box
      // (slotNameBoxWidth), so it never stands out of a frame with one card; the layout follows `today` anyway
      const mode = slotModeOf(c);
      slotMinHeights[c.id] = slots.map((s) =>
        Math.max(base, (mode === 'today' ? slotNameBoxWidth(todayFrameLabel(today), true) : labelWidth(slotFrameLabel(s, mode), SLOT_LABEL_FONT)) + 2 * SLOT_LABEL_PAD),
      );
    }
    const widths = new Map<Id, number>();
    // r13-kh1 (KH1-E1): the title lines of each routine card without points – the lines `Repeat` touches keep its reserve
    const routineLines = new Map<Id, number>();
    // r13-gk1 (N187 R9): every card's title lines – the card whose title is open in its field takes exactly this height
    const cardLines = new Map<Id, number>();
    const weeksInput = weeks.map((week) => {
      const byCol = grouped.get(week);
      const cells: Record<Id, CardMeasure[]> = {};
      const sections: Record<Id, number[]> = {};
      // r13-g21 (G21-E1): a „Heute“ column has its compartment only in the cell of today's week – every other cell is plain
      const plain: Record<Id, boolean> = {};
      for (const c of columns) {
        const list = byCol?.get(c.id) ?? [];
        // the cell's source: the column with `today` (one object per column and day), in another week a cell without compartments
        const source = c.slotMode === 'today' ? cellSourceOf(columns, c.id, week, today) : c;
        const slots = slotListOf(source);
        if (slots.length === 0 && slotMinHeights[c.id] !== undefined) plain[c.id] = true;
        // a column with compartments: the cards section by section (frames in order, then without one)
        const split = slots.length > 0 ? cellSections(list, source) : { ordered: list, counts: [list.length] };
        if (slots.length > 0) sections[c.id] = split.counts;
        const measures: CardMeasure[] = [];
        let k = 0;
        for (let s = 0; s < split.counts.length; s++) {
          const count = split.counts[s];
          // slot and title width exactly as the layout and the card take them (no second formula, core:K08); „Allgemein“ (the
          // last section) over the whole width like a plain cell, r12fs/fs2
          const inFrame = slots.length > 0 && s < split.counts.length - 1;
          for (let i = 0; i < count; i++, k++) {
            const it = split.ordered[k];
            // r13-w2: a routine's week item – the rows below its title and the signs' reserve (routineCard.ts, as the card reads it)
            const shape = it.recurrenceId ? routineShapeOf(seriesSections.get(it.recurrenceId), week, currentWeek) : undefined;
            // r14-na (R14-L1): the width the card draws its title in, from the layout's own function (boardTitleWidth)
            const width = boardTitleWidth(colW, inFrame, count, settings.maxSubColumns, shape);
            widths.set(it.id, width);
            // r13-k1: the card whose title is typed here grows with its draft (the same wrap as at rest after the save)
            const drafted = draftCount !== null && draftCount.id === it.id;
            const title = drafted ? draftCount.title : it.title;
            // R13-SI1-B1: in its field the title wraps plain (no soft hyphens) – counted so, the field has exactly its lines
            const inField = drafted || it.id === fieldIdRef.current;
            // the meta line by the one rule (core/layout/metaLine, r13-g31): a card without points carries flame and goal in it
            // (R13-W2-B6), a note its sign; clipOnly holds every undated item with documents (a dated one has the line anyway).
            // r13-g32 (G32-E2, E3): with the note's line shown the sign goes – the line adds its fixed height to `extra`
            const note = cardNoteFace(showsNote(it, notedSeries), noteLines);
            const hasMeta = hasMetaLine({ dated: !!it.date, docs: clipOnly.has(it.id), routine: routineMetaLine(shape), label: shownLabelOf(labels, it) !== undefined, note: note.sign, duration: estimateShown(it) !== undefined });
            const extra = (shape ? routineExtraHeight(shape.rows, density) : 0) + cardNoteExtra(note.line, density);
            const m: CardMeasure = { id: it.id, titleLines: inField ? titleLinesPlain(title, width) : titleLinesFor(title, width), hasMeta, extra };
            measures.push(m);
            cardLines.set(it.id, m.titleLines);
            if (shape && !shape.points) routineLines.set(it.id, m.titleLines);
          }
        }
        cells[c.id] = measures;
      }
      // r13-u8: the room of the „holen“ line above a project's stages in the current week
      const leads: Record<Id, number> = {};
      if (week === currentWeek && carries) for (const id of Object.keys(carries)) leads[id] = touch ? CARRY_LINE_H_TOUCH : CARRY_LINE_H;
      // r13-u9: a folded „Done“ is a narrow row like an empty frame (VORGABE r13-u9a §1) – at the touch its button's 44-px target
      const folded: Record<Id, number> = {};
      const foldCounts = folds.get(week);
      if (foldCounts) for (const id of Object.keys(foldCounts)) if (foldCounts[id] > 0) folded[id] = foldHeight(touch);
      return { week, cells, sections, leads, folded, plain };
    });
    // r13-si1: the cards draw their titles at these widths (shownTitles.ts; announced with the geometry in publishGeometry)
    setBoardTitleWidths(widths);
    // r14-gl5 (requirement 5, KP-5 a): the device log counts the layouts of a flow here – the one place a layout is computed
    countWork('layout');
    const result = computeBoardLayout({
      viewportWidth: windowWidth,
      viewportHeight: viewport.height,
      inspectorWidth: deferredInspector,
      density,
      settings: { stdColumnWidth: settings.stdColumnWidth, maxSubColumns: settings.maxSubColumns },
      columns,
      weeks: weeksInput,
      slotMinHeights,
      cellFooter,
      metrics,
      scrollBarRight: barRight,
      restHeight: restH,
      // r14-gl5 (requirement 8, GPV6): rows outside the current ISO year name their year (the KW cell's line counts)
      today: currentWeek,
    });
    // r13-kh1 (KH1-E1, KH1-E3; R13-F1S-B1): the routine cards' lines and the rest height, published with the geometry like the
    // widths – a card renders only when what it draws changes (shownTitles.ts)
    setBoardCardFaces(routineLines, restH > 0);
    // R13-AB-B1: the field's lines and the draft's widths only with this layout's commit (the layout effect below)
    editFacesOf.set(result, { widths, lines: cardLines });
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewport.height, boardWidth, columns, grouped, folds, weeks, density, settings.stdColumnWidth, settings.maxSubColumns, deferredInspector, measureTick, touch, metrics, cellFooter, barRight, clipOnly, seriesSections, labels, currentWeek, today, carries, draftCount, fieldTick, noteLines, notedSeries, restH]);
  // R13-AB-B1: the committed layout's title widths (the draft's count, linesDiffer) and title lines (the open field's height) – before
  // the publish of the same commit, so the field takes its lines in the frame the card takes its height
  useLayoutEffect(() => {
    const faces = layout ? editFacesOf.get(layout) : undefined;
    if (!faces) return;
    titleWidths.current = faces.widths;
    setBoardFieldLines(faces.lines);
  }, [layout]);
  // r13-g23 (G23-E1): the columns' left edges as the same array while they stay – every layout computes a new one, and the rows'
  // memo compares it (a new day, a card checked off: only the rows whose cards changed render, sameRowShape)
  const cellXRef = useRef<number[] | undefined>(undefined);
  const rowCellX = useMemo(() => {
    const next = layout?.cellX;
    const prev = cellXRef.current;
    if (next && prev && next.length === prev.length && next.every((x, i) => x === prev[i])) return prev;
    cellXRef.current = next;
    return next;
  }, [layout]);
  const kwColumnWidth = layout?.kwColumnWidth ?? 0;
  // r13-g11 (G11-E2): what the two buttons of every cell's field show – one answer for all of them (they share the column width),
  // the texts measured in the loaded font and once more when it arrives late (measureTick); a primitive, so the rows' memo holds
  const addColumnWidth = layout?.columnWidth ?? 0;
  const addFaces = useMemo(
    () => addFieldFaces(addColumnWidth - 2 * CELL_PADDING, addTextWidths()),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- measureTick: the font arrived, the texts measure anew
    [addColumnWidth, measureTick],
  );
  /**
   * r13-ts1 (TS1-E3a, web): room after the last column while the details the first character opened stand as an overlay at the right
   * edge of a board that scrolls sideways – as much as the new card needs to lie whole beside the overlay (revealRoom). It stays
   * while the details are open (a reveal never takes it back under a pointer) and goes when they close (onOwnSelection).
   */
  const [overlayRoom, setOverlayRoom] = useState(0);
  const overlayRoomRef = useRef(0);
  useLayoutEffect(() => {
    if (overlayRoomRef.current === overlayRoom) return;
    overlayRoomRef.current = overlayRoom;
    // the drag's side as publishGeometry gives it, now with (or without) the room – never during a drag (its layout is held back)
    if (layout && d.phase.value === PHASE_IDLE) d.sideScroll.value = withEndRoom(sideScrollOf(layout.contentWidth, boardWidth, layout.kwColumnWidth), overlayRoom);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only for a new room; d is stable, layout and width are read as they stand
  }, [overlayRoom]);
  /** Sideways scroll of this layout (r12s/p11): the content is wider than the board; null = everything fits. */
  const contentWidth = layout?.contentWidth ?? 0;
  const layoutSide = useMemo(() => withEndRoom(sideScrollOf(contentWidth, boardWidth, kwColumnWidth), overlayRoom), [contentWidth, boardWidth, kwColumnWidth, overlayRoom]);
  /** Width of the scroll area's client box: where the content's visible part ends on the right. */
  const viewW = Math.max(0, boardWidth - bars.right);
  // P11-B6 (Sammel-Nachbesserung Los B): a layout that ends the sideways overflow or shortens it while the board stands beyond the
  // new end (the details closed after scrolling to the right) keeps showing the last sideways content – frozen KW pane, width –
  // and eases the offset to the new end with the glide's duration and curve (core needsScrollBack, scrollBackAt); before, the
  // browser clamped the offset in that commit and the content jumped 54 px against the lanes' glide. Web only (sticky panes).
  const shownSide = useRef<SideScroll | null>(null);
  /** The board's scroll node (web), kept by a layout effect: the render reads its offset there, never a SharedValue (Reanimated). */
  const scrollNode = useRef<HTMLElement | null>(null);
  const [scrollBack, setScrollBack] = useState<{ side: SideScroll; from: number; to: number; forSide: SideScroll | null; start: number } | null>(null);
  const layoutMax = layoutSide ? Math.max(0, layoutSide.contentWidth - viewW) : 0;
  const holding = scrollBack !== null && scrollBack.forSide === layoutSide;
  // the offset the screen shows now – the DOM before this commit (read only where a sideways scroll was shown)
  const backStarts = STICKY && WEB_TRANSITION_MS > 0 && !holding && shownSide.current !== null && needsScrollBack(scrollNode.current?.scrollLeft ?? 0, layoutMax, true);
  const side = holding ? scrollBack.side : backStarts ? shownSide.current : layoutSide;
  const frozen = side !== null;
  const frozenLeft = side?.frozenLeft ?? 0;
  useEffect(() => ensureScrollMarginRule(frozenLeft), [frozenLeft]);
  useLayoutEffect(() => {
    const last = shownSide.current;
    shownSide.current = side;
    // before the paint: the commit that would clamp shows the last sideways content, the scroll-back starts
    // timed from this commit, where the lanes' CSS glide starts: the offset moves in the same frames, never a frame behind
    if (backStarts && last) setScrollBack({ side: last, from: scrollX.value, to: layoutMax, forSide: layoutSide, start: performance.now() });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- scrollX is a SharedValue (its value is read at this commit)
  }, [side, backStarts, layoutMax, layoutSide]);
  const layoutSideNow = useRef(layoutSide);
  useLayoutEffect(() => {
    layoutSideNow.current = layoutSide;
  }, [layoutSide]);
  useLayoutEffect(() => {
    if (!STICKY) return;
    scrollNode.current = (controller.scrollRef.current as unknown as { getScrollableNode?: () => HTMLElement | null } | null)?.getScrollableNode?.() ?? null;
  });
  // r12c/p16b2 (Paket 16b Anf. 3): the drop surface of a dragged document chip while the board's scene is shown – a snapshot at
  // the lift (the rows' viewport on screen, the cards per row, the sideways scroll, the offsets) and the scroll while the drag
  // runs. Read from refs at the lift: nothing here renders the board (web only, where the chip drag runs).
  const docSurface = useRef<{ layout: BoardLayout | null; side: SideScroll | null }>({ layout: null, side: null });
  useLayoutEffect(() => {
    docSurface.current = { layout, side };
  });
  const docSnapshot = useCallback((): DocDropSnapshot | null => {
    const node = scrollNode.current;
    const { layout: shown, side: sideNow } = docSurface.current;
    if (!node || !shown) return null;
    const r = node.getBoundingClientRect();
    // the rows begin below the head strip inside the scroll area (and below the compartments row's room in the mode, r14-gl3); the
    // client box ends at the scroll bars (P11-B7)
    const inset = SCROLL_INSET_TOP + headRoom.value;
    const view = { x: r.left + node.clientLeft, y: r.top + node.clientTop + inset, w: node.clientWidth, h: Math.max(0, node.clientHeight - inset) };
    return {
      board: { view, rows: cardRows(shown), side: sideNow },
      scrolls: [{ x: node.scrollLeft, y: node.scrollTop }],
      subscribeScroll: (onScroll) => listenScroll(node, (x, y) => onScroll(0, x, y)),
      // edge scrolling while a chip is dragged (P16B2-B2): the band of a card drag, at the frozen pane and the edges
      edge: {
        view,
        frozenLeft: sideNow ? sideNow.frozenLeft : 0,
        scrollBy: (dx, dy) => {
          node.scrollLeft += dx;
          node.scrollTop += dy;
        },
      },
    };
  }, [headRoom]);
  useLayoutEffect(() => {
    if (!scrollBack) return;
    const node = (controller.scrollRef.current as unknown as { getScrollableNode?: () => HTMLElement | null } | null)?.getScrollableNode?.();
    if (!node) return;
    let raf = 0;
    // 1.1-WN-GP1 (N370): after a new board width the columns' glides are held to the frame after the commit's long one – the
    // offset starts with them, in their time (heldGlideStart); else timed from this commit as before
    let t0: number | null = null;
    let ms = WEB_TRANSITION_MS;
    const step = (now: number) => {
      // a newer layout came meanwhile: it takes over from where the offset stands
      if (layoutSideNow.current !== scrollBack.forSide) {
        setScrollBack(null);
        return;
      }
      if (t0 === null) {
        const joined = heldGlideStart(now);
        if (joined === null) {
          raf = requestAnimationFrame(step);
          return;
        }
        t0 = joined.held ? joined.at : scrollBack.start;
        ms = joined.ms;
      }
      node.scrollLeft = scrollBackAt(scrollBack.from, scrollBack.to, now - t0, ms);
      if (now - t0 >= ms) {
        setScrollBack(null);
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the controller's scroll ref is stable
  }, [scrollBack]);
  const sideViewW = useRef(viewW);
  /** This render's sideways scroll for the reveal (the published geometry may follow a frame later). */
  const sideRef = useRef(side);
  useLayoutEffect(() => {
    sideViewW.current = viewW;
    sideRef.current = side;
  }, [viewW, side]);

  // Geometrie → SharedValues. Während eines Drags wird das Layout zurückgehalten und nach dem Drag nachgezogen
  // (sonst passen Hit-Rechtecke und gerenderte Zeilen nach einem Cancel nicht mehr zusammen). Nachgezogen wird nur nach
  // einem echten Drag (isDragFinished): jeder Klick oder Tipp auf ein Kasterl läuft idle → pressing → idle und löste sonst
  // jedes Mal ein volles publishGeometry aus.
  const [flushTick, setFlushTick] = useState(0);
  // Start-Anker (Plan §6.1 R9): aktuelle Woche oben — nach jedem neuen Layout erneut, solange der Nutzer nicht selbst
  // gescrollt hat (nativ ändern sich Zeilenhöhen nach der Textmessung). Nutzer-Scroll = scrollY weicht vom gesetzten Ziel ab.
  const userScrolled = useSharedValue(0);
  /** Nächste Veröffentlichung ohne Feder (Nachmessung der Titel, Schrift fertig geladen). */
  const snapNext = useRef(false);
  // r13-k1: the draft of a title typed in a card of this board (useTitleSession, the details' mirror) – a new count only when its
  // lines change; that layout is published without springs (the field must have its room in the same frame, the cards below make
  // room at once, as text in an editor does). r14-gl4 (G-E9 requirement 6): whichever place writes it – the card's field, the
  // details, the calendar, the pinboard – the card shows the session's draft and is laid out with its lines (an item not on this
  // board has no width: nothing counts).
  const boardScene = useContext(ViewKeyContext);
  const draftRef = useRef<DraftCount | null>(null);
  useEffect(() => {
    const update = () => {
      const draft = useTitleSession.getState();
      const id = draft.id;
      const saved = id === undefined ? undefined : useAppStore.getState().items[id]?.title;
      // R13-SI1-B1: the draft stands in the field – its lines and the saved title's counted plain, as the field wraps them
      const next = nextDraftCount(draftRef.current, { id, text: draft.text, saved, width: id === undefined ? undefined : titleWidths.current.get(id) }, titleLinesPlain);
      if (next === draftRef.current) return;
      draftRef.current = next;
      snapNext.current = true;
      setDraftCount(next);
    };
    return useTitleSession.subscribe(update);
  }, []);
  // R13-SI1-B1: a title typed on this board stands in its plain field (InlineTitle sets the draft with the first input and clears it
  // at the save) – the card is counted plain from the first input on; only a title whose plain lines differ from its hyphenated ones
  // (a word that does not fit a line alone) lays the board out anew, without springs (the field has its room in the same frame, as
  // for a draft's new line). r14-kt (KE2): an open title nothing was typed in is drawn as at rest – no new layout, no jump.
  // r14-gl4: a draft typed at another place is drawn plain in the card the same way (Card: the session's draft)
  useEffect(() => {
    const linesDiffer = (id: Id | undefined): boolean => {
      if (id === undefined) return false;
      const width = titleWidths.current.get(id);
      const own = draftRef.current;
      const title = own !== null && own.id === id ? own.title : useAppStore.getState().items[id]?.title;
      return width !== undefined && title !== undefined && titleLinesPlain(title, width) !== titleLinesFor(title, width);
    };
    const update = () => {
      const id = useTitleSession.getState().id;
      const prev = fieldIdRef.current;
      if (id === prev) return;
      fieldIdRef.current = id;
      if (!linesDiffer(prev) && !linesDiffer(id)) return;
      snapNext.current = true;
      setFieldTick((t) => t + 1);
    };
    update();
    return useTitleSession.subscribe(update);
  }, []);
  useAnimatedReaction(
    () => phase.value,
    (p, prev) => {
      if (isDragFinished(p, prev)) scheduleOnRN(setFlushTick, Date.now());
    },
    [],
  );
  // Lese-Anker bei jedem neuen Layout nach der Startphase (Detail-Leiste auf/zu, Fensterbreite, Dichte, Erledigte ausblenden):
  // die oberste sichtbare Woche bleibt an derselben Stelle – gleicher Anteil in derselben Zeile. Vorher blieb die Scroll-Lage in
  // Pixeln stehen, die Zeilen darüber wurden höher bzw. niedriger, und der Inhalt sprang (gemessen beim Öffnen der Leiste: eine
  // ganze Woche). Runde 11: ist ein ausgewähltes Kasterl im Bild, ist ES der Anker – es bleibt beim Öffnen der Leiste an seiner
  // Stelle auf dem Schirm (der Blick liegt dort), alles andere ordnet sich darum (Befund desk-auswahl-nicht-im-bild).
  // r12s/p07: worked out together with the publish of the same layout, so the rows learn the scroll correction (scrollCorr) in
  // the same step and spring in screen space; the scroll is set right after the publish, both land in the same frame. Only for
  // a new layout while idle and after the start phase – a held-back layout published after a drag (flushTick) keeps the scroll.
  // A layout effect, before the paint: an interruptible commit (deferred width or „Erledigte ausblenden“) is painted before its
  // passive effects run – the start anchor below had already set the scroll, the rows still stood at their old places, and one
  // frame showed the board shifted by the whole change (measured: 838 px for one frame).
  // r12s/p07 (Prüfung 1, P07-B1/B7): the filter state of the last published geometry. The publish learns from it why the
  // layout changed: a toggle of „Erledigte ausblenden“ anchors on the current week.
  const publishedHideDone = useRef(hideDone);
  /**
   * r13-g23 (G23-E1): the day of the last published geometry. A new day reorders „Heute“ like any reordering – it glides (rows,
   * cards, the reading anchor holds), also before the user's first input, where a load still stands at once.
   */
  const publishedDay = useRef(today);
  // r12s/p07n (Prüfung 2, P07-B9/B11): cards that appear in a board already showing their neighbours – the done items shown
  // again, a card back by „Rückgängig“ (check-off with the filter on, delete, delete by drag) – stand at their places from the
  // first frame but stay invisible; the neighbours, rows and „+ Element“ strips glide out of the way (reflow spring), and the
  // new cards fade in once nothing can lie on them any more (core/layout/reveal). Before, the reveal snapped everything in one
  // frame (154 px) and a single returning card lay on its neighbour (32 px over 8 frames). One fade value per publish for all of
  // them (on the web every animation runs its own frame loop – Paket 7: a fade per card cost a frame). A fresh card („+ Element“,
  // its title opens at once) shows at once. Refs are written in the effects only; the render reads them.
  /** The layout whose geometry rows and cards show (the last publish): appearing cards are worked out against it. */
  const publishedLayout = useRef<BoardLayout | null>(null);
  /** The card lifted by the keyboard until the passive effect after the lift's end (the keyboard-lift scroll below keeps it). */
  const lastLiftId = useRef<Id | undefined>(undefined);
  // r14-ws (N266, E36): the chosen card's week step – its week changed while the board shows it and nothing drags it (‹ › in
  // the details, the sheet „Verschieben nach“, Strg+Umschalt+Pfeil, the menu, „Rückgängig“ in the board). The card glides from where
  // it is drawn into its new cell, its neighbours and the rows make room in the same curve and time, and the board scrolls only
  // where the new place would leave the view, just so far that the card stands at the edge (core/layout/weekStep). Before, the
  // reading anchor kept the chosen card on its screen spot: each step scrolled the board by a whole week while every row slid that
  // far in screen space (Nachweis r14-ws). Other ways – a selection from another view, a jump, a drop, the keyboard lift, a new
  // card – stay with the reading anchor and revealItem.
  /** The board is the shown view (SelectionKeeper reports it before this board's layout effect of the same commit). */
  const sceneShown = useRef(false);
  const onSceneShown = useCallback((shown: boolean) => {
    sceneShown.current = shown;
  }, []);
  /** The week step of the chosen card from the shown layout `prev` to `next`, with where it mounts in its new row; else undefined. */
  const weekStepNow = (prev: BoardLayout | null, next: BoardLayout | null): ChosenWeekStep | undefined => {
    if (!prev || !next || prev === next || !sceneShown.current) return undefined;
    const id = useAppStore.getState().selectedItemId;
    // not the card of a drag in flight (the React state of the ghost: it lands where the ghost lands), not the keyboard-lifted one
    // (it shows its lift while it steps), not a fresh card (its title opens at once)
    if (!id || id === ghostItemId || id === (useAppStore.getState().keyboardLift?.itemId ?? lastLiftId.current) || id === useTitleEdit.getState().freshId) return undefined;
    const step = weekStepOf(prev, next, id);
    if (!step) return undefined;
    // where it is drawn now, relative to its new row's drawn top (that row's top in the shown layout, or its new top when it mounts
    // now) – the card's first frame in the new row. In the middle of a step before: on its way (stepDrawn); a new mount shows its
    // first frame with these start values (its style takes the board's values only from its next frame)
    const drawn = stepDrawn(id, step.from.week) ?? { x: step.from.left, y: step.from.top, w: step.from.width, h: step.from.height };
    return { ...step, id, prev, drawn, start: { id, x: drawn.x, y: drawn.y - rowDrawnTop(prev, next, step.to.week), w: drawn.w, h: drawn.h } };
  };
  /** The rows mounted by the last commit (`visible`): a row mounting now stands at its new top from its first frame. */
  const mountedRows = useRef<ReadonlySet<IsoWeek>>(new Set());
  /**
   * Where the row of `week` is drawn now: a mounted one at its top in the shown layout `prev`, still on its way there when the step
   * before moved it (the same curve as the card); one that mounts now at its top in `next`.
   */
  const rowDrawnTop = (prev: BoardLayout, next: BoardLayout, week: IsoWeek): number => {
    const now = next.rows.find((r) => r.week === week)?.top ?? 0;
    const shown = prev.rows.find((r) => r.week === week)?.top;
    if (shown === undefined || !mountedRows.current.has(week)) return now;
    const g = stepTrack.current;
    const before = g && g.after === prev ? g.before.rows.find((r) => r.week === week)?.top : undefined;
    if (before === undefined || reducedMotion) return shown;
    return shown + (before - shown) * (1 - weekStepEase((performance.now() - g!.t0) / WEEK_STEP_MS));
  };
  /**
   * The chosen card's week step under way (content coordinates: x as in its row, y from the board's top) and when it began – its
   * drawn place at any moment from the step's curve, without reading the UI thread (a render must not read SharedValues).
   */
  const stepTrack = useRef<{ id: Id; week: IsoWeek; from: RowBox; to: RowBox; t0: number; before: BoardLayout; after: BoardLayout } | null>(null);
  const reducedMotion = useReducedMotion();
  /** Where the chosen card `id` is drawn on its way into `week` now; undefined when no step of it into that week runs. */
  const stepDrawn = (id: Id, week: IsoWeek): RowBox | undefined => {
    const g = stepTrack.current;
    if (!g || g.id !== id || g.week !== week) return undefined;
    const p = reducedMotion ? 1 : weekStepEase((performance.now() - g.t0) / WEEK_STEP_MS);
    const at = (a: number, b: number) => a + (b - a) * p;
    return { x: at(g.from.x, g.to.x), y: at(g.from.y, g.to.y), w: at(g.from.w, g.to.w), h: at(g.from.h, g.to.h) };
  };
  // read in the render, like `appearing` below: the shown layout is what the screen shows now
  // eslint-disable-next-line react-hooks/exhaustive-deps -- per new layout; the shown layout and the stores are read at that moment
  const stepNow = useMemo(() => weekStepNow(publishedLayout.current, layout), [layout]);
  /** The chosen card and the week it stepped into last (its row stays mounted while it stands there, `visible` below). */
  const stepPin = useRef<{ id: Id; week: IsoWeek } | null>(null);
  // Sammel-Nachbesserung Los B (P07N-B3): besides the cards that appear, a card that moves to another week by „Rückgängig“ or
  // „Woche vor“ mounts fresh in its new row – it waits for its place too. Not a fresh card (its title opens at once), not the card
  // of a drop in flight (it lands where the ghost lands) and not the keyboard-lifted one (it shows its lift while it steps).
  const revealSkip = (): ((id: Id) => boolean) => {
    const freshId = useTitleEdit.getState().freshId;
    const lifted = useAppStore.getState().keyboardLift?.itemId ?? lastLiftId.current;
    // the card of a drag in flight (lift to landing): the React state of the ghost, not the SharedValues – read in the render
    const dropped = ghostItemId ?? '';
    // r14-ws (E36): nor the chosen card's week step – it glides from where it was drawn (no fade)
    const stepping = stepNow?.id ?? '';
    return (id) => id === freshId || id === lifted || (dropped !== '' && id === dropped) || (stepping !== '' && id === stepping);
  };
  // P07N-B6: read in the render, by design – the published layout is what the screen shows now, and a render that React drops
  // (interrupted, never committed) only loses its own `fadeIn`; the next render that commits works its cards out against the same
  // published layout again, and waitingFades drives every fade a committed render handed out (the layout effect below adds it).
  // Measured by the review: switched on-off-on-off within ≈ 250 ms and the wheel while gliding – no card left under 0.99, 0 px
  // overlap. Tying it to the commit would cost a render per publish.
  const appearing = useMemo(() => {
    const shown = publishedLayout.current;
    if (!layout || !shown || shown === layout) return undefined;
    const ids = revealIds(shown, layout, revealSkip());
    return ids.size > 0 ? ids : undefined;
    // per new layout; the published one is read at that moment
    // eslint-disable-next-line react-hooks/exhaustive-deps -- revealSkip reads stores and refs at this moment
  }, [layout]);
  const fadeIn = useMemo(() => (appearing ? makeMutable(0) : undefined), [appearing]);
  /** Fades of appearing cards not driven yet: a card takes its fade at mount, the next publish drives every waiting one. */
  const waitingFades = useRef<SharedValue<number>[]>([]);
  /**
   * A publish held for the passive effect of its commit: when cards appear, the springs start only after the mount work of the
   * commit (Reanimated mappers, gesture handlers: ≈ 50 ms on the dev server for 60 cards) – started before it, the first frame
   * after that long task carried a third of the way (a jump). The cards are invisible meanwhile, the geometry unchanged.
   */
  const pendingPublish = useRef<{ layout: BoardLayout; prev: BoardLayout | null; filterToggled: boolean; start: boolean; acted: boolean; fades?: boolean; atGlide?: boolean } | null>(null);
  /**
   * 1.1-WN-GP1 (N370): the board width of the layout last published – a layout for a new width
   * (web, glides on) is published in the frame the columns' and the panel's held glides start in (webTransition
   * whenHeldGlidesStart): the cards started their springs in the commit, a long frame ahead of the columns and the reveal's scroll,
   * and the chosen card ran past the board's edge and back (GP-03, iPad across).
   */
  const publishedBoardWidth = useRef<number | undefined>(undefined);
  /**
   * r14-wo (R14-WO-B1): a week a view switch handed the board while its layout could not put it on top yet – the switch widened the
   * rows in the same step (enterView), the layout of that commit brings its row and the publish below sets it on top.
   */
  const handedWeek = useRef<IsoWeek | undefined>(undefined);
  /**
   * r14-hw (SA-N3): the window grew above the rows in view – the first row in view (`week`) and how far the scroll stood into it
   * (`offset`, px); the layout that brings the new rows sets the scroll so that it stands there again.
   */
  const keptRow = useRef<{ week: IsoWeek; offset: number; from: IsoWeek } | undefined>(undefined);
  /**
   * r14-wo (R14-WO-B2): the week the board was set to (a switch, the start in a handed week) and the scroll it was set to – while
   * the scroll stands there, that week is the board's week in view, also where the end of the rows held the scroll lower.
   */
  const placedWeek = useRef<{ week: IsoWeek; y: number } | null>(null);
  const prevLayout = useRef<BoardLayout | null>(null);
  useLayoutEffect(() => {
    // r13-g14 (G14-E4): a new layout stops a wheel run and its snap glide where they are (rows move, the reading anchor scrolls)
    wheelSnap.cancel('layout');
    // a publish held for its frame that never came (a newer layout came first): the screen still shows its `prev`
    const held = pendingPublish.current;
    pendingPublish.current = null;
    const prev = held ? held.prev : prevLayout.current;
    prevLayout.current = layout;
    if (fadeIn && !waitingFades.current.includes(fadeIn)) waitingFades.current.push(fadeIn);
    if (!layout) return;
    // immer das neueste Layout: ein im Drag zurückgehaltenes ist spätestens beim nächsten Lauf (Commit, Flush) überholt; a card
    // that appeared meanwhile shows at once (the drag's relayout knows nothing of it)
    if (d.phase.value === PHASE_DRAGGING) return driveFades(null);
    const filterToggled = publishedHideDone.current !== hideDone || !!held?.filterToggled;
    publishedHideDone.current = hideDone;
    const dayTurned = publishedDay.current !== today;
    publishedDay.current = today;
    const start = userScrolled.value === 0;
    // P07N-B4: before the first scroll, but after the user pressed something (a column hidden, „Rückgängig“, a check-off): the
    // change comes from the user – it glides like the filter toggle; loading and measuring before any input still stand at once.
    // r13-g23: so does a new day (dayTurned)
    const acted = start && !filterToggled && (userHasActed() || !!held?.acted || dayTurned);
    // the commit of a dragged column's new order (r12s/p12): the columns already stand at their new places by their offsets – the
    // cards take the new geometry without a spring, the effect below sets the offsets to 0 in the same frame
    const reorderCommit = pendingReorder.current?.key === columnsKey;
    // any other reorder of the same shown columns (undo or redo of a move, the manager's arrows, a sync): the columns glide from
    // where they stood by their column motion, the cards take the new geometry without a spring (r12s/p12)
    const now: ShownColumns = { ids: columns.map((c) => c.id), lefts: layout.cellX, width: layout.columnWidth };
    const glide = reorderCommit ? null : columnReorderOffsets(shownColumns.current, now);
    shownColumns.current = now;
    reorderGlide.current = glide;
    // ohne Feder: vor der ersten Bedienung (das Board steht beim Laden sofort) und nach einer Nachmessung (Runde 11 D9) – but
    // not for a toggle of the filter (r12s/p07n, P07-B10) nor for any other change after the user's first input (P07N-B4):
    // hiding and showing glide in the start position too
    // r14-wo (R14-WO-B1): the row of a handed week came with this layout – published at once, without springs and without holding,
    // with the week on top: geometry, scroll and window in one step (the reading anchor kept the old week, and its frames of
    // settling scrolled the board back to it after the switch had set the new one)
    const handed = handedWeek.current;
    const handedTop = handed === undefined ? undefined : weekTopIn(layout, handed);
    if (handedTop !== undefined) {
      handedWeek.current = undefined;
      // R14-GLN-B1: the layout that brings a growth's new first row sets the handed week on top – the kept row's place is not wanted
      if (keptRow.current && layout.rows[0]?.week === keptRow.current.from) keptRow.current = undefined;
    }
    // r14-hw (SA-N3): rows added above the rows in view – the first row in view keeps its place on the screen (its offset), in one
    // step with the new geometry (the reading anchor reads a change at the very top, scroll 0, as „below the top edge“)
    const keep = handedTop === undefined ? keptRow.current : undefined;
    // only the layout that brings the new first row (`from`) – a layout of the old rows in between keeps it waiting
    const keepRow = keep && layout.rows[0]?.week === keep.from ? layout.rows.find((r) => r.week === keep.week) : undefined;
    if (keep && keepRow) keptRow.current = undefined;
    // r14-gl5 (requirement 9, KP-6): the kept row's offset as the screen shows it now – the scroll against the row's top in the layout
    // still shown (the new layout renders deferred, the scroll runs on meanwhile); the offset of the growth's moment only without it
    // (in the web the scroll node's own position: a wheel step or the snap's glide moved it before its scroll event told scrollY)
    const shownTop = keep && keepRow ? publishedLayout.current?.rows.find((r) => r.week === keep.week)?.top : undefined;
    const liveY = Platform.OS === 'web' ? ((controller.scrollRef.current as unknown as { getScrollableNode?: () => HTMLElement | null } | null)?.getScrollableNode?.()?.scrollTop ?? d.scrollY.value) : d.scrollY.value;
    const keepOffset = keep ? (shownTop !== undefined ? liveY - shownTop : keep.offset) : 0;
    const keepPlace = keep && keepRow ? { week: keep.week, top: Math.max(0, keepRow.top + keepOffset), keep: true } : undefined;
    // the publish reckons the rows' scroll correction from scrollY: the node's position, not the one of its last scroll event
    if (keepPlace && liveY !== d.scrollY.value) d.scrollY.value = liveY;
    // r14-gl5 (requirement 5): the kept row taken by the layout that brings the new first row – where it stood and where it is set
    if (keepPlace) logDevice('board', 'keptRow', { week: keep?.week, offset: keep?.offset, now: keepOffset, y: d.scrollY.value, to: keepPlace.top });
    const snap = handedTop !== undefined || !!keepPlace || snapNext.current || reorderCommit || !!glide || (start && !filterToggled && !acted);
    snapNext.current = false;
    // r14-ws (E36): the chosen card's week step this render worked out (stepNow) against the layout still shown – published at once
    // (never held: the card glides from where it is drawn, nothing of it waits for a fade)
    if (!snap && stepNow && stepNow.prev === publishedLayout.current && d.phase.value === PHASE_IDLE) return publishWeekStep(layout, stepNow);
    const widthBefore = publishedBoardWidth.current;
    publishedBoardWidth.current = boardWidth;
    const atGlide = Platform.OS === 'web' && WEB_TRANSITION_MS > 0 && widthBefore !== undefined && widthBefore !== boardWidth;
    const fades = waitingFades.current.length > 0;
    if (!snap && (fades || atGlide) && prev && prev !== layout && d.phase.value === PHASE_IDLE) {
      pendingPublish.current = { layout, prev, filterToggled, start, acted, fades, atGlide };
      return;
    }
    return publishAnchored(layout, prev, snap, filterToggled, start, false, acted, handed !== undefined && handedTop !== undefined ? { week: handed, top: handedTop } : keepPlace);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, flushTick]);
  // r14-gl1 Nachbesserung (R14-GL1-B3; G-E8 Weg b): web – the commit of a layout for a new board width (the panel, the window) is
  // drawn in one long frame; the glides of the heads, lanes and cells start after it, from where they are drawn, not half done
  // in the frame after it (webTransition glidesFromWhereDrawn). The cards spring from their drawn places anyway.
  // 1.1-WN-GP1/GP2 (N370, N367, N046): the panel's hull in the same row – opening and closing it glides from the tap on and the
  // columns end with it; a new stage while open (both widths > 0) comes in this very commit (index.tsx holds it for this layout) and
  // its glide starts with the columns' – one movement, nothing runs back.
  const laidOutWidth = useRef<number | null>(null);
  const laidOutPanel = useRef(deferredInspector);
  useLayoutEffect(() => {
    if (!layout) return;
    const before = laidOutWidth.current;
    const panelBefore = laidOutPanel.current;
    laidOutWidth.current = boardWidth;
    laidOutPanel.current = deferredInspector;
    if (before === null || before === boardWidth) return;
    const root = rootRef.current as unknown as (Element & { closest?: (s: string) => Element | null }) | null;
    const hull = Platform.OS === 'web' ? (root?.closest?.('[data-siderow]')?.querySelector(':scope > [data-side="details"]') ?? null) : null;
    return glidesFromWhereDrawn(root, '[data-itemid]', { hull, together: panelBefore > 0 && deferredInspector > 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the width comes with its layout
  }, [layout]);
  // 1.1-WN-GP1: the panel width this commit's layout is for – after the glides above are set up (the route's hull follows in the same
  // frame, a synchronous render after this commit)
  useLayoutEffect(() => {
    onLaidOut?.(deferredInspector);
  }, [deferredInspector, onLaidOut]);
  // r12s/p12: the commit of a dropped column's new order – right after the publish above (same commit, same mapper pass): every
  // offset back to 0, so the columns stand by layout where they stood by offset. Any other pure reorder: each column starts at
  // the offset that puts it where it stood and springs to 0 (the reflow spring, like the cards). In both cases the glides of
  // left/width stay off for this commit (data-colfreeze, set before the commit): style and layout are computed once with them
  // off, then the freeze goes – a CSS glide would add a second movement, and a DOM-reordered element starts none at all.
  useLayoutEffect(() => {
    const p = pendingReorder.current;
    if (p && p.key === columnsKey) {
      finishReorder();
      return;
    }
    const glide = reorderGlide.current;
    reorderGlide.current = null;
    unfreeze();
    if (!glide) return;
    const ids = Object.keys(glide);
    // the first paint shows every column where it stood …
    for (const id of ids) {
      const { shift } = motion.of(id);
      shift.value = shift.value + glide[id];
    }
    // … and the springs start in the next frame callback with one start time (as the held publish above): started here, inside
    // the commit's long task, the first frame after it carried a third of the way (measured: 240 of 666 px)
    // (never cancelled: a later commit must not leave a column standing at its offset)
    requestAnimationFrame(() => {
      const together = startTogether();
      for (const id of ids) {
        const { shift } = motion.of(id);
        if (shift.value !== 0) shift.value = withSpring(0, tunedReflowSpring());
      }
      together();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- motion and the refs are stable
  }, [columnsKey]);

  /** Web: the CSS glides on again – after one forced style and layout pass with them off (data-colfreeze). */
  function unfreeze(): void {
    const root = rootRef.current as unknown as HTMLElement | null;
    if (Platform.OS !== 'web' || !root || typeof root.removeAttribute !== 'function' || !root.hasAttribute('data-colfreeze')) return;
    void root.offsetWidth;
    root.removeAttribute('data-colfreeze');
  }

  /** Web: no CSS glide inside the board until the next commit is laid out (unfreeze; a frame later at the latest). */
  function freeze(): void {
    const root = rootRef.current as unknown as HTMLElement | null;
    if (Platform.OS !== 'web' || !root || typeof root.setAttribute !== 'function') return;
    ensureFreezeRule();
    root.setAttribute('data-colfreeze', '1');
    requestAnimationFrame(() => {
      if (!pendingReorder.current) unfreeze();
    });
  }

  /** End of a column drop: offsets 0, freeze off, no pending commit. Also the safety net when the commit never comes. */
  function finishReorder(): void {
    const p = pendingReorder.current;
    if (p?.timer) clearTimeout(p.timer);
    pendingReorder.current = null;
    motion.reset();
    unfreeze();
  }

  // a pure reorder of the store's columns (undo, redo, the manager, a sync) freezes the CSS glides before React commits it – the
  // layout effect above then moves the columns by their motion (r12s/p12)
  useEffect(
    () =>
      useAppStore.subscribe((s, prev) => {
        if (s.columns !== prev.columns && columnsReordered(prev.columns, s.columns)) freeze();
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- freeze reads refs only
    [],
  );

  /**
   * A dragged column has settled in slot `to` among the shown columns `shownIds` (ColumnHeader): commit the new order. The shown
   * order it produces is known now – its commit is recognised by it (publish without springs, offsets 0). Nothing moved (the
   * store found the column already there): the offsets go back at once. A commit that never comes ends the drop after 600 ms.
   */
  const onColumnDrop = useCallback(
    (id: Id, to: number, shownIds: readonly Id[]) => {
      const s = useAppStore.getState();
      const all = [...s.columns].sort(byOrderThenId).map((c) => c.id);
      const nextShown = shownIds.filter((x) => x !== id);
      nextShown.splice(Math.max(0, Math.min(to, nextShown.length)), 0, id);
      pendingReorder.current = { key: nextShown.join(','), timer: setTimeout(() => finishReorder(), 600) };
      freeze();
      void s.moveColumn(id, fullIndexForShownMove(all, shownIds, id, to)).then((moved) => {
        if (!moved && pendingReorder.current) finishReorder();
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- finishReorder reads refs and the stable motion only
    [motion],
  );
  // the held publish (cards appear): Board's passive effects run after those of its cards, so their mount work is done here.
  // Published in the next frame callback, not in this task: a frame whose callbacks wait for a long task keeps its early start
  // time – a spring started in the task took that stale time as its last frame, and its next frame jumped by the whole task
  // (measured: 80 of 226 px in one frame). In a frame callback the spring starts at the frame and steps by one frame.
  // 1.1-WN-GP1: a layout for a new board width in the frame the held glides start in (whenHeldGlidesStart; without held glides the
  // next frame callback, as before)
  useEffect(() => {
    const p = pendingPublish.current;
    if (!p || p.layout !== layout) return;
    let undo: (() => void) | undefined;
    // published in the held glides' frame: the cards glide in their curve and time (layoutMove), not with the spring
    const publish = (glideStart?: number): void => {
      if (pendingPublish.current !== p) return;
      pendingPublish.current = null;
      // with the held glides: every animation of this publish starts at their start time (Reanimated's valueSetter reads
      // __frameTimestamp, see startTogether) – started at the publish's own `now`, later in that frame, the cards lagged them
      const g = globalThis as { __frameTimestamp?: number };
      const own = glideStart !== undefined && g.__frameTimestamp === undefined;
      if (own) g.__frameTimestamp = glideStart;
      undo = publishAnchored(p.layout, p.prev, false, p.filterToggled, p.start, p.fades ?? true, p.acted, undefined, glideStart !== undefined ? heldGlideDuration() : undefined);
      if (own)
        queueMicrotask(() => {
          g.__frameTimestamp = undefined;
        });
    };
    let raf = 0;
    const cancelHeld = p.atGlide ? whenHeldGlidesStart((t) => publish(t)) : undefined;
    if (!cancelHeld) raf = requestAnimationFrame(() => publish());
    return () => {
      cancelAnimationFrame(raf);
      cancelHeld?.();
      undo?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, flushTick]);

  /** Where the board scrolls to stand `week` on top (r13-g13: held at the largest offset, as scrollToWeek); undefined without its row. */
  function weekTopIn(l: BoardLayout, week: IsoWeek): number | undefined {
    const row = l.rows.find((r) => r.week === week);
    return row ? Math.min(row.top, maxScrollY(l.totalHeight, scrollEndReserveRef.current, d.scrollBars.value.bottom, scrollAreaH.value)) : undefined;
  }

  /**
   * Anchor, publish and scroll as one step (r12s/p07): the rows learn the scroll correction with the geometry, the scroll is set
   * right after – both land in the same frame. Only for a new layout while idle; a held-back layout published after a drag
   * (flushTick) keeps the scroll. `glide`: cards appear – their fade starts when their place is free (P07-B9/B11). `glideMs`
   * (1.1-WN-GP1): a new board width's layout in the held glides' frame – everything moves in their curve and time (layoutMove).
   */
  function publishAnchored(
    next: BoardLayout,
    prev: BoardLayout | null,
    snap: boolean,
    filterToggled: boolean,
    start: boolean,
    glide: boolean,
    acted = false,
    place?: { week: IsoWeek; top: number; keep?: boolean },
    glideMs?: number,
  ): (() => void) | undefined {
    const y = d.scrollY.value;
    // r14-wo (R14-WO-B1): a handed week whose row this layout brings stands on top – no reading anchor
    let target: number | undefined = place?.top;
    if (!place && prev && prev !== next && d.phase.value === PHASE_IDLE) {
      if (!start) target = readingAnchor(prev, next, y, filterToggled);
      else if (filterToggled || acted) {
        // start position (P07-B10; P07N-B4 any change after the user's first input): it glides to where the start anchor puts
        // the board (the effect below sets the same place), the rows get the correction with the geometry like after the start phase
        // (r14-wo: in the week a switch handed the board on its first visit, as the start anchor)
        const top = anchorTop(next, useAppStore.getState().currentWeek, startWeek);
        if (top !== undefined && Math.abs(top - y) >= 1) target = top;
      }
    }
    const shown = publishedLayout.current;
    const together = startTogether();
    publishGeometry(next, snap, target === undefined ? 0 : target - y, glideMs !== undefined ? Math.max(LAYOUT_GLIDE_MIN, Math.round(glideMs)) : false);
    publishedLayout.current = next;
    driveFades(glide && shown ? fadeDelay(shown, next, target ?? y) : null);
    together();
    if (target === undefined) return undefined;
    if (place) {
      // as placeWeek: the board's own scroll (the start anchor ends, no user scroll), the rows of the week mounted in this commit;
      // r14-hw: a row kept in its place (rows added above it, `keep`) is no week the board was set to
      userScrolled.value = 1;
      expectedY.value = target;
      if (!place.keep) placedWeek.current = { week: place.week, y: target };
      const span = rowSpanAt(next.rows, target, d.viewportH.value > 0 ? d.viewportH.value : viewportHRef.current);
      const weeks = span ? windowWeeks(next.rows, span) : null;
      if (weeks) setWindow(weeks);
    } else if (start) {
      // as the start anchor does: the scroll event at the new place is not the user's
      expectedY.value = target;
      anchorConfirmed.value = 0;
    }
    d.scrollY.value = target;
    scrollBoard(undefined, target, false, place ? (place.keep ? 'keptRow' : 'handedWeek') : start ? 'startAnchor' : 'readingAnchor');
    if (Platform.OS !== 'web') return undefined;
    const view = controller.scrollRef.current as unknown as { getScrollableNode?: () => HTMLElement | null } | null;
    // klemmt der Browser noch (Inhaltshöhe) oder versetzt er die Lage selbst, wird frameweise nachgesetzt. r14-gl5 (requirement 7,
    // KP-6 settle guard): never against the user – after a wheel step, a touch or a press on the board's scroll area shortly before
    // or after the publish (userInputAt), or within a touch's fling while the board moved on the way the user scrolled
    // (userInputDir), only a node held at its end below the target is set again (with the growth's layout rendered deferred, the
    // rest of a wheel step the browser was still scrolling landed after the publish, and the settling set the board 100 px back)
    const to = target;
    const publishedAt = performance.now();
    let frames = 0;
    let raf = 0;
    const settle = () => {
      const node = view?.getScrollableNode?.();
      if (!node || Math.abs(node.scrollTop - to) <= 1) return;
      const clamped = node.scrollTop < to && node.scrollTop >= node.scrollHeight - node.clientHeight - 1;
      const since = publishedAt - userInputAt.current;
      const usersOwn = since < USER_INPUT_GRACE_MS || (since < USER_FLING_MS && Math.sign(node.scrollTop - to) === userInputDir.current);
      if (!clamped && usersOwn) {
        logDevice('board', 'settleSkip', { y: to, at: node.scrollTop, frame: frames });
        return;
      }
      logDevice('board', 'scrollTo', { cause: 'settle', y: to, from: node.scrollTop, frame: frames });
      node.scrollTop = to;
      if (++frames < 30) raf = requestAnimationFrame(settle);
    };
    raf = requestAnimationFrame(settle);
    return () => cancelAnimationFrame(raf);
  }

  /**
   * r14-ws (E36): publishes the chosen card's week step. The end scroll is the one that keeps the content still (the reading anchor
   * without its selection rule – the card leaves its spot on purpose) while the card's new place with its room lies in the view, else
   * just so far that it stands at the edge it would leave by (weekStepScroll) – reckoned with this new layout (E36 5). The rows get
   * no scroll correction: they, the card and the scroll all move in the step's curve and time (layoutStep, startWeekStep), so the
   * screen shows each of them on a straight way. The selection keeper's reveal of this move is skipped (stepRevealed).
   */
  function publishWeekStep(next: BoardLayout, step: ChosenWeekStep): undefined {
    const prev = step.prev;
    const y = d.scrollY.value;
    // the rows' view as the screen shows it: without a scroll bar drawn at its foot (classic bars in the web, Nachbesserung: the card
    // stood 70 instead of 80 px above the visible foot at 820t with real bars)
    const vh = (d.viewportH.value > 0 ? d.viewportH.value : viewportHRef.current) - COLUMN_HEADER_H - writeCover.covered() - d.scrollBars.value.bottom;
    const base = readingAnchor(prev, next, y, false, false) ?? y;
    const max = maxScrollY(next.totalHeight, scrollEndReserveRef.current, d.scrollBars.value.bottom, scrollAreaH.value);
    // at the foot clear of the floating pair at the touch (R14-WS-G2)
    const target = vh > 0 ? weekStepScroll(step.to, base, vh, max, weekStepRoomRef.current) : base;
    const { now, then } = chosenCardMotion(step.id, step.to.week, step.from.week);
    const rowTop = next.rows.find((r) => r.week === step.to.week)?.top ?? 0;
    const to: RowBox = { x: step.to.left, y: step.to.top - rowTop, w: step.to.width, h: step.to.height };
    // where it is drawn: in the web the old mount's values (its last frame – the same the start below reads), natively the step's
    // curve as the render found it (the start on the UI thread reads the drawn values itself); the next step's render reckons from
    // this glide (stepTrack)
    const from: RowBox =
      Platform.OS === 'web' && then ? { x: then.x.value, y: then.row.top.value + then.row.shift.value + then.y.value, w: then.w.value, h: then.h.value } : step.drawn;
    stepTrack.current = { id: step.id, week: step.to.week, from, to: { ...to, y: step.to.top }, t0: performance.now(), before: prev, after: next };
    const together = startTogether();
    // before the targets: the new mount's reaction must not set the card onto its target (its glide starts from where it was)
    weekStepSeq.current += 1;
    d.weekStep.value = now ? { id: step.id, week: step.to.week, seq: weekStepSeq.current } : null;
    publishGeometry(next, false, 0, true);
    publishedLayout.current = next;
    // other cards that appear with it (a multiple move) fade in once their place is free
    driveFades(fadeDelay(prev, next, target));
    // as every scroll the board sets itself: the start anchor ends, the scroll at the new place is not the user's
    userScrolled.value = 1;
    expectedY.value = target;
    stepRevealed.current = `${step.id}|${step.to.week}`;
    if (Platform.OS === 'web') {
      // the rows' and the neighbours' reactions to this geometry now, with this moment's time – before the card and the scroll start:
      // they all start together, and their frames run in that order (R14-WS-G3: the new row's offset trailed by a frame)
      flushMappers();
      // from where the old mount is drawn (its last frame), relative to the new row's drawn top – read here, the start reads the same
      startWeekStep(now, then, from, to, stepGlide, target);
      // the new mount's style takes values only once its mapper runs: the start straight into its node now, and its values in the
      // board's own mapper passes until the step ends (R14-WS-B2)
      if (now) {
        paintCardStart(now);
        paintCardFrames(now);
      }
    } else {
      const glide = stepGlide;
      scheduleOnUI(
        (card: CardMotion | undefined, before: CardMotion | undefined, f: RowBox, t: RowBox, g: StepGlide, target2: number) => {
          'worklet';
          requestAnimationFrame(() => startWeekStep(card, before, f, t, g, target2));
        },
        now,
        then,
        from,
        to,
        glide,
        target,
      );
    }
    together();
    return undefined;
  }

  /**
   * Web: every spring this publish starts – rows, cards, the fade – takes one start time, as on the UI thread, where a frame's
   * animations all start at the frame's time (Reanimated's valueSetter reads `__frameTimestamp`, else `performance.now()`). On the
   * web the reactions of ≈ 240 cards and the rows run one after another in one mapper pass; each spring took its own `now`, and
   * two neighbouring rows a millisecond apart were not flush while they glided (measured: up to 6 px between KW 39 and KW 40,
   * r12s/p07n). Set before the writes; the returned function, called after them, clears it in a microtask queued behind the
   * mapper pass the writes queued.
   */
  function startTogether(): () => void {
    const g = globalThis as { __frameTimestamp?: number };
    if (Platform.OS !== 'web' || g.__frameTimestamp !== undefined) return () => {};
    g.__frameTimestamp = performance.now();
    return () =>
      queueMicrotask(() => {
        g.__frameTimestamp = undefined;
      });
  }

  /** Delay of the fade: until every neighbour in view is closer to its place than the room between two cards (core/layout/reveal). */
  function fadeDelay(shown: BoardLayout, next: BoardLayout, top: number): number {
    const ids = revealIds(shown, next, revealSkip());
    const vh = (d.viewportH.value > 0 ? d.viewportH.value : viewportHRef.current) - COLUMN_HEADER_H;
    const travel = revealTravel(shown, next, ids, top, top + vh);
    // the least room next to a card: the gap to the next card, or to the „+ Element“ strip at the row's foot
    const room = Math.min(DENSITY[density].cardGap, cellFooter - ADD_FIELD_H);
    return revealDelayMs(travel, room, reflowSpringConfig(getTuning()));
  }

  /** Drive every waiting fade: after `delayMs` with the toggle spring (only opacity), or at once (`null`: nothing glides). */
  function driveFades(delayMs: number | null): undefined {
    const list = waitingFades.current;
    if (list.length === 0) return undefined;
    waitingFades.current = [];
    for (const f of list) f.value = delayMs === null ? 1 : withDelay(delayMs, withSpring(1, { ...SPRINGS.toggle, velocity: 0 }));
    return undefined;
  }

  /**
   * Scroll target that keeps the reader's place from `prev` to `next`, in this order: a selected card in view keeps its spot;
   * on a toggle of „Erledigte ausblenden“ (`filterToggled`) the current week, when its top is in view, keeps its spot (r12s/p07,
   * order: „beim Umschalten die aktuelle Woche an derselben Bildschirmstelle“ – with the past weeks above it in view, the
   * top-week rule moved it by all they lost); a change that lies wholly below the top edge needs no correction; else the week at
   * the top edge keeps the same fraction. The current-week rule holds for the toggle only (Prüfung 1, P07-B7): for a single
   * change – a card checked off in a past week – it pulled the content above the change down instead of letting the content
   * below move up; the fraction rule still did by part of the card's height (8 px), the change rule does not.
   */
  function readingAnchor(prev: BoardLayout, next: BoardLayout, y: number, filterToggled: boolean, withSelection = true): number | undefined {
    const vh = (d.viewportH.value > 0 ? d.viewportH.value : viewportHRef.current) - COLUMN_HEADER_H;
    // r14-ws (E36): a week step leaves the chosen card's spot on purpose – the content keeps its place, the card glides
    const selId = withSelection ? useAppStore.getState().selectedItemId : undefined;
    const selOld = selId ? slotBoxOf(prev, selId) : undefined;
    const selNew = selId ? slotBoxOf(next, selId) : undefined;
    const current = useAppStore.getState().currentWeek;
    const curOld = prev.rows.find((r) => r.week === current);
    const curNew = next.rows.find((r) => r.week === current);
    let target: number | undefined;
    if (selOld && selNew && selOld.top < y + vh && selOld.top + selOld.height > y) {
      // Nachbesserung r14-sl1 (R14-SL1-G4): after a new column width (the panel opened beside the board, its new stage, the window)
      // a week flush under the heads stays flush where the chosen card stays wholly in view; a change of the content at the same
      // width (a card added, moved to a compartment) keeps the card's spot as before (Runde 11)
      const reflowed = prev.columnWidth !== next.columnWidth;
      const flushOld = reflowed ? prev.rows.find((r) => Math.abs(r.top - y) < 1) : undefined;
      const flushTop = flushOld ? weekTopIn(next, flushOld.week) : undefined;
      target = selectionAnchorTop(y, vh, selOld, selNew, flushTop);
    } else if (filterToggled && curOld && curNew && curOld.top >= y - 0.5 && curOld.top < y + vh) target = Math.max(0, y + curNew.top - curOld.top);
    // nothing changed above the top edge (a card checked off, added or moved further down): nothing above it moves, the content
    // below the change closes up or makes room (P07-B7, core/layout/layoutChange)
    else if (layoutChangeTop(prev, next) >= y) return undefined;
    if (target === undefined) {
      const old = prev.rows.find((r) => y < r.top + r.height);
      const row = old ? next.rows.find((r) => r.week === old.week) : undefined;
      if (!old || !row) return undefined;
      const frac = old.height > 0 ? Math.max(0, Math.min(1, (y - old.top) / old.height)) : 0;
      target = Math.max(0, row.top + frac * row.height);
    }
    return Math.abs(target - y) < 1 ? undefined : target;
  }

  /** `step`: true = the chosen card's week step; a number (1.1-WN-GP1) = a new board width's glide of that many ms. */
  function publishGeometry(layout: BoardLayout, snap: boolean, scrollCorr: number, step: boolean | number = false) {
    const g = boardGeometry(layout);
    const rowGeom: Record<string, RowGeom> = {};
    const targets: Record<string, { x: number; y: number; w: number; h: number; week: string }> = {};
    layout.rows.forEach((row) => {
      rowGeom[row.week] = scrollCorr !== 0 ? { top: row.top, height: row.height, scrollCorr } : { top: row.top, height: row.height };
      row.cells.forEach((cell, c) => {
        for (const s of cell.slots) targets[s.itemId] = { x: layout.cellX[c] + s.x, y: s.y, w: s.width, h: s.height, week: row.week };
      });
    });
    // vor den Zielen: die Reaktionen von Kasterl und Zeilen lesen den Wert, wenn sie die neuen Ziele übernehmen
    d.layoutSnap.value = snap ? 1 : 0;
    // r14-ws (E36): the chosen card's week step – everything moves in the step's curve and time (layoutMotion layoutMove)
    // 1.1-WN-GP1: a new board width in the held glides' frame – the glide's ms (layoutMove: from LAYOUT_GLIDE_MIN on)
    d.layoutStep.value = typeof step === 'number' ? step : step ? 1 : 0;
    // r13-kh1: with the rest height the layout used – the drag's relayout raises the places of plain cells alike
    d.layoutParams.value = { columnWidth: layout.columnWidth, maxSubColumns: settings.maxSubColumns, rowMinHeight: DENSITY[density].rowMinHeight, cardGap: DENSITY[density].cardGap, cellFooter, restH };
    d.cellX.value = layout.cellX;
    d.rowModels.value = layout.models;
    d.geometry.value = g;
    d.rowGeom.value = rowGeom;
    d.cardTargets.value = targets;
    d.totalHeight.value = layout.totalHeight;
    // r13-si1: a card whose drawn title changes with the new widths (a word that now does or does not fit its line) renders
    notifyBoardTitleWidths();
    // the drag's sideways band and its hit test (r12s/p11): the layout's content width against this board's width (r13-ts1: with the
    // room beside an overlay, so that a drag's edge band never clamps an offset that stands in it)
    d.sideScroll.value = withEndRoom(sideScrollOf(layout.contentWidth, boardWidth, layout.kwColumnWidth), overlayRoomRef.current);
    // Läuft die Drop-Feder noch, zielt der Controller den Ghost auf die committete Position nach (Reaction in useBoardDrag).
  }

  const onDrop = useCallback(
    (intent: DropIntent) => {
      // cell and compartment in ONE action (appStore.boardPlacement, r12s/p13): the sortKey against the full cell (done items
      // hidden count too), duplicates renumbered in the same action (I8), the compartment's date; at the place it came from:
      // no patch, no undo entry, no toast
      const s = useAppStore.getState();
      // r13-g21: the target cell's compartments (a „Heute“ column has them in today's week only)
      const slotted = slotListOf(cellSourceOf(s.columns, intent.columnId, intent.week, s.today)).length > 0;
      const placed = boardPlacement(s.items, s.settings, s.columns, intent.itemId, { week: intent.week, columnId: intent.columnId, ...(slotted ? { section: intent.section } : {}), index: intent.index }, s);
      if (placed) void applyAction(placed.label, placed.patches);
    },
    [applyAction],
  );

  // Mit der Maus gehoben und ohne Bewegung losgelassen (D4): wählt aus und bearbeitet wie ein Tipp (r12s/p10); am Touch ist das
  // seit r14-gf3 ein Abbruch (E1, N215-3), der Controller ruft es dort nicht mehr
  const onLongTap = useCallback((id: Id, cardLeft: number, cardRight: number) => handleLongTap(id, selectItem, { left: cardLeft, right: cardRight }), [selectItem]);
  // Released over a delete zone (r12s/p05): the same store action as Entf and the menu – toast „Element gelöscht“ with undo
  const deleteItem = useAppStore((s) => s.deleteItem);
  const onDeleteDrop = useCallback((id: Id) => deleteItem(id), [deleteItem]);
  const controller = useBoardDrag(onDrop, onLongTap, onDeleteDrop, SCROLL_INSET_TOP, STICKY ? headRoom : undefined);
  // r14-gl5 (requirement 7, KP-6 settle guard): when the user last scrolled the board's own scroll area (wheel, touch, a press on its
  // bar) and which way (+1 towards later weeks, −1 towards earlier, 0 unknown: a tap, a press) – the web's settling after a publish
  // leaves a place the user moved to (publishAnchored)
  const userInputAt = useRef(0);
  const userInputDir = useRef(0);
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const scrollRef = controller.scrollRef;
    let touchY: number | undefined;
    const onInput = (e: Event) => {
      const node = (scrollRef.current as unknown as { getScrollableNode?: () => HTMLElement | null } | null)?.getScrollableNode?.();
      if (!node || !(e.target instanceof Node) || !node.contains(e.target)) return;
      userInputAt.current = performance.now();
      if (e.type === 'wheel') {
        const dy = (e as WheelEvent).deltaY;
        if (dy !== 0) userInputDir.current = Math.sign(dy);
      } else if (e.type === 'touchstart' || e.type === 'pointerdown') {
        touchY = e.type === 'touchstart' ? (e as TouchEvent).touches[0]?.clientY : undefined;
        userInputDir.current = 0;
      } else if (e.type === 'touchmove') {
        const y = (e as TouchEvent).touches[0]?.clientY;
        // the finger down scrolls towards earlier weeks
        if (y !== undefined && touchY !== undefined && y !== touchY) userInputDir.current = Math.sign(touchY - y);
        touchY = y;
      }
    };
    const types = ['wheel', 'touchstart', 'touchmove', 'touchend', 'pointerdown'] as const;
    for (const type of types) document.addEventListener(type, onInput, { capture: true, passive: true });
    return () => {
      for (const type of types) document.removeEventListener(type, onInput, { capture: true });
    };
  }, [controller.scrollRef]);
  const scrollRefMain = controller.scrollRef;
  const scrollRefSide = controller.scrollRefX;
  // r14-ws (E36 3, 4): the scroll of the chosen card's week step glides in the step's curve and time (no smooth scroll of the
  // browser: it ran on against the rows' new heights and stopped wherever the next scroll began) – a value on the UI thread written
  // into the scroll area each frame (writeStepScroll, as the drag's auto-scroll), never a render
  const stepScroll = useSharedValue(0);
  const stepRunning = useSharedValue(0);
  const stepGlide = useMemo<StepGlide>(() => ({ value: stepScroll, running: stepRunning, scrollY, scrollX, ref: scrollRefMain }), [stepScroll, stepRunning, scrollY, scrollX, scrollRefMain]);
  useAnimatedReaction(
    () => stepScroll.value,
    (y, prev) => {
      if (prev === null || stepRunning.value !== 1) return;
      // as writeStepScroll, with the single values (rule 3)
      scrollTo(scrollRefMain, SPLIT_AXES ? 0 : scrollX.value, y, false);
      scrollY.value = y;
    },
    [],
  );
  /** Stops a week step's scroll glide where it is: the user scrolls, or the board sets a scroll of its own (scrollBoard). */
  const stopStepGlide = useCallback(() => {
    if (stepRunning.value === 0) return;
    stepRunning.value = 0;
    cancelAnimation(stepScroll);
  }, [stepRunning, stepScroll]);
  /** A new number per week step (WeekStepMark seq). */
  const weekStepSeq = useRef(0);
  /** `id|week` of the week step published last – the selection keeper's reveal of that move is the step's own scroll. */
  const stepRevealed = useRef<string | null>(null);
  /**
   * Every scroll the board sets itself (r12s/p11): `x` sideways, `y` up and down, either left out = stays. Web: one scrollTo with
   * both axes (RN-Web's scrollTo sets both – without the current x the board sprang back to the left edge). Natively each axis in its
   * own view (SPLIT_AXES), only the one that is given: the vertical view gets no x (P11-B9). `cause`: why, for the device log
   * (r14-gl5 requirement 5: every scrollTo with its cause).
   */
  const scrollBoard = useCallback(
    (x: number | undefined, y: number | undefined, animated: boolean, cause: string) => {
      logDevice('board', 'scrollTo', { cause, x, y, from: d.scrollY.value, animated });
      // r14-ws: a scroll of the board's own ends a week step's glide (it would write over it in the next frame)
      stopStepGlide();
      if (SPLIT_AXES) {
        if (y !== undefined) scrollRefMain.current?.scrollTo({ x: 0, y, animated });
        if (x !== undefined) scrollRefSide.current?.scrollTo({ x, y: 0, animated });
        return;
      }
      scrollRefMain.current?.scrollTo({ x: x ?? d.scrollX.value, y: y ?? d.scrollY.value, animated });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- d and the refs are stable
    [scrollRefMain, scrollRefSide, stopStepGlide],
  );

  // the scroll bars (P11-B7): read once the layout that may add or remove one is in the DOM – a sideways overflow, a new width or
  // height (two reads of the scroll node, never per frame)
  const sideContentW = side?.contentWidth ?? 0;
  useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = (controller.scrollRef.current as unknown as { getScrollableNode?: () => HTMLElement | null } | null)?.getScrollableNode?.();
    if (!node) return;
    const next = { right: Math.max(0, node.offsetWidth - node.clientWidth), bottom: Math.max(0, node.offsetHeight - node.clientHeight) };
    d.scrollBars.value = next;
    // compared with this commit's bars, no updater (r12c/p15-test, as onLayout): an updater returning the same bars still rendered
    // the board once after the deferred relayout of the opening details
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a measurement of the DOM before the paint; renders only when a bar comes or goes
    if (bars.right !== next.right || bars.bottom !== next.bottom) setBars(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- d and the ref are stable; bars is read from this commit on purpose (as a dependency the measurement would run again after its own setBars)
  }, [sideContentW, boardWidth, viewport.height, layout !== null]);

  // Tipp auf freie Fläche (Zelle, KW-Spalte, Tisch): Auswahl aufheben, Details schließen (D11). r13-u12: with the mouse the multiple
  // choice goes too; in the mode „Auswählen“ a tap beside the cards changes nothing (a long choice is not lost to a stray tap)
  const onDeselect = useCallback(() => {
    const sel = useBoardSelection.getState();
    if (sel.mode) return;
    sel.clear();
    if (useAppStore.getState().selectedItemId) selectItem(undefined);
  }, [selectItem]);

  // „+ Element“ und Doppeltipp auf freie Zelle (D6/D17): je Klick genau ein weiteres Element (r12s/p10, N044
  //), Titel sofort im Kasterl bearbeitbar und vollständig markiert; ein
  // unverändertes bleibt als „Neues Element“ stehen. The details keep their state, so nothing glides under a pointer that clicks
  // again: closed they stay closed (an open overlay has closed with the press – a tap beside it), open in-flow they switch to the
  // new item (the title typed in the card shows there live). The route (the phone, never this board) as before. r13-g11 (G11-E5):
  // „+ Aufgabe“ and „+ Termin“ both come here, `kind` says which (a new appointment is „Neuer Termin“, the same way otherwise).
  // r14-gf5 (requirement 7, K1): a new card is brought into view also without a selection (with one, SelectionKeeper does) – its
  // title is ready at once (requirement 4) and must be seen; revealNewRef is set below, once revealItem stands
  const revealNewRef = useRef<(id: Id) => void>(() => undefined);
  const onAdd = useCallback(
    (week: IsoWeek, columnId: Id, slotId?: Id, kind?: KindChoice) => {
      // r13-u12 (U12 requirement 2): creating rests in the mode „Auswählen“; with the mouse a new item lets the multiple choice go
      const sel = useBoardSelection.getState();
      if (sel.mode) return;
      sel.clear();
      const route = detailsAsRoute();
      const s = useAppStore.getState();
      const follow = route || !!s.selectedItemId;
      void s.addFreshItem(week, columnId, route ? 'details' : 'inline', slotId, kind).then((item) => {
        if (!item) return;
        if (follow) selectItem(item.id);
        else revealNewRef.current(item.id);
      });
    },
    [selectItem],
  );

  // The key N (r12c/p18 Anf. 3b): a new item in the cell of the chosen card (focused, else the selection), else in the week at the
  // top of the view (r14-gf5, createTarget) × the first visible column – the same path as „+ Element“ (onAdd): the title opens
  // marked, the open details follow. r13-g11 (G11-E6): Umschalt+N the same way with `kind` 'event'. r13-g12 (G12-E6): at the touch
  // without a chosen card the keys do what a press on the floating pair's button of that kind does – with several columns its
  // choice opens (an open choice closes).
  const columnIds = columns.map((c) => c.id);
  // The touch board's floating pair (r13-u0, U-E5 (1); r13-g12 „+“ and „Termin“): in the cell of the chosen card – the key N's way –,
  // else in the week at the top of the view (r14-gf5: before, the current week, often outside the mounted rows), with several
  // columns through the phone's column choice for the pressed kind. The pair owns whether its choice is open: a press renders it,
  // never the board.
  const fabRef = useRef<CreateFabHandle>(null);
  /**
   * The board's week in view (r14-gf5, K1; r14-wo requirement 1: core/layout/weekInView, the one rule the view switch carries too);
   * undefined before the first layout. Reads refs and SharedValues only – no render.
   */
  const weekInViewNow = (): IsoWeek | undefined => {
    // R14-WO-B2: where the board was set to a week (a switch, the start in a handed week) and still stands, that week – also where
    // the end of the rows held the scroll below it; else the rule of requirement 1
    const placed = placedWeek.current;
    if (placed && Math.abs(d.scrollY.value - placed.y) <= 1) return placed.week;
    const vh = (d.viewportH.value > 0 ? d.viewportH.value : viewportHRef.current) - COLUMN_HEADER_H;
    const l = layoutRef.current;
    return l ? boardWeekInView(l.rows, d.scrollY.value, vh) : undefined;
  };
  /** The week at the top of the board's view; before the first layout the current week. */
  const viewWeek = (): IsoWeek => weekInViewNow() ?? useAppStore.getState().currentWeek;
  const fabAction = (kind: KindChoice, ids: readonly Id[], choose = true): FabPress => {
    const s = useAppStore.getState();
    const action = createTarget(boardAnchor(s, s.selectedItemId, ids), ids, viewWeek(), choose);
    if (action.kind === 'create') onAdd(action.week, action.columnId, action.slotId, kind);
    return action.kind === 'choose' ? 'choose' : 'done';
  };
  useEffect(
    () =>
      subscribeCreateCommand('board', (anchorId, kind = 'task') => {
        const s = useAppStore.getState();
        const anchor = anchorId ? s.items[anchorId] : undefined;
        // in the chosen card's compartment too, as Duplizieren (P18-B2): the new card stands beside it, not below the compartments
        if (anchor) {
          // r13-g21 (G21-E3): beside a card in „Heute“ in „Heute“ (the cell's source carries today)
          onAdd(anchor.week, anchor.columnId, effectiveSlotId(anchor, cellSourceOf(s.columns, anchor.columnId, anchor.week, s.today)), kind);
          return;
        }
        // r14-al1 (E48): at the touch without a chosen card the keys open the sheet „Neu“ of the one „+“ (an open one closes)
        const fab = touch ? fabRef.current : null;
        if (fab) fab.setChoice(fab.choice() ? null : kind);
        else fabAction(kind, columnIds, false);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- columnIds is read through its entries; the key is the whole list
    [onAdd, touch, columnIds.join(',')],
  );
  // r14-gl9 (GL9 requirement 1, GPV2): a character typed while an area is chosen creates there – a task (the board's field
  // preselects no kind), in the area's cell or compartment, as a press on its „Aufgabe“ does (WeekRow AddField)
  useEffect(
    () =>
      subscribeCreateSpot('board', {
        kind: () => (parseAreaKey(chosenArea.value) ? 'task' : undefined),
        create: (kind) => {
          const at = parseAreaKey(chosenArea.value);
          if (!at) return;
          clearArea();
          onAdd(at.week, at.columnId, at.slotId, kind);
        },
      }),
    [onAdd],
  );

  // r14-al1 (E48; N214-12, N283): the one „+“ opens the sheet „Neu“ – in the week of the chosen card, else the week in view
  // (createTarget's weeks), the chosen card's column offered first, else the one chosen last in the sheet, else the first shown
  // (core/layout/newSheet). In the column edit mode a press ends only the mode (as on a field); a press that ended an edit only that.
  const closeFab = useCallback(() => fabRef.current?.setChoice(null), []);
  const newSheet: NewSheetSource = {
    open: () => {
      // Nachbesserung r14-al1 (R14-AL1-B8, N222): the sheet lets a chosen area go – as the web's press beside does (useAreaDismiss);
      // natively the key N opened it over a ring that stayed after the sheet closed
      clearArea();
      const editor = useColumnsEditor.getState();
      if (editor.active) {
        editor.setActive(false);
        return undefined;
      }
      if (consumeDismissTap(true)) return undefined;
      const s = useAppStore.getState();
      const anchor = boardAnchor(s, s.selectedItemId, columnIds);
      return { week: anchor?.week ?? viewWeek(), columnId: newSheetColumn(columnIds, lastNewSheetColumn(), anchor?.columnId) };
    },
    // beside the chosen card when its column was kept – its compartment too, as the key N
    create: (kind, columnId, week) => {
      const s = useAppStore.getState();
      const anchor = boardAnchor(s, s.selectedItemId, columnIds);
      onAdd(week, columnId, anchor && anchor.week === week && anchor.columnId === columnId ? anchor.slotId : undefined, kind);
    },
  };
  // another view chosen: the choice closes (the board stays mounted unseen) – through its own child FabSceneCloser, so that a
  // switch of the view never renders the board (fs5, V284)
  // the safe area below (home indicator); without a provider (component tests) none
  const insetBottom = useContext(SafeAreaInsetsContext)?.bottom ?? 0;
  /** Touch (r13-u0): room below the last row – it scrolls clear above the floating „+“; part of the largest scroll offset (r13-g13). */
  const scrollEndReserve = touch ? fabScrollReserve(insetBottom) : 0;
  const scrollEndReserveRef = useRef(scrollEndReserve);
  scrollEndReserveRef.current = scrollEndReserve;
  /** r14-ws Nachbesserung (R14-WS-G2): the room a week step keeps below the chosen card at the foot (at the touch above the pair). */
  const weekStepRoomRef = useRef(REVEAL_BOTTOM);
  weekStepRoomRef.current = weekStepBottomRoom(touch, insetBottom);
  // single SharedValue (rule 3): the „+“ gives way while a card is lifted on the board, as on the phone (r12s/p05)
  const { deleteCell, pointerX, pointerY } = d;
  const revealDrag = useMemo(() => ({ deleteCell, pointerX, pointerY }), [deleteCell, pointerX, pointerY]);
  const fabFade = useAnimatedStyle(() => {
    const target = deleteCell.value >= 0 ? 0 : 1;
    return { opacity: Platform.OS === 'web' ? target : withTiming(target, { duration: DELETE_ZONE_FADE_MS }) };
  });
  // a lift lets the chosen area go (U-E5 (2) „bis woanders getippt, gescrollt oder gezogen wird“; r14-al1: with the mouse too)
  useAnimatedReaction(
    () => deleteCell.value >= 0,
    (lifted, prev) => {
      if (lifted && prev === false && chosenArea.value !== '') scheduleOnRN(clearArea);
    },
    [],
  );
  useEffect(() => watchScreenReader(), []);

  // Fensterung: sichtbare Zeilen ±1 (im Worklet aus scrollY abgeleitet, React nur bei Wechsel)
  useAnimatedReaction(
    () => {
      const g = geometry.value;
      if (!g) return -1;
      const sy = scrollY.value;
      const vh = viewportH.value;
      let first = -1;
      let last = -1;
      for (let i = 0; i < g.rowTops.length; i++) {
        const t = g.rowTops[i];
        const b = t + g.rowHeights[i];
        if (b > sy && t < sy + vh) {
          if (first < 0) first = i;
          last = i;
        }
      }
      if (first < 0) return -1;
      // r14-gl5: with the geometry's row count (the window is kept as weeks, setWindowDeferred) – a new geometry is a new code
      return (g.rowTops.length * 10000 + first) * 10000 + last;
    },
    (code, prev) => {
      if (code !== prev && code >= 0) scheduleOnRN(setWindowDeferred, [Math.floor(code / 10000) % 10000, code % 10000], Math.floor(code / 1e8));
    },
    [],
  );
  // r14-hw (SA-N3 ganz, E43): the rows in view near an end of the loaded weeks – the window grows there by a block (core weekWindow
  // windowAtEdge via the store); the rows in view keep their place (the reading anchor of the new layout's publish). Only on a change
  // of the rows in view (this render happens anyway) and not while a drag runs (its layout is held until the drop). The rows are
  // those of the published geometry the UI thread read – never of the store's newer week list (after a widening at the top the old
  // indices would name weeks near the new start and widen again; r14-gl5: the window holds weeks, found in the published rows).
  useEffect(() => {
    const rows = publishedLayout.current?.rows;
    if (!window || !rows || isDragBusy(d.phase.value)) return;
    const span = spanOfWeeks(rows, window[0], window[1]);
    if (!span) return;
    const firstRow = rows[span[0]];
    const last = rows[span[1]]?.week;
    if (!firstRow || last === undefined) return;
    const fromBefore = useAppStore.getState().loadedFrom;
    useAppStore.getState().reachBoardEdge(firstRow.week, last);
    // grown above: the first row in view keeps its place (the layout effect's publish, keptRow)
    const fromAfter = useAppStore.getState().loadedFrom;
    if (fromAfter === fromBefore) return;
    // r14-gl5 (requirement 9): the store's render that follows this effect keeps the weeks shown (urgent), the new ones render in a
    // transition (the release comes after the hold in the update queue: the transition's render sees both, the urgent one only the hold)
    setHeldWeeks(committedWeeks.current);
    startTransition(() => setHeldWeeks(null));
    const kept = keptRow.current;
    keptRow.current = { week: firstRow.week, offset: d.scrollY.value - firstRow.top, from: fromAfter };
    // r14-gl5 (requirement 5): the window's growth with the kept row before and after
    logDevice('board', 'grow', { from: fromBefore, to: fromAfter, keptBefore: kept ? `${kept.week}+${Math.round(kept.offset)}` : 'keine', kept: `${firstRow.week}+${Math.round(d.scrollY.value - firstRow.top)}`, y: d.scrollY.value });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- d and the refs are stable
  }, [window]);

  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { width, height } = e.nativeEvent.layout;
      // r14-gf4 (N214-4, diagnosis ansichtswechsel probe C): a hidden or detached board may report 0 × 0 – it keeps its last
      // size, so its layout stays and the scroll views are never torn down (a new native scroll view stood at offset 0, „ganz
      // oben“, while the windowing still mounted the rows of the old place)
      if (width < 1 || height < 1) return;
      // Nur bei echter Änderung rendern; im Web zählt nur die Höhe (die Breite ist das Zielmaß targetWidth) – gleitet die
      // Details-Leiste, meldet onLayout jede Zwischenbreite, und ein neues Objekt je Meldung renderte das Board in jedem Frame
      // des Gleitens neu (gemessen Runde 11e: 13–14 Renders in 300 ms)
      // r12c/p15-test: decided against the last size set here, not in an updater – an updater that returns the same state still
      // renders the board whenever the board has other work pending (the deferred relayout of the opening details): React can
      // only skip it when nothing else is queued. Measured: 3 of the 6 board renders while the details opened came from here.
      // r14-gl1 (G-E7): natively the width is a check against the rule its box was laid out for – it counts only beyond 1 px
      // (split view, Stage Manager); the height as before. r14-gl5 (requirement 5, G-E13): each new size and the deviation go into
      // the device log (before: a warning in the development build only)
      const prev = viewportSet.current;
      if (Math.abs(prev.height - height) >= 0.5 || Math.abs(prev.width - width) >= 0.5) logDevice('board', 'layout', { width, height, rule: ruleWidthRef.current });
      if (Math.abs(prev.height - height) >= 0.5) {
        viewportSet.current = { width, height };
        setViewport(viewportSet.current);
      }
      if (Platform.OS !== 'web') {
        const rule = ruleWidthRef.current;
        const next = measuredWidthWins(rule, width) ? { rule, width } : null;
        const cur = measuredWidthRef.current;
        // decided against the ref, no updater (as the height above): a measurement within the rule leaves a stale one of another rule
        // alone (viewWidthOf ignores it), so the open/close commit is not followed by a render of the board
        const same = next === null ? cur === null || cur.rule !== rule : cur !== null && cur.rule === rule && Math.abs(cur.width - width) < 0.5;
        if (!same) {
          logDevice('board', 'widthRule', { width, rule, deviates: !!next });
          measuredWidthRef.current = next;
          setMeasuredWidth(next);
        }
      }
      viewportHRef.current = height;
      scrollAreaH.value = Math.max(0, height - COLUMN_HEADER_H);
      d.viewportH.value = height;
      d.viewportW.value = width;
    },
    [d, scrollAreaH],
  );

  // Nachmessung (gerenderter Titel weicht ab, Schrift kam spät): einmal neu rechnen, ohne Feder
  const onMeasured = useCallback(() => {
    countWork('measured');
    snapNext.current = true;
    setMeasureTick((t) => t + 1);
  }, []);
  useEffect(() => subscribeTitleMetrics(onMeasured), [onMeasured]);

  const expectedY = useSharedValue(0);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  // Nutzer-Scroll erst zählen, wenn der Anker bestätigt ist (Scroll-Ereignis am Ziel): vorher kommen Ereignisse vom
  // Neuaufbau (Inhalt noch zu kurz, Browser klemmt auf 0) – die hielten sonst den Anker an und das Board blieb leer.
  const anchorConfirmed = useSharedValue(0);
  useAnimatedReaction(
    () => scrollY.value,
    (y) => {
      if (userScrolled.value !== 0) return;
      if (Math.abs(y - expectedY.value) <= 1) anchorConfirmed.value = 1;
      else if (anchorConfirmed.value === 1) userScrolled.value = 1;
    },
    [],
  );
  const markUserScrolled = useCallback(() => {
    userScrolled.value = 1;
    handedWeek.current = undefined;
    // r14-ws: the user's own scroll ends a week step's glide where it is
    stopStepGlide();
    // natively the start of a scroll lets the chosen area go (r13-u0, r14-al1; in the web the browser's pointercancel does)
    if (touch) clearArea();
  }, [userScrolled, touch, stopStepGlide]);
  // Jede Bedienung beendet den Start-Anker. Allein auf Scroll-Ereignisse war kein Verlass: setzt der Anker eine Position, die
  // schon stimmt, kommt keines – die Bestätigung blieb aus, Mausrad-Scrollen zählte nicht als Nutzer-Scroll, und das nächste
  // Layout (Heben, Ablegen) schnappte das Board zurück auf die aktuelle Woche (gemessen: 4560 → 3840 px beim Heben).
  // Heben/Ziehen eines Kasterls …
  useAnimatedReaction(
    () => phase.value,
    (p) => {
      if (p !== PHASE_IDLE) userScrolled.value = 1;
    },
    [],
  );
  // … und im Web Mausrad, Tastatur und Zeiger am Scroll-Container (onScrollBeginDrag feuert dort nicht)
  const hasLayout = layout !== null;
  useEffect(() => {
    if (Platform.OS !== 'web' || !hasLayout) return;
    const node = (controller.scrollRef.current as unknown as { getScrollableNode?: () => HTMLElement | null } | null)?.getScrollableNode?.();
    if (!node) return;
    const stop = (e: Event) => {
      userScrolled.value = 1;
      // r14-wo: a handed week still waiting for its row does not move the board after the user's own input
      handedWeek.current = undefined;
      // r14-ws: so does a week step's glide – but of the keys only one that scrolls the board (core keyEndsWeekStep): the board's
      // own Strg/⌘+Umschalt+Pfeil, Strg/⌘+Z and their modifiers step again, the next glide goes on from where this one stands
      // (R14-WS-B1: stopped here, the card glided on and jumped below the foot at the next press)
      if (e.type !== 'keydown' || keyEndsWeekStep(e as KeyboardEvent)) stopStepGlide();
    };
    const events = ['wheel', 'keydown', 'pointerdown', 'touchstart'] as const;
    for (const t of events) node.addEventListener(t, stop, { passive: true });
    return () => {
      for (const t of events) node.removeEventListener(t, stop);
    };
  }, [hasLayout, controller.scrollRef, userScrolled, stopStepGlide]);
  // r13-g14 (V395, V418): after a run of the mouse wheel the board glides gently to a near week boundary (web; natively none).
  // The rows' resting tops of the shown layout; never while a card or a column is dragged; the offset it sets is the board's own.
  const wheelSnap = useWheelSnap(hasLayout, {
    node: () => (controller.scrollRef.current as unknown as { getScrollableNode?: () => HTMLElement | null } | null)?.getScrollableNode?.() ?? null,
    rowTops: () => publishedLayout.current?.rows.map((r) => r.top) ?? null,
    insetTop: SCROLL_INSET_TOP,
    idle: () => d.phase.value === PHASE_IDLE && !columnDragBusy(),
    // Einstellungen › Board „Mausrad rastet an Wochen ein“ (G14-E5), read when a run ends: switching it renders nothing here
    allowed: wheelSnapAllowed,
    onGlide: (target) => {
      expectedY.value = target;
    },
  });
  // r13-u0: the mouse reveals the field of the cell under it; at the touch a finger down elsewhere clears a tapped one (web)
  useMouseAddReveal(() => (controller.scrollRef.current as unknown as { getScrollableNode?: () => HTMLElement | null } | null)?.getScrollableNode?.(), hasLayout && !touch, revealDrag);
  // r14-al1 (E47): a press elsewhere and a chosen item let the chosen area go – with the mouse and at the touch
  useAreaDismiss(hasLayout);
  useSelectionClearsArea(hasLayout);

  // r14-wo (N224 question 10, E5; requirement 2): the week a switch of the view hands the board stands on top as after
  // „Aktuelle KW“ – at once, without a glide, in the switch's own commit: scroll, its value and the window of rows are set in the
  // switch's step, so the rows of that week stand from the first frame. Hidden, the web keeps the offset of the scroll area
  // (content-visibility, probe in the Nachweis r14-wo); natively the hidden scroll view takes it. R14-WO-B1, B2: the rows reach the
  // week and a view's worth of weeks after it first (enterView; here again, idempotent) – a week beyond the rows or near their end
  // then waits for the layout of the same commit, whose publish sets it on top (handedWeek), with no frame of the old place.
  const placeWeek = useCallback(
    (week: IsoWeek): boolean => {
      const l = layoutRef.current;
      const top = l ? weekTopIn(l, week) : undefined;
      if (!l || top === undefined) return false;
      // as every scroll the board sets itself: the start anchor ends, the scroll is no user scroll
      userScrolled.value = 1;
      expectedY.value = top;
      placedWeek.current = { week, y: top };
      d.scrollY.value = top;
      scrollBoard(undefined, top, false, 'placeWeek');
      const span = rowSpanAt(l.rows, top, d.viewportH.value > 0 ? d.viewportH.value : viewportHRef.current);
      const weeks = span ? windowWeeks(l.rows, span) : null;
      if (weeks) setWindow(weeks);
      return true;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- d, the refs and the SharedValues are stable
    [scrollBoard],
  );
  /**
   * `week` on top under the heads at once (a view switch hands it, r14-wo; the week picker of the corner, r14-hw E43): the rows reach
   * it and a view's worth of weeks after it first (reachBoardWeek with the view's height – the start position stays); where nothing
   * had to be added it goes on top now (placeWeek), else the layout that brings its row sets it (handedWeek).
   */
  const showWeek = useCallback(
    (week: IsoWeek) => {
      handedWeek.current = undefined;
      useAppStore.getState().reachBoardWeek(week, Math.max(scrollAreaH.value, viewportHRef.current));
      const s = useAppStore.getState();
      const l = layoutRef.current;
      // the shown layout has the store's rows (nothing widened): the week goes on top now; else the next layout brings it
      if (l && l.rows[0]?.week === s.loadedFrom && l.rows.at(-1)?.week === s.loadedTo && placeWeek(week)) return;
      handedWeek.current = week;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the refs and the SharedValues are stable
    [placeWeek],
  );
  useEffect(
    () =>
      registerWeekView('board', {
        read: weekInViewNow,
        show: showWeek,
        offsetY: () => d.scrollY.value,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- weekInViewNow reads refs and SharedValues only
    [showWeek],
  );
  // r14-gl5 (requirement 5): the board's scroll views mount and unmount with it (the device log; nothing while it is off)
  useEffect(() => {
    logDevice('board', 'mount', { y: d.scrollY.value, startWeek });
    return () => logDevice('board', 'unmount', { y: d.scrollY.value, week: weekInViewNow() });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per mount
  }, []);

  // Vor dem ersten Bild (useLayoutEffect, Runde 11 D9): Scroll gleich aufs Ziel – das erste Bild zeigt die aktuelle Woche (bzw.
  // die gemerkte Lage) oben, nichts rückt danach. scrollY folgt sofort, sonst rechnete die Fensterung mit dem Wert der vorigen
  // Ansicht und montierte falsche Zeilen. Der Inhalt hat seine Höhe in diesem Moment schon (minHeight aus demselben Render);
  // klemmt der Browser trotzdem, wird genau einmal im nächsten Frame nachgesetzt.
  // r14-gf4 (requirement 3): once per layout and current week – React runs every layout effect of a frozen view again when it
  // shows again (react-freeze, the tabs' former freezeOnBlur); such a run is no real change and scrolls nothing
  const anchoredFor = useRef<{ layout: BoardLayout | null; week: IsoWeek } | null>(null);
  useLayoutEffect(() => {
    const again = anchoredFor.current?.layout === layout && anchoredFor.current.week === currentWeek;
    anchoredFor.current = { layout, week: currentWeek };
    if (again || !layout || userScrolled.value !== 0 || d.phase.value === PHASE_DRAGGING) return;
    // r12s/p07n: a publish held for the passive effect sets the scroll together with the rows (else this frame showed the rows
    // at their old places under the new scroll – the jump of Paket 7)
    if (pendingPublish.current?.layout === layout) return;
    const top = anchorTop(layout, currentWeek, startWeek);
    if (top === undefined) return;
    expectedY.value = top;
    anchorConfirmed.value = 0;
    // r14-wo (R14-WO-B2): started in a handed week (its row is there – enterView widened the rows before the board mounted)
    if (startWeek !== undefined && layout.rows.some((r) => r.week === startWeek)) placedWeek.current = { week: startWeek, y: top };
    logDevice('board', 'scrollTo', { cause: 'startAnchor', y: top, from: d.scrollY.value, startWeek });
    d.scrollY.value = top;
    const view = controller.scrollRef.current as unknown as { scrollTo?: (o: { y: number; animated: boolean }) => void; getScrollableNode?: () => HTMLElement | null } | null;
    if (Platform.OS !== 'web') {
      view?.scrollTo?.({ y: top, animated: false });
      return;
    }
    const node = view?.getScrollableNode?.();
    if (!node) return;
    node.scrollTop = top;
    if (Math.abs(node.scrollTop - top) <= 1) return;
    const raf = requestAnimationFrame(() => {
      if (userScrolled.value === 0 && node.isConnected) node.scrollTop = top;
    });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, currentWeek]);

  // Lage beim Abbau merken (boardMemory): nur nach eigener Bedienung – sonst gilt beim nächsten Montieren der Start-Anker. r14-wo:
  // also after starting in a handed week – mounted anew (details route, width) the board stays in it, not at the current week
  useEffect(
    () => () => {
      const l = layoutRef.current;
      if (!l || (userScrolled.value === 0 && startWeek === undefined)) return;
      const y = d.scrollY.value;
      const row = l.rows.find((r) => y < r.top + r.height);
      if (!row) return;
      boardMemory.week = row.week;
      boardMemory.frac = row.height > 0 ? Math.max(0, Math.min(1, (y - row.top) / row.height)) : 0;
      boardMemory.currentWeek = useAppStore.getState().currentWeek;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur beim Abbau
    [],
  );

  const scrollToWeek = useCallback(
    (week: IsoWeek) => {
      // R14-GLN-B1: while a growth above waits for its layout (keptRow) the new weeks render in a transition (r14-gl5), whose render
      // already wrote layoutRef while this callback still knew the committed weeks – the target was another week's row in the new
      // layout, and the growth's publish added the rows above to it („Aktuelle KW“ landed four weeks short). Then the layout on
      // screen is the one to scroll in, and the growth's publish sets the week on top (handedWeek) instead of keeping the first row.
      const growing = keptRow.current !== undefined;
      const l = growing ? (publishedLayout.current ?? layoutRef.current) : layoutRef.current;
      const row = l?.rows.find((r) => r.week === week);
      if (!l || !row) return;
      if (growing) handedWeek.current = week;
      // r13-g13: held at the largest offset – a week near the end stops where the board does, and expectedY is where it stops
      // (the corner's align button reckons with the same end: maxScrollY)
      const top = Math.min(row.top, maxScrollY(l.totalHeight, scrollEndReserveRef.current, d.scrollBars.value.bottom, scrollAreaH.value));
      expectedY.value = top;
      // far away (r12s/p06, "Aktuelle KW" after 20 weeks): jump to one screen before the target, then glide that last screen –
      // a smooth scroll over the whole way mounts row after row on its way (measured ×1 over 20 weeks: 6.1–6.5 % missed frames
      // gliding all the way, 2.0–2.5 % with the jump; ×4 both 16–20 %)
      const vh = scrollAreaH.value;
      const dist = top - d.scrollY.value;
      // the sideways offset stays (r12s/p11, scrollBoard)
      if (vh > 0 && Math.abs(dist) > 2 * vh) scrollBoard(undefined, Math.max(0, top - Math.sign(dist) * vh), false, 'scrollToWeek-jump');
      scrollBoard(undefined, top, true, 'scrollToWeek');
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- d, the refs and the SharedValues are stable
    [expectedY, scrollBoard],
  );

  /**
   * r13-ts1 (TS1-E3a): where an overlay at the right window edge begins in the board's viewport (its inner edge) – undefined while the
   * board's details are no overlay there (in flow, on the left, a route). Read at the moment (Dimensions, the device's side).
   * r14-sl1 (E19): the board's details stand beside it from 768 px on (selectionPlacement never says 'overlay' for the board) – this
   * stays undefined, the room beside an overlay (overlayRoom) stays 0; kept as the one place of that rule should an overlay return.
   */
  const overlayEndNow = useCallback((): number | undefined => {
    const { width: w, height: h } = Dimensions.get('window');
    if (selectionPlacement('board', w, h) !== 'overlay' || selectionEdgeNow(boardScene ?? 'board') !== 'right') return undefined;
    const left = Platform.OS === 'web' ? (scrollNode.current?.getBoundingClientRect().left ?? 0) : 0;
    return overlaySpan('right', w, panelWidthNow('board')).inner - left;
  }, [boardScene]);
  /** r13-ts1 (TS1-E3a): the card whose details the first character opened over it at the right – revealed beside the overlay. */
  const besideOverlay = useRef<Id | undefined>(undefined);
  /** r13-ts1 (TS1-E3a, web): the frame request of a running glide of the board's offsets (glideBoard). */
  const boardGlide = useRef(0);
  useEffect(() => () => cancelAnimationFrame(boardGlide.current), []);
  // r13-kh1: the faces belong to this board – the phone's board (below 768 px) and its ghost find none
  useEffect(
    () => () => {
      setBoardCardFaces(new Map(), false);
      setBoardFieldLines(new Map());
    },
    [],
  );
  /**
   * Web (r13-ts1, TS1-E3a): glides the board's offsets to `x` (sideways) and `y` (left out = stays) frame by frame, in the duration
   * and curve of the details' glide (scrollBackAt, as P11-B6) – the offsets move in the frames the overlay slides in.
   */
  const glideBoard = useCallback((x: number, y: number | undefined) => {
    const node = scrollNode.current;
    if (!node) return;
    stopStepGlide();
    cancelAnimationFrame(boardGlide.current);
    const from = { x: node.scrollLeft, y: node.scrollTop };
    // 1.1-WN-GP1 (N370): after a new board width the scroll starts in the frame the columns' and the panel's glides start in
    // (heldGlideStart) – one movement; before, it started a frame or two apart and the chosen card moved one way, then back
    let t0: number | null = null;
    let ms = WEB_TRANSITION_MS;
    const step = (now: number) => {
      if (t0 === null) {
        // with the held glides: their start and their time (shorter when they end with a panel already gliding)
        const joined = heldGlideStart(now);
        if (joined === null) {
          boardGlide.current = requestAnimationFrame(step);
          return;
        }
        t0 = joined.at;
        ms = joined.ms;
      }
      const t = now - t0;
      node.scrollLeft = scrollBackAt(from.x, x, t, ms);
      if (y !== undefined) node.scrollTop = scrollBackAt(from.y, y, t, ms);
      // Nachbesserung r14-sl1: a few frames past the glide while the browser still clamps the offset (the details start their glide
      // one painted frame after the commit, the board's box reaches its width that much later)
      if (t < ms || (t < ms + GLIDE_TAIL_MS && Math.abs(node.scrollLeft - x) > 0.5)) boardGlide.current = requestAnimationFrame(step);
    };
    boardGlide.current = requestAnimationFrame(step);
  }, [stopStepGlide]);
  // R13-TS1-B2: the room beside the overlay goes as soon as no overlay stands at the right any more – a wider window (the details in
  // the flow) or the details moved to the left – not only when they close; the board then glides back as on closing (P11-B6)
  useEffect(() => {
    const drop = () => {
      if (overlayRoomRef.current === 0 || overlayEndNow() !== undefined) return;
      cancelAnimationFrame(boardGlide.current);
      besideOverlay.current = undefined;
      setOverlayRoom(0);
    };
    drop();
    return usePanelSidePref.subscribe(drop);
  }, [boardWidth, overlayEndNow]);

  // r14-gf16 (Auftrag runde14-1.0.1 GF16 requirements 1 and 3, Systemanalyse Z-3): natively the keyboard over the vertical scroll
  // view – the calendar's building block (keyboardInset.ts); its room at the end of the content (a SharedValue, no render) lets the
  // last row's card go up above the keys. The web hears nothing here (the browser scrolls a focused field itself).
  const { cover: writeCover, roomStyle: writeRoom } = useKeyboardCover(controller.scrollRef);
  // Ausgewähltes Kasterl ins Bild holen (Deep-Link, „Woche vor“ in den Details, Rückgängig – Befund desk-auswahl-nicht-im-bild):
  // knapp scrollen, beim Laden ohne Bewegung (Startphase), danach weich. Beendet den Start-Anker – with `onlyHidden` (a new card,
  // r14-gf5) only when it scrolls. r14-gf16: what the keyboard covers counts as hidden (natively; its room keeps the clamp right).
  const revealItem = useCallback(
    (id: Id, sidewaysOnly = false, onlyHidden = false) => {
      // r14-ws (E36): the chosen card's week step brought it into view itself (its own scroll, publishWeekStep) – the keeper's
      // reveal of that same move scrolls nothing more (its column did not change)
      if (!sidewaysOnly && stepRevealed.current !== null && stepRevealed.current === `${id}|${useAppStore.getState().items[id]?.week ?? ''}`) {
        stepRevealed.current = null;
        return;
      }
      const l = layoutRef.current;
      const box = l ? slotBoxOf(l, id) : undefined;
      // vor dem ersten onLayout (Deep-Link beim Laden) gilt die Schätzung aus der Fensterhöhe
      const vh = (d.viewportH.value > 0 ? d.viewportH.value : viewportHRef.current) - COLUMN_HEADER_H - writeCover.covered();
      if (!l || !box || vh <= 0) return;
      const instant = userScrolled.value === 0;
      // schon gut zu sehen (z. B. eben angetippt): nicht scrollen – nur, was weitgehend außerhalb liegt, wird geholt
      const sy = d.scrollY.value;
      const seen = Math.min(box.top + box.height, sy + vh) - Math.max(box.top, sy);
      const y = sidewaysOnly || seen >= Math.min(box.height / 2, 24) ? undefined : revealScrollY(box, sy, vh, l.totalHeight);
      // sideways the same (r12s/p11): a card mostly hidden under the KW pane or beyond the right edge is brought in – with this
      // render's layout (its geometry is published up to a frame later)
      const sx = d.scrollX.value;
      const side = sideRef.current;
      const viewW = sideViewW.current;
      // r13-ts1 (TS1-E3a): the card the first character opened the details for, under an overlay at the right – whole beside it
      const besideEnd = besideOverlay.current === id ? overlayEndNow() : undefined;
      const seenX = side ? Math.min(box.left + box.width, sx + viewW) - Math.max(box.left, sx + side.frozenLeft) : box.width;
      // r14-sl1 (E19 „Die Spalte des gewählten Elements bleibt beim Öffnen und beim Stufenwechsel im Bild“): after a new board width
      // (the panel opened beside it, its stage changed, the window) the chosen card lies whole in view, not only mostly
      const enough = sidewaysOnly ? box.width - 0.5 : Math.min(box.width / 2, 24);
      const x =
        besideEnd !== undefined
          ? revealScrollX(box.left, box.width, sx, side, Math.min(viewW, besideEnd), viewW)
          : seenX >= enough
            ? undefined
            : revealScrollX(box.left, box.width, sx, side, viewW);
      if (y === undefined && x === undefined) {
        // r14-gf5 (R14-GF5-B2): a new card already in view (onlyHidden) moves nothing and keeps the start anchor – as before its
        // reveal; ending it without a scroll changed how the next layouts publish (the details' glide came after the board settled)
        if (!sidewaysOnly && !onlyHidden) userScrolled.value = 1;
        return;
      }
      if (!sidewaysOnly) userScrolled.value = 1;
      if (y !== undefined) expectedY.value = y;
      // Nachbesserung r14-sl1 (E19 „Die Spalte des gewählten Elements bleibt beim Öffnen … im Bild“): after a new board width the
      // board's box in the web shrinks only with the details' glide – a sideways scroll past its present end was clamped by the
      // browser and the chosen card of the last column stayed under the details (tablet 1024, details on the right). The offset
      // glides along with the details instead and reaches its place once the box has its new width.
      const node = scrollNode.current;
      const pastEnd = STICKY && sidewaysOnly && x !== undefined && !!node && x > node.scrollWidth - node.clientWidth + 0.5;
      // beside the overlay the board glides itself (web): the browser's smooth scroll stops at once – the caret reveal of the key
      // that opened the details, and of every key typed while it runs, cancels it (measured: the offset stayed where it was).
      // R14-GL4-B6: so does a reveal only sideways – the browser's smooth scroll animates both axes and held the vertical one at its
      // start: a wheel step right after a selection (the card revealed beside the opening details) was swallowed; the glide writes
      // only scrollLeft, the wheel scrolls on
      if (x !== undefined && STICKY && ((besideEnd !== undefined && !instant) || pastEnd || (y === undefined && !instant))) {
        logDevice('board', 'scrollTo', { cause: 'revealGlide', x, y, from: d.scrollY.value, animated: true });
        glideBoard(x, y);
      } else scrollBoard(x, y, !instant, 'revealCard');
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- d und die SharedValues sind stabil
    [scrollBoard, overlayEndNow, glideBoard, writeCover],
  );

  // r14-gf16 (requirement 1): natively the card whose title is being written stays above the keyboard – its box from the layout
  // (with the draft's lines, K-E1: the card grows downward with its text), the smallest scroll that shows it between the heads and
  // the keys (core/layout/keyboardReveal, 16 px from both). When the keyboard comes or changes, when the title of another card opens
  // and when the written card's box changes (a new line); never per frame, never a render. `force`: the keyboard's own change.
  const writeShown = useRef<string | undefined>(undefined);
  const revealWriting = useCallback(
    (force: boolean) => {
      if (!writeCover.shown()) return;
      const st = useTitleEdit.getState();
      const id = st.editingId !== undefined && titleFieldHere(st, st.editingId, boardScene) ? st.editingId : undefined;
      const l = layoutRef.current;
      const box = id !== undefined && l ? slotBoxOf(l, id) : undefined;
      if (!l || !box) {
        writeShown.current = undefined;
        return;
      }
      const key = `${id}:${box.top}:${box.height}`;
      if (!force && key === writeShown.current) return;
      writeShown.current = key;
      const vh = (d.viewportH.value > 0 ? d.viewportH.value : viewportHRef.current) - COLUMN_HEADER_H;
      const covered = writeCover.covered();
      const maxScrollY = l.totalHeight + scrollEndReserveRef.current + covered - vh;
      const y = scrollAboveKeyboard({ top: box.top, bottom: box.top + box.height }, { scrollY: d.scrollY.value, viewportH: vh, covered, maxScrollY });
      if (y === undefined) return;
      // as every scroll the board sets itself: the start anchor ends, the scroll is no user scroll
      userScrolled.value = 1;
      expectedY.value = y;
      scrollBoard(undefined, y, true, 'aboveKeyboard');
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- d, the refs and the SharedValues are stable
    [writeCover, boardScene, scrollBoard],
  );
  useEffect(
    () =>
      writeCover.listen((k) => {
        if (k.shown) {
          revealWriting(true);
          return;
        }
        writeShown.current = undefined;
        // the keys went down: a scroll that stood in their room goes back to the end of the content (no blank band below it)
        const l = layoutRef.current;
        const vh = (d.viewportH.value > 0 ? d.viewportH.value : viewportHRef.current) - COLUMN_HEADER_H;
        const max = Math.max(0, (l?.totalHeight ?? 0) + scrollEndReserveRef.current - vh);
        if (!l || k.before <= 0 || d.scrollY.value <= max + 0.5) return;
        expectedY.value = max;
        scrollBoard(undefined, max, true, 'keyboardDown');
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- d, the refs and the SharedValues are stable
    [writeCover, revealWriting, scrollBoard],
  );
  useEffect(() => useTitleEdit.subscribe((st, prev) => (st.editingId !== prev.editingId ? revealWriting(false) : undefined)), [revealWriting]);
  useEffect(() => revealWriting(false), [layout, revealWriting]);

  // r14-gf5 (requirement 7): a new card without a selection into view (onAdd) – at once when this render's layout holds it, else
  // with the first layout that does (the store's write and the board's render may come after the create's promise). Only a card
  // not seen enough moves the board (onlyHidden, R14-GF5-B2): one in view leaves the start anchor as it was
  const pendingReveal = useRef<Id | undefined>(undefined);
  useLayoutEffect(() => {
    revealNewRef.current = (id: Id) => {
      const l = layoutRef.current;
      if (l && slotBoxOf(l, id)) revealItem(id, false, true);
      else pendingReveal.current = id;
    };
  });
  useEffect(() => {
    const id = pendingReveal.current;
    if (!id || !layout) return;
    if (!useAppStore.getState().items[id]) pendingReveal.current = undefined;
    if (!slotBoxOf(layout, id)) return;
    pendingReveal.current = undefined;
    revealItem(id, false, true);
  }, [layout, revealItem]);

  // r13-ts1 (N148 V500, TS1-E1/E2): the first character typed or pasted into the title of a card just created opens the details
  // – once per item (opensDetailsOnInput), the card chosen as a click chooses it (selectItem: the store and the address). Nothing
  // here touches the title edit (useTitleEdit): the details' title opens for editing only on markFresh or startInPanel, so focus,
  // caret and marking stay in the card's field; the details' title mirrors the draft as before. Only a title this scene holds counts
  // (titleFieldHere: the calendar's and the pinboard's fields write the same draft). TS1-E3a: under an overlay at the right the card
  // is revealed beside it, with the room after the last column that this needs (web).
  const typedOpen = useRef<Id | undefined>(undefined);
  const boardScrollX = d.scrollX;
  /**
   * GP1: whether the card `id` stays clear of the details about to open in the flow at the board's edge (core/layout/writeOver) –
   * its place in the window now: the web from its element, natively from the layout and the sideways scroll (the board then fills
   * the window beside the safe area).
   */
  const writeOverClear = useCallback(
    (id: Id): boolean => {
      const { width: w, height: h } = Dimensions.get('window');
      if (selectionPlacement('board', w, h) !== 'inflow') return false;
      let card: { left: number; width: number } | undefined;
      if (Platform.OS === 'web') {
        const r = scrollNode.current?.querySelector?.(`[data-itemid="${id}"]`)?.getBoundingClientRect();
        card = r ? { left: r.left, width: r.width } : undefined;
      } else {
        const l = layoutRef.current;
        const box = l ? slotBoxOf(l, id) : undefined;
        card = box ? { left: box.left - boardScrollX.value, width: box.width } : undefined;
      }
      return !!card && cardClearOfPanel(card, selectionEdgeNow(boardScene ?? 'board'), panelWidthNow('board'), w);
    },
    [boardScene, boardScrollX],
  );
  useEffect(
    () =>
      useTitleSession.subscribe((draft) => {
        const id = draft.id;
        if (id === undefined) return;
        const edit = useTitleEdit.getState();
        const s = useAppStore.getState();
        const here = titleFieldHere(edit, id, boardScene) ? id : undefined;
        if (!opensDetailsOnInput({ id: here, text: draft.text, saved: s.items[id]?.title, fresh: edit.freshId === id, openedFor: typedOpen.current })) return;
        typedOpen.current = id;
        // open already (they followed the new card when it was created): nothing opens, nothing moves
        if (s.selectedItemId === id) return;
        const end = overlayEndNow();
        if (end !== undefined) {
          besideOverlay.current = id;
          const l = layoutRef.current;
          const box = l ? slotBoxOf(l, id) : undefined;
          const viewW = sideViewW.current;
          // the room the reveal still lacks beyond the largest offset now (the sticky web board; natively it goes as far as it can)
          const more = STICKY && box ? revealRoom(box.left + box.width, sideRef.current, Math.min(viewW, end), viewW) : 0;
          if (more > 0) setOverlayRoom(overlayRoomRef.current + more);
        }
        // GP1 (Gebrauchsprobe 1.1-GL, GP-01): details about to open in the flow lie over the board while this title is written, where
        // the card stays clear of them – nothing under the caret moves (ui/inspector/writeOver); the same commit as the selection.
        // Details open already (another card's) keep the board beside them: it has made room before, nothing moves either way
        if (s.selectedItemId === undefined && writeOverClear(id)) useWriteOver.getState().hold(id);
        selectItem(id);
      }),
    [boardScene, selectItem, overlayEndNow, writeOverClear],
  );
  // GP1: the writing over the board ends with the title's session (Enter, Esc, the field left) or the details' close
  useEffect(() => {
    const end = () => {
      const held = useWriteOver.getState().id;
      if (held !== undefined && useTitleSession.getState().session?.itemId !== held) useWriteOver.getState().release();
    };
    const offSession = useTitleSession.subscribe(end);
    const offSelection = useAppStore.subscribe((s, prev) => {
      if (s.selectedItemId !== prev.selectedItemId && s.selectedItemId !== useWriteOver.getState().id) useWriteOver.getState().release();
    });
    return () => {
      offSession();
      offSelection();
      useWriteOver.getState().release();
    };
  }, []);
  /**
   * The board's own selection changed (SelectionKeeper, after its reveal): another card or none – the room goes with the details, and
   * a glide beside the overlay still running stops (the scroll-back of P11-B6 takes the offset from where it stands).
   */
  const onOwnSelection = useCallback((id: Id | undefined) => {
    if (besideOverlay.current !== undefined && besideOverlay.current !== id) besideOverlay.current = undefined;
    if (id !== undefined) return;
    cancelAnimationFrame(boardGlide.current);
    if (overlayRoomRef.current > 0) setOverlayRoom(0);
  }, []);

  // Corner button "Aktuelle KW" (r12s/p06, replaces "Heute" in the top bar): back to the current week, as before
  const onCurrentWeek = useCallback(() => scrollToWeek(useAppStore.getState().currentWeek), [scrollToWeek]);
  /**
   * r14-hw (Auftrag runde14-1.0.2-teil-d Paket HW, E43; Systemanalyse N2, N3): a week picked in the corner's „WOCHE“ (or the menu's
   * „Woche wählen …“) stands on top under the column heads. Nachbesserung (R14-HW-B5): one motion with „Aktuelle KW“ in the same
   * corner – where the loaded rows hold the week and a view's worth after it, it glides as „Aktuelle KW“ does (scrollToWeek: far
   * away a jump to one screen before it, then that screen gliding); a week beyond them stands there at once, as a week a view switch
   * hands the board (showWeek: the rows reach it first, the start position stays) – its rows come with the layout of that step.
   */
  const jumpToWeek = useCallback(
    (week: IsoWeek) => {
      const s = useAppStore.getState();
      const l = layoutRef.current;
      const win = { from: s.loadedFrom, to: s.loadedTo };
      const shown = !!l && l.rows[0]?.week === win.from && l.rows.at(-1)?.week === win.to && l.rows.some((r) => r.week === week);
      if (shown && windowForTop(win, week, Math.max(scrollAreaH.value, viewportHRef.current)) === win) scrollToWeek(week);
      else showWeek(week);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the refs and the SharedValues are stable
    [scrollToWeek, showWeek],
  );
  /** r14-hw: the week the board shows, for the picker's band (read when it opens – refs and SharedValues, no render). */
  const weekForPicker = useCallback(
    () => weekInViewNow() ?? useAppStore.getState().currentWeek,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- weekInViewNow reads refs and SharedValues only
    [],
  );
  const currentRow = weeks.indexOf(currentWeek);
  // keyboard: "Aktuelle KW" fades out under the focus – the focus goes on to the current week's KW label once its row is mounted
  // (P06-B3); the row lives inside the scroll area, so look there only
  const boardScrollRef = controller.scrollRef;
  const currentWeekFocus = useCallback((): HTMLElement | null => {
    const view = boardScrollRef.current as unknown as { getScrollableNode?: () => HTMLElement | null } | null;
    const node = view?.getScrollableNode?.();
    return node?.querySelector<HTMLElement>(`[data-focustarget="${CURRENT_KW_FOCUS_TARGET}"]`) ?? null;
  }, [boardScrollRef]);

  // Tastatur-Drag (appStore.keyboardLift): das gehobene Kasterl bleibt ganz im Bild – nach jedem Schritt und nach dem Ende
  // (Ablegen: am Ziel, Abbruch: zurück am Ursprung). Maßgeblich ist sein Slot im Layout, nicht nur die Woche: Zeilen sind oft
  // höher als der Viewport (eine angeschnittene Zielwoche zählte als sichtbar, das Kasterl lag darunter), und ein Schritt in
  // der Zelle zieht den Fokus nicht nach. Knapp und sofort gescrollt: der Fokus-Nachzug (useKeyboardShortcuts.web.ts) findet
  // das Kasterl schon im Bild und scrollt nicht dagegen. Nie während eines Zeiger-Drucks oder -Drags (ein Griff beendet das
  // Heben – dann scrollte es unter der Hand).
  const keyboardLift = useAppStore((s) => s.keyboardLift);
  useEffect(() => {
    const id = keyboardLift?.itemId ?? lastLiftId.current;
    lastLiftId.current = keyboardLift?.itemId;
    if (!id || !layout || d.phase.value !== PHASE_IDLE) return;
    const box = slotBoxOf(layout, id);
    const vh = viewport.height - COLUMN_HEADER_H;
    if (!box || vh <= 0) return;
    const y = revealScrollY(box, d.scrollY.value, vh, layout.totalHeight);
    // sideways too (r12s/p11, requirement 1 „Tastatur-Drag … auch waagrecht“): a step into a column beyond the edge scrolls it in
    const x = revealScrollX(box.left, box.width, d.scrollX.value, side, sideViewW.current);
    if (y === undefined && x === undefined) return;
    // wie scrollToWeek: expectedY mitführen, sonst hielte der Start-Anker das für Nutzer-Scroll
    if (y !== undefined) expectedY.value = y;
    scrollBoard(x, y, false, 'keyboardLift');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyboardLift]);

  // r12s/p11 (decision 4 (a)): no column is missing for lack of space any more – the hint „Zu wenig Platz“ in the top bar (Plan
  // §6.2, D8) and the store's boardOverflow/boardSpaceHidden are gone.

  // natively (SPLIT_AXES): a narrower content (a column removed, the window wider) leaves no sideways offset beyond its end – the
  // horizontal view is put back to the new end before the paint (the web's scroll area clamps scrollLeft itself)
  const sideMax = maxScrollX(side, viewW);
  useLayoutEffect(() => {
    if (!SPLIT_AXES || d.scrollX.value <= sideMax + 0.5) return;
    d.scrollX.value = sideMax;
    controller.scrollRefX.current?.scrollTo({ x: sideMax, y: 0, animated: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- d and the ref are stable
  }, [sideMax]);
  // r14-ks (E21): natively the horizontal view flashes its indicator when the board appears scrolling sideways and after every
  // change of the number of columns (all, and whole ones in view: the details open or close, the iPad turns) – the system's own
  // hint that more columns lie beside; the edge shadows stay the lasting hint. Web: the shadows only (no such call there)
  const flashKey = SPLIT_AXES && side ? `${columns.length}|${columnsThatFit(viewW, metrics)}` : '';
  useEffect(() => {
    if (!flashKey) return;
    controller.scrollRefX.current?.flashScrollIndicators?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the ref is the controller's; only a new count flashes
  }, [flashKey]);

  // the rows' body: as tall as the matrix on the UI thread (the relayout of a drag grows it without a React render)
  const bodyStyle = useAnimatedStyle(() => ({ height: totalHeight.value }));
  // the frozen KW column's edge shadow (r12s/p11) shows while content lies under it – like the heads' shadow, one SharedValue
  const edgeShadowStyle = useAnimatedStyle(() => ({ opacity: scrollX.value > 0.5 ? 1 : 0 }));
  // and at the right edge while columns lie beyond it (r12s/p11): at the start the board shows that it goes on – touch screens
  // draw no scroll bar. One SharedValue and the largest offset of this layout (a number)
  // the layout's own end: while a scroll-back holds the last sideways content (P11-B6) no column lies beyond the new end
  const endMax = layoutMax;
  const endShadowStyle = useAnimatedStyle(() => ({ opacity: scrollX.value < endMax - 0.5 ? 1 : 0 }), [endMax]);

  // Web touch at the sideways ends (Nachbesserung, P11-B11 „P04-B1 nachprüfen“): the board's surface – and since P11-B11 its cards
  // and checkboxes – takes pans in both axes (boardTouch). At offset 0 a swipe to the right has nothing to scroll; the browser then
  // took it as its back gesture and left the app (measured headless with touch, iPad 820 and touch 1024: 4 of 4 swipes from the gap,
  // a card or a checkbox; `overscroll-behavior-x: contain` here and `none` on html/body did not stop it, `pan-y` does). So the scroll
  // area allows only the direction that scrolls while it stands at an end: `pan-right pan-y` at the start (the finger moves left),
  // `pan-left pan-y` at the end – the touch-action of an element is intersected with its ancestors' up to the scroll area. Written
  // straight into the node when the offset reaches or leaves an end (a scroll listener, no render); a gesture already running keeps
  // its own. Browsers without the direction values (Safari, which has no such back gesture) ignore the value and keep `pan-x pan-y`.
  const endMaxRef = useRef(endMax);
  /** Re-reads the end the offset stands at (set while the guard is on). */
  const edgeGuard = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    endMaxRef.current = endMax;
    edgeGuard.current?.();
  }, [endMax]);
  useEffect(() => {
    if (!STICKY || !side || !hasLayout) return;
    const node = (controller.scrollRef.current as unknown as { getScrollableNode?: () => HTMLElement | null } | null)?.getScrollableNode?.();
    if (!node) return;
    let edge = '';
    const apply = () => {
      const left = node.scrollLeft;
      const next = left <= 0.5 ? 'start' : left >= endMaxRef.current - 0.5 ? 'end' : 'between';
      if (next === edge) return;
      edge = next;
      node.style.touchAction = next === 'start' ? 'pan-right pan-y' : next === 'end' ? 'pan-left pan-y' : '';
    };
    apply();
    edgeGuard.current = apply;
    node.addEventListener('scroll', apply, { passive: true });
    return () => {
      edgeGuard.current = null;
      node.removeEventListener('scroll', apply);
      node.style.touchAction = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the node is the scroll area's; a new end comes through the ref
  }, [side !== null, hasLayout]);
  // the rule that switches the CSS glides off for the commit of a new column order (data-colfreeze, r12s/p12)
  useEffect(() => ensureFreezeRule(), []);
  // r14-gl1 (Schritt 1): the rule that gives the cards' body and checkbox both axes while the root says the board scrolls sideways
  useEffect(() => ensureSidewaysTouchRule(), []);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    // open items: an appointment never counts as done (R13-U6-B2)
    for (const it of Object.values(items)) if (!shownDone(it)) c[it.columnId] = (c[it.columnId] ?? 0) + 1;
    return c;
  }, [items]);

  // r14-ws (E36 4): the row the chosen card stepped into stays mounted while the card stands there – quick steps run ahead of the
  // window of rows (it follows the scroll as a transition), and the card would vanish in a row not mounted yet (measured: 3 frames
  // without it in five steps at 60 ms). Set with the step's render; one row more at most, until the card moves on or is let go.
  if (stepNow) stepPin.current = { id: stepNow.id, week: stepNow.to.week };
  const visible = useMemo(() => {
    if (!layout) return new Set<IsoWeek>();
    const bands = layout.rows.map((r) => ({ week: r.week, top: r.top, height: r.height }));
    const pin = stepPin.current;
    const s = useAppStore.getState();
    const stepped = pin && s.selectedItemId === pin.id && s.items[pin.id]?.week === pin.week ? pin.week : undefined;
    const withStep = (rows: Set<IsoWeek>): Set<IsoWeek> => (stepped !== undefined ? rows.add(stepped) : rows);
    const span = window ? spanOfWeeks(bands, window[0], window[1]) : null;
    if (!span) {
      // noch kein Scroll gemeldet: Zeilen um den Start-Anker (aktuelle Woche bzw. gemerkte Lage), nie ein leerer Ausschnitt
      return withStep(new Set(visibleRows(bands, anchorTop(layout, currentWeek, startWeek) ?? 0, Math.max(1, viewport.height), pinnedRow, 1)));
    }
    const [first, last] = span;
    const scrollTop = bands[first]?.top ?? 0;
    const h = (bands[last]?.top ?? 0) + (bands[last]?.height ?? 0) - scrollTop;
    return withStep(new Set(visibleRows(bands, scrollTop, Math.max(1, h), pinnedRow, 1)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stepNow: the step's render (the pin is read with it)
  }, [layout, window, pinnedRow, currentWeek, viewport.height, startWeek, stepNow]);
  useLayoutEffect(() => {
    mountedRows.current = visible;
  }, [visible]);

  // Platzhalter nur an die Zeile des gehobenen Kasterls: beim Heben rendert genau diese eine WeekRow (memo der übrigen hält)
  const ghostWeek = ghostItemId ? items[ghostItemId]?.week : undefined;
  // r14-wt (E37): every week's joint is the same line – the last past week no longer closes the past band in its own tone (r12s/p07)

  // the heads: natively above the scroll area as before (sliding by −scrollX while the board scrolls sideways), in the web its
  // sticky top strip (r12s/p11)
  const header = layout ? (
    <ColumnHeader
      columns={columns}
      counts={counts}
      cellX={layout.cellX}
      columnWidth={layout.columnWidth}
      kwWidth={layout.kwColumnWidth}
      margin={metrics.margin}
      touch={touch}
      theme={theme}
      scrollAreaH={scrollAreaH}
      currentRow={currentRow}
      currentLabel={weekLabel(currentWeek)}
      onCurrentWeek={onCurrentWeek}
      currentWeekFocus={currentWeekFocus}
      weekInView={weekForPicker}
      onPickWeek={jumpToWeek}
      scrollEndReserve={scrollEndReserve}
      motion={motion}
      onColumnDrop={onColumnDrop}
      frozen={frozen}
      scrollRef={controller.scrollRef}
      scrollRefX={controller.scrollRefX}
      side={side}
      viewW={viewW}
      headRoom={STICKY ? headRoom : undefined}
    />
  ) : null;

  // the rows' body, as tall as the matrix on the UI thread (relayout during a drag grows it without a React render); natively as
  // wide as the content of the horizontal view that holds it (its children are all placed absolutely)
  const body = layout ? (
    <Animated.View style={[bodyStyle, SPLIT_AXES ? { width: side ? side.contentWidth : boardWidth } : null]} {...bodyMark(frozenLeft)}>
      {/* Lanes auf dem Tisch: je Spalte eine Bahn in `lane` mit 1-px-Kanten; die KW-Spalte bleibt auf `ground` */}
      {layout.cellX.map((x, i) => (
        <LaneStrip key={columns[i]?.id ?? i} left={x} width={layout.columnWidth} theme={theme} totalHeight={totalHeight} motion={motion.of(columns[i]?.id ?? `lane-${i}`)} />
      ))}
      {layout.rows.map((row, i) =>
        visible.has(row.week) ? (
          <WeekRow
            key={row.week}
            row={row}
            rowIndex={i}
            cellX={rowCellX ?? layout.cellX}
            columnWidth={layout.columnWidth}
            kwWidth={layout.kwColumnWidth}
            columns={columns}
            items={items}
            timeRanges={timeRanges}
            theme={theme}
            density={density}
            isCurrent={row.week === currentWeek}
            isPast={compareWeeks(row.week, currentWeek) < 0}
            yearOf={yearOutside(row.week, currentWeek) ? currentWeek : undefined}
            frozen={frozen}
            fadeIn={fadeIn}
            fadeIds={appearing}
            stepFrom={stepNow && stepNow.to.week === row.week ? stepNow.start : undefined}
            placeholderId={ghostWeek === row.week ? ghostItemId : undefined}
            controller={controller}
            motion={motion}
            onSelect={selectItem}
            onMeasured={onMeasured}
            onAddItem={onAdd}
            addFaces={addFaces}
            onDeselect={onDeselect}
            carries={row.week === currentWeek ? carries : undefined}
            folds={folding.folds.get(row.week)}
          />
        ) : null,
      )}
    </Animated.View>
  ) : null;
  /** Height of the visible rows below the heads (the edge shadows' strips). */
  const edgeH = Math.max(0, viewport.height - COLUMN_HEADER_H - bars.bottom);
  /** Touch (r13-u0): the room below the last row (scrollEndReserve); the same height in every state. */
  const fabReserve = touch ? <View style={{ height: scrollEndReserve }} /> : null;

  return (
    // r14-gl1: web – `data-boardsideways` while the board scrolls sideways (Schritt 1, boardTouch ensureSidewaysTouchRule) and
    // `data-boardpanel`, the panel width this layout is for (G-E8 Weg b: it lags the hull until the hull stands)
    <View ref={rootRef} style={[styles.wrap, { backgroundColor: theme.c.ground }]} onLayout={onLayout} {...boardRootMark(frozen, deferredInspector)}>
      <SelectionKeeper hasLayout={layout !== null} hideDone={hideDone} hiddenColumnIds={settings.hiddenColumnIds} widthKey={boardWidth} onReveal={revealItem} onDeselect={onDeselect} onOwn={onOwnSelection} onShown={onSceneShown} />
      <DocDropSurfaceHost snapshot={docSnapshot} />
      {/* r14-al1 (E47): Esc lets the chosen area go – its own child, so the choice renders only it */}
      <ChosenAreaEscape />
      {touch ? <FabSceneCloser onHide={closeFab} /> : null}
      {layout ? (
        <>
          {STICKY ? <BarLane rows={layout.rows} visible={visible} currentWeek={currentWeek} theme={theme} headRoom={headRoom} /> : header}
          <NativeScrollWrap gesture={controller.scrollNative}>
            <Animated.ScrollView
              ref={controller.scrollRef}
              // web: the ground only inside the padding box – the bar's lane shows the rows' tones drawn behind it (BarLane,
              // R13-GK1-G3), the scroll area stays opaque where it scrolls
              {...SCROLL_AREA_LANE}
              onScroll={controller.scrollHandler}
              onScrollBeginDrag={markUserScrolled}
              onMomentumScrollBegin={markUserScrolled}
              scrollEventThrottle={16}
              // r14-gf5 (requirement 3, N214-2, N215-4): with the keyboard up the default „never“ swallowed the first press on a
              // button inside (the shown „+ Aufgabe“ of a second new item, the preview); a press beside the buttons still ends the
              // title (released on the scroll view, and cardTap's consumeDismissTap/endEditForTap)
              keyboardShouldPersistTaps="handled"
              style={[styles.scroll, { backgroundColor: theme.c.ground }, scrollAreaStyle(side), NO_SCROLL_ANCHOR]}
              contentContainerStyle={[{ minHeight: layout.totalHeight + SCROLL_INSET_TOP, backgroundColor: theme.c.ground }, STICKY && side ? { width: side.contentWidth } : null, STICKY ? CLIP_X : null]}
            >
              {/* web: the heads as the scroll area's sticky top strip (r12s/p11) */}
              {STICKY ? <View style={STICKY_HEAD}>{header}</View> : null}
              {/* the frozen KW column's right edge (r12s/p11): a soft shadow while content lies under it, like the heads' shadow */}
              {STICKY && side ? (
                <View style={[FROZEN_EDGE, { left: side.frozenLeft }]}>
                  <Animated.View style={[styles.edgeShadow, { height: edgeH, boxShadow: theme.c.stickyShadowX }, edgeShadowStyle]} />
                </View>
              ) : null}
              {/* the right edge (r12s/p11): the same soft shadow while columns lie beyond it – the board goes on there */}
              {STICKY && side ? (
                <View style={[FROZEN_EDGE, { left: viewW }]} {...EDGE_END_MARK}>
                  <Animated.View style={[styles.edgeShadowEnd, { height: edgeH, boxShadow: theme.c.stickyShadowXEnd }, endShadowStyle]} />
                </View>
              ) : null}
              {STICKY ? (
                <>
                  {body}
                  {fabReserve}
                </>
              ) : (
                // natively (P11-B9): the matrix in a horizontal view inside the vertical one – a swipe sideways scrolls it, one up or
                // down the vertical one (the pattern of a horizontal list in a vertical one). Held still at both ends (no bounce: the
                // lanes would come off the frozen KW column). r14-ks (E21): the indicator is on so the flash after a change of the
                // columns can draw it (flashScrollIndicators) – it stands at the foot of the matrix, so the right edge's shadow stays
                // the hint that the board goes on. Always there, scrolling only while the content is wider – a board that starts or
                // stops scrolling sideways keeps its rows and cards mounted.
                <NativeScrollWrap gesture={controller.scrollNativeX}>
                  <Animated.ScrollView
                    ref={controller.scrollRefX}
                    {...SCROLL_AREA}
                    horizontal
                    onScroll={controller.scrollHandlerX}
                    onScrollBeginDrag={markUserScrolled}
                    onMomentumScrollBegin={markUserScrolled}
                    scrollEventThrottle={16}
                    // r14-gf5 (requirement 3): as the vertical one – a press on a button inside counts at once with the keyboard up
                    keyboardShouldPersistTaps="handled"
                    scrollEnabled={side !== null}
                    bounces={false}
                    overScrollMode="never"
                    showsHorizontalScrollIndicator
                    contentContainerStyle={{ width: side ? side.contentWidth : boardWidth }}
                  >
                    {body}
                  </Animated.ScrollView>
                </NativeScrollWrap>
              )}
              {STICKY ? null : fabReserve}
              {/* r14-gf16: natively the keyboard's room – as tall as it covers the board, laid out on the UI thread (no render) */}
              {STICKY ? null : <Animated.View style={writeRoom} />}
            </Animated.ScrollView>
          </NativeScrollWrap>
          {/* natively (P11-B9) the edge shadows lie over the board, fixed: at the KW column's edge (cast to the right from a strip over
              the KW column, like the heads' shadow cast downwards) and at the right edge (an inner shadow of a strip inside the board:
              a strip beyond the edge could be cut away by the screen's clip on Android) */}
          {!STICKY && side ? (
            <>
              <Animated.View style={[styles.nativeEdge, { left: side.frozenLeft - EDGE_STRIP, height: edgeH, boxShadow: theme.c.stickyShadowX }, edgeShadowStyle]} />
              <Animated.View style={[styles.nativeEdge, { left: viewW - EDGE_STRIP, height: edgeH, boxShadow: theme.c.stickyShadowXEndInset }, endShadowStyle]} />
            </>
          ) : null}
          {/* r13-u12: the bar of the multiple choice at the place of the „+“ (with the mouse there is none) – its own child */}
          <BoardBottom
            theme={theme}
            insetBottom={insetBottom}
            extraBottom={bars.bottom}
            right={FAB_RIGHT + bars.right}
            fab={
              touch ? (
                <CreateFab
                  ref={fabRef}
                  theme={theme}
                  columns={columns}
                  sheet={newSheet}
                  insetBottom={insetBottom}
                  extraBottom={bars.bottom}
                  barRight={bars.right}
                  fadeStyle={fabFade}
                  yieldToArea
                />
              ) : null
            }
          />
        </>
      ) : null}
    </View>
  );
}

/**
 * Web: the scroll content clips sideways (r12s/p11) – a column dragged past the last place (COLUMN_DRAG_OVERSHOOT) must not grow
 * the scroll range. `clip`, not `hidden`: it makes no scroll container, so the sticky heads and KW cells keep their scroll area.
 */
const CLIP_X = (STICKY ? { overflowX: 'clip' } : {}) as object;
/**
 * r14-gl3 part E (DS-1): web – no scroll anchoring in the board's scroll area. The room of the compartments row („Spalten
 * bearbeiten“) is the one change in the flow above the rows (they are placed absolutely, their moves by `top` and transform
 * suppress anchoring anyway); Chrome would answer it by scrolling the same amount on, so the row stayed under the grown head.
 * The rows move down by the room instead – as in a browser without scroll anchoring (Safari, nicht verifiziert).
 */
const NO_SCROLL_ANCHOR = (STICKY ? { overflowAnchor: 'none' } : {}) as object;
/** Web mark of the rows' body (r12s/p11): the frozen width for the focus scroll margins (ensureScrollMarginRule), 0 without. */
const bodyMark = (frozenLeft: number): object => (STICKY ? { dataSet: { boardbody: String(Math.round(frozenLeft)) } } : {});
/**
 * Web (r12s/p11): anchor of the frozen KW column's edge shadow – no size, held by the browser at the column's right edge just
 * below the head strip, above the rows (their body is one stacking layer), below the heads.
 */
const FROZEN_EDGE = (STICKY ? { position: 'sticky', top: COLUMN_HEADER_H, width: 0, height: 0, alignSelf: 'flex-start', zIndex: 2, pointerEvents: 'none' } : {}) as object;
/** Width of the transparent strip left of the edge that casts the shadow (more than 2 × |spread| of stickyShadowX). */
const EDGE_STRIP = 24;
/** Web mark of the right edge's shadow anchor (tests). */
const EDGE_END_MARK = (STICKY ? { dataSet: { edgeend: '1' } } : {}) as object;
/** The card a create command starts from on the board: a dated item in a shown column (its cell and compartment), else none. */
function boardAnchor(s: AppState, id: Id | undefined, columnIds: readonly Id[]): CreateAnchor | undefined {
  const it = id ? s.items[id] : undefined;
  if (!it || !it.week || !columnIds.includes(it.columnId)) return undefined;
  const slotId = effectiveSlotId(it, cellSourceOf(s.columns, it.columnId, it.week, s.today));
  return { week: it.week, columnId: it.columnId, ...(slotId === undefined ? {} : { slotId }) };
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  scroll: { flex: 1 },
  // R13-GK1-G3: behind the scroll area at its right edge, under the heads' strip clipped away; it takes no press
  barLane: { position: 'absolute', right: 0, bottom: 0, overflow: 'hidden', pointerEvents: 'none' },
  barLaneRow: { position: 'absolute', left: 0, right: 0 },
  barLaneJoint: { position: 'absolute', left: 0, right: 0, bottom: 0, height: WEEK_JOINT_PX },
  lane: { position: 'absolute', top: 0, borderLeftWidth: 1, borderRightWidth: 1, pointerEvents: 'none' },
  edgeShadow: { position: 'absolute', left: -EDGE_STRIP, top: 0, width: EDGE_STRIP, pointerEvents: 'none' },
  // right of the right edge (clipped by the content, which ends there at the largest offset), casting to the left
  edgeShadowEnd: { position: 'absolute', left: 0, top: 0, width: EDGE_STRIP, pointerEvents: 'none' },
  // natively (P11-B9): a strip over the board, below the heads (they stand above the scroll view)
  nativeEdge: { position: 'absolute', top: COLUMN_HEADER_H, width: EDGE_STRIP, pointerEvents: 'none' },
});
