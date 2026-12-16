// Concurrent notes and titles (r13-sr2 P-SR2-5, „Robins Woche“; concurrentTexts.ts): two or three devices write the note (and
// the title) of the same item, week item or series before one of them sees the others – after quiet every text stands exactly
// once in the note, every device alike, the note does not grow over further rounds; the younger title stays (≤ 120 characters,
// one line), every older one stands once as a line in the note. Counter-check: written one after the other (each reads first, then
// replaces on purpose) → no copy. Also: delays over the iCloud double, runs without an own snapshot, and the winning device
// vanishing (a new installation) before it reads a late version – then the smallest active device decides for it, also after
// compaction. Property over three devices on the store path (syncStoreDevice.ts), 2000 cases.
import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';

import { TITLE_MAX_CHARS } from '../../src/core/domain/limits';
import type { Column, Item, Recurrence } from '../../src/core/domain/types';
import { mergeNote, splitCopies, TITLE_COPY_PREFIX, titleCopyLine } from '../../src/core/sync/concurrentTexts';
import { unpackHlc } from '../../src/core/sync/hlc';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import { MemoryTransport, type SyncTransport } from '../../src/core/sync/transport';
import { ICLOUD_ADAPTER } from './syncAdapters';
import { dataText, StoreDevice } from './syncStoreDevice';

// the store-path devices import syncStore (as tests/unit/syncStore.test.ts does)
vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

const RUNS = Number(process.env.SR2_RUNS ?? 2000);
const SEED = Number(process.env.SR2_SEED ?? 13_2205_5);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('splitCopies and mergeNote', () => {
  it('a note splits into head and copy blocks; merging appends only what is not there yet, the youngest version first', () => {
    const note = mergeNote('Kopf', [
      { value: 'zwei', label: 'Gerät b, 2026-11-02 08:00 UTC' },
      { value: 'drei', label: 'Gerät c, 2026-11-02 07:00 UTC' },
    ]);
    expect(splitCopies(note)).toEqual({
      head: 'Kopf',
      blocks: [
        { label: 'Gerät b, 2026-11-02 08:00 UTC', body: 'zwei' },
        { label: 'Gerät c, 2026-11-02 07:00 UTC', body: 'drei' },
      ],
    });
    // a version that carries the same texts (another order, other labels) adds nothing
    expect(mergeNote(note, [{ value: mergeNote('drei', [{ value: 'Kopf', label: 'x' }, { value: 'zwei', label: 'y' }]), label: 'z' }])).toBe(note);
    // an empty note takes the first text as its head
    expect(mergeNote('', [{ value: 'nur das', label: 'l' }])).toBe('nur das');
  });

  it('an older title goes into the head of the note as one line, once', () => {
    const line = titleCopyLine('Gerät a, 2026-11-02 08:00 UTC', 'Alt\nzwei');
    expect(line).toBe(`${TITLE_COPY_PREFIX}Gerät a, 2026-11-02 08:00 UTC: Alt zwei`);
    const note = mergeNote('Kopf', [{ value: 'zwei', label: 'b' }], [line]);
    expect(splitCopies(note).head).toBe(`Kopf\n${line}`);
    expect(mergeNote(note, [], [line])).toBe(note);
  });
});

type Dev = 'A' | 'B' | 'C';
type Target = 'item' | 'weekItem' | 'series';
const IDS: Record<Dev, string> = { A: 'dev-a', B: 'dev-b', C: 'dev-c' };

const arbCase = fc.record({
  target: fc.constantFrom<Target>('item', 'weekItem', 'series'),
  writers: fc.shuffledSubarray<Dev>(['A', 'B', 'C'], { minLength: 2 }),
  titles: fc.boolean(),
  initialNote: fc.boolean(),
  sequential: fc.boolean(),
  // minutes after the start at which each writer edits (concurrent: all before the first upload)
  editAt: fc.tuple(fc.integer({ min: 0, max: 120 }), fc.integer({ min: 0, max: 120 }), fc.integer({ min: 0, max: 120 })),
  // seconds between runs (the iCloud double delivers up to 10 s late)
  gaps: fc.array(fc.integer({ min: 1, max: 40 }), { minLength: 30, maxLength: 30 }),
  noSnapshot: fc.array(fc.boolean(), { minLength: 30, maxLength: 30 }),
  rounds: fc.integer({ min: 1, max: 4 }),
  delayed: fc.boolean(),
  vanish: fc.boolean(),
});
type Case = typeof arbCase extends fc.Arbitrary<infer C> ? C : never;

const stats = { cases: 0, concurrent: 0, sequential: 0, three: 0, titles: 0, delayed: 0, vanished: 0, vanishedCompacted: 0, copies: 0, byTarget: { item: 0, weekItem: 0, series: 0 } };

