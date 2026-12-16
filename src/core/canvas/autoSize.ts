// Size rules of pinboard cards (r12c/p17a requirement 3, KONZEPT-LEINWAND §3: „Der Nutzer bestimmt die Breite, der Inhalt die
// Höhe“): width per kind with its limits, the height from the measured content (an estimate until it is measured), a fixed
// height only when the user set one, the collapsed title row, and the semantic zoom levels. Pure TypeScript, deterministic.

import type { Density } from '../layout/density';
import { CANVAS_CARD_MAX_HEIGHT_PX } from '../domain/limits';
import type { PreviewRow } from '../domain/markdownPreview';
import type { CanvasCard, CanvasCardKind } from '../domain/types';

interface CardSize {
  /** Width of a new card. */
  width: number;
  minWidth: number;
  maxWidth: number;
  /** Least height (measured content below this is padded up to it). */
  minHeight: number;
}

/**
 * Width and height limits per kind (requirement 3): note 240 (160–640), document 360 (240–960), item 220; least heights
 * 48 / 120 / 60 (the note 96 → 48, r12fs/fs10 requirement 4: one line and its padding, ≥ 44 px to touch at 100 % – a short note
 * is as high as its text, no half-empty sticky; deviation built from KONZEPT-LEINWAND §3 „min. 96“, FS-E16, suggestion, not
 * confirmed). The item card's limits (160–480) are not in the order: a card as wide as the board's (220) by default, the
 * range only so that a later resize (17b) needs no data change. All widths on the 8-px grid except the item's 220 (as ordered).
 * r13-s6: an image card 320 wide (96–1280), its height from the picture's aspect (imageCardHeight), at least 32.
 */
export const CARD_SIZES: Readonly<Record<CanvasCardKind, CardSize>> = {
  note: { width: 240, minWidth: 160, maxWidth: 640, minHeight: 48 },
  document: { width: 360, minWidth: 240, maxWidth: 960, minHeight: 120 },
  item: { width: 220, minWidth: 160, maxWidth: 480, minHeight: 60 },
  image: { width: 320, minWidth: 96, maxWidth: 1280, minHeight: 32 },
};

/** Aspect (height / width) of an image card whose picture's size is not known yet (its record has not arrived): 3 : 4. */
export const IMAGE_FALLBACK_ASPECT = 0.75;

/** Height / width of a picture; the fallback for a missing or broken size. */
export function imageAspect(size: { width?: number; height?: number } | undefined): number {
  'worklet';
  const w = size?.width;
  const h = size?.height;
  return w !== undefined && h !== undefined && w > 0 && h > 0 ? h / w : IMAGE_FALLBACK_ASPECT;
}

/**
 * Height of an image card (r13-s6 requirement 5): the picture fills it, so its aspect stays at every width – a resize changes the
 * width only. Whole, between the kind's least height and CARD_MAX_HEIGHT.
 */
export function imageCardHeight(width: number, aspect: number): number {
  'worklet';
  return Math.min(CANVAS_CARD_MAX_HEIGHT_PX, Math.max(32, Math.round(width * aspect)));
}

/** Largest fixed height of a card (a user-set height; the content scrolls inside). */
export const CARD_MAX_HEIGHT = CANVAS_CARD_MAX_HEIGHT_PX; // single source: limits.ts

/** A document's preview shows its rendered Markdown up to this height, then fades out with „ganz zeigen“ (KONZEPT-LEINWAND §3). */
export const DOCUMENT_PREVIEW_MAX = 480;

/**
 * r13-u3 requirement 2: the editor of a document written in its card grows with its text up to this height (world units), then
 * scrolls inside; the card around it is as high as its head, the toolbar and the field (at most about 700 at 100 %, it fits the
 * view of a 1024 × 768 window). Afterwards the card is sized by its content again (the preview up to DOCUMENT_PREVIEW_MAX).
 * r13-g1: only for a card by content that was lower at the start; a fixed height, a document shown whole and a larger start win
 * (writeFieldBounds).
 */
export const DOCUMENT_WRITE_FIELD_MAX = 560;

/** Height of a collapsed card: the title row only (KONZEPT-LEINWAND §3: 32 compact, 44 comfortable). */
export const COLLAPSED_HEIGHT: Readonly<Record<Density, number>> = { compact: 32, comfortable: 44 };

/** Semantic zoom (KONZEPT-LEINWAND §3): below 40 % title and colour, 40–90 % title and the first lines, from 90 % everything. */
export type CardDetail = 'title' | 'preview' | 'full';

export function cardDetail(zoom: number): CardDetail {
  'worklet';
  if (!(zoom >= 0.4)) return 'title';
  return zoom < 0.9 ? 'preview' : 'full';
}

/**
 * A width the kind allows: on the 8-px grid, from its least width up to `maxWidth` (a value that is not a number = the kind's
 * default). r14-pw (E28 (2)): `maxWidth` is the write limit (cardWidth.ts cardWriteMaxWidth; CARD_SIZES[kind].maxWidth stays the
 * limit of today), for a resize at least the card's width at the start (cardResizeMax) – that one may lie off the grid.
 */
