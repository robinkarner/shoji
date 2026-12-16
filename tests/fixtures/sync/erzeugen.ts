// Generator of the frozen sync folder of version 1.0.0 (r13-st1 requirement 1, P-ST1-2; tests/fixtures/sync/README.md). Three
// devices write an encrypted workspace as the app 1.0 does (store path, tests/unit/syncStoreDevice.ts, with the media phase):
// Robin's kinds of data (columns with „Heute“, a time range, labels, a series with its note and a done day, a week item, items
// with a duration, a clock time, an appointment, a done task, a document linked to an item, the pinboard, two images – one with a
// preview), log sections (a closed `<id>.<n>.jsonl` beside the current one), a compaction, a note with conflict copies and an
// older title in it (P-SR2-5) and a copy document of a text over 200 kB (P-SR2-3). A fourth device joins with the recovery key and
// must read the same. Deterministic: fixed clock, seeded randomness for keys and nonces – run again it writes the same bytes.
//
// Two parameters (r13-rb1): the target folder (SYNC_FIXTURE_ZIEL) and the format name in manifest.json (SYNC_FIXTURE_KENNUNG, one
// of SYNC_FORMATS; default SYNC_FORMAT of today). The name only stands in manifest.json – everything else is the same bytes.
// It never writes into tests/fixtures/sync/1.0.0/ (frozen with the old name, R6-E5 – the run refuses it); a new name or a new
// version gets its own folder, written once:
//   npx vitest run --config tests/fixtures/sync/vitest.erzeugen.mts                      → .werkstatt/sync-fixture/<kennung>/
//   SYNC_FIXTURE_KENNUNG=boardi-sync npx vitest run --config tests/fixtures/sync/vitest.erzeugen.mts   (the old name, to compare)
//   SYNC_FIXTURE_ZIEL=tests/fixtures/sync/1.0.0-neue-kennung npx vitest run --config tests/fixtures/sync/vitest.erzeugen.mts
// The recovery key stands only in tests/unit/syncVersions.test.ts (and in this run's output), never in the folder.

import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { defaultCanvas } from '../../../src/core/canvas/cardRules';
import type { Column, Document, Item, Label, Recurrence, RecurrenceDay, TimeRange } from '../../../src/core/domain/types';
import { createCipher } from '../../../src/core/sync/aesGcm';
import { assetFileKey, createAssetCipher } from '../../../src/core/sync/assetFiles';
import { emptySyncData, type SyncData } from '../../../src/core/sync/schema';
import { sha256Hex } from '../../../src/core/sync/sha256';
import { MANIFEST_FILE, MemoryTransport } from '../../../src/core/sync/transport';
import { createWorkspace, encodeManifest, SYNC_FORMAT, SYNC_FORMATS, type SyncFormat, unlockWorkspace } from '../../../src/core/sync/workspace';
import { MediaDevice, seeded } from '../../unit/syncMediaDevice';
import { dataText } from '../../unit/syncStoreDevice';
import { webCryptoPort } from '../../unit/webCryptoPort';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

/** The three devices: the iPad created the workspace, the PC (web) and the Mac joined. */
export const FIXTURE_DEVICES = {
  ipad: 'a1a1a1a1-1111-4111-8111-111111111111',
  pc: 'b2b2b2b2-2222-4222-8222-222222222222',
  mac: 'c3c3c3c3-3333-4333-8333-333333333333',
} as const;
const T0 = Date.UTC(2026, 10, 16, 8, 0, 0);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Seeded bytes for keys and nonces (never for a real workspace). */
function seededBytes(seed: number): (n: number) => Uint8Array {
  const r = seeded(seed);
  return (n) => Uint8Array.from({ length: n }, () => Math.floor(r() * 256));
}

/** Text of about `bytes` UTF-8 bytes from a small vocabulary (deterministic). */
function longText(seed: number, bytes: number, head: string): string {
  const r = seeded(seed);
  const words = ['Woche', 'Plan', 'Termin', 'Sport', 'Arbeit', 'Notiz', 'Liste', 'morgen', 'später', 'erledigt', 'Ziel', 'Übung', 'Ruhe'];
  const lines = [head];
  let size = head.length;
  while (size < bytes) {
    const line = Array.from({ length: 12 }, () => words[Math.floor(r() * words.length)]).join(' ');
    lines.push(line);
    size += Buffer.byteLength(line, 'utf8') + 1;
  }
  return lines.join('\n');
}

