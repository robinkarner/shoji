// Einstellungen (Plan §6.5): dieselbe Gliederung wie der Inspector – Kopf auf Papier, Abschnitte mit Eyebrow und Hairline,
// je Zeile Bezeichnung links, Steuerelement rechts (am Handy darunter). Werte mit fester Auswahl als Segmented, Schalter als „Aus | An“.
// Sections: Darstellung, Board, Kalender (with time ranges), Handy, Spalten, Daten, Sync & Geräte (r13-s2: one row with the
// state that leads to the page „Sync & Geräte“).
// Daten: Kalender als .ics (IcsExportRow, §8.4), Sicherung als JSON über platform/files (Web Download, nativ Teilen-Blatt – die
// Beschriftung sagt, was passiert); Testdaten und „Alles löschen“ ersetzen den Bestand und fragen zweistufig an Ort und
// Stelle – jeweils mit „Vorher exportieren“. Testdaten nur in der Entwicklung oder mit Perf-HUD, über den Seed-Schalter, damit
// der Perf-Export den Seed kennt. r13-k3 (Paket K3 on 23b requirement 4): every backup – daily, before an event, before a lift –
// is listed, saved, removed and restored in BackupRows (replacing the minimal rows of r12s/p13); before „Alles löschen“ and
// test data an event backup of the current state (23b requirement 3) – if it fails, the question says why and offers to go on
// without it („Ohne Sicherung …“, like the gate's „Trotzdem öffnen“, ADR 0008).
// r13-s5: „Alles exportieren (ZIP)“ and „Importieren …“ (package, JSON backup, Markdown) with the kind of import and a summary
// live in DataPackageRows; „Sicherung (JSON)“ stays as the export of one file. The import is one undo step (the r13-s1b question
// „Zusammenführen“ / „Ersetzen …“ with sync moved there).
// Sync: SyncSection (§8.2), der Abgleich beim Start läuft am Root (useSyncAutoRun).
// Esc and Android back: useScreenEscape (shared with „Sync & Geräte“).
// Safe-Area: die Route polstert nur oben; Kopf und Inhalt rücken seitlich selbst ein, damit der Papier-Kopf bis an den Rand reicht.
// Esc (Entscheidung D18, Web): schließt nur die oberste Ebene – ein Feld verwirft selbst seinen Entwurf, danach eine offene
// Rückfrage (escapeLayers), sonst geht es zurück. Nach dem Abbrechen einer Rückfrage kehrt der Fokus auf den auslösenden Chip.
// Handy (< 560 px): Zeilen stehen untereinander, Zeitbereiche und Spalten zweizeilig – nichts ragt über den Rand (handy-05).
// r13-g14 (G14-E5): Board › „Mausrad rastet an Wochen ein“ (web only; a key of the flag store, wheelSnapPref.ts – no field in
// Settings, not synced); below the tablet width it folds with the other rows for wide windows (it works from 768 px on).
// r13-g32 (G32-E1): Board › „Kurznotizen im Kasterl“ (the same switch as in the board's menu „Ansicht“; a key of the flag store,
// cardNotesPref.ts – no field in Settings, not synced, not exported); right after „Erledigte ausblenden“, also on the phone (its
// board shows the line too; the phone has no menu „Ansicht“).
// r13-kl1 (KL1-E2, KL1-E4; N125 V481): Darstellung › „Details im Wochenboard“,
// „… im Kalender“, „… auf der Pinnwand“ with „Links | Rechts“ – the same source as the menu „Ansicht“ (panelSidePref.ts, a key of
// the flag store per view – no field in Settings, not synced, not exported); a choice acts in the view without a reload. Also on
// the phone, with the hint that it acts from 768 px on (below, the details are a page).
// r14-gf17 (GF17 requirement 2, Navigation N9): `?abschnitt=spalten` (settingsLink.ts, the column menu's „Spalten verwalten“) opens
// the page scrolled to „Spalten“ – once its place is known, and again while a section above still settles and nobody scrolled.

