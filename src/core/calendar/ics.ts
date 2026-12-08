// ICS-Export Stufe 1 (Plan §8.4, Konzept §14 „Kompatibilität mit Google Kalender“): RFC 5545 ohne Fremdpaket, deterministisch.
// Abbildung der Präzisionsstufen nach Konzept §14:
//   Stufe 3 (Uhrzeit)     → Termin von–bis.
//   Stufe 2 (Zeitbereich) → Termin über den ganzen Bereich, gekennzeichnet: Bereichsname in DESCRIPTION, TRANSP:TRANSPARENT
//                           (der Bereich ist ein Rahmen, keine belegte Zeit).
//   Stufe 1 (Tag)         → ganztägig: DTSTART;VALUE=DATE, DTEND = Folgetag (exklusiv), ebenfalls TRANSPARENT.
//   Stufe 0 (nur Woche)   → nicht exportiert. Konzept §14 legt das fest, und ein Montag als Ersatz erfände eine Genauigkeit,
//                           die das Element nicht hat — in Google stünde die Aufgabe dann fälschlich an einem Tag.
// r13-u6 (U6 requirement 4, U-E10): an appointment (`kind: 'event'`) blocks its time – TRANSP:OPAQUE written out in every precision
// (also a whole day or a time range, which a task leaves TRANSPARENT); tasks as before. VEVENT for both: Google does not import
// VTODO (FT §3).
// CATEGORIES = Spaltenname: In Google wird daraus eine Kategorie, wenn man je Spalte exportiert (`columnIds`) und die Datei als
// eigenen Kalender importiert (Werbetext „als Google-Kalender-Kategorie“).
// Zeiten als „floating local time“ (ohne Z, ohne TZID): Die Daten sind lokale Strings ohne Zone (Regel 5); der importierende
// Kalender legt sie in seine Zone — 14:00 bleibt 14:00, auch über die Sommerzeit-Umstellung. TZID verlangte eine VTIMEZONE-
// Definition und die Gerätezone im Kern. DTSTAMP, CREATED, LAST-MODIFIED sind UTC aus Millisekunden (now ist ein Parameter).
// r13-w6 (W6 requirements 1 and 2): recurrence series are real series – one VEVENT with RRULE per dated section, EXDATE and
// RECURRENCE-ID (icsSeries.ts); their week items are not written one by one. Start lines and RRULE: icsValues.ts.
// r13-g17 (G17-E3, G17-E4): DESCRIPTION is the note an item shows (shownNote, with the series' note); an item's estimated
// duration (`durationMin`) is never written – only a clock time makes a time of day.

import { APP_FILE, APP_NAME } from '../domain/appName';
import { civilFromDays, isIsoDate } from '../domain/isoWeek';
import { isEvent } from '../domain/itemKind';
import { precisionOf } from '../domain/placement';
import { seriesNoteOf, shownNote } from '../domain/shortNote';
import type { Column, Id, IsoDate, Item, Millis, Recurrence, RecurrenceDay, TimeRange } from '../domain/types';
import { type IcsMovedAs, icsSeries, type SeriesEvent } from './icsSeries';
import { type EventTimes, placeTimes } from './icsValues';

// r13-sn1: the product identifier names the app (Shoji); the UID domain stays „boardy“ (ICS_UID_DOMAIN) – calendar apps would
// double every event of a new export otherwise.
const ICS_PRODID = `-//${APP_NAME}//${APP_NAME}//DE`;
/** The domain of every UID (`<id>@boardy`), kept since the first export (DMG-12, r13-sn1). */
export const ICS_UID_DOMAIN = 'boardy';
const CRLF = '\r\n';
const MAX_OCTETS = 75;
const DAY_MS = 86_400_000;

export interface IcsOptions {
  /** Erzeugungszeitpunkt (ms seit Epoche) für DTSTAMP — Parameter, damit die Ausgabe deterministisch bleibt. */
  now: Millis;
  /** X-WR-CALNAME: Name, unter dem Google/Apple den importierten Kalender anlegen. */
  calendarName?: string;
  /** Nur diese Spalten (z. B. eine Datei je Spalte); fehlt = alle. */
  columnIds?: readonly Id[];
  /** Erledigte mitnehmen (Standard: ja). */
  includeDone?: boolean;
  /**
   * Spaltenfarbe als RFC-7986-COLOR (CSS-Farbname, Konzept §14 „Spaltenfarbe … als Kalenderfarbe“). Farbwerte gehören nach
   * tokens.ts, nicht in den Kern: Die Zuordnung colorKey → CSS-Name folgt dort und wird beim Aufruf übergeben; ohne sie
   * entsteht keine COLOR-Zeile.
   */
  colorOf?: (column: Column) => string | undefined;
  /** Domain-Teil der UID (Standard „boardy“). */
  uidDomain?: string;
  /** r13-w6: the sections of the recurrence series (one VEVENT with RRULE each) and their day entries (EXDATE, RECURRENCE-ID). */
  recurrences?: readonly Recurrence[];
  recurrenceDays?: readonly RecurrenceDay[];
  /** r13-w6: a moved occurrence as RECURRENCE-ID (default) or, as the fallback of W6, as EXDATE plus a single VEVENT. */
  movedAs?: IcsMovedAs;
}

