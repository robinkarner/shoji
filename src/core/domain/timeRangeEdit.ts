// Zeitbereiche direkt im Kalender bearbeiten (Design-Runde 7, Konzept §5 „Ziehen am Rand ändert von–bis“), freie Stelle für
// einen neuen Bereich finden. Reine Funktionen auf Minuten; die Oberfläche rechnet Pixel über die Abbildung minuteToY/yToMinute
// (timeRangeLayout.ts).
// r13-kd1 (KV-06, KD-E1 A, CAL-02): boundaries instead of single edges. Two ranges without a gap share one line, the divider
// (Teiler): it moves both, Alt only the side that shrinks (a gap opens). An edge with a gap moves alone and, on reaching its
// neighbour, pushes the neighbour's edge along until the neighbour has 15 min; drawn back in the same drag the neighbour's edge
// follows at most to where it was (pushed, never pulled). Never an overlap (I7), every range keeps 15 min.
// KV-07: a whole range moves with its duration and pushes its neighbours the same way (moveSpan, snapMove, moveEdges, applyMove,
// moveRange); the window fits overlapped neighbours instead of stopping (fitNeighbours); a gap of 30 min and more takes a new
// range that fills it (GAP_ADD_MIN, newRangeIn); one rule for „+ Bereich“ everywhere (freeRangeSlot).
// r13-g17 (G17-E5, CAL-26): the same two rules settle the overlaps a sync leaves – the younger range stays, the older ones are
// fitted or get a gap (settleRanges, called by materialize).
// r13-kb1 (KB1-E1, R13-KD1-B8): the window and the list in the settings save through one rule (fitRangeEdit) with the same
// hints (fitNoticeText, fitBlockedText).

import { hhmmOf, minutesOf } from './isoWeek';
import type { Item, TimeRange } from './types';

/** Letzte Minute des Tages (Entscheidung 7: Zeitbereiche enden spätestens 23:59). */
export const RANGE_DAY_END = 24 * 60 - 1;
/** Mindestdauer eines Zeitbereichs beim Ziehen (wie Extended bei Elementen). */
export const RANGE_MIN_MIN = 15;

export type RangeEdge = 'from' | 'to';

/** Kind of a boundary: the end of the range above, the start of the range below, or the line two ranges share. */
export const BOUNDARY_END = 0;
export const BOUNDARY_START = 1;
export const BOUNDARY_DIVIDER = 2;
export type BoundaryKind = typeof BOUNDARY_END | typeof BOUNDARY_START | typeof BOUNDARY_DIVIDER;

/** A line in the axis that can be dragged: an edge of one range, or the divider of two ranges without a gap. */
export interface RangeBoundary {
  /** Stable key: „id:to“ / „id:from“ for an edge, „above|below“ for a divider. */
  key: string;
  kind: BoundaryKind;
  minute: number;
  /** Range whose end is this line (END, DIVIDER); empty for START. */
  above: string;
  /** Range whose start is this line (START, DIVIDER); empty for END. */
  below: string;
}

/**
 * What a drag of one boundary may do, computed once per set on the JS thread so the worklet only snaps numbers
 * (snapBoundary, boundaryEdges).
 */
export interface BoundarySpan {
  kind: BoundaryKind;
  /** Minute of the line before the drag. */
  base: number;
  /** Lowest and highest minute of the line: the range's own 15 min, the neighbour's 15 min when pushing, 00:00 and 23:59. */
  lo: number;
  hi: number;
  /** Snap step in minutes (≥ 1). */
  step: number;
  /** Edge of the neighbour a push moves: its start (END) or its end (START); −1 = no neighbour, nothing to push. */
  push: number;
}

const sortByStart = (ranges: readonly TimeRange[]) => [...ranges].sort((a, b) => minutesOf(a.from) - minutesOf(b.from));

