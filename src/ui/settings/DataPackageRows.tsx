// Einstellungen › Daten (r13-s5 requirement 5): „Alles exportieren (ZIP)“ and „Importieren …“ (ZIP package, JSON backup,
// Markdown files or a vault as ZIP). After picking, a block in place shows what the file holds (summary and notes) and, for a
// package or a backup, the kind of import – „Zusammenführen“ (default), „Ersetzen“, „Als Kopie“ – with one line on what it does.
// „Ersetzen“ with a sync target connected says so first (r13-sr1 requirement 1: line and chip „Ersetzen (auf allen Geräten) …“)
// and asks a second time („löscht auf allen verbundenen Geräten“, r13-s1b); Esc goes one step
// back, then closes, and the focus returns to „Importieren …“. The import is ONE undo step; its toast offers „Rückgängig“.
// r13-k3 (Paket K3 on 23b requirement 3): before the import an event backup of the current state („Vor Import“ in the list of
// backups); if it fails, the block says why and offers „Ohne Sicherung importieren“. r14-wn2 (R14-WSCH-B3): for „Zusammenführen“
// and „Als Kopie“ the block names every time range of the file that does not fit here and where its items go (importFitNotes).

import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, findNodeHandle, Platform, StyleSheet, View } from 'react-native';

import { APP_NAME } from '@/core/domain/appName';
import { errorMessage } from '@/core/domain/errors';
import type { ImportSource } from '@/core/exchange/importPackage';
import { type ImportMode, sourceNotes, sourceSummary } from '@/core/exchange/importModes';
import { FileAccessUnavailableError, fileSaveMode, SAVE_ACTION_LABEL } from '@/platform/files';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { Segmented } from '@/ui/common/Segmented';
import { backupTimeLabel } from '@/ui/common/upgradeNotice';
import { REPLACE_EVERYWHERE_LABEL, withoutBackupQuestion } from '@/ui/settings/backupText';
import { useEscapeLayer } from '@/ui/settings/escapeLayers';
import { SettingsRow } from '@/ui/settings/IcsExportRow';
import { ASSET_LOCAL_HINT_BYTES } from '@/core/domain/limits';
import { mediaUsageText } from '@/core/media/cleanup';
import { useAppStore } from '@/ui/state/appStore';
import { mediaUsage } from '@/ui/state/mediaActions';
import { useSyncStore } from '@/ui/state/syncStore';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

import { exportPackage, importAfterBackup, type ImportPreview, importWarning, pickImportSource } from './dataPackage';

const SAVE_LABEL = SAVE_ACTION_LABEL[fileSaveMode];

const MODES: { value: ImportMode; label: string; accessibilityLabel: string }[] = [
  { value: 'merge', label: 'Zusammenführen', accessibilityLabel: 'Art des Imports: Zusammenführen' },
  { value: 'replace', label: 'Ersetzen', accessibilityLabel: 'Art des Imports: Ersetzen' },
  { value: 'copy', label: 'Als Kopie', accessibilityLabel: 'Art des Imports: Als Kopie' },
];

/** One line on what the chosen kind does. */
export function modeHint(mode: ImportMode, synced: boolean): string {
  if (mode === 'merge') return 'Nach Id: die jüngere Änderung gewinnt, abweichender Dokumenttext bleibt als Konfliktkopie. Nichts wird gelöscht.';
  if (mode === 'copy') return 'Alles kommt als neue Einträge dazu – etwa eine Vorlage von einer anderen Person. Gleichnamige Spalten werden mitbenutzt.';
  // r13-sr1 requirement 1: with a sync target the line says first that the data set is replaced on every connected device
  return synced ? 'Der Bestand wird auf allen verbundenen Geräten durch die Datei ersetzt – was nicht in der Datei steht, wird überall gelöscht.' : 'Der Bestand wird durch die Datei ersetzt – was nicht in der Datei steht, wird gelöscht.';
}

/** The line while an export fetches stored images from the sync target (R13-S6-B7). */
export function fetchingText(done: number, total: number): string {
  return `${total === 1 ? 'Ein Bild wird' : 'Bilder werden'} aus dem Sync-Ziel geholt … ${done} von ${total}`;
}

/** Head of the block: what the file holds, with its export date when known. */
function headline(source: ImportSource): string {
  const at = source.kind === 'markdown' ? undefined : source.exportedAt;
  return at ? `${sourceSummary(source)} · vom ${backupTimeLabel(at)}` : sourceSummary(source);
}

/** Web: the block can take the focus by script (tabIndex −1), so keyboard and screen readers go on from it. */
const FOCUSABLE = (Platform.OS === 'web' ? { tabIndex: -1 } : {}) as object;

function focusNode(node: View | null) {
  if (!node) return;
  if (Platform.OS === 'web') (node as unknown as { focus?: () => void }).focus?.();
  else {
    const tag = findNodeHandle(node);
    if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
  }
}

