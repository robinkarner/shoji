// Invarianten I1–I8 (Plan §5.2). Jede Verletzung ist ein Fehlercode, nie eine stille Reparatur.

import { CARD_MAX_HEIGHT, CARD_SIZES } from '../canvas/autoSize';
import { canvasEdgeId, cardIdMatches, cardTarget } from '../canvas/cardRules';
import { dayEntryId, SERIES_SEPARATOR } from '../recurrence/ids';
import { isLastWeekdayOfMonth, isWeekPattern, ownEndDay, sortSections } from '../recurrence/pattern';
import { DOCUMENT_SIZE } from './documents';
import { dateToDays, isHHMM, isIsoDate, isIsoWeek, isoWeekOf, minutesOf } from './isoWeek';
import { CANVAS_CARD_READ_MAX_WIDTH_PX, CANVAS_EDGE_LABEL_MAX_CHARS, ITEM_DURATION, LABEL_NAME_MAX_CHARS, LABEL_SHADE, RECURRENCE_COUNT_MAX, RECURRENCE_EVERY_MAX, RECURRENCE_GOAL_MAX, TITLE_MAX_CHARS } from './limits';
import { utf8Size } from './markdownBlocks';
import {
  type Canvas,
  CANVAS_CARD_KINDS,
  CANVAS_CARD_SHAPES,
  CANVAS_EDGE_ENDS,
  type CanvasCard,
  type CanvasCardKind,
  type CanvasEdge,
  CATEGORY_COLOR_KEYS,
  type Column,
  type Document,
  DOCUMENT_KINDS,
  type Id,
  type Item,
  ITEM_KINDS,
  type Label,
  LABEL_ICONS,
  type Recurrence,
  RECURRENCE_GOAL_AT,
  RECURRENCE_MONTH_BY,
  RECURRENCE_UNITS,
  type RecurrenceDay,
  type TimeRange,
} from './types';

export type ValidationCode =
  | 'TITLE_LENGTH'
  | 'COLUMN_MISSING'
  | 'WEEK_INVALID'
  | 'DATE_INVALID'
  | 'WEEK_MISMATCH'
  | 'TIME_WITHOUT_DATE'
  | 'RANGE_AND_TIME'
  | 'TIME_INVALID'
  | 'TIME_ORDER'
  | 'TIME_RANGE_MISSING'
  | 'SORT_DUPLICATE'
  | 'SLOT_INVALID'
  | 'KIND_INVALID'
  | 'EVENT_DONE'
  | 'LABEL_INVALID'
  | 'RECURRENCE_INVALID'
  | 'DURATION_INVALID';

export interface ValidationError {
  code: ValidationCode;
  field?: keyof Item;
  message: string;
}

/** I7 (Plan §5.2): Name fehlt · Von/Bis nicht HH:MM · Bis ≤ Von · Überschneidung mit einem anderen Bereich. */
type TimeRangeCode = 'RANGE_NAME' | 'RANGE_INVALID' | 'RANGE_ORDER' | 'RANGE_OVERLAP';

interface TimeRangeError {
  code: TimeRangeCode;
  /** Betroffener Bereich; fehlt bei einem Bereich ohne Id (Editor vor dem Speichern) und bei RANGE_OVERLAP. */
  rangeId?: Id;
  /** Nur RANGE_OVERLAP: das Paar, nach Beginn sortiert. */
  pair?: [Id, Id];
  message: string;
}

interface ValidationContext {
  columns: readonly Pick<Column, 'id'>[];
  timeRanges: readonly Pick<TimeRange, 'id'>[];
  /** Inhalt der Zielzelle (Woche × Spalte) für I8: kein anderes Element darf denselben sortKey tragen. */
  cellItems?: readonly Pick<Item, 'id' | 'sortKey'>[];
}

export const MIN_DURATION_MIN = 15;
export const TITLE_MAX = TITLE_MAX_CHARS; // single source: limits.ts

