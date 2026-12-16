// The iOS sync folder in the app (r13-sic1 requirements 4 and 5, P-SIC1-1, -3, -5; G3, G6): the platform transport
// src/platform/sync/transport.ts with the folder module as a stand-in (tests/fakes/icloudFolder.ts, the contract FolderPort) and
// the native key store over a keychain that keeps everything – also over deleting the app (P-SIC1-3) – driven through the real
// syncStore. Each „installation“ is a fresh module registry (jest.isolateModules): new process, same keychain, the module's
// marker and bookmark as the double keeps them. Cases: switch off (no module call, guard), bookmark stale, right withdrawn,
// module missing, the entries of an earlier installation discarded with a new device id (reinstalled; restored from a backup),
// a folder of a foreign workspace stays unwritten, the pick without remembering, the switch and the foreground evaluated again,
// the folder before an HTTP connection, the background grace, a folder outside iCloud Drive.

import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import type { SyncCryptoPort } from '@/core/sync/aesGcm';
import { FOLDER_DENIED_TEXT, FOLDER_LOCAL_TEXT, folderStore, SYNC_FOLDER_HANDLE } from '@/core/sync/folderStore';
import { emptySyncData } from '@/core/sync/schema';
import { createWorkspace, encodeManifest } from '@/core/sync/workspace';
import type { ConnectionSpec } from '@/core/sync/connections';
import type { RemotePort, SyncKeyStore } from '@/platform/sync/types';

import { IcloudModule, IcloudWorld, SYNC_FOLDER } from '../fakes/icloudFolder';

const mockKeychain = new Map<string, string>();
/** R13-SIC1-B4: every read of the keychain, by name. */
const mockReads: string[] = [];
const mockFolder: { module: IcloudModule | null; loads: number } = { module: null, loads: 0 };

jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'afterFirstUnlockThisDeviceOnly',
  getItemAsync: async (name: string) => {
    mockReads.push(name);
    return mockKeychain.get(name) ?? null;
  },
  setItemAsync: async (name: string, value: string) => void mockKeychain.set(name, value),
  deleteItemAsync: async (name: string) => void mockKeychain.delete(name),
}));
jest.mock('../../modules/shoji-folder', () => ({
  loadShojiFolder: () => {
    mockFolder.loads++;
    return mockFolder.module;
  },
}));
jest.mock('@/ui/state/appStore', () => jest.requireActual('./appStoreMock'));

type SyncModule = typeof import('@/ui/state/syncStore');
type TransportModule = typeof import('@/platform/sync/transport');
type Local = NonNullable<Parameters<SyncModule['resetSyncForTests']>[0]>['local'] & { flags: Map<string, string>; toasts: string[] };

const DEVICE = { name: 'iPad', platform: 'ios', appVersion: '1.0.0' };
const WS_FOREIGN = '1f1f1f1f-1f1f-4f1f-8f1f-1f1f1f1f1f1f';
const KEY_ID = '0123456789abcdef';

/** AES-GCM is not needed here (no file is decrypted): the bytes plus a zero tag, counter randomness. */
let counter = 1;
const FAKE_CRYPTO: SyncCryptoPort = {
  randomBytes: (n) => Uint8Array.from({ length: n }, () => counter++ & 0xff),
  aesGcmEncrypt: async (_k, _iv, plain) => Uint8Array.from([...plain, ...new Uint8Array(16)]),
  aesGcmDecrypt: async (_k, _iv, sealed) => sealed.slice(0, sealed.length - 16),
};

let world: IcloudWorld;
let ids = 0;

function memoryLocal(flags = new Map<string, string>()): Local {
  const toasts: string[] = [];
  return {
    flags,
    toasts,
    isReady: () => true,
    read: async () => emptySyncData(),
    apply: async () => ({ skipped: [] }),
    readFlag: async (key) => flags.get(key),
    writeFlag: async (key, value) => void flags.set(key, value),
    toast: (text) => void toasts.push(text),
  };
}

