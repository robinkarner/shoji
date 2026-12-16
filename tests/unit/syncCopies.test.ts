// Copies of a device's log and snapshot (r13-sic2, P-SIC2-1; SA0 finding A9 (iii); architecture „iCloud-Ordner“, rule
// „Konflikte“): iCloud keeps a copy of a file beside it („dev-a 2.jsonl“) or a conflict version, Windows names it „dev-a (1).jsonl“ or
// „dev-a - Kopie.jsonl“. The own device unites a copy of its own log – a line with a free number as it is, a line whose number
// stands in its own log with other content again under a new number, a line below its own snapshot counts as present when it
// changes nothing – and removes the copy afterwards; never every version into the quarantine. Copies of other devices are only read.
// Only `snapshot/<id>.json` is a device's own snapshot: a copy flows into the state but never counts as the previous own one or as a
// confirmation. Taken over from SA0 (V-2): `kern.test.ts` „A9 (iii)“ and `pruefung/diagnose-kern.test.ts` „A9 (iii) mit Snapshot“
// (there the count of the quarantine was recorded, here the expectation of P-SIC2-1); red at 2b5f123: `kopien-rot.txt`.

import { describe, expect, it } from 'vitest';

import { runSync } from '../../src/core/sync/engine';
import { folderTransport, SYNC_FOLDER_HANDLE } from '../../src/core/sync/folderStore';
import { packHlc } from '../../src/core/sync/hlc';
import { httpTransport } from '../../src/core/sync/httpTransport';
import { createLogLine, encodeLogLine } from '../../src/core/sync/logCodec';
import { assertCopyName, conflictVersionName, deviceOfFileName, isLogPart, LOG_EXT, MemoryTransport } from '../../src/core/sync/transport';
import { SYNC_SCHEMA_VERSION } from '../../src/core/sync/schema';
import type { SyncOp } from '../../src/core/sync/types';
import { encodeDeviceFile, readSchemaGate, removeOwnDeviceCopies, SYNC_FORMAT_VERSION, type SyncManifest } from '../../src/core/sync/workspace';
import { fsaTransport } from '../../src/platform/sync/transport.web';
import { FakeDir } from '../fakes/fsaFolder';
import { IcloudWorld } from '../fakes/icloudFolder';
import { FakeDav, WEBDAV_BASE, WEBDAV_PASSWORD, WEBDAV_USER } from '../fakes/webdavFake';
import { webdavStore } from '../../src/core/sync/webdav';
import { at, column, DAY, Dev, item } from './syncSa0Device';

/** A WebDAV store over the fake server, its sync folder made. */
function davStore() {
  const dav = new FakeDav();
  dav.dirs.add('shoji');
  return webdavStore({ url: WEBDAV_BASE, user: WEBDAV_USER, password: WEBDAV_PASSWORD, dir: 'shoji' }, { fetch: dav.fetch, now: () => at(0) });
}

const put = (id: string, wall: number, dev = 'dev-a', title = 'Laufen'): SyncOp => ({
  hlc: packHlc({ wall, counter: 0, node: dev }),
  deviceId: dev,
  entity: 'item',
  id,
  kind: 'put',
  fields: (({ id: _i, ...rest }) => rest)(item(id, { title })) as never,
});
const col = (dev = 'dev-a'): SyncOp => ({ hlc: packHlc({ wall: at(1), counter: 0, node: dev }), deviceId: dev, entity: 'column', id: 'c1', kind: 'put', fields: (({ id: _i, ...rest }) => rest)(column) as never });
const lines = (...ops: [SyncOp, number][]) => ops.map(([op, seq]) => encodeLogLine(createLogLine(op, seq))).join('');
const ownConflicts = <T extends { reason: string; deviceId?: string }>(q: T[], dev = 'dev-a') => q.filter((x) => x.reason === 'SEQ_CONFLICT' && x.deviceId === dev);

describe('A9 (iii) Kopie des eigenen Logs (SA0 kern.test.ts, V-2)', () => {
  it('eine Kopie mit gleicher Nummer und anderem Inhalt nimmt dem eigenen Gerät keine Daten', async () => {
    const folder = new MemoryTransport();
    // the own log and an iCloud copy of it („dev-a 2.jsonl“): line 2 differs (two installations with one device id, or a file
    // version from before a lost write)
    folder.logs.set('dev-a.jsonl', lines([col(), 1], [put('x1', at(2)), 2]));
    folder.logs.set('dev-a 2.jsonl', lines([col(), 1], [put('y1', at(3)), 2]));
    const r = await runSync(folder, { outbox: [] }, 'dev-a', () => at(10));
    // architecture („Regeln für iCloud“): the own device unites its lines – nothing of its own goes missing
    expect(r.data.items.map((i) => i.id).sort()).toEqual(['x1', 'y1']);
  });
});

