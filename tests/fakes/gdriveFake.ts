// Stand-ins for Google (r13-s3b B9, G4), after the shapes in Google's docs (Drive API v3, OAuth 2.0 for client-side web apps and
// for iOS/Android apps):
// - FakeGoogleLogin: the sign-in page as a navigation with 302 – in the browser the token model (`response_type=token`: the
//   access token with expires_in in the fragment, errors as `error` there too, no refresh token), in the app the code flow with
//   PKCE (code in the query) –; the token endpoint (form POST; installed clients without a secret, a web client's code exchange
//   needs one, SNC-31; refresh without rotation; invalid_grant), access tokens that end after their hour (the fake's clock) or on
//   demand, ID tokens with sub and email (unsigned: the app only reads them), the revocation `oauth2.googleapis.com/revoke`
//   (token in the form body) WITHOUT CORS headers (B3, G4).
// - FakeGoogleDrive: the hidden app data folder (`spaces=appDataFolder`) – flat names, `version` per file, createdTime; files.list
//   with `q` (name = '…'), pages over nextPageToken; metadata, `alt=media`, multipart and resumable uploads (create and update),
//   DELETE (404 when missing); several files of one name; `beforeCreate` lets a second device create in between (two creations
//   at once); `hidden` names a listing or lookup leaves out (late listing); a stale id is 404; `about` with or without `user`;
//   OpenID Connect userinfo; changes/startPageToken and changes (latest state per file, removals, pages). CORS for the Drive and
//   userinfo hosts (documented for browser use); errors to switch on (`failures`). Every request in `log`. Node only.

import { createHash } from 'node:crypto';

import type { FakeRequest, FakeResponse } from './githubFake';

export const GOOGLE_ACCOUNTS = 'https://accounts.google.com';
export const GOOGLE_AUTHORIZE = `${GOOGLE_ACCOUNTS}/o/oauth2/v2/auth`;
export const GOOGLE_OAUTH2 = 'https://oauth2.googleapis.com';
export const GOOGLE_APIS = 'https://www.googleapis.com';
export const GOOGLE_OIDC = 'https://openidconnect.googleapis.com';
/** Client ids the tests switch Google Drive on with (the shape of real ones). */
export const TEST_GOOGLE_WEB_CLIENT_ID = '123456789012-b0a1testwebclient.apps.googleusercontent.com';
export const TEST_GOOGLE_IOS_CLIENT_ID = '123456789012-b0a1testiosclient.apps.googleusercontent.com';
const APPDATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';

export interface FakeGoogleAccount {
  sub: string;
  permissionId: string;
  email: string;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const hash = (s: string) => createHash('sha256').update(s).digest('hex');

export class FakeGoogleLogin {
  /** The web client (token model) and the iOS client (code flow, no secret). */
  readonly clients = new Map<string, 'web' | 'installed'>([
    [TEST_GOOGLE_WEB_CLIENT_ID, 'web'],
    [TEST_GOOGLE_IOS_CLIENT_ID, 'installed'],
  ]);
  account: FakeGoogleAccount = { sub: '104938271650012345678', permissionId: '05432178901234567890', email: 'anna@gmail.com' };
  /** Lifetime of new access tokens (s); Google's usual answer. */
  expiresIn = 3599;
  now = () => Date.now();
  /** Answer the next sign-ins with this error (access_denied, interaction_required …). */
  answerError?: string;
  refuseRefresh = false;
  readonly log: string[] = [];
  readonly urls: string[] = [];
  readonly issued = new Set<string>();
  readonly failures: FakeResponse[] = [];
  /** Tokens ended through the revocation endpoint. */
  readonly revoked = new Set<string>();
  /** Bodies the revocation endpoint received (form-encoded). */
  readonly revocations: string[] = [];
  private readonly codes = new Map<string, { challenge: string; redirectUri: string; clientId: string; account: FakeGoogleAccount }>();
  private readonly refresh = new Map<string, FakeGoogleAccount>();
  private readonly access = new Map<string, { account: FakeGoogleAccount; expiresAt: number; uses: number; refreshToken?: string }>();
  private n = 0;

  accountOf(authorization: string | undefined): FakeGoogleAccount | undefined {
    const token = /^Bearer (.+)$/.exec(authorization ?? '')?.[1];
    const grant = token ? this.access.get(token) : undefined;
    if (!grant || grant.expiresAt <= this.now() || grant.uses <= 0) return undefined;
    grant.uses--;
    return grant.account;
  }

