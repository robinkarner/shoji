// SyncTransport over a remote file store (r13-s2 requirement 1) – the same transport for every HTTP provider (GitHub, WebDAV,
// later Google Drive, OneDrive, Dropbox). What it adds to the plain store:
// - Cache per file by version tag: a listing says which files changed; unchanged files come from memory without a request.
//   Reads without a listing (manifest) ask conditionally (knownVersion → „unchanged“, a 304 costs nothing at GitHub).
// - Own writes are authoritative: the own log is kept here and uploaded whole on append (a store cannot append); a file this
//   transport wrote shows up in listings even when the store lists it late (eventual consistency right after a write) and is
//   never re-read. Only this device writes its log, snapshot and device file – a second writer (another tab with the same
//   device id) shows as a failed condition ('conflict'): the cache of that file is dropped and the run fails, the next run reads
//   the new state and counts its sequence numbers from there.
// - At most a few requests at the same time: after a listing the changed files are fetched ahead through a limiter (runSync
//   reads them one by one); writes always one after another.
// Every file of log/ is read – also foreign extra files like conflict copies of a cloud client („abc (1).jsonl“).
// r13-s3a (A10): where the store has a change query, pollChanges says whether anything changed since the last query – the start
// value is fetched before the first access of the first run, the token lives in memory only; own writes (also media) and
// versions this transport has seen already do not count; a deletion and a change without a known path count.
// r13-su2 (P-SU2-3): a sync file (isSyncFile) counts as changed until a run read the version the query named – compared with what
// was read, never with the newest listing (an iCloud placeholder listed, not readable yet, still counts once it arrived); own
// removals (copies, compacted sections) are no change. Over the iOS folder the query is folderStore.changes (a fingerprint).

import { type ChangeBatch, type ChangeEntry, createLimiter, FileStoreError, type FileStore, joinPath, type RemoteEntry, type WriteCondition } from './fileStore';
import {
  assertAssetPath,
  assertCopyName,
  assertSafeFileName,
  DEVICE_EXT,
  DEVICES_DIR,
  type InventoryEntry,
  LOG_DIR,
  LOG_EXT,
  isSyncFile,
  SNAPSHOT_DIR,
  SNAPSHOT_EXT,
  splitReadPath,
  splitSyncPath,
  type SyncTransport,
} from './transport';

export interface HttpTransportOptions {
  /** Most read requests at the same time (default 4). */
  concurrency?: number;
  /**
   * r13-sic1: the store is a folder on this device that iCloud keeps in step (folderStore.ts). Its listing lags behind the other
   * devices (delayedListing), own writes show in it at once, and another writer can replace an own file (a conflict winner, a
   * second installation): nothing written here is trusted over the folder – reads go by the folder's version, conditions by the
   * version last read or written.
   */
  localFolder?: boolean;
}

interface Known {
  version: string;
  text: string;
}

/** The transport plus a look inside for tests and the page (requests saved by the cache). */
export interface HttpSyncTransport extends SyncTransport {
  /** r13-s6: media files, straight from the store (never cached). */
  readAsset(path: string): Promise<string | undefined>;
  writeAsset(path: string, text: string): Promise<boolean>;
  /** Files served from the cache instead of the store since the transport was made. */
  readonly cacheHits: () => number;
  /** Forget everything cached (after „Trennen“ or a changed connection). */
  clear(): void;
  /**
   * r13-s3a (A10): did anything change in the store since the last query (or the first access)? Without a change query in the
   * store, before the start value and after the store refused the query for good: { changed: false }. Errors as the store's.
   */
  pollChanges(): Promise<{ changed: boolean }>;
  /** The store answers change queries (false once it refused them for good, e.g. a work account without delta). */
  readonly canPoll: () => boolean;
}

/** Kinds after which a change query is given up for this transport (A10: „ohne Erfolg entfällt die Abfrage dort“). */
const POLL_GIVE_UP: ReadonlySet<string> = new Set(['invalid', 'not-found', 'forbidden']);

