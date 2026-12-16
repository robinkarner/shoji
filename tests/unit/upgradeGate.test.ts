// Upgrade only after a backup (r12s/p13 requirement 0; runde12-los-c Paket 15-0 requirements 1–3, early check (0) and 15-0 (c)):
// - the database layer refuses every lifting step unless the gate allowed it (Dexie aborts the versionchange transaction: the
//   data stays at its version, untouched) – a fresh install and the normal start are not affected;
// - the cumulative upgrade test over the list of schema versions (each later schema step appends one stage here and one entry
//   to DB_SCHEMAS): before lifting, a backup with every row lies in the backup store; the lift keeps every row;
// - the failure path (no backup → no lift), the normal start (one opening, nothing else), at most three backups, the store and
//   the bundle. Real Dexie over fake-indexeddb; every test uses its own database names.
// r12c/p15-0 (N2, check after Los B): the cumulative test is generic over the tables – appending a stage is enough, also for a
// stage that brings a new table: guards make every declared store part of the backup bundle and give every new table rows in
// its stage, and the backup of a database at the code's version (the one the next lift takes) is checked row by row now.

import { describe, expect, it } from 'vitest';

import { metaOf as documentMetaOf } from '../../src/core/domain/documents';
import type { Document } from '../../src/core/domain/types';
import { canvasEdgeId } from '../../src/core/canvas/cardRules';
import { documentAssetRefs } from '../../src/core/media/assets';
import { backupBundleFromTables, backupsBeyond, BUNDLE_DERIVED_TABLES, BUNDLE_LIST_OF_TABLE, BUNDLE_SIDE_TABLES, rawTableCounts, type BackupRecord, upgradeBackupName } from '../../src/core/store/backup';
import { createRepository } from '../../src/core/store/createRepository';
import { AppDb, createDbAtVersion, DB_SCHEMAS, DB_VERSION, type DbSchemaVersion, getDb, openDbLifting, openDbUnlifted, readInstalledTables, UpgradeRefusedError } from '../../src/core/store/db';
import { mergeSettings, parseExportBundle } from '../../src/core/store/repository';
import { openThroughGate, UPGRADE_BACKUPS_KEPT, type UpgradeGatePorts } from '../../src/core/store/upgradeGate';
import { createBackupStore } from '../../src/platform/backups/backups.web';
import { byNewest, metaOf } from '../../src/platform/backups/types';

let n = 0;
const T0 = 1_760_000_000_000;

/**
 * One stage per schema version: the rows a database of that version holds (table → rows). The cumulative test writes the rows
 * of every stage up to the installed version into a database of that version, opens it through the gate and checks that the
 * backup and the lifted database hold every row. Later schema steps (15b, 17a, 20a, Los D 21) append a stage; a step with a new
 * table gives it rows in its stage and an entry in BUNDLE_LIST_OF_TABLE (src/core/store/backup.ts) – the guards below fail
 * until both are there.
 */
type Rows = Record<string, Record<string, unknown>[]>;

/** A note of v3 (r12c/p15b): kind and colour, own title empty – its display title comes from the text. */
const NOTE = { id: 'd2', title: '', markdown: '## Einkauf für Übung\n- [ ] Äpfel', kind: 'note', colorKey: 'green', createdAt: T0, updatedAt: T0 + 5 };

/** Two media of v5 (r13-s6): a photo with its preview and a PNG with transparency (no preview: no larger than one). */
const PHOTO = `sha256-${'a1'.repeat(32)}`;
const LOGO = `sha256-${'0f'.repeat(32)}`;
/** A document of v5 that shows the photo twice and the logo once (its references: one per medium). */
const WITH_IMAGES = { id: 'd5', title: '', markdown: `# Tafelbild\n![Tafel Mathe](assets/${PHOTO}.jpg)\n\n![](assets/${LOGO}.png)\n![noch einmal](assets/${PHOTO}.jpg)`, kind: 'document', createdAt: T0, updatedAt: T0 + 9 };

/** The row of document_meta for a document row (metaOf; the dedicated v2 → v3 case below checks its values by hand). */
function metaRow(doc: Record<string, unknown>): Record<string, unknown> {
  return documentMetaOf(doc as unknown as Document) as unknown as Record<string, unknown>;
}

