// The iOS sync folder as a store (r13-sic1, architecture „iCloud-Ordner“ layer 2). The native module (modules/shoji-folder, Swift)
// answers FolderPort below; folderStore turns its answers into the store contract of fileStore.ts, folderTransport puts
// httpTransport on top (cache per version, own log written whole – no appending inside a file).
// - Version of a file = modification time and size (and iOS' generation identifier where it gives a plain one), made by the module.
// - „Waiting“ is never „missing“: a file whose content is not on this device (an iCloud placeholder; an old-style „.<name>.icloud“
//   is listed under its real name) is FileStoreError 'waiting'; only a file that is not there at all is missing.
// - No call stays open longer than FOLDER_LIMIT_MS: the module ends each call itself (two serial queues, the limit counted from
//   the call, P-SIC1-4); a guard here ends it too, should the module not. A listing or read that ran out waits ('waiting'), a
//   write or removal that ran out is 'offline' (the next run tries again) – never „missing“.
// - The module's errors keep their code (FolderStoreError, P-SIC1-1): `denied` and `notFound` end the access (pick again,
//   folderDropsAccess), `waiting`, `timeout` and `notInICloud` never; folderCall is the same guard for calls outside a store.
// - Paths stay below the folder: relative, no empty, „.“, „..“ or hidden part (the module checks the same, symlinks too).
// - After each listing the sync files whose content is not here (manifest, log/, snapshot/, devices/) are fetched ahead; media
//   only when read.
// - changes(): a fingerprint of the listings of the root, log/, snapshot/ and devices/ (a folder has no change query).
// - r13-sic2: a listing carries each file's state, upload state and conflict count (the page and the sync report); every conflict
//   version of a sync file is listed as an entry of its own („dev-a~<id>.jsonl“, conflictVersionName) that reads that version –
//   the sync reads it like a renamed copy, and removing it resolves the file's conflicts, only once every version there was read.
// Pure TypeScript: the platform hands in the module and a timer.

import { APP_NAME } from '../domain/appName';
import { type ChangeBatch, type ChangeEntry, type FileStore, FileStoreError, joinPath, type RemoteEntry, storeError, type WriteCondition } from './fileStore';
import { type HttpSyncTransport, httpTransport } from './httpTransport';
import { conflictVersionName, DEVICES_DIR, LOG_DIR, MANIFEST_FILE, SNAPSHOT_DIR } from './transport';

/** Every call of the module ends within this time of the call (architecture; P-SIC1-4). */
export const FOLDER_LIMIT_MS = 10_000;
/** The handle of the remembered sync folder; a pick without remembering gets its own (P-SIC1-5). */
export const SYNC_FOLDER_HANDLE = 'sync';

/** The fixed error codes of the module (P-SIC1-1); `busy` = a picker is open already, `io` = any other file error. */
export type FolderErrorCode = 'waiting' | 'denied' | 'notFound' | 'timeout' | 'notInICloud' | 'conflict' | 'invalidPath' | 'io' | 'busy';

/** Where the content of a file is: on this device, only in iCloud (a placeholder), or on its way. */
export type FolderItemState = 'local' | 'cloud' | 'loading';
/** iCloud's upload state; 'unknown' when iOS gives no values (then never „aktuell“, architecture „Verzögerung“). */
export type FolderUploadState = 'uploaded' | 'uploading' | 'error' | 'unknown';

export interface FolderEntry {
  name: string;
  dir: boolean;
  size: number;
  /** Modification time (ms). */
  modified: number;
  /** Version tag of a file whose content is here; '' for a placeholder. */
  version: string;
  state: FolderItemState;
  /** The item lies in iCloud (isUbiquitousItem); false = only on this device. */
  ubiquitous: boolean;
  /** Unresolved conflict versions (NSFileVersion). */
  conflicts: number;
  upload: FolderUploadState;
  uploadError?: 'quota' | 'server' | 'unavailable' | 'other';
}

export interface FolderFile {
  text: string;
  version: string;
}

/** A picked or restored folder. */
export interface FolderInfo {
  handle: string;
  name: string;
  inICloud: boolean;
  /** The same folder as the remembered one (then the sync keeps its base). */
  sameAsRemembered: boolean;
}

export interface FolderConflictVersion {
  id: string;
  modified: number;
  device: string;
}

/** „new“ = only when missing (check and create in one coordinated write), „version“ = only at that version, „always“. */
export type FolderWriteMode = 'new' | 'version' | 'always';