describe('Prüfung A9 (iii): mit dem eigenen Snapshot, wie engine.ts ihn nach jedem Anhängen schreibt (SA0 diagnose-kern, V-2 mit der Erwartung aus P-SIC2-1)', () => {
  for (const withSnapshot of [true, false]) {
    it(`Kopie des eigenen Logs ${withSnapshot ? 'mit' : 'ohne'} eigenen Snapshot: beide Fassungen da, 0 eigene Zeilen in der Quarantäne`, async () => {
      const folder = new MemoryTransport();
      // dev-a writes col (seq 1) and x1 (seq 2) through runSync – the engine writes its snapshot in the same run
      await runSync(folder, { outbox: [col(), put('x1', at(2))] }, 'dev-a', () => at(3));
      const own = folder.logs.get('dev-a.jsonl')!;
      const firstLine = own.split('\n')[0] + '\n';
      folder.logs.set('dev-a 2.jsonl', firstLine + encodeLogLine(createLogLine(put('y1', at(3)), 2)));
      if (!withSnapshot) folder.snapshots.clear();
      const r = await runSync(folder, { outbox: [] }, 'dev-a', () => at(10));
      expect(r.data.items.map((i) => i.id).sort()).toEqual(['x1', 'y1']);
      expect(ownConflicts(r.quarantine)).toEqual([]);
      // y1 again under a new number, the copy gone; a second run finds nothing more to do
      expect(r.copies).toMatchObject({ files: 1, again: 1, verbatim: 0, removed: 1 });
      expect(folder.logs.has('dev-a 2.jsonl')).toBe(false);
      const again = await runSync(folder, { outbox: [] }, 'dev-a', () => at(11));
      expect(again.appended).toBe(0);
      expect(again.data.items.map((i) => i.id).sort()).toEqual(['x1', 'y1']);
    });
  }

  it('Gegenprobe: ohne die Vereinigung (die Kopie bei einem anderen Gerät gelesen) bleibt die Fassung der Kopie in der Quarantäne – genau die, nicht die eigene', async () => {
    const folder = new MemoryTransport();
    folder.logs.set('dev-a.jsonl', lines([col(), 1], [put('x1', at(2)), 2]));
    folder.logs.set('dev-a 2.jsonl', lines([col(), 1], [put('y1', at(3)), 2]));
    const b = await runSync(folder, { outbox: [] }, 'dev-b', () => at(10));
    // B only reads: the version of A's own log counts, the copy's goes to the quarantine (read, not applied) – nothing removed
    expect(b.data.items.map((i) => i.id)).toEqual(['x1']);
    expect(ownConflicts(b.quarantine).map((q) => q.source)).toEqual(['dev-a 2.jsonl']);
    expect(folder.logs.has('dev-a 2.jsonl')).toBe(true);
    // once A united it, B has both
    await runSync(folder, { outbox: [] }, 'dev-a', () => at(11));
    expect((await runSync(folder, { outbox: [] }, 'dev-b', () => at(12))).data.items.map((i) => i.id).sort()).toEqual(['x1', 'y1']);
  });
});

