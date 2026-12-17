// Ordner-Sync am Gerät (Plan §8.2 Advanced Mode, Konzept §14): Ablauf eines Abgleichs, Zustand für die Einstellungen und
// die gerätelokale Buchführung — ohne Schema-Änderung. Statt einer Outbox-Tabelle liegt in den Repository-Flags ein
// Basis-Abbild (der zuletzt abgeglichene SyncData-Stand); die eigenen Ops entstehen beim Abgleich als diffToOps(Basis, jetzt).
// Zeitstempel (stampOps): Element, Spalte und Dokument bekommen die HLC ihrer letzten Änderung (updatedAt) — nie kleiner als
// die eigene Uhr nach dem letzten Abgleich, nie größer als jetzt. So gewinnt eine ältere Änderung nicht allein dadurch, dass
// sie später abgeglichen wird (ops.ts). Was keinen Zeitstempel trägt (Zeitbereiche, Verknüpfungen, Einstellungen, Löschungen),
// bekommt die frische HLC des Abgleichs. Eine Outbox je Aktion (patchesToOps) bleibt der genauere Weg.
// Das Ergebnis wird als diffSyncData(vorher, r.data, r.invalid) ohne Undo-Eintrag und ohne neue Ops auf Speicher und
// Repository angewandt (appStore.applySyncDiff); die neue Basis ist „vorher + angewandte Änderungen“. Jeder Fehler vor dem
// Anwenden lässt den Bestand unberührt (runSync wirft, bevor lokal etwas geschieht). Erster Abgleich mit Bestand auf beiden
// Seiten: erst ein reiner Lese-Lauf, dann die Wahl „Diesen Stand hochladen“ / „Stand aus dem Ordner übernehmen“ (Konzept
// §14: nie stillschweigend).
// Die Basis ist an die Ordner-Historie gebunden (eigene Sequenznummer): Der Folgeabgleich liest erst und schreibt erst, wenn
// der Ordner dieses Gerät noch kennt und das Ergebnis nicht den Großteil des Bestands löscht — sonst beginnt er von vorn wie
// ein erster Abgleich (leerer Ordner → neu befüllen, sonst fragen). Während einer Geste wartet das Anwenden (holdSyncApply).
// Basis und Bestand gehören zusammen: Ersetzen „Alles löschen“, Import oder Testdaten den Bestand während eines Laufs
// (Bestands-Epoche, appStore.datasetMark), schreibt der Lauf nichts mehr – weder in den Ordner noch Basis oder Bestand – und
// beginnt nach dem Neuaufbau wie ein erster Abgleich (Rückfrage). Angewandt wird gegen den Stand beim Lesen: Was der Nutzer
// seither geändert hat, bleibt lokal und fehlt in der Basis (SyncApplyReport.deferred) – der nächste Lauf schickt es.
// Arbeitsbereich (Format v2, r13-s1): Vor jedem Lauf bindet bindWorkspace das Ziel – leer → neuer, verschlüsselter
// Arbeitsbereich (Manifest, Schlüssel in der Schlüsselablage, Wiederherstellungsschlüssel einmal zeigen); Manifest, Gerät
// nicht gebunden → beitreten (Schlüssel aus der Ablage oder Wiederherstellungsschlüssel eingeben); anderer Arbeitsbereich als
// gebunden → nie mischen, fragen; Dateien ohne Manifest → unberührt lassen. Das Schema-Tor (neueres Gerät im Ziel) macht den
// Lauf nur lesend: angewandt wird, was ankommt, geschrieben nichts; die Basis bleibt beim Ordner-Stand (SyncResult.folder),
// damit die eigenen Änderungen nach dem Update hochgehen.
// Document text (r13-s1b): per document the base remembers which text version (heads, core/sync/text.ts) its text stands for;
// the next text change names it as `base` (withTextBases). So concurrent changes give the same text with a conflict copy on
// every device, and a later change builds on it without appending the copy again.
// Locations over HTTP (r13-s2): besides the folder (File System Access API) connect() links GitHub or WebDAV – the connection
// with its credentials lies only in the key store (RemotePort); the transport is httpTransport over the provider's store
// (cache by version tag). Provider errors (FileStoreError) carry their kind (`problem`): an expired login, a full store,
// CORS … are „Aktion nötig“, offline and rate limit are „offline“; a version conflict (a second writer, e.g. another tab) is
// retried once at once. disconnect() unlinks (the cloud data stay) or first deletes the workspace files in the target. The
// recovery key lies in the key store so „Gerät hinzufügen“ can show it (recoveryCode); the device files from devices/ are
// `devices` in the state.
// r13-s3a (S3-E11, A4): OAuth providers connect through the same connect() – the route /oauth only exchanges the code and builds
// the connection; verify() names account and place, completeConnection takes them (and the newest tokens) in. While a return
// from a provider waits (the app started on /oauth) or is processed (holdRunsForOAuthReturn), no run starts – not even the
// start run; prepareToLeave finishes pending writes and a run before the page goes to the provider.
// r13-s3a rest: signIn starts a provider's sign-in (web: the page leaves, the route comes back with connect resp. renew; app:
// the finished connection is handed to connect resp. renew here). renew (A5) keeps base and binding for the same account and
// only takes the new tokens (Microsoft in the browser: also the sign-in time); another account is like connect. An expired
// sign-in of an OAuth provider (auth) is „Aktion nötig“ with „Verbindung erneuern“ on the page and in the toast (renewSignIn:
// Microsoft in the browser first without input, A7). „Trennen“ revokes where it goes without a secret (Dropbox), at most
// REVOKE_TIMEOUT_MS, and deletes locally in any case. watchRemoteChanges asks the store every REMOTE_POLL_MS in the foreground
// what changed (A10); a foreign change starts one run (throttle and stay).
// r13-s3b: Google Drive – in the browser the token model (an ended access token is „Verbindung erneuern“, one sign-in with the
// account as hint, B2), the account from the check (the store is opened again for the kept connection), the revocation in the
// body (B3) and the hint where its hidden app data can be deleted.
// r13-ad1 (AD-E10): in the demo version (deps.blocked, the marker of scripts/serve-werbung.mjs) every action returns at once with
// „skipped: blocked“ – no run, no connection, no sign-in, nothing joined; load only sets `blocked` for the page.
// r13-sic1 (iOS folder): the switch „iCloud-Ordner“ (flag sync.icloudFolder, setFolderEnabled; off = the platform never asks the
// module, G3); before the module serves the sync the first start's cleanup (prepareInstallation: marker missing → the key
// store's entries of an earlier installation, bookmark, binding and device id go, G6); the remembered folder before a saved HTTP
// connection (restoreTarget); availability evaluated again at the switch and back in the foreground (refresh, P-SIC1-1); the
// module's codes `denied`/`notFound` drop the folder (dropsFolder); leaving, a last run under the grace (syncOnLeave).
// r13-su2 (live and fast, requirements 1 to 3): the change query also asks the folder (every FOLDER_POLL_MS, no HTTP connection
// needed) and a found change runs at once (`immediate`, no throttle); the throttle holds only within a series of local changes;
// the return runs at once (syncOnReturn), leaving runs once when changes wait (every target, lines only), then automatic runs wait
// for the return; a run that waits for the store tries again after WAIT_RETRY_MS, a store over HTTP that fails on the way after
// a growing back-off (no query then, none offline; the event `online` ends it, syncOnOnline); changes a run could not send stand
// in the state (`unsent`).
// Reines TypeScript ohne React Native (Vitest: tests/unit/syncStore.test.ts); der Hook useSyncAutoRun liegt in SyncSection.tsx.

import { create } from 'zustand';

import { DEFAULT_CANVAS_AT, DEFAULT_CANVAS_ID } from '@/core/canvas/cardRules';
import { devicesReadWide, writesWideCards } from '@/core/canvas/cardWidth';
import { APP_FILE, APP_NAME } from '@/core/domain/appName';
import { RECOVERED_COLUMN_AT, RECOVERED_COLUMN_ID, RECOVERED_COLUMN_NAME } from '@/core/domain/columns';
import { errorMessage, errorName } from '@/core/domain/errors';
import { plural } from '@/core/domain/plural';
import type { Asset, Id, Item } from '@/core/domain/types';
import { createCipher, type SyncCryptoPort, type WorkspaceKey } from '@/core/sync/aesGcm';
import { canonicalJson } from '@/core/sync/canonical';
import type { CipherPort } from '@/core/sync/cipher';
import {
  completeConnection,
  type ConnectionInfo,
  type ConnectionInput,
  connectionLabel,
  type ConnectionSpec,
  describeConnection,
  GDRIVE_HIDDEN_DATA_TEXT,
  inputOf,
  isOAuthConnection,
  type OpenedStore,
  renewedConnection,
  sameConnectionPlace,
} from '@/core/sync/connections';
import { runSync, SyncKeyError, type SyncOptions, SyncReadError, type SyncResult } from '@/core/sync/engine';
import { ACTION_ERROR_KINDS, FileStoreError, type FileStoreErrorKind } from '@/core/sync/fileStore';
import { type FolderSilence, folderSilence, watchedTransport } from '@/core/sync/folderSilence';
import { FOLDER_DENIED_TEXT, FOLDER_GONE_TEXT, folderCodeOf, folderDropsAccess } from '@/core/sync/folderStore';
import { compareHlc, type Hlc, hlcWall, isDeviceId, normalizeDeviceId, packHlc, tickHlc, unpackHlc, zeroHlc } from '@/core/sync/hlc';
import { deleteWorkspaceFiles, type HttpSyncTransport, httpTransport } from '@/core/sync/httpTransport';
import { diffSyncData, omitFromDiff, SETTINGS_RECORD_KEY, type SyncDataDiff, syncRecordKey, type TableDiff } from '@/core/sync/materialize';
import { textIdentityOf } from '@/core/sync/merge';
import { OAUTH_CANCELLED_TEXT, type OAuthProviderId } from '@/core/sync/oauth';
import { oauthProvider } from '@/core/sync/oauthProviders';
import { diffToOps, nextTextBases, withTextBases } from '@/core/sync/ops';
import { formatRecoveryKey, parseRecoveryKey } from '@/core/sync/recoveryKey';
import { parseKnowledge, type SyncKnowledge } from '@/core/sync/knowledge';
import { type ConflictPlace, conflictPlaces } from '@/core/sync/concurrentTexts';
import { copyDocumentOrigin } from '@/core/sync/copyDocuments';
import { AUTO_MIN_INTERVAL_MS, changeRunDelay, FOLDER_POLL_MS, type LastRun, retryDelay, seriesRan, seriesStartOf, WAIT_RETRY_MS } from '@/core/sync/schedule';
import {
  LATER_SYNC_LISTS,
  RECORD_ENTITIES,
  type RecordEntity,
  SYNC_LIST_OF,
  type SyncData,
  syncedSettingsOf,
  type SyncEntity,
  syncRecordIdOf,
} from '@/core/sync/schema';
import { DEVICES_DIR, LOG_DIR, logFileName, MANIFEST_FILE, SNAPSHOT_DIR, snapshotFileName, type SyncTransport } from '@/core/sync/transport';
import type { QuarantineEntry, SyncOp } from '@/core/sync/types';
import { type DeviceWait, WAIT_FREE_MS } from '@/core/sync/waiting';
import { incompleteText, type StoreSummary, summarizeStore, unsentLabel, UPLOAD_UNKNOWN_LABEL, uploadingLabel, waitingLabel } from '@/core/sync/syncReport';
import { tabLock } from '@/core/sync/tabLock';
import {
  announceOwnDevice,
  createWorkspace,
  type DeviceFile,
  encodeManifest,
  inspectTarget,
  LEGACY_FOLDER_TEXT,
  NEWER_VERSION_TEXT,
  NOT_EMPTY_TEXT,
  ownDeviceFile,
  PLAINTEXT_WORKSPACE_TEXT,
  readSchemaGate,
  removeOwnDeviceCopies,
  type SchemaGate,
  type SyncManifest,
  unlockWorkspace,
  WAITING_TEXT,
  writeOwnDeviceFile,
} from '@/core/sync/workspace';
import { ASSET_SYNC_FILE_MAX_CHARS } from '@/core/domain/limits';
import { type AssetCipher, createAssetCipher, downloadAssetFile, type LocalAssetBytes, syncAssetFiles } from '@/core/sync/assetFiles';
import { isRecurring } from '@/core/recurrence/ids';
import { weekItemsToKeep } from '@/core/recurrence/syncKeep';
import { demoBlocksSync } from '@/core/exchange/demoData';
import { firstSyncPreset, hasOwnData, mergeOwnIntoFolder } from '@/core/exchange/ownData';
import { importFitNotes } from '@/core/exchange/importModes';
import { hhmmOf, todayLocal } from '@/core/domain/isoWeek';
import type { BackupEvent } from '@/core/store/backups';
import { assetStore } from '@/platform/assets';
import { demoSource } from '@/platform/demo';
import { newId } from '@/platform/ids';
import {
  beginSignIn,
  currentRoute,
  describeDevice,
  expoCryptoPort,
  forgetSyncFolder,
  isForeground,
  isSyncFolderAvailable,
  oauthReturnPending,
  pickSyncFolder,
  recoverySecretName,
  type RemotePort,
  remoteSync,
  restoreSyncFolder,
  SECRET_CONNECTION,
  setSyncFolderEnabled,
  type SignInOptions,
  type SignInPurpose,
  type SignInStart,
  SYNC_FOLDER_MISSING,
  SYNC_UNAVAILABLE_NATIVE,
  SYNC_UNAVAILABLE_WEB,
  type SyncDeviceDescription,
  type SyncFolder,
  syncFolderGrace,
  syncFolderSwitch,
  syncInstallMarker,
  syncKeyStore,
  type SyncKeyStore,
  syncTabLocks,
  SyncUnavailableError,
  syncUnavailableReason,
} from '@/platform/sync';

import { type DatasetMark, datasetMark, getRepository, type ToastAction, useAppStore, writesSettled } from './appStore';
import type * as BackupServiceModule from './backupService';
import { provideCardsWide } from './canvasSlice';
import { releaseUnusedAssetUrls } from './mediaActions';
import { assetBytesArrived, setRemoteAssetFetch } from './mediaRemote';

/**
 * Gerätelokale Schlüssel in der Flag-Ablage des Repositorys (kein Teil des Exports). Leerer Text heißt „nicht gesetzt“.
 * deviceId und hlc überstehen „Alles löschen“, Import und Seed (appStore DEVICE_SYNC_FLAGS, keepDeviceSyncFlags); base,
 * status, folderName und die Bindung an den Arbeitsbereich (workspaceId, keyId; r13-s1) fallen dabei bewusst – der Schlüssel
 * liegt in der Schlüsselablage, der nächste Lauf bindet still neu. Nie ein Schlüssel in den Flags (sie sind Teil der Sicherung).
 */
export const SYNC_FLAGS = {
  deviceId: 'sync.deviceId',
  hlc: 'sync.hlc',
  base: 'sync.base',
  status: 'sync.status',
  folderName: 'sync.folderName',
  workspaceId: 'sync.workspaceId',
  keyId: 'sync.keyId',
  /** r13-s6: the media files this device knows to be in the target – `{ ws, keys: ['full:<id>', …] }` (falls with the binding). */
  mediaUploaded: 'sync.mediaUploaded',
  /** r13-sic1: the switch „iCloud-Ordner (Vorschau)“ on iOS – '1' = on, else off (default); a device setting, it survives resets. */
  icloudFolder: 'sync.icloudFolder',
  /** r13-sic2 (P-SIC2-2): WaitMemory – since when another device holds the runs, and „ohne Gerät … weiter“ (falls with the binding). */
  waitMemory: 'sync.waitMemory',
  /**
   * r13-sr1 (P-SR1-5): the workspace this device was bound to before another target replaced it – `{ id, name }`; the first-sync
   * choice of another workspace names it and preselects „übernehmen“. Cleared after the first sync with the new workspace.
   */
  previousWorkspace: 'sync.previousWorkspace',
} as const;

/** Automatic runs (start, foreground, after a change) at most this often – one source: core/sync/schedule.ts. */
export { AUTO_MIN_INTERVAL_MS };
/** So viele Einträge der Liste „Nicht übernommen“ werden gemerkt; die Gesamtzahl steht daneben. */
const MAX_STORED_ISSUES = 20;
/**
 * Höchstens so lange wartet ein Abgleich auf das Ende einer Geste — ein hängengebliebener Halt blockiert den Sync nicht. Exported for
 * the test of the cap (R14-WN1-B6).
 */
export const APPLY_HOLD_MAX_MS = 60_000;
/** So oft beginnt ein Folgeabgleich neu, wenn sich der Bestand während des Laufs geändert hat; danach wendet er trotzdem an. */
const MAX_STALE_RETRIES = 2;
/** Ab so vielen Löschungen — und mehr als der Hälfte der lokalen Datensätze — fragt der Abgleich, statt anzuwenden. */
const MASS_REMOVAL_MIN = 2;

/**
 * The ways of the first-sync choice: „Diesen Stand hochladen“, „Stand aus dem Ordner übernehmen“ and (r13-sr1 requirements 4 and
 * 5, P-SR1-3) „Zusammenführen“ – the folder's state with this device's own merged in (core/exchange/ownData.ts), on every device.
 */
export type FirstSyncMode = 'upload' | 'adopt' | 'merge';
/**
 * How a run starts: the choice of a first sync, or „Trotzdem hochladen“ after long waiting (`anyway`, R13-SU1-B3) – that one
 * uploads only while the folder's data are still empty; once the other device's files have arrived, the normal first sync decides.
 */
type RunMode = FirstSyncMode | 'anyway';

/** r13-sr1 requirement 6: the backups the sync takes before this device's data set is replaced or merged (with their reason). */
export type SyncBackupEvent = Extract<BackupEvent, 'vor-uebernehmen' | 'vor-zusammenfuehren'>;

/** The outcome of such a backup: taken (or the newest already holds the state), or the reason in one plain German line. */
export type SyncBackupOutcome = { ok: true } | { ok: false; reason: string };

/** Warum gefragt wird: erster Abgleich mit diesem Ordner, Ordner kennt dieses Gerät nicht mehr, Abgleich löschte den Großteil. */
type FirstSyncReason = 'first' | 'unknown-folder' | 'mass-removal';

export interface SyncCounts {
  columns: number;
  timeRanges: number;
  items: number;
  documents: number;
  /** r12c/p17a: pinboards (every device has the default one) and cards. */
  canvases: number;
  canvasCards: number;
}

/** Wahl „hochladen“ oder „übernehmen“: was im Ordner liegt und was dieses Gerät hat. */
export interface FirstSyncChoice {
  reason: FirstSyncReason;
  folder: SyncCounts;
  local: SyncCounts;
  /** Andere Geräte, die schon in den Ordner geschrieben haben. */
  devices: number;
  /** r13-sr1: the way the choice preselects (requirement 5, P-SR1-5, P-SR1-6; core/exchange/ownData.ts firstSyncPreset). */
  preset: FirstSyncMode;
  /** P-SR1-5: the name of the workspace this device was bound to before – the items here (`local.items`) are its. */
  previous?: string;
  /** R14-WN2-B3: what „Zusammenführen“ would not take as it is and where it goes (importFitNotes); missing when everything fits. */
  mergeFit?: string[];
}

interface SyncDeviceInfo {
  deviceId: string;
  own: boolean;
  seq: number;
  /** Wandzeit der höchsten HLC des Geräts (ms). */
  lastActiveAt?: number;
  /** Anzahl Lücken im Protokoll (fehlende Zeilen, deren Datei noch nicht angekommen ist). */
  gaps: number;
}

/**
 * quarantine = a line in the folder, invalid = invalid after the merge, rejected = an own op refused, kept = kept locally,
 * recovered = in a deleted column, lies in „Wiederhergestellt“ (r13-s1b; taken over, for information only).
 */
type SyncIssueKind = 'quarantine' | 'invalid' | 'rejected' | 'kept' | 'recovered' | 'refused' | 'revived' | 'conflict';

/** The message per item in the column „Wiederhergestellt“ (r13-s1b requirement 2). */
export const RECOVERED_ISSUE_TEXT = `Seine Spalte wurde auf einem anderen Gerät gelöscht – liegt jetzt in „${RECOVERED_COLUMN_NAME}“`;
/** r13-su2 (P-SU2-1): the own snapshot in the target does not open – the run goes on, nothing is lost here. */
export const OWN_SNAPSHOT_BROKEN_TEXT = 'Der eigene Snapshot im Sync-Ordner ist nicht lesbar. Der Abgleich läuft weiter, nichts geht verloren; nach 24 Stunden wird er neu geschrieben.';

interface SyncIssue {
  kind: SyncIssueKind;
  where: string;
  message: string;
}

export interface SyncStatus {
  at: number;
  /** Lokal übernommene Änderungen anderer Geräte. */
  changes: number;
  /** Eigene Ops, die in den Ordner geschrieben wurden. */
  appended: number;
  devices: SyncDeviceInfo[];
  /** Die ersten MAX_STORED_ISSUES Einträge. */
  issues: SyncIssue[];
  issueCount: number;
}

/**
 * Warum ein Lauf nichts tat. cancelled = Ordnerwahl abgebrochen, choice-pending = automatischer Lauf während einer offenen
 * Wahl, no-choice = resolveChoice ohne offene Wahl.
 */
type SyncSkipReason =
  | 'unavailable'
  | 'no-folder'
  | 'not-ready'
  | 'recent'
  | 'cancelled'
  | 'choice-pending'
  | 'no-choice'
  | 'rebuilt'
  | 'prompt-pending'
  | 'no-prompt'
  | 'oauth-return'
  | 'signing-in'
  | 'blocked'
  /** r13-su1 (V-4): the store has not delivered what another device wrote yet – nothing uploaded, the next run looks again. */
  | 'waiting'
  /** r13-sic2 (P-SIC2-3): another tab of this origin syncs – this one neither reads nor writes the target. */
  | 'other-tab'
  /** r13-su2 (AZ-5): an automatic run while the app is in the background – after the one run when leaving no access until the return. */
  | 'background';

/** r13-su1 (V-4): after this long of waiting the page offers „Weiter warten“, „Trotzdem hochladen“, „Anderen Ordner wählen“. */
export const WAIT_CHOICE_MS = 10 * 60 * 1000;

/** r13-sic2 (P-SIC2-1): the toast after two installations with one device id were found – this one goes on under a new id. */
export const SHARED_DEVICE_TEXT = 'Eine zweite Installation nutzte dieselbe Geräte-ID. Ihre Änderungen sind zusammengeführt; dieses Gerät gleicht ab jetzt unter einer neuen ID ab.';

/** r13-su1 (V-4): the sync waits for the store (another device's files, or the manifest, have not arrived yet). */
export interface SyncWaiting {
  /** Since when (ms). */
  since: number;
  /** At least WAIT_CHOICE_MS – the page offers the choice. */
  long: boolean;
  /** „Trotzdem hochladen“ is possible (a workspace is there, only another device's data are missing). */
  canUpload: boolean;
  /**
   * r13-sic2 (P-SIC2-2): the devices whose files the run waits for (any run, not only the first) – with their name from devices/
   * and the files that wait or are missing; after WAIT_CHOICE_MS the page offers „Weiter warten“ or „Ohne Gerät <Name> weiter“.
   */
  devices?: { deviceId: string; name: string; files: number }[];
}

/**
 * r13-sic2 (P-SIC2-2): per other device the versions of its files while it holds the runs, since when unchanged, and whether the
 * person chose to go on without it – kept in the flag sync.waitMemory, so 24 hours count across restarts.
 */
interface WaitMemory {
  [deviceId: string]: { fp: string; since: number; skip?: true };
}

/** r13-sic2: what the page and the report show of a store kept in step by iCloud (states of the newest listings, waits, gaps). */
export interface SyncCloudState {
  /** The cloud in texts: „iCloud“ (the iOS folder), „den Cloud-Dienst“ (the folder in the browser). */
  place: string;
  summary?: StoreSummary;
  /** Waits (blocking or free) and gaps of the last run, per other device with its name. */
  waits: (DeviceWait & { name: string })[];
}


