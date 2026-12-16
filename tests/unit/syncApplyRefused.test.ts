// Applying a sync when the database refuses (r14-sp, Auftrag runde14-1.0.2-teil-a Paket SP requirements 3 and 4 (c); R14-L3):
// syncStore against the real appStore (Dexie over fake-indexeddb) and a folder in memory, the other device computing with runSync
// directly (as tests/unit/syncStore.test.ts). Each write step of the apply has the net: once more; refused twice, the step and every
// one after it wait – memory shows the other device's state, the hint „Nicht gespeichert“ stands, the base keeps the version the run
// read (held; R14-SP-B1: also in a read-only run). The next sync applies them again: afterwards this device holds the other
// device's state, nothing of either is lost, and the other device's state is unchanged by it. Before, the apply threw half way and
// the run ended in an error. R14-SP-B2: a change of this device that waits for „Erneut versuchen“ is not overwritten by a sync
// that comes first – it stays on screen and goes out with the run after the retry.

import 'fake-indexeddb/auto';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { isoWeekOf, todayLocal } from '../../src/core/domain/isoWeek';
import type { Item } from '../../src/core/domain/types';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { Repository } from '../../src/core/store/repository';
import { runSync } from '../../src/core/sync/engine';
import { packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { createSyncState } from '../../src/core/sync/merge';
import { diffToOps } from '../../src/core/sync/ops';
import { SYNC_SCHEMA_VERSION, type SyncData } from '../../src/core/sync/schema';
import { encodeSnapshot } from '../../src/core/sync/snapshot';
import { MANIFEST_FILE, MemoryTransport, type SyncTransport } from '../../src/core/sync/transport';
import { deviceFilePath, encodeDeviceFile, encodeManifest, SYNC_FORMAT } from '../../src/core/sync/workspace';
import type { SyncKeyStore } from '../../src/platform/sync/types';
import { SAVED_AGAIN_TEXT, setRepositoryForTests, UNSAVED_TEXT, unsavedWriteCount, useAppStore, writesSettled } from '../../src/ui/state/appStore';
import { resetSyncForTests, type SyncPlatform, useSyncStore } from '../../src/ui/state/syncStore';
import { webCryptoPort } from './webCryptoPort';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

const PLAIN_WS = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';

/** A folder with the manifest of a plaintext workspace that dev-b created and synced once (as syncStore.test.ts). */
function plainFolder(): MemoryTransport {
  const t = new MemoryTransport();
  t.files.set(MANIFEST_FILE, encodeManifest({ format: SYNC_FORMAT, formatVersion: 2, workspaceId: PLAIN_WS, createdAt: '2026-10-26T00:00:00.000Z', createdBy: 'dev-b', encryption: null }));
  t.snapshots.set('dev-b.json', encodeSnapshot(createSyncState(), 'dev-b', packHlc({ wall: Date.UTC(2026, 9, 26), counter: 0, node: 'dev-b' })));
  return t;
}

function memoryKeyStore(): SyncKeyStore {
  const map = new Map<string, unknown>();
  const secrets = new Map<string, string>();
  return {
    get: async (ws) => map.get(ws) as never,
    put: async (ws, k) => void map.set(ws, k),
    remove: async (ws) => void map.delete(ws),
    getSecret: async (name) => secrets.get(name),
    putSecret: async (name, value) => void secrets.set(name, value),
    removeSecret: async (name) => void secrets.delete(name),
  };
}

/** The other device: reads the folder and writes its change as ops (diffToOps with its own clock). */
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
      const ops = diffToOps(r.data, change(structuredClone(r.data)), tick, this.id);
      r = await runSync(this.transport, { hlc: tick, outbox: ops }, this.id, () => Date.now());
      this.hlc = r.hlc;
    }
    return r;
  }
}

/** Data writes this device's database refuses (method names; the flags of the sync stay writable). */
let refuse = new Set<string>();
/** Runs once at the next refused write (then cleared): what the person does while the apply's write is refused. */
let onRefused: (() => void) | undefined;
const ALL = ['putSettings', 'putColumns', 'putTimeRanges', 'putItems', 'deleteItems', 'deleteColumn', 'deleteTimeRange', 'applyChangeSet', 'applyPatches', 'documents.put', 'documents.link', 'documents.unlink', 'documents.delete'];

