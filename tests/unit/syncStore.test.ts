// Ordner-Sync am Gerät (Plan §8.2, Konzept §14): syncStore gegen den echten appStore (Dexie über fake-indexeddb) und einen
// Ordner im Speicher; das zweite Gerät rechnet direkt mit runSync. Geprüft: erster Abgleich (leerer Ordner, Wahl
// „hochladen“/„übernehmen“, frisches Gerät ohne Wahl), Folgeabgleich nur mit Unterschieden, fremde Änderungen über
// appStore.applySyncDiff ohne Undo-Eintrag und ohne neue Ops (ausgelassene Löschungen ohne Wiederbelebung), Geräte-ID und
// Uhr über „Alles löschen“ hinweg, Basis an den Ordner gebunden (geleert, neu angelegt, älterer Ordner, Großteil gelöscht),
// Fehler lassen Bestand und Basis unberührt, Single-flight auch beim Ordnerwechsel, Halt während Gesten, leise
// automatische Läufe, Zeitstempel je Datensatz; „Alles löschen“ bzw. Import während eines Laufs (nie Grabsteine für den
// alten Bestand, danach die Wahl), eine Wahl verfällt mit dem Neuaufbau, Nutzeraktion während des Schreibens in den Ordner
// bleibt und geht beim nächsten Lauf hoch, Dokument-Konfliktkopie über zwei Geräte.
// Seit Format v2 (r13-s1) liegt in jedem Test-Ordner ein Manifest eines Klartext-Arbeitsbereichs (plainFolder): Die Abläufe
// oben bleiben so unverändert prüfbar; Anlegen, Beitreten, fremder Arbeitsbereich, alte Versuchsfassung, Schema-Tor und
// Schlüsselablage prüft „syncStore: Arbeitsbereich“ mit echtem AES-GCM (WebCrypto).

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_CANVAS_ID, defaultCanvas } from '../../src/core/canvas/cardRules';
import { RECOVERED_COLUMN_ID } from '../../src/core/domain/columns';
import { addWeeks, isoWeekOf, todayLocal, weekRange } from '../../src/core/domain/isoWeek';
import { beforeOf, moveToCell } from '../../src/core/domain/moveRules';
import type { Item, TimeRange } from '../../src/core/domain/types';
import { backupBundleFromTables } from '../../src/core/store/backup';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import { parseExportBundle, type Repository } from '../../src/core/store/repository';
import { planImport } from '../../src/core/exchange/importModes';
import { createCipher, type WorkspaceKey } from '../../src/core/sync/aesGcm';
import { base64Encode } from '../../src/core/sync/bytes';
import type { CipherPort } from '../../src/core/sync/cipher';
import { runSync } from '../../src/core/sync/engine';
import { isDeviceId, packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { createSyncState } from '../../src/core/sync/merge';
import { encodeSnapshot } from '../../src/core/sync/snapshot';
import { diffSyncData, omitFromDiff, type SyncDataDiff } from '../../src/core/sync/materialize';
import { deleteOps, diffToOps, nextTextBases, withTextBases } from '../../src/core/sync/ops';
import { emptySyncData, SYNC_SCHEMA_VERSION, type SyncData, syncedSettingsOf } from '../../src/core/sync/schema';
import { sha256Hex, toHex } from '../../src/core/sync/sha256';
import { MANIFEST_FILE, MemoryTransport, type SyncTransport } from '../../src/core/sync/transport';
import {
  createWorkspace,
  deviceFilePath,
  encodeDeviceFile,
  encodeManifest,
  LEGACY_FOLDER_TEXT,
  NEWER_VERSION_TEXT,
  PLAINTEXT_WORKSPACE_TEXT,
  NOT_EMPTY_TEXT,
  parseDeviceFile,
  parseManifest,
  SYNC_FORMAT,
  unlockWorkspace,
} from '../../src/core/sync/workspace';
import { type SyncFolder, type SyncKeyStore, SYNC_UNAVAILABLE_NATIVE, SYNC_UNAVAILABLE_WEB, SyncUnavailableError } from '../../src/platform/sync/types';
import { setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import {
  APPLY_HOLD_MAX_MS,
  applyDiffToData,
  AUTO_MIN_INTERVAL_MS,
  configureSync,
  deferredTransport,
  describeSyncError,
  encodeSyncBase,
  folderKnowsDevice,
  hasOwnContent,
  holdSyncApply,
  importWithSync,
  isMassRemoval,
  lateLineIssueText,
  parseSyncBase,
  readOnlyTransport,
  RECOVERED_ISSUE_TEXT,
  resetSyncForTests,
  selectCardsWide,
  setSyncWidthForTests,
  stampOps,
  SYNC_FLAGS,
  type SyncPlatform,
  unappliedRemovals,
  unavailableText,
  useSyncStore,
} from '../../src/ui/state/syncStore';
import { StoreDevice } from './syncStoreDevice';
import { webCryptoPort } from './webCryptoPort';
import type { SchedulerHost } from '../../src/core/store/backupRun';
import { createBackupStore } from '../../src/platform/backups/backups.web';
import { readBackupTables } from '../../src/platform/backups/tables.web';
import { createBackupActions } from '../../src/ui/state/backupActions';

// vi.mock wird von Vitest vor die Importe gehoben; die Plattform (Schlüsselablage, Geräteangaben) kommt über configureSync
vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

/** Arbeitsbereich der Test-Ordner: Klartext (encryption null), damit die Geräte unten ohne Schlüssel lesen. */
const PLAIN_WS = '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f';

/** Ordner mit dem Manifest des Klartext-Arbeitsbereichs (Format v2) – wie ein Ordner, den ein Gerät schon angelegt hat. */
function plainFolder<T extends MemoryTransport>(t: T = new MemoryTransport() as T, workspaceId = PLAIN_WS): T {
  t.files.set(
    MANIFEST_FILE,
    encodeManifest({ format: SYNC_FORMAT, formatVersion: 2, workspaceId, createdAt: '2026-10-26T00:00:00.000Z', createdBy: 'dev-b', encryption: null }),
  );
  // r13-su1 (V-4): dev-b created the workspace and has synced once (with nothing) – else a first sync would wait for dev-b's files
  t.snapshots.set('dev-b.json', encodeSnapshot(createSyncState(), 'dev-b', packHlc({ wall: Date.UTC(2026, 9, 26), counter: 0, node: 'dev-b' })));
  return t;
}

/** Schlüsselablage im Speicher (wie IndexedDB `boardy-keys` bzw. der Schlüsselbund). */
function memoryKeyStore(): SyncKeyStore & { map: Map<string, WorkspaceKey>; secrets: Map<string, string> } {
  const map = new Map<string, WorkspaceKey>();
  const secrets = new Map<string, string>();
  return {
    map,
    secrets,
    get: async (ws) => map.get(ws),
    put: async (ws, k) => void map.set(ws, k),
    remove: async (ws) => void map.delete(ws),
    getSecret: async (name) => secrets.get(name),
    putSecret: async (name, value) => void secrets.set(name, value),
    removeSecret: async (name) => void secrets.delete(name),
  };
}

let keys: ReturnType<typeof memoryKeyStore>;
const DEVICE = { name: 'Test-Gerät', platform: 'web', appVersion: '0.1.0' };

/**
 * resetSyncForTests mit den Test-Abhängigkeiten (WebCrypto, Schlüsselablage im Speicher, feste Geräteangaben). Die Abläufe
 * laufen in Klartext-Ordnern (plainFolder): dafür der Testschalter allowPlaintext (R13-S1-B1; die App tritt solchen Ordnern
 * nicht bei – geprüft in „R13-S1-B1“ unten).
 */
function resetSync(next: Parameters<typeof resetSyncForTests>[0] = {}): void {
  // remote: undefined – these flows use the folder only (HTTP connections: tests/unit/syncRemote.test.ts)
  resetSyncForTests({ crypto: webCryptoPort(), keys, device: () => DEVICE, allowPlaintext: true, remote: undefined, ...next });
}

const week = isoWeekOf(todayLocal(new Date()));
const T0 = Date.UTC(2026, 9, 9, 8, 0, 0);
const state = () => useAppStore.getState();
const sync = () => useSyncStore.getState();

let n = 0;
let repo: Repository;
let folder: MemoryTransport;
let platform: SyncPlatform;

async function freshStore(): Promise<Repository> {
  const r = createRepository(createDb(`sync-store-${Date.now()}-${n++}`));
  setRepositoryForTests(r);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await useAppStore.getState().init();
  return r;
}

/** Ordnerwahl im Speicher: pick merkt den Ordner, den `next` liefert; restore gibt ihn wieder (wie der IndexedDB-Handle im Web). */
function pickingPlatform(next: () => SyncFolder): SyncPlatform {
  let remembered: SyncFolder | undefined;
  return {
    isAvailable: () => true,
    unavailableReason: () => undefined,
    pick: async () => (remembered = next()),
    restore: async () => remembered,
    forget: async () => {
      remembered = undefined;
    },
  };
}

function memoryPlatform(transport: SyncTransport, name = 'sync-ordner'): SyncPlatform {
  return pickingPlatform(() => ({ name, transport }));
}

/** Alle Dateien des Ordners samt Inhalt (auch Manifest und Gerätedateien) — „nichts geschrieben“ heißt: unverändert. */
const contents = (t: MemoryTransport) => JSON.stringify([[...t.logs].sort(), [...t.snapshots].sort(), [...t.files].sort()]);

/** Spätere automatische Läufe: Uhr über die Drossel hinaus. */
function pastThrottle() {
  configureSync({ clock: () => Date.now() + AUTO_MIN_INTERVAL_MS + 1 });
}

/** Zweites Gerät: liest den Ordner und schreibt — falls gegeben — die Änderung als Ops (diffToOps mit eigener Uhr). */
class Remote {
  hlc: string | undefined;
  constructor(
    readonly id: string,
    readonly transport: SyncTransport,
    readonly cipher?: CipherPort,
  ) {}

  async sync(change?: (data: SyncData) => SyncData) {
    let r = await runSync(this.transport, { hlc: this.hlc, outbox: [] }, this.id, () => Date.now(), { cipher: this.cipher });
    this.hlc = r.hlc;
    if (change) {
      const tick = packHlc(tickHlc(unpackHlc(this.hlc) ?? zeroHlc(this.id), Date.now()));
      const ops = diffToOps(r.data, change(structuredClone(r.data)), tick, this.id);
      r = await runSync(this.transport, { hlc: tick, outbox: ops }, this.id, () => Date.now(), { cipher: this.cipher });
      this.hlc = r.hlc;
    }
    return r;
  }
}

/**
 * Ein Gerät mit der neuen Textregel (r13-s1b) ohne Store: Basis samt Textfassungen wie syncStore, Ops aus Basis → jetzt mit
 * `base` und `author`, das Ergebnis wird übernommen.
 */
class BasedRemote {
  hlc: string | undefined;
  data: SyncData = emptySyncData();
  private base: { data: SyncData; texts: Record<string, string[]> } = { data: emptySyncData(), texts: {} };
  constructor(
    readonly id: string,
    readonly name: string,
    readonly transport: SyncTransport,
    readonly cipher?: CipherPort,
  ) {}

  async sync(change?: (data: SyncData) => SyncData) {
    if (change) this.data = change(structuredClone(this.data));
    const fresh = packHlc(tickHlc(unpackHlc(this.hlc) ?? zeroHlc(this.id), Date.now()));
    const inBase = new Set(this.base.data.documents.map((d) => d.id));
    const ops = withTextBases(diffToOps(this.base.data, this.data, fresh, this.id), (id) => (inBase.has(id) ? this.base.texts[id] : []), this.name);
    const r = await runSync(this.transport, { hlc: fresh, outbox: ops }, this.id, () => Date.now(), { cipher: this.cipher });
    this.hlc = r.hlc;
    this.base = { data: structuredClone(r.data), texts: nextTextBases(r.data.documents, r.data.documents, r.state, this.base.texts) };
    this.data = structuredClone(r.data);
    return r;
  }
}

/** Test-Chiffre wie in syncEngine.test.ts: umkehrbar, Schlüssel und AAD als Prüfmarke. */
function fakeCipher(key: string): CipherPort {
  const tag = (aad: string) => sha256Hex(`${key}|${aad}`).slice(0, 16);
  return {
    workspaceId: PLAIN_WS,
    keyId: '0000000000000001',
    seal: async (plain, aad) => `${tag(aad)}.${[...encodeURIComponent(plain)].reverse().join('')}`,
    open: async (sealed, aad) => {
      const [t, body] = sealed.split('.', 2);
      if (t !== tag(aad)) throw new Error('Authentifizierung fehlgeschlagen');
      return decodeURIComponent([...body].reverse().join(''));
    },
  };
}

/** Stand eines anderen Geräts: eine Spalte, ein Element. */
function seedB(): SyncData {
  return {
    ...emptySyncData(),
    columns: [{ id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: T0, updatedAt: T0 }],
    items: [{ id: 'b1', title: 'Von B', columnId: 'c1', week, sortKey: 'a0', createdAt: T0, updatedAt: T0 }],
  };
}

async function createItem(title: string): Promise<Item> {
  return state().createItem({ title, columnId: state().columns[0].id, week });
}

async function rename(item: Item, title: string) {
  await state().applyAction('Titel', [{ itemId: item.id, before: { title: item.title }, after: { title } }], false);
}

/** Fällt beim Lesen aus, solange `offline` gesetzt ist (Cloud-Client weg, Laufwerk getrennt). */
class FlakyTransport extends MemoryTransport {
  offline = false;
  async listLogs(): Promise<string[]> {
    if (this.offline) throw new Error('Ordner offline');
    return super.listLogs();
  }
}

/** Ruft `onList` einmal mitten im nächsten Lauf auf (Nutzeraktion während des Abgleichs). */
class HookTransport extends MemoryTransport {
  onList?: () => Promise<void>;
  async listLogs(): Promise<string[]> {
    const hook = this.onList;
    this.onList = undefined;
    if (hook) await hook();
    return super.listLogs();
  }
}

beforeEach(async () => {
  repo = await freshStore();
  folder = plainFolder();
  platform = memoryPlatform(folder);
  keys = memoryKeyStore();
  resetSync({ platform });
});

describe('syncStore: erster Abgleich', () => {
  it('leerer Ordner: der ganze Bestand geht hoch; Geräte-ID, Basis samt eigener Zeile und Status liegen gerätelokal', async () => {
    const item = await createItem('Laufen');
    const outcome = await sync().pickFolder();
    // 4 Spalten + 3 Zeitbereiche + 1 Element + 1 Einstellungs-Op + die Standard-Pinnwand (r12c/p17a: appStore.init legt sie an)
    expect(outcome).toEqual({ kind: 'synced', changes: 0, appended: 10, issues: 0 });
    expect(state().toast?.text).toBe('Abgeglichen · 10 Änderungen hochgeladen');

    const deviceId = await repo.readFlag(SYNC_FLAGS.deviceId);
    expect(isDeviceId(deviceId)).toBe(true);
    expect([...folder.logs.keys()]).toEqual([`${deviceId}.jsonl`]);
    expect(await repo.readFlag(SYNC_FLAGS.folderName)).toBe('sync-ordner');
    const base = parseSyncBase(await repo.readFlag(SYNC_FLAGS.base));
    expect(base?.data.items).toEqual([item]);
    expect(base?.ownSeq).toBe(10);
    expect(unpackHlc(await repo.readFlag(SYNC_FLAGS.hlc))?.node).toBe(deviceId);
    expect(sync().status?.devices).toEqual([expect.objectContaining({ deviceId, own: true, seq: 10, gaps: 0 })]);
    // Flags wandern nicht mit dem Export
    expect(await state().exportJson()).not.toContain('sync.');

    const rb = await new Remote('dev-b', folder).sync();
    expect(rb.data.items).toEqual([item]);
    expect(rb.data.columns.map((c) => c.id).sort()).toEqual(state().columns.map((c) => c.id).sort());
    expect(rb.data.timeRanges).toHaveLength(3);
    expect(rb.data.settings).toEqual(syncedSettingsOf(state().settings));
  });

  it('Bestand auf beiden Seiten: erst die Wahl, ohne etwas zu schreiben; „Stand aus dem Ordner übernehmen“', async () => {
    const b = new Remote('dev-b', folder);
    await b.sync(() => seedB());
    await createItem('Lokal');
    const before = contents(folder);

    const outcome = await sync().pickFolder();
    expect(outcome).toEqual({
      kind: 'choice',
      // r13-sr1: with an item of its own „Zusammenführen“ is preselected
      choice: { reason: 'first', folder: { columns: 1, timeRanges: 0, items: 1, documents: 0, canvases: 0, canvasCards: 0 }, local: { columns: 4, timeRanges: 3, items: 1, documents: 0, canvases: 1, canvasCards: 0 }, devices: 1, preset: 'merge' },
    });
    expect(sync().choice).toBeDefined();
    expect(contents(folder)).toEqual(before); // Probelauf liest nur
    expect(Object.values(state().items).map((i) => i.title)).toEqual(['Lokal']);

    const r = await sync().resolveChoice('adopt');
    expect(r).toMatchObject({ kind: 'synced', appended: 0 });
    expect(sync().choice).toBeUndefined();
    expect(state().columns.map((c) => c.name)).toEqual(['Sport']);
    expect(state().timeRanges).toEqual([]);
    expect(Object.values(state().items).map((i) => i.title)).toEqual(['Von B']);
    expect((await repo.allItems()).map((i) => i.id)).toEqual(['b1']);
    expect((await repo.loadMeta()).columns.map((c) => c.id)).toEqual(['c1']);
    // nichts Eigenes hochgeladen, B sieht seinen Stand unverändert
    expect((await b.sync()).data).toEqual({ ...seedB(), settings: {} });
  });

  it('„Diesen Stand hochladen“ ersetzt den Ordner-Stand — auch für das andere Gerät', async () => {
    const b = new Remote('dev-b', folder);
    await b.sync(() => seedB());
    await createItem('Lokal');
    expect((await sync().pickFolder()).kind).toBe('choice');

    const r = await sync().resolveChoice('upload');
    // 2 Löschungen (Spalte, Element von B) + 4 Spalten + 3 Zeitbereiche + 1 Element + 1 Einstellungs-Op + die Standard-Pinnwand (r12c/p17a)
    expect(r).toEqual({ kind: 'synced', changes: 0, appended: 12, issues: 0 });
    const rb = await b.sync();
    expect(rb.data.columns.map((c) => c.name).sort()).toEqual(state().columns.map((c) => c.name).sort());
    expect(rb.data.items.map((i) => i.title)).toEqual(['Lokal']);
  });

  it('frisches Gerät (nur Standardspalten und -zeitbereiche): übernimmt den Ordner ohne Wahl', async () => {
    await new Remote('dev-b', folder).sync(() => seedB());
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced', appended: 0 });
    expect(sync().choice).toBeUndefined();
    expect(state().columns.map((c) => c.name)).toEqual(['Sport']);
    expect(Object.values(state().items).map((i) => i.title)).toEqual(['Von B']);
  });

  it('gleicher Stand im Ordner (derselbe Ordner nach „Ordner vergessen“): keine Wahl nötig', async () => {
    await createItem('Laufen');
    await sync().pickFolder();
    await sync().forgetFolder();
    expect(await repo.readFlag(SYNC_FLAGS.base)).toBe('');
    expect(sync().connected).toBe(false);
    expect(state().toast?.text).toBe('Sync-Ordner vergessen — der Bestand auf diesem Gerät bleibt');

    expect(await sync().pickFolder()).toEqual({ kind: 'synced', changes: 0, appended: 0, issues: 0 });
  });

  it('resolveChoice ohne offene Wahl und Abbrechen der Wahl haben eigene Gründe', async () => {
    expect(await sync().resolveChoice('adopt')).toEqual({ kind: 'skipped', reason: 'no-choice' });
    await new Remote('dev-b', folder).sync(() => seedB());
    await createItem('Lokal');
    expect((await sync().pickFolder()).kind).toBe('choice');
    pastThrottle();
    expect(await sync().syncNow({ auto: true })).toEqual({ kind: 'skipped', reason: 'choice-pending' });
    sync().cancelChoice();
    expect(await sync().resolveChoice('upload')).toEqual({ kind: 'skipped', reason: 'no-choice' });
  });
});

describe('syncStore: Folgeabgleich', () => {
  it('schickt nur die eigene Änderung; fremde landen ohne Undo-Eintrag im Store und erzeugen keine neuen Ops', async () => {
    const col = state().columns[0];
    const item = await createItem('Laufen');
    await sync().pickFolder();
    const b = new Remote('dev-b', folder);
    await b.sync((d) => ({
      ...d,
      columns: d.columns.map((c) => (c.id === col.id ? { ...c, name: 'Bewegung', updatedAt: c.updatedAt + 1 } : c)),
      items: [...d.items, { ...item, id: 'from-b', title: 'Von B', sortKey: 'b0' }],
    }));
    await rename(item, 'Joggen');
    const undoBefore = (await repo.undo.all()).map((e) => e.id);

    const outcome = await sync().syncNow();
    expect(outcome).toEqual({ kind: 'synced', changes: 2, appended: 1, issues: 0 });
    expect(state().toast?.text).toBe('Abgeglichen · 1 Änderung hochgeladen · 2 übernommen');
    expect(state().columns.find((c) => c.id === col.id)?.name).toBe('Bewegung');
    expect(state().items['from-b']?.title).toBe('Von B');
    expect(state().items[item.id].title).toBe('Joggen');
    expect((await repo.allItems()).map((i) => i.id).sort()).toEqual([item.id, 'from-b'].sort());
    expect((await repo.loadMeta()).columns.find((c) => c.id === col.id)?.name).toBe('Bewegung');
    expect((await repo.undo.all()).map((e) => e.id)).toEqual(undoBefore);

    expect((await b.sync()).data.items.find((i) => i.id === item.id)?.title).toBe('Joggen');
    // nichts Neues: keine Ops, keine Änderungen
    expect(await sync().syncNow()).toEqual({ kind: 'synced', changes: 0, appended: 0, issues: 0 });
    expect(state().toast?.text).toBe('Abgeglichen · alles aktuell');
  });

  it('Basis vor der Hebung → Abgleich ohne Fehler und ohne Rückfrage (r12c/p17a): fehlende Listen der Pinnwand gelten als leer, die lokalen gehen als neu hoch', async () => {
    await createItem('Laufen');
    expect((await sync().pickFolder()).kind).toBe('synced');
    // the base as a version before the pinboard stored it: the five lists of the first sync version, no canvases, no cards
    const raw = JSON.parse((await repo.readFlag(SYNC_FLAGS.base))!) as { ownSeq: number; data: Record<string, unknown> };
    delete raw.data.canvases;
    delete raw.data.canvasCards;
    delete raw.data.assets; // r13-s6: a base from before the pinboard has no media list either
    // r13-u5w1: nor the lists of data stage v6
    for (const key of ['labels', 'recurrences', 'recurrenceDays', 'canvasEdges']) delete raw.data[key];
    expect(Object.keys(raw.data).sort()).toEqual(['columns', 'documents', 'itemDocuments', 'items', 'settings', 'timeRanges']);
    await repo.writeFlag(SYNC_FLAGS.base, JSON.stringify(raw));
    expect(parseSyncBase(JSON.stringify(raw))?.data).toMatchObject({ canvases: [], canvasCards: [], assets: [], labels: [], recurrences: [], recurrenceDays: [], canvasEdges: [] });
    expect(parseSyncBase(JSON.stringify({ ...raw, data: { ...raw.data, canvasCards: 'kaputt' } }))).toBeUndefined(); // present must be a list
    const note = (await state().createNoteOnCanvas(DEFAULT_CANVAS_ID, 0, 0))!;

    const outcome = await sync().syncNow();
    // the default pinboard (new against the old base), the note and its card – no choice, no issue
    expect(outcome).toEqual({ kind: 'synced', changes: 0, appended: 3, issues: 0 });
    expect(sync().choice).toBeUndefined();
    const base = parseSyncBase(await repo.readFlag(SYNC_FLAGS.base));
    expect(base?.data.canvasCards.map((c) => c.id)).toEqual([note.cardId]);
    const rb = await new Remote('dev-b', folder).sync();
    expect(rb.data.canvases.map((c) => c.id)).toEqual([DEFAULT_CANVAS_ID]);
    expect(rb.data.canvasCards.map((c) => [c.id, c.refId])).toEqual([[note.cardId, note.documentId]]);
    expect(await sync().syncNow()).toEqual({ kind: 'synced', changes: 0, appended: 0, issues: 0 });
  });

  it('Standard-Pinnwand eines später gehobenen Geräts setzt keine Umbenennung zurück (P17A-B1): feste Zeitstempel, älter als jede Änderung', async () => {
    await createItem('Laufen');
    expect((await sync().pickFolder()).kind).toBe('synced');
    const t = Date.now();
    const clock = vi.spyOn(Date, 'now');
    try {
      // the other device renames „Allgemein“ half a minute later (17b makes that possible)
      clock.mockReturnValue(t + 30_000);
      await new Remote('dev-b', folder).sync((d) => ({ ...d, canvases: d.canvases.map((c) => (c.id === DEFAULT_CANVAS_ID ? { ...c, title: 'Ideen', updatedAt: t + 30_000 } : c)) }));
      // this device as one that synced before its upgrade: no pinboard in its base, none stored – the upgrade a minute later
      // creates the default pinboard anew; it goes up as a put
      const raw = JSON.parse((await repo.readFlag(SYNC_FLAGS.base))!) as { data: Record<string, unknown> };
      delete raw.data.canvases;
      delete raw.data.canvasCards;
      await repo.writeFlag(SYNC_FLAGS.base, JSON.stringify(raw));
      await repo.applyChangeSet({ deleteCanvasIds: [DEFAULT_CANVAS_ID] });
      clock.mockReturnValue(t + 60_000);
      await state().init();
      expect(state().canvases).toEqual([defaultCanvas()]);
      expect(await sync().syncNow()).toMatchObject({ kind: 'synced', issues: 0 });
      expect(state().canvases.map((c) => c.title)).toEqual(['Ideen']); // the rename stays: the put is older than it
      expect((await new Remote('dev-b', folder).sync()).data.canvases.map((c) => c.title)).toEqual(['Ideen']);
    } finally {
      clock.mockRestore();
    }
  });

  it('Standard-Pinnwand: auch nach einem Abgleich NACH der Umbenennung (alte App, Uhr jünger als die Umbenennung) bleibt der Name (P17A-B2)', async () => {
    await createItem('Laufen');
    expect((await sync().pickFolder()).kind).toBe('synced');
    const t = Date.now();
    const clock = vi.spyOn(Date, 'now');
    try {
      // the other device renames „Allgemein“ half a minute later
      clock.mockReturnValue(t + 30_000);
      await new Remote('dev-b', folder).sync((d) => ({ ...d, canvases: d.canvases.map((c) => (c.id === DEFAULT_CANVAS_ID ? { ...c, title: 'Ideen', updatedAt: t + 30_000 } : c)) }));
      // this device still syncs a quarter of a minute later (as the old app did: the pinboard's ops went to the quarantine, its
      // clock passed the rename all the same)
      clock.mockReturnValue(t + 45_000);
      expect(await sync().syncNow()).toMatchObject({ kind: 'synced', issues: 0 });
      const own = unpackHlc(await repo.readFlag(SYNC_FLAGS.hlc));
      expect(own!.wall, 'its clock is younger than the rename').toBeGreaterThanOrEqual(t + 45_000);
      // … and only then gets its upgrade: no pinboard in its base, none stored – the loading creates the default one anew
      const raw = JSON.parse((await repo.readFlag(SYNC_FLAGS.base))!) as { data: Record<string, unknown> };
      delete raw.data.canvases;
      delete raw.data.canvasCards;
      await repo.writeFlag(SYNC_FLAGS.base, JSON.stringify(raw));
      await repo.applyChangeSet({ deleteCanvasIds: [DEFAULT_CANVAS_ID] });
      clock.mockReturnValue(t + 60_000);
      await state().init();
      expect(state().canvases).toEqual([defaultCanvas()]);
      expect(await sync().syncNow()).toMatchObject({ kind: 'synced', issues: 0 });
      expect(state().canvases.map((c) => c.title)).toEqual(['Ideen']); // its put of the unchanged pinboard is older than the rename
      expect((await new Remote('dev-b', folder).sync()).data.canvases.map((c) => c.title)).toEqual(['Ideen']);
    } finally {
      clock.mockRestore();
    }
  });

  it('Löschen auf dem anderen Gerät entfernt Element, Auswahl, Spalte und Zeitbereich lokal', async () => {
    const item = await createItem('Laufen');
    const [first, second] = state().columns;
    await state().toggleHiddenColumn(second.id);
    const range = state().timeRanges[0];
    await sync().pickFolder();
    state().select(item.id);

    await new Remote('dev-b', folder).sync((d) => ({
      ...d,
      items: [],
      columns: d.columns.filter((c) => c.id !== second.id),
      timeRanges: d.timeRanges.filter((t) => t.id !== range.id),
    }));
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', changes: 3, appended: 0 });
    expect(state().items[item.id]).toBeUndefined();
    expect(state().selectedItemId).toBeUndefined();
    expect(await repo.allItems()).toEqual([]);
    expect(state().columns.map((c) => c.id)).not.toContain(second.id);
    expect(state().columns[0].id).toBe(first.id);
    expect(state().settings.hiddenColumnIds).toEqual([]); // gerätelokale Liste ohne Leiche
    expect(state().timeRanges.map((t) => t.id)).not.toContain(range.id);
    expect((await repo.loadMeta()).timeRanges.map((t) => t.id)).not.toContain(range.id);
  });

  it('Dokumente: kommen an; gelöschte verschwinden samt Verknüpfung – ohne Wiederbelebung', async () => {
    const item = await createItem('Laufen');
    await sync().pickFolder();
    const b = new Remote('dev-b', folder);
    const doc = { id: 'doc-1', title: 'Notiz', markdown: '# Hallo', createdAt: T0, updatedAt: T0 };
    await b.sync((d) => ({ ...d, documents: [doc], itemDocuments: [{ itemId: item.id, documentId: doc.id, sort: 0 }] }));
    await sync().syncNow();
    expect(await repo.documents.forItem(item.id)).toEqual([doc]);

    // appStore.applySyncDiff löscht Dokument und Verknüpfung (repository.documents.delete); nichts bleibt ausgelassen
    await b.sync((d) => ({ ...d, documents: [], itemDocuments: [] }));
    expect(await sync().syncNow()).toEqual({ kind: 'synced', changes: 2, appended: 0, issues: 0 });
    expect(await repo.documents.linksFor([item.id])).toEqual([]);
    expect(await repo.documents.get(doc.id)).toBeUndefined();
    expect(sync().status?.issues).toEqual([]);

    // keine Wiederbelebung: der nächste Lauf schickt nichts, im Ordner bleibt es gelöscht
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 0 });
    expect((await b.sync()).data.documents).toEqual([]);
  });

  it('Store-Aktion lässt eine Dokument-Löschung aus und meldet sie nicht: sie zählt trotzdem als ausgelassen, ohne Wiederbelebung', async () => {
    const item = await createItem('Laufen');
    await sync().pickFolder();
    const b = new Remote('dev-b', folder);
    const doc = { id: 'doc-1', title: 'Notiz', markdown: '# Hallo', createdAt: T0, updatedAt: T0 };
    await b.sync((d) => ({ ...d, documents: [doc], itemDocuments: [{ itemId: item.id, documentId: doc.id, sort: 0 }] }));
    await sync().syncNow();

    // die echte Aktion ohne Dokument-Löschungen und ohne Bericht darüber – das Sicherheitsnetz in finish (unappliedRemovals)
    // muss das Dokument trotzdem als ausgelassen führen, sonst schickte der nächste Lauf es an alle Geräte zurück
    const real = state().applySyncDiff;
    const applySyncDiff = vi.fn(async (diff: SyncDataDiff) => {
      const report = await real({ ...diff, documents: { put: diff.documents.put, remove: [] } });
      return { skipped: report.skipped.filter((s) => s.entity !== 'document') };
    });
    useAppStore.setState({ applySyncDiff });
    try {
      await b.sync((d) => ({ ...d, documents: [], itemDocuments: [] }));
      expect(await sync().syncNow()).toEqual({ kind: 'synced', changes: 1, appended: 0, issues: 1 });
      expect(applySyncDiff).toHaveBeenCalledTimes(1);
      expect(await repo.documents.linksFor([item.id])).toEqual([]);
      expect(await repo.documents.get(doc.id)).toEqual(doc);
      expect(sync().status?.issues).toEqual([{ kind: 'kept', where: 'Dokument „Notiz“', message: expect.any(String) }]);
      expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 0 });
      expect((await b.sync()).data.documents).toEqual([]);
    } finally {
      useAppStore.setState({ applySyncDiff: real });
    }
  });

  it('fremde Änderungen gehen über appStore.applySyncDiff (ein Aufruf je Abgleich, nur mit Änderungen)', async () => {
    await createItem('Laufen');
    await sync().pickFolder();
    const real = state().applySyncDiff;
    const applySyncDiff = vi.fn(real);
    useAppStore.setState({ applySyncDiff });
    try {
      expect(await sync().syncNow()).toMatchObject({ kind: 'synced', changes: 0 });
      expect(applySyncDiff).not.toHaveBeenCalled();
      await new Remote('dev-b', folder).sync((d) => ({ ...d, items: [...d.items, { ...seedB().items[0], columnId: d.columns[0].id }] }));
      expect(await sync().syncNow()).toMatchObject({ kind: 'synced', changes: 1 });
      expect(applySyncDiff).toHaveBeenCalledTimes(1);
      expect(applySyncDiff.mock.calls[0][0].items.put.map((i) => i.id)).toEqual(['b1']);
      expect(state().items.b1?.title).toBe('Von B');
    } finally {
      useAppStore.setState({ applySyncDiff: real });
    }
  });

  it('liest Elemente aus dem Repository: was nur im Speicher fehlt (Datenfenster §5.7), wird nicht gelöscht', async () => {
    const near = await createItem('Nah');
    const far = await createItem('Fern');
    await sync().pickFolder();
    useAppStore.setState({ items: Object.fromEntries(Object.entries(state().items).filter(([id]) => id !== far.id)) });

    expect(await sync().syncNow()).toEqual({ kind: 'synced', changes: 0, appended: 0, issues: 0 });
    expect((await new Remote('dev-b', folder).sync()).data.items.map((i) => i.id).sort()).toEqual([near.id, far.id].sort());
    expect((await repo.allItems()).map((i) => i.id).sort()).toEqual([near.id, far.id].sort());
  });

  it('Single-flight: ein zweiter Aufruf bekommt den laufenden Abgleich', async () => {
    const item = await createItem('Laufen');
    await sync().pickFolder();
    await rename(item, 'Joggen');
    const p1 = sync().syncNow();
    const p2 = sync().syncNow();
    expect(p2).toBe(p1);
    expect(sync().running).toBe(true);
    expect(await p1).toMatchObject({ kind: 'synced', appended: 1 });
    expect(sync().running).toBe(false);
  });

  it('nach „Alles löschen“ bleiben Geräte-ID und Uhr in den Flags (auch über einen Neustart); Basis weg, der Abgleich fragt neu', async () => {
    await createItem('Laufen');
    await sync().pickFolder();
    const deviceId = await repo.readFlag(SYNC_FLAGS.deviceId);
    const hlc = await repo.readFlag(SYNC_FLAGS.hlc);
    expect(isDeviceId(deviceId)).toBe(true);
    expect(hlc).toBeTruthy();
    await state().resetAll();
    // appStore erhält sync.deviceId und sync.hlc (keepDeviceSyncFlags); Basis, Status und Ordnername fallen
    expect(await repo.readFlag(SYNC_FLAGS.deviceId)).toBe(deviceId);
    expect(await repo.readFlag(SYNC_FLAGS.hlc)).toBe(hlc);
    expect(await repo.readFlag(SYNC_FLAGS.base)).toBeUndefined();

    const outcome = await sync().syncNow();
    expect(outcome.kind).toBe('choice');
    expect(await repo.readFlag(SYNC_FLAGS.deviceId)).toBe(deviceId);
    sync().cancelChoice();
    expect(sync().choice).toBeUndefined();
  });
});

