// What a card of a project column reads from the store (r13-u8, U8 requirements 2, 7 and 8): the name of the stage its arrow leads
// into, as a primitive (the next stage's label, or null), so a card renders only when its own arrow changes – an advance renders the
// one card that moved, never its neighbours, never per drag or scroll frame (the store does not change then). The same arrow with
// its press at every place that shows the circle: useStageAdvance (src/ui/board/stageArrow.ts – apart, it reaches the router).
// The cells whose folded „Done“ was opened (U8 requirement 7: „Tipp klappt auf“) live in a small store of their own – the session's
// board state, never data. Board and phone (R13-U8-B5) share the line „holen“ (carryLabels) and the fold that follows the selection
// (useFoldFollowsSelection).

import { useEffect } from 'react';
import { create } from 'zustand';

import type { SlotColumn } from '@/core/domain/slots';
import { inFoldedDone, stageCarryLabel, stageControl, stageFolded, stageFoldKey } from '@/core/domain/stages';
import { carryOf } from '@/core/domain/todayCarry';
import type { Id, IsoWeek, Item } from '@/core/domain/types';
import { boardFirstWeek } from '@/core/layout/weekWindow';

import { type AppState, useAppStore } from './appStore';

/** The label of the stage the arrow of `itemId` leads into; null = no arrow (not a project column, an appointment, done). */
export function selectStageNext(s: Pick<AppState, 'items' | 'columns'>, itemId: Id): string | null {
  const item = s.items[itemId];
  if (!item) return null;
  return stageControl(item, s.columns.find((c) => c.id === item.columnId))?.next.label ?? null;
}

export function useStageNext(itemId: Id): string | null {
  return useAppStore((s) => selectStageNext(s, itemId));
}

interface StageFolds {
  /** Cells (stageFoldKey) whose folded „Done“ was opened. */
  opened: Readonly<Record<string, true>>;
  open(week: IsoWeek, columnId: Id): void;
}

export const useStageFolds = create<StageFolds>((set, get) => ({
  opened: {},
  open(week, columnId) {
    const key = stageFoldKey(week, columnId);
    if (get().opened[key]) return;
    set({ opened: { ...get().opened, [key]: true } });
  },
}));

/** Opens the folded „Done“ of a cell (the tap on „✓ Done · 5“, a selection inside it). */
export function openStageFold(week: IsoWeek, columnId: Id): void {
  useStageFolds.getState().open(week, columnId);
}

/**
 * Opens the folded „Done“ of the cell of `item` when it is folded now (a project cell of a past week, not opened yet, „Erledigte
 * ausblenden“ off) – so a chosen card or one a key acts on stays in view when it goes into „Done“ (R13-U8-B6).
 */
export function openFoldOf(s: Pick<AppState, 'columns' | 'currentWeek' | 'settings'>, item: Pick<Item, 'week' | 'columnId'>): void {
  const col = s.columns.find((c) => c.id === item.columnId);
  if (stageFolded(col, item.week, s.currentWeek, !!useStageFolds.getState().opened[stageFoldKey(item.week, item.columnId)], s.settings.hideDone)) openStageFold(item.week, item.columnId);
}

/**
 * The quiet line of „holen“ per project column of the current week (U8 requirement 6): „2 offen aus KW 43“ – undefined when no
 * column has one. Board and phone (R13-U8-B5) show the same. r13-g23 (G23-E2): also above „Heute“ of a „Heute“ column (its open
 * dated tasks of past weeks, core todayCarry) – the same line, the same room in the layout. Counted from the board's fixed first
 * week (boardFirstWeek), never the loaded window: a jump to an old item widens that (R14-GF15-B4), the line must not grow by it.
 */
export function carryLabels(items: Readonly<Record<Id, Item>>, columns: readonly (SlotColumn & { id: Id })[], currentWeek: IsoWeek): Record<Id, string> | undefined {
  const out: Record<Id, string> = {};
  const firstWeek = boardFirstWeek(currentWeek);
  for (const c of columns) {
    const carry = carryOf(items, c.id, c, currentWeek, firstWeek);
    if (carry) out[c.id] = stageCarryLabel(carry);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * A selection inside a folded „Done“ (the calendar, a search, undo) opens it – a subscription, no render of the board; R13-U8-B6:
 * so does the chosen card moving into one (checked with D or the circle in a past week, dropped onto „✓ Done · 2“) – it stays
 * visible at the end of „Done“ with the details and the focus on it. Board and phone (R13-U8-B5).
 */
export function useFoldFollowsSelection(): void {
  useEffect(
    () =>
      useAppStore.subscribe((s, prev) => {
        const id = s.selectedItemId;
        if (!id) return;
        const it = s.items[id];
        if (id === prev.selectedItemId && it === prev.items[id]) return;
        if (!it || !inFoldedDone(it)) return;
        openFoldOf(s, it);
      }),
    [],
  );
}
