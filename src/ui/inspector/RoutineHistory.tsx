// What W4 adds to the section „Wiederholen“ of a series (r13-w4, W4 requirements 1 to 4; W-E4, W-E5, W-E8, W-E14): the numbers of a
// routine (streak with its unit, record, rate, goal – „16 Tage in Folge“, „26 von 30 Tagen“, „12/30 bis 31.12.“), the grid of the
// last 12 weeks (newest first, Monday to Sunday, a week without a day one cell; a tap on a past due day switches it – the
// Nachtragen at the iPad and the iPhone –, a long press or right click opens the day's menu: auslassen / Zurücknehmen), the
// exceptions („Ausnahmen: 24.12. × · 31.12. × [+ Datum]“) and „Pausieren …“ / „Fortsetzen“. No page of its own, no overview (N070
// question 6). Mounted after the opening glide (Details-Latenz): the first frame of the details holds only the section's line.
// Cells at touch 44 px (controlSize); where the panel is narrower than seven of them (iPad, 320 px), the grid takes the panel's
// padding and leaves out the week labels – the cells keep their size. R13-W4-B4: in the web the grid is ONE tab stop (roving
// tabindex): the arrows move between the days (Home/End: first and last of the week), Space or Enter switches a day, the context
// menu key or Shift+F10 opens its menu – so a past day can be checked or skipped without a pointer.
// r14-dz Nachbesserung (R14-DZ-B1, -G1): in the details' form with its names left every row stands in the form's grid (useSubGrid)
// – „Serie“, „Rekord“, „Quote“, „Ausnahmen“ and the week labels in the name column, their values, the cells and „Pausieren …“ at
// the controls' edge; the grid takes the block's width only where its cells do not fit there (seven 44-px cells at the touch).

import { Plus, X } from 'lucide-react-native';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type LayoutChangeEvent, Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';

import { addMonthsToDate, monthGrid, monthOf, type PickValue, type QuickChoice, weekMonth } from '@/core/domain/datePick';
import { addDays, dayLongLabel, isoWeekOf, WEEKDAYS_SHORT, weekLabel } from '@/core/domain/isoWeek';
import type { Id, IsoDate, IsoWeek, Item, Recurrence, RecurrenceDay } from '@/core/domain/types';
import { exceptionsLine, wideStart } from '@/core/layout/detailsForm';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { textWidth } from '@/core/layout/textWidth';
import { shortDate } from '@/core/recurrence/editor';
import {
  exceptionMode,
  exceptionReasons,
  futureExceptions,
  nextSkippableDay,
  pauseStateOf,
  weekExceptionAt,
  weekExceptionReasons,
} from '@/core/recurrence/exceptions';
import { type GridCell, type GridState, routineGrid, statsRows } from '@/core/recurrence/history';
import { seriesStats } from '@/core/recurrence/seriesStats';
import { MENU_HOLD_MS } from '@/core/physics/springs';
import { useRenderProbe } from '@/dev/renderProbe';
import { haptics } from '@/platform/haptics';
import { anchorOf } from '@/ui/board/popupFocus';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { DateButton } from '@/ui/common/DateButton';
import { DatePicker } from '@/ui/common/DatePicker';
import { DatePickerLayer } from '@/ui/common/DatePickerLayer';
import { controlSize, isTouchPointer } from '@/ui/common/IconButton';
import { useEscapeLayer } from '@/ui/common/useKeyboardShortcuts';
import { useAppStore } from '@/ui/state/appStore';
import { useRoutineDayMenu } from '@/ui/state/recurrenceAsk';
import { NO_DAYS } from '@/ui/state/recurrenceSlice';
import { useSeriesItems } from '@/ui/state/routineView';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { GHOST_ALIGN, useFormLayout, useSubGrid } from './DetailsForm';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

const WEB = Platform.OS === 'web';
const ROW_H = 32;
/** A cell with the mouse (WCAG 2.2 SC 2.5.8: 24 px); at touch 44 px (controlSize). */
const CELL_MOUSE = 24;
/** The week label left of a row („KW 41“). */
const LABEL_W = 44;
/** The padding of the details' content (Inspector CONTENT_PAD): the grid may take it on a narrow panel. */
const PAD = 16;

