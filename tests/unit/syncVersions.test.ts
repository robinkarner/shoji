// Version matrix of the sync from 1.0.0 on (r13-st1 requirements 1 to 3, AZ-6, AZ-7; Robin N181 „robust syncing sollte ein gerät
// mal lange kein internet gehabt haben“):
// 1. The frozen folder of 1.0.0 (tests/fixtures/sync/1.0.0/, made by tests/fixtures/sync/erzeugen.ts: three devices, encrypted,
//    images, log sections, a compaction, a note with conflict copies, a copy document over 200 kB) – every later state must read it:
//    a new device joins with the recovery key (it stands only here) and gets exactly the data of 1.0 (checksum), nothing in the
//    quarantine, the images' bytes; then it writes on and a further device reads both. The folder itself is pinned (its checksum):
//    the format of 1.0 is frozen – a new version gets a folder of its own. r13-rb1 (Robin N191, R6-E5): the same checks for the
//    folder 1.0.0-neue-kennung (the same workspace, its manifest with today's format name); the 1.0.0 folder keeps the old name.
// 2. Mixed devices: schema N and N+1 (the update as a double of the schema this app knows). The older one only reads and holds its
//    changes back; after its update at least 50 held changes go up without loss.
// 3. Older lines: a folder with lines of schema 5 (the old forms: a move without a duration, one edge of a time range alone; the
//    device file of schema 5) and of schema 6 is read with 0 quarantine (AZ-7).

import fs from 'node:fs';
import path from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Item } from '../../src/core/domain/types';
import { assetIdOf } from '../../src/core/media/assets';
import { createCipher } from '../../src/core/sync/aesGcm';
import { assetFileKey, createAssetCipher, downloadAssetFile } from '../../src/core/sync/assetFiles';
import { sealLine } from '../../src/core/sync/cipher';
import { packHlc } from '../../src/core/sync/hlc';
import { createLogLine } from '../../src/core/sync/logCodec';
import { emptySyncData, SYNC_SCHEMA_VERSION } from '../../src/core/sync/schema';
import { sha256Hex } from '../../src/core/sync/sha256';
import { MANIFEST_FILE, MemoryTransport } from '../../src/core/sync/transport';
import type { SyncOp } from '../../src/core/sync/types';
import { deviceFilePath, encodeDeviceFile, parseManifest, readSchemaGate, SYNC_FORMAT, type SyncManifest, unlockWorkspace } from '../../src/core/sync/workspace';
import { LEGACY_SYNC_FORMAT } from '../../src/core/domain/legacyNames';
import { MediaDevice } from './syncMediaDevice';
import { dataText, readGate } from './syncStoreDevice';
import { webCryptoPort } from './webCryptoPort';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
// The update of an app as a double: the schema this app knows, raised by the test (every reader of the constant sees it at once).
const stage = vi.hoisted(() => ({ raised: 0 }));
vi.mock('../../src/core/sync/schema', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../src/core/sync/schema')>();
  return {
    ...m,
    get SYNC_SCHEMA_VERSION() {
      return m.SYNC_SCHEMA_VERSION + stage.raised;
    },
  };
});

const FROZEN = path.resolve(__dirname, '../fixtures/sync/1.0.0');
/** The recovery key of the frozen workspace – only here (tests/fixtures/sync/README.md); the same for both folders below. */
const RECOVERY_1_0_0 = 'NHP3-KWKN-80N6-VTCN-82Y0-9EVT-AS5G-1WZV-V45A';
/** The data a device of 1.0 reads from it (dataText, sha256). */
const FROZEN_DATA_SHA = '09d8402df8bfe0253bc7a1ab20aff237f35d149cc7f634e86ee6e673da36b179';
/**
 * The frozen folders (r13-rb1, Robin N191; R6-E5): 1.0.0 with the format name written until r13-rb1, never made again – the proof
 * that the old name stays readable – and the same workspace with today's name, made once from the same generator. `filesSha`: the
 * files of the folder (path and content, line ends as written) – changed, this test names it.
 */
