// Recurrences and routines in the app store (W2 requirement 1, G2 no. 6; r13-w2): every section and every day entry in memory,
// grouped per series (a change replaces only the touched series' lists, so a card selects its own series narrowly, L-04 – like
// the cards per pinboard in canvasSlice.ts). appStore.ts mixes this slice in and hands it its internals (write chain, undo
// stack, toast, item memory).
//
// ensureRecurringWeeks applies weekPlan (W-E2 mirror, W-E9 creating): after loading (after the first render, in an idle
// moment), on a day change, after a sync and after a rule change – never during a drag (dragBusy.ts: it waits for the drop) and
// never on a keyboard lift's preview. No undo entry (like a sync, G2 no. 4); a start without due changes writes nothing.
// toggleRecurringDay is one user action: the day entry and the week item's mirror in ONE undo entry, written with its rows in
// one transaction (applyChangeSet); undo and redo run through the document slice's one change set (appStore sectionExtra →
// commitRows here).
// r13-w4: skipping and taking back, pausing and resuming, the three ways of deleting a week item and the goal reached – each ONE
// entry through stageEntry (deleted items take their document links and pinboard cards along, removalOf).

import { documentLinkKey } from '@/core/domain/documents';
import { dayLabel, isIsoWeek, isoWeekOf, weekLabel, weekdayLabel } from '@/core/domain/isoWeek';
import { applyPatch } from '@/core/domain/moveRules';
import { canonicalSlotId } from '@/core/domain/slots';
import { isEvent } from '@/core/domain/itemKind';
import { isStageSource, stageDoneFields } from '@/core/domain/stages';
import { appendKey, cellItems } from '@/core/domain/sortKeys';
import type { Column, Id, IsoDate, IsoWeek, Item, ItemDocument, Millis, Patch, Recurrence, RecurrenceDay, RecurrenceGoal, SectionEdit, TimeRange, UndoEntry } from '@/core/domain/types';
import { validateRecurrence, validateRecurrenceDay, validateSeries } from '@/core/domain/validate';
import { documentsStay } from '@/core/domain/viewNames';
import { type DayMove, type DayTime, moveDay, sameDayTime } from '@/core/recurrence/calendarDays';
import { ruleLabel } from '@/core/recurrence/editor';
import {
  cardChangeConcerns,
  editFromCardChange,
  editSeries,
  editSeriesWide,
  followFieldsOf,
  followItems,
  hereOf,
  retitleSections,
  type RuleEdit,
  weekTimeMoves,
} from '@/core/recurrence/editSeries';
import {
  deleteOnlyEntry,
  endAtGoalRows,
  endFromRows,
  goalReachedBy,
  goalSectionOf,
  pauseRows,
  resumeRows,
  skipEntry,
  type SkipTarget,
  skipTargetAt,
  skipTargetOfItem,
  weekStillDue,
} from '@/core/recurrence/exceptions';
import { weekHasPoints } from '@/core/recurrence/face';
import { dayEntryId } from '@/core/recurrence/ids';
import { seriesStats } from '@/core/recurrence/seriesStats';
import { type OtherNotes, seriesNoteRows } from '@/core/recurrence/seriesNote';
import { newSeriesPlan, type RecurrencePattern } from '@/core/recurrence/templates';
import { toggleDay } from '@/core/recurrence/toggleDay';
import { isEmptyPlan, leadTest, planAll, type Series, type SeriesPatch, weekPlan } from '@/core/recurrence/weekPlan';
import type { ChangeSet, Repository } from '@/core/store/repository';
import { basesOf } from '@/core/store/rowMerge';
import { newId } from '@/platform/ids';
import { isDragBusyJs, whenNoDrag } from '@/ui/drag/dragBusy';

import { type CardRemoval, type CardsByCanvas, removalChangeSet, removalSections } from './canvasSlice';

/** Sections and day entries per series; the empty list every series without entries shares (a stable reference). */
export const NO_DAYS: readonly RecurrenceDay[] = Object.freeze([]) as readonly RecurrenceDay[];

export interface RecurrenceState {
  /** Every section of every series by id. A change replaces the map. */
  recurrences: ReadonlyMap<Id, Recurrence>;
  /** Every day entry by id. */
  recurrenceDays: ReadonlyMap<Id, RecurrenceDay>;
  /** The sections of each series (sorted by id); a change replaces only the touched series' list. */
  seriesSections: ReadonlyMap<Id, readonly Recurrence[]>;
  /** The day entries of each series (sorted by id); a change replaces only the touched series' list. */
  seriesDays: ReadonlyMap<Id, readonly RecurrenceDay[]>;
}

export interface RecurrenceActions {
  /**
   * Brings the week items of every series in line (weekPlan, W-E2, W-E9) – memory first, then the repository in the write chain,
   * without an undo entry. Resolves to the number of rows written (0: nothing due – nothing written). During a drag or a
   * keyboard lift it writes nothing and tries again afterwards.
   */
  ensureRecurringWeeks(): Promise<number>;
  /**
   * Checks or unchecks one day of a routine with points (W2 requirement 1: today and past days, never future ones): the day
   * entry and the mirror `doneAt` of its week item in ONE undo entry and a toast with „Rückgängig“ (`toast` false: without).
   * `false` = nothing written (not due, future, no points, unknown series). r13-u8 (R13-U8-B4): `checkOnly` – only a check, never
   * taking one back (the arrow and W of a project card: one stage on, never back); a checked day is then `false` as well.
   */
  toggleRecurringDay(seriesId: Id, date: IsoDate, toast?: boolean, pick?: IsoDate, opts?: { checkOnly?: boolean }): Promise<boolean>;
  /**
   * r13-w5 (W5 requirement 4, W-E10): a routine day of the calendar moved to another day of its week or another place – the move in
   * its day entry (`<seriesId>~<key>`), only this day, without a question; ONE undo entry with the toast „Nur <Tag> geändert“.
   * `false` = nothing written (another week, not allowed, no change).
   */
  moveRecurringDay(seriesId: Id, key: IsoDate, to: DayMove): Promise<boolean>;
  /**
   * r13-w3 (W3 requirement 1): `itemId` becomes a series with `pattern` – the rule (its first section, id = the item's id), the item
   * as the week item of its week and the other weeks (weekPlan), all in ONE undo entry with a toast. `false` = refused (the toast
   * names the reason) or already a series.
   */
  createRecurrence(itemId: Id, pattern: RecurrencePattern, extra?: SeriesExtra): Promise<boolean>;
  /**
   * r13-w3 (W3 requirement 4, W-E6): „Ab hier“ (from `at`) or „Ganze Routine“ – the sections, the changed fields on the week items
   * concerned and what weekPlan creates or removes afterwards, in ONE undo entry with a toast.
   */
  editRecurrence(seriesId: Id, way: 'fromHere' | 'whole', at: IsoDate, edit: RuleEdit, label: string): Promise<boolean>;
  /** r13-w3 (W-E6, no question): „Als Routine zählen“ and the goal on the whole series, one undo entry without a toast. */
  setRecurrenceFields(seriesId: Id, fields: SeriesExtra): Promise<boolean>;
  /**
   * r13-g24 (G24-E1, E3, E5): „Für alle Wochen“ at the week item `itemId` – `note` (trimmed; empty removes it) becomes the series'
   * note on its first section, the item's own note goes, `others` 'replace' removes the other weeks' own notes. ONE undo entry
   * „Kurznotiz für alle Wochen“ over both tables, a toast only with `toast`. `false` = nothing changed, or no week item of an
   * existing series.
   */
  setSeriesNote(itemId: Id, note: string | undefined, others: OtherNotes, toast?: boolean): Promise<boolean>;
  /**
   * r13-w3 (W3 requirement 4, „Nur <Tag>“): the time of one week – a field of the item with one day, moves in the day entries of a
   * week with points. One undo entry with a toast.
   */
  setWeekTime(itemId: Id, time: Pick<Item, 'timeRangeId' | 'start' | 'end'>, label: string): Promise<boolean>;
  /**
   * r13-w3 (W3 requirement 6): „Ab hier übernehmen“ of the toast „Nur diese Woche geändert“ – the change the card got (`before` →
   * `after`) as a rule change „Ab hier“ from here (W-E6). `false` = nothing to take over.
   */
  adoptCardChange(itemId: Id, before: Item, after: Item): Promise<boolean>;
  /**
   * r13-w4 (W4 requirement 3): „Diesen Tag auslassen“ (`skipped` true) or „Zurücknehmen“ at `date` – a point, a cell of the grid,
   * „+ Datum“; x times a week and without a day: its week. One undo entry with a toast; the week item follows (W-E9).
   */
  skipRecurringDay(seriesId: Id, date: IsoDate, skipped: boolean, pick?: IsoDate): Promise<boolean>;
  /**
   * r13-w5 (W5 requirement 3, W-E6): delete one routine day of the calendar – „Nur <Tag>“ (`only`: that day skipped, a done day is
   * history and never skipped), „Ab hier beenden“ (`endFrom`: the series ends the day before `key`, „hier“ = the day clicked) or
   * „Ganze Routine“ (`whole`). One undo entry with a toast.
   */
  deleteRoutineDay(seriesId: Id, key: IsoDate, way: RecurringDeleteWay): Promise<boolean>;
  /**
   * r13-w5 (W5 requirement 4, W-E6): „Ab hier übernehmen“ of the toast after a routine day was moved to another time – that time as
   * the rule's from the day's original date on („Ab hier“). `false` = nothing to take over.
   */
  adoptDayTime(seriesId: Id, key: IsoDate, time: DayTime): Promise<boolean>;
  /** r13-w4: the same in the item's menu – its occurrence (points: today, W-E11). */
  skipRecurringItem(itemId: Id, skipped: boolean): Promise<boolean>;
  /** r13-w4: „×“ of an exception in the section – clears the skip of the entry `key` (a date or a week). */
  unskipRecurrenceKey(seriesId: Id, key: string): Promise<boolean>;
  /** r13-w4 (W-E8, W4 requirement 4): „Pausieren“ from today, optionally to `until` (its last day). One undo entry with a toast. */
  pauseRecurrence(seriesId: Id, until?: IsoDate): Promise<boolean>;
  /** r13-w4 (W-E8): „Fortsetzen“ today. */
  resumeRecurrence(seriesId: Id): Promise<boolean>;
  /**
   * r13-w4 (W-E6, W-E7, W4 requirement 5): delete a week item of a series – „Nur <Tag> / Nur diese Woche“ (`only`: the week skipped
   * as a whole, the item goes, checks stay), „Ab hier beenden“ (`endFrom`) or „Ganze Routine“ (`whole`). One undo entry with a toast.
   */
  deleteRecurring(itemId: Id, way: RecurringDeleteWay): Promise<boolean>;
  /**
   * r13-u12 (U12 requirement 4, G3): the bar's deletion of several chosen cards – ONE undo entry and one toast: ordinary items go
   * with their document links (the documents stay) and pinboard cards, a routine's week item goes for its week only („Nur diese
   * Woche“, the week skipped as a whole – the bar never asks for the three ways). `label` is toast and undo label.
   */
  deleteItemsTogether(itemIds: readonly Id[], label: string): Promise<boolean>;
  /**
   * r13-w4 (W-E5, W4 requirement 6): the check of a routine's week item without points whose series has a goal – the toast „Ziel
   * erreicht“ when this check reaches it, and with „danach beenden“ the end in the same undo entry.
   */
  toggleRoutineItemDone(itemId: Id, toast?: boolean, day?: IsoDate | IsoWeek): Promise<boolean>;
}

