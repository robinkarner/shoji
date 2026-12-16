// Lädt Meta und Items genau einmal beim Start; rendert die App erst, wenn der Speicher bereit ist. Startet die Tagesuhr.
// Scheitert der Start (korrupte Zeile, DB-Fehler), zeigt er die Meldung und bietet zuerst einen Export und einen neuen
// Versuch an; „Daten zurücksetzen“ löscht erst nach einer Rückfrage (Plan §15 Datenverlust, R22 „sicher machen“; §5.7 Export).
// Messen (Plan §10.1 Kaltstart, §9 Dev-Schalter; Befunde kaltstart-und-ladezeit, url-parameter-seedswitch):
//   - Kaltstart-Marken: 'jsStart' gehört an den ERSTEN Import von _layout.tsx (src/dev/markJsStart.ts) – hier steht sie nur
//     als Rückfall beim Laden dieses Moduls, das _layout erst nach PerfHud, DbGate, Store, DragLayer … lädt (zu spät, der
//     Kaltstart fiele zu kurz aus). 'interactive' im ersten Frame nach dem ersten Render mit Daten. 'dbOpen', 'loadStart'
//     und 'dataLoaded' setzt der Store (appStore: nach loadMeta, Anfang von reload, nach allItems) – nur dort sind sie
//     richtig abgegrenzt; markColdStart zählt je Marke nur den ersten Wert.
//   - Perf-Messung (perfProbe) folgt dem gerätelokalen HUD-Schalter.
//   - Web: Dev-Parameter ?seed/?hud/?record einmal nach dem ersten Laden (seedSwitch.ts). Im Web-Export lädt ?seed nicht
//     sofort: SeedUrlConfirm fragt über der App nach (mit „Vorher exportieren“), wie der Chip in den Einstellungen.
// Export-Beleg: Derzeit belegt kein Weg, dass der Export gesichert wurde. Web: der Anker-Download meldet 'downloaded' schon
// nach a.click(), ohne Rückmeldung des Browsers – fragt er nach dem Speicherort (Chrome/Firefox-Einstellung, Safari auf iOS),
// kann der Nutzer abbrechen. Nativ geht die Datei über expo-sharing, das auf iOS und Android bei jedem Schließen des
// Teilen-Blatts auflöst, auch nach Abbruch. Beide Ausgänge bleiben offen ('unknown'), und die Rückfrage vor „Daten
// zurücksetzen“ behält Hinweis und „Erst exportieren“.
// perfProbe und gestureRecorder hängen an Reanimated; sie werden erst bei Bedarf per require geladen, damit dieses Modul
// ohne Reanimated importierbar bleibt (Vitest: tests/unit/appStoreBoot.test.ts). perfMarks und seedSwitch sind rein.
// r13-k3: the daily backup starts with the first frame with data (backupService, loaded the same way: it pulls in the platform's
// database and file modules); test data from the address („Ja, ersetzen“) come after an event backup of the current state.
// r13-g14 (G14-E5): the device's choice „Mausrad rastet an Wochen ein“ (a key of the flag store, wheelSnapPref.ts) is read once
// beside the store's start; the app shows once both are there, so the board knows it from its first frame (web; natively none).
// r13-g32 (G32-E4): the same for „Kurznotizen im Kasterl“ (cardNotesPref.ts, every platform): read beside the start, the app shows
// once it is read – the board lays out the notes' lines from its first frame, no jump.
// r13-kl1 (KL1-E3): the same for the side of the details per view (panelSidePref.ts, every platform): each panel stands at its
// side from the first frame, no jump. r14-sl1 (E20): and for its width per view and class (panelWidthPref.ts) – in its width from
// the first frame.

