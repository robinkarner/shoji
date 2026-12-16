// The measuring of r13-su2 (requirement 6; AZ-3 to AZ-5), run by scripts/messung/sync-tempo.mjs through tsx. Pure core over the
// doubles of the tests: the folder in the browser (fsaTransport over tests/fakes/fsaFolder.ts – „Ordner-Doppel“, no iCloud
// timing), the iOS folder (folderTransport over tests/fakes/icloudFolder.ts – „iCloud-Doppel“) and GitHub (githubStore over
// tests/fakes/githubFake.ts, every request 250 ms – „GitHub-Doppel“), always encrypted as in the app. Times are wall time of this
// computer (the device is slower: the numbers are the app's share, not the device's). Writes one JSON object to stdout.
//
// - first: AZ-3 – a device uploads N items (its first run), another joins (its first run reads everything); per store.
// - images: AZ-3 – 50 images of 250 KB after the data (the media phase, one file after another).
// - live: AZ-4 – with 1074 items in the target a device changes one item (its run: write), the other reads it (its run: read).
// - quiet: AZ-5 – a device makes small runs (1 to 3 changes) every 10 minutes for 7 days while the other is offline; bytes per
//   run (log sections and device file; the own snapshot on its occasions counted apart), compaction, bytes per hour.

import { assetIdOf } from '../../src/core/media/assets';
import { createCipher, type SyncCryptoPort, type WorkspaceKey } from '../../src/core/sync/aesGcm';
import { type AssetFileTransport, createAssetCipher, syncAssetFiles } from '../../src/core/sync/assetFiles';
import type { CipherPort } from '../../src/core/sync/cipher';
import { runSync, type SyncResult } from '../../src/core/sync/engine';
import type { HttpFetch, HttpPort } from '../../src/core/sync/fileStore';
import { folderTransport, SYNC_FOLDER_HANDLE } from '../../src/core/sync/folderStore';
import { githubStore } from '../../src/core/sync/github';
import { packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { httpTransport } from '../../src/core/sync/httpTransport';
import { diffToOps } from '../../src/core/sync/ops';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import { MemoryTransport, type SyncTransport } from '../../src/core/sync/transport';
import { writeOwnDeviceFile } from '../../src/core/sync/workspace';
import { fsaTransport } from '../../src/platform/sync/transport.web';
import { FakeDir } from '../../tests/fakes/fsaFolder';
import { FakeGitHub, type FakeRequest } from '../../tests/fakes/githubFake';
import { IcloudWorld } from '../../tests/fakes/icloudFolder';
import { webCryptoPort } from '../../tests/unit/webCryptoPort';

const WS = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';
const T0 = Date.UTC(2026, 10, 14, 8, 0, 0);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** AZ-3, AZ-4: every request of the GitHub double takes this long (requirement 6). */
const REQUEST_MS = 250;

const port: SyncCryptoPort = webCryptoPort();
const key: WorkspaceKey = { keyId: '00000000000000aa', key: port.randomBytes(32) };
const cipher: CipherPort = createCipher(port, WS, key);

const bytes = (text: string) => Buffer.byteLength(text, 'utf8');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

/** A board with `n` items in four columns (titles and every third with a note, like Robin's data). */
function board(n: number, at: number): SyncData {
  const columns = [0, 1, 2, 3].map((k) => ({ id: `c${k}`, name: ['Arbeit', 'Sport', 'Medizin', 'Freunde'][k], colorKey: 'blue', order: k, createdAt: at, updatedAt: at }));
  const items = Array.from({ length: n }, (_, i) => ({
    id: `i${i}`,
    title: `Element ${i} mit etwas Text`,
    columnId: `c${i % 4}`,
    week: `2026-W${String(40 + (i % 12)).padStart(2, '0')}`,
    sortKey: `a${i.toString(36)}`,
    createdAt: at,
    updatedAt: at,
    ...(i % 3 === 0 ? { note: 'Notiz '.repeat(20) } : {}),
  }));
  return { ...emptySyncData(), columns, items } as SyncData;
}

/** A device as the store drives it (base, stamps; no Dexie): one run = diffToOps(base, data) through runSync. */
class Device {
  hlc?: string;
  base: SyncData = emptySyncData();
  data: SyncData = emptySyncData();
  knowledge?: SyncResult['knowledge'];
  constructor(
    readonly id: string,
    readonly t: SyncTransport,
  ) {}
  async sync(now: number): Promise<{ r: SyncResult; ms: number }> {
    const fresh = packHlc(tickHlc(unpackHlc(this.hlc) ?? zeroHlc(this.id), now));
    const start = performance.now();
    const r = await runSync(this.t, { hlc: fresh, outbox: diffToOps(this.base, this.data, fresh, this.id), base: this.base, knowledge: this.knowledge }, this.id, () => now, { cipher, keyFromManifest: true });
    await writeOwnDeviceFile(this.t, { deviceId: this.id, name: this.id, platform: 'web', appVersion: '1.0.0' }, undefined, r.appended, now, r.knowledge?.known, r.ownSeq);
    const ms = performance.now() - start;
    this.hlc = r.hlc;
    this.knowledge = r.knowledge ?? this.knowledge;
    this.base = structuredClone(r.data);
    this.data = structuredClone(r.data);
    return { r, ms };
  }
}

interface Bed {
  name: string;
  device(id: string): SyncTransport;
  /** Requests and bytes so far (GitHub only). */
  traffic?: () => { requests: number; up: number; down: number };
}

function folderBed(): Bed {
  const root = new FakeDir('iCloud Drive/Shoji');
  return { name: 'Ordner-Doppel', device: () => fsaTransport(root) };
}

function icloudBed(): Bed {
  const world = new IcloudWorld({ now: T0 });
  return { name: 'iCloud-Doppel', device: (id) => folderTransport(world.device(id), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after }) };
}

