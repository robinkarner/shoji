// Sync format v2 (r13-s1, S-E2/S-E3): workspace manifest, device files and the schema gate. Pure TypeScript – the platform
// supplies randomness and AES-GCM (SyncCryptoPort), the caller the clock.
// - `manifest.json` in the root of every target names the workspace (`workspaceId`) and its key (`keyId`, the data key wrapped
//   with the recovery key). The creating device writes it once (createFile, only when missing); nobody overwrites it.
//   Reading is tolerant (unknown fields are ignored); a broken manifest gets a German message.
// - `devices/<device-id>.json`: name, platform, app version, schema version and last sync of each device; only the device
//   itself writes its file.
// - Schema gate: a manifest with a higher formatVersion or a device file with a higher schemaVersion puts this device into
//   read-only mode (runSync `readOnly`): it applies what it understands and writes nothing until it is updated.
// - Key hierarchy (KAP „Schlüsselhierarchie“): data key 32 random bytes, key id 8 random bytes (hex), recovery key 20 random
//   bytes; wrapping key = HKDF-SHA256(recovery bytes, salt = workspaceId, info „bsync2 recovery“), data key sealed with
//   AES-GCM under AAD `bsync2-wrap:<ws>:<kid>`.

import { APP_FILE, APP_NAME } from '../domain/appName';
import { LEGACY_SYNC_FORMAT } from '../domain/legacyNames';
import { uuidV4FromBytes } from '../domain/uuid';
import { AES_KEY_BYTES, GCM_IV_BYTES, GCM_TAG_BYTES, KEY_ID_RE, openBytes, sealBytes, type SyncCryptoPort, type WorkspaceKey } from './aesGcm';
import { base64Decode } from './bytes';
import { isPlainObject } from './canonical';
import { AAD_PREFIX, envelopeOf } from './cipher';
import { isFileStoreError } from './fileStore';
import { isDeviceId } from './hlc';
import { hkdfSha256 } from './hkdf';
import { formatRecoveryKey, parseRecoveryKey, RECOVERY_BYTES } from './recoveryKey';
import { SYNC_SCHEMA_VERSION } from './schema';
import { toHex, utf8Encode } from './sha256';
import { deviceOfFileName, DEVICES_DIR, MANIFEST_FILE, RESERVED_NAMES, splitReadPath, type SyncTransport } from './transport';

/**
 * Format of the manifest a new workspace writes (r13-rb1, Robin N191; R6-E4: neutral and fixed, never from APP_FILE). A workspace
 * made before 1.0 says LEGACY_SYNC_FORMAT: both are read for good, and an existing manifest is never written again (R6-E5) – so a
 * build before r13-rb1 meets the new name only in a workspace made after it and stands still there (`invalid`), writing nothing.
 */
export const SYNC_FORMAT = 'kalender-kanban-sync';
/** Every format this app reads in a manifest (stored name, S-E4). */
export const SYNC_FORMATS = [SYNC_FORMAT, LEGACY_SYNC_FORMAT] as const;
export type SyncFormat = (typeof SYNC_FORMATS)[number];
const isSyncFormat = (v: unknown): v is SyncFormat => SYNC_FORMATS.some((f) => f === v);
export const SYNC_FORMAT_VERSION = 2;
export const RECOVERY_INFO = 'bsync2 recovery';
const KEY_ID_BYTES = 8;
/** A device file is rewritten at least this often, even without changes (lastSyncAt shows the device as active). */
export const DEVICE_FILE_REFRESH_MS = 24 * 60 * 60 * 1000;

/** The message of the schema gate (r13-s1 requirement 3, wording of the order). */
export const NEWER_VERSION_TEXT = `Ein anderes Gerät nutzt eine neuere ${APP_NAME}-Version. Bitte aktualisieren – bis dahin wird hier nur gelesen.`;

