// File and folder names inside an exported package, and paths read from a ZIP (r13-s5 requirement 1, WEB-24). Writing: a name
// any system can unpack – Unicode NFC, no characters Windows forbids (< > : " / \ | ? * and 0–31), no reserved device names
// (CON, PRN, AUX, NUL, COM1–9, LPT1–9, also with an ending and with ¹²³), no dot or blank at the end, no leading dot (hidden on
// macOS and Linux), at most ARCHIVE_NAME_MAX_CHARS characters and ARCHIVE_NAME_MAX_BYTES UTF-8 bytes (R13-S5-B3: APFS and ext4
// count bytes – 80 emoji are 320); unique per folder regardless of case („Titel (2).md“), because Windows and macOS do not tell
// „a.md“ from „A.md“. Reading: a path from a foreign ZIP is taken only when it stays inside the package – no absolute path, no
// drive letter, no „..“ (zip slip); backslashes count as separators. Pure TypeScript.

import { ARCHIVE_NAME_MAX_BYTES, ARCHIVE_NAME_MAX_CHARS } from '../domain/limits';

const FORBIDDEN = '<>:"/\\|?*';
/** Device names Windows reserves, compared with the part before the first dot (NUL.txt and NUL.tar.gz are NUL as well). */
const RESERVED_RE = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i;

/** UTF-8 bytes of a text (code points: 1 to 4 bytes each). */
export function utf8Length(text: string): number {
  let n = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0) as number;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

/**
 * One name segment: NFC, forbidden and control characters as „-“, blanks collapsed, cut to `max` characters and `maxBytes`
 * UTF-8 bytes – always between two code points, never inside one.
 */
function cleanSegment(name: string, max: number, maxBytes: number): string {
  let out = '';
  for (const ch of name.normalize('NFC')) {
    const c = ch.codePointAt(0) as number;
    out += c < 0x20 || c === 0x7f || FORBIDDEN.includes(ch) ? '-' : ch;
  }
  out = out.replace(/\s+/g, ' ').trim();
  const kept: string[] = [];
  let bytes = 0;
  for (const ch of Array.from(out).slice(0, max)) {
    bytes += utf8Length(ch);
    if (bytes > maxBytes) break;
    kept.push(ch);
  }
  out = kept.join('');
  // no dot or blank at the end (Windows drops them), none at the start (a hidden file elsewhere)
  return out.replace(/[. ]+$/, '').replace(/^[. ]+/, '');
}

/** A reserved device name before the first dot gets a „_“ in front („CON.md“ → „_CON.md“). */
function unreserved(name: string): string {
  const stem = name.split('.')[0].trim();
  return RESERVED_RE.test(stem) ? `_${name}` : name;
}

/**
 * A safe file name from a free text (a title) and an ending (with its dot, e.g. „.md“): the text is cleaned and shortened so the
 * whole name stays within the limit; an empty text becomes `fallback`.
 */
export function safeFileName(text: string, ending = '', fallback = 'Ohne Titel', max = ARCHIVE_NAME_MAX_CHARS, maxBytes = ARCHIVE_NAME_MAX_BYTES): string {
  const room = Math.max(1, max - Array.from(ending).length);
  const byteRoom = Math.max(4, maxBytes - utf8Length(ending));
  const stem = cleanSegment(text, room, byteRoom) || cleanSegment(fallback, room, byteRoom) || '_';
  return unreserved(`${stem}${ending}`);
}

/** Name made unique in its folder, regardless of case: „Titel.md“, „Titel (2).md“, … `taken` holds lower-case full paths. */
export function uniquePath(folder: string, name: string, taken: Set<string>): string {
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ending = dot > 0 ? name.slice(dot) : '';
  const prefix = folder ? `${folder}/` : '';
  let candidate = `${prefix}${name}`;
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${prefix}${stem} (${n})${ending}`;
  taken.add(candidate.toLowerCase());
  return candidate;
}

/**
 * A path from a ZIP as it may be used inside the package: separators „/“, no empty or „.“ segments; undefined for a path that
 * leaves the package (absolute, a drive letter or UNC name, „..“), carries a NUL character or names a folder (ends with „/“).
 */
export function insidePath(raw: string): string | undefined {
  if (!raw || raw.includes('\u0000')) return undefined;
  const path = raw.replace(/\\/g, '/');
  if (path.endsWith('/')) return undefined;
  if (path.startsWith('/') || /^[A-Za-z]:/.test(path)) return undefined;
  const parts: string[] = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') return undefined;
    parts.push(part);
  }
  return parts.length ? parts.join('/') : undefined;
}

/** The last segment of a path („dokumente/Plan.md“ → „Plan.md“). */
export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** The folder of a path without the last segment ('' at the top). */
export function folderOf(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i);
}
