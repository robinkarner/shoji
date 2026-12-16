// Kalender-Anbindung (Plan §4.1 „platform/calendar“, §8.4; Konzept §14 Stufen): im Prototyp Stufe 1 (ICS-Export) umgesetzt,
// Systemkalender (Stufe 2, expo-calendar, Dev-Build) und Fremdtermine (Stufe 4, graue Ebene) als Interface mit „nicht verfügbar“.
// Free und Pro dürfen den ICS-Export (Konzept §17: Datenexport nie hinter Pro).
// Weg nach §8.4: buildIcs → platform/files (Web Blob-Download; nativ expo-file-system → expo-sharing als .ics-DATEI mit MIME
// text/calendar und UTI com.apple.ical.ics). Die Endung .ics aus icsFileName ist Pflicht: iOS bestimmt den Typ daraus, und
// Kalender-Apps bieten „Importieren“ nur für Dateien dieses Typs an.

import { buildIcs, type IcsOptions, icsFileName } from '@/core/calendar/ics';
import { APP_NAME } from '@/core/domain/appName';
import { todayLocal } from '@/core/domain/isoWeek';
import type { Column, HHMM, Id, IsoDate, Item, Millis, Recurrence, RecurrenceDay, TimeRange } from '@/core/domain/types';
import { MIME, type SaveOutcome, saveTextFile } from '@/platform/files';

export interface IcsExportInput {
  items: readonly Item[];
  columns: readonly Column[];
  timeRanges: readonly TimeRange[];
  /** r13-w6: recurrence series as real series (RRULE, EXDATE, RECURRENCE-ID); absent = none. */
  recurrences?: readonly Recurrence[];
  recurrenceDays?: readonly RecurrenceDay[];
}

export interface IcsExportOptions {
  /** Zeitpunkt für DTSTAMP; Standard Date.now(). */
  now?: Millis;
  /** Datum im Dateinamen; Standard heute (lokal). */
  today?: IsoDate;
  /** Nur diese Spalte — Name wird Kalendername und Teil des Dateinamens („als Google-Kalender-Kategorie“). */
  columnId?: Id;
  includeDone?: boolean;
  /** Spaltenfarbe als Kalenderfarbe: die UI übergibt die Zuordnung aus tokens.ts (Farbwerte nur dort); ohne sie keine Farbe. */
  colorOf?: IcsOptions['colorOf'];
}

export interface IcsExportResult {
  /**
   * 'empty': nichts mit Tag oder Uhrzeit — es wurde keine Datei erzeugt. 'shared' (nativ) heißt nur „Teilen-Blatt war offen“;
   * ob die Datei im Kalender landete, meldet das System nicht (siehe SaveOutcome) – die Meldung sagt dann „zum Teilen
   * übergeben“, nicht „exportiert“ (IcsExportRow.icsToastText).
   */
  outcome: SaveOutcome | 'empty';
  fileName: string;
  exported: number;
  /** r13-w6: of them series (the toast says „davon n als Serie“). */
  series: number;
  moved: number;
  skippedWeekOnly: number;
  skippedDone: number;
  skippedInvalid: number;
}

/** Bestand (oder eine Spalte) als .ics speichern: Web als Download, nativ als Datei über das Teilen-Blatt (siehe platform/files). */
export async function exportIcs(input: IcsExportInput, options: IcsExportOptions = {}): Promise<IcsExportResult> {
  const column = options.columnId ? input.columns.find((c) => c.id === options.columnId) : undefined;
  const result = buildIcs(input.items, input.columns, input.timeRanges, {
    now: options.now ?? Date.now(),
    calendarName: column ? `${APP_NAME} · ${column.name}` : APP_NAME,
    columnIds: options.columnId ? [options.columnId] : undefined,
    includeDone: options.includeDone,
    colorOf: options.colorOf,
    recurrences: input.recurrences,
    recurrenceDays: input.recurrenceDays,
  });
  const fileName = icsFileName(options.today ?? todayLocal(new Date()), column?.name);
  const { ics, ...counts } = result;
  if (result.exported === 0) return { outcome: 'empty', fileName, ...counts };
  const outcome = await saveTextFile(fileName, ics, MIME.ics);
  return { outcome, fileName, ...counts };
}

/** Termin aus einem fremden Kalender (Stufe 4, schreibgeschützte graue Ebene) — Zeiten als Strings (Regel 5). */
export interface ForeignEvent {
  id: string;
  title: string;
  date: IsoDate;
  start?: HHMM; // fehlt = ganztägig
  end?: HHMM;
  calendarName?: string;
}

export type CalendarAccessMode = 'writeOnly' | 'full';

export interface SystemCalendarPort {
  /** Systemkalender auf diesem Gerät nutzbar (expo-calendar im Dev-Build). */
  available(): boolean;
  /** iOS unterscheidet Write-Only (nur eintragen) und Full Access (auch lesen, für Fremdtermine) — Plan §8.4. */
  requestAccess(mode: CalendarAccessMode): Promise<boolean>;
  foreignEvents(from: IsoDate, to: IsoDate): Promise<ForeignEvent[]>;
}

export interface CalendarBridge {
  exportIcs(input: IcsExportInput, options?: IcsExportOptions): Promise<IcsExportResult>;
  systemCalendar: SystemCalendarPort;
}

/** Prototyp: kein Systemkalender (Stufe 2/4 folgen in V1.1 mit expo-calendar im Dev-Build). */
export const systemCalendar: SystemCalendarPort = {
  available: () => false,
  requestAccess: async () => false,
  foreignEvents: async () => [],
};

export const calendarBridge: CalendarBridge = { exportIcs, systemCalendar };
