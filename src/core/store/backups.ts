// Backups in parts (r13-k3, Auftrag runde13-kleinpaket Paket K3 on runde12-los-e Paket 23b; ADR 0008): the daily backup and
// the backups before an event are written in parts – one part per list of the bundle, at most PART_ROWS_MAX rows each (fewer
// for lists with large rows) – so that no step of the work stringifies or hashes the whole data set in one task. A backup's
// head lists its parts with their SHA-256 (src/core/sync/sha256.ts) and a mark over the hashes of the data parts: unchanged
// data give the same mark, so „changed since the last backup“ is a comparison of two stored marks (not datasetMark, which lives
// in memory only and leaves out the documents). The export format (the JSON of backupBundleFromTables) comes into being only
// when the parts are put together again – for „Als Datei speichern“ and for restoring over the import path.
//
// Also here: the rotation (seven daily, the last three event backups, the last three before a lift – each kind on its own, the
// rotation runs only after a backup is written completely and never removes a backup being restored: backupRun.ts), the file name `<APP_FILE>-<datum>-<grund>.json` and the
// decision whether the daily backup is due. Pure TypeScript, deterministic; the stores live in src/platform/backups/.

import { APP_FILE } from '../domain/appName';
import { todayLocal } from '../domain/isoWeek';
import type { IsoDate } from '../domain/types';
import { sha256Hex } from '../sync/sha256';
import {
  type BackupBundle,
  type BackupKind,
  type BackupMeta,
  type BackupPartInfo,
  type BackupPartKey,
  backupsBeyond,
  BUNDLE_LIST_OF_TABLE,
  type BundleListKey,
  splitSettingsRows,
} from './backup';
import { mergeSettings } from './repository';
import { UPGRADE_BACKUPS_KEPT } from './upgradeGate';

/** How many backups of each kind stay (23b requirement 1: seven daily, the last three event backups, the last three before a lift). */
export const BACKUPS_KEPT: Readonly<Record<BackupKind, number>> = { taeglich: 7, ereignis: 3, 'vor-hebung': UPGRADE_BACKUPS_KEPT };

/** Name of the daily backup (its day stands in `date`). */
export const DAILY_BACKUP_NAME = 'taeglich';

/**
 * The events before which a backup is taken (23b requirement 3; restoring: K3 requirement 4) – the name of such a backup; `von-hand`
 * is „Jetzt sichern“ in the settings (23b requirement 4). r13-sr1 requirement 6: before the first-sync choice „Stand aus dem Ordner
 * übernehmen“ (`vor-uebernehmen`) and „Zusammenführen“ (`vor-zusammenfuehren`). All of them rotate as event backups (the last
 * three); an older app shows a name it does not know as „Vor einem Ereignis“ (backupText.ts).
 */
export type BackupEvent = 'vor-import' | 'vor-loeschen' | 'vor-testdaten' | 'vor-wiederherstellen' | 'von-hand' | 'vor-uebernehmen' | 'vor-zusammenfuehren';

/**
 * Parts without a head are removed only when their run began at least this long ago (R13-K3-B3): a run in another tab may be
 * paused for input with its parts written and its head still to come. A run whose parts went missing anyway finds that out before
 * its head (backupRun.ts) and writes no head – so an incomplete backup never reaches the list.
 */
export const ORPHAN_MIN_AGE_MS = 60 * 60 * 1000;

/** Start time (wall clock, ms) of the run that made backup `id` (`<name>-<at>-<uuid>`, backupRun.ts); undefined = not of that form. */
export function backupIdTime(id: string): number | undefined {
  const m = /-(\d{10,})-/.exec(id);
  return m ? Number(m[1]) : undefined;
}

/** Parts of `id` (no head) may go: a run of that form begun ORPHAN_MIN_AGE_MS before `now` or earlier (an unknown form: yes). */
export function orphanMayGo(id: string, now: number): boolean {
  const at = backupIdTime(id);
  return at === undefined || now - at >= ORPHAN_MIN_AGE_MS;
}

/** At most this many rows in one part (23b requirement 3: „je Tabelle bzw. je 200 Dokumente ein eigener Task“). */
export const PART_ROWS_MAX = 200;

/**
 * Fewer rows per part where single rows can be large: a document holds up to 200 kB of text (DOCUMENT_MAX_BYTES), an undo entry
 * may carry whole documents, a flag the sync base (a snapshot of the data set). The web reads its pages with the same sizes.
 */
export const PART_ROWS_OF: Readonly<Partial<Record<BackupPartKey, number>>> = { documents: 20, undoLog: 10, flags: 10 };

