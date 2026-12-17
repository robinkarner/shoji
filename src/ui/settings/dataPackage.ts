// Einstellungen › Daten (r13-s5 requirement 5): „Alles exportieren (ZIP)“ and „Importieren …“ – the glue between the store, the
// core (src/core/exchange/) and the platform (src/platform/files). Export: the data set without device-local settings
// (exportJson), the package built in the core, saved as a download (web) or over the share sheet (native). Import: the picked
// files read and checked fully (readImport) before anything changes; applied by the store as ONE undo entry (applyImport).

import Constants from 'expo-constants';

import { APP_NAME } from '@/core/domain/appName';
import { errorMessage } from '@/core/domain/errors';
import { hhmmOf, todayLocal } from '@/core/domain/isoWeek';
import { ARCHIVE_MAX_BYTES } from '@/core/domain/limits';
import { buildPackage, packageFileName } from '@/core/exchange/exportPackage';
import { type ImportSource, readImport } from '@/core/exchange/importPackage';
import { importFitNotes, type ImportMode, importOutcomeText, planImport } from '@/core/exchange/importModes';
import { parseExportBundle } from '@/core/store/repository';
import { DATA_IMPORT_ACCEPT, MIME, pickFiles, saveBinaryFile } from '@/platform/files';
import { newId } from '@/platform/ids';
import { exportNote, exportOutcomeOf } from '@/ui/app/StoreBoot';
import { getRepository, useAppStore } from '@/ui/state/appStore';
import { backupBefore } from '@/ui/state/backupService';
import { exportMediaBytes, prepareImportMedia } from '@/ui/state/mediaActions';
import { hasRemoteAssets } from '@/ui/state/mediaRemote';
import { importWithSync, SYNC_FLAGS, useSyncStore } from '@/ui/state/syncStore';
import { CATEGORY, ICS_COLOR_NAMES } from '@/ui/theme/tokens';

/** „27.10.2026, 10:00“ – local time of the export for the README. */
function localLabel(d: Date): string {
  const [y, m, day] = todayLocal(d).split('-');
  return `${day}.${m}.${y}, ${hhmmOf(d.getHours() * 60 + d.getMinutes())}`;
}

/** „1 Bild fehlt …“ / „3 Bilder fehlen …“ after an export: pictures neither here nor (with a sync target) fetched from it. */
export function missingImagesNote(missing: number, remote: boolean): string {
  if (missing <= 0) return '';
  return `${missing === 1 ? '1 Bild fehlt' : `${missing} Bilder fehlen`} ${remote ? '– weder hier noch im Sync-Ziel erreichbar' : 'auf diesem Gerät'}`;
}

/**
 * The way to the sync target for the stored images an export needs (R13-S6-B7): the one this session has; else – a target
 * connected, but no run of this session reached the media yet (just after the start) – one quiet run first (it waits for a running
 * one). true = there is a way now.
 */
async function reachSyncTarget(): Promise<boolean> {
  if (hasRemoteAssets()) return true;
  const sync = useSyncStore.getState();
  if (!sync.connected) return false;
  await sync.syncNow({ auto: true }).catch(() => undefined);
  return hasRemoteAssets();
}

/**
 * Builds the package and saves it; the toast text says what is known about the saving (exportNote). `onFetch`: progress while
 * stored images only the sync target holds are fetched first (R13-S6-B7).
 */
export async function exportPackage(onFetch?: (done: number, total: number) => void): Promise<string> {
  const now = new Date();
  const bundle = parseExportBundle(await useAppStore.getState().exportJson());
  const workspaceId = (await getRepository().readFlag(SYNC_FLAGS.workspaceId)) || undefined;
  // r13-s6: the pictures go under assets/ – this device's, and the stored images only the sync target holds (fetched first)
  const reach = hasRemoteAssets() || useSyncStore.getState().connected ? reachSyncTarget : undefined;
  const media = await exportMediaBytes(bundle.assets, { onFetch, reach });
  const assetBytes = media.bytes;
  const bytes = buildPackage({
    bundle,
    exportedAt: now.getTime(),
    app: { name: APP_NAME, version: Constants.expoConfig?.version ?? '' },
    workspaceId,
    exportedLabel: localLabel(now),
    icsColorOf: (c) => ICS_COLOR_NAMES[c.colorKey],
    // r13-z0 (Z-E7): a connection's colour as the hex of its light tone
    canvasColorOf: (k) => CATEGORY[k].lite,
    assetBytes,
  });
  const note = exportNote(exportOutcomeOf(await saveBinaryFile(packageFileName(todayLocal(now)), bytes, MIME.zip)));
  const missing = missingImagesNote(media.missing.length, media.remote);
  return missing ? `${note} · ${missing}` : note;
}

/** Pick files and read them fully; undefined = cancelled. Throws with a German message (the toast shows it). */
export async function pickImportSource(): Promise<ImportSource | undefined> {
  const files = await pickFiles(DATA_IMPORT_ACCEPT);
  if (files.length === 0) return undefined;
  const total = files.reduce((n, f) => n + f.bytes.length, 0);
  if (total > ARCHIVE_MAX_BYTES) throw new Error(`Die Auswahl ist größer als ${ARCHIVE_MAX_BYTES / 1_000_000} MB`);
  return readImport(files);
}