function refusing(repo: Repository): Repository {
  const guarded =
    <A extends unknown[]>(what: string, write: (...a: A) => Promise<void>) =>
    async (...a: A) => {
      if (refuse.has(what)) {
        const then = onRefused;
        onRefused = undefined;
        then?.();
        throw new Error('QuotaExceededError: Speicher voll');
      }
      await write(...a);
    };
  return {
    ...repo,
    applyPatches: guarded('applyPatches', (p, u) => repo.applyPatches(p, u)),
    applyChangeSet: guarded('applyChangeSet', (cs, u) => repo.applyChangeSet(cs, u)),
    putItems: guarded('putItems', (i) => repo.putItems(i)),
    deleteItems: guarded('deleteItems', (i) => repo.deleteItems(i)),
    putColumns: guarded('putColumns', (c) => repo.putColumns(c)),
    deleteColumn: guarded('deleteColumn', (c) => repo.deleteColumn(c)),
    putTimeRanges: guarded('putTimeRanges', (t) => repo.putTimeRanges(t)),
    deleteTimeRange: guarded('deleteTimeRange', (t) => repo.deleteTimeRange(t)),
    putSettings: guarded('putSettings', (s) => repo.putSettings(s)),
    documents: {
      ...repo.documents,
      put: guarded('documents.put', (d) => repo.documents.put(d)),
      link: guarded('documents.link', (l) => repo.documents.link(l)),
      unlink: guarded('documents.unlink', (i, d) => repo.documents.unlink(i, d)),
      delete: guarded('documents.delete', (d) => repo.documents.delete(d)),
    },
  };
}

const week = isoWeekOf(todayLocal(new Date()));
const state = () => useAppStore.getState();
const sync = () => useSyncStore.getState();
let n = 0;
let db: Repository;
let folder: MemoryTransport;
let b: Remote;
let run: Item;
let read: Item;

/** The other device's change: a title, a removal, a new item and a column name. */
const changeOfB = (d: SyncData): SyncData => ({
  ...d,
  columns: d.columns.map((c, i) => (i === 0 ? { ...c, name: 'Sport (B)', updatedAt: Date.now() } : c)),
  items: [
    ...d.items.filter((i) => i.id !== read.id).map((i) => (i.id === run.id ? { ...i, title: 'Laufen 5 km', updatedAt: Date.now() } : i)),
    { id: 'b1', title: 'Von B', columnId: d.columns[0].id, week, sortKey: 'b0', createdAt: Date.now(), updatedAt: Date.now() },
  ],
});

/** The records both devices compare: items and columns as the database holds them. */
const local = async () => ({
  items: (await db.allItems()).map((i) => `${i.id}:${i.title}:${i.columnId}`).sort(),
  columns: (await db.loadMeta()).columns.map((c) => `${c.id}:${c.name}`).sort(),
});
const remote = (d: SyncData) => ({ items: d.items.map((i) => `${i.id}:${i.title}:${i.columnId}`).sort(), columns: d.columns.map((c) => `${c.id}:${c.name}`).sort() });
const titlesOnScreen = () => Object.values(state().items).map((i) => i.title).sort();

beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  refuse = new Set();
  onRefused = undefined;
  db = createRepository(createDb(`sync-apply-refused-${Date.now()}-${n++}`));
  setRepositoryForTests(refusing(db));
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await state().init();
  folder = plainFolder();
  let remembered: { name: string; transport: SyncTransport } | undefined;
  const platform: SyncPlatform = {
    isAvailable: () => true,
    unavailableReason: () => undefined,
    pick: async () => (remembered = { name: 'sync-ordner', transport: folder }),
    restore: async () => remembered,
    forget: async () => {
      remembered = undefined;
    },
  };
  resetSyncForTests({ crypto: webCryptoPort(), keys: memoryKeyStore(), device: () => ({ name: 'Test-Gerät', platform: 'web', appVersion: '0.1.0' }), allowPlaintext: true, remote: undefined, platform });
  run = await state().createItem({ title: 'Laufen', columnId: state().columns[0].id, week });
  read = await state().createItem({ title: 'Lesen', columnId: state().columns[0].id, week });
  await sync().pickFolder();
  b = new Remote('dev-b', folder);
  await b.sync(changeOfB);
});