export function clampCardWidth(kind: CanvasCardKind, width: number, maxWidth: number): number {
  const s = CARD_SIZES[kind];
  if (!Number.isFinite(width)) return s.width;
  const snapped = Math.round(width / 8) * 8;
  // the limits of the kinds and the read limit are on the grid, so clamping keeps it there
  return Math.min(maxWidth, Math.max(s.minWidth, snapped));
}

/**
 * r14-pw („nie schmaler“, E28 (2)): the most a pull or „Größe ändern“ makes a card wide – the write limit `writeMax`
 * (cardWidth.ts cardWriteMaxWidth), or the card's width at the start where that is wider: a card read wider (an import, another
 * device) keeps its width, a pull narrows it only as far as the hand goes. A worklet: the pill's pull asks it per frame.
 */
export function cardResizeMax(writeMax: number, startWidth: number): number {
  'worklet';
  return Math.max(writeMax, Number.isFinite(startWidth) ? startWidth : 0);
}

/** Gap between image cards placed side by side (world units, the grid's 24 like the seed's rows; r13-s6, r13-g15). */
export const IMAGE_CARD_GAP = 24;

/**
 * Width of a new image card (r13-s6; moved here from canvasSlice in r13-g15): the kind's default, a smaller picture at its own
 * width (on the grid, never below the least). `natural` = the STORED picture's width (after making it smaller).
 */
export function imageCardWidth(natural: number | undefined): number {
  const size = CARD_SIZES.image;
  // never wider than the kind's default (320), so far below every write limit
  return natural === undefined ? size.width : clampCardWidth('image', Math.min(size.width, natural), size.maxWidth);
}

/**
 * r13-g15 (G15-E2): size of a new image card from its stored picture's size – the one source for the placeholder and the card that
 * takes its place. Without a size (a file the browser cannot decode) the kind's 320 at 3 : 4, i.e. 320 × 240.
 */
export function imageCardSize(stored: { width?: number; height?: number } | undefined): { width: number; height: number } {
  const width = imageCardWidth(stored?.width);
  return { width, height: imageCardHeight(width, imageAspect(stored)) };
}

/** A fixed height the kind allows: whole, from its least height up to CARD_MAX_HEIGHT. */
export function clampCardHeight(kind: CanvasCardKind, height: number): number {
  const s = CARD_SIZES[kind];
  if (!Number.isFinite(height)) return s.minHeight;
  return Math.min(CARD_MAX_HEIGHT, Math.max(s.minHeight, Math.round(height)));
}

/** Text metrics of the estimate (a note in the UI font at 14 px; the measurement replaces it once the card has rendered). */
export const ESTIMATE = { charWidth: 7.4, lineHeight: 20, padding: 12, titleRow: 28 } as const;

/**
 * Height of a card's content before it is measured (KONZEPT-LEINWAND §3 „vorher Schätzung aus Zeichen je Zeile“): the lines of
 * the text wrapped at the card's inner width, plus padding – for culling and the first frame, never stored.
 */
export function estimateContentHeight(text: string, width: number): number {
  const inner = Math.max(1, width - 2 * ESTIMATE.padding);
  const perLine = Math.max(1, Math.floor(inner / ESTIMATE.charWidth));
  let lines = 0;
  for (const paragraph of text.split('\n')) lines += Math.max(1, Math.ceil(Array.from(paragraph).length / perLine));
  return 2 * ESTIMATE.padding + lines * ESTIMATE.lineHeight;
}

/** How the card step of the reader lays out preview rows (the UI's measures; FS10-PINNWAND-B4). */
export interface RowMetrics {
  /** Lines of a row's text at an inner width (the web counts with the loaded font on a canvas, natively an average glyph width). */
  lines: (text: string, width: number, heading: boolean) => number;
  /** Width of a list row's mark field and of one level of indent. */
  markWidth: number;
  indent: number;
  /** Space between two list items, and between two blocks of different kinds (a paragraph and a list). */
  listGap: number;
  blockGap: number;
}

/**
 * Height of a note's content from its stored preview rows before it is measured (r12fs/fs10, FS10-PINNWAND-B4): as the reader
 * lays them out at the card step – a paragraph or heading wraps at the inner width, a list row at the width after its mark field
 * and indent, a table row takes one line, `listGap` between list items and `blockGap` where a paragraph meets a list or a table –
 * plus padding and border. Exact for a note of one paragraph or one plain list (so the measurement at the full level changes
 * nothing, W18); a longer note than its preview is corrected by that measurement. No rows = one line („Leere Notiz“).
 */
