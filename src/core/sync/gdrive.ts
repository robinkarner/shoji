// Google Drive as a sync location (r13-s3b B4–B6; SNC-04, SNC-07, SNC-08, SNC-31, SNC-50 ff.): Drive API v3, the hidden app
// data folder (`spaces=appDataFolder`, scope drive.appdata; S3-E6). The folder is flat: a file's name is its whole path
// („log/<id>.jsonl“, „assets/ab/<name>.json“); listings put the folders together from the names. The access token comes from the
// token source on every request (a 401 asks it once for a newer one).
// - Listing: list('') loads the full listing (pages of 1,000); list(dir) uses the last one while it is at most 10 s old, else it
//   loads again; own writes and deletions keep it current. One listing answers each folder once: a run lists each folder once,
//   so a second question about the same folder is the next run and loads again (it sees what other devices wrote meanwhile). Same name twice: the oldest file (createdTime, then id) holds the
//   name, every other one shows as an extra file „<name> (dup-<6 characters of its id>)<ext>“, like a cloud client's conflict
//   copy – the engine reads extra log files, „Cloud-Daten löschen“ removes them.
// - Version tag = `<id>@<version>`: Drive's `version` counts per file, and a file created again under the same name counts from
//   the start – only with its id the tag says „this content“ (the transport's cache trusts it).
// - Reading: the metadata first (same version as known → „unchanged“ without a download), then `alt=media`. A 404 on an id is
//   „missing“; the id is forgotten and the name looked up once more (another device may have made the file again).
// - Writing: Drive v3 has no conditional write (SNC-50, not verified) – this store builds it: `ifVersion` reads the version right
//   before the upload; `ifNew` looks the name up fresh, creates, looks the name up again, and when an older file of that name
//   exists it deletes its own and throws 'conflict' (createFile is false; S1 joins the valid workspace). `overwrite` updates the
//   file of the name or creates it. The window left: two creations whose lookups both miss the other (Nachweis r13-s3b).
// - Uploads: multipart up to 5 MB, above that resumable in one piece.
// - Deleting: DELETE by id (missing = no error). The check before connecting: `about` with `user` (display emailAddress,
//   account id permissionId); without a user there (not verified for drive.appdata) the account of the sign-in (natively the
//   ID token) or, in the browser, `userinfo` (scope openid email).
// - Changes (A10, B6): `changes/startPageToken` as the start, then `changes` with spaces=appDataFolder, pages over nextPageToken;
//   the new token is newStartPageToken of the last page; paths from the map id → path, else the file's name; removals count.
// - Revocation (B3): oauth2.googleapis.com/revoke with the token in the body (revokeByForm) – best effort.
// Errors (G3): 401 auth, 403 storageQuotaExceeded quota, 429 and 403 userRateLimitExceeded/rateLimitExceeded rate-limit with
// Retry-After, other 403 forbidden („Konto oder Datei gesperrt“), a failed fetch always offline (never cors).

import { isPlainObject } from './canonical';
import {
  type ChangeBatch,
  type ChangeEntry,
  drain,
  type FileStore,
  FileStoreError,
  type HttpPort,
  type HttpResponse,
  parseJson,
  type ReadResult,
  type RemoteEntry,
  retryAfterMs,
  storeError,
  textOf,
  type WriteCondition,
} from './fileStore';
import { bearerClient, formEncode, revokeByForm, type TokenSource } from './oauth';
import { GDRIVE_OAUTH } from './oauthProviders';
import type { VerifiedPlace } from './onedrive';
import { utf8Encode } from './sha256';

export const GDRIVE_API = 'https://www.googleapis.com/drive/v3';
export const GDRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
/** OpenID Connect userinfo of Google (discovery document). */
export const GOOGLE_USERINFO = 'https://openidconnect.googleapis.com/v1/userinfo';
export const GDRIVE_LABEL = 'Google Drive';
/** list(dir) reuses the full listing while it is at most this old (B4). */
export const GDRIVE_LISTING_MAX_AGE_MS = 10_000;
/** Up to this size one multipart upload, above it a resumable upload in one piece (B4). */
export const GDRIVE_MULTIPART_MAX_BYTES = 5 * 1024 * 1024;

