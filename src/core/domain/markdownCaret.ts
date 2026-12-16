// Where a click into read Markdown lands in its source (r13-u1, U-E1: „Klick oder Tipp ohne Bewegung in gelesenen Text =
// Schreiben an dieser Stelle“). The reader shows the text without its marks, so a point of the read card is mapped back by its
// rendered context: the letters and digits before and after the point (web: the DOM text of the read card around
// caretPositionFromPoint) are looked up in the source's letters and digits – marks, spaces and hidden parts (link addresses,
// images, task boxes, list numbers, fence lines) do not count on either side. Of several matches the one nearest to the share of
// the text before the point wins. Natively the renderer reports no text positions: the share of the read card's height gives the
// line, the caret goes to that paragraph's start (the existing line/paragraph mapping of the read ↔ write switch).
// r13-g10: the way back (renderedKeyAt) – where a source offset stands in the read card, so leaving the writing keeps the caret's
// line on screen.
// Pure and deterministic.

import { lineCount, paragraphStartOffset } from './markdownTasks';

/** The rendered text around a point of the read card. */
export interface RenderedPoint {
  /** All rendered text before the point (from the start of the read card). */
  before: string;
  /** All rendered text after the point (to the end of the read card). */
  after: string;
  /**
   * At the edge of a rendered text run (a block's start or end, where the DOM text has no separator between blocks): 'after' = the
   * point stands at the start of the text after it, 'before' = at the end of the text before it.
   */
  lean?: 'before' | 'after';
}

/** Letters and digits of a text, lower case, one UTF-16 unit each (keys outside the BMP do not count). */
const KEY = /^[\p{L}\p{N}]$/u;

function keyOf(ch: string): string | undefined {
  if (ch.length !== 1 || !KEY.test(ch)) return undefined;
  const low = ch.toLowerCase();
  return low.length === 1 ? low : ch;
}

/** The keys of a rendered text in order. */
function renderedKeys(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const k = keyOf(text[i]);
    if (k) out += k;
  }
  return out;
}

/** Keys of the source with their offsets, without the parts the reader does not show as text. */
interface SourceKeys {
  keys: string;
  at: number[];
}

