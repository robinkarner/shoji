// Zeitbereiche als Abschnitte einer Tagesspalte (Plan §5.4, §6.4): Höhe ∝ Dauer, min. 64 px, Lücken ≥ 8 px.
// r13-kd1 (KV-08, CAL-18): fit first – the 64 px minimum holds only for the short band itself, the other bands share the rest
// in proportion, so one 15-min range no longer inflates every band. Every band then has a scale of its own; the minute ↔ y
// mapping (minuteToY / yToMinute, pure, worklet-ready, arrays as arguments) is the one source for axis, now line, edge drag and
// the zones of the boundaries (boundaryZones).

import { durationAmount } from '../domain/duration';
import { minutesOf } from '../domain/isoWeek';
import type { TimeRange } from '../domain/types';

const SECTION_MIN_PX = 64;
const GAP_MIN_PX = 8;
/**
 * Lowest scale of the long bands (px per minute, 15 px per hour): when the minimum heights hardly fit, the long bands keep at
 * least this much and the body scrolls instead of squeezing them flat (phone, many short ranges). Gestaltungsdetail (r13-kd1).
 */
export const RANGE_SCALE_FLOOR = 0.25;

export interface SectionLayout {
  id: string;
  name: string;
  fromMin: number;
  toMin: number;
  top: number;
  height: number;
}

export interface GapLayout {
  top: number;
  height: number;
  fromMin: number;
  toMin: number;
}

/**
 * The minute ↔ y mapping of a layout: sections and gaps as consecutive segments in time order (segment i covers the minutes
 * from[i]..to[i] on the pixels top[i]..top[i] + height[i]). Plain number arrays, so a worklet can take them as they are.
 */
export interface RangeScale {
  from: number[];
  to: number[];
  top: number[];
  height: number[];
}

export interface TimeRangeLayout {
  sections: SectionLayout[];
  gaps: GapLayout[];
  totalHeight: number;
  /** Scale of the bands above their minimum (px per minute); a band at its minimum height has a larger one of its own. */
  pxPerMin: number;
  scale: RangeScale;
}

/**
 * r14-ka1 (E12, Robin N215, N224 „das Problem mit der zu breiten Vormittag-, Nachmittagsschicht, Abendaktivität mit dieser Spalte“,
 * N235 Ansatz A R2): the ranges stand in a strip – 44 px at the touch (a finger's target across), 36 with a mouse – with their
 * short name and start time turned by −90° (rangeShortName). Überholt durch E12: die Achse nach dem längsten Namen, 88 bis 160 px
 * (`axisWidthFor`, `AXIS_WIDTH_DEFAULTS`, Plan §6.4).
 */
export const RANGE_STRIP = { touch: 44, mouse: 36 } as const;

/** The strip's width for the pointer (E12): 44 at the touch, 36 with a mouse – the same for every name. */
export function rangeStripWidth(touch: boolean): number {
  return touch ? RANGE_STRIP.touch : RANGE_STRIP.mouse;
}

/**
 * r14-ka1 (requirement 3): a band is at least as high as its turned short name plus this much – 8 px of air at either end of the
 * label. The label's length is measured by the caller (the platform's text measure), the layout takes it as a least height.
 */
export const RANGE_LABEL_AIR = 16;

/** The least height of a band whose turned label is `labelLength` px long (requirement 3; never below SECTION_MIN_PX). */
export function rangeLabelMinHeight(labelLength: number): number {
  return Math.max(SECTION_MIN_PX, Math.ceil(labelLength) + RANGE_LABEL_AIR);
}

/**
 * Abschnitt für eine Uhrzeit: der enthaltende, sonst der nächstliegende (Lücken, vor dem ersten, nach dem letzten).
 * Damit bleibt ein Stufe-3-Element im Zeitbereiche-Modus immer sichtbar (es gehört in genau einen Abschnitt). −1 ohne Abschnitte.
 */
