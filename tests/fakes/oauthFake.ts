// Stand-ins for the OAuth sign-in (r13-s3a A14, G4): FakeMicrosoftLogin – the Microsoft identity platform v2.0 (`common`), after the
// shapes in Microsoft's docs: the sign-in page as a navigation with 302 to the return address (code in the fragment with
// response_mode=fragment, else in the query; errors as error/error_description), the token endpoint (form POST, PKCE S256
// checked, no secret; code once only; refresh with rotation – the old refresh token stays valid, as Microsoft documents for
// rotation; invalid_grant for an unknown or revoked one), an ID token with tid, oid, preferred_username (unsigned: the app only
// reads it), access tokens that end after a time or on demand, prompt=none optionally answered with one of the four errors.
// CORS for the browser at the token endpoint (documented for redirect type `spa`, SNC-33). Every request in `log` (codes,
// tokens and verifiers kept apart in `issued`, so a spec can check that none of them ever stood in an address).
// Node only (Buffer, node:crypto). Used by Vitest and by Playwright through page.route (tests/web/oauthDoubles.ts).

import { createHash } from 'node:crypto';

import type { FakeRequest, FakeResponse } from './githubFake';

export const MS_LOGIN = 'https://login.microsoftonline.com';
export const MS_AUTHORIZE = `${MS_LOGIN}/common/oauth2/v2.0/authorize`;
export const MS_TOKEN = `${MS_LOGIN}/common/oauth2/v2.0/token`;
/** Client id the tests switch OneDrive on with (a GUID, like a real one). */
export const TEST_MS_CLIENT_ID = '00000000-0000-4000-8000-00000000b0a1';
const PERSONAL_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';

export interface FakeAccount {
  oid: string;
  tid: string;
  email: string;
  name: string;
}

interface CodeGrant {
  challenge: string;
  redirectUri: string;
  scope: string;
  account: FakeAccount;
}

interface AccessGrant {
  account: FakeAccount;
  expiresAt: number;
  /** Requests it may still serve (Infinity = no limit). */
  uses: number;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export type PromptNoneError = 'login_required' | 'interaction_required' | 'consent_required' | 'account_selection_required';

export class FakeMicrosoftLogin {
  clientId = TEST_MS_CLIENT_ID;
  account: FakeAccount = { oid: '00000000-0000-0000-0001-0000aa11bb22', tid: PERSONAL_TENANT, email: 'anna@outlook.com', name: 'Anna' };
  /** Lifetime of new access tokens (s). */
  expiresIn = 3600;
  /** The fake's clock (ms) – tests move it; Playwright pages keep their own. */
  now = () => Date.now();
  /** Answer prompt=none with this error (A7). */
  promptNoneError?: PromptNoneError;
  /** Refuse every refresh (refresh token past its lifetime, AADSTS700084). */
  refuseRefresh = false;
  /** Every request as „METHOD path“ plus the grant type for the token endpoint. */
  readonly log: string[] = [];
  /** Full addresses of the requests (for the „no token in an address“ check). */
  readonly urls: string[] = [];
  /** Everything secret this fake handed out or received: codes, verifiers, access and refresh tokens. */
  readonly issued = new Set<string>();
  /** Answers given instead of the next token requests (429, 503 …). */
  readonly failures: FakeResponse[] = [];
  private readonly codes = new Map<string, CodeGrant>();
  private readonly refresh = new Map<string, { account: FakeAccount; signedInAt: number }>();
  private readonly access = new Map<string, AccessGrant>();
  private n = 0;

  /** The account behind a bearer token; undefined when unknown, ended or used up. */
  accountOf(authorization: string | undefined): FakeAccount | undefined {
    const token = /^Bearer (.+)$/.exec(authorization ?? '')?.[1];
    const grant = token ? this.access.get(token) : undefined;
    if (!grant || grant.expiresAt <= this.now() || grant.uses <= 0) return undefined;
    grant.uses--;
    return grant.account;
  }

  /** Every access token issued so far ends now (the next Graph request gets 401). */
  expireAccessTokens(): void {
    for (const g of this.access.values()) g.expiresAt = 0;
  }

  /** Access tokens end after `n` more requests each. */
  limitAccessTokens(n: number): void {
    for (const g of this.access.values()) g.uses = n;
  }

  /** Refresh grants so far (each one a „POST token refresh_token“ line). */
  refreshCount(from = 0): number {
    return this.log.slice(from).filter((l) => l === 'POST /token refresh_token').length;
  }

  private id(prefix: string): string {
    this.n++;
    const v = `${prefix}${this.n.toString(36)}${createHash('sha256').update(`${prefix}${this.n}${Math.random()}`).digest('hex').slice(0, 24)}`;
    this.issued.add(v);
    return v;
  }