export function validateItem(item: Item, ctx: ValidationContext): ValidationError[] {
  const errors: ValidationError[] = [];
  // Zeichen = Code-Points, nicht UTF-16-Einheiten: ein Emoji wie „🏃“ zählt eins (ohne Intl.Segmenter, Hermes-tauglich)
  const titleLength = Array.from(item.title.trim()).length;
  if (titleLength < 1 || titleLength > TITLE_MAX) {
    errors.push({ code: 'TITLE_LENGTH', field: 'title', message: `Titel muss 1–${TITLE_MAX} Zeichen haben` });
  }
  if (!ctx.columns.some((c) => c.id === item.columnId)) {
    errors.push({ code: 'COLUMN_MISSING', field: 'columnId', message: 'Spalte existiert nicht' });
  }
  if (!isIsoWeek(item.week)) {
    errors.push({ code: 'WEEK_INVALID', field: 'week', message: 'Woche ist keine ISO-Woche' });
  }
  if (item.date !== undefined) {
    if (!isIsoDate(item.date)) {
      errors.push({ code: 'DATE_INVALID', field: 'date', message: 'Datum ist ungültig' });
    } else if (isIsoWeek(item.week) && isoWeekOf(item.date) !== item.week) {
      errors.push({ code: 'WEEK_MISMATCH', field: 'date', message: 'Datum liegt nicht in der Woche' });
    }
  } else if (item.timeRangeId !== undefined || item.start !== undefined || item.end !== undefined) {
    errors.push({ code: 'TIME_WITHOUT_DATE', field: 'date', message: 'Zeitangabe braucht ein Datum' });
  }
  const hasTime = item.start !== undefined || item.end !== undefined;
  if (item.timeRangeId !== undefined && hasTime) {
    errors.push({ code: 'RANGE_AND_TIME', message: 'Zeitbereich und Uhrzeit schließen sich aus' });
  }
  if (item.timeRangeId !== undefined && !ctx.timeRanges.some((t) => t.id === item.timeRangeId)) {
    errors.push({ code: 'TIME_RANGE_MISSING', field: 'timeRangeId', message: 'Zeitbereich existiert nicht' });
  }
  if (hasTime) {
    if (item.start === undefined || item.end === undefined || !isHHMM(item.start) || !isHHMM(item.end)) {
      errors.push({ code: 'TIME_INVALID', message: 'Von und Bis müssen beide als HH:MM gesetzt sein' });
    } else {
      const s = minutesOf(item.start);
      const e = minutesOf(item.end);
      if (e - s < MIN_DURATION_MIN) {
        errors.push({ code: 'TIME_ORDER', message: `Ende muss mindestens ${MIN_DURATION_MIN} min nach Start liegen` });
      }
    }
  }
  // r12s/p13: only the form of the reference – a compartment the column no longer has means none (slots.ts), never an error
  if (item.slotId !== undefined && (typeof item.slotId !== 'string' || item.slotId.length === 0)) {
    errors.push({ code: 'SLOT_INVALID', field: 'slotId', message: 'Fach-Verweis ist ungültig' });
  }
  // r13-u5w1 (U-E10, U-E11): a known kind; an appointment is never done; label and series only by the form of the reference –
  // an unknown label means „none“ like a compartment (U5 requirement 1), a series without a rule is an ordinary item (W-E9)
  if (item.kind !== undefined && !(ITEM_KINDS as readonly unknown[]).includes(item.kind)) {
    errors.push({ code: 'KIND_INVALID', field: 'kind', message: 'Art des Elements ist unbekannt' });
  } else if (item.kind === 'event' && item.doneAt !== undefined) {
    errors.push({ code: 'EVENT_DONE', field: 'doneAt', message: 'Ein Termin ist nie erledigt' });
  }
  if (item.labelId !== undefined && (typeof item.labelId !== 'string' || item.labelId.length === 0)) {
    errors.push({ code: 'LABEL_INVALID', field: 'labelId', message: 'Kategorie-Verweis ist ungültig' });
  }
  if (item.recurrenceId !== undefined && (typeof item.recurrenceId !== 'string' || item.recurrenceId.length === 0 || item.recurrenceId.includes(SERIES_SEPARATOR))) {
    errors.push({ code: 'RECURRENCE_INVALID', field: 'recurrenceId', message: 'Serien-Verweis ist ungültig' });
  }
  // r13-g17 (G17-E4): form and range only – next to a clock time it is passed over when read, never an error
  if (item.durationMin !== undefined && !isInt(item.durationMin, ITEM_DURATION.min, ITEM_DURATION.max)) {
    errors.push({ code: 'DURATION_INVALID', field: 'durationMin', message: `Dauer muss ${ITEM_DURATION.min} bis ${ITEM_DURATION.max} Minuten sein` });
  }
  if (ctx.cellItems?.some((other) => other.id !== item.id && other.sortKey === item.sortKey)) {
    errors.push({ code: 'SORT_DUPLICATE', field: 'sortKey', message: 'Sortierschlüssel ist in der Zelle bereits vergeben' });
  }
  return errors;
}

