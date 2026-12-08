// The sheet „Verschieben nach“ (r14-mw, Auftrag runde14-1.0.2-teil-c Paket MW, E23 to E25; Robin N222 „So kleine Menüs dann
// verschachtelt“, N237 Wahl Menüs A; R14-GF17-G2, -G5): a press on „Verschieben nach …“ of the item menu or of a pinboard card's menu
// replaces the menu by this sheet with every target at once – Woche, Tag, Zeit, Spalte – in the parts of the details (PlaceParts:
// day choice, time switch with range chips or clock fields and the durations, column chips); new is only the week bar (five weeks
// in the build of the day choice, ‹ › page by five, „Andere …“ the week dialog). Each pick is one store action with one undo entry
// and the toast the menu gave (moveItem for a week, the details' picks otherwise); the sheet stays open and shows the item as it
// is now (it reads it from the store), so week and day go in one go. Esc, X and a press beside close it; in the web the focus goes
// back to what opened the menu.
// Forms (core/layout/moveSheet): with a mouse two columns 682 px (one where two do not fit by E24), at the touch from 768 px one
// column 402 px – under, over or beside the element, never on it (E24, MF's placeMenuInRoom); in the phone's operation a sheet from
// below over the whole width up to the head bar, its head stands, only its content scrolls (data-scrollarea). The clock fields stay
// above the on-screen keyboard (r14-gf16): natively the sheet keeps above it and scrolls the field into view (keyboardReveal).
// Keys (web): Tab from part to part (one stop per bar: its chosen cell), arrows inside a bar, Enter chooses, Alt+1 … 7 the day.