const FOLDERS = [
  { name: '1.0.0', dir: FROZEN, format: LEGACY_SYNC_FORMAT, filesSha: 'fb706c7cb1800d24bd61cdd52b2cbe3721383e87e5dba47e4ec967f1672ec3e4' },
  { name: '1.0.0-neue-kennung', dir: path.resolve(__dirname, '../fixtures/sync/1.0.0-neue-kennung'), format: SYNC_FORMAT, filesSha: '0f4edb1a6273d3dab2e5827daa403390aff85c7736202ba55e7e4efd9f1925f8' },
] as const;
const DEVICES_1_0_0 = ['a1a1a1a1-1111-4111-8111-111111111111', 'b2b2b2b2-2222-4222-8222-222222222222', 'c3c3c3c3-3333-4333-8333-333333333333'];
const MINUTE = 60_000;
const T1 = Date.UTC(2026, 10, 17, 8, 0, 0);

/** A frozen folder as text files (a checkout with CRLF line ends gives the same: `\r` is dropped). */
function frozenFiles(root = FROZEN): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else out.set(path.relative(root, full).split(path.sep).join('/'), fs.readFileSync(full, 'utf8').replace(/\r\n/g, '\n'));
    }
  };
  walk(root);
  return out;
}

/** The folder in memory, as a store hands it out. */
function frozenFolder(root = FROZEN): MemoryTransport {
  const t = new MemoryTransport();
  for (const [p, text] of frozenFiles(root)) {
    if (p.startsWith('log/')) t.logs.set(p.slice(4), text);
    else if (p.startsWith('snapshot/')) t.snapshots.set(p.slice(9), text);
    else t.files.set(p, text);
  }
  return t;
}

const port = webCryptoPort();

async function unlocked(t: MemoryTransport) {
  const parsed = parseManifest(t.files.get(MANIFEST_FILE)!);
  if (!parsed.ok) throw new Error('manifest');
  const manifest = parsed.manifest;
  const key = await unlockWorkspace(port, manifest, RECOVERY_1_0_0);
  if (!key.ok) throw new Error(key.message);
  return { manifest, cipher: createCipher(port, manifest.workspaceId, key.key), assets: createAssetCipher(port, manifest.workspaceId, key.key) };
}