const WORKSPACE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const WRAPPED_KEY_BYTES = GCM_IV_BYTES + AES_KEY_BYTES + GCM_TAG_BYTES;

export interface ManifestEncryption {
  alg: 'AES-256-GCM';
  keyId: string;
  recovery: { kdf: 'HKDF-SHA256'; salt: string; wrappedKey: string };
}

export interface SyncManifest {
  /** As read (both names); a new workspace says SYNC_FORMAT. */
  format: SyncFormat;
  formatVersion: number;
  workspaceId: string;
  createdAt: string; // ISO 8601 (UTC)
  createdBy: string; // device id
  /** null = plain text workspace (not created by the app since S-E2, but readable). */
  encryption: ManifestEncryption | null;
}

export function isWorkspaceId(v: unknown): v is string {
  return typeof v === 'string' && WORKSPACE_ID_RE.test(v);
}

/** Manifest → file text: fixed key order, indented (a person opening the folder can read it). */
export function encodeManifest(m: SyncManifest): string {
  const { format, formatVersion, workspaceId, createdAt, createdBy, encryption } = m;
  const enc = encryption && {
    alg: encryption.alg,
    keyId: encryption.keyId,
    recovery: { kdf: encryption.recovery.kdf, salt: encryption.recovery.salt, wrappedKey: encryption.recovery.wrappedKey },
  };
  return `${JSON.stringify({ format, formatVersion, workspaceId, createdAt, createdBy, encryption: enc }, null, 2)}\n`;
}

export type ManifestParse = { ok: true; manifest: SyncManifest; newer: boolean } | { ok: false; newer: boolean; message: string };

/** Tolerant read: unknown fields are ignored; what the app needs must be valid. Never throws. */
export function parseManifest(text: string): ManifestParse {
  const broken = (detail: string, newer = false): ManifestParse => ({
    ok: false,
    newer,
    message: newer ? NEWER_VERSION_TEXT : `Das Manifest (manifest.json) im Sync-Ordner ist beschädigt: ${detail}.`,
  });
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return broken('kein gültiges JSON');
  }
  if (!isPlainObject(v)) return broken('kein Objekt');
  const format = v.format;
  if (!isSyncFormat(format)) return broken(`es gehört nicht zu ${APP_NAME}`);
  const fv = v.formatVersion;
  if (typeof fv !== 'number' || !Number.isSafeInteger(fv) || fv < SYNC_FORMAT_VERSION) return broken('Format-Version ungültig');
  const newer = fv > SYNC_FORMAT_VERSION;
  if (!isWorkspaceId(v.workspaceId)) return broken('Arbeitsbereich-Id ungültig', newer);
  if (typeof v.createdAt !== 'string' || !isDeviceId(v.createdBy)) return broken('Herkunft (createdAt, createdBy) ungültig', newer);
  let encryption: ManifestEncryption | null = null;
  if (v.encryption !== null) {
    const e = v.encryption;
    if (!isPlainObject(e) || e.alg !== 'AES-256-GCM' || typeof e.keyId !== 'string' || !KEY_ID_RE.test(e.keyId)) return broken('Verschlüsselung ungültig', newer);
    const r = e.recovery;
    if (!isPlainObject(r) || r.kdf !== 'HKDF-SHA256' || typeof r.salt !== 'string' || !r.salt || typeof r.wrappedKey !== 'string') {
      return broken('Wiederherstellung ungültig', newer);
    }
    if (base64Decode(r.wrappedKey)?.length !== WRAPPED_KEY_BYTES) return broken('verpackter Schlüssel ungültig', newer);
    encryption = { alg: 'AES-256-GCM', keyId: e.keyId, recovery: { kdf: 'HKDF-SHA256', salt: r.salt, wrappedKey: r.wrappedKey } };
  }
  return {
    ok: true,
    newer,
    manifest: { format, formatVersion: fv, workspaceId: v.workspaceId, createdAt: v.createdAt, createdBy: v.createdBy, encryption },
  };
}