interface Overlap {
  a: TimeRange;
  b: TimeRange;
}

/** I7: Zeitbereiche als halboffene Intervalle [from, to) — berührende Bereiche überschneiden sich nicht. */
export function validateTimeRanges(ranges: readonly TimeRange[]): Overlap[] {
  const overlaps: Overlap[] = [];
  const sorted = [...ranges].sort((x, y) => minutesOf(x.from) - minutesOf(y.from));
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i];
      const b = sorted[j];
      if (minutesOf(b.from) < minutesOf(a.to) && minutesOf(a.from) < minutesOf(b.to)) {
        overlaps.push({ a, b });
      }
    }
  }
  return overlaps;
}

/** I7 für einen einzelnen Bereich: Name, Von/Bis als HH:MM, `from < to`. */
export function validateTimeRange(range: Pick<TimeRange, 'from' | 'to' | 'name'> & { id?: Id }): TimeRangeError[] {
  const errs: TimeRangeError[] = [];
  const rangeId = range.id;
  if (typeof range.name !== 'string' || !range.name.trim()) errs.push({ code: 'RANGE_NAME', rangeId, message: 'Name fehlt' });
  if (!isHHMM(range.from) || !isHHMM(range.to)) errs.push({ code: 'RANGE_INVALID', rangeId, message: 'Von/Bis müssen HH:MM sein' });
  else if (minutesOf(range.to) <= minutesOf(range.from)) errs.push({ code: 'RANGE_ORDER', rangeId, message: 'Bis muss nach Von liegen' });
  return errs;
}

/**
 * I7 für eine ganze Liste (Import): jeder Bereich einzeln, dann paarweise Überschneidung als RANGE_OVERLAP mit Paar.
 * Einzeln ungültige Bereiche nehmen am Überschneidungs-Test nicht teil (ihre Uhrzeiten sind nicht auswertbar).
 */
export function validateTimeRangeSet(ranges: readonly TimeRange[]): TimeRangeError[] {
  const errors: TimeRangeError[] = [];
  const valid: TimeRange[] = [];
  for (const r of ranges) {
    const own = validateTimeRange(r);
    if (own.length === 0) valid.push(r);
    for (const e of own) errors.push({ ...e, message: `Zeitbereich „${r.name || r.id}“: ${e.message}` });
  }
  for (const { a, b } of validateTimeRanges(valid)) {
    errors.push({ code: 'RANGE_OVERLAP', pair: [a.id, b.id], message: `Zeitbereiche „${a.name}“ und „${b.name}“ überschneiden sich` });
  }
  return errors;
}

/** Meldungen für den Zeitbereich-Editor (ein Bereich, ohne Namenspräfix). */
export function timeRangeErrors(range: Pick<TimeRange, 'from' | 'to' | 'name'>): string[] {
  return validateTimeRange(range).map((e) => e.message);
}

/**
 * Invariants of a pinboard card (r12c/p17a requirement 1, KONZEPT-LEINWAND §2): its pinboard exists (CANVAS_MISSING), its id is
 * the deterministic one of its pinboard, kind and target (CARD_ID), the size lies within the kind's limits – the width up to the
 * read limit CANVAS_CARD_READ_MAX_WIDTH_PX of every kind (r14-pw, E28) – and the coordinates are whole numbers (CARD_SIZE), the target exists (CARD_REF_MISSING – only for the app's own writes: a target removed by a sync
 * leaves a placeholder, never a silent removal), and no other card on the pinboard shows the same target (CARD_DUPLICATE).
 */
type CanvasCardCode = 'CANVAS_MISSING' | 'CARD_ID' | 'CARD_KIND' | 'CARD_SIZE' | 'CARD_REF_MISSING' | 'CARD_DUPLICATE' | 'CARD_SHAPE';

export interface CanvasCardError {
  code: CanvasCardCode;
  message: string;
}

interface CanvasCardContext {
  canvasIds: ReadonlySet<Id>;
  /** Does the target exist? Absent = not checked (import, sync). */
  refExists?: (kind: CanvasCardKind, refId: Id) => boolean;
  /** The other cards of the card's pinboard (CARD_DUPLICATE); absent = not checked. */
  canvasCards?: Iterable<Pick<CanvasCard, 'id' | 'kind' | 'refId'>>;
}

