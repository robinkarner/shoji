// Commands on one item that several places start (r12c/p18): the item menu, the keys (Strg/Cmd+D, Umschalt+D) and the details
// (r12fs/fs8: their „Aktionen“ and the question of their bin).
// What the store does (copyItem, moveItem) stays in appStore; what happens around it on screen – the title that opens marked, the
// details that follow the copy, the time field that takes the focus – is decided here once.

import { dragDuration, durationPlan } from '@/core/domain/duration';
import type { DuplicateWhere } from '@/core/domain/itemActions';
import { beforeOf } from '@/core/domain/moveRules';
import { freeRangeSlot, itemsInTimeRange, newRangeIn } from '@/core/domain/timeRangeEdit';
import type { Id, TimeRange } from '@/core/domain/types';
import { timeRangeErrors, validateTimeRanges } from '@/core/domain/validate';
import type { AnchorRect } from '@/core/layout/menuPlacement';
import { newId } from '@/platform/ids';
import { focusNeighbourAfterDelete } from '@/ui/common/useKeyboardShortcuts';

import { useAppStore } from './appStore';
import { useDurationFieldRequest, useItemDeleteAsk, useLabelFieldRequest, useRangeRemoveAsk, useTimeFieldRequest, useTitleEdit } from './itemUi';
import { hasRule } from './recurrenceCommands';

/** Start of the day a clock time gets when „Uhrzeit …“ sets one (the same as the details' „Uhrzeit“ segment). */
export const DEFAULT_TIME_START_MIN = 9 * 60;

/**
 * Duplicate an item (the menu's „Duplizieren“ and „In nächste Woche duplizieren“, Strg/Cmd+D, Umschalt+D). A copy in the same cell
 * opens its title at once, fully marked (Tippen ersetzt ihn), as „+ Element“ does: in the card or block where it stands, or – when
 * the menu came from the details (`fromDetails`) – in the details, which follow the copy. With the details open the selection
 * follows the copy either way (as with a new item, Board.onAdd). A copy in the next week stays out of the way: the toast names it.
 * Resolves to the copy; undefined = refused (the store has named the reason).
 */
export async function duplicateWithEdit(id: Id, where: DuplicateWhere, fromDetails: boolean) {
  const s = useAppStore.getState();
  if (!s.items[id]) return undefined;
  const copyId = newId();
  const edit = useTitleEdit.getState();
  const markTitle = where === 'cell';
  if (markTitle) {
    if (fromDetails) edit.markFresh(copyId);
    else edit.start(copyId, true);
  }
  const copy = await s.copyItem(id, where, copyId);
  if (!copy) {
    // refused: nothing to edit (the mark must not wait for an item that never comes)
    const t = useTitleEdit.getState();
    if (t.editingId === copyId) t.stop();
    else t.endPanelEdit(copyId);
    return undefined;
  }
  if (markTitle && (fromDetails || useAppStore.getState().selectedItemId)) useAppStore.getState().selectSynced(copy.id);
  return copy;
}

/**
 * „Uhrzeit …“ of the detail card's time chip (CardChips.tsx; since r14-mw no longer in the item menu): the item gets a clock time when it has none (09:00 for the default duration – the day is needed),
 * the details open on it and their „Von“ field takes the focus. Nothing for an item without a day.
 */
export async function openTimeField(id: Id): Promise<void> {
  const s = useAppStore.getState();
  const item = s.items[id];
  if (!item?.date) return;
  // r13-kd7 (KV-10 row 4): an item with a duration keeps it (dragDuration: its estimate, else the default)
  if (!item.start) await s.moveItem(id, { kind: 'time', startMin: DEFAULT_TIME_START_MIN, durationMin: dragDuration(item, s.settings.defaultDurationMin) });
  useTimeFieldRequest.getState().request(id);
  useAppStore.getState().selectSynced(id);
}

/**
 * r13-kd7 (KD-E8 A, KD7 requirement 4): set the duration from the card's chip „Dauer“ or the details' „Zeit“ – one undo entry per
 * choice (durationPlan: an estimate without a clock time, else the end). `minutes` undefined = no duration. Resolves to false when
 * nothing changed (already so, or past 23:59).
 */
export async function setItemDuration(id: Id, minutes: number | undefined): Promise<boolean> {
  const s = useAppStore.getState();
  const item = s.items[id];
  const plan = item ? durationPlan(item, minutes) : undefined;
  if (!item || !plan) return false;
  return s.applyAction(plan.label, [{ itemId: id, before: beforeOf(item, plan.patch), after: plan.patch }], false);
}

