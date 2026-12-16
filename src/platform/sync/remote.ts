// HTTP connections of this device (r13-s2 requirement 4): the connection with its credentials lies only in the key store
// (web IndexedDB KEY_DB_NAME, natively expo-secure-store; secret SECRET_CONNECTION) – never in the main database, the flags,
// an export or a backup. Every store goes through retryingStore: Retry-After or growing back-off with jitter for rate limits
// and busy servers (requirement 1).
// r13-s3a (G1, G2): an OAuth connection gets its token source here – the key store (same account only: another tab may have
// renewed), the provider's token endpoint with the client id of this platform, the clock; Microsoft in the browser with the
// refresh token's fixed lifetime from the sign-in (A7: no refresh after 24 h). In the browser the access token is saved with
// its end (S3-E7); natively it stays in memory. The store's change query (A10) and the revocation (A7) go through.

import { type ConnectionSpec, encodeConnection, type OAuthConnection, openConnection, parseConnection, tokenSetOf } from '@/core/sync/connections';
import { FileStoreError, retryingStore } from '@/core/sync/fileStore';
import { createTokenSource, refreshAccess, type TokenSource } from '@/core/sync/oauth';
import { oauthProvider } from '@/core/sync/oauthProviders';

import { describeDevice } from './device';
import { httpPort, persistStorage } from './http';
import { syncKeyStore } from './keyStore';
import { oauthClientId } from './oauthClients';
import { type RemotePort, SECRET_CONNECTION } from './types';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const load = async (): Promise<ConnectionSpec | undefined> => parseConnection(await syncKeyStore.getSecret(SECRET_CONNECTION).catch(() => undefined));
const save = (spec: ConnectionSpec) => syncKeyStore.putSecret(SECRET_CONNECTION, encodeConnection(spec, httpPort().browser === true));

/** The token source of an OAuth connection on this device. */
function tokensFor(spec: OAuthConnection): TokenSource {
  const http = httpPort();
  const cfg = oauthProvider(spec.provider);
  const sameAccount = (s: ConnectionSpec | undefined): s is OAuthConnection => s?.provider === spec.provider && s.accountId === spec.accountId;
  return createTokenSource(tokenSetOf(spec), {
    label: cfg?.label ?? spec.provider,
    refreshLifetimeMs: http.browser ? cfg?.spaRefreshLifetimeMs : undefined,
    now: () => Date.now(),
    load: async () => {
      const stored = await load();
      return sameAccount(stored) ? tokenSetOf(stored) : undefined;
    },
    // before connect saved this connection (the check), the tokens live in memory only
    save: async (next) => {
      const stored = await load();
      if (sameAccount(stored)) await save({ ...stored, ...next });
    },
    refresh: (refreshToken) => {
      const clientId = oauthClientId(spec.provider);
      if (!cfg || !clientId) throw new FileStoreError('invalid', `${cfg?.label ?? spec.provider} ist in dieser Version noch nicht freigeschaltet.`);
      return refreshAccess(http, cfg, { clientId, refreshToken });
    },
  });
}

export const remoteSync: RemotePort = {
  load,
  save,
  clear: () => syncKeyStore.removeSecret(SECRET_CONNECTION),
  open: (spec) => {
    const store = openConnection(spec, httpPort(), describeDevice().name, tokensFor);
    return { ...retryingStore(store, { sleep, random: Math.random }), verify: () => store.verify(), tokens: store.tokens, ...(store.revoke ? { revoke: () => store.revoke!() } : {}) };
  },
  persist: persistStorage,
};
