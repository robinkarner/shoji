// Readability and touch rules of the measuring helper (Paket r13-t4; Auftrag runde13-harness2, Paket T4; Analyse2 §3 Hebel 4,
// G2 Hebel 4). Pure TypeScript without Playwright and DOM, so Vitest checks it (tests/unit/lesbarkeitRegeln.test.ts); the
// browser part that collects the raw values is tests/web/lesbarkeit.ts.
//
// Why widths and characters per line, not only overflow: R13-KD3-B3 was neither cut nor scrolled – a 44-px field wrapped 120
// characters into 23 lines of about six letters and broke almost every word (G2 Hebel 4). A check of scrollWidth/scrollHeight or
// of a 44-px target would have passed.
// - Lines come from the characters' client rects (Range.getClientRects), grouped by their vertical centre; characters per line
//   count from the first to the last visible character of a line, spaces between words included.
// - A word (a run of letters and digits) whose characters stand on more than one line is split. It is a hyphenation when the
//   field hyphenates (hyphens: auto), the word would fit a line and word-break is not break-all; otherwise it is cut in the
//   middle (overflow-wrap broke it because the field is too narrow, or a break without a hyphen).
// - Cut text: an ellipsis (text-overflow and scrollWidth), a line clamp (-webkit-line-clamp and scrollHeight), an overflow
//   hidden behind overflow hidden/clip or inside a scrolling text field, or a line outside the clip of an ancestor (up to the
//   first scroll container).
// - Width and characters per line are checked only for wrapping text (two lines or more): a single line that stands whole is
//   readable however narrow its box is.

/** A rectangle in viewport pixels. */
export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** What the browser part collects about one text field (tests/web/lesbarkeit.ts, collectText). */
export interface RawText {
  /** Tag of the measured field: 'textarea', 'input' or the element holding the text nodes. */
  field: string;
  text: string;
  /** One entry per UTF-16 unit of `text`: its client rect, null without one (collapsed space, hidden). */
  chars: (Rect | null)[];
  /** Content width of the field (without padding, border and scroll bar), px. */
  contentWidth: number;
  /** Computed line height, px (normal: 1.2 × font size). */
  lineHeight: number;
  style: {
    hyphens: string;
    overflowWrap: string;
    wordBreak: string;
    whiteSpace: string;
    textOverflow: string;
    lineClamp: string;
    overflowX: string;
    overflowY: string;
    lang: string | null;
  };
  scroll: { scrollWidth: number; clientWidth: number; scrollHeight: number; clientHeight: number };
  /** Clip rects of the ancestors with overflow hidden or clip (infinite on an axis they do not clip). */
  clips: Rect[];
  /** Text fields: the mirror's content height and the field's scroll height (they agree when the mirror wraps like the field). */
  mirror?: { height: number; fieldHeight: number };
}

/** One line of the text: text indices of its first and last visible character, their count and the line's rect. */
export interface Line {
  first: number;
  last: number;
  chars: number;
  rect: Rect;
}

/** A word broken across lines; `parts` the pieces per line, `hard` cut in the middle (not a hyphenation). */
export interface SplitWord {
  word: string;
  parts: string[];
  hard: boolean;
}

/** The measurement of one text field. */
export interface Measurement {
  field: string;
  /** Content width of the field, px (one decimal). */
  width: number;
  lines: number;
  /** Characters per line: mean over all lines but the last (the only line when there is one), one decimal. */
  charsPerLine: number;
  /** The shortest line but the last (the only line when there is one). */
  shortestLine: number;
  perLine: number[];
  cut: { ellipsis: boolean; lineClamp: boolean; overflow: boolean; ancestor: boolean };
  split: SplitWord[];
  hardSplits: number;
  hyphens: string;
  lang: string | null;
  mirror?: { height: number; fieldHeight: number };
}

/** The checks; an exception names one of them (Anf. 1: „Eine Ausnahme gilt nur je Fall mit Grund“). */
export type Check = 'breite' | 'zeichen' | 'trennung' | 'abgeschnitten' | 'ziel';
export const CHECKS: readonly Check[] = ['breite', 'zeichen', 'trennung', 'abgeschnitten', 'ziel'];

/** An exception for one case: which check it lifts and why. */
export interface Exception {
  pruefung: Check;
  grund: string;
}

export interface Violation {
  check: Check;
  text: string;
}

/** Shortest reason an exception may carry (a word or two is no reason). */
export const MIN_REASON = 12;

const TOLERANCE = 1;
const round1 = (n: number) => Math.round(n * 10) / 10;
const de = (n: number) => String(round1(n)).replace('.', ',');
const isSpace = (c: string) => /\s/.test(c);