/** „Import, 2026-10-27 10:00“ – the origin of a conflict copy (local time, read here, not in the core). */
function copyLabel(origin: 'local' | 'import', at: number): string {
  const d = new Date(at);
  return `${origin === 'local' ? 'dieses Gerät' : 'Import'}, ${todayLocal(d)} ${hhmmOf(d.getHours() * 60 + d.getMinutes())}`;
}

const UNDO_LABEL: Record<ImportMode | 'markdown', string> = {
  merge: 'Import zusammengeführt',
  replace: 'Bestand durch Import ersetzt',
  copy: 'Import als Kopie',
  markdown: 'Markdown importiert',
};

/** r13-sr1: the import while the first-sync choice waits – it reaches the other devices once that is answered. */
export const CHOICE_WAITS_TEXT = 'die anderen Geräte bekommen es nach der Wahl unter „Sync & Geräte“';

/** The line of the summary when undo would not be possible (R13-S5-B2). */
export const IMPORT_NO_UNDO_TEXT = 'Zu groß zum Rückgängigmachen – Rückgängig und Wiederholen werden geleert. Vorher exportieren.';

/** What the summary says before the import about the kind chosen (`importWarning`). */
export interface ImportPreview {
  /** r14-wn2 (R14-WSCH-B3): what of the file does not fit here and where it goes, one line each (importFitNotes). */
  fit: string[];
  /** The import would not fit one undo entry or cannot be done; undefined = nothing to warn about. */
  warning?: string;
}

/**
 * Before the import, for the summary: what does not fit and where it goes (r14-wn2), and a warning when it would not fit one undo
 * entry (R13-S5-B2) or cannot be done (the column limit, R13-S1B-B2) – the same plan as the import, nothing written.
 */
export async function importWarning(source: ImportSource, mode: ImportMode): Promise<ImportPreview> {
  try {
    let fit: string[] = [];
    const { changes, undoable } = await useAppStore.getState().previewImport((local) => {
      const plan = planImport(local, source, mode, { newId, label: copyLabel, now: Date.now() });
      fit = importFitNotes(plan.fit);
      return plan;
    });
    return { fit, warning: changes > 0 && !undoable ? IMPORT_NO_UNDO_TEXT : undefined };
  } catch (e) {
    return { fit: [], warning: errorMessage(e) };
  }
}

/**
 * Applies the import as ONE undo entry and returns the toast text and whether the toast offers „Rückgängig“. With a sync target:
 * „Zusammenführen“ first fetches the other devices' changes, „Ersetzen“ then uploads the result as the state of every device, the
 * other kinds are sent right after (importWithSync, r13-sr1).
 */
export async function runImport(given: ImportSource, mode: ImportMode): Promise<{ text: string; undoable: boolean }> {
  // r13-s6: the pictures first – a package's files into the byte store, a folder's pictures and data: images made media
  const source = await prepareImportMedia(given);
  const kind = source.kind === 'markdown' ? 'markdown' : mode;
  const { result, upload } = await importWithSync(kind, () =>
    useAppStore.getState().applyImport((local) => planImport(local, source, mode, { newId, label: copyLabel, now: Date.now() }), UNDO_LABEL[kind]),
  );
  const { stats, changes, undoable } = result;
  // r13-sr1 (R13-S-REST b): while the first-sync choice waits the import stays here – the toast says where it goes on
  const uploaded =
    upload?.kind === 'failed' ? ` · auf die anderen Geräte noch nicht übertragen: ${upload.message}` : upload?.kind === 'choice' ? ` · ${CHOICE_WAITS_TEXT}` : '';
  if (changes === 0) return { text: `Import: nichts zu ändern – der Bestand enthält die Datei schon${uploaded}`, undoable: false };
  return { text: `${undoable ? importOutcomeText(stats) : `${importOutcomeText(stats)} · zu groß zum Rückgängigmachen`}${uploaded}`, undoable };
}

/** What „Importieren“ did: imported (the toast), or the backup before it failed – then nothing changed. */
export type ImportAfterBackup = { kind: 'imported'; text: string; undoable: boolean } | { kind: 'backup-failed'; reason: string };

/**
 * The import as the settings start it (r13-k3; r13-sr1 requirement 6, R13-SR1-B2): first an event backup of this device's state –
 * unless the person goes on without it after it failed – then runImport. One function, so a test counts this way with the others
 * that replace data (tests/unit/syncExchange.test.ts).
 */
export async function importAfterBackup(source: ImportSource, mode: ImportMode, opts: { withoutBackup?: boolean } = {}): Promise<ImportAfterBackup> {
  if (!opts.withoutBackup) {
    const before = await backupBefore('vor-import');
    if (!before.ok) return { kind: 'backup-failed', reason: before.reason };
  }
  return { kind: 'imported', ...(await runImport(source, mode)) };
}
