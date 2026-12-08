// The iOS folder module as a double (r13-sic1 requirement 3): what modules/shoji-folder answers on each device over folders in
// iCloud Drive – the contract FolderPort of src/core/sync/folderStore.ts, so folderStore, folderTransport and (in Jest) the
// platform transport run over it as over the Swift module. Each device has its own view of the shared folders. Difficult, each
// switchable:
// - late listings: another device's write shows after up to `maxDelayMs` (drawn per write); own writes at once;
// - placeholders: its content stays in the cloud for `placeholderMs` after it shows – listed with state 'cloud', reading answers
//   'waiting' and starts the download, which takes `downloadMs`; `placeholder(path)` makes one by hand until `download(path)`;
//   `evict(device, path)` takes a file off one device during a run (iOS „Download entfernen“);
// - conflicts: a write that meets a newer foreign version not seen yet wins and the other becomes a conflict version
//   (NSFileVersion), or with `conflicts: 'copies'` the write lands as a renamed copy „<name> 2.<ext>“ (iOS, from knowledge);
// - modification times: each write its own (µs, as APFS), or in steps of `mtimeStepMs` (two quick writes of the same size then
//   get the same version);
// - upload backlog (own writes 'uploading' for `uploadMs`), upload values missing (`uploadValues: false` → 'unknown'), upload
//   errors (`uploadError`);
// - the right withdrawn (`denied`: every file call 'denied'), a folder deleted (`gone`: 'notFound');
// - a call that hangs (`hang`) and never ends, not even on cancel(): as in the Swift module, reads and writes run on two serial
//   queues, every call ends FOLDER_LIMIT_MS after the call with 'timeout', and later calls get a fresh queue (P-SIC1-4); a write
//   or delete that ran out changes nothing when it comes through late (Expiry in Swift, R13-SIC1-B6).
// Time is the double's own clock (`now`, `advance`), `after` its timer (folderStore's guard uses it too); randomness is seeded.

import { FOLDER_LIMIT_MS, type FolderConflictVersion, type FolderEntry, type FolderFile, type FolderInfo, type FolderPort, type FolderWriteMode, SYNC_FOLDER_HANDLE } from '../../src/core/sync/folderStore';

/** The folder the sync uses here („iCloud Drive/Shoji“). */
export const SYNC_FOLDER = 'Shoji';

interface Version {
  text: string;
  writer: string;
  seq: number;
  visibleAt: number;
  modified: number;
}

class Folder {
  readonly files = new Map<string, Version[]>();
  /** By hand: the content is on no device but the writer's until download(path). */
  readonly placeholders = new Set<string>();
  readonly conflicts = new Map<string, Version[]>();
  readonly uploadErrors = new Map<string, NonNullable<FolderEntry['uploadError']>>();
  inICloud = true;
  gone = false;
}

export interface IcloudFolderOptions {
  maxDelayMs?: number;
  placeholderMs?: number;
  downloadMs?: number;
  conflicts?: 'versions' | 'copies';
  mtimeStepMs?: number;
  uploadMs?: number;
  uploadValues?: boolean;
  /** Counter-check only: reads and writes on one queue (the fault the architecture rules out). */
  oneQueue?: boolean;
  seed?: number;
  now?: number;
}

export type IcloudOp = 'list' | 'read' | 'write' | 'remove';

/** An error of the module: a message and one of the fixed codes. */
export const coded = (code: string, message: string): Error & { code: string } => Object.assign(new Error(message), { code });

const bytes = (text: string) => new TextEncoder().encode(text).length;
const versionOf = (v: Version) => `${v.modified}-${bytes(v.text)}`;
const copyName = (path: string) => {
  const dot = path.lastIndexOf('.');
  return dot > path.lastIndexOf('/') ? `${path.slice(0, dot)} 2${path.slice(dot)}` : `${path} 2`;
};