  private cors(req: FakeRequest): Record<string, string> {
    return { 'access-control-allow-origin': req.headers.origin ?? '*', vary: 'Origin' };
  }

  private json(req: FakeRequest, status: number, value: unknown): FakeResponse {
    return { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...this.cors(req) }, body: JSON.stringify(value) };
  }

  handle(raw: FakeRequest): FakeResponse {
    const req: FakeRequest = { ...raw, headers: Object.fromEntries(Object.entries(raw.headers).map(([k, v]) => [k.toLowerCase(), v])) };
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') {
      return { status: 204, headers: { ...this.cors(req), 'access-control-allow-methods': 'POST, GET', 'access-control-allow-headers': 'Content-Type, Accept', 'access-control-max-age': '600' }, body: '' };
    }
    this.urls.push(req.url);
    if (url.pathname.endsWith('/oauth2/v2.0/authorize') && req.method === 'GET') return this.authorize(url);
    if (url.pathname.endsWith('/oauth2/v2.0/token') && req.method === 'POST') return this.token(req);
    this.log.push(`${req.method} ${url.pathname}`);
    return this.json(req, 404, { error: 'not_found' });
  }

  /** The sign-in page: signs in at once (the person „agrees“) and goes back with 302. */
  private authorize(url: URL): FakeResponse {
    const p = Object.fromEntries(url.searchParams);
    this.log.push(`GET /authorize${p.prompt === 'none' ? ' prompt=none' : ''}`);
    const back = (params: Record<string, string>) => {
      const q = new URLSearchParams({ ...params, ...(p.state ? { state: p.state } : {}) }).toString();
      const location = p.response_mode === 'fragment' ? `${p.redirect_uri}#${q}` : `${p.redirect_uri}${p.redirect_uri.includes('?') ? '&' : '?'}${q}`;
      return { status: 302, headers: { location, 'cache-control': 'no-store' }, body: '' };
    };
    if (p.client_id !== this.clientId || !p.redirect_uri) return { status: 400, headers: { 'content-type': 'text/html' }, body: '<p>AADSTS700016: Application not found.</p>' };
    if (p.response_type !== 'code' || p.code_challenge_method !== 'S256' || !p.code_challenge) return back({ error: 'invalid_request', error_description: 'AADSTS9002325: PKCE required.' });
    if (p.prompt === 'none' && this.promptNoneError) return back({ error: this.promptNoneError, error_description: `AADSTS50058: ${this.promptNoneError}` });
    const code = this.id('M.C_');
    this.codes.set(code, { challenge: p.code_challenge, redirectUri: p.redirect_uri, scope: p.scope ?? '', account: this.account });
    return back({ code });
  }

  private idToken(a: FakeAccount): string {
    const head = b64url(JSON.stringify({ typ: 'JWT', alg: 'RS256', kid: 'fake' }));
    const body = b64url(JSON.stringify({ ver: '2.0', aud: this.clientId, iss: `${MS_LOGIN}/${a.tid}/v2.0`, tid: a.tid, oid: a.oid, sub: `sub-${a.oid}`, preferred_username: a.email, name: a.name }));
    return `${head}.${body}.${b64url('signature')}`;
  }

  private tokens(req: FakeRequest, account: FakeAccount, signedInAt: number, scope: string): FakeResponse {
    const accessToken = this.id('EwA_');
    const refreshToken = this.id('M.R3_');
    this.access.set(accessToken, { account, expiresAt: this.now() + this.expiresIn * 1000, uses: Number.POSITIVE_INFINITY });
    this.refresh.set(refreshToken, { account, signedInAt });
    return this.json(req, 200, { token_type: 'Bearer', scope, expires_in: this.expiresIn, ext_expires_in: this.expiresIn, access_token: accessToken, refresh_token: refreshToken, id_token: this.idToken(account) });
  }

  private token(req: FakeRequest): FakeResponse {
    const f = Object.fromEntries(new URLSearchParams(req.body ?? ''));
    this.log.push(`POST /token ${f.grant_type ?? ''}`);
    const failure = this.failures.shift();
    if (failure) return { ...failure, headers: { ...this.cors(req), ...failure.headers } };
    if (!(req.headers['content-type'] ?? '').startsWith('application/x-www-form-urlencoded')) return this.json(req, 400, { error: 'invalid_request' });
    if ('client_secret' in f) return this.json(req, 400, { error: 'invalid_request', error_description: 'AADSTS90023: Public clients can\'t send a client secret.' });
    if (f.client_id !== this.clientId) return this.json(req, 400, { error: 'invalid_client' });
    if (f.grant_type === 'authorization_code') {
      const grant = f.code ? this.codes.get(f.code) : undefined;
      if (f.code) this.codes.delete(f.code); // a code is good once
      if (f.code_verifier) this.issued.add(f.code_verifier);
      if (!grant || grant.redirectUri !== f.redirect_uri) return this.json(req, 400, { error: 'invalid_grant', error_description: 'AADSTS70008: The provided authorization code or refresh token has expired.' });
      const challenge = b64url(createHash('sha256').update(f.code_verifier ?? '').digest());
      if (challenge !== grant.challenge) return this.json(req, 400, { error: 'invalid_grant', error_description: 'AADSTS501481: The Code_Verifier does not match the code_challenge.' });
      return this.tokens(req, grant.account, this.now(), grant.scope);
    }
    if (f.grant_type === 'refresh_token') {
      const grant = f.refresh_token ? this.refresh.get(f.refresh_token) : undefined;
      if (!grant || this.refuseRefresh) return this.json(req, 400, { error: 'invalid_grant', error_description: 'AADSTS700084: The refresh token was issued to a single page app (SPA), and therefore has a fixed, limited lifetime of 1.00:00:00.' });
      // the sign-in time stays with a rotation (SNC-33: 24 h from the sign-in)
      return this.tokens(req, grant.account, grant.signedInAt, f.scope ?? '');
    }
    return this.json(req, 400, { error: 'unsupported_grant_type' });
  }
}

