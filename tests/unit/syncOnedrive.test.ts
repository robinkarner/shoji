// OneDrive as a sync location (r13-s3a anlauf: A8, A1 token source, S3-E11): the adapter against the Graph stand-in
// (tests/fakes/onedriveFake.ts, signed in over tests/fakes/oauthFake.ts – the same ones the browser spec routes to). Checked:
// the check before connecting (app folder name, account from the sign-in), listing with pages, reading over the metadata
// („unchanged“ without a download) and the pre-authorised download address, the three write conditions (simple PUT; upload
// session with If-Match → 412 and conflictBehavior fail → 409, also only at the last piece; the upload address without
// Authorization), deleting, the error kinds of G3, the silent refresh (an ended access token → exactly one refresh, also for
// four parallel reads), invalid_grant → „Verbindung erneuern“. syncStore: connecting goes through connect (account and place
// from the check, the newest tokens kept, only in the key store), a second device joins and both converge, a run without news
// loads no content.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConnectionSpec, OAuthConnection } from '../../src/core/sync/connections';
import { completeConnection, describeConnection, encodeConnection, parseConnection, sameConnectionPlace, tokenSetOf } from '../../src/core/sync/connections';
import { createCipher } from '../../src/core/sync/aesGcm';
import { runSync } from '../../src/core/sync/engine';
import { type HttpFetch, type HttpPort, retryingStore } from '../../src/core/sync/fileStore';
import { httpTransport } from '../../src/core/sync/httpTransport';
import { authorizeUrl, createTokenSource, exchangeCode, microsoftAccount, parseOAuthReturn, pkceChallenge, pkceVerifier, refreshAccess, returnParams, type TokenSource } from '../../src/core/sync/oauth';
import { ONEDRIVE_OAUTH } from '../../src/core/sync/oauthProviders';
import { onedriveItemUrl, onedriveStore } from '../../src/core/sync/onedrive';
import { parseManifest, unlockWorkspace } from '../../src/core/sync/workspace';
import { createRepository } from '../../src/core/store/createRepository';
import { createDb } from '../../src/core/store/db';
import type { Repository } from '../../src/core/store/repository';
import type { WorkspaceKey } from '../../src/core/sync/aesGcm';
import { type RemotePort, SECRET_CONNECTION, type SyncKeyStore } from '../../src/platform/sync/types';
import { setRepositoryForTests, useAppStore } from '../../src/ui/state/appStore';
import { holdRunsForOAuthReturn, resetSyncForTests, SYNC_FLAGS, type SyncPlatform, useSyncStore } from '../../src/ui/state/syncStore';
import { isoWeekOf, todayLocal } from '../../src/core/domain/isoWeek';
import type { FakeResponse } from '../fakes/githubFake';
import { FakeMicrosoftLogin, TEST_MS_CLIENT_ID } from '../fakes/oauthFake';
import { FakeOneDrive } from '../fakes/onedriveFake';
import { webCryptoPort } from './webCryptoPort';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID(), getRandomBytes: (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n)) }));
vi.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0 }));
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '0.1.0' } } }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

const REDIRECT = 'http://localhost:8087/oauth';
const port = webCryptoPort();

function httpFor(handle: (r: { method: string; url: string; headers: Record<string, string>; body?: string }) => FakeResponse, opts: { offline?: () => boolean } = {}): HttpPort {
  const fetch: HttpFetch = async (url, init) => {
    if (opts.offline?.()) throw new TypeError('Failed to fetch');
    const r = handle({ method: init.method, url, headers: init.headers, body: init.body });
    return { status: r.status, headers: { get: (h: string) => r.headers[h.toLowerCase()] ?? null }, text: async () => r.body };
  };
  return { fetch, now: () => Date.now(), browser: true, isOnline: () => true };
}

/** Both stand-ins behind one fetch (by host). */
function cloud() {
  const ms = new FakeMicrosoftLogin();
  const od = new FakeOneDrive(ms);
  let offline = false;
  const http = httpFor((r) => (new URL(r.url).host === 'login.microsoftonline.com' ? ms.handle(r) : od.handle(r)), { offline: () => offline });
  return { ms, od, http, setOffline: (v: boolean) => void (offline = v) };
}

