// Textmessung im Web (RN-Web hat kein onTextLayout, Plan §5.4/§6.7 Nr. 9; Runde 11 D9): Canvas-measureText mit der geladenen
// Schrift und dem Umbruch des Browsers (core/layout/textWrap, gegen Chrome geprüft) – die erste Höhe ist die endgültige, das
// Board zeichnet jedes Kasterl sofort an seiner Stelle und federt nicht nach. Cache je (Titel, Breite).
// Ist die Schrift beim Messen noch nicht geladen (Fallback-Schrift), gilt der Wert nur vorläufig und wird nicht gemerkt; sobald sie
// da ist, leert sich der Cache und subscribeTitleMetrics meldet EINMAL „neu rechnen“ (das Board legt dann ohne Feder neu an).
// Weicht der gerenderte Titel trotzdem ab (CardView prüft nach dem Ruhen), gilt ab dann der Messwert (reportMeasuredLines).
// r13-si1 (SI-E1, SI-E2): a word that does not fit its line alone is broken at its syllables with soft hyphens – the measured
// lines and the drawn ones come from the same prepared text (shownTitle, shownText; core/layout/hyphenation). A title standing in
// its field is counted plain (titleLinesPlain, R13-SI1-B1: the field shows it without soft hyphens, SI-E3).
// The patterns are requested when this module loads (syllables.web.ts; ensureFontLoaded waits for them a short while); a title
// measured before they are there is provisional like one in the fallback face, and the board recounts once without springs when
// they arrive.

import { HYPHEN_GLYPH, markSlashes, type PreparedText, prepareText, SOFT_HYPHEN, stripSoftHyphens, type TextFit } from '@/core/layout/hyphenation';
import { MONO_EM, textWidth } from '@/core/layout/textWidth';
import { cutAtSyllableEnd, hyphenationKeepsText, sameWrap, syllableLines, syllableRowsShown, wordBoundaryLines, wrapLineCount, wrapLines } from '@/core/layout/textWrap';
import { loadSyllables, syllablesNow } from '@/ui/common/syllables';
import { FONT, TYPE } from '@/ui/theme/tokens';

/** Schrift des Kasterl-Titels (CardView: FONT.uiMedium, TYPE.cardTitle). */
const FAMILY = 'Inter_500Medium';
const CSS_FONT = `${TYPE.cardTitle}px ${FONT.uiMedium}`;

const cache = new Map<string, number>();
/** Vom gerenderten Titel gemeldete Zeilen (Card → CardView); schlagen die Canvas-Messung. */
const measured = new Map<string, number>();
const listeners = new Set<() => void>();
let ctx: CanvasRenderingContext2D | null = null;
let fontReady = false;
/** Ein Wert wurde mit der Fallback-Schrift geliefert: wird die Schrift fertig, muss das Board einmal neu rechnen. */
let servedProvisional = false;
/** Faces a provisional value was served for (FAMILY, and the note faces of uiTextLines): the recount waits for all of them. */
const waiting = new Set<string>();
/** Faces seen loaded (document.fonts). */
const loadedFaces = new Set<string>();
let watching = false;

/** Schlüssel je Titel und Breite (auf 1/100 px – Unterspalten haben gebrochene Breiten). */
const keyOf = (title: string, widthPx: number) => `${title}|${Math.round(widthPx * 100) / 100}`;

