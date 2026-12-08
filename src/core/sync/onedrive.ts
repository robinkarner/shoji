// OneDrive as a sync location (r13-s3a A8; SNC-13, SNC-33, SNC-34): Microsoft Graph v1.0, the app folder `Apps/<app name>`
// (`/me/drive/special/approot`, scope Files.ReadWrite.AppFolder; S3-E6), paths as everywhere (manifest.json, devices/, log/,
// snapshot/, assets/<xx>/). The access token comes from the token source on every request (a 401 asks it once for a newer one).
// - Listing `approot:/<folder>:/children` with $select, pages over @odata.nextLink; version tag = eTag.
// - Reading: the metadata first (same eTag as known → „unchanged“ without a download), then @microsoft.graph.downloadUrl
//   without Authorization (a pre-authorised address).
// - Writing: `overwrite` as a simple PUT `:/content` (documented without conditions). `ifVersion` and `ifNew` over an upload
//   session: createUploadSession with conflictBehavior `replace` and If-Match <eTag> (412 → conflict) resp. `fail` (409
//   nameAlreadyExists, also only at the last piece → conflict); then one PUT of the whole file to the uploadUrl, without
//   Authorization (else 401), with Content-Range (one piece up to 60 MiB). An empty file (the own log after compaction) goes
//   as a simple PUT after a check of the current eTag (not atomic – only this device writes its files; a second tab is the
//   version conflict of S2), with If-Match resp. conflictBehavior=fail on the PUT in case Graph honours them (not verified).
// - Deleting: DELETE (missing = no error). The check before connecting reads approot (which creates the folder; its name goes
//   into the display) and lists it.
// - Changes (A10): `delta` on approot – the start with token=latest, then the @odata.deltaLink, pages over @odata.nextLink; only
//   files count. delta names no path (not verified): the paths come from a map id → path filled by listings, reads and own
//   writes; an unknown id is a change without a path. A link to another host is never followed (the access token goes with it).
// Errors (G3): 401 auth, 507/quotaLimitReached quota, 429/503 rate-limit with Retry-After, 423 and a locked or frozen account
// forbidden („Konto oder Datei gesperrt“), a failed fetch always offline (never cors).