/** The browser's sign-in, short: sign-in address → 302 → code → exchange → the connection as the route builds it. */
async function signedIn(c: ReturnType<typeof cloud>): Promise<OAuthConnection> {
  const verifier = pkceVerifier((n) => globalThis.crypto.getRandomValues(new Uint8Array(n)));
  const res = c.ms.handle({ method: 'GET', url: authorizeUrl(ONEDRIVE_OAUTH, 'web', { clientId: TEST_MS_CLIENT_ID, redirectUri: REDIRECT, state: 's', challenge: pkceChallenge(verifier) }), headers: {} });
  const r = parseOAuthReturn(returnParams(res.headers.location), 's');
  if (r.kind !== 'code') throw new Error('no code');
  const t = await exchangeCode(c.http, ONEDRIVE_OAUTH, { clientId: TEST_MS_CLIENT_ID, code: r.code, verifier, redirectUri: REDIRECT });
  const a = microsoftAccount(t)!;
  return { provider: 'onedrive', ...a, folder: '', refreshToken: t.refreshToken!, accessToken: t.accessToken, accessExpiresAt: t.expiresAt, signedInAt: Date.now() };
}

/** A token source like the platform's, with the key store in a map. */
function tokensOf(c: ReturnType<typeof cloud>, secrets: Map<string, string>) {
  return (spec: OAuthConnection): TokenSource => {
    const same = (s: ConnectionSpec | undefined): s is OAuthConnection => s?.provider === 'onedrive' && s.accountId === spec.accountId;
    const stored = () => parseConnection(secrets.get(SECRET_CONNECTION));
    return createTokenSource(tokenSetOf(spec), {
      label: 'OneDrive',
      now: () => Date.now(),
      load: async () => {
        const s = stored();
        return same(s) ? tokenSetOf(s) : undefined;
      },
      save: async (next) => {
        const s = stored();
        if (same(s)) secrets.set(SECRET_CONNECTION, encodeConnection({ ...s, ...next }, true));
      },
      refresh: (refreshToken) => refreshAccess(c.http, ONEDRIVE_OAUTH, { clientId: TEST_MS_CLIENT_ID, refreshToken }),
    });
  };
}

