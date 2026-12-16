// Perf-HUD (Plan §10.1, §10.2; Befunde framelogger-drop-semantik, perfhud-120hz-budget, worklet-arbeitszeit-p95,
// start-latenz-und-zielwechsel, render-zaehler, views-zaehler, kaltstart-und-ladezeit, db-schreibzeit-drop,
// hud-export-und-meta, perfhud-export-expo-go, hud-anzeige-histogramm, tuning-regler, url-parameter-seedswitch).
//
// Messen: EIN Frame-Callback ruft je Frame probeFrame (perfProbe.ts) – fester Puffer im UI-Thread, keine Array-Kopie je
// Frame. Die Messung läuft vom Lift bis die Drop-/Cancel-Feder ausgelaufen ist (Phase wieder idle); gerechnet wird in
// perfStats.ts. Das HUD rendert nur, wenn eine Messung fertig ist oder jemand es bedient – nie je Frame.
// Zeile: formatHudLine(letzte Messung). Das Präfix „Frames N · Drops D (x %) · Folge L · p95 P ms · max M ms“ liest
// tests/web/perf.spec.ts (getByText /^(HUD: Kasterl ziehen|Frames \d+ · Drops)/); „Drops“ = verpasste VSyncs.
// Tipp auf die Zeile = Export (wie bisher, die Spec klickt dort): buildExport → tests/perf/<gerät>-<datum>.json, im Web als
// Download, nativ über das Teilen-Blatt (auch Expo Go; „zum Teilen übergeben“, ein Abbruch kommt nicht zurück). Der kleine
// Pfeil daneben klappt die Details auf: Drop-Histogramm, Worklet p50/p95/max, Start-Latenz, Zielwechsel → Nachbarn, Renders
// je Komponente, Views, DB-Zeit, Kaltstart, Gruppen je Geste mit Gate-A-Haken, Tuning-Regler, Gesten-Recorder und
// Seed-Schalter (zweistufig).
// Lage: unter der Safe-Area (Dynamic Island, Notch), im Web wie bisher 60 px vom oberen Rand.

import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { Dimensions, Platform, Pressable, type PressableStateCallbackType, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { type FrameInfo, getStaticFeatureFlag, useFrameCallback } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorMessage } from '@/core/domain/errors';
import { todayLocal } from '@/core/domain/isoWeek';
import { topbarHeight } from '@/core/layout/topbarFit';
import { MIME, saveTextFile } from '@/platform/files';
import { exportBeforeReplace } from '@/ui/app/StoreBoot';
import { backupBefore } from '@/ui/state/backupService';
import { Chip } from '@/ui/common/Chip';
import { isTouchPointer } from '@/ui/common/IconButton';
import { Segmented } from '@/ui/common/Segmented';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';
import { PHASE_IDLE, useDragShared } from '@/ui/drag/DragContext';
import { useAppStore } from '@/ui/state/appStore';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

import { exposeDocProbe } from './docProbe';
import { getLastRecording, getRecordings, isRecorderEnabled, recordingFile, setRecorderEnabled } from './gestureRecorder';
import { coldStartReport, getLastSample, getSamples, probeFrame, resetProbe, setPerfEnabled, subscribeProbe } from './perfProbe';
import {
  buildExport,
  coldStartRows,
  detectBuildKind,
  deviceLabel,
  formatGroupLine,
  formatHudLine,
  formatRenders,
  GATE_A,
  gateOk,
  groupSamples,
  histogramRows,
  hudDetailRows,
  PERF_HUD_EMPTY,
  PERF_NO_RECORDING,
  perfFileName,
  type DeviceInfo,
  type HudRow,
  type PerfExportMeta,
  type PerfSampleV2,
} from './perfStats';
import { mountedSnapshot } from './renderProbe';
import { applySeedSwitch, clampSeedParams, DEV_SEED_DEFAULTS, DEV_SEED_PRESETS, type DevSeedParams, exportSeedQuery, formatSeedQuery, seedSwitchQuestion } from './seedSwitch';
import { getTuning, resetTuning, setTuning, stepTuning, TUNING_KEYS, TUNING_RANGES, tuningDiff, type TuningKey, type TuningValues, useTuning } from './tuning';