const T = T0;
const COLUMNS: Column[] = [
  { id: 'c-arbeit', name: 'Arbeit', colorKey: 'blue', order: 0, createdAt: T, updatedAt: T },
  { id: 'c-sport', name: 'Sport', colorKey: 'green', order: 1, createdAt: T, updatedAt: T },
  { id: 'c-tag', name: 'Tag', colorKey: 'red', order: 2, slots: [{ id: 'heute', label: 'Heute' }], slotMode: 'today', createdAt: T, updatedAt: T },
];
const RANGES: TimeRange[] = [{ id: 't-vormittag', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 }];
const LABELS: Label[] = [{ id: 'l-pruefung', name: 'Prüfung', icon: 'flag', columnId: 'c-arbeit', order: 0, shade: 6, createdAt: T, updatedAt: T }];
const SERIES: Recurrence = { id: 'r-laufen', seriesId: 'r-laufen', title: 'Laufen', columnId: 'c-sport', unit: 'week', every: 1, weekdays: [1, 4], from: '2026-11-16', note: 'Laufschuhe mitnehmen', createdAt: T, updatedAt: T };
const DAY_DONE: RecurrenceDay = { id: 'r-laufen~2026-11-16', seriesId: 'r-laufen', key: '2026-11-16', doneAt: T + HOUR, updatedAt: T + HOUR };

/** The iPad's board: Robin's kinds of records, 30 items in all. */
function board(): SyncData {
  const items: Item[] = [
    { id: 'i-steuer', title: 'Steuer machen', columnId: 'c-arbeit', week: '2026-W47', sortKey: 'a0', durationMin: 45, labelId: 'l-pruefung', createdAt: T, updatedAt: T },
    { id: 'i-anruf', title: 'Anruf Bank', columnId: 'c-arbeit', week: '2026-W47', date: '2026-11-17', start: '09:00', end: '09:30', sortKey: 'a1', createdAt: T, updatedAt: T },
    { id: 'i-arzt', title: 'Arzttermin', columnId: 'c-tag', week: '2026-W47', date: '2026-11-18', timeRangeId: 't-vormittag', kind: 'event', sortKey: 'a2', createdAt: T, updatedAt: T },
    { id: 'i-erledigt', title: 'Rechnung zahlen', columnId: 'c-arbeit', week: '2026-W47', doneAt: T + 30 * MINUTE, sortKey: 'a3', createdAt: T, updatedAt: T + 30 * MINUTE },
    { id: 'i-heute', title: 'Heute einkaufen', columnId: 'c-tag', week: '2026-W47', slotId: 'heute', note: 'Milch, Brot', sortKey: 'a4', createdAt: T, updatedAt: T },
    { id: 'r-laufen~2026-W47', title: 'Laufen', columnId: 'c-sport', week: '2026-W47', date: '2026-11-19', recurrenceId: 'r-laufen', sortKey: 'a5', createdAt: T, updatedAt: T },
    ...Array.from({ length: 24 }, (_, i): Item => ({
      id: `i-${String(i).padStart(3, '0')}`,
      title: `Element ${i} der Woche`,
      columnId: COLUMNS[i % 2].id,
      week: `2026-W${47 + (i % 4)}`,
      sortKey: `b${i.toString(36)}`,
      createdAt: T,
      updatedAt: T,
      ...(i % 5 === 0 ? { note: `Notiz zu Element ${i}` } : {}),
    })),
  ];
  const plan: Document = { id: 'd-plan', title: 'Wochenplan', markdown: '# Wochenplan\n\n- Montag: Laufen\n- Dienstag: Steuer', kind: 'document', createdAt: T, updatedAt: T };
  return {
    ...emptySyncData(),
    columns: COLUMNS,
    timeRanges: RANGES,
    labels: LABELS,
    recurrences: [SERIES],
    recurrenceDays: [DAY_DONE],
    items,
    documents: [plan],
    itemDocuments: [{ itemId: 'i-steuer', documentId: 'd-plan', sort: 0 }],
    canvases: [defaultCanvas()],
  };
}

const mapItem = (id: string, f: (i: Item) => Item) => (d: SyncData): SyncData => ({ ...d, items: d.items.map((i) => (i.id === id ? f(i) : i)) });

export interface FixtureResult {
  files: Map<string, string>;
  recoveryCode: string;
  workspaceId: string;
  checksum: string;
  data: SyncData;
  /** Per run: device, lines appended, snapshot occasion, lines compacted. */
  runs: string[];
}