const wrapAad = (workspaceId: string, keyId: string) => `${AAD_PREFIX.wrap}:${workspaceId}:${keyId}`;

/** Key that wraps the data key, derived from the recovery bytes (HKDF-SHA256, salt from the manifest, info RECOVERY_INFO). */
function wrappingKey(recovery: Uint8Array, salt: string): Uint8Array {
  return hkdfSha256(recovery, utf8Encode(salt), utf8Encode(RECOVERY_INFO), AES_KEY_BYTES);
}

export interface NewWorkspace {
  manifest: SyncManifest;
  key: WorkspaceKey;
  /** Shown to the person once (formatted); never stored. */
  recoveryCode: string;
}

/** A new encrypted workspace (S-E2): fresh id, data key, key id and recovery key; the manifest carries the wrapped key. */
export async function createWorkspace(port: SyncCryptoPort, deviceId: string, nowMs: number): Promise<NewWorkspace> {
  if (!isDeviceId(deviceId)) throw new Error('Geräte-ID ungültig');
  const workspaceId = uuidV4FromBytes(port.randomBytes(16));
  const key: WorkspaceKey = { keyId: toHex(port.randomBytes(KEY_ID_BYTES)), key: port.randomBytes(AES_KEY_BYTES) };
  const recovery = port.randomBytes(RECOVERY_BYTES);
  if (key.key.length !== AES_KEY_BYTES || recovery.length !== RECOVERY_BYTES) throw new Error('Zufallsquelle liefert zu wenig Bytes');
  const salt = workspaceId;
  const wrappedKey = await sealBytes(port, wrappingKey(recovery, salt), key.key, wrapAad(workspaceId, key.keyId));
  const manifest: SyncManifest = {
    format: SYNC_FORMAT,
    formatVersion: SYNC_FORMAT_VERSION,
    workspaceId,
    createdAt: new Date(nowMs).toISOString(),
    createdBy: deviceId,
    encryption: { alg: 'AES-256-GCM', keyId: key.keyId, recovery: { kdf: 'HKDF-SHA256', salt, wrappedKey } },
  };
  return { manifest, key, recoveryCode: formatRecoveryKey(recovery) };
}

export type UnlockResult = { ok: true; key: WorkspaceKey } | { ok: false; code: 'input' | 'wrong'; message: string };

/** Recovery key (as typed) → data key of the workspace. A typo is reported before anything is decrypted. */
export async function unlockWorkspace(port: SyncCryptoPort, manifest: SyncManifest, input: string): Promise<UnlockResult> {
  const enc = manifest.encryption;
  if (!enc) return { ok: false, code: 'wrong', message: 'Dieser Arbeitsbereich ist nicht verschlüsselt.' };
  const parsed = parseRecoveryKey(input);
  if (!parsed.ok) return { ok: false, code: 'input', message: parsed.message };
  try {
    const key = await openBytes(port, wrappingKey(parsed.bytes, enc.recovery.salt), enc.recovery.wrappedKey, wrapAad(manifest.workspaceId, enc.keyId));
    if (key.length !== AES_KEY_BYTES) throw new Error('Schlüssellänge');
    return { ok: true, key: { keyId: enc.keyId, key } };
  } catch {
    return { ok: false, code: 'wrong', message: 'Dieser Wiederherstellungsschlüssel gehört nicht zu diesem Arbeitsbereich.' };
  }
}

// --- What the target holds -------------------------------------------------------------------------------------------

/**
 * Known entries that operating systems and cloud clients put into any folder (R13-S1-B2): they do not make a folder "not
 * empty". Only these – any other hidden entry (`.git/`, `.obsidian/`, `.notes.md`) is content and the folder stays untouched.
 * Names in lower case; folders end with "/" (as listFiles reports them).
 */
