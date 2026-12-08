// „Wartet“ in every run (r13-sic2, P-SIC2-2; architecture „iCloud-Ordner“, rule „Verzögerung“): with `waitFor` a run whose
// lines of another device X are not read up to X's target (the `seq` of its device file, else the highest number seen) waits while
// a file of X waits or is missing in the listing – it writes nothing and the device applies nothing; read up to the target without
// anything of X waiting it is „unvollständig“ and goes on. Gaps only against `known` (V-3) or X's own snapshot, quarantined lines
// are no gap. No own snapshot while the state names lines of X this device has not read. A device that never delivers stops
// blocking once it is free (24 hours, syncStore). Devices over the store path (syncStoreDevice.ts) on the core's MemoryTransport,
// a view of it that lags, and the iCloud double.

import { describe, expect, it, vi } from 'vitest';

import { runSync } from '../../src/core/sync/engine';
import { folderTransport, SYNC_FOLDER_HANDLE } from '../../src/core/sync/folderStore';
import { packHlc } from '../../src/core/sync/hlc';
import { createLogLine, encodeLogLine } from '../../src/core/sync/logCodec';
import { SYNC_SCHEMA_VERSION } from '../../src/core/sync/schema';
import { MemoryTransport, type SyncTransport } from '../../src/core/sync/transport';
import type { SyncOp } from '../../src/core/sync/types';
import { blockingWaits, deviceWaits } from '../../src/core/sync/waiting';
import { deviceFilePath, encodeDeviceFile, parseDeviceFile } from '../../src/core/sync/workspace';
import { IcloudWorld } from '../fakes/icloudFolder';
import { at, column, DAY, item } from './syncSa0Device';
import { dataText, StoreDevice } from './syncStoreDevice';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

const WAIT = { waitFor: {} };

