// A stand-in for OneDrive over Microsoft Graph v1.0 (r13-s3a A14, G4), the parts the sync uses, after the shapes in Microsoft's
// docs: the app folder `/me/drive/special/approot` (created on first access, its name the app's), children with $select and
// pages over @odata.nextLink (page size settable), item metadata with eTag and @microsoft.graph.downloadUrl (a pre-authorised
// address on another host, no Authorization needed), the simple PUT `:/content` (no conditions – as documented), upload
// sessions (`createUploadSession` with If-Match → 412, conflictBehavior fail → 409 nameAlreadyExists, optionally only at the last
// piece) and the PUT to the uploadUrl (Authorization there → 401, as documented), DELETE (404 when missing). Bearer tokens are
// checked against the sign-in stand-in (401 InvalidAuthenticationToken). Errors to switch on (`failures`), late listings
// (`hiddenFromList`), foreign files. CORS for Graph (documented) and for the download and upload hosts (not verified, G4).
// Changes (A10): `approot/delta` – token=latest gives only the delta link, a delta link the items changed since (files with
// id, name and eTag but no path, deletions as `deleted`, the app folder itself as a folder item), pages over nextLink;
// `deltaUnsupported` answers 400 like an account without delta (not verified for work accounts).
// Every request in `log` as „METHOD path“ (download and upload hosts as „GET download“, „PUT upload“). Node only.

import { createHash } from 'node:crypto';

import type { FakeRequest, FakeResponse } from './githubFake';
import type { FakeMicrosoftLogin } from './oauthFake';

export const GRAPH = 'https://graph.microsoft.com';
/** Host of downloadUrl and uploadUrl (OneDrive personal: „my.microsoftpersonalcontent.com“). */
export const ONEDRIVE_CONTENT = 'https://my.microsoftpersonalcontent.com';
const APPROOT = '/v1.0/me/drive/special/approot';

interface FakeItem {
  id: string;
  text: string;
  eTag: string;
  version: number;
}

interface UploadSession {
  path: string;
  /** eTag required at the start (If-Match), checked again at the end. */
  ifMatch?: string;
  behavior: 'replace' | 'fail' | 'rename';
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-expose-headers': 'ETag, Retry-After, Location',
};

export class FakeOneDrive {
  /** The app folder's name (the app's name at the provider; the 1.0 registration is „Shoji“, r13-sn1). */
  appName = 'Shoji';
  approotCreated = false;
  /** Files by path under the app folder. */
  readonly files = new Map<string, FakeItem>();
  readonly log: string[] = [];
  /** Full addresses of all requests (no token, code or verifier may ever stand in one; G5). */
  readonly urls: string[] = [];
  /** Paths that a listing leaves out (a listing right after a write may lag). */
  readonly hiddenFromList = new Set<string>();
  /** Answers given instead of the next Graph requests (429, 503, 507, 423 …). */
  readonly failures: FakeResponse[] = [];
  /** Entries per listing page (Graph's default is 200). */
  pageSize = 200;
  /** conflictBehavior fail reports the existing name only at the last piece (Graph may do either). */
  failLate = false;
  /** delta is refused (400), as for an account without it. */
  deltaUnsupported = false;
  private readonly sessions = new Map<string, UploadSession>();
  private n = 0;
  /** Change events for delta: item id per sequence number; deleted ids keep their last name. */
  private seq = 0;
  private readonly events: { seq: number; id: string }[] = [];
  private readonly gone = new Map<string, string>();

  constructor(readonly login: FakeMicrosoftLogin) {}

  /** Puts a file as if another client had written it. */
  put(path: string, text: string): string {
    return this.store(path, text).eTag;
  }

  count(pattern: RegExp, from = 0): number {
    return this.log.slice(from).filter((l) => pattern.test(l)).length;
  }

