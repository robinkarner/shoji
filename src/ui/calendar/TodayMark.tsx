// The date bar's head and today's mark (r13-kk2, N098 V419 and N110, KK2-E1): today in the calendar as the current week in
// the board (r13-g4). The head (Google pattern, Plan §6.4: weekday as an eyebrow, the number in a 28-px circle) marks today with the
// weekday and the number in ink, the number on a quiet disc of the band's table tone and the 6-px today dot in the accent beside the
// weekday (as beside „KW 41“) – no filled accent circle. Today's column carries the band's lane in its head and all-day cell
// (DayColumn) and under its body (TodayTone): drawn in the body's passive layer between the bands and the hour lines, in the same
// track and page geometry as the day columns (PAGER_ROW, PAGE, DAY_COLUMN, shared with Calendar and DayColumn): 0 px off, and no
// render per frame – the track moves with the pager's animated style. Tones: todayTones.ts, rollback there (TODAY_AS_BAND).

import { type ComponentProps, useState } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { dayLongLabel, MONTHS_SHORT, weekdayLabel } from '@/core/domain/isoWeek';
import type { Id, IsoDate } from '@/core/domain/types';
import { AXIS_EDGE_PX } from '@/core/layout/calendarSidebar';
import { pageDates } from '@/core/layout/pager';
import { textWidth } from '@/core/layout/textWidth';
import { Text } from '@/ui/common/AppText';
import { Eyebrow } from '@/ui/common/Eyebrow';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';
import { webTransition } from '@/ui/theme/webTransition';

import { pressedByKeys, useTapPress } from './tapPress';
import { TODAY_AS_BAND, TODAY_TONES } from './todayTones';

/** The track of day pages (Design-Runde 10): as wide as the visible part, each page lies at idx · 100 %. */
export const PAGER_ROW = { position: 'absolute', left: 0, top: 0, bottom: 0, width: '100%' } as const;
/**
 * A page: the day columns share it (flex, DAY_COLUMN); on the right the 1-px axis edge stays free (AXIS_EDGE_PX, column width =
 * (width − sidebar − axis − 1) / days) – at rest pixel-equal with the computed columnWidth.
 */
export const PAGE = { position: 'absolute', top: 0, bottom: 0, width: '100%', flexDirection: 'row', paddingRight: AXIS_EDGE_PX } as const;
/** One day column of a page – head, all-day cell, body and today's tone: equal shares of the page, never wider. */
export const DAY_COLUMN = { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 } as const;

/** The bands glide with the calendar's bands (BAND_SLIDE there): same property, duration and curve. */
const BAND_SLIDE = webTransition('top, height');
/** The dot's distance from the weekday: 5 px plus the eyebrow's trailing letter spacing ≈ the board's 6 px beside „KW 41“. */
const DOT_GAP = 5;
const DOT = 6;

