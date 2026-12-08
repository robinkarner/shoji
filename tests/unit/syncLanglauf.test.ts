// Long run of the sync (r13-st1 requirement 4, AZ-6; Robin N181 „robust syncing sollte ein gerät mal lange kein internet gehabt
// haben“): three devices on the store path with their media (syncMediaDevice.ts), random sequences by seed – rename, note, move,
// remove, new items, document text, images, a device offline 0 to 100 days, app restarts, compaction, a clock ahead or behind
// (also beyond the drift limit) – then the clocks right and every device runs until quiet. Checked per seed: 0 deviation (every
// device the same data), 0 loss (every text a person wrote stands in the data, unless the same device replaced or removed it
// knowingly; every image's bytes on every device), nothing left in the quarantine. On the reference store (MemoryTransport) and
// over the iCloud double (tests/fakes/icloudFolder.ts: listings and loading up to 60 s late, files taken off a device, copies and
// conflict versions of a log). The number of seeds per store: APP_LANGLAUF_SEEDS (default 200, the measuring run of AB 2000).
// A failing seed is named; run it alone with APP_LANGLAUF_SEED=<n>.
//
// „Robins Woche“ (requirement 5, AZ-2) is in syncRobinsWoche.test.ts.

import { describe, expect, it, vi } from 'vitest';

import type { Column, Document, Item } from '../../src/core/domain/types';
import { assetFileKey, createAssetCipher, eagerVariant } from '../../src/core/sync/assetFiles';
import type { CipherPort } from '../../src/core/sync/cipher';
import type { SyncOptions, SyncResult } from '../../src/core/sync/engine';
import { folderTransport, SYNC_FOLDER_HANDLE } from '../../src/core/sync/folderStore';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import { sha256Hex } from '../../src/core/sync/sha256';
import { MemoryTransport, type SyncTransport } from '../../src/core/sync/transport';
import { IcloudWorld } from '../fakes/icloudFolder';
import { MediaDevice, seeded } from './syncMediaDevice';
import { dataText } from './syncStoreDevice';
import { testEnv } from './umgebung';
import { webCryptoPort } from './webCryptoPort';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

/** Seeds per store: 200 in the normal run, the measuring run of AB sets 2000 (tests/README.md). */
const LANGLAUF_SEEDS = Number(testEnv('APP_LANGLAUF_SEEDS') ?? 200);
const ONE_SEED_TEXT = testEnv('APP_LANGLAUF_SEED');
const ONE_SEED = ONE_SEED_TEXT ? Number(ONE_SEED_TEXT) : undefined;
const STEPS = 40;
const T0 = Date.UTC(2026, 10, 2, 8, 0, 0);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const IDS = ['dev-a', 'dev-b', 'dev-c'] as const;
const WS = 'a1b2c3d4-0000-4000-8000-00000000c0de';
const WEEKS = ['2026-W45', '2026-W46', '2026-W47', '2026-W48'];
/** A renamed copy of a log or a device file („dev-a 3.jsonl“). */
const COPY_RE = / \d+\.jsonl?$/;

/** A fast cipher with the envelope of the app (reversible, the key and the AAD as a check mark) – the long run tests the sync, not AES. */
function quickCipher(workspaceId: string, keyId = '00000000000000c1'): CipherPort {
  const tag = (aad: string) => sha256Hex(`${keyId}|${aad}`).slice(0, 12);
  return {
    workspaceId,
    keyId,
    seal: async (plain, aad) => `${tag(aad)}.${[...encodeURIComponent(plain)].reverse().join('')}`,
    open: async (sealed, aad) => {
      const dot = sealed.indexOf('.');
      if (sealed.slice(0, dot) !== tag(aad)) throw new Error('Authentifizierung fehlgeschlagen');
      return decodeURIComponent([...sealed.slice(dot + 1)].reverse().join(''));
    },
  };
}

const ASSETS = createAssetCipher(webCryptoPort(), WS, { keyId: '00000000000000c1', key: Uint8Array.from({ length: 32 }, (_, i) => (i * 13 + 7) & 0xff) });
const CIPHER = quickCipher(WS);