/**
 * Rückfrage zum Arbeitsbereich (r13-s1 Anforderungen 4 und 12): `recovery-key` = nach dem Anlegen einmal zeigen (nur im
 * Speicher, nie gespeichert); `join` = Ziel verschlüsselt, Schlüssel fehlt hier – Wiederherstellungsschlüssel eingeben;
 * `foreign` = das Ziel gehört zu einem anderen Arbeitsbereich als dem gebundenen – neu verbinden oder abbrechen.
 * `tampered` (R13-S1-B1, „Aktion nötig“) = the manifest no longer fits this device's key (encryption removed or another key
 * id) – nothing is written until it fits again or another folder is chosen.
 */
export type WorkspacePrompt =
  | { kind: 'recovery-key'; code: string }
  | { kind: 'join'; error?: string }
  | { kind: 'foreign' }
  | { kind: 'tampered' }
  /** r13-sr2 (P-SR2-4): `gone` = this device was bound to a workspace that is no longer in the target (deleted or emptied). */
  | { kind: 'create'; gone?: boolean };


/**
 * `moved`, `leftOut` (R14-WN2-B3): a first sync's „Zusammenführen“ – own items that went into another time range of the folder, own
 * records that did not fit (the toast names both).
 */
export type SyncOutcome =
  | { kind: 'synced'; changes: number; appended: number; issues: number; readOnly?: boolean; recovered?: number; moved?: number; leftOut?: number }
  | { kind: 'choice'; choice: FirstSyncChoice }
  | { kind: 'workspace'; prompt: 'join' | 'foreign' | 'tampered' | 'create' }
  | { kind: 'skipped'; reason: SyncSkipReason }
  /** r13-sr1 requirement 6: the backup before „übernehmen“ or „Zusammenführen“ failed – nothing changed, the choice stays. */
  | { kind: 'skipped'; reason: 'backup-failed'; message: string }
  | { kind: 'failed'; message: string };

/** Ordnerzugriff der Plattform (Standard: @/platform/sync); austauschbar für Tests und den späteren Easy Mode. */
export interface SyncPlatform {
  isAvailable(): boolean;
  unavailableReason(): string | undefined;
  /** Nur aus einer Nutzergeste; `undefined` = abgebrochen. r14-ko (KE5): `dialogClosed` once the dialog closed with a folder (web). */
  pick(dialogClosed?: () => void): Promise<SyncFolder | undefined>;
  restore(requestPermission: boolean): Promise<SyncFolder | undefined>;
  forget(): Promise<void>;
  /** r13-sic1: the platform has the switch „iCloud-Ordner (Vorschau)“ (iOS); without it the folder needs no switch. */
  folderSwitch?: boolean;
  /** r13-sic1: the switch's state – off, the platform neither loads nor asks the folder module (G3). */
  setFolderEnabled?(on: boolean): void;
  /** r13-sic1 requirement 4: whether this installation's marker was there; `create` sets it. Only asked with the folder available. */
  installMarker?(create: boolean): Promise<boolean>;
  /** r13-sic1: a last run when the app leaves the foreground – start and end of the system's grace. */
  backgroundGrace?(start: boolean): Promise<void>;
}

/** Was das Anwenden nicht übernehmen konnte — lokal bleibt die bisherige Fassung, die Basis ebenso. */
export interface SyncApplyReport {
  skipped: { entity: RecordEntity; id: Id }[];
  /**
   * Seit dem Lesen lokal geändert (Nutzeraktion während des Laufs): lokal bleibt diese Fassung, die Basis behält die gelesene
   * – der nächste Lauf schickt die Änderung, die HLC entscheidet. Kein Fehler, darum kein Eintrag unter „Nicht übernommen“.
   */
  deferred?: { entity: SyncEntity; id: Id }[];
  /**
   * r14-sp (R14-SP-B1, -B2): what this device's database does not hold as memory shows it – a write of this apply the database
   * refused twice, or a record a held write names (left out of the apply, memory keeps this device's waiting change). Both wait
   * for „Erneut versuchen“. The base keeps the version this run read, also in a read-only run: the next run applies the other
   * device's version again, or sends this device's once it is written; a restart before that (it empties what waits) leaves the
   * database's version – never a base that would make the next run send the old version back over the other device's change.
   * A report of this device only, no sync format. Not under „Nicht übernommen“ (the hint „Nicht gespeichert“ says it).
   */
  held?: { entity: SyncEntity; id: Id }[];
  /** Der Bestand wurde seit dem Lesen neu aufgebaut (Alles löschen, Import, Testdaten): nichts angewandt. */
  discarded?: boolean;
}

/** Stand beim Lesen, gegen den das Anwenden prüft (appStore.applySyncDiff). */
export interface SyncApplyGuard {
  mark: DatasetMark;
  /** updatedAt je Dokument beim Lesen (fehlt = gab es nicht) – Dokumente liegen nur im Repository. */
  documents: ReadonlyMap<Id, number>;
}

/** Der lokale Bestand aus Sicht des Syncs (Standard: appStore + Repository-Flags). */
interface SyncLocalPort {
  isReady(): boolean;
  /** Der vollständige Bestand (nicht nur ein Datenfenster) — was hier fehlt, gilt als gelöscht. Erst nach allen laufenden Schreibzugriffen. */
  read(): Promise<SyncData>;
  /** Änderungen anderer Geräte übernehmen: ohne Undo-Eintrag, ohne neue Ops; mit `guard` nur, was seit dem Lesen lokal gleich blieb. */
  apply(diff: SyncDataDiff, guard?: SyncApplyGuard): Promise<SyncApplyReport>;
  readFlag(key: string): Promise<string | undefined>;
  writeFlag(key: string, value: string): Promise<void>;
  /** r13-s3a: with an action („Verbindung erneuern“) where the person can fix it right from the toast. */
  toast(text: string, action?: ToastAction): void;
  /**
   * Stand des Bestands (Bestands-Epoche und Referenzen im Speicher, appStore.datasetMark): Ändert er sich zwischen Lesen und
   * Anwenden (Nutzeraktion während des Laufs), beginnt ein Folgeabgleich neu, statt die Aktion mit dem Ordner-Stand zu
   * überschreiben; eine neue Epoche (Neuaufbau) verwirft den Lauf ganz. Fehlt es, kein Vergleich und kein Schutz.
   */
  mark?(): DatasetMark;
  /** Wartet, bis laufende Schreibzugriffe und ein Neuaufbau fertig sind (vor einem neuen Versuch). */
  settled?(): Promise<void>;
  /** r13-s6: the media records only (the media phase; absent = from read()). */
  assets?(): Promise<Asset[]>;
}

interface SyncDeps {
  platform: SyncPlatform;
  local: SyncLocalPort;
  clock: () => number;
  /** Rohe ID für die Geräte-ID (normalizeDeviceId macht daraus einen Dateinamen). */
  newDeviceId: () => string;
  /** Weiter an runSync (Zeitgrenzen, Verdichtung); cipher und readOnly setzt der Arbeitsbereich. */
  options: SyncOptions;
  /** Zufall und AES-GCM (Standard: expo-crypto). */
  crypto: SyncCryptoPort;
  /** Schlüsselablage am Gerät (Standard: IndexedDB KEY_DB_NAME bzw. expo-secure-store). */
  keys: SyncKeyStore;
  /** Angaben für die eigene Gerätedatei `devices/<id>.json`. */
  device: () => SyncDeviceDescription;
  /**
   * Test switch only (R13-S1-B1): join a plain-text workspace (manifest without encryption). The app never sets it – it refuses
   * such a target; the tests of the sync flow run in plain-text folders with it.
   */
  allowPlaintext?: boolean;
  /** r13-s2: HTTP connections (GitHub, WebDAV). Absent = only the folder (tests of the folder flows). */
  remote?: RemotePort;
  /** r13-s6: the bytes of the media on this device (platform store). Absent = no media phase. */
  media?: LocalAssetBytes;
  /** r13-s3a (A4): a return from a provider's sign-in waits (web: the app started on /oauth) – no run before it is processed. */
  returning?: () => boolean;
  /** r13-s3a: starts a provider's sign-in (web: the page leaves; app: the finished connection comes back). */
  signIn?: (provider: OAuthProviderId, purpose: SignInPurpose, returnTo: string, options: SignInOptions) => Promise<SignInStart>;
  /** r13-s3a (A7): the route a renewal comes back to. */
  route?: () => string;
  /** r13-s3a (A7): how long „Trennen“ waits for the revocation (tests shorten it); default REVOKE_TIMEOUT_MS. */
  revokeTimeoutMs?: number;
  /** r13-s3a (A10): the tab is visible resp. the app active – the change query asks only then. Absent = always. */
  foreground?: () => boolean;
  /**
   * r13-ad1 (AD-E10): the demo version (its server's marker) – no run, no connection, no sign-in, nothing joined, so example data
   * never reach a sync target. Absent = never.
   */
  blocked?: () => boolean;
  /** r13-su1 (V-4): waits before the second look of a store with a delayed listing (LIST_SETTLE_MS); tests move their clock. */
  sleep?: (ms: number) => Promise<void>;
  /**
   * r13-sr1 requirement 6 (ADR 0008): an event backup of this device's data set before „übernehmen“ or „Zusammenführen“ replaces
   * or merges it (the app: backupService.backupBefore). Absent = no backup (the tests of the flows; resetSyncForTests).
   */
  backup?: (event: SyncBackupEvent) => Promise<SyncBackupOutcome>;
  /**
   * r13-sic2 (P-SIC2-3): true once this tab holds the sync of its origin (Web Locks, core/sync/tabLock.ts); false = another tab
   * syncs, this run neither reads nor writes. Absent = always this one (the app, tests).
   */
  tabLock?: () => Promise<boolean>;
  /**
   * r13-su2: the timer of the retries (a run that waits for the store, the back-off of a store over HTTP). Absent = setTimeout;
   * tests hand in their own.
   */
  timer?: ChangeTimer;
  /** r13-su2 (requirement 3): the device has a network (web: navigator.onLine). Absent = always – no query while it says no. */
  online?: () => boolean;
}

// --- Reine Helfer ---------------------------------------------------------------------------------------------------

/** Ordner nur lesen: Schreiben läuft ins Leere — für den Probelauf vor der Wahl beim ersten Abgleich. */
export function readOnlyTransport(t: SyncTransport): SyncTransport {
  return {
    ...(t.delayedListing ? { delayedListing: true } : {}),
    listLogs: () => t.listLogs(),
    readLog: (name) => t.readLog(name),
    listSnapshots: () => t.listSnapshots(),
    readSnapshot: (name) => t.readSnapshot(name),
    appendLog: async () => undefined,
    writeLog: async () => undefined,
    writeSnapshot: async () => undefined,
    readFile: (path) => t.readFile(path),
    listFiles: (dir) => t.listFiles(dir),
    writeFile: async () => undefined,
    createFile: async () => false,
    // r13-sic2: removing a copy is a write too; the states of the listings stay readable
    removeLog: async () => undefined,
    removeSnapshot: async () => undefined,
    ...(t.inventory ? { inventory: () => t.inventory!() } : {}),
  };
}

/** Dateinamen, die ein Lauf im Ordner vorgefunden hat (listLogs/listSnapshots vor dem ersten Schreiben). */
interface ListedFiles {
  logs: readonly string[];
  snapshots: readonly string[];
}

interface DeferredTransport {
  transport: SyncTransport;
  listed: ListedFiles;
  /** Zurückgehaltene Schreibzugriffe. */
  pending(): number;
  /** Zurückgehaltene Schreibzugriffe in der Reihenfolge des Laufs ausführen. */
  commit(): Promise<void>;
}

/**
 * Lesen wie gewohnt, Schreiben erst auf commit(): So prüft der Folgeabgleich das Ergebnis, bevor etwas im Ordner landet.
 * runSync liest nach dem ersten Schreiben nichts mehr, und die eigenen Dateien schreibt nur dieses Gerät — die Folge im
 * Ordner ist dieselbe wie beim direkten Schreiben, nur später.
 */
export function deferredTransport(t: SyncTransport): DeferredTransport {
  const writes: (() => Promise<void>)[] = [];
  const listed: { logs: string[]; snapshots: string[] } = { logs: [], snapshots: [] };
  return {
    transport: {
      ...(t.delayedListing ? { delayedListing: true } : {}),
      ...(t.inventory ? { inventory: () => t.inventory!() } : {}),
      // r13-sic2: a copy goes after the own log is written – in the order of the run
      ...(t.removeLog ? { removeLog: async (name: string, version?: string) => void writes.push(() => t.removeLog!(name, version)) } : {}),
      ...(t.removeSnapshot ? { removeSnapshot: async (name: string, version?: string) => void writes.push(() => t.removeSnapshot!(name, version)) } : {}),
      listLogs: async () => {
        listed.logs = [...(await t.listLogs())];
        return [...listed.logs];
      },
      readLog: (name) => t.readLog(name),
      listSnapshots: async () => {
        listed.snapshots = [...(await t.listSnapshots())];
        return [...listed.snapshots];
      },
      readSnapshot: (name) => t.readSnapshot(name),
      appendLog: async (name, text) => {
        writes.push(() => t.appendLog(name, text));
      },
      writeLog: async (name, text) => {
        writes.push(() => t.writeLog(name, text));
      },
      writeSnapshot: async (name, text) => {
        writes.push(() => t.writeSnapshot(name, text));
      },
      readFile: (path) => t.readFile(path),
      listFiles: (dir) => t.listFiles(dir),
      writeFile: async (path, text) => {
        writes.push(() => t.writeFile(path, text));
      },
      // runSync legt keine Dateien an; vorsichtshalber wie ein Schreibzugriff zurückgehalten (Ergebnis: „angelegt“, wenn sie fehlte)
      createFile: async (path, text) => {
        const missing = (await t.readFile(path)) === undefined;
        writes.push(async () => void (await t.createFile(path, text)));
        return missing;
      },
    },
    listed,
    pending: () => writes.length,
    commit: async () => {
      for (const write of writes.splice(0)) await write();
    },
  };
}

function countsOf(data: SyncData): SyncCounts {
  return {
    columns: data.columns.length,
    timeRanges: data.timeRanges.length,
    items: data.items.length,
    documents: data.documents.length,
    canvases: data.canvases.length,
    canvasCards: data.canvasCards.length,
  };
}

/** Kein einziger Datensatz (Einstellungen zählen nicht: jedes Gerät hat sie). */
function isEmptySyncData(data: SyncData): boolean {
  return RECORD_ENTITIES.every((e) => !(data[SYNC_LIST_OF[e]] ?? []).length);
}

/**
 * Eigener Bestand, den eine Übernahme ersetzen würde: Elemente, Dokumente oder eine bearbeitete Spalte. Ein frisches Gerät
 * hat nur die Standardspalten und -zeitbereiche und die Standard-Pinnwand aus appStore.init (createdAt = updatedAt) — dort
 * gibt es nichts zu entscheiden. Bearbeitete Zeitbereiche erkennt das nicht (sie tragen keinen Zeitstempel). Karten zählen
 * als eigener Bestand, eine weitere oder umbenannte Pinnwand ebenso (r12c/p17a).
 */
export function hasOwnContent(data: SyncData): boolean {
  return (
    data.items.length > 0 ||
    data.documents.length > 0 ||
    data.itemDocuments.length > 0 ||
    data.canvasCards.length > 0 ||
    data.assets.length > 0 ||
    // r13-u5w1: labels, series, day entries and connections are own content too
    (data.labels ?? []).length > 0 ||
    (data.recurrences ?? []).length > 0 ||
    (data.recurrenceDays ?? []).length > 0 ||
    (data.canvasEdges ?? []).length > 0 ||
    data.columns.some((c) => c.updatedAt !== c.createdAt) ||
    data.canvases.some((c) => c.id !== DEFAULT_CANVAS_ID || c.updatedAt !== c.createdAt)
  );
}

/** The record lists a mass removal counts (links apart: they follow their item or document). */
const COUNTED_LISTS = RECORD_ENTITIES.filter((e) => e !== 'itemDocument').map((e) => SYNC_LIST_OF[e]);
const recordCount = (data: SyncData) => COUNTED_LISTS.reduce((n, list) => n + (data[list] ?? []).length, 0);
const removalCount = (diff: SyncDataDiff) => COUNTED_LISTS.reduce((n, list) => n + (diff[list]?.remove.length ?? 0), 0);
const hasRemovals = (diff: SyncDataDiff) => removalCount(diff) + diff.itemDocuments.remove.length > 0;

/** Würde der Abgleich mehr als die Hälfte der lokalen Datensätze entfernen (mindestens MASS_REMOVAL_MIN)? Dann fragen. */
export function isMassRemoval(before: SyncData, diff: SyncDataDiff): boolean {
  const removed = removalCount(diff);
  return removed >= MASS_REMOVAL_MIN && removed * 2 > recordCount(before);
}

/** Basis-Abbild im Flag sync.base, an die Ordner-Historie gebunden. */
interface SyncBase {
  /** Zuletzt abgeglichener Stand. */
  data: SyncData;
  /** Höchste eigene Sequenznummer im Ordner nach dem Abgleich (0 = noch keine eigene Zeile, nur der eigene Snapshot). */
  ownSeq: number;
  /**
   * Nur lesend entstanden (Schema-Tor), ohne eigene Dateien im Ordner: Das Gerät hat hier noch nie geschrieben – der Ordner
   * „kennt“ es trotzdem (folderKnowsDevice), sonst fragte jeder Lauf von vorn.
   */
  held?: boolean;
  /**
   * r13-s1b: per document the text version its text in `data` stands for (heads, core/sync/text.ts) – the next text op names it
   * as `base`. Missing (a base from before) = no base, last writer wins as before.
   */
  texts?: Record<Id, string[]>;
  /**
   * r13-sr2 (V-3): what this device had read of every other device at the end of the run, and the values of what it removed
   * (core/sync/knowledge.ts). Optional: a base from before (and the reader of e8458a0, which ignores the key) has none – then the
   * rules of late lines stay off for one run.
   */
  knowledge?: SyncKnowledge;
}

export function encodeSyncBase(base: SyncBase): string {
  const texts = base.texts && Object.keys(base.texts).length ? { texts: base.texts } : {};
  const knowledge = base.knowledge ? { knowledge: base.knowledge } : {};
  return JSON.stringify({ ownSeq: base.ownSeq, ...(base.held ? { held: true } : {}), ...texts, ...knowledge, data: base.data });
}

/** A stored `texts` map, or undefined when it is not one (then the base counts as one without it). */
function textsOf(v: unknown): Record<Id, string[]> | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined;
  const entries = Object.entries(v as Record<string, unknown>);
  if (!entries.every(([, list]) => Array.isArray(list) && list.every((h) => unpackHlc(h) !== undefined))) return undefined;
  return Object.fromEntries(entries) as Record<Id, string[]>;
}

/**
 * A stored base → SyncData, or undefined when it is not one. The five lists of the first sync version are required; the lists
 * that came later (LATER_SYNC_LISTS – r12c/p17a: `canvases`, `canvasCards`; r13-s6: `assets`; r13-u5w1: labels, series, day
 * entries, connections) are missing in a base stored before them and read as EMPTY – the base stays valid (no new first sync with
 * its question), the first run after the upgrade reports the local records of these lists as new. A present list must be a list.
 */
function syncDataOf(v: unknown): SyncData | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const b = v as Partial<Record<keyof SyncData, unknown>>;
  const lists = [b.columns, b.timeRanges, b.items, b.documents, b.itemDocuments];
  if (!lists.every(Array.isArray) || typeof b.settings !== 'object' || b.settings === null) return undefined;
  const out: Record<string, unknown> = { ...(v as SyncData) };
  for (const key of LATER_SYNC_LISTS) {
    const list = b[key];
    if (list === undefined) out[key] = [];
    else if (!Array.isArray(list)) return undefined;
  }
  return out as unknown as SyncData;
}

/** Flag → Basis. Unlesbar oder ohne Bindung (ältere Fassung) heißt „keine Basis“: Der nächste Lauf beginnt wie ein erster. */
export function parseSyncBase(raw: string | undefined): SyncBase | undefined {
  if (!raw) return undefined;
  try {
    const b = JSON.parse(raw) as { data?: unknown; ownSeq?: unknown; held?: unknown; texts?: unknown; knowledge?: unknown } | null;
    const data = b ? syncDataOf(b.data) : undefined;
    if (!b || !data || typeof b.ownSeq !== 'number' || !Number.isInteger(b.ownSeq) || b.ownSeq < 0) return undefined;
    const texts = textsOf(b.texts);
    const knowledge = parseKnowledge(b.knowledge);
    return { data, ownSeq: b.ownSeq, ...(b.held === true ? { held: true } : {}), ...(texts ? { texts } : {}), ...(knowledge ? { knowledge } : {}) };
  } catch {
    return undefined;
  }
}

/**
 * Kennt der Ordner dieses Gerät noch so weit, wie die Basis es voraussetzt? Eigenes Protokoll oder eigener Snapshot lagen
 * darin, und die höchste eigene Sequenznummer vor diesem Lauf (gesehen − eben angehängt) reicht bis zur gemerkten. Sonst
 * ist der Ordner geleert, neu angelegt oder ein anderer — r.data ist dann nicht „Basis + Änderungen anderer Geräte“.
 */
export function folderKnowsDevice(r: Pick<SyncResult, 'devices' | 'appended'>, deviceId: string, ownSeq: number, listed: ListedFiles, held = false): boolean {
  const ownFiles = hasOwnFiles(listed, deviceId);
  if (!ownFiles) return held && ownSeq === 0;
  const seen = r.devices.find((d) => d.deviceId === deviceId)?.seq ?? 0;
  return seen - r.appended >= ownSeq;
}

const hasOwnFiles = (listed: ListedFiles, deviceId: string) =>
  listed.logs.includes(logFileName(deviceId)) || listed.snapshots.includes(snapshotFileName(deviceId));

/** Kinds whose records carry `updatedAt` (r13-u5w1: also labels, sections, day entries and connections – the younger action wins). */
const STAMPED_ENTITIES: ReadonlySet<SyncEntity> = new Set<SyncEntity>(['item', 'column', 'document', 'canvas', 'canvasCard', 'asset', 'label', 'recurrence', 'recurrenceDay', 'canvasEdge']);

/**
 * Zeitstempel je Op (siehe Kopf): `last` = eigene Uhr nach dem letzten Abgleich, `fresh` = tickHlc(last, jetzt).
 * put/patch auf Element, Spalte, Dokument → min(tickHlc(last, updatedAt), fresh); alles andere → fresh.
 * Jede Änderung seit dem letzten Abgleich geschah nach ihm — kleiner als `last` darf ihr Stempel also nie sein.
 * The unchanged default pinboard (fixed stamps DEFAULT_CANVAS_AT, ADR 0014 no. 3) is no change: it gets the smallest stamp (wall 0),
 * older than any change on any device – also when this device synced after another one renamed it (an old app version kept
 * syncing, its clock passed the rename) and only now, after its upgrade, sends the pinboard it created on loading (P17A-B2).
 */
