// syncStore with HTTP connections (r13-s2 requirements 1, 2, 4, 5, 6): the real appStore (Dexie over fake-indexeddb) against the
// GitHub stand-in (tests/fakes/githubFake.ts) through the real adapter and transport. Checked: a wrong token changes nothing;
// connecting creates the encrypted workspace, keeps connection and recovery key only in the key store (never in flags, export
// or the repo); a second device joins and both converge; a run without news loads no file again; an expired login is
// „Aktion nötig“ (toast once), „Verbindung erneuern“ with a new token keeps the base; offline is „offline“ without a toast;
// a conflict is retried at once; „Trennen“ keeps the cloud data and binds again silently; „Trennen und Cloud-Daten löschen“
// removes the workspace files and the keys; the connection comes back after a restart; the indicator in all states.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { assetIdOf } from '../../src/core/media/assets';
import { createCipher } from '../../src/core/sync/aesGcm';
import type { LocalAssetBytes } from '../../src/core/sync/assetFiles';
import { fetchRemoteAsset, onAssetBytesArrived } from '../../src/ui/state/mediaRemote';
import { base64Encode } from '../../src/core/sync/bytes';
import type { ConnectionSpec } from '../../src/core/sync/connections';
import { runSync } from '../../src/core/sync/engine';
import { diffToOps } from '../../src/core/sync/ops';
import { packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { type HttpFetch, type HttpPort, retryingStore } from '../../src/core/sync/fileStore';
import { githubStore } from '../../src/core/sync/github';
import { httpTransport } from '../../src/core/sync/httpTransport';
import { toHex } from '../../src/core/sync/sha256';
import { parseManifest, unlockWorkspace } from '../../src/core/sync/workspace';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { Repository } from '../../src/core/store/repository';
import type { WorkspaceKey } from '../../src/core/sync/aesGcm';
import { type RemotePort, type SyncKeyStore, SECRET_CONNECTION, recoverySecretName } from '../../src/platform/sync/types';
import { setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import {
  AUTO_MIN_INTERVAL_MS,
  configureSync,
  OWN_SNAPSHOT_BROKEN_TEXT,
  resetSyncForTests,
  SYNC_FLAGS,
  SYNC_INDICATOR_LABEL,
  syncIndicator,
  syncOnOnline,
  syncOnReturn,
  syncStateLabel,
  type SyncPlatform,
  useSyncStore,
  watchLocalChanges,
} from '../../src/ui/state/syncStore';
import { isoWeekOf, todayLocal } from '../../src/core/domain/isoWeek';
import { FakeGitHub, type FakeResponse } from '../fakes/githubFake';
import { webCryptoPort } from './webCryptoPort';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

const DEVICE = { name: 'Chrome · Linux', platform: 'web', appVersion: '0.1.0' };
const week = isoWeekOf(todayLocal(new Date()));
const state = () => useAppStore.getState();
const sync = () => useSyncStore.getState();
const port = webCryptoPort();

let n = 0;
let repo: Repository;
let gh: FakeGitHub;
let keys: ReturnType<typeof memoryKeyStore>;
let remote: ReturnType<typeof fakeRemote>;

function memoryKeyStore(): SyncKeyStore & { map: Map<string, WorkspaceKey>; secrets: Map<string, string> } {
  const map = new Map<string, WorkspaceKey>();
  const secrets = new Map<string, string>();
  return {
    map,
    secrets,
    get: async (ws) => map.get(ws),
    put: async (ws, k) => void map.set(ws, k),
    remove: async (ws) => void map.delete(ws),
    getSecret: async (name) => secrets.get(name),
    putSecret: async (name, value) => void secrets.set(name, value),
    removeSecret: async (name) => void secrets.delete(name),
  };
}

function httpFor(fake: FakeGitHub, opts: { offline?: () => boolean } = {}): HttpPort {
  const fetch: HttpFetch = async (url, init) => {
    if (opts.offline?.()) throw new TypeError('Failed to fetch');
    const r = fake.handle({ method: init.method, url, headers: init.headers, body: init.body });
    return { status: r.status, headers: { get: (h: string) => r.headers[h.toLowerCase()] ?? null }, text: async () => r.body };
  };
  return { fetch, now: () => Date.now(), browser: true, isOnline: () => true };
}

/** RemotePort like the platform's, with the key store in memory and the GitHub stand-in behind fetch. */
function fakeRemote(fake: FakeGitHub, store: ReturnType<typeof memoryKeyStore>) {
  let offline = false;
  const persisted: number[] = [];
  const port: RemotePort = {
    load: async () => {
      const t = store.secrets.get(SECRET_CONNECTION);
      return t ? (JSON.parse(t) as ConnectionSpec) : undefined;
    },
    save: async (spec) => void store.secrets.set(SECRET_CONNECTION, JSON.stringify(spec)),
    clear: async () => void store.secrets.delete(SECRET_CONNECTION),
    open: (spec) => {
      if (spec.provider !== 'github') throw new Error('nur GitHub im Test');
      const s = githubStore({ owner: spec.owner, repo: spec.repo, dir: spec.dir, token: spec.token, author: DEVICE.name }, httpFor(fake, { offline: () => offline }));
      return { ...retryingStore(s, { sleep: async () => undefined, random: () => 0 }), verify: () => s.verify() };
    },
    persist: async () => void persisted.push(1),
  };
  return {
    port,
    persisted,
    setOffline: (v: boolean) => {
      offline = v;
    },
  };
}

const noFolder: SyncPlatform = {
  isAvailable: () => false,
  unavailableReason: () => 'kein Ordner',
  pick: async () => undefined,
  restore: async () => undefined,
  forget: async () => undefined,
};

const spec = (token = 'github_pat_test'): ConnectionSpec => ({ provider: 'github', owner: 'anna', repo: 'kalender-sync', dir: 'daten', token });

function reset(): void {
  resetSyncForTests({ crypto: port, keys, device: () => DEVICE, platform: noFolder, remote: remote.port });
}

async function freshStore(): Promise<Repository> {
  const r = createRepository(createDb(`sync-remote-${Date.now()}-${n++}`));
  setRepositoryForTests(r);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await useAppStore.getState().init();
  return r;
}

const createItem = (title: string) => state().createItem({ title, columnId: state().columns[0].id, week });
const flags = async () => JSON.stringify(await Promise.all(Object.values(SYNC_FLAGS).map((k) => repo.readFlag(k))));
const pastThrottle = () => configureSync({ clock: () => Date.now() + AUTO_MIN_INTERVAL_MS + 1 });

/** A second device without a store: joins with the recovery key and syncs over its own transport. */
async function secondDevice(code: string) {
  const s = githubStore({ owner: 'anna', repo: 'kalender-sync', dir: 'daten', token: gh.token, author: 'iPad' }, httpFor(gh));
  const t = httpTransport(s);
  const m = parseManifest((await t.readFile('manifest.json'))!);
  if (!m.ok) throw new Error(m.message);
  const unlocked = await unlockWorkspace(port, m.manifest, code);
  if (!unlocked.ok) throw new Error(unlocked.message);
  const cipher = createCipher(port, m.manifest.workspaceId, unlocked.key);
  let hlc: string | undefined;
  return {
    async sync() {
      const r = await runSync(t, { hlc, outbox: [] }, 'dev-ipad', () => Date.now(), { cipher });
      hlc = r.hlc;
      return r.data.items.map((i) => i.title).sort();
    },
    /** Renames the first item of the folder on the iPad and writes it. */
    async renameFirst(title: string) {
      const r = await runSync(t, { hlc, outbox: [] }, 'dev-ipad', () => Date.now(), { cipher });
      const tick = packHlc(tickHlc(unpackHlc(r.hlc) ?? zeroHlc('dev-ipad'), Date.now() + 1000));
      const next = structuredClone(r.data);
      next.items[0] = { ...next.items[0], title, updatedAt: Date.now() + 1000 };
      const w = await runSync(t, { hlc: tick, outbox: diffToOps(r.data, next, tick, 'dev-ipad') }, 'dev-ipad', () => Date.now() + 1000, { cipher });
      hlc = w.hlc;
    },
  };
}

beforeEach(async () => {
  repo = await freshStore();
  gh = new FakeGitHub();
  keys = memoryKeyStore();
  remote = fakeRemote(gh, keys);
  reset();
  await sync().load();
});

describe('syncStore over GitHub (r13-s2)', () => {
  it('a wrong token changes nothing: no connection kept, not connected, the message for the form', async () => {
    const outcome = await sync().connect(spec('falsch'));
    expect(outcome).toEqual({ kind: 'failed', message: 'Die Anmeldung bei GitHub ist abgelaufen oder ungültig. Bitte die Verbindung erneuern.' });
    expect(keys.secrets.size).toBe(0);
    expect(sync()).toMatchObject({ connected: false, folderName: undefined, available: true, folderAvailable: false });
    expect(syncIndicator(sync())).toBe('off');
  });

  it('connect: encrypted workspace; connection and recovery key only in the key store; second device joins, both converge', async () => {
    await createItem('Geheim');
    const outcome = await sync().connect(spec());
    expect(outcome).toMatchObject({ kind: 'synced' });
    expect(remote.persisted).toHaveLength(1); // navigator.storage.persist at the first connection
    expect(sync()).toMatchObject({ connected: true, folderName: 'GitHub · anna/kalender-sync › daten', target: { provider: 'github', account: 'anna', location: 'anna/kalender-sync › daten' } });
    const prompt = sync().prompt;
    const code = prompt?.kind === 'recovery-key' ? prompt.code : '';
    expect(code).toMatch(/^([0-9A-Z]{4}-){8}[0-9A-Z]{4}$/);
    const ws = (await repo.readFlag(SYNC_FLAGS.workspaceId))!;
    expect(keys.secrets.get(recoverySecretName(ws))).toBe(code);
    expect(await sync().recoveryCode()).toBe(code);
    sync().dismissPrompt();
    expect(await sync().recoveryCode()).toBe(code); // from the key store
    expect(syncIndicator(sync())).toBe('current');
    // grobes Kriterium (b): token and recovery key nowhere outside the key store
    const key = keys.map.get(ws)!;
    const exported = await state().exportJson();
    const repoFiles = JSON.stringify([...gh.files]);
    for (const secret of ['github_pat_test', code, code.replace(/-/g, ''), toHex(key.key), base64Encode(key.key)]) {
      expect(await flags()).not.toContain(secret);
      expect(exported).not.toContain(secret);
      expect(repoFiles).not.toContain(secret);
    }
    expect(repoFiles).not.toContain('Geheim');
    expect(gh.commits.every((c) => c === 'Shoji: Chrome · Linux')).toBe(true);
    expect(sync().devices?.map((d) => d.name)).toEqual(['Chrome · Linux']);

    const ipad = await secondDevice(code);
    expect(await ipad.sync()).toContain('Geheim');
    await createItem('Zweites');
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 1 });
    expect(await ipad.sync()).toEqual(expect.arrayContaining(['Geheim', 'Zweites']));
  });

  it('a run without news loads no file again (only listings, answered 304)', async () => {
    await sync().connect(spec());
    sync().dismissPrompt();
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    const from = gh.log.length;
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 0, changes: 0 });
    const gets = gh.log.slice(from).filter((l) => l.startsWith('GET'));
    expect(gets.filter((l) => /\.(json|jsonl)$/.test(l) && !l.endsWith('manifest.json'))).toEqual([]);
    expect(gh.log.slice(from).filter((l) => !l.startsWith('GET'))).toEqual([]); // nothing written
  });

  it('expired login: „Aktion nötig“ with one toast; „Verbindung erneuern“ with a new token keeps the base', async () => {
    await createItem('Laufen');
    await sync().connect(spec());
    sync().dismissPrompt();
    const base = await repo.readFlag(SYNC_FLAGS.base);
    gh.token = 'github_pat_neu';
    pastThrottle();
    const r = await sync().syncNow({ auto: true });
    expect(r).toMatchObject({ kind: 'failed', message: expect.stringContaining('abgelaufen') });
    expect(sync().problem).toBe('auth');
    expect(syncIndicator(sync())).toBe('action');
    expect(state().toast?.text).toContain('Verbindung erneuern');
    useAppStore.setState({ toast: undefined });
    configureSync({ clock: () => Date.now() + 2 * AUTO_MIN_INTERVAL_MS + 2 });
    await sync().syncNow({ auto: true });
    expect(state().toast).toBeUndefined(); // the same problem is not announced again
    expect(sync().renewalInput()).toEqual({ provider: 'github', repo: 'anna/kalender-sync', dir: 'daten', token: '' });
    expect(await sync().connect(spec('github_pat_neu'))).toMatchObject({ kind: 'synced' });
    expect(sync().choice).toBeUndefined();
    expect(sync().problem).toBeUndefined();
    expect(await repo.readFlag(SYNC_FLAGS.base)).toBe(base);
  });

  it('offline: indicator „offline“, no toast on automatic runs; back online it syncs', async () => {
    await sync().connect(spec());
    sync().dismissPrompt();
    remote.setOffline(true);
    useAppStore.setState({ toast: undefined });
    pastThrottle();
    expect(await sync().syncNow({ auto: true })).toMatchObject({ kind: 'failed' });
    expect(sync().problem).toBe('offline');
    expect(syncIndicator(sync())).toBe('offline');
    expect(state().toast).toBeUndefined();
    remote.setOffline(false);
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    expect(syncIndicator(sync())).toBe('current');
  });

  it('r13-su2 (requirement 3): offline – automatic retries after 2 s, 4 s, 8 s …; back online (event) or back in the foreground at once, the back-off starts anew', async () => {
    const timers: { fn: () => void; ms: number }[] = [];
    configureSync({ timer: { set: (fn, ms) => (timers.push({ fn, ms }), timers.length), clear: () => undefined } });
    await sync().connect(spec());
    sync().dismissPrompt();
    remote.setOffline(true);
    pastThrottle();
    await createItem('Kino');
    expect(await sync().syncNow({ auto: true })).toMatchObject({ kind: 'failed' });
    expect(timers.map((t) => t.ms)).toEqual([2000]);
    // the retry runs out: offline again, the next one later
    timers.at(-1)!.fn();
    await vi.waitFor(() => expect(timers.map((t) => t.ms)).toEqual([2000, 4000]));
    await vi.waitFor(() => expect(sync().running).toBe(false));
    timers.at(-1)!.fn();
    await vi.waitFor(() => expect(timers.map((t) => t.ms)).toEqual([2000, 4000, 8000]));
    await vi.waitFor(() => expect(sync().running).toBe(false));
    // the network is back: at once, the change goes up
    remote.setOffline(false);
    expect(await syncOnOnline()).toMatchObject({ kind: 'synced', appended: 1 });
    // the next failure starts at 2 s again
    remote.setOffline(true);
    expect(await sync().syncNow({ auto: true, immediate: true })).toMatchObject({ kind: 'failed' });
    expect(timers.at(-1)!.ms).toBe(2000);
    remote.setOffline(false);
    expect(await syncOnReturn()).toMatchObject({ kind: 'synced' });
  });

  it('R13-SU2-B2: the own snapshot cut short in the encrypted workspace is unreadable, not plaintext – the run goes on and says so', async () => {
    await sync().connect(spec());
    sync().dismissPrompt();
    const own = [...gh.files.keys()].find((p) => /\/snapshot\/[^/]+\.json$/.test(p))!;
    const text = gh.files.get(own)!.text;
    expect(text).toContain('"enc":'); // sealed, as in the app
    const cut = text.slice(0, Math.floor(text.length / 2));
    gh.put(own, cut);
    // the next session reads it (within a session the transport keeps its own writes)
    reset();
    await sync().load();
    await createItem('Trotzdem');
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 1 });
    expect(sync().error).toBeUndefined();
    expect(syncIndicator(sync())).not.toBe('action');
    expect(sync().status?.issues.map((i) => i.message)).toContain(OWN_SNAPSHOT_BROKEN_TEXT);
    // no new snapshot before 24 hours (P-SU2-1); the data set stays whole
    expect(gh.files.get(own)!.text).toBe(cut);
    expect(Object.values(state().items).map((i) => i.title)).toContain('Trotzdem');
  });

  it('a conflict on writing is retried once at once', async () => {
    await sync().connect(spec());
    sync().dismissPrompt();
    await createItem('Kino');
    const conflict: FakeResponse = { status: 409, headers: {}, body: '{"message":"does not match"}' };
    // the next PUT (the own log) fails as if another tab had written it
    const original = gh.handle.bind(gh);
    let failed = false;
    gh.handle = (req) => (!failed && req.method === 'PUT' ? ((failed = true), conflict) : original(req));
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 1 });
    expect(failed).toBe(true);
  });

  it('„Trennen“ keeps the cloud data and the key: connecting the same place binds again without the recovery key', async () => {
    await createItem('Laufen');
    await sync().connect(spec());
    sync().dismissPrompt();
    const files = gh.files.size;
    const ws = (await repo.readFlag(SYNC_FLAGS.workspaceId))!;
    await sync().disconnect();
    expect(keys.secrets.has(SECRET_CONNECTION)).toBe(false);
    expect(keys.map.has(ws)).toBe(true);
    expect(gh.files.size).toBe(files);
    expect(sync()).toMatchObject({ connected: false, folderName: undefined, target: undefined, devices: undefined });
    expect(await repo.readFlag(SYNC_FLAGS.workspaceId)).toBe('');
    expect(state().toast?.text).toBe('Getrennt — die Daten in der Cloud bleiben, der Bestand auf diesem Gerät auch');
    expect(await sync().connect(spec())).toMatchObject({ kind: 'synced' });
    expect(sync().prompt).toBeUndefined(); // no „join“: the key is still there
    expect(await repo.readFlag(SYNC_FLAGS.workspaceId)).toBe(ws);
  });

  it('„Trennen und Cloud-Daten löschen“ removes the workspace files and keys; foreign files stay', async () => {
    gh.put('README.md', 'mein Repo');
    await createItem('Laufen');
    await sync().connect(spec());
    sync().dismissPrompt();
    const ws = (await repo.readFlag(SYNC_FLAGS.workspaceId))!;
    expect(await sync().disconnect({ deleteCloud: true })).toMatchObject({ kind: 'skipped' });
    expect([...gh.files.keys()]).toEqual(['README.md']);
    expect(keys.map.has(ws)).toBe(false);
    expect(keys.secrets.size).toBe(0);
    expect(state().toast?.text).toBe('Getrennt und die Daten in der Cloud gelöscht — der Bestand auf diesem Gerät bleibt');
    expect(Object.values(state().items).map((i) => i.title)).toEqual(['Laufen']);
  });

  it('a failed deletion keeps the device connected', async () => {
    await sync().connect(spec());
    sync().dismissPrompt();
    gh.failures.push({ status: 401, headers: {}, body: '{}' });
    expect(await sync().disconnect({ deleteCloud: true })).toMatchObject({ kind: 'failed' });
    expect(sync().connected).toBe(true);
    expect(keys.secrets.has(SECRET_CONNECTION)).toBe(true);
    expect(state().toast?.text).toMatch(/^Löschen nicht vollständig: /);
  });

  it('after a restart the connection comes back from the key store without a question', async () => {
    await sync().connect(spec());
    sync().dismissPrompt();
    reset();
    await sync().load();
    expect(sync()).toMatchObject({ connected: true, folderName: 'GitHub · anna/kalender-sync › daten', target: { provider: 'github' } });
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
  });

  it('without a target a manual run says where to connect', async () => {
    expect(await sync().syncNow()).toEqual({ kind: 'skipped', reason: 'no-folder' });
    expect(state().toast?.text).toBe('Erst einen Speicherort verbinden: Sync & Geräte');
  });
});

