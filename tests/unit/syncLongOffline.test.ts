// Long offline (r13-sr2 requirement 5; P-SR2-6, V-3 in .werkstatt/release-1.0/sa0/ERGEBNIS.md): a device 7, 30 or 100 days
// without network catches up without loss; the compaction of the other devices removes no line it needs (it reads their
// snapshots); lines with a clock beyond the drift limit wait visibly (FUTURE in the quarantine) and are judged again; waiting
// changes survive a restart and an update (a read-only run of the schema gate). Property over three devices on the store path
// (syncStoreDevice.ts), 2000 cases; the removal of a record the silent device changed offline is undone (rule of late lines).
import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';

import type { Column, Document, Item } from '../../src/core/domain/types';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import { MemoryTransport } from '../../src/core/sync/transport';
import { dataText, StoreDevice } from './syncStoreDevice';

// the store-path devices import syncStore (as tests/unit/syncStore.test.ts does)
vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

const RUNS = 2000;
const SEED = 13_2205;
const T0 = Date.UTC(2026, 10, 2, 8, 0, 0);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const COLUMN: Column = { id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: T0, updatedAt: T0 };
const COLUMN_2: Column = { id: 'c2', name: 'Haus', colorKey: 'blue', order: 1, createdAt: T0, updatedAt: T0 };
const item = (id: string, title: string, sortKey: string): Item => ({ id, title, columnId: 'c1', week: '2026-W45', sortKey, createdAt: T0, updatedAt: T0 });
const DOC: Document = { id: 'd1', title: 'Plan', markdown: 'Anfang', kind: 'document', createdAt: T0, updatedAt: T0 };
const seed = (): SyncData => ({ ...emptySyncData(), columns: [COLUMN, COLUMN_2], items: [item('x1', 'Lesen', 'a0'), item('x2', 'Laufen', 'a1'), item('x3', 'Kochen', 'a2')], documents: [DOC] });

const mapItem = (d: SyncData, id: string, f: (i: Item) => Item): SyncData => ({ ...d, items: d.items.map((i) => (i.id === id ? f(i) : i)) });
const C_NOTE = 'offline notiert';
const C_TEXT = 'Anfang\n\nvon C';
const C_TITLE = 'Kochen (C)';
const B_NOTE = 'von B';
const B_TITLE_X2 = 'Laufen (B)';

const arbCase = fc.record({
  days: fc.oneof(fc.constantFrom(7, 30, 100), fc.integer({ min: 1, max: 150 })),
  // the silent device's offline changes (at least one), on which day of its silence (fraction)
  cNote: fc.boolean(),
  cText: fc.boolean(),
  cTitle: fc.boolean(),
  // R13-SR2-B1: the silent device moves x2 – a field the put of a third device that brings x2 back repeats from the registers
  cMoveX2: fc.boolean(),
  cAt: fc.double({ min: 0, max: 1, noNaN: true }),
  // runs of the active devices during the silence (A compacts at every run), on which days
  activeRuns: fc.array(fc.record({ dev: fc.constantFrom<'A' | 'B'>('A', 'B'), at: fc.double({ min: 0, max: 1, noNaN: true }) }), { minLength: 1, maxLength: 6 }),
  bNote: fc.boolean(),
  // B renames x2 just before its first run after A removed it (a change on A's tombstone: B puts x2 back, rule 3)
  bReviveX2: fc.boolean(),
  // B compacts as well (its put of x2 then stands only in its snapshot when the silent device returns)
  bCompacts: fc.boolean(),
  // A removes x2 during the silence (without knowing the silent device's note)
  removeX2: fc.boolean(),
  removeAt: fc.double({ min: 0, max: 1, noNaN: true }),
  // the silent device's clock: right, ahead, ahead beyond the drift limit (1 h), behind
  skew: fc.constantFrom(0, 30 * MINUTE, 2 * HOUR, -2 * HOUR),
  restart: fc.boolean(),
  update: fc.boolean(),
});
type Case = typeof arbCase extends fc.Arbitrary<infer C> ? C : never;

const stats = { cases: 0, days: { '7': 0, '30': 0, '100': 0, over90: 0 }, compacted: 0, compactedPastSilent: 0, future: 0, restart: 0, update: 0, revived: 0, revivedByThird: 0, revivedByThirdCompactedPastSilent: 0 };

