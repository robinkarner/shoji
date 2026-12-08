// "Aktuelle KW" button (Robin N038 point 3, package r12s/p06): while the current week is in view nothing changes – the board's
// corner cell reads "WOCHE". Scrolled away (into the future: the current week lies above; into the past: below), the cell turns
// into a button that leads back. The board decides on the UI thread from the scroll position (worklet, no React render per
// scroll frame); React only hears about a change of the state. The phone pager decides per shown week (`pagerCueSide`).
// r13-g13 (Robin V395, N088): in view but not aligned, a small button beside "WOCHE" aligns the current week again (cornerCue,
// currentWeekAlign, alignButtonPlace).

// r14-nf (E63): the place of the ˅ at „WOCHE“ (weekChevronPlace) and at the phone's week title (weekTitleChevron).

import { compareWeeks } from '../domain/isoWeek';
import type { IsoWeek } from '../domain/types';
import { CALENDAR_HEAD, monoWidth } from './calendarHead';

/** Current week in view and aligned (its top flush under the column heads, r13-g13): the corner cell reads "WOCHE". */
export const CUE_IN_VIEW = 0;
/** Current week lies above the viewport (user scrolled into the future): "Aktuelle KW ↑". */
export const CUE_ABOVE = 1;
/** Current week lies below the viewport (user scrolled into the past): "Aktuelle KW ↓". */
export const CUE_BELOW = 2;
/**
 * r13-g13 (Robin V395): current week in view, but not aligned – "WOCHE" plus the small button „Aktuelle Woche ausrichten“
 * (on a narrow corner the button instead of "WOCHE"). Counts as in view for the pill's hysteresis.
 */
export const CUE_OFFSET = 3;
export type CurrentWeekCue = typeof CUE_IN_VIEW | typeof CUE_ABOVE | typeof CUE_BELOW | typeof CUE_OFFSET;

/** The pill „Aktuelle KW ↑/↓“ shows (the current week is out of view). */
export function cueShowsPill(cue: number): boolean {
  'worklet';
  return cue === CUE_ABOVE || cue === CUE_BELOW;
}

/**
 * Share of the current week that must stay visible for it to count as "in view": a quarter of the row, but never more than a
 * quarter of the viewport (tall rows). Below that the user reads another week.
 */
export const CUE_MIN_SHARE = 0.25;
/** Hysteresis: once the button shows, the week must show this many pixels more to count as back in view (no flicker at the edge). */
export const CUE_HYSTERESIS_PX = 24;
/** Fade between "WOCHE" and the button (Auftrag r12s/p06: at most 160 ms). */
export const CURRENT_WEEK_FADE_MS = 140;

/**
 * Where the current week lies relative to the scroll viewport. `rowTop`/`rowHeight` = the current week's row in content
 * coordinates, `scrollY` = top of the viewport, `viewportH` = visible height of the scroll area (without the sticky column
 * heads), `prev` = the last result (hysteresis). Unknown geometry (no row, no viewport) counts as in view.
 */
export function currentWeekCue(rowTop: number, rowHeight: number, scrollY: number, viewportH: number, prev: number): CurrentWeekCue {
  'worklet';
  if (!(rowHeight > 0) || !(viewportH > 0)) return CUE_IN_VIEW;
  const visible = Math.max(0, Math.min(rowTop + rowHeight, scrollY + viewportH) - Math.max(rowTop, scrollY));
  const need = CUE_MIN_SHARE * Math.min(rowHeight, viewportH) + (cueShowsPill(prev) ? CUE_HYSTERESIS_PX : 0);
  // a row shorter than the hysteresis margin counts as back in view once it is fully visible
  if (visible >= Math.min(need, rowHeight)) return CUE_IN_VIEW;
  return rowTop + rowHeight / 2 < scrollY + viewportH / 2 ? CUE_ABOVE : CUE_BELOW;
}

/**
 * r13-g13 (G13-E4, the Leitung's reading of Robin's „perfekt postionierter“ / „in einer linie“): aligned = the current week's top
 * flush under the column heads, the place the board opens at (Board's start anchor, target of `scrollToWeek`) – within
 * ALIGN_EXACT_PX. Hysteresis against flicker at the edge: the button comes from ALIGN_SHOW_PX on and goes at ≤ ALIGN_EXACT_PX.
 */
export const ALIGN_EXACT_PX = 1;
export const ALIGN_SHOW_PX = 3;
/**
 * The button fades in only after the board has stood off its place this long (G13-E5; the wait starts again while the board still
 * moves): scrolling through the week, the pill's glide into place or a snap shows nothing.
 */
export const ALIGN_SHOW_DELAY_MS = 250;

