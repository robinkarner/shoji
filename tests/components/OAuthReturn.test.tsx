// The return from a provider's sign-in (r13-s3a A4, A5, A6, S3-E11): the route /oauth and the sign-in in the app.
// Route: success connects through syncStore.connect – a renewal through syncStore.renew – and goes back to the route the sign-in
// started from as soon as the connection is kept; while it works the runs are held; a cancel, a foreign or expired return and a
// failed connect show a German message with the way back; a renewal without input that needs input leads on (the spinner
// stays); the way back only to internal routes; natively (Android deep link) the route closes without effect.
// App (A6): expo-web-browser's authentication session with the address from the core and <scheme>://oauth – success → the code
// exchanged (Microsoft stand-in), the connection comes back; cancel and dismiss → nothing changes, „Anmeldung abgebrochen.“;
// not switched on → no sheet at all. r13-s3b (S3-E5): Google in the app returns to its own scheme (the reversed iOS client id);
// without that scheme in the app's configuration Google stays „noch nicht freigeschaltet“ – no sheet.

import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import type { OAuthConnection } from '@/core/sync/connections';

import { makeTheme } from './helpers';

const mockTheme = makeTheme('lite');
const mockRouter = { replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => false) };
const mockStore = {
  connect: jest.fn(async (_s: unknown, o?: { onConnected?: () => void }) => {
    o?.onConnected?.();
    return { kind: 'synced' };
  }),
  renew: jest.fn(async (_s: unknown, o?: { onConnected?: () => void }) => {
    o?.onConnected?.();
    return { kind: 'synced' };
  }),
};
const mockHolds = { held: 0, released: 0 };
const mockBrowser = { result: { type: 'cancel' } as { type: string; url?: string }, calls: [] as [string, string][] };
const mockClients = { enabled: true };
const mockExpoConfig: { scheme?: string | string[]; android?: { package?: string } } = { scheme: 'app' };
const GOOGLE_IOS = '123456789012-b0a1testiosclient.apps.googleusercontent.com';

jest.mock('expo-router', () => ({
  router: {
    replace: (...a: unknown[]) => mockRouter.replace(...(a as [])),
    back: () => mockRouter.back(),
    canGoBack: () => mockRouter.canGoBack(),
  },
}));
jest.mock('@/ui/theme/useTheme', () => ({ useTheme: () => mockTheme }));
jest.mock('@/ui/state/appStore', () => jest.requireActual('./appStoreMock'));
jest.mock('@/ui/state/syncStore', () => ({
  useSyncStore: { getState: () => mockStore },
  holdRunsForOAuthReturn: () => {
    mockHolds.held++;
    let done = false;
    return () => {
      if (done) return;
      done = true;
      mockHolds.released++;
    };
  },
}));
jest.mock('expo-web-browser', () => ({
  openAuthSessionAsync: async (url: string, redirect: string) => {
    mockBrowser.calls.push([url, redirect]);
    return mockBrowser.result;
  },
}));
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * 37 + 11) & 0xff) }));
jest.mock('@/platform/sync/oauthClients', () => ({
  currentOAuthPlatform: () => 'ios',
  oauthClientId: (p: string) => (!mockClients.enabled ? undefined : p === 'onedrive' ? '00000000-0000-4000-8000-00000000b0a1' : p === 'gdrive' ? GOOGLE_IOS : undefined),
}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { get expoConfig() { return mockExpoConfig; } } }));

// eslint-disable-next-line import/first -- after the mocks
import { OAUTH_CANCELLED_TEXT, OAUTH_EXPIRED_TEXT } from '@/core/sync/oauth';
// eslint-disable-next-line import/first
import { appRedirectUri, beginSignIn, signInAvailable } from '@/platform/sync/oauth';
// eslint-disable-next-line import/first
import OAuthRedirectScreen from '@/app/oauthredirect';
// eslint-disable-next-line import/first
import { DEFAULT_OAUTH_RETURN_DEPS, goBackTo, OAuthReturn, type OAuthReturnDeps } from '@/ui/settings/OAuthReturn';

