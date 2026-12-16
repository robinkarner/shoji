// Width of a short label in the app's UI font, without measuring it (r12fs/fs6, FS6-KOPFZEILE-B1): the topbar decides its
// steps before the paint from the descriptions of its buttons (topbarFit), so it estimates the labels' widths. A mean
// character width missed single labels by up to 10 px („Dokument“ 58 instead of 69, „Erledigte ausblenden“ 146 instead of
// 141) and the view track by 28 px; the bar then chose a step too low in one view and not in another. These are Inter's
// advance widths at 14 px, medium (500) and semibold (600), measured in Chrome with the app's loaded fonts (canvas
// measureText, 2026-10-24, the dev server); kerning changes a label by less than 1 px (checked against the DOM width of every
// label of the bar). Characters outside the table count as a wide character. Native uses the same font files.

/** The characters of the table, in the order of the widths below. */
const CHARS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZäöüÄÖÜß0123456789 &.,:;…%+-–·()/'\"?!#_";

// prettier-ignore
const MEDIUM_14 = [
  7.95, 8.65, 8.08, 8.65, 8.22, 5.31, 8.67, 8.42, 3.53, 3.53, 7.83, 3.53, 12.43, 8.42, 8.46, 8.65, 8.65, 5.41, 7.54, 4.76, 8.42, 8.05, 11.61, 7.8, 8.05, 7.83,
  9.93, 9.19, 10.27, 10.1, 8.44, 8.25, 10.47, 10.42, 3.81, 8.05, 9.63, 7.92, 12.78, 10.59, 10.73, 8.98, 10.76, 9.07, 9.04, 9.14, 10.36, 9.93, 14.04, 9.81, 9.75, 8.97,
  7.95, 8.46, 8.42, 9.93, 10.73, 10.36, 8.82,
  9.04, 5.81, 8.63, 8.78, 9.19, 8.44, 8.82, 8, 8.81, 8.82,
  3.73, 9.15, 4.25, 4.25, 4.25, 4.42, 12.74, 13.9, 9.34, 6.47, 7, 4.25, 5.16, 5.16, 5.17, 4.38, 6.92, 7.38, 4.26, 8.94, 6.48,
];

// prettier-ignore
const SEMIBOLD_14 = [
  8.04, 8.74, 8.16, 8.74, 8.28, 5.44, 8.76, 8.57, 3.66, 3.66, 7.97, 3.66, 12.61, 8.57, 8.52, 8.74, 8.74, 5.56, 7.69, 4.94, 8.57, 8.22, 11.75, 7.96, 8.24, 7.92,
  10.19, 9.23, 10.32, 10.11, 8.48, 8.23, 10.49, 10.44, 3.88, 8.11, 9.84, 7.92, 12.91, 10.63, 10.76, 9.03, 10.82, 9.13, 9.11, 9.24, 10.3, 10.19, 14.28, 10.08, 9.99, 9.13,
  8.04, 8.52, 8.57, 10.19, 10.76, 10.3, 9.01,
  9.24, 5.92, 8.72, 8.91, 9.32, 8.57, 8.96, 8.07, 8.96, 8.96,
  3.53, 9.28, 4.46, 4.46, 4.46, 4.61, 13.38, 14.06, 9.42, 6.51, 7, 4.46, 5.22, 5.22, 5.3, 4.56, 7.32, 7.61, 4.5, 9.01, 6.57,
];