import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { APP_FILE, APP_NAME } from '@/core/domain/appName';
import { errorMessage } from '@/core/domain/errors';
import { todayLocal } from '@/core/domain/isoWeek';
import type * as GestureRecorderModule from '@/dev/gestureRecorder';
import { markColdStart } from '@/dev/perfMarks';
import type * as PerfProbeModule from '@/dev/perfProbe';
import { Text } from '@/ui/common/AppText';
import type * as BackupServiceModule from '@/ui/state/backupService';
import { applyDevParamsOnce, applySeedSwitch, type DevSeedParams, formatSeedQuery, readLocationSearch, removeSeedFromUrl, seedUrlQuestion } from '@/dev/seedSwitch';
import { MIME, type SaveOutcome, saveTextFile } from '@/platform/files';
import { takeUpgradeNotice, upgradeNoticeText } from '@/ui/common/upgradeNotice';
import { useAppStore } from '@/ui/state/appStore';
import { loadCardNotesPref, useCardNotesPref } from '@/ui/state/cardNotesPref';
import { cleanupMedia } from '@/ui/state/mediaActions';
import { loadPanelSidePref, usePanelSidePref } from '@/ui/state/panelSidePref';
import { loadPanelWidthPref, usePanelWidthPref } from '@/ui/state/panelWidthPref';
import { useDayClock } from '@/ui/state/useToday';
import { loadWheelSnapPref, useWheelSnapPref } from '@/ui/state/wheelSnapPref';
import { FONT, LINE, type Palette, RADIUS, TYPE } from '@/ui/theme/tokens';
import { useBootPalette, useTheme } from '@/ui/theme/useTheme';

markColdStart('jsStart'); // Rückfall; die frühere Marke aus src/dev/markJsStart.ts (erster Import von _layout) gewinnt

function perfProbe(): typeof PerfProbeModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@/dev/perfProbe') as typeof PerfProbeModule;
}

function gestureRecorder(): typeof GestureRecorderModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@/dev/gestureRecorder') as typeof GestureRecorderModule;
}

/** r13-k3: the backups load the platform's database and file modules – only when the app has started (not in Vitest). */
function backupModule(): typeof BackupServiceModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@/ui/state/backupService') as typeof BackupServiceModule;
}

/**
 * Web: ?seed/?hud/?record einmal anwenden (seedSwitch.ts); das Ergebnis als Toast, Fehler ebenso (kein Boot-Fehlerschirm).
 * Testdaten, die im Web-Export erst nach Rückfrage laden dürfen, gehen an `onPendingSeed` (SeedUrlConfirm).
 */
async function applyBootDevParams(onPendingSeed: (p: DevSeedParams) => void): Promise<void> {
  const store = useAppStore.getState();
  try {
    const outcome = await applyDevParamsOnce(
      readLocationSearch(),
      {
        loadSeed: (p) => useAppStore.getState().loadSeed(p),
        setHud: (on) => useAppStore.getState().updateSettings({ hud: on }),
        setRecorder: (on) => gestureRecorder().setRecorderEnabled(on),
      },
      { dev: __DEV__, hudOn: store.settings.hud },
    );
    if (!outcome) return;
    if (outcome.blocked) {
      store.showToast('URL-Parameter ignoriert: nur in der Entwicklung oder mit eingeschaltetem Perf-HUD');
      return;
    }
    if (outcome.pendingSeed) onPendingSeed(outcome.pendingSeed);
    else if (outcome.seeded) {
      removeSeedFromUrl(); // Neuladen ersetzt den Bestand nicht noch einmal
      store.showToast(`Testdaten geladen (${outcome.seeded})`);
    } else if (outcome.record) store.showToast('Gesten-Recorder an');
  } catch (e) {
    store.showToast(`Testdaten laden fehlgeschlagen: ${errorMessage(e)}`);
  }
}

/** Was nach dem Export feststeht: gesichert (belegt), nicht feststellbar (Download, natives Teilen) oder abgebrochen. */
export type ExportOutcome = 'saved' | 'unknown' | 'cancelled';

/**
 * Beleg aus dem Speicher-Ergebnis: Kein heutiger Ausgang belegt das Sichern. 'downloaded' (Web) entsteht schon beim Anstoßen
 * des Downloads, ein Speichern-Dialog des Browsers kann danach noch abgebrochen werden; 'shared' (nativ) meldet expo-sharing
 * auf iOS und Android bei jedem Schließen des Teilen-Blatts, auch nach Abbruch (platform/files, SaveOutcome). 'saved' bleibt
 * einem echten Beleg vorbehalten (z. B. ein Speichern-Dialog mit Rückmeldung). 'dismissed' entsteht derzeit nicht.
 */