function githubBed(): Bed {
  const gh = new FakeGitHub();
  let requests = 0;
  let up = 0;
  let down = 0;
  const fetch: HttpFetch = async (url, init) => {
    requests++;
    up += init.body ? bytes(init.body) : 0;
    await sleep(REQUEST_MS);
    const r = gh.handle({ method: init.method, url, headers: init.headers, body: init.body } as FakeRequest);
    down += bytes(r.body);
    return { status: r.status, headers: { get: (h: string) => r.headers[h.toLowerCase()] ?? null }, text: async () => r.body };
  };
  const http: HttpPort = { fetch, now: () => Date.now(), browser: false, isOnline: () => true };
  return {
    name: 'GitHub-Doppel (250 ms je Anfrage)',
    device: (id) => httpTransport(githubStore({ owner: gh.owner, repo: gh.repo, dir: 'shoji', token: gh.token, author: id }, http)),
    traffic: () => ({ requests, up, down }),
  };
}

async function first(make: () => Bed, n: number) {
  const bed = make();
  const a = new Device('dev-a', bed.device('dev-a'));
  a.data = board(n, T0);
  const before = bed.traffic?.();
  const up = await a.sync(T0 + MIN);
  const mid = bed.traffic?.();
  const b = new Device('dev-b', bed.device('dev-b'));
  const join = await b.sync(T0 + 2 * MIN);
  const after = bed.traffic?.();
  return {
    speicher: bed.name,
    elemente: n,
    schreibenMs: Math.round(up.ms),
    beitretenMs: Math.round(join.ms),
    abschnitte: up.r.sections.closed,
    gleich: JSON.stringify(b.data.items.length) === JSON.stringify(n),
    ...(before && mid && after ? { anfragenSchreiben: mid.requests - before.requests, anfragenBeitreten: after.requests - mid.requests, kbHoch: Math.round((mid.up - before.up) / 1024), kbRunter: Math.round((after.down - mid.down) / 1024) } : {}),
  };
}