const COLUMNS: Column[] = [
  { id: 'c1', name: 'Arbeit', colorKey: 'blue', order: 0, createdAt: T0, updatedAt: T0 },
  { id: 'c2', name: 'Sport', colorKey: 'green', order: 1, createdAt: T0, updatedAt: T0 },
];
const DOC: Document = { id: 'd1', title: 'Wochenplan', markdown: 'Start', kind: 'document', createdAt: T0, updatedAt: T0 };

/** A text mark of one change: found again in the data, never a part of another („‹1›“ is not in „‹12›“). */
const mark = (k: number) => `‹${k}›`;
const marksIn = (text: string | undefined): string[] => (text ?? '').match(/‹\d+›/g) ?? [];

interface LanglaufStats {
  seeds: number;
  offline: { none: number; upTo7: number; upTo30: number; upTo100: number };
  edits: number;
  removals: number;
  images: number;
  restarts: number;
  compacted: number;
  future: number;
  revived: number;
  refused: number;
  conflicts: number;
  waits: number;
  copies: number;
  evictions: number;
  ms: number;
}

const emptyStats = (): LanglaufStats => ({
  seeds: 0,
  offline: { none: 0, upTo7: 0, upTo30: 0, upTo100: 0 },
  edits: 0,
  removals: 0,
  images: 0,
  restarts: 0,
  compacted: 0,
  future: 0,
  revived: 0,
  refused: 0,
  conflicts: 0,
  waits: 0,
  copies: 0,
  evictions: 0,
  ms: 0,
});

interface Profile {
  skew: number;
  offFrom: number;
  offTo: number;
  compact: boolean;
}