/**
 * Whether the current week is aligned. `rowTop` = its row's top in content coordinates (= the aligned scroll offset), `scrollY` =
 * the scroll offset, `maxScrollY` = the board's largest scroll offset (a week near the end cannot come up to the heads: the end
 * of the range counts as aligned; a bounce beyond either end counts as standing at it), `prev` = the last result. Unknown
 * geometry counts as aligned; an unknown largest offset clamps nothing.
 */
export function currentWeekAlign(rowTop: number, scrollY: number, maxScrollY: number, prev: number): typeof CUE_IN_VIEW | typeof CUE_OFFSET {
  'worklet';
  if (!Number.isFinite(rowTop) || !Number.isFinite(scrollY)) return CUE_IN_VIEW;
  const max = Number.isFinite(maxScrollY) && maxScrollY >= 0 ? maxScrollY : Number.POSITIVE_INFINITY;
  const target = Math.max(0, Math.min(rowTop, max));
  const off = Math.abs(Math.max(0, Math.min(scrollY, max)) - target);
  if (off <= ALIGN_EXACT_PX) return CUE_IN_VIEW;
  if (off >= ALIGN_SHOW_PX) return CUE_OFFSET;
  return prev === CUE_OFFSET ? CUE_OFFSET : CUE_IN_VIEW;
}

/**
 * The board corner's state (r13-g13): out of view the pill (currentWeekCue), in view aligned "WOCHE", in view but off the button
 * „ausrichten“. Arguments as currentWeekCue and currentWeekAlign.
 */
export function cornerCue(rowTop: number, rowHeight: number, scrollY: number, viewportH: number, maxScrollY: number, prev: number): CurrentWeekCue {
  'worklet';
  const cue = currentWeekCue(rowTop, rowHeight, scrollY, viewportH, prev);
  if (cue !== CUE_IN_VIEW || !(rowHeight > 0) || !(viewportH > 0)) return cue;
  return currentWeekAlign(rowTop, scrollY, maxScrollY, prev);
}

/** "WOCHE" in the corner (Space Grotesk 700, 12 px, tracking 1.1): 46.6 px measured in Chrome (r13-g13), rounded up. */
export const WEEK_EYEBROW_W = 47;
/** The align button's visible face: 22 px with the mouse (face = hit), 28 px at the touch (hit ≥ the touch target). */
export const ALIGN_FACE_MOUSE = 22;
export const ALIGN_FACE_TOUCH = 28;
/** Air between "WOCHE" and the face, and at least between the face and the corner's end (the first lane, the frozen edge). */
export const ALIGN_GAP = 6;
export const ALIGN_END_AIR = 2;

/** Where the align button sits in the corner (x from the corner's left edge; vertically it is centred). */
export interface AlignPlace {
  /** true: right beside "WOCHE"; false: "WOCHE" gives way and the button stands in its place (G13-E6). */
  beside: boolean;
  faceLeft: number;
  face: number;
  hitLeft: number;
  hitW: number;
}

/**
 * Place of the align button in a corner `cornerW` wide whose "WOCHE" starts at `textLeft` (G13-E3, E6): beside the text where
 * both fit (the 104-px corner), otherwise in the text's place (narrow KW column 56 px; the frozen 88-px pane of a board that
 * scrolls sideways). The hit area – the face with the mouse, at least `touchTarget` at the touch – is centred on the face and kept
 * inside the corner (never over the first column's head).
 */
export function alignButtonPlace(cornerW: number, textLeft: number, touch: boolean, touchTarget: number): AlignPlace {
  const face = touch ? ALIGN_FACE_TOUCH : ALIGN_FACE_MOUSE;
  const hitW = touch ? Math.max(face, touchTarget) : face;
  const besideLeft = textLeft + WEEK_EYEBROW_W + ALIGN_GAP;
  const beside = besideLeft + face <= cornerW - ALIGN_END_AIR;
  const faceLeft = beside ? besideLeft : textLeft;
  const hitLeft = Math.max(0, Math.min(cornerW - hitW, faceLeft - (hitW - face) / 2));
  return { beside, faceLeft, face, hitLeft, hitW };
}

/**
 * r14-nf (E63, R14-HW-G3): „WOCHE“ opens the week picker and carries the open-arrow ˅ of the calendar's title, in its size (16) and
 * at its distance (10). In a narrow corner the arrow stands in a second line under the word, in the size of the pill's arrow (12).
 */
export const WEEK_CHEVRON_BELOW = 12;
/**
 * Nachbesserung r14-nf (R14-NF-B1): the distance in the frozen 88-px pane of a board that scrolls sideways. With 10 the arrow's stroke
 * touched the face's end; with 4 the face keeps 8 px before the word and 6 after the stroke.
 */