describe('syncStore: Basis an den Ordner gebunden', () => {
  it('Ordner geleert: Bestand bleibt, Ordner wird neu befüllt — auch im automatischen Lauf, ohne Meldung', async () => {
    const a = await createItem('A');
    const b = await createItem('B');
    await sync().pickFolder();
    const columns = state().columns.map((c) => c.id).sort();
    folder.logs.clear();
    folder.snapshots.clear();
    pastThrottle();
    state().dismissToast();

    // r13-su1 (V-4): the manifest names dev-b as its creator and dev-b's files are gone – they may still be on their way: the
    // run waits (no upload, no message); „Trotzdem hochladen“ refills the folder
    expect(await sync().syncNow({ auto: true })).toEqual({ kind: 'skipped', reason: 'waiting' });
    expect(folder.logs.size + folder.snapshots.size).toBe(0);
    expect(state().toast).toBeUndefined();
    const outcome = await sync().uploadAnyway();
    expect(outcome).toMatchObject({ kind: 'synced', changes: 0 });
    expect(outcome.kind === 'synced' && outcome.appended).toBe(11); // 4 Spalten + 3 Zeitbereiche + 2 Elemente + Einstellungen + die Standard-Pinnwand (r12c/p17a)
    expect(Object.keys(state().items).sort()).toEqual([a.id, b.id].sort());
    expect(state().columns.map((c) => c.id).sort()).toEqual(columns);
    expect(state().timeRanges).toHaveLength(3);
    expect(state().toast?.text).toBe('Abgeglichen · 11 Änderungen hochgeladen'); // the person chose it

    const rb = await new Remote('dev-b', folder).sync();
    expect(rb.data.items.map((i) => i.id).sort()).toEqual([a.id, b.id].sort());
    expect(rb.data.columns.map((c) => c.id).sort()).toEqual(columns);
    // wieder gebunden: der nächste Lauf gleicht ganz normal ab
    expect(await sync().syncNow()).toEqual({ kind: 'synced', changes: 0, appended: 0, issues: 0 });
  });

  it('Ordner neu angelegt mit fremdem Stand: Wahl statt Löschen, nichts geschrieben, Basis verworfen', async () => {
    await createItem('Lokal');
    await sync().pickFolder();
    folder.logs.clear();
    folder.snapshots.clear();
    await new Remote('dev-b', folder).sync(() => seedB());
    const files = contents(folder);
    pastThrottle();

    const outcome = await sync().syncNow({ auto: true });
    expect(outcome).toEqual({
      kind: 'choice',
      // r13-sr1 (P-SR1-6): unknown folder with own data – „Zusammenführen“ preselected, never „übernehmen“
      choice: { reason: 'unknown-folder', folder: { columns: 1, timeRanges: 0, items: 1, documents: 0, canvases: 0, canvasCards: 0 }, local: { columns: 4, timeRanges: 3, items: 1, documents: 0, canvases: 1, canvasCards: 0 }, devices: 1, preset: 'merge' },
    });
    expect(state().toast?.text).toBe('Der Sync-Ordner kennt dieses Gerät nicht mehr — Wahl unter Sync & Geräte');
    expect(contents(folder)).toEqual(files);
    expect(Object.values(state().items).map((i) => i.title)).toEqual(['Lokal']);
    expect(state().columns).toHaveLength(4);
    expect(await repo.readFlag(SYNC_FLAGS.base)).toBe('');

    expect(await sync().resolveChoice('upload')).toMatchObject({ kind: 'synced' });
    expect((await new Remote('dev-c', folder).sync()).data.items.map((i) => i.title)).toEqual(['Lokal']);
  });

  it('zurück zu einem älteren Ordner mit älterer Historie dieses Geräts: keine stille Rückabwicklung', async () => {
    const folderB = plainFolder();
    let target: SyncFolder = { name: 'A', transport: folder };
    resetSync({ platform: pickingPlatform(() => target) });
    const item = await createItem('alt');
    await sync().pickFolder(); // A kennt „alt“
    target = { name: 'B', transport: folderB };
    await sync().pickFolder();
    await rename(item, 'neu');
    const onlyB = await createItem('nur in B');
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 2 });

    target = { name: 'A', transport: folder };
    const outcome = await sync().pickFolder();
    expect(outcome).toMatchObject({ kind: 'choice', choice: { reason: 'first' } });
    expect(state().items[item.id].title).toBe('neu');
    expect(state().items[onlyB.id]?.title).toBe('nur in B');
  });

  it('derselbe Ordner noch einmal gewählt (sameAsRemembered, Web: isSameEntry): Basis bleibt, keine Wahl', async () => {
    const item = await createItem('Laufen');
    await sync().pickFolder();
    await rename(item, 'Joggen');
    // z. B. nach verlorener Berechtigung neu gewählt: die Plattform erkennt den gemerkten Ordner wieder
    configureSync({ platform: { ...platform, pick: async () => ({ name: 'sync-ordner', transport: folder, sameAsRemembered: true }) } });
    expect(await sync().pickFolder()).toEqual({ kind: 'synced', changes: 0, appended: 1, issues: 0 });
    expect(sync().choice).toBeUndefined();
    expect((await new Remote('dev-b', folder).sync()).data.items.find((i) => i.id === item.id)?.title).toBe('Joggen');

    // Gegenprobe ohne die Kennung: die Basis fällt, der Abgleich beginnt von vorn und fragt (Bestand auf beiden Seiten)
    await rename(state().items[item.id], 'Gehen');
    configureSync({ platform: { ...platform, pick: async () => ({ name: 'sync-ordner', transport: folder }) } });
    expect(await sync().pickFolder()).toMatchObject({ kind: 'choice', choice: { reason: 'first' } });
    expect(await repo.readFlag(SYNC_FLAGS.base)).toBe(''); // geleert = keine Basis
  });

  it('Ordnerwechsel ohne Lücke: ein automatischer Lauf direkt nach der Wahl läuft nicht mit der alten Basis', async () => {
    const item = await createItem('Laufen');
    await sync().pickFolder();
    const folderB = plainFolder();
    let choose!: (f: SyncFolder) => void;
    configureSync({ platform: { ...platform, pick: () => new Promise<SyncFolder>((resolve) => (choose = resolve)) } });
    pastThrottle();

    const picking = sync().pickFolder();
    choose({ name: 'B', transport: folderB });
    for (let i = 0; i < 5; i++) await Promise.resolve();
    const auto = sync().syncNow({ auto: true });
    const [picked, autoOutcome] = await Promise.all([picking, auto]);
    expect(autoOutcome).toBe(picked);
    expect(picked).toMatchObject({ kind: 'synced', changes: 0 });
    expect(Object.keys(state().items)).toEqual([item.id]);
    expect(state().columns).toHaveLength(4);
    expect((await new Remote('dev-b', folderB).sync()).data.items.map((i) => i.id)).toEqual([item.id]);
  });

  it('Abgleich, der den Großteil löschen würde: Wahl statt Anwenden, nichts geschrieben; „übernehmen“ wendet an', async () => {
    await createItem('Lokal');
    await sync().pickFolder();
    await new Remote('dev-b', folder).sync(() => seedB()); // B ersetzt den ganzen Stand
    const files = contents(folder);
    pastThrottle();

    const outcome = await sync().syncNow({ auto: true });
    // r13-sr1 (P-SR1-6): no change of its own not yet sent – this device follows the other one („übernehmen“ preselected)
    expect(outcome).toMatchObject({ kind: 'choice', choice: { reason: 'mass-removal', folder: { items: 1, columns: 1 }, local: { items: 1, columns: 4 }, preset: 'adopt' } });
    expect(state().toast?.text).toBe('Sync angehalten: Der Abgleich würde den Großteil löschen — Wahl unter Sync & Geräte');
    expect(contents(folder)).toEqual(files);
    expect(Object.values(state().items).map((i) => i.title)).toEqual(['Lokal']);
    expect(state().columns).toHaveLength(4);

    expect(await sync().resolveChoice('adopt')).toMatchObject({ kind: 'synced', appended: 0 });
    expect(Object.values(state().items).map((i) => i.title)).toEqual(['Von B']);
    expect(state().columns.map((c) => c.name)).toEqual(['Sport']);
  });

  it('Halt während einer Geste: angewandt wird erst nach der Freigabe', async () => {
    const item = await createItem('Laufen');
    await sync().pickFolder();
    await new Remote('dev-b', folder).sync((d) => ({ ...d, items: [...d.items, { ...item, id: 'from-b', title: 'Von B', sortKey: 'b0' }] }));

    const release = holdSyncApply();
    const running = sync().syncNow();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(sync().running).toBe(true);
    expect(state().items['from-b']).toBeUndefined();
    release();
    release(); // zweite Freigabe wirkt nicht
    expect(await running).toMatchObject({ kind: 'synced', changes: 1 });
    expect(state().items['from-b']?.title).toBe('Von B');
  });

  it('Tastatur-Heben hält den Abgleich wie ein Ziehen: angewandt wird erst, wenn das Heben endet (WN1, RV-W1-3)', async () => {
    const item = await createItem('Laufen');
    await sync().pickFolder();
    await new Remote('dev-b', folder).sync((d) => ({ ...d, items: d.items.map((i) => (i.id === item.id ? { ...i, title: 'Von B', updatedAt: i.updatedAt + 5 } : i)) }));

    expect(state().liftKeyboard(item.id)).toBe(true);
    const running = sync().syncNow();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(sync().running).toBe(true);
    expect(state().keyboardLift?.itemId).toBe(item.id);
    expect(state().items[item.id].title).toBe('Laufen');
    state().cancelKeyboardLift();
    expect(await running).toMatchObject({ kind: 'synced', changes: 1 });
    expect(state().items[item.id].title).toBe('Von B');
    // a sync without a lift does not wait
    pastThrottle();
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
  });

  it('Tastatur-Heben: nach APPLY_HOLD_MAX_MS wendet der Abgleich an, ein zweiter im selben Heben wartet nicht (R14-WN1-B6)', async () => {
    const item = await createItem('Laufen');
    await sync().pickFolder();
    const rename = (name: string) => (d: SyncData) => ({ ...d, columns: d.columns.map((c, i) => (i === 0 ? { ...c, name, updatedAt: c.updatedAt + 5 } : c)) });
    // B renames a column only: the apply does not end the lift (an item or a removed column would)
    await new Remote('dev-b', folder).sync(rename('Von B'));
    // the cap's timer fires when the test says so; every other timer runs as usual
    const caps: (() => void)[] = [];
    const realSetTimeout = globalThis.setTimeout;
    const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
      if (ms === APPLY_HOLD_MAX_MS) {
        caps.push(fn);
        return 0 as unknown as ReturnType<typeof setTimeout>;
      }
      return realSetTimeout(fn, ms);
    }) as typeof setTimeout);
    try {
      expect(state().liftKeyboard(item.id)).toBe(true);
      const running = sync().syncNow();
      await new Promise((resolve) => realSetTimeout(resolve, 30));
      expect(sync().running).toBe(true);
      expect(state().columns[0].name).not.toBe('Von B');
      expect(caps).toHaveLength(1);
      caps[0](); // the cap: the lift's hold counts as stuck
      expect(await running).toMatchObject({ kind: 'synced' });
      expect(state().columns[0].name).toBe('Von B');
      expect(state().keyboardLift?.itemId).toBe(item.id);
      // a second sync in the same lift does not wait again – no new cap, applied at once
      await new Remote('dev-b', folder).sync(rename('Noch einmal B'));
      pastThrottle();
      expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
      expect(state().columns[0].name).toBe('Noch einmal B');
      expect(caps).toHaveLength(1);
    } finally {
      spy.mockRestore();
      state().cancelKeyboardLift();
    }
  });

  it('verworfene Halte (Zeitüberschreitung): eine alte Freigabe hebt einen neuen Halt nicht auf', async () => {
    const stale = holdSyncApply();
    resetSync({ platform }); // verwirft alle Halte wie nach APPLY_HOLD_MAX_MS
    await createItem('Laufen');
    await sync().pickFolder();
    await new Remote('dev-b', folder).sync((d) => ({ ...d, items: [] }));

    const release = holdSyncApply();
    stale();
    const running = sync().syncNow();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(Object.keys(state().items)).toHaveLength(1);
    release();
    expect(await running).toMatchObject({ kind: 'synced', changes: 1 });
    expect(Object.keys(state().items)).toHaveLength(0);
  });

  it('Nutzeraktion während des Laufs: der Lauf beginnt neu und überschreibt sie nicht mit dem Ordner-Stand', async () => {
    const hooked = plainFolder(new HookTransport());
    resetSync({ platform: memoryPlatform(hooked) });
    const item = await createItem('Laufen');
    await sync().pickFolder();
    const b = new Remote('dev-b', hooked);
    await b.sync((d) => ({ ...d, items: d.items.map((i) => ({ ...i, title: 'Von B' })) }));
    hooked.onList = async () => {
      await new Promise((resolve) => setTimeout(resolve, 5)); // später als die Änderung auf B
      await rename(state().items[item.id], 'Lokal neu');
    };

    // r13-sr2 (P-SR2-5) changes the counts on purpose (L-78): the rename here did not know B's – the younger title stays, B's older
    // one comes as a line into the note (one more own line, the note one more change here)
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', changes: 1, appended: 2 });
    expect(state().items[item.id].title).toBe('Lokal neu');
    expect(state().items[item.id].note).toMatch(/^Konfliktkopie Titel – Gerät dev-b, .* UTC: Von B$/);
    expect((await b.sync()).data.items[0].title).toBe('Lokal neu');
  });
});

