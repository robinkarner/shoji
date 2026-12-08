// Ablage-Chip (Plan §6.4): kleines Kasterl in Spaltenfarbe, ziehbar in den Kalender. Am Touch 44 px hoch (Plan §7.2
// Touch-Ziel). r14-ks (E22, Robin N236, ADR 0024): kein Griff mehr – der ganze Chip hebt, mit der Maus ab 4 px (Zeiger „grab“),
// nativ und im Mobile-Web nach dem Halten; im Mobile-Web scrollt ein Wischen darüber die Ablage in beiden Achsen (touch-action
// pan-x pan-y), ab dem Heben hält der Hörer am Chip die Seite still (holdPageScroll.ts).
// Erledigt: durchgestrichen in ink2 mit rundem good-Haken (Entscheidung 10).
// Checkbox (r12s/p04): always at the end of the chip, a sibling of its button and gesture area – a press on it toggles done
// and never selects or lifts the chip. r13-u6 (U-E10): an appointment shows the quiet calendar sign there (EventMark, same box,
// same text reserve), never a target – a press there is the chip's; on a past week it reads quieter (ink2, no strike).
// Tipp wie am Block (D4): Loslassen ohne Bewegung, ohne Zeitgrenze; am Touch ein leiser Druck-Zustand (D5). r13-kd3 (KD-E3 A):
// the block's tap rule (blockTap.ts) – one click selects, shows the card and opens the title in the chip (the field in the text's
// place; in the tray sidebar the chip grows with its lines, in the tray row it keeps its height); before, the chip had no field
// and a double click wrote in the card.
// Hover (KAL-16, nur Web mit Maus): leiser Zustand wie am Kasterl – Fläche bleibt, Rahmen borderStrong, Schatten shadow2; nur der
// ein- bzw. austretende Chip rendert, während eines Drags und beim Anlegen per Zug nie (selectHovered).
// r13-kd6a (KD6a requirement 2): sorting in the tray – a chip with a place in a pack (pack, slot, its column group lo–hi) reports its
// size (onPackSize, the outer view; the calendar derives the pack's rest layout from the sizes, trayPackGeometry) and springs to the
// offset of its slot whenever the controller writes new ones (drag.trayShift, once per slot change) – the outer view moves, so the
// checkbox moves with the chip; never a render while the slot changes. The rest of KD6a: the source carries the insertion mark (2 px
// in the column's colour beside its landing place, requirement 1); after a sorting drop the offsets rebase onto the new layout
// (springShift, TrayShift.rebase); lifted by the keyboard (Space, trayKeyboard.ts) the chip is raised like the board's card.
// r14-gk (E41, Robin N293: „Das sind halt einfach Einträge“): a chip carries no corner dots (r14-gp had them beside its circle) –
// beside the grid and in the drawer, with the mouse and at the touch; hovering shows its frame alone, as before r14-gp.

import { memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { type LayoutChangeEvent, Platform, type StyleProp, StyleSheet, type TextStyle, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedRef, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';
import { useStore } from 'zustand';

import { shownDone } from '@/core/domain/doneFilter';
import { dragDuration, estimateSpoken, estimateText } from '@/core/domain/duration';
import { isEvent } from '@/core/domain/itemKind';
import { plural } from '@/core/domain/plural';
import { NOTE_SIGN_SPOKEN } from '@/core/domain/shortNote';
import { ROUTINE_NOTE_TEXT } from '@/core/recurrence/face';
import type { CategoryColorKey, Id, Item } from '@/core/domain/types';
import { chipCheckboxGeometry, chipMinWidth, chipTextReserve, SMALL_CHECKBOX_HIT_MOUSE } from '@/core/layout/cardCheckbox';
import { MARK_NONE, MARK_TRAIL } from '@/core/layout/trayReflow';
import { CAL_TRAY } from '@/core/physics/calendarHit';
import { TAP_ANY_DURATION_MS } from '@/core/physics/springs';
import { useMountProbe, useRenderProbe } from '@/dev/renderProbe';
import type { TitleZone } from '@/core/layout/titlePress';
import { toggleDoneFromView } from '@/ui/board/cardTap';
import type { TitleZoneTarget } from '@/ui/board/InlineTitle';
import { anchorOf } from '@/ui/board/popupFocus';
import { PAN_BOTH } from '@/ui/board/boardTouch';
import { useDocCount } from '@/ui/board/CardView';
import { useLineLevel } from '@/ui/board/lineRoom';
import { Text } from '@/ui/common/AppText';
import { Checkbox } from '@/ui/common/Checkbox';
import { DOC_CLIP_SIZE, DocClip, docClipWidth } from '@/ui/common/DocClip';
import { DurationSign, estimateWidth } from '@/ui/common/DurationSign';
import { labelNameLeast, LabelTag, useShownLabel, useShownShade } from '@/ui/common/LabelTag';
import { labelWidth } from '@/ui/common/measureText';
import { NoteSign } from '@/ui/common/NoteSign';
import { ringedMark, selectionRing } from '@/ui/common/selectionSign';
import { struckStyle } from '@/ui/common/struckText';
import { useShownText } from '@/ui/common/useShownText';
import { EVENT_MARK_LABEL, EventMark, usePastEvent } from '@/ui/common/EventMark';
import { controlSize } from '@/ui/common/IconButton';
import { isDragActive, useDragShared } from '@/ui/drag/DragContext';
import { grabMark } from '@/ui/drag/grabCursor';
import { useHoldPageScroll } from '@/ui/drag/holdPageScroll';
import { KEEP_OPEN_TOUCH } from '@/ui/inspector/keepOpen';
import { useAppStore } from '@/ui/state/appStore';
import { useTitleEdit } from '@/ui/state/itemUi';
import { useRoutineCircle, useRoutineNote } from '@/ui/state/routineView';
import { useShownNoteKind } from '@/ui/state/seriesNotes';
import { useStageAdvance } from '@/ui/board/stageArrow';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { handleBlockTap } from './blockTap';
import { hoverHandlers, pressIn, pressOut, SceneInlineTitle } from './DayColumn';
import { type MeasurableView, registerCardAnchor } from './detailCardState';
import { useShiftStyle } from './listShift';
import { TAP_SLOP_PX } from './tapPress';
import { TrayGroupHead } from './trayReveal';
import { useTrayKeyboard } from './trayKeyboard';
import { type CalendarDragController, type DragSource, selectHovered } from './useCalendarDrag';

/** Feste Chiphöhe: Maus 32, Touch 44 (Touch-Ziel); die Reihenlogik der Ablage rechnet damit. */
export const TRAY_CHIP_H = 32;
export const TRAY_CHIP_H_TOUCH = 44;

const TRAY_SOURCE: DragSource = { kind: CAL_TRAY };

/** r13-kd6a (requirement 1): the insertion mark – 2 px in the column's colour in the gap beside the landing place. */
const MARK_PX = 2;
/** The gap between two chips of the tray (sidebar group and row); the packs are laid out with it (trayPackGeometry). */
export const TRAY_GAP = 6;
/** r13-u2 (U-E6): a chip in the tray sidebar shows up to this many title lines, then „…“. */
const SIDEBAR_CHIP_LINES = 6;
/** The chip's border (styles.chip), inside which its open title's surroundings are laid out (r14-tz). */
const CHIP_BORDER = { left: 3, top: 1 };
/** Room for the checkbox at the end of the chip (r12s/p04). */
const CHIP_TEXT_RESERVE = chipTextReserve();
/** The chip's widest (not filling its row), its gaps, its left padding; what of its width is not the line's: edges and paddings. */
const CHIP_MAX_W = 220;
const CHIP_GAP = 6;
const CHIP_PAD_LEFT = 10;
const CHIP_INSET = 3 + 1 + CHIP_PAD_LEFT + CHIP_TEXT_RESERVE;
/** Web, r13-kd3: a press on the chip beside its open title does not take the field's focus (as the block, keepEditorFocus). */
const KEEP_FIELD_FOCUS = {
  onMouseDown: (e: { target?: unknown; preventDefault?: () => void }) => {
    const tag = (e.target as { tagName?: string } | null)?.tagName;
    if (tag !== 'TEXTAREA' && tag !== 'INPUT') e.preventDefault?.();
  },
};

export interface TrayChipProps {
  item: Item;
  colorKey: CategoryColorKey;
  theme: Theme;
  drag: CalendarDragController;
  onSelect: (id: Id) => void;
  defaultDuration: number;
  /** Oberkante in der Ablage (Reihen zählen für „+ n weitere“). */
  onRowY?: (id: Id, y: number) => void;
  /** Gepinnte Quelle eines laufenden Drags: montiert, aber unsichtbar außerhalb der Ablage. */
  hidden?: boolean;
  /** Unter der dritten Reihe abgeschnitten (bis „+ n weitere“): montiert für die Messung, aber nicht erreichbar. */
  clipped?: boolean;
  /** Volle Breite statt höchstens 220 px (Ablage als Seitenleiste am breiten Bildschirm). */
  fill?: boolean;
  /**
   * r13-kd6a: the chip's place for sorting – its pack (useCalendarDrag trayPacks), its slot there, its column group [lo, hi);
   * missing = it does not sort. onPackSize reports its size (onLayout of the outer view, on every size change).
   */
  pack?: string;
  slot?: number;
  lo?: number;
  hi?: number;
  /** r13-kd6a (R13-KD6A-B3): the scroll container the pack lies in (TRAY_SCROLL_* of useCalendarDrag). */
  scroll?: number;
  onPackSize?: (pack: string, id: Id, width: number, height: number) => void;
  /** r14-kr2: the chip of a new element has opened its title – it comes into view in the list, its group's first with the head (trayReveal.ts). */
  onFresh?: (chip: View | null, head: View | null) => void;
}

/**
 * Fokus (Tab) und Enter: useKeyboardShortcuts.web.ts liest data-itemid (wie am Kasterl); data-calhover für Tests (KAL-16).
 * r13-kd6a: data-traychip = the pack of a chip that sorts (Space lifts it there by the keyboard), data-traylifted (lifted so).
 */
function webDataSet(itemId: Id, hovered: boolean, pack: string | undefined, keyLifted: boolean, shade: number, grab: boolean, ringed: boolean): object {
  return { dataSet: { itemid: itemId, calhover: hovered ? 'true' : 'false', shade: String(shade), ...(pack ? { traychip: pack } : {}), ...(keyLifted ? { traylifted: 'true' } : {}), ...grabMark(grab), ...ringedMark(ringed) } };
}

function TrayChipImpl({ item, colorKey, theme, drag, onSelect, defaultDuration, onRowY, hidden, clipped, fill, pack, slot, lo, hi, scroll, onPackSize, onFresh }: TrayChipProps) {
  useRenderProbe('TrayChip');
  useMountProbe('TrayChip');
  // r12c/p16b1: the paperclip with the number after the title (a primitive – linking renders this chip alone)
  const docCount = useDocCount(item.id);
  // r13-u11: its column's label after the title; r13-kd3 (requirement 9, KV-14, V399): with its name, which gives way first down to
  // the symbol where the chip is short (LabelTag)
  const label = useShownLabel(item);
  // r13-g19 (G19-E1): the fill in the shade of that category (a number: only a change of this chip's tone renders it)
  const shade = useShownShade(item);
  // r13-g31 (G31-E3): the sign of a short note before the paperclip (a boolean; the tooltip reads the text at hover)
  const noted = useShownNoteKind(item) !== undefined;
  // R13-KB2-B1 (KB2-E2): a week item's state in a skipped or ended week, spoken as at the board's card (a primitive per subscription)
  const weekNote = useRoutineNote(item.recurrenceId, item.week);
  // r13-u8 (U8 requirement 8): the arrow of an open task of a project column (Ablage like a block)
  const advance = useStageAdvance(item.id);
  // nur activeId und die Id in den Mapper (nicht den ganzen Drag-Kontext: sonst wachte jeder Chip bei jedem Drag-Frame auf)
  const { activeId, phase } = useDragShared();
  const itemId = item.id;
  const ref = useAnimatedRef<Animated.View>();
  const sorts = pack !== undefined && slot !== undefined && lo !== undefined && hi !== undefined && slot >= lo && slot < hi;
  // r14-kl (requirement 4): a week item of a series asks before the delete bar deletes it
  const series = !!item.recurrenceId;
  const source = useMemo<DragSource>(() => {
    const own = sorts && pack !== undefined && slot !== undefined && lo !== undefined && hi !== undefined ? { kind: CAL_TRAY, tray: { pack, slot, lo, hi, scroll: scroll ?? 0 } } : TRAY_SOURCE;
    return series ? { ...own, asks: true } : own;
  }, [sorts, pack, slot, lo, hi, scroll, series]);
  // r13-kd3: the title open in the chip (one click, blockTap.ts) – its drawn lines while it writes go to the pan (a press on them is
  // the text's, U-E8), and the tap is blocked meanwhile (a click into the field sets the caret), as at the block
  const editing = useTitleEdit((st) => st.editingId === item.id);
  const stopEdit = useTitleEdit((st) => st.stop);
  const textZone = useSharedValue<TitleZone | null>(null);
  const tapBlocked = useSharedValue(0);
  useEffect(() => {
    tapBlocked.set(editing ? 1 : 0);
  }, [editing, tapBlocked]);
  // r13-kd7 (KV-10 row 4): into the hour grid it takes its estimate, else the default (dragDuration)
  const dur = dragDuration(item, defaultDuration);
  const pan = useMemo(() => drag.makeDragGesture(item.id, ref, dur, source, textZone), [drag, item.id, ref, dur, source, textZone]);
  // r13-kd6a: the offset of this chip's slot while its pack sorts (one SharedValue in the closure, L-02; listShift.ts); the chip's
  // own pack and slot are plain values
  const trayShift = drag.trayShift;
  const packId = pack ?? '';
  const packSlot = slot ?? -1;
  const shiftStyle = useShiftStyle(trayShift, packId, packSlot);
  // r13-kd6a (requirement 1): the insertion mark at this chip while it is the source of a sort shown away from its slot – before
  // its landing place (top / left) or, MARK_TRAIL, after it (moved by the chip's size plus the gap); it moves with the chip
  const stack = !!fill;
  const markStyle = useAnimatedStyle(() => {
    const s = trayShift.value;
    const on = packSlot >= 0 && s.pack === packId && s.src === packSlot && s.mark !== MARK_NONE;
    const step = on && s.mark === MARK_TRAIL ? s.markShift : 0;
    return { opacity: on ? 1 : 0, transform: stack ? [{ translateY: step }] : [{ translateX: step }] };
  });
  // r13-kd6a (requirement 3): lifted by the keyboard (Space) – raised like the board's card lifted at its place
  const keyLifted = useTrayKeyboard((s) => s.itemId === itemId);
  // Chip verschwindet mitten im eigenen Drag (Wochenwechsel der Ablage, gelöscht): im Web käme kein Cancel – Abbruch anfordern
  const releaseSource = drag.releaseSource;
  useEffect(() => {
    const id = itemId;
    return () => scheduleOnUI(releaseSource, id);
  }, [releaseSource, itemId]);
  // Hover (KAL-16): abgebaut (Wochenwechsel der Ablage, platziert) hinterlässt der Chip keinen Hover-Rest
  const hovered = useStore(drag.ui, (s) => selectHovered(s, itemId));
  const hoverOut = drag.hoverOut;
  useEffect(() => () => hoverOut(itemId), [hoverOut, itemId]);
  const hoverProps = useMemo(() => hoverHandlers(itemId, drag), [itemId, drag]);
  const touch = drag.isTouch;
  const pressed = useSharedValue(0);
  // the chosen chip wears the selection's ring (r14-ma1 1a: until then none, only the block did); native: it is the view the detail
  // card stands at
  const selected = useAppStore((s) => s.selectedItemId === itemId);
  useEffect(() => {
    if (Platform.OS === 'web' || !selected) return;
    return registerCardAnchor(itemId, () => ref.current as unknown as MeasurableView | null);
  }, [selected, itemId, ref]);
  const tap = useMemo(
    () =>
      Gesture.Tap()
        .maxDuration(TAP_ANY_DURATION_MS)
        .maxDistance(TAP_SLOP_PX)
        .runOnJS(true)
        .onTouchesDown((_e, manager) => {
          if (tapBlocked.value === 1) manager.fail();
        })
        .onBegin(() => {
          if (touch) pressIn(pressed);
        })
        .onFinalize(() => {
          if (touch) pressOut(pressed);
        })
        .onEnd((e, ok) => {
          // r13-kd3: the block's tap rule; the tap pairs only with a tap on this chip (registerTap by id)
          if (ok) handleBlockTap(item.id, e.absoluteX, e.absoluteY, onSelect, { chip: true });
        }),
    [item.id, onSelect, touch, pressed, tapBlocked],
  );
  const zoneTarget = useMemo<TitleZoneTarget>(
    () => ({
      shared: textZone,
      // natively the delete question stands at the chip (U-E9)
      anchor: (done) => {
        const node = ref.current as unknown as View | null;
        if (node && typeof (node as { measureInWindow?: unknown }).measureInWindow === 'function') anchorOf(node, (rect) => done(rect));
        else done();
      },
      // r14-tz (E56): the field is the chip's own child – its measured box is the text's place (until r14-tz none natively: every
      // press beside the caret dragged the chip)
      native: (field) => (field ? { left: field.x, top: field.y, width: field.width, height: field.height } : { left: 0, top: 0, width: 0 }),
      touch,
      border: CHIP_BORDER,
    }),
    [textZone, ref, touch],
  );
  const grip = drag.mode === 'grip';
  // r14-ks (E22): the whole chip lifts in every input mode (in the mobile web after the hold, as natively)
  const gesture = useMemo(() => Gesture.Exclusive(pan, tap), [pan, tap]);
  const style = useAnimatedStyle(() => ({ opacity: activeId.value === itemId ? 0.35 : 1, transform: [{ scale: 1 - 0.03 * pressed.value }] }));
  const wash = useAnimatedStyle(() => ({ opacity: 0.07 * pressed.value }));
  // the checkbox beside the chip dims with it while it is the drag source
  const checkAnim = useAnimatedStyle(() => ({ opacity: activeId.value === itemId ? 0.35 : 1 }));
  const checkHit = controlSize(SMALL_CHECKBOX_HIT_MOUSE, touch);
  const check = chipCheckboxGeometry(checkHit);
  // R13-KD6A-B1: on the web onLayout reports whole pixels (offsetWidth) while CSS lays out fractions – the pack's rest layout and
  // its line breaks need the fractions, so the size comes from the element's rectangle there (the offset is a translation only)
  const outerRef = useRef<View>(null);
  // r14-kr2: before the paint – the new chip and its card never show outside the view first
  const groupHead = useContext(TrayGroupHead);
  useLayoutEffect(() => {
    if (editing && useTitleEdit.getState().freshId === itemId) onFresh?.(outerRef.current, groupHead?.current ?? null);
  }, [editing, itemId, onFresh, groupHead]);
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { y } = e.nativeEvent.layout;
      let { width, height } = e.nativeEvent.layout;
      onRowY?.(item.id, y);
      if (pack === undefined || !onPackSize) return;
      const el = Platform.OS === 'web' ? (outerRef.current as unknown as { getBoundingClientRect?: () => { width: number; height: number } } | null) : null;
      if (el?.getBoundingClientRect) ({ width, height } = el.getBoundingClientRect());
      onPackSize(pack, item.id, width, height);
    },
    [onRowY, onPackSize, pack, item.id],
  );
  const done = shownDone(item);
  const event = isEvent(item);
  const estimate = estimateText(item);
  // r13-w2 (W-E11): a routine's week item with points – the circle switches today when it is due in its week, else it shows
  // whether the week is done and takes no press (the chip's tap opens the detail card)
  const circle = useRoutineCircle(itemId);
  const pastEvent = usePastEvent(item);
  const quiet = done || pastEvent;
  // Mobile-Web: a swipe over the chip scrolls the tray, whichever way it runs (r14-ks: both axes – the tray beside the grid and the
  // drawer scroll up and down, before only sideways beside the grip); the hold lifts, and from the lift the listener on the chip keeps
  // the page still (holdPageScroll.ts). Natively and with the mouse the pan takes the press ('none')
  // r14-bf (P69, KE17): where less than four letters of the category's name would stand after title and estimate, its symbol alone –
  // reckoned from the chip's width before the paint (lineRoom.ts, as the cards' second line); the title takes its whole width first
  const nameNeed = label
    ? labelWidth(item.title, TYPE.chip) +
      CHIP_GAP + labelNameLeast(label.name, TYPE.eyebrow) +
      (estimate ? CHIP_GAP + estimateWidth(estimate) : 0) +
      (noted ? CHIP_GAP + DOC_CLIP_SIZE : 0) +
      (docCount > 0 ? CHIP_GAP + docClipWidth(docCount) : 0)
    : 0;
  const nameLine = useLineLevel({ ref: outerRef, inset: CHIP_INSET, room: fill ? undefined : CHIP_MAX_W - CHIP_INSET }, String(nameNeed), (w) => (nameNeed <= w ? 0 : 1), !!label);
  const onNameLayout = nameLine.onLayout;
  const touchAction = grip ? PAN_BOTH : 'none';
  const checkTouch = grip ? ('pan-x pan-y' as const) : ('none' as const);
  useHoldPageScroll(outerRef, () => isDragActive(phase.value) && activeId.value === itemId, grip);
  // r14-ma1: cut off below the third row or pinned out of the tray, a chip shows no ring
  const ringed = selected && !clipped && !hidden;
  const chipH = drag.isTouch ? TRAY_CHIP_H_TOUCH : TRAY_CHIP_H;
  // Reihen-Messung und Pinnen an einer echten View AUSSEN: im Web legt GestureDetector einen `display: contents`-Wrapper um
  // den Chip, dessen onLayout dann gegen ein 0×0-Rechteck misst (Seitenkoordinaten statt Lage in der Ablage). Die View ist
  // immer da, damit das Pinnen mitten im Drag den Chip nicht neu montiert. r13-kd6a: it carries the sorting offset (transform only,
  // the layout and its onLayout stay the rest place).
  return (
    <Animated.View
      ref={outerRef}
      onLayout={
        onRowY || onPackSize || onNameLayout
          ? (e) => {
              onLayout(e);
              onNameLayout?.(e);
            }
          : undefined
      }
      style={[hidden ? styles.hidden : fill ? styles.fillWrap : undefined, shiftStyle]}>
      <GestureDetector gesture={gesture} touchAction={touchAction} userSelect="none" enableContextMenu={false}>
        <Animated.View
          ref={ref}
          // abgeschnitten (unter der dritten Reihe) bzw. gepinnt: weder Tab-Ziel noch Screenreader-Element
          accessible={!clipped && !hidden}
          focusable={!clipped && !hidden}
          importantForAccessibility={clipped || hidden ? 'no-hide-descendants' : 'auto'}
          accessibilityRole="button"
          accessibilityLabel={clipped || hidden ? undefined : `${item.title}${event ? `, ${EVENT_MARK_LABEL}` : ''}${label ? `, Kategorie ${label.name}` : ''}${estimateSpoken(item)}, Ablage${docCount > 0 ? `, ${plural(docCount, 'Dokument', 'Dokumente')}` : ''}${noted ? `, ${NOTE_SIGN_SPOKEN}` : ''}${weekNote ? `, ${ROUTINE_NOTE_TEXT[weekNote]}` : ''}`}
          accessibilityHint={`${touch ? 'Halten und ziehen, um im Kalender zu platzieren' : 'Ziehen, um im Kalender zu platzieren'}${sorts && Platform.OS === 'web' ? '; Leertaste hebt zum Sortieren' : ''}`}
          accessibilityState={event ? undefined : { checked: done }}
          {...webDataSet(item.id, hovered, sorts && !hidden && !clipped ? pack : undefined, keyLifted, shade, !touch && !editing, ringed)}
          // r14-gf13: natively the chip keeps the open details overlay (keepOpen; the web's data-itemid)
          {...KEEP_OPEN_TOUCH}
          {...(Platform.OS === 'web' && editing ? KEEP_FIELD_FOCUS : null)}
          {...hoverProps}
          style={[
            styles.chip,
            {
              // r13-u2 (U-E6, requirement 2): in the sidebar the chip grows with its title up to six lines (its height is free there);
              // in the tray row it keeps the one line of the row's pitch – the whole title is in the detail card
              ...(fill ? { minHeight: chipH, paddingVertical: (chipH - 2 - LINE.chip) / 2 } : { height: chipH }),
              paddingLeft: CHIP_PAD_LEFT,
              paddingRight: CHIP_TEXT_RESERVE,
              // a short title at touch: the checkbox's 44-px area must not cover the chip's middle (its own tap)
              minWidth: chipMinWidth(checkHit),
              backgroundColor: theme.catShade(colorKey, shade),
              // r13-kd6a: lifted by the keyboard like the board's card lifted at its place (accent frame, lift shadow)
              // r14-ma1 (1a): chosen – the ring of block and card (selectionSign), the border under it in the accent
              borderColor: keyLifted || ringed ? theme.c.accent : hovered ? theme.c.borderStrong : theme.c.border,
              borderLeftColor: theme.cat(colorKey),
              boxShadow: keyLifted ? theme.c.shadowLift : hovered ? theme.c.shadow2 : undefined,
            },
            ringed ? selectionRing(theme.c.accent) : null,
            style,
            fill ? styles.fill : null,
          ]}
        >
          {touch ? <Animated.View style={[styles.pressWash, { backgroundColor: theme.c.ink }, wash]} /> : null}
          {editing ? (
            <SceneInlineTitle item={item} theme={theme} lineHeight={LINE.chip} fontSize={TYPE.chip} onDone={stopEdit} zone={zoneTarget} grow style={styles.editor} face="chip" />
          ) : (
            <ChipTitle title={item.title} lines={fill ? SIDEBAR_CHIP_LINES : 1} style={[styles.text, { fontFamily: FONT.uiMedium, color: quiet ? theme.c.ink2 : theme.c.ink }, done ? struckStyle(item.title, fill ? SIDEBAR_CHIP_LINES : 1) : null]} />
          )}
          {/* r13-kd7 (KV-09): the estimate after the title, as at the block */}
          {estimate ? <DurationSign text={estimate} theme={theme} lineHeight={LINE.chip} /> : null}
          {label ? <LabelTag label={label} theme={theme} lineHeight={LINE.chip} named={nameLine.level === 0} fontSize={TYPE.eyebrow} /> : null}
          {noted ? <NoteSign itemId={itemId} theme={theme} lineHeight={LINE.chip} /> : null}
          {docCount > 0 ? <DocClip itemId={itemId} theme={theme} count={docCount} lineHeight={LINE.chip} /> : null}
        </Animated.View>
      </GestureDetector>
      {/* cut off below the third row or pinned out of the tray: no checkbox to reach there either */}
      {clipped || hidden ? null : circle?.mode === 'display' ? (
        <Animated.View style={[styles.checkHost, styles.inert, { right: check.hit.right, width: check.hit.width }, checkAnim]}>
          <View style={[styles.markPlace, { paddingRight: check.visual.right - check.hit.right }]} {...(Platform.OS === 'web' ? { dataSet: { routinedisplay: itemId } } : {})}>
            <Checkbox checked={circle.done} theme={theme} size={check.visual.size} />
          </View>
        </Animated.View>
      ) : event ? (
        // an appointment (r13-u6): the calendar sign where the circle stands, taking no press (the chip's own tap and drag)
        <Animated.View style={[styles.checkHost, styles.inert, { right: check.hit.right, width: check.hit.width }, checkAnim]}>
          <View style={[styles.markPlace, { paddingRight: check.visual.right - check.hit.right }]}>
            <EventMark theme={theme} size={check.visual.size} dataSet={{ eventmark: itemId }} />
          </View>
        </Animated.View>
      ) : (
        <Animated.View style={[styles.checkHost, { right: check.hit.right, width: check.hit.width }, checkAnim]} {...hoverProps}>
          <Checkbox
            checked={circle ? circle.done : done}
            theme={theme}
            size={check.visual.size}
            onToggle={() => toggleDoneFromView(itemId)}
            hitStyle={StyleSheet.absoluteFill}
            inset={{ right: check.visual.right - check.hit.right }}
            touchAction={checkTouch}
            description={item.title}
            dataSet={{ checkfor: itemId }}
            advance={circle ? undefined : advance}
          />
        </Animated.View>
      )}
      {/* r13-kd6a: the insertion mark – after the chip, so it is drawn above a raised chip's shadow */}
      {sorts && !hidden ? (
        <Animated.View
          style={[stack ? styles.markStack : styles.markFlow, { backgroundColor: theme.cat(colorKey) }, markStyle]}
          {...(Platform.OS === 'web' ? { dataSet: { traymark: itemId } } : {})}
        />
      ) : null}
    </Animated.View>
  );
}