/** The ring of an open or coming day (as the card's points, RoutineRows). */
const RING = 1.5;

function webData(data: Record<string, string>): object {
  return WEB ? { dataSet: data } : {};
}

/** The spoken state of a cell. */
function cellWord(state: GridState): string {
  switch (state) {
    case 'done':
      return 'geschafft';
    case 'missed':
      return 'verpasst';
    case 'open':
      return 'heute offen';
    case 'upcoming':
      return 'kommt noch';
    case 'skipped':
      return 'ausgelassen';
    case 'paused':
      return 'pausiert';
    case 'free':
      return 'frei';
    default:
      return 'nicht fällig';
  }
}

/** The drawing of a cell – the card's points in the grid's size (W-E4: missed is grey, never red). */
function CellFace({ state, theme, size }: { state: GridState; theme: Theme; size: number }) {
  const c = theme.c;
  const round = { width: size, height: size, borderRadius: size / 2 };
  switch (state) {
    case 'done':
      return <View style={[round, { backgroundColor: c.good }]} />;
    case 'missed':
      return <View style={[round, { backgroundColor: c.muted }]} />;
    case 'open':
      return <View style={[round, { borderWidth: RING, borderColor: c.ink2 }]} />;
    case 'upcoming':
      return <View style={[round, { borderWidth: RING, borderColor: c.muted }]} />;
    case 'free': {
      const s = Math.round(size * 0.6);
      return <View style={{ width: s, height: s, borderRadius: s / 2, borderWidth: RING, borderColor: c.muted }} />;
    }
    case 'skipped':
      // „–“ (W4 requirement 3: „Ausgelassen zeigt –“)
      return <View style={{ width: size, height: 2, borderRadius: 1, backgroundColor: c.muted }} />;
    case 'paused': {
      const s = Math.round(size * 0.55);
      return <View style={{ width: s, height: s, borderRadius: RADIUS.part, borderWidth: RING, borderColor: c.muted }} />;
    }
    default:
      return <View style={{ width: 3, height: 3, borderRadius: 1.5, backgroundColor: c.muted }} />;
  }
}

// --- the numbers (requirement 1) ----------------------------------------------------------------------------------------------

/** Streak, record, rate and goal of a routine (only with „Als Routine zählen“). */
export function RoutineNumbers({ theme, sections, seriesId, today }: { theme: Theme; sections: readonly Recurrence[]; seriesId: Id; today: IsoDate }) {
  const days = useAppStore((s) => s.seriesDays.get(seriesId) ?? NO_DAYS);
  const items = useSeriesItems(seriesId);
  const rows = useMemo(() => {
    const stats = seriesStats(sections, days, items, today);
    const running = sections.find((r) => r.goal) ?? sections[0];
    return statsRows(stats, running, today);
  }, [sections, days, items, today]);
  const form = useSubGrid();
  return (
    <View style={styles.numbers} {...webData({ routinenumbers: seriesId })}>
      {rows.map((r) => (
        <View key={r.label} style={styles.numberRow} {...webData({ routinenumber: r.label })}>
          <Text style={[styles.numberLabel, { width: form.label, color: theme.c.ink2 }]}>{r.label}</Text>
          <Text style={[styles.numberValue, { color: theme.c.ink }]}>{r.value}</Text>
        </View>
      ))}
    </View>
  );
}

// --- the grid (requirement 2) ---------------------------------------------------------------------------------------------------

interface GridProps {
  theme: Theme;
  sections: readonly Recurrence[];
  seriesId: Id;
  today: IsoDate;
  touch: boolean;
}