/** Boundaries of a set in time order: per pair of neighbours one divider (no gap) or two edges (gap); outer edges first and last. */
export function rangeBoundaries(ranges: readonly TimeRange[]): RangeBoundary[] {
  const sorted = sortByStart(ranges);
  const out: RangeBoundary[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const r = sorted[i];
    const prev = sorted[i - 1];
    if (!prev || minutesOf(prev.to) !== minutesOf(r.from)) out.push({ key: `${r.id}:from`, kind: BOUNDARY_START, minute: minutesOf(r.from), above: '', below: r.id });
    const next = sorted[i + 1];
    if (next && minutesOf(next.from) === minutesOf(r.to)) out.push({ key: `${r.id}|${next.id}`, kind: BOUNDARY_DIVIDER, minute: minutesOf(r.to), above: r.id, below: next.id });
    else out.push({ key: `${r.id}:to`, kind: BOUNDARY_END, minute: minutesOf(r.to), above: r.id, below: '' });
  }
  return out;
}

/** Room of boundary `b` in `ranges` at snap `snap`; undefined when its ranges are gone. */
export function boundarySpan(ranges: readonly TimeRange[], b: RangeBoundary, snap: number): BoundarySpan | undefined {
  const sorted = sortByStart(ranges);
  const step = snap > 0 ? snap : 1;
  const at = (id: string) => sorted.findIndex((r) => r.id === id);
  let lo: number;
  let hi: number;
  let push = -1;
  if (b.kind === BOUNDARY_END) {
    const i = at(b.above);
    if (i < 0) return undefined;
    const next = sorted[i + 1];
    lo = minutesOf(sorted[i].from) + RANGE_MIN_MIN;
    hi = next ? minutesOf(next.to) - RANGE_MIN_MIN : RANGE_DAY_END;
    if (next) push = minutesOf(next.from);
  } else if (b.kind === BOUNDARY_START) {
    const i = at(b.below);
    if (i < 0) return undefined;
    const prev = sorted[i - 1];
    lo = prev ? minutesOf(prev.from) + RANGE_MIN_MIN : 0;
    hi = minutesOf(sorted[i].to) - RANGE_MIN_MIN;
    if (prev) push = minutesOf(prev.to);
  } else {
    const i = at(b.above);
    const j = at(b.below);
    if (i < 0 || j < 0) return undefined;
    lo = minutesOf(sorted[i].from) + RANGE_MIN_MIN;
    hi = minutesOf(sorted[j].to) - RANGE_MIN_MIN;
  }
  // a set that already breaks a limit (a short range from another device) never makes the line jump at the press
  return { kind: b.kind, base: b.minute, lo: Math.min(lo, b.minute), hi: Math.max(hi, b.minute), step, push };
}

/** Minute of the line for a pointer at `rawMinute` (worklet, per move): snapped to the grid, then held within lo..hi. */
export function snapBoundary(span: BoundarySpan, rawMinute: number): number {
  'worklet';
  const snapped = Math.round(rawMinute / span.step) * span.step;
  return Math.max(span.lo, Math.min(span.hi, snapped));
}

/**
 * The two edges a line at `lead` sets (worklet): the end of the range above and the start of the range below, −1 where an edge
 * stays. END and START push the neighbour only past its old place; the divider moves both, with `alt` only the side that shrinks.
 */
export function boundaryEdges(span: BoundarySpan, lead: number, alt: boolean): { upperTo: number; lowerFrom: number } {
  'worklet';
  if (span.kind === BOUNDARY_END) return { upperTo: lead, lowerFrom: span.push >= 0 && lead > span.push ? lead : -1 };
  if (span.kind === BOUNDARY_START) return { upperTo: span.push >= 0 && lead < span.push ? lead : -1, lowerFrom: lead };
  if (!alt) return { upperTo: lead, lowerFrom: lead };
  if (lead < span.base) return { upperTo: lead, lowerFrom: -1 };
  if (lead > span.base) return { upperTo: -1, lowerFrom: lead };
  return { upperTo: -1, lowerFrom: -1 };
}

