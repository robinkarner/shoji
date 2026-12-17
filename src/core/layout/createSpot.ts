// The chosen place in the calendar and the bar at it (r14-ak, Auftrag runde14-1.0.2-teil-d Paket AK, E62; N283
// N214
//): one form everywhere instead of eighteen. The ring (2 px in the accent) marks the place in
// its day: it stands in the free stretch at the press and fills only what is free – over an element lies nothing but its edge. The
// bar of one fixed form (the words „Aufgabe“ and „Termin“, under them the column) hangs 4 px at the ring in a layer of its own: under
// it, over it, right or left of it, the first side that covers no element. Three pure rules: spotRing, spotBarSize, spotBarPlace,
// from the day's width, the free stretches and the widths of the words (textWidth – never measured in the DOM).
// Überholt durch E62: die Formenfolge SPOT_FORMS (Wörter zu Zeichen, ohne Spalte), `covers`, `overreach` (R14-AL2-B1, -G1, -B6, -B7).
// Pure TypeScript, deterministic.

import { AREA_RING } from './addArea';
import { ADD_ICON_PX } from './addReveal';
import { canHyphenateWord, markSlashes } from './hyphenation';
import { clampLeft, MENU_GAP } from './menuPlacement';
import { textWidth, type TextWeight } from './textWidth';

/** The ring's distance from the day column's edges (as a block's). */
export const SPOT_SIDE = 2;
/** Its line: the board's chosen area (2 px in the accent). */
export const SPOT_RING = AREA_RING.width;
/** Between the ring and the place's text. */
export const SPOT_PAD = 4;
/** The text's line and font size (LINE.chip, TYPE.chip). */
export const SPOT_LINE = 18;
export const SPOT_FONT = 13;
/**
 * A lower stretch holds the place on one smaller line (TYPE.eyebrow, LINE.blockMeta) of which 12 px are ink (R14-AK-G3). A clock time
 * has only digits: 9 px of ink from 2.5 px of its line on – it stands in the middle of its stretch, at least 1 px clear of both ends
 * (Sammelrunde Los 1.0.2-D, R14-AK-B6; before 1 px over and 4 under it).
 */
export const SPOT_SMALL = { font: 12, line: 14, ink: 12, digits: 9, digitsFrom: 2.5 } as const;
/** What a clock time keeps clear of both ends of its stretch together. */
const DIGITS_AIR = 2;
/** The place's text at most so many lines (a long range name in a narrow day breaks at its syllables, R13-KD4-B2). */
export const SPOT_PLACE_LINES = 3;
/** The least ring in a range and in the all-day row: a lower free stretch gets a frame around the whole cell (R14-AK-G2). */
export const SPOT_RING_MIN = 12;
/** What the ring keeps clear of an element and of its area's edges. */
export const SPOT_CLEAR = 2;
/** A lower gap between or before elements is their own air, not a free stretch – unless the area has no other. */
const SPOT_STRETCH_MIN = 4;
/** A word of the place that needs more than two syllable lines reads no more: the place is left to the bar's name. */
const PLACE_WORD_LINES = 1.8;

/** The bar's width (as wide as the ring between these) and its row: 28 px with the mouse, a whole 44-px target at the touch. */
export const SPOT_BAR = { min: 156, max: 240 } as const;
export const SPOT_ROW = { mouse: 28, touch: 44 } as const;
/** What the column's row adds to its name's lines. */
const PICK_ROW_PAD = { mouse: 6, touch: 8 } as const;
/** The bar's edge and its dividers. */
export const SPOT_EDGE = 1;
/** The column's row: padding, the swatch (in a symbol's box), ˅ (ChevronDown 12). */
export const SPOT_PICK_PAD = 5;
export const SPOT_PICK_SWATCH = 8;
export const SPOT_PICK_CHEVRON = 12;
/** What the row takes beside the name: a gap 6 after the swatch's box, 4 before ˅ (no reserve, R14-AK-B4: the row grows with the drawn lines). */
const PICK_REST = 2 * SPOT_PICK_PAD + ADD_ICON_PX + 6 + 4 + SPOT_PICK_CHEVRON;
/** Overlaps up to this are none (fractions of a pixel); an element reaching out of the bar by less is covered whole. */
const TOUCH_TOL = 0.5;
const WHOLE_TOL = 1;

