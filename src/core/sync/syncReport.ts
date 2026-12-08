// The iCloud states of the sync and „Sync-Bericht kopieren“ (r13-sic2 requirements 2 and 5, architecture „Verzögerung“): what the
// newest listings of a folder kept in step by iCloud say – files waiting for their content, files iCloud still uploads, files
// without upload values („Upload-Stand unbekannt“, never „aktuell“), the last upload error, conflict versions and renamed copies.
// The report is plain text without contents: no title, no text, no key, no device name, no folder name, the workspace id shortened
// – only counts, kinds, short ids, versions and times. Pure.

import { deviceOfFileName, isLogPart, isOwnSnapshotName, type InventoryEntry, LOG_DIR, MANIFEST_FILE, SNAPSHOT_DIR, DEVICES_DIR } from './transport';
import type { DeviceWait } from './waiting';

export type UploadErrorKind = NonNullable<InventoryEntry['uploadError']>;

export interface StoreSummary {
  /** Sync files listed whose content is not here yet. */
  waiting: number;
  /** Sync files iCloud still uploads. */
  uploading: number;
  /** Sync files without upload values (iOS gave none) – then never „aktuell“. */
  uploadUnknown: number;
  /** An upload error iOS named for a sync file – only once P1 verified the values (UPLOAD_ERRORS_VERIFIED). */
  uploadError?: UploadErrorKind;
  /**
   * R13-SIC2-B5: an upload error iOS named while its values are not verified yet – counted under `uploadUnknown` (never „aktuell“,
   * no message), named only in the sync report.
   */
  unverifiedUploadError?: UploadErrorKind;
  /** R13-SIC2-B4: the store gives no upload values at all (the folder in the browser) – the report says so instead of „bekannt“. */
  noUploadValues?: true;
  /** Unresolved conflict versions of sync files. */
  conflictVersions: number;
  /** Renamed copies in log/, snapshot/ and devices/ („x 2.jsonl“, „x (1).json“). */
  copies: number;
  /** Copies of the manifest („manifest 2.json“, a conflict version) – visible, never resolved (S-E3). */
  manifestCopies: number;
}

/** A renamed copy in a folder of the sync (not a conflict version, which counts on its own). */
function isCopy(entry: InventoryEntry): boolean {
  if (entry.conflictVersion) return false;
  const slash = entry.path.indexOf('/');
  if (slash < 0) return false;
  const [dir, name] = [entry.path.slice(0, slash), entry.path.slice(slash + 1)];
  const id = deviceOfFileName(name);
  if (dir === LOG_DIR) return !id || !isLogPart(name, id);
  if (dir === SNAPSHOT_DIR || dir === DEVICES_DIR) return !id || !isOwnSnapshotName(name, id);
  return false;
}

const SYNC_PATH_RE = /^(?:manifest[^/]*\.json|(?:log|snapshot|devices)\/[^/]+)$/;

/**
 * R13-SIC2-B5 (requirement 3: „Meldungen aus Upload-Werten nur, wenn P1 zeigt, dass iOS sie liefert“): the switch for messages from
 * iCloud's upload errors (iCloud voll, iCloud Drive aus – red, with the one thing to do). Off until the evaluation of probe P1 shows
 * that iOS gives these values for a folder outside the app's own container; until then an upload error counts as „Upload-Stand
 * unbekannt“ and only the sync report names it. The Leitung switches it after P1 (handtest H-111).
 */
export const UPLOAD_ERRORS_VERIFIED = false;

/** The iCloud states of the newest listings (sync files only; media and foreign files do not count). */
export function summarizeStore(inventory: readonly InventoryEntry[], uploadErrorsVerified = UPLOAD_ERRORS_VERIFIED): StoreSummary {
  const out: StoreSummary = { waiting: 0, uploading: 0, uploadUnknown: 0, conflictVersions: 0, copies: 0, manifestCopies: 0 };
  let uploadValues = false;
  for (const e of inventory) {
    if (!SYNC_PATH_RE.test(e.path)) continue;
    if (!e.path.includes('/') && e.path !== MANIFEST_FILE) {
      out.manifestCopies++;
      continue;
    }
    if (e.conflictVersion) {
      if (!e.path.includes('/')) out.manifestCopies++;
      else out.conflictVersions++;
      continue;
    }
    if (e.upload !== undefined) uploadValues = true;
    if (e.waiting) out.waiting++;
    if (e.upload === 'uploading') out.uploading++;
    if (e.upload === 'unknown') out.uploadUnknown++;
    if (e.upload === 'error' && e.uploadError) {
      if (uploadErrorsVerified) out.uploadError = e.uploadError;
      else {
        out.unverifiedUploadError = e.uploadError;
        out.uploadUnknown++;
      }
    }
    if (isCopy(e)) out.copies++;
  }
  if (!uploadValues) out.noUploadValues = true;
  return out;
}

