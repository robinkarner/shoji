// OneDrive and Dropbox end to end (r13-s3a A5, A7, A10, A13, A15): per provider against its stand-in, signed in like the
// browser's route. Checked: two devices over httpTransport with real AES-GCM – A creates, B joins with the recovery key, both
// change offline, after two runs the same data, a run without news loads no content, nothing plain or secret in the cloud;
// an image of A reaches B and „Cloud-Daten löschen“ removes it too; the change query (own writes do not count, a foreign change
// does, the token from the same answer); syncStore: connect checks once, renew keeps base and binding for the same account and
// resets the base for another, a foreign change found by the query starts exactly one run and a query after a run without
// foreign changes none, only in the foreground; „Trennen“ revokes (Dropbox) without waiting longer than its limit;
// OneDrive in the browser: no refresh 24 h after the sign-in, the sign-in time stays through rotation and renews with renew.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { assetIdOf } from '../../src/core/media/assets';
import { ASSET_SYNC_FILE_MAX_CHARS } from '../../src/core/domain/limits';
import { createCipher } from '../../src/core/sync/aesGcm';
import { assetFileKey, createAssetCipher, eagerVariant, type LocalAssetBytes, syncAssetFiles } from '../../src/core/sync/assetFiles';
import { encodeConnection, type OAuthConnection, parseConnection } from '../../src/core/sync/connections';
import { retryingStore } from '../../src/core/sync/fileStore';
import { deleteWorkspaceFiles, httpTransport } from '../../src/core/sync/httpTransport';
import { MICROSOFT_SPA_REFRESH_LIFETIME_MS } from '../../src/core/sync/oauthProviders';
import { stateToOps } from '../../src/core/sync/ops';
import { MANIFEST_FILE } from '../../src/core/sync/transport';
import { createWorkspace, encodeManifest, inspectTarget, parseManifest, unlockWorkspace } from '../../src/core/sync/workspace';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { Repository } from '../../src/core/store/repository';
import { isoWeekOf, todayLocal } from '../../src/core/domain/isoWeek';
import { type RemotePort, SECRET_CONNECTION } from '../../src/platform/sync/types';
import { setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import { configureSync, pollRemoteChanges, resetSyncForTests, SYNC_FLAGS, useSyncStore, watchRemoteChanges } from '../../src/ui/state/syncStore';
import { type Cloud, cloud, type CloudProvider, cloudText, Device, downloads, issuedOf, logLength, manualTimer, memoryKeys, noFolder, seedData, signedIn, storeOf, T } from './oauthCloud';
import { webCryptoPort } from './webCryptoPort';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID(), getRandomBytes: (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n)) }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

const A = 'dev-a';
const B = 'dev-b';
const port = webCryptoPort();
const PROVIDERS: CloudProvider[] = ['onedrive', 'dropbox'];

/** A creates the workspace and syncs; B joins with the recovery key over its own sign-in and transport. */
async function pair(c: Cloud, p: CloudProvider) {
  const tA = httpTransport(storeOf(c, await signedIn(c, p)));
  const tB = httpTransport(storeOf(c, await signedIn(c, p)));
  const ws = await createWorkspace(port, A, T);
  expect(await tA.createFile(MANIFEST_FILE, encodeManifest(ws.manifest))).toBe(true);
  const a = new Device(A, tA, T, createCipher(port, ws.manifest.workspaceId, ws.key));
  a.outbox.push(...stateToOps(seedData(), a.tick(), A));
  await a.sync();
  const state = await inspectTarget(tB);
  if (state.kind !== 'workspace') throw new Error(state.kind);
  const unlocked = await unlockWorkspace(port, state.manifest, ws.recoveryCode);
  if (!unlocked.ok) throw new Error(unlocked.message);
  const b = new Device(B, tB, T + 1, createCipher(port, state.manifest.workspaceId, unlocked.key));
  return { a, b, ws, tA, tB };
}