/** Hinweis vor der ersten Messung – tests/web/perf.spec.ts wartet auf „HUD: Element ziehen“ (r14-bg, E31: vorher „Kasterl“). */
const HINT = 'HUD: Element ziehen, dann erscheinen Zahlen · Tap = Export';
/**
 * Under the safe area right below the topbar (r13-gk3, SPEZ N187 §2.2: 57 px with its hairline, 61 at the touch from 768 px;
 * core/layout/topbarFit topbarHeight).
 */
const hudTop = (touch: boolean, phone: boolean) => topbarHeight(touch, phone);
const PANEL_MAX_W = 400;

type HoverState = PressableStateCallbackType & { hovered?: boolean };

function showToast(text: string): void {
  useAppStore.getState().showToast(text);
}

/** Gerät, Build-Art, Flags, Bildrate, Seed, Tuning, Kaltstart (Befunde hud-export-und-meta, perfhud-export-expo-go). */
function exportMeta(last: PerfSampleV2 | null): PerfExportMeta {
  const userAgent = typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string' ? navigator.userAgent : undefined;
  const device = deviceLabel({
    platform: Platform.OS,
    version: Platform.Version,
    constants: (Platform as { constants?: unknown }).constants as DeviceInfo['constants'],
    userAgent,
    viewport: Platform.OS === 'web' && typeof window !== 'undefined' ? { width: window.innerWidth, height: window.innerHeight } : undefined,
  });
  // executionEnvironment 'storeClient' heißt Expo Go ODER Dev-Client – nur isRunningInExpoGo() trennt die beiden
  const expoGo = Platform.OS !== 'web' && isRunningInExpoGo();
  const build = detectBuildKind(Platform.OS, expoGo ? 'storeClient' : undefined, __DEV__);
  const flag = Platform.OS === 'ios' ? 'IOS_SYNCHRONOUSLY_UPDATE_UI_PROPS' : 'ANDROID_SYNCHRONOUSLY_UPDATE_UI_PROPS';
  const win = Dimensions.get('window');
  const meta: PerfExportMeta = {
    device,
    platform: Platform.OS,
    os: Platform.OS === 'web' ? (userAgent ?? '') : String(Platform.Version),
    build,
    dev: __DEV__,
    // Reanimated-Flags wirken nur in eigenen Builds; Expo Go und das Web haben sie nie
    reanimatedFlags: (build === 'dev-build' || build === 'release') && getStaticFeatureFlag(flag),
    hz: last?.hz ?? 60,
    items: Object.keys(useAppStore.getState().items).length,
    date: new Date().toISOString(),
    appVersion: Constants.expoConfig?.version ?? 'unbekannt',
    executionEnvironment: String(Constants.executionEnvironment),
    expoGo,
    window: { width: Math.round(win.width), height: Math.round(win.height) },
    tuning: { ...getTuning() },
    coldStart: coldStartReport(),
  };
  // settings.seedQuery (gerätelokal, überlebt den Neustart der Kaltstart-Messung; null nach „Alles löschen“/Import = kein Seed)
  const seed = exportSeedQuery(useAppStore.getState().settings);
  if (seed) meta.seed = seed;
  return meta;
}

/**
 * Alle Messungen als JSON sichern: Web-Download (synchron im Tipp, sonst blockt der Browser), nativ Teilen-Blatt. Nativ
 * heißt 'shared' nur „Teilen-Blatt war offen“ (expo-sharing meldet keinen Abbruch) – der Toast sagt darum „übergeben“.
 */
function exportPerf(): void {
  const samples = getSamples();
  const meta = exportMeta(getLastSample());
  const name = perfFileName(meta.device, todayLocal(new Date()));
  saveTextFile(name, JSON.stringify(buildExport(meta, samples), null, 2), MIME.json).then(
    (outcome) => {
      // Web: der Download zeigt sich selbst – kein Toast, der im nächsten Messfenster abgebaut würde
      if (Platform.OS !== 'web') {
        showToast(outcome === 'dismissed' ? 'Perf-Export abgebrochen' : `Perf-Export zum Teilen übergeben: ${samples.length} Messungen (${name})`);
      }
    },
    (e) => showToast(`Perf-Export fehlgeschlagen: ${errorMessage(e)}`),
  );
}

