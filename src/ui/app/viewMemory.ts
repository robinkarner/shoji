// Memory per view, UI side (r12fs/fs5, N056 point 2, V284; core: src/core/domain/viewMemory.ts). One small store holds
// which view is shown and the parked state of the others; enterView hands over in ONE synchronous step – the memory, the item
// selection (appStore), the columns edit mode and „nur Griffe“ – so React renders the switch in one commit together with the
// navigation: no frame in which a view shows the selection of another (V061). A hidden view keeps showing its OWN selection
// (useOwnItemId): its panel stays open and unseen, and coming back nothing glides and the board does not lay out again.
// Overruled by N056: the old rule (owner 2026-10-10, leaveView in viewScene.ts).
// Transient layers (menus, popups, questions) do not survive a switch: enterView closes them (W10); modules whose store would
// import this one in a cycle register their closer (registerTransientLayer).
// r14-wo (N224 question 10, E5): the same step carries the week in view – board, phone's board and calendar register in
// weekViews.ts; a target showing another week goes there before the commit, the same week moves nothing.

import { Dimensions } from 'react-native';
import { create } from 'zustand';

import { dropMissing, EMPTY_VIEW_MEMORY, handOver, type ViewMemory, type ViewState } from '@/core/domain/viewMemory';
import type { Id, ViewKey } from '@/core/domain/types';
import { deviceLogOn, flowMoved, logDevice, startFlow } from '@/dev/deviceLog';
import { useCanvasUi } from '@/ui/canvas/canvasUi';
import { useAppStore } from '@/ui/state/appStore';
import { useColumnMenu, useColumnPopover, useColumnsEditor, useHandlesOnly, useItemDeleteAsk, useItemMenu, useMoveWeekAsk, useRangeRemoveAsk } from '@/ui/state/itemUi';

import { closeRegisteredLayers } from './transientLayers';
import { currentView } from './views';
import { readOffsetOf, readWeekOf, showWeekIn } from './weekViews';

export { registerTransientLayer } from './transientLayers';

/** Which view is shown and what the others parked. */
export const useViewMemory = create<ViewMemory>(() => EMPTY_VIEW_MEMORY);

/** Jumps to an item per view (enterView with `select`, goToItem): a jump brings its item into view even if it was selected. */
const useJumps = create<Partial<Record<ViewKey, number>>>(() => ({}));

/** Hook: how many jumps to an item `view` has had (the board's SelectionKeeper reveals on a new one). */
export function useJumpCount(view: ViewKey | null): number {
  return useJumps((j) => (view ? (j[view] ?? 0) : 0));
}

/**
 * Closes the menus, popups and questions of the view left (W10) – a view comes back as left, without a stray menu. The details'
 * question before deleting (fs8) and its menus register themselves (ConfirmDialog, Inspector).
 */
function closeTransientLayers(): void {
  useItemMenu.getState().hide();
  useColumnMenu.getState().hide();
  useColumnPopover.getState().hide(); // also the compartments window of a column (fs4)
  useMoveWeekAsk.getState().close();
  useRangeRemoveAsk.getState().close();
  useItemDeleteAsk.getState().close();
  useCanvasUi.getState().hideMenu();
  // r14-pt: the sheet with the pinboards too
  useCanvasUi.getState().showTransfer(undefined);
  closeRegisteredLayers();
}

/** The live state of the shown view, as the stores hold it (a deleted selection does not count). */
function liveViewState(): ViewState {
  const s = useAppStore.getState();
  const itemId = s.selectedItemId && s.items[s.selectedItemId] ? s.selectedItemId : undefined;
  return { itemId, columnsEdit: useColumnsEditor.getState().active, handlesOnly: useHandlesOnly.getState().id };
}

/**
 * Show `to`: park the live state of the view shown so far and restore the target's – or, with `select` (a jump to an item),
 * select only that. Call it right before the navigation, in the same event: every store is written synchronously here, so the
 * switch is one commit. Returns the restored state (switchView puts its item into the address).
 */
