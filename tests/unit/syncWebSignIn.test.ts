// Sign-in in the browser (r13-s3a A4, A7; R13-S3A-B1): src/platform/sync/oauth.web.ts against the stand-ins, with a small
// window in Node. Checked: before leaving – the entry in sessionStorage (verifier, state, purpose, a safe return route, a
// sign-in without input marked), the address with the challenge only (no verifier), prompt=none with login_hint; the return –
// taken from the global of public/index.html (or, as a fallback, from the address, which is then cleaned), state and age
// checked (foreign, missing, over 15 minutes: „Anmeldung abgelaufen“), the code exchanged, the connection built (OneDrive with
// the sign-in time, Dropbox from the query), the entry gone; a renewal without input that needs input leads on to exactly one
// normal sign-in; an outside return route becomes /sync. r13-s3b: Google's token model – no verifier, response_type=token with
// login_hint, the access token from the fragment (no exchange, no refresh token), an error in the fragment.
// R13-S3A-B8: back from the provider without a return – the entry goes when the app loads on another route and when a page comes
// back from the back-forward cache.

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { OAUTH_EXPIRED_TEXT, returnParams } from '../../src/core/sync/oauth';
import { OAUTH_EARLY_GLOBAL } from '../../src/platform/sync/oauth.web';
import { TEST_GOOGLE_WEB_CLIENT_ID } from '../fakes/gdriveFake';
import { type Cloud, cloud } from './oauthCloud';

vi.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n)) }));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));
vi.mock('../../src/platform/sync/http', () => ({ httpPort: () => current.http }));

let current: Cloud;
const ORIGIN = 'http://localhost:8087';

interface FakeWindow {
  location: { pathname: string; search: string; hash: string; origin: string; href: string; assign: (url: string) => void };
  history: { state: unknown; replaceState: (s: unknown, t: string, url: string) => void };
  sessionStorage: { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void; removeItem: (k: string) => void };
  addEventListener?: (type: string, fn: (e: { persisted: boolean }) => void) => void;
  assigned: string[];
  replaced: string[];
  store: Map<string, string>;
}

/** A window at `path` (with query and fragment); sessionStorage kept across pages of the same tab. */
function windowAt(path: string, store = new Map<string, string>()): FakeWindow {
  const u = new URL(path, ORIGIN);
  const w: FakeWindow = {
    assigned: [],
    replaced: [],
    store,
    location: {
      pathname: u.pathname,
      search: u.search,
      hash: u.hash,
      origin: ORIGIN,
      get href() {
        return `${ORIGIN}${w.location.pathname}${w.location.search}${w.location.hash}`;
      },
      assign: (url) => void w.assigned.push(url),
    },
    history: {
      state: null,
      replaceState: (_s, _t, url) => {
        w.replaced.push(url);
        const v = new URL(url, ORIGIN);
        Object.assign(w.location, { pathname: v.pathname, search: v.search, hash: v.hash });
      },
    },
    sessionStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) },
  };
  return w;
}

const g = globalThis as Record<string, unknown>;

/** The module as a fresh page load at `w` (it takes the return when it loads). */
async function load(w: FakeWindow, early?: string) {
  vi.resetModules();
  g.window = w;
  g.__DEV__ = true;
  g.__APP_OAUTH_TEST_CLIENTS__ = { onedrive: { web: current.ms.clientId }, dropbox: { web: current.dl.clientId }, gdrive: { web: TEST_GOOGLE_WEB_CLIENT_ID } };
  if (early !== undefined) g[OAUTH_EARLY_GLOBAL] = early;
  else delete g[OAUTH_EARLY_GLOBAL];
  return import('../../src/platform/sync/oauth.web');
}

/** Leaves /sync for the provider, lets the stand-in sign in, and comes back like public/index.html does. */
async function roundTrip(provider: 'onedrive' | 'dropbox' | 'gdrive', options: { prompt?: 'none'; loginHint?: string; purpose?: 'connect' | 'renew'; returnTo?: string } = {}) {
  const page = windowAt('/sync');
  const m = await load(page);
  expect(await m.beginSignIn(provider, options.purpose ?? 'connect', options.returnTo ?? '/sync', options)).toEqual({ kind: 'started' });
  const authorize = page.assigned.at(-1)!;
  const login = provider === 'onedrive' ? current.ms : provider === 'dropbox' ? current.dl : current.gl;
  const back = new URL(login.handle({ method: 'GET', url: authorize, headers: {} }).headers.location);
  const ret = windowAt('/oauth', page.store);
  return { authorize, back, page, ret, early: `${back.search}${back.hash}` };
}