function RoutineGridImpl({ theme, sections, seriesId, today, touch }: GridProps) {
  useRenderProbe('RoutineGrid');
  const days = useAppStore((s) => s.seriesDays.get(seriesId) ?? NO_DAYS);
  const items = useSeriesItems(seriesId);
  const grid = useMemo(() => routineGrid({ seriesId, sections, days }, items, today), [seriesId, sections, days, items, today]);
  const [width, setWidth] = useState(0);
  // R13-W4-B4: the day that holds the grid's one tab stop (web), and the cells to move the focus to
  const [focusDate, setFocusDate] = useState<IsoDate | undefined>(undefined);
  const cellEls = useRef(new Map<IsoDate, HTMLElement>());
  const form = useSubGrid();
  if (!grid) return null;
  const cell = controlSize(CELL_MOUSE, touch);
  const cols = grid.columns;
  const need = cols * cell;
  // R14-DZ-B1: the week labels in the form's name column, the cells at its controls' edge – where they fit there
  const labelW = wideStart(form, need) > 0 ? form.edge : LABEL_W;
  const labels = width >= need + labelW;
  // a narrow panel: the grid takes the padding at both sides (the cells keep 44 px), the week labels give way
  const bleed = !labels && width > 0 ? Math.min(PAD, Math.max(0, Math.ceil((need - width) / 2))) : 0;
  const dot = touch ? 16 : 12;
  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (Math.abs(w - width) > 1) setWidth(w);
  };
  const tapped = (c: GridCell) => {
    const s = useAppStore.getState();
    if (c.toggle?.kind === 'day') void s.toggleRecurringDay(seriesId, c.date);
    // R13-W4-B1: the toast names the day – a whole-week cell its week
    else if (c.toggle?.kind === 'item') void s.toggleItemDone(c.toggle.itemId, true, cols === 1 ? isoWeekOf(c.date) : c.date);
  };
  const menu = (c: GridCell, point: { x: number; y: number }, el: unknown) =>
    useRoutineDayMenu.getState().show({ seriesId, date: c.date, point, toggle: c.toggle, done: c.state === 'done', returnTo: WEB ? (el as HTMLElement | null) : null });
  // the keyboard's place (R13-W4-B4): the focused day while it is in the grid, else today's, else the newest day that reacts
  const live = (c: GridCell | undefined): c is GridCell => !!c && (!!c.toggle || c.menu);
  const all = grid.rows.flatMap((r) => r.cells).filter(live);
  const stop = all.find((c) => c.date === focusDate)?.date ?? all.find((c) => c.date === today)?.date ?? all.find((c) => c.date <= today)?.date ?? all[0]?.date;
  const menuAtCell = (c: GridCell) => {
    const el = cellEls.current.get(c.date);
    const r = el?.getBoundingClientRect();
    menu(c, { x: r ? r.left + r.width / 2 : 0, y: r ? r.bottom : 0 }, el ?? null);
  };
  /** The day the key moves to from row `ri`, cell `ci` (undefined: the key is not the grid's, or nothing lies that way). */
  const stepTo = (ri: number, ci: number, key: string): GridCell | undefined => {
    const rows = grid.rows;
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const d = key === 'ArrowLeft' ? -1 : 1;
      for (let k = ci + d; k >= 0 && k < rows[ri].cells.length; k += d) if (live(rows[ri].cells[k])) return rows[ri].cells[k];
      return undefined;
    }
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      const d = key === 'ArrowUp' ? -1 : 1;
      for (let r = ri + d; r >= 0 && r < rows.length; r += d) if (live(rows[r].cells[ci])) return rows[r].cells[ci];
      return undefined;
    }
    if (key === 'Home' || key === 'End') {
      const cells = rows[ri].cells.filter(live);
      return key === 'Home' ? cells[0] : cells[cells.length - 1];
    }
    return undefined;
  };
  const onCellKey = (c: GridCell, ri: number, ci: number) => (e: { key?: string; shiftKey?: boolean; nativeEvent?: { key?: string; shiftKey?: boolean }; preventDefault: () => void; stopPropagation: () => void }) => {
    const key = e.nativeEvent?.key ?? e.key ?? '';
    const shift = !!(e.nativeEvent?.shiftKey ?? e.shiftKey);
    if (key === ' ' || key === 'Spacebar') {
      // a checkbox switches on Space (Enter is the press's own)
      e.preventDefault();
      if (c.toggle) tapped(c);
      return;
    }
    if (key === 'ContextMenu' || (shift && key === 'F10')) {
      e.preventDefault();
      if (c.menu) menuAtCell(c);
      return;
    }
    const to = stepTo(ri, ci, key);
    if (!to) return;
    e.preventDefault();
    e.stopPropagation();
    setFocusDate(to.date);
    cellEls.current.get(to.date)?.focus();
  };
  return (
    // the outer view measures the room the section gives (never the bleed, else the width would swing between two values)
    <View onLayout={onLayout} accessibilityLabel="Verlauf der letzten 12 Wochen, neueste oben">
      <View style={{ marginHorizontal: -bleed }} {...webData({ routinegrid: seriesId, gridcols: String(cols) })}>
      {width === 0 ? (
        <View style={{ height: (grid.rows.length + 1) * cell }} />
      ) : (
        <>
          {cols === 7 ? (
            <View style={[styles.gridRow, { height: Math.min(cell, 20), justifyContent: labels ? 'flex-start' : 'center' }]} {...(WEB ? { 'aria-hidden': true } : {})}>
              {labels ? <View style={{ width: labelW }} /> : null}
              {WEEKDAYS_SHORT.map((d) => (
                <Text key={d} style={[styles.head, { width: cell, color: theme.c.ink2 }]}>
                  {d}
                </Text>
              ))}
            </View>
          ) : null}
          {grid.rows.map((row, ri) => (
            <View key={row.week} style={[styles.gridRow, { height: cell, justifyContent: labels ? 'flex-start' : 'center' }]} {...webData({ gridweek: row.week })}>
              {labels ? <Text style={[styles.weekLabel, { width: labelW, color: theme.c.ink2 }]}>{row.label}</Text> : null}
              {row.cells.map((c, ci) => {
                const label = `${cols === 1 ? weekLabel(row.week) : dayLongLabel(c.date)}: ${cellWord(c.state)}`;
                const data = webData({ gridcell: c.date, gridstate: c.state });
                if (!c.toggle && !c.menu) {
                  return (
                    <View key={c.date} style={[styles.cell, { width: cell, height: cell }]} accessibilityLabel={label} {...data}>
                      <CellFace state={c.state} theme={theme} size={dot} />
                    </View>
                  );
                }
                return (
                  <Pressable
                    key={c.date}
                    onPress={c.toggle ? () => tapped(c) : undefined}
                    onLongPress={(e) => menu(c, { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY }, e.currentTarget)}
                    delayLongPress={MENU_HOLD_MS}
                    // R13-W4-B4: one tab stop for the whole grid (84 days), the arrows move it (RN-Web's Pressable sets its own
                    // tabIndex 0 unless given one – `focusable` alone would leave every day a stop); natively none, as the points
                    focusable={false}
                    {...(WEB
                      ? {
                          tabIndex: c.date === stop ? 0 : -1,
                          ref: (el: unknown) => {
                            if (el) cellEls.current.set(c.date, el as HTMLElement);
                            else cellEls.current.delete(c.date);
                          },
                          onFocus: () => setFocusDate(c.date),
                          onKeyDown: onCellKey(c, ri, ci),
                          onContextMenu: (e: { preventDefault: () => void; nativeEvent: { clientX: number; clientY: number }; currentTarget: unknown }) => {
                            e.preventDefault();
                            // the context menu key gives no pointer: the menu opens at the day
                            if (e.nativeEvent.clientX === 0 && e.nativeEvent.clientY === 0) menuAtCell(c);
                            else menu(c, { x: e.nativeEvent.clientX, y: e.nativeEvent.clientY }, e.currentTarget);
                          },
                        }
                      : {})}
                    accessibilityRole={c.toggle ? 'checkbox' : 'button'}
                    accessibilityLabel={label}
                    accessibilityHint={c.toggle ? (c.state === 'done' ? 'Tippen: wieder offen. Halten: auslassen' : 'Tippen: nachtragen. Halten: auslassen') : 'Halten: auslassen oder zurücknehmen'}
                    accessibilityState={c.toggle ? { checked: c.state === 'done' } : undefined}
                    {...(WEB && c.toggle ? { 'aria-checked': c.state === 'done' } : {})}
                    {...data}
                    style={[styles.cell, { width: cell, height: cell }, WEB ? styles.pointer : null]}
                  >
                    {({ hovered, pressed }: HoverState) => (
                      <View style={[styles.cellFace, { width: Math.min(cell, 28), height: Math.min(cell, 28), borderRadius: RADIUS.part }, hovered || pressed ? { backgroundColor: theme.c.controlHover } : null]}>
                        <CellFace state={c.state} theme={theme} size={dot} />
                      </View>
                    )}
                  </Pressable>
                );
              })}
            </View>
          ))}
        </>
      )}
      </View>
    </View>
  );
}