/** A stretch of an area, px from its top. */
export interface SpotSpan {
  top: number;
  bottom: number;
}
/** A rectangle. */
export interface SpotRect extends SpotSpan {
  left: number;
  right: number;
}

/**
 * `text` with `mark` after each „/“ a letter follows: where the bar may break a column's name („Interessen/Projekte“, R14-AL2-B8).
 * Since r14-kt the rule of every text (KE11, core/layout/hyphenation markSlashes).
 */
export const breakAfterSlash = markSlashes;

/** A word of a text that wraps: its width, whether a space stands before it, whether it may break at its syllables, whether it is a clock time. */
export interface SpotWord {
  width: number;
  space: boolean;
  breaks: boolean;
  digits: boolean;
  /** Begins a line of its own (R14-GL3-G1: the clock time under „Neuer Eintrag“). */
  line?: boolean;
}

/** The words of `text` (13-px Inter), also parted after „/“. */
export function spotWords(text: string, weight: TextWeight): SpotWord[] {
  return text
    .split(/\s+/)
    .filter((w) => w !== '')
    .flatMap((w) =>
      breakAfterSlash(w, '\n')
        .split('\n')
        .map((part, i) => ({ width: textWidth(part, weight, SPOT_FONT), space: i === 0, breaks: canHyphenateWord(part.replace(/[^\p{L}]+/gu, '')), digits: /^[\d:]+$/.test(part) })),
    );
}

const SPACE_W = textWidth(' ', 'medium', SPOT_FONT);

/**
 * Lines of `words` in lines `room` px wide: between words, a word wider than a line over as many lines as it needs; a word marked
 * `line` begins a new one.
 */
export function wrapLines(words: readonly SpotWord[], room: number): number {
  if (room <= 0) return Number.POSITIVE_INFINITY;
  let lines = 0;
  let used = room + 1;
  for (const w of words) {
    const gap = w.space ? SPACE_W : 0;
    if (w.width > room) {
      lines += Math.ceil(w.width / room);
      used = room + 1;
    } else if (!w.line && used + gap + w.width <= room) used += gap + w.width;
    else {
      lines += 1;
      used = w.width;
    }
  }
  return Math.max(1, lines);
}