/** Groups the visible characters into lines by their vertical centre (text order, a new line where the centre jumps). */
export function linesOf(text: string, chars: readonly (Rect | null)[], lineHeight: number): { lines: Line[]; lineOf: number[] } {
  const lines: Line[] = [];
  const lineOf: number[] = new Array<number>(text.length).fill(-1);
  let cy = Number.NaN;
  for (let i = 0; i < text.length; i++) {
    const r = chars[i];
    if (!r || r.bottom - r.top <= 0 || isSpace(text[i])) continue;
    const mid = (r.top + r.bottom) / 2;
    const tol = Math.max(2, Math.min(lineHeight, r.bottom - r.top) / 2);
    const cur = lines[lines.length - 1];
    if (!cur || Math.abs(mid - cy) > tol) {
      lines.push({ first: i, last: i, chars: 1, rect: { ...r } });
      cy = mid;
    } else {
      cur.last = i;
      cur.chars = i - cur.first + 1;
      cur.rect = { left: Math.min(cur.rect.left, r.left), top: Math.min(cur.rect.top, r.top), right: Math.max(cur.rect.right, r.right), bottom: Math.max(cur.rect.bottom, r.bottom) };
    }
    lineOf[i] = lines.length - 1;
  }
  return { lines, lineOf };
}

/** Words (runs of letters and digits; a soft hyphen separates) broken across lines. */
export function splitWordsOf(raw: Pick<RawText, 'text' | 'chars' | 'contentWidth' | 'style'>, lineOf: readonly number[]): SplitWord[] {
  const out: SplitWord[] = [];
  const hyphenates = raw.style.hyphens === 'auto' && raw.style.wordBreak !== 'break-all';
  for (const m of raw.text.matchAll(/[\p{L}\p{N}\p{M}]+/gu)) {
    const from = m.index ?? 0;
    const parts: string[] = [];
    let line = -2;
    let width = 0;
    for (let i = from; i < from + m[0].length; i++) {
      const r = raw.chars[i];
      if (r) width += r.right - r.left;
      const l = lineOf[i];
      if (l < 0) continue;
      if (l !== line) parts.push('');
      parts[parts.length - 1] += raw.text[i];
      line = l;
    }
    if (parts.length < 2) continue;
    const fits = width <= raw.contentWidth + TOLERANCE;
    out.push({ word: m[0], parts, hard: !(hyphenates && fits) });
  }
  return out;
}

const outside = (r: Rect, c: Rect) => r.left < c.left - TOLERANCE || r.right > c.right + TOLERANCE || r.top < c.top - TOLERANCE || r.bottom > c.bottom + TOLERANCE;

/** The measurement from the raw values of one field. */
export function analyse(raw: RawText): Measurement {
  const { lines, lineOf } = linesOf(raw.text, raw.chars, raw.lineHeight);
  const perLine = lines.map((l) => l.chars);
  const body = perLine.length > 1 ? perLine.slice(0, -1) : perLine;
  const s = raw.style;
  const sc = raw.scroll;
  const overX = sc.scrollWidth > sc.clientWidth + TOLERANCE;
  const overY = sc.scrollHeight > sc.clientHeight + TOLERANCE;
  const hides = (o: string) => o === 'hidden' || o === 'clip';
  const lineClamp = s.lineClamp !== 'none' && s.lineClamp !== '' && overY;
  const ellipsis = !lineClamp && s.textOverflow === 'ellipsis' && overX;
  const textField = raw.field === 'textarea' || raw.field === 'input';
  const overflow = !lineClamp && !ellipsis && ((textField && (overX || overY)) || (hides(s.overflowX) && overX) || (hides(s.overflowY) && overY));
  const ancestor = lines.some((l) => raw.clips.some((c) => outside(l.rect, c)));
  const split = splitWordsOf(raw, lineOf);
  return {
    field: raw.field,
    width: round1(raw.contentWidth),
    lines: lines.length,
    charsPerLine: body.length ? round1(body.reduce((a, b) => a + b, 0) / body.length) : 0,
    shortestLine: body.length ? Math.min(...body) : 0,
    perLine,
    cut: { ellipsis, lineClamp, overflow, ancestor },
    split,
    hardSplits: split.filter((w) => w.hard).length,
    hyphens: s.hyphens,
    lang: s.lang,
    mirror: raw.mirror,
  };
}

export interface ReadableOptions {
  /** Least content width of wrapping text, px (Anf. 1: 120; R13-KD3-B3 proposed ≥ 120, the fix set 160). */
  minBreite?: number;
  /** Least characters per line of wrapping text (Anf. 1: 8). */
  minZeichenJeZeile?: number;
}

const cutNames = (m: Measurement) => [m.cut.ellipsis && 'Ellipse', m.cut.lineClamp && 'Zeilenbegrenzung', m.cut.overflow && 'Überlauf', m.cut.ancestor && 'vom Rahmen abgeschnitten'].filter(Boolean) as string[];
const splitText = (w: SplitWord) => `„${w.parts.join('|')}“`;

