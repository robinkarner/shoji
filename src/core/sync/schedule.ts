// When the automatic sync runs (r13-s2 requirement 7): at start, on the way back into the foreground and a few seconds after
// the last local change – never two runs at the same time (syncStore: one run in flight) and automatic runs at most every
// AUTO_MIN_INTERVAL_MS. A change inside that window is not dropped: its run waits until the window is over.
// r13-su2 (requirements 1 to 3, AZ-4, AZ-5; Robin N181 „live syncing … möglichst schnell“): the throttle holds only between the
// runs of a series of local changes – the first run of a series (R13-SU2-B1: whatever ran just before it) starts
// CHANGE_DEBOUNCE_MS after its last change; a run after a change
// query that found something, after the return into the foreground and a retry never wait for it. The folder is asked every
// FOLDER_POLL_MS in the foreground (a local listing costs no network); a run that waits for the store tries again after
// WAIT_RETRY_MS; a store over HTTP that is offline or busy is asked again after a growing back-off (retryDelay), at once when the
// network comes back or the app returns.

/** Automatic runs (start, foreground, after a change) at most this often; „Jetzt abgleichen“ always runs. */
export const AUTO_MIN_INTERVAL_MS = 30_000;
/** A run follows this long after the last local change (a burst of changes makes one run). */
export const CHANGE_DEBOUNCE_MS = 5_000;
/** r13-su2: a local change this close to the one before belongs to the same series (the throttle holds between its runs). */
export const SERIES_GAP_MS = AUTO_MIN_INTERVAL_MS;
/** r13-su2 (requirement 1): the change query of a folder asks this often in the foreground (none in the background). */
export const FOLDER_POLL_MS = 15_000;
/** r13-su2 (P-SU2-3): a run that ended waiting for the store tries again after these pauses, then in the poll's rhythm. */
export const WAIT_RETRY_MS: readonly number[] = [3_000, 6_000, 12_000];
/** r13-su2 (requirement 3): the first back-off of a store over HTTP after a failed automatic run; it doubles up to RETRY_MAX_MS. */
export const RETRY_BASE_MS = 2_000;
export const RETRY_MAX_MS = 15 * 60_000;

/** r13-su2 (R13-SU2-B1): the run that finished last – when it started and when it ended. */
export interface LastRun {
  readonly startedAt: number;
  readonly finishedAt: number;
}

/** No run finished yet. */
export const NO_RUN: LastRun = { startedAt: Number.NEGATIVE_INFINITY, finishedAt: Number.NEGATIVE_INFINITY };

/**
 * r13-su2 (R13-SU2-B1): when the series of a change at `at` began – `at` itself after a quiet phase (SERIES_GAP_MS or more since
 * the change before), else the start of the series so far.
 */
export function seriesStartOf(at: number, previousChangeAt: number, seriesStartedAt: number): number {
  return at - previousChangeAt < SERIES_GAP_MS ? seriesStartedAt : at;
}

/**
 * r13-su2 (R13-SU2-B1): a run of the series has run – the run that finished last started when the series had begun (it read its
 * changes). Only then the throttle holds; a run that ended just before (start, return, query, connect) or that was underway when
 * the series began does not count.
 */
export function seriesRan(seriesStartedAt: number, lastRun: LastRun): boolean {
  return lastRun.startedAt >= seriesStartedAt;
}

/**
 * Milliseconds from `now` until the run after a change: CHANGE_DEBOUNCE_MS after it; r13-su2: once a run of the series of changes
 * begun at `seriesStartedAt` ran (seriesRan), also not before the throttle allows – the first run of a series never waits for it
 * (requirement 2: „der erste Lauf nach einer Ruhephase startet 5 s nach der Änderung“).
 */
export function changeRunDelay(now: number, lastChangeAt: number, seriesStartedAt: number, lastRun: LastRun): number {
  const debounced = lastChangeAt + CHANGE_DEBOUNCE_MS;
  const at = seriesRan(seriesStartedAt, lastRun) ? Math.max(debounced, lastRun.finishedAt + AUTO_MIN_INTERVAL_MS) : debounced;
  return Math.max(0, at - now);
}

/**
 * r13-su2 (requirement 3): the pause before automatic retry `attempt` (0-based) of a store over HTTP – 2 s, 4 s, 8 s … at most
 * 15 min; a store's Retry-After is kept when it asks for longer.
 */
export function retryDelay(attempt: number, retryAfterMs?: number): number {
  const step = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.max(0, Math.min(attempt, 30)));
  return Math.max(step, retryAfterMs ?? 0);
}