export class IcloudWorld {
  now: number;
  readonly folders = new Map<string, Folder>([[SYNC_FOLDER, new Folder()]]);
  /** The person withdrew the right (Settings › Privacy › Files and Folders): every file call answers 'denied'. */
  denied = false;
  /** cancel() calls at a deadline – they end nothing here (P-SIC1-4). */
  cancels = 0;
  /** Installation markers and bookmarks per device (both go with the app, deleteApp). */
  readonly markers = new Set<string>();
  readonly bookmarks = new Map<string, { folder: string; stale: boolean }>();
  readonly opts: Required<Omit<IcloudFolderOptions, 'now' | 'seed'>>;
  private readonly hangs: { op: IcloudOp; path: string; device?: string; waiting: (() => void)[] }[] = [];
  private readonly downloads = new Map<string, { seq: number; at: number }>();
  private readonly evicted = new Set<string>();
  private readonly timers: { at: number; id: number; fn: () => void }[] = [];
  private timerId = 0;
  private seq = 0;
  private rnd: number;

  constructor(options: IcloudFolderOptions = {}) {
    this.now = options.now ?? Date.UTC(2026, 10, 13, 9, 0, 0);
    this.rnd = options.seed ?? 7;
    this.opts = {
      maxDelayMs: options.maxDelayMs ?? 0,
      placeholderMs: options.placeholderMs ?? 0,
      downloadMs: options.downloadMs ?? 0,
      conflicts: options.conflicts ?? 'versions',
      mtimeStepMs: options.mtimeStepMs ?? 0,
      uploadMs: options.uploadMs ?? 0,
      uploadValues: options.uploadValues ?? true,
      oneQueue: options.oneQueue ?? false,
    };
  }

  random(): number {
    this.rnd = (Math.imul(this.rnd, 1103515245) + 12345) >>> 0;
    return this.rnd / 2 ** 32;
  }

  /** The double's timer: `fn` after `ms` of its clock; the result stops it. */
  readonly after = (ms: number, fn: () => void): (() => void) => {
    const id = ++this.timerId;
    this.timers.push({ at: this.now + ms, id, fn });
    return () => {
      const i = this.timers.findIndex((t) => t.id === id);
      if (i >= 0) this.timers.splice(i, 1);
    };
  };

  /** Time passes; due timers fire in their order. */
  advance(ms: number): void {
    const end = this.now + ms;
    for (;;) {
      this.timers.sort((a, b) => a.at - b.at || a.id - b.id);
      const next = this.timers[0];
      if (!next || next.at > end) break;
      this.timers.shift();
      this.now = Math.max(this.now, next.at);
      next.fn();
    }
    this.now = end;
  }

  /** Everything written so far has arrived everywhere, content included. */
  settle(): void {
    this.advance(this.opts.maxDelayMs + this.opts.placeholderMs + this.opts.downloadMs + 1);
  }

  folder(name = SYNC_FOLDER): Folder {
    let f = this.folders.get(name);
    if (!f) this.folders.set(name, (f = new Folder()));
    return f;
  }

  /** The newest version of `path` that `device` sees. */
  seen(device: string, folder: Folder, path: string): Version | undefined {
    const versions = folder.files.get(path) ?? [];
    for (let i = versions.length - 1; i >= 0; i--) if (versions[i].writer === device || versions[i].visibleAt <= this.now) return versions[i];
    return undefined;
  }

  private key = (device: string, folder: string, path: string) => `${device}\0${folder}\0${path}`;

  /** Is the content of `v` on `device` (else it is a placeholder there)? */
  hasContent(device: string, folderName: string, path: string, v: Version): boolean {
    const folder = this.folder(folderName);
    const key = this.key(device, folderName, path);
    const asked = this.downloads.get(key);
    const fetched = asked !== undefined && asked.seq === v.seq && asked.at <= this.now;
    if (this.evicted.has(key)) {
      if (fetched) this.evicted.delete(key);
      return fetched;
    }
    if (folder.placeholders.has(path)) return v.writer === device;
    return v.writer === device || fetched || this.now >= v.visibleAt + this.opts.placeholderMs;
  }

