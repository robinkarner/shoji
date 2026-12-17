// The page „Sync & Geräte“ (r13-s2 requirements 5 and 6; before: Einstellungen › „Sync (experimentell)“, r13-s1 requirement 12):
// the state in one word, „Speicherort verbinden“ (iCloud „bald“ and not selectable; r13-s3a: OneDrive, Dropbox, Google Drive
// „noch nicht freigeschaltet“ with their explanation, switched on with „Mit OneDrive verbinden“ resp. „Mit Dropbox verbinden“
// through syncStore.signIn; r13-s3b: Google Drive a real row too, in the browser with the note on its hourly confirmation, not in
// the app; an ended sign-in of OneDrive, Dropbox or Google Drive renews with a button, not a form; GitHub,
// Nextcloud/WebDAV with a form that checks its input first; the folder only where the platform can), connected: provider,
// account, place, „Trennen …“ (one question) and „Trennen und Cloud-Daten löschen …“ (two questions, Esc one step back),
// „Verbindung erneuern“ after an expired login, „Gerät hinzufügen“ with the recovery key, the device list; the blocks from r13-s1
// and r13-s1b (recovery key once – Esc swallowed –, join, other workspace, schema gate, changed manifest, plain-text test
// folder); the cloud at the avatar per state; the settings row leading to the page. The sync store is a stand-in – the flows
// are tested in tests/unit/syncStore.test.ts and syncRemote.test.ts.

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { CREATE_EMPTY_TEXT, MANIFEST_CHANGED_TEXT, NEWER_VERSION_TEXT, WAITING_TEXT } from '@/core/sync/workspace';
import { SyncBadge } from '@/ui/app/SyncBadge';
import { closeTopEscapeLayer, escapeLayerCount } from '@/ui/settings/escapeLayers';
import { deviceLine, ICLOUD_FOLDER_HINT, SyncPage } from '@/ui/settings/SyncPage';
import { SyncSection } from '@/ui/settings/SyncSection';
import { OAuthPanel, ProviderList } from '@/ui/settings/SyncProviders';

import { drawn, makeTheme } from './helpers';

const mockTheme = makeTheme('lite');

type Prompt = { kind: 'recovery-key'; code: string } | { kind: 'join'; error?: string } | { kind: 'foreign' } | { kind: 'tampered' } | { kind: 'create' } | undefined;
type Outcome = { kind: string; message?: string };

const mockSync = {
  state: {
    available: true,
    folderAvailable: false,
    loaded: true,
    unavailableReason: undefined,
    folderName: undefined as string | undefined,
    target: undefined as { provider: string; providerLabel: string; account: string; location: string } | undefined,
    connected: false,
    running: false,
    choice: undefined,
    status: undefined,
    error: undefined as string | undefined,
    problem: undefined as string | undefined,
    deviceId: 'dev-a-123456789',
    devices: undefined as { deviceId: string; name: string; platform: string; appVersion: string; schemaVersion: number; lastSyncAt: string }[] | undefined,
    prompt: undefined as Prompt,
    readOnly: false,
    encrypted: undefined as boolean | undefined,
    blocked: false,
    load: jest.fn(async () => {}),
    pickFolder: jest.fn(async (): Promise<Outcome> => ({ kind: 'skipped' })),
    syncNow: jest.fn(async (): Promise<Outcome> => ({ kind: 'skipped' })),
    resolveChoice: jest.fn(async () => ({ kind: 'skipped' })),
    cancelChoice: jest.fn(() => {}),
    forgetFolder: jest.fn(async () => {}),
    submitRecoveryKey: jest.fn(async (_code: string) => ({ kind: 'skipped' })),
    reconnectWorkspace: jest.fn(async () => ({ kind: 'skipped' })),
    dismissPrompt: jest.fn(() => {}),
    connect: jest.fn(async (_spec: unknown): Promise<Outcome> => ({ kind: 'synced' })),
    disconnect: jest.fn(async (_o?: { deleteCloud?: boolean }): Promise<Outcome> => ({ kind: 'skipped' })),
    recoveryCode: jest.fn(async (): Promise<string | undefined> => undefined),
    renewalInput: jest.fn(() => ({ provider: 'github', repo: 'anna/kalender-sync', dir: 'daten', token: '' })),
    prepareToLeave: jest.fn(async () => {}),
    signIn: jest.fn(async (_p: string, _o?: { purpose?: string; returnTo?: string }): Promise<Outcome & { reason?: string }> => ({ kind: 'skipped', reason: 'signing-in' })),
    renewSignIn: jest.fn(async (_r?: string): Promise<Outcome & { reason?: string }> => ({ kind: 'skipped', reason: 'signing-in' })),
    waiting: undefined as { since: number; long: boolean; canUpload: boolean; devices?: { deviceId: string; name: string; files: number }[] } | undefined,
    confirmCreate: jest.fn(async (): Promise<Outcome> => ({ kind: 'skipped' })),
    keepWaiting: jest.fn(() => {}),
    uploadAnyway: jest.fn(async (): Promise<Outcome> => ({ kind: 'skipped' })),
    // r13-sic2
    skipWaitingDevice: jest.fn(async (_id: string): Promise<Outcome> => ({ kind: 'synced' })),
    otherTab: false,
    workspaceId: undefined as string | undefined,
    cloud: undefined as
      | { place: string; summary?: { waiting: number; uploading: number; uploadUnknown: number; uploadError?: 'quota' | 'server' | 'unavailable' | 'other'; conflictVersions: number; copies: number; manifestCopies: number }; waits: { deviceId: string; name: string; kind: 'waiting' | 'incomplete'; files: number; read: number; target: number; fingerprint: string; free?: true }[] }
      | undefined,
    folderSwitch: false,
    folderEnabled: false,
    folderNotice: undefined as string | undefined,
    remoteAvailable: true,
    folderUnavailable: undefined as string | undefined,
    setFolderEnabled: jest.fn(async (_on: boolean) => {}),
  },
};

const mockSignIn = {
  enabled: new Set<string>(),
};

const mockPush = jest.fn();