const isWhole = (v: unknown) => typeof v === 'number' && Number.isInteger(v);

/** A pinboard's title has 1–TITLE_MAX characters (code points, like an item's title). */
export function validateCanvas(canvas: Pick<Canvas, 'title'>): { code: 'CANVAS_TITLE'; message: string }[] {
  const length = typeof canvas.title === 'string' ? Array.from(canvas.title.trim()).length : 0;
  return length < 1 || length > TITLE_MAX ? [{ code: 'CANVAS_TITLE', message: `Name der Pinnwand muss 1–${TITLE_MAX} Zeichen haben` }] : [];
}

export function validateCanvasCard(card: CanvasCard, ctx: CanvasCardContext): CanvasCardError[] {
  const errors: CanvasCardError[] = [];
  if (!(CANVAS_CARD_KINDS as readonly unknown[]).includes(card.kind)) {
    return [{ code: 'CARD_KIND', message: 'Art der Karte ist unbekannt' }];
  }
  if (!ctx.canvasIds.has(card.canvasId)) errors.push({ code: 'CANVAS_MISSING', message: 'Pinnwand existiert nicht' });
  if (!cardIdMatches(card)) errors.push({ code: 'CARD_ID', message: 'Id der Karte passt nicht zu Pinnwand und Ziel' });
  const size = CARD_SIZES[card.kind];
  const heightOk = card.height === undefined || (isWhole(card.height) && card.height >= size.minHeight && card.height <= CARD_MAX_HEIGHT);
  // r14-pw (E28 (1)): the read limit of every kind – a card wider than this version writes (another device's, an import) is valid
  const maxWidth = CANVAS_CARD_READ_MAX_WIDTH_PX;
  if (!isWhole(card.x) || !isWhole(card.y) || !isWhole(card.width) || card.width < size.minWidth || card.width > maxWidth || !heightOk) {
    errors.push({ code: 'CARD_SIZE', message: `Größe der Karte außerhalb ${size.minWidth}–${maxWidth} px Breite bzw. ab ${size.minHeight} px Höhe` });
  }
  // r13-u5w1 (Z-E9): a known shape. Only a note shows one (Z2); on another kind it is ignored, never an error – a note made a
  // document on one device while the other gave it a shape must not become invalid in the merge
  if (card.shape !== undefined && !(CANVAS_CARD_SHAPES as readonly unknown[]).includes(card.shape)) {
    errors.push({ code: 'CARD_SHAPE', message: 'Form nur aus der festen Liste' });
  }
  if (ctx.refExists && !ctx.refExists(card.kind, card.refId)) {
    errors.push({ code: 'CARD_REF_MISSING', message: card.kind === 'item' ? 'Element der Karte existiert nicht' : card.kind === 'image' ? 'Bild der Karte existiert nicht' : 'Dokument der Karte existiert nicht' });
  }
  if (ctx.canvasCards) {
    const target = cardTarget(card.kind);
    for (const other of ctx.canvasCards) {
      if (other.id !== card.id && other.refId === card.refId && cardTarget(other.kind) === target) {
        errors.push({ code: 'CARD_DUPLICATE', message: 'liegt schon hier' });
        break;
      }
    }
  }
  return errors;
}

// --- Labels and connections (r13-u5w1: U5 requirement 1, Z0 data part 4) --------------------------------------------------

export interface LabelError {
  code: 'LABEL_NAME' | 'LABEL_ICON' | 'LABEL_ORDER' | 'LABEL_COLUMN' | 'LABEL_SHADE';
  message: string;
}

/**
 * A label (U5 requirement 1): name 1–LABEL_NAME_MAX_CHARS characters, a symbol of LABEL_ICONS, a number as order; its column
 * only by the form of the reference (a label of a column deleted at the same time stays stored – it shows nowhere, like an
 * item's compartment that the column no longer has). r13-g17 (G17-E1): a shade, if any, a whole number of LABEL_SHADE.
 */
