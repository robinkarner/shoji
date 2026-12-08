// Task or appointment (r13-u6, Auftrag runde13-oberflaeche U-E10; Robin N061 V329: „evenutell auch todo zu normalen termin dann in
// wochenboard etc ohne hakenfeld“, N072 question 11: „ja denk mal durch und setz das gut um“). One item type with one mark
// (`Item.kind`, r13-u5w1): absent = a task with its check, 'event' = an appointment. A new item is a task unless it is created as one
// (r13-g11: „+ Termin“ in a board cell, Umschalt+N; its title freshTitle) – r13-kd4 (KD-E5 A): in the calendar by its place, with a
// clock time an appointment, else a task (calendarCreate createKindAt); otherwise an item becomes an appointment by hand
// (detail card, menu, the details' switch, key K). An appointment is never done: switching to it clears
// `doneAt` in the same undo entry, the D key and „Erledigt“ do nothing to it, „Erledigte ausblenden“ leaves it standing, and an
// appointment of a past day reads slightly quieter (BM-10). Pure TypeScript, deterministic.

import { compareWeeks, isoWeekOf } from './isoWeek';
import type { IsoDate, Item, ItemKind } from './types';

/** What an item is in the UI: a task (with its check) or an appointment. */
export type KindChoice = 'task' | 'event';

/** The item is an appointment (never done, no check). */
export function isEvent(item: Pick<Item, 'kind'>): boolean {
  return item.kind === 'event';
}

/** The item's choice in the switch „Aufgabe · Termin“. */
export function kindOf(item: Pick<Item, 'kind'>): KindChoice {
  return isEvent(item) ? 'event' : 'task';
}

/** The stored value of a choice: a task stores no kind (absent = task, the form every older version knows). */
export function storedKind(choice: KindChoice): ItemKind | undefined {
  return choice === 'event' ? 'event' : undefined;
}

/**
 * The patch that makes `item` the chosen kind – ONE patch, so kind and done change in ONE undo entry (U-E10): to an appointment the
 * done mark goes with it (an appointment is never done, validate EVENT_DONE); back to a task it stays open. R13-KD4-B3: a title
 * still the fresh one of its kind (untouched, freshTitleUntouched) takes the other kind's in the same patch – a new task switched
 * to an appointment reads „Neuer Termin“, not „Neue Aufgabe“. `{}` = nothing to do.
 */
export function kindPatch(item: Pick<Item, 'kind' | 'doneAt' | 'title'>, choice: KindChoice): Partial<Item> {
  if (kindOf(item) === choice) return {};
  const title = freshTitleUntouched(item) ? { title: freshTitle(choice) } : {};
  if (choice === 'task') return { kind: undefined, ...title };
  return item.doneAt ? { kind: 'event', doneAt: undefined, ...title } : { kind: 'event', ...title };
}

/** R13-KD4-B3: the item still bears the title it was created with for its kind („Neue Aufgabe“, „Neuer Termin“; freshTitle). */
export function freshTitleUntouched(item: Pick<Item, 'kind' | 'title'>): boolean {
  return item.title === freshTitle(kindOf(item));
}

/**
 * The title a new item starts with (r13-g11, G11-E5): it says what was created – „Neue Aufgabe“ or „Neuer Termin“; until then
 * every new item read „Neues Element“. Marked in its card, typing replaces it; unchanged it stays.
 */
export function freshTitle(kind: KindChoice): string {
  return kind === 'event' ? 'Neuer Termin' : 'Neue Aufgabe';
}

/**
 * Toast and undo label of a new item (r14-gf17, GF17 requirement 5; Konsistenz K13): it names the kind – „Aufgabe angelegt“,
 * „Termin angelegt“ – instead of „Element angelegt“ („+ Aufgabe“ gave „Element angelegt“).
 */
export function createdLabel(item: Pick<Item, 'kind'>): string {
  return isEvent(item) ? 'Termin angelegt' : 'Aufgabe angelegt';
}

/** The other kind (key K, the menus' „Als Termin“/„Als Aufgabe“). */
export function otherKind(item: Pick<Item, 'kind'>): KindChoice {
  return isEvent(item) ? 'task' : 'event';
}

/** The menu row and button that switch the kind: „Als Termin“ for a task, „Als Aufgabe“ for an appointment. */
export function kindToggleLabel(item: Pick<Item, 'kind'>): string {
  return isEvent(item) ? 'Als Aufgabe' : 'Als Termin';
}

/** Undo label and toast of a switch; it says when a done task lost its check on the way (U6 requirement 3). */
export function kindChangeLabel(item: Pick<Item, 'kind' | 'doneAt'>, choice: KindChoice): string {
  if (choice === 'task') return 'Als Aufgabe';
  return item.doneAt ? 'Als Termin – nicht mehr erledigt' : 'Als Termin';
}

/** The quiet toast of the D key (and of any other way to check) on an appointment (U6 requirement 3). */
export const EVENT_NOT_DONE_TOAST = 'Termine werden nicht abgehakt';

/**
 * Whether checking applies to the item: a task can be done or open again, an appointment never (U-E10: Taste D und „Erledigt“
 * entfallen). An appointment that came with a done mark all the same (an old copy, an import the check let through) stays an
 * appointment: it is not offered to be checked either.
 */
export function canCheck(item: Pick<Item, 'kind'>): boolean {
  return !isEvent(item);
}

/**
 * An appointment of a past day (U6 requirement 3: „Termine vergangener Tage leicht gedämpft“, as BM-10 dims past weeks and days):
 * with a day, the day lies before `today`; without one, its week lies before today's week. Tasks are never „past“ here – a past
 * open task keeps its full voice, it still waits to be done.
 */
export function isPastEvent(item: Pick<Item, 'kind' | 'date' | 'week'>, today: IsoDate): boolean {
  if (!isEvent(item)) return false;
  if (item.date) return item.date < today;
  return compareWeeks(item.week, isoWeekOf(today)) < 0;
}