// --- Dropbox ---------------------------------------------------------------------------------------------------------------

export const DROPBOX_WWW = 'https://www.dropbox.com';
export const DROPBOX_AUTHORIZE = `${DROPBOX_WWW}/oauth2/authorize`;
export const DROPBOX_TOKEN = 'https://api.dropboxapi.com/oauth2/token';
/** App key the tests switch Dropbox on with (15 lower-case letters and digits, like a real one). */
export const TEST_DROPBOX_CLIENT_ID = 'b0a1testappkey1';

export interface FakeDropboxAccount {
  accountId: string;
  email: string;
  name: string;
}

/**
 * A stand-in for Dropbox's OAuth 2 with PKCE (r13-s3a A14, G4; SNC-11, SNC-36): the sign-in page as a navigation with 302 and
 * the code in the query (with token_access_type=offline a refresh token), the token endpoint (form POST, PKCE S256, no secret;
 * the answer names account_id and uid), refresh without rotation (the refresh token stays, no new one in the answer), access
 * tokens of 4 h that end on demand, auth/token/revoke (ends the access token and its refresh token). CORS for the browser at
 * the token endpoint. Every request in `log`; codes, verifiers and tokens in `issued`.
 */
export class FakeDropboxLogin {
  clientId = TEST_DROPBOX_CLIENT_ID;
  account: FakeDropboxAccount = { accountId: 'dbid:AAB0a1Fake_Account-Id', email: 'anna@example.org', name: 'Anna' };
  expiresIn = 14_400;
  now = () => Date.now();
  /** The person says „Abbrechen“ on the sign-in page. */
  deny = false;
  refuseRefresh = false;
  readonly log: string[] = [];
  readonly urls: string[] = [];
  readonly issued = new Set<string>();
  readonly failures: FakeResponse[] = [];
  /** Refresh tokens revoked through auth/token/revoke. */
  readonly revoked = new Set<string>();
  private readonly codes = new Map<string, { challenge: string; redirectUri: string; offline: boolean; account: FakeDropboxAccount }>();
  private readonly refresh = new Map<string, FakeDropboxAccount>();
  private readonly access = new Map<string, { account: FakeDropboxAccount; expiresAt: number; refreshToken?: string }>();
  private n = 0;

  accountOf(authorization: string | undefined): FakeDropboxAccount | undefined {
    const token = /^Bearer (.+)$/.exec(authorization ?? '')?.[1];
    const grant = token ? this.access.get(token) : undefined;
    if (!grant || grant.expiresAt <= this.now()) return undefined;
    return grant.account;
  }

  expireAccessTokens(): void {
    for (const g of this.access.values()) g.expiresAt = 0;
  }

  refreshCount(from = 0): number {
    return this.log.slice(from).filter((l) => l === 'POST /token refresh_token').length;
  }

  /** auth/token/revoke (called by the Dropbox stand-in, which serves the API host): ends the token and its refresh token. */
  revoke(authorization: string | undefined): boolean {
    const token = /^Bearer (.+)$/.exec(authorization ?? '')?.[1];
    const grant = token ? this.access.get(token) : undefined;
    if (!token || !grant) return false;
    this.access.delete(token);
    if (grant.refreshToken) {
      this.refresh.delete(grant.refreshToken);
      this.revoked.add(grant.refreshToken);
      for (const [t, g] of this.access) if (g.refreshToken === grant.refreshToken) this.access.delete(t);
    }
    return true;
  }

  private id(prefix: string): string {
    this.n++;
    const v = `${prefix}${this.n.toString(36)}${createHash('sha256').update(`${prefix}${this.n}${Math.random()}`).digest('hex').slice(0, 24)}`;
    this.issued.add(v);
    return v;
  }

