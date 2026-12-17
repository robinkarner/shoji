// Is a card being dragged (board, phone, calendar)? A plain flag for the JS side (r13-w2, W2 requirement 1): the store's
// ensureRecurringWeeks never writes during a drag – it would add or remove cards under the moving finger and its landing places
// (G2 no. 5, W-E9 „nie während eines Ziehens“) – and waits until after the drop. DragProvider sets it from its ghost (the ghost
// is mounted from the lift until the drop or cancel has landed). No React, no SharedValue: the store reads it at once.
// r13-g23 (G23-E1): a new day waits for the drop too (appStore startDayClock) – it lays the cards of „Heute“ out anew.
// WN1 (RV-W1-3): with the dragged card's id – rows another tab wrote are read after DAY_DRAG_WAIT_MS of a drag, all but this card.

let busy = false;
let dragged: string | undefined;
const waiters = new Set<() => void>();

/** DragProvider: a ghost is up (true, with its card) or gone (false); going idle runs what waited, in order. */
export function setDragBusy(next: boolean, itemId?: string): void {
  dragged = next ? itemId : undefined;
  if (busy === next) return;
  busy = next;
  if (busy) return;
  for (const run of [...waiters]) {
    waiters.delete(run);
    run();
  }
}

export function isDragBusyJs(): boolean {
  return busy;
}

/** The card being dragged (undefined: none, or the ghost did not name it). */
export function draggedItemJs(): string | undefined {
  return busy ? dragged : undefined;
}

/**
 * Runs `run` now when no drag is going on, else right after the drag ended (once). Returns its cancel (r13-g23: the day clock
 * stops waiting when it is stopped).
 */
export function whenNoDrag(run: () => void): () => void {
  if (!busy) {
    run();
    return () => {};
  }
  waiters.add(run);
  return () => {
    waiters.delete(run);
  };
}