export const RoutineGrid = memo(RoutineGridImpl);

// --- the exceptions (requirement 3) -------------------------------------------------------------------------------------------

/** The row's name and what stands without an exception. */
const EXCEPTIONS_NAME = 'Ausnahmen';
const NO_EXCEPTIONS = 'keine';
/** An exception's chip beside its text: padding 8 and edge 1 on both sides, 4 to the × (12); „+ Datum“: 10 and 1, the + (14), 6. */
const EXCEPTION_FRAME = 2 * (8 + 1) + 4 + 12;
const ADD_FRAME = 2 * (10 + 1) + 14 + 6;
const labelWidth = (text: string): number => textWidth(text, 'regular', TYPE.chip);

/**
 * „Ausnahmen: 24.12. × · 31.12. × [+ Datum]“: the future skipped days with × to take back, „+ Datum“ for a day far ahead.
 * r13-g29 (G29-E2, V431): „+ Datum“ opens the date picker docked at the chip (on the phone a sheet); only the due open days from
 * today on can be picked, every other day carries exceptionAt's reason; a tap skips the day (skipRecurringDay, one undo entry) and
 * the chip „24.12. ×“ appears. „Nächstes Mal“ is the next day that can be skipped. x times a week and a week without a day pick
 * weeks (the week mode, „+ Woche“): a tap on a row skips its week, the chip shows „KW 52 ×“. Esc and a press beside change nothing.
 */