  expireAccessTokens(): void {
    for (const g of this.access.values()) g.expiresAt = 0;
  }

  /** Access tokens end after `n` more requests each. */
  limitAccessTokens(n: number): void {
    for (const g of this.access.values()) g.uses = n;
  }

  count(pattern: RegExp, from = 0): number {
    return this.log.slice(from).filter((l) => pattern.test(l)).length;
  }

  private id(prefix: string): string {
    this.n++;
    const v = `${prefix}${this.n.toString(36)}${hash(`${prefix}${this.n}${Math.random()}`).slice(0, 28)}`;
    this.issued.add(v);
    return v;
  }

  private json(status: number, value: unknown, cors = true): FakeResponse {
    return { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(cors ? { 'access-control-allow-origin': '*' } : {}) }, body: JSON.stringify(value) };
  }

  handle(raw: FakeRequest): FakeResponse {
    const req: FakeRequest = { ...raw, headers: Object.fromEntries(Object.entries(raw.headers).map(([k, v]) => [k.toLowerCase(), v])) };
    const url = new URL(req.url);
    this.urls.push(req.url);
    // B3, G4: the revocation endpoint sends no CORS headers – not even to a preflight
    if (url.origin === GOOGLE_OAUTH2 && url.pathname === '/revoke') return this.revoke(req);
    if (req.method === 'OPTIONS') return { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'Content-Type' }, body: '' };
    if (url.origin === GOOGLE_ACCOUNTS && url.pathname === '/o/oauth2/v2/auth' && req.method === 'GET') return this.authorize(url);
    if (url.origin === GOOGLE_OAUTH2 && url.pathname === '/token' && req.method === 'POST') return this.token(req);
    this.log.push(`${req.method} ${url.pathname}`);
    return { status: 404, headers: { 'content-type': 'text/html' }, body: '<p>404. That’s an error.</p>' };
  }

  private authorize(url: URL): FakeResponse {
    const p = Object.fromEntries(url.searchParams);
    this.log.push(`GET /authorize ${p.response_type ?? ''}`);
    const kind = this.clients.get(p.client_id ?? '');
    if (!kind || !p.redirect_uri) return { status: 400, headers: { 'content-type': 'text/html' }, body: '<p>Error 401: invalid_client</p>' };
    const token = p.response_type === 'token';
    const back = (params: Record<string, string>) => {
      const q = new URLSearchParams({ ...params, ...(p.state ? { state: p.state } : {}) }).toString();
      // the token model answers in the fragment, the code flow in the query
      const location = token ? `${p.redirect_uri}#${q}` : `${p.redirect_uri}${p.redirect_uri.includes('?') ? '&' : '?'}${q}`;
      return { status: 302, headers: { location, 'cache-control': 'no-store' }, body: '' };
    };
    if (this.answerError) return back({ error: this.answerError });
    if (!(p.scope ?? '').split(' ').includes(APPDATA_SCOPE)) return back({ error: 'invalid_scope' });
    const scope = p.scope!;
    if (token) {
      if (kind !== 'web') return back({ error: 'unsupported_response_type' });
      const accessToken = this.id('ya29.a0');
      this.access.set(accessToken, { account: this.account, expiresAt: this.now() + this.expiresIn * 1000, uses: Number.POSITIVE_INFINITY });
      return back({ access_token: accessToken, token_type: 'Bearer', expires_in: String(this.expiresIn), scope, authuser: '0', prompt: 'none' });
    }
    if (p.response_type !== 'code' || p.code_challenge_method !== 'S256' || !p.code_challenge) return back({ error: 'invalid_request' });
    const code = this.id('4/0A');
    this.codes.set(code, { challenge: p.code_challenge, redirectUri: p.redirect_uri, clientId: p.client_id!, account: this.account });
    return back({ code, scope });
  }

  private idToken(a: FakeGoogleAccount, clientId: string): string {
    const head = b64url(JSON.stringify({ alg: 'RS256', kid: 'fake', typ: 'JWT' }));
    const body = b64url(JSON.stringify({ iss: GOOGLE_ACCOUNTS, aud: clientId, sub: a.sub, email: a.email, email_verified: true, iat: Math.floor(this.now() / 1000) }));
    return `${head}.${body}.${b64url('signature')}`;
  }

  private grant(account: FakeGoogleAccount, clientId: string, refreshToken: string | undefined, withRefresh: boolean): FakeResponse {
    const accessToken = this.id('ya29.a0');
    this.access.set(accessToken, { account, expiresAt: this.now() + this.expiresIn * 1000, uses: Number.POSITIVE_INFINITY, refreshToken });
    return this.json(200, {
      access_token: accessToken,
      expires_in: this.expiresIn,
      ...(withRefresh && refreshToken ? { refresh_token: refreshToken } : {}),
      scope: `${APPDATA_SCOPE} openid https://www.googleapis.com/auth/userinfo.email`,
      token_type: 'Bearer',
      id_token: this.idToken(account, clientId),
    });
  }

  private token(req: FakeRequest): FakeResponse {
    const f = Object.fromEntries(new URLSearchParams(req.body ?? ''));
    this.log.push(`POST /token ${f.grant_type ?? ''}`);
    const failure = this.failures.shift();
    if (failure) return failure;
    if (!(req.headers['content-type'] ?? '').startsWith('application/x-www-form-urlencoded')) return this.json(400, { error: 'invalid_request' });
    const kind = this.clients.get(f.client_id ?? '');
    if (!kind) return this.json(401, { error: 'invalid_client', error_description: 'The OAuth client was not found.' });
    if (f.grant_type === 'authorization_code') {
      // SNC-31: a web client needs its secret for the exchange, also with PKCE
      if (kind === 'web' && !f.client_secret) return this.json(400, { error: 'invalid_request', error_description: 'client_secret is missing.' });
      const grant = f.code ? this.codes.get(f.code) : undefined;
      if (f.code) this.codes.delete(f.code);
      if (f.code_verifier) this.issued.add(f.code_verifier);
      if (!grant || grant.redirectUri !== f.redirect_uri || grant.clientId !== f.client_id) return this.json(400, { error: 'invalid_grant', error_description: 'Bad Request' });
      if (b64url(createHash('sha256').update(f.code_verifier ?? '').digest()) !== grant.challenge) return this.json(400, { error: 'invalid_grant', error_description: 'Invalid code verifier.' });
      const refreshToken = this.id('1//0g');
      this.refresh.set(refreshToken, grant.account);
      return this.grant(grant.account, f.client_id!, refreshToken, true);
    }
    if (f.grant_type === 'refresh_token') {
      const account = f.refresh_token ? this.refresh.get(f.refresh_token) : undefined;
      if (!account || this.refuseRefresh) return this.json(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' });
      return this.grant(account, f.client_id!, f.refresh_token, false);
    }
    return this.json(400, { error: 'unsupported_grant_type' });
  }

  /** POST /revoke with token=… (access or refresh token): ends it and what belongs to it; never CORS headers. */
  private revoke(req: FakeRequest): FakeResponse {
    this.log.push(`${req.method} /revoke`);
    const noCors = (status: number, body: string): FakeResponse => ({ status, headers: { 'content-type': 'application/json; charset=utf-8' }, body });
    if (req.method !== 'POST') return noCors(405, '');
    this.revocations.push(req.body ?? '');
    const token = new URLSearchParams(req.body ?? '').get('token') ?? '';
    const access = this.access.get(token);
    if (access) {
      this.access.delete(token);
      this.revoked.add(token);
      if (access.refreshToken) this.endRefresh(access.refreshToken);
      return noCors(200, '{}');
    }
    if (this.refresh.has(token)) {
      this.endRefresh(token);
      return noCors(200, '{}');
    }
    return noCors(400, JSON.stringify({ error: 'invalid_token', error_description: 'Token expired or revoked' }));
  }

  private endRefresh(refreshToken: string): void {
    this.refresh.delete(refreshToken);
    this.revoked.add(refreshToken);
    for (const [t, g] of this.access) if (g.refreshToken === refreshToken) this.access.delete(t);
  }
}

