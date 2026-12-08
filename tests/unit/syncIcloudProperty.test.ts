// Property test „drei Geräte über das iCloud-Doppel“ (r13-sic2, acceptance of P-SIC2-1 and P-SIC2-2): three devices over the store
// path (syncStoreDevice.ts, `waitFor` like the app over a delayed store) on folders of the iCloud double (tests/fakes/icloudFolder.ts)
// with drawn delays of listings and contents, files taken off a device (evict), renamed copies and conflict versions of a device's
// log (an older version, and a lost write with a line the device itself no longer has), and (R13-SIC2-B1) of a device's file in
// devices/ – read by the gate of every device (syncStoreDevice.readGate), removed by its owner after writing its own. Each case:
// random edits (new items, renamed items) and runs in random order, then everything arrives and every device runs until none
// waits. Checked per case: all three devices hold the same data, every item ever made is there, each item's title is the one of its
// newest edit (also of a lost write), no copy of a device's own log or device file is left and no device's own line stays in the
// quarantine. At least 500 cases (seeded).

import { describe, expect, it, vi } from 'vitest';

import type { SyncResult } from '../../src/core/sync/engine';
import { FileStoreError } from '../../src/core/sync/fileStore';
import { folderTransport, SYNC_FOLDER_HANDLE } from '../../src/core/sync/folderStore';
import { packHlc } from '../../src/core/sync/hlc';
import { createLogLine, encodeLogLine } from '../../src/core/sync/logCodec';
import type { SyncOp } from '../../src/core/sync/types';
import { IcloudWorld } from '../fakes/icloudFolder';
import { column, item } from './syncSa0Device';
import { dataText, StoreDevice } from './syncStoreDevice';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

const CASES = 500;
const STEPS = 18;
const IDS = ['dev-a', 'dev-b', 'dev-c'];
const WAIT = { waitFor: {} };
/** A renamed copy of a log or a device file („dev-a 3.jsonl“, „devices/dev-a 4.json“). */
const COPY_RE = / \d+\.jsonl?$/;

/** Seeded randomness (LCG) – a failing case is found again by its seed. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

interface Stats {
  waits: number;
  copies: number;
  versions: number;
  /** R13-SIC2-B1: copies and conflict versions of device files. */
  deviceCopies: number;
  lost: number;
  evictions: number;
  united: number;
  /** The message of the last run that failed waiting (for a failing case). */
  lastWait?: string;
}

/**
 * A run as the app makes it: a file the run cannot do without (its own log or snapshot, a device file) not here yet fails the run
 * with 'waiting' – the next run tries again (syncStore: problem 'waiting'); counted as a wait.
 */
async function syncAsApp(d: StoreDevice, now: number, stats: Stats): Promise<SyncResult | undefined> {
  try {
    const res = await d.sync(now, WAIT);
    if (res.waiting) stats.waits++;
    stats.united += res.copies.again + res.copies.verbatim;
    return res;
  } catch (e) {
    if (e instanceof FileStoreError && e.kind === 'waiting') {
      stats.waits++;
      stats.lastWait = e.message;
      return undefined;
    }
    throw e;
  }
}