import { type ErrorBoundaryProps, useLocalSearchParams } from 'expo-router';
import { X } from 'lucide-react-native';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, findNodeHandle, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text } from '@/ui/common/AppText';
import { SCROLL_AREA } from '@/ui/common/scrollArea';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Chip } from '@/ui/common/Chip';
import { IconButton } from '@/ui/common/IconButton';
import { Section } from '@/ui/common/Section';
import { Segmented } from '@/ui/common/Segmented';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { APP_NAME } from '@/core/domain/appName';
import { errorMessage } from '@/core/domain/errors';
import { THEME_CHOICES, THEME_WORDS } from '@/core/domain/themeChoice';
import { DAYPLAN_LIVE } from '@/core/dayplan/stage';
import { phoneLayoutLimits } from '@/core/layout/breakpoints';
import { CARD_NOTES_LABEL } from '@/core/layout/cardNote';
import { PANEL_SIDE_SETTING, panelSidePhoneHint, panelSideSettingViews, phoneLimitWords, SIDE_LABEL } from '@/core/layout/panelSide';
import { jumpEnd, leavesJump } from '@/core/layout/sectionJump';
import { crashProbe } from '@/dev/crashSwitch';
import { applySeedSwitch, DEV_SEED_DEFAULTS } from '@/dev/seedSwitch';
import { fileSaveMode, SAVE_ACTION_LABEL } from '@/platform/files';
import { RouteErrorPage } from '@/ui/app/ErrorPage';
import { HomeScreenTopBand } from '@/ui/app/HomeScreenTop';
import { exportNote, saveExportJson } from '@/ui/app/StoreBoot';
import { ColumnManager } from '@/ui/inspector/ColumnManager';
import { BackupRows } from '@/ui/settings/BackupRows';
import { withoutBackupQuestion } from '@/ui/settings/backupText';
import { DataPackageRows } from '@/ui/settings/DataPackageRows';
import { DeviceLogRows } from '@/ui/settings/DeviceLogRows';
import { TimeRangeEditor } from '@/ui/inspector/TimeRangeEditor';
import { useEscapeLayer } from '@/ui/settings/escapeLayers';
import { IcsExportRow, SETTINGS_STACK_BELOW } from '@/ui/settings/IcsExportRow';
import { SyncSection } from '@/ui/settings/SyncSection';
import { SETTINGS_SECTIONS } from '@/ui/settings/settingsLink';
import { closeScreen, useScreenEscape } from '@/ui/settings/useScreenEscape';
import { useAppStore } from '@/ui/state/appStore';
import { backupBefore } from '@/ui/state/backupService';
import { setCardNotesPref, useCardNotesPref } from '@/ui/state/cardNotesPref';
import { setPanelSide, usePanelSidePref } from '@/ui/state/panelSidePref';
import { setWheelSnapPref, useWheelSnapPref } from '@/ui/state/wheelSnapPref';
import { FONT, ICS_COLOR_NAMES, LINE, RADIUS, TRACKING, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

/** Zeile: Bezeichnung (+ Hinweis) links, Steuerelement rechts; unter 560 px untereinander. */
function Row({ theme, label, hint, stacked, children }: { theme: Theme; label: string; hint?: string; stacked: boolean; children: ReactNode }) {
  return (
    <View style={[styles.row, stacked && styles.rowStacked]}>
      <View style={styles.rowText}>
        <Text style={[styles.rowLabel, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>{label}</Text>
        {hint ? <Text style={[styles.rowHint, { fontFamily: FONT.ui, color: theme.c.muted }]}>{hint}</Text> : null}
      </View>
      <View style={[styles.rowControl, stacked && styles.rowControlStacked]}>{children}</View>
    </View>
  );
}

const ON_OFF = [
  { value: 'off', label: 'Aus' },
  { value: 'on', label: 'An' },
] as const;

/** r13-kl1: the two sides of the details, in the order they stand. */
const SIDES = [
  { value: 'left', label: SIDE_LABEL.left },
  { value: 'right', label: SIDE_LABEL.right },
] as const;

/** Segmente mit Vorlese-Namen, der die Einstellung nennt („Raster: 15 Minuten“) – sonst hört man nur „15“. */
function named<const T extends string>(setting: string, options: readonly { value: T; label: string }[], unit?: string) {
  return options.map((o) => ({ ...o, accessibilityLabel: `${setting}: ${o.label}${unit ? ` ${unit}` : ''}` }));
}

/** Hell oder dunkel: the core's words and accessibility names (r14-fs requirement 2). */
const THEME_SEGMENTS = THEME_CHOICES.map((value) => ({ value, label: THEME_WORDS[value].label, accessibilityLabel: THEME_WORDS[value].a11y }));

/** Speichern-Aktion dieser Plattform: „Herunterladen“ (Web) bzw. „Teilen“ (nativ, Teilen-Blatt). */
const SAVE_LABEL = SAVE_ACTION_LABEL[fileSaveMode];
/** r13-g14: the rows that work from the tablet width on (the mouse wheel's snap only in the web). */
const WIDE_ROWS = Platform.OS === 'web' ? 'Unterspalten, Standardbreite und Mausrad' : 'Unterspalten und Standardbreite';
const SEED_SIZE = `${DEV_SEED_DEFAULTS.weeks} Wochen × ${DEV_SEED_DEFAULTS.cols} Spalten × ${DEV_SEED_DEFAULTS.perCell} je Zelle`;

/**
 * Laufende Rückfrage im Abschnitt Daten: was den Bestand ersetzt, fragt erst nach (wie „Alles löschen“). r13-k3: `backupFailed` =
 * the event backup before failed – the question then says why and offers to go on without.
 */
type Confirm = { kind: 'reset' | 'seed'; backupFailed?: string };

function confirmText(c: Confirm): string {
  if (c.backupFailed) return withoutBackupQuestion(c.backupFailed);
  if (c.kind === 'reset') return 'Wirklich alles löschen?';
  return 'Ersetzt alle Daten durch Testdaten';
}

/** r13-k3: the event backup before each action (backups.ts BackupEvent). */
const EVENT_OF = { reset: 'vor-loeschen', seed: 'vor-testdaten' } as const;

// Bestätigung wie in StoreBoot und im HUD: wer den Bestand ersetzt, sagt „Ja, ersetzen“; Löschen bleibt „Ja, löschen“
/** Web: the section „Spalten“ (tests: where the jump of „Spalten verwalten“ lands, r14-gf17). */
const COLUMNS_MARK = (Platform.OS === 'web' ? { dataSet: { settingssection: SETTINGS_SECTIONS.columns } } : {}) as object;
/** Web: die Rückfrage per Skript fokussierbar (tabIndex −1), damit Tastatur und Screenreader auf ihr weitermachen. */
const CONFIRM_FOCUSABLE = (Platform.OS === 'web' ? { tabIndex: -1 } : {}) as object;

const CONFIRM_LABEL: Record<Confirm['kind'], string> = {
  reset: 'Ja, löschen',
  seed: 'Ja, ersetzen',
};
/** r13-k3: the same action when the backup before failed. */
const WITHOUT_LABEL: Record<Confirm['kind'], string> = { reset: 'Ohne Sicherung löschen', seed: 'Ohne Sicherung ersetzen' };
const FAIL_LABEL: Record<Confirm['kind'], string> = { reset: 'Löschen', seed: 'Testdaten laden' };
const DONE_TOAST: Record<Confirm['kind'], string> = {
  reset: 'Alle Daten gelöscht',
  seed: 'Testdaten geladen',
};

/** Fokus auf eine Taste setzen (Web: DOM-Fokus, nativ: Bedienhilfen-Fokus). */
function focusNode(node: View | null) {
  if (!node) return;
  if (Platform.OS === 'web') (node as unknown as { focus?: () => void }).focus?.();
  else {
    const tag = findNodeHandle(node);
    if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
  }
}

/**
 * r14-gf17 (requirement 2): the jump to a section – the scroll view's ref, the layouts of the sheet and of the section's wrapper
 * (their sum is the section's place in the scroll content) and the scroll offset. It scrolls once both are known and again while
 * the page still settles (a section moves, the content grows: a jump that the content's end held short goes on) – until a scroll
 * leaves the jump's place (the person's own), not counting an offset the content's end clamped.
 */
function useSectionJump(wanted: boolean) {
  const scrollRef = useRef<ScrollView>(null);
  const place = useRef<{ sheet: number | null; section: number | null; target: number | null; reached: number | null; content: number | null; view: number | null; moved: boolean }>({
    sheet: null,
    section: null,
    target: null,
    reached: null,
    content: null,
    view: null,
    moved: false,
  });
  const go = () => {
    const p = place.current;
    if (!wanted || p.moved || p.sheet === null || p.section === null) return;
    p.target = Math.max(0, p.sheet + p.section);
    // Nacharbeit Abnahme Los 1.0.1: where this jump ends with the sizes known now – its own scroll event may come after the
    // content grew, and must not count as the person's (leavesJump)
    p.reached = jumpEnd(p.target, p.content, p.view);
    scrollRef.current?.scrollTo({ y: p.target, animated: false });
  };
  return {
    scrollRef,
    onSheetLayout: (e: LayoutChangeEvent) => {
      place.current.sheet = e.nativeEvent.layout.y;
      go();
    },
    onSectionLayout: (e: LayoutChangeEvent) => {
      place.current.section = e.nativeEvent.layout.y;
      go();
    },
    onLayout: (e: LayoutChangeEvent) => {
      place.current.view = e.nativeEvent.layout.height;
      go();
    },
    onContentSizeChange: (_w: number, h: number) => {
      place.current.content = h;
      go();
    },
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const p = place.current;
      if (p.target === null) return;
      const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
      if (leavesJump({ offset: contentOffset.y, target: p.target, reached: p.reached, contentHeight: contentSize.height, viewHeight: layoutMeasurement.height })) p.moved = true;
    },
  };
}

/** r14-gf14 (requirement 3): a failure while drawing shows the error page instead of ending the app. */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <RouteErrorPage {...props} where="Einstellungen" onClose={closeScreen} />;
}

export default function SettingsScreen() {
  crashProbe('einstellungen');
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const stacked = width < SETTINGS_STACK_BELOW;
  // r13-g10 (R13-K5-D9): below the tablet width first what works on the phone – „Handy“ right under „Darstellung“, the board's
  // rows for wide windows (sub-columns, standard width) folded with the hint that they work from the tablet width on; r14-fo (E11):
  // in the phone's operation, also across below 500 px high
  const phone = usePhoneLayout();
  // R14-FO-B3/G5: the hints name the limit this window falls under (across: the height, not the width)
  const limits = phoneLayoutLimits(width, height);
  const [wideRowsOpen, setWideRowsOpen] = useState(false);
  const settings = useAppStore((s) => s.settings);
  const wheelSnap = useWheelSnapPref((s) => s.on);
  const cardNotes = useCardNotesPref((s) => s.on);
  const panelSides = usePanelSidePref((s) => s.sides);
  const update = useAppStore((s) => s.updateSettings);
  const loadSeed = useAppStore((s) => s.loadSeed);
  const resetAll = useAppStore((s) => s.resetAll);
  const exportJson = useAppStore((s) => s.exportJson);
  const showToast = useAppStore((s) => s.showToast);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [running, setRunning] = useState(false);
  // Esc (D18): the top layer first, else back – shared with „Sync & Geräte“ (useScreenEscape)
  useScreenEscape();
  const jump = useSectionJump(useLocalSearchParams<{ abschnitt?: string }>().abschnitt === SETTINGS_SECTIONS.columns);
  // Auslösende Chips der Rückfrage: nach „Abbrechen“ bzw. Esc kehrt der Fokus dorthin zurück (D18)
  const resetRef = useRef<View>(null);
  const seedRef = useRef<View>(null);
  const refocusKind = useRef<Confirm['kind'] | null>(null);
  const cancelConfirm = () => {
    refocusKind.current = confirm?.kind ?? null;
    setConfirm(null);
  };
  useEscapeLayer(confirm !== null, cancelConfirm);
  useEffect(() => {
    if (confirm || !refocusKind.current) return;
    const kind = refocusKind.current;
    refocusKind.current = null;
    focusNode((kind === 'reset' ? resetRef : seedRef).current);
  }, [confirm]);
  // Die Rückfrage ersetzt den gedrückten Knopf: Fokus und Ansage wandern auf sie, sonst landet die Tastatur auf body
  // und Screenreader erfahren nichts von der Rückfrage (WCAG 4.1.3)
  const confirmRef = useRef<View>(null);
  useEffect(() => {
    if (!confirm || !confirmRef.current) return;
    if (Platform.OS === 'web') (confirmRef.current as unknown as { focus?: () => void }).focus?.();
    else {
      const tag = findNodeHandle(confirmRef.current);
      if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
    }
  }, [confirm]);
  // Testdaten ersetzen den Bestand – nur in der Entwicklung oder bewusst mit eingeschaltetem Perf-HUD sichtbar
  const showSeed = __DEV__ || settings.hud;

  // Export (Plan §3.1/§4.1): Web als Download, nativ über das Teilen-Blatt; die Meldung sagt, was feststeht
  const doExport = async () => {
    try {
      // exportNote (StoreBoot) sagt plattformgerecht, was feststeht: Web-Download und Teilen-Blatt melden kein Speichern zurück
      showToast(exportNote(await saveExportJson(await exportJson())));
    } catch (e) {
      showToast(`Export fehlgeschlagen: ${errorMessage(e)}`);
    }
  };

  const runConfirmed = async (c: Confirm) => {
    if (running) return;
    setRunning(true);
    try {
      // r13-k3: first an event backup of the current state (unless the user goes on without, after it failed)
      if (!c.backupFailed) {
        const before = await backupBefore(EVENT_OF[c.kind]);
        if (!before.ok) {
          setConfirm({ ...c, backupFailed: before.reason });
          return;
        }
      }
      setConfirm(null);
      if (c.kind === 'reset') await resetAll();
      // über den Seed-Schalter (wie Perf-HUD und Adresse): er merkt sich die Parameter für die Export-Meta des Perf-Exports
      else await applySeedSwitch(DEV_SEED_DEFAULTS, (p) => loadSeed(p));
      showToast(DONE_TOAST[c.kind]);
    } catch (e) {
      showToast(`${FAIL_LABEL[c.kind]} fehlgeschlagen: ${errorMessage(e)}`);
    } finally {
      setRunning(false);
    }
  };

  const onOff = (v: boolean) => (v ? 'on' : 'off');

  const handySection = (
    <Section theme={theme} title="Handy">
      <Row theme={theme} label="Wochenkante" hint="Welche Kante beim Ziehen in die nächste Woche blättert" stacked={stacked}>
        <Segmented
          theme={theme}
          value={settings.weekEdgeDirection}
          options={named('Wochenkante', [
            { value: 'rightIsNext', label: 'Rechts' },
            { value: 'leftIsNext', label: 'Links' },
          ])}
          onChange={(v) => void update({ weekEdgeDirection: v })}
        />
      </Row>
    </Section>
  );

  return (
    <View style={{ flex: 1, backgroundColor: theme.c.bg, paddingTop: insets.top }}>
      {/* N422: in a web app on Apple's home screen the band above the head takes its tone (as ViewShell does with its bar) */}
      <HomeScreenTopBand height={insets.top} color={theme.c.surface2} />
      <View style={[styles.head, { borderBottomColor: theme.c.border, backgroundColor: theme.c.surface2, paddingLeft: 16 + insets.left, paddingRight: 8 + insets.right }]}>
        <Text style={[styles.title, { fontFamily: FONT.display, color: theme.c.ink }]}>Einstellungen</Text>
        <View style={{ flex: 1 }} />
        <IconButton onPress={closeScreen} label="Schließen" theme={theme}>
          {(c) => <X size={20} color={c} />}
        </IconButton>
      </View>
      {/* Tastatur (Zeitbereich-, Spaltennamen): iOS rückt den Inhalt selbst ein und schließt beim Ziehen; Tipps auf Chips gehen durch */}
      <ScrollView
        {...SCROLL_AREA}
        ref={jump.scrollRef}
        onScroll={jump.onScroll}
        onLayout={jump.onLayout}
        onContentSizeChange={jump.onContentSizeChange}
        scrollEventThrottle={64}
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'none'}
        contentContainerStyle={{ paddingLeft: insets.left, paddingRight: insets.right, paddingBottom: insets.bottom }}
      >
        <View style={styles.content}>
          <View onLayout={jump.onSheetLayout} style={[styles.sheet, { backgroundColor: theme.c.surface, borderColor: theme.c.border }]}>
            <Section theme={theme} title="Darstellung" first>
              {/* the same words as the account menu (r14-fs requirement 2, core/domain/themeChoice): Wie das Gerät | Hell | Dunkel,
                  for screen readers „Darstellung: …“; the choice is the device's own (DEVICE_LOCAL_SETTINGS) */}
              <Row theme={theme} label="Hell oder dunkel" hint="Gilt nur auf diesem Gerät" stacked={stacked}>
                <Segmented theme={theme} value={settings.theme} options={THEME_SEGMENTS} onChange={(v) => void update({ theme: v })} />
              </Row>
              <Row theme={theme} label="Dichte" hint="Auto: kompakt mit Maus ab 1024 px" stacked={stacked}>
                <Segmented
                  theme={theme}
                  value={settings.density}
                  options={named('Dichte', [
                    { value: 'auto', label: 'Auto' },
                    { value: 'comfortable', label: 'Komfortabel' },
                    { value: 'compact', label: 'Kompakt' },
                  ])}
                  onChange={(v) => void update({ density: v })}
                />
              </Row>
              {/* r13-kl1: the side of the details per view (KL1-E2); below 768 px they are a page (KL1-E4); r14-tp2 (TP-E2): the day plan's only while it is live */}
              {panelSideSettingViews(DAYPLAN_LIVE).map((view) => (
                <Row key={view} theme={theme} label={PANEL_SIDE_SETTING[view]} hint={phone ? panelSidePhoneHint(limits) : undefined} stacked={stacked}>
                  <Segmented theme={theme} value={panelSides[view]} options={named(PANEL_SIDE_SETTING[view], SIDES)} onChange={(v) => setPanelSide(view, v)} />
                </Row>
              ))}
            </Section>

            {phone ? handySection : null}

            <Section theme={theme} title="Board">
              <Row theme={theme} label="Erledigte ausblenden" stacked={stacked}>
                <Segmented theme={theme} value={onOff(settings.hideDone)} options={named('Erledigte ausblenden', ON_OFF)} onChange={(v) => void update({ hideDone: v === 'on' })} />
              </Row>
              <Row theme={theme} label={CARD_NOTES_LABEL} hint="Eine Zeile der Notiz unter dem Titel statt des Zeichens" stacked={stacked}>
                <Segmented theme={theme} value={onOff(cardNotes)} options={named(CARD_NOTES_LABEL, ON_OFF)} onChange={(v) => setCardNotesPref(v === 'on')} />
              </Row>
              {phone ? (
                <Row theme={theme} label="Breite Fenster" hint={`${WIDE_ROWS} – wirkt ab ${phoneLimitWords(limits, 'Tablet-Breite')}`} stacked={stacked}>
                  <Chip
                    label={wideRowsOpen ? 'Ausblenden' : 'Zeigen'}
                    theme={theme}
                    reserve={[
                      { text: 'Zeigen', glyph: false },
                      { text: 'Ausblenden', glyph: false },
                    ]}
                    accessibilityLabel={`${WIDE_ROWS} ${wideRowsOpen ? 'ausblenden' : 'zeigen'}`}
                    onPress={() => setWideRowsOpen((o) => !o)}
                  />
                </Row>
              ) : null}
              {phone && !wideRowsOpen ? null : (
                <>
                  <Row theme={theme} label="Unterspalten" hint="Elemente nebeneinander in breiten Spalten" stacked={stacked}>
                    <Segmented
                      theme={theme}
                      value={String(settings.maxSubColumns) as '2' | '3'}
                      options={named('Unterspalten', [
                        { value: '2', label: '2' },
                        { value: '3', label: '3' },
                      ])}
                      onChange={(v) => void update({ maxSubColumns: v === '3' ? 3 : 2 })}
                    />
                  </Row>
                  <Row theme={theme} label="Standardbreite" hint="Spaltenbreite in px; bei viel Platz werden Spalten breiter, höchstens doppelt so breit" stacked={stacked}>
                    <Segmented
                      theme={theme}
                      value={String(settings.stdColumnWidth)}
                      options={named(
                        'Standardbreite',
                        ['320', '400', '480', '560', '640'].map((v) => ({ value: v, label: v })),
                        'Pixel',
                      )}
                      onChange={(v) => void update({ stdColumnWidth: Number(v) })}
                    />
                  </Row>
                  {Platform.OS === 'web' ? (
                    <Row theme={theme} label="Mausrad rastet an Wochen ein" hint="Nach dem Scrollen mit dem Mausrad an die nächste Wochengrenze" stacked={stacked}>
                      <Segmented theme={theme} value={onOff(wheelSnap)} options={named('Mausrad rastet an Wochen ein', ON_OFF)} onChange={(v) => setWheelSnapPref(v === 'on')} />
                    </Row>
                  ) : null}
                </>
              )}
            </Section>

            <Section theme={theme} title="Kalender">
              <Row theme={theme} label="Ansicht" stacked={stacked}>
                <Segmented
                  theme={theme}
                  value={settings.timeRangesEnabled ? 'ranges' : 'hours'}
                  options={named('Kalender-Ansicht', [
                    { value: 'ranges', label: 'Zeitbereiche' },
                    { value: 'hours', label: 'Stunden' },
                  ])}
                  onChange={(v) => void update({ timeRangesEnabled: v === 'ranges' })}
                />
              </Row>
              <Row theme={theme} label="Raster" hint="Einrasten beim Ziehen in Minuten" stacked={stacked}>
                <Segmented
                  theme={theme}
                  value={String(settings.snapMinutes) as '5' | '10' | '15' | '30'}
                  options={named(
                    'Raster',
                    (['5', '10', '15', '30'] as const).map((v) => ({ value: v, label: v })),
                    'Minuten',
                  )}
                  onChange={(v) => void update({ snapMinutes: Number(v) as 5 | 10 | 15 | 30 })}
                />
              </Row>
              <Row theme={theme} label="Standarddauer" hint="Neue Termine aus der Ablage, Minuten" stacked={stacked}>
                <Segmented
                  theme={theme}
                  value={String(settings.defaultDurationMin)}
                  options={named(
                    'Standarddauer',
                    ['30', '60', '90', '120'].map((v) => ({ value: v, label: v })),
                    'Minuten',
                  )}
                  onChange={(v) => void update({ defaultDurationMin: Number(v) })}
                />
              </Row>
              {/* Der Zoom im Kalender (Strg+Rad, Pinch) rastet in 4-px-Schritten – die Zeile nennt den aktuellen Wert, auch wenn kein Segment passt */}
              <Row theme={theme} label="Stundenhöhe" hint={`Pixel je Stunde im Stundenraster · jetzt ${settings.hourHeightPx} px (Strg+Rad bzw. zwei Finger im Kalender)`} stacked={stacked}>
                <Segmented
                  theme={theme}
                  value={String(settings.hourHeightPx)}
                  options={named(
                    'Stundenhöhe',
                    ['48', '64', '80', '96'].map((v) => ({ value: v, label: v })),
                    'Pixel',
                  )}
                  onChange={(v) => void update({ hourHeightPx: Number(v) })}
                />
              </Row>
              <Row theme={theme} label="Ausgeblendete Spalten zeigen" hint="Elemente ausgeblendeter Spalten im Kalender" stacked={stacked}>
                <Segmented theme={theme} value={onOff(settings.showHiddenInCalendar)} options={named('Ausgeblendete Spalten zeigen', ON_OFF)} onChange={(v) => void update({ showHiddenInCalendar: v === 'on' })} />
              </Row>
            </Section>

            <Section theme={theme} title="Zeitbereiche">
              <TimeRangeEditor stacked={stacked} />
            </Section>

            {phone ? null : handySection}

            <View onLayout={jump.onSectionLayout} {...COLUMNS_MARK}>
              <Section theme={theme} title="Spalten">
                <ColumnManager stacked={stacked} />
              </Section>
            </View>

            <Section theme={theme} title="Daten">
              {/* Spaltenfarben als CSS-Namen für COLOR (Konzept §14) – die Zuordnung steht in tokens.ts */}
              <IcsExportRow stacked={stacked} colorOf={(c) => ICS_COLOR_NAMES[c.colorKey]} />
              {/* r13-s5: the package (ZIP) and the one import for ZIP, JSON and Markdown */}
              <DataPackageRows stacked={stacked} />
              <Row theme={theme} label="Sicherung (JSON)" hint={`Alles in einer Datei für ${APP_NAME} – einspielen über „Importieren …“`} stacked={stacked}>
                <Chip label={SAVE_LABEL} theme={theme} onPress={() => void doExport()} accessibilityLabel={`Sicherung als JSON: ${SAVE_LABEL}`} />
              </Row>
              {/* r13-k3: daily backups, backups before events and before a lift – list, „Jetzt sichern“, restore */}
              <BackupRows stacked={stacked} />
              {showSeed ? (
                <Row theme={theme} label="Testdaten" hint={`${SEED_SIZE} – ersetzt den Bestand`} stacked={stacked}>
                  <Chip ref={seedRef} label="Laden" theme={theme} onPress={() => setConfirm({ kind: 'seed' })} accessibilityLabel="Testdaten laden" />
                </Row>
              ) : null}
              <Row theme={theme} label="Messanzeige" hint="Messwerte beim Ziehen, nur auf diesem Gerät" stacked={stacked}>
                <Chip label="Perf-HUD" theme={theme} toggle active={settings.hud} onPress={() => void update({ hud: !settings.hud })} />
              </Row>
              {/* Rückfrage an Ort und Stelle: Testdaten und Alles löschen ersetzen den Bestand – vorher exportieren bleibt einen Tipp entfernt */}
              {confirm ? (
                <View
                  ref={confirmRef}
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                  {...CONFIRM_FOCUSABLE}
                  style={[styles.confirm, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}
                >
                  <Text style={[styles.confirmText, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>{confirmText(confirm)}</Text>
                  <View style={styles.chips}>
                    <Chip label="Vorher exportieren" theme={theme} onPress={() => void doExport()} />
                    <Chip label={confirm.backupFailed ? WITHOUT_LABEL[confirm.kind] : CONFIRM_LABEL[confirm.kind]} theme={theme} tone="danger" disabled={running} onPress={() => void runConfirmed(confirm)} />
                    <Chip label="Abbrechen" theme={theme} onPress={cancelConfirm} />
                  </View>
                </View>
              ) : (
                <Row theme={theme} label="Alles löschen" hint="Auch die Einstellungen – danach gilt der Grundzustand" stacked={stacked}>
                  <Chip ref={resetRef} label="Löschen" theme={theme} tone="danger" onPress={() => setConfirm({ kind: 'reset' })} accessibilityLabel="Alles löschen" />
                </Row>
              )}
            </Section>

            <SyncSection stacked={stacked} />

            {/* r14-gl5 (requirement 5, G-E13): the device log at the very bottom – memory only, until the restart */}
            <DeviceLogRows stacked={stacked} />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { minHeight: 56, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1 },
  title: { fontSize: TYPE.h3, lineHeight: LINE.h3, letterSpacing: TRACKING.display },
  content: { padding: 16, paddingBottom: 48, maxWidth: 760, width: '100%', alignSelf: 'center' },
  // ein Blatt wie der Inspector: Fläche mit Hairline, Abschnitte darin
  sheet: { borderWidth: 1, borderRadius: RADIUS.surface, paddingHorizontal: 16, paddingVertical: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 40 },
  rowStacked: { flexDirection: 'column', alignItems: 'stretch', gap: 6, paddingVertical: 4 },
  rowText: { flex: 1, minWidth: 0 },
  rowLabel: { fontSize: TYPE.cardTitle, lineHeight: LINE.cardTitle },
  rowHint: { fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow, marginTop: 1 },
  rowControl: { flexShrink: 0, alignItems: 'flex-end' },
  rowControlStacked: { alignItems: 'flex-start' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  // Rückfrage als eingelassener Block wie die Wahl im Sync-Abschnitt (Papier, Hairline)
  confirm: { borderWidth: 1, borderRadius: RADIUS.surface, padding: 12, gap: 10 },
  confirmText: { fontSize: TYPE.body, lineHeight: LINE.body },
});