/** One installation of the app: a fresh registry (syncStore, platform transport, key store), the keychain stays. */
function installation(local: Local, extra: Partial<NonNullable<Parameters<SyncModule['resetSyncForTests']>[0]>> = {}): { sync: SyncModule; transport: TransportModule; keys: SyncKeyStore; local: Local } {
  let sync!: SyncModule;
  let transport!: TransportModule;
  let keys!: SyncKeyStore;
  jest.isolateModules(() => {
    sync = jest.requireActual<SyncModule>('@/ui/state/syncStore');
    transport = jest.requireActual<TransportModule>('@/platform/sync/transport');
    keys = jest.requireActual<typeof import('@/platform/sync/keyStore')>('@/platform/sync/keyStore').syncKeyStore;
  });
  sync.resetSyncForTests({
    local,
    crypto: FAKE_CRYPTO,
    device: () => DEVICE,
    remote: undefined,
    newDeviceId: () => `0000000${++ids}-0000-4000-8000-000000000000`,
    clock: () => world.now,
    sleep: async (ms) => world.advance(ms),
    ...extra,
  });
  return { sync, transport, keys, local };
}

const writes = (m: IcloudModule) => m.calls.filter((c) => c === 'write' || c === 'remove' || c === 'resolveConflicts').length;

async function foreignManifest(): Promise<string> {
  const created = await createWorkspace(FAKE_CRYPTO, 'mac-other', world.now);
  world.put('manifest.json', encodeManifest(created.manifest));
  return created.manifest.workspaceId;
}

beforeEach(() => {
  mockKeychain.clear();
  mockReads.length = 0;
  world = new IcloudWorld();
  mockFolder.module = world.device('ipad', false);
  mockFolder.loads = 0;
});

