// Google Drive end to end (r13-s3b B2–B8, B10) against its stand-in, signed in like the browser (token model). Checked: two devices
// over httpTransport with real AES-GCM – A creates, B joins with the recovery key, both change offline, after two runs the same
// data, a run without news loads no content (requests counted for the Nachweis), nothing plain or secret in the cloud; two
// creations at once: exactly one workspace – with the engine alone and with the sync store, where B shows no recovery key of its
// own and joins A's; an image of A reaches B, „Cloud-Daten löschen“ removes it (extra files too), foreign files stay; the change
// query (A10). syncStore with the token model: connect checks once and takes the account from the check, an hour later „Aktion
// nötig“ without any request and „Verbindung erneuern“ (one sign-in with the account as hint, no prompt=none), another tab's
// newer token is used (G2), renew keeps the base for the same account and resets it for another, a foreign change starts exactly
// one run; „Trennen“ revokes without waiting longer than its limit and names where the hidden app data can be deleted.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { assetIdOf } from '../../src/core/media/assets';
import { ASSET_SYNC_FILE_MAX_CHARS } from '../../src/core/domain/limits';
import { createCipher } from '../../src/core/sync/aesGcm';
import { assetFileKey, createAssetCipher, eagerVariant, type LocalAssetBytes, syncAssetFiles } from '../../src/core/sync/assetFiles';
import { encodeConnection, GDRIVE_HIDDEN_DATA_TEXT, type OAuthConnection, parseConnection } from '../../src/core/sync/connections';
import { retryingStore } from '../../src/core/sync/fileStore';
import { deleteWorkspaceFiles, httpTransport } from '../../src/core/sync/httpTransport';
import { stateToOps } from '../../src/core/sync/ops';
import { MANIFEST_FILE } from '../../src/core/sync/transport';
import { createWorkspace, encodeManifest, inspectTarget, parseManifest, unlockWorkspace } from '../../src/core/sync/workspace';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { Repository } from '../../src/core/store/repository';
import { isoWeekOf, todayLocal } from '../../src/core/domain/isoWeek';
import type { SignInOptions, SignInStart } from '../../src/platform/sync/oauthTypes';
import { type RemotePort, SECRET_CONNECTION } from '../../src/platform/sync/types';
import { setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import { pollRemoteChanges, resetSyncForTests, SYNC_FLAGS, useSyncStore } from '../../src/ui/state/syncStore';
import { type Cloud, cloud, cloudText, Device, downloads, manualTimer, memoryKeys, noFolder, seedData, signedIn, storeOf, T } from './oauthCloud';
import { webCryptoPort } from './webCryptoPort';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID(), getRandomBytes: (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n)) }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

const A = 'dev-a';
const B = 'dev-b';
const port = webCryptoPort();