export function sectionIndexForMinute(sections: readonly Pick<SectionLayout, 'fromMin' | 'toMin'>[], minute: number): number {
  let best = -1;
  let bestDist = Infinity;
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    if (minute >= s.fromMin && minute < s.toMin) return i;
    const dist = minute < s.fromMin ? s.fromMin - minute : minute - s.toMin + 1;
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

/**
 * Scale of the proportional segments when the whole fits `height` (water filling): every segment gets max(min, minutes · k),
 * and k is the largest value for which the sum is `height`. 0 when even the minimum heights do not fit.
 */
function fitScale(minutes: readonly number[], mins: readonly number[], height: number): number {
  const clamped = minutes.map(() => false);
  for (;;) {
    let fixedPx = 0;
    let freeMin = 0;
    for (let i = 0; i < minutes.length; i++) {
      if (clamped[i]) fixedPx += mins[i];
      else freeMin += minutes[i];
    }
    if (freeMin <= 0 || height - fixedPx <= 0) return 0;
    const k = (height - fixedPx) / freeMin;
    let more = false;
    for (let i = 0; i < minutes.length; i++) {
      if (!clamped[i] && minutes[i] * k < mins[i]) {
        clamped[i] = true;
        more = true;
      }
    }
    if (!more) return k;
  }
}

/**
 * The bands and gaps of a day body `dayHeightPx` high (fit first, KV-08). `minHeights`: a band's own least height by its range's
 * id (r14-ka1, requirement 3: its turned short name plus RANGE_LABEL_AIR, rangeLabelMinHeight) – never below SECTION_MIN_PX.
 */
export function layoutTimeRanges(ranges: readonly TimeRange[], dayHeightPx: number, minHeights?: ReadonlyMap<string, number>): TimeRangeLayout {
  const sorted = [...ranges].sort((a, b) => minutesOf(a.from) - minutesOf(b.from));
  if (sorted.length === 0) return { sections: [], gaps: [], totalHeight: 0, pxPerMin: 0, scale: { from: [], to: [], top: [], height: [] } };
  // segments in time order: a gap before every range that starts after the cursor, then the range
  const segs: { from: number; to: number; range?: TimeRange }[] = [];
  let cursorMin = minutesOf(sorted[0].from);
  for (const r of sorted) {
    const from = minutesOf(r.from);
    const to = minutesOf(r.to);
    if (from > cursorMin) segs.push({ from: cursorMin, to: from });
    segs.push({ from, to, range: r });
    cursorMin = Math.max(cursorMin, to);
  }
  const minutes = segs.map((s) => Math.max(1, s.to - s.from));
  const mins = segs.map((s) => (s.range ? Math.max(SECTION_MIN_PX, minHeights?.get(s.range.id) ?? 0) : GAP_MIN_PX));
  const pxPerMin = Math.max(RANGE_SCALE_FLOOR, fitScale(minutes, mins, Math.max(0, dayHeightPx)));
  const sections: SectionLayout[] = [];
  const gaps: GapLayout[] = [];
  const scale: RangeScale = { from: [], to: [], top: [], height: [] };
  let y = 0;
  segs.forEach((s, i) => {
    const h = Math.max(mins[i], minutes[i] * pxPerMin);
    if (s.range) sections.push({ id: s.range.id, name: s.range.name, fromMin: s.from, toMin: s.to, top: y, height: h });
    else gaps.push({ top: y, height: h, fromMin: s.from, toMin: s.to });
    scale.from.push(s.from);
    scale.to.push(s.to);
    scale.top.push(y);
    scale.height.push(h);
    y += h;
  });
  return { sections, gaps, totalHeight: y, pxPerMin, scale };
}

/**
 * y of a minute on the mapping (same coordinates as the layout: 0 = top of the first band). Inside a segment linear; before the
 * first and after the last segment it goes on with that segment's scale (a dragged edge leaves the span). 0 without segments.
 */
export function minuteToY(minute: number, from: readonly number[], to: readonly number[], top: readonly number[], height: readonly number[]): number {
  'worklet';
  const n = Math.min(from.length, to.length, top.length, height.length);
  if (n === 0) return 0;
  if (minute <= from[0]) return top[0] + (minute - from[0]) * (height[0] / Math.max(1, to[0] - from[0]));
  for (let i = 0; i < n; i++) {
    if (minute <= to[i]) {
      const d = to[i] - from[i];
      return d > 0 ? top[i] + ((minute - from[i]) / d) * height[i] : top[i];
    }
  }
  const j = n - 1;
  return top[j] + height[j] + (minute - to[j]) * (height[j] / Math.max(1, to[j] - from[j]));
}

/** Minute at height `y` – the inverse of minuteToY (not snapped). 0 without segments. */
export function yToMinute(y: number, from: readonly number[], to: readonly number[], top: readonly number[], height: readonly number[]): number {
  'worklet';
  const n = Math.min(from.length, to.length, top.length, height.length);
  if (n === 0) return 0;
  if (y <= top[0]) return from[0] + (y - top[0]) * (Math.max(1, to[0] - from[0]) / Math.max(1, height[0]));
  for (let i = 0; i < n; i++) {
    if (y <= top[i] + height[i]) return height[i] > 0 ? from[i] + ((y - top[i]) / height[i]) * (to[i] - from[i]) : from[i];
  }
  const j = n - 1;
  return to[j] + (y - top[j] - height[j]) * (Math.max(1, to[j] - from[j]) / Math.max(1, height[j]));
}

/** Grab zone of one boundary line (axis coordinates). */
export interface BoundaryZone {
  top: number;
  height: number;
}

/** Where the zones may lie: the axis content (`lo`..`hi`) and how far every line stays inside its own zone (`margin`). */
export interface ZoneBounds {
  lo?: number;
  hi?: number;
  /** Least distance of a line from the edges of its own zone (px, default 2). */
  margin?: number;
}

/**
 * Grab zones of the boundary lines at `ys` (ascending), each `hit` high, centred on its line where there is room (KV-06 (3)).
 * Zones never overlap and every zone holds its own line (at least `margin` inside). Between two lines lies one cut: in the
 * middle of the space between them, and each zone reaches from its cuts as far as it needs – also further into its own band –
 * until it is `hit` high. Where a zone has no room between its two cuts (a short band between two narrow gaps, R13-KD1-B1), the
 * cuts move away from it, as far as their lines allow (forward and backward pass); only where even that cannot give every zone
 * `hit`, the zones of that stretch share what there is evenly (the largest common height, found by halving).
 */
export function boundaryZones(ys: readonly number[], hit: number, bounds: ZoneBounds = {}): BoundaryZone[] {
  const n = ys.length;
  if (n === 0) return [];
  const m = Math.min(bounds.margin ?? 2, hit / 4);
  const lo = Math.min(bounds.lo ?? -Infinity, ys[0] - m);
  const hi = Math.max(bounds.hi ?? Infinity, ys[n - 1] + m);
  const mid = (k: number) => (ys[k - 1] + ys[k]) / 2;
  // cut k (1 … n − 1) lies between line k − 1 and line k, at least m away from both (two lines closer than 2 m: the middle)
  const cMin = (k: number) => Math.min(ys[k - 1] + m, mid(k));
  const cMax = (k: number) => Math.max(ys[k] - m, mid(k));
  const place = (h: number) => {
    const c = [lo];
    for (let k = 1; k < n; k++) c.push(mid(k));
    c.push(hi);
    for (let k = 1; k < n; k++) c[k] = Math.min(cMax(k), Math.max(c[k], c[k - 1] + h));
    for (let k = n - 1; k >= 1; k--) c[k] = Math.max(cMin(k), Math.min(c[k], c[k + 1] - h));
    return c;
  };
  const fits = (c: readonly number[], h: number) => c.every((v, k) => k === 0 || v - c[k - 1] >= h - 1e-6);
  let cuts = place(hit);
  if (!fits(cuts, hit)) {
    let a = 0;
    let b = hit;
    for (let i = 0; i < 32; i++) {
      const h = (a + b) / 2;
      if (fits(place(h), h)) a = h;
      else b = h;
    }
    cuts = place(a);
  }
  return ys.map((y, i) => {
    const height = Math.min(hit, cuts[i + 1] - cuts[i]);
    return { top: Math.max(cuts[i], Math.min(cuts[i + 1] - height, y - height / 2)), height };
  });
}

/** Duration of a range in the axis (V416, KV-08): „45 min“, „4 h“, „2 h 30“ – r13-kd7: the one rule of every amount (duration.ts). */
export const durationText = durationAmount;

/** Full hours strictly inside a section (KV-08: quiet hour lines in the band, a 4-h range shows four fields). */
export function hoursInside(fromMin: number, toMin: number): number[] {
  const out: number[] = [];
  for (let h = Math.floor(fromMin / 60) + 1; h * 60 < toMin; h++) out.push(h * 60);
  return out;
}