describe('iOS sync folder – platform and switch (r13-sic1)', () => {
  it('switch off (default): the module is never loaded nor asked – start, pick, run, leaving (G3 guard)', async () => {
    const { sync, transport, local } = installation(memoryLocal());
    const s = sync.useSyncStore.getState();
    await s.load();
    expect(sync.useSyncStore.getState()).toMatchObject({ folderSwitch: true, folderEnabled: false, folderAvailable: false });
    expect(transport.isSyncFolderAvailable()).toBe(false);
    expect(await transport.restoreSyncFolder()).toBeUndefined();
    await transport.forgetSyncFolder();
    await transport.syncFolderGrace(true);
    expect(await s.pickFolder()).toMatchObject({ kind: 'failed' });
    expect(local.toasts.at(-1)).toBe(sync.unavailableText(transport.syncUnavailableReason()));
    expect(await s.syncNow()).toMatchObject({ kind: 'skipped' });
    expect(await sync.syncOnLeave()).toBeUndefined();
    await s.refresh();
    expect(mockFolder.loads).toBe(0);
    expect(mockFolder.module!.calls).toEqual([]);
  });

  it('switch on: the remembered folder comes back; a stale bookmark is renewed by the module', async () => {
    world.markers.add('ipad');
    world.bookmarks.set('ipad', { folder: SYNC_FOLDER, stale: true });
    const { sync } = installation(memoryLocal(new Map([['sync.icloudFolder', '1']])));
    await sync.useSyncStore.getState().load();
    expect(sync.useSyncStore.getState()).toMatchObject({ folderEnabled: true, folderAvailable: true, connected: true, folderName: SYNC_FOLDER, target: { provider: 'folder', location: SYNC_FOLDER } });
    expect(mockFolder.module!.bookmarkRenewals).toBe(1);
  });

  it('right withdrawn: the platform answers „denied“, the page says „Ordner neu wählen“, nothing is connected', async () => {
    world.markers.add('ipad');
    world.bookmarks.set('ipad', { folder: SYNC_FOLDER, stale: false });
    world.denied = true;
    const { sync, transport } = installation(memoryLocal(new Map([['sync.icloudFolder', '1']])));
    await sync.useSyncStore.getState().load();
    expect(sync.useSyncStore.getState()).toMatchObject({ connected: false, error: FOLDER_DENIED_TEXT });
    await expect(transport.restoreSyncFolder()).rejects.toMatchObject({ code: 'denied', kind: 'forbidden' });
    // given back in Settings: back in the foreground the folder comes back by itself (P-SIC1-1)
    world.denied = false;
    await sync.useSyncStore.getState().refresh();
    expect(sync.useSyncStore.getState()).toMatchObject({ connected: true, folderName: SYNC_FOLDER });
  });

  it('module missing (fallback b of R3-E4): not available, „Diese Version enthält den iCloud-Ordner nicht“ under the switch (R13-SIC1-B7)', async () => {
    const MISSING = 'Diese Version enthält den iCloud-Ordner nicht. Export und Import gehen weiter.';
    mockFolder.module = null;
    const { sync, transport } = installation(memoryLocal(new Map([['sync.icloudFolder', '1']])));
    await sync.useSyncStore.getState().load();
    expect(sync.useSyncStore.getState()).toMatchObject({ folderEnabled: true, folderAvailable: false, connected: false, available: true, folderUnavailable: MISSING });
    expect(transport.isSyncFolderAvailable()).toBe(false);
    expect(sync.unavailableText(transport.syncUnavailableReason())).toBe(MISSING);
    await expect(transport.pickSyncFolder()).rejects.toMatchObject({ name: 'SyncUnavailableError' });
    // switched off: no note; on again: the note again
    await sync.useSyncStore.getState().setFolderEnabled(false);
    expect(sync.useSyncStore.getState().folderUnavailable).toBeUndefined();
    await sync.useSyncStore.getState().setFolderEnabled(true);
    expect(sync.useSyncStore.getState().folderUnavailable).toBe(MISSING);
    // R13-SIC1-B7: with an HTTP port as well (before, `available` hid the reason then) – the note stands all the same
    const remote: RemotePort = { load: async () => undefined, save: async () => undefined, clear: async () => undefined, open: () => ({}) as never, persist: async () => undefined };
    const withRemote = installation(memoryLocal(new Map([['sync.icloudFolder', '1']])), { remote });
    await withRemote.sync.useSyncStore.getState().load();
    expect(withRemote.sync.useSyncStore.getState()).toMatchObject({ available: true, remoteAvailable: true, folderAvailable: false, folderUnavailable: MISSING });
  });

  it('R13-SIC1-B4: the app’s own sync has no HTTP provider (R3-E1) – a connection an earlier installation left in the keychain is never read, switch off', async () => {
    let sync!: SyncModule;
    let keys!: SyncKeyStore;
    let remoteSync!: RemotePort;
    jest.isolateModules(() => {
      sync = jest.requireActual<SyncModule>('@/ui/state/syncStore');
      keys = jest.requireActual<typeof import('@/platform/sync/keyStore')>('@/platform/sync/keyStore').syncKeyStore;
      remoteSync = jest.requireActual<typeof import('@/platform/sync/remote')>('@/platform/sync/remote').remoteSync;
    });
    await keys.putSecret('connection', JSON.stringify({ provider: 'webdav', url: 'https://dav.example', user: 'anna', password: 'x', dir: 'daten' }));
    const own = () => ({ local: memoryLocal(), crypto: FAKE_CRYPTO, device: () => DEVICE, newDeviceId: () => `0000000${++ids}-0000-4000-8000-000000000000`, clock: () => world.now });
    // the app's own deps (remote not handed in): no HTTP port in the iOS app
    sync.resetSyncForTests(own());
    mockReads.length = 0;
    const s = () => sync.useSyncStore.getState();
    await s().load();
    await s().refresh();
    expect(await s().syncNow()).toMatchObject({ kind: 'skipped', reason: 'unavailable' });
    expect(s()).toMatchObject({ available: true, remoteAvailable: false, folderEnabled: false, connected: false, target: undefined });
    expect(mockReads).toEqual([]);
    expect(mockFolder.loads).toBe(0); // G3 as before
    // counter-check: with the HTTP port of before, the start reads the connection out of the keychain
    sync.resetSyncForTests({ ...own(), remote: remoteSync });
    await s().load();
    expect(mockReads.length).toBeGreaterThan(0);
    expect(s().remoteAvailable).toBe(true);
  });

  it('reinstalled: the keychain kept everything – the earlier installation’s entries are discarded, a new device id, then the marker', async () => {
    const workspaceId = await foreignManifest();
    // installation A: switch on, joined workspace W (key, recovery key), a connection saved
    const a = installation(memoryLocal(new Map([['sync.icloudFolder', '1']])));
    await a.sync.useSyncStore.getState().load();
    const idA = a.local.flags.get('sync.deviceId');
    expect(world.markers.has('ipad')).toBe(true);
    await a.keys.put(workspaceId, { keyId: KEY_ID, key: new Uint8Array(32).fill(7) });
    await a.keys.putSecret(`recovery.${workspaceId}`, 'ABCD-EFGH');
    await a.keys.putSecret('connection', JSON.stringify({ provider: 'webdav' }));
    expect(await a.keys.get(workspaceId)).toBeDefined();

    // deleted and installed again: marker and bookmark went with the app, the database is new, the keychain kept every item
    world.deleteApp('ipad');
    mockFolder.module = world.device('ipad', false);
    const b = installation(memoryLocal());
    await b.sync.useSyncStore.getState().setFolderEnabled(true); // before load: the page's switch
    await b.sync.useSyncStore.getState().load();
    expect(await b.keys.get(workspaceId)).toBeUndefined();
    expect(await b.keys.getSecret(`recovery.${workspaceId}`)).toBeUndefined();
    expect(await b.keys.getSecret('connection')).toBeUndefined();
    const idB = b.local.flags.get('sync.deviceId');
    expect(idB).toBeDefined();
    expect(idB).not.toBe(idA);
    expect(world.markers.has('ipad')).toBe(true);
    const calls = mockFolder.module.calls;
    expect(calls.indexOf('installMarker')).toBeLessThan(calls.lastIndexOf('installMarker')); // asked, then set – last

    // the same folder picked again: the workspace is foreign to this installation – join only, nothing written (G6)
    mockFolder.module.picks.push(SYNC_FOLDER);
    expect(await b.sync.useSyncStore.getState().pickFolder()).toEqual({ kind: 'workspace', prompt: 'join' });
    expect(writes(mockFolder.module)).toBe(0);
    expect([...world.dump().keys()]).toEqual(['manifest.json']);
  });

  it('restored from a backup: the database came back with the old device id and binding – both go, the keys too', async () => {
    const workspaceId = await foreignManifest();
    const a = installation(memoryLocal(new Map([['sync.icloudFolder', '1']])));
    await a.sync.useSyncStore.getState().load();
    await a.keys.put(workspaceId, { keyId: KEY_ID, key: new Uint8Array(32).fill(7) });
    expect(await a.keys.get(workspaceId)).toBeDefined();
    const backup = new Map([...a.local.flags, ['sync.workspaceId', workspaceId], ['sync.keyId', KEY_ID], ['sync.folderName', SYNC_FOLDER]]);
    const idA = backup.get('sync.deviceId');

    world.deleteApp('ipad'); // the marker lies outside the backup
    mockFolder.module = world.device('ipad', false);
    const b = installation(memoryLocal(new Map(backup)));
    await b.sync.useSyncStore.getState().load();
    expect(b.local.flags.get('sync.deviceId')).not.toBe(idA);
    expect(b.local.flags.get('sync.workspaceId')).toBe('');
    expect(b.local.flags.get('sync.folderName')).toBe('');
    expect(await b.keys.get(workspaceId)).toBeUndefined();
    expect(b.sync.useSyncStore.getState()).toMatchObject({ folderName: undefined, connected: false, folderEnabled: true });
  });

  it('a folder of another workspace with no key: nothing is written, only „beitreten“; bound to another one: „anderer Arbeitsbereich“', async () => {
    world.markers.add('ipad');
    await foreignManifest();
    const { sync, local } = installation(memoryLocal(new Map([['sync.icloudFolder', '1']])));
    await sync.useSyncStore.getState().load();
    const module = mockFolder.module!;
    module.picks.push(SYNC_FOLDER);
    expect(await sync.useSyncStore.getState().pickFolder()).toEqual({ kind: 'workspace', prompt: 'join' });
    expect(sync.useSyncStore.getState().prompt).toEqual({ kind: 'join' });
    expect(writes(module)).toBe(0);

    local.flags.set('sync.workspaceId', WS_FOREIGN);
    sync.useSyncStore.getState().dismissPrompt();
    expect(await sync.useSyncStore.getState().syncNow()).toEqual({ kind: 'workspace', prompt: 'foreign' });
    expect(writes(module)).toBe(0);
    expect([...world.dump().keys()]).toEqual(['manifest.json']);
  });

  it('pick without remembering (P-SIC1-5): an own handle and root until release – the remembered folder stays', async () => {
    world.bookmarks.set('ipad', { folder: SYNC_FOLDER, stale: false });
    world.put('notiz.md', '# Andere', 'Andere');
    const module = mockFolder.module!;
    module.picks.push('Andere');
    const info = (await module.pickFolder(false))!;
    expect(info.handle).not.toBe(SYNC_FOLDER_HANDLE);
    expect(info).toMatchObject({ name: 'Andere', sameAsRemembered: false });
    expect(world.bookmarks.get('ipad')).toEqual({ folder: SYNC_FOLDER, stale: false });
    const store = folderStore(module, info.handle, { label: 'iCloud Drive', after: world.after });
    expect((await store.list('')).map((e) => e.name)).toEqual(['notiz.md']);
    expect(await module.restoreFolder()).toMatchObject({ handle: SYNC_FOLDER_HANDLE, name: SYNC_FOLDER });
    await module.release(info.handle);
    await expect(store.list('')).rejects.toMatchObject({ kind: 'forbidden' });
    expect(world.bookmarks.get('ipad')?.folder).toBe(SYNC_FOLDER);
  });

  it('the switch evaluated again (P-SIC1-1): on → the folder; off → the target ends and the module is not asked any more', async () => {
    world.markers.add('ipad');
    world.bookmarks.set('ipad', { folder: SYNC_FOLDER, stale: false });
    const { sync, local } = installation(memoryLocal());
    const s = () => sync.useSyncStore.getState();
    await s().load();
    expect(s()).toMatchObject({ folderAvailable: false, connected: false });
    await s().setFolderEnabled(true);
    expect(local.flags.get('sync.icloudFolder')).toBe('1');
    expect(s()).toMatchObject({ folderEnabled: true, folderAvailable: true, connected: true, folderName: SYNC_FOLDER });
    await s().setFolderEnabled(false);
    expect(local.flags.get('sync.icloudFolder')).toBe('');
    expect(s()).toMatchObject({ folderEnabled: false, folderAvailable: false, connected: false, folderName: undefined });
    const before = mockFolder.module!.calls.length;
    await s().refresh();
    await s().syncNow();
    expect(await sync.syncOnLeave()).toBeUndefined();
    expect(mockFolder.module!.calls.length).toBe(before);
  });

  it('the remembered folder before a saved HTTP connection – at most one target (P-SIC1-1)', async () => {
    world.markers.add('ipad');
    world.bookmarks.set('ipad', { folder: SYNC_FOLDER, stale: false });
    const spec = { provider: 'webdav', url: 'https://dav.example', user: 'anna', password: 'x', dir: 'daten' } as unknown as ConnectionSpec;
    const remote: RemotePort = {
      load: jest.fn(async () => spec),
      save: async () => undefined,
      clear: async () => undefined,
      open: () => {
        throw new Error('the HTTP store must not open');
      },
      persist: async () => undefined,
    };
    const { sync } = installation(memoryLocal(new Map([['sync.icloudFolder', '1']])), { remote });
    await sync.useSyncStore.getState().load();
    expect(sync.useSyncStore.getState()).toMatchObject({ connected: true, target: { provider: 'folder' } });
    expect(remote.load).not.toHaveBeenCalled();
  });

  it('leaving for the background: a last run under the grace, which ends again; a folder outside iCloud says so', async () => {
    world.markers.add('ipad');
    world.folder('Lokal').inICloud = false;
    const { sync } = installation(memoryLocal(new Map([['sync.icloudFolder', '1']])));
    await sync.useSyncStore.getState().load();
    const module = mockFolder.module!;
    module.picks.push('Lokal');
    await sync.useSyncStore.getState().pickFolder();
    expect(sync.useSyncStore.getState()).toMatchObject({ connected: true, folderName: 'Lokal', folderNotice: FOLDER_LOCAL_TEXT });
    sync.useSyncStore.getState().dismissPrompt(); // „neuen Arbeitsbereich anlegen?“ open: automatic runs wait (prompt-pending)
    const listsBefore = module.calls.filter((c) => c === 'list').length;
    await sync.syncOnLeave();
    expect(module.graceStarts).toBe(1);
    expect(module.graceActive).toBe(false);
    expect(module.calls.filter((c) => c === 'list').length).toBeGreaterThan(listsBefore);
  });
});
