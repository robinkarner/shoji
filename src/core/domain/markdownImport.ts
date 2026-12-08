// Markdown files as documents (r12c/p16c, Auftrag runde12-los-c Paket 16c; Robin N001 „markdown schreiben/einfügen“, Konzept §15:
// a document holds at most 200 kB): which of the picked files become documents, with which title, what the toast says about the
// others, and the file name of an export. Pure TypeScript – the platform hands the files over as { name, text, bytes }.

import { DOCUMENT_SIZE } from './documents';
import { MARKDOWN_IMPORT_MAX_BYTES, MARKDOWN_IMPORT_MAX_FILES } from './limits';
import { FENCE_RE, plainInline, utf8Size } from './markdownBlocks';
import { plural } from './plural';
import { TITLE_MAX } from './validate';

/**
 * One import takes at most this many files and bytes. Reason: every imported document lies whole in the undo entry („n Dokumente
 * importiert“ is one step, C-E12), which the log keeps in the database – a vault of hundreds of files would make one entry of
 * many megabytes. The rest is named in the toast; a second import takes it.
 */
export const IMPORT_MAX_FILES = MARKDOWN_IMPORT_MAX_FILES; // single source: limits.ts
export const IMPORT_MAX_BYTES = MARKDOWN_IMPORT_MAX_BYTES;

/** A picked file: its name, its text and its size in bytes as the system reports it (absent: measured from the text). */
export interface PickedMarkdownFile {
  name: string;
  text: string;
  bytes?: number;
  /** A title found elsewhere (a Markdown folder: `title` in the front matter, r13-s5); absent = importTitle. */
  title?: string;
}

/** What becomes a document: the title (may be empty – the library then shows the first line) and the text as the editor holds it. */
export interface ImportDocument {
  title: string;
  markdown: string;
}

/** Why a file stays out: over 200 kB, no text file (NUL bytes), or beyond the limits of one import. */
export type ImportRejection = 'size' | 'binary' | 'limit';

export interface RejectedFile {
  name: string;
  reason: ImportRejection;
}

export interface ImportPlan {
  documents: ImportDocument[];
  rejected: RejectedFile[];
}

/** The text as the editor holds it: without a byte order mark, line breaks as \n (a text field turns them into \n on the first keystroke anyway). */
export function normalizeImported(text: string): string {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  return body.includes('\r') ? body.replace(/\r\n?/g, '\n') : body;
}

/** Whitespace collapsed, at most TITLE_MAX characters (code points), cut with „…“. */
export function clipTitle(raw: string): string {
  const t = raw.replace(/\s+/g, ' ').trim();
  const chars = Array.from(t);
  return chars.length > TITLE_MAX ? `${chars.slice(0, TITLE_MAX - 1).join('').trimEnd()}…` : t;
}

const FILE_ENDING_RE = /\.(?:md|markdown|txt)$/i;

/** Title from the file name: no folder, no .md/.markdown/.txt ending („Reise-Plan.md“ → „Reise-Plan“). */
export function titleFromFileName(name: string): string {
  const base = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
  return clipTitle(base.replace(FILE_ENDING_RE, ''));
}

/** `# Title` (CommonMark: up to 3 spaces, a blank after the #, an optional closing `#` run after a blank – „C#“ stays). */
const ATX_H1_RE = /^ {0,3}#[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
const SETEXT_UNDERLINE_RE = /^ {0,3}=+[ \t]*$/;
/** A line that is not a plain paragraph line (quote, table, heading, list item): never the text of a setext heading. */
const BLOCK_START_RE = /^\s*(?:[>|#]|[-*+]\s|\d+[.)]\s)/;

/** Single emphasis `*x*` / `_x_` (not inside a word – snake_case stays – and not round a blank: „2 * 3 * 4“ stays) and `~~x~~`. */
const EM_STAR_RE = /(^|[^A-Za-z0-9À-ɏ*])\*([^\s*](?:[^*]*[^\s*])?)\*(?=[^A-Za-z0-9À-ɏ*]|$)/g;
const EM_UNDERSCORE_RE = /(^|[^A-Za-z0-9À-ɏ_])_([^\s_](?:[^_]*[^\s_])?)_(?=[^A-Za-z0-9À-ɏ_]|$)/g;
const STRIKE_RE = /~~(?=\S)(.+?)~~/g;

/** A heading's text as a title: the reader's plain form (plainInline) without single emphasis and strike-through either (P16C-B2). */
function plainHeading(text: string): string {
  return plainInline(text).replace(STRIKE_RE, '$1').replace(EM_STAR_RE, '$1$2').replace(EM_UNDERSCORE_RE, '$1$2');
}

/**
 * The first level-1 heading of the text, as plain text: `# Title` or a one-line `Title` over `===`; none inside a code fence or
 * in YAML front matter (`---` … `---`, Obsidian and Jekyll files start with it and its `# comment` lines are no heading).
 */
export function firstHeading(markdown: string): string | undefined {
  const lines = markdown.split(/\r?\n/);
  let start = 0;
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((line, i) => i > 0 && (line.trim() === '---' || line.trim() === '...'));
    if (end > 0) start = end + 1;
  }
  let fence = '';
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    const f = FENCE_RE.exec(line);
    if (fence) {
      if (f && f[1] === fence) fence = '';
      continue;
    }
    if (f) {
      fence = f[1];
      continue;
    }
    const atx = ATX_H1_RE.exec(line);
    if (atx) {
      const title = clipTitle(plainHeading(atx[1]));
      if (title) return title;
      continue;
    }
    if (i > start && SETEXT_UNDERLINE_RE.test(line)) {
      const above = lines[i - 1];
      const alone = i - 1 === start || !lines[i - 2].trim();
      if (above.trim() && alone && !BLOCK_START_RE.test(above) && !FENCE_RE.test(above)) {
        const title = clipTitle(plainHeading(above));
        if (title) return title;
      }
    }
  }
  return undefined;
}

