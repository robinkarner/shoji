// Stages of a project column (r13-u8; Robin N061 V354, V356, V357, N072 questions 13 and 14; U-E12; FT §2.3; ADR 0011).
// WHERE a card stands stays the one derivation of slots.ts (effectiveSlotId: a done task in the last stage, else its stored stage
// when that is not the last, else the first; an appointment never in the last). This module only says what each action writes so
// that the derivation gives the place the user asked for – nothing here stores a place a second time:
// - the arrow (stageAdvance): the next stage, at its end; from the last but one into the last = done (`doneAt`);
// - „Erledigt“ on every way (the check, the D key, a menu, the calendar, the pinboard, the details, a routine's points or goal –
//   stageDoneFields): checked, the task stands in the last stage by the derivation, at its end (as the arrow, Frühprüfung
//   R13-U8-B2); reopened, back into its stored stage, else the last but one (U8 requirement 3);
// - the way back (Frühprüfung R13-U8-B1): a task that becomes done keeps the stage it stood in stored – also the first, which an
//   open task never stores (slots.ts storedStage with `done`) –, so „Haken in „Done“ antippen holt das Kasterl zurück“ (SPEZ-DIALOG)
//   holds for a card checked in „Plan“ too; „sonst die vorletzte“ is left for a card that became done elsewhere (another column,
//   an import, another device);
// - a drop: slotDropPatch (the last stage sets `doneAt`, another clears it); an appointment never goes into the last, and a
//   project has no „Allgemein“ – stageDropSection clamps a section to the ones the card may enter (the hit test does the same in
//   the worklet, core/physics/hitTest.ts);
// - a routine's week item (R13-U8-B4): its done mark changes only the routine's way – with points never by a stage (stageLockOf:
//   open it may not enter the last, done not leave it; the arrow into the last checks today's point), with a goal through the goal
//   step of the store (recurrenceSlice doneRows: „Ziel erreicht“, „danach beenden“);
// - a new card and a copy have no stored stage: the end of the first (slotCreateFields; duplicateItem with the column);
// - „holen“ (U8 requirement 6, stageCarry and stageFetchPatches): open tasks of past weeks move into the current week, in their
//   stage, at the end; never an appointment, never a routine's week item (its week is its identity – a move would make weekPlan
//   create a second one, G3 „„holen“ doppelt sie nie“);
// - „Done“ of a past week is folded (U8 requirement 7, stageFolded): its done tasks are counted, not laid out.
// Pure TypeScript, deterministic (Plan §4.3 rules 4–5).

import { compareWeeks, weekLabel } from './isoWeek';
import { isEvent } from './itemKind';
import { applyPatch, beforeOf, moveToCell, toggleDone } from './moveRules';
import { type SlotColumn, type SlotModeView, type SlotSource, slotDropPatch, slotListOf, slotModeOf, stageIdOf, storedStage, templateDays } from './slots';
import { appendKey, appendKeys, cellItems, compareBySortKey } from './sortKeys';
import type { ColumnSlot, Id, IsoWeek, Item, Millis, Patch } from './types';

/** The stages a new project starts with (U8 requirement 1: „Plan · Do · Done“ als Vorgabe). */
export const DEFAULT_STAGE_LABELS: readonly string[] = ['Plan', 'Do', 'Done'];

/** The stages of a new project, each with a new id. */
export function defaultStages(newId: () => Id): ColumnSlot[] {
  return DEFAULT_STAGE_LABELS.map((label) => ({ id: newId(), label }));
}

/**
 * r13-g10 (R13-G2-B2): the compartments are exactly the start a kind gets when it is chosen for a column without compartments
 * (r13-g2, G2-E1) – „Eigene“ one compartment `newLabel` without a day, „Wochentage“ Mo–Fr, „Projekt“ Plan · Do · Done – so
 * nothing the user made would go with a change of the kind. r13-g22: „Heute“ is always its start – its one compartment, named by
 * the kind (nothing to rename, nothing to add).
 */
export function isKindStart(slots: readonly ColumnSlot[], mode: SlotModeView, newLabel: string): boolean {
  if (mode === 'today') return slots.length === 1 && slots[0].weekday === undefined;
  if (mode === 'weekdays') {
    const days = templateDays('workweek');
    return slots.length === days.length && slots.every((s, i) => s.weekday === days[i]);
  }
  if (mode === 'stages') return slots.length === DEFAULT_STAGE_LABELS.length && slots.every((s, i) => s.weekday === undefined && s.label === DEFAULT_STAGE_LABELS[i]);
  return slots.length === 1 && slots[0].weekday === undefined && slots[0].label === newLabel;
}

