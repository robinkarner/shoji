// The format name of the sync folder (r13-rb1 requirements 2 and 4; Robin N191 „boardy clearen (vorsicht)“, R6-E5): a new
// workspace says the neutral name SYNC_FORMAT, a workspace made before 1.0 says LEGACY_SYNC_FORMAT – both are read, and no way of
// the store (join, sync, write on) writes an existing manifest again. A build before r13-rb1 knows only the old name: it meets a
// folder with the new one as a manifest with a name it does not know – here a name this build does not know either. Then the
// state is `invalid` with today's message, and the run writes nothing (0 writes at the transport, the device's data unchanged).
// Through the real syncStore (appStore over fake-indexeddb) and a transport that records every write.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { APP_NAME } from '../../src/core/domain/appName';
import { isoWeekOf, todayLocal } from '../../src/core/domain/isoWeek';
import { LEGACY_SYNC_FORMAT } from '../../src/core/domain/legacyNames';
import type { WorkspaceKey } from '../../src/core/sync/aesGcm';
import { packHlc } from '../../src/core/sync/hlc';
import { createSyncState } from '../../src/core/sync/merge';
import { encodeSnapshot } from '../../src/core/sync/snapshot';
import { MANIFEST_FILE, MemoryTransport } from '../../src/core/sync/transport';
import { encodeManifest, inspectTarget, parseManifest, SYNC_FORMAT, SYNC_FORMATS } from '../../src/core/sync/workspace';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { SyncFolder, SyncKeyStore } from '../../src/platform/sync/types';
import { setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import { resetSyncForTests, SYNC_FLAGS, type SyncPlatform, useSyncStore } from '../../src/ui/state/syncStore';
import { webCryptoPort } from './webCryptoPort';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

const PLAIN_WS = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';
const DEVICE = { name: 'Test-Gerät', platform: 'web', appVersion: '1.0.0' };
const week = isoWeekOf(todayLocal(new Date()));
/** A name this reader does not know – as a build before r13-rb1 sees `kalender-kanban-sync`. */
const UNKNOWN = `${SYNC_FORMAT}-2`;

/** Every call that writes or removes something in the folder, in order. */
class RecordingTransport extends MemoryTransport {
  readonly writes: string[] = [];
  async appendLog(name: string, text: string) {
    this.writes.push(`append log/${name}`);
    return super.appendLog(name, text);
  }
  async writeLog(name: string, text: string) {
    this.writes.push(`write log/${name}`);
    return super.writeLog(name, text);
  }
  async removeLog(name: string) {
    this.writes.push(`remove log/${name}`);
    return super.removeLog(name);
  }
  async writeSnapshot(name: string, text: string) {
    this.writes.push(`write snapshot/${name}`);
    return super.writeSnapshot(name, text);
  }
  async removeSnapshot(name: string) {
    this.writes.push(`remove snapshot/${name}`);
    return super.removeSnapshot(name);
  }
  async removeDeviceCopy(name: string) {
    this.writes.push(`remove devices/${name}`);
    return super.removeDeviceCopy(name);
  }
  async writeFile(path: string, text: string) {
    this.writes.push(`write ${path}`);
    return super.writeFile(path, text);
  }
  async createFile(path: string, text: string) {
    this.writes.push(`create ${path}`);
    return super.createFile(path, text);
  }
  async writeAsset(path: string, text: string) {
    this.writes.push(`write ${path}`);
    return super.writeAsset(path, text);
  }
}

/** The manifest of a plain-text workspace dev-b made (and synced once) under `format`. */
function folderWith(format: string, t = new RecordingTransport()): RecordingTransport {
  const text = encodeManifest({ format: SYNC_FORMAT, formatVersion: 2, workspaceId: PLAIN_WS, createdAt: '2026-10-26T00:00:00.000Z', createdBy: 'dev-b', encryption: null });
  t.files.set(MANIFEST_FILE, text.replace(`"format": "${SYNC_FORMAT}"`, `"format": "${format}"`));
  t.snapshots.set('dev-b.json', encodeSnapshot(createSyncState(), 'dev-b', packHlc({ wall: Date.UTC(2026, 9, 26), counter: 0, node: 'dev-b' })));
  return t;
}

function memoryKeyStore(): SyncKeyStore {
  const map = new Map<string, WorkspaceKey>();
  const secrets = new Map<string, string>();
  return {
    get: async (ws) => map.get(ws),
    put: async (ws, k) => void map.set(ws, k),
    remove: async (ws) => void map.delete(ws),
    getSecret: async (name) => secrets.get(name),
    putSecret: async (name, value) => void secrets.set(name, value),
    removeSecret: async (name) => void secrets.delete(name),
  };
}

function memoryPlatform(transport: MemoryTransport): SyncPlatform {
  let remembered: SyncFolder | undefined;
  return {
    isAvailable: () => true,
    unavailableReason: () => undefined,
    pick: async () => (remembered = { name: 'Sync', transport }),
    restore: async () => remembered,
    forget: async () => {
      remembered = undefined;
    },
  };
}

let n = 0;
const state = () => useAppStore.getState();
const sync = () => useSyncStore.getState();
const repo = () => currentRepo;
let currentRepo: ReturnType<typeof createRepository>;

async function fresh(folder: MemoryTransport): Promise<void> {
  currentRepo = createRepository(createDb(`sync-format-name-${Date.now()}-${n++}`));
  setRepositoryForTests(currentRepo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await useAppStore.getState().init();
  resetSyncForTests({ crypto: webCryptoPort(), keys: memoryKeyStore(), device: () => DEVICE, allowPlaintext: true, remote: undefined, platform: memoryPlatform(folder) });
}

const createItem = (title: string) => state().createItem({ title, columnId: state().columns[0].id, week });
const items = () => JSON.stringify(Object.values(state().items).map((i) => [i.id, i.title, i.updatedAt]).sort());

describe('r13-rb1: die Sync-Kennung – beide lesen, neu schreiben (R6-E5)', () => {
  it('der Leser kennt genau zwei Kennungen: die von heute (geschrieben) und die von vor 1.0 (gelesen)', () => {
    expect(SYNC_FORMATS).toEqual([SYNC_FORMAT, LEGACY_SYNC_FORMAT]);
    for (const format of SYNC_FORMATS) expect(parseManifest(folderWith(format).files.get(MANIFEST_FILE)!)).toMatchObject({ ok: true, manifest: { format } });
  });

  it('ein neu angelegter Arbeitsbereich nennt im Manifest die neue Kennung', async () => {
    const folder = new RecordingTransport();
    await fresh(folder);
    await createItem('Laufen');
    await sync().pickFolder();
    expect(folder.writes.filter((w) => w.endsWith(MANIFEST_FILE))).toEqual([`create ${MANIFEST_FILE}`]);
    const parsed = parseManifest(folder.files.get(MANIFEST_FILE)!);
    expect(parsed.ok && parsed.manifest.format).toBe(SYNC_FORMAT);
    expect(folder.files.get(MANIFEST_FILE)).toContain(`"format": "${SYNC_FORMAT}"`);
  });

  it('ein Arbeitsbereich von vor 1.0: Beitreten, Abgleichen, Weiterschreiben – manifest.json nie geschrieben, byte-gleich', async () => {
    const folder = folderWith(LEGACY_SYNC_FORMAT);
    const before = folder.files.get(MANIFEST_FILE);
    await fresh(folder);
    await createItem('Laufen');
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    for (const title of ['Lesen', 'Schwimmen']) {
      await createItem(title);
      expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 1 });
    }
    expect(folder.writes.length).toBeGreaterThan(0); // counter-check: the runs did write (lines, snapshot, device file)
    expect(folder.writes.filter((w) => w.endsWith(MANIFEST_FILE))).toEqual([]);
    expect(folder.files.get(MANIFEST_FILE)).toBe(before);
  });
});