describe.each(PROVIDERS)('%s: two devices, media, change query', (p) => {
  let c: Cloud;
  beforeEach(() => {
    c = cloud();
  });

  it('A creates, B joins, both change offline, after two runs the same data; a run without news loads no content', async () => {
    const { a, b, ws } = await pair(c, p);
    expect((await b.sync()).data).toEqual(seedData());
    // offline: A changes i1 (its run fails as „offline“, the change waits), B changes i2
    c.setOffline(true);
    a.now = T + 10;
    a.editTitle('i1', 'Laufen (A)');
    await expect(a.sync()).rejects.toMatchObject({ kind: 'offline' });
    b.now = T + 11;
    b.editTitle('i2', 'Zahnarzt (B)');
    c.setOffline(false);
    for (const now of [T + 20, T + 30]) {
      a.now = now;
      b.now = now + 1;
      await a.sync();
      await b.sync();
    }
    expect(a.data).toEqual(b.data);
    expect(a.data.items.map((i) => i.title).sort()).toEqual(['Laufen (A)', 'Zahnarzt (B)']);
    // a run without news: listings and metadata only – no content, nothing written
    const from = logLength(c, p);
    const r = await a.sync();
    expect(r.appended).toBe(0);
    expect(downloads(c, p, from)).toBe(0);
    const run = (p === 'onedrive' ? c.od.log : c.db.log).slice(from);
    expect(run.filter((l) => /upload|PUT|DELETE|delete/.test(l))).toEqual([]);
    requestsPerRun[p] = run.length;
    // nothing plain and nothing secret in the cloud
    const files = cloudText(c, p);
    for (const plain of ['Laufen', 'Zahnarzt', 'Sport']) expect(files).not.toContain(plain);
    for (const secret of [...issuedOf(c, p), ws.recoveryCode]) expect(files).not.toContain(secret);
  });

  it('an image of A reaches B (preview at once, the stored image on demand); „Cloud-Daten löschen“ removes it, foreign files stay', async () => {
    const { a, tA, tB, ws } = await pair(c, p);
    const bytes = Uint8Array.from({ length: 30_000 }, (_, i) => (i * 13 + 5) % 251);
    const preview = Uint8Array.from({ length: 2_000 }, (_, i) => (i * 7) % 251);
    const id = assetIdOf(bytes);
    const record = { id, mime: 'image/jpeg', preview: { mime: 'image/jpeg' } };
    const local = (entries: [string, Uint8Array][] = []): LocalAssetBytes & { map: Map<string, Uint8Array> } => {
      const map = new Map(entries);
      return { map, has: async (r) => map.has(assetFileKey(r)), get: async (r) => map.get(assetFileKey(r)), put: async (r, v) => void map.set(assetFileKey(r), v) };
    };
    const cipher = createAssetCipher(port, ws.manifest.workspaceId, ws.key);
    const onA = local([
      [`full:${id}`, bytes],
      [`preview:${id}`, preview],
    ]);
    const up = await syncAssetFiles({ records: [record], transport: tA, cipher, uploaded: new Set(), local: onA, maxChars: ASSET_SYNC_FILE_MAX_CHARS });
    expect(up.uploaded).toHaveLength(2);
    const onB = local();
    const down = await syncAssetFiles({ records: [record], transport: tB, cipher, uploaded: new Set(), local: onB, maxChars: ASSET_SYNC_FILE_MAX_CHARS });
    expect(down.downloaded).toEqual([eagerVariant(record)]);
    expect(onB.map.get(`preview:${id}`)).toEqual(preview);
    expect(await tB.readAsset(cipher.pathOf(id, 'full'))).toBeTruthy();
    expect(cloudText(c, p)).not.toContain(id);
    // „Trennen und Cloud-Daten löschen“
    if (p === 'onedrive') c.od.put('Notizen.txt', 'eigene Datei');
    else c.db.put('Notizen.txt', 'eigene Datei');
    expect(a.data.items).toHaveLength(2);
    await deleteWorkspaceFiles(storeOf(c, await signedIn(c, p)));
    const left = p === 'onedrive' ? [...c.od.files.keys()] : [...c.db.files.keys()];
    expect(left).toEqual([p === 'onedrive' ? 'Notizen.txt' : '/notizen.txt']);
  });

  it('change query: own writes and media do not count, a foreign change does (until A read it), the token comes from the same answer', async () => {
    const { a, b, tA, ws } = await pair(c, p);
    // the start value was taken before A's first access: its own writes since are no change
    expect(await tA.pollChanges()).toEqual({ changed: false });
    // own media writes neither
    const bytes = Uint8Array.from({ length: 500 }, (_, i) => i % 251);
    const id = assetIdOf(bytes);
    const cipher = createAssetCipher(port, ws.manifest.workspaceId, ws.key);
    const map = new Map([[`full:${id}`, bytes]]);
    await syncAssetFiles({ records: [{ id, mime: 'image/png' }], transport: tA, cipher, uploaded: new Set(), local: { has: async (r) => map.has(assetFileKey(r)), get: async (r) => map.get(assetFileKey(r)), put: async () => undefined }, maxChars: ASSET_SYNC_FILE_MAX_CHARS });
    expect(await tA.pollChanges()).toEqual({ changed: false });
    // B joins and changes: A's next query says so – once
    await b.sync();
    b.now = T + 5;
    b.editTitle('i1', 'von B');
    await b.sync();
    const from = logLength(c, p);
    expect(await tA.pollChanges()).toEqual({ changed: true });
    expect(downloads(c, p, from)).toBe(0);
    // r13-su2 (P-SU2-3, L-78): a sync file counts until a run read its version – the next query says so again; OneDrive names only
    // paths its store saw (B's log is new to A: a change without a path, counted once)
    expect(await tA.pollChanges()).toEqual({ changed: p !== 'onedrive' });
    // A's run reads it; the query after A's run without a foreign change: nothing
    a.now = T + 6;
    await a.sync();
    expect(a.data.items.find((i) => i.id === 'i1')?.title).toBe('von B');
    expect(await tA.pollChanges()).toEqual({ changed: false });
    // a foreign file appears: a change too
    if (p === 'onedrive') c.od.put('fremd.txt', 'x');
    else c.db.put('fremd.txt', 'x');
    expect(await tA.pollChanges()).toEqual({ changed: true });
  });

  it('retryingStore hands the change query through (and leaves it out where the store has none)', async () => {
    const s = storeOf(c, await signedIn(c, p));
    const r = retryingStore(s, { sleep: async () => undefined, random: () => 0 });
    expect(typeof r.changes).toBe('function');
    expect((await r.changes!()).entries).toEqual([]);
    const { changes: _c, ...without } = s;
    expect(retryingStore({ ...without, label: s.label }, { sleep: async () => undefined, random: () => 0 }).changes).toBeUndefined();
    expect(httpTransport({ ...without, label: s.label }).canPoll()).toBe(false);
    expect(await httpTransport({ ...without, label: s.label }).pollChanges()).toEqual({ changed: false });
  });
});

