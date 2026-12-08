// Empty, traces, waiting (r13-su1, V-4 / P-SU1-2; SA0 finding A9 „Liste kommt verzögert“): the first sync of a device at the
// real syncStore (Dexie over fake-indexeddb) against folders whose listing lags. Checked: a fresh device whose folder lists the
// manifest and devices/ but not yet the other device's files waits – nothing of it goes up (no default columns or time ranges,
// the other device's settings unchanged) and it takes the folder's state once the files arrive; the same when only the
// snapshot lags behind a compacted log (SA0 diagnose-store2); a device with only a snapshot counts as read; a delayed folder
// that shows the manifest only after 5 s gets no second manifest, the device joins with the key; an empty delayed folder (with
// the probe's rest `shoji-probe/`) asks before creating and, after „Neu anlegen“, looks once more at once (R13-SU1-B4); after
// 10 minutes the choice „Weiter warten“ / „Trotzdem hochladen“ – which uploads only while the folder's data are still empty,
// never over files that arrived meanwhile (R13-SU1-B3); traces of a workspace without a manifest wait, never „not empty“.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Column, Item } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { createCipher, type WorkspaceKey } from '../../src/core/sync/aesGcm';
import { runSync, type SyncOptions } from '../../src/core/sync/engine';
import { packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { diffToOps } from '../../src/core/sync/ops';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import { MANIFEST_FILE, MemoryTransport, type SyncTransport } from '../../src/core/sync/transport';
import { CREATE_EMPTY_TEXT, createWorkspace, encodeDeviceFile, encodeManifest, LIST_SETTLE_MS, SYNC_FORMAT } from '../../src/core/sync/workspace';
import type { SyncFolder, SyncKeyStore } from '../../src/platform/sync/types';
import { setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import { resetSyncForTests, syncIndicator, type SyncPlatform, useSyncStore, WAIT_CHOICE_MS } from '../../src/ui/state/syncStore';
import { CloudFolder } from '../fakes/cloudFolder';
import { webCryptoPort } from './webCryptoPort';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

const PLAIN_WS = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';
const DEVICE = { name: 'iPad', platform: 'ios', appVersion: '1.0.0' };
const T0 = Date.UTC(2026, 10, 13, 8, 0, 0);
const state = () => useAppStore.getState();
const sync = () => useSyncStore.getState();
let now = T0;

function plainFolder<T extends MemoryTransport>(t: T): T {
  t.files.set(MANIFEST_FILE, encodeManifest({ format: SYNC_FORMAT, formatVersion: 2, workspaceId: PLAIN_WS, createdAt: '2026-10-26T00:00:00.000Z', createdBy: 'dev-pc', encryption: null }));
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

function memoryPlatform(transport: SyncTransport): SyncPlatform {
  let remembered: SyncFolder | undefined;
  return {
    isAvailable: () => true,
    unavailableReason: () => undefined,
    pick: async () => (remembered = { name: 'iCloud Drive › Shoji', transport }),
    restore: async () => remembered,
    forget: async () => {
      remembered = undefined;
    },
  };
}

let n = 0;
async function freshStore() {
  const r = createRepository(createDb(`sync-waiting-${Date.now()}-${n++}`));
  setRepositoryForTests(r);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await useAppStore.getState().init();
  return r;
}

/** The store on this device; `sleep` moves the test clock (and a CloudFolder's). */
function connect(t: SyncTransport, opts: { encrypted?: boolean; cloud?: CloudFolder } = {}) {
  resetSyncForTests({
    crypto: webCryptoPort(),
    keys: memoryKeyStore(),
    device: () => DEVICE,
    allowPlaintext: !opts.encrypted,
    remote: undefined,
    platform: memoryPlatform(t),
    clock: () => (opts.cloud ? opts.cloud.now : now),
    sleep: async (ms) => {
      if (opts.cloud) opts.cloud.advance(ms);
      else now += ms;
    },
  });
}

/** The PC as a second device straight on runSync. */
class Remote {
  hlc: string | undefined;
  constructor(
    readonly id: string,
    readonly transport: SyncTransport,
  ) {}
  async sync(change?: (data: SyncData) => SyncData, options: SyncOptions = {}) {
    let r = await runSync(this.transport, { hlc: this.hlc, outbox: [] }, this.id, () => now, options);
    this.hlc = r.hlc;
    if (change) {
      const tick = packHlc(tickHlc(unpackHlc(this.hlc) ?? zeroHlc(this.id), now));
      r = await runSync(this.transport, { hlc: tick, outbox: diffToOps(r.data, change(structuredClone(r.data)), tick, this.id) }, this.id, () => now, options);
      this.hlc = r.hlc;
    }
    return r;
  }

  /**
   * r13-su2 (L-78): the PC holds everything in its own snapshot and compacted its log – as after the occasions of P-SU2-1 over
   * time (before, every run wrote the snapshot and compacted at once): without its snapshot the next run writes it (d), the one
   * after compacts up to it.
   */
  async compactAll() {
    (this.transport as MemoryTransport).snapshots.delete(`${this.id}.json`);
    await this.sync();
    return this.sync(undefined, { compactAboveBytes: 1 });
  }
}

/** iCloud right after picking a folder: the manifest and devices/ are there, log/ and snapshot/ not listed yet. */
class LateListing extends MemoryTransport {
  late = false;
  async listLogs(): Promise<string[]> {
    return this.late ? [] : super.listLogs();
  }
  async listSnapshots(): Promise<string[]> {
    return this.late ? [] : super.listSnapshots();
  }
}

/** Only the snapshots lag (the log of the PC is compacted and empty). */
class LateSnapshots extends MemoryTransport {
  late = false;
  async listSnapshots(): Promise<string[]> {
    return this.late ? [] : super.listSnapshots();
  }
}

const column: Column = { id: 'pc-c1', name: 'Arbeit', colorKey: 'blue', order: 0, createdAt: T0, updatedAt: T0 };
const pcItem = (i: number): Item => ({ id: `pc-i${i}`, title: `Element ${i} mit etwas Text`, columnId: 'pc-c1', week: '2026-W45', sortKey: `a${i.toString(36)}`, createdAt: T0, updatedAt: T0, ...(i % 3 === 0 ? { note: 'Notiz '.repeat(20) } : {}) });
const pcDeviceFile = () => encodeDeviceFile({ deviceId: 'dev-pc', name: 'PC', platform: 'web', appVersion: '1.0.0', schemaVersion: 6, lastSyncAt: new Date(T0).toISOString() });
/** Files of this device in a memory folder (anything not of the PC). */
const ownFiles = (f: MemoryTransport) => [...f.logs.keys(), ...f.snapshots.keys(), ...f.files.keys()].filter((k) => !k.includes('dev-pc') && k !== MANIFEST_FILE);

beforeEach(async () => {
  now = T0;
  await freshStore();
});

describe('Liste kommt verzögert (SA0 A9, V-4)', () => {
  it('ein frisches Gerät tritt einem Ordner bei, dessen Logs noch nicht gelistet sind: es lädt nichts hoch und verdoppelt keine Spalten', async () => {
    const folder = plainFolder(new LateListing());
    const pc = new Remote('dev-pc', folder);
    await pc.sync(() => ({ ...emptySyncData(), columns: [column], items: [{ ...pcItem(1), title: 'Vom PC' }], settings: { snapMinutes: 15 } }));
    folder.files.set('devices/dev-pc.json', pcDeviceFile());
    connect(folder);
    folder.late = true;
    const first = await sync().pickFolder();
    // nothing of this fresh iPad (its four default columns, three ranges) may go up while the folder only looks empty
    expect(first).toEqual({ kind: 'skipped', reason: 'waiting' });
    expect(sync().waiting).toMatchObject({ since: T0, long: false, canUpload: true });
    expect(ownFiles(folder)).toEqual([]);
    folder.late = false;
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    expect(sync().waiting).toBeUndefined();
    expect(state().columns.map((c) => c.name)).toEqual(['Arbeit']);
    // the PC's settings stay as they were (no defaults of the iPad over them)
    expect((await pc.sync()).data.settings).toMatchObject({ snapMinutes: 15 });
    expect(state().settings.snapMinutes).toBe(15);
  });

  it('nur der Snapshot kommt verzögert, das Log des PCs ist verdichtet und leer: es wartet, danach 1074 Elemente (diagnose-store2)', async () => {
    const folder = plainFolder(new LateSnapshots());
    const pc = new Remote('dev-pc', folder);
    await pc.sync(() => ({ ...emptySyncData(), columns: [column], items: Array.from({ length: 1074 }, (_, i) => pcItem(i)) }));
    await pc.compactAll();
    folder.files.set('devices/dev-pc.json', pcDeviceFile());
    expect(folder.logs.get('dev-pc.jsonl')).toBe(''); // compacted: everything is in the snapshot
    connect(folder);
    folder.late = true;
    expect(await sync().pickFolder()).toEqual({ kind: 'skipped', reason: 'waiting' });
    expect(ownFiles(folder)).toEqual([]);
    folder.late = false;
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    expect(state().columns.map((c) => c.name)).toEqual(['Arbeit']);
    expect(Object.keys(state().items)).toHaveLength(1074);
  }, 30_000);

  it('ein Gerät, von dem nur der Snapshot da ist, gilt als gelesen: kein Warten, der Stand des Ordners wird übernommen', async () => {
    const folder = plainFolder(new MemoryTransport());
    const pc = new Remote('dev-pc', folder);
    await pc.sync(() => ({ ...emptySyncData(), columns: [column], items: [pcItem(1)] }));
    await pc.compactAll();
    folder.logs.delete('dev-pc.jsonl');
    folder.files.set('devices/dev-pc.json', pcDeviceFile());
    connect(folder);
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    expect(state().columns.map((c) => c.name)).toEqual(['Arbeit']);
  });

  it('nach 10 Minuten Warten: „Weiter warten“ beginnt neu, „Trotzdem hochladen“ lädt den Stand dieses Geräts hoch', async () => {
    const folder = plainFolder(new LateListing());
    folder.files.set('devices/dev-pc.json', pcDeviceFile());
    folder.late = true;
    connect(folder);
    expect(await sync().pickFolder()).toEqual({ kind: 'skipped', reason: 'waiting' });
    expect(syncIndicator(sync())).toBe('syncing'); // still underway, no „Aktion nötig“
    now += WAIT_CHOICE_MS - 1;
    await sync().syncNow();
    expect(sync().waiting).toMatchObject({ long: false });
    now += 1;
    await sync().syncNow();
    expect(sync().waiting).toMatchObject({ since: T0, long: true, canUpload: true });
    expect(syncIndicator(sync())).toBe('action');
    expect(syncIndicator({ ...sync(), waiting: undefined, problem: 'waiting' })).toBe('syncing');
    sync().keepWaiting();
    expect(sync().waiting).toMatchObject({ since: now, long: false });
    now += WAIT_CHOICE_MS;
    await sync().syncNow();
    expect(sync().waiting?.long).toBe(true);
    expect(await sync().uploadAnyway()).toMatchObject({ kind: 'synced' });
    expect(sync().waiting).toBeUndefined();
    expect(ownFiles(folder).some((k) => k.endsWith('.jsonl'))).toBe(true);
  });

  /** The PC's workspace (one column, three items) in a folder whose listing lags; the iPad has waited WAIT_CHOICE_MS. */
  async function waitedLong() {
    const folder = plainFolder(new LateListing());
    const pc = new Remote('dev-pc', folder);
    await pc.sync(() => ({ ...emptySyncData(), columns: [column], items: [1, 2, 3].map((i) => ({ ...pcItem(i), title: `PC ${i}` })) }));
    folder.files.set('devices/dev-pc.json', pcDeviceFile());
    connect(folder);
    folder.late = true;
    expect(await sync().pickFolder()).toEqual({ kind: 'skipped', reason: 'waiting' });
    now += WAIT_CHOICE_MS;
    await sync().syncNow();
    expect(sync().waiting).toMatchObject({ long: true, canUpload: true });
    return { folder, pc };
  }

  // R13-SU1-B3 (probe of Prüfung 1): „Trotzdem hochladen“ with mode 'upload' deleted every record of the PC once its files had
  // arrived between the waiting and the click
  it('„Trotzdem hochladen“, nachdem die Dateien des anderen Geräts inzwischen angekommen sind: nichts davon wird gelöscht, ein frisches Gerät übernimmt', async () => {
    const { folder, pc } = await waitedLong();
    folder.late = false; // iCloud delivers before the person clicks „Ja, hochladen“
    expect(await sync().uploadAnyway()).toMatchObject({ kind: 'synced' });
    expect(sync().waiting).toBeUndefined();
    expect((await pc.sync()).data.items.map((i) => i.title).sort()).toEqual(['PC 1', 'PC 2', 'PC 3']);
    expect(state().columns.map((c) => c.name)).toEqual(['Arbeit']);
    expect(Object.values(state().items).map((i) => i.title).sort()).toEqual(['PC 1', 'PC 2', 'PC 3']);
  });

  it('„Trotzdem hochladen“ auf einem Gerät mit eigenem Bestand, nachdem die Dateien angekommen sind: es fragt wie beim ersten Abgleich, nichts geschrieben', async () => {
    await state().createItem({ title: 'Vom iPad', columnId: state().columns[0].id, week: '2026-W45' });
    const { folder, pc } = await waitedLong();
    folder.late = false;
    expect(await sync().uploadAnyway()).toMatchObject({ kind: 'choice', choice: { folder: { items: 3 } } });
    expect(ownFiles(folder)).toEqual([]);
    expect((await pc.sync()).data.items.map((i) => i.title).sort()).toEqual(['PC 1', 'PC 2', 'PC 3']);
    expect(Object.values(state().items).map((i) => i.title)).toEqual(['Vom iPad']);
  });
});

describe('Leer, Spuren, wartet beim Wählen (V-4)', () => {
  it('ein Ordner, der Manifest und devices/ erst nach 5 s zeigt: kein zweites Manifest, das Gerät tritt mit dem Schlüssel bei', async () => {
    const cloud = new CloudFolder({ minDelayMs: 5000, maxDelayMs: 5000, now: T0 });
    const port = webCryptoPort();
    const pcT = cloud.view('pc');
    const w = await createWorkspace(port, 'dev-pc', cloud.now);
    expect(await pcT.createFile(MANIFEST_FILE, encodeManifest(w.manifest))).toBe(true);
    const cipher = createCipher(port, w.manifest.workspaceId, w.key);
    const hlc = packHlc(tickHlc(zeroHlc('dev-pc'), cloud.now));
    await runSync(pcT, { hlc, outbox: diffToOps(emptySyncData(), { ...emptySyncData(), columns: [column], items: [pcItem(1)] }, hlc, 'dev-pc') }, 'dev-pc', () => cloud.now, { cipher });
    await pcT.writeFile('devices/dev-pc.json', pcDeviceFile());
    connect(cloud.view('ipad'), { encrypted: true, cloud });
    expect(await cloud.view('ipad').listFiles('')).toEqual([]); // right now nothing has arrived here
    expect(await sync().pickFolder()).toEqual({ kind: 'workspace', prompt: 'join' });
    expect([...cloud.files.keys()].filter((p) => p.startsWith('manifest'))).toEqual([MANIFEST_FILE]);
    expect(await sync().submitRecoveryKey(w.recoveryCode)).toMatchObject({ kind: 'synced' });
    expect(state().columns.map((c) => c.name)).toEqual(['Arbeit']);
    expect([...cloud.files.keys()].filter((p) => p.startsWith('manifest'))).toEqual([MANIFEST_FILE]);
  });

  it('ein leerer verzögerter Ordner mit dem Rest der Probe (shoji-probe/x/ping.json) ist leer – das Manifest kommt erst nach der Bestätigung', async () => {
    const cloud = new CloudFolder({ maxDelayMs: 10_000, now: T0 });
    cloud.put('shoji-probe/x/ping.json', '{"ping":1}');
    connect(cloud.view('ipad'), { encrypted: true, cloud });
    const first = await sync().pickFolder();
    expect(first).toEqual({ kind: 'workspace', prompt: 'create' });
    expect(sync().prompt).toEqual({ kind: 'create' });
    expect(CREATE_EMPTY_TEXT).toBe('Der Ordner ist leer – neuen Arbeitsbereich anlegen?');
    expect(cloud.now - T0).toBeGreaterThanOrEqual(10_000); // two looks, ten seconds apart
    expect(cloud.dump().has(MANIFEST_FILE)).toBe(false);
    // an automatic run does not create either
    expect(await sync().syncNow({ auto: true })).toEqual({ kind: 'skipped', reason: 'prompt-pending' });
    // R13-SU1-B4: after „Neu anlegen“ one look at once, not another ten seconds of „Gleicht ab …“
    const asked = cloud.now;
    expect(await sync().confirmCreate()).toMatchObject({ kind: 'synced' });
    expect(cloud.now - asked).toBeLessThan(LIST_SETTLE_MS);
    expect(cloud.dump().has(MANIFEST_FILE)).toBe(true);
    expect(sync().prompt?.kind).toBe('recovery-key');
    expect(cloud.dump().get('shoji-probe/x/ping.json')).toBe('{"ping":1}');
  });

  it('kommt zwischen Frage und Bestätigung das Manifest eines anderen Geräts an, wird beigetreten statt angelegt', async () => {
    const cloud = new CloudFolder({ minDelayMs: 30_000, maxDelayMs: 30_000, now: T0 });
    connect(cloud.view('ipad'), { encrypted: true, cloud });
    const w = await createWorkspace(webCryptoPort(), 'dev-pc', cloud.now);
    await cloud.view('pc').createFile(MANIFEST_FILE, encodeManifest(w.manifest)); // arrives on the iPad after 30 s
    expect(await sync().pickFolder()).toEqual({ kind: 'workspace', prompt: 'create' });
    cloud.advance(30_000);
    expect(await sync().confirmCreate()).toEqual({ kind: 'workspace', prompt: 'join' });
    expect(cloud.latest(MANIFEST_FILE)?.writer).toBe('pc');
    expect(cloud.files.size).toBe(1);
  });

  it('Spuren eines Arbeitsbereichs ohne Manifest (verschlüsseltes Log eines anderen Geräts): es wartet, nie „nicht leer“, nichts geschrieben', async () => {
    const folder = new MemoryTransport();
    folder.logs.set('dev-pc.jsonl', '{"deviceId":"dev-pc","enc":"QUJD","kid":"0123456789abcdef","seq":1,"v":2,"ws":"0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f"}\n');
    connect(folder, { encrypted: true });
    const before = JSON.stringify([...folder.logs, ...folder.snapshots, ...folder.files]);
    expect(await sync().pickFolder()).toEqual({ kind: 'skipped', reason: 'waiting' });
    expect(sync().error).toBeUndefined();
    expect(sync().waiting).toMatchObject({ canUpload: false });
    expect(JSON.stringify([...folder.logs, ...folder.snapshots, ...folder.files])).toBe(before);
  });
});
