// The rows of the day plan as its view keeps them (r14-tp3, Auftrag runde14-1.1-tagesplan Paket TP3 requirements 1 and 5, TP-E13):
// - Sharing: each new computation of the day (dayParts, timelineRows) makes new row objects; a row that shows the same as before
//   keeps its old object (shareRows, shareEntries), so a row of the view subscribes to its own row and renders only when that one
//   changes – a check renders its row, a tick of the clock the now line and the running block (TP3 requirement 5).
// - Same: an entry is the same while it stands for the same stored item object (the store keeps an unchanged item's object) or the
//   same routine day object (the UI maps the calendar's cached routine day item to one RoutineDay object), with the same „seit …“.
// - The capsule at the rail (TP-E13): 1 px per minute, at least 60 px (the phone 58), at most 140 px – the prototype's TimedRow.
//   Nachbesserung r14-tp3 (R14-TP3-G1): the card of a row with a clock time stands as high as its capsule, both CAPSULE_INSET_PX from
//   the row's ends – one unit, as in A2.
// - Free time (R14-TP3-G2, B4): 0.3 px a minute between 34 and 64 (the prototype's); a past span has no text (TP1 gapText), so it
//   keeps only the rail's normal step (PAST_GAP_PX) – no band without content.
// - The width (R14-TP3-G4): beside the week's pool (TP5) where both fit, else the whole content's width (as at 820).
// - A running element (R14-TP3-G3): its now time stands on the left at the line's height; the start (top) and the end (bottom of the
//   time column) give way where the now time would touch them.
// Pure TypeScript, deterministic.

import type { DayEntry } from './dayEntry';
import type { DayRow } from './timeline';

/** The capsule's height per minute of a clock time (px, TP-E13). */
export const CAPSULE_PX_PER_MIN = 1;
/** The least and the most height of a row with a clock time (px, TP-E13; the phone's least is 58). */
export const CAPSULE_MIN_PX = 60;
export const CAPSULE_MIN_PX_PHONE = 58;
export const CAPSULE_MAX_PX = 140;

/** The height of the row of a clock time from `start` to `end` (minutes of the day). */
export function capsuleHeight(start: number, end: number, phone: boolean): number {
  const least = phone ? CAPSULE_MIN_PX_PHONE : CAPSULE_MIN_PX;
  return Math.max(least, Math.min(CAPSULE_MAX_PX, Math.max(0, end - start) * CAPSULE_PX_PER_MIN));
}

/** How far capsule and card of a row with a clock time stand from the row's ends (px). */
export const CAPSULE_INSET_PX = 5;

/** A free span's row: px a minute, least and most height, and a past span's height (px). */
export const GAP_PX_PER_MIN = 0.3;
export const GAP_MIN_PX = 34;
export const GAP_MAX_PX = 64;
export const PAST_GAP_PX = 20;

/** The height of a free span's row from `from` to `to` (minutes); a past one only the rail's step (it has no text). */
export function gapHeight(from: number, to: number, past: boolean): number {
  if (past) return PAST_GAP_PX;
  return Math.max(GAP_MIN_PX, Math.min(GAP_MAX_PX, Math.max(0, to - from) * GAP_PX_PER_MIN));
}

/** The widest timeline (the prototype's column), the week's pool beside it (TP5) with its gap, the least timeline beside it (px). */
export const TIMELINE_MAX_PX = 800;
export const DAY_POOL_PX = 300;
export const DAY_POOL_GAP_PX = 28;
export const TIMELINE_LEAST_BESIDE_PX = 700;

/** The timeline's width in a content `content` px wide: beside the pool where the timeline keeps its least width, else all of it. */
export function timelineWidth(content: number): number {
  const beside = content - DAY_POOL_PX - DAY_POOL_GAP_PX;
  return beside >= TIMELINE_LEAST_BESIDE_PX ? Math.min(TIMELINE_MAX_PX, beside) : Math.max(0, content);
}