describe('P-SIC2-1: Kopien vereinigen, dann entfernen', () => {
  it('eine Zeile mit freier Nummer wortgleich in das eigene Log, die Kopie danach weg (Windows-Name „(1)“)', async () => {
    const folder = new MemoryTransport();
    folder.logs.set('dev-a.jsonl', lines([col(), 1]));
    // a lost write: the copy holds lines 1 and 2, the own log only 1
    folder.logs.set('dev-a (1).jsonl', lines([col(), 1], [put('x1', at(2)), 2]));
    const r = await runSync(folder, { outbox: [put('x2', at(4))] }, 'dev-a', () => at(5));
    expect(r.copies).toMatchObject({ files: 1, verbatim: 1, again: 0, removed: 1 });
    const own = folder.logs.get('dev-a.jsonl')!;
    expect(own).toContain(encodeLogLine(createLogLine(put('x1', at(2)), 2)));
    // the new op after it, numbered above everything seen
    expect(own).toContain('"seq":3');
    expect(folder.logs.has('dev-a (1).jsonl')).toBe(false);
    expect(r.data.items.map((i) => i.id).sort()).toEqual(['x1', 'x2']);
  });

  it('unter dem eigenen Snapshot: dieselbe Zeile gilt als vorhanden, eine abweichende kommt neu – nie verloren', async () => {
    const folder = new MemoryTransport();
    const a = new Dev('dev-a', folder);
    a.edit((d) => ({ ...d, columns: [column], items: [item('x1')] }));
    // r13-su2 (L-78): the own snapshot comes on occasions only – the first run writes it, so the setup's own log holds no line
    // above it (before: a second run renamed x1 and wrote the snapshot again; compaction never goes above the own snapshot)
    await a.sync(at(2));
    const before = folder.logs.get('dev-a.jsonl')!;
    // the own log was compacted (lines below the snapshot gone) – one copy repeats line 1 as it was, one says something else at 2
    folder.logs.set('dev-a.jsonl', '');
    folder.logs.set('dev-a 2.jsonl', before.split('\n')[0] + '\n');
    folder.logs.set('dev-a 3.jsonl', encodeLogLine(createLogLine(put('z9', at(3), 'dev-a', 'aus der Kopie'), 2)));
    const r = await runSync(folder, { outbox: [] }, 'dev-a', () => at(6));
    expect(r.copies).toMatchObject({ files: 2, verbatim: 0, again: 1, removed: 2 });
    expect(r.data.items.map((i) => [i.id, i.title]).sort()).toEqual([
      ['x1', 'Laufen'],
      ['z9', 'aus der Kopie'],
    ]);
    expect(ownConflicts(r.quarantine)).toEqual([]);
  });

  it('eine Kopie mit Zeilen eines anderen Geräts bleibt liegen (gelesen, nicht entfernt); die Kopie eines anderen Geräts nie entfernt', async () => {
    const folder = new MemoryTransport();
    folder.logs.set('dev-a.jsonl', lines([col(), 1]));
    folder.logs.set('dev-a 2.jsonl', lines([col(), 1], [put('x1', at(2)), 2], [put('b1', at(2), 'dev-b'), 1]));
    folder.logs.set('dev-b 2.jsonl', lines([put('b2', at(2), 'dev-b'), 2]));
    const r = await runSync(folder, { outbox: [] }, 'dev-a', () => at(5));
    expect(r.copies).toMatchObject({ files: 1, verbatim: 1, removed: 0, foreign: 2 });
    expect([...folder.logs.keys()].sort()).toEqual(['dev-a 2.jsonl', 'dev-a.jsonl', 'dev-b 2.jsonl']);
    expect(r.data.items.map((i) => i.id).sort()).toEqual(['b1', 'b2', 'x1']);
  });

  it('nur lesend (Schema-Tor): vereinigt im Speicher, schreibt und entfernt nichts', async () => {
    const folder = new MemoryTransport();
    folder.logs.set('dev-a.jsonl', lines([col(), 1], [put('x1', at(2)), 2]));
    folder.logs.set('dev-a 2.jsonl', lines([col(), 1], [put('y1', at(3)), 2]));
    const text = JSON.stringify([...folder.logs]);
    const r = await runSync(folder, { outbox: [] }, 'dev-a', () => at(10), { readOnly: true });
    expect(r.data.items.map((i) => i.id).sort()).toEqual(['x1', 'y1']);
    expect(JSON.stringify([...folder.logs])).toBe(text);
  });
});