describe('syncStore: Fehler und leise Läufe', () => {
  it('Ordner fällt aus: Meldung, Bestand und Basis unberührt; die Änderung geht beim nächsten Lauf hoch', async () => {
    const flaky = plainFolder(new FlakyTransport());
    resetSync({ platform: memoryPlatform(flaky) });
    const item = await createItem('Laufen');
    await sync().pickFolder();
    const base = await repo.readFlag(SYNC_FLAGS.base);
    await rename(item, 'Joggen');

    flaky.offline = true;
    expect(await sync().syncNow()).toEqual({ kind: 'failed', message: 'Abgleich fehlgeschlagen: Ordner offline' });
    expect(state().toast?.text).toBe('Abgleich fehlgeschlagen: Ordner offline');
    expect(sync().error).toBe('Abgleich fehlgeschlagen: Ordner offline');
    expect(state().items[item.id].title).toBe('Joggen');
    expect(await repo.readFlag(SYNC_FLAGS.base)).toBe(base);

    flaky.offline = false;
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 1 });
    expect(sync().error).toBeUndefined();
  });

  it('r13-sr2 (P-SR2-6): waiting changes survive a restart – the ops come again whole from base and data', async () => {
    const flaky = plainFolder(new FlakyTransport());
    const platform = memoryPlatform(flaky);
    resetSync({ platform });
    const item = await createItem('Laufen');
    const other = await createItem('Kochen');
    await sync().pickFolder();
    await rename(item, 'Joggen');
    await state().setItemNote(other.id, 'Knie');
    await state().deleteItem(other.id);
    await createItem('Neu');
    flaky.offline = true;
    expect((await sync().syncNow()).kind).toBe('failed');
    // the app restarts: the store's memory is gone, the database and the flags (base, clock) stay
    resetSync({ platform });
    await sync().load();
    flaky.offline = false;
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    const remote = await new Remote('dev-b', flaky).sync();
    expect(remote.data.items.map((i) => i.title).sort()).toEqual(['Joggen', 'Neu']);
  });

  it('verschlüsselter Ordner ohne Schlüssel: SyncKeyError als Toast, nichts geschrieben, nichts geändert', async () => {
    folder.snapshots.delete('dev-b.json'); // dev-b encrypts here: the fixture's plain-text snapshot of dev-b is not its own
    await new Remote('dev-b', folder, fakeCipher('k1')).sync(() => seedB());
    const files = contents(folder);
    const columns = state().columns;

    const outcome = await sync().pickFolder();
    expect(outcome).toEqual({ kind: 'failed', message: 'Der Sync-Ordner ist verschlüsselt — auf diesem Gerät fehlt der Schlüssel' });
    expect(state().toast?.text).toBe('Der Sync-Ordner ist verschlüsselt — auf diesem Gerät fehlt der Schlüssel');
    expect(contents(folder)).toEqual(files);
    expect(state().columns).toEqual(columns);
  });

  it('Ordnerwahl abgebrochen und Plattform ohne Ordner-Sync: Toast, sonst nichts', async () => {
    resetSync({ platform: { ...memoryPlatform(folder), pick: async () => undefined } });
    expect(await sync().pickFolder()).toEqual({ kind: 'skipped', reason: 'cancelled' });
    expect(state().toast?.text).toBe('Kein Ordner gewählt — es bleibt alles, wie es war');
    expect(sync().connected).toBe(false);

    resetSync({ platform: { ...memoryPlatform(folder), isAvailable: () => false, unavailableReason: () => 'Nicht in diesem Browser' } });
    await sync().load();
    expect(sync()).toMatchObject({ available: false, unavailableReason: 'Nicht in diesem Browser', loaded: true });
    expect(await sync().syncNow()).toEqual({ kind: 'skipped', reason: 'unavailable' });
    expect(state().toast?.text).toBe('Nicht in diesem Browser');
    expect(await sync().syncNow({ auto: true })).toEqual({ kind: 'skipped', reason: 'unavailable' });
  });

  it('Meldungen der Plattform erscheinen als Nutzertext ohne Plan-Verweise und Paketnamen', async () => {
    for (const reason of [SYNC_UNAVAILABLE_WEB, SYNC_UNAVAILABLE_NATIVE]) {
      expect(unavailableText(reason)).not.toMatch(/§|Plan|Konzept|react-native|API/);
      expect(describeSyncError(new SyncUnavailableError(reason))).toBe(unavailableText(reason));
    }
    resetSync({ platform: { ...memoryPlatform(folder), isAvailable: () => false, unavailableReason: () => SYNC_UNAVAILABLE_WEB } });
    await sync().load();
    expect(sync().unavailableReason).toBe('Ordner-Sync geht in Chrome, Edge oder Opera am Computer. In Safari und Firefox bleibt Export/Import.');
    await sync().syncNow();
    expect(state().toast?.text).toBe(sync().unavailableReason);
  });

  it('automatische Läufe: nur mit Ordner, gedrosselt, melden sich nur bei fremden Änderungen', async () => {
    expect(await sync().syncNow({ auto: true })).toEqual({ kind: 'skipped', reason: 'no-folder' });
    await createItem('Laufen');
    await sync().pickFolder();
    expect(await sync().syncNow({ auto: true })).toEqual({ kind: 'skipped', reason: 'recent' });

    let offset = AUTO_MIN_INTERVAL_MS + 1;
    configureSync({ clock: () => Date.now() + offset });
    state().dismissToast();
    expect(await sync().syncNow({ auto: true })).toEqual({ kind: 'synced', changes: 0, appended: 0, issues: 0 });
    expect(state().toast).toBeUndefined();

    await new Remote('dev-b', folder).sync((d) => ({ ...d, items: [] }));
    offset += AUTO_MIN_INTERVAL_MS + 1;
    expect(await sync().syncNow({ auto: true })).toMatchObject({ kind: 'synced', changes: 1 });
    expect(state().toast?.text).toBe('1 Änderung von anderen Geräten');
  });

  it('load nach einem Neustart: gemerkter Ordner ohne Rückfrage, Name und letzter Status aus den Flags', async () => {
    await createItem('Laufen');
    await sync().pickFolder();
    const deviceId = await repo.readFlag(SYNC_FLAGS.deviceId);
    resetSync({ platform }); // Speicher weg, Plattform merkt den Ordner (IndexedDB im Web)
    expect(sync().connected).toBe(false);

    await sync().load();
    expect(sync()).toMatchObject({ loaded: true, available: true, connected: true, folderName: 'sync-ordner', deviceId });
    expect(sync().status?.devices).toHaveLength(1);
  });
});

