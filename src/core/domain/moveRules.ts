// Verschiebe-Regeln (Plan §5.2, Konzept §3 „Was beim Verschieben passiert“).
// Jede Regel liefert einen Patch (Partial<Item>); schreiben tut der Store.

import { keptDuration } from './duration';
import { addDays, hhmmOf, isoWeekOf, minutesOf, weekRange, weeksBetween } from './isoWeek';
import { MIN_DURATION_MIN } from './validate';
import type { Id, IsoDate, IsoWeek, Item } from './types';

const CLEAR_TIME: Partial<Item> = { timeRangeId: undefined, start: undefined, end: undefined };

/** Verschiebung in eine andere Zelle (Woche × Spalte). Bei Wochenwechsel wandert das Datum um ±7·n Tage mit. */
export function moveToCell(item: Item, week: IsoWeek, columnId: Id, sortKey: string): Partial<Item> {
  const patch: Partial<Item> = { columnId, sortKey };
  if (week !== item.week) {
    Object.assign(patch, shiftWeeks(item, weeksBetween(item.week, week)));
  }
  return patch;
}

/** Nur die Woche wechseln (Handy-Kante): Wochentag, Zeitbereich und Uhrzeit bleiben. */
export function shiftWeeks(item: Item, n: number): Partial<Item> {
  if (n === 0) return {};
  const patch: Partial<Item> = {};
  if (item.date) {
    patch.date = addDays(item.date, 7 * n);
    patch.week = isoWeekOf(patch.date);
  } else {
    const { monday } = weekRange(item.week);
    patch.week = isoWeekOf(addDays(monday, 7 * n));
  }
  return patch;
}

/** Auf einen Tag legen (Stufe ≥ 1): Zeitbereich und Uhrzeit bleiben erhalten, falls gesetzt (Inspector, Monatsansicht). */
export function placeOnDay(item: Item, date: IsoDate): Partial<Item> {
  return { date, week: isoWeekOf(date) };
}

/**
 * Stufe 1 genau: „Ganztägig“-Zeile im Kalender (Plan §6.4, §13) — Tag setzen, Zeitbereich und Uhrzeit leeren. r13-kd7 (KV-10
 * rows 3 to 5): leaving a clock time keeps its duration as the estimate (keptDuration) – here, in placeInTimeRange and in unplace.
 */
export function placeAllDay(item: Item, date: IsoDate): Partial<Item> {
  return { date, week: isoWeekOf(date), ...CLEAR_TIME, ...keptDuration(item) };
}

/** Stufe 2: in einen Zeitbereich legen; Uhrzeit wird geleert (Stufen schließen sich aus), ihre Dauer bleibt (r13-kd7). */
export function placeInTimeRange(item: Item, date: IsoDate, timeRangeId: Id): Partial<Item> {
  return { date, week: isoWeekOf(date), timeRangeId, start: undefined, end: undefined, ...keptDuration(item) };
}

/**
 * r13-kf2 (Anf. 5b): whether a drop on the „Ganztägig“ row keeps the item's time range. In the hour view the items of a range
 * without a clock time stand in that row (calendarOrder sortHourAllDay): moved there to another day, the range stays and only the
 * day changes – dropped back on its own day, nothing changes. Every other item, and every item in the band view („Zeitbereiche“),
 * becomes Stufe 1 there as before (placeAllDay). A range that no longer exists stays too (the item is never stripped of it).
 */
export function keepsRangeOnAllDay(item: Pick<Item, 'timeRangeId' | 'start'>, hourView: boolean): boolean {
  return hourView && !!item.timeRangeId && !item.start;
}

/** r13-kf2 (Anf. 5b): the drop on the „Ganztägig“ row – the range stays (keepsRangeOnAllDay), else Stufe 1 (placeAllDay). */
export function placeOnAllDayRow(item: Item, date: IsoDate, hourView: boolean): Partial<Item> {
  return keepsRangeOnAllDay(item, hourView) && item.timeRangeId ? placeInTimeRange(item, date, item.timeRangeId) : placeAllDay(item, date);
}

/**
 * Stufe 3: exakte Uhrzeit; Zeitbereich wird geleert; Dauer bleibt oder Default. r13-kd7: the callers pass the item's own duration
 * (duration.ts dragDuration: its clock time, else its estimate, else the default); an estimate stays stored beside the clock time
 * and is passed over there (types.ts) – leaving the clock time writes it anew (keptDuration).
 */
export function placeAtTime(item: Item, date: IsoDate, startMin: number, durationMin: number): Partial<Item> {
  const dur = Math.max(MIN_DURATION_MIN, durationMin);
  const start = Math.max(0, Math.min(23 * 60 + 59 - dur, Math.round(startMin)));
  return {
    date,
    week: isoWeekOf(date),
    timeRangeId: undefined,
    start: hhmmOf(start),
    end: hhmmOf(start + dur),
  };
}