const STAGES: { version: number; rows: Rows; lift?: (rows: Rows) => Rows }[] = [
  {
    version: 1,
    rows: {
      columns: [
        { id: 'c1', name: 'Arbeit', colorKey: 'blue', order: 0, createdAt: T0, updatedAt: T0 },
        { id: 'c2', name: 'Sport', colorKey: 'green', order: 1, createdAt: T0, updatedAt: T0 },
      ],
      time_ranges: [{ id: 'r1', name: 'Vormittag', from: '08:00', to: '12:00', order: 0 }],
      items: [
        { id: 'i1', title: 'Bericht', columnId: 'c1', week: '2026-W41', sortKey: 'a0', createdAt: T0, updatedAt: T0 },
        { id: 'i2', title: 'Laufen', columnId: 'c2', week: '2026-W41', date: '2026-10-06', start: '07:00', end: '08:00', sortKey: 'a0', createdAt: T0, updatedAt: T0 },
        { id: 'i3', title: 'Arzt', columnId: 'c2', week: '2026-W42', date: '2026-10-13', timeRangeId: 'r1', sortKey: 'a1', doneAt: T0, createdAt: T0, updatedAt: T0 },
      ],
      documents: [{ id: 'd1', title: 'Notiz', markdown: '# Bericht\n- [ ] Zahlen', createdAt: T0, updatedAt: T0 }],
      item_documents: [{ itemId: 'i1', documentId: 'd1', sort: 0 }],
      settings: [
        { key: 'settings', value: JSON.stringify({ theme: 'lite', hideDone: true }) },
        { key: 'seeded', value: String(T0) },
        { key: 'sync.deviceId', value: 'device-a' },
      ],
      undo_log: [{ seq: 1, id: 'u1', at: T0, label: 'Erledigt', patches: JSON.stringify({ patches: [{ itemId: 'i3', before: { doneAt: null }, after: { doneAt: T0 } }] }) }],
    },
  },
  {
    // v2 (r12s/p13): compartments of a column and the compartment of an item
    version: 2,
    rows: {
      columns: [{ id: 'c3', name: 'Woche', colorKey: 'violet', order: 2, createdAt: T0, updatedAt: T0, slots: [{ id: 's1', label: 'Mo', weekday: 1 }, { id: 's2', label: 'Notizen' }] }],
      items: [{ id: 'i4', title: 'Planen', columnId: 'c3', week: '2026-W41', slotId: 's2', sortKey: 'a0', createdAt: T0, updatedAt: T0 }],
    },
  },
  {
    // v3 (r12c/p15b): documents as objects of their own – a note with colour on two items (n:m), and the derived library index.
    // Lifting sets the kind of every older document and fills document_meta from all documents (lift).
    version: 3,
    rows: {
      documents: [NOTE],
      item_documents: [
        { itemId: 'i2', documentId: 'd2', sort: 0 },
        { itemId: 'i1', documentId: 'd2', sort: 1 },
      ],
      document_meta: [metaRow(NOTE)],
    },
    lift: (rows) => {
      const documents = (rows.documents ?? []).map((d) => ({ ...d, kind: d.kind ?? 'document' }));
      return { ...rows, documents, document_meta: documents.map(metaRow) };
    },
  },
  {
    // v4 (r12c/p17a): pinboards and their cards – the default pinboard and a second one, a note card (on the note d2), a document
    // card (d1, collapsed, fixed height) and an item card (i1). Lifting changes no older row (two new tables, no data migration).
    version: 4,
    rows: {
      canvases: [
        { id: 'canvas-allgemein', title: 'Allgemein', order: 0, createdAt: T0, updatedAt: T0 },
        { id: 'cv2', title: 'Projekt Übung', order: 1, columnId: 'c1', createdAt: T0, updatedAt: T0 + 3 },
      ],
      canvas_cards: [
        { id: 'canvas-allgemein~doc~d2', canvasId: 'canvas-allgemein', kind: 'note', refId: 'd2', x: 16, y: 32, width: 240, z: 'a0', collapsed: false, createdAt: T0, updatedAt: T0 },
        { id: 'canvas-allgemein~doc~d1', canvasId: 'canvas-allgemein', kind: 'document', refId: 'd1', x: 320, y: -64, width: 360, height: 200, z: 'a1', collapsed: true, createdAt: T0, updatedAt: T0 + 1 },
        { id: 'cv2~item~i1', canvasId: 'cv2', kind: 'item', refId: 'i1', x: 0, y: 0, width: 220, z: 'a0', collapsed: false, createdAt: T0, updatedAt: T0 },
      ],
    },
  },
  {
    // v5 (r13-s6): media records (never their bytes – those live in the database `boardy-assets`, which no lift touches) and
    // the derived references, here of a document that shows two media. Lifting fills asset_refs from every document's links.
    version: 5,
    rows: {
      assets: [
        {
          id: PHOTO,
          kind: 'image',
          mime: 'image/jpeg',
          bytes: 412_345,
          width: 2048,
          height: 1536,
          preview: { mime: 'image/jpeg', bytes: 38_000, width: 512, height: 384 },
          origin: { source: 'paste', name: 'Tafel Übung.heic', originalBytes: 3_100_000, originalMime: 'image/heic' },
          alt: 'Tafel',
          createdAt: T0 + 7,
          updatedAt: T0 + 7,
        },
        { id: LOGO, kind: 'image', mime: 'image/png', bytes: 9_000, width: 300, height: 120, origin: { source: 'picker' }, createdAt: T0 + 8, updatedAt: T0 + 8 },
      ],
      documents: [WITH_IMAGES],
      document_meta: [metaRow(WITH_IMAGES)],
      asset_refs: documentAssetRefs(WITH_IMAGES) as unknown as Record<string, unknown>[],
    },
    lift: (rows) => ({ ...rows, asset_refs: (rows.documents ?? []).flatMap((d) => documentAssetRefs(d as unknown as Document)) as unknown as Record<string, unknown>[] }),
  },
  {
    // v6 (r13-u5w1, data stage v6 – ADR 0018): a project column with stages, an appointment with a label, a routine (two
    // sections: „Ab hier“ and a pause), its week items and day entries, a connection between two cards and a note's shape.
    // Lifting changes no older row (four new tables and an index, the new fields are plain object fields).
    version: 6,
    rows: {
      columns: [{ id: 'c4', name: 'Projekt', colorKey: 'red', order: 3, createdAt: T0, updatedAt: T0, slotMode: 'stages', slots: [{ id: 'p1', label: 'Plan' }, { id: 'p2', label: 'Do' }, { id: 'p3', label: 'Done' }] }],
      labels: [{ id: 'l1', name: 'Wichtig', icon: 'star', columnId: 'c2', order: 0, createdAt: T0, updatedAt: T0 }],
      items: [
        { id: 'i5', title: 'Zahnarzt', columnId: 'c2', week: '2026-W43', date: '2026-10-21', start: '09:00', end: '10:00', kind: 'event', labelId: 'l1', sortKey: 'a2', createdAt: T0, updatedAt: T0 },
        { id: 'r1', title: 'Laufen', columnId: 'c2', week: '2026-W43', recurrenceId: 'r1', sortKey: 'a3', createdAt: T0, updatedAt: T0 },
        { id: 'r1~2026-W44', title: 'Laufen', columnId: 'c2', week: '2026-W44', recurrenceId: 'r1', doneAt: T0 + 5, sortKey: 'a0', createdAt: T0, updatedAt: T0 + 5 },
        { id: 'i6', title: 'Konzept', columnId: 'c4', week: '2026-W44', slotId: 'p2', sortKey: 'a0', createdAt: T0, updatedAt: T0 },
      ],
      recurrences: [
        { id: 'r1', seriesId: 'r1', title: 'Laufen', columnId: 'c2', counts: true, unit: 'week', every: 1, weekdays: [1, 3, 5], from: '2026-10-19', until: '2026-11-01', pause: { restCount: 20 }, start: '07:00', end: '07:45', goal: { target: 30, since: '2026-10-19', atGoal: 'continue' }, createdAt: T0, updatedAt: T0 },
        { id: 'r1~2026-11-09', seriesId: 'r1', title: 'Laufen', columnId: 'c2', counts: true, unit: 'week', every: 1, timesPerWeek: 3, from: '2026-11-09', count: 20, createdAt: T0 + 1, updatedAt: T0 + 1 },
      ],
      recurrence_days: [
        { id: 'r1~2026-10-19', seriesId: 'r1', key: '2026-10-19', doneAt: T0 + 2, updatedAt: T0 + 2 },
        { id: 'r1~2026-10-21', seriesId: 'r1', key: '2026-10-21', skipped: true, updatedAt: T0 + 3 },
        { id: 'r1~2026-10-23', seriesId: 'r1', key: '2026-10-23', movedDate: '2026-10-24', movedStart: '09:00', movedEnd: '09:45', updatedAt: T0 + 4 },
        { id: 'r1~2026-W45', seriesId: 'r1', key: '2026-W45', skipped: true, updatedAt: T0 + 6 },
      ],
      canvas_cards: [{ id: 'canvas-allgemein~doc~d5', canvasId: 'canvas-allgemein', kind: 'note', refId: 'd5', x: 640, y: 32, width: 240, z: 'a2', collapsed: false, shape: 'diamond', createdAt: T0, updatedAt: T0 }],
      canvas_edges: [
        { id: canvasEdgeId('canvas-allgemein', 'canvas-allgemein~doc~d2', 'canvas-allgemein~doc~d5'), canvasId: 'canvas-allgemein', fromCardId: 'canvas-allgemein~doc~d2', toCardId: 'canvas-allgemein~doc~d5', ends: 'end', label: 'dann', colorKey: 'green', createdAt: T0, updatedAt: T0 },
      ],
    },
  },
];

