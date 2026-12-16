// Sync-Ordner (Plan §8.2): gemeinsame Typen der Varianten transport.web.ts (File System Access API) und transport.ts (nativ: das
// Ordner-Modul unter iOS, r13-sic1).

import type { WorkspaceKey } from '@/core/sync/aesGcm';
import type { ConnectionSpec, OpenedStore } from '@/core/sync/connections';
import type { SyncTransport } from '@/core/sync/transport';

/** Ein gewählter Ordner: Anzeigename + Transport für runSync. */
export interface SyncFolder {
  name: string;
  transport: SyncTransport;
  /**
   * Nur aus pickSyncFolder: der gewählte Ordner ist derselbe wie der gemerkte (Web: FileSystemHandle.isSameEntry), etwa
   * nach verlorener Berechtigung neu gewählt. Dann bleibt die Basis des Abgleichs gültig (syncStore.pickFolder).
   */
  sameAsRemembered?: boolean;
  /** r13-sic1: a note on the place the page shows under it – iOS: the folder lies outside iCloud Drive (FOLDER_LOCAL_TEXT). */
  notice?: string;
}

/** Sync-Ordner ist auf dieser Plattform nicht verfügbar; die Meldung ist für die Anzeige gedacht. */
export class SyncUnavailableError extends Error {
  readonly code = 'unavailable';

  constructor(message: string) {
    super(message);
    this.name = 'SyncUnavailableError';
  }
}

export const SYNC_UNAVAILABLE_WEB =
  'Ordner-Sync braucht die File System Access API (Chrome, Edge oder Opera am Desktop). In Safari und Firefox bleibt Export/Import (Konzept §14).';

/** r13-sic1: natively the folder is the iOS folder module, only with the switch „iCloud-Ordner“ on (R3-E4). */
export const SYNC_UNAVAILABLE_NATIVE = 'Sync-Ordner nativ nur unter iOS über das Ordner-Modul und den Schalter „iCloud-Ordner“ (R3-E4).';
/** r13-sic1: a build without the module (fallback b of R3-E4). */
export const SYNC_FOLDER_MISSING = 'Ordner-Modul nicht im Bau (Rückfall b von R3-E4).';

/**
 * Key storage on this device (r13-s1 requirement 8): the data key per workspace – web in its own IndexedDB KEY_DB_NAME
 * (never in DB_NAME, never in a backup, export or flags), natively in the keychain/keystore via expo-secure-store.
 */
export interface SyncKeyStore {
  get(workspaceId: string): Promise<WorkspaceKey | undefined>;
  put(workspaceId: string, key: WorkspaceKey): Promise<void>;
  remove(workspaceId: string): Promise<void>;
  /**
   * r13-s2 requirement 4: other secrets in the same store – the connection with its credentials (SECRET_CONNECTION) and the
   * recovery key per workspace (recoverySecretName), so „Gerät hinzufügen“ can show it at any time. Names [a-z0-9.-].
   */
  getSecret(name: string): Promise<string | undefined>;
  putSecret(name: string, value: string): Promise<void>;
  removeSecret(name: string): Promise<void>;
  /**
   * r13-sic1 requirement 4 (natively): the cleanup at the first start of an installation – deletes every entry of this store an
   * earlier installation left (the connection, the keys and recovery keys of `workspaceIds` and whatever it registered); from
   * then on only entries written by this installation read. Absent where nothing outlives the app (web: IndexedDB).
   */
  discardEarlier?(workspaceIds: readonly string[]): Promise<void>;
  /**
   * R13-RB1-B2 (natively): what an installation before 1.0 left under the old prefix goes at every start, whatever the install
   * marker says (1.0 installed over the probe app keeps the marker, so discardEarlier never runs) – one read of the old registry,
   * nothing to do once it is gone.
   */
  discardLegacy?(): Promise<void>;
}

/** Secret name of this device's connection (provider, place, credentials). Stored name (S-E4). */
export const SECRET_CONNECTION = 'connection';
/** Secret name of a workspace's recovery key. Stored name (S-E4). */
export const RECOVERY_SECRET_PREFIX = 'recovery.';
export const recoverySecretName = (workspaceId: string) => `${RECOVERY_SECRET_PREFIX}${workspaceId}`;

/** What this device says about itself in `devices/<id>.json` (besides id, schema version and time). */
export interface SyncDeviceDescription {
  name: string;
  platform: string;
  appVersion: string;
}

/**
 * HTTP connections of this device (r13-s2 requirement 4): the saved connection (with its credentials, only in the key store),
 * the store of a provider and the browser's persistence request. syncStore uses it; tests hand in their own.
 */
export interface RemotePort {
  /** The connection saved on this device; undefined without one (or when the key store is not readable). */
  load(): Promise<ConnectionSpec | undefined>;
  save(spec: ConnectionSpec): Promise<void>;
  clear(): Promise<void>;
  /** The store of a connection (with retries for rate limits and busy servers). */
  open(spec: ConnectionSpec): OpenedStore;
  /** Web: navigator.storage.persist() at the first connection (requirement 8); natively nothing. */
  persist(): Promise<void>;
}