export function exportOutcomeOf(outcome: SaveOutcome): ExportOutcome {
  // ohne default: ein neuer SaveOutcome-Fall muss hier bewusst eingeordnet werden (tsc meldet ihn)
  switch (outcome) {
    case 'downloaded':
    case 'shared':
      return 'unknown';
    case 'dismissed':
      return 'cancelled';
  }
}

/**
 * JSON-Export sichern: im Web als Datei-Download, nativ als Datei über expo-sharing (Plan §4.1 platform/files). Nur
 * 'saved' belegt, dass der Export das Gerät verlassen hat.
 */
export async function saveExportJson(json: string): Promise<ExportOutcome> {
  return exportOutcomeOf(await saveTextFile(`${APP_FILE}-export-${todayLocal(new Date())}.json`, json, MIME.json));
}

/** Meldung nach dem Export; 'unknown' bleibt als ungesichert stehen (Hinweis und „Erst exportieren“ in der Rückfrage). */
export function exportNote(outcome: ExportOutcome): string {
  if (outcome === 'saved') return 'Export gesichert.';
  if (outcome === 'cancelled') return 'Export nicht gesichert (abgebrochen).';
  return Platform.OS === 'web'
    ? 'Download gestartet – bitte prüfen, ob die Datei gespeichert wurde (der Browser meldet das nicht zurück).'
    : 'Teilen geöffnet – bitte prüfen, ob der Export gespeichert wurde (iOS und Android melden das nicht zurück).';
}

/** Bester bisheriger Export-Beleg dieser Fehleranzeige: 'saved' schlägt 'unknown', ein späterer Abbruch nimmt keinen zurück. */
type ExportProof = 'none' | Exclude<ExportOutcome, 'cancelled'>;

/** Zusatz in der Rückfrage vor dem Zurücksetzen. */
const EXPORT_HINT: Record<ExportProof, string> = {
  none: ' Es ist noch kein Export gesichert.',
  unknown: ' Ob der Export gespeichert wurde, ist nicht bestätigt.',
  saved: '',
};

/**
 * „Vorher exportieren“ vor einer Aktion, die den Bestand ersetzt (Testdaten aus der Adresse, Seed-Schalter im Perf-HUD):
 * Export sichern und die Meldung für den Toast liefern (wirft nicht).
 */
export async function exportBeforeReplace(): Promise<string> {
  try {
    return exportNote(await saveExportJson(await useAppStore.getState().exportJson()));
  } catch (e) {
    return `Export nicht möglich: ${errorMessage(e)}`;
  }
}

/**
 * Web-Export: Testdaten aus der Adresse (?seed=…) laden erst nach dieser Rückfrage – ein Link oder Lesezeichen allein
 * ersetzt nie den Bestand (loadSeed leert auch das Undo-Log). Zweite Stufe wie „Testdaten laden“ in den Einstellungen:
 * „Vorher exportieren“, „Ja, ersetzen“, „Abbrechen“. Liegt über der App (Scrim), bis entschieden ist; danach verschwinden
 * die Seed-Parameter aus der Adresse, damit ein Neuladen nicht noch einmal fragt.
 */
