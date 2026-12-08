// The shapes of a sign-in at an OAuth provider (r13-s3a A4, A6), shared by the browser (oauth.web.ts: redirect in the same tab)
// and the app (oauth.ts: expo-web-browser), so syncStore and the route see one interface.

import type { OAuthConnection } from '@/core/sync/connections';

export type SignInPurpose = 'connect' | 'renew';

/**
 * What starting a sign-in gave: web `started` (the page leaves for the provider) or `failed` before leaving; in the app the
 * finished sign-in (`spec`, to be connected resp. renewed) or `cancelled` (Abbrechen, Schließen) – then nothing changes.
 */
export type SignInStart =
  | { kind: 'started' }
  | { kind: 'failed'; message: string }
  | { kind: 'cancelled'; message: string }
  | { kind: 'spec'; spec: OAuthConnection; purpose: SignInPurpose; returnTo: string };

/** The return on /oauth (web): a connection to hand to connect/renew, an error with the way back, or on to another sign-in. */
export type SignInResult =
  | { kind: 'spec'; spec: OAuthConnection; purpose: SignInPurpose; returnTo: string }
  | { kind: 'error'; message: string; returnTo: string }
  | { kind: 'redirecting' };

export interface SignInOptions {
  /** Microsoft renewal after 24 h in the browser (A7): sign in without input, with the account as hint. */
  prompt?: 'none';
  loginHint?: string;
  /** Finish what is pending (writes, a run) before the page is left – like closing the tab. */
  beforeLeave?: () => Promise<void>;
}
