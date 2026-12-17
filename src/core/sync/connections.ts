// Connections of the sync (r13-s2 requirement 4): one connection = provider, account or address, place, credentials. This file
// checks what the person typed into a provider's form (German messages per field), says how a connection is shown (provider,
// account, place) and opens the store for it. The credentials live only in the key store (web IndexedDB KEY_DB_NAME, natively
// expo-secure-store) – never in the main database, the flags, an export or a backup; encodeConnection is what goes there.
// r13-s3a: OneDrive and Dropbox over OAuth (G1) – the connection holds provider, account id, account display, app folder and
// the tokens (refresh token; in the browser also the access token with its end, S3-E7; Microsoft in the browser the sign-in
// time, A7); the same place is the same account id. The store takes the platform's token source; its check (verify) names
// account and place, completeConnection takes them in (S3-E11). An unknown provider (a newer app) is „nicht verbunden“.
// r13-s3b: Google Drive – in the browser without a refresh token (token model, B2), the account id from the check.
// Los 1.1-W W2: „Ordner auf diesem Server“ – a WebDAV connection whose address is the path SERVER_FOLDER_PATH of the page's own
// server (relative, no login, folder SYNC_DEFAULT_DIR below it). Relative because a connection never leaves the device (key store
// only, see above): another origin has its own key store and database anyway, and the path follows the page wherever it is served
// (Pi, test server). Even an older app (1.0.10) would read it as a WebDAV connection and fetch the same path.

import { APP_NAME } from '../domain/appName';
import { isPlainObject } from './canonical';
import { type FileStore, FileStoreError, type HttpPort } from './fileStore';
import { GITHUB_LABEL, githubStore, parseGitHubRepo, parseSyncDir, SYNC_DEFAULT_DIR } from './github';
import { DROPBOX_LABEL, dropboxStore } from './dropbox';
import { GDRIVE_LABEL, gdriveStore } from './gdrive';
import type { OAuthProviderConfig, OAuthTokens, TokenSet, TokenSource } from './oauth';
import { ONEDRIVE_LABEL, onedriveStore, type VerifiedPlace } from './onedrive';
import { isSameOriginPath, parseWebDavUrl, WEBDAV_LABEL, webDavUrlHasCredentials, webdavStore } from './webdav';

/** W2: where the Pi server keeps the sync folder (scripts/webdav-ordner.mjs, DAV_PREFIX). */
export const SERVER_FOLDER_PATH = '/sync/';
/** W2: the provider's name on the page („Speicherort › Anbieter“, the list row). */
export const SERVER_FOLDER_LABEL = 'Ordner auf diesem Server';
/** W2: the store's name in its messages („Keine Verbindung zu …“, „… antwortet gerade nicht“). */
export const SERVER_FOLDER_STORE_LABEL = `${APP_NAME}-Server`;

/** W2: the connection „Ordner auf diesem Server“ – the page's own server, no login, the default sync folder below it. */
export function serverFolderConnection(): WebDavConnection {
  return { provider: 'webdav', url: SERVER_FOLDER_PATH, user: '', password: '', dir: SYNC_DEFAULT_DIR };
}

/** W2: a WebDAV connection to the page's own server (its address is a path). */
export function isServerFolder(spec: ConnectionSpec | undefined): boolean {
  return spec?.provider === 'webdav' && isSameOriginPath(spec.url);
}

/** Providers with a form (access token, app password). */
export type FormProvider = 'github' | 'webdav';
/** Providers signed in over OAuth that are built (S3a: OneDrive, Dropbox; S3b: Google Drive). */
export type OAuthProvider = 'onedrive' | 'dropbox' | 'gdrive';

const OAUTH_PROVIDER_IDS: readonly string[] = ['onedrive', 'dropbox', 'gdrive'] satisfies readonly OAuthProvider[];

