// The drawn title over its unchanged field (r14-kt, KE2, R14-NA-B1): a field can hold neither a soft hyphen nor a break mark (ADR
// 0022 SI-E3), so the title of a chosen element broke otherwise than the element and its text jumped. While nothing is typed, the
// field stands there unseen and the title lies over it as the element draws it – with its own caret and marking, since the field's
// own stand where the field's wrap puts them. Here: where a point in the drawn lines falls in the plain title, where the caret of
// a place in the title stands, and what Pos1, Ende, up and down mean in the drawn lines. Pure and deterministic; the browser's
// character boxes (ui/common/titleLayer.web) or the lines natively reported (ui/common/titleLayer) come from the caller.

/** The box of one character (UTF-16 unit) of the plain title as drawn. */
export interface CharBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** One drawn line: its characters [start, end) of the plain title and its box. */
export interface LayerLine {
  start: number;
  end: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** A caret in the title: `at` of its characters; at the end of a drawn line it stands there, not before the next line (`lineEnd`). */
export interface LayerCaret {
  at: number;
  lineEnd: boolean;
}

/** The lines of the characters' boxes: a new one where a character stands lower than the line so far. */
export function layerLines(chars: readonly CharBox[]): LayerLine[] {
  const out: LayerLine[] = [];
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    const line = out[out.length - 1];
    if (line && c.top < (line.top + line.bottom) / 2) {
      line.end = i + 1;
      line.left = Math.min(line.left, c.left);
      line.right = Math.max(line.right, c.right);
    } else out.push({ start: i, end: i + 1, left: c.left, right: c.right, top: c.top, bottom: c.bottom });
  }
  return out;
}

/** The end of a line's text: its last line keeps its spaces, another line's hang over its end (the caret stands before them). */
function textEnd(text: string, lines: readonly LayerLine[], i: number): number {
  let end = lines[i].end;
  if (i < lines.length - 1) while (end > lines[i].start && text[end - 1] === ' ') end -= 1;
  return end;
}

/** Is there a character boundary at `at` (never inside a surrogate pair: an emoji is one character)? */
const isBoundary = (text: string, at: number): boolean => !(at > 0 && at < text.length && /[\uDC00-\uDFFF]/.test(text[at]) && /[\uD800-\uDBFF]/.test(text[at - 1]));

/** The caret a press at (x, y) sets: the nearest line, in it the nearest edge of a character – as a text field does. */
export function caretAtPoint(text: string, chars: readonly CharBox[], x: number, y: number): LayerCaret {
  const lines = layerLines(chars);
  if (lines.length === 0) return { at: 0, lineEnd: false };
  let i = lines.findIndex((l) => y < l.bottom);
  if (i < 0) i = lines.length - 1;
  // between two lines: the nearer one
  if (i > 0 && y < lines[i].top && lines[i].top - y > y - lines[i - 1].bottom) i -= 1;
  return caretInLine(text, chars, lines, i, x);
}

/** The caret in drawn line `i` nearest to `x`. */
function caretInLine(text: string, chars: readonly CharBox[], lines: readonly LayerLine[], i: number, x: number): LayerCaret {
  const end = textEnd(text, lines, i);
  let at = lines[i].start;
  while (at < end && x > (chars[at].left + chars[at].right) / 2) at += 1;
  if (!isBoundary(text, at)) at += 1;
  return { at, lineEnd: at === end && i < lines.length - 1 };
}

/** The drawn line the caret stands in. */
function lineOf(lines: readonly LayerLine[], text: string, caret: LayerCaret): number {
  for (let i = 0; i < lines.length; i++) {
    const end = textEnd(text, lines, i);
    if (caret.at < end || (caret.at === end && (caret.lineEnd || i === lines.length - 1 || end < lines[i].end))) return i;
  }
  return lines.length - 1;
}

/** Where the caret is drawn: its x and the line's top and bottom; undefined for a title without characters. */
export function caretBox(text: string, chars: readonly CharBox[], caret: LayerCaret): { x: number; top: number; bottom: number } | undefined {
  const lines = layerLines(chars);
  if (lines.length === 0) return undefined;
  const i = lineOf(lines, text, caret);
  const { start, top, bottom } = lines[i];
  const at = Math.max(start, Math.min(caret.at, lines[i].end));
  return { x: at > start ? chars[at - 1].right : chars[at].left, top, bottom };
}

/** The marked part [from, to) as one rectangle per drawn line. */
export function markedBoxes(text: string, chars: readonly CharBox[], from: number, to: number): CharBox[] {
  const lines = layerLines(chars);
  return lines.flatMap((l, i) => {
    const a = Math.max(from, l.start);
    const b = Math.min(to, textEnd(text, lines, i));
    return a < b ? [{ left: chars[a].left, right: chars[b - 1].right, top: l.top, bottom: l.bottom }] : [];
  });
}

/** Where a key moves the caret in the drawn lines (Pos1, Ende, up, down); undefined for every other key (the field moves it). */
export function caretByKey(text: string, chars: readonly CharBox[], caret: LayerCaret, key: string): LayerCaret | undefined {
  const lines = layerLines(chars);
  if (lines.length === 0) return undefined;
  const i = lineOf(lines, text, caret);
  if (key === 'Home') return { at: lines[i].start, lineEnd: false };
  if (key === 'End') return { at: textEnd(text, lines, i), lineEnd: i < lines.length - 1 };
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return undefined;
  const next = key === 'ArrowUp' ? i - 1 : i + 1;
  // beyond the first or last line: the title's beginning or end
  if (next < 0) return { at: 0, lineEnd: false };
  if (next >= lines.length) return { at: text.length, lineEnd: false };
  return caretInLine(text, chars, lines, next, caretBox(text, chars, caret)?.x ?? 0);
}

/** A line as the system reports it natively (onTextLayout). */
export interface ReportedLine {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Natively: the characters' boxes of the plain title from the reported lines – the system gives no boxes per character. Each line's
 * width is shared out by the characters' own widths (`widthOf`, core/layout/textWidth); soft hyphens and break marks (`isMark`) are
 * no characters of the title. Undefined when the lines do not spell the title (a report of another text).
 */
export function reportedChars(text: string, lines: readonly ReportedLine[], widthOf: (s: string) => number, isMark: (c: string) => boolean): CharBox[] | undefined {
  const out: CharBox[] = [];
  for (const line of lines) {
    const plain = Array.from(line.text).filter((c) => !isMark(c)).join('').replace(/\n$/, '');
    if (text.slice(out.length, out.length + plain.length) !== plain) return undefined;
    // the spaces at a line's end hang over it
    const shown = plain.trimEnd();
    const scale = shown && widthOf(shown) > 0 ? line.width / widthOf(shown) : 1;
    let prefix = '';
    for (const c of Array.from(plain)) {
      const left = line.x + Math.min(line.width, widthOf(prefix) * scale);
      prefix += c;
      const right = line.x + Math.min(line.width, widthOf(prefix) * scale);
      for (let k = 0; k < c.length; k++) out.push({ left, right, top: line.y, bottom: line.y + line.height });
    }
  }
  return out.length === text.length ? out : undefined;
}
