// The clock time a dated item takes when it changes to „Uhrzeit“ (r14-gl3 part F, G-E12; N372): the start of its time
// range – an item of „Abend“ 18:00–22:00 starts at 18:00 and its block stays in the evening – with its own duration (dragDuration:
// a clock time's span, else its estimate, else the default; never below 15 min), the end at 23:59 at the latest (a start so late
// that 15 min no longer fit moves back, as rangeDropTime does). Without a range, or with a range deleted meanwhile, 09:00 as before.
// One rule for „Uhrzeit …“ of the detail card (itemCommands openTimeField) and the switch „Uhrzeit“ of the details and the sheet
// (itemPicks timeModePick). Überholt: always 09:00 (DEFAULT_TIME_START_MIN in itemCommands, 9 * 60 in itemPicks).
// Pure TypeScript, deterministic.

import { dragDuration } from './duration';
import { minutesOf } from './isoWeek';
import type { Item, TimeRange } from './types';
import { MIN_DURATION_MIN } from './validate';

/** Where a clock time starts without a range: 09:00. */
export const DEFAULT_CLOCK_START_MIN = 9 * 60;
/** The last minute of a day (Plan §5.2). */
const DAY_LAST_MIN = 23 * 60 + 59;

/** The start and duration (minutes) of the clock time `item` takes in its range – see the head. */
export function clockTimeInRange(
  item: Pick<Item, 'timeRangeId' | 'start' | 'end' | 'durationMin'>,
  ranges: readonly Pick<TimeRange, 'id' | 'from'>[],
  defaultDurationMin: number,
): { startMin: number; durationMin: number } {
  const duration = dragDuration(item, defaultDurationMin);
  const range = item.timeRangeId === undefined ? undefined : ranges.find((r) => r.id === item.timeRangeId);
  const from = range ? minutesOf(range.from) : DEFAULT_CLOCK_START_MIN;
  const end = Math.min(DAY_LAST_MIN, from + duration);
  const start = Math.min(from, end - MIN_DURATION_MIN);
  return { startMin: start, durationMin: end - start };
}
