// A stand-in for Dropbox API v2 with „App folder“ access (r13-s3a A14, G4), the parts the sync uses, after the shapes in the
// API reference: RPC endpoints on api.dropboxapi.com (JSON body: files/list_folder with pages over cursor and has_more,
// /continue, /get_latest_cursor, files/get_metadata, files/delete_v2, users/get_current_account, auth/token/revoke) and the
// content endpoints on content.dropboxapi.com (files/download with the metadata in Dropbox-API-Result, files/upload with
// mode add / overwrite / update+rev, strict_conflict: a wrong rev and a file deleted meanwhile are 409 path/conflict).
// Dropbox-API-Arg must be ASCII (a raw umlaut → 400, as the API refuses non-ASCII headers). Paths are case-insensitive (key
// path_lower). Errors as `error_summary` with a 409, 401 expired_access_token for an unknown or ended token; errors to switch
// on (`failures`), late listings (`hiddenFromList`), foreign files; the change cursor reports files changed and deleted since
// it (latest state per path). CORS with Dropbox-API-Result exposed. Every request in `log` as „POST <endpoint>“. Node only.

import type { FakeRequest, FakeResponse } from './githubFake';
import type { FakeDropboxLogin } from './oauthFake';

export const DROPBOX_API_HOST = 'https://api.dropboxapi.com';
export const DROPBOX_CONTENT_HOST = 'https://content.dropboxapi.com';

interface FakeFile {
  display: string;
  text: string;
  rev: string;
  id: string;
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-expose-headers': 'Dropbox-API-Result, Retry-After',
};

/** A cursor of the stand-in: a listing page or the change position. */
type Cursor = { kind: 'list'; dir: string; offset: number; seq: number } | { kind: 'changes'; seq: number };

const encodeCursor = (c: Cursor) => `AAF${Buffer.from(JSON.stringify(c)).toString('base64url')}`;
const decodeCursor = (s: unknown): Cursor | undefined => {
  if (typeof s !== 'string' || !s.startsWith('AAF')) return undefined;
  try {
    return JSON.parse(Buffer.from(s.slice(3), 'base64url').toString('utf8')) as Cursor;
  } catch {
    return undefined;
  }
};

export class FakeDropbox {
  /** Files by path_lower (relative to the app folder, with a leading „/“). */
  readonly files = new Map<string, FakeFile>();
  readonly log: string[] = [];
  readonly urls: string[] = [];
  /** Paths (path_lower) that a listing leaves out (a listing right after a write may lag). */
  readonly hiddenFromList = new Set<string>();
  /** Answers given instead of the next API requests (429, 409 insufficient_space, 403, 5xx …). */
  readonly failures: FakeResponse[] = [];
  /** Entries per listing page. */
  pageSize = 2000;
  private seq = 0;
  private readonly events: { seq: number; key: string; display: string }[] = [];
  private n = 0;

  constructor(readonly login: FakeDropboxLogin) {}

  /** Puts a file as if another client had written it (`path` without a leading „/“, like the sync's). */
  put(path: string, text: string): string {
    return this.store(`/${path}`, text).rev;
  }

  /** Text of a file by the sync's path. */
  text(path: string): string | undefined {
    return this.files.get(`/${path}`.toLowerCase())?.text;
  }

  count(pattern: RegExp, from = 0): number {
    return this.log.slice(from).filter((l) => pattern.test(l)).length;
  }

  private store(display: string, text: string): FakeFile {
    const key = display.toLowerCase();
    const prev = this.files.get(key);
    this.n++;
    const file = { display: prev?.display ?? display, text, rev: `0${(0x5f3a0000 + this.n).toString(16)}b0a1`, id: prev?.id ?? `id:Fake${this.n.toString(36).padStart(6, '0')}` };
    this.files.set(key, file);
    this.events.push({ seq: ++this.seq, key, display: file.display });
    return file;
  }

  private json(status: number, value: unknown, extra: Record<string, string> = {}): FakeResponse {
    return { status, headers: { 'content-type': 'application/json', ...extra }, body: JSON.stringify(value) };
  }

