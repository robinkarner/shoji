// The iCloud states at the real syncStore (r13-sic2 requirements 2, 3 and P-SIC2-1 to -3; Dexie over fake-indexeddb): a device joins
// a folder kept in step by iCloud whose listing does not show the other device's log yet – „Wartet auf iCloud (1 Datei)“, never
// „Aktuell“, nothing uploaded; after 10 minutes „Weiter warten“ or „Ohne Gerät <Name> weiter“; after 24 hours without a new version
// of that device's files it holds nothing up any more. Missing upload values say „Upload-Stand unbekannt“, files still uploading
// „iCloud lädt noch hoch (n)“ – counter-check: everything uploaded is „Aktuell“. The own device file carries `seq` (V-6). Two
// installations with one device id: the copies are united, then this one goes on under a new id. A second tab neither reads nor
// writes (P-SIC2-3).

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Column, Item } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { WorkspaceKey } from '../../src/core/sync/aesGcm';
import { runSync } from '../../src/core/sync/engine';
import { folderTransport, SYNC_FOLDER_HANDLE } from '../../src/core/sync/folderStore';
import { packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { createLogLine, encodeLogLine } from '../../src/core/sync/logCodec';
import { diffToOps } from '../../src/core/sync/ops';
import { emptySyncData, SYNC_SCHEMA_VERSION, type SyncData } from '../../src/core/sync/schema';
import { MANIFEST_FILE, MemoryTransport, type SyncTransport } from '../../src/core/sync/transport';
import type { SyncOp } from '../../src/core/sync/types';
import { WAIT_FREE_MS } from '../../src/core/sync/waiting';
import { deviceFilePath, encodeDeviceFile, encodeManifest, parseDeviceFile, readSchemaGate, SYNC_FORMAT, SYNC_FORMAT_VERSION } from '../../src/core/sync/workspace';
import type { SyncFolder, SyncKeyStore } from '../../src/platform/sync/types';
import { syncCloudLines } from '../../src/ui/settings/syncCloudLines';
import { setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import { resetSyncForTests, SHARED_DEVICE_TEXT, syncIndicator, type SyncPlatform, syncStateLabel, useSyncStore, WAIT_CHOICE_MS } from '../../src/ui/state/syncStore';
import { IcloudWorld } from '../fakes/icloudFolder';
import { webCryptoPort } from './webCryptoPort';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

const WS = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';
const T0 = Date.UTC(2026, 10, 14, 8, 0, 0);
const sync = () => useSyncStore.getState();
const state = () => useAppStore.getState();
let now = T0;

const manifestText = encodeManifest({ format: SYNC_FORMAT, formatVersion: 2, workspaceId: WS, createdAt: '2026-11-01T00:00:00.000Z', createdBy: 'dev-pc', encryption: null });
const column: Column = { id: 'pc-c1', name: 'Arbeit', colorKey: 'blue', order: 0, createdAt: T0, updatedAt: T0 };
const pcItem = (i: number, title = `Element ${i}`): Item => ({ id: `pc-i${i}`, title, columnId: 'pc-c1', week: '2026-W46', sortKey: `a${i}`, createdAt: T0, updatedAt: T0 });
const pcFile = (seq: number) => encodeDeviceFile({ deviceId: 'dev-pc', name: 'PC', platform: 'web', appVersion: '1.0.0', schemaVersion: SYNC_SCHEMA_VERSION, lastSyncAt: new Date(T0).toISOString(), seq });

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

/** The iOS platform with the switch on (texts say „iCloud“), over `transport`. */
function icloudPlatform(transport: SyncTransport): SyncPlatform {
  let remembered: SyncFolder | undefined;
  return {
    isAvailable: () => true,
    unavailableReason: () => undefined,
    pick: async () => (remembered = { name: 'iCloud Drive › Shoji', transport }),
    restore: async () => remembered,
    forget: async () => {
      remembered = undefined;
    },
    folderSwitch: true,
    setFolderEnabled: () => undefined,
    installMarker: async () => true,
  };
}

let n = 0;
async function freshStore() {
  setRepositoryForTests(createRepository(createDb(`sync-icloud-states-${Date.now()}-${n++}`)));
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await useAppStore.getState().init();
}

function connect(t: SyncTransport, extra: Parameters<typeof resetSyncForTests>[0] = {}) {
  resetSyncForTests({
    crypto: webCryptoPort(),
    keys: memoryKeyStore(),
    device: () => ({ name: 'iPad', platform: 'ios', appVersion: '1.0.0' }),
    allowPlaintext: true,
    remote: undefined,
    platform: icloudPlatform(t),
    clock: () => now,
    sleep: async (ms) => {
      now += ms;
    },
    ...extra,
  });
}

/** A folder the iCloud client keeps: its listing lags (`delayedListing`); `hiddenLogs` are not listed yet. */
class IcloudMemory extends MemoryTransport {
  readonly delayedListing = true;
  readonly hiddenLogs = new Set<string>();
  calls = 0;
  async listLogs(): Promise<string[]> {
    this.calls++;
    return (await super.listLogs()).filter((name) => !this.hiddenLogs.has(name));
  }
  async requestDownload(): Promise<void> {}
}

/** The PC straight on runSync; `noSnapshot` = its snapshot is not written (it lags behind its log). */
async function pcRun(t: SyncTransport, change: (d: SyncData) => SyncData, hlc?: string, noSnapshot = false): Promise<string> {
  const target = noSnapshot ? Object.assign(Object.create(t) as SyncTransport, { writeSnapshot: async () => undefined }) : t;
  const r0 = await runSync(target, { hlc, outbox: [] }, 'dev-pc', () => now);
  // r13-su2 (L-78): the own snapshot comes on occasions only – without one the change's run writes it (P-SU2-1 (d)), as every
  // run did before
  if (!noSnapshot && t instanceof MemoryTransport) t.snapshots.delete('dev-pc.json');
  const tick = packHlc(tickHlc(unpackHlc(r0.hlc) ?? zeroHlc('dev-pc'), now));
  const r = await runSync(target, { hlc: tick, outbox: diffToOps(r0.data, change(structuredClone(r0.data)), tick, 'dev-pc') }, 'dev-pc', () => now);
  return r.hlc;
}

beforeEach(async () => {
  now = T0;
  await freshStore();
});

/** A folder with the PC's workspace: two items, then a renamed one whose line is in the log only (the snapshot lags behind). */
async function pcFolder(): Promise<IcloudMemory> {
  const folder = new IcloudMemory();
  folder.files.set(MANIFEST_FILE, manifestText);
  const hlc = await pcRun(folder, () => ({ ...emptySyncData(), columns: [column], items: [pcItem(1), pcItem(2)] }));
  await pcRun(folder, (d) => ({ ...d, items: d.items.map((i) => (i.id === 'pc-i1' ? { ...i, title: 'Neu vom PC', updatedAt: T0 + 1 } : i)) }), hlc, true);
  const seq = folder.logs.get('dev-pc.jsonl')!.split('\n').filter(Boolean).length;
  folder.files.set(deviceFilePath('dev-pc'), pcFile(seq));
  return folder;
}

describe('R13-RB1-B2: Reste unter dem alten Präfix bei behaltener Installationsmarke', () => {
  it('the install marker is there (1.0 over the probe app): the key store’s old prefix is cleared all the same, before the folder is picked; the first start’s cleanup does not run', async () => {
    await freshStore();
    const calls: string[] = [];
    const keys: SyncKeyStore = { ...memoryKeyStore(), discardLegacy: async () => void calls.push('discardLegacy'), discardEarlier: async () => void calls.push('discardEarlier') };
    connect(new IcloudMemory(), { keys });
    await sync().pickFolder();
    expect(calls).toEqual(['discardLegacy']);
  });
});

describe('r13-sic2: Zustände bei iCloud am echten syncStore', () => {
  it('Beitritt mit einem in der Liste noch fehlenden Log: „Wartet auf iCloud (1 Datei)“, nicht „Aktuell“, nichts hochgeladen; Gegenprobe: das Log da → „Aktuell“', async () => {
    const folder = await pcFolder();
    folder.hiddenLogs.add('dev-pc.jsonl');
    connect(folder);
    expect(await sync().pickFolder()).toEqual({ kind: 'skipped', reason: 'waiting' });
    expect(syncStateLabel(sync())).toBe('Wartet auf iCloud (1 Datei)');
    expect(syncIndicator(sync())).not.toBe('current');
    expect(sync().waiting?.devices).toEqual([{ deviceId: 'dev-pc', name: 'PC', files: 1 }]);
    expect([...folder.logs.keys()]).toEqual(['dev-pc.jsonl']);
    expect(Object.values(state().items).map((i) => i.title)).not.toContain('Neu vom PC');
    // the log arrives
    folder.hiddenLogs.clear();
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    expect(syncStateLabel(sync())).toBe('Aktuell');
    expect(Object.values(state().items).map((i) => i.title).sort()).toEqual(['Element 2', 'Neu vom PC']);
    // V-6: the own device file names its highest line
    const own = parseDeviceFile(folder.files.get(deviceFilePath(sync().deviceId!))!);
    expect(own?.seq).toBe((folder.logs.get(`${sync().deviceId}.jsonl`) ?? '').split('\n').filter(Boolean).length);
  });

  it('nach 10 Minuten: „Ohne Gerät „PC“ weiter“ – der Abgleich läuft ohne das fehlende Log, der Hinweis bleibt; eine neue Version beendet es', async () => {
    const folder = await pcFolder();
    folder.hiddenLogs.add('dev-pc.jsonl');
    connect(folder);
    await sync().pickFolder();
    now += WAIT_CHOICE_MS;
    await sync().syncNow();
    expect(sync().waiting).toMatchObject({ long: true, devices: [{ deviceId: 'dev-pc', name: 'PC' }] });
    expect(syncIndicator(sync())).toBe('action');
    expect(await sync().skipWaitingDevice('dev-pc')).toMatchObject({ kind: 'synced' });
    expect(sync().waiting).toBeUndefined();
    expect(sync().cloud?.waits).toMatchObject([{ deviceId: 'dev-pc', kind: 'waiting', free: true, name: 'PC' }]);
    // R13-SIC2-B2: gone on without the PC – never „Aktuell“
    expect(syncIndicator(sync())).toBe('pending');
    expect(syncStateLabel(sync())).toBe('Unvollständig: Gerät PC (1 Datei)');
    // R13-SIC2-B6: the line „Ohne Gerät … weiter“ says more than the state word – it stays
    expect(syncCloudLines(sync().cloud, syncStateLabel(sync())).map((l) => l.key)).toEqual(['free-dev-pc']);
    // what the PC's snapshot holds arrived; the line in the missing log not
    expect(Object.values(state().items).map((i) => i.title).sort()).toEqual(['Element 1', 'Element 2']);
    // the log arrives: read, the hint goes
    folder.hiddenLogs.clear();
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    expect(sync().cloud?.waits).toEqual([]);
    expect(syncStateLabel(sync())).toBe('Aktuell');
    expect(Object.values(state().items).map((i) => i.title).sort()).toEqual(['Element 2', 'Neu vom PC']);
  });

  it('R13-SIC2-B2: das Log des PCs gelistet, aber ohne die Zeilen bis zu seinem seq – „Unvollständig: Gerät PC (2 Dateien)“, nie „Aktuell“, der Abgleich läuft; Gegenprobe: alles gelesen → „Aktuell“', async () => {
    const folder = await pcFolder();
    const seq = parseDeviceFile(folder.files.get(deviceFilePath('dev-pc'))!)!.seq!;
    folder.files.set(deviceFilePath('dev-pc'), pcFile(seq + 2));
    connect(folder);
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    expect(sync().cloud?.waits).toMatchObject([{ deviceId: 'dev-pc', kind: 'incomplete', read: seq, target: seq + 2 }]);
    expect(syncIndicator(sync())).toBe('pending');
    expect(syncStateLabel(sync())).toBe('Unvollständig: Gerät PC (2 Dateien)');
    // R13-SIC2-B6: the page says it once – the line under the state word leaves out what the real state word already says
    expect(syncCloudLines(sync().cloud, syncStateLabel(sync()))).toEqual([]);
    // counter-check: with another state word (an upload error needs the person) the gap stands as a line
    expect(syncCloudLines(sync().cloud, 'Aktion nötig').map((l) => l.text)).toEqual(['Unvollständig: Gerät PC (2 Dateien)']);
    expect(Object.values(state().items).map((i) => i.title).sort()).toEqual(['Element 2', 'Neu vom PC']);
    // the PC's device file names what its log holds: everything read
    folder.files.set(deviceFilePath('dev-pc'), pcFile(seq));
    now += 60_000;
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    expect(sync().cloud?.waits).toEqual([]);
    expect(syncIndicator(sync())).toBe('current');
    expect(syncStateLabel(sync())).toBe('Aktuell');
  });

  it('R13-SIC2-B1: Kopien der Gerätedateien im iCloud-Ordner (umbenannt und Konfliktversion) halten den Abgleich nicht an; die eigenen gehen nach der eigenen Datei, die des PCs bleiben', async () => {
    const world = new IcloudWorld({ now: T0, conflicts: 'versions' });
    now = T0;
    world.put(MANIFEST_FILE, manifestText);
    const pc = folderTransport(world.device('dev-pc'), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after });
    await pcRun(pc, () => ({ ...emptySyncData(), columns: [column], items: [pcItem(1)] }));
    world.put(deviceFilePath('dev-pc'), pcFile(2));
    const ipad = folderTransport(world.device('dev-ipad'), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after });
    connect(ipad, { clock: () => world.now, sleep: async (ms) => world.advance(ms) });
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    const id = sync().deviceId!;
    const ownText = world.dump().get(deviceFilePath(id))!;
    const version = (text: string, seq: number) => ({ text, writer: 'außen', seq, visibleAt: world.now, modified: world.now });
    world.put(`devices/${id} 2.json`, ownText);
    world.folder().conflicts.set(deviceFilePath(id), [version(ownText, 901)]);
    world.put('devices/dev-pc 2.json', pcFile(1));
    world.folder().conflicts.set(deviceFilePath('dev-pc'), [version(pcFile(1), 902)]);
    world.advance(60_000);
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    expect(sync().error).toBeUndefined();
    expect(sync().devices?.map((d) => d.deviceId).sort()).toEqual([id, 'dev-pc'].sort());
    const devices = [...world.dump().keys()].filter((p) => p.startsWith('devices/')).sort();
    expect(devices).toEqual([deviceFilePath(id), 'devices/dev-pc 2.json', deviceFilePath('dev-pc')].sort());
    expect(world.folder().conflicts.has(deviceFilePath(id))).toBe(false);
    expect(world.folder().conflicts.has(deviceFilePath('dev-pc'))).toBe(true);
  });

  it('R13-SIC2-B8: ein neues Gerät ohne eigene Daten tritt bei, während der Snapshot des PCs noch lädt – der PC wartet danach nicht auf es; Gegenprobe: eine Gerätedatei ohne `seq` (e8458a0) hält ihn an', async () => {
    const world = new IcloudWorld({ now: T0, downloadMs: 120_000 });
    now = T0;
    world.put(MANIFEST_FILE, manifestText);
    const pc = folderTransport(world.device('dev-pc'), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after });
    await pcRun(pc, () => ({ ...emptySyncData(), columns: [column], items: [pcItem(1), pcItem(2)] }));
    world.put(deviceFilePath('dev-pc'), pcFile(world.dump().get('log/dev-pc.jsonl')!.split('\n').filter(Boolean).length));
    // on the iPad the PC's snapshot is a placeholder only (its download takes 2 minutes); the PC's log is there
    world.evict('dev-ipad', 'snapshot/dev-pc.json');
    const ipad = folderTransport(world.device('dev-ipad'), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after });
    connect(ipad, { clock: () => world.now, sleep: async (ms) => world.advance(ms) });
    await sync().pickFolder();
    const ipadId = sync().deviceId!;
    const ownPath = deviceFilePath(ipadId);
    // nothing of its own to deliver: no snapshot, no line (an empty log) – and the device file with seq 0 (V-6)
    const own = [...world.dump()].filter(([p]) => p.includes(ipadId));
    expect(own.map(([p, text]) => [p, text.trim().length > 0])).toEqual([
      [ownPath, true],
      [`log/${ipadId}.jsonl`, false],
    ]);
    expect(parseDeviceFile(world.dump().get(ownPath)!)?.seq).toBe(0);
    world.settle();
    // the PC syncs as the app does over a delayed store (waitFor, the device files of the gate)
    const pcSync = async () => {
      const gate = await readSchemaGate(pc, { formatVersion: SYNC_FORMAT_VERSION } as never);
      return runSync(pc, { outbox: [] }, 'dev-pc', () => world.now, { waitFor: {}, peers: gate.devices });
    };
    const r = await pcSync();
    expect(r.waiting).toBeUndefined();
    expect(r.waits).toEqual([]);
    // counter-check: the same device file without `seq` (as e8458a0 writes it) still holds the PC
    const withoutSeq = parseDeviceFile(world.dump().get(ownPath)!)!;
    delete withoutSeq.seq;
    world.put(ownPath, encodeDeviceFile(withoutSeq));
    world.settle();
    expect((await pcSync()).waiting?.map((w) => w.deviceId)).toEqual([ipadId]);
  });

  it('R13-SIC2-B5: ein Upload-Fehler, den iOS meldet, zeigt bis zur Bestätigung durch P1 „Upload-Stand unbekannt“ – kein Rot, keine Meldung; der Bericht nennt ihn', async () => {
    const world = new IcloudWorld({ now: T0 });
    now = T0;
    world.put(MANIFEST_FILE, manifestText);
    const pc = folderTransport(world.device('dev-pc'), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after });
    await pcRun(pc, () => ({ ...emptySyncData(), columns: [column], items: [pcItem(1)] }));
    world.folder().uploadErrors.set('log/dev-pc.jsonl', 'quota');
    const ipad = folderTransport(world.device('dev-ipad'), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after });
    connect(ipad, { clock: () => world.now, sleep: async (ms) => world.advance(ms) });
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    // a second later the own files are up (uploadMs 0); only the reported error is left
    world.advance(1000);
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    expect(sync().cloud?.summary).toMatchObject({ unverifiedUploadError: 'quota', uploading: 0 });
    expect(sync().cloud?.summary?.uploadError).toBeUndefined();
    expect(syncIndicator(sync())).toBe('pending');
    expect(syncStateLabel(sync())).toBe('Upload-Stand unbekannt');
  });

  it('24 Stunden ohne neue Version einer Datei des PCs: er hält den Abgleich nicht mehr auf, die eigenen Änderungen stehen im Ordner', async () => {
    const folder = await pcFolder();
    folder.hiddenLogs.add('dev-pc.jsonl');
    connect(folder);
    await sync().pickFolder();
    now += WAIT_FREE_MS - 1;
    expect(await sync().syncNow()).toEqual({ kind: 'skipped', reason: 'waiting' });
    now += 1;
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    await state().createItem({ title: 'Vom iPad', columnId: 'pc-c1', week: '2026-W46' });
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    expect(folder.logs.get(`${sync().deviceId}.jsonl`) ?? '').toContain('Vom iPad');
  });

  it('fehlende Upload-Werte zeigen „Upload-Stand unbekannt“, laufende Uploads „iCloud lädt noch hoch (n)“; Gegenprobe: alles hochgeladen → „Aktuell“', async () => {
    for (const [opts, label, indicator] of [
      [{ uploadValues: false }, 'Upload-Stand unbekannt', 'pending'],
      [{ uploadMs: 60_000 }, /^iCloud lädt noch hoch \(\d+\)$/, 'pending'],
      [{}, 'Aktuell', 'current'],
    ] as const) {
      await freshStore();
      const world = new IcloudWorld({ ...opts, now: T0 });
      now = T0;
      world.put(MANIFEST_FILE, manifestText);
      const pc = folderTransport(world.device('dev-pc'), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after });
      await pcRun(pc, () => ({ ...emptySyncData(), columns: [column], items: [pcItem(1)] }));
      const ipad = folderTransport(world.device('dev-ipad'), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after });
      connect(ipad, { clock: () => world.now, sleep: async (ms) => world.advance(ms) });
      expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
      // a second later: what iCloud uploads in that time is up (uploadMs 0), the rest not
      world.advance(1000);
      expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
      expect(syncStateLabel(sync())).toMatch(label);
      expect(syncIndicator(sync())).toBe(indicator);
    }
  });

  it('zwei Installationen mit einer Geräte-ID: die Kopie wird vereinigt, danach gleicht dieses Gerät unter einer neuen ID ab', async () => {
    const folder = await pcFolder();
    connect(folder);
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    const oldId = sync().deviceId!;
    const ownLog = folder.logs.get(`${oldId}.jsonl`) ?? '';
    const lines = ownLog.split('\n').filter(Boolean);
    // the other installation wrote line n+1 into the log; iCloud kept this installation's version of n+1 as a copy
    const seq = lines.length + 1;
    const op = (title: string): SyncOp => ({ hlc: packHlc({ wall: now + 5, counter: 0, node: oldId }), deviceId: oldId, entity: 'item', id: 'pc-i2', kind: 'patch', fields: { title, updatedAt: now + 5 } });
    folder.logs.set(`${oldId}.jsonl`, ownLog + encodeLogLine(createLogLine(op('von der zweiten Installation'), seq)));
    folder.logs.set(`${oldId} 2.jsonl`, ownLog + encodeLogLine(createLogLine({ ...op('aus der Kopie'), hlc: packHlc({ wall: now + 6, counter: 0, node: oldId }) }, seq)));
    now += 60_000;
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    expect(sync().deviceId).not.toBe(oldId);
    expect(state().toast?.text).toBe(SHARED_DEVICE_TEXT);
    expect(folder.logs.has(`${oldId} 2.jsonl`)).toBe(false);
    expect(Object.values(state().items).find((i) => i.id === 'pc-i2')?.title).toBe('aus der Kopie');
    // the next run writes under the new id, the old log stays the other installation's
    const before = folder.logs.get(`${oldId}.jsonl`);
    await state().setItemNote('pc-i1', 'unter neuer ID');
    now += 60_000;
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    expect(folder.logs.get(`${oldId}.jsonl`)).toBe(before);
    expect(folder.logs.get(`${sync().deviceId}.jsonl`) ?? '').toContain('unter neuer ID');
  });

  it('ein zweiter Tab (Sperre beim anderen) liest und schreibt nichts und sagt es', async () => {
    const folder = await pcFolder();
    connect(folder, { tabLock: async () => false });
    await sync().load();
    const calls = folder.calls;
    expect(await sync().syncNow()).toEqual({ kind: 'skipped', reason: 'other-tab' });
    expect(sync().otherTab).toBe(true);
    expect(sync().running).toBe(false);
    expect(folder.calls).toBe(calls);
  });
});