const SYSTEM_ENTRIES = new Set([
  '.ds_store', // macOS Finder
  '.localized', // macOS
  'desktop.ini', // Windows Explorer, OneDrive
  'thumbs.db', // Windows
  'icon\r', // macOS folder icon (Google Drive, Dropbox)
  '.dropbox', // Dropbox root marker
  '.dropbox.attr',
  '.dropbox.cache/',
  '.tmp.drivedownload/', // Google Drive for desktop
  '.tmp.driveupload/',
  '.stfolder/', // Syncthing folder marker
  '.owncloudsync.log', // Nextcloud / ownCloud desktop client
]);

function isSystemFile(name: string): boolean {
  const lower = name.toLowerCase();
  if (SYSTEM_ENTRIES.has(lower)) return true;
  // AppleDouble files of macOS on foreign file systems; journal of the Nextcloud/ownCloud client (.sync_<hash>.db, -wal, -shm)
  if (lower.startsWith('._') && !lower.endsWith('/')) return true;
  return /^\._?sync_[0-9a-f]+\.db(-wal|-shm)?$/.test(lower);
}

export type TargetState =
  | { kind: 'empty' }
  /** log/ or snapshot/ files without a manifest: the experimental format 1 (S-E3) – left untouched. */
  | { kind: 'legacy' }
  /** Other files without a manifest – left untouched. */
  | { kind: 'not-empty' }
  /**
   * r13-su1 (V-4): traces of a workspace (encrypted files, devices/, media, placeholders) without a readable manifest – the cloud
   * client has not delivered it yet; never empty, never „not empty“. Also a delayed store whose emptiness is not settled yet.
   */
  | { kind: 'waiting' }
  | { kind: 'invalid'; message: string }
  | { kind: 'workspace'; manifest: SyncManifest; newer: boolean };

/** r13-su1 (V-4): a store with a delayed listing counts as empty only after a second listing this long after the first. */
export const LIST_SETTLE_MS = 10_000;

/** The second look of a delayed store: how to wait (the platform's timer; tests move their clock). */
export interface ListSettle {
  sleep(ms: number): Promise<void>;
  /** Default LIST_SETTLE_MS. */
  ms?: number;
}

/** r13-su1 (V-4): the folder the iOS probe (SIP) writes into the target („shoji-probe/“); it never counts and the sync never touches it. */
export const PROBE_DIR = `${APP_FILE}-probe/`;

const PLACEHOLDER_RE = /^\.(.+)\.icloud$/;

/** The name an iCloud placeholder „.<name>.icloud“ stands for; any other name as it is. */
export function placeholderTarget(name: string): string {
  const m = PLACEHOLDER_RE.exec(name);
  return m ? m[1] : name;
}

/** The files of the sync format in each reserved folder (traces of a workspace); assets/ holds subfolders. */
const TRACE_OF: Record<string, (name: string) => boolean> = {
  'log/': (n) => n.endsWith('.jsonl'),
  'snapshot/': (n) => n.endsWith('.json'),
  'devices/': (n) => n.endsWith('.json'),
  'assets/': () => true,
};

export const LEGACY_FOLDER_TEXT = 'Dieser Ordner stammt aus der alten Versuchsfassung. Bitte einen leeren Ordner wählen.';
/**
 * R13-S1-B1: the device holds a key (or a bound key id) for this workspace, but the manifest has no encryption or another key id
 * – someone with write access to the target changed it (downgrade to plain text). Nothing is written.
 */
export const MANIFEST_CHANGED_TEXT =
  'Das Manifest im Sync-Ordner wurde verändert: Die Verschlüsselung fehlt oder der Schlüssel ist ein anderer. Zum Schutz deiner Daten wird nichts abgeglichen. Bitte den Ordner prüfen oder einen leeren Ordner wählen.';
