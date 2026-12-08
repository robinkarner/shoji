// Sync-Ordner im Web (Plan §8.2 Advanced Mode, Konzept §14 „Browser/PWA: File System Access API oder kein Sync“):
// showDirectoryPicker gibt es nur in Chromium am Desktop (Chrome, Edge, Opera) — Feature-Erkennung, sonst „nicht verfügbar“.
// Der Nutzer wählt einen Ordner im lokalen OneDrive-, Dropbox- oder Google-Drive-Client; der Sync läuft dann ohne App-Konto.
// Anhängen über createWritable({ keepExistingData }) + seek(Dateigröße): Chromium schreibt in eine Swap-Datei und tauscht
// erst bei close() — ein Abbruch hinterlässt die alte Datei, nie eine halbe. Der Ordner-Handle wird in einer eigenen
// IndexedDB „boardy-sync“ gemerkt (strukturiert klonbar), getrennt von der Dexie-Datenbank des Bestands.
// r13-sic2 (requirement 4, the PC over iCloud for Windows): a file that is listed but cannot be read now waits, never „fehlt“;
// copies with Windows names („x (1).jsonl“, „x - Kopie.jsonl“) are read like any log (only names ending in LOG_EXT or SNAPSHOT_EXT),
// and a copy of this device's own log is removed with removeEntry after its lines stand in the own log.
// r13-su2 (P-SU2-3): a change query of its own (pollChanges): the sync files' File.lastModified and size against what this
// transport read or wrote – a local listing, no content read; a closed section of the own log is removed like a copy.

import { errorName } from '@/core/domain/errors';
import { FileStoreError, fileStoreMessage } from '@/core/sync/fileStore';
import type { FolderPort } from '@/core/sync/folderStore';
import type { LockManagerLike } from '@/core/sync/tabLock';
import {
  assertAssetPath,
  assertCopyName,
  assertSafeFileName,
  type ChangeQuery,
  DEVICE_EXT,
  DEVICES_DIR,
  type InventoryEntry,
  isSyncFile,
  LOG_DIR,
  LOG_EXT,
  SNAPSHOT_DIR,
  SNAPSHOT_EXT,
  splitReadPath,
  splitSyncPath,
  type SyncTransport,
} from '@/core/sync/transport';
import { placeholderTarget } from '@/core/sync/workspace';

import { type SyncFolder, SYNC_UNAVAILABLE_WEB, SyncUnavailableError } from './types';

/** R13-SIC2-B4: the folders of the sync whose listings make the inventory (as folderStore's WATCHED). */
const INVENTORY_DIRS = ['', LOG_DIR, SNAPSHOT_DIR, DEVICES_DIR];

// Minimale, eigene Typen der File System Access API — lib.dom kennt showDirectoryPicker und die Berechtigungen nicht.
type FsaPermission = 'granted' | 'denied' | 'prompt';
interface FsaPermissionDescriptor {
  mode: 'read' | 'readwrite';
}

interface FsaWritable {
  seek(position: number): Promise<void>;
  write(data: string): Promise<void>;
  close(): Promise<void>;
  abort?(): Promise<void>;
}

export interface FsaFileHandle {
  kind: 'file';
  name: string;
  getFile(): Promise<{ size: number; lastModified?: number; text(): Promise<string> }>;
  createWritable(options?: { keepExistingData?: boolean }): Promise<FsaWritable>;
}

export interface FsaDirectoryHandle {
  kind: 'directory';
  name: string;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<FsaDirectoryHandle>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FsaFileHandle>;
  entries(): AsyncIterable<[string, { kind: 'file' | 'directory' }]>;
  queryPermission?(descriptor: FsaPermissionDescriptor): Promise<FsaPermission>;
  requestPermission?(descriptor: FsaPermissionDescriptor): Promise<FsaPermission>;
  /** Derselbe Eintrag im Dateisystem (FileSystemHandle.isSameEntry; Chromium ab 86). */
  isSameEntry?(other: FsaDirectoryHandle): Promise<boolean>;
  /** r13-sic2: removes a file of this folder (FileSystemDirectoryHandle.removeEntry) – only copies the sync united. */
  removeEntry?(name: string): Promise<void>;
}