export function RoutineExceptions({ theme, sections, seriesId, today, touch }: GridProps) {
  const days = useAppStore((s) => s.seriesDays.get(seriesId) ?? NO_DAYS);
  const items = useSeriesItems(seriesId);
  const rows = useMemo(() => futureExceptions({ seriesId, sections, days }, items, today), [seriesId, sections, days, items, today]);
  const weekMode = useMemo(() => exceptionMode({ seriesId, sections, days }, today) === 'week', [seriesId, sections, days, today]);
  const addRef = useRef<View>(null);
  // the open window: where the chip stood and (web) the element the focus goes back to
  const [open, setOpen] = useState<{ rect: AnchorRect; el: HTMLElement | null } | null>(null);
  const close = useCallback(() => setOpen(null), []);
  // Sammelrunde Los 1.0.1 (R14-GF3S-B2, G1 „in einer Leiste eine Höhe je Rang“): an exception chip has the face of „+ Datum“ beside
  // it (ROW_H, 32 px) and its hit (44 px at the touch, Chip's rule) – before 20 px beside 32 with the mouse, 44 beside 32 at the touch
  const x = controlSize(ROW_H, touch);
  // R14-DZ-B1, -G1: in the form's grid „Ausnahmen“ stands in the name column and its chips at the controls' edge. r14-nf (E66,
  // R14-DZ-B5): where they do not fit there in one line but do from the block's edge on, the whole row begins there; the last
  // exception and „+ Datum“ are one piece, so the button never stands alone in a line (core/layout/detailsForm exceptionsLine). One
  // tree for every case: the button keeps its element when an exception comes or goes (the picker gives the focus back to it).
  // Nachbesserung (R14-NF-G1): in the grid the name stands beside the wrapping box, so every line begins at the controls' edge.
  const grid = useSubGrid();
  const layout = useFormLayout();
  const addLabel = weekMode ? 'Woche' : 'Datum';
  const shown = rows.map((r) => (r.scope === 'week' ? weekLabel(r.key) : shortDate(r.date, today)));
  const widths = shown.length === 0 ? [labelWidth(NO_EXCEPTIONS)] : shown.map((t) => EXCEPTION_FRAME + labelWidth(t));
  const line = exceptionsLine(labelWidth(EXCEPTIONS_NAME), widths, ADD_FRAME + textWidth(addLabel, 'medium', TYPE.chip), grid, layout ? layout.indent + layout.control : 0);
  const entries = rows.map((r, i) => (
    <Pressable
      key={`${r.key}|${r.date}`}
      onPress={() => void useAppStore.getState().unskipRecurrenceKey(seriesId, r.key)}
      accessibilityRole="button"
      accessibilityLabel={`Ausnahme ${shown[i]} zurücknehmen`}
      {...webData({ exception: r.date })}
      style={[styles.exceptionHit, { minHeight: x }, WEB ? styles.pointer : null]}
    >
      {({ hovered, pressed }: HoverState) => (
        <View style={[styles.exception, { borderColor: theme.c.border, backgroundColor: hovered || pressed ? theme.c.controlHover : 'transparent' }]}>
          <Text style={[styles.label, { color: theme.c.ink }]}>{shown[i]}</Text>
          <X size={12} color={theme.c.ink2} strokeWidth={2} />
        </View>
      )}
    </Pressable>
  ));
  const inGrid = line.start === 'grid';
  return (
    <View style={styles.block} {...webData({ routineexceptions: seriesId, exceptionsline: line.start })}>
      <View style={[styles.wrapRow, { gap: line.gap }, inGrid && { paddingLeft: grid.edge }]}>
        <Text style={[styles.label, { color: theme.c.ink2 }, inGrid && [styles.nameInGrid, { width: grid.label, top: (x - LINE.chip) / 2 }]]}>{EXCEPTIONS_NAME}</Text>
        {entries.slice(0, -1)}
        <View style={[styles.lastEntry, { gap: line.gap }]}>
          {entries.at(-1) ?? <Text style={[styles.label, { color: theme.c.muted }]}>{NO_EXCEPTIONS}</Text>}
          <Chip
            key="add"
            ref={addRef}
            label={addLabel}
            theme={theme}
            variant="ghost"
            height={ROW_H}
            icon={<Plus size={14} color={theme.c.ink2} strokeWidth={2} />}
            accessibilityLabel="Ausnahme hinzufügen"
            popup={{ open: !!open, kind: 'dialog' }}
            webData={{ exceptionadd: weekMode ? 'week' : 'day' }}
            onPress={() => anchorOf(addRef.current, (rect, el) => setOpen({ rect, el }))}
          />
        </View>
      </View>
      {open ? <ExceptionPicker seriesId={seriesId} sections={sections} days={days} items={items} today={today} weekMode={weekMode} anchor={open.rect} returnTo={open.el} onClose={close} /> : null}
    </View>
  );
}