function SeedUrlConfirm({ params, onDone }: { params: DevSeedParams; onDone: () => void }) {
  const palette = useTheme().c;
  const [busy, setBusy] = useState(false);
  const query = formatSeedQuery(params);
  const toast = (text: string) => useAppStore.getState().showToast(text);
  const run = (job: () => Promise<void>) => {
    setBusy(true);
    job().finally(() => setBusy(false));
  };
  const doExport = () => run(async () => toast(await exportBeforeReplace()));
  const load = () =>
    run(async () => {
      try {
        // r13-k3: an event backup of the current state first; if it fails nothing is replaced (the address stays: reload asks again)
        const before = await backupModule().backupBefore('vor-testdaten');
        if (!before.ok) {
          toast(`Testdaten nicht geladen – Sicherung vorher nicht möglich: ${before.reason}`);
          onDone();
          return;
        }
        await applySeedSwitch(params, (p) => useAppStore.getState().loadSeed(p));
        removeSeedFromUrl();
        toast(`Testdaten geladen (${query})`);
      } catch (e) {
        toast(`Testdaten laden fehlgeschlagen: ${errorMessage(e)}`); // Adresse bleibt: Neuladen fragt noch einmal
      }
      onDone();
    });
  const cancel = () => {
    removeSeedFromUrl();
    toast('Testdaten nicht geladen');
    onDone();
  };
  const textStyle = { fontFamily: FONT.ui, fontSize: TYPE.body, lineHeight: LINE.body };
  return (
    <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: palette.scrim }}>
      <View
        accessibilityRole="alert"
        style={{
          width: '100%',
          maxWidth: 520,
          gap: 12,
          padding: 16,
          borderRadius: RADIUS.surface,
          borderWidth: 1,
          borderColor: palette.border,
          backgroundColor: palette.surface,
          boxShadow: palette.shadow2,
        }}
      >
        <Text style={[textStyle, { color: palette.ink, fontFamily: FONT.uiSemibold }]}>Testdaten aus der Adresse laden?</Text>
        <Text style={[textStyle, { color: palette.ink2 }]}>
          {seedUrlQuestion(query)}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <BootButton label="Vorher exportieren" palette={palette} onPress={doExport} disabled={busy} />
          <BootButton label="Ja, ersetzen" palette={palette} tone="danger" onPress={load} disabled={busy} />
          <BootButton label="Abbrechen" palette={palette} onPress={cancel} disabled={busy} />
        </View>
      </View>
    </View>
  );
}

function BootButton({ label, onPress, palette, tone, disabled }: { label: string; onPress: () => void; palette: Palette; tone?: 'danger'; disabled?: boolean }) {
  const danger = tone === 'danger';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={{
        paddingHorizontal: 16,
        paddingVertical: 10,
        borderRadius: RADIUS.control,
        borderWidth: 1,
        borderColor: danger ? palette.bad : palette.borderStrong,
        backgroundColor: danger ? palette.badSoft : palette.surface,
      }}
    >
      <Text style={{ color: danger ? palette.bad : palette.ink, fontFamily: FONT.uiSemibold, fontSize: TYPE.body }}>{label}</Text>
    </Pressable>
  );
}

/** r13-s6: the media cleanup runs this long after the data are there (quiet time after the start, the undo log loaded). */
const MEDIA_CLEANUP_DELAY_MS = 20_000;

