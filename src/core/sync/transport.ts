// Transport des Datei-Syncs (Plan §8.2): ein Ordner mit `log/` (je Gerät eine Datei, nur anhängen) und `snapshot/`; seit
// Format v2 (r13-s1) dazu `manifest.json` und `devices/` über die allgemeinen Datei-Zugriffe (readFile, writeFile,
// createFile, listFiles). Reservierte Namen in der Wurzel: RESERVED_NAMES.
// Der Kern kennt nur dieses Interface; die Plattform liefert den Ordner (Web: File System Access API, iOS: das Ordner-Modul
// über folderTransport, r13-sic1; HTTP-Anbieter über httpTransport). Namen sind Dateinamen ohne Pfad. Gelesen wird JEDE Datei in log/ — auch Konfliktkopien des
// Cloud-Anbieters wie „abc (1).jsonl“, die nur weitere Logs sind; geschrieben werden nur Namen aus [a-z0-9-_.].

import { isDeviceId } from './hlc';

export interface SyncTransport {
  /**
   * r13-su1 (V-4, ADR 0023): the store lists late – a folder kept in step by a cloud client (iCloud folder, the folder in the
   * browser). „Empty“ counts there only after two listings LIST_SETTLE_MS apart, and a new workspace only after the person
   * confirmed it. Absent = false (HTTP stores list what the server has).
   */
  readonly delayedListing?: boolean;
  /** r13-su1: asks the cloud client to fetch what is not on the device yet (where the platform can); absent = nothing to do. */
  requestDownload?(): Promise<void>;
  /** Dateinamen in log/ mit Endung .jsonl. */
  listLogs(): Promise<string[]>;
  /** Inhalt einer Log-Datei; fehlt sie, leerer Text. */
  readLog(name: string): Promise<string>;
  /** Text ans Ende anhängen (legt die Datei an). Bricht es ab, darf höchstens die letzte Zeile unvollständig sein. */
  appendLog(name: string, text: string): Promise<void>;
  /** Datei ersetzen (Reparatur einer abgerissenen Zeile, Verdichtung) — nur für das eigene Log. */
  writeLog(name: string, text: string): Promise<void>;
  /** Dateinamen in snapshot/ mit Endung .json. */
  listSnapshots(): Promise<string[]>;
  readSnapshot(name: string): Promise<string | undefined>;
  writeSnapshot(name: string, text: string): Promise<void>;
  /** Dateien außerhalb von log/ und snapshot/ (Pfad `name` oder `ordner/name`): Inhalt, fehlt sie, `undefined`. */
  readFile(path: string): Promise<string | undefined>;
  /** Datei ersetzen oder anlegen (legt den Ordner an). */
  writeFile(path: string, text: string): Promise<void>;
  /** Nur anlegen, wenn sie fehlt: true = angelegt, false = war schon da (bleibt unverändert). */
  createFile(path: string, text: string): Promise<boolean>;
  /** Einträge in `dir` ('' = Wurzel), sortiert; Unterordner mit „/“ am Ende. Fehlt der Ordner, leer. */
  listFiles(dir: string): Promise<string[]>;
  /**
   * r13-s6: a media file `assets/<xx>/<name>.json` (assetFiles.ts) – sealed text, never cached by the transport (a few MB each);
   * undefined = missing. Absent on a transport that carries no media.
   */
  readAsset?(path: string): Promise<string | undefined>;
  /** r13-s6: writes a media file only when it is missing: true = written, false = there already (same name, same content). */
  writeAsset?(path: string, text: string): Promise<boolean>;
  /**
   * r13-sic2 (P-SIC2-1): removes a copy of the own log („<id> 2.jsonl“, „<id> (1).jsonl“, a conflict version) after its lines
   * were written into the own log. `name` comes from this run's listing only, ends in LOG_EXT and holds no „/“ (assertCopyName;
   * a copy's name fails SAFE_NAME_RE, so assertSafeFileName does not apply). `version` = the one read, where the store checks it.
   * Absent = the copy stays (its lines are duplicates from then on). r13-su2 (P-SU2-2): also a closed own section
   * (`<id>.<n>.jsonl`) whose lines are all compacted – at the version read (never the current section `<id>.jsonl`).
   */
  removeLog?(name: string, version?: string): Promise<void>;
  /** r13-sic2: the same for a copy of the own snapshot, after the next own snapshot was written. */
  removeSnapshot?(name: string, version?: string): Promise<void>;
  /**
   * R13-SIC2-B1: the same for a copy of the own device file in devices/ („<id> 2.json“, „<id> (1).json“, a conflict version), after
   * the own `devices/<id>.json` was written. `name` from the listing of devices/, ending in DEVICE_EXT (assertCopyName).
   */
  removeDeviceCopy?(name: string, version?: string): Promise<void>;
  /**
   * r13-sic2: what the newest listings said of each file (iCloud states for the page and the sync report); absent = the store
   * gives no states (HTTP). R13-SIC2-B4: the folder in the browser gives waiting files only (no upload values, version '').
   */
  inventory?(): readonly InventoryEntry[];
}