/** Lines the place's text takes in `room` px, 0 where it does not stand there whole and readable. */
function placeLinesIn(words: readonly SpotWord[], room: number): number {
  if (words.some((w) => w.width > room && (!w.breaks || w.width > PLACE_WORD_LINES * room))) return 0;
  const lines = wrapLines(words, room);
  return lines <= SPOT_PLACE_LINES ? lines : 0;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The free stretches of `area` – without `busy`, each kept `clear` from the elements and from the area's edges. */
export function spotFree(area: SpotSpan, busy: readonly SpotSpan[] = [], clear: number = SPOT_CLEAR): SpotSpan[] {
  const out: SpotSpan[] = [];
  let top = area.top + clear;
  for (const b of [...busy].sort((a, c) => a.top - c.top)) {
    if (b.bottom <= area.top || b.top >= area.bottom) continue;
    if (b.top - clear > top) out.push({ top, bottom: b.top - clear });
    top = Math.max(top, b.bottom + clear);
  }
  if (area.bottom - clear > top) out.push({ top, bottom: area.bottom - clear });
  return out;
}

/** The free stretch at `y`, else the nearest one in sight (R14-AK-B2: the ring never jumps under the window's edge); undefined: none. */
function freeAt(free: readonly SpotSpan[], y: number, sight: SpotSpan): SpotSpan | undefined {
  const far = (s: SpotSpan) => (y < s.top ? s.top - y : y > s.bottom ? y - s.bottom : 0);
  const seen = (least: number) => free.filter((s) => Math.min(s.bottom, sight.bottom) - Math.max(s.top, sight.top) >= least);
  const wide = seen(SPOT_STRETCH_MIN);
  return (wide.length > 0 ? wide : seen(TOUCH_TOL)).reduce<SpotSpan | undefined>((best, s) => (!best || far(s) < far(best) ? s : best), undefined);
}

export interface SpotRingInput {
  /** The day column's width (the ring keeps SPOT_SIDE from both edges). */
  width: number;
  /** The place's words („Nachmittag“, „14:00“, „Ganztägig“; spotWords semibold). */
  place: readonly SpotWord[];
  /** Where the ring's top would stand (the press's height in a range, the snapped start's height, the all-day cell's top). */
  anchor: number;
  /** The press's height: the free stretch it lies in holds the ring (default `anchor`). */
  at?: number;
  /** The area the ring stays in: the time range, the all-day cell, the day. */
  area: SpotSpan;
  /** What of the body was seen at the press (default the whole area). */
  seen?: SpotSpan;
  /** The elements of the area, any order. */
  busy?: readonly SpotSpan[];
  /** The hour grid: the default duration's height – the ring is exactly that high. */
  slot?: number;
}

export interface SpotRing {
  top: number;
  height: number;
  /** What it fills, px from the area's top – never an element. */
  fills: SpotSpan[];
  /** Where its edge is full while the rest of it, over elements, is quiet (R14-AK-G1), px from the area's top; none: full all round. */
  edges: SpotSpan[];
  /** Its lower edge lies on an element: it is left out, only the sides stay (Sammelrunde Los 1.0.2-D, R14-AK-B7). */
  openFoot: boolean;
  /**
   * The free stretch is lower than the least ring: it frames the whole area (the time range, „Ganztägig“ of its day) instead of
   * standing there as a line under an element (Sammelrunde Los 1.0.2-D, R14-AK-G2). `fills` only hold presses then, without a tone.
   */
  cell: boolean;
  /** The place's lines (0: it stands only in the bar's name), on the smaller line or not, and its text's top, px from the ring's top. */
  placeLines: number;
  placeSmall: boolean;
  placeTop: number;
}

/** The ring of a chosen place (E62, see the head). */
export function spotRing({ width, place, anchor, at = anchor, area, seen = area, busy = [], slot }: SpotRingInput): SpotRing {
  const free = spotFree(area, busy);
  const inner = Math.max(0, width - 2 * SPOT_SIDE - 2 * (SPOT_RING + SPOT_PAD));
  const lines = placeLinesIn(place, inner);
  let height = slot ?? SPOT_RING_MIN;
  let top = clamp(slot === undefined ? at - height / 2 : anchor, area.top, Math.max(area.top, area.bottom - height));
  let cell = false;
  if (slot === undefined) {
    const room = freeAt(free, at, seen);
    if (room && room.bottom - room.top >= SPOT_RING_MIN) {
      // in its stretch, as near to the press as it goes
      height = Math.min(room.bottom - room.top, spotLineHeight(lines));
      top = clamp(anchor, room.top, room.bottom - height);
    } else if (Number.isFinite(area.bottom) && area.bottom - area.top > height) {
      cell = true;
      top = area.top;
      height = area.bottom - area.top;
    }
  }
  const foot = top + height;
  const fills = free.map((s) => ({ top: Math.max(s.top, top), bottom: Math.min(s.bottom, foot) })).filter((s) => s.bottom - s.top > TOUCH_TOL);
  const bare = spotFree({ top, bottom: foot }, busy, 0);
  const edges = bare.length > 0 && sumOf(bare) >= SPOT_STRETCH_MIN && sumOf(bare) < height - TOUCH_TOL ? bare : [];
  const openFoot = !cell && edges.length > 0 && !bare.some((s) => s.bottom >= foot - TOUCH_TOL);
  const ring = { top, height, fills, edges, openFoot, cell };
  // the place stands in the first free stretch that holds it whole – on the smaller line where only that fits (its ink may use the
  // 2 px kept clear of the element under it); a clock time there in the middle (R14-AK-B6)
  const small = placeLinesIn(place, (inner * SPOT_FONT) / SPOT_SMALL.font) === 1;
  const clock = place.length > 0 && place.every((w) => w.digits);
  for (const f of fills) {
    const from = Math.max(f.top, top + SPOT_RING);
    const air = Math.min(f.bottom, foot - SPOT_RING) - from - lines * SPOT_LINE;
    if (lines > 0 && air >= 0) return { ...ring, placeLines: lines, placeSmall: false, placeTop: from - top + Math.min(air / 2, SPOT_PAD) };
    const strip = Math.min(f.bottom + SPOT_CLEAR, foot - SPOT_RING) - from;
    if (small && clock && strip >= SPOT_SMALL.digits + DIGITS_AIR) return { ...ring, placeLines: 1, placeSmall: true, placeTop: from - top + (strip - SPOT_SMALL.digits) / 2 - SPOT_SMALL.digitsFrom };
    const over = strip - SPOT_SMALL.ink;
    if (small && !clock && over >= 0) return { ...ring, placeLines: 1, placeSmall: true, placeTop: from - top + Math.min(over / 2, SPOT_PAD) - 2 };
  }
  return { ...ring, placeLines: 0, placeSmall: false, placeTop: 0 };
}

const sumOf = (spans: readonly SpotSpan[]) => spans.reduce((sum, s) => sum + s.bottom - s.top, 0);

/** One wording the ring may take (spotRingFirst): its words and the most lines it may stand in (default: as many as the ring holds). */
export interface SpotPlaceChoice {
  words: readonly SpotWord[];
  lines?: number;
}

/**
 * r14-gl3 (G-E3, N369): the ring with the first of `places` that stands in it within its lines (`place` its index), else the
 * first one's ring without text (`place` -1). The ring's box does not depend on the text in the hour grid (`slot`). The hour grid's
 * wordings: spotRingWordings.
 */
export function spotRingFirst(input: Omit<SpotRingInput, 'place'>, places: readonly SpotPlaceChoice[]): { ring: SpotRing; place: number } {
  let first: SpotRing | undefined;
  for (const [i, { words, lines }] of places.entries()) {
    const ring = spotRing({ ...input, place: words });
    if (ring.placeLines > 0 && (lines === undefined || ring.placeLines <= lines)) return { ring, place: i };
    first ??= ring;
  }
  return { ring: first ?? spotRing({ ...input, place: [] }), place: -1 };
}

/** Which of spotRingWordings the ring says: all in one line, the words over the time, the time alone; without a time the words. */
export type SpotRingWording = 'oneLine' | 'twoLines' | 'time' | 'words';

/**
 * R14-GL3-B1, G1 (Sammelrunde „schluss“ of Los 1.1-GL; N369): the ring's
 * wordings in their order, one rule at every width – „Neuer Eintrag · 13:45“ where it stands in ONE line; else „Neuer Eintrag“ over
 * „13:45“ without the dot where the ring holds two lines (never a dot hanging at a line's end or start); else the clock time alone,
 * as in the 15-min strip before r14-gl3 (one line says where the place is; the words stay in the assistive name).
 * Without a time (ranges, all-day): the words as many lines as the ring holds. `oneLine`: words and time as one line (calendarCreate
 * createRingWords).
 */
export function spotRingWordings(text: string, time: string | undefined, oneLine: string, weight: TextWeight): { wording: SpotRingWording; choice: SpotPlaceChoice }[] {
  const words = spotWords(text, weight);
  if (time === undefined) return [{ wording: 'words', choice: { words } }];
  const clock = spotWords(time, weight);
  return [
    { wording: 'oneLine', choice: { words: spotWords(oneLine, weight), lines: 1 } },
    { wording: 'twoLines', choice: { words: [...words, ...clock.map((w, i) => (i === 0 ? { ...w, space: false, line: true } : w))], lines: 2 } },
    { wording: 'time', choice: { words: clock } },
  ];
}

/** The ring's height with `lines` lines of its place: one line 30 px, each further one 18. */
export function spotLineHeight(lines = 1): number {
  return 2 * (SPOT_RING + SPOT_PAD) + Math.max(1, lines) * SPOT_LINE;
}

/**
 * Where the ring's top would stand in a time range: the press's height in the middle of the place's line, kept inside the range (a
 * range lower than the line: its top) – as the touch preview stood (r13-kd4).
 */
export function rangePlaceTop(y: number, rangeTop: number, rangeHeight: number, block: number): number {
  return clamp(y - block / 2, rangeTop, rangeTop + Math.max(0, rangeHeight - block));
}

export interface SpotBarSize {
  width: number;
  height: number;
  /** The kinds' row and the column's row (higher where the column's name breaks; over and under its lines `pickPad`), px; the name's lines. */
  row: number;
  pickRow: number;
  pickPad: number;
  pickLines: number;
}

/** The bar's size at a ring `ringWidth` px wide: two rows and their edges, as wide as the ring (156 to 240). */
export function spotBarSize(ringWidth: number, touch: boolean, column: readonly SpotWord[]): SpotBarSize {
  const width = clamp(ringWidth, SPOT_BAR.min, SPOT_BAR.max);
  const by = touch ? 'touch' : 'mouse';
  const row = SPOT_ROW[by];
  const pickLines = wrapLines(column, width - 2 * SPOT_EDGE - PICK_REST);
  const pickRow = Math.max(row, pickLines * SPOT_LINE + PICK_ROW_PAD[by]);
  return { width, height: row + pickRow + 3 * SPOT_EDGE, row, pickRow, pickPad: PICK_ROW_PAD[by] / 2, pickLines };
}

export type SpotSide = 'below' | 'above' | 'right' | 'left';
const SIDES: readonly SpotSide[] = ['below', 'above', 'right', 'left'];

export interface SpotBarInput {
  /** The ring's visible part. */
  ring: SpotRect;
  bar: { width: number; height: number };
  /** Where the bar may stand: the layer less its 8-px edge and the safe area, from the day heads' foot down. */
  room: SpotRect;
  /** The elements of the ring's day and of the other shown days. */
  own: readonly SpotRect[];
  near?: readonly SpotRect[];
  /** The side it has already (another column was chosen): it stays there while it fits the room and touches nothing of its own day anew. */
  keep?: SpotSide;
}

export interface SpotBarPlace {
  left: number;
  top: number;
  side: SpotSide;
  /** 1 covers no element, 2 none of its own day, 3 there only whole ones, 4 cuts there as little as it goes. */
  stage: 1 | 2 | 3 | 4;
}

const covers = (a: SpotRect, b: SpotRect) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > TOUCH_TOL && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > TOUCH_TOL;
const holds = (a: SpotRect, b: SpotRect) =>
  b.left >= a.left - WHOLE_TOL && b.right <= a.right + WHOLE_TOL && b.top >= a.top - WHOLE_TOL && b.bottom <= a.bottom + WHOLE_TOL;

/** Where the bar stands at its ring (E62): of the four sides in order the first in the room that covers no element … (SpotBarPlace). */
export function spotBarPlace({ ring, bar, room, own, near = [], keep }: SpotBarInput): SpotBarPlace {
  const inRoom = (v: number, size: number, lo: number, hi: number) => lo + clampLeft(v - lo, size, hi - lo, 0);
  const x = inRoom(ring.left, bar.width, room.left, room.right);
  const y = inRoom(ring.top, bar.height, room.top, room.bottom);
  const at: Record<SpotSide, readonly [number, number]> = {
    below: [x, ring.bottom + MENU_GAP],
    // (a ring down in the safe area: right over it, the bar's foot at the room's, R14-AK-B2)
    above: [x, Math.min(ring.top - MENU_GAP, room.bottom) - bar.height],
    right: [ring.right + MENU_GAP, y],
    left: [ring.left - MENU_GAP - bar.width, y],
  };
  const all = SIDES.map((side) => {
    const [left, top] = at[side];
    const r: SpotRect = { left, top, right: left + bar.width, bottom: top + bar.height };
    const hit = own.filter((e) => covers(r, e));
    const cut = hit.filter((e) => !holds(r, e)).reduce((sum, e) => sum + Math.min(e.bottom, r.bottom) - Math.max(e.top, r.top), 0);
    const stage: SpotBarPlace['stage'] = cut > 0 ? 4 : hit.length > 0 ? 3 : near.some((e) => covers(r, e)) ? 2 : 1;
    const fits = left >= room.left - TOUCH_TOL && r.right <= room.right + TOUCH_TOL && top >= room.top - TOUCH_TOL && r.bottom <= room.bottom + TOUCH_TOL;
    return { left, top, side, stage, cut, fits };
  });
  const open = all.filter((c) => c.fits);
  // (a room lower than the bar: as under the ring, kept in the room)
  if (open.length === 0) return { left: x, top: inRoom(at.below[1], bar.height, room.top, room.bottom), side: 'below', stage: all[0].stage };
  const best = open.reduce((b, c) => (c.stage < b.stage || (c.stage === 4 && b.stage === 4 && c.cut < b.cut - TOUCH_TOL) ? c : b));
  const { left, top, side, stage } = open.find((c) => c.side === keep && (c.stage < 3 || c.stage <= best.stage)) ?? best;
  return { left, top, side, stage };
}