/** R13-S1-B1: the app no longer joins a plain-text workspace (only tests, through a switch in SyncDeps). */
export const PLAINTEXT_WORKSPACE_TEXT = `Dieser Sync-Ordner ist nicht verschlüsselt. ${APP_NAME} gleicht nur verschlüsselt ab – bitte einen leeren Ordner wählen.`;
export const NOT_EMPTY_TEXT = `Dieser Ordner ist nicht leer und gehört zu keinem ${APP_NAME}-Arbeitsbereich. Bitte einen leeren Ordner wählen.`;
/** r13-su1 (V-4): the question before a new workspace in a store with a delayed listing (syncStore prompt `create`). */
export const CREATE_EMPTY_TEXT = 'Der Ordner ist leer – neuen Arbeitsbereich anlegen?';
/** r13-sr2 (P-SR2-4): the workspace this device was bound to is no longer in the target. */
export const WORKSPACE_GONE_TEXT = 'Der Arbeitsbereich ist nicht mehr im Ordner – gelöscht oder geleert.';
/** r13-su1 (V-4): the sync waits for the store (page and toast). */
export const WAITING_TEXT = 'Wartet auf den Speicher: Die Dateien eines anderen Geräts sind noch nicht ganz da. Bis dahin wird nichts hochgeladen.';

/**
 * Reads the manifest (and, without one, whether the target is empty). Writes nothing. r13-su1 (V-4): traces are `manifest.json`
 * and the files of log/, snapshot/, devices/ and assets/, also as placeholders („.<name>.icloud“); `shoji-probe/` and system
 * entries never count. No traces: empty, or „not empty“ when anything else lies there. Traces without a readable manifest: only
 * plain-text logs or snapshots without devices/ are the old experimental format („legacy“), all else waits for the store. A store
 * with a delayed listing is empty only when a second listing `settle` later is empty too; without `settle` it waits.
 */
export async function inspectTarget(transport: SyncTransport, settle?: ListSettle): Promise<TargetState> {
  const first = await inspectOnce(transport);
  if (first.kind !== 'empty' || !transport.delayedListing) return first;
  if (!settle) return { kind: 'waiting' };
  await transport.requestDownload?.();
  await settle.sleep(settle.ms ?? LIST_SETTLE_MS);
  return inspectOnce(transport);
}

async function inspectOnce(transport: SyncTransport): Promise<TargetState> {
  let text: string | undefined;
  try {
    text = await transport.readFile(MANIFEST_FILE);
  } catch (e) {
    // the manifest is listed but not on the device yet (a placeholder): the workspace is there, its file not
    if (isFileStoreError(e) && e.kind === 'waiting') return { kind: 'waiting' };
    throw e;
  }
  if (text === undefined) return inspectWithoutManifest(transport);
  const parsed = parseManifest(text);
  if (!parsed.ok) return { kind: 'invalid', message: parsed.message };
  return { kind: 'workspace', manifest: parsed.manifest, newer: parsed.newer };
}

async function inspectWithoutManifest(transport: SyncTransport): Promise<TargetState> {
  const reservedDirs = new Set<string>(RESERVED_NAMES.filter((n) => n.endsWith('/')));
  let other = false;
  const traces = new Map<string, string[]>();
  for (const listed of await transport.listFiles('')) {
    const name = placeholderTarget(listed);
    if (isSystemFile(listed) || name === PROBE_DIR) continue;
    if (name === MANIFEST_FILE) {
      traces.set(name, [listed]);
      continue;
    }
    if (!reservedDirs.has(name)) {
      other = true;
      continue;
    }
    const isTrace = TRACE_OF[name];
    for (const inner of await transport.listFiles(name.slice(0, -1))) {
      if (isSystemFile(inner)) continue;
      if (isTrace(placeholderTarget(inner))) traces.set(name, [...(traces.get(name) ?? []), inner]);
      else other = true; // an empty reserved folder counts not, foreign files in it do (R13-S1-B2)
    }
  }
  if (traces.size === 0) return other ? { kind: 'not-empty' } : { kind: 'empty' };
  const onlyOldFormat = !traces.has(MANIFEST_FILE) && !traces.has('devices/') && !traces.has('assets/') && (await plainOnly(transport, traces.get('log/') ?? [], traces.get('snapshot/') ?? []));
  return onlyOldFormat ? { kind: 'legacy' } : { kind: 'waiting' };
}

