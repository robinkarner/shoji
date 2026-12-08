// Backup store on iOS/Android (r12s/p13 requirement 0; r13-k3): files in `<documents>/backups` over the File/Paths API of
// expo-file-system (like src/platform/files/files.ts, not the legacy `FileSystem.documentDirectory`; ARCH-17 (7)). The module is
// loaded on first use: if it is missing in a native build, only the backup fails (and the gate then does not upgrade) instead of
// the app start. The web takes backups.web.ts.
//
// Two forms side by side (r13-k3): a backup in one piece (the backup before a lift) is `<id>.json` as before, its head beside it
// in `<id>.kopf` (no `.json`, so an older app, which reads every `*.json` of the folder as a record, never mistakes it for one);
// a backup in parts is a folder `<id>/` with `teil-<n>.json` per part and `kopf.json` written last – a folder without a head is
// a run cut off before its end (removeOrphanParts). The list reads heads only; a whole backup an older app wrote without a head
// gets its head the first time the list sees it. Every head and whole file goes to a temporary name first and is moved into
// place, so a crash mid-write leaves nothing half under the real name.

import type { BackupMeta, BackupRecord } from '@/core/store/backup';
import { assembleBackup, orphanMayGo } from '@/core/store/backups';

import { type BackupStore, byNewest, metaOf, recordOf } from './types';

type FileSystemModule = typeof import('expo-file-system');
type FileEntry = InstanceType<FileSystemModule['File']>;
type DirectoryEntry = InstanceType<FileSystemModule['Directory']>;

let mod: FileSystemModule | undefined;

function fileSystem(): FileSystemModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  if (!mod) mod = require('expo-file-system') as FileSystemModule;
  return mod;
}

const FOLDER = 'backups';
const HEAD_FILE = 'kopf.json';
const WHOLE_HEAD_SUFFIX = '.kopf';

/** Name of a record on disk: only [A-Za-z0-9._-] (the id is built from name, time and a UUID). */
function safeName(id: string): string {
  return id.replace(/[^A-Za-z0-9._-]+/g, '-');
}

function folder(): DirectoryEntry {
  const { Directory, Paths } = fileSystem();
  const dir = new Directory(Paths.document, FOLDER);
  if (!dir.exists) dir.create({ idempotent: true, intermediates: true });
  return dir;
}

/** Writes `text` to `target` through a temporary name moved into place. */
async function writeAtomic(target: FileEntry, parent: DirectoryEntry, text: string): Promise<void> {
  const { File } = fileSystem();
  const temp = new File(parent, `${target.name}.tmp`);
  if (temp.exists) temp.delete();
  temp.write(text);
  if (target.exists) target.delete();
  await temp.move(target);
}

async function readJson<T>(file: FileEntry): Promise<T | undefined> {
  try {
    return JSON.parse(await file.text()) as T;
  } catch {
    return undefined; // an unreadable file is skipped, never fatal
  }
}

function partsFolder(id: string, create: boolean): DirectoryEntry {
  const { Directory } = fileSystem();
  const dir = new Directory(folder(), safeName(id));
  if (create && !dir.exists) dir.create({ idempotent: true, intermediates: true });
  return dir;
}

export const backups: BackupStore = {
  async write(record: BackupRecord) {
    const { File } = fileSystem();
    const dir = folder();
    await writeAtomic(new File(dir, `${safeName(record.id)}.json`), dir, JSON.stringify(record));
    await writeAtomic(new File(dir, `${safeName(record.id)}${WHOLE_HEAD_SUFFIX}`), dir, JSON.stringify(metaOf(record)));
  },
  async list(): Promise<BackupMeta[]> {
    const { File, Directory } = fileSystem();
    const dir = folder();
    const entries = dir.list();
    const names = new Set(entries.map((e) => e.name));
    const out: BackupMeta[] = [];
    for (const entry of entries) {
      if (entry instanceof Directory) {
        const head = new File(entry, HEAD_FILE);
        const meta = head.exists ? await readJson<BackupMeta>(head) : undefined;
        if (meta) out.push(meta);
      } else if (entry instanceof File && entry.name.endsWith(WHOLE_HEAD_SUFFIX)) {
        const meta = await readJson<BackupMeta>(entry);
        if (meta) out.push(meta);
      } else if (entry instanceof File && entry.name.endsWith('.json') && !names.has(`${entry.name.slice(0, -'.json'.length)}${WHOLE_HEAD_SUFFIX}`)) {
        // a whole backup without its head (written by an app before r13-k3): the head once, from the record
        const record = await readJson<BackupRecord>(entry);
        if (!record) continue;
        const meta = metaOf(record);
        await writeAtomic(new File(dir, `${safeName(record.id)}${WHOLE_HEAD_SUFFIX}`), dir, JSON.stringify(meta));
        out.push(meta);
      }
    }
    return out.sort(byNewest);
  },
  async read(id: string) {
    const { File } = fileSystem();
    const parts = partsFolder(id, false);
    if (parts.exists) {
      const head = await readJson<BackupMeta>(new File(parts, HEAD_FILE));
      if (!head?.parts) return undefined;
      const texts: string[] = [];
      for (let i = 0; i < head.parts.length; i++) {
        const file = new File(parts, `teil-${i}.json`);
        texts.push(file.exists ? await file.text() : '');
      }
      return recordOf(head, JSON.stringify(assembleBackup(head, texts)));
    }
    const file = new File(folder(), `${safeName(id)}.json`);
    if (!file.exists) return undefined;
    return readJson<BackupRecord>(file);
  },
  async remove(id: string) {
    const { File } = fileSystem();
    const parts = partsFolder(id, false);
    if (parts.exists) {
      const head = new File(parts, HEAD_FILE);
      if (head.exists) head.delete(); // the head first: an interrupted removal leaves no listed half backup
      parts.delete();
    }
    const dir = folder();
    for (const name of [`${safeName(id)}${WHOLE_HEAD_SUFFIX}`, `${safeName(id)}.json`]) {
      const file = new File(dir, name);
      if (file.exists) file.delete();
    }
  },
  async writePart(backupId: string, index: number, text: string) {
    const { File } = fileSystem();
    new File(partsFolder(backupId, true), `teil-${index}.json`).write(text);
  },
  async writeHead(head: BackupMeta) {
    const { File } = fileSystem();
    const dir = partsFolder(head.id, true);
    await writeAtomic(new File(dir, HEAD_FILE), dir, JSON.stringify(head));
  },
  async removeOrphanParts(keep: string, now: number) {
    const { File, Directory } = fileSystem();
    for (const entry of folder().list()) {
      if (!(entry instanceof Directory) || entry.name === safeName(keep) || !orphanMayGo(entry.name, now)) continue;
      if (!new File(entry, HEAD_FILE).exists) entry.delete();
    }
  },
  async countParts(backupId: string, count: number) {
    const { File } = fileSystem();
    const dir = partsFolder(backupId, false);
    if (!dir.exists) return 0;
    let n = 0;
    for (let i = 0; i < count; i++) if (new File(dir, `teil-${i}.json`).exists) n++;
    return n;
  },
};