/** Version of database `name` as Dexie counts it (IndexedDB version / 10), without opening it; 0 = none. */
async function idbVersion(name: string): Promise<number> {
  const hit = (await indexedDB.databases()).find((d) => d.name === name);
  return hit ? (hit.version ?? 0) / 10 : 0;
}

/**
 * The rows a database of `version` holds: each stage first lifts the rows before it (its upgrade step), then adds its own.
 * (Named „up to“: every stage up to `version` contributes.)
 */
function rowsUpTo(version: number): Record<string, Record<string, unknown>[]> {
  let out: Record<string, Record<string, unknown>[]> = {};
  for (const s of STAGES) {
    if (s.version > version) continue;
    if (s.lift) out = s.lift(out);
    for (const [table, rows] of Object.entries(s.rows)) out[table] = [...(out[table] ?? []), ...rows];
  }
  return out;
}

/** What lifting a database of `from` to the code's version makes of its rows: the lift of every later stage, in order. */
function liftedFrom(from: number): Record<string, Record<string, unknown>[]> {
  let out = rowsUpTo(from);
  for (const s of STAGES) if (s.version > from && s.lift) out = s.lift(out);
  return out;
}

/** A database of `version` (an older app) with the rows of every stage up to it; closed afterwards. */
async function installAt(name: string, version: number): Promise<Record<string, Record<string, unknown>[]>> {
  const rows = rowsUpTo(version);
  const db = createDbAtVersion(name, version);
  await db.open();
  for (const [table, list] of Object.entries(rows)) await db.table(table).bulkPut(list);
  db.close();
  return rows;
}

const keyOf = (table: string) => (r: Record<string, unknown>) =>
  String(table === 'item_documents' ? `${r.itemId}|${r.documentId}` : table === 'asset_refs' ? `${r.ownerKind}|${r.ownerId}|${r.assetId}` : (r.id ?? r.key ?? r.seq));
const sorted = (table: string, rows: readonly Record<string, unknown>[]) => [...rows].sort((a, b) => (keyOf(table)(a) < keyOf(table)(b) ? -1 : 1));

/** The stores a database of `version` has: every table declared by that version or an earlier one (r12c/p15-0, N2). */
function storesUpTo(version: number): string[] {
  return [...new Set(DB_SCHEMAS.filter((s) => s.version <= version).flatMap((s) => Object.keys(s.stores)))].sort();
}

type Bundle = ReturnType<typeof backupBundleFromTables>;

/**
 * The bundle holds every row of every table of a database of `version` that held `rows` – no list more, none less (r12c/p15-0,
 * N2: generic over the tables, so a stage that brings a new table is checked without touching this test): the lists through
 * BUNDLE_LIST_OF_TABLE, the settings record and the flags from the settings table, the undo log as stored.
 */
function expectBundleHoldsEveryRow(bundle: Bundle, rows: Record<string, Record<string, unknown>[]>, version: number): void {
  const lists = bundle as unknown as Record<string, Record<string, unknown>[]>;
  for (const [table, key] of Object.entries(BUNDLE_LIST_OF_TABLE)) {
    expect(sorted(table, lists[key]), `${table} → ${key}`).toEqual(sorted(table, rows[table] ?? []));
  }
  const settingsRows = (rows.settings ?? []) as { key: string; value: string }[];
  expect(bundle.settings).toEqual(mergeSettings(settingsRows.find((r) => r.key === 'settings')?.value));
  expect(bundle.flags).toEqual(Object.fromEntries(settingsRows.filter((r) => r.key !== 'settings').map((r) => [r.key, r.value])));
  expect(bundle.undoLog).toEqual(rows.undo_log ?? []);
  expect(bundle.dbVersion).toBe(version);
  // every table of the version's rows is one the bundle keeps (the guard below makes that hold for every declared store)
  for (const table of Object.keys(rows)) expect([...Object.keys(BUNDLE_LIST_OF_TABLE), ...BUNDLE_SIDE_TABLES, ...BUNDLE_DERIVED_TABLES], table).toContain(table);
}

