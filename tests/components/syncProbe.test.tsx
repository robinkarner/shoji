// The probe in the app (r13-sip, G1 to G3, P-SIP-1): SyncProbe over the real platform transport with the folder module as a
// stand-in (tests/fakes/icloudFolder.ts), the clock of the double. Switch off: no module call (G2). „Probe starten“ picks
// without remembering, binds nothing and runs no sync (no call on the sync folder's handle, the bookmark stays); a folder with
// manifest.json is refused; only shoji-probe/<device>/ is written and removed (G1); „Probe-Bericht kopieren“ hands a report
// without contents to the clipboard layer – a guard with a counter-check (G3). The page shows the probe only with the switch on.
// Nachbesserung: the report survives leaving the page and a restart (R13-SIP-B1, the flag store as a map); the switch going off
// while the probe runs (R13-SIP-B2); „Lasttest“ in a held folder that has become the sync folder (R13-SIP-B3).

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import type { SyncCryptoPort } from '@/core/sync/aesGcm';
import type { FolderPort } from '@/core/sync/folderStore';
import { PROBE_REPORT_FLAG } from '@/core/sync/probeReport';
import { setSyncFolderEnabled } from '@/platform/sync/transport';
import { resetKeptProbeForTests } from '@/ui/settings/probeKept';
import { PROBE_UNAVAILABLE_TEXT, type ProbeClock, SyncProbe } from '@/ui/settings/SyncProbe';

import { type IcloudModule, IcloudWorld, SYNC_FOLDER } from '../fakes/icloudFolder';
import { makeTheme } from './helpers';

const mockFolder: { module: FolderPort | null; loads: number } = { module: null, loads: 0 };
const mockCopy = jest.fn(async (_text: string) => true);
/** The repository's flag store – it outlives a restart (resetKeptProbeForTests). */
const mockFlags = new Map<string, string>();

jest.mock('@/ui/state/appStore', () => ({
  ...jest.requireActual<object>('@/ui/state/appStore'),
  getRepository: () => ({ readFlag: async (key: string) => mockFlags.get(key), writeFlag: async (key: string, value: string) => void mockFlags.set(key, value) }),
}));
jest.mock('../../modules/shoji-folder', () => ({
  loadShojiFolder: () => {
    mockFolder.loads++;
    return mockFolder.module;
  },
}));
// r14-gf17 (GF17 requirement 4): the app's words („Teilen …“, no „kopiert“) stay the real ones
jest.mock('@/platform/clipboard', () => ({ ...jest.requireActual<object>('@/platform/clipboard'), copyText: (text: string) => mockCopy(text) }));
jest.mock('@/platform/sync', () => ({
  probeFolderPort: () => jest.requireActual<typeof import('@/platform/sync/transport')>('@/platform/sync/transport').probeFolderPort(),
  expoCryptoPort: {},
}));

const theme = makeTheme('lite');
/** AES-GCM is not under test here: the bytes plus a zero tag, counter randomness. */
let counter = 1;
const FAKE_CRYPTO: SyncCryptoPort = {
  randomBytes: (n) => Uint8Array.from({ length: n }, () => counter++ & 0xff),
  aesGcmEncrypt: async (_k, _iv, plain) => Uint8Array.from([...plain, ...new Uint8Array(16)]),
  aesGcmDecrypt: async (_k, _iv, sealed) => sealed.slice(0, sealed.length - 16),
};
const PROBE = 'Probe-Ordner-k3v';
const DEVICE = 'ipad-7f3a';

interface Call {
  op: string;
  handle: string;
  path?: string;
  text?: string;
}

