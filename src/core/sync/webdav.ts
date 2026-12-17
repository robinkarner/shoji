// WebDAV as a sync location (r13-s2 requirement 3): Nextcloud, ownCloud, Koofr, Synology and other servers – address, user and
// app password (HTTP Basic). The sync folder (default SYNC_DEFAULT_DIR) lies below the address.
// - Listing: PROPFIND Depth 1 asking getetag, getcontentlength and resourcetype; the ETag is the version tag.
// - Reading: GET with If-None-Match (304 → „unchanged“).
// - Writing: PUT with If-Match (at version x) or If-None-Match: * (only new); 412 is 'conflict'. A 409 on PUT means a missing
//   parent folder (RFC 4918): the folders are made with MKCOL and the PUT is sent once more. The new ETag comes from the answer
//   (ETag or Nextcloud's OC-ETag), else from a PROPFIND Depth 0.
// - In a browser the server must allow the page's origin (CORS). A request that fails while the browser is online is reported
//   as 'cors' with a clear message – there is no way around it (no proxy) – but only as long as no request of this store got
//   an answer (R13-S2-B3): after that a failure is the network or the server, reported as 'offline'.
// - An address with user or password in it („https://anna:geheim@host/“) is refused (R13-S2-B2): the secret belongs in its own
//   field, never in the address the page shows.
// - Los 1.1-W W2 („Ordner auf diesem Server“): the address may be a path of the page's own server („/sync/“, fetch resolves it
//   against the page) – the same origin needs no CORS, so a failed request there is offline, never 'cors'. Without user and
//   password no Authorization header goes out. `label` names the store in its messages (default WEBDAV_LABEL).

import { base64Encode } from './bytes';
import { drain, encodePath, FileStoreError, type FileStore, type HttpPort, type HttpResponse, joinPath, type ReadResult, type RemoteEntry, retryAfterMs, storeError } from './fileStore';
import { utf8Encode } from './sha256';

export const WEBDAV_LABEL = 'Nextcloud/WebDAV';

export interface WebDavConfig {
  /** WebDAV address of the person's files, e.g. https://cloud.example.org/remote.php/dav/files/anna/ */
  url: string;
  user: string;
  password: string;
  /** Sync folder below the address ('' = the address itself). */
  dir: string;
  /** Name of the store in its messages (W2: the folder on this server); default WEBDAV_LABEL. */
  label?: string;
}

/** An address that is a path of the page's own server („/sync/“): same origin, resolved by fetch against the page. */
export function isSameOriginPath(url: string): boolean {
  return url.startsWith('/') && !url.startsWith('//');
}

export interface WebDavStore extends FileStore {
  /** Checks address and login (PROPFIND Depth 0) and makes the sync folder when it is missing. */
  verify(): Promise<void>;
}

/** True when the address carries a user (and maybe a password) before the host, as in „https://anna:geheim@host/…“. */
export function webDavUrlHasCredentials(input: string): boolean {
  const authority = /^(?:[a-z][a-z0-9+.-]*:\/\/)?([^/?#\s]*)/i.exec(input.trim())?.[1] ?? '';
  return authority.includes('@');
}

/** An address as typed → https URL ending with „/“ (http only for localhost); undefined when it is none or carries a login. */
export function parseWebDavUrl(input: string): string | undefined {
  let t = input.trim();
  if (!t) return undefined;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) t = `https://${t}`;
  const m = /^(https?):\/\/([^/?#\s]+)([^?#\s]*)$/i.exec(t);
  if (!m) return undefined;
  const [, scheme, host, path] = m;
  if (host.includes('@')) return undefined;
  if (scheme.toLowerCase() === 'http' && !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) return undefined;
  return `${scheme.toLowerCase()}://${host}${path.endsWith('/') ? path : `${path}/`}`;
}

// --- Multistatus (RFC 4918) without an XML library ---------------------------------------------------------------------

export interface DavEntry {
  href: string;
  etag?: string;
  size?: number;
  collection: boolean;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : all;
    }
    return ENTITIES[e.toLowerCase()] ?? all;
  });
}

/**
 * The responses of a 207 Multi-Status: href and – from the propstat with status 200 – getetag, getcontentlength and whether
 * the resource is a collection. Namespace prefixes are ignored (d:, D:, none); comments and processing instructions skipped.
 */
