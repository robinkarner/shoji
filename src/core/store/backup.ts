// Backups of the whole data set (r12s/p13 requirement 0; runde12-los-c Paket 15-0 requirement 1): the content is the export
// bundle (today's JSON export format, version 1) plus what the export leaves out – the flags in the settings table (seed
// marker, sync device id and clock, sync outbox) and the undo log – so that restoring gives back the state before an upgrade,
// not only the planning data. Built from the RAW rows of the installed database (read without upgrading it), so it works for
// any older schema version. Pure TypeScript: the stores (web: IndexedDB BACKUP_DB_NAME, native: files) live in
// src/platform/backups/.

import { type ExportBundle, mergeSettings, SETTINGS_KEY } from './repository';

/**
 * Kind of a backup (ADR 0008): before a lift of the database, daily (r13-k3) and before an event (import, „Alles löschen“, test
 * data, restoring; r13-k3). Each kind rotates on its own (src/core/store/backups.ts BACKUPS_KEPT).
 */
export type BackupKind = 'vor-hebung' | 'taeglich' | 'ereignis';

/** The lists of the export bundle (everything but its header and the settings record). */
export type BundleListKey = Exclude<keyof ExportBundle, 'version' | 'exportedAt' | 'settings'>;

/**
 * Every table of the database but the settings table and the undo log: raw table name → its list in the export bundle. The
 * builder below takes the lists from here, so a table missing here would be missing from every backup without any error
 * (r12c/p15-0, N2). A new table of a later schema step (15b, 17a, 20a, Los D 21) therefore needs its entry here and its list in
 * the export bundle; the guard in tests/unit/upgradeGate.test.ts fails until every store of DB_SCHEMAS is kept, and the
 * cumulative test checks every row of every table through this map.
 */
export const BUNDLE_LIST_OF_TABLE = {
  columns: 'columns',
  time_ranges: 'timeRanges',
  items: 'items',
  documents: 'documents',
  item_documents: 'itemDocuments',
  canvases: 'canvases',
  canvas_cards: 'canvasCards',
  // r13-s6: the media records only – their bytes live in their own store and are never part of a backup (ADR 0016)
  assets: 'assets',
  // r13-u5w1: data stage v6 (ADR 0018) – labels, sections of a series, day entries, connections
  labels: 'labels',
  recurrences: 'recurrences',
  recurrence_days: 'recurrenceDays',
  canvas_edges: 'canvasEdges',
} as const satisfies Readonly<Record<string, BundleListKey>>;

/** The tables the bundle keeps apart from its lists: the settings table (settings record and flags) and the undo log. */
export const BUNDLE_SIDE_TABLES = ['settings', 'undo_log'] as const;

/**
 * Tables derived from others and rebuilt from them (r12c/p15b: the library index document_meta; r13-s6: the references to media
 * asset_refs – both rebuilt by the import that restores a backup) – deliberately not in a backup, an export or the sync. The guards count them as covered.
 */
export const BUNDLE_DERIVED_TABLES = ['document_meta', 'asset_refs'] as const;

type MappedListKey = (typeof BUNDLE_LIST_OF_TABLE)[keyof typeof BUNDLE_LIST_OF_TABLE];

/** The export bundle and the rest of the database (flags, undo log). `parseExportBundle` reads it like an export. */
export interface BackupBundle extends ExportBundle {
  /** Rows of the settings table other than the settings record, key → raw value. */
  flags: Record<string, string>;
  /** The undo log as stored (raw rows). */
  undoLog: unknown[];
  /** Dexie version the data was read from. */
  dbVersion: number;
}

/** One stored backup in one piece (the form of the backups before a lift): header for the list, the bundle as JSON text. */
export interface BackupRecord {
  id: string;
  kind: BackupKind;
  /** e.g. `vor-hebung-v1-v2`, `taeglich`, `vor-import`. */
  name: string;
  at: number;
  fromVersion: number;
  toVersion: number;
  /** Rows per table in the bundle (for the restore question and the check after writing). */
  counts: Record<string, number>;
  json: string;
}