/** r13-s3b (B7): where Google Drive keeps the app's files. */
export const GDRIVE_PLACE_TEXT = 'Versteckter App-Bereich in deinem Google Drive';
/** r13-s3b (B3): Google's hidden app data can be deleted in Drive itself too. */
export const GDRIVE_HIDDEN_DATA_TEXT = 'Die versteckten App-Daten löschst du bei Bedarf auch in Google Drive unter Einstellungen › Apps verwalten.';
export type SyncProvider = FormProvider | OAuthProvider;

export interface GitHubConnection {
  provider: 'github';
  owner: string;
  repo: string;
  dir: string;
  token: string;
}

export interface WebDavConnection {
  provider: 'webdav';
  url: string;
  user: string;
  password: string;
  dir: string;
}

/** A provider signed in over OAuth (r13-s3a G1, G2). */
export interface OAuthConnection extends TokenSet {
  provider: OAuthProvider;
  /** Account id (Microsoft tid.oid, Dropbox account_id): the same place is the same account. */
  accountId: string;
  /** Account display (the e-mail address). */
  account: string;
  /** Name of the app folder from the check ('' before it and at Dropbox). */
  folder: string;
}

export type ConnectionSpec = GitHubConnection | WebDavConnection | OAuthConnection;

export function isOAuthConnection(spec: ConnectionSpec | undefined): spec is OAuthConnection {
  return spec !== undefined && OAUTH_PROVIDER_IDS.includes(spec.provider);
}

/** What the page shows of a connected target (also for the folder of the File System Access API). */
export interface ConnectionInfo {
  provider: SyncProvider | 'folder';
  /** „GitHub“, „Nextcloud/WebDAV“, „Ordner“. */
  providerLabel: string;
  /** Account or address: „anna“, „anna @ cloud.example.org“; '' for a folder. */
  account: string;
  /** Place: „anna/kalender-sync › daten“, „/remote.php/dav/files/anna/daten“, the folder's name. */
  location: string;
}

/** The text of `sync.folderName` (and of the import question): provider and place in one line. */
export function connectionLabel(info: ConnectionInfo): string {
  return info.provider === 'folder' ? info.location : `${info.providerLabel} · ${info.location}`;
}

export function describeConnection(spec: ConnectionSpec): ConnectionInfo {
  if (isOAuthConnection(spec)) {
    if (spec.provider === 'gdrive') return { provider: 'gdrive', providerLabel: GDRIVE_LABEL, account: spec.account, location: GDRIVE_PLACE_TEXT };
    return spec.provider === 'onedrive'
      ? { provider: 'onedrive', providerLabel: ONEDRIVE_LABEL, account: spec.account, location: `Apps/${spec.folder || APP_NAME} in deinem OneDrive` }
      : { provider: 'dropbox', providerLabel: DROPBOX_LABEL, account: spec.account, location: 'App-Ordner in deiner Dropbox' };
  }
  if (spec.provider === 'github') {
    return { provider: 'github', providerLabel: GITHUB_LABEL, account: spec.owner, location: `${spec.owner}/${spec.repo}${spec.dir ? ` › ${spec.dir}` : ''}` };
  }
  if (isServerFolder(spec)) return { provider: 'webdav', providerLabel: SERVER_FOLDER_LABEL, account: '', location: `${spec.url}${spec.dir}`.replace(/\/+$/, '') || '/' };
  const url = /^https?:\/\/([^/]+)(.*)$/.exec(spec.url);
  // never show a login that came in with the address (R13-S2-B2; such addresses are refused since, older ones may be stored)
  const host = (url?.[1] ?? spec.url).replace(/^.*@/, '');
  const path = `${url?.[2] ?? ''}${spec.dir}`.replace(/\/+$/, '');
  return { provider: 'webdav', providerLabel: WEBDAV_LABEL, account: `${spec.user} @ ${host}`, location: path || '/' };
}