/**
 * The native module (Swift, modules/shoji-folder). Errors carry `code` (FolderErrorCode). Paths are relative to the folder of
 * `handle`. Reads (list, read, prefetch, versions) and writes (write, remove, resolveConflicts) run on two serial queues, each call
 * ends within FOLDER_LIMIT_MS of the call ('timeout'); backgroundGrace and release run on neither.
 */
export interface FolderPort {
  /** The folder picker (not a copy); null = cancelled. `remember` = the sync folder (bookmark), else an own handle until release(). */
  pickFolder(remember: boolean): Promise<FolderInfo | null>;
  /** The remembered folder at start; null = none remembered; 'denied' or 'notFound' = pick it again. */
  restoreFolder(): Promise<FolderInfo | null>;
  forgetFolder(): Promise<void>;
  release(handle: string): Promise<void>;
  /** Whether the marker of this installation was there; `create` sets it afterwards (Application Support, no backup). */
  installMarker(create: boolean): Promise<boolean>;
  /** Entries of a folder ('' = the folder itself), metadata only; a missing subfolder is empty. */
  list(handle: string, dir: string): Promise<FolderEntry[]>;
  /** null = no file and no placeholder; content not here = 'waiting' (and its download started). */
  read(handle: string, path: string): Promise<FolderFile | null>;
  write(handle: string, path: string, text: string, mode: FolderWriteMode, version: string): Promise<{ version: string }>;
  remove(handle: string, path: string): Promise<void>;
  conflictVersions(handle: string, path: string): Promise<FolderConflictVersion[]>;
  readVersion(handle: string, path: string, id: string): Promise<string>;
  resolveConflicts(handle: string, path: string): Promise<void>;
  /** Starts the download of files whose content is not here; never waits for it. */
  prefetch(handle: string, paths: string[]): Promise<void>;
  /** A last run when the app leaves the foreground (start) and its end. */
  backgroundGrace(start: boolean): Promise<void>;
}

/** A timer of the platform: runs `fn` after `ms`, the result stops it (tests move their clock). */
export type FolderTimer = (ms: number, fn: () => void) => () => void;

export interface FolderStoreOptions {
  /** Name in messages („iCloud Drive“, „der Ordner“). */
  label: string;
  after: FolderTimer;
}

export const FOLDER_DENIED_TEXT = `${APP_NAME} darf den Sync-Ordner nicht mehr öffnen. Bitte den Ordner neu wählen.`;
export const FOLDER_GONE_TEXT = 'Der Sync-Ordner ist nicht mehr da (gelöscht oder verschoben). Bitte den Ordner neu wählen – von selbst wird er nie neu angelegt.';
/** A picked folder outside iCloud Drive (FolderInfo.inICloud false, code `notInICloud`): allowed, said once under the place (SIC1 Anf. 5). */
export const FOLDER_LOCAL_TEXT = 'Dieser Ordner liegt nur auf diesem Gerät.';
const BUSY_TEXT = 'Die Ordnerwahl ist schon offen.';
const slowText = (label: string) => `${label} antwortet gerade nicht (über ${FOLDER_LIMIT_MS / 1000} s). Auf diesem Gerät geht alles weiter; der nächste Abgleich versucht es erneut.`;

/** A store error that keeps the module's code (P-SIC1-1: syncStore's dropsFolder and messages know the codes). */
export class FolderStoreError extends FileStoreError {
  constructor(
    kind: FileStoreError['kind'],
    message: string,
    readonly code: FolderErrorCode,
  ) {
    super(kind, message);
    this.name = 'FolderStoreError';
  }
}

const FOLDER_CODES: readonly string[] = ['waiting', 'denied', 'notFound', 'timeout', 'notInICloud', 'conflict', 'invalidPath', 'io', 'busy'] satisfies readonly FolderErrorCode[];

/** The module's code of an error (raw from the module or kept in a FolderStoreError); undefined for any other error. */
export function folderCodeOf(e: unknown): FolderErrorCode | undefined {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === 'string' && FOLDER_CODES.includes(code) ? (code as FolderErrorCode) : undefined;
}

/**
 * Does the code end this session's access to the folder (pick it again)? Withdrawn right and a folder that is gone do; waiting,
 * a timeout (the next run tries again) and a folder outside iCloud (allowed) never (P-SIC1-1).
 */
export function folderDropsAccess(code: FolderErrorCode | undefined): boolean {
  return code === 'denied' || code === 'notFound';
}

