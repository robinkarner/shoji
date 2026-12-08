// Zeilenumbruch eines Titels (Plan §5.4, Runde 11 D9): gieriger Umbruch wie CSS `white-space: pre-wrap` mit
// `overflow-wrap: break-word` – so rendert RN-Web jeden Text. Die Breite eines Textstücks misst eine übergebene Funktion
// (Web: Canvas-measureText mit der geladenen Schrift); dieser Kern bleibt reines TypeScript und deterministisch.
//
// Regeln (gegen Chrome gemessen, tests/web/round11-board.spec.ts „Canvas-Umbruch = gerenderter Umbruch“):
// - Umbruchstellen nach Leerzeichen und nach Binde- und Gedankenstrich, wenn danach ein Buchstabe oder eine Ziffer folgt
//   („App-|Konzept“, „5-|10“). r14-kt (KE11): also after „/“ before a letter („Interessen/|Projekte“, „1/2“ stays) – Chrome does not
//   break there by itself, the text shell draws a <wbr> (ui/common/AppText); a field cannot, its wrap is `wordPieces(word, true)`
//   (`field` below).
// - r14-kt: a break mark (BREAK_MARK, after a dot of an address) is a break point of width 0.
// - Leerzeichen am Zeilenende hängen über und zählen nicht zur Breite.
// - Ein Stück, das allein nicht in eine Zeile passt, bricht zwischen Zeichen – erst nachdem es in eine neue Zeile gerückt ist.
// - Ein Zeilenvorschub erzwingt eine neue Zeile.
// - r13-si1 (core/layout/hyphenation): a soft hyphen (U+00AD) is a break point like a dash; where a line ends at it, the hyphen
//   glyph Chrome draws there (HYPHEN_GLYPH) counts to the line's width, inside a line it counts 0 (Chrome, probe in the proof).
// Gemessen wird immer die ganze Zeile (Unterschneidung über Wortgrenzen zählt mit), nicht die Summe einzelner Wörter.

import { BREAK_MARK, HYPHEN_GLYPH, SOFT_HYPHEN } from './hyphenation';

type MeasureText = (text: string) => number;

/** Toleranz für Rundung (der Browser legt Breiten auf 1/64 px). */
const EPSILON = 0.01;

/** Zeichen, nach denen vor einem Buchstaben oder einer Ziffer umbrochen werden darf (r13-si1: auch der weiche Trennstrich). */
const BREAK_AFTER = new Set(['-', '‐', '–', '—', SOFT_HYPHEN]);

/** Does the text hold a soft hyphen or a break mark – characters that are not drawn as they stand? */
const isMarked = (text: string): boolean => text.includes(SOFT_HYPHEN) || text.includes(BREAK_MARK);
/** The text without its soft hyphens and break marks. */
const unmarked = (text: string): string => text.split(SOFT_HYPHEN).join('').split(BREAK_MARK).join('');

/**
 * A line's text as it is drawn (r13-si1): soft hyphens inside it are invisible, one at its end draws the hyphen glyph; break marks
 * (r14-kt) are invisible. Text without either is returned as it is.
 */
export function drawnLine(line: string): string {
  if (!isMarked(line)) return line;
  return line.endsWith(SOFT_HYPHEN) ? unmarked(line) + HYPHEN_GLYPH : unmarked(line);
}

/** The measuring function over drawn lines (a soft hyphen at the end counts as the hyphen glyph, else 0). */
function drawnMeasure(measure: MeasureText): MeasureText {
  return (s) => measure(drawnLine(s));
}
const ALNUM = /[\p{L}\p{N}]/u;
const LETTER = /\p{L}/u;

/**
 * Ein Wort (ohne Leerzeichen) in Stücke an seinen inneren Umbruchstellen zerlegen. `field` (r14-kt): as a field breaks it – a
 * textarea draws no <wbr>, so „/“ is no break point there.
 */
export function wordPieces(word: string, field = false): string[] {
  const chars = Array.from(word);
  const pieces: string[] = [];
  let cur = '';
  for (let i = 0; i < chars.length; i++) {
    cur += chars[i];
    const next = chars[i + 1];
    if (next === undefined) continue;
    const ch = chars[i];
    if (ch === BREAK_MARK || (ch === '/' && !field && LETTER.test(next)) || (BREAK_AFTER.has(ch) && ALNUM.test(next) && cur.length > 1)) {
      pieces.push(cur);
      cur = '';
    }
  }
  if (cur) pieces.push(cur);
  return pieces;
}

