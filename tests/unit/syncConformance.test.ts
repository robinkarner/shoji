// Storage conformance series (r13-su1 requirements 2, 3 and 5; ADR 0023): the same cases against every storage adapter of
// tests/unit/syncAdapters.ts – the reference store in memory, GitHub, WebDAV, Dropbox, OneDrive, Google Drive, the folder in
// the browser and the iCloud folder (r13-sic1) – and against the difficult stand-in (listings up to 10 s late, conflict copies,
// duplicate and swapped delivery). Each case drives devices of the engine alone (runSync, workspace, media files) over the
// adapter's transports, as the app does. Cases that do not apply to an adapter (an HTTP status for a folder) name their reason
// in NOT_APPLICABLE. The counter-checks at the end show that a wrong adapter fails: one without „only when missing“, a folder
// adapter that reads placeholders as missing, a delayed folder that does not say so.

import { describe, expect, it } from 'vitest';

import type { Column, Item } from '../../src/core/domain/types';
import { assetIdOf } from '../../src/core/media/assets';
import { createCipher, type WorkspaceKey } from '../../src/core/sync/aesGcm';
import { type AssetCipher, createAssetCipher, downloadAssetFile, uploadAssetFile } from '../../src/core/sync/assetFiles';
import { type CipherPort, sealLine } from '../../src/core/sync/cipher';
import { runSync, type SyncOptions, type SyncResult } from '../../src/core/sync/engine';
import { FileStoreError } from '../../src/core/sync/fileStore';
import { packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { createLogLine } from '../../src/core/sync/logCodec';
import { diffToOps, putOps } from '../../src/core/sync/ops';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import { MANIFEST_FILE, type SyncTransport } from '../../src/core/sync/transport';
import { createWorkspace, encodeManifest, inspectTarget, type ListSettle, parseManifest, unlockWorkspace } from '../../src/core/sync/workspace';
import { CloudFolder } from '../fakes/cloudFolder';
import { cloudFolderBed, HARD_ADAPTER, ICLOUD_ADAPTER, type StorageAdapter, type StorageBed, STORAGE_ADAPTERS } from './syncAdapters';
import { webCryptoPort } from './webCryptoPort';

const port = webCryptoPort();
const ASSET_MAX_CHARS = 8 * 1024 * 1024;

const settleOf = (bed: StorageBed): ListSettle => ({ sleep: (ms) => bed.wait(ms) });

/** A device of the engine alone: base = last synced state, ops = diffToOps(base, now), like the app's first-sync path. */
class Dev {
  hlc?: string;
  base: SyncData = emptySyncData();
  data: SyncData = emptySyncData();
  cipher?: CipherPort;
  assets?: AssetCipher;
  workspaceId?: string;
  last?: SyncResult;
  constructor(
    readonly id: string,
    public t: SyncTransport,
    readonly bed: StorageBed,
  ) {}

  /** A new encrypted workspace; '' when the manifest was there already (createFile false). */
  async create(): Promise<string> {
    const state = await inspectTarget(this.t, settleOf(this.bed));
    expect(state.kind).toBe('empty');
    const w = await createWorkspace(port, this.id, this.bed.now());
    const created = await this.t.createFile(MANIFEST_FILE, encodeManifest(w.manifest));
    if (created) this.useKey(w.manifest.workspaceId, w.key);
    return created ? w.recoveryCode : '';
  }

  async join(code: string): Promise<void> {
    const state = await inspectTarget(this.t, settleOf(this.bed));
    if (state.kind !== 'workspace') throw new Error(`kein Arbeitsbereich, sondern ${state.kind}`);
    const r = await unlockWorkspace(port, state.manifest, code);
    if (!r.ok) throw new Error(r.message);
    this.useKey(state.manifest.workspaceId, r.key);
  }

  useKey(workspaceId: string, key: WorkspaceKey): void {
    this.workspaceId = workspaceId;
    this.cipher = createCipher(port, workspaceId, key);
    this.assets = createAssetCipher(port, workspaceId, key);
  }

  edit(change: (d: SyncData) => SyncData): void {
    this.data = change(structuredClone(this.data));
  }

  /** One run; a failed condition (a second writer) once more at once, as the app does (syncStore.run). */
  async sync(options: SyncOptions = {}): Promise<SyncResult> {
    try {
      return await this.runOnce(options);
    } catch (e) {
      if (!(e instanceof FileStoreError && e.kind === 'conflict')) throw e;
      return this.runOnce(options);
    }
  }

  private async runOnce(options: SyncOptions): Promise<SyncResult> {
    const fresh = packHlc(tickHlc(unpackHlc(this.hlc) ?? zeroHlc(this.id), this.bed.now()));
    const ops = diffToOps(this.base, this.data, fresh, this.id);
    const r = await runSync(this.t, { hlc: fresh, outbox: ops }, this.id, () => this.bed.now(), { cipher: this.cipher, keyFromManifest: true, ...options });
    this.hlc = r.hlc;
    this.base = structuredClone(r.data);
    this.data = structuredClone(r.data);
    this.last = r;
    return r;
  }
}

const T = Date.UTC(2026, 10, 13, 8, 0, 0);
const column: Column = { id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: T, updatedAt: T };
const item = (id: string, over: Partial<Item> = {}): Item => ({ id, title: `Element ${id}`, columnId: 'c1', week: '2026-W46', sortKey: `a${id}`, createdAt: T, updatedAt: T, ...over });
const titles = (d: SyncData) => d.items.map((i) => i.title).sort();
/** Names without the copies a cloud client leaves („dev-a (2).json“; the difficult stand-in makes them on purpose). */
const withoutCopies = (names: string[]) => names.filter((n) => !/ \(\d+\)/.test(n));
const sameData = (d: SyncData) => ({ columns: d.columns, items: [...d.items].sort((a, b) => (a.id < b.id ? -1 : 1)), settings: d.settings });

/** A workspace with one column and two items on A, B joined and synced – the start of most cases. */
async function pair(adapter: StorageAdapter) {
  const bed = await adapter.create();
  const a = new Dev('dev-a', bed.device('a'), bed);
  const code = await a.create();
  expect(code).not.toBe('');
  a.edit((d) => ({ ...d, columns: [column], items: [item('1'), item('2')], settings: { snapMinutes: 15 } }));
  await a.sync();
  await bed.settle();
  const b = new Dev('dev-b', bed.device('b'), bed);
  await b.join(code);
  await b.sync();
  expect(titles(b.data)).toEqual(['Element 1', 'Element 2']);
  return { bed, a, b, code };
}

/** Everyone syncs, the store settles – twice, so late listings and conflict copies have arrived everywhere. */
async function converge(bed: StorageBed, devs: Dev[]): Promise<void> {
  for (let round = 0; round < 3; round++) {
    for (const d of devs) await d.sync();
    await bed.settle();
  }
}

interface Case {
  name: string;
  /** Applies to this adapter (true) or not – then the reason. */
  applies?: (a: StorageAdapter) => true | string;
  run(adapter: StorageAdapter): Promise<void>;
}

const httpOnly = (a: StorageAdapter): true | string => (a.kind === 'http' ? true : 'kein HTTP: Statuscodes, Netz und Anmeldung gibt es bei einem Ordner nicht');

const CASES: Case[] = [
  {
    name: 'Grundfunktionen: auflisten, lesen, ganz schreiben, nur anlegen, anhängen, Medien; ein zweites Gerät sieht es',
    async run(adapter) {
      const bed = await adapter.create();
      const a = bed.device('a');
      const b = bed.device('b');
      expect(await a.listFiles('')).toEqual([]);
      expect(await a.listLogs()).toEqual([]);
      expect(await a.listSnapshots()).toEqual([]);
      expect(await a.readFile(MANIFEST_FILE)).toBeUndefined();
      expect(await a.readLog('dev-a.jsonl')).toBe('');
      expect(await a.readSnapshot('dev-a.json')).toBeUndefined();
      expect(await a.listFiles('devices')).toEqual([]);
      expect(await a.createFile(MANIFEST_FILE, 'eins')).toBe(true);
      expect(await a.createFile(MANIFEST_FILE, 'zwei')).toBe(false);
      expect(await a.readFile(MANIFEST_FILE)).toBe('eins');
      await a.writeFile('devices/dev-a.json', '{}');
      await a.writeFile('devices/dev-a.json', '{"n":1}');
      expect(await a.readFile('devices/dev-a.json')).toBe('{"n":1}');
      await a.appendLog('dev-a.jsonl', 'x\n');
      await a.appendLog('dev-a.jsonl', 'y\n');
      expect(await a.readLog('dev-a.jsonl')).toBe('x\ny\n');
      await a.writeLog('dev-a.jsonl', 'neu\n');
      expect(await a.readLog('dev-a.jsonl')).toBe('neu\n');
      await a.writeSnapshot('dev-a.json', '{"s":1}');
      expect(withoutCopies(await a.listSnapshots())).toEqual(['dev-a.json']);
      const asset = `assets/ab/${'ab'.repeat(32)}.json`;
      expect(await a.writeAsset!(asset, 'Bild')).toBe(true);
      expect(await a.writeAsset!(asset, 'Bild')).toBe(false);
      expect(await a.listFiles('')).toEqual(['assets/', 'devices/', 'log/', 'manifest.json', 'snapshot/']);
      await bed.settle();
      expect(await b.readFile(MANIFEST_FILE)).toBe('eins');
      expect(await b.createFile(MANIFEST_FILE, 'drei')).toBe(false);
      expect(withoutCopies(await b.listLogs())).toEqual(['dev-a.jsonl']);
      expect(await b.readLog('dev-a.jsonl')).toBe('neu\n');
      expect(await b.readSnapshot('dev-a.json')).toBe('{"s":1}');
      expect(withoutCopies(await b.listFiles('devices'))).toEqual(['dev-a.json']);
      expect(await b.readAsset!(asset)).toBe('Bild');
      expect(await b.writeAsset!(asset, 'Bild')).toBe(false);
    },
  },
  {
    name: 'Sonderzeichen: Umlaute, Emoji, Zeilenenden, Anführungszeichen kommen genau so zurück; Konfliktkopien mit Leerzeichen und Klammern werden gelistet und gelesen; unsichere Namen nie geschrieben',
    async run(adapter) {
      const bed = await adapter.create();
      const a = bed.device('a');
      const text = 'Grüße 😀 – „Zitat“ \\ "quote"   \t Tab\r\nCRLF\nÄÖÜß €\n';
      await a.writeFile('devices/dev-a.json', text);
      await a.appendLog('dev-a.jsonl', text);
      await a.writeSnapshot('dev-a.json', text);
      bed.put('log/dev-a (1).jsonl', 'Kopie ä\n');
      bed.put('snapshot/dev-b 2.json', '{"ö":1}');
      await bed.settle();
      for (const t of [a, bed.device('b')]) {
        expect(await t.readFile('devices/dev-a.json')).toBe(text);
        expect(await t.readLog('dev-a.jsonl')).toBe(text);
        expect(await t.readSnapshot('dev-a.json')).toBe(text);
        expect(await t.listLogs()).toEqual(['dev-a (1).jsonl', 'dev-a.jsonl']);
        expect(await t.readLog('dev-a (1).jsonl')).toBe('Kopie ä\n');
        expect(await t.listSnapshots()).toEqual(['dev-a.json', 'dev-b 2.json']);
        expect(await t.readSnapshot('dev-b 2.json')).toBe('{"ö":1}');
      }
      await expect(a.appendLog('Dev A.jsonl', 'x')).rejects.toThrow();
      await expect(a.writeFile('../raus.json', 'x')).rejects.toThrow();
      await expect(a.writeSnapshot('a/b.json', 'x')).rejects.toThrow();
    },
  },
  {
    name: 'Manifest nur einmal: zwei erste Geräte legen im selben Moment an – genau eines gewinnt',
    applies: (a) => (a.atomicCreate ? true : 'kein atomares „nur anlegen“ (Ordner: der Cloud-Client entscheidet später, Befund R13-SU1-B1); dafür gilt der Fall „nacheinander“ und „gleiches Manifest für alle“'),
    async run(adapter) {
      const bed = await adapter.create();
      const [x, y] = await Promise.all([bed.device('a').createFile(MANIFEST_FILE, 'A'), bed.device('b').createFile(MANIFEST_FILE, 'B')]);
      expect([x, y].filter(Boolean)).toHaveLength(1);
      await bed.settle();
      expect(bed.dump().get(MANIFEST_FILE)).toBe(x ? 'A' : 'B');
      expect(await bed.device('c').readFile(MANIFEST_FILE)).toBe(x ? 'A' : 'B');
    },
  },
  {
    name: 'Manifest nacheinander: das zweite Gerät findet den Arbeitsbereich, legt nie ein zweites Manifest an und tritt mit dem Schlüssel bei',
    async run(adapter) {
      const bed = await adapter.create();
      const a = new Dev('dev-a', bed.device('a'), bed);
      const code = await a.create();
      await a.sync();
      const manifest = bed.dump().get(MANIFEST_FILE);
      await bed.settle();
      const b = new Dev('dev-b', bed.device('b'), bed);
      const state = await inspectTarget(b.t, settleOf(bed));
      expect(state).toMatchObject({ kind: 'workspace', manifest: { workspaceId: a.workspaceId } });
      const other = await createWorkspace(port, 'dev-b', bed.now());
      expect(await b.t.createFile(MANIFEST_FILE, encodeManifest(other.manifest))).toBe(false);
      await bed.settle();
      expect(bed.dump().get(MANIFEST_FILE)).toBe(manifest);
      await b.join(code);
      expect(b.workspaceId).toBe(a.workspaceId);
    },
  },
  {
    name: 'Gleiches Manifest für alle: legen zwei Geräte zugleich an, lesen danach alle dasselbe, und es ist eines der beiden',
    async run(adapter) {
      const bed = await adapter.create();
      const a = new Dev('dev-a', bed.device('a'), bed);
      const b = new Dev('dev-b', bed.device('b'), bed);
      await Promise.all([a.create(), b.create()]);
      await bed.settle();
      const seen = await Promise.all([a, b, new Dev('dev-c', bed.device('c'), bed)].map(async (d) => parseManifest((await d.t.readFile(MANIFEST_FILE)) ?? '')));
      const ids = seen.map((s) => (s.ok ? s.manifest.workspaceId : 'kaputt'));
      expect(new Set(ids).size).toBe(1);
      expect([a.workspaceId, b.workspaceId]).toContain(ids[0]);
    },
  },
  {
    name: 'Liste kommt verzögert: ein frisches Gerät hält den Ordner nie für leer, solange das Manifest unterwegs ist',
    async run(adapter) {
      const bed = await adapter.create();
      const a = new Dev('dev-a', bed.device('a'), bed);
      await a.create();
      await a.sync();
      const c = bed.device('c');
      // one look alone never says „empty“ where the listing may lag
      if (adapter.delayedListing) expect((await inspectTarget(c)).kind).not.toBe('empty');
      expect(await inspectTarget(c, settleOf(bed))).toMatchObject({ kind: 'workspace', manifest: { workspaceId: a.workspaceId } });
    },
  },
  {
    name: 'Ende zu Ende mit drei Geräten: anlegen, beitreten, ändern, löschen, Konflikt, Bild',
    async run(adapter) {
      const { bed, a, b, code } = await pair(adapter);
      const bytes = Uint8Array.from({ length: 3000 }, (_, i) => (i * 7) & 255);
      const ref = { id: assetIdOf(bytes), variant: 'full' as const };
      expect(await uploadAssetFile(a.t as Required<SyncTransport>, a.assets!, ref, bytes, ASSET_MAX_CHARS)).toBe('written');
      a.edit((d) => ({ ...d, items: [...d.items, item('3')] }));
      await a.sync();
      await bed.settle();
      const c = new Dev('dev-c', bed.device('c'), bed);
      await c.join(code);
      await c.sync();
      await b.sync();
      // B renames and deletes, C renames the same item a little later (C wins), A writes a note
      b.edit((d) => ({ ...d, items: d.items.filter((i) => i.id !== '2').map((i) => (i.id === '1' ? { ...i, title: 'Von B', updatedAt: bed.now() } : i)) }));
      await b.sync();
      await bed.wait(1000);
      c.edit((d) => ({ ...d, items: d.items.map((i) => (i.id === '1' ? { ...i, title: 'Von C', updatedAt: bed.now() } : i)) }));
      await c.sync();
      a.edit((d) => ({ ...d, items: d.items.map((i) => (i.id === '3' ? { ...i, note: 'Notiz von A', updatedAt: bed.now() } : i)) }));
      await a.sync();
      await converge(bed, [a, b, c]);
      for (const d of [a, b, c]) {
        expect(titles(d.data)).toEqual(['Element 3', 'Von C']);
        expect(d.data.items.find((i) => i.id === '3')?.note).toBe('Notiz von A');
        expect(sameData(d.data)).toEqual(sameData(a.data));
        expect(d.last?.quarantine).toEqual([]);
      }
      expect(await downloadAssetFile(c.t as Required<SyncTransport>, c.assets!, ref)).toEqual(bytes);
    },
  },
  {
    name: 'Snapshot über 1 MB: ein Gerät tritt einem großen Arbeitsbereich bei und bekommt alles',
    async run(adapter) {
      const bed = await adapter.create();
      const a = new Dev('dev-a', bed.device('a'), bed);
      const code = await a.create();
      const note = 'Notiz mit Umlauten äöü und etwas mehr Text, '.repeat(25).slice(0, 1000);
      const items = Array.from({ length: 800 }, (_, i) => item(String(i), { title: `Element ${i} – größer`, note }));
      a.edit((d) => ({ ...d, columns: [column], items }));
      await a.sync();
      expect(bed.dump().get('snapshot/dev-a.json')?.length ?? 0).toBeGreaterThan(1_000_000);
      await bed.settle();
      const b = new Dev('dev-b', bed.device('b'), bed);
      await b.join(code);
      const r = await b.sync();
      expect(r.data.items).toHaveLength(800);
      expect(r.quarantine).toEqual([]);
    },
  },
  {
    name: 'Fehlende Datei (404): was fehlt oder zwischen Liste und Lesen verschwindet, gilt als fehlend, nie als Fehler',
    async run(adapter) {
      const { bed, a, b } = await pair(adapter);
      const t = bed.device('c');
      expect(await t.readFile('devices/fehlt.json')).toBeUndefined();
      expect(await t.readSnapshot('fehlt.json')).toBeUndefined();
      expect(await t.readLog('fehlt.jsonl')).toBe('');
      expect(await t.listFiles('gibts-nicht')).toEqual([]);
      bed.put('devices/weg.json', '{}');
      await bed.settle();
      expect(await t.listFiles('devices')).toContain('weg.json');
      bed.remove('devices/weg.json');
      expect(await t.readFile('devices/weg.json')).toBeUndefined();
      // A's snapshot gone: its log carries everything, B goes on
      bed.remove('snapshot/dev-a.json');
      await bed.settle();
      const r = await b.sync();
      expect(titles(r.data)).toEqual(['Element 1', 'Element 2']);
      await a.sync();
    },
  },
  {
    name: 'Zweite Schreiberin (409/412): ändert jemand die eigene Datei, wird nichts überschrieben, und der nächste Lauf zählt weiter',
    async run(adapter) {
      const { bed, a, b } = await pair(adapter);
      const seq = a.last!.devices.find((d) => d.deviceId === 'dev-a')!.seq;
      const [op] = putOps('item', [item('9', { title: 'Zweiter Tab' })], packHlc(tickHlc(unpackHlc(a.hlc)!, bed.now())), 'dev-a');
      const extra = await sealLine(createLogLine(op, seq + 1), a.cipher!);
      bed.put('log/dev-a.jsonl', `${bed.dump().get('log/dev-a.jsonl') ?? ''}${extra}`);
      await bed.settle();
      a.edit((d) => ({ ...d, items: [...d.items, item('4')] }));
      await a.sync();
      expect(bed.dump().get('log/dev-a.jsonl')).toContain(extra);
      await converge(bed, [a, b]);
      expect(titles(b.data)).toEqual(['Element 1', 'Element 2', 'Element 4', 'Zweiter Tab']);
      expect(b.last?.quarantine).toEqual([]);
      expect(a.last?.quarantine).toEqual([]);
    },
  },
  {
    name: 'Abgerissene Datei: das eigene Log kam nur halb an – der Lauf repariert es, nichts geht verloren',
    async run(adapter) {
      const { bed, a, b } = await pair(adapter);
      const log = bed.dump().get('log/dev-a.jsonl')!;
      bed.put('log/dev-a.jsonl', log.slice(0, log.length - 40)); // cut inside the last line
      await bed.settle();
      a.t = bed.device('a2'); // after a restart (the transport knows nothing)
      const r = await a.sync();
      expect(r.repaired).toBe(true);
      expect(titles(r.data)).toEqual(['Element 1', 'Element 2']);
      await converge(bed, [a, b]);
      expect(sameData(b.data)).toEqual(sameData(a.data));
    },
  },
  {
    name: 'Platzhalter (Ordner): eine Datei, deren Inhalt noch nicht da ist, wird abgewartet – nie leer, nie fehlend',
    applies: (a) => (a.kind === 'folder' ? true : 'kein Ordner: ein HTTP-Speicher liefert eine Datei ganz oder gar nicht'),
    async run(adapter) {
      const { bed, a, b, code } = await pair(adapter);
      a.edit((d) => ({ ...d, items: [...d.items, item('5')] }));
      await a.sync();
      await bed.settle();
      bed.placeholder!('log/dev-a.jsonl');
      bed.placeholder!('snapshot/dev-a.json');
      const before = structuredClone(b.data);
      await expect(b.sync()).rejects.toMatchObject({ kind: 'waiting' });
      expect(b.data).toEqual(before);
      // a fresh device: only the manifest's placeholder – the folder waits, it is never empty
      bed.placeholder!(MANIFEST_FILE);
      const c = new Dev('dev-c', bed.device('c'), bed);
      expect(await inspectTarget(c.t, settleOf(bed))).toEqual({ kind: 'waiting' });
      for (const p of ['log/dev-a.jsonl', 'snapshot/dev-a.json', MANIFEST_FILE]) bed.download!(p);
      await bed.settle();
      expect(titles((await b.sync()).data)).toEqual(['Element 1', 'Element 2', 'Element 5']);
      await c.join(code);
      expect(titles((await c.sync()).data)).toEqual(['Element 1', 'Element 2', 'Element 5']);
    },
  },
  {
    name: 'Zugriff weg (Ordner): ohne Berechtigung endet der Lauf mit dem Fehler des Ordners (Browser NotAllowedError, iOS „forbidden“), nichts halb geschrieben; danach geht es weiter',
    applies: (a) => (a.revocable ? true : 'nur ein Ordner (Browser, iOS) hat eine Berechtigung, die verloren gehen kann'),
    async run(adapter) {
      const { bed, a, b } = await pair(adapter);
      a.edit((d) => ({ ...d, items: [...d.items, item('6')] }));
      const before = bed.dump();
      bed.folder!.deny();
      await expect(a.sync()).rejects.toMatchObject(bed.folder!.deniedAs);
      expect(bed.dump()).toEqual(before);
      bed.folder!.clear();
      await converge(bed, [a, b]);
      expect(titles(b.data)).toContain('Element 6');
    },
  },
  {
    name: '401 und 403: der Lauf endet mit „auth“ bzw. „forbidden“, nichts halb geschrieben; danach gleicht er ab',
    applies: httpOnly,
    async run(adapter) {
      const { bed, a, b } = await pair(adapter);
      a.edit((d) => ({ ...d, items: [...d.items, item('7')] }));
      for (const kind of ['auth', 'forbidden'] as const) {
        const before = bed.dump();
        bed.http!.fault(kind, { on: 'write', times: Number.POSITIVE_INFINITY });
        await expect(a.sync()).rejects.toMatchObject({ kind });
        expect(bed.dump()).toEqual(before);
        bed.http!.clear();
      }
      await converge(bed, [a, b]);
      expect(titles(b.data)).toContain('Element 7');
      expect(b.last?.quarantine).toEqual([]);
    },
  },
  {
    name: '429 mit Retry-After: der Speicher wartet genau so lange und macht weiter; über 60 s endet der Lauf mit der Wartezeit',
    applies: httpOnly,
    async run(adapter) {
      const { bed, a } = await pair(adapter);
      a.edit((d) => ({ ...d, items: [...d.items, item('8')] }));
      bed.http!.fault('rate-limit', { on: 'write', retryAfterS: 3 });
      await a.sync();
      expect(bed.sleeps).toContain(3000);
      a.edit((d) => ({ ...d, items: [...d.items, item('9')] }));
      bed.http!.fault('rate-limit', { on: 'write', retryAfterS: 120 });
      await expect(a.sync()).rejects.toMatchObject({ kind: 'rate-limit', retryAfterMs: 120_000 });
      bed.http!.clear();
      expect(titles((await a.sync()).data)).toContain('Element 9');
    },
  },
  {
    name: 'Netzabbruch: „offline“, nichts geschrieben; danach gleicht er ab',
    applies: httpOnly,
    async run(adapter) {
      const { bed, a, b } = await pair(adapter);
      a.edit((d) => ({ ...d, items: [...d.items, item('10')] }));
      const before = bed.dump();
      bed.http!.fault('offline', { times: Number.POSITIVE_INFINITY });
      await expect(a.sync()).rejects.toMatchObject({ kind: 'offline' });
      expect(bed.dump()).toEqual(before);
      bed.http!.clear();
      await converge(bed, [a, b]);
      expect(titles(b.data)).toContain('Element 10');
    },
  },
  {
    name: 'Abgerissener Upload (auch beim Wechsel in den Hintergrund): die Antwort geht nach dem Speichern verloren – keine doppelte Nummer, nichts verloren',
    applies: httpOnly,
    async run(adapter) {
      const { bed, a, b } = await pair(adapter);
      a.edit((d) => ({ ...d, items: [...d.items, item('11')] }));
      bed.http!.fault('lost-answer', { on: 'write' });
      await expect(a.sync()).rejects.toMatchObject({ kind: 'offline' });
      a.edit((d) => ({ ...d, items: [...d.items, item('12')] }));
      await converge(bed, [a, b]);
      expect(titles(b.data)).toEqual(['Element 1', 'Element 11', 'Element 12', 'Element 2']);
      for (const d of [a, b]) expect(d.last?.quarantine).toEqual([]);
    },
  },
  {
    name: 'GitHub: ein 409 durch einen Wettlauf auf dem Zweig (andere Datei) wird nach kurzer, zufälliger Wartezeit wiederholt, kein Konflikt',
    applies: (a) => (a.name === 'GitHub' ? true : 'nur GitHub schreibt jede Datei als Commit auf einen gemeinsamen Zweig'),
    async run(adapter) {
      const { bed, a, b } = await pair(adapter);
      a.edit((d) => ({ ...d, items: [...d.items, item('13')] }));
      bed.http!.fault('race', { on: 'write' });
      await a.sync();
      expect(bed.sleeps).toHaveLength(1);
      expect(bed.sleeps[0]).toBeGreaterThanOrEqual(500);
      expect(bed.sleeps[0]).toBeLessThanOrEqual(1000);
      await converge(bed, [a, b]);
      expect(titles(b.data)).toContain('Element 13');
    },
  },
];

/** Every case that does not apply to an adapter names why (shown in the Nachweis). */
const NOT_APPLICABLE: string[] = [];

for (const adapter of [...STORAGE_ADAPTERS, HARD_ADAPTER]) {
  describe(`Speicher-Vertrag: ${adapter.name}`, () => {
    for (const c of CASES) {
      const applies = c.applies?.(adapter) ?? true;
      if (applies !== true) {
        NOT_APPLICABLE.push(`${adapter.name} · ${c.name.split(':')[0]}: ${applies}`);
        continue;
      }
      it(c.name, () => c.run(adapter));
    }
  });
}

/** Every method of `t` bound to it (a class instance loses its methods in a spread). */
function delegate(t: SyncTransport): SyncTransport {
  return {
    ...(t.delayedListing ? { delayedListing: true } : {}),
    listLogs: () => t.listLogs(),
    readLog: (n) => t.readLog(n),
    appendLog: (n, x) => t.appendLog(n, x),
    writeLog: (n, x) => t.writeLog(n, x),
    listSnapshots: () => t.listSnapshots(),
    readSnapshot: (n) => t.readSnapshot(n),
    writeSnapshot: (n, x) => t.writeSnapshot(n, x),
    readFile: (p) => t.readFile(p),
    writeFile: (p, x) => t.writeFile(p, x),
    createFile: (p, x) => t.createFile(p, x),
    listFiles: (d) => t.listFiles(d),
    ...(t.readAsset ? { readAsset: (p: string) => t.readAsset!(p) } : {}),
    ...(t.writeAsset ? { writeAsset: (p: string, x: string) => t.writeAsset!(p, x) } : {}),
  };
}

/** A folder adapter's transport that reads a placeholder as missing (the wrong way: an empty log, no snapshot, no manifest). */
function placeholdersAsMissing(t: SyncTransport): SyncTransport {
  const swallow =
    <A extends unknown[], R>(fn: (...a: A) => Promise<R>, missing: R) =>
    async (...a: A) => {
      try {
        return await fn(...a);
      } catch (e) {
        if (e instanceof FileStoreError && e.kind === 'waiting') return missing;
        throw e;
      }
    };
  return { ...t, readLog: swallow(t.readLog.bind(t), ''), readSnapshot: swallow(t.readSnapshot.bind(t), undefined), readFile: swallow(t.readFile.bind(t), undefined) };
}

describe('Gegenproben: ein falscher Adapter fällt durch', () => {
  const caseNamed = (start: string) => CASES.find((c) => c.name.startsWith(start))!;

  /**
   * R13-SU1-B5: the wrong adapter fails at the check that the case is about (`because`, the assertion's message), and the right
   * adapter passes the same case – so a counter-check never stays green for another reason (set-up, pair).
   */
  async function failsBecause(start: string, wrong: StorageAdapter, because: RegExp, right: StorageAdapter): Promise<void> {
    await expect(caseNamed(start).run(wrong)).rejects.toThrow(because);
    await expect(caseNamed(start).run(right)).resolves.toBeUndefined();
  }

  it('ohne „nur anlegen, wenn sie fehlt“ (createFile überschreibt): der Fall „Manifest nacheinander“ schlägt fehl', async () => {
    const reference = STORAGE_ADAPTERS[0];
    const overwriting: StorageAdapter = {
      ...reference,
      name: 'Falsch: überschreibt',
      async create() {
        const bed = await reference.create();
        return {
          ...bed,
          device: (name) => {
            const t = delegate(bed.device(name));
            return { ...t, createFile: async (path: string, text: string) => (await t.writeFile(path, text), true) };
          },
        };
      },
    };
    // B overwrites A's manifest (createFile says „created“); two first devices both win
    await failsBecause('Manifest nacheinander', overwriting, /expected true to be false/, reference);
    await failsBecause('Manifest nur einmal', overwriting, /to have a length of 1 but got 2/, reference);
  });

  it('ein Ordner-Adapter, der Platzhalter als fehlend liest: der Fall „Platzhalter“ schlägt fehl – an der Attrappe und am Ordner im Web', async () => {
    const hardBed = () => cloudFolderBed(new CloudFolder({ maxDelayMs: 10_000, seed: 3 }));
    const lenient: StorageAdapter = {
      ...HARD_ADAPTER,
      name: 'Falsch: Platzhalter fehlen',
      async create() {
        const bed = hardBed();
        return { ...bed, device: (name) => placeholdersAsMissing(bed.device(name)) };
      },
    };
    // the run reads the placeholder as missing and goes on instead of waiting
    const resolvedInstead = /resolved .* instead of rejecting/;
    await failsBecause('Platzhalter', lenient, resolvedInstead, { ...HARD_ADAPTER, create: async () => hardBed() });
    // the same wrong reader on the real adapter of the folder in the browser (fsaTransport)
    const webFolder = STORAGE_ADAPTERS.find((a) => a.name === 'Ordner im Web')!;
    const webLenient: StorageAdapter = {
      ...webFolder,
      name: 'Falsch: Ordner im Web, Platzhalter fehlen',
      async create() {
        const bed = await webFolder.create();
        return { ...bed, device: (name) => placeholdersAsMissing(bed.device(name)) };
      },
    };
    await failsBecause('Platzhalter', webLenient, resolvedInstead, webFolder);
    // r13-sic1: and on the iCloud folder (folderTransport over the module double)
    const icloudLenient: StorageAdapter = {
      ...ICLOUD_ADAPTER,
      name: 'Falsch: iCloud-Ordner, Platzhalter fehlen',
      async create() {
        const bed = await ICLOUD_ADAPTER.create();
        return { ...bed, device: (name) => placeholdersAsMissing(bed.device(name)) };
      },
    };
    await failsBecause('Platzhalter', icloudLenient, resolvedInstead, ICLOUD_ADAPTER);
  });

  it('ein verzögerter Ordner, der es nicht sagt (ohne delayedListing): der Fall „Liste kommt verzögert“ schlägt fehl', async () => {
    const lateBed = () => cloudFolderBed(new CloudFolder({ maxDelayMs: 10_000, seed: 5 }));
    const silent: StorageAdapter = {
      ...HARD_ADAPTER,
      name: 'Falsch: verschweigt die Verzögerung',
      delayedListing: false,
      async create() {
        const bed = lateBed();
        return { ...bed, device: (name) => ({ ...bed.device(name), delayedListing: false }) as SyncTransport };
      },
    };
    // one look at the lagging listing is taken for „empty“
    await failsBecause('Liste kommt verzögert', silent, /expected \{ kind: 'empty' \} to match object \{ kind: 'workspace'/, { ...HARD_ADAPTER, create: async () => lateBed() });
  });
});

describe('Fallzahl und nicht anwendbare Fälle', () => {
  it('jeder nicht anwendbare Fall nennt seinen Grund; die Kernfälle gelten für jeden Speicher', () => {
    expect(CASES.length).toBe(18);
    expect(NOT_APPLICABLE.every((l) => /: \S/.test(l))).toBe(true);
    // 10 cases for every store; 8 with a condition (atomic create, folder, the folder's permission, HTTP ×4, GitHub's branch)
    expect(CASES.filter((c) => !c.applies)).toHaveLength(10);
    const left = (store: string) => NOT_APPLICABLE.filter((l) => l.startsWith(`${store} ·`)).length;
    expect([left('Referenzspeicher'), left('GitHub'), left('WebDAV'), left('Dropbox'), left('Ordner im Web'), left('iCloud-Ordner'), left('Schwierige Attrappe')]).toEqual([7, 2, 3, 3, 6, 6, 7]);
  });
});