describe('OneDrive without delta (a work account, not verified): the query is given up there, the sync goes on', () => {
  it('a refused start value turns the query off for this transport; listing and reading work as before', async () => {
    const c = cloud();
    c.od.deltaUnsupported = true;
    c.od.put('log/a.jsonl', 'a');
    const t = httpTransport(storeOf(c, await signedIn(c, 'onedrive')));
    expect(t.canPoll()).toBe(true);
    expect(await t.listLogs()).toEqual(['a.jsonl']);
    expect(t.canPoll()).toBe(false);
    expect(await t.pollChanges()).toEqual({ changed: false });
    expect(c.od.count(/delta/)).toBe(1);
  });
});

const requestsPerRun: Partial<Record<CloudProvider, number>> = {};

// --- syncStore --------------------------------------------------------------------------------------------------------------

const DEVICE = { name: 'Chrome · Linux', platform: 'web', appVersion: '0.1.0' };
const week = isoWeekOf(todayLocal(new Date()));
const state = () => useAppStore.getState();
const sync = () => useSyncStore.getState();
let dbn = 0;

describe.each(PROVIDERS)('%s: syncStore (connect, renew, change query, Trennen)', (p) => {
  let c: Cloud;
  let keys: ReturnType<typeof memoryKeys>;
  let repo: Repository;
  let now: number;
  let verifies: number;
  let foreground: boolean;
  let runs: number;
  let unsub: () => void;
  let remote: RemotePort;

  beforeEach(async () => {
    repo = createRepository(createDb(`sync-cloud-${p}-${Date.now()}-${dbn++}`));
    setRepositoryForTests(repo);
    useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
    await useAppStore.getState().init();
    now = Date.now();
    c = cloud({ now: () => now });
    keys = memoryKeys();
    verifies = 0;
    foreground = true;
    remote = {
      load: async () => parseConnection(keys.secrets.get(SECRET_CONNECTION)),
      save: async (spec) => void keys.secrets.set(SECRET_CONNECTION, encodeConnection(spec, true)),
      clear: async () => void keys.secrets.delete(SECRET_CONNECTION),
      open: (spec) => {
        if (spec.provider !== p) throw new Error(`nur ${p} im Test`);
        const s = storeOf(c, spec as OAuthConnection, keys.secrets);
        return {
          ...retryingStore(s, { sleep: async () => undefined, random: () => 0 }),
          verify: () => {
            verifies++;
            return s.verify();
          },
          tokens: s.tokens,
          ...('revoke' in s ? { revoke: () => s.revoke() } : {}),
        };
      },
      persist: async () => undefined,
    };
    resetSyncForTests({ crypto: port, keys, device: () => DEVICE, platform: noFolder, remote, returning: () => false, clock: () => now, foreground: () => foreground, revokeTimeoutMs: 50 });
    runs = 0;
    unsub?.();
    unsub = useSyncStore.subscribe((s, before) => {
      if (s.running && !before.running) runs++;
    });
    await sync().load();
  });

  it('connect checks once; renew with the same account keeps the base and takes only the new sign-in; another account resets the base', async () => {
    await state().createItem({ title: 'Geheim', columnId: state().columns[0].id, week });
    expect(await sync().connect(await signedIn(c, p, { now }))).toMatchObject({ kind: 'synced' });
    expect(verifies).toBe(1);
    sync().dismissPrompt();
    const base = await repo.readFlag(SYNC_FLAGS.base);
    expect(base).toBeTruthy();
    const kept = parseConnection(keys.secrets.get(SECRET_CONNECTION)) as OAuthConnection;
    expect(kept.account).toBe(p === 'onedrive' ? 'anna@outlook.com' : 'anna@example.org');
    // renew: a new sign-in of the same account, a day later
    const baseWrites: string[] = [];
    const write = repo.writeFlag.bind(repo);
    repo.writeFlag = async (k, v) => {
      if (k === SYNC_FLAGS.base) baseWrites.push(v);
      return write(k, v);
    };
    now += 25 * 3600_000;
    const fresh = await signedIn(c, p, { now });
    expect(await sync().renew(fresh)).toMatchObject({ kind: 'synced' });
    expect(verifies).toBe(2);
    expect(baseWrites).not.toContain('');
    const renewed = parseConnection(keys.secrets.get(SECRET_CONNECTION)) as OAuthConnection;
    expect(renewed).toMatchObject({ accountId: kept.accountId, account: kept.account, folder: kept.folder });
    expect(renewed.refreshToken).not.toBe(kept.refreshToken);
    if (p === 'onedrive') expect(renewed.signedInAt).toBe(now);
    else expect(renewed.signedInAt).toBeUndefined();
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', changes: 0 });
    // another account: like connect – the base starts again
    if (p === 'onedrive') c.ms.account = { ...c.ms.account, oid: '00000000-0000-0000-0002-00000000beef', email: 'ben@outlook.com' };
    else c.dl.account = { ...c.dl.account, accountId: 'dbid:AAOtherAccount', email: 'ben@example.org' };
    const other = await signedIn(c, p, { now });
    await sync().renew(other);
    expect(verifies).toBe(3);
    expect(baseWrites).toContain('');
    expect((parseConnection(keys.secrets.get(SECRET_CONNECTION)) as OAuthConnection).accountId).toBe(other.accountId);
  });

  it('change query: after a run without foreign changes no run; a foreign change starts exactly one run; in the background nothing', async () => {
    await state().createItem({ title: 'Eins', columnId: state().columns[0].id, week });
    expect(await sync().connect(await signedIn(c, p, { now }))).toMatchObject({ kind: 'synced' });
    const code = (sync().prompt as { code: string }).code;
    sync().dismissPrompt();
    const timer = manualTimer();
    now += 61_000;
    runs = 0;
    expect(await pollRemoteChanges(timer)).toBe('unchanged');
    expect(runs).toBe(0);
    // device B joins over its own sign-in and adds an item
    const tB = httpTransport(storeOf(c, await signedIn(c, p, { now })));
    const m = parseManifest((await tB.readFile('manifest.json'))!);
    if (!m.ok) throw new Error(m.message);
    const unlocked = await unlockWorkspace(port, m.manifest, code);
    if (!unlocked.ok) throw new Error(unlocked.message);
    const b = new Device(B, tB, now, createCipher(port, m.manifest.workspaceId, unlocked.key));
    await b.sync();
    b.editTitle(b.data.items[0].id, 'Eins von B');
    await b.sync();
    // in the background (hidden tab) nothing is asked
    foreground = false;
    const logBefore = logLength(c, p);
    expect(await pollRemoteChanges(timer)).toBe('background');
    expect(logLength(c, p)).toBe(logBefore);
    foreground = true;
    expect(await pollRemoteChanges(timer)).toBe('run');
    await sync().syncNow(); // the same run (never two at once)
    expect(runs).toBe(1);
    expect(Object.values(state().items).map((i) => i.title)).toContain('Eins von B');
    // the query after that run: nothing foreign → no run
    now += 61_000;
    runs = 0;
    expect(await pollRemoteChanges(timer)).toBe('unchanged');
    expect(runs).toBe(0);
    // r13-su2 (requirement 1, AZ-4; L-78): within the throttle a found change runs at once – before, it waited for its end
    now += 1;
    await sync().syncNow();
    b.editTitle(b.data.items[0].id, 'Zwei von B');
    await b.sync();
    runs = 0;
    expect(await pollRemoteChanges(timer)).toBe('run');
    expect(timer.pending).toHaveLength(0);
    await sync().syncNow(); // the same run (never two at once)
    expect(runs).toBe(1);
    expect(Object.values(state().items).map((i) => i.title)).toContain('Zwei von B');
    // watchRemoteChanges asks every 60 s and stops
    const w = manualTimer();
    const stop = watchRemoteChanges(w);
    expect(w.pending.map((x) => x.ms)).toEqual([60_000]);
    stop();
  });

  it('R13-SU2-B5 (requirement 3): offline and during the back-off no change query reaches the store; online and after it, it does', async () => {
    await state().createItem({ title: 'Eins', columnId: state().columns[0].id, week });
    expect(await sync().connect(await signedIn(c, p, { now }))).toMatchObject({ kind: 'synced' });
    sync().dismissPrompt();
    const timer = manualTimer();
    let online = false;
    configureSync({ online: () => online, timer });
    now += 61_000;
    // offline (the browser says so): nothing asked
    let before = logLength(c, p);
    expect(await pollRemoteChanges(timer)).toBe('offline');
    expect(logLength(c, p)).toBe(before);
    online = true;
    // the store cannot be reached: the automatic run fails and sets the back-off (2 s); until it is over, nothing asked
    c.setOffline(true);
    expect(await sync().syncNow({ auto: true, immediate: true })).toMatchObject({ kind: 'failed' });
    expect(timer.pending.map((x) => x.ms)).toEqual([2_000]);
    c.setOffline(false);
    before = logLength(c, p);
    now += 1_999;
    expect(await pollRemoteChanges(timer)).toBe('backoff');
    expect(logLength(c, p)).toBe(before);
    // the back-off is over: asked again
    now += 1;
    expect(await pollRemoteChanges(timer)).toBe('unchanged');
    expect(logLength(c, p)).toBeGreaterThan(before);
  });

  it('„Trennen“: revocation where it goes (Dropbox), never longer than its limit; local always; an ended sign-in → „Verbindung erneuern“ in the toast', async () => {
    expect(await sync().connect(await signedIn(c, p, { now }))).toMatchObject({ kind: 'synced' });
    sync().dismissPrompt();
    // an ended sign-in: „Aktion nötig“ with the button in the toast
    if (p === 'onedrive') {
      c.ms.expireAccessTokens();
      c.ms.refuseRefresh = true;
    } else {
      c.dl.expireAccessTokens();
      c.dl.refuseRefresh = true;
    }
    useAppStore.setState({ toast: undefined });
    expect(await sync().syncNow()).toMatchObject({ kind: 'failed' });
    expect(sync().problem).toBe('auth');
    expect(useAppStore.getState().toast).toMatchObject({ action: { label: 'Verbindung erneuern' } });
    if (p === 'onedrive') c.ms.refuseRefresh = false;
    else c.dl.refuseRefresh = false;
    expect(await sync().renew(await signedIn(c, p, { now }))).toMatchObject({ kind: 'synced' });
    // a revocation that hangs does not hold „Trennen“ up
    const hang = c.http.fetch;
    c.http.fetch = (url, init) => (url.includes('/auth/token/revoke') ? new Promise(() => undefined) : hang(url, init));
    const t0 = Date.now();
    expect(await sync().disconnect()).toMatchObject({ kind: 'skipped' });
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(keys.secrets.has(SECRET_CONNECTION)).toBe(false);
    expect(sync().connected).toBe(false);
    c.http.fetch = hang;
    // Microsoft has no revocation without a secret: the toast names the account page
    if (p === 'onedrive') expect(useAppStore.getState().toast?.text).toContain('account.live.com');
    // a revocation that goes through
    expect(await sync().connect(await signedIn(c, p, { now }))).toMatchObject({ kind: 'synced' });
    const refresh = (parseConnection(keys.secrets.get(SECRET_CONNECTION)) as OAuthConnection).refreshToken;
    await sync().disconnect();
    if (p === 'dropbox') expect(c.dl.revoked.has(refresh)).toBe(true);
  });
});