async function runCase(c: Case): Promise<void> {
  if (!c.cNote && !c.cText && !c.cTitle && !c.cMoveX2) c = { ...c, cNote: true };
  const folder = new MemoryTransport();
  const A = new StoreDevice('dev-a', folder);
  const B = new StoreDevice('dev-b', folder);
  let C = new StoreDevice('dev-c', folder);
  const compact = { compactAboveBytes: 1 };
  const bOptions = c.bCompacts ? compact : {};
  let bRevived = false;
  let t = T0 + MINUTE;
  A.edit(() => seed());
  await A.sync(t, compact);
  await B.sync((t += MINUTE));
  // the silent device's clock drifts only while it is offline (no network time)
  await C.sync((t += MINUTE));
  for (const d of [A, B, C]) expect(d.data.items.map((i) => i.id).sort()).toEqual(['x1', 'x2', 'x3']);
  const start = t;
  const span = c.days * DAY;
  let compactedHere = false;
  // the silence: events by their day, the silent device's changes stamped by its own clock
  type Ev = { at: number; run: () => Promise<unknown> | void };
  const events: Ev[] = [];
  const cAt = start + Math.round(c.cAt * span);
  events.push({
    at: cAt,
    run: () =>
      C.edit((d) => {
        let out = d;
        if (c.cNote) out = mapItem(out, 'x2', (i) => ({ ...i, note: C_NOTE, updatedAt: cAt + c.skew }));
        if (c.cMoveX2) out = mapItem(out, 'x2', (i) => ({ ...i, columnId: 'c2', updatedAt: cAt + c.skew }));
        if (c.cTitle) out = mapItem(out, 'x3', (i) => ({ ...i, title: C_TITLE, updatedAt: cAt + c.skew }));
        if (c.cText) out = { ...out, documents: out.documents.map((x) => (x.id === 'd1' ? { ...x, markdown: C_TEXT, updatedAt: cAt + c.skew } : x)) };
        return out;
      }),
  });
  let lastTitle = 'Lesen';
  c.activeRuns.forEach((r, k) => {
    const at = start + Math.round(r.at * span) + k; // distinct times
    events.push({
      at,
      run: async () => {
        if (r.dev === 'A') {
          lastTitle = `Tag ${k}`;
          A.edit((d) => mapItem(d, 'x1', (i) => ({ ...i, title: lastTitle, updatedAt: at })));
          await A.sync(at, compact);
        } else {
          if (c.bNote) B.edit((d) => mapItem(d, 'x3', (i) => ({ ...i, note: B_NOTE, updatedAt: at })));
          await B.sync(at, bOptions);
        }
      },
    });
  });
  let removed = false;
  if (c.removeX2) {
    const at = start + Math.round(c.removeAt * span) + 7;
    events.push({
      at,
      run: async () => {
        A.edit((d) => ({ ...d, items: d.items.filter((i) => i.id !== 'x2') }));
        removed = true;
        await A.sync(at, compact);
        // B renamed x2 before it saw the removal: its change lands on A's tombstone, B brings x2 back (rule 3)
        if (c.bReviveX2 && B.data.items.some((i) => i.id === 'x2')) {
          B.edit((d) => mapItem(d, 'x2', (i) => ({ ...i, title: B_TITLE_X2, updatedAt: at + MINUTE })));
          bRevived = true;
          const rb = await B.sync(at + MINUTE, bOptions);
          expect(rb.revived).toContainEqual({ entity: 'item', id: 'x2' });
        }
      },
    });
  }
  if (c.days > 95) {
    // past COMPACTION_WAIT_MS the silent device no longer holds the compaction back: B confirms, A compacts what only B read
    events.push({ at: start + 91 * DAY, run: () => B.sync(start + 91 * DAY, bOptions) });
    events.push({
      at: start + 92 * DAY,
      run: () => {
        lastTitle = 'Tag 92';
        A.edit((d) => mapItem(d, 'x1', (i) => ({ ...i, title: lastTitle, updatedAt: start + 92 * DAY })));
        return A.sync(start + 92 * DAY, compact);
      },
    });
    events.push({ at: start + 93 * DAY, run: () => B.sync(start + 93 * DAY, bOptions) });
    events.push({ at: start + 94 * DAY, run: () => A.sync(start + 94 * DAY, compact) });
  }
  events.sort((a, b) => a.at - b.at);
  for (const e of events) await e.run();
  compactedHere = A.results.some((r) => r.compacted > 0);
  const beyondSilent = A.results.some((r) => r.compacted > 0 && r.devices.some((d) => d.deviceId === 'dev-a' && d.seq > 6));
  t = start + span + HOUR;
  // A changes something just before the silent device returns (a line it sees beyond its drift limit when its clock is behind)
  lastTitle = 'Rückkehr';
  A.edit((d) => mapItem(d, 'x1', (i) => ({ ...i, title: lastTitle, updatedAt: t })));
  await A.sync(t, compact);
  // the silent device returns: restarted and/or with an update pending (one read-only run first)
  if (c.restart) C = C.restarted();
  if (c.update) {
    const ro = await C.sync(t + c.skew, { readOnly: true });
    expect(ro.appended).toBe(0);
  }
  const rc = await C.sync((t += MINUTE) + c.skew);
  const ra = await A.sync((t += MINUTE), compact);
  // beyond the drift limit the lines wait – visibly (FUTURE in the quarantine), never applied silently or lost: a clock ahead
  // makes the silent device's lines wait on the others, a clock behind the others' lines on it
  if (c.skew > HOUR) {
    expect(ra.quarantine.some((q) => q.reason === 'FUTURE' && q.deviceId === 'dev-c')).toBe(true);
    stats.future++;
  }
  if (c.skew < -HOUR) {
    expect(rc.quarantine.some((q) => q.reason === 'FUTURE' && q.deviceId === 'dev-a')).toBe(true);
    stats.future++;
  }
  // quiet: the clock set right again (network time), past the skew – every device until nothing changes
  t += 3 * HOUR;
  for (let round = 0; round < 3; round++) {
    for (const d of [A, B, C]) await d.sync((t += MINUTE), d === A ? compact : d === B ? bOptions : {});
  }
  const finals = [A, B, C].map((d) => dataText(d.data));
  expect(finals[1]).toBe(finals[0]);
  expect(finals[2]).toBe(finals[0]);
  for (const d of [A, B, C]) {
    const last = d.results[d.results.length - 1];
    expect(last.quarantine).toEqual([]);
    expect(last.invalid).toEqual([]);
    expect(last.appended, `${d.id} quiet`).toBe(0);
  }
  const data = A.data;
  const x = (id: string) => data.items.find((i) => i.id === id);
  // the active devices' changes reached the silent one (compaction removed nothing it needed)
  expect(x('x1')?.title).toBe(lastTitle);
  if (c.bNote && c.activeRuns.some((r) => r.dev === 'B')) expect(x('x3')?.note).toBe(B_NOTE);
  // the silent device's changes are there – also on a record removed meanwhile without knowing them, and also when a third device
  // brought it back with a put that repeats the older value and compacted it past the silent device (R13-SR2-B1)
  if (c.cNote) expect(x('x2')?.note).toBe(C_NOTE);
  if (c.cMoveX2) expect(x('x2')?.columnId).toBe('c2');
  if (bRevived) expect(x('x2')?.title).toBe(B_TITLE_X2);
  if (removed && !c.cNote && !c.cMoveX2 && !bRevived) expect(x('x2')).toBeUndefined();
  if (c.cTitle) expect(x('x3')?.title).toBe(C_TITLE);
  if (c.cText) expect(data.documents.find((d) => d.id === 'd1')?.markdown).toBe(C_TEXT);
  stats.cases++;
  if (c.days === 7 || c.days === 30 || c.days === 100) stats.days[String(c.days) as '7' | '30' | '100']++;
  if (c.days > 90) stats.days.over90++;
  if (compactedHere) stats.compacted++;
  if (c.days > 95 && beyondSilent) stats.compactedPastSilent++;
  if (c.restart) stats.restart++;
  if (c.update) stats.update++;
  if (removed && c.cNote) stats.revived++;
  if (bRevived && (c.cNote || c.cMoveX2)) {
    stats.revivedByThird++;
    if (c.days > 95 && c.bCompacts && B.results.some((r) => r.compacted > 0)) stats.revivedByThirdCompactedPastSilent++;
  }
}