type DirectoryPicker = (options?: { id?: string; mode?: 'read' | 'readwrite' }) => Promise<FsaDirectoryHandle>;

/** Who fills the folder, in messages (r13-su1: iCloud for Windows, OneDrive, Dropbox, Google Drive for the desktop …). */
const FOLDER_LABEL = 'der Cloud-Dienst';

/**
 * SyncTransport über einen Ordner-Handle (auch OPFS: navigator.storage.getDirectory() hat dieselbe API). Lesen und Auflisten
 * legen nichts an (ein fremder Ordner bleibt unberührt, S-E3); erst Schreiben legt Unterordner an. `dirName` '' = Wurzel.
 */
export function fsaTransport(root: FsaDirectoryHandle): SyncTransport & ChangeQuery {
  /**
   * r13-su1 (ADR 0023): a file whose content is not on this computer yet – a cloud file that cannot be fetched now
   * (NotReadableError) or iCloud's placeholder „.<name>.icloud“ on a Mac. Never missing, never empty: the run waits.
   */
  const waiting = (name: string) => new FileStoreError('waiting', fileStoreMessage('waiting', FOLDER_LABEL, `„${name}“`));
  const dir = async (name: string, create: boolean): Promise<FsaDirectoryHandle | undefined> => {
    let at = root;
    try {
      // one level per segment (r13-su1: the media files lie in assets/<xx>/)
      for (const part of name.split('/').filter(Boolean)) at = await at.getDirectoryHandle(part, { create });
      return at;
    } catch (e) {
      if (!create && (errorName(e) === 'NotFoundError' || errorName(e) === 'TypeMismatchError')) return undefined;
      throw e;
    }
  };

  /**
   * R13-SIC2-B4: the files of the newest listing of each folder of the sync (root, log/, snapshot/, devices/) – only a placeholder
   * there, or a read that waited: the page and the sync report count waiting files and copies from it (no upload values here).
   */
  const listed = new Map<string, Map<string, boolean>>();
  /** Paths whose last read waited (a cloud file not on this computer yet). */
  const waitedReads = new Set<string>();
  const pathOf = (dirName: string, name: string) => (dirName ? `${dirName}/${name}` : name);
  /**
   * r13-su2 (P-SU2-3): the version (File.lastModified and size) of each sync file as this transport last read or wrote it – the
   * change query of the folder compares the listing with it: a file counts as changed until a run read that version.
   */
  const seen = new Map<string, string>();
  const versionOfFile = (file: { size: number; lastModified?: number }) => `${file.lastModified ?? 0}-${file.size}`;

  /** Entries of a folder; an iCloud placeholder „.<name>.icloud“ is listed under the name it stands for (r13-su1). */
  const entries = async (dirName: string): Promise<[string, 'file' | 'directory'][]> => {
    const handle = await dir(dirName, false);
    const out = new Map<string, 'file' | 'directory'>();
    const placeholderOnly = new Map<string, boolean>();
    if (handle) {
      for await (const [name, entry] of handle.entries()) {
        const real = entry.kind === 'file' ? placeholderTarget(name) : name;
        if (!out.has(real) || real === name) out.set(real, entry.kind);
        if (entry.kind === 'file') placeholderOnly.set(real, real !== name && (placeholderOnly.get(real) ?? true));
      }
    }
    if (INVENTORY_DIRS.includes(dirName)) {
      listed.set(dirName, placeholderOnly);
      // r13-su2: a file gone from the listing is no longer remembered (its removal counted once in the change query)
      for (const path of [...seen.keys()]) if (dirOfPath(path) === dirName && !out.has(path.slice(dirName ? dirName.length + 1 : 0))) seen.delete(path);
    }
    return [...out].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  };
  const dirOfPath = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

  const list = async (dirName: string, ext: string) => (await entries(dirName)).filter(([name, kind]) => kind === 'file' && name.endsWith(ext)).map(([name]) => name);

  /** Is only the placeholder of `name` in the folder? */
  const onlyPlaceholder = async (folder: FsaDirectoryHandle, name: string): Promise<boolean> => {
    try {
      await folder.getFileHandle(`.${name}.icloud`);
      return true;
    } catch {
      return false;
    }
  };

  const readNow = async (dirName: string, name: string): Promise<string | undefined> => {
    let folder: FsaDirectoryHandle | undefined;
    let found = false;
    try {
      folder = await dir(dirName, false);
      if (!folder) return undefined;
      const handle = await folder.getFileHandle(name);
      found = true;
      const file = await handle.getFile();
      const text = await file.text();
      seen.set(pathOf(dirName, name), versionOfFile(file));
      return text;
    } catch (e) {
      const kind = errorName(e);
      if (kind === 'NotReadableError') throw waiting(name);
      if (kind === 'NotFoundError' || kind === 'TypeMismatchError') {
        if (folder && (await onlyPlaceholder(folder, name))) throw waiting(name);
        return undefined;
      }
      // r13-sic2 (requirement 4): any other failure to read a file that is there – iCloud for Windows cannot fetch a file that is
      // not on the computer yet (UnknownError, AbortError, a changed file: InvalidStateError) – waits, never „missing“; a withdrawn
      // permission stays what it is
      if (found && kind !== 'NotAllowedError' && kind !== 'SecurityError') throw waiting(name);
      throw e;
    }
  };

  /** A read; R13-SIC2-B4: remembers whether it waited (for the inventory). */
  const read = async (dirName: string, name: string): Promise<string | undefined> => {
    const path = pathOf(dirName, name);
    try {
      const text = await readNow(dirName, name);
      waitedReads.delete(path);
      return text;
    } catch (e) {
      if (e instanceof FileStoreError && e.kind === 'waiting') waitedReads.add(path);
      throw e;
    }
  };

  /** r13-sic2 (P-SIC2-1): removes a copy the sync united (removeEntry); a copy already gone is no error. */
  const removeCopy = async (dirName: string, name: string, ext: string): Promise<void> => {
    assertCopyName(name, ext);
    const folder = await dir(dirName, false);
    if (!folder?.removeEntry) return;
    try {
      await folder.removeEntry(name);
    } catch (e) {
      if (errorName(e) !== 'NotFoundError') throw e;
    }
    seen.delete(pathOf(dirName, name));
  };

  const write = async (dirName: string, name: string, text: string, append: boolean) => {
    assertSafeFileName(name);
    const handle = await (await dir(dirName, true))!.getFileHandle(name, { create: true });
    const size = append ? (await handle.getFile()).size : 0;
    const writable = await handle.createWritable({ keepExistingData: append });
    try {
      if (append) await writable.seek(size);
      await writable.write(text);
      await writable.close();
    } catch (e) {
      await writable.abort?.().catch(() => undefined);
      throw e;
    }
    // r13-su2 (P-SU2-3): an own write is no change for the change query
    const written = await handle.getFile().catch(() => undefined);
    if (written) seen.set(pathOf(dirName, name), versionOfFile(written));
  };

  /**
   * r13-su2 (P-SU2-3): the change query of the folder – a fingerprint of the sync files in the root, log/, snapshot/ and devices/
   * (File.lastModified and size; no content read): changed when a file has a version this transport did not read or write, or a
   * file it read is gone. A local listing costs no network; a file that cannot be fetched now counts until it was read.
   */
  const pollChanges = async (): Promise<{ changed: boolean }> => {
    const now = new Set<string>();
    let changed = false;
    for (const dirName of INVENTORY_DIRS) {
      const folder = await dir(dirName, false);
      if (!folder) continue;
      for await (const [name, entry] of folder.entries()) {
        const path = pathOf(dirName, name);
        if (entry.kind !== 'file' || !isSyncFile(path)) continue;
        now.add(path);
        if (changed) continue;
        let version = 'nicht lesbar';
        try {
          version = versionOfFile(await (await folder.getFileHandle(name)).getFile());
        } catch {
          // a cloud file not on this computer: changed until a run read it
        }
        if (seen.get(path) !== version) changed = true;
      }
    }
    for (const path of seen.keys()) if (!now.has(path)) changed = true;
    return { changed };
  };

  return {
    // r13-su1 (V-4): the folder is kept in step by a cloud client – its listing may lag behind the other devices
    delayedListing: true,
    pollChanges,
    canPoll: () => true,
    listLogs: () => list(LOG_DIR, LOG_EXT),
    readLog: async (name) => (await read(LOG_DIR, name)) ?? '',
    appendLog: (name, text) => write(LOG_DIR, name, text, true),
    writeLog: (name, text) => write(LOG_DIR, name, text, false),
    listSnapshots: () => list(SNAPSHOT_DIR, SNAPSHOT_EXT),
    readSnapshot: (name) => read(SNAPSHOT_DIR, name),
    writeSnapshot: (name, text) => write(SNAPSHOT_DIR, name, text, false),
    removeLog: (name) => removeCopy(LOG_DIR, name, LOG_EXT),
    removeSnapshot: (name) => removeCopy(SNAPSHOT_DIR, name, SNAPSHOT_EXT),
    // R13-SIC2-B1: Windows copies of a device file („dev-b (1).json“) are read for the gate; this device's own go after its file
    removeDeviceCopy: (name) => removeCopy(DEVICES_DIR, name, DEVICE_EXT),
    // R13-SIC2-B4: what the newest listings say – waiting files and copies, no upload values (the browser gives none)
    inventory: (): InventoryEntry[] => {
      const out: InventoryEntry[] = [];
      for (const [dirName, files] of listed) {
        for (const [name, placeholderOnly] of files) {
          const path = pathOf(dirName, name);
          out.push({ path, version: '', waiting: placeholderOnly || waitedReads.has(path) });
        }
      }
      return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    },
    readFile: async (path) => read(...splitReadPath(path)),
    writeFile: async (path, text) => write(...splitSyncPath(path), text, false),
    // „nur anlegen, wenn sie fehlt“: Die File System Access API kennt kein atomares Anlegen – zwei Geräte zugleich lösen erst
    // der Cloud-Client (Konfliktkopie) und danach die Prüfung des Manifests beim nächsten Lauf
    createFile: async (path, text) => {
      const [dirName, name] = splitSyncPath(path);
      if ((await read(dirName, name)) !== undefined) return false;
      await write(dirName, name, text, false);
      return true;
    },
    listFiles: async (dirName) => (await entries(dirName)).map(([name, kind]) => (kind === 'directory' ? `${name}/` : name)),
    // r13-s6: media files one level deeper (assets/<xx>/<name>.json); written only when missing
    readAsset: async (path) => {
      const [dirName, name] = assertAssetPath(path);
      return read(dirName, name);
    },
    writeAsset: async (path, text) => {
      const [dirName, name] = assertAssetPath(path);
      const folder = (await dir(dirName, true))!;
      try {
        await folder.getFileHandle(name);
        return false;
      } catch (e) {
        if (errorName(e) !== 'NotFoundError') throw e;
      }
      // the name is the content's: a placeholder of it is the same file, not downloaded yet
      if (await onlyPlaceholder(folder, name)) return false;
      const handle = await folder.getFileHandle(name, { create: true });
      const writable = await handle.createWritable();
      try {
        await writable.write(text);
        await writable.close();
      } catch (e) {
        await writable.abort?.().catch(() => undefined);
        throw e;
      }
      return true;
    },
  };
}