interface LineState {
  /** Finished lines of the paragraph (without the spaces that hang over their end). */
  done: string[];
  /** Text der laufenden Zeile ohne überhängende Leerzeichen. */
  line: string;
}

/** Ein Stück, das allein nicht passt, Zeichen für Zeichen auf neue Zeilen verteilen (overflow-wrap: break-word). */
function splitChars(piece: string, width: number, measure: MeasureText, st: LineState): void {
  let cur = '';
  for (const ch of Array.from(piece)) {
    if (cur === '' || measure(cur + ch) <= width + EPSILON) cur += ch;
    else {
      st.done.push(cur);
      cur = ch;
    }
  }
  st.line = cur;
}

/** Zeilen eines Absatzes (ohne Zeilenvorschub), each as the text drawn on it. */
function paragraphLines(text: string, width: number, measure: MeasureText, out: string[], field = false): void {
  const st: LineState = { done: out, line: '' };
  let pending = ''; // Leerzeichen seit dem letzten Stück
  for (const token of text.split(/( +)/)) {
    if (token === '') continue;
    if (token[0] === ' ') {
      pending += token;
      continue;
    }
    for (const piece of wordPieces(token, field)) {
      if (st.line === '' && pending === '') {
        if (measure(piece) <= width + EPSILON) st.line = piece;
        else splitChars(piece, width, measure, st);
      } else {
        const candidate = st.line + pending + piece;
        if (measure(candidate) <= width + EPSILON) st.line = candidate;
        else {
          // Umbruch an der Stelle davor; die Leerzeichen hängen an der alten Zeile über
          st.done.push(st.line);
          if (measure(piece) <= width + EPSILON) st.line = piece;
          else splitChars(piece, width, measure, st);
        }
      }
      pending = '';
    }
  }
  out.push(st.line);
}

/**
 * The lines `text` takes at `width` px, each as the text drawn on it (without the spaces hanging over its end) – THE wrap of this
 * module: wrapLineCount counts these lines, so the height of a card and the line rectangles of its title (r13-u4, U-E8: a press
 * „genau auf den Text“, core/layout/titlePress) come from the same computation. At least one line (an empty text is one empty line).
 * `field` (r14-kt): as a field wraps it (wordPieces).
 */
export function wrapLines(text: string, width: number, measure: MeasureText, field = false): string[] {
  if (!(width > 0)) return text.split('\n').map(drawnLine);
  const out: string[] = [];
  const m = isMarked(text) ? drawnMeasure(measure) : measure;
  for (const paragraph of text.split('\n')) paragraphLines(paragraph, width, m, out, field);
  // r13-si1: each line as it is drawn – a soft hyphen at its end as the hyphen glyph, the others gone
  return m === measure ? out : out.map(drawnLine);
}

/** Zeilen, die `text` bei `width` px belegt (mindestens 1); `field`: as a field wraps it. */
export function wrapLineCount(text: string, width: number, measure: MeasureText, field = false): number {
  return Math.max(1, wrapLines(text, width, measure, field).length);
}

/**
 * r14-kt (KE2): does a field show `text` in the same lines as the element draws `shown` (the same text with its soft hyphens and
 * break marks)? Then the field stands as it is; else its text jumps when it opens, and the drawn title is laid over it
 * (ui/common/titleLayer). A line that ends in a hyphen glyph is another line than the same letters without one.
 */
export function sameWrap(text: string, shown: string, width: number, measure: MeasureText): boolean {
  const drawn = wrapLines(shown, width, measure);
  const plain = wrapLines(text, width, measure, true);
  return drawn.length === plain.length && drawn.every((line, i) => line === plain[i]);
}

/** Visible characters of drawn lines: spaces not counted, nor the hyphen glyph a soft hyphen draws at a line's end. */
function shownChars(lines: readonly string[], hyphenated: boolean): number {
  let n = 0;
  for (const line of lines) {
    const chars = Array.from(line.replace(/\s+/g, ''));
    n += hyphenated && chars[chars.length - 1] === HYPHEN_GLYPH ? chars.length - 1 : chars.length;
  }
  return n;
}

