// GitHub as a sync location (r13-s2 requirement 2; SNC-37, SNC-38): a private repo and a fine-grained access token of the
// person (permission „Contents: Read and write“ for this one repo), the sync folder SYNC_DEFAULT_DIR in the repo (changeable).
// - Listing and reading over the Contents API: a folder lists its files with the blob SHA as version tag; a file up to 1 MB comes
//   as JSON (base64), above that the JSON carries no content and the raw media type is fetched. Listings and files are asked
//   with If-None-Match (a 304 does not count against the rate limit); the browser cache is bypassed (GitHub sends max-age=60).
// - Writing: PUT with the blob SHA as condition (wrong SHA → 409, missing SHA on an existing file → 422: both 'conflict'),
//   one commit per write with the message „<APP_NAME>: <device name>“; deleting likewise with the SHA. Always the default branch.
//   r13-su1: a 409 while the file itself is unchanged (re-read SHA) is a race on the branch with another file – 'server', so
//   retryingStore repeats it after a short, random wait; only a changed file is 'conflict'.
// - Rate limits: x-ratelimit-remaining/-reset are remembered – at 0 no request goes out before the reset; 403/429 with
//   Retry-After or an exhausted limit become 'rate-limit' with the wait (retryingStore waits up to a minute).
// The REST API allows CORS, so the same adapter runs in the browser and natively without a service of our own.