export function parseMultistatus(xml: string): DavEntry[] {
  const out: DavEntry[] = [];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)(?:[A-Za-z_][\w.-]*:)?([A-Za-z_][\w.-]*)[^>]*?(\/?)>|([^<]+)/g;
  let entry: DavEntry | undefined;
  let props: { etag?: string; size?: number; collection: boolean } | undefined;
  let status = '';
  let text = '';
  const stack: string[] = [];
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    const [, cdata, close, name, selfClose, chars] = m;
    if (chars !== undefined || cdata !== undefined) {
      text += chars !== undefined ? decodeEntities(chars) : cdata;
      continue;
    }
    if (!name) continue;
    const tag = name.toLowerCase();
    if (!close) {
      text = '';
      if (tag === 'response') entry = { href: '', collection: false };
      else if (tag === 'propstat') {
        props = { collection: false };
        status = '';
      } else if (tag === 'collection' && props && stack.includes('resourcetype')) props.collection = true;
      if (!selfClose) stack.push(tag);
      continue;
    }
    stack.pop();
    const value = text.trim();
    text = '';
    if (tag === 'href' && entry && !props) entry.href = value;
    else if (tag === 'status' && props) status = value;
    else if (tag === 'getetag' && props) props.etag = value;
    else if (tag === 'getcontentlength' && props) {
      const n = Number(value);
      if (Number.isFinite(n)) props.size = n;
    } else if (tag === 'propstat' && entry && props) {
      if (/\s2\d\d(\s|$)/.test(status)) {
        if (props.etag !== undefined) entry.etag = props.etag;
        if (props.size !== undefined) entry.size = props.size;
        if (props.collection) entry.collection = true;
      }
      props = undefined;
    } else if (tag === 'response' && entry) {
      if (entry.href) out.push(entry);
      entry = undefined;
    }
  }
  return out;
}

/** Path part of an href (absolute URL or path), percent-decoded, without a trailing „/“. */
function hrefPath(href: string): string {
  const path = href.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, '');
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    decoded = path;
  }
  return decoded.replace(/\/+$/, '');
}

const PROPFIND_BODY =
  '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:getetag/><d:getcontentlength/><d:resourcetype/></d:prop></d:propfind>';

