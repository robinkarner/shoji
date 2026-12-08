// The own log in sections and the own snapshot on occasions (r13-su2, P-SU2-1 and P-SU2-2; sync schema stays 6): a small run
// writes about 64 KB at most, also while another device is 7 days offline; compaction removes only what the own snapshot read at
// the start holds; nothing gets lost on any device – also with an own snapshot that does not open, written late or not at all.
// Taken over from the SA0 analysis (V-2): kern „A7 Beleg“, „A3 Kompaktierung“ (Beleg, now with compacted > 0), diagnose-kern
// „A3-Beleg“ and „P-SU2-1“ (confirmation), sync-korrektheit/abschnitte.test.ts (the reading of e8458a0) and regeln.test.ts
// „P-SU2-1“ (late snapshot, unreadable own snapshot) – setups adapted where SU2 changes them (named per case).

import { describe, expect, it, vi } from 'vitest';

import { createCipher } from '../../src/core/sync/aesGcm';
import { OWN_SNAPSHOT_BROKEN_MS, runSync, SECTION_MAX_BYTES, snapshotOccasion, type SyncOptions, type SyncResult } from '../../src/core/sync/engine';
import { folderTransport, SYNC_FOLDER_HANDLE } from '../../src/core/sync/folderStore';
import { packHlc } from '../../src/core/sync/hlc';
import { createLogLine, encodeLogLine } from '../../src/core/sync/logCodec';
import { emptySyncData } from '../../src/core/sync/schema';
import { isLogPart, LOG_EXT, MemoryTransport, sectionName, type SyncTransport } from '../../src/core/sync/transport';
import type { SyncOp } from '../../src/core/sync/types';
import { parseKnowledge } from '../../src/core/sync/knowledge';
import { encodeSyncBase, folderKnowsDevice, parseSyncBase } from '../../src/ui/state/syncStore';
import { IcloudWorld } from '../fakes/icloudFolder';
import { at, column, DAY, Dev, item, MIN, noteOf } from './syncSa0Device';
import { webCryptoPort } from './webCryptoPort';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

const HOUR = 60 * MIN;

/** A folder that counts what each write puts into the store (an append writes the whole file there, as httpTransport does). */
class CountingFolder extends MemoryTransport {
  logBytes = 0;
  snapshotBytes = 0;
  fileBytes = 0;
  readonly order: string[] = [];
  reset() {
    this.logBytes = this.snapshotBytes = this.fileBytes = 0;
    this.order.splice(0);
  }
  override async appendLog(name: string, text: string) {
    await super.appendLog(name, text);
    this.logBytes += bytes(this.logs.get(name) ?? '');
    this.order.push(`append ${name}`);
  }
  override async writeLog(name: string, text: string) {
    await super.writeLog(name, text);
    this.logBytes += bytes(text);
    this.order.push(`write ${name}`);
  }
  override async writeSnapshot(name: string, text: string) {
    await super.writeSnapshot(name, text);
    this.snapshotBytes += bytes(text);
  }
  override async writeFile(path: string, text: string) {
    await super.writeFile(path, text);
    this.fileBytes += bytes(text);
  }
  override async removeLog(name: string) {
    await super.removeLog(name);
    this.order.push(`remove ${name}`);
  }
}

const bytes = (text: string) => new TextEncoder().encode(text).length;
const lineCount = (text: string | undefined) => (text ?? '').split('\n').filter(Boolean).length;
const ownParts = (f: MemoryTransport, id: string) => [...f.logs.keys()].filter((n) => isLogPart(n, id)).sort();
const ownBytes = (f: MemoryTransport, id: string) => ownParts(f, id).reduce((n, name) => n + bytes(f.logs.get(name) ?? ''), 0);
const titled = (k: number, title: string, updatedAt: number) => (d: ReturnType<typeof emptySyncData>) => ({ ...d, items: d.items.map((i) => (i.id === `x${k}` ? { ...i, title, updatedAt } : i)) });
/** The iCloud double's clock moves on to `t` (its timers fire on the way). */
const timeTo = (world: IcloudWorld | undefined, t: number) => {
  if (world && t > world.now) world.advance(t - world.now);
};

