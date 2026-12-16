// A new sync schema stage and the order of the files (r13-st1, P-ST1-1 on SA0 A5, rule V-6 in
// .werkstatt/release-1.0/sa0/ERGEBNIS.md): the device's own file in devices/ is written before the first line of a new stage – when
// it is missing or names an older schema – with the `seq` of before the run, so the others' schema gate closes before they read a
// line they may not understand; after the lines it is written once more with the new `seq` (at most two writes per run). The order
// is only a help (iCloud delivers in any order): delivered the other way round – the lines of a newer app first, its device file
// later – nothing is lost: an unknown key stands visibly in the quarantine, the gate closes once the device file is there, the own
// changes wait, and after the update everything is judged again and goes up. A device file that does not open is named by the
// sync report (r13-sic2). Red at e8458a0 (the store wrote its device file after the lines): .werkstatt/r10/r13-st1/a5-rot.log.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { addWeeks, isoWeekOf, todayLocal } from '../../src/core/domain/isoWeek';
import type { Item } from '../../src/core/domain/types';
import type { WorkspaceKey } from '../../src/core/sync/aesGcm';
import { runSync } from '../../src/core/sync/engine';
import { packHlc } from '../../src/core/sync/hlc';
import { createLogLine, encodeLogLine } from '../../src/core/sync/logCodec';
import { createSyncState } from '../../src/core/sync/merge';
import { ENTITY_FIELDS, SYNC_SCHEMA_VERSION } from '../../src/core/sync/schema';
import { encodeSnapshot } from '../../src/core/sync/snapshot';
import { syncReportFor } from '../../src/core/sync/syncReport';
import { MANIFEST_FILE, MemoryTransport } from '../../src/core/sync/transport';
import type { SyncOp } from '../../src/core/sync/types';
import { deviceFilePath, encodeDeviceFile, encodeManifest, NEWER_VERSION_TEXT, parseDeviceFile, readSchemaGate, SYNC_FORMAT, SYNC_FORMAT_VERSION, type SyncManifest } from '../../src/core/sync/workspace';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { Repository } from '../../src/core/store/repository';
import type { SyncFolder, SyncKeyStore } from '../../src/platform/sync/types';
import { setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import { resetSyncForTests, SYNC_FLAGS, type SyncPlatform, useSyncStore } from '../../src/ui/state/syncStore';
import { webCryptoPort } from './webCryptoPort';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
// The update of the app as a double: the schema this app knows, raised by the test (every reader of the constant sees it at once).
const stage = vi.hoisted(() => ({ raised: 0 }));
vi.mock('../../src/core/sync/schema', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../src/core/sync/schema')>();
  return {
    ...m,
    get SYNC_SCHEMA_VERSION() {
      return m.SYNC_SCHEMA_VERSION + stage.raised;
    },
  };
});

const PLAIN_WS = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';
const T0 = Date.UTC(2026, 10, 14, 8, 0, 0);
const MINUTE = 60_000;
const week = isoWeekOf(todayLocal(new Date()));
const DEVICE = { name: 'Test-Gerät', platform: 'web', appVersion: '1.0.0' };

/** The calls that write: in their order, with the own device file as it stood when the first own line was appended. */
class RecordingTransport extends MemoryTransport {
  readonly calls: string[] = [];
  ownId?: string;
  deviceFileAtFirstLine?: string;
  private firstLineSeen = false;

  private noteLine(name: string): void {
    if (this.firstLineSeen || !this.ownId || !name.startsWith(this.ownId)) return;
    this.firstLineSeen = true;
    this.deviceFileAtFirstLine = this.files.get(deviceFilePath(this.ownId));
  }

  async appendLog(name: string, text: string): Promise<void> {
    this.calls.push(`append log/${name}`);
    this.noteLine(name);
    return super.appendLog(name, text);
  }

