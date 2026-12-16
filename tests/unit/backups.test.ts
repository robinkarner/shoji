// Daily backups in parts (r13-k3, Auftrag runde13-kleinpaket Paket K3 on runde12-los-e Paket 23b; early check (b) and (c)):
// - parts and putting them together: the parts of the raw tables give back exactly backupBundleFromTables, and the result goes
//   through the import check (parseExportBundle) – also for a run that paused for an input in the middle;
// - the mark: same data, same mark; a change of the data changes it, flags and the undo log do not;
// - a missing, changed or broken part throws (nothing is put together from a half backup);
// - the rotation (seven daily, three event backups, three before a lift – old and new form side by side), only after the head is
//   written; a run cut off leaves no listed backup, and the next run removes its parts; a held backup (being restored) never goes
//   (R13-K3-B4);
// - the trigger with vi.setSystemTime: due once a day, not when the data are unchanged since the newest backup;
// - the scheduler: the first step REST_MS after the start, an input pauses the run until the next rest (fake timers);
// - the web store over fake-indexeddb (version 1 → 2 of `boardy-backups` only, the old records stay readable and get their head)
//   and the paged snapshot of the tables (tables.web.ts).
// Main build of K3:
// - event backups of unchanged data write nothing and name the backup that holds the same data; `force` writes;
// - before the head: missing parts (another tab's run took them, R13-K3-B3) → no head, an error; today's daily written meanwhile
//   elsewhere → skipped; parts without a head go only when their run is an hour old;
// - the native snapshot page by page (core pagedSnapshot.ts, R13-K3-B2): one step per page, read again after a write in between,
//   after three such reads once in a single step.

import { Dexie } from 'dexie';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type BackupMeta, type BackupRecord, backupBundleFromTables, backupsBeyond, BUNDLE_LIST_OF_TABLE, rawTableCounts } from '../../src/core/store/backup';
import { type BackupRunPorts, createBackupScheduler, REST_MS, runBackup, type SchedulerHost, SLOT_MS } from '../../src/core/store/backupRun';
import {
  assembleBackup,
  BACKUPS_KEPT,
  backupFileName,
  backupMark,
  backupsToRemove,
  dailyBackupDue,
  newestMarked,
  ORPHAN_MIN_AGE_MS,
  orphanMayGo,
  PART_ROWS_MAX,
  partHash,
  partRowsOf,
  partText,
  planBackupParts,
  SEGMENT_CHARS,
  textSegments,
  unchangedSinceLast,
} from '../../src/core/store/backups';
import { createDb } from '../../src/core/store/db';
import { type PagedSource, readPagedSnapshot, ROWID_KEY, SNAPSHOT_ATTEMPTS } from '../../src/core/store/pagedSnapshot';
import { parseExportBundle } from '../../src/core/store/repository';
import { buildSeed, DEFAULT_SEED } from '../../src/core/store/seed';
import { sha256Hex } from '../../src/core/sync/sha256';
import { todayLocal } from '../../src/core/domain/isoWeek';
import { dailyBackupMode } from '../../src/dev/backupSwitch';
import { createBackupStore } from '../../src/platform/backups/backups.web';
import { readBackupTables } from '../../src/platform/backups/tables.web';
import type { BackupStore } from '../../src/platform/backups/types';

const T0 = new Date(2026, 9, 9, 10, 0, 0).getTime();
let n = 0;

/** The raw tables of a realistic data set: the seed (with documents) as stored rows, settings rows with flags, an undo log. */
function seedTables(change?: (t: Record<string, Record<string, unknown>[]>) => void): Record<string, Record<string, unknown>[]> {
  const seed = buildSeed({ ...DEFAULT_SEED, weeks: 6, currentWeek: '2026-W41', now: T0, docs: 45 }) as unknown as Record<string, Record<string, unknown>[]>;
  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const [table, key] of Object.entries(BUNDLE_LIST_OF_TABLE)) tables[table] = (seed[key] ?? []).map((r) => ({ ...r }));
  tables.settings = [
    { key: 'settings', value: JSON.stringify({ hideDone: true }) },
    { key: 'seeded', value: String(T0) },
    { key: 'sync.deviceId', value: 'dev-a' },
  ];
  tables.undo_log = Array.from({ length: 12 }, (_, i) => ({ seq: i + 1, id: `u${i}`, at: T0 + i, label: 'Verschoben', patches: '{"patches":[]}' }));
  change?.(tables);
  return tables;
}

