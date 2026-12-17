// Where a time range's content goes when the range itself cannot stay (r13-sr1 R13-SR1-B1 b, defaultLists.ts; r14-wn2 R14-WSCH-B3,
// importMerge.ts): the range with the same from–to, else the one it shares the most minutes with – never one by name or place,
// which would put a 14:00 appointment into the evening. Pure TypeScript, deterministic.

import { minutesOf } from './isoWeek';
import { byOrderThenId } from './order';
import type { Id, TimeRange } from './types';

/** Minutes two time ranges share (0: none – they only touch or lie apart). */
export function sharedMinutes(a: Pick<TimeRange, 'from' | 'to'>, b: Pick<TimeRange, 'from' | 'to'>): number {
  return Math.max(0, Math.min(minutesOf(a.to), minutesOf(b.to)) - Math.max(minutesOf(a.from), minutesOf(b.from)));
}

/**
 * The counterpart of `own` among `targets`: the same from–to, else the one it overlaps most (the first in order on a tie); none
 * when no target shares a minute with it.
 */
export function rangeCounterpart(own: Pick<TimeRange, 'from' | 'to'>, targets: readonly TimeRange[]): Id | undefined {
  const sorted = [...targets].sort(byOrderThenId);
  const same = sorted.find((x) => x.from === own.from && x.to === own.to);
  if (same) return same.id;
  let best: TimeRange | undefined;
  let most = 0;
  for (const x of sorted) {
    const shared = sharedMinutes(own, x);
    if (shared > most) {
      best = x;
      most = shared;
    }
  }
  return best?.id;
}
