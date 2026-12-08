// Upgrade only after a backup (r12s/p13 requirement 0; runde12-los-c Paket 15-0 requirement 2; Robin N001 „mehr die
// ausfallsicherheit“, V175). Every checked version goes straight onto Robin's real data (port 8085), and a database once
// upgraded has no way back to an older app version except a backup. So the database is first opened WITHOUT lifting it – the
// database layer refuses every lifting step then and leaves the data as it is (src/core/store/db.ts, `allowUpgrade`). Only if
// that refusal comes, the gate reads the old data, writes it as the backup `vor-hebung-v<old>-v<new>` (the newest
// UPGRADE_BACKUPS_KEPT of that kind stay) and opens again, lifting. If the backup fails, nothing is lifted: the caller shows
// the reason with „Sicherung als Datei speichern“ (the bundle, when it could be read) and „Trotzdem öffnen“.
//
// The normal start (same version) is exactly the one opening it always was: no version query, no extra opening (a first
// variant asked indexedDB.databases() first – 58–69 ms on the start path in Chrome, see docs/nachweise/runde12/p13/README.md).
// The guarantee does not hang on knowing the installed version beforehand: whatever the gate believes, the database layer
// refuses to lift without the gate's permission. Pure TypeScript: the platform parts come in as ports (DbGate wires them).

import { errorMessage } from '../domain/errors';
import { type BackupMeta, type BackupRecord, backupBundleFromTables, backupsBeyond, rawTableCounts, upgradeBackupName } from './backup';

/** Backups of the kind „vor-hebung“ that stay (runde12-los-c Paket 15-0: „höchstens 3 dieser Art behalten“). */
export const UPGRADE_BACKUPS_KEPT = 3;

export interface UpgradeGatePorts {
  /** Opens without lifting: 'refused' when the installed version is older (nothing changed). */
  openUnlifted(): Promise<'opened' | 'refused'>;
  /** Reads every table of the installed database without lifting it, and its version (only before a lift). */
  readInstalled(): Promise<{ version: number; tables: Record<string, unknown[]> }>;
  writeBackup(record: BackupRecord): Promise<void>;
  listBackups(): Promise<BackupMeta[]>;
  removeBackup(id: string): Promise<void>;
  /** Opens and lifts to the code's version (only after the backup). */
  openLifting(): Promise<void>;
  now(): number;
  newId(): string;
}

export interface UpgradeDone {
  from: number;
  to: number;
  backupId: string;
  /** When the backup was taken (Millis). */
  at: number;
}

export type GateOutcome =
  /** Opened; `upgraded` when the database was lifted from an older version (with the backup taken before). */
  | { kind: 'opened'; upgraded?: UpgradeDone }
  /** The backup failed: NOT opened (not lifted). `bundle` = the backup's JSON when the data could be read. */
  | { kind: 'backupFailed'; from: number | undefined; to: number; message: string; bundle?: string };

/**
 * The reason of a failed backup in one plain German line (P13-B4: Dexie's message names the inner error twice and in English):
 * a full store says so; otherwise the first line without the error type in front. Shown under the gate's message.
 */
export function readableGateReason(message: string): string {
  if (/quota/i.test(message)) return 'Der Speicher des Browsers ist voll.';
  const first = message
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  const text = (first ?? '').replace(/^([A-Za-z]+Error)\s*:?\s*/, '').trim();
  if (!text) return 'Unbekannter Fehler.';
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/**
 * Opens the database through the gate: the normal start (same version, a fresh install, a newer installed version) opens
 * once; an older installed version → backup first, then open lifting; a failed backup → not opened. Removing older backups
 * beyond the kept number is best effort (a failure there never blocks the start).
 */
export async function openThroughGate(ports: UpgradeGatePorts, codeVersion: number): Promise<GateOutcome> {
  if ((await ports.openUnlifted()) === 'opened') return { kind: 'opened' };
  let from: number | undefined;
  let bundle: string | undefined;
  let record: BackupRecord;
  try {
    const at = ports.now();
    const raw = await ports.readInstalled();
    from = raw.version;
    bundle = JSON.stringify(backupBundleFromTables(raw.tables, raw.version, at));
    const name = upgradeBackupName(raw.version, codeVersion);
    record = { id: `${name}-${at}-${ports.newId()}`, kind: 'vor-hebung', name, at, fromVersion: raw.version, toVersion: codeVersion, counts: rawTableCounts(raw.tables), json: bundle };
    await ports.writeBackup(record);
  } catch (e) {
    return { kind: 'backupFailed', from, to: codeVersion, message: errorMessage(e), bundle };
  }
  try {
    for (const id of backupsBeyond(await ports.listBackups(), 'vor-hebung', UPGRADE_BACKUPS_KEPT)) await ports.removeBackup(id);
  } catch {
    // best effort: an extra old backup is harmless, a blocked start is not
  }
  await ports.openLifting();
  return { kind: 'opened', upgraded: { from: record.fromVersion, to: codeVersion, backupId: record.id, at: record.at } };
}