describe('P-SIC2-1: Snapshot-Kopien', () => {
  it('eine ältere Snapshot-Kopie hält die Verdichtung der anderen nicht auf und ist nie der eigene Snapshot; die eigene Kopie geht nach dem nächsten eigenen Snapshot', async () => {
    const folder = new MemoryTransport();
    const [a, b] = [new Dev('dev-a', folder), new Dev('dev-b', folder)];
    a.edit((d) => ({ ...d, columns: [column], items: [item('x1'), item('x2', { sortKey: 'a1' })] }));
    await a.sync(at(1));
    await b.sync(at(2));
    // an old copy of B's snapshot (B had read nothing of A then) – sorts before „dev-b.json“
    const empty = new MemoryTransport();
    await runSync(empty, { outbox: [] }, 'dev-b', () => at(0));
    folder.snapshots.set('dev-b 2.json', empty.snapshots.get('dev-b.json')!);
    // and an old copy of A's own snapshot
    folder.snapshots.set('dev-a 2.json', folder.snapshots.get('dev-a.json')!);
    let ownWritten = 0;
    for (let day = 1; day <= 3; day++) {
      a.edit((d) => ({ ...d, items: d.items.map((i) => (i.id === 'x1' ? { ...i, title: `Tag ${day}`, updatedAt: at(3) + day * DAY } : i)) }));
      const ra = await a.sync(at(4) + day * DAY, { compactAboveBytes: 1 });
      // A's own copy goes after A's next own snapshot (r13-su2, L-78: written on occasions only – here once B confirmed more);
      // B's copy is only read by A
      if (ra.snapshotWritten) ownWritten++;
      expect(folder.snapshots.has('dev-a 2.json')).toBe(ownWritten === 0);
      expect(folder.snapshots.has('dev-b 2.json')).toBe(true);
      await b.sync(at(5) + day * DAY);
      // B removed its own copy after its own snapshot – iCloud brings the old one back
      expect(folder.snapshots.has('dev-b 2.json')).toBe(false);
      folder.snapshots.set('dev-b 2.json', empty.snapshots.get('dev-b.json')!);
    }
    expect(ownWritten).toBeGreaterThan(0);
    const r = await a.sync(at(4) + 4 * DAY, { compactAboveBytes: 1 });
    // B confirmed A's lines in its own snapshot: A compacted, the copy of B's old snapshot held nothing up
    const ownLines = folder.logs.get('dev-a.jsonl')!.split('\n').filter(Boolean).length;
    expect(ownLines).toBeLessThan(5);
    expect(r.data.items.find((i) => i.id === 'x1')?.title).toBe('Tag 3');
  });

  it('Gegenprobe: die Kopie unter dem Namen des eigenen Snapshots gelesen, hielte sie die Verdichtung auf (B bestätigt nichts)', async () => {
    const folder = new MemoryTransport();
    const [a, b] = [new Dev('dev-a', folder), new Dev('dev-b', folder)];
    a.edit((d) => ({ ...d, columns: [column], items: [item('x1')] }));
    await a.sync(at(1));
    await b.sync(at(2));
    const empty = new MemoryTransport();
    await runSync(empty, { outbox: [] }, 'dev-b', () => at(0));
    for (let day = 1; day <= 3; day++) {
      a.edit((d) => ({ ...d, items: d.items.map((i) => ({ ...i, title: `Tag ${day}`, updatedAt: at(3) + day * DAY })) }));
      folder.snapshots.set('dev-b.json', empty.snapshots.get('dev-b.json')!);
      await a.sync(at(4) + day * DAY, { compactAboveBytes: 1 });
      await b.sync(at(5) + day * DAY);
    }
    folder.snapshots.set('dev-b.json', empty.snapshots.get('dev-b.json')!);
    await a.sync(at(4) + 4 * DAY, { compactAboveBytes: 1 });
    expect(folder.logs.get('dev-a.jsonl')!.split('\n').filter(Boolean).length).toBeGreaterThanOrEqual(5);
  });
});

