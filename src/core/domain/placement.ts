// Platzierung: Präzisionsstufen und Beschriftungen (Plan §5.1, Konzept §3).

import { hhmmOf, minutesOf, WEEKDAYS_LONG, WEEKDAYS_SHORT, weekdayLabel } from './isoWeek';
import { dayTimeJoin, nearDayWord } from './nearDay';
import type { HHMM, IsoDate, Item, Precision, TimeRange, Weekday } from './types';

export function precisionOf(item: Pick<Item, 'date' | 'timeRangeId' | 'start' | 'end'>): Precision {
  if (!item.date) return 0;
  if (item.start && item.end) return 3;
  if (item.timeRangeId) return 2;
  return 1;
}

/** Präzisionsstufe als Wort für die Oberfläche (Regel 7: keine Entwickler-Strings im UI). */
export const PRECISION_LABELS: Record<Precision, string> = { 0: 'Woche', 1: 'Tag', 2: 'Zeitbereich', 3: 'Uhrzeit' };

export function precisionLabel(precision: Precision): string {
  return PRECISION_LABELS[precision];
}

export function durationMin(item: Pick<Item, 'start' | 'end'>): number | undefined {
  if (!item.start || !item.end) return undefined;
  return minutesOf(item.end) - minutesOf(item.start);
}

/**
 * „seit Mo“ (r13-g21, G21-E2): the day an open task of an earlier day stands in „Heute“ since (core/domain/slots todaySince);
 * `spoken` – the assistive text „seit Montag“.
 */
export function sinceLabel(since: Weekday, spoken = false): string {
  return `seit ${(spoken ? WEEKDAYS_LONG : WEEKDAYS_SHORT)[since - 1]}`;
}

/**
 * The pieces of the meta line (r14-gf9, Auftrag GF9 requirement 5): the day („Di“, „heute“, „seit Mo“), what joins it to a clock
 * time, the start and end of the time, or the name of its time range. The card draws them apart, so a time is never cut mid-value
 * (CardView MetaLineText; what gives way first: core/layout/secondLine cardLine); metaLabel joins them to one text.
 */
export interface MetaParts {
  day: string;
  /** Between the day and the clock time: „ “ after a weekday, „ · “ after „heute“/„morgen“ (nearDay dayTimeJoin). */
  join: string;
  start?: HHMM;
  /** Absent in the compact form and after „seit Mo“. */
  end?: HHMM;
  /** The name of the time range („Abend“); absent with a clock time. */
  range?: string;
  /**
   * R14-GF9-B1: the weekday of a day the line names by its word („Mo“ for „heute“) – where the word no longer fits the card shows
   * the weekday instead („Mo 09:00“, the line before N220; followed by the time directly, dayTimeJoin(false)), so the line never
   * loses its day while a weekday would still fit. r14-zz (KE15): without a clock time as well („morgen · Abend“ → „Do“), and for
   * „seit Mo“ („Mo“): the day is never cut (core/layout/secondLine cardLine).
   */
  weekday?: string;
}

/**
 * The meta line's pieces of `item`, undefined without a date. r13-g21 (G21-E2): with `since` (an open task of an earlier day in
 * „Heute“) its day reads „seit Mo“ – a clock time then shows its start only (the compact form): „seit “ must not cost the line room
 * it had – „seit Mo 09:00–10:00“ was cut at the iPad's 820 px where „Mo 09:00–10:00“ fits (fach-heute.spec.ts, Lesbarkeit); the
 * assistive text (`spoken`) has no line to fit and keeps the whole time. r14-gf9 (N220): with `today` the board names today and
 * tomorrow by their word – „heute · 09:00–10:00“, „morgen · Abend“, „heute“ (core/domain/nearDay); a past day keeps its weekday.
 * R14-GF9-B1, r14-zz: a word and „seit Mo“ carry the weekday as well (`weekday`), for a line too narrow for them.
 */
export function metaParts(
  item: Pick<Item, 'date' | 'timeRangeId' | 'start' | 'end'>,
  timeRanges: readonly TimeRange[],
  compact = false,
  since?: Weekday,
  spoken = false,
  today?: IsoDate,
): MetaParts | undefined {
  if (!item.date) return undefined;
  const word = since === undefined ? nearDayWord(item.date, today) : undefined;
  const day = since !== undefined ? sinceLabel(since, spoken) : (word ?? weekdayLabel(item.date));
  const join = dayTimeJoin(word !== undefined);
  const weekday = word !== undefined ? { weekday: weekdayLabel(item.date) } : since !== undefined ? { weekday: WEEKDAYS_SHORT[since - 1] } : {};
  if (item.start && item.end) {
    const short = compact || (since !== undefined && !spoken);
    return { day, join, start: item.start, ...(short ? null : { end: item.end }), ...weekday };
  }
  if (item.timeRangeId) {
    const tr = timeRanges.find((t) => t.id === item.timeRangeId);
    if (tr) return { day, join, range: tr.name, ...weekday };
  }
  return { day, join, ...weekday };
}

/**
 * r14-tp3 (TP-E13, „Kein Text doppelt“): the meta line's pieces in the day plan – its head names the day and its timeline the clock
 * time and the range at their place, so the card shows none of them; only „seit Mo“ (an open task of an earlier day in „Heute ohne
 * Uhrzeit“) stays, with its start where it has one. The spoken name keeps everything (metaLabel).
 */
export function dayPlanMetaParts(item: Pick<Item, 'date' | 'timeRangeId' | 'start' | 'end'>, timeRanges: readonly TimeRange[], since?: Weekday, today?: IsoDate): MetaParts | undefined {
  return since === undefined ? undefined : metaParts(item, timeRanges, false, since, false, today);
}

/** The pieces as one text: „Di 14:00–15:30“, „heute · 09:00“, „Do · Abend“, „morgen“, „seit Mo 09:00“. */
export function metaPartsText(p: MetaParts): string {
  if (p.start) return `${p.day}${p.join}${p.start}${p.end ? `–${p.end}` : ''}`;
  return p.range !== undefined ? `${p.day} · ${p.range}` : p.day;
}

/**
 * Meta-Zeile am Kasterl als ein Text: „Di 14:00–15:30“ · „Do · Abend“ · „Di“ · leer; „seit Mo …“ in „Heute“ and „heute“/„morgen“
 * on the board (metaParts).
 */
export function metaLabel(
  item: Pick<Item, 'date' | 'timeRangeId' | 'start' | 'end'>,
  timeRanges: readonly TimeRange[],
  compact = false,
  since?: Weekday,
  spoken = false,
  today?: IsoDate,
): string {
  const parts = metaParts(item, timeRanges, compact, since, spoken, today);
  return parts ? metaPartsText(parts) : '';
}

export function timeLabel(startMin: number, endMin: number): string {
  return `${hhmmOf(startMin)}–${hhmmOf(endMin)}`;
}
