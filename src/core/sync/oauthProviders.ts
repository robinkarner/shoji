// The OAuth providers of the sync (r13-s3a A2, r13-s3b B1): addresses, the smallest rights, the parameters per platform. Only what
// is built stands here – a provider without an entry is „noch nicht freigeschaltet“ on every platform. Client ids are not here:
// src/platform/sync/oauthClients.ts (A3, empty in the repo).
// - OneDrive (Microsoft identity platform v2.0, `common` = private and work/school accounts): `Files.ReadWrite.AppFolder` (only
//   Apps/<app name>), `offline_access` (refresh token), `openid profile` (ID token: account id and display). In the browser the
//   redirect type `spa`: the code comes in the fragment (response_mode=fragment), the token endpoint answers with CORS and the
//   refresh token lives 24 h from the sign-in, also after rotation (SNC-33). In the app a public client (SNC-34).
// - Dropbox (API v2, „App folder“): `token_access_type=offline` gives a refresh token that does not end by itself (SNC-11,
//   SNC-36); the code comes in the query on every platform; the token answer names `account_id`, the e-mail comes from the check
//   (users/get_current_account). Revocation without a secret over auth/token/revoke.
// - Google Drive (r13-s3b B1; SNC-04, SNC-09, SNC-31): `drive.appdata` (the hidden app data folder, never `drive`) and `openid
//   email`. In the browser without a service the token model (S3-E4): `response_type=token` with include_granted_scopes, the
//   access token for about an hour in the fragment, no refresh token – „Verbindung erneuern“ is one sign-in with login_hint.
//   In the app the code flow with PKCE over the iOS resp. Android client and its own return (S3-E5); revocation at
//   oauth2.googleapis.com/revoke.
// R13-S3B-B3: the revocation address of each provider stands only here (revokeUrl); the stores read it from these entries and
// decide only the form (Dropbox: bearer header, Google: form body).

import { dropboxAccount, googleAccount, microsoftAccount, type OAuthPlatform, type OAuthProviderConfig, type OAuthProviderId } from './oauth';

const MICROSOFT_SCOPE = 'Files.ReadWrite.AppFolder offline_access openid profile';

/** Microsoft spa: the refresh token's fixed lifetime from the sign-in (SNC-33). */
export const MICROSOFT_SPA_REFRESH_LIFETIME_MS = 24 * 60 * 60 * 1000;

export const ONEDRIVE_OAUTH: OAuthProviderConfig = {
  id: 'onedrive',
  label: 'OneDrive',
  authorizeUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
  tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
  scope: MICROSOFT_SCOPE,
  authorizeParams: (platform): Record<string, string> => (platform === 'web' ? { response_mode: 'fragment' } : {}),
  refreshScope: MICROSOFT_SCOPE,
  accountOf: microsoftAccount,
  spaRefreshLifetimeMs: MICROSOFT_SPA_REFRESH_LIFETIME_MS,
};

export const DROPBOX_OAUTH: OAuthProviderConfig = {
  id: 'dropbox',
  label: 'Dropbox',
  authorizeUrl: 'https://www.dropbox.com/oauth2/authorize',
  tokenUrl: 'https://api.dropboxapi.com/oauth2/token',
  scope: 'account_info.read files.metadata.read files.content.read files.content.write',
  authorizeParams: (): Record<string, string> => ({ token_access_type: 'offline' }),
  accountOf: dropboxAccount,
  revokeUrl: 'https://api.dropboxapi.com/2/auth/token/revoke',
};

/** Google's iOS return: the client id reversed as scheme (`123-abc.apps.googleusercontent.com` → `com.googleusercontent.apps.123-abc`). */
export function reversedClientId(clientId: string): string {
  return clientId.split('.').reverse().join('.');
}

export const GDRIVE_OAUTH: OAuthProviderConfig = {
  id: 'gdrive',
  label: 'Google Drive',
  authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenUrl: 'https://oauth2.googleapis.com/token',
  // drive.appdata only (never `drive`, SNC-04); openid email: the account where `about` names none (B4)
  scope: 'https://www.googleapis.com/auth/drive.appdata openid email',
  authorizeParams: (platform): Record<string, string> => (platform === 'web' ? { include_granted_scopes: 'true' } : {}),
  accountOf: googleAccount,
  accountFromCheck: true,
  browserTokenModel: true,
  renewWithHint: true,
  revokeUrl: 'https://oauth2.googleapis.com/revoke',
  // S3-E5: needs a second URL scheme in app.json (Robin's word); the path is free for custom schemes (not verified)
  nativeRedirectUri: (platform, clientId, androidPackage) => (platform === 'ios' ? `${reversedClientId(clientId)}:/oauthredirect` : androidPackage ? `${androidPackage}:/oauthredirect` : undefined),
};

/** The providers built in this version. */
export const OAUTH_PROVIDERS: Partial<Record<OAuthProviderId, OAuthProviderConfig>> = {
  onedrive: ONEDRIVE_OAUTH,
  dropbox: DROPBOX_OAUTH,
  gdrive: GDRIVE_OAUTH,
};

export function oauthProvider(id: OAuthProviderId): OAuthProviderConfig | undefined {
  return OAUTH_PROVIDERS[id];
}

/** The public client ids of one provider (A3) – no field for a secret: every client here is public (PKCE). */
export interface OAuthClientIds {
  web?: string;
  ios?: string;
  android?: string;
}

export type OAuthClientTable = Partial<Record<OAuthProviderId, OAuthClientIds>>;

/**
 * The client id of a built provider on a platform; undefined = „noch nicht freigeschaltet“ (no request goes out). `override`
 * is the switch of tests (Vitest and Jest as a parameter, Playwright through a global read only in development builds).
 */
export function resolveClientId(table: OAuthClientTable, id: OAuthProviderId, platform: OAuthPlatform, override?: OAuthClientTable): string | undefined {
  if (!OAUTH_PROVIDERS[id]) return undefined;
  const v = override?.[id]?.[platform] ?? table[id]?.[platform];
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

/** The shape of a public client id per provider – a test fails on anything else (a secret pasted by mistake). */
export const PUBLIC_CLIENT_ID_RE: Record<OAuthProviderId, RegExp> = {
  // Entra application (client) id: a GUID
  onedrive: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  // Dropbox app key
  dropbox: /^[a-z0-9]{15}$/,
  // Google OAuth client id
  gdrive: /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/,
};