describe('syncStore: reine Helfer', () => {
  const item = (over: Partial<Item>): Item => ({ id: 'i', title: 'x', columnId: 'c1', week: '2026-W41', sortKey: 'a0', createdAt: T0, updatedAt: T0, ...over });
  const range: TimeRange = { id: 't1', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 };

  it('stampOps: Datensätze tragen die Zeit ihrer Änderung — nie unter der letzten Uhr, nie über jetzt', () => {
    const last = { wall: 1_000, counter: 3, node: 'dev-a' };
    const fresh = tickHlc(last, 5_000);
    const data: SyncData = {
      ...emptySyncData(),
      items: [item({ id: 'old', updatedAt: 500 }), item({ id: 'mid', updatedAt: 3_000 }), item({ id: 'future', updatedAt: 9_000 })],
      timeRanges: [range],
    };
    const ops = [...diffToOps(emptySyncData(), data, packHlc(fresh), 'dev-a'), ...deleteOps('item', ['gone'], packHlc(fresh), 'dev-a')];
    const hlcOf = (id: string) => stampOps(ops, data, last, fresh).find((o) => o.id === id)?.hlc;
    expect(hlcOf('old')).toBe(packHlc({ wall: 1_000, counter: 4, node: 'dev-a' }));
    expect(hlcOf('mid')).toBe(packHlc({ wall: 3_000, counter: 0, node: 'dev-a' }));
    expect(hlcOf('future')).toBe(packHlc(fresh));
    expect(hlcOf('t1')).toBe(packHlc(fresh));
    expect(hlcOf('gone')).toBe(packHlc(fresh));
  });

  it('applyDiffToData und omitFromDiff: Basis = vorher + angewandte Änderungen', () => {
    const before: SyncData = { ...emptySyncData(), items: [item({ id: 'a' }), item({ id: 'b' })], timeRanges: [range], settings: { hideDone: false } };
    const after: SyncData = { ...emptySyncData(), items: [item({ id: 'a', title: 'neu' }), item({ id: 'c' })], timeRanges: [range], settings: { hideDone: true } };
    const diff = diffSyncData(before, after, []);
    expect(applyDiffToData(before, diff)).toEqual(after);

    const partial = omitFromDiff(diff, new Set(['item:b', 'settings:settings']));
    expect(partial.changes).toBe(diff.changes - 2);
    const result = applyDiffToData(before, partial);
    expect(result.items.map((i) => i.id).sort()).toEqual(['a', 'b', 'c']);
    expect(result.settings).toEqual({ hideDone: false });
  });

  it('readOnlyTransport liest durch und schreibt nie', async () => {
    const t = new MemoryTransport();
    t.logs.set('x.jsonl', 'zeile\n');
    const ro = readOnlyTransport(t);
    await ro.appendLog('x.jsonl', 'mehr\n');
    await ro.writeLog('y.jsonl', 'neu\n');
    await ro.writeSnapshot('x.json', '{}');
    expect(await ro.readLog('x.jsonl')).toBe('zeile\n');
    expect([...t.logs.keys()]).toEqual(['x.jsonl']);
    expect(t.snapshots.size).toBe(0);
  });

  it('deferredTransport: merkt die Listen, hält Schreibzugriffe bis commit und führt sie in Reihenfolge aus', async () => {
    const t = new MemoryTransport();
    t.logs.set('a.jsonl', '1\n');
    t.snapshots.set('a.json', '{}');
    const gate = deferredTransport(t);
    expect(await gate.transport.listLogs()).toEqual(['a.jsonl']);
    expect(await gate.transport.listSnapshots()).toEqual(['a.json']);
    await gate.transport.writeLog('a.jsonl', '');
    await gate.transport.appendLog('a.jsonl', '2\n');
    await gate.transport.writeSnapshot('b.json', '{"x":1}');
    expect(gate.pending()).toBe(3);
    expect(t.logs.get('a.jsonl')).toBe('1\n');
    expect(t.snapshots.has('b.json')).toBe(false);
    expect(gate.listed).toEqual({ logs: ['a.jsonl'], snapshots: ['a.json'] });

    await gate.commit();
    expect(gate.pending()).toBe(0);
    expect(t.logs.get('a.jsonl')).toBe('2\n');
    expect(t.snapshots.get('b.json')).toBe('{"x":1}');
  });

  it('folderKnowsDevice: eigene Datei im Ordner und eigene Zeilen mindestens bis zur gemerkten', () => {
    const listed = { logs: ['dev-a.jsonl', 'dev-b.jsonl'], snapshots: [] };
    const devices = (seq: number) => [{ deviceId: 'dev-a', seq, hlc: '', gaps: [] }];
    expect(folderKnowsDevice({ devices: devices(9), appended: 0 }, 'dev-a', 9, listed)).toBe(true);
    expect(folderKnowsDevice({ devices: devices(11), appended: 2 }, 'dev-a', 9, listed)).toBe(true);
    expect(folderKnowsDevice({ devices: devices(3), appended: 0 }, 'dev-a', 9, listed)).toBe(false); // ältere Historie
    expect(folderKnowsDevice({ devices: devices(2), appended: 2 }, 'dev-a', 9, listed)).toBe(false); // geleert, neu angehängt
    expect(folderKnowsDevice({ devices: [], appended: 0 }, 'dev-a', 0, { logs: ['dev-b.jsonl'], snapshots: [] })).toBe(false);
    expect(folderKnowsDevice({ devices: [], appended: 0 }, 'dev-a', 0, { logs: [], snapshots: ['dev-a.json'] })).toBe(true);
  });

  it('isMassRemoval: mehr als die Hälfte und mindestens zwei Datensätze', () => {
    const before: SyncData = { ...emptySyncData(), items: [item({ id: 'a' }), item({ id: 'b' }), item({ id: 'c' })], timeRanges: [range] };
    const removing = (...ids: string[]) => diffSyncData(before, { ...before, items: before.items.filter((i) => !ids.includes(i.id)) }, []);
    expect(isMassRemoval(before, removing('a'))).toBe(false);
    expect(isMassRemoval(before, removing('a', 'b'))).toBe(false); // genau die Hälfte
    expect(isMassRemoval(before, removing('a', 'b', 'c'))).toBe(true);
    const single: SyncData = { ...emptySyncData(), items: [item({ id: 'a' })] };
    expect(isMassRemoval(single, diffSyncData(single, emptySyncData(), []))).toBe(false); // ein einzelner Datensatz
  });

  it('hasOwnContent: Standardspalten zählen nicht, Elemente, Dokumente und bearbeitete Spalten schon', () => {
    const column = { id: 'c1', name: 'Arbeit', colorKey: 'blue' as const, order: 0, createdAt: T0, updatedAt: T0 };
    const defaults: SyncData = { ...emptySyncData(), columns: [column], timeRanges: [range] };
    expect(hasOwnContent(defaults)).toBe(false);
    expect(hasOwnContent({ ...defaults, items: [item({})] })).toBe(true);
    expect(hasOwnContent({ ...defaults, documents: [{ id: 'd', title: 'x', markdown: '', createdAt: T0, updatedAt: T0 }] })).toBe(true);
    expect(hasOwnContent({ ...defaults, columns: [{ ...column, name: 'Job', updatedAt: T0 + 1 }] })).toBe(true);
  });

  it('parseSyncBase: liest nur die gebundene Fassung', () => {
    const data: SyncData = { ...emptySyncData(), items: [item({ id: 'a' })] };
    expect(parseSyncBase(encodeSyncBase({ data, ownSeq: 7 }))).toEqual({ data, ownSeq: 7 });
    expect(parseSyncBase(JSON.stringify(data))).toBeUndefined(); // ältere Fassung ohne Bindung → erster Abgleich
    expect(parseSyncBase(JSON.stringify({ data, ownSeq: -1 }))).toBeUndefined();
    expect(parseSyncBase('null')).toBeUndefined();
    expect(parseSyncBase('{kaputt')).toBeUndefined();
    expect(parseSyncBase('')).toBeUndefined();
  });

  it('unappliedRemovals: was nach dem Anwenden noch steht, zählt als ausgelassen', () => {
    const before: SyncData = { ...emptySyncData(), items: [item({ id: 'a' }), item({ id: 'b' })], documents: [{ id: 'd', title: 'x', markdown: '', createdAt: T0, updatedAt: T0 }] };
    const diff = diffSyncData(before, emptySyncData(), []);
    const afterApply: SyncData = { ...before, items: [] };
    expect(unappliedRemovals(diff, afterApply)).toEqual([{ entity: 'document', id: 'd' }]);
    expect(unappliedRemovals(diff, emptySyncData())).toEqual([]);
  });
});

/** Hält appendLog an, solange `onAppend` gesetzt ist (Nutzeraktion, während der Lauf in den Ordner schreibt). */
class AppendHookTransport extends MemoryTransport {
  onAppend?: () => Promise<void>;
  async appendLog(name: string, text: string): Promise<void> {
    const hook = this.onAppend;
    this.onAppend = undefined;
    if (hook) await hook();
    return super.appendLog(name, text);
  }
}

const delLines = (t: MemoryTransport) => [...t.logs.values()].join('\n').split('\n').filter((l) => l.includes('"del"')).length;