/** Same place (provider and location; OAuth: provider and account id): a new token or password keeps the base of the sync. */
export function sameConnectionPlace(a: ConnectionSpec | undefined, b: ConnectionSpec): boolean {
  if (!a || a.provider !== b.provider) return false;
  if (isOAuthConnection(a) && isOAuthConnection(b)) return a.accountId !== '' && a.accountId === b.accountId;
  const ia = describeConnection(a);
  const ib = describeConnection(b);
  return ia.account === ib.account && ia.location === ib.location;
}

/**
 * After the check before connecting (S3-E11): an OAuth connection takes account id, display and place from it and the newest
 * tokens of its source (a refresh during the check may have rotated the refresh token). Other connections stay as they are.
 */
export function completeConnection(spec: ConnectionSpec, verified: unknown, tokens?: TokenSet): ConnectionSpec {
  if (!isOAuthConnection(spec)) return spec;
  const v = isVerifiedPlace(verified) ? verified : undefined;
  return {
    ...spec,
    ...(v ? { accountId: v.accountId || spec.accountId, account: v.account || spec.account, folder: v.location } : {}),
    ...(tokens ? { refreshToken: tokens.refreshToken, accessToken: tokens.accessToken, accessExpiresAt: tokens.accessExpiresAt } : {}),
  };
}

function isVerifiedPlace(v: unknown): v is VerifiedPlace {
  return isPlainObject(v) && typeof v.accountId === 'string' && typeof v.account === 'string' && typeof v.location === 'string';
}

/**
 * The connection a sign-in gives (A4, A6): the account from the provider's answer (Microsoft: the ID token; Dropbox: account_id –
 * the e-mail follows from the check; Google: natively the ID token, in the browser the check alone), the tokens, and Microsoft in
 * the browser the sign-in time (A7). Google in the browser (token model, B2) has no refresh token. A string says what is wrong.
 */
export function connectionFromSignIn(cfg: OAuthProviderConfig, tokens: OAuthTokens, at: { now: number; browser: boolean }): OAuthConnection | string {
  const provider = cfg.id;
  if (!OAUTH_PROVIDER_IDS.includes(provider)) return `${cfg.label} ist in dieser Version noch nicht freigeschaltet.`;
  const account = cfg.accountOf?.(tokens) ?? (cfg.accountFromCheck ? { accountId: '', account: '' } : undefined);
  if (!account) return `${cfg.label} nannte kein Konto – bitte erneut verbinden.`;
  const tokenModel = at.browser && cfg.browserTokenModel === true;
  if (!tokens.refreshToken && !tokenModel) return `${cfg.label} gab keine dauerhafte Anmeldung – bitte erneut verbinden.`;
  return {
    provider,
    accountId: account.accountId,
    account: account.account,
    folder: '',
    refreshToken: tokens.refreshToken ?? '',
    accessToken: tokens.accessToken,
    accessExpiresAt: tokens.expiresAt,
    ...(at.browser && cfg.spaRefreshLifetimeMs !== undefined ? { signedInAt: at.now } : {}),
  };
}

/** The token set of an OAuth connection. */
export function tokenSetOf(spec: OAuthConnection): TokenSet {
  return {
    refreshToken: spec.refreshToken,
    ...(spec.accessToken ? { accessToken: spec.accessToken, accessExpiresAt: spec.accessExpiresAt } : {}),
    ...(spec.signedInAt !== undefined ? { signedInAt: spec.signedInAt } : {}),
  };
}

/**
 * „Verbindung erneuern“ with the same account (A5 renew): the tokens of the new sign-in (and its time) replace the old ones;
 * account id, place and everything else stay.
 */
export function renewedConnection(stored: OAuthConnection, fresh: OAuthConnection): OAuthConnection {
  const { accessToken: _a, accessExpiresAt: _e, signedInAt: _s, ...rest } = stored;
  return {
    ...rest,
    account: fresh.account || stored.account,
    folder: fresh.folder || stored.folder,
    refreshToken: fresh.refreshToken,
    ...(fresh.accessToken ? { accessToken: fresh.accessToken, accessExpiresAt: fresh.accessExpiresAt } : {}),
    ...(fresh.signedInAt !== undefined ? { signedInAt: fresh.signedInAt } : {}),
  };
}