/** A view of `t` that does not list some of its logs or snapshots yet (a listing that lags, ADR 0023). */
function lagging(t: SyncTransport, hidden: { logs?: Set<string>; snapshots?: Set<string> }): SyncTransport {
  return new Proxy(t, {
    get(target, prop, receiver) {
      if (prop === 'listLogs') return async () => (await target.listLogs()).filter((n) => !hidden.logs?.has(n));
      if (prop === 'listSnapshots') return async () => (await target.listSnapshots()).filter((n) => !hidden.snapshots?.has(n));
      const v = Reflect.get(target, prop, receiver) as unknown;
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  });
}

const titled = (d: StoreDevice, id: string) => d.data.items.find((i) => i.id === id)?.title;
const rename = (d: StoreDevice, id: string, title: string, at_: number) => d.edit((x) => ({ ...x, items: x.items.map((i) => (i.id === id ? { ...i, title, updatedAt: at_ } : i)) }));

describe('P-SIC2-2: ein Lauf wartet auf die Dateien eines anderen Geräts', () => {
  it('wartendes Log von X: B schreibt nichts, wendet nichts an; nach der Ankunft keine eigene Zeile mit fremdem Inhalt, die Änderung eines Dritten bleibt', async () => {
    const world = new IcloudWorld();
    const t = (dev: string) => folderTransport(world.device(dev), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after });
    const [x, b, c] = [new StoreDevice('dev-x', t('dev-x')), new StoreDevice('dev-b', t('dev-b')), new StoreDevice('dev-c', t('dev-c'))];
    x.edit((d) => ({ ...d, columns: [column], items: [item('i1'), item('i2', { sortKey: 'a1' })] }));
    await x.sync(at(1), WAIT);
    await b.sync(at(2), WAIT);
    await c.sync(at(3), WAIT);
    rename(x, 'i1', 'von X', at(4));
    await x.sync(at(5), WAIT);
    rename(c, 'i2', 'von C', at(6));
    await c.sync(at(7), WAIT);
    // X's log and snapshot are only placeholders on B (iCloud has not loaded them): B waits – nothing written, nothing applied,
    // its change stays
    world.placeholder('log/dev-x.jsonl');
    world.placeholder('snapshot/dev-x.json');
    rename(b, 'i2', 'von B (älter als C)', at(5) + 1);
    const before = JSON.stringify([...world.dump()]);
    const waited = await b.sync(at(8), WAIT);
    expect(waited.waiting?.map((w) => [w.deviceId, w.files])).toEqual([['dev-x', 2]]);
    expect(waited.waitingFiles).toEqual(['snapshot/dev-x.json', 'log/dev-x.jsonl']);
    expect(JSON.stringify([...world.dump()])).toBe(before);
    expect(titled(b, 'i2')).toBe('von B (älter als C)');
    // X's files arrive: B writes only its own change, C's younger one stays
    world.download('log/dev-x.jsonl');
    world.download('snapshot/dev-x.json');
    const r = await b.sync(at(9), WAIT);
    expect(r.waiting).toBeUndefined();
    const bLines = world.dump().get('log/dev-b.jsonl')!.split('\n').filter(Boolean).map((l) => JSON.parse(l) as { fields?: { title?: string } });
    expect(bLines.map((l) => l.fields?.title).filter(Boolean)).toEqual(['von B (älter als C)']);
    expect([titled(b, 'i1'), titled(b, 'i2')]).toEqual(['von X', 'von C']);
    // one more round: C (the winner of i2's title) writes the older title into the note (P-SR2-5), everyone reads it
    for (const [k, d] of [c, x, b, c, x].entries()) await d.sync(at(10 + k), WAIT);
    expect(dataText(x.data)).toBe(dataText(b.data));
    expect(dataText(c.data)).toBe(dataText(b.data));
  });

  it('der Snapshot eines Dritten nennt X bis n, die Zeilen fehlen und das Log von X ist nicht gelistet → wartet; gelistet, aber ohne die Zeilen → unvollständig, der Abgleich läuft weiter (ohne eigenen Snapshot)', async () => {
    const folder = new MemoryTransport();
    const [x, c, b] = [new StoreDevice('dev-x', folder), new StoreDevice('dev-c', folder), new StoreDevice('dev-b', folder)];
    x.edit((d) => ({ ...d, columns: [column], items: [item('i1')] }));
    await x.sync(at(1));
    await c.sync(at(2));
    await b.sync(at(3));
    const xLogBefore = folder.logs.get('dev-x.jsonl')!;
    const xSnapBefore = folder.snapshots.get('dev-x.json')!;
    rename(x, 'i1', 'neu von X', at(4));
    await x.sync(at(5));
    await c.sync(at(6)); // C's snapshot names X's new line
    // B's view: X's new log and snapshot have not arrived; first not listed at all …
    const hidden = { logs: new Set(['dev-x.jsonl']), snapshots: new Set(['dev-x.json']) };
    rename(b, 'i1', 'von B', at(5) + 1);
    const bLag = new StoreDevice('dev-b', lagging(folder, hidden));
    Object.assign(bLag, { data: b.data, baseRaw: b.baseRaw, hlcFlag: b.hlcFlag });
    const blocked = await bLag.sync(at(8), WAIT);
    expect(blocked.waiting?.map((w) => [w.deviceId, w.kind])).toEqual([['dev-x', 'waiting']]);
    expect(blocked.appended).toBe(0);
    // … then listed in its old version (lines missing, nothing waits): unvollständig, the run goes on, but no own snapshot
    const old = new MemoryTransport();
    for (const [k, v] of folder.logs) old.logs.set(k, k === 'dev-x.jsonl' ? xLogBefore : v);
    for (const [k, v] of folder.snapshots) old.snapshots.set(k, k === 'dev-x.json' ? xSnapBefore : v);
    for (const [k, v] of folder.files) old.files.set(k, v);
    const bOld = new StoreDevice('dev-b', old);
    Object.assign(bOld, { data: b.data, baseRaw: b.baseRaw, hlcFlag: b.hlcFlag });
    rename(bOld, 'i1', 'noch einmal von B', at(8) + 1);
    const snapshotBefore = old.snapshots.get('dev-b.json');
    const gap = await bOld.sync(at(9), WAIT);
    expect(gap.waiting).toBeUndefined();
    expect(gap.waits.map((w) => [w.deviceId, w.kind])).toEqual([['dev-x', 'incomplete']]);
    expect(gap.appended).toBeGreaterThan(0);
    expect(gap.snapshotWritten).toBe(false);
    expect(old.snapshots.get('dev-b.json')).toBe(snapshotBefore);
  });

  it('Gegenprobe: ohne waitFor (wie vor SIC2) liefe derselbe Lauf durch und schriebe', async () => {
    const folder = new MemoryTransport();
    const [x, c, b] = [new StoreDevice('dev-x', folder), new StoreDevice('dev-c', folder), new StoreDevice('dev-b', folder)];
    x.edit((d) => ({ ...d, columns: [column], items: [item('i1')] }));
    await x.sync(at(1));
    await c.sync(at(2));
    await b.sync(at(3));
    rename(x, 'i1', 'neu von X', at(4));
    await x.sync(at(5));
    await c.sync(at(6));
    const bLag = new StoreDevice('dev-b', lagging(folder, { logs: new Set(['dev-x.jsonl']), snapshots: new Set(['dev-x.json']) }));
    Object.assign(bLag, { data: b.data, baseRaw: b.baseRaw, hlcFlag: b.hlcFlag });
    rename(bLag, 'i1', 'von B', at(6) + 1);
    const r = await bLag.sync(at(8));
    expect(r.waiting).toBeUndefined();
    expect(r.appended).toBeGreaterThan(0);
  });

  it('die Gerätedatei von X liegt vor, Snapshot und Log kommen nie: X blockiert – frei (24 Stunden) gleichen die anderen wieder ab, ihre Änderungen stehen im Ordner', async () => {
    const folder = new MemoryTransport();
    const [a, b] = [new StoreDevice('dev-a', folder), new StoreDevice('dev-b', folder)];
    a.edit((d) => ({ ...d, columns: [column], items: [item('i1')] }));
    await a.sync(at(1), WAIT);
    await b.sync(at(2), WAIT);
    // X announced itself (device file with seq 3), its files never arrive
    folder.files.set(deviceFilePath('dev-x'), encodeDeviceFile({ deviceId: 'dev-x', name: 'iPhone', platform: 'ios', appVersion: '1.0.0', schemaVersion: SYNC_SCHEMA_VERSION, lastSyncAt: new Date(at(2)).toISOString(), seq: 3 }));
    rename(a, 'i1', 'von A', at(3));
    const held = await a.sync(at(4), WAIT);
    expect(held.waiting?.map((w) => [w.deviceId, w.files])).toEqual([['dev-x', 2]]);
    expect(folder.logs.get('dev-a.jsonl')).not.toContain('von A');
    // after 24 hours without a new version of X's files the store sets X free (syncStore keepWaitMemory/freeDevices)
    const free = await a.sync(at(4) + DAY, { waitFor: { free: ['dev-x'] } });
    expect(free.waiting).toBeUndefined();
    expect(free.waits.map((w) => [w.deviceId, w.kind, w.free])).toEqual([['dev-x', 'waiting', true]]);
    expect(folder.logs.get('dev-a.jsonl')).toContain('von A');
    expect((await b.sync(at(5) + DAY, { waitFor: { free: ['dev-x'] } })).data.items[0].title).toBe('von A');
  });

  it('die unterlegene Fassung von X steht nur im Log von X, ein Dritter hat das gewinnende Register im Snapshot, der Gewinner liest das Log von X spät: X verdichtet nicht vorher, der Text steht genau einmal da', async () => {
    const folder = new MemoryTransport();
    const hidden = { logs: new Set<string>(), snapshots: new Set<string>() };
    const [x, t3, w] = [new StoreDevice('dev-x', folder), new StoreDevice('dev-t', folder), new StoreDevice('dev-w', lagging(folder, hidden))];
    x.edit((d) => ({ ...d, columns: [column], items: [item('i1')] }));
    await x.sync(at(1), WAIT);
    await t3.sync(at(2), WAIT);
    await w.sync(at(3), WAIT);
    // X writes its note (older), W its own (younger) – W does not see X's log for a while
    x.edit((d) => ({ ...d, items: d.items.map((i) => ({ ...i, note: 'Knie (X)', updatedAt: at(4) })) }));
    await x.sync(at(5), WAIT);
    hidden.logs.add('dev-x.jsonl');
    hidden.snapshots.add('dev-x.json');
    await t3.sync(at(6), WAIT);
    w.edit((d) => ({ ...d, items: d.items.map((i) => ({ ...i, note: 'Rücken (W)', updatedAt: at(7) })) }));
    const wr = await w.sync(at(8), WAIT);
    // W read T's snapshot that names X's line, but not the line itself: no own snapshot (it would confirm the line)
    expect(wr.snapshotWritten).toBe(false);
    await t3.sync(at(9), WAIT);
    for (let k = 0; k < 3; k++) await x.sync(at(10 + k), { ...WAIT, compactAboveBytes: 1 });
    expect(folder.logs.get('dev-x.jsonl')).toContain('Knie (X)');
    // W reads X's log at last: the other version once in the note, on every device alike
    hidden.logs.clear();
    hidden.snapshots.clear();
    await w.sync(at(20), WAIT);
    for (const d of [x, t3, w]) await d.sync(at(21), WAIT);
    for (const d of [x, t3]) await d.sync(at(22), WAIT);
    const note = w.data.items[0].note ?? '';
    expect(note.split('Knie (X)').length - 1).toBe(1);
    expect(note).toContain('Rücken (W)');
    expect(dataText(x.data)).toBe(dataText(w.data));
    expect(dataText(t3.data)).toBe(dataText(w.data));
  });

  it('Beitritt zu einem verdichteten Bestand, danach gelingt das Entfernen eines Elements', async () => {
    const folder = new MemoryTransport();
    const [a, b] = [new StoreDevice('dev-a', folder), new StoreDevice('dev-b', folder)];
    a.edit((d) => ({ ...d, columns: [column], items: [item('i1'), item('i2', { sortKey: 'a1' })] }));
    await a.sync(at(1), WAIT);
    await b.sync(at(2), WAIT);
    for (let k = 0; k < 4; k++) {
      rename(a, 'i1', `Tag ${k}`, at(3) + k * DAY);
      await a.sync(at(4) + k * DAY, { ...WAIT, compactAboveBytes: 1 });
      await b.sync(at(5) + k * DAY, WAIT);
    }
    expect(folder.logs.get('dev-a.jsonl')!.split('\n').filter(Boolean).length).toBeLessThan(3);
    const j = new StoreDevice('dev-j', folder);
    const joined = await j.sync(at(6) + 4 * DAY, WAIT);
    expect(joined.waiting).toBeUndefined();
    expect(j.data.items.map((i) => i.id).sort()).toEqual(['i1', 'i2']);
    j.edit((d) => ({ ...d, items: d.items.filter((i) => i.id !== 'i2') }));
    const removed = await j.sync(at(7) + 4 * DAY, WAIT);
    expect(removed.refused).toEqual([]);
    await a.sync(at(8) + 4 * DAY, WAIT);
    expect(a.data.items.map((i) => i.id)).toEqual(['i1']);
  });

  it('eine FUTURE-Zeile (Uhr eines Geräts vor) hält den Abgleich nicht an', async () => {
    const folder = new MemoryTransport();
    const [x, b] = [new StoreDevice('dev-x', folder), new StoreDevice('dev-b', folder)];
    x.edit((d) => ({ ...d, columns: [column], items: [item('i1')] }));
    await x.sync(at(1), WAIT);
    await b.sync(at(2), WAIT);
    const seq = folder.logs.get('dev-x.jsonl')!.split('\n').filter(Boolean).length + 1;
    const future: SyncOp = { hlc: packHlc({ wall: at(2) + 3 * 60 * 60_000, counter: 0, node: 'dev-x' }), deviceId: 'dev-x', entity: 'item', id: 'i1', kind: 'patch', fields: { note: 'Zukunft', updatedAt: at(3) } };
    folder.logs.set('dev-x.jsonl', folder.logs.get('dev-x.jsonl')! + encodeLogLine(createLogLine(future, seq)));
    folder.files.set(deviceFilePath('dev-x'), encodeDeviceFile({ ...parseDeviceFile(folder.files.get(deviceFilePath('dev-x'))!)!, seq }));
    rename(b, 'i1', 'von B', at(3));
    const r = await b.sync(at(4), WAIT);
    expect(r.quarantine.map((q) => q.reason)).toEqual(['FUTURE']);
    expect(r.waiting).toBeUndefined();
    expect(r.waits).toEqual([]);
    expect(r.appended).toBe(1);
  });

  it('V-6: die eigene Gerätedatei nennt `seq` (die höchste geschriebene Zeile) – der Leser von e8458a0 überliest das Feld', async () => {
    const folder = new MemoryTransport();
    const a = new StoreDevice('dev-a', folder);
    a.edit((d) => ({ ...d, columns: [column], items: [item('i1'), item('i2', { sortKey: 'a1' })] }));
    const r = await a.sync(at(1), WAIT);
    const text = folder.files.get(deviceFilePath('dev-a'))!;
    expect(parseDeviceFile(text)?.seq).toBe(r.ownSeq);
    expect(r.ownSeq).toBe(folder.logs.get('dev-a.jsonl')!.split('\n').filter(Boolean).length);
    // the reader of e8458a0 (`git show e8458a0:src/core/sync/workspace.ts`, parseDeviceFile) takes the named fields only
    const readerE8458a0 = (s: string) => {
      const v = JSON.parse(s) as Record<string, unknown>;
      const str = (x: unknown) => (typeof x === 'string' ? x : '');
      return { deviceId: v.deviceId, name: str(v.name), platform: str(v.platform), appVersion: str(v.appVersion), schemaVersion: v.schemaVersion, lastSyncAt: str(v.lastSyncAt) };
    };
    expect(readerE8458a0(text)).toEqual({ deviceId: 'dev-a', name: 'dev-a', platform: 'web', appVersion: '1.0.0', schemaVersion: SYNC_SCHEMA_VERSION, lastSyncAt: new Date(at(1)).toISOString() });
    // a waiting run writes it not; a run without new lines keeps it
    expect((await runSync(folder, { outbox: [] }, 'dev-a', () => at(2), WAIT)).ownSeq).toBe(r.ownSeq);
  });
});

