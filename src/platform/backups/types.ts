// Backup store (r12s/p13 requirement 0; runde12-los-c Paket 15-0 requirement 1; r13-k3): the same surface on both platforms –
// `backups.web.ts` (Dexie database `boardy-backups`, apart from the main database so that it never takes part in its
// upgrades) and `backups.ts` (native: files in `<documents>/backups`). The records and their content are defined in the core
// (src/core/store/backup.ts, backups.ts). r13-k3: two forms side by side – a backup in one piece (the backup before a lift, as
// before) and a backup in parts (daily and event backups: the parts first, the head last); the list reads heads only.

import type { BackupMeta, BackupRecord } from '@/core/store/backup';

export interface BackupStore {
  /** Store one backup in one piece with its head (the backup before a lift; all or nothing). */
  write(record: BackupRecord): Promise<void>;
  /** The heads of every backup, newest first – never their content. */
  list(): Promise<BackupMeta[]>;
  /** One backup with its content as the bundle's JSON (a backup in parts put together and checked); undefined = unknown id. */
  read(id: string): Promise<BackupRecord | undefined>;
  /** Remove one backup (its head first, then its content); an unknown id is no error. */
  remove(id: string): Promise<void>;
  /** r13-k3: one part of a backup in parts (written before its head). */
  writePart(backupId: string, index: number, text: string): Promise<void>;
  /** r13-k3: the head of a backup in parts, after all its parts – only now is it in the list. */
  writeHead(head: BackupMeta): Promise<void>;
  /**
   * r13-k3: removes the parts no head names (a run cut off before its head), except those of `keep` and of runs begun less than
   * ORPHAN_MIN_AGE_MS before `now` (a run in another tab may still write its head: R13-K3-B3; backups.ts orphanMayGo).
   */
  removeOrphanParts(keep: string, now: number): Promise<void>;
  /** r13-k3: how many of the parts 0 … count−1 of backup `backupId` are there (checked before its head is written). */
  countParts(backupId: string, count: number): Promise<number>;
}

/** Name of the web database of the backups (never the main database DB_NAME). */
export const BACKUP_DB_NAME = 'boardy-backups';

/** Header of a record (everything but the content) with its size. */
export function metaOf(record: BackupRecord): BackupMeta {
  const { json, ...meta } = record;
  return { ...meta, size: json.length };
}

/** Newest first; equal times by id (stable). */
export function byNewest(a: BackupMeta, b: BackupMeta): number {
  return b.at - a.at || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
}

/** The record of a backup in parts: its head's fields and the bundle put together from its parts as JSON. */
export function recordOf(head: BackupMeta, json: string): BackupRecord {
  return { id: head.id, kind: head.kind, name: head.name, at: head.at, fromVersion: head.fromVersion, toVersion: head.toVersion, counts: head.counts, json };
}