export function validateLabel(label: Label): LabelError[] {
  const errors: LabelError[] = [];
  const length = typeof label.name === 'string' ? Array.from(label.name.trim()).length : 0;
  if (length < 1 || length > LABEL_NAME_MAX_CHARS) errors.push({ code: 'LABEL_NAME', message: `Name der Kategorie muss 1–${LABEL_NAME_MAX_CHARS} Zeichen haben` });
  if (!(LABEL_ICONS as readonly unknown[]).includes(label.icon)) errors.push({ code: 'LABEL_ICON', message: 'Symbol der Kategorie ist unbekannt' });
  if (typeof label.order !== 'number' || !Number.isFinite(label.order)) errors.push({ code: 'LABEL_ORDER', message: 'Reihenfolge der Kategorie fehlt' });
  if (label.columnId !== undefined && (typeof label.columnId !== 'string' || label.columnId.length === 0)) errors.push({ code: 'LABEL_COLUMN', message: 'Spalten-Verweis der Kategorie ist ungültig' });
  if (label.shade !== undefined && !isInt(label.shade, LABEL_SHADE.min, LABEL_SHADE.max)) {
    errors.push({ code: 'LABEL_SHADE', message: `Stufe der Kategorie muss ${LABEL_SHADE.min} bis ${LABEL_SHADE.max} sein` });
  }
  return errors;
}

type CanvasEdgeCode = 'EDGE_ID' | 'EDGE_SELF' | 'EDGE_CANVAS' | 'EDGE_CARD_MISSING' | 'EDGE_ENDS' | 'EDGE_LABEL' | 'EDGE_COLOR';

export interface CanvasEdgeError {
  code: CanvasEdgeCode;
  message: string;
}

interface CanvasEdgeContext {
  /** The pinboards there are; absent = not checked. */
  canvasIds?: ReadonlySet<Id>;
  /** Pinboard of each card there is (EDGE_CANVAS, EDGE_CARD_MISSING); absent = not checked. */
  cardCanvas?: ReadonlyMap<Id, Id>;
}

/**
 * A connection between two cards (Z0 data part 4): never a card with itself (EDGE_SELF), both cards on the pinboard of the
 * connection (EDGE_CANVAS), its id the one of its pinboard and pair (EDGE_ID), a known end, one line of at most
 * CANVAS_EDGE_LABEL_MAX_CHARS, a note colour. EDGE_CARD_MISSING (a card is gone): the connection is not drawn – it is a code for
 * the app's own writes and the drawing, never a reason to remove it (import and sync keep it; materialize ignores this code).
 */
export function validateCanvasEdge(edge: CanvasEdge, ctx: CanvasEdgeContext = {}): CanvasEdgeError[] {
  const errors: CanvasEdgeError[] = [];
  const idsOk = typeof edge.fromCardId === 'string' && edge.fromCardId.length > 0 && typeof edge.toCardId === 'string' && edge.toCardId.length > 0;
  if (idsOk && edge.fromCardId === edge.toCardId) errors.push({ code: 'EDGE_SELF', message: 'Eine Karte lässt sich nicht mit sich selbst verbinden' });
  if (!idsOk || typeof edge.canvasId !== 'string' || edge.id !== canvasEdgeId(edge.canvasId, edge.fromCardId, edge.toCardId)) {
    errors.push({ code: 'EDGE_ID', message: 'Id der Verbindung passt nicht zu Pinnwand und Karten' });
  }
  if (ctx.canvasIds && !ctx.canvasIds.has(edge.canvasId)) errors.push({ code: 'EDGE_CANVAS', message: 'Pinnwand der Verbindung existiert nicht' });
  if (ctx.cardCanvas && idsOk) {
    const from = ctx.cardCanvas.get(edge.fromCardId);
    const to = ctx.cardCanvas.get(edge.toCardId);
    if ((from !== undefined && from !== edge.canvasId) || (to !== undefined && to !== edge.canvasId)) {
      errors.push({ code: 'EDGE_CANVAS', message: 'Beide Karten müssen auf der Pinnwand der Verbindung liegen' });
    }
    if (from === undefined || to === undefined) errors.push({ code: 'EDGE_CARD_MISSING', message: 'Eine Karte der Verbindung fehlt' });
  }
  if (!(CANVAS_EDGE_ENDS as readonly unknown[]).includes(edge.ends)) errors.push({ code: 'EDGE_ENDS', message: 'Enden der Verbindung sind unbekannt' });
  if (edge.label !== undefined && (typeof edge.label !== 'string' || /[\r\n]/.test(edge.label) || Array.from(edge.label).length > CANVAS_EDGE_LABEL_MAX_CHARS)) {
    errors.push({ code: 'EDGE_LABEL', message: `Beschriftung eine Zeile, höchstens ${CANVAS_EDGE_LABEL_MAX_CHARS} Zeichen` });
  }
  if (edge.colorKey !== undefined && !(CATEGORY_COLOR_KEYS as readonly unknown[]).includes(edge.colorKey)) errors.push({ code: 'EDGE_COLOR', message: 'Farbe der Verbindung ist unbekannt' });
  return errors;
}

