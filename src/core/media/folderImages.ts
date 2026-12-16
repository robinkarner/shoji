// Images of a Markdown folder (r13-s6 requirement 7): a vault like Obsidian's points at its pictures with `![alt](pfad)` (a path
// relative to the note, often with %20 or <…>) or with an embed `![[bild.png]]` / `![[bild.png|300]]` / `![[Anhänge/bild.png]]`
// (Obsidian finds it by name anywhere in the vault). This finds such references in a text and the image file each one means,
// so the import can make every picture a medium and put the app's own link in its place. Links inside code stay text; links to
// web addresses or `data:` (handled by dataImagesIn) and references to files the folder does not have stay as they are.
// Pure TypeScript, deterministic.

import { baseName, folderOf } from '../exchange/paths';

/** Image types a folder's picture may have (the import decodes them; SVG and HEIC are refused there with a note). */
export const FOLDER_IMAGE_RE = /\.(?:png|jpe?g|gif|webp|svg|heic|heif|avif|bmp|tiff?)$/i;

/** One reference in a text: where it stands, its text alternative and the path of the image file in the folder. */
export interface FolderImageRef {
  start: number;
  end: number;
  alt: string;
  path: string;
}

const MD_IMAGE = /!\[((?:\\.|[^\]\\\n])*)\]\(\s*(?:<([^>\n]+)>|([^\s)]+))(?:\s+"[^"\n]*")?\s*\)/g;
const WIKI_IMAGE = /!\[\[([^\]|\n#^]+)(?:[#^][^\]|\n]*)?(?:\|([^\]\n]*))?\]\]/g;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const INLINE_CODE = /`+[^`\n]*`+/g;

/** `a/./b/../c` → `a/c`; undefined when it climbs above the folder's root. */
function normalize(path: string): string | undefined {
  const out: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (out.length === 0) return undefined;
      out.pop();
    } else out.push(part);
  }
  return out.join('/');
}

function decodeTarget(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** The folder's image files by lowercase base name (Obsidian's lookup), the first in path order winning. */
function byName(images: readonly string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const p of [...images].sort()) {
    const key = baseName(p).toLowerCase();
    if (!out.has(key)) out.set(key, p);
  }
  return out;
}

/** The image file a Markdown link means: relative to the note, else from the root, else by its name. */
function resolveLink(target: string, docPath: string, images: ReadonlySet<string>, names: ReadonlyMap<string, string>): string | undefined {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#')) return undefined; // https:, data:, mailto:, an anchor
  const clean = decodeTarget(target.split(/[?#]/)[0]);
  if (!FOLDER_IMAGE_RE.test(clean)) return undefined;
  const folder = folderOf(docPath);
  for (const candidate of [normalize(folder ? `${folder}/${clean}` : clean), normalize(clean)]) {
    if (candidate !== undefined && images.has(candidate)) return candidate;
  }
  return names.get(baseName(clean).toLowerCase());
}

/** The image file an embed means: a path from the root, else by its name (Obsidian's shortest-path rule, by name). */
function resolveEmbed(target: string, images: ReadonlySet<string>, names: ReadonlyMap<string, string>): string | undefined {
  const clean = target.trim();
  if (!FOLDER_IMAGE_RE.test(clean)) return undefined;
  const direct = normalize(clean);
  if (direct !== undefined && images.has(direct)) return direct;
  return names.get(baseName(clean).toLowerCase());
}

/**
 * The image references of the note at `docPath` that point at one of the folder's `images` (paths inside the folder), in text
 * order. An embed's size (`|300`) is dropped; its text alternative is its caption when it has one that is not a size.
 */
export function folderImageRefs(markdown: string, docPath: string, images: readonly string[]): FolderImageRef[] {
  if (!markdown.includes('![') || images.length === 0) return [];
  const set = new Set(images);
  const names = byName(images);
  const out: FolderImageRef[] = [];
  let fence: string | null = null;
  let offset = 0;
  for (const line of markdown.split('\n')) {
    const f = FENCE.exec(line);
    if (fence !== null) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
    } else if (f) {
      fence = f[1];
    } else if (line.includes('![')) {
      const code = [...line.matchAll(INLINE_CODE)].map((m) => [m.index, m.index + m[0].length] as const);
      const inCode = (at: number) => code.some(([a, b]) => at >= a && at < b);
      const hits: FolderImageRef[] = [];
      for (const m of line.matchAll(MD_IMAGE)) {
        if (inCode(m.index)) continue;
        const path = resolveLink(m[2] ?? m[3], docPath, set, names);
        if (path) hits.push({ start: offset + m.index, end: offset + m.index + m[0].length, alt: m[1].replace(/\\(.)/g, '$1'), path });
      }
      for (const m of line.matchAll(WIKI_IMAGE)) {
        if (inCode(m.index)) continue;
        const path = resolveEmbed(m[1], set, names);
        const caption = (m[2] ?? '').trim();
        if (path) hits.push({ start: offset + m.index, end: offset + m.index + m[0].length, alt: /^\d+(x\d+)?$/.test(caption) ? '' : caption, path });
      }
      out.push(...hits.sort((a, b) => a.start - b.start));
    }
    offset += line.length + 1;
  }
  return out;
}

/** The text with each reference replaced by `replacement(ref)`; a reference whose replacement is undefined stays as it is. */
export function replaceFolderImages(markdown: string, refs: readonly FolderImageRef[], replacement: (ref: FolderImageRef) => string | undefined): string {
  let out = '';
  let last = 0;
  for (const r of refs) {
    const next = replacement(r);
    if (next === undefined) continue;
    out += markdown.slice(last, r.start) + next;
    last = r.end;
  }
  return out + markdown.slice(last);
}