/** What an upload error means for the person, with the one thing to do (requirement 3: only when iOS names it). */
export const UPLOAD_ERROR_TEXT: Record<UploadErrorKind, string> = {
  quota: 'iCloud ist voll – Dateien werden nicht hochgeladen. Bitte in den Einstellungen unter iCloud Platz schaffen; bis dahin bleibt alles auf diesem Gerät.',
  unavailable: 'iCloud Drive ist aus oder die Apple-ID abgemeldet – nichts wird hochgeladen. Bitte in den Einstellungen iCloud Drive einschalten; bis dahin bleibt alles auf diesem Gerät.',
  server: 'iCloud nimmt gerade nichts an. Auf diesem Gerät geht alles weiter; iCloud lädt später hoch.',
  other: 'iCloud konnte eine Datei nicht hochladen. Auf diesem Gerät geht alles weiter; der nächste Abgleich versucht es erneut.',
};

const files = (n: number) => `${n} ${n === 1 ? 'Datei' : 'Dateien'}`;

/** „Wartet auf iCloud (n Dateien)“ – `place` names the cloud („iCloud“, „den Cloud-Dienst“). */
export function waitingLabel(place: string, n: number): string {
  return `Wartet auf ${place} (${files(n)})`;
}

/** „iCloud lädt noch hoch (n)“. */
export function uploadingLabel(n: number): string {
  return `iCloud lädt noch hoch (${n})`;
}

export const UPLOAD_UNKNOWN_LABEL = 'Upload-Stand unbekannt';

/** r13-su2 (requirement 2): „n Änderungen noch nicht hochgeladen“ – local changes the last run could not send. */
export function unsentLabel(n: number): string {
  return `${n} ${n === 1 ? 'Änderung' : 'Änderungen'} noch nicht hochgeladen`;
}

/** „Unvollständig: Gerät <name> (n Dateien)“ – the run went on. */
export function incompleteText(name: string, n: number): string {
  return `Unvollständig: Gerät ${name} (${files(n)})`;
}

/** One device of the report: no name (it may be personal) – the short id, platform, versions, last run, lines read. */
export interface ReportDevice {
  deviceId: string;
  own: boolean;
  platform: string;
  appVersion: string;
  schemaVersion: number;
  lastSyncAt: string;
  /** Lines read of it and its target (`seq` of its device file), where known. */
  read?: number;
  target?: number;
}

export interface SyncReportInput {
  /** Version line of the app (versionLine). */
  app: string;
  /** Time of the report (ms). */
  at: number;
  /** Kind of storage („iCloud Drive“, „Ordner im Browser“, „GitHub“ …) – never the folder's name. */
  storage: string;
  /** The one-word state and its detail („Aktuell“, „Upload-Stand unbekannt“ …). */
  state: string;
  workspaceId?: string;
  items: number;
  devices: readonly ReportDevice[];
  /** r13-st1 (P-ST1-1): devices whose file in devices/ does not open (the gate cannot read their schema). */
  unreadableDevices?: readonly string[];
  summary?: StoreSummary;
  waits: readonly DeviceWait[];
  /** Entries under „Nicht übernommen“. */
  issues: number;
  lastRunAt?: number;
}

/** What the page knows when „Sync-Bericht kopieren“ is pressed – names and places included; the report leaves them out. */
export interface SyncReportFacts {
  app: string;
  at: number;
  /** The connected place (provider, its label, account, location) – only the kind goes into the report. */
  target?: { provider: string; providerLabel: string; account?: string; location?: string };
  /** The iOS app's switch „iCloud-Ordner“ and its note on a folder outside iCloud. */
  folderSwitch: boolean;
  folderNotice?: string;
  state: string;
  workspaceId?: string;
  items: number;
  ownId?: string;
  /** The device files as read (with their names – never in the report). */
  devices: readonly { deviceId: string; name: string; platform: string; appVersion: string; schemaVersion: number; lastSyncAt: string }[];
  /** r13-st1: devices whose device file did not open in the last run (by id). */
  unreadableDevices?: readonly string[];
  summary?: StoreSummary;
  waits: readonly DeviceWait[];
  issues: number;
  lastRunAt?: number;
}

/** The kind of storage – never the folder's or the account's name. */
export function storageKind(s: Pick<SyncReportFacts, 'target' | 'folderSwitch' | 'folderNotice'>): string {
  if (!s.target) return 'keiner';
  if (s.target.provider !== 'folder') return s.target.providerLabel;
  if (s.folderSwitch) return s.folderNotice ? 'Ordner auf diesem Gerät (iOS)' : 'iCloud Drive (iOS)';
  return 'Ordner im Browser';
}