import { ChevronLeft, ChevronRight, Pencil, X } from 'lucide-react-native';
import { type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, Modal, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';

import { dateRangeLabel, dayParts, weekDays, weekLabel } from '@/core/domain/isoWeek';
import { beforeOf } from '@/core/domain/moveRules';
import { precisionOf } from '@/core/domain/placement';
import type { IsoWeek, Item } from '@/core/domain/types';
import { scrollAboveKeyboard } from '@/core/layout/keyboardReveal';
import { bottomSheetHeight, followMoveSheet, MOVE_SHEET_FRAME, MOVE_SHEET_GAP, MOVE_SHEET_PAD, type MoveSheetAnchor, moveSheetBounds, moveSheetColumnWidth, type MoveSheetForm, moveSheetStartForm, moveSheetWidth, placeMoveSheet, toastBesideSheet, weekBarFollow, weekBarPage, weekBarStart, weekBarWeeks } from '@/core/layout/moveSheet';
import { dayTrackReach } from '@/core/layout/panelWidth';
import { rangeWindowWidth } from '@/core/layout/rangeWindow';
import { topbarHeight } from '@/core/layout/topbarFit';
import { usePopupFocus } from '@/ui/board/popupFocus';
import { Text, TextInput } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { IconButton, isTouchPointer } from '@/ui/common/IconButton';
import { useKeyboardInset } from '@/ui/common/keyboardInset';
import { ALL_ORIENTATIONS } from '@/ui/common/platformProps';
import { Scrim } from '@/ui/common/Scrim';
import { useScrimGuard } from '@/ui/common/scrimGuard';
import { SCROLL_AREA } from '@/ui/common/scrollArea';
import { Section } from '@/ui/common/Section';
import { Segmented } from '@/ui/common/Segmented';
import { TOAST_DEFAULT_BOTTOM, toastBox, WindowToast } from '@/ui/common/ToastCard';
import { useTimeRangeWindow } from '@/ui/common/TimeRangeWindow';
import { measureView, PART_SHEET } from '@/ui/common/useColumnPartWindow';
import { useHeightChange } from '@/ui/common/useHeightChange';
import { currentInputOrigin, returnFocus, useEscapeLayer } from '@/ui/common/useKeyboardShortcuts';
import { usePhoneLayout, useSafeInsets } from '@/ui/common/usePhoneLayout';
import { DETAILS_ROW_H } from '@/ui/inspector/detailsRow';
import { DurationChips } from '@/ui/inspector/DurationChips';
import { ClockFields, ColumnChips, DayChoice, RangeChips, TimeModeSwitch, timeDraftResult, useRangeAsked } from '@/ui/inspector/PlaceParts';
import { useAppStore } from '@/ui/state/appStore';
import { dayPick, type ItemPick, rangePick } from '@/ui/state/itemPicks';
import { type MoveSheetRequest, useMoveSheet, useMoveWeekAsk } from '@/ui/state/itemUi';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

/** The sheet's name (its heading and, for assistive technology, the dialog's). */
export const MOVE_SHEET_TITLE = 'Verschieben nach';
/** The head: 44 px with a mouse, 52 at the touch (the X's 44-px target with room). */
const HEAD_H = { mouse: 44, touch: 52 } as const;
/** The bottom sheet's grip over its head (the phone's sheets). */
const GRIP = { width: 36, height: 4, top: 8 } as const;
/** The content's padding above the first section's head and below the last section (the sections bring 12 + 1 of their own). */
const BODY_PAD = { top: 2, bottom: 4 } as const;
/** R14-KO-B2: the room at the list's end while a toast lies on the sheet – its place above the foot and two lines of text. */
const TOAST_ROLL_ROOM = TOAST_DEFAULT_BOTTOM + 2 * LINE.body + 24;
/** Web: the sheet and its form for the tests. */
const sheetMark = (form: MoveSheetForm): object => (Platform.OS === 'web' ? { dataSet: { movesheet: form } } : { testID: `movesheet-${form}` });
const WEEK_MARK = (Platform.OS === 'web' ? { dataSet: { placepart: 'week' } } : {}) as object;
/** Web: the dialog (RN's View passes role and aria-* through). */
const DIALOG = (Platform.OS === 'web' ? { role: 'dialog', 'aria-modal': true, 'aria-label': MOVE_SHEET_TITLE } : { accessibilityViewIsModal: true, accessibilityLabel: MOVE_SHEET_TITLE }) as object;
/** Natively: not read out while the window „Zeitbereiche“ stands in the sheet's place (r14-ko). */
const ASIDE = (Platform.OS === 'web' ? {} : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' }) as object;
/** … and while the window „Zeitbereiche“ is open over it: the window is the modal one (VoiceOver leaves out a modal view's siblings). */
const DIALOG_BEHIND = (Platform.OS === 'web' ? { role: 'dialog', 'aria-label': MOVE_SHEET_TITLE } : { accessibilityViewIsModal: false, accessibilityLabel: MOVE_SHEET_TITLE }) as object;
/** „Andere …“ opens a dialog. */
const DIALOG_POPUP = { open: false, kind: 'dialog' } as const;

/** The sheet's host at the app's root: open while a request names an item that is there. */
export function MoveSheetHost() {
  const request = useMoveSheet((s) => s.request);
  const item = useAppStore((s) => (request ? s.items[request.itemId] : undefined));
  const { width } = useWindowDimensions();
  // the item went while the sheet was open (a sync, an undo of its creation): the sheet closes – the request would open it again
  const gone = !!request && !item;
  useEffect(() => {
    if (gone) useMoveSheet.getState().close();
  }, [gone]);
  // the window got wider or narrower (an iPad turned, a window pulled): the element stands elsewhere – the sheet closes as a menu does
  const lastWidth = useRef(width);
  useEffect(() => {
    if (lastWidth.current === width) return;
    lastWidth.current = width;
    if (useMoveSheet.getState().request) useMoveSheet.getState().close();
  }, [width]);
  if (!request || !item) return null;
  return <MoveSheet key={request.itemId} request={request} item={item} />;
}

/** The Monday of a week as „2.11.“ (the week bar's second line). */
function mondayText(week: IsoWeek): string {
  const p = dayParts(weekDays(week)[0]);
  return `${p.day}.${p.month}.`;
}

/** ‹ and › in the head of „Woche“: a face of the head's height with a mouse (24), 44 at the touch (IconButton, controlSize). */
const PAGE_BTN = 24;

/**
 * The week bar (E25): five weeks, the item's own in the middle, each „KW n“ over its Monday – the day choice's build (Segmented,
 * stretched, two lines) over the column's whole width, its edges flush with the day choice under it. Seven cells (‹, five weeks, ›)
 * of „KW 53“ need 315 px and the column has 312, and arrows beside the track left it 70 px narrower than the day choice – ‹ and ›
 * stand in the section's head beside „Andere …“ (WeekPager). A week picks it (moveItem).
 */
export function MoveWeekBar({ theme, item, first, width, onPick }: { theme: Theme; item: Item; first: IsoWeek; width: number; onPick: (week: IsoWeek) => void }) {
  const weeks = weekBarWeeks(first);
  return (
    <View {...WEEK_MARK}>
      <Segmented<string>
        theme={theme}
        size="s"
        stretch
        widthHint={width}
        value={item.week}
        options={weeks.map((w) => ({ value: w, label: weekLabel(w), mono: true, sub: mondayText(w), accessibilityLabel: `${weekLabel(w)} · ${dateRangeLabel(w)}` }))}
        onChange={(v) => {
          if (v !== item.week) onPick(v);
        }}
      />
    </View>
  );
}

/** ‹ › of the week bar: five weeks earlier or later – nothing moves, the bar shows other weeks. */
function WeekPager({ theme, onPage }: { theme: Theme; onPage: (dir: -1 | 1) => void }) {
  return (
    <>
      <IconButton onPress={() => onPage(-1)} label="Fünf Wochen früher" title="Fünf Wochen früher" theme={theme} surface="surface" size={PAGE_BTN}>
        {(c) => <ChevronLeft size={16} color={c} />}
      </IconButton>
      <IconButton onPress={() => onPage(1)} label="Fünf Wochen später" title="Fünf Wochen später" theme={theme} surface="surface" size={PAGE_BTN}>
        {(c) => <ChevronRight size={16} color={c} />}
      </IconButton>
    </>
  );
}

/** Do `after`'s fields change nothing on `item`? (a press on the chosen chip writes no undo entry) */
function changesNothing(item: Item, after: Partial<Item>): boolean {
  return (Object.keys(after) as (keyof Item)[]).every((k) => item[k] === after[k]);
}

/** The sheet's place: its form, where it stands and how tall it is (undefined until its content was measured). */
interface Spot {
  left: number;
  top: number;
  height: number;
  side: 'below' | 'above' | 'clamped' | 'over' | 'left' | 'right';
}

function MoveSheet({ request, item }: { request: MoveSheetRequest; item: Item }) {
  const theme = useTheme();
  const touch = isTouchPointer();
  const phone = usePhoneLayout();
  const safe = useSafeInsets();
  const viewport = useWindowDimensions();
  const timeRanges = useAppStore((s) => s.timeRanges);
  const toastShown = useAppStore((s) => !!s.toast);
  const columns = useAppStore((s) => s.columns);
  const hidden = useAppStore((s) => s.settings.hiddenColumnIds);
  const defaultDurationMin = useAppStore((s) => s.settings.defaultDurationMin);
  const panelRef = useRef<View>(null);
  const otherRef = useRef<View>(null);
  const contentRef = useRef<View>(null);
  const scrollRef = useRef<ScrollView>(null);
  const scrollY = useRef(0);

  // ── the clock fields' drafts (the details' rules: timeDraftResult) – they follow the item while untouched ──
  const [start, setStart] = useState(item.start ?? '');
  const [end, setEnd] = useState(item.end ?? '');
  const [taken, setTaken] = useState({ start: item.start, end: item.end });
  if (taken.start !== item.start || taken.end !== item.end) {
    setTaken({ start: item.start, end: item.end });
    setStart(item.start ?? '');
    setEnd(item.end ?? '');
  }
  const [timeMessage, setTimeMessage] = useState('');

  /** A pick of the details' parts: one undo entry, with the toast the menu gave (its „Rückgängig“ stands above the scrim). */
  const apply = useCallback((p: ItemPick, toast = true) => {
    const cur = useAppStore.getState().items[item.id];
    if (!cur || changesNothing(cur, p.after)) return;
    void useAppStore.getState().applyAction(p.label, [{ itemId: cur.id, before: beforeOf(cur, p.after), after: p.after }], toast);
  }, [item.id]);

  /** Von or Bis left: the draft as the details take it; a wrong time is named and reset (Plan §5.2). false: rejected. */
  const commitTime = (): boolean => {
    const cur = useAppStore.getState().items[item.id];
    if (!cur || (start === (cur.start ?? '') && end === (cur.end ?? ''))) return true;
    const r = timeDraftResult(cur, start, end, defaultDurationMin);
    if ('error' in r) {
      setTimeMessage(r.error);
      setStart(cur.start ?? '');
      setEnd(cur.end ?? '');
      return false;
    }
    setTimeMessage('');
    if (r.patch) {
      void useAppStore.getState().applyAction(r.label, [{ itemId: cur.id, before: beforeOf(cur, r.patch), after: r.patch }], true);
      setStart(r.patch.start ?? '');
      setEnd(r.patch.end ?? '');
    }
    return true;
  };

  const close = () => {
    // an open clock draft is taken over first; a wrong one keeps the sheet open once, so its message shows
    if (commitTime()) useMoveSheet.getState().close();
  };
  const closeRef = useRef(close);
  useLayoutEffect(() => {
    closeRef.current = close;
  });
  const closeNow = useCallback(() => closeRef.current(), []);
  useEscapeLayer(true, closeNow);
  const closeFromScrim = useScrimGuard(true, closeNow);
  usePopupFocus(true, panelRef, { initial: '[data-placepart="week"] [aria-pressed="true"]', returnTo: null, trapTab: true });
  useFocusBack(request.returnTo ?? null, item.id);

  // ── r14-ko (KE4): „Neuer Zeitbereich“ – a new range, picked, its window („Zeitbereiche“) inside this Modal: beside the sheet, on the
  // phone and where neither side holds it in its place (never two sheets: this one is not drawn meanwhile and keeps its state) ──
  const [form, setForm] = useState<MoveSheetForm>(() => moveSheetStartForm(phone, touch));
  const bottom = form === 'bottom';
  const topLimit = safe.top + topbarHeight(touch, phone);
  const newRangeRef = useRef<View>(null);
  const [rangeAsked, askRange] = useRangeAsked(item, timeRanges);
  const ranges = useTimeRangeWindow(
    (trigger, vh, done) =>
      bottom
        ? done(PART_SHEET)
        : measureView(panelRef.current, (element) =>
            rangeWindowWidth(element, viewport.width) === undefined
              ? done({ kind: 'at', place: element, top: topLimit })
              : measureView(trigger, (near) => done({ kind: 'element', element, room: { top: topLimit, free: vh }, near })),
          ),
    form,
    true,
  );
  const addRange = () =>
    ranges.add(
      () => newRangeRef.current,
      (range) => {
        const cur = useAppStore.getState().items[item.id];
        const p = cur && rangePick(cur, range.id);
        // without a toast: the window that opens shows the range (on the phone the toast would lie on its „+ Zeitbereich“)
        if (p) apply(p, false);
      },
    );
  const steppedAside = ranges.open && !ranges.beside;
  useBarKeys(panelRef, item, apply, !ranges.open);

  // ── the week bar's five weeks: they stay while they show the item's week, else they show it in their middle ──
  const [bar, setBar] = useState({ first: weekBarStart(item.week), week: item.week });
  if (bar.week !== item.week) setBar({ first: weekBarFollow(bar.first, item.week), week: item.week });
  const page = (dir: -1 | 1) => setBar((b) => ({ ...b, first: weekBarPage(b.first, dir) }));

  // ── form and place ──
  const width = moveSheetWidth(form, viewport.width - safe.left - safe.right);
  const columnWidth = moveSheetColumnWidth(form, viewport.width - safe.left - safe.right);
  const headH = (touch ? HEAD_H.touch : HEAD_H.mouse) + (bottom ? GRIP.top + GRIP.height : 0);
  // natively the keyboard (a clock field): the sheet keeps above it; in the web the browser's own scroll keeps the field in view
  // (r14-ko: not for a field of the window „Zeitbereiche“ – the sheet stays where it is)
  const keyboard = useKeyboardInset(Platform.OS !== 'web' && !ranges.open);
  const anchor = useMemo<MoveSheetAnchor>(() => request.anchor ?? { point: { x: viewport.width / 2, y: viewport.height / 3 } }, [request.anchor, viewport.width, viewport.height]);
  // where it stood when its content was first measured in this form (E24; two columns that do not fit whole become one): later it
  // follows its content and the keyboard from there (followMoveSheet) – never onto the element
  const [placed, setPlaced] = useState<(Spot & { form: MoveSheetForm }) | undefined>(undefined);
  const [contentH, setContentH] = useState<number | undefined>(undefined);
  const onContentHeight = useCallback(
    (h: number) => {
      setContentH((m) => (m !== undefined && Math.abs(h - m) < 0.5 ? m : h));
      if (bottom || placed?.form === form) return;
      const s = placeMoveSheet(anchor, { width, height: headH + h + 2 * MOVE_SHEET_FRAME }, viewport, safe);
      if (form === 'two' && !s.whole) setForm('one');
      else setPlaced({ form, left: s.left, top: s.top, height: s.height, side: s.side });
    },
    [bottom, placed, form, anchor, width, headH, viewport, safe],
  );
  useHeightChange(contentRef, onContentHeight);
  const onContentLayout = (e: LayoutChangeEvent) => {
    if (Platform.OS !== 'web') onContentHeight(e.nativeEvent.layout.height);
  };
  const natural = contentH === undefined ? undefined : headH + contentH + 2 * MOVE_SHEET_FRAME;
  const spot: Spot | undefined = placed && placed.form === form && natural !== undefined ? { ...placed, ...followMoveSheet(placed, natural, moveSheetBounds(anchor, viewport.height, safe, keyboard)) } : undefined;

  // natively: a clock field written under the keyboard comes into view inside the sheet (r14-gf16, scrollAboveKeyboard) – once the
  // sheet stands above the keyboard (its place: spotTop, spotHeight)
  const viewH = useRef(0);
  const spotTop = spot?.top;
  const spotHeight = spot?.height;
  useEffect(() => {
    if (Platform.OS === 'web' || keyboard <= 0) return;
    const field = TextInput.State.currentlyFocusedInput?.();
    const content = contentRef.current;
    if (!field || !content || typeof field.measureLayout !== 'function') return;
    const raf = requestAnimationFrame(() =>
      field.measureLayout(
        content as unknown as Parameters<typeof field.measureLayout>[0],
        (_x, top, _w, h) => {
          const y = scrollAboveKeyboard({ top, bottom: top + h }, { scrollY: scrollY.current, viewportH: viewH.current, covered: 0, maxScrollY: Math.max(0, (contentH ?? 0) - viewH.current) });
          if (y !== undefined) scrollRef.current?.scrollTo({ y, animated: true });
        },
        () => undefined,
      ),
    );
    return () => cancelAnimationFrame(raf);
  }, [keyboard, spotTop, spotHeight, contentH]);

  // ── the content ──
  const two = form === 'two';
  const precision = precisionOf(item);
  const range = item.timeRangeId ? timeRanges.find((r) => r.id === item.timeRangeId) : undefined;
  const timeNow = !item.date ? 'erst einen Tag wählen' : item.start && item.end ? `${item.start}–${item.end}` : range ? `${range.from}–${range.to}` : '';
  const quiet = (text: string, mono = true) => <Text style={[styles.quiet, { color: theme.c.muted, fontFamily: mono ? FONT.mono : FONT.uiMedium }]}>{text}</Text>;
  const reach = dayTrackReach(columnWidth, touch);

  const weekSection = (
    <Section
      theme={theme}
      title="Woche"
      first
      trailing={
        <View style={styles.headTools}>
          <Chip
            ref={otherRef}
            label="Andere …"
            accessibilityLabel="Andere Woche eingeben"
            icon={<Pencil size={14} color={theme.c.ink2} />}
            theme={theme}
            size="s"
            // with a mouse as high as the section's head (24): „WOCHE“ stands on one line with „SPALTE“ beside it
            height={touch ? undefined : PAGE_BTN}
            variant="ghost"
            popup={DIALOG_POPUP}
            // the dialog over the sheet gives the focus back to „Andere …“ (web)
            onPress={() => useMoveWeekAsk.getState().open(item.id, undefined, Platform.OS === 'web' ? (otherRef.current as unknown as HTMLElement | null) : null)}
          />
          <WeekPager theme={theme} onPage={page} />
        </View>
      }
    >
      <MoveWeekBar theme={theme} item={item} first={bar.first} width={columnWidth} onPick={(week) => void useAppStore.getState().moveItem(item.id, { kind: 'week', week })} />
    </Section>
  );
  const daySection = (
    <Section theme={theme} title="Tag" first trailing={touch ? undefined : quiet('Alt+1 … 7')}>
      <DayChoice theme={theme} item={item} width={columnWidth} reach={reach} onPick={apply} />
    </Section>
  );
  // „Zeit“ as in the details (r13-kd7): the switch, the ranges or the clock fields, the durations; without a day the switch is locked
  const timeSection = (
    <Section theme={theme} title="Zeit" first trailing={timeNow ? quiet(timeNow, !!item.date) : undefined}>
      <TimeModeSwitch theme={theme} item={item} touch={touch} width={columnWidth} timeRanges={timeRanges} defaultDurationMin={defaultDurationMin} locked asked={rangeAsked} onAsk={askRange} onPick={apply} />
      {/* the names whole (E25, the mock-up; MW Abnahme (d)): the chosen range's bounds stand in the head */}
      {precision === 2 || rangeAsked ? <RangeChips theme={theme} item={item} timeRanges={timeRanges} bounds={false} newRef={newRangeRef} onNew={addRange} onPick={apply} /> : null}
      {precision === 3 && !rangeAsked ? (
        <ClockFields
          theme={theme}
          start={start}
          end={end}
          onStartChange={(v) => setStart(v)}
          onEndChange={(v) => setEnd(v)}
          onCommit={commitTime}
          onCancelStart={() => setStart(item.start ?? '')}
          onCancelEnd={() => setEnd(item.end ?? '')}
        />
      ) : null}
      <DurationChips item={item} theme={theme} active={false} fit={two ? columnWidth : undefined} />
      {timeMessage ? (
        <Text accessibilityLiveRegion="polite" style={[styles.note, { color: theme.c.bad, fontFamily: FONT.ui }]}>
          {timeMessage}
        </Text>
      ) : null}
    </Section>
  );
  const columnSection = (
    <Section theme={theme} title="Spalte" first>
      {/* Sammelrunde Los 1.0.2-C (R14-MW-G1): the chips' first row as far under „SPALTE“ as the week bar under „WOCHE“ – the details'
          12-px margin (a row under other content there) is not the sheet's; the two columns' first rows on one line */}
      <ColumnChips theme={theme} item={item} columns={columns} hidden={hidden} height={DETAILS_ROW_H} style={styles.columnChips} onPick={apply} />
    </Section>
  );
  const body: ReactNode = two ? (
    <View style={styles.columns}>
      <View style={{ width: columnWidth }}>
        {weekSection}
        {daySection}
        {timeSection}
      </View>
      <View style={{ width: columnWidth }}>{columnSection}</View>
    </View>
  ) : (
    <>
      {weekSection}
      {daySection}
      {timeSection}
      {columnSection}
    </>
  );

  // ── the frame ──
  const frame = bottom
    ? { left: safe.left, right: safe.right, bottom: keyboard, height: natural === undefined ? undefined : bottomSheetHeight(natural, viewport.height - keyboard, topLimit) }
    : spot
      ? { left: spot.left, top: spot.top, width, height: spot.height }
      : { left: 0, top: 0, width };
  const hiddenUntilPlaced = natural === undefined || (!bottom && !spot);
  // Sammelrunde Los 1.0.2-C (R14-MW-G3): the toast after a pick never on the sheet – above it (the phone: over its top edge), else
  // under it, else in its place (toastBesideSheet)
  const bottomH = bottom && natural !== undefined ? bottomSheetHeight(natural, viewport.height - keyboard, topLimit) : undefined;
  const sheetBox =
    bottomH !== undefined
      ? { left: 0, top: viewport.height - keyboard - bottomH, width: viewport.width, height: bottomH }
      : !bottom && spot
        ? { left: spot.left, top: spot.top, width, height: spot.height }
        : null;
  const toastAbove = sheetBox ? toastBesideSheet(sheetBox, viewport, { ...toastBox(viewport.width), bottom: TOAST_DEFAULT_BOTTOM + safe.bottom }, topLimit) : undefined;
  // R14-KO-B2, R14-KO-G5: a sheet as high as the phone leaves the toast no room beside it – it lies on the sheet's foot. While it
  // does, the list gets room at its end, so every row rolls up above the toast; the room stays until the sheet closes (no jump when
  // the toast goes)
  const toastOnSheet = toastShown && bottom && toastAbove === TOAST_DEFAULT_BOTTOM + safe.bottom;
  const [rollRoom, setRollRoom] = useState(false);
  // set while rendering (React's pattern for state that follows an earlier render), not in an effect: no second commit
  if (toastOnSheet && !rollRoom) setRollRoom(true);

  return (
    // web: no onRequestClose – RN-Web's modal closes on every Esc keyup, past the escape layers (P13-B7); the layer closes it.
    // Natively it is Android's back button
    <Modal visible transparent animationType="none" supportedOrientations={ALL_ORIENTATIONS} onRequestClose={Platform.OS === 'web' ? undefined : closeNow}>
      {bottom ? <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.c.scrim, pointerEvents: 'none' }]} /> : null}
      <Scrim onPress={closeFromScrim} label={`${MOVE_SHEET_TITLE} schließen`} />
      <View
        ref={panelRef}
        {...(ranges.open ? DIALOG_BEHIND : DIALOG)}
        {...sheetMark(form)}
        {...(steppedAside ? ASIDE : null)}
        style={[
          styles.sheet,
          bottom ? styles.bottomSheet : styles.popover,
          frame,
          { backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 },
          hiddenUntilPlaced && styles.unplaced,
          steppedAside && styles.aside,
        ]}
      >
        {bottom ? <View style={[styles.grip, { backgroundColor: theme.c.borderStrong }]} /> : null}
        <View style={[styles.head, { height: touch ? HEAD_H.touch : HEAD_H.mouse, borderBottomColor: theme.c.border }]}>
          <Text numberOfLines={1} style={[styles.heading, { color: theme.c.ink, fontFamily: FONT.uiSemibold }]}>
            {MOVE_SHEET_TITLE}
          </Text>
          <Text numberOfLines={1} style={[styles.itemTitle, { color: theme.c.muted, fontFamily: FONT.uiMedium }]}>
            {item.title}
          </Text>
          <IconButton onPress={closeNow} label="Schließen" theme={theme} surface="surface" size={32}>
            {(c) => <X size={18} color={c} />}
          </IconButton>
        </View>
        <ScrollView
          ref={scrollRef}
          {...SCROLL_AREA}
          style={styles.body}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
          onScroll={(e) => {
            scrollY.current = e.nativeEvent.contentOffset.y;
          }}
          onLayout={(e) => {
            viewH.current = e.nativeEvent.layout.height;
          }}
        >
          <View ref={contentRef} testID="movesheet-content" onLayout={onContentLayout} style={[styles.content, { width: two || form === 'one' ? columnWidth + 2 * MOVE_SHEET_PAD + (two ? columnWidth + MOVE_SHEET_GAP : 0) : undefined, paddingBottom: BODY_PAD.bottom + (bottom ? safe.bottom : 0) + (rollRoom ? TOAST_ROLL_ROOM : 0) }]}>
            {body}
          </View>
        </ScrollView>
      </View>
      {/* the toast of each pick above the scrim – „Rückgängig“ takes the press, the sheet stays open (R13-U11-B2); the window of the
          ranges draws it itself */}
      {ranges.open ? null : <WindowToast above={toastAbove} />}
      {ranges.node}
    </Modal>
  );
}