/** Ranges that change when boundary `b` of `ranges` stands at `lead` (for the store: one undo entry, KV-06 (5)). */
export function applyBoundary(ranges: readonly TimeRange[], b: RangeBoundary, span: BoundarySpan, lead: number, alt: boolean): TimeRange[] {
  const { upperTo, lowerFrom } = boundaryEdges(span, lead, alt);
  const sorted = sortByStart(ranges);
  const out: TimeRange[] = [];
  const upperId = b.kind === BOUNDARY_START ? sorted[sorted.findIndex((r) => r.id === b.below) - 1]?.id : b.above;
  const lowerId = b.kind === BOUNDARY_END ? sorted[sorted.findIndex((r) => r.id === b.above) + 1]?.id : b.below;
  const upper = upperId ? sorted.find((r) => r.id === upperId) : undefined;
  const lower = lowerId ? sorted.find((r) => r.id === lowerId) : undefined;
  if (upper && upperTo >= 0 && hhmmOf(upperTo) !== upper.to) out.push({ ...upper, to: hhmmOf(upperTo) });
  if (lower && lowerFrom >= 0 && hhmmOf(lowerFrom) !== lower.from) out.push({ ...lower, from: hhmmOf(lowerFrom) });
  return out;
}

/**
 * The whole set after a drag of boundary `key` by `deltaMin` at snap `snap` (KV-06; replaces the stop at the neighbour of
 * dragRangeEdge): the same rules as snapBoundary and boundaryEdges. Unknown key: the set unchanged.
 */
export function dragRangeBoundary(ranges: readonly TimeRange[], key: string, deltaMin: number, snap: number, alt = false): TimeRange[] {
  const b = rangeBoundaries(ranges).find((x) => x.key === key);
  const span = b && boundarySpan(ranges, b, snap);
  if (!b || !span) return [...ranges];
  const changed = applyBoundary(ranges, b, span, snapBoundary(span, span.base + deltaMin), alt);
  const byId = new Map(changed.map((r) => [r.id, r]));
  return ranges.map((r) => byId.get(r.id) ?? r);
}

// ── KV-07: a whole range moves, the window fits its neighbours, a range fills a gap ──

/**
 * What a drag of a whole range may do (KV-07), computed once per set on the JS thread so the worklet only snaps numbers: the
 * range keeps its duration and pushes its neighbours' edges like an edge does (KV-06) – each neighbour keeps 15 min, pushed,
 * never pulled (a range moved away from a neighbour without a gap opens one).
 */
export interface MoveSpan {
  /** Start of the range before the drag. */
  base: number;
  dur: number;
  /** Lowest and highest start: the neighbours keep 15 min, the day 00:00 to 23:59. */
  lo: number;
  hi: number;
  step: number;
  /** End of the neighbour above (−1 = none): a start above it pushes it. */
  pushUp: number;
  /** Start of the neighbour below (−1 = none): an end below it pushes it. */
  pushDown: number;
}

/** Room of range `id` in `ranges` for a move at snap `snap`; undefined when it is gone. */
export function moveSpan(ranges: readonly TimeRange[], id: string, snap: number): MoveSpan | undefined {
  const sorted = sortByStart(ranges);
  const i = sorted.findIndex((r) => r.id === id);
  if (i < 0) return undefined;
  const base = minutesOf(sorted[i].from);
  const dur = minutesOf(sorted[i].to) - base;
  const prev = sorted[i - 1];
  const next = sorted[i + 1];
  const lo = prev ? minutesOf(prev.from) + RANGE_MIN_MIN : 0;
  const hi = (next ? minutesOf(next.to) - RANGE_MIN_MIN : RANGE_DAY_END) - dur;
  return {
    base,
    dur,
    lo: Math.min(lo, base),
    hi: Math.max(hi, base),
    step: snap > 0 ? snap : 1,
    pushUp: prev ? minutesOf(prev.to) : -1,
    pushDown: next ? minutesOf(next.from) : -1,
  };
}

