// The page „Sync & Geräte“ (r13-s2 requirement 5; replaces the section „Sync (experimentell)“ of the settings, web and app).
// Top to bottom:
// - State: one word with the cloud in its colour (Aktuell · Gleicht ab … · Offline · Aktion nötig, or „Nicht verbunden“), the
//   last run and the place, „Jetzt abgleichen“; under it what needs the person: the message of a failure with „Verbindung
//   erneuern“ for an expired login, the newer app elsewhere, a plain-text test folder; in Safari without a connection the calm
//   note on the 7-day rule (requirement 8). Then the questions of the workspace (recovery key once, join, other workspace,
//   changed manifest) and the first-sync choice – they need attention, so they stand right here.
// - Not connected: „Speicherort verbinden“ – the providers with their forms (SyncProviders.tsx).
// - Connected: provider, account, place; „Trennen …“ (cloud data stay, one question) and, for providers over HTTP, „Trennen und
//   Cloud-Daten löschen …“ (two questions, the second names what it does to the other devices). A folder's files are deleted
//   in the file manager.
// - „Gerät hinzufügen“: the recovery key from the key store with „Kopieren“ (in the app „Teilen …“, r14-gf17) and the steps for
//   the new device.
// - Devices from devices/ (name, platform, last seen, „dieses Gerät“), „Nicht übernommen“ as before, this device's id.
// Esc (D18): forms, questions and the key are layers of the settings stack; the recovery key after creating swallows Esc.
// Colours only as tokens, touch targets ≥ 44 px (Chip, rows), aria through accessibility props.
// r13-s3a (A12): an OAuth provider's row opens its explanation (OAuthPanel); „Mit <Anbieter> verbinden“ starts the sign-in
// (syncStore.signIn – web: pending writes first, the page leaves and comes back over the route /oauth, which connects through
// syncStore.connect; app: the sign-in sheet, then connect). An ended sign-in of OneDrive or Dropbox shows „Verbindung erneuern“
// as a button (one sign-in; A7), not a form. Back from the provider without signing in (Safari's back-forward cache): the page
// is usable again at once (pageshow, R13-S3A-B2).
// Final round of Los S: a renewal that ends without a connection (cancelled in the sign-in sheet, the check failed, not switched on)
// says so under its button (R13-S3A-B6), like „Mit <Anbieter> verbinden“; Google's hourly request in the browser stands in ink,
// not in the colour of an error (R13-S3B-B2) – the state stays „Aktion nötig“.
// r13-ad1 (AD-E10): in the demo version (syncStore `blocked`) the state says „In der Werbe-Version gleicht <APP_NAME> nicht ab.“; the
// places to connect stay visible and disabled, like joining – the store's actions return without effect.
// r13-su1 (V-4): an empty folder of a cloud client asks before a new workspace (CreateBlock); while the sync waits for the store
// the page says so (WaitingBlock), after 10 minutes with „Weiter warten“, „Trotzdem hochladen“, „Anderen Ordner wählen“.
// r13-sic1 (R3-E4): in the iOS app a section „iCloud-Ordner“ with the switch „iCloud-Ordner (Vorschau)“ (Aus | An like the
// settings, default off, under it how to pick); on, „Speicherort verbinden“ offers the row „iCloud-Ordner“ (the folder picker of
// the Files app) instead of „iCloud – bald“, and a folder outside iCloud Drive says „Dieser Ordner liegt nur auf diesem Gerät.“.
// R13-SIC1-B4: the iOS app of 1.0 offers no HTTP provider (R3-E1) – with the switch off there is nothing to connect and the
// section is left out; R13-SIC1-B7: on, but a build without the module says so under the switch.
// r13-sip: with the switch on, under it the probe („Probe starten“, „Lasttest“, „Probe-Bericht kopieren“; SyncProbe.tsx).
// r13-sic2: the state in words for a folder kept in step by iCloud („Wartet auf iCloud (n Dateien)“, „iCloud lädt noch hoch (n)“,
// „Upload-Stand unbekannt“), under it gaps („Unvollständig: Gerät …“), copies and conflict versions, an upload error with its one
// action; waiting for another device's files the block offers „Weiter warten“ or „Ohne Gerät <Name> weiter“ after 10 minutes; a
// second tab says „Abgleich läuft in einem anderen Tab“. Under „Speicherort“ the workspace shortened with the number of items and
// „Sync-Bericht kopieren“ (core/sync/syncReport.ts, no contents).
// Los 1.1-W W2: where the page's own server offers the sync folder (useServerFolder, browser only) the list starts with „Ordner
// auf diesem Server“; its explanation (ServerPanel) connects with serverFolderConnection() through the same connect as a form.
// That connection has nothing to renew (no login): no „Verbindung erneuern“ for it.