/** The hash of a part goes in slices of this many characters (≈ 1 ms each on a desktop, measured: 64 K in 1.1 ms in Node 24). */
export const SEGMENT_CHARS = 64 * 1024;

/** Parts that hold the data set (lists and settings) – the mark covers these; flags and the undo log change without the data. */
const DATA_PART_KEYS: ReadonlySet<BackupPartKey> = new Set<BackupPartKey>([...Object.values(BUNDLE_LIST_OF_TABLE), 'settings']);

const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Rows per part of `key`. */
export function partRowsOf(key: BackupPartKey): number {
  return PART_ROWS_OF[key] ?? PART_ROWS_MAX;
}

/** The part a raw table's rows go into: its list, `undoLog` for the undo log, else `flags` (the settings table). */
export function partKeyOfTable(table: string): BackupPartKey {
  if (table in BUNDLE_LIST_OF_TABLE) return BUNDLE_LIST_OF_TABLE[table as keyof typeof BUNDLE_LIST_OF_TABLE];
  return table === 'undo_log' ? 'undoLog' : 'flags';
}

/** Rows per page when the tables are read (web and native): the part size of the table. */
export function pageRowsOfTable(table: string): number {
  return partRowsOf(partKeyOfTable(table));
}

/** One planned part: its key and its rows (not yet as text). */
export interface PlannedPart {
  key: BackupPartKey;
  rows: readonly unknown[];
}

/**
 * The parts of a backup from the raw tables (table name → rows, as backupBundleFromTables reads them): the lists in the order of
 * BUNDLE_LIST_OF_TABLE, each in parts of partRowsOf rows (an empty list has none); then one part with the settings record (merged
 * like the bundle), the flags as [key, value] pairs and the undo log as stored. Put together again (assembleBackup) they give
 * exactly backupBundleFromTables.
 */
export function planBackupParts(tables: Readonly<Record<string, unknown>>): PlannedPart[] {
  const out: PlannedPart[] = [];
  const push = (key: BackupPartKey, rows: readonly unknown[]) => {
    const n = partRowsOf(key);
    for (let i = 0; i < rows.length; i += n) out.push({ key, rows: rows.slice(i, i + n) });
  };
  for (const [table, key] of Object.entries(BUNDLE_LIST_OF_TABLE)) push(key, asArray(tables[table]));
  const { settingsValue, flags } = splitSettingsRows(tables.settings);
  out.push({ key: 'settings', rows: [mergeSettings(settingsValue)] });
  push('flags', Object.entries(flags));
  push('undoLog', asArray(tables.undo_log));
  return out;
}

/** The text of a part (its rows as a JSON array). */
export function partText(rows: readonly unknown[]): string {
  return JSON.stringify(rows);
}

/** `text` in slices of at most `size` characters; a slice never ends between the two halves of a surrogate pair. */
export function textSegments(text: string, size: number = SEGMENT_CHARS): string[] {
  if (text.length <= size) return [text];
  const out: string[] = [];
  let at = 0;
  while (at < text.length) {
    let end = Math.min(text.length, at + size);
    const last = text.charCodeAt(end - 1);
    if (end < text.length && last >= 0xd800 && last <= 0xdbff) end -= 1;
    out.push(text.slice(at, end));
    at = end;
  }
  return out;
}

/** The hash of a part from the hashes of its slices (one slice: its own hash; more: SHA-256 over the joined slice hashes). */
export function partHashOf(segmentHashes: readonly string[]): string {
  return segmentHashes.length === 1 ? segmentHashes[0] : sha256Hex(segmentHashes.join(''));
}

/** The hash of a part's text in one go (the check when putting a backup together). */
export function partHash(text: string): string {
  return partHashOf(textSegments(text).map(sha256Hex));
}

/** The mark of a backup: SHA-256 over key and hash of every data part, in order (flags and the undo log left out). */
export function backupMark(parts: readonly Pick<BackupPartInfo, 'key' | 'hash'>[]): string {
  return sha256Hex(
    parts
      .filter((p) => DATA_PART_KEYS.has(p.key))
      .map((p) => `${p.key}:${p.hash}`)
      .join('\n'),
  );
}

/** Thrown when the parts of a backup are missing, changed or unreadable (German message for the toast). */
export class BackupBrokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupBrokenError';
  }
}