const FENCE_LINE = /^\s*(```|~~~)/;
/** A task box after a list marker (quotes before it allowed): the `x` of „[x]“ is no text. */
const TASK_BOX = /^(\s*(?:>\s*)*(?:[-*+]|\d{1,9}[.)])\s+)\[[ xX]\](?=\s|$)/;
/** The number of an ordered list item: the reader draws it as a list marker, not as text. */
const ORDERED = /^(\s*(?:>\s*)*)(\d{1,9})(?=[.)]\s)/;
/** An image (all of it) or a link's destination in parentheses. */
const LINK_OR_IMAGE = /(!?)\[[^\]\n]*\]\([^)\n]*\)/g;

/** Marks the source ranges the reader does not show as text (per line; inside a code fence everything shows, its fences not). */
function hiddenMask(markdown: string): Uint8Array {
  const hidden = new Uint8Array(markdown.length);
  const hide = (from: number, to: number) => hidden.fill(1, from, to);
  let fence = '';
  let start = 0;
  while (start <= markdown.length) {
    const nl = markdown.indexOf('\n', start);
    const end = nl < 0 ? markdown.length : nl;
    const line = markdown.slice(start, end);
    const f = FENCE_LINE.exec(line);
    if (f) {
      if (!fence) fence = f[1];
      else if (f[1] === fence) fence = '';
      hide(start, end);
    } else if (!fence) {
      const task = TASK_BOX.exec(line);
      if (task) hide(start + task[1].length, start + task[0].length);
      const ordered = ORDERED.exec(line);
      if (ordered) hide(start + ordered[1].length, start + ordered[1].length + ordered[2].length);
      LINK_OR_IMAGE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = LINK_OR_IMAGE.exec(line))) {
        const from = start + m.index;
        if (m[1]) hide(from, from + m[0].length);
        else hide(from + m[0].indexOf(']('), from + m[0].length);
      }
    }
    if (nl < 0) break;
    start = nl + 1;
  }
  return hidden;
}

function sourceKeys(markdown: string): SourceKeys {
  const hidden = hiddenMask(markdown);
  let keys = '';
  const at: number[] = [];
  for (let i = 0; i < markdown.length; i++) {
    if (hidden[i]) continue;
    const k = keyOf(markdown[i]);
    if (!k) continue;
    keys += k;
    at.push(i);
  }
  return { keys, at };
}

/** Of all places `pattern` stands in `keys`, the split (`pattern` starts there, plus `lead`) nearest to `estimate`. */
function nearestSplit(keys: string, pattern: string, lead: number, estimate: number): number | undefined {
  if (!pattern) return undefined;
  let best: number | undefined;
  for (let i = keys.indexOf(pattern); i >= 0; i = keys.indexOf(pattern, i + 1)) {
    const split = i + lead;
    if (best === undefined || Math.abs(split - estimate) < Math.abs(best - estimate)) best = split;
    if (split >= estimate) break; // later matches lie further away
  }
  return best;
}

/** Context lengths tried in turn: a longer one is surer, a shorter one survives a hidden part near the point. */
const CONTEXT = [24, 12, 6, 3] as const;

/** The non-key characters at the end (tail) or start (head) of a rendered text. */
function nonKeyTail(text: string): string {
  let i = text.length;
  while (i > 0 && !keyOf(text[i - 1])) i--;
  return text.slice(i);
}
function nonKeyHead(text: string): string {
  let i = 0;
  while (i < text.length && !keyOf(text[i])) i++;
  return text.slice(0, i);
}

const isSpace = (ch: string) => /\s/.test(ch);

/** The source offset of a split in the key stream, placed after the rendered characters between the keys. */
function caretAt(markdown: string, src: SourceKeys, split: number, point: RenderedPoint): number {
  const prevEnd = split > 0 ? src.at[split - 1] + 1 : 0;
  const next = split < src.at.length ? src.at[split] : markdown.length;
  if (split === 0) return next;
  if (split >= src.at.length) {
    // after the last key: the rendered characters after it, as far as the source has them
    return walk(markdown, prevEnd, markdown.length, nonKeyTail(point.before));
  }
  const tail = nonKeyTail(point.before);
  const head = nonKeyHead(point.after);
  if (!tail && !head) {
    // two keys with nothing rendered between: inside a run of text (the caret right after the first), or at a block edge (the
    // DOM text joins blocks without a separator) – there the side of the point decides
    if (markdown.slice(prevEnd, next).includes('\n')) return point.lean === 'before' ? prevEnd : next;
    return prevEnd;
  }
  if (!tail) return prevEnd;
  if (!head) return next;
  return walk(markdown, prevEnd, next, tail);
}

/** From `from`, over the source characters the rendered `chars` stand for (marks in between are passed over), at most to `to`. */
function walk(markdown: string, from: number, to: number, chars: string): number {
  let i = from;
  let j = 0;
  while (j < chars.length && i < to) {
    const s = markdown[i];
    const r = chars[j];
    if (s === r || (isSpace(s) && isSpace(r))) {
      i++;
      j++;
    } else if (isSpace(r)) {
      j++;
    } else {
      i++;
    }
  }
  return i;
}

/**
 * The source offset of a point of the read card, from the rendered text around it; undefined when its context is not found in
 * the source (the caller then falls back to `caretFromFraction`).
 */
export function caretFromRendered(markdown: string, point: RenderedPoint): number | undefined {
  if (markdown === '') return 0;
  const src = sourceKeys(markdown);
  if (!src.keys) return undefined;
  const before = renderedKeys(point.before);
  const after = renderedKeys(point.after);
  if (!before && !after) return undefined;
  // the keys before the point: its place in the text, which picks among equal contexts
  const estimate = before.length;
  for (const k of CONTEXT) {
    const b = before.slice(-k);
    const a = after.slice(0, k);
    if (b.length + a.length < 3 && (before.length > b.length || after.length > a.length)) continue;
    const split = nearestSplit(src.keys, b + a, b.length, estimate);
    if (split !== undefined) return caretAt(markdown, src, split, point);
  }
  // a hidden part right at the point (a link's address after its text): one side alone – after the keys before the point (and
  // the rendered characters after them), else right before the keys after it
  for (const k of [12, 6]) {
    const b = before.slice(-k);
    const split = b.length >= 3 ? nearestSplit(src.keys, b, b.length, estimate) : undefined;
    if (split !== undefined) return walk(markdown, src.at[split - 1] + 1, split < src.at.length ? src.at[split] : markdown.length, nonKeyTail(point.before));
    const a = after.slice(0, k);
    const split2 = a.length >= 3 ? nearestSplit(src.keys, a, 0, estimate) : undefined;
    if (split2 !== undefined) return src.at[split2];
  }
  return undefined;
}

/** A character the rendered and the source text are matched on (letters and digits, one UTF-16 unit) – the web walks the DOM with it. */
export function isRenderedKey(ch: string): boolean {
  return keyOf(ch) !== undefined;
}

/**
 * r13-g10 (the way back, write → read, G10-E2 „der Text springt nicht“): which rendered key stands on the line of the source offset
 * `offset` in the read card whose text is `rendered` – its index among the rendered keys (isRenderedKey), the mirror of
 * caretFromRendered: the source's keys around the offset are looked up in the rendered keys, of several matches the one nearest to
 * the count of keys before the offset. The key before the offset when its line has one before it (the caret at the end of a
 * paragraph stays on that paragraph), else the one after it; undefined when the context is not found (the caller estimates).
 */
export function renderedKeyAt(markdown: string, offset: number, rendered: string): number | undefined {
  const src = sourceKeys(markdown);
  const keys = renderedKeys(rendered);
  if (!src.keys || !keys) return undefined;
  const at = Math.max(0, Math.min(markdown.length, offset));
  // the source's keys before the offset (binary search over their offsets)
  let lo = 0;
  let hi = src.at.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (src.at[mid] < at) lo = mid + 1;
    else hi = mid;
  }
  const before = lo;
  const split = renderedSplit(src.keys, keys, before);
  if (split === undefined) return undefined;
  // the caret's line: a key of it before the offset wins, else the next key (a blank line: the end of the block before it)
  const lineStart = markdown.lastIndexOf('\n', at - 1) + 1;
  const lineEnd = markdown.indexOf('\n', at);
  const keyBefore = before > 0 && src.at[before - 1] >= lineStart;
  const keyAfter = before < src.at.length && (lineEnd < 0 || src.at[before] < lineEnd);
  const index = keyBefore || !keyAfter ? split - 1 : split;
  return Math.max(0, Math.min(keys.length - 1, index));
}

/** The split in the rendered keys for the split `before` in the source keys (the context around it, as caretFromRendered does). */
function renderedSplit(source: string, rendered: string, before: number): number | undefined {
  for (const k of CONTEXT) {
    const b = source.slice(Math.max(0, before - k), before);
    const a = source.slice(before, before + k);
    if (b.length + a.length < 3 && (before > b.length || source.length - before > a.length)) continue;
    const split = nearestSplit(rendered, b + a, b.length, before);
    if (split !== undefined) return split;
  }
  for (const k of [12, 6]) {
    const b = source.slice(Math.max(0, before - k), before);
    const split = b.length >= 3 ? nearestSplit(rendered, b, b.length, before) : undefined;
    if (split !== undefined) return split;
    const a = source.slice(before, before + k);
    const split2 = a.length >= 3 ? nearestSplit(rendered, a, 0, before) : undefined;
    if (split2 !== undefined) return split2;
  }
  return undefined;
}

/**
 * The source offset for a share of the read card's height (0 = top, 1 = bottom): the paragraph start of that line (the read ↔
 * write switch's mapping, paragraphStartOffset); at or below the bottom the end of the text.
 */
export function caretFromFraction(markdown: string, fraction: number): number {
  if (!(fraction > 0)) return 0;
  if (fraction >= 1) return markdown.length;
  return paragraphStartOffset(markdown, Math.floor(fraction * lineCount(markdown)));
}

/**
 * The row of a point `y` in rows of `rowHeight` (r14-gl6, G-E15; the rule GL2's caretAtPoint takes too): −1 above the first row
 * (and for no number), `rows` at or below the last one, else the row hit.
 */
export function rowOfPoint(y: number, rowHeight: number, rows: number): number {
  if (!(y >= 0)) return -1;
  if (!(rowHeight > 0) || y >= rows * rowHeight) return rows;
  return Math.min(rows - 1, Math.floor(y / rowHeight));
}

/**
 * Where writing starts for a point `y` of the read text box `height` high, without the rendered text (r14-gl6, G-E15; N378
 * „Schreibmarke … nicht am Ende“, PW-2/PW-3): above the text its start, below it its end, in between at least the end of the
 * source line hit – never rounded down to a paragraph's start. The lines share the height by an estimate: a line of text 2 units
 * per row it wraps into (`perLine` characters a row), a run of blank lines 1 unit (the gap between paragraphs); a point in a gap
 * gives the end of the line above it.
 */
export function caretFromPoint(markdown: string, y: number, height: number, perLine = Number.POSITIVE_INFINITY): number {
  if (!(y >= 0)) return 0;
  if (!(height > 0) || y >= height) return markdown.length;
  const lines = markdown.split('\n');
  const weights: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const blank = lines[i].trim() === '';
    weights.push(blank ? (i > 0 && lines[i - 1].trim() === '' ? 0 : 1) : 2 * Math.max(1, Math.ceil(lines[i].length / perLine)));
  }
  const total = weights.reduce((a, b) => a + b, 0);
  const unit = rowOfPoint(y, height / Math.max(1, total), total);
  if (unit < 0) return 0;
  if (unit >= total) return markdown.length;
  // the line whose units hold the point, and the end of the last line of text up to it
  let at = 0;
  let end = 0;
  let textEnd = 0;
  for (let i = 0; i < lines.length; i++) {
    end += lines[i].length;
    const blank = lines[i].trim() === '';
    if (!blank) textEnd = end;
    if (unit < at + weights[i]) return blank ? textEnd : end;
    at += weights[i];
    end += 1;
  }
  return markdown.length;
}