/** Form input of a provider, as typed. */
export type ConnectionInput =
  | { provider: 'github'; repo: string; dir: string; token: string }
  | { provider: 'webdav'; url: string; user: string; password: string; dir: string };

export type ConnectionCheck = { ok: true; spec: ConnectionSpec } | { ok: false; field: string; message: string };

const DIR_MESSAGE = 'Ordnername nur mit Buchstaben a–z, Ziffern, „.“, „-“, „_“ und „/“.';

/** Checks a form before anything goes over the network; the message names what to fix. */
export function checkConnectionInput(input: ConnectionInput): ConnectionCheck {
  const dir = parseSyncDir(input.dir);
  if (input.provider === 'github') {
    const repo = parseGitHubRepo(input.repo);
    if (!repo) return { ok: false, field: 'repo', message: 'Bitte das Repo als „name/repo“ oder als Adresse von github.com angeben.' };
    const token = input.token.trim();
    if (!token) return { ok: false, field: 'token', message: 'Bitte den Zugriffsschlüssel einfügen.' };
    if (/\s/.test(token)) return { ok: false, field: 'token', message: 'Der Zugriffsschlüssel enthält Leerzeichen – bitte vollständig und ohne Umbruch einfügen.' };
    if (dir === undefined) return { ok: false, field: 'dir', message: DIR_MESSAGE };
    return { ok: true, spec: { provider: 'github', owner: repo.owner, repo: repo.repo, dir, token } };
  }
  if (webDavUrlHasCredentials(input.url)) return { ok: false, field: 'url', message: 'Benutzer und App-Passwort bitte in die eigenen Felder, nicht in die Adresse.' };
  const url = parseWebDavUrl(input.url);
  if (!url) return { ok: false, field: 'url', message: 'Bitte die WebDAV-Adresse mit https:// angeben (bei Nextcloud: Dateien › Einstellungen › WebDAV).' };
  const user = input.user.trim();
  if (!user) return { ok: false, field: 'user', message: 'Bitte den Benutzernamen angeben.' };
  if (!input.password) return { ok: false, field: 'password', message: 'Bitte das App-Passwort angeben.' };
  if (dir === undefined) return { ok: false, field: 'dir', message: DIR_MESSAGE };
  return { ok: true, spec: { provider: 'webdav', url, user, password: input.password, dir } };
}

/** The form's start values (folder SYNC_DEFAULT_DIR). */
export function emptyConnectionInput(provider: FormProvider): ConnectionInput {
  return provider === 'github' ? { provider, repo: '', dir: SYNC_DEFAULT_DIR, token: '' } : { provider, url: '', user: '', password: '', dir: SYNC_DEFAULT_DIR };
}

/**
 * A saved spec back into the form – without the secret (the person types a new one for „Verbindung erneuern“); OAuth and the
 * folder on this server (W2, nothing to type): none.
 */
export function inputOf(spec: ConnectionSpec): ConnectionInput | undefined {
  if (isOAuthConnection(spec) || isServerFolder(spec)) return undefined;
  return spec.provider === 'github'
    ? { provider: 'github', repo: `${spec.owner}/${spec.repo}`, dir: spec.dir, token: '' }
    : { provider: 'webdav', url: spec.url, user: spec.user, password: '', dir: spec.dir };
}

/**
 * Value for the key store. The access token of an OAuth connection goes with it only where `keepAccessToken` (the browser,
 * S3-E7: a reload costs no refresh); natively it stays in memory.
 */
