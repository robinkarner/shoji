// The head of the day plan and which day it shows (r14-tp2, Auftrag runde14-1.1-tagesplan Paket TP2, TP-E9 and TP-E12; N291
// N292). Taken from the prototype's DayHeader and DayBody (Zweig varianten/tagesplan,
// 5399ce25, DayPlanA2.tsx) and corrected: the address ?tag= must name a real date (the prototype took „2026-02-31“), the session's
// day follows today over midnight only while today was shown, the words come from the app's one date source (isoWeek), the
// progress line says „Nichts geplant“ on an empty day instead of. Pure TypeScript, deterministic.

import { civilFromDays, dateToDays, isIsoDate, isoWeekOf, MONTHS_LONG, weekdayLabel, weekLabel, dayLongLabel } from '../domain/isoWeek';
import type { IsoDate } from '../domain/types';
import type { DayParts, DayProgress } from './dayParts';
import { progressTime } from './dayText';

// ── Which day (TP-E9) ──

/**
 * The day an address names (`?tag=JJJJ-MM-TT`): a real date only – anything else counts as nothing (TP-E9 „ungültige Werte zählen
 * nicht“). Expo Router may hand a list for a repeated parameter: its first value counts.
 */
export function dayFromAddress(raw: unknown): IsoDate | undefined {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' && isIsoDate(value) ? value : undefined;
}

/**
 * What the session keeps when `day` is chosen: null while it is today – then the day plan follows today over midnight (TP-E9 „Um
 * Mitternacht geht er mit, wenn heute gezeigt war“) – else the day itself, which stays when today moves on.
 */
export function chosenDay(day: IsoDate, today: IsoDate): IsoDate | null {
  return day === today ? null : day;
}

/** The day shown: the session's choice, else today. */
export function shownDay(chosen: IsoDate | null, today: IsoDate): IsoDate {
  return chosen ?? today;
}

// ── The head (TP-E12) ──

/** Today, a day still to come or one gone by. */
export type DayTense = 'today' | 'planned' | 'past';

export function dayTense(day: IsoDate, today: IsoDate): DayTense {
  return day === today ? 'today' : day > today ? 'planned' : 'past';
}

/** The eyebrow's first word (drawn in capitals): „Heute“, „Geplant“, „Vergangen“. */
export const TENSE_WORD: Readonly<Record<DayTense, string>> = { today: 'Heute', planned: 'Geplant', past: 'Vergangen' };

/** The eyebrow in two parts – the word (on today in the accent) and „ · KW 49“ (quiet). */
export function dayEyebrow(day: IsoDate, today: IsoDate): { word: string; week: string } {
  return { word: TENSE_WORD[dayTense(day, today)], week: ` · ${weekLabel(isoWeekOf(day))}` };
}

/** The day's title: „Mittwoch, 2. Dezember“; `short` (the phone) „Mi, 2. Dezember“. */
export function dayHeadTitle(day: IsoDate, short: boolean): string {
  if (!short) return dayLongLabel(day);
  const { d, m } = civilFromDays(dateToDays(day));
  return `${weekdayLabel(day)}, ${d}. ${MONTHS_LONG[m - 1]}`;
}

/**
 * The progress line: „0 von 4“ (strong) and „ Aufgaben erledigt · 3 h 05 geplant“; a day with appointments only „Keine Aufgaben“,
 * an empty day „Nichts geplant“. Nachbesserung r14-tp3 (R14-TP3-G5, B3; G8 „eine Aussage je Sache“): the line counts tasks and
 * routine days only (TP-E5) and says so – the ranges below count the appointments too (rangeLoads, the calendar's numbers), and
 * „Nichts geplant“ never stands over planned appointments.
 */
export function progressLine(p: DayProgress): { count: string; rest: string } {
  if (p.total === 0) return { count: '', rest: (p.events ?? 0) > 0 ? 'Keine Aufgaben' : 'Nichts geplant' };
  const time = progressTime(p);
  const what = ` ${p.total === 1 ? 'Aufgabe' : 'Aufgaben'} erledigt`;
  return { count: `${p.done} von ${p.total}`, rest: time ? `${what} · ${time}` : what };
}

/** The share of the 4-px stroke: done of all tasks and routine days (0 on an empty day). */
export function progressShare(p: Pick<DayProgress, 'done' | 'total'>): number {
  return p.total > 0 ? Math.min(1, p.done / p.total) : 0;
}

/** TP-E11: the done ones of the shown day – what „Erledigte anzeigen“ takes out of its lists (tasks and routine days). */
export function doneCountOf(parts: Pick<DayParts, 'counted'>): number {
  let n = 0;
  for (const e of parts.counted) if (e.done) n += 1;
  return n;
}

/**
 * Below this width of the day (beside the details: 820 − 384 = 436, 768 − 384 = 384) the head takes the phone's form of row 1 – the
 * short title in the smaller size and ‹ › with the bare symbol of „Heute“ – and the page its narrow padding, so the longest date
 * („Do, 30. September“) stays whole; the strip keeps its numbers.
 */
export const HEAD_TIGHT_BELOW = 600;

/** The head's form: the phone, or a day narrower than HEAD_TIGHT_BELOW (beside the details at the iPad upright). */
export function headTight(bodyWidth: number, phone: boolean): boolean {
  return phone || bodyWidth < HEAD_TIGHT_BELOW;
}

// ── The week strip (TP-E12) ──

/** The points per day: five; on the phone three (TP-E12) – and where a day's cell is too narrow for five (the day beside the details). */
export const STRIP_DOTS_WIDE = 5;
export const STRIP_DOTS_PHONE = 3;
/** A point and the gap between two, px (the calendar's today dot is 6 px). */
export const STRIP_DOT = 6;
export const STRIP_DOT_GAP = 4;
/** Between two days of the strip, px. */
export const STRIP_GAP = 4;
/** Room a day's cell keeps beside its points (its frame and some air), px. */
const STRIP_CELL_AIR = 12;

/** How many points a day of the strip shows in a strip `width` px wide (`phone`: always three). */
export function stripDotsMax(width: number, phone: boolean): number {
  if (phone) return STRIP_DOTS_PHONE;
  const cell = (width - 6 * STRIP_GAP) / 7;
  const five = STRIP_DOTS_WIDE * STRIP_DOT + (STRIP_DOTS_WIDE - 1) * STRIP_DOT_GAP + STRIP_CELL_AIR;
  return cell >= five ? STRIP_DOTS_WIDE : STRIP_DOTS_PHONE;
}

/** Between the parts of a row of the head, px. */
export const HEAD_GAP = 12;
/** Across, a day of the strip needs at least this (its weekday and number, „Sa 5“, in its frame), px. */
export const STRIP_DAY_MIN_ACROSS = 40;

/**
 * The phone held across (TP-E12 „Zeile 1 und 2 in einer Reihe“): title, strip and ‹ › in one row – only where the strip keeps seven
 * days of at least 40 px beside the title's box (its text whole) and the nav; else the two rows as upright (the iPhone SE across).
 */
export function acrossFits(contentWidth: number, titleBox: number, navWidth: number): boolean {
  return contentWidth - titleBox - navWidth - 2 * HEAD_GAP >= 7 * STRIP_DAY_MIN_ACROSS + 6 * STRIP_GAP;
}

/** A day of the strip as read out: „Mittwoch, 2. Dezember“, on today „…, heute“. */
export function stripDayName(day: IsoDate, today: IsoDate): string {
  return day === today ? `${dayLongLabel(day)}, heute` : dayLongLabel(day);
}
