// A stand-in for the GitHub REST API (r13-s2): the parts of the Contents API the sync uses, after the shapes in GitHub's docs –
// repo info, folder listings (array), files as JSON with base64 content (above `rawAbove` bytes without content: only the raw
// media type carries it), PUT with the blob SHA as condition (wrong SHA → 409, missing SHA on an existing file → 422), DELETE,
// ETags with If-None-Match → 304, rate-limit headers, Bearer token (else 401), CORS for the browser. Shared by Vitest
// (tests/unit/syncGithub.test.ts) and Playwright (tests/web/r13-s2.spec.ts, through page.route). Node only (Buffer).

export interface FakeRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
}

export interface FakeResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

interface FakeFile {
  text: string;
  sha: string;
}

export interface FakeGitHubOptions {
  owner?: string;
  repo?: string;
  token?: string;
  private?: boolean;
  push?: boolean;
  /** Files above this many bytes come as JSON without content (GitHub: 1 MB). */
  rawAbove?: number;
}

/** FNV-1a over a text → hex (a stable ETag for a body). */
function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-expose-headers': 'ETag, Retry-After, X-RateLimit-Remaining, X-RateLimit-Reset',
};

export class FakeGitHub {
  readonly owner: string;
  readonly repo: string;
  token: string;
  isPrivate: boolean;
  push: boolean;
  rawAbove: number;
  /** Files by path from the repo root. */
  readonly files = new Map<string, FakeFile>();
  /** Every request as „METHOD path[?raw]“ (OPTIONS left out). */
  readonly log: string[] = [];
  /** Commit messages of PUT and DELETE. */
  readonly commits: string[] = [];
  /** Paths that a listing leaves out (eventual consistency right after a write). */
  readonly hiddenFromList = new Set<string>();
  /** Answers given instead of the next requests (429, 503 …). */
  readonly failures: FakeResponse[] = [];
  rateRemaining = 5000;
  private shaCount = 0;

  constructor(o: FakeGitHubOptions = {}) {
    this.owner = o.owner ?? 'anna';
    this.repo = o.repo ?? 'kalender-sync';
    this.token = o.token ?? 'github_pat_test';
    this.isPrivate = o.private ?? true;
    this.push = o.push ?? true;
    this.rawAbove = o.rawAbove ?? 1024 * 1024;
  }

  /** Puts a file as if another client had committed it. */
  put(path: string, text: string): string {
    const sha = this.nextSha();
    this.files.set(path, { text, sha });
    return sha;
  }

  /** Requests of a kind since `from` (index into log). */
  count(pattern: RegExp, from = 0): number {
    return this.log.slice(from).filter((l) => pattern.test(l)).length;
  }

  private nextSha(): string {
    this.shaCount++;
    return this.shaCount.toString(16).padStart(40, '0');
  }

  private json(status: number, value: unknown, extra: Record<string, string> = {}): FakeResponse {
    const body = JSON.stringify(value);
    return { status, headers: { 'content-type': 'application/json; charset=utf-8', ...this.rate(), ...extra }, body };
  }

  private rate(): Record<string, string> {
    return { 'x-ratelimit-remaining': String(this.rateRemaining), 'x-ratelimit-reset': '4102444800' };
  }

