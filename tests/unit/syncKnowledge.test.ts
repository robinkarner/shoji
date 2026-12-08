// The knowledge of the last run (r13-sr2, V-3 in .werkstatt/release-1.0/sa0/ERGEBNIS.md, core/sync/knowledge.ts): what counts as
// read (a compacted device through its own snapshot; a SEQ_CONFLICT line does not hold `known`), a line read but not applied
// counts as unknown once it is applied (the record removed meanwhile comes back), and the knowledge travels with the sync base
// (optional key – the reader of e8458a0 ignores it, V-1).
import { describe, expect, it, vi } from 'vitest';

import type { Column, Item } from '../../src/core/domain/types';
import { packHlc } from '../../src/core/sync/hlc';
import { justAbove, nextKnown, parseKnowledge, unknownAtLastRun, unknownLineAtLastRun } from '../../src/core/sync/knowledge';
import { createLogLine, encodeLogLine } from '../../src/core/sync/logCodec';
import { emptySyncData, ENTITY_FIELDS, type SyncData } from '../../src/core/sync/schema';
import { MemoryTransport } from '../../src/core/sync/transport';
import type { SyncOp } from '../../src/core/sync/types';
import { encodeSyncBase, parseSyncBase } from '../../src/ui/state/syncStore';
import { StoreDevice } from './syncStoreDevice';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

const T0 = Date.UTC(2026, 10, 2, 8, 0, 0);
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const COLUMN: Column = { id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: T0, updatedAt: T0 };
const ITEM: Item = { id: 'x1', title: 'Laufen', columnId: 'c1', week: '2026-W45', sortKey: 'a0', createdAt: T0, updatedAt: T0 };
const seed = (): SyncData => ({ ...emptySyncData(), columns: [COLUMN], items: [ITEM] });
const without = (d: SyncData, id: string): SyncData => ({ ...d, items: d.items.filter((i) => i.id !== id) });