  async writeLog(name: string, text: string): Promise<void> {
    this.calls.push(`write log/${name}`);
    if (text.trim()) this.noteLine(name);
    return super.writeLog(name, text);
  }

  async writeFile(path: string, text: string): Promise<void> {
    this.calls.push(`write ${path}`);
    return super.writeFile(path, text);
  }

  /** From now on: the calls of the next run, the first own line not seen yet. */
  restart(ownId: string): void {
    this.calls.length = 0;
    this.ownId = ownId;
    this.firstLineSeen = false;
    this.deviceFileAtFirstLine = undefined;
  }
}

/** A folder with the manifest of a plain-text workspace that dev-b created and synced once (as in syncStore.test.ts). */
function plainFolder<T extends MemoryTransport>(t: T): T {
  t.files.set(MANIFEST_FILE, encodeManifest({ format: SYNC_FORMAT, formatVersion: 2, workspaceId: PLAIN_WS, createdAt: '2026-10-26T00:00:00.000Z', createdBy: 'dev-b', encryption: null }));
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
    pick: async () => (remembered = { name: 'sync-ordner', transport }),
    restore: async () => remembered,
    forget: async () => {
      remembered = undefined;
    },
  };
}

let n = 0;
let currentRepo: Repository;
const repo = () => currentRepo;
const state = () => useAppStore.getState();
const sync = () => useSyncStore.getState();

async function fresh(folder: MemoryTransport): Promise<void> {
  currentRepo = createRepository(createDb(`sync-schema-step-${Date.now()}-${n++}`));
  setRepositoryForTests(currentRepo);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await useAppStore.getState().init();
  resetSyncForTests({ crypto: webCryptoPort(), keys: memoryKeyStore(), device: () => DEVICE, allowPlaintext: true, remote: undefined, platform: memoryPlatform(folder) });
}

async function createItem(title: string): Promise<Item> {
  return state().createItem({ title, columnId: state().columns[0].id, week });
}

describe('V-6: the own device file before the first line of a new stage (SA0 A5, P-ST1-1)', () => {
  let folder: RecordingTransport;
  let ownId: string;

  beforeEach(async () => {
    stage.raised = 0;
    folder = plainFolder(new RecordingTransport());
    await fresh(folder);
    await createItem('Laufen');
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    ownId = (await repo().readFlag(SYNC_FLAGS.deviceId)) ?? '';
    expect(folder.files.has(deviceFilePath(ownId))).toBe(true);
  });

  /** One run with a change; returns the indexes of the first own line and of the own device file's writes. */
  async function runWithChange(title: string) {
    const seqBefore = parseDeviceFile(folder.files.get(deviceFilePath(ownId)) ?? '')?.seq;
    folder.restart(ownId);
    await createItem(title);
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 1 });
    const firstLine = folder.calls.findIndex((c) => c.startsWith(`append log/${ownId}`) || c.startsWith(`write log/${ownId}`));
    const deviceWrites = folder.calls.flatMap((c, i) => (c === `write ${deviceFilePath(ownId)}` ? [i] : []));
    return { firstLine, deviceWrites, seqBefore, atFirstLine: parseDeviceFile(folder.deviceFileAtFirstLine ?? '') };
  }

  it('the app was updated (its device file names the older schema): the file with the new schema comes before the first line, with the seq of before; once more after it', async () => {
    const older = parseDeviceFile(folder.files.get(deviceFilePath(ownId))!)!;
    folder.files.set(deviceFilePath(ownId), encodeDeviceFile({ ...older, schemaVersion: SYNC_SCHEMA_VERSION - 1 }));
    const r = await runWithChange('nach dem Update');
    expect(r.firstLine).toBeGreaterThan(-1);
    expect(r.deviceWrites.length).toBeGreaterThan(0);
    expect(r.deviceWrites[0], folder.calls.join('\n')).toBeLessThan(r.firstLine);
    expect(r.atFirstLine?.schemaVersion).toBe(SYNC_SCHEMA_VERSION);
    // `seq` never names a line not written yet: the one of before the run
    expect(r.atFirstLine?.seq).toBe(r.seqBefore);
    // at most twice in a run; after it with the new seq
    expect(r.deviceWrites.length).toBeLessThanOrEqual(2);
    const after = parseDeviceFile(folder.files.get(deviceFilePath(ownId))!)!;
    expect(after.schemaVersion).toBe(SYNC_SCHEMA_VERSION);
    expect(after.seq).toBe((r.seqBefore ?? 0) + 1);
  });

  it('the device file is missing (taken away, not arrived yet): written before the first line', async () => {
    folder.files.delete(deviceFilePath(ownId));
    const r = await runWithChange('ohne Gerätedatei');
    expect(r.deviceWrites[0], folder.calls.join('\n')).toBeLessThan(r.firstLine);
    expect(r.atFirstLine?.schemaVersion).toBe(SYNC_SCHEMA_VERSION);
    expect(r.deviceWrites.length).toBeLessThanOrEqual(2);
  });

  it('a current device file is not written before the lines (only after them, with the new seq)', async () => {
    const r = await runWithChange('gewöhnlich');
    expect(r.deviceWrites.every((i) => i > r.firstLine), folder.calls.join('\n')).toBe(true);
    expect(r.deviceWrites.length).toBeLessThanOrEqual(1);
  });
});