/** All tables of the database `name`, opened at the code's version (it must already be there: an older one is refused). */
async function tablesNow(name: string): Promise<Record<string, Record<string, unknown>[]>> {
  const db = new AppDb(name);
  await db.open();
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const t of db.tables) out[t.name] = (await t.toArray()) as Record<string, unknown>[];
  db.close();
  return out;
}

interface Spied {
  ports: UpgradeGatePorts;
  log: string[];
  store: ReturnType<typeof createBackupStore>;
}

/**
 * The gate's ports over real Dexie (database `name`, backups in their own database). Every call is logged in order, with the
 * database's version at that moment (so the log proves the backup is written while the data is still at the old version).
 */
function realPorts(name: string, override: Partial<UpgradeGatePorts> = {}): Spied {
  const store = createBackupStore(`${name}-backups`);
  let id = 0;
  const base: UpgradeGatePorts = {
    openUnlifted: async () => {
      const db = new AppDb(name);
      try {
        await db.open();
        return 'opened';
      } catch (e) {
        if (db.upgradeRefused) return 'refused';
        throw e;
      } finally {
        db.close();
      }
    },
    readInstalled: () => readInstalledTables(name),
    writeBackup: (r) => store.write(r),
    listBackups: () => store.list(),
    removeBackup: (i) => store.remove(i),
    openLifting: async () => {
      const db = new AppDb(name, DB_SCHEMAS, { allowUpgrade: true });
      await db.open();
      db.close();
    },
    now: () => T0 + 1000,
    newId: () => `id${id++}`,
  };
  const log: string[] = [];
  const ports = {} as UpgradeGatePorts;
  for (const key of Object.keys(base) as (keyof UpgradeGatePorts)[]) {
    const fn = (override[key] ?? base[key]) as (...a: unknown[]) => unknown;
    (ports as unknown as Record<string, unknown>)[key] = async (...a: unknown[]) => {
      if (key !== 'now' && key !== 'newId') log.push(`${key}@v${await idbVersion(name)}`);
      return fn(...a);
    };
    if (key === 'now' || key === 'newId') (ports as unknown as Record<string, unknown>)[key] = fn;
  }
  return { ports, log, store };
}

describe('the database layer refuses to lift without the gate', () => {
  it('an older database: the open fails with upgradeRefused, the data stays at its version, every row untouched', async () => {
    const name = `refuse-${n++}`;
    const rows = await installAt(name, 1);
    const db = new AppDb(name);
    await expect(db.open()).rejects.toBeDefined();
    expect(db.upgradeRefused).toBe(true);
    db.close();
    expect(await idbVersion(name)).toBe(1);
    const raw = await readInstalledTables(name);
    expect(raw.version).toBe(1);
    expect((raw.tables.items as unknown[]).length).toBe(rows.items.length);
    // allowed: lifts
    const lifted = new AppDb(name, DB_SCHEMAS, { allowUpgrade: true });
    await lifted.open();
    expect(lifted.verno).toBe(DB_VERSION);
    expect(lifted.upgradeRefused).toBe(false);
    lifted.close();
  });

  it('a fresh install and the same version open without any refusal (no lifting step runs)', async () => {
    const name = `fresh-${n++}`;
    const db = new AppDb(name);
    await db.open();
    expect(db.verno).toBe(DB_VERSION);
    db.close();
    const again = new AppDb(name);
    await again.open();
    expect(again.upgradeRefused).toBe(false);
    again.close();
  });

  it('a step’s data migration runs only when allowed, after the refusal check; skipped versions are refused at the first step', async () => {
    const ran: number[] = [];
    const schemas: DbSchemaVersion[] = [
      DB_SCHEMAS[0],
      { version: 2, stores: {}, note: 'test', upgrade: () => void ran.push(2) },
      { version: 3, stores: { extra: 'id' }, note: 'test', upgrade: () => void ran.push(3) },
    ];
    const name = `steps-${n++}`;
    await installAt(name, 1);
    const refused = new AppDb(name, schemas);
    await expect(refused.open()).rejects.toBeDefined();
    expect(refused.upgradeRefused).toBe(true);
    refused.close();
    expect(ran).toEqual([]);
    expect(await idbVersion(name)).toBe(1); // v1 → v3 („Version übersprungen“): nothing of v2 or v3 happened
    const allowed = new AppDb(name, schemas, { allowUpgrade: true });
    await allowed.open();
    expect(ran).toEqual([2, 3]);
    expect(allowed.verno).toBe(3);
    allowed.close();
    expect(new UpgradeRefusedError(3).message).toBe('Hebung auf Version 3 ohne Sicherung abgelehnt');
  });

  it('openDbUnlifted / openDbLifting (the app’s instance): refused leaves no instance behind; lifting becomes getDb()', async () => {
    const name = `app-${n++}`;
    await installAt(name, 1);
    expect(await openDbUnlifted(name)).toBe('refused');
    expect(await idbVersion(name)).toBe(1);
    await openDbLifting(name);
    expect(getDb().name).toBe(name);
    expect(getDb().verno).toBe(DB_VERSION);
    expect(await openDbUnlifted(name)).toBe('opened'); // the next start of the same version
    getDb().close();
    // another failure of the open is passed on (never taken for a refused upgrade)
    const factory = indexedDB as unknown as { open: (...a: unknown[]) => unknown };
    const open = factory.open;
    factory.open = () => {
      throw new Error('IndexedDB gesperrt');
    };
    try {
      await expect(openDbUnlifted(name)).rejects.toBeDefined();
    } finally {
      factory.open = open;
    }
  });
});