  /** startDownloadingUbiquitousItem: the content of `v` arrives `downloadMs` later. */
  requestDownload(device: string, folderName: string, path: string, v: Version): void {
    const key = this.key(device, folderName, path);
    if (this.downloads.get(key)?.seq !== v.seq) this.downloads.set(key, { seq: v.seq, at: this.now + this.opts.downloadMs });
  }

  loading(device: string, folderName: string, path: string, v: Version): boolean {
    const asked = this.downloads.get(this.key(device, folderName, path));
    return asked?.seq === v.seq && asked.at > this.now;
  }

  private push(folder: Folder, path: string, v: Version): void {
    folder.files.set(path, [...(folder.files.get(path) ?? []), v]);
  }

  /** A write of `device`; meeting a newer foreign version not seen yet it wins (conflict version) or lands as a copy. */
  write(device: string, folderName: string, path: string, text: string): Version {
    const folder = this.folder(folderName);
    const versions = folder.files.get(path) ?? [];
    const newest = versions[versions.length - 1];
    const before = this.seen(device, folder, path);
    const seq = ++this.seq;
    const v: Version = { text, writer: device, seq, visibleAt: this.now + Math.round(this.random() * this.opts.maxDelayMs), modified: this.mtime(seq) };
    if (newest && newest !== before && newest.writer !== device) {
      if (this.opts.conflicts === 'copies') {
        this.push(folder, copyName(path), v);
        return v;
      }
      folder.conflicts.set(path, [...(folder.conflicts.get(path) ?? []), newest]);
    }
    this.push(folder, path, v);
    folder.placeholders.delete(path);
    this.evicted.delete(this.key(device, folderName, path));
    return v;
  }

  /** A file put in by another program or device, seen everywhere at once. */
  put(path: string, text: string, folderName = SYNC_FOLDER): void {
    const seq = ++this.seq;
    this.push(this.folder(folderName), path, { text, writer: 'außen', seq, visibleAt: this.now, modified: this.mtime(seq) });
  }

  /** Modification time of a write: its own µs (APFS), or the start of its `mtimeStepMs` step. */
  private mtime(seq: number): number {
    const step = this.opts.mtimeStepMs;
    return step > 0 ? Math.floor(this.now / step) * step : this.now + (seq % 1000) / 1000;
  }

  /** Removes a file everywhere at once (a missing one is no error). */
  remove(path: string, folderName = SYNC_FOLDER): void {
    const folder = this.folder(folderName);
    folder.files.delete(path);
    folder.placeholders.delete(path);
    folder.conflicts.delete(path);
  }

  placeholder(path: string, folderName = SYNC_FOLDER): void {
    this.folder(folderName).placeholders.add(path);
  }

  download(path: string, folderName = SYNC_FOLDER): void {
    this.folder(folderName).placeholders.delete(path);
  }

  /** iOS took the downloaded file off `device` (storage optimised) – also the writer's own. */
  evict(device: string, path: string, folderName = SYNC_FOLDER): void {
    this.evicted.add(this.key(device, folderName, path));
  }

  /** The next calls `op` on `path` (of `device`, else every device) hang until release() – cancel() does not end them. */
  hang(op: IcloudOp, path: string, device?: string): void {
    this.hangs.push({ op, path, device, waiting: [] });
  }

  /** Calls hanging now (they reached the module and wait in a hang). */
  get hanging(): number {
    return this.hangs.reduce((n, h) => n + h.waiting.length, 0);
  }

  /** The hung calls go on (late: the module dropped their answers already). */
  release(): void {
    for (const h of this.hangs.splice(0)) for (const go of h.waiting) go();
  }

  /** Waits where a hang matches, else at once. */
  hung(op: IcloudOp, path: string, device: string): Promise<void> {
    const h = this.hangs.find((x) => x.op === op && x.path === path && (x.device === undefined || x.device === device));
    return h ? new Promise<void>((go) => h.waiting.push(go)) : Promise.resolve();
  }

  /** The app was deleted on `device`: its marker and bookmark are gone (the keychain is the platform's matter). */
  deleteApp(device: string): void {
    this.markers.delete(device);
    this.bookmarks.delete(device);
  }

