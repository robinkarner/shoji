// What the week item of a routine shows on the board (W2 requirements 2 and 4; W-E2, W-E3, W-E4, W-E5, W-E13, W-E14; r13-w2):
// the seven points of its week, the today row („heute · täglich“ with the circle, or „nächster: Sa“) and the signs of the title
// line (flame with the streak from 2, goal „12/30“). Computed from rules and day entries only (G2 no. 3) – on data changes and
// day changes, never per frame (G2 no. 5); the store caches it per series and week by reference (recurrenceSlice). A face has a
// `key`: two faces with the same key look the same, so a cache keeps the old object and the card does not render again.
// r13-kb2 (KB2-E2): a week skipped as a whole or after the end carries its `note` with points as well – the details and the card's
// spoken name read it in the words of ROUTINE_NOTE_TEXT (the card itself gets no line of its own).
// Pure TypeScript, deterministic.

import { addDays, daysToDate, isoWeekOf, WEEKDAYS_SHORT } from '../domain/isoWeek';
import { nearDayWord } from '../domain/nearDay';
import type { IsoDate, IsoWeek, Recurrence, RecurrenceDay } from '../domain/types';
import { indexSeries, resolvedIn } from './days';
import { dayOf, governingSpan, hasPoints, isWeekPattern, mondayOfWeek, occurrencesOfSpans, type Span, spansOf, weekdayOfDay } from './pattern';
import type { SeriesStats } from './seriesStats';
import { type DotState, dotStateOf, occurrenceOn, type WeekDot, weekViewOf } from './weekView';

const spanCache = new WeakMap<readonly Recurrence[], Span[]>();

/** The spans of a series' sections, once per list (the store replaces a series' list only when one of its sections changes). */
export function cachedSpans(sections: readonly Recurrence[]): Span[] {
  let spans = spanCache.get(sections);
  if (!spans) {
    spans = spansOf(sections);
    spanCache.set(sections, spans);
  }
  return spans;
}

/**
 * The section a week follows (the same as weekView's `weekSpan` without the day entries): the one of the week's last occurrence,
 * else the last one started by its Sunday. The board's layout and the card ask it for the shape of the card (points or not), so
 * both read one answer.
 */
export function weekSection(sections: readonly Recurrence[], week: IsoWeek): Recurrence | undefined {
  const spans = cachedSpans(sections);
  if (spans.length === 0) return undefined;
  const monday = mondayOfWeek(week);
  const occ = occurrencesOfSpans(spans, monday, monday + 6);
  const last = occ[occ.length - 1];
  return last ? last.section : governingSpan(spans, monday + 6)?.section;
}

/** Does the week item of `week` show points (W-E2): a section with points that is not an appointment series (W-E12)? */
export function weekHasPoints(sections: readonly Recurrence[], week: IsoWeek): boolean {
  const s = weekSection(sections, week);
  return s !== undefined && s.kind !== 'event' && hasPoints(s);
}