// R13-ST1-B1 (b), seed 697 of the long run: lines of X read in an earlier run and compacted since live only in X's snapshot. A run
// without that snapshot (it waits) counted them as read – `present` is the knowledge of every run – and judged a state without them.
describe('R13-ST1-B1: Zeilen, die nur der wartende Snapshot hält, halten den Lauf', () => {
  const base = {
    deviceId: 'dev-c',
    devices: ['dev-a'],
    targets: new Map([['dev-a', 9]]),
    highest: new Map([['dev-a', 9]]),
    present: new Map([['dev-a', 9]]),
    logs: ['dev-a.jsonl'],
    snapshots: ['dev-a.json'],
    snapshotRead: new Set<string>(),
    lineRead: new Set(['dev-a']),
    version: () => '1',
  };

  it('the state holds lines 9 only (1–8 compacted into the snapshot that waits): the run waits', () => {
    const waits = deviceWaits({ ...base, waiting: ['snapshot/dev-a.json'], held: new Map() });
    expect(blockingWaits(waits).map((w) => [w.deviceId, w.read, w.target])).toEqual([['dev-a', 9, 9]]);
  });

  it('counter-checks: the snapshot read (it holds 1–8), nothing of X waiting, or without `held` – the run goes on', () => {
    expect(deviceWaits({ ...base, waiting: [], snapshotRead: new Set(['dev-a']), held: new Map([['dev-a', 9]]) })).toEqual([]);
    expect(blockingWaits(deviceWaits({ ...base, waiting: [], held: new Map() }))).toEqual([]);
    expect(deviceWaits({ ...base, waiting: ['snapshot/dev-a.json'] })).toEqual([]);
  });
});