/** The column's compartments are the stages of a project (2 to 6; a plain list never is one). */
export function isStageSource(source: SlotSource): boolean {
  if (source === undefined || Array.isArray(source)) return false;
  return slotModeOf(source as SlotColumn) === 'stages' && slotListOf(source).length > 0;
}

/** What the control at the circle's place does for a card (U8 requirement 2). */
export interface StageControl {
  /** The stage the arrow moves the card into. */
  next: ColumnSlot;
  /** The next stage is the last one: the arrow makes the task done. */
  toDone: boolean;
}

/**
 * The arrow of an open task in a project column: its next stage. undefined = no arrow – not a project column, an appointment
 * (no arrow, never into the last stage), or a done task (it stands in the last stage and shows the check).
 */
export function stageControl(item: Pick<Item, 'slotId' | 'date' | 'doneAt' | 'kind'>, source: SlotSource): StageControl | undefined {
  if (!isStageSource(source) || isEvent(item) || item.doneAt !== undefined) return undefined;
  const slots = slotListOf(source);
  const last = slots.length - 1;
  const own = item.slotId === undefined ? -1 : slots.findIndex((s) => s.id === item.slotId);
  // the derivation: the stored stage when it lies between the first and the last, else the first
  const at = own > 0 && own < last ? own : 0;
  // a single stage (never valid, columnSlotErrors) has nowhere to go
  if (at >= last) return undefined;
  return { next: slots[at + 1], toDone: at + 1 === last };
}

/** The tooltip and toast name of the arrow (U8 requirement 2: „Weiter nach „Do““ / „Nach „Do““). */
export function stageAdvanceTitle(next: Pick<ColumnSlot, 'label'>): string {
  return `Weiter nach „${next.label}“`;
}

export function stageAdvanceToast(next: Pick<ColumnSlot, 'label'>): string {
  return `Nach „${next.label}“`;
}

/** The toast of the W key outside a project column (U8 requirement 9: W only moves on in project columns). */
export const STAGE_KEY_ONLY_TOAST = 'W schiebt nur in Projekt-Spalten weiter';

/** One step of the arrow: the patch, the stage it leads into and whether the task is done afterwards. */
export interface StageStep {
  patch: Partial<Item>;
  to: ColumnSlot;
  done: boolean;
}

/** A sort key at the end of the cell for `item` (`cell` any order, the card may be in it); undefined = it is the last already. */
function endKey(item: Pick<Item, 'id' | 'sortKey'>, cell: readonly Pick<Item, 'id' | 'sortKey'>[]): string | undefined {
  const others = cell.filter((c) => c.id !== item.id);
  return others.every((c) => c.sortKey < item.sortKey) ? undefined : appendKey(others);
}

/**
 * The arrow (U8 requirement 2): the card goes into the next stage at its end – a sort key above every other card of its cell
 * (`cell`, any order; the card itself may be in it), so it stands last in that stage and stays unique in the cell (I8); from the
 * last but one into the last the task is done (`now`), the stage it left stored as its way back. Kept where the card is the cell's
 * last already. undefined = no arrow (stageControl).
 */
export function stageAdvance(item: Item, source: SlotSource, cell: readonly Pick<Item, 'id' | 'sortKey'>[], now: Millis): StageStep | undefined {
  const control = stageControl(item, source);
  if (!control) return undefined;
  const key = endKey(item, cell);
  const keyed = key === undefined ? item : applyPatch(item, { sortKey: key });
  const patch: Partial<Item> = { ...(key === undefined ? {} : { sortKey: key }), ...slotDropPatch(keyed, source, control.next.id, now) };
  return { patch, to: control.next, done: control.toDone };
}

/**
 * What a change of „Erledigt“ also writes in a project column, on every way (U8 requirement 3; Frühprüfung R13-U8-B1 to B3: the
 * store's toggle, a routine's points or goal): `done` = the task becomes done – it keeps the stage it stood in as its way back
 * (also the first) and goes to the end of the last stage, as the arrow takes it there (B2); else it is opened again – back into
 * its stored stage, else into the last but one (with two stages: the first). Nothing for an appointment or another column.
 * `cell` = the card's cell (any order, the card may be in it).
 */