interface IcsResult {
  ics: string;
  /** Calendar entries: single events plus series (a series with its moved occurrences counts once). */
  exported: number;
  /** r13-w6: of them series (one VEVENT with RRULE each). */
  series: number;
  /** r13-w6: moved occurrences of series (a VEVENT of their own). */
  moved: number;
  skippedWeekOnly: number; // Stufe 0
  skippedDone: number;
  skippedInvalid: number; // Datum/Uhrzeit/Zeitbereich nicht auswertbar
}

function pad(n: number, width = 2): string {
  const s = String(n);
  return s.length >= width ? s : '0'.repeat(width - s.length) + s;
}

/** TEXT-Escaping nach RFC 5545 §3.3.11: \ ; , und Zeilenumbrüche; übrige Steuerzeichen (außer Tab) entfallen. */
export function escapeIcsText(text: string): string {
  const escaped = text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
  let out = '';
  for (const ch of escaped) {
    const c = ch.charCodeAt(0);
    if ((c < 0x20 && c !== 0x09) || c === 0x7f) continue;
    out += ch;
  }
  return out;
}

function utf8Octets(ch: string): number {
  const cp = ch.codePointAt(0) ?? 0;
  return cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
}

/**
 * Zeilenfaltung nach RFC 5545 §3.1: höchstens 75 Oktette je Zeile (UTF-8, ohne CRLF); Folgezeilen beginnen mit einem
 * Leerzeichen, das mitzählt. Getrennt wird nur zwischen Codepunkten — ein Umlaut oder Emoji wird nie zerrissen.
 */
export function foldIcsLine(line: string): string {
  const parts: string[] = [];
  let current = '';
  let octets = 0;
  let limit = MAX_OCTETS;
  for (const ch of line) {
    const n = utf8Octets(ch);
    if (octets + n > limit) {
      parts.push(current);
      current = '';
      octets = 0;
      limit = MAX_OCTETS - 1;
    }
    current += ch;
    octets += n;
  }
  parts.push(current);
  return parts.join(`${CRLF} `);
}

/** UTC-Zeitstempel aus Millisekunden: 20261009T120000Z — ohne Date, über die Tageszahl-Arithmetik des Kerns. */
export function icsUtcStamp(ms: Millis): string {
  const days = Math.floor(ms / DAY_MS);
  const rest = Math.floor((ms - days * DAY_MS) / 1000);
  const { y, m, d } = civilFromDays(days);
  return `${pad(y, 4)}${pad(m)}${pad(d)}T${pad(Math.floor(rest / 3600))}${pad(Math.floor(rest / 60) % 60)}${pad(rest % 60)}Z`;
}

/** Dateiname ohne Umlaute und Sonderzeichen: „<APP_FILE>-medizin-2026-10-09.ics“. */
export function icsFileName(date: IsoDate, label?: string): string {
  const slug = (label ?? '')
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return slug ? `${APP_FILE}-${slug}-${date}.ics` : `${APP_FILE}-${date}.ics`;
}

function timesOf(item: Item, ranges: ReadonlyMap<Id, TimeRange>): EventTimes | 'weekOnly' | 'invalid' {
  const precision = precisionOf(item);
  if (precision === 0) return 'weekOnly';
  const date = item.date!;
  if (!isIsoDate(date)) return 'invalid';
  if (precision === 3) return placeTimes(date, { kind: 'time', start: item.start!, end: item.end! }, ranges);
  if (precision === 2) return placeTimes(date, { kind: 'range', timeRangeId: item.timeRangeId! }, ranges);
  return placeTimes(date, { kind: 'allDay' }, ranges);
}

/** What a VEVENT says besides its times (a single item, a series' master or a moved occurrence). */
interface EventContent {
  uid: Id;
  timeLines: string[];
  times: Pick<EventTimes, 'rangeLabel' | 'transparent'>;
  title: string;
  note?: string;
  column: Column;
  event: boolean;
  createdAt: Millis;
  updatedAt: Millis;
}

function eventLines(e: EventContent, stamp: string, domain: string, colorOf: IcsOptions['colorOf']): string[] {
  const description = [e.times.rangeLabel, e.note?.trim() || undefined].filter((s): s is string => !!s).join('\n\n');
  const color = colorOf?.(e.column);
  return [
    'BEGIN:VEVENT',
    `UID:${escapeIcsText(`${e.uid}@${domain}`)}`,
    `DTSTAMP:${stamp}`,
    ...e.timeLines,
    `SUMMARY:${escapeIcsText(e.title)}`,
    ...(description ? [`DESCRIPTION:${escapeIcsText(description)}`] : []),
    `CATEGORIES:${escapeIcsText(e.column.name)}`,
    // an appointment is busy time (r13-u6); a task's range or day is a frame, its clock time busy by default (no line, as before)
    ...(e.event ? ['TRANSP:OPAQUE'] : e.times.transparent ? ['TRANSP:TRANSPARENT'] : []),
    ...(color ? [`COLOR:${escapeIcsText(color)}`] : []),
    `CREATED:${icsUtcStamp(e.createdAt)}`,
    `LAST-MODIFIED:${icsUtcStamp(e.updatedAt)}`,
    'END:VEVENT',
  ];
}

