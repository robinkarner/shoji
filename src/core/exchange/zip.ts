// ZIP writing and reading in the core (r13-s5 requirement 1) over fflate (MIT, plain JS, assigned by the lead): Deflate for text,
// stored for data that is compressed already; file names in UTF-8 (fflate sets flag bit 11 for every name that is not ASCII,
// APPNOTE 6.3.10, WEB-22). Reading checks before it unpacks: at most ARCHIVE_MAX_ENTRIES entries and ARCHIVE_MAX_BYTES unpacked
// by the sizes the archive declares (fflate inflates into a buffer of exactly that size, so a lying archive cannot grow beyond
// it); a path that leaves the package is skipped and named (insidePath); a name without the UTF-8 flag whose bytes are valid
// UTF-8 is read as UTF-8 (macOS and many tools write UTF-8 without the flag; fflate reads it as Latin-1). Pure TypeScript.

import { unzipSync, zipSync, type Zippable } from 'fflate';

import { ARCHIVE_MAX_BYTES, ARCHIVE_MAX_ENTRIES } from '../domain/limits';
import type { Millis } from '../domain/types';
import { decodeUtf8Strict } from '../domain/textBytes';
import { insidePath } from './paths';

/** One file of a package: its path inside the package and its bytes. */
export interface ArchiveFile {
  path: string;
  bytes: Uint8Array;
  /** Store without compression (images, PDFs: compressed already). Default: Deflate. */
  stored?: boolean;
}

/** A ZIP that cannot be read; the message is meant for display. */
export class ArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ArchiveError';
  }
}

/** Deflate level for text: fflate's default, a good balance of size and time on a phone. */
const TEXT_LEVEL = 6;

/**
 * Files → ZIP bytes, in the given order. `mtime` is the time every entry carries (the export time; ZIP stores it as local
 * DOS time, so the bytes depend on the time zone – the content does not). A path that is not a safe inside path throws.
 */
export function writeZip(files: readonly ArchiveFile[], mtime: Millis): Uint8Array {
  const data: Zippable = {};
  const seen = new Set<string>();
  for (const f of files) {
    if (insidePath(f.path) !== f.path) throw new ArchiveError(`Unsicherer Pfad im Paket: ${f.path}`);
    if (seen.has(f.path)) throw new ArchiveError(`Pfad doppelt im Paket: ${f.path}`);
    seen.add(f.path);
    data[f.path] = [f.bytes, { level: f.stored ? 0 : TEXT_LEVEL, mtime: new Date(mtime) }];
  }
  return zipSync(data);
}

/** Does it start like a ZIP (a local file header, or the end record of an empty archive)? */
export function isZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && ((bytes[2] === 3 && bytes[3] === 4) || (bytes[2] === 5 && bytes[3] === 6));
}

/** A name fflate read as Latin-1 (no UTF-8 flag) whose bytes are valid UTF-8 → the UTF-8 reading („Ã¤“ → „ä“). */
export function repairedName(name: string): string {
  let high = false;
  const bytes = new Uint8Array(name.length);
  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i);
    if (c > 0xff) return name;
    if (c >= 0x80) high = true;
    bytes[i] = c;
  }
  return high ? (decodeUtf8Strict(bytes) ?? name) : name;
}

export interface ReadZipResult {
  /** The files in archive order (folders left out), paths cleaned (insidePath). */
  files: ArchiveFile[];
  /** Names of entries left out: a path outside the package, an unknown compression or a second entry of the same path. */
  skipped: string[];
  /** Paths of entries left packed because `wanted` said no (counted as entries, not as bytes). */
  unread: string[];
}

export interface ZipLimits {
  entries: number;
  bytes: number;
}

/**
 * ZIP bytes → its files. Throws ArchiveError (German message) for no ZIP, a damaged one or one beyond the limits. `wanted`: only
 * the entries whose path it accepts are unpacked and counted against `limits.bytes`; the others are listed in `unread`.
 */
export function readZip(bytes: Uint8Array, limits: ZipLimits = { entries: ARCHIVE_MAX_ENTRIES, bytes: ARCHIVE_MAX_BYTES }, wanted?: (path: string) => boolean): ReadZipResult {
  if (!isZip(bytes)) throw new ArchiveError('Die Datei ist kein ZIP-Archiv');
  const skipped: string[] = [];
  const unread: string[] = [];
  const pathOf = new Map<string, string>();
  const taken = new Set<string>();
  let entries = 0;
  let total = 0;
  let unpacked: Record<string, Uint8Array>;
  try {
    unpacked = unzipSync(bytes, {
      filter: (info) => {
        entries++;
        if (entries > limits.entries) throw new ArchiveError(`Das ZIP-Archiv hat mehr als ${limits.entries} Einträge`);
        if (info.name.endsWith('/') || info.name.endsWith('\\')) return false; // a folder entry
        const name = repairedName(info.name);
        const path = insidePath(name);
        if (!path || (info.compression !== 0 && info.compression !== 8) || taken.has(path) || pathOf.has(info.name)) {
          skipped.push(name);
          return false;
        }
        if (wanted && !wanted(path)) {
          taken.add(path);
          unread.push(path);
          return false;
        }
        total += info.originalSize;
        if (total > limits.bytes) throw new ArchiveError(`Das ZIP-Archiv ist entpackt größer als ${limits.bytes / 1_000_000} MB`);
        taken.add(path);
        pathOf.set(info.name, path);
        return true;
      },
    });
  } catch (e) {
    if (e instanceof ArchiveError) throw e;
    throw new ArchiveError('Das ZIP-Archiv ist beschädigt oder nicht lesbar');
  }
  const files: ArchiveFile[] = [];
  for (const [name, data] of Object.entries(unpacked)) {
    const path = pathOf.get(name);
    if (path) files.push({ path, bytes: data });
  }
  return { files, skipped, unread };
}