/** What a part holds: one list of the bundle, the settings record, the flags or the undo log (r13-k3). */
export type BackupPartKey = BundleListKey | 'settings' | 'flags' | 'undoLog';

/** One part of a backup in parts (r13-k3): which list, how many rows, its length in characters and its SHA-256 (hex). */
export interface BackupPartInfo {
  key: BackupPartKey;
  rows: number;
  chars: number;
  hash: string;
}

/**
 * A backup without its content (what a list shows) – its head. r13-k3: a backup in parts carries its parts (in order, each with
 * its hash) and the mark (SHA-256 over the hashes of the data parts: unchanged data, unchanged mark); a backup in one piece (the
 * form before r13-k3, still written before a lift) carries neither.
 */
export interface BackupMeta extends Omit<BackupRecord, 'json'> {
  /** The parts in order; absent = the content is one JSON text (`BackupRecord.json`). */
  parts?: BackupPartInfo[];
  /** Change mark of a backup in parts (backups.ts backupMark). */
  mark?: string;
  /** Length of the content in characters of JSON text (≈ bytes; pictures are never part of a backup, ADR 0016). */
  size?: number;
  /** Local day of the backup (YYYY-MM-DD; a daily backup's day). */
  date?: string;
}

/** Name of the backup before upgrading from version `from` to `to`; versions shown as whole numbers (1.1 → v1). */
export function upgradeBackupName(from: number, to: number): string {
  return `vor-hebung-v${Math.floor(from)}-v${Math.floor(to)}`;
}

const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** The raw rows of the settings table: the stored settings record (raw) and every other row as a flag, key → text. */
export function splitSettingsRows(rows: unknown): { settingsValue: unknown; flags: Record<string, string> } {
  let settingsValue: unknown;
  const flags: Record<string, string> = {};
  for (const row of asArray(rows) as { key?: unknown; value?: unknown }[]) {
    if (!row || typeof row.key !== 'string') continue;
    if (row.key === SETTINGS_KEY) settingsValue = row.value;
    else flags[row.key] = typeof row.value === 'string' ? row.value : JSON.stringify(row.value);
  }
  return { settingsValue, flags };
}

/**
 * Bundle from the raw tables of a database (table name → rows, as Dexie's dynamic mode reads them). Missing tables are empty
 * lists (an older version may lack a later table). Nothing is checked or dropped: a backup keeps what is there, even a row
 * the current invariants would reject – restoring goes through the import check (parseExportBundle) anyway.
 */
export function backupBundleFromTables(tables: Readonly<Record<string, unknown>>, dbVersion: number, at: number): BackupBundle {
  const { settingsValue, flags } = splitSettingsRows(tables.settings);
  // the lists from the map (raw rows, unchecked); a required list of ExportBundle that the map lacks fails tsc on the return
  const lists = Object.fromEntries(Object.entries(BUNDLE_LIST_OF_TABLE).map(([table, key]) => [key, asArray(tables[table])])) as { [K in MappedListKey]: ExportBundle[K] };
  return {
    version: 1,
    exportedAt: at,
    ...lists,
    settings: mergeSettings(settingsValue),
    flags,
    undoLog: asArray(tables.undo_log),
    dbVersion,
  };
}

/** Rows per table of the raw tables (stored with a backup: what it holds, for the restore question). */
export function rawTableCounts(tables: Readonly<Record<string, unknown>>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [name, rows] of Object.entries(tables)) out[name] = asArray(rows).length;
  return out;
}

/** Ids of the backups of `kind` beyond the newest `keep` (to remove after writing a new one). */
export function backupsBeyond(list: readonly Pick<BackupMeta, 'id' | 'kind' | 'at'>[], kind: BackupKind, keep: number): string[] {
  return list
    .filter((b) => b.kind === kind)
    .sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
    .slice(Math.max(0, keep))
    .map((b) => b.id);
}