// --- Recurrences (r13-u5w1, W1 requirement 2) ------------------------------------------------------------------------------

type RecurrenceCode =
  | 'REC_ID'
  | 'REC_TITLE'
  | 'REC_COLUMN_MISSING'
  | 'REC_KIND'
  | 'REC_SLOT'
  | 'REC_UNIT'
  | 'REC_EVERY'
  | 'REC_WEEKDAYS'
  | 'REC_TIMES'
  | 'REC_MONTH_BY'
  | 'REC_FROM'
  | 'REC_UNTIL'
  | 'REC_COUNT'
  | 'REC_END_BOTH'
  | 'REC_PAUSE'
  | 'REC_TIME'
  | 'REC_TIME_RANGE_MISSING'
  | 'REC_GOAL'
  | 'REC_NOTE';

export interface RecurrenceError {
  code: RecurrenceCode;
  message: string;
}

interface RecurrenceContext {
  columns: readonly Pick<Column, 'id'>[];
  /** Absent = not checked (import, sync). */
  timeRanges?: readonly Pick<TimeRange, 'id'>[];
}

const isInt = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
const isDateStr = (v: unknown): v is string => typeof v === 'string' && isIsoDate(v);
const isRefId = (v: unknown) => typeof v === 'string' && v.length > 0;

/**
 * Checks one section of a recurrence (W1 requirement 2, G1): id and series id, template, pattern by unit (`timesPerWeek` only
 * weekly, every 1, without weekdays; `monthBy` only and always monthly), start and end (`until` ≥ `from`, `count` 1–999, not
 * both), the pause (after an `until`; its rest end lies after it), time only for patterns with a date or points, goal only with
 * „Als Routine zählen“.
 */