describe('syncStore: Neuaufbau und Nutzeraktionen während eines Laufs', () => {
  it('„Alles löschen“, während der Lauf den Ordner liest: nichts hochgeladen, keine Basis – die Wahl kommt wie nach dem Löschen', async () => {
    const hooked = plainFolder(new HookTransport());
    resetSync({ platform: memoryPlatform(hooked) });
    for (const t of ['A', 'B', 'C', 'D']) await createItem(t);
    await sync().pickFolder();
    const files = contents(hooked);
    hooked.onList = () => state().resetAll();

    const outcome = await sync().syncNow();
    expect(outcome).toMatchObject({ kind: 'choice', choice: { reason: 'first', folder: { items: 4 }, local: { items: 0 } } });
    expect(contents(hooked)).toEqual(files); // keine Grabsteine, gar nichts geschrieben
    expect(delLines(hooked)).toBe(0);
    expect(await repo.readFlag(SYNC_FLAGS.base)).toBeFalsy();
    expect(state().items).toEqual({});
    // „Stand aus dem Ordner übernehmen“ holt alles zurück
    expect(await sync().resolveChoice('adopt')).toMatchObject({ kind: 'synced', changes: expect.any(Number) });
    expect(Object.values(state().items).map((i) => i.title).sort()).toEqual(['A', 'B', 'C', 'D']);
  });

  it('Import, während der Lauf in den Ordner schreibt: das Ergebnis verfällt (nichts angewandt, keine Basis), danach die Wahl', async () => {
    const hooked = plainFolder(new AppendHookTransport());
    resetSync({ platform: memoryPlatform(hooked) });
    const a = await createItem('A');
    await createItem('B');
    await sync().pickFolder();
    const json = await state().exportJson();
    await rename(state().items[a.id], 'A neu');
    hooked.onAppend = () => state().importJson(json);

    const outcome = await sync().syncNow();
    expect(outcome).toMatchObject({ kind: 'choice', choice: { reason: 'first' } });
    expect(delLines(hooked)).toBe(0);
    expect(await repo.readFlag(SYNC_FLAGS.base)).toBeFalsy();
    expect(state().items[a.id].title).toBe('A'); // der importierte Stand, nicht der Ordner-Stand
    // was vor dem Import geändert war, liegt im Ordner (es war eine echte Änderung) – überschrieben wird nichts ungefragt
    expect((await new Remote('dev-b', hooked).sync()).data.items.find((i) => i.id === a.id)?.title).toBe('A neu');
  });

  it('eine offene Wahl verfällt mit einem Neuaufbau: „hochladen“ lädt nicht den neuen Bestand hoch, es wird neu entschieden', async () => {
    await createItem('Lokal');
    await new Remote('dev-b', folder).sync(() => seedB());
    expect(await sync().pickFolder()).toMatchObject({ kind: 'choice', choice: { reason: 'first' } });
    await state().resetAll();

    // ohne Bestand und ohne eigene Uhr: übernimmt den Ordner, statt ihn mit dem leeren Stand zu überschreiben
    expect(await sync().resolveChoice('upload')).toMatchObject({ kind: 'synced', appended: 0 });
    expect(delLines(folder)).toBe(0);
    expect((await new Remote('dev-c', folder).sync()).data.items.map((i) => i.title)).toEqual(['Von B']);
    expect(Object.values(state().items).map((i) => i.title)).toEqual(['Von B']);
  });

  it('Nutzeraktion, während der Lauf in den Ordner schreibt: bleibt lokal und geht beim nächsten Lauf hoch (HLC je Feld)', async () => {
    const hooked = plainFolder(new AppendHookTransport());
    resetSync({ platform: memoryPlatform(hooked) });
    const x = await createItem('X');
    const y = await createItem('Y');
    await sync().pickFolder();
    const b = new Remote('dev-b', hooked);
    await b.sync((d) => ({ ...d, items: d.items.map((i) => (i.id === x.id ? { ...i, title: 'X von B', updatedAt: i.updatedAt + 1 } : i)) }));
    await rename(state().items[y.id], 'Y neu'); // damit der Lauf etwas schreibt
    const next = addWeeks(week, 1);
    let moved = false;
    hooked.onAppend = async () => {
      const cur = state().items[x.id];
      const after = moveToCell(cur, next, cur.columnId, cur.sortKey);
      moved = await state().applyAction(`In ${next} verschoben`, [{ itemId: x.id, before: beforeOf(cur, after), after }]);
    };

    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', changes: 0, appended: 1 });
    expect(moved).toBe(true);
    expect(state().items[x.id]).toMatchObject({ week: next, title: 'X' });
    expect((await repo.allItems()).find((i) => i.id === x.id)).toMatchObject({ week: next, title: 'X' });

    // nächster Lauf: die Verschiebung geht hoch, der Titel von B kommt an – beide Änderungen bleiben
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', changes: 1, appended: 1 });
    expect(state().items[x.id]).toMatchObject({ week: next, title: 'X von B' });
    expect((await b.sync()).data.items.find((i) => i.id === x.id)).toMatchObject({ week: next, title: 'X von B' });
  });

  it('Dokument offen, Gerät B ändert es: Speichern auf der alten Fassung legt eine Konfliktkopie an, die überall ankommt', async () => {
    const item = await createItem('Laufen');
    const v1 = { id: 'doc-1', title: 'Notiz', markdown: '- [ ] Schuhe' };
    await state().createDocument({ ...v1, kind: 'document', linkTo: item.id, quiet: true });
    const base = state().docIndex.get(v1.id)!.updatedAt;
    await sync().pickFolder();
    const b = new Remote('dev-b', folder);
    await b.sync((d) => ({ ...d, documents: d.documents.map((doc) => ({ ...doc, markdown: '- [ ] Schuhe\n- [ ] Uhr', updatedAt: base + 5 })) }));
    await sync().syncNow();
    expect(state().docIndex.get(v1.id)?.updatedAt).toBe(base + 5); // open editors follow the revision (r12c/p15b)
    expect((await repo.documents.get(v1.id))?.markdown).toBe('- [ ] Schuhe\n- [ ] Uhr');

    // ein Editor mit der alten Fassung hakt ab: B's Zeile geht nicht verloren
    await state().saveDocumentText(v1.id, '- [x] Schuhe', base);
    const merged = (await repo.documents.get(v1.id))!.markdown;
    expect(merged).toContain('- [ ] Schuhe\n- [ ] Uhr');
    expect(merged).toContain('**Konfliktkopie**');
    expect(merged).toContain('- [x] Schuhe');
    await sync().syncNow();
    expect((await b.sync()).data.documents[0].markdown).toBe(merged);
  });
});

describe('syncStore: Arbeitsbereich (Format v2, r13-s1)', () => {
  const port = webCryptoPort();

  /** Ein anderes Gerät legt einen verschlüsselten Arbeitsbereich an und lädt seinen Stand hoch. */
  async function encryptedByRemote(target: MemoryTransport) {
    const ws = await createWorkspace(port, 'dev-b', Date.now());
    target.files.set(MANIFEST_FILE, encodeManifest(ws.manifest));
    const remote = new Remote('dev-b', target, createCipher(port, ws.manifest.workspaceId, ws.key));
    await remote.sync(() => seedB());
    return { ws, remote };
  }

  async function allFlags(): Promise<string> {
    const values = await Promise.all(Object.values(SYNC_FLAGS).map((k) => repo.readFlag(k)));
    return JSON.stringify(values);
  }

  it('(a) leeres Ziel: neuer, verschlüsselter Arbeitsbereich; Wiederherstellungsschlüssel einmal, Schlüssel nur in der Ablage', async () => {
    const empty = new MemoryTransport();
    resetSync({ platform: memoryPlatform(empty) });
    await createItem('Geheim');
    const outcome = await sync().pickFolder();
    expect(outcome).toMatchObject({ kind: 'synced', appended: 10 });
    const prompt = sync().prompt;
    expect(prompt?.kind).toBe('recovery-key');
    const code = prompt?.kind === 'recovery-key' ? prompt.code : '';

    const manifest = parseManifest(empty.files.get(MANIFEST_FILE)!);
    if (!manifest.ok) throw new Error(manifest.message);
    const ws = manifest.manifest.workspaceId;
    expect(manifest.manifest.encryption?.alg).toBe('AES-256-GCM');
    expect(await repo.readFlag(SYNC_FLAGS.workspaceId)).toBe(ws);
    expect(await repo.readFlag(SYNC_FLAGS.keyId)).toBe(manifest.manifest.encryption?.keyId);
    const key = keys.map.get(ws)!;
    expect(key.keyId).toBe(manifest.manifest.encryption?.keyId);
    expect(sync().encrypted).toBe(true);

    // grobes Kriterium (a): kein Schlüssel und keine Wiederherstellungsbytes in Flags, Export oder Klartext im Ziel
    const secrets = [toHex(key.key), base64Encode(key.key), code, code.replace(/-/g, '')];
    const exported = await state().exportJson();
    const flags = await allFlags();
    for (const secret of secrets) {
      expect(flags).not.toContain(secret);
      expect(exported).not.toContain(secret);
      expect(contents(empty)).not.toContain(secret);
    }
    expect(contents(empty)).not.toContain('Geheim');
    // eigene Gerätedatei mit Schema-Version
    const deviceId = (await repo.readFlag(SYNC_FLAGS.deviceId))!;
    expect(parseDeviceFile(empty.files.get(deviceFilePath(deviceId))!)).toMatchObject({ deviceId, ...DEVICE, schemaVersion: SYNC_SCHEMA_VERSION });

    // ein anderes Gerät tritt mit dem gezeigten Schlüssel bei und liest den Bestand
    const unlocked = await unlockWorkspace(port, manifest.manifest, code);
    if (!unlocked.ok) throw new Error(unlocked.message);
    const rb = await new Remote('dev-b', empty, createCipher(port, ws, unlocked.key)).sync();
    expect(rb.data.items.map((i) => i.title)).toEqual(['Geheim']);

    // der Schlüssel steht nur bis „Ich habe ihn sicher aufbewahrt“ da; der nächste Lauf zeigt ihn nicht wieder
    sync().dismissPrompt();
    expect(sync().prompt).toBeUndefined();
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    expect(sync().prompt).toBeUndefined();
  });

  it('(b) beitreten: erst die Rückfrage, nichts geschrieben; Tippfehler und fremder Schlüssel mit Meldung; richtiger Schlüssel bindet und gleicht ab', async () => {
    const target = new MemoryTransport();
    const { ws, remote } = await encryptedByRemote(target);
    resetSync({ platform: memoryPlatform(target) });
    const files = contents(target);

    expect(await sync().pickFolder()).toEqual({ kind: 'workspace', prompt: 'join' });
    expect(sync().prompt).toEqual({ kind: 'join' });
    expect(contents(target)).toBe(files);
    expect(await repo.readFlag(SYNC_FLAGS.workspaceId)).toBeFalsy();
    // automatische Läufe warten, statt jedes Mal zu fragen
    pastThrottle();
    expect(await sync().syncNow({ auto: true })).toEqual({ kind: 'skipped', reason: 'prompt-pending' });

    expect(await sync().submitRecoveryKey('ABCD')).toMatchObject({ kind: 'failed', message: expect.stringContaining('36 Zeichen') });
    expect(sync().prompt).toMatchObject({ kind: 'join', error: expect.stringContaining('36 Zeichen') });
    const other = await createWorkspace(port, 'dev-c', Date.now());
    expect(await sync().submitRecoveryKey(other.recoveryCode)).toMatchObject({ kind: 'failed', message: expect.stringContaining('gehört nicht') });
    expect(contents(target)).toBe(files);
    expect(keys.map.size).toBe(0);

    // richtig, tolerant eingegeben: Schlüssel ablegen, binden, erster Abgleich (frisches Gerät übernimmt ohne Wahl)
    expect(await sync().submitRecoveryKey(ws.recoveryCode.toLowerCase())).toMatchObject({ kind: 'synced', appended: 0 });
    expect(sync().prompt).toBeUndefined();
    expect(await repo.readFlag(SYNC_FLAGS.workspaceId)).toBe(ws.manifest.workspaceId);
    expect(keys.map.get(ws.manifest.workspaceId)?.keyId).toBe(ws.key.keyId);
    expect(Object.values(state().items).map((i) => i.title)).toEqual(['Von B']);

    // beide ändern, beide gleichen ab: gleicher Bestand
    await rename(state().items.b1, 'von A geändert');
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 1 });
    expect((await remote.sync()).data.items[0].title).toBe('von A geändert');
  });

  it('(b) Schlüssel schon in der Ablage (etwa nach „Ordner vergessen“): still neu gebunden, ohne Rückfrage', async () => {
    const target = new MemoryTransport();
    const { ws } = await encryptedByRemote(target);
    keys.map.set(ws.manifest.workspaceId, ws.key);
    resetSync({ platform: memoryPlatform(target) });
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    expect(sync().prompt).toBeUndefined();
    expect(await repo.readFlag(SYNC_FLAGS.workspaceId)).toBe(ws.manifest.workspaceId);
  });

  it('(c) anderer Arbeitsbereich als gebunden: nie mischen – Rückfrage, nichts geschrieben; „neu verbinden“ führt zum Beitreten', async () => {
    await createItem('Lokal');
    await sync().pickFolder(); // gebunden an PLAIN_WS
    const other = new MemoryTransport();
    const { ws } = await encryptedByRemote(other);
    configureSync({ platform: memoryPlatform(other, 'anderer') });
    const files = contents(other);

    expect(await sync().pickFolder()).toEqual({ kind: 'workspace', prompt: 'foreign' });
    expect(sync().prompt).toEqual({ kind: 'foreign' });
    expect(contents(other)).toBe(files);
    expect(await repo.readFlag(SYNC_FLAGS.workspaceId)).toBe(PLAIN_WS);
    expect(Object.values(state().items).map((i) => i.title)).toEqual(['Lokal']);

    sync().dismissPrompt();
    expect(sync().prompt).toBeUndefined();
    expect(await sync().syncNow()).toEqual({ kind: 'workspace', prompt: 'foreign' });

    expect(await sync().reconnectWorkspace()).toEqual({ kind: 'workspace', prompt: 'join' });
    expect(await repo.readFlag(SYNC_FLAGS.workspaceId)).toBe('');
    expect(contents(other)).toBe(files);
    // Bestand auf beiden Seiten: nach dem Beitreten die gewohnte Wahl
    expect(await sync().submitRecoveryKey(ws.recoveryCode)).toMatchObject({ kind: 'choice', choice: { reason: 'first' } });
  });

  it('(d) Dateien ohne Manifest: alte Versuchsfassung bzw. fremder Inhalt – Meldung, nichts angefasst, nichts angelegt', async () => {
    const legacy = new MemoryTransport();
    legacy.logs.set('dev-b.jsonl', '{"v":1}\n');
    resetSync({ platform: memoryPlatform(legacy) });
    const files = contents(legacy);
    expect(await sync().pickFolder()).toEqual({ kind: 'failed', message: LEGACY_FOLDER_TEXT });
    expect(sync().error).toBe('Dieser Ordner stammt aus der alten Versuchsfassung. Bitte einen leeren Ordner wählen.');
    expect(state().toast?.text).toBe(LEGACY_FOLDER_TEXT);
    expect(contents(legacy)).toBe(files);
    expect(keys.map.size).toBe(0);

    const foreign = new MemoryTransport();
    foreign.files.set('Notizen.txt', 'privat');
    configureSync({ platform: memoryPlatform(foreign) });
    expect(await sync().pickFolder()).toEqual({ kind: 'failed', message: NOT_EMPTY_TEXT });
    expect([...foreign.files.keys()]).toEqual(['Notizen.txt']);
  });

  it('kaputtes Manifest: deutsche Meldung, nichts geschrieben', async () => {
    folder.files.set(MANIFEST_FILE, `{"format":"${SYNC_FORMAT}"`);
    const files = contents(folder);
    const outcome = await sync().pickFolder();
    expect(outcome).toMatchObject({ kind: 'failed', message: expect.stringContaining('ist beschädigt') });
    expect(contents(folder)).toBe(files);
  });

  it('Schema-Tor: neueres Gerät im Ziel → nur lesend, Meldung, nichts geschrieben; Fremdes kommt an; nach dem Update geht das Eigene hoch', async () => {
    const item = await createItem('Laufen');
    await sync().pickFolder();
    const b = new Remote('dev-b', folder);
    await b.sync((d) => ({ ...d, items: d.items.map((i) => ({ ...i, title: 'von B', updatedAt: Date.now() + 1 })) }));
    folder.files.set(deviceFilePath('dev-neu'), encodeDeviceFile({ deviceId: 'dev-neu', name: 'iPad', platform: 'ios', appVersion: '9.0', schemaVersion: SYNC_SCHEMA_VERSION + 1, lastSyncAt: '' }));
    const other = await createItem('nur hier');
    const files = contents(folder);

    const outcome = await sync().syncNow();
    expect(outcome).toMatchObject({ kind: 'synced', appended: 0, readOnly: true });
    expect(sync().readOnly).toBe(true);
    expect(state().toast?.text).toBe(NEWER_VERSION_TEXT);
    expect(contents(folder)).toBe(files); // kein Log, kein Snapshot, keine Gerätedatei
    expect(state().items[item.id].title).toBe('von B');
    expect(state().items[other.id].title).toBe('nur hier');
    // ein zweiter Lauf bleibt still und schreibt weiter nichts
    pastThrottle();
    state().dismissToast();
    expect(await sync().syncNow({ auto: true })).toMatchObject({ kind: 'synced', readOnly: true });
    expect(state().toast).toBeUndefined();
    expect(contents(folder)).toBe(files);

    // „Update“: das neuere Gerät ist weg → das Tor geht auf, die zurückgehaltene Änderung geht hoch
    folder.files.delete(deviceFilePath('dev-neu'));
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 1 });
    expect(sync().readOnly).toBe(false);
    expect((await b.sync()).data.items.map((i) => i.title).sort()).toEqual(['nur hier', 'von B']);
  });

  it('Schema-Tor schon beim Beitreten: das Gerät schreibt nie, fragt aber nicht bei jedem Lauf neu (Basis „held“)', async () => {
    const b = new Remote('dev-b', folder);
    await b.sync(() => seedB());
    folder.files.set(deviceFilePath('dev-b'), encodeDeviceFile({ deviceId: 'dev-b', name: '', platform: 'web', appVersion: '9', schemaVersion: SYNC_SCHEMA_VERSION + 1, lastSyncAt: '' }));
    const files = contents(folder);
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced', readOnly: true });
    expect(Object.values(state().items).map((i) => i.title)).toEqual(['Von B']);
    expect(parseSyncBase(await repo.readFlag(SYNC_FLAGS.base))).toMatchObject({ ownSeq: 0, held: true });
    await createItem('lokal');
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', readOnly: true });
    expect(sync().choice).toBeUndefined();
    expect(contents(folder)).toBe(files);
    // Update: Tor auf, die lokale Änderung geht hoch, ohne Rückfrage
    folder.files.set(deviceFilePath('dev-b'), encodeDeviceFile({ deviceId: 'dev-b', name: '', platform: 'web', appVersion: '9', schemaVersion: SYNC_SCHEMA_VERSION, lastSyncAt: '' }));
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: expect.any(Number) });
    expect((await b.sync()).data.items.map((i) => i.title).sort()).toEqual(['Von B', 'lokal']);
  });

  it('Gerätedatei: nur bei Änderung neu geschrieben; „Ordner vergessen“ löst die Bindung, der Schlüssel bleibt in der Ablage', async () => {
    const empty = new MemoryTransport();
    resetSync({ platform: memoryPlatform(empty) });
    await sync().pickFolder();
    const deviceId = (await repo.readFlag(SYNC_FLAGS.deviceId))!;
    const first = empty.files.get(deviceFilePath(deviceId));
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 0 });
    expect(empty.files.get(deviceFilePath(deviceId))).toBe(first);

    const ws = (await repo.readFlag(SYNC_FLAGS.workspaceId))!;
    await sync().forgetFolder();
    expect(await repo.readFlag(SYNC_FLAGS.workspaceId)).toBe('');
    expect(await repo.readFlag(SYNC_FLAGS.keyId)).toBe('');
    expect(keys.map.has(ws)).toBe(true);
    // der noch nicht bestätigte Wiederherstellungsschlüssel bleibt stehen – er wird nie wieder gezeigt
    expect(sync().prompt?.kind).toBe('recovery-key');
    expect(sync().readOnly).toBe(false);
  });
});