  /** Every file of a folder with its newest content (the cloud's view). */
  dump(folderName = SYNC_FOLDER): Map<string, string> {
    const out = new Map<string, string>();
    for (const [path, versions] of this.folder(folderName).files) out.set(path, versions[versions.length - 1].text);
    return out;
  }

  /** The module of one device; `restored` = the sync folder is picked and restored already. */
  device(name: string, restored = true): IcloudModule {
    return new IcloudModule(this, name, restored);
  }
}

/** A serial queue as Lane in FolderFiles.swift: every call ends FOLDER_LIMIT_MS after the call; a hung one gets the queue renewed. */
class Lane {
  private tail: Promise<unknown> = Promise.resolve();
  private generation = 0;

  constructor(private readonly world: IcloudWorld) {}

  /** `expired()` in the work: the call answered „timeout“ already (Expiry in Swift, R13-SIC1-B6) – a late write changes nothing. */
  run<T>(work: (expired: () => boolean) => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let done = false;
      const expired = () => done;
      const started = this.generation;
      const stop = this.world.after(FOLDER_LIMIT_MS, () => {
        if (done) return;
        done = true;
        this.world.cancels++; // coordinator.cancel() – ends nothing here
        if (this.generation === started) {
          this.generation++;
          this.tail = Promise.resolve();
        }
        reject(coded('timeout', `no answer within ${FOLDER_LIMIT_MS / 1000} s`));
      });
      this.tail = this.tail.then(async () => {
        if (done) return; // ran out while waiting: never run
        try {
          const value = await work(expired);
          if (!done) {
            done = true;
            stop();
            resolve(value);
          }
        } catch (e) {
          if (!done) {
            done = true;
            stop();
            reject(e);
          }
        }
      });
    });
  }
}

/** The module of one device (FolderPort). `calls` lists every call by name (the switch's guard counts them). */
export class IcloudModule implements FolderPort {
  readonly calls: string[] = [];
  /** Folder names the person picks next; null = cancelled. */
  readonly picks: (string | null)[] = [];
  graceActive = false;
  graceStarts = 0;
  bookmarkRenewals = 0;
  private readonly roots = new Map<string, string>();
  private readonly reads: Lane;
  private readonly writes: Lane;
  private readonly access: Lane;
  private picked = 0;

  constructor(
    readonly world: IcloudWorld,
    readonly device: string,
    restored: boolean,
  ) {
    this.reads = new Lane(world);
    this.writes = world.opts.oneQueue ? this.reads : new Lane(world);
    this.access = new Lane(world);
    if (restored) {
      this.roots.set(SYNC_FOLDER_HANDLE, SYNC_FOLDER);
      world.bookmarks.set(device, { folder: SYNC_FOLDER, stale: false });
    }
  }

  /** As locate() in Swift: the folder of `handle`, there and allowed, and a path inside it. */
  private locate(handle: string, path: string, allowRoot = false): [string, string] {
    if (this.world.denied) throw coded('denied', 'no right to the folder');
    const name = this.roots.get(handle);
    if (name === undefined) throw coded('denied', 'no folder for this handle');
    if (this.world.folder(name).gone) throw coded('notFound', 'the folder is not there');
    if (path === '' ? !allowRoot : path.split('/').some((p) => p === '' || p.startsWith('.'))) throw coded('invalidPath', `not inside the folder: ${path}`);
    return [name, path];
  }

  private info(handle: string, name: string, same: boolean): FolderInfo {
    return { handle, name, inICloud: this.world.folder(name).inICloud, sameAsRemembered: same };
  }