// --- Drive -----------------------------------------------------------------------------------------------------------------

interface FakeFile {
  id: string;
  name: string;
  text: string;
  version: number;
  created: number;
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'Location, Retry-After, X-Goog-Upload-Status' };

/** A Drive error answer ({ error: { code, message, errors: [{ domain, reason, message }], status } }). */
export function googleError(status: number, reason: string, extra: Record<string, string> = {}): FakeResponse {
  const statusText: Record<number, string> = { 400: 'INVALID_ARGUMENT', 401: 'UNAUTHENTICATED', 403: 'PERMISSION_DENIED', 404: 'NOT_FOUND', 429: 'RESOURCE_EXHAUSTED', 500: 'INTERNAL', 503: 'UNAVAILABLE' };
  return {
    status,
    headers: { 'content-type': 'application/json; charset=UTF-8', ...extra },
    body: JSON.stringify({ error: { code: status, message: reason, errors: [{ domain: 'global', reason, message: reason }], status: statusText[status] ?? 'UNKNOWN' } }),
  };
}

export class FakeGoogleDrive {
  /** Files by id. */
  readonly files = new Map<string, FakeFile>();
  readonly log: string[] = [];
  readonly urls: string[] = [];
  readonly failures: FakeResponse[] = [];
  /** Ids deleted through the API (DELETE). */
  readonly deletedIds: string[] = [];
  /** Names that listings and lookups leave out while set (a fresh file missing from a listing). */
  readonly hidden = new Set<string>();
  /** Names left out of the next full listing only („verzögertes Auflisten: frische Datei fehlt einmal“). */
  readonly hiddenOnce = new Set<string>();
  /** Called when an upload would create a file of `name`, before it does (another device creates in between). */
  beforeCreate?: (name: string) => void;
  /** about leaves out `user` (not verified whether drive.appdata carries it). */
  aboutWithoutUser = false;
  /** Every creation gets the same createdTime (the tie: the id decides). */
  sameCreatedTime = false;
  /** Entries per page of files.list (Drive: up to 1,000). */
  pageSize = 1000;
  private n = 0;
  private lastCreated = 0;
  private seq = 0;
  private readonly events: { seq: number; id: string }[] = [];
  private readonly sessions = new Map<string, { id?: string; name?: string }>();

