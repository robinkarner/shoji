// Dropbox as a sync location (r13-s3a A9; SNC-10, SNC-11, SNC-36): API v2 with „App folder“ access – the app sees only
// Apps/<app name> (S3-E6), and its paths start there (`/manifest.json`, `/log/…`; the folder itself is ''). Paths as everywhere
// (manifest.json, devices/, log/, snapshot/, assets/<xx>/); the access token comes from the token source on every request.
// - Listing `files/list_folder` and `/continue` (pages over has_more); version tag = rev; a missing folder lists nothing.
// - Reading `files/download` (metadata in the header Dropbox-API-Result); with a known version first `files/get_metadata` →
//   „unchanged“ without a download.
// - Writing `files/upload` with mode `update`+rev (ifVersion), `add` (ifNew) or `overwrite`, always `autorename: false`,
//   `mute: true`, for update and add `strict_conflict: true` (a wrong rev and a file deleted meanwhile are a conflict, SNC-36;
//   not for an overwrite, where it would turn identical contents into a conflict): 409 path/conflict → 'conflict'. Dropbox-API-Arg is header-safe JSON (characters above 0x7E as \uXXXX – an umlaut in a name would break the header).
// - Deleting `files/delete_v2` (missing = no error). The check before connecting: users/get_current_account (account id and
//   e-mail for the display) and a listing of the folder.
// - Changes (A10): `files/list_folder/get_latest_cursor` (path '', recursive) as the start, then `files/list_folder/continue`
//   until has_more is false – entries and the new cursor in one answer, never blocking; no longpoll (S3-E8).
// - Revocation (A7): auth/token/revoke with the access token – ends the refresh token too; best effort.
// Errors (G3): 401 (expired_access_token, invalid_access_token) auth after one refresh, 409 insufficient_space quota, 429 (also
// too_many_write_operations) rate-limit with Retry-After, 403 access_error forbidden („Konto oder Datei gesperrt“), a failed
// fetch always offline (never cors).

import { isPlainObject } from './canonical';
import {
  type ChangeBatch,
  type ChangeEntry,
  type FileStore,
  FileStoreError,
  type HttpPort,
  type HttpResponse,
  joinPath,
  parseJson,
  type ReadResult,
  type RemoteEntry,
  retryAfterMs,
  storeError,
  textOf,
  type WriteCondition,
} from './fileStore';
import { bearerClient, revokeAccess, type TokenSource } from './oauth';
import { DROPBOX_OAUTH } from './oauthProviders';
import type { VerifiedPlace } from './onedrive';

export const DROPBOX_API = 'https://api.dropboxapi.com/2';
export const DROPBOX_CONTENT = 'https://content.dropboxapi.com/2';
export const DROPBOX_LABEL = 'Dropbox';

const LOCKED_DETAIL = 'Konto oder Datei gesperrt';

export interface DropboxConfig {
  tokens: TokenSource;
  /** From the token answer (account_id); the check confirms it. */
  accountId: string;
  account: string;
}

export interface DropboxStore extends FileStore {
  verify(): Promise<VerifiedPlace>;
  changes(token?: string): Promise<ChangeBatch>;
  /** Ends this sign-in at Dropbox (best effort; false when it did not go through). */
  revoke(): Promise<boolean>;
  readonly tokens: TokenSource;
}