describe('r14-sp: a sync apply the database refuses is applied again by the next sync', () => {
  it('refused twice: the screen shows the other device, the hint stands, the database keeps its state; the next sync brings it, nothing lost', async () => {
    const before = await local();
    refuse = new Set(ALL);
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    await writesSettled();
    expect(titlesOnScreen()).toEqual(['Laufen 5 km', 'Von B']);
    expect(unsavedWriteCount()).toBeGreaterThan(0);
    // the run's own message stands for its time, then the hint (R14-GF14-B3)
    if (state().toast?.text !== UNSAVED_TEXT) state().dismissToast();
    expect(state().toast).toMatchObject({ text: UNSAVED_TEXT, sticky: true });
    expect(await local()).toEqual(before);
    // the database writes again: the next sync applies the other device's changes once more
    refuse = new Set();
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    await writesSettled();
    const other = await b.sync();
    expect(await local()).toEqual(remote(other.data));
    expect(remote(other.data).items).toEqual([`${run.id}:Laufen 5 km:${run.columnId}`, `b1:Von B:${run.columnId}`].sort());
    expect(remote(other.data).columns).toContain(`${run.columnId}:Sport (B)`);
    expect(unsavedWriteCount()).toBe(0);
  });

  it('„Erneut versuchen“ before the next sync writes what the screen shows; the next sync leaves the other device as it is', async () => {
    refuse = new Set(ALL);
    await sync().syncNow();
    await writesSettled();
    refuse = new Set();
    // the hint as the toast host shows it once the run's message has gone
    if (state().toast?.text !== UNSAVED_TEXT) state().dismissToast();
    expect(state().toast).toMatchObject({ text: UNSAVED_TEXT, sticky: true });
    state().toast?.action?.run();
    await writesSettled();
    expect(state().toast).toMatchObject({ text: SAVED_AGAIN_TEXT });
    expect(unsavedWriteCount()).toBe(0);
    const theirs = remote((await b.sync()).data);
    expect(await local()).toEqual(theirs);
    await sync().syncNow();
    await writesSettled();
    // the other device's state is unchanged by this device's second run, and both hold the same
    expect(remote((await b.sync()).data)).toEqual(theirs);
    expect(await local()).toEqual(theirs);
  });

  it('one step refused (the items), the steps before it written: the next sync completes it', async () => {
    refuse = new Set(['putItems']);
    await sync().syncNow();
    await writesSettled();
    expect((await db.loadMeta()).columns.map((c) => c.name)).toContain('Sport (B)');
    expect((await db.allItems()).map((i) => i.title).sort()).toEqual(['Laufen', 'Lesen']);
    refuse = new Set();
    await sync().syncNow();
    await writesSettled();
    const theirs = remote((await b.sync()).data);
    expect(await local()).toEqual(theirs);
    expect(unsavedWriteCount()).toBe(0);
  });

  it('the next sync applies a held apply anew: a later change of the other device wins, nothing of before is sent back', async () => {
    refuse = new Set(ALL);
    await sync().syncNow();
    await writesSettled();
    refuse = new Set();
    await b.sync((d) => ({ ...d, items: d.items.map((i) => (i.id === run.id ? { ...i, title: 'Laufen 10 km', updatedAt: Date.now() + 1000 } : i)) }));
    await sync().syncNow();
    await writesSettled();
    await sync().syncNow();
    await writesSettled();
    const theirs = (await b.sync()).data;
    expect(theirs.items.find((i) => i.id === run.id)?.title).toBe('Laufen 10 km');
    expect(await local()).toEqual(remote(theirs));
    expect(titlesOnScreen()).toEqual(['Laufen 10 km', 'Von B']);
    expect(unsavedWriteCount()).toBe(0);
  });
});