describe('R13-S1-B1: verändertes Manifest und Klartext-Arbeitsbereiche', () => {
  /** Gerät A legt einen verschlüsselten Arbeitsbereich in einem leeren Ordner an und gleicht ab. */
  async function encryptedHere() {
    const target = new MemoryTransport();
    resetSync({ platform: memoryPlatform(target) });
    await createItem('Geheim');
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    sync().dismissPrompt();
    const m = parseManifest(target.files.get(MANIFEST_FILE)!);
    if (!m.ok) throw new Error(m.message);
    return { target, manifest: m.manifest };
  }

  it('Herabstufung (Nachstellung der Prüfung): Manifest ohne encryption, Klartext-Zeile dazu → nichts gelesen, nichts geschrieben, „Aktion nötig“', async () => {
    const { target, manifest } = await encryptedHere();
    // Angreifer mit Schreibzugriff auf den Ordner (Cloud-Anbieter): Verschlüsselung im Manifest entfernen, eine Klartext-Zeile dazulegen
    target.files.set(MANIFEST_FILE, encodeManifest({ ...manifest, encryption: null }));
    const scratch = new MemoryTransport();
    await new Remote('dev-x', scratch).sync(() => seedB());
    for (const [k, v] of scratch.logs) target.logs.set(k, v);
    await createItem('Neu und geheim');
    const files = contents(target);

    expect(await sync().syncNow()).toEqual({ kind: 'workspace', prompt: 'tampered' });
    expect(sync().prompt).toEqual({ kind: 'tampered' });
    expect(state().toast?.text).toContain('Manifest im Sync-Ordner wurde verändert');
    expect(contents(target)).toBe(files);
    expect(contents(target)).not.toContain('Geheim');
    expect(Object.values(state().items).map((i) => i.title).sort()).toEqual(['Geheim', 'Neu und geheim']); // nichts eingeschleust
    // „Aktion nötig“: automatische Läufe warten, statt jedes Mal zu melden
    pastThrottle();
    expect(await sync().syncNow({ auto: true })).toEqual({ kind: 'skipped', reason: 'prompt-pending' });
    // auch „Ordner neu wählen“ (derselbe Ordner) tritt nicht still bei
    expect(await sync().pickFolder()).toEqual({ kind: 'workspace', prompt: 'tampered' });
    expect(contents(target)).toBe(files);

    // das echte Manifest zurück: der Lauf geht wieder, die Rückfrage verschwindet, die Klartext-Zeile bleibt in der Quarantäne
    // (die Neuwahl des Ordners hat die Basis verworfen: erst die gewohnte Wahl)
    target.files.set(MANIFEST_FILE, encodeManifest(manifest));
    expect(await sync().syncNow()).toMatchObject({ kind: 'choice' });
    expect(sync().prompt).toBeUndefined();
    expect(await sync().resolveChoice('upload')).toMatchObject({ kind: 'synced' });
    expect(Object.values(state().items).map((i) => i.title)).not.toContain('Von B');
    expect(contents(target)).not.toContain('Neu und geheim');
  });

  it('andere Schlüssel-Id im Manifest (gleicher Arbeitsbereich) → verändert; ebenso mit Schlüssel in der Ablage, aber ohne Bindung', async () => {
    const { target, manifest } = await encryptedHere();
    const other = await createWorkspace(webCryptoPort(), 'dev-x', Date.now());
    const swapped = { ...manifest, encryption: other.manifest.encryption };
    target.files.set(MANIFEST_FILE, encodeManifest(swapped));
    let files = contents(target);
    expect(await sync().syncNow()).toEqual({ kind: 'workspace', prompt: 'tampered' });
    expect(contents(target)).toBe(files);

    // „Ordner vergessen“ löst die Bindung, der Schlüssel bleibt – ein herabgestuftes Manifest gilt trotzdem als verändert
    target.files.set(MANIFEST_FILE, encodeManifest(manifest));
    await sync().forgetFolder();
    expect(await repo.readFlag(SYNC_FLAGS.keyId)).toBe('');
    target.files.set(MANIFEST_FILE, encodeManifest({ ...manifest, encryption: null }));
    files = contents(target);
    expect(await sync().pickFolder()).toEqual({ kind: 'workspace', prompt: 'tampered' });
    expect(contents(target)).toBe(files);
    expect(await repo.readFlag(SYNC_FLAGS.workspaceId)).toBe('');
  });

  it('Klartext-Arbeitsbereich ohne Testschalter: kein stiller Beitritt – Meldung, nichts gebunden, nichts geschrieben', async () => {
    resetSync({ platform, allowPlaintext: false });
    await createItem('Lokal');
    const files = contents(folder);
    expect(await sync().pickFolder()).toEqual({ kind: 'failed', message: PLAINTEXT_WORKSPACE_TEXT });
    expect(sync().error).toBe(PLAINTEXT_WORKSPACE_TEXT);
    expect(contents(folder)).toBe(files);
    expect(await repo.readFlag(SYNC_FLAGS.workspaceId)).toBeFalsy();
  });
});

describe('r13-s1b: Dokument-Konflikt über zwei Geräte, verschlüsselt (Anforderungen 1 und 6)', () => {
  it('beide offline dasselbe Dokument geändert: überall derselbe Text, die ältere Fassung als Konfliktkopie; danach baut eine Änderung darauf auf', async () => {
    const target = new MemoryTransport();
    resetSync({ platform: memoryPlatform(target) });
    const item = await createItem('Laufen');
    await state().createDocument({ id: 'doc-1', title: 'Plan', markdown: '# Plan\n- [ ] Schuhe', kind: 'document', linkTo: item.id, quiet: true });
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    const prompt = sync().prompt;
    const code = prompt?.kind === 'recovery-key' ? prompt.code : '';
    sync().dismissPrompt();
    const m = parseManifest(target.files.get(MANIFEST_FILE)!);
    if (!m.ok) throw new Error(m.message);
    const unlocked = await unlockWorkspace(webCryptoPort(), m.manifest, code);
    if (!unlocked.ok) throw new Error(unlocked.message);
    const b = new BasedRemote('dev-b', 'Chrome · Windows', target, createCipher(webCryptoPort(), m.manifest.workspaceId, unlocked.key));
    expect((await b.sync()).data.documents[0].markdown).toBe('# Plan\n- [ ] Schuhe');

    // beide offline: B hakt ab und gleicht ab, A ergänzt eine Zeile (später) und gleicht danach ab
    await b.sync((d) => ({ ...d, documents: d.documents.map((x) => ({ ...x, markdown: '# Plan\n- [x] Schuhe', updatedAt: Date.now() })) }));
    const base = state().docIndex.get('doc-1')!.updatedAt;
    await new Promise((resolve) => setTimeout(resolve, 5));
    await state().saveDocumentText('doc-1', '# Plan\n- [ ] Schuhe\n- [ ] Uhr', base);
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 1, changes: 1 });

    const onA = (await repo.documents.get('doc-1'))!.markdown;
    expect(onA.startsWith('# Plan\n- [ ] Schuhe\n- [ ] Uhr')).toBe(true); // jünger: oben
    expect(onA).toMatch(/\*\*Konfliktkopie\*\* – Chrome · Windows, \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/);
    expect(onA).toContain('- [x] Schuhe');
    expect((await b.sync()).data.documents[0].markdown).toBe(onA);
    expect(JSON.stringify([...target.logs.values(), ...target.snapshots.values()])).not.toContain('Schuhe'); // verschlüsselt

    // eine spätere Änderung auf B baut auf dem Ergebnis auf: keine zweite Kopie, A bekommt genau diesen Text
    await b.sync((d) => ({ ...d, documents: d.documents.map((x) => ({ ...x, markdown: `${x.markdown}\nerledigt`, updatedAt: Date.now() })) }));
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', changes: 1 });
    const final = (await repo.documents.get('doc-1'))!.markdown;
    expect(final).toBe(`${onA}\nerledigt`);
    expect(final.split('**Konfliktkopie**').length - 1).toBe(1);
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', changes: 0, appended: 0 });
  });
});

describe('r13-s1b: Auffangspalte (Anforderung 2)', () => {
  it('B löscht eine Spalte, A legt gleichzeitig ein Element hinein: „Wiederhergestellt“ mit Toast und Meldung; B rechnet dasselbe', async () => {
    const item = await createItem('Laufen');
    await sync().pickFolder();
    const b = new Remote('dev-b', folder);
    const doomed = state().columns[1];
    await b.sync((d) => ({ ...d, columns: d.columns.filter((c) => c.id !== doomed.id) }));
    await state().applyAction('Umkategorisiert', [{ itemId: item.id, before: { columnId: item.columnId }, after: { columnId: doomed.id } }], false);

    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 1, issues: 0, recovered: 1 });
    expect(state().toast?.text).toContain('1 Element wiederhergestellt');
    expect(state().items[item.id].columnId).toBe(RECOVERED_COLUMN_ID);
    expect(state().columns.map((c) => c.id)).toContain(RECOVERED_COLUMN_ID);
    expect(state().columns.map((c) => c.id)).not.toContain(doomed.id);
    expect((await repo.allItems()).find((i) => i.id === item.id)?.columnId).toBe(RECOVERED_COLUMN_ID);
    expect(sync().status?.issues).toContainEqual({ kind: 'recovered', where: 'Element „Laufen“', message: RECOVERED_ISSUE_TEXT });
    const rb = await b.sync();
    expect(rb.data.items.find((i) => i.id === item.id)?.columnId).toBe(RECOVERED_COLUMN_ID);
    expect(rb.data.columns.find((c) => c.id === RECOVERED_COLUMN_ID)).toEqual(state().columns.find((c) => c.id === RECOVERED_COLUMN_ID));

    // der nächste Lauf meldet es nicht noch einmal und schreibt nichts
    state().dismissToast();
    const again = await sync().syncNow();
    expect(again).toMatchObject({ kind: 'synced', changes: 0, appended: 0 });
    expect(again).not.toHaveProperty('recovered');

    // die Person legt es zurück in eine Spalte: die Auffangspalte verschwindet überall
    await state().applyAction('Umkategorisiert', [{ itemId: item.id, before: { columnId: RECOVERED_COLUMN_ID }, after: { columnId: item.columnId } }], false);
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 1 });
    expect(state().columns.map((c) => c.id)).not.toContain(RECOVERED_COLUMN_ID);
    expect((await b.sync()).data.columns.map((c) => c.id)).not.toContain(RECOVERED_COLUMN_ID);
  });
});