  private entry(name: string, path: string, shown: string): FolderEntry {
    const w = this.world;
    const folder = w.folder(name);
    const v = w.seen(this.device, folder, path)!;
    const local = w.hasContent(this.device, name, path, v);
    const problem = folder.uploadErrors.get(path);
    const own = v.writer === this.device;
    const upload = !w.opts.uploadValues ? 'unknown' : problem ? 'error' : own && w.now < v.modified + w.opts.uploadMs ? 'uploading' : 'uploaded';
    return {
      name: shown,
      dir: false,
      size: bytes(v.text),
      modified: v.modified,
      version: local ? versionOf(v) : '',
      state: local ? 'local' : w.loading(this.device, name, path, v) ? 'loading' : 'cloud',
      ubiquitous: folder.inICloud,
      conflicts: folder.conflicts.get(path)?.length ?? 0,
      upload,
      ...(problem && w.opts.uploadValues ? { uploadError: problem } : {}),
    };
  }

  pickFolder(remember: boolean): Promise<FolderInfo | null> {
    this.calls.push('pickFolder');
    return this.access.run(async () => {
      const choice = this.picks.shift();
      if (choice === undefined || choice === null) return null;
      const same = (this.roots.get(SYNC_FOLDER_HANDLE) ?? this.world.bookmarks.get(this.device)?.folder) === choice;
      const handle = remember ? SYNC_FOLDER_HANDLE : `pick-${++this.picked}`;
      if (remember) this.world.bookmarks.set(this.device, { folder: choice, stale: false });
      this.world.folder(choice);
      this.roots.set(handle, choice);
      return this.info(handle, choice, same);
    });
  }

  restoreFolder(): Promise<FolderInfo | null> {
    this.calls.push('restoreFolder');
    return this.access.run(async () => {
      const mark = this.world.bookmarks.get(this.device);
      if (!mark) return null;
      if (this.world.denied) throw coded('denied', 'bookmark not resolvable');
      if (this.world.folder(mark.folder).gone) throw coded('notFound', 'the folder is not there');
      if (mark.stale) {
        mark.stale = false;
        this.bookmarkRenewals++;
      }
      this.roots.set(SYNC_FOLDER_HANDLE, mark.folder);
      return this.info(SYNC_FOLDER_HANDLE, mark.folder, true);
    });
  }

  forgetFolder(): Promise<void> {
    this.calls.push('forgetFolder');
    return this.access.run(async () => {
      this.roots.delete(SYNC_FOLDER_HANDLE);
      this.world.bookmarks.delete(this.device);
    });
  }

  release(handle: string): Promise<void> {
    this.calls.push('release');
    if (handle !== SYNC_FOLDER_HANDLE) this.roots.delete(handle);
    return Promise.resolve();
  }

  installMarker(create: boolean): Promise<boolean> {
    this.calls.push('installMarker');
    return this.access.run(async () => {
      const existed = this.world.markers.has(this.device);
      if (create) this.world.markers.add(this.device);
      return existed;
    });
  }

  list(handle: string, dir: string): Promise<FolderEntry[]> {
    this.calls.push('list');
    return this.reads.run(async () => {
      const [name, at] = this.locate(handle, dir, true);
      await this.world.hung('list', at, this.device);
      const folder = this.world.folder(name);
      const prefix = at ? `${at}/` : '';
      const out = new Map<string, FolderEntry>();
      for (const path of folder.files.keys()) {
        if (!path.startsWith(prefix) || !this.world.seen(this.device, folder, path)) continue;
        const rest = path.slice(prefix.length);
        const slash = rest.indexOf('/');
        if (slash < 0) out.set(rest, this.entry(name, path, rest));
        else out.set(rest.slice(0, slash), { name: rest.slice(0, slash), dir: true, size: 0, modified: 0, version: '', state: 'local', ubiquitous: folder.inICloud, conflicts: 0, upload: 'uploaded' });
      }
      return [...out.keys()].sort().map((k) => out.get(k)!);
    });
  }

  read(handle: string, path: string): Promise<FolderFile | null> {
    this.calls.push('read');
    return this.reads.run(async () => {
      const [name, at] = this.locate(handle, path);
      await this.world.hung('read', at, this.device);
      const v = this.world.seen(this.device, this.world.folder(name), at);
      if (!v) return null;
      if (!this.world.hasContent(this.device, name, at, v)) {
        this.world.requestDownload(this.device, name, at, v);
        throw coded('waiting', `${at} is not on this device yet`);
      }
      return { text: v.text, version: versionOf(v) };
    });
  }