describe('P-SIC2-1: Entfernen je Weg (removeLog, removeSnapshot)', () => {
  const copyLines = lines([col(), 1], [put('y1', at(3)), 2]);

  it('Namen: nur aus der Liste, mit der Endung, ohne „/“ – Kopien-Namen sind erlaubt, Pfade nicht', () => {
    for (const ok of ['dev-a 2.jsonl', 'dev-a (1).jsonl', 'dev-a - Kopie.jsonl', 'dev-a~17.jsonl']) expect(() => assertCopyName(ok, LOG_EXT)).not.toThrow();
    for (const bad of ['../dev-a.jsonl', 'log/dev-a 2.jsonl', '.dev-a.jsonl.icloud', 'dev-a 2.json', '.jsonl', 'a\\b.jsonl']) expect(() => assertCopyName(bad, LOG_EXT), bad).toThrow();
    expect(conflictVersionName('dev-a.jsonl', 'x.y/1')).toBe('dev-a~x%2Ey%2F1.jsonl');
    expect(deviceOfFileName('dev-a~17.jsonl')).toBe('dev-a');
    expect(isLogPart('dev-a.000002.jsonl', 'dev-a')).toBe(true);
    expect(isLogPart('dev-a 2.jsonl', 'dev-a')).toBe(false);
  });

  it('MemoryTransport', async () => {
    const t = new MemoryTransport();
    t.logs.set('dev-a.jsonl', lines([col(), 1], [put('x1', at(2)), 2]));
    t.logs.set('dev-a 2.jsonl', copyLines);
    await runSync(t, { outbox: [] }, 'dev-a', () => at(5));
    expect([...t.logs.keys()]).toEqual(['dev-a.jsonl']);
  });

  it('Ordner im Web (fsaTransport, removeEntry) – Windows-Name „- Kopie“', async () => {
    const root = new FakeDir('iCloudDrive/Shoji');
    root.put('log/dev-a.jsonl', lines([col(), 1], [put('x1', at(2)), 2]));
    root.put('log/dev-a - Kopie.jsonl', copyLines);
    const r = await runSync(fsaTransport(root), { outbox: [] }, 'dev-a', () => at(5));
    expect(r.data.items.map((i) => i.id).sort()).toEqual(['x1', 'y1']);
    expect([...root.dirAt('log').files.keys()]).toEqual(['dev-a.jsonl']);
  });

  it('HTTP-Anbieter (httpTransport über FileStore.remove, WebDAV)', async () => {
    const store = davStore();
    await store.write('log/dev-a.jsonl', lines([col(), 1], [put('x1', at(2)), 2]), { overwrite: true });
    await store.write('log/dev-a 2.jsonl', copyLines, { overwrite: true });
    const r = await runSync(httpTransport(store), { outbox: [] }, 'dev-a', () => at(5));
    expect(r.data.items.map((i) => i.id).sort()).toEqual(['x1', 'y1']);
    expect((await store.list('log')).map((e) => e.name)).toEqual(['dev-a.jsonl']);
  });

  it('iCloud-Ordner: umbenannte Kopie entfernt; eine Konfliktversion als eigener Eintrag gelesen und nach dem Schreiben gelöst – die eines anderen Geräts nie', async () => {
    const world = new IcloudWorld({ conflicts: 'versions' });
    const t = (dev: string) => folderTransport(world.device(dev), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after });
    world.put('log/dev-a.jsonl', lines([col(), 1], [put('x1', at(2)), 2]));
    world.put('log/dev-a 2.jsonl', lines([col(), 1], [put('y1', at(3)), 2]));
    // a conflict version of A's log (line 2 says z1) and one of B's log
    world.folder().conflicts.set('log/dev-a.jsonl', [{ text: lines([col(), 1], [put('z1', at(3)), 2]), writer: 'dev-a', seq: 901, visibleAt: world.now, modified: world.now }]);
    world.put('log/dev-b.jsonl', lines([put('b1', at(2), 'dev-b'), 1]));
    world.folder().conflicts.set('log/dev-b.jsonl', [{ text: lines([put('b9', at(2), 'dev-b'), 1]), writer: 'dev-b', seq: 902, visibleAt: world.now, modified: world.now }]);
    const r = await runSync(t('dev-a'), { outbox: [] }, 'dev-a', () => at(5));
    expect(r.data.items.map((i) => i.id).sort()).toEqual(['b1', 'x1', 'y1', 'z1']);
    expect(r.copies).toMatchObject({ files: 2, again: 2, removed: 2, foreign: 1 });
    expect(world.dump().has('log/dev-a 2.jsonl')).toBe(false);
    expect(world.folder().conflicts.has('log/dev-a.jsonl')).toBe(false);
    // B's conflict version is only read (its version of line 1 in the quarantine), never resolved
    expect(world.folder().conflicts.has('log/dev-b.jsonl')).toBe(true);
    expect(ownConflicts(r.quarantine)).toEqual([]);
  });

  it('iCloud-Ordner: kommt zwischen Lesen und Lösen eine neue Konfliktversion dazu, wird nicht gelöst (der nächste Lauf liest sie)', async () => {
    const world = new IcloudWorld({ conflicts: 'versions' });
    const module = world.device('dev-a');
    const t = folderTransport(module, SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after });
    world.put('log/dev-a.jsonl', lines([col(), 1], [put('x1', at(2)), 2]));
    const v1 = { text: lines([col(), 1], [put('z1', at(3)), 2]), writer: 'dev-a', seq: 901, visibleAt: world.now, modified: world.now };
    world.folder().conflicts.set('log/dev-a.jsonl', [v1]);
    // the module answers the listing, then a second version arrives before the run resolves
    let late = false;
    const appendLog = t.appendLog.bind(t);
    t.appendLog = async (name, text) => {
      await appendLog(name, text);
      if (!late) {
        late = true;
        world.folder().conflicts.set('log/dev-a.jsonl', [v1, { text: lines([col(), 1], [put('w1', at(3)), 2]), writer: 'dev-a', seq: 903, visibleAt: world.now, modified: world.now }]);
      }
    };
    await runSync(t, { outbox: [] }, 'dev-a', () => at(5));
    expect(world.folder().conflicts.get('log/dev-a.jsonl')?.length).toBe(2);
    const next = await runSync(folderTransport(module, SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after }), { outbox: [] }, 'dev-a', () => at(6));
    expect(next.data.items.map((i) => i.id).sort()).toEqual(['w1', 'x1', 'z1']);
    expect(world.folder().conflicts.has('log/dev-a.jsonl')).toBe(false);
  });
});