describe('P-SU2-2: Log in Abschnitten (Sync-Schema bleibt 6)', () => {
  it('A7 Beleg (SA0): der Kern liest die Zeilen eines Geräts aus mehreren Dateien richtig und zählt eigene Nummern weiter', async () => {
    const folder = new MemoryTransport();
    const op = (dev: string, id: string, wall: number, fields: Record<string, unknown>): SyncOp => ({ hlc: packHlc({ wall, counter: 0, node: dev }), deviceId: dev, entity: 'item', id, kind: 'put', fields: fields as never });
    const col: SyncOp = { hlc: packHlc({ wall: at(1), counter: 0, node: 'dev-b' }), deviceId: 'dev-b', entity: 'column', id: 'c1', kind: 'put', fields: { ...column, id: undefined } as never };
    // dev-b's log in two sections; one line in both (a section written again after a cut)
    folder.logs.set('dev-b.jsonl', encodeLogLine(createLogLine(col, 1)) + encodeLogLine(createLogLine(op('dev-b', 'x1', at(2), { ...item('x1'), id: undefined }), 2)));
    folder.logs.set('dev-b.000002.jsonl', encodeLogLine(createLogLine(op('dev-b', 'x1', at(2), { ...item('x1'), id: undefined }), 2)) + encodeLogLine(createLogLine(op('dev-b', 'x2', at(3), { ...item('x2'), id: undefined }), 3)));
    // own section of dev-a from an earlier run
    folder.logs.set('dev-a.000001.jsonl', encodeLogLine(createLogLine(op('dev-a', 'x3', at(4), { ...item('x3'), id: undefined }), 1)));
    const { id: _id, ...x4 } = item('x4');
    const r = await runSync(folder, { outbox: [op('dev-a', 'x4', at(5), x4)] }, 'dev-a', () => at(10));
    expect(r.data.items.map((i) => i.id).sort()).toEqual(['x1', 'x2', 'x3', 'x4']);
    expect(r.quarantine).toEqual([]);
    expect(folder.logs.get('dev-a.jsonl')).toContain('"seq":2');
  });

  it('der aktuelle Abschnitt <id>.jsonl steht ab dem ersten Lauf, auch leer, und wird nie gelöscht – auch nicht, wenn alles verdichtet ist', async () => {
    const folder = new MemoryTransport();
    await runSync(folder, { outbox: [] }, 'dev-a', () => at(1));
    expect(folder.logs.get('dev-a.jsonl')).toBe('');
    const a = new Dev('dev-a', folder);
    a.edit((d) => ({ ...d, columns: [column], items: [item('x1')] }));
    await a.sync(at(2));
    // a day later the own snapshot (first run's, empty) is renewed for compaction (a); the run after compacts everything
    a.edit(titled(1, 'neu', at(3) + DAY));
    await a.sync(at(3) + DAY, { compactAboveBytes: 1 });
    const r = await a.sync(at(4) + DAY, { compactAboveBytes: 1 });
    expect(r.compacted).toBeGreaterThan(0);
    expect(folder.logs.get('dev-a.jsonl')).toBe('');
    expect(ownParts(folder, 'dev-a')).toEqual(['dev-a.jsonl']);
  });

  it('vor 48 KB wird geschlossen: erst der abgeschlossene Abschnitt <id>.<n>.jsonl, dann der aktuelle gekürzt; jeder kleine Lauf schreibt höchstens 64 KB', async () => {
    const folder = new CountingFolder();
    const a = new Dev('dev-a', folder);
    a.edit((d) => ({ ...d, columns: [column], items: Array.from({ length: 10 }, (_, k) => item(`x${k}`, { sortKey: `a${k}` })) }));
    await a.sync(at(1));
    let rolled = 0;
    for (let k = 0; k < 400; k++) {
      a.edit((d) => ({ ...d, items: d.items.map((i) => (i.id === `x${k % 10}` ? { ...i, title: `Lauf ${k} ${'·'.repeat(40)}`, updatedAt: at(2) + k * MIN } : i)) }));
      folder.reset();
      const r = await a.sync(at(2) + k * MIN);
      expect(folder.logBytes + folder.fileBytes, `run ${k}`).toBeLessThanOrEqual(64 * 1024);
      expect(bytes(folder.logs.get('dev-a.jsonl') ?? ''), `run ${k}`).toBeLessThanOrEqual(SECTION_MAX_BYTES);
      const closedAt = folder.order.findIndex((o) => /^write dev-a\.\d{6}\.jsonl$/.test(o));
      if (closedAt >= 0) {
        rolled++;
        // the closed section first, then the current one cut
        expect(folder.order.indexOf('write dev-a.jsonl')).toBeGreaterThan(closedAt);
      }
      expect(r.quarantine).toEqual([]);
    }
    expect(rolled).toBeGreaterThan(0);
    expect(ownParts(folder, 'dev-a')[0]).toBe(sectionName('dev-a', 1));
    // another device reads every section: the same data, no line in the quarantine
    const b = await runSync(folder, { outbox: [] }, 'dev-b', () => at(2) + 401 * MIN);
    expect(JSON.stringify(b.data)).toBe(JSON.stringify(a.data));
    expect(b.quarantine).toEqual([]);
  });

  it('Stand e8458a0 (abschnitte.test.ts): ein Ordner, in dem das Gerät Abschnitte und noch keinen Snapshot hat, „kennt“ das Gerät', async () => {
    const folder = new MemoryTransport();
    const a = new Dev('dev-a', folder);
    a.edit((d) => ({ ...d, columns: [column], items: Array.from({ length: 150 }, (_, k) => item(`x${k}`, { sortKey: `a${k}`, note: 'n'.repeat(400) })) }));
    const first = await a.sync(at(1));
    expect(first.sections.closed).toBeGreaterThan(0);
    // (P-SU2-1) the first run's snapshot could not be written (a file of another device was not here): only the sections
    folder.snapshots.clear();
    const listed = { logs: await folder.listLogs(), snapshots: await folder.listSnapshots() };
    expect(listed.logs).toContain('dev-a.jsonl');
    // the base of a tab of e8458a0: ownSeq 151 – its folderKnowsDevice (same code) and its engine (reads every part) know the device
    const r = await runSync(folder, { outbox: [] }, 'dev-a', () => at(2), { readOnly: true });
    expect(r.devices.find((d) => d.deviceId === 'dev-a')?.seq).toBe(151);
    expect(folderKnowsDevice(r, 'dev-a', 151, listed)).toBe(true);
    expect(r.data.items).toHaveLength(150);
  });

  it('eine Kopie eines Abschnitts („dev-a.000001 2.jsonl“) wird vereinigt und entfernt, 0 SEQ_CONFLICT', async () => {
    const folder = new MemoryTransport();
    const a = new Dev('dev-a', folder);
    a.edit((d) => ({ ...d, columns: [column], items: Array.from({ length: 150 }, (_, k) => item(`x${k}`, { sortKey: `a${k}`, note: 'n'.repeat(400) })) }));
    await a.sync(at(1));
    const section = sectionName('dev-a', 1);
    folder.logs.set(`dev-a.000001 2${LOG_EXT}`, folder.logs.get(section)!);
    const r = await a.sync(at(2));
    expect(r.copies).toMatchObject({ files: 1, removed: 1 });
    expect(r.quarantine.filter((q) => q.reason === 'SEQ_CONFLICT')).toEqual([]);
    expect(folder.logs.has(`dev-a.000001 2${LOG_EXT}`)).toBe(false);
    expect(r.data.items).toHaveLength(150);
  });

  it('2000 kleine Abgleiche mit Abschnitten bis 48 KB: Zahl und Summe der eigenen Teile bleiben beschränkt, compacted > 0, je Lauf höchstens 64 KB', async () => {
    const folder = new CountingFolder();
    const [a, b] = [new Dev('dev-a', folder), new Dev('dev-b', folder)];
    a.edit((d) => ({ ...d, columns: [column], items: Array.from({ length: 10 }, (_, k) => item(`x${k}`, { sortKey: `a${k}` })) }));
    await a.sync(at(1));
    await b.sync(at(2));
    let compacted = 0;
    let maxRun = 0;
    let maxParts = 0;
    let maxBytes = 0;
    const snapshotRuns: number[] = [];
    for (let k = 0; k < 2000; k++) {
      const now = at(10) + k * 10 * MIN; // a small change every 10 minutes, about two weeks
      for (let c = 0; c <= k % 3; c++) a.edit((d) => ({ ...d, items: d.items.map((i) => (i.id === `x${(k + c) % 10}` ? { ...i, title: `Lauf ${k}/${c} ${'·'.repeat(60)}`, updatedAt: now } : i)) }));
      folder.reset();
      const r = await a.sync(now);
      compacted += r.compacted;
      if (r.snapshotWritten) snapshotRuns.push(k);
      maxRun = Math.max(maxRun, folder.logBytes + folder.fileBytes);
      maxParts = Math.max(maxParts, ownParts(folder, 'dev-a').length);
      maxBytes = Math.max(maxBytes, ownBytes(folder, 'dev-a'));
      // the other device reads every 6 hours, without changes of its own
      if (k % 36 === 35) await b.sync(now + MIN);
    }
    expect(compacted).toBeGreaterThan(0);
    expect(maxRun).toBeLessThanOrEqual(64 * 1024);
    expect(maxParts).toBeLessThanOrEqual(12);
    expect(maxBytes).toBeLessThanOrEqual(600 * 1024);
    // the own snapshot only on occasions: a handful a day, not every run
    expect(snapshotRuns.length).toBeGreaterThan(0);
    expect(snapshotRuns.length).toBeLessThan(2000 / 20);
    const rb = await b.sync(at(10) + 2000 * 10 * MIN);
    expect(JSON.stringify(rb.data)).toBe(JSON.stringify(a.data));
  }, 120_000);
});