describe('r13-s1b: Import bei verbundenem Sync und Geräte-Flags (Anforderungen 4 und 5)', () => {
  /** Eine Exportdatei: der Stand dieses Geräts, verändert durch `change`. */
  async function exportFile(change: (b: Record<string, unknown[]>) => void): Promise<string> {
    const b = JSON.parse(await state().exportJson()) as Record<string, unknown[]>;
    change(b);
    return JSON.stringify(b);
  }

  it('Zusammenführen: Neues und Jüngeres gehen beim nächsten Lauf hoch, nichts wird gelöscht; Basis, Bindung und Geräte-Flags bleiben', async () => {
    const keep = await createItem('Bleibt');
    const old = await createItem('Alt');
    await sync().pickFolder();
    const b = new Remote('dev-b', folder);
    await b.sync();
    const flags = await Promise.all(Object.values(SYNC_FLAGS).map((k) => repo.readFlag(k)));
    const file = await exportFile((x) => {
      x.items = (x.items as Item[])
        .filter((i) => i.id === old.id)
        .map((i) => ({ ...i, title: 'Alt, aus der Datei', updatedAt: i.updatedAt + 60_000 }))
        .concat([{ ...old, id: 'aus-datei', title: 'Neu aus der Datei', sortKey: 'z0' }]);
    });

    expect(await state().mergeImportJson(file)).toEqual({ added: 1, updated: 1, copies: 0, skipped: 0 });
    expect(Object.values(state().items).map((i) => i.title).sort()).toEqual(['Alt, aus der Datei', 'Bleibt', 'Neu aus der Datei']);
    expect(await Promise.all(Object.values(SYNC_FLAGS).map((k) => repo.readFlag(k)))).toEqual(flags);

    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 2 });
    const onB = (await b.sync()).data.items.map((i) => i.title).sort();
    expect(onB).toEqual(['Alt, aus der Datei', 'Bleibt', 'Neu aus der Datei']);
    expect(state().items[keep.id]).toBeDefined();
  });

  it('Ersetzen (nach der zweiten Rückfrage): der importierte Stand geht als „hochladen“ in den Ordner – auf den anderen Geräten fehlt, was nicht in der Datei stand', async () => {
    await createItem('Bleibt nicht');
    const stays = await createItem('Bleibt');
    await sync().pickFolder();
    const b = new Remote('dev-b', folder);
    await b.sync();
    const file = await exportFile((x) => {
      x.items = (x.items as Item[]).filter((i) => i.id === stays.id);
    });
    await state().importJson(file);
    expect(await sync().uploadReplacement()).toMatchObject({ kind: 'synced' });
    expect((await b.sync()).data.items.map((i) => i.title)).toEqual(['Bleibt']);
  });

  const importDeps = { newId: () => globalThis.crypto.randomUUID(), label: () => 'Import', now: Date.now() };
  const fileOf = async (change: (b: Record<string, unknown[]>) => void) => parseExportBundle(await exportFile(change));

  it('R13-S1B-H1 (a): „Zusammenführen“ fetches first – a younger change of another device not yet here wins against the file', async () => {
    const old = await createItem('Alt');
    await sync().pickFolder();
    const b = new Remote('dev-b', folder);
    await b.sync();
    // the file is younger than this device's item, the iPad's change younger still – and not fetched yet
    const file = await fileOf((x) => {
      x.items = (x.items as Item[]).map((i) => (i.id === old.id ? { ...i, title: 'Aus der Datei', updatedAt: old.updatedAt + 1 } : i));
    });
    await b.sync((d) => ({ ...d, items: d.items.map((i) => (i.id === old.id ? { ...i, title: 'Vom iPad', updatedAt: old.updatedAt + 2 } : i)) }));
    const { result } = await importWithSync('merge', () => state().applyImport((local) => planImport(local, { kind: 'backup', bundle: file }, 'merge', importDeps), 'Import'));
    expect(result.stats.updated).toBe(0);
    expect(state().items[old.id].title).toBe('Vom iPad');
  });

  it('R13-S5-B1: „Ersetzen“ through applyImport uploads the file as the state of every device – a newer change elsewhere loses', async () => {
    const stays = await createItem('Bleibt');
    await createItem('Geht');
    await sync().pickFolder();
    const b = new Remote('dev-b', folder);
    await b.sync();
    const file = await fileOf((x) => {
      x.items = (x.items as Item[]).filter((i) => i.id === stays.id);
    });
    await b.sync((d) => ({ ...d, items: d.items.map((i) => (i.id === stays.id ? { ...i, title: 'Vom iPad', updatedAt: Date.now() } : i)) }));
    const { result, upload } = await importWithSync('replace', () => state().applyImport((local) => planImport(local, { kind: 'backup', bundle: file }, 'replace', importDeps), 'Ersetzt'));
    expect(result.undoable).toBe(true);
    expect(upload).toMatchObject({ kind: 'synced' });
    expect((await b.sync()).data.items.map((i) => i.title)).toEqual(['Bleibt']);
    expect(Object.values(state().items).map((i) => i.title)).toEqual(['Bleibt']);
  });

  it('R13-S1B-H1 (c): restoring a backup with sync connected is never silent – the next run asks which state counts', async () => {
    await createItem('Hier');
    await sync().pickFolder();
    const json = await exportFile(() => undefined);
    await createItem('Später');
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    await state().importJson(json);
    expect(await sync().syncNow()).toMatchObject({ kind: 'choice' });
  });

  it('Sicherung zurückspielen und Import übernehmen keine sync.*-Flags (Geräte-Id, Uhr, Basis, Arbeitsbereich, Schlüssel-Id)', async () => {
    await createItem('Hier');
    await sync().pickFolder();
    const mine = { deviceId: await repo.readFlag(SYNC_FLAGS.deviceId), hlc: await repo.readFlag(SYNC_FLAGS.hlc) };
    expect(mine.deviceId).toBeTruthy();
    // Sicherung eines anderen Geräts (mit dessen Flags) – zurückgespielt wie in den Einstellungen: über den Import-Weg
    const exported = JSON.parse(await state().exportJson()) as Record<string, unknown[]>;
    const foreignFlags = {
      'sync.deviceId': 'dev-fremd',
      'sync.hlc': packHlc({ wall: T0, counter: 7, node: 'dev-fremd' }),
      'sync.base': encodeSyncBase({ ownSeq: 99, data: emptySyncData() }),
      'sync.workspaceId': '11111111-1111-4111-8111-111111111111',
      'sync.keyId': 'aaaaaaaaaaaaaaaa',
      'sync.status': '{}',
      'sync.folderName': 'Fremd',
    };
    const backup = backupBundleFromTables(
      {
        columns: exported.columns,
        time_ranges: exported.timeRanges,
        items: exported.items,
        settings: [{ key: 'settings', value: '{}' }, ...Object.entries(foreignFlags).map(([key, value]) => ({ key, value }))],
      },
      9,
      T0,
    );
    expect(backup.flags['sync.deviceId']).toBe('dev-fremd');
    const json = JSON.stringify(backup);

    // Zusammenführen: alle Flags dieses Geräts bleiben unverändert
    const before = await Promise.all(Object.values(SYNC_FLAGS).map((k) => repo.readFlag(k)));
    await state().mergeImportJson(json);
    expect(await Promise.all(Object.values(SYNC_FLAGS).map((k) => repo.readFlag(k)))).toEqual(before);

    // Ersetzen bzw. Sicherung zurückspielen: Geräte-Id und Uhr bleiben die dieses Geräts, nichts aus der Datei
    await state().importJson(json);
    expect(await repo.readFlag(SYNC_FLAGS.deviceId)).toBe(mine.deviceId);
    expect(await repo.readFlag(SYNC_FLAGS.hlc)).toBe(mine.hlc);
    for (const key of [SYNC_FLAGS.base, SYNC_FLAGS.workspaceId, SYNC_FLAGS.keyId, SYNC_FLAGS.status, SYNC_FLAGS.folderName]) {
      expect(await repo.readFlag(key), key).not.toBe(foreignFlags[key as keyof typeof foreignFlags]);
    }
    expect(JSON.stringify(await Promise.all(Object.values(SYNC_FLAGS).map((k) => repo.readFlag(k))))).not.toContain('fremd');
  });
});

describe('r13-u5w1: data stage v6 in the store’s sync (R13-U5W1-B1)', () => {
  // r13-sr2 (requirement 1, P-SR2-1 rule 3) changed the second half on purpose: the note on the ordinary item was written without
  // knowing the removal – it is no longer lost, the item comes back with it (before: the removal won)
  it('a note written here on a week item that the other device removed at the same time (its weekPlan: untouched, not due) stays here, and the next run brings it back there; an ordinary item with a note written unseen comes back too (r13-sr2)', async () => {
    const col = state().columns[0];
    await sync().pickFolder();
    const b = new Remote('dev-b', folder);
    const x: Item = { id: `s1~${week}`, title: 'Laufen', columnId: col.id, week, sortKey: 'y0', recurrenceId: 's1', createdAt: T0, updatedAt: T0 };
    const plain: Item = { id: 'plain', title: 'Einkauf', columnId: col.id, week, sortKey: 'y1', createdAt: T0, updatedAt: T0 };
    // r13-w2: the store now creates the week items after a sync (W-E9) and unlinks a week item without its rule – so the series
    // comes with its rule, daily in this week only: x is its week item here, and nothing else is due
    const { monday, sunday } = weekRange(week);
    const rule = { id: 's1', seriesId: 's1', title: 'Laufen', columnId: col.id, unit: 'day' as const, every: 1, from: monday, until: sunday, createdAt: T0, updatedAt: T0 };
    await b.sync((d) => ({ ...d, items: [...d.items, x, plain], recurrences: [rule] }));
    await sync().syncNow();
    expect(state().items[x.id]).toBeDefined();
    // here: a note on both; there, at the same time: both removed
    await state().applyAction('Notiz', [
      { itemId: x.id, before: { note: undefined }, after: { note: 'Knie schonen' } },
      { itemId: plain.id, before: { note: undefined }, after: { note: 'Milch' } },
    ], false);
    await b.sync((d) => ({ ...d, items: d.items.filter((i) => i.id !== x.id && i.id !== plain.id) }));
    await sync().syncNow();
    expect(state().items[x.id]?.note).toBe('Knie schonen');
    expect((await repo.allItems()).find((i) => i.id === x.id)?.note).toBe('Knie schonen');
    expect(state().items[plain.id]?.note).toBe('Milch');
    // the next run sends the week item anew (younger than the removal): every device has it again – the ordinary item as well
    await sync().syncNow();
    const there = (await b.sync()).data.items;
    expect(there.find((i) => i.id === x.id)).toMatchObject({ note: 'Knie schonen', recurrenceId: 's1' });
    expect(there.find((i) => i.id === plain.id)).toMatchObject({ note: 'Milch', title: 'Einkauf' });
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', changes: 0 });
    expect(state().items[x.id]?.note).toBe('Knie schonen');
  });

  it('the lists of data stage v6 go up and come in: labels, a series with its day entries, a connection (no question, no issue)', async () => {
    await sync().pickFolder();
    const b = new Remote('dev-b', folder);
    const label = { id: 'l1', name: 'Wichtig', icon: 'star' as const, columnId: state().columns[0].id, order: 0, createdAt: T0, updatedAt: T0 };
    const rule = { id: 's1', seriesId: 's1', title: 'Laufen', columnId: state().columns[0].id, unit: 'day' as const, every: 1, from: '2026-10-26', createdAt: T0, updatedAt: T0 };
    const day = { id: 's1~2026-10-27', seriesId: 's1', key: '2026-10-27', doneAt: T0, updatedAt: T0 };
    await b.sync((d) => ({ ...d, labels: [label], recurrences: [rule], recurrenceDays: [day] }));
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', issues: 0 });
    expect(await repo.labels.list()).toEqual([label]);
    expect(await repo.recurrences.list()).toEqual([rule]);
    expect(await repo.recurrences.days()).toEqual([day]);
    // removed there → removed here
    await b.sync((d) => ({ ...d, recurrenceDays: [] }));
    await sync().syncNow();
    expect(await repo.recurrences.days()).toEqual([]);
  });
});

describe('r13-k3: Wiederherstellen einer Sicherung in Teilen (Frühprüfung (d), Auftrag runde13-kleinpaket K3 Anf. 4)', () => {
  let backupDb: ReturnType<typeof createDb>;
  // this describe's own store: the backups read the same database as a snapshot (tables.web.ts), at once (no rest, no input)
  beforeEach(async () => {
    const dbName = `k3-restore-${Date.now()}-${n++}`;
    repo = createRepository(createDb(dbName));
    backupDb = createDb(dbName);
    setRepositoryForTests(repo);
    useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
    await state().init();
  });
  const host: SchedulerHost = { now: () => performance.now(), wait: (ms) => new Promise((r) => setTimeout(r, ms)), idle: async () => undefined };
  function backupsHere() {
    const store = createBackupStore(`k3-backups-${Date.now()}-${n++}`);
    const actions = createBackupActions({
      store,
      readTables: () => readBackupTables(undefined, backupDb),
      host,
      watchInput: () => () => undefined,
      newId: () => globalThis.crypto.randomUUID(),
      mode: () => ({ mode: 'aus', set: false }),
    });
    return { store, actions };
  }
  const titles = () => Object.values(state().items).map((i) => i.title).sort();
  const binding = async () => ({ workspaceId: await repo.readFlag(SYNC_FLAGS.workspaceId), keyId: await repo.readFlag(SYNC_FLAGS.keyId), deviceId: await repo.readFlag(SYNC_FLAGS.deviceId) });
  const removeByTitle = async (title: string) => {
    const item = Object.values(state().items).find((i) => i.title === title);
    if (!item) throw new Error(`kein Element „${title}“`);
    await state().deleteItem(item.id);
  };

  it('verschlüsselt verbunden, „Ersetzen“: Bindung, Schlüssel, Geräte-Id und Verbindung bleiben, kein sync.*-Flag aus der Sicherung; das andere Gerät hat danach den Stand der Sicherung, der nächste Abgleich ändert nichts', async () => {
    const target = new MemoryTransport();
    resetSync({ platform: memoryPlatform(target) });
    await createItem('Bleibt');
    await createItem('Auch da');
    expect(await sync().pickFolder()).toMatchObject({ kind: 'synced' });
    const prompt = sync().prompt;
    const code = prompt?.kind === 'recovery-key' ? prompt.code : '';
    sync().dismissPrompt();
    const m = parseManifest(target.files.get(MANIFEST_FILE)!);
    if (!m.ok) throw new Error(m.message);
    const unlocked = await unlockWorkspace(webCryptoPort(), m.manifest, code);
    if (!unlocked.ok) throw new Error(unlocked.message);
    const b = new Remote('dev-b', target, createCipher(webCryptoPort(), m.manifest.workspaceId, unlocked.key));
    expect((await b.sync()).data.items.map((i) => i.title).sort()).toEqual(['Auch da', 'Bleibt']);

    const { store, actions } = backupsHere();
    const { head } = await actions.takeEventBackup('vor-import');
    expect(head.parts?.length).toBeGreaterThan(0);
    const inBackup = (JSON.parse((await store.read(head.id))!.json) as { flags: Record<string, string> }).flags;
    expect(inBackup[SYNC_FLAGS.workspaceId]).toBe(m.manifest.workspaceId);
    // afterwards: one item removed, one added, synced – both devices without „Bleibt“
    await removeByTitle('Bleibt');
    await createItem('Danach');
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    expect((await b.sync()).data.items.map((i) => i.title).sort()).toEqual(['Auch da', 'Danach']);
    const bound = await binding();
    expect(await repo.readFlag(SYNC_FLAGS.hlc)).not.toBe(inBackup[SYNC_FLAGS.hlc]);
    const folderName = sync().folderName;

    const outcome = await actions.restoreBackup(head.id, 'replace');
    expect(outcome).toMatchObject({ kind: 'imported', upload: { kind: 'synced' } });
    expect(titles()).toEqual(['Auch da', 'Bleibt']);
    // the binding, the device id, the key and the connection stay; the clock is this device's (never the backup's)
    expect(await binding()).toEqual(bound);
    expect(await repo.readFlag(SYNC_FLAGS.hlc)).not.toBe(inBackup[SYNC_FLAGS.hlc]);
    expect(await keys.get(m.manifest.workspaceId)).toBeDefined();
    expect(sync().folderName).toBe(folderName);
    expect(sync().prompt).toBeUndefined();
    // before restoring an event backup was taken (the state that was replaced)
    expect((await store.list()).map((x) => x.name)).toContain('vor-wiederherstellen');
    // the other device has the backup's state – nothing more is removed: no mass deletion, the next run changes nothing
    expect((await b.sync()).data.items.map((i) => i.title).sort()).toEqual(['Auch da', 'Bleibt']);
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', changes: 0 });
    expect(titles()).toEqual(['Auch da', 'Bleibt']);
  });

  it('verbunden, „Zusammenführen“: nichts wird gelöscht, die Bindung und die Geräte-Id bleiben', async () => {
    await createItem('Alt');
    await sync().pickFolder();
    const { actions } = backupsHere();
    const { head } = await actions.takeEventBackup('vor-import');
    await removeByTitle('Alt');
    await createItem('Neu');
    await sync().syncNow();
    const bound = await binding();
    expect(await actions.restoreBackup(head.id, 'merge')).toMatchObject({ kind: 'imported' });
    expect(titles()).toEqual(['Alt', 'Neu']);
    expect(await binding()).toEqual(bound);
  });

  it('ohne Sync wie bisher (Import der Datei): der Bestand der Sicherung zurück, Geräte-Id und Uhr bleiben', async () => {
    await createItem('Vorher');
    await repo.writeFlag(SYNC_FLAGS.deviceId, 'dev-hier');
    await repo.writeFlag(SYNC_FLAGS.hlc, packHlc({ wall: T0, counter: 1, node: 'dev-hier' }));
    const { actions } = backupsHere();
    const { head } = await actions.takeEventBackup('vor-loeschen');
    await state().resetAll();
    expect(titles()).toEqual([]);
    const later = packHlc({ wall: T0 + 5, counter: 2, node: 'dev-hier' });
    await repo.writeFlag(SYNC_FLAGS.hlc, later);
    expect(await actions.restoreBackup(head.id)).toEqual({ kind: 'replaced' });
    expect(titles()).toEqual(['Vorher']);
    expect(await repo.readFlag(SYNC_FLAGS.deviceId)).toBe('dev-hier');
    expect(await repo.readFlag(SYNC_FLAGS.hlc)).toBe(later);
  });

  it('Hauptbau: Liste, „Jetzt sichern“ ohne Änderung schreibt nichts, Vorbereiten prüft vor der Frage, Löschen; die Einstellungen hören jede Änderung', async () => {
    await createItem('Eins');
    const { actions } = backupsHere();
    let heard = 0;
    const stop = actions.subscribe(() => void heard++);
    const first = await actions.takeEventBackup('von-hand');
    expect(first).toMatchObject({ written: true, head: { kind: 'ereignis', name: 'von-hand' } });
    // unchanged: the backup that holds the same data, nothing written
    expect(await actions.takeEventBackup('von-hand')).toEqual({ head: first.head, written: false });
    expect((await actions.list()).map((b) => b.id)).toEqual([first.head.id]);
    const prepared = await actions.prepareRestore(first.head.id);
    expect(prepared).toMatchObject({ bound: false, meta: { id: first.head.id } });
    expect(prepared.bundle.items.map((i) => i.title)).toEqual(['Eins']);
    expect((JSON.parse(await actions.readJson(first.head.id)) as { items: unknown[] }).items).toHaveLength(1);
    // restoring without the backup before (the user went on after it failed): no „vor-wiederherstellen“
    await removeByTitle('Eins');
    expect(await actions.restore(prepared, 'replace', { withoutBackup: true })).toEqual({ kind: 'replaced' });
    expect(titles()).toEqual(['Eins']);
    expect((await actions.list()).map((b) => b.name)).toEqual(['von-hand']);
    await actions.remove(first.head.id);
    expect(await actions.list()).toEqual([]);
    expect(heard).toBe(3); // written, restored, removed
    stop();
    await actions.takeEventBackup('von-hand');
    expect(heard).toBe(3);
  });

  it('R13-K3-B4: die älteste von drei Ereignis-Sicherungen wiederherstellen – sie bleibt in der Liste; scheitert das Einspielen, geht ein zweiter Versuch; erst ohne Halten rotiert sie wie sonst', async () => {
    const { actions } = backupsHere();
    const ids = (list: { id: string }[]) => list.map((b) => b.id);
    const events = async () => (await actions.list()).filter((b) => b.kind === 'ereignis');
    await createItem('Eins');
    const oldest = (await actions.takeEventBackup('von-hand')).head;
    await createItem('Zwei');
    await actions.takeEventBackup('von-hand');
    await createItem('Drei');
    await actions.takeEventBackup('von-hand');
    await createItem('Vier');
    expect(await actions.restoreBackup(oldest.id)).toEqual({ kind: 'replaced' });
    expect(titles()).toEqual(['Eins']);
    // the backup before restoring was written (the state with four items) – and the restored one is still there as an extra
    expect(ids(await events())).toContain(oldest.id);
    expect((await events()).map((b) => b.name)).toEqual(['vor-wiederherstellen', 'von-hand', 'von-hand', 'von-hand']);
    // a failing import: the backup stays for a second attempt
    await createItem('Fünf');
    const importJson = state().importJson;
    useAppStore.setState({ importJson: async () => Promise.reject(new Error('Speicher voll')) });
    try {
      await expect(actions.restoreBackup(oldest.id)).rejects.toThrow('Speicher voll');
    } finally {
      useAppStore.setState({ importJson });
    }
    expect(ids(await events())).toContain(oldest.id);
    expect(await actions.restoreBackup(oldest.id)).toEqual({ kind: 'replaced' });
    expect(titles()).toEqual(['Eins']);
    // held (the open question) it stays through another backup; released, the next one rotates it out like any other
    const release = actions.hold(oldest.id);
    await createItem('Sechs');
    await actions.takeEventBackup('vor-import');
    expect(ids(await events())).toContain(oldest.id);
    release();
    release(); // idempotent
    await createItem('Sieben');
    await actions.takeEventBackup('vor-import');
    expect(ids(await events())).not.toContain(oldest.id);
    expect(await events()).toHaveLength(3);
  });

  it('eine beschädigte Sicherung ändert nichts (geprüft, bevor etwas geschieht)', async () => {
    await createItem('Bleibt so');
    const { store, actions } = backupsHere();
    const { head } = await actions.takeEventBackup('vor-import');
    await store.writePart(head.id, 0, '[]');
    await expect(actions.restoreBackup(head.id)).rejects.toThrow(/beschädigt/);
    expect(titles()).toEqual(['Bleibt so']);
    expect((await store.list()).filter((x) => x.name === 'vor-wiederherstellen')).toHaveLength(0);
  });
});