  private json(req: FakeRequest, status: number, value: unknown): FakeResponse {
    return { status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': req.headers.origin ?? '*' }, body: JSON.stringify(value) };
  }

  handle(raw: FakeRequest): FakeResponse {
    const req: FakeRequest = { ...raw, headers: Object.fromEntries(Object.entries(raw.headers).map(([k, v]) => [k.toLowerCase(), v])) };
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') {
      return { status: 204, headers: { 'access-control-allow-origin': req.headers.origin ?? '*', 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'Content-Type, Authorization' }, body: '' };
    }
    this.urls.push(req.url);
    if (url.origin === DROPBOX_WWW && url.pathname === '/oauth2/authorize' && req.method === 'GET') return this.authorize(url);
    if (url.pathname === '/oauth2/token' && req.method === 'POST') return this.token(req);
    this.log.push(`${req.method} ${url.pathname}`);
    return { status: 404, headers: { 'content-type': 'text/plain' }, body: 'not found' };
  }

  private authorize(url: URL): FakeResponse {
    const p = Object.fromEntries(url.searchParams);
    this.log.push('GET /authorize');
    const back = (params: Record<string, string>) => {
      const q = new URLSearchParams({ ...params, ...(p.state ? { state: p.state } : {}) }).toString();
      return { status: 302, headers: { location: `${p.redirect_uri}${p.redirect_uri.includes('?') ? '&' : '?'}${q}`, 'cache-control': 'no-store' }, body: '' };
    };
    if (p.client_id !== this.clientId || !p.redirect_uri) return { status: 400, headers: { 'content-type': 'text/html' }, body: '<p>Invalid client_id or redirect_uri</p>' };
    if (this.deny) return back({ error: 'access_denied', error_description: 'The user chose not to give your app access to their Dropbox account.' });
    if (p.response_type !== 'code' || p.code_challenge_method !== 'S256' || !p.code_challenge) return back({ error: 'invalid_request', error_description: 'PKCE required' });
    const code = this.id('dbc_');
    this.codes.set(code, { challenge: p.code_challenge, redirectUri: p.redirect_uri, offline: p.token_access_type === 'offline', account: this.account });
    return back({ code });
  }

  private grant(req: FakeRequest, account: FakeDropboxAccount, refreshToken: string | undefined, withRefresh: boolean): FakeResponse {
    const accessToken = this.id('sl.');
    this.access.set(accessToken, { account, expiresAt: this.now() + this.expiresIn * 1000, refreshToken });
    return this.json(req, 200, {
      access_token: accessToken,
      token_type: 'bearer',
      expires_in: this.expiresIn,
      ...(withRefresh && refreshToken ? { refresh_token: refreshToken } : {}),
      scope: 'account_info.read files.content.read files.content.write files.metadata.read',
      uid: '12345',
      account_id: account.accountId,
    });
  }

  private token(req: FakeRequest): FakeResponse {
    const f = Object.fromEntries(new URLSearchParams(req.body ?? ''));
    this.log.push(`POST /token ${f.grant_type ?? ''}`);
    const failure = this.failures.shift();
    if (failure) return { ...failure, headers: { 'access-control-allow-origin': '*', ...failure.headers } };
    if ('client_secret' in f) return this.json(req, 400, { error: 'invalid_request', error_description: 'no secret for PKCE' });
    if (f.client_id !== this.clientId) return this.json(req, 400, { error: 'invalid_client' });
    if (f.grant_type === 'authorization_code') {
      const grant = f.code ? this.codes.get(f.code) : undefined;
      if (f.code) this.codes.delete(f.code);
      if (f.code_verifier) this.issued.add(f.code_verifier);
      if (!grant || grant.redirectUri !== f.redirect_uri) return this.json(req, 400, { error: 'invalid_grant', error_description: 'code does not exist or has expired' });
      if (b64url(createHash('sha256').update(f.code_verifier ?? '').digest()) !== grant.challenge) return this.json(req, 400, { error: 'invalid_grant', error_description: 'invalid code verifier' });
      const refreshToken = grant.offline ? this.id('dbr_') : undefined;
      if (refreshToken) this.refresh.set(refreshToken, grant.account);
      return this.grant(req, grant.account, refreshToken, true);
    }
    if (f.grant_type === 'refresh_token') {
      const account = f.refresh_token ? this.refresh.get(f.refresh_token) : undefined;
      if (!account || this.refuseRefresh) return this.json(req, 400, { error: 'invalid_grant', error_description: 'refresh token is invalid or revoked' });
      return this.grant(req, account, f.refresh_token, false);
    }
    return this.json(req, 400, { error: 'unsupported_grant_type' });
  }
}
