// Austausch mit Sync (r13-sr1, Auftrag runde13-release-1.0 Paket SR1): Import, Ersetzen, Zurückspielen und Beitritt bei verbundenem
// Sync – syncStore gegen den echten appStore (Dexie über fake-indexeddb) und einen Ordner im Speicher; das zweite Gerät rechnet
// direkt mit runSync. Übernommen aus der Sync-Analyse SA0 (`.werkstatt/release-1.0/sa0/store.test.ts`): A2 (a) als Rückfalltest
// (P-SR1-1); A2 (b) neu geschrieben (P-SR1-2). Dazu: „Zusammenführen“ bei der ersten Wahl als ein Weg für den Beitritt mit eigenen
// Daten und das Zurückspielen einer Sicherung (P-SR1-3), die Vorwahl (Anforderung 5, P-SR1-5, P-SR1-6), „frisches Gerät tritt bei“
// mit noch nicht gelisteten Logs (P-SR1-4), Warten (V-4), die Sicherung vor jedem ersetzenden Weg (Anforderung 6) und das Freigeben
// der `blob:`-Adressen nach dem Import (Anforderung 3).

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Column, Item, TimeRange } from '../../src/core/domain/types';
import { planImport } from '../../src/core/exchange/importModes';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { parseExportBundle, type ExportBundle } from '../../src/core/store/repository';
import type { WorkspaceKey } from '../../src/core/sync/aesGcm';
import { runSync } from '../../src/core/sync/engine';
import { packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { createSyncState } from '../../src/core/sync/merge';
import { diffToOps } from '../../src/core/sync/ops';
import { encodeSnapshot } from '../../src/core/sync/snapshot';
import type { SyncData } from '../../src/core/sync/schema';
import { sha256Hex } from '../../src/core/sync/sha256';
import { MANIFEST_FILE, MemoryTransport, type SyncTransport } from '../../src/core/sync/transport';
import { encodeDeviceFile, encodeManifest, SYNC_FORMAT } from '../../src/core/sync/workspace';
import type { SyncFolder, SyncKeyStore } from '../../src/platform/sync/types';
import type { SchedulerHost } from '../../src/core/store/backupRun';
import { createAssetStore, releaseAssetUrls, assetStore as webAssets, assetUrl as webAssetUrl } from '../../src/platform/assets/assetStore.web';
import { createBackupStore } from '../../src/platform/backups/backups.web';
import { readBackupTables } from '../../src/platform/backups/tables.web';
import type { BackupStore } from '../../src/platform/backups/types';
import { importAfterBackup } from '../../src/ui/settings/dataPackage';
import { getRepository, setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import { type BackupActions, createBackupActions } from '../../src/ui/state/backupActions';
import { releaseUnusedAssetUrls } from '../../src/ui/state/mediaActions';
import { importWithSync, resetSyncForTests, SYNC_FLAGS, type SyncBackupEvent, type SyncPlatform, useSyncStore } from '../../src/ui/state/syncStore';
import { webCryptoPort } from './webCryptoPort';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o.ios ?? o.native ?? o.default } }));
// requirement 3: whether the import frees the addresses (the web's store itself is checked below in „blob:-Adressen“)
vi.mock(import('../../src/ui/state/mediaActions'), async (original) => ({ ...(await original()), releaseUnusedAssetUrls: vi.fn(async () => 0) }));
// R13-SR1-B2: the import as the settings start it (dataPackage.ts importAfterBackup) – its backup goes to this test's backups
// (`hooks.actions`, like backupService.backupBefore in the app); the page's neighbours of dataPackage.ts stay out
const hooks = vi.hoisted(() => ({ actions: undefined as undefined | { takeEventBackup(event: string): Promise<object> } }));
vi.mock('../../src/ui/state/backupService', () => ({
  backupService: () => hooks.actions,
  backupBefore: async (event: string) => {
    try {
      return { ok: true, ...(await hooks.actions!.takeEventBackup(event)) };
    } catch (e) {
      return { ok: false, reason: String(e) };
    }
  },
}));
vi.mock('../../src/ui/app/StoreBoot', () => ({ exportNote: () => '', exportOutcomeOf: () => undefined }));
vi.mock('../../src/platform/files', () => ({ DATA_IMPORT_ACCEPT: '', MIME: { json: 'application/json' }, pickFiles: vi.fn(), saveBinaryFile: vi.fn() }));