interface ExceptionPickerProps {
  seriesId: Id;
  sections: readonly Recurrence[];
  days: readonly RecurrenceDay[];
  items: readonly Item[];
  today: IsoDate;
  weekMode: boolean;
  anchor: AnchorRect;
  returnTo: HTMLElement | null;
  onClose: () => void;
}

/** The first and the last day of a month („2026-12“). */
function monthSpan(month: string): { first: IsoDate; last: IsoDate } {
  const first = `${month}-01`;
  return { first, last: addDays(addMonthsToDate(first, 1), -1) };
}

/** A reason per day or week, computed for its whole month at once – each month once while the data stays (G29 requirement 1). */
function reasonsByMonth<K extends string>(monthOfKey: (key: K) => string, compute: (month: string) => Map<K, string | undefined>): (key: K) => string | undefined {
  const months = new Map<string, Map<K, string | undefined>>();
  return (key) => {
    const month = monthOfKey(key);
    let reasons = months.get(month);
    if (!reasons) {
      reasons = compute(month);
      months.set(month, reasons);
    }
    return reasons.get(key);
  };
}

/**
 * The window of „+ Datum“ (r13-g29, G29-E2; mounted only while open). The reasons come from the core once per month the grid
 * shows (exceptionReasons, weekExceptionReasons: one index for the whole month), not per cell and render; „Nächstes Mal“ from
 * nextSkippableDay (at most 400 days ahead, else no quick choice).
 */