  private store(path: string, text: string): FakeItem {
    const prev = this.files.get(path);
    const version = (prev?.version ?? 0) + 1;
    const id = prev?.id ?? `ITEM${(++this.n).toString(16).toUpperCase().padStart(6, '0')}`;
    const item = { id, text, version, eTag: `"{${id}},${version}"` };
    this.files.set(path, item);
    this.events.push({ seq: ++this.seq, id });
    return item;
  }

  private json(status: number, value: unknown, extra: Record<string, string> = {}): FakeResponse {
    return { status, headers: { 'content-type': 'application/json; charset=utf-8', ...extra }, body: JSON.stringify(value) };
  }

  private error(status: number, code: string, message = code): FakeResponse {
    return this.json(status, { error: { code, message } });
  }

  private itemJson(path: string, item: FakeItem): Record<string, unknown> {
    const tempauth = createHash('sha256').update(`${item.id}${item.version}`).digest('hex').slice(0, 32);
    return {
      id: item.id,
      name: path.split('/').pop(),
      eTag: item.eTag,
      cTag: `"c:{${item.id}},${item.version}"`,
      size: Buffer.byteLength(item.text, 'utf8'),
      file: { mimeType: 'application/octet-stream' },
      '@microsoft.graph.downloadUrl': `${ONEDRIVE_CONTENT}/download/${item.id}?tempauth=${tempauth}`,
    };
  }

  handle(raw: FakeRequest): FakeResponse {
    const req: FakeRequest = { ...raw, headers: Object.fromEntries(Object.entries(raw.headers).map(([k, v]) => [k.toLowerCase(), v])) };
    const withCors = (r: FakeResponse): FakeResponse => ({ ...r, headers: { ...CORS, ...r.headers } });
    if (req.method === 'OPTIONS') {
      return withCors({
        status: 204,
        headers: { 'access-control-allow-methods': 'GET, PUT, POST, DELETE', 'access-control-allow-headers': 'Authorization, Content-Type, Content-Range, If-Match, Accept', 'access-control-max-age': '600' },
        body: '',
      });
    }
    this.urls.push(req.url);
    const url = new URL(req.url);
    if (url.origin === ONEDRIVE_CONTENT) return withCors(this.content(req, url));
    return withCors(this.graph(req, url));
  }

  /** The pre-authorised download and upload addresses. */
  private content(req: FakeRequest, url: URL): FakeResponse {
    if (url.pathname.startsWith('/download/') && req.method === 'GET') {
      this.log.push('GET download');
      const id = url.pathname.slice('/download/'.length);
      const item = [...this.files.values()].find((f) => f.id === id);
      if (!item) return this.error(404, 'itemNotFound');
      return { status: 200, headers: { 'content-type': 'application/octet-stream' }, body: item.text };
    }
    if (url.pathname.startsWith('/upload/') && req.method === 'PUT') {
      this.log.push('PUT upload');
      // documented: the uploadUrl carries its permission – an Authorization header there fails
      if (req.headers.authorization) return this.error(401, 'unauthenticated', 'Authorization header not allowed for upload URL');
      const sid = url.pathname.slice('/upload/'.length);
      const session = this.sessions.get(sid);
      if (!session) return this.error(404, 'itemNotFound', 'Upload session not found');
      const body = req.body ?? '';
      const size = Buffer.byteLength(body, 'utf8');
      if (req.headers['content-range'] !== `bytes 0-${size - 1}/${size}`) return this.error(416, 'invalidRange', `Content-Range ${req.headers['content-range']} for ${size} bytes`);
      this.sessions.delete(sid);
      const current = this.files.get(session.path);
      if (session.ifMatch !== undefined && current?.eTag !== session.ifMatch) return this.error(412, 'resourceModified', 'ETag does not match current item\'s value');
      if (session.behavior === 'fail' && current) return this.error(409, 'nameAlreadyExists', 'The specified item name already exists.');
      const item = this.store(session.path, body);
      return this.json(current ? 200 : 201, this.itemJson(session.path, item));
    }
    return this.error(404, 'itemNotFound');
  }