describe.each(FOLDERS)('Anforderung 1: der eingefrorene Ordner $name', ({ dir, format, filesSha }) => {
  beforeEach(() => {
    stage.raised = 0;
  });

  it('ist unverändert (eingefroren): Dateien, Namen und Inhalte wie beim Einfrieren; das Manifest nennt seine Kennung', () => {
    const files = [...frozenFiles(dir)].sort(([a], [b]) => (a < b ? -1 : 1));
    const sha = sha256Hex(files.map(([p, text]) => `${p}\n${sha256Hex(text)}`).join('\n'));
    expect((JSON.parse(frozenFiles(dir).get(MANIFEST_FILE)!) as { format: string }).format).toBe(format);
    const parsed = parseManifest(frozenFiles(dir).get(MANIFEST_FILE)!);
    expect(parsed.ok && parsed.manifest.format).toBe(format);
    expect(files.map(([p]) => p.replace(/[0-9a-f]{64}/, '<hash>'))).toEqual([
      'assets/1c/<hash>.json',
      'assets/c9/<hash>.json',
      'assets/dd/<hash>.json',
      ...DEVICES_1_0_0.map((d) => `devices/${d}.json`),
      ...[`${DEVICES_1_0_0[0]}.000001.jsonl`, `${DEVICES_1_0_0[0]}.jsonl`, `${DEVICES_1_0_0[1]}.000001.jsonl`, `${DEVICES_1_0_0[1]}.000002.jsonl`, `${DEVICES_1_0_0[1]}.jsonl`, `${DEVICES_1_0_0[2]}.000001.jsonl`, `${DEVICES_1_0_0[2]}.jsonl`].map((n) => `log/${n}`),
      'manifest.json',
      ...DEVICES_1_0_0.map((d) => `snapshot/${d}.json`),
    ]);
    expect(sha).toBe(filesSha);
  });

  it('ein neues Gerät tritt mit dem Wiederherstellungsschlüssel bei: genau die Daten von 1.0, nichts in der Quarantäne, die Bilder ganz', async () => {
    const t = frozenFolder(dir);
    const { manifest, cipher, assets } = await unlocked(t);
    // the gate: three devices of schema 6, all readable, nothing newer
    const gate = await readSchemaGate(t, manifest);
    expect(gate).toMatchObject({ readOnly: false, unreadable: [] });
    expect(gate.devices.map((d) => [d.deviceId, d.schemaVersion]).sort()).toEqual(DEVICES_1_0_0.map((d) => [d, 6]));
    // a wrong recovery key opens nothing
    expect((await unlockWorkspace(port, manifest, 'AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA')).ok).toBe(false);

    const d = new MediaDevice('e5e5e5e5-5555-4555-8555-555555555555', t, assets);
    const r = await d.sync(T1, { cipher, keyFromManifest: true });
    expect(r).toBeDefined();
    expect(r!.quarantine).toEqual([]);
    expect(r!.rejected).toEqual([]);
    expect(r!.invalid).toEqual([]);
    expect(sha256Hex(dataText(d.data))).toBe(FROZEN_DATA_SHA);
    const data = d.data;
    expect(data.items).toHaveLength(110);
    // what 1.0 wrote: a note with a conflict copy and an older title in it (P-SR2-5), a copy document over 200 kB (P-SR2-3)
    const steuer = data.items.find((i) => i.id === 'i-steuer')!;
    expect(steuer.note).toContain('**Konfliktkopie**');
    expect(steuer.note).toContain('Konfliktkopie Titel – ');
    expect(['Steuer machen (iPad)', 'Steuer machen (Mac)']).toContain(steuer.title);
    const copy = data.documents.find((x) => x.id.startsWith('d-gross-konflikt-'))!;
    expect(copy.title).toContain('Konfliktkopie');
    expect(Buffer.byteLength(copy.markdown, 'utf8') + Buffer.byteLength(data.documents.find((x) => x.id === 'd-gross')!.markdown, 'utf8')).toBeGreaterThan(200_000);
    // log sections and the compaction of 1.0: closed sections beside the current one; the iPad's first lines only in its snapshot
    expect([...t.logs.keys()].filter((n) => /\.\d{6}\.jsonl$/.test(n))).toHaveLength(4);
    expect(r!.devices.find((x) => x.deviceId === DEVICES_1_0_0[0])?.seq).toBeGreaterThan(30);
    // the images: the eager variant came down with the media phase, the stored image on demand – both whole
    expect(data.assets).toHaveLength(2);
    for (const a of data.assets) {
      const eager = d.bytes.get(assetFileKey({ id: a.id, variant: a.preview ? 'preview' : 'full' }));
      expect(eager?.length, a.id).toBe(a.preview ? a.preview.bytes : a.bytes);
      const fullBytes = await downloadAssetFile({ readAsset: t.readAsset.bind(t), writeAsset: t.writeAsset.bind(t) }, assets, { id: a.id, variant: 'full' });
      expect(fullBytes && assetIdOf(fullBytes)).toBe(a.id);
    }
  });

  it('die heutige App schreibt weiter, ohne manifest.json zu ändern: ein weiteres Gerät liest 1.0 und das Neue, alle gleich', async () => {
    const t = frozenFolder(dir);
    const manifestBefore = t.files.get(MANIFEST_FILE);
    const { cipher, assets } = await unlocked(t);
    const options = { cipher, keyFromManifest: true } as const;
    const d = new MediaDevice('e5e5e5e5-5555-4555-8555-555555555555', t, assets);
    await d.sync(T1, options);
    d.edit((x) => ({ ...x, items: x.items.map((i) => (i.id === 'i-anruf' ? { ...i, note: `${i.note}\nNach 1.0 geschrieben`, updatedAt: T1 + MINUTE } : i)) }));
    const rd = await d.sync(T1 + 2 * MINUTE, options);
    expect(rd!.appended).toBe(1);
    const f = new MediaDevice('f6f6f6f6-6666-4666-8666-666666666666', t, assets);
    const rf = await f.sync(T1 + 3 * MINUTE, options);
    expect(rf!.quarantine).toEqual([]);
    expect(dataText(f.data)).toBe(dataText(d.data));
    expect(f.data.items.find((i) => i.id === 'i-anruf')?.note).toBe('Kontonummer bereithalten\nNach 1.0 geschrieben');
    // R6-E5: an existing manifest is never written again – byte for byte as before, its format name kept
    expect(t.files.get(MANIFEST_FILE)).toBe(manifestBefore);
  });
});