async function runCase(seed: number, stats: Stats): Promise<string | undefined> {
  const r = rng(seed);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(r() * list.length)];
  const world = new IcloudWorld({
    maxDelayMs: Math.floor(r() * 15_000),
    placeholderMs: Math.floor(r() * 8_000),
    downloadMs: Math.floor(r() * 4_000),
    conflicts: r() < 0.5 ? 'versions' : 'copies',
    seed,
  });
  const devices = IDS.map((id) => new StoreDevice(id, folderTransport(world.device(id), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after })));
  /** The newest edit per item: title and wall time. */
  const expected = new Map<string, { title: string; at: number }>();
  const first = devices[0];
  first.edit((d) => ({ ...d, columns: [{ ...column, createdAt: world.now, updatedAt: world.now }], items: ['i0', 'i1'].map((id, k) => item(id, { sortKey: `a${k}`, createdAt: world.now, updatedAt: world.now })) }));
  for (const id of ['i0', 'i1']) expected.set(id, { title: 'Laufen', at: world.now });
  let copyNo = 0;
  for (let step = 0; step < STEPS; step++) {
    world.advance(1 + Math.floor(r() * 20_000));
    const now = world.now;
    const d = pick(devices);
    const action = r();
    if (action < 0.35) {
      // an edit: a new item, or a renamed one of those this device has
      if (r() < 0.3 || d.data.items.length === 0) {
        const id = `${d.id}-n${step}`;
        d.edit((x) => ({ ...x, columns: x.columns.length ? x.columns : [{ ...column, createdAt: now, updatedAt: now }], items: [...x.items, item(id, { title: `neu ${step}`, sortKey: `b${step}`, createdAt: now, updatedAt: now })] }));
        expected.set(id, { title: `neu ${step}`, at: now });
      } else {
        const target = pick(d.data.items).id;
        const title = `${d.id}:${step}`;
        d.edit((x) => ({ ...x, items: x.items.map((i) => (i.id === target ? { ...i, title, updatedAt: now } : i)) }));
        if (now > (expected.get(target)?.at ?? -1)) expected.set(target, { title, at: now });
      }
    } else if (action < 0.75) {
      await syncAsApp(d, now, stats);
    } else {
      // what iCloud does to the files of a device X
      const x = pick(IDS);
      // R13-SIC2-B1: a copy of X's device file beside it – renamed („X 3.json“) or a conflict version; every gate reads it, X
      // removes its own after writing its file
      const devicePath = `devices/${x}.json`;
      const deviceText = world.dump().get(devicePath);
      if (deviceText && r() < 0.25) {
        const older = deviceText.replace(/"lastSyncAt": *"[^"]*"/, '"lastSyncAt": "2026-01-01T00:00:00.000Z"');
        if (r() < 0.5) world.put(`devices/${x} ${2 + copyNo++}.json`, older);
        else {
          const folder = world.folder();
          folder.conflicts.set(devicePath, [...(folder.conflicts.get(devicePath) ?? []), { text: older, writer: x, seq: 1_000_000 + copyNo++, visibleAt: now, modified: now }]);
        }
        stats.deviceCopies++;
        continue;
      }
      const path = `log/${x}.jsonl`;
      const text = world.dump().get(path);
      const fault = r();
      if (fault < 0.3 || !text) {
        world.evict(pick(IDS), r() < 0.5 ? path : `snapshot/${x}.json`);
        stats.evictions++;
        continue;
      }
      const lines = text.split('\n').filter(Boolean);
      const older = lines.slice(0, Math.max(1, Math.floor(r() * lines.length))).map((l) => `${l}\n`).join('');
      let version = older;
      if (fault > 0.75) {
        // a lost write: X wrote one more line, then iCloud kept the shorter version as X's log
        const items = devices.find((dev) => dev.id === x)!.data.items;
        if (items.length) {
          const target = pick(items).id;
          const title = `${x}:verloren ${step}`;
          const op: SyncOp = { hlc: packHlc({ wall: now, counter: 0, node: x }), deviceId: x, entity: 'item', id: target, kind: 'patch', fields: { title, updatedAt: now } };
          const seq = Math.max(...lines.map((l) => (JSON.parse(l) as { seq: number }).seq)) + 1;
          version = `${text}${encodeLogLine(createLogLine(op, seq))}`;
          if (now > (expected.get(target)?.at ?? -1)) expected.set(target, { title, at: now });
          stats.lost++;
        }
      }
      if (r() < 0.5) {
        world.put(`log/${x} ${2 + copyNo++}.jsonl`, version);
        stats.copies++;
      } else {
        const folder = world.folder();
        folder.conflicts.set(path, [...(folder.conflicts.get(path) ?? []), { text: version, writer: x, seq: 1_000_000 + copyNo++, visibleAt: now, modified: now }]);
        stats.versions++;
      }
    }
  }
  // everything arrives; every device runs until none waits and no own copy is left
  for (let round = 0; round < 10; round++) {
    world.advance(60_000);
    world.settle();
    let waiting = false;
    for (const d of devices) {
      const res = await syncAsApp(d, world.now, stats);
      waiting ||= res === undefined || res.waiting !== undefined;
      world.advance(5_000);
    }
    const left = [...world.dump().keys()].some((p) => COPY_RE.test(p)) || world.folder().conflicts.size > 0;
    if (!waiting && !left && devices.every((d) => dataText(d.data) === dataText(devices[0].data))) break;
  }
  const texts = devices.map((d) => dataText(d.data));
  if (texts.some((t) => t !== texts[0])) return `seed ${seed}: devices differ`;
  const left = [...world.dump().keys()].filter((p) => COPY_RE.test(p));
  if (left.length || world.folder().conflicts.size) return `seed ${seed}: copies left ${left.join(', ')} / ${[...world.folder().conflicts.keys()].join(', ')}`;
  for (const [id, e] of expected) {
    const got = devices[0].data.items.find((i) => i.id === id)?.title;
    if (got !== e.title) return `seed ${seed}: ${id} is „${got}“, expected „${e.title}“`;
  }
  // the files of the last round arrive, then one more run of A. A file evicted on A (also one evicted before it existed) comes only
  // after A asked for it – A's listing does (prefetch); one run may wait for that, the next one may not
  world.advance(60_000);
  world.settle();
  let last = await syncAsApp(devices[0], world.now, stats);
  if (!last || last.waiting) {
    world.advance(60_000);
    world.settle();
    last = await syncAsApp(devices[0], world.now, stats);
  }
  if (!last) return `seed ${seed}: still waiting at the end (${stats.lastWait})`;
  if (last.waiting) return `seed ${seed}: still waiting at the end for ${JSON.stringify(last.waiting)}`;
  const own = last.quarantine.filter((q) => q.deviceId === 'dev-a' && q.reason === 'SEQ_CONFLICT');
  if (own.length) return `seed ${seed}: own lines in the quarantine`;
  return undefined;
}

describe('r13-sic2 Eigenschaftstest: drei Geräte über das iCloud-Doppel', () => {
  it(`${CASES} Fälle mit Verzögerungen, Auslagerung, Kopien und Konfliktversionen: alle Geräte gleich, 0 Verlust`, async () => {
    const stats: Stats = { waits: 0, copies: 0, versions: 0, deviceCopies: 0, lost: 0, evictions: 0, united: 0 };
    const failures: string[] = [];
    for (let seed = 1; seed <= CASES; seed++) {
      const failure = await runCase(seed, stats);
      if (failure) failures.push(failure);
    }
    // the case mix happened (no green for nothing)
    console.log(`r13-sic2 Eigenschaftstest: ${CASES} Fälle`, JSON.stringify(stats));
    expect(failures.slice(0, 5)).toEqual([]);
    expect(stats.waits).toBeGreaterThan(CASES / 10);
    expect(stats.copies).toBeGreaterThan(CASES / 10);
    expect(stats.versions).toBeGreaterThan(CASES / 10);
    expect(stats.deviceCopies).toBeGreaterThan(CASES / 10);
    expect(stats.lost).toBeGreaterThan(CASES / 20);
    expect(stats.evictions).toBeGreaterThan(CASES / 10);
  }, 600_000);
});
