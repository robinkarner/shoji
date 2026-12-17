// What a new item of the calendar starts as (r13-kd4, Auftrag runde13-los-m Paket KD4; Durchsicht KV-01, KV-02, KV-15, CAL-20;
// N098
//). One pure rule for every way in – a click or a drawn span on the calendar, „+ Aufgabe“ and „+ Termin“ in its head,
// the touch pair, the keys N and Umschalt+N, „+ Aufgabe“ of a tray group:
// - Kind by place (KD-E5 A, KV-15): with a clock time (a click into the hour grid, a drawn span, „+ Termin“) an appointment; in a
//   time range, in „Ganztägig“ and in the tray a task. The card shows it before the first character and switches it (KD3).
// - Column (KD4-E2, KV-01): a fixed one (a tray group's „+ Aufgabe“, the chip of a chosen place), else the column chosen last
//   where one sees it (the place's chip, the sheet „Neu“, a calendar item's card or details – the session's calendarMemory), else
//   the first visible column. r14-al2 (E51, N214-16, SA-K5): the
//   tray's filter no longer counts. Überholt durch N214-16 (KD4-E2, CAL-20).
// - r14-al2 (E51): a chosen place offers both kinds, „Aufgabe“ left at every place (CREATE_KINDS, R14-AL2-L1) – the kind a press on
//   „Aufgabe“ or „Termin“ names wins over the place's (createDefaults `kind`).
// - Category empty; compartment by the column's own rule for „+ Aufgabe“ (KD4-E4: slotCreateFields, in „Wochentage“ from the date
//   through effectiveSlotId – no rule of its own here); title by its kind (KD4-E1, freshTitle: „Neue Aufgabe“ / „Neuer Termin“).
// - „+ Termin“ (KV-02): the next full hour with the default duration; from 23:00 on 23:00–23:59 – the duration is cut, the start
//   never moves earlier and nothing reaches past midnight (newItemAt keeps the full duration and moves the start: 22:59–23:59).
// Pure TypeScript, deterministic.

import { isoWeekday, WEEKDAYS_LONG } from './isoWeek';
import { freshTitle, type KindChoice, storedKind } from './itemKind';
import { newItemAt, type NewItemSpot } from './moveRules';
import { effectiveSlotId, slotCreateFields } from './slots';
import type { Column, Id, IsoDate, IsoWeek, Item } from './types';
import { MIN_DURATION_MIN } from './validate';

/** Where a new calendar item comes from: a place in the calendar, or the tray of a week (no day). */
export type CreateSpot = NewItemSpot | { kind: 'tray'; week: IsoWeek };

/** The last minute of a day (23:59) and the latest start of „+ Termin“ (23:00). */
const DAY_LAST = 23 * 60 + 59;
const LAST_HOUR = 23 * 60;

/** KD-E5 A: a clock time makes an appointment, a range, „Ganztägig“ and the tray a task. */
export function createKindAt(spot: CreateSpot): KindChoice {
  return spot.kind === 'time' || spot.kind === 'span' ? 'event' : 'task';
}

/**
 * r14-al2 (E51): both kinds a chosen place offers, in a fixed order – „Aufgabe“ left, „Termin“ right, at every place (R14-AL2-L1,
 * N313, V1059; before: the one that fits the place first, so „Stunden“ showed „Termin“ left).
 */
export const CREATE_KINDS: readonly [KindChoice, KindChoice] = ['task', 'event'];

export interface CreateColumnInput {
  /** The column chosen last where one sees it (the place's chip, the sheet „Neu“, an item's card or details), if any. */
  lastColumnId?: Id;
  /** The columns the calendar shows (the tray's columns, hidden ones included while they are shown), in board order. */
  columnIds: readonly Id[];
  /** The first visible column (the fallback; a hidden column that is merely shown never comes first). */
  firstId?: Id;
  /** A fixed column (a tray group's „+ Aufgabe“, the chip of a chosen place, the sheet „Neu“). */
  fixedColumnId?: Id;
}

/** The column of a new item (KD4-E2; r14-al2 without the tray's filter) – undefined when the calendar shows none. */
export function createColumnId(input: CreateColumnInput): Id | undefined {
  const { lastColumnId, columnIds, firstId, fixedColumnId } = input;
  const shown = (id: Id | undefined): id is Id => id !== undefined && columnIds.includes(id);
  if (shown(fixedColumnId)) return fixedColumnId;
  if (shown(lastColumnId)) return lastColumnId;
  return shown(firstId) ? firstId : columnIds[0];
}

export interface CreateDefaultsInput extends CreateColumnInput {
  spot: CreateSpot;
  /** The columns (the chosen one's compartments decide the compartment). */
  columns: readonly Column[];
  snapMinutes: number;
  defaultDurationMin: number;
  /** r14-al2 (E51): the kind a press named („Aufgabe“ or „Termin“ at a chosen place) – absent: by the place (createKindAt). */
  kind?: KindChoice;
}

/** The new item's fields for `createItem` (title, column, week, place, kind, compartment). */
export type CreateFields = Pick<Item, 'title' | 'columnId' | 'week'> & Partial<Item>;

