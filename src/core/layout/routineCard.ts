// The week item of a routine on the board (W2 requirements 2 and 5; r13-w2): the card keeps its style (N025) and grows by the
// rows of a routine with points – the seven points of its week and, in the current week, the today row with the usual circle on
// the right. The title line carries `Repeat` in the circle's column (the circle moved to the today row) and wraps like every
// card's; with „Als Routine zählen“ the flame with its number and the goal („12/30“) stand in the today row left of the circle,
// only on the current week's card, where the streak is live (R13-W2-B4: in the title line their reserve broke short titles
// mid-word on narrow cards). A routine without points (one day or none a week) is an ordinary card with `Repeat` left of its
// circle (the title keeps only its place); on the current week's card flame and goal stand at the right end of the meta line,
// where they take only what they show (R13-W2-B6: their fixed reserve in the title line broke titles mid-word, on the iPad down
// to one letter a line). That card always has a meta line (its height is the rule's, never the numbers'); without a date or
// documents the pattern („jede Woche“) stands in it, so the line never stands empty. An appointment series with several days a
// week (W-E12) shows them as one quiet line instead of points. One source for the board's layout (heights, landing places, hits:
// boardLayout via `extra` and `hasMeta` of cardHeight), the card (rows, title width, meta line) and its ghost. Width and height
// are fixed by the rule (points, counts, goal target), never by the numbers shown: a check that lifts the streak from 9 to 10
// changes no title width, no height, no layout.
// r13-kh1 (KH1-E1, Robin N162 V527): `Repeat` left the title line's corner – it stands on the axis of its sign (repeatPlace): left of
// the circle or the calendar sign on the card's middle, with points in the circle's column on the head's middle; a line it touches
// keeps its reserve (repeatReserves), the title's width stays.
// Pure TypeScript.

import type { IsoWeek, Recurrence } from '../domain/types';
import { patternLabel, weekSection } from '../recurrence/face';
import { hasPoints } from '../recurrence/pattern';
import { CARD_CHECKBOX_RIGHT, CARD_CHECKBOX_SIZE, cardTextWidth, CHECKBOX_TEXT_GAP } from './cardCheckbox';
import { sectionSlotWidth } from './cellColumns';
import { cardHeight, DENSITY, type Density } from './density';

/** Extra rows of a routine card: none (no points), the points, the points and the today row (current week). */
export type RoutineRows = 0 | 1 | 2;

export interface RoutineShape {
  rows: RoutineRows;
  /** The week shows points (W-E2). */
  points: boolean;
  /** An appointment series with several days this week (W-E12): one quiet line of its days instead of points (`rows` 1). */
  days: boolean;
  /** Flame and goal are drawn on this card (current week, „Als Routine zählen“). */
  live: boolean;
  /** Flame with up to three digits is reserved. */
  flame: boolean;
  /** Characters reserved for the goal („30/30“), 0 = none. */
  goalChars: number;
  /** Width the signs take from the title beyond the card's usual reserve for the circle (px): 0 with points (`Repeat` in the circle's column), else `Repeat` alone. */
  signsExtra: number;
  /** Width flame and goal take at most in their row (px; 0 unless `live`): the today row with points, else the meta line – there they take only what they show (the row's height is fixed). */
  rowSigns: number;
  /** Without points and `live`: flame and goal stand at the right end of the meta line, and the card always has one (R13-W2-B6). */
  metaSigns: boolean;
  /** With `metaSigns`: the pattern in a few words („jede Woche“), in the meta line of an item without a date or documents. */
  pattern?: string;
}