function ExceptionPicker({ seriesId, sections, days, items, today, weekMode, anchor, returnTo, onClose }: ExceptionPickerProps) {
  const series = useMemo(() => ({ seriesId, sections, days }), [seriesId, sections, days]);
  const disabled = useMemo(
    () =>
      reasonsByMonth<IsoDate>(monthOf, (month) => {
        const { first, last } = monthSpan(month);
        return exceptionReasons(series, items, first, last, today);
      }),
    [series, items, today],
  );
  // a week by its Thursday's month: that month's grid holds it (six rows from the week of the 1st)
  const disabledWeek = useMemo(() => reasonsByMonth<IsoWeek>(weekMonth, (month) => weekExceptionReasons(series, items, monthGrid(month).map((r) => r.week), today)), [series, items, today]);
  const quick = useMemo<QuickChoice[] | undefined>(() => {
    const next = nextSkippableDay(series, items, today);
    return next ? [{ key: 'next', label: 'Nächstes Mal', value: next }] : undefined;
  }, [series, items, today]);
  const pick = useCallback(
    (v: PickValue) => {
      let date: IsoDate | undefined;
      if ('date' in v) date = v.date;
      else if ('week' in v) {
        // a week skips through its first due day from today on (skipTargetAt finds the week there)
        const r = weekExceptionAt(series, items, v.week, today);
        if ('at' in r) date = r.at;
      }
      if (!date) return;
      onClose();
      haptics.tick();
      void useAppStore.getState().skipRecurringDay(seriesId, date, true);
    },
    [series, items, today, seriesId, onClose],
  );
  const title = weekMode ? 'Woche auslassen' : 'Tag auslassen';
  return (
    <DatePickerLayer anchor={anchor} title={title} label={title} onClose={onClose} returnTo={returnTo} quick={quick?.map((c) => c.label)} focusTo={isTouchPointer() ? 'day' : 'field'}>
      <DatePicker today={today} mode={weekMode ? 'week' : 'day'} onPick={pick} onClose={onClose} quick={quick} disabled={weekMode ? undefined : disabled} disabledWeek={weekMode ? disabledWeek : undefined} />
    </DatePickerLayer>
  );
}

// --- Pausieren and Fortsetzen (requirement 4) ---------------------------------------------------------------------------------

/**
 * „Pausieren …“ (from today, optionally „bis“ a day) or, in a pause, „Pausiert bis 18.10.“ with „Fortsetzen“. r13-g29 (G29-E3,
 * V431): „bis“ is a date picker's trigger (quick choices „Offen“ first – until „Fortsetzen“ –, „1 Woche“, „2 Wochen“, „1 Monat“;
 * nothing before today), empty it shows „offen“; the pause starts only with „Pausieren“ (it acts on many days: the second step stays
 * as in W4). Esc in the window closes only the window; Esc on the form (web) closes the form, as Esc in its field did before.
 */