/**
 * The module's error as the store's, its code kept: 'waiting' stays waiting, a timeout waits (`ranOut` 'waiting': listings,
 * reads, restoring) or is offline (writes, removals), never missing.
 */
export function folderStoreError(e: unknown, label: string, path: string, ranOut: 'waiting' | 'offline'): FileStoreError {
  if (e instanceof FileStoreError) return e;
  const code = folderCodeOf(e);
  switch (code) {
    case 'waiting':
      return new FolderStoreError('waiting', storeError('waiting', label, { detail: `„${path}“` }).message, code);
    case 'timeout':
      return new FolderStoreError(ranOut, slowText(label), code);
    case 'denied':
      return new FolderStoreError('forbidden', FOLDER_DENIED_TEXT, code);
    case 'notFound':
      return new FolderStoreError('not-found', FOLDER_GONE_TEXT, code);
    case 'notInICloud':
      return new FolderStoreError('invalid', FOLDER_LOCAL_TEXT, code);
    case 'conflict':
      return new FolderStoreError('conflict', storeError('conflict', label).message, code);
    case 'busy':
      return new FolderStoreError('conflict', BUSY_TEXT, code);
    case 'invalidPath':
      return new FolderStoreError('invalid', storeError('invalid', label, { detail: `Pfad „${path}“` }).message, code);
    default:
      return new FolderStoreError('server', storeError('server', label, { detail: e instanceof Error ? e.message : String(e) }).message, 'io');
  }
}

/** One call of the module, ended here too after FOLDER_LIMIT_MS (should the module not end it); errors as folderStoreError. */
export function folderCall<T>(fn: () => Promise<T>, options: FolderStoreOptions, path: string, ranOut: 'waiting' | 'offline'): Promise<T> {
  const { label, after } = options;
  return new Promise<T>((resolve, reject) => {
    const stop = after(FOLDER_LIMIT_MS, () => reject(new FolderStoreError(ranOut, slowText(label), 'timeout')));
    Promise.resolve()
      .then(fn)
      .then(
        (value) => {
          stop();
          resolve(value);
        },
        (e: unknown) => {
          stop();
          reject(folderStoreError(e, label, path, ranOut));
        },
      );
  });
}

/** The folders whose files are fetched ahead after a listing (the root only for the manifest), and whose listings make changes(). */
const WATCHED = ['', LOG_DIR, SNAPSHOT_DIR, DEVICES_DIR];

/** A path below the folder, checked (G2): relative, every part non-empty and not hidden („.“, „..“, „.x“); '' only for a listing. */
export function folderPath(path: string, allowRoot = false): string {
  if (path === '' && allowRoot) return path;
  const parts = path.split('/');
  if (path === '' || parts.some((p) => p === '' || p.startsWith('.') || p.includes('\\') || p.includes('\0'))) {
    throw new FileStoreError('invalid', `Pfad „${path}“ liegt nicht im Sync-Ordner`);
  }
  return path;
}

