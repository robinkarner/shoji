// A folder that a cloud client keeps in step between devices (r13-su1, the „schwierige Attrappe“ of the storage conformance
// series, also the folder double of the waiting tests): every device has its own view of one shared folder, as with iCloud
// Drive, OneDrive or Google Drive for the desktop. What makes it difficult, each switchable:
// - late listings: what another device writes shows in this device's listing only after a delay (up to `maxDelayMs`, drawn per
//   write); the own writes show at once (the local disk);
// - conflict copies: writing a file whose newer version from another device has not arrived here yet leaves this device's version
//   as „<name> (1).<ext>“ (the cloud client keeps the other one under the name) – also for „only when missing“;
// - duplicate delivery: with `duplicates` a write may also leave the previous content as „<name> (2).<ext>“ (an older copy that
//   arrives again);
// - swapped delivery: each write draws its own delay, so files arrive in another order than they were written;
// - placeholders: `placeholder(path)` – the file is listed under its name but its content is not on this device; reading it is
//   a FileStoreError 'waiting', never „missing“ or empty.
// The clock is the folder's own (`now`, moved by `advance`); randomness is a seeded generator (runs are reproducible). Node only.

import { FileStoreError } from '../../src/core/sync/fileStore';
import { ASSETS_DIR, assertAssetPath, assertSafeFileName, LOG_DIR, LOG_EXT, SNAPSHOT_DIR, SNAPSHOT_EXT, splitSyncPath, type SyncTransport } from '../../src/core/sync/transport';

interface Version {
  text: string;
  writer: string;
  seq: number;
  visibleAt: number;
}

export interface CloudFolderOptions {
  /** Longest delay until another device sees a write (ms); 0 = at once. */
  maxDelayMs?: number;
  /** Shortest delay (default 0): with min = max every write arrives exactly so late. */
  minDelayMs?: number;
  /** Conflict copies „(1)“ when a write meets a newer foreign version not seen yet. */
  conflictCopies?: boolean;
  /** Each write may leave the previous content again as „(2)“ (every third write, by the seeded generator). */
  duplicates?: boolean;
  seed?: number;
  /** Start of the folder's clock (ms). */
  now?: number;
}

export const CLOUD_WAITING_TEXT = 'Die Datei ist noch nicht auf diesem Gerät – der Abgleich wartet auf den Speicher.';

const copyName = (path: string, n: number) => {
  const dot = path.lastIndexOf('.');
  return dot > path.lastIndexOf('/') ? `${path.slice(0, dot)} (${n})${path.slice(dot)}` : `${path} (${n})`;
};

export class CloudFolder {
  now: number;
  readonly files = new Map<string, Version[]>();
  /** Paths whose content is not on any other device yet (listed, reading waits). */
  readonly placeholders = new Set<string>();
  private seq = 0;
  private rnd: number;
  private readonly opts: Required<Omit<CloudFolderOptions, 'now' | 'seed'>>;

  constructor(options: CloudFolderOptions = {}) {
    this.now = options.now ?? Date.UTC(2026, 10, 13, 9, 0, 0);
    this.rnd = options.seed ?? 7;
    this.opts = {
      maxDelayMs: options.maxDelayMs ?? 0,
      minDelayMs: options.minDelayMs ?? 0,
      conflictCopies: options.conflictCopies ?? false,
      duplicates: options.duplicates ?? false,
    };
  }

  /** Seeded generator in [0, 1). */
  random(): number {
    this.rnd = (Math.imul(this.rnd, 1103515245) + 12345) >>> 0;
    return this.rnd / 2 ** 32;
  }

  advance(ms: number): void {
    this.now += ms;
  }

  /** Everything written so far has arrived everywhere. */
  settle(): void {
    this.advance(this.opts.maxDelayMs + 1);
  }

  /** The newest version of `path` this device sees; undefined = none. */
  seen(device: string, path: string): Version | undefined {
    const versions = this.files.get(path) ?? [];
    for (let i = versions.length - 1; i >= 0; i--) {
      const v = versions[i];
      if (v.writer === device || v.visibleAt <= this.now) return v;
    }
    return undefined;
  }

  /** The newest version of `path` anywhere (the cloud's own view). */
  latest(path: string): Version | undefined {
    const versions = this.files.get(path);
    return versions?.[versions.length - 1];
  }

  private add(path: string, text: string, writer: string, delay: number): void {
    const list = this.files.get(path) ?? [];
    list.push({ text, writer, seq: ++this.seq, visibleAt: this.now + delay });
    this.files.set(path, list);
  }

