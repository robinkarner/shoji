// A Markdown folder as documents (r13-s5 requirement 4): a vault like Obsidian's, as a ZIP or as several files. Every .md
// (.markdown, .txt) becomes a document with its text unchanged – a YAML head stays in the text, [[Wiki-Links]] stay text. The
// title: `title` (or `titel`) of the head, else the first level-1 heading, else the file name; a sub-folder is added as a hint
// („Plan (Projekte › Reise)“). Hidden folders (.obsidian, .trash, .git), macOS remnants (__MACOSX, ._*) and the one folder a
// whole ZIP may lie in are left out. Images are handed on with their paths (r13-s6: the import makes the pictures the notes
// point at media, src/core/media/folderImages.ts), other files are counted. Limits from limits.ts (MARKDOWN_FOLDER_*, the size
// of one document). Pure TypeScript, deterministic: files in path order.

import { MARKDOWN_FOLDER_MAX_BYTES, MARKDOWN_FOLDER_MAX_FILES } from '../domain/limits';
import { clipTitle, type ImportPlan, planMarkdownImport, titleFromFileName, firstHeading } from '../domain/markdownImport';
import { decodeTextBytes } from '../domain/textBytes';
import { FOLDER_IMAGE_RE } from '../media/folderImages';
import { frontString, splitFrontMatter } from './frontMatter';
import { baseName, folderOf, insidePath } from './paths';

export const MARKDOWN_FOLDER_LIMITS = { files: MARKDOWN_FOLDER_MAX_FILES, bytes: MARKDOWN_FOLDER_MAX_BYTES } as const;

const TEXT_RE = /\.(?:md|markdown|txt)$/i;

export interface MarkdownFolderPlan extends ImportPlan {
  /** Image files found. */
  images: number;
  /** r13-s6: the image files with their paths inside the folder (the import takes those the notes point at). */
  imageFiles: { path: string; bytes: Uint8Array }[];
  /** r13-s6: the path of each document's file, in the order of `documents` (its relative image links resolve against it). */
  documentPaths: string[];
  /** Other files left out (.canvas, .pdf, …). */
  otherFiles: number;
}

/** A path to leave out: a hidden file or folder, or what macOS adds to a ZIP. */
function hidden(path: string): boolean {
  return path.split('/').some((part) => part.startsWith('.') || part === '__MACOSX');
}

/** The title of one file: head `title`/`titel`, else the first H1, else the file name; the folder as a hint behind it. */
export function folderDocumentTitle(path: string, text: string): string {
  const head = splitFrontMatter(text);
  const own = frontString(head.data, 'title') ?? frontString(head.data, 'titel');
  const title = own ? clipTitle(own) : (firstHeading(text) ?? titleFromFileName(baseName(path)));
  const folder = folderOf(path);
  return folder ? clipTitle(`${title} (${folder.split('/').join(' › ')})`) : title;
}

/** Files of a folder (path and bytes) → the documents to create, what was refused, the images, and what was only counted. */
export function planMarkdownFolder(files: readonly { name: string; bytes: Uint8Array }[]): MarkdownFolderPlan {
  const visible = files
    .map((f) => ({ path: insidePath(f.name), bytes: f.bytes }))
    .filter((f): f is { path: string; bytes: Uint8Array } => !!f.path && !hidden(f.path));
  // a ZIP of a folder: every path starts with the same folder – that folder is no hint
  const tops = new Set(visible.map((f) => (f.path.includes('/') ? f.path.split('/')[0] : '')));
  const strip = tops.size === 1 && !tops.has('') ? `${[...tops][0]}/` : '';
  const shown = visible.map((f) => ({ ...f, path: f.path.slice(strip.length) }));
  let otherFiles = 0;
  const texts: { path: string; bytes: Uint8Array }[] = [];
  const imageFiles: { path: string; bytes: Uint8Array }[] = [];
  for (const f of shown) {
    if (TEXT_RE.test(f.path)) texts.push(f);
    else if (FOLDER_IMAGE_RE.test(f.path)) imageFiles.push(f);
    else otherFiles++;
  }
  texts.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  imageFiles.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const picked = texts.map((f) => {
    const text = decodeTextBytes(f.bytes);
    return { name: f.path, text, bytes: f.bytes.length, title: folderDocumentTitle(f.path, text) };
  });
  const plan = planMarkdownImport(picked, MARKDOWN_FOLDER_LIMITS);
  // the documents follow the accepted files in their order (planMarkdownImport keeps it; the paths are unique)
  const refused = new Set(plan.rejected.map((r) => r.name));
  const documentPaths = picked.filter((f) => !refused.has(f.name)).map((f) => f.name);
  return { ...plan, images: imageFiles.length, imageFiles, documentPaths, otherFiles };
}
