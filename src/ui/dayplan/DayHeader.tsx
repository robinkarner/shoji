// The head of the day plan (r14-tp2, Auftrag runde14-1.1-tagesplan Paket TP2, TP-E12; N291,
// N292). Three quiet rows on the table tone, no surface of its own:
//  1. „HEUTE · KW 49“ (else „GEPLANT“, „VERGANGEN“) over „Mittwoch, 2. Dezember“ (phone „Mi, 2. Dezember“); the date is the button to
//     the app's window „Springen zu“ (JumpPicker, as the calendar's title); on the right ‹ Heute › – the calendar's group (CalendarNav).
//  2. The week strip Mo to So: weekday, number and up to five points in the columns' colours (the phone: three, the weekday alone and
//     the chosen day with its number); the chosen day stands as a surface with its frame.
//  3. (Nachbesserung r14-tp3, R14-TP3-G5: it names what it counts; appointments only
//     „Keine Aufgaben“) over a 4-px stroke in ink2 – never in the accent (N292 „ruhig“).
// Today carries the accent only at the word „HEUTE“ and at its weekday in the strip (accentInk), as the calendar's today mark keeps
// its accent small. The phone held across puts rows 1 and 2 into one row.
// Taken from the prototype's DayHeader and NavButton (Zweig varianten/tagesplan, 5399ce25, DayPlanA2.tsx) and corrected: the progress
// stroke in ink2 instead of the accent, corners from the RADIUS roles (control 4, part 2 – the prototype's 10 and panel are gone), the
// type from TYPE alone (no „h2 + 3“), the nav as the calendar's group instead of its own buttons, the title opens „Springen zu“, the
// days are radio items, the „+“ of too many points is the app's sign.

import { ChevronDown, Plus } from 'lucide-react-native';
import { memo, useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Platform, Pressable, type PressableStateCallbackType, StyleSheet, View } from 'react-native';

import { jumpAnchor } from '@/core/domain/calendarJump';
import type { PickValue } from '@/core/domain/datePick';
import { addDays, isoWeekOf, weekDays, weekdayLabel } from '@/core/domain/isoWeek';
import type { Id, IsoDate } from '@/core/domain/types';
import { dayNumber } from '@/core/dayplan/dayText';
import { acrossFits, dayEyebrow, dayHeadTitle, HEAD_GAP, progressLine, progressShare, STRIP_DOT, STRIP_DOT_GAP, STRIP_GAP, stripDayName } from '@/core/dayplan/dayHead';
import type { DayDots } from '@/core/dayplan/dayParts';
import { CALENDAR_HEAD, headControl, navMiddleWidth } from '@/core/layout/calendarHead';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { textWidth } from '@/core/layout/textWidth';
import { useRenderProbe } from '@/dev/renderProbe';
import { haptics } from '@/platform/haptics';
import { anchorOf } from '@/ui/board/popupFocus';
import { CalendarNav } from '@/ui/calendar/CalendarNav';
import { Text } from '@/ui/common/AppText';
import { typedCharacter } from '@/ui/common/DateButton';
import { JumpPicker } from '@/ui/common/JumpPicker';
import { busyDays } from '@/ui/state/itemPicks';
import { selectVisibleColumns, useAppStore } from '@/ui/state/appStore';
import { FONT, LINE, RADIUS, TRACKING, TYPE } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import type { DayHead } from './dayHeadData';

type HoverState = PressableStateCallbackType & { hovered?: boolean };

/** What the title button does: its tooltip and the start of its accessible name. */
export const DAY_TITLE_ACTION = 'Tag wählen';
/** The nav group's words (CalendarNav): the step and the middle. */
const NAV_JUMP = { text: 'Heute', name: 'Zu heute' };

/** Web: the title button opens a dialog (the date picker). */
const HAS_POPUP_DIALOG = (Platform.OS === 'web' ? { 'aria-haspopup': 'dialog' } : {}) as object;
/** Web marks for tests and measuring. */
const web = (data: Record<string, string>) => (Platform.OS === 'web' ? { dataSet: data } : {}) as object;

