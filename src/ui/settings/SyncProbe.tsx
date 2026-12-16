// The probe in the app (r13-sip requirements 1 to 3, P-SIP-1, P-SIP-2): under the switch „iCloud-Ordner (Vorschau)“ of the page
// „Sync & Geräte“, only in the iOS app and only with the switch on (SyncPage decides; the platform asks the module only then).
// „Probe starten“ opens the folder picker without remembering (it binds nothing, starts no sync run) and runs the steps and the
// 3-minute ping (core/sync/folderProbe.ts); the folder stays held for „Lasttest“ (core/sync/loadProbe.ts – in this device's
// probe subfolder, without a probe only in memory) until the page is left. „Probe-Bericht kopieren“ hands the plain-text report
// (core/sync/probeReport.ts, no contents) to the clipboard layer. The labels are those of Robin's probe steps.
// Nachbesserung (r13-sip):
// - R13-SIP-B1: each run's section of the report is kept (probeKept.ts, flag store) – the report of step 8 still has the probe
//   after the page was left (step 5) and the app restarted (step 7); the page opens with the last run's line.
// - R13-SIP-B2: the switch going off while the probe runs unmounts this block – like leaving the page: the probe stops at once,
//   removes only its own files and subfolder (and `shoji-probe/` when it is empty), then releases the folder; no write, and after
//   that no call (as SIC1's setFolderEnabled lets a running sync end). The kept report says „abgebrochen“.
// - R13-SIP-B3: „Lasttest“ checks G1 on the held folder again (heldProbeFiles) – a folder that has become the sync folder is not
//   written; the test runs in memory and the report says why.
// - R13-SIP-B5: each kept part carries the version line of the build it ran in (the flag outlives an update); a refused probe
//   after a measured one stands as „Letzter Versuch“ in the report.

import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { versionLine } from '@/core/domain/versionLine';
import type { SyncCryptoPort } from '@/core/sync/aesGcm';
import { heldProbeFiles, pickProbeFolder, probeDeviceDir, type ProbeDeps, removeProbeDirs, runFolderProbe } from '@/core/sync/folderProbe';
import { folderCodeOf, type FolderInfo, type FolderPort, type FolderTimer } from '@/core/sync/folderStore';
import { runLoadProbe } from '@/core/sync/loadProbe';
import { keptLoadPart, keptProbePart, keptReportText, keptSummary, loadProgressText, loadSummaryText, type ProbeFacts, probeProgressText, probeSummaryText } from '@/core/sync/probeReport';
import { APP_VERSION, appBuildNumber, peekBuildStand } from '@/platform/buildInfo';
import { COPY_WORDS, copyText } from '@/platform/clipboard';
import { expoCryptoPort, probeFolderPort } from '@/platform/sync';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { FONT } from '@/ui/theme/tokens';
import type { Theme } from '@/ui/theme/useTheme';

import { SettingsRow } from './IcsExportRow';
import { keepProbePart, keptProbe, peekKeptProbe } from './probeKept';
import { syncStyles } from './SyncBlocks';

export const PROBE_HINT = 'Nur zum Testen: in einem eigenen, neuen Ordner, nie im Sync-Ordner. Auf beiden Geräten kurz nacheinander starten und 3 Minuten offen lassen.';
export const PROBE_UNAVAILABLE_TEXT = 'Der iCloud-Ordner ist in dieser Version nicht verfügbar.';

/** The probe's subfolder of a device without a sync id yet: one for this app session. */
const SESSION_ID = `probe-${Math.random().toString(36).slice(2, 10)}`;

/** Clock and timers of the probe (tests hand in the double's). */
export interface ProbeClock {
  now(): number;
  sleep(ms: number): Promise<void>;
  after: FolderTimer;
}

const REAL_CLOCK: ProbeClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((go) => setTimeout(go, ms)),
  after: (ms, fn) => {
    const h = setTimeout(fn, ms);
    return () => clearTimeout(h);
  },
};

/** Device kind, iOS version and JS engine – no name of the device. */
export function probeFacts(): ProbeFacts {
  const hermes = (globalThis as { HermesInternal?: unknown }).HermesInternal;
  return {
    app: versionLine({ version: APP_VERSION, build: appBuildNumber(), stand: peekBuildStand() ?? { kind: 'unknown' } }),
    device: Platform.OS === 'ios' ? ((Platform as { isPad?: boolean }).isPad ? 'iPad' : 'iPhone') : Platform.OS,
    os: String(Platform.Version),
    engine: hermes !== undefined && hermes !== null ? 'Hermes' : 'anderer JS-Motor',
  };
}

