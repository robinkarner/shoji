// Textmessung nativ: erste Schätzung über Zeichenbreiten, Korrektur über Text.onTextLayout (Card meldet Zeilen).
// Volle Titel: die Zeilenzahl ist unbegrenzt (keine Kürzung im Board).

// r13-si1 (SI-E1): a word that does not fit its line alone is broken at its syllables with soft hyphens (core/layout/hyphenation,
// the patterns in the bundle: syllables.ts); onTextLayout corrects once as before. Whether iOS and Android Text draw U+00AD as a
// hyphen at a line's end is not verified (Handtest, docs/wissen/silbentrennung.md).
// r14-kt (NATIV-4): the widths are Inter's own (core/layout/textWidth, the files the app ships) and the wrap is the core's for every
// text. Until then a mean character width (0.52 em) judged many words narrower than they are – they got no soft hyphens and the
// system broke them between two letters – and the line count knew no break after a dash.

import { HYPHEN_GLYPH, markDashes, prepareText, SOFT_HYPHEN, type TextFit } from '@/core/layout/hyphenation';
import { nativeFontSize, nativeMonoAdvance, type NativeType, textWidth, type TextWeight } from '@/core/layout/textWidth';
import { hyphenationKeepsText, syllableLines, syllableRowsShown, wordBoundaryLines, wrapLineCount, wrapLines } from '@/core/layout/textWrap';
import { PixelRatio, Platform } from 'react-native';
import { syllablesNow } from '@/ui/common/syllables';
import { MAX_FONT_SCALE, TYPE } from '@/ui/theme/tokens';

/** r14-gl7 (KP-10): the lines the rendering reported (onTextLayout), per title and width – they beat the estimate. */
const measuredLines = new Map<string, number>();
/** r14-gl7 (KP-10): the estimates already counted (the board asks per card and layout; each wrap of a title once). */
const estimates = new Map<string, number>();
const ESTIMATES_MAX = 4000;
const keyOf = (title: string, widthPx: number) => `${title}|${Math.round(widthPx)}`;

/** Nativ nichts zu laden (useFonts wartet bereits); Signatur wie measureText.web.ts. */
export async function ensureFontLoaded(): Promise<void> {}

/** The faces of the texts that hyphenate (signature as measureText.web.ts). */
export type TitleFace = 'card' | 'chip' | 'chipBold' | 'pinboard' | 'details';
/** Does a text of this face break only after dots (no syllables; signature as measureText.web.ts)? */
export function dotsOnly(face: TitleFace): boolean {
  return face === 'pinboard' || face === 'details';
}
/** Width of a line in Inter (the hyphen at a line's end as wide as „-“). */
function measured(weight: TextWeight, size: number): (line: string) => number {
  return (line) => textWidth(line.split(HYPHEN_GLYPH).join('-'), weight, size);
}
const FACE_MEASURE: Record<TitleFace, (line: string) => number> = {
  card: measured('medium', TYPE.cardTitle),
  chip: measured('medium', TYPE.chip),
  chipBold: measured('semibold', TYPE.chip),
  pinboard: measured('medium', TYPE.cardTitle),
  details: measured('semibold', TYPE.h3),
};
/** r14-na (R14-L1): a card's title wraps whole at every width; the calendar's texts cut (hyphenFloor, as measureText.web.ts). */
const FACE_FIT: Record<TitleFace, TextFit> = { card: 'wraps', chip: 'cuts', chipBold: 'cuts', pinboard: 'wraps', details: 'wraps' };

const shownCache = new Map<string, string>();
/** Kerning draws a word up to half a pixel wider than its table width, the system rounds: a word this close to its line may break. */
const WORD_SLACK = 1;

/**
 * The text as drawn at `widthPx` (SI-E1); cached. r14-kt: the titles that break only after dots (pinboard, details) stay as they are
 * natively – no drawn title lies over their fields there, so a break at rest would jump when the field opens (R14-KT-B2).
 */
export function shownText(text: string, widthPx: number, face: TitleFace): string {
  if (dotsOnly(face)) return text;
  const key = `${face}|${Math.round(widthPx)}|${text}`;
  const known = shownCache.get(key);
  if (known !== undefined) return known;
  // the patterns only for a title with an overlong word (syllablesNow reads them on its first call)
  const value = prepareText(text, widthPx, (s) => FACE_MEASURE[face](s) + WORD_SLACK, (word, minPart) => (syllablesNow() ?? ((w: string) => w))(word, minPart), FACE_FIT[face]).text;
  shownCache.set(key, value);
  if (shownCache.size > 4000) shownCache.delete(shownCache.keys().next().value as string);
  return value;
}