describe('R14-SP-B1: a refused apply in a read-only run (schema gate) keeps the read version in the base', () => {
  /** A device with a newer app in the folder: this device only reads until its own update (SchemaGate). */
  const newerDevice = () =>
    folder.files.set(deviceFilePath('dev-neu'), encodeDeviceFile({ deviceId: 'dev-neu', name: 'iPad', platform: 'ios', appVersion: '9.0', schemaVersion: SYNC_SCHEMA_VERSION + 1, lastSyncAt: '' }));
  /** A start: memory from the database again (init → reload empties what waits). */
  const restart = async () => {
    useAppStore.setState({ ready: false });
    await state().init();
    await writesSettled();
  };

  for (const refused of [true, false]) {
    it(`${refused ? 'refused' : 'counter-check without refusal'}: a restart before any write, then the update – the other device keeps its change`, async () => {
      newerDevice();
      if (refused) refuse = new Set(ALL);
      expect(await sync().syncNow()).toMatchObject({ kind: 'synced', readOnly: true });
      await writesSettled();
      expect(unsavedWriteCount() > 0).toBe(refused);
      refuse = new Set();
      await restart();
      expect(unsavedWriteCount()).toBe(0);
      await sync().syncNow();
      await writesSettled();
      // the update: the newer device is gone from the folder, this device writes again
      folder.files.delete(deviceFilePath('dev-neu'));
      await sync().syncNow();
      await writesSettled();
      const theirs = (await b.sync()).data;
      expect(theirs.items.find((i) => i.id === run.id)?.title).toBe('Laufen 5 km');
      expect(theirs.items.some((i) => i.id === read.id)).toBe(false);
      expect(theirs.columns.map((c) => c.name)).toContain('Sport (B)');
      expect(await local()).toEqual(remote(theirs));
    });
  }
});

describe('R14-SP-B4: the settings of a held apply – the other device changes them again before the next sync', () => {
  /** A device with a newer app in the folder: this device only reads until its own update (SchemaGate). */
  const newerDevice = () =>
    folder.files.set(deviceFilePath('dev-neu'), encodeDeviceFile({ deviceId: 'dev-neu', name: 'iPad', platform: 'ios', appVersion: '9.0', schemaVersion: SYNC_SCHEMA_VERSION + 1, lastSyncAt: '' }));
  const restart = async () => {
    useAppStore.setState({ ready: false });
    await state().init();
    await writesSettled();
  };
  const syncTwice = async () => {
    for (let k = 0; k < 2; k++) {
      await sync().syncNow();
      await writesSettled();
    }
  };

  for (const variant of ['counter-check without refusal', 'refused, no retry', 'refused, then „Erneut versuchen“', 'refused in a read-only run, then a restart'] as const) {
    it(`${variant}: B's later value reaches both devices, this device never sends B's first one back as its own`, async () => {
      const before = state().settings.snapMinutes;
      await b.sync((d) => ({ ...d, settings: { ...d.settings, snapMinutes: 30 } }));
      const readOnly = variant === 'refused in a read-only run, then a restart';
      if (readOnly) newerDevice();
      if (variant !== 'counter-check without refusal') refuse = new Set(ALL);
      await sync().syncNow();
      await writesSettled();
      // refused: memory goes back to what the database holds (the base keeps that version, held) – the next sync applies B anew
      expect(state().settings.snapMinutes).toBe(variant === 'counter-check without refusal' ? 30 : before);
      expect((await db.loadMeta()).settings.snapMinutes).toBe(variant === 'counter-check without refusal' ? 30 : before);
      refuse = new Set();
      if (variant === 'refused, then „Erneut versuchen“') {
        if (state().toast?.text !== UNSAVED_TEXT) state().dismissToast();
        state().toast?.action?.run();
        await writesSettled();
      }
      if (readOnly) {
        await restart();
        folder.files.delete(deviceFilePath('dev-neu'));
      }
      await b.sync((d) => ({ ...d, settings: { ...d.settings, snapMinutes: 5 } }));
      await syncTwice();
      const theirs = (await b.sync()).data;
      expect({ b: theirs.settings.snapMinutes, a: state().settings.snapMinutes, aDb: (await db.loadMeta()).settings.snapMinutes, waiting: unsavedWriteCount() }).toEqual({ b: 5, a: 5, aDb: 5, waiting: 0 });
    });
  }

  it('a setting this device changed while the apply waited stays: only the keys the apply brought go back', async () => {
    await b.sync((d) => ({ ...d, settings: { ...d.settings, snapMinutes: 30 } }));
    refuse = new Set(['putSettings']);
    const mine = !state().settings.hideDone;
    // this device's own change of another key, between the apply's memory step and its refused write
    onRefused = () => void state().updateSettings({ hideDone: mine });
    await sync().syncNow();
    await writesSettled();
    expect(state().settings.snapMinutes).not.toBe(30);
    expect(state().settings.hideDone).toBe(mine);
    refuse = new Set();
    await syncTwice();
    const theirs = (await b.sync()).data;
    expect({ snap: theirs.settings.snapMinutes, hide: theirs.settings.hideDone, aSnap: state().settings.snapMinutes, aHide: state().settings.hideDone }).toEqual({ snap: 30, hide: mine, aSnap: 30, aHide: mine });
  });
});

