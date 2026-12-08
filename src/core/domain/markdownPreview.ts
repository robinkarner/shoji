// The rows a preview shows (r12fs/fs10 requirement 1; analysis vorschau-pinnwand.md (a) §3): the first rows of a Markdown text
// with their marks – text, heading, bullet, number, open and done checkbox, table row; depth ≤ 2 – computed once per save in
// metaOf and stored as one string in `document_meta` (META_FORMAT 2), so a card or a library row decodes at most 240 characters
// and never reads the text. Besides: the one-line form of the library and the picker, the rows without the title (one rule for
// card, library and picker – W19, FS-E14), the plain lines (copy, estimate) and the line budget of a card. Pure TypeScript.
//
// Stored form (encodePreview): rows separated by `\n`; marks as prefixes `# `, `• `, `<label> ` (`1. `, `2) `), `☐ `, `☑ `; table
// cells separated by `\t`; depth as two spaces per level in front; a text row that would read as a mark starts with `\`. Readable
// while debugging, and an older app that reads such a row shows line breaks only.

import { FENCE_RE, HEADING_RE, inlinePlain, isRule } from './markdownBlocks';
import { listRole, newListState } from './markdownLists';
import type { DocumentMeta } from './types';

export type PreviewMark = 'text' | 'heading' | 'bullet' | 'number' | 'open' | 'done' | 'table';
export type PreviewDepth = 0 | 1 | 2;

export interface PreviewRow {
  mark: PreviewMark;
  /** The row's plain text (a table row: its cells joined by „ · “). */
  text: string;
  /** A table row's cells (never empty ones). */
  cells?: string[];
  /** A numbered row's label as written (`1.`, `2)`). */
  label?: string;
  /** Nesting of a list row (0–2); other rows 0. */
  depth: PreviewDepth;
}

/** Rows stored (a card shows up to 8 lines; the fallback at the full level until the text is there). */
export const PREVIEW_ROWS = 8;
/** Characters of one row (one long paragraph ≈ 3 lines on a 360-px card). */
export const PREVIEW_ROW_CHARS = 120;
/** Characters of the whole stored preview (encodePreview), marks included. */
export const PREVIEW_CHARS = 240;
/** Lines a card's preview shows at least (its frame may be lower: the frame clips). */
export const PREVIEW_MIN_LINES = 3;
/** Format of DocumentMeta.preview: 2 = rows with marks (this file); 1 = the old one-line plain text. */
export const META_FORMAT = 2;

const ELLIPSIS = '…';
/** The last row cut to the rest of the budget keeps at least this many characters, else it is left out. */
const MIN_CUT_CHARS = 8;
/**
 * A checkbox, read only on a line listRole takes as an item – the rule of listTaskItems (markdownTasks.ts, R13-G16-B3), so the
 * preview's boxes are the reader's and the toggle's tasks.
 */
const TASK_RE = /^(\s*)(?:[-*+]|\d+[.)])\s+\[([ xX])\](?:\s+(.*)|)$/;
const BULLET_RE = /^(\s*)[-*+]\s+(.*)$/;
const NUMBER_RE = /^(\s*)(\d{1,9})([.)])\s+(.*)$/;
const QUOTE_RE = /^\s*(?:>\s?)+/;
const LIST_MARK_RE = /^(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\](?:\s+|$))?/;
/** Setext underlines: the paragraph line above is a heading. */
const SETEXT_RE = /^ {0,3}(?:=+|-+)[ \t]*$/;
/** A text row that would be read as a mark (or as an escape) when decoded gets a leading `\`. */
const AMBIGUOUS_RE = /^(?:# |• |☐ |☑ |\d{1,9}[.)] |\\)/;
const DECODE_NUMBER_RE = /^(\d{1,9}[.)]) (.*)$/;

/** Code points of `s` cut to `max` with „…“ (never a split surrogate pair). */
function cut(s: string, max: number): string {
  const chars = Array.from(s);
  if (chars.length <= max) return s;
  if (max <= 1) return max === 1 ? ELLIPSIS : '';
  return `${chars.slice(0, max - 1).join('').trimEnd()}${ELLIPSIS}`;
}

const length = (s: string) => Array.from(s).length;
/** One line of row text: tabs and runs of spaces as one space, trimmed (rows never carry `\t` or `\n`). */
const flat = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Cells of a table line (`| a | b |`), inline markers removed, empty cells dropped; `\|` stays a pipe inside a cell. */
function tableCells(line: string): string[] {
  const t = line.trim().replace(/\\\|/g, '\u0000');
  return t
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => flat(inlinePlain(c.replace(/\u0000/g, '\\|'))))
    .filter(Boolean);
}