export function stampOps(ops: readonly SyncOp[], after: SyncData, last: Hlc, fresh: Hlc, base?: SyncData): SyncOp[] {
  const freshPacked = packHlc(fresh);
  // r13-u5w1 (R13-U5W1-B1): the removal of a week item counts from what this device knew – just after its last sync. A change of
  // the item another device made since then is younger, and the week item stays (materialize): a weekPlan never removes what it
  // could not see touched; a person's removal after seeing the change is younger than it and removes it
  const weekItems = new Set((base?.items ?? []).filter((i) => isRecurring(i)).map((i) => i.id));
  const afterLastSync = packHlc(tickHlc(last, 0));
  const updatedAt = new Map<string, number>();
  for (const entity of RECORD_ENTITIES) {
    if (!STAMPED_ENTITIES.has(entity)) continue;
    for (const row of (after[SYNC_LIST_OF[entity]] ?? []) as readonly { id: Id; updatedAt: number }[]) updatedAt.set(syncRecordKey(entity, row.id), row.updatedAt);
  }
  return ops.map((op) => {
    if (op.kind === 'del' && op.entity === 'item' && weekItems.has(op.id)) return { ...op, hlc: afterLastSync };
    const at = op.kind === 'del' || !STAMPED_ENTITIES.has(op.entity) ? undefined : updatedAt.get(syncRecordKey(op.entity, op.id));
    if (at === undefined || !Number.isFinite(at)) return { ...op, hlc: freshPacked };
    if (op.entity === 'canvas' && op.id === DEFAULT_CANVAS_ID && at === DEFAULT_CANVAS_AT) return { ...op, hlc: packHlc(zeroHlc(last.node)) };
    // r13-s1b: the unchanged recovery column likewise (fixed stamps, never newer than a change of a person)
    if (op.entity === 'column' && op.id === RECOVERED_COLUMN_ID && at === RECOVERED_COLUMN_AT) return { ...op, hlc: packHlc(zeroHlc(last.node)) };
    const own = packHlc(tickHlc(last, at));
    return { ...op, hlc: compareHlc(own, freshPacked) < 0 ? own : freshPacked };
  });
}

function applyTable<T>(list: readonly T[], diff: TableDiff<T>, key: (t: T) => Id): T[] {
  const map = new Map(list.map((t) => [key(t), t] as const));
  for (const id of diff.remove) map.delete(id);
  for (const t of diff.put) map.set(key(t), t);
  return [...map.values()];
}

/** Bestand + Änderungen → neuer Bestand (für die Basis nach dem Abgleich). */
export function applyDiffToData(data: SyncData, diff: SyncDataDiff): SyncData {
  const out: Record<string, unknown> = { settings: { ...data.settings, ...diff.settings } };
  for (const entity of RECORD_ENTITIES) {
    const list = SYNC_LIST_OF[entity];
    out[list] = applyTable((data[list] ?? []) as unknown[], (diff[list] ?? { put: [], remove: [] }) as TableDiff<unknown>, (r) => syncRecordIdOf(entity, r));
  }
  return out as unknown as SyncData;
}

/**
 * Löschungen, die nach dem Anwenden lokal noch stehen (eine Store-Aktion, die sie auslässt, ohne sie zu melden): Sie zählen
 * als ausgelassen — die Basis behält die lokale Fassung, und der nächste Lauf belebt sie nicht auf allen Geräten wieder.
 */
export function unappliedRemovals(diff: SyncDataDiff, after: SyncData): SyncApplyReport['skipped'] {
  const out: SyncApplyReport['skipped'] = [];
  for (const entity of RECORD_ENTITIES) {
    const list = SYNC_LIST_OF[entity];
    const here = new Set(((after[list] ?? []) as unknown[]).map((r) => syncRecordIdOf(entity, r)));
    for (const id of diff[list]?.remove ?? []) if (here.has(id)) out.push({ entity, id });
  }
  return out;
}

/**
 * R13-U5W1-B1: the week items a result would remove or overwrite although this device touched them (weekItemsToKeep): their keys
 * with their links (a link of a removed item falls with it) – left out of the applied diff and of the base, so the next run sends
 * them again – and the versions to put here where a kept item is joined with the other device's (a note there, a check here).
 */
export function weekItemKeep(before: SyncData, base: SyncData | undefined, diff: SyncDataDiff): { keys: Set<string>; puts: Item[] } {
  const kept = weekItemsToKeep(base?.items, before.items, diff.items.remove, diff.items.put);
  if (kept.length === 0) return { keys: new Set(), puts: [] };
  const ids = new Set(kept.map((k) => k.id));
  const keys = new Set(kept.map((k) => syncRecordKey('item', k.id)));
  for (const l of before.itemDocuments) if (ids.has(l.itemId)) keys.add(syncRecordKey('itemDocument', syncRecordIdOf('itemDocument', l)));
  const here = new Map(before.items.map((i) => [i.id, i] as const));
  const puts = kept.filter((k) => canonicalJson(k.item) !== canonicalJson(here.get(k.id))).map((k) => k.item);
  return { keys, puts };
}

/** The diff without the kept records and with the joined versions to put here (exported for the store-path devices of the tests). */
export function withKept(diff: SyncDataDiff, keep: { keys: ReadonlySet<string>; puts: readonly Item[] }): SyncDataDiff {
  const left = omitFromDiff(diff, keep.keys);
  if (keep.puts.length === 0) return left;
  return { ...left, items: { put: [...left.items.put, ...keep.puts], remove: left.items.remove }, changes: left.changes + keep.puts.length };
}

/** The data without the records of these keys (syncRecordKey) – a base that lacks them makes the next run send them as new. */
export function withoutRecords(data: SyncData, keys: ReadonlySet<string>): SyncData {
  if (keys.size === 0) return data;
  const out: Record<string, unknown> = { ...data };
  for (const entity of RECORD_ENTITIES) {
    const list = SYNC_LIST_OF[entity];
    out[list] = ((data[list] ?? []) as unknown[]).filter((r) => !keys.has(syncRecordKey(entity, syncRecordIdOf(entity, r))));
  }
  return out as unknown as SyncData;
}

function withSkipped(report: SyncApplyReport, more: SyncApplyReport['skipped']): SyncApplyReport {
  const known = new Set(report.skipped.map((s) => syncRecordKey(s.entity, s.id)));
  return { ...report, skipped: [...report.skipped, ...more.filter((s) => !known.has(syncRecordKey(s.entity, s.id)))] };
}

const keysOf = (list: readonly { entity: SyncEntity; id: Id }[]) => new Set(list.map((s) => syncRecordKey(s.entity, s.id)));

/** updatedAt je Dokument (SyncApplyGuard.documents). */
const documentVersions = (data: SyncData) => new Map(data.documents.map((d) => [d.id, d.updatedAt] as const));

/** Datensätze abgewiesener eigener Ops: lokal bleibt die Fassung des Geräts (der nächste Lauf versucht es erneut). */
function rejectedKeys(rejected: readonly QuarantineEntry[]): Set<string> {
  const keys = new Set<string>();
  for (const q of rejected) {
    try {
      const op = JSON.parse(q.raw) as Partial<SyncOp>;
      if (op.entity === 'settings') keys.add(SETTINGS_RECORD_KEY);
      else if (typeof op.entity === 'string' && typeof op.id === 'string') keys.add(syncRecordKey(op.entity, op.id));
    } catch {
      // keine lesbare Op — nichts zu schützen
    }
  }
  return keys;
}

/** Was ein Ergebnis am Bestand ändert (`diff`, für die Basis) und was davon angewandt wird (ohne abgewiesene eigene Ops). */
export function planApply(before: SyncData, r: Pick<SyncResult, 'data' | 'invalid' | 'rejected'>): { diff: SyncDataDiff; toApply: SyncDataDiff } {
  const diff = diffSyncData(before, r.data, r.invalid);
  return { diff, toApply: omitFromDiff(diff, rejectedKeys(r.rejected)) };
}

const sameMark = (a: DatasetMark, b: DatasetMark) =>
  a.epoch === b.epoch &&
  a.items === b.items &&
  a.columns === b.columns &&
  a.timeRanges === b.timeRanges &&
  a.settings === b.settings &&
  a.canvases === b.canvases &&
  a.canvasCards === b.canvasCards;

const shortId = (id: string) => (id.length > 8 ? id.slice(0, 8) : id);

/** „Element „Laufen““ — Name aus dem lokalen Bestand, sonst die gekürzte Id. */
function labelOf(entity: SyncEntity, id: Id, data: SyncData): string {
  switch (entity) {
    case 'item': {
      const title = data.items.find((i) => i.id === id)?.title;
      return title ? `Element „${title}“` : `Element ${shortId(id)}`;
    }
    case 'column': {
      const name = data.columns.find((c) => c.id === id)?.name;
      return name ? `Spalte „${name}“` : `Spalte ${shortId(id)}`;
    }
    case 'timeRange': {
      const name = data.timeRanges.find((t) => t.id === id)?.name;
      return name ? `Zeitbereich „${name}“` : `Zeitbereich ${shortId(id)}`;
    }
    case 'document': {
      const title = data.documents.find((d) => d.id === id)?.title;
      return title ? `Dokument „${title}“` : `Dokument ${shortId(id)}`;
    }
    case 'itemDocument':
      return 'Dokument-Verknüpfung';
    case 'canvas': {
      const title = data.canvases.find((c) => c.id === id)?.title;
      return title ? `Pinnwand „${title}“` : `Pinnwand ${shortId(id)}`;
    }
    case 'canvasCard':
      return 'Karte auf der Pinnwand';
    case 'asset':
      return 'Bild';
    // r13-u5w1 (data stage v6)
    case 'label': {
      const name = (data.labels ?? []).find((l) => l.id === id)?.name;
      return name ? `Kategorie „${name}“` : `Kategorie ${shortId(id)}`;
    }
    case 'recurrence': {
      const title = (data.recurrences ?? []).find((r) => r.id === id)?.title;
      return title ? `Wiederholung „${title}“` : `Wiederholung ${shortId(id)}`;
    }
    case 'recurrenceDay':
      return 'Tag einer Wiederholung';
    case 'canvasEdge':
      return 'Verbindung auf der Pinnwand';
    case 'settings':
      return 'Einstellungen';
  }
}

/**
 * r13-sr2 requirement 6: the texts of „Nicht übernommen“ for late lines and conflict copies (with their place, labelOf). Every
 * conflict copy the data hold stands there until a person removes it – on every device alike (conflictPlaces).
 */
export function lateLineIssueText(kind: 'refused' | 'revived', by?: string): string {
  return kind === 'refused'
    ? `Entfernen nicht übernommen – auf ${by ? `Gerät ${by.slice(0, 8)}` : 'einem anderen Gerät'} inzwischen geändert, bleibt erhalten`
    : 'Nach dem Entfernen auf einem anderen Gerät geändert – wieder da';
}

export function conflictIssueText(place: ConflictPlace, data: SyncData): string {
  const n = place.count > 1 ? ` (${place.count})` : '';
  switch (place.kind) {
    case 'note':
      return `Gleichzeitig geändert – der andere Text steht als Konfliktkopie in der Notiz${n}`;
    case 'title':
      return `Gleichzeitig umbenannt – der ältere Titel steht in der Notiz${n}`;
    case 'text':
      return `Gleichzeitig geändert – die andere Fassung steht als Konfliktkopie im Text${n}`;
    case 'copy': {
      const origin = copyDocumentOrigin(place.id);
      const title = data.documents.find((d) => d.id === origin)?.title;
      return `Konfliktkopie${title ? ` von „${title}“` : ''} – zu groß zum Anhängen, darum ein eigenes Dokument`;
    }
  }
}

function statusOf(result: SyncResult, before: SyncData, report: SyncApplyReport, deviceId: string, changes: number, at: number): SyncStatus {
  const issues: SyncIssue[] = [
    // r13-su2 (P-SU2-1, R13-SU2-B8): said in words first – the page shows the first entries only, the hint must not fall behind them
    ...(result.ownSnapshotBroken ? [{ kind: 'quarantine', where: 'Dieses Gerät', message: OWN_SNAPSHOT_BROKEN_TEXT } satisfies SyncIssue] : []),
    ...result.rejected.map((q): SyncIssue => ({ kind: 'rejected', where: 'Dieses Gerät', message: q.message })),
    ...result.invalid.map((i): SyncIssue => ({ kind: 'invalid', where: labelOf(i.entity, i.id, before), message: i.message })),
    ...report.skipped.map(
      (s): SyncIssue => ({ kind: 'kept', where: labelOf(s.entity, s.id, before), message: 'Auf einem anderen Gerät gelöscht — bleibt hier vorerst erhalten' }),
    ),
    // r13-sr2 (requirement 6): late lines and conflict copies, with their place
    ...(result.refused ?? []).map((r): SyncIssue => ({ kind: 'refused', where: labelOf(r.entity, r.id, result.data), message: lateLineIssueText('refused', r.by) })),
    ...(result.revived ?? []).map((r): SyncIssue => ({ kind: 'revived', where: labelOf(r.entity, r.id, result.data), message: lateLineIssueText('revived') })),
    ...conflictPlaces(result.data, (id) => copyDocumentOrigin(id) !== undefined).map(
      (p): SyncIssue => ({ kind: 'conflict', where: labelOf(p.entity, p.id, result.data), message: conflictIssueText(p, result.data) }),
    ),
    ...result.recovered.map((id): SyncIssue => ({ kind: 'recovered', where: labelOf('item', id, result.data), message: RECOVERED_ISSUE_TEXT })),
    ...result.quarantine.map((q): SyncIssue => ({ kind: 'quarantine', where: q.line > 0 ? `${q.source}:${q.line}` : q.source, message: q.message })),
  ];
  return {
    at,
    changes,
    appended: result.appended,
    devices: result.devices.map((d) => ({ deviceId: d.deviceId, own: d.deviceId === deviceId, seq: d.seq, lastActiveAt: hlcWall(d.hlc), gaps: d.gaps.length })),
    issues: issues.slice(0, MAX_STORED_ISSUES),
    issueCount: issues.length,
  };
}

/** Toast nach einem Abgleich; automatische Läufe melden sich nur, wenn etwas von anderen Geräten kam. */
function syncToastText(outcome: Extract<SyncOutcome, { kind: 'synced' }>, auto: boolean): string | undefined {
  // r13-s1b: newly recovered items are always worth a word („n Elemente wiederhergestellt“)
  const recovered = outcome.recovered ? `${plural(outcome.recovered, 'Element', 'Elemente')} wiederhergestellt` : undefined;
  if (auto) {
    const changed = outcome.changes > 0 ? `${plural(outcome.changes, 'Änderung', 'Änderungen')} von anderen Geräten` : undefined;
    return [changed, recovered].filter(Boolean).join(' · ') || undefined;
  }
  const parts: string[] = [];
  if (outcome.appended > 0) parts.push(`${plural(outcome.appended, 'Änderung', 'Änderungen')} hochgeladen`);
  if (outcome.changes > 0) parts.push(`${outcome.changes} übernommen`);
  if (parts.length === 0) parts.push('alles aktuell');
  if (outcome.issues > 0) parts.push(`${outcome.issues} nicht übernommen`);
  if (recovered) parts.push(recovered);
  // R14-WN2-B3: a first sync's „Zusammenführen“, as the import's toast
  if (outcome.moved) parts.push(`${outcome.moved} in anderem Zeitbereich`);
  if (outcome.leftOut) parts.push(`${outcome.leftOut} ausgelassen`);
  return `Abgeglichen · ${parts.join(' · ')}`;
}

/** Toast eines automatischen Laufs, der auf die Wahl wartet. */
function choiceToastText(choice: FirstSyncChoice): string {
  switch (choice.reason) {
    case 'unknown-folder':
      return 'Der Sync-Ordner kennt dieses Gerät nicht mehr — Wahl unter Sync & Geräte';
    case 'mass-removal':
      return 'Sync angehalten: Der Abgleich würde den Großteil löschen — Wahl unter Sync & Geräte';
    case 'first':
      return 'Sync wartet auf deine Wahl: Sync & Geräte';
  }
}

/** Toast of a run that waits for a question about the workspace (`tampered` is said on „Jetzt abgleichen“ too). */
function promptToastText(prompt: 'join' | 'foreign' | 'tampered' | 'create'): string {
  if (prompt === 'tampered') return 'Sync angehalten: Das Manifest im Sync-Ordner wurde verändert — Sync & Geräte';
  if (prompt === 'create') return 'Sync wartet auf deine Bestätigung: Der Ordner ist leer — Sync & Geräte';
  return prompt === 'join'
    ? 'Sync wartet auf den Wiederherstellungsschlüssel: Sync & Geräte'
    : 'Der Sync-Ordner gehört zu einem anderen Arbeitsbereich — Wahl unter Sync & Geräte';
}

/** Nutzertext zur Plattform-Meldung — die Konstanten in @/platform/sync tragen Plan-Verweise und Paketnamen. */
export function unavailableText(reason: string | undefined): string {
  if (reason === SYNC_UNAVAILABLE_WEB) return 'Ordner-Sync geht in Chrome, Edge oder Opera am Computer. In Safari und Firefox bleibt Export/Import.';
  if (reason === SYNC_UNAVAILABLE_NATIVE) return 'In der App gibt es den Sync-Ordner nur auf iPhone und iPad: „iCloud-Ordner“ unter Sync & Geräte.';
  if (reason === SYNC_FOLDER_MISSING) return 'Diese Version enthält den iCloud-Ordner nicht. Export und Import gehen weiter.';
  return reason ?? 'Ordner-Sync ist auf diesem Gerät nicht verfügbar';
}

/** Fehler → Meldung für Toast und Abschnitt. */
export function describeSyncError(e: unknown): string {
  if (e instanceof SyncUnavailableError) return unavailableText(e.message);
  if (e instanceof SyncKeyError || e instanceof SyncReadError) return e.message;
  // r13-s2: errors of an HTTP provider carry their German message (fileStoreMessage)
  if (e instanceof FileStoreError) return e.message;
  switch (errorName(e)) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Kein Zugriff auf den Sync-Ordner — beim nächsten Abgleich erneut erlauben';
    case 'NotFoundError':
      return 'Sync-Ordner nicht gefunden — wurde er verschoben? Ordner neu wählen';
    case 'NoModificationAllowedError':
    case 'InvalidStateError':
      return 'Der Sync-Ordner ist gerade gesperrt — später erneut abgleichen';
  }
  return `Abgleich fehlgeschlagen: ${errorMessage(e)}`;
}

/**
 * Diese Fehler entwerten den gemerkten Ordner-Zugriff; der nächste Lauf holt ihn neu (mit Rückfrage). r13-sic1 (P-SIC1-1): vom
 * iOS-Ordner die Codes `denied` und `notFound` (Ordner neu wählen); `waiting`, `timeout` und `notInICloud` behalten ihn.
 */
const dropsFolder = (e: unknown) => ['NotAllowedError', 'SecurityError', 'NotFoundError'].includes(errorName(e)) || folderDropsAccess(folderCodeOf(e));
/** r13-sic1: the message of such a code – it goes once the folder is back. */
const dropsFolderText = (text: string | undefined) => text === FOLDER_DENIED_TEXT || text === FOLDER_GONE_TEXT;

function parseStatus(raw: string | undefined): SyncStatus | undefined {
  if (!raw) return undefined;
  try {
    const s = JSON.parse(raw) as SyncStatus;
    return typeof s.at === 'number' && Array.isArray(s.devices) && Array.isArray(s.issues) ? s : undefined;
  } catch {
    return undefined;
  }
}

// --- Halt während Gesten --------------------------------------------------------------------------------------------

let holds = 0;
/** Zählt verworfene Halte-Runden: Eine Freigabe aus einer älteren Runde wirkt nicht mehr. */
let holdEpoch = 0;
let idleWaiters: (() => void)[] = [];

function wakeIdleWaiters(): void {
  for (const wake of idleWaiters.splice(0)) wake();
}

/** Alle Halte verwerfen (Zeitüberschreitung, Tests): Der Sync wartet nicht länger auf eine Freigabe, die nie kommt. */
function dropHolds(): void {
  holds = 0;
  holdEpoch++;
  wakeIdleWaiters();
}

/**
 * Während einer Geste keine Änderungen anderer Geräte anwenden (Plan §4.2: kein Board-Render mitten im Drag). Der Aufrufer
 * hält beim Drag-Start und gibt mit der zurückgegebenen Funktion beim Ende oder Abbruch frei (mehrfacher Aufruf wirkt einmal).
 * Ein Abgleich wartet dann vor dem Lesen und vor dem Anwenden; nach APPLY_HOLD_MAX_MS gilt ein Halt als hängengeblieben.
 */
export function holdSyncApply(): () => void {
  const epoch = holdEpoch;
  holds++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (epoch !== holdEpoch) return;
    holds--;
    if (holds === 0) wakeIdleWaiters();
  };
}

/** WN1 (RV-W1-3): the hold a keyboard lift takes – from the first sync that meets the lift until the lift ends. */
let liftHold: (() => void) | undefined;

/**
 * A keyboard lift holds the sync like a drag (DragContext): its preview stands only in memory, an apply in its middle ended it. Taken
 * here, when a sync is about to read or apply – not with every lift – and given back when the lift ends; a hold dropped after
 * APPLY_HOLD_MAX_MS is not taken again in the same lift (the sync then applies and ends the lift, as after a stuck drag).
 */
function holdWhileLifted(): void {
  if (liftHold || !useAppStore.getState().keyboardLift) return;
  const release = holdSyncApply();
  const off = useAppStore.subscribe((s) => {
    if (s.keyboardLift) return;
    off();
    liftHold = undefined;
    release();
  });
  liftHold = () => {
    off();
    liftHold = undefined;
    release();
  };
}

function applyIdle(): Promise<void> {
  holdWhileLifted();
  if (holds === 0) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(dropHolds, APPLY_HOLD_MAX_MS);
    idleWaiters.push(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

// --- Lokaler Bestand über den appStore ------------------------------------------------------------------------------

async function readLocalData(): Promise<SyncData> {
  const s = useAppStore.getState();
  // Datensätze aus dem Repository: vollständig, auch wenn der Speicher nur ein Datenfenster hält (Plan §5.7) — fehlte dort
  // ein Element, machte diffToOps(Basis, jetzt) einen Grabstein daraus. Die wandernden Einstellungen aus dem Speicher.
  const exported = JSON.parse(await s.exportJson()) as Partial<Record<string, unknown[]>>;
  const out: Record<string, unknown> = { settings: syncedSettingsOf(s.settings) };
  // every list of the register (r13-u5w1: also labels, series, day entries, connections)
  for (const entity of RECORD_ENTITIES) out[SYNC_LIST_OF[entity]] = exported[SYNC_LIST_OF[entity]] ?? [];
  return out as unknown as SyncData;
}

const appStoreLocal: SyncLocalPort = {
  isReady: () => useAppStore.getState().ready,
  // erst nach laufenden Schreibzugriffen: sonst fehlte eine Aktion, deren Speicherteil schon steht, im gelesenen Bestand
  read: async () => {
    await writesSettled();
    return readLocalData();
  },
  // Store-Aktion ohne Undo-Eintrag, ohne Toast, ohne neue Ops (appStore.applySyncDiff: Speicher zuerst, dann Repository).
  // Sie wendet alle Tabellen an, Dokument-Löschungen eingeschlossen; als `skipped` meldet sie nur Verknüpfungs-IDs, die sich
  // nicht zerlegen lassen. Löschungen, die danach lokal noch stehen, prüft finish trotzdem nach (unappliedRemovals) – das
  // Sicherheitsnetz gegen Wiederbelebung, falls die Aktion etwas auslässt, ohne es zu melden.
  apply: (diff, guard) => useAppStore.getState().applySyncDiff(diff, guard),
  readFlag: (key) => getRepository().readFlag(key),
  writeFlag: (key, value) => getRepository().writeFlag(key, value),
  toast: (text, action) => useAppStore.getState().showToast(text, false, action),
  mark: datasetMark,
  settled: writesSettled,
  // the records alone: the media phase after every run must not read every document text again
  assets: () => getRepository().assets.list(),
};

const platformSync: SyncPlatform = {
  isAvailable: isSyncFolderAvailable,
  unavailableReason: syncUnavailableReason,
  pick: pickSyncFolder,
  restore: restoreSyncFolder,
  forget: forgetSyncFolder,
  // r13-sic1: only in the iOS app (the web has neither switch nor marker)
  ...(syncFolderSwitch ? { folderSwitch: true, setFolderEnabled: setSyncFolderEnabled, installMarker: syncInstallMarker, backgroundGrace: syncFolderGrace } : {}),
};

/** r13-s6: the platform's byte store as the media phase sees it. */
const platformMedia: LocalAssetBytes = {
  has: (ref) => assetStore.has(ref.id, ref.variant),
  get: async (ref) => (await assetStore.get(ref.id, ref.variant))?.bytes,
  put: (ref, bytes, mime) => assetStore.put(ref.id, ref.variant, bytes, mime),
};

const DEFAULT_DEPS: SyncDeps = {
  platform: platformSync,
  local: appStoreLocal,
  clock: () => Date.now(),
  newDeviceId: newId,
  options: {},
  crypto: expoCryptoPort,
  keys: syncKeyStore,
  device: describeDevice,
  // R13-SIC1-B4 (R3-E1 „iCloud-Ordner live, sonst nichts“): the iOS app of 1.0 has no HTTP provider – none is offered, and no
  // connection an earlier installation left in the keychain is read, also with the switch off (G6; the cleanup needs the module)
  remote: syncFolderSwitch ? undefined : remoteSync,
  media: platformMedia,
  returning: oauthReturnPending,
  signIn: beginSignIn,
  route: currentRoute,
  foreground: isForeground,
  blocked: () => demoBlocksSync(demoSource.marker()),
  sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  // loaded on first use like StoreBoot does: backupService reaches this module through backupActions (no import cycle at load)
  backup: (event) => backupModule().backupBefore(event),
  // r13-sic2 (P-SIC2-3): one tab per origin syncs (Web Locks); the app has no tabs
  tabLock: tabLock(syncTabLocks(), `${APP_FILE}-sync`),
  // r13-su2 (requirement 3): no change query offline – the browser says it (navigator.onLine); the app has no such value (no NetInfo)
  online: () => (globalThis as { navigator?: { onLine?: boolean } }).navigator?.onLine !== false,
};

function backupModule(): typeof BackupServiceModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('./backupService') as typeof BackupServiceModule;
}

/** r13-s3a (A7): „Trennen“ waits at most this long for the provider's revocation. */
export const REVOKE_TIMEOUT_MS = 5000;
/** r13-s3a (A10): the change query asks this often in the foreground. */
export const REMOTE_POLL_MS = 60_000;

/** Settles with `undefined` after `ms` at the latest (a best-effort call never holds anything up). */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise((resolve) => {
    const h = setTimeout(() => resolve(undefined), ms);
    p.then(
      (v) => {
        clearTimeout(h);
        resolve(v);
      },
      () => {
        clearTimeout(h);
        resolve(undefined);
      },
    );
  });
}