export interface DayHeaderProps {
  theme: Theme;
  day: IsoDate;
  today: IsoDate;
  head: DayHead;
  /** The phone's operation: the strip with the weekday alone (and the chosen day's number). */
  phone: boolean;
  /** A narrow day (the phone, beside the details at the iPad upright, core headTight): the short title, ‹ › with the bare symbol. */
  tight: boolean;
  /** The phone held across (lower than 500 px): rows 1 and 2 in one row, where they fit (core acrossFits). */
  across: boolean;
  /** The head's width (the day less the page's padding) – across, the title's box and the strip share it. */
  contentWidth: number;
  touch: boolean;
  /** Shows another day (a step, „Heute“, a day of the strip, the date picker). */
  onDay: (day: IsoDate) => void;
}

function DayHeaderImpl({ theme, day, today, head, phone, tight, across, contentWidth, touch, onDay }: DayHeaderProps) {
  useRenderProbe('DayHeader');
  // across: the title's box from its text (estimated, 2 px reserve) and the open-arrow – the strip takes the rest, never the date's room
  const titleBox = Math.ceil(textWidth(dayHeadTitle(day, true), 'semibold', TYPE.h3)) + 2 + CALENDAR_HEAD.titleGap + CALENDAR_HEAD.titleChevron;
  const h = headControl(touch);
  const navWidth = tight ? 3 * h + 2 * CALENDAR_HEAD.navDivider : 2 * h + 2 * CALENDAR_HEAD.navDivider + navMiddleWidth();
  const oneRow = across && acrossFits(contentWidth, titleBox, navWidth);
  // the room of the title's column (its button reaches 8 px beyond it on both sides with its hover face)
  const room = oneRow ? titleBox : Math.max(0, contentWidth - navWidth - HEAD_GAP);
  const title = <DayTitleBlock theme={theme} day={day} today={today} short={tight} touch={touch} room={room} onDay={onDay} />;;
  // a narrow day: the middle as the calendar's tight head shows it – a square with its symbol („Zu heute“), so the date stays whole
  const nav = (
    <CalendarNav theme={theme} onPrev={() => onDay(addDays(day, -1))} onNext={() => onDay(addDays(day, 1))} onToday={() => onDay(today)} stepLabel="Tag" jump={NAV_JUMP} iconOnly={tight} touch={touch} shortcuts={false} />
  );
  const strip = <WeekStrip theme={theme} day={day} today={today} dots={head.dots} phone={phone} onDay={onDay} />;
  return (
    <View style={styles.head} {...web({ dayhead: '1' })}>
      {oneRow ? (
        <View style={[styles.row, styles.rowAcross]}>
          <View style={[styles.titleAcross, { width: titleBox }]}>{title}</View>
          <View style={styles.stripAcross}>{strip}</View>
          {nav}
        </View>
      ) : (
        <>
          <View style={styles.row}>
            <View style={styles.titleWide}>{title}</View>
            {nav}
          </View>
          {strip}
        </>
      )}
      <Progress theme={theme} head={head} />
    </View>
  );
}

/** The head renders only when the day, its numbers or the form change. */
export const DayHeader = memo(DayHeaderImpl);

// ── Row 1: eyebrow and title ──

interface Open {
  rect: AnchorRect;
  el: HTMLElement | null;
  seed?: string;
}

interface DayTitleProps {
  theme: Theme;
  day: IsoDate;
  today: IsoDate;
  short: boolean;
  touch: boolean;
  /** The width of the title's column, px: the button with its hover face is at most this plus its padding on both sides. */
  room: number;
  onDay: (day: IsoDate) => void;
}

