// The date picker's content (r13-g26, G26-E4 and G26-E5; V431), the month part: the head „‹ Oktober 2026 ›“ and the grid of six
// ISO weeks – the week number (mono, muted, as the board's week column) and Monday to Sunday. The cells come from the core
// (core/domain/datePick: monthGrid, dayState); the window's cut from the frame (DatePickerLayer's geometry: 32 px with the mouse,
// 44 at the touch, a narrower week column on a small phone). States: today = the number in accentInk, semibold, a 1-px ring in
// accent; picked = accentFill face, accentContrast number; the span of an end (`rangeFrom` … value, with the mouse … the day under the
// pointer) = an accentWash band (r14-fa, ME3); past and the neighbouring months' days = muted (BM-10, still pickable unless under `min`);
// unpickable = muted at 40 %, its reason as tooltip and description. A click or tap on a day hands it on (`onPick`); the frame
// closes. Paging renders only this component (its own month), the pointer over the cells only the cell (Pressable's hover) and –
// for an end – this component with the few cells whose band changes (memoised cells); nothing outside the window renders while
// it is open. G28 adds the week mode.
// r13-g27 (G27-E1 to G27-E4): above the month the text field (the value as „9.10.2026“), its preview line (core typedPreview:
// what Enter takes, in ink2, an error in bad, blank while unchanged) and the quick choices (chips size s, G25-E6 by `quick`; a
// press takes one). Typing shows the candidate's month and rings the candidate as the focus ring does, without taking it; Enter
// takes a valid preview, an error stays open and names its reason. The keys (web and a hardware keyboard): in the field Enter
// takes, ↓ goes into the grid; the grid is one tab stop (roving, as RoutineGrid): ←/→ a day, ↑/↓ a week, Pos1/Ende Monday/Sunday,
// Bild auf/ab a month, Umschalt+Bild a year, T today (core moveFocus: unpickable days skipped, stops at min/max), Enter or Space
// picks; ‹ › move the stop by a month as well. On the phone the month folds away while the field has the focus (the frame's
// answer, DatePickerTypingContext).
// r13-g28 (G28-E1): the week mode (`mode: 'week'`, `week`, `disabledWeek`) – a row is a week and the whole row is the target (the
// week number is its label, a day picks its week; 32 px high with the mouse, 44 at the touch); the pointer lights the whole row
// (controlHover), the picked week is an accentWash band with its number in accentInk, today keeps its ring. The field takes
// „46“, „kw 7 2027“, „15.11.“ (week mode of parseDateQuery: every date gives its week) and shows „KW 46 · 9.–15. Nov 2026“;
// the keys: ↑/↓ a week, Bild auf/ab a month, Pos1/Ende the first/last row, T this week, Enter or Space picks (core
// moveWeekFocus). On the web a listbox of options (one per week, named by its preview); one tab stop as in day mode.
// r13-g30 (G30-E1): „week or day“ (`mode: 'weekOrDay'`, the details' week) – the grid of day mode whose week cells are targets
// too: a week cell picks its week (`{ week }`: weekday and clock time stay, as ‹ ›), a day its date (`{ date }`). The picked week
// (`week`) is a band in accentWash with its number in accentInk, the picked day (`value`) the accentFill face on it; the pointer over a
// week cell lights its row (controlHover). The keys of day mode, and ← from a Monday reaches its week cell; on a week cell ↑/↓ a
// week, Bild a month, → its Monday, Enter or Space picks the week. The field takes a week („kw 46“, „46“, „nächste woche“) or a day
// („15.11.“, „fr“). Busy days (`marks`) carry a 4-px dot in ink2 under the number (accentContrast on the picked day).

import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { memo, type Ref, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, type Role, StyleSheet, View } from 'react-native';