/** Title of an imported file (Auftrag 16c): the first level-1 heading, else the file name without its ending. */
export function importTitle(name: string, markdown: string): string {
  return firstHeading(markdown) ?? titleFromFileName(name);
}

/**
 * Which picked files become documents (Auftrag 16c requirement 1): a file over 200 kB (DOCUMENT_SIZE, by its bytes, and its text by
 * its UTF-8 size) is rejected, so is one with NUL bytes (a picture or PDF picked with „all files“ in the browser's dialog), and every file beyond the limits of
 * one import. The order of the files stays; the text is normalized (normalizeImported).
 */
export function planMarkdownImport(files: readonly PickedMarkdownFile[], limits: { files: number; bytes: number } = { files: IMPORT_MAX_FILES, bytes: IMPORT_MAX_BYTES }): ImportPlan {
  const documents: ImportDocument[] = [];
  const rejected: RejectedFile[] = [];
  let total = 0;
  for (const file of files) {
    const bytes = file.bytes ?? utf8Size(file.text);
    if (bytes > DOCUMENT_SIZE) {
      rejected.push({ name: file.name, reason: 'size' });
      continue;
    }
    if (documents.length >= limits.files || total + bytes > limits.bytes) {
      rejected.push({ name: file.name, reason: 'limit' });
      continue;
    }
    const markdown = normalizeImported(file.text);
    if (markdown.includes('\u0000')) {
      rejected.push({ name: file.name, reason: 'binary' });
      continue;
    }
    // the store measures the text in UTF-8 (validateDocument): a file in another encoding can be smaller as a file than as text
    // (ä: one byte in Windows-1252, two in UTF-8) – refused here by its name, never the whole import there (P16C-B1)
    if (utf8Size(markdown) > DOCUMENT_SIZE) {
      rejected.push({ name: file.name, reason: 'size' });
      continue;
    }
    total += bytes;
    documents.push({ title: file.title ?? importTitle(file.name, markdown), markdown });
  }
  return { documents, rejected };
}

/** Label of the undo entry and head of the toast: „2 Dokumente importiert“. */
export function importedLabel(count: number): string {
  return `${plural(count, 'Dokument', 'Dokumente')} importiert`;
}

const NAME_SHOWN = 40;
const quoted = (name: string): string => {
  const chars = Array.from(name);
  return `„${chars.length > NAME_SHOWN ? `${chars.slice(0, NAME_SHOWN - 1).join('')}…` : name}“`;
};

/** What the toast says about the rejected files: one name when one file, else the number; reasons joined by „ · “. */
export function importRejectionNote(rejected: readonly RejectedFile[], limits: { files: number; bytes: number } = { files: IMPORT_MAX_FILES, bytes: IMPORT_MAX_BYTES }): string {
  const parts: string[] = [];
  const by = (reason: ImportRejection) => rejected.filter((r) => r.reason === reason);
  const size = by('size');
  if (size.length === 1) parts.push(`${quoted(size[0].name)} ist zu groß (höchstens ${DOCUMENT_SIZE / 1000} kB)`);
  else if (size.length > 1) parts.push(`${size.length} Dateien sind zu groß (höchstens ${DOCUMENT_SIZE / 1000} kB)`);
  const binary = by('binary');
  if (binary.length === 1) parts.push(`${quoted(binary[0].name)} ist keine Textdatei`);
  else if (binary.length > 1) parts.push(`${binary.length} Dateien sind keine Textdateien`);
  const limit = by('limit');
  if (limit.length > 0) parts.push(`${plural(limit.length, 'Datei', 'Dateien')} nicht importiert (höchstens ${limits.files} Dateien und ${limits.bytes / 1_000_000} MB auf einmal)`);
  return parts.join(' · ');
}

/** The toast after an import: the result, then what was left out; with nothing imported only the reasons. */
export function importResultText(imported: number, note: string): string {
  if (imported === 0) return note ? `Nichts importiert: ${note}` : 'Nichts importiert';
  return note ? `${importedLabel(imported)} · ${note}` : importedLabel(imported);
}

/** File name of an export from a name already made safe (safeDownloadName of the title): ends in .md, once. */
export function withMarkdownEnding(name: string): string {
  return /\.(?:md|markdown)$/i.test(name) ? name : `${name}.md`;
}
