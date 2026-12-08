// Saving a sort in the calendar's lists (moved out of Calendar.tsx with r13-kd6b, Auftrag runde13-los-m „Für alle Pakete“ Nr. 10:
// Calendar does not grow; r13-kd6a tray, r13-kd6b sections and all-day cells, Paket KD6b requirements 1, 3 and 6).
// - Tray (r13-kd6a, KD6a requirement 1): a chip let go (or put down by the keys) at another slot of its group gets a new board key –
//   the tray's group IS its board cell (week × column): it lands right before the group's chip that follows it in the new order
//   (trayCellIndex, the board's rule; the cell's hidden items keep their places), duplicate keys healed in the same action
//   (keyForInsert).
// - Section and all-day cell (r13-kd6b, KD6b-E2): a list shows items of several board cells in ONE order by their key (KD-E11 B,
//   Robin N112), so the key comes from the neighbour rule (listInsertKey): exactly the shown place, in the board next to its
//   nearest neighbour of its own cell, no other item moves in its cell (tied neighbours, CAL-22, get keys in the same action). An
//   item from elsewhere dropped into a section takes the index shown (`at`), without one the end (V291-B, rangeKey).
// One undo entry „Umsortiert“ (a move into a section keeps the drop's own label). The drop's offsets stay until the new order has
// rendered: the layout effect rebases them onto it (trayCommitted) – no jump from offset to new rest; a failed save or a list that
// never shows the change springs back (trayAbandon; the timer after SORT_WAIT_MS).
// Keyboard (r13-kd6a requirement 3, r13-kd6b requirement 6; trayKeyboard.ts, web): Space lifts the focused chip or block in its
// pack, the arrows show it one place on (the same offsets and mark as a drag), Space or Enter put it down (one undo entry), Esc
// cancels. The hint toast like the board's lift; a pointer lift, a change of the list or leaving the calendar cancel.

import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef } from 'react';

import { cellItems, keyForInsert } from '@/core/domain/sortKeys';
import type { Id, IsoDate, Item, Patch } from '@/core/domain/types';
import { type BoardEntry, listInsertKey } from '@/core/layout/neighbourRule';
import { sectionMembers } from '@/core/layout/rangeSections';
import { sectionPackId } from '@/core/layout/sectionReflow';
import type { SectionLayout } from '@/core/layout/timeRangeLayout';
import { trayCellIndex, traySlotStep } from '@/core/layout/trayReflow';
import { isDragActive, useDragShared } from '@/ui/drag/DragContext';
import { KEYBOARD_LIFT_HINT, useAppStore } from '@/ui/state/appStore';

import { isRoutineDay } from './routineDays';
import { listOrderOf, type ListPlan } from './sectionPacks';
import { subscribeTrayKeyboard, useTrayKeyboard } from './trayKeyboard';
import type { CalendarDragController, TraySortMove } from './useCalendarDrag';

/** A sort that is not shown within this time springs back (its data never rendered). */
const SORT_WAIT_MS = 2000;

/** The tray's plan (Calendar trayPlan): ids per pack in slot order, each chip's place. */
export interface TrayPlanLike {
  packs: ReadonlyMap<string, { ids: readonly Id[] }>;
  places: ReadonlyMap<string, { pack: string; slot: number; lo: number; hi: number }>;
}

export interface ListSortInput {
  drag: CalendarDragController;
  applyAction: (label: string, patches: Patch[]) => Promise<boolean>;
  trayPlan: TrayPlanLike;
  /** The lists' plan (sectionPacks.ts; computed after the paint – it measures titles – and read at a drop or a key only). */
  listPlan: RefObject<ListPlan>;
  /** The shown items per date (Calendar dayItems) and the laid-out time ranges: the lists a drop counts, their order now. */
  dayItems: ReadonlyMap<IsoDate, { allDay: readonly Item[]; timed: readonly Item[] }>;
  sections: readonly SectionLayout[];
  /** The keyboard lifted a chip of `pack` whose group is `ids` (R13-KD6A-B4: the folded row unfolds when they reach into it). */
  onKeyLift: (pack: string, ids: readonly Id[]) => void;
}

const entryOf = (it: Pick<Item, 'id' | 'sortKey' | 'week' | 'columnId'>): BoardEntry => ({ id: it.id, sortKey: it.sortKey, week: it.week, columnId: it.columnId });