/** The three ways of deleting a week item (W-E6). */
export type RecurringDeleteWay = 'only' | 'endFrom' | 'whole';

/** The quiet toast of the action that reaches a goal (W-E5): once, never after a sync. */
export const GOAL_REACHED_TOAST = 'Ziel erreicht';

/** r13-g24 (G24-E3): the undo label of a note taken over „Für alle Wochen“ (the week's own note keeps „Notiz geändert“). */
export const SERIES_NOTE_LABEL = 'Kurznotiz für alle Wochen';

/** The quiet toast after a change at a week item (W-E6 first row) and its button (W3 requirement 6). */
export const ONLY_THIS_WEEK_TOAST = 'Nur diese Woche geändert';
export const ADOPT_FROM_HERE = 'Ab hier übernehmen';

/**
 * The change of an action at ONE week item that W-E6 answers with the toast „Nur diese Woche geändert“: its column, compartment,
 * day or time changed (not only its order, its title or its week). `adoptable`: „Ab hier übernehmen“ can take it over as a rule.
 * r13-u8: a stage of a project (`columns`) is the week item's progress, not its rule – every week begins in the first stage (U8
 * requirement 10) –, so the arrow, W or a drop to another stage keep their own toast („Nach „Do““).
 */
export function cardChangeOf(state: Pick<RecurrenceState, 'seriesSections'> & { today: IsoDate; columns?: readonly Column[] }, before: Record<Id, Item>, after: Record<Id, Item>, ids: readonly Id[]): { itemId: Id; before: Item; after: Item; adoptable: boolean } | undefined {
  let hit: { itemId: Id; before: Item; after: Item; adoptable: boolean } | undefined;
  for (const id of ids) {
    const b = before[id];
    const a = after[id];
    const sid = b?.recurrenceId;
    const sections = sid ? state.seriesSections.get(sid) : undefined;
    const staged = !!b && !!a && b.columnId === a.columnId && isStageSource(state.columns?.find((c) => c.id === b.columnId));
    if (!b || !a || !sections || !cardChangeConcerns(b, staged ? { ...a, slotId: b.slotId } : a)) continue;
    if (hit) return undefined;
    hit = { itemId: id, before: b, after: a, adoptable: editFromCardChange(sections, b, a, hereOf(sections, b, state.today)) !== undefined };
  }
  return hit;
}

/** „Als Routine zählen“ and the goal as the section „Wiederholen“ sets them (the goal's `since` is the day it is set, W-E5). */
export interface SeriesExtra {
  counts?: boolean;
  goal?: Omit<RecurrenceGoal, 'since'> & { since?: IsoDate };
}

type Staged<T> = { done: T } | { write: () => Promise<T> };

/** What the slice needs of the app store (its internals, appStore.ts). */
export interface RecurrenceSliceContext {
  get: () => RecurrenceState & {
    items: Record<Id, Item>;
    columns: readonly Column[];
    timeRanges: readonly TimeRange[];
    today: IsoDate;
    /** r12c/p16b1: documents per item (a week item with one is touched, W-E9). */
    docCountByItem: ReadonlyMap<Id, number>;
    canvasCards: CardsByCanvas;
    keyboardLift?: unknown;
    showToast(text: string, canUndo?: boolean, action?: { label: string; run: () => void }): void;
  };
  /** r13-w3: a pending keyboard lift ends first (its preview would count as the state). */
  settleLift?: () => void;
  set: (partial: Partial<RecurrenceState>) => void;
  repo: () => Repository;
  /** r14-sp: a change set with the store's net (canvasSlice.ts, CanvasSliceContext.persist); false when it waits. */
  persist: (cs: ChangeSet, undo?: UndoEntry) => Promise<boolean>;
  runStaged: <T>(memory: () => Staged<T>) => Promise<T>;
  beginUndo: (entryId: Id) => void;
  /** The entry is in the log already (written with its rows): only onto the stack. */
  pushLogged: (entry: UndoEntry) => Promise<void>;
  actionView: () => Pick<UndoEntry, 'view'>;
  /** Items into memory in one state: new ones, removed ones and field patches (each with its own `updatedAt`). */
  itemRows: (put: readonly Item[], remove: readonly Id[], patches: readonly Patch[]) => void;
  /**
   * r13-w4: what goes with deleted items – their document links (the documents stay in „Editor & Dateien“) and their pinboard cards
   * (the canvas slice's removal: its edits for the entry, its ids for the transaction, its memory step – with the cards'
   * connections, R13-Z0-B7). Optional for older tests.
   */
  removalOf?: (ids: readonly Id[]) => { links: ItemDocument[]; cards?: CardRemoval };
  /** r13-w4: the document slice's memory of links after items went. */
  itemsRemoved?: (ids: readonly Id[]) => void;
}

export interface RecurrenceSliceInternals {
  /** Fresh state after a (re)load. */
  reset(recurrences: readonly Recurrence[], days: readonly RecurrenceDay[]): void;
  /** The memory for rows a sync, an import or an undo/redo wrote (after their transaction). */
  commitRows(cs: Pick<ChangeSet, 'recurrences' | 'deleteRecurrenceIds' | 'recurrenceDays' | 'deleteRecurrenceDayIds'>): void;
  /** ensureRecurringWeeks in the next idle moment, after a running drag (several calls before it runs: one run). */
  scheduleEnsure(): void;
  /**
   * r13-w3 (W3 requirement 5): an action that writes the title of a week item writes it for the whole series – every section and
   * every other week item, in the same undo entry, without a question. r13-u11: its label the same way. undefined = no series'
   * title or label in `patches`.
   */
  titleRows(items: Record<Id, Item>, patches: readonly Patch[], now: Millis): { patches: Patch[]; sections: SectionEdit<Recurrence>[] } | undefined;
  /**
   * r13-u8 (R13-U8-B4): an action of the app store that changes „Erledigt“ of a routine's week item by a stage (a drop into a
   * project's last stage or out of it, the arrow, W, the chip „Stufe“) goes the routine's way. With points in its week: `refuse`
   * (its done mark is the mirror of its points – the caller says ROUTINE_DAYS_TOAST, W-E11). With a goal, on a check: the goal
   * step as toggleRoutineItemDone takes it – `reached` (the toast „Ziel erreicht“), with „danach beenden“ `end`, the whole entry
   * with the end of the series and the action's `patches` (the caller returns it). A change of the kind is no check (an
   * appointment is never done). undefined = no routine's done mark in it. `next` = the items after the action.
   */
  doneRows(items: Record<Id, Item>, next: Record<Id, Item>, ids: readonly Id[], patches: readonly Patch[], label: string): { refuse: true } | { reached: true } | { end: Staged<boolean> } | undefined;
}