  write(handle: string, path: string, text: string, mode: FolderWriteMode, version: string): Promise<{ version: string }> {
    this.calls.push('write');
    return this.writes.run(async (expired) => {
      const [name, at] = this.locate(handle, path);
      await this.world.hung('write', at, this.device);
      if (expired()) throw coded('timeout', `no answer within ${FOLDER_LIMIT_MS / 1000} s, nothing changed`);
      const v = this.world.seen(this.device, this.world.folder(name), at);
      if (v && !this.world.hasContent(this.device, name, at, v)) {
        if (mode === 'new') throw coded('conflict', `${at} exists (not on this device yet)`);
        this.world.requestDownload(this.device, name, at, v);
        throw coded('waiting', `${at} is not on this device yet`);
      }
      // check and create in one step (one coordinated write in Swift)
      if (mode === 'new' && v) throw coded('conflict', `${at} exists`);
      if (mode === 'version' && (!v || versionOf(v) !== version)) throw coded('conflict', `${at} changed`);
      return { version: versionOf(this.world.write(this.device, name, at, text)) };
    });
  }

  remove(handle: string, path: string): Promise<void> {
    this.calls.push('remove');
    return this.writes.run(async (expired) => {
      const [name, at] = this.locate(handle, path);
      await this.world.hung('remove', at, this.device);
      if (expired()) throw coded('timeout', `no answer within ${FOLDER_LIMIT_MS / 1000} s, nothing changed`);
      this.world.remove(at, name);
    });
  }

  conflictVersions(handle: string, path: string): Promise<FolderConflictVersion[]> {
    this.calls.push('conflictVersions');
    return this.reads.run(async () => {
      const [name, at] = this.locate(handle, path);
      return (this.world.folder(name).conflicts.get(at) ?? []).map((v) => ({ id: String(v.seq), modified: v.modified, device: v.writer }));
    });
  }

  /** As in Swift (R13-SIC1-B1): the state first – a placeholder waits and is never read. */
  private requireContent(name: string, at: string): void {
    const v = this.world.seen(this.device, this.world.folder(name), at);
    if (!v) throw coded('notFound', `${at} is not there`);
    if (!this.world.hasContent(this.device, name, at, v)) {
      this.world.requestDownload(this.device, name, at, v);
      throw coded('waiting', `${at} is not on this device yet`);
    }
  }

  readVersion(handle: string, path: string, id: string): Promise<string> {
    this.calls.push('readVersion');
    return this.reads.run(async () => {
      const [name, at] = this.locate(handle, path);
      this.requireContent(name, at);
      const v = (this.world.folder(name).conflicts.get(at) ?? []).find((x) => String(x.seq) === id);
      if (!v) throw coded('notFound', `no conflict version ${id} of ${at}`);
      return v.text;
    });
  }

  resolveConflicts(handle: string, path: string): Promise<void> {
    this.calls.push('resolveConflicts');
    return this.writes.run(async (expired) => {
      const [name, at] = this.locate(handle, path);
      if (!this.world.seen(this.device, this.world.folder(name), at)) return;
      this.requireContent(name, at);
      if (expired()) throw coded('timeout', `no answer within ${FOLDER_LIMIT_MS / 1000} s, nothing changed`);
      this.world.folder(name).conflicts.delete(at);
    });
  }

  prefetch(handle: string, paths: string[]): Promise<void> {
    this.calls.push('prefetch');
    return this.reads.run(async () => {
      for (const path of paths) {
        const [name, at] = this.locate(handle, path);
        const v = this.world.seen(this.device, this.world.folder(name), at);
        if (v && !this.world.hasContent(this.device, name, at, v)) this.world.requestDownload(this.device, name, at, v);
      }
    });
  }

  /** On no queue: goes through while a read or write hangs. */
  backgroundGrace(start: boolean): Promise<void> {
    this.calls.push('backgroundGrace');
    if (start && !this.graceActive) this.graceStarts++;
    this.graceActive = start;
    return Promise.resolve();
  }
}