export function PerfHud() {
  const d = useDragShared();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  // r14-fo (E11): below the phone's bar (also across below 500 px high)
  const phone = usePhoneLayout();
  const [open, setOpen] = useState(false);
  const [, force] = useState(0);

  useEffect(() => {
    setPerfEnabled(true);
    exposeDocProbe(true); // the document core's measuring access (r12c/p15b, tests/perf/tools/dokumente.cjs)
    return () => {
      setPerfEnabled(false);
      exposeDocProbe(false);
    };
  }, []);
  useEffect(() => subscribeProbe(() => force((n) => n + 1)), []);

  // Stabile Identität: useFrameCallback meldet einen neuen Callback ab und wieder an (Effekt auf [callback, autostart]);
  // der erste Frame danach liefert null und fehlte der laufenden Messung. Das HUD rendert auch während einer Messung
  // (nachgereichte DB-Zeit, Bedienung, Sicherheitsnetz beim Lift) – der Callback bleibt dabei derselbe.
  const onFrame = useCallback(
    (frame: FrameInfo) => {
      'worklet';
      probeFrame(frame.timeSincePreviousFrame ?? 0, d.phase.value === PHASE_IDLE);
    },
    [d],
  );
  useFrameCallback(onFrame, true);

  const last = getLastSample();
  const top = insets.top + hudTop(isTouchPointer(), phone);
  const left = insets.left + 12;
  const maxWidth = Math.max(160, width - left - insets.right - 12);
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <View style={[styles.wrap, { top, left, maxWidth }]}>
      <View style={styles.head}>
        <Pressable
          onPress={exportPerf}
          accessibilityRole="button"
          accessibilityHint="Exportiert alle Messungen als JSON"
          style={[styles.box, { backgroundColor: theme.c.toastBg, boxShadow: theme.c.shadow2 }]}
        >
          <Text style={[styles.line, { fontFamily: FONT.mono, color: theme.c.toastInk }]}>{last ? formatHudLine(last) : HINT}</Text>
        </Pressable>
        <Pressable
          onPress={() => setOpen((o) => !o)}
          accessibilityRole="button"
          accessibilityLabel={open ? 'HUD-Details zuklappen' : 'HUD-Details aufklappen'}
          accessibilityState={{ expanded: open }}
          hitSlop={8}
          style={({ hovered, pressed }: HoverState) => [
            styles.toggle,
            { backgroundColor: theme.c.toastBg, boxShadow: theme.c.shadow2, opacity: pressed ? 0.75 : hovered ? 0.9 : 1 },
          ]}
        >
          <Chevron size={14} color={theme.c.toastInk} strokeWidth={2.5} />
        </Pressable>
      </View>
      {open ? <HudPanel theme={theme} last={last} width={Math.min(PANEL_MAX_W, maxWidth)} maxHeight={Math.max(160, height - top - insets.bottom - 56)} /> : null}
    </View>
  );
}

// ---------------------------------------------------------------------------------------------
// Detail-Tafel
// ---------------------------------------------------------------------------------------------

function HudPanel({ theme, last, width, maxHeight }: { theme: Theme; last: PerfSampleV2 | null; width: number; maxHeight: number }) {
  const samples = getSamples();
  const groups = groupSamples(samples);
  const mounted = mountedSnapshot();
  return (
    <ScrollView
      // r14-gf5 (requirement 9): every scroll surface says it – a press on a button inside counts at once with the keyboard up
      keyboardShouldPersistTaps="handled"
      style={[styles.panel, { width, maxHeight, backgroundColor: theme.c.surface, borderColor: theme.c.border, boxShadow: theme.c.shadow2 }]}
      contentContainerStyle={styles.panelContent}
    >
      <Section theme={theme} title={last ? `Letzte Messung · ${last.label}` : 'Letzte Messung'}>
        {last ? (
          <>
            <Histogram theme={theme} sample={last} />
            {hudDetailRows(last).map((r) => (
              <Row key={r.label} theme={theme} row={r} />
            ))}
          </>
        ) : (
          <Text style={[styles.note, { color: theme.c.muted }]}>{PERF_HUD_EMPTY}</Text>
        )}
      </Section>

      {groups.length > 0 ? (
        <Section theme={theme} title={`Messungen (${samples.length}) je Geste`}>
          {groups.map((g) => (
            <Mark key={g.label} theme={theme} ok={gateOk(g.gate)} text={formatGroupLine(g)} />
          ))}
        </Section>
      ) : null}

      <Section theme={theme} title="Jetzt">
        <Row
          theme={theme}
          row={{ label: 'Views montiert', value: `${mounted.total} · ${formatRenders(mounted.byName)}`, ok: mounted.total > 0 ? mounted.total <= GATE_A.mountedViews : null }}
        />
      </Section>

      <Section theme={theme} title="Kaltstart">
        {coldStartRows(coldStartReport()).map((r) => (
          <Row key={r.label} theme={theme} row={r} />
        ))}
      </Section>

      <TuningSection theme={theme} />
      <RecorderSection theme={theme} />
      <SeedSection theme={theme} />

      <View style={styles.chips}>
        <Chip label="Export" size="s" theme={theme} onPress={exportPerf} />
        <Chip label="Messungen leeren" size="s" theme={theme} onPress={resetProbe} />
      </View>
    </ScrollView>
  );
}