/** The card title as drawn at the title width (signature as measureText.web.ts). */
export function shownTitle(title: string, widthPx: number): string {
  return shownText(title, widthPx, 'card');
}

/** The widest piece a text breaks into at its spaces and soft hyphens (signature as measureText.web.ts). */
export function widestPiece(text: string, face: TitleFace): number {
  const pieces = text.split(/\s+/).flatMap((w) => w.split(SOFT_HYPHEN).map((p, i, all) => (i < all.length - 1 ? `${p}-` : p)));
  return pieces.reduce((n, p) => Math.max(n, FACE_MEASURE[face](p)), 0);
}

/** Nativ gibt es keine vorläufigen Messungen (die Schrift ist vor dem ersten Rendern da); Signatur wie measureText.web.ts. */
export function subscribeTitleMetrics(_fn: () => void): () => void {
  return () => undefined;
}

function estimateTitleLines(title: string, widthPx: number): number {
  const key = keyOf(title, widthPx);
  const real = measuredLines.get(key);
  if (real !== undefined) return real;
  const known = estimates.get(key);
  if (known !== undefined) return known;
  const value = wrapLineCount(shownTitle(title, widthPx), widthPx, FACE_MEASURE.card);
  estimates.set(key, value);
  if (estimates.size > ESTIMATES_MAX) estimates.delete(estimates.keys().next().value as string);
  return value;
}

/**
 * Vom Rendering gemeldete Zeilenzahl (onTextLayout); überschreibt die Schätzung. r14-gl7 (KP-10): true only when it differs from
 * what the board laid out with (the estimate, or an earlier report), as measureText.web.ts – before, the first report of every
 * card and width was „new“ and the board computed its whole layout again for each, even with the same lines.
 */
export function reportMeasuredLines(title: string, widthPx: number, lines: number): boolean {
  const before = estimateTitleLines(title, widthPx);
  const value = Math.max(1, lines);
  measuredLines.set(keyOf(title, widthPx), value);
  return value !== before;
}

export function titleLinesFor(title: string, widthPx: number): number {
  return estimateTitleLines(title, widthPx);
}

/**
 * Lines of a card title standing in its field (R13-SI1-B1; signature as measureText.web.ts). Natively the field reports its own
 * lines (InlineTitle onContentLines → reportMeasuredLines under the same key), which titleLinesFor returns from then on – so the
 * native count of the field is titleLinesFor itself, corrected once by the field as before.
 */
export function titleLinesPlain(title: string, widthPx: number): number {
  return estimateTitleLines(title, widthPx);
}

/**
 * The width of each line of a card title (r13-u4, U-E8: the rectangles a press „exactly on the text“ hits). Natively estimated
 * with Inter's widths and the wrap of the core (a TextInput reports no line layout); signature as measureText.web.ts.
 */
export function titleLineWidths(title: string, widthPx: number, fontSizePx: number = TYPE.cardTitle, _drawn = false): number[] {
  const measure = measured('medium', fontSizePx);
  return wrapLines(title, widthPx, measure).map(measure);
}

/**
 * r14-gl2 (G-E2): the lines of a title and how wide a piece of a line is drawn, for the caret a tap on a selected title sets
 * (core titlePress caretAtPoint); signature as measureText.web.ts. Natively only the fallback while the field's drawn lines are not
 * reported yet (InlineTitle takes those): Inter's widths and the wrap of the core.
 */
export function titleCaretLines(title: string, widthPx: number, fontSizePx: number = TYPE.cardTitle, _drawn: string | null = null): { lines: string[]; widthOf: (s: string) => number } {
  const measure = measured('medium', fontSizePx);
  return { lines: wrapLines(title, widthPx, measure), widthOf: measure };
}

/**
 * r14-kt (KE2): does the system's field wrap `text` as its element draws `shown`? A field can neither hold a soft hyphen nor a break
 * mark; „/“ and (iOS) a dash break in it as in a Text. On Android nothing breaks at a dash by itself (NATIV-4), in a field neither.
 */
export function fieldWrapsAsDrawn(text: string, shown: string, _widthPx: number, _cssFont: string, _struck = false): boolean {
  return shown === text && (Platform.OS !== 'android' || markDashes(text) === text);
}

const AVG_CHAR_EM = 0.52; // Inter, gemischter deutscher Text

/**
 * Width of a short label (r12s/p13: a compartment's name, standing on its side in the frame's label strip – its length is the
 * frame's least height). Natively estimated from the characters (Inter Medium is a little wider than the mixed average).
 */
export function labelWidth(text: string, fontSizePx: number, semibold = false): number {
  // r14-ka1: the semibold face (a range's short name in the strip) a little wider
  return Math.ceil(Array.from(text).length * fontSizePx * (AVG_CHAR_EM + (semibold ? 0.08 : 0.06)));
}

