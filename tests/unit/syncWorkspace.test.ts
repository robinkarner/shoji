// Sync format v2 (r13-s1 requirements 1–3, 7, 13): manifest (write once, tolerant read, German message when broken), device
// files, schema gate and the pinned checksum of the field lists, what a target holds without a manifest (empty, old
// experimental format, foreign files), joining with the recovery key, and end to end over MemoryTransport with real
// AES-GCM (WebCrypto): device A creates, device B joins with the key, both change offline, after two runs the same data;
// a wrong key writes nothing; nothing readable in the target.

import { describe, expect, it } from 'vitest';

import { COLUMN_SLOT_MODES, type Item } from '../../src/core/domain/types';
import { createCipher } from '../../src/core/sync/aesGcm';
import { base64Encode } from '../../src/core/sync/bytes';
import { canonicalJson } from '../../src/core/sync/canonical';
import type { CipherPort } from '../../src/core/sync/cipher';
import { runSync, type SyncResult } from '../../src/core/sync/engine';
import { compareHlc, packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { patchesToOps, settingsToOps, stateToOps } from '../../src/core/sync/ops';
import { LOG_LINE_KEYS } from '../../src/core/sync/logCodec';
import {
  COUPLED_FIELDS,
  DEVICE_LOCAL_SETTINGS,
  emptySyncData,
  ENTITY_FIELDS,
  LATER_GROUP_FIELDS,
  OLD_SINGLE_GROUP_FIELDS,
  SYNC_ENTITIES,
  SYNC_SCHEMA_VERSION,
  type SyncData,
} from '../../src/core/sync/schema';
import { SNAPSHOT_VERSION } from '../../src/core/sync/snapshot';
import { sha256Hex, toHex } from '../../src/core/sync/sha256';
import { MANIFEST_FILE, MemoryTransport, RESERVED_NAMES } from '../../src/core/sync/transport';
import type { SyncOp } from '../../src/core/sync/types';
import {
  announceOwnDevice,
  createWorkspace,
  DEVICE_FILE_REFRESH_MS,
  deviceFilePath,
  encodeDeviceFile,
  encodeManifest,
  inspectTarget,
  NEWER_VERSION_TEXT,
  parseDeviceFile,
  parseManifest,
  readSchemaGate,
  SYNC_FORMAT,
  SYNC_FORMAT_VERSION,
  type SyncManifest,
  unlockWorkspace,
  writeOwnDeviceFile,
} from '../../src/core/sync/workspace';
import { LEGACY_SYNC_FORMAT } from '../../src/core/domain/legacyNames';
import { webCryptoPort } from './webCryptoPort';

const T = Date.UTC(2026, 9, 26, 12, 0, 0);
const A = 'dev-a';
const B = 'dev-b';
const port = webCryptoPort();

const item = (over: Partial<Item> = {}): Item => ({ id: 'i1', title: 'Laufen', columnId: 'c1', week: '2026-W43', sortKey: 'a0', createdAt: T, updatedAt: T, ...over });

function seedData(): SyncData {
  return {
    ...emptySyncData(),
    columns: [{ id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: T, updatedAt: T }],
    items: [item(), item({ id: 'i2', title: 'Zahnarzt', sortKey: 'a1' })],
    settings: { snapMinutes: 15 },
  };
}

class Device {
  hlc: string | undefined;
  outbox: SyncOp[] = [];
  data: SyncData = emptySyncData();
  constructor(
    readonly id: string,
    readonly folder: MemoryTransport,
    public now: number,
    readonly cipher?: CipherPort,
  ) {}

  tick(): string {
    this.hlc = packHlc(tickHlc(unpackHlc(this.hlc) ?? zeroHlc(this.id), this.now));
    return this.hlc;
  }

  editTitle(id: string, title: string): void {
    const before = this.data.items.find((i) => i.id === id)!;
    this.outbox.push(...patchesToOps([{ itemId: id, before: { title: before.title }, after: { title } }], this.tick(), this.id, { [id]: { ...before, title, updatedAt: this.now } }));
  }

  async sync(readOnly = false): Promise<SyncResult> {
    const r = await runSync(this.folder, { hlc: this.hlc, outbox: this.outbox }, this.id, () => this.now, { cipher: this.cipher, readOnly });
    this.outbox = this.outbox.slice(r.consumed);
    this.hlc = this.hlc !== undefined && compareHlc(this.hlc, r.hlc) > 0 ? this.hlc : r.hlc;
    this.data = r.data;
    return r;
  }
}

const filesOf = (t: MemoryTransport) => JSON.stringify([[...t.logs].sort(), [...t.snapshots].sort(), [...t.files].sort()]);

describe('Manifest (Anforderung 1)', () => {
  it('createWorkspace: Format, Version, UUID, Herkunft, AES-256-GCM mit HKDF-Wiederherstellung; Rundlauf über den Text', async () => {
    const { manifest, key, recoveryCode } = await createWorkspace(port, A, T);
    // r13-rb1 (N191): a new workspace says the neutral name; the old one stays readable (tolerant case below)
    expect(manifest).toMatchObject({ format: SYNC_FORMAT, formatVersion: 2, createdAt: '2026-10-26T12:00:00.000Z', createdBy: A });
    expect(manifest.workspaceId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(manifest.encryption).toMatchObject({ alg: 'AES-256-GCM', keyId: key.keyId, recovery: { kdf: 'HKDF-SHA256', salt: manifest.workspaceId } });
    expect(key.keyId).toMatch(/^[0-9a-f]{16}$/);
    expect(key.key).toHaveLength(32);
    expect(recoveryCode).toMatch(/^([0-9A-Z]{4}-){8}[0-9A-Z]{4}$/);
    const text = encodeManifest(manifest);
    expect(parseManifest(text)).toEqual({ ok: true, newer: false, manifest });
    // weder Schlüssel noch Wiederherstellungsschlüssel stehen im Manifest
    expect(text).not.toContain(toHex(key.key));
    expect(text).not.toContain(base64Encode(key.key));
    expect(text).not.toContain(recoveryCode);
  });

  it('nur einmal geschrieben: createFile legt an, wenn es fehlt, und überschreibt nie', async () => {
    const t = new MemoryTransport();
    const first = await createWorkspace(port, A, T);
    const second = await createWorkspace(port, B, T);
    expect(await t.createFile(MANIFEST_FILE, encodeManifest(first.manifest))).toBe(true);
    expect(await t.createFile(MANIFEST_FILE, encodeManifest(second.manifest))).toBe(false);
    expect(await inspectTarget(t)).toEqual({ kind: 'workspace', manifest: first.manifest, newer: false });
  });

  it('tolerant: unbekannte Felder werden ignoriert; Klartext-Arbeitsbereich (encryption null) ist lesbar', async () => {
    const { manifest } = await createWorkspace(port, A, T);
    const extra = JSON.stringify({ ...manifest, kommentar: 'egal', encryption: { ...manifest.encryption, neu: 1 } });
    expect(parseManifest(extra)).toEqual({ ok: true, newer: false, manifest });
    expect(parseManifest(JSON.stringify({ ...manifest, encryption: null }))).toMatchObject({ ok: true, manifest: { encryption: null } });
  });

  it('r13-rb1: ein Manifest von vor 1.0 (alte Kennung) wird gelesen, wie es steht – gleicher Inhalt, die Kennung nicht ersetzt', async () => {
    const { manifest } = await createWorkspace(port, A, T);
    const old: SyncManifest = { ...manifest, format: LEGACY_SYNC_FORMAT };
    expect(parseManifest(encodeManifest(old))).toEqual({ ok: true, newer: false, manifest: old });
    // the text a device reads is the text it would write – nothing to rewrite
    expect(encodeManifest((parseManifest(encodeManifest(old)) as { manifest: SyncManifest }).manifest)).toBe(encodeManifest(old));
  });

  it('kaputt: deutsche Meldung mit Grund', async () => {
    const { manifest } = await createWorkspace(port, A, T);
    const cases: [string, string][] = [
      ['{', 'kein gültiges JSON'],
      ['[]', 'kein Objekt'],
      [JSON.stringify({ ...manifest, format: 'obsidian' }), 'nicht zu Shoji'],
      [JSON.stringify({ ...manifest, formatVersion: 1 }), 'Format-Version'],
      [JSON.stringify({ ...manifest, workspaceId: 'abc' }), 'Arbeitsbereich-Id'],
      [JSON.stringify({ ...manifest, createdBy: 'A B' }), 'Herkunft'],
      [JSON.stringify({ ...manifest, encryption: { ...manifest.encryption, alg: 'ROT13' } }), 'Verschlüsselung'],
      [JSON.stringify({ ...manifest, encryption: { ...manifest.encryption, recovery: { kdf: 'PBKDF2' } } }), 'Wiederherstellung'],
      [JSON.stringify({ ...manifest, encryption: { ...manifest.encryption, recovery: { ...manifest.encryption!.recovery, wrappedKey: 'AAAA' } } }), 'verpackter Schlüssel'],
    ];
    for (const [text, detail] of cases) {
      const r = parseManifest(text);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toMatch(new RegExp(`^Das Manifest \\(manifest\\.json\\) im Sync-Ordner ist beschädigt: .*${detail}`));
    }
  });

  it('neueres Format: lesbar → newer; unlesbar → Meldung des Schema-Tors', async () => {
    const { manifest } = await createWorkspace(port, A, T);
    expect(parseManifest(JSON.stringify({ ...manifest, formatVersion: 3, neu: true }))).toMatchObject({ ok: true, newer: true });
    expect(parseManifest(JSON.stringify({ ...manifest, formatVersion: 3, encryption: { alg: 'XChaCha20' } }))).toEqual({ ok: false, newer: true, message: NEWER_VERSION_TEXT });
  });
});

describe('Ziel ohne Manifest (Anforderung 4 d, S-E3)', () => {
  it('leer; Systemdateien und leere reservierte Ordner zählen nicht', async () => {
    const t = new MemoryTransport();
    expect(await inspectTarget(t)).toEqual({ kind: 'empty' });
    t.files.set('.DS_Store', 'x');
    t.files.set('desktop.ini', 'x');
    t.files.set('devices/.DS_Store', '');
    expect(await inspectTarget(t)).toEqual({ kind: 'empty' });
  });

  it('R13-S1-B2: nur bekannte Systemdateien zählen nicht; versteckte Ordner und Dateien sind Inhalt', async () => {
    const known = new MemoryTransport();
    for (const name of ['Thumbs.db', 'Icon\r', '._Plan.md', '.localized', '.dropbox', '.stfolder/x', '.tmp.drivedownload/a', '.sync_0a1b2c.db', '.sync_0a1b2c.db-wal']) {
      known.files.set(name, 'x');
    }
    expect(await inspectTarget(known)).toEqual({ kind: 'empty' });
    for (const hidden of ['.git/HEAD', '.obsidian/app.json', '.notizen.md', 'devices/.keep']) {
      const t = new MemoryTransport();
      t.files.set('.DS_Store', 'x');
      t.files.set(hidden, 'x');
      const before = filesOf(t);
      expect(await inspectTarget(t), hidden).toEqual({ kind: 'not-empty' });
      expect(filesOf(t)).toBe(before);
    }
  });

  it('Dateien der alten Versuchsfassung (log/, snapshot/) → legacy; fremde Dateien → not-empty; nichts wird geschrieben', async () => {
    const legacy = new MemoryTransport();
    legacy.logs.set('dev-a.jsonl', '{"v":1}\n');
    const before = filesOf(legacy);
    expect(await inspectTarget(legacy)).toEqual({ kind: 'legacy' });
    expect(filesOf(legacy)).toBe(before);
    const foreign = new MemoryTransport();
    foreign.files.set('Urlaub.jpg', '…');
    expect(await inspectTarget(foreign)).toEqual({ kind: 'not-empty' });
    const foreignDir = new MemoryTransport();
    foreignDir.files.set('Fotos/a.jpg', '…');
    expect(await inspectTarget(foreignDir)).toEqual({ kind: 'not-empty' });
  });

  it('reservierte Namen', () => {
    expect(RESERVED_NAMES).toEqual(['manifest.json', 'log/', 'snapshot/', 'devices/', 'assets/']);
  });
});

describe('Gerätedateien und Schema-Tor (Anforderungen 2 und 3)', () => {
  const info = { deviceId: A, name: 'Chrome · Windows', platform: 'web', appVersion: '0.1.0' };

  it('geschrieben, wenn sie fehlt, sich etwas geändert hat, Zeilen angehängt wurden oder sie älter als einen Tag ist – sonst nicht', async () => {
    const t = new MemoryTransport();
    expect(await writeOwnDeviceFile(t, info, undefined, 0, T)).toBe(true);
    const own = parseDeviceFile(t.files.get(deviceFilePath(A))!);
    expect(own).toEqual({ ...info, schemaVersion: SYNC_SCHEMA_VERSION, lastSyncAt: '2026-10-26T12:00:00.000Z' });
    expect(await writeOwnDeviceFile(t, info, own, 0, T + 1000)).toBe(false);
    expect(await writeOwnDeviceFile(t, info, own, 3, T + 1000)).toBe(true);
    expect(await writeOwnDeviceFile(t, { ...info, appVersion: '0.2.0' }, own, 0, T + 1000)).toBe(true);
    expect(await writeOwnDeviceFile(t, info, own, 0, T + DEVICE_FILE_REFRESH_MS)).toBe(true);
    expect(await writeOwnDeviceFile(t, info, { ...own!, schemaVersion: 1 }, 0, T + 1000)).toBe(true);
  });

  it('r13-sr2 (P-SR2-5, V-1): the knowledge of the run as an optional field `known` – round trip, tolerant, the reader of e8458a0 skips it', async () => {
    const t = new MemoryTransport();
    const known = { [B]: 7, 'dev-c': 0 };
    expect(await writeOwnDeviceFile(t, info, undefined, 2, T, known)).toBe(true);
    const text = t.files.get(deviceFilePath(A))!;
    expect(parseDeviceFile(text)).toEqual({ ...info, schemaVersion: SYNC_SCHEMA_VERSION, lastSyncAt: '2026-10-26T12:00:00.000Z', known });
    // a damaged vector counts as none, the file stays readable
    expect(parseDeviceFile(JSON.stringify({ ...JSON.parse(text), known: { [B]: -1 } }))?.known).toBeUndefined();
    // the reader of e8458a0 (`git show e8458a0:src/core/sync/workspace.ts`, parseDeviceFile) takes the named fields only
    const readerE8458a0 = (s: string) => {
      const v = JSON.parse(s) as Record<string, unknown>;
      const str = (x: unknown) => (typeof x === 'string' ? x : '');
      return { deviceId: v.deviceId, name: str(v.name), platform: str(v.platform), appVersion: str(v.appVersion), schemaVersion: v.schemaVersion, lastSyncAt: str(v.lastSyncAt) };
    };
    expect(readerE8458a0(text)).toEqual({ ...info, schemaVersion: SYNC_SCHEMA_VERSION, lastSyncAt: '2026-10-26T12:00:00.000Z' });
    // a change of the knowledge alone writes nothing
    expect(await writeOwnDeviceFile(t, info, parseDeviceFile(text), 0, T + 1000, { [B]: 9 })).toBe(false);
  });

  it('r13-sic2 (V-6): `seq` – mit den Zeilen geschrieben, einer Datei ohne `seq` einmal nachgetragen; vor der ersten Zeile nur, wenn sie fehlt oder ein älteres Schema nennt, mit dem `seq` von vorher', async () => {
    const t = new MemoryTransport();
    expect(await writeOwnDeviceFile(t, info, undefined, 2, T, undefined, 2)).toBe(true);
    const own = parseDeviceFile(t.files.get(deviceFilePath(A))!)!;
    expect(own.seq).toBe(2);
    // nothing appended, fresh: not written – an old file without `seq` gets it once
    expect(await writeOwnDeviceFile(t, info, own, 0, T + 1000, undefined, 2)).toBe(false);
    const { seq: _drop, ...old } = own;
    expect(await writeOwnDeviceFile(t, info, old, 0, T + 1000, undefined, 2)).toBe(true);
    // a damaged `seq` counts as none
    expect(parseDeviceFile(JSON.stringify({ ...own, seq: -1 }))?.seq).toBeUndefined();
    expect(parseDeviceFile(JSON.stringify({ ...own, seq: 1.5 }))?.seq).toBeUndefined();
    // announced before the first line: missing or an older schema – with the seq of before; a current one stays
    const fresh = new MemoryTransport();
    expect(await announceOwnDevice(fresh, info, undefined, T, 0)).toBe(true);
    expect(parseDeviceFile(fresh.files.get(deviceFilePath(A))!)?.seq).toBe(0);
    expect(await announceOwnDevice(fresh, info, { ...own, schemaVersion: SYNC_SCHEMA_VERSION - 1 }, T, 5)).toBe(true);
    expect(parseDeviceFile(fresh.files.get(deviceFilePath(A))!)).toMatchObject({ schemaVersion: SYNC_SCHEMA_VERSION, seq: 5 });
    expect(await announceOwnDevice(fresh, info, own, T, 7)).toBe(false);
  });

  it('r13-sic2: Kopien von Gerätedateien („dev 2.json“, eine Konfliktversion) – jedes Gerät einmal (die eigene Datei gilt), das Tor sieht auch die Kopie', async () => {
    const { manifest } = await createWorkspace(port, A, T);
    const t = new MemoryTransport();
    t.files.set(deviceFilePath(B), encodeDeviceFile({ ...info, deviceId: B, name: 'echt', schemaVersion: SYNC_SCHEMA_VERSION, lastSyncAt: '2026-11-01T00:00:00.000Z' }));
    t.files.set(`devices/${B} 2.json`, encodeDeviceFile({ ...info, deviceId: B, name: 'Kopie', schemaVersion: SYNC_SCHEMA_VERSION, lastSyncAt: '2026-11-02T00:00:00.000Z' }));
    t.files.set(`devices/${B}~17.json`, encodeDeviceFile({ ...info, deviceId: B, name: 'Version', schemaVersion: SYNC_SCHEMA_VERSION, lastSyncAt: '2026-11-03T00:00:00.000Z' }));
    const gate = await readSchemaGate(t, manifest);
    expect(gate.devices.map((d) => d.name)).toEqual(['echt']);
    expect(gate.copies).toBe(2);
    // without the own file the copy synced last; a newer schema in a copy still closes the gate
    t.files.delete(deviceFilePath(B));
    expect((await readSchemaGate(t, manifest)).devices.map((d) => d.name)).toEqual(['Version']);
    t.files.set(`devices/${B} 2.json`, encodeDeviceFile({ ...info, deviceId: B, name: 'Kopie', schemaVersion: SYNC_SCHEMA_VERSION + 1, lastSyncAt: '' }));
    expect((await readSchemaGate(t, manifest)).readOnly).toBe(true);
  });

  it('tolerant gelesen; ohne Geräte-Id oder Schema-Version verworfen', () => {
    expect(parseDeviceFile(JSON.stringify({ deviceId: B, schemaVersion: 2, neu: 1 }))).toEqual({ deviceId: B, name: '', platform: '', appVersion: '', schemaVersion: 2, lastSyncAt: '' });
    for (const bad of ['{', '[]', JSON.stringify({ deviceId: 'B B', schemaVersion: 2 }), JSON.stringify({ deviceId: B, schemaVersion: '2' })]) expect(parseDeviceFile(bad)).toBeUndefined();
  });

  it('Tor zu bei höherer schemaVersion eines Geräts oder höherer formatVersion des Manifests; kaputte Gerätedateien zählen nicht', async () => {
    const { manifest } = await createWorkspace(port, A, T);
    const t = new MemoryTransport();
    t.files.set(deviceFilePath(A), encodeDeviceFile({ ...info, schemaVersion: SYNC_SCHEMA_VERSION, lastSyncAt: '' }));
    t.files.set('devices/kaputt.json', '{');
    expect(await readSchemaGate(t, manifest)).toMatchObject({ readOnly: false, devices: [{ deviceId: A }] });
    expect((await readSchemaGate(t, { ...manifest, formatVersion: SYNC_FORMAT_VERSION + 1 })).readOnly).toBe(true);
    t.files.set(deviceFilePath(B), encodeDeviceFile({ ...info, deviceId: B, schemaVersion: SYNC_SCHEMA_VERSION + 1, lastSyncAt: '' }));
    expect((await readSchemaGate(t, manifest)).readOnly).toBe(true);
  });

  it('Prüfsumme der Feldlisten je Schema-Version: jede Änderung an Arten oder Feldern verlangt eine neue SYNC_SCHEMA_VERSION', () => {
    // Nur anhängen: neue Version mit neuer Prüfsumme eintragen, nie eine bestehende Zeile ändern (ältere Geräte kennen sie).
    // ab 3 (r13-s1b) gehören auch die Schlüssel einer Log-Zeile und das Snapshot-Format dazu
    const KNOWN: Record<number, string> = {
      2: 'af7de5c110df36e903fa35e802ef01a6d35b77082ae8080e7702c225c8502099',
      3: '7265cdeb3329aca589afd0221439f6959cd7fe4433e2db4c9dbaf84dc8eb0355',
      // r13-s6: the kind `asset` (media records)
      4: '82ddc8979d6ade92d98beac59549f28b37a334f1ec96981d32700ee77c722909',
      // r13-u5w1 (data stage v6): kind, labelId, recurrenceId, slotMode, shape; the kinds label, recurrence, recurrenceDay, canvasEdge
      5: 'a4efbfcf291f34b249c6245658c61b8531f04d051a01e2a6cdbeb62717057d0e',
      // r13-g17: durationMin (placement), shade, the series' note, the kind „today“, from/to coupled; from 6 on the description
      // also holds the fields a group gained later and the old single fields (what a patch may leave out)
      6: '4d7eeff6f254c5f6f44ef3381c61f580048c4a1079975847d8c23aa7595ea342',
    };
    const description = {
      entities: SYNC_ENTITIES,
      fields: Object.fromEntries(SYNC_ENTITIES.map((e) => [e, Object.keys(ENTITY_FIELDS[e]).sort().map((f) => [f, ENTITY_FIELDS[e][f].required])])),
      coupled: COUPLED_FIELDS,
      deviceLocal: Object.keys(DEVICE_LOCAL_SETTINGS).sort(),
      lineKeys: [...LOG_LINE_KEYS].sort(),
      snapshot: SNAPSHOT_VERSION,
      laterGroupFields: LATER_GROUP_FIELDS,
      oldSingleGroupFields: OLD_SINGLE_GROUP_FIELDS,
      columnSlotModes: COLUMN_SLOT_MODES,
    };
    expect(sha256Hex(canonicalJson(description)), 'Feldlisten geändert: SYNC_SCHEMA_VERSION erhöhen und Prüfsumme neu eintragen').toBe(KNOWN[SYNC_SCHEMA_VERSION]);
  });
});

describe('Ende zu Ende mit AES-256-GCM über MemoryTransport (Anforderung 13)', () => {
  async function created() {
    const folder = new MemoryTransport();
    const ws = await createWorkspace(port, A, T);
    expect(await folder.createFile(MANIFEST_FILE, encodeManifest(ws.manifest))).toBe(true);
    return { folder, ws, cipherA: createCipher(port, ws.manifest.workspaceId, ws.key) };
  }

  it('A legt an, B tritt mit dem Wiederherstellungsschlüssel bei, beide ändern offline, nach zwei Läufen gleicher Bestand', async () => {
    const { folder, ws, cipherA } = await created();
    const a = new Device(A, folder, T, cipherA);
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    await a.sync();

    // B: Manifest lesen, Schlüssel tolerant eingeben (klein, Leerzeichen statt Bindestrichen)
    const state = await inspectTarget(folder);
    if (state.kind !== 'workspace') throw new Error(state.kind);
    const unlocked = await unlockWorkspace(port, state.manifest, ws.recoveryCode.toLowerCase().replace(/-/g, ' '));
    if (!unlocked.ok) throw new Error(unlocked.message);
    expect(unlocked.key.keyId).toBe(ws.key.keyId);
    expect(unlocked.key.key).toEqual(ws.key.key);
    const b = new Device(B, folder, T + 1, createCipher(port, state.manifest.workspaceId, unlocked.key));
    expect((await b.sync()).data).toEqual(seedData());

    // offline: A ändert i1, B ändert i2 und eine Einstellung
    a.now = T + 10;
    a.editTitle('i1', 'Laufen (A)');
    b.now = T + 11;
    b.editTitle('i2', 'Zahnarzt (B)');
    b.outbox.push(...settingsToOps({ hideDone: true }, b.tick(), B));
    // zwei Läufe je Gerät
    a.now = T + 20;
    b.now = T + 21;
    await a.sync();
    await b.sync();
    a.now = T + 30;
    b.now = T + 31;
    await a.sync();
    await b.sync();
    expect(a.data).toEqual(b.data);
    expect(a.data.items.map((i) => i.title).sort()).toEqual(['Laufen (A)', 'Zahnarzt (B)']);
    expect(a.data.settings.hideDone).toBe(true);

    // nichts Lesbares im Ziel: weder Titel noch Schlüssel
    const everything = filesOf(folder);
    for (const secret of ['Laufen', 'Zahnarzt', 'Sport', toHex(ws.key.key), base64Encode(ws.key.key), ws.recoveryCode]) expect(everything).not.toContain(secret);
  });

  it('falscher Wiederherstellungsschlüssel: Tippfehler vor dem Entschlüsseln, fremder Schlüssel danach; falscher Datenschlüssel schreibt nichts', async () => {
    const { folder, ws, cipherA } = await created();
    const a = new Device(A, folder, T, cipherA);
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    await a.sync();
    const typo = `${ws.recoveryCode.slice(0, -1)}${ws.recoveryCode.endsWith('0') ? '2' : '0'}`;
    expect(await unlockWorkspace(port, ws.manifest, typo)).toMatchObject({ ok: false, code: 'input', message: expect.stringContaining('Tippfehler') });
    const other = await createWorkspace(port, B, T);
    expect(await unlockWorkspace(port, ws.manifest, other.recoveryCode)).toMatchObject({ ok: false, code: 'wrong', message: expect.stringContaining('gehört nicht') });
    expect(await unlockWorkspace(port, { ...ws.manifest, encryption: null }, ws.recoveryCode)).toMatchObject({ ok: false, code: 'wrong' });

    // ein Gerät mit falschem Datenschlüssel (gleiche Id): wirft, der Ordner bleibt unverändert
    const before = filesOf(folder);
    const wrong = new Device(B, folder, T + 1, createCipher(port, ws.manifest.workspaceId, { keyId: ws.key.keyId, key: port.randomBytes(32) }));
    wrong.outbox.push(...settingsToOps({ hideDone: true }, wrong.tick(), B));
    await expect(wrong.sync()).rejects.toMatchObject({ name: 'SyncKeyError', code: 'wrong-key' });
    expect(filesOf(folder)).toBe(before);
  });

  it('Schema-Tor: das ältere Gerät schreibt nichts, liest weiter; nach dem Update kommen die zurückgehaltenen Zeilen an', async () => {
    const { folder, ws, cipherA } = await created();
    const a = new Device(A, folder, T, cipherA);
    a.outbox.push(...stateToOps(seedData(), a.tick(), A));
    await a.sync();
    const b = new Device(B, folder, T + 1, createCipher(port, ws.manifest.workspaceId, ws.key));
    await b.sync();
    // ein anderes Gerät meldet eine neuere Schema-Version
    folder.files.set(deviceFilePath('dev-neu'), encodeDeviceFile({ deviceId: 'dev-neu', name: '', platform: 'ios', appVersion: '9', schemaVersion: SYNC_SCHEMA_VERSION + 1, lastSyncAt: '' }));
    const gate = await readSchemaGate(folder, ws.manifest);
    expect(gate.readOnly).toBe(true);
    a.now = T + 5;
    a.editTitle('i1', 'neu von A');
    await a.sync();
    b.now = T + 6;
    b.editTitle('i2', 'zurückgehalten');
    const before = filesOf(folder);
    const r = await b.sync(gate.readOnly);
    expect(filesOf(folder)).toBe(before);
    expect(r.data.items.find((i) => i.id === 'i1')?.title).toBe('neu von A');
    // Update: Tor offen, dieselbe Outbox geht hoch
    b.now = T + 7;
    expect((await b.sync()).appended).toBe(1);
    a.now = T + 8;
    expect((await a.sync()).data.items.find((i) => i.id === 'i2')?.title).toBe('zurückgehalten');
  });
});