describe('the gate and a device file that does not open (P-ST1-1)', () => {
  it('readSchemaGate names it by the id in its name; a device whose copy opened is no unreadable one; an absent file is none', async () => {
    const t = new MemoryTransport();
    const file = (deviceId: string) => encodeDeviceFile({ deviceId, name: deviceId, platform: 'web', appVersion: '1.0.0', schemaVersion: SYNC_SCHEMA_VERSION, lastSyncAt: '2026-11-14T08:00:00.000Z' });
    t.files.set(deviceFilePath('dev-a'), file('dev-a'));
    t.files.set(deviceFilePath('dev-x'), '{"deviceId":"dev-x","sch');
    t.files.set(deviceFilePath('dev-y'), '');
    t.files.set('devices/dev-y 2.json', file('dev-y'));
    const gate = await readSchemaGate(t, { formatVersion: SYNC_FORMAT_VERSION } as SyncManifest);
    expect(gate.unreadable).toEqual(['dev-x']);
    expect(gate.devices.map((d) => d.deviceId).sort()).toEqual(['dev-a', 'dev-y']);
    expect(gate.readOnly).toBe(false);
    t.files.delete(deviceFilePath('dev-x'));
    expect((await readSchemaGate(t, { formatVersion: SYNC_FORMAT_VERSION } as SyncManifest)).unreadable).toEqual([]);
  });
});