/**
 * r13-su2 (P-SU2-3): a transport with a change query – the HTTP stores that have one (OneDrive, Dropbox), the iOS folder (a
 * fingerprint of its listings, folderStore.changes) and the folder in the browser (fsaTransport). `changed` = a sync file has a
 * version no run read yet, or one that was read is gone; own writes and removals never count.
 */
export interface ChangeQuery {
  pollChanges(): Promise<{ changed: boolean }>;
  /** The store answers change queries (false once it refused them for good, e.g. a work account without delta). */
  canPoll(): boolean;
}

/**
 * r13-su2 (P-SU2-3): a file every run reads – the manifest, and in log/, snapshot/ and devices/ a file with the folder's extension
 * that is not hidden. Media, `shoji-probe/` and foreign files are never read by a run, so they never count as unread.
 */
export function isSyncFile(path: string): boolean {
  if (path === MANIFEST_FILE) return true;
  const slash = path.indexOf('/');
  if (slash < 0 || path.indexOf('/', slash + 1) >= 0) return false;
  const dir = path.slice(0, slash);
  const name = path.slice(slash + 1);
  if (!name || name.startsWith('.')) return false;
  return (dir === LOG_DIR && name.endsWith(LOG_EXT)) || (dir === SNAPSHOT_DIR && name.endsWith(SNAPSHOT_EXT)) || (dir === DEVICES_DIR && name.endsWith(DEVICE_EXT));
}

/** r13-sic2: one file of the newest listings of a store kept in step by iCloud (folderStore over the Swift module). */
export interface InventoryEntry {
  /** Path below the target: `log/x.jsonl`, `snapshot/x.json`, `devices/x.json`, `manifest.json`. */
  path: string;
  /** The store's version; '' where it gives none (the folder in the browser). */
  version: string;
  /** Listed, but its content is not on this device yet (a placeholder, or loading). */
  waiting: boolean;
  /** iCloud's upload state; 'unknown' when iOS gives no values. */
  upload?: 'uploaded' | 'uploading' | 'error' | 'unknown';
  uploadError?: 'quota' | 'server' | 'unavailable' | 'other';
  /** Unresolved conflict versions of this file. */
  conflicts?: number;
  /** The entry is a conflict version listed under a name of its own (conflictVersionName). */
  conflictVersion?: boolean;
}

/** The path of a media file checked (assets/<xx>/<64 hex>.json, assetFiles.ts) – every transport calls it before using one. */
export function assertAssetPath(path: string): [string, string] {
  if (!/^assets\/[0-9a-f]{2}\/[0-9a-f]{64}\.json$/.test(path)) throw new Error(`Pfad „${path}“ ist keine Mediendatei`);
  const at = path.lastIndexOf('/');
  return [path.slice(0, at), path.slice(at + 1)];
}

export const LOG_DIR = 'log';
export const SNAPSHOT_DIR = 'snapshot';
export const MANIFEST_FILE = 'manifest.json';
export const DEVICES_DIR = 'devices';
export const ASSETS_DIR = 'assets';
/** Names the sync owns in the root of a target (S-E3, r13-s1 requirement 2); everything else there is foreign. */
export const RESERVED_NAMES = [MANIFEST_FILE, `${LOG_DIR}/`, `${SNAPSHOT_DIR}/`, `${DEVICES_DIR}/`, `${ASSETS_DIR}/`] as const;
export const LOG_EXT = '.jsonl';
export const SNAPSHOT_EXT = '.json';
/** The extension of a device file in devices/ (and of its copies). */
export const DEVICE_EXT = '.json';

const SAFE_NAME_RE = /^[a-z0-9_-][a-z0-9_.-]{0,127}$/;

/** Dateiname, den der Sync selbst schreiben darf (Plan §8.2: nur [a-z0-9-_.], kein Pfad, nicht mit „.“ beginnend). */
function isSafeFileName(name: string): boolean {
  return SAFE_NAME_RE.test(name);
}

export function logFileName(deviceId: string): string {
  if (!isDeviceId(deviceId)) throw new Error('Geräte-ID ungültig');
  return `${deviceId}${LOG_EXT}`;
}

export function snapshotFileName(deviceId: string): string {
  if (!isDeviceId(deviceId)) throw new Error('Geräte-ID ungültig');
  return `${deviceId}${SNAPSHOT_EXT}`;
}