/** A text drawn with whole-pixel advances (Android) or kerning may be this much wider than its table width, dp. */
const DRAWN_SLACK = 1;

/** How this device draws a font size (the system's text size up to the cap of the text shell, r14-rb1). */
const nativeType = (): NativeType => ({ fontScale: Math.min(PixelRatio.getFontScale(), MAX_FONT_SCALE), pixelRatio: PixelRatio.get(), android: Platform.OS === 'android' });

/**
 * Width of a short text in the UI font's regular face (r14-zz: the parts of an element's second line, core/layout/secondLine), at the
 * size the system draws it; signature as measureText.web.ts.
 */
export function uiTextWidth(text: string, sizePx: number): number {
  return text ? textWidth(text, 'regular', nativeFontSize(sizePx, nativeType())) + DRAWN_SLACK : 0;
}

/**
 * Sammelrunde 1.1-M (NATIV-6): width of a button's label in the UI font's medium face at `sizePx` (already with the system's text
 * size), as this device draws it – on Android the size rounded up to whole device pixels (nativeFontSize), plus the drawn slack. The
 * window „Springen zu“ sized its buttons from the plain table width, and Android cut „Nächste Woche“ to „Nächste Woc…“.
 */
export function chipTextWidth(text: string, sizePx: number): number {
  return text ? textWidth(text, 'medium', nativeFontSize(sizePx, { ...nativeType(), fontScale: 1 })) + DRAWN_SLACK : 0;
}

/** Width of a text in the mono font (a clock time, numbers); signature as measureText.web.ts. */
export function monoTextWidth(text: string, sizePx: number): number {
  return Array.from(text).length * nativeMonoAdvance(sizePx, nativeType());
}

/**
 * Lines of a text in the UI font at `fontSizePx` wrapped at `widthPx` (r12fs/fs10, FS10-PINNWAND-B4: a pinboard note's height
 * before it is measured). The card's measurement at the full level corrects it. Signature as measureText.web.ts.
 */
export function uiTextLines(text: string, widthPx: number, fontSizePx: number, semibold = false): number {
  return wrapLineCount(text, widthPx, measured(semibold ? 'semibold' : 'regular', fontSizePx));
}

/** Lines of a calendar block's title (FONT.uiMedium at 13 px, r13-u2 requirement 2). Signature as measureText.web.ts. */
export function blockTitleLines(text: string, widthPx: number, plain = false): number {
  return wrapLineCount(plain ? text : shownText(text, widthPx, 'chip'), widthPx, FACE_MEASURE.chip);
}

/**
 * Does a calendar block draw its title hyphenated (R13-SI1-B2; rule and signature as measureText.web.ts)? Hyphenated when the first
 * `lines` lines hold at least as many characters as plain.
 */
export function blockTitleHyphenates(text: string, widthPx: number, lines: number): boolean {
  const shown = shownText(text, widthPx, 'chip');
  if (shown === text) return false;
  return hyphenationKeepsText(text, shown, widthPx, lines, FACE_MEASURE.chip);
}

/**
 * The text a calendar block draws of its hyphenated title (R14-SCHLUSS-B-P1; signature as measureText.web.ts). Natively unchanged:
 * the platform's tail truncation lays the last line out unbroken and ends it with „…“ itself (not verified on the device).
 */
export function blockTitleCut(hyphenated: string, _widthPx: number, _lines: number): string {
  return hyphenated;
}

/**
 * Lines of a narrow calendar block's title broken only between words (r13-u2, R13-U2-B4; core/layout/textWrap
 * wordBoundaryLines). Signature as measureText.web.ts.
 */
export function blockTitleWordLines(text: string, widthPx: number): string[] {
  return wordBoundaryLines(text, widthPx, FACE_MEASURE.chip);
}

/**
 * r14-ka1 (requirement 6): a block's title in a narrow day broken only at words and syllables (the patterns natively in the bundle),
 * a syllable wider than the line alone on its line. Signature as measureText.web.ts.
 */
export function blockTitleSyllableLines(text: string, widthPx: number): string[] {
  return syllableLines(prepareText(text, widthPx, FACE_MEASURE.chip, syllablesNow() ?? undefined, 'wraps').text, widthPx, FACE_MEASURE.chip);
}

/**
 * The rows a narrow day's block draws of its title (Nachbesserung R14-KA1-G2; core/layout/textWrap syllableRowsShown). Signature as
 * measureText.web.ts.
 */
export function blockTitleSyllableRows(text: string, widthPx: number, maxRows: number): string[] {
  return syllableRowsShown(blockTitleSyllableLines(text, widthPx), maxRows, widthPx, FACE_MEASURE.chip);
}