/** r13-kd7: the card's „Dauer › Eigene …“ – the details open on the item and their duration field takes the focus. */
export function openDurationField(id: Id): void {
  if (!useAppStore.getState().items[id]) return;
  useDurationFieldRequest.getState().request(id);
  useAppStore.getState().selectSynced(id);
}

/**
 * r14-kf (E32; Robin N257): the menus' „Neue Kategorie …“ – the details open on the item with the field of „+ Kategorie“ ready (its
 * focus). `openDetails`: the way the menu's place opens the details (the item menu's „Öffnen“, the pinboard card's details); without
 * it the item is chosen (the panel of board and calendar).
 */
export function openLabelField(id: Id, openDetails?: () => void): void {
  if (!useAppStore.getState().items[id]) return;
  useLabelFieldRequest.getState().request(id);
  if (openDetails) openDetails();
  else useAppStore.getState().selectSynced(id);
}

/**
 * The bin of the details and of the calendar's detail card – the one place for both (r14-ru, E30; Robin N237 to VARIANTEN-2
 * question 3: V293 „löschen von element über seitenleiste bitte bestätigen lassen“ overruled for a single element): a single item
 * of no series goes at once through deleteItem – the toast „Element gelöscht“ with „Rückgängig“, as a drop on „Löschen“ and the
 * menu's „Löschen“ –, the details and the card close with it (the selection goes), the focus goes to the neighbour's card in the
 * web (as after the question before). A week item of a series still asks „Nur <Tag> · Ab hier beenden · Ganze Routine“ under the bin
 * (ItemDialogs, deleteChoices); so do the menu's „Löschen …“ and the calendar's drop of one. Entf and Rücktaste keep their question
 * (V331, askItemDeleteByKey), the multiple choice its „3 Elemente löschen?“ (SelectionBar). `anchor`: the bin (its window
 * rectangle; in the web also the element the focus goes back to on „Abbrechen“). `owner`: the asking bin's id – the question
 * closes when it leaves.
 */
export function askDeleteItem(id: Id, anchor: { rect: AnchorRect; el: HTMLElement | null } | undefined, owner?: string): void {
  const item = useAppStore.getState().items[id];
  if (!item) return;
  if (!hasRule(item)) {
    const refocus = focusNeighbourAfterDelete(id);
    void useAppStore.getState().deleteItem(id).then(refocus);
    return;
  }
  useItemDeleteAsk.getState().open(id, anchor?.rect, anchor?.el ?? null, owner);
}

/** Nowhere a gap of an hour: the day's ranges leave no room for another one. */
const NO_RANGE_ROOM = 'Kein Platz für einen weiteren Zeitbereich — zuerst einen bestehenden kürzen';

/**
 * A new time range („Neuer Bereich“) by the one rule for its place (E-29f A, KV-07: freeRangeSlot – the first gap of an hour, else
 * after the last, else before the first, at most 2 h): „+ Zeitbereich“ of the list (TimeRangeEditor) and the „+“ beside „Zeitbereich“
 * (r14-ko, KE4). One undo entry; `toast` false: quiet, like the other picks of the details. undefined = no room, the toast says so.
 */
export function addTimeRange(toast = true): TimeRange | undefined {
  const { timeRanges, updateTimeRanges, showToast } = useAppStore.getState();
  const slot = freeRangeSlot(timeRanges);
  const next = slot ? newRangeIn(timeRanges, slot, newId()) : undefined; // next order after deletions: no doubled order values
  if (!next || timeRangeErrors(next).length > 0 || validateTimeRanges([...timeRanges, next]).length > 0) {
    showToast(NO_RANGE_ROOM);
    return undefined;
  }
  void updateTimeRanges([next], 'Zeitbereich angelegt', toast);
  return next;
}

/**
 * Delete a time range (calendar popover, settings, range list). A range without items goes at once; one that holds items asks first
 * and names how many fall back to their day (V068, ItemDialogs). `onDone` runs after the deletion, never after a cancel.
 */
export function removeTimeRange(rangeId: Id, onDone?: () => void): void {
  const s = useAppStore.getState();
  const count = itemsInTimeRange(s.items ?? {}, rangeId);
  if (count === 0) {
    const done = s.deleteTimeRange(rangeId);
    if (onDone) void done.then(onDone);
    return;
  }
  useRangeRemoveAsk.getState().open(rangeId, count, onDone);
}
