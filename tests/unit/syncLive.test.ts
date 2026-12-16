// Live and fast at the real syncStore (r13-su2 requirements 1 to 3, P-SU2-3, AZ-4, AZ-5; Dexie over fake-indexeddb): the folder is
// asked for foreign changes (iOS: folderStore.changes over the iCloud double, web: fsaTransport over the FSA stand-in) – no HTTP
// connection needed, own writes never count; a found change runs at once, also within the throttle; a run that waits for iCloud
// tries again after 3, 6 and 12 s; leaving the foreground makes exactly one run with the grace when changes wait, then nothing
// touches the target until the return; changes a run could not send stand in the state („n Änderungen noch nicht hochgeladen“).
// Taken over from SA0 (V-2): store „A6 Änderungsabfrage beim Ordner“ – moved onto folder doubles with a change query (P-SU2-3: the
// SA0 case used MemoryTransport, which has none; its expectation stays: a foreign change starts a run without start, return or own
// change) – and pruefung/vollstaendigkeit „P-SU2-3“ (a change that still loads when first read).

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Column, Item } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { WorkspaceKey } from '../../src/core/sync/aesGcm';
import { FileStoreError, type FileStore, type ReadResult, type RemoteEntry } from '../../src/core/sync/fileStore';
import { folderTransport, SYNC_FOLDER_HANDLE } from '../../src/core/sync/folderStore';
import { httpTransport } from '../../src/core/sync/httpTransport';
import { CHANGE_DEBOUNCE_MS, FOLDER_POLL_MS, WAIT_RETRY_MS } from '../../src/core/sync/schedule';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import { MANIFEST_FILE, type SyncTransport } from '../../src/core/sync/transport';
import { encodeManifest, SYNC_FORMAT } from '../../src/core/sync/workspace';
import { fsaTransport } from '../../src/platform/sync/transport.web';
import type { SyncFolder, SyncKeyStore } from '../../src/platform/sync/types';
import { setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import {
  type ChangeTimer,
  OWN_SNAPSHOT_BROKEN_TEXT,
  pollRemoteChanges,
  resetSyncForTests,
  syncIndicator,
  syncOnLeave,
  syncOnReturn,
  type SyncPlatform,
  syncStateLabel,
  useSyncStore,
  watchLocalChanges,
  watchRemoteChanges,
} from '../../src/ui/state/syncStore';
import { FakeDir } from '../fakes/fsaFolder';
import { IcloudWorld } from '../fakes/icloudFolder';
import { StoreDevice } from './syncStoreDevice';
import { webCryptoPort } from './webCryptoPort';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

const WS = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';
const T0 = Date.UTC(2026, 10, 14, 8, 0, 0);
const sync = () => useSyncStore.getState();
const state = () => useAppStore.getState();
const manifestText = encodeManifest({ format: SYNC_FORMAT, formatVersion: 2, workspaceId: WS, createdAt: '2026-11-01T00:00:00.000Z', createdBy: 'dev-pc', encryption: null });
const column: Column = { id: 'pc-c1', name: 'Arbeit', colorKey: 'blue', order: 0, createdAt: T0, updatedAt: T0 };
const pcItem = (i: number, title = `Element ${i}`): Item => ({ id: `pc-i${i}`, title, columnId: 'pc-c1', week: '2026-W46', sortKey: `a${i}`, createdAt: T0, updatedAt: T0 });
const titles = () => Object.values(state().items).map((i) => i.title).sort();
const renamed = (title: string, at: number) => (d: SyncData) => ({ ...d, items: d.items.map((i) => (i.id === 'pc-i1' ? { ...i, title, updatedAt: at } : i)) });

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

/** A platform over `transport`; `grace` counts the starts and ends of the system's grace when leaving. */
function platformOf(transport: SyncTransport, grace?: { starts: number; ends: number }): SyncPlatform {
  let remembered: SyncFolder | undefined;
  return {
    isAvailable: () => true,
    unavailableReason: () => undefined,
    pick: async () => (remembered = { name: 'iCloud Drive › Shoji', transport }),
    restore: async () => remembered,
    forget: async () => {
      remembered = undefined;
    },
    ...(grace ? { backgroundGrace: async (start: boolean) => void (start ? grace.starts++ : grace.ends++) } : {}),
  };
}

/** Timers by hand on a clock of their own: `due()` fires every timer up to `to` in order. */
function manualTimers(clock: { now: number; advance?: (ms: number) => void }) {
  const list: { at: number; id: number; fn: () => void; ms: number }[] = [];
  let n = 0;
  const timer: ChangeTimer = {
    set: (fn, ms) => (list.push({ at: clock.now + ms, id: ++n, fn, ms }), n),
    clear: (h) => {
      const i = list.findIndex((t) => t.id === h);
      if (i >= 0) list.splice(i, 1);
    },
  };
  return { timer, list, next: () => [...list].sort((a, b) => a.at - b.at || a.id - b.id)[0] };
}

let n = 0;
async function freshStore() {
  setRepositoryForTests(createRepository(createDb(`sync-live-${Date.now()}-${n++}`)));
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await useAppStore.getState().init();
}

/** Waits until no run is underway (runs are started without awaiting them: the poll, a retry). */
async function idle() {
  await vi.waitFor(() => expect(sync().running).toBe(false));
  await new Promise((r) => setTimeout(r, 0));
  await vi.waitFor(() => expect(sync().running).toBe(false));
}

/** The iCloud double with the PC's workspace (two items), the PC's device and the iPad's transport. */
async function icloudPair(options: ConstructorParameters<typeof IcloudWorld>[0] = {}) {
  const world = new IcloudWorld({ now: T0, ...options });
  world.put(MANIFEST_FILE, manifestText);
  const pc = new StoreDevice('dev-pc', folderTransport(world.device('dev-pc'), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after }));
  pc.edit(() => ({ ...emptySyncData(), columns: [column], items: [pcItem(1), pcItem(2)] }));
  await pc.sync(world.now);
  world.settle();
  const ipad = folderTransport(world.device('dev-ipad'), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after });
  return { world, pc, ipad };
}