/** A store in memory with the BackupStore surface (calls recorded in order). */
function memoryStore(): BackupStore & { heads: Map<string, BackupMeta>; parts: Map<string, string[]>; calls: string[] } {
  const heads = new Map<string, BackupMeta>();
  const parts = new Map<string, string[]>();
  const whole = new Map<string, BackupRecord>();
  const calls: string[] = [];
  return {
    heads,
    parts,
    calls,
    async write(record) {
      whole.set(record.id, record);
      const { json: _json, ...meta } = record;
      heads.set(record.id, meta);
    },
    async list() {
      return [...heads.values()].sort((a, b) => b.at - a.at);
    },
    async read(id) {
      const head = heads.get(id);
      if (!head) return undefined;
      if (!head.parts) return whole.get(id);
      return { ...head, json: JSON.stringify(assembleBackup(head, parts.get(id) ?? [])) };
    },
    async remove(id) {
      calls.push(`remove:${id}`);
      heads.delete(id);
      parts.delete(id);
      whole.delete(id);
    },
    async writePart(id, i, text) {
      calls.push(`part:${i}`);
      const list = parts.get(id) ?? [];
      list[i] = text;
      parts.set(id, list);
    },
    async writeHead(head) {
      calls.push('head');
      heads.set(head.id, head);
    },
    async removeOrphanParts(keep, now) {
      for (const id of [...parts.keys()]) if (id !== keep && !heads.has(id) && orphanMayGo(id, now)) parts.delete(id);
    },
    async countParts(id, count) {
      const list = parts.get(id) ?? [];
      return list.slice(0, count).filter((t) => typeof t === 'string').length;
    },
  };
}