/** JSON for an HTTP header: every character above 0x7E as \uXXXX (Dropbox-API-Arg; A9). */
export function headerSafeJson(value: unknown): string {
  return JSON.stringify(value).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** A path of the sync ('' = the app folder) as Dropbox writes it: '' or „/a/b“. */
export function dropboxPath(path: string): string {
  const p = joinPath(path);
  return p ? `/${p}` : '';
}

/** Back from Dropbox's path (path_display, relative to the app folder) to the sync's. */
const syncPathOf = (v: unknown): string | undefined => (typeof v === 'string' && v.startsWith('/') ? joinPath(v) : undefined);

const summaryOf = (body: unknown, text: string): string => (isPlainObject(body) && typeof body.error_summary === 'string' ? body.error_summary : text.slice(0, 120));

export function dropboxStore(cfg: DropboxConfig, http: HttpPort): DropboxStore {
  const label = DROPBOX_LABEL;
  const { send } = bearerClient(http, cfg.tokens, label);

  /** An RPC endpoint with a JSON body. */
  const rpc = (endpoint: string, arg: unknown) => send(`${DROPBOX_API}/${endpoint}`, 'POST', { 'Content-Type': 'application/json' }, JSON.stringify(arg));

  /** The reason of a 409 answer („path/not_found/..“) and the error kind of any other answer. */
  const failure = async (res: HttpResponse): Promise<{ summary: string; error: FileStoreError }> => {
    const text = await textOf(res);
    const summary = summaryOf(parseJson(text), text);
    const status = res.status;
    const wait = retryAfterMs(res.headers.get('retry-after'), http.now());
    const kind = (): FileStoreError => {
      if (status === 401) return storeError('auth', label, { status });
      if (status === 429) return storeError('rate-limit', label, { retryAfterMs: wait, status });
      if (status === 409 && /insufficient_space/.test(summary)) return storeError('quota', label, { status });
      if (status === 409 && /(^|\/)conflict(\/|$)/.test(summary)) return storeError('conflict', label, { status });
      if (status === 409 && /not_found/.test(summary)) return storeError('not-found', label, { detail: 'Der App-Ordner', status });
      if (status === 403) return storeError('forbidden', label, { detail: LOCKED_DETAIL, status });
      if (status >= 500) return storeError('server', label, { detail: String(status), retryAfterMs: wait, status });
      return storeError('invalid', label, { detail: summary || `HTTP ${status}`, status });
    };
    return { summary, error: kind() };
  };

  const isNotFound = (status: number, summary: string) => status === 409 && /not_found/.test(summary);

  const metadataOf = async (res: HttpResponse): Promise<Record<string, unknown>> => {
    const body = parseJson(await res.text());
    if (!isPlainObject(body)) throw storeError('invalid', label, { detail: 'Antwort ohne Angaben' });
    return body;
  };

  /** list_folder resp. its continuation, page by page; `onPage` gets each page's entries. */
  const listAll = async (first: Promise<HttpResponse>, onPage: (entries: unknown[]) => void, missingIsEmpty: boolean): Promise<string | undefined> => {
    let res = await first;
    for (;;) {
      if (res.status !== 200) {
        const f = await failure(res);
        if (missingIsEmpty && isNotFound(res.status, f.summary)) return undefined;
        throw f.error;
      }
      const body = await metadataOf(res);
      if (!Array.isArray(body.entries) || typeof body.cursor !== 'string') throw storeError('invalid', label, { detail: 'Auflistung ohne Einträge' });
      onPage(body.entries);
      if (body.has_more !== true) return body.cursor;
      res = await rpc('files/list_folder/continue', { cursor: body.cursor });
    }
  };

  const store: DropboxStore = {
    label,
    tokens: cfg.tokens,

    async list(dir) {
      const entries: RemoteEntry[] = [];
      await listAll(
        rpc('files/list_folder', { path: dropboxPath(dir), recursive: false, include_deleted: false }),
        (page) => {
          for (const e of page) {
            if (!isPlainObject(e) || typeof e.name !== 'string') continue;
            if (e['.tag'] === 'folder') entries.push({ name: `${e.name}/`, version: '', size: 0 });
            else if (e['.tag'] === 'file' && typeof e.rev === 'string') entries.push({ name: e.name, version: e.rev, size: typeof e.size === 'number' ? e.size : 0 });
          }
        },
        true,
      );
      entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      return entries;
    },

    async read(path, knownVersion): Promise<ReadResult> {
      let rev: string | undefined;
      if (knownVersion !== undefined) {
        const meta = await rpc('files/get_metadata', { path: dropboxPath(path) });
        if (meta.status !== 200) {
          const f = await failure(meta);
          if (isNotFound(meta.status, f.summary)) return { kind: 'missing' };
          throw f.error;
        }
        const m = await metadataOf(meta);
        if (typeof m.rev === 'string' && m.rev === knownVersion) return { kind: 'unchanged' };
        rev = typeof m.rev === 'string' ? m.rev : undefined;
      }
      const res = await send(`${DROPBOX_CONTENT}/files/download`, 'POST', { 'Dropbox-API-Arg': headerSafeJson({ path: dropboxPath(path) }) });
      if (res.status !== 200) {
        const f = await failure(res);
        if (isNotFound(res.status, f.summary)) return { kind: 'missing' };
        throw f.error;
      }
      const result = parseJson(res.headers.get('dropbox-api-result') ?? '');
      const version = isPlainObject(result) && typeof result.rev === 'string' ? result.rev : rev;
      if (!version) throw storeError('invalid', label, { detail: 'Download ohne Version' });
      return { kind: 'file', text: await res.text(), version };
    },

    async write(path, text, condition: WriteCondition) {
      const mode = 'ifVersion' in condition ? { '.tag': 'update', update: condition.ifVersion } : 'ifNew' in condition ? { '.tag': 'add' } : { '.tag': 'overwrite' };
      // strict_conflict for update and add only: it also turns identical contents into a conflict (files.stone) – an overwrite never conflicts
      const arg = { path: dropboxPath(path), mode, autorename: false, mute: true, ...('overwrite' in condition ? {} : { strict_conflict: true }) };
      const res = await send(`${DROPBOX_CONTENT}/files/upload`, 'POST', { 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': headerSafeJson(arg) }, text);
      if (res.status !== 200) throw (await failure(res)).error;
      const m = await metadataOf(res);
      if (typeof m.rev !== 'string') throw storeError('invalid', label, { detail: 'Antwort ohne Version' });
      return { version: m.rev };
    },

    async remove(path) {
      const res = await rpc('files/delete_v2', { path: dropboxPath(path) });
      if (res.status === 200) {
        await textOf(res);
        return;
      }
      const f = await failure(res);
      if (isNotFound(res.status, f.summary)) return;
      throw f.error;
    },

    async changes(token) {
      if (!token) {
        // include_deleted: deletions come with the cursor's later answers for sure (continue follows the cursor's rules)
        const res = await rpc('files/list_folder/get_latest_cursor', { path: '', recursive: true, include_deleted: true });
        if (res.status !== 200) throw (await failure(res)).error;
        const body = await metadataOf(res);
        if (typeof body.cursor !== 'string' || !body.cursor) throw storeError('invalid', label, { detail: 'Änderungen ohne Startwert' });
        return { token: body.cursor, entries: [] };
      }
      const entries: ChangeEntry[] = [];
      const cursor = await listAll(
        rpc('files/list_folder/continue', { cursor: token }),
        (page) => {
          for (const e of page) {
            if (!isPlainObject(e)) continue;
            const path = syncPathOf(e.path_display) ?? syncPathOf(e.path_lower);
            if (e['.tag'] === 'deleted') entries.push({ ...(path ? { path } : {}), deleted: true });
            else if (e['.tag'] === 'file') entries.push({ ...(path ? { path } : {}), ...(typeof e.rev === 'string' ? { version: e.rev } : {}) });
          }
        },
        false,
      );
      if (!cursor) throw storeError('invalid', label, { detail: 'Änderungen ohne Fortsetzung' });
      return { token: cursor, entries };
    },

    async verify() {
      const res = await send(`${DROPBOX_API}/users/get_current_account`, 'POST', { 'Content-Type': 'application/json' }, 'null');
      if (res.status !== 200) throw (await failure(res)).error;
      const me = await metadataOf(res);
      const accountId = typeof me.account_id === 'string' && me.account_id ? me.account_id : cfg.accountId;
      const account = typeof me.email === 'string' && me.email ? me.email : cfg.account;
      await store.list('');
      return { accountId, account, location: '' };
    },

    async revoke() {
      const token = await cfg.tokens.access().catch(() => '');
      return revokeAccess(http, DROPBOX_OAUTH.revokeUrl, token);
    },
  };
  return store;
}