export function stageDoneFields(item: Item, source: SlotSource, done: boolean, cell: readonly Pick<Item, 'id' | 'sortKey'>[]): Partial<Item> {
  if (!isStageSource(source) || isEvent(item)) return {};
  const slots = slotListOf(source);
  const out: Partial<Item> = {};
  if (done) {
    const back = storedStage(slots, stageIdOf({ ...item, doneAt: undefined }, source), true);
    if (back !== item.slotId) out.slotId = back;
    const key = endKey(item, cell);
    if (key !== undefined) out.sortKey = key;
    return out;
  }
  const kept = storedStage(slots, item.slotId, true);
  // open again: the stored stage in its open form (the first is not stored then), else the last but one
  const back = kept !== undefined ? storedStage(slots, kept) : storedStage(slots, slots[slots.length - 2]?.id);
  if (back !== item.slotId) out.slotId = back;
  return out;
}

/**
 * „Erledigt“ switched (the check, the D key, the menu, the calendar, the pinboard, the details – store toggleItemDone): toggleDone
 * plus stageDoneFields in a project column (see there). `cell` = the card's cell; elsewhere as toggleDone.
 */
export function stageDoneToggle(item: Item, source: SlotSource, now: Millis, cell: readonly Pick<Item, 'id' | 'sortKey'>[] = []): Partial<Item> {
  const after = toggleDone(item, now);
  return { ...after, ...stageDoneFields(item, source, after.doneAt !== undefined, cell) };
}

/**
 * Which stages of a project a card may enter by a drop, the chip „Stufe“ or the keyboard (U8 requirement 4; R13-U8-B4) – one
 * number, as the drag's worklet holds it (core/physics/hitTest takes the same values): every stage; all but the last (an
 * appointment is never done; an open routine card with points – its done mark is the mirror of its points, W-E11 „Tage hakst du
 * über die Punkte ab“); only the last (a done routine card with points: it leaves „Done“ when a point is taken back, not by a drop).
 */
export const STAGE_LOCK_NONE = 0;
export const STAGE_LOCK_OPEN = 1;
export const STAGE_LOCK_DONE = 2;
export type StageLock = typeof STAGE_LOCK_NONE | typeof STAGE_LOCK_OPEN | typeof STAGE_LOCK_DONE;

/** The lock of a card; `doneLocked` = a routine's week item with points in its week (its done mark follows the points only). */
export function stageLockOf(item: Pick<Item, 'kind' | 'doneAt'>, doneLocked = false): StageLock {
  if (isEvent(item)) return STAGE_LOCK_OPEN;
  if (!doneLocked) return STAGE_LOCK_NONE;
  return item.doneAt === undefined ? STAGE_LOCK_OPEN : STAGE_LOCK_DONE;
}

/** The stages [first, last] a card with `lock` may enter in a project of `n` stages (n ≥ 2). */
export function stageRange(n: number, lock: StageLock): [number, number] {
  if (lock === STAGE_LOCK_DONE) return [n - 1, n - 1];
  return [0, lock === STAGE_LOCK_OPEN && n > 1 ? n - 2 : n - 1];
}

/**
 * The section a drop may take in a project cell (U8 requirement 4): there is no „Allgemein“ (the section after the stages counts
 * as the last stage the card may enter), and a card that may not enter the last stage (an appointment, an open routine card with
 * points) takes the last but one; a done routine card with points stays in the last (stageLockOf, R13-U8-B4). Other columns: the
 * section as given.
 */
export function stageDropSection(item: Pick<Item, 'kind' | 'doneAt'>, source: SlotSource, section: number, lock: StageLock = stageLockOf(item)): number {
  if (!isStageSource(source)) return section;
  const [lo, hi] = stageRange(slotListOf(source).length, lock);
  return Math.max(lo, Math.min(hi, section));
}

/** The last stage is never a target for this card (an appointment, U8 requirement 4): the hit test leaves it out. */
export function lastStageClosed(item: Pick<Item, 'kind'>): boolean {
  return isEvent(item);
}

// ---------------------------------------------------------------------------------------------------------------------------
// „holen“ (U8 requirement 6)
// ---------------------------------------------------------------------------------------------------------------------------

/** Open tasks of a project column in past weeks that „holen“ brings into the current week. */
export interface StageCarry {
  /** The cards, oldest week first, each week in board order. */
  items: Item[];
  /** Their weeks, distinct, ascending. */
  weeks: IsoWeek[];
}

/**
 * Does „holen“ take this card (U8 requirement 6 „gezählt werden offene Aufgaben dieser Spalte (keine Termine, keine Routinen-Kasterl)“)?
 * An open task of a past week of the board (`firstWeek` … the week before `currentWeek`), without a series.
 */