/** Ports over a store; time from the (fake) system clock, slices from `slice` (default: at once). */
function ports(store: BackupStore, tables: () => Record<string, unknown[]>, over: Partial<BackupRunPorts> = {}): BackupRunPorts {
  return {
    readTables: async () => ({ version: 6, tables: tables() }),
    listBackups: () => store.list(),
    writePart: (id, i, t) => store.writePart(id, i, t),
    writeHead: (h) => store.writeHead(h),
    removeBackup: (id) => store.remove(id),
    removeOrphanParts: (k, at) => store.removeOrphanParts(k, at),
    countParts: (id, c) => store.countParts(id, c),
    slice: async () => undefined,
    now: () => Date.now(),
    today: () => todayLocal(new Date()),
    newId: () => `id${n++}`,
    ...over,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('r13-k3: parts, mark and putting a backup together', () => {
  it('the parts of the raw tables give back exactly backupBundleFromTables, and the import check reads the result', () => {
    const tables = seedTables();
    const plan = planBackupParts(tables);
    // items beyond 200 rows and documents beyond 20 make several parts; flags and the undo log have their own
    expect(plan.filter((p) => p.key === 'items').length).toBe(Math.ceil(tables.items.length / PART_ROWS_MAX));
    expect(plan.filter((p) => p.key === 'documents').length).toBe(Math.ceil(tables.documents.length / partRowsOf('documents')));
    expect(plan.every((p) => p.rows.length <= partRowsOf(p.key))).toBe(true);
    const texts = plan.map((p) => partText(p.rows));
    const head: BackupMeta = {
      id: 'b',
      kind: 'taeglich',
      name: 'taeglich',
      at: T0,
      fromVersion: 6,
      toVersion: 6,
      counts: rawTableCounts(tables),
      parts: plan.map((p, i) => ({ key: p.key, rows: p.rows.length, chars: texts[i].length, hash: partHash(texts[i]) })),
    };
    const bundle = assembleBackup(head, texts);
    expect(bundle).toEqual(backupBundleFromTables(tables, 6, T0));
    const parsed = parseExportBundle(JSON.stringify(bundle));
    expect(parsed.items.length).toBe(tables.items.length);
    expect(parsed.documents.length).toBe(tables.documents.length);
    expect(bundle.flags).toEqual({ seeded: String(T0), 'sync.deviceId': 'dev-a' });
    expect(bundle.undoLog.length).toBe(12);
  });

  it('the mark: the same data the same mark; a change of an item changes it; flags and the undo log do not', () => {
    const markOf = (tables: Record<string, unknown[]>) => backupMark(planBackupParts(tables).map((p) => ({ key: p.key, hash: partHash(partText(p.rows)) })));
    const base = markOf(seedTables());
    expect(markOf(seedTables())).toBe(base);
    expect(markOf(seedTables((t) => (t.items[3].title = 'Anders')))).not.toBe(base);
    expect(markOf(seedTables((t) => t.settings.push({ key: 'sync.hlc', value: 'x' })))).toBe(base);
    expect(markOf(seedTables((t) => t.undo_log.pop()))).toBe(base);
    expect(markOf(seedTables((t) => (t.settings[0].value = JSON.stringify({ hideDone: false }))))).not.toBe(base);
  });

  it('a missing, changed or broken part throws – nothing comes from a half backup', () => {
    const tables = seedTables();
    const plan = planBackupParts(tables);
    const texts = plan.map((p) => partText(p.rows));
    const head = { id: 'b', kind: 'taeglich', name: 'taeglich', at: T0, fromVersion: 6, toVersion: 6, counts: {}, parts: plan.map((p, i) => ({ key: p.key, rows: p.rows.length, chars: texts[i].length, hash: partHash(texts[i]) })) } satisfies BackupMeta;
    expect(() => assembleBackup(head, texts.slice(1))).toThrow(/unvollständig/);
    const changed = [...texts];
    changed[2] = changed[2].replace('"', ' "');
    expect(() => assembleBackup(head, changed)).toThrow(/Teil 3 .* weicht ab/);
    const broken = [...texts];
    broken[0] = '[{';
    const headBroken = { ...head, parts: head.parts.map((p, i) => (i === 0 ? { ...p, hash: partHash('[{') } : p)) };
    expect(() => assembleBackup(headBroken, broken)).toThrow(/nicht lesbar/);
    expect(() => assembleBackup({ ...head, parts: undefined }, texts)).toThrow(/nicht aus Teilen/);
  });

  it('a large part is hashed in slices of SEGMENT_CHARS that never split a surrogate pair; the hash equals the run’s', async () => {
    const big = 'x'.repeat(SEGMENT_CHARS - 1) + '😀' + 'y'.repeat(SEGMENT_CHARS + 10);
    const segs = textSegments(big);
    expect(segs.join('')).toBe(big);
    expect(segs[0].length).toBe(SEGMENT_CHARS - 1); // the pair goes whole into the second slice
    expect(segs.every((s) => s.length <= SEGMENT_CHARS)).toBe(true);
    expect(textSegments('abc')).toEqual(['abc']);
    expect(partHash('abc')).toBe(sha256Hex('abc'));
    // a document with a long text: the run hashes it in several steps and the head names the same hash
    const store = memoryStore();
    const tables = seedTables((t) => (t.documents[0].markdown = big));
    const r = await runBackup(ports(store, () => tables), { kind: 'ereignis', event: 'vor-import' });
    expect(r.kind).toBe('written');
    const head = r.kind === 'written' ? r.head : undefined;
    const docsPart = head?.parts?.findIndex((p) => p.key === 'documents') ?? -1;
    expect(head?.parts?.[docsPart].hash).toBe(partHash(store.parts.get(head!.id)![docsPart]));
    expect(head?.parts?.[docsPart].chars).toBeGreaterThan(2 * SEGMENT_CHARS);
  });
});

describe('r13-k3: rotation, file name, trigger', () => {
  const meta = (id: string, kind: BackupMeta['kind'], at: number, extra: Partial<BackupMeta> = {}): BackupMeta => ({ id, kind, name: kind, at, fromVersion: 6, toVersion: 6, counts: {}, ...extra });

  it('seven daily, the last three event backups, the last three before a lift – old (whole) and new (parts) form side by side', () => {
    const list: BackupMeta[] = [
      ...Array.from({ length: 9 }, (_, i) => meta(`t${i}`, 'taeglich', 100 + i, { parts: [], mark: 'm' })),
      ...Array.from({ length: 5 }, (_, i) => meta(`e${i}`, 'ereignis', 200 + i, { parts: [] })),
      ...Array.from({ length: 4 }, (_, i) => meta(`h${i}`, 'vor-hebung', 300 + i)), // whole records (no parts)
    ];
    expect(BACKUPS_KEPT).toEqual({ taeglich: 7, ereignis: 3, 'vor-hebung': 3 });
    expect(backupsToRemove(list).sort()).toEqual(['e0', 'e1', 'h0', 't0', 't1']);
    // the gate's own rotation reads the same mixed list by kind
    expect(backupsBeyond(list, 'vor-hebung', 3)).toEqual(['h0']);
    // a kind a newer app may know is never removed here
    expect(backupsToRemove([...list, meta('z', 'neu' as BackupMeta['kind'], 1)])).not.toContain('z');
  });

  it('file name shoji-<datum>-<grund>.json (r13-sn1)', () => {
    expect(backupFileName({ at: T0, name: 'taeglich', date: '2026-11-01' })).toBe('shoji-2026-11-01-taeglich.json');
    expect(backupFileName({ at: T0, name: 'vor-hebung-v5-v6' })).toBe(`shoji-${todayLocal(new Date(T0))}-vor-hebung-v5-v6.json`);
  });

  it('due once a day; not when unchanged since the newest backup with a mark (any kind)', () => {
    const list = [meta('a', 'taeglich', 1, { date: '2026-10-31', mark: 'M1' }), meta('b', 'ereignis', 2, { date: '2026-11-01', mark: 'M2' }), meta('c', 'vor-hebung', 3)];
    expect(dailyBackupDue('2026-11-01', list)).toBe(true);
    expect(dailyBackupDue('2026-10-31', list)).toBe(false);
    expect(dailyBackupDue('2026-10-30', list)).toBe(false); // a clock set back
    expect(unchangedSinceLast('M2', list)).toBe(true);
    expect(unchangedSinceLast('M1', list)).toBe(false);
    expect(unchangedSinceLast('M1', [])).toBe(false);
  });

  it('trigger over days with vi.setSystemTime: written, not due the same day, skipped while unchanged, written after a change', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const store = memoryStore();
    let tables = seedTables();
    const daily = () => runBackup(ports(store, () => tables), { kind: 'taeglich' });
    vi.setSystemTime(new Date(2026, 10, 1, 8, 0));
    expect((await daily()).kind).toBe('written');
    vi.setSystemTime(new Date(2026, 10, 1, 23, 59));
    expect(await daily()).toMatchObject({ kind: 'skipped', reason: 'not-due' });
    vi.setSystemTime(new Date(2026, 10, 2, 0, 1));
    expect(await daily()).toMatchObject({ kind: 'skipped', reason: 'unchanged' });
    tables = seedTables((t) => (t.items[0].title = 'Neu'));
    const r = await daily();
    expect(r.kind).toBe('written');
    expect(r.kind === 'written' && r.head.date).toBe('2026-11-02');
    // the measuring run's force: written although one of today exists
    expect((await runBackup(ports(store, () => tables), { kind: 'taeglich', force: true })).kind).toBe('written');
    expect([...store.heads.values()].filter((h) => h.kind === 'taeglich')).toHaveLength(3);
  });

  it('the rotation removes only after the head; a failing head removes nothing; eight daily → the oldest goes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const store = memoryStore();
    let day = 1;
    const tables = () => seedTables((t) => (t.items[0].title = `Tag ${day}`));
    for (; day <= 7; day++) {
      vi.setSystemTime(new Date(2026, 10, day, 9, 0));
      expect((await runBackup(ports(store, tables), { kind: 'taeglich' })).kind).toBe('written');
    }
    const oldest = [...store.heads.values()].sort((a, b) => a.at - b.at)[0].id;
    // the eighth: its head fails → no removal, the seven stay
    vi.setSystemTime(new Date(2026, 10, 8, 9, 0));
    store.calls.length = 0;
    await expect(runBackup(ports(store, tables, { writeHead: async () => Promise.reject(new Error('voll')) }), { kind: 'taeglich' })).rejects.toThrow('voll');
    expect(store.calls.some((c) => c.startsWith('remove'))).toBe(false);
    expect([...store.heads.values()]).toHaveLength(7);
    // written: the head before any removal, then the oldest goes
    store.calls.length = 0;
    const r = await runBackup(ports(store, tables), { kind: 'taeglich' });
    expect(r).toMatchObject({ kind: 'written', removed: [oldest] });
    expect(store.calls.indexOf('head')).toBeLessThan(store.calls.indexOf(`remove:${oldest}`));
    expect(store.calls.filter((c) => c.startsWith('part')).length).toBe(r.kind === 'written' ? r.head.parts!.length : -1);
    expect(store.calls.indexOf('head')).toBeGreaterThan(store.calls.lastIndexOf(`part:${(r.kind === 'written' ? r.head.parts!.length : 0) - 1}`));
    expect([...store.heads.values()].filter((h) => h.kind === 'taeglich')).toHaveLength(7);
  });

  it('R13-K3-B4: a held backup never goes – the oldest of three event backups (being restored) stays through the backup before; released, it rotates', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const store = memoryStore();
    const at = (min: number) => vi.setSystemTime(T0 + min * 60_000);
    const event = async (min: number, title: string, kept: string[] = []) => {
      at(min);
      const r = await runBackup(ports(store, () => seedTables((t) => (t.items[0].title = title)), { kept: () => kept }), { kind: 'ereignis', event: 'von-hand' });
      if (r.kind !== 'written') throw new Error(r.kind);
      return r;
    };
    const oldest = (await event(1, 'eins')).head.id;
    await event(2, 'zwei');
    const third = (await event(3, 'drei')).head.id;
    // the backup before restoring the oldest: without the hold it would push the oldest out
    const before = await event(4, 'vier', [oldest]);
    expect(before.removed).toEqual([]);
    expect([...store.heads.keys()]).toContain(oldest);
    expect([...store.heads.values()].filter((h) => h.kind === 'ereignis')).toHaveLength(4);
    // still held: the others rotate as without it (the second oldest goes, not the held one)
    const next = await event(5, 'fünf', [oldest]);
    expect(next.removed).toHaveLength(1);
    expect(next.removed).not.toContain(oldest);
    expect([...store.heads.keys()]).toEqual(expect.arrayContaining([oldest, third]));
    // released: the next backup of its kind takes it out (with the extra one beyond the three); three again
    const free = await event(6, 'sechs');
    expect([...free.removed].sort()).toEqual([oldest, third].sort());
    expect([...store.heads.values()].filter((h) => h.kind === 'ereignis')).toHaveLength(3);
    // the pure rule: a kept id is never in the list to remove, the others are as without it
    const list = [...Array(5).keys()].map((i) => ({ id: `e${i}`, kind: 'ereignis' as const, at: T0 - i }));
    expect(backupsToRemove(list)).toEqual(['e3', 'e4']);
    expect(backupsToRemove(list, new Set(['e4']))).toEqual(['e3']);
    expect(backupsToRemove(list, new Set(['e1']))).toEqual(['e3', 'e4']);
  });

  it('a run cut off before its head leaves no listed backup; a run an hour later removes its parts (not one at once: R13-K3-B3)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0);
    const store = memoryStore();
    // cut after the second part is written
    const cut = await runBackup(ports(store, () => seedTables(), { cancelled: () => store.calls.filter((c) => c.startsWith('part')).length >= 2 }), { kind: 'ereignis', event: 'vor-loeschen' });
    expect(cut.kind).toBe('cancelled');
    expect(await store.list()).toHaveLength(0);
    expect(store.parts.size).toBe(1); // parts without a head
    const [orphan] = [...store.parts.keys()];
    // at once (another tab's run may still be writing): its parts stay
    vi.setSystemTime(T0 + ORPHAN_MIN_AGE_MS - 1000);
    const soon = await runBackup(ports(store, () => seedTables()), { kind: 'ereignis', event: 'vor-loeschen' });
    expect(soon.kind).toBe('written');
    expect(store.parts.has(orphan)).toBe(true);
    vi.setSystemTime(T0 + ORPHAN_MIN_AGE_MS + 1000);
    const next = await runBackup(ports(store, () => seedTables((t) => (t.items[0].title = 'später'))), { kind: 'ereignis', event: 'vor-loeschen' });
    expect(next.kind).toBe('written');
    expect(store.parts.has(orphan)).toBe(false);
    expect([...store.parts.keys()].sort()).toEqual([soon.kind === 'written' ? soon.head.id : '', next.kind === 'written' ? next.head.id : ''].sort());
  });
});