describe('Architektur „Konflikte“: nur Namen mit LOG_EXT bzw. SNAPSHOT_EXT – der Filter in httpTransport wird nicht aufgeweitet', () => {
  const valid = lines([col('dev-b'), 1], [put('b1', at(2), 'dev-b'), 2]);

  it('x.jsonl.crswap (Chrome) und .x.jsonl.icloud (iCloud) in log/ sind kein Log; Gegenprobe: derselbe Inhalt als x.jsonl wird gelesen', async () => {
    for (const odd of ['dev-b.jsonl.crswap', '.dev-b.jsonl.icloud']) {
      const memory = new MemoryTransport();
      memory.logs.set(odd, valid);
      const store = davStore();
      await store.write(`log/${odd}`, valid, { overwrite: true });
      const root = new FakeDir('iCloudDrive/Shoji');
      root.put(`log/${odd}`, valid);
      const web = fsaTransport(root);
      for (const t of [memory, httpTransport(store), web]) {
        // the browser's folder lists iCloud's placeholder under the name it stands for – a waiting file, never its content
        if (t === web && odd.endsWith('.icloud')) {
          expect(await t.listLogs()).toEqual(['dev-b.jsonl']);
          await expect(t.readLog('dev-b.jsonl')).rejects.toMatchObject({ kind: 'waiting' });
        } else expect(await t.listLogs(), odd).toEqual([]);
        expect((await runSync(t, { outbox: [] }, 'dev-a', () => at(5), { waitFor: {} })).data.items, odd).toEqual([]);
      }
    }
    const memory = new MemoryTransport();
    memory.logs.set('dev-b.jsonl', valid);
    expect((await runSync(memory, { outbox: [] }, 'dev-a', () => at(5))).data.items.map((i) => i.id)).toEqual(['b1']);
  });

  it('der iCloud-Platzhalter „.x.jsonl.icloud“ im Ordner im Web steht für x.jsonl – er wartet, wird nie als leer gelesen', async () => {
    const root = new FakeDir('iCloudDrive/Shoji');
    root.put('log/dev-b.jsonl', valid);
    root.placeholder('log/dev-b.jsonl');
    const t = fsaTransport(root);
    expect(await t.listLogs()).toEqual(['dev-b.jsonl']);
    await expect(t.readLog('dev-b.jsonl')).rejects.toMatchObject({ kind: 'waiting' });
  });
});

