// Client ids of the OAuth providers (r13-s3a A3, G8; S3-E1): the only place they are entered, empty in the repo. Going live
// needs no code change – Robin registers the app at the provider, enters its public client id per platform here and builds
// again. There is no field for a secret: every client is public (PKCE); tests/unit/syncOAuth.test.ts („client ids (A3)“) fails on a field like
// „secret“ or a value that does not look like a public client id.
// Without the id of the running platform a provider is „noch nicht freigeschaltet“: no request, no crash. Tests switch providers
// on without touching this file: Vitest and Jest through the `override` parameter, Playwright through the global
// OAUTH_TEST_CLIENTS_GLOBAL (page.addInitScript), which is read in development builds only (__DEV__: the test build on 8087),
// never in the checked version.

import { Platform } from 'react-native';

import type { OAuthPlatform, OAuthProviderId } from '@/core/sync/oauth';
import { type OAuthClientTable, resolveClientId } from '@/core/sync/oauthProviders';

export const OAUTH_CLIENT_IDS: OAuthClientTable = {
  onedrive: { web: '', ios: '', android: '' },
  dropbox: { web: '', ios: '', android: '' },
  gdrive: { web: '', ios: '', android: '' },
};

/** Name of the global a Playwright spec sets to switch providers on (development builds only). */
export const OAUTH_TEST_CLIENTS_GLOBAL = '__APP_OAUTH_TEST_CLIENTS__';

const isDev = (): boolean => typeof __DEV__ !== 'undefined' && __DEV__;

/** The test switch of a development build; undefined in the checked version. */
function testOverride(): OAuthClientTable | undefined {
  if (!isDev()) return undefined;
  const v = (globalThis as Record<string, unknown>)[OAUTH_TEST_CLIENTS_GLOBAL];
  return v && typeof v === 'object' ? (v as OAuthClientTable) : undefined;
}

export function currentOAuthPlatform(): OAuthPlatform {
  return Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';
}

/** The client id of a provider on this platform; undefined = „noch nicht freigeschaltet“. */
export function oauthClientId(provider: OAuthProviderId, override: OAuthClientTable | undefined = testOverride()): string | undefined {
  return resolveClientId(OAUTH_CLIENT_IDS, provider, currentOAuthPlatform(), override);
}
