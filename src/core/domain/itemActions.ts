// What the item menu does to one item (r12c/p18, Konzept §9 „Verschieben nach …“, §12 Nr. 14 „Duplizieren in nächste Woche“):
// the patch of each „Verschieben nach …“ choice (week, column, day, time range, clock time) and the copy of an item. Pure
// TypeScript, deterministic (Plan §4.3 rules 4–5): the id and the clock come in as parameters, the store writes.
//
// Where a card stands within its column's compartments is derived from its date (slots.ts, effectiveSlotId), and the store folds
// the canonical compartment reference into every action (withCanonicalSlots in applyAction): a move of the column takes the card
// into the compartment of the same weekday over there (or out of the compartments), a new day moves it to that day's compartment
// or out of a bound one, a move of the week keeps it in its compartment – the patches here never set `slotId` themselves.

import type { PickValue } from './datePick';
import { addWeeks, isoWeekOf, isoWeeksInYear, weekDays, weekdayLabel, weekLabel, weeksBetween } from './isoWeek';
import { placeAllDay, placeAtTime, placeInTimeRange, placeOnDay, shiftWeeks, unplace } from './moveRules';
import type { SlotSource } from './slots';
import { appendKey, cellItems, keyForInsert } from './sortKeys';
import { isStageSource } from './stages';
import type { Id, IsoWeek, Item, Millis, Patch, Weekday } from './types';
import { documentsStay } from './viewNames';

/** One choice of „Verschieben nach …“. */
export type MoveTarget =
  | { kind: 'week'; week: IsoWeek }
  | { kind: 'column'; columnId: Id }
  /** `weekday` 1 = Monday … 7 = Sunday of the item's week; `null` = no day (back to the week's tray). */
  | { kind: 'day'; weekday: Weekday | null }
  /** Needs a day. `null` = no time range (day only). */
  | { kind: 'timeRange'; timeRangeId: Id | null }
  /** Needs a day: a clock time with duration. */
  | { kind: 'time'; startMin: number; durationMin: number };

/** The patch of a choice and the label of its undo entry; `undefined` = nothing to do (already there, or not possible). */
export interface MovePlan {
  label: string;
  patch: Partial<Item>;
}

/**
 * The patch that moves `item` to `target`. Week: weekday and clock time stay (Konzept §12 Nr. 4); the card goes to the end of the
 * target cell (the store's sort-key rule). Time range: only with a day; it replaces a clock time (the stages exclude each other).
 */
export function moveItemTo(item: Item, target: MoveTarget): MovePlan | undefined {
  switch (target.kind) {
    case 'week': {
      const n = weeksBetween(item.week, target.week);
      // the toast names the week, as a drag into another week does (boardPlacement; FS8-DETAILS-LEISTE-B4)
      return n === 0 ? undefined : { label: `In ${weekLabel(target.week)} verschoben`, patch: shiftWeeks(item, n) };
    }
    case 'column':
      return target.columnId === item.columnId ? undefined : { label: 'Umkategorisiert', patch: { columnId: target.columnId } };
    case 'day': {
      if (target.weekday === null) return item.date ? { label: 'Tag entfernt', patch: unplace(item) } : undefined;
      const date = weekDays(item.week)[target.weekday - 1];
      return item.date === date ? undefined : { label: 'Tag gesetzt', patch: placeOnDay(item, date) };
    }
    case 'timeRange': {
      if (!item.date) return undefined;
      if (target.timeRangeId === null) return item.timeRangeId ? { label: 'Zeit entfernt', patch: placeAllDay(item, item.date) } : undefined;
      if (item.timeRangeId === target.timeRangeId && !item.start) return undefined;
      return { label: 'Zeitbereich gesetzt', patch: placeInTimeRange(item, item.date, target.timeRangeId) };
    }
    case 'time':
      return item.date ? { label: 'Uhrzeit gesetzt', patch: placeAtTime(item, item.date, target.startMin, target.durationMin) } : undefined;
  }
}

/** A pick in „week or day“ (weekOrDayPlan): the move, and where it lands in another week. */
export interface WeekOrDayPlan extends MovePlan {
  /** The item lands in this other week: its sort key is the end of that week's cell (the store's appendKeyIn). */
  week?: IsoWeek;
  /** A change of the week names it in a toast with „Rückgängig“; a day of the same week stays quiet, as „Tag“. */
  toast: boolean;
}