export function httpTransport(store: FileStore, options: HttpTransportOptions = {}): HttpSyncTransport {
  const limit = createLimiter(Math.max(1, options.concurrency ?? 4));
  const localFolder = options.localFolder === true;
  /** Content by path, with the version it was read or written at. */
  const cache = new Map<string, Known>();
  /** Files this transport wrote: trusted over any listing until a write of them fails. */
  const own = new Map<string, Known>();
  /** Version per file from the newest listing of its folder. */
  const latest = new Map<string, string>();
  /** r13-sic2: what the newest listing said of each file besides its version (iCloud states; only a folder store gives them). */
  const states = new Map<string, Omit<RemoteEntry, 'name' | 'version' | 'size'>>();
  /** Folders listed at least once (a file missing there does not exist – unless the listing is late, see own). */
  const listedDirs = new Set<string>();
  /** Reads started right after a listing (changed files), consumed by the next read of that path. */
  const pending = new Map<string, Promise<string | undefined>>();
  let writes: Promise<unknown> = Promise.resolve();
  let hits = 0;
  /** A10: every version this transport wrote, by path (media too) – a change query's report of them is no change. */
  const written = new Map<string, string>();
  let changeToken: string | undefined;
  let starting: Promise<void> | undefined;
  let pollOff = !store.changes;

  const giveUp = (e: unknown) => {
    if (e instanceof FileStoreError && POLL_GIVE_UP.has(e.kind)) pollOff = true;
  };

  /** The start value of the change query, once, before the first access (failures only cost the query). */
  const ensureStart = (): Promise<void> => {
    if (pollOff || changeToken !== undefined || !store.changes) return Promise.resolve();
    starting ??= store
      .changes()
      .then((b) => {
        changeToken = b.token;
      }, giveUp)
      .finally(() => {
        starting = undefined;
      });
    return starting;
  };

  /** A reported change that is not ours and not seen yet (media and other files; sync files go by `unread`). */
  const foreign = (e: ChangeEntry): boolean => {
    if (!e.path || e.deleted || !e.version) return true;
    return written.get(e.path) !== e.version && latest.get(e.path) !== e.version && cache.get(e.path)?.version !== e.version;
  };
  /**
   * r13-su2 (P-SU2-3): sync files a change query named, with the version it named – foreign changed until a run read that version
   * (compared with what was read, never with the newest listing: a file a run listed but could not read yet – an iCloud placeholder
   * – still counts after it arrived) or this transport wrote it.
   */
  const unread = new Map<string, string>();
  /** r13-su2: paths this transport removed (copies, compacted sections) – their deletion in a change query is no foreign change. */
  const removedHere = new Set<string>();
  const readOrOwn = (path: string, version: string) => cache.get(path)?.version === version || written.get(path) === version;

  const dirOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

  const forget = (path: string) => {
    cache.delete(path);
    own.delete(path);
    latest.delete(path);
    states.delete(path);
    pending.delete(path);
  };

  /** Content of `path` from cache or store (no own/pending shortcut). */
  const fetchAt = async (path: string): Promise<string | undefined> => {
    await ensureStart();
    const cached = cache.get(path);
    const listed = latest.get(path);
    if (cached && listed && listed === cached.version) {
      hits++;
      return cached.text;
    }
    const r = await limit(() => store.read(path, cached?.version || undefined));
    if (r.kind === 'missing') {
      cache.delete(path);
      return undefined;
    }
    if (r.kind === 'unchanged') {
      if (cached) {
        hits++;
        return cached.text;
      }
      // a store must not say „unchanged“ without a known version – read again without one
      const again = await limit(() => store.read(path));
      if (again.kind !== 'file') return undefined;
      cache.set(path, { version: again.version, text: again.text });
      return again.text;
    }
    cache.set(path, { version: r.version, text: r.text });
    return r.text;
  };

  const readAt = async (path: string): Promise<string | undefined> => {
    const mine = localFolder ? undefined : own.get(path);
    if (mine) return mine.text;
    const ahead = pending.get(path);
    if (ahead) {
      pending.delete(path);
      return ahead;
    }
    return fetchAt(path);
  };

  /** Entries of `dir` as listFiles reports them; refreshes the versions and starts reads of changed files ending in `prefetchExt`. */
  const list = async (dir: string, prefetchExt?: string): Promise<string[]> => {
    await ensureStart();
    const entries = await limit(() => store.list(dir));
    listedDirs.add(dir);
    const names = new Set<string>();
    const files = new Set<string>();
    for (const e of entries) {
      names.add(e.name);
      if (e.name.endsWith('/')) continue;
      const path = joinPath(dir, e.name);
      files.add(path);
      latest.set(path, e.version);
      const { state, upload, uploadError, conflicts, conflictVersion } = e;
      if (state !== undefined || upload !== undefined || conflicts !== undefined || conflictVersion) {
        states.set(path, { ...(state ? { state } : {}), ...(upload ? { upload } : {}), ...(uploadError ? { uploadError } : {}), ...(conflicts ? { conflicts } : {}), ...(conflictVersion ? { conflictVersion } : {}) });
      } else states.delete(path);
    }
    // files gone from the listing: forget their versions (a late listing of an own write is covered below)
    for (const path of [...latest.keys()]) {
      if (dirOf(path) === dir && !files.has(path)) {
        latest.delete(path);
        states.delete(path);
        if (!own.has(path)) cache.delete(path);
      }
    }
    // late listings: what this transport wrote is there, even when the store does not list it yet (a local folder lists it at once)
    for (const path of localFolder ? [] : own.keys()) {
      const parent = dirOf(path);
      if (parent === dir) names.add(path.slice(parent ? parent.length + 1 : 0));
      else if (dir === '' && parent !== '') names.add(`${parent.split('/')[0]}/`);
      else if (parent.startsWith(`${dir}/`)) names.add(`${parent.slice(dir.length + 1).split('/')[0]}/`);
    }
    if (prefetchExt) {
      for (const path of files) {
        if (!path.endsWith(prefetchExt) || own.has(path)) continue;
        const cached = cache.get(path);
        if (cached && cached.version === latest.get(path)) continue;
        const p = fetchAt(path);
        p.catch(() => undefined); // consumed (and rethrown) by the read of this path
        pending.set(path, p);
      }
    }
    return [...names].sort();
  };

  /** One write at a time; a failed condition drops what is known of that file. */
  const write = (path: string, text: string, condition: WriteCondition): Promise<void> => {
    const job = writes.then(async () => {
      try {
        const { version } = await store.write(path, text, condition);
        if (version) written.set(path, version);
        const known = { version, text };
        own.set(path, known);
        cache.set(path, known);
        // a local folder: only a listing says what is there now (another writer may have replaced the file since)
        if (version && !localFolder) latest.set(path, version);
      } catch (e) {
        // a second writer of this device's files (another tab): nothing known of own files is trusted any more
        if (e instanceof FileStoreError && e.kind === 'conflict') {
          forget(path);
          own.clear();
        }
        throw e;
      }
    });
    writes = job.catch(() => undefined);
    return job;
  };

  /** Condition for replacing `path`: at the known version, as new where the folder listing has no such file, else unconditional. */
  const replaceCondition = (path: string): WriteCondition => {
    const version = localFolder ? cache.get(path)?.version : (own.get(path)?.version ?? (latest.has(path) ? cache.get(path)?.version : undefined));
    if (version) return { ifVersion: version };
    if (listedDirs.has(dirOf(path)) && !latest.has(path)) return { ifNew: true };
    return { overwrite: true };
  };

  const append = async (path: string, text: string) => {
    const current = await readAt(path);
    const next = (current ?? '') + text;
    const version = localFolder ? cache.get(path)?.version : (own.get(path)?.version ?? cache.get(path)?.version);
    await write(path, next, current === undefined ? { ifNew: true } : version ? { ifVersion: version } : { overwrite: true });
  };

  const inDir = (dir: string, name: string) => {
    assertSafeFileName(name);
    return joinPath(dir, name);
  };

  /**
   * r13-sic2 (P-SIC2-1): removes a copy (one write at a time) – at the version read, where the store checks it; afterwards nothing
   * of it is known any more.
   */
  const removeCopy = (dir: string, name: string, ext: string, version?: string): Promise<void> => {
    assertCopyName(name, ext);
    const path = joinPath(dir, name);
    const at = version ?? cache.get(path)?.version ?? latest.get(path);
    const job = writes.then(async () => {
      await store.remove(path, at || undefined);
      forget(path);
      unread.delete(path);
      removedHere.add(path);
    });
    writes = job.catch(() => undefined);
    return job;
  };

  return {
    ...(localFolder ? { delayedListing: true } : {}),
    listLogs: async () => (await list(LOG_DIR, LOG_EXT)).filter((n) => !n.endsWith('/') && n.endsWith(LOG_EXT)),
    readLog: async (name) => (await readAt(joinPath(LOG_DIR, name))) ?? '',
    appendLog: async (name, text) => append(inDir(LOG_DIR, name), text),
    writeLog: async (name, text) => {
      const path = inDir(LOG_DIR, name);
      await write(path, text, replaceCondition(path));
    },
    listSnapshots: async () => (await list(SNAPSHOT_DIR, SNAPSHOT_EXT)).filter((n) => !n.endsWith('/') && n.endsWith(SNAPSHOT_EXT)),
    readSnapshot: async (name) => readAt(joinPath(SNAPSHOT_DIR, name)),
    writeSnapshot: async (name, text) => {
      const path = inDir(SNAPSHOT_DIR, name);
      await write(path, text, replaceCondition(path));
    },
    removeLog: (name, version) => removeCopy(LOG_DIR, name, LOG_EXT, version),
    removeSnapshot: (name, version) => removeCopy(SNAPSHOT_DIR, name, SNAPSHOT_EXT, version),
    removeDeviceCopy: (name, version) => removeCopy(DEVICES_DIR, name, DEVICE_EXT, version),
    inventory: (): InventoryEntry[] =>
      [...latest]
        .map(([path, version]): InventoryEntry => {
          const s = states.get(path);
          return {
            path,
            version,
            waiting: s?.state !== undefined && s.state !== 'local',
            ...(s?.upload ? { upload: s.upload } : {}),
            ...(s?.uploadError ? { uploadError: s.uploadError } : {}),
            ...(s?.conflicts ? { conflicts: s.conflicts } : {}),
            ...(s?.conflictVersion ? { conflictVersion: true } : {}),
          };
        })
        .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
    // R13-SIC2-B1: also a listed copy of a device file (read only)
    readFile: async (path) => readAt(joinPath(...splitReadPath(path))),
    writeFile: async (path, text) => {
      const p = joinPath(...splitSyncPath(path));
      await write(p, text, replaceCondition(p));
    },
    createFile: async (path, text) => {
      const p = joinPath(...splitSyncPath(path));
      try {
        await write(p, text, { ifNew: true });
        return true;
      } catch (e) {
        if (e instanceof FileStoreError && e.kind === 'conflict') return false;
        throw e;
      }
    },
    listFiles: async (dir) => list(dir),
    // r13-s6: media files straight from the store – never cached (a few MB each) and written only when missing (idempotent: the
    // name is the content's). A failed „only new“ is the file there already.
    readAsset: async (path) => {
      const p = joinPath(...assertAssetPath(path));
      const r = await limit(() => store.read(p));
      return r.kind === 'file' ? r.text : undefined;
    },
    writeAsset: async (path, text) => {
      const p = joinPath(...assertAssetPath(path));
      const job = writes.then(async () => {
        try {
          const { version } = await store.write(p, text, { ifNew: true });
          if (version) written.set(p, version);
          return true;
        } catch (e) {
          if (e instanceof FileStoreError && e.kind === 'conflict') return false;
          throw e;
        }
      });
      writes = job.catch(() => undefined);
      return job;
    },
    cacheHits: () => hits,
    clear: () => {
      cache.clear();
      own.clear();
      latest.clear();
      states.clear();
      listedDirs.clear();
      pending.clear();
      written.clear();
      unread.clear();
      removedHere.clear();
      changeToken = undefined;
    },
    pollChanges: async () => {
      if (pollOff || !store.changes || changeToken === undefined) return { changed: false };
      let batch: ChangeBatch;
      try {
        batch = await store.changes(changeToken);
      } catch (e) {
        giveUp(e);
        throw e;
      }
      changeToken = batch.token;
      let changed = false;
      for (const e of batch.entries) {
        if (e.path && isSyncFile(e.path)) {
          // r13-su2 (P-SU2-3): a sync file counts until its named version is read; an own removal is no change
          if (e.deleted) {
            unread.delete(e.path);
            if (!removedHere.delete(e.path)) changed = true;
          } else if (!e.version) changed = true;
          else if (!readOrOwn(e.path, e.version)) unread.set(e.path, e.version);
        } else if (foreign(e)) changed = true;
      }
      for (const [path, version] of unread) {
        if (readOrOwn(path, version)) unread.delete(path);
        else changed = true;
      }
      return { changed };
    },
    canPoll: () => !pollOff && !!store.changes,
  };
}