/** One seed: undefined = all checks held, else what failed (with the seed). */
async function runLanglauf(seed: number, store: 'reference' | 'icloud', stats: LanglaufStats): Promise<string | undefined> {
  const started = performance.now();
  const r = seeded(seed);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(r() * list.length)];
  const world =
    store === 'icloud'
      ? new IcloudWorld({
          maxDelayMs: Math.floor(r() * 60_000),
          placeholderMs: Math.floor(r() * 60_000),
          downloadMs: Math.floor(r() * 20_000),
          conflicts: r() < 0.5 ? 'versions' : 'copies',
          seed,
          now: T0,
        })
      : undefined;
  const memory = new MemoryTransport();
  const transportOf = (id: string): SyncTransport => (world ? folderTransport(world.device(id), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after }) : memory);
  let clock = T0;
  const now = () => (world ? world.now : clock);
  const advanceTo = (at: number) => {
    if (at <= now()) return;
    if (world) world.advance(at - world.now);
    else clock = at;
  };
  const devices = IDS.map((id) => new MediaDevice(id, transportOf(id), ASSETS));
  // per device: its clock (right, ahead or behind – beyond the drift limit of 1 h too), its time offline, whether it compacts
  const offlineDays = () => pick([0, 0, 0, 1 + Math.floor(r() * 6), 7, 30, Math.floor(r() * 101), 100]);
  const profiles = new Map<MediaDevice, Profile>(
    devices.map((d) => {
      const days = offlineDays();
      const from = T0 + HOUR + Math.floor(r() * 10 * DAY);
      return [d, { skew: pick([0, 0, 0, 20 * MINUTE, -20 * MINUTE, 2 * HOUR, -2 * HOUR]), offFrom: from, offTo: from + days * DAY, compact: r() < 0.5 }] as const;
    }),
  );
  for (const p of profiles.values()) {
    const days = (p.offTo - p.offFrom) / DAY;
    if (days === 0) stats.offline.none++;
    else if (days <= 7) stats.offline.upTo7++;
    else if (days <= 30) stats.offline.upTo30++;
    else stats.offline.upTo100++;
  }
  const optionsOf = (d: MediaDevice): SyncOptions => ({
    cipher: CIPHER,
    keyFromManifest: true,
    ...(profiles.get(d)!.compact ? { compactAboveBytes: 1 } : {}),
    ...(world ? { waitFor: {} } : {}),
  });
  const results: SyncResult[] = [];
  /** A run as the app makes it; `quiet` = the clock set right again. */
  const run = async (d: MediaDevice, quiet = false) => {
    const p = profiles.get(d)!;
    const res = await d.sync(now() + (quiet ? 0 : p.skew), optionsOf(d));
    if (res) results.push(res);
    return res;
  };

  /** Texts written and the ones replaced or removed knowingly (the device had them when it changed the field). */
  const written = new Set<string>();
  const replaced = new Set<string>();
  /** Bytes of every image ever added, by asset id. */
  const images = new Map<string, Uint8Array>();
  let k = 0;
  const first = devices[0];
  first.edit(() => ({
    ...emptySyncData(),
    columns: COLUMNS,
    items: Array.from({ length: 5 }, (_, i): Item => ({ id: `i${i}`, title: `Element ${mark(++k)}`, columnId: COLUMNS[i % 2].id, week: WEEKS[i % 2], sortKey: `a${i}`, createdAt: T0, updatedAt: T0 })),
    documents: [DOC],
  }));
  for (const it of first.data.items) written.add(marksIn(it.title)[0]);
  // everybody joins (over iCloud: until nothing waits)
  for (let round = 0; round < 8; round++) {
    advanceTo(now() + MINUTE);
    world?.settle();
    let waiting = false;
    for (const d of devices) waiting ||= (await run(d, true)) === undefined;
    if (!waiting && devices.every((d) => d.data.items.length === 5)) break;
  }
  if (!devices.every((d) => d.data.items.length === 5)) return `seed ${seed}: join failed`;

  const startAt = now();
  const span = Math.max(...[...profiles.values()].map((p) => p.offTo - startAt)) + DAY + Math.floor(r() * 5 * DAY);
  const times = Array.from({ length: STEPS }, () => startAt + Math.floor(r() * span)).sort((a, b) => a - b);
  let copyNo = 0;
  for (const at of times) {
    advanceTo(at);
    const d = pick(devices);
    const p = profiles.get(d)!;
    const t = now() + p.skew;
    const online = now() < p.offFrom || now() > p.offTo;
    const action = r();
    const items = d.data.items;
    if (action < 0.14 && items.length) {
      // rename: the title this device has is replaced knowingly
      const target = pick(items);
      for (const m of marksIn(target.title)) replaced.add(m);
      const m = mark(++k);
      written.add(m);
      d.edit((x) => ({ ...x, items: x.items.map((i) => (i.id === target.id ? { ...i, title: `Titel ${m}`, updatedAt: t } : i)) }));
      stats.edits++;
    } else if (action < 0.28 && items.length) {
      // a line more in the note
      const target = pick(items);
      const m = mark(++k);
      written.add(m);
      d.edit((x) => ({ ...x, items: x.items.map((i) => (i.id === target.id ? { ...i, note: i.note ? `${i.note}\nNotiz ${m}` : `Notiz ${m}`, updatedAt: t } : i)) }));
      stats.edits++;
    } else if (action < 0.36 && items.length) {
      // a move: another column or week
      const target = pick(items);
      d.edit((x) => ({ ...x, items: x.items.map((i) => (i.id === target.id ? { ...i, columnId: pick(COLUMNS).id, week: pick(WEEKS), updatedAt: t } : i)) }));
      stats.edits++;
    } else if (action < 0.41 && items.length > 1) {
      // a removal: what this device had of it goes knowingly
      const target = pick(items);
      for (const m of [...marksIn(target.title), ...marksIn(target.note)]) replaced.add(m);
      d.edit((x) => ({ ...x, items: x.items.filter((i) => i.id !== target.id) }));
      stats.removals++;
    } else if (action < 0.49) {
      const m = mark(++k);
      written.add(m);
      const id = `${d.id}-n${k}`;
      d.edit((x) => ({ ...x, items: [...x.items, { id, title: `Neu ${m}`, columnId: pick(COLUMNS).id, week: pick(WEEKS), sortKey: `b${k}`, createdAt: t, updatedAt: t }] }));
      stats.edits++;
    } else if (action < 0.55 && d.data.documents.some((x) => x.id === 'd1')) {
      const m = mark(++k);
      written.add(m);
      d.edit((x) => ({ ...x, documents: x.documents.map((doc) => (doc.id === 'd1' ? { ...doc, markdown: `${doc.markdown}\n\nAbsatz ${m}`, updatedAt: t } : doc)) }));
      stats.edits++;
    } else if (action < 0.59) {
      const bytes = Uint8Array.from({ length: 64 + Math.floor(r() * 400) }, () => Math.floor(r() * 256));
      const asset = d.addImage(bytes, t);
      images.set(asset.id, bytes);
      stats.images++;
    } else if (action < 0.63) {
      d.restart();
      stats.restarts++;
    } else if (action < 0.68 && world) {
      // what iCloud does to a device's files: taken off a device, a renamed copy or a conflict version of an older log
      const x = pick(IDS);
      const path = `log/${x}.jsonl`;
      const text = world.dump().get(path);
      if (!text || r() < 0.4) {
        world.evict(pick(IDS), r() < 0.5 ? path : `snapshot/${x}.json`);
        stats.evictions++;
      } else {
        const lines = text.split('\n').filter(Boolean);
        const older = lines.slice(0, Math.max(1, Math.floor(r() * lines.length))).map((l) => `${l}\n`).join('');
        if (r() < 0.5) world.put(`log/${x} ${2 + copyNo++}.jsonl`, older);
        else {
          const folder = world.folder();
          folder.conflicts.set(path, [...(folder.conflicts.get(path) ?? []), { text: older, writer: x, seq: 1_000_000 + copyNo++, visibleAt: now(), modified: now() }]);
        }
        stats.copies++;
      }
    } else if (online) {
      await run(d);
      // often another device runs a few minutes later (working on two devices at once): it reads lines of a clock ahead early
      const other = pick(devices.filter((x) => x !== d));
      const po = profiles.get(other)!;
      if (r() < 0.5) {
        advanceTo(now() + MINUTE + Math.floor(r() * 9 * MINUTE));
        if (now() < po.offFrom || now() > po.offTo) await run(other);
      }
    }
  }

  // quiet: the clocks right again (network time), past every skew, everybody online – runs until nothing changes
  advanceTo(now() + 3 * HOUR);
  let quietRounds = 0;
  for (let round = 0; round < 14; round++) {
    advanceTo(now() + MINUTE);
    world?.settle();
    const last: (SyncResult | undefined)[] = [];
    for (const d of devices) {
      last.push(await run(d, true));
      advanceTo(now() + 5_000);
    }
    const same = devices.every((d) => dataText(d.data) === dataText(devices[0].data));
    const still = last.every((x) => x !== undefined && x.appended === 0);
    const left = world ? [...world.dump().keys()].some((p) => COPY_RE.test(p)) || world.folder().conflicts.size > 0 : false;
    const bytesHere = devices.every((d) => devices[0].data.assets.every((a) => d.bytes.has(assetFileKey(eagerVariant(a)))));
    quietRounds = same && still && !left && bytesHere ? quietRounds + 1 : 0;
    if (quietRounds >= 2) break;
  }
  stats.seeds++;
  stats.ms += performance.now() - started;
  for (const res of results) {
    if (res.compacted > 0) stats.compacted++;
    if (res.quarantine.some((q) => q.reason === 'FUTURE')) stats.future++;
    stats.revived += res.revived.length;
    stats.refused += res.refused.length;
    stats.conflicts += res.conflicts.length;
  }
  stats.waits += devices.reduce((s, d) => s + d.waits, 0);

  // 0 deviation
  const texts = devices.map((d) => dataText(d.data));
  if (texts.some((x) => x !== texts[0])) return `seed ${seed} (${store}): devices differ`;
  if (quietRounds < 2) return `seed ${seed} (${store}): not quiet after 14 rounds`;
  for (const d of devices) {
    const last = d.results[d.results.length - 1];
    if (last.quarantine.length) return `seed ${seed} (${store}): ${d.id} quarantine ${last.quarantine.map((q) => `${q.reason} ${q.message}`).join('; ')}`;
    if (last.invalid.length) return `seed ${seed} (${store}): ${d.id} invalid ${JSON.stringify(last.invalid)}`;
  }
  // 0 loss: every text a person wrote and did not replace or remove knowingly
  const all = texts[0];
  const lost = [...written].filter((m) => !replaced.has(m) && !all.includes(m));
  if (lost.length) return `seed ${seed} (${store}): lost ${lost.join(' ')}`;
  // every image: its record everywhere, its bytes on every device, unchanged
  for (const [id, bytes] of images) {
    if (!devices[0].data.assets.some((a) => a.id === id)) return `seed ${seed} (${store}): image ${id} gone`;
    for (const d of devices) {
      const got = d.bytes.get(assetFileKey({ id, variant: 'full' }));
      if (!got || got.length !== bytes.length || got.some((b, i) => b !== bytes[i])) return `seed ${seed} (${store}): image ${id} missing on ${d.id}`;
    }
  }
  if (world) {
    const left = [...world.dump().keys()].filter((p) => COPY_RE.test(p));
    if (left.length || world.folder().conflicts.size) return `seed ${seed} (${store}): copies left ${left.join(', ')}`;
  }
  return undefined;
}

