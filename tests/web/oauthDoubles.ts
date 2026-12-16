// Stand-ins of the OAuth providers for the browser specs (r13-s3a A14, G5): the Microsoft sign-in and Dropbox's
// (tests/fakes/oauthFake.ts), OneDrive (tests/fakes/onedriveFake.ts), Dropbox (tests/fakes/dropboxFake.ts) and – r13-s3b –
// Google's sign-in and Drive (tests/fakes/gdriveFake.ts) behind one route
// for the whole browser context, plus the net guard – any request that neither goes to the test origin nor is answered by a
// stand-in is aborted and noted in `blocked` (the spec fails on it): no test ever reaches a real provider. The hosts of the
// stand-ins are listed here and nowhere else. The init hook switches providers on through the global the app reads in
// development builds only (src/platform/sync/oauthClients.ts).

import type { BrowserContext } from '@playwright/test';

import { FakeDropbox } from '../fakes/dropboxFake';
import { FakeGoogleDrive, FakeGoogleLogin, TEST_GOOGLE_WEB_CLIENT_ID } from '../fakes/gdriveFake';
import type { FakeRequest, FakeResponse } from '../fakes/githubFake';
import { FakeDropboxLogin, FakeMicrosoftLogin, TEST_DROPBOX_CLIENT_ID, TEST_MS_CLIENT_ID } from '../fakes/oauthFake';
import { FakeOneDrive } from '../fakes/onedriveFake';

/** Same name as OAUTH_TEST_CLIENTS_GLOBAL in src/platform/sync/oauthClients.ts (that file imports react-native). */
export const OAUTH_TEST_CLIENTS_GLOBAL = '__APP_OAUTH_TEST_CLIENTS__';

/** Hosts answered by a stand-in (G5). */
export const DOUBLE_HOSTS = [
  'login.microsoftonline.com',
  'graph.microsoft.com',
  'my.microsoftpersonalcontent.com',
  'www.dropbox.com',
  'api.dropboxapi.com',
  'content.dropboxapi.com',
  // r13-s3b: Google sign-in, token endpoint and revocation, Drive (API and upload), OpenID Connect userinfo
  'accounts.google.com',
  'oauth2.googleapis.com',
  'www.googleapis.com',
  'openidconnect.googleapis.com',
] as const;

export interface Doubles {
  ms: FakeMicrosoftLogin;
  onedrive: FakeOneDrive;
  dbxLogin: FakeDropboxLogin;
  dropbox: FakeDropbox;
  gLogin: FakeGoogleLogin;
  gdrive: FakeGoogleDrive;
  /** Requests the net guard stopped (must stay empty). */
  blocked: string[];
}

export function createDoubles(): Doubles {
  const ms = new FakeMicrosoftLogin();
  const dbxLogin = new FakeDropboxLogin();
  const gLogin = new FakeGoogleLogin();
  return { ms, onedrive: new FakeOneDrive(ms), dbxLogin, dropbox: new FakeDropbox(dbxLogin), gLogin, gdrive: new FakeGoogleDrive(gLogin), blocked: [] };
}

/** Which stand-in answers a request (by host; Dropbox's token endpoint lives on its API host). */
export function answerDouble(d: Pick<Doubles, 'ms' | 'onedrive' | 'dbxLogin' | 'dropbox' | 'gLogin' | 'gdrive'>, req: FakeRequest): FakeResponse {
  const url = new URL(req.url);
  switch (url.host) {
    case 'login.microsoftonline.com':
      return d.ms.handle(req);
    case 'www.dropbox.com':
      return d.dbxLogin.handle(req);
    case 'api.dropboxapi.com':
      return url.pathname.startsWith('/oauth2/') ? d.dbxLogin.handle(req) : d.dropbox.handle(req);
    case 'content.dropboxapi.com':
      return d.dropbox.handle(req);
    case 'accounts.google.com':
    case 'oauth2.googleapis.com':
      return d.gLogin.handle(req);
    case 'www.googleapis.com':
    case 'openidconnect.googleapis.com':
      return d.gdrive.handle(req);
    default:
      return d.onedrive.handle(req);
  }
}

const isDoubleHost = (host: string) => (DOUBLE_HOSTS as readonly string[]).includes(host);

/** The stand-ins and the net guard for one context; `origin` is the test build's (baseURL). */
export async function routeDoubles(context: BrowserContext, d: Doubles, origin: string): Promise<void> {
  const own = new URL(origin).origin;
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === own) return route.fallback();
    if (!isDoubleHost(url.host)) {
      d.blocked.push(`${req.method()} ${url.origin}${url.pathname}`);
      return route.abort('blockedbyclient');
    }
    const r = answerDouble(d, { method: req.method(), url: req.url(), headers: req.headers(), body: req.postData() ?? undefined });
    await route.fulfill({ status: r.status, headers: r.headers, body: r.body });
  });
}

/** The client ids the specs switch providers on with. */
export const TEST_CLIENTS = {
  onedrive: { web: TEST_MS_CLIENT_ID },
  dropbox: { web: TEST_DROPBOX_CLIENT_ID },
  gdrive: { web: TEST_GOOGLE_WEB_CLIENT_ID },
};

/** Switches providers on in this context (development builds read the global; the checked version never does). */
export async function enableProviders(context: BrowserContext, table: Record<string, { web?: string }> = TEST_CLIENTS): Promise<void> {
  await context.addInitScript(({ name, value }) => {
    (globalThis as Record<string, unknown>)[name] = value;
  }, { name: OAUTH_TEST_CLIENTS_GLOBAL, value: table });
}

/** Chrome's network lines for expected answers of a stand-in (401 of an ended token, 404/409 of a missing folder) are no app errors. */
export function isDoubleNetworkLine(text: string, url: string): boolean {
  if (!/^Failed to load resource/.test(text)) return false;
  try {
    return isDoubleHost(new URL(url).host);
  } catch {
    return false;
  }
}