/** A host on fake timers: time = Date.now() of the fake clock, waits with setTimeout, idle one timer turn later. */
function fakeHost(): SchedulerHost {
  return { now: () => Date.now(), wait: (ms) => new Promise((r) => setTimeout(r, ms)), idle: () => new Promise((r) => setTimeout(r, 1)) };
}

describe('r13-k3: the scheduler – after REST_MS without input, paused by an input (early check (b))', () => {
  it('the first step REST_MS after the start; an input in the middle pauses until the next rest; the backup is complete', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 1, 9, 0));
    const store = memoryStore();
    const scheduler = createBackupScheduler(fakeHost(), REST_MS);
    const tables = seedTables();
    let done = false;
    const run = runBackup(ports(store, () => tables, { slice: () => scheduler.slice() }), { kind: 'taeglich' }).then((r) => {
      done = true;
      return r;
    });
    await vi.advanceTimersByTimeAsync(REST_MS - 10);
    expect(scheduler.stats().steps).toHaveLength(0); // nothing before REST_MS
    await vi.advanceTimersByTimeAsync(40);
    expect(scheduler.stats().steps.length).toBeGreaterThan(0);
    // an input: the run stops at its next step and waits the whole rest again
    scheduler.noteInput();
    const before = scheduler.stats().steps.length;
    await vi.advanceTimersByTimeAsync(REST_MS - 50);
    expect(scheduler.stats().steps.length).toBeLessThanOrEqual(before + 1);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(REST_MS * 4);
    const r = await run;
    expect(r.kind).toBe('written');
    expect(scheduler.stats().pauses).toBe(1);
    // complete after the pause: put together and through the import check, equal to the bundle of the tables
    const record = await store.read(r.kind === 'written' ? r.head.id : '');
    const bundle = JSON.parse(record!.json) as unknown;
    expect(bundle).toEqual(JSON.parse(JSON.stringify({ ...backupBundleFromTables(tables, 6, record!.at) })));
    expect(parseExportBundle(record!.json).items.length).toBe(tables.items.length);
  });

  it('within one idle period further steps follow without a new idle callback, at most SLOT_MS; an input ends the period', async () => {
    let clock = 0;
    let idles = 0;
    const host: SchedulerHost = { now: () => clock, wait: async (ms) => void (clock += ms), idle: async () => (idles++, { timeRemaining: () => 40 }) };
    const scheduler = createBackupScheduler(host, 0);
    await scheduler.slice();
    expect(idles).toBe(1);
    for (let i = 0; i < 5; i++) {
      clock += 1; // a step of 1 ms
      await scheduler.slice();
    }
    expect(idles).toBe(1); // 6 ms of work: the same period
    clock += SLOT_MS;
    await scheduler.slice();
    expect(idles).toBe(2); // beyond SLOT_MS: a new idle callback
    const resting = createBackupScheduler(host, REST_MS);
    clock += REST_MS;
    await resting.slice();
    resting.noteInput();
    const before = idles;
    await resting.slice(); // the input ends the period: rest first, then a new idle callback
    expect(idles).toBe(before + 1);
    expect(resting.stats().pauses).toBe(1);
  });

  it('restMs 0 (an event backup): no waiting for rest, in tasks of its own (soon) – never waits for idle time', async () => {
    vi.useFakeTimers();
    let idles = 0;
    let soons = 0;
    const host: SchedulerHost = {
      ...fakeHost(),
      idle: () => new Promise((r) => void (idles++, setTimeout(r, 1000))), // a page never idle: every callback at its timeout
      soon: () => new Promise((r) => void (soons++, setTimeout(() => r({ timeRemaining: () => 0 }), 0))),
    };
    const scheduler = createBackupScheduler(host, 0);
    scheduler.noteInput();
    for (let i = 0; i < 3; i++) {
      const p = scheduler.slice();
      await vi.advanceTimersByTimeAsync(1);
      await p;
    }
    scheduler.finish();
    expect(scheduler.stats()).toMatchObject({ pauses: 0 });
    expect(scheduler.stats().steps).toHaveLength(3);
    expect([idles, soons]).toEqual([0, 3]);
    // the daily backup (restMs > 0) still waits for idle time
    const daily = createBackupScheduler(host, REST_MS);
    const p = daily.slice();
    await vi.advanceTimersByTimeAsync(REST_MS + 1000);
    await p;
    expect([idles, soons]).toEqual([1, 3]);
  });

  it('the switch: false/aus off, true/an on, jeder-start, absent = on (not set)', () => {
    expect(dailyBackupMode({})).toEqual({ mode: 'an', set: false });
    expect(dailyBackupMode({ __APP_DAILY_BACKUP__: false })).toEqual({ mode: 'aus', set: true });
    expect(dailyBackupMode({ __APP_DAILY_BACKUP__: 'aus' })).toEqual({ mode: 'aus', set: true });
    expect(dailyBackupMode({ __APP_DAILY_BACKUP__: true })).toEqual({ mode: 'an', set: true });
    expect(dailyBackupMode({ __APP_DAILY_BACKUP__: 'jeder-start' })).toEqual({ mode: 'jeder-start', set: true });
  });
});