  private graph(req: FakeRequest, url: URL): FakeResponse {
    const p = decodeURIComponent(url.pathname);
    if (!p.startsWith(APPROOT)) {
      this.log.push(`${req.method} ${p}`);
      return this.error(404, 'itemNotFound');
    }
    // „approot“, „approot/children“, „approot:/a/b:“, „approot:/a/b:/children“ …
    const rest = p.slice(APPROOT.length);
    let path = '';
    let action = '';
    const m = /^:\/(.*?)(?::(?:\/(.*))?)?$/.exec(rest);
    if (m) {
      path = m[1].replace(/\/+$/, '');
      action = m[2] ?? '';
    } else if (rest.startsWith('/')) action = rest.slice(1);
    else if (rest !== '') return this.error(400, 'invalidRequest');
    this.log.push(`${req.method} ${path ? `approot:/${path}` : 'approot'}${action ? `:/${action}` : ''}`);
    const failure = this.failures.shift();
    if (failure) return failure;
    if (!this.login.accountOf(req.headers.authorization)) return this.error(401, 'InvalidAuthenticationToken', 'Access token has expired or is not yet valid.');
    this.approotCreated = true;
    if (action === 'children' && req.method === 'GET') return this.children(path, url);
    if (action === 'content' && req.method === 'PUT') {
      const item = this.store(path, req.body ?? '');
      return this.json(item.version > 1 ? 200 : 201, this.itemJson(path, item));
    }
    if (action === 'content' && req.method === 'GET') {
      const item = this.files.get(path);
      return item ? { status: 302, headers: { location: this.itemJson(path, item)['@microsoft.graph.downloadUrl'] as string }, body: '' } : this.error(404, 'itemNotFound');
    }
    if (action === 'createUploadSession' && req.method === 'POST') return this.createSession(req, path);
    if (action === 'delta' && req.method === 'GET' && !path) return this.delta(url);
    if (action === '' && req.method === 'GET') {
      if (!path) return this.json(200, { id: 'APPROOT', name: this.appName, folder: { childCount: this.files.size }, specialFolder: { name: 'approot' } });
      const item = this.files.get(path);
      if (item) return this.json(200, this.itemJson(path, item));
      if ([...this.files.keys()].some((f) => f.startsWith(`${path}/`))) return this.json(200, { id: `DIR-${path}`, name: path.split('/').pop(), folder: { childCount: 1 } });
      return this.error(404, 'itemNotFound', 'The resource could not be found.');
    }
    if (action === '' && req.method === 'DELETE') {
      const item = this.files.get(path);
      if (!item) return this.error(404, 'itemNotFound');
      this.files.delete(path);
      this.gone.set(item.id, path.split('/').pop() ?? '');
      this.events.push({ seq: ++this.seq, id: item.id });
      return { status: 204, headers: {}, body: '' };
    }
    return this.error(405, 'notSupported');
  }