export function validateRecurrence(rec: Recurrence, ctx: RecurrenceContext): RecurrenceError[] {
  const errors: RecurrenceError[] = [];
  const push = (code: RecurrenceCode, message: string) => errors.push({ code, message });
  const seriesOk = isRefId(rec.seriesId) && !rec.seriesId.includes(SERIES_SEPARATOR);
  if (!seriesOk || typeof rec.id !== 'string' || (rec.id !== rec.seriesId && !rec.id.startsWith(`${rec.seriesId}${SERIES_SEPARATOR}`))) push('REC_ID', 'Id passt nicht zur Serie');
  const titleLength = typeof rec.title === 'string' ? Array.from(rec.title.trim()).length : 0;
  if (titleLength < 1 || titleLength > TITLE_MAX) push('REC_TITLE', `Titel muss 1–${TITLE_MAX} Zeichen haben`);
  if (!ctx.columns.some((c) => c.id === rec.columnId)) push('REC_COLUMN_MISSING', 'Spalte existiert nicht');
  if (rec.kind !== undefined && !(ITEM_KINDS as readonly unknown[]).includes(rec.kind)) push('REC_KIND', 'Art ist unbekannt');
  if (rec.slotId !== undefined && !isRefId(rec.slotId)) push('REC_SLOT', 'Fach-Verweis ist ungültig');
  const unitOk = (RECURRENCE_UNITS as readonly unknown[]).includes(rec.unit);
  if (!unitOk) push('REC_UNIT', 'Einheit ist unbekannt');
  else if (!isInt(rec.every, 1, RECURRENCE_EVERY_MAX[rec.unit])) push('REC_EVERY', `Abstand muss 1–${RECURRENCE_EVERY_MAX[rec.unit]} sein`);
  if (rec.weekdays !== undefined) {
    const wd = rec.weekdays;
    const sorted = Array.isArray(wd) && wd.length > 0 && wd.every((d, i) => isInt(d, 1, 7) && (i === 0 || d > wd[i - 1]));
    if (rec.unit !== 'week' || !sorted) push('REC_WEEKDAYS', 'Wochentage nur wöchentlich, aufsteigend und ohne Doppelte');
  }
  if (rec.timesPerWeek !== undefined && (rec.unit !== 'week' || rec.every !== 1 || rec.weekdays !== undefined || !isInt(rec.timesPerWeek, 1, 7))) {
    push('REC_TIMES', 'x-mal pro Woche nur wöchentlich, jede Woche, ohne Wochentage, 1–7');
  }
  const fromOk = isDateStr(rec.from);
  if (!fromOk) push('REC_FROM', 'Beginn ist kein Datum');
  if (rec.unit === 'month') {
    if (!(RECURRENCE_MONTH_BY as readonly unknown[]).includes(rec.monthBy)) push('REC_MONTH_BY', 'Monatlich braucht „am Tag“ oder „am Wochentag“');
    else if (rec.monthBy === 'lastWeekday' && fromOk && !isLastWeekdayOfMonth(rec.from)) push('REC_MONTH_BY', '„Am letzten …“ nur, wenn der Beginn der letzte dieses Wochentags ist');
  } else if (rec.monthBy !== undefined) push('REC_MONTH_BY', '„Am Tag/Wochentag“ nur monatlich');
  if (rec.until !== undefined && (!isDateStr(rec.until) || (fromOk && rec.until < rec.from))) push('REC_UNTIL', 'Ende muss ein Datum ab dem Beginn sein');
  if (rec.count !== undefined && !isInt(rec.count, 1, RECURRENCE_COUNT_MAX)) push('REC_COUNT', `Anzahl muss 1–${RECURRENCE_COUNT_MAX} sein`);
  if (rec.until !== undefined && rec.count !== undefined) push('REC_END_BOTH', 'Ende am Datum oder nach Anzahl, nicht beides');
  if (rec.pause !== undefined) {
    const p = rec.pause;
    const shape = typeof p === 'object' && p !== null && !Array.isArray(p);
    const restOk = shape && (p.restUntil === undefined || (isDateStr(p.restUntil) && (rec.until === undefined || p.restUntil > rec.until))) && (p.restCount === undefined || isInt(p.restCount, 1, RECURRENCE_COUNT_MAX)) && !(p.restUntil !== undefined && p.restCount !== undefined);
    if (rec.until === undefined || !restOk) push('REC_PAUSE', 'Pause braucht das Ende davor und ein gültiges Ende danach');
  }
  const hasRange = rec.timeRangeId !== undefined;
  const hasTime = rec.start !== undefined || rec.end !== undefined;
  if (hasRange || hasTime) {
    if (unitOk && isWeekPattern(rec) && rec.timesPerWeek === undefined) push('REC_TIME', 'Zeit nur bei Mustern mit Datum oder Punkten');
    else if (hasRange && hasTime) push('REC_TIME', 'Zeitbereich und Uhrzeit schließen sich aus');
    else if (hasTime && (rec.start === undefined || rec.end === undefined || !isHHMM(rec.start) || !isHHMM(rec.end) || minutesOf(rec.end) - minutesOf(rec.start) < MIN_DURATION_MIN)) {
      push('REC_TIME', `Von und Bis als HH:MM, mindestens ${MIN_DURATION_MIN} min`);
    }
    if (hasRange && ctx.timeRanges && !ctx.timeRanges.some((t) => t.id === rec.timeRangeId)) push('REC_TIME_RANGE_MISSING', 'Zeitbereich existiert nicht');
  }
  if (rec.goal !== undefined) {
    const g = rec.goal;
    const ok = rec.counts === true && isInt(g.target, 1, RECURRENCE_GOAL_MAX) && isDateStr(g.since) && (g.by === undefined || (isDateStr(g.by) && g.by >= g.since)) && (RECURRENCE_GOAL_AT as readonly unknown[]).includes(g.atGoal);
    if (!ok) push('REC_GOAL', `Ziel nur mit „Als Routine zählen“: 1–${RECURRENCE_GOAL_MAX}, seit ≤ bis`);
  }
  // r13-g17 (G17-E3): the series' note like Item.note – text, no length rule; on a later section it is no error (passed over)
  if (rec.note !== undefined && typeof rec.note !== 'string') push('REC_NOTE', 'Notiz muss Text sein');
  return errors;
}

type RecurrenceDayCode = 'DAY_ID' | 'DAY_KEY' | 'DAY_MOVED';

export interface RecurrenceDayError {
  code: RecurrenceDayCode;
  message: string;
}