function Section({ theme, title, children }: { theme: Theme; title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: theme.c.muted }]}>{title}</Text>
      {children}
    </View>
  );
}

/** Haken bzw. Kreuz als Form (nicht nur Farbe), danach der Wert. */
function markOf(ok: boolean | null): string {
  return ok === null ? '' : ok ? '✓ ' : '✗ ';
}

function Row({ theme, row }: { theme: Theme; row: HudRow }) {
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel, { color: theme.c.ink2 }]}>{row.label}</Text>
      <Text style={[styles.rowValue, { color: theme.c.ink }]}>
        {row.ok !== null ? <Text style={{ color: row.ok ? theme.c.good : theme.c.bad, fontFamily: FONT.monoSemibold }}>{markOf(row.ok)}</Text> : null}
        {row.value}
      </Text>
    </View>
  );
}

function Mark({ theme, ok, text }: { theme: Theme; ok: boolean; text: string }) {
  return (
    <Text style={[styles.rowValue, { color: theme.c.ink }]}>
      <Text style={{ color: ok ? theme.c.good : theme.c.bad, fontFamily: FONT.monoSemibold }}>{markOf(ok)}</Text>
      {text}
    </Text>
  );
}

/** Drop-Histogramm: Frame-Abstände nach überdeckten VSyncs (pünktlich · 1 · 2 · ≥ 3 verpasst). */
function Histogram({ theme, sample }: { theme: Theme; sample: PerfSampleV2 }) {
  const bar = [theme.c.good, theme.c.accent, theme.c.bad, theme.c.bad];
  return (
    <View style={styles.hist}>
      {histogramRows(sample.histogram).map((r, i) => (
        <View key={r.label} style={styles.histRow}>
          <Text style={[styles.histLabel, { color: theme.c.ink2 }]}>{r.label}</Text>
          <View style={[styles.histTrack, { backgroundColor: theme.c.hover1 }]}>
            <View style={[styles.histBar, { width: `${r.count > 0 ? Math.max(2, Math.round(r.share * 100)) : 0}%`, backgroundColor: bar[i] }]} />
          </View>
          <Text style={[styles.histCount, { color: theme.c.ink }]}>{r.count}</Text>
        </View>
      ))}
    </View>
  );
}

function Stepper({ theme, label, value, onMinus, onPlus }: { theme: Theme; label: string; value: string; onMinus: () => void; onPlus: () => void }) {
  return (
    <View style={styles.stepper}>
      <Chip label="−" size="s" theme={theme} onPress={onMinus} accessibilityLabel={`${label} verringern`} />
      <Text style={[styles.stepValue, { color: theme.c.ink }]}>{value}</Text>
      <Chip label="+" size="s" theme={theme} onPress={onPlus} accessibilityLabel={`${label} erhöhen`} />
    </View>
  );
}

// ---------------------------------------------------------------------------------------------
// Tuning (Plan §10.2: Haltezeit 200–300 ms, Hysterese 4–12 px, Feder-k/d, energyThreshold)
// ---------------------------------------------------------------------------------------------

/** Feste Stufen für das Segmented (höchstens fünf), sonst null → Stepper. */
function tuningSteps(k: TuningKey): number[] | null {
  const r = TUNING_RANGES[k];
  if (r.options && r.options.length > 0) return [...r.options];
  if (!(r.step > 0)) return null;
  const n = Math.round((r.max - r.min) / r.step) + 1;
  return n <= 5 ? Array.from({ length: n }, (_, i) => Number((r.min + i * r.step).toFixed(6))) : null;
}

function formatTuning(k: TuningKey, v: number): string {
  return k === 'energyThreshold' ? v.toExponential(0) : String(v);
}

function tuningLabel(k: TuningKey): string {
  const r = TUNING_RANGES[k];
  return r.unit ? `${r.label} (${r.unit})` : r.label;
}

