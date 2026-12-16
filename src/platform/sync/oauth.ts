// Sign-in in the app (r13-s3a A6; S3-E3): same base name and exports as oauth.web.ts. The sign-in sheet is the system's
// authentication session (expo-web-browser openAuthSessionAsync – ASWebAuthenticationSession on iOS, Custom Tabs on Android)
// with the address from the core and the return `<first scheme>://oauth` (r13-sn1: `appRedirectUri` from app.json `scheme`,
// `<APP_FILE>://oauth` since RV0). `success` → the return checked
// in the core (state, error), the code exchanged, the connection built – syncStore.connect resp. renew keep it (S3-E11);
// `cancel` or `dismiss` → nothing changes, „Anmeldung abgebrochen“. Natively there is no 24-h limit and no sign-in without
// input: an ended sign-in (invalid_grant) is one normal sign-in again. Should Expo Router land on /oauth through the deep link
// (Android), the route closes without effect (OAuthReturn).
// r13-s3b (S3-E5, B1): Google natively returns to its own scheme – iOS the reversed client id, Android the package name – which
// needs a second URL scheme in app.json (Robin's word, costs a build). Until that scheme is in the app's configuration Google
// stays „noch nicht freigeschaltet“ here, even with a client id: a sign-in could not come back.

import Constants from 'expo-constants';
import { getRandomBytes } from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';

import { connectionFromSignIn } from '@/core/sync/connections';
import {
  authorizeUrl,
  exchangeCode,
  OAUTH_CANCELLED_TEXT,
  type OAuthProviderConfig,
  type OAuthProviderId,
  oauthState,
  parseOAuthReturn,
  pkceChallenge,
  pkceVerifier,
  returnParams,
  safeReturnRoute,
} from '@/core/sync/oauth';
import { oauthProvider } from '@/core/sync/oauthProviders';
import { errorMessage } from '@/core/domain/errors';

import { httpPort } from './http';
import { currentOAuthPlatform, oauthClientId } from './oauthClients';
import type { SignInOptions, SignInPurpose, SignInResult, SignInStart } from './oauthTypes';

export type { SignInOptions, SignInPurpose, SignInResult, SignInStart } from './oauthTypes';

export const OAUTH_PENDING_KEY = 'boardy-oauth';
export const OAUTH_RETURN_PATH = '/oauth';
export const OAUTH_MAX_AGE_MS = 15 * 60_000;

/** The URL schemes of this build (app.json `scheme`: one or several). */
export function appSchemes(config: { scheme?: string | string[] } | null | undefined = Constants.expoConfig): string[] {
  const s = config?.scheme;
  return Array.isArray(s) ? s : s ? [s] : [];
}

/**
 * The app's own return address (r13-sn1 requirement 3): the first scheme of this build + `://oauth` – the name follows app.json,
 * never a literal here (`<APP_FILE>://oauth` since RV0). undefined without a scheme: nothing could come back.
 */
export function appRedirectUri(schemes: readonly string[] = appSchemes()): string | undefined {
  return schemes[0] ? `${schemes[0]}://oauth` : undefined;
}

/** The return address of a provider in this app; undefined when this build cannot receive it (S3-E5: its scheme is missing). */
export function nativeRedirect(cfg: OAuthProviderConfig, clientId: string, schemes: readonly string[] = appSchemes()): string | undefined {
  if (!cfg.nativeRedirectUri) return appRedirectUri(schemes);
  const platform = currentOAuthPlatform();
  if (platform === 'web') return undefined;
  const uri = cfg.nativeRedirectUri(platform, clientId, Constants.expoConfig?.android?.package);
  return uri && schemes.includes(uri.slice(0, uri.indexOf(':'))) ? uri : undefined;
}

export function signInAvailable(provider: OAuthProviderId): boolean {
  const cfg = oauthProvider(provider);
  const clientId = oauthClientId(provider);
  return !!cfg && clientId !== undefined && nativeRedirect(cfg, clientId) !== undefined;
}

/** In the app a return never waits in the address: the sign-in finishes inside beginSignIn. */
export function oauthReturnPending(): boolean {
  return false;
}

export function scrubReturnAddress(): void {
  // nothing in an address natively
}

export function currentRoute(): string {
  return '/sync';
}

/** The whole sign-in in the app: sheet, return, exchange; the connection comes back for connect resp. renew. */
export async function beginSignIn(provider: OAuthProviderId, purpose: SignInPurpose, returnTo: string, options: SignInOptions = {}): Promise<SignInStart> {
  const cfg = oauthProvider(provider);
  const clientId = oauthClientId(provider);
  const redirectUri = cfg && clientId ? nativeRedirect(cfg, clientId) : undefined;
  if (!cfg || !clientId || !redirectUri) return { kind: 'failed', message: `${cfg?.label ?? 'Dieser Anbieter'} ist in dieser Version noch nicht freigeschaltet.` };
  const verifier = pkceVerifier(getRandomBytes);
  const state = oauthState(getRandomBytes);
  const url = authorizeUrl(cfg, currentOAuthPlatform(), { clientId, redirectUri, state, challenge: pkceChallenge(verifier), loginHint: options.loginHint });
  await options.beforeLeave?.().catch(() => undefined);
  let session: WebBrowser.WebBrowserAuthSessionResult;
  try {
    session = await WebBrowser.openAuthSessionAsync(url, redirectUri);
  } catch (e) {
    return { kind: 'failed', message: errorMessage(e) };
  }
  if (session.type !== 'success') return { kind: 'cancelled', message: OAUTH_CANCELLED_TEXT };
  const r = parseOAuthReturn(returnParams(session.url), state);
  if (r.kind === 'error') return r.reason === 'cancelled' ? { kind: 'cancelled', message: r.message } : { kind: 'failed', message: r.message };
  if (r.kind !== 'code') return { kind: 'failed', message: 'Die Anmeldung kam in unerwarteter Form zurück.' };
  try {
    const tokens = await exchangeCode(httpPort(), cfg, { clientId, code: r.code, verifier, redirectUri });
    const built = connectionFromSignIn(cfg, tokens, { now: Date.now(), browser: false });
    if (typeof built === 'string') return { kind: 'failed', message: built };
    return { kind: 'spec', spec: built, purpose, returnTo: safeReturnRoute(returnTo) };
  } catch (e) {
    return { kind: 'failed', message: errorMessage(e) };
  }
}

/** Android may land on /oauth through the deep link: the sign-in finished in beginSignIn already – nothing to do here. */
export async function completeSignIn(): Promise<SignInResult> {
  return { kind: 'error', message: '', returnTo: '/sync' };
}
