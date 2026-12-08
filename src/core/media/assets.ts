// Media in the core (r13-s6, ADR 0016): the id of a medium (content hash of its stored bytes), its file name, the Markdown link
// that points at it and the references a text holds. Pure TypeScript – the bytes themselves live in the platform's own store
// (src/platform/assets/), never in the main database, the sync log, an export's daten.json or a backup.
//
// A document points at a medium with an ordinary relative image link `![Beschreibung](assets/sha256-<hex>.jpg)`: any Markdown
// editor (Obsidian too) reads it next to an `assets/` folder, so the export needs no rewriting; the reader resolves it from the
// store (web `blob:`, native `file://`). Links inside code (fenced blocks, inline code) are text, not references.

import { sha256Bytes, toHex } from '../sync/sha256';
import type { Asset, AssetRef, Document, Id } from '../domain/types';

/** Prefix of every asset id: the hash function, so a later one can come beside it. */
export const ASSET_ID_PREFIX = 'sha256-';
/** Folder of the media next to the documents (Markdown links, the export, native files). Stored value – never rename it. */
export const ASSET_DIR = 'assets';

const ASSET_ID = /^sha256-[0-9a-f]{64}$/;

/** Is `v` the id of a medium (`sha256-` and 64 lowercase hex digits)? */
export function isAssetId(v: unknown): v is Id {
  return typeof v === 'string' && ASSET_ID.test(v);
}

/** Id of the stored bytes of a medium: their SHA-256. The same bytes give the same id on every device. */
export function assetIdOf(bytes: Uint8Array): Id {
  return `${ASSET_ID_PREFIX}${toHex(sha256Bytes(bytes))}`;
}

/** File endings per stored MIME type (and back). Only the types a medium is stored in. */
const EXTENSION_OF: Readonly<Record<string, string>> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const MIME_OF: Readonly<Record<string, string>> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };

/** Ending of a stored MIME type; an unknown one gets 'bin'. */
export function extensionOf(mime: string): string {
  return EXTENSION_OF[mime.toLowerCase()] ?? 'bin';
}

/** MIME type of a file ending (with or without dot); undefined when unknown. */
export function mimeOfExtension(ext: string): string | undefined {
  return MIME_OF[ext.replace(/^\./, '').toLowerCase()];
}

/** Relative path of a medium: `assets/<id>.<ending>` – the link target in Markdown, the place in an export, the native file. */
export function assetPath(id: Id, mime: string): string {
  return `${ASSET_DIR}/${id}.${extensionOf(mime)}`;
}

/** The asset id of a relative path `assets/<id>.<ending>`; undefined for any other path. */
export function assetIdOfPath(path: string): Id | undefined {
  const m = /^(?:\.\/)?assets\/(sha256-[0-9a-f]{64})\.[a-z0-9]{1,5}$/.exec(path.trim());
  return m ? m[1] : undefined;
}

/** Text alternative as it may stand between `![` and `]`: brackets and backslashes escaped, line breaks as spaces. */
export function escapeAlt(alt: string): string {
  return alt
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\\[\]]/g, (c) => `\\${c}`)
    .trim();
}

/** The Markdown image link of a medium: `![alt](assets/<id>.<ending>)`. */
export function assetLink(id: Id, mime: string, alt: string): string {
  return `![${escapeAlt(alt)}](${assetPath(id, mime)})`;
}

/** One image link to a medium in a text: where it stands, its text alternative, the asset and the path. */
export interface AssetLinkHit {
  /** Offsets of the whole link `![…](…)`. */
  start: number;
  end: number;
  /** Offsets of the target (the path) inside the text. */
  targetStart: number;
  targetEnd: number;
  alt: string;
  assetId: Id;
  path: string;
}

// `![alt](target "title")` with an optional <…> around the target; alt may hold escaped brackets
const IMAGE_LINK = /!\[((?:\\.|[^\]\\\n])*)\]\(\s*(<?)([^\s)>]+)>?(?:\s+"[^"\n]*")?\s*\)/g;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const INLINE_CODE = /`+[^`\n]*`+/g;

/** Ranges of a line that are inline code (links inside them are text). */
function codeRanges(line: string): [number, number][] {
  const out: [number, number][] = [];
  for (const m of line.matchAll(INLINE_CODE)) out.push([m.index, m.index + m[0].length]);
  return out;
}

/**
 * Every image link in `markdown` whose target is a medium of the store (`assets/<id>.<ending>`), in text order. Links inside
 * fenced code blocks and inline code do not count; links to other targets (web addresses, other files) are left out.
 */
export function assetLinksIn(markdown: string): AssetLinkHit[] {
  if (!markdown.includes('](')) return [];
  const out: AssetLinkHit[] = [];
  let fence: string | null = null;
  let offset = 0;
  for (const line of markdown.split('\n')) {
    const f = FENCE.exec(line);
    if (fence !== null) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
    } else if (f) {
      fence = f[1];
    } else if (line.includes('](')) {
      const code = codeRanges(line);
      for (const m of line.matchAll(IMAGE_LINK)) {
        const at = m.index;
        if (code.some(([a, b]) => at >= a && at < b)) continue;
        const path = m[3];
        const assetId = assetIdOfPath(path);
        if (!assetId) continue;
        const targetStart = offset + at + m[0].indexOf(path, 2 + m[1].length + 2);
        out.push({ start: offset + at, end: offset + at + m[0].length, targetStart, targetEnd: targetStart + path.length, alt: m[1].replace(/\\(.)/g, '$1'), assetId, path });
      }
    }
    offset += line.length + 1;
  }
  return out;
}