describe('R14-SP-B2: a held change of this device and a sync before „Erneut versuchen“', () => {
  const recolor = (d: SyncData, id: string): SyncData => ({ ...d, columns: d.columns.map((c) => (c.id === id ? { ...c, colorKey: 'red', updatedAt: Date.now() + 1000 } : c)) });

  for (const refused of [false, true]) {
    it(`A renames column 2${refused ? ' (held)' : ''}, B recolours it, A syncs: the rename stays on screen and both changes reach both devices`, async () => {
      await sync().syncNow();
      await writesSettled();
      const id = state().columns[1].id;
      if (refused) refuse = new Set(ALL);
      await state().putColumn({ ...state().columns[1], name: 'Umbenannt (A)', updatedAt: Date.now() });
      expect(unsavedWriteCount() > 0).toBe(refused);
      refuse = new Set();
      await b.sync((d) => recolor(d, id));
      await sync().syncNow();
      await writesSettled();
      expect(state().columns.find((c) => c.id === id)?.name).toBe('Umbenannt (A)');
      await sync().syncNow();
      await writesSettled();
      const theirs = (await b.sync()).data;
      const col = theirs.columns.find((c) => c.id === id)!;
      expect({ name: col.name, color: col.colorKey }).toEqual({ name: 'Umbenannt (A)', color: 'red' });
      expect(state().columns.find((c) => c.id === id)).toMatchObject({ name: 'Umbenannt (A)', colorKey: 'red' });
      expect((await db.loadMeta()).columns.find((c) => c.id === id)).toMatchObject({ name: 'Umbenannt (A)', colorKey: 'red' });
      expect(unsavedWriteCount()).toBe(0);
    });
  }

  // a removal and a change of the same item on two devices: held or not, the same outcome (the change brings the item back)
  for (const refused of [false, true]) {
    it(`A removes an item${refused ? ' (held)' : ''}, B changes it, A syncs: as without a refusal, the item is back with B's change on both`, async () => {
      await sync().syncNow();
      await writesSettled();
      if (refused) refuse = new Set(ALL);
      await state().deleteItem(run.id);
      expect(unsavedWriteCount() > 0).toBe(refused);
      refuse = new Set();
      await b.sync((d) => ({ ...d, items: d.items.map((i) => (i.id === run.id ? { ...i, title: 'Laufen 7 km', updatedAt: Date.now() + 1000 } : i)) }));
      await sync().syncNow();
      await writesSettled();
      expect(state().items[run.id]?.title).toBe('Laufen 7 km');
      await sync().syncNow();
      await writesSettled();
      const theirs = (await b.sync()).data;
      expect(theirs.items.find((i) => i.id === run.id)?.title).toBe('Laufen 7 km');
      expect(await local()).toEqual(remote(theirs));
      expect(unsavedWriteCount()).toBe(0);
    });
  }

  for (const refused of [false, true]) {
    it(`A changes an item${refused ? ' (held)' : ''}, B removes it, A syncs: as without a refusal, the item stays with A's change on both`, async () => {
      await sync().syncNow();
      await writesSettled();
      if (refused) refuse = new Set(ALL);
      await state().applyAction('Titel geändert', [{ itemId: 'b1', before: { title: 'Von B' }, after: { title: 'Von B (A)' } }]);
      expect(unsavedWriteCount() > 0).toBe(refused);
      refuse = new Set();
      await b.sync((d) => ({ ...d, items: d.items.filter((i) => i.id !== 'b1') }));
      await sync().syncNow();
      await writesSettled();
      expect(state().items.b1?.title).toBe('Von B (A)');
      await sync().syncNow();
      await writesSettled();
      const theirs = (await b.sync()).data;
      expect(theirs.items.find((i) => i.id === 'b1')?.title).toBe('Von B (A)');
      expect(await local()).toEqual(remote(theirs));
      expect(unsavedWriteCount()).toBe(0);
    });
  }
});
