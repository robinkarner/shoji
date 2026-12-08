// Test harness of the OAuth clouds (r13-s3a, r13-s3b): the stand-ins of OneDrive, Dropbox and Google Drive with their sign-ins
// behind one fetch (by host, as tests/web/oauthDoubles.ts routes them in the browser), a sign-in as the browser's route does it
// (address → 302 → code → exchange → connection; Google in the browser: the token in the fragment), the platform's token source
// with the key store in a map, the store of a connection, and what the end-to-end tests share (an engine device, a key store in
// memory, a timer moved by hand). Shared by syncOnedrive, syncDropbox, syncCloudPair, syncGdrive and syncGdrivePair.

import { type ConnectionSpec, connectionFromSignIn, encodeConnection, type OAuthConnection, parseConnection, tokenSetOf } from '../../src/core/sync/connections';
import { type DropboxStore, dropboxStore } from '../../src/core/sync/dropbox';
import type { CipherPort } from '../../src/core/sync/cipher';
import { runSync, type SyncResult } from '../../src/core/sync/engine';
import type { HttpFetch, HttpPort } from '../../src/core/sync/fileStore';
import { type GdriveStore, gdriveStore } from '../../src/core/sync/gdrive';
import { compareHlc, packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import type { HttpSyncTransport } from '../../src/core/sync/httpTransport';
import { authorizeUrl, createTokenSource, exchangeCode, type OAuthPlatform, type OAuthTokens, parseOAuthReturn, pkceChallenge, pkceVerifier, refreshAccess, returnParams, type TokenSource } from '../../src/core/sync/oauth';
import { DROPBOX_OAUTH, GDRIVE_OAUTH, ONEDRIVE_OAUTH } from '../../src/core/sync/oauthProviders';
import { type OneDriveStore, onedriveStore } from '../../src/core/sync/onedrive';
import { patchesToOps } from '../../src/core/sync/ops';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import type { SyncOp } from '../../src/core/sync/types';
import type { WorkspaceKey } from '../../src/core/sync/aesGcm';
import { SECRET_CONNECTION, type SyncKeyStore } from '../../src/platform/sync/types';
import type { ChangeTimer, SyncPlatform } from '../../src/ui/state/syncStore';
import { FakeDropbox } from '../fakes/dropboxFake';
import { FakeGoogleDrive, FakeGoogleLogin, TEST_GOOGLE_IOS_CLIENT_ID, TEST_GOOGLE_WEB_CLIENT_ID } from '../fakes/gdriveFake';
import type { FakeRequest, FakeResponse } from '../fakes/githubFake';
import { FakeDropboxLogin, FakeMicrosoftLogin, TEST_DROPBOX_CLIENT_ID, TEST_MS_CLIENT_ID } from '../fakes/oauthFake';
import { FakeOneDrive } from '../fakes/onedriveFake';
import type { Item } from '../../src/core/domain/types';
import { answerDouble } from '../web/oauthDoubles';

export type CloudProvider = 'onedrive' | 'dropbox' | 'gdrive';

export const REDIRECT = 'http://localhost:8087/oauth';
export const CLIENT_ID: Record<CloudProvider, string> = { onedrive: TEST_MS_CLIENT_ID, dropbox: TEST_DROPBOX_CLIENT_ID, gdrive: TEST_GOOGLE_WEB_CLIENT_ID };
export const OAUTH_CFG = { onedrive: ONEDRIVE_OAUTH, dropbox: DROPBOX_OAUTH, gdrive: GDRIVE_OAUTH } as const;
/** Google in the app: the iOS client and its own return (S3-E5). */
export const GOOGLE_IOS_REDIRECT = GDRIVE_OAUTH.nativeRedirectUri!('ios', TEST_GOOGLE_IOS_CLIENT_ID, undefined)!;

export function httpFor(handle: (r: FakeRequest) => FakeResponse, opts: { offline?: () => boolean; now?: () => number; browser?: boolean } = {}): HttpPort {
  const fetch: HttpFetch = async (url, init) => {
    if (opts.offline?.()) throw new TypeError('Failed to fetch');
    const r = handle({ method: init.method, url, headers: init.headers, body: init.body });
    return { status: r.status, headers: { get: (h: string) => r.headers[h.toLowerCase()] ?? null }, text: async () => r.body };
  };
  return { fetch, now: opts.now ?? (() => Date.now()), browser: opts.browser ?? true, isOnline: () => true };
}

/** All stand-ins behind one fetch; `now` is the clock of the stand-ins and of the token source. */
export function cloud(opts: { now?: () => number; browser?: boolean } = {}) {
  const ms = new FakeMicrosoftLogin();
  const od = new FakeOneDrive(ms);
  const dl = new FakeDropboxLogin();
  const db = new FakeDropbox(dl);
  const gl = new FakeGoogleLogin();
  const gd = new FakeGoogleDrive(gl);
  if (opts.now) {
    ms.now = opts.now;
    dl.now = opts.now;
    gl.now = opts.now;
  }
  let offline = false;
  const requests: string[] = [];
  const http = httpFor(
    (r) => {
      requests.push(`${r.method} ${r.url}`);
      return answerDouble({ ms, onedrive: od, dbxLogin: dl, dropbox: db, gLogin: gl, gdrive: gd }, r);
    },
    { offline: () => offline, now: opts.now, browser: opts.browser },
  );
  return { ms, od, dl, db, gl, gd, http, requests, setOffline: (v: boolean) => void (offline = v) };
}

export type Cloud = ReturnType<typeof cloud>;

/** Everything secret the stand-ins of a provider handed out. */
export const issuedOf = (c: Cloud, p: CloudProvider): Set<string> => (p === 'onedrive' ? c.ms.issued : p === 'dropbox' ? c.dl.issued : c.gl.issued);

/**
 * The sign-in, short: sign-in address → 302 → code → exchange → the connection as the route builds it. Google in the browser:
 * the token model (the access token in the fragment, no exchange); Google natively: the iOS client with its own return.
 */
export async function signedIn(c: Cloud, p: CloudProvider, opts: { now?: number; browser?: boolean } = {}): Promise<OAuthConnection> {
  const cfg = OAUTH_CFG[p];
  const browser = opts.browser ?? true;
  const platform: OAuthPlatform = browser ? 'web' : 'ios';
  const clientId = p === 'gdrive' && !browser ? TEST_GOOGLE_IOS_CLIENT_ID : CLIENT_ID[p];
  const redirectUri = p === 'gdrive' && !browser ? GOOGLE_IOS_REDIRECT : REDIRECT;
  const verifier = pkceVerifier((n) => globalThis.crypto.getRandomValues(new Uint8Array(n)));
  const login = p === 'onedrive' ? c.ms : p === 'dropbox' ? c.dl : c.gl;
  const res = login.handle({ method: 'GET', url: authorizeUrl(cfg, platform, { clientId, redirectUri, state: 's', challenge: pkceChallenge(verifier) }), headers: {} });
  const r = parseOAuthReturn(returnParams(res.headers.location), 's');
  const now = opts.now ?? c.http.now();
  let t: OAuthTokens;
  if (r.kind === 'token') t = { accessToken: r.accessToken, expiresAt: now + (r.expiresIn ?? 3600) * 1000 };
  else if (r.kind === 'code') t = await exchangeCode(c.http, cfg, { clientId, code: r.code, verifier, redirectUri });
  else throw new Error(`no code: ${JSON.stringify(r)}`);
  const spec = connectionFromSignIn(cfg, t, { now, browser });
  if (typeof spec === 'string') throw new Error(spec);
  return spec;
}

/** A token source like the platform's (src/platform/sync/remote.ts), with the key store in a map. */
export function tokensOf(c: Cloud, secrets: Map<string, string>, opts: { browser?: boolean } = {}) {
  return (spec: OAuthConnection): TokenSource => {
    const cfg = OAUTH_CFG[spec.provider];
    const browser = opts.browser ?? true;
    const clientId = spec.provider === 'gdrive' && !browser ? TEST_GOOGLE_IOS_CLIENT_ID : CLIENT_ID[spec.provider];
    const same = (s: ConnectionSpec | undefined): s is OAuthConnection => s?.provider === spec.provider && (s as OAuthConnection).accountId === spec.accountId;
    const stored = () => parseConnection(secrets.get(SECRET_CONNECTION));
    return createTokenSource(tokenSetOf(spec), {
      label: cfg.label,
      refreshLifetimeMs: browser ? cfg.spaRefreshLifetimeMs : undefined,
      now: () => c.http.now(),
      load: async () => {
        const s = stored();
        return same(s) ? tokenSetOf(s) : undefined;
      },
      save: async (next) => {
        const s = stored();
        if (same(s)) secrets.set(SECRET_CONNECTION, encodeConnection({ ...s, ...next }, true));
      },
      refresh: (refreshToken) => refreshAccess(c.http, cfg, { clientId, refreshToken }),
    });
  };
}

/** The store of a connection (as openConnection builds it). */
export function storeOf(c: Cloud, spec: OAuthConnection, secrets = new Map<string, string>(), opts: { browser?: boolean } = {}): OneDriveStore | DropboxStore | GdriveStore {
  const cfg = { tokens: tokensOf(c, secrets, opts)(spec), accountId: spec.accountId, account: spec.account };
  if (spec.provider === 'gdrive') return gdriveStore(cfg, c.http);
  return spec.provider === 'onedrive' ? onedriveStore(cfg, c.http) : dropboxStore(cfg, c.http);
}

/** Files of a provider's stand-in as text (for „nothing plain, nothing secret in the cloud“). */
export const cloudText = (c: Cloud, p: CloudProvider): string => JSON.stringify(p === 'onedrive' ? [...c.od.files] : p === 'dropbox' ? [...c.db.files] : [...c.gd.files]);

/** Content downloads in a stand-in's log since `from`. */
export const downloads = (c: Cloud, p: CloudProvider, from: number): number =>
  p === 'onedrive' ? c.od.count(/^GET download$/, from) : p === 'dropbox' ? c.db.count(/^POST files\/download$/, from) : c.gd.count(/^GET file media$/, from);

export const logLength = (c: Cloud, p: CloudProvider): number => (p === 'onedrive' ? c.od.log.length : p === 'dropbox' ? c.db.log.length : c.gd.log.length);

// --- Shared by the end-to-end tests ------------------------------------------------------------------------------------------

export const T = Date.UTC(2026, 9, 28, 9, 0, 0);

export const item = (over: Partial<Item> = {}): Item => ({ id: 'i1', title: 'Laufen', columnId: 'c1', week: '2026-W43', sortKey: 'a0', createdAt: T, updatedAt: T, ...over });
export const seedData = (): SyncData => ({
  ...emptySyncData(),
  columns: [{ id: 'c1', name: 'Sport', colorKey: 'green', order: 0, createdAt: T, updatedAt: T }],
  items: [item(), item({ id: 'i2', title: 'Zahnarzt', sortKey: 'a1' })],
  settings: { snapMinutes: 15 },
});

/** A device of the engine alone over a transport (as in syncWorkspace.test.ts). */
export class Device {
  hlc: string | undefined;
  outbox: SyncOp[] = [];
  data: SyncData = emptySyncData();
  constructor(
    readonly id: string,
    readonly folder: HttpSyncTransport,
    public now: number,
    readonly cipher: CipherPort,
  ) {}

  tick(): string {
    this.hlc = packHlc(tickHlc(unpackHlc(this.hlc) ?? zeroHlc(this.id), this.now));
    return this.hlc;
  }

  editTitle(id: string, title: string): void {
    const before = this.data.items.find((i) => i.id === id)!;
    this.outbox.push(...patchesToOps([{ itemId: id, before: { title: before.title }, after: { title } }], this.tick(), this.id, { [id]: { ...before, title, updatedAt: this.now } }));
  }

  async sync(): Promise<SyncResult> {
    const r = await runSync(this.folder, { hlc: this.hlc, outbox: this.outbox }, this.id, () => this.now, { cipher: this.cipher });
    this.outbox = this.outbox.slice(r.consumed);
    this.hlc = this.hlc !== undefined && compareHlc(this.hlc, r.hlc) > 0 ? this.hlc : r.hlc;
    this.data = r.data;
    return r;
  }
}

export function memoryKeys(): SyncKeyStore & { secrets: Map<string, string> } {
  const map = new Map<string, WorkspaceKey>();
  const secrets = new Map<string, string>();
  return {
    secrets,
    get: async (ws) => map.get(ws),
    put: async (ws, k) => void map.set(ws, k),
    remove: async (ws) => void map.delete(ws),
    getSecret: async (name) => secrets.get(name),
    putSecret: async (name, value) => void secrets.set(name, value),
    removeSecret: async (name) => void secrets.delete(name),
  };
}

export const noFolder: SyncPlatform = { isAvailable: () => false, unavailableReason: () => 'kein Ordner', pick: async () => undefined, restore: async () => undefined, forget: async () => undefined };

/** A timer that only remembers what was set (the poll's clock is moved by hand). */
export function manualTimer(): ChangeTimer & { pending: { fn: () => void; ms: number }[] } {
  const pending: { fn: () => void; ms: number }[] = [];
  return { pending, set: (fn, ms) => pending.push({ fn, ms }), clear: () => undefined };
}
