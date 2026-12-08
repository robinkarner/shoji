// Sync-Ordner (Plan §4.1, §8.2): `./transport` löst Metro je Plattform auf — transport.web.ts (File System Access API,
// Chromium-Desktop) bzw. transport.ts (iOS: Ordner-Modul modules/shoji-folder hinter dem Schalter „iCloud-Ordner“, r13-sic1); ebenso `./keyStore` (IndexedDB
// KEY_DB_NAME bzw. expo-secure-store, r13-s1) und `./device` (Angaben für devices/<id>.json). `./crypto` (AES-GCM über
// expo-crypto) gilt für beide. r13-s2: `./http` (fetch, persist, Safari's 7-day rule per platform) and `./remote` (HTTP
// connections: GitHub, WebDAV – the same on every platform). r13-s3a: `./oauth` (sign-in: web redirect in the same tab,
// natively expo-web-browser), `./oauthClients` (client ids, empty in the repo) and `./foreground` (tab visible, app active).
// Only the platform parts live here; the sync itself (runSync, diffSyncData, …) is imported straight from its module in '@/core/sync/'.

export { expoCryptoPort } from './crypto';
export { describeDevice } from './device';
export { safariDeletesStorage } from './http';
export { syncKeyStore } from './keyStore';
export { isForeground } from './foreground';
export { beginSignIn, completeSignIn, currentRoute, oauthReturnPending, scrubReturnAddress, type SignInOptions, type SignInPurpose, type SignInResult, type SignInStart, signInAvailable } from './oauth';
export { remoteSync } from './remote';
export {
  forgetSyncFolder,
  isSyncFolderAvailable,
  pickSyncFolder,
  probeFolderPort,
  restoreSyncFolder,
  setSyncFolderEnabled,
  syncFolderGrace,
  syncFolderSwitch,
  syncInstallMarker,
  syncTabLocks,
  syncUnavailableReason,
} from './transport';
export * from './types';