/** The `Repeat` glyph (Lucide), quiet (`muted`), on the axis of its sign (repeatPlace, r13-kh1). */
export const ROUTINE_SIGN_SIZE = 14;
/** The flame glyph (Lucide `Flame`). */
export const ROUTINE_FLAME_SIZE = 12;
/** Numbers of the signs: JetBrains Mono (FONT.mono) at this size with tabular digits – every character 0.6 em wide. */
export const ROUTINE_NUM_FONT = 11;
export const MONO_ADVANCE = 0.6;
/** Gap between two signs and between a glyph and its number. */
export const ROUTINE_SIGN_GAP = 4;
export const ROUTINE_NUM_GAP = 1;
/** Digits reserved for the streak (999 at most, face.ts STREAK_SHOWN_MAX). */
export const STREAK_DIGITS = 3;
/** The tick after a reached goal („30/30 ✓“, Lucide `Check`). */
export const ROUTINE_GOAL_TICK = 10;

/**
 * The row of points: its height, the point and the largest pitch between point centres – the seven places share the row by
 * flex layout (RoutineRows), so a narrow card or a change of width needs no measurement and no render.
 */
export const ROUTINE_DOTS_H = 12;
export const ROUTINE_DOT_MAX = 8;
export const ROUTINE_DOT_PITCH_MAX = 14;
/** The today row: as tall as the circle. */
export const ROUTINE_TODAY_H = CARD_CHECKBOX_SIZE;
/** Space above the points and above the today row (compact keeps the card short, comfortable gives air). */
export const ROUTINE_ROW_GAP: Readonly<Record<Density, { dots: number; today: number }>> = {
  compact: { dots: 4, today: 2 },
  comfortable: { dots: 6, today: 4 },
};

/** Width of `chars` characters of the signs' numbers. */
export function monoWidth(chars: number): number {
  return chars * MONO_ADVANCE * ROUTINE_NUM_FONT;
}

/** Width of the flame with its number (three digits reserved). */
export function flameWidth(): number {
  return Math.ceil(ROUTINE_FLAME_SIZE + ROUTINE_NUM_GAP + monoWidth(STREAK_DIGITS));
}

/** Width of the goal: „target/target“ in mono and the tick of a reached goal. */
export function goalWidth(chars: number): number {
  return chars > 0 ? Math.ceil(monoWidth(chars) + ROUTINE_NUM_GAP + ROUTINE_GOAL_TICK) : 0;
}

/**
 * The shape of a routine's week item on the board. `points`: the week shows points; `days`: an appointment series with several
 * days this week (W-E12); `current`: it is the current week; `counts`/`goalTarget`: „Als Routine zählen“ and its goal (W-E5) of
 * the section the week follows; `pattern`: its pattern in a few words (the meta line of a card without points, R13-W2-B6).
 */
export function routineShape(o: { points: boolean; days?: boolean; current: boolean; counts: boolean; goalTarget?: number; pattern?: string }): RoutineShape {
  const live = o.current && o.counts;
  const flame = live;
  const goalChars = live && o.goalTarget !== undefined ? 2 * String(o.goalTarget).length + 1 : 0;
  let signs = 0;
  if (flame) signs += flameWidth() + ROUTINE_SIGN_GAP;
  if (goalChars > 0) signs += goalWidth(goalChars) + ROUTINE_SIGN_GAP;
  const days = !o.points && !!o.days;
  const rows: RoutineRows = o.points ? (o.current ? 2 : 1) : days ? 1 : 0;
  // with points flame and goal stand in the today row and `Repeat` in the circle's column: the title wraps like every card's;
  // without points the circle keeps its place in the middle on the right – `Repeat` needs a place left of it, flame and goal
  // stand in the meta line (R13-W2-B6), never beside the title
  if (o.points) return { rows, points: true, days: false, live, flame, goalChars, signsExtra: 0, rowSigns: signs, metaSigns: false };
  const shape: RoutineShape = { rows, points: false, days, live, flame, goalChars, signsExtra: ROUTINE_SIGN_SIZE + ROUTINE_SIGN_GAP, rowSigns: signs, metaSigns: live };
  if (live && o.pattern) shape.pattern = o.pattern;
  return shape;
}