/**
 * A pick of the date picker in „week or day“ (r13-g30 G30-E1) – ONE rule for the details' week stepper and the calendar's detail
 * card (r13-kd3, Auftrag runde13-los-m KD3-E1). A week (its cell, a week choice) is the same change as ‹ › (shiftWeeks: weekday and
 * clock time stay), a day the same as „Tag“ (placeOnDay: range and clock time stay). undefined = nothing changes.
 */
export function weekOrDayPlan(item: Item, v: PickValue): WeekOrDayPlan | undefined {
  if ('week' in v) {
    const n = weeksBetween(item.week, v.week);
    return n === 0 ? undefined : { label: `In ${weekLabel(v.week)} verschoben`, patch: shiftWeeks(item, n), week: v.week, toast: true };
  }
  if (!('date' in v) || v.date === item.date) return undefined;
  const week = isoWeekOf(v.date);
  if (week === item.week) return { label: 'Tag gesetzt', patch: placeOnDay(item, v.date), toast: false };
  return { label: `In ${weekLabel(week)} verschoben`, patch: placeOnDay(item, v.date), week, toast: true };
}

/**
 * „Ganztägig“ of the detail card's stage menu (r13-kd3, KD3-E1 „ganztägig · <Bereiche> · Uhrzeit …“): range and clock time go, the
 * day stays (Stufe 1). Needs a day; undefined = it is all-day already.
 */
export function allDayPlan(item: Item): MovePlan | undefined {
  if (!item.date || (!item.timeRangeId && !item.start && !item.end)) return undefined;
  return { label: 'Zeit entfernt', patch: placeAllDay(item, item.date) };
}

/** The weeks offered by „Verschieben nach … › Woche“: `reach` weeks either side of the item's own, in order. */
export interface WeekChoice {
  week: IsoWeek;
  /** Weeks from the item's own week (0 = where it is). */
  offset: number;
}

export function weekChoices(week: IsoWeek, reach = 4): WeekChoice[] {
  const out: WeekChoice[] = [];
  for (let offset = -reach; offset <= reach; offset++) out.push({ week: addWeeks(week, offset), offset });
  return out;
}

/** Hint of a week choice in the menu: „−2“, „+1“ (empty for the item's own week). */
export function weekOffsetHint(offset: number): string {
  if (offset === 0) return '';
  return offset < 0 ? `−${-offset}` : `+${offset}`;
}

/**
 * The week typed into „Andere …“: a week number (1–52/53, whatever the year has) and a year, empty year = `defaultYear`. Returns
 * the ISO week, or the message to show (a number the year does not have is never bent into another week).
 * Since r13-g28 (G28-E2) „Andere …“ is the date picker in week mode (parseDateQuery); this stays while its test uses it (Altlast,
 * CODEKARTE §8).
 */
export function weekFromInput(weekText: string, yearText: string, defaultYear: number): IsoWeek | { error: string } {
  const w = weekText.trim().replace(/^kw\s*/i, '');
  const y = yearText.trim();
  if (!/^\d{1,2}$/.test(w)) return { error: 'Kalenderwoche als Zahl eingeben, z. B. 42.' };
  if (y !== '' && !/^\d{4}$/.test(y)) return { error: 'Jahr vierstellig eingeben, z. B. 2026.' };
  const year = y === '' ? defaultYear : Number(y);
  const week = Number(w);
  const last = isoWeeksInYear(year);
  if (week < 1 || week > last) return { error: `${year} hat die Kalenderwochen 1 bis ${last}.` };
  return `${String(year).padStart(4, '0')}-W${String(week).padStart(2, '0')}`;
}

/** Day choices of „Verschieben nach … › Tag“: Monday to Sunday of the item's week with the day's own name for the aria label. */
export function dayChoices(week: IsoWeek): { weekday: Weekday; date: string; label: string }[] {
  return weekDays(week).map((date, i) => ({ weekday: (i + 1) as Weekday, date, label: weekdayLabel(date) }));
}

// ── Duplicating ──