const byId = <T extends { id: Id }>(a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function grouped<T extends { id: Id; seriesId: Id }>(rows: Iterable<T>): Map<Id, T[]> {
  const out = new Map<Id, T[]>();
  for (const r of rows) {
    const list = out.get(r.seriesId);
    if (list) list.push(r);
    else out.set(r.seriesId, [r]);
  }
  for (const list of out.values()) list.sort(byId);
  return out;
}

/** The state from whole lists (load). */
export function recurrenceStateOf(recurrences: readonly Recurrence[], days: readonly RecurrenceDay[]): RecurrenceState {
  return {
    recurrences: new Map(recurrences.map((r) => [r.id, r] as const)),
    recurrenceDays: new Map(days.map((d) => [d.id, d] as const)),
    seriesSections: grouped(recurrences),
    seriesDays: grouped(days),
  };
}

/** The state after putting and removing rows: the maps anew, the per-series lists anew only for the series touched. */
export function recurrenceStateWith(state: RecurrenceState, cs: Pick<ChangeSet, 'recurrences' | 'deleteRecurrenceIds' | 'recurrenceDays' | 'deleteRecurrenceDayIds'>): Partial<RecurrenceState> {
  const out: Partial<RecurrenceState> = {};
  if (cs.recurrences?.length || cs.deleteRecurrenceIds?.length) {
    const map = new Map(state.recurrences);
    const touched = new Set<Id>();
    for (const id of cs.deleteRecurrenceIds ?? []) {
      const old = map.get(id);
      if (old) touched.add(old.seriesId);
      map.delete(id);
    }
    for (const r of cs.recurrences ?? []) {
      const old = map.get(r.id);
      if (old) touched.add(old.seriesId);
      touched.add(r.seriesId);
      map.set(r.id, r);
    }
    out.recurrences = map;
    out.seriesSections = regroup(state.seriesSections, map.values(), touched);
  }
  if (cs.recurrenceDays?.length || cs.deleteRecurrenceDayIds?.length) {
    const map = new Map(state.recurrenceDays);
    const touched = new Set<Id>();
    for (const id of cs.deleteRecurrenceDayIds ?? []) {
      const old = map.get(id);
      if (old) touched.add(old.seriesId);
      map.delete(id);
    }
    for (const d of cs.recurrenceDays ?? []) {
      const old = map.get(d.id);
      if (old) touched.add(old.seriesId);
      touched.add(d.seriesId);
      map.set(d.id, d);
    }
    out.recurrenceDays = map;
    out.seriesDays = regroup(state.seriesDays, map.values(), touched);
  }
  return out;
}

function regroup<T extends { id: Id; seriesId: Id }>(before: ReadonlyMap<Id, readonly T[]>, all: Iterable<T>, touched: ReadonlySet<Id>): Map<Id, readonly T[]> {
  const fresh = new Map<Id, T[]>();
  for (const r of all) {
    if (!touched.has(r.seriesId)) continue;
    const list = fresh.get(r.seriesId);
    if (list) list.push(r);
    else fresh.set(r.seriesId, [r]);
  }
  const out = new Map<Id, readonly T[]>(before);
  for (const sid of touched) {
    const list = fresh.get(sid);
    if (list) out.set(sid, list.sort(byId));
    else out.delete(sid);
  }
  return out;
}

/** „Mi 7. Okt“ – the day in a toast and an undo label. */
function dayName(date: IsoDate): string {
  return `${weekdayLabel(date)} ${dayLabel(date)}`;
}

/** „Mi 28.10.“ – the day of W-E6's „Nur <Tag>“. */
export function dayDots(date: IsoDate): string {
  return `${weekdayLabel(date)} ${Number(date.slice(8, 10))}.${Number(date.slice(5, 7))}.`;
}

/** The day entry list with `row` put in (replacing the one with its id). */
/**
 * The week item's mirror of a day's check in a project column (r13-u8, Frühprüfung R13-U8-B3): when the mirror switches the done
 * mark, the card moves as every other check moves it (stageDoneFields: end of the last stage with the way back, reopened into its
 * stored stage, else the last but one) – in the same patch.
 */
function stageMirror(s: { items: Record<Id, Item>; columns: readonly Column[] }, p: Patch): Patch {
  const item = s.items[p.itemId];
  if (!item || !('doneAt' in p.after) || (p.after.doneAt === undefined) === (item.doneAt === undefined)) return p;
  const extra = stageDoneFields(item, s.columns.find((c) => c.id === item.columnId), p.after.doneAt !== undefined, cellItems(s.items, item.week, item.columnId));
  if (Object.keys(extra).length === 0) return p;
  const before: Partial<Item> = { ...p.before };
  if ('slotId' in extra) before.slotId = item.slotId;
  if ('sortKey' in extra) before.sortKey = item.sortKey;
  return { itemId: p.itemId, before, after: { ...p.after, ...extra } };
}

function withDay(days: readonly RecurrenceDay[], row: RecurrenceDay): RecurrenceDay[] {
  return [...days.filter((d) => d.id !== row.id), row];
}

/** What a skip names: „Mi 28.10.“, a week „KW 44“. */
function skipName(target: Pick<SkipTarget, 'scope' | 'week' | 'date' | 'key'>): string {
  return target.scope === 'week' ? weekLabel(target.week) : dayDots(target.date ?? target.key);
}

/**
 * The menu row that takes a skip back (R13-W4-B2): on a day of a week skipped as a whole it takes the whole week back – „KW 41
 * zurücknehmen“; else `plain`.
 */
export function undoSkipLabel(target: Pick<SkipTarget, 'scope' | 'skippedBy'>, plain: string): string {
  return target.scope === 'day' && target.skippedBy !== undefined && isIsoWeek(target.skippedBy) ? `${weekLabel(target.skippedBy)} zurücknehmen` : plain;
}

function keyName(key: string): string {
  return isIsoWeek(key) ? weekLabel(key) : dayDots(key);
}

/** „Nur Mi 28.10.“ – at a week item with points or without a day „Nur diese Woche“ (W-E6). */
export function onlyWayLabel(sections: readonly Recurrence[], item: Pick<Item, 'week' | 'date'>): string {
  return weekHasPoints(sections, item.week) || !item.date ? 'Nur diese Woche' : `Nur ${dayDots(item.date)}`;
}

/** The toast of a deletion (like deleteItem's): the documents that stay in the Markdown editor. */
function deletedToast(label: string, documents: number): string {
  if (documents <= 0) return label;
  return `${label} · ${documentsStay(documents)}`;
}

/** The toast of a check that reaches the goal with „danach beenden“ (W-E5). */
export const GOAL_END_TOAST = 'Ziel erreicht · Routine beendet';

/** Sections after `put` and `remove`, and their undo edits. */
function sectionChange(sections: readonly Recurrence[], put: readonly Recurrence[], remove: readonly Id[]): { next: Recurrence[]; edits: SectionEdit<Recurrence>[] } {
  const byId = new Map(sections.map((r) => [r.id, r] as const));
  const all = new Map(byId);
  for (const r of put) all.set(r.id, r);
  for (const id of remove) all.delete(id);
  const edits: SectionEdit<Recurrence>[] = [...put.map((r) => ({ id: r.id, before: byId.get(r.id) ?? null, after: r })), ...remove.flatMap((id) => (byId.has(id) ? [{ id, before: byId.get(id) as Recurrence, after: null }] : []))];
  return { next: [...all.values()], edits };
}

/**
 * The goal around a check (W-E5, W4 requirement 6): `reached` – this check reaches it (it was not reached before); with „danach
 * beenden“ `end` – the sections that end the series today, for the same entry. undefined: no goal, or not reached by it.
 */
function goalStep(sections: readonly Recurrence[], daysBefore: readonly RecurrenceDay[], daysAfter: readonly RecurrenceDay[], itemsBefore: readonly Item[], itemsAfter: readonly Item[], today: IsoDate): { reached: true; end?: { next: Recurrence[]; edits: SectionEdit<Recurrence>[] } } | undefined {
  if (!sections.some((r) => r.counts && r.goal)) return undefined;
  const before = seriesStats(sections, daysBefore, itemsBefore, today).goal;
  const after = seriesStats(sections, daysAfter, itemsAfter, today).goal;
  if (!goalReachedBy(before, after)) return undefined;
  if (goalSectionOf(sections, today)?.goal?.atGoal !== 'end') return { reached: true };
  const rows = endAtGoalRows(sections, today, Date.now());
  return rows ? { reached: true, end: sectionChange(sections, rows.put, rows.remove) } : { reached: true };
}

/**
 * Label of a toggle: today „Erledigt“/„Wieder offen“ (like every card), another day „Nachgetragen: Mi 7. Okt“/„Wieder offen: …“;
 * a week (a pattern without a day, R13-W4-B1) the same with „KW 40“, the current week like today.
 */
export function dayToggleLabel(date: IsoDate | IsoWeek, today: IsoDate, done: boolean): string {
  const week = isIsoWeek(date);
  if (week ? date === isoWeekOf(today) : date === today) return done ? 'Erledigt' : 'Wieder offen';
  const name = week ? weekLabel(date) : dayName(date);
  return done ? `Nachgetragen: ${name}` : `Wieder offen: ${name}`;
}

/** Toast of the D key and the menu on a routine card whose today is not due (W-E11). */
export const ROUTINE_DAYS_TOAST = 'Tage hakst du über die Punkte ab';

/** Toast when a week item with points should leave its week (W-E10): it springs back. */
export const ROUTINE_WEEK_TOAST = 'Einzelne Tage verschiebst du im Kalender';

/**
 * Does `item` stay in its week (W-E10)? The week item of a routine with points: its column, compartment and order are free, its
 * week is not (single days move in the calendar). An item with one due day or none moves freely, also into another week.
 */
export function weekLocked(state: Pick<RecurrenceState, 'seriesSections'>, item: Pick<Item, 'recurrenceId' | 'week'> | undefined): boolean {
  const sid = item?.recurrenceId;
  if (!sid) return false;
  const sections = state.seriesSections.get(sid);
  return !!sections && weekHasPoints(sections, item.week);
}

/** Would the change from `before` to `after` move a week-locked item into another week (W-E10)? `ids` = the changed items. */
export function movesLockedWeek(state: Pick<RecurrenceState, 'seriesSections'>, before: Record<Id, Item>, after: Record<Id, Item>, ids: readonly Id[]): boolean {
  for (const id of ids) {
    const b = before[id];
    const a = after[id];
    if (b && a && a.week !== b.week && weekLocked(state, b)) return true;
  }
  return false;
}

/** Runs `fn` in an idle moment (web: requestIdleCallback with a deadline; elsewhere the next macrotask). */
function onIdle(fn: () => void): void {
  const ric = (globalThis as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
  if (typeof ric === 'function') ric(fn, { timeout: 1000 });
  else setTimeout(fn, 0);
}

/** A keyboard lift ends within seconds; the creation waits that long before it looks again. */
const LIFT_RETRY_MS = 500;

export function createRecurrenceSlice(ctx: RecurrenceSliceContext): { state: RecurrenceState; actions: RecurrenceActions; internals: RecurrenceSliceInternals } {
  const { get, set } = ctx;
  let scheduled = false;

  /** Every series to plan: those with sections and those whose week items lost their rule (they become ordinary items). */
  const seriesToPlan = (): Series[] => {
    const s = get();
    const list: Series[] = [];
    for (const [seriesId, sections] of s.seriesSections) list.push({ seriesId, sections, days: s.seriesDays.get(seriesId) ?? NO_DAYS });
    const orphans = new Set<Id>();
    for (const it of Object.values(s.items)) if (it.recurrenceId && !s.seriesSections.has(it.recurrenceId)) orphans.add(it.recurrenceId);
    for (const seriesId of [...orphans].sort()) list.push({ seriesId, sections: [], days: s.seriesDays.get(seriesId) ?? NO_DAYS });
    return list;
  };

  /** Items with a document or a pinboard card (touched, W-E9). */
  const linkedTest = (): ((id: Id) => boolean) => {
    const s = get();
    const onCards = new Set<Id>();
    for (const cards of s.canvasCards.values()) for (const c of cards.values()) if (c.kind === 'item') onCards.add(c.refId);
    return (id) => (s.docCountByItem.get(id) ?? 0) > 0 || onCards.has(id);
  };

  const internals: RecurrenceSliceInternals = {
    reset(recurrences, days) {
      set(recurrenceStateOf(recurrences, days));
    },
    commitRows(cs) {
      const next = recurrenceStateWith(get(), cs);
      if (Object.keys(next).length) set(next);
      // a rule that changed (undo or redo of a rule change, an import): its week items follow (W-E9 „nach jeder Regeländerung“)
      if (cs.recurrences?.length || cs.deleteRecurrenceIds?.length) internals.scheduleEnsure();
    },
    scheduleEnsure() {
      if (scheduled) return;
      scheduled = true;
      onIdle(() =>
        whenNoDrag(() => {
          scheduled = false;
          void actions.ensureRecurringWeeks().catch(() => undefined);
        }),
      );
    },
    titleRows(items, patches, now) {
      const s = get();
      const out: { patches: Patch[]; sections: SectionEdit<Recurrence>[] } = { patches: [], sections: [] };
      const inAction = new Set(patches.map((p) => p.itemId));
      const done = new Set<Id>();
      for (const p of patches) {
        const title = p.after.title;
        const sid = items[p.itemId]?.recurrenceId;
        if (typeof title !== 'string' || !sid || done.has(sid)) continue;
        const sections = s.seriesSections.get(sid);
        if (!sections) continue;
        done.add(sid);
        for (const r of retitleSections(sections, title, now)) out.sections.push({ id: r.id, before: sections.find((x) => x.id === r.id) ?? null, after: r });
        for (const it of Object.values(items)) {
          if (it.recurrenceId !== sid || inAction.has(it.id) || it.title === title) continue;
          out.patches.push({ itemId: it.id, before: { title: it.title }, after: { title } });
        }
      }
      // r13-u11: the label of a week item belongs to its series like its title – every section and every other week item
      const labelled = new Set<Id>();
      for (const p of patches) {
        if (!('labelId' in p.after)) continue;
        const labelId = p.after.labelId;
        const sid = items[p.itemId]?.recurrenceId;
        if (!sid || labelled.has(sid)) continue;
        const sections = s.seriesSections.get(sid);
        if (!sections) continue;
        labelled.add(sid);
        for (const r of sections) {
          if (r.labelId === labelId) continue;
          const prior = out.sections.find((e) => e.id === r.id);
          const base = prior?.after ?? r;
          const after: Recurrence = { ...base, updatedAt: now };
          if (labelId === undefined) delete after.labelId;
          else after.labelId = labelId;
          if (prior) prior.after = after;
          else out.sections.push({ id: r.id, before: r, after });
        }
        for (const it of Object.values(items)) {
          if (it.recurrenceId !== sid || inAction.has(it.id) || it.labelId === labelId) continue;
          out.patches.push({ itemId: it.id, before: { labelId: it.labelId }, after: { labelId } });
        }
      }
      return out.sections.length || out.patches.length ? out : undefined;
    },
    doneRows(items, next, ids, patches, label) {
      const s = get();
      let reached = false;
      for (const id of ids) {
        const b = items[id];
        const a = next[id];
        const sid = b?.recurrenceId;
        if (!b || !a || !sid || isEvent(b) || isEvent(a) || (b.doneAt === undefined) === (a.doneAt === undefined)) continue;
        const sections = s.seriesSections.get(sid);
        if (!sections) continue;
        if (weekHasPoints(sections, b.week)) return { refuse: true };
        // reopening touches no goal (toggleRoutineItemDone alike: the goal step only on a check)
        if (a.doneAt === undefined) continue;
        const days = s.seriesDays.get(sid) ?? NO_DAYS;
        const own = Object.values(items).filter((i) => i.recurrenceId === sid);
        const goal = goalStep(sections, days, days, own, own.map((i) => next[i.id] ?? i), s.today);
        if (goal?.end) {
          const rows = seriesRows(sid, goal.end.next, () => [], patches as SeriesPatch[]);
          return { end: stageEntry({ label, sections: goal.end.edits, ...rows, toast: true, toastText: () => GOAL_END_TOAST }) };
        }
        if (goal) reached = true;
      }
      return reached ? { reached: true } : undefined;
    },
  };

  /** The column as the compartments read it, and the linked items (W-E9), for weekPlan and followItems. */
  const planOptions = (now: Millis) => {
    const columns = get().columns;
    return { now, slotsOf: (cid: Id) => columns.find((c) => c.id === cid), isLinked: linkedTest() };
  };

  /** A reason when a section or the series breaks the rules (validateRecurrence, validateSeries); undefined = fine. */
  const sectionProblem = (put: readonly Recurrence[], all: readonly Recurrence[]): string | undefined => {
    const s = get();
    for (const r of put) {
      const errors = validateRecurrence(r, { columns: s.columns, timeRanges: s.timeRanges });
      if (errors.length) return errors.map((e) => e.message).join(', ');
    }
    const series = validateSeries(all);
    return series.length ? series.map((e) => e.message).join(', ') : undefined;
  };

  /** One patch per item from several lists (the earlier `before` of a field wins, the later `after`). */
  const mergePatches = (items: Record<Id, Item>, lists: readonly (readonly SeriesPatch[])[]): Patch[] => {
    const byItem = new Map<Id, Patch>();
    for (const list of lists) {
      for (const p of list) {
        const item = items[p.itemId];
        if (!item) continue;
        const prior = byItem.get(p.itemId);
        if (!prior) {
          const before: Partial<Item> = {};
          for (const k of Object.keys(p.after) as (keyof Item)[]) (before as Record<string, unknown>)[k] = item[k];
          byItem.set(p.itemId, { itemId: p.itemId, before, after: { ...p.after } });
          continue;
        }
        for (const k of Object.keys(p.after) as (keyof Item)[]) {
          if (!(k in prior.before)) (prior.before as Record<string, unknown>)[k] = item[k];
          (prior.after as Record<string, unknown>)[k] = p.after[k];
        }
      }
    }
    return [...byItem.values()];
  };

  /** Items with field patches applied (weekPlan reads the state after the change). */
  const withPatches = (items: Record<Id, Item>, patches: readonly Patch[]): Record<Id, Item> => {
    if (patches.length === 0) return items;
    const out = { ...items };
    for (const p of patches) if (out[p.itemId]) out[p.itemId] = applyPatch(out[p.itemId], p.after);
    return out;
  };

  interface EntryParts {
    label: string;
    sections: SectionEdit<Recurrence>[];
    days?: SectionEdit<RecurrenceDay>[];
    patches: Patch[];
    created: Item[];
    removed: Item[];
    toast: boolean;
    /** r13-w4: the toast's text when it is not the label (a deletion names the documents that stay, „Ziel erreicht“). */
    toastText?: (links: number) => string;
    /** r13-w5: the toast's second button (`Ab hier übernehmen` after a routine day moved to another time). */
    toastAction?: { label: string; run: () => void };
  }

  /**
   * ONE undo entry for a W3 or W4 action (G2 no. 4): field patches, the items weekPlan creates (existence patches) and removes, the
   * sections and day entries – memory first, then one transaction with the entry (applyChangeSet), then the stack. r13-w4: removed
   * items take their document links (sections of the entry, the documents stay) and pinboard cards along, like deleteItem.
   */
  const stageEntry = (parts: EntryParts): Staged<boolean> => {
    const s = get();
    const at: Millis = Date.now();
    const fieldPatches = parts.patches.map((p) => ({ itemId: p.itemId, before: { ...p.before, updatedAt: s.items[p.itemId]?.updatedAt }, after: { ...p.after, updatedAt: at } }));
    const creations: Patch[] = parts.created.map((it) => ({ itemId: it.id, before: { id: undefined }, after: { ...it } }));
    const removals: Patch[] = parts.removed.map((it) => ({ itemId: it.id, before: { ...it }, after: { id: undefined } }));
    const entry: UndoEntry = { id: newId(), at, label: parts.label, patches: [...creations, ...fieldPatches, ...removals], ...ctx.actionView() };
    if (parts.sections.length) entry.recurrences = parts.sections;
    if (parts.days?.length) entry.recurrenceDays = parts.days;
    const removedIds = parts.removed.map((it) => it.id);
    const removal = removedIds.length && ctx.removalOf ? ctx.removalOf(removedIds) : undefined;
    const links = removal?.links ?? [];
    if (links.length) entry.documentLinks = links.map((l) => ({ id: documentLinkKey(l), before: l, after: null }));
    // the items' cards and (R13-Z0-B7) their connections
    if (removal?.cards?.edits.length) Object.assign(entry, removalSections(removal.cards));
    ctx.beginUndo(entry.id);
    const puts = parts.sections.flatMap((e) => (e.after ? [e.after] : []));
    const gone = parts.sections.flatMap((e) => (e.after ? [] : [e.id]));
    const dayPuts = (parts.days ?? []).flatMap((e) => (e.after ? [e.after] : []));
    const dayGone = (parts.days ?? []).flatMap((e) => (e.after ? [] : [e.id]));
    const next = recurrenceStateWith(s, { recurrences: puts, deleteRecurrenceIds: gone, recurrenceDays: dayPuts, deleteRecurrenceDayIds: dayGone });
    if (Object.keys(next).length) set(next);
    ctx.itemRows(parts.created, removedIds, fieldPatches);
    if (removedIds.length) ctx.itemsRemoved?.(removedIds);
    removal?.cards?.commit();
    const cs: ChangeSet = {};
    if (parts.created.length) cs.items = parts.created;
    if (removedIds.length) cs.deleteItemIds = removedIds;
    if (fieldPatches.length) cs.itemPatches = fieldPatches;
    if (puts.length) cs.recurrences = puts;
    if (gone.length) cs.deleteRecurrenceIds = gone;
    if (dayPuts.length) cs.recurrenceDays = dayPuts;
    if (dayGone.length) cs.deleteRecurrenceDayIds = dayGone;
    if (removal?.cards?.ids.length) Object.assign(cs, removalChangeSet(removal.cards));
    // r14-w1 (W1-2): changed sections and day entries go field by field onto the stored rows (another tab's fields stay)
    const sectionBases = basesOf(parts.sections);
    const dayBases = basesOf(parts.days);
    if (sectionBases.length || dayBases.length) cs.before = { ...(sectionBases.length ? { recurrences: sectionBases } : {}), ...(dayBases.length ? { recurrenceDays: dayBases } : {}) };
    return {
      write: async () => {
        // r14-sp: refused twice, the series stays on screen and waits for „Erneut versuchen“ – no entry, the hint instead
        if (!(await ctx.persist(cs, entry))) return true;
        await ctx.pushLogged(entry);
        if (parts.toast) get().showToast(parts.toastText ? parts.toastText(links.length) : parts.label, true, parts.toastAction);
        return true;
      },
    };
  };

  /**
   * The rows of a series after its sections changed: the fields that follow, then weekPlan (W-E9) on that state. r13-w4: `days` –
   * the day entries after the action (default: as they are); `without` – items the action removes itself (weekPlan plans without
   * them).
   */
  const seriesRows = (seriesId: Id, sections: readonly Recurrence[], follow: (items: readonly Item[], now: Millis) => SeriesPatch[], first: SeriesPatch[] = [], more: { days?: readonly RecurrenceDay[]; without?: readonly Id[] } = {}) => {
    const s = get();
    const now: Millis = Date.now();
    // the other series lead their cells as they stand, this one with its new sections (R13-W2-B7)
    const others = [...s.seriesSections].filter(([id]) => id !== seriesId).map(([id, list]) => ({ seriesId: id, sections: list }));
    const opts = { ...planOptions(now), leads: leadTest([...others, { seriesId, sections }]) };
    let start = s.items;
    if (more.without?.length) {
      start = { ...s.items };
      for (const id of more.without) delete start[id];
    }
    const base = withPatches(start, first as Patch[]);
    const followed = follow(Object.values(base), now);
    const afterFollow = withPatches(base, followed as Patch[]);
    const plan = weekPlan({ seriesId, sections, days: more.days ?? s.seriesDays.get(seriesId) ?? NO_DAYS }, Object.values(afterFollow), s.today, opts);
    const patches = mergePatches(s.items, [first, followed, plan.itemPatches.filter((p) => !plan.deleteItemIds.includes(p.itemId))]).filter((p) => !plan.deleteItemIds.includes(p.itemId));
    const removed = plan.deleteItemIds.flatMap((id) => (s.items[id] ? [s.items[id]] : []));
    // an item the follow patched and weekPlan removed goes as it was (its undo brings it back as it stood)
    return { patches, created: plan.items, removed };
  };

  const refuse = (reason: string): Staged<boolean> => {
    get().showToast(`Nicht gespeichert: ${reason}`);
    return { done: false };
  };

  const actions: RecurrenceActions = {
    ensureRecurringWeeks() {
      return ctx.runStaged<number>(() => {
        const s = get();
        // never under a moving card or a keyboard lift's preview: afterwards (G2 no. 5)
        if (isDragBusyJs()) {
          internals.scheduleEnsure();
          return { done: 0 };
        }
        if (s.keyboardLift) {
          setTimeout(() => internals.scheduleEnsure(), LIFT_RETRY_MS);
          return { done: 0 };
        }
        const list = seriesToPlan();
        if (list.length === 0) return { done: 0 };
        const now: Millis = Date.now();
        // the column as the compartments read it (its compartments and their kind, U5 requirement 2)
        const columns = s.columns;
        const plan = planAll(list, Object.values(s.items), s.today, { now, slotsOf: (cid) => columns.find((c) => c.id === cid), isLinked: linkedTest() });
        if (isEmptyPlan(plan)) return { done: 0 };
        const patches = plan.itemPatches as Patch[];
        ctx.itemRows(plan.items, plan.deleteItemIds, patches);
        const rows = plan.items.length + plan.deleteItemIds.length + patches.length;
        return {
          write: async () => {
            // r14-sp: with the net (no entry here either); refused twice, the week items wait for „Erneut versuchen“
            // r14-w1: guarded – a week item another tab created meanwhile stays (same id), a field it changed since too
            await ctx.persist({ items: plan.items, deleteItemIds: plan.deleteItemIds, itemPatches: patches, guarded: true });
            return rows;
          },
        };
      });
    },

    toggleRecurringDay(seriesId, date, toast = true, pick, opts) {
      return ctx.runStaged<boolean>(() => {
        const s = get();
        const sections = s.seriesSections.get(seriesId);
        if (!sections) return { done: false };
        const at: Millis = Date.now();
        const own = Object.values(s.items).filter((i) => i.recurrenceId === seriesId);
        const days = s.seriesDays.get(seriesId) ?? NO_DAYS;
        const t = toggleDay({ seriesId, sections, days }, own, date, s.today, at, pick);
        if (!t || (opts?.checkOnly && !t.done)) return { done: false };
        const label = dayToggleLabel(date, s.today, t.done);
        const patches: Patch[] = t.mirror ? [stageMirror(s, { itemId: t.mirror.itemId, before: t.mirror.before, after: t.mirror.after })] : [];
        // r13-w4 (W-E5, W4 requirement 6): this check reaches the goal – the toast once; „danach beenden“ ends in this entry
        const nextDays = withDay(days, t.entry.after);
        const goal = t.done ? goalStep(sections, days, nextDays, own, own, s.today) : undefined;
        if (goal?.end) {
          const rows = seriesRows(seriesId, goal.end.next, () => [], t.mirror ? [t.mirror] : [], { days: nextDays });
          return stageEntry({ label, sections: goal.end.edits, days: [t.entry], ...rows, toast: true, toastText: () => GOAL_END_TOAST });
        }
        const entry: UndoEntry = { id: newId(), at, label, patches, recurrenceDays: [t.entry], ...ctx.actionView() };
        ctx.beginUndo(entry.id);
        set(recurrenceStateWith(s, { recurrenceDays: [t.entry.after] }));
        if (patches.length) ctx.itemRows([], [], patches);
        const cs: ChangeSet = { recurrenceDays: [t.entry.after] };
        if (patches.length) cs.itemPatches = patches;
        // r14-w1 (W1-2): a day entry that was there goes field by field onto the stored row
        if (t.entry.before) cs.before = { recurrenceDays: [t.entry.before] };
        return {
          write: async () => {
            // r14-sp: with the net (as stageEntry)
            if (!(await ctx.persist(cs, entry))) return true;
            await ctx.pushLogged(entry);
            if (toast || goal?.reached) get().showToast(goal?.reached ? GOAL_REACHED_TOAST : label, true);
            return true;
          },
        };
      });
    },

    createRecurrence(itemId, pattern, extra = {}) {
      return ctx.runStaged<boolean>(() => {
        ctx.settleLift?.();
        const s = get();
        const item = s.items[itemId];
        if (!item || item.recurrenceId) return { done: false };
        const now: Millis = Date.now();
        const goal = extra.counts && extra.goal ? { ...extra.goal, since: extra.goal.since ?? s.today } : undefined;
        const { section, itemAfter } = newSeriesPlan(item, pattern, { now, counts: extra.counts, goal });
        const problem = sectionProblem([section], [section]);
        if (problem) return refuse(problem);
        // the item's compartment as its new date gives it (a weekday compartment follows the day, r12s/p13)
        if ('date' in itemAfter) {
          const column = s.columns.find((c) => c.id === item.columnId);
          const slotId = canonicalSlotId(itemAfter.date, column, item.slotId);
          if (slotId !== item.slotId) itemAfter.slotId = slotId;
        }
        // a start in another week takes the item there, at the end of its cell (I8)
        if (itemAfter.week) itemAfter.sortKey = appendKey(cellItems(s.items, itemAfter.week, item.columnId, item.id));
        const first: SeriesPatch[] = [{ itemId, before: {}, after: itemAfter }];
        const rows = seriesRows(item.id, [section], () => [], first);
        return stageEntry({ label: `Wiederholung: ${ruleLabel(section)}`, sections: [{ id: section.id, before: null, after: section }], ...rows, toast: true });
      });
    },

    editRecurrence(seriesId, way, at, edit, label) {
      return ctx.runStaged<boolean>(() => {
        ctx.settleLift?.();
        const s = get();
        const sections = s.seriesSections.get(seriesId);
        if (!sections) return { done: false };
        const now: Millis = Date.now();
        const result = editSeries(sections, way, at, edit, now);
        if (result?.error) return refuse(result.error);
        if (!result || result.put.length === 0) return { done: false };
        const byId = new Map(sections.map((r) => [r.id, r] as const));
        const all = new Map(byId);
        for (const r of result.put) all.set(r.id, r);
        // sections a later start of the whole series leaves behind (R13-W3-B5): gone in the same entry
        for (const id of result.remove) all.delete(id);
        const next = [...all.values()];
        const problem = sectionProblem(result.put, next);
        if (problem) return refuse(problem);
        const fields = followFieldsOf(edit);
        const fromWeek = way === 'whole' ? undefined : isoWeekOf(result.from);
        const rows = seriesRows(seriesId, next, (items, t) => followItems(next, items, fromWeek, fields, planOptions(t)));
        const edits: SectionEdit<Recurrence>[] = [
          ...result.put.map((r) => ({ id: r.id, before: byId.get(r.id) ?? null, after: r })),
          ...result.remove.flatMap((id) => {
            const before = byId.get(id);
            return before ? [{ id, before, after: null }] : [];
          }),
        ];
        return stageEntry({ label, sections: edits, ...rows, toast: true });
      });
    },

    setSeriesNote(itemId, note, others, toast = false) {
      return ctx.runStaged<boolean>(() => {
        ctx.settleLift?.();
        const s = get();
        const item = s.items[itemId];
        const sid = item?.recurrenceId;
        const sections = sid ? s.seriesSections.get(sid) : undefined;
        const first = sid ? s.recurrences.get(sid) : undefined;
        if (!item || !sid || !sections || !first || first.seriesId !== sid) return { done: false };
        const rows = seriesNoteRows(first, Object.values(s.items), itemId, note, others, Date.now());
        if (!rows) return { done: false };
        const section = rows.section;
        const next = section ? sections.map((r) => (r.id === sid ? section : r)) : sections;
        const problem = section ? sectionProblem([section], next) : undefined;
        if (problem) return refuse(problem);
        // a week item that loses its own note may now be untouched (G24-E6): weekPlan in the same entry, so one undo brings it back
        const planned = seriesRows(sid, next, () => [], rows.patches);
        return stageEntry({ label: SERIES_NOTE_LABEL, sections: section ? [{ id: sid, before: first, after: section }] : [], ...planned, toast });
      });
    },

    setRecurrenceFields(seriesId, fields) {
      return ctx.runStaged<boolean>(() => {
        const s = get();
        const sections = s.seriesSections.get(seriesId);
        if (!sections) return { done: false };
        const now: Millis = Date.now();
        const goal: RecurrenceGoal | undefined = fields.goal ? { ...fields.goal, since: fields.goal.since ?? s.today } : undefined;
        const wide: Partial<Pick<Recurrence, 'counts' | 'goal'>> = {};
        if ('counts' in fields) wide.counts = fields.counts;
        if ('goal' in fields) wide.goal = goal;
        const put = editSeriesWide(sections, wide, now);
        if (put.length === 0) return { done: false };
        const all = new Map(sections.map((r) => [r.id, r] as const));
        const byId = new Map(all);
        for (const r of put) all.set(r.id, r);
        const problem = sectionProblem(put, [...all.values()]);
        if (problem) return refuse(problem);
        const label = 'counts' in fields ? (fields.counts ? 'Zählt als Routine' : 'Zählt nicht mehr als Routine') : goal ? `Ziel: ${goal.target}` : 'Ziel entfernt';
        return stageEntry({ label, sections: put.map((r) => ({ id: r.id, before: byId.get(r.id) ?? null, after: r })), patches: [], created: [], removed: [], toast: false });
      });
    },

    setWeekTime(itemId, time, label) {
      return ctx.runStaged<boolean>(() => {
        ctx.settleLift?.();
        const s = get();
        const item = s.items[itemId];
        const sid = item?.recurrenceId;
        const sections = sid ? s.seriesSections.get(sid) : undefined;
        if (!item || !sid || !sections) return { done: false };
        const now: Millis = Date.now();
        if (weekHasPoints(sections, item.week)) {
          const days = s.seriesDays.get(sid) ?? NO_DAYS;
          const moves = weekTimeMoves(sections, days, item.week, time, now);
          if (moves.length === 0) return { done: false };
          const byId = new Map(days.map((d) => [d.id, d] as const));
          return stageEntry({ label, sections: [], days: moves.map((d) => ({ id: d.id, before: byId.get(d.id) ?? null, after: d })), patches: [], created: [], removed: [], toast: true });
        }
        if (!item.date) return { done: false };
        const after: Partial<Item> = { timeRangeId: time.timeRangeId, start: time.timeRangeId ? undefined : time.start, end: time.timeRangeId ? undefined : time.end };
        if (after.timeRangeId === item.timeRangeId && after.start === item.start && after.end === item.end) return { done: false };
        return stageEntry({ label, sections: [], patches: mergePatches(s.items, [[{ itemId, before: {}, after }]]), created: [], removed: [], toast: true });
      });
    },

    adoptCardChange(itemId, before, after) {
      const sid = before.recurrenceId;
      const sections = sid ? get().seriesSections.get(sid) : undefined;
      if (!sid || !sections) return Promise.resolve(false);
      const taken = editFromCardChange(sections, before, after, hereOf(sections, before, get().today));
      if (!taken) return Promise.resolve(false);
      return actions.editRecurrence(sid, 'fromHere', taken.at, taken.edit, 'Ab hier übernommen');
    },

    moveRecurringDay(seriesId, key, to) {
      return ctx.runStaged<boolean>(() => {
        const s = get();
        const sections = s.seriesSections.get(seriesId);
        if (!sections) return { done: false };
        const moved = moveDay({ seriesId, sections, days: s.seriesDays.get(seriesId) ?? NO_DAYS }, key, to, Date.now());
        if (!moved) return { done: false };
        const { ruleTime: rule, ...m } = moved;
        const errors = validateRecurrenceDay(m.after);
        if (errors.length) return refuse(errors.map((e) => e.message).join(', '));
        // W-E6: a day at another time than its rule's offers „Ab hier übernehmen“ for that time (a move to another day only does not)
        const adopt = to.time.kind !== 'allDay' && !sameDayTime(to.time, rule) ? { label: ADOPT_FROM_HERE, run: () => void actions.adoptDayTime(seriesId, key, to.time) } : undefined;
        return stageEntry({ label: `Nur ${dayDots(key)} geändert`, sections: [], days: [m], patches: [], created: [], removed: [], toast: true, toastAction: adopt });
      });
    },

    adoptDayTime(seriesId, key, time) {
      const sections = get().seriesSections.get(seriesId);
      if (!sections || time.kind === 'allDay') return Promise.resolve(false);
      const change = time.kind === 'range' ? { timeRangeId: time.timeRangeId, start: undefined, end: undefined } : { timeRangeId: undefined, start: time.start, end: time.end };
      return actions.editRecurrence(seriesId, 'fromHere', key, { change }, 'Ab hier übernommen');
    },

    deleteRoutineDay(seriesId, key, way) {
      return ctx.runStaged<boolean>(() => {
        ctx.settleLift?.();
        const s = get();
        const sections = s.seriesSections.get(seriesId);
        if (!sections) return { done: false };
        const days = s.seriesDays.get(seriesId) ?? NO_DAYS;
        const series: Series = { seriesId, sections, days };
        const routine = sections.some((r) => r.counts) ? 'Routine' : 'Wiederholung';
        if (way === 'whole') return stageWholeDelete(series, routine);
        if (way === 'endFrom') return stageEndFrom(series, key, routine);
        // „Nur <Tag>“: the occurrence skipped where it lies now (deleting one occurrence is its exception, W-E7)
        const at = days.find((d) => d.id === dayEntryId(seriesId, key))?.movedDate ?? key;
        return stageSkip(series, skipTargetAt(series, Object.values(s.items), at, key), true);
      });
    },

    skipRecurringDay(seriesId, date, skipped, pick) {
      return ctx.runStaged<boolean>(() => {
        const s = get();
        const sections = s.seriesSections.get(seriesId);
        if (!sections) return { done: false };
        const series: Series = { seriesId, sections, days: s.seriesDays.get(seriesId) ?? NO_DAYS };
        return stageSkip(series, skipTargetAt(series, Object.values(s.items), date, pick), skipped);
      });
    },

    skipRecurringItem(itemId, skipped) {
      return ctx.runStaged<boolean>(() => {
        const s = get();
        const item = s.items[itemId];
        const sid = item?.recurrenceId;
        const sections = sid ? s.seriesSections.get(sid) : undefined;
        if (!item || !sid || !sections) return { done: false };
        const series: Series = { seriesId: sid, sections, days: s.seriesDays.get(sid) ?? NO_DAYS };
        return stageSkip(series, skipTargetOfItem(series, Object.values(s.items), item, s.today), skipped);
      });
    },

    unskipRecurrenceKey(seriesId, key) {
      return ctx.runStaged<boolean>(() => {
        const s = get();
        const sections = s.seriesSections.get(seriesId);
        if (!sections) return { done: false };
        const days = s.seriesDays.get(seriesId) ?? NO_DAYS;
        const edit = skipEntry({ seriesId, days }, key, false, Date.now());
        if (!edit) return { done: false };
        const rows = seriesRows(seriesId, sections, () => [], [], { days: withDay(days, edit.after) });
        return stageEntry({ label: `Zurückgenommen: ${keyName(key)}`, sections: [], days: [edit], ...rows, toast: true });
      });
    },

    pauseRecurrence(seriesId, until) {
      return ctx.runStaged<boolean>(() => {
        ctx.settleLift?.();
        const s = get();
        const sections = s.seriesSections.get(seriesId);
        if (!sections) return { done: false };
        const result = pauseRows(sections, s.today, until, Date.now());
        if ('error' in result) return refuse(result.error);
        const label = until ? `Pausiert bis ${dayName(until)}` : 'Pausiert';
        return stageSections(seriesId, sections, result.put, [], label);
      });
    },

    resumeRecurrence(seriesId) {
      return ctx.runStaged<boolean>(() => {
        ctx.settleLift?.();
        const s = get();
        const sections = s.seriesSections.get(seriesId);
        if (!sections) return { done: false };
        const put = resumeRows(sections, s.today, Date.now());
        if (!put) return refuse('Danach ist nichts mehr fällig.');
        return stageSections(seriesId, sections, put, [], 'Fortgesetzt');
      });
    },

    deleteRecurring(itemId, way) {
      return ctx.runStaged<boolean>(() => {
        ctx.settleLift?.();
        const s = get();
        const item = s.items[itemId];
        const sid = item?.recurrenceId;
        const sections = sid ? s.seriesSections.get(sid) : undefined;
        if (!item || !sid || !sections) return { done: false };
        const days = s.seriesDays.get(sid) ?? NO_DAYS;
        const series: Series = { seriesId: sid, sections, days };
        const routine = sections.some((r) => r.counts) ? 'Routine' : 'Wiederholung';
        const now: Millis = Date.now();
        if (way === 'whole') return stageWholeDelete(series, routine);
        if (way === 'endFrom') {
          const at = hereOf(sections, item, s.today);
          const rows = endFromRows(sections, at, now);
          if (!rows) return { done: false };
          const { next, edits } = sectionChange(sections, rows.put, rows.remove);
          const problem = sectionProblem(rows.put, next);
          if (problem) return refuse(problem);
          // the item asked about goes unless its week keeps history (W-E9 keeps the other touched ones, showing „beendet“)
          const keep = weekStillDue({ seriesId: sid, sections: next, days }, Object.values(s.items), item);
          const planned = seriesRows(sid, next, () => [], [], { without: keep ? [] : [itemId] });
          const label = `${routine} beendet ab ${at === s.today ? 'heute' : dayName(at)}`;
          return stageEntry({ label, sections: edits, ...planned, removed: keep ? planned.removed : [item, ...planned.removed], toast: true, toastText: (n) => deletedToast(label, n) });
        }
        // „Nur <Tag> / Nur diese Woche“ (W-E7 also the drop on „Löschen“): the week skipped as a whole, the item goes, checks stay
        const edit = deleteOnlyEntry(series, item, now);
        const nextDays = edit ? withDay(days, edit.after) : days;
        const planned = seriesRows(sid, sections, () => [], [], { days: nextDays, without: [itemId] });
        const label = `${onlyWayLabel(sections, item)} gelöscht`;
        return stageEntry({ label, sections: [], days: edit ? [edit] : [], ...planned, removed: [item, ...planned.removed], toast: true, toastText: (n) => deletedToast(label, n) });
      });
    },

    deleteItemsTogether(itemIds, label) {
      return ctx.runStaged<boolean>(() => {
        ctx.settleLift?.();
        const s = get();
        const items = [...new Set(itemIds)].flatMap((id) => (s.items[id] ? [s.items[id]] : []));
        if (items.length === 0) return { done: false };
        const now: Millis = Date.now();
        const removed = new Map<Id, Item>();
        const bySeries = new Map<Id, Item[]>();
        for (const it of items) {
          const sid = it.recurrenceId;
          if (sid && s.seriesSections.has(sid)) bySeries.set(sid, [...(bySeries.get(sid) ?? []), it]);
          else removed.set(it.id, it);
        }
        const days: SectionEdit<RecurrenceDay>[] = [];
        const patches: Patch[] = [];
        const created: Item[] = [];
        // per series as deleteRecurring(…, 'only') does for one: each week skipped as a whole, then the series' rows without them
        for (const [sid, list] of bySeries) {
          const sections = s.seriesSections.get(sid) as readonly Recurrence[];
          let seriesDays = s.seriesDays.get(sid) ?? NO_DAYS;
          for (const it of list) {
            const edit = deleteOnlyEntry({ seriesId: sid, sections, days: seriesDays }, it, now);
            if (!edit) continue;
            days.push(edit);
            seriesDays = withDay(seriesDays, edit.after);
          }
          const planned = seriesRows(sid, sections, () => [], [], { days: seriesDays, without: list.map((it) => it.id) });
          patches.push(...planned.patches);
          created.push(...planned.created);
          for (const it of [...list, ...planned.removed]) removed.set(it.id, it);
        }
        const gone = new Set(removed.keys());
        return stageEntry({ label, sections: [], days, patches: patches.filter((p) => !gone.has(p.itemId)), created, removed: [...removed.values()], toast: true, toastText: (n) => deletedToast(label, n) });
      });
    },

    toggleRoutineItemDone(itemId, toast = true, day) {
      return ctx.runStaged<boolean>(() => {
        ctx.settleLift?.();
        const s = get();
        const item = s.items[itemId];
        const sid = item?.recurrenceId;
        const sections = sid ? s.seriesSections.get(sid) : undefined;
        if (!item || !sid || !sections || item.kind === 'event') return { done: false };
        const now: Millis = Date.now();
        // r13-u8 (Frühprüfung R13-U8-B3): in a project column the same rule as every other check – end of the last stage with the
        // way back, reopened into the stored stage, else the last but one
        const checking = item.doneAt === undefined;
        const after: Partial<Item> = { doneAt: checking ? now : undefined, ...stageDoneFields(item, s.columns.find((c) => c.id === item.columnId), checking, cellItems(s.items, item.week, item.columnId)) };
        // R13-W4-B1: the grid's day names itself (a past one „Nachgetragen: …“), like the points
        const label = day !== undefined ? dayToggleLabel(day, s.today, item.doneAt === undefined) : item.doneAt === undefined ? 'Erledigt' : 'Wieder offen';
        const days = s.seriesDays.get(sid) ?? NO_DAYS;
        const own = Object.values(s.items).filter((i) => i.recurrenceId === sid);
        const ownAfter = own.map((i) => (i.id === itemId ? applyPatch(i, after) : i));
        const goal = item.doneAt === undefined ? goalStep(sections, days, days, own, ownAfter, s.today) : undefined;
        const patch: SeriesPatch = { itemId, before: { doneAt: item.doneAt, ...('slotId' in after ? { slotId: item.slotId } : {}), ...('sortKey' in after ? { sortKey: item.sortKey } : {}) }, after };
        if (goal?.end) {
          const rows = seriesRows(sid, goal.end.next, () => [], [patch]);
          return stageEntry({ label, sections: goal.end.edits, ...rows, toast: true, toastText: () => GOAL_END_TOAST });
        }
        return stageEntry({ label, sections: [], patches: mergePatches(s.items, [[patch]]), created: [], removed: [], toast: toast || !!goal?.reached, toastText: goal?.reached ? () => GOAL_REACHED_TOAST : undefined });
      });
    },
  };

  /** „Diesen Tag auslassen“ / „Zurücknehmen“ of a target: its day entry, then weekPlan on the new days – one entry with a toast. */
  const stageSkip = (series: Series, target: SkipTarget | undefined, skipped: boolean): Staged<boolean> => {
    if (!target) return { done: false };
    if (skipped && target.done) return refuse(`${skipName(target)} ist schon geschafft`);
    const key = skipped ? target.key : target.skippedBy;
    if (key === undefined) return { done: false };
    const edit = skipEntry(series, key, skipped, Date.now());
    if (!edit) return { done: false };
    const rows = seriesRows(series.seriesId, series.sections, () => [], [], { days: withDay(series.days, edit.after) });
    // R13-W4-B2: a day of a week skipped as a whole takes the whole week back – the toast names the week
    const name = !skipped && isIsoWeek(key) ? weekLabel(key) : skipName(target);
    return stageEntry({ label: `${skipped ? 'Ausgelassen' : 'Zurückgenommen'}: ${name}`, sections: [], days: [edit], ...rows, toast: true });
  };

  /** „Ganze Routine“ (W-E6): rule, day entries and week items in ONE entry (undo brings them all, the documents hang on again). */
  const stageWholeDelete = (series: Series, routine: string): Staged<boolean> => {
    const own = Object.values(get().items).filter((i) => i.recurrenceId === series.seriesId);
    const label = `${routine} gelöscht`;
    return stageEntry({ label, sections: series.sections.map((r) => ({ id: r.id, before: r, after: null })), days: series.days.map((d) => ({ id: d.id, before: d, after: null })), patches: [], created: [], removed: own, toast: true, toastText: (n) => deletedToast(label, n) });
  };

  /**
   * r13-w5: „Ab hier beenden“ at `at` (a routine day of the calendar: the day clicked) – the series ends the day before; weekPlan
   * takes the week items that have nothing due any more (touched ones stay, W-E9). One entry with a toast.
   */
  const stageEndFrom = (series: Series, at: IsoDate, routine: string): Staged<boolean> => {
    const s = get();
    const rows = endFromRows(series.sections, at, Date.now());
    if (!rows) return { done: false };
    const { next, edits } = sectionChange(series.sections, rows.put, rows.remove);
    const problem = sectionProblem(rows.put, next);
    if (problem) return refuse(problem);
    const planned = seriesRows(series.seriesId, next, () => []);
    const label = `${routine} beendet ab ${at === s.today ? 'heute' : dayName(at)}`;
    return stageEntry({ label, sections: edits, ...planned, toast: true, toastText: (n) => deletedToast(label, n) });
  };

  /** New sections of a series (Pausieren, Fortsetzen) checked, with weekPlan on them – one entry with a toast. */
  const stageSections = (seriesId: Id, sections: readonly Recurrence[], put: readonly Recurrence[], remove: readonly Id[], label: string): Staged<boolean> => {
    const { next, edits } = sectionChange(sections, put, remove);
    const problem = sectionProblem(put, next);
    if (problem) return refuse(problem);
    const rows = seriesRows(seriesId, next, () => []);
    return stageEntry({ label, sections: edits, ...rows, toast: true });
  };

  return { state: recurrenceStateOf([], []), actions, internals };
}

/**
 * The key D, the menu „Erledigt“ and „Erledigt“ in the details on the week item of a routine with points (W-E11): today when it
 * is due in the item's week – else nothing to switch (the caller shows ROUTINE_DAYS_TOAST). undefined = an ordinary item.
 */
export function routineCheckTarget(state: Pick<RecurrenceState, 'seriesSections'>, item: Pick<Item, 'recurrenceId' | 'week'>, today: IsoDate): { seriesId: Id; date?: IsoDate } | undefined {
  const sid = item.recurrenceId;
  if (!sid) return undefined;
  const sections = state.seriesSections.get(sid);
  if (!sections || !weekHasPoints(sections, item.week)) return undefined;
  return item.week === isoWeekOf(today) ? { seriesId: sid, date: today } : { seriesId: sid };
}