function carried(item: Item, currentWeek: IsoWeek, firstWeek: IsoWeek): boolean {
  return item.doneAt === undefined && !isEvent(item) && !item.recurrenceId && compareWeeks(item.week, currentWeek) < 0 && compareWeeks(item.week, firstWeek) >= 0;
}

/** The open tasks of a project column that „holen“ would bring (undefined = none, or not a project column). */
export function stageCarry(items: Readonly<Record<Id, Item>> | readonly Item[], columnId: Id, source: SlotSource, currentWeek: IsoWeek, firstWeek: IsoWeek): StageCarry | undefined {
  if (!isStageSource(source)) return undefined;
  const list = (Array.isArray(items) ? items : Object.values(items)).filter((i) => i.columnId === columnId && carried(i, currentWeek, firstWeek));
  if (list.length === 0) return undefined;
  list.sort((a, b) => compareWeeks(a.week, b.week) || compareBySortKey(a, b));
  const weeks: IsoWeek[] = [];
  for (const i of list) if (weeks[weeks.length - 1] !== i.week) weeks.push(i.week);
  return { items: list, weeks };
}

/** The quiet line of the current week (U8 requirement 6): „2 offen aus KW 43“ (one week) or „5 offen aus früheren Wochen“. */
export function stageCarryLabel(carry: Pick<StageCarry, 'items' | 'weeks'>): string {
  const n = carry.items.length;
  return carry.weeks.length === 1 ? `${n} offen aus ${weekLabel(carry.weeks[0])}` : `${n} offen aus früheren Wochen`;
}

/** The toast of „holen“: „2 aus KW 43 geholt“ / „5 aus früheren Wochen geholt“. */
export function stageFetchToast(carry: Pick<StageCarry, 'items' | 'weeks'>): string {
  const n = carry.items.length;
  return carry.weeks.length === 1 ? `${n} aus ${weekLabel(carry.weeks[0])} geholt` : `${n} aus früheren Wochen geholt`;
}

/**
 * „holen“ (U8 requirement 6): every carried card into `currentWeek` of its column – the same stage (its stored stage stays), at the
 * end of the cell in the order of stageCarry (oldest week first), its date moved as a move to another week moves it (moveToCell).
 * It moves, it never copies: one patch per card (one undo entry in the store). `items` = all items (the current cell's keys).
 */
export function stageFetchPatches(items: Readonly<Record<Id, Item>> | readonly Item[], carry: StageCarry, currentWeek: IsoWeek): Patch[] {
  if (carry.items.length === 0) return [];
  const columnId = carry.items[0].columnId;
  const keys = appendKeys(cellItems(items as Record<Id, Item>, currentWeek, columnId), carry.items.length);
  return carry.items.map((item, k) => {
    const after = moveToCell(item, currentWeek, columnId, keys[k]);
    return { itemId: item.id, before: beforeOf(item, after), after };
  });
}

// ---------------------------------------------------------------------------------------------------------------------------
// „Done“ folded in past weeks (U8 requirement 7)
// ---------------------------------------------------------------------------------------------------------------------------

/**
 * Is „Done“ of this cell folded (U8 requirement 7 „in der aktuellen und in künftigen Wochen offen, in vergangenen eingeklappt“)?
 * A project column in a week before `currentWeek`, unless the cell was opened (`opened`). With „Erledigte ausblenden“ nothing is
 * folded – the done tasks are hidden anyway, the last stage is an empty frame with its name.
 */
export function stageFolded(source: SlotSource, week: IsoWeek, currentWeek: IsoWeek, opened: boolean, hideDone: boolean): boolean {
  return !hideDone && !opened && isStageSource(source) && compareWeeks(week, currentWeek) < 0;
}

/** A card the folded „Done“ holds without laying it out: a done task (an appointment is never in the last stage). */
export function inFoldedDone(item: Pick<Item, 'doneAt' | 'kind'>): boolean {
  return item.doneAt !== undefined && !isEvent(item);
}

/** The face of a folded „Done“: „✓ Done · 5“ (the stage's own name). */
export function stageFoldLabel(stage: Pick<ColumnSlot, 'label'>, count: number): string {
  return `✓ ${stage.label} · ${count}`;
}

/** Key of a cell whose folded „Done“ was opened (session state of the board). */
export function stageFoldKey(week: IsoWeek, columnId: Id): string {
  return `${week}/${columnId}`;
}