/** Where the copy goes: right below the original in its cell, or the same place one week on. */
export type DuplicateWhere = 'cell' | 'nextWeek';

/** The copy's place: its id, its week and its sort key (the cell's keys are the caller's business, see `duplicatePlan`). */
export interface DuplicateTarget {
  id: Id;
  week: IsoWeek;
  sortKey: string;
}

/**
 * The copy of `item` at `target`: the same column, compartment reference, title, note, day and time (the date moves with the
 * week by whole weeks, so the weekday stays), open (a done card is not copied as done), created `now`. Documents are not part of
 * it: the store hangs the same documents on the copy – a document is an object of its own, never a copy (Konzept §15).
 * In a project column (`source`, r13-u8 U8 requirement 10 „Duplizieren beginnt in der ersten Stufe“) the copy keeps no stage.
 */
export function duplicateItem(item: Item, target: DuplicateTarget, now: Millis, source?: SlotSource): Item {
  const moved = shiftWeeks(item, weeksBetween(item.week, target.week));
  const copy: Item = {
    id: target.id,
    title: item.title,
    columnId: item.columnId,
    week: moved.week ?? item.week,
    sortKey: target.sortKey,
    createdAt: now,
    updatedAt: now,
  };
  if (item.note !== undefined) copy.note = item.note;
  if (item.date !== undefined) copy.date = moved.date ?? item.date;
  if (item.timeRangeId !== undefined) copy.timeRangeId = item.timeRangeId;
  if (item.start !== undefined) copy.start = item.start;
  if (item.end !== undefined) copy.end = item.end;
  if (item.slotId !== undefined && !isStageSource(source)) copy.slotId = item.slotId;
  return copy;
}

/** The copy, the patches that renumber a cell with duplicate keys (healed in the same entry, as a drop does) and the entry's label. */
export interface DuplicatePlan {
  copy: Item;
  rekey: Patch[];
  label: string;
}

/**
 * Plans the copy of the item `itemId` among `items`. `cell`: the sort key lies between the original and its successor in the full
 * cell (hidden done cards count), so the copy stands directly below it; `nextWeek`: at the end of the same column one week on.
 * `undefined` = no such item.
 */
export function duplicatePlan(items: Record<Id, Item> | readonly Item[], itemId: Id, where: DuplicateWhere, newId: Id, now: Millis, source?: SlotSource): DuplicatePlan | undefined {
  const list: readonly Item[] = Array.isArray(items) ? items : Object.values(items);
  const item = list.find((i) => i.id === itemId);
  if (!item) return undefined;
  if (where === 'nextWeek') {
    const week = addWeeks(item.week, 1);
    const sortKey = appendKey(cellItems(list, week, item.columnId));
    // r12fs/fs8 (Anf. 4): the toast names the week the copy went to
    return { copy: duplicateItem(item, { id: newId, week, sortKey }, now, source), rekey: [], label: `In ${weekLabel(week)} dupliziert` };
  }
  const cell = cellItems(list, item.week, item.columnId);
  const at = cell.findIndex((i) => i.id === item.id);
  const { sortKey, rekey } = keyForInsert(cell, at + 1);
  return { copy: duplicateItem(item, { id: newId, week: item.week, sortKey }, now, source), rekey, label: 'Element dupliziert' };
}

/**
 * The second line of the question before the details' bin deletes an item (r12fs/fs8 Anf. 2, Robin N056 point 11 „löschen von
 * element über seitenleiste bitte bestätigen lassen“, G7: it says what stays and where): `docs` = documents hung on the item (they
 * stay, Konzept §15), `cards` = its cards on pinboards (they go with it; at most one per pinboard, so the number of pinboards).
 * Without either it says that the step can be undone – the dialog keeps one height.
 */
export function deleteItemPrompt(docs: number, cards: number): string {
  const parts: string[] = [];
  if (docs > 0) parts.push(`${documentsStay(docs)}.`);
  if (cards > 0) parts.push(cards === 1 ? 'Die Karte auf 1 Pinnwand geht mit.' : `Die Karten auf ${cards} Pinnwänden gehen mit.`);
  return parts.length > 0 ? parts.join(' ') : 'Lässt sich danach rückgängig machen.';
}