describe('upgrade gate: cumulative upgrade over the schema list (early check (0))', () => {
  it('the stages cover every schema version, in order (a new Dexie version needs a stage here)', () => {
    expect(STAGES.map((s) => s.version)).toEqual(DB_SCHEMAS.map((s) => s.version));
    expect(DB_VERSION).toBe(DB_SCHEMAS[DB_SCHEMAS.length - 1].version);
  });

  it('every store any schema version declares is kept by the backup bundle (a new table needs its entry in BUNDLE_LIST_OF_TABLE)', () => {
    const kept = [...Object.keys(BUNDLE_LIST_OF_TABLE), ...BUNDLE_SIDE_TABLES, ...BUNDLE_DERIVED_TABLES].sort();
    expect(kept).toEqual(storesUpTo(DB_VERSION));
    // and every list of the map is a list of the bundle (the builder fills exactly these)
    const bundle = backupBundleFromTables({}, 1, 0) as unknown as Record<string, unknown>;
    for (const key of Object.values(BUNDLE_LIST_OF_TABLE)) expect(bundle[key], key).toEqual([]);
  });

  it('each stage fills only tables its version has, and every table gets rows in the stage that introduces it', () => {
    for (const s of STAGES) {
      const has = storesUpTo(s.version);
      for (const table of Object.keys(s.rows)) expect(has, `v${s.version} fills ${table}`).toContain(table);
      const before = new Set(DB_SCHEMAS.filter((v) => v.version < s.version).flatMap((v) => Object.keys(v.stores)));
      for (const table of has.filter((t) => !before.has(t))) expect(s.rows[table]?.length ?? 0, `v${s.version} introduces ${table}`).toBeGreaterThan(0);
    }
  });

  it(`a database at the code’s version v${DB_VERSION} with the rows of every stage: its backup holds every row, and restoring it brings every table back`, async () => {
    // the backup the NEXT lift takes (from this version): checked now, so a new table's rows are covered from its own step on
    const name = `gate-now-${n++}`;
    const rows = rowsUpTo(DB_VERSION);
    const db = new AppDb(name);
    await db.open();
    for (const [table, list] of Object.entries(rows)) await db.table(table).bulkPut(list);
    db.close();
    const raw = await readInstalledTables(name);
    expect(raw.version).toBe(DB_VERSION);
    expect(rawTableCounts(raw.tables)).toEqual(Object.fromEntries(storesUpTo(DB_VERSION).map((t) => [t, rows[t]?.length ?? 0])));
    const bundle = backupBundleFromTables(raw.tables, raw.version, T0);
    expectBundleHoldsEveryRow(bundle, rows, DB_VERSION);
    // restore over the import path into an empty database: every table of the bundle's lists has its rows back
    const targetDb = new AppDb(`gate-now-target-${n++}`);
    await createRepository(targetDb).importJson(JSON.stringify(bundle));
    for (const table of Object.keys(BUNDLE_LIST_OF_TABLE)) {
      const back = (await targetDb.table(table).toArray()) as Record<string, unknown>[];
      expect(back.map(keyOf(table)).sort(), table).toEqual((rows[table] ?? []).map(keyOf(table)).sort());
    }
    // derived tables are rebuilt by the import (r12c/p15b: the library index of every restored document; r13-s6: the references)
    expect(sorted('document_meta', await targetDb.table('document_meta').toArray())).toEqual(sorted('document_meta', rows.document_meta));
    expect(sorted('asset_refs', await targetDb.table('asset_refs').toArray())).toEqual(sorted('asset_refs', rows.asset_refs));
    targetDb.close();
  });

  it('v2 → v3 by hand (r12c/p15b early check (a)): a database with the version-2 stores and data, closed, opened as AppDb – every row kept, kind set, document_meta filled', async () => {
    const name = `gate-v3-${n++}`;
    const old = createDbAtVersion(name, 2);
    await old.open();
    const docs = [
      { id: 'a', title: 'Eigener Titel', markdown: 'Text', createdAt: T0, updatedAt: T0 + 1 },
      { id: 'b', title: '', markdown: '\n\n# **Größe** prüfen\nmehr', createdAt: T0, updatedAt: T0 + 2 },
      { id: 'c', title: '', markdown: '', createdAt: T0, updatedAt: T0 + 3 },
    ];
    await old.table('documents').bulkPut(docs);
    await old.table('item_documents').bulkPut([{ itemId: 'i1', documentId: 'a', sort: 0 }]);
    await old.table('items').bulkPut([{ id: 'i1', title: 'A', columnId: 'c1', week: '2026-W41', sortKey: 'a0', createdAt: T0, updatedAt: T0 }]);
    old.close();
    const lifted = new AppDb(name, DB_SCHEMAS, { allowUpgrade: true });
    await lifted.open();
    expect(lifted.verno).toBe(DB_VERSION); // through the v3 step on to the code's version (r12c/p17a: v4 adds tables only)
    expect(await lifted.documents.orderBy('id').toArray()).toEqual(docs.map((d) => ({ ...d, kind: 'document' })));
    expect(await lifted.item_documents.toArray()).toEqual([{ itemId: 'i1', documentId: 'a', sort: 0 }]);
    expect(await lifted.items.count()).toBe(1);
    const meta = await lifted.document_meta.orderBy('id').toArray();
    expect(meta.map((m) => [m.id, m.title, m.ownTitle, m.kind, m.size, m.preview, m.updatedAt])).toEqual([
      ['a', 'Eigener Titel', 'Eigener Titel', 'document', 4, 'Text', T0 + 1],
      // 28 UTF-8 bytes: ö, ß, ü take two each; the preview as rows with marks (r12fs/fs10)
      ['b', 'Größe prüfen', '', 'document', 28, '# Größe prüfen\nmehr', T0 + 2],
      ['c', 'Ohne Titel', '', 'document', 0, '', T0 + 3],
    ]);
    // the index answers by kind without reading a document
    expect(await lifted.document_meta.where('kind').equals('document').count()).toBe(3);
    lifted.close();
  });

  it('v3 → v4 by hand (r12c/p17a early check (b)): a database with the version-3 stores and data, closed, opened as AppDb – every row kept, the pinboard tables there and empty, their indexes answer', async () => {
    const name = `gate-v4-${n++}`;
    const rows = await installAt(name, 3);
    const lifted = new AppDb(name, DB_SCHEMAS, { allowUpgrade: true });
    await lifted.open();
    expect(lifted.verno).toBe(DB_VERSION); // on to the code's version (r13-s6: v5 adds tables and fills the references)
    for (const [table, list] of Object.entries(rows)) expect(sorted(table, await lifted.table(table).toArray()), table).toEqual(sorted(table, list));
    expect(await lifted.canvases.count()).toBe(0);
    expect(await lifted.canvas_cards.count()).toBe(0);
    // the new stores take cards and answer by pinboard, by target and by the pair (the indexes of requirement 1)
    const card = { id: 'canvas-allgemein~doc~d1', canvasId: 'canvas-allgemein', kind: 'document' as const, refId: 'd1', x: 0, y: 0, width: 360, z: 'a0', collapsed: false, createdAt: T0, updatedAt: T0 };
    await lifted.canvas_cards.put(card);
    expect(await lifted.canvas_cards.where('canvasId').equals('canvas-allgemein').count()).toBe(1);
    expect(await lifted.canvas_cards.where('refId').equals('d1').count()).toBe(1);
    expect(await lifted.canvas_cards.where('[canvasId+refId]').equals(['canvas-allgemein', 'd1']).count()).toBe(1);
    lifted.close();
  });

  it('v4 → v5 by hand (r13-s6 early check (a)): a database with the version-4 stores and data, closed, opened as AppDb – every row kept, the media tables there, the references of a text written before filled, their indexes answer', async () => {
    const name = `gate-v5-${n++}`;
    const rows = await installAt(name, 4);
    // a document of v4 whose text already holds a link in the media form (typed or imported before media existed)
    const typed = { id: 'd-typed', title: 'Getippt', markdown: `![Foto](assets/${PHOTO}.jpg) und Code \`![nein](assets/${LOGO}.png)\``, kind: 'document', createdAt: T0, updatedAt: T0 };
    const old = createDbAtVersion(name, 4);
    await old.open();
    await old.table('documents').put(typed);
    old.close();
    // the code of v5 (the schema list up to it): this case is the step v4 → v5 alone; the next one is v5 → v6
    const lifted = new AppDb(name, DB_SCHEMAS.filter((s) => s.version <= 5), { allowUpgrade: true });
    await lifted.open();
    expect(lifted.verno).toBe(5);
    for (const [table, list] of Object.entries(rows)) {
      const expected = table === 'documents' ? [...list, typed] : list;
      expect(sorted(table, await lifted.table(table).toArray()), table).toEqual(sorted(table, expected));
    }
    expect(await lifted.assets.count()).toBe(0);
    // the link inside inline code is text, not a reference
    expect(await lifted.asset_refs.toArray()).toEqual([{ ownerKind: 'document', ownerId: 'd-typed', assetId: PHOTO }]);
    expect(await lifted.asset_refs.where('assetId').equals(PHOTO).count()).toBe(1);
    expect(await lifted.asset_refs.where('[ownerKind+ownerId]').equals(['document', 'd-typed']).count()).toBe(1);
    lifted.close();
  });

  it('v5 → v6 by hand (r13-u5w1, data stage v6): a database with the version-5 stores and data, opened as AppDb – every row kept, the four new tables there and empty, their indexes and the series index of the items answer', async () => {
    const name = `gate-v6-${n++}`;
    const rows = await installAt(name, 5);
    const lifted = new AppDb(name, DB_SCHEMAS, { allowUpgrade: true });
    await lifted.open();
    expect(lifted.verno).toBe(6);
    for (const [table, list] of Object.entries(rows)) expect(sorted(table, await lifted.table(table).toArray()), table).toEqual(sorted(table, list));
    for (const table of ['labels', 'recurrences', 'recurrence_days', 'canvas_edges']) expect(await lifted.table(table).count(), table).toBe(0);
    const v6 = STAGES.find((s) => s.version === 6)!.rows;
    for (const [table, list] of Object.entries(v6)) await lifted.table(table).bulkPut(list);
    expect(await lifted.labels.where('columnId').equals('c2').count()).toBe(1);
    expect(await lifted.recurrences.where('seriesId').equals('r1').count()).toBe(2);
    expect(await lifted.recurrences.where('columnId').equals('c2').count()).toBe(2);
    expect(await lifted.recurrence_days.where('seriesId').equals('r1').count()).toBe(4);
    expect(await lifted.canvas_edges.where('canvasId').equals('canvas-allgemein').count()).toBe(1);
    expect((await lifted.items.where('recurrenceId').equals('r1').toArray()).map((i) => i.id).sort()).toEqual(['r1', 'r1~2026-W44']);
    // the stored values come back as written (appointment, label, the stage, the shape)
    expect(await lifted.items.get('i5')).toMatchObject({ kind: 'event', labelId: 'l1' });
    expect(await lifted.columns.get('c4')).toMatchObject({ slotMode: 'stages' });
    expect((await lifted.canvas_cards.get('canvas-allgemein~doc~d5'))?.shape).toBe('diamond');
    lifted.close();
  });

  it(`r13-s6 (c): the backup of a database with media holds their records, never bytes – no binary value, no data: address, no long string`, async () => {
    const name = `gate-bytes-${n++}`;
    const rows = rowsUpTo(DB_VERSION);
    const db = new AppDb(name);
    await db.open();
    for (const [table, list] of Object.entries(rows)) await db.table(table).bulkPut(list);
    db.close();
    const raw = await readInstalledTables(name);
    const json = JSON.stringify(backupBundleFromTables(raw.tables, raw.version, T0));
    const bundle = JSON.parse(json) as { assets: { id: string }[] };
    expect(bundle.assets.map((a) => a.id).sort()).toEqual([LOGO, PHOTO].sort());
    const walk = (v: unknown, path: string): void => {
      expect(ArrayBuffer.isView(v) || v instanceof ArrayBuffer, path).toBe(false);
      if (typeof v === 'string') {
        expect(v.length, path).toBeLessThan(4000);
        expect(v.startsWith('data:'), path).toBe(false);
      } else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
    };
    walk(backupBundleFromTables(raw.tables, raw.version, T0), 'bundle');
    // the whole backup stays small: media add a few hundred bytes per record, whatever the images weigh
    expect(json.length).toBeLessThan(20_000);
  });

  // from every older version up to the current one (v1 → v4 „Version übersprungen“, v2 → v4 and v3 → v4 since r12c/p17a)
  for (const from of DB_SCHEMAS.map((s) => s.version).filter((v) => v < DB_VERSION)) {
    it(`v${from} → v${DB_VERSION}${DB_VERSION - from > 1 ? ' (Version übersprungen)' : ''}: refused, backup with every row while still at v${from}, then lifted with every row`, async () => {
      const name = `gate-cum-${from}-${n++}`;
      const rows = await installAt(name, from);
      const s = realPorts(name);
      const outcome = await openThroughGate(s.ports, DB_VERSION);
      expect(outcome).toEqual({ kind: 'opened', upgraded: { from, to: DB_VERSION, backupId: expect.stringContaining(upgradeBackupName(from, DB_VERSION)), at: T0 + 1000 } });
      // order: refused at the old version, read and written at the old version, only then lifted
      expect(s.log).toEqual([`openUnlifted@v${from}`, `readInstalled@v${from}`, `writeBackup@v${from}`, `listBackups@v${from}`, `openLifting@v${from}`]);
      const list = await s.store.list();
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ kind: 'vor-hebung', name: `vor-hebung-v${from}-v${DB_VERSION}`, fromVersion: from, toVersion: DB_VERSION });
      // counts of every table the installed version has (not only the first version's: r12c/p15-0, N2)
      expect(list[0].counts).toEqual(Object.fromEntries(storesUpTo(from).map((t) => [t, rows[t]?.length ?? 0])));
      const record = (await s.store.read(list[0].id))!;
      const bundle = JSON.parse(record.json) as Bundle;
      expectBundleHoldsEveryRow(bundle, rows, from);
      // the lifted database: new version, every row unchanged
      expect(await idbVersion(name)).toBe(DB_VERSION);
      const now = await tablesNow(name);
      // every row kept – as the lifting steps make it (r12c/p15b: kind set, the library index filled)
      const lifted = liftedFrom(from);
      for (const [table, list2] of Object.entries(lifted)) expect(sorted(table, now[table]), table).toEqual(sorted(table, list2));
      expect(Object.keys(now).sort()).toEqual(storesUpTo(DB_VERSION));
    });
  }

  it('the backup is importable: restoring it into an empty database gives back the planning data (import path)', async () => {
    const name = `gate-restore-${n++}`;
    const rows = await installAt(name, 1);
    const s = realPorts(name);
    await openThroughGate(s.ports, DB_VERSION);
    const [meta] = await s.store.list();
    const json = (await s.store.read(meta.id))!.json;
    const bundle = parseExportBundle(json); // the import check accepts it
    expect(bundle.items).toHaveLength(rows.items.length);
    const target = createRepository(new AppDb(`gate-restore-target-${n++}`));
    await target.importJson(json);
    expect((await target.allItems()).map((i) => i.id).sort()).toEqual(rows.items.map((i) => String(i.id)).sort());
    expect((await target.loadMeta()).settings.theme).toBe('lite');
  });
});