describe('a run after a local change (requirement 7)', () => {
  /** Timers by hand: the delay is checked, the callback called when the test says so. */
  function manualTimer() {
    const pending = new Map<number, { fn: () => void; ms: number }>();
    let n = 0;
    return {
      pending,
      last: () => [...pending.values()].at(-1),
      /** The timer of the newest entry runs out. */
      fire: () => {
        const [id, entry] = [...pending.entries()].at(-1)!;
        pending.delete(id);
        entry.fn();
      },
      timer: { set: (fn: () => void, ms: number) => (pending.set(++n, { fn, ms }), n), clear: (h: unknown) => void pending.delete(h as number) },
    };
  }

  it('5 s after the last change (a burst is one run); once a run of the series ran, never within 30 s of it; then it uploads', async () => {
    await sync().connect(spec());
    sync().dismissPrompt();
    const t = manualTimer();
    const stop = watchLocalChanges(t.timer);
    // r13-su2 (requirement 2, L-78): right after a run (here: connect) the first change after a quiet phase runs 5 s later
    // (before: it waited for the throttle) …
    await createItem('Kino');
    expect(t.pending.size).toBe(1);
    expect(t.last()!.ms).toBe(5000);
    // … and so does the next one of the same series as long as no run of the series ran (R13-SU2-B1, L-78: before, „Theater“
    // waited for the throttle of the connect run)
    await createItem('Theater');
    expect(t.pending.size).toBe(1);
    expect(t.last()!.ms).toBe(5000);
    let from = gh.log.length;
    t.fire();
    await vi.waitFor(() => expect(sync().running).toBe(false));
    await vi.waitFor(() => expect(gh.count(/^PUT .*\/log\//, from)).toBe(1));
    expect(sync().status?.appended).toBe(2);
    // a run of the series ran: the next change of the series waits for the throttle
    await createItem('Oper');
    expect(t.pending.size).toBe(1);
    expect(t.last()!.ms).toBeGreaterThan(AUTO_MIN_INTERVAL_MS - 5000);
    expect(t.last()!.ms).toBeLessThanOrEqual(AUTO_MIN_INTERVAL_MS);
    // later (a quiet phase): 5 s after the last change
    pastThrottle();
    await createItem('Konzert');
    expect(t.pending.size).toBe(1);
    expect(t.last()!.ms).toBe(5000);
    from = gh.log.length;
    t.fire();
    await vi.waitFor(() => expect(sync().running).toBe(false));
    await vi.waitFor(() => expect(gh.count(/^PUT .*\/log\//, from)).toBe(1));
    expect(sync().status?.appended).toBe(2);
    stop();
    expect(t.pending.size).toBe(0);
  });

  it('R13-SU2-B1: a run just before (the return), then two changes 2 s apart – the run follows 5 s after the second, no throttle', async () => {
    await sync().connect(spec());
    sync().dismissPrompt();
    const t = manualTimer();
    const stop = watchLocalChanges(t.timer);
    let clock = Date.now() + AUTO_MIN_INTERVAL_MS + 1;
    configureSync({ clock: () => clock });
    // back in the app: the return run
    expect(await syncOnReturn()).toMatchObject({ kind: 'synced' });
    clock += 1_500;
    await createItem('Kino');
    clock += 2_000;
    await createItem('Theater');
    expect(t.pending.size).toBe(1);
    expect(t.last()!.ms).toBe(5000);
    // the timer runs out 5 s later: the run goes, it is not planned again for the throttle
    clock += 5_000;
    const from = gh.log.length;
    t.fire();
    await vi.waitFor(() => expect(gh.count(/^PUT .*\/log\//, from)).toBe(1));
    await vi.waitFor(() => expect(sync().running).toBe(false));
    expect(sync().status?.appended).toBe(2);
    expect(t.pending.size).toBe(0);
    stop();
  });

  it('R13-S2-B1: a change made while a run writes (after it read the local state) goes up after the throttle, not dropped', async () => {
    await sync().connect(spec());
    sync().dismissPrompt();
    const t = manualTimer();
    const stop = watchLocalChanges(t.timer);
    let clock = Date.now() + AUTO_MIN_INTERVAL_MS + 1;
    configureSync({ clock: () => clock });
    await createItem('Theater');
    t.pending.clear();
    // the change lands while the run writes its log – too late for this run
    const handle = gh.handle.bind(gh);
    let during: Promise<unknown> | undefined;
    gh.handle = (req) => {
      if (!during && req.method === 'PUT' && req.url.includes('/log/')) during = createItem('Kino');
      return handle(req);
    };
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    await during;
    gh.handle = handle;
    expect(t.pending.size).toBe(1);
    // the timer runs out right after the run: it waits for the throttle instead of being dropped as „recent“
    t.fire();
    expect(t.pending.size).toBe(1);
    expect(t.last()!.ms).toBe(AUTO_MIN_INTERVAL_MS);
    clock += AUTO_MIN_INTERVAL_MS + 1;
    const from = gh.log.length;
    t.fire();
    await vi.waitFor(() => expect(gh.count(/^PUT .*\/log\//, from)).toBe(1));
    await vi.waitFor(() => expect(sync().running).toBe(false));
    expect(sync().status?.appended).toBe(1);
    stop();
  });

  it('a run in flight: the change goes after it; changes the sync applies and changes without a target start nothing', async () => {
    await createItem('Laufen');
    await sync().connect(spec());
    const code = sync().prompt?.kind === 'recovery-key' ? (sync().prompt as { code: string }).code : '';
    sync().dismissPrompt();
    const t = manualTimer();
    const stop = watchLocalChanges(t.timer);
    pastThrottle();
    await createItem('Kino');
    useSyncStore.setState({ running: true });
    t.fire();
    expect(t.pending.size).toBe(1); // scheduled again instead of a second run
    useSyncStore.setState({ running: false });
    t.pending.clear();
    // another device renames: applying it is no local change
    const ipad = await secondDevice(code);
    await ipad.renameFirst('Laufen am Abend');
    configureSync({ clock: () => Date.now() + 3 * AUTO_MIN_INTERVAL_MS });
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', changes: 1 });
    expect(t.pending.size).toBe(0);
    // nothing connected: nothing scheduled
    await sync().disconnect();
    await createItem('Ohne Ziel');
    expect(t.pending.size).toBe(0);
    stop();
  });
});

describe('r13-s6: media through the store over GitHub', () => {
  it('the record travels in the log, the bytes as sealed files under assets/ – once; the stored image on demand, arrival said', async () => {
    const full = Uint8Array.from({ length: 60_000 }, (_, i) => (i * 13 + 5) % 251);
    const preview = Uint8Array.from({ length: 4_000 }, (_, i) => (i * 7) % 251);
    const id = assetIdOf(full);
    const bytes = new Map<string, Uint8Array>([
      [`full:${id}`, full],
      [`preview:${id}`, preview],
    ]);
    const media: LocalAssetBytes = {
      has: async (ref) => bytes.has(`${ref.variant}:${ref.id}`),
      get: async (ref) => bytes.get(`${ref.variant}:${ref.id}`),
      put: async (ref, b) => void bytes.set(`${ref.variant}:${ref.id}`, b),
    };
    configureSync({ media });
    const now = Date.now();
    await state().putAssets([
      {
        id,
        kind: 'image',
        mime: 'image/jpeg',
        bytes: full.byteLength,
        width: 2048,
        height: 1536,
        preview: { mime: 'image/jpeg', bytes: preview.byteLength, width: 512, height: 384 },
        origin: { source: 'paste', name: 'Tafel.jpg' },
        createdAt: now,
        updatedAt: now,
      },
    ]);
    expect(await sync().connect(spec())).toMatchObject({ kind: 'synced' });
    const assetPaths = () => [...gh.files.keys()].filter((p) => p.startsWith('daten/assets/'));
    expect(assetPaths()).toHaveLength(2);
    const ws = (await repo.readFlag(SYNC_FLAGS.workspaceId))!;
    expect(JSON.parse((await repo.readFlag(SYNC_FLAGS.mediaUploaded))!)).toEqual({ ws, keys: [`full:${id}`, `preview:${id}`] });
    // the log carries the record (sealed, small), never the bytes; no id in clear anywhere in the repo
    const logs = [...gh.files].filter(([p]) => p.startsWith('daten/log/'));
    expect(logs.reduce((n, [, f]) => n + f.text.length, 0)).toBeLessThan(20_000);
    expect(JSON.stringify([...gh.files])).not.toContain(id);
    // a second run writes no media file
    pastThrottle();
    const from = gh.log.length;
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    expect(gh.log.slice(from).filter((l) => !l.startsWith('GET') && l.includes('/assets/'))).toEqual([]);
    // the stored image gone from this device: fetched from the target when a reader asks, and its arrival is said
    bytes.delete(`full:${id}`);
    const arrived: string[] = [];
    const stop = onAssetBytesArrived((ids) => {
      if (ids !== 'all') arrived.push(...ids);
    });
    expect(await fetchRemoteAsset(id, 'full', 'image/jpeg')).toBe(true);
    expect(bytes.get(`full:${id}`)).toEqual(full);
    expect(arrived).toEqual([id]);
    stop();
    // disconnected: no way to the target any more
    await sync().disconnect();
    expect(await fetchRemoteAsset(id, 'full', 'image/jpeg')).toBe(false);
  });
});

describe('syncIndicator', () => {
  const base = { folderName: 'x', connected: true, running: false, prompt: undefined, choice: undefined, problem: undefined, readOnly: false, error: undefined };
  it('maps the state to the four words (and „off“)', () => {
    expect(syncIndicator({ ...base, folderName: undefined })).toBe('off');
    expect(syncIndicator(base)).toBe('current');
    expect(syncIndicator({ ...base, running: true })).toBe('syncing');
    expect(syncIndicator({ ...base, problem: 'rate-limit' })).toBe('offline');
    expect(syncIndicator({ ...base, problem: 'quota' })).toBe('action');
    expect(syncIndicator({ ...base, connected: false })).toBe('action');
    expect(syncIndicator({ ...base, readOnly: true })).toBe('action');
    expect(syncIndicator({ ...base, prompt: { kind: 'join' } })).toBe('action');
    expect(syncIndicator({ ...base, error: 'Ordner gesperrt' })).toBe('action');
    // r13-sic2 (L-78: a sixth word): iCloud without upload values or still uploading is never „aktuell“
    expect(SYNC_INDICATOR_LABEL).toEqual({ off: 'Nicht verbunden', current: 'Aktuell', syncing: 'Gleicht ab …', offline: 'Offline', action: 'Aktion nötig', pending: 'Upload-Stand unbekannt' });
  });

  it('r13-sic2: upload values missing → „Upload-Stand unbekannt“, uploading → „iCloud lädt noch hoch (n)“, a full iCloud → action; counter-check: all uploaded → „Aktuell“', () => {
    const summary = { waiting: 0, uploading: 0, uploadUnknown: 0, conflictVersions: 0, copies: 0, manifestCopies: 0 };
    const cloud = (s: Partial<typeof summary> & { uploadError?: 'quota' | 'server' }) => ({ place: 'iCloud', summary: { ...summary, ...s }, waits: [] });
    expect(syncIndicator({ ...base, cloud: cloud({ uploadUnknown: 3 }) })).toBe('pending');
    expect(syncStateLabel({ ...base, cloud: cloud({ uploadUnknown: 3 }) })).toBe('Upload-Stand unbekannt');
    expect(syncStateLabel({ ...base, cloud: cloud({ uploading: 2 }) })).toBe('iCloud lädt noch hoch (2)');
    expect(syncIndicator({ ...base, cloud: cloud({ uploadError: 'quota' }) })).toBe('action');
    expect(syncIndicator({ ...base, cloud: cloud({ uploadError: 'server' }) })).toBe('pending');
    expect(syncStateLabel({ ...base, cloud: cloud({}) })).toBe('Aktuell');
    expect(syncStateLabel(base)).toBe('Aktuell');
    // waiting for another device's files: the files counted, the cloud named
    const waiting = { since: 0, long: false, canUpload: false, devices: [{ deviceId: 'dev-a', name: 'iPad', files: 2 }] };
    expect(syncStateLabel({ ...base, waiting, cloud: cloud({}) })).toBe('Wartet auf iCloud (2 Dateien)');
  });
});