export function encodeConnection(spec: ConnectionSpec, keepAccessToken = false): string {
  if (!isOAuthConnection(spec) || keepAccessToken) return JSON.stringify(spec);
  const { accessToken: _a, accessExpiresAt: _e, ...rest } = spec;
  return JSON.stringify(rest);
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const str = (v: unknown): v is string => typeof v === 'string';

/** Key store value → spec; undefined when it is none (then the device counts as not connected). */
export function parseConnection(text: string | undefined): ConnectionSpec | undefined {
  if (!text) return undefined;
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isPlainObject(v)) return undefined;
  if (v.provider === 'github' && str(v.owner) && str(v.repo) && str(v.dir) && str(v.token)) {
    return { provider: 'github', owner: v.owner, repo: v.repo, dir: v.dir, token: v.token };
  }
  if (v.provider === 'webdav' && str(v.url) && str(v.user) && str(v.password) && str(v.dir)) {
    return { provider: 'webdav', url: v.url, user: v.user, password: v.password, dir: v.dir };
  }
  // r13-s3a: an unknown provider (a newer app) stays „nicht verbunden“; optional fields only when well-formed
  if ((v.provider === 'onedrive' || v.provider === 'dropbox' || v.provider === 'gdrive') && str(v.accountId) && v.accountId && str(v.account) && str(v.refreshToken)) {
    const access = str(v.accessToken) && v.accessToken && num(v.accessExpiresAt) ? { accessToken: v.accessToken, accessExpiresAt: v.accessExpiresAt } : undefined;
    // r13-s3b: only Google in the browser goes without a refresh token – then its access token is the whole sign-in
    if (!v.refreshToken && (v.provider !== 'gdrive' || !access)) return undefined;
    return {
      provider: v.provider,
      accountId: v.accountId,
      account: v.account,
      folder: str(v.folder) ? v.folder : '',
      refreshToken: v.refreshToken,
      ...(access ?? {}),
      ...(num(v.signedInAt) ? { signedInAt: v.signedInAt } : {}),
    };
  }
  return undefined;
}

export interface OpenedStore extends FileStore {
  /** The check before connecting (login, place, rights); OAuth providers name account and place (VerifiedPlace). */
  verify(): Promise<unknown>;
  /** OAuth: the token source of the connection (connect saves its newest tokens). */
  readonly tokens?: TokenSource;
  /** Ends the sign-in at the provider where that goes without a secret (Dropbox); best effort, false when it did not go through. */
  revoke?(): Promise<boolean>;
}

/** The token source of an OAuth connection on this platform (key store, token endpoint, clock). */
export type TokenSourceFactory = (spec: OAuthConnection) => TokenSource;

/**
 * The store of a connection; `author` names the device in GitHub's commit messages. OAuth providers need the platform's token
 * source – without it (a build without the provider) the store refuses every request.
 */
export function openConnection(spec: ConnectionSpec, http: HttpPort, author: string, tokens?: TokenSourceFactory): OpenedStore {
  if (isOAuthConnection(spec)) {
    const label = spec.provider === 'onedrive' ? ONEDRIVE_LABEL : spec.provider === 'dropbox' ? DROPBOX_LABEL : GDRIVE_LABEL;
    if (!tokens) throw new FileStoreError('invalid', `${label} ist in dieser Version noch nicht freigeschaltet.`);
    const cfg = { tokens: tokens(spec), accountId: spec.accountId, account: spec.account };
    if (spec.provider === 'gdrive') return gdriveStore(cfg, http);
    return spec.provider === 'onedrive' ? onedriveStore(cfg, http) : dropboxStore(cfg, http);
  }
  return spec.provider === 'github'
    ? githubStore({ owner: spec.owner, repo: spec.repo, dir: spec.dir, token: spec.token, author }, http)
    : webdavStore({ url: spec.url, user: spec.user, password: spec.password, dir: spec.dir, ...(isServerFolder(spec) ? { label: SERVER_FOLDER_STORE_LABEL } : {}) }, http);
}