export function StoreBoot({ children }: { children: ReactNode }) {
  const ready = useAppStore((s) => s.ready);
  const init = useAppStore((s) => s.init);
  const resetAll = useAppStore((s) => s.resetAll);
  const exportJson = useAppStore((s) => s.exportJson);
  const palette = useBootPalette();
  const started = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [exported, setExported] = useState<ExportProof>('none');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [pendingSeed, setPendingSeed] = useState<DevSeedParams | null>(null);
  const hud = useAppStore((s) => s.settings.hud);
  const wheelSnapRead = useWheelSnapPref((s) => s.loaded);
  const cardNotesRead = useCardNotesPref((s) => s.loaded);
  const panelSideRead = usePanelSidePref((s) => s.loaded);
  const panelWidthRead = usePanelWidthPref((s) => s.loaded);
  useDayClock();
  useEffect(() => {
    if (started.current) return; // init ist idempotent, aber auch der Aufruf bleibt einmalig
    started.current = true;
    init().catch((e) => setError(errorMessage(e)));
    // r13-g14: one small read of the flag store beside the start (it waits for the same database; never fails the start)
    void loadWheelSnapPref();
    // r13-g32: and the device's choice „Kurznotizen im Kasterl“ (the same database; never fails the start)
    void loadCardNotesPref();
    // r13-kl1: and the side of the details per view (the same database; never fails the start)
    void loadPanelSidePref();
    // r14-sl1: and the width of the panels and the tray per view and class (the same database; never fails the start)
    void loadPanelWidthPref();
  }, [init]);
  // Messung an, solange der HUD-Schalter an ist (das HUD selbst schaltet beim Montieren ebenfalls, beides idempotent)
  useEffect(() => {
    perfProbe().setPerfEnabled(hud);
  }, [hud]);
  // Erster Render mit Daten: „interaktiv“ im nächsten Frame, dann die Dev-Parameter (einmal je Sitzung)
  const shown = ready && wheelSnapRead && cardNotesRead && panelSideRead && panelWidthRead;
  useEffect(() => {
    if (!shown) return;
    const frame = requestAnimationFrame(() => markColdStart('interactive'));
    // r12s/p13: the data were lifted to a new version this start – once a toast with the backup taken before
    const upgraded = takeUpgradeNotice();
    if (upgraded) useAppStore.getState().showToast(upgradeNoticeText(upgraded));
    void applyBootDevParams(setPendingSeed);
    // r13-s6 requirement 8: the media cleanup once a while after the start (the undo log is loaded by then; never on the first frames)
    const cleanup = setTimeout(() => void cleanupMedia().catch(() => undefined), MEDIA_CLEANUP_DELAY_MS);
    // r13-k3: the daily backup – after the first frame with data and REST_MS without input, in small steps (backupActions.ts)
    const stopBackups = backupModule().backupService().startDaily();
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(cleanup);
      stopBackups();
    };
  }, [shown]);

  if (error) {
    const run = (job: () => Promise<void>) => {
      setBusy(true);
      job().finally(() => setBusy(false));
    };
    const doExport = () =>
      run(async () => {
        let size = '';
        try {
          const json = await exportJson();
          size = ` (${Math.ceil(json.length / 1024)} kB)`; // nativ wird die Datei in den Cache geschrieben und geteilt; die Größe hilft beim Deuten eines Fehlers
          const outcome = await saveExportJson(json);
          if (outcome === 'saved') setExported('saved');
          else if (outcome === 'unknown') setExported((prev) => (prev === 'saved' ? prev : 'unknown'));
          setNote(exportNote(outcome));
        } catch (e) {
          setNote(`Export nicht möglich${size}: ${errorMessage(e)}`);
        }
      });
    const retry = () =>
      run(async () => {
        setNote(null);
        try {
          await init();
          setError(null);
        } catch (e) {
          setError(errorMessage(e));
        }
      });
    const reset = () =>
      run(async () => {
        setConfirmReset(false);
        try {
          await resetAll();
          setError(null);
        } catch (e) {
          setError(errorMessage(e));
        }
      });
    const textStyle = { fontFamily: FONT.ui, fontSize: TYPE.body, lineHeight: LINE.body, textAlign: 'center' as const };
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16, backgroundColor: palette.bg }}>
        <Text style={[textStyle, { color: palette.bad }]}>{`${APP_NAME} konnte den Speicher nicht laden: ${error}`}</Text>
        {confirmReset ? (
          <>
            <Text style={[textStyle, { color: palette.ink }]}>
              {`Alle Daten auf diesem Gerät löschen? Das lässt sich nicht rückgängig machen.${EXPORT_HINT[exported]}`}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
              {exported !== 'saved' ? <BootButton label="Erst exportieren" palette={palette} onPress={doExport} disabled={busy} /> : null}
              <BootButton label="Ja, alles löschen" palette={palette} tone="danger" onPress={reset} disabled={busy} />
              <BootButton label="Abbrechen" palette={palette} onPress={() => setConfirmReset(false)} disabled={busy} />
            </View>
          </>
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
            <BootButton label="Daten exportieren" palette={palette} onPress={doExport} disabled={busy} />
            <BootButton label="Erneut versuchen" palette={palette} onPress={retry} disabled={busy} />
            <BootButton label="Daten zurücksetzen …" palette={palette} tone="danger" onPress={() => setConfirmReset(true)} disabled={busy} />
          </View>
        )}
        {note ? <Text style={[textStyle, { color: palette.muted }]}>{note}</Text> : null}
      </View>
    );
  }
  if (!shown) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.bg }}>
        <Text style={{ color: palette.muted, fontFamily: FONT.mono, fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow }}>{`${APP_NAME} lädt …`}</Text>
      </View>
    );
  }
  return (
    <>
      {children}
      {pendingSeed ? <SeedUrlConfirm params={pendingSeed} onDone={() => setPendingSeed(null)} /> : null}
    </>
  );
}