/** Start of the moved range for a raw start `rawFrom` (worklet, per move): snapped to the grid, then held within lo..hi. */
export function snapMove(span: MoveSpan, rawFrom: number): number {
  'worklet';
  const snapped = Math.round(rawFrom / span.step) * span.step;
  return Math.max(span.lo, Math.min(span.hi, snapped));
}

/** The neighbours' edges a start `from` sets (worklet): the end of the one above, the start of the one below; −1 where one stays. */
export function moveEdges(span: MoveSpan, from: number): { upperTo: number; lowerFrom: number } {
  'worklet';
  return {
    upperTo: span.pushUp >= 0 && from < span.pushUp ? from : -1,
    lowerFrom: span.pushDown >= 0 && from + span.dur > span.pushDown ? from + span.dur : -1,
  };
}

/** Ranges that change when range `id` starts at `from` (the range and the neighbours it pushed: one undo entry). */
export function applyMove(ranges: readonly TimeRange[], id: string, span: MoveSpan, from: number): TimeRange[] {
  const sorted = sortByStart(ranges);
  const i = sorted.findIndex((r) => r.id === id);
  if (i < 0 || from === span.base) return [];
  const { upperTo, lowerFrom } = moveEdges(span, from);
  const out: TimeRange[] = [{ ...sorted[i], from: hhmmOf(from), to: hhmmOf(from + span.dur) }];
  const prev = sorted[i - 1];
  const next = sorted[i + 1];
  if (prev && upperTo >= 0) out.push({ ...prev, to: hhmmOf(upperTo) });
  if (next && lowerFrom >= 0) out.push({ ...next, from: hhmmOf(lowerFrom) });
  return out;
}

/** The whole set after moving range `id` by `deltaMin` at snap `snap` (KV-07); unknown id: the set unchanged. */
export function moveRange(ranges: readonly TimeRange[], id: string, deltaMin: number, snap: number): TimeRange[] {
  const span = moveSpan(ranges, id, snap);
  if (!span) return [...ranges];
  const changed = applyMove(ranges, id, span, snapMove(span, span.base + deltaMin));
  const byId = new Map(changed.map((r) => [r.id, r]));
  return ranges.map((r) => byId.get(r.id) ?? r);
}

/** One neighbour the window adjusts: its edge `edge` moves to `minute` (for the text „Nachmittag beginnt dann 13:30“). */
export interface FitNote {
  id: string;
  name: string;
  edge: RangeEdge;
  minute: number;
}

/**
 * The window's „Übernehmen und anpassen“ (KV-07, instead of the stop at an overlap): every range the edited `draft` overlaps
 * is cut back to it – one that starts before the draft ends at the draft's start, every other starts at its end. `blocked` = a
 * neighbour that would keep less than 15 min (or lie inside the draft): then nothing is adjusted and the window stays shut.
 */
export function fitNeighbours(ranges: readonly TimeRange[], draft: TimeRange): { changed: TimeRange[]; notes: FitNote[]; blocked: TimeRange | undefined } {
  const d0 = minutesOf(draft.from);
  const d1 = minutesOf(draft.to);
  const changed: TimeRange[] = [];
  const notes: FitNote[] = [];
  let blocked: TimeRange | undefined;
  for (const o of sortByStart(ranges)) {
    if (o.id === draft.id) continue;
    const o0 = minutesOf(o.from);
    const o1 = minutesOf(o.to);
    if (!(o0 < d1 && d0 < o1)) continue;
    if (o0 < d0) {
      if (d0 - o0 < RANGE_MIN_MIN) blocked ??= o;
      else {
        changed.push({ ...o, to: hhmmOf(d0) });
        notes.push({ id: o.id, name: o.name, edge: 'to', minute: d0 });
      }
    } else if (o1 - d1 < RANGE_MIN_MIN) blocked ??= o;
    else {
      changed.push({ ...o, from: hhmmOf(d1) });
      notes.push({ id: o.id, name: o.name, edge: 'from', minute: d1 });
    }
  }
  return blocked ? { changed: [], notes: [], blocked } : { changed, notes, blocked: undefined };
}