/** Cells that fit `max` characters joined by „ · “ (the last one kept cut with „…“). */
function fitCells(cells: readonly string[], max: number): string[] {
  const out: string[] = [];
  let used = 0;
  for (const c of cells) {
    const sep = out.length ? 3 : 0;
    const room = max - used - sep;
    if (room <= 0) break;
    const shown = cut(c, room);
    if (!shown) break;
    out.push(shown);
    used += sep + length(shown);
    if (shown !== c) break;
  }
  return out;
}

function tableRow(cells: string[]): PreviewRow {
  return { mark: 'table', text: cells.join(' · '), cells, depth: 0 };
}

/** A row cut to `max` characters of its own text (a table row: of its joined cells). */
function cutRow(row: PreviewRow, max: number): PreviewRow {
  if (row.mark === 'table') return tableRow(fitCells(row.cells ?? [], max));
  return { ...row, text: cut(row.text, max) };
}

const clampDepth = (n: number): PreviewDepth => (n <= 0 ? 0 : n === 1 ? 1 : 2);

/**
 * The first rows of `markdown` (requirement 1): headings, checkboxes (the rule of listTaskItems), bullets, numbered rows with
 * their label, table rows with their cells (the header row too – it gives the cells their sense), quotes and paragraphs as text,
 * code lines as text; rule lines (`---`, `| --- |`), fence lines and empty lines dropped; a Setext underline makes the line
 * above a heading. Depth of a list row as the reader nests it (markdownLists.ts, 0–2). Each row at most
 * PREVIEW_ROW_CHARS, at most PREVIEW_ROWS rows, and the stored form (encodePreview) at most PREVIEW_CHARS. Lazy: stops at the
 * budget and never splits the rest of a 200-kB text.
 */
export function previewRowsOf(markdown: string): PreviewRow[] {
  const rows: PreviewRow[] = [];
  let used = 0; // characters of the stored form so far
  let fence = '';
  // r13-g16 (requirement 3): the list structure the reader reads (CommonMark like md4c: a sub-item reaches its parent's content
  // column – under „1. “ three columns, not two), the same rule as the editor's Tab
  const lists = newListState();
  let lineNo = 0;
  let paragraphRow = -1; // index of the text row from the line just above (a Setext underline turns it into a heading)
  let start = 0;

  /** Adds a row if the budget allows (the last one cut to the rest of it); false = the budget is used up. */
  const add = (raw: PreviewRow): boolean => {
    const row = cutRow(raw, PREVIEW_ROW_CHARS);
    if (!row.text) return true;
    const sep = rows.length ? 1 : 0;
    const room = PREVIEW_CHARS - used - sep;
    let shown = row;
    let enc = encodeRow(row);
    if (enc.length > room) {
      // the rest of the budget: the row's text gets what its marks leave (a table row: one tab more than its cells need)
      const marks = row.mark === 'table' ? 1 : enc.length - row.text.length;
      if (room - marks < MIN_CUT_CHARS) return false;
      shown = cutRow(row, room - marks);
      enc = encodeRow(shown);
      if (!shown.text || enc.length > room) return false;
    }
    rows.push(shown);
    used += sep + enc.length;
    return shown === row && rows.length < PREVIEW_ROWS;
  };

  while (start <= markdown.length) {
    let end = markdown.indexOf('\n', start);
    if (end < 0) end = markdown.length;
    const raw = markdown.charCodeAt(end - 1) === 13 ? markdown.slice(start, end - 1) : markdown.slice(start, end);
    start = end + 1;
    const role = listRole(lists, raw, lineNo++);
    const f = FENCE_RE.exec(raw);
    if (fence) {
      if (f && f[1] === fence) fence = '';
      else if (raw.trim() && !add({ mark: 'text', text: flat(raw), depth: 0 })) break;
      paragraphRow = -1;
      continue;
    }
    if (f) {
      fence = f[1];
      paragraphRow = -1;
      continue;
    }
    if (!raw.trim()) {
      paragraphRow = -1;
      continue;
    }
    if (paragraphRow >= 0 && paragraphRow === rows.length - 1 && SETEXT_RE.test(raw)) {
      rows[paragraphRow] = { ...rows[paragraphRow], mark: 'heading' };
      paragraphRow = -1;
      continue;
    }
    paragraphRow = -1;
    if (isRule(raw)) continue;

    // a line that only looks like an item (a lazy line, code, an ordered list after a paragraph not from 1) reads as text
    const item = role.kind === 'item';
    const task = item ? TASK_RE.exec(raw) : null;
    const bullet = item && !task ? BULLET_RE.exec(raw) : null;
    const number = item && !task && !bullet ? NUMBER_RE.exec(raw) : null;
    const depth: PreviewDepth = item ? clampDepth(role.depth) : 0;

    let ok: boolean;
    if (task) ok = add({ mark: task[2] === ' ' ? 'open' : 'done', text: flat(inlinePlain(task[3] ?? '')), depth });
    else if (bullet) ok = add({ mark: 'bullet', text: flat(inlinePlain(bullet[2])), depth });
    else if (number) ok = add({ mark: 'number', label: `${number[2]}${number[3]}`, text: flat(inlinePlain(number[4])), depth });
    else {
      const h = HEADING_RE.exec(raw);
      if (h) ok = add({ mark: 'heading', text: flat(inlinePlain(h[2])), depth: 0 });
      else if (raw.trim().startsWith('|')) {
        const cells = tableCells(raw);
        ok = cells.length ? add(tableRow(cells)) : true;
      } else {
        const quoted = QUOTE_RE.test(raw);
        const s = quoted ? raw.replace(QUOTE_RE, '').replace(LIST_MARK_RE, '') : raw;
        const before = rows.length;
        ok = add({ mark: 'text', text: flat(inlinePlain(s)), depth: 0 });
        if (!quoted && rows.length > before) paragraphRow = rows.length - 1;
      }
    }
    if (!ok) break;
  }
  return rows;
}