/**
 * The compartment of an item created at `date` in `column` (KD4-E4): the rule of the column's „+ Aufgabe“ – in „Wochentage“ the
 * day's compartment (effectiveSlotId of the date, stored canonically by slotCreateFields: the date says it, nothing is stored), in
 * a project the first stage, in „Eigene“ none (Allgemein), in „Heute“ none stored (r13-g18: the date says it). Only `slotId` comes
 * from here; the date is the spot's.
 */
function slotFieldsAt(column: Column | undefined, week: IsoWeek, date: IsoDate | undefined): Pick<Item, 'slotId'> {
  if (!column) return {};
  const slot = effectiveSlotId({ date }, column);
  if (slot === undefined) return {};
  const { slotId } = slotCreateFields(column, week, slot);
  return slotId === undefined ? {} : { slotId };
}

/** Everything a new calendar item starts with (see the head); undefined without a column. */
export function createDefaults(input: CreateDefaultsInput): CreateFields | undefined {
  const columnId = createColumnId(input);
  if (columnId === undefined) return undefined;
  const { spot } = input;
  const kind = input.kind ?? createKindAt(spot);
  const place = spot.kind === 'tray' ? { week: spot.week } : newItemAt(spot, input.snapMinutes, input.defaultDurationMin);
  const column = input.columns.find((c) => c.id === columnId);
  const asKind = storedKind(kind);
  return {
    title: freshTitle(kind),
    columnId,
    ...place,
    ...slotFieldsAt(column, place.week, place.date),
    ...(asKind ? { kind: asKind } : {}),
  };
}

/**
 * „+ Termin“ (KV-02): from the next full hour after `nowMin` with the default duration; from 23:00 on 23:00–23:59 (the duration
 * is cut, the start never moves earlier, never past midnight); at least MIN_DURATION_MIN.
 */
export function plusEventSpan(nowMin: number, durationMin: number): { startMin: number; endMin: number } {
  const startMin = Math.min(LAST_HOUR, (Math.floor(Math.max(0, nowMin) / 60) + 1) * 60);
  const endMin = Math.min(DAY_LAST, startMin + Math.max(MIN_DURATION_MIN, Math.round(durationMin)));
  return { startMin, endMin };
}

/** The day of „+ Termin“, „+ Aufgabe“ in „Ganztägig“ and N: the chosen item's day, else today when shown, else the page's first. */
export function createDay(chosen: IsoDate | undefined, shown: readonly IsoDate[], today: IsoDate): IsoDate | undefined {
  return chosen ?? (shown.includes(today) ? today : shown[0]);
}

/**
 * The chosen place in words (r14-al2, E51 „Ort als Text: „Nachmittag“ bzw. „14:00““): the snapped start a press would create at a
 * clock time, the range's name in a range, „Ganztägig“ in the all-day row. Überholt durch E51: the touch preview's „+ Termin 14:00“
 * and „+ Aufgabe · Nachmittag“ (KV-19, createPreviewText) – the kind is no longer taken from the place silently, the ghost offers
 * both.
 */
export function createPlaceText(spot: NewItemSpot, snapMinutes: number, defaultDurationMin: number, rangeName?: string): string {
  if (spot.kind === 'time' || spot.kind === 'span') return newItemAt(spot, snapMinutes, defaultDurationMin).start ?? 'Uhrzeit';
  if (spot.kind === 'range') return rangeName ?? 'Zeitbereich';
  return 'Ganztägig';
}

// ── r14-gl3 part A (G-E3; N369): the words in the ring ──
// The ring says what a press on the bar makes – „Neuer Eintrag“ (an exception of E31, reason N369: the ring
// names no kind, the bar beside it offers both), in the hour grid with the snapped start small behind it („Neuer Eintrag · 13:45“).
// The place's name is no longer written in the ring (in „Zeitbereiche“ and „TAG“ the ring stands in its range or row anyway; the
// bar's name keeps it, „Neu: Abend“); the assistive name says all three: „Neuer Eintrag, Abend, Dienstag“. A new element's title
// stays its kind's (freshTitle). Überholt durch N369: the place's name in the ring, semibold in ink (r14-al2, E51).

/** What the ring says (a new element's title stays „Neue Aufgabe“ / „Neuer Termin“). */
export const NEW_ENTRY_TEXT = 'Neuer Eintrag';
/** Between the words and the clock time in the hour grid. */
const RING_TIME_JOIN = ' · ';

/** The ring's words: „Neuer Eintrag“, in the hour grid with the snapped start (`place`, createPlaceText) as `time`. */
export function createRingText(spot: NewItemSpot, place: string): { text: string; time: string | undefined } {
  return { text: NEW_ENTRY_TEXT, time: spot.kind === 'time' || spot.kind === 'span' ? place : undefined };
}

/** The ring's words as one line (what it measures and wraps): „Neuer Eintrag · 13:45“, else „Neuer Eintrag“. */
export function createRingWords(ring: { text: string; time: string | undefined }): string {
  return ring.time === undefined ? ring.text : `${ring.text}${RING_TIME_JOIN}${ring.time}`;
}

/** The ring's assistive name: „Neuer Eintrag, <place>, <weekday>“ („Neuer Eintrag, Abend, Dienstag“). */
export function createRingSpeech(place: string, date: IsoDate): string {
  return `${NEW_ENTRY_TEXT}, ${place}, ${WEEKDAYS_LONG[isoWeekday(date) - 1]}`;
}