beforeEach(async () => {
  await freshStore();
});

describe('P-SU2-3: die Abfrage des Ordners (keine HTTP-Verbindung nötig)', () => {
  it('SA0 A6 am iCloud-Doppel: eine fremde Änderung startet einen Lauf ohne Start, Rückkehr oder eigene Änderung; 10 eigene Schreibzugriffe ergeben „unverändert“', async () => {
    const { world, pc, ipad } = await icloudPair();
    resetSyncForTests({ crypto: webCryptoPort(), keys: memoryKeyStore(), device: () => ({ name: 'iPad', platform: 'ios', appVersion: '1.0.0' }), allowPlaintext: true, remote: undefined, platform: platformOf(ipad), clock: () => world.now, sleep: async (ms) => world.advance(ms) });
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    for (let k = 0; k < 10; k++) {
      world.advance(20_000);
      await state().createItem({ title: `iPad ${k}`, columnId: 'pc-c1', week: '2026-W46' });
      expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
      expect(await pollRemoteChanges(), `own write ${k}`).toBe('unchanged');
    }
    world.advance(20_000);
    await pc.sync(world.now);
    pc.edit(renamed('Vom PC', world.now));
    await pc.sync(world.now);
    world.settle();
    expect(await pollRemoteChanges()).toBe('run');
    await idle();
    expect(titles()).toContain('Vom PC');
    expect(await pollRemoteChanges()).toBe('unchanged');
  });

  it('SA0 A6 im Browser-Ordner (fsaTransport): eine fremde Änderung startet einen Lauf; eigene Schreibzugriffe zählen nicht', async () => {
    const root = new FakeDir('iCloud Drive/Shoji');
    const pcT = fsaTransport(root);
    await pcT.writeFile(MANIFEST_FILE, manifestText);
    const pc = new StoreDevice('dev-pc', pcT);
    pc.edit(() => ({ ...emptySyncData(), columns: [column], items: [pcItem(1), pcItem(2)] }));
    let now = T0;
    await pc.sync(now);
    resetSyncForTests({ crypto: webCryptoPort(), keys: memoryKeyStore(), device: () => ({ name: 'Chrome', platform: 'web', appVersion: '1.0.0' }), allowPlaintext: true, remote: undefined, platform: platformOf(fsaTransport(root)), clock: () => now, sleep: async (ms) => void (now += ms) });
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    expect(await pollRemoteChanges()).toBe('unchanged');
    for (let k = 0; k < 10; k++) {
      now += 20_000;
      await state().createItem({ title: `Web ${k}`, columnId: 'pc-c1', week: '2026-W46' });
      expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
      expect(await pollRemoteChanges(), `own write ${k}`).toBe('unchanged');
    }
    now += 20_000;
    await pc.sync(now);
    pc.edit(renamed('Vom PC', now));
    await pc.sync(now);
    expect(await pollRemoteChanges()).toBe('run');
    await idle();
    expect(titles()).toContain('Vom PC');
    expect(await pollRemoteChanges()).toBe('unchanged');
  });

  it('vollständigkeit „P-SU2-3“: eine fremde Änderung, die beim ersten Lesen noch lädt, löst nach dem Laden ohne weiteren Anlass einen Lauf aus', async () => {
    const files = new Map<string, { text: string; version: string; loaded: boolean }>([['log/B.jsonl', { text: 'a\n', version: 'v1', loaded: true }]]);
    let token = 0;
    const store: FileStore = {
      label: 'Ordner',
      list: async (dir: string): Promise<RemoteEntry[]> => [...files.entries()].filter(([p]) => p.startsWith(`${dir}/`)).map(([p, f]) => ({ name: p.slice(dir.length + 1), version: f.version, size: f.text.length })),
      read: async (path: string): Promise<ReadResult> => {
        const f = files.get(path);
        if (!f) return { kind: 'missing' };
        if (!f.loaded) throw new FileStoreError('offline', 'Datei wird noch aus iCloud geladen');
        return { kind: 'file', text: f.text, version: f.version };
      },
      write: async () => ({ version: 'x' }),
      remove: async () => undefined,
      // the most generous fingerprint: every entry with its version on every query
      changes: async () => ({ token: String(++token), entries: [...files.entries()].map(([path, f]) => ({ path, version: f.version })) }),
    };
    const t = httpTransport(store);
    await t.listLogs();
    expect(await t.readLog('B.jsonl')).toBe('a\n');
    // the other device appends; iCloud lists the new version, the content is not here yet
    files.set('log/B.jsonl', { text: 'a\nb\n', version: 'v2', loaded: false });
    expect((await t.pollChanges()).changed).toBe(true); // the query sees it, a run starts …
    await t.listLogs();
    await expect(t.readLog('B.jsonl')).rejects.toThrow('geladen'); // … and ends „wartet“ (offline)
    files.set('log/B.jsonl', { text: 'a\nb\n', version: 'v2', loaded: true }); // loaded now, same version
    // the next query must say „changed“ – otherwise the change waits for return, own change or restart (AZ-4)
    expect((await t.pollChanges()).changed).toBe(true);
    // read: no change any more
    await t.listLogs();
    expect(await t.readLog('B.jsonl')).toBe('a\nb\n');
    expect((await t.pollChanges()).changed).toBe(false);
  });

  it('Abnahme am iCloud-Doppel: eine fremde Änderung als Platzhalter mit 20 s Ladezeit ist ohne weiteren Anlass spätestens 20 s nach dem Laden angewandt (Abfrage alle 15 s, Wiederholung nach 3, 6, 12 s)', async () => {
    const { world, pc, ipad } = await icloudPair({ placeholderMs: 60 * 60_000, downloadMs: 20_000 });
    const timers = manualTimers(world);
    resetSyncForTests({ crypto: webCryptoPort(), keys: memoryKeyStore(), device: () => ({ name: 'iPad', platform: 'ios', appVersion: '1.0.0' }), allowPlaintext: true, remote: undefined, platform: platformOf(ipad), clock: () => world.now, sleep: async (ms) => world.advance(ms), timer: timers.timer });
    // the join waits for the PC's placeholders – drive it through to the end first
    await sync().pickFolder();
    for (let k = 0; k < 20 && !titles().includes('Element 2'); k++) {
      world.advance(30_000);
      await sync().syncNow();
    }
    expect(titles()).toContain('Element 2');
    timers.list.splice(0);
    const stop = watchRemoteChanges(timers.timer);
    expect(timers.list.map((t) => t.ms)).toEqual([FOLDER_POLL_MS]);
    // the PC renames: on the iPad its log is a placeholder until downloaded (20 s from the iPad's first listing of it). The PC
    // itself waits for the iPad's files the same way (its runs go through once they arrived)
    world.advance(1_000);
    pc.edit(renamed('Vom PC', world.now));
    for (let k = 0; ; k++) {
      expect(k).toBeLessThan(10);
      try {
        if (!(await pc.sync(world.now, { waitFor: {} })).waiting) break;
      } catch (e) {
        if (!(e instanceof FileStoreError && e.kind === 'waiting')) throw e;
      }
      world.advance(21_000);
    }
    const changedAt = world.now;
    let firstWait: number | undefined;
    const delays: number[] = [];
    let appliedAt: number | undefined;
    for (let step = 0; step < 40 && appliedAt === undefined; step++) {
      const t = timers.next()!;
      timers.list.splice(timers.list.indexOf(t), 1);
      world.advance(Math.max(0, t.at - world.now));
      if (t.ms !== FOLDER_POLL_MS) delays.push(t.ms);
      t.fn();
      await idle();
      // waiting: the run's own outcome (another device's lines missing) or a file the run cannot do without (its device file)
      if (firstWait === undefined && (sync().waiting || sync().problem === 'waiting')) firstWait = world.now;
      if (titles().includes('Vom PC')) appliedAt = world.now;
    }
    stop();
    expect(firstWait).toBeDefined();
    expect(appliedAt).toBeDefined();
    // loaded 20 s after the first listing that saw it (the waiting run's); applied at most 20 s after that
    expect(appliedAt! - (firstWait! + 20_000)).toBeLessThanOrEqual(20_000);
    expect(appliedAt! - changedAt).toBeLessThanOrEqual(FOLDER_POLL_MS + 20_000 + 20_000);
    expect(delays.slice(0, 2)).toEqual(WAIT_RETRY_MS.slice(0, 2));
  });
});