function DayTitleBlock({ theme, day, today, short, touch, room, onDay }: DayTitleProps) {
  const ref = useRef<View | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const close = useCallback(() => setOpen(null), []);
  // the latest day for a pick (the window may stay open while the day changes under it, e.g. at midnight)
  const latest = useRef({ day, onDay });
  useLayoutEffect(() => {
    latest.current = { day, onDay };
  });
  const pick = useCallback((v: PickValue) => {
    setOpen(null);
    // a day shows that day, a week its Monday (the calendar's rule in „Tag“)
    const next = jumpAnchor('day', latest.current.day, v);
    if (next === undefined) return;
    haptics.tick();
    latest.current.onDay(next);
  }, []);
  const show = (seed?: string) => anchorOf(ref.current, (rect, el) => setOpen({ rect, el, seed }));
  // web: ↓ and a typed character open the window (as the calendar's title, G27-E1); Enter and Space are the press's own
  const onKeyDown = (e: { key?: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; preventDefault: () => void }) => {
    if (open) return;
    const ch = typedCharacter(e);
    if (e.key !== 'ArrowDown' && ch === undefined) return;
    e.preventDefault();
    show(ch);
  };
  const eyebrow = dayEyebrow(day, today);
  const text = dayHeadTitle(day, short);
  // the open-arrow only where the date stays whole beside it (as the calendar's title on the phone, from 390 px on): at 360 px the
  // longest date („Do, 30. September“) needs its room
  const chevron = Math.ceil(textWidth(text, 'semibold', short ? TYPE.h3 : TYPE.h2)) + 2 + CALENDAR_HEAD.titleGap + CALENDAR_HEAD.titleChevron <= room;
  // the marks of busy days: the shown columns' items, read once per opening (not subscribed)
  const marks = open ? busyDays(undefined, new Set<Id>(selectVisibleColumns(useAppStore.getState()).map((c) => c.id))) : undefined;
  return (
    <>
      <Text numberOfLines={1} style={[styles.eyebrow, { fontFamily: FONT.uiSemibold, color: theme.c.muted }]} {...web({ dayeyebrow: '1' })}>
        <Text style={{ color: day === today ? theme.c.accentInk : theme.c.muted }}>{eyebrow.word}</Text>
        {eyebrow.week}
      </Text>
      <Pressable
        ref={ref}
        onPress={() => show()}
        accessibilityRole="button"
        accessibilityLabel={`${DAY_TITLE_ACTION}: ${text}`}
        aria-expanded={!!open}
        {...HAS_POPUP_DIALOG}
        {...(Platform.OS === 'web' ? { onKeyDown } : {})}
        {...web({ daytitle: '1' })}
        style={({ hovered, pressed }: HoverState) => [
          styles.titleButton,
          { minHeight: headControl(touch), maxWidth: room + 2 * CALENDAR_HEAD.titlePad, backgroundColor: pressed ? theme.c.controlPressed : hovered || open ? theme.c.controlHover : 'transparent' },
        ]}
      >
        {({ hovered }: HoverState) => (
          <>
            <Text accessibilityRole="header" numberOfLines={1} style={[short ? styles.titlePhone : styles.title, { fontFamily: FONT.uiSemibold, color: theme.c.ink }]}>
              {text}
            </Text>
            {chevron ? <ChevronDown size={CALENDAR_HEAD.titleChevron} color={hovered || open ? theme.c.ink : theme.c.ink2} strokeWidth={2} /> : null}
          </>
        )}
      </Pressable>
      {open ? (
        <JumpPicker anchor={open.rect} label={DAY_TITLE_ACTION} mode="day" today={today} value={day} week={isoWeekOf(day)} marks={marks} touch={touch} seed={open.seed} returnTo={open.el} onPick={pick} onClose={close} />
      ) : null}
    </>
  );
}

// ── Row 2: the week strip ──

function WeekStrip({ theme, day, today, dots, phone, onDay }: { theme: Theme; day: IsoDate; today: IsoDate; dots: readonly DayDots[]; phone: boolean; onDay: (day: IsoDate) => void }) {
  const byDate = new Map(dots.map((d) => [d.date, d]));
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Tag der Woche" style={styles.strip} {...web({ daystrip: '1' })}>
      {weekDays(isoWeekOf(day)).map((d) => (
        <StripDay key={d} theme={theme} date={d} today={today} on={d === day} dots={byDate.get(d)} phone={phone} onDay={onDay} />
      ))}
    </View>
  );
}