/** Schreibnamen prüfen (wirft mit deutscher Meldung) — jeder Transport ruft das vor dem Schreiben. */
export function assertSafeFileName(name: string): void {
  if (!isSafeFileName(name)) throw new Error(`Dateiname „${name}“ ist für den Sync nicht erlaubt`);
}

/**
 * r13-sic2 (P-SIC2-1): the name of a copy to remove – from a listing, ending in `ext` (LOG_EXT or SNAPSHOT_EXT), no path, not
 * hidden. Copies of iCloud („x 2.jsonl“) and Windows („x (1).jsonl“, „x - Kopie.jsonl“) fail SAFE_NAME_RE on purpose.
 */
export function assertCopyName(name: string, ext: string): void {
  if (name.length <= ext.length || !name.endsWith(ext) || name.includes('/') || name.includes('\\') || name.startsWith('.') || name.includes('\0')) {
    throw new Error(`Dateiname „${name}“ ist keine Kopie im Sync-Ordner`);
  }
}

const DEVICE_PREFIX_RE = /^[a-z0-9][a-z0-9_-]{0,63}/;

/**
 * r13-sic2: the device a file name of log/, snapshot/ or devices/ belongs to by its name – the id it starts with („dev-a.jsonl“,
 * „dev-a.000002.jsonl“, „dev-a 2.jsonl“, „dev-a (1).jsonl“, a conflict version „dev-a~v.jsonl“). Only for files whose content is
 * not read (waiting, missing); a read file belongs to the device of its lines.
 */
export function deviceOfFileName(name: string): string | undefined {
  const id = DEVICE_PREFIX_RE.exec(name)?.[0];
  return id && isDeviceId(id) ? id : undefined;
}

/**
 * r13-sic2 (P-SIC2-1, ahead of SU2): the own parts of a device's log are exactly `<id>.jsonl` and `<id>.<n>.jsonl`; any other file
 * with lines of that device is a copy.
 */
export function isLogPart(name: string, deviceId: string): boolean {
  if (name === `${deviceId}${LOG_EXT}`) return true;
  if (!name.startsWith(`${deviceId}.`) || !name.endsWith(LOG_EXT)) return false;
  return /^\d+$/.test(name.slice(deviceId.length + 1, -LOG_EXT.length));
}

/**
 * r13-su2 (P-SU2-2): the name of a closed section of a device's log – `<id>.<n>.jsonl`, n six digits (they sort by number). The
 * current section stays `<id>.jsonl` (logFileName): a reader of sync schema 6 reads every part as a log of that device.
 */
export function sectionName(deviceId: string, n: number): string {
  if (!isDeviceId(deviceId) || !Number.isInteger(n) || n < 1) throw new Error('Abschnitt ungültig');
  return `${deviceId}.${String(n).padStart(6, '0')}${LOG_EXT}`;
}

/** r13-su2: the number of a closed section of `deviceId` (`<id>.<n>.jsonl`); undefined for the current section and any other name. */
export function sectionNumber(name: string, deviceId: string): number | undefined {
  if (name === `${deviceId}${LOG_EXT}` || !isLogPart(name, deviceId)) return undefined;
  return Number(name.slice(deviceId.length + 1, -LOG_EXT.length));
}

/** r13-sic2: a device's own snapshot is only `snapshot/<id>.json`; a snapshot of it under another name is a copy. */
export function isOwnSnapshotName(name: string, deviceId: string): boolean {
  return name === `${deviceId}${SNAPSHOT_EXT}`;
}

/** r13-sic2: the mark between a file's stem and the id of one of its conflict versions (conflictVersionName). */
export const CONFLICT_VERSION_MARK = '~';

/**
 * r13-sic2: a conflict version (NSFileVersion) of `name` listed as an entry of its own – same extension, so the filters of listLogs
 * and listSnapshots read it like any copy, and the same leading device id. „dev-a.jsonl“ + „17“ → „dev-a~17.jsonl“.
 */
export function conflictVersionName(name: string, id: string): string {
  const dot = name.lastIndexOf('.');
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  return `${stem}${CONFLICT_VERSION_MARK}${encodeURIComponent(id).replace(/\./g, '%2E')}${ext}`;
}

/**
 * R13-SIC2-B3: the file a conflict version entry stands for („dev-a~17.jsonl“ → „dev-a.jsonl“); undefined for any other name.
 * Resolving one version resolves every version of that file (folderStore), so the run judges them together.
 */
export function conflictVersionOf(name: string): string | undefined {
  const mark = name.indexOf(CONFLICT_VERSION_MARK);
  if (mark <= 0) return undefined;
  const dot = name.lastIndexOf('.');
  return `${name.slice(0, mark)}${dot > mark ? name.slice(dot) : ''}`;
}

