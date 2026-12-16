// OAuth core of the sync's cloud providers (r13-s3a A1; S3-E3): one implementation for every platform – the platform only opens
// the sign-in sheet and hands back the return address. Pure TypeScript: randomness, clock and fetch come from outside.
// - PKCE after RFC 7636: verifier from 32 random bytes (base64url, 43 characters), challenge S256 over sha256.ts; `state` from
//   16 random bytes. The sign-in address per provider and platform (oauthProviders.ts).
// - The return (query and fragment): code (Google in the browser: a token in the fragment), `state` checked, `error` mapped to a German
//   message – access_denied → „Anmeldung abgebrochen“, the four errors of a sign-in without input (prompt=none) → „Anmeldung
//   mit Eingabe nötig“.
// - Code exchange and refresh as a form POST without a secret (public client); errors of the token endpoint: invalid_grant and
//   its kin → 'auth' (S3-E12: „Verbindung erneuern“), no network → 'offline', 429/5xx → like S2 (retried by retryingStore).
// - The token source: the access token with 60 s reserve; one refresh at a time (four parallel 401 → exactly one refresh); a
//   401 first reads the key store again (another tab may have renewed), then refreshes once; a rotated refresh token is saved
//   before the new access token is used. Tokens travel only in the Authorization header or a POST body, never in an address.

import { APP_NAME } from '../domain/appName';
import { base64Decode, base64Encode, utf8DecodeLenient } from './bytes';
import { isPlainObject } from './canonical';
import { drain, FileStoreError, type HttpPort, type HttpResponse, retryAfterMs, storeError, textOf } from './fileStore';
import { sha256Bytes, utf8Encode } from './sha256';

/** Providers signed in over OAuth (S3a: OneDrive, Dropbox; S3b: Google Drive). */
export type OAuthProviderId = 'onedrive' | 'dropbox' | 'gdrive';
export type OAuthPlatform = 'web' | 'ios' | 'android';

export interface OAuthProviderConfig {
  id: OAuthProviderId;
  /** Name in messages („OneDrive“). */
  label: string;
  authorizeUrl: string;
  tokenUrl: string;
  scope: string;
  /** Extra parameters of the sign-in address on a platform (Microsoft web: response_mode=fragment). */
  authorizeParams(platform: OAuthPlatform): Record<string, string>;
  /** Scope sent with a refresh (Microsoft asks for it); absent = none. */
  refreshScope?: string;
  /** Account id and display from the token answer (Microsoft: the ID token; Dropbox: account_id, the display from the check). */
  accountOf?(tokens: OAuthTokens): { accountId: string; account: string } | undefined;
  /**
   * Revocation of a token without a secret – the one place of the address (Dropbox: auth/token/revoke with the access token;
   * Google: oauth2.googleapis.com/revoke with the token in the body); absent = none (Microsoft).
   */
  revokeUrl?: string;
  /** In the browser the refresh token lives this long from the sign-in, also after rotation (Microsoft spa: 24 h, SNC-33). */
  spaRefreshLifetimeMs?: number;
  /**
   * r13-s3b (S3-E4, B2): in the browser the token model – `response_type=token`, the access token in the fragment, no code, no
   * PKCE, no refresh token (Google: a web client needs a secret for the code exchange, SNC-31); renewing is a sign-in again.
   */
  browserTokenModel?: boolean;
  /** r13-s3b (B2): „Verbindung erneuern“ signs in with the account as hint (Google; Microsoft does so with prompt=none). */
  renewWithHint?: boolean;
  /**
   * r13-s3b (S3-E5, B1): the app's own return address instead of <scheme>://oauth (Google: iOS the reversed client id, Android the
   * package name as scheme); undefined = this platform cannot return there yet.
   */
  nativeRedirectUri?(platform: 'ios' | 'android', clientId: string, androidPackage: string | undefined): string | undefined;
  /** r13-s3b: the account id and display may come from the store's check alone (Google in the browser: about › user). */
  accountFromCheck?: boolean;
}