/** The time column of a row: the start's line, the end's line and the now time's line (px). */
export const START_LINE_PX = 18;
export const END_LINE_PX = 16;
export const NOW_LINE_PX = 18;

/**
 * The top of the start time in a row with a clock time: on the line of the card's title (the card CAPSULE_INSET_PX below the row's
 * top, its title `cardPad` inside it – border and padding, DENSITY cardPaddingVertical), so time and title share one middle.
 */
export function timeTop(cardPad: number): number {
  return CAPSULE_INSET_PX + cardPad;
}

/**
 * A running row `height` px high, `share` of its time gone, its start time at `startTop`: the now time's top (its middle on the line
 * across the capsule) and whether the start (at the top of the time column) and the end (at its bottom, on the capsule's end) stand
 * beside it.
 */
export function runLabels(share: number, height: number, startTop: number): { nowTop: number; start: boolean; end: boolean } {
  const s = Math.max(0, Math.min(1, share));
  const middle = CAPSULE_INSET_PX + s * Math.max(0, height - 2 * CAPSULE_INSET_PX);
  const nowTop = middle - NOW_LINE_PX / 2;
  const endTop = height - CAPSULE_INSET_PX - END_LINE_PX;
  return { nowTop, start: nowTop >= startTop + START_LINE_PX, end: nowTop + NOW_LINE_PX <= endTop };
}

/** Two entries show the same: the same stored item or routine day object, the same „seit …“. */
export function sameEntry(a: DayEntry, b: DayEntry): boolean {
  return a.id === b.id && a.item === b.item && a.routine === b.routine && a.since === b.since;
}

/** Two rows show the same (kind, key, place, state and what they hold). */
export function sameRow(a: DayRow, b: DayRow): boolean {
  if (a.kind !== b.kind || a.key !== b.key) return false;
  switch (a.kind) {
    case 'range': {
      const o = b as typeof a;
      const l = a.load;
      const m = o.load;
      return a.range === o.range && a.at === o.at && l.plannedMin === m.plannedMin && l.capacityMin === m.capacityMin && l.withoutDuration === m.withoutDuration && l.fill === m.fill && l.overMin === m.overMin;
    }
    case 'item': {
      const o = b as typeof a;
      return sameEntry(a.entry, o.entry) && a.at === o.at && a.start === o.start && a.end === o.end && a.rangeId === o.rangeId && a.past === o.past && a.run?.left === o.run?.left && a.run?.share === o.run?.share;
    }
    case 'gap': {
      const o = b as typeof a;
      return a.from === o.from && a.to === o.to && a.rangeId === o.rangeId && a.open === o.open && a.taken === o.taken && a.free === o.free && a.now === o.now && a.past === o.past && a.labelled === o.labelled;
    }
    case 'now':
      return a.at === (b as typeof a).at;
  }
}

/**
 * `next` with every row that shows the same as its namesake in `prev` replaced by that old object; an item row that changed only in
 * its place or state (a tick moved its run, it became past) keeps its old entry, so its card does not render for the clock.
 */
export function shareRows(prev: readonly DayRow[], next: readonly DayRow[]): DayRow[] {
  const old = new Map(prev.map((r) => [r.key, r] as const));
  return next.map((r) => {
    const o = old.get(r.key);
    if (!o) return r;
    if (sameRow(o, r)) return o;
    return o.kind === 'item' && r.kind === 'item' && o.entry !== r.entry && sameEntry(o.entry, r.entry) ? { ...r, entry: o.entry } : r;
  });
}

/** `next` with every entry that shows the same as its namesake in `prev` replaced by that old object. */
export function shareEntries(prev: readonly DayEntry[], next: readonly DayEntry[]): DayEntry[] {
  const old = new Map(prev.map((e) => [e.id, e] as const));
  return next.map((e) => {
    const o = old.get(e.id);
    return o && sameEntry(o, e) ? o : e;
  });
}

/** The keys of a list, one string: the same string while the list keeps its rows and their order. */
export function keysOf(list: readonly { key: string }[]): string {
  return list.map((r) => r.key).join('\n');
}
