// Log lines of an app with sync schema 4, read by the app with schema 5 (R13-U5W1-B5; U5 requirements 6 and 8 „ein Gerät mit
// Schema 4 … verliert nichts“). Schema 5 couples an item's `kind` with `doneAt` and a column's `slotMode` with `slots`; the old
// app checks with `doneAt` alone and edits compartments with `slots` alone, and its lines stay in every log until it is
// compacted. They are read without quarantine and keep their value – with the old app's snapshot and without it (the run broke
// after the append) –, and when such a line meets a concurrent write of the new app, the younger write wins the whole group:
// never a done appointment, never stages with the weekdays of the old app, never an invalid record.

import { describe, expect, it } from 'vitest';

import { columnSlotErrors, slotModeOf } from '../../src/core/domain/slots';
import type { Column, ColumnSlot, Item } from '../../src/core/domain/types';
import { runSync } from '../../src/core/sync/engine';
import { type Hlc, packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { createLogLine, encodeLogLine, parseLogLine } from '../../src/core/sync/logCodec';
import { materialize } from '../../src/core/sync/materialize';
import { mergeLines } from '../../src/core/sync/merge';
import { checkOp, diffToOps } from '../../src/core/sync/ops';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import { logFileName, MemoryTransport } from '../../src/core/sync/transport';
import { LOG_VERSION, type LogLine, type SyncOp } from '../../src/core/sync/types';

const T = Date.UTC(2026, 9, 29, 8, 0, 0);
const WEEKDAY_SLOTS: ColumnSlot[] = [
  { id: 'mo', label: 'Mo', weekday: 1 },
  { id: 'di', label: 'Di', weekday: 2 },
];
const STAGES: ColumnSlot[] = [
  { id: 'p1', label: 'Plan' },
  { id: 'p2', label: 'Tun' },
  { id: 'p3', label: 'Fertig' },
];
const COLUMN: Column = { id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: T, updatedAt: T };
const ITEM: Item = { id: 'a', title: 'Laufen', columnId: 'c1', week: '2026-W44', sortKey: 'a0', createdAt: T, updatedAt: T };
const SEED: SyncData = { ...emptySyncData(), columns: [COLUMN], items: [ITEM] };

const hlcAt = (wall: number, node: string): Hlc => ({ wall, counter: 0, node });
/** The patches the app with schema 4 writes: a check (or its taking back) and a compartment edit. */
const oldCheck = (hlc: string, doneAt: number | null): SyncOp => ({ hlc, deviceId: 'dev-a', entity: 'item', id: 'a', kind: 'patch', fields: { doneAt, updatedAt: T + 10 } });
const oldSlots = (hlc: string, slots: ColumnSlot[]): SyncOp => ({ hlc, deviceId: 'dev-a', entity: 'column', id: 'c1', kind: 'patch', fields: { slots, updatedAt: T + 11 } });

/** Device A puts the seed into a new folder (log and snapshot); returns its clock afterwards. */
async function seededFolder(): Promise<{ folder: MemoryTransport; hlc: Hlc }> {
  const folder = new MemoryTransport();
  const hlc0 = packHlc(tickHlc(zeroHlc('dev-a'), T));
  const r = await runSync(folder, { hlc: hlc0, outbox: diffToOps(emptySyncData(), SEED, hlc0, 'dev-a') }, 'dev-a', () => T);
  return { folder, hlc: unpackHlc(r.hlc)! };
}

describe('log lines of an app with sync schema 4 (R13-U5W1-B5)', () => {
  it('checkOp takes the old form of the two groups that gained a field; every other partial group stays GROUP_PARTIAL and names its group', () => {
    const h = packHlc(hlcAt(T + 10, 'dev-a'));
    expect(checkOp(oldCheck(h, T + 10))).toBeUndefined();
    expect(checkOp(oldCheck(h, null))).toBeUndefined();
    expect(checkOp(oldSlots(h, WEEKDAY_SLOTS))).toBeUndefined();
    const patch = (entity: SyncOp['entity'], id: string, fields: Record<string, unknown>): SyncOp => ({ hlc: h, deviceId: 'dev-a', entity, id, kind: 'patch', fields: fields as never });
    // the field the group gained alone is no old form: only the new app writes it, and always with its group
    expect(checkOp(patch('item', 'a', { kind: 'event' }))).toEqual({ reason: 'GROUP_PARTIAL', message: 'Felder kind/doneAt nur gemeinsam' });
    expect(checkOp(patch('column', 'c1', { slotMode: 'stages' }))).toEqual({ reason: 'GROUP_PARTIAL', message: 'Felder slots/slotMode nur gemeinsam' });
    expect(checkOp(patch('item', 'a', { date: '2026-10-28' }))).toEqual({ reason: 'GROUP_PARTIAL', message: 'Platzierung (Woche, Tag, Zeitbereich, Uhrzeit) nur vollständig' });
    expect(checkOp(patch('recurrenceDay', 's1~2026-10-28', { skipped: true }))).toEqual({ reason: 'GROUP_PARTIAL', message: 'Felder doneAt/skipped nur gemeinsam' });
    // the line as the old app wrote it passes the whole parse
    expect(parseLogLine(encodeLogLine(createLogLine(oldCheck(h, T + 10), 9)).trim()).ok).toBe(true);
  });

  it('the new app keeps writing the whole group: a check carries `kind`, a compartment edit `slotMode`', () => {
    const h = packHlc(hlcAt(T + 10, 'dev-b'));
    const after: SyncData = { ...SEED, columns: [{ ...COLUMN, slots: WEEKDAY_SLOTS, updatedAt: T + 10 }], items: [{ ...ITEM, doneAt: T + 10, updatedAt: T + 10 }] };
    const ops = diffToOps(SEED, after, h, 'dev-b');
    expect(ops.find((o) => o.entity === 'item')?.fields).toEqual({ doneAt: T + 10, kind: null, updatedAt: T + 10 });
    expect(ops.find((o) => o.entity === 'column')?.fields).toEqual({ slotMode: null, slots: WEEKDAY_SLOTS, updatedAt: T + 10 });
  });

  it('without the old app’s snapshot (its run broke after the append): no quarantine, the check and the compartments arrive', async () => {
    const { folder, hlc } = await seededFolder();
    const name = logFileName('dev-a');
    const seq = (await folder.readLog(name)).split('\n').filter((l) => l.trim()).length;
    await folder.appendLog(name, encodeLogLine(createLogLine(oldCheck(packHlc(tickHlc(hlc, T + 10)), T + 10), seq + 1)));
    await folder.appendLog(name, encodeLogLine(createLogLine(oldSlots(packHlc(tickHlc(hlc, T + 11)), WEEKDAY_SLOTS), seq + 2)));
    let hlcB: string | undefined;
    for (let run = 0; run < 2; run++) {
      const rb = await runSync(folder, { hlc: hlcB, outbox: [] }, 'dev-b', () => T + 20 + run);
      hlcB = rb.hlc;
      expect(rb.quarantine, `run ${run}`).toEqual([]);
      expect(rb.invalid, `run ${run}`).toEqual([]);
      expect(rb.data.items.find((i) => i.id === 'a')?.doneAt).toBe(T + 10);
      const column = rb.data.columns.find((c) => c.id === 'c1')!;
      expect(column.slots).toEqual(WEEKDAY_SLOTS);
      expect(column.slotMode).toBeUndefined();
      expect(slotModeOf(column)).toBe('weekdays');
    }
  });

  it('with the old app’s snapshot (the usual case – it holds only the fields the old app knows): no quarantine on any run, the values stay', async () => {
    const { folder, hlc } = await seededFolder();
    // the old app's run: its two patches as it writes them, appended, and its snapshot from them
    const h1 = tickHlc(hlc, T + 10);
    const h2 = tickHlc(h1, T + 11);
    // r13-su2 (L-78): the old app wrote its snapshot on every run; this engine on occasions only – without its earlier snapshot
    // the run writes one (P-SU2-1 (d)), as the old app did
    folder.snapshots.delete('dev-a.json');
    const ra = await runSync(folder, { hlc: packHlc(h2), outbox: [oldCheck(packHlc(h1), T + 10), oldSlots(packHlc(h2), WEEKDAY_SLOTS)] }, 'dev-a', () => T + 12);
    expect(ra.rejected).toEqual([]);
    expect(ra.appended).toBe(2);
    expect(ra.snapshotWritten).toBe(true);
    expect(ra.state.tables.item.get('a')?.fields.kind?.hlc).not.toBe(packHlc(h1)); // its snapshot names no `kind` of the check
    let hlcB: string | undefined;
    for (let run = 0; run < 3; run++) {
      const rb = await runSync(folder, { hlc: hlcB, outbox: [] }, 'dev-b', () => T + 20 + run);
      hlcB = rb.hlc;
      expect(rb.quarantine, `run ${run}`).toEqual([]);
      expect(rb.data.items.find((i) => i.id === 'a')).toMatchObject({ doneAt: T + 10 });
      expect(rb.data.items.find((i) => i.id === 'a')?.kind).toBeUndefined();
      expect(rb.data.columns.find((c) => c.id === 'c1')?.slots).toEqual(WEEKDAY_SLOTS);
    }
  });

  describe('an old line meets a concurrent write of the new app: the younger write wins the whole group, in any order of the lines', () => {
    const line = (deviceId: string, seq: number, wall: number, op: Omit<SyncOp, 'hlc' | 'deviceId'>): LogLine =>
      ({ ...op, hlc: packHlc(hlcAt(wall, deviceId)), deviceId, v: LOG_VERSION, seq, sha256: '' }) as LogLine;
    const seed = (): LogLine[] => [
      line('dev-c', 1, T, { entity: 'column', id: 'c1', kind: 'put', fields: { name: 'Sport', colorKey: 'green', order: 0, createdAt: T, updatedAt: T } }),
      line('dev-c', 2, T, { entity: 'item', id: 'a', kind: 'put', fields: { title: 'Laufen', columnId: 'c1', week: '2026-W44', sortKey: 'a0', createdAt: T, updatedAt: T } }),
    ];
    const both = (lines: LogLine[]) => {
      const results = [lines, [...lines].reverse()].map((ls) => materialize(mergeLines(undefined, ls)));
      expect(results[0].data).toEqual(results[1].data);
      for (const r of results) expect(r.invalid).toEqual([]);
      return results[0].data;
    };

    it('an old check and „Als Termin“: the younger one as a whole – a done task or an open appointment, never a done appointment', () => {
      const asEvent = (wall: number) => line('dev-b', 1, wall, { entity: 'item', id: 'a', kind: 'patch', fields: { kind: 'event', doneAt: null, updatedAt: wall } });
      const check = (wall: number) => line('dev-a', 1, wall, { entity: 'item', id: 'a', kind: 'patch', fields: { doneAt: wall, updatedAt: wall } });
      // the old app checks after the new one made it an appointment (it had not seen that yet)
      const checkYounger = both([...seed(), asEvent(T + 10), check(T + 20)]).items[0];
      expect(checkYounger.kind).toBeUndefined();
      expect(checkYounger.doneAt).toBe(T + 20);
      // „Als Termin“ after the old check
      const eventYounger = both([...seed(), check(T + 10), asEvent(T + 20)]).items[0];
      expect(eventYounger.kind).toBe('event');
      expect(eventYounger.doneAt).toBeUndefined();
      // the old app takes a check back after „Als Termin“: the item is an open task (the old app knows no appointments)
      const uncheck = line('dev-a', 2, T + 30, { entity: 'item', id: 'a', kind: 'patch', fields: { doneAt: null, updatedAt: T + 30 } });
      const taken = both([...seed(), check(T + 10), asEvent(T + 20), uncheck]).items[0];
      expect(taken.kind).toBeUndefined();
      expect(taken.doneAt).toBeUndefined();
    });

    it('old compartments and a project of the new app: the younger as a whole – never stages with weekdays', () => {
      const project = (wall: number) => line('dev-b', 1, wall, { entity: 'column', id: 'c1', kind: 'patch', fields: { slots: STAGES, slotMode: 'stages', updatedAt: wall } });
      const days = (wall: number) => line('dev-a', 1, wall, { entity: 'column', id: 'c1', kind: 'patch', fields: { slots: WEEKDAY_SLOTS, updatedAt: wall } });
      const oldYounger = both([...seed(), project(T + 10), days(T + 20)]).columns[0];
      expect(oldYounger.slots).toEqual(WEEKDAY_SLOTS);
      expect(oldYounger.slotMode).toBeUndefined();
      expect(slotModeOf(oldYounger)).toBe('weekdays');
      expect(columnSlotErrors(oldYounger)).toEqual([]);
      const projectYounger = both([...seed(), days(T + 10), project(T + 20)]).columns[0];
      expect(projectYounger).toMatchObject({ slots: STAGES, slotMode: 'stages' });
      expect(columnSlotErrors(projectYounger)).toEqual([]);
    });

    it('a group written whole is read as before: the same stamp on every field, nothing dropped', () => {
      const event = line('dev-b', 1, T + 10, { entity: 'item', id: 'a', kind: 'patch', fields: { kind: 'event', doneAt: null, updatedAt: T + 10 } });
      const place = line('dev-b', 2, T + 11, { entity: 'item', id: 'a', kind: 'patch', fields: { week: '2026-W44', date: '2026-10-28', timeRangeId: null, start: '09:00', end: '10:00', updatedAt: T + 11 } });
      expect(both([...seed(), event, place]).items[0]).toMatchObject({ kind: 'event', date: '2026-10-28', start: '09:00', end: '10:00' });
    });
  });
});

// r13-g17 (sync schema 6, G17-E4/E5; Abnahme „alte Zeilen Schema 5, auch Bereichs-Patches mit nur from oder nur to: 0 abgelehnt,
// 0 in der Quarantäne“): schema 6 adds `durationMin` to the placement group (a field the group gained later) and couples a range's
// `from`/`to`. An app with schema 5 moves an item without `durationMin` and pushes one edge of a range with `from` or `to` alone;
// its lines are read without quarantine, the range never read as incomplete, and with a write of the new app the younger one wins.
describe('log lines of an app with sync schema 5 (r13-g17)', () => {
  const RANGE = { name: 'Vormittag', from: '08:00', to: '12:00', order: 0 };
  const SEED5: SyncData = { ...SEED, timeRanges: [{ id: 't1', ...RANGE }] };
  const h = (wall: number, node = 'dev-a') => packHlc(hlcAt(wall, node));
  const patch = (hlc: string, entity: SyncOp['entity'], id: string, fields: Record<string, unknown>): SyncOp => ({ hlc, deviceId: unpackHlc(hlc)!.node, entity, id, kind: 'patch', fields: fields as never });
  /** The patches the app with schema 5 writes: a move without `durationMin`, one edge of a range alone. */
  const oldMove = (hlc: string) => patch(hlc, 'item', 'a', { week: '2026-W44', date: '2026-10-28', timeRangeId: null, start: '09:00', end: '10:00', updatedAt: T + 10 });
  const oldFrom = (hlc: string, from: string) => patch(hlc, 'timeRange', 't1', { from });
  const oldTo = (hlc: string, to: string) => patch(hlc, 'timeRange', 't1', { to });

  it('checkOp takes the old forms (a move without durationMin, a range edge alone); durationMin alone stays GROUP_PARTIAL', () => {
    expect(checkOp(oldMove(h(T + 10)))).toBeUndefined();
    expect(checkOp(oldFrom(h(T + 10), '07:00'))).toBeUndefined();
    expect(checkOp(oldTo(h(T + 10), '12:30'))).toBeUndefined();
    expect(checkOp(patch(h(T + 10), 'item', 'a', { durationMin: 45, updatedAt: T + 10 }))).toEqual({ reason: 'GROUP_PARTIAL', message: 'Platzierung (Woche, Tag, Zeitbereich, Uhrzeit) nur vollständig' });
    // the new fields of schema 6 pass the form check (they never land in the quarantine)
    expect(checkOp(patch(h(T + 10), 'label', 'l1', { shade: 7 }))).toBeUndefined();
    expect(checkOp(patch(h(T + 10), 'recurrence', 'r1', { note: 'Laufschuhe' }))).toBeUndefined();
    expect(checkOp(patch(h(T + 10), 'column', 'c1', { slots: [{ id: 'h', label: 'Heute' }], slotMode: 'today' }))).toBeUndefined();
    expect(parseLogLine(encodeLogLine(createLogLine(oldFrom(h(T + 10), '07:00'), 9)).trim()).ok).toBe(true);
  });

  it('the new app writes whole groups: an edge drag carries from and to, a duration the whole placement', () => {
    const after: SyncData = { ...SEED5, timeRanges: [{ id: 't1', ...RANGE, to: '12:30' }], items: [{ ...ITEM, durationMin: 45, updatedAt: T + 10 }] };
    const ops = diffToOps(SEED5, after, h(T + 10, 'dev-b'), 'dev-b');
    expect(ops.find((o) => o.entity === 'timeRange')?.fields).toEqual({ from: '08:00', to: '12:30' });
    expect(ops.find((o) => o.entity === 'item')?.fields).toEqual({ date: null, durationMin: 45, end: null, start: null, timeRangeId: null, updatedAt: T + 10, week: '2026-W44' });
  });

  it('old lines through a whole run, with and without the old snapshot: 0 rejected, 0 in the quarantine, nothing invalid', async () => {
    for (const withSnapshot of [false, true]) {
      const folder = new MemoryTransport();
      const hlc0 = packHlc(tickHlc(zeroHlc('dev-a'), T));
      const r0 = await runSync(folder, { hlc: hlc0, outbox: diffToOps(emptySyncData(), SEED5, hlc0, 'dev-a') }, 'dev-a', () => T);
      const hlc = unpackHlc(r0.hlc)!;
      const h1 = tickHlc(hlc, T + 10);
      const h2 = tickHlc(h1, T + 11);
      const h3 = tickHlc(h2, T + 12);
      const old = [oldMove(packHlc(h1)), oldFrom(packHlc(h2), '07:30'), oldTo(packHlc(h3), '12:30')];
      if (withSnapshot) {
        const ra = await runSync(folder, { hlc: packHlc(h3), outbox: old }, 'dev-a', () => T + 13);
        expect(ra.rejected).toEqual([]);
        expect(ra.appended).toBe(3);
      } else {
        const name = logFileName('dev-a');
        const seq = (await folder.readLog(name)).split('\n').filter((l) => l.trim()).length;
        for (const [k, op] of old.entries()) await folder.appendLog(name, encodeLogLine(createLogLine(op, seq + 1 + k)));
      }
      let hlcB: string | undefined;
      for (let run = 0; run < 2; run++) {
        const rb = await runSync(folder, { hlc: hlcB, outbox: [] }, 'dev-b', () => T + 20 + run);
        hlcB = rb.hlc;
        expect(rb.quarantine, `snapshot ${withSnapshot}, run ${run}`).toEqual([]);
        expect(rb.invalid, `snapshot ${withSnapshot}, run ${run}`).toEqual([]);
        expect(rb.data.timeRanges).toEqual([{ id: 't1', ...RANGE, from: '07:30', to: '12:30' }]);
        expect(rb.data.items.find((i) => i.id === 'a')).toMatchObject({ date: '2026-10-28', start: '09:00', end: '10:00' });
      }
    }
  });

  describe('an old line meets a write of the new app (any order of the lines)', () => {
    const line = (deviceId: string, seq: number, op: SyncOp): LogLine => ({ ...op, deviceId, v: LOG_VERSION, seq, sha256: '' }) as LogLine;
    const seed = (): LogLine[] => [
      line('dev-c', 1, { hlc: h(T, 'dev-c'), deviceId: 'dev-c', entity: 'column', id: 'c1', kind: 'put', fields: { name: 'Sport', colorKey: 'green', order: 0, createdAt: T, updatedAt: T } }),
      line('dev-c', 2, { hlc: h(T, 'dev-c'), deviceId: 'dev-c', entity: 'timeRange', id: 't1', kind: 'put', fields: { ...RANGE, colorKey: null } }),
      line('dev-c', 3, { hlc: h(T, 'dev-c'), deviceId: 'dev-c', entity: 'item', id: 'a', kind: 'put', fields: { title: 'Laufen', columnId: 'c1', week: '2026-W44', sortKey: 'a0', createdAt: T, updatedAt: T } }),
    ];
    const both = (lines: LogLine[]) => {
      const results = [lines, [...lines].reverse()].map((ls) => materialize(mergeLines(undefined, ls)));
      expect(results[0].data).toEqual(results[1].data);
      for (const r of results) expect(r.invalid).toEqual([]);
      return results[0].data;
    };
    const newDuration = (wall: number) => line('dev-b', 1, patch(h(wall, 'dev-b'), 'item', 'a', { week: '2026-W44', date: null, timeRangeId: null, start: null, end: null, durationMin: 45, updatedAt: wall }));
    const newSpan = (wall: number, from: string, to: string) => line('dev-b', 2, patch(h(wall, 'dev-b'), 'timeRange', 't1', { from, to }));

    it('an old move and a new duration: the younger placement as a whole – never a clock time beside a stale duration', () => {
      const moveYounger = both([...seed(), newDuration(T + 10), line('dev-a', 1, oldMove(h(T + 20)))]).items[0];
      expect(moveYounger).toMatchObject({ date: '2026-10-28', start: '09:00', end: '10:00' });
      expect(moveYounger.durationMin).toBeUndefined();
      const durationYounger = both([...seed(), line('dev-a', 1, oldMove(h(T + 10))), newDuration(T + 20)]).items[0];
      expect(durationYounger.durationMin).toBe(45);
      expect(durationYounger.start).toBeUndefined();
      expect(durationYounger.date).toBeUndefined();
    });

    it('an old edge alone and a new span: read field by field, never incomplete – the range stays with both fields', () => {
      // the old edge is younger: its field wins, the other keeps the new span's value
      expect(both([...seed(), newSpan(T + 10, '09:00', '11:00'), line('dev-a', 1, oldTo(h(T + 20), '12:30'))]).timeRanges).toEqual([{ id: 't1', ...RANGE, from: '09:00', to: '12:30' }]);
      // the new span is younger: it wins both fields
      expect(both([...seed(), line('dev-a', 1, oldFrom(h(T + 10), '07:00')), newSpan(T + 20, '09:00', '11:00')]).timeRanges).toEqual([{ id: 't1', ...RANGE, from: '09:00', to: '11:00' }]);
      // two old edges of one range, as schema 5 wrote them
      expect(both([...seed(), line('dev-a', 1, oldFrom(h(T + 10), '07:00')), line('dev-a', 2, oldTo(h(T + 11), '13:00'))]).timeRanges).toEqual([{ id: 't1', ...RANGE, from: '07:00', to: '13:00' }]);
    });

    // r13-sr2 (P-SR2-2) changes this limit on purpose (L-78): before, the pair from ≥ to was reported as RANGE_INVALID and the
    // range was missing; now the younger edge stays and the older one goes to it − 15 minutes – a valid range in both orders.
    it('R13-G17-B2 (the limit of old lines): one old edge and a new span giving from ≥ to field by field – the younger edge stays, the older one goes to it ∓ 15 minutes, in both orders', () => {
      expect(both([...seed(), newSpan(T + 10, '09:00', '11:00'), line('dev-a', 1, oldTo(h(T + 20), '08:30'))]).timeRanges).toEqual([{ id: 't1', ...RANGE, from: '08:15', to: '08:30' }]);
      expect(both([...seed(), newSpan(T + 10, '09:00', '11:00'), line('dev-a', 1, oldFrom(h(T + 20), '11:30'))]).timeRanges).toEqual([{ id: 't1', ...RANGE, from: '11:30', to: '11:45' }]);
      // the span is younger: it wrote both fields, no invalid pair
      expect(both([...seed(), line('dev-a', 1, oldTo(h(T + 10), '08:30')), newSpan(T + 20, '09:00', '11:00')]).timeRanges).toEqual([{ id: 't1', ...RANGE, from: '09:00', to: '11:00' }]);
      // at the day's border the younger edge yields as little as needed
      expect(both([...seed(), newSpan(T + 10, '09:00', '11:00'), line('dev-a', 1, oldTo(h(T + 20), '00:00'))]).timeRanges).toEqual([{ id: 't1', ...RANGE, from: '00:00', to: '00:15' }]);
      expect(both([...seed(), newSpan(T + 10, '09:00', '11:00'), line('dev-a', 1, oldFrom(h(T + 20), '23:59'))]).timeRanges).toEqual([{ id: 't1', ...RANGE, from: '23:44', to: '23:59' }]);
    });
  });
});

// SA0 A1 „alte Kante plus neue Spanne“ (R13-G17-B2; r13-sr2 requirement 2, P-SR2-2), taken over from
// .werkstatt/release-1.0/sa0/kern.test.ts (only the import paths adapted). Red before r13-sr2 (rot-vorher.log), green with the
// rule in materialize (edgesInOrder); the limit case above changed with it.
describe('A1 alte Kante plus neue Spanne (R13-G17-B2)', () => {
  const T0 = Date.UTC(2026, 10, 2, 8, 0, 0);
  const at = (k: number) => T0 + k * 60_000;
  it('eine Einzelkante von Schema 5 und eine jüngere Spanne ergeben nie ein ungültiges Paar', () => {
    const line = (deviceId: string, seq: number, wall: number, op: Omit<SyncOp, 'hlc' | 'deviceId'>): LogLine =>
      ({ ...op, hlc: packHlc({ wall, counter: 0, node: deviceId }), deviceId, v: LOG_VERSION, seq, sha256: '' }) as LogLine;
    const lines = [
      line('dev-c', 1, at(1), { entity: 'timeRange', id: 'r1', kind: 'put', fields: { name: 'Vormittag', from: '08:00', to: '12:00', order: 0 } }),
      // schema 6 moves the range as a whole to 13:00–14:00 …
      line('dev-n', 1, at(2), { entity: 'timeRange', id: 'r1', kind: 'patch', fields: { from: '13:00', to: '14:00' } }),
      // … while an app with schema 5 (it still saw 08:00–12:00) pushes only the end to 12:30, later
      line('dev-o', 1, at(3), { entity: 'timeRange', id: 'r1', kind: 'patch', fields: { to: '12:30' } }),
    ];
    const m = materialize(mergeLines(undefined, lines));
    expect(m.invalid.filter((i) => i.code === 'RANGE_INVALID')).toEqual([]);
    const r1 = m.data.timeRanges.find((r) => r.id === 'r1');
    expect(r1).toBeDefined();
    expect(r1!.from < r1!.to).toBe(true);
  });
});