describe('V-3: what counts as read', () => {
  it('a device that compacted is read through its own snapshot: known reaches its lines, the removal of its record is written', async () => {
    const folder = new MemoryTransport();
    const [x, b] = [new StoreDevice('dev-x', folder), new StoreDevice('dev-b', folder)];
    x.edit(() => seed());
    await x.sync(T0 + MINUTE);
    await b.sync(T0 + 2 * MINUTE);
    x.edit((d) => ({ ...d, items: d.items.map((i) => ({ ...i, note: 'Knie', updatedAt: T0 + 3 * MINUTE })) }));
    await x.sync(T0 + 3 * MINUTE);
    // r13-su2 (L-78): snapshots come on occasions – B confirms X's note line a day later (P-SU2-1 (c)); X then writes its snapshot
    // for compaction (a) and compacts up to the one it read (lines 1, 2), the next run the note line too
    const later = T0 + DAY;
    await b.sync(later + 4 * MINUTE);
    const c1 = await x.sync(later + 5 * MINUTE, { compactAboveBytes: 1 });
    expect(c1.snapshotOccasion).toBe('compaction');
    const c2 = await x.sync(later + 6 * MINUTE, { compactAboveBytes: 1 });
    expect(c1.compacted + c2.compacted).toBe(3);
    expect(folder.logs.get('dev-x.jsonl')).toBe('');
    // a new device reads only X's snapshot
    const d = new StoreDevice('dev-d', folder);
    const first = await d.sync(later + 7 * MINUTE);
    expect(first.knowledge?.known['dev-x']).toBe(3);
    d.edit((data) => without(data, 'x1'));
    const r = await d.sync(later + 8 * MINUTE);
    expect(r.refused).toEqual([]);
    expect(r.data.items).toEqual([]);
    expect((await x.sync(later + 9 * MINUTE)).data.items).toEqual([]);
  });

  it('a SEQ_CONFLICT line of X does not hold known[X]; it is remembered as not applied', () => {
    const k = nextKnown({ known: { 'dev-x': 1 } }, 'dev-d', [], [
      { deviceId: 'dev-x', seq: 2, applied: false },
      { deviceId: 'dev-x', seq: 2, applied: false },
      { deviceId: 'dev-x', seq: 3, applied: true },
      { deviceId: 'dev-x', seq: 5, applied: true },
      { deviceId: 'dev-d', seq: 9, applied: true },
    ]);
    expect(k).toEqual({ known: { 'dev-x': 3 }, lines: { 'dev-x': 3 }, unapplied: ['dev-x#2'] });
  });

  it('lines (P-SR2-5): a line covered only by its device’s snapshot is not read until its line comes – unless it is missing below a later one (compacted)', () => {
    const snap = (seq: number) => ({ deviceId: 'dev-x', hlc: packHlc({ wall: T0, counter: 0, node: 'dev-x' }), state: { tables: {} as never, clock: new Map([['dev-x', { seq, hlc: '' }]]) } });
    // X's snapshot covers 1…4, its log shows 1…3 (line 4 not delivered yet): known 4, lines 3
    const k = nextKnown({ known: {} }, 'dev-d', [snap(4)], [1, 2, 3].map((seq) => ({ deviceId: 'dev-x', seq, applied: true })));
    expect(k).toMatchObject({ known: { 'dev-x': 4 }, lines: { 'dev-x': 3 } });
    expect(unknownLineAtLastRun(k, 'dev-d')(packHlc({ wall: T0, counter: 0, node: 'dev-x' }), 4)).toBe(true);
    expect(unknownAtLastRun(k, 'dev-d')(packHlc({ wall: T0, counter: 0, node: 'dev-x' }), 4)).toBe(false);
    // lines 1…4 compacted, 5 and 6 in the log: the missing ones count (they never come), 7 not
    const later = nextKnown(k, 'dev-d', [snap(4)], [5, 6].map((seq) => ({ deviceId: 'dev-x', seq, applied: true })));
    expect(later.lines).toEqual({ 'dev-x': 6 });
  });

  it('a line read but not applied (SEQ_CONFLICT from a log copy), a removal meanwhile, the copy gone: the record comes back with the change', async () => {
    const folder = new MemoryTransport();
    const [x, b] = [new StoreDevice('dev-x', folder), new StoreDevice('dev-b', folder)];
    x.edit(() => seed());
    await x.sync(T0 + MINUTE);
    await b.sync(T0 + 2 * MINUTE);
    // X's note (line 3) in two copies of X's log that disagree (iCloud keeps two versions beside the log). r13-sic2 (L-78): a
    // version in X's own log would count at once (merge.ts resolveLines, P-SIC2-1) – the SEQ_CONFLICT read but not applied comes
    // from copies only
    const note: SyncOp = { hlc: packHlc({ wall: T0 + 3 * MINUTE, counter: 0, node: 'dev-x' }), deviceId: 'dev-x', entity: 'item', id: 'x1', kind: 'patch', fields: { note: 'Knie', updatedAt: T0 + 3 * MINUTE } };
    const other: SyncOp = { ...note, fields: { note: 'Rücken', updatedAt: T0 + 3 * MINUTE } };
    folder.logs.set('dev-x 2.jsonl', encodeLogLine(createLogLine(note, 3)));
    folder.logs.set('dev-x 3.jsonl', encodeLogLine(createLogLine(other, 3)));
    const seen = await b.sync(T0 + 4 * MINUTE);
    expect(seen.quarantine.filter((q) => q.reason === 'SEQ_CONFLICT')).toHaveLength(2);
    expect(seen.knowledge).toMatchObject({ known: { 'dev-x': 3 }, unapplied: ['dev-x#3'] });
    // B's person removes the item (B shows no note) – written, nothing it did not know
    b.edit((d) => without(d, 'x1'));
    expect((await b.sync(T0 + 5 * MINUTE)).refused).toEqual([]);
    // one copy is resolved: X's note applies now – unknown at B's last run, so B puts the item back with it
    folder.logs.delete('dev-x 3.jsonl');
    const back = await b.sync(T0 + 6 * MINUTE);
    expect(back.revived).toEqual([{ entity: 'item', id: 'x1' }]);
    expect(back.data.items.find((i) => i.id === 'x1')?.note).toBe('Knie');
    expect(back.knowledge?.unapplied).toBeUndefined();
    expect((await x.sync(T0 + 7 * MINUTE)).data.items.find((i) => i.id === 'x1')?.note).toBe('Knie');
  });

  it('an invalid line of X (a field this app does not know yet), a removal on B, then an update that knows it: re-judged, the record comes back (R13-SR2-B2)', async () => {
    const folder = new MemoryTransport();
    const [x, b] = [new StoreDevice('dev-x', folder), new StoreDevice('dev-b', folder)];
    x.edit(() => seed());
    await x.sync(T0 + MINUTE);
    await b.sync(T0 + 2 * MINUTE);
    // X (a newer app) writes a field the app of B does not know yet: the line lands in B's quarantine
    const seq = folder.logs.get('dev-x.jsonl')!.split('\n').filter((l) => l.trim()).length + 1;
    const newer: SyncOp = { hlc: packHlc({ wall: T0 + 3 * MINUTE, counter: 0, node: 'dev-x' }), deviceId: 'dev-x', entity: 'item', id: 'x1', kind: 'patch', fields: { mood: 'gut', updatedAt: T0 + 3 * MINUTE } as never };
    folder.logs.set('dev-x.jsonl', folder.logs.get('dev-x.jsonl')! + encodeLogLine(createLogLine(newer, seq)));
    const seen = await b.sync(T0 + 4 * MINUTE);
    expect(seen.quarantine.map((q) => q.reason)).toEqual(['FIELD_UNKNOWN']);
    expect(seen.knowledge).toMatchObject({ known: { 'dev-x': seq }, unapplied: [`dev-x#${seq}`] });
    // B's person removes the item (B shows nothing new) – written: there is no register B did not know
    b.edit((d) => without(d, 'x1'));
    const removed = await b.sync(T0 + 5 * MINUTE);
    expect(removed.refused).toEqual([]);
    expect(removed.data.items).toEqual([]);
    // the update: B's app knows the field now (a schema double) – the line is applied, its register unknown at the last run
    const fields = ENTITY_FIELDS.item as Record<string, { required: boolean; check: (v: unknown) => boolean }>;
    fields.mood = { required: false, check: (v) => typeof v === 'string' };
    try {
      const back = await b.sync(T0 + 6 * MINUTE);
      expect(back.quarantine).toEqual([]);
      expect(back.revived).toEqual([{ entity: 'item', id: 'x1' }]);
      expect(back.data.items.map((i) => i.id)).toEqual(['x1']);
      expect(back.knowledge?.unapplied).toBeUndefined();
    } finally {
      delete fields.mood;
    }
  });
});

