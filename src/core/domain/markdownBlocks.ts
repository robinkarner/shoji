// Markdown as blocks and as plain text (r12c/p15b requirement 4): the reader's fallback parser (moved here from
// src/ui/inspector/MarkdownReader.tsx) and the plain text that previews, display titles and the search use. Pure TypeScript.
// The plain text is line-based: one plain line per Markdown line outside a code fence (code lines as they are), block markers
// (heading, quote, list, checkbox, table pipes) and inline markers (strong, emphasis, code, links, strikethrough, escapes)
// removed; rule lines (`---`, `| --- |`) and fence lines dropped.

import { listTaskItems, type TaskItem } from './markdownTasks';

export type FallbackBlock =
  | { kind: 'text'; text: string }
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'task'; task: TaskItem };

/** A code fence line (group 1 = the marker); also read by the import's heading search (markdownImport.ts). */
export const FENCE_RE = /^\s*(```|~~~)/;
/** An ATX heading (group 1 = the hashes, group 2 = the text); also read by the preview rows (markdownPreview.ts). */
export const HEADING_RE = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
/** A thematic break: `---`, `***`, `___`, spaced or not. */
const BREAK_RE = /^\s*(?:[-*_]\s*){3,}$/;
/** A thematic break or a table's delimiter row (`| --- | :-: |`: pipes, dashes, colons and spaces only, with a pipe and a dash). */
export const isRule = (line: string) => BREAK_RE.test(line) || (line.includes('|') && line.includes('-') && /^[\s|:-]+$/.test(line));
const LIST_MARK_RE = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\](?:\s+|$))?/;

/** Inline markers that disturb as raw text (strong, code, links); single stars stay (ambiguous) – the reader's fallback. */
export function plainInline(line: string): string {
  return line
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^(\s*)[-*+]\s+/, '$1• ')
    .replace(/^\s*>\s?/, '');
}

/** Lines grouped into blocks for the fallback reader. Checklist lines come from listTaskItems – the same count as toggleTaskItem. */
export function fallbackBlocks(markdown: string): FallbackBlock[] {
  const lines = markdown.split(/\r?\n/);
  const tasksByLine = new Map(listTaskItems(markdown).map((t) => [t.line, t]));
  const blocks: FallbackBlock[] = [];
  let para: string[] = [];
  let code: string[] | null = null;
  let fence = '';
  const flushPara = () => {
    if (para.length) blocks.push({ kind: 'text', text: para.join('\n') });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const f = FENCE_RE.exec(line);
    if (code) {
      if (f && f[1] === fence) {
        blocks.push({ kind: 'code', text: code.join('\n') });
        code = null;
      } else code.push(line);
      continue;
    }
    if (f) {
      flushPara();
      code = [];
      fence = f[1];
      continue;
    }
    const task = tasksByLine.get(i);
    if (task) {
      flushPara();
      blocks.push({ kind: 'task', task });
      continue;
    }
    const h = HEADING_RE.exec(line);
    if (h) {
      flushPara();
      blocks.push({ kind: 'heading', level: h[1].length, text: plainInline(h[2]) });
      continue;
    }
    if (!line.trim()) {
      flushPara();
      continue;
    }
    para.push(plainInline(line));
  }
  if (code) blocks.push({ kind: 'code', text: code.join('\n') }); // an open fence runs to the end
  flushPara();
  return blocks;
}

/** One Markdown line outside a fence as plain text (trimmed). */
function plainLine(line: string): string {
  const h = HEADING_RE.exec(line);
  let s = h ? h[2] : line;
  s = s.replace(/^\s*(?:>\s?)+/, '').replace(LIST_MARK_RE, '');
  const t = s.trim();
  if (t.startsWith('|')) s = t.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()).filter(Boolean).join('  ');
  return inlinePlain(s);
}

/**
 * The inline markers of one line removed (links, code, strong, emphasis, strikethrough, escapes), trimmed – the part of the plain
 * text after the block markers are gone; also read by the preview rows (markdownPreview.ts).
 */
export function inlinePlain(s: string): string {
  return s
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/(^|[\s(])[*_](\S(?:[^*_]*?\S)?)[*_](?=[\s).,;:!?]|$)/g, '$1$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, '$1')
    .trim();
}

/**
 * Walks the plain lines of `markdown` in order (code lines as they are, fence and rule lines dropped) until `visit` returns
 * false. Splits lazily: a caller that needs only the first lines never touches the rest of a 200-kB text.
 */
function eachPlainLine(markdown: string, visit: (line: string) => boolean | void): void {
  let fence = '';
  let start = 0;
  while (start <= markdown.length) {
    let end = markdown.indexOf('\n', start);
    if (end < 0) end = markdown.length;
    const raw = markdown.charCodeAt(end - 1) === 13 ? markdown.slice(start, end - 1) : markdown.slice(start, end);
    start = end + 1;
    const f = FENCE_RE.exec(raw);
    if (fence) {
      if (f && f[1] === fence) fence = '';
      else if (visit(raw) === false) return;
      continue;
    }
    if (f) {
      fence = f[1];
      continue;
    }
    if (isRule(raw)) continue;
    if (visit(plainLine(raw)) === false) return;
  }
}

/** The whole text as plain text, one line per Markdown line (search index, r12c/p15b requirement 3). */
export function plainTextOf(markdown: string): string {
  const out: string[] = [];
  eachPlainLine(markdown, (line) => {
    out.push(line);
  });
  return out.join('\n');
}

/** The first `n` non-empty plain lines (library rows, chips). */
export function previewLines(markdown: string, n: number): string[] {
  const out: string[] = [];
  if (n <= 0) return out;
  eachPlainLine(markdown, (line) => {
    const t = line.trim();
    if (t) out.push(t);
    return out.length < n;
  });
  return out;
}

/** An ATX heading opener (CommonMark: up to 3 spaces, 1–6 `#`, then a space, a tab or the end of the line). */
const ATX_OPEN_RE = /^ {0,3}(#{1,6})(?:[ \t]|$)/;
/** Setext underlines: `===` (level 1) or `---` (level 2), up to 3 spaces before, trailing spaces allowed, nothing inside. */
const SETEXT_1_RE = /^ {0,3}=+[ \t]*$/;
const SETEXT_2_RE = /^ {0,3}-+[ \t]*$/;
/** Indented code: 4 spaces, or a tab within the first 4 columns. */
const INDENTED_RE = /^(?: {4}| {0,3}\t)/;
/** Lines that start a block of their own (never a paragraph line): fence, quote, list item, ATX heading, thematic break. */
const BLOCK_START_RE = /^ {0,3}(?:```|~~~|>|[-*+](?:[ \t]|$)|\d{1,9}[.)](?:[ \t]|$)|#{1,6}(?:[ \t]|$))/;

/**
 * Level (1–6) of the heading the document begins with, else 0 (r12fs/fs9, V292a): the reader's first block brings its top
 * margin along – a heading in front gets it subtracted from the card's padding. Looks at the first non-empty line only (and,
 * for a Setext heading, the lines of that paragraph): ATX `# A` … `###### A`; Setext – a paragraph underlined with `===` (1) or
 * `---` (2); 0 for a code fence, indented code, a list, a quote, a thematic break, `#hashtag` (no space after the `#`) and an
 * empty text. Lazy: never splits more than the first paragraph of a 200-kB text.
 */
export function leadingHeadingLevel(markdown: string): number {
  let start = markdown.charCodeAt(0) === 0xfeff ? 1 : 0;
  let first: string | null = null;
  while (start <= markdown.length) {
    let end = markdown.indexOf('\n', start);
    if (end < 0) end = markdown.length;
    const line = markdown.charCodeAt(end - 1) === 13 ? markdown.slice(start, end - 1) : markdown.slice(start, end);
    start = end + 1;
    if (first === null) {
      if (!line.trim()) continue;
      if (INDENTED_RE.test(line)) return 0;
      const atx = ATX_OPEN_RE.exec(line);
      if (atx) return atx[1].length;
      if (BLOCK_START_RE.test(line) || BREAK_RE.test(line)) return 0;
      first = line;
      continue;
    }
    // inside the first paragraph: an underline makes it a Setext heading; an empty line or another block ends it
    if (!line.trim()) return 0;
    if (SETEXT_1_RE.test(line)) return 1;
    if (SETEXT_2_RE.test(line)) return 2;
    if (BLOCK_START_RE.test(line) || BREAK_RE.test(line)) return 0;
  }
  return 0;
}

/** Size of `text` in UTF-8 bytes (a lone surrogate counts as the 3 bytes of U+FFFD), without TextEncoder (Hermes). */
export function utf8Size(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) bytes += 1;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i++;
      } else bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}