/** Is this face really loaded? (`document.fonts.check` says true without an @font-face as well – then the fallback measures.) */
function faceLoaded(family: string): boolean {
  if (loadedFaces.has(family)) return true;
  if (typeof document === 'undefined' || !document.fonts) return false;
  document.fonts.forEach((face) => {
    if (face.status === 'loaded') loadedFaces.add(face.family.replace(/["']/g, ''));
  });
  return loadedFaces.has(family);
}

/** Ist die Titelschrift wirklich geladen? */
function checkFont(): boolean {
  if (!fontReady) fontReady = faceLoaded(FAMILY);
  return fontReady;
}

/** A value was measured with a fallback face: once `family` is there, the provisional values are dropped and recounted. */
function servedWith(family: string): void {
  servedProvisional = true;
  waiting.add(family);
  watchFonts();
}

/** The pseudo face a title waits for while the syllable patterns are not loaded (r13-si1). */
const SYLLABLES = '#syllables';

/** Is what a provisional value waited for there now – a face, or the syllable patterns? */
function arrived(family: string): boolean {
  return family === SYLLABLES ? syllablesNow() !== null : faceLoaded(family);
}

function onFontsChanged(): void {
  if (checkFont() && ctx) ctx.font = CSS_FONT;
  if (!servedProvisional) return;
  for (const family of waiting) if (!arrived(family)) return;
  servedProvisional = false;
  waiting.clear();
  cache.clear();
  measured.clear();
  lineCache.clear();
  wordLineCache.clear();
  shownCache.clear();
  plainCache.clear();
  hyphenChoice.clear();
  for (const fn of listeners) fn();
}

function watchFonts(): void {
  if (watching || typeof document === 'undefined' || !document.fonts) return;
  watching = true;
  document.fonts.addEventListener?.('loadingdone', onFontsChanged);
  void document.fonts.ready?.then(onFontsChanged);
}

/**
 * How long the start waits for the syllable patterns after the font (r13-si1, requirement 6): they are requested when this module
 * loads (prefetchTitleMetrics below) and are usually there before the database is open; on a slow line the board does not wait
 * longer – a title that needs them is then provisional and the board recounts once without springs when they arrive.
 */
const SYLLABLES_WAIT_MS = 400;

/** Start what the first measurement needs (r13-si1: the syllable patterns). */
function prefetchTitleMetrics(): void {
  if (typeof document === 'undefined') return;
  loadSyllables().then(onFontsChanged, () => undefined);
}

// r13-si1 (requirement 6): the patterns' bundle is requested as soon as this module runs in a browser (with the app's bundle, before
// React's first commit) – measured: started from DbGate's effect it arrived just before the first card and the wait for it cost
// the start 30 ms; started here it is there while the database opens (the only start, R13-SI1-B5). Never in Node (static
// export): no document there.
prefetchTitleMetrics();

export async function ensureFontLoaded(): Promise<void> {
  if (typeof document === 'undefined') return;
  if (!fontReady) {
    try {
      await document.fonts.load(CSS_FONT);
    } catch {
      // Fallback-Schrift misst ungenau, ist aber nicht fatal (CardView korrigiert über die gerenderte Höhe)
    }
    onFontsChanged();
  }
  if (syllablesNow() === null) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([loadSyllables().catch(() => undefined), new Promise<void>((done) => (timer = setTimeout(done, SYLLABLES_WAIT_MS)))]);
    clearTimeout(timer);
  }
}

/** Meldet einmal, wenn vorläufige Messungen (Fallback-Schrift) durch die geladene Schrift überholt sind. */
export function subscribeTitleMetrics(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * The width of a line as the text shell draws it (r14-kt, KE11): the <wbr> after a „/“ before a letter parts the two characters'
 * kerning – measured with a break mark there. A field's text is drawn without (`field`: measured as it is).
 */
function lineWidth(c: CanvasRenderingContext2D, line: string, field = false): number {
  return c.measureText(field ? line : markSlashes(line)).width;
}

function getCtx(): CanvasRenderingContext2D | null {
  if (ctx) return ctx;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  ctx = canvas.getContext('2d');
  if (ctx) ctx.font = CSS_FONT;
  return ctx;
}

function estimateTitleLines(title: string, widthPx: number): number {
  const key = keyOf(title, widthPx);
  const real = measured.get(key);
  if (real) return real;
  const known = cache.get(key);
  if (known) return known;
  const c = getCtx();
  if (!c) return Math.max(1, Math.ceil(title.length / Math.max(1, widthPx / 7.3)));
  const ready = checkFont();
  const shown = prepared(title, widthPx, 'card');
  c.font = CSS_FONT;
  const value = wrapLineCount(shown.text, widthPx, (s) => lineWidth(c, s));
  if (ready && !shown.pending) cache.set(key, value);
  else if (!ready) servedWith(FAMILY);
  return value;
}

// ------------------------------------------------------------------------------------------------ r13-si1: hyphenated titles

/**
 * The faces of the texts that hyphenate: the card's title, a calendar block's title (and its previews), a range's name – and (r14-kt,
 * R14-KT-B2) the titles without syllables that break after the dots of an address: an item card's on the pinboard, the details'.
 */
export type TitleFace = 'card' | 'chip' | 'chipBold' | 'pinboard' | 'details';
const FACE_CSS: Record<TitleFace, string> = {
  card: CSS_FONT,
  chip: `${TYPE.chip}px ${FONT.uiMedium}`,
  chipBold: `${TYPE.chip}px ${FONT.uiSemibold}`,
  pinboard: CSS_FONT,
  details: `${TYPE.h3}px ${FONT.uiSemibold}`,
};
const FACE_FAMILY: Record<TitleFace, string> = { card: FAMILY, chip: FAMILY, chipBold: 'Inter_600SemiBold', pinboard: FAMILY, details: 'Inter_600SemiBold' };
/** r14-na (R14-L1): a card's title wraps whole at every width; the calendar's texts cut (hyphenFloor). */
const FACE_FIT: Record<TitleFace, TextFit> = { card: 'wraps', chip: 'cuts', chipBold: 'cuts', pinboard: 'wraps', details: 'wraps' };

/** Does a text of this face break only after dots (no syllables)? */
export function dotsOnly(face: TitleFace): boolean {
  return face === 'pinboard' || face === 'details';
}

/** Canvas for the words' widths (its own context: one font per call, set before each use). */
let pieceCtx: CanvasRenderingContext2D | null = null;
/** Width of a word or line per face – the same word in every title and width costs one measurement. */
const pieceWidths = new Map<string, number>();
/** Prepared text per face, width and title (only final values; a provisional one is never kept). */
const shownCache = new Map<string, string>();

function pieceMeasure(face: TitleFace): ((s: string) => number) | null {
  if (!pieceCtx && typeof document !== 'undefined') pieceCtx = document.createElement('canvas').getContext('2d');
  const c = pieceCtx;
  if (!c) return null;
  const css = FACE_CSS[face];
  const keep = faceLoaded(FACE_FAMILY[face]);
  return (s) => {
    const key = `${face}|${s}`;
    const known = pieceWidths.get(key);
    if (known !== undefined) return known;
    c.font = css;
    const w = lineWidth(c, s);
    if (keep) {
      pieceWidths.set(key, w);
      if (pieceWidths.size > 20000) pieceWidths.delete(pieceWidths.keys().next().value as string);
    }
    return w;
  };
}

/**
 * The text as drawn at `widthPx` in `face` (SI-E1): words that do not fit a line alone with soft hyphens. `pending`: such a word
 * waits for the patterns (or the face) – the value is provisional and the caller does not keep what it measured with it.
 */
function prepared(text: string, widthPx: number, face: TitleFace): PreparedText & { pending: boolean } {
  const key = `${face}|${Math.round(widthPx * 100) / 100}|${text}`;
  const known = shownCache.get(key);
  if (known !== undefined) return { text: known, overlong: known !== text, pending: false };
  const measure = pieceMeasure(face);
  if (!measure) return { text, overlong: false, pending: false };
  const syllables = !dotsOnly(face);
  const hyphenate = syllables ? (syllablesNow() ?? undefined) : undefined;
  const value = prepareText(text, widthPx, measure, hyphenate, FACE_FIT[face]);
  const faceReady = faceLoaded(FACE_FAMILY[face]);
  const waitsForPatterns = syllables && value.overlong && !hyphenate;
  if (waitsForPatterns) {
    servedWith(SYLLABLES);
    void loadSyllables().then(onFontsChanged, () => undefined);
  }
  if (!faceReady) servedWith(FACE_FAMILY[face]);
  const pending = waitsForPatterns || !faceReady;
  if (!pending) {
    shownCache.set(key, value.text);
    if (shownCache.size > 6000) shownCache.delete(shownCache.keys().next().value as string);
  }
  return { ...value, pending };
}

/**
 * The card title as it is drawn at the title width `widthPx` (r13-si1): the title itself, or with soft hyphens in the words that do
 * not fit a line alone – the text titleLinesFor measured the card's height with. Only for the view (SI-E3).
 */
export function shownTitle(title: string, widthPx: number): string {
  return prepared(title, widthPx, 'card').text;
}

/** A text as drawn at `widthPx` (the calendar's block title and preview: 'chip'; a range's name: 'chipBold'; …); see shownTitle. */
export function shownText(text: string, widthPx: number, face: TitleFace): string {
  return prepared(text, widthPx, face).text;
}

/** The widest piece a text breaks into at its spaces and soft hyphens (a piece before a soft hyphen with the hyphen glyph); a field breaks nowhere else. */
export function widestPiece(text: string, face: TitleFace): number {
  const measure = pieceMeasure(face);
  const pieces = text.split(/\s+/).flatMap((w) => w.split(SOFT_HYPHEN).map((p, i, all) => (i < all.length - 1 ? `${p}${HYPHEN_GLYPH}` : p)));
  return pieces.reduce((n, p) => Math.max(n, measure ? measure(p) : Array.from(p).length * TYPE.chip * 0.6), 0);
}

/**
 * Gerenderte Zeilenzahl melden (Card, über die Höhe des Titel-Textfelds). Weicht sie von dem ab, womit das Layout gerechnet
 * hat, gilt ab jetzt der Messwert und die Funktion meldet true – das Board rechnet dann einmal neu (kein Kreislauf:
 * die Breite ändert sich dabei nicht, also auch nicht die gemessene Zeilenzahl).
 */
export function reportMeasuredLines(title: string, widthPx: number, lines: number): boolean {
  const key = keyOf(title, widthPx);
  const before = estimateTitleLines(title, widthPx);
  const value = Math.max(1, lines);
  measured.set(key, value);
  return value !== before;
}

export function titleLinesFor(title: string, widthPx: number): number {
  return estimateTitleLines(title, widthPx);
}

/** Lines of a title counted without soft hyphens (only final values; key as titleLinesFor's). */
const plainCache = new Map<string, number>();

/**
 * Lines of a card title as its field wraps it (R13-SI1-B1): the field shows the title without soft hyphens (SI-E3), so a word that
 * does not fit a line alone breaks between letters there, as before r13-si1 – the board lays out the card whose title stands in
 * its field (and its draft) with these lines, so the field has exactly its room and nothing jumps when it opens. The same face
 * and wrap as titleLinesFor (and titleLineWidths, the field's line rectangles).
 */
export function titleLinesPlain(title: string, widthPx: number): number {
  const key = keyOf(title, widthPx);
  const known = plainCache.get(key);
  if (known !== undefined) return known;
  const c = getCtx();
  if (!c) return Math.max(1, Math.ceil(title.length / Math.max(1, widthPx / 7.3)));
  const ready = checkFont();
  c.font = CSS_FONT;
  const value = wrapLineCount(title, widthPx, (s) => lineWidth(c, s, true), true);
  if (ready) {
    plainCache.set(key, value);
    if (plainCache.size > 2000) plainCache.delete(plainCache.keys().next().value as string);
  } else servedWith(FAMILY);
  return value;
}

/**
 * The width of each drawn line of a card title at `widthPx` (r13-u4, U-E8: the rectangles a press „exactly on the text“ hits) –
 * the same wrap and font as titleLinesFor, so the lines are those the card's height was laid out with. Not cached: only the title
 * being written asks, once per change of its text or width. `fontSizePx`: the calendar block's title is smaller (TYPE.chip).
 * `drawn` (r14-kt): the title as the element draws it (the layer over an unchanged field, ui/common/titleLayer), else as its field
 * wraps it.
 */
export function titleLineWidths(title: string, widthPx: number, fontSizePx: number = TYPE.cardTitle, drawn = false): number[] {
  const c = getCtx();
  const glyph = fontSizePx * 0.52;
  if (!c) return wrapLines(title, widthPx, (s) => Array.from(s).length * glyph, !drawn).map((l) => Array.from(l).length * glyph);
  // the titles' context: estimateTitleLines sets CSS_FONT again before each use
  c.font = `${fontSizePx}px ${FONT.uiMedium}`;
  const measure = (s: string) => lineWidth(c, s, !drawn);
  return wrapLines(title, widthPx, measure, !drawn).map(measure);
}

/**
 * r14-gl2 (G-E2): the drawn lines of a title and how wide a piece of a line is drawn – for the caret a tap on a selected title sets
 * at the touch (core titlePress caretAtPoint). The same wrap and face as titleLineWidths: as its field wraps it, or – `drawn`, the
 * title as the element draws it, lying over the unchanged field (r14-kt) – its lines without their marks.
 */
export function titleCaretLines(title: string, widthPx: number, fontSizePx: number = TYPE.cardTitle, drawn: string | null = null): { lines: string[]; widthOf: (s: string) => number } {
  const c = getCtx();
  const glyph = fontSizePx * 0.52;
  if (!c) return { lines: wrapLines(title, widthPx, (s) => Array.from(s).length * glyph, true), widthOf: (s) => Array.from(s).length * glyph };
  const font = `${fontSizePx}px ${FONT.uiMedium}`;
  const measureAs = (field: boolean) => (s: string) => {
    c.font = font;
    return lineWidth(c, s, field);
  };
  const lines = drawn === null ? wrapLines(title, widthPx, measureAs(true), true) : wrapLines(drawn, widthPx, measureAs(false)).map(stripSoftHyphens);
  return { lines, widthOf: measureAs(true) };
}

/**
 * r14-kt (KE2): does a field of this face wrap `text` as its element draws `shown` (core sameWrap)? Then it stands as it is; else
 * the drawn title lies over it until it is typed in (ui/common/titleLayer). `cssFont`: the field's own font (its computed style).
 * `struck` (r14-zz, R14-ZZ-B1): the strike of the title is drawn otherwise at the end of its lines (struckText.ts) – over several lines
 * the field never shows it as the element does.
 */
export function fieldWrapsAsDrawn(text: string, shown: string, widthPx: number, cssFont: string, struck = false): boolean {
  if (!struck && text === shown && markSlashes(text) === text) return true;
  const c = getCtx();
  if (!c) return true;
  c.font = cssFont;
  const measure = (s: string) => lineWidth(c, s);
  if (struck && wrapLineCount(shown, widthPx, measure) > 1) return false;
  return sameWrap(text, shown, widthPx, measure);
}

/** Canvas for labels (its own context: the titles' context keeps the title font). */
let labelCtx: CanvasRenderingContext2D | null = null;
const labelCache = new Map<string, number>();

/**
 * Width of a short label in FONT.uiMedium at `fontSizePx` (r12s/p13: a compartment's name, standing on its side in the frame's
 * label strip – its length is the frame's least height). Measured with the loaded font; before it is there the value is a
 * provisional one, not kept (subscribeTitleMetrics then makes the board lay out once more, as for the titles).
 */
export function labelWidth(text: string, fontSizePx: number, semibold = false): number {
  // r14-ka1: a range's short name in the strip stands in the semibold face (E12 „kräftig“)
  const key = `${semibold ? 'b' : 'm'}|${fontSizePx}|${text}`;
  const known = labelCache.get(key);
  if (known !== undefined) return known;
  if (!labelCtx && typeof document !== 'undefined') labelCtx = document.createElement('canvas').getContext('2d');
  if (!labelCtx) return Math.ceil(Array.from(text).length * fontSizePx * (semibold ? 0.6 : 0.58));
  labelCtx.font = `${fontSizePx}px ${semibold ? FONT.uiSemibold : FONT.uiMedium}`;
  const value = Math.ceil(labelCtx.measureText(text).width);
  if (checkFont()) labelCache.set(key, value);
  else servedWith(FAMILY);
  return value;
}

/** Widths of short texts in the UI font (uiTextWidth): the same few days and names on every card. */
const uiWidthCache = new Map<string, number>();
let uiCtx: CanvasRenderingContext2D | null = null;

/**
 * Width of a short text in the UI font's regular face (r14-zz: the parts of an element's second line, core/layout/secondLine), exact –
 * the browser draws the same width. Before the face is there provisional: the board and the cards reckon anew when it arrives.
 */
export function uiTextWidth(text: string, sizePx: number): number {
  const key = `${sizePx}|${text}`;
  const known = uiWidthCache.get(key);
  if (known !== undefined) return known;
  if (!uiCtx && typeof document !== 'undefined') uiCtx = document.createElement('canvas').getContext('2d');
  if (!uiCtx) return textWidth(text, 'regular', sizePx);
  uiCtx.font = `${sizePx}px ${FONT.ui}`;
  const value = uiCtx.measureText(text).width;
  if (faceLoaded(UI_FACE)) {
    uiWidthCache.set(key, value);
    if (uiWidthCache.size > 4000) uiWidthCache.delete(uiWidthCache.keys().next().value as string);
  } else servedWith(UI_FACE);
  return value;
}

/**
 * Width of a button's label in the UI font's medium face at `sizePx` (Sammelrunde 1.1-M, NATIV-6: the device's drawing natively; on
 * the web the table width, as the window „Springen zu“ reckoned before).
 */
export function chipTextWidth(text: string, sizePx: number): number {
  return text ? textWidth(text, 'medium', sizePx) : 0;
}

/** Width of a text in the mono font (a clock time, numbers). */
export function monoTextWidth(text: string, sizePx: number): number {
  return Array.from(text).length * MONO_EM * sizePx;
}

/** Canvas for running text (its own context, as the labels'). */
let lineCtx: CanvasRenderingContext2D | null = null;
const lineCache = new Map<string, number>();
/** The loaded faces of FONT.ui and FONT.uiSemibold. */
const UI_FACE = 'Inter_400Regular';
const UI_SEMIBOLD_FACE = 'Inter_600SemiBold';

/**
 * Lines of a text in the UI font at `fontSizePx` wrapped at `widthPx` (r12fs/fs10, FS10-PINNWAND-B4: a pinboard note's height
 * before it is measured): the browser's wrap (core/layout/textWrap) with the loaded face – the first height is the final one, as
 * for the board's titles. Before the face is there the value is provisional, not kept (subscribeTitleMetrics then asks for a
 * recount once).
 */
export function uiTextLines(text: string, widthPx: number, fontSizePx: number, semibold = false): number {
  const key = `${semibold ? 'b' : 'r'}|${fontSizePx}|${Math.round(widthPx * 100) / 100}|${text}`;
  const known = lineCache.get(key);
  if (known !== undefined) return known;
  if (!lineCtx && typeof document !== 'undefined') lineCtx = document.createElement('canvas').getContext('2d');
  const c = lineCtx;
  if (!c) return Math.max(1, Math.ceil(Array.from(text).length / Math.max(1, widthPx / (fontSizePx * 0.57))));
  c.font = `${fontSizePx}px ${semibold ? FONT.uiSemibold : FONT.ui}`;
  const value = Math.max(1, wrapLineCount(text, widthPx, (s) => lineWidth(c, s)));
  const face = semibold ? UI_SEMIBOLD_FACE : UI_FACE;
  if (faceLoaded(face)) {
    lineCache.set(key, value);
    if (lineCache.size > 6000) lineCache.delete(lineCache.keys().next().value as string);
  } else servedWith(face);
  return value;
}

/** The face of FONT.uiMedium (the calendar block's title). */
const UI_MEDIUM_FACE = FAMILY;

/**
 * Lines of a calendar block's title (FONT.uiMedium at TYPE.chip, r13-u2 requirement 2: compact blocks in the all-day row, the
 * time-range sections and the tray grow with their title): the browser's wrap (core/layout/textWrap) with the loaded face – the
 * first height is the final one. Before the face is there the value is provisional, not kept (subscribeTitleMetrics then asks for
 * a recount once).
 */
export function blockTitleLines(text: string, widthPx: number, plain = false): number {
  const key = `m${plain ? 'p' : ''}|${TYPE.chip}|${Math.round(widthPx * 100) / 100}|${text}`;
  const known = lineCache.get(key);
  if (known !== undefined) return known;
  if (!lineCtx && typeof document !== 'undefined') lineCtx = document.createElement('canvas').getContext('2d');
  const c = lineCtx;
  if (!c) return Math.max(1, Math.ceil(Array.from(text).length / Math.max(1, widthPx / (TYPE.chip * 0.57))));
  // r13-si1 (SI-E2): the block draws the text with the soft hyphens of its overlong words (shownText 'chip') – counted with them;
  // `plain`: the lines of the text as it is (a block whose title does not fit its lines even hyphenated draws it plain)
  const shown = plain ? { text, pending: false } : prepared(text, widthPx, 'chip');
  c.font = `${TYPE.chip}px ${FONT.uiMedium}`;
  const value = Math.max(1, wrapLineCount(shown.text, widthPx, (s) => lineWidth(c, s)));
  if (faceLoaded(UI_MEDIUM_FACE)) {
    if (!shown.pending) {
      lineCache.set(key, value);
      if (lineCache.size > 6000) lineCache.delete(lineCache.keys().next().value as string);
    }
  } else servedWith(UI_MEDIUM_FACE);
  return value;
}

/** Per width, line count and title: does the block draw the title hyphenated (only final values). */
const hyphenChoice = new Map<string, boolean>();

/**
 * Does a calendar block draw its title with the soft hyphens of its overlong words (r13-si1, SI-E2; R13-SI1-B2)? Yes, when the
 * first `lines` lines (all the block shows) hold at least as many characters hyphenated as plain – a title that fits its lines
 * hyphenated always, one cut with „…“ only where the syllable breaks do not pack its lines emptier (then the block shows the same
 * text or more, and no word breaks between two letters). Sammelrunde Los 1.0.2-B (R14-KA1-B11, N222): where plain would tear a
 * word between two letters between its shown lines and the syllables do not, hyphenated even with fewer characters
 * (core hyphenationKeepsText). False when the title has no overlong word at this width (nothing to hyphenate). One rule for the
 * block's height (compactItemSize) and its view (Block).
 */
export function blockTitleHyphenates(text: string, widthPx: number, lines: number): boolean {
  const key = `${Math.round(widthPx * 100) / 100}|${lines}|${text}`;
  const known = hyphenChoice.get(key);
  if (known !== undefined) return known;
  const shown = prepared(text, widthPx, 'chip');
  if (shown.text === text) return false;
  if (!lineCtx && typeof document !== 'undefined') lineCtx = document.createElement('canvas').getContext('2d');
  const c = lineCtx;
  if (!c) return true;
  c.font = `${TYPE.chip}px ${FONT.uiMedium}`;
  const value = hyphenationKeepsText(text, shown.text, widthPx, lines, (s) => lineWidth(c, s));
  if (faceLoaded(UI_MEDIUM_FACE) && !shown.pending) {
    hyphenChoice.set(key, value);
    if (hyphenChoice.size > 4000) hyphenChoice.delete(hyphenChoice.keys().next().value as string);
  } else if (!faceLoaded(UI_MEDIUM_FACE)) servedWith(UI_MEDIUM_FACE);
  return value;
}

/** Per width, line count and hyphenated title: the text the block draws (only with the face loaded). */
const cutCache = new Map<string, string>();

/**
 * The text a calendar block draws of its hyphenated title (`hyphenated`: shownText) in its `lines` lines – Sammelrunde Los 1.0.2-C
 * (R14-SCHLUSS-B-P1; core cutAtSyllableEnd): where the block cuts it at a syllable, „…“ alone instead of the hyphen and the
 * browser's „…“ („hauptbe-…“). Measured like blockTitleHyphenates (FONT.uiMedium at TYPE.chip); before the face is there unchanged.
 */
export function blockTitleCut(hyphenated: string, widthPx: number, lines: number): string {
  if (!hyphenated.includes(SOFT_HYPHEN) || !faceLoaded(UI_MEDIUM_FACE)) return hyphenated;
  const key = `${Math.round(widthPx * 100) / 100}|${lines}|${hyphenated}`;
  const known = cutCache.get(key);
  if (known !== undefined) return known;
  if (!lineCtx && typeof document !== 'undefined') lineCtx = document.createElement('canvas').getContext('2d');
  const c = lineCtx;
  if (!c) return hyphenated;
  const value = cutAtSyllableEnd(hyphenated, widthPx, lines, (s) => {
    c.font = `${TYPE.chip}px ${FONT.uiMedium}`;
    return lineWidth(c, s);
  });
  cutCache.set(key, value);
  if (cutCache.size > 4000) cutCache.delete(cutCache.keys().next().value as string);
  return value;
}

const wordLineCache = new Map<string, string[]>();

/**
 * r14-ka1 (requirement 6): the lines of a calendar block's title in a narrow day (the week on the phone, about 49 px a day) broken
 * only at words and syllables – the patterns' soft hyphens at every width (prepareText, fit `wraps`), a line that ends at one with
 * its hyphen; a syllable wider than the line stands alone and the view cuts it with „…“. Without the patterns yet: words only.
 */
export function blockTitleSyllableLines(text: string, widthPx: number): string[] {
  const key = `s|${Math.round(widthPx * 100) / 100}|${text}`;
  const known = wordLineCache.get(key);
  if (known !== undefined) return known;
  if (!lineCtx && typeof document !== 'undefined') lineCtx = document.createElement('canvas').getContext('2d');
  const c = lineCtx;
  const glyph = TYPE.chip * 0.57;
  const measure = c
    ? (s: string) => {
        c.font = `${TYPE.chip}px ${FONT.uiMedium}`;
        return lineWidth(c, s);
      }
    : (s: string) => Array.from(s).length * glyph;
  const hyphenate = syllablesNow() ?? undefined;
  const value = syllableLines(prepareText(text, widthPx, measure, hyphenate, 'wraps').text, widthPx, measure);
  if (c && hyphenate && faceLoaded(UI_MEDIUM_FACE)) {
    wordLineCache.set(key, value);
    if (wordLineCache.size > 2000) wordLineCache.delete(wordLineCache.keys().next().value as string);
  } else if (c) servedWith(UI_MEDIUM_FACE);
  return value;
}

/**
 * The rows a narrow day's block draws of its title (Nachbesserung R14-KA1-G2; core/layout/textWrap syllableRowsShown): the first
 * `maxRows` syllable lines, the last with „…“ only where that has room – measured like blockTitleSyllableLines.
 */
export function blockTitleSyllableRows(text: string, widthPx: number, maxRows: number): string[] {
  if (!lineCtx && typeof document !== 'undefined') lineCtx = document.createElement('canvas').getContext('2d');
  const c = lineCtx;
  const measure = c
    ? (s: string) => {
        c.font = `${TYPE.chip}px ${FONT.uiMedium}`;
        return lineWidth(c, s);
      }
    : (s: string) => Array.from(s).length * TYPE.chip * 0.57;
  return syllableRowsShown(blockTitleSyllableLines(text, widthPx), maxRows, widthPx, measure);
}

/**
 * Lines of a narrow calendar block's title broken only between words (r13-u2, R13-U2-B4; core/layout/textWrap
 * wordBoundaryLines), measured like blockTitleLines (FONT.uiMedium at TYPE.chip, the loaded face; provisional before it is there).
 */
export function blockTitleWordLines(text: string, widthPx: number): string[] {
  const key = `${Math.round(widthPx * 100) / 100}|${text}`;
  const known = wordLineCache.get(key);
  if (known !== undefined) return known;
  if (!lineCtx && typeof document !== 'undefined') lineCtx = document.createElement('canvas').getContext('2d');
  const c = lineCtx;
  const glyph = TYPE.chip * 0.57;
  if (!c) return wordBoundaryLines(text, widthPx, (s) => Array.from(s).length * glyph);
  c.font = `${TYPE.chip}px ${FONT.uiMedium}`;
  const value = wordBoundaryLines(text, widthPx, (s) => lineWidth(c, s));
  if (faceLoaded(UI_MEDIUM_FACE)) {
    wordLineCache.set(key, value);
    if (wordLineCache.size > 2000) wordLineCache.delete(wordLineCache.keys().next().value as string);
  } else servedWith(UI_MEDIUM_FACE);
  return value;
}