const SPEC: OAuthConnection = { provider: 'onedrive', accountId: 't.o', account: 'anna@outlook.com', folder: '', refreshToken: 'r', accessToken: 'a', accessExpiresAt: 1, signedInAt: 1 };

function deps(over: Partial<OAuthReturnDeps>): OAuthReturnDeps {
  return { ...DEFAULT_OAUTH_RETURN_DEPS, back: jest.fn(), ready: async () => undefined, native: false, close: jest.fn(), ...over };
}

describe('route /oauth (web)', () => {
  beforeEach(() => {
    mockStore.connect.mockClear();
    mockStore.renew.mockClear();
    mockRouter.replace.mockClear();
    mockRouter.back.mockClear();
    mockHolds.held = 0;
    mockHolds.released = 0;
  });

  it('success: connect (only there), back to the route of the sign-in as soon as it is kept; the runs held meanwhile', async () => {
    const d = deps({ complete: async () => ({ kind: 'spec', spec: SPEC, purpose: 'connect', returnTo: '/settings' }) });
    await render(<OAuthReturn deps={d} />);
    expect(mockStore.connect).toHaveBeenCalledWith(SPEC, { onConnected: expect.any(Function) });
    expect(mockStore.renew).not.toHaveBeenCalled();
    expect(d.back).toHaveBeenCalledWith('/settings');
    expect(mockHolds).toEqual({ held: 1, released: 1 });
  });

  it('a renewal goes through syncStore.renew', async () => {
    const d = deps({ complete: async () => ({ kind: 'spec', spec: SPEC, purpose: 'renew', returnTo: '/sync' }) });
    await render(<OAuthReturn deps={d} />);
    expect(mockStore.renew).toHaveBeenCalledWith(SPEC, { onConnected: expect.any(Function) });
    expect(mockStore.connect).not.toHaveBeenCalled();
    expect(d.back).toHaveBeenCalledWith('/sync');
  });

  it('cancel, foreign state and an expired entry: the message with the way back to „Sync & Geräte“ (also from the board, R13-S3A-B7); nothing connected', async () => {
    for (const [message, returnTo] of [
      [OAUTH_CANCELLED_TEXT, '/sync'],
      [OAUTH_EXPIRED_TEXT, '/'],
    ] as const) {
      const d = deps({ complete: async () => ({ kind: 'error', message, returnTo }) });
      const view = await render(<OAuthReturn deps={d} />);
      expect(await screen.findByTestId('oauth-error')).toHaveTextContent(message);
      expect(mockStore.connect).not.toHaveBeenCalled();
      expect(d.back).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByRole('button', { name: 'Zurück zu Sync & Geräte' }));
      expect(d.back).toHaveBeenCalledWith('/sync');
      await view.unmount();
    }
    expect(mockHolds.held).toBe(mockHolds.released);
  });

  it('connect fails (the check at the provider): its message stays; on to the provider once more: the spinner stays', async () => {
    mockStore.connect.mockImplementationOnce(async () => ({ kind: 'failed', message: 'Die Anmeldung bei OneDrive ist abgelaufen oder ungültig. Bitte die Verbindung erneuern.' }));
    const d = deps({ complete: async () => ({ kind: 'spec', spec: SPEC, purpose: 'connect', returnTo: '/sync' }) });
    const view = await render(<OAuthReturn deps={d} />);
    expect(await screen.findByTestId('oauth-error')).toHaveTextContent(/abgelaufen oder ungültig/);
    expect(d.back).not.toHaveBeenCalled();
    await view.unmount();
    const r = deps({ complete: async () => ({ kind: 'redirecting' }) });
    await render(<OAuthReturn deps={r} />);
    expect(screen.getByText('Anmeldung wird abgeschlossen …')).toBeOnTheScreen();
    expect(r.back).not.toHaveBeenCalled();
  });

  it('the way back only to internal routes: a view, the settings, else „Sync & Geräte“', () => {
    goBackTo('/settings');
    goBackTo('//evil.example');
    goBackTo('/irgendwas');
    expect(mockRouter.replace.mock.calls.map((c) => c[0])).toEqual(['/settings', '/sync', '/sync']);
  });

  it('natively (Android deep link) the route closes without effect', async () => {
    const complete = jest.fn(async () => ({ kind: 'redirecting' as const }));
    const close = jest.fn();
    await render(<OAuthReturn deps={deps({ native: true, complete, close })} />);
    expect(close).toHaveBeenCalledTimes(1);
    expect(complete).not.toHaveBeenCalled();
    expect(mockHolds.held).toBe(0);
    // the default close: back where the person was, else „Sync & Geräte“
    mockRouter.canGoBack.mockReturnValueOnce(true);
    DEFAULT_OAUTH_RETURN_DEPS.close();
    DEFAULT_OAUTH_RETURN_DEPS.close();
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenLastCalledWith('/sync');
  });

  it('R13-S3B-B1: the own return of Google in the app (/oauthredirect, Android deep link) closes without effect as well', async () => {
    await render(<OAuthRedirectScreen />);
    expect(mockRouter.replace).toHaveBeenLastCalledWith('/sync');
    expect(mockHolds.held).toBe(0);
    expect(screen.queryByText('Diese Seite gibt es nicht.')).toBeNull();
  });
});