  constructor(readonly login: FakeGoogleLogin) {}

  /** Files of one name, oldest first. */
  named(name: string): FakeFile[] {
    return [...this.files.values()].filter((f) => f.name === name).sort((a, b) => a.created - b.created || (a.id < b.id ? -1 : 1));
  }

  /** Puts a file as another client would (always a new file – Drive allows several of one name); returns its version tag. */
  put(name: string, text: string, opts: { created?: number } = {}): string {
    const f = this.create(name, text, opts.created);
    return `${f.id}@${f.version}`;
  }

  /** Changes the content of the oldest file of `name` (another device writes). */
  update(name: string, text: string): string {
    const f = this.named(name)[0];
    if (!f) throw new Error(`no file ${name}`);
    f.text = text;
    f.version++;
    this.events.push({ seq: ++this.seq, id: f.id });
    return `${f.id}@${f.version}`;
  }

  /** Deletes a file as another device would (the change query reports it). */
  drop(id: string): void {
    if (this.files.delete(id)) this.events.push({ seq: ++this.seq, id });
  }

  count(pattern: RegExp, from = 0): number {
    return this.log.slice(from).filter((l) => pattern.test(l)).length;
  }

  private create(name: string, text: string, created?: number): FakeFile {
    this.n++;
    const id = `1${b64url(createHash('sha256').update(`${name}${this.n}${Math.random()}`).digest()).slice(0, 32)}`;
    const t = created ?? (this.sameCreatedTime ? this.login.now() : Math.max(this.login.now(), this.lastCreated + 1));
    if (created === undefined) this.lastCreated = t;
    const f: FakeFile = { id, name, text, version: 1, created: t };
    this.files.set(id, f);
    this.events.push({ seq: ++this.seq, id });
    return f;
  }

  private meta(f: FakeFile): Record<string, unknown> {
    return { id: f.id, name: f.name, version: String(f.version), size: String(Buffer.byteLength(f.text, 'utf8')), createdTime: new Date(f.created).toISOString() };
  }

  private json(status: number, value: unknown, extra: Record<string, string> = {}): FakeResponse {
    return { status, headers: { 'content-type': 'application/json; charset=UTF-8', ...extra }, body: JSON.stringify(value) };
  }

  handle(raw: FakeRequest): FakeResponse {
    const req: FakeRequest = { ...raw, headers: Object.fromEntries(Object.entries(raw.headers).map(([k, v]) => [k.toLowerCase(), v])) };
    const withCors = (r: FakeResponse): FakeResponse => ({ ...r, headers: { ...CORS, ...r.headers } });
    if (req.method === 'OPTIONS') {
      return withCors({ status: 204, headers: { 'access-control-allow-methods': 'GET, POST, PATCH, PUT, DELETE', 'access-control-allow-headers': 'Authorization, Content-Type', 'access-control-max-age': '600' }, body: '' });
    }
    this.urls.push(req.url);
    return withCors(this.route(req, new URL(req.url)));
  }