/** A transport with a change query (httpTransport). */
const isPollable = (t: SyncTransport | undefined): t is SyncTransport & Pick<HttpSyncTransport, 'pollChanges' | 'canPoll'> =>
  typeof (t as Partial<HttpSyncTransport> | undefined)?.pollChanges === 'function';

let deps: SyncDeps = DEFAULT_DEPS;
/** The folder with access in this session (handle and transport, not serializable); over HTTP the provider's transport. */
let folder: SyncFolder | undefined;
/** r13-s2: the HTTP connection of this session and its store (deleting the cloud data goes straight to the store). */
let remote: { spec: ConnectionSpec; store: OpenedStore } | undefined;
/** r14-ko (KE5): the watch of the latest folder pick. */
let pickWatch: FolderSilence | undefined;
let inflight: Promise<SyncOutcome> | undefined;
let loading: Promise<void> | undefined;
/** r13-s3a (A4): the route /oauth is processing a return – runs wait (connect is the one that comes). */
let returnHolds = 0;
let lastFinishedAt = Number.NEGATIVE_INFINITY;
/** R13-SU2-B1: when the run that finished last started – it belongs to a series of changes if it started after the series began. */
let lastRunStartedAt = Number.NEGATIVE_INFINITY;
const lastRun = (): LastRun => ({ startedAt: lastRunStartedAt, finishedAt: lastFinishedAt });
/** r13-su2 (requirement 2): times of local changes no run has sent yet (watchLocalChanges notes them; bursts within 1 s count once). */
let pendingChanges: number[] = [];
/** R13-SU2-B6: records that differed from the sync base after the last run that could not send (also from before this session). */
let unsentFromBase = 0;
/** R13-SU2-B6: the newest count asked for after a run (afterRun); an older answer is dropped. */
let unsentAsk = 0;
/** r13-su2 (P-SU2-3): retries after runs that waited for the store so far (WAIT_RETRY_MS); 0 after a run that went through. */
let waitAttempt = 0;
/** r13-su2 (requirement 3): failed automatic runs of a store over HTTP in a row (retryDelay); 0 after a good run. */
let backoffAttempt = 0;
/** r13-su2: no change query of a store over HTTP before this time (the back-off); 0 = none. */
let backoffUntil = 0;
/** r13-su2: the Retry-After of the last failure (FileStoreError). */
let lastRetryAfterMs: number | undefined;
/** r13-su2: the timer of the next retry (waiting or back-off). */
let retryHandle: unknown;

/** r13-su2 (AZ-5): the app is in the foreground (tab visible) – absent or failing (tests without React Native) = yes. */
function inForeground(): boolean {
  try {
    return deps.foreground?.() ?? true;
  } catch {
    return true;
  }
}

/** r13-su2: the timer of the retries (deps.timer, else setTimeout). */
const retryTimer = (): ChangeTimer => deps.timer ?? GLOBAL_TIMER;

function clearRetry(): void {
  if (retryHandle !== undefined) retryTimer().clear(retryHandle);
  retryHandle = undefined;
}

function scheduleRetry(ms: number): void {
  clearRetry();
  retryHandle = retryTimer().set(() => {
    retryHandle = undefined;
    void useSyncStore.getState().syncNow({ auto: true, immediate: true });
  }, ms);
}

/** Kinds of failure after which a store over HTTP is asked again with a growing back-off (offline, busy, rate limit). */
const BACKOFF_KINDS: ReadonlySet<FileStoreErrorKind> = new Set(['offline', 'server', 'rate-limit']);

/**
 * r13-su2: after every run of syncNow – local changes it read are sent (else they stay and the state names them, requirement 2);
 * a run that waited for the store tries again after WAIT_RETRY_MS (P-SU2-3), a store over HTTP that failed on the way after
 * retryDelay (requirement 3, no change query until then). A skip because of the background or the throttle changes nothing.
 * R13-SU2-B6: the number of unsent changes also counts what waits from before this session (records that differ from the sync
 * base) – after a restart offline the state still says how many. That count is read after the run (it never delays the run or
 * its retries); a later run's answer replaces it.
 */
function afterRun(outcome: SyncOutcome, startedAt: number): void {
  const set = useSyncStore.setState;
  const get = useSyncStore.getState;
  if (outcome.kind === 'skipped' && (outcome.reason === 'background' || outcome.reason === 'recent')) return;
  const ask = ++unsentAsk;
  if (outcome.kind === 'synced' && !outcome.readOnly) {
    pendingChanges = pendingChanges.filter((t) => t > startedAt);
    unsentFromBase = 0;
    if (get().unsent) set({ unsent: 0 });
  } else if (outcome.kind === 'failed' || (outcome.kind === 'skipped' && (outcome.reason === 'waiting' || outcome.reason === 'other-tab'))) {
    // nothing was sent: the number shown never drops here (only the count read below sets it exactly)
    const unsent = Math.max(pendingChanges.length, unsentFromBase, get().unsent);
    if (unsent !== get().unsent) set({ unsent });
    void unsentRecords().then((n) => {
      if (ask !== unsentAsk || n === undefined) return;
      unsentFromBase = n;
      const exact = Math.max(pendingChanges.length, n);
      if (exact !== get().unsent) set({ unsent: exact });
    });
  }
  const waited = (outcome.kind === 'skipped' && outcome.reason === 'waiting') || (outcome.kind === 'failed' && get().problem === 'waiting');
  if (waited) {
    if (waitAttempt < WAIT_RETRY_MS.length) scheduleRetry(WAIT_RETRY_MS[waitAttempt++]);
    return;
  }
  waitAttempt = 0;
  const problem = get().problem;
  if (outcome.kind === 'failed' && remote && problem && BACKOFF_KINDS.has(problem)) {
    const ms = retryDelay(backoffAttempt++, lastRetryAfterMs);
    backoffUntil = deps.clock() + ms;
    scheduleRetry(ms);
    return;
  }
  if (outcome.kind !== 'failed') {
    backoffAttempt = 0;
    backoffUntil = 0;
  }
}

/** r13-su2 (requirement 2): a local change – remembered until a run sent it (a burst within 1 s counts as one). */
function noteLocalChange(at: number): void {
  const last = pendingChanges[pendingChanges.length - 1];
  if (last !== undefined && at - last < 1000) return;
  pendingChanges.push(at);
  // shown already (a run could not send): one more – the next run that cannot send counts again (afterRun)
  const unsent = useSyncStore.getState().unsent;
  if (unsent) useSyncStore.setState({ unsent: unsent + 1 });
}

/**
 * r13-su2 (requirement 2, R13-SU2-B6): how many records of this device differ from the sync base – changes no run has sent, also
 * from before this session; `undefined` without a base (the first sync is still to come) or when it cannot be read.
 */
async function unsentRecords(): Promise<number | undefined> {
  try {
    const stored = parseSyncBase(await deps.local.readFlag(SYNC_FLAGS.base));
    if (!stored) return undefined;
    const data = await deps.local.read();
    return new Set(diffToOps(stored.data, data, packHlc(zeroHlc('leave')), 'leave').map((op) => `${op.entity}:${op.id}`)).size;
  } catch {
    return undefined;
  }
}

/**
 * r13-su2 (requirement 2): do changes of this device wait for a run? Noted changes, else the data set against the sync base (a
 * missing base: the first sync is still to come).
 */
async function changesWait(): Promise<boolean> {
  if (pendingChanges.length) return true;
  const n = await unsentRecords();
  return n === undefined || n > 0;
}
/** r13-s2: the sync applies changes of other devices right now – not a local change that needs a run (useSyncAutoRun). */
let applying = 0;
/** Eigene Uhr nach dem letzten Abgleich dieser Sitzung — trägt über geleerte Flags („Alles löschen“, Import) hinweg. */
let sessionClock: Hlc | undefined;
/** Bestands-Epoche, für die die offene Wahl gezählt wurde: Nach einem Neuaufbau gilt sie nicht mehr (neu fragen). */
let choiceEpoch: number | undefined;
/** r13-sic1 requirement 4: this session checked the installation's marker (and cleaned up if it was missing). */
let installChecked: Promise<void> | undefined;
/**
 * Schlüssel dieser Sitzung je Arbeitsbereich – Rückfall, wenn die Schlüsselablage nichts behält (etwa ohne IndexedDB): Der
 * Lauf nach dem Anlegen oder Beitreten findet den Schlüssel trotzdem. Nur im Speicher.
 */
const sessionKeys = new Map<string, WorkspaceKey>();

/** Bestand seit `epoch` neu aufgebaut (Alles löschen, Import, Testdaten)? Ohne Epoche (Port ohne mark) nie. */
const rebuiltSince = (epoch: number | undefined): boolean => epoch !== undefined && deps.local.mark?.().epoch !== epoch;

/** A target over HTTP: the provider's store under the sync transport (cache by version tag, own writes, few requests). */
function remoteTarget(spec: ConnectionSpec, store: OpenedStore): SyncFolder {
  return { name: connectionLabel(describeConnection(spec)), transport: httpTransport(store) };
}

/** What the page shows of a folder target. */
const folderInfo = (name: string): ConnectionInfo => ({ provider: 'folder', providerLabel: 'Ordner', account: '', location: name });

/**
 * The state of the sync in one word (r13-s2 requirements 5 and 6): the head of „Sync & Geräte“ and the cloud at the account
 * menu. off = no target; action = the person must do something (a question, a choice, the key, a renewed login, a newer app
 * elsewhere, no access to the folder); offline = not reachable right now (no network, busy, rate limit) – clears up by itself.
 */
export type SyncIndicator = 'off' | 'current' | 'syncing' | 'offline' | 'action' | 'pending';

const TRANSIENT: ReadonlySet<FileStoreErrorKind> = new Set(['offline', 'server', 'rate-limit', 'conflict']);

type IndicatorInput = Pick<SyncStoreState, 'folderName' | 'connected' | 'running' | 'prompt' | 'choice' | 'problem' | 'readOnly' | 'error'> & {
  waiting?: SyncWaiting;
  cloud?: SyncCloudState;
  /** r13-su2: local changes the last run could not send. */
  unsent?: number;
};

export function syncIndicator(s: IndicatorInput): SyncIndicator {
  if (!s.folderName) return 'off';
  if (s.running) return 'syncing';
  if (s.prompt || s.choice || s.readOnly || !s.connected || s.waiting?.long) return 'action';
  // r13-su1 (V-4): waiting for the store (also a file not fully on the device yet) is still underway, not a failure
  if (s.waiting || s.problem === 'waiting') return 'syncing';
  if (s.problem && TRANSIENT.has(s.problem)) return 'offline';
  if (s.problem || s.error) return 'action';
  // r13-sic2 (architecture „Verzögerung“): never „aktuell“ while iCloud still uploads or gives no upload values; a full iCloud
  // or iCloud Drive off needs the person (R13-SIC2-B5: the summary names an upload error only once P1 verified the values)
  const summary = s.cloud?.summary;
  if (summary?.uploadError === 'quota' || summary?.uploadError === 'unavailable') return 'action';
  // R13-SIC2-B2 (P-SIC2-2: „Aktuell“ = every device read up to its `seq`, no gap): a gap, or a device the runs went on without,
  // is never „aktuell“ – „Unvollständig: Gerät <Name> (n Dateien)“
  if (cloudGap(s.cloud)) return 'pending';
  if (summary && (summary.uploading > 0 || summary.uploadUnknown > 0 || summary.uploadError)) return 'pending';
  // r13-su2 (requirement 2): changes the last run could not send are never „aktuell“
  if (s.unsent) return 'pending';
  return 'current';
}

/** R13-SIC2-B2: the first device with a gap (read but behind its `seq`) or gone on without (`free`) – never „aktuell“ then. */
function cloudGap(cloud: SyncCloudState | undefined): (DeviceWait & { name: string }) | undefined {
  return cloud?.waits.find((w) => w.kind === 'incomplete' || w.free);
}

export const SYNC_INDICATOR_LABEL: Record<SyncIndicator, string> = {
  off: 'Nicht verbunden',
  current: 'Aktuell',
  syncing: 'Gleicht ab …',
  offline: 'Offline',
  action: 'Aktion nötig',
  pending: UPLOAD_UNKNOWN_LABEL,
};

/**
 * r13-sic2 (requirement 2): the state in words – the one word of the indicator, refined for a store kept in step by iCloud:
 * „Wartet auf iCloud (n Dateien)“, „iCloud lädt noch hoch (n)“, „Upload-Stand unbekannt“; elsewhere as before.
 */
export function syncStateLabel(s: IndicatorInput): string {
  const indicator = syncIndicator(s);
  const devices = s.waiting?.devices;
  if (indicator === 'syncing' && !s.running && devices?.length) {
    return waitingLabel(s.cloud?.place ?? 'den Cloud-Dienst', devices.reduce((n, d) => n + d.files, 0));
  }
  const gap = indicator === 'pending' ? cloudGap(s.cloud) : undefined;
  if (gap) return incompleteText(gap.name, gap.files);
  // r13-su2 (requirement 2): „n Änderungen noch nicht hochgeladen“ – offline with the word first
  if (s.unsent && !s.running && (indicator === 'pending' || indicator === 'offline')) {
    return indicator === 'offline' ? `${SYNC_INDICATOR_LABEL.offline} · ${unsentLabel(s.unsent)}` : unsentLabel(s.unsent);
  }
  const summary = s.cloud?.summary;
  if (indicator === 'pending' && summary && summary.uploading > 0) return uploadingLabel(summary.uploading);
  return SYNC_INDICATOR_LABEL[indicator];
}

// --- Store ----------------------------------------------------------------------------------------------------------

interface SyncStoreState {
  /**
   * Sync is possible on this platform: a location over HTTP (r13-s2) or a folder (web: File System Access API) – in the iOS app
   * always (R13-SIC1-B4: the switch „iCloud-Ordner“ leads to the folder, also while it is off).
   */
  available: boolean;
  /** r13-s2: the folder target is possible here (File System Access API, Chromium at the desktop). */
  folderAvailable: boolean;
  /** r13-s2: the connected target (provider, account, place) – also the folder. */
  target?: ConnectionInfo;
  /** r13-s2: kind of the last failure of the provider (offline, auth …); undefined after a good run. */
  problem?: FileStoreErrorKind;
  /** r13-s2: the device files of the workspace (devices/) from the last run, for the device list. */
  devices?: DeviceFile[];
  /** r13-st1 (P-ST1-1): devices whose file in devices/ did not open in the last run – the sync report names them. */
  unreadableDevices?: string[];
  /** Nutzertext, warum nicht (unavailableText). */
  unavailableReason?: string;
  loaded: boolean;
  /** Gemerkter Ordnername (auch ohne Zugriff in dieser Sitzung). */
  folderName?: string;
  /** Zugriff auf den Ordner besteht in dieser Sitzung. */
  connected: boolean;
  running: boolean;
  /** Wartet auf „hochladen“ oder „übernehmen“ (erster Abgleich, Ordner kennt das Gerät nicht mehr, Großteil gelöscht). */
  choice?: FirstSyncChoice;
  status?: SyncStatus;
  error?: string;
  deviceId?: string;
  /** Rückfrage zum Arbeitsbereich (Schlüssel zeigen, beitreten, anderer Arbeitsbereich). */
  prompt?: WorkspacePrompt;
  /** Schema-Tor: Ein anderes Gerät nutzt eine neuere Version – hier wird nur gelesen (NEWER_VERSION_TEXT). */
  readOnly: boolean;
  /** Der gebundene Arbeitsbereich ist verschlüsselt (nach dem ersten Lauf bekannt). */
  encrypted?: boolean;
  /** r13-ad1 (AD-E10): the demo version – sync stays off, the page says so, connecting and joining are disabled. */
  blocked: boolean;
  /** r13-su1 (V-4): the sync waits for the store (WAITING_TEXT); undefined once a run got through. */
  waiting?: SyncWaiting;
  /** r13-sic1: the page shows the switch „iCloud-Ordner (Vorschau)“ (iOS). */
  folderSwitch: boolean;
  /** r13-sic1: the switch is on (flag sync.icloudFolder; default off). */
  folderEnabled: boolean;
  /** r13-sic1: a note on the connected folder – „Dieser Ordner liegt nur auf diesem Gerät.“ (FOLDER_LOCAL_TEXT). */
  folderNotice?: string;
  /** r14-ko (KE5): the folder just picked has not answered for FOLDER_SILENT_MS (web; folderSilentText). */
  folderSilent: boolean;
  /** R13-SIC1-B4: providers over HTTP (GitHub, WebDAV, OneDrive …) can be connected here – not in the iOS app of 1.0 (R3-E1). */
  remoteAvailable: boolean;
  /** R13-SIC1-B7: the switch is on, but this build has no folder module (fallback b of R3-E4) – the text under the switch. */
  folderUnavailable?: string;
  /** r13-sic2 (P-SIC2-3): another tab of this origin syncs (OTHER_TAB_TEXT) – this one neither reads nor writes the target. */
  otherTab: boolean;
  /** r13-sic2: the states of a store kept in step by a cloud client after the last run (page, report); undefined elsewhere. */
  cloud?: SyncCloudState;
  /** r13-sic2 (requirement 5): the bound workspace (the page shows it shortened). */
  workspaceId?: string;
  /**
   * r13-su2 (requirement 2): local changes the last run could not send (offline, waiting, failed) – „n Änderungen noch nicht
   * hochgeladen“; 0 after a run that sent them. Changes on their way (the run 5 s after a change) do not count: calm.
   */
  unsent: number;
  /**
   * r14-pw (E28 (3)): the last run got through and every device active in the last 90 days reads wide cards (cardWidth.ts
   * devicesReadWide) – in memory only, never stored; false at the start, after a failed run and when the target changes. Whether
   * this device writes cards up to 4000 now: selectCardsWide (without a target at once).
   */
  cardsWide: boolean;

  /** r13-sic2 (P-SIC2-2): „Ohne Gerät <Name> weiter“ – that device no longer holds the runs until a file of it changes; then a run. */
  skipWaitingDevice(deviceId: string): Promise<SyncOutcome>;
  /**
   * r13-sic1 (R3-E4): the switch „iCloud-Ordner (Vorschau)“ – kept in the flags, handed to the platform, then the availability is
   * evaluated again (P-SIC1-1). On: the first start's cleanup (requirement 4) and the remembered folder; off: the folder target
   * ends in this session and the module is not asked any more (G3) – binding and base stay for the next „An“.
   */
  setFolderEnabled(on: boolean): Promise<void>;
  /** r13-sic1 (P-SIC1-1): back in the foreground – the folder's availability evaluated again, the remembered folder restored. */
  refresh(): Promise<void>;
  /** r13-su1 (V-4): the question „Der Ordner ist leer – neuen Arbeitsbereich anlegen?“ answered with yes – checks again, then creates. */
  confirmCreate(): Promise<SyncOutcome>;
  /** r13-su1 (V-4): „Weiter warten“ – the waiting starts again (the choice comes after WAIT_CHOICE_MS once more). */
  keepWaiting(): void;
  /**
   * r13-su1 (V-4): „Trotzdem hochladen“ after long waiting – this device's data set goes up although another device's is missing.
   * R13-SU1-B3: only while the folder's data are still empty; have they arrived meanwhile, the normal first sync runs (take them
   * on a fresh device, else the choice) – nothing of the other device is deleted.
   */
  uploadAnyway(): Promise<SyncOutcome>;
  /** Flags lesen und den gemerkten Ordner ohne Rückfrage wiederherstellen; idempotent. */
  load(): Promise<void>;
  /** Ordner wählen (nur aus einer Nutzergeste), Basis verwerfen (außer beim selben Ordner), danach sofort abgleichen. */
  pickFolder(): Promise<SyncOutcome>;
  /**
   * Single-flight: Ein laufender Abgleich wird zurückgegeben. `auto` = Start/Vordergrund (leise, gedrosselt). r13-sic1: `leaving`
   * = the last run when the app leaves the foreground (syncOnLeave) – quiet like `auto`, but not held back by the throttle.
   * r13-su2: `immediate` = an automatic run that does not wait for the throttle (the return into the foreground, a change the
   * change query found, a change run whose time watchLocalChanges set, a retry); `leaving` writes lines only, never the own
   * snapshot. An automatic run in the background is skipped (AZ-5: no access after the run when leaving until the return).
   */
  syncNow(options?: { auto?: boolean; leaving?: boolean; quiet?: boolean; immediate?: boolean }): Promise<SyncOutcome>;
  /**
   * The way of the first-sync choice. r13-sr1 requirement 6: before „übernehmen“ and „Zusammenführen“ an event backup of this
   * device's data set (with its reason) – failed, nothing changes and the outcome says why (`backup-failed`); `withoutBackup`: the
   * person chose to go on without. Neither starts while the run waits for the store (P-SR1-3). A failed way keeps the choice.
   */
  resolveChoice(mode: FirstSyncMode, options?: { withoutBackup?: boolean }): Promise<SyncOutcome>;
  /**
   * r13-sr1 (R13-S-REST b): an import while the choice waits stays on this device – the choice then follows the new data set (its
   * counts and preselection). Returns the choice (or `no-choice`).
   */
  refreshChoice(): Promise<SyncOutcome>;
  cancelChoice(): void;
  /** Ordner-Zugriff, Basis und Bindung an den Arbeitsbereich vergessen; der Bestand bleibt. */
  forgetFolder(): Promise<void>;
  /** Beitreten: Wiederherstellungsschlüssel prüfen, Schlüssel ablegen, dann abgleichen (erste Wahl wie gewohnt). */
  submitRecoveryKey(input: string): Promise<SyncOutcome>;
  /** Anderer Arbeitsbereich im Ziel: Bindung lösen und mit diesem Ziel neu verbinden (beitreten). */
  reconnectWorkspace(): Promise<SyncOutcome>;
  /**
   * r13-s2: connect a provider over HTTP – check login and place (verify), keep the connection in the key store, then sync.
   * The same place with new credentials („Verbindung erneuern“) keeps the base; another place starts like a new folder.
   * A failed check changes nothing and comes back as 'failed' with the message for the form.
   */
  connect(spec: ConnectionSpec, options?: ConnectOptions): Promise<SyncOutcome>;
  /**
   * r13-s2: „Trennen“ – forget the connection (credentials, folder access), base and binding; the data in the cloud stay, the
   * workspace key too (connecting the same place again binds without the recovery key). With `deleteCloud` first the files of
   * the workspace in the target are deleted (manifest first) and the workspace key and recovery key go too; if that fails,
   * the device stays connected.
   */
  disconnect(options?: { deleteCloud?: boolean }): Promise<SyncOutcome>;
  /** r13-s2 („Gerät hinzufügen“): the recovery key of the bound workspace from the key store (or the one just shown). */
  recoveryCode(): Promise<string | undefined>;
  /** r13-s2 („Verbindung erneuern“): the form input of the connection without its secret. */
  renewalInput(): ConnectionInput | undefined;
  /** r13-s3a (A4): before the page goes to a provider's sign-in – pending writes and a run in flight finish first. */
  prepareToLeave(): Promise<void>;
  /**
   * r13-s3a (A5): „Verbindung erneuern“ of an OAuth provider – checked once like connect; the same account keeps base and
   * binding and takes only the new tokens (and sign-in time), then a run; another account is like connect.
   */
  renew(spec: ConnectionSpec, options?: ConnectOptions): Promise<SyncOutcome>;
  /**
   * r13-s3a: a provider's sign-in. Web: the page leaves (`signing-in`), the route /oauth connects resp. renews; app: the
   * connection comes back and is connected resp. renewed here. Cancelled → 'failed' with „Anmeldung abgebrochen.“.
   */
  signIn(provider: OAuthProviderId, options?: { purpose?: SignInPurpose; returnTo?: string; prompt?: 'none'; loginHint?: string }): Promise<SyncOutcome>;
  /** r13-s3a (A7): renews the connected OAuth provider's sign-in (Microsoft in the browser first without input). */
  renewSignIn(returnTo?: string): Promise<SyncOutcome>;
  /** Rückfrage schließen („Ich habe ihn sicher aufbewahrt“, Abbrechen). */
  dismissPrompt(): void;
  /**
   * After „Importieren – Ersetzen“ with a sync target connected (r13-s1b requirement 4, R13-S5-B1; after the question „löscht
   * auf allen verbundenen Geräten“): a run with the choice „Diesen Stand hochladen“ – the imported data set replaces the target's.
   */
  uploadReplacement(): Promise<SyncOutcome>;
}