interface Pending {
  source: ImportSource;
  mode: ImportMode;
  /** The second question of „Ersetzen“ while a sync target is connected. */
  confirmReplace: boolean;
  /** r13-k3: the backup before the import failed (the reason) – the block asks whether to import without. */
  backupFailed?: string;
}

export function DataPackageRows({ stacked }: { stacked: boolean }) {
  const theme = useTheme();
  const showToast = useAppStore((s) => s.showToast);
  // a sync target is set up: „Ersetzen“ deletes on every connected device and asks twice (r13-s1b)
  const synced = !!useSyncStore((s) => s.folderName);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  // R13-S6-B7: an export first fetches the stored images only the sync target holds – the chip waits, a line tells the progress
  const [exporting, setExporting] = useState(false);
  const [fetching, setFetching] = useState<{ done: number; total: number } | null>(null);
  const importRef = useRef<View>(null);
  const blockRef = useRef<View>(null);
  const refocus = useRef(false);

  const close = () => {
    refocus.current = true;
    setPending(null);
  };
  const back = () => {
    if (pending?.confirmReplace && !pending.backupFailed) setPending({ ...pending, confirmReplace: false });
    else close();
  };
  useEscapeLayer(pending !== null, back);
  // R13-S5-B2, R13-S1B-B2: before the import the summary says when it cannot be undone or cannot be done (same plan, nothing
  // written); r14-wn2 (R14-WSCH-B3): and what of the file does not fit here and where it goes; worked out again for every kind
  const [checked, setChecked] = useState<{ source: ImportSource; mode: ImportMode; preview: ImportPreview } | undefined>(undefined);
  const pendingSource = pending?.source;
  const pendingMode = pending?.mode;
  useEffect(() => {
    if (!pendingSource || !pendingMode) return;
    let alive = true;
    void importWarning(pendingSource, pendingMode).then((preview) => {
      if (alive) setChecked({ source: pendingSource, mode: pendingMode, preview });
    });
    return () => {
      alive = false;
    };
  }, [pendingSource, pendingMode]);
  // only answers for the file shown now (a late one for another kind never replaces a newer one: `alive` above). R14-WN2-B2: while
  // the answer for a newly chosen kind is worked out, the last one for the same file stays – its lines are replaced in one step
  // instead of vanishing for a moment (the buttons below would jump up and down again)
  const preview = checked && checked.source === pendingSource ? checked.preview : undefined;
  // the warning only for the kind it was worked out for: never a stale „cannot be undone“ under another kind
  const warning = checked?.mode === pendingMode ? preview?.warning : undefined;
  // the block replaces the pressed chip: focus and announcement move to it (WCAG 4.1.3); afterwards back to „Importieren …“
  useEffect(() => {
    if (pending) focusNode(blockRef.current);
    else if (refocus.current) {
      refocus.current = false;
      focusNode(importRef.current);
    }
  }, [pending]);

  const doExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      showToast(await exportPackage((done, total) => setFetching({ done, total })));
    } catch (e) {
      showToast(`Export fehlgeschlagen: ${errorMessage(e)}`);
    } finally {
      setExporting(false);
      setFetching(null);
    }
  };

  const doPick = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const source = await pickImportSource();
      if (source) setPending({ source, mode: 'merge', confirmReplace: false });
    } catch (e) {
      showToast(e instanceof FileAccessUnavailableError ? e.message : `Import nicht möglich: ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const doImport = async (p: Pending, withoutBackup = false) => {
    if (busy) return;
    if (p.mode === 'replace' && synced && !p.confirmReplace) {
      setPending({ ...p, confirmReplace: true });
      return;
    }
    setBusy(true);
    try {
      // r13-k3: first an event backup of the current state (unless the user goes on without, after it failed)
      const outcome = await importAfterBackup(p.source, p.mode, { withoutBackup });
      if (outcome.kind === 'backup-failed') {
        setPending({ ...p, backupFailed: outcome.reason });
        return;
      }
      close();
      showToast(outcome.text, outcome.undoable);
    } catch (e) {
      showToast(`Import fehlgeschlagen: ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const markdown = pending?.source.kind === 'markdown';
  const replace = pending?.mode === 'replace';
  const notes = pending ? sourceNotes(pending.source) : [];

  return (
    <>
      <SettingsRow theme={theme} label="Alles exportieren (ZIP)" hint={`Dokumente als Markdown, Pinnwände, Kalender und Daten in einem Paket – lesbar ohne ${APP_NAME}`} stacked={stacked}>
        <Chip label={SAVE_LABEL} theme={theme} disabled={exporting} onPress={() => void doExport()} accessibilityLabel={`Alles als ZIP exportieren: ${SAVE_LABEL}`} />
      </SettingsRow>
      {fetching ? (
        <Text testID="export-fetching" accessibilityLiveRegion="polite" style={[styles.note, { fontFamily: FONT.ui, color: theme.c.muted }]}>
          {fetchingText(fetching.done, fetching.total)}
        </Text>
      ) : null}
      <MediaRow theme={theme} stacked={stacked} />
      <SettingsRow theme={theme} label="Importieren" hint="ZIP-Paket, JSON-Sicherung oder Markdown-Dateien – auch ein Obsidian-Tresor als ZIP" stacked={stacked}>
        <Chip ref={importRef} label="Importieren …" theme={theme} onPress={() => void doPick()} accessibilityLabel="Importieren: ZIP, JSON oder Markdown" />
      </SettingsRow>
      {pending ? (
        <View
          ref={blockRef}
          testID="import-summary"
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          {...FOCUSABLE}
          style={[styles.block, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}
        >
          {pending.backupFailed ? (
            <Text style={[styles.head, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>{withoutBackupQuestion(pending.backupFailed)}</Text>
          ) : pending.confirmReplace ? (
            <Text style={[styles.head, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>Ersetzen löscht auf allen verbundenen Geräten, was nicht in der Datei steht. Wirklich ersetzen?</Text>
          ) : (
            <>
              <Text style={[styles.head, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>{headline(pending.source)}</Text>
              {notes.map((note) => (
                <Text key={note} style={[styles.note, { fontFamily: FONT.ui, color: theme.c.muted }]}>
                  {note}
                </Text>
              ))}
              {markdown ? null : (
                <>
                  <Segmented theme={theme} value={pending.mode} options={MODES} onChange={(mode) => setPending({ ...pending, mode })} />
                  <Text style={[styles.note, { fontFamily: FONT.ui, color: theme.c.muted }]}>{modeHint(pending.mode, synced)}</Text>
                </>
              )}
              {/* r14-wn2: what does not fit and where it goes – in ink like the warning, before the person decides */}
              {preview?.fit.map((line) => (
                <Text key={line} testID="import-fit" style={[styles.note, { fontFamily: FONT.ui, color: theme.c.ink }]}>
                  {line}
                </Text>
              ))}
              {/* the warning belongs to the kind chosen: below its line, in ink so it is not read past */}
              {warning ? (
                <Text testID="import-warning" style={[styles.note, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>
                  {warning}
                </Text>
              ) : null}
            </>
          )}
          <View style={styles.chips}>
            {pending.backupFailed ? (
              <Chip label="Ohne Sicherung importieren" theme={theme} tone="danger" disabled={busy} onPress={() => void doImport(pending, true)} />
            ) : pending.confirmReplace ? (
              <Chip label="Ja, ersetzen" theme={theme} tone="danger" disabled={busy} onPress={() => void doImport(pending)} />
            ) : (
              <Chip
                label={replace ? (synced ? REPLACE_EVERYWHERE_LABEL : 'Ersetzen') : 'Importieren'}
                theme={theme}
                tone={replace ? 'danger' : 'default'}
                disabled={busy}
                onPress={() => void doImport(pending)}
              />
            )}
            <Chip label="Vorher exportieren" theme={theme} onPress={() => void doExport()} />
            <Chip label={pending.confirmReplace && !pending.backupFailed ? 'Zurück' : 'Abbrechen'} theme={theme} onPress={back} />
          </View>
        </View>
      ) : null}
    </>
  );
}

/**
 * r13-s6 requirement 8: the media on this device – how many pictures and how much room (stored images and previews), counted
 * without reading a byte; from ASSET_LOCAL_HINT_BYTES on the hint suggests an export (the browser may clear its storage).
 */
function MediaRow({ theme, stacked }: { theme: ReturnType<typeof useTheme>; stacked: boolean }) {
  const count = useAppStore((s) => s.assets.size);
  const [usage, setUsage] = useState<{ count: number; bytes: number } | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    void mediaUsage()
      .then((u) => {
        if (alive) setUsage(u);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [count]);
  const text = usage ? mediaUsageText(usage.count, usage.bytes) : '…';
  const hint = usage && usage.bytes >= ASSET_LOCAL_HINT_BYTES ? `${text} – viel Platz: ein Export sichert die Bilder` : `${text}. Bilder, die nirgends mehr vorkommen, entfernt ${APP_NAME} nach 30 Tagen von diesem Gerät.`;
  return <SettingsRow theme={theme} label="Bilder auf diesem Gerät" hint={hint} stacked={stacked} />;
}

const styles = StyleSheet.create({
  // a block let into the sheet like the questions of the section (paper, hairline)
  block: { borderWidth: 1, borderRadius: RADIUS.surface, padding: 12, gap: 8, marginVertical: 4 },
  head: { fontSize: TYPE.body, lineHeight: LINE.body },
  note: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 2 },
});
