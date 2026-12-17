// Web-Datenbank: Dexie (IndexedDB). Tabellenliste identisch mit schema.ts (Drizzle) — Test in tests/unit.
//
// Schema versions (r12s/p13, requirement 0): every Dexie version the app ever shipped stays in DB_SCHEMAS, oldest first – a
// shipped version is never rewritten (Dexie runs the steps from the installed version up). The cumulative upgrade test
// (tests/unit/upgradeGate.test.ts) walks the same list: each later schema step appends one entry here and one stage there.
// No upgrade without a backup, enforced by Dexie itself: every lifting step (each version after the first) refuses to run
// unless the instance was made with `allowUpgrade` – the versionchange transaction is aborted, the database stays as it was,
// and the open fails with `upgradeRefused` set. DbGate then takes the backup (src/core/store/upgradeGate.ts) and opens again,
// allowed. The normal start (same version) is the one open it always was; a fresh install creates the newest schema directly
// (Dexie runs no upgrade step then).

import { Dexie, type EntityTable, type Transaction } from 'dexie';

import { DEFAULT_DOCUMENT_KIND, metaOf } from '../domain/documents';
import type { Asset, AssetRef, Canvas, CanvasCard, CanvasEdge, Column, Document, DocumentMeta, Item, ItemDocument, Label, Recurrence, RecurrenceDay, TimeRange } from '../domain/types';
import { documentAssetRefs } from '../media/assets';
import { isNewerData } from './newerData';

export interface SettingsRow {
  key: string;
  value: string;
}

export interface UndoRow {
  seq?: number;
  id: string;
  at: number;
  label: string;
  patches: string;
  /**
   * r14-w1 (W1-4): the tab that wrote the row – a plain field, no index, no new version (Dexie stores what a row carries). Rows from
   * before W1 have none; the first tab that reads the log takes them (createRepository scanUndo).
   */
  tab?: string;
}

/** One Dexie schema version: the stores it declares (changed or new tables only, as Dexie's `version(n).stores`). */
export interface DbSchemaVersion {
  version: number;
  stores: Readonly<Record<string, string>>;
  /** What the step changes (for the reader of this list). */
  note: string;
  /** Data migration of this step (Dexie's `upgrade`), if it needs one; runs only after the gate's backup. */
  upgrade?: (tx: Transaction) => Promise<void> | void;
}

export const DB_NAME = 'boardy';

export const DB_SCHEMAS: readonly DbSchemaVersion[] = [
  {
    version: 1,
    stores: {
      items: 'id, week, columnId, date, [week+columnId]',
      columns: 'id, order',
      time_ranges: 'id, order',
      documents: 'id',
      item_documents: '[itemId+documentId], itemId, documentId',
      settings: 'key',
      undo_log: '++seq, at',
    },
    note: 'first version (prototype)',
  },
  {
    // r12s/p13: Column.slots (list of compartments) and Item.slotId are plain object fields – no store or index changes, but
    // a version of their own so that the upgrade (and the backup before it) marks the new data model
    version: 2,
    stores: {},
    note: 'compartments per column (Column.slots, Item.slotId)',
  },
  {
    // r12c/p15b: documents as objects of their own – Document.kind/colorKey and the derived library index document_meta (one
    // row per document, written in the same transaction as the document; never synced, never exported, not in a backup)
    version: 3,
    stores: { document_meta: 'id, kind, updatedAt' },
    note: 'document core: Document.kind and colorKey, derived table document_meta',
    upgrade: upgradeToDocumentCore,
  },
  {
    // r12c/p17a: pinboards and their cards – two new tables, no data migration (the default pinboard „Allgemein“ is created by
    // the store's start when none exists, the same record on every device)
    version: 4,
    stores: { canvases: 'id, order', canvas_cards: 'id, canvasId, refId, [canvasId+refId]' },
    note: 'pinboard: tables canvases and canvas_cards',
  },
  {
    // r13-s6 (ADR 0016): media records and the derived table of their references. The bytes are NOT in this database – they
    // live in the media database ASSET_DB_NAME (src/platform/assets/), which is never lifted, so neither this step nor its backup
    // ever touches them. The step fills asset_refs from the documents' links (the one time every text is read, like v3).
    version: 5,
    stores: { assets: 'id, kind, createdAt', asset_refs: '[ownerKind+ownerId+assetId], assetId, [ownerKind+ownerId]' },
    note: 'media: tables assets and asset_refs (derived)',
    upgrade: upgradeToMedia,
  },
  {
    // r13-u5w1 (U-E11, ADR 0018): data stage v6, the one stage of Los U for U5, W1 and the data part of Z0 – four new tables and an
    // index on the series of an item (`recurrenceId`, the week items of a series); the new fields of items (`kind`, `labelId`),
    // columns (`slotMode`) and cards (`shape`) are plain object fields. No data migration: an absent field reads as before (a
    // task, „Eigene“ compartments – slotModeOf reads days as 'weekdays' –, a rectangle).
    version: 6,
    stores: {
      items: 'id, week, columnId, date, [week+columnId], recurrenceId',
      labels: 'id, columnId, order',
      recurrences: 'id, seriesId, columnId',
      recurrence_days: 'id, seriesId',
      canvas_edges: 'id, canvasId',
    },
    note: 'data stage v6: tables labels, recurrences, recurrence_days, canvas_edges; index items.recurrenceId',
  },
];