  /** ETag answer: 304 when the client already has this body. */
  private tagged(req: FakeRequest, value: unknown): FakeResponse {
    const body = JSON.stringify(value);
    const etag = `W/"${fnv(body)}"`;
    if (req.headers['if-none-match'] === etag) return { status: 304, headers: { etag, ...this.rate() }, body: '' };
    return { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', etag, ...this.rate() }, body };
  }

  handle(raw: FakeRequest): FakeResponse {
    const req: FakeRequest = { ...raw, headers: Object.fromEntries(Object.entries(raw.headers).map(([k, v]) => [k.toLowerCase(), v])) };
    const withCors = (r: FakeResponse): FakeResponse => ({ ...r, headers: { ...CORS, ...r.headers } });
    if (req.method === 'OPTIONS') {
      return withCors({
        status: 204,
        headers: { 'access-control-allow-methods': 'GET, PUT, DELETE', 'access-control-allow-headers': 'Authorization, Accept, Content-Type, If-None-Match, X-GitHub-Api-Version', 'access-control-max-age': '600' },
        body: '',
      });
    }
    return withCors(this.route(req));
  }

  private route(req: FakeRequest): FakeResponse {
    const url = new URL(req.url);
    const raw = (req.headers.accept ?? '').includes('raw');
    this.log.push(`${req.method} ${decodeURIComponent(url.pathname)}${raw ? '?raw' : ''}`);
    const failure = this.failures.shift();
    if (failure) return failure;
    if (req.headers.authorization !== `Bearer ${this.token}`) return this.json(401, { message: 'Bad credentials', status: '401' });
    this.rateRemaining = Math.max(0, this.rateRemaining - 1);
    const repoPath = `/repos/${this.owner}/${this.repo}`;
    if (url.pathname === repoPath && req.method === 'GET') {
      return this.json(200, { full_name: `${this.owner}/${this.repo}`, private: this.isPrivate, default_branch: 'main', permissions: { admin: false, push: this.push, pull: true } });
    }
    const prefix = `${repoPath}/contents`;
    if (!url.pathname.startsWith(prefix)) return this.json(404, { message: 'Not Found' });
    const path = url.pathname
      .slice(prefix.length)
      .split('/')
      .filter(Boolean)
      .map(decodeURIComponent)
      .join('/');
    switch (req.method) {
      case 'GET':
        return this.get(req, path, raw);
      case 'PUT':
        return this.putFile(req, path);
      case 'DELETE':
        return this.deleteFile(req, path);
    }
    return this.json(405, { message: 'Method not allowed' });
  }

  private get(req: FakeRequest, path: string, raw: boolean): FakeResponse {
    const file = this.files.get(path);
    if (file) {
      if (raw) return { status: 200, headers: { 'content-type': 'application/vnd.github.raw+json', ...this.rate() }, body: file.text };
      const bytes = Buffer.byteLength(file.text, 'utf8');
      const big = bytes > this.rawAbove;
      const content = big ? '' : (Buffer.from(file.text, 'utf8').toString('base64').match(/.{1,60}/g) ?? []).join('\n');
      return this.tagged(req, { type: 'file', encoding: big ? 'none' : 'base64', size: bytes, name: path.split('/').pop(), path, sha: file.sha, content });
    }
    const dir = path ? `${path}/` : '';
    const children = new Map<string, { type: 'file' | 'dir'; sha: string; size: number }>();
    for (const [p, f] of this.files) {
      if (!p.startsWith(dir) || this.hiddenFromList.has(p)) continue;
      const rest = p.slice(dir.length);
      const slash = rest.indexOf('/');
      if (slash < 0) children.set(rest, { type: 'file', sha: f.sha, size: Buffer.byteLength(f.text, 'utf8') });
      else children.set(rest.slice(0, slash), { type: 'dir', sha: 'tree', size: 0 });
    }
    const exists = path === '' ? this.files.size > 0 : [...this.files.keys()].some((p) => p.startsWith(dir));
    if (!exists) return this.json(404, { message: path === '' ? 'This repository is empty.' : 'Not Found' });
    const list = [...children]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, c]) => ({ name, path: `${dir}${name}`, type: c.type, sha: c.sha, size: c.size }));
    return this.tagged(req, list);
  }

  private body(req: FakeRequest): { message?: string; content?: string; sha?: string } {
    try {
      return JSON.parse(req.body ?? '{}') as { message?: string; content?: string; sha?: string };
    } catch {
      return {};
    }
  }

  private putFile(req: FakeRequest, path: string): FakeResponse {
    const b = this.body(req);
    if (typeof b.message !== 'string' || typeof b.content !== 'string') return this.json(422, { message: 'Invalid request.' });
    if (!this.push) return this.json(403, { message: 'Resource not accessible by personal access token' });
    const current = this.files.get(path);
    if (current && b.sha === undefined) return this.json(422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' });
    if (current && b.sha !== current.sha) return this.json(409, { message: `${path} does not match ${b.sha}` });
    if (!current && b.sha !== undefined) return this.json(422, { message: 'Invalid request.\n\n"sha" does not match.' });
    const text = Buffer.from(b.content, 'base64').toString('utf8');
    const sha = this.nextSha();
    this.files.set(path, { text, sha });
    this.commits.push(b.message);
    return this.json(current ? 200 : 201, { content: { name: path.split('/').pop(), path, sha, size: Buffer.byteLength(text, 'utf8') }, commit: { message: b.message } });
  }

  private deleteFile(req: FakeRequest, path: string): FakeResponse {
    const b = this.body(req);
    const current = this.files.get(path);
    if (!current) return this.json(404, { message: 'Not Found' });
    if (b.sha !== current.sha) return this.json(409, { message: `${path} does not match ${b.sha}` });
    this.files.delete(path);
    this.commits.push(b.message ?? '');
    return this.json(200, { content: null, commit: { message: b.message } });
  }
}
