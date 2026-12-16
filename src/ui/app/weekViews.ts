// r14-wo (Auftrag runde14-1.0.2-teil-a, Paket WO; N224 question 10; E5): the register of the views
// that show weeks – the week board, the phone's board and the calendar. enterView (viewMemory.ts) reads the week in view of the
// view left and of the target and hands the target the shared week in the same synchronous step as the navigation (one commit,
// V061); the rule is core/domain/viewMemory handOver, what each view counts as its week core/layout/weekInView. Reading costs no
// render (refs and SharedValues). A view not mounted yet (tabs mount on their first visit) finds the handed week as its arrival
// when it mounts. Memory only (requirement 3: nothing is stored). Its own module, like transientLayers.ts: the views import it
// without importing the stores of viewMemory.ts.

import type { IsoWeek, ViewKey } from '@/core/domain/types';

/** A mounted view with weeks: what it shows now, and showing another week (only called with a week other than its own). */
export interface WeekView {
  read: () => IsoWeek | undefined;
  show: (week: IsoWeek) => void;
  /** r14-gl5 (requirement 5): its vertical scroll (contentOffset.y) for the device log; left out where a view has none to tell. */
  offsetY?: () => number;
}

const views = new Map<ViewKey, WeekView>();
const arrivals = new Map<ViewKey, IsoWeek>();

/**
 * A view with weeks registers while mounted (an effect of its component); the registration also takes its arrival – the view has
 * started in it. Returns the unregistration (only its own: a successor of the same view key may have registered meanwhile).
 */
export function registerWeekView(view: ViewKey, w: WeekView): () => void {
  views.set(view, w);
  arrivals.delete(view);
  return () => {
    if (views.get(view) === w) views.delete(view);
  };
}

/** The week in view of `view` as it shows it now; undefined when the view is not mounted or cannot tell yet. */
export function readWeekOf(view: ViewKey | null): IsoWeek | undefined {
  return view ? views.get(view)?.read() : undefined;
}

/** The vertical scroll of `view` (contentOffset.y) for the device log; undefined when not mounted or it has none to tell. */
export function readOffsetOf(view: ViewKey | null): number | undefined {
  return view ? views.get(view)?.offsetY?.() : undefined;
}

/** `view` is to show `week`: at once when it is mounted, else as its arrival when it mounts (arrivalWeek). */
export function showWeekIn(view: ViewKey, week: IsoWeek): void {
  const w = views.get(view);
  if (w) w.show(week);
  else arrivals.set(view, week);
}

/**
 * r14-gl5 (KP-8, Auftrag runde14-1.1-grundlagen GL5 Anf. 2): the tree of `view` is swapped for another one under the same key – the
 * week board for the phone's board below 768 px (Split View, Stage Manager) and back (index.tsx). The successor starts in `week`, the
 * week the leaving tree showed (read before the swap, while it is still mounted); without it the successor stood on the current week.
 */
export function handToSuccessor(view: ViewKey, week: IsoWeek | undefined): void {
  if (week !== undefined) arrivals.set(view, week);
}

/** The week a view mounting now starts in, when a switch handed it one before it was mounted (read in its first render). */
export function arrivalWeek(view: ViewKey): IsoWeek | undefined {
  return arrivals.get(view);
}

/** Tests: forget every registration and arrival. */
export function resetWeekViews(): void {
  views.clear();
  arrivals.clear();
}