/** One row in the stored form. */
function encodeRow(row: PreviewRow): string {
  const indent = row.mark === 'bullet' || row.mark === 'number' || row.mark === 'open' || row.mark === 'done' ? '  '.repeat(row.depth) : '';
  switch (row.mark) {
    case 'heading':
      return `# ${row.text}`;
    case 'bullet':
      return `${indent}• ${row.text}`;
    case 'number':
      return `${indent}${row.label ?? '1.'} ${row.text}`;
    case 'open':
      return `${indent}☐ ${row.text}`;
    case 'done':
      return `${indent}☑ ${row.text}`;
    case 'table': {
      const cells = row.cells ?? [];
      // one cell still needs a tab, or it would read as text
      return cells.length === 1 ? `${cells[0]}\t` : cells.join('\t');
    }
    default:
      return AMBIGUOUS_RE.test(row.text) || row.text.startsWith(' ') ? `\\${row.text}` : row.text;
  }
}

/** The rows as the one string of `document_meta.preview`. */
export function encodePreview(rows: readonly PreviewRow[]): string {
  return rows.map(encodeRow).join('\n');
}

/** The rows of a stored preview; an old one-line preview (format 1) reads as one text row. */
export function decodePreview(stored: string): PreviewRow[] {
  if (!stored) return [];
  const rows: PreviewRow[] = [];
  for (const line of stored.split('\n')) {
    if (!line) continue;
    if (line.includes('\t')) {
      const cells = line.split('\t').filter(Boolean);
      if (cells.length) rows.push(tableRow(cells));
      continue;
    }
    if (line.startsWith('\\')) {
      rows.push({ mark: 'text', text: line.slice(1), depth: 0 });
      continue;
    }
    if (line.startsWith('# ')) {
      rows.push({ mark: 'heading', text: line.slice(2), depth: 0 });
      continue;
    }
    let rest = line;
    let level = 0;
    while (rest.startsWith('  ') && level < 2) {
      rest = rest.slice(2);
      level++;
    }
    const depth = clampDepth(level);
    if (rest.startsWith('• ')) rows.push({ mark: 'bullet', text: rest.slice(2), depth });
    else if (rest.startsWith('☐ ')) rows.push({ mark: 'open', text: rest.slice(2), depth });
    else if (rest.startsWith('☑ ')) rows.push({ mark: 'done', text: rest.slice(2), depth });
    else {
      const n = DECODE_NUMBER_RE.exec(rest);
      if (n) rows.push({ mark: 'number', label: n[1], text: n[2], depth });
      else rows.push({ mark: 'text', text: line.trim(), depth: 0 });
    }
  }
  return rows;
}