/**
 * Does the text with soft hyphens (`hyphenated`, core/layout/hyphenation prepareText) show no fewer characters than `plain` in the
 * first `lines` lines at `width` (r13-si1 SI-E2, R13-SI1-B2: a calendar block shows only that many and cuts the rest with „…“)?
 * True when it fits them altogether; else the visible characters of both are compared – syllable breaks may pack the lines
 * emptier than breaks between any two letters, and then the plain text shows more.
 */
export function hyphenationKeepsText(plain: string, hyphenated: string, width: number, lines: number, measure: MeasureText): boolean {
  const withHyphens = wrapLines(hyphenated, width, measure);
  if (withHyphens.length <= lines) return true;
  // Sammelrunde Los 1.0.2-B (R14-KA1-B11, Robin N222 „brutale Schlitzer“): where the plain text breaks a word between two letters
  // between its shown lines („Präsentati / on“) and the syllables do not, the syllables win even with fewer characters – the card
  // shows the whole title; a word torn without its hyphen does not read
  if (breaksInsideWord(plain, width, measure, lines) && !breaksInsideWord(hyphenated, width, measure, lines)) return true;
  return shownChars(withHyphens.slice(0, lines), true) >= shownChars(wrapLines(plain, width, measure).slice(0, lines), false);
}

/**
 * Does `text` (with or without soft hyphens) wrapped at `width` break a word between two letters or digits without a hyphen
 * between two of its first `lines` lines (R14-KA1-B11)? A break at a soft hyphen (the line ends with the hyphen glyph), after a
 * dash or at a space is none; the end of the last shown line is not looked at (there the view cuts with „…“).
 */
export function breaksInsideWord(text: string, width: number, measure: MeasureText, lines: number): boolean {
  const drawn = wrapLines(text, width, measure);
  const flat = unmarked(text);
  const last = Math.min(Math.floor(lines), drawn.length) - 1;
  let at = 0;
  for (let i = 0; i < last; i++) {
    while (at < flat.length && /\s/.test(flat[at])) at++;
    const line = drawn[i];
    if (flat.startsWith(line, at)) {
      at += line.length;
      const end = Array.from(line).pop() ?? '';
      if (ALNUM.test(end) && at < flat.length && ALNUM.test(flat[at])) return true;
    } else if (line.endsWith(HYPHEN_GLYPH) && flat.startsWith(line.slice(0, -HYPHEN_GLYPH.length), at)) {
      at += line.length - HYPHEN_GLYPH.length; // broken at a soft hyphen: drawn with its hyphen
    } else return false; // not aligned (cannot happen for wrapLines' own lines): say nothing
  }
  return false;
}

/**
 * Lines of `text` at `width` px broken ONLY between words (r13-u2, R13-U2-B4: a narrow block in the calendar's hour grid – there
 * `overflow-wrap: break-word` left one or two letters per line, „P/a/r/al/le/l“). The break points of wrapLineCount (spaces, after
 * a dash before a letter or digit), but a piece wider than the line never breaks inside: it stands alone on its line, and the view
 * cuts that line with „…“. Line feeds force a new line. Returns the lines' texts without the spaces around them.
 */
export function wordBoundaryLines(text: string, width: number, measure: MeasureText): string[] {
  return boundaryLines(text, width, measure);
}

/**
 * r14-ka1 (requirement 6, Woche am Handy: about 49 px a day): lines of a text with soft hyphens (core/layout/hyphenation prepareText,
 * fit `wraps`) broken only at its words and syllables – as wordBoundaryLines, the soft hyphens are break points too, and a line that
 * ends at one draws the hyphen glyph (drawnLine). A syllable wider than the line starts a line of its own, the view cuts that line
 * with „…“ – never a break between two letters without a hyphen. Nachbesserung (R14-KA1-G2, Robin N222 „brutale Schlitzer“): that
 * line takes the rest of its word (up to a dash, plain: the view shows as much of it as fits) and the next line begins with the
 * next word – the rest of a cut word on the next line read as a second fragment („W… / nu…“ for „Wohnung putzen“).
 * Returns the lines as drawn.
 */
export function syllableLines(hyphenated: string, width: number, measure: MeasureText): string[] {
  return boundaryLines(hyphenated, width, drawnMeasure(measure), true).map(drawnLine);
}

/**
 * The rows a narrow day's block draws of its syllable lines (r14-ka1, requirement 6): the first `maxRows`; where more follow, the
 * last row says so – with its hyphen where it ends at a syllable („An-“), else with „…“ where that has room. Nachbesserung
 * (R14-KA1-G2): a row that fits but leaves no room for „…“ is drawn whole – „tour…“ in 30 px showed „to…“, a fragment; the block
 * cuts its title anyway and the card shows it whole. A row wider than its line stays as it is (the view cuts it with „…“).
 */