describe('requirement 5 long offline: property over three devices (store path, 2000 cases)', () => {
  it(
    'a device 7, 30 or 100 days (1 to 150) offline catches up without loss: compaction, clock beyond the drift limit (visible, then applied), restart, update, a removal meanwhile',
    async () => {
      await fc.assert(fc.asyncProperty(arbCase, runCase), { numRuns: RUNS, seed: SEED });
      console.info(`Anforderung 5 Statistik: ${JSON.stringify(stats)}`);
      expect(stats.days.over90).toBeGreaterThan(RUNS / 20);
      expect(stats.compacted).toBeGreaterThan(RUNS / 10);
      expect(stats.compactedPastSilent).toBeGreaterThan(RUNS / 20);
      expect(stats.future).toBeGreaterThan(RUNS / 10);
      expect(stats.revived).toBeGreaterThan(RUNS / 20);
      expect(stats.revivedByThird).toBeGreaterThan(RUNS / 20);
      expect(stats.revivedByThirdCompactedPastSilent).toBeGreaterThan(RUNS / 100);
    },
    300_000,
  );
});

// R13-SR2-B1 (Frühprüfung probe): C moves an item offline (day 1), B writes a note offline (day 2), A removes the item (day 3)
// without knowing either; B brings it back on day 4 (rule 3, a put that repeats column c1). Do A and B compact past the silent
// C (days 91 to 94), the put stands only in their snapshots – C's older move must still be written again over it (rule 4).
describe('R13-SR2-B1: a third device’s older field change against a revival put compacted past it', () => {
  const COLUMNS: Column[] = [COLUMN, COLUMN_2];
  const ITEM: Item = { id: 'x1', title: 'Laufen', columnId: 'c1', week: '2026-W45', sortKey: 'a0', createdAt: T0, updatedAt: T0 };
  const mapX = (d: SyncData, f: (i: Item) => Item): SyncData => mapItem(d, 'x1', f);

  async function scenario(compactPastSilent: boolean, silentDays: number) {
    const folder = new MemoryTransport();
    const A = new StoreDevice('dev-a', folder);
    const B = new StoreDevice('dev-b', folder);
    const C = new StoreDevice('dev-c', folder);
    const compact = { compactAboveBytes: 1 };
    A.edit(() => ({ ...emptySyncData(), columns: COLUMNS, items: [ITEM] }));
    await A.sync(T0 + MINUTE, compact);
    await B.sync(T0 + 2 * MINUTE);
    await C.sync(T0 + 3 * MINUTE);
    C.edit((d) => mapX(d, (i) => ({ ...i, columnId: 'c2', updatedAt: T0 + DAY })));
    B.edit((d) => mapX(d, (i) => ({ ...i, note: 'Knie', updatedAt: T0 + 2 * DAY })));
    A.edit((d) => ({ ...d, items: d.items.filter((i) => i.id !== 'x1') }));
    await A.sync(T0 + 3 * DAY, compact);
    const rb = await B.sync(T0 + 4 * DAY, compact);
    expect(rb.revived).toEqual([{ entity: 'item', id: 'x1' }]);
    await A.sync(T0 + 5 * DAY, compact);
    if (compactPastSilent) {
      for (const d of [91, 92, 93, 94]) {
        await A.sync(T0 + d * DAY, compact);
        await B.sync(T0 + d * DAY + MINUTE, compact);
      }
      // the put of B stands only in the snapshots now
      expect([...folder.logs.values()].every((text) => !text.trim())).toBe(true);
    }
    let t = T0 + silentDays * DAY;
    await C.sync(t);
    for (let round = 0; round < 3; round++) for (const d of [A, B, C]) await d.sync((t += MINUTE), compact);
    return [A, B, C].map((d) => d.data.items.find((i) => i.id === 'x1'));
  }

  it('without compaction (C back after 10 days): note and move both kept', async () => {
    for (const x of await scenario(false, 10)) expect(x && { note: x.note, columnId: x.columnId }).toEqual({ note: 'Knie', columnId: 'c2' });
  });

  it('A and B compact past the silent device (C back after 100 days): note and move both kept', async () => {
    for (const x of await scenario(true, 100)) expect(x && { note: x.note, columnId: x.columnId }).toEqual({ note: 'Knie', columnId: 'c2' });
  });
});