describe('upgrade gate: failure path – no backup, no lift (early check (0))', () => {
  it('writing the backup fails → not lifted: the data stays at the old version with every row; the bundle is offered', async () => {
    const name = `gate-fail-write-${n++}`;
    const rows = await installAt(name, 1);
    const s = realPorts(name, { writeBackup: () => Promise.reject(new Error('QuotaExceededError')) });
    const outcome = await openThroughGate(s.ports, DB_VERSION);
    expect(outcome.kind).toBe('backupFailed');
    if (outcome.kind !== 'backupFailed') return;
    expect(outcome).toMatchObject({ from: 1, to: DB_VERSION, message: 'QuotaExceededError' });
    expect(s.log.some((l) => l.startsWith('openLifting'))).toBe(false);
    expect(await idbVersion(name)).toBe(1);
    expect(JSON.parse(outcome.bundle!).items).toHaveLength(rows.items.length);
    const raw = await readInstalledTables(name);
    expect(raw.version).toBe(1);
    expect(sorted('items', raw.tables.items as Record<string, unknown>[])).toEqual(sorted('items', rows.items));
  });

  it('reading the old data fails → not lifted, no version known, no bundle to offer', async () => {
    const name = `gate-fail-read-${n++}`;
    await installAt(name, 1);
    const s = realPorts(name, { readInstalled: () => Promise.reject(new Error('read failed')) });
    const outcome = await openThroughGate(s.ports, DB_VERSION);
    expect(outcome).toEqual({ kind: 'backupFailed', from: undefined, to: DB_VERSION, message: 'read failed', bundle: undefined });
    expect(s.log).toEqual(['openUnlifted@v1', 'readInstalled@v1']);
    expect(await idbVersion(name)).toBe(1);
  });

  it('a non-Error rejection still yields a message', async () => {
    const name = `gate-fail-str-${n++}`;
    await installAt(name, 1);
    const s = realPorts(name, { writeBackup: () => Promise.reject('disk full') });
    expect(await openThroughGate(s.ports, DB_VERSION)).toMatchObject({ kind: 'backupFailed', message: 'disk full' });
  });

  it('removing old backups fails → the start goes on (best effort)', async () => {
    const name = `gate-prune-fail-${n++}`;
    await installAt(name, 1);
    const s = realPorts(name, { listBackups: () => Promise.reject(new Error('list failed')) });
    expect((await openThroughGate(s.ports, DB_VERSION)).kind).toBe('opened');
    expect(await idbVersion(name)).toBe(DB_VERSION);
  });

  it('an open that fails for another reason is passed on, never taken for an upgrade', async () => {
    const s = realPorts(`gate-broken-${n++}`, { openUnlifted: () => Promise.reject(new Error('IndexedDB gesperrt')) });
    await expect(openThroughGate(s.ports, DB_VERSION)).rejects.toThrow('IndexedDB gesperrt');
    expect(s.log).toEqual([`openUnlifted@v0`]);
  });
});