function applyTuning(k: TuningKey, v: number): void {
  const patch: Partial<TuningValues> = {};
  patch[k] = v;
  setTuning(patch);
}

function TuningSection({ theme }: { theme: Theme }) {
  const values = useTuning();
  const [open, setOpen] = useState(false);
  const changed = Object.keys(tuningDiff(values)).length;
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <View style={styles.section}>
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }} hitSlop={8} style={styles.sectionToggle}>
        <Text style={[styles.sectionTitle, { color: theme.c.muted }]}>{changed > 0 ? `Tuning · ${changed} geändert` : 'Tuning'}</Text>
        <Chevron size={12} color={theme.c.muted} strokeWidth={2.5} />
      </Pressable>
      {open ? (
        <>
          <Text style={[styles.note, { color: theme.c.muted }]}>Nur zwischen zwei Drags ändern: die Haltezeit baut die Gesten neu. Jede Messung trägt die Werte.</Text>
          {TUNING_KEYS.map((k) => {
            const steps = tuningSteps(k);
            return (
              <View key={k} style={styles.tuneRow}>
                <Text style={[styles.rowLabel, { color: theme.c.ink2 }]}>{tuningLabel(k)}</Text>
                {steps ? (
                  <Segmented
                    size="s"
                    theme={theme}
                    value={String(values[k])}
                    options={steps.map((s) => ({ value: String(s), label: formatTuning(k, s), accessibilityLabel: `${TUNING_RANGES[k].label} ${formatTuning(k, s)}` }))}
                    onChange={(v) => applyTuning(k, Number(v))}
                  />
                ) : (
                  <Stepper
                    theme={theme}
                    label={TUNING_RANGES[k].label}
                    value={formatTuning(k, values[k])}
                    onMinus={() => setTuning(stepTuning(getTuning(), k, -1))}
                    onPlus={() => setTuning(stepTuning(getTuning(), k, 1))}
                  />
                )}
              </View>
            );
          })}
          <View style={styles.chips}>
            <Chip label="Zurücksetzen" size="s" theme={theme} onPress={() => resetTuning()} />
          </View>
        </>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------------------------
// Gesten-Recorder (§4.1, §10.2 → tests/sequences/*.json)
// ---------------------------------------------------------------------------------------------

function RecorderSection({ theme }: { theme: Theme }) {
  // Kein Abo auf neue Aufnahmen: sie entstehen beim Loslassen, also im Messfenster; das HUD rendert ohnehin am Ende der Messung.
  const [, force] = useState(0);
  const on = isRecorderEnabled();
  const count = getRecordings().length;
  const save = () => {
    const seq = getLastRecording();
    if (!seq) {
      showToast(PERF_NO_RECORDING);
      return;
    }
    const f = recordingFile(seq);
    saveTextFile(f.name, f.text, MIME.json).then(
      (outcome) => {
        if (Platform.OS !== 'web') showToast(outcome === 'dismissed' ? 'Aufnahme nicht gesichert (abgebrochen)' : `Aufnahme zum Teilen übergeben (${f.name})`);
      },
      (e) => showToast(`Aufnahme sichern fehlgeschlagen: ${errorMessage(e)}`),
    );
  };
  return (
    <Section theme={theme} title="Gesten-Recorder">
      <View style={styles.chips}>
        <Chip
          label="Gesten aufnehmen"
          toggle
          active={on}
          size="s"
          theme={theme}
          onPress={() => {
            setRecorderEnabled(!on);
            force((n) => n + 1);
          }}
        />
        <Chip label={`Letzte sichern (${count})`} size="s" theme={theme} onPress={save} />
      </View>
      <Text style={[styles.note, { color: theme.c.muted }]}>Datei nach tests/sequences/ legen – Vitest spielt sie gegen den Kern ab.</Text>
    </Section>
  );
}

// ---------------------------------------------------------------------------------------------
// Seed-Schalter (Plan §2, §9): Testdaten laden, zweistufig bestätigt
// ---------------------------------------------------------------------------------------------

const SEED_LABEL: Record<keyof typeof DEV_SEED_PRESETS, string> = { weeks: 'Wochen', cols: 'Spalten', perCell: 'je Zelle' };

function SeedSection({ theme }: { theme: Theme }) {
  const [p, setP] = useState<DevSeedParams>({ ...DEV_SEED_DEFAULTS });
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setConfirm(false);
    setBusy(true);
    try {
      // r13-k3: an event backup of the current state first; if it fails nothing is replaced
      const before = await backupBefore('vor-testdaten');
      if (!before.ok) {
        showToast(`Testdaten nicht geladen – Sicherung vorher nicht möglich: ${before.reason}`);
        return;
      }
      const done = await applySeedSwitch(p, (q) => useAppStore.getState().loadSeed(q));
      showToast(`Testdaten geladen (${formatSeedQuery(done)})`);
    } catch (e) {
      showToast(`Testdaten laden fehlgeschlagen: ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section theme={theme} title="Testdaten (Seed)">
      {(Object.keys(DEV_SEED_PRESETS) as (keyof typeof DEV_SEED_PRESETS)[]).map((k) => (
        <View key={k} style={styles.tuneRow}>
          <Text style={[styles.rowLabel, { color: theme.c.ink2 }]}>{SEED_LABEL[k]}</Text>
          <Segmented
            size="s"
            theme={theme}
            value={String(p[k])}
            options={DEV_SEED_PRESETS[k].map((v) => ({ value: String(v), label: String(v), accessibilityLabel: `${SEED_LABEL[k]} ${v}` }))}
            onChange={(v) => setP((cur) => ({ ...cur, [k]: Number(v) }))}
          />
        </View>
      ))}
      <View style={styles.tuneRow}>
        <Text style={[styles.rowLabel, { color: theme.c.ink2 }]}>Seed</Text>
        <Stepper
          theme={theme}
          label="Seed"
          value={String(p.seed)}
          onMinus={() => setP((cur) => clampSeedParams({ ...cur, seed: cur.seed - 1 }, cur))}
          onPlus={() => setP((cur) => clampSeedParams({ ...cur, seed: cur.seed + 1 }, cur))}
        />
      </View>
      {confirm ? (
        <>
          <Text style={[styles.note, { color: theme.c.ink }]}>
            {seedSwitchQuestion(formatSeedQuery(p))}
          </Text>
          <View style={styles.chips}>
            <Chip label="Vorher exportieren" size="s" theme={theme} onPress={() => void exportBeforeReplace().then(showToast)} />
            <Chip label="Ja, ersetzen" tone="danger" size="s" theme={theme} onPress={() => void load()} />
            <Chip label="Abbrechen" size="s" theme={theme} onPress={() => setConfirm(false)} />
          </View>
        </>
      ) : (
        <View style={styles.chips}>
          <Chip label={busy ? 'Lädt …' : 'Testdaten laden …'} size="s" theme={theme} onPress={busy ? undefined : () => setConfirm(true)} />
        </View>
      )}
    </Section>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', alignItems: 'flex-start', gap: 6, pointerEvents: 'box-none' },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 4, maxWidth: '100%' },
  box: { flexShrink: 1, paddingHorizontal: 10, paddingVertical: 6, borderRadius: RADIUS.surface },
  line: { fontSize: 11 },
  toggle: { width: 28, height: 28, borderRadius: RADIUS.control, alignItems: 'center', justifyContent: 'center' },
  panel: { borderWidth: StyleSheet.hairlineWidth, borderRadius: RADIUS.surface },
  panelContent: { padding: 12, gap: 12 },
  section: { gap: 4 },
  sectionToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 28 },
  sectionTitle: { fontFamily: FONT.monoSemibold, fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  note: { fontFamily: FONT.ui, fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  row: { flexDirection: 'row', gap: 8 },
  rowLabel: { width: 108, fontFamily: FONT.ui, fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  rowValue: { flex: 1, fontFamily: FONT.mono, fontSize: 11, lineHeight: LINE.eyebrow },
  hist: { gap: 2, marginBottom: 4 },
  histRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  histLabel: { width: 140, fontFamily: FONT.ui, fontSize: 11, lineHeight: LINE.eyebrow },
  histTrack: { flex: 1, height: 8, borderRadius: RADIUS.part, overflow: 'hidden' },
  histBar: { height: '100%', borderRadius: RADIUS.part },
  histCount: { width: 40, textAlign: 'right', fontFamily: FONT.mono, fontSize: 11, lineHeight: LINE.eyebrow },
  tuneRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepValue: { minWidth: 48, textAlign: 'center', fontFamily: FONT.mono, fontSize: TYPE.eyebrow, lineHeight: LINE.eyebrow },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
});