async function images(make: () => Bed, count: number, size: number) {
  const bed = make();
  const t = bed.device('dev-a') as SyncTransport & AssetFileTransport;
  const assetCipher = createAssetCipher(port, WS, key);
  const files = new Map<string, Uint8Array>();
  const records = Array.from({ length: count }, (_, i) => {
    const b = new Uint8Array(size);
    for (let k = 0; k < size; k += 4096) b[k] = (i * 31 + k) & 255;
    b[0] = i & 255;
    b[1] = i >> 8;
    return b;
  });
  const refs = records.map((b) => ({ id: assetIdOf(b), mime: 'image/jpeg' }));
  records.forEach((b, i) => files.set(`full:${refs[i].id}`, b));
  const before = bed.traffic?.();
  const start = performance.now();
  const r = await syncAssetFiles({
    records: refs,
    transport: t,
    cipher: assetCipher,
    uploaded: new Set(),
    local: { has: async (ref) => files.has(`${ref.variant}:${ref.id}`), get: async (ref) => files.get(`${ref.variant}:${ref.id}`), put: async () => undefined },
    maxChars: 50_000_000,
  });
  const ms = performance.now() - start;
  const after = bed.traffic?.();
  return { speicher: bed.name, bilder: count, kbJeBild: Math.round(size / 1024), hochgeladen: r.uploaded.length, ms: Math.round(ms), ...(before && after ? { anfragen: after.requests - before.requests } : {}) };
}

async function live(make: () => Bed, n: number, rounds: number) {
  const bed = make();
  const a = new Device('dev-a', bed.device('dev-a'));
  const b = new Device('dev-b', bed.device('dev-b'));
  a.data = board(n, T0);
  await a.sync(T0 + MIN);
  await b.sync(T0 + 2 * MIN);
  const write: number[] = [];
  const read: number[] = [];
  const reqWrite: number[] = [];
  const reqRead: number[] = [];
  for (let k = 0; k < rounds; k++) {
    const at = T0 + (10 + k) * MIN;
    a.data = { ...a.data, items: a.data.items.map((i) => (i.id === `i${k}` ? { ...i, title: `Geändert ${k}`, updatedAt: at } : i)) };
    const t0 = bed.traffic?.();
    write.push((await a.sync(at)).ms);
    const t1 = bed.traffic?.();
    const rb = await b.sync(at + 20_000);
    read.push(rb.ms);
    const t2 = bed.traffic?.();
    if (t0 && t1 && t2) {
      reqWrite.push(t1.requests - t0.requests);
      reqRead.push(t2.requests - t1.requests);
    }
    if (!rb.r.data.items.some((i) => i.title === `Geändert ${k}`)) throw new Error('Änderung nicht gelesen');
  }
  return {
    speicher: bed.name,
    elemente: n,
    schreibenMsMedian: Math.round(median(write)),
    schreibenMsMax: Math.round(Math.max(...write)),
    lesenMsMedian: Math.round(median(read)),
    lesenMsMax: Math.round(Math.max(...read)),
    ...(reqWrite.length ? { anfragenSchreiben: median(reqWrite), anfragenLesen: median(reqRead) } : {}),
  };
}

/** A memory folder that counts the bytes each write puts there (an append writes the whole file: folder, HTTP). */
class CountingFolder extends MemoryTransport {
  log = 0;
  snapshot = 0;
  file = 0;
  override async appendLog(name: string, text: string) {
    await super.appendLog(name, text);
    this.log += bytes(this.logs.get(name) ?? '');
  }
  override async writeLog(name: string, text: string) {
    await super.writeLog(name, text);
    this.log += bytes(text);
  }
  override async writeSnapshot(name: string, text: string) {
    await super.writeSnapshot(name, text);
    this.snapshot += bytes(text);
  }
  override async writeFile(path: string, text: string) {
    await super.writeFile(path, text);
    this.file += bytes(text);
  }
}