// R13-SIC2-B8 (seeds 3068 and 3454 of the property test): a new device joined without data of its own while a file of another
// device was a placeholder – it wrote no snapshot and no line, only its device file with `seq: 0`. It has nothing to deliver.
describe('R13-SIC2-B8: ein Gerät ohne eigene Daten hält niemanden an', () => {
  const base = {
    deviceId: 'dev-a',
    devices: ['dev-c'],
    highest: new Map<string, number>(),
    present: new Map<string, number>(),
    held: new Map<string, number>(),
    logs: ['dev-a.jsonl'],
    snapshots: ['dev-a.json'],
    waiting: [] as string[],
    snapshotRead: new Set(['dev-a']),
    lineRead: new Set(['dev-a']),
    version: () => '1',
  };

  it('its device file says `seq: 0`, nothing of it listed or only its empty log (read, no line): no wait, no gap', () => {
    expect(deviceWaits({ ...base, targets: new Map([['dev-c', 0]]) })).toEqual([]);
    expect(deviceWaits({ ...base, targets: new Map([['dev-c', 0]]), logs: ['dev-a.jsonl', 'dev-c.jsonl'] })).toEqual([]);
  });

  it('counter-checks: a device file without `seq` (e8458a0), or `seq: 0` with its log waiting or a snapshot of it listed – it waits as before', () => {
    const blocking = (input: Partial<typeof base> & { targets: Map<string, number> }) => blockingWaits(deviceWaits({ ...base, ...input })).map((w) => w.deviceId);
    expect(blocking({ targets: new Map() })).toEqual(['dev-c']);
    expect(blocking({ targets: new Map([['dev-c', 0]]), logs: ['dev-a.jsonl', 'dev-c.jsonl'], waiting: ['log/dev-c.jsonl'] })).toEqual(['dev-c']);
    expect(blocking({ targets: new Map([['dev-c', 0]]), snapshots: ['dev-a.json', 'dev-c.json'], waiting: ['snapshot/dev-c.json'] })).toEqual(['dev-c']);
    expect(blocking({ targets: new Map([['dev-c', 0]]), snapshots: ['dev-a.json', 'dev-c.json'] })).toEqual(['dev-c']);
  });
});