/**
 * The bundle of a backup in parts from its head and the texts of its parts (in order): every part is checked against the hash in
 * the head and must hold the rows the head names – a missing, changed or broken part throws (nothing is put together from a
 * half backup). The result is the bundle backupBundleFromTables gives for the same tables (`exportedAt` = the backup's time).
 */
export function assembleBackup(head: BackupMeta, texts: readonly string[]): BackupBundle {
  const parts = head.parts;
  if (!parts) throw new BackupBrokenError('Diese Sicherung besteht nicht aus Teilen');
  if (texts.length !== parts.length) throw new BackupBrokenError(`Sicherung unvollständig: ${texts.length} von ${parts.length} Teilen`);
  const lists = Object.fromEntries(Object.values(BUNDLE_LIST_OF_TABLE).map((key) => [key, [] as unknown[]])) as Record<BundleListKey, unknown[]>;
  let settings: unknown;
  const flags: Record<string, string> = {};
  const undoLog: unknown[] = [];
  parts.forEach((part, i) => {
    const text = texts[i];
    if (typeof text !== 'string' || partHash(text) !== part.hash) throw new BackupBrokenError(`Sicherung beschädigt: Teil ${i + 1} von ${parts.length} weicht ab`);
    let rows: unknown;
    try {
      rows = JSON.parse(text);
    } catch {
      throw new BackupBrokenError(`Sicherung beschädigt: Teil ${i + 1} von ${parts.length} ist nicht lesbar`);
    }
    if (!Array.isArray(rows) || rows.length !== part.rows) throw new BackupBrokenError(`Sicherung beschädigt: Teil ${i + 1} von ${parts.length} hat nicht ${part.rows} Zeilen`);
    if (part.key === 'settings') settings = rows[0];
    else if (part.key === 'flags') {
      for (const pair of rows) if (Array.isArray(pair) && typeof pair[0] === 'string' && typeof pair[1] === 'string') flags[pair[0]] = pair[1];
    } else if (part.key === 'undoLog') undoLog.push(...rows);
    else if (part.key in lists) lists[part.key].push(...rows);
  });
  return {
    version: 1,
    exportedAt: head.at,
    ...(lists as unknown as Pick<BackupBundle, BundleListKey>),
    settings: mergeSettings(settings),
    flags,
    undoLog,
    dbVersion: head.fromVersion,
  };
}

/**
 * Ids of the backups beyond the kept number of their kind (removed after a new one is written completely) – never one of `keep`
 * (the backup just written, a backup being restored: R13-K3-B4). A kept one beyond the number stays as an extra; the others of
 * its kind rotate as without it.
 */
export function backupsToRemove(list: readonly Pick<BackupMeta, 'id' | 'kind' | 'at'>[], keep: ReadonlySet<string> = new Set()): string[] {
  return (Object.keys(BACKUPS_KEPT) as BackupKind[]).flatMap((kind) => backupsBeyond(list, kind, BACKUPS_KEPT[kind])).filter((id) => !keep.has(id));
}

/** Local day of a backup: its `date`, else the day of its time. */
export function backupDay(meta: Pick<BackupMeta, 'at' | 'date'>): IsoDate {
  return meta.date ?? todayLocal(new Date(meta.at));
}

/** File name of a backup saved as a file (23b requirement 1): `shoji-<datum>-<grund>.json`, e.g. `shoji-2026-11-01-taeglich.json`. */
export function backupFileName(meta: Pick<BackupMeta, 'at' | 'date' | 'name'>): string {
  return `${APP_FILE}-${backupDay(meta)}-${meta.name.replace(/[^A-Za-z0-9._-]+/g, '-')}.json`;
}

/** The daily backup is due when no daily backup of `today` (or later, a clock set back) exists. */
export function dailyBackupDue(today: IsoDate, list: readonly Pick<BackupMeta, 'kind' | 'at' | 'date'>[]): boolean {
  return !list.some((b) => b.kind === 'taeglich' && backupDay(b) >= today);
}

/** The newest backup that carries a mark (any kind), or undefined. */
export function newestMarked<T extends Pick<BackupMeta, 'at' | 'mark' | 'id'>>(list: readonly T[]): T | undefined {
  let newest: T | undefined;
  for (const b of list) if (b.mark && (!newest || b.at > newest.at || (b.at === newest.at && b.id > newest.id))) newest = b;
  return newest;
}

/** The data are unchanged since the newest backup that carries a mark (any kind): its mark equals `mark`. */
export function unchangedSinceLast(mark: string, list: readonly Pick<BackupMeta, 'at' | 'mark' | 'id'>[]): boolean {
  return newestMarked(list)?.mark === mark;
}