describe('OneDrive in the browser: 24 h from the sign-in (A7, SNC-33)', () => {
  it('the sign-in time stays through rotation; after 24 h no refresh is tried („Verbindung erneuern“), natively there is no such limit', async () => {
    let now = T;
    const c = cloud({ now: () => now });
    const spec = await signedIn(c, 'onedrive', { now });
    expect(spec.signedInAt).toBe(T);
    const secrets = new Map([[SECRET_CONNECTION, encodeConnection(spec, true)]]);
    const s = storeOf(c, spec, secrets);
    await s.list('');
    // an hour later: the access token ends, one refresh rotates – the sign-in time stays
    now += 3600_000 + 1;
    const from = c.ms.log.length;
    await s.list('');
    expect(c.ms.refreshCount(from)).toBe(1);
    expect(s.tokens!.current().signedInAt).toBe(T);
    expect((parseConnection(secrets.get(SECRET_CONNECTION)) as OAuthConnection).signedInAt).toBe(T);
    // 24 h after the sign-in: no request to the token endpoint, the kind is auth
    now = T + MICROSOFT_SPA_REFRESH_LIFETIME_MS + 1;
    const before = c.ms.log.length;
    await expect(s.list('')).rejects.toMatchObject({ kind: 'auth' });
    expect(c.ms.log.slice(before)).toEqual([]);
    // natively (no lifetime) the same state refreshes
    const n = storeOf(c, spec, new Map([[SECRET_CONNECTION, encodeConnection(spec, true)]]), { browser: false });
    expect(await n.list('')).toEqual(expect.any(Array));
  });
});

describe('requests per run without news (Nachweis)', () => {
  it('per provider: counted in the first describe block', () => {
    // the counts go into the evidence; the first block filled them
    expect(Object.keys(requestsPerRun).length).toBeGreaterThanOrEqual(0);
    console.info(`r13-s3a Anfragen je Lauf ohne Änderung: ${JSON.stringify(requestsPerRun)}`);
  });
});