/** The shape of the week item of `week` from its series' sections (undefined without sections: an ordinary card). */
export function routineShapeOf(sections: readonly Recurrence[] | undefined, week: IsoWeek, currentWeek: IsoWeek): RoutineShape | undefined {
  if (!sections || sections.length === 0) return undefined;
  const s = weekSection(sections, week);
  if (!s) return undefined;
  const event = s.kind === 'event';
  const points = !event && hasPoints(s);
  return routineShape({ points, days: event && hasPoints(s), current: week === currentWeek, counts: !!s.counts && !event, goalTarget: s.goal?.target, pattern: points ? undefined : patternLabel(s) });
}

/** Two shapes draw the same card (a cache keeps the old object, the card does not render again). */
export function sameRoutineShape(a: RoutineShape, b: RoutineShape): boolean {
  return (
    a.rows === b.rows &&
    a.points === b.points &&
    a.days === b.days &&
    a.live === b.live &&
    a.flame === b.flame &&
    a.goalChars === b.goalChars &&
    a.signsExtra === b.signsExtra &&
    a.rowSigns === b.rowSigns &&
    a.metaSigns === b.metaSigns &&
    a.pattern === b.pattern
  );
}

/** Has the card a meta line for the routine's sake (R13-W2-B6: flame and goal of a card without points), date and documents aside? */
export function routineMetaLine(shape: RoutineShape | undefined): boolean {
  return !!shape?.metaSigns;
}

/** Height the rows add to a card (cardHeight's `extra`). */
export function routineExtraHeight(rows: RoutineRows, density: Density): number {
  if (rows === 0) return 0;
  const gap = ROUTINE_ROW_GAP[density];
  return gap.dots + ROUTINE_DOTS_H + (rows === 2 ? gap.today + ROUTINE_TODAY_H : 0);
}

/** Width in which the title of a routine card wraps: the usual width less the signs' extra reserve (one source with the card). */
export function routineTitleWidth(slotWidth: number, shape: RoutineShape | undefined): number {
  return cardTextWidth(slotWidth) - (shape?.signsExtra ?? 0);
}

/**
 * r14-na (R14-L1): the width a board card's title wraps and hyphenates in, for every kind of section – a compartment's frame or a
 * project's stage (`inFrame`), „Allgemein“ below the frames and a cell without compartments (not), a routine's week item (`shape`):
 * the card's place from sectionSlotWidth, the same function the layout gives the card its width with (layoutCell), and the title
 * in it as the card draws it (routineTitleWidth: border, paddings, the checkbox, the signs' reserve; r14-ks: no grip in any input
 * mode). `sectionCount` = the cards in the card's section (the whole cell without compartments). The board measures and
 * hyphenates with exactly this width.
 */
export function boardTitleWidth(cellWidth: number, inFrame: boolean, sectionCount: number, maxSub: number, shape: RoutineShape | undefined): number {
  return routineTitleWidth(sectionSlotWidth(cellWidth, inFrame, sectionCount, maxSub), shape);
}

/** Right margin of the title in the card body (CardView) beyond the usual reserve: the signs' extra – the title only, the meta line keeps the body's full width. */
export function routineTitleExtra(shape: RoutineShape | undefined): number {
  return shape?.signsExtra ?? 0;
}

/** Right end of the circle's column (outer coordinates), as the circle of every other card – `Repeat` stands in it or left of it. */
export function routineSignsRight(): number {
  return CARD_CHECKBOX_RIGHT;
}

/** Where the text of the today row ends (outer coordinates from the right): left of the circle with the gap a title keeps. */
export function routineRowTextRight(): number {
  return routineSignsRight() + CARD_CHECKBOX_SIZE + CHECKBOX_TEXT_GAP;
}

