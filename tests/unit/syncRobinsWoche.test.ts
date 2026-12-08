// „Robins Woche“ (r13-st1 requirement 5, AZ-2, P-ST1-2; Robin N181 „robust syncing sollte ein gerät mal lange kein internet gehabt
// haben“): a workspace with 1074 items (Robin's number, as SU2 measured), encrypted with AES-GCM as in the app; the iPad goes
// offline for 7 days and makes 300 changes, the PC makes 300 changes and syncs about three times a day; 30 of the 600 changes are
// on the same item (15 per device), 10 of those are texts (per device four lines more in the note and one new title). Then the
// iPad comes back. Checked: 0 loss (every text a person wrote stands in the data, unless the same device replaced or removed it
// knowingly; the 10 texts of the item each exactly once in its title or note – none silently lost), every device the same data
// (the same checksum), nothing in the quarantine; at the reference store the iPad's catch-up takes at most 15 s and 30 requests.
// The same for 30 and 100 days (0 loss). Over the iCloud double (listings and loading up to 60 s late) the same checks, the time
// only measured (console: „Robins Woche …“; the numbers stand in the evidence of r13-st1).

import { describe, expect, it, vi } from 'vitest';

import type { Column, Item } from '../../src/core/domain/types';
import { createCipher, type WorkspaceKey } from '../../src/core/sync/aesGcm';
import type { SyncOptions } from '../../src/core/sync/engine';
import { folderTransport, SYNC_FOLDER_HANDLE } from '../../src/core/sync/folderStore';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import { sha256Hex } from '../../src/core/sync/sha256';
import { MemoryTransport, type SyncTransport } from '../../src/core/sync/transport';
import { IcloudWorld } from '../fakes/icloudFolder';
import { MediaDevice, seeded } from './syncMediaDevice';
import { dataText } from './syncStoreDevice';
import { webCryptoPort } from './webCryptoPort';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

const ITEMS = 1074;
const CHANGES = 300;
/** Per device on the item X: 15 changes, 5 of them texts (4 note lines, 1 title). */
const ON_X = 15;
const T0 = Date.UTC(2026, 10, 2, 8, 0, 0);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WS = 'b0b1b2b3-0000-4000-8000-000000000a02';
const port = webCryptoPort();
const KEY: WorkspaceKey = { keyId: '00000000000000a2', key: Uint8Array.from({ length: 32 }, (_, i) => (i * 29 + 3) & 0xff) };
const OPTIONS: SyncOptions = { cipher: createCipher(port, WS, KEY), keyFromManifest: true };
const X = 'i0';
const COLUMNS: Column[] = ['Arbeit', 'Sport', 'Medizin', 'Freunde'].map((name, k) => ({ id: `c${k}`, name, colorKey: 'blue', order: k, createdAt: T0, updatedAt: T0 }));
const WEEKS = Array.from({ length: 12 }, (_, k) => `2026-W${String(40 + k).padStart(2, '0')}`);

/** Robin's board: 1074 items in four columns over twelve weeks, every third with a note (as scripts/messung/sync-tempo-lauf.ts). */
function board(): SyncData {
  const items = Array.from({ length: ITEMS }, (_, i): Item => ({
    id: `i${i}`,
    title: `Element ${i} mit etwas Text`,
    columnId: `c${i % 4}`,
    week: WEEKS[i % 12],
    sortKey: `a${i.toString(36)}`,
    createdAt: T0,
    updatedAt: T0,
    ...(i % 3 === 0 && i !== 0 ? { note: 'Notiz '.repeat(20).trim() } : {}),
  }));
  return { ...emptySyncData(), columns: COLUMNS, items };
}

const mark = (k: number) => `‹${k}›`;
const marksIn = (text: string | undefined): string[] => (text ?? '').match(/‹\d+›/g) ?? [];

