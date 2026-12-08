// A folder in memory behind the File System Access API (moved here from syncFsa.test.ts in r13-su1, for the storage
// conformance series): directory and file handles as fsaTransport uses them, with Chromium's swap file (what is written shows
// only at close(); an aborted write leaves the old file). What a cloud client does to a folder can be switched on:
// - `pending` on a file: it is listed but not on the device yet (Windows: a cloud file that cannot be fetched now) – reading it
//   fails with NotReadableError, never as missing or empty;
// - `placeholder(name)`: the file exists only as `.<name>.icloud` (iCloud Drive on a Mac keeps a not-downloaded file so);
// - `denied` on the root: the permission is gone (NotAllowedError on every access);
// - `failWrites` on a file: the disk refuses the write (the old content stays).
// Node only (TextEncoder/TextDecoder from the runtime).

import type { FsaDirectoryHandle, FsaFileHandle } from '../../src/platform/sync/transport.web';

const enc = new TextEncoder();
const dec = new TextDecoder();
const named = (name: string, message: string) => Object.assign(new Error(message), { name });
const notFound = () => named('NotFoundError', 'nicht gefunden');

/**
 * The permission check of each handle (its folder's `denied` and the folders above). Kept outside the handles: the remembered
 * folder is cloned into IndexedDB, and a function on a handle would make that clone fail.
 */
const gates = new WeakMap<object, () => void>();
/** r13-su2: the stand-in's File.lastModified – counts up with every write of any file. */
let modifiedClock = 0;
const check = (handle: object) => gates.get(handle)?.();

export class FakeFile implements FsaFileHandle {
  readonly kind = 'file' as const;
  data = new Uint8Array();
  failWrites = false;
  /** Listed, but its content is not on the device (a cloud file): reading throws NotReadableError. */
  pending = false;
  /** r13-sic2: reading fails with this DOMException name (iCloud for Windows that cannot fetch the file now: 'UnknownError'). */
  readError?: string;
  constructor(
    readonly name: string,
    gate?: () => void,
  ) {
    if (gate) gates.set(this, gate);
  }

  /** r13-su2: File.lastModified – a new value on every write (the poll's fingerprint, P-SU2-3). */
  modified = ++modifiedClock;

  async getFile() {
    check(this);
    if (this.pending) throw named('NotReadableError', 'Die Datei konnte nicht gelesen werden');
    if (this.readError) throw named(this.readError, 'Der Cloud-Anbieter kann die Datei gerade nicht holen');
    const bytes = this.data;
    return { size: bytes.length, lastModified: this.modified, text: async () => dec.decode(bytes) };
  }

  async createWritable(options: { keepExistingData?: boolean } = {}) {
    check(this);
    let buf = options.keepExistingData ? this.data.slice() : new Uint8Array();
    let pos = 0;
    return {
      seek: async (p: number) => {
        pos = p;
      },
      write: async (text: string) => {
        if (this.failWrites) throw new Error('Platte voll');
        const bytes = enc.encode(text);
        const next = new Uint8Array(Math.max(buf.length, pos + bytes.length));
        next.set(buf);
        next.set(bytes, pos);
        buf = next;
        pos += bytes.length;
      },
      close: async () => {
        this.data = buf; // only now visible (swap file)
        this.pending = false;
        this.modified = ++modifiedClock;
      },
      abort: async () => undefined,
    };
  }

  get text(): string {
    return dec.decode(this.data);
  }

  set text(value: string) {
    this.data = enc.encode(value);
    this.modified = ++modifiedClock;
  }
}

export class FakeDir implements FsaDirectoryHandle {
  readonly kind = 'directory' as const;
  readonly dirs = new Map<string, FakeDir>();
  readonly files = new Map<string, FakeFile>();
  /** The permission is gone (NotAllowedError on every access below this folder). */
  denied = false;
  constructor(
    readonly name: string,
    parentGate?: () => void,
  ) {
    gates.set(this, () => {
      parentGate?.();
      if (this.denied) throw named('NotAllowedError', 'Zugriff verweigert');
    });
  }