/** Are the listed logs and snapshots plain text (the experimental format 1)? A placeholder or an envelope says no. */
async function plainOnly(transport: SyncTransport, logs: string[], snapshots: string[]): Promise<boolean> {
  if (logs.length + snapshots.length === 0) return false;
  try {
    for (const name of logs.slice(0, 3)) {
      if (placeholderTarget(name) !== name) return false;
      const line = (await transport.readLog(name)).split('\n').find((l) => l.trim());
      if (line !== undefined && envelopeOf(line)) return false;
    }
    for (const name of snapshots.slice(0, 3)) {
      if (placeholderTarget(name) !== name) return false;
      const text = await transport.readSnapshot(name);
      if (text !== undefined && envelopeOf(text)) return false;
    }
  } catch (e) {
    if (isFileStoreError(e) && e.kind === 'waiting') return false;
    throw e;
  }
  return true;
}

// --- Device files and schema gate --------------------------------------------------------------------------------------

export interface DeviceFile {
  deviceId: string;
  name: string;
  platform: string;
  appVersion: string;
  schemaVersion: number;
  lastSyncAt: string; // ISO 8601 (UTC)
  /**
   * r13-sr2 (P-SR2-5, V-1: an optional field, a reader of e8458a0 skips it): the device's knowledge at its last run (V-3, `known`
   * of knowledge.ts) – which lines of each device it had read. Another device decides for an idle winner by it (concurrentTexts).
   */
  known?: Record<string, number>;
  /**
   * r13-sic2 (P-SIC2-2, V-6; optional, a reader of e8458a0 skips it): the highest own line written at the device's last run – the
   * others count as „aktuell“ only once they read its lines up to here. Never names a line not written yet.
   */
  seq?: number;
}

export function deviceFilePath(deviceId: string): string {
  if (!isDeviceId(deviceId)) throw new Error('Geräte-ID ungültig');
  return `${DEVICES_DIR}/${deviceId}.json`;
}

export function encodeDeviceFile(d: DeviceFile): string {
  const { deviceId, name, platform, appVersion, schemaVersion, lastSyncAt, known, seq } = d;
  return `${JSON.stringify({ deviceId, name, platform, appVersion, schemaVersion, lastSyncAt, ...(known ? { known } : {}), ...(seq !== undefined ? { seq } : {}) }, null, 2)}\n`;
}

/** r13-sr2: a knowledge vector of a device file – device ids to whole numbers ≥ 0; anything else counts as none. */
function knownOf(v: unknown): Record<string, number> | undefined {
  if (!isPlainObject(v)) return undefined;
  const out: Record<string, number> = {};
  for (const [d, n] of Object.entries(v)) {
    if (!isDeviceId(d) || typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) return undefined;
    out[d] = n;
  }
  return out;
}

/** Tolerant: `undefined` without a valid device id and schema version; missing texts become ''. Never throws. */
export function parseDeviceFile(text: string): DeviceFile | undefined {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isPlainObject(v) || !isDeviceId(v.deviceId) || typeof v.schemaVersion !== 'number' || !Number.isSafeInteger(v.schemaVersion)) return undefined;
  const str = (x: unknown) => (typeof x === 'string' ? x : '');
  const known = knownOf(v.known);
  const seq = typeof v.seq === 'number' && Number.isSafeInteger(v.seq) && v.seq >= 0 ? { seq: v.seq } : {};
  return { deviceId: v.deviceId, name: str(v.name), platform: str(v.platform), appVersion: str(v.appVersion), schemaVersion: v.schemaVersion, lastSyncAt: str(v.lastSyncAt), ...(known ? { known } : {}), ...seq };
}