describe('r13-rb1: beide eingefrorenen Ordner sind derselbe Arbeitsbereich', () => {
  it('nur manifest.json unterscheidet sich, und dort nur die Kennung (R6-E5)', () => {
    const [old, renamed] = FOLDERS.map((f) => frozenFiles(f.dir));
    expect([...renamed.keys()].sort()).toEqual([...old.keys()].sort());
    const differing = [...old.keys()].filter((p) => old.get(p) !== renamed.get(p));
    expect(differing).toEqual([MANIFEST_FILE]);
    expect(renamed.get(MANIFEST_FILE)).toBe(old.get(MANIFEST_FILE)!.replace(`"format": "${LEGACY_SYNC_FORMAT}"`, `"format": "${SYNC_FORMAT}"`));
  });
});

describe('Anforderung 2: gemischte Geräte, Schema N und N+1 (AZ-6)', () => {
  const COLUMN = { id: 'c1', name: 'Sport', colorKey: 'green' as const, order: 0, createdAt: T1, updatedAt: T1 };
  const item = (id: string, title: string, at: number): Item => ({ id, title, columnId: 'c1', week: '2026-W47', sortKey: `a${id}`, createdAt: at, updatedAt: at });

  it('das ältere Gerät liest nur und hält 60 Änderungen zurück; nach seinem Update gehen sie ohne Verlust hoch, die des neueren kamen an', async () => {
    const folder = new MemoryTransport();
    const older = new MediaDevice('dev-alt', folder);
    const newer = new MediaDevice('dev-neu', folder);
    let t = T1;
    /** A run as the app makes it: the gate decides (syncStore.bindWorkspace), at the schema this device knows. */
    const run = async (d: MediaDevice, raised: number) => {
      stage.raised = raised;
      try {
        const gate = await readGate(folder);
        const r = await d.sync((t += MINUTE), { readOnly: gate.readOnly });
        return { r: r!, readOnly: gate.readOnly };
      } finally {
        stage.raised = 0;
      }
    };
    // 70 items both know, then the newer app (schema N+1) joins: from now on the older one only reads
    older.edit(() => ({ ...emptySyncData(), columns: [COLUMN], items: Array.from({ length: 70 }, (_, k) => item(`x${String(k).padStart(2, '0')}`, `Element ${k}`, T1)) }));
    await run(older, 0);
    await run(newer, 1);
    expect(JSON.parse(folder.files.get(deviceFilePath('dev-neu'))!).schemaVersion).toBe(SYNC_SCHEMA_VERSION + 1);
    // six days: the older device changes 10 items a day (rename, note, move – 60 changes on 60 items), the newer one adds one; each runs
    const expected = new Map<string, Partial<Item>>();
    for (let day = 0; day < 6; day++) {
      older.edit((x) => ({
        ...x,
        items: x.items.map((i) => {
          const k = Number(i.id.slice(1));
          if (!i.id.startsWith('x') || Math.floor(k / 10) !== day) return i;
          const change: Partial<Item> = k % 3 === 0 ? { title: `${i.title} (alt)` } : k % 3 === 1 ? { note: `Notiz Tag ${day}` } : { week: '2026-W48' };
          expected.set(i.id, change);
          return { ...i, ...change, updatedAt: t };
        }),
      }));
      const ro = await run(older, 0);
      expect(ro.readOnly, `day ${day}`).toBe(true);
      expect(ro.r.appended).toBe(0);
      newer.edit((x) => ({ ...x, items: [...x.items, item(`neu-${day}`, `Neu ${day}`, t)] }));
      await run(newer, 1);
      // the older one sees the newer one's items while it waits, its own changes stay
      const seen = await run(older, 0);
      expect(seen.r.data.items.some((i) => i.id === `neu-${day}`)).toBe(true);
      expect(older.data.items.find((i) => i.id === `x${day}0`)).toMatchObject(expected.get(`x${day}0`)!);
    }
    expect(expected.size).toBe(60);
    // the update: the older app now knows N+1 – the gate opens, the held changes go up
    const up = await run(older, 1);
    expect(up.readOnly).toBe(false);
    expect(up.r.appended).toBeGreaterThanOrEqual(50);
    const last = await run(newer, 1);
    expect(last.r.quarantine).toEqual([]);
    for (const [id, change] of expected) expect(newer.data.items.find((i) => i.id === id), id).toMatchObject(change);
    await run(older, 1);
    expect(dataText(older.data)).toBe(dataText(newer.data));
    expect(newer.data.items).toHaveLength(70 + 6);
  });
});