import {
  addMonths,
  addMonthsToDate,
  dateA11yLabel,
  dateButtonLabel,
  dateFieldText,
  dayState,
  type DayState,
  focusKeyOf,
  monthGrid,
  monthOf,
  monthTitle,
  moveFocus,
  moveWeekFocus,
  type PickMode,
  type PickValue,
  type QuickChoice,
  quickChoicesOf,
  type QuickSource,
  weekFieldText,
  weekMonth,
  weekOrDayFieldText,
  weekPreview,
  type WeekState,
  weekState,
} from '@/core/domain/datePick';
import { jumpLine } from '@/core/domain/calendarJump';
import { typedPreview } from '@/core/domain/dateQuery';
import { addDays, isoWeekday, isoWeekOf, weekParts, weekRange } from '@/core/domain/isoWeek';
import type { IsoDate, IsoWeek } from '@/core/domain/types';
import { contentWidth, DATE_CHIP_GAP, DATE_FIELD_GAP, DATE_HEAD_GAP, DATE_PREVIEW_GAP, DATE_PREVIEW_HEIGHT, DATE_PREVIEW_LINE, DATE_QUICK_GAP, DATE_TITLE_GAP, DATE_TITLE_ROW, DATE_WEEKDAY_ROW } from '@/core/layout/datePickerFrame';
import { JUMP_CHIP_PAD } from '@/core/layout/jumpPicker';
import { useRenderProbe } from '@/dev/renderProbe';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { DatePickerGeometryContext, DatePickerTypingContext } from '@/ui/common/DatePickerLayer';
import { Eyebrow } from '@/ui/common/Eyebrow';
import { Field } from '@/ui/common/Field';
import { IconButton, isTouchPointer } from '@/ui/common/IconButton';
import { TOUCH_TARGET_MIN } from '@/ui/state/density';
import { FONT, LINE, RADIUS, TRACKING, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

export interface DatePickerProps {
  /** Today (from the caller: the store's day clock). */
  today: IsoDate;
  /** The picked day; absent = none yet (the grid opens on today's month). */
  value?: IsoDate;
  /** A day was picked (`{ date }`; G28 hands on `{ week }`, `{ none }` where `allowNone`). */
  onPick: (value: PickValue) => void;
  /** r13-g27: Enter on the unchanged field – the window closes without a change. */
  onClose?: () => void;
  /** r13-g27 (G27-E1): the window opened by a character typed on its trigger – the field starts with it. */
  seed?: string;
  /**
   * 'day' (default) or, r13-g28, 'week': a row is the target and `onPick` hands on `{ week }`; r13-g30 'weekOrDay': a week cell
   * hands on `{ week }`, a day `{ date }`.
   */
  mode?: PickMode;
  /** r13-g28: the picked week (week mode, and r13-g30 „week or day“: its band); absent = none yet (the grid opens on this week's month). */
  week?: IsoWeek;
  /** r13-g28: the caller's reason a week cannot be picked (week mode), undefined = pickable. */
  disabledWeek?: (week: IsoWeek) => string | undefined;
  /** The kind of field for the quick choices (G25-E6), or r13-g29 the caller's own choices („Nächstes Mal“); none = no quick choices. */
  quick?: QuickSource;
  min?: IsoDate;
  max?: IsoDate;
  /** The caller's reason a day cannot be picked (e.g. „vor Beginn“), undefined = pickable. */
  disabled?: (date: IsoDate) => string | undefined;
  /** Start of a span (the end field): the band runs from here to the value; an end's quick choices count from it. */
  rangeFrom?: IsoDate;
  /** „Ohne Datum“ may be chosen (typed „ohne“ or an empty field). */
  allowNone?: boolean;
  /** Days that already carry something (a dot under the number; r13-g30: the details' busy days, read once per month). */
  marks?: (date: IsoDate) => boolean;
  /**
   * r14-kw (KE6): the window „Springen zu“ (JumpPicker) – its line of words under the field (core calendarJump jumpLine: never blank),
   * the buttons in the frame's grid (DatePickerGeometry.jump) and, on the phone across, its heading over the left column.
   */
  jump?: { heading: string };
}

const WEEKDAY_HEAD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'] as const;
const WEB = Platform.OS === 'web';

/** The face of a day inside its cell: the cell less this all round (the band and the faces of neighbours do not touch). */
const FACE_INSET = 2;
/**
 * A day of the grid: on the web a WAI-ARIA gridcell (RN's Role type lacks it, RN-Web hands it to the DOM as it is); natively a
 * button, which VoiceOver and TalkBack know.
 */
const CELL_ROLE = (Platform.OS === 'web' ? 'gridcell' : 'button') as Role;
/** r13-g28: the week mode on the web a listbox of weeks (RN's Role type lacks it), natively each row a button. */
const WEEKS_ROLE = (Platform.OS === 'web' ? 'listbox' : 'none') as Role;
const WEEK_ROLE = (Platform.OS === 'web' ? 'option' : 'button') as Role;
/** Web: hidden from assistive technology (the weekday head of the week mode: each option names its week). */
const HIDDEN = (Platform.OS === 'web' ? { 'aria-hidden': true } : {}) as object;
/** r13-g30: room under the number for the busy dot (the number rises by half of it). */
const DOT_ROOM = 4;
/** Web mark of a busy day's dot (r13-g30; tests read it). */
const MARK_DATA = (Platform.OS === 'web' ? { dataSet: { dpmark: '1' } } : {}) as object;
/** Opacity of an unpickable day (G26-E5). */
const DISABLED_OPACITY = 0.4;
/** The ring of the typed candidate: the app's focus ring (`:focus-visible`, `_layout.tsx`: 2 px accent, 2 px apart). */
const RING_WIDTH = 2;
const RING_OFFSET = 2;

/** Natively the field keeps its focus on Enter (an error stays to be corrected); on the web Enter is taken in onKeyPress. */
const SUBMIT_KEEPS_FOCUS = (Platform.OS === 'web' ? {} : { submitBehavior: 'submit' }) as object;
/**
 * Web (R13-G27-B1): a press on a quick choice leaves the focus where it is, as a combobox's options do – the field keeps it, and
 * with it the on-screen keyboard and, on the phone, the folded month. Otherwise the press's mousedown took the field's focus, the
 * month unfolded, the sheet grew upwards and the click landed beside the chip: the first tap took nothing. The press takes the
 * choice and closes the window anyway; the keys still reach the chips by Tab.
 */
const QUICK_KEEPS_FOCUS = (WEB ? { onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault() } : {}) as object;

/** The cell that takes the focus: the value in the shown month, else today, else the first pickable day of the month. */
function focusDay(days: { date: IsoDate; state: DayState }[], value: IsoDate | undefined, today: IsoDate): IsoDate | undefined {
  const pickable = days.filter((d) => d.state.inMonth && d.state.disabledReason === undefined);
  return (pickable.find((d) => d.date === value) ?? pickable.find((d) => d.date === today) ?? pickable[0])?.date;
}

/** `data-dpstate`: the cell's states as words (tests and the reviewer read them). */
function stateWords(s: DayState): string {
  const words = [s.selected && 'selected', s.today && 'today', s.inRange && 'range', s.past && 'past', !s.inMonth && 'out', s.disabledReason !== undefined && 'disabled'].filter(Boolean);
  return words.length ? words.join(' ') : 'plain';
}

/** `data-dpstate` of a week row (r13-g28). */
function weekWords(s: WeekState): string {
  const words = [s.selected && 'selected', s.current && 'current', s.past && 'past', s.disabledReason !== undefined && 'disabled'].filter(Boolean);
  return words.length ? words.join(' ') : 'plain';
}

interface WeekRowData {
  week: IsoWeek;
  state: WeekState;
  days: { date: IsoDate; state: DayState }[];
}

/** The row that takes the focus in week mode: the picked week in the shown month, else this week, else the first row of the month. */
function focusWeekOf(rows: readonly WeekRowData[], value: IsoWeek | undefined, month: string): IsoWeek | undefined {
  const pickable = rows.filter((r) => r.state.disabledReason === undefined);
  return (pickable.find((r) => r.week === value) ?? pickable.find((r) => r.state.current) ?? pickable.find((r) => weekMonth(r.week) === month) ?? pickable[0])?.week;
}

/** A quick choice's day as its tooltip and its spoken addition. */
function choiceDay(c: QuickChoice): { tip?: string; spoken?: string } {
  if ('date' in c.value) return { tip: dateButtonLabel(c.value.date), spoken: dateA11yLabel(c.value.date) };
  if ('week' in c.value) return { tip: weekPreview(c.value.week), spoken: weekPreview(c.value.week) };
  return {};
}

/** A key event as RN-Web hands it on (the DOM event's fields, some also on `nativeEvent`). */
interface KeyLike {
  key?: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  nativeEvent?: { key?: string; shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean };
  preventDefault?: () => void;
  stopPropagation?: () => void;
}

function keyOf(e: KeyLike): { key: string; shift: boolean; modified: boolean } {
  const n = e.nativeEvent ?? {};
  return { key: n.key ?? e.key ?? '', shift: !!(n.shiftKey ?? e.shiftKey), modified: !!(n.ctrlKey ?? e.ctrlKey) || !!(n.metaKey ?? e.metaKey) || !!(n.altKey ?? e.altKey) };
}

/** The month the window opens on: the value's – an end lying before its start opens at the start (R13-G26-B6) –, else today's. */
function openMonth(value: IsoDate | undefined, rangeFrom: IsoDate | undefined, today: IsoDate): string {
  if (value !== undefined && rangeFrom !== undefined && value < rangeFrom) return monthOf(rangeFrom);
  return monthOf(value ?? today);
}

export function DatePicker({ today, value, onPick, onClose, seed, mode = 'day', week, disabledWeek, quick, min, max, disabled, rangeFrom, allowNone, marks, jump }: DatePickerProps) {
  useRenderProbe('DatePicker');
  const theme = useTheme();
  const g = useContext(DatePickerGeometryContext);
  const { folded, onTyping } = useContext(DatePickerTypingContext);
  const touch = isTouchPointer();
  const rootRef = useRef<View>(null);
  const weekMode = mode === 'week';
  // r13-g30: „week or day“ – the day grid whose week cells pick their week
  const both = mode === 'weekOrDay';
  const initialText = weekMode ? (week ? weekFieldText(week) : '') : both ? weekOrDayFieldText(value, week) : value ? dateFieldText(value) : '';
  const [text, setText] = useState(seed ?? initialText);
  const [month, setMonth] = useState(() => (weekMode || (both && value === undefined) ? weekMonth(week ?? isoWeekOf(today)) : openMonth(value, rangeFrom, today)));
  // the grid's one tab stop (roving): the day the keys or the typing moved it to; unset or not in the shown month = the default
  const [focusDate, setFocusDate] = useState<IsoDate | undefined>(undefined);
  // the week mode's stop (r13-g28), and r13-g30 the week cell holding the stop in „week or day“: the week the keys or the typing
  // moved it to
  const [focusWeek, setFocusWeek] = useState<IsoWeek | undefined>(undefined);
  // an end's band follows the pointer (G26-E5 „vom Beginn bis Wahl bzw. Zeiger“): to the hovered day, if it lies from the start on
  const [hover, setHover] = useState<IsoDate | undefined>(undefined);
  // a day (or week) the keys moved the focus to: focused once it is drawn (paging to another month mounts it first)
  const pendingFocus = useRef<IsoDate | undefined>(undefined);
  const pendingWeek = useRef<IsoWeek | undefined>(undefined);

  const previewOf = useCallback(
    (t: string) => typedPreview(t, { today, mode, min, max, allowNone, initial: initialText, rangeFrom, disabled, disabledWeek }),
    [today, mode, min, max, allowNone, initialText, rangeFrom, disabled, disabledWeek],
  );
  const preview = useMemo(() => previewOf(text), [previewOf, text]);
  const candidate = preview.kind === 'pick' && 'date' in preview.value ? preview.value.date : undefined;
  const candidateWeek = preview.kind === 'pick' && 'week' in preview.value ? preview.value.week : undefined;
  const choices = useMemo(() => (quick ? quickChoicesOf(quick, { today, from: rangeFrom, min, max, disabled, disabledWeek }) : []), [quick, today, rangeFrom, min, max, disabled, disabledWeek]);

  const bandTo = rangeFrom !== undefined && hover !== undefined && hover >= rangeFrom ? hover : value;
  const rows = useMemo(() => {
    if (weekMode) return [];
    return monthGrid(month).map((row) => ({
      week: row.week,
      days: row.days.map((date) => {
        // the band to the value comes from the core; under the pointer it runs to the hovered day instead
        const state = dayState(date, { today, month, value: bandTo, min, max, rangeFrom, disabled });
        return { date, state: { ...state, selected: date === value } };
      }),
    }));
  }, [weekMode, month, today, value, bandTo, min, max, rangeFrom, disabled]);
  const days = rows.flatMap((r) => r.days);
  const kept = days.find((d) => d.date === focusDate && d.state.inMonth && d.state.disabledReason === undefined);
  // r13-g30: the rows' weeks in „week or day“ (picked = the band, this week, unpickable) …
  const rowStates = useMemo(() => (both ? rows.map((r) => weekState(r.week, { today, value: week, min, max, disabled: disabledWeek })) : []), [both, rows, today, week, min, max, disabledWeek]);
  const pickableRow = (w: IsoWeek | undefined) => rows.some((r, i) => r.week === w && rowStates[i]?.disabledReason === undefined);
  // … and the week cell holding the stop: the one the keys or the typing moved it to, else – no day picked – the picked week's
  const kwStop = !both ? undefined : pickableRow(focusWeek) ? focusWeek : focusDate === undefined && value === undefined && pickableRow(week) ? week : undefined;
  const stop = weekMode || kwStop !== undefined ? undefined : (kept?.date ?? focusDay(days, value, today));

  // r13-g28: the week mode's rows – the week's state (picked, this week, past, unpickable) and its days (today, past, in the month)
  const weekRows = useMemo<WeekRowData[]>(() => {
    if (!weekMode) return [];
    return monthGrid(month).map((row) => ({
      week: row.week,
      state: weekState(row.week, { today, value: week, min, max, disabled: disabledWeek }),
      days: row.days.map((date) => ({ date, state: dayState(date, { today, month }) })),
    }));
  }, [weekMode, month, today, week, min, max, disabledWeek]);
  const keptWeek = weekRows.find((r) => r.week === focusWeek && r.state.disabledReason === undefined);
  const weekStop = weekMode ? (keptWeek?.week ?? focusWeekOf(weekRows, week, month)) : undefined;

  const findEl = (selector: string): HTMLElement | null => {
    const root = rootRef.current as unknown as HTMLElement | null;
    return WEB && root && typeof root.querySelector === 'function' ? root.querySelector<HTMLElement>(selector) : null;
  };
  const cellEl = (date: IsoDate) => findEl(`[data-dpcell="${date}"]`);
  // the week's target: its row in week mode, its week cell in „week or day“ (r13-g30)
  const weekEl = (w: IsoWeek) => findEl(both ? `[data-dpkw="${w}"]` : `[data-dpweek="${w}"]`);
  // after a render that moved the stop by a key: the focus follows it
  useLayoutEffect(() => {
    const date = pendingFocus.current;
    const w = pendingWeek.current;
    const el = date !== undefined ? cellEl(date) : w !== undefined ? weekEl(w) : null;
    if (!el) return;
    pendingFocus.current = undefined;
    pendingWeek.current = undefined;
    el.focus();
  });

  const pick = useCallback((date: IsoDate) => onPick({ date }), [onPick]);
  const pickWeek = useCallback((w: IsoWeek) => onPick({ week: w }), [onPick]);
  // only an end tracks the pointer: a start's window renders nothing while the pointer moves over it
  const hoverDay = useCallback((date: IsoDate, on: boolean) => setHover((h) => (on ? date : h === date ? undefined : h)), []);
  const onHover = rangeFrom !== undefined ? hoverDay : undefined;

  /** Typing: the preview's candidate shows – its month, ringed, the grid's stop – but nothing is taken (G27-E2). */
  const onText = (t: string) => {
    setText(t);
    const p = previewOf(t);
    if (p.kind === 'pick' && 'date' in p.value) {
      setMonth(monthOf(p.value.date));
      setFocusDate(p.value.date);
      // r13-g30: a typed day takes the stop off a week cell
      if (both) setFocusWeek(undefined);
    } else if (p.kind === 'pick' && 'week' in p.value) {
      // r13-g28: the typed week's month (its Thursday's), the row ringed and the stop
      setMonth(weekMonth(p.value.week));
      setFocusWeek(p.value.week);
    }
  };
  /** Enter in the field: a valid preview is taken, the unchanged field closes, an empty or wrong one stays (the reason shows). */
  const submit = () => {
    if (preview.kind === 'pick') onPick(preview.value);
    else if (preview.kind === 'unchanged') onClose?.();
  };
  /** ↓ from the field: into the grid, on the stop (on the phone the month unfolds first). */
  const toGrid = () => {
    const target = weekMode ? weekStop : kwStop;
    if (weekMode || target !== undefined) {
      if (target === undefined) return;
      const row = weekEl(target);
      if (row) row.focus();
      else {
        pendingWeek.current = target;
        onTyping(false);
      }
      return;
    }
    if (stop === undefined) return;
    const el = cellEl(stop);
    if (el) {
      el.focus();
      return;
    }
    pendingFocus.current = stop;
    onTyping(false);
  };
  const onFieldKey = (e: KeyLike) => {
    const { key, modified } = keyOf(e);
    if (modified) return;
    if (key === 'Enter') {
      e.preventDefault?.();
      submit();
    } else if (key === 'ArrowDown') {
      e.preventDefault?.();
      toGrid();
    }
  };
  // the mouse's and the keyboard's first focus marks the whole field at once (RN-Web's selectTextOnFocus marks a task later:
  // letters typed meanwhile would be replaced); a seed keeps its caret after the character
  const onFieldFocus = (e: { target?: unknown; nativeEvent?: { target?: unknown } }) => {
    onTyping(true);
    if (!WEB || seed !== undefined) return;
    const el = (e.target ?? e.nativeEvent?.target) as HTMLInputElement | null;
    if (!el || typeof el.select !== 'function') return;
    const before = el.value;
    el.select();
    // Safari marks only a moment later; then too, unless something was typed meanwhile
    setTimeout(() => {
      if (document.activeElement === el && el.value === before) el.select();
    }, 0);
  };

  const page = (n: 1 | -1) => {
    setMonth((m) => addMonths(m, n));
    // the stop moves by a month as well (the same day, cut at the month's end; APG date picker)
    if (stop !== undefined) setFocusDate(addMonthsToDate(stop, n));
    // week mode (and r13-g30 a week cell's stop): the week of its Thursday a month on
    const w = weekStop ?? kwStop;
    if (w !== undefined) setFocusWeek(isoWeekOf(addMonthsToDate(addDays(weekRange(w).monday, 3), n)));
  };

  // the grid's keys (G27-E1), web and a hardware keyboard; the cells call it with a stable function (memoised cells)
  const cellKeyRef = useRef<(date: IsoDate, e: KeyLike) => void>(() => undefined);
  useLayoutEffect(() => {
    cellKeyRef.current = (date, e) => {
      const { key, shift, modified } = keyOf(e);
      if (modified) return;
      if (key === ' ' || key === 'Spacebar') {
        // Space picks (Enter is the press's own)
        e.preventDefault?.();
        pick(date);
        return;
      }
      const k = focusKeyOf(key, shift);
      if (!k) return;
      e.preventDefault?.();
      e.stopPropagation?.();
      // r13-g30 (G30-E1): ← from a Monday reaches its week cell
      const own = isoWeekOf(date);
      if (both && k === 'ArrowLeft' && isoWeekday(date) === 1 && pickableRow(own)) {
        pendingWeek.current = own;
        setFocusWeek(own);
        return;
      }
      const next = moveFocus(date, k, { today, min, max, disabled });
      if (next === date) return;
      pendingFocus.current = next;
      setFocusDate(next);
      if (both) setFocusWeek(undefined);
      if (monthOf(next) !== month) setMonth(monthOf(next));
    };
  });
  const onCellKey = useCallback((date: IsoDate, e: KeyLike) => cellKeyRef.current(date, e), []);

  // r13-g30 (G30-E1): the keys on a week cell of „week or day“ – → its Monday, ↑/↓ a week, Bild a month, Pos1/Ende the first/last
  // row, T this week (core moveWeekFocus); Enter (the press) or Space picks the week, ← stays
  const kwKeyRef = useRef<(w: IsoWeek, e: KeyLike) => void>(() => undefined);
  useLayoutEffect(() => {
    kwKeyRef.current = (w, e) => {
      const { key, shift, modified } = keyOf(e);
      if (modified) return;
      if (key === ' ' || key === 'Spacebar') {
        e.preventDefault?.();
        pickWeek(w);
        return;
      }
      const k = focusKeyOf(key, shift);
      if (!k) return;
      e.preventDefault?.();
      e.stopPropagation?.();
      if (k === 'ArrowLeft') return;
      if (k === 'ArrowRight') {
        const monday = weekRange(w).monday;
        const first = moveFocus(addDays(monday, -1), 'ArrowRight', { today, min, max, disabled });
        if (isoWeekOf(first) !== w) return;
        pendingFocus.current = first;
        setFocusWeek(undefined);
        setFocusDate(first);
        if (monthOf(first) !== month) setMonth(monthOf(first));
        return;
      }
      const next = moveWeekFocus(w, k, { today, month, min, max, disabled: disabledWeek });
      if (next === w) return;
      pendingWeek.current = next;
      setFocusWeek(next);
      const paging = k === 'PageUp' || k === 'PageDown' || k === 'Shift+PageUp' || k === 'Shift+PageDown';
      if (paging || !rows.some((r) => r.week === next)) setMonth(weekMonth(next));
    };
  });
  const onKwKey = useCallback((w: IsoWeek, e: KeyLike) => kwKeyRef.current(w, e), []);

  // r13-g28: the week mode's keys (G28-E1, core moveWeekFocus): ↑/↓ a week, Bild a month, Pos1/Ende the first/last row, T this
  // week; a month key shows the target's month, any other key only when the target's row is not in the grid
  const weekKeyRef = useRef<(w: IsoWeek, e: KeyLike) => void>(() => undefined);
  useLayoutEffect(() => {
    weekKeyRef.current = (w, e) => {
      const { key, shift, modified } = keyOf(e);
      if (modified) return;
      if (key === ' ' || key === 'Spacebar') {
        e.preventDefault?.();
        pickWeek(w);
        return;
      }
      const k = focusKeyOf(key, shift);
      if (!k) return;
      e.preventDefault?.();
      e.stopPropagation?.();
      const next = moveWeekFocus(w, k, { today, month, min, max, disabled: disabledWeek });
      if (next === w) return;
      pendingWeek.current = next;
      setFocusWeek(next);
      const paging = k === 'PageUp' || k === 'PageDown' || k === 'Shift+PageUp' || k === 'Shift+PageDown';
      if (paging || !weekRows.some((r) => r.week === next)) setMonth(weekMonth(next));
    };
  });
  const onWeekKey = useCallback((w: IsoWeek, e: KeyLike) => weekKeyRef.current(w, e), []);

  const title = monthTitle(month);
  // r14-kw (KE6): the window „Springen zu“ – its column's width, one line of words, the buttons' grid; across the month stands beside it
  const cut = jump ? g.jump : undefined;
  const across = folded ? undefined : cut?.across;
  const cw = cut?.width ?? contentWidth(g);
  const previewText = jump ? jumpLine(preview, { value, week: week ?? isoWeekOf(today) }, today) : preview.kind === 'pick' || preview.kind === 'error' ? preview.text : '';
  // the words stand on the heading's line (it keeps the sheet's full inset on a narrow phone, DatePickerLayer)
  const choice = (c: QuickChoice) => {
    const d = choiceDay(c);
    return (
      <Chip
        key={c.key}
        theme={theme}
        size="s"
        height={cut?.face}
        pad={cut ? JUMP_CHIP_PAD - 1 : undefined}
        label={c.label}
        title={touch ? undefined : d.tip}
        accessibilityLabel={d.spoken ? `${c.label} (${d.spoken})` : c.label}
        onPress={() => onPick(c.value)}
        webData={{ dpquick: c.key }}
      />
    );
  };
  const weekdayHead = (
    <View role="row" {...(weekMode ? HIDDEN : null)} style={[styles.row, { height: DATE_WEEKDAY_ROW }]}>
      <Text role="columnheader" style={[styles.headCell, { width: g.kw, fontFamily: FONT.display, color: theme.c.muted }]}>
        KW
      </Text>
      {WEEKDAY_HEAD.map((d) => (
        <Text key={d} role="columnheader" style={[styles.headCell, { width: g.cell, fontFamily: FONT.display, color: theme.c.muted }]}>
          {d.toUpperCase()}
        </Text>
      ))}
    </View>
  );

  return (
    <View ref={rootRef} style={across !== undefined ? [styles.across, { columnGap: across }] : null}>
      <View style={cut ? { width: cw } : null}>
      {jump && across !== undefined ? (
        <Eyebrow theme={theme} style={styles.heading}>
          {jump.heading}
        </Eyebrow>
      ) : null}
      <Field
        theme={theme}
        mono
        value={text}
        onChangeText={onText}
        accessibilityLabel={weekMode ? 'Woche eintippen' : both ? 'Woche oder Tag eintippen' : 'Datum eintippen'}
        // R13-G28-B1: short enough for the 256-px field with the mouse (mono) – „kw 7 2027“ cut the week's off at „15.1“
        placeholder={weekMode ? 'z. B. 46, kw 7, 15.11.' : both ? 'z. B. kw 46, 15.11., Fr' : 'z. B. 15.11., morgen, Fr'}
        autoCorrect={false}
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
        returnKeyType="done"
        enterKeyHint="done"
        onFocus={onFieldFocus}
        onBlur={() => onTyping(false)}
        onKeyPress={WEB ? (e) => onFieldKey(e as unknown as KeyLike) : undefined}
        onSubmitEditing={WEB ? undefined : submit}
        {...SUBMIT_KEEPS_FOCUS}
        {...(WEB ? { dataSet: { dpinput: '1' } } : {})}
        style={{ height: g.field, width: cw }}
      />
      <Text
        accessibilityLiveRegion="polite"
        // R14-KW-G1: the words begin at the field's left edge, as the heading above it (before: 7 px further in on narrow phones)
        style={[styles.preview, { marginTop: DATE_FIELD_GAP, minHeight: cut ? DATE_PREVIEW_LINE : DATE_PREVIEW_HEIGHT, width: cw, fontFamily: FONT.ui, color: preview.kind === 'error' ? theme.c.bad : theme.c.ink2 }]}
        {...(WEB ? { dataSet: { dppreview: preview.kind } } : {})}
      >
        {previewText}
      </Text>
      {choices.length === 0 ? null : cut ? (
        <View role="group" aria-label="Schnellwahl" {...QUICK_KEEPS_FOCUS} style={{ width: cw, marginTop: cut.quickGap, rowGap: g.chipRowGap }}>
          {cut.grid.rows.map((row) => (
            <View key={row[0]} style={[styles.quickRow, { columnGap: cut.grid.gap }]}>
              {row.map((i) => (
                <View key={i} style={{ width: cut.grid.cell }}>
                  {choices[i] ? choice(choices[i]) : null}
                </View>
              ))}
            </View>
          ))}
        </View>
      ) : (
        <View role="group" aria-label="Schnellwahl" {...QUICK_KEEPS_FOCUS} style={[styles.quick, { width: cw, marginTop: DATE_PREVIEW_GAP, rowGap: g.chipRowGap, columnGap: DATE_CHIP_GAP }]}>
          {choices.map(choice)}
        </View>
      )}
      </View>
      {folded ? null : (
        <View style={{ marginTop: across !== undefined ? 0 : (cut?.quickGap ?? DATE_QUICK_GAP) }}>
          <View style={[styles.head, { height: g.head }]}>
            <IconButton theme={theme} surface="surface" size={32} label="Voriger Monat" title="Voriger Monat" onPress={() => page(-1)} webData={{ dpprev: '1' }}>
              {(c) => <ChevronLeft size={16} color={c} />}
            </IconButton>
            <Text accessibilityLiveRegion="polite" numberOfLines={1} style={[styles.month, { fontFamily: FONT.uiSemibold, color: theme.c.ink }]} {...(WEB ? { dataSet: { dpmonth: month } } : {})}>
              {title}
            </Text>
            <IconButton theme={theme} surface="surface" size={32} label="Nächster Monat" title="Nächster Monat" onPress={() => page(1)} webData={{ dpnext: '1' }}>
              {(c) => <ChevronRight size={16} color={c} />}
            </IconButton>
          </View>
          {weekMode ? (
            <View style={{ marginTop: DATE_HEAD_GAP }}>
              {weekdayHead}
              <View role={WEEKS_ROLE} aria-label={title}>
                {weekRows.map((row) => (
                  <WeekRow
                    key={row.week}
                    theme={theme}
                    week={row.week}
                    state={row.state}
                    days={row.days}
                    kw={g.kw}
                    cell={g.cell}
                    focus={row.week === weekStop}
                    candidate={row.week === candidateWeek}
                    onPick={pickWeek}
                    onKey={onWeekKey}
                  />
                ))}
              </View>
            </View>
          ) : (
          <View role="grid" aria-label={title} style={{ marginTop: DATE_HEAD_GAP }}>
            {weekdayHead}
            {rows.map((row, i) =>
              both ? (
                <PickRow
                  key={row.week}
                  theme={theme}
                  week={row.week}
                  state={rowStates[i]}
                  days={row.days}
                  kw={g.kw}
                  cell={g.cell}
                  reach={touch && g.kw < TOUCH_TARGET_MIN ? Math.min(g.padX, TOUCH_TARGET_MIN - g.kw) : 0}
                  kwFocus={row.week === kwStop}
                  candidate={row.week === candidateWeek}
                  dayStop={stop !== undefined && row.days.some((d) => d.date === stop) ? stop : undefined}
                  dayCandidate={candidate !== undefined && row.days.some((d) => d.date === candidate) ? candidate : undefined}
                  marks={marks}
                  onPickWeek={pickWeek}
                  onPickDay={pick}
                  onDayKey={onCellKey}
                  onKwKey={onKwKey}
                />
              ) : (
              <View key={row.week} role="row" style={[styles.row, { height: g.cell }]}>
                <Text role="rowheader" aria-label={`KW ${weekParts(row.week).week}`} style={[styles.kw, { width: g.kw, lineHeight: g.cell, fontFamily: FONT.mono, color: theme.c.muted }]}>
                  {weekParts(row.week).week}
                </Text>
                {row.days.map(({ date, state }) => (
                  <DayCell
                    key={date}
                    theme={theme}
                    date={date}
                    state={state}
                    size={g.cell}
                    focus={date === stop}
                    candidate={date === candidate}
                    mark={!!marks?.(date)}
                    rangeStart={state.inRange && date === rangeFrom}
                    rangeEnd={state.inRange && date === bandTo}
                    onPick={pick}
                    onHover={onHover}
                    onKey={onCellKey}
                  />
                ))}
              </View>
              ),
            )}
          </View>
          )}
        </View>
      )}
    </View>
  );
}

interface WeekRowProps {
  theme: Theme;
  week: IsoWeek;
  state: WeekState;
  days: readonly { date: IsoDate; state: DayState }[];
  /** Width of the week column and edge of a day cell (the row is a cell high: 32 with the mouse, 44 at the touch). */
  kw: number;
  cell: number;
  /** The rows' one tab stop (roving focus, as the days in day mode). */
  focus: boolean;
  /** The week the typed text names: ringed as the focus ring, not taken. */
  candidate: boolean;
  onPick: (week: IsoWeek) => void;
  onKey: (week: IsoWeek, e: KeyLike) => void;
}

/** A row renders again only when what it shows changes (the pointer's light is the Pressable's own state). */
function sameRow(a: WeekRowProps, b: WeekRowProps): boolean {
  const s = a.state;
  const t = b.state;
  return (
    a.theme === b.theme &&
    a.week === b.week &&
    a.days === b.days &&
    a.kw === b.kw &&
    a.cell === b.cell &&
    a.focus === b.focus &&
    a.candidate === b.candidate &&
    a.onPick === b.onPick &&
    a.onKey === b.onKey &&
    s.selected === t.selected &&
    s.current === t.current &&
    s.past === t.past &&
    s.disabledReason === t.disabledReason
  );
}

/**
 * r13-g28 (G28-E1): one week of the week mode. The whole row is the target (its number, any of its days); the pointer lights the
 * row (controlHover), the picked week is a band in accentWash with its number in accentInk; today keeps its ring. The week number
 * reads as the row's label (ink2, not muted as in day mode), quiet days (past, other months) turn ink2 on a lit row (muted lacks
 * 4.5:1 on Deep's controlHover and accentWash).
 */
const WeekRow = memo(function WeekRow({ theme, week, state, days, kw, cell, focus, candidate, onPick, onKey }: WeekRowProps) {
  const reason = state.disabledReason;
  const off = reason !== undefined;
  const ref = useMemo(() => reasonRef(reason), [reason]);
  const web = WEB
    ? {
        tabIndex: (focus && !off ? 0 : -1) as 0 | -1,
        onKeyDown: (e: KeyLike) => onKey(week, e),
        dataSet: { dpweek: week, dpstate: weekWords(state), ...(focus ? { dpfocus: '1' } : {}), ...(candidate ? { dpcandidate: '1' } : {}) },
      }
    : {};
  const ring = candidate ? ({ outlineStyle: 'solid', outlineWidth: RING_WIDTH, outlineOffset: RING_OFFSET, outlineColor: theme.c.accent } as object) : null;
  const n = weekParts(week).week;
  return (
    <Pressable
      ref={ref}
      role={WEEK_ROLE}
      accessibilityLabel={weekPreview(week)}
      aria-selected={state.selected}
      aria-current={state.current ? 'date' : undefined}
      aria-disabled={off || undefined}
      disabled={off}
      focusable={WEB ? false : focus && !off}
      onPress={() => onPick(week)}
      {...web}
      style={[styles.row, styles.weekRow, { height: cell, width: kw + 7 * cell }, ring]}
    >
      {({ hovered, pressed }: HoverState) => {
        const hot = !off && (!!hovered || pressed);
        const lit = state.selected || hot;
        return (
          <>
            <View style={[styles.weekBand, { top: FACE_INSET, bottom: FACE_INSET, backgroundColor: state.selected ? theme.c.accentWash : hot ? theme.c.controlHover : 'transparent' }]} />
            <View style={[styles.weekBody, { opacity: off ? DISABLED_OPACITY : 1 }]}>
              <Text style={[styles.kw, styles.weekNumber, { width: kw, lineHeight: cell, fontFamily: state.selected ? FONT.monoSemibold : FONT.mono, color: state.selected ? theme.c.accentInk : theme.c.ink2 }]}>{n}</Text>
              {days.map(({ date, state: d }) => (
                <WeekDay key={date} theme={theme} date={date} state={d} size={cell} lit={lit} />
              ))}
            </View>
          </>
        );
      }}
    </Pressable>
  );
}, sameRow);

/** A day inside a week row: no target of its own (the row is), today with its ring, quiet days muted (ink2 on a lit row). */
function WeekDay({ theme, date, state, size, lit }: { theme: Theme; date: IsoDate; state: DayState; size: number; lit: boolean }) {
  const quiet = state.past || !state.inMonth;
  const color = state.today ? theme.c.accentInk : !quiet ? theme.c.ink : lit ? theme.c.ink2 : theme.c.muted;
  return (
    <View style={[styles.cell, { width: size, height: size }]} {...(WEB ? { dataSet: { dpcell: date, dpstate: stateWords(state) } } : {})}>
      <View style={[styles.face, { width: size - 2 * FACE_INSET, height: size - 2 * FACE_INSET, backgroundColor: 'transparent', borderColor: state.today ? theme.c.accent : 'transparent' }]}>
        <Text style={[styles.day, { fontFamily: state.today ? FONT.uiSemibold : FONT.uiMedium, color }]}>{Number(date.slice(8))}</Text>
      </View>
    </View>
  );
}

interface PickRowProps {
  theme: Theme;
  week: IsoWeek;
  state: WeekState;
  days: readonly { date: IsoDate; state: DayState }[];
  kw: number;
  cell: number;
  /** At the touch: how far the week cell's target reaches into the inset on its left, so it is 44 px wide (a 375-px phone). */
  reach: number;
  /** The week cell holds the grid's one tab stop. */
  kwFocus: boolean;
  /** The typed text names this week: the row is ringed (not taken). */
  candidate: boolean;
  /** The stop and the typed candidate when they lie on a day of this row. */
  dayStop?: IsoDate;
  dayCandidate?: IsoDate;
  marks?: (date: IsoDate) => boolean;
  onPickWeek: (week: IsoWeek) => void;
  onPickDay: (date: IsoDate) => void;
  onDayKey: (date: IsoDate, e: KeyLike) => void;
  onKwKey: (week: IsoWeek, e: KeyLike) => void;
}

/**
 * r13-g30 (G30-E1): a row of „week or day“ – its week cell is a target of its own (the week: weekday and clock time stay), its
 * days pick their dates. The picked week lies on a band in accentWash with its number in accentInk semibold; the pointer (or a
 * press) on the week cell lights the whole row in controlHover – what a press there picks. Renders again only for its own
 * changes (the pointer's light is this row's state; the other rows stay).
 */
const PickRow = memo(function PickRow({ theme, week, state, days, kw, cell, reach, kwFocus, candidate, dayStop, dayCandidate, marks, onPickWeek, onPickDay, onDayKey, onKwKey }: PickRowProps) {
  const [hot, setHot] = useState(false);
  const reason = state.disabledReason;
  const off = reason !== undefined;
  const ref = useMemo(() => reasonRef(reason), [reason]);
  const lit = state.selected || (hot && !off);
  const n = weekParts(week).week;
  const web = WEB
    ? {
        tabIndex: (kwFocus && !off ? 0 : -1) as 0 | -1,
        onKeyDown: (e: KeyLike) => onKwKey(week, e),
        dataSet: { dpkw: week, dpstate: weekWords(state), ...(kwFocus ? { dpfocus: '1' } : {}) },
      }
    : {};
  const ring = candidate ? ({ outlineStyle: 'solid', outlineWidth: RING_WIDTH, outlineOffset: RING_OFFSET, outlineColor: theme.c.accent } as object) : null;
  return (
    <View role="row" style={[styles.row, styles.weekRow, { height: cell }, ring]} {...(WEB ? { dataSet: { dprow: week, dpstate: weekWords(state), ...(candidate ? { dpcandidate: '1' } : {}) } } : {})}>
      <View style={[styles.weekBand, { top: FACE_INSET, bottom: FACE_INSET, backgroundColor: state.selected ? theme.c.accentWash : lit ? theme.c.controlHover : 'transparent' }]} />
      <Pressable
        ref={ref}
        role={CELL_ROLE}
        accessibilityLabel={weekPreview(week)}
        aria-selected={state.selected}
        aria-current={state.current ? 'date' : undefined}
        aria-disabled={off || undefined}
        disabled={off}
        focusable={WEB ? false : kwFocus && !off}
        onPress={() => onPickWeek(week)}
        onHoverIn={() => setHot(true)}
        onHoverOut={() => setHot(false)}
        onPressIn={() => setHot(true)}
        onPressOut={() => setHot(false)}
        {...web}
        style={[styles.cell, { width: kw + reach, height: cell, marginLeft: -reach, paddingLeft: reach, opacity: off ? DISABLED_OPACITY : 1 }]}
      >
        {/* level with the day numbers, which rise over their busy dots */}
        <Text style={[styles.kw, styles.weekNumber, marks ? styles.kwOverDot : null, { width: kw, lineHeight: cell, fontFamily: state.selected ? FONT.monoSemibold : FONT.mono, color: state.selected ? theme.c.accentInk : theme.c.ink2 }]}>{n}</Text>
      </Pressable>
      {days.map(({ date, state: d }) => (
        <DayCell
          key={date}
          theme={theme}
          date={date}
          state={d}
          size={cell}
          focus={date === dayStop}
          candidate={date === dayCandidate}
          mark={!!marks?.(date)}
          lit={lit}
          dotRoom={!!marks}
          rangeStart={false}
          rangeEnd={false}
          onPick={onPickDay}
          onKey={onDayKey}
        />
      ))}
    </View>
  );
});

interface DayCellProps {
  theme: Theme;
  date: IsoDate;
  state: DayState;
  size: number;
  /** The grid's one tab stop (roving focus, G27-E1): web `tabIndex` 0, every other day −1. */
  focus: boolean;
  /** The day the typed text names (G27-E2): ringed as the focus ring, not taken. */
  candidate: boolean;
  /** r13-g30: a busy day (marks) – a 4-px dot in ink2 under the number. */
  mark: boolean;
  /** r13-g30: the day lies on a lit row (the picked week's band, the pointer on its week cell): quiet days turn ink2. */
  lit?: boolean;
  /** r13-g30: the grid shows busy dots – every number stands DOT_ROOM / 2 higher, the dot under it (the row stays level). */
  dotRoom?: boolean;
  rangeStart: boolean;
  rangeEnd: boolean;
  onPick: (date: IsoDate) => void;
  /** An end's window: the pointer entered (`true`) or left a pickable day. */
  onHover?: (date: IsoDate, on: boolean) => void;
  /** Web: a key on the focused day (the grid's keys). */
  onKey: (date: IsoDate, e: KeyLike) => void;
}

/** A cell renders again only when what it shows changes (the band moving with the pointer touches a few cells, not 42). */
function sameCell(a: DayCellProps, b: DayCellProps): boolean {
  const s = a.state;
  const t = b.state;
  return (
    a.theme === b.theme &&
    a.date === b.date &&
    a.size === b.size &&
    a.focus === b.focus &&
    a.candidate === b.candidate &&
    a.mark === b.mark &&
    a.lit === b.lit &&
    a.dotRoom === b.dotRoom &&
    a.rangeStart === b.rangeStart &&
    a.rangeEnd === b.rangeEnd &&
    a.onPick === b.onPick &&
    a.onHover === b.onHover &&
    a.onKey === b.onKey &&
    s.inMonth === t.inMonth &&
    s.today === t.today &&
    s.past === t.past &&
    s.selected === t.selected &&
    s.inRange === t.inRange &&
    s.disabledReason === t.disabledReason
  );
}

/** Web: the reason of an unpickable day as tooltip and description (RN-Web forwards neither `title` nor `aria-description`). */
function reasonRef(reason: string | undefined): Ref<View> {
  return (node: View | null) => {
    if (Platform.OS !== 'web' || !node) return;
    const el = node as unknown as HTMLElement;
    if (typeof el.setAttribute !== 'function') return;
    for (const attr of ['title', 'aria-description']) {
      if (reason) el.setAttribute(attr, reason);
      else el.removeAttribute(attr);
    }
  };
}

const DayCell = memo(function DayCell({ theme, date, state, size, focus, candidate, mark, lit, dotRoom, rangeStart, rangeEnd, onPick, onHover, onKey }: DayCellProps) {
  const reason = state.disabledReason;
  const off = reason !== undefined;
  const quiet = state.past || !state.inMonth || off;
  // a quiet day turns ink2 under the pointer and in the band: muted lacks 4.5:1 on Deep's controlHover and accentWash (contrast test)
  const inkOf = (lit: boolean) => (state.selected ? theme.c.accentContrast : state.today ? theme.c.accentInk : !quiet ? theme.c.ink : lit && !off ? theme.c.ink2 : theme.c.muted);
  const ref = useMemo(() => reasonRef(reason), [reason]);
  // web: one tab stop for the grid (R13-G26-B5 – RN-Web's Pressable gives every cell tabIndex 0 unless told), the keys on it
  const web = WEB
    ? {
        tabIndex: (focus && !off ? 0 : -1) as 0 | -1,
        onKeyDown: (e: KeyLike) => onKey(date, e),
        dataSet: { dpcell: date, dpstate: stateWords(state), ...(focus ? { dpfocus: '1' } : {}), ...(candidate ? { dpcandidate: '1' } : {}) },
      }
    : {};
  const ring = candidate ? ({ outlineStyle: 'solid', outlineWidth: RING_WIDTH, outlineOffset: RING_OFFSET, outlineColor: theme.c.accent } as object) : null;
  return (
    <Pressable
      ref={ref}
      role={CELL_ROLE}
      accessibilityLabel={dateA11yLabel(date)}
      aria-selected={state.selected}
      aria-current={state.today ? 'date' : undefined}
      aria-disabled={off || undefined}
      disabled={off}
      focusable={WEB ? false : focus && !off}
      onPress={() => onPick(date)}
      onHoverIn={onHover && !off ? () => onHover(date, true) : undefined}
      onHoverOut={onHover && !off ? () => onHover(date, false) : undefined}
      {...web}
      style={[styles.cell, { width: size, height: size }, ring]}
    >
      {({ hovered, pressed }: HoverState) => (
        <>
          {state.inRange ? (
            <View
              style={[
                styles.band,
                { top: FACE_INSET, bottom: FACE_INSET, left: rangeStart ? FACE_INSET : 0, right: rangeEnd ? FACE_INSET : 0, backgroundColor: theme.c.accentWash },
                rangeStart ? styles.bandStart : null,
                rangeEnd ? styles.bandEnd : null,
              ]}
            />
          ) : null}
          <View
            style={[
              styles.face,
              {
                width: size - 2 * FACE_INSET,
                height: size - 2 * FACE_INSET,
                // pressed and hovered share controlHover: a pick closes the window at once, and today's accentInk lacks 4.5:1 on
                // controlPressed (4.17 to 4.30:1)
                backgroundColor: state.selected ? theme.c.accentFill : !off && (pressed || hovered) ? theme.c.controlHover : 'transparent',
                borderColor: state.today && !state.selected ? theme.c.accent : 'transparent',
                opacity: off ? DISABLED_OPACITY : 1,
              },
            ]}
          >
            <Text style={[styles.day, dotRoom ? styles.dayOverDot : null, { fontFamily: state.today || state.selected ? FONT.uiSemibold : FONT.uiMedium, color: inkOf(!!hovered || pressed || state.inRange || !!lit) }]}>{Number(date.slice(8))}</Text>
            {mark ? <View style={[styles.mark, { backgroundColor: state.selected ? theme.c.accentContrast : theme.c.ink2 }]} {...MARK_DATA} /> : null}
          </View>
        </>
      )}
    </Pressable>
  );
}, sameCell);

const styles = StyleSheet.create({
  preview: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  quick: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  // r14-kw (KE6): a row of the buttons' grid; the phone across: field and buttons on the left, the month on the right
  quickRow: { flexDirection: 'row' },
  across: { flexDirection: 'row', alignItems: 'flex-start' },
  heading: { height: DATE_TITLE_ROW, marginBottom: DATE_TITLE_GAP },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  month: { flex: 1, textAlign: 'center', fontSize: TYPE.control, lineHeight: LINE.control },
  row: { flexDirection: 'row', alignItems: 'center' },
  headCell: { textAlign: 'center', fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, letterSpacing: TRACKING.eyebrow },
  kw: { textAlign: 'center', fontSize: TYPE.eyebrow },
  cell: { alignItems: 'center', justifyContent: 'center' },
  band: { position: 'absolute' },
  // band and day share one corner, or the band shows at the day's corner
  bandStart: { borderTopLeftRadius: RADIUS.part, borderBottomLeftRadius: RADIUS.part },
  bandEnd: { borderTopRightRadius: RADIUS.part, borderBottomRightRadius: RADIUS.part },
  face: { alignItems: 'center', justifyContent: 'center', borderRadius: RADIUS.part, borderWidth: 1 },
  day: { fontSize: TYPE.chip, lineHeight: LINE.chip, fontVariant: ['tabular-nums'] },
  // r13-g30: with busy dots every number stands 2 px higher and the dot hangs from the face's middle, about 3 px under the digits
  // (the same with the mouse and at the touch; before, at bottom 3 of a 28-px face, it touched them)
  dayOverDot: { marginBottom: DOT_ROOM },
  // the mono week number sits about 1 px lower than the day numbers' font at the same line: it rises by half as much
  kwOverDot: { marginBottom: DOT_ROOM / 2 },
  mark: { position: 'absolute', top: '50%', marginTop: 6, width: 4, height: 4, borderRadius: 2 },
  weekRow: { borderRadius: RADIUS.part },
  weekBand: { position: 'absolute', left: 0, right: 0, borderRadius: RADIUS.part },
  weekBody: { flexDirection: 'row', alignItems: 'center' },
  weekNumber: { fontSize: TYPE.chip },
});
