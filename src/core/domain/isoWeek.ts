// ISO-Wochen und Kalenderstrings — Tageszahl-Arithmetik, nie `new Date(y, m, d)` + setHours
// (Sommerzeit darf keinen Tag verschieben). Plan §5.3, Konzept §9.

import type { HHMM, IsoDate, IsoWeek } from './types';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const WEEK_RE = /^(\d{4})-W(\d{2})$/;
const HHMM_RE = /^(\d{2}):(\d{2})$/;

/**
 * Tage seit 1970-01-01 (proleptischer Gregorianischer Kalender), nach Howard Hinnant. Hinnants `(y - 399) / 400`
 * gleicht die abschneidende C-Division aus; Math.floor rundet schon nach unten, eine zweite Korrektur verschöbe die Ära.
 */
export function daysFromCivil(y: number, m: number, d: number): number {
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export function civilFromDays(z: number): { y: number; m: number; d: number } {
  z += 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  return { y: y + (m <= 2 ? 1 : 0), m, d };
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * Jahr vierstellig (`0999`). Jahre außerhalb 0000–9999 haben kein `YYYY`: sie erscheinen mit Vorzeichen bzw. fünf
 * Ziffern (`-0001`, `10000`), die isIsoDate/isIsoWeek ablehnen — ein Fehlercode statt einer Ausnahme.
 */
function yearStr(y: number): string {
  return y < 0 ? `-${String(-y).padStart(4, '0')}` : String(y).padStart(4, '0');
}

export function isIsoDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const back = civilFromDays(daysFromCivil(y, mo, d));
  return back.y === y && back.m === mo && back.d === d;
}

export function isIsoWeek(s: string): boolean {
  const m = WEEK_RE.exec(s);
  if (!m) return false;
  const w = Number(m[2]);
  return w >= 1 && w <= isoWeeksInYear(Number(m[1]));
}

export function isHHMM(s: string): boolean {
  const m = HHMM_RE.exec(s);
  if (!m) return false;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  return h >= 0 && h <= 23 && mi >= 0 && mi <= 59;
}

export function dateToDays(date: IsoDate): number {
  const m = DATE_RE.exec(date);
  if (!m) throw new Error(`Ungültiges Datum: ${date}`);
  return daysFromCivil(Number(m[1]), Number(m[2]), Number(m[3]));
}

export function daysToDate(days: number): IsoDate {
  const { y, m, d } = civilFromDays(days);
  return `${yearStr(y)}-${pad2(m)}-${pad2(d)}`;
}

/** ISO-Wochentag 1 = Montag … 7 = Sonntag. 1970-01-01 war ein Donnerstag. */
export function isoWeekday(date: IsoDate): number {
  const days = dateToDays(date);
  return ((((days + 3) % 7) + 7) % 7) + 1;
}

export function addDays(date: IsoDate, n: number): IsoDate {
  return daysToDate(dateToDays(date) + n);
}

function thursdayOfWeekDays(days: number): number {
  const weekday = ((((days + 3) % 7) + 7) % 7) + 1;
  return days - (weekday - 1) + 3;
}

/** ISO-Jahr und -Woche einer Tageszahl: Kalenderjahr des Donnerstags derselben Woche und dessen Wochennummer. */
function isoWeekOfDays(days: number): { year: number; week: number } {
  const thu = thursdayOfWeekDays(days);
  const { y } = civilFromDays(thu);
  return { year: y, week: Math.floor((thu - daysFromCivil(y, 1, 1)) / 7) + 1 };
}

export function isoWeekOf(date: IsoDate): IsoWeek {
  const { year, week } = isoWeekOfDays(dateToDays(date));
  return `${yearStr(year)}-W${pad2(week)}`;
}

export function weekParts(week: IsoWeek): { year: number; week: number } {
  const m = WEEK_RE.exec(week);
  if (!m) throw new Error(`Ungültige Woche: ${week}`);
  return { year: Number(m[1]), week: Number(m[2]) };
}

/** Montag der ISO-Woche als Tageszahl. */
function mondayDaysOfWeek(week: IsoWeek): number {
  const { year, week: w } = weekParts(week);
  const jan4 = daysFromCivil(year, 1, 4);
  const mondayW1 = jan4 - (((((jan4 + 3) % 7) + 7) % 7) + 1 - 1);
  return mondayW1 + (w - 1) * 7;
}

export function weekRange(week: IsoWeek): { monday: IsoDate; sunday: IsoDate } {
  const mon = mondayDaysOfWeek(week);
  return { monday: daysToDate(mon), sunday: daysToDate(mon + 6) };
}

export function weekDays(week: IsoWeek): IsoDate[] {
  const mon = mondayDaysOfWeek(week);
  const out: IsoDate[] = [];
  for (let i = 0; i < 7; i++) out.push(daysToDate(mon + i));
  return out;
}

export function addWeeks(week: IsoWeek, n: number): IsoWeek {
  return isoWeekOf(daysToDate(mondayDaysOfWeek(week) + n * 7));
}

export function weeksBetween(a: IsoWeek, b: IsoWeek): number {
  return Math.round((mondayDaysOfWeek(b) - mondayDaysOfWeek(a)) / 7);
}

export function compareWeeks(a: IsoWeek, b: IsoWeek): number {
  return mondayDaysOfWeek(a) - mondayDaysOfWeek(b);
}

/** Der 28. Dezember liegt immer in der letzten ISO-Woche seines Jahres — rein über Tageszahlen, ohne Datums-String. */
export function isoWeeksInYear(year: number): 52 | 53 {
  return isoWeekOfDays(daysFromCivil(year, 12, 28)).week === 53 ? 53 : 52;
}

/** Datum des Zeitpunkts in der lokalen Zeitzone des Geräts. Die Uhr liest der Aufrufer (Kern bleibt deterministisch). */
export function todayLocal(now: Date): IsoDate {
  return `${yearStr(now.getFullYear())}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

/** Minuten seit Mitternacht des Zeitpunkts, lokale Zeitzone; die Uhr liest der Aufrufer. */
export function nowMinutesLocal(now: Date): number {
  return now.getHours() * 60 + now.getMinutes();
}

export const MONTHS_SHORT = ['Jän', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
export const MONTHS_LONG = [
  'Jänner',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
];
export const WEEKDAYS_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const WEEKDAYS_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

export function weekLabel(week: IsoWeek): string {
  return `KW ${weekParts(week).week}`;
}

export function weekdayLabel(date: IsoDate): string {
  return WEEKDAYS_SHORT[isoWeekday(date) - 1];
}

export function dayLabel(date: IsoDate): string {
  const { d, m } = civilFromDays(dateToDays(date));
  return `${d}. ${MONTHS_SHORT[m - 1]}`;
}

/** The pieces of a day for a two-line field (r12c/p18): weekday over number. */
export interface DayParts {
  /** „Mo“ … „So“. */
  weekdayShort: string;
  /** Day of the month, 1–31. */
  day: number;
  /** Month, 1–12. */
  month: number;
  /** „Jän“ … „Dez“. */
  monthShort: string;
  /** The first of a month: the number line then carries the month as well (`dayNumberLabel`: „1.11.“). */
  monthChanged: boolean;
}

/** Weekday, day, month of `date` for a two-line day field (N025). */
export function dayParts(date: IsoDate): DayParts {
  const { d, m } = civilFromDays(dateToDays(date));
  return { weekdayShort: weekdayLabel(date), day: d, month: m, monthShort: MONTHS_SHORT[m - 1], monthChanged: d === 1 };
}

/** The number line of a day field: „5“, on the first of a month „1.11.“ (the week changes its month there). */
export function dayNumberLabel(parts: Pick<DayParts, 'day' | 'month' | 'monthChanged'>): string {
  return parts.monthChanged ? `${parts.day}.${parts.month}.` : String(parts.day);
}

/** Spoken name of a day: „Montag, 5. Oktober“ (aria-label of a day field). */
export function dayLongLabel(date: IsoDate): string {
  const { d, m } = civilFromDays(dateToDays(date));
  return `${WEEKDAYS_LONG[isoWeekday(date) - 1]}, ${d}. ${MONTHS_LONG[m - 1]}`;
}

/**
 * The no-break space of the week ranges (r14-gf15, Systemanalyse K19, F-10, Überläufe 1): a day and its month, a month and its
 * year, and the date before the dash never part – „1.“ never stands at a line's end with „Nov“ on the next, a line never begins
 * with the dash.
 */
export const NBSP = ' ';

/** One form (stage) of a week's date range (weekRangeForms). */
export interface WeekRangeForm {
  text: string;
  /**
   * The form may stand on two lines: its only break is after the dash, and the date before the dash is whole (it names its month),
   * so the lines read „30. Nov –“ / „6. Dez“ or „16.11.–“ / „22.11.“ – never a bare „16.–“ (core/layout/kwLabel).
   */
  stacks: boolean;
}

/**
 * r14-gl5 (Auftrag runde14-1.1-grundlagen Paket GL5 requirement 8, GPV6): does `week` lie outside the ISO year of `today`'s week
 * (past or future)? Then the board's KW cell names its year (core/layout/kwLabel kwRangeLabel) and so does the calendar head's
 * short form („Okt 2025“).
 */
export function yearOutside(week: IsoWeek, today: IsoWeek): boolean {
  return weekParts(week).year !== weekParts(today).year;
}

/**
 * The stages of a week's date range, the preferred first (r14-gf15 requirement 1; N222, Systemanalyse
 * K19): names „30. Nov – 6. Dez“, numbers „30.11.–6.12.“; inside one month „5.–11. Okt“, „5.10.–11.10.“ (two whole dates for two
 * lines), „5.–11.10.“; the year only across the turn of a year – „28. Dez 2026 – 3. Jän 2027“, „28. Dez – 3. Jän 2027“ (the year
 * once, at the end), „28.12.–3.1.27“ and, before anything is cut, „28.12.–3.1.“. Every space inside a date and before the dash is
 * NBSP; the one break of a form with names is the space after its dash, of a form with numbers the dash itself. A display takes
 * the first form that fits (weekRangeText; the KW cell kwRangeLabel, the stepper weekStepText).
 */
export function weekRangeForms(week: IsoWeek): readonly WeekRangeForm[] {
  const { monday, sunday } = weekRange(week);
  const a = civilFromDays(dateToDays(monday));
  const b = civilFromDays(dateToDays(sunday));
  const named = (c: { d: number; m: number }) => `${c.d}.${NBSP}${MONTHS_SHORT[c.m - 1]}`;
  const num = (c: { d: number; m: number }) => `${c.d}.${c.m}.`;
  if (a.y !== b.y) {
    return [
      { text: `${named(a)}${NBSP}${a.y}${NBSP}– ${named(b)}${NBSP}${b.y}`, stacks: true },
      { text: `${named(a)}${NBSP}– ${named(b)}${NBSP}${b.y}`, stacks: true },
      { text: `${num(a)}–${num(b)}${String(b.y).slice(-2)}`, stacks: true },
      { text: `${num(a)}–${num(b)}`, stacks: true },
    ];
  }
  if (a.m !== b.m) {
    return [
      { text: `${named(a)}${NBSP}– ${named(b)}`, stacks: true },
      { text: `${num(a)}–${num(b)}`, stacks: true },
    ];
  }
  return [
    { text: `${a.d}.–${named(b)}`, stacks: false },
    { text: `${num(a)}–${num(b)}`, stacks: true },
    { text: `${a.d}.–${num(b)}`, stacks: false },
  ];
}

/** The first stage of `week`'s range that `fits` (weekRangeForms), else the last one – never a date cut with „…“. */
export function weekRangeText(week: IsoWeek, fits: (text: string) => boolean): string {
  const forms = weekRangeForms(week);
  return (forms.find((f) => fits(f.text)) ?? forms[forms.length - 1]).text;
}

/** A stage that names its months („5.–11. Okt“, „28. Dez – 3. Jän 2027“). */
const NAMES_MONTH = /\p{L}/u;

/**
 * One form for every week of a title at one width (Sammelrunde Los 1.0.1, R14-GF15-G2: the phone's week title changed its form
 * while paging – „23.–29. Nov“, „30.11.–6.12.“, „7.–13. Dez“): an ordinary week takes the stages with names where `names`, else
 * the stages with numbers only – the first of them that fits, else the last. The turn of a year keeps its year (R14-GF15-B3, G2:
 * „Am Jahreswechsel wird das Jahr nie gestrichen“): the first stage with a year that fits, else the shortest with a year.
 */
export function weekRangeOneForm(week: IsoWeek, fits: (text: string) => boolean, names: boolean): string {
  const forms = weekRangeForms(week);
  const { monday, sunday } = weekRange(week);
  if (monday.slice(0, 4) !== sunday.slice(0, 4)) {
    const withYear = forms.filter((f) => /\d{2}$/.test(f.text));
    return (withYear.find((f) => fits(f.text)) ?? withYear[withYear.length - 1]).text;
  }
  const family = forms.filter((f) => NAMES_MONTH.test(f.text) === names);
  return (family.find((f) => fits(f.text)) ?? family[family.length - 1] ?? forms[forms.length - 1]).text;
}

const widestNamedCache = new WeakMap<(text: string) => number, number>();

/**
 * The widest stage with names an ordinary week (no turn of a year) shows first, by `width`, over the weeks 2020–2027 – whether a
 * title of one width can write every week with names (weekRangeOneForm). Computed once per width function.
 */
export function widestNamedStage(width: (text: string) => number): number {
  const known = widestNamedCache.get(width);
  if (known !== undefined) return known;
  let widest = 0;
  for (let week: IsoWeek = '2020-W01'; compareWeeks(week, '2027-W52') <= 0; week = addWeeks(week, 1)) {
    const { monday, sunday } = weekRange(week);
    if (monday.slice(0, 4) !== sunday.slice(0, 4)) continue;
    widest = Math.max(widest, width(weekRangeForms(week)[0].text));
  }
  widestNamedCache.set(width, widest);
  return widest;
}

/** The first stage of the range (weekRangeForms): „5.–11. Okt“ · „28. Sep – 4. Okt“ · „28. Dez 2026 – 3. Jän 2027“ (with NBSP). */
export function dateRangeLabel(week: IsoWeek): string {
  return weekRangeForms(week)[0].text;
}

/**
 * The week stepper's line in at most `maxChars` characters (r14-gf8 Nachbesserung, R14-GF8-G4: one line at a fixed height, never
 * cut inside a date; r14-gf15: the stages of weekRangeForms): „KW 53 · “ and the first stage that fits – „KW 53 · 28. Dez 2026 –
 * 3. Jän 2027“, „KW 53 · 28. Dez – 3. Jän 2027“, „KW 53 · 28.12.–3.1.27“, „KW 53 · 28.12.–3.1.“ (also „KW 49 · 30.11.–6.12.“,
 * „KW 41 · 5.–11.10.“) –, else „KW 53“ alone. Characters, not pixels: the stepper writes in the mono font, every character
 * equally wide (the caller divides its width by the advance).
 */
export function weekStepText(week: IsoWeek, maxChars: number): string {
  const kw = weekLabel(week);
  for (const f of weekRangeForms(week)) {
    const line = `${kw} · ${f.text}`;
    if (Array.from(line).length <= maxChars) return line;
  }
  return kw;
}

/**
 * „KW 41 · Okt 2026“ — Monat und Jahr des Donnerstags. Das ISO-Jahr ist per Definition das Kalenderjahr des
 * Donnerstags, darum trägt die Beschriftung bei KW 1/53 automatisch das ISO-Jahr („KW 53 · Dez 2026“ für
 * 28. Dez 2026 – 3. Jän 2027); eine zusätzliche Jahresnotiz hätte nie eine Bedingung erfüllt.
 */
export function weekHeaderLabel(week: IsoWeek): string {
  const thu = thursdayOfWeekDays(mondayDaysOfWeek(week));
  const { y, m } = civilFromDays(thu);
  const { week: w } = weekParts(week);
  return `KW ${w} · ${MONTHS_LONG[m - 1]} ${y}`;
}

export function minutesOf(hhmm: HHMM): number {
  const m = HHMM_RE.exec(hhmm);
  if (!m) throw new Error(`Ungültige Uhrzeit: ${hhmm}`);
  return Number(m[1]) * 60 + Number(m[2]);
}

export function hhmmOf(minutes: number): HHMM {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(minutes)));
  return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`;
}

/** Rastet Minuten auf das Raster (nächster Schritt). */
export function snap(minutes: number, step: number): number {
  return Math.round(minutes / step) * step;
}