describe('Anlässe und Drossel (Anforderung 2, AZ-4)', () => {
  it('der Lauf nach einer Abfrage und der erste Lauf nach einer Ruhephase warten nicht auf die 30-s-Drossel', async () => {
    const { world, pc, ipad } = await icloudPair();
    const timers = manualTimers(world);
    resetSyncForTests({ crypto: webCryptoPort(), keys: memoryKeyStore(), device: () => ({ name: 'iPad', platform: 'ios', appVersion: '1.0.0' }), allowPlaintext: true, remote: undefined, platform: platformOf(ipad), clock: () => world.now, sleep: async (ms) => world.advance(ms), timer: timers.timer });
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    // a run just ended – an automatic run without reason would be „recent“
    expect(await sync().syncNow({ auto: true })).toEqual({ kind: 'skipped', reason: 'recent' });
    // a foreign change found by the query: a run at once
    world.advance(2_000);
    pc.edit(renamed('Vom PC', world.now));
    await pc.sync(world.now);
    world.settle();
    expect(await pollRemoteChanges()).toBe('run');
    await idle();
    expect(titles()).toContain('Vom PC');
    // the first local change after a quiet phase: 5 s, also right after that run – and that run is not dropped as „recent“
    const local = manualTimers(world);
    const stop = watchLocalChanges(local.timer);
    world.advance(1_000);
    await state().createItem({ title: 'Vom iPad', columnId: 'pc-c1', week: '2026-W46' });
    expect(local.list.map((t) => t.ms)).toEqual([CHANGE_DEBOUNCE_MS]);
    world.advance(CHANGE_DEBOUNCE_MS);
    local.list.pop()!.fn();
    await idle();
    expect(sync().status?.appended).toBe(1);
    stop();
  });

  it('nach dem Zurückkehren sofort ein Abgleich, auch innerhalb der Drossel (AZ-4: höchstens 10 s)', async () => {
    const { world, pc, ipad } = await icloudPair();
    resetSyncForTests({ crypto: webCryptoPort(), keys: memoryKeyStore(), device: () => ({ name: 'iPad', platform: 'ios', appVersion: '1.0.0' }), allowPlaintext: true, remote: undefined, platform: platformOf(ipad), clock: () => world.now, sleep: async (ms) => world.advance(ms) });
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    world.advance(3_000);
    pc.edit(renamed('Vom PC', world.now));
    await pc.sync(world.now);
    world.settle();
    expect(await syncOnReturn()).toMatchObject({ kind: 'synced', changes: 1 });
    expect(titles()).toContain('Vom PC');
  });
});

