// Sign-in in the browser (r13-s3a A4, A7; S3-E2): a redirect in the same tab, no popup – for connecting and renewing. Before
// leaving: verifier, state, provider, purpose, return route, whether it was a sign-in without input and the time in
// sessionStorage (`boardy-oauth`, stored name S-E4), the pending writes finished (beforeLeave), then location.assign. The
// provider leads back to `<origin>/oauth` (Microsoft with the code in the fragment, Dropbox in the query; r13-s3b: Google with
// the access token itself in the fragment – the token model, no code, no verifier, B2).
// The code leaves the address before the app starts: a small script in public/index.html takes query and fragment of /oauth
// into a global and replaces the address with plain /oauth before any bundle runs – Expo Router reads its initial state from
// window.location when it starts and would otherwise write the code back into the address (R13-S3A-B1). This module takes the
// return from that global (or, as a fallback, from the address, which it then cleans too).
// The route /oauth (src/app/oauth.tsx) calls completeSignIn: state and age checked, the code exchanged, the connection built –
// saving and checking it is syncStore.connect's resp. renew's job (S3-E11). A renewal without input (prompt=none, Microsoft
// after 24 h) that comes back with one of the four errors of A1 leads on to exactly one normal sign-in.
// While a return waits, no run starts (oauthReturnPending; syncStore holds the runs).
// R13-S3A-B8: back from the provider's page without a return (the browser's „Zurück“), the entry with the verifier does not wait
// for the tab to close – it goes when the app starts on another route than /oauth and when a page of the app comes back from the
// back-forward cache (pageshow with persisted).

import { getRandomBytes } from 'expo-crypto';

import { connectionFromSignIn } from '@/core/sync/connections';
import {
  authorizeUrl,
  exchangeCode,
  OAUTH_EXPIRED_TEXT,
  type OAuthProviderId,
  oauthState,
  parseOAuthReturn,
  pkceChallenge,
  pkceVerifier,
  returnParams,
  safeReturnRoute,
  usesTokenModel,
} from '@/core/sync/oauth';
import { oauthProvider } from '@/core/sync/oauthProviders';
import { errorMessage } from '@/core/domain/errors';

import { httpPort } from './http';
import { oauthClientId } from './oauthClients';
import type { SignInOptions, SignInPurpose, SignInResult, SignInStart } from './oauthTypes';

export type { SignInOptions, SignInPurpose, SignInResult, SignInStart } from './oauthTypes';

/** sessionStorage key of a sign-in under way (stored name, S-E4). */
export const OAUTH_PENDING_KEY = 'boardy-oauth';
export const OAUTH_RETURN_PATH = '/oauth';
/** A return older than this counts as expired (A4). */
export const OAUTH_MAX_AGE_MS = 15 * 60_000;
/**
 * The global the script in public/index.html puts the return's query and fragment into (same name there; both come from one
 * build). r13-rb1 (Robin N191; R6-E4): neutral and fixed, until 1.0 `__BOARDI_OAUTH_RETURN__`; it lives one page load only.
 */
export const OAUTH_EARLY_GLOBAL = '__APP_OAUTH_RETURN__';

interface PendingSignIn {
  provider: OAuthProviderId;
  purpose: SignInPurpose;
  returnTo: string;
  state: string;
  verifier: string;
  redirectUri: string;
  at: number;
  /** A sign-in without input (prompt=none): one of the four errors of A1 leads on to a normal sign-in, once. */
  silent?: boolean;
}

/** The return's parameters, taken out of the address at the start. */
let captured: Record<string, string> | undefined;
/** The one processing of this page's return (a remount of the route gets the same result). */
let completion: Promise<SignInResult> | undefined;

/** Replaces an address with query or fragment on /oauth by plain /oauth (no code in the address bar or the history). */
export function scrubReturnAddress(): void {
  if (typeof window === 'undefined' || window.location.pathname !== OAUTH_RETURN_PATH) return;
  if (!window.location.search && !window.location.hash) return;
  window.history.replaceState(window.history.state, '', OAUTH_RETURN_PATH);
}

function captureReturn(): void {
  if (typeof window === 'undefined' || window.location.pathname !== OAUTH_RETURN_PATH) return;
  const g = globalThis as Record<string, unknown>;
  const early = g[OAUTH_EARLY_GLOBAL];
  if (typeof early === 'string' && early) {
    delete g[OAUTH_EARLY_GLOBAL];
    captured = returnParams(`${OAUTH_RETURN_PATH}${early}`);
  } else if (window.location.search || window.location.hash) {
    captured = returnParams(window.location.href);
  }
  scrubReturnAddress();
}

captureReturn();

/** A sign-in that never came back: its entry goes (the app runs on another route than /oauth). */
function forgetAbandonedSignIn(): void {
  if (typeof window === 'undefined' || window.location.pathname === OAUTH_RETURN_PATH) return;
  dropPending();
}

forgetAbandonedSignIn();
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pageshow', (e: PageTransitionEvent) => {
    if (e.persisted) forgetAbandonedSignIn();
  });
}