export function estimateRowsHeight(rows: readonly PreviewRow[], width: number, m: RowMetrics): number {
  const inner = Math.max(1, width - 2 * ESTIMATE.padding);
  let height = 0;
  let prev: 'text' | 'list' | 'table' | undefined;
  for (const row of rows) {
    const kind = row.mark === 'text' || row.mark === 'heading' ? 'text' : row.mark === 'table' ? 'table' : 'list';
    if (prev === 'list' && kind === 'list') height += m.listGap;
    else if (prev !== undefined && prev !== kind) height += m.blockGap;
    const at = kind === 'list' ? inner - m.markWidth - row.depth * m.indent : inner;
    const lines = kind === 'table' ? 1 : Math.max(1, m.lines(row.text, Math.max(1, at), row.mark === 'heading'));
    height += lines * ESTIMATE.lineHeight;
    prev = kind;
  }
  return 2 * ESTIMATE.padding + (rows.length ? height : ESTIMATE.lineHeight);
}

/**
 * The height a card takes on the pinboard: collapsed = the title row; shown whole („Ganz zeigen“) = its content's height, never
 * below a fixed height (r13-g1, G1-E3); a fixed height when the user set one; else the content's height (`measured`, or the
 * estimate the caller passes) – a document's preview up to DOCUMENT_PREVIEW_MAX – never below the kind's least height.
 * While its text is written in it (r13-g1, G1-E1; N098 V421): no card gets smaller than it was – a fixed height stays (its
 * writer fills it, writeFieldBounds; only a height too small for one line grows by the writer's own measure), a card by content
 * takes its writer's height but never less than `start`, its height in the frame before the writing began.
 */
export function cardHeight(card: Pick<CanvasCard, 'kind' | 'height' | 'collapsed'>, content: number, opts: { density: Density; full?: boolean; writing?: boolean; start?: number }): number {
  if (card.collapsed) return COLLAPSED_HEIGHT[opts.density];
  const min = CARD_SIZES[card.kind].minHeight;
  const h = Number.isFinite(content) ? Math.ceil(content) : min;
  const start = opts.writing ? (opts.start ?? 0) : 0;
  if (opts.full) return Math.max(min, h, card.height ?? 0, start);
  if (card.height !== undefined) return opts.writing ? Math.max(card.height, h) : card.height;
  if (opts.writing) return Math.max(min, h, start);
  return Math.max(min, card.kind === 'document' ? Math.min(h, DOCUMENT_PREVIEW_MAX) : h);
}

/** What a card's writer needs to lay out its field (r13-g1, G1-E1). */
export interface WriteFieldInput {
  kind: 'note' | 'document';
  /** The user-set height (`card.height`), if any. */
  height: number | undefined;
  /** The document is shown whole („Ganz zeigen“). */
  whole: boolean;
  /** The card's height in the frame before the writing began; undefined for a card written from its birth (nothing to keep). */
  start: number | undefined;
  /** The card's height around the field: the face's border and padding above and below and the head above it (world units). */
  around: number;
  /** One line of the field (world units). */
  line: number;
}

/**
 * The least and the largest height of the field of a text written in its card (r13-g1, G1-E1; world units; `max` undefined = it
 * grows with its text, no cap). A fixed height (not shown whole): the field fills the card below its head – least = largest, a
 * longer text scrolls inside – and shows at least one line (a card too low for one grows by the writer while it is written). By
 * content: the field fills the card's height at the start (it never gets smaller) and grows with the text – a document's up to
 * DOCUMENT_WRITE_FIELD_MAX or that start, whichever is larger, shown whole up to CARD_MAX_HEIGHT; a note without a cap and
 * without scrolling inside. Whole px, so the card around a filled field is never higher than its fixed height.
 */
export function writeFieldBounds(i: WriteFieldInput): { min: number; max: number | undefined } {
  const fill = (h: number) => Math.max(i.line, Math.floor(h - i.around));
  if (i.height !== undefined && !i.whole) {
    const f = fill(i.height);
    return { min: f, max: f };
  }
  const min = i.start !== undefined ? fill(i.start) : i.line;
  if (i.kind === 'note') return { min, max: undefined };
  return { min, max: Math.max(min, i.whole ? Math.floor(CARD_MAX_HEIGHT - i.around) : DOCUMENT_WRITE_FIELD_MAX) };
}

/**
 * The fade and „Ganz zeigen“ of a document card (r13-g1, G1-E3, N1) and – r14-gl6 (PW-9), a stopgap until Robin's choice (R4,
 * a deviation from KONZEPT-LEINWAND §3) – of a note of a fixed height: its measured text runs past the height the card shows (a
 * pixel of rounding is no text) – not while it is shown whole, written or collapsed, nor before its text was measured.
 */
export function textCut(card: Pick<CanvasCard, 'kind' | 'collapsed'>, measured: number | undefined, shown: number, opts: { whole: boolean; writing: boolean }): boolean {
  return (card.kind === 'document' || card.kind === 'note') && !card.collapsed && !opts.whole && !opts.writing && measured !== undefined && measured > shown + 1;
}