describe('upgrade gate: the normal start is the one opening it always was (15-0 (c))', () => {
  it('same version: one opening, no read, no backup, no second opening', async () => {
    const name = `gate-same-${n++}`;
    const db = new AppDb(name);
    await db.open();
    db.close();
    const s = realPorts(name);
    expect(await openThroughGate(s.ports, DB_VERSION)).toEqual({ kind: 'opened' });
    expect(s.log).toEqual([`openUnlifted@v${DB_VERSION}`]);
  });

  it('fresh install (no database): one opening, no backup', async () => {
    const s = realPorts(`gate-fresh-${n++}`);
    expect(await openThroughGate(s.ports, DB_VERSION)).toEqual({ kind: 'opened' });
    expect(s.log).toEqual(['openUnlifted@v0']);
  });
});

describe('upgrade gate: at most three backups of the kind „vor-hebung“', () => {
  it('after writing, the oldest beyond three are removed', async () => {
    const name = `gate-keep-${n++}`;
    await installAt(name, 1);
    const s = realPorts(name);
    for (let i = 0; i < 4; i++) {
      await s.store.write({ id: `old-${i}`, kind: 'vor-hebung', name: 'vor-hebung-v1-v2', at: T0 + i, fromVersion: 1, toVersion: 2, counts: {}, json: '{}' });
    }
    await openThroughGate(s.ports, DB_VERSION);
    const ids = (await s.store.list()).map((b) => b.id);
    expect(ids).toHaveLength(UPGRADE_BACKUPS_KEPT);
    expect(ids[0]).toContain(`${upgradeBackupName(1, DB_VERSION)}-`); // the new one (v1 → the code's version)
    expect(ids.slice(1)).toEqual(['old-3', 'old-2']);
  });

  it('backupsBeyond: newest first, ties by id, only the given kind', () => {
    const list = [
      { id: 'a', kind: 'vor-hebung' as const, at: 1 },
      { id: 'b', kind: 'vor-hebung' as const, at: 3 },
      { id: 'c', kind: 'vor-hebung' as const, at: 3 },
      { id: 'd', kind: 'vor-hebung' as const, at: 2 },
    ];
    expect(backupsBeyond(list, 'vor-hebung', 2)).toEqual(['d', 'a']);
    expect(backupsBeyond(list, 'vor-hebung', 0)).toEqual(['c', 'b', 'd', 'a']);
    expect(backupsBeyond(list, 'vor-hebung', 9)).toEqual([]);
    expect(backupsBeyond(list, 'vor-hebung', -1)).toEqual(['c', 'b', 'd', 'a']);
    expect(backupsBeyond([list[2], list[1]], 'vor-hebung', 1)).toEqual(['b']); // a tie in either order
  });
});