jest.mock('@/ui/state/syncStore', () => {
  const s = () => mockSync.state;
  const use = (sel: (x: unknown) => unknown) => sel(s());
  use.getState = s;
  const indicator = (x: typeof mockSync.state) =>
    !x.folderName ? 'off' : x.running ? 'syncing' : x.prompt || x.choice || x.readOnly || !x.connected ? 'action' : x.problem === 'offline' ? 'offline' : x.problem || x.error ? 'action' : 'current';
  const labels = { off: 'Nicht verbunden', current: 'Aktuell', syncing: 'Gleicht ab …', offline: 'Offline', action: 'Aktion nötig' };
  // r13-sic2: the state in words – waiting for another device's files names the cloud and the files
  const stateLabel = (x: typeof mockSync.state) =>
    x.waiting?.devices?.length && !x.waiting.long ? `Wartet auf ${x.cloud?.place ?? 'iCloud'} (${x.waiting.devices.reduce((n, d) => n + d.files, 0)} Dateien)` : labels[indicator(x) as keyof typeof labels];
  return { useSyncStore: use, syncIndicator: indicator, syncStateLabel: stateLabel, SYNC_INDICATOR_LABEL: labels };
});
jest.mock('@/ui/state/appStore', () => jest.requireActual('./appStoreMock'));
jest.mock('@/ui/theme/useTheme', () => ({ useTheme: () => mockTheme }));
// r14-gf17 (GF17 requirement 4): the app's words („Teilen …“, no „Kopiert“) stay the real ones
jest.mock('@/platform/clipboard', () => ({ ...jest.requireActual<object>('@/platform/clipboard'), copyText: jest.fn(async () => true) }));
jest.mock('@/platform/sync', () => ({
  safariDeletesStorage: () => false,
  signInAvailable: (p: string) => mockSignIn.enabled.has(p),
}));
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));

const CODE = 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ01-2345-6789-0ABC';
const GITHUB = { provider: 'github', providerLabel: 'GitHub', account: 'anna', location: 'anna/kalender-sync › daten' };

function connected(over: Partial<typeof mockSync.state> = {}) {
  Object.assign(mockSync.state, { folderName: 'GitHub · anna/kalender-sync › daten', target: GITHUB, connected: true, encrypted: true }, over);
}