/** r13-s3a: the route /oauth goes back as soon as the connection is checked and kept (the first run follows on the page). */
export interface ConnectOptions {
  onConnected?: () => void;
}

type SyncFields = Pick<
  SyncStoreState,
  | 'available'
  | 'folderAvailable'
  | 'target'
  | 'problem'
  | 'devices'
  | 'unreadableDevices'
  | 'unavailableReason'
  | 'loaded'
  | 'folderName'
  | 'connected'
  | 'running'
  | 'choice'
  | 'status'
  | 'error'
  | 'deviceId'
  | 'prompt'
  | 'readOnly'
  | 'encrypted'
  | 'blocked'
  | 'waiting'
  | 'folderSwitch'
  | 'folderEnabled'
  | 'folderNotice'
  | 'folderSilent'
  | 'remoteAvailable'
  | 'folderUnavailable'
  | 'otherTab'
  | 'cloud'
  | 'workspaceId'
  | 'unsent'
  | 'cardsWide'
>;

const INITIAL: SyncFields = {
  available: false,
  folderAvailable: false,
  target: undefined,
  problem: undefined,
  devices: undefined,
  unreadableDevices: undefined,
  unavailableReason: undefined,
  loaded: false,
  folderName: undefined,
  connected: false,
  running: false,
  choice: undefined,
  status: undefined,
  error: undefined,
  deviceId: undefined,
  prompt: undefined,
  readOnly: false,
  encrypted: undefined,
  blocked: false,
  waiting: undefined,
  folderSwitch: false,
  folderEnabled: false,
  folderNotice: undefined,
  folderSilent: false,
  remoteAvailable: false,
  folderUnavailable: undefined,
  otherTab: false,
  cloud: undefined,
  workspaceId: undefined,
  unsent: 0,
  cardsWide: false,
};

/** r13-ad1 (AD-E10): what every action of the demo version returns – nothing happened. */
const BLOCKED: SyncOutcome = { kind: 'skipped', reason: 'blocked' };