describe('delivered the other way round: the lines of a newer app before its device file (0 loss)', () => {
  const X = 'dev-x';
  const fields = ENTITY_FIELDS.item as Record<string, { required: boolean; check: (v: unknown) => boolean }>;

  /** X, an app one stage newer, writes its lines raw: a new item, then a change with a field this app does not know yet. */
  function newerLines(folder: MemoryTransport): void {
    const created: SyncOp = {
      hlc: packHlc({ wall: T0 + MINUTE, counter: 0, node: X }),
      deviceId: X,
      entity: 'item',
      id: 'x1',
      kind: 'put',
      fields: { title: 'Von X', columnId: 'c-x', week: addWeeks(week, 1), sortKey: 'a0', createdAt: T0, updatedAt: T0 + MINUTE },
    };
    const column: SyncOp = {
      hlc: packHlc({ wall: T0, counter: 0, node: X }),
      deviceId: X,
      entity: 'column',
      id: 'c-x',
      kind: 'put',
      fields: { name: 'Von X', colorKey: 'green', order: 9, createdAt: T0, updatedAt: T0 },
    };
    const newer: SyncOp = {
      hlc: packHlc({ wall: T0 + 2 * MINUTE, counter: 0, node: X }),
      deviceId: X,
      entity: 'item',
      id: 'x1',
      kind: 'patch',
      fields: { mood: 'gut', note: 'Knie', updatedAt: T0 + 2 * MINUTE } as never,
    };
    folder.logs.set(`${X}.jsonl`, [column, created, newer].map((op, i) => encodeLogLine(createLogLine(op, i + 1))).join(''));
  }

  const deviceFileOfX = (schemaVersion: number) =>
    encodeDeviceFile({ deviceId: X, name: 'iPad', platform: 'ios', appVersion: '1.1.0', schemaVersion, lastSyncAt: new Date(T0 + 2 * MINUTE).toISOString(), seq: 3 });

  it('unknown key visible in the quarantine, the gate closes when the device file comes, own changes wait; after the update judged again – nothing lost on either side', async () => {
    stage.raised = 0;
    const folder = plainFolder(new MemoryTransport());
    await fresh(folder);
    await createItem('vorher');
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });

    // 1. X's lines arrive, its device file not yet: what this app knows is applied, the unknown key waits visibly
    newerLines(folder);
    await createItem('lokal 1');
    const r1 = await sync().syncNow();
    expect(r1).toMatchObject({ kind: 'synced', appended: 1 });
    expect(sync().readOnly).toBe(false);
    expect(Object.values(state().items).find((i) => i.id === 'x1')?.title).toBe('Von X');
    expect(sync().status?.issues.filter((i) => i.kind === 'quarantine').map((i) => i.message).join(' ')).toMatch(/mood/);

    // 2. a device file that does not open (half arrived): named by the sync report, never silently passed over
    folder.files.set(deviceFilePath(X), '{"deviceId":"dev-x","schemaVer');
    await createItem('lokal 2');
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 1 });
    const s = sync();
    const report = syncReportFor({ app: 'Shoji 1.0.0', at: T0, folderSwitch: false, state: 'Aktuell', items: 0, devices: s.devices ?? [], unreadableDevices: s.unreadableDevices ?? [], waits: [], issues: 0 });
    expect(report).toContain('Gerätedatei nicht lesbar: dev-x');

    // 3. the device file of the newer stage arrives: only reading, the own change waits
    folder.files.set(deviceFilePath(X), deviceFileOfX(SYNC_SCHEMA_VERSION + 1));
    await createItem('zurückgehalten');
    const before = JSON.stringify([...folder.logs].sort());
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 0, readOnly: true });
    expect(state().toast?.text).toBe(NEWER_VERSION_TEXT);
    expect(JSON.stringify([...folder.logs].sort())).toBe(before);
    expect(sync().unreadableDevices ?? []).toEqual([]);

    // 4. the update: this app knows the new stage and its field – the line is judged again, the waiting change goes up
    stage.raised = 1;
    fields.mood = { required: false, check: (v) => typeof v === 'string' };
    try {
      const r4 = await sync().syncNow();
      expect(r4).toMatchObject({ kind: 'synced', appended: 1 });
      expect(sync().readOnly).toBe(false);
      expect(sync().status?.issues.filter((i) => i.kind === 'quarantine')).toEqual([]);
      expect(Object.values(state().items).find((i) => i.id === 'x1')?.note).toBe('Knie');
      // X reads everything this app wrote, before and after the gate
      const rx = await runSync(folder, { outbox: [] }, X, () => Date.now());
      expect(rx.quarantine).toEqual([]);
      expect(rx.data.items.map((i) => i.title).sort()).toEqual(['Von X', 'lokal 1', 'lokal 2', 'vorher', 'zurückgehalten']);
      expect(rx.data.items.find((i) => i.id === 'x1')?.note).toBe('Knie');
    } finally {
      delete fields.mood;
      stage.raised = 0;
    }
  });
});