describe('syncStore: Werbe-Version (r13-ad1, AD-E10)', () => {
  it('with the marker every action returns „blocked“ without effect: no file in the folder, no flag, no sign-in; load only sets blocked', async () => {
    const signIn = vi.fn();
    resetSync({ platform, blocked: () => true, signIn });
    await createItem('Beispiel');
    const before = contents(folder);
    await sync().load();
    expect(sync()).toMatchObject({ blocked: true, loaded: true, connected: false });
    const blocked = { kind: 'skipped', reason: 'blocked' };
    expect(await sync().pickFolder()).toEqual(blocked);
    expect(await sync().syncNow()).toEqual(blocked);
    expect(await sync().syncNow({ auto: true })).toEqual(blocked);
    expect(await sync().resolveChoice('upload')).toEqual(blocked);
    expect(await sync().submitRecoveryKey('ABCD')).toEqual(blocked);
    expect(await sync().reconnectWorkspace()).toEqual(blocked);
    expect(await sync().uploadReplacement()).toEqual(blocked);
    expect(await sync().connect({ provider: 'webdav', url: 'https://x.example/dav/', user: 'u', password: 'p', dir: 'daten' } as never)).toEqual(blocked);
    expect(await sync().renew({ provider: 'webdav', url: 'https://x.example/dav/', user: 'u', password: 'p', dir: 'daten' } as never)).toEqual(blocked);
    expect(await sync().signIn('onedrive')).toEqual(blocked);
    expect(signIn).not.toHaveBeenCalled();
    expect(contents(folder)).toBe(before);
    expect(await repo.readFlag(SYNC_FLAGS.folderName)).toBeUndefined();
    expect(await repo.readFlag(SYNC_FLAGS.base)).toBeUndefined();
  });

  it('without the marker nothing changes: the folder is chosen and synced as before', async () => {
    resetSync({ platform, blocked: () => false });
    await createItem('Echt');
    await sync().load();
    expect(sync().blocked).toBe(false);
    expect((await sync().pickFolder()).kind).toBe('synced');
  });
});

// r13-sr2 (V-2): the reviewer's case „A1 (B7) am echten syncStore“ (.werkstatt/release-1.0/sa0/pruefung/diagnose-store.test.ts,
// a diagnosis without expectation) with the expectation of requirement 1 – A drives runSync like the store (base and knowledge,
// syncStoreDevice.ts); and requirement 6 at the store: refused removals and conflict copies stand with their place under
// „Nicht übernommen“, the state counts them.
describe('r13-sr2 at the real syncStore: late lines and conflict copies', () => {
  const pause = () => new Promise((resolve) => setTimeout(resolve, 5));

  it('Prüfung A1 (B7): B (echter Store) schreibt die Notiz offline, A entfernt das Element ohne sie gesehen zu haben – die Notiz bleibt', async () => {
    const folder = plainFolder(new MemoryTransport());
    resetSync({ platform: memoryPlatform(folder) });
    const x = await createItem('Laufen');
    await sync().pickFolder();
    const a = new StoreDevice('dev-a', folder);
    await a.sync(Date.now()); // A's view without the note
    await pause();
    await state().setItemNote(x.id, 'Knie');
    await pause();
    expect((await sync().syncNow()).kind).toBe('synced'); // B uploads the note
    await pause();
    // A removes the item on its old view: refused (rule 1), it stays with the note
    a.edit((d) => ({ ...d, items: d.items.filter((i) => i.id !== x.id) }));
    const ra = await a.sync(Date.now());
    expect(ra.refused.map((r) => r.id)).toEqual([x.id]);
    expect(a.data.items.find((i) => i.id === x.id)?.note).toBe('Knie');
    await pause();
    await sync().syncNow();
    expect(state().items[x.id]?.note).toBe('Knie');
  });

  it('requirement 6: the store refuses a removal (another device changed the item unseen) – listed with its place, counted', async () => {
    const folder = plainFolder(new MemoryTransport());
    resetSync({ platform: memoryPlatform(folder) });
    const x = await createItem('Laufen');
    await sync().pickFolder();
    const b = new StoreDevice('dev-b', folder);
    await b.sync(Date.now());
    b.edit((d) => ({ ...d, items: d.items.map((i) => (i.id === x.id ? { ...i, note: 'Knie', updatedAt: Date.now() } : i)) }));
    await pause();
    await b.sync(Date.now());
    await pause();
    await state().deleteItem(x.id);
    await pause();
    const r = await sync().syncNow();
    expect(r).toMatchObject({ kind: 'synced' });
    expect(state().items[x.id]?.note).toBe('Knie');
    expect(sync().status?.issues).toContainEqual({ kind: 'refused', where: 'Element „Laufen“', message: lateLineIssueText('refused', 'dev-b') });
    expect(sync().status?.issueCount).toBeGreaterThanOrEqual(1);
  });

  it('requirement 6: concurrent notes – the conflict copy stands with its place under „Nicht übernommen“ on every device', async () => {
    const folder = plainFolder(new MemoryTransport());
    resetSync({ platform: memoryPlatform(folder) });
    const x = await createItem('Laufen');
    await sync().pickFolder();
    const b = new StoreDevice('dev-b', folder);
    await b.sync(Date.now());
    // both write the note before seeing the other's; the store's is younger
    b.edit((d) => ({ ...d, items: d.items.map((i) => (i.id === x.id ? { ...i, note: 'vom PC', updatedAt: Date.now() } : i)) }));
    await pause();
    await state().setItemNote(x.id, 'vom iPad');
    await b.sync(Date.now());
    await pause();
    await sync().syncNow();
    await pause();
    await b.sync(Date.now());
    const note = state().items[x.id]?.note ?? '';
    expect(note.startsWith('vom iPad')).toBe(true);
    expect(note).toContain('**Konfliktkopie** – Gerät dev-b');
    expect(note).toContain('vom PC');
    expect(b.data.items.find((i) => i.id === x.id)?.note).toBe(note);
    expect(sync().status?.issues).toContainEqual({ kind: 'conflict', where: 'Element „Laufen“', message: 'Gleichzeitig geändert – der andere Text steht als Konfliktkopie in der Notiz' });
  });
});

// r13-sr2 (requirement 4, P-SR2-4; SA0 store „A2 (d)“, red in SA0 alle-2.log, taken over with the expectations of P-SR2-4): a bound
// device never writes into a target whose workspace is gone or another one – it asks („Neu anlegen“ / „Trennen“, „Neu verbinden“ /
// „Trennen“), the local data stay, a deleted workspace is never created again silently.
describe('A2 (d) Arbeitsbereich im Ziel gelöscht oder ersetzt (R13-S-REST d)', () => {
  it('(d) ein gelöschter Arbeitsbereich wird erkannt: kein stilles neues Manifest, lokale Daten bleiben', async () => {
    const folder = plainFolder(new MemoryTransport());
    resetSync({ platform: memoryPlatform(folder) });
    await createItem('Hier');
    await sync().pickFolder();
    // the workspace is deleted in the target (another device: „Trennen und Cloud-Daten löschen“, or the folder emptied)
    folder.logs.clear();
    folder.snapshots.clear();
    folder.files.clear();
    const outcome = await sync().syncNow();
    expect(folder.files.get(MANIFEST_FILE)).toBeUndefined();
    expect(outcome.kind).not.toBe('synced');
    expect(Object.values(state().items).map((i) => i.title)).toEqual(['Hier']);
    // P-SR2-4: the choice names the gone workspace; nothing was written
    expect(outcome).toEqual({ kind: 'workspace', prompt: 'create' });
    expect(sync().prompt).toEqual({ kind: 'create', gone: true });
    expect(folder.logs.size + folder.snapshots.size).toBe(0);
    // „Neu anlegen“: checked once more, a new workspace (only new) with this device's data
    const created = await sync().confirmCreate();
    expect(created.kind).toBe('synced');
    expect(folder.files.get(MANIFEST_FILE)).toBeDefined();
    expect(Object.values(state().items).map((i) => i.title)).toEqual(['Hier']);
    expect(folder.logs.size).toBe(1);
  });

  it('„Trennen“ after the workspace is gone: no manifest, the local data stay', async () => {
    const folder = plainFolder(new MemoryTransport());
    resetSync({ platform: memoryPlatform(folder) });
    await createItem('Hier');
    await sync().pickFolder();
    folder.logs.clear();
    folder.snapshots.clear();
    folder.files.clear();
    await sync().syncNow();
    await sync().disconnect();
    expect(sync().connected).toBe(false);
    expect(sync().prompt).toBeUndefined();
    expect(folder.files.get(MANIFEST_FILE)).toBeUndefined();
    expect(Object.values(state().items).map((i) => i.title)).toEqual(['Hier']);
  });

  it('the manifest only shows late (a store that delivers it later): the bound device creates none and asks', async () => {
    class LateManifest extends MemoryTransport {
      hidden = false;
      override async listFiles(dir: string): Promise<string[]> {
        return this.hidden ? [] : super.listFiles(dir);
      }
      override async readFile(name: string): Promise<string | undefined> {
        return this.hidden ? undefined : super.readFile(name);
      }
      override async listLogs(): Promise<string[]> {
        return this.hidden ? [] : super.listLogs();
      }
      override async listSnapshots(): Promise<string[]> {
        return this.hidden ? [] : super.listSnapshots();
      }
    }
    const folder = plainFolder(new LateManifest());
    resetSync({ platform: memoryPlatform(folder) });
    await createItem('Hier');
    await sync().pickFolder();
    const manifest = folder.files.get(MANIFEST_FILE);
    const before = contents(folder);
    folder.hidden = true;
    expect(await sync().syncNow()).toEqual({ kind: 'workspace', prompt: 'create' });
    expect(folder.files.get(MANIFEST_FILE)).toBe(manifest);
    expect(contents(folder)).toBe(before);
    // delivered: the next run syncs as before
    folder.hidden = false;
    expect((await sync().syncNow()).kind).toBe('synced');
    expect(folder.files.get(MANIFEST_FILE)).toBe(manifest);
  });

  it('another workspace in the target: never created, the foreign manifest untouched, nothing written; „Trennen“ keeps both', async () => {
    const folder = plainFolder(new MemoryTransport());
    resetSync({ platform: memoryPlatform(folder) });
    await createItem('Hier');
    await sync().pickFolder();
    // the target now holds another workspace (another person's folder, or a new one after „Trennen und Cloud-Daten löschen“)
    folder.logs.clear();
    folder.snapshots.clear();
    folder.files.clear();
    plainFolder(folder, '1e1e1e1e-1e1e-4e1e-8e1e-1e1e1e1e1e1e');
    const foreign = contents(folder);
    expect(await sync().syncNow()).toEqual({ kind: 'workspace', prompt: 'foreign' });
    expect(contents(folder)).toBe(foreign);
    await sync().disconnect();
    expect(contents(folder)).toBe(foreign);
    expect(Object.values(state().items).map((i) => i.title)).toEqual(['Hier']);
  });
});

// r14-pw (Auftrag runde14-1.0.2-teil-c Paket PW, E28 (3); N237, N079): the write limit of card widths after a run – in memory
// only (no flag), from the device files of the run; the own device runs this code and counts as reading wide cards
describe('syncStore: write limit of card widths (r14-pw, E28)', () => {
  const otherDevice = (appVersion: string, daysAgo: number) =>
    encodeDeviceFile({ deviceId: 'dev-b', name: 'iPad', platform: 'ios', appVersion, schemaVersion: SYNC_SCHEMA_VERSION, lastSyncAt: new Date(Date.now() - daysAgo * 86_400_000).toISOString() });

  it('without a target at once (after the flags), with one only after a run that shows every active device from 1.0.2 on; a failed run and another target take it back', async () => {
    const flaky = plainFolder(new FlakyTransport());
    resetSync({ platform: memoryPlatform(flaky) });
    expect(selectCardsWide(sync()), 'before the flags are read: the limit of today').toBe(false);
    await sync().load();
    expect(sync().folderName).toBeUndefined();
    expect(selectCardsWide(sync()), 'no target: at once').toBe(true);
    await createItem('Laufen');
    await sync().pickFolder();
    expect(sync().folderName).toBe('sync-ordner');
    expect(selectCardsWide(sync()), 'only this device in the workspace').toBe(true);
    // another device active with 1.0.0 (iPad, 8085): the limit of today
    await flaky.writeFile(deviceFilePath('dev-b'), otherDevice('1.0.0', 1));
    pastThrottle();
    expect((await sync().syncNow()).kind).toBe('synced');
    expect(selectCardsWide(sync())).toBe(false);
    // updated to 1.0.2: wide; 1.0.10 against 1.0.2 numerically
    await flaky.writeFile(deviceFilePath('dev-b'), otherDevice('1.0.10', 1));
    pastThrottle();
    await sync().syncNow();
    expect(selectCardsWide(sync())).toBe(true);
    // a failed run: the limit of today until a run gets through again
    flaky.offline = true;
    expect((await sync().syncNow()).kind).toBe('failed');
    expect(selectCardsWide(sync())).toBe(false);
    flaky.offline = false;
    pastThrottle();
    await sync().syncNow();
    expect(selectCardsWide(sync())).toBe(true);
    // the old device has not synced for 91 days: it no longer holds the limit; within 90 days it does
    await flaky.writeFile(deviceFilePath('dev-b'), otherDevice('1.0.0', 91));
    pastThrottle();
    await sync().syncNow();
    expect(selectCardsWide(sync())).toBe(true);
    await flaky.writeFile(deviceFilePath('dev-b'), otherDevice('1.0.0', 89));
    pastThrottle();
    await sync().syncNow();
    expect(selectCardsWide(sync())).toBe(false);
    // nothing of it is stored as a flag
    for (const flag of Object.values(SYNC_FLAGS)) expect(String(await repo.readFlag(flag))).not.toMatch(/cardsWide|4000/);
    // another target never inherits the answer: the test way puts a new name, the run's answer is gone until its first run
    setSyncWidthForTests({ folderName: 'sync-ordner', devices: [], unreadable: [] }, Date.now());
    expect(selectCardsWide(sync())).toBe(true);
    useSyncStore.setState({ folderName: 'anderer-ordner' });
    expect(selectCardsWide(sync())).toBe(false);
    // forgotten: no target, at once
    useSyncStore.setState({ folderName: undefined });
    expect(selectCardsWide(sync())).toBe(true);
  });
});