describe('backup bundle and store', () => {
  it('bundle from raw tables: missing tables are empty lists, flags apart from the settings record, odd rows kept', () => {
    const b = backupBundleFromTables({ items: [{ id: 'x' }], settings: [{ key: 'settings', value: '{"hud":true}' }, { key: 'n', value: 5 }, { nokey: 1 }, null] }, 1, 42);
    expect(b).toMatchObject({ version: 1, exportedAt: 42, dbVersion: 1, columns: [], timeRanges: [], documents: [], itemDocuments: [], undoLog: [], items: [{ id: 'x' }] });
    expect(b.flags).toEqual({ n: '5' });
    expect(b.settings.hud).toBe(true);
    expect(backupBundleFromTables({ items: 'nope' }, 1, 0).items).toEqual([]);
    expect(rawTableCounts({ a: [1, 2], b: 'x' })).toEqual({ a: 2, b: 0 });
  });

  it('upgradeBackupName shows whole versions', () => {
    expect(upgradeBackupName(1, 2)).toBe('vor-hebung-v1-v2');
    expect(upgradeBackupName(1.1, 3)).toBe('vor-hebung-v1-v3');
  });

  it('web store: write, list (without content, newest first), read, remove (unknown id is no error)', async () => {
    const store = createBackupStore(`store-${n++}`);
    const rec = (id: string, at: number): BackupRecord => ({ id, kind: 'vor-hebung', name: 'vor-hebung-v1-v2', at, fromVersion: 1, toVersion: 2, counts: { items: 1 }, json: `{"id":"${id}"}` });
    await store.write(rec('a', 1));
    await store.write(rec('b', 2));
    const list = await store.list();
    expect(list.map((b) => b.id)).toEqual(['b', 'a']);
    expect('json' in list[0]).toBe(false);
    expect((await store.read('a'))?.json).toBe('{"id":"a"}');
    expect(await store.read('zz')).toBeUndefined();
    await store.remove('a');
    await store.remove('zz');
    expect((await store.list()).map((b) => b.id)).toEqual(['b']);
    expect(metaOf(rec('q', 0))).not.toHaveProperty('json');
    expect([rec('x', 1), rec('y', 1)].map(metaOf).sort(byNewest).map((b) => b.id)).toEqual(['y', 'x']);
  });

  it('readInstalledTables reads an old database without lifting it and leaves no connection behind', async () => {
    const name = `read-old-${n++}`;
    await installAt(name, 1);
    const raw = await readInstalledTables(name);
    expect(raw.version).toBe(1);
    expect((raw.tables.items as unknown[]).length).toBe(3);
    expect(await idbVersion(name)).toBe(1);
    const db = new AppDb(name, DB_SCHEMAS, { allowUpgrade: true });
    await db.open(); // would block if the reader had kept its connection
    expect(db.verno).toBe(DB_VERSION);
    db.close();
  });
});