export interface SyncProbeProps {
  theme: Theme;
  stacked: boolean;
  /** This device's sync id (its probe subfolder); without one an id of this session. */
  deviceId: string | undefined;
  /** Tests only. */
  clock?: ProbeClock;
  crypto?: SyncCryptoPort;
}

export function SyncProbe({ theme, stacked, deviceId, clock = REAL_CLOCK, crypto = expoCryptoPort }: SyncProbeProps) {
  const [running, setRunning] = useState<'probe' | 'load' | undefined>(undefined);
  /** The line under the buttons; when the page opens, the last run's (kept for the report). */
  const [line, setLine] = useState<string | undefined>(() => keptSummary(peekKeptProbe()));
  /** The probe's folder, held for the load test until the page is left. */
  const held = useRef<{ port: FolderPort; info: FolderInfo } | undefined>(undefined);
  const left = useRef(false);
  const busy = useRef(false);
  const id = probeDeviceDir(deviceId ?? SESSION_ID).split('/')[1];

  const release = () => {
    const h = held.current;
    held.current = undefined;
    if (h) void h.port.release(h.info.handle).catch(() => undefined);
  };
  useEffect(() => {
    // after a restart the kept report comes from the flag store
    void keptProbe().then((kept) => {
      if (!left.current) setLine((now) => now ?? keptSummary(kept));
    });
    return () => {
      left.current = true;
      if (!busy.current) release();
    };
  }, []);
  const say = (text: string | undefined) => {
    if (!left.current) setLine(text);
  };
  const run = async (kind: 'probe' | 'load', work: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setRunning(kind);
    try {
      await work();
    } finally {
      busy.current = false;
      if (left.current) release();
      else setRunning(undefined);
    }
  };

  const startProbe = () =>
    run('probe', async () => {
      const port = probeFolderPort();
      if (!port) return say(PROBE_UNAVAILABLE_TEXT);
      let info: FolderInfo | null;
      try {
        info = await pickProbeFolder(port);
      } catch (e) {
        return say(`Ordnerwahl gescheitert (${folderCodeOf(e) ?? 'io'}).`);
      }
      if (!info) return say(undefined);
      release();
      held.current = { port, info };
      const deps: ProbeDeps = { port, deviceId: id, ...clock, onProgress: (p) => say(probeProgressText(p)), cancelled: () => left.current };
      const r = await runFolderProbe(deps, info);
      if (r.outcome === 'refused' || (r.outcome === 'failed' && !r.steps.length)) release();
      // kept also when the page was left meanwhile (then „abgebrochen“)
      await keepProbePart('probe', keptProbePart(r, probeFacts().app));
      say(probeSummaryText(r));
    });

  const startLoad = () =>
    run('load', async () => {
      const h = held.current;
      // G1 once more: the held folder may have become the sync folder since the probe
      const target = h ? await heldProbeFiles(h.port, h.info.handle, id, clock.after) : undefined;
      const files = target && 'files' in target ? target.files : undefined;
      const r = await runLoadProbe({
        crypto,
        now: clock.now,
        deviceId: id,
        files,
        ...(target && 'memory' in target ? { memoryReason: target.memory } : {}),
        pause: () => new Promise((go) => setTimeout(go, 0)),
        onPart: (part) => say(loadProgressText(part)),
      });
      // the emptied subfolder again, and shoji-probe/ when nothing else is in it
      if (h && files) {
        say(probeProgressText({ phase: 'cleanup' }));
        await removeProbeDirs(h.port, h.info.handle, id, clock.after).catch(() => undefined);
      }
      await keepProbePart('load', keptLoadPart(r, probeFacts().app));
      say(loadSummaryText(r));
    });

  // r14-gf17 (GF17 requirement 4): the web says whether it copied; the app shares and says nothing (the sheet was the answer)
  const copyReport = async () => {
    const ok = await copyText(keptReportText(probeFacts(), await keptProbe()));
    if (COPY_WORDS.answers) say(ok ? 'Bericht kopiert.' : 'Nicht kopiert.');
  };

  return (
    <View testID="sync-probe" style={styles.block}>
      <SettingsRow theme={theme} label="Probe" hint={PROBE_HINT} stacked={stacked} />
      <View style={syncStyles.chips}>
        <Chip label="Probe starten" theme={theme} disabled={running !== undefined} onPress={() => void startProbe()} />
        <Chip label="Lasttest" theme={theme} disabled={running !== undefined} onPress={() => void startLoad()} />
        <Chip label={`Probe-Bericht ${COPY_WORDS.verb}`} theme={theme} disabled={running !== undefined} onPress={() => void copyReport()} />
      </View>
      {line ? (
        <Text testID="sync-probe-line" accessibilityLiveRegion="polite" style={[syncStyles.body, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>
          {line}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: 8, paddingTop: 4 },
});