describe('r13-k3: web store version 2 and the paged snapshot (early check (c))', () => {
  it('a version-1 store with a backup before a lift: opened as version 2 it lists the old backup (head made once), reads it whole', async () => {
    const name = `backups-v1-${n++}`;
    const old = new Dexie(name);
    old.version(1).stores({ backups: 'id, at' });
    const record: BackupRecord = { id: 'vor-hebung-v5-v6-1-x', kind: 'vor-hebung', name: 'vor-hebung-v5-v6', at: 1, fromVersion: 5, toVersion: 6, counts: { items: 1 }, json: '{"version":1,"items":[]}' };
    await old.table('backups').put(record);
    old.close();
    const store = createBackupStore(name);
    const list = await store.list();
    expect(list).toEqual([{ ...record, json: undefined, size: record.json.length }].map(({ json: _j, ...m }) => m));
    expect((await store.read(record.id))?.json).toBe(record.json);
    // the old record is untouched in its store (an older app still reads it)
    const raw = new Dexie(name);
    await raw.open();
    expect(raw.verno).toBe(2);
    expect(await raw.table('backups').get(record.id)).toEqual(record);
    raw.close();
  });

  it('parts form: parts, then head; the list shows heads only; read puts it together; remove takes head and parts; orphans go', async () => {
    const store = createBackupStore(`backups-v2-${n++}`);
    const tables = seedTables();
    const r = await runBackup(ports(store, () => tables), { kind: 'taeglich' });
    expect(r.kind).toBe('written');
    const head = r.kind === 'written' ? r.head : undefined;
    const list = await store.list();
    expect(list.map((b) => b.id)).toEqual([head!.id]);
    expect(list[0]).not.toHaveProperty('json');
    expect(list[0].size).toBe(head!.parts!.reduce((s, p) => s + p.chars, 0));
    const bundle = parseExportBundle((await store.read(head!.id))!.json);
    expect(bundle.items.length).toBe(tables.items.length);
    // an orphan (parts without a head) is removed, the kept id stays
    await store.writePart('halb', 0, '[]');
    await store.writePart('laufend', 0, '[]');
    await store.removeOrphanParts('laufend', Date.now());
    await store.writeHead({ ...head!, id: 'laufend', parts: [{ key: 'settings', rows: 0, chars: 2, hash: partHash('[]') }] });
    expect((await store.list()).map((b) => b.id).sort()).toEqual([head!.id, 'laufend'].sort());
    await expect(store.read('halb')).resolves.toBeUndefined();
    await store.remove(head!.id);
    expect((await store.list()).map((b) => b.id)).toEqual(['laufend']);
  });

  it('readBackupTables: every row of every table across page borders (also compound keys and the undo log), one version', async () => {
    const name = `tables-${n++}`;
    const db = createDb(name);
    await db.open();
    const tables = seedTables();
    const links = Array.from({ length: 450 }, (_, i) => ({ itemId: `it-${Math.floor(i / 3)}`, documentId: `d-${i % 3}`, sort: i }));
    await db.transaction('rw', db.tables, async () => {
      await db.items.bulkPut(tables.items as never[]);
      await db.columns.bulkPut(tables.columns as never[]);
      await db.documents.bulkPut(tables.documents as never[]);
      await db.item_documents.bulkPut(links as never[]);
      await db.settings.bulkPut(tables.settings as never[]);
      for (const u of tables.undo_log) await db.undo_log.put({ ...(u as object), seq: undefined } as never);
    });
    const read = await readBackupTables(undefined, db);
    expect(read.version).toBe(db.verno);
    expect((read.tables.items as { id: string }[]).map((i) => i.id).sort()).toEqual((tables.items as { id: string }[]).map((i) => i.id).sort());
    expect(read.tables.documents).toHaveLength(tables.documents.length);
    expect(read.tables.item_documents).toHaveLength(450);
    expect(read.tables.undo_log).toHaveLength(12);
    expect(read.tables.settings).toHaveLength(3);
    expect(read.tables).not.toHaveProperty('document_meta');
    db.close();
  });
});

