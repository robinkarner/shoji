// r14-gf16 (Auftrag runde14-1.0.1 Paket GF16 „Schreiben über der Tastatur“, Systemanalyse Z-3): where one writes stays above the
// on-screen keyboard – in the week board's cards and in the files' editor, natively (the browser scrolls a focused field itself).
// Pure rules: how far the keyboard covers a scroll view, the smallest scroll that brings a band of its content (a card, the caret's
// line) between the view's top and the keyboard, and where the caret stands in a field whose lines the app cannot measure.

/** Room kept between the band being written and the keyboard's top edge, and below the scroll view's top (px, 4-px grid). */
export const KEYBOARD_GAP = 16;

/** A band of the scroll content: its top and bottom edge (px from the content's top). */
export interface ContentBand {
  top: number;
  bottom: number;
}

/**
 * How far a keyboard whose top edge stands at `keyboardTop` (window y) covers a view whose bottom edge stands at `viewBottom`. A
 * keyboard of no height covers nothing (hidden, iPadOS's floating keyboard, iOS's cross-fade report); never more than its height.
 */
export function coveredBelow(viewBottom: number, keyboardTop: number, keyboardHeight: number): number {
  if (!(keyboardHeight > 0) || !Number.isFinite(viewBottom) || !Number.isFinite(keyboardTop)) return 0;
  return Math.max(0, Math.min(keyboardHeight, viewBottom - keyboardTop));
}

export interface AboveKeyboard {
  /** The scroll offset now. */
  scrollY: number;
  /** The scroll view's visible height (px). */
  viewportH: number;
  /** How far the keyboard covers the scroll view from below (px; 0: not at all, the band stays inside the view). */
  covered: number;
  /** The largest offset the content allows (with the keyboard's room below it). */
  maxScrollY: number;
  /** Room to the keyboard and below the view's top (default KEYBOARD_GAP). */
  gap?: number;
}

/**
 * The smallest scroll that shows `band` whole between the view's top and the keyboard, `gap` from both; undefined when it shows
 * already (or nothing would change). A band taller than that space keeps its top in view – a card's title stands at its top, and
 * the caret's band is never that tall.
 */
export function scrollAboveKeyboard(band: ContentBand, s: AboveKeyboard): number | undefined {
  const gap = s.gap ?? KEYBOARD_GAP;
  const lowest = s.viewportH - Math.max(0, s.covered) - gap;
  if (lowest <= gap) return undefined;
  let wanted: number;
  if (band.bottom - band.top > lowest - gap || band.top < s.scrollY + gap) wanted = band.top - gap;
  else if (band.bottom > s.scrollY + lowest) wanted = band.bottom - lowest;
  else return undefined;
  const y = Math.max(0, Math.min(Math.max(0, s.maxScrollY), wanted));
  return Math.abs(y - s.scrollY) < 1 ? undefined : y;
}

/**
 * The average glyph width of Inter in mixed German text, in em – the estimate where nothing measures; the same value as the title
 * estimate in ui/common/measureText (kept there apart: core must not import the UI, and that file is a node of the test areas).
 */
export const AVG_CHAR_EM = 0.52;

/** How many characters fill one drawn line `widthPx` wide at `fontSizePx` (the average glyph; at least 8). */
export function charsPerLineAt(widthPx: number, fontSizePx: number): number {
  return Math.max(8, Math.floor(Math.max(0, widthPx) / (fontSizePx * AVG_CHAR_EM)));
}

/**
 * Where the caret at `caret` stands in `text`, as a share of the text's height (0 = the first line's top, 1 = the last line's
 * bottom): its drawn row among the rows, plus its place in that row. Natively the field cannot tell where it draws a line; with
 * `charsPerLine` (the field's width over the average glyph, charsPerLineAt) each logical line counts as the rows it wraps into –
 * a Markdown paragraph is one logical line of many rows, a heading or a list point one (Sammelrunde Los 1.0.1, R14-GF16-B1: the
 * even count lay up to five rows beside the caret mid-text). Without it every logical line counts as one row. Exact at the end of
 * the text (where one writes on), close elsewhere.
 */
export function caretShare(text: string, caret: number, charsPerLine?: number): number {
  const at = Math.max(0, Math.min(text.length, caret));
  const per = charsPerLine !== undefined && charsPerLine >= 1 ? charsPerLine : Number.POSITIVE_INFINITY;
  let total = 0;
  let caretAt = -1;
  let start = 0;
  for (const line of text.split('\n')) {
    const len = line.length;
    const rows = Number.isFinite(per) ? Math.max(1, Math.ceil(len / per)) : 1;
    if (caretAt < 0 && at <= start + len) {
      const off = at - start;
      const row = Number.isFinite(per) ? Math.min(rows - 1, Math.floor(off / per)) : 0;
      const rowStart = Number.isFinite(per) ? row * per : 0;
      const rowLen = Math.min(per, len - rowStart);
      caretAt = total + row + (rowLen > 0 ? (off - rowStart) / rowLen : 0);
    }
    total += rows;
    start += len + 1;
  }
  return total > 0 ? Math.max(0, caretAt) / total : 0;
}

/**
 * The band around the caret in a field whose text starts `pad` below its top `fieldTop` and ends `pad` above its bottom (content
 * px): one line above and below the estimated place (caretShare), so the caret's line is inside it wherever the estimate lands.
 */
export function caretBand(fieldTop: number, fieldHeight: number, pad: number, share: number, lineHeight: number): ContentBand {
  const inner = Math.max(0, fieldHeight - 2 * pad);
  const y = fieldTop + pad + inner * Math.max(0, Math.min(1, share));
  return { top: Math.max(fieldTop, y - lineHeight), bottom: Math.min(fieldTop + fieldHeight, y + lineHeight) };
}