/** Number of rows of a stored preview without decoding it (the estimate while a card's width is dragged). */
export function previewRowCount(stored: string): number {
  if (!stored) return 0;
  let n = 1;
  for (let i = stored.indexOf('\n'); i >= 0; i = stored.indexOf('\n', i + 1)) n++;
  return n;
}

/** A row's text as plain text: a table row's cells joined by two spaces – the form of plainTextOf (search, display title). */
export function rowPlain(row: PreviewRow): string {
  return row.mark === 'table' ? (row.cells ?? []).join('  ') : row.text;
}

/** The rows as plain lines without marks (copy while the text is not loaded, the height estimate). */
export function previewPlainText(rows: readonly PreviewRow[]): string {
  return rows.map(rowPlain).join('\n');
}

/**
 * The rows after the title (W19: a preview shows the title once – card, library and picker): the first row goes when its text is
 * the display title; a derived title cut with „…“ takes the start of the first row, which then goes on where the title stopped.
 * „Rezept“ does not take „Rezepte“: only the whole title counts.
 */
export function previewBody(meta: Pick<DocumentMeta, 'title' | 'ownTitle' | 'preview'>): PreviewRow[] {
  const rows = decodePreview(meta.preview);
  if (!rows.length || !meta.title) return rows;
  // both sides as one line: a row is stored flat, a display title keeps runs of spaces and tabs (FS10-PINNWAND-B1)
  const first = flat(rowPlain(rows[0]));
  if (first === flat(meta.title)) return rows.slice(1);
  const cutTitle = meta.title.endsWith(ELLIPSIS) && !meta.ownTitle.trim();
  if (!cutTitle) return rows;
  const shown = flat(meta.title.slice(0, -ELLIPSIS.length));
  if (!shown || !first.startsWith(shown)) return rows;
  const rest = rows[0].mark === 'table' ? '' : first.slice(shown.length).trimStart();
  return rest ? [{ ...rows[0], text: rest }, ...rows.slice(1)] : rows.slice(1);
}

/** One line for the library and the picker: the rows without marks joined by „ · “, a table row's cells by „, “. */
export function previewOneLine(rows: readonly PreviewRow[]): string {
  const parts: string[] = [];
  for (const r of rows) {
    const t = r.mark === 'table' ? (r.cells ?? []).join(', ') : r.text;
    if (t) parts.push(t);
  }
  return parts.join(' · ');
}

/**
 * The rows that fit `maxLines` lines of a card (requirement 3): a list, checkbox or table row takes one line, a text or a heading
 * as many as its length needs at `charsPerLine` (at most what is left); stops when the lines are used up.
 */
export function fitPreviewRows(rows: readonly PreviewRow[], maxLines: number, charsPerLine: number): { row: PreviewRow; lines: number }[] {
  const out: { row: PreviewRow; lines: number }[] = [];
  let left = Math.floor(maxLines);
  const per = Math.max(1, Math.floor(charsPerLine));
  for (const row of rows) {
    if (left <= 0) break;
    const lines = row.mark === 'text' || row.mark === 'heading' ? Math.min(left, Math.max(1, Math.ceil(length(row.text) / per))) : 1;
    out.push({ row, lines });
    left -= lines;
  }
  return out;
}

/**
 * Lines of a card's preview from its frame (requirement 3: „Zeilenbudget aus der Rahmenhöhe (3–8)“): what fits below the head and
 * the padding at `lineHeight`, at least PREVIEW_MIN_LINES, at most PREVIEW_ROWS. The frame keeps its world height over every zoom
 * step, so the preview fills it instead of leaving it empty below three lines.
 */
export function previewLineBudget(frameHeight: number, chrome: number, lineHeight: number): number {
  const fit = Number.isFinite(frameHeight) && lineHeight > 0 ? Math.floor((frameHeight - chrome) / lineHeight) : PREVIEW_MIN_LINES;
  return Math.min(PREVIEW_ROWS, Math.max(PREVIEW_MIN_LINES, fit));
}

