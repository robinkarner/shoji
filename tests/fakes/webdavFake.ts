// A stand-in for a WebDAV server after RFC 4918 and what Nextcloud answers (r13-s2; moved here from syncWebdav.test.ts in
// r13-su1 so the storage conformance series (tests/unit/syncConformance.test.ts) uses the same one): PROPFIND Depth 0/1 (207
// Multi-Status, getetag, getcontentlength, resourcetype), GET with If-None-Match (304), PUT with If-Match / If-None-Match: *
// (412), 409 for a missing parent, MKCOL (201, 405 exists), DELETE, HTTP Basic (401), OC-ETag. Errors to switch on
// (`failures`), every request in `log` as „METHOD path“. Node only (Buffer).

import type { HttpFetch } from '../../src/core/sync/fileStore';

export const WEBDAV_BASE = 'https://cloud.example.org/remote.php/dav/files/anna/';
export const WEBDAV_USER = 'anna';
export const WEBDAV_PASSWORD = 'app-pass-wört';
const AUTH = `Basic ${Buffer.from(`${WEBDAV_USER}:${WEBDAV_PASSWORD}`).toString('base64')}`;

export interface DavRes {
  status: number;
  headers?: Record<string, string>;
  body?: string;
}

/** WebDAV stand-in: files and folders by path below WEBDAV_BASE's path. */
export class FakeDav {
  readonly files = new Map<string, { text: string; etag: string }>();
  readonly dirs = new Set<string>(['']);
  readonly log: string[] = [];
  readonly failures: DavRes[] = [];
  etagOnPut = true;
  private n = 0;
  readonly root = new URL(WEBDAV_BASE).pathname;

  fetch: HttpFetch = async (url, init) => {
    const r = this.handle(url, init.method, Object.fromEntries(Object.entries(init.headers).map(([k, v]) => [k.toLowerCase(), v])), init.body);
    return { status: r.status, headers: { get: (n: string) => r.headers?.[n.toLowerCase()] ?? null }, text: async () => r.body ?? '' };
  };

  private tag(): string {
    return `"e${++this.n}"`;
  }

  private parent(p: string): string {
    return p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
  }

  /** Puts a file straight into the store (another program, a second writer), with its parent folders and a fresh ETag. */
  put(path: string, text: string): void {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i++) this.dirs.add(parts.slice(0, i).join('/'));
    this.files.set(path, { text, etag: this.tag() });
  }

  handle(url: string, method: string, h: Record<string, string>, body?: string): DavRes {
    const path = decodeURIComponent(new URL(url).pathname.slice(this.root.length)).replace(/\/$/, '');
    this.log.push(`${method} ${path}`);
    const failure = this.failures.shift();
    if (failure) return failure;
    if (h.authorization !== AUTH) return { status: 401 };
    const file = this.files.get(path);
    switch (method) {
      case 'PROPFIND': {
        if (!file && !this.dirs.has(path)) return { status: 404 };
        const entry = (p: string) => {
          const f = this.files.get(p);
          const href = `${this.root}${p.split('/').filter(Boolean).map(encodeURIComponent).join('/')}${f ? '' : p ? '/' : ''}`;
          const props = f ? `<d:getetag>${f.etag.replace(/"/g, '&quot;')}</d:getetag><d:getcontentlength>${Buffer.byteLength(f.text)}</d:getcontentlength><d:resourcetype/>` : '<d:resourcetype><d:collection/></d:resourcetype>';
          return `<d:response><d:href>${href}</d:href><d:propstat><d:prop>${props}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat><d:propstat><d:prop><d:quota/></d:prop><d:status>HTTP/1.1 404 Not Found</d:status></d:propstat></d:response>`;
        };
        const children =
          h.depth === '1' && !file
            ? [...new Set([...this.files.keys(), ...this.dirs].filter((p) => p !== path && this.parent(p) === path))]
            : [];
        return { status: 207, body: `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">${[path, ...children].map(entry).join('')}</d:multistatus>` };
      }
      case 'GET':
        if (!file) return { status: 404 };
        if (h['if-none-match'] === file.etag) return { status: 304 };
        return { status: 200, headers: { etag: file.etag }, body: file.text };
      case 'PUT': {
        if (!this.dirs.has(this.parent(path))) return { status: 409 };
        if (h['if-none-match'] === '*' && file) return { status: 412 };
        if (h['if-match'] && h['if-match'] !== file?.etag) return { status: 412 };
        const etag = this.tag();
        this.files.set(path, { text: body ?? '', etag });
        return { status: file ? 204 : 201, headers: this.etagOnPut ? { 'oc-etag': etag } : {} };
      }
      case 'MKCOL':
        if (this.dirs.has(path) || file) return { status: 405 };
        if (!this.dirs.has(this.parent(path))) return { status: 409 };
        this.dirs.add(path);
        return { status: 201 };
      case 'DELETE':
        if (!file) return { status: 404 };
        if (h['if-match'] && h['if-match'] !== file.etag) return { status: 412 };
        this.files.delete(path);
        return { status: 204 };
    }
    return { status: 405 };
  }
}