function StripDay({ theme, date, today, on, dots, phone, onDay }: { theme: Theme; date: IsoDate; today: IsoDate; on: boolean; dots: DayDots | undefined; phone: boolean; onDay: (day: IsoDate) => void }) {
  const isToday = date === today;
  const weekdayColor = isToday ? theme.c.accentInk : on ? theme.c.ink : theme.c.muted;
  const numberColor = on ? theme.c.ink : date < today ? theme.c.muted : theme.c.ink2;
  return (
    <Pressable
      onPress={() => onDay(date)}
      accessibilityRole="radio"
      accessibilityLabel={stripDayName(date, today)}
      accessibilityState={{ checked: on }}
      // RN-Web 0.21 passes no accessibilityState but `checked` – the prop itself (natively both count)
      aria-checked={on}
      {...web({ stripday: date, ...(on ? { stripon: '1' } : {}) })}
      style={({ hovered, pressed }: HoverState) => [
        styles.day,
        on ? { backgroundColor: theme.c.surface, borderColor: theme.c.border } : { borderColor: 'transparent', backgroundColor: pressed ? theme.c.controlPressed : hovered ? theme.c.controlHover : 'transparent' },
      ]}
    >
      {phone ? (
        <Text numberOfLines={1} style={[styles.dayName, { fontFamily: on ? FONT.uiSemibold : FONT.uiMedium, color: weekdayColor }]}>
          {weekdayLabel(date)}
          {on ? <Text style={{ color: numberColor }}>{` ${dayNumber(date)}`}</Text> : null}
        </Text>
      ) : (
        <>
          <Text numberOfLines={1} style={[styles.dayName, { fontFamily: FONT.uiMedium, color: weekdayColor }]}>
            {weekdayLabel(date)}
          </Text>
          <Text numberOfLines={1} style={[styles.dayNumber, { fontFamily: on ? FONT.uiSemibold : FONT.ui, color: numberColor }]}>
            {dayNumber(date)}
          </Text>
        </>
      )}
      <View style={styles.dots}>
        {(dots?.colors ?? []).map((k, i) => (
          <View key={i} style={[styles.dot, { backgroundColor: theme.cat(k) }]} />
        ))}
        {dots?.more ? <Plus size={STRIP_DOT + 2} color={theme.c.muted} strokeWidth={3} /> : null}
      </View>
    </Pressable>
  );
}

// ── Row 3: progress ──

function Progress({ theme, head }: { theme: Theme; head: DayHead }) {
  const line = progressLine(head.progress);
  const share = progressShare(head.progress);
  return (
    <View style={styles.progress} {...web({ dayprogress: '1' })}>
      <Text numberOfLines={1} style={[styles.progressText, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>
        {line.count ? <Text style={{ fontFamily: FONT.uiSemibold, color: theme.c.ink }}>{line.count}</Text> : null}
        {line.rest}
      </Text>
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Fortschritt des Tages"
        accessibilityValue={{ min: 0, max: Math.max(1, head.progress.total), now: head.progress.done }}
        style={[styles.track, { backgroundColor: theme.c.border }]}
      >
        <View style={[styles.fill, { width: `${Math.round(share * 100)}%`, backgroundColor: theme.c.ink2 }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { gap: HEAD_GAP, marginBottom: 16 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: HEAD_GAP },
  rowAcross: { alignItems: 'center' },
  titleWide: { flex: 1, minWidth: 0 },
  // across, the date keeps its whole width (its box from the text, DayHeaderImpl) and the strip gives way
  titleAcross: { flexShrink: 0 },
  stripAcross: { flex: 1, minWidth: 0 },
  eyebrow: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, letterSpacing: TRACKING.eyebrow, textTransform: 'uppercase' },
  // the calendar title's build (CALENDAR_HEAD: as high as the head's surfaces, 10 px to the open-arrow); the hover face reaches 8 px
  // beyond the text on both sides, the text stands where the eyebrow begins
  titleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: CALENDAR_HEAD.titleGap,
    paddingHorizontal: CALENDAR_HEAD.titlePad,
    marginHorizontal: -CALENDAR_HEAD.titlePad,
    borderRadius: RADIUS.control,
  },
  title: { fontSize: TYPE.h2, lineHeight: LINE.h2, flexShrink: 1 },
  titlePhone: { fontSize: TYPE.h3, lineHeight: LINE.h3, flexShrink: 1 },
  strip: { flexDirection: 'row', gap: STRIP_GAP },
  // a day is a control: its corner RADIUS.control, a full target (44) with the mouse as at the touch
  day: { flex: 1, minWidth: 0, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingVertical: 4, borderWidth: 1, borderRadius: RADIUS.control },
  dayName: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  dayNumber: { fontSize: TYPE.body, lineHeight: LINE.control, fontVariant: ['tabular-nums'] },
  dots: { flexDirection: 'row', alignItems: 'center', gap: STRIP_DOT_GAP, height: STRIP_DOT + 2, marginTop: 4 },
  dot: { width: STRIP_DOT, height: STRIP_DOT, borderRadius: STRIP_DOT / 2 },
  progress: { gap: 8 },
  progressText: { fontSize: TYPE.chip, lineHeight: LINE.chip },
  // the stroke: 4 px, its corner half its height (RADIUS.part)
  track: { height: 4, borderRadius: RADIUS.part, overflow: 'hidden' },
  fill: { height: 4, borderRadius: RADIUS.part },
});