  private error(status: number, summary: string): FakeResponse {
    const [tag, inner] = summary.split('/');
    return this.json(status, { error_summary: `${summary}/..`, error: { '.tag': tag, ...(inner ? { [tag]: { '.tag': inner } } : {}) } });
  }

  private meta(key: string, f: FakeFile): Record<string, unknown> {
    return {
      '.tag': 'file',
      name: f.display.split('/').pop(),
      path_lower: key,
      path_display: f.display,
      id: f.id,
      rev: f.rev,
      size: Buffer.byteLength(f.text, 'utf8'),
      client_modified: '2026-10-28T12:00:00Z',
      server_modified: '2026-10-28T12:00:00Z',
      content_hash: 'x'.repeat(64),
    };
  }

  handle(raw: FakeRequest): FakeResponse {
    const req: FakeRequest = { ...raw, headers: Object.fromEntries(Object.entries(raw.headers).map(([k, v]) => [k.toLowerCase(), v])) };
    const withCors = (r: FakeResponse): FakeResponse => ({ ...r, headers: { ...CORS, ...r.headers } });
    if (req.method === 'OPTIONS') {
      return withCors({ status: 204, headers: { 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'Authorization, Content-Type, Dropbox-API-Arg', 'access-control-max-age': '600' }, body: '' });
    }
    this.urls.push(req.url);
    const url = new URL(req.url);
    const endpoint = url.pathname.replace(/^\/2\//, '');
    this.log.push(`POST ${endpoint}`);
    if (req.method !== 'POST') return withCors({ status: 405, headers: {}, body: 'POST only' });
    const failure = this.failures.shift();
    if (failure) return withCors(failure);
    if (endpoint === 'auth/token/revoke') return withCors(this.login.revoke(req.headers.authorization) ? this.json(200, null) : this.error(401, 'invalid_access_token'));
    if (!this.login.accountOf(req.headers.authorization)) return withCors(this.error(401, 'expired_access_token'));
    if (url.origin === DROPBOX_CONTENT_HOST) return withCors(this.content(req, endpoint));
    let arg: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(req.body ?? 'null') as unknown;
      if (parsed && typeof parsed === 'object') arg = parsed as Record<string, unknown>;
    } catch {
      return withCors({ status: 400, headers: { 'content-type': 'text/plain' }, body: 'Error in call: could not decode input as JSON' });
    }
    return withCors(this.rpc(endpoint, arg));
  }

  private rpc(endpoint: string, arg: Record<string, unknown>): FakeResponse {
    const path = typeof arg.path === 'string' ? arg.path : '';
    switch (endpoint) {
      case 'users/get_current_account': {
        const a = this.login.account;
        return this.json(200, { account_id: a.accountId, name: { display_name: a.name }, email: a.email, email_verified: true, account_type: { '.tag': 'basic' } });
      }
      case 'files/list_folder':
        return this.listPage(path.toLowerCase(), 0);
      case 'files/list_folder/continue': {
        const c = decodeCursor(arg.cursor);
        if (!c) return this.error(409, 'reset');
        return c.kind === 'list' ? this.listPage(c.dir, c.offset) : this.changes(c.seq);
      }
      case 'files/list_folder/get_latest_cursor':
        return this.json(200, { cursor: encodeCursor({ kind: 'changes', seq: this.seq }) });
      case 'files/get_metadata': {
        const key = path.toLowerCase();
        const f = this.files.get(key);
        return f ? this.json(200, this.meta(key, f)) : this.error(409, 'path/not_found');
      }
      case 'files/delete_v2': {
        const key = path.toLowerCase();
        const f = this.files.get(key);
        if (!f) return this.error(409, 'path_lookup/not_found');
        this.files.delete(key);
        this.events.push({ seq: ++this.seq, key, display: f.display });
        return this.json(200, { metadata: this.meta(key, f) });
      }
      default:
        return { status: 400, headers: { 'content-type': 'text/plain' }, body: `Unknown API function: ${endpoint}` };
    }
  }