  private children(dir: string, url: URL): FakeResponse {
    const prefix = dir ? `${dir}/` : '';
    if (dir && ![...this.files.keys()].some((f) => f.startsWith(prefix))) return this.error(404, 'itemNotFound', 'The resource could not be found.');
    const entries = new Map<string, Record<string, unknown>>();
    for (const [path, item] of this.files) {
      if (!path.startsWith(prefix) || this.hiddenFromList.has(path)) continue;
      const rest = path.slice(prefix.length);
      const slash = rest.indexOf('/');
      if (slash < 0) entries.set(rest, this.select(this.itemJson(path, item), url));
      else entries.set(rest.slice(0, slash), { id: `DIR-${prefix}${rest.slice(0, slash)}`, name: rest.slice(0, slash), folder: { childCount: 1 } });
    }
    const all = [...entries].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => v);
    const skip = Number(url.searchParams.get('$skiptoken') ?? 0);
    const page = all.slice(skip, skip + this.pageSize);
    const next = skip + this.pageSize < all.length ? new URL(url.toString()) : undefined;
    next?.searchParams.set('$skiptoken', String(skip + this.pageSize));
    return this.json(200, { value: page, ...(next ? { '@odata.nextLink': next.toString() } : {}) });
  }

  /** Items changed since a token (latest state per item), pages of pageSize; the last page carries the delta link. */
  private delta(url: URL): FakeResponse {
    if (this.deltaUnsupported) return this.error(400, 'invalidRequest', 'Delta query is not supported for this drive.');
    const link = (seq: number) => `${GRAPH}${APPROOT}/delta?token=${seq}`;
    const token = url.searchParams.get('token') ?? '';
    if (token === 'latest') return this.json(200, { value: [], '@odata.deltaLink': link(this.seq) });
    const since = Number(token);
    if (!Number.isInteger(since) || since < 0 || since > this.seq) return this.error(410, 'resyncRequired');
    const ids = [...new Set(this.events.filter((e) => e.seq > since).map((e) => e.id))];
    const byId = new Map([...this.files].map(([p, f]) => [f.id, { p, f }]));
    const items: Record<string, unknown>[] = ids.length ? [{ id: 'APPROOT', name: this.appName, folder: { childCount: this.files.size } }] : [];
    for (const id of ids) {
      const hit = byId.get(id);
      if (hit) items.push({ id, name: hit.p.split('/').pop(), eTag: hit.f.eTag, size: Buffer.byteLength(hit.f.text, 'utf8'), file: { mimeType: 'application/octet-stream' }, parentReference: { id: 'APPROOT' } });
      else items.push({ id, name: this.gone.get(id) ?? '', deleted: { state: 'deleted' } });
    }
    const skip = Number(url.searchParams.get('$skiptoken') ?? 0);
    const page = items.slice(skip, skip + this.pageSize);
    if (skip + this.pageSize < items.length) {
      const next = new URL(url.toString());
      next.searchParams.set('$skiptoken', String(skip + this.pageSize));
      return this.json(200, { value: page, '@odata.nextLink': next.toString() });
    }
    return this.json(200, { value: page, '@odata.deltaLink': link(this.seq) });
  }

  /** $select: only the named properties (Graph leaves out the instance annotations then). */
  private select(item: Record<string, unknown>, url: URL): Record<string, unknown> {
    const sel = url.searchParams.get('$select');
    if (!sel) return item;
    const keys = new Set(sel.split(','));
    return Object.fromEntries(Object.entries(item).filter(([k]) => keys.has(k)));
  }

  private createSession(req: FakeRequest, path: string): FakeResponse {
    let behavior: UploadSession['behavior'] = 'replace';
    try {
      const b = JSON.parse(req.body ?? '{}') as { item?: Record<string, unknown> };
      const v = b.item?.['@microsoft.graph.conflictBehavior'];
      if (v === 'fail' || v === 'rename' || v === 'replace') behavior = v;
    } catch {
      return this.error(400, 'invalidRequest');
    }
    const current = this.files.get(path);
    const ifMatch = req.headers['if-match'];
    if (ifMatch !== undefined && current?.eTag !== ifMatch) return this.error(412, 'resourceModified', 'ETag does not match current item\'s value');
    if (behavior === 'fail' && current && !this.failLate) return this.error(409, 'nameAlreadyExists', 'The specified item name already exists.');
    const sid = createHash('sha256').update(`${path}${++this.n}${Math.random()}`).digest('hex').slice(0, 24);
    this.sessions.set(sid, { path, ifMatch, behavior });
    return this.json(200, { uploadUrl: `${ONEDRIVE_CONTENT}/upload/${sid}?tempauth=${sid.slice(0, 12)}`, expirationDateTime: new Date(Date.now() + 3600_000).toISOString(), nextExpectedRanges: ['0-'] });
  }
}