describe('Wechsel in den Hintergrund (Anforderung 2, AZ-5)', () => {
  /** The iPad's transport, counting every call into the folder (reads, listings, writes) and the snapshot writes. */
  function counted(t: SyncTransport) {
    const calls: string[] = [];
    const wrapped = new Proxy(t, {
      get(target, prop, receiver) {
        const v = Reflect.get(target, prop, receiver) as unknown;
        if (typeof v !== 'function' || prop === 'inventory' || prop === 'canPoll') return v;
        return (...args: unknown[]) => {
          calls.push(`${String(prop)} ${typeof args[0] === 'string' ? args[0] : ''}`.trim());
          return (v as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    });
    return { wrapped, calls };
  }

  it('genau ein Abgleich mit Schonfrist, wenn Änderungen warten (Zeilen, kein Snapshot); danach kein Zugriff bis zur Rückkehr; ohne Änderungen keiner', async () => {
    const { world, ipad } = await icloudPair();
    const { wrapped, calls } = counted(ipad);
    const grace = { starts: 0, ends: 0 };
    let foreground = true;
    const timers = manualTimers(world);
    resetSyncForTests({ crypto: webCryptoPort(), keys: memoryKeyStore(), device: () => ({ name: 'iPad', platform: 'ios', appVersion: '1.0.0' }), allowPlaintext: true, remote: undefined, platform: platformOf(wrapped, grace), clock: () => world.now, sleep: async (ms) => world.advance(ms), timer: timers.timer, foreground: () => foreground });
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    const stopLocal = watchLocalChanges(timers.timer);
    const stopPoll = watchRemoteChanges(timers.timer);
    // nothing waits: leaving makes no run
    world.advance(60_000);
    calls.splice(0);
    expect(await syncOnLeave()).toBeUndefined();
    expect(calls).toEqual([]);
    expect(grace.starts).toBe(0);
    // a change, then the app leaves before its run (5 s): exactly one run under the grace – lines, never the own snapshot
    await state().createItem({ title: 'Kurz vor dem Wechsel', columnId: 'pc-c1', week: '2026-W46' });
    foreground = false;
    expect(await syncOnLeave()).toMatchObject({ kind: 'synced', appended: 1 });
    expect(grace).toEqual({ starts: 1, ends: 1 });
    expect(calls.some((c) => c.startsWith('appendLog') || c.startsWith('writeLog'))).toBe(true);
    expect(calls.filter((c) => c.startsWith('writeSnapshot'))).toEqual([]);
    // in the background: every timer runs out (change run, query, retries) – no access at all
    calls.splice(0);
    for (let k = 0; k < 10 && timers.list.length; k++) {
      const t = timers.next()!;
      timers.list.splice(timers.list.indexOf(t), 1);
      world.advance(Math.max(0, t.at - world.now));
      t.fn();
      await idle();
    }
    expect(await sync().syncNow({ auto: true, immediate: true })).toEqual({ kind: 'skipped', reason: 'background' });
    expect(calls).toEqual([]);
    // back: a run at once
    foreground = true;
    expect(await syncOnReturn()).toMatchObject({ kind: 'synced' });
    expect(calls.length).toBeGreaterThan(0);
    stopLocal();
    stopPoll();
  });

  it('R13-SU2-B4: a query that waited for a run while the app left asks the folder nothing afterwards', async () => {
    const { world, ipad } = await icloudPair();
    const { wrapped, calls } = counted(ipad);
    let foreground = true;
    resetSyncForTests({ crypto: webCryptoPort(), keys: memoryKeyStore(), device: () => ({ name: 'iPad', platform: 'ios', appVersion: '1.0.0' }), allowPlaintext: true, remote: undefined, platform: platformOf(wrapped), clock: () => world.now, sleep: async (ms) => world.advance(ms), foreground: () => foreground });
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    world.advance(60_000);
    await state().createItem({ title: 'Unterwegs', columnId: 'pc-c1', week: '2026-W46' });
    // a run is underway, the query (in the foreground) waits for it – and the app leaves before the run ends
    const run = sync().syncNow();
    const query = pollRemoteChanges();
    foreground = false;
    expect(await run).toMatchObject({ kind: 'synced', appended: 1 });
    expect(await query).toBe('background');
    expect(calls.filter((c) => c.startsWith('pollChanges'))).toEqual([]);
    // the same in the foreground asks (the counterpart)
    foreground = true;
    const run2 = sync().syncNow();
    const query2 = pollRemoteChanges();
    await run2;
    expect(await query2).toBe('unchanged');
    expect(calls.filter((c) => c.startsWith('pollChanges'))).toHaveLength(1);
  });
});

describe('P-SU2-1: ein unlesbarer eigener Snapshot wird sichtbar gemeldet', () => {
  it('der Zustand nennt ihn in Worten; der Abgleich läuft weiter, nichts verschwindet', async () => {
    const { world, ipad } = await icloudPair();
    resetSyncForTests({ crypto: webCryptoPort(), keys: memoryKeyStore(), device: () => ({ name: 'iPad', platform: 'ios', appVersion: '1.0.0' }), allowPlaintext: true, remote: undefined, platform: platformOf(ipad), clock: () => world.now, sleep: async (ms) => world.advance(ms) });
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    world.advance(1_000);
    world.put(`snapshot/${sync().deviceId}.json`, '{"v":2,"deviceId":"abgerissen');
    world.settle();
    await state().createItem({ title: 'Trotzdem', columnId: 'pc-c1', week: '2026-W46' });
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 1 });
    expect(sync().status?.issues.map((i) => i.message)).toContain(OWN_SNAPSHOT_BROKEN_TEXT);
    expect(titles()).toEqual(['Element 1', 'Element 2', 'Trotzdem']);
  });

  it('R13-SU2-B8: mit mehr als fünf anderen Einträgen steht der Hinweis zuerst – die Seite zeigt die ersten fünf', async () => {
    const { world, pc, ipad } = await icloudPair();
    resetSyncForTests({ crypto: webCryptoPort(), keys: memoryKeyStore(), device: () => ({ name: 'iPad', platform: 'ios', appVersion: '1.0.0' }), allowPlaintext: true, remote: undefined, platform: platformOf(ipad), clock: () => world.now, sleep: async (ms) => world.advance(ms) });
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    // six items of the PC in a column that does not exist: six entries „Spalte existiert nicht“ before the hint's old place
    pc.edit((d) => ({ ...d, items: [...d.items, ...[3, 4, 5, 6, 7, 8].map((i) => ({ ...pcItem(i), columnId: 'pc-weg' }))] }));
    await pc.sync(world.now);
    world.advance(1_000);
    world.put(`snapshot/${sync().deviceId}.json`, '{"v":2,"deviceId":"abgerissen');
    world.settle();
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    const issues = sync().status!.issues;
    expect(issues.filter((i) => i.kind === 'invalid').length).toBeGreaterThan(5);
    expect(issues[0].message).toBe(OWN_SNAPSHOT_BROKEN_TEXT);
  });
});

describe('„n Änderungen noch nicht hochgeladen“ (Anforderung 2)', () => {
  it('Änderungen, die ein Lauf nicht senden konnte, stehen im Zustand; nach einem guten Lauf „Aktuell“; der normale Lauf 5 s später zeigt nichts', async () => {
    const { world, ipad } = await icloudPair();
    let failWrites = false;
    const flaky: SyncTransport = new Proxy(ipad, {
      get(target, prop, receiver) {
        const v = Reflect.get(target, prop, receiver) as unknown;
        if ((prop === 'appendLog' || prop === 'writeLog') && typeof v === 'function') {
          return (...args: unknown[]) => {
            if (failWrites) throw new FileStoreError('offline', 'Keine Verbindung zu iCloud Drive');
            return (v as (...a: unknown[]) => unknown).apply(target, args);
          };
        }
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
      },
    });
    const timers = manualTimers(world);
    resetSyncForTests({ crypto: webCryptoPort(), keys: memoryKeyStore(), device: () => ({ name: 'iPad', platform: 'ios', appVersion: '1.0.0' }), allowPlaintext: true, remote: undefined, platform: platformOf(flaky), clock: () => world.now, sleep: async (ms) => world.advance(ms), timer: timers.timer });
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    /** A run a second later: iCloud has uploaded what the runs before wrote (the double's upload is never at once). */
    const uploaded = async () => {
      world.advance(1_000);
      expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    };
    await uploaded();
    expect(syncStateLabel(sync())).toBe('Aktuell');
    const stop = watchLocalChanges(timers.timer);
    // a change on its way (the run 5 s later) is no unsent change: calm
    world.advance(60_000);
    await state().createItem({ title: 'Eins', columnId: 'pc-c1', week: '2026-W46' });
    expect(syncStateLabel(sync())).toBe('Aktuell');
    world.advance(5_000);
    timers.list.pop()!.fn();
    await idle();
    expect(sync().unsent).toBe(0);
    // offline: two changes the run cannot send
    failWrites = true;
    world.advance(60_000);
    await state().createItem({ title: 'Zwei', columnId: 'pc-c1', week: '2026-W46' });
    world.advance(2_000);
    await state().createItem({ title: 'Drei', columnId: 'pc-c1', week: '2026-W46' });
    expect(await sync().syncNow()).toMatchObject({ kind: 'failed' });
    expect(sync().unsent).toBe(2);
    expect(syncIndicator(sync())).toBe('offline');
    expect(syncStateLabel(sync())).toBe('Offline · 2 Änderungen noch nicht hochgeladen');
    // the folder's next query is the retry (requirement 3: „beim Ordner genügt die nächste Abfrage“) – no back-off timer
    expect(timers.list.filter((t) => t.ms !== CHANGE_DEBOUNCE_MS && t.ms < 30_000)).toEqual([]);
    failWrites = false;
    world.advance(60_000);
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 2 });
    expect(sync().unsent).toBe(0);
    await uploaded();
    expect(syncStateLabel(sync())).toBe('Aktuell');
    stop();
  });

  it('R13-SU2-B6: after a restart offline the state still counts the changes that wait (records against the sync base)', async () => {
    const { world, ipad } = await icloudPair();
    let failWrites = false;
    const flaky: SyncTransport = new Proxy(ipad, {
      get(target, prop, receiver) {
        const v = Reflect.get(target, prop, receiver) as unknown;
        if ((prop === 'appendLog' || prop === 'writeLog') && typeof v === 'function') {
          return (...args: unknown[]) => {
            if (failWrites) throw new FileStoreError('offline', 'Keine Verbindung zu iCloud Drive');
            return (v as (...a: unknown[]) => unknown).apply(target, args);
          };
        }
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
      },
    });
    const deps = { crypto: webCryptoPort(), keys: memoryKeyStore(), device: () => ({ name: 'iPad', platform: 'ios' as const, appVersion: '1.0.0' }), allowPlaintext: true, remote: undefined, platform: platformOf(flaky), clock: () => world.now, sleep: async (ms: number) => world.advance(ms) };
    resetSyncForTests(deps);
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    world.advance(1_000);
    await state().createItem({ title: 'Vor dem Neustart', columnId: 'pc-c1', week: '2026-W46' });
    // the app restarts: what the session noted is gone, the data set and the sync base stay
    resetSyncForTests(deps);
    await sync().load();
    failWrites = true;
    world.advance(60_000);
    expect(await sync().syncNow()).toMatchObject({ kind: 'failed' });
    // counted right after the run (the base is read then)
    await vi.waitFor(() => expect(sync().unsent).toBe(1));
    expect(syncStateLabel(sync())).toBe('Offline · 1 Änderung noch nicht hochgeladen');
    // a further change of this session counts on top
    world.advance(2_000);
    const stop = watchLocalChanges(manualTimers(world).timer);
    await state().createItem({ title: 'Nach dem Neustart', columnId: 'pc-c1', week: '2026-W46' });
    expect(syncStateLabel(sync())).toBe('Offline · 2 Änderungen noch nicht hochgeladen');
    stop();
    failWrites = false;
    world.advance(60_000);
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 2 });
    expect(sync().unsent).toBe(0);
  });
});