/** Pfad für readFile/writeFile/createFile → [Ordner, Name]; höchstens eine Ebene, jeder Teil ein erlaubter Name. */
export function splitSyncPath(path: string): [string, string] {
  const parts = path.split('/');
  if (parts.length > 2 || !parts.every(isSafeFileName)) throw new Error(`Pfad „${path}“ ist für den Sync nicht erlaubt`);
  return parts.length === 2 ? [parts[0], parts[1]] : ['', parts[0]];
}

/**
 * R13-SIC2-B1: a path for readFile only – like splitSyncPath, but a file in a folder of the sync may also be a copy from a listing
 * („devices/dev-b 2.json“, „devices/dev-b (1).json“, a conflict version „devices/dev-b~901.json“; assertCopyName with DEVICE_EXT).
 * Writing keeps splitSyncPath: the sync never writes such a name.
 */
export function splitReadPath(path: string): [string, string] {
  const parts = path.split('/');
  if (parts.length === 2 && isSafeFileName(parts[0]) && !isSafeFileName(parts[1])) {
    try {
      assertCopyName(parts[1], DEVICE_EXT);
    } catch {
      throw new Error(`Pfad „${path}“ ist für den Sync nicht erlaubt`);
    }
    return [parts[0], parts[1]];
  }
  return splitSyncPath(path);
}

/**
 * Ordner im Speicher — für Tests und als Vorlage für echte Transporte. `logs`/`snapshots` sind offen, damit Tests
 * Konfliktkopien, abgerissene Zeilen oder fremde Dateien direkt hineinlegen können.
 * Test oracle / reserve, not on the app path.
 */
export class MemoryTransport implements SyncTransport {
  readonly logs = new Map<string, string>();
  readonly snapshots = new Map<string, string>();
  /** Alle übrigen Dateien nach Pfad (`manifest.json`, `devices/<id>.json`, fremde Dateien). */
  readonly files = new Map<string, string>();

  async listLogs(): Promise<string[]> {
    return [...this.logs.keys()].filter((n) => n.endsWith(LOG_EXT)).sort();
  }

  async readLog(name: string): Promise<string> {
    return this.logs.get(name) ?? '';
  }

  async appendLog(name: string, text: string): Promise<void> {
    assertSafeFileName(name);
    this.logs.set(name, (this.logs.get(name) ?? '') + text);
  }

  async writeLog(name: string, text: string): Promise<void> {
    assertSafeFileName(name);
    this.logs.set(name, text);
  }

  async removeLog(name: string): Promise<void> {
    assertCopyName(name, LOG_EXT);
    this.logs.delete(name);
  }

  async removeSnapshot(name: string): Promise<void> {
    assertCopyName(name, SNAPSHOT_EXT);
    this.snapshots.delete(name);
  }

  async removeDeviceCopy(name: string): Promise<void> {
    assertCopyName(name, DEVICE_EXT);
    this.files.delete(`${DEVICES_DIR}/${name}`);
  }

  async listSnapshots(): Promise<string[]> {
    return [...this.snapshots.keys()].filter((n) => n.endsWith(SNAPSHOT_EXT)).sort();
  }

  async readSnapshot(name: string): Promise<string | undefined> {
    return this.snapshots.get(name);
  }

  async writeSnapshot(name: string, text: string): Promise<void> {
    assertSafeFileName(name);
    this.snapshots.set(name, text);
  }

  async readFile(path: string): Promise<string | undefined> {
    // R13-SIC2-B1: the names every real transport checks (a test over this oracle meets them too)
    splitReadPath(path);
    return this.files.get(path);
  }

  async writeFile(path: string, text: string): Promise<void> {
    splitSyncPath(path);
    this.files.set(path, text);
  }

  async createFile(path: string, text: string): Promise<boolean> {
    splitSyncPath(path);
    if (this.files.has(path)) return false;
    this.files.set(path, text);
    return true;
  }

  async readAsset(path: string): Promise<string | undefined> {
    assertAssetPath(path);
    return this.files.get(path);
  }

  async writeAsset(path: string, text: string): Promise<boolean> {
    assertAssetPath(path);
    if (this.files.has(path)) return false;
    this.files.set(path, text);
    return true;
  }

  async listFiles(dir: string): Promise<string[]> {
    const out = new Set<string>();
    if (dir === '') {
      if (this.logs.size) out.add(`${LOG_DIR}/`);
      if (this.snapshots.size) out.add(`${SNAPSHOT_DIR}/`);
    }
    const prefix = dir ? `${dir}/` : '';
    for (const path of this.files.keys()) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      const slash = rest.indexOf('/');
      out.add(slash < 0 ? rest : `${rest.slice(0, slash + 1)}`);
    }
    if (dir === LOG_DIR) for (const n of this.logs.keys()) out.add(n);
    if (dir === SNAPSHOT_DIR) for (const n of this.snapshots.keys()) out.add(n);
    return [...out].sort();
  }
}