const FILE_FIELDS = 'id,name,version,size,createdTime';
const LIST_FIELDS = `nextPageToken,files(${FILE_FIELDS})`;
const PAGE_SIZE = '1000';
const LOCKED_DETAIL = 'Konto oder Datei gesperrt';

interface DriveFile {
  id: string;
  name: string;
  version: string;
  size: number;
  /** createdTime in ms (NaN-safe: unreadable counts as newest). */
  created: number;
}

export interface GdriveConfig {
  tokens: TokenSource;
  /** From the sign-in (natively the ID token; in the browser empty – the check names it). */
  accountId: string;
  account: string;
}

export interface GdriveStore extends FileStore {
  verify(): Promise<VerifiedPlace>;
  changes(token?: string): Promise<ChangeBatch>;
  /** Ends this sign-in at Google (best effort, B3). */
  revoke(): Promise<boolean>;
  readonly tokens: TokenSource;
}

/** The version tag of a file: id and Drive's per-file version. */
export const gdriveVersion = (id: string, version: string): string => `${id}@${version}`;

function parseTag(tag: string): { id: string; version: string } | undefined {
  const at = tag.lastIndexOf('@');
  return at > 0 && at < tag.length - 1 ? { id: tag.slice(0, at), version: tag.slice(at + 1) } : undefined;
}

/** „log/a.jsonl“ + id „…xyz789“ → „log/a (dup-xyz789).jsonl“ (the id's last 6 characters: its first ones repeat often). */
export function duplicateName(name: string, id: string): string {
  const slash = name.lastIndexOf('/');
  const base = name.slice(slash + 1);
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot) : '';
  return `${name.slice(0, slash + 1)}${stem} (dup-${id.slice(-6)})${ext}`;
}

/** The older of two files of one name: createdTime, then id (every device decides alike). */
export const olderFirst = (a: { created: number; id: string }, b: { created: number; id: string }): number => a.created - b.created || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const fileOf = (v: unknown): DriveFile | undefined => {
  if (!isPlainObject(v) || typeof v.id !== 'string' || !v.id || typeof v.name !== 'string') return undefined;
  const created = typeof v.createdTime === 'string' ? Date.parse(v.createdTime) : NaN;
  const size = typeof v.size === 'string' || typeof v.size === 'number' ? Number(v.size) : 0;
  return {
    id: v.id,
    name: v.name,
    version: typeof v.version === 'string' || typeof v.version === 'number' ? String(v.version) : '',
    size: Number.isFinite(size) ? size : 0,
    created: Number.isFinite(created) ? created : Number.MAX_SAFE_INTEGER,
  };
};

/** Name → files, the oldest first; the canonical path of each file (extra files under their dup names). */
export function canonicalPaths(files: readonly { id: string; name: string; created: number }[]): Map<string, string> {
  const byName = new Map<string, { id: string; name: string; created: number }[]>();
  for (const f of files) byName.set(f.name, [...(byName.get(f.name) ?? []), f]);
  const out = new Map<string, string>();
  for (const [name, group] of byName) {
    group.sort(olderFirst);
    group.forEach((f, i) => out.set(f.id, i === 0 ? name : duplicateName(name, f.id)));
  }
  return out;
}

/** A query string literal of Drive (`name = '…'`): backslash and quote escaped. */
const queryLiteral = (s: string): string => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/** The multipart boundary (r13-rb1, N191: a neutral name – it lives only in the HTTP body); `-<n>` when the content holds it. */
export const GDRIVE_BOUNDARY = 'gdrive-part';