/**
 * v2 → v3 (r12c/p15b requirement 1): every old document gets `kind: 'document'` (an index or a filter on the kind finds it), and
 * document_meta is filled from all documents – the one time the text of every document is read; later starts read only the
 * index. Runs only after the gate's backup (it reads and rewrites every document).
 */
async function upgradeToDocumentCore(tx: Transaction): Promise<void> {
  const rows: DocumentMeta[] = [];
  await tx
    .table<Document>('documents')
    .toCollection()
    .modify((doc) => {
      if (doc.kind === undefined) doc.kind = DEFAULT_DOCUMENT_KIND;
      rows.push(metaOf(doc));
    });
  await tx.table<DocumentMeta>('document_meta').bulkPut(rows);
}

/** v4 → v5 (r13-s6): the references of every document to media (a text written before could already hold such a link). */
async function upgradeToMedia(tx: Transaction): Promise<void> {
  const rows: AssetRef[] = [];
  await tx
    .table<Document>('documents')
    .toCollection()
    .each((doc) => {
      rows.push(...documentAssetRefs(doc));
    });
  if (rows.length) await tx.table<AssetRef>('asset_refs').bulkPut(rows);
}

/** The version this code opens (Dexie `verno`). */
export const DB_VERSION = DB_SCHEMAS[DB_SCHEMAS.length - 1].version;

export class AppDb extends Dexie {
  /** True once a lifting step was refused (the instance was made without `allowUpgrade`); the database is unchanged. */
  upgradeRefused = false;
  items!: EntityTable<Item, 'id'>;
  columns!: EntityTable<Column, 'id'>;
  time_ranges!: EntityTable<TimeRange, 'id'>;
  documents!: EntityTable<Document, 'id'>;
  document_meta!: EntityTable<DocumentMeta, 'id'>;
  item_documents!: Dexie.Table<ItemDocument, [string, string]>;
  canvases!: EntityTable<Canvas, 'id'>;
  canvas_cards!: EntityTable<CanvasCard, 'id'>;
  assets!: EntityTable<Asset, 'id'>;
  asset_refs!: Dexie.Table<AssetRef, [string, string, string]>;
  labels!: EntityTable<Label, 'id'>;
  recurrences!: EntityTable<Recurrence, 'id'>;
  recurrence_days!: EntityTable<RecurrenceDay, 'id'>;
  canvas_edges!: EntityTable<CanvasEdge, 'id'>;
  settings!: EntityTable<SettingsRow, 'key'>;
  undo_log!: EntityTable<UndoRow, 'seq'>;

  /**
   * `allowUpgrade` false (the default): opening a database of an older version fails without changing it (`upgradeRefused`).
   * Only the upgrade gate, after the backup, opens with true.
   */
  constructor(name = DB_NAME, schemas: readonly DbSchemaVersion[] = DB_SCHEMAS, options: { allowUpgrade?: boolean } = {}) {
    super(name);
    const allowUpgrade = options.allowUpgrade === true;
    schemas.forEach((s, i) => {
      const version = this.version(s.version).stores({ ...s.stores });
      if (i === 0) return; // the first version is only ever created, never lifted to
      version.upgrade((tx) => {
        if (!allowUpgrade) {
          this.upgradeRefused = true;
          throw new UpgradeRefusedError(s.version);
        }
        return s.upgrade?.(tx);
      });
    });
  }
}

/** A lifting step was refused: no backup was taken yet (the gate takes it and opens again). */
export class UpgradeRefusedError extends Error {
  constructor(readonly toVersion: number) {
    super(`Hebung auf Version ${toVersion} ohne Sicherung abgelehnt`);
    this.name = 'UpgradeRefusedError';
  }
}

let instance: AppDb | undefined;

export function getDb(name = DB_NAME): AppDb {
  if (!instance) instance = new AppDb(name);
  return instance;
}

/**
 * Opens the main database WITHOUT lifting it (the gate's normal path – the one open of every start): 'opened', or 'refused'
 * when its version is older (nothing changed; the instance is dropped, the next getDb() makes a new one).
 */