describe('Anforderung 3: ältere Zeilen von Schema 5 und 6 im selben Ordner (AZ-7)', () => {
  it('ein Gerät von Schema 5 (alte Formen, eigene Gerätedatei) neben dem eingefrorenen Ordner: 0 Quarantäne, die alten Werte gelten', async () => {
    stage.raised = 0;
    const t = frozenFolder();
    const { cipher, assets } = await unlocked(t);
    // the old app's lines, sealed like the folder's: a move without a duration (placement of schema 5), one edge of a range alone
    const OLD = 'f0f0f0f0-0000-4000-8000-00000000f005';
    const h = (k: number) => packHlc({ wall: T1 + k * MINUTE, counter: 0, node: OLD });
    const ops: SyncOp[] = [
      { hlc: h(1), deviceId: OLD, entity: 'item', id: 'i-000', kind: 'patch', fields: { week: '2026-W48', date: '2026-11-24', timeRangeId: null, start: '07:00', end: '07:45', updatedAt: T1 + MINUTE } as never },
      { hlc: h(2), deviceId: OLD, entity: 'timeRange', id: 't-vormittag', kind: 'patch', fields: { from: '07:30' } as never },
      { hlc: h(3), deviceId: OLD, entity: 'timeRange', id: 't-vormittag', kind: 'patch', fields: { to: '12:30' } as never },
    ];
    const sealed = await Promise.all(ops.map((op, k) => sealLine(createLogLine(op, k + 1), cipher)));
    t.logs.set(`${OLD}.jsonl`, sealed.join(''));
    t.files.set(deviceFilePath(OLD), encodeDeviceFile({ deviceId: OLD, name: 'altes Gerät', platform: 'web', appVersion: '0.9.0', schemaVersion: 5, lastSyncAt: new Date(T1 + 3 * MINUTE).toISOString(), seq: 3 }));
    // the gate stays open (schema 5 is older), every line is read
    expect((await readSchemaGate(t, JSON.parse(t.files.get(MANIFEST_FILE)!) as SyncManifest)).readOnly).toBe(false);
    for (const id of ['e5e5e5e5-5555-4555-8555-555555555555', 'f6f6f6f6-6666-4666-8666-666666666666']) {
      const d = new MediaDevice(id, t, assets);
      for (let run = 0; run < 2; run++) {
        const r = (await d.sync(T1 + (10 + run) * MINUTE, { cipher, keyFromManifest: true }))!;
        expect(r.quarantine, `${id} run ${run}`).toEqual([]);
        expect(r.invalid).toEqual([]);
        expect(r.data.timeRanges.find((x) => x.id === 't-vormittag')).toMatchObject({ from: '07:30', to: '12:30' });
        expect(r.data.items.find((i) => i.id === 'i-000')).toMatchObject({ week: '2026-W48', date: '2026-11-24', start: '07:00', end: '07:45' });
      }
    }
  });
});