  /** A write of `device`: conflict copies and duplicate deliveries as switched on. */
  write(device: string, path: string, text: string): void {
    const delay = this.opts.minDelayMs + Math.round(this.random() * (this.opts.maxDelayMs - this.opts.minDelayMs));
    const newest = this.latest(path);
    const before = this.seen(device, path);
    if (this.opts.conflictCopies && newest && newest !== before && newest.writer !== device) {
      // a newer foreign version this device has not seen: the cloud keeps that one under the name, this one as a copy
      this.add(copyName(path, 1), text, device, delay);
      return;
    }
    if (this.opts.duplicates && before && this.random() < 1 / 3) this.add(copyName(path, 2), before.text, device, delay);
    this.add(path, text, device, delay);
    this.placeholders.delete(path);
  }

  /** A file put in by another program or device, seen everywhere at once. */
  put(path: string, text: string, writer = 'außen'): void {
    this.add(path, text, writer, 0);
  }

  /** Only the placeholder of `path` is on the devices (not downloaded): listed, reading waits. */
  placeholder(path: string): void {
    this.placeholders.add(path);
  }

  /** The content of `path` arrived. */
  download(path: string): void {
    this.placeholders.delete(path);
  }

  /** Every file and its newest content (the cloud's view). */
  dump(): Map<string, string> {
    const out = new Map<string, string>();
    for (const [path, versions] of this.files) out.set(path, versions[versions.length - 1].text);
    return out;
  }

  /** Paths this device lists below `dir` (direct entries; folders end with "/"). */
  private entries(device: string, dir: string): string[] {
    const prefix = dir ? `${dir}/` : '';
    const out = new Set<string>();
    for (const path of this.files.keys()) {
      if (!path.startsWith(prefix) || !this.seen(device, path)) continue;
      const rest = path.slice(prefix.length);
      const slash = rest.indexOf('/');
      out.add(slash < 0 ? rest : rest.slice(0, slash + 1));
    }
    return [...out].sort();
  }

  /** Content of `path` for `device`: undefined when missing; a placeholder waits. */
  private read(device: string, path: string): string | undefined {
    const v = this.seen(device, path);
    if (!v) return undefined;
    if (this.placeholders.has(path) && v.writer !== device) throw new FileStoreError('waiting', CLOUD_WAITING_TEXT);
    return v.text;
  }

  /** The transport of one device (its own view of the folder). */
  view(device: string): SyncTransport & { readonly delayedListing: true } {
    const listIn = (dir: string, ext: string) => this.entries(device, dir).filter((n) => !n.endsWith('/') && n.endsWith(ext));
    return {
      delayedListing: true,
      listLogs: async () => listIn(LOG_DIR, LOG_EXT),
      readLog: async (name) => this.read(device, `${LOG_DIR}/${name}`) ?? '',
      appendLog: async (name, text) => {
        assertSafeFileName(name);
        const path = `${LOG_DIR}/${name}`;
        this.write(device, path, (this.read(device, path) ?? '') + text);
      },
      writeLog: async (name, text) => {
        assertSafeFileName(name);
        this.write(device, `${LOG_DIR}/${name}`, text);
      },
      listSnapshots: async () => listIn(SNAPSHOT_DIR, SNAPSHOT_EXT),
      readSnapshot: async (name) => this.read(device, `${SNAPSHOT_DIR}/${name}`),
      writeSnapshot: async (name, text) => {
        assertSafeFileName(name);
        this.write(device, `${SNAPSHOT_DIR}/${name}`, text);
      },
      readFile: async (path) => this.read(device, splitSyncPath(path).filter(Boolean).join('/')),
      writeFile: async (path, text) => this.write(device, splitSyncPath(path).filter(Boolean).join('/'), text),
      createFile: async (path, text) => {
        const p = splitSyncPath(path).filter(Boolean).join('/');
        if (this.read(device, p) !== undefined) return false;
        this.write(device, p, text);
        return true;
      },
      listFiles: async (dir) => this.entries(device, dir),
      readAsset: async (path) => this.read(device, assertAssetPath(path).join('/')),
      writeAsset: async (path, text) => {
        const p = assertAssetPath(path).join('/');
        if (!p.startsWith(`${ASSETS_DIR}/`) || this.read(device, p) !== undefined) return false;
        this.write(device, p, text);
        return true;
      },
    };
  }
}