  private listPage(dir: string, offset: number): FakeResponse {
    const prefix = dir ? `${dir}/` : '/';
    if (dir && ![...this.files.keys()].some((k) => k.startsWith(prefix))) return this.error(409, 'path/not_found');
    const entries = new Map<string, Record<string, unknown>>();
    for (const [key, f] of this.files) {
      if (!key.startsWith(prefix) || this.hiddenFromList.has(key)) continue;
      const rest = key.slice(prefix.length);
      const slash = rest.indexOf('/');
      if (slash < 0) entries.set(rest, this.meta(key, f));
      else {
        const name = f.display.slice(prefix.length).split('/')[0];
        entries.set(rest.slice(0, slash), { '.tag': 'folder', name, path_lower: `${prefix}${rest.slice(0, slash)}`, path_display: `${prefix}${name}`, id: `id:dir-${rest.slice(0, slash)}` });
      }
    }
    const all = [...entries].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => v);
    const page = all.slice(offset, offset + this.pageSize);
    const more = offset + this.pageSize < all.length;
    const cursor = more ? encodeCursor({ kind: 'list', dir, offset: offset + this.pageSize, seq: this.seq }) : encodeCursor({ kind: 'changes', seq: this.seq });
    return this.json(200, { entries: page, cursor, has_more: more });
  }

  /** Files changed and deleted since `since` (latest state per path), pages of pageSize. */
  private changes(since: number): FakeResponse {
    const keys = [...new Map(this.events.filter((e) => e.seq > since).map((e) => [e.key, e.display])).entries()];
    const all = keys.map(([key, display]) => {
      const f = this.files.get(key);
      return f ? this.meta(key, f) : { '.tag': 'deleted', name: display.split('/').pop(), path_lower: key, path_display: display };
    });
    const page = all.slice(0, this.pageSize);
    const more = all.length > this.pageSize;
    // the next page starts after the events of this one: the stand-in moves its position to the last event of the page
    const upTo = more ? (this.events.filter((e) => e.seq > since).find((e) => e.key === keys[this.pageSize - 1][0])?.seq ?? this.seq) : this.seq;
    return this.json(200, { entries: page, cursor: encodeCursor({ kind: 'changes', seq: upTo }), has_more: more });
  }

  private content(req: FakeRequest, endpoint: string): FakeResponse {
    const raw = req.headers['dropbox-api-arg'] ?? '';
    if (/[^\x20-\x7e]/.test(raw)) return { status: 400, headers: { 'content-type': 'text/plain' }, body: 'Error in call: Dropbox-API-Arg header must be ASCII (use \\u escapes)' };
    let arg: Record<string, unknown>;
    try {
      arg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return { status: 400, headers: { 'content-type': 'text/plain' }, body: 'Error in call: could not decode Dropbox-API-Arg' };
    }
    const display = typeof arg.path === 'string' ? arg.path : '';
    const key = display.toLowerCase();
    if (endpoint === 'files/download') {
      const f = this.files.get(key);
      if (!f) return this.error(409, 'path/not_found');
      const result = JSON.stringify(this.meta(key, f)).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
      return { status: 200, headers: { 'content-type': 'application/octet-stream', 'dropbox-api-result': result }, body: f.text };
    }
    if (endpoint === 'files/upload') {
      const tag0 = typeof arg.mode === 'string' ? arg.mode : (arg.mode as { '.tag'?: string } | undefined)?.['.tag'];
      if (arg.autorename !== false || (tag0 !== 'overwrite' && arg.strict_conflict !== true)) return { status: 400, headers: { 'content-type': 'text/plain' }, body: 'test stand-in: autorename false (and strict_conflict for update and add) expected' };
      const mode = arg.mode as { '.tag'?: string; update?: string } | string | undefined;
      const tag = typeof mode === 'string' ? mode : mode?.['.tag'];
      const current = this.files.get(key);
      if (tag === 'add' && current) return this.error(409, 'path/conflict');
      if (tag === 'update' && (typeof mode !== 'object' || current?.rev !== mode.update)) return this.error(409, 'path/conflict');
      if (tag !== 'add' && tag !== 'update' && tag !== 'overwrite') return { status: 400, headers: { 'content-type': 'text/plain' }, body: 'bad mode' };
      const f = this.store(current?.display ?? display, req.body ?? '');
      return this.json(200, this.meta(key, f));
    }
    return { status: 400, headers: { 'content-type': 'text/plain' }, body: `Unknown API function: ${endpoint}` };
  }
}