/** The module with every call recorded (handle, path, text). */
function recorded(m: IcloudModule): { port: FolderPort; calls: Call[] } {
  const calls: Call[] = [];
  const log = (op: string, handle: string, path?: string, text?: string) => calls.push({ op, handle, ...(path !== undefined ? { path } : {}), ...(text !== undefined ? { text } : {}) });
  const port: FolderPort = {
    pickFolder: (r) => (log(r ? 'pickRemember' : 'pick', ''), m.pickFolder(r)),
    restoreFolder: () => (log('restore', ''), m.restoreFolder()),
    forgetFolder: () => (log('forget', ''), m.forgetFolder()),
    release: (h) => (log('release', h), m.release(h)),
    installMarker: (c) => (log('marker', ''), m.installMarker(c)),
    list: (h, d) => (log('list', h, d), m.list(h, d)),
    read: (h, p) => (log('read', h, p), m.read(h, p)),
    write: (h, p, t, mode, v) => (log('write', h, p, t), m.write(h, p, t, mode, v)),
    remove: (h, p) => (log('remove', h, p), m.remove(h, p)),
    conflictVersions: (h, p) => (log('conflictVersions', h, p), m.conflictVersions(h, p)),
    readVersion: (h, p, id) => (log('readVersion', h, p), m.readVersion(h, p, id)),
    resolveConflicts: (h, p) => (log('resolveConflicts', h, p), m.resolveConflicts(h, p)),
    prefetch: (h, p) => (log('prefetch', h), m.prefetch(h, p)),
    backgroundGrace: (s) => (log('grace', ''), m.backgroundGrace(s)),
  };
  return { port, calls };
}

let world: IcloudWorld;
let module: IcloudModule;
let spy: ReturnType<typeof recorded>;

const clockOf = (w: IcloudWorld): ProbeClock => ({ now: () => w.now, sleep: (ms) => new Promise<void>((go) => w.after(ms, go)), after: w.after });

/** The double's clock in steps until the line under the buttons matches. */
async function runUntil(pattern: RegExp, limit = 1_200): Promise<void> {
  for (let i = 0; i < limit; i++) {
    const line = screen.queryByTestId('sync-probe-line');
    if (line && pattern.test(String(line.props.children))) return;
    await act(async () => {
      world.advance(500);
      await new Promise<void>((go) => setImmediate(go));
    });
  }
  throw new Error(`not reached: ${pattern}`);
}

const leaks = (text: string, markers: readonly string[]) => markers.filter((m) => m && text.includes(m));

/** The double's clock moves `ms` in steps of 500 ms. */
async function advance(ms: number): Promise<void> {
  for (let t = 0; t < ms; t += 500) {
    await act(async () => {
      world.advance(500);
      await new Promise<void>((go) => setImmediate(go));
    });
  }
}

const copied = () => mockCopy.mock.calls.map((c) => c[0]);

beforeEach(() => {
  world = new IcloudWorld({ maxDelayMs: 2_000, uploadMs: 3_000 });
  world.put('manifest.json', '{"v":2}'); // the remembered sync folder
  module = world.device('ipad');
  spy = recorded(module);
  mockFolder.module = spy.port;
  mockFolder.loads = 0;
  mockCopy.mockClear();
  mockFlags.clear();
  resetKeptProbeForTests();
  setSyncFolderEnabled(true);
});