export function useListSort(o: ListSortInput) {
  const { drag, applyAction, trayPlan, listPlan: listPlanRef, onKeyLift } = o;
  const trayPlanRef = useRef(trayPlan);
  const daysRef = useRef({ dayItems: o.dayItems, sections: o.sections });
  useLayoutEffect(() => {
    trayPlanRef.current = trayPlan;
    daysRef.current = { dayItems: o.dayItems, sections: o.sections };
  });
  const placeOf = useCallback((pack: string, itemId: Id) => trayPlanRef.current.places.get(`${pack}|${itemId}`) ?? listPlanRef.current.places.get(`${pack}|${itemId}`), [listPlanRef]);
  const idsOf = useCallback((pack: string) => trayPlanRef.current.packs.get(pack)?.ids ?? listPlanRef.current.packs.get(pack)?.ids, [listPlanRef]);
  // the order a sort waits for: a tray pack's chips, else the whole list of the section or all-day cell (no measuring)
  const orderOf = useCallback((pack: string) => trayPlanRef.current.packs.get(pack)?.ids ?? listOrderOf(daysRef.current.dayItems, daysRef.current.sections, pack), []);

  // a sort being saved: the pack, its ids at the drop (the layout effect rebases once they changed)
  const pending = useRef<{ pack: string; ids: readonly Id[] } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const endSort = useCallback(
    (saved: boolean) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (!pending.current) return;
      pending.current = null;
      if (saved) drag.trayCommitted();
      else drag.trayAbandon();
    },
    [drag],
  );
  const save = useCallback(
    (pack: string, label: string, patches: Patch[]) => {
      if (timer.current) clearTimeout(timer.current);
      pending.current = { pack, ids: orderOf(pack) ?? [] };
      timer.current = setTimeout(() => endSort(false), SORT_WAIT_MS);
      void applyAction(label, patches).then((ok) => {
        if (!ok) endSort(false);
      });
    },
    [applyAction, endSort, orderOf],
  );
  // the new order has rendered (the pack's ids changed – the sidebar's groups come in a deferred render): rebase in this frame
  useLayoutEffect(() => {
    const p = pending.current;
    if (!p) return;
    const ids = trayPlan.packs.get(p.pack)?.ids ?? listOrderOf(o.dayItems, o.sections, p.pack);
    if (ids && ids.length === p.ids.length && ids.every((id, k) => id === p.ids[k])) return;
    endSort(true);
  }, [trayPlan, o.dayItems, o.sections, endSort]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  /** A tray chip moved within its group (r13-kd6a): the board's rule in its cell. */
  const sortInTray = useCallback(
    (itemId: Id, move: TraySortMove) => {
      const pack = trayPlanRef.current.packs.get(move.pack);
      const place = trayPlanRef.current.places.get(`${move.pack}|${itemId}`);
      const items = useAppStore.getState().items;
      const item = items[itemId];
      // the tray changed under the drag (stale slots) or the chip is no longer in the tray: nothing saved, the chips spring back
      if (!pack || !place || !item || item.date || place.slot !== move.from || move.to < place.lo || move.to >= place.hi) return drag.trayAbandon();
      const cell = cellItems(items, item.week, item.columnId, item.id);
      const at = trayCellIndex(
        cell.map((i) => i.id),
        pack.ids.slice(place.lo, place.hi),
        move.from - place.lo,
        move.to - place.lo,
      );
      const { sortKey, rekey } = keyForInsert(cell, at);
      save(move.pack, 'Umsortiert', [...rekey, { itemId, before: { sortKey: item.sortKey }, after: { sortKey } }]);
    },
    [drag, save],
  );

  /** r13-kd6b: a block moved within its section's or all-day cell's group – the neighbour rule over the group's whole list. */
  const sortInList = useCallback(
    (itemId: Id, move: TraySortMove) => {
      const pack = listPlanRef.current.packs.get(move.pack);
      const place = listPlanRef.current.places.get(`${move.pack}|${itemId}`);
      const items = useAppStore.getState().items;
      const item = items[itemId];
      if (!pack || !place || !item || place.slot !== move.from || move.to < place.lo || move.to >= place.hi) return drag.trayAbandon();
      const group = pack.all.filter((it, k) => pack.keys[k] === place.key && it.id !== itemId);
      const r = listInsertKey({ list: group.map(entryOf), index: move.to - place.lo, item: entryOf(item), inCell: true, board: Object.values(items).map(entryOf) });
      if (r.sortKey === undefined && r.rekey.length === 0) return drag.trayAbandon();
      save(move.pack, 'Umsortiert', [...r.rekey, ...(r.sortKey !== undefined ? [{ itemId, before: { sortKey: item.sortKey }, after: { sortKey: r.sortKey } }] : [])]);
    },
    [drag, save, listPlanRef],
  );

  /**
   * r13-kd6b (requirement 3, V291-B after KD-E11): the key of an item dropped without a clock time into range `timeRangeId` of `date`
   * (its placement `after`) at index `at` of the shown section's sortable group – undefined or past its end: the end, after every
   * item of the section without a clock time, hidden ones included (it stays last when they show again). Returns the new key
   * (undefined = its key does it already) and the new keys of tied neighbours.
   */
  const rangeKey = useCallback((item: Item, after: Partial<Item>, date: IsoDate, timeRangeId: Id, at: number | undefined): { sortKey?: string; rekey: Patch[] } => {
    const { dayItems, sections } = daysRef.current;
    const index = sections.findIndex((s) => s.id === timeRangeId);
    if (index < 0) return { rekey: [] };
    const items = useAppStore.getState().items;
    const sortable = (list: readonly Item[]) => (sectionMembers(list.filter((it) => it.id !== item.id), sections)[index] ?? []).filter((it) => !it.start && !isRoutineDay(it));
    const shown = sortable(dayItems.get(date)?.timed ?? []);
    const end = at === undefined || at >= shown.length;
    const list = end ? sortable(Object.values(items).filter((it) => it.date === date)) : shown;
    const target = { id: item.id, sortKey: item.sortKey, week: after.week ?? item.week, columnId: after.columnId ?? item.columnId };
    const r = listInsertKey({ list: list.map(entryOf), index: end ? list.length : at, item: target, inCell: target.week === item.week && target.columnId === item.columnId, board: Object.values(items).map(entryOf) });
    // an insert's offsets (the gap) stay until the section shows the item (trayCommitted)
    if (!end) {
      if (timer.current) clearTimeout(timer.current);
      const pack = sectionPackId(date, timeRangeId);
      pending.current = { pack, ids: orderOf(pack) ?? [] };
      timer.current = setTimeout(() => endSort(false), SORT_WAIT_MS);
    }
    return { sortKey: r.sortKey, rekey: r.rekey };
  }, [endSort, orderOf]);

  // the keyboard (requirement 6): the lifted item, its pack, source slot, group and the slot shown now; the hint toast's number
  const { phase } = useDragShared();
  const keySort = useRef<{ itemId: Id; pack: string; src: number; lo: number; hi: number; slot: number; hint: number } | null>(null);
  const endKeySort = useCallback(() => {
    const k = keySort.current;
    keySort.current = null;
    if (useTrayKeyboard.getState().itemId !== undefined) useTrayKeyboard.setState({ itemId: undefined });
    if (k && useAppStore.getState().toast?.seq === k.hint) useAppStore.setState({ toast: undefined });
    return k;
  }, []);
  const cancelKeySort = useCallback(() => {
    const k = endKeySort();
    if (k) drag.showTraySort(k.pack, k.src, k.src);
  }, [drag, endKeySort]);
  const putDown = useCallback((itemId: Id, move: TraySortMove) => (trayPlanRef.current.packs.has(move.pack) ? sortInTray(itemId, move) : sortInList(itemId, move)), [sortInTray, sortInList]);
  useEffect(
    () =>
      subscribeTrayKeyboard({
        lift: (itemId, packId) => {
          if (keySort.current || pending.current || isDragActive(phase.value)) return false;
          const place = placeOf(packId, itemId);
          if (!place || !drag.showTraySort(place.pack, place.slot, place.slot)) return false;
          useAppStore.getState().showToast(KEYBOARD_LIFT_HINT);
          keySort.current = { itemId, pack: place.pack, src: place.slot, lo: place.lo, hi: place.hi, slot: place.slot, hint: useAppStore.getState().toast?.seq ?? -1 };
          useTrayKeyboard.setState({ itemId });
          onKeyLift(place.pack, (idsOf(place.pack) ?? []).slice(place.lo, place.hi));
          return true;
        },
        move: (dir) => {
          const k = keySort.current;
          if (!k) return false;
          const next = traySlotStep(k.slot, k.lo, k.hi, dir);
          if (next === k.slot || !drag.showTraySort(k.pack, k.src, next)) return false;
          k.slot = next;
          return true;
        },
        drop: () => {
          const k = endKeySort();
          if (!k || k.slot === k.src) return;
          drag.showTraySort(k.pack, k.src, k.slot, true);
          putDown(k.itemId, { pack: k.pack, from: k.src, to: k.slot });
        },
        cancel: cancelKeySort,
      }),
    [drag, phase, putDown, endKeySort, cancelKeySort, placeOf, idsOf, onKeyLift],
  );
  // the list changed under a lifted item (another device, the week, a filter): its slots are stale – back to rest
  useEffect(() => {
    const k = keySort.current;
    if (k && (trayPlan.places.get(`${k.pack}|${k.itemId}`) ?? listPlanRef.current.places.get(`${k.pack}|${k.itemId}`))?.slot !== k.src) cancelKeySort();
  }, [trayPlan, o.dayItems, listPlanRef, cancelKeySort]);
  useEffect(() => () => void endKeySort(), [endKeySort]);

  return { sortInTray, sortInList, rangeKey, cancelKeySort };
}

export type ListSortApi = ReturnType<typeof useListSort>;
