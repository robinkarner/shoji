// What a view tells its topbar (r12c/p15a; r13-gk3, Robin N187 „Macht da einfach ein Standard-Einstellungsmenü, das sich pro
// Seite einfach ändert, ganz rechts“; docs/runde13/n187/SPEZ.md §2.1, §3): every view announces – through a small module store,
// while it is mounted (the views stay mounted as tabs, D2) – the opener of its menu „Ansicht“ (key `viewMenu`: the press, its
// open face, the dot while something is hidden and the accessible name that says what) and, on the week board, the columns edit
// mode while it runs (key `edit`: „Fertig“ stands then 12 px before Rückgängig, SPEZ §3.3). The bar draws no page actions any more.
// Überholt durch N187 (r13-gk3): die Seitenaktionen als Knöpfe im Reiter der Kopfzeile (r12c/p15a, fs6 KZ-2: Arten command, toggle,
// mode, choice, menu; ihre Beschreibungen in core/layout/topbarTabs und die Breiten daraus).

import { useLayoutEffect } from 'react';
import type { View } from 'react-native';
import { create } from 'zustand';

import type { ViewKey } from './views';

/** The key of a view's menu „Ansicht“ and of the week board's columns edit mode. */
export const VIEW_MENU_ACTION = 'viewMenu';
export const EDIT_MODE_ACTION = 'edit';

export interface ViewAction {
  key: typeof VIEW_MENU_ACTION | typeof EDIT_MODE_ACTION;
  /** `menu`: opens the menu „Ansicht“; `mode`: a running mode that „Fertig“ ends. */
  kind: 'menu' | 'mode';
  /** The accessible name (and, while the dot shows, the tooltip). */
  accessibilityLabel: string;
  /** The pressed button's host comes along (the menu anchors to it). */
  onPress: (anchor: View | null) => void;
  /** menu: its list is open (the button's pressed face); mode: it runs. */
  active?: boolean;
  /** menu: the dot – something is hidden (done items, a column). */
  dot?: boolean;
  /** Web: data attributes on the button (`coleditor`: belongs to the columns edit mode, r12s/p12). */
  webData?: Record<string, string>;
}

interface ViewActionsState {
  byView: Partial<Record<ViewKey, readonly ViewAction[]>>;
}

/** The registered actions per view (read with useRegisteredViewActions). */
export const useViewActionsStore = create<ViewActionsState>(() => ({ byView: {} }));

const NONE: readonly ViewAction[] = [];

/**
 * Announce `view`'s actions while the calling component is mounted. Pass a memoized list (useMemo): a new list replaces the old one
 * in the same commit (layout effect – the bar never draws a stale state).
 */
export function useViewActions(view: ViewKey, actions: readonly ViewAction[]): void {
  useLayoutEffect(() => {
    useViewActionsStore.setState((s) => ({ byView: { ...s.byView, [view]: actions } }));
  }, [view, actions]);
  useLayoutEffect(
    () => () => {
      useViewActionsStore.setState((s) => {
        const next = { ...s.byView };
        delete next[view];
        return { byView: next };
      });
    },
    [view],
  );
}

/** The actions `view` has announced (an empty list before it did). */
export function useRegisteredViewActions(view: ViewKey): readonly ViewAction[] {
  return useViewActionsStore((s) => s.byView[view] ?? NONE);
}