export const useSyncStore = create<SyncStoreState>((set, get) => {
  /**
   * Geräte-ID einmal erzeugen und in den Flags ablegen. „Alles löschen“, Import und Seed leeren die Flags (repo.reset),
   * appStore schreibt sync.deviceId und sync.hlc danach zurück (keepDeviceSyncFlags) — ID und Uhr überstehen so auch einen
   * Neustart. Fehlt das Flag trotzdem (ältere Datenbank), führt der Speicher die ID dieser Sitzung weiter.
   */
  const ensureDeviceId = async (): Promise<string> => {
    const stored = await deps.local.readFlag(SYNC_FLAGS.deviceId);
    if (isDeviceId(stored)) {
      if (get().deviceId !== stored) set({ deviceId: stored });
      return stored;
    }
    const id = get().deviceId ?? normalizeDeviceId(deps.newDeviceId());
    await deps.local.writeFlag(SYNC_FLAGS.deviceId, id);
    set({ deviceId: id });
    return id;
  };

  /**
   * r13-sic1 requirement 4 (G6): before the folder module serves the sync, once per session – and only with the folder available
   * (the switch on), so the module is never asked with the switch off (G3). Is this installation's marker missing (the app new,
   * reinstalled or restored from a backup – the marker lies outside the backup), every sync entry of an earlier installation goes
   * – in the key store the connection, data and recovery keys (natively all it registered, keyRegistry.ts), the bookmark, binding,
   * base, place and state – and a new device id is made; only then the marker is set. A failure leaves the marker missing: the
   * caller fails, nothing old is used, the next start cleans up again. Decided (SIC1): the marker alone decides – the database is
   * no sign of an installation (a backup brings it back with an old device id; „Alles löschen“ empties it on purpose, keeping
   * the id).
   */
  const prepareInstallation = (): Promise<void> => {
    const { platform } = deps;
    const marker = platform.installMarker;
    if (!marker || !platform.isAvailable()) return Promise.resolve();
    installChecked ??= (async () => {
      const { local, keys } = deps;
      // R13-RB1-B2: before the marker – 1.0 installed over the probe app keeps it, and what that left under the old prefix goes anyway
      if (keys.discardLegacy) await keys.discardLegacy();
      if (await marker(false)) return;
      const workspaceId = (await local.readFlag(SYNC_FLAGS.workspaceId)) || undefined;
      const known = workspaceId ? [workspaceId] : [];
      if (keys.discardEarlier) await keys.discardEarlier(known);
      else {
        await keys.removeSecret(SECRET_CONNECTION);
        for (const id of known) {
          await keys.remove(id);
          await keys.removeSecret(recoverySecretName(id));
        }
      }
      await platform.forget();
      folder = undefined;
      remote = undefined;
      sessionKeys.clear();
      sessionClock = undefined;
      await clearBinding();
      for (const flag of [SYNC_FLAGS.folderName, SYNC_FLAGS.status, SYNC_FLAGS.hlc]) await local.writeFlag(flag, '');
      const id = normalizeDeviceId(deps.newDeviceId());
      await local.writeFlag(SYNC_FLAGS.deviceId, id);
      set({ deviceId: id, folderName: undefined, status: undefined, target: undefined, connected: false, devices: undefined, folderNotice: undefined, prompt: undefined, choice: undefined });
      await marker(true);
    })().catch((e: unknown) => {
      installChecked = undefined;
      throw e;
    });
    return installChecked;
  };

  /** Eigene Uhr aus dem Flag; fehlt es (geleerte Flags), die zuletzt in dieser Sitzung gemerkte — sie läuft nie zurück. */
  const ownClock = async (deviceId: string): Promise<Hlc> => {
    const stored = unpackHlc(await deps.local.readFlag(SYNC_FLAGS.hlc));
    const candidates = [stored, sessionClock].filter((h): h is Hlc => h !== undefined && h.node === deviceId);
    return candidates.sort((a, b) => compareHlc(packHlc(b), packHlc(a)))[0] ?? zeroHlc(deviceId);
  };

  /** r13-sr2 (P-SR2-5): the knowledge of the last finished run – it goes into the own device file (DeviceFile.known). */
  let lastKnown: Record<string, number> | undefined;
  /** r13-sic2 (V-6): the highest own line after the last finished run – the device file's `seq`. */
  let lastOwnSeq: number | undefined;
  /**
   * r13-sic2 (V-6): set by run() before the runs of a workspace – writes the own device file before the first line when it is
   * missing or names an older schema (with the `seq` of before); called right before the deferred writes go out.
   */
  let announce: ((seqBefore: number) => Promise<void>) | undefined;

  /** r13-sic2 (P-SIC2-2): the kept WaitMemory (an unreadable flag counts as none). */
  const readWaitMemory = async (): Promise<WaitMemory> => {
    try {
      const raw = await deps.local.readFlag(SYNC_FLAGS.waitMemory);
      const v = raw ? (JSON.parse(raw) as unknown) : undefined;
      if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
      const out: WaitMemory = {};
      for (const [id, e] of Object.entries(v as Record<string, { fp?: unknown; since?: unknown; skip?: unknown }>)) {
        if (isDeviceId(id) && typeof e?.fp === 'string' && typeof e.since === 'number') out[id] = { fp: e.fp, since: e.since, ...(e.skip === true ? { skip: true } : {}) };
      }
      return out;
    } catch {
      return {};
    }
  };

  /** Devices that no longer hold the runs: 24 hours without a new version of their files, or „ohne Gerät … weiter“. */
  const freeDevices = (memory: WaitMemory, now: number): string[] =>
    Object.entries(memory)
      .filter(([, e]) => e.skip || now - e.since >= WAIT_FREE_MS)
      .map(([id]) => id);

  /** After a run: the waits' versions kept – a new version starts the 24 hours again and ends „ohne Gerät … weiter“. */
  const keepWaitMemory = async (waits: readonly DeviceWait[], now: number): Promise<void> => {
    const before = await readWaitMemory();
    const next: WaitMemory = {};
    for (const w of waits) {
      if (w.kind !== 'waiting') continue;
      const kept = before[w.deviceId];
      next[w.deviceId] = kept && kept.fp === w.fingerprint ? kept : { fp: w.fingerprint, since: now };
    }
    const text = Object.keys(next).length ? JSON.stringify(next) : '';
    if (text !== ((await deps.local.readFlag(SYNC_FLAGS.waitMemory)) ?? '')) await deps.local.writeFlag(SYNC_FLAGS.waitMemory, text);
  };

  /** The options of runSync for `target`: with a delayed store the run waits for other devices' files (P-SIC2-2). */
  const waitOptions = async (target: SyncFolder, options: SyncOptions): Promise<SyncOptions> => {
    if (!target.transport.delayedListing) return options;
    return { ...options, waitFor: { free: freeDevices(await readWaitMemory(), deps.clock()) } };
  };

  /** The name of another device for the texts: from devices/, else its short id. */
  const deviceName = (id: string): string => get().devices?.find((d) => d.deviceId === id)?.name || id.slice(0, 8);

  /** r13-sic2: what the page shows of the store after a run (iCloud states of the newest listings, waits and gaps). */
  const keepCloudState = async (target: SyncFolder, r: Pick<SyncResult, 'waits'> | undefined): Promise<void> => {
    const t = target.transport;
    if (!t.delayedListing) {
      if (get().cloud) set({ cloud: undefined });
      return;
    }
    // listed again after the run's writes (their upload state) and the root too (copies of the manifest), where the store gives states
    if (t.inventory) for (const dir of ['', LOG_DIR, SNAPSHOT_DIR, DEVICES_DIR]) await t.listFiles(dir).catch(() => []);
    // R13-SIC2-B4: also the folder in the browser – its waiting files and copies (it gives no upload values)
    const summary = t.inventory ? summarizeStore(t.inventory()) : undefined;
    const place = folderSwitchOn() ? 'iCloud' : 'den Cloud-Dienst';
    set({ cloud: { place, ...(summary ? { summary } : {}), waits: (r?.waits ?? get().cloud?.waits ?? []).map((w) => ({ ...w, name: deviceName(w.deviceId) })) } });
  };

  const folderSwitchOn = () => deps.platform.folderSwitch === true;

  /** r13-sic2 (P-SIC2-2): the run waits for other devices' files – nothing applied, nothing written; the choice after WAIT_CHOICE_MS. */
  const waitForDevices = async (target: SyncFolder, r: SyncResult): Promise<SyncOutcome> => {
    const now = deps.clock();
    await keepWaitMemory(r.waits, now);
    await keepCloudState(target, r);
    const since = get().waiting?.since ?? now;
    const devices = (r.waiting ?? []).map((w) => ({ deviceId: w.deviceId, name: deviceName(w.deviceId), files: w.files }));
    set({ waiting: { since, long: now - since >= WAIT_CHOICE_MS, canUpload: false, devices } });
    return { kind: 'skipped', reason: 'waiting' };
  };

  /**
   * r13-sic2 (P-SIC2-1): two installations with one device id – the run met lines of this id that this installation never wrote,
   * and a copy of its log with other content under the same number. The run went through (the copies are united, written under the
   * old id); from now on this installation writes under a new id: the base stays (ownSeq 0, held), the clock keeps its time.
   */
  const renewSharedDeviceId = async (oldId: string, oldSeq: number): Promise<void> => {
    const { local } = deps;
    const id = normalizeDeviceId(deps.newDeviceId());
    const clockNow = await ownClock(oldId);
    const baseRaw = await local.readFlag(SYNC_FLAGS.base);
    const stored = parseSyncBase(baseRaw);
    await local.writeFlag(SYNC_FLAGS.deviceId, id);
    await local.writeFlag(SYNC_FLAGS.hlc, packHlc({ ...clockNow, node: id }));
    sessionClock = { ...clockNow, node: id };
    // the old id's lines up to here were read (V-3) – the rules must not take this device's own earlier changes for unseen ones
    const k = stored?.knowledge;
    const knowledge = k ? { ...k, known: { ...k.known, [oldId]: oldSeq }, lines: { ...(k.lines ?? k.known), [oldId]: oldSeq } } : undefined;
    if (stored) await local.writeFlag(SYNC_FLAGS.base, encodeSyncBase({ ...stored, ownSeq: 0, held: true, ...(knowledge ? { knowledge } : {}) }));
    set({ deviceId: id });
    // said after the run's own toast (run), so it is the one that stays
    noticeAfterRun = SHARED_DEVICE_TEXT;
  };
  /** r13-sic2: a message the run says last (SHARED_DEVICE_TEXT). */
  let noticeAfterRun: string | undefined;

  /**
   * Ergebnis übernehmen: nach jeder Geste anwenden, Basis samt eigener Sequenznummer und Uhr merken, Status schreiben.
   * Angewandt wird gegen `mark` (Stand beim Lesen, SyncApplyGuard): Was seither lokal geändert wurde, bleibt und fehlt in der
   * Basis – der nächste Lauf schickt es, die HLC entscheidet. Wurde der Bestand seit `epoch` neu aufgebaut, wird nichts
   * angewandt und keine Basis geschrieben ('rebuilt'); die Uhr läuft trotzdem weiter (die Ops liegen schon im Ordner).
   */
  const finish = async (
    deviceId: string,
    before: SyncData,
    baseRaw: string | undefined,
    r: SyncResult,
    mark: DatasetMark | undefined,
    epoch: number | undefined,
    listed: ListedFiles,
  ): Promise<SyncOutcome | 'rebuilt'> => {
    const { local, clock } = deps;
    // Die Uhr gehört zum Ordner, nicht zum Bestand: Was dieser Lauf geschrieben hat, trägt ihre Zeit – auch wenn er verfällt
    await local.writeFlag(SYNC_FLAGS.hlc, r.hlc);
    sessionClock = unpackHlc(r.hlc);
    const planned = planApply(before, r);
    // R13-U5W1-B1: a week item this device touched stays here (joined with the other device's where both touched it) and leaves
    // the base – the next run sends it anew, younger than the other device's removal or create (weekItemsToKeep)
    const keep = weekItemKeep(before, parseSyncBase(baseRaw)?.data, planned.diff);
    const keepWeek = keep.keys;
    const diff = withKept(planned.diff, keep);
    const toApply = withKept(planned.toApply, keep);
    let report: SyncApplyReport = { skipped: [] };
    if (toApply.changes > 0) {
      await applyIdle();
      if (rebuiltSince(epoch)) return 'rebuilt';
      applying++;
      try {
        report = await local.apply(toApply, mark ? { mark, documents: documentVersions(before) } : undefined);
      } finally {
        applying--;
      }
      if (report.discarded) return 'rebuilt';
      // Was trotz Löschung lokal noch steht, zählt wie gemeldet — sonst belebte der nächste Lauf es überall wieder. Bewusst
      // Behaltenes (seit dem Lesen lokal geändert) ist kein Fehler und fehlt in der Basis ohnehin; ebenso Wartendes (r14-sp, `held`).
      const left = omitFromDiff(toApply, keysOf([...(report.deferred ?? []), ...(report.held ?? [])]));
      if (hasRemovals(left)) report = withSkipped(report, unappliedRemovals(left, await local.read()));
    }
    const waiting = report.held ?? [];
    const kept = keysOf([...report.skipped, ...(report.deferred ?? []), ...waiting]);
    const ownSeq = r.devices.find((d) => d.deviceId === deviceId)?.seq ?? 0;
    // Abgewiesenes bekommt die Fassung des Ordners in die Basis (nächster Lauf versucht es erneut), Ausgelassenes und lokal
    // Geändertes die gelesene. Nur lesend (r.folder): die Basis ist der Ordner-Stand ohne die zurückgehaltenen eigenen Ops – so
    // schickt der Lauf nach dem Update genau sie (auch seither lokal Geändertes); nur Ausgelassenes behält die gelesene Fassung.
    // r14-sp (R14-SP-B1): Wartendes (`held`) in beiden Zweigen die gelesene – die Datenbank hält sie noch; mit der des Ordners
    // schickte der Lauf nach einem Neustart (er leert Wartendes) die alte Fassung über die Änderung des anderen Geräts.
    const data = withoutRecords(
      r.folder
        ? applyDiffToData(before, omitFromDiff(diffSyncData(before, r.folder.data, r.folder.invalid), keysOf([...report.skipped, ...waiting])))
        : applyDiffToData(before, omitFromDiff(diff, kept)),
      keepWeek,
    );
    const held = r.folder !== undefined && !hasOwnFiles(listed, deviceId);
    // which text version each document of the new base stands for (r13-s1b) – from the result's state
    const previous = parseSyncBase(baseRaw);
    const texts = nextTextBases(data.documents, (r.folder?.data ?? r.data).documents, r.state, previous?.texts ?? {});
    // r13-sr2 (V-3): a read-only run returns no knowledge – the previous one stays, the next run judges what this one read
    const knowledge = r.knowledge ?? previous?.knowledge;
    lastKnown = knowledge?.lines ?? knowledge?.known;
    lastOwnSeq = r.ownSeq;
    const base = encodeSyncBase({ ownSeq, held, texts, data, ...(knowledge ? { knowledge } : {}) });
    if (rebuiltSince(epoch)) return 'rebuilt';
    if (base !== baseRaw) {
      await local.writeFlag(SYNC_FLAGS.base, base);
      // Neuaufbau während des Schreibens: Die Basis gehörte zum alten Bestand – leeren (ein späteres reset leert sie ohnehin)
      if (rebuiltSince(epoch)) {
        await local.writeFlag(SYNC_FLAGS.base, '');
        return 'rebuilt';
      }
    }
    const changes = Math.max(0, toApply.changes - report.skipped.length - (report.deferred?.length ?? 0) - waiting.length);
    const status = statusOf(r, before, report, deviceId, changes, clock());
    await local.writeFlag(SYNC_FLAGS.status, JSON.stringify(status));
    set({ status, choice: undefined });
    // items that came into the recovery column with this run (r13-s1b); the entries in the status are information, no failure
    const wasThere = new Set(before.items.filter((i) => i.columnId === RECOVERED_COLUMN_ID).map((i) => i.id));
    const recovered = r.recovered.filter((id) => !wasThere.has(id)).length;
    return {
      kind: 'synced',
      changes,
      appended: r.appended,
      issues: status.issueCount - r.recovered.length,
      ...(r.folder ? { readOnly: true } : {}),
      ...(recovered ? { recovered } : {}),
    };
  };

  /**
   * Folgeabgleich gegen die Basis. Geschrieben wird erst nach der Prüfung (deferredTransport): Kennt der Ordner dieses Gerät
   * nicht mehr oder löschte das Ergebnis den Großteil des Bestands, bleiben Ordner und Bestand unberührt, und der Grund kommt
   * zurück. Ändert sich der Bestand während des Laufs (Nutzeraktion, Drop), beginnt der Lauf neu, statt sie zu überschreiben.
   * Basis und Bestand gehören zusammen: Wurde der Bestand seit `epoch` (vor dem Lesen der Basis) neu aufgebaut, rechnete
   * diffToOps(Basis, jetzt) Grabsteine für alles Alte – der Lauf endet, ohne zu schreiben ('rebuilt').
   */
  const runWithBase = async (
    target: SyncFolder,
    deviceId: string,
    stored: SyncBase,
    baseRaw: string,
    epoch: number | undefined,
    options: SyncOptions,
  ): Promise<SyncOutcome | 'unknown-folder' | { massRemoval: true; pending: boolean } | 'rebuilt'> => {
    const { local, clock } = deps;
    for (let attempt = 0; ; attempt++) {
      await applyIdle();
      if (rebuiltSince(epoch)) return 'rebuilt';
      const mark = local.mark?.();
      const last = await ownClock(deviceId);
      const before = await local.read();
      const fresh = tickHlc(last, clock());
      // text ops name the version their document stood for in the base (r13-s1b); a document new since then starts from nothing
      const inBase = new Set(stored.data.documents.map((d) => d.id));
      const textBase = (id: Id) => (inBase.has(id) ? stored.texts?.[id] : []);
      const stamped = stampOps(diffToOps(stored.data, before, packHlc(fresh), deviceId), before, last, fresh, stored.data);
      const ops = withTextBases(stamped, textBase, deps.device().name);
      const gate = deferredTransport(target.transport);
      // r13-sr2: base and knowledge of the last run – a removal of what another device changed unseen is refused or undone
      const r = await runSync(gate.transport, { hlc: packHlc(fresh), outbox: ops, base: stored.data, knowledge: stored.knowledge }, deviceId, clock, await waitOptions(target, options));
      if (rebuiltSince(epoch)) return 'rebuilt';
      // r13-sic2 (P-SIC2-2): another device's files have not arrived – nothing applied, nothing written, the base stays
      if (r.waiting) return waitForDevices(target, r);
      if (!folderKnowsDevice(r, deviceId, stored.ownSeq, gate.listed, stored.held)) return 'unknown-folder';
      // r13-sr1 (P-SR1-6): with changes of its own not yet sent the choice preselects „Zusammenführen“, else this device follows
      if (isMassRemoval(before, planApply(before, r).toApply)) return { massRemoval: true, pending: ops.length > 0 };
      await applyIdle();
      if (rebuiltSince(epoch)) return 'rebuilt';
      const now = local.mark?.();
      const stale = mark !== undefined && now !== undefined && !sameMark(mark, now);
      if (stale && attempt < MAX_STALE_RETRIES) continue;
      // r13-sic2 (V-6): the own device file before the first line, where it is missing or older
      if (gate.pending() > 0) await announce?.(r.ownSeqBefore);
      await gate.commit();
      const done = await finish(deviceId, before, baseRaw, r, mark, epoch, gate.listed);
      if (done !== 'rebuilt' && done.kind === 'synced') {
        await keepWaitMemory(r.waits, clock());
        await keepCloudState(target, r);
        // P-SIC2-1: lines of this id it never wrote, and a copy of its log that differs – a second installation
        if (r.copies.again > 0 && r.ownSeqBefore > stored.ownSeq) await renewSharedDeviceId(deviceId, r.ownSeq);
      }
      return done;
    }
  };

  /**
   * r13-su1 (V-4): the sync waits for the store – nothing is uploaded. After WAIT_CHOICE_MS of waiting the page offers the
   * choice (`long`); `canUpload` = „Trotzdem hochladen“ fits (a workspace is there).
   */
  const waitForStore = (canUpload: boolean): SyncOutcome => {
    const now = deps.clock();
    const since = get().waiting?.since ?? now;
    set({ waiting: { since, long: now - since >= WAIT_CHOICE_MS, canUpload } });
    return { kind: 'skipped', reason: 'waiting' };
  };

  /**
   * r13-sr1 (P-SR1-5): the workspace this device was bound to before, when it is not the one bound now – its name (the place it
   * had); the raw flag too, so the first sync with the new workspace can clear it.
   */
  const previousWorkspace = async (): Promise<{ raw: string | undefined; name: string | undefined }> => {
    const { local } = deps;
    const raw = (await local.readFlag(SYNC_FLAGS.previousWorkspace)) || undefined;
    if (!raw) return { raw, name: undefined };
    try {
      const v = JSON.parse(raw) as { id?: unknown; name?: unknown };
      const bound = (await local.readFlag(SYNC_FLAGS.workspaceId)) || undefined;
      const other = typeof v.id === 'string' && v.id !== '' && v.id !== bound;
      return { raw, name: other ? (typeof v.name === 'string' && v.name ? v.name : 'einem anderen Arbeitsbereich') : undefined };
    } catch {
      return { raw, name: undefined };
    }
  };

  /** P-SR1-5: before another target replaces the bound one – remember which workspace it was and under which name. */
  const rememberWorkspace = async (): Promise<void> => {
    const { local } = deps;
    const id = (await local.readFlag(SYNC_FLAGS.workspaceId)) || undefined;
    if (!id) return;
    const name = (await local.readFlag(SYNC_FLAGS.folderName)) || get().folderName || '';
    await local.writeFlag(SYNC_FLAGS.previousWorkspace, JSON.stringify({ id, name }));
  };

  /** The origin of a conflict copy when „Zusammenführen“ keeps both texts (local time, like the import's label). */
  const mergeCopyLabel = (origin: 'local' | 'import', at: number): string => {
    const d = new Date(at);
    return `${origin === 'local' ? 'Ordner' : 'dieses Gerät'}, ${todayLocal(d)} ${hhmmOf(d.getHours() * 60 + d.getMinutes())}`;
  };

  /** Erster Abgleich mit diesem Ordner (oder nach verworfener Basis): erst nur lesen, dann hochladen, übernehmen oder fragen. */
  const runFirst = async (
    target: SyncFolder,
    deviceId: string,
    mode: RunMode | undefined,
    reason: FirstSyncReason,
    epoch: number | undefined,
    options: SyncOptions,
    known: readonly string[],
    pending = false,
  ): Promise<SyncOutcome | 'rebuilt'> => {
    const { local, clock } = deps;
    const last = await ownClock(deviceId);
    // r13-sic2 (P-SIC2-2): „Diesen Stand hochladen“ and „Trotzdem hochladen“ go on without waiting, as before (V-4 decides below)
    const uploading = mode === 'upload' || mode === 'anyway';
    const runOptions = uploading ? options : await waitOptions(target, options);
    const probe = await runSync(readOnlyTransport(target.transport), { hlc: packHlc(last), outbox: [] }, deviceId, clock, runOptions);
    const mark = local.mark?.();
    const before = await local.read();
    if (rebuiltSince(epoch)) return 'rebuilt';
    // Ein leerer Ordner wird nie „übernommen“ — das hieße, den Bestand dieses Geräts zu löschen. Nichts zu entscheiden gibt
    // es bei gleichem Stand (derselbe Ordner nach „Ordner vergessen“) und auf einem frischen Gerät: noch nie abgeglichen
    // (eigene Uhr leer) und ohne eigenen Bestand. Nach „Alles löschen“ läuft die Uhr weiter — dann wird gefragt, denn
    // „hochladen“ (überall löschen) kann dort gewollt sein.
    const emptyFolder = isEmptySyncData(probe.data);
    // r13-su1 (V-4, SA0 A9): empty data while a known device (devices/, the manifest's creator) has neither a snapshot nor a
    // line read – its files have not arrived yet. Wait: no upload, no default columns or time ranges in the target. Only the
    // choice „Trotzdem hochladen“ (mode 'anyway') and an explicit „hochladen“ go on – „Zusammenführen“ and „übernehmen“ wait too
    // (P-SR1-3).
    if (emptyFolder && mode !== 'anyway' && mode !== 'upload' && known.some((id) => id !== deviceId && !probe.readFrom.includes(id))) return waitForStore(true);
    // r13-sic2 (P-SIC2-2): joining while a device's lines have not all arrived – never „aktuell“ with half the data
    if (probe.waiting) return waitForDevices(target, probe);
    // r13-sr1 requirement 5: nothing of its own by the requirement's rule (defaults compared without ids and time stamps) nor by
    // the older one (a category, a series, a connection, another pinboard, a column changed at some time)
    const freshDevice = last.wall === 0 && !hasOwnData(before) && !hasOwnContent(before);
    // R13-SU1-B3: „Trotzdem hochladen“ uploads only into empty folder data (stamped per record below); has the other device's
    // state arrived since the waiting, 'upload' would delete all of it – the normal first sync decides instead
    let choice: FirstSyncMode | undefined = mode === 'anyway' ? undefined : mode;
    if (emptyFolder) choice = 'upload';
    else if (!choice && (freshDevice || diffSyncData(before, probe.data, probe.invalid).changes === 0)) choice = 'adopt';
    const previous = await previousWorkspace();
    if (!choice) {
      const devices = probe.devices.filter((d) => d.deviceId !== deviceId).length;
      const preset = firstSyncPreset({ previousWorkspace: previous.name !== undefined, ownData: hasOwnData(before), massRemoval: reason === 'mass-removal', pendingChanges: pending });
      // R14-WN2-B3: „Zusammenführen“ says before what of this device's state does not fit next to the folder's and where it goes
      // (a trial run of the merge below; nothing is written – too many columns say so only when chosen)
      let mergeFit: string[] = [];
      try {
        mergeFit = importFitNotes(mergeOwnIntoFolder(probe.data, before, { newId, label: mergeCopyLabel, now: clock() }).fit);
      } catch {
        // the real run names the reason
      }
      const choiceOf: FirstSyncChoice = {
        reason,
        folder: countsOf(probe.data),
        local: countsOf(before),
        devices,
        preset,
        ...(previous.name ? { previous: previous.name } : {}),
        ...(mergeFit.length ? { mergeFit } : {}),
      };
      return { kind: 'choice', choice: choiceOf };
    }
    // „hochladen“ gewählt: Der Ordner-Stand wird zu diesem — mit einer HLC über allem Gesehenen gewinnt jede Op. Leerer Ordner:
    // Stempel je Datensatz (stampOps) — tauchen ältere Dateien wieder auf, entscheidet je Datensatz die Zeit der Änderung.
    // Geschrieben wird erst, wenn der Bestand seit dem Lesen nicht neu aufgebaut wurde (deferredTransport).
    // r13-sr1 (P-SR1-3) „Zusammenführen“: the folder's state is the base, this device's own comes in over the import's merge
    // (mergeOwnIntoFolder; too many columns throw here, before anything is written) – the result is the state of every device,
    // written like „hochladen“ over the folder's state (its records win only where the merge chose them).
    const merged = choice === 'merge' ? mergeOwnIntoFolder(probe.data, before, { newId, label: mergeCopyLabel, now: clock() }) : undefined;
    const goal = merged ? merged.data : before;
    const fresh = tickHlc(unpackHlc(probe.hlc) ?? last, clock());
    const upload = choice === 'upload' || choice === 'merge' ? diffToOps(probe.data, goal, packHlc(fresh), deviceId) : [];
    // a text uploaded over the folder's text has seen it (r13-s1b: no conflict copy, the chosen state wins)
    const inFolder = new Set(probe.data.documents.map((d) => d.id));
    const textBase = (id: Id) => (inFolder.has(id) ? textIdentityOf(probe.state, id) : []);
    const ops = withTextBases(emptyFolder ? stampOps(upload, before, last, fresh) : upload, textBase, deps.device().name);
    const gate = deferredTransport(target.transport);
    const r = await runSync(gate.transport, { hlc: packHlc(fresh), outbox: ops }, deviceId, clock, runOptions);
    if (rebuiltSince(epoch)) return 'rebuilt';
    if (r.waiting) return waitForDevices(target, r);
    if (gate.pending() > 0) await announce?.(r.ownSeqBefore);
    await gate.commit();
    const done = await finish(deviceId, before, undefined, r, mark, epoch, gate.listed);
    if (done !== 'rebuilt' && done.kind === 'synced') {
      await keepWaitMemory(r.waits, clock());
      await keepCloudState(target, r);
    }
    // P-SR1-5: the first sync with the new workspace is done – the earlier one is no longer „before“
    if (previous.raw && done !== 'rebuilt' && done.kind === 'synced') await local.writeFlag(SYNC_FLAGS.previousWorkspace, '');
    // R14-WN2-B3: „Zusammenführen“ says, like the import's toast, how many own items went into another time range and what of this
    // device's data was left out (mergeOwnIntoFolder)
    if (merged && done !== 'rebuilt' && done.kind === 'synced' && (merged.stats.moved || merged.stats.skipped)) {
      return { ...done, ...(merged.stats.moved ? { moved: merged.stats.moved } : {}), ...(merged.stats.skipped ? { leftOut: merged.stats.skipped } : {}) };
    }
    return done;
  };

  /**
   * Ein Abgleich gegen `target`; `mode` nur aus der Wahl. Passt die Basis nicht mehr zum Ordner, beginnt er von vorn.
   * Ersetzt „Alles löschen“, Import oder „Testdaten laden“ den Bestand während des Laufs ('rebuilt'), beginnt er nach dem
   * Neuaufbau neu – ohne die Basis des alten Bestands, also mit Rückfrage wie ein erster Abgleich (Konzept §14: nie
   * stillschweigend); eine Wahl für den alten Bestand verfällt dabei.
   */
  const runOnce = async (target: SyncFolder, initialMode: RunMode | undefined, options: SyncOptions, known: readonly string[]): Promise<SyncOutcome> => {
    const { local } = deps;
    let mode = initialMode;
    for (let attempt = 0; ; attempt++) {
      await local.settled?.();
      // vor dem Lesen der Basis: Sie gehört zu genau diesem Bestand
      const epoch = local.mark?.().epoch;
      const deviceId = await ensureDeviceId();
      let reason: FirstSyncReason = 'first';
      let pending = false;
      let outcome: SyncOutcome | 'rebuilt' | undefined;
      // „Trotzdem hochladen“ is no choice of a first sync: a base, if there is one, syncs as usual
      if (mode === undefined || mode === 'anyway') {
        const baseRaw = await local.readFlag(SYNC_FLAGS.base);
        const stored = parseSyncBase(baseRaw);
        if (stored && baseRaw) {
          const withBase = await runWithBase(target, deviceId, stored, baseRaw, epoch, options);
          if (withBase === 'rebuilt') outcome = 'rebuilt';
          else if (typeof withBase === 'string' || 'massRemoval' in withBase) {
            reason = typeof withBase === 'string' ? withBase : 'mass-removal';
            pending = typeof withBase !== 'string' && withBase.pending;
            await local.writeFlag(SYNC_FLAGS.base, '');
          } else return withBase;
        }
      }
      outcome ??= await runFirst(target, deviceId, mode, reason, epoch, options, known, pending);
      if (outcome !== 'rebuilt') {
        if (outcome.kind === 'choice') choiceEpoch = epoch;
        return outcome;
      }
      mode = undefined;
      if (attempt >= MAX_STALE_RETRIES) return { kind: 'skipped', reason: 'rebuilt' };
    }
  };

  /** Bindung an `m` schreiben; eine neue Bindung beginnt eine neue Historie (Basis verworfen, erster Abgleich mit Wahl). */
  const bindTo = async (m: SyncManifest, keyId: string): Promise<void> => {
    const { local } = deps;
    await local.writeFlag(SYNC_FLAGS.base, '');
    await local.writeFlag(SYNC_FLAGS.workspaceId, m.workspaceId);
    await local.writeFlag(SYNC_FLAGS.keyId, keyId);
    await local.writeFlag(SYNC_FLAGS.mediaUploaded, '');
  };

  const clearBinding = async (): Promise<void> => {
    const { local } = deps;
    await local.writeFlag(SYNC_FLAGS.base, '');
    await local.writeFlag(SYNC_FLAGS.workspaceId, '');
    await local.writeFlag(SYNC_FLAGS.keyId, '');
    await local.writeFlag(SYNC_FLAGS.mediaUploaded, '');
    // r13-sic2: what was waited for belongs to that workspace
    await local.writeFlag(SYNC_FLAGS.waitMemory, '');
    set({ workspaceId: undefined, cloud: undefined });
  };

  const storedKey = async (workspaceId: string): Promise<WorkspaceKey | undefined> =>
    (await deps.keys.get(workspaceId).catch(() => undefined)) ?? sessionKeys.get(workspaceId);

  /** Schlüssel ablegen; scheitert die Ablage (etwa ohne IndexedDB), trägt ihn diese Sitzung – die nächste fragt nach ihm. */
  const keepKey = async (workspaceId: string, key: WorkspaceKey): Promise<void> => {
    sessionKeys.set(workspaceId, key);
    await deps.keys.put(workspaceId, key).catch(() => undefined);
  };

  /** r13-s2 requirement 4: the recovery key goes into the key store too, so „Gerät hinzufügen“ can show it at any time. */
  const keepRecovery = async (workspaceId: string, code: string): Promise<void> => {
    await deps.keys.putSecret(recoverySecretName(workspaceId), code).catch(() => undefined);
  };

  /**
   * The target of this session: an HTTP connection from the key store, else the remembered folder (`requestPermission` only
   * from a gesture). Sets what the page shows of it. r13-sic1 (P-SIC1-1): with the switch „iCloud-Ordner“ on, the folder first –
   * a remembered folder wins over a saved HTTP connection, at most one target is active; the first start's cleanup comes before
   * anything is read from the key store (G6).
   */
  const restoreTarget = async (requestPermission: boolean): Promise<SyncFolder | undefined> => {
    const { platform } = deps;
    const folderFirst = platform.folderSwitch === true && platform.isAvailable();
    const restoreFolder = async (): Promise<SyncFolder | undefined> => {
      const restored = await platform.restore(requestPermission);
      if (restored) set({ target: folderInfo(restored.name), folderNotice: restored.notice });
      return restored;
    };
    if (folderFirst) {
      await prepareInstallation();
      const restored = await restoreFolder();
      if (restored) return restored;
    }
    const port = deps.remote;
    const spec = port ? await port.load().catch(() => undefined) : undefined;
    if (port && spec) {
      const store = port.open(spec);
      remote = { spec, store };
      set({ target: describeConnection(spec) });
      return remoteTarget(spec, store);
    }
    if (folderFirst || !platform.isAvailable()) return undefined;
    return restoreFolder();
  };

  /** P-SIC1-1: whether a folder and any target are possible here – at the start, at the switch and back in the foreground. */
  const evaluateAvailability = (): void => {
    const { platform } = deps;
    const folderAvailable = platform.isAvailable();
    // r13-s2: a target over HTTP works on every platform with a remote port; without one (the iOS app of 1.0, R13-SIC1-B4; tests of
    // the folder flows) only the folder counts – the iOS app keeps its page anyway: the switch is the way to the folder
    const remoteAvailable = deps.remote !== undefined;
    const available = folderAvailable || remoteAvailable || platform.folderSwitch === true;
    const reason = folderAvailable ? undefined : unavailableText(platform.unavailableReason());
    set({
      available,
      folderAvailable,
      remoteAvailable,
      unavailableReason: available ? undefined : reason,
      // R13-SIC1-B7: switched on without the module in the build – said under the switch, also with an HTTP port (tests)
      folderUnavailable: platform.folderSwitch === true && get().folderEnabled ? reason : undefined,
    });
  };

  /**
   * The remembered target without a question (start, switch on, back in the foreground); `name` = the place in the flags. r13-sic1:
   * a withdrawn right or a folder that is gone says so at once (pick it again); anything else waits for the next run.
   */
  const restoreQuietly = async (name: string | undefined): Promise<void> => {
    const restored = await restoreTarget(false).catch((e: unknown) => {
      if (dropsFolder(e)) set({ error: describeSyncError(e) });
      return undefined;
    });
    if (!restored) return;
    folder = restored;
    // a message of a lost access before (right given back in Settings) no longer holds
    set({ connected: true, folderName: restored.name, ...(dropsFolderText(get().error) ? { error: undefined } : {}) });
    if (restored.name !== name) await deps.local.writeFlag(SYNC_FLAGS.folderName, restored.name);
  };

  /** Der gezeigte Wiederherstellungsschlüssel bleibt stehen, bis die Person ihn bestätigt – er kommt nie wieder. */
  const keptPrompt = (): WorkspacePrompt | undefined => (get().prompt?.kind === 'recovery-key' ? get().prompt : undefined);

  /** r13-s3a: an app folder cannot be chosen – the message names it instead of asking for an empty folder. */
  const notEmptyText = (): string =>
    remote && isOAuthConnection(remote.spec)
      ? `Der App-Ordner von ${APP_NAME} (${describeConnection(remote.spec).location}) enthält fremde Dateien, aber keinen ${APP_NAME}-Arbeitsbereich. Bitte die Dateien dort verschieben oder löschen.`
      : NOT_EMPTY_TEXT;

  /**
   * connect and renew (S3-E11): check once (verify), take account, place and the newest tokens in, compare with the kept
   * connection – the same place keeps the base, another begins from the start; renew with the same account keeps every other
   * field of the kept connection and takes only the new sign-in.
   */
  const attach = async (input: ConnectionSpec, options: ConnectOptions, renewing: boolean): Promise<SyncOutcome> => {
    if (deps.blocked?.()) return BLOCKED;
    const port = deps.remote;
    if (!port) return { kind: 'skipped', reason: 'unavailable' };
    // r13-s3a: after a redirect the start's load() may still restore the old target – it must not overwrite this one
    if (loading) await loading;
    // check before anything changes: a wrong token or address leaves the device as it was
    let store: OpenedStore;
    let checked: ConnectionSpec;
    try {
      store = port.open(input);
      // OAuth (S3-E11): the check names account and place; a refresh during it may have rotated the tokens
      checked = completeConnection(input, await store.verify(), store.tokens?.current());
    } catch (e) {
      return { kind: 'failed', message: describeSyncError(e) };
    }
    return exclusive(async () => {
      const { local } = deps;
      set({ running: true, choice: undefined, error: undefined, problem: undefined, prompt: keptPrompt(), readOnly: false, waiting: undefined });
      let spec = checked;
      try {
        // same place with new credentials („Verbindung erneuern“): the base stays; another place begins from the start
        const kept = remote?.spec ?? (await port.load().catch(() => undefined));
        const same = sameConnectionPlace(kept, spec);
        if (renewing && same && isOAuthConnection(kept) && isOAuthConnection(spec)) spec = renewedConnection(kept, spec);
        if (!same) {
          await rememberWorkspace(); // P-SR1-5
          await local.writeFlag(SYNC_FLAGS.base, '');
        }
        await port.save(spec);
        await local.writeFlag(SYNC_FLAGS.folderName, connectionLabel(describeConnection(spec)));
        // one target: a folder chosen before is forgotten
        await deps.platform.forget().catch(() => undefined);
      } catch (e) {
        const message = describeSyncError(e);
        set({ error: message, running: false });
        return { kind: 'failed', message };
      }
      // requirement 8: the browser keeps the storage (a refusal changes nothing)
      await port.persist().catch(() => undefined);
      // r13-s3b: the check named the account (Google: the sign-in in the browser names none) – the token source reads the key
      // store by account, so the store is opened again for the kept connection
      if (isOAuthConnection(input) && isOAuthConnection(spec) && input.accountId !== spec.accountId) store = port.open(spec);
      remote = { spec, store };
      folder = remoteTarget(spec, store);
      set({ connected: true, folderName: folder.name, target: describeConnection(spec) });
      options.onConnected?.();
      return run(false);
    });
  };

  /**
   * Arbeitsbereich des Ziels binden (r13-s1 Anforderung 4) – vor jedem Lauf, schreibt nur beim Anlegen (Manifest, einmal):
   * (a) leer → neu und verschlüsselt, Schlüssel ablegen, Wiederherstellungsschlüssel einmal zeigen; (b) Manifest, Gerät nicht
   * gebunden → Schlüssel aus der Ablage oder Rückfrage „beitreten“; (c) anderer Arbeitsbereich als gebunden → Rückfrage, nie
   * mischen; (d) Dateien ohne Manifest → Meldung, nichts angefasst. Danach das Schema-Tor aus den Gerätedateien.
   * R13-S1-B1: when the device has a bound key id or a key in the key store for this workspace, a manifest without encryption
   * or with another key id counts as changed (question `tampered`, nothing written). The app never joins a plain-text
   * workspace (only with the test switch `allowPlaintext`).
   */
  const bindWorkspace = async (
    target: SyncFolder,
    confirmedCreate = false,
  ): Promise<SyncOutcome | { cipher?: CipherPort; assets?: AssetCipher; readOnly: boolean; ownDevice?: DeviceFile; deviceId: string; known: string[]; gate: SchemaGate }> => {
    const { local, crypto, clock } = deps;
    const t = target.transport;
    const deviceId = await ensureDeviceId();
    let bound = (await local.readFlag(SYNC_FLAGS.workspaceId)) || undefined;
    // r13-su1 (V-4): a delayed store is empty only after a second look LIST_SETTLE_MS later. After „Neu anlegen“ two looks 10 s
    // apart came before the question – right before creating one more look at once (with the download requested) is enough
    // (R13-SU1-B4)
    const settle = deps.sleep ? { sleep: deps.sleep, ...(confirmedCreate ? { ms: 0 } : {}) } : undefined;
    let state = await inspectTarget(t, settle);
    // traces of a workspace without its manifest: the store has not delivered everything – wait, never create or refuse
    if (state.kind === 'waiting') return waitForStore(false);
    // r13-su1 (V-4): a new workspace in a delayed store only after the person confirmed it. r13-sr2 (P-SR2-4, SA0 A2 d): so too
    // when this device is bound – its workspace was deleted or the target emptied; never created again silently, the local data
    // stay; the choice is „Neu anlegen“ (checked once more right before, the manifest only new) or „Trennen“
    if (state.kind === 'empty' && (t.delayedListing || bound) && !confirmedCreate) {
      set({ prompt: { kind: 'create', ...(bound ? { gone: true } : {}) } });
      return { kind: 'workspace', prompt: 'create' };
    }
    if (get().prompt?.kind === 'create') set({ prompt: undefined });
    if (state.kind === 'empty') {
      const created = await createWorkspace(crypto, deviceId, clock());
      // erst der Schlüssel, dann das Manifest: Ein Manifest ohne Schlüssel auf dem anlegenden Gerät sperrte es selbst aus
      await keepKey(created.manifest.workspaceId, created.key);
      if (await t.createFile(MANIFEST_FILE, encodeManifest(created.manifest))) {
        await bindTo(created.manifest, created.key.keyId);
        bound = created.manifest.workspaceId;
        await keepRecovery(created.manifest.workspaceId, created.recoveryCode);
        set({ prompt: { kind: 'recovery-key', code: created.recoveryCode } });
      }
      // gilt jetzt, was im Ziel steht – das eigene Manifest oder eines, das ein anderes Gerät eben zuerst angelegt hat
      state = await inspectTarget(t, settle ? { sleep: settle.sleep, ms: 0 } : undefined);
    }
    switch (state.kind) {
      case 'legacy':
        return { kind: 'failed', message: LEGACY_FOLDER_TEXT };
      case 'not-empty':
        return { kind: 'failed', message: notEmptyText() };
      case 'invalid':
        return { kind: 'failed', message: state.message };
      case 'waiting':
        return waitForStore(false);
      case 'empty':
        return { kind: 'failed', message: 'Das Manifest ließ sich im Sync-Ordner nicht anlegen' };
    }
    const m = state.manifest;
    if (bound && bound !== m.workspaceId) {
      set({ prompt: { kind: 'foreign' } });
      return { kind: 'workspace', prompt: 'foreign' };
    }
    const key = await storedKey(m.workspaceId);
    const boundKeyId = bound === m.workspaceId ? (await local.readFlag(SYNC_FLAGS.keyId)) || undefined : undefined;
    const manifestKeyId = m.encryption?.keyId;
    if ((boundKeyId !== undefined && boundKeyId !== manifestKeyId) || (key !== undefined && key.keyId !== manifestKeyId)) {
      // a changed manifest (downgraded to plain text or a foreign key): read nothing, write nothing
      set({ prompt: { kind: 'tampered' } });
      return { kind: 'workspace', prompt: 'tampered' };
    }
    if (get().prompt?.kind === 'tampered') set({ prompt: undefined });
    let cipher: CipherPort | undefined;
    let assets: AssetCipher | undefined;
    if (m.encryption) {
      if (!key) {
        if (get().prompt?.kind !== 'join') set({ prompt: { kind: 'join' } });
        return { kind: 'workspace', prompt: 'join' };
      }
      if (bound !== m.workspaceId) await bindTo(m, key.keyId);
      cipher = createCipher(crypto, m.workspaceId, key);
      // r13-s6: media files only in an encrypted workspace (a plain-text one exists only in tests)
      assets = createAssetCipher(crypto, m.workspaceId, key);
    } else {
      if (!deps.allowPlaintext) return { kind: 'failed', message: PLAINTEXT_WORKSPACE_TEXT };
      if (bound !== m.workspaceId) await bindTo(m, '');
    }
    const gate = await readSchemaGate(t, m);
    set({ readOnly: gate.readOnly, encrypted: !!m.encryption, devices: gate.devices, unreadableDevices: gate.unreadable.length ? gate.unreadable : undefined, workspaceId: m.workspaceId });
    // r13-su1 (V-4): the devices the workspace names – the first sync waits until each of them has been read
    const known = [...new Set([m.createdBy, ...gate.devices.map((d) => d.deviceId)])].filter((id) => id !== deviceId);
    return { cipher, assets, readOnly: gate.readOnly, ownDevice: gate.devices.find((d) => d.deviceId === deviceId), deviceId, known, gate };
  };

  /** The media files this device knows to be in workspace `ws` (SYNC_FLAGS.mediaUploaded); another workspace's list is none. */
  const uploadedMedia = async (ws: string): Promise<Set<string>> => {
    try {
      const raw = await deps.local.readFlag(SYNC_FLAGS.mediaUploaded);
      const v = raw ? (JSON.parse(raw) as { ws?: unknown; keys?: unknown }) : undefined;
      return v && v.ws === ws && Array.isArray(v.keys) ? new Set(v.keys.filter((k): k is string => typeof k === 'string')) : new Set();
    } catch {
      return new Set();
    }
  };

  /**
   * r13-s6 requirement 6: the media phase after a run – own variants up (idempotent), the previews of every record down (the
   * stored image on demand, registered below). The bytes never pass the log; a store error (offline) ends the phase quietly, the
   * next run goes on. The records come from the local data set read after the run.
   */
  const syncMedia = async (target: SyncFolder, cipher: AssetCipher): Promise<void> => {
    const t = target.transport;
    const media = deps.media;
    if (!media || !t.readAsset || !t.writeAsset) return;
    const transport = { readAsset: t.readAsset.bind(t), writeAsset: t.writeAsset.bind(t) };
    // the stored image when a reader opens a picture whose bytes this device lacks
    setRemoteAssetFetch(async (id, variant, mime) => {
      const bytes = await downloadAssetFile(transport, cipher, { id, variant });
      if (!bytes) return false;
      await media.put({ id, variant }, bytes, mime);
      assetBytesArrived([id]);
      return true;
    });
    const records = deps.local.assets ? await deps.local.assets() : (await deps.local.read()).assets;
    if (records.length === 0) return;
    const uploaded = await uploadedMedia(cipher.workspaceId);
    try {
      const r = await syncAssetFiles({ records, transport, cipher, uploaded, local: media, maxChars: ASSET_SYNC_FILE_MAX_CHARS });
      if (r.uploaded.length) {
        const keys = [...new Set([...uploaded, ...r.uploaded])].sort();
        await deps.local.writeFlag(SYNC_FLAGS.mediaUploaded, JSON.stringify({ ws: cipher.workspaceId, keys }));
      }
      if (r.downloaded.length) assetBytesArrived(r.downloaded.map((d) => d.id));
    } catch (e) {
      if (!(e instanceof FileStoreError)) throw e;
    }
  };

  /** One run; `quiet` (r13-sr1: the runs around an import): like a run of the person, without the toast of its success. */
  const run = async (auto: boolean, mode?: RunMode, confirmedCreate = false, quiet = false, leaving = false): Promise<SyncOutcome> => {
    const { local } = deps;
    const runStartedAt = deps.clock();
    const previousProblem = get().problem;
    const previousError = get().error;
    set({ running: true, error: undefined, problem: undefined });
    // r13-sic2 (P-SIC2-3): one tab per origin – a second one neither reads nor writes the target
    if (deps.tabLock && !(await deps.tabLock())) {
      set({ running: false, otherTab: true, error: previousError, problem: previousProblem });
      return { kind: 'skipped', reason: 'other-tab' };
    }
    if (get().otherTab) set({ otherTab: false });
    try {
      let target = folder;
      if (!target) {
        // als erstes await: requestPermission braucht die Nutzergeste von „Jetzt abgleichen“
        target = await restoreTarget(true);
        if (target) {
          folder = target;
          set({ connected: true, folderName: target.name });
        }
      }
      if (!target) {
        const name = get().folderName;
        if (!auto) {
          if (deps.remote) local.toast(name ? `Kein Zugriff auf „${name}“ — bitte neu verbinden` : 'Erst einen Speicherort verbinden: Sync & Geräte');
          else local.toast(name ? `Kein Zugriff auf „${name}“ — Ordner neu wählen` : 'Erst einen Sync-Ordner wählen');
        }
        return { kind: 'skipped', reason: 'no-folder' };
      }
      const wasReadOnly = get().readOnly;
      const ws = await bindWorkspace(target, confirmedCreate);
      if ('kind' in ws) {
        if (ws.kind === 'failed') {
          set({ error: ws.message, cardsWide: false });
          if (!auto) local.toast(ws.message);
        } else if (ws.kind === 'workspace' && (auto || ws.prompt === 'tampered')) local.toast(promptToastText(ws.prompt));
        else if (ws.kind === 'skipped' && ws.reason === 'waiting' && !auto) local.toast(WAITING_TEXT);
        if (!(ws.kind === 'skipped' && ws.reason === 'waiting') && get().waiting) set({ waiting: undefined });
        return ws;
      }
      // r13-su1 (P-SU1-1): the key of the cipher is the manifest's (bindWorkspace checked the key id) – a file that does not open is
      // unreadable, never „Der Schlüssel passt nicht“
      // r13-sr2 (P-SR2-5): the device files of the gate – who is idle, and what an idle winner had read
      const peers = get().devices;
      // r13-su2 (P-SU2-1): the run when leaving writes lines only, never the own snapshot
      const options = { ...deps.options, cipher: ws.cipher, readOnly: ws.readOnly, ...(ws.cipher ? { keyFromManifest: true } : {}), ...(peers ? { peers } : {}), ...(leaving ? { leaving: true } : {}) };
      const info = { deviceId: ws.deviceId, ...deps.device() };
      // r13-sic2 (V-6): before the first line of the run, once – the own device file where it is missing or names an older schema;
      // the write after the run follows as if it were missing (the second of at most two, with the new `seq` and the knowledge)
      announce = ws.readOnly
        ? undefined
        : async (seqBefore) => {
            announce = undefined;
            await announceOwnDevice(target.transport, info, ws.ownDevice, deps.clock(), seqBefore, lastKnown).catch(() => false);
          };
      let outcome: SyncOutcome;
      try {
        outcome = await runOnce(target, mode, options, ws.known);
      } catch (e) {
        // r13-s2: a failed condition (a second writer, e.g. another tab) – the transport dropped what it knew; once more at once
        if (!(e instanceof FileStoreError && e.kind === 'conflict')) throw e;
        outcome = await runOnce(target, mode, options, ws.known);
      }
      if (outcome.kind === 'skipped' && outcome.reason === 'waiting') {
        if (!auto) local.toast(WAITING_TEXT);
        return outcome;
      }
      if (get().waiting) set({ waiting: undefined });
      announce = undefined;
      if (outcome.kind === 'synced' && !ws.readOnly) {
        // Gerätedatei: nur Auskunft für die anderen Geräte – scheitert sie, gilt der Abgleich trotzdem (nächster Lauf erneut).
        // r13-sic2 (V-6): with `seq`, the highest own line now written
        const now = deps.clock();
        const known = lastKnown;
        const seq = lastOwnSeq;
        // R13-SIC2-B1: copies of the own device file (iCloud, Windows) – the own file is written (as if it were missing), then they go
        const ownCopies = ws.gate.copyFiles.some((c) => c.deviceId === ws.deviceId);
        const written = await writeOwnDeviceFile(target.transport, info, ownCopies ? undefined : ws.ownDevice, outcome.appended, now, known, seq).catch(() => false);
        if (written) {
          const own: DeviceFile = ownDeviceFile(info, now, known, seq);
          set({ devices: [...(get().devices ?? []).filter((d) => d.deviceId !== ws.deviceId), own] });
          // the page counts what is left (the states were taken before)
          if (ownCopies && (await removeOwnDeviceCopies(target.transport, ws.deviceId, ws.gate).catch(() => 0)) > 0) await keepCloudState(target, undefined);
        }
        // r13-s6: media files after the log (a failure there never fails the run)
        if (ws.assets) await syncMedia(target, ws.assets).catch(() => undefined);
      }
      // r14-pw (E28 (3)): after each run that got through, whether every active device reads wide cards – from the device files of
      // this run (the own one as written above); a failed run takes it back, other outcomes (a choice, waiting) leave it
      if (outcome.kind === 'synced') set({ cardsWide: devicesReadWide({ devices: get().devices ?? [], unreadable: get().unreadableDevices ?? [] }, deps.clock(), ws.deviceId) });
      else if (outcome.kind === 'failed') set({ cardsWide: false });
      if (outcome.kind === 'choice') {
        set({ choice: outcome.choice });
        if (auto) local.toast(choiceToastText(outcome.choice));
      } else if (outcome.kind === 'synced' && outcome.readOnly) {
        // Schema-Tor: einmal melden, wenn es zugeht; „Jetzt abgleichen“ meldet es immer
        if (!auto || !wasReadOnly) local.toast(NEWER_VERSION_TEXT);
      } else if (outcome.kind === 'synced') {
        const text = syncToastText(outcome, auto);
        if (text && !quiet) local.toast(text);
      } else if (outcome.kind === 'skipped' && outcome.reason === 'rebuilt' && !auto) {
        local.toast('Bestand während des Abgleichs ersetzt — nichts übernommen, bitte erneut abgleichen');
      }
      if (noticeAfterRun) {
        local.toast(noticeAfterRun);
        noticeAfterRun = undefined;
      }
      return outcome;
    } catch (e) {
      const message = describeSyncError(e);
      if (dropsFolder(e)) {
        folder = undefined;
        set({ connected: false });
      }
      const problem = e instanceof FileStoreError ? e.kind : undefined;
      // r13-su2 (requirement 3): a store's Retry-After for the back-off of the automatic retries
      lastRetryAfterMs = e instanceof FileStoreError ? e.retryAfterMs : undefined;
      // r14-pw (E28 (3)): after a failed run the width limit of today
      set({ error: message, problem, cardsWide: false });
      // automatic runs only say what needs the person (key, login, full store …) – once, not on every run; offline and rate
      // limit stand only on the page and at the cloud sign
      const needsAction = problem !== undefined && ACTION_ERROR_KINDS.has(problem) && problem !== previousProblem;
      // r13-s3a (A7): an ended sign-in of an OAuth provider is renewed right from the toast
      const renewable = problem === 'auth' && isOAuthConnection(remote?.spec);
      if (!auto || e instanceof SyncKeyError || needsAction) local.toast(message, renewable ? { label: 'Verbindung erneuern', run: () => void renewFromToast() } : undefined);
      return { kind: 'failed', message };
    } finally {
      lastFinishedAt = deps.clock();
      lastRunStartedAt = runStartedAt;
      set({ running: false });
    }
  };

  /**
   * R13-S3A-B6: „Verbindung erneuern“ from the toast says how it ended when no connection came of it (app: cancelled in the
   * sign-in sheet, the check failed; web: not switched on) – as a toast; a failed run after it has toasted already.
   */
  const renewFromToast = async (): Promise<void> => {
    const r = await get().renewSignIn();
    if (r.kind === 'failed' && r.message !== get().error) deps.local.toast(r.message);
  };

  /** Höchstens ein Lauf zugleich: Läuft schon einer (z. B. automatisch während der Ordnerwahl), startet der neue danach. */
  const exclusive = (fn: () => Promise<SyncOutcome>): Promise<SyncOutcome> => {
    const prev = inflight;
    const p: Promise<SyncOutcome> = (prev ? prev.then(fn, fn) : fn()).finally(() => {
      if (inflight === p) inflight = undefined;
    });
    inflight = p;
    return p;
  };

  return {
    ...INITIAL,

    load() {
      if (loading) return loading;
      loading = (async () => {
        const { platform, local } = deps;
        const folderSwitch = platform.folderSwitch === true;
        set({ folderSwitch });
        evaluateAvailability();
        // r13-ad1 (AD-E10): the demo version reads no flag and restores no target – the page shows why
        if (deps.blocked?.()) {
          set({ blocked: true });
          return;
        }
        // r13-sic1: the switch from the flags (default off) before anything asks the folder module (G3)
        if (folderSwitch) {
          const on = (await local.readFlag(SYNC_FLAGS.icloudFolder)) === '1';
          platform.setFolderEnabled?.(on);
          set({ folderEnabled: on });
          evaluateAvailability();
        }
        if (!get().available) return;
        // r13-sic1 (G6): the first start's cleanup before flags and key store are read
        await prepareInstallation();
        const [name, status, deviceId, workspaceId] = await Promise.all([
          local.readFlag(SYNC_FLAGS.folderName),
          local.readFlag(SYNC_FLAGS.status),
          local.readFlag(SYNC_FLAGS.deviceId),
          local.readFlag(SYNC_FLAGS.workspaceId),
        ]);
        set({ folderName: name || folder?.name || undefined, status: parseStatus(status), deviceId: isDeviceId(deviceId) ? deviceId : get().deviceId, workspaceId: workspaceId || undefined });
        if (!folder) await restoreQuietly(name);
        // r13-sic1: switch off and no other target – a folder of before is not this session's (the flags keep it for the next „An“)
        if (folderSwitch && !get().folderEnabled && !folder) set({ folderName: undefined });
      })()
        .catch((e: unknown) => {
          set({ error: describeSyncError(e) });
        })
        .finally(() => {
          set({ loaded: true });
          loading = undefined;
        });
      return loading;
    },

    async setFolderEnabled(on) {
      const { platform, local } = deps;
      if (!platform.folderSwitch || deps.blocked?.()) return;
      // a run in flight ends first – it may still use the module
      if (inflight) await inflight.catch(() => undefined);
      try {
        await local.writeFlag(SYNC_FLAGS.icloudFolder, on ? '1' : '');
      } catch (e) {
        set({ error: describeSyncError(e) });
        return;
      }
      platform.setFolderEnabled?.(on);
      set({ folderEnabled: on, error: undefined });
      await get().refresh();
    },

    async refresh() {
      const { platform, local } = deps;
      if (!get().loaded || deps.blocked?.()) return;
      evaluateAvailability();
      if (!platform.folderSwitch) return;
      const folderTarget = folder !== undefined && remote === undefined;
      if (!get().folderAvailable) {
        // switch off (or no module): the folder target ends in this session, the module is not asked again (G3)
        if (folderTarget) folder = undefined;
        if (!folder) set({ connected: false, folderName: undefined, target: undefined, folderNotice: undefined, waiting: undefined, prompt: keptPrompt() });
        return;
      }
      if (folderTarget || inflight) return;
      try {
        await prepareInstallation();
        // the remembered folder wins over a saved HTTP connection (P-SIC1-1); an HTTP target of this session gives way
        if (remote) {
          const restored = await platform.restore(false);
          if (!restored) return;
          folder = restored;
          remote = undefined;
          setRemoteAssetFetch(undefined);
          set({ connected: true, folderName: restored.name, target: folderInfo(restored.name), folderNotice: restored.notice });
          await local.writeFlag(SYNC_FLAGS.folderName, restored.name);
          return;
        }
        const name = (await local.readFlag(SYNC_FLAGS.folderName)) || undefined;
        await restoreQuietly(name);
        if (!folder && name) set({ folderName: name });
      } catch (e) {
        set({ error: describeSyncError(e) });
      }
    },

    async pickFolder() {
      const { platform, local } = deps;
      if (deps.blocked?.()) return BLOCKED;
      let picked: SyncFolder | undefined;
      // r14-ko (KE5): from the closing of the dialog to the end of this pick's run the page says when the folder does not answer. A
      // later pick takes the watch over (an earlier one may still hang); without the platform's report (the app) nothing is watched
      const timer = retryTimer();
      const silence = folderSilence(
        (ms, fn) => {
          const handle = timer.set(fn, ms);
          return () => timer.clear(handle);
        },
        (folderSilent) => set({ folderSilent }),
      );
      const dialogClosed = () => {
        pickWatch?.end();
        pickWatch = silence;
        silence.chosen();
      };
      try {
        // r13-sic1 (G6): on iOS the first start's cleanup before the pick; the web has no marker – there the dialog stays the first await
        if (platform.installMarker) await prepareInstallation();
        picked = await platform.pick(dialogClosed); // erstes await: der Dialog braucht die Nutzergeste
      } catch (e) {
        silence.end();
        const message = describeSyncError(e);
        set({ error: message });
        local.toast(message);
        return { kind: 'failed', message };
      }
      if (!picked) {
        local.toast('Kein Ordner gewählt — es bleibt alles, wie es war');
        return { kind: 'skipped', reason: 'cancelled' };
      }
      const plain = picked;
      // watched only for this run: the calls go through as they are, afterwards the folder is the plain one again
      const chosen: SyncFolder = pickWatch === silence ? { ...plain, transport: watchedTransport(plain.transport, silence) } : plain;
      // Ab hier ein Lauf ohne Lücke: Kein automatischer Abgleich darf zwischen Ordnerwechsel und verworfener Basis fallen
      return exclusive(async () => {
        set({ running: true, choice: undefined, error: undefined, prompt: keptPrompt(), readOnly: false, waiting: undefined });
        try {
          // Die Basis gehört zum bisherigen Ordner, Sequenznummern sind je Ordner — auch ein Protokoll dieses Geräts im
          // gewählten Ordner kann eine ältere Historie sein. Der Abgleich beginnt von vorn: gleicher Stand ohne Frage.
          // Ausnahme: derselbe Ordner wie der gemerkte (sameAsRemembered, z. B. nach verlorener Berechtigung neu gewählt) —
          // die Basis bleibt; runWithBase prüft trotzdem, ob der Ordner dieses Gerät noch kennt.
          if (!chosen.sameAsRemembered) {
            // P-SR1-5: which workspace this device held before (the folder's name still stands in the flag)
            await rememberWorkspace();
            await local.writeFlag(SYNC_FLAGS.base, '');
          }
          await local.writeFlag(SYNC_FLAGS.folderName, chosen.name);
          // r13-s2: one target – a folder replaces an HTTP connection
          if (remote) {
            await deps.remote?.clear();
            remote = undefined;
          }
        } catch (e) {
          const message = describeSyncError(e);
          set({ error: message, running: false });
          local.toast(message);
          return { kind: 'failed', message };
        }
        folder = chosen;
        set({ connected: true, folderName: chosen.name, target: folderInfo(chosen.name), folderNotice: chosen.notice });
        return run(false);
      }).finally(() => {
        silence.end();
        if (folder === chosen) folder = plain;
      });
    },

    syncNow(options = {}) {
      const auto = !!options.auto || !!options.leaving;
      if (deps.blocked?.()) return Promise.resolve(BLOCKED);
      if (inflight) return inflight;
      const { platform, local, clock } = deps;
      if (!platform.isAvailable() && !deps.remote) {
        if (!auto) local.toast(unavailableText(platform.unavailableReason()));
        return Promise.resolve({ kind: 'skipped', reason: 'unavailable' });
      }
      if (!local.isReady()) return Promise.resolve({ kind: 'skipped', reason: 'not-ready' });
      // r13-s3a (A4): a return from a provider is processed first – its connect is the next run
      if (returnHolds > 0 || deps.returning?.()) return Promise.resolve({ kind: 'skipped', reason: 'oauth-return' });
      if (auto) {
        // leise: nur mit Zugriff aus load(), nicht während einer offenen Wahl, nicht öfter als alle 30 s
        if (!folder) return Promise.resolve({ kind: 'skipped', reason: 'no-folder' });
        if (get().choice) return Promise.resolve({ kind: 'skipped', reason: 'choice-pending' });
        const prompt = get().prompt?.kind;
        if (prompt === 'join' || prompt === 'foreign' || prompt === 'tampered' || prompt === 'create') return Promise.resolve({ kind: 'skipped', reason: 'prompt-pending' });
        // r13-su2 (AZ-5): after the one run when leaving, no access until the return
        if (!options.leaving && !inForeground()) return Promise.resolve({ kind: 'skipped', reason: 'background' });
        if (!options.leaving && !options.immediate && clock() - lastFinishedAt < AUTO_MIN_INTERVAL_MS) return Promise.resolve({ kind: 'skipped', reason: 'recent' });
      }
      const startedAt = clock();
      return exclusive(async () => {
        const outcome = await run(auto, undefined, false, !!options.quiet, !!options.leaving);
        afterRun(outcome, startedAt);
        return outcome;
      });
    },

    async resolveChoice(mode, options = {}) {
      if (deps.blocked?.()) return BLOCKED;
      if (inflight) await inflight;
      const choice = get().choice;
      if (!choice) return { kind: 'skipped', reason: 'no-choice' };
      // P-SR1-3: „Zusammenführen“ and „übernehmen“ never start while the run waits for the store (V-4)
      if (mode !== 'upload' && get().waiting) return { kind: 'skipped', reason: 'waiting' };
      // r13-sr1 requirement 6 (ADR 0008): this device's data set is replaced or merged – first a backup with its reason
      if (mode !== 'upload' && !options.withoutBackup && deps.backup) {
        const saved = await deps.backup(mode === 'merge' ? 'vor-zusammenfuehren' : 'vor-uebernehmen').catch((e: unknown): SyncBackupOutcome => ({ ok: false, reason: errorMessage(e) }));
        if (!saved.ok) return { kind: 'skipped', reason: 'backup-failed', message: saved.reason };
      }
      set({ choice: undefined });
      // Die Wahl galt dem Bestand beim Fragen (Anzahlen im Abschnitt): nach „Alles löschen“, Import oder Testdaten neu fragen
      const stale = rebuiltSince(choiceEpoch);
      const outcome = await exclusive(() => run(false, stale ? undefined : mode));
      // a way that failed wrote nothing (offline, too many columns for „Zusammenführen“) – the choice stays to be tried again
      if (outcome.kind === 'failed' && !stale && !get().choice) set({ choice });
      // r13-sr1 requirement 3: pictures the replaced data set showed no longer hold their `blob:` addresses
      if (outcome.kind === 'synced' && mode !== 'upload') void releaseUnusedAssetUrls().catch(() => undefined);
      return outcome;
    },

    async refreshChoice() {
      const choice = get().choice;
      if (!choice) return { kind: 'skipped', reason: 'no-choice' };
      const data = await deps.local.read();
      // the import is a change of this device's own, not sent yet (a mass removal then preselects „Zusammenführen“ too)
      const preset = firstSyncPreset({ previousWorkspace: choice.previous !== undefined, ownData: hasOwnData(data), massRemoval: choice.reason === 'mass-removal', pendingChanges: true });
      const next: FirstSyncChoice = { ...choice, local: countsOf(data), preset };
      // still the same question (no run asked anew meanwhile)
      if (get().choice === choice) set({ choice: next });
      return { kind: 'choice', choice: next };
    },

    cancelChoice() {
      set({ choice: undefined });
    },

    async submitRecoveryKey(input) {
      if (deps.blocked?.()) return BLOCKED;
      if (inflight) await inflight;
      if (get().prompt?.kind !== 'join') return { kind: 'skipped', reason: 'no-prompt' };
      const target = folder;
      if (!target) return { kind: 'skipped', reason: 'no-folder' };
      return exclusive(async () => {
        set({ running: true, error: undefined });
        try {
          const state = await inspectTarget(target.transport);
          if (state.kind === 'workspace' && state.manifest.encryption) {
            const r = await unlockWorkspace(deps.crypto, state.manifest, input);
            if (!r.ok) {
              // nichts geschrieben, nichts gebunden: die Rückfrage bleibt mit der Meldung am Feld
              set({ prompt: { kind: 'join', error: r.message }, running: false });
              return { kind: 'failed', message: r.message };
            }
            await keepKey(state.manifest.workspaceId, r.key);
            await bindTo(state.manifest, r.key.keyId);
            const parsed = parseRecoveryKey(input);
            if (parsed.ok) await keepRecovery(state.manifest.workspaceId, formatRecoveryKey(parsed.bytes));
          }
        } catch (e) {
          const message = describeSyncError(e);
          set({ prompt: { kind: 'join', error: message }, running: false });
          return { kind: 'failed', message };
        }
        // geändertes Ziel (kein verschlüsseltes Manifest mehr): der Lauf bindet neu und fragt, was nötig ist
        set({ prompt: undefined });
        return run(false);
      });
    },

    async reconnectWorkspace() {
      if (deps.blocked?.()) return BLOCKED;
      if (inflight) await inflight;
      if (get().prompt?.kind !== 'foreign') return { kind: 'skipped', reason: 'no-prompt' };
      return exclusive(async () => {
        try {
          await clearBinding();
        } catch (e) {
          const message = describeSyncError(e);
          set({ error: message });
          return { kind: 'failed', message };
        }
        set({ prompt: undefined, choice: undefined });
        return run(false);
      });
    },

    dismissPrompt() {
      set({ prompt: undefined });
    },

    async confirmCreate() {
      if (deps.blocked?.()) return BLOCKED;
      if (inflight) await inflight;
      if (get().prompt?.kind !== 'create') return { kind: 'skipped', reason: 'no-prompt' };
      set({ prompt: undefined });
      return exclusive(() => run(false, undefined, true));
    },

    keepWaiting() {
      const w = get().waiting;
      if (w) set({ waiting: { ...w, since: deps.clock(), long: false } });
    },

    async skipWaitingDevice(deviceId) {
      if (deps.blocked?.()) return BLOCKED;
      if (inflight) await inflight;
      const memory = await readWaitMemory();
      const kept = memory[deviceId];
      if (!kept || !get().waiting?.devices?.some((d) => d.deviceId === deviceId)) return { kind: 'skipped', reason: 'no-choice' };
      await deps.local.writeFlag(SYNC_FLAGS.waitMemory, JSON.stringify({ ...memory, [deviceId]: { ...kept, skip: true } }));
      set({ waiting: undefined });
      return exclusive(() => run(false));
    },

    async uploadAnyway() {
      if (deps.blocked?.()) return BLOCKED;
      if (inflight) await inflight;
      if (!get().waiting?.canUpload) return { kind: 'skipped', reason: 'no-choice' };
      return exclusive(() => run(false, 'anyway'));
    },

    async uploadReplacement() {
      if (deps.blocked?.()) return BLOCKED;
      if (inflight) await inflight;
      const { platform } = deps;
      if (!platform.isAvailable() && !deps.remote) return { kind: 'skipped', reason: 'unavailable' };
      set({ choice: undefined });
      return exclusive(() => run(false, 'upload'));
    },

    async forgetFolder() {
      await get().disconnect();
    },

    connect(input, options = {}) {
      return attach(input, options, false);
    },

    renew(input, options = {}) {
      return attach(input, options, true);
    },

    async signIn(provider, options = {}) {
      if (deps.blocked?.()) return BLOCKED;
      const start = deps.signIn;
      if (!start || !deps.remote) return { kind: 'skipped', reason: 'unavailable' };
      const purpose = options.purpose ?? 'connect';
      const r = await start(provider, purpose, options.returnTo ?? '/sync', {
        ...(options.prompt ? { prompt: options.prompt } : {}),
        ...(options.loginHint ? { loginHint: options.loginHint } : {}),
        beforeLeave: () => get().prepareToLeave(),
      });
      if (r.kind === 'spec') return r.purpose === 'renew' ? get().renew(r.spec) : get().connect(r.spec);
      if (r.kind === 'started') return { kind: 'skipped', reason: 'signing-in' };
      return { kind: 'failed', message: r.kind === 'cancelled' ? r.message || OAUTH_CANCELLED_TEXT : r.message };
    },

    async renewSignIn(returnTo) {
      const spec = remote?.spec ?? (await deps.remote?.load().catch(() => undefined));
      if (!isOAuthConnection(spec)) return { kind: 'skipped', reason: 'no-folder' };
      // A7: Microsoft in the browser (a sign-in time is kept) first without input, with the account as hint; r13-s3b (B2):
      // Google with the account as hint (one tap, back on the same route)
      const cfg = oauthProvider(spec.provider);
      const silent = spec.signedInAt !== undefined && cfg?.spaRefreshLifetimeMs !== undefined;
      const hint = (silent || cfg?.renewWithHint === true) && spec.account ? spec.account : undefined;
      return get().signIn(spec.provider, {
        purpose: 'renew',
        returnTo: returnTo ?? deps.route?.() ?? '/sync',
        ...(silent ? { prompt: 'none' as const } : {}),
        ...(hint ? { loginHint: hint } : {}),
      });
    },

    async disconnect(options = {}) {
      // in step with the runs: a run meanwhile would write back the base of the forgotten target
      return exclusive(async () => {
        const { platform, local } = deps;
        const wasRemote = remote;
        const deleteCloud = !!options.deleteCloud;
        try {
          const workspaceId = (await local.readFlag(SYNC_FLAGS.workspaceId)) || undefined;
          if (deleteCloud) {
            if (!wasRemote) throw new Error('Im Ordner löschst du die Dateien selbst (Datei-Explorer).');
            set({ running: true, error: undefined });
            await deleteWorkspaceFiles(wasRemote.store);
          }
          // A7: the provider's revocation where it goes without a secret – a short try, never a reason to stay connected
          if (wasRemote?.store.revoke) await withTimeout(wasRemote.store.revoke(), deps.revokeTimeoutMs ?? REVOKE_TIMEOUT_MS);
          await deps.remote?.clear();
          await platform.forget();
          folder = undefined;
          remote = undefined;
          setRemoteAssetFetch(undefined);
          // device id and clock stay; base and binding to the workspace belong to the target and go with it. The key stays in
          // the key store (the same target binds again quietly) – unless the cloud data are deleted. P-SR1-5: which workspace it was
          await rememberWorkspace();
          await clearBinding();
          await local.writeFlag(SYNC_FLAGS.folderName, '');
          await local.writeFlag(SYNC_FLAGS.status, '');
          if (deleteCloud && workspaceId) {
            sessionKeys.delete(workspaceId);
            await deps.keys.remove(workspaceId).catch(() => undefined);
            await deps.keys.removeSecret(recoverySecretName(workspaceId)).catch(() => undefined);
          }
          set({
            connected: false,
            folderName: undefined,
            target: undefined,
            status: undefined,
            choice: undefined,
            error: undefined,
            problem: undefined,
            devices: undefined,
            unreadableDevices: undefined,
            prompt: keptPrompt(),
            readOnly: false,
            encrypted: undefined,
            running: false,
            waiting: undefined,
            folderNotice: undefined,
          });
          local.toast(
            (!wasRemote
              ? 'Sync-Ordner vergessen — der Bestand auf diesem Gerät bleibt'
              : deleteCloud
                ? 'Getrennt und die Daten in der Cloud gelöscht — der Bestand auf diesem Gerät bleibt'
                : 'Getrennt — die Daten in der Cloud bleiben, der Bestand auf diesem Gerät auch') +
              // Microsoft has no revocation without a secret: the access goes on the account page (A7)
              (wasRemote?.spec.provider === 'onedrive' ? `. Den Zugriff von ${APP_NAME} entziehst du bei Bedarf in deinem Microsoft-Konto (account.live.com/consent/Manage).` : '') +
              // r13-s3b (B3): Google's hidden app data stay – where the person can delete them herself
              (wasRemote?.spec.provider === 'gdrive' && !deleteCloud ? `. ${GDRIVE_HIDDEN_DATA_TEXT}` : ''),
          );
          return { kind: 'skipped', reason: 'no-folder' };
        } catch (e) {
          const message = describeSyncError(e);
          set({ error: message, running: false, ...(e instanceof FileStoreError ? { problem: e.kind } : {}) });
          local.toast(deleteCloud ? `Löschen nicht vollständig: ${message}` : message);
          return { kind: 'failed', message };
        }
      });
    },

    async recoveryCode() {
      const shown = get().prompt;
      if (shown?.kind === 'recovery-key') return shown.code;
      const workspaceId = (await deps.local.readFlag(SYNC_FLAGS.workspaceId).catch(() => undefined)) || undefined;
      if (!workspaceId) return undefined;
      return (await deps.keys.getSecret(recoverySecretName(workspaceId)).catch(() => undefined)) || undefined;
    },

    renewalInput() {
      return remote ? inputOf(remote.spec) : undefined;
    },

    async prepareToLeave() {
      if (typeof document !== 'undefined') (document.activeElement as { blur?: () => void } | null)?.blur?.();
      await deps.local.settled?.();
      if (inflight) await inflight.catch(() => undefined);
    },
  };
});