describe('P-SU2-1: der eigene Snapshot nur zu Anlässen', () => {
  const base = { leaving: false, firstInTarget: false, sinceLast: HOUR, compactionDue: false, couldCompactTo: 0, lastOwnSeq: 0, ownLines: 0, foreignLines: 0 };

  it('Anlässe (a) bis (d), nie beim Verlassen', () => {
    expect(snapshotOccasion(base)).toBeUndefined();
    expect(snapshotOccasion({ ...base, firstInTarget: true })).toBe('first');
    expect(snapshotOccasion({ ...base, firstInTarget: true, leaving: true })).toBeUndefined();
    // (a) compaction could go further – at most every 6 hours
    expect(snapshotOccasion({ ...base, compactionDue: true, couldCompactTo: 5, lastOwnSeq: 4 })).toBeUndefined();
    expect(snapshotOccasion({ ...base, compactionDue: true, couldCompactTo: 5, lastOwnSeq: 4, sinceLast: 6 * HOUR })).toBe('compaction');
    expect(snapshotOccasion({ ...base, compactionDue: true, couldCompactTo: 4, lastOwnSeq: 4, sinceLast: 6 * HOUR })).toBeUndefined();
    // (b) about 200 own lines – at most every 6 hours
    expect(snapshotOccasion({ ...base, ownLines: 200 })).toBeUndefined();
    expect(snapshotOccasion({ ...base, ownLines: 200, sinceLast: 6 * HOUR })).toBe('own-lines');
    expect(snapshotOccasion({ ...base, ownLines: 199, sinceLast: 6 * HOUR })).toBeUndefined();
    // (c) 500 lines of other devices, or any for 24 hours (without an own snapshot at once)
    expect(snapshotOccasion({ ...base, foreignLines: 500 })).toBe('confirm');
    expect(snapshotOccasion({ ...base, foreignLines: 1, sinceLast: 24 * HOUR - 1 })).toBeUndefined();
    expect(snapshotOccasion({ ...base, foreignLines: 1, sinceLast: 24 * HOUR })).toBe('confirm');
    expect(snapshotOccasion({ ...base, foreignLines: 1, sinceLast: undefined })).toBe('confirm');
    expect(snapshotOccasion({ ...base, foreignLines: 0, sinceLast: 30 * HOUR })).toBeUndefined();
    expect(snapshotOccasion({ ...base, foreignLines: 500, leaving: true })).toBeUndefined();
  });

  it('beim Verlassen (Schonfrist) Zeilen, nie den Snapshot; der nächste Lauf im Vordergrund schreibt ihn', async () => {
    const folder = new MemoryTransport();
    const a = new Dev('dev-a', folder);
    a.edit((d) => ({ ...d, columns: [column], items: [item('x1')] }));
    const leaving = await a.sync(at(1), { leaving: true });
    expect(leaving.appended).toBe(2);
    expect(leaving.snapshotWritten).toBe(false);
    expect(folder.snapshots.size).toBe(0);
    const next = await a.sync(at(2));
    expect(next.snapshotOccasion).toBe('first');
  });

  for (const icloud of [false, true]) {
    it(`A3 Beleg unter der neuen Regel${icloud ? ' über das verzögernde iCloud-Doppel' : ''}: 7, 30 und 100 Tage Funkstille, compacted > 0, Läufe mit und ohne Snapshot, keine Zeile fehlt dem stillen Gerät`, async () => {
      for (const days of [7, 30, 100]) {
        const world = icloud ? new IcloudWorld({ maxDelayMs: 4000, seed: days, now: at(0) }) : undefined;
        const memory = new MemoryTransport();
        const t = (id: string): SyncTransport => (world ? folderTransport(world.device(id), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after }) : memory);
        const [a, b, c] = [new Dev('dev-a', t('dev-a')), new Dev('dev-b', t('dev-b')), new Dev('dev-c', t('dev-c'))];
        const options: SyncOptions = { compactAboveBytes: 1, ...(world ? { waitFor: {} } : {}) };
        /** A run at `now` after everything written before has arrived (the double's delays); it never waits then. */
        const run = async (d: Dev, now: number) => {
          world?.settle();
          timeTo(world, now);
          const r = await d.sync(now, options);
          expect(r.waiting).toBeUndefined();
          return r;
        };
        a.edit((d) => ({ ...d, columns: [column], items: [item('x1'), item('x2', { sortKey: 'a1' })] }));
        await run(a, at(1));
        await run(b, at(1) + 30);
        await run(c, at(2));
        // C goes quiet with an offline change; A changes x1 every day and compacts whenever it may, B (active) adds a note a day –
        // A runs twice a day: on one run a day it confirms B's lines with its snapshot (c), on the other not (mixed)
        c.edit((d) => ({ ...d, items: d.items.map((i) => (i.id === 'x2' ? { ...i, note: 'offline', updatedAt: at(3) } : i)) }));
        let compacted = 0;
        let withSnapshot = 0;
        let without = 0;
        for (let day = 1; day <= days; day++) {
          b.edit((d) => ({ ...d, items: d.items.map((i) => (i.id === 'x1' ? { ...i, note: `B ${day}`, updatedAt: at(3) + day * DAY } : i)) }));
          await run(b, at(3) + day * DAY);
          for (const half of [0, 12 * 60]) {
            a.edit((d) => ({ ...d, items: d.items.map((i) => (i.id === 'x1' ? { ...i, title: `Tag ${day}/${half}`, updatedAt: at(3 + half) + day * DAY } : i)) }));
            const r = await run(a, at(4 + half) + day * DAY);
            compacted += r.compacted;
            if (r.snapshotWritten) withSnapshot++;
            else without++;
          }
        }
        const rc = await run(c, at(5 + 12 * 60) + days * DAY);
        const ra = await run(a, at(6 + 12 * 60) + days * DAY);
        await run(b, at(7 + 12 * 60) + days * DAY);
        expect(compacted, `${days} Tage`).toBeGreaterThan(0);
        expect(withSnapshot, `${days} Tage`).toBeGreaterThan(0);
        expect(without, `${days} Tage`).toBeGreaterThan(0);
        expect(rc.data.items.find((i) => i.id === 'x1')?.title).toBe(`Tag ${days}/720`);
        expect(noteOf(ra.data, 'x2')).toBe('offline');
        const end = JSON.stringify((await run(c, at(8 + 12 * 60) + days * DAY)).data);
        expect(JSON.stringify(ra.data)).toBe(end);
        expect(JSON.stringify((await run(b, at(9 + 12 * 60) + days * DAY)).data)).toBe(end);
      }
    }, 60_000);
  }

  it('ein aktives Gerät mit wenigen eigenen Zeilen bestätigt die Zeilen des anderen binnen 24 h; dessen alte Teile werden aufgeräumt (diagnose P-SU2-1)', async () => {
    const folder = new MemoryTransport();
    const [a, c] = [new Dev('dev-a', folder), new Dev('dev-c', folder)];
    a.edit((d) => ({ ...d, columns: [column], items: Array.from({ length: 10 }, (_, k) => item(`x${k}`, { sortKey: `a${k}` })) }));
    await a.sync(at(1));
    await c.sync(at(2));
    let cSnapshots = 0;
    for (let day = 1; day <= 30; day++) {
      for (let k = 0; k < 10; k++) {
        a.edit((d) => ({ ...d, items: d.items.map((i) => (i.id === `x${k}` ? { ...i, title: `Tag ${day}/${k} ${'·'.repeat(80)}`, updatedAt: at(3) + day * DAY + k } : i)) }));
        await a.sync(at(4) + day * DAY + k * MIN, { compactAboveBytes: 4096 });
      }
      // C stays active (one small change a day) and reads everything
      c.edit((d) => ({ ...d, items: d.items.map((i) => (i.id === 'x0' ? { ...i, note: `C ${day}`, updatedAt: at(30) + day * DAY } : i)) }));
      if ((await c.sync(at(31) + day * DAY)).snapshotOccasion === 'confirm') cSnapshots++;
    }
    expect(cSnapshots).toBeGreaterThanOrEqual(25);
    // A's parts hold about the last day or two (10 lines a day), not 30 days (300 lines)
    const lines = ownParts(folder, 'dev-a').reduce((n, name) => n + lineCount(folder.logs.get(name)), 0);
    expect(lines).toBeLessThanOrEqual(40);
  });

  it('Schreiben des Snapshots scheitert: kein Datensatz geht verloren, der nächste Lauf schreibt ihn', async () => {
    class NoSnapshot extends MemoryTransport {
      fail = true;
      override async writeSnapshot(name: string, text: string) {
        if (this.fail) throw new Error('iCloud Drive antwortet nicht');
        await super.writeSnapshot(name, text);
      }
    }
    const folder = new NoSnapshot();
    const a = new Dev('dev-a', folder);
    a.edit((d) => ({ ...d, columns: [column], items: [item('x1')] }));
    await expect(a.sync(at(1))).rejects.toThrow('antwortet nicht');
    // the lines went first: another device sees them
    expect((await runSync(folder, { outbox: [] }, 'dev-b', () => at(2), { readOnly: true })).data.items.map((i) => i.id)).toEqual(['x1']);
    folder.fail = false;
    const r = await a.sync(at(3));
    expect(r.snapshotOccasion).toBe('first');
    expect(r.data.items.map((i) => i.id)).toEqual(['x1']);
  });

  it('das verdichtete Log kommt vor dem neuen Snapshot an (SA0 regeln „P-SU2-1 Bedingung“): ein beitretendes Gerät sieht jede Zeile', async () => {
    class LateSnapshots extends MemoryTransport {
      hold = false;
      readonly held = new Map<string, string>();
      override async writeSnapshot(name: string, text: string) {
        if (this.hold) this.held.set(name, text);
        else await super.writeSnapshot(name, text);
      }
    }
    const folder = new LateSnapshots();
    const a = new Dev('dev-a', folder);
    a.edit((d) => ({ ...d, columns: [column], items: [item('x1')] }));
    await a.sync(at(1), { compactAboveBytes: 1 });
    folder.hold = true;
    a.edit((d) => ({ ...d, items: [...d.items, item('x2', { sortKey: 'a1' })] }));
    // a day later: compaction may go up to the snapshot read (x1), the new one (x2) does not arrive
    const r = await a.sync(at(2) + DAY, { compactAboveBytes: 1 });
    expect(r.compacted).toBeGreaterThan(0);
    expect(r.snapshotWritten).toBe(true);
    expect(folder.held.size).toBe(1);
    const joiner = await runSync(folder, { outbox: [] }, 'dev-r', () => at(3) + DAY);
    expect(joiner.data.items.map((i) => i.id).sort()).toEqual(['x1', 'x2']);
  });

  /**
   * A as alone: x1 only in its own snapshot (compacted), then the snapshot is broken; another device B is there and reads.
   * R13-SU2-B2: also in an encrypted workspace (`enc` = the cipher of every run, as in the app).
   */
  async function brokenSetup(breakIt: (folder: MemoryTransport) => void, enc: SyncOptions = {}) {
    const folder = new MemoryTransport();
    const [a, b] = [new Dev('dev-a', folder), new Dev('dev-b', folder)];
    a.edit((d) => ({ ...d, columns: [column], items: [item('x1')] }));
    await a.sync(at(1), { compactAboveBytes: 1, ...enc });
    await b.sync(at(2), enc);
    a.edit((d) => ({ ...d, items: [...d.items, item('x2', { sortKey: 'a1' })] }));
    await a.sync(at(3) + DAY, { compactAboveBytes: 1, ...enc }); // B confirmed x1: compacted up to the first snapshot
    expect(lineCount(folder.logs.get('dev-a.jsonl'))).toBe(1); // only x2 left; column and x1 only in snapshots
    breakIt(folder);
    return { folder, a, b };
  }

  /** R13-SU2-B2: a workspace key as the app has one (sealed lines and snapshots). */
  const sealed = (): SyncOptions => ({ cipher: createCipher(webCryptoPort(), '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f', { keyId: '0123456789abcdef', key: new Uint8Array(32).fill(7) }) });

  for (const encrypted of [false, true]) {
    for (const [name, breakIt] of [
      ['abgerissener', (f: MemoryTransport) => void f.snapshots.set('dev-a.json', f.snapshots.get('dev-a.json')!.slice(0, 200))],
      // too big for the device: only partly read (its beginning, then the rest of 200 KB not delivered) – it does not open
      ['zu großer, nur teilweise gelesener', (f: MemoryTransport) => void f.snapshots.set('dev-a.json', `${f.snapshots.get('dev-a.json')!.slice(0, 300)}${'x'.repeat(200_000)}`)],
    ] as const) {
      it(`${name} eigener Snapshot${encrypted ? ' im verschlüsselten Arbeitsbereich (R13-SU2-B2: unlesbar, kein Klartext)' : ''}: vor 24 h kein neuer Snapshot und keine Verdichtung, nichts verschwindet, sichtbar gemeldet; danach enthält der neue Snapshot alles`, async () => {
        const enc = encrypted ? sealed() : {};
        const { folder, a } = await brokenSetup(breakIt, enc);
        if (encrypted) expect(folder.logs.get('dev-a.jsonl')).toContain('"enc":');
        // B forgets its snapshot (it held x1 too): only A's base still knows x1 and the column
        folder.snapshots.delete('dev-b.json');
        const broken = folder.snapshots.get('dev-a.json');
        const r1 = await a.sync(at(4) + DAY, { compactAboveBytes: 1, ...enc });
        expect(r1.quarantine.filter((q) => q.source === 'dev-a.json').map((q) => q.reason)).toEqual(['SNAPSHOT']);
        expect(r1.ownSnapshotBroken).toEqual({ since: at(4) + DAY });
        expect(r1.snapshotWritten).toBe(false);
        expect(r1.compacted).toBe(0);
        expect(folder.snapshots.get('dev-a.json')).toBe(broken);
        // nothing disappears here, and a joining device sees everything (the records only the snapshot held are written again)
        expect(r1.data.items.map((i) => i.id).sort()).toEqual(['x1', 'x2']);
        const joiner = await runSync(folder, { outbox: [] }, 'dev-r', () => at(5) + DAY, { readOnly: true, ...enc });
        expect(joiner.data.items.map((i) => i.id).sort()).toEqual(['x1', 'x2']);
        expect(joiner.data.columns.map((c) => c.id)).toEqual(['c1']);
        // still broken a moment before 24 hours: no snapshot
        const r2 = await a.sync(at(4) + DAY + OWN_SNAPSHOT_BROKEN_MS - 1, { compactAboveBytes: 1, ...enc });
        expect(r2.snapshotWritten).toBe(false);
        expect(r2.ownSnapshotBroken).toEqual({ since: at(4) + DAY });
        // after 24 hours: the new snapshot holds every record
        const r3 = await a.sync(at(4) + DAY + OWN_SNAPSHOT_BROKEN_MS, { compactAboveBytes: 1, ...enc });
        expect(r3.snapshotOccasion).toBe('broken');
        expect(r3.ownSnapshotBroken).toBeUndefined();
        const only = new MemoryTransport();
        only.snapshots.set('dev-a.json', folder.snapshots.get('dev-a.json')!);
        expect((await runSync(only, { outbox: [] }, 'dev-z', () => at(9) + 2 * DAY, { readOnly: true, ...enc })).data.items.map((i) => i.id).sort()).toEqual(['x1', 'x2']);
      });
    }
  }

  for (const encrypted of [false, true]) {
    it(`R13-SU2-B7: column renamed after the compaction (only a field change in the log), then the own snapshot breaks${encrypted ? ' (encrypted)' : ''}: the column and both items reach every device under the new name, nothing invalid; after 24 h the new snapshot holds them`, async () => {
      const enc = encrypted ? sealed() : {};
      const { folder, a } = await brokenSetup(() => undefined, enc);
      a.edit((d) => ({ ...d, columns: d.columns.map((c) => ({ ...c, name: 'Umbenannt' })) }));
      await a.sync(at(3) + DAY + 60_000, { compactAboveBytes: 1, ...enc });
      folder.snapshots.set('dev-a.json', folder.snapshots.get('dev-a.json')!.slice(0, 200));
      folder.snapshots.delete('dev-b.json');
      const r1 = await a.sync(at(4) + DAY, { compactAboveBytes: 1, ...enc });
      expect(r1.ownSnapshotBroken).toEqual({ since: at(4) + DAY });
      const seen = (r: SyncResult) => ({ columns: r.data.columns.map((c) => `${c.id}:${c.name}`), items: r.data.items.map((i) => i.id).sort(), invalid: r.invalid.length });
      const all = { columns: ['c1:Umbenannt'], items: ['x1', 'x2'], invalid: 0 };
      expect(seen(r1)).toEqual(all);
      expect(seen(await runSync(folder, { outbox: [] }, 'dev-r', () => at(5) + DAY, { readOnly: true, ...enc }))).toEqual(all);
      // after 24 hours: the snapshot written again holds them (a device reading it alone)
      const r3 = await a.sync(at(4) + DAY + OWN_SNAPSHOT_BROKEN_MS, { compactAboveBytes: 1, ...enc });
      expect(r3.snapshotOccasion).toBe('broken');
      const only = new MemoryTransport();
      only.snapshots.set('dev-a.json', folder.snapshots.get('dev-a.json')!);
      expect(seen(await runSync(only, { outbox: [] }, 'dev-z', () => at(9) + 2 * DAY, { readOnly: true, ...enc }))).toEqual(all);
    });
  }

  it('R13-SU2-B2: a complete plaintext own snapshot in the encrypted workspace stays a plaintext folder (nothing written)', async () => {
    const folder = new MemoryTransport();
    const a = new Dev('dev-a', folder);
    a.edit((d) => ({ ...d, columns: [column], items: [item('x1')] }));
    await a.sync(at(1));
    expect(folder.snapshots.get('dev-a.json')).toContain('"deviceId":"dev-a"');
    // only the snapshot speaks: without its plaintext log lines
    for (const name of ownParts(folder, 'dev-a')) folder.logs.delete(name);
    const before = JSON.stringify([...folder.logs, ...folder.snapshots]);
    await expect(a.sync(at(2), sealed())).rejects.toMatchObject({ code: 'plaintext-folder' });
    expect(JSON.stringify([...folder.logs, ...folder.snapshots])).toBe(before);
  });

  it('V-1: die Zeit des unlesbaren Snapshots übersteht einen Neustart in der Sync-Basis (optionales Feld); ein Leser ohne das Feld übergeht es', () => {
    const knowledge = parseKnowledge({ known: { 'dev-b': 3 }, brokenSince: at(4) });
    expect(knowledge).toEqual({ known: { 'dev-b': 3 }, brokenSince: at(4) });
    const raw = encodeSyncBase({ ownSeq: 2, data: emptySyncData(), knowledge: knowledge! });
    expect(parseSyncBase(raw)?.knowledge?.brokenSince).toBe(at(4));
    // the readers before: e8458a0 knows no `knowledge` at all (r13-sr2 test), the parser of SR2 keeps only its own fields
    expect(parseKnowledge({ known: { 'dev-b': 3 }, brokenSince: 'kaputt' })).toEqual({ known: { 'dev-b': 3 } });
  });

  it('abgerissener eigener Snapshot: auf Wahl der Person (rewriteSnapshot) sofort neu geschrieben', async () => {
    const { folder, a } = await brokenSetup((f) => void f.snapshots.set('dev-a.json', f.snapshots.get('dev-a.json')!.slice(0, 200)));
    const r = await a.sync(at(4) + DAY, { rewriteSnapshot: true });
    expect(r.snapshotOccasion).toBe('broken');
    const only = new MemoryTransport();
    only.snapshots.set('dev-a.json', folder.snapshots.get('dev-a.json')!);
    expect((await runSync(only, { outbox: [] }, 'dev-z', () => at(5) + DAY, { readOnly: true })).data.items.map((i) => i.id).sort()).toEqual(['x1', 'x2']);
  });

  it('iCloud: verdichtet nur, wenn der eigene Snapshot als hochgeladen gemeldet ist; bei „Upload-Stand unbekannt“ reicht die erste Bedingung', async () => {
    for (const [uploadValues, uploadMs, expected] of [
      [true, 10 * DAY, false],
      [true, 0, true],
      [false, 10 * DAY, true],
    ] as const) {
      const world = new IcloudWorld({ uploadValues, uploadMs, now: at(0) });
      const a = new Dev('dev-a', folderTransport(world.device('dev-a'), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after }));
      a.edit((d) => ({ ...d, columns: [column], items: [item('x1')] }));
      await a.sync(at(1), { compactAboveBytes: 1, waitFor: {} });
      a.edit((d) => ({ ...d, items: [...d.items, item('x2', { sortKey: 'a1' })] }));
      timeTo(world, at(2) + DAY);
      const r: SyncResult = await a.sync(at(2) + DAY, { compactAboveBytes: 1, waitFor: {} });
      expect(r.compacted > 0, `uploadValues ${uploadValues}, uploadMs ${uploadMs}`).toBe(expected);
    }
  });
});