// --- Deleting a workspace (r13-s2 requirement 5, „Trennen und Cloud-Daten löschen“) ------------------------------------

/** The folders of a workspace, deleted after its manifest; foreign files stay. */
const WORKSPACE_DIRS = ['devices', LOG_DIR, SNAPSHOT_DIR, 'assets'];

/**
 * Deletes the files of the workspace in the store: the manifest first (other devices then see no workspace and write nothing
 * more), then devices/, log/, snapshot/ and assets/ – one after another. Foreign files and folders stay. Returns the count.
 */
export async function deleteWorkspaceFiles(store: FileStore): Promise<number> {
  let count = 0;
  const root = await store.list('');
  const manifest = root.find((e) => e.name === 'manifest.json');
  if (manifest) {
    await store.remove('manifest.json', manifest.version || undefined);
    count++;
  }
  for (const dir of WORKSPACE_DIRS) {
    if (!root.some((e) => e.name === `${dir}/`)) continue;
    for (const e of await store.list(dir)) {
      if (e.name.endsWith('/')) {
        // r13-s6: the media files lie one level deeper (assets/<xx>/<name>.json)
        if (dir !== 'assets') continue;
        const sub = joinPath(dir, e.name.slice(0, -1));
        for (const f of await store.list(sub)) {
          if (f.name.endsWith('/')) continue;
          await store.remove(joinPath(sub, f.name), f.version || undefined);
          count++;
        }
        continue;
      }
      await store.remove(joinPath(dir, e.name), e.version || undefined);
      count++;
    }
  }
  return count;
}