/** Extended: unteren Rand ziehen. Mindestdauer 15 min, Ende ≤ 23:59. */
export function resizeEnd(item: Item, endMin: number): Partial<Item> {
  if (!item.start) return {};
  const s = minutesOf(item.start);
  const e = Math.max(s + MIN_DURATION_MIN, Math.min(23 * 60 + 59, Math.round(endMin)));
  return { end: hhmmOf(e) };
}

/** Extended: oberen Rand ziehen. */
export function resizeStart(item: Item, startMin: number): Partial<Item> {
  if (!item.end) return {};
  const e = minutesOf(item.end);
  const s = Math.min(e - MIN_DURATION_MIN, Math.max(0, Math.round(startMin)));
  return { start: hhmmOf(s) };
}

/** Zurück in die Ablage: Tag, Zeitbereich und Uhrzeit leer; Woche und Spalte bleiben, die Dauer einer Uhrzeit auch (r13-kd7). */
export function unplace(item: Item): Partial<Item> {
  return { date: undefined, ...CLEAR_TIME, ...keptDuration(item) };
}

export function toggleDone(item: Item, now: number): Partial<Item> {
  return { doneAt: item.doneAt ? undefined : now };
}

/**
 * Wendet einen Patch an; `undefined` im Patch löscht das Feld — ebenso `null`, denn so kommt eine Löschung aus dem
 * persistierten Undo-Log zurück (JSON kennt kein `undefined`; Item-Felder sind nie legitim `null`).
 */
export function applyPatch(item: Item, patch: Partial<Item>): Item {
  const next: Item = { ...item };
  const target = next as unknown as Record<string, unknown>;
  for (const key of Object.keys(patch) as (keyof Item)[]) {
    const value = patch[key];
    if (value === undefined || value === null) delete target[key];
    else target[key] = value;
  }
  return next;
}

/** Vorher-Zustand für Undo: nur die Felder, die der Patch berührt. */
export function beforeOf(item: Item, patch: Partial<Item>): Partial<Item> {
  const before: Partial<Item> = {};
  const target = before as unknown as Record<string, unknown>;
  for (const key of Object.keys(patch) as (keyof Item)[]) {
    target[key] = item[key];
  }
  return before;
}

/** Stelle im Kalender, an der ein neues Element per Klick entsteht (Design-Runde 10: „ein Klick muss reichen“). */
export type NewItemSpot =
  | { kind: 'allDay'; date: IsoDate }
  | { kind: 'range'; date: IsoDate; timeRangeId: Id }
  | { kind: 'time'; date: IsoDate; /** angeklickte Minute im Tag (0–1439), auch gebrochen */ minute: number }
  /** Per Zug auf freier Fläche aufgezogene Spanne (KAL-06, calendarHit.dragCreateSpan): Von–Bis wie gezogen. */
  | { kind: 'span'; date: IsoDate; startMin: number; endMin: number };

/**
 * Platzierung eines neuen Elements an der angeklickten Stelle: Ganztägig nur Tag, Zeitbereich Tag plus Bereich, Uhrzeit ab dem
 * Rasterschritt unter dem Klick (abgerundet auf `snapMinutes`, wie Google Kalender) mit der Standarddauer. Die Dauer wird
 * auf mindestens 15 min und höchstens bis 23:59 begrenzt; reicht der Tag nicht mehr, rückt der Beginn nach vorn.
 */
export function newItemAt(spot: NewItemSpot, snapMinutes: number, defaultDurationMin: number): Pick<Item, 'date' | 'week'> & Partial<Item> {
  const week = isoWeekOf(spot.date);
  if (spot.kind === 'allDay') return { date: spot.date, week };
  if (spot.kind === 'range') return { date: spot.date, week, timeRangeId: spot.timeRangeId };
  if (spot.kind === 'span') return { date: spot.date, week, ...spanTimes(spot.startMin, spot.endMin) };
  const step = Math.max(1, Math.round(snapMinutes));
  const dur = Math.max(MIN_DURATION_MIN, Math.round(defaultDurationMin));
  const last = 23 * 60 + 59;
  const raw = Math.floor(Math.max(0, spot.minute) / step) * step;
  const start = Math.max(0, Math.min(last - dur, raw));
  return { date: spot.date, week, start: hhmmOf(start), end: hhmmOf(start + dur) };
}

/**
 * Von–Bis einer aufgezogenen Spanne (KAL-06): Reihenfolge egal (nach oben gezogen), ganze Minuten, mindestens 15 min, im Tag
 * 00:00–23:59 – reicht der Tag nicht, rückt der Beginn nach vorn. Stufe 3 (Uhrzeit), nie zusammen mit einem Zeitbereich (validate: RANGE_AND_TIME).
 */
export function spanTimes(aMin: number, bMin: number): Pick<Item, 'start' | 'end'> {
  const last = 23 * 60 + 59;
  const lo = Math.round(Math.min(aMin, bMin));
  const hi = Math.round(Math.max(aMin, bMin));
  const start = Math.max(0, Math.min(last - MIN_DURATION_MIN, lo));
  const end = Math.max(start + MIN_DURATION_MIN, Math.min(last, hi));
  return { start: hhmmOf(start), end: hhmmOf(end) };
}