import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { APP_NAME } from '@/core/domain/appName';
import { DEMO_SYNC_TEXT } from '@/core/exchange/demoData';
import { type ConnectionInput, type ConnectionSpec, type FormProvider, SERVER_FOLDER_LABEL, serverFolderConnection, type SyncProvider } from '@/core/sync/connections';
import { folderSilentText } from '@/core/sync/folderSilence';
import { type OAuthProviderId, oauthReconfirmText } from '@/core/sync/oauth';
import { type DeviceFile, NEWER_VERSION_TEXT } from '@/core/sync/workspace';
import { shortId, syncReportFor } from '@/core/sync/syncReport';
import { OTHER_TAB_TEXT } from '@/core/sync/tabLock';
import { versionLine } from '@/core/domain/versionLine';
import { APP_VERSION, appBuildNumber, peekBuildStand } from '@/platform/buildInfo';
import { COPY_WORDS, copyText } from '@/platform/clipboard';
import { safariDeletesStorage, signInAvailable } from '@/platform/sync';
import { Text } from '@/ui/common/AppText';
import { Chip } from '@/ui/common/Chip';
import { Section } from '@/ui/common/Section';
import { Segmented } from '@/ui/common/Segmented';
import { INDICATOR_ICON, indicatorColor, useSyncIndicator, useSyncLabel } from '@/ui/app/SyncBadge';
import { useAppStore } from '@/ui/state/appStore';
import { syncStateLabel, useSyncStore } from '@/ui/state/syncStore';
import { FONT, LINE, RADIUS, TYPE } from '@/ui/theme/tokens';
import { type Theme, useTheme } from '@/ui/theme/useTheme';

import { answered, copyAnswer } from './copyAnswer';
import { useEscapeLayer } from './escapeLayers';
import { SettingsRow } from './IcsExportRow';
import { ChoiceBlock, CreateBlock, ForeignBlock, formatWhen, JoinBlock, lastRunHint, ListBlock, RecoveryKeyBlock, syncStyles, TamperedBlock, WaitingBlock } from './SyncBlocks';
import { syncCloudLines } from './syncCloudLines';
import { SyncProbe } from './SyncProbe';
import { ConnectForm, OAuthPanel, type OpenableProvider, ProviderList, ServerPanel } from './SyncProviders';
import { useServerFolder } from './useServerFolder';

/** So many entries of „Nicht übernommen“ stand there; the rest as „+ n weitere“. */
const ISSUES_SHOWN = 5;
/** r13-sic1 (SIC1 Anf. 5): how to pick, under the switch. */
export const ICLOUD_FOLDER_HINT = `Wähle in iCloud Drive einen Ordner, zum Beispiel ‚${APP_NAME}‘. Wähle auf jedem Gerät denselben.`;
const SWITCH_OPTIONS: { value: 'off' | 'on'; label: string; accessibilityLabel: string }[] = [
  { value: 'off', label: 'Aus', accessibilityLabel: 'iCloud-Ordner aus' },
  { value: 'on', label: 'An', accessibilityLabel: 'iCloud-Ordner an' },
];
const WEB = Platform.OS === 'web';
/** The browser runs on Windows (the wording of the folder's message). */
const ON_WINDOWS = WEB && typeof navigator !== 'undefined' && /Win/.test(navigator.platform ?? '');

const PLATFORM_LABEL: Record<string, string> = { web: 'Web', ios: 'iOS', android: 'Android' };

/** „Chrome · Windows · Web · zuletzt 14:32 · dieses Gerät“ */
export function deviceLine(d: DeviceFile, ownId: string | undefined): string {
  const seen = Date.parse(d.lastSyncAt);
  return [d.name || d.deviceId.slice(0, 8), PLATFORM_LABEL[d.platform] ?? d.platform, Number.isFinite(seen) ? `zuletzt ${formatWhen(seen)}` : undefined, d.deviceId === ownId ? 'dieses Gerät' : undefined]
    .filter(Boolean)
    .join(' · ');
}

/** Own device first, then the most recently seen. */
function sortDevices(list: readonly DeviceFile[], ownId: string | undefined): DeviceFile[] {
  return [...list].sort((a, b) => (a.deviceId === ownId ? -1 : b.deviceId === ownId ? 1 : b.lastSyncAt.localeCompare(a.lastSyncAt)));
}

type Confirm = 'disconnect' | 'delete' | 'delete-final';