/**
 * r14-pw (E28 (3)): whether this device writes pinboard cards up to the read limit now – without a sync target at once (once the
 * flags are read), with one only after a run that showed every active device reading wide cards (cardsWide). The write limit of a
 * kind: cardWriteMaxWidth(kind, selectCardsWide(state)).
 */
export function selectCardsWide(s: Pick<SyncStoreState, 'loaded' | 'folderName' | 'cardsWide'>): boolean {
  return writesWideCards({ loaded: s.loaded, syncTarget: !!s.folderName, afterRun: s.cardsWide });
}

// r14-pw: another target (connected, forgotten, switched) never inherits the answer of the one before – until its first run
useSyncStore.subscribe((s, before) => {
  if (s.folderName !== before.folderName && s.cardsWide) useSyncStore.setState({ cardsWide: false });
});

// r14-pw: the pinboard's store actions (resize, copy, „Als Aufgabe anlegen …“) read the limit here (canvasSlice cannot import this
// store: it imports the app store)
provideCardsWide(() => selectCardsWide(useSyncStore.getState()));

/**
 * r14-pw (Abnahme (e)): the test way of the store – puts it where a run with these device files would leave it: the target's name
 * (undefined = none), the flags read, and cardsWide from devicesReadWide with `now` (the same rule as after a run). The web's
 * `window.__appSyncWidth` (src/ui/canvas/cardWidthLimit.ts, while the measurement is on) calls it for the specs.
 */