describe('R13-SIC2-B1: Kopien von Gerätedateien in devices/ über die echten Transporte (Anf. 1, Anf. 4)', () => {
  const manifest = { formatVersion: SYNC_FORMAT_VERSION } as SyncManifest;
  const devFile = (id: string, name: string, schemaVersion = SYNC_SCHEMA_VERSION) =>
    encodeDeviceFile({ deviceId: id, name, platform: 'ios', appVersion: '1.0.0', schemaVersion, lastSyncAt: name === 'echt' ? '2026-11-02T00:00:00.000Z' : '2026-11-01T00:00:00.000Z' });
  const icloud = (world: IcloudWorld, dev = 'dev-a') => folderTransport(world.device(dev), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after });

  it('iCloud-Ordner: Konfliktversion und umbenannte Kopie werden gelesen – jedes Gerät einmal, der Abgleich läuft; Gegenprobe: schreiben unter einem Kopien-Namen bleibt verboten', async () => {
    const world = new IcloudWorld({ conflicts: 'versions' });
    world.put('devices/dev-b.json', devFile('dev-b', 'echt'));
    world.put('devices/dev-b 2.json', devFile('dev-b', 'Kopie'));
    world.folder().conflicts.set('devices/dev-b.json', [{ text: devFile('dev-b', 'Version'), writer: 'dev-b', seq: 901, visibleAt: world.now, modified: world.now }]);
    const t = icloud(world);
    const gate = await readSchemaGate(t, manifest);
    expect(gate.devices.map((d) => d.name)).toEqual(['echt']);
    expect(gate.copies).toBe(2);
    expect(gate.copyFiles.map((c) => c.name).sort()).toEqual(['dev-b 2.json', 'dev-b~901.json']);
    // the run that used to stop at the gate goes through
    world.put('log/dev-b.jsonl', lines([col('dev-b'), 1], [put('b1', at(2), 'dev-b'), 2]));
    expect((await runSync(t, { outbox: [] }, 'dev-a', () => at(5), { peers: gate.devices })).data.items.map((i) => i.id)).toEqual(['b1']);
    await expect(t.writeFile('devices/dev-b 2.json', devFile('dev-b', 'x'))).rejects.toThrow(/nicht erlaubt/);
    await expect(t.readFile('devices/../manifest.json')).rejects.toThrow(/nicht erlaubt/);
  });

  it('Ordner im Web: die Windows-Kopie „dev-b (1).json“ wird gelesen; Gegenprobe: ein neueres Schema in der Kopie schließt das Tor', async () => {
    const root = new FakeDir('iCloudDrive/Shoji');
    root.put('devices/dev-b.json', devFile('dev-b', 'echt'));
    root.put('devices/dev-b (1).json', devFile('dev-b', 'Kopie'));
    const t = fsaTransport(root);
    expect(await readSchemaGate(t, manifest)).toMatchObject({ readOnly: false, devices: [{ name: 'echt' }], copies: 1, copyFiles: [{ name: 'dev-b (1).json', deviceId: 'dev-b' }], waiting: 0 });
    root.put('devices/dev-b (1).json', devFile('dev-b', 'Kopie', SYNC_SCHEMA_VERSION + 1));
    expect((await readSchemaGate(t, manifest)).readOnly).toBe(true);
  });

  it('eine Kopie, die noch wartet, hält den Abgleich nicht an (übersprungen, gezählt); Gegenprobe: wartet die Gerätedatei selbst, wartet der Lauf wie bisher', async () => {
    const root = new FakeDir('iCloudDrive/Shoji');
    root.put('devices/dev-b.json', devFile('dev-b', 'echt'));
    root.put('devices/dev-b 2.json', devFile('dev-b', 'Kopie'));
    root.placeholder('devices/dev-b 2.json');
    const t = fsaTransport(root);
    expect(await readSchemaGate(t, manifest)).toMatchObject({ devices: [{ name: 'echt' }], copies: 0, waiting: 1 });
    root.placeholder('devices/dev-b.json');
    await expect(readSchemaGate(t, manifest)).rejects.toMatchObject({ kind: 'waiting' });
  });

  it('R13-SIC2-B7: a hidden name in devices/ (the macOS companion „._dev-b.json“) is skipped and counted, the run goes through; counter-check: such a name stays refused for reading', async () => {
    const root = new FakeDir('iCloudDrive/Shoji');
    root.put('devices/dev-b.json', devFile('dev-b', 'echt'));
    root.put('devices/._dev-b.json', devFile('dev-b', 'Begleitdatei'));
    root.put('log/dev-b.jsonl', lines([col('dev-b'), 1], [put('b1', at(2), 'dev-b'), 2]));
    const t = fsaTransport(root);
    const gate = await readSchemaGate(t, manifest);
    expect(gate).toMatchObject({ readOnly: false, devices: [{ name: 'echt' }], copies: 0, copyFiles: [], waiting: 0, skipped: 1, unreadable: [] });
    expect((await runSync(t, { outbox: [] }, 'dev-a', () => at(5), { peers: gate.devices })).data.items.map((i) => i.id)).toEqual(['b1']);
    await expect(t.readFile('devices/._dev-b.json')).rejects.toThrow(/nicht erlaubt/);
  });

  it('die eigenen Kopien gehen nach der eigenen Datei (iCloud: umbenannt entfernt, Konfliktversion gelöst; Web: removeEntry) – fremde nie, und nie eine Datei „<id>.json“', async () => {
    const world = new IcloudWorld({ conflicts: 'versions' });
    world.put('devices/dev-a.json', devFile('dev-a', 'echt'));
    world.put('devices/dev-a 2.json', devFile('dev-a', 'Kopie'));
    world.folder().conflicts.set('devices/dev-a.json', [{ text: devFile('dev-a', 'Version'), writer: 'dev-a', seq: 901, visibleAt: world.now, modified: world.now }]);
    world.put('devices/dev-b.json', devFile('dev-b', 'echt'));
    world.put('devices/dev-b 2.json', devFile('dev-b', 'Kopie'));
    world.folder().conflicts.set('devices/dev-b.json', [{ text: devFile('dev-b', 'Version'), writer: 'dev-b', seq: 902, visibleAt: world.now, modified: world.now }]);
    // a file named after another id that holds this device's id is no copy to remove
    world.put('devices/dev-c.json', devFile('dev-a', 'falsch abgelegt'));
    const t = icloud(world);
    const gate = await readSchemaGate(t, manifest);
    expect(await removeOwnDeviceCopies(t, 'dev-a', gate)).toBe(2);
    expect([...world.dump().keys()].filter((p) => p.startsWith('devices/')).sort()).toEqual(['devices/dev-a.json', 'devices/dev-b 2.json', 'devices/dev-b.json', 'devices/dev-c.json']);
    expect(world.folder().conflicts.has('devices/dev-a.json')).toBe(false);
    expect(world.folder().conflicts.has('devices/dev-b.json')).toBe(true);
    // the folder in the browser
    const root = new FakeDir('iCloudDrive/Shoji');
    root.put('devices/dev-a.json', devFile('dev-a', 'echt'));
    root.put('devices/dev-a - Kopie.json', devFile('dev-a', 'Kopie'));
    root.put('devices/dev-b (1).json', devFile('dev-b', 'Kopie'));
    const web = fsaTransport(root);
    expect(await removeOwnDeviceCopies(web, 'dev-a', await readSchemaGate(web, manifest))).toBe(1);
    expect([...root.dirAt('devices').files.keys()].sort()).toEqual(['dev-a.json', 'dev-b (1).json']);
  });
});