export function syllableRowsShown(lines: readonly string[], maxRows: number, width: number, measure: MeasureText): string[] {
  const rows = lines.slice(0, Math.max(1, Math.floor(maxRows)));
  if (lines.length <= rows.length) return rows;
  const last = rows[rows.length - 1];
  if (last.endsWith(HYPHEN_GLYPH) || last.endsWith('-') || measure(last) > width + EPSILON || measure(`${last}…`) > width + EPSILON) return rows;
  return [...rows.slice(0, -1), `${last}…`];
}

/**
 * The text a view of `lines` lines draws of a title with soft hyphens that those lines cut (Sammelrunde Los 1.0.2-C,
 * R14-SCHLUSS-B-P1): where its last shown line ends at a soft hyphen, the view's own „…“ came after the hyphen („hauptbe-…“,
 * „fahrts-…“). Then the lines before it stay as the wrap breaks them (their soft hyphens kept, the view breaks them the same) and
 * the last one loses its hyphen and its soft hyphens and ends with „…“, characters cut from its end until that fits `width`.
 * Else – the text fits its lines, or its last shown line ends at a space, a dash or inside a word – the text as it is (the view
 * cuts it with its own „…“). Line feeds count as in wrapLines.
 */
export function cutAtSyllableEnd(hyphenated: string, width: number, lines: number, measure: MeasureText): string {
  const shown = Math.floor(lines);
  if (!(width > 0) || shown < 1 || !hyphenated.includes(SOFT_HYPHEN)) return hyphenated;
  const raw: string[] = [];
  const m = drawnMeasure(measure);
  for (const paragraph of hyphenated.split('\n')) paragraphLines(paragraph, width, m, raw);
  if (raw.length <= shown) return hyphenated;
  const last = raw[shown - 1];
  if (!last.endsWith(SOFT_HYPHEN)) return hyphenated;
  // where the last shown line begins in the text: the lines before it, the spaces and line feeds between them skipped
  let at = 0;
  for (let i = 0; i < shown; i++) {
    while (at < hyphenated.length && (hyphenated[at] === ' ' || hyphenated[at] === '\n')) at++;
    if (i === shown - 1) break;
    if (!hyphenated.startsWith(raw[i], at)) return hyphenated; // not aligned (cannot happen for paragraphLines' own lines)
    at += raw[i].length;
  }
  if (!hyphenated.startsWith(last, at)) return hyphenated;
  const chars = Array.from(unmarked(last));
  while (chars.length > 1 && measure(`${chars.join('')}…`) > width + EPSILON) chars.pop();
  const end = chars.join('').replace(/[\s\-‐–—]+$/u, '');
  if (!end) return hyphenated;
  return `${hyphenated.slice(0, at)}${end}…`;
}

/** A piece ends at a dash, a „/“ or a break mark of the text (not at a soft hyphen): what follows it is a word of its own („Team-“ | „Runde“). */
function endsAtDash(piece: string): boolean {
  const last = piece[piece.length - 1];
  return last !== undefined && last !== SOFT_HYPHEN && (last === '/' || last === BREAK_MARK || BREAK_AFTER.has(last));
}

function boundaryLines(text: string, width: number, measure: MeasureText, cutWordWhole = false): string[] {
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    let pending = '';
    for (const token of paragraph.split(/( +)/)) {
      if (token === '') continue;
      if (token[0] === ' ') {
        pending += token;
        continue;
      }
      const pieces = wordPieces(token);
      for (let k = 0; k < pieces.length; k++) {
        const piece = pieces[k];
        if (line === '') line = piece;
        else if (measure(line + pending + piece) <= width + EPSILON) line += pending + piece;
        else {
          out.push(line);
          line = piece;
        }
        pending = '';
        if (cutWordWhole && line === piece && !endsAtDash(piece) && measure(piece) > width + EPSILON) {
          // the syllable alone is wider than the line: the line holds the word's rest up to its next dash, its syllables plain
          let end = k + 1;
          while (end < pieces.length && !endsAtDash(pieces[end - 1])) end++;
          line = pieces.slice(k, end).join('').split(SOFT_HYPHEN).join('');
          k = end - 1;
        }
      }
    }
    out.push(line);
  }
  return out;
}