describe('sign-in in the browser (oauth.web.ts)', () => {
  afterAll(() => {
    for (const k of ['window', '__DEV__', '__APP_OAUTH_TEST_CLIENTS__', OAUTH_EARLY_GLOBAL]) delete g[k];
  });

  beforeEach(() => {
    current = cloud();
  });

  it('before leaving: the entry, the challenge only, prompt=none with login_hint marked as a sign-in without input', async () => {
    const { authorize, page } = await roundTrip('onedrive', { prompt: 'none', loginHint: 'anna@outlook.com', purpose: 'renew', returnTo: '/settings' });
    const pending = JSON.parse(page.store.get('boardy-oauth')!) as Record<string, unknown>;
    expect(pending).toMatchObject({ provider: 'onedrive', purpose: 'renew', returnTo: '/settings', redirectUri: `${ORIGIN}/oauth`, silent: true });
    const url = new URL(authorize);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ prompt: 'none', login_hint: 'anna@outlook.com', response_mode: 'fragment', state: pending.state, redirect_uri: `${ORIGIN}/oauth` });
    expect(authorize).not.toContain(pending.verifier as string);
  });

  it('OneDrive: the return from the global of index.html – no address change, the connection with the sign-in time, the entry gone', async () => {
    const { ret, early, back } = await roundTrip('onedrive');
    expect(back.hash).toMatch(/^#code=/);
    const m = await load(ret, early);
    expect(g[OAUTH_EARLY_GLOBAL]).toBeUndefined();
    expect(m.oauthReturnPending()).toBe(true);
    const r = await m.completeSignIn();
    expect(r).toMatchObject({ kind: 'spec', purpose: 'connect', returnTo: '/sync', spec: { provider: 'onedrive', account: 'anna@outlook.com', folder: '' } });
    if (r.kind === 'spec') expect(typeof r.spec.signedInAt).toBe('number');
    expect(ret.store.has('boardy-oauth')).toBe(false);
    expect(ret.replaced).toEqual([]);
    expect(await m.completeSignIn()).toBe(r); // once per page
  });

  it('Dropbox: code in the query; fallback without the global – the address is cleaned before anything else', async () => {
    const { ret, back } = await roundTrip('dropbox');
    expect(back.search).toMatch(/^\?code=/);
    const page = windowAt(`/oauth${back.search}`, ret.store);
    const m = await load(page);
    expect(page.replaced).toEqual(['/oauth']);
    expect(page.location.search).toBe('');
    const r = await m.completeSignIn();
    expect(r).toMatchObject({ kind: 'spec', spec: { provider: 'dropbox', accountId: current.dl.account.accountId, account: '' } });
    if (r.kind === 'spec') expect(r.spec.signedInAt).toBeUndefined();
  });

  it('foreign or missing state, a missing entry, an entry over 15 minutes: „Anmeldung abgelaufen“; an outside return route → /sync', async () => {
    const a = await roundTrip('onedrive', { returnTo: '//evil.example/x' });
    expect(JSON.parse(a.ret.store.get('boardy-oauth')!).returnTo).toBe('/sync');
    const params = returnParams(`/oauth${a.early}`);
    let m = await load(a.ret, `#code=${params.code}&state=fremd`);
    expect(await m.completeSignIn()).toEqual({ kind: 'error', message: OAUTH_EXPIRED_TEXT, returnTo: '/sync' });
    m = await load(windowAt('/oauth'), a.early);
    expect(await m.completeSignIn()).toEqual({ kind: 'error', message: OAUTH_EXPIRED_TEXT, returnTo: '/sync' });
    const b = await roundTrip('onedrive', { returnTo: '/settings' });
    const pending = JSON.parse(b.ret.store.get('boardy-oauth')!) as { at: number };
    b.ret.store.set('boardy-oauth', JSON.stringify({ ...pending, at: Date.now() - 16 * 60_000 }));
    m = await load(b.ret, b.early);
    expect(await m.completeSignIn()).toEqual({ kind: 'error', message: OAUTH_EXPIRED_TEXT, returnTo: '/settings' });
    expect(b.ret.store.has('boardy-oauth')).toBe(false);
  });

  it('a renewal without input that needs input leads on to exactly one normal sign-in', async () => {
    current.ms.promptNoneError = 'login_required';
    const first = await roundTrip('onedrive', { prompt: 'none', loginHint: 'anna@outlook.com', purpose: 'renew', returnTo: '/settings' });
    expect(first.back.hash).toContain('error=login_required');
    const m = await load(first.ret, first.early);
    expect(await m.completeSignIn()).toEqual({ kind: 'redirecting' });
    const again = first.ret.assigned.at(-1)!;
    expect(new URL(again).searchParams.get('prompt')).toBeNull();
    const pending = JSON.parse(first.ret.store.get('boardy-oauth')!) as Record<string, unknown>;
    expect(pending).toMatchObject({ purpose: 'renew', returnTo: '/settings' });
    expect(pending.silent).toBeUndefined();
    // the normal sign-in coming back with the same error is an error, not a third trip
    const back = new URL(current.ms.handle({ method: 'GET', url: again.replace('&prompt=none', ''), headers: {} }).headers.location);
    const err = `#error=interaction_required&state=${pending.state as string}`;
    const m2 = await load(windowAt('/oauth', first.ret.store), err);
    expect(back.hash).toContain('code=');
    expect(await m2.completeSignIn()).toEqual({ kind: 'error', message: 'Anmeldung mit Eingabe nötig.', returnTo: '/settings' });
  });

  it('Google (r13-s3b B2): the token model – no verifier, response_type=token with login_hint; the access token from the fragment, nothing exchanged', async () => {
    const { authorize, page, ret, early, back } = await roundTrip('gdrive', { loginHint: 'anna@gmail.com', purpose: 'renew', returnTo: '/board' });
    const pending = JSON.parse(page.store.get('boardy-oauth')!) as Record<string, unknown>;
    expect(pending).toMatchObject({ provider: 'gdrive', purpose: 'renew', returnTo: '/board', verifier: '' });
    const url = new URL(authorize);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ response_type: 'token', include_granted_scopes: 'true', login_hint: 'anna@gmail.com', state: pending.state });
    expect(url.searchParams.get('code_challenge')).toBeNull();
    expect(back.hash).toMatch(/^#access_token=/);
    const m = await load(ret, early);
    const r = await m.completeSignIn();
    expect(r).toMatchObject({ kind: 'spec', purpose: 'renew', returnTo: '/board', spec: { provider: 'gdrive', accountId: '', refreshToken: '' } });
    if (r.kind === 'spec') {
      expect(r.spec.accessToken).toBe(returnParams(`/oauth${early}`).access_token);
      expect(r.spec.accessExpiresAt! - Date.now()).toBeGreaterThan(3500_000);
    }
    expect(current.gl.log.filter((l) => l.startsWith('POST'))).toEqual([]);
    expect(ret.store.has('boardy-oauth')).toBe(false);
  });

  it('Google: an error in the fragment (access_denied) is „Anmeldung abgebrochen“; a code where a token belongs is refused', async () => {
    current.gl.answerError = 'access_denied';
    const a = await roundTrip('gdrive');
    expect(a.back.hash).toContain('error=access_denied');
    let m = await load(a.ret, a.early);
    expect(await m.completeSignIn()).toEqual({ kind: 'error', message: 'Anmeldung abgebrochen.', returnTo: '/sync' });
    current.gl.answerError = undefined;
    const b = await roundTrip('gdrive');
    const state = JSON.parse(b.ret.store.get('boardy-oauth')!).state as string;
    m = await load(b.ret, `?code=4/0Afremd&state=${state}`);
    expect(await m.completeSignIn()).toMatchObject({ kind: 'error', message: 'Die Anmeldung kam in unerwarteter Form zurück.' });
  });

  it('R13-S3A-B8: „Zurück“ from the provider without a return – the entry goes on a load of another route and on a restore from the back-forward cache; /oauth keeps it', async () => {
    // a fresh load of /sync (the browser loads the page again)
    const a = await roundTrip('dropbox');
    expect(a.page.store.has('boardy-oauth')).toBe(true);
    await load(windowAt('/sync', a.page.store));
    expect(a.page.store.has('boardy-oauth')).toBe(false);
    // the return route keeps it (the return is processed there)
    const b = await roundTrip('dropbox');
    await load(b.ret, b.early);
    expect(b.ret.store.has('boardy-oauth')).toBe(true);
    // the page itself comes back from the back-forward cache (no new load): pageshow with persisted
    const shown: ((e: { persisted: boolean }) => void)[] = [];
    const page = windowAt('/board');
    page.addEventListener = (type, fn) => void (type === 'pageshow' && shown.push(fn));
    const m = await load(page);
    expect(await m.beginSignIn('dropbox', 'renew', '/board')).toEqual({ kind: 'started' });
    for (const fn of shown) fn({ persisted: false });
    expect(page.store.has('boardy-oauth')).toBe(true);
    for (const fn of shown) fn({ persisted: true });
    expect(page.store.has('boardy-oauth')).toBe(false);
  });
});