/**
 * Web: when the sheet closes the focus goes back to what opened the menu (MW requirement 3) – the card, block or chip, the pinboard
 * card's „⋯“; a pick re-mounts the element in its new cell, so where that node is gone the element's node now (`data-itemid`).
 */
function useFocusBack(returnTo: HTMLElement | null, itemId: string): void {
  const target = useRef({ returnTo, itemId });
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const openedBy = currentInputOrigin();
    const { returnTo: el, itemId: id } = target.current;
    return () => {
      requestAnimationFrame(() => {
        const now = document.activeElement;
        if (now && now !== document.body) return;
        const back = el?.isConnected ? el : document.querySelector<HTMLElement>(`[data-tabscene="active"] [data-itemid="${id}"]`);
        if (back) returnFocus(back, openedBy);
      });
    };
  }, []);
}

/** Web: the parts the keys move in – one tab stop each (its chosen cell, else its first), the arrows move inside it. */
const BARS = '[data-placepart="week"], [data-placepart="day"], [data-placepart="timemode"], [data-placepart="ranges"], [data-placepart="columns"]';
const CELLS = '[role="button"]';

/**
 * Web keys of the sheet (MW requirement 3): Tab goes from part to part – each bar keeps one stop, its chosen cell (roving tab index,
 * WAI-ARIA toolbar pattern) –, ← → (and ↑ ↓) move inside a bar, Enter and Space choose (the cells are buttons), Alt+1 … 7 choose
 * the day, Alt+0 none. A locked part keeps no stop. `active` false (r14-ko): the window „Zeitbereiche“ is open over the sheet.
 */