describe('R13-SIC2-B3: eine Konfliktversion wird nur mit allen Schwestern gelöst – keine behaltene geht mit (G1)', () => {
  // a line of a newer app (log format v + 1): the reader keeps it in the quarantine, a newer app reads it later
  const newer = (seq: number) => {
    const l = JSON.parse(encodeLogLine(createLogLine(put('n1', at(4)), seq))) as Record<string, unknown>;
    return `${JSON.stringify({ ...l, v: (l.v as number) + 1 })}\n`;
  };
  const base = lines([col(), 1], [put('x1', at(2)), 2]);

  for (const withNewer of [true, false]) {
    it(`eigenes Log mit einer sauberen Version ${withNewer ? 'und einer mit einer Zeile einer neueren App: beide bleiben, die Zeile bleibt' : '(Gegenprobe, allein): vereinigt und gelöst'}`, async () => {
      const world = new IcloudWorld({ conflicts: 'versions' });
      const t = folderTransport(world.device('dev-a'), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after });
      world.put('log/dev-a.jsonl', base);
      const versions = [{ text: base + lines([put('y1', at(3)), 4]), writer: 'dev-a', seq: 901, visibleAt: world.now, modified: world.now }];
      if (withNewer) versions.push({ text: base + newer(3), writer: 'dev-a', seq: 902, visibleAt: world.now, modified: world.now });
      world.folder().conflicts.set('log/dev-a.jsonl', versions);
      const r = await runSync(t, { outbox: [] }, 'dev-a', () => at(5));
      expect(r.data.items.map((i) => i.id).sort()).toEqual(['x1', 'y1']);
      const left = world.folder().conflicts.get('log/dev-a.jsonl') ?? [];
      if (withNewer) {
        expect(left.length).toBe(2);
        expect(left.some((v) => v.text.includes('"n1"'))).toBe(true);
        expect(r.copies.removed).toBe(0);
      } else {
        expect(left).toEqual([]);
        expect(r.copies.removed).toBe(1);
      }
    });
  }

  it('eigener Snapshot: eine Version, die nicht aufgeht, hält ihre saubere Schwester nach dem nächsten eigenen Snapshot fest; Gegenprobe: allein wird sie gelöst', async () => {
    const mem = new MemoryTransport();
    mem.logs.set('dev-a.jsonl', base);
    await runSync(mem, { outbox: [] }, 'dev-a', () => at(3));
    const snap = mem.snapshots.get('dev-a.json')!;
    for (const withBroken of [true, false]) {
      const world = new IcloudWorld({ conflicts: 'versions' });
      const t = folderTransport(world.device('dev-a'), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after });
      world.put('log/dev-a.jsonl', base + lines([put('y1', at(3)), 3]));
      world.put('snapshot/dev-a.json', snap);
      const versions = [{ text: snap, writer: 'dev-a', seq: 901, visibleAt: world.now, modified: world.now }];
      if (withBroken) versions.push({ text: '{"v":99,"kaputt":', writer: 'dev-a', seq: 902, visibleAt: world.now, modified: world.now });
      world.folder().conflicts.set('snapshot/dev-a.json', versions);
      // r13-su2 (L-78): the next own snapshot comes on an occasion – here compaction (a day later, any size)
      const r = await runSync(t, { outbox: [] }, 'dev-a', () => at(6) + DAY, { compactAboveBytes: 1 });
      expect(r.snapshotWritten).toBe(true);
      expect(world.folder().conflicts.get('snapshot/dev-a.json')?.length ?? 0, String(withBroken)).toBe(withBroken ? 2 : 0);
    }
  });
});