async function quiet(n: number, days: number) {
  const f = new CountingFolder();
  const a = new Device('dev-a', f);
  const b = new Device('dev-b', f);
  a.data = board(n, T0);
  const firstRun = await a.sync(T0 + MIN);
  const firstBytes = { log: f.log, snapshot: f.snapshot, file: f.file };
  await b.sync(T0 + 2 * MIN);
  // B goes offline for `days`; A makes a small run every 10 minutes with 1 to 3 changes
  const perRun: number[] = [];
  const snapshotRuns: { at: number; bytes: number; occasion: string }[] = [];
  let compactions = 0;
  let compacted = 0;
  let total = 0;
  let maxParts = 0;
  let maxPartBytes = 0;
  const runs = (days * DAY) / (10 * MIN);
  for (let k = 0; k < runs; k++) {
    const at = T0 + 10 * MIN + k * 10 * MIN;
    for (let c = 0; c <= k % 3; c++) {
      const id = `i${(k * 7 + c) % n}`;
      a.data = { ...a.data, items: a.data.items.map((i) => (i.id === id ? { ...i, title: `Lauf ${k}/${c}`, updatedAt: at } : i)) };
    }
    const before = { log: f.log, snapshot: f.snapshot, file: f.file };
    const { r } = await a.sync(at);
    const run = f.log - before.log + (f.file - before.file);
    perRun.push(run);
    total += run + (f.snapshot - before.snapshot);
    if (f.snapshot > before.snapshot) snapshotRuns.push({ at: Math.round((at - T0) / HOUR), bytes: f.snapshot - before.snapshot, occasion: r.snapshotOccasion ?? '' });
    if (r.compacted) {
      compactions++;
      compacted += r.compacted;
    }
    maxParts = Math.max(maxParts, r.sections.closed + 1);
    maxPartBytes = Math.max(maxPartBytes, r.sections.bytes);
  }
  // B comes back: everything there
  const back = await b.sync(T0 + (days + 1) * DAY);
  return {
    elemente: n,
    tage: days,
    ersterAbgleich: { kbLog: Math.round(firstBytes.log / 1024), kbSnapshot: Math.round(firstBytes.snapshot / 1024), kbGeraetedatei: Math.round(firstBytes.file / 1024), abschnitte: firstRun.r.sections.closed },
    kleinerAbgleich: { laeufe: perRun.length, kbMedian: +(median(perRun) / 1024).toFixed(1), kbMax: +(Math.max(...perRun) / 1024).toFixed(1), ueber64kb: perRun.filter((x) => x > 64 * 1024).length },
    snapshotAnlaesse: { anzahl: snapshotRuns.length, kbJe: snapshotRuns.length ? Math.round(median(snapshotRuns.map((s) => s.bytes)) / 1024) : 0, anlaesse: [...new Set(snapshotRuns.map((s) => s.occasion))] },
    verdichtung: { laeufe: compactions, zeilen: compacted, hoechstensTeile: maxParts, hoechstensKbTeile: Math.round(maxPartBytes / 1024) },
    kbJeStunde: +(total / 1024 / (days * 24)).toFixed(1),
    stillesGeraetHatAlles: back.r.data.items.length === n && JSON.stringify(back.r.data.items) === JSON.stringify(a.data.items),
  };
}

async function main() {
  const args = process.argv.slice(2);
  const only = args.find((x) => x.startsWith('--nur='))?.slice(6);
  const out: Record<string, unknown> = { t: new Date().toISOString(), node: process.version, anfrageMs: REQUEST_MS };
  const want = (k: string) => !only || only.split(',').includes(k);
  const beds = [folderBed, icloudBed, githubBed];
  if (want('first')) {
    out.erster = [];
    for (const n of [1074, 5000]) for (const make of beds) (out.erster as unknown[]).push(await first(make, n));
  }
  if (want('images')) out.bilder = [await images(folderBed, 50, 250 * 1024), await images(githubBed, 50, 250 * 1024)];
  if (want('live')) out.live = [await live(folderBed, 1074, 5), await live(icloudBed, 1074, 5), await live(githubBed, 1074, 3)];
  if (want('quiet')) out.still = [await quiet(1074, 7)];
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
}

void main().catch((e: unknown) => {
  process.stderr.write(`${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`);
  process.exit(1);
});