describe('OneDrive store (Graph stand-in)', () => {
  let c: ReturnType<typeof cloud>;
  let spec: OAuthConnection;
  const open = () => onedriveStore({ tokens: tokensOf(c, new Map())(spec), accountId: spec.accountId, account: spec.account }, c.http);

  beforeEach(async () => {
    c = cloud();
    spec = await signedIn(c);
  });

  it('check: app folder name, account from the sign-in; addresses under approot', async () => {
    expect(c.od.approotCreated).toBe(false);
    // the stand-in's app folder carries the name of the 1.0 registration (r13-sn1)
    expect(await open().verify()).toEqual({ accountId: spec.accountId, account: 'anna@outlook.com', location: 'Shoji' });
    expect(c.od.approotCreated).toBe(true);
    expect(onedriveItemUrl('')).toBe('https://graph.microsoft.com/v1.0/me/drive/special/approot');
    expect(onedriveItemUrl('', 'children')).toBe('https://graph.microsoft.com/v1.0/me/drive/special/approot/children');
    expect(onedriveItemUrl('log/a b.jsonl', 'content')).toBe('https://graph.microsoft.com/v1.0/me/drive/special/approot:/log/a%20b.jsonl:/content');
  });

  it('listing: files with eTag, folders with „/“, pages over nextLink, a missing folder is empty', async () => {
    for (const n of ['c', 'a', 'b']) c.od.put(`log/${n}.jsonl`, n);
    c.od.put('assets/ab/x.json', 'x');
    c.od.put('manifest.json', 'm');
    c.od.pageSize = 2;
    const s = open();
    expect((await s.list('log')).map((e) => e.name)).toEqual(['a.jsonl', 'b.jsonl', 'c.jsonl']);
    expect(c.od.count(/children/)).toBe(2);
    expect(await s.list('')).toEqual([
      { name: 'assets/', version: '', size: 0 },
      { name: 'log/', version: '', size: 0 },
      { name: 'manifest.json', version: c.od.files.get('manifest.json')!.eTag, size: 1 },
    ]);
    expect(await s.list('snapshot')).toEqual([]);
  });

  it('reading: metadata first, the same eTag is „unchanged“ without a download; the download goes without Authorization', async () => {
    const tag = c.od.put('manifest.json', '{"a":1}');
    const s = open();
    expect(await s.read('manifest.json')).toEqual({ kind: 'file', text: '{"a":1}', version: tag });
    expect(c.od.count(/^GET download$/)).toBe(1);
    expect(await s.read('manifest.json', tag)).toEqual({ kind: 'unchanged' });
    expect(c.od.count(/^GET download$/)).toBe(1);
    expect(await s.read('fehlt.json')).toEqual({ kind: 'missing' });
  });

  it('writing: simple PUT for overwrite; upload session with If-Match (412 → conflict) and fail (409 → conflict, also at the end)', async () => {
    const s = open();
    const v1 = await s.write('log/dev.jsonl', 'eins', { ifNew: true });
    expect(c.od.files.get('log/dev.jsonl')!.text).toBe('eins');
    expect(c.od.count(/createUploadSession/)).toBe(1);
    expect(c.od.count(/^PUT upload$/)).toBe(1);
    await expect(s.write('log/dev.jsonl', 'zwei', { ifNew: true })).rejects.toMatchObject({ kind: 'conflict' });
    const v2 = await s.write('log/dev.jsonl', 'zwei', { ifVersion: v1.version });
    expect(v2.version).not.toBe(v1.version);
    await expect(s.write('log/dev.jsonl', 'drei', { ifVersion: v1.version })).rejects.toMatchObject({ kind: 'conflict' });
    await expect(s.write('log/weg.jsonl', 'x', { ifVersion: v1.version })).rejects.toMatchObject({ kind: 'conflict' });
    c.od.failLate = true;
    await expect(s.write('log/dev.jsonl', 'vier', { ifNew: true })).rejects.toMatchObject({ kind: 'conflict' });
    c.od.failLate = false;
    expect(c.od.files.get('log/dev.jsonl')!.eTag).toBe(v2.version);
    const o = await s.write('snapshot/dev.json', 'ü', { overwrite: true });
    expect(c.od.files.get('snapshot/dev.json')).toMatchObject({ text: 'ü', eTag: o.version });
    expect(c.od.count(/^PUT approot:\/snapshot\/dev\.json:\/content$/)).toBe(1);
    // an empty file (the own log after compaction): the eTag checked first, then a simple PUT
    const e1 = await s.write('log/leer.jsonl', '', { ifNew: true });
    expect(c.od.files.get('log/leer.jsonl')).toMatchObject({ text: '', eTag: e1.version });
    await expect(s.write('log/leer.jsonl', '', { ifNew: true })).rejects.toMatchObject({ kind: 'conflict' });
    await expect(s.write('log/leer.jsonl', '', { ifVersion: v1.version })).rejects.toMatchObject({ kind: 'conflict' });
    const e2 = await s.write('log/dev.jsonl', '', { ifVersion: v2.version });
    expect(c.od.files.get('log/dev.jsonl')).toMatchObject({ text: '', eTag: e2.version });
    await expect(s.write('log/weg.jsonl', '', { ifVersion: v2.version })).rejects.toMatchObject({ kind: 'conflict' });
  });

  it('deleting: gone, and missing is no error', async () => {
    c.od.put('devices/x.json', 'x');
    const s = open();
    await s.remove('devices/x.json');
    await s.remove('devices/x.json');
    expect(c.od.files.has('devices/x.json')).toBe(false);
  });

  it('error kinds (G3): quota, rate limit with Retry-After, locked, frozen account, server, offline – never cors', async () => {
    const s = open();
    const fail = (r: FakeResponse) => c.od.failures.push(r);
    fail({ status: 507, headers: {}, body: '{"error":{"code":"insufficientStorage"}}' });
    await expect(s.list('')).rejects.toMatchObject({ kind: 'quota' });
    fail({ status: 403, headers: {}, body: '{"error":{"code":"quotaLimitReached"}}' });
    await expect(s.list('')).rejects.toMatchObject({ kind: 'quota' });
    fail({ status: 429, headers: { 'retry-after': '3' }, body: '' });
    await expect(s.list('')).rejects.toMatchObject({ kind: 'rate-limit', retryAfterMs: 3000 });
    fail({ status: 503, headers: {}, body: '' });
    await expect(s.list('')).rejects.toMatchObject({ kind: 'rate-limit' });
    fail({ status: 423, headers: {}, body: '{"error":{"code":"resourceLocked"}}' });
    await expect(s.list('')).rejects.toMatchObject({ kind: 'forbidden', message: expect.stringContaining('Konto oder Datei gesperrt') });
    fail({ status: 403, headers: {}, body: '{"error":{"code":"accountFrozen"}}' });
    await expect(s.list('')).rejects.toMatchObject({ kind: 'forbidden', message: expect.stringContaining('Konto oder Datei gesperrt') });
    fail({ status: 403, headers: {}, body: '{"error":{"code":"accessDenied"}}' });
    await expect(s.list('')).rejects.toMatchObject({ kind: 'forbidden', message: expect.not.stringContaining('gesperrt') });
    fail({ status: 500, headers: {}, body: '' });
    await expect(s.list('')).rejects.toMatchObject({ kind: 'server' });
    fail({ status: 418, headers: {}, body: '' });
    await expect(s.list('')).rejects.toMatchObject({ kind: 'invalid' });
    c.setOffline(true);
    await expect(s.list('')).rejects.toMatchObject({ kind: 'offline' });
    // retryingStore waits out the rate limit
    c.setOffline(false);
    fail({ status: 429, headers: { 'retry-after': '1' }, body: '' });
    const slept: number[] = [];
    const r = retryingStore(s, { sleep: async (ms) => void slept.push(ms), random: () => 0 });
    expect(await r.list('')).toEqual([]);
    expect(slept).toEqual([1000]);
  });

  it('silent refresh: an ended access token → one refresh and the request again; four parallel reads → one refresh', async () => {
    for (const n of ['a', 'b', 'c', 'd']) c.od.put(`log/${n}.jsonl`, n);
    const s = open();
    await s.list('log');
    c.ms.expireAccessTokens();
    const from = c.ms.log.length;
    expect((await s.list('log')).length).toBe(4);
    expect(c.ms.refreshCount(from)).toBe(1);
    c.ms.expireAccessTokens();
    const texts = await Promise.all(['a', 'b', 'c', 'd'].map((n) => s.read(`log/${n}.jsonl`)));
    expect(texts.map((t) => (t.kind === 'file' ? t.text : t.kind))).toEqual(['a', 'b', 'c', 'd']);
    expect(c.ms.refreshCount(from)).toBe(2);
  });

  it('refresh refused (invalid_grant, e.g. after 24 h in the browser) → auth with „Verbindung erneuern“ (S3-E12)', async () => {
    const s = open();
    c.ms.expireAccessTokens();
    c.ms.refuseRefresh = true;
    await expect(s.list('')).rejects.toMatchObject({ kind: 'auth', message: 'Die Anmeldung bei OneDrive ist abgelaufen oder ungültig. Bitte die Verbindung erneuern.' });
  });
});