export async function runCase(c: Case): Promise<void> {
  const vanish = c.vanish && !c.sequential;
  const bed = c.delayed ? await ICLOUD_ADAPTER.create() : undefined;
  const memory = new MemoryTransport();
  const transportOf = (d: Dev): SyncTransport => (bed ? bed.device(IDS[d]) : memory);
  let t = bed ? bed.now() : Date.UTC(2026, 10, 2, 8, 0, 0);
  const T0 = t;
  const advance = async (ms: number) => {
    t += ms;
    if (bed) await bed.wait(ms);
  };
  const devices: Record<Dev, StoreDevice> = { A: new StoreDevice(IDS.A, transportOf('A')), B: new StoreDevice(IDS.B, transportOf('B')), C: new StoreDevice(IDS.C, transportOf('C')) };
  const column: Column = { id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: T0, updatedAt: T0 };
  const note0 = c.initialNote ? 'Anfang der Notiz' : undefined;
  const series: Recurrence = { id: 'r1', seriesId: 'r1', title: 'Laufen', columnId: 'c1', unit: 'week', every: 1, weekdays: [3], from: '2026-11-02', createdAt: T0, updatedAt: T0, ...(note0 ? { note: note0 } : {}) };
  const item: Item = { id: 'x1', title: 'Laufen', columnId: 'c1', week: '2026-W45', sortKey: 'a0', createdAt: T0, updatedAt: T0, ...(note0 ? { note: note0 } : {}) };
  const weekItem: Item = { ...item, id: 'r1~2026-W45', recurrenceId: 'r1', date: '2026-11-04' };
  const seed: SyncData = { ...emptySyncData(), columns: [column], recurrences: [series], items: [c.target === 'weekItem' ? weekItem : item] };
  const id = c.target === 'weekItem' ? weekItem.id : 'x1';
  const rows = (d: SyncData) => (c.target === 'series' ? d.recurrences ?? [] : d.items) as (Item | Recurrence)[];
  const find = (d: SyncData) => rows(d).find((r) => r.id === (c.target === 'series' ? 'r1' : id));
  const withTitles = c.titles && c.target !== 'weekItem';
  const noteOf = (w: Dev) => `Notiz von ${w} «${w}-${c.editAt[0]}»`;
  const titleOf = (w: Dev) => `Titel ${w} «${w}»`;

  let k = 0;
  const titles: string[] = [];
  const sync = async (d: Dev, options: { compact?: boolean } = {}) => {
    await advance(c.gaps[k % c.gaps.length] * 1000);
    // a run without own snapshot never compacts (P-SU2-1: only lines in a written own snapshot) – the double drops the write only
    const noSnapshot = c.noSnapshot[k++ % c.noSnapshot.length] && !options.compact;
    const r = await devices[d].sync(t, { ...(noSnapshot ? { noSnapshot: true } : {}), ...(options.compact ? { compactAboveBytes: 1 } : {}) });
    // guard: no device ever writes a title over 120 characters or with a line break
    for (const row of [...devices[d].data.items, ...(devices[d].data.recurrences ?? [])]) {
      expect([...row.title].length, `${d}: ${row.title}`).toBeLessThanOrEqual(TITLE_MAX_CHARS);
      expect(row.title).not.toMatch(/[\r\n]/);
      titles.push(row.title);
    }
    expect(r.invalid, `${d} invalid`).toEqual([]);
    if (process.env.SR2_DEBUG) console.info(`${d} t+${Math.round((t - T0) / 1000)}s appended ${r.appended} note ${JSON.stringify(find(devices[d].data)?.note)} title ${find(devices[d].data)?.title}`);
    return r;
  };
  const edit = (w: Dev, at: number) =>
    devices[w].edit((d) => {
      const change = (r: Item | Recurrence) => ({ ...r, note: noteOf(w), ...(withTitles ? { title: titleOf(w) } : {}), updatedAt: at });
      return c.target === 'series' ? { ...d, recurrences: (d.recurrences ?? []).map((r) => (r.id === 'r1' ? (change(r) as Recurrence) : r)) } : { ...d, items: d.items.map((i) => (i.id === id ? (change(i) as Item) : i)) };
    });

  devices.A.edit(() => seed);
  await sync('A');
  await sync('B');
  await sync('C');
  if (bed) {
    await bed.settle();
    for (const d of ['A', 'B', 'C'] as const) await sync(d);
  }
  for (const d of ['A', 'B', 'C'] as const) expect(find(devices[d].data), `${d} has the record`).toBeDefined();

  let gone: Dev | undefined;
  if (c.sequential) {
    // counter-check: each writer reads first, then replaces on purpose (also in a run without own snapshot)
    for (const w of c.writers) {
      await sync(w);
      if (bed) {
        await bed.settle();
        await sync(w);
      }
      edit(w, t + 1);
      await sync(w);
      if (bed) await bed.settle();
    }
    // a quiet day: the last writer idle – the smallest active device decides for it and must see that it had read the others
    if (c.vanish) await advance(25 * HOUR);
  } else {
    // all write before one of them sees the others
    const start = t;
    c.writers.forEach((w, i) => edit(w, start + c.editAt[i] * MINUTE));
    await advance(2 * HOUR);
    const late = c.writers[c.writers.length - 1];
    for (const w of c.writers.slice(0, vanish ? -1 : undefined)) await sync(w);
    if (vanish) {
      // the winner so far vanishes (a new installation, a new id) before it reads the late version
      for (const w of c.writers.slice(0, -1)) await sync(w);
      if (bed) await bed.settle();
      for (const w of c.writers.slice(0, -1)) await sync(w);
      const last = devices[c.writers[0]].results[devices[c.writers[0]].results.length - 1];
      const table = c.target === 'series' ? last.state.tables.recurrence : last.state.tables.item;
      const winner = table.get(c.target === 'series' ? 'r1' : id)?.fields.note?.hlc;
      const node = winner === undefined ? undefined : unpackHlc(winner)?.node;
      gone = (Object.keys(IDS) as Dev[]).find((d) => IDS[d] === node);
      if (gone === late) gone = undefined;
      await sync(late);
    }
  }
  const live = (['A', 'B', 'C'] as const).filter((d) => d !== gone);
  // quiet: every device until nothing changes; with a vanished winner past WINNER_IDLE_MS, then past the compaction wait
  if (gone) {
    await advance(25 * HOUR);
    stats.vanished++;
  }
  for (let round = 0; round < c.rounds + 2; round++) {
    if (bed) await bed.settle();
    for (const d of live) await sync(d);
  }
  if (gone) {
    await advance(95 * DAY);
    for (let round = 0; round < 3; round++) {
      if (bed) await bed.settle();
      for (const d of live) await sync(d, { compact: true });
    }
    if (live.some((d) => devices[d].results.some((r) => r.compacted > 0))) stats.vanishedCompacted++;
  }
  if (bed) await bed.settle();
  for (const d of live) await sync(d);
  for (const d of live) {
    const last = devices[d].results[devices[d].results.length - 1];
    expect(last.appended, `${d} quiet`).toBe(0);
    expect(last.quarantine).toEqual([]);
  }

  const finals = live.map((d) => dataText(devices[d].data));
  for (const f of finals) expect(f).toBe(finals[0]);
  const row = find(devices[live[0]].data);
  expect(row).toBeDefined();
  const note = row!.note ?? '';
  const count = (text: string) => note.split(text).length - 1;
  if (c.sequential) {
    const lastWriter = c.writers[c.writers.length - 1];
    expect(note).toBe(noteOf(lastWriter));
    if (withTitles) expect(row!.title).toBe(titleOf(lastWriter));
    for (const d of live) for (const r of devices[d].results) expect(r.conflicts).toEqual([]);
    stats.sequential++;
  } else {
    for (const w of c.writers) expect(count(`«${w}-${c.editAt[0]}»`), `note of ${w} once in:\n${note}`).toBe(1);
    if (note0) expect(count(note0)).toBe(0);
    if (withTitles) {
      const final = row!.title;
      expect(c.writers.map(titleOf)).toContain(final);
      for (const w of c.writers) {
        const lines = note.split('\n').filter((l) => l.startsWith(TITLE_COPY_PREFIX) && l.endsWith(`: ${titleOf(w)}`));
        expect(lines, `older title of ${w} once in:\n${note}`).toHaveLength(titleOf(w) === final ? 0 : 1);
      }
      stats.titles++;
    }
    stats.concurrent++;
    if (c.writers.length === 3) stats.three++;
    if (splitCopies(note).blocks.length) stats.copies++;
  }
  // the note does not grow over further rounds
  for (const d of live) await sync(d);
  expect(find(devices[live[0]].data)?.note ?? '').toBe(note);
  stats.cases++;
  stats.byTarget[c.target]++;
  if (c.delayed) stats.delayed++;
}

describe('P-SR2-5 concurrent notes and titles: property over three devices (store path, 2000 cases)', () => {
  it(
    'every text exactly once in the note after quiet, every device alike, no growth; the younger title stays, the older ones as lines in the note; one after the other → no copy',
    async () => {
      await fc.assert(fc.asyncProperty(arbCase, runCase), { numRuns: RUNS, seed: SEED });
      console.info(`P-SR2-5 Statistik: ${JSON.stringify(stats)}`);
      expect(stats.concurrent).toBeGreaterThan(RUNS / 4);
      expect(stats.sequential).toBeGreaterThan(RUNS / 4);
      expect(stats.three).toBeGreaterThan(RUNS / 10);
      expect(stats.titles).toBeGreaterThan(RUNS / 10);
      expect(stats.delayed).toBeGreaterThan(RUNS / 4);
      expect(stats.vanished).toBeGreaterThan(RUNS / 20);
      expect(stats.vanishedCompacted).toBeGreaterThan(RUNS / 40);
    },
    600_000,
  );
});