function directoryPicker(): DirectoryPicker | undefined {
  if (typeof window === 'undefined' || !window.isSecureContext) return undefined;
  const picker = (window as unknown as { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker;
  return typeof picker === 'function' ? picker.bind(window) : undefined;
}

export function isSyncFolderAvailable(): boolean {
  return directoryPicker() !== undefined;
}

export function syncUnavailableReason(): string | undefined {
  return isSyncFolderAvailable() ? undefined : SYNC_UNAVAILABLE_WEB;
}

// r13-sic1: the switch „iCloud-Ordner“, the installation marker and the background grace exist only in the iOS app (transport.ts).
export const syncFolderSwitch = false;
export function setSyncFolderEnabled(_on: boolean): void {}
export async function syncInstallMarker(_create: boolean): Promise<boolean> {
  return true;
}
export async function syncFolderGrace(_start: boolean): Promise<void> {}
/** r13-sip: the probe exists only in the iOS app. */
export function probeFolderPort(): FolderPort | null {
  return null;
}

/** r13-sic2 (P-SIC2-3): the tabs of this origin share one sync – Web Locks where the browser has them (core/sync/tabLock.ts). */
export function syncTabLocks(): LockManagerLike | undefined {
  return typeof navigator === 'undefined' ? undefined : ((navigator as { locks?: LockManagerLike }).locks ?? undefined);
}

// --- Handle merken (eigene IndexedDB, ohne Dexie) ---------------------------------------------------------------

/** Stored name (S-E4, tests/unit/storedNames.test.ts) – stays literally: Robin's folder handle on 8085 lies in it (R6-E3). */
export const SYNC_HANDLE_DB_NAME = 'boardy-sync';
/**
 * Id of the folder picker (r13-rb1, Robin N191; R6-E4: neutral and fixed): Chrome only remembers per id where the dialog starts –
 * with the new id it opens once at its default place. Until 1.0 the id was the database's name.
 */
export const SYNC_PICKER_ID = 'sync-folder';
const STORE = 'handles';
const KEY = 'folder';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(SYNC_HANDLE_DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  if (typeof indexedDB === 'undefined') return undefined;
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Gemerkter Handle aus der eigenen IndexedDB; fehlt er oder scheitert das Lesen, `undefined`. */
function rememberedHandle(): Promise<FsaDirectoryHandle | undefined> {
  return withStore<FsaDirectoryHandle>('readonly', (s) => s.get(KEY) as IDBRequest<FsaDirectoryHandle>).catch(() => undefined);
}

/** Zeigen beide Handles auf denselben Ordner? Ohne isSameEntry oder bei einem Fehler: nein (die Basis fällt dann). */
async function sameEntry(a: FsaDirectoryHandle, b: FsaDirectoryHandle | undefined): Promise<boolean> {
  if (!b || typeof a.isSameEntry !== 'function') return false;
  return a.isSameEntry(b).catch(() => false);
}

/**
 * Ordner wählen (nur aus einer Nutzergeste); `undefined` = abgebrochen. Der Handle wird für restoreSyncFolder gemerkt.
 * `sameAsRemembered`: derselbe Ordner wie der bisher gemerkte (isSameEntry) – dann behält der Abgleich seine Basis.
 * r14-ko (KE5): `dialogClosed` runs once the dialog closed with a folder – what follows asks the folder, and one in iCloud may not
 * answer (while the dialog itself stays open nothing is reported: there the person picks).
 */
export async function pickSyncFolder(dialogClosed?: () => void): Promise<SyncFolder | undefined> {
  const picker = directoryPicker();
  if (!picker) throw new SyncUnavailableError(SYNC_UNAVAILABLE_WEB);
  let handle: FsaDirectoryHandle;
  try {
    handle = await picker({ id: SYNC_PICKER_ID, mode: 'readwrite' }); // erstes await: der Dialog braucht die Nutzergeste
  } catch (e) {
    if (errorName(e) === 'AbortError') return undefined;
    throw e;
  }
  dialogClosed?.();
  const sameAsRemembered = await sameEntry(handle, await rememberedHandle());
  // Merken ist Komfort: scheitert es (privates Fenster), läuft der Sync in dieser Sitzung trotzdem
  await withStore('readwrite', (s) => s.put(handle, KEY)).catch(() => undefined);
  return { name: handle.name, transport: fsaTransport(handle), sameAsRemembered };
}

/**
 * Gemerkten Ordner wiederherstellen. Ohne `requestPermission` nur, wenn die Berechtigung noch besteht (beim Start);
 * mit `requestPermission` fragt der Browser nach — das geht nur aus einer Nutzergeste („Jetzt abgleichen“).
 */
export async function restoreSyncFolder(requestPermission = false): Promise<SyncFolder | undefined> {
  const handle = await rememberedHandle();
  if (!handle) return undefined;
  const descriptor: FsaPermissionDescriptor = { mode: 'readwrite' };
  let state: FsaPermission = (await handle.queryPermission?.(descriptor)) ?? 'granted';
  if (state === 'prompt' && requestPermission) state = (await handle.requestPermission?.(descriptor)) ?? 'denied';
  return state === 'granted' ? { name: handle.name, transport: fsaTransport(handle) } : undefined;
}

export async function forgetSyncFolder(): Promise<void> {
  await withStore('readwrite', (s) => s.delete(KEY)).catch(() => undefined);
}
