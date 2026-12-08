// Several cards chosen at once on the board (r13-u12, Robin N061 V332 „mehrfachauswahl“, N073 Frage 17 „Eigener Knopf
// „Auswählen““; U-E14): which cards a Strg/Cmd- or Umschalt-click (or a tap in the touch mode „Auswählen“) chooses, when the bar
// „3 ausgewählt · Erledigt · Verschieben … · Löschen · Fertig“ shows, what Esc does, and what each of the bar's actions writes –
// ONE patch list per action (the store turns it into ONE undo entry). Pure TypeScript, deterministic (Plan §4.3 rules 4–5): the
// clock and the column's compartments come in as parameters.
// Routines (Los W, G3): a week item counts only for its week. „Erledigt“ leaves a week item with points out (its done mark is the
// mirror of its points, W-E11), a move to another week leaves it in its week (W-E10); the toast names what stayed. The bar never
// asks for the three ways of a routine – its deletion is „Nur diese Woche“ (the store).

import { weekLabel } from './isoWeek';
import { canCheck } from './itemKind';
import { moveItemTo, type MoveTarget } from './itemActions';
import { documentsStay } from './viewNames';
import { applyPatch, beforeOf } from './moveRules';
import type { SlotSource } from './slots';
import { cellItems, compareBySortKey } from './sortKeys';
import { stageDoneToggle } from './stages';
import type { Id, Item, Millis, Patch } from './types';

/**
 * The chosen cards after a choosing click or tap on `id`: in or out of the choice, in the order they were chosen. `single` = the
 * card chosen alone so far (the details' one): the first choosing click takes it along, or takes it out when it is `id` itself.
 */
export function toggleChosen(chosen: readonly Id[], id: Id, single?: Id): Id[] {
  const base = chosen.length === 0 && single !== undefined ? [single] : [...chosen];
  return base.includes(id) ? base.filter((c) => c !== id) : [...base, id];
}

/** The bar shows from two chosen cards (one is an ordinary selection) and in the touch mode from its start. */
export function selectionBarShown(count: number, mode: boolean): boolean {
  return mode || count >= 2;
}

/**
 * Do the chosen cards carry the strong left edge of the multiple choice (r14-ma1, E52)? As the bar: in the mode from the first one,
 * with the mouse from the second – one card chosen alone keeps the ring only, so the two look different (Robin N217-1, N283).
 */
export function choiceMarked(count: number, mode: boolean): boolean {
  return count > 0 && selectionBarShown(count, mode);
}

/**
 * The choice after „Auswählen“ in the element's menu with the mouse (r14-ma1, E53 „dasselbe wie ein Strg-Klick“): `id` comes in, the
 * card chosen alone so far (`single`) with it. Unlike the click it never takes `id` out when that is the card chosen alone – the
 * row says „Auswählen“, the choice starts with it.
 */
export function chooseInto(chosen: readonly Id[], id: Id, single?: Id): Id[] {
  return toggleChosen(chosen, id, single === id ? undefined : single);
}

/** Esc (and Android's back): first the choice goes, then the mode ends (U12 requirement 5); undefined = nothing of it. */
export function selectionEscape(count: number, mode: boolean): 'clear' | 'end' | undefined {
  if (count > 0) return 'clear';
  return mode ? 'end' : undefined;
}

/** „3 ausgewählt“ – the bar's count. */
export function chosenLabel(count: number): string {
  return `${count} ausgewählt`;
}

/** „1 Element“, „3 Elemente“. */
export function itemsLabel(count: number): string {
  return count === 1 ? '1 Element' : `${count} Elemente`;
}

/** The title of the one question before the bar deletes (U-E9): „3 Elemente löschen?“. */
export function deleteManyTitle(count: number): string {
  return `${itemsLabel(count)} löschen?`;
}

/** Toast and undo label of the bar's deletion. */
export function deletedManyLabel(count: number): string {
  return count === 1 ? 'Element gelöscht' : `${count} Elemente gelöscht`;
}

/** Ids of existing items in board order (week, then the cell's order): moved together they keep their order in the target cell. */
export function inBoardOrder(items: Record<Id, Item>, ids: readonly Id[]): Item[] {
  const list = [...new Set(ids)].flatMap((id) => (items[id] ? [items[id]] : []));
  return list.sort((a, b) => (a.week < b.week ? -1 : a.week > b.week ? 1 : compareBySortKey(a, b)));
}

/** „· 1 Termin bleibt“ and the like – what an action left as it was, appended to its toast. */
function stayed(parts: readonly [number, string, string][]): string {
  return parts
    .filter(([n]) => n > 0)
    .map(([n, one, many]) => ` · ${n} ${n === 1 ? one : many}`)
    .join('');
}

export interface ManyPlan {
  /** The undo entry's label. */
  label: string;
  /** The toast: the label and what stayed. */
  toast: string;
  patches: Patch[];
}

/** An action with nothing to write: the quiet reason for the toast. */
export interface ManyRefusal {
  none: string;
}

export interface DoneManyOptions {
  now: Millis;
  /** The compartments of a column (a project's last stage takes a checked card, stageDoneToggle). */
  sourceOf: (columnId: Id) => SlotSource;
  /** A routine's week item with points in its week: its done mark follows its points only (W-E11). */
  pointLocked: (item: Item) => boolean;
  /** Texts of the refusals (the store's: appointments, points). */
  eventsOnly: string;
  pointsOnly: string;
}