export const WEEK_CHEVRON_TIGHT_GAP = 4;
/** The face of „WOCHE“ as a button reaches this far beyond its content on both sides. */
export const WEEK_FACE_PAD = 8;

/** Where the ˅ of „WOCHE“ stands. */
export interface WeekChevronPlace {
  /** true: right after the word; false: in a second line under it. */
  beside: boolean;
  size: number;
  /** From the word's end to the arrow's box (0 under the word). */
  gap: number;
  /** From the content's end to the face's end at most (the face ends with the corner at the latest; never negative). */
  facePad: number;
}

/**
 * The place of the ˅ in a corner `cornerW` wide whose „WOCHE“ starts at `textLeft`: beside the word where its box keeps ALIGN_END_AIR
 * to the corner's end – at the title's distance in the 104-px corner, closer in the frozen 88-px pane; else below the word (64 and
 * 56 px), the face then as wide as without the arrow.
 */
export function weekChevronPlace(cornerW: number, textLeft: number): WeekChevronPlace {
  const { titleGap, titleChevron: size } = CALENDAR_HEAD;
  const corner = cornerW - ALIGN_END_AIR;
  for (const gap of [titleGap, WEEK_CHEVRON_TIGHT_GAP]) {
    const end = textLeft + WEEK_EYEBROW_W + gap + size;
    if (end <= corner) return { beside: true, size, gap, facePad: Math.min(WEEK_FACE_PAD, corner - end) };
  }
  return { beside: false, size: WEEK_CHEVRON_BELOW, gap: 0, facePad: WEEK_FACE_PAD };
}

/** The phone's week title: its size (TYPE.h3, mono), the dot „Heute“ and the gap before it. */
const PHONE_TITLE_SIZE = 18;
export const PHONE_TITLE_DOT = { size: 6, gap: 6 } as const;
/** The widest title: two digits (the mono face sets every digit equally wide). */
const PHONE_TITLE_WIDEST = 'KW 53';

/**
 * r14-nf (E63): whether the phone's week title („KW 48“, on the current week with its `dot`) shows its ˅ in `room` px. Beside „Aktuelle
 * KW“ the room already keeps 8 px to the pill; the title's face reaches 8 px beyond its content, so half of that must stay free –
 * it stands from 375 px on and gives way at 360 (never the text). Without the pill it always fits. Nachbesserung (R14-NF-B2): always
 * reckoned with the widest title, so „KW 1“ and „KW 53“ get one answer per width (paging over the new year the ˅ came and went).
 */
export function weekTitleChevron(dot: boolean, room: number): boolean {
  const { titleGap, titleChevron } = CALENDAR_HEAD;
  const content = monoWidth(PHONE_TITLE_WIDEST, PHONE_TITLE_SIZE) + (dot ? PHONE_TITLE_DOT.gap + PHONE_TITLE_DOT.size : 0) + titleGap + titleChevron;
  return content + WEEK_FACE_PAD <= room;
}

/**
 * r14-kw (R14-NF-B3): the least room of the phone's week title – „KW 53“ (54 px) and the range in numbers below it („28.12.–3.1.27“, 77):
 * what it has at 360 px beside „Aktuelle KW“.
 */
export const PHONE_TITLE_LEAST = 80;

/**
 * The room of the phone's week title beside „Aktuelle KW“ and how far it moves away from the pill, px: the `room` the pill leaves on
 * both sides of the middle, unmoved – below PHONE_TITLE_LEAST (under 360 px wide) that least room, moved by half of what is missing
 * so it stays as far from the pill as before. Towards the other arrow there is room (the pill stands on one side only).
 */
export function phoneTitlePlace(room: number): { room: number; away: number } {
  return room >= PHONE_TITLE_LEAST ? { room, away: 0 } : { room: PHONE_TITLE_LEAST, away: (PHONE_TITLE_LEAST - room) / 2 };
}

/**
 * Phone pager: on which side of the week header the button sits – the side of the arrow that leads towards the current week.
 * The header arrows are fixed (left = previous week, right = following week) and the track always lays later weeks out to the
 * right; settings.weekEdgeDirection only flips the drag edges (WeekEdge), so it must not move the button (Prüfung 1, P06-B1).
 * Undefined on the current week.
 */
export function pagerCueSide(shownWeek: IsoWeek, currentWeek: IsoWeek): 'left' | 'right' | undefined {
  const c = compareWeeks(currentWeek, shownWeek);
  if (c === 0) return undefined;
  return c > 0 ? 'right' : 'left';
}