/**
 * What saving an edited range does – one rule for the calendar's window and the list in the settings (r13-kb1, KB1-E1, AS-34 (a)
 * „Anschieben statt Sperren, die Einstellungsliste zieht nach“): the ranges `draft` overlaps are fitted (fitNeighbours); `write`
 * holds the draft and the fitted neighbours for one undo entry, empty when a neighbour would keep less than 15 min (`blocked`).
 */
export interface RangeFit {
  write: TimeRange[];
  notes: FitNote[];
  blocked: TimeRange | undefined;
  /** Undo label of the save. */
  label: string;
}

export function fitRangeEdit(ranges: readonly TimeRange[], draft: TimeRange): RangeFit {
  const fit = fitNeighbours(ranges, draft);
  if (fit.blocked) return { write: [], notes: [], blocked: fit.blocked, label: '' };
  const label = fit.notes.length === 0 ? 'Zeitbereich geändert' : fit.notes.length === 1 ? 'Zeitbereich geändert, Nachbar angepasst' : 'Zeitbereich geändert, Nachbarn angepasst';
  return { write: [draft, ...fit.changed], notes: fit.notes, blocked: undefined, label };
}

/** The hint before saving: every neighbour's new edge („Nachmittagsschicht beginnt dann 13:30 · …“); empty without one. */
export function fitNoticeText(notes: readonly FitNote[]): string {
  return notes.map((n) => `${n.name} ${n.edge === 'from' ? 'beginnt' : 'endet'} dann ${hhmmOf(n.minute)}`).join(' · ');
}

/** Why a save is shut: the neighbour that would keep less than 15 min. */
export function fitBlockedText(blocked: Pick<TimeRange, 'name'>): string {
  return `„${blocked.name}“ hätte dann weniger als ${RANGE_MIN_MIN} Minuten`;
}

/** A gap of at least this many minutes shows „+“ in the axis (KV-07): one click lays a range into exactly this gap. */
export const GAP_ADD_MIN = 30;

/** Ranges in time order (KV-07: the list in the settings, so a range from the lunch gap does not stand at the bottom). */
export function byStart(a: TimeRange, b: TimeRange): number {
  return minutesOf(a.from) - minutesOf(b.from) || a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** A new range „Neuer Bereich“ on `slot` with the next free order (one rule for calendar, settings and the gaps, E-29f A). */
export function newRangeIn(ranges: readonly TimeRange[], slot: { from: number; to: number }, id: string): TimeRange {
  return { id, name: 'Neuer Bereich', from: hhmmOf(slot.from), to: hhmmOf(slot.to), order: Math.max(-1, ...ranges.map((r) => r.order)) + 1 };
}

/**
 * Freie Stelle für einen neuen Bereich: die erste Lücke von mindestens `minDur` Minuten zwischen den Bereichen, sonst
 * nach dem letzten (bis zu 2 h), sonst vor dem ersten (bis zu 2 h); ohne Bereiche 08:00–12:00. undefined = kein Platz.
 */
export function freeRangeSlot(ranges: readonly TimeRange[], minDur = 60): { from: number; to: number } | undefined {
  const sorted = sortByStart(ranges);
  if (sorted.length === 0) return { from: 8 * 60, to: 12 * 60 };
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = minutesOf(sorted[i].to);
    const b = minutesOf(sorted[i + 1].from);
    if (b - a >= minDur) return { from: a, to: Math.min(b, a + 120) };
  }
  const lastTo = minutesOf(sorted[sorted.length - 1].to);
  if (RANGE_DAY_END - lastTo >= minDur) return { from: lastTo, to: Math.min(RANGE_DAY_END, lastTo + 120) };
  const firstFrom = minutesOf(sorted[0].from);
  if (firstFrom >= minDur) return { from: Math.max(0, firstFrom - 120), to: firstFrom };
  return undefined;
}