  private get gate(): () => void {
    return () => check(this);
  }

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<FakeDir> {
    check(this);
    let d = this.dirs.get(name);
    if (!d) {
      if (!options?.create) throw notFound();
      d = new FakeDir(name, this.gate);
      this.dirs.set(name, d);
    }
    return d;
  }

  async getFileHandle(name: string, options?: { create?: boolean }): Promise<FakeFile> {
    check(this);
    let f = this.files.get(name);
    if (!f) {
      if (!options?.create) throw notFound();
      f = new FakeFile(name, this.gate);
      this.files.set(name, f);
    }
    return f;
  }

  async *entries(): AsyncIterableIterator<[string, FakeDir | FakeFile]> {
    check(this);
    for (const entry of this.dirs) yield entry;
    for (const entry of this.files) yield entry;
  }

  /** Like FileSystemDirectoryHandle.removeEntry (files only here): a missing entry is NotFoundError. */
  async removeEntry(name: string): Promise<void> {
    check(this);
    if (!this.files.delete(name)) throw notFound();
  }

  /** Like FileSystemHandle.isSameEntry; the name stands for the path (the remembered handle comes cloned from IndexedDB). */
  async isSameEntry(other: FsaDirectoryHandle): Promise<boolean> {
    return other.kind === 'directory' && other.name === this.name;
  }

  /** The folder at `path` ('' = this one), made when missing. */
  dirAt(path: string): FakeDir {
    let dir: FakeDir = this;
    for (const part of path.split('/').filter(Boolean)) {
      let next = dir.dirs.get(part);
      if (!next) {
        next = new FakeDir(part, dir.gate);
        dir.dirs.set(part, next);
      }
      dir = next;
    }
    return dir;
  }

  /** Puts a file at `path` (another program or the cloud client wrote it). */
  put(path: string, text: string): FakeFile {
    const at = path.lastIndexOf('/');
    const dir = this.dirAt(at < 0 ? '' : path.slice(0, at));
    const name = path.slice(at + 1);
    const f = dir.files.get(name) ?? new FakeFile(name, dir.gate);
    f.text = text;
    dir.files.set(name, f);
    return f;
  }

  /** The file at `path`, or undefined. */
  fileAt(path: string): FakeFile | undefined {
    const at = path.lastIndexOf('/');
    let dir: FakeDir | undefined = this;
    for (const part of (at < 0 ? '' : path.slice(0, at)).split('/').filter(Boolean)) dir = dir?.dirs.get(part);
    return dir?.files.get(path.slice(at + 1));
  }

  /** Removes the file at `path` (a missing one is no error). */
  remove(path: string): void {
    const at = path.lastIndexOf('/');
    let dir: FakeDir | undefined = this;
    for (const part of (at < 0 ? '' : path.slice(0, at)).split('/').filter(Boolean)) dir = dir?.dirs.get(part);
    dir?.files.delete(path.slice(at + 1));
  }

  /** The file at `path` exists only as iCloud's placeholder `.<name>.icloud` (not downloaded on this Mac). */
  placeholder(path: string): void {
    const at = path.lastIndexOf('/');
    const dirPath = at < 0 ? '' : path.slice(0, at);
    const name = path.slice(at + 1);
    const dir = this.dirAt(dirPath);
    dir.files.delete(name);
    const p = new FakeFile(`.${name}.icloud`, dir.gate);
    p.text = '<plist/>'; // a small property list, never the content
    dir.files.set(p.name, p);
  }

  /** Every file below this folder as path → text (placeholders and pending files included as they lie). */
  dump(prefix = ''): Map<string, string> {
    const out = new Map<string, string>();
    for (const [name, f] of this.files) out.set(`${prefix}${name}`, f.text);
    for (const [name, d] of this.dirs) for (const [p, t] of d.dump(`${prefix}${name}/`)) out.set(p, t);
    return out;
  }
}