function weekdaysLabel(days: readonly number[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  if (sorted.length === 7) return 'täglich';
  if (sorted.join(',') === '1,2,3,4,5') return 'jeden Werktag';
  return sorted.map((d) => WEEKDAYS_SHORT[d - 1]).join(', ');
}

/** The pattern in a few words (W-E13 wording): „täglich“, „alle 2 Tage“, „Mo, Mi, Fr“, „jeden Werktag“, „3× pro Woche“, „monatlich“. */
export function patternLabel(s: Pick<Recurrence, 'unit' | 'every' | 'weekdays' | 'timesPerWeek'>): string {
  const n = s.every;
  switch (s.unit) {
    case 'day':
      return n <= 1 ? 'täglich' : `alle ${n} Tage`;
    case 'week': {
      if (s.timesPerWeek !== undefined) return `${s.timesPerWeek}× pro Woche`;
      const every = n <= 1 ? '' : `alle ${n} Wochen`;
      if (isWeekPattern(s)) return every || 'jede Woche';
      const days = weekdaysLabel(s.weekdays ?? []);
      return every ? `${every} · ${days}` : days;
    }
    case 'month':
      return n <= 1 ? 'monatlich' : `alle ${n} Monate`;
    case 'year':
      return n <= 1 ? 'jährlich' : `alle ${n} Jahre`;
  }
}

/**
 * A day of the week item's rows as the board names it (r14-gf9, N220, K17 – the same words as the card's meta line,
 * core/domain/nearDay): „heute“, „morgen“, else the short weekday „Mo“ … „So“.
 */
function dayName(date: IsoDate, today: IsoDate | undefined): string {
  return nearDayWord(date, today) ?? WEEKDAYS_SHORT[weekdayOfDay(dayOf(date)) - 1];
}

/** „3.11.“ */
function shortDay(date: IsoDate): string {
  return `${Number(date.slice(8, 10))}.${Number(date.slice(5, 7))}.`;
}

/**
 * The today row (W2 requirement 2, Robin N061 V345 „der tag akutell dezent darunter in info zb tägliche wh. täglich abzuhaken“):
 * `check` – today is due: „heute · täglich“ with the usual circle (`done` = today checked); `note` – today is not due: „nächster:
 * Sa“, or the week is through. Only in the current week.
 */
export type TodayRow = { kind: 'check'; date: IsoDate; done: boolean; label: string; head: string; tail?: string } | { kind: 'note'; label: string; head: string };

/** What a week item says of a week skipped as a whole or after the end (R13-W4-B3; r13-kb2 with points too). */
export type RoutineNote = 'ausgelassen' | 'beendet';

/**
 * The words of a note in a line of their own (r13-kb2, KB2-E2): the details (panel, phone page, the calendar's detail card), the
 * card's spoken name and the today row say „diese Woche ausgelassen“ / „beendet“; the card's meta line keeps the short „ausgelassen“.
 */
export const ROUTINE_NOTE_TEXT: Readonly<Record<RoutineNote, string>> = { ausgelassen: 'diese Woche ausgelassen', beendet: 'beendet' };

export interface RoutineFace {
  /** The week item shows points (W-E2); without points the face has no dots and no today row. */
  points: boolean;
  /** Monday to Sunday (seven entries with points, else none). */
  dots: readonly WeekDot[];
  /** W-E3: every due day done or skipped (x times a week: x checks) – the circle shown filled in other weeks. */
  weekDone: boolean;
  /** Only in the current week, only with points. */
  today?: TodayRow;
  /** An appointment series with several days this week (W-E12): its days as one quiet line („Di 18:00 · Do 18:00“). */
  days?: string;
  /**
   * A touched week item that stays in a week skipped as a whole or after the end (R13-W4-B3, W-E9) says so – „ausgelassen“,
   * „beendet“: without points in the meta line after its day; r13-kb2 (KB2-E2): with and without points in the details and in
   * the card's spoken name (ROUTINE_NOTE_TEXT); with points the card shows it in the today row of the current week.
   */
  note?: RoutineNote;
  /** Equal keys = the same look (the store's cache keeps the old object). */
  key: string;
}

/**
 * The days of an appointment series' week (W-E12): where its occurrences lie now, with the section's start time. r14-gf9: with
 * `today` today and tomorrow by their word – „heute 18:00 · Do 18:00“ (in this list the parts are joined by „ · “, a day and its
 * time stand together without one).
 */
export function eventDaysLabel(dates: readonly IsoDate[], start: string | undefined, today?: IsoDate): string {
  return dates.map((d) => (start ? `${dayName(d, today)} ${start}` : dayName(d, today))).join(LIST_SEPARATOR);
}

/** Between two days of an appointment series' line. */
const LIST_SEPARATOR = ' · ';
/** The today row's head of a day that comes: „nächster: Sa“. */
const NEXT_DUE = 'nächster: ';
const WEEK_DONE = 'Woche geschafft';
const NOTHING_LEFT = 'diese Woche nichts mehr';
const PAUSED = 'pausiert';
/** Heads without a day and their short form (todayHeadForms). */
const SHORT_HEADS: readonly (readonly [string, string])[] = [
  [`${PAUSED} bis`, PAUSED],
  [WEEK_DONE, 'geschafft'],
  [NOTHING_LEFT, 'nichts mehr'],
  [ROUTINE_NOTE_TEXT.ausgelassen, 'ausgelassen'],
];

const DOT_CODE: Record<DotState, string> = { done: 'd', missed: 'm', open: 'o', upcoming: 'u', skipped: 's', notDue: 'n', paused: 'p' };

/**
 * A point the mouse may switch (W2 requirement 3): a due day up to today, done or not (future days do not react). r13-w5: a moved
 * occurrence counts on the day it lies now.
 */
export function dotToggles(dot: WeekDot, today: IsoDate): boolean {
  return (dot.movedTo ?? dot.date) <= today && (dot.state === 'done' || dot.state === 'missed' || dot.state === 'open');
}

/**
 * r14-zz (KE15): the shorter forms of the today row's head, the longest first – the row shows the first that fits beside flame and
 * goal (core/layout/secondLine formLevel), never a cut day („nächster: m…“): „nächster: morgen“ → „nächster: Fr“ → „Fr“,
 * „heute · 2/3“ → „Do · 2/3“ → „Do“, „pausiert bis 4.11.“ → „pausiert“. A head without a day shows nothing at the very end.
 */
export function todayHeadForms(row: Pick<TodayRow, 'kind' | 'head'>, today: IsoDate): string[] {
  const { head } = row;
  if (row.kind === 'check') {
    const day = WEEKDAYS_SHORT[weekdayOfDay(dayOf(today)) - 1];
    const word = dayName(today, today);
    return distinct([head, head.startsWith(word) ? `${day}${head.slice(word.length)}` : head, day]);
  }
  if (head.startsWith(NEXT_DUE)) {
    const day = shortDayName(head.slice(NEXT_DUE.length), today);
    return distinct([head, `${NEXT_DUE}${day}`, day]);
  }
  const short = SHORT_HEADS.find(([long]) => head.startsWith(long));
  return distinct([head, ...(short ? [short[1]] : []), '']);
}

/** The days of an appointment series in shorter forms (r14-zz, KE15): weekdays for „heute“/„morgen“, the days alone, their number. */
export function dayLineForms(days: string, today: IsoDate): string[] {
  const parts = days.split(LIST_SEPARATOR).map((p) => {
    const at = p.indexOf(' ');
    return at < 0 ? { day: p, time: '' } : { day: p.slice(0, at), time: p.slice(at) };
  });
  const names = parts.map((p) => shortDayName(p.day, today));
  return distinct([days, parts.map((p, i) => `${names[i]}${p.time}`).join(LIST_SEPARATOR), names.join(LIST_SEPARATOR), parts.length > 1 ? `${parts.length} Tage` : names[0]]);
}

const distinct = (forms: string[]): string[] => forms.filter((f, i) => forms.indexOf(f) === i);

/** „heute“/„morgen“ as the weekday of that day, a weekday as it is. */
function shortDayName(name: string, today: IsoDate): string {
  for (const date of [today, addDays(today, 1)]) if (name === nearDayWord(date, today)) return WEEKDAYS_SHORT[weekdayOfDay(dayOf(date)) - 1];
  return name;
}

/** The face of one week of a series (its sections and day entries; the week items do not change how points look). */
export function routineFace(sections: readonly Recurrence[], days: readonly RecurrenceDay[], week: IsoWeek, today: IsoDate): RoutineFace {
  const seriesId = sections[0]?.seriesId ?? '';
  const idx = indexSeries(seriesId, sections, days, []);
  const t = dayOf(today);
  const monday = mondayOfWeek(week);
  const inWeek = resolvedIn(idx, monday, monday + 6);
  const view = weekViewOf(idx, week, t, inWeek);
  if (view.event) {
    // W-E12: no checks, no points, no count – several days a week read as one line, one day is an ordinary appointment
    const section = weekSection(sections, week);
    if (section && hasPoints(section)) {
      const label = eventDaysLabel(view.dueDates, section.start, today);
      return { points: false, dots: [], weekDone: false, days: label, key: `e|${label}` };
    }
  }
  // R13-W4-B3 (W-E9): a week without a due day that keeps its item says why; r13-kb2: with points as well (details, spoken name)
  const note: RoutineNote | undefined = view.status === 'skipped' ? 'ausgelassen' : view.status === 'ended' ? 'beendet' : undefined;
  if (!view.hasPoints) {
    const face: RoutineFace = { points: false, dots: [], weekDone: view.weekDone, key: `-|${view.weekDone ? 1 : 0}|${note ?? ''}` };
    if (note) face.note = note;
    return face;
  }
  let row: TodayRow | undefined;
  if (week === isoWeekOf(today)) {
    const dot = view.dots.find((d) => d.date === today);
    const section = weekSection(sections, week);
    // R13-W5-B3: the circle checks the occurrence that lies today – today's own, else one the calendar moved here (the same one
    // toggleDay switches without a pick); today's point shows its own occurrence, which may lie on another day now. x times a
    // week: today's point.
    const perWeek = inWeek.some((r) => r.target !== undefined);
    const lying = perWeek ? undefined : occurrenceOn(inWeek, t);
    const state = perWeek ? dot?.state : lying ? dotStateOf(lying, t) : undefined;
    if ((state === 'open' || state === 'done') && section) {
      // `head` always stands, `tail` (the pattern) gives way on a narrow card (R13-W2-B4); x times a week (W-E14): the count
      // of the week belongs to the head („heute · 2/3 · 3× pro Woche“); a day moved here says where it came from. r14-gf9 (N220,
      // K17): „heute“ as in the card's meta line – no weekday after it any more („heute Fr“)
      const head = `${dayName(today, today)}${section.timesPerWeek !== undefined ? ` · ${view.done}/${view.due}` : ''}`;
      const from = lying?.movedFrom;
      const tail = from !== undefined ? `verschoben von ${dayName(daysToDate(from), today)}` : patternLabel(section);
      row = { kind: 'check', date: today, done: state === 'done', label: `${head} · ${tail}`, head, tail };
    } else if (dot?.state === 'paused') {
      // r13-w4 (W4 requirement 4): „pausiert“ instead of the today row, with its last day when a follow-up waits
      const gap = idx.gaps.find((g) => g.from <= t && g.to >= t);
      const label = gap && gap.to !== Infinity ? `${PAUSED} bis ${shortDay(daysToDate(gap.to))}` : PAUSED;
      row = { kind: 'note', label, head: label };
    } else if (note) {
      // r13-w4 (W-E9): a touched week item that stays in a week skipped as a whole or after the end says so
      const label = ROUTINE_NOTE_TEXT[note];
      row = { kind: 'note', label, head: label };
    } else {
      const label = view.nextDue !== undefined ? `${NEXT_DUE}${dayName(view.nextDue, today)}` : view.weekDone ? WEEK_DONE : NOTHING_LEFT;
      row = { kind: 'note', label, head: label };
    }
  }
  const dots = view.dots.map((d) => `${DOT_CODE[d.state]}${d.movedTo ? `>${d.movedTo}` : ''}`).join('');
  const todayKey = row ? (row.kind === 'check' ? `c${row.done ? 1 : 0}${row.label}` : `n${row.label}`) : '';
  const face: RoutineFace = { points: true, dots: view.dots, weekDone: view.weekDone, key: `${dots}|${view.weekDone ? 1 : 0}|${todayKey}|${note ?? ''}` };
  if (row) face.today = row;
  if (note) face.note = note;
  return face;
}

/** The signs of the title line beyond `Repeat` (W2 requirement 2, W-E4, W-E5): flame with the streak from 2, the goal. */
export interface RoutineSigns {
  /** Streak to show (≥ 2), only with „Als Routine zählen“. */
  streak?: number;
  /** „12/30“; reached: „30/30“ with a tick; passed: „18/30 · vorbei“ is said in the tooltip (the text keeps its width). */
  goal?: { done: number; target: number; reached: boolean; expired: boolean };
  key: string;
}

/** Streaks of 1000 and more show as 999 (the reserve of the title line holds three digits, routineCard.ts). */
export const STREAK_SHOWN_MAX = 999;

/** The signs from the series' stats and the section running today (`counts`, `goal`). */
export function routineSigns(stats: SeriesStats | undefined, section: Pick<Recurrence, 'counts' | 'goal' | 'kind'> | undefined): RoutineSigns {
  if (!stats || !section?.counts || section.kind === 'event') return { key: '' };
  const out: RoutineSigns = { key: '' };
  if (stats.streak >= 2) out.streak = Math.min(STREAK_SHOWN_MAX, stats.streak);
  if (stats.goal) out.goal = { done: Math.min(stats.goal.done, stats.goal.target), target: stats.goal.target, reached: stats.goal.reached, expired: stats.goal.expired };
  out.key = `${out.streak ?? ''}|${out.goal ? `${out.goal.done}/${out.goal.target}${out.goal.reached ? 'r' : ''}${out.goal.expired ? 'x' : ''}` : ''}`;
  return out;
}