async function runSeeds(store: 'reference' | 'icloud'): Promise<{ stats: LanglaufStats; failures: string[] }> {
  const stats = emptyStats();
  const failures: string[] = [];
  const seeds = ONE_SEED !== undefined ? [ONE_SEED] : Array.from({ length: LANGLAUF_SEEDS }, (_, i) => i + 1);
  for (const seed of seeds) {
    const failure = await runLanglauf(seed, store, stats);
    if (failure) failures.push(failure);
  }
  // R13-ST1-B2: how many seeds are red and which (the expectation shows only the first five)
  const red = failures.map((f) => /^seed (\d+)/.exec(f)?.[1] ?? f);
  console.info(`Langlauf ${store}: ${seeds.length} Seeds, rot ${failures.length} von ${seeds.length}${red.length ? `: ${red.join(', ')}` : ''}, ${JSON.stringify(stats)}`);
  return { stats, failures };
}

/** A view of the folder with the files of some devices not listed yet (iCloud lists them late) – mutable per run. */
function lateView(folder: MemoryTransport, hidden: Set<string>): SyncTransport {
  const shown = (names: string[]) => names.filter((n) => ![...hidden].some((id) => n.startsWith(id)));
  return new Proxy(folder, {
    get(target, prop, receiver) {
      if (prop === 'listLogs') return async () => shown(await target.listLogs());
      if (prop === 'listSnapshots') return async () => shown(await target.listSnapshots());
      const v = Reflect.get(target, prop, receiver) as unknown;
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  });
}

// What the long run found over the iCloud double (seeds 57 and 68 before r13-st1), as single cases: the late listing is a view
// that hides another device's files for one run.
describe('Funde des Langlaufs (Saaten 57 und 68, iCloud-Doppel)', () => {
  const ITEM: Item = { id: 'x1', title: 'Alt', columnId: 'c1', week: WEEKS[0], sortKey: 'a0', createdAt: T0, updatedAt: T0 };
  const seed = (): SyncData => ({ ...emptySyncData(), columns: COLUMNS, items: [ITEM] });
  const setNote = (note: string, at: number) => (d: SyncData) => ({ ...d, items: d.items.map((i) => (i.id === 'x1' ? { ...i, note, updatedAt: at } : i)) });

  it('Saat 57: zwei gleichzeitige Notizen, ein drittes Gerät entfernt das Element ohne beide – nach dem Zurückholen stehen beide Texte in der Notiz', async () => {
    const folder = new MemoryTransport();
    const hiddenFromC = new Set<string>();
    const [a, b] = [new MediaDevice('dev-a', folder), new MediaDevice('dev-b', folder)];
    const c = new MediaDevice('dev-c', lateView(folder, hiddenFromC));
    a.edit(() => seed());
    for (const [d, k] of [[a, 1], [b, 2], [c, 3]] as const) await d.sync(T0 + k * MINUTE);
    // offline: B writes its note first, A later (A's register wins); both upload
    b.edit(setNote('Text von B', T0 + HOUR));
    a.edit(setNote('Text von A', T0 + 2 * HOUR));
    await a.sync(T0 + 3 * HOUR);
    await b.sync(T0 + 3 * HOUR + MINUTE);
    // C has not seen either note yet (iCloud lists them late) and removes the item
    hiddenFromC.add('dev-a').add('dev-b');
    c.edit((d) => ({ ...d, items: [] }));
    await c.sync(T0 + 3 * HOUR + 2 * MINUTE);
    hiddenFromC.clear();
    // A, whose note wins, reads B's note and C's removal in one run: the copy goes into the note of the removed item
    const ra = await a.sync(T0 + 3 * HOUR + 3 * MINUTE);
    expect(ra?.data.items).toEqual([]);
    // C brings the item back (rule 2) – with the copy
    for (let round = 0; round < 3; round++) for (const d of [c, a, b]) await d.sync(T0 + 4 * HOUR + round * 3 * MINUTE + [c, a, b].indexOf(d) * MINUTE);
    for (const d of [a, b, c]) {
      const note = d.data.items.find((i) => i.id === 'x1')?.note ?? '';
      expect(note, d.id).toContain('Text von A');
      expect(note, d.id).toContain('Text von B');
    }
    expect(dataText(b.data)).toBe(dataText(a.data));
    expect(dataText(c.data)).toBe(dataText(a.data));
  });

  it('Saat 68: eine Umbenennung vor dem Entfernen und eine Notiz danach, beide holen das Element zurück – Titel und Notiz bleiben', async () => {
    const folder = new MemoryTransport();
    const hiddenFromA = new Set<string>();
    const [b, c] = [new MediaDevice('dev-b', folder), new MediaDevice('dev-c', folder)];
    const a = new MediaDevice('dev-a', lateView(folder, hiddenFromA));
    b.edit(() => seed());
    for (const [d, k] of [[b, 1], [a, 2], [c, 3]] as const) await d.sync(T0 + k * MINUTE);
    // C renames offline (before the removal), B removes and uploads, A writes a note offline (after the removal)
    c.edit((d) => ({ ...d, items: d.items.map((i) => ({ ...i, title: 'Neu von C', updatedAt: T0 + HOUR })) }));
    b.edit((d) => ({ ...d, items: [] }));
    await b.sync(T0 + 2 * HOUR);
    a.edit(setNote('Notiz von A', T0 + 3 * HOUR));
    // both bring the item back at about the same moment (rule 3); A does not see C's put yet
    await c.sync(T0 + 4 * HOUR);
    hiddenFromA.add('dev-c');
    await a.sync(T0 + 4 * HOUR + MINUTE);
    hiddenFromA.clear();
    for (let round = 0; round < 3; round++) for (const d of [a, b, c]) await d.sync(T0 + 5 * HOUR + round * 3 * MINUTE + [a, b, c].indexOf(d) * MINUTE);
    for (const d of [a, b, c]) {
      const x = d.data.items.find((i) => i.id === 'x1');
      expect(x?.title, d.id).toBe('Neu von C');
      expect(x?.note, d.id).toBe('Notiz von A');
    }
  });
});

// What the measuring run of 2000 seeds found (R13-ST1-B1), as single cases: (a) an own note loses to a concurrent one of another
// device, and this device writes on top of it before that device read its note (seeds 1141, 1638, 1825; 473 and 839 over iCloud);
// (b) a run without the snapshot of a device that compacted the lines this device had read earlier (iCloud: taken off the device)
// held a state without them and did not wait (seed 697).
describe('Funde des Messlaufs mit 2000 Seeds (R13-ST1-B1)', () => {
  const ITEM: Item = { id: 'x1', title: 'Alt', columnId: 'c1', week: WEEKS[0], sortKey: 'a0', createdAt: T0, updatedAt: T0 };
  const seed = (): SyncData => ({ ...emptySyncData(), columns: COLUMNS, items: [ITEM] });
  const setNote = (note: string, at: number) => (d: SyncData) => ({ ...d, items: d.items.map((i) => (i.id === 'x1' ? { ...i, note, updatedAt: at } : i)) });
  const setTitle = (title: string, at: number) => (d: SyncData) => ({ ...d, items: d.items.map((i) => (i.id === 'x1' ? { ...i, title, updatedAt: at } : i)) });
  const noteOf = (d: MediaDevice) => d.data.items.find((i) => i.id === 'x1')?.note ?? '';

  it('(a) Saat 1141: die eigene Notiz verliert gegen eine gleichzeitige, das Gerät schreibt auf der fremden weiter, bevor deren Gerät die eigene las – die verlorene kommt als Kopie', async () => {
    const folder = new MemoryTransport();
    const [a, b, c] = [new MediaDevice('dev-a', folder), new MediaDevice('dev-b', folder), new MediaDevice('dev-c', folder)];
    a.edit(() => seed());
    for (const [d, k] of [[a, 1], [b, 2], [c, 3]] as const) await d.sync(T0 + k * MINUTE);
    // offline: A writes its note first, C later; C uploads first
    a.edit(setNote('Notiz von A', T0 + HOUR));
    c.edit(setNote('Notiz von C', T0 + 2 * HOUR));
    await c.sync(T0 + 3 * HOUR);
    // A uploads its note and reads C's in the same run: A's loses, C has not read it (C would write the copy – while C wins)
    await a.sync(T0 + 3 * HOUR + MINUTE);
    expect(noteOf(a)).toBe('Notiz von C');
    // A writes on top of C's note before C read A's: now A wins
    a.edit(setNote('Notiz von C\nweiter von A', T0 + 4 * HOUR));
    await a.sync(T0 + 5 * HOUR);
    for (let round = 0; round < 3; round++) for (const d of [c, a, b]) await d.sync(T0 + 6 * HOUR + round * 3 * MINUTE + [c, a, b].indexOf(d) * MINUTE);
    for (const d of [a, b, c]) {
      expect(noteOf(d), d.id).toContain('Notiz von A');
      expect(noteOf(d), d.id).toContain('weiter von A');
      expect(dataText(d.data)).toBe(dataText(a.data));
    }
    // the copy stands once and the note does not grow
    expect(noteOf(a).split('Notiz von A').length - 1).toBe(1);
    expect(a.results[a.results.length - 1].appended).toBe(0);
  });

  it('(a) Gegenprobe: nacheinander bewusst ersetzt (das andere Gerät hatte die Notiz gelesen) – keine Kopie, auch wenn das Gerät danach weiterschreibt', async () => {
    const folder = new MemoryTransport();
    const [a, c] = [new MediaDevice('dev-a', folder), new MediaDevice('dev-c', folder)];
    a.edit(() => seed());
    for (const [d, k] of [[a, 1], [c, 2]] as const) await d.sync(T0 + k * MINUTE);
    a.edit(setNote('Notiz von A', T0 + HOUR));
    await a.sync(T0 + 2 * HOUR);
    await c.sync(T0 + 2 * HOUR + MINUTE);
    c.edit(setNote('Notiz von C', T0 + 3 * HOUR));
    await c.sync(T0 + 4 * HOUR);
    await a.sync(T0 + 4 * HOUR + MINUTE);
    a.edit(setNote('Notiz von C\nweiter von A', T0 + 5 * HOUR));
    await a.sync(T0 + 6 * HOUR);
    for (let round = 0; round < 3; round++) for (const d of [c, a]) await d.sync(T0 + 7 * HOUR + round * 3 * MINUTE + [c, a].indexOf(d) * MINUTE);
    for (const d of [a, c]) {
      expect(noteOf(d), d.id).toBe('Notiz von C\nweiter von A');
      for (const r of d.results) expect(r.conflicts, d.id).toEqual([]);
      expect(d.results[d.results.length - 1].knowledge?.owed).toBeUndefined();
    }
  });

  it('(b) Saat 697: der Snapshot eines verdichtenden Geräts fehlt dem Lauf noch (iCloud lädt ihn) – der Lauf wartet, der ältere Titel geht nicht verloren', async () => {
    const world = new IcloudWorld({ downloadMs: 60_000, now: T0 });
    const transportOf = (id: string) => folderTransport(world.device(id), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after });
    const [a, c] = [new MediaDevice('dev-a', transportOf('dev-a')), new MediaDevice('dev-c', transportOf('dev-c'))];
    const at = (ms: number) => {
      world.advance(Math.max(0, T0 + ms - world.now));
      return world.now;
    };
    const wait: SyncOptions = { waitFor: {} };
    // C joins first: its own snapshot is written while the folder is still empty (seed 697: before A's lines were listed)
    await c.sync(at(MINUTE / 2), wait);
    a.edit(() => seed());
    await a.sync(at(MINUTE), wait);
    // C reads A's lines; its own snapshot holds none of them (SU2 writes it rarely – here not again)
    expect(await c.sync(at(2 * MINUTE), { ...wait, noSnapshot: true })).toBeDefined();
    expect(c.data.items.map((i) => i.title)).toEqual(['Alt']);
    // A compacts (C counts as idle): the item's put is in A's snapshot only
    let compacted = 0;
    for (let k = 0; k < 3 && !compacted; k++) compacted = (await a.sync(at(HOUR + k * MINUTE), { ...wait, compactAboveBytes: 1, compactWaitMs: 0 }))?.compacted ?? 0;
    expect(compacted).toBeGreaterThan(0);
    // A renames (older), C renames later (C's title wins); A's snapshot is taken off C's device before C's run
    a.edit(setTitle('Titel von A', T0 + 2 * HOUR));
    await a.sync(at(3 * HOUR), wait);
    c.edit(setTitle('Titel von C', T0 + 4 * HOUR));
    world.evict('dev-c', 'snapshot/dev-a.json');
    await c.sync(at(5 * HOUR), { ...wait, noSnapshot: true });
    for (let round = 0; round < 4; round++) {
      world.settle();
      for (const d of [c, a]) await d.sync(at(6 * HOUR + round * 5 * MINUTE + [c, a].indexOf(d) * MINUTE), d === c ? { ...wait, noSnapshot: true } : wait);
    }
    for (const d of [a, c]) {
      const x = d.data.items.find((i) => i.id === 'x1');
      expect(x?.title, d.id).toBe('Titel von C');
      expect(x?.note ?? '', d.id).toContain('Titel von A');
    }
    expect(dataText(c.data)).toBe(dataText(a.data));
  });
});