import { isPlainObject } from './canonical';
import {
  type ChangeBatch,
  type ChangeEntry,
  drain,
  encodePath,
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
import { bearerClient, type TokenSource } from './oauth';
import { utf8Encode } from './sha256';

export const GRAPH_API = 'https://graph.microsoft.com/v1.0';
export const ONEDRIVE_APPROOT = `${GRAPH_API}/me/drive/special/approot`;
export const ONEDRIVE_LABEL = 'OneDrive';
/** One upload request carries at most this much (Graph: below 60 MiB per request). */
export const ONEDRIVE_UPLOAD_MAX_BYTES = 60 * 1024 * 1024 - 1;

const LIST_SELECT = '$select=id,name,eTag,size,file,folder';
const DELTA_START = `${ONEDRIVE_APPROOT}/delta?token=latest`;
const LOCKED_DETAIL = 'Konto oder Datei gesperrt';

/** What the check before connecting found: who and where (S3-E11: connect takes it into the connection). */
export interface VerifiedPlace {
  accountId: string;
  account: string;
  /** Name of the app folder (Apps/<name>); '' where the provider names none (Dropbox). */
  location: string;
}

export interface OneDriveConfig {
  tokens: TokenSource;
  /** From the ID token of the sign-in (Graph's drive owner id is another one). */
  accountId: string;
  account: string;
}

export interface OneDriveStore extends FileStore {
  verify(): Promise<VerifiedPlace>;
  changes(token?: string): Promise<ChangeBatch>;
  readonly tokens: TokenSource;
}

const errorCode = (body: unknown): string => (isPlainObject(body) && isPlainObject(body.error) && typeof body.error.code === 'string' ? body.error.code : '');

/** The address of a path under the app folder ('' = the folder itself), with an optional segment after it („content“). */
export function onedriveItemUrl(path: string, action?: string): string {
  const p = encodePath(path);
  if (!p) return action ? `${ONEDRIVE_APPROOT}/${action}` : ONEDRIVE_APPROOT;
  return action ? `${ONEDRIVE_APPROOT}:/${p}:/${action}` : `${ONEDRIVE_APPROOT}:/${p}`;
}

const isGraphLink = (v: unknown): v is string => typeof v === 'string' && v.startsWith(`${GRAPH_API}/`);

export function onedriveStore(cfg: OneDriveConfig, http: HttpPort): OneDriveStore {
  const label = ONEDRIVE_LABEL;
  const { call, send } = bearerClient(http, cfg.tokens, label);
  /** Item id → path under the app folder (delta names no paths). */
  const paths = new Map<string, string>();
  const remember = (body: unknown, path: string) => {
    if (isPlainObject(body) && typeof body.id === 'string' && body.id) paths.set(body.id, path);
  };

  /** Any answer that is not the expected one → the error kind (Graph: { error: { code, message } }). */
  const failure = async (res: HttpResponse, notFound = 'Der App-Ordner'): Promise<FileStoreError> => {
    const code = errorCode(parseJson(await textOf(res)));
    const status = res.status;
    const wait = retryAfterMs(res.headers.get('retry-after'), http.now());
    if (status === 401) return storeError('auth', label, { status });
    if (status === 429 || status === 503) return storeError('rate-limit', label, { retryAfterMs: wait, status });
    if (status === 507 || code === 'quotaLimitReached') return storeError('quota', label, { status });
    if (status === 423 || /locked|frozen|blocked/i.test(code)) return storeError('forbidden', label, { detail: LOCKED_DETAIL, status });
    if (status === 403) return storeError('forbidden', label, { detail: code === 'accessDenied' ? undefined : LOCKED_DETAIL, status });
    if (status === 404) return storeError('not-found', label, { detail: notFound, status });
    if (status === 409 || status === 412) return storeError('conflict', label, { status });
    if (status >= 500) return storeError('server', label, { detail: String(status), retryAfterMs: wait, status });
    return storeError('invalid', label, { detail: code || `HTTP ${status}`, status });
  };

  /** The eTag of a written item (its id goes into the map). */
  const versionOf = async (res: HttpResponse, path: string): Promise<string> => {
    const body = parseJson(await res.text());
    const v = isPlainObject(body) && typeof body.eTag === 'string' ? body.eTag : undefined;
    if (!v) throw storeError('invalid', label, { detail: 'Antwort ohne eTag' });
    remember(body, path);
    return v;
  };

  /** One PUT of the whole file to an upload session (pre-authorised: no Authorization header). */
  const uploadWhole = async (uploadUrl: string, path: string, text: string): Promise<{ version: string }> => {
    const size = utf8Encode(text).length;
    if (size > ONEDRIVE_UPLOAD_MAX_BYTES) throw storeError('invalid', label, { detail: 'Datei über 60 MiB' });
    const res = await call(uploadUrl, 'PUT', { 'Content-Range': `bytes 0-${size - 1}/${size}` }, text);
    if (res.status === 200 || res.status === 201) return { version: await versionOf(res, path) };
    throw await failure(res);
  };

  /** An empty file with a condition: an upload session needs at least one byte – check the eTag, then a simple PUT. */
  const writeEmpty = async (path: string, ifVersion: string | undefined): Promise<{ version: string }> => {
    const meta = await send(onedriveItemUrl(path), 'GET');
    if (meta.status !== 200 && meta.status !== 404) throw await failure(meta);
    const body = parseJson(await textOf(meta));
    const current = meta.status === 200 && isPlainObject(body) && typeof body.eTag === 'string' ? body.eTag : undefined;
    if (ifVersion !== undefined ? current !== ifVersion : current !== undefined) throw storeError('conflict', label, { status: 412 });
    const url = `${onedriveItemUrl(path, 'content')}${ifVersion === undefined ? '?@microsoft.graph.conflictBehavior=fail' : ''}`;
    const res = await send(url, 'PUT', { 'Content-Type': 'text/plain', ...(ifVersion !== undefined ? { 'If-Match': ifVersion } : {}) }, '');
    if (res.status === 200 || res.status === 201) return { version: await versionOf(res, path) };
    throw await failure(res);
  };

  const store: OneDriveStore = {
    label,
    tokens: cfg.tokens,

    async list(dir) {
      const entries: RemoteEntry[] = [];
      let url: string | undefined = `${onedriveItemUrl(dir, 'children')}?${LIST_SELECT}`;
      let first = true;
      while (url) {
        const res = await send(url, 'GET');
        // a missing folder lists nothing
        if (res.status === 404 && first) {
          await drain(res);
          return [];
        }
        if (res.status !== 200) throw await failure(res);
        const body = parseJson(await res.text());
        if (!isPlainObject(body) || !Array.isArray(body.value)) throw storeError('invalid', label, { detail: 'Auflistung ohne Einträge' });
        for (const e of body.value) {
          if (!isPlainObject(e) || typeof e.name !== 'string') continue;
          remember(e, joinPath(dir, e.name));
          if (isPlainObject(e.folder)) entries.push({ name: `${e.name}/`, version: '', size: 0 });
          else if (isPlainObject(e.file) && typeof e.eTag === 'string') entries.push({ name: e.name, version: e.eTag, size: typeof e.size === 'number' ? e.size : 0 });
        }
        const next = body['@odata.nextLink'];
        url = isGraphLink(next) ? next : undefined;
        first = false;
      }
      entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      return entries;
    },

    async read(path, knownVersion): Promise<ReadResult> {
      const res = await send(onedriveItemUrl(path), 'GET');
      if (res.status === 404) {
        await drain(res);
        return { kind: 'missing' };
      }
      if (res.status !== 200) throw await failure(res);
      const body = parseJson(await res.text());
      if (!isPlainObject(body) || !isPlainObject(body.file) || typeof body.eTag !== 'string') throw storeError('invalid', label, { detail: `„${path}“ ist keine Datei` });
      remember(body, path);
      if (knownVersion !== undefined && knownVersion === body.eTag) return { kind: 'unchanged' };
      const download = body['@microsoft.graph.downloadUrl'];
      // the pre-authorised address carries its own permission: no Authorization header
      const dl = typeof download === 'string' && download ? await call(download, 'GET', {}) : await send(onedriveItemUrl(path, 'content'), 'GET');
      if (dl.status === 404) {
        await drain(dl);
        return { kind: 'missing' };
      }
      if (dl.status !== 200) throw await failure(dl);
      return { kind: 'file', text: await dl.text(), version: body.eTag };
    },

    async write(path, text, condition: WriteCondition) {
      if ('overwrite' in condition) {
        const res = await send(onedriveItemUrl(path, 'content'), 'PUT', { 'Content-Type': 'text/plain' }, text);
        if (res.status === 200 || res.status === 201) return { version: await versionOf(res, path) };
        throw await failure(res);
      }
      const ifVersion = 'ifVersion' in condition ? condition.ifVersion : undefined;
      if (text === '') return writeEmpty(path, ifVersion);
      const res = await send(
        onedriveItemUrl(path, 'createUploadSession'),
        'POST',
        { 'Content-Type': 'application/json', ...(ifVersion !== undefined ? { 'If-Match': ifVersion } : {}) },
        JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': ifVersion !== undefined ? 'replace' : 'fail' } }),
      );
      // the file changed or went (412, 404 with If-Match) or is there already (409 nameAlreadyExists)
      if (res.status === 412 || res.status === 409 || (res.status === 404 && ifVersion !== undefined)) {
        await drain(res);
        throw storeError('conflict', label, { status: res.status });
      }
      if (res.status !== 200) throw await failure(res);
      const session = parseJson(await res.text());
      const uploadUrl = isPlainObject(session) && typeof session.uploadUrl === 'string' ? session.uploadUrl : undefined;
      if (!uploadUrl) throw storeError('invalid', label, { detail: 'Upload-Sitzung ohne Adresse' });
      return uploadWhole(uploadUrl, path, text);
    },

    async remove(path) {
      const res = await send(onedriveItemUrl(path), 'DELETE');
      if (res.status === 204 || res.status === 200 || res.status === 404) {
        await drain(res);
        return;
      }
      throw await failure(res);
    },

    async changes(token) {
      // only a link of Graph itself carries on; anything else starts again
      const fresh = !isGraphLink(token);
      let url: string | undefined = fresh ? DELTA_START : token;
      const entries: ChangeEntry[] = [];
      while (url) {
        const res = await send(url, 'GET');
        if (res.status !== 200) throw await failure(res);
        const body = parseJson(await res.text());
        if (!isPlainObject(body) || !Array.isArray(body.value)) throw storeError('invalid', label, { detail: 'Änderungen ohne Einträge' });
        if (!fresh) {
          for (const e of body.value) {
            if (!isPlainObject(e) || typeof e.id !== 'string') continue;
            const path = paths.get(e.id);
            if (isPlainObject(e.deleted)) {
              paths.delete(e.id);
              entries.push({ ...(path ? { path } : {}), deleted: true });
            } else if (isPlainObject(e.file)) {
              entries.push({ ...(path ? { path } : {}), ...(typeof e.eTag === 'string' ? { version: e.eTag } : {}) });
            }
          }
        }
        const next = body['@odata.nextLink'];
        const done = body['@odata.deltaLink'];
        if (isGraphLink(next)) url = next;
        else if (isGraphLink(done)) return { token: done, entries };
        else url = undefined;
      }
      throw storeError('invalid', label, { detail: 'Änderungen ohne Fortsetzung' });
    },

    async verify() {
      const res = await send(ONEDRIVE_APPROOT, 'GET');
      if (res.status !== 200) throw await failure(res);
      const body = parseJson(await res.text());
      if (!isPlainObject(body) || typeof body.name !== 'string') throw storeError('invalid', label, { detail: 'App-Ordner ohne Namen' });
      await store.list('');
      return { accountId: cfg.accountId, account: cfg.account, location: body.name };
    },
  };
  return store;
}
