// OAuth core of the sync (r13-s3a A1 to A3, A7): PKCE against RFC 7636 appendix B, state and return parsing (query and
// fragment, wrong or missing state, the cancel and the four errors of a sign-in without input, a blocked work account, the
// token of S3b's fragment), the internal return route, code exchange and refresh against the Microsoft sign-in stand-in
// (tests/fakes/oauthFake.ts: PKCE checked, code once, rotation, invalid_grant), the error kinds of the token endpoint, the
// account from the ID token, the token source (60 s reserve, one refresh for four parallel 401, the rotated refresh token saved
// before use, a newer token from the key store without a refresh, no refresh past a fixed lifetime), the client ids (empty = not
// switched on, no secret); Dropbox (address, query return, account_id, refresh without rotation), the connection of a
// sign-in (connectionFromSignIn) and the revocation.

import { readFileSync } from 'node:fs';

import type { FakeRequest, FakeResponse } from '../fakes/githubFake';

import { describe, expect, it } from 'vitest';

import type { HttpFetch, HttpPort } from '../../src/core/sync/fileStore';
import {
  ACCESS_RESERVE_MS,
  authorizeUrl,
  base64UrlDecode,
  base64UrlEncode,
  createTokenSource,
  dropboxAccount,
  exchangeCode,
  formDecode,
  idTokenClaims,
  INTERACTION_ERRORS,
  microsoftAccount,
  OAUTH_CANCELLED_TEXT,
  OAUTH_EXPIRED_TEXT,
  OAUTH_INTERACTION_TEXT,
  OAUTH_ORG_BLOCKED_TEXT,
  oauthState,
  type OAuthProviderId,
  type OAuthTokens,
  parseOAuthReturn,
  pkceChallenge,
  pkceVerifier,
  refreshAccess,
  returnParams,
  revokeAccess,
  safeReturnRoute,
  type TokenSet,
} from '../../src/core/sync/oauth';
import { connectionFromSignIn } from '../../src/core/sync/connections';
import { DROPBOX_OAUTH, OAUTH_PROVIDERS, ONEDRIVE_OAUTH, PUBLIC_CLIENT_ID_RE, resolveClientId } from '../../src/core/sync/oauthProviders';
import { DROPBOX_AUTHORIZE, DROPBOX_TOKEN, FakeDropboxLogin, FakeMicrosoftLogin, MS_AUTHORIZE, TEST_DROPBOX_CLIENT_ID, TEST_MS_CLIENT_ID } from '../fakes/oauthFake';

/** fetch in front of a stand-in. */
function portOf(handle: (r: FakeRequest) => FakeResponse): HttpPort {
  const fetch: HttpFetch = async (url, init) => {
    const r = handle({ method: init.method, url, headers: init.headers, body: init.body });
    return { status: r.status, headers: { get: (h: string) => r.headers[h.toLowerCase()] ?? null }, text: async () => r.body };
  };
  return { fetch, now: () => Date.now() };
}

const REDIRECT = 'http://localhost:8087/oauth';

function portFor(fake: { handle: FakeMicrosoftLogin['handle'] }, opts: { throws?: boolean; bodies?: string[] } = {}): HttpPort {
  const fetch: HttpFetch = async (url, init) => {
    if (opts.throws) throw new TypeError('Failed to fetch');
    if (init.body !== undefined) opts.bodies?.push(init.body);
    const r = fake.handle({ method: init.method, url, headers: init.headers, body: init.body });
    return { status: r.status, headers: { get: (h: string) => r.headers[h.toLowerCase()] ?? null }, text: async () => r.body };
  };
  return { fetch, now: () => Date.now(), browser: true, isOnline: () => true };
}

/** Signs in at the stand-in like the browser would: the sign-in address, its 302, the code from the fragment. */
function signIn(ms: FakeMicrosoftLogin, verifier: string, state = 'st'): string {
  const url = authorizeUrl(ONEDRIVE_OAUTH, 'web', { clientId: TEST_MS_CLIENT_ID, redirectUri: REDIRECT, state, challenge: pkceChallenge(verifier) });
  const res = ms.handle({ method: 'GET', url, headers: {} });
  expect(res.status).toBe(302);
  const r = parseOAuthReturn(returnParams(res.headers.location), state);
  if (r.kind !== 'code') throw new Error(JSON.stringify(r));
  return r.code;
}