/** r13-sic2 (requirement 5): „Sync-Bericht kopieren“ – the report of the store's state (core/sync/syncReport.ts, no contents). */
export function syncReportOfStore(at: number, items: number): string {
  const s = useSyncStore.getState();
  return syncReportFor({
    app: versionLine({ version: APP_VERSION, build: appBuildNumber(), stand: peekBuildStand() ?? { kind: 'unknown' } }),
    at,
    ...(s.target ? { target: s.target } : {}),
    folderSwitch: s.folderSwitch,
    ...(s.folderNotice ? { folderNotice: s.folderNotice } : {}),
    state: syncStateLabel(s),
    ...(s.workspaceId ? { workspaceId: s.workspaceId } : {}),
    items,
    ...(s.deviceId ? { ownId: s.deviceId } : {}),
    devices: s.devices ?? [],
    ...(s.unreadableDevices?.length ? { unreadableDevices: s.unreadableDevices } : {}),
    ...(s.cloud?.summary ? { summary: s.cloud.summary } : {}),
    waits: s.cloud?.waits ?? [],
    issues: s.status?.issueCount ?? 0,
    ...(s.status ? { lastRunAt: s.status.at } : {}),
  });
}


/** The questions of „Trennen“: one step for keeping the cloud data, two for deleting them. */
function DisconnectBlock({ theme, step, busy, onStep, onDone, onCancel }: { theme: Theme; step: Confirm; busy: boolean; onStep: (s: Confirm) => void; onDone: (deleteCloud: boolean) => void; onCancel: () => void }) {
  // Esc: from the second question back to the first, else cancel
  useEscapeLayer(true, () => (step === 'delete-final' ? onStep('delete') : onCancel()));
  const text =
    step === 'disconnect'
      ? 'Trennen? Die Daten in der Cloud bleiben, der Bestand auf diesem Gerät auch. Andere Geräte gleichen weiter ab.'
      : step === 'delete'
        ? `Trennen und die Daten von ${APP_NAME} in der Cloud löschen? Der Bestand auf diesem Gerät bleibt.`
        : 'Wirklich löschen? Andere verbundene Geräte laden ihren Stand beim nächsten Abgleich wieder hoch – trenne sie vorher. Das lässt sich nicht rückgängig machen.';
  return (
    <View testID="sync-disconnect" accessibilityRole="alert" style={[syncStyles.block, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}>
      <Text style={[syncStyles.body, { fontFamily: FONT.uiMedium, color: theme.c.ink }]}>{text}</Text>
      <View style={syncStyles.chips}>
        {step === 'disconnect' ? <Chip label="Ja, trennen" theme={theme} tone="danger" onPress={busy ? undefined : () => onDone(false)} /> : null}
        {step === 'delete' ? <Chip label="Weiter …" theme={theme} tone="danger" onPress={() => onStep('delete-final')} /> : null}
        {step === 'delete-final' ? <Chip label={busy ? 'Löscht …' : 'Ja, Cloud-Daten löschen'} theme={theme} tone="danger" onPress={busy ? undefined : () => onDone(true)} /> : null}
        <Chip label={step === 'delete-final' ? 'Zurück' : 'Abbrechen'} theme={theme} onPress={step === 'delete-final' ? () => onStep('delete') : onCancel} />
      </View>
    </View>
  );
}

/**
 * „Gerät hinzufügen“: the recovery key (from the key store) and the steps on the new device. GitHub and WebDAV name the folder
 * (R13-S3A-B5: the form's default folder – „shoji“ since r13-sic2, the old name before – a workspace made under another folder must be
 * found again).
 */
function AddDeviceBlock({ theme, code, provider, location, onClose }: { theme: Theme; code: string | null; provider?: SyncProvider | 'folder'; location?: string; onClose: () => void }) {
  const [copied, setCopied] = useState<boolean | undefined>(undefined);
  useEscapeLayer(true, onClose);
  const same =
    provider === 'github'
      ? `dasselbe Repo und denselben Ordner${location ? ` (${location})` : ''}, mit einem eigenen Zugriffsschlüssel`
      : provider === 'webdav'
        ? `dieselbe Adresse und denselben Ordner${location ? ` (${location})` : ''}`
        : provider === 'onedrive'
          ? 'OneDrive mit demselben Microsoft-Konto'
          : provider === 'dropbox'
            ? 'Dropbox mit demselben Dropbox-Konto'
            : provider === 'gdrive'
              ? 'Google Drive mit demselben Google-Konto'
              : 'denselben Ordner';
  return (
    <View testID="sync-add-device" style={[syncStyles.block, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}>
      <Text style={[syncStyles.body, { fontFamily: FONT.ui, color: theme.c.ink }]}>{`1. Auf dem neuen Gerät ${APP_NAME} öffnen › Sync & Geräte.\n2. Denselben Speicherort verbinden: ${same}.\n3. Diesen Wiederherstellungsschlüssel eingeben.`}</Text>
      {code ? (
        <>
          <Text selectable testID="sync-add-device-code" style={[syncStyles.code, { fontFamily: FONT.mono, color: theme.c.ink }]}>
            {code}
          </Text>
          <View style={syncStyles.chips}>
            <Chip label={copyAnswer(copied, COPY_WORDS.button)} theme={theme} onPress={() => void copyText(code).then(answered(setCopied))} />
            <Chip label="Schließen" theme={theme} onPress={onClose} />
          </View>
          {copied === false ? <Text style={[syncStyles.hint, { fontFamily: FONT.ui, color: theme.c.bad }]}>Kopieren ging nicht – bitte den Schlüssel markieren und kopieren.</Text> : null}
        </>
      ) : (
        <>
          <Text style={[syncStyles.body, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>
            Der Wiederherstellungsschlüssel liegt auf diesem Gerät nicht vor. Er wurde beim Anlegen auf dem ersten Gerät angezeigt.
          </Text>
          <View style={syncStyles.chips}>
            <Chip label="Schließen" theme={theme} onPress={onClose} />
          </View>
        </>
      )}
    </View>
  );
}

export interface SyncPageProps {
  /** Rows one under the other (below 560 px, like the settings). */
  stacked: boolean;
}

export function SyncPage({ stacked }: SyncPageProps) {
  const theme = useTheme();
  const available = useSyncStore((s) => s.available);
  const loaded = useSyncStore((s) => s.loaded);
  const reason = useSyncStore((s) => s.unavailableReason);
  const folderAvailable = useSyncStore((s) => s.folderAvailable);
  const folderName = useSyncStore((s) => s.folderName);
  const target = useSyncStore((s) => s.target);
  const connected = useSyncStore((s) => s.connected);
  const running = useSyncStore((s) => s.running);
  const choice = useSyncStore((s) => s.choice);
  const status = useSyncStore((s) => s.status);
  const error = useSyncStore((s) => s.error);
  const problem = useSyncStore((s) => s.problem);
  const deviceId = useSyncStore((s) => s.deviceId);
  const devices = useSyncStore((s) => s.devices);
  const prompt = useSyncStore((s) => s.prompt);
  const readOnly = useSyncStore((s) => s.readOnly);
  const encrypted = useSyncStore((s) => s.encrypted);
  const blocked = useSyncStore((s) => s.blocked);
  const waiting = useSyncStore((s) => s.waiting);
  const folderSwitch = useSyncStore((s) => s.folderSwitch);
  const folderEnabled = useSyncStore((s) => s.folderEnabled);
  const folderNotice = useSyncStore((s) => s.folderNotice);
  const folderSilent = useSyncStore((s) => s.folderSilent);
  const remoteAvailable = useSyncStore((s) => s.remoteAvailable);
  const folderUnavailable = useSyncStore((s) => s.folderUnavailable);
  const otherTab = useSyncStore((s) => s.otherTab);
  const cloud = useSyncStore((s) => s.cloud);
  const workspaceId = useSyncStore((s) => s.workspaceId);
  const itemCount = useAppStore((s) => Object.keys(s.items).length);
  // r14-gf9 (Systemanalyse Z-11): the day change of the store's day clock renders the page – „Zuletzt 14:32“ (today) turns to
  // „Zuletzt 18.11. 14:32“ over midnight without a new sync (formatWhen reads the clock)
  useAppStore((s) => s.today);
  const indicator = useSyncIndicator();
  const stateLabel = useSyncLabel();
  /** r13-sic2: the answer of „Sync-Bericht kopieren“ (until the next press). */
  const [reportCopied, setReportCopied] = useState<boolean | undefined>(undefined);

  const [form, setForm] = useState<{ provider: FormProvider; renew?: boolean; initial?: ConnectionInput } | undefined>(undefined);
  /** r13-s3a: the OAuth provider whose explanation is open; W2: or the folder on this server. */
  const [panel, setPanel] = useState<OAuthProviderId | 'server' | undefined>(undefined);
  const serverFolder = useServerFolder();
  const [formError, setFormError] = useState<string | undefined>(undefined);
  /** R13-S3A-B6: why the last „Verbindung erneuern“ ended without a connection – shown while the state's message is the same. */
  const [renewError, setRenewError] = useState<{ message: string; during: string | undefined } | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | undefined>(undefined);
  const [addDevice, setAddDevice] = useState<string | null | undefined>(undefined);

  // flags and target fresh when the page opens (also without useSyncAutoRun at the root)
  useEffect(() => {
    void useSyncStore.getState().load();
  }, []);
  // R13-S3A-B2: back from the provider's page without signing in, a browser may restore this page from its back-forward cache
  // with „Leitet weiter …“ – usable again at once
  useEffect(() => {
    if (!WEB || typeof window === 'undefined') return;
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) setBusy(false);
    };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  const store = useSyncStore.getState();

  const openForm = (provider: OpenableProvider) => {
    setFormError(undefined);
    if (provider === 'github' || provider === 'webdav') {
      setPanel(undefined);
      setForm((f) => (f?.provider === provider && !f.renew ? undefined : { provider }));
    } else {
      setForm(undefined);
      setPanel((p) => (p === provider ? undefined : provider));
    }
  };
  /** r13-s3a: the provider's sign-in; web: the page leaves (busy until then), app: the sheet, then connect. */
  const connectOAuth = async (provider: OAuthProviderId) => {
    setBusy(true);
    setFormError(undefined);
    const r = await store.signIn(provider, { purpose: 'connect', returnTo: '/sync' });
    if (r.kind === 'skipped' && r.reason === 'signing-in') return;
    setBusy(false);
    if (r.kind === 'failed' && !useSyncStore.getState().connected) setFormError(r.message);
    else setPanel(undefined);
  };
  /** r13-s3a (A7): „Verbindung erneuern“ of OneDrive or Dropbox – one sign-in, back here. */
  const renewOAuth = async () => {
    setBusy(true);
    setRenewError(undefined);
    const r = await store.renewSignIn('/sync');
    if (r.kind === 'skipped' && r.reason === 'signing-in') return;
    setBusy(false);
    // a failed run after the renewal already stands as the state's message (and in the toast) – not twice
    const now = useSyncStore.getState().error;
    if (r.kind === 'failed' && r.message !== now) setRenewError({ message: r.message, during: now });
  };
  const renew = () => {
    const initial = store.renewalInput();
    if (!initial) return;
    setFormError(undefined);
    setForm({ provider: initial.provider, renew: true, initial });
  };
  const submit = async (spec: ConnectionSpec) => {
    setBusy(true);
    setFormError(undefined);
    const r = await store.connect(spec);
    setBusy(false);
    // the check at the provider failed: nothing changed, the message belongs to the form; otherwise the state shows the rest
    if (r.kind === 'failed' && !useSyncStore.getState().connected) setFormError(r.message);
    else {
      setForm(undefined);
      setPanel(undefined);
    }
  };
  const disconnect = async (deleteCloud: boolean) => {
    setBusy(true);
    const r = await store.disconnect({ deleteCloud });
    setBusy(false);
    if (r.kind !== 'failed') setConfirm(undefined);
  };
  const showAddDevice = async () => setAddDevice((await store.recoveryCode()) ?? null);

  if (!loaded && !available) return null; // first fractions of a second: nothing twitches
  if (!available) {
    return (
      <Section theme={theme} title="Sync & Geräte" first>
        <Text style={[syncStyles.body, { fontFamily: FONT.ui, color: theme.c.muted }]}>{reason ?? 'Sync ist auf diesem Gerät nicht verfügbar.'}</Text>
      </Section>
    );
  }

  const Icon = INDICATOR_ICON[indicator];
  const color = indicatorColor(theme, indicator);
  // the place stands under „Speicherort“; here only what happened last
  const stateHint = blocked
    ? DEMO_SYNC_TEXT
    : !folderName
    ? WEB
      ? 'Deine Daten liegen nur in diesem Browser.'
      : 'Deine Daten liegen nur auf diesem Gerät.'
    : connected
      ? lastRunHint(status, running)
      : 'Kein Zugriff – beim Abgleich erneut erlauben oder neu verbinden';
  const syncButton = folderName ? <Chip label={running ? 'Gleicht ab …' : 'Jetzt abgleichen'} theme={theme} onPress={running ? undefined : () => void store.syncNow()} /> : null;
  const isRemote = !!target && target.provider !== 'folder';
  // the form renews GitHub and WebDAV; OAuth providers renew with one sign-in (A7)
  const renewable = (target?.provider === 'github' || target?.provider === 'webdav') && target.providerLabel !== SERVER_FOLDER_LABEL && (problem === 'auth' || problem === 'forbidden');
  const oauthRenewable = (target?.provider === 'onedrive' || target?.provider === 'dropbox' || target?.provider === 'gdrive') && problem === 'auth';
  // R13-S3B-B2: Google's expected hourly request in the browser – calm, not an error
  const reconfirm = oauthRenewable && !!target && error === oauthReconfirmText(target.providerLabel);
  const deviceLines = devices?.length
    ? sortDevices(devices, deviceId).map((d) => ({ key: d.deviceId, text: deviceLine(d, deviceId) }))
    : (status?.devices ?? []).map((d) => ({
        key: d.deviceId,
        text: [d.deviceId.slice(0, 8), d.own ? 'dieses Gerät' : undefined, d.lastActiveAt ? `zuletzt ${formatWhen(d.lastActiveAt)}` : undefined].filter(Boolean).join(' · '),
      }));
  const issues = (status?.issues ?? []).slice(0, ISSUES_SHOWN).map((i, k) => ({ key: `${k}-${i.where}`, text: `${i.where} — ${i.message}` }));
  const moreIssues = Math.max(0, (status?.issueCount ?? 0) - issues.length);
  // r13-sic1: the iOS folder names its place – iCloud Drive or only this device (folderNotice)
  const icloudFolder = folderSwitch && target?.provider === 'folder';
  const providerLabel = icloudFolder ? (folderNotice ? 'Ordner auf diesem Gerät' : 'iCloud Drive') : (target?.providerLabel ?? 'Ordner');

  return (
    <>
      <Section theme={theme} title="Zustand" first>
        <View testID="sync-state" style={styles.state} accessibilityLabel={`Sync: ${stateLabel}`}>
          <View style={[styles.stateIcon, { borderColor: theme.c.border, backgroundColor: theme.c.surface2 }]}>
            <Icon size={20} color={color} strokeWidth={2} />
          </View>
          <View style={styles.stateText}>
            <Text testID="sync-state-label" style={[styles.stateLabel, { fontFamily: FONT.uiSemibold, color: indicator === 'action' ? theme.c.bad : theme.c.ink }]}>
              {stateLabel}
            </Text>
            <Text testID={blocked ? 'sync-demo-hint' : undefined} style={[syncStyles.hint, { fontFamily: FONT.ui, color: blocked ? theme.c.ink2 : theme.c.muted }]}>
              {stateHint}
            </Text>
          </View>
          {stacked ? null : syncButton}
        </View>
        {stacked && syncButton ? <View style={syncStyles.chips}>{syncButton}</View> : null}
        {otherTab ? (
          <Text testID="sync-other-tab" style={[syncStyles.body, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>
            {OTHER_TAB_TEXT}
          </Text>
        ) : null}
        {syncCloudLines(cloud, stateLabel).map((l) => (
          <Text key={l.key} testID={`sync-cloud-${l.key}`} style={[syncStyles.body, { fontFamily: FONT.ui, color: l.bad ? theme.c.bad : theme.c.ink2 }]}>
            {l.text}
          </Text>
        ))}
        {!folderName && !blocked && WEB && safariDeletesStorage() ? (
          <Text testID="sync-safari-hint" style={[syncStyles.body, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>
            {`Safari löscht die Daten von Websites, die du 7 Tage nicht öffnest. Verbinde einen Speicherort oder lege ${APP_NAME} auf den Home-Bildschirm.`}
          </Text>
        ) : null}
        {error ? (
          <Text testID="sync-error" accessibilityRole="alert" style={[syncStyles.body, { fontFamily: FONT.ui, color: reconfirm ? theme.c.ink : theme.c.bad }]}>
            {error}
          </Text>
        ) : null}
        {/* r14-ko (KE5): the folder just picked does not answer – as the line above, gone as soon as it does */}
        {folderSilent ? (
          <Text testID="sync-folder-silent" accessibilityRole="alert" style={[syncStyles.body, { fontFamily: FONT.ui, color: theme.c.bad }]}>
            {folderSilentText(ON_WINDOWS)}
          </Text>
        ) : null}
        {renewable && !form?.renew ? (
          <View style={syncStyles.chips}>
            <Chip label="Verbindung erneuern" theme={theme} onPress={renew} />
          </View>
        ) : null}
        {oauthRenewable ? (
          <View testID="sync-renew" style={syncStyles.chips}>
            <Chip label={busy ? 'Leitet weiter …' : 'Verbindung erneuern'} theme={theme} onPress={busy || running ? undefined : () => void renewOAuth()} />
          </View>
        ) : null}
        {oauthRenewable && renewError && renewError.during === error ? (
          <Text testID="sync-renew-error" accessibilityRole="alert" style={[syncStyles.hint, { fontFamily: FONT.ui, color: theme.c.bad }]}>
            {renewError.message}
          </Text>
        ) : null}
        {form?.renew ? <ConnectForm theme={theme} provider={form.provider} initial={form.initial} renew busy={busy} error={formError} onSubmit={(s) => void submit(s)} onCancel={() => setForm(undefined)} /> : null}
        {readOnly ? <Text style={[syncStyles.body, { fontFamily: FONT.ui, color: theme.c.bad }]}>{NEWER_VERSION_TEXT}</Text> : null}
        {encrypted === false ? <Text style={[syncStyles.body, { fontFamily: FONT.ui, color: theme.c.bad }]}>Dieser Ordner ist unverschlüsselt (nur für Tests).</Text> : null}
        {prompt?.kind === 'recovery-key' ? <RecoveryKeyBlock theme={theme} code={prompt.code} onDone={store.dismissPrompt} /> : null}
        {prompt?.kind === 'join' ? <JoinBlock theme={theme} error={prompt.error} busy={running} locked={blocked} onSubmit={(code) => void store.submitRecoveryKey(code)} onCancel={store.dismissPrompt} /> : null}
        {prompt?.kind === 'foreign' ? (
          <ForeignBlock
            theme={theme}
            onReconnect={running ? undefined : () => void store.reconnectWorkspace()}
            onDisconnect={running ? undefined : () => void store.disconnect()}
            onCancel={store.dismissPrompt}
          />
        ) : null}
        {prompt?.kind === 'tampered' ? <TamperedBlock theme={theme} onRetry={running ? undefined : () => void store.syncNow()} onClose={store.dismissPrompt} /> : null}
        {prompt?.kind === 'create' ? (
          <CreateBlock
            theme={theme}
            gone={prompt.gone}
            onCreate={running || blocked ? undefined : () => void store.confirmCreate()}
            onRetry={running ? undefined : () => void store.syncNow()}
            onPickOther={target?.provider === 'folder' && !running ? () => void store.pickFolder() : undefined}
            onDisconnect={running ? undefined : () => void store.disconnect()}
            onCancel={store.dismissPrompt}
          />
        ) : null}
        {waiting && !prompt ? (
          <WaitingBlock
            theme={theme}
            waiting={waiting}
            place={cloud?.place ?? 'iCloud'}
            onWait={store.keepWaiting}
            onUpload={running || blocked ? undefined : () => void store.uploadAnyway()}
            onPickOther={target?.provider === 'folder' && !running ? () => void store.pickFolder() : undefined}
            onSkip={running || blocked ? undefined : (id) => void store.skipWaitingDevice(id)}
          />
        ) : null}
        {choice ? <ChoiceBlock theme={theme} choice={choice} onResolve={(mode, withoutBackup) => store.resolveChoice(mode, { withoutBackup })} onCancel={store.cancelChoice} /> : null}
      </Section>

      {folderSwitch ? (
        <Section theme={theme} title="iCloud-Ordner">
          <View testID="sync-icloud-switch">
            <SettingsRow theme={theme} label="iCloud-Ordner (Vorschau)" hint={ICLOUD_FOLDER_HINT} stacked={stacked}>
              <Segmented
                theme={theme}
                value={folderEnabled ? 'on' : 'off'}
                options={SWITCH_OPTIONS}
                onChange={(v) => {
                  if (!running && !blocked) void store.setFolderEnabled(v === 'on');
                }}
              />
            </SettingsRow>
          </View>
          {folderUnavailable ? (
            <Text testID="sync-icloud-unavailable" style={[syncStyles.body, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>
              {folderUnavailable}
            </Text>
          ) : null}
          {folderEnabled ? <SyncProbe theme={theme} stacked={stacked} deviceId={deviceId} /> : null}
        </Section>
      ) : null}

      {/* R13-SIC1-B4: nothing to connect (the iOS app of 1.0 with the switch off or without the module) – no empty list */}
      {!folderName && !remoteAvailable && !folderAvailable ? null : !folderName ? (
        <Section theme={theme} title="Speicherort verbinden">
          <Text style={[syncStyles.hint, { fontFamily: FONT.ui, color: theme.c.muted }]}>
            {`Ein Konto, das du schon hast – kein ${APP_NAME}-Konto. Alles wird auf diesem Gerät verschlüsselt; der Schlüssel bleibt auf deinen Geräten.`}
          </Text>
          <ProviderList
            theme={theme}
            folderAvailable={folderAvailable}
            icloudFolder={folderSwitch && folderAvailable}
            remote={remoteAvailable}
            serverFolder={serverFolder}
            busy={busy || running || blocked}
            locked={blocked}
            open={panel ?? (form && !form.renew ? form.provider : undefined)}
            onOpen={openForm}
            onPickFolder={() => void store.pickFolder()}
            form={
              panel === 'server' ? (
                <ServerPanel key="server" theme={theme} busy={busy} error={formError} onConnect={() => void submit(serverFolderConnection())} onCancel={() => setPanel(undefined)} />
              ) : panel ? (
                <OAuthPanel
                  key={panel}
                  theme={theme}
                  provider={panel}
                  enabled={signInAvailable(panel)}
                  busy={busy}
                  error={formError}
                  onConnect={() => void connectOAuth(panel)}
                  onCancel={() => setPanel(undefined)}
                />
              ) : form && !form.renew ? (
                <ConnectForm key={form.provider} theme={theme} provider={form.provider} busy={busy} error={formError} onSubmit={(s) => void submit(s)} onCancel={() => setForm(undefined)} />
              ) : null
            }
          />
        </Section>
      ) : (
        <Section theme={theme} title="Speicherort">
          <SettingsRow theme={theme} label="Anbieter" hint={providerLabel} stacked={stacked} />
          {target?.account ? <SettingsRow theme={theme} label="Konto" hint={target.account} stacked={stacked} /> : null}
          <SettingsRow theme={theme} label="Ort" hint={target?.location ?? folderName} stacked={stacked} />
          {/* r13-sic2 (requirement 5): the workspace shortened and the number of items – the same as in the report */}
          <View testID="sync-workspace">
            <SettingsRow
              theme={theme}
              label="Arbeitsbereich"
              hint={`${workspaceId ? `${shortId(workspaceId)}…` : 'noch keiner'} · ${itemCount} ${itemCount === 1 ? 'Element' : 'Elemente'}`}
              stacked={stacked}
            />
          </View>
          <SettingsRow theme={theme} label="Sync-Bericht" hint="Zustand ohne Inhalte – für die Fehlersuche weitergeben" stacked={stacked}>
            <Chip
              label={copyAnswer(reportCopied, `Sync-Bericht ${COPY_WORDS.verb}`, 'Nicht kopiert')}
              theme={theme}
              onPress={() => void copyText(syncReportOfStore(Date.now(), itemCount)).then(answered(setReportCopied))}
            />
          </SettingsRow>
          {folderNotice ? (
            <Text testID="sync-folder-notice" style={[syncStyles.body, { fontFamily: FONT.ui, color: theme.c.ink2 }]}>
              {folderNotice}
            </Text>
          ) : null}
          {confirm ? (
            <DisconnectBlock theme={theme} step={confirm} busy={busy || running} onStep={setConfirm} onDone={(d) => void disconnect(d)} onCancel={() => setConfirm(undefined)} />
          ) : (
            <View style={syncStyles.chips}>
              <Chip label="Trennen …" theme={theme} onPress={running ? undefined : () => setConfirm('disconnect')} />
              {isRemote ? <Chip label="Trennen und Cloud-Daten löschen …" theme={theme} tone="danger" onPress={running ? undefined : () => setConfirm('delete')} /> : null}
            </View>
          )}
          {!isRemote ? (
            <Text style={[syncStyles.hint, { fontFamily: FONT.ui, color: theme.c.muted }]}>
              {icloudFolder ? 'Die Dateien im Ordner löschst du bei Bedarf in der App „Dateien“.' : 'Die Dateien im Ordner löschst du bei Bedarf im Datei-Explorer.'}
            </Text>
          ) : null}
        </Section>
      )}

      {folderName && encrypted ? (
        <Section theme={theme} title="Gerät hinzufügen">
          {addDevice === undefined ? (
            <SettingsRow theme={theme} label="Weiteres Gerät verbinden" hint="Zeigt den Wiederherstellungsschlüssel und die Schritte für das neue Gerät" stacked={stacked}>
              <Chip label="Gerät hinzufügen" theme={theme} onPress={() => void showAddDevice()} />
            </SettingsRow>
          ) : (
            <AddDeviceBlock theme={theme} code={addDevice} provider={target?.provider} location={target?.location} onClose={() => setAddDevice(undefined)} />
          )}
        </Section>
      ) : null}

      {deviceLines.length ? (
        <Section theme={theme} title="Geräte">
          <ListBlock theme={theme} lines={deviceLines} />
        </Section>
      ) : null}
      {issues.length ? (
        <Section theme={theme} title="Nicht übernommen">
          <ListBlock theme={theme} lines={issues} more={moreIssues} />
        </Section>
      ) : null}
      {deviceId ? (
        <View style={styles.footer}>
          <Text style={[syncStyles.hint, { fontFamily: FONT.mono, color: theme.c.muted }]}>{`Gerät ${deviceId.slice(0, 8)}`}</Text>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  state: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  stateIcon: { width: 40, height: 40, borderRadius: RADIUS.surface, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  stateText: { flex: 1, minWidth: 0, gap: 1 },
  stateLabel: { fontSize: TYPE.cardTitle, lineHeight: LINE.cardTitle },
  footer: { paddingVertical: 12 },
});