function useBarKeys(panelRef: RefObject<View | null>, item: Item, apply: (p: ItemPick) => void, active: boolean): void {
  const latest = useRef({ item, apply, active });
  useLayoutEffect(() => {
    latest.current = { item, apply, active };
  });
  // after every render: one stop per bar (React leaves the attribute alone – its own value never changes)
  useLayoutEffect(() => {
    const panel = panelRef.current as unknown as HTMLElement | null;
    if (Platform.OS !== 'web' || !panel?.querySelectorAll) return;
    for (const bar of panel.querySelectorAll<HTMLElement>(BARS)) {
      const cells = [...bar.querySelectorAll<HTMLElement>(CELLS)];
      const locked = bar.dataset.locked === '1';
      const focused = cells.find((c) => c === document.activeElement);
      const stop = locked ? undefined : (focused ?? cells.find((c) => c.getAttribute('aria-pressed') === 'true') ?? cells[0]);
      for (const c of cells) c.tabIndex = c === stop ? 0 : -1;
    }
  });
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (!latest.current.active) return;
      const panel = panelRef.current as unknown as HTMLElement | null;
      const active = document.activeElement as HTMLElement | null;
      // Alt+1 … 7 and Alt+0: the day of the item's week, wherever the focus is in the sheet (the details' keys rest meanwhile)
      if (e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[0-7]$/.test(e.code)) {
        if (active && active.tagName === 'INPUT') return;
        const n = Number(e.code.slice(5));
        const { item: it, apply: pick } = latest.current;
        e.preventDefault();
        e.stopPropagation();
        const p = dayPick(it, n === 0 ? null : weekDays(it.week)[n - 1]);
        if (p) pick(p);
        return;
      }
      if (!panel || !active || !panel.contains(active)) return;
      const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!dir || e.altKey || e.ctrlKey || e.metaKey) return;
      const bar = active.closest<HTMLElement>(BARS);
      if (!bar) return;
      const cells = [...bar.querySelectorAll<HTMLElement>(CELLS)];
      const i = cells.indexOf(active);
      if (i < 0) return;
      e.preventDefault();
      e.stopPropagation();
      const next = cells[Math.max(0, Math.min(cells.length - 1, i + dir))];
      if (next === active) return;
      for (const c of cells) c.tabIndex = c === next ? 0 : -1;
      next.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [panelRef]);
}