/** What settleRanges made of a set: the ranges without overlap, which ones it fitted, which ones found no room. */
export interface SettledRanges {
  ranges: TimeRange[];
  /** Ids of the ranges that were cut or moved (an older one against younger ones). */
  fitted: string[];
  /** Ranges for which the day has no gap of RANGE_MIN_MIN left (they stay out, as an overlap did before). */
  noRoom: TimeRange[];
}

const overlapsRange = (a: TimeRange, b: TimeRange) => minutesOf(a.from) < minutesOf(b.to) && minutesOf(b.from) < minutesOf(a.to);

/** `range` cut back to every range of `fixed` it overlaps, in time order (fitNeighbours); undefined = blocked. */
function cutAgainst(range: TimeRange, fixed: readonly TimeRange[]): TimeRange | undefined {
  let cut = range;
  for (const f of sortByStart(fixed)) {
    if (!overlapsRange(f, cut)) continue;
    const fit = fitNeighbours([cut], f);
    if (fit.blocked) return undefined;
    cut = fit.changed[0] ?? cut;
  }
  return cut;
}

/**
 * Overlaps after a sync (r13-g17, G17-E5, Durchsicht CAL-26): `youngestFirst` are the individually valid ranges ordered by the
 * write stamp of their `from`/`to`, youngest first. Each range that overlaps none of the ranges already fixed stays unchanged;
 * an older one is fitted like the window's „Übernehmen und anpassen“ (fitNeighbours) against every younger one it overlaps, in
 * time order. Is that blocked (less than RANGE_MIN_MIN would remain, or it lies inside a younger one), it gets the gap
 * freeRangeSlot(fixed, RANGE_MIN_MIN): its start at the start of the gap, its length min(own length, the gap) – freeRangeSlot
 * caps the gap at 2 h. No range is lost while the day has a gap of 15 minutes. Pure and deterministic: every device computes
 * the same from the same merged registers; nothing is written back.
 */
export function settleRanges(youngestFirst: readonly TimeRange[]): SettledRanges {
  const fixed: TimeRange[] = [];
  const fitted: string[] = [];
  const noRoom: TimeRange[] = [];
  for (const range of youngestFirst) {
    if (!fixed.some((f) => overlapsRange(f, range))) {
      fixed.push(range);
      continue;
    }
    const cut = cutAgainst(range, fixed);
    if (cut && !fixed.some((f) => overlapsRange(f, cut))) {
      fixed.push(cut);
      fitted.push(range.id);
      continue;
    }
    const gap = freeRangeSlot(fixed, RANGE_MIN_MIN);
    if (!gap) {
      noRoom.push(range);
      continue;
    }
    const own = minutesOf(range.to) - minutesOf(range.from);
    fixed.push({ ...range, from: hhmmOf(gap.from), to: hhmmOf(gap.from + Math.min(own, gap.to - gap.from)) });
    fitted.push(range.id);
  }
  return { ranges: fixed, fitted, noRoom };
}

/** How many items lie in the time range `rangeId` – the ones that fall back to their day when it is deleted (r12c/p18, V068). */
export function itemsInTimeRange(items: Record<string, Pick<Item, 'timeRangeId'>> | readonly Pick<Item, 'timeRangeId'>[], rangeId: string): number {
  let n = 0;
  for (const it of Array.isArray(items) ? items : Object.values(items)) if (it.timeRangeId === rangeId) n += 1;
  return n;
}

/**
 * The question's text before a time range with items goes (Robin V068: „wenn ein element einen zeitbereich hat den es nicht mehr
 * gibt -> keine auswahl mehr“): the items keep their day. `undefined` = no item in it, nothing to ask.
 */
export function rangeRemovalHint(count: number): string | undefined {
  if (count <= 0) return undefined;
  return count === 1 ? '1 Element verliert den Zeitbereich und bleibt am Tag' : `${count} Elemente verlieren den Zeitbereich und bleiben am Tag`;
}