describe('SyncProbe (r13-sip)', () => {
  it('switch off (G2): „Probe starten“ asks nothing – the module is neither loaded nor called', async () => {
    setSyncFolderEnabled(false);
    await render(<SyncProbe theme={theme} stacked={false} deviceId={DEVICE} clock={clockOf(world)} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Probe starten' }));
    expect(screen.getByTestId('sync-probe-line')).toHaveTextContent(PROBE_UNAVAILABLE_TEXT);
    expect(mockFolder.loads).toBe(0);
    expect(spy.calls).toEqual([]);
  });

  it('the buttons are named as in Robin’s probe steps', async () => {
    await render(<SyncProbe theme={theme} stacked={false} deviceId={DEVICE} clock={clockOf(world)} />);
    // r14-gf17 (GF17 requirement 4, F-9): in the app the report is shared – „Probe-Bericht teilen …“ (the web: „kopieren“)
    for (const name of ['Probe starten', 'Lasttest', 'Probe-Bericht teilen …']) expect(screen.getByRole('button', { name })).toBeEnabled();
  });

  it('P-SIP-1 and G1: picked without remembering, not refused, no sync call; only shoji-probe/<device>/ written and removed; the remembered folder stays', async () => {
    const syncBefore = world.dump();
    module.picks.push(PROBE);
    const view = await render(<SyncProbe theme={theme} stacked={false} deviceId={DEVICE} clock={clockOf(world)} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Probe starten' }));
    await runUntil(/^Probe fertig/);
    expect(screen.getByTestId('sync-probe-line')).toHaveTextContent('Probe fertig: 5 von 5 Schritten ohne Fehler, 18 Pings gesendet, 0 vom anderen Gerät gesehen.');
    expect(spy.calls.filter((c) => c.op.startsWith('pick')).map((c) => c.op)).toEqual(['pick']);
    expect(spy.calls.some((c) => c.handle === 'sync')).toBe(false); // no run of the sync, no file of its folder
    expect(spy.calls.map((c) => c.op)).not.toContain('restore');
    const changing = spy.calls.filter((c) => c.op === 'write' || c.op === 'remove');
    expect(changing.length).toBeGreaterThan(18);
    expect(changing.every((c) => c.path!.startsWith(`shoji-probe/${DEVICE}/`) || c.path === `shoji-probe/${DEVICE}` || c.path === 'shoji-probe')).toBe(true);
    expect(changing.filter((c) => c.op === 'write').every((c) => c.path!.startsWith(`shoji-probe/${DEVICE}/`))).toBe(true);
    expect(world.dump(PROBE).size).toBe(0);
    expect(world.dump()).toEqual(syncBefore);
    expect(world.bookmarks.get('ipad')).toEqual({ folder: SYNC_FOLDER, stale: false });
    // held for the load test until the page is left
    expect(spy.calls.filter((c) => c.op === 'release')).toEqual([]);
    await view.unmount();
    expect(spy.calls.filter((c) => c.op === 'release').map((c) => c.handle)).toEqual(['pick-1']);
  });

  it('„Lasttest“ after the probe writes only in shoji-probe/<device>/ of the held folder and removes it again', async () => {
    module.picks.push(PROBE);
    await render(<SyncProbe theme={theme} stacked={false} deviceId={DEVICE} clock={clockOf(world)} crypto={FAKE_CRYPTO} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Probe starten' }));
    await runUntil(/^Probe fertig/);
    const before = spy.calls.length;
    await fireEvent.press(screen.getByRole('button', { name: 'Lasttest' }));
    await runUntil(/^Lasttest (fertig|:)/, 400);
    expect(screen.getByTestId('sync-probe-line')).toHaveTextContent(/^Lasttest fertig: 10 Teile ohne Fehler/);
    const changing = spy.calls.slice(before).filter((c) => c.op === 'write' || c.op === 'remove');
    expect(changing.filter((c) => c.op === 'write')).toHaveLength(5); // the snapshot and four media files
    expect(changing.every((c) => c.path!.startsWith(`shoji-probe/${DEVICE}`) || c.path === 'shoji-probe')).toBe(true);
    expect(world.dump(PROBE).size).toBe(0);
  }, 60_000);

  it('R13-SIP-B3: „Ordner wählen“ made the held folder the sync folder – „Lasttest“ writes nothing there, runs in memory and says why; R13-SIP-B1: kept over a restart', async () => {
    module.picks.push(PROBE);
    const view = await render(<SyncProbe theme={theme} stacked={false} deviceId={DEVICE} clock={clockOf(world)} crypto={FAKE_CRYPTO} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Probe starten' }));
    await runUntil(/^Probe fertig/);
    world.put('manifest.json', '{"v":2}', PROBE);
    const before = spy.calls.length;
    await fireEvent.press(screen.getByRole('button', { name: 'Lasttest' }));
    await runUntil(/^Lasttest (fertig|:)/, 400);
    expect(screen.getByTestId('sync-probe-line')).toHaveTextContent(/^Lasttest fertig: 10 Teile ohne Fehler in .* Nur im Speicher – im Probe-Ordner liegt jetzt manifest\.json\.$/);
    expect(spy.calls.slice(before).filter((c) => c.op === 'write' || c.op === 'remove')).toEqual([]);
    expect([...world.dump(PROBE).keys()]).toEqual(['manifest.json']);
    // closed and opened again: the probe and the load test are still in the report
    await view.unmount();
    resetKeptProbeForTests();
    await render(<SyncProbe theme={theme} stacked={false} deviceId={DEVICE} clock={clockOf(world)} crypto={FAKE_CRYPTO} />);
    await waitFor(() => expect(screen.getByTestId('sync-probe-line')).toHaveTextContent(/Nur im Speicher – im Probe-Ordner liegt jetzt manifest\.json\.$/));
    await fireEvent.press(screen.getByRole('button', { name: 'Probe-Bericht teilen …' }));
    expect(copied()[0]).toContain('\nProbe: fertig · Beginn ');
    expect(copied()[0]).toContain('\nLasttest: fertig · nur im Speicher (im Probe-Ordner liegt jetzt manifest.json) · gesamt ');
  }, 60_000);

  it('R13-SIP-B1: the report survives leaving the page (probe step 5) and a restart (step 7) for step 8; a refused probe afterwards does not replace it', async () => {
    module.picks.push(PROBE);
    let view = await render(<SyncProbe theme={theme} stacked={false} deviceId={DEVICE} clock={clockOf(world)} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Probe starten' }));
    await runUntil(/^Probe fertig/);
    const summary = String(screen.getByTestId('sync-probe-line').props.children);
    await fireEvent.press(screen.getByRole('button', { name: 'Probe-Bericht teilen …' }));
    const report = copied()[0];
    expect(report).toMatch(/\nProbe: fertig · Beginn .* · Dauer 3:\d\d min\n/);
    // step 5: the board – the page is left and opened again
    await view.unmount();
    view = await render(<SyncProbe theme={theme} stacked={false} deviceId={DEVICE} clock={clockOf(world)} />);
    expect(screen.getByTestId('sync-probe-line')).toHaveTextContent(summary);
    await fireEvent.press(screen.getByRole('button', { name: 'Probe-Bericht teilen …' }));
    expect(copied()[1]).toBe(report);
    // step 7: the app closed and opened again – only the flag store is left
    await view.unmount();
    resetKeptProbeForTests();
    await render(<SyncProbe theme={theme} stacked={false} deviceId={DEVICE} clock={clockOf(world)} />);
    await waitFor(() => expect(screen.getByTestId('sync-probe-line')).toHaveTextContent(summary));
    await fireEvent.press(screen.getByRole('button', { name: 'Probe-Bericht teilen …' }));
    expect(copied()[2]).toBe(report);
    // G3 for the kept text as well, with its counter-check
    const flag = mockFlags.get(PROBE_REPORT_FLAG)!;
    const markers = [PROBE, DEVICE, ...spy.calls.filter((c) => c.text !== undefined).map((c) => c.text!)];
    expect(flag).toContain('Probe: fertig');
    expect(leaks(flag, markers)).toEqual([]);
    expect(leaks(`${flag}${DEVICE}`, markers)).toEqual([DEVICE]);
    // H-107 (3): the sync folder picked on purpose – refused, the measured probe stays in the report; R13-SIP-B5: the refusal
    // stands under it as the last attempt
    module.picks.push(SYNC_FOLDER);
    await fireEvent.press(screen.getByRole('button', { name: 'Probe starten' }));
    await runUntil(/manifest\.json/, 20);
    await fireEvent.press(screen.getByRole('button', { name: 'Probe-Bericht teilen …' }));
    const probePart = report.slice(0, report.indexOf('\n\nLasttest'));
    expect(copied()[3].startsWith(probePart)).toBe(true);
    expect(copied()[3]).toMatch(/\nLetzter Versuch: verweigert – Im Ordner liegt manifest\.json – .* · Beginn .*\n\nLasttest: nicht gelaufen$/);
    expect(copied()[3]).not.toContain('Fassung'); // probe, refusal and copy in the same build
  });

  it('R13-SIP-B2 (G2): the switch goes off while the probe runs – it stops, removes only its own files and subfolder, releases the folder; no write, then no call', async () => {
    const Host = ({ on }: { on: boolean }) => (on ? <SyncProbe theme={theme} stacked={false} deviceId={DEVICE} clock={clockOf(world)} /> : null);
    module.picks.push(PROBE);
    const view = await render(<Host on />);
    await fireEvent.press(screen.getByRole('button', { name: 'Probe starten' }));
    await runUntil(/^Ping 4 von/);
    const before = spy.calls.length;
    setSyncFolderEnabled(false); // as SyncPage: the switch off unmounts the block
    await view.rerender(<Host on={false} />);
    for (let i = 0; i < 100 && !spy.calls.slice(before).some((c) => c.op === 'release'); i++) await advance(500);
    const after = spy.calls.slice(before);
    const own = `shoji-probe/${DEVICE}`;
    expect(after.filter((c) => c.op === 'write')).toEqual([]);
    expect(after[0]).toEqual({ op: 'list', handle: 'pick-1', path: own });
    expect(after.slice(1, -4).every((c) => c.op === 'remove' && c.path!.startsWith(`${own}/ping-`))).toBe(true);
    expect(after.slice(-4)).toEqual([
      { op: 'remove', handle: 'pick-1', path: own },
      { op: 'list', handle: 'pick-1', path: 'shoji-probe' },
      { op: 'remove', handle: 'pick-1', path: 'shoji-probe' },
      { op: 'release', handle: 'pick-1' },
    ]);
    expect(world.dump(PROBE).size).toBe(0);
    const settled = spy.calls.length;
    await advance(120_000);
    expect(spy.calls.length).toBe(settled);
    // on again: the kept report says the probe was broken off
    setSyncFolderEnabled(true);
    await view.rerender(<Host on />);
    expect(screen.getByTestId('sync-probe-line')).toHaveTextContent(/^Probe abgebrochen: 5 von 5 Schritten ohne Fehler, \d Pings gesendet/);
    await fireEvent.press(screen.getByRole('button', { name: 'Probe-Bericht teilen …' }));
    expect(copied()[0]).toContain('\nProbe: abgebrochen (Seite verlassen oder Schalter aus) · Beginn ');
  });

  it('G1: a folder with manifest.json is refused – nothing written, the folder released', async () => {
    world.put('manifest.json', '{"v":2}', PROBE);
    module.picks.push(PROBE);
    await render(<SyncProbe theme={theme} stacked={false} deviceId={DEVICE} clock={clockOf(world)} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Probe starten' }));
    await runUntil(/manifest\.json/, 20);
    expect(screen.getByTestId('sync-probe-line')).toHaveTextContent('Im Ordner liegt manifest.json – das ist ein Sync-Ordner. Die Probe braucht einen eigenen, neuen Ordner.');
    expect(spy.calls.filter((c) => c.op === 'write' || c.op === 'remove')).toEqual([]);
    expect(spy.calls.filter((c) => c.op === 'release').map((c) => c.handle)).toEqual(['pick-1']);
  });

  it('G3: „Probe-Bericht teilen …“ (formerly „kopieren“) copies a report without contents (no folder, no device id, no written text) – the guard finds each when there', async () => {
    module.picks.push(PROBE);
    await render(<SyncProbe theme={theme} stacked={false} deviceId={DEVICE} clock={clockOf(world)} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Probe starten' }));
    await runUntil(/^Probe fertig/);
    const before = String(screen.getByTestId('sync-probe-line').props.children);
    await fireEvent.press(screen.getByRole('button', { name: 'Probe-Bericht teilen …' }));
    // r14-gf17 (GF17 requirement 4, F-9): the app shares – the share sheet answers, the page says no „Bericht kopiert.“
    expect(screen.getByTestId('sync-probe-line')).toHaveTextContent(before);
    expect(screen.getByTestId('sync-probe-line')).not.toHaveTextContent(/kopiert/);
    const report = mockCopy.mock.calls[0][0];
    expect(report).toContain('Probe-Bericht · Shoji');
    expect(report).toMatch(/^App: Shoji .*Stand /m); // the state the app was built from, as in the account menu
    expect(report).toContain('Probe: fertig');
    expect(report).toContain('Lasttest: nicht gelaufen');
    const written = spy.calls.filter((c) => c.text !== undefined).map((c) => c.text!);
    const markers = [PROBE, DEVICE, ...written];
    expect(leaks(report, markers)).toEqual([]);
    expect(leaks(`${report}\n${written[0]}`, markers)).toContain(written[0]);
    expect(leaks(`${report}\nOrt ${PROBE} · ${DEVICE}`, markers)).toEqual([PROBE, DEVICE]);
  });
});
