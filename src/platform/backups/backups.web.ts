// Backup store in the web (r12s/p13 requirement 0; r13-k3): its own Dexie database BACKUP_DB_NAME – the main database's
// version never changes for it, and an upgrade of the main database never touches it. Opened lazily on first use (never at
// module scope: the static export runs in Node).
//
// Version 1: `backups: 'id, at'` – a backup in one piece (the backup before a lift, unchanged). Version 2 (r13-k3, a new version
// of THIS database only; additive, so an older app still opens it, L-47): `heads: 'id, at, kind'` – the head of every backup, the
// list reads only these – and `parts: '[backupId+index], backupId'` – the parts of a backup in parts. A backup in one piece is
// written together with its head in one transaction; one written by an older app (no head) gets its head the first time the
// list sees its key (the content read once).

import { Dexie, type EntityTable } from 'dexie';

import type { BackupMeta, BackupRecord } from '@/core/store/backup';
import { assembleBackup, orphanMayGo } from '@/core/store/backups';

import { BACKUP_DB_NAME, type BackupStore, byNewest, metaOf, recordOf } from './types';

interface PartRow {
  backupId: string;
  index: number;
  text: string;
}

class BackupDb extends Dexie {
  backups!: EntityTable<BackupRecord, 'id'>;
  heads!: EntityTable<BackupMeta, 'id'>;
  parts!: Dexie.Table<PartRow, [string, number]>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({ backups: 'id, at' });
    this.version(2).stores({ heads: 'id, at, kind', parts: '[backupId+index], backupId' });
  }
}

/** The store over the database `name`, opened on first use (tests use their own names; the app BACKUP_DB_NAME). */
export function createBackupStore(name: string = BACKUP_DB_NAME): BackupStore {
  let own: BackupDb | undefined;
  const get = () => (own ??= new BackupDb(name));
  const partsOf = (db: BackupDb, id: string) => db.parts.where('[backupId+index]').between([id, Dexie.minKey], [id, Dexie.maxKey]);
  return {
    async write(record: BackupRecord) {
      const db = get();
      await db.transaction('rw', db.backups, db.heads, async () => {
        await db.backups.put(record);
        await db.heads.put(metaOf(record));
      });
    },
    async list(): Promise<BackupMeta[]> {
      const db = get();
      const heads = await db.heads.toArray();
      // a backup in one piece without a head (written by an app before r13-k3): its head once, from the record
      const known = new Set(heads.map((h) => h.id));
      const whole = (await db.backups.toCollection().primaryKeys()) as string[];
      for (const id of whole) {
        if (known.has(id)) continue;
        const record = await db.backups.get(id);
        if (!record) continue;
        const head = metaOf(record);
        await db.heads.put(head);
        heads.push(head);
      }
      return heads.sort(byNewest);
    },
    async read(id: string) {
      const db = get();
      const head = await db.heads.get(id);
      if (head?.parts) {
        const rows = await partsOf(db, id).toArray();
        return recordOf(head, JSON.stringify(assembleBackup(head, rows.map((r) => r.text))));
      }
      return db.backups.get(id);
    },
    async remove(id: string) {
      const db = get();
      await db.transaction('rw', db.heads, db.parts, db.backups, async () => {
        await db.heads.delete(id);
        await db.parts.where('backupId').equals(id).delete();
        await db.backups.delete(id);
      });
    },
    async writePart(backupId: string, index: number, text: string) {
      await get().parts.put({ backupId, index, text });
    },
    async writeHead(head: BackupMeta) {
      await get().heads.put(head);
    },
    async removeOrphanParts(keep: string, now: number) {
      const db = get();
      const owners = (await db.parts.orderBy('backupId').uniqueKeys()) as string[];
      if (owners.length === 0) return;
      const heads = new Set((await db.heads.toCollection().primaryKeys()) as string[]);
      for (const id of owners) if (id !== keep && !heads.has(id) && orphanMayGo(id, now)) await db.parts.where('backupId').equals(id).delete();
    },
    async countParts(backupId: string, count: number) {
      return partsOf(get(), backupId)
        .filter((p) => p.index >= 0 && p.index < count)
        .count();
    },
  };
}

export const backups: BackupStore = createBackupStore();