import { APP_FILE, APP_NAME } from '../domain/appName';
import { base64Decode, base64Encode, utf8DecodeLenient } from './bytes';
import { isPlainObject } from './canonical';
import {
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
import { utf8Encode } from './sha256';

export const GITHUB_API = 'https://api.github.com';
export const GITHUB_LABEL = 'GitHub';
/**
 * Folder the form offers for a new GitHub or WebDAV connection (r13-sic2 requirement 7: „shoji“). An existing connection keeps the
 * folder it saved (`dir` is stored with it, connections.ts) – „boardy“ for every one made before.
 */
export const SYNC_DEFAULT_DIR = APP_FILE;

export interface GitHubConfig {
  owner: string;
  repo: string;
  /** Sync folder inside the repo ('' = repo root). */
  dir: string;
  token: string;
  /** Device name for the commit message „<APP_NAME>: <name>“. */
  author: string;
}

export interface GitHubRepoInfo {
  fullName: string;
  defaultBranch: string;
}

export interface GitHubStore extends FileStore {
  /** Checks token and repo before connecting: private, writable as far as GitHub tells, sync folder readable. */
  verify(): Promise<GitHubRepoInfo>;
}

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
const DIR_RE = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;

/** „owner/repo“, „github.com/owner/repo“ or the repo's URL (also with .git) → owner and repo; undefined when it is none. */
export function parseGitHubRepo(input: string): { owner: string; repo: string } | undefined {
  const t = input
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^(www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '');
  const parts = t.split('/');
  if (parts.length !== 2) return undefined;
  const [owner, repo] = parts;
  return OWNER_RE.test(owner) && REPO_RE.test(repo) && repo !== '.' && repo !== '..' ? { owner, repo } : undefined;
}

/** A sync folder as typed („daten“, „sync/daten“, '' for the root) → normalized, or undefined when it is not allowed. */
export function parseSyncDir(input: string): string | undefined {
  const t = input.trim().replace(/^\/+|\/+$/g, '');
  if (t === '') return '';
  return DIR_RE.test(t) && !t.split('/').some((s) => s === '.' || s === '..') ? t : undefined;
}

const messageOf = (body: unknown): string => (isPlainObject(body) && typeof body.message === 'string' ? body.message : '');

export function githubStore(cfg: GitHubConfig, http: HttpPort): GitHubStore {
  const label = GITHUB_LABEL;
  const repoUrl = `${GITHUB_API}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`;
  const contentsUrl = (path: string) => {
    const p = encodePath(joinPath(cfg.dir, path));
    return p ? `${repoUrl}/contents/${p}` : `${repoUrl}/contents`;
  };
  /** ETag of the last full read of a file, with the SHA it was for. */
  const fileTags = new Map<string, { version: string; etag: string }>();
  /** Last listing of a folder with its ETag. */
  const listings = new Map<string, { etag: string; entries: RemoteEntry[] }>();
  let rate = { remaining: Number.POSITIVE_INFINITY, resetAt: 0 };

  const headers = (extra: Record<string, string> = {}, accept = 'application/vnd.github+json'): Record<string, string> => ({
    Accept: accept,
    Authorization: `Bearer ${cfg.token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    ...extra,
  });

  const send = async (url: string, method: string, extra: Record<string, string> = {}, body?: unknown, accept?: string): Promise<HttpResponse> => {
    const now = http.now();
    if (rate.remaining <= 0 && now < rate.resetAt) throw storeError('rate-limit', label, { retryAfterMs: rate.resetAt - now });
    let res: HttpResponse;
    try {
      res = await http.fetch(url, {
        method,
        headers: headers(body === undefined ? extra : { ...extra, 'Content-Type': 'application/json' }, accept),
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        cache: 'no-store',
      });
    } catch {
      throw storeError('offline', label);
    }
    const remaining = Number(res.headers.get('x-ratelimit-remaining') ?? Number.NaN);
    const reset = Number(res.headers.get('x-ratelimit-reset') ?? Number.NaN);
    if (Number.isFinite(remaining)) rate = { remaining, resetAt: Number.isFinite(reset) ? reset * 1000 : 0 };
    return res;
  };

  /** Any answer that is not the expected one → the error kind (reads the body for GitHub's message). */
  const failure = async (res: HttpResponse, notFound = 'Der Sync-Ordner'): Promise<FileStoreError> => {
    const body = parseJson(await textOf(res));
    const msg = messageOf(body).toLowerCase();
    const wait = retryAfterMs(res.headers.get('retry-after'), http.now());
    const status = res.status;
    if (status === 401) return storeError('auth', label, { status });
    if (status === 403 || status === 429) {
      if (wait !== undefined) return storeError('rate-limit', label, { retryAfterMs: wait, status });
      if (res.headers.get('x-ratelimit-remaining') === '0') return storeError('rate-limit', label, { retryAfterMs: Math.max(0, rate.resetAt - http.now()), status });
      if (status === 429 || msg.includes('rate limit')) return storeError('rate-limit', label, { status });
      if (msg.includes('quota')) return storeError('quota', label, { status });
      return storeError('forbidden', label, { detail: 'der Zugriffsschlüssel braucht „Contents: Read and write“ für dieses Repo', status });
    }
    if (status === 404) return storeError('not-found', label, { detail: notFound, status });
    if (status === 409 || (status === 422 && msg.includes('sha'))) return storeError('conflict', label, { status });
    if (status === 507 || msg.includes('quota')) return storeError('quota', label, { status });
    if (status >= 500) return storeError('server', label, { detail: String(status), retryAfterMs: wait, status });
    return storeError('invalid', label, { detail: `HTTP ${status}`, status });
  };

  /** SHA of the file now (for an unconditional write or delete); undefined when it does not exist. */
  const currentSha = async (path: string): Promise<string | undefined> => {
    const res = await send(contentsUrl(path), 'GET');
    if (res.status === 404) return undefined;
    if (res.status !== 200) throw await failure(res);
    const body = parseJson(await res.text());
    return isPlainObject(body) && typeof body.sha === 'string' ? body.sha : undefined;
  };

  const store: GitHubStore = {
    label,

    async list(dir) {
      const url = contentsUrl(dir);
      const prev = listings.get(url);
      const res = await send(url, 'GET', prev ? { 'If-None-Match': prev.etag } : {});
      if (res.status === 304 && prev) return prev.entries;
      // a missing folder (or an empty repo: „This repository is empty.“) lists nothing
      if (res.status === 404) {
        listings.delete(url);
        return [];
      }
      if (res.status !== 200) throw await failure(res);
      const body = parseJson(await res.text());
      if (!Array.isArray(body)) throw storeError('invalid', label, { detail: `„${dir || cfg.dir}“ ist kein Ordner` });
      const entries: RemoteEntry[] = [];
      for (const e of body) {
        if (!isPlainObject(e) || typeof e.name !== 'string') continue;
        if (e.type === 'file' && typeof e.sha === 'string') entries.push({ name: e.name, version: e.sha, size: typeof e.size === 'number' ? e.size : 0 });
        else if (e.type === 'dir') entries.push({ name: `${e.name}/`, version: '', size: 0 });
      }
      entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      const etag = res.headers.get('etag');
      if (etag) listings.set(url, { etag, entries });
      else listings.delete(url);
      return entries;
    },

    async read(path, knownVersion): Promise<ReadResult> {
      const url = contentsUrl(path);
      const tag = fileTags.get(path);
      const conditional = knownVersion !== undefined && tag !== undefined && tag.version === knownVersion;
      const res = await send(url, 'GET', conditional ? { 'If-None-Match': tag.etag } : {});
      if (res.status === 304 && conditional) return { kind: 'unchanged' };
      if (res.status === 404) {
        fileTags.delete(path);
        return { kind: 'missing' };
      }
      if (res.status !== 200) throw await failure(res);
      const body = parseJson(await res.text());
      if (!isPlainObject(body) || body.type !== 'file' || typeof body.sha !== 'string') throw storeError('invalid', label, { detail: `„${path}“ ist keine Datei` });
      const size = typeof body.size === 'number' ? body.size : 0;
      let text: string;
      if (body.encoding === 'base64' && typeof body.content === 'string' && !(body.content === '' && size > 0)) {
        const bytes = base64Decode(body.content.replace(/\s+/g, ''));
        if (!bytes) throw storeError('invalid', label, { detail: `Inhalt von „${path}“` });
        text = utf8DecodeLenient(bytes);
      } else {
        // above 1 MB the JSON carries no content: the same file in the raw media type
        const raw = await send(url, 'GET', {}, undefined, 'application/vnd.github.raw+json');
        if (raw.status !== 200) throw await failure(raw);
        text = await raw.text();
      }
      const etag = res.headers.get('etag');
      if (etag) fileTags.set(path, { version: body.sha, etag });
      else fileTags.delete(path);
      return { kind: 'file', text, version: body.sha };
    },

    async write(path, text, condition: WriteCondition) {
      const sha = 'ifVersion' in condition ? condition.ifVersion : 'overwrite' in condition ? await currentSha(path) : undefined;
      const res = await send(contentsUrl(path), 'PUT', {}, { message: `${APP_NAME}: ${cfg.author}`, content: base64Encode(utf8Encode(text)), ...(sha ? { sha } : {}) });
      if (res.status === 200 || res.status === 201) {
        const body = parseJson(await res.text());
        const version = isPlainObject(body) && isPlainObject(body.content) && typeof body.content.sha === 'string' ? body.content.sha : undefined;
        if (!version) throw storeError('invalid', label, { detail: 'Antwort ohne SHA' });
        fileTags.delete(path);
        return { version };
      }
      // „only if new“ on an existing file: GitHub misses the SHA (422)
      if (res.status === 422 && 'ifNew' in condition) {
        await drain(res);
        throw storeError('conflict', label, { status: 422 });
      }
      // r13-su1: a 409 is also a race on the branch – another device committed another file at the same moment. Only when this
      // file itself changed is it a conflict; otherwise 'server', which retryingStore repeats after a short, random wait.
      if (res.status === 409) {
        await drain(res);
        const now = await currentSha(path);
        const unchanged = 'ifVersion' in condition ? now === condition.ifVersion : 'ifNew' in condition ? now === undefined : true;
        throw unchanged ? storeError('server', label, { detail: '409', status: 409 }) : storeError('conflict', label, { status: 409 });
      }
      throw await failure(res);
    },

    async remove(path, version) {
      const sha = version ?? (await currentSha(path));
      if (!sha) return;
      const res = await send(contentsUrl(path), 'DELETE', {}, { message: `${APP_NAME}: ${cfg.author}`, sha });
      if (res.status === 200 || res.status === 204 || res.status === 404) {
        fileTags.delete(path);
        return;
      }
      throw await failure(res);
    },

    async verify() {
      const res = await send(repoUrl, 'GET');
      if (res.status === 404) {
        throw storeError('not-found', label, { detail: `Das Repo „${cfg.owner}/${cfg.repo}“ (oder der Zugriffsschlüssel darf es nicht sehen)`, status: 404 });
      }
      if (res.status !== 200) throw await failure(res);
      const body = parseJson(await res.text());
      if (!isPlainObject(body)) throw storeError('invalid', label, { detail: 'Repo-Angaben fehlen' });
      if (body.private !== true) {
        throw new FileStoreError('invalid', `Das Repo „${cfg.owner}/${cfg.repo}“ ist öffentlich. ${APP_NAME} speichert nur in einem privaten Repo.`);
      }
      if (isPlainObject(body.permissions) && body.permissions.push === false) {
        throw storeError('forbidden', label, { detail: 'der Zugriffsschlüssel darf in dieses Repo nicht schreiben – Recht „Contents: Read and write“ fehlt' });
      }
      await store.list('');
      return {
        fullName: typeof body.full_name === 'string' ? body.full_name : `${cfg.owner}/${cfg.repo}`,
        defaultBranch: typeof body.default_branch === 'string' ? body.default_branch : '',
      };
    },
  };
  return store;
}