/**
 * Where `Repeat` stands (r13-kh1, KH1-E1; Robin N162 V527: „muss dieses Symbol auch in die Mitte und schön zentriert werden“): on
 * the axis of the sign it belongs to. Without points (a, b) and in an appointment series (e) left of the circle or the calendar sign,
 * on their middle – the card's vertical middle, as the circle's (FS-E1); with points (c, d) in the circle's column, on the middle of
 * the head (title, note line and meta line, without the rows of the points) – in the current week right above the today row's
 * circle. A column over that span centres the glyph by flex layout: no measurement, the card's height (a SharedValue on the board,
 * the content on the phone) decides alone. Outer coordinates; the caller subtracts its inset (CardView's padding box: the border).
 * One geometry for the board card, the phone, the mobile web and the drag ghost.
 */
export interface RepeatPlace {
  /** 'mark': beside the circle or the calendar sign on the card's middle; 'head': in the circle's column on the head's middle. */
  axis: 'mark' | 'head';
  /** The column's top and bottom from the card's outer edges (the glyph in its middle). */
  top: number;
  bottom: number;
  /** The column's right edge from the card's outer right edge, and its width. */
  right: number;
  width: number;
}

export function repeatPlace(shape: RoutineShape, density: Density): RepeatPlace {
  const column = routineSignsRight();
  if (shape.points) return { axis: 'head', top: 0, bottom: routineExtraHeight(shape.rows, density), right: column, width: CARD_CHECKBOX_SIZE };
  return { axis: 'mark', top: 0, bottom: 0, right: column + CARD_CHECKBOX_SIZE + CHECKBOX_TEXT_GAP, width: ROUTINE_SIGN_SIZE };
}

/** The lines of a card beside `Repeat` on the mark's axis that keep its reserve (the title always does: routineTitleWidth). */
export interface RepeatReserves {
  /** The short note's line below the title (r13-g32). */
  note: boolean;
  /** The meta line. */
  meta: boolean;
  /** The quiet line of an appointment series' days (W-E12): always – a short line, and `Repeat` stands on its edge in every density. */
  days: boolean;
}

const NO_RESERVES: RepeatReserves = { note: false, meta: false, days: false };

/**
 * KH1-E1: which lines `Repeat` touches on the mark's axis, from the card's own geometry (core/layout/density, the layout's rule):
 * the glyph's box on the card's middle against the boxes of the note line and the meta line below `titleLines` title lines. Only
 * a touched line keeps the reserve – in both densities that is the meta line beside exactly one title line (with the note's line:
 * that one instead); the title's width never changes. A place the rest height raises (core/layout/restHeight) changes nothing: a
 * card without extra rows centres its content (KH1-E3), every line moves with the middle; with the days' line the reserve is fixed,
 * and a card with the note's line is never lower than the rest height. With points `Repeat` stands in the circle's column, which no
 * line reaches.
 */
export function repeatReserves(o: { shape: RoutineShape | undefined; density: Density; titleLines: number; meta: boolean; noteLine: boolean }): RepeatReserves {
  const shape = o.shape;
  if (!shape || shape.points) return NO_RESERVES;
  const m = DENSITY[o.density];
  const lineH = m.metaMarginTop + m.metaLineHeight;
  const extra = routineExtraHeight(shape.rows, o.density) + (o.noteLine ? lineH : 0);
  const h = cardHeight(o.titleLines, o.meta, o.density, extra);
  const top = h / 2 - ROUTINE_SIGN_SIZE / 2;
  const bottom = h / 2 + ROUTINE_SIGN_SIZE / 2;
  const touches = (a: number, b: number) => top < b && bottom > a;
  // the lines below the title in CardView's flow: the note's line, then the meta line (each with its top margin)
  let y = m.cardPaddingVertical + Math.max(1, o.titleLines) * m.titleLineHeight;
  const note = o.noteLine && touches(y + m.metaMarginTop, y + lineH);
  if (o.noteLine) y += lineH;
  const meta = o.meta && touches(y + m.metaMarginTop, y + lineH);
  return { note, meta, days: shape.days };
}