export function RoutinePause({ theme, sections, seriesId, today, open, onOpen }: { theme: Theme; sections: readonly Recurrence[]; seriesId: Id; today: IsoDate; open: boolean; onOpen: (open: boolean) => void }) {
  const state = pauseStateOf(sections, today);
  const [until, setUntil] = useState<IsoDate | undefined>(undefined);
  const formRef = useRef<View>(null);
  const close = () => {
    onOpen(false);
    setUntil(undefined);
  };
  const formOpen = open && !state.paused && state.running;
  // the form is a layer of its own (passive: no item key held, a field keeps its Esc); the window above it takes Esc first
  useEscapeLayer(formOpen, close, { passive: true });
  // the form replaces the chip that opened it: the focus goes to its trigger (web), as it went into its field before
  useEffect(() => {
    if (!formOpen || !WEB) return;
    const root = formRef.current as unknown as HTMLElement | null;
    root?.querySelector<HTMLElement>('[data-datebutton]')?.focus();
  }, [formOpen]);
  const pickUntil = useCallback((v: PickValue) => setUntil('date' in v ? v.date : undefined), []);
  // R14-DZ-B1, -G1: in the form's grid at the controls' edge, „Pausieren …“ with its text there (GHOST_ALIGN)
  const form = useSubGrid();
  const atEdge = { marginLeft: form.edge };
  if (state.paused) {
    return (
      <View style={[styles.wrapRow, atEdge]} {...webData({ routinepause: 'paused' })}>
        <Text style={[styles.label, { color: theme.c.ink }]}>{state.until ? `Pausiert bis ${shortDate(state.until, today)}` : 'Pausiert'}</Text>
        <Chip label="Fortsetzen" theme={theme} height={ROW_H} webData={{ routineresume: '1' }} onPress={() => void useAppStore.getState().resumeRecurrence(seriesId)} />
      </View>
    );
  }
  if (!state.running) return null;
  const pause = () => {
    void useAppStore
      .getState()
      .pauseRecurrence(seriesId, until)
      .then((done) => done && close());
  };
  if (!open) {
    return (
      <View style={[styles.wrapRow, atEdge]} {...webData({ routinepause: 'running' })}>
        <View style={form.room !== undefined ? GHOST_ALIGN : null}>
          <Chip label="Pausieren …" theme={theme} variant="ghost" height={ROW_H} webData={{ routinepauseopen: '1' }} onPress={() => onOpen(true)} />
        </View>
      </View>
    );
  }
  return (
    <View ref={formRef} style={[styles.block, atEdge]} {...webData({ routinepause: 'form' })}>
      <View style={styles.wrapRow}>
        <Text style={[styles.label, { color: theme.c.ink2 }]}>Pausieren ab heute bis</Text>
        <DateButton theme={theme} label="Pausieren bis" value={until} placeholder="offen" today={today} onPick={pickUntil} picker={{ quick: 'pause', min: today, allowNone: true }} />
      </View>
      <View style={styles.wrapRow}>
        <Chip label="Pausieren" theme={theme} height={ROW_H} filled onPress={pause} webData={{ routinepausesave: '1' }} />
        <Chip label="Abbrechen" theme={theme} variant="ghost" height={ROW_H} onPress={close} />
      </View>
    </View>
  );
}


const styles = StyleSheet.create({
  numbers: { gap: 2 },
  // r14-gf8 Nachbesserung (R14-GF8-G4): the values in the section's one column – where „Uhrzeit“, „bis“ and „danach“ put their
  // fields (before 56 + 8, 6 px beside it)
  numberRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  // the label's width from the form's grid (useSubGrid: its name column, else 52)
  numberLabel: { fontFamily: FONT.ui, fontSize: TYPE.chip, lineHeight: LINE.chip },
  numberValue: { flex: 1, minWidth: 0, fontFamily: FONT.ui, fontSize: TYPE.chip, lineHeight: LINE.chip, fontVariant: ['tabular-nums'] },
  gridRow: { flexDirection: 'row', alignItems: 'center' },
  head: { textAlign: 'center', fontFamily: FONT.ui, fontSize: TYPE.eyebrow - 1, lineHeight: LINE.eyebrow },
  weekLabel: { fontFamily: FONT.mono, fontSize: TYPE.eyebrow - 1, lineHeight: LINE.eyebrow },
  cell: { alignItems: 'center', justifyContent: 'center' },
  cellFace: { alignItems: 'center', justifyContent: 'center' },
  pointer: { cursor: 'pointer' } as object,
  block: { gap: 6 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  // r14-nf (E66): the last exception and „+ Datum“ in one piece
  lastEntry: { flexDirection: 'row', alignItems: 'center' },
  // Nachbesserung r14-nf (R14-NF-G1): the name on the first line's middle, out of the wrapping box
  nameInGrid: { position: 'absolute', left: 0 },
  label: { fontFamily: FONT.ui, fontSize: TYPE.chip, lineHeight: LINE.chip },
  exceptionHit: { justifyContent: 'center' },
  exception: { height: ROW_H, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, borderWidth: 1, borderRadius: RADIUS.control, justifyContent: 'center' },
});