describe('OneDrive connections (G1)', () => {
  const base: OAuthConnection = { provider: 'onedrive', accountId: 't.o', account: 'anna@outlook.com', folder: '', refreshToken: 'r', accessToken: 'a', accessExpiresAt: 5, signedInAt: 1 };

  it('display, same place = same account, the check taken in with the newest tokens, the key store value per platform', () => {
    expect(describeConnection({ ...base, folder: 'daten' })).toEqual({ provider: 'onedrive', providerLabel: 'OneDrive', account: 'anna@outlook.com', location: 'Apps/daten in deinem OneDrive' });
    expect(sameConnectionPlace(base, { ...base, refreshToken: 'neu' })).toBe(true);
    expect(sameConnectionPlace(base, { ...base, accountId: 'x.y' })).toBe(false);
    expect(sameConnectionPlace({ ...base, accountId: '' }, { ...base, accountId: '' })).toBe(false);
    expect(completeConnection(base, { accountId: 't.o', account: 'anna@outlook.com', location: 'daten' }, { refreshToken: 'r2', accessToken: 'a2', accessExpiresAt: 9 })).toEqual({
      ...base,
      folder: 'daten',
      refreshToken: 'r2',
      accessToken: 'a2',
      accessExpiresAt: 9,
    });
    expect(completeConnection(base, 'kein Ort')).toEqual(base);
    // natively the access token stays in memory; in the browser it is kept with its end (S3-E7)
    expect(parseConnection(encodeConnection(base))).toEqual({ provider: 'onedrive', accountId: 't.o', account: 'anna@outlook.com', folder: '', refreshToken: 'r', signedInAt: 1 });
    expect(parseConnection(encodeConnection(base, true))).toEqual(base);
    for (const bad of [{ ...base, accountId: '' }, { ...base, refreshToken: '' }, { ...base, provider: 'icloud' }]) expect(parseConnection(JSON.stringify(bad))).toBeUndefined();
    expect(parseConnection(JSON.stringify({ ...base, accessToken: 'a', accessExpiresAt: 'bald' }))).toEqual({ provider: 'onedrive', accountId: 't.o', account: 'anna@outlook.com', folder: '', refreshToken: 'r', signedInAt: 1 });
  });
});