/** Per seed at most about 3 s (the measuring run of 2000 seeds included). */
const limit = (n: number) => Math.max(120_000, n * 3_000);

describe('Langlauf: drei Geräte, Zufallsfolgen mit Seeds (Anforderung 4, AZ-6)', () => {
  it(`Referenzspeicher: ${LANGLAUF_SEEDS} Seeds – 0 Abweichung, 0 Verlust, nichts in der Quarantäne`, async () => {
    const { stats, failures } = await runSeeds('reference');
    expect(failures.slice(0, 5)).toEqual([]);
    if (ONE_SEED !== undefined) return;
    // the case mix happened (no green for nothing)
    expect(stats.offline.upTo100).toBeGreaterThan(LANGLAUF_SEEDS / 10);
    expect(stats.offline.upTo7 + stats.offline.upTo30).toBeGreaterThan(LANGLAUF_SEEDS / 10);
    expect(stats.compacted).toBeGreaterThan(LANGLAUF_SEEDS / 5);
    expect(stats.future).toBeGreaterThan(LANGLAUF_SEEDS / 20);
    expect(stats.revived + stats.refused).toBeGreaterThan(LANGLAUF_SEEDS / 20);
    expect(stats.conflicts).toBeGreaterThan(LANGLAUF_SEEDS / 20);
    expect(stats.images).toBeGreaterThan(LANGLAUF_SEEDS / 2);
    expect(stats.restarts).toBeGreaterThan(LANGLAUF_SEEDS / 2);
  }, limit(LANGLAUF_SEEDS));

  it(`iCloud-Doppel (Laden bis 60 s, Auslagerung, Kopien): ${LANGLAUF_SEEDS} Seeds – 0 Abweichung, 0 Verlust`, async () => {
    const { stats, failures } = await runSeeds('icloud');
    expect(failures.slice(0, 5)).toEqual([]);
    if (ONE_SEED !== undefined) return;
    expect(stats.waits).toBeGreaterThan(LANGLAUF_SEEDS / 5);
    expect(stats.copies).toBeGreaterThan(LANGLAUF_SEEDS / 5);
    expect(stats.evictions).toBeGreaterThan(LANGLAUF_SEEDS / 5);
    expect(stats.offline.upTo100).toBeGreaterThan(LANGLAUF_SEEDS / 10);
  }, limit(LANGLAUF_SEEDS));
});