describe('V-3: stamps and the stored knowledge', () => {
  it('justAbove: just above a stamp with the own device id, never below it', () => {
    const own = packHlc({ wall: T0, counter: 4, node: 'dev-a' });
    expect(justAbove(own, 'dev-a')).toBe(packHlc({ wall: T0, counter: 5, node: 'dev-a' }));
    // another device's stamp: the same tick sorts higher when the own id does
    expect(justAbove(packHlc({ wall: T0, counter: 4, node: 'dev-0' }), 'dev-a')).toBe(packHlc({ wall: T0, counter: 4, node: 'dev-a' }));
    expect(justAbove(packHlc({ wall: T0, counter: 4, node: 'dev-z' }), 'dev-a')).toBe(packHlc({ wall: T0, counter: 5, node: 'dev-a' }));
  });

  it('the knowledge travels with the sync base (optional key): round trip, tolerant reading, the e8458a0 reader ignores it', () => {
    const knowledge = { known: { 'dev-x': 3 }, unapplied: ['dev-x#2'], removed: { 'item:x1': { values: { title: 'Laufen' }, at: T0 } } };
    const raw = encodeSyncBase({ ownSeq: 4, data: seed(), knowledge });
    expect(parseSyncBase(raw)?.knowledge).toEqual(knowledge);
    // a damaged knowledge counts as none (the rules stay off for one run), the base stays
    const broken = JSON.stringify({ ...JSON.parse(raw), knowledge: { known: { 'dev-x': -1 } } });
    expect(parseSyncBase(broken)).toMatchObject({ ownSeq: 4 });
    expect(parseSyncBase(broken)?.knowledge).toBeUndefined();
    expect(parseKnowledge({ known: {}, unapplied: ['nicht#gültig', 'dev-x#7'], removed: { 'item:y': { values: 1, at: T0 } } })).toEqual({ known: {}, unapplied: ['dev-x#7'] });
    // the reader of e8458a0 (`git show e8458a0:src/ui/state/syncStore.ts`, parseSyncBase) takes data, ownSeq, held and texts
    // by name and nothing else – the same top-level values as before, the new key beside them
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    expect(Object.keys(parsed).sort()).toEqual(['data', 'knowledge', 'ownSeq']);
    expect(parseSyncBase(JSON.stringify({ ownSeq: parsed.ownSeq, data: parsed.data }))).toEqual({ ownSeq: 4, data: seed() });
  });

  it('R13-ST1-B1 (V-1): owed versions travel in the knowledge (optional field, only in the sync base); damaged entries are dropped', () => {
    const owed = [{ entity: 'item' as const, id: 'x1', field: 'note' as const, value: 'Notiz von A', hlc: packHlc({ wall: T0, counter: 0, node: 'dev-a' }), seq: 3, at: T0 }];
    const knowledge = { known: { 'dev-x': 3 }, owed };
    const raw = encodeSyncBase({ ownSeq: 4, data: seed(), knowledge });
    expect(parseSyncBase(raw)?.knowledge).toEqual(knowledge);
    expect(parseKnowledge({ known: {}, owed: [{ ...owed[0], field: 'markdown' }, { ...owed[0], seq: 0 }, { ...owed[0], hlc: 'kaputt' }, owed[0]] })).toEqual({ known: {}, owed });
    // inside `knowledge`: the reader of e8458a0 knows no `knowledge` at all (test above), the top-level keys stay the same
    expect(Object.keys(JSON.parse(raw) as object).sort()).toEqual(['data', 'knowledge', 'ownSeq']);
  });
});