/** A transport that counts every request (each call is one request to the store). */
function counting(t: SyncTransport): { transport: SyncTransport; count: () => number; reset: () => void } {
  let n = 0;
  const transport = new Proxy(t, {
    get(target, prop, receiver) {
      const v = Reflect.get(target, prop, receiver) as unknown;
      if (typeof v !== 'function') return v;
      return (...args: unknown[]) => {
        n++;
        return (v as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
  return { transport, count: () => n, reset: () => void (n = 0) };
}

interface WeekResult {
  catchUpMs: number;
  catchUpRequests: number;
  /** From the iPad's return until both devices hold the same data (the store's clock; over the iCloud double with its delays). */
  untilSameMs: number;
  checksum: string;
}

async function robinsWoche(days: number, store: 'reference' | 'icloud', seed: number): Promise<WeekResult> {
  const r = seeded(seed);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(r() * list.length)];
  const world = store === 'icloud' ? new IcloudWorld({ maxDelayMs: 60_000, placeholderMs: 60_000, downloadMs: 20_000, seed, now: T0 }) : undefined;
  const memory = new MemoryTransport();
  const counter = counting(memory);
  const transportOf = (id: string): SyncTransport => (world ? folderTransport(world.device(id), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after }) : counter.transport);
  let clock = T0;
  const now = () => (world ? world.now : clock);
  const advanceTo = (at: number) => {
    if (at <= now()) return;
    if (world) world.advance(at - world.now);
    else clock = at;
  };
  const pc = new MediaDevice('dev-pc', transportOf('dev-pc'));
  const ipad = new MediaDevice('dev-ipad', transportOf('dev-ipad'));
  const options = world ? { ...OPTIONS, waitFor: {} } : OPTIONS;
  /** Runs (over iCloud: until nothing waits) – the app runs again on the next query. */
  const settle = async (devices: MediaDevice[], rounds = 12) => {
    for (let round = 0; round < rounds; round++) {
      world?.settle();
      let waiting = false;
      for (const d of devices) {
        waiting ||= (await d.sync(now(), options)) === undefined;
        advanceTo(now() + 15_000);
      }
      if (!waiting) return;
      advanceTo(now() + 60_000);
    }
  };

  pc.edit(() => board());
  await settle([pc]);
  advanceTo(now() + MINUTE);
  await settle([ipad, pc]);
  expect(ipad.data.items).toHaveLength(ITEMS);

  const written = new Set<string>();
  const replaced = new Set<string>();
  const onX = new Map<MediaDevice, string[]>([
    [pc, []],
    [ipad, []],
  ]);
  let k = 0;
  /** One change of `d` at `t`: on X (texts and moves by plan) or on another item at random. */
  const change = (d: MediaDevice, t: number, xStep: number | undefined) => {
    if (xStep !== undefined) {
      const name = d === pc ? 'PC' : 'iPad';
      if (xStep < 4) {
        const m = mark(++k);
        written.add(m);
        onX.get(d)!.push(m);
        d.edit((x) => ({ ...x, items: x.items.map((i) => (i.id === X ? { ...i, note: i.note ? `${i.note}\n${name} schreibt ${m}` : `${name} schreibt ${m}`, updatedAt: t } : i)) }));
      } else if (xStep === 4) {
        const m = mark(++k);
        written.add(m);
        onX.get(d)!.push(m);
        d.edit((x) => ({ ...x, items: x.items.map((i) => (i.id === X ? { ...i, title: `Titel vom ${name} ${m}`, updatedAt: t } : i)) }));
      } else {
        d.edit((x) => ({ ...x, items: x.items.map((i) => (i.id === X ? { ...i, week: pick(WEEKS), columnId: pick(COLUMNS).id, sortKey: `x${xStep}${d.id}`, updatedAt: t } : i)) }));
      }
      return;
    }
    const others = d.data.items.filter((i) => i.id !== X);
    const target = pick(others);
    const action = r();
    if (action < 0.3) {
      for (const m of marksIn(target.title)) replaced.add(m);
      const m = mark(++k);
      written.add(m);
      d.edit((x) => ({ ...x, items: x.items.map((i) => (i.id === target.id ? { ...i, title: `Umbenannt ${m}`, updatedAt: t } : i)) }));
    } else if (action < 0.55) {
      const m = mark(++k);
      written.add(m);
      d.edit((x) => ({ ...x, items: x.items.map((i) => (i.id === target.id ? { ...i, note: i.note ? `${i.note}\nZeile ${m}` : `Zeile ${m}`, updatedAt: t } : i)) }));
    } else if (action < 0.85) {
      d.edit((x) => ({ ...x, items: x.items.map((i) => (i.id === target.id ? { ...i, week: pick(WEEKS), columnId: pick(COLUMNS).id, updatedAt: t } : i)) }));
    } else if (action < 0.97) {
      const m = mark(++k);
      written.add(m);
      d.edit((x) => ({ ...x, items: [...x.items, { id: `${d.id}-n${k}`, title: `Neu ${m}`, columnId: pick(COLUMNS).id, week: pick(WEEKS), sortKey: `n${k}`, createdAt: t, updatedAt: t }] }));
    } else {
      for (const m of [...marksIn(target.title), ...marksIn(target.note)]) replaced.add(m);
      d.edit((x) => ({ ...x, items: x.items.filter((i) => i.id !== target.id) }));
    }
  };

  // the days apart: each device's 300 changes at their times, 15 of them on X; the PC syncs about three times a day (at most 21
  // sessions over the span), the iPad never, now and then restarted
  const start = now();
  const span = days * DAY;
  const plan = (d: MediaDevice) => {
    const at = Array.from({ length: CHANGES }, () => start + HOUR + Math.floor(r() * (span - 2 * HOUR))).sort((a, b) => a - b);
    const xAt = new Set<number>();
    while (xAt.size < ON_X) xAt.add(Math.floor(r() * CHANGES));
    // the texts on X first in its order (4 note lines, then the title), the moves around them
    const order = [...xAt].sort((a, b) => a - b);
    const xStepOf = new Map(order.map((i, n) => [i, [0, 1, 4, 2, 5, 3, 6, 7, 8, 9, 10, 11, 12, 13, 14][n]] as const));
    return at.map((t, i) => ({ d, t, xStep: xStepOf.get(i) }));
  };
  const sessions = Math.min(21, days * 3);
  const sessionAt = Array.from({ length: sessions }, (_, s) => start + Math.floor(((s + 1) * span) / (sessions + 1)));
  const events = [
    ...plan(pc),
    ...plan(ipad),
    ...sessionAt.map((t) => ({ d: pc, t, xStep: -1 })),
    ...[0.3, 0.6, 0.9].map((f) => ({ d: ipad, t: start + Math.floor(f * span) + 1, xStep: -2 })),
  ].sort((a, b) => a.t - b.t);
  for (const e of events) {
    advanceTo(e.t);
    if (e.xStep === -1) await settle([pc], 3);
    else if (e.xStep === -2) e.d.restart();
    else change(e.d, e.t, e.xStep);
  }

  // the iPad comes back: its catch-up, then both until quiet
  advanceTo(start + span + HOUR);
  const back = now();
  counter.reset();
  const t0 = performance.now();
  const first = await ipad.sync(now(), options);
  const catchUpMs = performance.now() - t0;
  const catchUpRequests = counter.count();
  if (world || !first) await settle([ipad]);
  let untilSameMs = Number.NaN;
  for (let round = 0; round < 8; round++) {
    advanceTo(now() + MINUTE);
    await settle([pc, ipad]);
    const same = dataText(pc.data) === dataText(ipad.data);
    const quiet = [pc, ipad].every((d) => {
      const last = d.results[d.results.length - 1];
      return last !== undefined && !last.waiting && last.appended === 0;
    });
    if (same && Number.isNaN(untilSameMs)) untilSameMs = now() - back;
    if (same && quiet) break;
  }

  // every device the same, the same checksum, nothing in the quarantine
  const text = dataText(pc.data);
  expect(dataText(ipad.data)).toBe(text);
  for (const d of [pc, ipad]) {
    const last = d.results[d.results.length - 1];
    expect(last.quarantine, d.id).toEqual([]);
    expect(last.invalid, d.id).toEqual([]);
  }
  // 0 loss
  const lost = [...written].filter((m) => !replaced.has(m) && !text.includes(m));
  expect(lost).toEqual([]);
  // the 10 texts on X: each exactly once in its title or note, on every device
  expect([...onX.values()].flat()).toHaveLength(10);
  for (const d of [pc, ipad]) {
    const x = d.data.items.find((i) => i.id === X);
    expect(x, d.id).toBeDefined();
    const shown = `${x!.title}\n${x!.note ?? ''}`;
    for (const m of [...onX.values()].flat()) expect(shown.split(m).length - 1, `${d.id} ${m}`).toBe(1);
  }
  return { catchUpMs, catchUpRequests, untilSameMs, checksum: sha256Hex(text) };
}

describe('„Robins Woche“ (Anforderung 5, AZ-2)', () => {
  it('Referenzspeicher, 7 Tage: 0 Verlust, die 10 Texte am selben Element je genau einmal, gleiche Prüfsumme; Nachholen ≤ 15 s und ≤ 30 Anfragen', async () => {
    const res = await robinsWoche(7, 'reference', 7);
    console.info(`Robins Woche Referenzspeicher 7 Tage: ${JSON.stringify(res)}`);
    expect(res.catchUpRequests).toBeLessThanOrEqual(30);
    expect(res.catchUpMs).toBeLessThanOrEqual(15_000);
  }, 120_000);

  for (const days of [30, 100]) {
    it(`Referenzspeicher, ${days} Tage: 0 Verlust, alle Geräte gleich`, async () => {
      const res = await robinsWoche(days, 'reference', days);
      console.info(`Robins Woche Referenzspeicher ${days} Tage: ${JSON.stringify(res)}`);
      expect(res.catchUpRequests).toBeLessThanOrEqual(30);
    }, 120_000);
  }

  for (const days of [7, 30, 100]) {
    it(`iCloud-Doppel (Laden bis 60 s), ${days} Tage: 0 Verlust, alle Geräte gleich – Zeit nur gemessen`, async () => {
      const res = await robinsWoche(days, 'icloud', 1000 + days);
      console.info(`Robins Woche iCloud-Doppel ${days} Tage: ${JSON.stringify(res)}`);
    }, 180_000);
  }
});