describe('r13-k3 main build: event backups, the checks before the head (R13-K3-B3)', () => {
  it('an event backup of data unchanged since the newest backup writes nothing and names that backup; force writes', async () => {
    const store = memoryStore();
    const tables = seedTables();
    const first = await runBackup(ports(store, () => tables), { kind: 'taeglich' });
    expect(first.kind).toBe('written');
    const again = await runBackup(ports(store, () => tables), { kind: 'ereignis', event: 'von-hand' });
    expect(again).toMatchObject({ kind: 'skipped', reason: 'unchanged', same: { id: first.kind === 'written' ? first.head.id : '' } });
    expect(store.heads.size).toBe(1);
    expect((await runBackup(ports(store, () => tables), { kind: 'ereignis', event: 'von-hand', force: true })).kind).toBe('written');
    // a change: written again without force
    const changed = await runBackup(ports(store, () => seedTables((t) => (t.items[1].title = 'anders'))), { kind: 'ereignis', event: 'vor-import' });
    expect(changed).toMatchObject({ kind: 'written', head: { kind: 'ereignis', name: 'vor-import' } });
    expect(newestMarked([...store.heads.values()])?.id).toBe(changed.kind === 'written' ? changed.head.id : '');
  });

  it('parts missing before the head (another tab removed them): no head, an error, its parts gone; nothing listed', async () => {
    const store = memoryStore();
    const run = runBackup(ports(store, () => seedTables(), { countParts: async () => 0 }), { kind: 'ereignis', event: 'vor-import' });
    await expect(run).rejects.toThrow(/unvollständig/);
    expect(await store.list()).toHaveLength(0);
    expect(store.parts.size).toBe(0);
  });

  it('today’s daily backup written meanwhile in another tab: this run writes no head and removes its parts', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0);
    const store = memoryStore();
    const tables = seedTables();
    let lists = 0;
    // the second listing (before the head) already sees another tab's daily backup of today
    const other: BackupMeta = { id: `taeglich-${T0}-anderer`, kind: 'taeglich', name: 'taeglich', at: T0, date: todayLocal(new Date(T0)), fromVersion: 6, toVersion: 6, counts: {}, mark: 'x' };
    const listBackups = async () => (++lists === 1 ? [] : [other]);
    expect(await runBackup(ports(store, () => tables, { listBackups }), { kind: 'taeglich' })).toMatchObject({ kind: 'skipped', reason: 'not-due' });
    expect(store.heads.size).toBe(0);
    expect(store.parts.size).toBe(0);
  });

  it('orphanMayGo: by the time in the id, an hour; an id of another form may go', () => {
    expect(orphanMayGo(`taeglich-${T0}-a-b-c`, T0 + ORPHAN_MIN_AGE_MS)).toBe(true);
    expect(orphanMayGo(`vor-import-${T0}-a-b-c`, T0 + ORPHAN_MIN_AGE_MS - 1)).toBe(false);
    expect(orphanMayGo(`vor-hebung-v1-v6-${T0}-a`, T0)).toBe(false);
    expect(orphanMayGo('halb', T0)).toBe(true);
  });
});

