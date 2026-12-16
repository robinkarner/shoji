import { describe, expect, it } from 'vitest';

import { dragRangeBoundary, moveRange } from '../../src/core/domain/timeRangeEdit';
import type { Item } from '../../src/core/domain/types';
import type { CipherPort } from '../../src/core/sync/cipher';
import { decodeLine } from '../../src/core/sync/cipher';
import { runSync, type SyncResult } from '../../src/core/sync/engine';
import { compareHlc, packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { createLogLine, encodeLogLine, splitLog } from '../../src/core/sync/logCodec';
import { diffSyncData } from '../../src/core/sync/materialize';
import { deleteOps, patchesToOps, putOps, settingsToOps, stateToOps } from '../../src/core/sync/ops';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import { sha256Hex } from '../../src/core/sync/sha256';
import { MemoryTransport } from '../../src/core/sync/transport';
import type { SyncOp } from '../../src/core/sync/types';

const T = Date.UTC(2026, 9, 9, 12, 0, 0);
const A = 'dev-a';
const B = 'dev-b';
const C = 'dev-c';

const item = (over: Partial<Item> = {}): Item => ({ id: 'i1', title: 'Laufen', columnId: 'c1', week: '2026-W41', sortKey: 'a0', createdAt: T, updatedAt: T, ...over });

function seedData(): SyncData {
  return {
    ...emptySyncData(),
    columns: [
      { id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: T, updatedAt: T },
      { id: 'c2', name: 'Medizin', colorKey: 'red', order: 1, createdAt: T, updatedAt: T },
    ],
    timeRanges: [{ id: 't1', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 }],
    items: [item(), item({ id: 'i2', title: 'Zahnarzt', columnId: 'c2', date: '2026-10-08', start: '14:00', end: '15:00' }), item({ id: 'i3', sortKey: 'a1', date: '2026-10-09', timeRangeId: 't1' })],
    settings: { snapMinutes: 15 },
  };
}

/** Ein Gerät mit eigener Uhr und Outbox — so, wie der Store es später führt. */
class Device {
  hlc: string | undefined;
  outbox: SyncOp[] = [];
  last?: SyncResult;
  constructor(
    readonly id: string,
    readonly folder: MemoryTransport,
    public now = T,
    readonly cipher?: CipherPort,
  ) {}

  /** HLC für eine Nutzeraktion (tickHlc auf der gespeicherten Uhr). */
  tick(): string {
    const cur = unpackHlc(this.hlc) ?? zeroHlc(this.id);
    this.hlc = packHlc(tickHlc(cur, this.now));
    return this.hlc;
  }

  async sync(options: Parameters<typeof runSync>[4] = {}): Promise<SyncResult> {
    const r = await runSync(this.folder, { hlc: this.hlc, outbox: this.outbox }, this.id, () => this.now, { cipher: this.cipher, ...options });
    this.outbox = this.outbox.slice(r.consumed);
    // während des Laufs getickt (neue Outbox-Ops)? dann bleibt die größere Uhr
    this.hlc = this.hlc !== undefined && compareHlc(this.hlc, r.hlc) > 0 ? this.hlc : r.hlc;
    this.last = r;
    return r;
  }

  editTitle(itemId: string, title: string, current: SyncData): void {
    const at = this.now;
    const before = current.items.find((i) => i.id === itemId)!;
    const after = { ...before, title, updatedAt: at };
    this.outbox.push(...patchesToOps([{ itemId, before: { title: before.title }, after: { title } }], this.tick(), this.id, { [itemId]: after }));
  }
}

describe('runSync: zwei Geräte über einen Ordner', () => {
  it('Gerät A lädt seinen Stand hoch, Gerät B übernimmt ihn identisch', async () => {
    const folder = new MemoryTransport();
    const a = new Device(A, folder);
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    const ra = await a.sync();
    expect(ra.appended).toBe(7); // 2 Spalten, 1 Zeitbereich, 3 Elemente, 1 Einstellungs-Op
    expect(ra.consumed).toBe(7);
    expect(a.outbox).toEqual([]);
    expect(ra.data).toEqual(seedData());
    expect(ra.quarantine).toEqual([]);
    expect(ra.invalid).toEqual([]);
    expect(ra.snapshotWritten).toBe(true);
    expect([...folder.logs.keys()]).toEqual(['dev-a.jsonl']);
    expect([...folder.snapshots.keys()]).toEqual(['dev-a.json']);

    const b = new Device(B, folder, T + 1000);
    const rb = await b.sync();
    expect(rb.data).toEqual(seedData());
    expect(rb.appended).toBe(0);
    expect(compareHlc(rb.hlc, ra.hlc)).toBe(1); // B's Uhr liegt hinter allem Gesehenen
    expect(unpackHlc(rb.hlc)?.node).toBe(B);
  });

  it('gleichzeitige Änderungen offline: beide Geräte landen beim selben Stand (jüngste Änderung gewinnt)', async () => {
    const folder = new MemoryTransport();
    const a = new Device(A, folder);
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    await a.sync();
    const b = new Device(B, folder, T + 10);
    const base = (await b.sync()).data;

    a.now = T + 20;
    a.editTitle('i1', 'A-Titel', base);
    b.now = T + 30;
    b.editTitle('i1', 'B-Titel', base);
    b.editTitle('i2', 'nur B', base);

    await a.sync();
    await b.sync();
    const ra = await a.sync();
    const rb = await b.sync();
    expect(ra.data).toEqual(rb.data);
    expect(ra.data.items.find((i) => i.id === 'i1')?.title).toBe('B-Titel');
    expect(ra.data.items.find((i) => i.id === 'i2')?.title).toBe('nur B');
    expect(ra.devices.map((d) => [d.deviceId, d.seq, d.gaps])).toEqual([
      [A, 8, []],
      [B, 2, []],
    ]);
  });

  it('eine verspätet abgeglichene ältere Änderung verliert gegen eine jüngere (HLC zum Aktionszeitpunkt)', async () => {
    const folder = new MemoryTransport();
    const a = new Device(A, folder);
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    await a.sync();
    const b = new Device(B, folder, T + 5);
    const base = (await b.sync()).data;
    b.now = T + 50;
    b.editTitle('i1', 'alt, aber spät abgeglichen', base); // Aktion um T+50
    a.now = T + 100;
    a.editTitle('i1', 'jünger', base); // Aktion um T+100
    await a.sync();
    b.now = T + 500;
    const rb = await b.sync(); // B gleicht erst jetzt ab
    expect(rb.data.items.find((i) => i.id === 'i1')?.title).toBe('jünger');
  });
});

describe('runSync: Ausfallsicherheit', () => {
  it('Konfliktkopie des Anbieters ist nur ein weiteres Log — keine Quarantäne, kein Doppel', async () => {
    const folder = new MemoryTransport();
    const a = new Device(A, folder);
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    await a.sync();
    folder.logs.set('dev-a (Konfliktkopie).jsonl', folder.logs.get('dev-a.jsonl')!);
    const r = await new Device(B, folder, T + 5).sync();
    expect(r.quarantine).toEqual([]);
    expect(r.data).toEqual(seedData());
  });

  it('abgerissene letzte Zeile im eigenen Log: ignoriert, gemeldet, Log repariert, neue Zeilen danach lesbar', async () => {
    const folder = new MemoryTransport();
    const a = new Device(A, folder);
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    await a.sync();
    folder.logs.set('dev-a.jsonl', `${folder.logs.get('dev-a.jsonl')}{"deviceId":"dev-a","enti`);
    a.now = T + 10;
    a.editTitle('i1', 'nach dem Abbruch', seedData());
    const r = await a.sync();
    expect(r.repaired).toBe(true);
    expect(r.torn).toMatchObject([{ source: 'dev-a.jsonl', line: 8 }]);
    expect(r.quarantine).toEqual([]);
    const text = folder.logs.get('dev-a.jsonl')!;
    expect(splitLog(text).torn).toBeUndefined();
    expect(text.split('\n').filter(Boolean)).toHaveLength(8);
    expect(r.data.items.find((i) => i.id === 'i1')?.title).toBe('nach dem Abbruch');
  });

  it('abgerissene Zeile in einem fremden Log wird gemeldet, aber nicht angefasst', async () => {
    const folder = new MemoryTransport();
    const a = new Device(A, folder);
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    await a.sync();
    const broken = `${folder.logs.get('dev-a.jsonl')}{"v":1`;
    folder.logs.set('dev-a.jsonl', broken);
    const r = await new Device(B, folder, T + 5).sync();
    expect(r.torn).toHaveLength(1);
    expect(r.repaired).toBe(false);
    expect(folder.logs.get('dev-a.jsonl')).toBe(broken);
    expect(r.data).toEqual(seedData());
  });

  it('ungültige Zeilen landen mit Quelle und Zeile in der Quarantäne, der Rest wird angewandt', async () => {
    const folder = new MemoryTransport();
    const a = new Device(A, folder);
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    await a.sync();
    folder.logs.set('dev-x.jsonl', 'kein json\n{"v":1,"seq":1}\n');
    const r = await new Device(B, folder, T + 5).sync();
    expect(r.quarantine.map((q) => [q.source, q.line, q.reason])).toEqual([
      ['dev-x.jsonl', 1, 'JSON'],
      ['dev-x.jsonl', 2, 'SHAPE'],
    ]);
    expect(r.data).toEqual(seedData());
  });

  it('nicht darstellbare Werte (1e999) in fremdem Log und Snapshot: Quarantäne, der Rest wird angewandt — kein Abbruch', async () => {
    const folder = new MemoryTransport();
    const a = new Device(A, folder);
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    await a.sync();
    const x = 'dev-x';
    const good = createLogLine(settingsToOps({ hideDone: true }, packHlc({ wall: T, counter: 0, node: x }), x)[0], 1);
    const bad = encodeLogLine(createLogLine(settingsToOps({ snapMinutes: 30 }, packHlc({ wall: T, counter: 1, node: x }), x)[0], 2))
      .replace('"snapMinutes":30', '"snapMinutes":1e999')
      .replace(/"sha256":"[0-9a-f]{64}"/, `"sha256":"${'0'.repeat(64)}"`);
    folder.logs.set('dev-x.jsonl', `${bad}${encodeLogLine(good)}`);
    folder.snapshots.set('dev-x.json', folder.snapshots.get('dev-a.json')!.replace('"snapMinutes":[15,', '"snapMinutes":[1e999,'));
    expect(folder.snapshots.get('dev-x.json')).toContain('1e999');

    const r = await new Device(B, folder, T + 5).sync();
    expect(r.quarantine.map((q) => [q.source, q.line, q.reason])).toEqual([
      ['dev-x.json', 0, 'SNAPSHOT'],
      ['dev-x.jsonl', 1, 'SHAPE'],
    ]);
    expect(r.data.settings).toEqual({ hideDone: true, snapMinutes: 15 });
    expect(r.data.items).toEqual(seedData().items);
    // wiederholt: weiterhin lesbar, keine Ausnahme auf irgendeinem Gerät
    expect((await a.sync()).data.settings).toEqual({ hideDone: true, snapMinutes: 15 });
  });

  it('Ops, die während des Laufs in die Outbox kommen, bleiben für den nächsten Lauf stehen', async () => {
    class Slow extends MemoryTransport {
      during?: () => void;
      override async writeSnapshot(name: string, text: string): Promise<void> {
        this.during?.();
        this.during = undefined;
        return super.writeSnapshot(name, text);
      }
    }
    const folder = new Slow();
    const a = new Device(A, folder);
    a.outbox.push(...settingsToOps({ snapMinutes: 30 }, a.tick(), A));
    folder.during = () => a.outbox.push(...settingsToOps({ hideDone: true }, a.tick(), A)); // Nutzeraktion mitten im Abgleich
    const r = await a.sync();
    expect(r.appended).toBe(1);
    expect(r.consumed).toBe(1);
    expect(a.outbox).toHaveLength(1);
    expect(a.outbox[0].fields).toEqual({ hideDone: true });
    const r2 = await a.sync();
    expect(r2.appended).toBe(1);
    expect(a.outbox).toEqual([]);
    expect(r2.data.settings).toEqual({ hideDone: true, snapMinutes: 30 });
    expect(r2.devices).toMatchObject([{ deviceId: A, seq: 2, gaps: [] }]);
  });

  it('ungültige eigene Ops werden abgewiesen (nicht angehängt), aber als erledigt gezählt', async () => {
    const folder = new MemoryTransport();
    const a = new Device(A, folder);
    const hlc = a.tick();
    a.outbox.push(...settingsToOps({ snapMinutes: 30 }, hlc, A), { hlc, deviceId: A, entity: 'settings', id: 'settings', kind: 'patch', fields: { theme: 'deep' } });
    const r = await a.sync();
    expect(r.consumed).toBe(2);
    expect(r.appended).toBe(1);
    expect(r.rejected).toMatchObject([{ source: 'outbox', line: 2, reason: 'LOCAL_FIELD' }]);
    expect(r.data.settings).toEqual({ snapMinutes: 30 });
  });

  it('Sequenznummern laufen über Läufe weiter; ein zweiter Lauf ohne Neues schreibt keinen Snapshot', async () => {
    const folder = new MemoryTransport();
    const a = new Device(A, folder);
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    await a.sync();
    a.now = T + 1;
    a.editTitle('i1', 'x', seedData());
    const r2 = await a.sync();
    expect(r2.devices).toMatchObject([{ deviceId: A, seq: 8, gaps: [] }]);
    const r3 = await a.sync();
    expect(r3.snapshotWritten).toBe(false);
    expect(r3.data).toEqual(r2.data);
  });

  it('fällt der Ordner aus, wirft runSync — die Outbox bleibt stehen', async () => {
    class Broken extends MemoryTransport {
      override async appendLog(): Promise<void> {
        throw new Error('offline');
      }
    }
    const a = new Device(A, new Broken());
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    await expect(a.sync()).rejects.toThrow('offline');
    expect(a.outbox).toHaveLength(7);
  });

  it('Zeitstempel eines Geräts mit falscher Uhr (Zukunft) wartet in der Quarantäne', async () => {
    const folder = new MemoryTransport();
    const z = new Device(C, folder, T + 5 * 60 * 60 * 1000); // Uhr 5 h vor
    z.outbox.push(...settingsToOps({ snapMinutes: 5 }, z.tick(), C));
    await z.sync();
    const b = new Device(B, folder, T);
    const r = await b.sync();
    expect(r.quarantine.map((q) => q.reason)).toContain('FUTURE');
    expect(r.data.settings).toEqual({});
    b.now = T + 5 * 60 * 60 * 1000;
    expect((await b.sync()).data.settings).toEqual({ snapMinutes: 5 });
  });
});

describe('runSync: nach dem Merge ungültig — lokal wird nichts entfernt, was kein Gerät gelöscht hat', () => {
  /** Zwei Geräte mit gemeinsamem Stand; B's lokaler Bestand wird wie im Store mitgeführt. */
  async function twoDevices() {
    const folder = new MemoryTransport();
    const a = new Device(A, folder);
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    await a.sync();
    const b = new Device(B, folder, T + 5);
    const base = (await b.sync()).data;
    return { folder, a, b, base };
  }

  it('Zeitbereich gelöscht (A), gleichzeitig ein Element hineingelegt (B): Element bleibt als Tagesaufgabe', async () => {
    const { a, b, base } = await twoDevices();
    // A löscht t1 wie der Store: i3 fällt auf Stufe 1, dann der Grabstein
    a.now = T + 10;
    const i3After = { ...base.items.find((i) => i.id === 'i3')!, updatedAt: T + 10 };
    delete i3After.timeRangeId;
    const hA = a.tick();
    a.outbox.push(...patchesToOps([{ itemId: 'i3', before: { timeRangeId: 't1' }, after: { timeRangeId: undefined } }], hA, A, { i3: i3After }), ...deleteOps('timeRange', ['t1'], hA, A));
    // B legt i1 in t1 (später, aber ohne A's Löschung gesehen zu haben)
    b.now = T + 20;
    const i1After = { ...base.items.find((i) => i.id === 'i1')!, date: '2026-10-09', timeRangeId: 't1', updatedAt: T + 20 };
    b.outbox.push(...patchesToOps([{ itemId: 'i1', before: { date: undefined, timeRangeId: undefined }, after: { date: '2026-10-09', timeRangeId: 't1' } }], b.tick(), B, { i1: i1After }));
    const bLocal: SyncData = { ...base, items: base.items.map((i) => (i.id === 'i1' ? i1After : i)) };

    await a.sync();
    const rb = await b.sync();
    expect(rb.invalid).toEqual([]);
    const i1 = rb.data.items.find((i) => i.id === 'i1')!;
    expect(i1.date).toBe('2026-10-09');
    expect(i1.timeRangeId).toBeUndefined();
    const diff = diffSyncData(bLocal, rb.data, rb.invalid);
    expect(diff.items.remove).toEqual([]);
    expect(diff.timeRanges.remove).toEqual(['t1']);
    expect(diff.items.put.map((i) => i.id).sort()).toEqual(['i1', 'i3']);
    expect((await a.sync()).data).toEqual(rb.data); // beide Geräte gleich
  });

  // r13-g17 (G17-E5) changed this case on purpose: before, the later created „Spätabend“ was left out of the merged state (B kept
  // it locally, A never saw it); now the range with the younger span stays as written and the older one is fitted around it.
  it('gleichzeitig überlappende Zeitbereiche: der jüngere bleibt, der ältere wird angepasst – beide Geräte gleich, nichts ungültig', async () => {
    const { a, b, base } = await twoDevices();
    a.now = T + 10;
    const ta = { id: 'ta', name: 'Abend', from: '18:00', to: '20:00', order: 1 };
    a.outbox.push(...putOps('timeRange', [ta], a.tick(), A));
    const aLocal: SyncData = { ...base, timeRanges: [...base.timeRanges, ta] };
    b.now = T + 20;
    const tb = { id: 'tb', name: 'Spätabend', from: '19:00', to: '21:00', order: 1 };
    const ib = item({ id: 'ib', sortKey: 'a5', date: '2026-10-09', timeRangeId: 'tb', createdAt: T + 20, updatedAt: T + 20 });
    const hB = b.tick();
    b.outbox.push(...putOps('timeRange', [tb], hB, B), ...putOps('item', [ib], hB, B));
    const bLocal: SyncData = { ...base, timeRanges: [...base.timeRanges, tb], items: [...base.items, ib] };

    await a.sync();
    const rb = await b.sync();
    expect(rb.invalid).toEqual([]);
    const spans = (d: SyncData) => d.timeRanges.map((t) => `${t.id} ${t.from}–${t.to}`).sort();
    expect(spans(rb.data)).toEqual(['t1 08:00–12:00', 'ta 18:00–19:00', 'tb 19:00–21:00']);
    expect(rb.data.items.find((i) => i.id === 'ib')?.timeRangeId).toBe('tb');
    const onB = diffSyncData(bLocal, rb.data, rb.invalid);
    expect(onB.timeRanges.remove).toEqual([]);
    expect(onB.items.remove).toEqual([]);
    expect(onB.timeRanges.put.map((t) => `${t.id} ${t.from}–${t.to}`)).toEqual(['ta 18:00–19:00']);
    const ra = await a.sync();
    expect(ra.invalid).toEqual([]);
    expect(ra.data).toEqual(rb.data);
    const onA = diffSyncData(aLocal, ra.data, ra.invalid);
    expect(onA.timeRanges.put.map((t) => `${t.id} ${t.from}–${t.to}`).sort()).toEqual(['ta 18:00–19:00', 'tb 19:00–21:00']);
    expect(onA.items.put.map((i) => i.id)).toEqual(['ib']);
  });

  // r13-kd1 (Durchsicht CAL-26, KV-06/KV-07): pushing on A against moving on B at the same time. Until r13-g17 from and to won one
  // by one and materialize left the later created range with its item out of the merged state – the devices drifted apart
  // (R13-KD1-B2). r13-g17 (G17-E5, the fix of KD-5) changed this case on purpose: from/to are coupled, the range with the younger
  // span stays as written („Nachmittag“ of B), the older one is fitted like „Übernehmen und anpassen“ („Vormittag“ ends where
  // „Nachmittag“ begins). Nothing is invalid, nothing removed, A and B show the same.
  it('CAL-26: A pushes the start of „Nachmittag“, B moves „Nachmittag“ – both keep „Nachmittag“ with its item, „Vormittag“ is fitted, A and B show the same', async () => {
    const { a, b } = await twoDevices();
    // both know „Nachmittag“ 13:00–17:00 (created after „Vormittag“) with an item in it
    a.now = T + 6;
    const tn = { id: 't2', name: 'Nachmittag', from: '13:00', to: '17:00', order: 1 };
    const inN = item({ id: 'iN', sortKey: 'a6', date: '2026-10-09', timeRangeId: 't2', createdAt: T + 6, updatedAt: T + 6 });
    const h0 = a.tick();
    a.outbox.push(...putOps('timeRange', [tn], h0, A), ...putOps('item', [inN], h0, A));
    await a.sync();
    b.now = T + 7;
    const base = (await b.sync()).data;
    expect(base.timeRanges.map((t) => `${t.id} ${t.from}–${t.to}`)).toEqual(['t1 08:00–12:00', 't2 13:00–17:00']);

    // A: the end of „Vormittag“ down to 13:30, pushing the start of „Nachmittag“ along (one drag, two ranges)
    a.now = T + 10;
    const pushed = dragRangeBoundary(base.timeRanges, 't1:to', 90, 15);
    expect(pushed.map((t) => `${t.id} ${t.from}–${t.to}`)).toEqual(['t1 08:00–13:30', 't2 13:30–17:00']);
    a.outbox.push(...putOps('timeRange', pushed, a.tick(), A));
    // B, later and without A's change: „Nachmittag“ half an hour earlier (no push, „Vormittag“ ends 12:00)
    b.now = T + 20;
    const moved = moveRange(base.timeRanges, 't2', -30, 15);
    expect(moved.map((t) => `${t.id} ${t.from}–${t.to}`)).toEqual(['t1 08:00–12:00', 't2 12:30–16:30']);
    b.outbox.push(...putOps('timeRange', [moved.find((t) => t.id === 't2')!], b.tick(), B));
    const bLocal: SyncData = { ...base, timeRanges: moved };

    await a.sync();
    const rb = await b.sync();
    // the merge: t2 runs 12:30–16:30 (B's span is the younger one, both fields), t1 08:00–13:30 (A) overlaps it and is fitted:
    // it ends where t2 begins – „Nachmittag“ and its item stay
    expect(rb.invalid).toEqual([]);
    expect(rb.data.timeRanges.map((t) => `${t.id} ${t.from}–${t.to}`)).toEqual(['t1 08:00–12:30', 't2 12:30–16:30']);
    expect(rb.data.items.find((i) => i.id === 'iN')?.timeRangeId).toBe('t2');
    const onB = diffSyncData(bLocal, rb.data, rb.invalid);
    expect(onB.timeRanges.remove).toEqual([]);
    expect(onB.items.remove).toEqual([]);
    expect(onB.timeRanges.put.map((t) => `${t.id} ${t.from}–${t.to}`)).toEqual(['t1 08:00–12:30']);
    // A computes the same from the same merged registers: its push is cut back, „Nachmittag“ moves to B's span
    const aLocal: SyncData = { ...base, timeRanges: pushed };
    const ra = await a.sync();
    expect(ra.invalid).toEqual([]);
    expect(ra.data).toEqual(rb.data);
    const onA = diffSyncData(aLocal, ra.data, ra.invalid);
    expect(onA.timeRanges.remove).toEqual([]);
    expect(onA.items.remove).toEqual([]);
    // both devices show the same: „Vormittag“ 08:00–12:30, „Nachmittag“ 12:30–16:30 with its item
    const shown = (local: SyncData, d: ReturnType<typeof diffSyncData>) => {
      const put = new Map(d.timeRanges.put.map((t) => [t.id, t]));
      return local.timeRanges.map((t) => put.get(t.id) ?? t).map((t) => `${t.id} ${t.from}–${t.to}`);
    };
    expect(shown(aLocal, onA)).toEqual(['t1 08:00–12:30', 't2 12:30–16:30']);
    expect(shown(bLocal, onB)).toEqual(shown(aLocal, onA));
  });
});

describe('runSync: Verdichtung', () => {
  it('kürzt das eigene Log, sobald alle aktiven Geräte es bestätigt haben; ein neues Gerät liest Snapshot + Rest', async () => {
    const folder = new MemoryTransport();
    const a = new Device(A, folder);
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    await a.sync(); // Standardschwelle: noch nichts zu verdichten
    const b = new Device(B, folder, T + 5);
    await b.sync(); // B's Snapshot bestätigt A bis seq 7
    a.now = T + 10;
    a.editTitle('i1', 'nach Verdichtung', seedData());
    const r = await a.sync({ compactAboveBytes: 100 });
    expect(r.compacted).toBe(7); // seq 8 hat B noch nicht bestätigt
    expect(folder.logs.get('dev-a.jsonl')!.split('\n').filter(Boolean)).toHaveLength(1);

    const fresh = await new Device(C, folder, T + 20).sync();
    expect(fresh.data.items.find((i) => i.id === 'i1')?.title).toBe('nach Verdichtung');
    expect(fresh.data.columns).toEqual(seedData().columns);
    expect(fresh.quarantine).toEqual([]);
    expect(fresh.devices.find((d) => d.deviceId === A)?.gaps).toEqual([]); // entfernte Zeilen deckt der Snapshot
  });

  it('ein aktives Gerät ohne Snapshot blockiert — höchstens 90 Tage lang', async () => {
    const folder = new MemoryTransport();
    const b = new Device(B, folder, T);
    b.outbox.push(...settingsToOps({ hideDone: true }, b.tick(), B));
    await b.sync();
    folder.snapshots.delete('dev-b.json'); // B hat ein Log, aber (noch) keinen Snapshot mit A
    const a = new Device(A, folder, T + 5);
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    const r = await a.sync({ compactAboveBytes: 10 });
    expect(r.compacted).toBe(0);
    a.now = T + 91 * 24 * 60 * 60 * 1000;
    const later = await a.sync({ compactAboveBytes: 10 });
    expect(later.compacted).toBe(7);
    expect(later.data.settings).toEqual({ hideDone: true, snapMinutes: 15 });
  });
});

/**
 * Test-Chiffre: umkehrbar, mit Schlüssel und AAD als Prüfmarke — die echte AES-GCM-Umsetzung (aesGcm.ts) prüfen
 * syncCrypto.test.ts und syncWorkspace.test.ts. Umschlag v2: Arbeitsbereich und Schlüssel-Id gehören zur Chiffre.
 */
function fakeCipher(key: string, workspaceId = '11111111-1111-4111-8111-111111111111', keyId = '0000000000000001'): CipherPort {
  const tag = (aad: string) => sha256Hex(`${key}|${aad}`).slice(0, 16);
  return {
    workspaceId,
    keyId,
    seal: async (plain, aad) => `${tag(aad)}.${[...encodeURIComponent(plain)].reverse().join('')}`,
    open: async (sealed, aad) => {
      const [t, body] = sealed.split('.', 2);
      if (t !== tag(aad)) throw new Error('Authentifizierung fehlgeschlagen');
      return decodeURIComponent([...body].reverse().join(''));
    },
  };
}

describe('runSync: Verschlüsselung über den CipherPort', () => {
  it('Logs und Snapshot ohne Klartext; gleicher Schlüssel liest, fehlender/falscher Schlüssel → Quarantäne', async () => {
    const folder = new MemoryTransport();
    const a = new Device(A, folder, T, fakeCipher('k1'));
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    expect((await a.sync()).data).toEqual(seedData());
    expect(folder.logs.get('dev-a.jsonl')).not.toContain('Laufen');
    expect(folder.snapshots.get('dev-a.json')).not.toContain('Laufen');

    expect((await new Device(B, folder, T + 1, fakeCipher('k1')).sync()).data).toEqual(seedData());

    // ohne oder mit falschem Schlüssel: Fehler, und der Ordner bleibt unberührt (kein Klartext-Snapshot, kein fremdes Log)
    const before = [...folder.logs.keys(), ...folder.snapshots.keys()].sort();
    const plain = new Device(C, folder, T + 1);
    plain.outbox.push(...settingsToOps({ snapMinutes: 5 }, plain.tick(), C));
    await expect(plain.sync()).rejects.toMatchObject({ name: 'SyncKeyError', code: 'missing-key' });
    expect(plain.outbox).toHaveLength(1);
    await expect(new Device('dev-d', folder, T + 1, fakeCipher('anders')).sync()).rejects.toMatchObject({ code: 'wrong-key' });
    expect([...folder.logs.keys(), ...folder.snapshots.keys()].sort()).toEqual(before);
  });

  it('eine einzelne manipulierte Zeile neben lesbaren geht in die Quarantäne, der Rest wird angewandt', async () => {
    const folder = new MemoryTransport();
    const a = new Device(A, folder, T, fakeCipher('k1'));
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    await a.sync();
    const lines = folder.logs.get('dev-a.jsonl')!.split('\n');
    lines[0] = lines[0].replace('"enc":"', '"enc":"x');
    folder.logs.set('dev-a.jsonl', lines.join('\n'));
    const r = await new Device(B, folder, T + 1, fakeCipher('k1')).sync();
    expect(r.quarantine.map((q) => [q.source, q.line, q.reason])).toEqual([['dev-a.jsonl', 1, 'DECRYPT']]);
    expect(r.data.items).toHaveLength(3); // Snapshot von A trägt den vollen Stand
  });

  it('eine eingeschleuste Klartext-Zeile im verschlüsselten Ordner geht in die Quarantäne', async () => {
    const folder = new MemoryTransport();
    const a = new Device(A, folder, T, fakeCipher('k1'));
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    await a.sync();
    const injected = createLogLine(settingsToOps({ snapMinutes: 5 }, packHlc({ wall: T, counter: 9, node: 'dev-x' }), 'dev-x')[0], 1);
    folder.logs.set('dev-x.jsonl', encodeLogLine(injected));
    for (const device of [a, new Device(B, folder, T + 1, fakeCipher('k1'))]) {
      const r = await device.sync();
      expect(r.quarantine).toMatchObject([{ source: 'dev-x.jsonl', line: 1, reason: 'PLAINTEXT', deviceId: 'dev-x', seq: 1 }]);
      expect(r.data).toEqual(seedData());
    }
  });

  it('decodeLine meldet bei Klartext mit Schlüssel Gerät und Sequenznummer (für die eigene Zählung)', async () => {
    const line = createLogLine(settingsToOps({ snapMinutes: 5 }, packHlc({ wall: T, counter: 0, node: A }), A)[0], 4);
    expect(await decodeLine(encodeLogLine(line).trim(), fakeCipher('k1'))).toMatchObject({ ok: false, reason: 'PLAINTEXT', deviceId: A, seq: 4 });
  });

  it('Schlüssel in einem Klartext-Ordner: wirft „plaintext-folder“ und schreibt nichts — keine doppelten Nummern, kein leerer Snapshot', async () => {
    const folder = new MemoryTransport();
    const a = new Device(A, folder);
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    await a.sync();
    const files = () => JSON.stringify([[...folder.logs], [...folder.snapshots]]);
    const untouched = files();

    // dasselbe Gerät, jetzt mit Schlüssel
    const enc = new Device(A, folder, T + 10, fakeCipher('k1'));
    enc.hlc = a.hlc;
    enc.editTitle('i1', 'verschlüsselt', seedData());
    await expect(enc.sync()).rejects.toMatchObject({ name: 'SyncKeyError', code: 'plaintext-folder' });
    expect(enc.outbox).toHaveLength(1);
    expect(files()).toBe(untouched);

    // ein neues Gerät mit Schlüssel: außer Klartext nichts lesbar → ebenso
    const b = new Device(B, folder, T + 10, fakeCipher('k1'));
    b.outbox.push(...settingsToOps({ hideDone: true }, b.tick(), B));
    await expect(b.sync()).rejects.toMatchObject({ code: 'plaintext-folder' });
    expect(files()).toBe(untouched);
  });
});

describe('runSync: Umschlag v2 (r13-s1 Anforderung 5)', () => {
  async function sealedFolder() {
    const folder = new MemoryTransport();
    const a = new Device(A, folder, T, fakeCipher('k1'));
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    await a.sync();
    return folder;
  }

  it('Umschlag trägt v 2, Arbeitsbereich, Schlüssel-Id, Gerät und Sequenznummer; der Snapshot ebenso (ohne Nummer)', async () => {
    const folder = await sealedFolder();
    const first = JSON.parse(folder.logs.get('dev-a.jsonl')!.split('\n')[0]) as Record<string, unknown>;
    expect(Object.keys(first).sort()).toEqual(['deviceId', 'enc', 'kid', 'seq', 'v', 'ws']);
    expect(first).toMatchObject({ v: 2, ws: fakeCipher('k1').workspaceId, kid: '0000000000000001', deviceId: A, seq: 1 });
    expect(JSON.parse(folder.snapshots.get('dev-a.json')!)).toMatchObject({ v: 2, ws: fakeCipher('k1').workspaceId, kid: '0000000000000001', deviceId: A });
  });

  it('andere Schlüssel-Id im selben Arbeitsbereich: falscher Schlüssel (wrong-key), nichts wird geschrieben', async () => {
    const folder = await sealedFolder();
    const files = JSON.stringify([[...folder.logs], [...folder.snapshots]]);
    const b = new Device(B, folder, T + 1, fakeCipher('k1', undefined, '0000000000000002'));
    b.outbox.push(...settingsToOps({ hideDone: true }, b.tick(), B));
    await expect(b.sync()).rejects.toMatchObject({ name: 'SyncKeyError', code: 'wrong-key' });
    expect(JSON.stringify([[...folder.logs], [...folder.snapshots]])).toBe(files);
    const line = folder.logs.get('dev-a.jsonl')!.split('\n')[0];
    expect(await decodeLine(line, fakeCipher('k1', undefined, '0000000000000002'))).toMatchObject({ ok: false, reason: 'DECRYPT', message: expect.stringContaining('Schlüssel') });
  });

  it('Umschläge eines fremden Arbeitsbereichs öffnen sich nie (DECRYPT, als fremd markiert) und blockieren den eigenen Abgleich nicht', async () => {
    const folder = await sealedFolder(); // Arbeitsbereich 1111…
    const line = folder.logs.get('dev-a.jsonl')!.split('\n')[0];
    const ws2 = '22222222-2222-4222-8222-222222222222';
    expect(await decodeLine(line, fakeCipher('k1', ws2))).toMatchObject({ ok: false, reason: 'DECRYPT', foreignWorkspace: true, message: expect.stringContaining('Arbeitsbereich') });
    // zwei Geräte legten zugleich an: Gerät C (Arbeitsbereich 2) läuft allein weiter, die Zeilen von A stehen in der Quarantäne;
    // dass es nie in einen fremden Arbeitsbereich schreibt, sichert die Bindung an das Manifest (syncStore)
    const c = new Device(C, folder, T + 1, fakeCipher('k1', ws2));
    c.outbox.push(...settingsToOps({ hideDone: true }, c.tick(), C));
    const r = await c.sync();
    expect(r.data.settings).toEqual({ hideDone: true });
    expect(r.quarantine.length).toBeGreaterThan(0);
    expect(r.quarantine.every((q) => q.reason === 'DECRYPT' && q.foreignWorkspace)).toBe(true);
    // A liest seine Zeilen weiter und sieht die von C als fremd
    const ra = await new Device(A, folder, T + 2, fakeCipher('k1')).sync();
    expect(ra.data).toEqual(seedData());
    expect(ra.quarantine.filter((q) => q.source === 'dev-c.jsonl').every((q) => q.foreignWorkspace)).toBe(true);
  });

  it('umgehängte Sequenznummer oder umgeschriebener Arbeitsbereich im Umschlag: die AAD passt nicht (DECRYPT)', async () => {
    const folder = await sealedFolder();
    const line = JSON.parse(folder.logs.get('dev-a.jsonl')!.split('\n')[0]) as Record<string, unknown>;
    expect(await decodeLine(JSON.stringify({ ...line, seq: 2 }), fakeCipher('k1'))).toMatchObject({ ok: false, reason: 'DECRYPT' });
    // dieselbe Zeile, aber für einen anderen Arbeitsbereich ausgegeben: der Schlüssel stimmt, die AAD nicht
    const moved = { ...line, ws: '33333333-3333-4333-8333-333333333333' };
    expect(await decodeLine(JSON.stringify(moved), fakeCipher('k1', '33333333-3333-4333-8333-333333333333'))).toMatchObject({ ok: false, reason: 'DECRYPT' });
    expect(await decodeLine(JSON.stringify(line), fakeCipher('k1'))).toMatchObject({ ok: true });
  });

  it('Umschläge v1 werden nicht gelesen; ein neueres Umschlag-Format meldet VERSION', async () => {
    const folder = await sealedFolder();
    const line = JSON.parse(folder.logs.get('dev-a.jsonl')!.split('\n')[0]) as Record<string, unknown>;
    expect(await decodeLine(JSON.stringify({ v: 1, deviceId: A, seq: 1, enc: line.enc }), fakeCipher('k1'))).toMatchObject({ ok: false, reason: 'DECRYPT' });
    expect(await decodeLine(JSON.stringify({ ...line, v: 3 }), fakeCipher('k1'))).toMatchObject({ ok: false, reason: 'VERSION', deviceId: A, seq: 1 });
  });
});

describe('runSync: nur lesend (Schema-Tor, r13-s1 Anforderung 3)', () => {
  it('schreibt nichts, wendet Fremdes an, rechnet eigene Ops im Speicher mit; nach dem Update kommen sie an', async () => {
    const folder = new MemoryTransport();
    const a = new Device(A, folder, T, fakeCipher('k1'));
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    await a.sync();
    const b = new Device(B, folder, T + 1, fakeCipher('k1'));
    await b.sync();
    // A ändert einen Titel, B (nur lesend) ändert eine Einstellung
    a.now = T + 2;
    a.editTitle('i1', 'von A', seedData());
    await a.sync();
    b.now = T + 3;
    b.outbox.push(...settingsToOps({ hideDone: true }, b.tick(), B));
    const files = JSON.stringify([[...folder.logs], [...folder.snapshots], [...folder.files]]);
    const r = await b.sync({ readOnly: true });
    expect(JSON.stringify([[...folder.logs], [...folder.snapshots], [...folder.files]])).toBe(files);
    expect(r).toMatchObject({ appended: 0, consumed: 0, heldBack: 1, snapshotWritten: false, compacted: 0 });
    expect(r.data.items.find((i) => i.id === 'i1')?.title).toBe('von A'); // Fremdes kommt an
    expect(r.data.settings.hideDone).toBe(true); // die eigene Op zählt im angewandten Stand …
    expect(r.folder?.data.settings.hideDone).toBeUndefined(); // … aber nicht im Ordner-Stand
    expect(r.devices.find((d) => d.deviceId === B)).toBeUndefined(); // eigene Nummern nur aus dem Ordner
    expect(b.outbox).toHaveLength(1); // nichts verbraucht

    // nach dem Update: dieselbe Outbox geht hoch, A sieht sie
    const after = await b.sync();
    expect(after.appended).toBe(1);
    a.now = T + 5;
    expect((await a.sync()).data.settings.hideDone).toBe(true);
  });
});
