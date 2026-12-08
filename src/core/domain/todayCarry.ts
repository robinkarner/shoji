// „holen“ for the compartment „Heute“ (r13-g23, G23-E2; Robin V099, Konzept §12 Nr. 11: „bleiben liegen; Hinweis „n offen aus
// KW 40“ in der Ablage-Zeile, ein Klick holt sie“; V415 „Bleibt in „Heute“ mit Hinweis“; V390 „ergibt nur in akuteller woche
// sinn“): when a new week begins, what stayed open last week stays in its week (G18-E1a: there in a cell without compartments,
// with its day) – nothing lands in the new week by itself. Above „Heute“ of the current week stands the line a project has
// („2 offen aus KW 44 · holen“, the same words: stageCarryLabel, stageFetchToast). „holen“ brings them with today's date to the
// end of „Heute“, one patch per card (one undo entry in the store). Counted and fetched are only open tasks with a date – what
// „Heute“ held –, never an appointment, never a routine's week item (its week is its identity: a move would make weekPlan create a
// second one), never a card without a date, from every earlier week of the board (`firstWeek` = boardFirstWeek).
// A new day writes nothing: the derivation (slots.ts inToday) reads the date and `today` anew.
// carryOf / carryPatchesOf: one entry for both kinds of „holen“, so board, phone and store ask one place.
// Pure TypeScript, deterministic (Plan §4.3 rules 4–5).

import { compareWeeks, isoWeekOf } from './isoWeek';
import { isEvent } from './itemKind';
import { beforeOf } from './moveRules';
import { type SlotColumn, type SlotSource, slotModeOf } from './slots';
import { appendKeys, cellItems, compareBySortKey } from './sortKeys';
import { type StageCarry, stageCarry, stageFetchPatches } from './stages';
import type { Id, IsoDate, IsoWeek, Item, Patch } from './types';

type ItemSet = Readonly<Record<Id, Item>> | readonly Item[];

/** A column of the kind „Heute“ (its kind alone; whether it has its compartment in a week needs `today`, slots.ts cellSlotSource). */
export function isTodaySource(source: SlotSource): boolean {
  return source !== undefined && !Array.isArray(source) && slotModeOf(source as SlotColumn) === 'today';
}

/**
 * Does „holen“ take this card into „Heute“ (G23-E2)? An open task with a date of column `columnId` in an earlier week of the board
 * (`firstWeek` … the week before `currentWeek`), not a routine's week item.
 */
function carriedToday(item: Item, columnId: Id, currentWeek: IsoWeek, firstWeek: IsoWeek): boolean {
  return (
    item.columnId === columnId &&
    item.date !== undefined &&
    item.doneAt === undefined &&
    !isEvent(item) &&
    !item.recurrenceId &&
    compareWeeks(item.week, currentWeek) < 0 &&
    compareWeeks(item.week, firstWeek) >= 0
  );
}

/** The open dated tasks of a „Heute“ column in earlier weeks that „holen“ would bring (undefined = none, or not such a column). */
export function todayCarry(items: ItemSet, columnId: Id, source: SlotSource, currentWeek: IsoWeek, firstWeek: IsoWeek): StageCarry | undefined {
  if (!isTodaySource(source)) return undefined;
  const list = (Array.isArray(items) ? items : Object.values(items)).filter((i: Item) => carriedToday(i, columnId, currentWeek, firstWeek));
  if (list.length === 0) return undefined;
  // oldest week first, each week in board order (a past week's cell has no compartments: its order is the sort key)
  list.sort((a, b) => compareWeeks(a.week, b.week) || compareBySortKey(a, b));
  const weeks: IsoWeek[] = [];
  for (const i of list) if (weeks[weeks.length - 1] !== i.week) weeks.push(i.week);
  return { items: list, weeks };
}

/**
 * „holen“ into „Heute“ (G23-E2): every carried card into the week of `today`, its date `today` (time range and clock time stay, as a
 * drop into „Heute“ keeps them), at the end of the cell – so at the end of „Heute“ – in the order of todayCarry. A reference to a
 * compartment a card may still carry goes (a „Heute“ column stores none, G18-E3). It moves, it never copies: one patch per card.
 */
export function todayFetchPatches(items: ItemSet, carry: StageCarry, today: IsoDate): Patch[] {
  if (carry.items.length === 0) return [];
  const week = isoWeekOf(today);
  const columnId = carry.items[0].columnId;
  const keys = appendKeys(cellItems(items as Record<Id, Item>, week, columnId), carry.items.length);
  return carry.items.map((item, k) => {
    const after: Partial<Item> = { week, date: today, sortKey: keys[k] };
    if (item.slotId !== undefined) after.slotId = undefined;
    return { itemId: item.id, before: beforeOf(item, after), after };
  });
}

/** What „holen“ would bring in this column: a project's open tasks (stageCarry) or „Heute“'s open dated tasks (todayCarry). */
export function carryOf(items: ItemSet, columnId: Id, source: SlotSource, currentWeek: IsoWeek, firstWeek: IsoWeek): StageCarry | undefined {
  return isTodaySource(source) ? todayCarry(items, columnId, source, currentWeek, firstWeek) : stageCarry(items, columnId, source, currentWeek, firstWeek);
}

/** The patches of „holen“ for the kind of `source`: into „Heute“ with today's date, or into the current week in the same stage. */
export function carryPatchesOf(items: ItemSet, carry: StageCarry, source: SlotSource, currentWeek: IsoWeek, today: IsoDate): Patch[] {
  return isTodaySource(source) ? todayFetchPatches(items, carry, today) : stageFetchPatches(items, carry, currentWeek);
}