/** Builds the folder with `format` in its manifest (r13-rb1: the only byte that differs between the names); checks along the way what it must hold. */
export async function buildFixture(format: SyncFormat = SYNC_FORMAT): Promise<FixtureResult> {
  const port = webCryptoPort(seededBytes(1_000_000));
  const ws = await createWorkspace(port, FIXTURE_DEVICES.ipad, T0);
  const folder = new MemoryTransport();
  folder.files.set(MANIFEST_FILE, encodeManifest({ ...ws.manifest, format }));
  const cipher = createCipher(port, ws.manifest.workspaceId, ws.key);
  const assets = createAssetCipher(port, ws.manifest.workspaceId, ws.key);
  const base = { cipher, keyFromManifest: true } as const;
  const [ipad, pc, mac] = [FIXTURE_DEVICES.ipad, FIXTURE_DEVICES.pc, FIXTURE_DEVICES.mac].map((id) => new MediaDevice(id, folder, assets));
  let t = T0;
  const runs: string[] = [];
  const run = async (d: MediaDevice, extra: Record<string, unknown> = {}) => {
    const r = await d.sync((t += MINUTE), { ...base, ...extra });
    expect(r, `${d.id} waited`).toBeDefined();
    expect(r!.quarantine, `${d.id} quarantine`).toEqual([]);
    expect(r!.rejected, `${d.id} rejected`).toEqual([]);
    runs.push(`${d.id.slice(0, 4)} +${r!.appended}${r!.snapshotOccasion ? ` snapshot:${r!.snapshotOccasion}` : ''}${r!.compacted ? ` compacted:${r!.compacted}` : ''}`);
    return r!;
  };

  // 1. the iPad creates the workspace: its board, two images (one with a preview)
  ipad.edit(() => board());
  const photo = Uint8Array.from({ length: 1200 }, (_, i) => (i * 37 + 11) % 251);
  ipad.addImage(photo, t, 'tafel.png');
  const full = Uint8Array.from({ length: 4000 }, (_, i) => (i * 13 + 5) % 253);
  const preview = Uint8Array.from({ length: 600 }, (_, i) => (i * 7 + 3) % 241);
  const second = ipad.addImage(full, t, 'skizze.png');
  ipad.edit((d) => ({ ...d, assets: d.assets.map((a) => (a.id === second.id ? { ...a, width: 1600, height: 1200, preview: { mime: 'image/png', bytes: preview.length, width: 320, height: 240 } } : a)) }));
  ipad.bytes.set(assetFileKey({ id: second.id, variant: 'preview' }), preview);
  await run(ipad);
  // 2. the PC and the Mac join
  await run(pc);
  await run(mac);
  // 3. the iPad changes something and compacts (the others confirmed its lines in their first snapshots)
  ipad.edit(mapItem('i-anruf', (i) => ({ ...i, note: 'Kontonummer bereithalten', updatedAt: t })));
  const compacting = await run(ipad, { compactAboveBytes: 1 });
  expect(compacting.compacted).toBeGreaterThan(0);
  // 4. the PC adds 80 items – one closed section of its own stays in the folder
  pc.edit((d) => ({
    ...d,
    items: [...d.items, ...Array.from({ length: 80 }, (_, i): Item => ({ id: `p-${String(i).padStart(3, '0')}`, title: `Vom PC ${i}`, columnId: 'c-sport', week: '2026-W48', sortKey: `c${i.toString(36)}`, createdAt: t, updatedAt: t }))],
  }));
  const pcRun = await run(pc);
  expect(pcRun.sections.closed).toBeGreaterThan(0);
  await run(ipad);
  await run(mac);
  // 5. concurrent note and title of one item on the iPad and the Mac (P-SR2-5): the younger stays, the other as a copy in the note
  ipad.edit(mapItem('i-steuer', (i) => ({ ...i, title: 'Steuer machen (iPad)', note: 'Belege im Ordner rot', updatedAt: t + MINUTE })));
  mac.edit(mapItem('i-steuer', (i) => ({ ...i, title: 'Steuer machen (Mac)', note: 'Frist ist der 30.', updatedAt: t + 2 * MINUTE })));
  await run(ipad);
  await run(mac);
  await run(ipad);
  // 6. a document over the limit for a conflict copy (P-SR2-3): the PC and the Mac write about 101 kB each at the same time
  pc.edit((d) => ({ ...d, documents: [...d.documents, { id: 'd-gross', title: 'Jahresplan', markdown: 'Jahresplan', kind: 'document', createdAt: t, updatedAt: t }] }));
  await run(pc);
  await run(mac);
  await run(ipad);
  pc.edit((d) => ({ ...d, documents: d.documents.map((x) => (x.id === 'd-gross' ? { ...x, markdown: longText(21, 101_000, 'Jahresplan (PC)'), updatedAt: t + MINUTE } : x)) }));
  mac.edit((d) => ({ ...d, documents: d.documents.map((x) => (x.id === 'd-gross' ? { ...x, markdown: longText(22, 101_000, 'Jahresplan (Mac)'), updatedAt: t + 2 * MINUTE } : x)) }));
  await run(pc);
  await run(mac);
  // 7. quiet: every device until nothing changes
  for (let round = 0; round < 3; round++) for (const d of [ipad, pc, mac]) await run(d);
  for (const d of [pc, mac]) expect(dataText(d.data)).toBe(dataText(ipad.data));
  const data = ipad.data;
  const note = data.items.find((i) => i.id === 'i-steuer')?.note ?? '';
  expect(note).toContain('Konfliktkopie');
  expect(note).toContain('Konfliktkopie Titel');
  expect(data.documents.some((x) => x.id.startsWith('d-gross-konflikt-'))).toBe(true);

  // 8. a fourth device joins with the recovery key and reads the same
  const unlocked = await unlockWorkspace(port, ws.manifest, ws.recoveryCode);
  expect(unlocked.ok).toBe(true);
  const joiner = new MediaDevice('d4d4d4d4-4444-4444-8444-444444444444', folder, assets);
  const joined = await joiner.sync((t += MINUTE), { cipher: createCipher(port, ws.manifest.workspaceId, unlocked.ok ? unlocked.key : ws.key), keyFromManifest: true, readOnly: true });
  expect(joined?.quarantine).toEqual([]);
  expect(dataText(joiner.data)).toBe(dataText(data));

  const files = new Map<string, string>();
  for (const [name, text] of folder.logs) files.set(`log/${name}`, text);
  for (const [name, text] of folder.snapshots) files.set(`snapshot/${name}`, text);
  for (const [p, text] of folder.files) files.set(p, text);
  return { files, recoveryCode: ws.recoveryCode, workspaceId: ws.manifest.workspaceId, checksum: sha256Hex(dataText(data)), data, runs };
}