/** A store over the folder of `handle`. */
export function folderStore(port: FolderPort, handle: string, options: FolderStoreOptions): FileStore {
  const { label } = options;
  const call = <T>(fn: () => Promise<T>, path: string, ranOut: 'waiting' | 'offline'): Promise<T> => folderCall(fn, options, path, ranOut);
  /**
   * r13-sic2 (architecture „Konflikte“): the conflict versions (NSFileVersion) of a sync file are listed as entries of their own
   * (conflictVersionName) – path of the entry → the file and the version's id; the ids read per file, so resolving never drops a
   * version that came after the reading.
   */
  const versionEntries = new Map<string, { path: string; id: string }>();
  const versionsRead = new Map<string, Set<string>>();

  const versionOf = (e: FolderEntry): string => (e.state === 'local' ? e.version : `${e.state}:${e.version}`);

  const list = async (dir: string): Promise<RemoteEntry[]> => {
    const entries = await call(() => port.list(handle, folderPath(dir, true)), dir || '/', 'waiting');
    const out: RemoteEntry[] = [];
    for (const e of entries) {
      if (e.dir) {
        out.push({ name: `${e.name}/`, version: '', size: e.size });
        continue;
      }
      out.push({ name: e.name, version: versionOf(e), size: e.size, state: e.state, upload: e.upload, ...(e.uploadError ? { uploadError: e.uploadError } : {}), ...(e.conflicts ? { conflicts: e.conflicts } : {}) });
      if (!e.conflicts || !WATCHED.includes(dir)) continue;
      const path = joinPath(dir, e.name);
      const found = await call(() => port.conflictVersions(handle, folderPath(path)), path, 'waiting').catch(() => [] as FolderConflictVersion[]);
      for (const v of found) {
        const name = conflictVersionName(e.name, v.id);
        versionEntries.set(joinPath(dir, name), { path, id: v.id });
        out.push({ name, version: `v:${v.id}`, size: 0, state: 'local', conflictVersion: true });
      }
    }
    if (WATCHED.includes(dir)) {
      const ahead = entries.filter((e) => !e.dir && e.state !== 'local' && (dir !== '' || e.name === MANIFEST_FILE)).map((e) => joinPath(dir, e.name));
      if (ahead.length) call(() => port.prefetch(handle, ahead), dir || '/', 'waiting').catch(() => undefined);
    }
    return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  };

  /** A conflict version: its text (the file's content must be here first, the module checks it). */
  const readVersion = async (path: string, at: { path: string; id: string }): Promise<{ kind: 'file'; text: string; version: string }> => {
    const text = await call(() => port.readVersion(handle, folderPath(at.path), at.id), path, 'waiting');
    const read = versionsRead.get(at.path) ?? new Set<string>();
    read.add(at.id);
    versionsRead.set(at.path, read);
    return { kind: 'file', text, version: `v:${at.id}` };
  };

  /**
   * „Removing“ a conflict version = resolving the file's conflicts after its owner wrote the united file (architecture: „schreibt
   * sie und löst erst danach die Konflikte“) – only when every version there now was read, else nothing (the next run reads it).
   */
  const resolveVersion = async (path: string, at: { path: string; id: string }): Promise<void> => {
    const now = await call(() => port.conflictVersions(handle, folderPath(at.path)), path, 'offline');
    const read = versionsRead.get(at.path) ?? new Set<string>();
    if (!now.every((v) => read.has(v.id))) return;
    await call(() => port.resolveConflicts(handle, folderPath(at.path)), path, 'offline');
    versionsRead.delete(at.path);
    for (const [entry, v] of versionEntries) if (v.path === at.path) versionEntries.delete(entry);
  };

  const write = (path: string, text: string, condition: WriteCondition): Promise<{ version: string }> => {
    const [mode, version]: [FolderWriteMode, string] = 'ifNew' in condition ? ['new', ''] : 'ifVersion' in condition ? ['version', condition.ifVersion] : ['always', ''];
    return call(() => port.write(handle, folderPath(path), text, mode, version), path, 'offline');
  };

  const changes = async (token?: string): Promise<ChangeBatch> => {
    const now = new Map<string, string>();
    for (const dir of WATCHED) for (const e of await list(dir)) if (!e.name.endsWith('/')) now.set(joinPath(dir, e.name), e.version);
    const next = JSON.stringify([...now].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    if (token === undefined) return { token: next, entries: [] };
    let before: Map<string, string>;
    try {
      before = new Map(JSON.parse(token) as [string, string][]);
    } catch {
      return { token: next, entries: [{}] }; // an unreadable token: something may have changed
    }
    const entries: ChangeEntry[] = [...now].filter(([path, version]) => before.get(path) !== version).map(([path, version]) => ({ path, version }));
    for (const path of before.keys()) if (!now.has(path)) entries.push({ path, deleted: true });
    return { token: next, entries };
  };

  return {
    label,
    list,
    read: async (path, knownVersion) => {
      const version = versionEntries.get(path);
      if (version) return readVersion(path, version);
      const file = await call(() => port.read(handle, folderPath(path)), path, 'waiting');
      if (!file) return { kind: 'missing' };
      if (knownVersion !== undefined && knownVersion === file.version) return { kind: 'unchanged' };
      return { kind: 'file', text: file.text, version: file.version };
    },
    write,
    remove: (path) => {
      const version = versionEntries.get(path);
      if (version) return resolveVersion(path, version);
      return call(() => port.remove(handle, folderPath(path)), path, 'offline');
    },
    changes,
  };
}

/** The transport of the sync folder: httpTransport over folderStore, as a folder kept in step by iCloud (delayed listing). */
export function folderTransport(port: FolderPort, handle: string, options: FolderStoreOptions): HttpSyncTransport & { requestDownload(): Promise<void> } {
  const store = folderStore(port, handle, options);
  return {
    ...httpTransport(store, { localFolder: true }),
    // V-4: before the second look at a seemingly empty folder – the listings start the downloads of what is not here yet
    requestDownload: async () => {
      for (const dir of WATCHED) await store.list(dir).catch(() => []);
    },
  };
}