export async function openDbUnlifted(name = DB_NAME): Promise<'opened' | 'refused'> {
  const db = getDb(name);
  try {
    await db.open();
    return 'opened';
  } catch (e) {
    if (!db.upgradeRefused) throw e;
    db.close();
    if (instance === db) instance = undefined;
    return 'refused';
  }
}

/** Opens the main database and lifts it to the code's version – only after the gate's backup. Becomes the instance of getDb(). */
export async function openDbLifting(name = DB_NAME): Promise<void> {
  instance?.close();
  instance = new AppDb(name, DB_SCHEMAS, { allowUpgrade: true });
  await instance.open();
}

/** Nur für Tests: frische Instanz mit eigenem Namen. */
export function createDb(name: string): AppDb {
  return new AppDb(name);
}

/** Only for tests: a database that declares the schema list only up to `version` (an older app). */
export function createDbAtVersion(name: string, version: number): AppDb {
  return new AppDb(name, DB_SCHEMAS.filter((s) => s.version <= version));
}

/**
 * W3-3 (newerData.ts): the native version of the installed database, read before Dexie opens it and without changing anything –
 * undefined when there is none or IndexedDB fails. Opened without a version number, so no other tab gets a versionchange; when no
 * database exists, the creating step is aborted (nothing is created, Dexie creates it right after as always).
 */
export function readNativeVersion(name = DB_NAME): Promise<number | undefined> {
  const idb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  if (!idb) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    let req: IDBOpenDBRequest;
    try {
      req = idb.open(name);
    } catch {
      resolve(undefined);
      return;
    }
    req.onupgradeneeded = () => req.transaction?.abort();
    req.onsuccess = () => {
      const version = req.result.version;
      req.result.close();
      resolve(version);
    };
    req.onerror = (e) => {
      e.preventDefault();
      resolve(undefined);
    };
  });
}

/**
 * How long a tab whose database another tab lifts may still save (open drafts, queued writes, writes waiting for „Erneut
 * versuchen“) before it closes; the other tab waits meanwhile – IndexedDB holds the lift until this connection is closed, so the
 * bound protects nothing but the lifting tab from a hanging write. r14-wn3 (RV-W34-3): 20 s instead of 2 s – a long write chain
 * (a sync apply, an import, a write in its retry pause) lands; what still does not is named as „Nicht gespeichert“ (DbGate).
 */
export const VERSIONCHANGE_SAVE_MS = 20_000;

export interface VersionChangeWatch {
  /** Saves what the tab still holds into the not yet lifted database (bounded by VERSIONCHANGE_SAVE_MS). */
  beforeClose(): Promise<void>;
  /**
   * The database is closed for good (no automatic reopening): show the message. `timedOut`: the save did not end within the bound
   * (what was still queued fails now and waits as „Nicht gespeichert“).
   */
  onClosed(outcome: { timedOut: boolean }): void;
}

/**
 * W3-3: another tab lifts the database to a later data stage (or deletes it). Dexie's default closes and reopens at the next
 * access – the old code would then run on the lifted data (W0-2). Here the tab saves what it holds (bounded by `saveMs`, tests
 * pass a short one), closes for good and reports it. A versionchange within the same stage (a schema repair, newerData.ts) keeps
 * Dexie's default. Returns the unsubscribe.
 */
export function watchVersionChange(db: AppDb, codeVersion: number, watch: VersionChangeWatch, saveMs = VERSIONCHANGE_SAVE_MS): () => void {
  const handler = (ev: IDBVersionChangeEvent) => {
    const next = ev.newVersion;
    if (next !== null && next > 0 && !isNewerData(next, codeVersion)) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const saved = watch.beforeClose().then(
      () => false,
      () => false,
    );
    const bound = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(true), saveMs);
    });
    void Promise.race([saved, bound]).then((timedOut) => {
      clearTimeout(timer);
      db.close({ disableAutoOpen: true });
      watch.onClosed({ timedOut });
    });
    return false; // Dexie's default (close, reopen later) must not run
  };
  db.on('versionchange', handler);
  return () => db.on('versionchange').unsubscribe(handler);
}

/** Every table of the installed database as raw rows, read without upgrading it (Dexie dynamic mode), and its version. */
export async function readInstalledTables(name = DB_NAME): Promise<{ version: number; tables: Record<string, unknown[]> }> {
  const old = new Dexie(name);
  try {
    await old.open();
    const tables: Record<string, unknown[]> = {};
    await old.transaction('r', old.tables, async () => {
      for (const t of old.tables) tables[t.name] = await t.toArray();
    });
    return { version: old.verno, tables };
  } finally {
    old.close();
  }
}