describe('SyncPage', () => {
  beforeEach(() => {
    Object.assign(mockSync.state, {
      folderAvailable: false,
      folderName: undefined,
      target: undefined,
      connected: false,
      running: false,
      error: undefined,
      problem: undefined,
      devices: undefined,
      prompt: undefined,
      readOnly: false,
      encrypted: undefined,
      blocked: false,
      waiting: undefined,
      folderSwitch: false,
      folderEnabled: false,
      folderNotice: undefined,
      remoteAvailable: true,
      folderUnavailable: undefined,
      otherTab: false,
      workspaceId: undefined,
      cloud: undefined,
    });
    for (const fn of Object.values(mockSync.state)) if (typeof fn === 'function' && 'mockClear' in fn) (fn as jest.Mock).mockClear();
    mockPush.mockClear();
  });

  it('r13-sic2: Arbeitsbereich gekürzt mit Elementzahl, „Sync-Bericht teilen …“ (ohne Namen), Hinweise zu Lücken, Kopien und Upload-Fehler, ein zweiter Tab', async () => {
    const folderTarget = { provider: 'folder', providerLabel: 'Ordner', account: '', location: 'iCloud Drive › Geheim' };
    connected({
      target: folderTarget,
      folderName: 'iCloud Drive › Geheim',
      workspaceId: '7f3a9c21-5b6d-4e8f-9a0b-1c2d3e4f5a6b',
      devices: [{ deviceId: 'dev-pc-1234567', name: 'Arbeits-PC', platform: 'web', appVersion: '1.0.0', schemaVersion: 6, lastSyncAt: '2026-11-14T08:00:00.000Z' }],
      cloud: {
        place: 'iCloud',
        summary: { waiting: 0, uploading: 0, uploadUnknown: 0, uploadError: 'quota', conflictVersions: 1, copies: 2, manifestCopies: 0 },
        waits: [{ deviceId: 'dev-pc-1234567', name: 'Arbeits-PC', kind: 'incomplete', files: 2, read: 3, target: 5, fingerprint: '' }],
      },
      otherTab: true,
    });
    const view = await render(<SyncPage stacked={false} />);
    expect(screen.getByTestId('sync-workspace')).toHaveTextContent(/7f3a9c21… · 0 Elemente/);
    expect(screen.getByTestId('sync-workspace')).not.toHaveTextContent(/5b6d/);
    expect(screen.getByTestId('sync-cloud-gap-dev-pc-1234567')).toHaveTextContent('Unvollständig: Gerät Arbeits-PC (2 Dateien)');
    expect(screen.getByTestId('sync-cloud-upload-error')).toHaveTextContent(/iCloud ist voll/);
    expect(screen.getByTestId('sync-cloud-copies')).toHaveTextContent(/^Im Ordner: 1 Konfliktversion, 2 Kopien – nichts geht verloren/);
    expect(screen.getByTestId('sync-other-tab')).toHaveTextContent(/anderen Tab/);
    const { copyText } = jest.requireMock<{ copyText: jest.Mock }>('@/platform/clipboard');
    // r14-gf17 (GF17 requirement 4, F-9): in the app the report is shared – „Sync-Bericht teilen …“, and the button says no
    // „Kopiert“ afterwards (the share sheet was the answer; the web keeps „kopieren“ / „Kopiert“, sync-bericht.spec.ts)
    await fireEvent.press(screen.getByRole('button', { name: 'Sync-Bericht teilen …' }));
    const report = String(copyText.mock.calls.at(-1)?.[0]);
    expect(report).toContain('Arbeitsbereich: 7f3a9c21…');
    expect(report).toContain('Speicherart: Ordner im Browser');
    for (const secret of ['Geheim', 'Arbeits-PC', '5b6d-4e8f']) expect(report).not.toContain(secret);
    expect(await screen.findByRole('button', { name: 'Sync-Bericht teilen …' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Kopiert' })).toBeNull();
    await view.unmount();
  });

  it('r13-sic2 (P-SIC2-2): wartet auf die Dateien eines Geräts – nach 10 Minuten „Weiter warten“ oder „Ohne Gerät „PC“ weiter“', async () => {
    const folderTarget = { provider: 'folder', providerLabel: 'Ordner', account: '', location: 'iCloud Drive › Shoji' };
    connected({ target: folderTarget, folderName: 'iCloud Drive › Shoji', cloud: { place: 'iCloud', waits: [] }, waiting: { since: Date.now(), long: false, canUpload: false, devices: [{ deviceId: 'dev-pc', name: 'PC', files: 2 }] } });
    let view = await render(<SyncPage stacked={false} />);
    expect(screen.getByTestId('sync-state-label')).toHaveTextContent('Wartet auf iCloud (2 Dateien)');
    expect(screen.getByTestId('sync-waiting')).toHaveTextContent(/Dateien von Gerät „PC“ \(2 Dateien\) sind noch nicht ganz da/);
    expect(screen.queryByRole('button', { name: 'Ohne Gerät „PC“ weiter' })).toBeNull();
    await view.unmount();
    mockSync.state.waiting = { since: Date.now() - 11 * 60_000, long: true, canUpload: false, devices: [{ deviceId: 'dev-pc', name: 'PC', files: 2 }] };
    view = await render(<SyncPage stacked={false} />);
    expect(screen.queryByRole('button', { name: 'Trotzdem hochladen' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Ohne Gerät „PC“ weiter' }));
    expect(mockSync.state.skipWaitingDevice).toHaveBeenCalledWith('dev-pc');
    await fireEvent.press(screen.getByRole('button', { name: 'Weiter warten' }));
    expect(mockSync.state.keepWaiting).toHaveBeenCalledTimes(1);
    await view.unmount();
  });

  it('r13-su1 (V-4): an empty folder of a cloud client asks before a new workspace; waiting for the store, after 10 minutes the choice', async () => {
    const folderTarget = { provider: 'folder', providerLabel: 'Ordner', account: '', location: 'iCloud Drive › Shoji' };
    connected({ target: folderTarget, folderName: 'iCloud Drive › Shoji', prompt: { kind: 'create' } });
    let view = await render(<SyncPage stacked={false} />);
    expect(screen.getByText(CREATE_EMPTY_TEXT)).toBeOnTheScreen();
    // r13-st1 (R13-L-1): the harmless key first – „Erneut prüfen“, then „Neu anlegen“, then „Anderen Ordner wählen“
    const block = within(screen.getByTestId('sync-create'));
    const keys = block.getAllByRole('button');
    expect(['Erneut prüfen', 'Neu anlegen', 'Anderen Ordner wählen'].map((name) => keys.indexOf(block.getByRole('button', { name })))).toEqual([0, 1, 2]);
    await fireEvent.press(screen.getByRole('button', { name: 'Neu anlegen' }));
    expect(mockSync.state.confirmCreate).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Erneut prüfen' }));
    expect(mockSync.state.syncNow).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Anderen Ordner wählen' }));
    expect(mockSync.state.pickFolder).toHaveBeenCalledTimes(1);
    await view.unmount();

    mockSync.state.prompt = undefined;
    mockSync.state.waiting = { since: Date.now(), long: false, canUpload: true };
    view = await render(<SyncPage stacked={false} />);
    expect(screen.getByText(WAITING_TEXT)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Trotzdem hochladen' })).toBeNull();
    await view.unmount();

    mockSync.state.waiting = { since: Date.now() - 11 * 60_000, long: true, canUpload: true };
    view = await render(<SyncPage stacked={false} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Weiter warten' }));
    expect(mockSync.state.keepWaiting).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Trotzdem hochladen' }));
    expect(mockSync.state.uploadAnyway).not.toHaveBeenCalled(); // a second step first
    await fireEvent.press(screen.getByRole('button', { name: 'Ja, hochladen' }));
    expect(mockSync.state.uploadAnyway).toHaveBeenCalledTimes(1);
    await view.unmount();

    // traces without a manifest: nothing to upload into, only waiting or another folder
    mockSync.state.waiting = { since: Date.now() - 11 * 60_000, long: true, canUpload: false };
    view = await render(<SyncPage stacked={false} />);
    expect(screen.queryByRole('button', { name: 'Trotzdem hochladen' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Anderen Ordner wählen' })).toBeOnTheScreen();
    await view.unmount();
  });

  it('r13-sr1: the first-sync choice – three ways in a fixed order, the preselected one named; „Zusammenführen“ confirmed without danger; a failed backup asks to go on without', async () => {
    const counts = (items: number) => ({ columns: 2, timeRanges: 1, items, documents: 0, canvases: 1, canvasCards: 0 });
    const state = mockSync.state as unknown as { choice: unknown };
    state.choice = { reason: 'first', folder: counts(12), local: counts(3), devices: 1, preset: 'merge' };
    connected();
    let view = await render(<SyncPage stacked={false} />);
    const ways = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel ?? '').filter((l: string) => /Zusammenführen|übernehmen|hochladen/.test(l));
    expect(ways).toEqual(['Zusammenführen (vorgewählt)']);
    expect(screen.getByText('Stand aus dem Ordner übernehmen')).toBeOnTheScreen();
    expect(screen.getByText('Diesen Stand hochladen')).toBeOnTheScreen();
    expect(screen.getByText(/^Vorgewählt: „Zusammenführen“\. Beide Stände kommen zusammen, auf allen Geräten/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Zusammenführen (vorgewählt)' }));
    expect(mockSync.state.resolveChoice).not.toHaveBeenCalled(); // a second step first
    expect(screen.getByText(/Vorher sichert Shoji den Stand dieses Geräts\.$/)).toBeOnTheScreen();
    mockSync.state.resolveChoice.mockResolvedValueOnce({ kind: 'skipped', reason: 'backup-failed', message: 'Kein Speicher frei.' } as never);
    await fireEvent.press(screen.getByRole('button', { name: 'Ja, zusammenführen' }));
    await act(async () => {});
    expect(mockSync.state.resolveChoice).toHaveBeenLastCalledWith('merge', { withoutBackup: false });
    expect(screen.getByText('Die Sicherung vorher ist nicht möglich: Kein Speicher frei. Ohne Sicherung fortfahren?')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Ohne Sicherung zusammenführen' }));
    expect(mockSync.state.resolveChoice).toHaveBeenLastCalledWith('merge', { withoutBackup: true });
    // Esc: back to the ways, then the choice is cancelled
    await act(async () => void closeTopEscapeLayer());
    expect(screen.getByRole('button', { name: 'Zusammenführen (vorgewählt)' })).toBeOnTheScreen();
    await view.unmount();

    // P-SR1-5: bound to another workspace before – „übernehmen“ preselected, the earlier workspace named with its items
    state.choice = { reason: 'first', folder: counts(12), local: counts(7), devices: 1, preset: 'adopt', previous: 'Probe' };
    view = await render(<SyncPage stacked={false} />);
    expect(screen.getByText('Dieses Gerät war bisher mit „Probe“ verbunden – die 7 Elemente hier stammen von dort.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Stand aus dem Ordner übernehmen (vorgewählt)' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Zusammenführen' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Ja, zusammenführen' }));
    expect(mockSync.state.resolveChoice).toHaveBeenLastCalledWith('merge', { withoutBackup: false });
    await view.unmount();
    state.choice = undefined;
  });

  it('R14-WN2-B3: „Zusammenführen“ names before what does not fit and where it goes – under the preselected way and in its confirmation, not for „übernehmen“', async () => {
    const counts = (items: number) => ({ columns: 2, timeRanges: 1, items, documents: 0, canvases: 1, canvasCards: 0 });
    const state = mockSync.state as unknown as { choice: unknown };
    const line = 'Zeitbereich „Frühdienst“ 08:00–12:00 überschneidet sich mit „Morgens“ 07:00–09:00: 1 Element kommt in „Morgens“';
    state.choice = { reason: 'first', folder: counts(12), local: counts(3), devices: 1, preset: 'merge', mergeFit: [line] };
    connected();
    let view = await render(<SyncPage stacked={false} />);
    expect(screen.getByText(line)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Zusammenführen (vorgewählt)' }));
    expect(screen.getByRole('button', { name: 'Ja, zusammenführen' })).toBeOnTheScreen();
    expect(screen.getByText(line)).toBeOnTheScreen();
    await view.unmount();
    // „übernehmen“ preselected: the line only once „Zusammenführen“ is chosen, never in the confirmation of „übernehmen“
    state.choice = { reason: 'first', folder: counts(12), local: counts(3), devices: 1, preset: 'adopt', mergeFit: [line] };
    view = await render(<SyncPage stacked={false} />);
    expect(screen.queryByText(line)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Stand aus dem Ordner übernehmen (vorgewählt)' }));
    expect(screen.queryByText(line)).toBeNull();
    await act(async () => void closeTopEscapeLayer());
    await fireEvent.press(screen.getByRole('button', { name: 'Zusammenführen' }));
    expect(screen.getByText(line)).toBeOnTheScreen();
    await view.unmount();
    state.choice = undefined;
  });

  it('R13-SR1-B4: while the backup and the run of a chosen way go on, the choice locks its buttons like the import and the restore – a second tap starts nothing, Esc waits', async () => {
    const counts = (items: number) => ({ columns: 2, timeRanges: 1, items, documents: 0, canvases: 1, canvasCards: 0 });
    const state = mockSync.state as unknown as { choice: unknown };
    state.choice = { reason: 'first', folder: counts(12), local: counts(3), devices: 1, preset: 'merge' };
    connected();
    let finish: (o: { kind: 'failed'; message: string }) => void = () => undefined;
    mockSync.state.resolveChoice.mockImplementationOnce((() => new Promise((r) => (finish = r))) as never);
    const view = await render(<SyncPage stacked={false} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Zusammenführen (vorgewählt)' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Ja, zusammenführen' }));
    expect(mockSync.state.resolveChoice).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Ja, zusammenführen' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Zurück' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Ja, zusammenführen' }));
    await act(async () => void closeTopEscapeLayer());
    expect(mockSync.state.resolveChoice).toHaveBeenCalledTimes(1);
    expect(mockSync.state.cancelChoice).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Ja, zusammenführen' })).toBeOnTheScreen(); // Esc did not go back meanwhile
    // the run ends (here: failed, the choice stays) – the buttons work again
    await act(async () => finish({ kind: 'failed', message: 'Ordner offline' }));
    expect(screen.getByRole('button', { name: 'Ja, zusammenführen' })).not.toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Ja, zusammenführen' }));
    expect(mockSync.state.resolveChoice).toHaveBeenCalledTimes(2);
    await view.unmount();
    state.choice = undefined;
  });

  it('not connected: iCloud „bald“, the OAuth providers „noch nicht freigeschaltet“, GitHub and WebDAV; the folder only where it works', async () => {
    const view = await render(<SyncPage stacked={false} />);
    expect(screen.getByTestId('sync-state-label')).toHaveTextContent('Nicht verbunden');
    expect(screen.getByRole('button', { name: 'iCloud – bald' })).toBeDisabled();
    for (const name of ['OneDrive', 'Dropbox', 'Google Drive']) {
      const row = screen.getByRole('button', { name: `${name} – noch nicht freigeschaltet` });
      expect(row).toBeEnabled();
      await fireEvent.press(row);
      expect(screen.getByText(`${name} ist in dieser Version noch nicht freigeschaltet. Bis dahin gehen GitHub, Nextcloud oder ein Ordner.`)).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: `Mit ${name} verbinden` })).toBeNull();
    }
    expect(mockSync.state.signIn).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'GitHub' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Nextcloud / WebDAV' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Ordner' })).toBeNull();
    await view.unmount();
    mockSync.state.folderAvailable = true;
    await render(<SyncPage stacked={false} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Ordner' }));
    expect(mockSync.state.pickFolder).toHaveBeenCalledTimes(1);
  });

  it('r13-sic1: no switch where the platform has none (web) – the page as before', async () => {
    await render(<SyncPage stacked={false} />);
    expect(screen.queryByTestId('sync-icloud-switch')).toBeNull();
    expect(screen.queryByText(ICLOUD_FOLDER_HINT)).toBeNull();
  });

  it('r13-sic1: the iOS switch „iCloud-Ordner (Vorschau)“ – Aus | An, default off; on, the row „iCloud-Ordner“ instead of „iCloud – bald“', async () => {
    mockSync.state.folderSwitch = true;
    let view = await render(<SyncPage stacked={false} />);
    expect(screen.getByText('iCloud-Ordner (Vorschau)')).toBeOnTheScreen();
    expect(screen.getByText('Wähle in iCloud Drive einen Ordner, zum Beispiel ‚Shoji‘. Wähle auf jedem Gerät denselben.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'iCloud – bald' })).toBeDisabled(); // off: as before
    expect(screen.queryByRole('button', { name: 'iCloud-Ordner' })).toBeNull();
    await fireEvent.press(screen.getByLabelText('iCloud-Ordner an'));
    expect(mockSync.state.setFolderEnabled).toHaveBeenCalledWith(true);
    await view.unmount();

    Object.assign(mockSync.state, { folderEnabled: true, folderAvailable: true });
    view = await render(<SyncPage stacked={false} />);
    expect(screen.queryByRole('button', { name: 'iCloud – bald' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'iCloud-Ordner' }));
    expect(mockSync.state.pickFolder).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByLabelText('iCloud-Ordner aus'));
    expect(mockSync.state.setFolderEnabled).toHaveBeenLastCalledWith(false);
    await view.unmount();

    // connected to a folder outside iCloud Drive: the place says so, files are deleted in the app „Dateien“
    connected({ target: { provider: 'folder', providerLabel: 'Ordner', account: '', location: 'Lokal' }, folderName: 'Lokal', folderNotice: 'Dieser Ordner liegt nur auf diesem Gerät.' });
    await render(<SyncPage stacked={false} />);
    expect(screen.getByTestId('sync-folder-notice')).toHaveTextContent('Dieser Ordner liegt nur auf diesem Gerät.');
    expect(screen.getByText('Ordner auf diesem Gerät')).toBeOnTheScreen();
    expect(screen.getByText('Die Dateien im Ordner löschst du bei Bedarf in der App „Dateien“.')).toBeOnTheScreen();
  });

  it('R13-SIC1-B4 and B7: the iOS app of 1.0 – no HTTP provider; off nothing to connect, on only „iCloud-Ordner“; a build without the module says so', async () => {
    Object.assign(mockSync.state, { folderSwitch: true, remoteAvailable: false });
    let view = await render(<SyncPage stacked={false} />);
    expect(screen.getByText('iCloud-Ordner (Vorschau)')).toBeOnTheScreen();
    expect(screen.queryByText('Speicherort verbinden')).toBeNull(); // off: no list with only „iCloud – bald“
    for (const name of ['GitHub', 'Nextcloud / WebDAV', 'iCloud – bald']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByTestId('sync-icloud-unavailable')).toBeNull();
    await view.unmount();

    Object.assign(mockSync.state, { folderEnabled: true, folderAvailable: true });
    view = await render(<SyncPage stacked={false} />);
    expect(screen.getAllByTestId(/^sync-provider-/).map((r) => r.props.testID)).toEqual(['sync-provider-folder']);
    await fireEvent.press(screen.getByRole('button', { name: 'iCloud-Ordner' }));
    expect(mockSync.state.pickFolder).toHaveBeenCalledTimes(1);
    for (const name of ['OneDrive – noch nicht freigeschaltet', 'GitHub', 'Nextcloud / WebDAV']) expect(screen.queryByRole('button', { name })).toBeNull();
    await view.unmount();

    // fallback b of R3-E4: switched on, no module in the build
    const MISSING = 'Diese Version enthält den iCloud-Ordner nicht. Export und Import gehen weiter.';
    Object.assign(mockSync.state, { folderAvailable: false, folderUnavailable: MISSING });
    await render(<SyncPage stacked={false} />);
    expect(screen.getByTestId('sync-icloud-unavailable')).toHaveTextContent(MISSING);
    expect(screen.queryByText('Speicherort verbinden')).toBeNull();
    expect(screen.queryByRole('button', { name: 'iCloud-Ordner' })).toBeNull();
  });

  it('Los 1.1-W W2: „Ordner auf diesem Server“ never in the app – the probe says no there, and the list leaves the row out even when told yes', async () => {
    await render(<SyncPage stacked={false} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByRole('button', { name: 'GitHub' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Ordner auf diesem Server' })).toBeNull();
    const view = await render(<ProviderList theme={mockTheme} folderAvailable={false} serverFolder busy={false} onOpen={() => undefined} onPickFolder={() => undefined} />);
    expect(view.getByRole('button', { name: 'GitHub' })).toBeOnTheScreen();
    expect(view.queryByRole('button', { name: 'Ordner auf diesem Server' })).toBeNull();
  });

  it('r13-sip: the probe stands under the switch only with it on (iOS app); off and on the web there is none', async () => {
    let view = await render(<SyncPage stacked={false} />);
    expect(screen.queryByTestId('sync-probe')).toBeNull(); // no switch (web)
    await view.unmount();
    mockSync.state.folderSwitch = true;
    view = await render(<SyncPage stacked={false} />);
    expect(screen.queryByTestId('sync-probe')).toBeNull(); // switch off
    expect(screen.queryByRole('button', { name: 'Probe starten' })).toBeNull();
    await view.unmount();
    mockSync.state.folderEnabled = true;
    await render(<SyncPage stacked={false} />);
    for (const name of ['Probe starten', 'Lasttest', 'Probe-Bericht teilen …']) expect(screen.getByRole('button', { name })).toBeOnTheScreen();
  });

  it('r13-ad1 (AD-E10): the demo version says it does not sync; every place to connect and „Beitreten“ stay visible and disabled', async () => {
    mockSignIn.enabled.add('onedrive');
    Object.assign(mockSync.state, { blocked: true, folderAvailable: true, prompt: { kind: 'join' } });
    await render(<SyncPage stacked={false} />);
    expect(screen.getByTestId('sync-demo-hint')).toHaveTextContent('In der Werbe-Version gleicht Shoji nicht ab.');
    // R13-AD1-B2: locked rows look locked – the name in the hint's muted colour (not ink), no pill and no arrow
    const colorOf = (text: string) => StyleSheet.flatten(screen.getByText(text).props.style).color;
    const muted = colorOf('Privates Repo mit Zugriffsschlüssel – jeder Abgleich ein Commit');
    for (const name of ['GitHub', 'Nextcloud / WebDAV', 'Ordner', 'OneDrive']) {
      const row = screen.getByRole('button', { name: new RegExp(`^${name.replace('/', '\\/')}`) });
      expect(row).toBeDisabled();
      expect(row.props.accessibilityLabel).toBe(name);
      expect(colorOf(name)).toBe(muted);
      await fireEvent.press(row);
    }
    expect(screen.queryByText('noch nicht freigeschaltet')).toBeNull();
    expect(mockSync.state.pickFolder).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Verbinden' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mit OneDrive verbinden' })).toBeNull();
    const join = screen.getByRole('button', { name: 'Beitreten' });
    expect(join).toBeDisabled();
    await fireEvent.press(join);
    expect(mockSync.state.submitRecoveryKey).not.toHaveBeenCalled();
    mockSignIn.enabled.delete('onedrive');
  });

  it('r13-s3a: OneDrive switched on – the explanation and „Mit OneDrive verbinden“ (syncStore.signIn); a failure stays at the panel', async () => {
    mockSignIn.enabled = new Set(['onedrive']);
    const view = await render(<SyncPage stacked={false} />);
    await fireEvent.press(screen.getByRole('button', { name: 'OneDrive' }));
    // (the text shell's break mark after „/“, r14-kt)
    expect(screen.getByText(/^Shoji sieht nur den Ordner „Apps\/​Shoji“ in deinem OneDrive und legt dort nur Verschlüsseltes ab/)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Dropbox – noch nicht freigeschaltet' })).toBeOnTheScreen();
    mockSync.state.signIn.mockResolvedValueOnce({ kind: 'failed', message: 'Die Anmeldung braucht den Sitzungsspeicher des Browsers.' });
    await fireEvent.press(screen.getByRole('button', { name: 'Mit OneDrive verbinden' }));
    expect(mockSync.state.signIn).toHaveBeenCalledWith('onedrive', { purpose: 'connect', returnTo: '/sync' });
    expect(await screen.findByTestId('sync-form-error')).toHaveTextContent(/Sitzungsspeicher/);
    expect(mockSync.state.connect).not.toHaveBeenCalled(); // connecting happens on the return, through syncStore.connect
    // the page leaves for the provider: the button says so and stays locked
    await fireEvent.press(screen.getByRole('button', { name: 'Mit OneDrive verbinden' }));
    expect(await screen.findByText('Leitet weiter …')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Mit OneDrive verbinden' })).toBeNull();
    expect(escapeLayerCount()).toBe(1);
    await act(async () => void closeTopEscapeLayer());
    expect(screen.queryByTestId('sync-oauth-onedrive')).toBeNull();
    mockSignIn.enabled = new Set();
    await view.unmount();
  });

  it('r13-s3a: Dropbox switched on (Google Drive stays off); in the app the finished sign-in connects and the panel closes', async () => {
    mockSignIn.enabled = new Set(['onedrive', 'dropbox']);
    const view = await render(<SyncPage stacked={false} />);
    expect(screen.getByRole('button', { name: 'Google Drive – noch nicht freigeschaltet' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Dropbox' }));
    expect(screen.getByText(/nur den Ordner „Apps\/​Shoji“ in deiner Dropbox/)).toBeOnTheScreen();
    mockSync.state.signIn.mockResolvedValueOnce({ kind: 'synced' });
    await fireEvent.press(screen.getByRole('button', { name: 'Mit Dropbox verbinden' }));
    expect(mockSync.state.signIn).toHaveBeenCalledWith('dropbox', { purpose: 'connect', returnTo: '/sync' });
    expect(screen.queryByTestId('sync-oauth-dropbox')).toBeNull();
    // „Anmeldung abgebrochen.“ (app: Abbrechen in the sheet) stays at the panel
    await fireEvent.press(screen.getByRole('button', { name: 'Dropbox' }));
    mockSync.state.signIn.mockResolvedValueOnce({ kind: 'failed', message: 'Anmeldung abgebrochen.' });
    await fireEvent.press(screen.getByRole('button', { name: 'Mit Dropbox verbinden' }));
    expect(await screen.findByTestId('sync-form-error')).toHaveTextContent('Anmeldung abgebrochen.');
    mockSignIn.enabled = new Set();
    await view.unmount();
  });

  it('r13-s3a: an ended sign-in of OneDrive or Dropbox – „Aktion nötig“ and „Verbindung erneuern“ as a button (one sign-in), no form', async () => {
    for (const target of [
      { provider: 'onedrive', providerLabel: 'OneDrive', account: 'anna@outlook.com', location: 'Apps/Shoji in deinem OneDrive' },
      { provider: 'dropbox', providerLabel: 'Dropbox', account: 'anna@example.org', location: 'App-Ordner in deiner Dropbox' },
    ]) {
      connected({ folderName: `${target.providerLabel} · ${target.location}`, target, problem: 'auth', error: `Die Anmeldung bei ${target.providerLabel} ist abgelaufen oder ungültig. Bitte die Verbindung erneuern.` });
      const view = await render(<SyncPage stacked={false} />);
      expect(screen.getByTestId('sync-state-label')).toHaveTextContent('Aktion nötig');
      expect(screen.getByText(target.account)).toBeOnTheScreen();
      expect(screen.getByText(drawn(target.location))).toBeOnTheScreen();
      await fireEvent.press(screen.getByRole('button', { name: 'Verbindung erneuern' }));
      expect(mockSync.state.renewSignIn).toHaveBeenLastCalledWith('/sync');
      expect(screen.queryByLabelText('Zugriffsschlüssel')).toBeNull();
      expect(mockSync.state.renewalInput).not.toHaveBeenCalled();
      await view.unmount();
    }
    // without a problem no renewal button
    connected({ target: { provider: 'dropbox', providerLabel: 'Dropbox', account: 'anna@example.org', location: 'App-Ordner in deiner Dropbox' }, problem: undefined, error: undefined });
    await render(<SyncPage stacked={false} />);
    expect(screen.queryByRole('button', { name: 'Verbindung erneuern' })).toBeNull();
  });

  it('R13-S3A-B6: a renewal that ends without a connection says why under its button; a failed run that already stands as the message is not repeated', async () => {
    const expired = 'Die Anmeldung bei Dropbox ist abgelaufen oder ungültig. Bitte die Verbindung erneuern.';
    const target = { provider: 'dropbox', providerLabel: 'Dropbox', account: 'anna@example.org', location: 'App-Ordner in deiner Dropbox' };
    connected({ folderName: 'Dropbox · App-Ordner in deiner Dropbox', target, problem: 'auth', error: expired });
    await render(<SyncPage stacked={false} />);
    // the app: cancelled in the sign-in sheet
    mockSync.state.renewSignIn.mockResolvedValueOnce({ kind: 'failed', message: 'Anmeldung abgebrochen.' });
    await fireEvent.press(screen.getByRole('button', { name: 'Verbindung erneuern' }));
    expect(await screen.findByTestId('sync-renew-error')).toHaveTextContent('Anmeldung abgebrochen.');
    expect(screen.getByRole('button', { name: 'Verbindung erneuern' })).toBeOnTheScreen();
    // the run after the renewal failed: its message stands as the state's message (and in the toast) – not a second time
    mockSync.state.renewSignIn.mockResolvedValueOnce({ kind: 'failed', message: expired });
    await fireEvent.press(screen.getByRole('button', { name: 'Verbindung erneuern' }));
    expect(screen.queryByTestId('sync-renew-error')).toBeNull();
    expect(screen.getByTestId('sync-error')).toHaveTextContent(expired);
  });

  it('r13-s3b: Google Drive switched on – the explanation (hidden app folder), „Mit Google Drive verbinden“; in the browser the hourly note, in the app none', async () => {
    mockSignIn.enabled = new Set(['gdrive']);
    const view = await render(<SyncPage stacked={false} />);
    expect(screen.getByRole('button', { name: 'OneDrive – noch nicht freigeschaltet' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Google Drive' }));
    expect(screen.getByText(/nur einen unsichtbaren App-Bereich in deinem Google Drive und legt dort nur Verschlüsseltes ab/)).toBeOnTheScreen();
    // Jest runs as the app: no note on the hourly confirmation
    expect(screen.queryByTestId('sync-oauth-note-gdrive')).toBeNull();
    mockSync.state.signIn.mockResolvedValueOnce({ kind: 'skipped', reason: 'signing-in' });
    await fireEvent.press(screen.getByRole('button', { name: 'Mit Google Drive verbinden' }));
    expect(mockSync.state.signIn).toHaveBeenCalledWith('gdrive', { purpose: 'connect', returnTo: '/sync' });
    mockSignIn.enabled = new Set();
    await view.unmount();
    // the browser: the note, word for word (B7)
    const noop = jest.fn();
    await render(<OAuthPanel theme={mockTheme} provider="gdrive" enabled busy={false} onConnect={noop} onCancel={noop} browser />);
    expect(screen.getByTestId('sync-oauth-note-gdrive')).toHaveTextContent('Im Browser fragt Google etwa einmal pro Stunde Nutzung nach einer kurzen Bestätigung: ein Tipp auf „Verbindung erneuern“. In der App nicht.');
  });

  it('r13-s3b: Google Drive connected – the hidden app folder as place, the e-mail as account; an ended sign-in renews with the button', async () => {
    const target = { provider: 'gdrive', providerLabel: 'Google Drive', account: 'anna@gmail.com', location: 'Versteckter App-Bereich in deinem Google Drive' };
    const hourly = 'Google Drive bittet um die stündliche Bestätigung – ein Tipp auf „Verbindung erneuern“.';
    connected({ folderName: 'Google Drive · Versteckter App-Bereich in deinem Google Drive', target, problem: 'auth', error: hourly });
    const view = await render(<SyncPage stacked={false} />);
    // R13-S3B-B2: the expected hourly request in ink, not in the colour of an error; the state stays „Aktion nötig“
    expect(screen.getByTestId('sync-error')).toHaveTextContent(hourly);
    expect(screen.getByTestId('sync-error')).toHaveStyle({ color: mockTheme.c.ink });
    expect(screen.getByTestId('sync-state-label')).toHaveTextContent('Aktion nötig');
    await view.unmount();
    // any other ended sign-in keeps the colour of an error
    connected({ folderName: 'Google Drive · Versteckter App-Bereich in deinem Google Drive', target, problem: 'auth', error: 'Die Anmeldung bei Google Drive ist abgelaufen oder ungültig. Bitte die Verbindung erneuern.' });
    await render(<SyncPage stacked={false} />);
    expect(screen.getByTestId('sync-error')).toHaveStyle({ color: mockTheme.c.bad });
    expect(screen.getByText('anna@gmail.com')).toBeOnTheScreen();
    expect(screen.getByText('Versteckter App-Bereich in deinem Google Drive')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Verbindung erneuern' }));
    expect(mockSync.state.renewSignIn).toHaveBeenLastCalledWith('/sync');
    expect(screen.queryByLabelText('Zugriffsschlüssel')).toBeNull();
  });

  it('GitHub form: help, the check names the field, a valid input goes to connect, its failure stays at the form, Esc closes', async () => {
    const view = await render(<SyncPage stacked={false} />);
    await fireEvent.press(screen.getByRole('button', { name: 'GitHub' }));
    expect(screen.getByText(/Fine-grained tokens/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Verbinden' }));
    expect(screen.getByText(/Bitte das Repo als „name\/​repo“/)).toBeOnTheScreen();
    expect(mockSync.state.connect).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText('Repo'), 'https://github.com/anna/kalender-sync');
    await fireEvent.changeText(screen.getByLabelText('Zugriffsschlüssel'), ' github_pat_x ');
    mockSync.state.connect.mockResolvedValueOnce({ kind: 'failed', message: 'Die Anmeldung bei GitHub ist abgelaufen oder ungültig. Bitte die Verbindung erneuern.' });
    await fireEvent.press(screen.getByRole('button', { name: 'Verbinden' }));
    // r13-sic2 requirement 7 (L-78: was the old name): the form of a new connection offers the folder „shoji“
    expect(mockSync.state.connect).toHaveBeenCalledWith({ provider: 'github', owner: 'anna', repo: 'kalender-sync', dir: 'shoji', token: 'github_pat_x' });
    expect(await screen.findByTestId('sync-form-error')).toHaveTextContent(/abgelaufen oder ungültig/);
    expect(escapeLayerCount()).toBe(1);
    await act(async () => void closeTopEscapeLayer());
    expect(screen.queryByTestId('sync-form-github')).toBeNull();
    await view.unmount();
  });

  it('WebDAV form: the address is checked and normalized', async () => {
    await render(<SyncPage stacked={false} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Nextcloud / WebDAV' }));
    await fireEvent.changeText(screen.getByLabelText('WebDAV-Adresse'), 'http://cloud.example.org/dav');
    await fireEvent.press(screen.getByRole('button', { name: 'Verbinden' }));
    expect(screen.getByText(/mit https:\/\//)).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText('WebDAV-Adresse'), 'cloud.example.org/remote.php/dav/files/anna');
    await fireEvent.changeText(screen.getByLabelText('Benutzer'), 'anna');
    await fireEvent.changeText(screen.getByLabelText('App-Passwort'), 'geheim');
    await fireEvent.press(screen.getByRole('button', { name: 'Verbinden' }));
    expect(mockSync.state.connect).toHaveBeenCalledWith({ provider: 'webdav', url: 'https://cloud.example.org/remote.php/dav/files/anna/', user: 'anna', password: 'geheim', dir: 'shoji' });
  });

  it('connected: provider, account, place; „Trennen …“ asks once, deleting asks twice (Esc one step back)', async () => {
    connected();
    const view = await render(<SyncPage stacked={false} />);
    expect(screen.getByTestId('sync-state-label')).toHaveTextContent('Aktuell');
    expect(screen.getByText(drawn('anna/kalender-sync › daten'))).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'GitHub' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Trennen …' }));
    expect(screen.getByText(/Die Daten in der Cloud bleiben/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Ja, trennen' }));
    expect(mockSync.state.disconnect).toHaveBeenCalledWith({ deleteCloud: false });
    await fireEvent.press(await screen.findByRole('button', { name: 'Trennen und Cloud-Daten löschen …' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Weiter …' }));
    expect(screen.getByText(/Andere verbundene Geräte laden ihren Stand/)).toBeOnTheScreen();
    await act(async () => void closeTopEscapeLayer()); // back to the first question
    expect(screen.getByRole('button', { name: 'Weiter …' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Weiter …' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Ja, Cloud-Daten löschen' }));
    expect(mockSync.state.disconnect).toHaveBeenLastCalledWith({ deleteCloud: true });
    await view.unmount();
  });

  it('a folder target: only „Trennen …“, the files go in the file manager', async () => {
    connected({ folderName: 'Dropbox/Kalender', target: { provider: 'folder', providerLabel: 'Ordner', account: '', location: 'Dropbox/Kalender' } });
    await render(<SyncPage stacked={false} />);
    expect(screen.queryByRole('button', { name: 'Trennen und Cloud-Daten löschen …' })).toBeNull();
    expect(screen.getByText(/im Datei-Explorer/)).toBeOnTheScreen();
  });

  it('expired login: „Aktion nötig“, the message and „Verbindung erneuern“ with only the token', async () => {
    connected({ problem: 'auth', error: 'Die Anmeldung bei GitHub ist abgelaufen oder ungültig. Bitte die Verbindung erneuern.' });
    await render(<SyncPage stacked={false} />);
    expect(screen.getByTestId('sync-state-label')).toHaveTextContent('Aktion nötig');
    await fireEvent.press(screen.getByRole('button', { name: 'Verbindung erneuern' }));
    expect(screen.queryByLabelText('Repo')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Zugriffsschlüssel'), 'github_pat_neu');
    await fireEvent.press(screen.getByRole('button', { name: 'Erneuern' }));
    expect(mockSync.state.connect).toHaveBeenCalledWith({ provider: 'github', owner: 'anna', repo: 'kalender-sync', dir: 'daten', token: 'github_pat_neu' });
  });

  it('„Gerät hinzufügen“: the recovery key with „Teilen …“ (the app; r14-gf17) and the steps; without a stored key a clear note', async () => {
    connected();
    mockSync.state.recoveryCode.mockResolvedValueOnce(CODE);
    const view = await render(<SyncPage stacked={false} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Gerät hinzufügen' }));
    expect(await screen.findByTestId('sync-add-device-code')).toHaveTextContent(CODE);
    expect(screen.getByText(/dasselbe Repo und denselben Ordner \(anna\/​kalender-sync › daten\), mit einem eigenen Zugriffsschlüssel/)).toBeOnTheScreen();
    // r14-gf17 (GF17 requirement 4, F-9): the app hands the key to the share sheet and says so; a press leaves no „Kopiert“
    await fireEvent.press(screen.getByRole('button', { name: 'Teilen …' }));
    expect(screen.getByRole('button', { name: 'Teilen …' })).toBeOnTheScreen();
    expect(screen.queryByText(/Kopiert|Kopieren ging nicht/)).toBeNull();
    await act(async () => void closeTopEscapeLayer());
    expect(screen.queryByTestId('sync-add-device')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Gerät hinzufügen' }));
    expect(await screen.findByText(/liegt auf diesem Gerät nicht vor/)).toBeOnTheScreen();
    await view.unmount();
  });

  it('devices from devices/: own first with „dieses Gerät“, then the most recent', async () => {
    connected({
      devices: [
        { deviceId: 'dev-b', name: 'iPad', platform: 'ios', appVersion: '0.1.0', schemaVersion: 3, lastSyncAt: '2026-10-27T08:00:00.000Z' },
        { deviceId: 'dev-a-123456789', name: 'Chrome · Windows', platform: 'web', appVersion: '0.1.0', schemaVersion: 3, lastSyncAt: '2026-10-26T08:00:00.000Z' },
      ],
    });
    await render(<SyncPage stacked={false} />);
    const lines = screen.getAllByText(/ · zuletzt /).map((t) => t.props.children as string);
    expect(lines[0]).toMatch(/^Chrome · Windows · Web · zuletzt .* · dieses Gerät$/);
    expect(lines[1]).toMatch(/^iPad · iOS · zuletzt /);
    expect(deviceLine({ deviceId: 'dev-x-abcdefgh', name: '', platform: 'linux', appVersion: '', schemaVersion: 3, lastSyncAt: '' }, undefined)).toBe('dev-x-ab · linux');
  });

  it('recovery key once: Esc swallowed, „Ich habe ihn sicher aufbewahrt“ closes', async () => {
    mockSync.state.prompt = { kind: 'recovery-key', code: CODE };
    const view = await render(<SyncPage stacked={false} />);
    expect(screen.getByText(CODE)).toBeOnTheScreen();
    expect(closeTopEscapeLayer()).toBe(true);
    expect(mockSync.state.dismissPrompt).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Ich habe ihn sicher aufbewahrt' }));
    expect(mockSync.state.dismissPrompt).toHaveBeenCalledTimes(1);
    await view.unmount();
    expect(escapeLayerCount()).toBe(0);
  });

  it('join: input to submitRecoveryKey, message at the field; other workspace; schema gate; changed manifest; plain-text test folder', async () => {
    mockSync.state.prompt = { kind: 'join', error: 'Tippfehler: Die letzte Gruppe passt nicht zum Rest.' };
    let view = await render(<SyncPage stacked={false} />);
    expect(screen.getByText('Tippfehler: Die letzte Gruppe passt nicht zum Rest.')).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText('Wiederherstellungsschlüssel'), 'abcd efgh');
    await fireEvent.press(screen.getByRole('button', { name: 'Beitreten' }));
    expect(mockSync.state.submitRecoveryKey).toHaveBeenCalledWith('abcd efgh');
    await view.unmount();
    mockSync.state.prompt = { kind: 'foreign' };
    view = await render(<SyncPage stacked={false} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Mit diesem Ordner neu verbinden' }));
    expect(mockSync.state.reconnectWorkspace).toHaveBeenCalledTimes(1);
    await view.unmount();
    mockSync.state.prompt = { kind: 'tampered' };
    connected({ readOnly: true, encrypted: false });
    view = await render(<SyncPage stacked={false} />);
    expect(screen.getByText(MANIFEST_CHANGED_TEXT)).toBeOnTheScreen();
    expect(screen.getByText(NEWER_VERSION_TEXT)).toBeOnTheScreen();
    expect(screen.getByText(/unverschlüsselt \(nur für Tests\)/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Erneut prüfen' }));
    expect(mockSync.state.syncNow).toHaveBeenCalled();
    await view.unmount();
  });
});

describe('cloud at the avatar and the settings row', () => {
  beforeEach(() => {
    Object.assign(mockSync.state, { folderName: undefined, target: undefined, connected: false, error: undefined, problem: undefined, prompt: undefined, readOnly: false });
  });

  it('one symbol per state, hidden from assistive technology', async () => {
    const shapes: Record<string, string> = { current: 'icon-CloudCheck', syncing: 'icon-CloudSync', offline: 'icon-CloudOff', action: 'icon-CloudAlert' };
    for (const [state, icon] of Object.entries(shapes)) {
      const view = await render(<SyncBadge theme={mockTheme} state={state as 'current'} />);
      expect(screen.getByTestId(icon, { includeHiddenElements: true })).toBeTruthy();
      expect(screen.getByTestId('sync-badge', { includeHiddenElements: true }).props.accessibilityElementsHidden).toBe(true);
      await view.unmount();
    }
  });

  it('the settings show the state and lead to the page', async () => {
    connected();
    await render(<SyncSection stacked={false} />);
    expect(screen.getByText('Aktuell')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Sync & Geräte öffnen' }));
    expect(mockPush).toHaveBeenCalledWith('/sync');
  });
});