/** Spare time before an access token's end: it counts as expired 60 s early. */
export const ACCESS_RESERVE_MS = 60_000;

// --- PKCE and state ------------------------------------------------------------------------------------------------------

/** RFC 4648 §5 without padding (the alphabet of PKCE and of JWT parts). */
export function base64UrlEncode(bytes: Uint8Array): string {
  return base64Encode(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(text: string): Uint8Array | undefined {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return undefined;
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  return base64Decode(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
}

/** The code verifier: 32 random bytes as base64url (43 characters, RFC 7636 §4.1). */
export function pkceVerifier(randomBytes: (n: number) => Uint8Array): string {
  return base64UrlEncode(randomBytes(32));
}

/** The code challenge S256: base64url(SHA-256(ASCII(verifier))) (RFC 7636 §4.2). */
export function pkceChallenge(verifier: string): string {
  return base64UrlEncode(sha256Bytes(utf8Encode(verifier)));
}

/** The `state` of one sign-in: 16 random bytes as base64url. */
export function oauthState(randomBytes: (n: number) => Uint8Array): string {
  return base64UrlEncode(randomBytes(16));
}

// --- Addresses -----------------------------------------------------------------------------------------------------------

/** Form encoding without URLSearchParams (its support differs between Hermes and the browser). */
export function formEncode(params: Record<string, string | undefined>): string {
  return Object.entries(params)
    .filter((e): e is [string, string] => e[1] !== undefined)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
}

/** „a=1&b=x%20y“ → { a: '1', b: 'x y' } ('+' counts as a space, as in forms); later keys win. */
export function formDecode(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of text.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const dec = (s: string) => {
      try {
        return decodeURIComponent(s.replace(/\+/g, ' '));
      } catch {
        return s;
      }
    };
    out[dec(eq < 0 ? part : part.slice(0, eq))] = eq < 0 ? '' : dec(part.slice(eq + 1));
  }
  return out;
}

export interface AuthorizeInput {
  clientId: string;
  redirectUri: string;
  state: string;
  /** PKCE challenge of the code flow (absent in the browser's token model, r13-s3b). */
  challenge?: string;
  /** 'none': a sign-in without input (Microsoft web, renewal after 24 h; A7). */
  prompt?: 'none';
  /** The account to sign in with (Microsoft: preferred_username). */
  loginHint?: string;
}

/** Whether a provider signs in with the token model on a platform (Google in the browser, r13-s3b B2). */
export const usesTokenModel = (cfg: OAuthProviderConfig, platform: OAuthPlatform): boolean => platform === 'web' && cfg.browserTokenModel === true;

/** The sign-in address of a provider on a platform (code flow with PKCE; Google in the browser the token model). */
export function authorizeUrl(cfg: OAuthProviderConfig, platform: OAuthPlatform, input: AuthorizeInput): string {
  const token = usesTokenModel(cfg, platform);
  const query = formEncode({
    client_id: input.clientId,
    response_type: token ? 'token' : 'code',
    redirect_uri: input.redirectUri,
    scope: cfg.scope,
    state: input.state,
    code_challenge: token ? undefined : input.challenge,
    code_challenge_method: token ? undefined : 'S256',
    ...cfg.authorizeParams(platform),
    prompt: input.prompt,
    login_hint: input.loginHint,
  });
  return `${cfg.authorizeUrl}?${query}`;
}

// --- The return ----------------------------------------------------------------------------------------------------------

export type OAuthReturnError = 'cancelled' | 'interaction' | 'state' | 'failed';

export type OAuthReturn =
  | { kind: 'code'; code: string }
  /** Token in the fragment (Google in the browser, S3b). */
  | { kind: 'token'; accessToken: string; expiresIn?: number }
  | { kind: 'error'; reason: OAuthReturnError; message: string };

export const OAUTH_CANCELLED_TEXT = 'Anmeldung abgebrochen.';
export const OAUTH_EXPIRED_TEXT = 'Anmeldung abgelaufen – bitte erneut verbinden.';
export const OAUTH_INTERACTION_TEXT = 'Anmeldung mit Eingabe nötig.';
/** A8: a work or school account whose organisation does not allow the app (AADSTS65001 and kin). */
export const OAUTH_ORG_BLOCKED_TEXT = `Dein Firmen- oder Schulkonto erlaubt ${APP_NAME} nicht. Ein privates Microsoft-Konto geht.`;

/**
 * R13-S3B-B2: the expected end of a sign-in without a refresh token (Google's token model in the browser, about hourly) – a
 * calm request, not the error text; the state stays „Aktion nötig“ with „Verbindung erneuern“ (kind 'auth').
 */
export function oauthReconfirmText(label: string): string {
  return `${label} bittet um die stündliche Bestätigung – ein Tipp auf „Verbindung erneuern“.`;
}

/** The errors of a sign-in without input (OpenID Connect Core §3.1.2.6): the person has to sign in with input. */
export const INTERACTION_ERRORS: ReadonlySet<string> = new Set(['login_required', 'interaction_required', 'consent_required', 'account_selection_required']);

// 65001 no consent, 90094/90095 admin consent needed; 65004 is the person's own „no“ (a cancel)
const ORG_BLOCKED_RE = /AADSTS(65001|90094|90095)\b/;

/** Where a return leads back (A4): only an internal path – one leading „/“, no „//“, no „\“, no scheme – else /sync. */
export function safeReturnRoute(v: unknown): string {
  if (typeof v !== 'string' || !v.startsWith('/') || v.includes('\\') || v.includes('//') || /^\/[^/?#]*:/.test(v)) return '/sync';
  return [...v].some((c) => c.charCodeAt(0) < 32) ? '/sync' : v;
}

/** The parameters of a return address: query and fragment together (the fragment wins). */
export function returnParams(href: string): Record<string, string> {
  const hash = href.indexOf('#');
  const beforeHash = hash < 0 ? href : href.slice(0, hash);
  const q = beforeHash.indexOf('?');
  return { ...formDecode(q < 0 ? '' : beforeHash.slice(q + 1)), ...formDecode(hash < 0 ? '' : href.slice(hash + 1)) };
}

/** Code, token or error of a return; a missing or foreign `state` is never accepted (CSRF). */
export function parseOAuthReturn(params: Record<string, string>, expectedState: string | undefined): OAuthReturn {
  if (!expectedState || params.state !== expectedState) return { kind: 'error', reason: 'state', message: OAUTH_EXPIRED_TEXT };
  const error = params.error;
  if (error) {
    if (ORG_BLOCKED_RE.test(params.error_description ?? '')) return { kind: 'error', reason: 'failed', message: OAUTH_ORG_BLOCKED_TEXT };
    if (error === 'access_denied') return { kind: 'error', reason: 'cancelled', message: OAUTH_CANCELLED_TEXT };
    if (INTERACTION_ERRORS.has(error)) return { kind: 'error', reason: 'interaction', message: OAUTH_INTERACTION_TEXT };
    return { kind: 'error', reason: 'failed', message: `Die Anmeldung ist fehlgeschlagen (${error.slice(0, 60)}).` };
  }
  if (params.code) return { kind: 'code', code: params.code };
  if (params.access_token) {
    const expiresIn = Number(params.expires_in);
    return { kind: 'token', accessToken: params.access_token, ...(Number.isFinite(expiresIn) && expiresIn > 0 ? { expiresIn } : {}) };
  }
  return { kind: 'error', reason: 'failed', message: 'Die Anmeldung kam ohne Ergebnis zurück.' };
}

// --- Token endpoint ------------------------------------------------------------------------------------------------------

export interface OAuthTokens {
  accessToken: string;
  /** Absent when the provider keeps the old one (Dropbox) – then it stays. */
  refreshToken?: string;
  /** Wall clock (ms) when the access token ends. */
  expiresAt: number;
  idToken?: string;
  /** Dropbox: the account of the token (account_id in the token answer). */
  accountId?: string;
}

/** Errors of the token endpoint that need a new sign-in (S3-E12): the refresh token is gone, revoked or past its lifetime. */
const SIGN_IN_AGAIN: ReadonlySet<string> = new Set(['invalid_grant', 'interaction_required', 'login_required', 'consent_required', 'unauthorized_client', 'invalid_client']);

async function tokenRequest(http: HttpPort, cfg: OAuthProviderConfig, body: Record<string, string | undefined>): Promise<OAuthTokens> {
  const label = cfg.label;
  let res;
  try {
    res = await http.fetch(cfg.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: formEncode(body),
      cache: 'no-store',
    });
  } catch {
    throw storeError('offline', label);
  }
  const text = await textOf(res);
  let json: unknown;
  try {
    json = JSON.parse(text) as unknown;
  } catch {
    json = undefined;
  }
  const status = res.status;
  if (status === 200 && isPlainObject(json) && typeof json.access_token === 'string' && json.access_token) {
    const expiresIn = typeof json.expires_in === 'number' ? json.expires_in : Number(json.expires_in);
    return {
      accessToken: json.access_token,
      ...(typeof json.refresh_token === 'string' && json.refresh_token ? { refreshToken: json.refresh_token } : {}),
      // without a lifetime: an hour (the usual one); the reserve and a 401 cover a shorter one
      expiresAt: http.now() + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600) * 1000,
      ...(typeof json.id_token === 'string' ? { idToken: json.id_token } : {}),
      ...(typeof json.account_id === 'string' && json.account_id ? { accountId: json.account_id } : {}),
    };
  }
  const code = isPlainObject(json) && typeof json.error === 'string' ? json.error : '';
  if (status === 429) throw storeError('rate-limit', label, { retryAfterMs: retryAfterMs(res.headers.get('retry-after'), http.now()), status });
  if (status >= 500) throw storeError('server', label, { detail: String(status), retryAfterMs: retryAfterMs(res.headers.get('retry-after'), http.now()), status });
  if (SIGN_IN_AGAIN.has(code) || status === 401) throw storeError('auth', label, { status });
  throw storeError('invalid', label, { detail: code ? `Anmeldung: ${code.slice(0, 60)}` : `HTTP ${status}`, status });
}

/** Exchanges the code of a return (public client: PKCE verifier instead of a secret). */
export function exchangeCode(http: HttpPort, cfg: OAuthProviderConfig, input: { clientId: string; code: string; verifier: string; redirectUri: string }): Promise<OAuthTokens> {
  return tokenRequest(http, cfg, {
    client_id: input.clientId,
    grant_type: 'authorization_code',
    code: input.code,
    redirect_uri: input.redirectUri,
    code_verifier: input.verifier,
  });
}

/** A new access token from the refresh token (Microsoft rotates the refresh token on every refresh). */
export function refreshAccess(http: HttpPort, cfg: OAuthProviderConfig, input: { clientId: string; refreshToken: string }): Promise<OAuthTokens> {
  return tokenRequest(http, cfg, { client_id: input.clientId, grant_type: 'refresh_token', refresh_token: input.refreshToken, scope: cfg.refreshScope });
}

/**
 * Revokes an access token (and with it the sign-in) where the provider allows it without a secret – a best-effort try: any
 * failure is swallowed (A7: „Trennen“ never waits for it; the caller limits the time).
 */
export async function revokeAccess(http: HttpPort, revokeUrl: string | undefined, accessToken: string): Promise<boolean> {
  if (!revokeUrl || !accessToken) return false;
  try {
    const res = await http.fetch(revokeUrl, { method: 'POST', headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store' });
    await drain(res);
    return res.status === 200;
  } catch {
    return false;
  }
}

/**
 * r13-s3b (B3): revocation with the token in a form body (Google). In the browser a simple POST whose answer is not read
 * (`no-cors`: the endpoint sends no CORS headers) – an unreadable answer or a failed fetch counts as sent; natively the answer.
 */
export async function revokeByForm(http: HttpPort, revokeUrl: string | undefined, token: string): Promise<boolean> {
  if (!revokeUrl || !token) return false;
  try {
    const res = await http.fetch(revokeUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formEncode({ token }),
      cache: 'no-store',
      ...(http.browser ? { mode: 'no-cors' as const } : {}),
    });
    if (http.browser) return true;
    await drain(res);
    return res.status === 200;
  } catch {
    return http.browser === true;
  }
}

/** Dropbox: account id from the token answer; the display (e-mail) comes from the check (users/get_current_account). */
export function dropboxAccount(tokens: OAuthTokens): { accountId: string; account: string } | undefined {
  return tokens.accountId ? { accountId: tokens.accountId, account: '' } : undefined;
}

/** The claims of an ID token – only read, never trusted for anything but the display and the account id of this device. */
export function idTokenClaims(idToken: string | undefined): Record<string, unknown> | undefined {
  const part = idToken?.split('.')[1];
  const bytes = part ? base64UrlDecode(part) : undefined;
  if (!bytes) return undefined;
  try {
    const v = JSON.parse(utf8DecodeLenient(bytes)) as unknown;
    return isPlainObject(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

/** Google natively (r13-s3b): `sub` and `email` of the ID token – the check (about › user › permissionId) has the last word. */
export function googleAccount(tokens: OAuthTokens): { accountId: string; account: string } | undefined {
  const c = idTokenClaims(tokens.idToken);
  const sub = typeof c?.sub === 'string' ? c.sub : '';
  return sub ? { accountId: sub, account: typeof c?.email === 'string' ? c.email : '' } : undefined;
}

/** Microsoft: account id `tid.oid` (else `sub`), display `preferred_username` (else `email`, `name`). */
export function microsoftAccount(tokens: OAuthTokens): { accountId: string; account: string } | undefined {
  const c = idTokenClaims(tokens.idToken);
  if (!c) return undefined;
  const s = (k: string) => (typeof c[k] === 'string' ? (c[k] as string) : '');
  const accountId = s('tid') && s('oid') ? `${s('tid')}.${s('oid')}` : s('sub');
  if (!accountId) return undefined;
  return { accountId, account: s('preferred_username') || s('email') || s('name') };
}

// --- Token source --------------------------------------------------------------------------------------------------------

/** What a connection keeps of its sign-in. */
export interface TokenSet {
  accessToken?: string;
  /** Wall clock (ms) when the access token ends. */
  accessExpiresAt?: number;
  /** '' where the provider gives none (Google in the browser, r13-s3b B2): an ended access token then needs a new sign-in. */
  refreshToken: string;
  /** Microsoft in the browser: when the person signed in (the refresh token lives 24 h from here, SNC-33; A7). */
  signedInAt?: number;
}

export interface TokenSourcePort {
  /** Name of the provider in messages. */
  label: string;
  /** The refresh token lives this long from signedInAt (Microsoft in the browser: 24 h); after it no refresh is tried: 'auth'. */
  refreshLifetimeMs?: number;
  now(): number;
  /** The token set in the key store now – for the same account only (another tab may have renewed); undefined = none. */
  load(): Promise<TokenSet | undefined>;
  /** Saves a new token set (before its access token is used). */
  save(next: TokenSet): Promise<void>;
  /** The token endpoint. */
  refresh(refreshToken: string): Promise<OAuthTokens>;
}

export interface TokenSource {
  /** A valid access token (refreshed when it ends within ACCESS_RESERVE_MS). */
  access(): Promise<string>;
  /** The provider rejected `token` (401): a newer one from the key store, else one refresh; errors as the token endpoint's. */
  rejected(token: string): Promise<string>;
  /** The newest token set (connect saves it with the connection). */
  current(): TokenSet;
}

export function createTokenSource(initial: TokenSet, port: TokenSourcePort): TokenSource {
  let cur = initial;
  let pending: Promise<string> | undefined;
  const usable = (t: TokenSet | undefined): t is TokenSet & { accessToken: string } => !!t?.accessToken && (t.accessExpiresAt ?? 0) - ACCESS_RESERVE_MS > port.now();

  const renew = (rejected?: string): Promise<string> => {
    pending ??= (async () => {
      const stored = await port.load().catch(() => undefined);
      if (usable(stored) && stored.accessToken !== rejected && stored.accessToken !== cur.accessToken) {
        cur = stored;
        return stored.accessToken;
      }
      const base = stored?.refreshToken ? stored : cur;
      const refreshToken = base.refreshToken;
      // no refresh token (Google in the browser, B2): the access token ended as expected – the calm request (R13-S3B-B2); a
      // token the provider rejected before its end keeps the error text
      if (!refreshToken) {
        if (rejected !== undefined && usable(cur)) throw storeError('auth', port.label);
        throw new FileStoreError('auth', oauthReconfirmText(port.label));
      }
      // past the fixed lifetime (A7: 24 h from the sign-in): a refresh cannot work – no request, „Verbindung erneuern“
      if (port.refreshLifetimeMs !== undefined && base.signedInAt !== undefined && port.now() >= base.signedInAt + port.refreshLifetimeMs) {
        throw storeError('auth', port.label);
      }
      const t = await port.refresh(refreshToken);
      const next: TokenSet = {
        accessToken: t.accessToken,
        accessExpiresAt: t.expiresAt,
        refreshToken: t.refreshToken ?? refreshToken,
        ...(base.signedInAt !== undefined ? { signedInAt: base.signedInAt } : {}),
      };
      // rotation: the new refresh token is kept before the new access token goes out (a failed save keeps it in memory)
      await port.save(next).catch(() => undefined);
      cur = next;
      return t.accessToken;
    })().finally(() => {
      pending = undefined;
    });
    return pending;
  };

  return {
    access: () => (usable(cur) && !pending ? Promise.resolve(cur.accessToken) : renew()),
    rejected: (token) => (usable(cur) && cur.accessToken !== token && !pending ? Promise.resolve(cur.accessToken) : renew(token)),
    current: () => cur,
  };
}

// --- Requests with the access token --------------------------------------------------------------------------------------

export interface BearerClient {
  /** A request without the access token (pre-authorised addresses); a failed fetch is 'offline' (never 'cors'). */
  call(url: string, method: string, headers: Record<string, string>, body?: string): Promise<HttpResponse>;
  /** A request with the access token; a 401 gets one newer token (key store or refresh) and one more try. */
  send(url: string, method: string, headers?: Record<string, string>, body?: string): Promise<HttpResponse>;
}

/** The request helper the OAuth stores share (OneDrive, Dropbox, Google Drive). */
export function bearerClient(http: HttpPort, tokens: TokenSource, label: string): BearerClient {
  const call = async (url: string, method: string, headers: Record<string, string>, body?: string): Promise<HttpResponse> => {
    try {
      return await http.fetch(url, { method, headers, ...(body === undefined ? {} : { body }), cache: 'no-store' });
    } catch {
      throw storeError('offline', label);
    }
  };
  const send = async (url: string, method: string, headers: Record<string, string> = {}, body?: string): Promise<HttpResponse> => {
    const token = await tokens.access();
    const res = await call(url, method, { ...headers, Authorization: `Bearer ${token}` }, body);
    if (res.status !== 401) return res;
    await drain(res);
    const next = await tokens.rejected(token);
    return call(url, method, { ...headers, Authorization: `Bearer ${next}` }, body);
  };
  return { call, send };
}
