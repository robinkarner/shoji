// What the calendar's detail card says about an item's stage (r13-kd7; moved here from CardChips.tsx in r14-gf8): the clock time,
// the time range with its short bounds, or „Ganztägig“. r14-gf8 (Überläufe Fund 5, Robin N222 „brutale Schlitzer“): as two
// texts – the name, which ends in „…“ where the card is narrow, and what follows it, which stays whole (the range's bounds or its
// load). Pure, deterministic.

import type { Item, TimeRange } from '../domain/types';

/** „08:00“ → „8“, „13:30“ → „13:30“: a range's bounds as short as they read (the card's „Nachmittagsschicht (13–17)“). */
export function shortHour(hhmm: string): string {
  const [h, m] = hhmm.split(':');
  return m === '00' ? String(Number(h)) : `${Number(h)}:${m}`;
}

/**
 * The stage chip's two texts: `name` (cut first) and `trail` (never cut). A clock time is one text („09:00–10:30“), a range its
 * name and its short bounds („(13–17)“) – or, with `load` (the range's load sentence „<name> · …“), its name and the load.
 */
export function stageParts(item: Pick<Item, 'start' | 'end' | 'timeRangeId'>, ranges: readonly TimeRange[], load = ''): { name: string; trail?: string } {
  if (item.start && item.end) return { name: `${item.start}–${item.end}` };
  const range = item.timeRangeId ? ranges.find((r) => r.id === item.timeRangeId) : undefined;
  if (!range) return { name: 'Ganztägig' };
  if (load.startsWith(`${range.name} `)) return { name: range.name, trail: load.slice(range.name.length + 1) };
  return { name: range.name, trail: `(${shortHour(range.from)}–${shortHour(range.to)})` };
}

/** What the stage chip says as one text: the clock time, the range with its bounds, „Ganztägig“. */
export function stageLabel(item: Pick<Item, 'start' | 'end' | 'timeRangeId'>, ranges: readonly TimeRange[]): string {
  const { name, trail } = stageParts(item, ranges);
  return trail ? `${name} ${trail}` : name;
}