export function setSyncWidthForTests(state: { folderName: string | undefined; devices?: readonly Pick<DeviceFile, 'deviceId' | 'appVersion' | 'lastSyncAt'>[]; unreadable?: readonly string[] }, now: number): void {
  useSyncStore.setState({ loaded: true, folderName: state.folderName });
  const seen = { devices: state.devices ?? [], unreadable: state.unreadable ?? [] };
  useSyncStore.setState({ cardsWide: devicesReadWide(seen, now, useSyncStore.getState().deviceId) });
}

/**
 * r13-s3a (A4): the route /oauth holds the runs while it exchanges the code and connects – not even the start run of the app
 * comes between. Returns the release.
 */
export function holdRunsForOAuthReturn(): () => void {
  returnHolds++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    returnHolds = Math.max(0, returnHolds - 1);
  };
}

/** The parts of the app store a local change touches (documents through their index and links). */
type ChangeWatched = Pick<AppStoreSnapshot, 'items' | 'columns' | 'timeRanges' | 'settings' | 'canvases' | 'canvasCards' | 'docIndex' | 'docLinks'>;
type AppStoreSnapshot = ReturnType<typeof useAppStore.getState>;

const locallyChanged = (a: ChangeWatched, b: ChangeWatched) =>
  a.items !== b.items ||
  a.columns !== b.columns ||
  a.timeRanges !== b.timeRanges ||
  a.settings !== b.settings ||
  a.canvases !== b.canvases ||
  a.canvasCards !== b.canvasCards ||
  a.docIndex !== b.docIndex ||
  a.docLinks !== b.docLinks;

export interface ChangeTimer {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const GLOBAL_TIMER: ChangeTimer = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

/**
 * An import while a sync target is set up (Los S final round): before „Zusammenführen“ one run fetches what the other devices
 * changed, so the younger change wins against the file – not only against this device's state (R13-S1B-H1 a); after „Ersetzen“
 * the imported data set replaces the target's on every device, as the second question said („Diesen Stand hochladen“,
 * R13-S5-B1). r13-sr1 (R13-S-REST b): every other kind is sent right after (one quiet run) – a ZIP merged at a connected device
 * reaches every device; while the first-sync choice waits there is no run (it would only ask again): the import stays on this
 * device and the choice follows it (refreshChoice – „Zusammenführen“ then brings it everywhere). `upload` is the outcome of the
 * run after (or the waiting choice). Requirement 3: `blob:` addresses of pictures the import left unused are freed.
 */
export async function importWithSync<T>(kind: 'merge' | 'replace' | 'copy' | 'markdown', apply: () => Promise<T>): Promise<{ result: T; upload?: SyncOutcome }> {
  const sync = () => useSyncStore.getState();
  const connected = () => !!sync().folderName;
  if (kind === 'merge' && connected() && !sync().choice) await sync().syncNow({ quiet: true }).catch(() => undefined);
  const result = await apply();
  void releaseUnusedAssetUrls().catch(() => undefined);
  if (!connected()) return { result };
  if (kind === 'replace') return { result, upload: await sync().uploadReplacement() };
  if (sync().choice) return { result, upload: await sync().refreshChoice() };
  return { result, upload: await sync().syncNow({ quiet: true }) };
}

/**
 * r13-s2 requirement 7: a run CHANGE_DEBOUNCE_MS after the last local change – a burst of changes makes one run – and never
 * within AUTO_MIN_INTERVAL_MS of the last run (changeRunDelay; the run waits instead of being dropped). Changes the sync applies
 * itself and changes while nothing is connected start nothing; a run in flight lets the change go with the next one after it.
 * r13-su2 (requirement 2): the throttle holds only between the runs of a series of changes – the first run of a series runs 5 s
 * after its last change, whatever ran before (R13-SU2-B1: a series has run once a run that started after its first change
 * finished); every change is noted until a run sent it (unsent, syncOnLeave). Returns the stop function (useSyncAutoRun mounts it
 * once at the root).
 */
export function watchLocalChanges(timer: ChangeTimer = GLOBAL_TIMER): () => void {
  let handle: unknown;
  let lastChangeAt = Number.NEGATIVE_INFINITY;
  /** R13-SU2-B1: the first change of the current series (after SERIES_GAP_MS without a change). */
  let seriesStartedAt = Number.NEGATIVE_INFINITY;
  const schedule = (ms: number) => {
    if (handle !== undefined) timer.clear(handle);
    handle = timer.set(fire, ms);
  };
  function fire() {
    handle = undefined;
    const now = deps.clock();
    if (inflight || useSyncStore.getState().running) return schedule(changeRunDelay(now, now, seriesStartedAt, lastRun()));
    // R13-S2-B1: a run of this series that ended after this timer was set (the change came while it ran, after it had read the
    // local state) restarts the throttle – plan again for its end instead of letting syncNow drop the run as „recent“
    if (seriesRan(seriesStartedAt, lastRun()) && now - lastFinishedAt < AUTO_MIN_INTERVAL_MS) return schedule(changeRunDelay(now, lastChangeAt, seriesStartedAt, lastRun()));
    void useSyncStore.getState().syncNow({ auto: true, immediate: true });
  }
  const unsubscribe = useAppStore.subscribe((now, before) => {
    if (!locallyChanged(now, before) || applying > 0 || !useSyncStore.getState().folderName) return;
    const at = deps.clock();
    seriesStartedAt = seriesStartOf(at, lastChangeAt, seriesStartedAt);
    lastChangeAt = at;
    noteLocalChange(at);
    schedule(changeRunDelay(at, at, seriesStartedAt, lastRun()));
  });
  return () => {
    unsubscribe();
    if (handle !== undefined) timer.clear(handle);
    handle = undefined;
  };
}

/**
 * r13-sic1 (architecture „Hintergrund“): the app leaves the foreground – a last run under the system's grace (beginBackgroundTask,
 * iOS folder only; the upload after it is iCloud's). A run in flight is waited for first. The grace ends in any case; every call
 * of the module ends within FOLDER_LIMIT_MS. r13-su2 (requirement 2, AZ-5): for every target (the folder in the browser, a store
 * over HTTP), only when changes wait (changesWait), lines only (never the own snapshot) – exactly one run; afterwards automatic
 * runs wait for the return (syncNow skips them in the background). Nothing without a target or with the switch off (G3).
 */
export async function syncOnLeave(): Promise<SyncOutcome | undefined> {
  if (!folder || (!remote && !deps.platform.isAvailable()) || deps.blocked?.()) return undefined;
  if (inflight) await inflight.catch(() => undefined);
  if (!(await changesWait())) return undefined;
  clearRetry();
  const grace = remote ? undefined : deps.platform.backgroundGrace;
  if (grace) await grace(true).catch(() => undefined);
  try {
    return await useSyncStore.getState().syncNow({ leaving: true });
  } finally {
    if (grace) await grace(false).catch(() => undefined);
  }
}

/**
 * r13-su2 (requirement 3, AZ-4): back in the foreground – the back-off of a store over HTTP is over, the folder's availability is
 * evaluated again (refresh) and a run follows at once, without the throttle (at most 10 s to the run).
 */
export async function syncOnReturn(): Promise<SyncOutcome> {
  backoffAttempt = 0;
  backoffUntil = 0;
  clearRetry();
  const sync = useSyncStore.getState();
  await sync.refresh().catch(() => undefined);
  return useSyncStore.getState().syncNow({ auto: true, immediate: true });
}

/** r13-su2 (requirement 3): the network is back (web: the event `online`) – the back-off is over, a run at once. */
export function syncOnOnline(): Promise<SyncOutcome> {
  backoffAttempt = 0;
  backoffUntil = 0;
  clearRetry();
  return useSyncStore.getState().syncNow({ auto: true, immediate: true });
}

export type RemotePollOutcome = 'off' | 'background' | 'busy' | 'unchanged' | 'run' | 'failed' | 'offline' | 'backoff';

/**
 * r13-s3a (A10): one change query of the connected store. Only in the foreground, never during a return from a provider. An
 * error that needs the person (an ended sign-in) starts one quiet run, which reports it once; offline and the like wait for the
 * next query. r13-su2 (P-SU2-3, requirement 1): also the folder (iOS: folderStore.changes, web: fsaTransport) – no HTTP
 * connection needed; a found change runs at once, without the throttle; a run in flight → right after it (the folder waits for
 * it and asks then; a store over HTTP is not asked during a run, as before). No query offline or during the back-off.
 */
export async function pollRemoteChanges(_timer: ChangeTimer = GLOBAL_TIMER): Promise<RemotePollOutcome> {
  const t = folder?.transport;
  if (!isPollable(t) || !t.canPoll()) return 'off';
  if (!inForeground()) return 'background';
  if (deps.online && !deps.online()) return 'offline';
  if (remote && deps.clock() < backoffUntil) return 'backoff';
  if (returnHolds > 0 || deps.returning?.()) return 'busy';
  if (remote && (inflight || useSyncStore.getState().running)) return 'busy';
  if (inflight) {
    await inflight.catch(() => undefined);
    // R13-SU2-B4 (AZ-5): the app may have left the foreground while that run went on – then nothing until the return
    if (!inForeground()) return 'background';
  }
  let changed: boolean;
  try {
    changed = (await t.pollChanges()).changed;
  } catch (e) {
    if (e instanceof FileStoreError && ACTION_ERROR_KINDS.has(e.kind)) void useSyncStore.getState().syncNow({ auto: true });
    return 'failed';
  }
  if (!changed) return 'unchanged';
  const go = () => void useSyncStore.getState().syncNow({ auto: true, immediate: true });
  if (inflight) void inflight.finally(go);
  else go();
  return 'run';
}

/**
 * r13-s3a (A10): asks the connected store what changed (pollRemoteChanges) – only where the store can say it (OneDrive, Dropbox;
 * r13-su2: the folder too), only in the foreground: a store over HTTP every REMOTE_POLL_MS, a folder every FOLDER_POLL_MS (a
 * local listing costs no network). Returns the stop function (useSyncAutoRun mounts it once at the root).
 */
export function watchRemoteChanges(timer: ChangeTimer = GLOBAL_TIMER): () => void {
  let handle: unknown;
  let stopped = false;
  const schedule = () => {
    if (stopped) return;
    handle = timer.set(
      () => {
        handle = undefined;
        void pollRemoteChanges(timer).finally(schedule);
      },
      remote ? REMOTE_POLL_MS : FOLDER_POLL_MS,
    );
  };
  schedule();
  return () => {
    stopped = true;
    if (handle !== undefined) timer.clear(handle);
    handle = undefined;
  };
}

/** Abhängigkeiten tauschen (Tests, später der native Easy Mode); nicht gesetzte bleiben. */
export function configureSync(next: Partial<SyncDeps>): void {
  deps = { ...deps, ...next };
}

/** Nur für Tests: Standard-Abhängigkeiten, kein Ordner, kein laufender Abgleich, kein Halt, Anfangszustand. */
export function resetSyncForTests(next: Partial<SyncDeps> = {}): void {
  // r13-su2: no retry of the previous test outlives it
  clearRetry();
  pendingChanges = [];
  unsentFromBase = 0;
  unsentAsk++;
  waitAttempt = 0;
  backoffAttempt = 0;
  backoffUntil = 0;
  lastRetryAfterMs = undefined;
  // r13-sr1: no backup unless the test gives one (the app's needs the platform's backup store)
  deps = { ...DEFAULT_DEPS, backup: undefined, ...next };
  folder = undefined;
  pickWatch?.end();
  pickWatch = undefined;
  remote = undefined;
  setRemoteAssetFetch(undefined);
  inflight = undefined;
  loading = undefined;
  returnHolds = 0;
  lastFinishedAt = Number.NEGATIVE_INFINITY;
  lastRunStartedAt = Number.NEGATIVE_INFINITY;
  applying = 0;
  sessionClock = undefined;
  choiceEpoch = undefined;
  installChecked = undefined;
  sessionKeys.clear();
  liftHold?.();
  dropHolds();
  useSyncStore.setState({ ...INITIAL });
}
