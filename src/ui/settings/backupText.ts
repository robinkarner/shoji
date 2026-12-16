// Texts of the backups in Einstellungen › Daten (r13-k3, Auftrag runde13-kleinpaket Paket K3 on runde12-los-e Paket 23b
// requirement 4): the reason of each backup, its line (time, versions of a lift, items, size „ohne Bilder“ – K3 requirement 1),
// the names a screen reader hears, and the toasts. Pure, so the component tests read them without the store.

import { APP_NAME } from '@/core/domain/appName';
import { plural } from '@/core/domain/plural';
import type { BackupMeta } from '@/core/store/backup';
import { backupTimeLabel } from '@/ui/common/upgradeNotice';

/** What the row says the backup is for (its name: `taeglich`, `vor-import`, …, `vor-hebung-v1-v6`). */
const REASON: Record<string, string> = {
  taeglich: 'Täglich',
  'vor-import': 'Vor Import',
  'vor-loeschen': 'Vor „Alles löschen“',
  'vor-testdaten': 'Vor Testdaten',
  'vor-wiederherstellen': 'Vor Wiederherstellen',
  'von-hand': 'Von Hand',
  // r13-sr1 requirement 6: the first-sync choice
  'vor-uebernehmen': 'Vor Übernehmen aus dem Sync',
  'vor-zusammenfuehren': 'Vor Zusammenführen mit dem Sync',
};

/** The same as a noun for screen readers: „Tägliche Sicherung vom … wiederherstellen“. */
const SPOKEN: Record<string, string> = {
  taeglich: 'Tägliche Sicherung',
  'vor-import': 'Sicherung vor dem Import',
  'vor-loeschen': 'Sicherung vor „Alles löschen“',
  'vor-testdaten': 'Sicherung vor den Testdaten',
  'vor-wiederherstellen': 'Sicherung vor dem Wiederherstellen',
  'von-hand': 'Sicherung von Hand',
  'vor-uebernehmen': 'Sicherung vor dem Übernehmen aus dem Sync',
  'vor-zusammenfuehren': 'Sicherung vor dem Zusammenführen mit dem Sync',
};

/** The label of a backup's row. */
export function backupReason(meta: Pick<BackupMeta, 'kind' | 'name'>): string {
  if (meta.kind === 'vor-hebung') return 'Sicherung vor Hebung';
  return REASON[meta.name] ?? (meta.kind === 'taeglich' ? 'Täglich' : 'Vor einem Ereignis');
}

/** The backup as a noun (screen readers; the chips' names end with it). */
export function backupSpoken(meta: Pick<BackupMeta, 'kind' | 'name'>): string {
  if (meta.kind === 'vor-hebung') return 'Sicherung vor Hebung';
  return SPOKEN[meta.name] ?? 'Sicherung';
}

/** Size of the content (characters of JSON ≈ bytes) like the media row: „840 kB“, „1,2 MB“, „14 MB“. */
export function backupSizeText(chars: number): string {
  const mb = chars / 1_000_000;
  return mb >= 10 ? `${Math.round(mb)} MB` : mb >= 0.1 ? `${mb.toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(chars / 1000))} kB`;
}

/**
 * The line under a backup's label: „9.10.2026, 10:00 · 312 Elemente · 1,2 MB ohne Bilder“; a backup before a lift also names the
 * versions („… · Version 1 → 6 · 3 Elemente · …“). Pictures are never part of a backup (ADR 0016) – said beside the size.
 */
export function backupHint(meta: Pick<BackupMeta, 'kind' | 'at' | 'fromVersion' | 'toVersion' | 'counts' | 'size'>): string {
  const parts = [backupTimeLabel(meta.at)];
  if (meta.kind === 'vor-hebung') parts.push(`Version ${Math.floor(meta.fromVersion)} → ${Math.floor(meta.toVersion)}`);
  parts.push(plural(meta.counts.items ?? 0, 'Element', 'Elemente'));
  if (meta.size !== undefined) parts.push(`${backupSizeText(meta.size)} ohne Bilder`);
  return parts.join(' · ');
}

/** The question before restoring: „Sicherung vom 9.10.2026, 10:00 (3 Elemente, 2 Spalten) ersetzt den Bestand?“. */
export function restoreQuestion(at: number, items: number, columns: number, bound: boolean): string {
  const what = `Sicherung vom ${backupTimeLabel(at)} (${plural(items, 'Element', 'Elemente')}, ${plural(columns, 'Spalte', 'Spalten')})`;
  return bound ? `${what} – wie wiederherstellen?` : `${what} ersetzt den Bestand?`;
}

/** One line on what restoring does with a sync target, per kind (like the import's modeHint). */
export function restoreModeHint(mode: 'merge' | 'replace'): string {
  return mode === 'merge'
    ? 'Holt zurück, was fehlt – nach Id gewinnt die jüngere Änderung, nichts wird gelöscht.'
    : 'Der Bestand wird auf allen verbundenen Geräten durch die Sicherung ersetzt – was nicht in ihr steht, wird überall gelöscht.';
}

/** r13-sr1 (requirements 1 and 4): „Ersetzen“ with a sync target says where – the same label at the import and at restoring. */
export const REPLACE_EVERYWHERE_LABEL = 'Ersetzen (auf allen Geräten) …';

/** Under every restore question: what happens first and what stays. */
export function restoreNote(bound: boolean): string {
  return bound ? `Vorher sichert ${APP_NAME} den jetzigen Stand. Verbindung, Schlüssel und Geräte bleiben.` : `Vorher sichert ${APP_NAME} den jetzigen Stand.`;
}

/** The toast after „Jetzt sichern“: written, or nothing changed since an existing backup. */
export function backupNowToast(head: Pick<BackupMeta, 'at' | 'counts' | 'size'>, written: boolean): string {
  if (!written) return `Nichts geändert seit der Sicherung vom ${backupTimeLabel(head.at)}`;
  const size = head.size !== undefined ? `, ${backupSizeText(head.size)}` : '';
  return `Gesichert: ${plural(head.counts.items ?? 0, 'Element', 'Elemente')}${size}`;
}

/** The question when the backup before an action failed: why, and whether to go on without (ADR 0008 „Trotzdem öffnen“). */
export function withoutBackupQuestion(reason: string): string {
  return `Die Sicherung vorher ist nicht möglich: ${reason} Ohne Sicherung fortfahren?`;
}

/** 23b requirement 4 (path as it is called today): the key of an encrypted sync is never in a backup. */
export const SYNC_KEY_NOTE = 'Der Sync-Schlüssel ist nicht in Sicherungen enthalten – bewahre ihn getrennt auf (Sync & Geräte › Weiteres Gerät verbinden).';

/** The line of the head row. */
export const BACKUPS_HINT = 'Täglich von selbst, wenn sich etwas geändert hat, und vor Import, Löschen, Wiederherstellen und Übernehmen aus dem Sync – auf diesem Gerät, ohne Bilder';