export const TrayChip = memo(TrayChipImpl);

/**
 * The chip's title (r13-si1, SI-E2: a measured place – the tray measures the chip's height from its layout): a word that does not
 * fit its line alone breaks at its syllables with soft hyphens from the chip's own width (useShownText), CSS hyphens stay manual;
 * one line keeps the title as it is (it ends in „…“).
 */
function ChipTitle({ title, lines, style }: { title: string; lines: number; style: StyleProp<TextStyle> }) {
  const ref = useRef<Text>(null);
  const shown = useShownText(lines > 1 ? title : '', 'chip', ref);
  return (
    <Text ref={ref} onLayout={shown.onLayout} numberOfLines={lines} selectable={false} style={style}>
      {lines > 1 ? shown.shown : title}
    </Text>
  );
}

const styles = StyleSheet.create({
  // feste Höhe (Chip-Rolle, Radius 6); Breite bis 220 px, der Titel kürzt mit „…“
  chip: { maxWidth: CHIP_MAX_W, flexDirection: 'row', alignItems: 'center', gap: CHIP_GAP, borderRadius: RADIUS.block, borderWidth: 1, borderLeftWidth: 3, overflow: 'hidden' },
  text: { flexShrink: 1, minWidth: 0, fontSize: TYPE.chip, lineHeight: LINE.chip },
  // r13-kd3: the open title takes the text's place and the chip's free width (as tall as its lines); longhands – RN-Web lets the
  // field's own flexGrow/flexShrink 0 win over a `flex` shorthand
  editor: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 44, minHeight: LINE.chip },
  checkHost: { position: 'absolute', top: 0, bottom: 0 },
  inert: { pointerEvents: 'none' },
  // the appointment's sign at the circle's place: the end of the host, vertically in its middle
  markPlace: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center' },
  hidden: { position: 'absolute', left: -1000, top: 0, opacity: 0, pointerEvents: 'none' },
  fillWrap: { alignSelf: 'stretch' },
  fill: { maxWidth: '100%', alignSelf: 'stretch' },
  pressWash: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, pointerEvents: 'none' },
  // r13-kd6a: the insertion mark, centred in the gap before the chip (stack: above it, flow: left of it); MARK_TRAIL moves it past
  // the chip by its size plus the gap (markStyle)
  markStack: { position: 'absolute', left: 0, right: 0, top: -(TRAY_GAP + MARK_PX) / 2, height: MARK_PX, borderRadius: MARK_PX / 2, pointerEvents: 'none' },
  markFlow: { position: 'absolute', top: 0, bottom: 0, left: -(TRAY_GAP + MARK_PX) / 2, width: MARK_PX, borderRadius: MARK_PX / 2, pointerEvents: 'none' },
});