  private route(req: FakeRequest, url: URL): FakeResponse {
    const p = url.pathname;
    const line = this.lineOf(req.method, url);
    this.log.push(line);
    const failure = this.failures.shift();
    if (failure) return failure;
    const account = this.login.accountOf(req.headers.authorization);
    if (!account) return googleError(401, 'authError');
    if (url.origin === GOOGLE_OIDC && p === '/v1/userinfo') return this.json(200, { sub: account.sub, email: account.email, email_verified: true });
    if (p === '/drive/v3/about') return this.json(200, this.aboutWithoutUser ? {} : { user: { kind: 'drive#user', displayName: 'Anna', emailAddress: account.email, permissionId: account.permissionId, me: true } });
    if (p === '/drive/v3/changes/startPageToken') return this.json(200, { kind: 'drive#startPageToken', startPageToken: String(this.seq + 1) });
    if (p === '/drive/v3/changes') return this.changes(url);
    if (p === '/drive/v3/files' && req.method === 'GET') return this.list(url);
    const file = /^\/drive\/v3\/files\/([^/]+)$/.exec(p);
    if (file) {
      const f = this.files.get(decodeURIComponent(file[1]));
      if (!f) return googleError(404, 'notFound');
      if (req.method === 'DELETE') {
        this.files.delete(f.id);
        this.deletedIds.push(f.id);
        this.events.push({ seq: ++this.seq, id: f.id });
        return { status: 204, headers: {}, body: '' };
      }
      if (req.method === 'GET' && url.searchParams.get('alt') === 'media') return { status: 200, headers: { 'content-type': 'application/octet-stream' }, body: f.text };
      if (req.method === 'GET') return this.json(200, this.meta(f));
      return googleError(405, 'methodNotAllowed');
    }
    if (p === '/upload/drive/v3/files' || p.startsWith('/upload/drive/v3/files/')) return this.upload(req, url);
    return googleError(404, 'notFound');
  }

  private lineOf(method: string, url: URL): string {
    const p = url.pathname;
    if (url.origin === GOOGLE_OIDC) return `${method} userinfo`;
    if (p === '/drive/v3/files') return `${method} files${url.searchParams.get('q') ? ' q' : ''}`;
    if (/^\/drive\/v3\/files\/[^/]+$/.test(p)) return `${method} file${url.searchParams.get('alt') === 'media' ? ' media' : ''}`;
    if (p.startsWith('/upload/')) return `${method} upload ${url.searchParams.get('upload_id') ? 'session' : (url.searchParams.get('uploadType') ?? '')}`;
    return `${method} ${p.replace('/drive/v3/', '')}`;
  }