const PLAIN_WS = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';
const PROBE_WS = '1e1e1e1e-1e1e-4e1e-8e1e-1e1e1e1e1e1e';
const DEVICE = { name: 'Test-Gerät', platform: 'web', appVersion: '0.1.0' };
const T0 = Date.UTC(2026, 9, 9, 8, 0, 0);
const state = () => useAppStore.getState();
const sync = () => useSyncStore.getState();

function plainFolder<T extends MemoryTransport>(t: T, workspaceId = PLAIN_WS): T {
  t.files.set(MANIFEST_FILE, encodeManifest({ format: SYNC_FORMAT, formatVersion: 2, workspaceId, createdAt: '2026-10-26T00:00:00.000Z', createdBy: 'dev-b', encryption: null }));
  return t;
}

/** Like plainFolder, and dev-b (its creator) has synced once with nothing – else a first sync waits for its files (V-4). */
function syncedFolder<T extends MemoryTransport>(t: T, workspaceId = PLAIN_WS): T {
  plainFolder(t, workspaceId).snapshots.set('dev-b.json', encodeSnapshot(createSyncState(), 'dev-b', packHlc({ wall: Date.UTC(2026, 9, 26), counter: 0, node: 'dev-b' })));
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

/** Folder pick in memory: `next` names the folder the dialog gives (by default always the same). */
function memoryPlatform(next: () => SyncFolder): SyncPlatform {
  let remembered: SyncFolder | undefined;
  return {
    isAvailable: () => true,
    unavailableReason: () => undefined,
    pick: async () => (remembered = next()),
    restore: async () => remembered,
    forget: async () => {
      remembered = undefined;
    },
  };
}

let n = 0;
/** The database of the current store (the backups below read it as a snapshot, like tables.web.ts in the app). */
let dbName = '';
async function freshStore() {
  dbName = `sr1-${Date.now()}-${n++}`;
  const r = createRepository(createDb(dbName));
  setRepositoryForTests(r);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await useAppStore.getState().init();
  return r;
}

/** The backups the sync took (requirement 6): the reason and this device's item titles at that moment. */
let backups: { event: SyncBackupEvent; titles: string[] }[];

function connect(t: SyncTransport, options: { name?: string; next?: () => SyncFolder; backup?: (event: SyncBackupEvent) => Promise<{ ok: true } | { ok: false; reason: string }> } = {}) {
  const backup =
    options.backup ??
    (async (event: SyncBackupEvent) => {
      backups.push({ event, titles: localTitles() });
      return { ok: true as const };
    });
  resetSyncForTests({
    crypto: webCryptoPort(),
    keys: memoryKeyStore(),
    device: () => DEVICE,
    allowPlaintext: true,
    remote: undefined,
    platform: memoryPlatform(options.next ?? (() => ({ name: options.name ?? 'Shoji', transport: t }))),
    backup,
  });
}

/** A second device straight on runSync (like Remote in syncStore.test.ts). */
class Remote {
  hlc: string | undefined;
  constructor(
    readonly id: string,
    readonly transport: SyncTransport,
  ) {}
  async sync(change?: (data: SyncData) => SyncData) {
    let r = await runSync(this.transport, { hlc: this.hlc, outbox: [] }, this.id, () => Date.now());
    this.hlc = r.hlc;
    if (change) {
      const tick = packHlc(tickHlc(unpackHlc(this.hlc) ?? zeroHlc(this.id), Date.now()));
      r = await runSync(this.transport, { hlc: tick, outbox: diffToOps(r.data, change(structuredClone(r.data)), tick, this.id) }, this.id, () => Date.now());
      this.hlc = r.hlc;
    }
    return r;
  }
}

class FlakyTransport extends MemoryTransport {
  offline = false;
  async listLogs(): Promise<string[]> {
    if (this.offline) throw new Error('Ordner offline');
    return super.listLogs();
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

const column = (id: string, name: string, order: number, colorKey: Column['colorKey'] = 'blue'): Column => ({ id, name, colorKey, order, createdAt: T0, updatedAt: T0 });
const item = (id: string, title: string, columnId: string): Item => ({ id, title, columnId, week: '2026-W45', sortKey: 'a0', createdAt: T0, updatedAt: T0 });
const range = (id: string, name: string, from: string, to: string, order: number): TimeRange => ({ id, name, from, to, order });

/** The PC's workspace: its columns „Arbeit“ and „Medizin“, one time range, one item. */
async function pcFolder<T extends MemoryTransport>(t: T): Promise<{ folder: T; pc: Remote }> {
  const folder = plainFolder(t);
  const pc = new Remote('dev-b', folder);
  await pc.sync((d) => ({
    ...d,
    columns: [column('pc-c1', 'Arbeit', 0), column('pc-c2', 'Medizin', 1, 'red')],
    timeRanges: [range('pc-t1', 'Morgens', '07:00', '09:00', 0)],
    items: [item('pc-i1', 'Vom PC', 'pc-c1')],
  }));
  return { folder, pc };
}

const contents = (t: MemoryTransport) => JSON.stringify([[...t.logs].sort(), [...t.snapshots].sort(), [...t.files].sort()]);
const titles = (data: Pick<SyncData, 'items'>) => data.items.map((i) => i.title).sort();
const localTitles = () => Object.values(state().items).map((i) => i.title).sort();
const columnNames = (data: Pick<SyncData, 'columns'>) => [...data.columns].sort((a, b) => a.order - b.order).map((c) => c.name);
const createItem = (title: string, columnId = state().columns[0].id): Promise<Item> => state().createItem({ title, columnId, week: '2026-W45' });
const importDeps = { newId: () => globalThis.crypto.randomUUID(), label: () => 'Import', now: Date.now() };
const exported = async () => JSON.parse(await state().exportJson()) as Record<string, unknown[]> & { items: Item[] };

beforeEach(async () => {
  backups = [];
  vi.mocked(releaseUnusedAssetUrls).mockClear();
  await freshStore();
});

describe('A2 Austausch (R13-S-REST)', () => {
  it('(a) scheitert das Hochladen nach „Ersetzen“, ersetzt der nächste Lauf trotzdem auf allen Geräten', async () => {
    const folder = plainFolder(new FlakyTransport());
    connect(folder);
    await createItem('Geht');
    const stays = await createItem('Bleibt');
    await sync().pickFolder();
    const b = new Remote('dev-b', folder);
    await b.sync();
    const json = JSON.parse(await state().exportJson()) as Record<string, unknown[]>;
    json.items = (json.items as Item[]).filter((i) => i.id === stays.id);
    const file = parseExportBundle(JSON.stringify(json));
    folder.offline = true;
    const deps = { newId: () => globalThis.crypto.randomUUID(), label: () => 'Import', now: Date.now() };
    const { upload } = await importWithSync('replace', () => state().applyImport((local) => planImport(local, { kind: 'backup', bundle: file }, 'replace', deps), 'Ersetzt'));
    expect(upload).toMatchObject({ kind: 'failed' });
    folder.offline = false;
    const next = await sync().syncNow();
    expect(next).toMatchObject({ kind: 'synced' });
    expect((await b.sync()).data.items.map((i) => i.title)).toEqual(['Bleibt']);
  });

  it('(b) „Zusammenführen“ beim Import, während die erste Wahl wartet: nichts geschrieben, die Wahl folgt dem Bestand; danach „Zusammenführen“ bringt Datei, Gerät und Ordner auf alle Geräte', async () => {
    const { folder, pc } = await pcFolder(new MemoryTransport());
    connect(folder);
    await createItem('Hier');
    expect(await sync().pickFolder()).toMatchObject({ kind: 'choice' });
    expect(sync().choice).toMatchObject({ preset: 'merge', local: { items: 1 } });
    const written = contents(folder);
    const json = await exported();
    json.items = [{ ...json.items[0], id: globalThis.crypto.randomUUID(), title: 'Aus der Datei', updatedAt: Date.now() }];
    const file = parseExportBundle(JSON.stringify(json));
    const { result, upload } = await importWithSync('merge', () => state().applyImport((local) => planImport(local, { kind: 'backup', bundle: file }, 'merge', importDeps), 'Import'));
    expect(result.changes).toBe(1);
    // no run before or after: the choice would only be asked again – the folder is as it was, the choice counts the import
    expect(contents(folder)).toBe(written);
    expect(upload).toMatchObject({ kind: 'choice', choice: { preset: 'merge', local: { items: 2 } } });
    expect(sync().choice).toMatchObject({ preset: 'merge', local: { items: 2 } });
    expect(await sync().resolveChoice('merge')).toMatchObject({ kind: 'synced' });
    expect(titles((await pc.sync()).data)).toEqual(['Aus der Datei', 'Hier', 'Vom PC']);
    expect(localTitles()).toEqual(['Aus der Datei', 'Hier', 'Vom PC']);
  });

  it('(b) ein ZIP mit „Zusammenführen“ an einem verbundenen Gerät kommt auf allen Geräten an: dort danach die Vereinigung (Prüfsumme)', async () => {
    const { folder, pc } = await pcFolder(new MemoryTransport());
    connect(folder);
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' }); // fresh: takes the PC's state without a question
    // the old iPad app's export: one item the PC has (older), two of its own
    const json = await exported();
    json.items = [
      { ...item('pc-i1', 'Vom PC (alt)', 'pc-c1'), updatedAt: T0 - 1 },
      item('ipad-1', 'Altes iPad 1', 'pc-c2'),
      item('ipad-2', 'Altes iPad 2', 'pc-c2'),
    ];
    const file = parseExportBundle(JSON.stringify(json));
    const { upload } = await importWithSync('merge', () => state().applyImport((local) => planImport(local, { kind: 'backup', bundle: file }, 'merge', importDeps), 'Import'));
    expect(upload).toMatchObject({ kind: 'synced' });
    const sum = (data: Pick<SyncData, 'items'>) => sha256Hex(JSON.stringify(data.items.map((i) => [i.id, i.title]).sort()));
    const union = { items: [item('pc-i1', 'Vom PC', 'pc-c1'), item('ipad-1', 'Altes iPad 1', 'pc-c2'), item('ipad-2', 'Altes iPad 2', 'pc-c2')] };
    expect(sum((await pc.sync()).data)).toBe(sum(union));
    expect(localTitles()).toEqual(['Altes iPad 1', 'Altes iPad 2', 'Vom PC']);
  });
});

describe('„Zusammenführen“ bei der ersten Wahl (Anforderungen 4 und 5, P-SR1-3)', () => {
  // Schluss-Nachbesserung Los 1.1-WN (R14-WN2-B3, Querweg erster Abgleich): an own item in a time range that overlaps one of the
  // folder's goes into that one (r14-wn2) – the toast says so, as the import's toast does
  it('R14-WN2-B3: ein eigenes Element in einem überschneidenden Zeitbereich kommt mit, und die Meldung nennt es', async () => {
    const { folder, pc } = await pcFolder(new MemoryTransport());
    connect(folder);
    // an own time range (renamed, so the device's list is its own and comes in): 08:00–12:00 overlaps the PC's „Morgens“ 07:00–09:00
    const vormittag = { ...state().timeRanges.find((t) => t.name === 'Vormittag')!, name: 'Frühdienst' };
    expect(await state().updateTimeRanges(state().timeRanges.map((t) => (t.id === vormittag.id ? vormittag : t)), 'Zeitbereich umbenannt')).toBe(true);
    await state().createItem({ title: 'Am Vormittag', columnId: state().columns[0].id, week: '2026-W45', date: '2026-11-04', timeRangeId: vormittag.id });
    // before: the choice names what does not fit and where it goes
    const asked = await sync().pickFolder();
    expect(asked).toMatchObject({ kind: 'choice', choice: { preset: 'merge' } });
    const lines = asked?.kind === 'choice' ? (asked.choice.mergeFit ?? []) : [];
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^Zeitbereich „Frühdienst“ 08:00–12:00 überschneidet sich mit „Morgens“ 07:00–09:00: 1 Element kommt in „Morgens“/);
    const outcome = await sync().resolveChoice('merge');
    expect(outcome).toMatchObject({ kind: 'synced', moved: 1 });
    expect(state().toast?.text).toContain('1 in anderem Zeitbereich');
    const there = (await pc.sync()).data;
    expect(there.items.find((i) => i.title === 'Am Vormittag')?.timeRangeId).toBe('pc-t1');
  });

  it('Beitritt mit eigenen Daten: „Zusammenführen“ vorgewählt; danach beide Stände auf beiden Geräten, ohne Doppelte, ohne die Standard-Spalten und -Zeitbereiche des beitretenden Geräts; vorher die Sicherung', async () => {
    const { folder, pc } = await pcFolder(new MemoryTransport());
    connect(folder);
    const medizin = state().columns.find((c) => c.name === 'Medizin')!;
    await createItem('Vom iPad', medizin.id);
    expect(await sync().pickFolder()).toMatchObject({ kind: 'choice', choice: { preset: 'merge', local: { items: 1, columns: 4, timeRanges: 3 }, folder: { items: 1, columns: 2 } } });
    expect(await sync().resolveChoice('merge')).toMatchObject({ kind: 'synced' });
    // requirement 6: the backup came before anything changed – it saw this device's state
    expect(backups).toEqual([{ event: 'vor-zusammenfuehren', titles: ['Vom iPad'] }]);
    const there = (await pc.sync()).data;
    expect(titles(there)).toEqual(['Vom PC', 'Vom iPad']);
    // no column and no time range of the joining device's defaults – its item lies in the PC's „Medizin“
    expect(columnNames(there)).toEqual(['Arbeit', 'Medizin']);
    expect(there.timeRanges.map((t) => t.name)).toEqual(['Morgens']);
    expect(there.items.find((i) => i.title === 'Vom iPad')?.columnId).toBe('pc-c2');
    expect(localTitles()).toEqual(['Vom PC', 'Vom iPad']);
    expect(columnNames({ columns: state().columns })).toEqual(['Arbeit', 'Medizin']);
    // the next run has nothing to do
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', changes: 0, appended: 0 });
  });

  it('frisches Gerät tritt bei (P-SR1-4): Manifest da, Logs noch nicht gelistet – es wartet; dann übernimmt es ohne Frage: gleiche Spaltenzahl wie am PC, 0 neue Spalten im Ordner', async () => {
    const { folder, pc } = await pcFolder(new LateListing());
    folder.files.set('devices/dev-b.json', encodeDeviceFile({ deviceId: 'dev-b', name: 'PC', platform: 'web', appVersion: '1.0.0', schemaVersion: 6, lastSyncAt: new Date(T0).toISOString() }));
    connect(folder);
    folder.late = true;
    const written = contents(folder);
    expect(await sync().pickFolder()).toMatchObject({ kind: 'skipped', reason: 'waiting' });
    expect(contents(folder)).toBe(written);
    folder.late = false;
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    expect(sync().choice).toBeUndefined();
    expect(state().columns.length).toBe(2);
    expect(columnNames((await pc.sync()).data)).toEqual(['Arbeit', 'Medizin']);
    expect(backups).toEqual([]); // nothing of its own replaced – nothing to back up
  });

  it('Gegenprobe: mit einer umbenannten Spalte ist „Zusammenführen“ vorgewählt; mit nur einem geänderten Zeitbereich ebenso', async () => {
    const { folder } = await pcFolder(new MemoryTransport());
    connect(folder);
    const first = state().columns[0];
    await state().putColumn({ ...first, name: 'Job', updatedAt: Date.now() });
    expect(await sync().pickFolder()).toMatchObject({ kind: 'choice', choice: { preset: 'merge' } });

    await freshStore();
    connect(folder);
    const ranges = state().timeRanges.map((t, i) => (i === 0 ? { ...t, to: '11:00' } : t));
    expect(await state().updateTimeRanges(ranges, 'Zeitbereich')).toBe(true);
    expect(await sync().pickFolder()).toMatchObject({ kind: 'choice', choice: { preset: 'merge' } });
  });

  it('Zurückspielen einer Sicherung bei verbundenem Sync: die nächste Wahl bietet „Zusammenführen“ (vorgewählt) – danach Sicherung und Ordner zusammen auf beiden Geräten', async () => {
    const folder = syncedFolder(new MemoryTransport());
    connect(folder);
    await createItem('Hier');
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    const json = await state().exportJson();
    await createItem('Später');
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    const b = new Remote('dev-b', folder);
    await b.sync((d) => ({ ...d, items: [...d.items, item('b-i1', 'Von B', d.columns[0].id)] }));
    // the backup comes back the old way (the binding goes with it): the next run asks which state counts
    await state().importJson(json);
    expect(localTitles()).toEqual(['Hier']);
    expect(await sync().syncNow()).toMatchObject({ kind: 'choice', choice: { preset: 'merge' } });
    expect(await sync().resolveChoice('merge')).toMatchObject({ kind: 'synced' });
    expect(localTitles()).toEqual(['Hier', 'Später', 'Von B']);
    expect(titles((await b.sync()).data)).toEqual(['Hier', 'Später', 'Von B']);
  });

  it('„Zusammenführen“ mit mehr Spalten, als das Board erlaubt: abgelehnt, bevor etwas geschrieben wird – Ordner und Bestand wie vorher, die Wahl bleibt', async () => {
    const folder = plainFolder(new MemoryTransport());
    const pc = new Remote('dev-b', folder);
    await pc.sync((d) => ({ ...d, columns: Array.from({ length: 8 }, (_, i) => column(`pc-c${i}`, `PC ${i}`, i)), items: [item('pc-i1', 'Vom PC', 'pc-c0')] }));
    connect(folder);
    const first = state().columns[0];
    await state().putColumn({ ...first, name: 'Eigene', updatedAt: Date.now() });
    await createItem('Hier');
    expect(await sync().pickFolder()).toMatchObject({ kind: 'choice', choice: { preset: 'merge' } });
    const written = contents(folder);
    const outcome = await sync().resolveChoice('merge');
    expect(outcome).toMatchObject({ kind: 'failed', message: expect.stringMatching(/Spalten/) });
    expect(contents(folder)).toBe(written);
    expect(localTitles()).toEqual(['Hier']);
    expect(sync().choice).toMatchObject({ preset: 'merge' });
  });

  it('P-SR1-5: war das Gerät an einen anderen Arbeitsbereich gebunden, ist „übernehmen“ vorgewählt – die Wahl nennt ihn; „Zusammenführen“ nur auf ausdrückliche Wahl', async () => {
    const probe = syncedFolder(new MemoryTransport(), PROBE_WS);
    const { folder, pc } = await pcFolder(new MemoryTransport());
    let pick = { name: 'Probe', transport: probe as SyncTransport };
    connect(probe, { next: () => pick });
    await createItem('Probe 1');
    await createItem('Probe 2');
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    // now the real folder: another workspace – reconnect, then the choice
    pick = { name: 'Shoji', transport: folder };
    expect(await sync().pickFolder()).toMatchObject({ kind: 'workspace', prompt: 'foreign' });
    expect(await sync().reconnectWorkspace()).toMatchObject({ kind: 'choice', choice: { preset: 'adopt', previous: 'Probe', local: { items: 2 } } });
    expect(await sync().resolveChoice('adopt')).toMatchObject({ kind: 'synced' });
    expect(backups).toEqual([{ event: 'vor-uebernehmen', titles: ['Probe 1', 'Probe 2'] }]);
    expect(localTitles()).toEqual(['Vom PC']);
    expect(titles((await pc.sync()).data)).toEqual(['Vom PC']);
    // the first sync with the new workspace is done: no earlier workspace any more
    expect(await getRepository().readFlag(SYNC_FLAGS.previousWorkspace)).toBeFalsy();
  });

  it('P-SR1-5 Gegenprobe: dasselbe Gerät nach „Trennen“ wieder am selben Arbeitsbereich – keine Nennung, eigene Daten wählen „Zusammenführen“ vor', async () => {
    const { folder } = await pcFolder(new MemoryTransport());
    connect(folder);
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    await sync().disconnect();
    await createItem('Offline dazu');
    const outcome = await sync().pickFolder();
    expect(outcome).toMatchObject({ kind: 'choice', choice: { preset: 'merge' } });
    expect(outcome.kind === 'choice' ? outcome.choice.previous : 'x').toBeUndefined();
  });

  it('P-SR1-6: Basis-Flag beschädigt, 3 wartende Änderungen – vorgewählt „Zusammenführen“, nach dem vorgewählten Weg alle 3 im Ordner', async () => {
    const { folder, pc } = await pcFolder(new MemoryTransport());
    connect(folder);
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    const repo = getRepository();
    // three changes not sent yet: a new item, a renamed item, a renamed column
    await createItem('Neu hier');
    const pcItem = state().items['pc-i1'];
    await state().applyAction('Titel', [{ itemId: pcItem.id, before: { title: pcItem.title }, after: { title: 'Vom PC, umbenannt' } }], false);
    const arbeit = state().columns.find((c) => c.id === 'pc-c1')!;
    await state().putColumn({ ...arbeit, name: 'Arbeit (neu)', updatedAt: Date.now() });
    await repo.writeFlag(SYNC_FLAGS.base, '{kaputt');
    const outcome = await sync().syncNow();
    expect(outcome).toMatchObject({ kind: 'choice', choice: { preset: 'merge' } });
    const preset = outcome.kind === 'choice' ? outcome.choice.preset : 'adopt';
    expect(await sync().resolveChoice(preset)).toMatchObject({ kind: 'synced' });
    const there = (await pc.sync()).data;
    expect(titles(there)).toEqual(['Neu hier', 'Vom PC, umbenannt']);
    expect(columnNames(there)).toEqual(['Arbeit (neu)', 'Medizin']);
  });

  it('„Zusammenführen“ und „übernehmen“ starten nicht, solange der Lauf wartet (V-4); „Ohne Sicherung“ nur auf Wunsch', async () => {
    const { folder } = await pcFolder(new LateListing());
    connect(folder);
    await createItem('Hier');
    expect(await sync().pickFolder()).toMatchObject({ kind: 'choice' });
    // the folder's files vanish from the listing (iCloud evicted them) – a run of the person waits, the choice stays
    folder.late = true;
    expect(await sync().syncNow()).toMatchObject({ kind: 'skipped', reason: 'waiting' });
    const written = contents(folder);
    for (const mode of ['merge', 'adopt'] as const) expect(await sync().resolveChoice(mode)).toMatchObject({ kind: 'skipped', reason: 'waiting' });
    expect(backups).toEqual([]);
    expect(contents(folder)).toBe(written);
    expect(localTitles()).toEqual(['Hier']);
  });
});

describe('Sicherung vor jedem ersetzenden Weg (Anforderung 6)', () => {
  const host: SchedulerHost = { now: () => performance.now(), wait: (ms) => new Promise((r) => setTimeout(r, ms)), idle: async () => undefined };

  /** This device's backups as the app takes them: backupActions over a store of their own, reading the current store's tables. */
  function backupsHere(): { store: BackupStore; actions: BackupActions } {
    const db = createDb(dbName);
    const store = createBackupStore(`sr1-backups-${Date.now()}-${n++}`);
    const actions = createBackupActions({ store, readTables: () => readBackupTables(undefined, db), host, watchInput: () => () => undefined, newId: () => globalThis.crypto.randomUUID(), mode: () => ({ mode: 'aus', set: false }) });
    hooks.actions = actions;
    return { store, actions };
  }

  /** Whether one of the backups holds exactly these item titles (this device's state before a way). */
  async function held(store: BackupStore, before: string[]): Promise<boolean> {
    for (const meta of await store.list()) {
      const record = await store.read(meta.id);
      if (record && JSON.stringify(parseExportBundle(record.json).items.map((i) => i.title).sort()) === JSON.stringify(before)) return true;
    }
    return false;
  }

  /** Every way that replaces or merges this device's data: the three of the first choice, „Ersetzen“ at the import and at restoring. */
  const WAYS = [
    { way: 'adopt', events: ['vor-uebernehmen'] },
    { way: 'merge', events: ['vor-zusammenfuehren'] },
    { way: 'upload', events: [] },
    { way: 'import-replace', events: ['vor-import'] },
    { way: 'restore-replace', events: ['vor-wiederherstellen'] },
  ] as const;

  /** One way on a fresh device with sync connected; `skip` = its „Ohne Sicherung“ route (the counter's counter-case). */
  async function runWay(way: (typeof WAYS)[number]['way'], skip: boolean): Promise<{ changed: boolean; held: boolean; events: string[] }> {
    await freshStore();
    const { store, actions } = backupsHere();
    // the sync's backup port as in the app (backupService.backupBefore), over this test's backups
    const port = async (event: SyncBackupEvent) => {
      try {
        await actions.takeEventBackup(event);
        return { ok: true as const };
      } catch (e) {
        return { ok: false as const, reason: String(e) };
      }
    };
    let before: string[];
    if (way === 'adopt' || way === 'merge' || way === 'upload') {
      const { folder } = await pcFolder(new MemoryTransport());
      connect(folder, { backup: port });
      await createItem('Eigenes');
      expect(await sync().pickFolder()).toMatchObject({ kind: 'choice' });
      before = localTitles();
      expect(await sync().resolveChoice(way, { withoutBackup: skip })).toMatchObject({ kind: 'synced' });
    } else {
      connect(syncedFolder(new MemoryTransport()), { backup: port });
      await createItem('Alt');
      expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
      if (way === 'import-replace') {
        const json = await exported();
        json.items = [{ ...json.items[0], id: globalThis.crypto.randomUUID(), title: 'Aus der Datei', updatedAt: Date.now() }];
        before = localTitles();
        const source = { kind: 'backup' as const, bundle: parseExportBundle(JSON.stringify(json)) };
        expect(await importAfterBackup(source, 'replace', { withoutBackup: skip })).toMatchObject({ kind: 'imported' });
      } else {
        const { head } = await actions.takeEventBackup('von-hand');
        await createItem('Neu');
        before = localTitles();
        expect(await actions.restore(await actions.prepareRestore(head.id), 'replace', { withoutBackup: skip })).toMatchObject({ kind: 'imported', upload: { kind: 'synced' } });
      }
    }
    const changed = JSON.stringify(localTitles()) !== JSON.stringify(before);
    return { changed, held: await held(store, before), events: (await store.list()).map((m) => m.name).filter((x) => x !== 'von-hand') };
  }

  it('jeder Weg, der den Bestand dieses Geräts ersetzt oder zusammenführt (erste Wahl, Import und Wiederherstellen mit „Ersetzen“), sichert ihn vorher – „hochladen“ ändert ihn nicht und braucht keine; 0 Wege ohne Sicherung, Gegenfall „Ohne Sicherung“: alle 4 gezählt', async () => {
    let withoutBackup = 0;
    for (const { way, events } of WAYS) {
      const out = await runWay(way, false);
      if (out.changed && !out.held) withoutBackup++;
      expect(out.events).toEqual(events);
    }
    expect(withoutBackup).toBe(0);
    // counter-case in the same run: every way on its „Ohne Sicherung“ route – the counter finds each one that changes the data
    let counted = 0;
    let changing = 0;
    for (const { way } of WAYS) {
      const out = await runWay(way, true);
      if (out.changed) changing++;
      if (out.changed && !out.held) counted++;
      expect(out.events).toEqual([]);
    }
    expect(changing).toBe(4);
    expect(counted).toBe(4);
  });

  it('scheitert die Sicherung, ändert sich nichts und die Wahl bleibt; „Ohne Sicherung“ geht dann ohne', async () => {
    const { folder, pc } = await pcFolder(new MemoryTransport());
    let calls = 0;
    connect(folder, {
      backup: async () => {
        calls++;
        return { ok: false, reason: 'Kein Speicher frei.' };
      },
    });
    await createItem('Hier');
    expect(await sync().pickFolder()).toMatchObject({ kind: 'choice' });
    const written = contents(folder);
    expect(await sync().resolveChoice('adopt')).toEqual({ kind: 'skipped', reason: 'backup-failed', message: 'Kein Speicher frei.' });
    expect(contents(folder)).toBe(written);
    expect(localTitles()).toEqual(['Hier']);
    expect(sync().choice).toBeDefined();
    expect(await sync().resolveChoice('merge', { withoutBackup: true })).toMatchObject({ kind: 'synced' });
    expect(calls).toBe(1);
    expect(titles((await pc.sync()).data)).toEqual(['Hier', 'Vom PC']);
  });
});

describe('blob:-Adressen nach dem Import (Anforderung 3, ADR 0016 Punkt 7)', () => {
  it('der Import gibt die Adressen der Bilder frei, die nichts mehr nutzt – bei jedem Weg mit und ohne Sync', async () => {
    const folder = syncedFolder(new MemoryTransport());
    connect(folder);
    await createItem('Hier');
    const file: ExportBundle = parseExportBundle(await state().exportJson());
    await importWithSync('replace', () => state().applyImport((local) => planImport(local, { kind: 'backup', bundle: file }, 'replace', importDeps), 'Ersetzt'));
    expect(releaseUnusedAssetUrls).toHaveBeenCalledTimes(1);
    await sync().pickFolder();
    await importWithSync('merge', () => state().applyImport((local) => planImport(local, { kind: 'backup', bundle: file }, 'merge', importDeps), 'Import'));
    expect(releaseUnusedAssetUrls).toHaveBeenCalledTimes(2);
  });

  it('der Web-Speicher gibt genau die Adressen frei, die nicht behalten werden – die Bytes bleiben, eine neue Adresse kommt auf Nachfrage', async () => {
    expect(createAssetStore).toBeTypeOf('function');
    const used = `sha256-${'a'.repeat(64)}`;
    const unused = `sha256-${'b'.repeat(64)}`;
    for (const id of [used, unused]) await webAssets.put(id, 'preview', new Uint8Array([1, 2, 3]), 'image/png');
    const revoked: string[] = [];
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => void revoked.push(url));
    const kept = await webAssetUrl(used, 'preview');
    const gone = await webAssetUrl(unused, 'preview');
    expect(kept).toMatch(/^blob:/);
    expect(gone).toMatch(/^blob:/);
    expect(releaseAssetUrls(new Set([used]))).toBe(1);
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(revoked).toEqual([gone]);
    expect(await webAssetUrl(used, 'preview')).toBe(kept); // still the same address
    const again = await webAssetUrl(unused, 'preview');
    expect(again).toMatch(/^blob:/);
    expect(again).not.toBe(gone);
    expect(await webAssets.get(unused, 'preview')).toBeDefined();
    revoke.mockRestore();
  });
});