/** Checks a day entry (W1 requirement 2): its id is `<seriesId>~<key>`, the key a date or a week; a move only of a date, within its week. */
export function validateRecurrenceDay(day: RecurrenceDay): RecurrenceDayError[] {
  const errors: RecurrenceDayError[] = [];
  const dateKey = isDateStr(day.key);
  const keyOk = dateKey || (typeof day.key === 'string' && isIsoWeek(day.key));
  if (!keyOk) errors.push({ code: 'DAY_KEY', message: 'Schlüssel ist weder Datum noch Woche' });
  if (!isRefId(day.seriesId) || day.id !== dayEntryId(day.seriesId, day.key)) errors.push({ code: 'DAY_ID', message: 'Id passt nicht zu Serie und Schlüssel' });
  const moved = day.movedDate !== undefined || day.movedStart !== undefined || day.movedEnd !== undefined || day.movedTimeRangeId !== undefined;
  if (moved) {
    const timeOk =
      (day.movedStart === undefined && day.movedEnd === undefined) ||
      (day.movedTimeRangeId === undefined && day.movedStart !== undefined && day.movedEnd !== undefined && isHHMM(day.movedStart) && isHHMM(day.movedEnd) && minutesOf(day.movedEnd) - minutesOf(day.movedStart) >= MIN_DURATION_MIN);
    const dateOk = day.movedDate === undefined || (isDateStr(day.movedDate) && dateKey && isoWeekOf(day.movedDate) === isoWeekOf(day.key));
    if (!dateKey || !dateOk || !timeOk) errors.push({ code: 'DAY_MOVED', message: 'Verschieben nur eines Tages, innerhalb seiner Woche, mit gültiger Zeit' });
  }
  return errors;
}

/** Sections of one series (W1 requirement 2): one series id, and no two overlap by their own start and end. */
export function validateSeries(sections: readonly Recurrence[]): { code: 'SERIES_MIXED' | 'SERIES_OVERLAP'; message: string }[] {
  if (sections.length === 0) return [];
  const errors: { code: 'SERIES_MIXED' | 'SERIES_OVERLAP'; message: string }[] = [];
  if (sections.some((s) => s.seriesId !== sections[0].seriesId)) errors.push({ code: 'SERIES_MIXED', message: 'Abschnitte gehören zu verschiedenen Serien' });
  // under a pause `until` is the day before it, so a section's own end is its until or its count (ownEndDay)
  const own = sortSections(sections.filter((s) => isDateStr(s.from))).map((s) => ({ s, end: ownEndDay(s) }));
  for (let i = 1; i < own.length; i++) {
    if (dateToDays(own[i].s.from) <= own[i - 1].end) {
      errors.push({ code: 'SERIES_OVERLAP', message: 'Abschnitte einer Serie überschneiden sich' });
      break;
    }
  }
  return errors;
}

/** Invariants of a document (r12c/p15b requirement 1): a known kind and colour, at most DOCUMENT_SIZE bytes of text. */
type DocumentCode = 'DOCUMENT_KIND' | 'DOCUMENT_COLOR' | 'DOCUMENT_SIZE';

export interface DocumentError {
  code: DocumentCode;
  message: string;
}

/**
 * Checks a document before a write of the app. `kind` may be absent (old exports and sync records: 'document'). The size is
 * checked by the app's own writes only – an import or a sync keeps a larger text from before the limit (never lost).
 */
export function validateDocument(doc: Pick<Document, 'markdown' | 'kind' | 'colorKey'>, opts: { size?: boolean } = {}): DocumentError[] {
  const errors: DocumentError[] = [];
  if (doc.kind !== undefined && !(DOCUMENT_KINDS as readonly unknown[]).includes(doc.kind)) {
    errors.push({ code: 'DOCUMENT_KIND', message: 'Art des Dokuments ist unbekannt' });
  }
  if (doc.colorKey !== undefined && !(CATEGORY_COLOR_KEYS as readonly unknown[]).includes(doc.colorKey)) {
    errors.push({ code: 'DOCUMENT_COLOR', message: 'Farbe des Dokuments ist unbekannt' });
  }
  if (opts.size !== false && utf8Size(doc.markdown) > DOCUMENT_SIZE) {
    errors.push({ code: 'DOCUMENT_SIZE', message: `Dokument zu groß (höchstens ${DOCUMENT_SIZE / 1000} kB)` });
  }
  return errors;
}