describe('r13-rb1: älterer Bau gegen neuen Ordner (Anforderung 4)', () => {
  /** Today's message for a manifest of another program (parseManifest) – unchanged by r13-rb1. */
  const message = `Das Manifest (manifest.json) im Sync-Ordner ist beschädigt: es gehört nicht zu ${APP_NAME}.`;
  let folder: RecordingTransport;
  beforeEach(() => {
    folder = folderWith(UNKNOWN);
  });

  it('ein Manifest mit unbekannter Kennung: Zustand invalid mit der heutigen Meldung', async () => {
    expect(parseManifest(folder.files.get(MANIFEST_FILE)!)).toEqual({ ok: false, newer: false, message });
    expect(await inspectTarget(folder)).toEqual({ kind: 'invalid', message });
    expect(folder.writes).toEqual([]);
  });

  it('ein ungebundenes Gerät wählt den Ordner: Meldung, 0 Schreibzugriffe, seine Daten unverändert', async () => {
    await fresh(folder);
    await createItem('nur hier');
    const own = items();
    const files = JSON.stringify([...folder.files, ...folder.logs, ...folder.snapshots]);
    expect(await sync().pickFolder()).toEqual({ kind: 'failed', message });
    expect(sync().error).toBe(message);
    expect(folder.writes).toEqual([]);
    expect(JSON.stringify([...folder.files, ...folder.logs, ...folder.snapshots])).toBe(files);
    expect(items()).toBe(own);
    expect(await repo().readFlag(SYNC_FLAGS.workspaceId)).toBeFalsy();
  });

  it('ein gebundenes Gerät gleicht ab, und das Manifest nennt eine fremde Kennung: kein Lauf schreibt, die Daten bleiben', async () => {
    // bound to the workspace while its manifest still says a name this build reads
    const known = folderWith(SYNC_FORMAT, folder);
    await fresh(known);
    await createItem('vorher');
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    expect(await repo().readFlag(SYNC_FLAGS.workspaceId)).toBe(PLAIN_WS);
    // now the folder looks as a newer app's folder looks to an older build
    folderWith(UNKNOWN, folder);
    folder.writes.length = 0;
    await createItem('danach');
    const own = items();
    const files = JSON.stringify([...folder.files, ...folder.logs, ...folder.snapshots]);
    // two runs by hand (an automatic one right after would only be throttled): each stops before any write
    for (let run = 0; run < 2; run++) expect(await sync().syncNow()).toEqual({ kind: 'failed', message });
    expect(folder.writes).toEqual([]);
    expect(JSON.stringify([...folder.files, ...folder.logs, ...folder.snapshots])).toBe(files);
    expect(items()).toBe(own);
  });
});