export function enterView(to: ViewKey, select?: Id): ViewState {
  closeTransientLayers();
  const items = useAppStore.getState().items;
  const mem = useViewMemory.getState();
  // before the first switch the memory does not know the shown view yet: the scene that showed last
  const from = mem.shown ?? currentView();
  // r14-wo (N224 question 10, E5): the week in view of the view left and of the target, read without a render
  const weeks = from === to ? {} : { shown: readWeekOf(from), target: readWeekOf(to) };
  const { mem: next, restore, week } = handOver(dropMissing({ ...mem, shown: from }, (id) => !!items[id]), to, liveViewState(), select, weeks);
  // r14-gl5 (requirement 5): the weeks read and the week handed over; the switch's flow starts here (nothing while the log is off)
  if (from !== to && deviceLogOn()) {
    logDevice(from ?? '-', 'leave', { y: readOffsetOf(from), to });
    logDevice(from ?? '-', 'enterView', { to, shown: weeks.shown, target: weeks.target, handed: week });
    startFlow('ansicht', to);
  }
  useViewMemory.setState(next, true);
  // another week than the target shows: it goes there in this same step (its state is set here, the navigation follows in the
  // same event – one commit); the same week sets nothing and the target stands exactly as it was left (GF4)
  const app = useAppStore.getState();
  if (week !== undefined) {
    // R14-WO-B1, B2: first the week board's rows reach the week with a view's worth of weeks after it (the window is taller than
    // the board's view) – mounted or on its first visit, its layout of this same commit has the row, and the week can stand on top
    if (to === 'board') app.reachBoardWeek(week, Dimensions.get('window').height);
    showWeekIn(to, week);
  }
  if (app.selectedItemId !== restore.itemId) app.select(restore.itemId);
  const columns = useColumnsEditor.getState();
  if (columns.active !== !!restore.columnsEdit) columns.setActive(!!restore.columnsEdit);
  const handles = useHandlesOnly.getState();
  if (handles.id !== restore.handlesOnly) handles.set(restore.handlesOnly);
  if (select !== undefined) useJumps.setState((j) => ({ ...j, [to]: (j[to] ?? 0) + 1 }));
  return restore;
}

/**
 * The tab scene of `view` became visible (layout effect, before its first paint): the first scene tells the memory which view
 * is shown; a switch that did not come through enterView (a path not known here) is handed over now, still before the paint.
 */
export function noteShownView(view: ViewKey): void {
  // r14-gl5 (requirement 5): the target's scene shows in the next frame – the switch's first movement; its scroll as it returns
  flowMoved('ansicht', view);
  if (deviceLogOn()) logDevice(view, 'return', { y: readOffsetOf(view), week: readWeekOf(view) });
  const shown = useViewMemory.getState().shown;
  if (shown === view) return;
  if (shown === null) useViewMemory.setState({ shown: view });
  else enterView(view);
}

/** Is `view` the shown one (also while a route lies on top)? Before the first scene every view counts as shown. */
function shownIs(mem: ViewMemory, view: ViewKey | null): boolean {
  return view === null || mem.shown === null || mem.shown === view;
}

/** Hook: is `view` the shown view? (null – outside a scene – counts as shown.) */
export function useIsShownView(view: ViewKey | null): boolean {
  return useViewMemory((m) => shownIs(m, view));
}

/**
 * The view's own selected item: the store's selection while the view is shown, its parked one while another view is shown;
 * undefined once the item no longer exists. A hidden view does not render for selections made elsewhere.
 */
export function useOwnItemId(view: ViewKey | null): Id | undefined {
  const mine = useIsShownView(view);
  const parked = useViewMemory((m) => (view ? m.parked[view]?.itemId : undefined));
  return useAppStore((s) => {
    const id = mine ? s.selectedItemId : parked;
    return id && s.items[id] ? id : undefined;
  });
}

/** The view's own „nur Griffe“ (live while shown, parked while hidden). */
export function useOwnHandlesOnly(view: ViewKey | null): Id | undefined {
  const mine = useIsShownView(view);
  const parked = useViewMemory((m) => (view ? m.parked[view]?.handlesOnly : undefined));
  const live = useHandlesOnly((s) => (mine ? s.id : undefined));
  return mine ? live : parked;
}