/**
 * VCALENDAR mit einem VEVENT je platziertem Element (Stufe 1–3) und je Abschnitt einer Wiederholung mit Datum (r13-w6: RRULE,
 * EXDATE, RECURRENCE-ID); CRLF, gefaltet, UTF-8-fähig.
 */
export function buildIcs(items: readonly Item[], columns: readonly Column[], timeRanges: readonly TimeRange[], options: IcsOptions): IcsResult {
  const columnById = new Map(columns.map((c) => [c.id, c] as const));
  const rangeById = new Map(timeRanges.map((t) => [t.id, t] as const));
  const sectionById = new Map((options.recurrences ?? []).map((r) => [r.id, r] as const));
  const allowed = options.columnIds ? new Set(options.columnIds) : undefined;
  const domain = options.uidDomain ?? ICS_UID_DOMAIN;
  const stamp = icsUtcStamp(options.now);
  const result: IcsResult = { ics: '', exported: 0, series: 0, moved: 0, skippedWeekOnly: 0, skippedDone: 0, skippedInvalid: 0 };
  const series = icsSeries(
    { sections: options.recurrences ?? [], days: options.recurrenceDays ?? [], items, ranges: rangeById },
    { includeDone: options.includeDone !== false, movedAs: options.movedAs ?? 'override', columnIds: allowed },
  );

  // the item a series was made from has the series id as its id – the UID of the first section; written on its own (its week led
  // by a whole-week section) it takes the id of its week instead, so no UID stands for two things
  const seriesUids = new Set(series.groups.flatMap((g) => g.events.map((e) => e.uid)));
  const events: { key: string; lines: string[] }[] = [];
  for (const item of items) {
    if (series.covered.has(item.id)) continue; // a week item of a series: its occurrence is in the series' RRULE
    if (allowed && !allowed.has(item.columnId)) continue;
    const times = timesOf(item, rangeById);
    if (times === 'weekOnly') {
      result.skippedWeekOnly++;
      continue;
    }
    const column = columnById.get(item.columnId);
    if (times === 'invalid' || !column) {
      result.skippedInvalid++;
      continue;
    }
    if (item.doneAt !== undefined && options.includeDone === false) {
      result.skippedDone++;
      continue;
    }
    const uid = seriesUids.has(item.id) ? `${item.id}~${item.week}` : item.id;
    // r13-g17 (G17-E3): a week item written on its own shows the series' note where it has none of its own (shownNote)
    const note = shownNote(item, seriesNoteOf(sectionById, item.recurrenceId)) || undefined;
    const content: EventContent = { uid, timeLines: times.start, times, title: item.title, note, column, event: isEvent(item), createdAt: item.createdAt, updatedAt: item.updatedAt };
    events.push({ key: `${times.sortKey}\u0000${item.title}\u0000${item.id}`, lines: eventLines(content, stamp, domain, options.colorOf) });
  }
  // an occurrence in an exported column whose series' column is not exported (R13-W6-B1): a single VEVENT like an item
  for (const one of series.singles) {
    const column = columnById.get(one.columnId);
    if (!column) {
      result.skippedInvalid++;
      continue;
    }
    events.push({ key: `${one.sortKey}\u0000${one.title}\u0000${one.uid}`, lines: eventLines({ ...one, column }, stamp, domain, options.colorOf) });
  }
  const singles = events.length;

  result.skippedInvalid += series.skippedInvalid;
  // the column filter is icsSeries' (an occurrence goes with its own column)
  for (const group of series.groups) {
    const column = columnById.get(group.columnId);
    if (!column) {
      result.skippedInvalid++;
      continue;
    }
    // master first, then its moved occurrences (each with the column it lies in now, else the series')
    const lines = group.events.flatMap((e: SeriesEvent) => eventLines({ ...e, column: columnById.get(e.columnId) ?? column }, stamp, domain, options.colorOf));
    const master = group.events[0];
    events.push({ key: `${group.sortKey}\u0000${master.title}\u0000${master.uid}`, lines });
    result.series++;
    result.moved += group.moved;
    result.skippedDone += group.skippedDone;
    result.skippedWeekOnly += group.skippedWeekOnly;
    result.skippedInvalid += group.skippedInvalid;
  }
  events.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  result.exported = singles + result.series;

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${ICS_PRODID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...(options.calendarName ? [`X-WR-CALNAME:${escapeIcsText(options.calendarName)}`] : []),
    ...events.flatMap((e) => e.lines),
    'END:VCALENDAR',
  ];
  result.ics = lines.map(foldIcsLine).join(CRLF) + CRLF;
  return result;
}