  /** Name filter of files.list: only `name = '…'` (escapes \\ and \'). */
  private nameFilter(q: string | null): string | undefined | null {
    if (!q) return undefined;
    const m = /^name = '((?:[^'\\]|\\.)*)'$/.exec(q);
    return m ? m[1].replace(/\\(.)/g, '$1') : null;
  }

  private list(url: URL): FakeResponse {
    if (url.searchParams.get('spaces') !== 'appDataFolder') return googleError(403, 'insufficientScopes');
    const name = this.nameFilter(url.searchParams.get('q'));
    if (name === null) return googleError(400, 'invalid');
    const once = name === undefined ? new Set(this.hiddenOnce) : new Set<string>();
    if (name === undefined) this.hiddenOnce.clear();
    // newest first (Drive gives no order without orderBy – the store must not rely on one)
    const all = [...this.files.values()]
      .filter((f) => (name === undefined || f.name === name) && !this.hidden.has(f.name) && !once.has(f.name))
      .sort((a, b) => b.created - a.created || (a.id < b.id ? 1 : -1));
    const size = Math.min(1000, Math.max(1, Number(url.searchParams.get('pageSize') ?? 100)), this.pageSize);
    const skip = Number(url.searchParams.get('pageToken') ?? 0);
    const page = all.slice(skip, skip + size);
    return this.json(200, { kind: 'drive#fileList', ...(skip + size < all.length ? { nextPageToken: String(skip + size) } : {}), incompleteSearch: false, files: page.map((f) => this.meta(f)) });
  }

  private upload(req: FakeRequest, url: URL): FakeResponse {
    const type = url.searchParams.get('uploadType');
    const sid = url.searchParams.get('upload_id');
    const idPart = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname)?.[1];
    if (sid) {
      // the resumable session: the whole content in one PUT
      const session = this.sessions.get(sid);
      if (!session || req.method !== 'PUT') return googleError(404, 'notFound');
      this.sessions.delete(sid);
      return this.store(session.id, session.name, req.body ?? '');
    }
    if (type === 'resumable' && (req.method === 'POST' || req.method === 'PATCH')) {
      const meta = JSON.parse(req.body || '{}') as { name?: string; parents?: string[] };
      if (req.method === 'POST' && !meta.parents?.includes('appDataFolder')) return googleError(403, 'insufficientFilePermissions');
      if (idPart && !this.files.has(decodeURIComponent(idPart))) return googleError(404, 'notFound');
      const s = hash(`${Math.random()}${++this.n}`).slice(0, 40);
      this.sessions.set(s, { id: idPart ? decodeURIComponent(idPart) : undefined, name: meta.name });
      const location = `${GOOGLE_APIS}/upload/drive/v3/files${idPart ? `/${idPart}` : ''}?uploadType=resumable&upload_id=${s}`;
      return { status: 200, headers: { location, 'content-length': '0' }, body: '' };
    }
    if (type !== 'multipart') return googleError(400, 'badContent');
    const parts = this.multipart(req);
    if (!parts) return googleError(400, 'badMultipart');
    if (req.method === 'POST') {
      if (!parts.meta.parents?.includes('appDataFolder')) return googleError(403, 'insufficientFilePermissions');
      return this.store(undefined, parts.meta.name, parts.text);
    }
    if (req.method === 'PATCH' && idPart) return this.store(decodeURIComponent(idPart), undefined, parts.text);
    return googleError(405, 'methodNotAllowed');
  }

  /** Creates a file (`id` undefined) or replaces the content of `id`. */
  private store(id: string | undefined, name: string | undefined, text: string): FakeResponse {
    if (id) {
      const f = this.files.get(id);
      if (!f) return googleError(404, 'notFound');
      f.text = text;
      f.version++;
      this.events.push({ seq: ++this.seq, id: f.id });
      return this.json(200, this.meta(f));
    }
    if (!name) return googleError(400, 'required');
    this.beforeCreate?.(name);
    return this.json(200, this.meta(this.create(name, text)));
  }

  private multipart(req: FakeRequest): { meta: { name?: string; parents?: string[] }; text: string } | undefined {
    const boundary = /boundary=([^;]+)/.exec(req.headers['content-type'] ?? '')?.[1];
    if (!boundary) return undefined;
    const body = req.body ?? '';
    const chunks = body.split(`--${boundary}`).slice(1, -1);
    if (chunks.length !== 2 || !body.trimEnd().endsWith(`--${boundary}--`)) return undefined;
    const content = (c: string) => {
      const at = c.indexOf('\r\n\r\n');
      return at < 0 ? undefined : c.slice(at + 4).replace(/\r\n$/, '');
    };
    const metaText = content(chunks[0]);
    const text = content(chunks[1]);
    if (metaText === undefined || text === undefined) return undefined;
    try {
      return { meta: JSON.parse(metaText) as { name?: string; parents?: string[] }, text };
    } catch {
      return undefined;
    }
  }

  /** Files changed since a page token (latest state per file); a removed file as removed: true; the last page names the next start. */
  private changes(url: URL): FakeResponse {
    if (url.searchParams.get('spaces') !== 'appDataFolder') return googleError(403, 'insufficientScopes');
    // page token „<since>“ resp. „<since>:<skip>“ for a following page
    const [sinceRaw, skipRaw] = (url.searchParams.get('pageToken') ?? '').split(':');
    const since = Number(sinceRaw);
    if (!Number.isInteger(since) || since < 1 || since > this.seq + 1) return googleError(400, 'invalid');
    const ids = [...new Set(this.events.filter((e) => e.seq >= since).map((e) => e.id))];
    const items = ids.map((id) => {
      const f = this.files.get(id);
      return f ? { kind: 'drive#change', changeType: 'file', fileId: id, removed: false, file: { name: f.name, version: String(f.version), trashed: false } } : { kind: 'drive#change', changeType: 'file', fileId: id, removed: true };
    });
    const size = Math.min(1000, Number(url.searchParams.get('pageSize') ?? 100), this.pageSize);
    const skip = Number(skipRaw ?? 0);
    const page = items.slice(skip, skip + size);
    if (skip + size < items.length) return this.json(200, { kind: 'drive#changeList', nextPageToken: `${since}:${skip + size}`, changes: page });
    return this.json(200, { kind: 'drive#changeList', newStartPageToken: String(this.seq + 1), changes: page });
  }
}
