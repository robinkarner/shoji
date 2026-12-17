// Einstellungen › Daten › „Sicherungen“ (r13-k3, Auftrag runde13-kleinpaket Paket K3 on runde12-los-e Paket 23b requirement 4;
// replaces the minimal restore rows of r12s/p13): the head row with „Jetzt sichern“, the sentence on the sync key (only with sync),
// then the backups newest first – the three newest (and the one a restore question was opened on), „Alle n zeigen“ for the rest –
// each with its reason, time, items and size
// „ohne Bilder“ and the chips „Wiederherstellen …“, „Herunterladen“/„Teilen“ (the bundle as a file, <APP_FILE>-<datum>-<grund>.json)
// and „Löschen …“. A question opens in place under its row, one at a time (like the import): restoring without sync asks once
// more („Ja, wiederherstellen“); with a sync target or a binding it offers „Zusammenführen“ / „Ersetzen (auf allen Geräten) …“ like
// the import (r13-sr1 requirement 4), and „Ersetzen“ asks a second time. Before restoring an event backup of the current state; if that fails, the question says why and
// offers to go on without; the backup asked about is held meanwhile (no rotation removes it, R13-K3-B4). Esc goes one step back,
// then closes; the focus returns to the chip that opened the question (after a restore once the chips are enabled again).
// The list follows every change of the backups (backupActions.subscribe), also a daily backup written in the background.

import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, findNodeHandle, Platform, StyleSheet, View } from 'react-native';

import { errorMessage } from '@/core/domain/errors';
import type { BackupMeta } from '@/core/store/backup';
import { backupFileName } from '@/core/store/backups';
import { fileSaveMode, MIME, SAVE_ACTION_LABEL, saveTextFile } from '@/platform/files';
import { exportNote, exportOutcomeOf, saveExportJson } from '@/ui/app/StoreBoot';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { Segmented } from '@/ui/common/Segmented';
import { backupTimeLabel } from '@/ui/common/upgradeNotice';
import { importWarning } from '@/ui/settings/dataPackage';
import { useEscapeLayer } from '@/ui/settings/escapeLayers';
import { SettingsRow } from '@/ui/settings/IcsExportRow';
import { useAppStore } from '@/ui/state/appStore';
import type { PreparedRestore, RestoreOutcome } from '@/ui/state/backupActions';
import { backupBefore, backupService } from '@/ui/state/backupService';
import { useSyncStore } from '@/ui/state/syncStore';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { useTheme } from '@/ui/theme/useTheme';

import { BACKUPS_HINT, backupHint, backupNowToast, backupReason, backupSpoken, REPLACE_EVERYWHERE_LABEL, restoreModeHint, restoreNote, restoreQuestion, SYNC_KEY_NOTE, withoutBackupQuestion } from './backupText';

const SAVE_LABEL = SAVE_ACTION_LABEL[fileSaveMode];

/** Rows shown before „Alle n zeigen“: the newest are the ones a restore is usually about. */
export const BACKUPS_VISIBLE = 3;

const MODES: { value: 'merge' | 'replace'; label: string; accessibilityLabel: string }[] = [
  { value: 'merge', label: 'Zusammenführen', accessibilityLabel: 'Wiederherstellen: Zusammenführen' },
  { value: 'replace', label: 'Ersetzen', accessibilityLabel: 'Wiederherstellen: Ersetzen' },
];

/** The question open under a row. */
type Open =
  | { kind: 'restore'; meta: BackupMeta; prepared: PreparedRestore; mode: 'merge' | 'replace'; confirmReplace: boolean; backupFailed?: string }
  | { kind: 'delete'; meta: BackupMeta };

/** Web: the question takes the focus by script (tabIndex −1), so keyboard and screen readers go on from it. */
const FOCUSABLE = (Platform.OS === 'web' ? { tabIndex: -1 } : {}) as object;

function focusNode(node: View | null | undefined) {
  if (!node) return;
  if (Platform.OS === 'web') (node as unknown as { focus?: () => void }).focus?.();
  else {
    const tag = findNodeHandle(node);
    if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
  }
}

/**
 * The toast after restoring. R14-WN2-B3: „Zusammenführen“ counts, like the import's toast, the items that went into another time
 * range (the question named them before) and the records left out.
 */