/** multipart/related with the metadata and the content (a boundary that does not occur in the content). */
function multipart(meta: Record<string, unknown>, text: string): { body: string; type: string } {
  let boundary = GDRIVE_BOUNDARY;
  for (let n = 1; text.includes(boundary); n++) boundary = `${GDRIVE_BOUNDARY}-${n}`;
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n${text}\r\n--${boundary}--`;
  return { body, type: `multipart/related; boundary=${boundary}` };
}

export function gdriveStore(cfg: GdriveConfig, http: HttpPort): GdriveStore {
  const label = GDRIVE_LABEL;
  const { send } = bearerClient(http, cfg.tokens, label);
  /** Path → file: from the last full listing, lookups and own writes. */
  const known = new Map<string, DriveFile>();
  /** Files this store created since the last listing showed them (a listing right after a write may lag). */
  const created = new Map<string, DriveFile>();
  let listedAt = Number.NEGATIVE_INFINITY;
  /** Folders the current listing answered already (a second question about one of them loads again). */
  const served = new Set<string>();

  const forgetPath = (path: string) => {
    known.delete(path);
    created.delete(path);
  };
  const pathOfId = (id: string): string | undefined => {
    for (const [p, f] of known) if (f.id === id) return p;
    return undefined;
  };

  /** Any answer that is not the expected one → the error kind (Drive: { error: { code, errors: [{ reason }], status } }). */
  const failure = async (res: HttpResponse, notFound = 'Der App-Bereich'): Promise<FileStoreError> => {
    const body = parseJson(await textOf(res));
    const err = isPlainObject(body) && isPlainObject(body.error) ? body.error : undefined;
    const reasons = Array.isArray(err?.errors) ? err.errors.map((e) => (isPlainObject(e) && typeof e.reason === 'string' ? e.reason : '')) : [];
    const has = (r: string) => reasons.includes(r);
    const status = res.status;
    const wait = retryAfterMs(res.headers.get('retry-after'), http.now());
    if (status === 401) return storeError('auth', label, { status });
    if (status === 429 || (status === 403 && (has('userRateLimitExceeded') || has('rateLimitExceeded')))) return storeError('rate-limit', label, { retryAfterMs: wait, status });
    if (status === 403 && has('storageQuotaExceeded')) return storeError('quota', label, { status });
    if (status === 403) return storeError('forbidden', label, { detail: LOCKED_DETAIL, status });
    if (status === 404) return storeError('not-found', label, { detail: notFound, status });
    if (status >= 500) return storeError('server', label, { detail: String(status), retryAfterMs: wait, status });
    const message = typeof err?.message === 'string' ? err.message.slice(0, 80) : '';
    return storeError('invalid', label, { detail: message || `HTTP ${status}`, status });
  };

  /** One query of files (pages of 1,000); `q` narrows it (a name). */
  const query = async (q?: string): Promise<DriveFile[]> => {
    const files: DriveFile[] = [];
    let pageToken: string | undefined;
    do {
      const url = `${GDRIVE_API}/files?${formEncode({ spaces: 'appDataFolder', pageSize: PAGE_SIZE, fields: LIST_FIELDS, q, pageToken })}`;
      const res = await send(url, 'GET');
      if (res.status !== 200) throw await failure(res);
      const body = parseJson(await res.text());
      if (!isPlainObject(body) || !Array.isArray(body.files)) throw storeError('invalid', label, { detail: 'Auflistung ohne Einträge' });
      for (const v of body.files) {
        const f = fileOf(v);
        if (f) files.push(f);
      }
      pageToken = typeof body.nextPageToken === 'string' && body.nextPageToken ? body.nextPageToken : undefined;
    } while (pageToken);
    return files;
  };

  /** The full listing: every name with its canonical file, extra files under their dup names; own fresh files stay. */
  const loadAll = async (): Promise<void> => {
    const files = await query();
    const paths = canonicalPaths(files);
    const seen = new Set(files.map((f) => f.id));
    known.clear();
    for (const f of files) known.set(paths.get(f.id)!, f);
    for (const [path, f] of [...created]) {
      if (seen.has(f.id)) created.delete(path);
      else if (!known.has(path)) known.set(path, f);
    }
    listedAt = http.now();
    served.clear();
  };

  /** The files of one name, the oldest first (a fresh lookup – B4 „frische Auflistung“). */
  const lookup = async (name: string): Promise<DriveFile[]> => (await query(`name = ${queryLiteral(name)}`)).sort(olderFirst);

  /** The file a path stands for: known, else the oldest file of that name; undefined when there is none. */
  const resolve = async (path: string): Promise<DriveFile | undefined> => {
    const hit = known.get(path);
    if (hit) return hit;
    const [oldest] = await lookup(path);
    if (oldest) known.set(path, oldest);
    return oldest;
  };

  /** The metadata (version) of an id; undefined on 404. */
  const metadata = async (id: string): Promise<DriveFile | undefined> => {
    const res = await send(`${GDRIVE_API}/files/${encodeURIComponent(id)}?${formEncode({ fields: FILE_FIELDS })}`, 'GET');
    if (res.status === 404) {
      await drain(res);
      return undefined;
    }
    if (res.status !== 200) throw await failure(res);
    const f = fileOf(parseJson(await res.text()));
    if (!f) throw storeError('invalid', label, { detail: 'Datei ohne Angaben' });
    return f;
  };

  /** Uploads a whole file: a new one (no id) or a new content of `id`; multipart up to 5 MB, else resumable in one piece. */
  const upload = async (name: string, text: string, id?: string): Promise<{ res: HttpResponse }> => {
    const target = `${GDRIVE_UPLOAD}${id ? `/${encodeURIComponent(id)}` : ''}`;
    const method = id ? 'PATCH' : 'POST';
    const meta: Record<string, unknown> = id ? {} : { name, parents: ['appDataFolder'] };
    if (utf8Encode(text).length <= GDRIVE_MULTIPART_MAX_BYTES) {
      const m = multipart(meta, text);
      return { res: await send(`${target}?${formEncode({ uploadType: 'multipart', fields: FILE_FIELDS })}`, method, { 'Content-Type': m.type }, m.body) };
    }
    const start = await send(`${target}?${formEncode({ uploadType: 'resumable', fields: FILE_FIELDS })}`, method, { 'Content-Type': 'application/json; charset=UTF-8' }, JSON.stringify(meta));
    if (start.status !== 200) return { res: start };
    await drain(start);
    const session = start.headers.get('location');
    // the session address is Google's own upload host; anything else is never followed (the access token goes with it)
    if (!session || !(session.startsWith(`${GDRIVE_UPLOAD}?`) || session.startsWith(`${GDRIVE_UPLOAD}/`))) throw storeError('invalid', label, { detail: 'Upload ohne Sitzungsadresse' });
    return { res: await send(session, 'PUT', { 'Content-Type': 'application/octet-stream' }, text) };
  };

  /** The written file from an upload's answer (it goes into the map under `path`). */
  const writtenFile = async (res: HttpResponse, path: string): Promise<DriveFile> => {
    if (res.status !== 200 && res.status !== 201) throw await failure(res);
    const f = fileOf(parseJson(await res.text()));
    if (!f || !f.version) throw storeError('invalid', label, { detail: 'Antwort ohne Version' });
    known.set(path, f);
    return f;
  };

  /** A new file under `path`; when an older file of that name turns up, the own one goes again and the older one stays. */
  const createChecked = async (path: string, text: string): Promise<{ file: DriveFile; mine: boolean }> => {
    const mine = await writtenFile((await upload(path, text)).res, path);
    created.set(path, mine);
    const same = await lookup(path);
    if (!same.some((f) => f.id === mine.id)) same.push(mine);
    same.sort(olderFirst);
    const oldest = same[0];
    if (oldest.id === mine.id) return { file: mine, mine: true };
    // another device was first: the own file goes (best effort – a leftover shows as an extra file), the older one counts
    const del = await send(`${GDRIVE_API}/files/${encodeURIComponent(mine.id)}`, 'DELETE').catch(() => undefined);
    if (del) await drain(del);
    created.delete(path);
    known.set(path, oldest);
    return { file: oldest, mine: false };
  };

  const store: GdriveStore = {
    label,
    tokens: cfg.tokens,

    async list(dir) {
      if (dir === '' || served.has(dir) || http.now() - listedAt > GDRIVE_LISTING_MAX_AGE_MS) await loadAll();
      served.add(dir);
      const prefix = dir ? `${dir}/` : '';
      const entries = new Map<string, RemoteEntry>();
      for (const [path, f] of known) {
        if (!path.startsWith(prefix)) continue;
        const rest = path.slice(prefix.length);
        const slash = rest.indexOf('/');
        if (slash === 0 || rest === '') continue;
        if (slash > 0) entries.set(`${rest.slice(0, slash)}/`, { name: `${rest.slice(0, slash)}/`, version: '', size: 0 });
        else entries.set(rest, { name: rest, version: gdriveVersion(f.id, f.version), size: f.size });
      }
      return [...entries.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    },

    async read(path, knownVersion): Promise<ReadResult> {
      let f = await resolve(path);
      let meta = f ? await metadata(f.id) : undefined;
      if (f && !meta) {
        // a stale id: forgotten, the name looked up once more
        forgetPath(path);
        f = await resolve(path);
        meta = f ? await metadata(f.id) : undefined;
        if (!meta) forgetPath(path);
      }
      if (!f || !meta) return { kind: 'missing' };
      known.set(path, meta);
      const version = gdriveVersion(meta.id, meta.version);
      if (knownVersion !== undefined && knownVersion === version) return { kind: 'unchanged' };
      const res = await send(`${GDRIVE_API}/files/${encodeURIComponent(meta.id)}?alt=media`, 'GET');
      if (res.status === 404) {
        await drain(res);
        forgetPath(path);
        return { kind: 'missing' };
      }
      if (res.status !== 200) throw await failure(res);
      return { kind: 'file', text: await res.text(), version };
    },

    async write(path, text, condition: WriteCondition) {
      if ('ifVersion' in condition) {
        // the version right before the upload (the window between both requests is the one left; Nachweis)
        const tag = parseTag(condition.ifVersion);
        const meta = tag ? await metadata(tag.id) : undefined;
        if (!tag || !meta || meta.version !== tag.version) {
          if (tag && !meta) forgetPath(path);
          throw storeError('conflict', label, { status: 412 });
        }
        const { res } = await upload(path, text, tag.id);
        if (res.status === 404) {
          await drain(res);
          forgetPath(path);
          throw storeError('conflict', label, { status: 404 });
        }
        const f = await writtenFile(res, path);
        return { version: gdriveVersion(f.id, f.version) };
      }
      if ('ifNew' in condition) {
        const [existing] = await lookup(path);
        if (existing) {
          known.set(path, existing);
          throw storeError('conflict', label, { status: 409 });
        }
        const r = await createChecked(path, text);
        if (!r.mine) throw storeError('conflict', label, { status: 409 });
        return { version: gdriveVersion(r.file.id, r.file.version) };
      }
      // overwrite: the file of the name, else a new one (a race leaves the older file with the new content)
      let f = await resolve(path);
      if (f) {
        const { res } = await upload(path, text, f.id);
        if (res.status !== 404) {
          const w = await writtenFile(res, path);
          return { version: gdriveVersion(w.id, w.version) };
        }
        await drain(res);
        forgetPath(path);
        f = await resolve(path);
        if (f) {
          const w = await writtenFile((await upload(path, text, f.id)).res, path);
          return { version: gdriveVersion(w.id, w.version) };
        }
      }
      const r = await createChecked(path, text);
      if (r.mine) return { version: gdriveVersion(r.file.id, r.file.version) };
      const w = await writtenFile((await upload(path, text, r.file.id)).res, path);
      return { version: gdriveVersion(w.id, w.version) };
    },

    async remove(path, version) {
      const id = (version ? parseTag(version)?.id : undefined) ?? (await resolve(path))?.id;
      if (!id) return;
      const res = await send(`${GDRIVE_API}/files/${encodeURIComponent(id)}`, 'DELETE');
      if (res.status === 204 || res.status === 200 || res.status === 404) {
        await drain(res);
        if (known.get(path)?.id === id || !known.has(path)) forgetPath(path);
        return;
      }
      throw await failure(res);
    },

    async changes(token) {
      if (!token) {
        const res = await send(`${GDRIVE_API}/changes/startPageToken`, 'GET');
        if (res.status !== 200) throw await failure(res);
        const body = parseJson(await res.text());
        if (!isPlainObject(body) || typeof body.startPageToken !== 'string' || !body.startPageToken) throw storeError('invalid', label, { detail: 'Änderungen ohne Startwert' });
        return { token: body.startPageToken, entries: [] };
      }
      const entries: ChangeEntry[] = [];
      let pageToken: string | undefined = token;
      while (pageToken) {
        const url = `${GDRIVE_API}/changes?${formEncode({
          pageToken,
          spaces: 'appDataFolder',
          includeRemoved: 'true',
          pageSize: PAGE_SIZE,
          fields: 'nextPageToken,newStartPageToken,changes(fileId,removed,file(name,version,trashed))',
        })}`;
        const res = await send(url, 'GET');
        if (res.status !== 200) throw await failure(res);
        const body = parseJson(await res.text());
        if (!isPlainObject(body) || !Array.isArray(body.changes)) throw storeError('invalid', label, { detail: 'Änderungen ohne Einträge' });
        for (const c of body.changes) {
          if (!isPlainObject(c) || typeof c.fileId !== 'string') continue;
          const file = isPlainObject(c.file) ? c.file : undefined;
          const path = pathOfId(c.fileId) ?? (typeof file?.name === 'string' ? file.name : undefined);
          if (c.removed === true || file?.trashed === true) {
            if (path && known.get(path)?.id === c.fileId) forgetPath(path);
            entries.push({ ...(path ? { path } : {}), deleted: true });
          } else {
            const v = file && (typeof file.version === 'string' || typeof file.version === 'number') ? String(file.version) : undefined;
            entries.push({ ...(path ? { path } : {}), ...(v ? { version: gdriveVersion(c.fileId, v) } : {}) });
          }
        }
        if (typeof body.newStartPageToken === 'string' && body.newStartPageToken) return { token: body.newStartPageToken, entries };
        pageToken = typeof body.nextPageToken === 'string' && body.nextPageToken ? body.nextPageToken : undefined;
      }
      throw storeError('invalid', label, { detail: 'Änderungen ohne Fortsetzung' });
    },

    async verify() {
      const res = await send(`${GDRIVE_API}/about?${formEncode({ fields: 'user(emailAddress,permissionId)' })}`, 'GET');
      if (res.status !== 200) throw await failure(res);
      const body = parseJson(await res.text());
      const user = isPlainObject(body) && isPlainObject(body.user) ? body.user : undefined;
      let accountId = typeof user?.permissionId === 'string' ? user.permissionId : '';
      let account = typeof user?.emailAddress === 'string' ? user.emailAddress : '';
      if (!accountId && cfg.accountId) {
        accountId = cfg.accountId;
        account ||= cfg.account;
      }
      if (!accountId) {
        // the browser without a user in `about` (not verified for drive.appdata): OpenID Connect userinfo (openid email)
        const info = await send(GOOGLE_USERINFO, 'GET');
        if (info.status !== 200) throw await failure(info);
        const me = parseJson(await info.text());
        accountId = isPlainObject(me) && typeof me.sub === 'string' ? me.sub : '';
        account ||= isPlainObject(me) && typeof me.email === 'string' ? me.email : '';
      }
      if (!accountId) throw storeError('invalid', label, { detail: 'kein Konto genannt' });
      await store.list('');
      return { accountId, account, location: '' };
    },

    async revoke() {
      // natively the refresh token ends the whole sign-in; in the browser there is only the access token
      const t = cfg.tokens.current();
      return revokeByForm(http, GDRIVE_OAUTH.revokeUrl, t.refreshToken || t.accessToken || '');
    },
  };
  return store;
}