describe('Erzeuger des eingefrorenen Ordners 1.0.0', () => {
  it('schreibt den Ordner (nach .werkstatt/sync-fixture/<kennung>/, oder nach SYNC_FIXTURE_ZIEL)', async () => {
    const kennung = process.env.SYNC_FIXTURE_KENNUNG ?? SYNC_FORMAT;
    if (!SYNC_FORMATS.some((f) => f === kennung)) throw new Error(`Unbekannte Kennung „${kennung}“ (erlaubt: ${SYNC_FORMATS.join(', ')})`);
    const target = path.resolve(process.env.SYNC_FIXTURE_ZIEL ?? `.werkstatt/sync-fixture/${kennung}`);
    // R6-E5: the folder of 1.0.0 with the old name stays byte for byte as it was frozen – never written again
    if (target === path.resolve('tests/fixtures/sync/1.0.0')) throw new Error('tests/fixtures/sync/1.0.0 ist eingefroren und wird nie neu erzeugt');
    const out = await buildFixture(kennung as SyncFormat);
    fs.rmSync(target, { recursive: true, force: true });
    for (const [p, text] of [...out.files].sort()) {
      const file = path.join(target, ...p.split('/'));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    }
    const bytes = [...out.files.values()].reduce((s, x) => s + Buffer.byteLength(x, 'utf8'), 0);
    // what the run made, for the test's constants – only in the workshop (the recovery key never goes into the folder)
    const info = path.resolve(`.werkstatt/sync-fixture/erzeugt-${kennung}.json`);
    fs.mkdirSync(path.dirname(info), { recursive: true });
    fs.writeFileSync(
      info,
      JSON.stringify(
        {
          ziel: target,
          kennung,
          dateien: out.files.size,
          bytes,
          wiederherstellungsschluessel: out.recoveryCode,
          arbeitsbereich: out.workspaceId,
          pruefsumme: out.checksum,
          elemente: out.data.items.length,
          dokumente: out.data.documents.length,
          bilder: out.data.assets.length,
          liste: [...out.files].sort().map(([p, x]) => `${p} ${Buffer.byteLength(x, 'utf8')}`),
          laeufe: out.runs,
        },
        null,
        2,
      ),
    );
  }, 120_000);
});