/** The media a text points at, each once, in text order. */
export function assetIdsIn(markdown: string): Id[] {
  return [...new Set(assetLinksIn(markdown).map((h) => h.assetId))];
}

/**
 * The text with the target of every link to a medium replaced by `urlOf(id)` (for showing: `blob:` or `file://` addresses, or a
 * placeholder). Never stored: the saved text keeps the relative path. A link whose url is undefined stays as it is.
 */
export function resolveAssetLinks(markdown: string, urlOf: (id: Id) => string | undefined): string {
  const hits = assetLinksIn(markdown);
  if (hits.length === 0) return markdown;
  let out = '';
  let last = 0;
  for (const h of hits) {
    const url = urlOf(h.assetId);
    if (url === undefined) continue;
    out += markdown.slice(last, h.targetStart) + url;
    last = h.targetEnd;
  }
  return out + markdown.slice(last);
}

/** The references of a document (rows of asset_refs): one per medium its text points at. */
export function documentAssetRefs(doc: Pick<Document, 'id' | 'markdown'>): AssetRef[] {
  return assetIdsIn(doc.markdown).map((assetId) => ({ ownerKind: 'document', ownerId: doc.id, assetId }));
}

/** A `data:` image inside a Markdown image link: where it stands, its text alternative and its bytes as base64. */
export interface DataImageHit {
  start: number;
  end: number;
  alt: string;
  mime: string;
  base64: string;
}

const DATA_IMAGE_LINK = /!\[((?:\\.|[^\]\\\n])*)\]\(\s*<?data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+?)>?\s*\)/gi;

/**
 * Image links with an inline `data:` image (r13-s6 requirement 3: such images become media when pasted or imported and never
 * stand in a saved text – they would put the bytes into the sync log and over the text limit).
 */
export function dataImagesIn(markdown: string): DataImageHit[] {
  if (!markdown.includes('data:')) return [];
  const out: DataImageHit[] = [];
  for (const m of markdown.matchAll(DATA_IMAGE_LINK)) {
    out.push({ start: m.index, end: m.index + m[0].length, alt: m[1].replace(/\\(.)/g, '$1'), mime: m[2].toLowerCase(), base64: m[3].replace(/\s+/g, '') });
  }
  return out;
}

/** The text with each `data:` image link replaced by `replacement(hit)` (an asset link, or '' when it could not be stored). */
export function replaceDataImages(markdown: string, hits: readonly DataImageHit[], replacement: (hit: DataImageHit, index: number) => string): string {
  let out = '';
  let last = 0;
  hits.forEach((h, i) => {
    out += markdown.slice(last, h.start) + replacement(h, i);
    last = h.end;
  });
  return out + markdown.slice(last);
}

/**
 * Image links put into a text at a selection (r13-s6 requirement 4): each link a paragraph of its own (a block image), the
 * selection replaced; a blank line before and after unless the text begins or ends there. The caret goes after the last link.
 */
export function insertImageLinks(text: string, start: number, end: number, links: readonly string[]): { text: string; start: number; end: number } {
  const a = Math.max(0, Math.min(text.length, start));
  const b = Math.max(a, Math.min(text.length, end));
  if (links.length === 0) return { text, start: a, end: b };
  const before = text.slice(0, a);
  const after = text.slice(b);
  const lead = before.length === 0 ? '' : before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const trail = after.length === 0 ? '' : after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
  const block = links.join('\n\n');
  const caret = before.length + lead.length + block.length;
  return { text: before + lead + block + trail + after, start: caret, end: caret };
}

/** A default text alternative from a file name: the name without its ending, separators as spaces; generic names give „Bild“. */
export function altFromFileName(name: string | undefined): string {
  const base = (name ?? '')
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  // names a system gives a pasted or captured image say nothing about it
  if (!base || /^(image|img|bild|screenshot|bildschirmfoto|clipboard|unnamed|photo|foto)(\s*\d*)?$/i.test(base) || /^(img|dsc|pxl|image)\s*\d+/i.test(base)) return 'Bild';
  return base.length > 80 ? `${base.slice(0, 79)}…` : base;
}

/** Invariants of a medium record (sync, import): known kind, an id that is a content hash, sizes that are whole numbers. */
export function assetErrors(a: Partial<Asset>): string[] {
  const errors: string[] = [];
  if (!isAssetId(a.id)) errors.push('Id ist kein Inhalts-Hash');
  if (typeof a.mime !== 'string' || !a.mime.includes('/')) errors.push('MIME-Typ fehlt');
  if (typeof a.bytes !== 'number' || !Number.isInteger(a.bytes) || a.bytes < 0) errors.push('Größe fehlt');
  for (const k of ['width', 'height'] as const) {
    const v = a[k];
    if (v !== undefined && (typeof v !== 'number' || !Number.isInteger(v) || v < 1)) errors.push(`${k} ist keine positive ganze Zahl`);
  }
  return errors;
}