function readPending(): PendingSignIn | undefined {
  try {
    const raw = window.sessionStorage.getItem(OAUTH_PENDING_KEY);
    const v = raw ? (JSON.parse(raw) as Partial<PendingSignIn>) : undefined;
    if (!v || typeof v.state !== 'string' || typeof v.verifier !== 'string' || typeof v.redirectUri !== 'string' || typeof v.at !== 'number') return undefined;
    if (v.provider !== 'onedrive' && v.provider !== 'dropbox' && v.provider !== 'gdrive') return undefined;
    return {
      provider: v.provider,
      purpose: v.purpose === 'renew' ? 'renew' : 'connect',
      returnTo: safeReturnRoute(v.returnTo),
      state: v.state,
      verifier: v.verifier,
      redirectUri: v.redirectUri,
      at: v.at,
      ...(v.silent === true ? { silent: true } : {}),
    };
  } catch {
    return undefined;
  }
}

function dropPending(): void {
  try {
    window.sessionStorage.removeItem(OAUTH_PENDING_KEY);
  } catch {
    // nothing kept
  }
}

/** The provider can be connected here (built, client id of the web). */
export function signInAvailable(provider: OAuthProviderId): boolean {
  return !!oauthProvider(provider) && oauthClientId(provider) !== undefined;
}

/** A return from a provider waits to be processed (the app started on /oauth): no run may start before. */
export function oauthReturnPending(): boolean {
  if (typeof window === 'undefined' || window.location.pathname !== OAUTH_RETURN_PATH) return false;
  return captured !== undefined || readPending() !== undefined;
}

/** Where the app is now (the route a renewal comes back to). */
export function currentRoute(): string {
  return typeof window === 'undefined' ? '/sync' : safeReturnRoute(window.location.pathname);
}

/** Leaves the page for the provider's sign-in; comes back on /oauth. Fails only before leaving (not switched on, no storage). */
export async function beginSignIn(provider: OAuthProviderId, purpose: SignInPurpose, returnTo: string, options: SignInOptions = {}): Promise<SignInStart> {
  const cfg = oauthProvider(provider);
  const clientId = oauthClientId(provider);
  if (!cfg || !clientId) return { kind: 'failed', message: `${cfg?.label ?? 'Dieser Anbieter'} ist in dieser Version noch nicht freigeschaltet.` };
  // Google's token model (r13-s3b B2) has no code and so no verifier
  const verifier = usesTokenModel(cfg, 'web') ? '' : pkceVerifier(getRandomBytes);
  const state = oauthState(getRandomBytes);
  const redirectUri = `${window.location.origin}${OAUTH_RETURN_PATH}`;
  const silent = options.prompt === 'none';
  const pending: PendingSignIn = { provider, purpose, returnTo: safeReturnRoute(returnTo), state, verifier, redirectUri, at: Date.now(), ...(silent ? { silent } : {}) };
  try {
    window.sessionStorage.setItem(OAUTH_PENDING_KEY, JSON.stringify(pending));
  } catch {
    return { kind: 'failed', message: 'Die Anmeldung braucht den Sitzungsspeicher des Browsers – bitte nicht im privaten Fenster verbinden.' };
  }
  await options.beforeLeave?.().catch(() => undefined);
  completion = undefined;
  window.location.assign(authorizeUrl(cfg, 'web', { clientId, redirectUri, state, challenge: verifier ? pkceChallenge(verifier) : undefined, prompt: options.prompt, loginHint: options.loginHint }));
  return { kind: 'started' };
}

/**
 * The return on /oauth: state and age checked, the code exchanged, the connection built (account from the provider's answer).
 * The entry in sessionStorage goes at once – the verifier is used up; nothing is saved here (syncStore.connect does that).
 */
export function completeSignIn(): Promise<SignInResult> {
  completion ??= processReturn();
  return completion;
}

async function processReturn(): Promise<SignInResult> {
  scrubReturnAddress();
  const params = captured ?? {};
  captured = undefined;
  const pending = readPending();
  dropPending();
  const returnTo = pending?.returnTo ?? '/sync';
  const now = Date.now();
  if (!pending || now - pending.at > OAUTH_MAX_AGE_MS || pending.at - now > 60_000) return { kind: 'error', message: OAUTH_EXPIRED_TEXT, returnTo };
  const r = parseOAuthReturn(params, pending.state);
  if (r.kind === 'error') {
    // A7: a renewal without input that needs input leads on to exactly one normal sign-in (the new entry is not silent)
    if (r.reason === 'interaction' && pending.silent) {
      const again = await beginSignIn(pending.provider, pending.purpose, returnTo);
      return again.kind === 'started' ? { kind: 'redirecting' } : { kind: 'error', message: again.kind === 'failed' ? again.message : r.message, returnTo };
    }
    return { kind: 'error', message: r.message, returnTo };
  }
  const cfg = oauthProvider(pending.provider);
  const clientId = oauthClientId(pending.provider);
  // the code flow brings a code; Google's token model (r13-s3b B2) the access token itself – nothing to exchange
  const tokenModel = !!cfg && usesTokenModel(cfg, 'web');
  if (!cfg || !clientId || r.kind !== (tokenModel ? 'token' : 'code')) return { kind: 'error', message: 'Die Anmeldung kam in unerwarteter Form zurück.', returnTo };
  try {
    const tokens =
      r.kind === 'token'
        ? { accessToken: r.accessToken, expiresAt: now + (r.expiresIn ?? 3600) * 1000 }
        : await exchangeCode(httpPort(), cfg, { clientId, code: r.code, verifier: pending.verifier, redirectUri: pending.redirectUri });
    const built = connectionFromSignIn(cfg, tokens, { now, browser: true });
    if (typeof built === 'string') return { kind: 'error', message: built, returnTo };
    return { kind: 'spec', spec: built, purpose: pending.purpose, returnTo };
  } catch (e) {
    return { kind: 'error', message: errorMessage(e), returnTo };
  }
}