/** A fake SQLite connection: tables of rows with rowids; `onPage` may write between pages (counts a change). */
function fakeConnection(tables: Record<string, Record<string, unknown>[]>, onPage?: (n: number, write: (table: string, row: Record<string, unknown>) => void) => void): PagedSource & { pages: number } {
  let changes = 0;
  const data = Object.fromEntries(Object.entries(tables).map(([t, rows]) => [t, rows.map((r, i) => ({ ...r, rowid: i + 1 }))]));
  const write = (table: string, row: Record<string, unknown>) => {
    const rows = data[table];
    rows.push({ ...row, rowid: rows.length + 1 });
    changes++;
  };
  const src = {
    pages: 0,
    page(table: string, after: number, limit: number) {
      const rows = data[table];
      if (!rows) return undefined;
      onPage?.(src.pages++, write);
      return rows
        .filter((r) => (r.rowid as number) > after)
        .slice(0, limit)
        .map(({ rowid, ...r }) => ({ ...r, [ROWID_KEY]: rowid }));
    },
    changes: () => changes,
  };
  return src;
}

describe('r13-k3 main build: the native snapshot page by page (R13-K3-B2, core pagedSnapshot.ts)', () => {
  const rows = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}` }));

  it('one step per page, every row once and without the rowid, a missing table empty; consistent on the first read', async () => {
    const src = fakeConnection({ items: rows(450, 'i'), documents: rows(41, 'd') });
    let steps = 0;
    const out = await readPagedSnapshot(src, ['items', 'documents', 'labels'], (t) => (t === 'documents' ? 20 : 200), async () => void steps++);
    expect(out).toMatchObject({ reads: 1, whole: false });
    expect(out.tables.items.map((r) => r.id)).toEqual(rows(450, 'i').map((r) => r.id));
    expect(out.tables.documents).toHaveLength(41);
    expect(out.tables.labels).toEqual([]);
    expect(out.tables.items[0]).not.toHaveProperty(ROWID_KEY);
    // items 3 pages, documents 3 pages, labels 1 (missing): a step before each
    expect(steps).toBe(7);
  });

  it('a write of the app between two pages: read again – the result holds the write and is consistent', async () => {
    const src = fakeConnection({ items: rows(450, 'i') }, (n, write) => {
      if (n === 1) write('items', { id: 'neu' });
    });
    const out = await readPagedSnapshot(src, ['items'], () => 200, async () => undefined);
    expect(out).toMatchObject({ reads: 2, whole: false });
    expect(out.tables.items).toHaveLength(451);
    expect(out.tables.items.at(-1)).toEqual({ id: 'neu' });
  });

  it('writes on every read: after SNAPSHOT_ATTEMPTS paged reads once in a single step', async () => {
    let n = 0;
    const src = fakeConnection({ items: rows(450, 'i') }, (page, write) => {
      if (page % 3 === 1 && page < SNAPSHOT_ATTEMPTS * 3) write('items', { id: `w${n++}` });
    });
    let steps = 0;
    const out = await readPagedSnapshot(src, ['items'], () => 200, async () => void steps++);
    expect(out).toMatchObject({ reads: SNAPSHOT_ATTEMPTS + 1, whole: true });
    expect(out.tables.items).toHaveLength(450 + SNAPSHOT_ATTEMPTS);
    // the paged reads took their steps (3+ pages each), the whole read one
    expect(steps).toBeGreaterThanOrEqual(SNAPSHOT_ATTEMPTS * 3 + 1);
  });
});