export function webdavStore(cfg: WebDavConfig, http: HttpPort): WebDavStore {
  const label = cfg.label ?? WEBDAV_LABEL;
  const sameOrigin = isSameOriginPath(cfg.url);
  const base = sameOrigin ? (cfg.url.endsWith('/') ? cfg.url : `${cfg.url}/`) : (parseWebDavUrl(cfg.url) ?? cfg.url);
  // W2: no login (the folder on this server) → no Authorization header at all
  const login: Record<string, string> = cfg.user || cfg.password ? { Authorization: `Basic ${base64Encode(utf8Encode(`${cfg.user}:${cfg.password}`))}` } : {};
  const urlOf = (path: string, folder = false) => {
    const p = encodePath(joinPath(cfg.dir, path));
    return p ? `${base}${p}${folder ? '/' : ''}` : base;
  };

  /** A request of this store (opened once per session) got an answer: the server allows the page's origin. */
  let answered = false;
  const send = async (url: string, method: string, headers: Record<string, string> = {}, body?: string): Promise<HttpResponse> => {
    try {
      const res = await http.fetch(url, { method, headers: { ...login, ...headers }, ...(body === undefined ? {} : { body }), cache: 'no-store' });
      answered = true;
      return res;
    } catch {
      // in a browser that is online a blocked request is CORS (the browser hides the answer) – unless this server has answered
      // before, or it is the page's own server (W2: no CORS there): then the server or the network is gone for now
      throw storeError(http.browser && !answered && !sameOrigin && (http.isOnline?.() ?? true) ? 'cors' : 'offline', label);
    }
  };

  const failure = async (res: HttpResponse): Promise<FileStoreError> => {
    await drain(res);
    const status = res.status;
    const wait = retryAfterMs(res.headers.get('retry-after'), http.now());
    if (status === 401) return storeError('auth', label, { status });
    if (status === 403) return storeError('forbidden', label, { detail: 'kein Schreibrecht für diesen Ordner', status });
    if (status === 404) return storeError('not-found', label, { detail: 'Der Sync-Ordner', status });
    if (status === 412) return storeError('conflict', label, { status });
    if (status === 507 || status === 413) return storeError('quota', label, { status });
    if (status === 429) return storeError('rate-limit', label, { retryAfterMs: wait, status });
    if (status === 423 || status >= 500) return storeError('server', label, { detail: String(status), retryAfterMs: wait, status });
    return storeError('invalid', label, { detail: `HTTP ${status}`, status });
  };

  const propfind = async (url: string, depth: '0' | '1'): Promise<DavEntry[] | undefined> => {
    const res = await send(url, 'PROPFIND', { Depth: depth, 'Content-Type': 'application/xml; charset=utf-8' }, PROPFIND_BODY);
    if (res.status === 404) {
      await drain(res);
      return undefined;
    }
    if (res.status !== 207) throw await failure(res);
    return parseMultistatus(await res.text());
  };

  /** Makes the folders below the address from the top (405 = exists already). */
  const mkcolAbsolute = async (segments: string[]): Promise<void> => {
    for (let i = 1; i <= segments.length; i++) {
      const res = await send(`${base}${encodePath(segments.slice(0, i).join('/'))}/`, 'MKCOL');
      await drain(res);
      // 409 on MKCOL: a folder above is missing – below the address that means the address itself is wrong
      if (res.status === 409) throw storeError('not-found', label, { detail: 'Die WebDAV-Adresse', status: 409 });
      if (res.status !== 201 && res.status !== 405) throw await failure(res);
    }
  };

  const versionAfterWrite = async (res: HttpResponse, path: string): Promise<string> => {
    const etag = res.headers.get('etag') ?? res.headers.get('oc-etag');
    if (etag) return etag;
    const entries = await propfind(urlOf(path), '0');
    return entries?.[0]?.etag ?? '';
  };

  const store: WebDavStore = {
    label,

    async list(dir) {
      const url = urlOf(dir, true);
      const entries = await propfind(url, '1');
      if (!entries) return [];
      const self = hrefPath(url);
      const out: RemoteEntry[] = [];
      for (const e of entries) {
        const path = hrefPath(e.href);
        if (path === self || !path.startsWith(`${self}/`)) continue;
        const name = path.slice(self.length + 1);
        if (!name || name.includes('/')) continue;
        out.push(e.collection ? { name: `${name}/`, version: '', size: 0 } : { name, version: e.etag ?? '', size: e.size ?? 0 });
      }
      return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    },

    async read(path, knownVersion): Promise<ReadResult> {
      const res = await send(urlOf(path), 'GET', knownVersion ? { 'If-None-Match': knownVersion } : {});
      if (res.status === 304 && knownVersion) {
        await drain(res);
        return { kind: 'unchanged' };
      }
      if (res.status === 404) {
        await drain(res);
        return { kind: 'missing' };
      }
      if (res.status !== 200) throw await failure(res);
      const text = await res.text();
      return { kind: 'file', text, version: res.headers.get('etag') ?? res.headers.get('oc-etag') ?? '' };
    },

    async write(path, text, condition) {
      const headers: Record<string, string> = { 'Content-Type': 'text/plain; charset=utf-8' };
      if ('ifVersion' in condition) headers['If-Match'] = condition.ifVersion;
      if ('ifNew' in condition) headers['If-None-Match'] = '*';
      let res = await send(urlOf(path), 'PUT', headers, text);
      if (res.status === 409) {
        // RFC 4918: the parent folder is missing
        await drain(res);
        const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
        await mkcolAbsolute(joinPath(cfg.dir, parent).split('/').filter(Boolean));
        res = await send(urlOf(path), 'PUT', headers, text);
      }
      if (res.status === 200 || res.status === 201 || res.status === 204) {
        await drain(res);
        return { version: await versionAfterWrite(res, path) };
      }
      throw await failure(res);
    },

    async remove(path, version) {
      const res = await send(urlOf(path), 'DELETE', version ? { 'If-Match': version } : {});
      if (res.status === 200 || res.status === 204 || res.status === 404) {
        await drain(res);
        return;
      }
      throw await failure(res);
    },

    async verify() {
      const entries = await propfind(base, '0');
      if (!entries) throw storeError('not-found', label, { detail: 'Die WebDAV-Adresse', status: 404 });
      if (cfg.dir) await mkcolAbsolute(cfg.dir.split('/'));
    },
  };
  return store;
}