/** A creates the workspace and syncs; B joins with the recovery key over its own sign-in and transport. */
async function pair(c: Cloud) {
  const tA = httpTransport(storeOf(c, await signedIn(c, 'gdrive')));
  const tB = httpTransport(storeOf(c, await signedIn(c, 'gdrive')));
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

describe('Google Drive: two devices, two creations at once, media, change query', () => {
  let c: Cloud;
  let now: number;
  beforeEach(() => {
    now = T;
    c = cloud({ now: () => now });
  });

  it('A creates, B joins, both change offline, after two runs the same data; a run without news loads no content', async () => {
    const { a, b, ws } = await pair(c);
    expect((await b.sync()).data).toEqual(seedData());
    c.setOffline(true);
    a.now = T + 10;
    a.editTitle('i1', 'Laufen (A)');
    await expect(a.sync()).rejects.toMatchObject({ kind: 'offline' });
    b.now = T + 11;
    b.editTitle('i2', 'Zahnarzt (B)');
    c.setOffline(false);
    for (const t of [T + 20, T + 30]) {
      a.now = t;
      b.now = t + 1;
      await a.sync();
      await b.sync();
    }
    expect(a.data).toEqual(b.data);
    expect(a.data.items.map((i) => i.title).sort()).toEqual(['Laufen (A)', 'Zahnarzt (B)']);
    // a run without news: the manifest's metadata and one full listing – no content, nothing written
    const from = c.gd.log.length;
    const r = await a.sync();
    expect(r.appended).toBe(0);
    expect(downloads(c, 'gdrive', from)).toBe(0);
    const run = c.gd.log.slice(from);
    expect(run.filter((l) => /upload|DELETE/.test(l))).toEqual([]);
    console.info(`r13-s3b Anfragen je Lauf ohne Änderung (Engine, Google Drive): ${run.length} – ${JSON.stringify(run)}`);
    expect(run.length).toBeLessThanOrEqual(4);
    const files = cloudText(c, 'gdrive');
    for (const plain of ['Laufen', 'Zahnarzt', 'Sport']) expect(files).not.toContain(plain);
    for (const secret of [...c.gl.issued, ws.recoveryCode]) expect(files).not.toContain(secret);
  });

  it('two devices create the workspace at once (engine): exactly one manifest, the other device reads it', async () => {
    const tA = httpTransport(storeOf(c, await signedIn(c, 'gdrive')));
    const tB = httpTransport(storeOf(c, await signedIn(c, 'gdrive')));
    const wsA = await createWorkspace(port, A, T);
    const wsB = await createWorkspace(port, B, T);
    const [okA, okB] = await Promise.all([tA.createFile(MANIFEST_FILE, encodeManifest(wsA.manifest)), tB.createFile(MANIFEST_FILE, encodeManifest(wsB.manifest))]);
    expect([okA, okB].filter(Boolean)).toHaveLength(1);
    expect(c.gd.named('manifest.json')).toHaveLength(1);
    const winner = okA ? wsA : wsB;
    for (const t of [tA, tB]) {
      const s = await inspectTarget(t);
      expect(s.kind === 'workspace' && s.manifest.workspaceId).toBe(winner.manifest.workspaceId);
    }
  });

  it('an image of A reaches B; „Cloud-Daten löschen“ removes it and extra files, foreign files stay', async () => {
    const { tA, tB, ws } = await pair(c);
    const bytes = Uint8Array.from({ length: 30_000 }, (_, i) => (i * 13 + 5) % 251);
    const preview = Uint8Array.from({ length: 2_000 }, (_, i) => (i * 7) % 251);
    const id = assetIdOf(bytes);
    const record = { id, mime: 'image/jpeg', preview: { mime: 'image/jpeg' } };
    const local = (entries: [string, Uint8Array][] = []): LocalAssetBytes & { map: Map<string, Uint8Array> } => {
      const map = new Map(entries);
      return { map, has: async (r) => map.has(assetFileKey(r)), get: async (r) => map.get(assetFileKey(r)), put: async (r, v) => void map.set(assetFileKey(r), v) };
    };
    const cipher = createAssetCipher(port, ws.manifest.workspaceId, ws.key);
    const up = await syncAssetFiles({ records: [record], transport: tA, cipher, uploaded: new Set(), local: local([[`full:${id}`, bytes], [`preview:${id}`, preview]]), maxChars: ASSET_SYNC_FILE_MAX_CHARS });
    expect(up.uploaded).toHaveLength(2);
    // the flat names of the media (B8)
    expect([...c.gd.files.values()].map((f) => f.name).filter((n) => n.startsWith('assets/'))).toEqual(expect.arrayContaining([expect.stringMatching(/^assets\/[0-9a-f]{2}\/[0-9a-f]{64}\.json$/)]));
    const onB = local();
    const down = await syncAssetFiles({ records: [record], transport: tB, cipher, uploaded: new Set(), local: onB, maxChars: ASSET_SYNC_FILE_MAX_CHARS });
    expect(down.downloaded).toEqual([eagerVariant(record)]);
    expect(onB.map.get(`preview:${id}`)).toEqual(preview);
    expect(await tB.readAsset(cipher.pathOf(id, 'full'))).toBeTruthy();
    expect(cloudText(c, 'gdrive')).not.toContain(id);
    // a foreign file and an extra copy of a log file
    c.gd.put('Notizen.txt', 'eigene Datei');
    c.gd.put(`log/${A}.jsonl`, 'kopie');
    await deleteWorkspaceFiles(storeOf(c, await signedIn(c, 'gdrive')));
    expect([...c.gd.files.values()].map((f) => f.name)).toEqual(['Notizen.txt']);
  });

  it('change query: own writes and media do not count, a foreign change does (until A read it); after A’s run nothing', async () => {
    const { a, b, tA, ws } = await pair(c);
    expect(await tA.pollChanges()).toEqual({ changed: false });
    const bytes = Uint8Array.from({ length: 500 }, (_, i) => i % 251);
    const id = assetIdOf(bytes);
    const cipher = createAssetCipher(port, ws.manifest.workspaceId, ws.key);
    const map = new Map([[`full:${id}`, bytes]]);
    await syncAssetFiles({ records: [{ id, mime: 'image/png' }], transport: tA, cipher, uploaded: new Set(), local: { has: async (r) => map.has(assetFileKey(r)), get: async (r) => map.get(assetFileKey(r)), put: async () => undefined }, maxChars: ASSET_SYNC_FILE_MAX_CHARS });
    expect(await tA.pollChanges()).toEqual({ changed: false });
    await b.sync();
    b.now = T + 5;
    b.editTitle('i1', 'von B');
    await b.sync();
    const from = c.gd.log.length;
    expect(await tA.pollChanges()).toEqual({ changed: true });
    expect(downloads(c, 'gdrive', from)).toBe(0);
    // r13-su2 (P-SU2-3, L-78): a sync file counts until a run read its version
    expect(await tA.pollChanges()).toEqual({ changed: true });
    a.now = T + 6;
    await a.sync();
    expect(a.data.items.find((i) => i.id === 'i1')?.title).toBe('von B');
    expect(await tA.pollChanges()).toEqual({ changed: false });
    c.gd.put('fremd.txt', 'x');
    expect(await tA.pollChanges()).toEqual({ changed: true });
  });

  it('retryingStore hands the change query through', async () => {
    const s = storeOf(c, await signedIn(c, 'gdrive'));
    const r = retryingStore(s, { sleep: async () => undefined, random: () => 0 });
    expect((await r.changes!()).entries).toEqual([]);
  });
});

// --- syncStore ----------------------------------------------------------------------------------------------------------------

const DEVICE = { name: 'Chrome · Linux', platform: 'web', appVersion: '0.1.0' };
const week = isoWeekOf(todayLocal(new Date()));
const state = () => useAppStore.getState();
const sync = () => useSyncStore.getState();
let dbn = 0;

describe('Google Drive: syncStore with the token model (connect, an hour later, renew, change query, Trennen)', () => {
  let c: Cloud;
  let keys: ReturnType<typeof memoryKeys>;
  let repo: Repository;
  let now: number;
  let verifies: number;
  let opens: number;
  let runs: number;
  let unsub: () => void;
  let signIns: { provider: string; purpose: string; options: SignInOptions }[];
  /** What the next sign-in gives (default: the page leaves for Google). */
  let nextSignIn: SignInStart | undefined;

  beforeEach(async () => {
    repo = createRepository(createDb(`sync-gdrive-${Date.now()}-${dbn++}`));
    setRepositoryForTests(repo);
    useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
    await useAppStore.getState().init();
    now = Date.now();
    c = cloud({ now: () => now });
    keys = memoryKeys();
    verifies = 0;
    opens = 0;
    signIns = [];
    nextSignIn = undefined;
    const remote: RemotePort = {
      load: async () => parseConnection(keys.secrets.get(SECRET_CONNECTION)),
      save: async (spec) => void keys.secrets.set(SECRET_CONNECTION, encodeConnection(spec, true)),
      clear: async () => void keys.secrets.delete(SECRET_CONNECTION),
      open: (spec) => {
        opens++;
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
    resetSyncForTests({
      crypto: port,
      keys,
      device: () => DEVICE,
      platform: noFolder,
      remote,
      returning: () => false,
      clock: () => now,
      foreground: () => true,
      revokeTimeoutMs: 50,
      route: () => '/board',
      signIn: async (provider, purpose, _returnTo, options) => {
        signIns.push({ provider, purpose, options });
        return nextSignIn ?? { kind: 'started' };
      },
    });
    runs = 0;
    unsub?.();
    unsub = useSyncStore.subscribe((s, before) => {
      if (s.running && !before.running) runs++;
    });
    await sync().load();
  });

  const kept = () => parseConnection(keys.secrets.get(SECRET_CONNECTION)) as OAuthConnection;

  it('connect checks once and takes the account from the check; an hour later „Aktion nötig“ without a request; „Verbindung erneuern“ with the account as hint; renew keeps the base', async () => {
    await state().createItem({ title: 'Geheim', columnId: state().columns[0].id, week });
    const spec = await signedIn(c, 'gdrive', { now });
    expect(spec.accountId).toBe('');
    expect(await sync().connect(spec)).toMatchObject({ kind: 'synced' });
    expect(verifies).toBe(1);
    sync().dismissPrompt();
    expect(kept()).toMatchObject({ provider: 'gdrive', accountId: c.gl.account.permissionId, account: c.gl.account.email, refreshToken: '' });
    expect(kept().accessToken).toBeTruthy();
    expect(sync().target).toEqual({ provider: 'gdrive', providerLabel: 'Google Drive', account: 'anna@gmail.com', location: 'Versteckter App-Bereich in deinem Google Drive' });
    expect(cloudText(c, 'gdrive')).not.toContain('Geheim');
    // an hour later: no request at all, „Aktion nötig“, the toast offers „Verbindung erneuern“
    now += 3600_000;
    const drive = c.gd.log.length;
    const login = c.gl.log.length;
    useAppStore.setState({ toast: undefined });
    expect(await sync().syncNow()).toMatchObject({ kind: 'failed' });
    expect(sync().problem).toBe('auth');
    expect(c.gd.log.length).toBe(drive);
    expect(c.gl.log.length).toBe(login);
    expect(useAppStore.getState().toast).toMatchObject({ action: { label: 'Verbindung erneuern' } });
    // R13-S3B-B2: the expected end in the browser is the calm hourly request, not the error text
    expect(sync().error).toBe('Google Drive bittet um die stündliche Bestätigung – ein Tipp auf „Verbindung erneuern“.');
    // R13-S3A-B6: the toast's button when no connection comes of it (app: cancelled in the sign-in sheet) – a toast says so
    nextSignIn = { kind: 'cancelled', message: '' };
    useAppStore.getState().toast?.action?.run();
    await vi.waitFor(() => expect(useAppStore.getState().toast?.text).toBe('Anmeldung abgebrochen.'));
    nextSignIn = undefined;
    signIns = [];
    // the tap: one sign-in with the account as hint, back to the route it started from (no prompt=none at Google)
    expect(await sync().renewSignIn()).toMatchObject({ kind: 'skipped', reason: 'signing-in' });
    expect(signIns).toEqual([{ provider: 'gdrive', purpose: 'renew', options: expect.objectContaining({ loginHint: 'anna@gmail.com' }) }]);
    expect(signIns[0].options.prompt).toBeUndefined();
    // the return: renew with the same account – base and binding stay, then a run
    const baseWrites: string[] = [];
    const write = repo.writeFlag.bind(repo);
    repo.writeFlag = async (k, v) => {
      if (k === SYNC_FLAGS.base) baseWrites.push(v);
      return write(k, v);
    };
    const fresh = await signedIn(c, 'gdrive', { now });
    expect(await sync().renew(fresh)).toMatchObject({ kind: 'synced' });
    expect(baseWrites).not.toContain('');
    expect(kept().accessToken).toBe(fresh.accessToken);
    expect(sync().problem).toBeUndefined();
    // another account: like connect – the base starts again
    c.gl.account = { sub: '999', permissionId: '0999', email: 'ben@gmail.com' };
    await sync().renew(await signedIn(c, 'gdrive', { now }));
    expect(baseWrites).toContain('');
    expect(kept().accountId).toBe('0999');
  });

  it('a newer token of another tab is used on a 401 (G2): no „Aktion nötig“', async () => {
    expect(await sync().connect(await signedIn(c, 'gdrive', { now }))).toMatchObject({ kind: 'synced' });
    sync().dismissPrompt();
    // the provider ended this tab's token; another tab renewed meanwhile and kept its token
    c.gl.expireAccessTokens();
    const other = await signedIn(c, 'gdrive', { now });
    keys.secrets.set(SECRET_CONNECTION, encodeConnection({ ...kept(), accessToken: other.accessToken, accessExpiresAt: other.accessExpiresAt }, true));
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    expect(sync().problem).toBeUndefined();
    expect(opens).toBe(2); // opened for the check, again for the kept connection (account from the check)
  });

  it('two devices at once: B creates while A was first – one workspace, B shows no recovery key of its own and joins A', async () => {
    await state().createItem({ title: 'Von B', columnId: state().columns[0].id, week });
    const wsA = await createWorkspace(port, A, now - 1);
    // A's manifest lands right between B's lookup and B's creation
    c.gd.beforeCreate = (name) => {
      if (name !== 'manifest.json') return;
      c.gd.beforeCreate = undefined;
      c.gd.put('manifest.json', encodeManifest(wsA.manifest), { created: now - 1 });
    };
    const r = await sync().connect(await signedIn(c, 'gdrive', { now }));
    expect(r).toMatchObject({ kind: 'workspace', prompt: 'join' });
    expect(sync().prompt?.kind).toBe('join');
    expect(c.gd.named('manifest.json')).toHaveLength(1);
    const m = parseManifest(c.gd.named('manifest.json')[0].text);
    expect(m.ok && m.manifest.workspaceId).toBe(wsA.manifest.workspaceId);
    expect(c.gd.deletedIds).toHaveLength(1);
    // no recovery key of B's own was kept or shown
    expect([...keys.secrets.keys()].filter((k) => k.startsWith('recovery'))).toEqual([]);
    // r13-su1 (V-4): A's manifest is there, A's first run not yet – B waits instead of uploading into A's workspace
    expect(await sync().submitRecoveryKey(wsA.recoveryCode)).toMatchObject({ kind: 'skipped', reason: 'waiting' });
    expect(sync().prompt).toBeUndefined();
    expect(await repo.readFlag(SYNC_FLAGS.workspaceId)).toBe(wsA.manifest.workspaceId);
    // A's first run arrives: B goes on and joins A's workspace
    const a = new Device(A, httpTransport(storeOf(c, await signedIn(c, 'gdrive', { now }))), now, createCipher(port, wsA.manifest.workspaceId, wsA.key));
    await a.sync();
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    expect(sync().waiting).toBeUndefined();
  });

  it('change query: after a run without foreign changes no run; a foreign change starts exactly one run', async () => {
    await state().createItem({ title: 'Eins', columnId: state().columns[0].id, week });
    expect(await sync().connect(await signedIn(c, 'gdrive', { now }))).toMatchObject({ kind: 'synced' });
    const code = (sync().prompt as { code: string }).code;
    sync().dismissPrompt();
    const timer = manualTimer();
    now += 61_000;
    runs = 0;
    expect(await pollRemoteChanges(timer)).toBe('unchanged');
    expect(runs).toBe(0);
    const tB = httpTransport(storeOf(c, await signedIn(c, 'gdrive', { now })));
    const m = parseManifest((await tB.readFile('manifest.json'))!);
    if (!m.ok) throw new Error(m.message);
    const unlocked = await unlockWorkspace(port, m.manifest, code);
    if (!unlocked.ok) throw new Error(unlocked.message);
    const b = new Device(B, tB, now, createCipher(port, m.manifest.workspaceId, unlocked.key));
      await b.sync();
    b.editTitle(b.data.items[0].id, 'Eins von B');
    await b.sync();
    expect(await pollRemoteChanges(timer)).toBe('run');
    await sync().syncNow();
    expect(runs).toBe(1);
    expect(Object.values(state().items).map((i) => i.title)).toContain('Eins von B');
    now += 61_000;
    runs = 0;
    expect(await pollRemoteChanges(timer)).toBe('unchanged');
    expect(runs).toBe(0);
  });

  it('„Trennen“: the revocation goes out with the token in the body and never holds it up; the toast names where the hidden data can go', async () => {
    expect(await sync().connect(await signedIn(c, 'gdrive', { now }))).toMatchObject({ kind: 'synced' });
    sync().dismissPrompt();
    const token = kept().accessToken!;
    await sync().disconnect();
    expect(c.gl.revoked.has(token)).toBe(true);
    expect(c.gl.revocations).toEqual([`token=${encodeURIComponent(token)}`]);
    expect(useAppStore.getState().toast?.text).toContain(GDRIVE_HIDDEN_DATA_TEXT);
    expect(keys.secrets.has(SECRET_CONNECTION)).toBe(false);
    // a revocation that hangs does not hold „Trennen“ up
    expect(await sync().connect(await signedIn(c, 'gdrive', { now }))).toMatchObject({ kind: 'synced' });
    const hang = c.http.fetch;
    c.http.fetch = (url, init) => (url.includes('/revoke') ? new Promise(() => undefined) : hang(url, init));
    const t0 = Date.now();
    expect(await sync().disconnect({ deleteCloud: true })).toMatchObject({ kind: 'skipped' });
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(sync().connected).toBe(false);
    expect(c.gd.named('manifest.json')).toEqual([]);
    expect(useAppStore.getState().toast?.text).not.toContain('Apps verwalten');
    c.http.fetch = hang;
  });
});