/** A line that opens a list item, a quote or a fence: never taken as the title line (a task's index would shift). */
const NOT_TITLE_LINE_RE = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)|^ {0,3}(?:>|```|~~~)/;

/** The opener of an ATX heading line up to its content (HEADING_RE's `#` run and the spaces after it). */
const HEADING_OPEN_RE = /^\s{0,3}#{1,6}\s+/;
/** Characters of a line's source scanned for the end of a cut title's plain prefix (inline marks make it longer than its plain text). */
const PREFIX_SCAN_EXTRA = 200;
/**
 * A line start that opens a block of its own (CommonMark): ATX heading, quote, fence, bullet item (a task too), thematic break,
 * HTML block, link reference definition. A numbered item is NUMBER_OPEN_RE.
 */
const BLOCK_OPEN_RE = /^(?:#{1,6}(?:[ \t]|$)|>|```|~~~|[-*+](?:[ \t]|$)|([-*_])(?:[ \t]*\1){2,}[ \t]*$|<(?:[A-Za-z][A-Za-z0-9-]*(?:[\s/>]|$)|[/!?])|\[[^\]]*\]:)/;
/** A numbered item's opener (group 1 = its number; the delimiter follows). */
const NUMBER_OPEN_RE = /^(\d{1,9})[.)](?:[ \t]|$)/;

/**
 * The rest of a cut title's line as paragraph text, as previewBody keeps it a text row (NACHTRAG-FS-B1): where it would open a
 * block at the start of its line – a list item or task (the reader's task indexes would shift), a heading, a quote, a fence … – its
 * mark gets a backslash (a CommonMark escape: the reader shows the character, the line stays a paragraph); a numbered item's
 * delimiter (`24\.`). Anything else stays as it is.
 */
function asParagraphText(rest: string): string {
  const n = NUMBER_OPEN_RE.exec(rest);
  if (n) return `${n[1]}\\${rest.slice(n[1].length)}`;
  return BLOCK_OPEN_RE.test(rest) ? `\\${rest}` : rest;
}

/**
 * Where in `source` (one line's content, its inline marks still in it) the plain text `prefix` ends: the shortest start of the
 * source whose plain text (inlinePlain, runs of spaces as one) is `prefix`; -1 when there is none – the cut falls inside an
 * inline mark (`**sehr wi…`) or the line does not begin with it.
 */
function plainPrefixEnd(source: string, prefix: string): number {
  if (!flat(inlinePlain(source)).startsWith(prefix)) return -1;
  const last = Math.min(source.length, 2 * prefix.length + PREFIX_SCAN_EXTRA);
  // the plain text is never longer than its source: start at the prefix's length
  for (let i = prefix.length; i <= last; i++) if (flat(inlinePlain(source.slice(0, i))) === prefix) return i;
  return -1;
}

/**
 * The text a pinboard card shows at its full level without what its head shows already (W19, FS-E14 – a preview shows the title
 * once, also where it shows the whole text; the rule of previewBody): the first non-empty line goes when, without its heading
 * marks and inline marks, it reads as the display title – own or derived, runs of spaces and tabs as one (FS10-PINNWAND-B1) –
 * and with a Setext underline below it that line too. A derived title cut with „…“ takes the start of that line: the line stays
 * with its marks and goes on where the title stopped (unless the cut falls inside an inline mark – then the text stays whole), as
 * paragraph text even where its rest begins with a block mark (asParagraphText).
 * A list item, a quote or a fence never counts (the reader's task indexes stay those of the text). Anything else stays as it is.
 */
export function withoutTitleLine(markdown: string, meta: Pick<DocumentMeta, 'title' | 'ownTitle'>): string {
  const { title } = meta;
  if (!title.trim()) return markdown;
  const lines = markdown.split('\n');
  const first = lines.findIndex((l) => l.trim() !== '');
  if (first < 0 || NOT_TITLE_LINE_RE.test(lines[first])) return markdown;
  const line = lines[first];
  const h = HEADING_RE.exec(line);
  if (flat(inlinePlain(h ? h[2] : line)) === flat(title)) {
    const underline = !h && first + 1 < lines.length && SETEXT_RE.test(lines[first + 1]) ? 1 : 0;
    return lines.slice(first + 1 + underline).join('\n');
  }
  // a derived title cut with „…“: the line goes on where the title stopped (as previewBody's first row)
  if (!title.endsWith(ELLIPSIS) || meta.ownTitle.trim()) return markdown;
  const shown = flat(title.slice(0, -ELLIPSIS.length));
  const lead = h ? (HEADING_OPEN_RE.exec(line)?.[0] ?? '') : '';
  const end = shown ? plainPrefixEnd(line.slice(lead.length), shown) : -1;
  if (end < 0) return markdown;
  // the title is cut, so its line is longer: something is always left; in a heading it stays heading text, else paragraph text
  const rest = line.slice(lead.length + end).replace(/^[ \t]+/, '');
  lines[first] = h ? lead + rest : asParagraphText(rest);
  return lines.join('\n');
}