export function restoreToast(outcome: RestoreOutcome, mode: 'merge' | 'replace'): string {
  if (outcome.kind === 'replaced') return 'Sicherung wiederhergestellt';
  const failed = outcome.upload?.kind === 'failed' ? ` · auf die anderen Geräte noch nicht übertragen: ${outcome.upload.message}` : '';
  if (mode === 'merge') {
    if (outcome.changes === 0) return `Sicherung zusammengeführt: nichts zu ändern${failed}`;
    const counts = [outcome.stats?.moved ? `${outcome.stats.moved} in anderem Zeitbereich` : '', outcome.stats?.skipped ? `${outcome.stats.skipped} ausgelassen` : ''].filter(Boolean);
    return `Sicherung zusammengeführt${counts.map((c) => ` · ${c}`).join('')}${failed}`;
  }
  return `Sicherung wiederhergestellt${failed}`;
}

export function BackupRows({ stacked }: { stacked: boolean }) {
  const theme = useTheme();
  const showToast = useAppStore((s) => s.showToast);
  const exportJson = useAppStore((s) => s.exportJson);
  const synced = !!useSyncStore((s) => s.folderName);
  const [list, setList] = useState<BackupMeta[] | undefined>(undefined);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState<'now' | string | null>(null);
  const [open, setOpen] = useState<Open | null>(null);
  /**
   * The backup a restore question was opened on last: its row stays shown when newer backups push it beyond the three – the
   * backup before restoring always does with the third – so it neither seems gone nor takes its chip (and the focus) along.
   */
  const [stay, setStay] = useState<string | null>(null);
  /** The chips a question goes back to (key `<kind>:<id>`, `now`); one map for the component's life, filled by callback refs. */
  const [chipNodes] = useState(() => new Map<string, View | null>());
  const blockRef = useRef<View>(null);
  const refocus = useRef<string | null>(null);

  const reload = useCallback(() => {
    void backupService()
      .list()
      .then(setList)
      .catch(() => setList([]));
  }, []);
  useEffect(() => {
    reload();
    return backupService().subscribe(reload);
  }, [reload]);

  const close = () => {
    if (open) refocus.current = `${open.kind}:${open.meta.id}`;
    setOpen(null);
  };
  const back = () => {
    if (open?.kind === 'restore' && open.confirmReplace && !open.backupFailed) setOpen({ ...open, confirmReplace: false });
    else close();
  };
  useEscapeLayer(open !== null, back);
  // the question takes the focus (WCAG 4.1.3)
  useEffect(() => {
    if (open) focusNode(blockRef.current);
  }, [open]);
  // afterwards the chip that opened it – once the chips take input again: a question closed by a job (restored) closes while they
  // are still disabled, and a disabled chip takes no focus (R13-K3-B5)
  useEffect(() => {
    if (open || busy !== null || !refocus.current) return;
    const key = refocus.current;
    refocus.current = null;
    focusNode(chipNodes.get(key) ?? chipNodes.get('now')); // its row gone (another tab): the section's head
  }, [open, busy, chipNodes]);
  // the backup a restore question is about stays out of every rotation until the question closes (R13-K3-B4)
  const asked = open?.kind === 'restore' ? open.meta.id : null;
  useEffect(() => (asked ? backupService().hold(asked) : undefined), [asked]);
  // R14-WN2-B3: before „Zusammenführen“ the question names what of the backup does not fit here and where it goes, as the import
  // does (importWarning, the same plan, nothing written) – worked out once per question, so switching the kind never makes it jump
  const [fit, setFit] = useState<{ id: string; lines: string[] } | undefined>(undefined);
  const mergeable = open?.kind === 'restore' && open.prepared.bound ? open.prepared : undefined;
  useEffect(() => {
    if (!mergeable) return;
    let alive = true;
    void importWarning({ kind: 'backup', bundle: mergeable.bundle, exportedAt: mergeable.meta.at }, 'merge').then((preview) => {
      if (alive) setFit({ id: mergeable.meta.id, lines: preview.fit });
    });
    return () => {
      alive = false;
    };
  }, [mergeable]);

  const run = async (key: string, job: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    try {
      await job();
    } finally {
      setBusy(null);
    }
  };

  const backupNow = () =>
    run('now', async () => {
      try {
        const { head, written } = await backupService().takeEventBackup('von-hand');
        showToast(backupNowToast(head, written));
      } catch (e) {
        showToast(`Sichern fehlgeschlagen: ${errorMessage(e)}`);
      }
    });

  const askRestore = (meta: BackupMeta) =>
    run(meta.id, async () => {
      try {
        const prepared = await backupService().prepareRestore(meta.id); // put together and checked – nothing changes yet
        setStay(meta.id);
        setOpen({ kind: 'restore', meta, prepared, mode: 'merge', confirmReplace: false });
      } catch (e) {
        showToast(`Wiederherstellen nicht möglich: ${errorMessage(e)}`);
      }
    });

  const doRestore = (o: Extract<Open, { kind: 'restore' }>, withoutBackup = false) =>
    run(o.meta.id, async () => {
      const mode = o.prepared.bound ? o.mode : 'replace';
      if (mode === 'replace' && o.prepared.bound && !o.confirmReplace && !withoutBackup) {
        setOpen({ ...o, confirmReplace: true });
        return;
      }
      if (!withoutBackup) {
        const before = await backupBefore('vor-wiederherstellen');
        if (!before.ok) {
          setOpen({ ...o, backupFailed: before.reason });
          return;
        }
      }
      try {
        const outcome = await backupService().restore(o.prepared, mode, { withoutBackup: true });
        close();
        showToast(restoreToast(outcome, mode), outcome.kind === 'imported' && outcome.undoable);
      } catch (e) {
        showToast(`Wiederherstellen fehlgeschlagen: ${errorMessage(e)}`);
      }
    });

  const save = (meta: BackupMeta) =>
    run(meta.id, async () => {
      try {
        const json = await backupService().readJson(meta.id);
        showToast(exportNote(exportOutcomeOf(await saveTextFile(backupFileName(meta), json, MIME.json))));
      } catch (e) {
        showToast(`Speichern fehlgeschlagen: ${errorMessage(e)}`);
      }
    });

  const remove = (meta: BackupMeta) =>
    run(meta.id, async () => {
      try {
        await backupService().remove(meta.id);
        refocus.current = null;
        setOpen(null);
        showToast(`Sicherung vom ${backupTimeLabel(meta.at)} gelöscht`);
      } catch (e) {
        showToast(`Löschen fehlgeschlagen: ${errorMessage(e)}`);
      }
    });

  const doExport = async () => {
    try {
      showToast(exportNote(await saveExportJson(await exportJson())));
    } catch (e) {
      showToast(`Export fehlgeschlagen: ${errorMessage(e)}`);
    }
  };

  const shown = list ? list.filter((m, i) => showAll || i < BACKUPS_VISIBLE || m.id === stay) : [];
  const more = !!list && (showAll ? list.length > BACKUPS_VISIBLE : list.length > shown.length);
  const refOf = (key: string) => (node: View | null) => {
    chipNodes.set(key, node);
  };
  const muted = { fontFamily: FONT.ui, color: theme.c.muted };
  const ink = { fontFamily: FONT.uiMedium, color: theme.c.ink };

  const question = (o: Open) => {
    if (o.kind === 'delete') {
      return (
        <>
          <Text style={[styles.head, ink]}>{`Sicherung vom ${backupTimeLabel(o.meta.at)} löschen? Sie lässt sich nicht zurückholen.`}</Text>
          <View style={styles.chips}>
            <Chip label="Ja, löschen" theme={theme} tone="danger" disabled={busy !== null} onPress={() => void remove(o.meta)} />
            <Chip label="Abbrechen" theme={theme} onPress={close} />
          </View>
        </>
      );
    }
    const { bundle, bound } = o.prepared;
    if (o.backupFailed) {
      return (
        <>
          <Text style={[styles.head, ink]}>{withoutBackupQuestion(o.backupFailed)}</Text>
          <View style={styles.chips}>
            <Chip label="Ohne Sicherung wiederherstellen" theme={theme} tone="danger" disabled={busy !== null} onPress={() => void doRestore(o, true)} />
            <Chip label="Vorher exportieren" theme={theme} onPress={() => void doExport()} />
            <Chip label="Abbrechen" theme={theme} onPress={close} />
          </View>
        </>
      );
    }
    if (o.confirmReplace) {
      return (
        <>
          <Text style={[styles.head, ink]}>Ersetzen löscht auf allen verbundenen Geräten, was nicht in der Sicherung steht. Wirklich ersetzen?</Text>
          <View style={styles.chips}>
            <Chip label="Ja, ersetzen" theme={theme} tone="danger" disabled={busy !== null} onPress={() => void doRestore(o)} />
            <Chip label="Zurück" theme={theme} onPress={back} />
          </View>
        </>
      );
    }
    const replace = !bound || o.mode === 'replace';
    return (
      <>
        <Text style={[styles.head, ink]}>{restoreQuestion(o.meta.at, bundle.items.length, bundle.columns.length, bound)}</Text>
        {bound ? (
          <>
            <Segmented theme={theme} value={o.mode} options={MODES} onChange={(mode) => setOpen({ ...o, mode })} />
            <Text style={[styles.note, muted]}>{restoreModeHint(o.mode)}</Text>
            {/* R14-WN2-B3: in ink like the import's notes, before the person decides; „Ersetzen“ takes the backup as it is */}
            {o.mode === 'merge' && fit?.id === o.meta.id
              ? fit.lines.map((line) => (
                  <Text key={line} testID="restore-fit" style={[styles.note, ink]}>
                    {line}
                  </Text>
                ))
              : null}
          </>
        ) : null}
        <Text style={[styles.note, muted]}>{restoreNote(bound)}</Text>
        <View style={styles.chips}>
          <Chip
            label={bound ? (o.mode === 'merge' ? 'Zusammenführen' : REPLACE_EVERYWHERE_LABEL) : 'Ja, wiederherstellen'}
            theme={theme}
            tone={replace ? 'danger' : 'default'}
            disabled={busy !== null}
            onPress={() => void doRestore(o)}
          />
          <Chip label="Vorher exportieren" theme={theme} onPress={() => void doExport()} />
          <Chip label="Abbrechen" theme={theme} onPress={close} />
        </View>
      </>
    );
  };

  return (
    <>
      <SettingsRow theme={theme} label="Sicherungen" hint={BACKUPS_HINT} stacked={stacked}>
        <Chip ref={refOf('now')} label={busy === 'now' ? 'Sichert …' : 'Jetzt sichern'} theme={theme} disabled={busy !== null} onPress={() => void backupNow()} accessibilityLabel="Jetzt sichern" />
      </SettingsRow>
      {synced ? <Text style={[styles.note, styles.lead, muted]}>{SYNC_KEY_NOTE}</Text> : null}
      {list && list.length === 0 ? <Text style={[styles.note, styles.lead, muted]}>Noch keine Sicherung – die erste entsteht heute von selbst.</Text> : null}
      {shown.map((meta) => {
        const time = backupTimeLabel(meta.at);
        const spoken = backupSpoken(meta);
        return (
          <View key={meta.id} testID="backup-row">
            <SettingsRow theme={theme} label={backupReason(meta)} hint={backupHint(meta)} stacked={stacked}>
              <View style={styles.chips}>
                <Chip ref={refOf(`restore:${meta.id}`)} label="Wiederherstellen …" theme={theme} disabled={busy !== null} onPress={() => void askRestore(meta)} accessibilityLabel={`${spoken} vom ${time} wiederherstellen`} />
                <Chip label={SAVE_LABEL} theme={theme} disabled={busy !== null} onPress={() => void save(meta)} accessibilityLabel={`${spoken} vom ${time} als Datei speichern`} />
                <Chip ref={refOf(`delete:${meta.id}`)} label="Löschen …" theme={theme} disabled={busy !== null} onPress={() => setOpen({ kind: 'delete', meta })} accessibilityLabel={`${spoken} vom ${time} löschen`} />
              </View>
            </SettingsRow>
            {open && open.meta.id === meta.id ? (
              <View
                ref={blockRef}
                testID="backup-question"
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
                {...FOCUSABLE}
                style={[styles.block, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}
              >
                {question(open)}
              </View>
            ) : null}
          </View>
        );
      })}
      {list && more ? (
        <View style={[styles.chips, styles.more]}>
          <Chip label={showAll ? 'Weniger zeigen' : `Alle ${list.length} zeigen`} theme={theme} onPress={() => setShowAll(!showAll)} />
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  // a block let into the sheet like the import's summary (paper, hairline)
  block: { borderWidth: 1, borderRadius: RADIUS.surface, padding: 12, gap: 8, marginVertical: 4 },
  head: { fontSize: TYPE.body, lineHeight: LINE.body },
  note: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  lead: { marginBottom: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  more: { marginVertical: 4 },
});
