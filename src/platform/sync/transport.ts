// Sync folder in the app (r13-sic1, architecture „iCloud-Ordner“ layer 3): on iOS the folder module modules/shoji-folder – a folder
// in iCloud Drive (or on this device) picked in the Files app and kept by a bookmark, read and written over folderTransport
// (core/sync/folderStore.ts). Only with the switch „iCloud-Ordner (Vorschau)“ on (R3-E4, syncStore keeps it in the flag
// sync.icloudFolder and hands it in with setSyncFolderEnabled): off, the module is neither loaded nor asked (G3). On Android and
// in a build without the module (fallback b of R3-E4) the folder is not available. The answers are those of transport.web.ts
// (SyncFolder with sameAsRemembered); a folder outside iCloud Drive carries the note FOLDER_LOCAL_TEXT. No call waits longer than
// FOLDER_LIMIT_MS (folderCall); the module's errors come as FolderStoreError with their code (denied, notFound → pick again).

import { Platform } from 'react-native';

import { FOLDER_LOCAL_TEXT, folderCall, type FolderInfo, type FolderPort, type FolderStoreOptions, folderStoreError, type FolderTimer, folderTransport } from '@/core/sync/folderStore';
import type { LockManagerLike } from '@/core/sync/tabLock';

import { loadFolderModule } from '../../../modules';
import { SYNC_FOLDER_MISSING, SYNC_UNAVAILABLE_NATIVE, type SyncFolder, SyncUnavailableError } from './types';

/** The platform has the switch „iCloud-Ordner (Vorschau)“ (iOS). */
export const syncFolderSwitch = Platform.OS === 'ios';

let enabled = false;

/** The switch's state (syncStore, flag sync.icloudFolder); off = the module is never loaded nor asked. */
export function setSyncFolderEnabled(on: boolean): void {
  enabled = on;
}

/** The module – only with the switch on (G3); null without it in the build. */
const folderModule = (): FolderPort | null => (syncFolderSwitch && enabled ? loadFolderModule() : null);

const after: FolderTimer = (ms, fn) => {
  const handle = setTimeout(fn, ms);
  return () => clearTimeout(handle);
};

/** Options of the calls outside a store (picking, restoring, the marker): the label of the messages and the timer. */
const ACCESS: FolderStoreOptions = { label: 'Der Sync-Ordner', after };

/** A picked or restored folder as the sync's target; the label names iCloud Drive or the folder in messages. */
function target(port: FolderPort, info: FolderInfo): SyncFolder {
  return {
    name: info.name,
    transport: folderTransport(port, info.handle, { label: info.inICloud ? 'iCloud Drive' : 'Der Ordner', after }),
    sameAsRemembered: info.sameAsRemembered,
    ...(info.inICloud ? {} : { notice: FOLDER_LOCAL_TEXT }),
  };
}

export function isSyncFolderAvailable(): boolean {
  return folderModule() !== null;
}

export function syncUnavailableReason(): string | undefined {
  if (!syncFolderSwitch || !enabled) return SYNC_UNAVAILABLE_NATIVE;
  return loadFolderModule() ? undefined : SYNC_FOLDER_MISSING;
}

/**
 * The folder picker (only from a tap); `undefined` = cancelled. The folder is remembered (bookmark) for restoreSyncFolder. The web's
 * report that the dialog closed (r14-ko, KE5) has no place here: the module limits every call after the pick and says so itself.
 */
export async function pickSyncFolder(_dialogClosed?: () => void): Promise<SyncFolder | undefined> {
  const port = folderModule();
  if (!port) throw new SyncUnavailableError(syncUnavailableReason() ?? SYNC_UNAVAILABLE_NATIVE);
  let info: FolderInfo | null;
  try {
    // no limit: the person picks as long as she likes – the module limits the file work after the pick (access lane)
    info = await port.pickFolder(true);
  } catch (e) {
    throw folderStoreError(e, ACCESS.label, '/', 'waiting');
  }
  return info ? target(port, info) : undefined;
}

/**
 * The remembered folder (bookmark resolved, access started; a stale bookmark renewed by the module). `undefined` without one or
 * with the switch off; a withdrawn right or a folder that is gone come as FolderStoreError ('denied', 'notFound': pick again).
 * The parameter is the web's (a permission prompt) – iOS asks nothing here.
 */
export async function restoreSyncFolder(_requestPermission = false): Promise<SyncFolder | undefined> {
  const port = folderModule();
  if (!port) return undefined;
  const info = await folderCall(() => port.restoreFolder(), ACCESS, '/', 'waiting');
  return info ? target(port, info) : undefined;
}

/** Forgets the remembered folder (bookmark deleted, access ended); with the switch off nothing to ask (G3). */
export async function forgetSyncFolder(): Promise<void> {
  const port = folderModule();
  if (port) await folderCall(() => port.forgetFolder(), ACCESS, '/', 'offline');
}

/** SIC1 requirement 4: whether this installation's marker was there (Application Support, no backup); `create` sets it. */
export async function syncInstallMarker(create: boolean): Promise<boolean> {
  const port = folderModule();
  if (!port) throw new SyncUnavailableError(syncUnavailableReason() ?? SYNC_UNAVAILABLE_NATIVE);
  return folderCall(() => port.installMarker(create), ACCESS, '/', 'offline');
}

/**
 * r13-sip (P-SIP-1): the module for the probe on the page „Sync & Geräte“ – only with the switch on, like every call here (G2 of
 * SIP); null otherwise and without the module. The probe picks its folder without remembering and never touches the sync's.
 */
export function probeFolderPort(): FolderPort | null {
  return folderModule();
}

/** r13-sic2 (P-SIC2-3): the app has no tabs – every run may go (no lock). */
export function syncTabLocks(): LockManagerLike | undefined {
  return undefined;
}

/** A last run when the app leaves the foreground: start and end of the grace (beginBackgroundTask); on no queue of the module. */
export async function syncFolderGrace(start: boolean): Promise<void> {
  const port = folderModule();
  if (port) await folderCall(() => port.backgroundGrace(start), ACCESS, '/', 'offline');
}