describe('PKCE and state (RFC 7636)', () => {
  it('appendix B: the verifier from its 32 octets and the S256 challenge', () => {
    const octets = new Uint8Array([116, 24, 223, 180, 151, 153, 224, 37, 79, 250, 96, 125, 216, 173, 187, 186, 22, 212, 37, 77, 105, 214, 191, 240, 91, 88, 5, 88, 83, 132, 141, 121]);
    const verifier = pkceVerifier(() => octets);
    expect(verifier).toBe('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
    expect(pkceChallenge(verifier)).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('verifier from 32 random bytes (43 characters), state from 16 (22); base64url both ways', () => {
    const asked: number[] = [];
    const random = (n: number) => {
      asked.push(n);
      return new Uint8Array(n).fill(0xfb);
    };
    expect(pkceVerifier(random)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(oauthState(random)).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(asked).toEqual([32, 16]);
    const bytes = new Uint8Array([0xfb, 0xff, 0x00, 0x3e]);
    expect(base64UrlEncode(bytes)).toBe('-_8APg');
    expect(base64UrlDecode('-_8APg')).toEqual(bytes);
    expect(base64UrlDecode('a+b')).toBeUndefined();
    expect(base64UrlDecode('abcde')).toBeUndefined();
  });
});

describe('sign-in address and return', () => {
  it('OneDrive: code flow with PKCE, smallest rights, the code in the fragment on the web; prompt=none with login_hint', () => {
    const url = new URL(authorizeUrl(ONEDRIVE_OAUTH, 'web', { clientId: 'c', redirectUri: REDIRECT, state: 's', challenge: 'x' }));
    expect(`${url.origin}${url.pathname}`).toBe(MS_AUTHORIZE);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: 'c',
      response_type: 'code',
      redirect_uri: REDIRECT,
      scope: 'Files.ReadWrite.AppFolder offline_access openid profile',
      state: 's',
      code_challenge: 'x',
      code_challenge_method: 'S256',
      response_mode: 'fragment',
    });
    const native = new URL(authorizeUrl(ONEDRIVE_OAUTH, 'ios', { clientId: 'c', redirectUri: 'app://oauth', state: 's', challenge: 'x', prompt: 'none', loginHint: 'anna@outlook.com' }));
    expect(native.searchParams.get('response_mode')).toBeNull();
    expect(native.searchParams.get('prompt')).toBe('none');
    expect(native.searchParams.get('login_hint')).toBe('anna@outlook.com');
  });

  it('return: code from fragment or query; state wrong or missing is never accepted', () => {
    expect(returnParams('http://x/oauth?a=1&b=x%20y+z#code=c1&state=s')).toEqual({ a: '1', b: 'x y z', code: 'c1', state: 's' });
    expect(parseOAuthReturn(returnParams('http://x/oauth#code=c1&state=s'), 's')).toEqual({ kind: 'code', code: 'c1' });
    expect(parseOAuthReturn(returnParams('http://x/oauth?code=c2&state=s'), 's')).toEqual({ kind: 'code', code: 'c2' });
    for (const [href, expected] of [
      ['http://x/oauth#code=c1&state=fremd', 's'],
      ['http://x/oauth#code=c1', 's'],
      ['http://x/oauth#code=c1&state=s', undefined],
    ] as const) {
      expect(parseOAuthReturn(returnParams(href), expected)).toEqual({ kind: 'error', reason: 'state', message: OAUTH_EXPIRED_TEXT });
    }
    expect(formDecode('a&=b&c=%E0%A4%A')).toEqual({ a: '', '': 'b', c: '%E0%A4%A' });
  });

  it('errors: cancel, the four of a sign-in without input, a blocked work account, others; S3b token in the fragment', () => {
    const err = (q: string) => parseOAuthReturn(returnParams(`http://x/oauth#${q}&state=s`), 's');
    expect(err('error=access_denied&error_description=AADSTS65004%3A+User+declined')).toEqual({ kind: 'error', reason: 'cancelled', message: OAUTH_CANCELLED_TEXT });
    expect(err('error=access_denied')).toEqual({ kind: 'error', reason: 'cancelled', message: OAUTH_CANCELLED_TEXT });
    expect([...INTERACTION_ERRORS]).toEqual(['login_required', 'interaction_required', 'consent_required', 'account_selection_required']);
    for (const e of INTERACTION_ERRORS) expect(err(`error=${e}`)).toEqual({ kind: 'error', reason: 'interaction', message: OAUTH_INTERACTION_TEXT });
    expect(err('error=invalid_request&error_description=AADSTS65001%3A+no+consent')).toMatchObject({ reason: 'failed', message: OAUTH_ORG_BLOCKED_TEXT });
    expect(err('error=server_error')).toMatchObject({ reason: 'failed', message: 'Die Anmeldung ist fehlgeschlagen (server_error).' });
    expect(err('nothing=1')).toMatchObject({ reason: 'failed' });
    expect(err('access_token=ya29.x&expires_in=3599&token_type=Bearer')).toEqual({ kind: 'token', accessToken: 'ya29.x', expiresIn: 3599 });
    expect(err('access_token=ya29.x')).toEqual({ kind: 'token', accessToken: 'ya29.x' });
  });

  it('return route: only an internal path, else /sync', () => {
    for (const ok of ['/sync', '/settings', '/', '/calendar?x=1']) expect(safeReturnRoute(ok)).toBe(ok);
    for (const bad of ['//evil.example', '/\\evil', 'https://evil.example', 'sync', '', '/a//b', 'javascript:alert(1)', '/javascript:x', '/a\nb', 5, undefined]) {
      expect(safeReturnRoute(bad), String(bad)).toBe('/sync');
    }
  });
});

describe('token endpoint (Microsoft stand-in)', () => {
  it('exchange: PKCE checked, no secret, the code once; ID token gives account id and display', async () => {
    const ms = new FakeMicrosoftLogin();
    const verifier = pkceVerifier((n) => new Uint8Array(n).fill(7));
    const bodies: string[] = [];
    const http = portFor(ms, { bodies });
    const code = signIn(ms, verifier);
    const t = await exchangeCode(http, ONEDRIVE_OAUTH, { clientId: TEST_MS_CLIENT_ID, code, verifier, redirectUri: REDIRECT });
    expect(t.accessToken).toMatch(/^EwA_/);
    expect(t.refreshToken).toMatch(/^M\.R3_/);
    expect(t.expiresAt).toBeGreaterThan(Date.now() + 3500_000);
    expect(microsoftAccount(t)).toEqual({ accountId: `${ms.account.tid}.${ms.account.oid}`, account: 'anna@outlook.com' });
    expect(bodies.join('&')).not.toMatch(/secret/);
    // the code is used up; a wrong verifier is refused
    await expect(exchangeCode(http, ONEDRIVE_OAUTH, { clientId: TEST_MS_CLIENT_ID, code, verifier, redirectUri: REDIRECT })).rejects.toMatchObject({ kind: 'auth' });
    const code2 = signIn(ms, verifier);
    await expect(exchangeCode(http, ONEDRIVE_OAUTH, { clientId: TEST_MS_CLIENT_ID, code: code2, verifier: 'falsch', redirectUri: REDIRECT })).rejects.toMatchObject({ kind: 'auth' });
  });

  it('refresh: rotation; invalid_grant → auth (S3-E12); offline, 429 with Retry-After, 5xx, unknown answers', async () => {
    const ms = new FakeMicrosoftLogin();
    const verifier = pkceVerifier((n) => new Uint8Array(n).fill(9));
    const http = portFor(ms);
    const first = await exchangeCode(http, ONEDRIVE_OAUTH, { clientId: TEST_MS_CLIENT_ID, code: signIn(ms, verifier), verifier, redirectUri: REDIRECT });
    const next = await refreshAccess(http, ONEDRIVE_OAUTH, { clientId: TEST_MS_CLIENT_ID, refreshToken: first.refreshToken! });
    expect(next.refreshToken).not.toBe(first.refreshToken);
    expect(next.accessToken).not.toBe(first.accessToken);
    ms.refuseRefresh = true;
    await expect(refreshAccess(http, ONEDRIVE_OAUTH, { clientId: TEST_MS_CLIENT_ID, refreshToken: next.refreshToken! })).rejects.toMatchObject({ kind: 'auth', message: 'Die Anmeldung bei OneDrive ist abgelaufen oder ungültig. Bitte die Verbindung erneuern.' });
    await expect(refreshAccess(portFor(ms, { throws: true }), ONEDRIVE_OAUTH, { clientId: TEST_MS_CLIENT_ID, refreshToken: 'x' })).rejects.toMatchObject({ kind: 'offline' });
    ms.failures.push({ status: 429, headers: { 'retry-after': '7' }, body: '' }, { status: 503, headers: {}, body: '' }, { status: 400, headers: {}, body: '{"error":"invalid_scope"}' }, { status: 200, headers: {}, body: '{}' });
    const r = () => refreshAccess(http, ONEDRIVE_OAUTH, { clientId: TEST_MS_CLIENT_ID, refreshToken: 'x' });
    await expect(r()).rejects.toMatchObject({ kind: 'rate-limit', retryAfterMs: 7000 });
    await expect(r()).rejects.toMatchObject({ kind: 'server' });
    await expect(r()).rejects.toMatchObject({ kind: 'invalid', message: expect.stringContaining('invalid_scope') });
    await expect(r()).rejects.toMatchObject({ kind: 'invalid' });
  });

  it('ID token: only read; broken ones give nothing', () => {
    expect(idTokenClaims(undefined)).toBeUndefined();
    expect(idTokenClaims('a.b%%.c')).toBeUndefined();
    expect(idTokenClaims(`x.${base64UrlEncode(new TextEncoder().encode('[1]'))}.y`)).toBeUndefined();
    const tok = (claims: object): OAuthTokens => ({ accessToken: 'a', expiresAt: 0, idToken: `x.${base64UrlEncode(new TextEncoder().encode(JSON.stringify(claims)))}.y` });
    expect(microsoftAccount(tok({ sub: 's1', email: 'e@x' }))).toEqual({ accountId: 's1', account: 'e@x' });
    expect(microsoftAccount(tok({ name: 'n' }))).toBeUndefined();
  });
});

describe('token source', () => {
  const T0 = Date.UTC(2026, 9, 28, 9, 0, 0);

  function source(initial: TokenSet, opts: { stored?: () => TokenSet | undefined; now?: () => number } = {}) {
    const events: string[] = [];
    let n = 0;
    let release: () => void = () => undefined;
    let gate: Promise<void> | undefined;
    const src = createTokenSource(initial, {
      label: 'OneDrive',
      now: opts.now ?? (() => T0),
      load: async () => opts.stored?.(),
      save: async (next) => void events.push(`save ${next.refreshToken} ${next.accessToken}`),
      refresh: async (rt) => {
        n++;
        events.push(`refresh ${rt}`);
        if (gate) await gate;
        return { accessToken: `a${n}`, refreshToken: `r${n}`, expiresAt: T0 + 3600_000 };
      },
    });
    return {
      src,
      events,
      hold() {
        gate = new Promise<void>((r) => (release = r));
      },
      release: () => release(),
    };
  }

  it('a valid token goes out without a refresh; within the 60 s reserve it is refreshed', async () => {
    const valid = source({ accessToken: 'a0', accessExpiresAt: T0 + ACCESS_RESERVE_MS + 1, refreshToken: 'r0' });
    expect(await valid.src.access()).toBe('a0');
    expect(valid.events).toEqual([]);
    const ending = source({ accessToken: 'a0', accessExpiresAt: T0 + ACCESS_RESERVE_MS, refreshToken: 'r0' });
    expect(await ending.src.access()).toBe('a1');
    // rotation: the new refresh token is saved before the new access token goes out
    expect(ending.events).toEqual(['refresh r0', 'save r1 a1']);
    expect(ending.src.current()).toEqual({ accessToken: 'a1', accessExpiresAt: T0 + 3600_000, refreshToken: 'r1' });
  });

  it('four parallel 401 cause exactly one refresh; later 401 of the old token get the new one', async () => {
    const s = source({ accessToken: 'a0', accessExpiresAt: T0 + 3600_000, refreshToken: 'r0' });
    s.hold();
    const four = [s.src.rejected('a0'), s.src.rejected('a0'), s.src.rejected('a0'), s.src.access()];
    s.release();
    expect(await Promise.all(four)).toEqual(['a1', 'a1', 'a1', 'a1']);
    expect(await s.src.rejected('a0')).toBe('a1');
    expect(s.events.filter((e) => e.startsWith('refresh'))).toEqual(['refresh r0']);
  });

  it('a 401 first reads the key store: a newer token of another tab is taken without a refresh', async () => {
    const s = source({ accessToken: 'a0', accessExpiresAt: T0 + 3600_000, refreshToken: 'r0' }, { stored: () => ({ accessToken: 'tab2', accessExpiresAt: T0 + 3600_000, refreshToken: 'r9' }) });
    expect(await s.src.rejected('a0')).toBe('tab2');
    expect(s.events).toEqual([]);
    // the stored one ends too: the stored refresh token is the newest
    const t = source({ accessToken: 'a0', accessExpiresAt: T0 + 3600_000, refreshToken: 'r0' }, { stored: () => ({ accessToken: 'a0', accessExpiresAt: T0 + 3600_000, refreshToken: 'r9' }) });
    expect(await t.src.rejected('a0')).toBe('a1');
    expect(t.events).toEqual(['refresh r9', 'save r1 a1']);
  });

  it('a refresh that fails passes its error on; the next call tries again', async () => {
    let fail = true;
    const src = createTokenSource({ refreshToken: 'r0' }, {
      label: 'OneDrive',
      now: () => T0,
      load: async () => undefined,
      save: async () => {
        throw new Error('key store gone');
      },
      refresh: async () => {
        if (fail) throw Object.assign(new Error('auth'), { kind: 'auth' });
        return { accessToken: 'a1', expiresAt: T0 + 3600_000 };
      },
    });
    await expect(src.access()).rejects.toMatchObject({ kind: 'auth' });
    fail = false;
    expect(await src.access()).toBe('a1'); // a failed save keeps the tokens in memory; Dropbox keeps its refresh token
    expect(src.current().refreshToken).toBe('r0');
  });
});

describe('client ids (A3)', () => {
  it('empty = not switched on; the test switch per parameter; only built providers (Google since r13-s3b)', () => {
    const empty = { onedrive: { web: '', ios: '', android: '' } };
    expect(resolveClientId(empty, 'onedrive', 'web')).toBeUndefined();
    expect(resolveClientId(empty, 'onedrive', 'web', { onedrive: { web: ` ${TEST_MS_CLIENT_ID} ` } })).toBe(TEST_MS_CLIENT_ID);
    expect(resolveClientId(empty, 'onedrive', 'ios', { onedrive: { web: TEST_MS_CLIENT_ID } })).toBeUndefined();
    // r13-s3b changes S3a's „Google stays off“ on purpose: Google Drive is built now
    expect(resolveClientId({}, 'gdrive', 'web', { gdrive: { web: '1-a.apps.googleusercontent.com' } })).toBe('1-a.apps.googleusercontent.com');
    expect(resolveClientId({}, 'icloud' as OAuthProviderId, 'web', { ['icloud' as OAuthProviderId]: { web: 'x' } })).toBeUndefined();
    expect(Object.keys(OAUTH_PROVIDERS)).toEqual(['onedrive', 'dropbox', 'gdrive']);
  });

  it('src/platform/sync/oauthClients.ts: no field for a secret, every value empty or a public client id', () => {
    // the code without its comments (they explain why there is no secret)
    const source = readFileSync(new URL('../../src/platform/sync/oauthClients.ts', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    expect(source).not.toMatch(/secret\s*[:=]|client_secret|password|private[_-]?key/i);
    const table = /OAUTH_CLIENT_IDS: OAuthClientTable = (\{[\s\S]*?\n\});/.exec(source)?.[1];
    expect(table).toBeDefined();
    const entries = [...table!.matchAll(/(\w+): \{([^}]*)\}/g)];
    expect(entries.map((e) => e[1])).toEqual(['onedrive', 'dropbox', 'gdrive']);
    for (const [, provider, body] of entries) {
      for (const [, key, value] of body.matchAll(/(\w+): '([^']*)'/g)) {
        expect(['web', 'ios', 'android'], `${provider}.${key}`).toContain(key);
        if (value) expect(value, `${provider}.${key}`).toMatch(PUBLIC_CLIENT_ID_RE[provider as keyof typeof PUBLIC_CLIENT_ID_RE]);
      }
      expect(body.replace(/(\w+): '([^']*)',?/g, '').trim(), provider).toBe('');
    }
    expect(PUBLIC_CLIENT_ID_RE.onedrive.test(TEST_MS_CLIENT_ID)).toBe(true);
    expect(PUBLIC_CLIENT_ID_RE.dropbox.test('abcdefghijklmno')).toBe(true);
    expect(PUBLIC_CLIENT_ID_RE.gdrive.test('123-abc.apps.googleusercontent.com')).toBe(true);
    expect(PUBLIC_CLIENT_ID_RE.onedrive.test('Xy8Q~verySecretValue_123')).toBe(false);
  });
});

describe('Dropbox and the connection of a sign-in (r13-s3a rest)', () => {
  it('Dropbox: code flow with PKCE, offline access (refresh token), the smallest rights, the code in the query', () => {
    const url = new URL(authorizeUrl(DROPBOX_OAUTH, 'ios', { clientId: TEST_DROPBOX_CLIENT_ID, redirectUri: 'app://oauth', state: 's', challenge: 'c' }));
    expect(`${url.origin}${url.pathname}`).toBe(DROPBOX_AUTHORIZE);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: TEST_DROPBOX_CLIENT_ID,
      response_type: 'code',
      redirect_uri: 'app://oauth',
      scope: 'account_info.read files.metadata.read files.content.read files.content.write',
      state: 's',
      code_challenge: 'c',
      code_challenge_method: 'S256',
      token_access_type: 'offline',
    });
    expect(DROPBOX_OAUTH.tokenUrl).toBe(DROPBOX_TOKEN);
    expect(DROPBOX_OAUTH.spaRefreshLifetimeMs).toBeUndefined();
    expect(ONEDRIVE_OAUTH.spaRefreshLifetimeMs).toBe(24 * 3600_000);
    // the return in the query, a cancel at Dropbox
    expect(parseOAuthReturn(returnParams('app://oauth?code=abc&state=s'), 's')).toEqual({ kind: 'code', code: 'abc' });
    expect(parseOAuthReturn(returnParams('http://localhost:8087/oauth?error=access_denied&error_description=x&state=s'), 's')).toEqual({ kind: 'error', reason: 'cancelled', message: OAUTH_CANCELLED_TEXT });
  });

  it('exchange at the Dropbox stand-in: account_id from the answer, the refresh token stays on refresh; the connection of a sign-in', async () => {
    const dl = new FakeDropboxLogin();
    const http = portOf((r) => dl.handle(r));
    const verifier = pkceVerifier((n) => globalThis.crypto.getRandomValues(new Uint8Array(n)));
    const back = dl.handle({ method: 'GET', url: authorizeUrl(DROPBOX_OAUTH, 'web', { clientId: TEST_DROPBOX_CLIENT_ID, redirectUri: 'http://localhost:8087/oauth', state: 's', challenge: pkceChallenge(verifier) }), headers: {} });
    const r = parseOAuthReturn(returnParams(back.headers.location), 's');
    if (r.kind !== 'code') throw new Error('kein Code');
    const t = await exchangeCode(http, DROPBOX_OAUTH, { clientId: TEST_DROPBOX_CLIENT_ID, code: r.code, verifier, redirectUri: 'http://localhost:8087/oauth' });
    expect(t).toMatchObject({ accountId: dl.account.accountId, refreshToken: expect.stringMatching(/^dbr_/) });
    expect(dropboxAccount(t)).toEqual({ accountId: dl.account.accountId, account: '' });
    const again = await refreshAccess(http, DROPBOX_OAUTH, { clientId: TEST_DROPBOX_CLIENT_ID, refreshToken: t.refreshToken! });
    expect(again.refreshToken).toBeUndefined();
    // the connection: Dropbox without sign-in time; OneDrive in the browser with it, natively without
    expect(connectionFromSignIn(DROPBOX_OAUTH, t, { now: 5, browser: true })).toEqual({
      provider: 'dropbox',
      accountId: dl.account.accountId,
      account: '',
      folder: '',
      refreshToken: t.refreshToken,
      accessToken: t.accessToken,
      accessExpiresAt: t.expiresAt,
    });
    const claims = base64UrlEncode(new TextEncoder().encode(JSON.stringify({ tid: 't', oid: 'o', preferred_username: 'anna@outlook.com' })));
    const ms: OAuthTokens = { accessToken: 'a', refreshToken: 'r', expiresAt: 9, idToken: `x.${claims}.y` };
    expect(connectionFromSignIn(ONEDRIVE_OAUTH, ms, { now: 5, browser: true })).toMatchObject({ provider: 'onedrive', accountId: 't.o', account: 'anna@outlook.com', signedInAt: 5 });
    expect(connectionFromSignIn(ONEDRIVE_OAUTH, ms, { now: 5, browser: false })).not.toHaveProperty('signedInAt');
    // what goes wrong is named
    expect(connectionFromSignIn(ONEDRIVE_OAUTH, { ...ms, idToken: undefined }, { now: 5, browser: true })).toBe('OneDrive nannte kein Konto – bitte erneut verbinden.');
    expect(connectionFromSignIn(DROPBOX_OAUTH, { ...t, refreshToken: undefined }, { now: 5, browser: true })).toBe('Dropbox gab keine dauerhafte Anmeldung – bitte erneut verbinden.');
    expect(connectionFromSignIn({ ...DROPBOX_OAUTH, id: 'icloud' as OAuthProviderId, label: 'iCloud' }, t, { now: 5, browser: true })).toBe('iCloud ist in dieser Version noch nicht freigeschaltet.');
  });

  it('revocation: POST with the token in the Authorization header only; without an address, a token or a network: false', async () => {
    const calls: { url: string; headers: Record<string, string>; body?: string }[] = [];
    const http = portOf((r) => {
      calls.push({ url: r.url, headers: r.headers, body: r.body });
      return { status: 200, headers: {}, body: 'null' };
    });
    expect(await revokeAccess(http, DROPBOX_OAUTH.revokeUrl, 'sl.abc')).toBe(true);
    expect(calls).toEqual([{ url: 'https://api.dropboxapi.com/2/auth/token/revoke', headers: { Authorization: 'Bearer sl.abc' }, body: undefined }]);
    expect(await revokeAccess(http, undefined, 'sl.abc')).toBe(false);
    expect(await revokeAccess(http, DROPBOX_OAUTH.revokeUrl, '')).toBe(false);
    const down: HttpPort = { fetch: async () => Promise.reject(new TypeError('Failed to fetch')), now: () => 0 };
    expect(await revokeAccess(down, DROPBOX_OAUTH.revokeUrl, 'sl.abc')).toBe(false);
  });

  it('R13-S3B-B3: the revocation addresses stand only in the provider entries; the stores hold no address of their own', () => {
    expect(OAUTH_PROVIDERS.dropbox?.revokeUrl).toBe('https://api.dropboxapi.com/2/auth/token/revoke');
    expect(OAUTH_PROVIDERS.gdrive?.revokeUrl).toBe('https://oauth2.googleapis.com/revoke');
    expect(ONEDRIVE_OAUTH.revokeUrl).toBeUndefined();
    for (const file of ['dropbox', 'gdrive', 'onedrive']) {
      const source = readFileSync(new URL(`../../src/core/sync/${file}.ts`, import.meta.url), 'utf8');
      expect(source).not.toMatch(/https:\/\/[^'`"]*revoke/);
    }
  });

  it('the token source with a fixed lifetime: no refresh past signedInAt + lifetime (auth), before it one; without signedInAt no limit', async () => {
    let now = 1000;
    let refreshes = 0;
    const port = (lifetime?: number) => ({
      label: 'OneDrive',
      refreshLifetimeMs: lifetime,
      now: () => now,
      load: async () => undefined,
      save: async () => undefined,
      refresh: async () => {
        refreshes++;
        return { accessToken: `a${refreshes}`, refreshToken: `r${refreshes}`, expiresAt: now + 3600_000 };
      },
    });
    const src = createTokenSource({ refreshToken: 'r0', signedInAt: 1000 }, port(10_000));
    expect(await src.access()).toBe('a1');
    expect(src.current()).toMatchObject({ refreshToken: 'r1', signedInAt: 1000 });
    now = 1000 + 10_000 + 3600_000;
    await expect(src.access()).rejects.toMatchObject({ kind: 'auth', message: 'Die Anmeldung bei OneDrive ist abgelaufen oder ungültig. Bitte die Verbindung erneuern.' });
    expect(refreshes).toBe(1);
    const unlimited = createTokenSource({ refreshToken: 'r0' }, port(10_000));
    expect(await unlimited.access()).toBe('a2');
  });
});