const web = Platform.OS === 'web';
/** Web: `data-todaydot`, `data-todaytone` and `data-todayband` (tests/web/kalender-heute.spec.ts finds them). */
const DOT_MARK = (web ? { dataSet: { todaydot: '1' } } : {}) as object;
/** Native: the dot's test id (tests/components/calendarNative.test.tsx checks it lies in the weekday's row, r14-gf6). */
const DOT_TEST = (web ? {} : { testID: 'today-dot' }) as object;
const TONE_MARK = (web ? { dataSet: { todaytone: '1' } } : {}) as object;
const BAND_MARK = (web ? { dataSet: { todayband: '1' } } : {}) as object;
/** r14-kr3: the press layer's face – the keyboard's ring lies inside the cell on it (src/app/_layout.tsx `focusinside`). */
const FACE_MARK = (web ? { dataSet: { focusface: '1' } } : {}) as object;
/** The month beside a day's number (R14-GL5-G2), for the tests. */
const DAY_MONTH_MARK = (web ? { dataSet: { daymonth: '1' } } : {}) as object;
const TEXT_OVER_PRESS = { 'aria-hidden': true, accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const;
type HoverState = PressableStateCallbackType & { hovered?: boolean };

/** Today's cell of a row (head, all-day) in the band's lane; null for every other day and when rolled back. */
export function todayFill(theme: Theme, isToday: boolean): { backgroundColor: string } | null {
  return isToday && TODAY_AS_BAND ? { backgroundColor: theme.c[TODAY_TONES.column] } : null;
}

/** The spoken name of a head that opens its day (E59): „Dienstag, 17. November öffnen“. */
export function dayOpenName(date: IsoDate, isToday: boolean): string {
  return `${isToday ? 'Heute, ' : ''}${dayLongLabel(date)} öffnen`;
}

/** What lights a head's face. */
interface HeadFace {
  over: boolean;
  down: boolean;
}

const FACE_AT_REST: HeadFace = { over: false, down: false };

/** Opens a head's day; `byKeys`: without a pointer (Enter, space) – the focus then goes on to the span's switch (spanFocus.ts). */
export type OpenDayPress = (date: IsoDate, byKeys?: boolean) => void;

interface OpenDayProps {
  date: IsoDate;
  isToday: boolean;
  theme: Theme;
  /** The shown page's head: a tab stop (the neighbouring pages are hidden). */
  current: boolean;
  onOpen: OpenDayPress;
  consume?: () => boolean;
  /** The pointer came over it or left, it is pressed or let go: its face shows. */
  onFace: (change: Partial<HeadFace>) => void;
}

/**
 * r14-kr3 (E59): the head's press – the whole cell under its text, so nothing in the head moves; the quiet buttons' face (nothing at
 * rest, controlHover, controlPressed). A drag on it pages as before (useTapPress, `consume` the click after a drag with the mouse).
 */
function OpenDay({ date, isToday, theme, current, onOpen, consume, onFace }: OpenDayProps) {
  const { onPressIn, ...tap } = useTapPress((e) => onOpen(date, pressedByKeys(e)), consume);
  return (
    <Pressable
      {...tap}
      onPressIn={(e) => {
        onPressIn?.(e);
        onFace({ down: true });
      }}
      onPressOut={() => onFace({ down: false })}
      onHoverIn={() => onFace({ over: true })}
      onHoverOut={() => onFace({ over: false })}
      accessibilityRole="button"
      accessibilityLabel={dayOpenName(date, isToday)}
      {...((web ? { tabIndex: current ? 0 : -1, dataSet: { dayopen: date, focusinside: '1' } } : {}) as object)}
      style={styles.open}
    >
      {({ hovered, pressed }: HoverState) => <View {...FACE_MARK} style={[styles.openFace, { backgroundColor: pressed ? theme.c.controlPressed : hovered ? theme.c.controlHover : 'transparent' }]} />}
    </Pressable>
  );
}

export interface DayHeaderProps {
  date: IsoDate;
  isToday: boolean;
  theme: Theme;
  inline?: boolean;
  /** The head stands on the shown page (default). */
  current?: boolean;
  /** „3 Tage“ and „Woche“: a tap or click opens this day (E59; N310). Absent in „Tag“ – the head has no action there. */
  onOpen?: OpenDayPress;
  /** The click the browser still sends after a drag with the mouse (useCalendarDrag consumeCreateClick). */
  consume?: () => boolean;
  /**
   * r14-gl5 Sammelrunde (R14-GL5-G2): the day's month short („Sep“) beside its number – where the head's title names no month
   * (Calendar: the page's first day and the first of a month); the number stays centred over its column (a blank as wide left).
   */
  month?: string;
}

/** The gap between a day's number disc and its month (R14-GL5-G2). */
const DAY_MONTH_GAP = 4;
/** The month's width beside the number: Inter medium TYPE.chip, rounded up (the blank on the left is as wide). */
function dayMonthWidth(month: string): number {
  return Math.ceil(textWidth(month, 'medium', TYPE.chip));
}
/** The widest short month beside the number (MONTHS_SHORT). */
const WIDEST_DAY_MONTH = Math.max(...MONTHS_SHORT.map(dayMonthWidth));

/** Whether a day column `width` px wide holds the number with a month on each side of it and 4 px air at its edges (R14-GL5-G2). */
export function dayRowMonthFits(width: number): boolean {
  return width >= 28 + 2 * (DAY_MONTH_GAP + WIDEST_DAY_MONTH) + 8;
}

/**
 * The date bar's head of one day: weekday, number; today after KK2-E1 (or, rolled back, the filled accent circle). r14-ka1
 * (requirement 7, Attrappe A 844 × 390): `inline` – both in one line („MO 16“, 32 px high) lower than 500 px in the phone's
 * operation, where every pixel of height is the grid's. r14-kr3: with `onOpen` it opens its day (OpenDay).
 */
export function DayHeader({ date, isToday, theme, inline = false, current = true, onOpen, consume, month }: DayHeaderProps) {
  const [, , day] = date.split('-');
  const c = theme.c;
  const band = isToday && TODAY_AS_BAND;
  const accent = isToday && !TODAY_AS_BAND;
  // the text over the press layer lets the press through, and the button's name says the day: once for assistive technology
  const text = onOpen ? TEXT_OVER_PRESS : null;
  // on the face the weekday turns ink2 (muted reaches only 3.93:1 on Deep's controlHover, as in the date picker); one head renders
  const [face, setFace] = useState<HeadFace>(FACE_AT_REST);
  // „Tag“ takes the press layer away and no pointer leaves it: the same head (key = date) came back lit in „Woche“ (R14-KR3-B1)
  if (!onOpen && face !== FACE_AT_REST) setFace(FACE_AT_REST);
  const lit = !!onOpen && (face.over || face.down);
  const disc = (
    <View {...(month && !inline ? null : text)} style={[styles.dayCircle, onOpen && styles.pressThrough, band && { backgroundColor: c[TODAY_TONES.disc] }, accent && { backgroundColor: c.accentFill }]}>
      <Text style={[styles.dayNumber, { fontFamily: FONT.uiSemibold, color: accent ? c.accentContrast : band ? c[TODAY_TONES.number] : c.ink }]}>{Number(day)}</Text>
    </View>
  );
  return (
    <View style={[styles.header, inline && styles.headerInline, DAY_COLUMN, { borderLeftColor: c.border }, todayFill(theme, isToday)]} accessibilityLabel={`${weekdayLabel(date)} ${Number(day)}${isToday ? ', heute' : ''}`}>
      {onOpen ? <OpenDay date={date} isToday={isToday} theme={theme} current={current} onOpen={onOpen} consume={consume} onFace={(change) => setFace((f) => ({ ...f, ...change }))} /> : null}
      {/* r14-gf6 (N214-6, N215-5, Robin's picture 3): the dot is a flex sibling of the weekday, balanced by a blank as wide on the
          left – no absolute `left: '100%'`: iOS resolved that percentage against the day column, not the weekday's auto-sized
          wrapper, and the dot stood one column further, on the „D“ of the next day */}
      <View {...text} style={[styles.weekdayRow, onOpen && styles.pressThrough]}>
        {band ? <View style={styles.dotBalance} /> : null}
        <Eyebrow theme={theme} align="center" color={band ? c[TODAY_TONES.weekday] : accent ? c.accentInk : lit ? c.ink2 : c.muted}>
          {weekdayLabel(date)}
        </Eyebrow>
        {band ? <View {...DOT_MARK} {...DOT_TEST} aria-hidden style={[styles.dot, { backgroundColor: c[TODAY_TONES.dot] }]} /> : null}
      </View>
      {month && !inline ? (
        <View {...text} style={[styles.dayRow, onOpen && styles.pressThrough]}>
          <View style={{ width: DAY_MONTH_GAP + dayMonthWidth(month) }} />
          {disc}
          <Text {...DAY_MONTH_MARK} numberOfLines={1} style={[styles.dayMonth, { width: dayMonthWidth(month), fontFamily: FONT.uiMedium, color: lit ? c.ink : c.ink2 }]}>
            {month}
          </Text>
        </View>
      ) : (
        disc
      )}
    </View>
  );
}

export interface TodayToneProps {
  /** The mounted pages of the track (Calendar's `pages`), their view and origin (pageDates). */
  pages: readonly number[];
  mode: Parameters<typeof pageDates>[0];
  origin: IsoDate;
  today: IsoDate;
  /** The pager's animated style (the same as the day columns' track). */
  track: ComponentProps<typeof Animated.View>['style'];
  theme: Theme;
  /** The range view's bands in the body (top, height) and their offset; without them the hour view (the whole column). */
  bands?: readonly { id: Id; top: number; height: number }[];
  offset?: number;
  /** Where the day columns start in the layer (the range view's layer starts under the time axis). */
  left?: number;
}

/**
 * Today's column under the body, in the band's tones: the hour view the band's lane over the whole column; the range view the
 * band's table with the bands in the band's lane and their edges in the band's joint, exactly over the calendar's bands. Renders
 * only the pages that hold today; the other days of such a page stay empty flex columns (their shares keep today's place).
 */
export function TodayTone({ pages, mode, origin, today, track, theme, bands, offset = 0, left = 0 }: TodayToneProps) {
  if (!TODAY_AS_BAND) return null;
  const shown = pages.filter((idx) => pageDates(mode, origin, idx).includes(today));
  if (shown.length === 0) return null;
  const c = theme.c;
  return (
    <View style={[styles.clip, { left }]}>
      <Animated.View style={[PAGER_ROW, track]}>
        {shown.map((idx) => (
          <View key={idx} style={[PAGE, { left: `${idx * 100}%` }]}>
            {pageDates(mode, origin, idx).map((date) =>
              date !== today ? (
                <View key={date} style={DAY_COLUMN} />
              ) : (
                <View key={date} {...TONE_MARK} style={[DAY_COLUMN, { backgroundColor: c[bands ? TODAY_TONES.gap : TODAY_TONES.column] }]}>
                  {bands?.map((s) => (
                    <View
                      key={s.id}
                      {...BAND_MARK}
                      style={[styles.band, BAND_SLIDE, { top: s.top + offset, height: s.height, backgroundColor: c[TODAY_TONES.column], borderTopColor: c[TODAY_TONES.edge], borderBottomColor: c[TODAY_TONES.edge] }]}
                    />
                  ))}
                </View>
              ),
            )}
          </View>
        ))}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { height: 48, alignItems: 'center', justifyContent: 'center', borderLeftWidth: 1, gap: 2 },
  // r14-ka1: weekday and date in one line, 32 px (the day's disc of 28 keeps 2 px above and below)
  headerInline: { height: 32, flexDirection: 'row', gap: 6 },
  // r14-kr3 (E59): the press layer fills the cell (48 high, as wide as the day), out of the flow under the text; its face is as high as
  // the cell (the weekday stands 4 px under its top, today's disc reaches 1 px above its foot) and 2 px off the lines beside it
  // the date bar's hand stays (SPEZ-N195 §9.1: `grab` with the mouse, Calendar GRAB_CURSOR): the head is pulled as well as pressed
  open: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, paddingHorizontal: 2, ...(web ? ({ cursor: 'inherit' } as object) : null) },
  // r14-fm1: the day head's press face is a control (N309), not a card
  openFace: { flex: 1, borderRadius: RADIUS.control },
  pressThrough: { pointerEvents: 'none' },
  // beside the weekday, which stays centred over the number (the blank on the left is as wide as gap and dot): one row, the dot
  // vertically centred on the weekday's line – in the flow, never by a percentage (r14-gf6)
  weekdayRow: { flexDirection: 'row', alignItems: 'center' },
  dotBalance: { width: DOT_GAP + DOT, flexShrink: 1 },
  dot: { width: DOT, height: DOT, borderRadius: DOT / 2, marginLeft: DOT_GAP, flexShrink: 0 },
  dayCircle: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  dayNumber: { fontSize: TYPE.body, lineHeight: LINE.control },
  // R14-GL5-G2: number and month in one row, the month on the number's line, 4 px after its disc
  dayRow: { flexDirection: 'row', alignItems: 'center' },
  dayMonth: { fontSize: TYPE.chip, lineHeight: LINE.chip, marginLeft: DAY_MONTH_GAP },
  // as Calendar's columnsClip: the day columns' window beside the axis
  clip: { position: 'absolute', top: 0, right: 0, bottom: 0, overflow: 'hidden', pointerEvents: 'none' },
  // as Calendar's bands: border-box, the edges inside top and height
  band: { position: 'absolute', left: 0, right: 0, borderTopWidth: 1, borderBottomWidth: 1 },
});