/**
 * „Erledigt“ of the bar: checks every open task among the chosen; when every chosen task is done already it reopens them all
 * („Wieder offen“). Appointments stay (they are never checked, U-E10), and so do routines with points – the toast names both. In a
 * project column a check goes to the end of the last stage, as one check does (each card in turn, so two of one cell keep apart).
 */
export function doneManyPlan(items: Record<Id, Item>, ids: readonly Id[], opts: DoneManyOptions): ManyPlan | ManyRefusal {
  const chosen = inBoardOrder(items, ids);
  const events = chosen.filter((it) => !canCheck(it)).length;
  const tasks = chosen.filter((it) => canCheck(it));
  const locked = tasks.filter((it) => opts.pointLocked(it)).length;
  const free = tasks.filter((it) => !opts.pointLocked(it));
  if (free.length === 0) return { none: locked > 0 ? opts.pointsOnly : opts.eventsOnly };
  const checking = free.some((it) => it.doneAt === undefined);
  const work: Record<Id, Item> = { ...items };
  const patches: Patch[] = [];
  for (const it of free) {
    if ((it.doneAt === undefined) !== checking) continue;
    const now = work[it.id];
    const after = stageDoneToggle(now, opts.sourceOf(now.columnId), opts.now, cellItems(work, now.week, now.columnId));
    patches.push({ itemId: it.id, before: beforeOf(now, after), after });
    work[it.id] = applyPatch(now, after);
  }
  const n = patches.length;
  const label = checking ? (n === 1 ? 'Erledigt' : `${n} erledigt`) : n === 1 ? 'Wieder offen' : `${n} wieder offen`;
  const toast = `${label}${stayed([
    [events, 'Termin bleibt', 'Termine bleiben'],
    [locked, 'Routine über ihre Punkte', 'Routinen über ihre Punkte'],
  ])}`;
  return { label, toast, patches };
}

/** Is `target` a choice that keeps a routine's week item with points in its week (a week, W-E10)? */
function leavesWeek(target: MoveTarget): boolean {
  return target.kind === 'week';
}

/** The label of a move of `n` cards (one card: the label of its single move). */
function movedLabel(target: MoveTarget, n: number, single: string): string {
  if (n === 1) return single;
  const all = itemsLabel(n);
  switch (target.kind) {
    case 'week':
      return `${all} in ${weekLabel(target.week)} verschoben`;
    case 'column':
      return `${all} umkategorisiert`;
    case 'day':
      return `${all}: ${target.weekday === null ? 'Tag entfernt' : 'Tag gesetzt'}`;
    case 'timeRange':
      return `${all}: ${target.timeRangeId === null ? 'Zeit entfernt' : 'Zeitbereich gesetzt'}`;
    case 'time':
      return `${all}: Uhrzeit gesetzt`;
  }
}

export interface MoveManyOptions {
  /** A routine's week item with points: it stays in its week (W-E10). */
  weekLocked: (item: Item) => boolean;
  /** Text when only such items would have moved to another week. */
  weekOnly: string;
}

/**
 * „Verschieben nach …“ of the bar: every chosen card to `target` (each by its single move – a week keeps weekday and time, a day is
 * the weekday of the card's own week, a time range needs a day), in board order. Cards already there change nothing; a routine's
 * week item with points stays in its week, a card without a day keeps no time range – the toast names them. undefined = nothing to
 * do (everything there already).
 */
export function moveManyPlan(items: Record<Id, Item>, ids: readonly Id[], target: MoveTarget, opts: MoveManyOptions): ManyPlan | ManyRefusal | undefined {
  const chosen = inBoardOrder(items, ids);
  let locked = 0;
  let dayless = 0;
  let single = '';
  const patches: Patch[] = [];
  for (const it of chosen) {
    if (leavesWeek(target) && opts.weekLocked(it)) {
      if (target.kind === 'week' && target.week !== it.week) locked++;
      continue;
    }
    if ((target.kind === 'timeRange' || target.kind === 'time') && !it.date) {
      dayless++;
      continue;
    }
    const plan = moveItemTo(it, target);
    if (!plan) continue;
    single = plan.label;
    patches.push({ itemId: it.id, before: beforeOf(it, plan.patch), after: plan.patch });
  }
  if (patches.length === 0) return locked > 0 ? { none: opts.weekOnly } : undefined;
  const label = movedLabel(target, patches.length, single);
  const toast = `${label}${stayed([
    [locked, 'Routine bleibt in ihrer Woche', 'Routinen bleiben in ihrer Woche'],
    [dayless, 'ohne Tag bleibt', 'ohne Tag bleiben'],
  ])}`;
  return { label, toast, patches };
}

/**
 * The second line of the question „3 Elemente löschen?“: the documents stay, the pinboard cards go with them (as one deletion
 * says, deleteItemPrompt), and routines go for their week only.
 */
export function deleteManyPrompt(docs: number, cards: number, routines: number): string {
  const parts: string[] = [];
  if (docs > 0) parts.push(`${documentsStay(docs)}.`);
  if (cards > 0) parts.push(cards === 1 ? '1 Pinnwand-Karte geht mit.' : `${cards} Pinnwand-Karten gehen mit.`);
  if (routines > 0) parts.push(routines === 1 ? 'Die Routine nur in dieser Woche.' : 'Routinen nur in ihrer Woche.');
  return parts.length > 0 ? parts.join(' ') : 'Lässt sich danach rückgängig machen.';
}