// r14-nf: the regular face (400), measured the same way (Chrome, the test build's fonts, 2026-12-02; the medium row measured beside
// it gave the same numbers as above). Kerning: a date is up to 1.4 px narrower than its sum („13.1.2027“), a word up to 0.5 px wider.
// prettier-ignore
const REGULAR_14 = [
  7.86, 8.57, 8, 8.57, 8.16, 5.18, 8.59, 8.28, 3.39, 3.39, 7.68, 3.39, 12.26, 8.27, 8.39, 8.57, 8.57, 5.27, 7.39, 4.58, 8.28, 7.87, 11.46, 7.64, 7.87, 7.73,
  9.66, 9.16, 10.23, 10.1, 8.42, 8.26, 10.45, 10.4, 3.76, 7.99, 9.41, 7.92, 12.65, 10.55, 10.71, 8.94, 10.71, 9.01, 8.98, 9.04, 10.42, 9.66, 13.79, 9.55, 9.5, 8.8,
  7.86, 8.39, 8.28, 9.66, 10.71, 10.42, 8.63,
  8.83, 5.69, 8.54, 8.65, 9.04, 8.31, 8.68, 7.92, 8.66, 8.68,
  3.94, 9.02, 4.03, 4.03, 4.03, 4.22, 12.1, 13.75, 9.26, 6.44, 7, 4.03, 5.11, 5.11, 5.04, 4.2, 6.52, 7.16, 4.03, 8.87, 6.38,
];

/** A character the table does not know (an emoji, another script): as wide as a wide letter. */
export const UNKNOWN_CHAR_W = 10;

export type TextWeight = 'regular' | 'medium' | 'semibold';

const TABLES: Record<TextWeight, Map<string, number>> = {
  regular: new Map([...CHARS].map((c, i) => [c, REGULAR_14[i]])),
  medium: new Map([...CHARS].map((c, i) => [c, MEDIUM_14[i]])),
  semibold: new Map([...CHARS].map((c, i) => [c, SEMIBOLD_14[i]])),
};

/** The table's size (Vitest: one width per character). */
export const TEXT_WIDTH_TABLE = { chars: [...CHARS].length, regular: REGULAR_14.length, medium: MEDIUM_14.length, semibold: SEMIBOLD_14.length };

/**
 * Width of `text` in Inter at `size` px (the table is for 14 px and scales linearly), px. A no-break space (r14-gf15, the week
 * ranges) is as wide as a space.
 */
export function textWidth(text: string, weight: TextWeight = 'medium', size = 14): number {
  const table = TABLES[weight];
  let w = 0;
  for (const c of text) w += c === NARROW_SPACE ? 14 * NARROW_SPACE_EM : table.get(c === ' ' ? ' ' : c) ?? UNKNOWN_CHAR_W;
  return (w * size) / 14;
}

/** A narrow no-break space (U+202F, the character itself stands here): Inter's regular face draws it 0.1816 em wide; JetBrains Mono has none. */
export const NARROW_SPACE = ' ';
export const NARROW_SPACE_EM = 0.1816;
/** JetBrains Mono: every glyph is 0.6 em wide. */
export const MONO_EM = 0.6;

/** How a platform turns a style's font size into the drawn one. */
export interface NativeType {
  /** The system's text size, already capped (MAX_FONT_SCALE). */
  fontScale: number;
  /** Device pixels per dp. */
  pixelRatio: number;
  android: boolean;
}

/**
 * The font size a text is drawn with natively, in dp (r14-zz, NATIV-3): the system's text size enlarges it, and on Android React
 * Native rounds the size up to whole device pixels (13 dp at 2.625 px/dp are 34.1 px, drawn with 35) – a box as wide as the plain
 * reckoning cut „12:30“ to „12:…“.
 */
export function nativeFontSize(size: number, t: NativeType): number {
  const dp = size * t.fontScale;
  return t.android && t.pixelRatio > 0 ? Math.ceil(dp * t.pixelRatio - 1e-6) / t.pixelRatio : dp;
}

/** The advance of a mono glyph natively, in dp: on Android at least the one rounded to whole device pixels. */
export function nativeMonoAdvance(size: number, t: NativeType): number {
  const exact = MONO_EM * nativeFontSize(size, t);
  return t.android && t.pixelRatio > 0 ? Math.max(exact, Math.round(exact * t.pixelRatio) / t.pixelRatio) : exact;
}

/**
 * r13-kz1: the width a label reserves so it never grows when it turns semibold (the view track's chosen segment): its semibold
 * width, rounded up, plus 1 px for the table's error (kerning, under 1 px) – a label of a chosen and of an unchosen segment is
 * equally wide, so choosing a view moves no segment.
 */
export function boldReserve(text: string, size = 14): number {
  return Math.ceil(textWidth(text, 'semibold', size)) + 1;
}