/** What a field breaks of the readability rules (before exceptions). */
export function readabilityViolations(m: Measurement, { minBreite = 120, minZeichenJeZeile = 8 }: ReadableOptions = {}): Violation[] {
  const v: Violation[] = [];
  const wraps = m.lines > 1;
  if (wraps && m.width < minBreite) v.push({ check: 'breite', text: `Textfeld ${de(m.width)} px < ${minBreite} px bei ${m.lines} Zeilen` });
  if (wraps && m.charsPerLine < minZeichenJeZeile) v.push({ check: 'zeichen', text: `${de(m.charsPerLine)} Zeichen je Zeile < ${minZeichenJeZeile} (kürzeste ${m.shortestLine})` });
  if (m.hardSplits > 0) {
    const hard = m.split.filter((w) => w.hard);
    v.push({ check: 'trennung', text: `${hard.length} ${hard.length === 1 ? 'Wort' : 'Wörter'} mitten getrennt: ${hard.slice(0, 4).map(splitText).join(', ')}${hard.length > 4 ? ' …' : ''}` });
  }
  const cut = cutNames(m);
  if (cut.length) v.push({ check: 'abgeschnitten', text: `abgeschnitten: ${cut.join(', ')}` });
  return v;
}

export interface TouchBox {
  width: number;
  height: number;
  /** The point in the middle of the target belongs to it (nothing lies over it). */
  hit: boolean;
}

/** What a touch target breaks: both sides at least `min` px and reachable at its middle. */
export function touchViolations(box: TouchBox, min = 44): Violation[] {
  const v: Violation[] = [];
  if (box.width < min - 0.5 || box.height < min - 0.5) v.push({ check: 'ziel', text: `Ziel ${de(box.width)} × ${de(box.height)} px < ${min} px` });
  if (!box.hit) v.push({ check: 'ziel', text: 'Ziel in der Mitte verdeckt (elementFromPoint trifft ein anderes Element)' });
  return v;
}

/** Normalises the exceptions of one case; throws without a reason or with an unknown check. */
export function exceptionsOf(ausnahme: Exception | readonly Exception[] | undefined): Exception[] {
  const list = ausnahme === undefined ? [] : Array.isArray(ausnahme) ? [...ausnahme] : [ausnahme as Exception];
  for (const a of list) {
    if (!CHECKS.includes(a.pruefung)) throw new Error(`Ausnahme mit unbekannter Prüfung „${String(a.pruefung)}“ (erlaubt: ${CHECKS.join(', ')})`);
    if (typeof a.grund !== 'string' || a.grund.trim().length < MIN_REASON) throw new Error(`Ausnahme „${a.pruefung}“ ohne Grund: eine Ausnahme gilt nur je Fall mit Grund (mindestens ${MIN_REASON} Zeichen)`);
  }
  return list;
}

/** Splits the violations into those that stand and those an exception lifts; `unused` the exceptions without a violation. */
export function applyExceptions(violations: readonly Violation[], exceptions: readonly Exception[]): { remaining: Violation[]; lifted: Violation[]; unused: Exception[] } {
  const lifted = violations.filter((v) => exceptions.some((e) => e.pruefung === v.check));
  return { remaining: violations.filter((v) => !lifted.includes(v)), lifted, unused: exceptions.filter((e) => !violations.some((v) => v.check === e.pruefung)) };
}

/**
 * What has to be equal in two measurements in a row before the helper passes (R13-T4-B2: a field that is wide enough for a
 * moment and then shrinks must not pass): the checked values, widths and heights rounded to whole pixels against sub-pixel
 * jitter.
 */
export function settledKey(m: Measurement): string {
  return JSON.stringify([m.field, Math.round(m.width), m.lines, m.perLine, m.cut, m.split.map((w) => [w.parts, w.hard])]);
}

/** The same for a touch target. */
export function settledTouchKey(box: TouchBox): string {
  return JSON.stringify([Math.round(box.width), Math.round(box.height), box.hit]);
}

/** The measured values in one line (failure message and annotation). */
export function describeMeasurement(m: Measurement): string {
  const cut = cutNames(m);
  const split = m.split.length ? `; getrennt ${m.split.map((w) => `${splitText(w)}${w.hard ? ' (mitten)' : ''}`).slice(0, 6).join(', ')}${m.split.length > 6 ? ' …' : ''}` : '';
  const mirror = m.mirror ? `, Spiegel ${de(m.mirror.height)}/${de(m.mirror.fieldHeight)} px` : '';
  return `${m.field}: Breite ${de(m.width)} px, ${m.lines} ${m.lines === 1 ? 'Zeile' : 'Zeilen'}, Zeichen je Zeile ${de(m.charsPerLine)} (kürzeste ${m.shortestLine}), abgeschnitten ${cut.length ? cut.join(', ') : 'nein'}, hyphens ${m.hyphens}, lang ${m.lang ?? '–'}${mirror}${split}`;
}

/** The touch target's values in one line. */
export function describeTouch(box: TouchBox): string {
  return `Ziel ${de(box.width)} × ${de(box.height)} px, Mitte ${box.hit ? 'frei' : 'verdeckt'}`;
}