export interface SchemaGate {
  /** Only read: a device writes a newer schema, or the manifest is of a newer format. */
  readOnly: boolean;
  devices: DeviceFile[];
  /** r13-sic2: copies of device files (renamed copies, conflict versions) – read for the gate, not listed as devices. */
  copies: number;
  /** R13-SIC2-B1: the copies read, by name in devices/ and the device they hold – the device removes its own after its file. */
  copyFiles: { name: string; deviceId: string }[];
  /** R13-SIC2-B1: copies whose content is not here yet – skipped, they never stop the run. */
  waiting: number;
  /**
   * R13-SIC2-B7: `.json` files in devices/ whose name the sync never reads (neither a device file nor a copy of one – a hidden
   * name like the macOS companion „._dev-b.json“) – skipped and counted, they never stop the run.
   */
  skipped: number;
  /**
   * r13-st1 (P-ST1-1): the devices whose file in devices/ is there but does not open (half arrived, broken) – by the id in its name
   * (else the name). They cannot close the gate; the sync report names them, never passed over silently.
   */
  unreadable: string[];
}

/**
 * Reads all device files (unreadable ones are skipped) and decides the gate. Writes nothing. r13-sic2: a copy of a device file
 * („dev-a 2.json“, a conflict version) counts for the gate (a newer schema in it still closes it), but each device is listed once –
 * from `devices/<id>.json`, else the copy synced last. R13-SIC2-B1: copies are read like the files (readFile takes listed copy
 * names, splitReadPath); a copy that waits for its content is skipped – a copy is a leftover, its device's own file says the same,
 * and one that never arrives must not hold the sync forever. `devices/<id>.json` that waits fails the run as before ('waiting').
 */
export async function readSchemaGate(transport: SyncTransport, manifest: SyncManifest): Promise<SchemaGate> {
  const files: { name: string; own: boolean; d: DeviceFile }[] = [];
  let waiting = 0;
  let skipped = 0;
  const unreadable: string[] = [];
  for (const name of await transport.listFiles(DEVICES_DIR)) {
    if (!name.endsWith('.json')) continue;
    // R13-SIC2-B7: a name the read path refuses is no device file and no copy of one – before, it stopped every run
    try {
      splitReadPath(`${DEVICES_DIR}/${name}`);
    } catch {
      skipped++;
      continue;
    }
    let text: string | undefined;
    try {
      text = await transport.readFile(`${DEVICES_DIR}/${name}`);
    } catch (e) {
      if (!isFileStoreError(e) || e.kind !== 'waiting' || isDeviceFileName(name)) throw e;
      waiting++;
      continue;
    }
    const d = text === undefined ? undefined : parseDeviceFile(text);
    if (d) files.push({ name, own: name === `${d.deviceId}.json`, d });
    else if (text !== undefined) unreadable.push(deviceOfFileName(name) ?? name);
  }
  const byDevice = new Map<string, { own: boolean; d: DeviceFile }>();
  for (const f of files) {
    const held = byDevice.get(f.d.deviceId);
    if (!held || (f.own && !held.own) || (f.own === held.own && f.d.lastSyncAt > held.d.lastSyncAt)) byDevice.set(f.d.deviceId, f);
  }
  const devices = [...byDevice.values()].map((f) => f.d);
  const readOnly = manifest.formatVersion > SYNC_FORMAT_VERSION || files.some((f) => f.d.schemaVersion > SYNC_SCHEMA_VERSION);
  const copyFiles = files.filter((f) => !f.own).map((f) => ({ name: f.name, deviceId: f.d.deviceId }));
  // a device whose file opened under another name (a copy) is no unreadable one
  const named = new Set(devices.map((d) => d.deviceId));
  return { readOnly, devices, copies: files.length - devices.length, copyFiles, waiting, skipped, unreadable: [...new Set(unreadable)].filter((id) => !named.has(id)).sort() };
}