describe('sign-in in the app (A6, expo-web-browser)', () => {
  // the stand-in of the Microsoft sign-in behind the platform's fetch
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { FakeMicrosoftLogin } = require('../fakes/oauthFake') as typeof import('../fakes/oauthFake');
  const ms = new FakeMicrosoftLogin();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { FakeGoogleLogin } = require('../fakes/gdriveFake') as typeof import('../fakes/gdriveFake');
  const gl = new FakeGoogleLogin();

  beforeEach(() => {
    mockBrowser.calls = [];
    mockClients.enabled = true;
    globalThis.fetch = (async (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => {
      const r = (url.includes('google') ? gl : ms).handle({ method: init.method, url, headers: init.headers, body: init.body });
      return { status: r.status, headers: { get: (h: string) => r.headers[h.toLowerCase()] ?? null }, text: async () => r.body };
    }) as unknown as typeof fetch;
  });

  it('success: the sheet with the core address and app://oauth; the code exchanged; the connection comes back (no 24-h time natively)', async () => {
    let opened = '';
    mockBrowser.result = { type: 'success' };
    const result = mockBrowser.result;
    // the sheet signs in at the stand-in and comes back with its redirect
    Object.defineProperty(mockBrowser, 'result', {
      configurable: true,
      get: () => {
        opened = mockBrowser.calls.at(-1)![0];
        const back = ms.handle({ method: 'GET', url: opened, headers: {} });
        return { ...result, url: back.headers.location };
      },
    });
    const r = await act(async () => beginSignIn('onedrive', 'connect', '/sync'));
    expect(mockBrowser.calls).toHaveLength(1);
    expect(mockBrowser.calls[0][1]).toBe('app://oauth');
    const url = new URL(opened);
    expect(url.searchParams.get('redirect_uri')).toBe('app://oauth');
    expect(url.searchParams.get('response_mode')).toBeNull(); // the fragment only in the browser
    expect(r).toMatchObject({ kind: 'spec', purpose: 'connect', returnTo: '/sync', spec: { provider: 'onedrive', account: 'anna@outlook.com' } });
    if (r.kind === 'spec') expect(r.spec.signedInAt).toBeUndefined();
    Object.defineProperty(mockBrowser, 'result', { configurable: true, writable: true, value: { type: 'cancel' } });
  });

  it('r13-sn1: the return follows the first scheme of app.json (shoji://oauth after RV0, never a literal); without a scheme no sheet', async () => {
    expect([appRedirectUri(['boardy']), appRedirectUri(['shoji', 'at.robinkarner.shoji']), appRedirectUri([])]).toEqual(['boardy://oauth', 'shoji://oauth', undefined]);
    mockExpoConfig.scheme = ['shoji', 'at.robinkarner.shoji'];
    mockBrowser.result = { type: 'cancel' };
    expect(signInAvailable('onedrive')).toBe(true);
    await beginSignIn('onedrive', 'connect', '/sync');
    expect(mockBrowser.calls[0][1]).toBe('shoji://oauth');
    expect(new URL(mockBrowser.calls[0][0]).searchParams.get('redirect_uri')).toBe('shoji://oauth');
    // no scheme (a build without one): nothing could come back – not switched on, no sheet
    mockExpoConfig.scheme = undefined;
    expect(signInAvailable('onedrive')).toBe(false);
    expect(await beginSignIn('onedrive', 'connect', '/sync')).toEqual({ kind: 'failed', message: 'OneDrive ist in dieser Version noch nicht freigeschaltet.' });
    expect(mockBrowser.calls).toHaveLength(1);
    mockExpoConfig.scheme = 'app';
  });

  it('cancel and dismiss change nothing („Anmeldung abgebrochen.“); a cancel at the provider too; not switched on: no sheet', async () => {
    for (const type of ['cancel', 'dismiss']) {
      mockBrowser.result = { type };
      expect(await beginSignIn('onedrive', 'connect', '/sync')).toEqual({ kind: 'cancelled', message: OAUTH_CANCELLED_TEXT });
    }
    mockBrowser.result = { type: 'success', url: 'app://oauth?error=access_denied&state=x' };
    expect(await beginSignIn('onedrive', 'renew', '/sync')).toMatchObject({ kind: 'failed', message: OAUTH_EXPIRED_TEXT }); // foreign state
    mockClients.enabled = false;
    const calls = mockBrowser.calls.length;
    expect(await beginSignIn('onedrive', 'connect', '/sync')).toEqual({ kind: 'failed', message: 'OneDrive ist in dieser Version noch nicht freigeschaltet.' });
    expect(mockBrowser.calls.length).toBe(calls);
  });

  it('Google (r13-s3b, S3-E5): without its scheme in the app not switched on – no sheet; with it the reversed client id as return, code with PKCE at the iOS client', async () => {
    mockExpoConfig.scheme = 'app';
    expect(signInAvailable('gdrive')).toBe(false);
    expect(await beginSignIn('gdrive', 'connect', '/sync')).toEqual({ kind: 'failed', message: 'Google Drive ist in dieser Version noch nicht freigeschaltet.' });
    expect(mockBrowser.calls).toEqual([]);
    // Robin's word: the second scheme in app.json
    const scheme = 'com.googleusercontent.apps.123456789012-b0a1testiosclient';
    mockExpoConfig.scheme = ['app', scheme];
    expect(signInAvailable('gdrive')).toBe(true);
    let opened = '';
    Object.defineProperty(mockBrowser, 'result', {
      configurable: true,
      get: () => {
        opened = mockBrowser.calls.at(-1)![0];
        return { type: 'success', url: gl.handle({ method: 'GET', url: opened, headers: {} }).headers.location };
      },
    });
    const r = await act(async () => beginSignIn('gdrive', 'connect', '/sync'));
    expect(mockBrowser.calls[0][1]).toBe(`${scheme}:/oauthredirect`);
    const url = new URL(opened);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe(`${scheme}:/oauthredirect`);
    expect(r).toMatchObject({ kind: 'spec', spec: { provider: 'gdrive', accountId: gl.account.sub, account: gl.account.email } });
    if (r.kind === 'spec') expect(r.spec.refreshToken).toBeTruthy();
    Object.defineProperty(mockBrowser, 'result', { configurable: true, writable: true, value: { type: 'cancel' } });
    mockExpoConfig.scheme = 'app';
  });
});