const styles = StyleSheet.create({
  sheet: { position: 'absolute', borderWidth: MOVE_SHEET_FRAME, overflow: 'hidden', flexDirection: 'column' },
  popover: { borderRadius: RADIUS.surface },
  // the phone: from the bottom edge over the whole width, rounded at the top, no frame below
  bottomSheet: { borderTopLeftRadius: RADIUS.surface, borderTopRightRadius: RADIUS.surface, borderBottomWidth: 0 },
  // until its content is measured and placed (web: before the paint; natively one frame)
  unplaced: { opacity: 0 },
  // r14-ko: the window „Zeitbereiche“ stands in its place – laid out as before, so it comes back as it was (web: out of the tab order too)
  aside: (Platform.OS === 'web' ? { visibility: 'hidden' } : { opacity: 0, pointerEvents: 'none' }) as object,
  grip: { alignSelf: 'center', width: GRIP.width, height: GRIP.height, borderRadius: GRIP.height / 2, marginTop: GRIP.top },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: MOVE_SHEET_PAD, paddingRight: 6, borderBottomWidth: 1, flexShrink: 0 },
  heading: { flexShrink: 0, fontSize: TYPE.control, lineHeight: LINE.control },
  itemTitle: { flex: 1, minWidth: 0, fontSize: TYPE.chip, lineHeight: LINE.chip },
  body: { flexGrow: 0, flexShrink: 1, minHeight: 0 },
  content: { paddingHorizontal: MOVE_SHEET_PAD, paddingTop: BODY_PAD.top },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: MOVE_SHEET_GAP },
  // „Andere …“, ‹ and › in the head of „Woche“, the last one flush with the column's right edge
  headTools: { flexDirection: 'row', alignItems: 'center', gap: 2, marginRight: -4 },
  quiet: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  note: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  // R14-MW-G1: the column chips start under their head as the week bar under its
  columnChips: { marginTop: 0 },
});