/** R13-SIC2-B1: `<id>.json` – a device's own file by its name (anything else in devices/ is a copy or foreign). */
function isDeviceFileName(name: string): boolean {
  return name.endsWith('.json') && isDeviceId(name.slice(0, -'.json'.length));
}

/**
 * R13-SIC2-B1: after the own `devices/<id>.json` was written in this run – removes the copies of it the gate read (renamed copies,
 * conflict versions); copies of other devices are never touched. Returns how many went; a failure leaves the rest to the next run.
 */
export async function removeOwnDeviceCopies(transport: SyncTransport, deviceId: string, gate: Pick<SchemaGate, 'copyFiles'>): Promise<number> {
  if (!transport.removeDeviceCopy) return 0;
  let removed = 0;
  for (const c of gate.copyFiles) {
    if (c.deviceId !== deviceId || isDeviceFileName(c.name)) continue;
    await transport.removeDeviceCopy(c.name);
    removed++;
  }
  return removed;
}

/**
 * Own device file after a run: written when it is missing, when name, platform, app version or schema version changed, when
 * the run appended lines, or when it is older than DEVICE_FILE_REFRESH_MS. Returns whether it was written. r13-sr2: with the
 * knowledge of the run (`known`), when there is one – a change of it alone is no reason to write.
 */
export async function writeOwnDeviceFile(
  transport: SyncTransport,
  info: Omit<DeviceFile, 'lastSyncAt' | 'schemaVersion' | 'known' | 'seq'>,
  previous: DeviceFile | undefined,
  appended: number,
  nowMs: number,
  known?: Record<string, number>,
  seq?: number,
): Promise<boolean> {
  const last = previous ? Date.parse(previous.lastSyncAt) : Number.NaN;
  const same =
    previous !== undefined &&
    previous.name === info.name &&
    previous.platform === info.platform &&
    previous.appVersion === info.appVersion &&
    previous.schemaVersion === SYNC_SCHEMA_VERSION;
  // r13-sic2 (V-6): a file without `seq` while the device has lines gets it once
  const seqMissing = seq !== undefined && seq > 0 && previous?.seq === undefined;
  if (same && appended === 0 && !seqMissing && Number.isFinite(last) && nowMs - last < DEVICE_FILE_REFRESH_MS) return false;
  await transport.writeFile(deviceFilePath(info.deviceId), encodeDeviceFile(ownDeviceFile(info, nowMs, known, seq)));
  return true;
}

/** r13-sic2: the own device file as the run writes it (also what the store keeps of it). */
export function ownDeviceFile(info: Omit<DeviceFile, 'lastSyncAt' | 'schemaVersion' | 'known' | 'seq'>, nowMs: number, known?: Record<string, number>, seq?: number): DeviceFile {
  return { ...info, schemaVersion: SYNC_SCHEMA_VERSION, lastSyncAt: new Date(nowMs).toISOString(), ...(known ? { known } : {}), ...(seq !== undefined ? { seq } : {}) };
}

/**
 * r13-sic2 (V-6): before the first line of a run – the own device file is missing or names an older schema: written now with the
 * `seq` of before the run (it never names a line not written yet), so the others know this device before they read its lines.
 * Returns whether it was written.
 */
export async function announceOwnDevice(
  transport: SyncTransport,
  info: Omit<DeviceFile, 'lastSyncAt' | 'schemaVersion' | 'known' | 'seq'>,
  previous: DeviceFile | undefined,
  nowMs: number,
  seqBefore: number,
  known?: Record<string, number>,
): Promise<boolean> {
  if (previous && previous.schemaVersion >= SYNC_SCHEMA_VERSION) return false;
  await transport.writeFile(deviceFilePath(info.deviceId), encodeDeviceFile(ownDeviceFile(info, nowMs, known, seqBefore)));
  return true;
}