// --- syncStore: connect only through connect, two devices ------------------------------------------------------------------

const DEVICE = { name: 'Chrome · Linux', platform: 'web', appVersion: '0.1.0' };
const week = isoWeekOf(todayLocal(new Date()));
const state = () => useAppStore.getState();
const sync = () => useSyncStore.getState();
let n = 0;

function memoryKeys(): SyncKeyStore & { map: Map<string, WorkspaceKey>; secrets: Map<string, string> } {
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

const noFolder: SyncPlatform = { isAvailable: () => false, unavailableReason: () => 'kein Ordner', pick: async () => undefined, restore: async () => undefined, forget: async () => undefined };

async function freshStore(): Promise<Repository> {
  const r = createRepository(createDb(`sync-onedrive-${Date.now()}-${n++}`));
  setRepositoryForTests(r);
  useAppStore.setState({ ready: false, items: {}, columns: [], timeRanges: [], selectedItemId: undefined, toast: undefined });
  await useAppStore.getState().init();
  return r;
}

describe('syncStore over OneDrive (S3-E11)', () => {
  let c: ReturnType<typeof cloud>;
  let keys: ReturnType<typeof memoryKeys>;
  let repo: Repository;
  let verifies = 0;
  let remote: RemotePort;

  beforeEach(async () => {
    repo = await freshStore();
    c = cloud();
    keys = memoryKeys();
    verifies = 0;
    remote = {
      load: async () => parseConnection(keys.secrets.get(SECRET_CONNECTION)),
      save: async (spec) => void keys.secrets.set(SECRET_CONNECTION, encodeConnection(spec, true)),
      clear: async () => void keys.secrets.delete(SECRET_CONNECTION),
      open: (spec) => {
        if (spec.provider !== 'onedrive') throw new Error('nur OneDrive im Test');
        const s = onedriveStore({ tokens: tokensOf(c, keys.secrets)(spec), accountId: spec.accountId, account: spec.account }, c.http);
        return {
          ...retryingStore(s, { sleep: async () => undefined, random: () => 0 }),
          verify: () => {
            verifies++;
            return s.verify();
          },
          tokens: s.tokens,
        };
      },
      persist: async () => undefined,
    };
    resetSyncForTests({ crypto: port, keys, device: () => DEVICE, platform: noFolder, remote, returning: () => false });
    await sync().load();
  });

  it('connect checks once, keeps account, place and the newest tokens only in the key store; a second device converges', async () => {
    await state().createItem({ title: 'Geheim', columnId: state().columns[0].id, week });
    const spec = await signedIn(c);
    // the access token ends before the check: the check refreshes, connect keeps the rotated refresh token
    c.ms.expireAccessTokens();
    let connectedAt = -1;
    const outcome = await sync().connect(spec, { onConnected: () => (connectedAt = c.od.log.length) });
    expect(outcome).toMatchObject({ kind: 'synced' });
    expect(verifies).toBe(1);
    expect(connectedAt).toBeGreaterThan(0);
    const kept = parseConnection(keys.secrets.get(SECRET_CONNECTION)) as OAuthConnection;
    expect(kept).toMatchObject({ provider: 'onedrive', accountId: spec.accountId, account: 'anna@outlook.com', folder: 'Shoji' });
    expect(kept.refreshToken).not.toBe(spec.refreshToken);
    expect(sync()).toMatchObject({ connected: true, target: { provider: 'onedrive', account: 'anna@outlook.com', location: 'Apps/Shoji in deinem OneDrive' } });
    const code = sync().prompt?.kind === 'recovery-key' ? (sync().prompt as { code: string }).code : '';
    expect(code).toMatch(/^([0-9A-Z]{4}-){8}[0-9A-Z]{4}$/);
    sync().dismissPrompt();

    // nothing secret outside the key store and nothing plain in the cloud
    const flags = JSON.stringify(await Promise.all(Object.values(SYNC_FLAGS).map((k) => repo.readFlag(k))));
    const exported = await state().exportJson();
    const files = JSON.stringify([...c.od.files]);
    for (const secret of [...c.ms.issued, code]) {
      expect(flags).not.toContain(secret);
      expect(exported).not.toContain(secret);
      expect(files).not.toContain(secret);
    }
    expect(files).not.toContain('Geheim');
    for (const url of [...c.od.urls, ...c.ms.urls]) for (const secret of c.ms.issued) expect(url).not.toContain(secret);

    // a second device joins with the recovery key and reads the item
    const s2 = await signedIn(c);
    const t = httpTransport(onedriveStore({ tokens: tokensOf(c, new Map())(s2), accountId: s2.accountId, account: s2.account }, c.http));
    const m = parseManifest((await t.readFile('manifest.json'))!);
    if (!m.ok) throw new Error(m.message);
    const unlocked = await unlockWorkspace(port, m.manifest, code);
    if (!unlocked.ok) throw new Error(unlocked.message);
    const r2 = await runSync(t, { outbox: [] }, 'dev-b', () => Date.now(), { cipher: createCipher(port, m.manifest.workspaceId, unlocked.key) });
    expect(r2.data.items.map((i) => i.title)).toContain('Geheim');

    // a run without news loads no content (listings and the manifest's metadata only)
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced' });
    const from = c.od.log.length;
    expect(await sync().syncNow()).toMatchObject({ kind: 'synced', appended: 0, changes: 0 });
    const run = c.od.log.slice(from);
    expect(run.filter((l) => l === 'GET download')).toEqual([]);
    expect(run.filter((l) => !l.startsWith('GET'))).toEqual([]);
  });

  it('a failed check changes nothing; while a return is processed no run starts', async () => {
    const spec = await signedIn(c);
    c.ms.expireAccessTokens();
    c.ms.refuseRefresh = true;
    expect(await sync().connect(spec)).toEqual({ kind: 'failed', message: 'Die Anmeldung bei OneDrive ist abgelaufen oder ungültig. Bitte die Verbindung erneuern.' });
    expect(keys.secrets.size).toBe(0);
    expect(sync().connected).toBe(false);
    const release = holdRunsForOAuthReturn();
    expect(await sync().syncNow()).toEqual({ kind: 'skipped', reason: 'oauth-return' });
    release();
    release(); // twice is once
    expect(await sync().syncNow()).toMatchObject({ kind: 'skipped', reason: 'no-folder' });
    // the app started on /oauth: a return waits (web) – not even the start run
    resetSyncForTests({ crypto: port, keys, device: () => DEVICE, platform: noFolder, remote, returning: () => true });
    expect(await sync().syncNow({ auto: true })).toEqual({ kind: 'skipped', reason: 'oauth-return' });
  });
});