/** The report from what the page knows (requirement 5): only kinds, counts, short ids, versions and times. */
export function syncReportFor(f: SyncReportFacts): string {
  const devices: ReportDevice[] = f.devices.map((d) => {
    const w = f.waits.find((x) => x.deviceId === d.deviceId);
    return { deviceId: d.deviceId, own: d.deviceId === f.ownId, platform: d.platform, appVersion: d.appVersion, schemaVersion: d.schemaVersion, lastSyncAt: d.lastSyncAt, ...(w ? { read: w.read, target: w.target } : {}) };
  });
  return syncReportText({
    app: f.app,
    at: f.at,
    storage: storageKind(f),
    state: f.state,
    ...(f.workspaceId ? { workspaceId: f.workspaceId } : {}),
    items: f.items,
    devices,
    ...(f.unreadableDevices?.length ? { unreadableDevices: f.unreadableDevices } : {}),
    ...(f.summary ? { summary: f.summary } : {}),
    waits: f.waits,
    issues: f.issues,
    ...(f.lastRunAt !== undefined ? { lastRunAt: f.lastRunAt } : {}),
  });
}

/** The first 8 characters of an id – enough to tell devices and workspaces apart, nothing more. */
export const shortId = (id: string) => id.slice(0, 8);

const utc = (ms: number) => new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';

/** The sync report as plain text (requirement 5). */
export function syncReportText(r: SyncReportInput): string {
  const lines = ['Sync-Bericht', `App: ${r.app}`, `Erstellt: ${utc(r.at)}`, `Speicherart: ${r.storage}`, `Zustand: ${r.state}`];
  if (r.lastRunAt !== undefined) lines.push(`Letzter Abgleich: ${utc(r.lastRunAt)}`);
  lines.push(`Arbeitsbereich: ${r.workspaceId ? `${shortId(r.workspaceId)}…` : 'keiner'}`, `Elemente: ${r.items}`, `Nicht übernommen: ${r.issues}`);
  lines.push(`Geräte: ${r.devices.length}`);
  for (const d of [...r.devices].sort((a, b) => (a.own === b.own ? (a.deviceId < b.deviceId ? -1 : 1) : a.own ? -1 : 1))) {
    const read = d.read !== undefined && d.target !== undefined ? ` · gelesen ${d.read} von ${d.target}` : '';
    const last = Date.parse(d.lastSyncAt);
    lines.push(`- ${shortId(d.deviceId)}${d.own ? ' (dieses Gerät)' : ''} · ${d.platform || '?'} · App ${d.appVersion || '?'} · Schema ${d.schemaVersion}${Number.isFinite(last) ? ` · zuletzt ${utc(last)}` : ''}${read}`);
  }
  // r13-st1 (P-ST1-1): a device file that does not open – its schema is unknown, so the gate cannot judge it
  for (const id of [...(r.unreadableDevices ?? [])].sort()) lines.push(`- Gerätedatei nicht lesbar: ${shortId(id)}`);
  for (const w of r.waits) {
    const what = w.kind === 'waiting' && !w.free ? 'wartet auf' : w.free ? 'ohne' : 'unvollständig:';
    lines.push(`- ${what} Gerät ${shortId(w.deviceId)} (${files(w.files)}, gelesen ${w.read} von ${w.target})`);
  }
  const s = r.summary;
  if (s) {
    // R13-SIC2-B4: a store without upload values (the folder in the browser) is no iCloud listing – its waiting files and copies count
    lines.push(s.noUploadValues ? 'Ordner:' : 'iCloud:', `- wartend: ${files(s.waiting)}`);
    if (!s.noUploadValues) lines.push(`- nicht hochgeladen: ${s.uploading}`);
    lines.push(`- Upload-Stand: ${uploadStateText(s)}`, `- Konfliktversionen: ${s.conflictVersions}`, `- Kopien: ${s.copies} (Manifest: ${s.manifestCopies})`);
  }
  return `${lines.join('\n')}\n`;
}

/** The upload state in the report (R13-SIC2-B5: an error not verified yet is named as reported, B4: none given by the store). */
function uploadStateText(s: StoreSummary): string {
  if (s.uploadError) return `Fehler (${s.uploadError})`;
  if (s.noUploadValues) return 'vom Speicher nicht gemeldet';
  const unverified = s.unverifiedUploadError ? `, gemeldet: Fehler (${s.unverifiedUploadError}), nicht bestätigt` : '';
  return s.uploadUnknown > 0 ? `unbekannt (${files(s.uploadUnknown)}${unverified})` : 'bekannt';
}
