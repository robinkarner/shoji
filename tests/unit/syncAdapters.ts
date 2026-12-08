// The storage adapters of the conformance series (r13-su1, ADR 0023): one list, the same cases for each
// (tests/unit/syncConformance.test.ts). Each entry builds a fresh, empty place („bed“) and hands out one transport per device
// over it – as the app builds them: the HTTP providers through their store, retryingStore (waits recorded, no real sleep) and
// httpTransport; the folder in the browser through fsaTransport; the reference store is the core's MemoryTransport. The difficult
// stand-in (late listings up to 10 s, conflict copies, duplicate and swapped delivery) is HARD_ADAPTER.
// r13-sic1: the iOS folder is the eighth entry – folderTransport over the module double tests/fakes/icloudFolder.ts, as the app
// builds it over the Swift module.

import { type DropboxStore, dropboxStore } from '../../src/core/sync/dropbox';
import { type FileStore, type HttpFetch, type HttpPort, retryingStore } from '../../src/core/sync/fileStore';
import { folderTransport, SYNC_FOLDER_HANDLE } from '../../src/core/sync/folderStore';
import { GDRIVE_LISTING_MAX_AGE_MS, type GdriveStore, gdriveStore } from '../../src/core/sync/gdrive';
import { githubStore } from '../../src/core/sync/github';
import { httpTransport } from '../../src/core/sync/httpTransport';
import { type OneDriveStore, onedriveStore } from '../../src/core/sync/onedrive';
import { MemoryTransport, type SyncTransport } from '../../src/core/sync/transport';
import { webdavStore } from '../../src/core/sync/webdav';
import { fsaTransport } from '../../src/platform/sync/transport.web';
import { CloudFolder } from '../fakes/cloudFolder';
import { FakeDir } from '../fakes/fsaFolder';
import { googleError } from '../fakes/gdriveFake';
import { IcloudWorld } from '../fakes/icloudFolder';
import { FakeGitHub, type FakeRequest, type FakeResponse } from '../fakes/githubFake';
import { FakeDav, WEBDAV_BASE, WEBDAV_PASSWORD, WEBDAV_USER } from '../fakes/webdavFake';
import { answerDouble } from '../web/oauthDoubles';
import { type CloudProvider, cloud, signedIn, tokensOf } from './oauthCloud';

export const T0 = Date.UTC(2026, 10, 13, 9, 0, 0);

/** Faults of an HTTP provider, in its own wording. */
export type HttpFaultKind = 'auth' | 'forbidden' | 'rate-limit' | 'race' | 'offline' | 'lost-answer';

export interface HttpFaults {
  /**
   * The next `times` API requests (`on: 'write'` only uploads) fail so; `times` Infinity = until clear(). 'lost-answer': the
   * request reaches the store, the answer is lost (the network broke after the upload – also when the app went to the
   * background). 'race' (GitHub): another device committed at the same moment (409).
   */
  fault(kind: HttpFaultKind, opts?: { on?: 'write' | 'any'; times?: number; retryAfterS?: number }): void;
  clear(): void;
}

export interface FolderFaults {
  /** The permission to the folder is gone until clear(). */
  deny(): void;
  clear(): void;
  /** How a run ends then (browser: NotAllowedError; iOS: the store's 'forbidden', „Ordner neu wählen“). */
  deniedAs: Record<string, unknown>;
}

export interface StorageBed {
  /** The transport of one device (its own caches where the adapter keeps some). */
  device(name: string): SyncTransport;
  /** The bed's clock (ms); the devices' runs use it. */
  now(): number;
  /** Time passes (a delayed store delivers what is due). */
  wait(ms: number): Promise<void>;
  /** Everything written so far has arrived everywhere (late listings). */
  settle(): Promise<void>;
  /** Every file the place holds now, path below the sync folder → text. */
  dump(): Map<string, string>;
  /** A file put in or changed behind the devices' backs (another program, a second writer, the cloud client). */
  put(path: string, text: string): void;
  /** Removes a file behind the devices' backs (a missing one is no error). */
  remove(path: string): void;
  /** The content of `path` is not on the devices yet (folder adapters): listed, reading waits. */
  placeholder?(path: string): void;
  /** Its content arrived. */
  download?(path: string): void;
  http?: HttpFaults;
  folder?: FolderFaults;
  /** Waits retryingStore took (ms). */
  readonly sleeps: number[];
}

export interface StorageAdapter {
  name: string;
  kind: 'http' | 'folder' | 'memory';
  /** „Only when missing“ is atomic: of two devices creating at the same moment exactly one succeeds. */
  atomicCreate: boolean;
  /** Writes carry a condition (version): a second writer of the same file is a conflict, never overwritten. */
  conditionalWrites: boolean;
  /** The listing may lag behind other devices (ADR 0023: delayedListing). */
  delayedListing: boolean;
  /** A folder whose permission the person can withdraw (its bed has `folder`). */
  revocable?: boolean;
  create(): Promise<StorageBed>;
}

// --- HTTP ----------------------------------------------------------------------------------------------------------------

interface Rule {
  kind: HttpFaultKind;
  on: 'write' | 'any';
  left: number;
  retryAfterS?: number;
}

interface Dialect {
  /** A request to the provider's API (not the sign-in). */
  isApi(req: FakeRequest): boolean;
  /** An upload (the request that changes a file). */
  isWrite(req: FakeRequest): boolean;
  /** The provider's answer for a fault. */
  answer(kind: 'auth' | 'forbidden' | 'rate-limit' | 'race', retryAfterS: number): FakeResponse;
}

const json = (status: number, value: unknown, headers: Record<string, string> = {}): FakeResponse => ({
  status,
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(value),
});

/** A clock that only moves when told. */
function manualClock(start = T0) {
  let now = start;
  return { now: () => now, advance: (ms: number) => void (now += ms) };
}

/** fetch over a stand-in's handler with the bed's faults. Natively (browser false): a failed request is offline, never CORS. */
function faultyPort(handle: (r: FakeRequest) => FakeResponse, dialect: Dialect, now: () => number): { http: HttpPort; faults: HttpFaults } {
  const rules: Rule[] = [];
  const fetch: HttpFetch = async (url, init) => {
    const req: FakeRequest = { method: init.method, url, headers: init.headers, body: init.body };
    const rule = dialect.isApi(req) ? rules.find((r) => r.left > 0 && (r.on === 'any' || dialect.isWrite(req))) : undefined;
    if (rule) rule.left--;
    if (rule?.kind === 'offline') throw new TypeError('Failed to fetch');
    let r: FakeResponse;
    if (rule && rule.kind !== 'lost-answer') r = dialect.answer(rule.kind, rule.retryAfterS ?? 3);
    else {
      r = handle(req);
      if (rule?.kind === 'lost-answer') throw new TypeError('Failed to fetch');
    }
    return { status: r.status, headers: { get: (h: string) => r.headers[h.toLowerCase()] ?? null }, text: async () => r.body };
  };
  const faults: HttpFaults = {
    fault: (kind, opts = {}) => void rules.push({ kind, on: opts.on ?? 'any', left: opts.times ?? 1, ...(opts.retryAfterS !== undefined ? { retryAfterS: opts.retryAfterS } : {}) }),
    clear: () => void rules.splice(0),
  };
  return { http: { fetch, now, browser: false, isOnline: () => true }, faults };
}

/** What every HTTP bed shares: one store per device, through retryingStore (waits recorded) and httpTransport. */
function httpBed(o: {
  storeFor: (device: string) => FileStore;
  clock: ReturnType<typeof manualClock>;
  faults: HttpFaults;
  dump(): Map<string, string>;
  put(path: string, text: string): void;
  remove(path: string): void;
  /** How long a listing may lag here (Google Drive keeps its listing up to GDRIVE_LISTING_MAX_AGE_MS). */
  settleMs?: number;
}): StorageBed {
  const sleeps: number[] = [];
  return {
    device: (name) => httpTransport(retryingStore(o.storeFor(name), { sleep: async (ms) => void sleeps.push(ms), random: () => 0.5 })),
    now: o.clock.now,
    wait: async (ms) => o.clock.advance(ms),
    settle: async () => o.clock.advance((o.settleMs ?? 0) + 1),
    dump: o.dump,
    put: o.put,
    remove: o.remove,
    http: o.faults,
    sleeps,
  };
}

const GH_DIR = 'shoji';

const github: StorageAdapter = {
  name: 'GitHub',
  kind: 'http',
  atomicCreate: true,
  conditionalWrites: true,
  delayedListing: false,
  async create() {
    const gh = new FakeGitHub();
    const clock = manualClock();
    const { http, faults } = faultyPort((r) => gh.handle(r), {
      isApi: () => true,
      isWrite: (r) => r.method === 'PUT',
      answer: (kind, s) =>
        kind === 'auth'
          ? json(401, { message: 'Bad credentials' })
          : kind === 'forbidden'
            ? json(403, { message: 'Resource not accessible by personal access token' })
            : kind === 'rate-limit'
              ? json(429, { message: 'API rate limit exceeded' }, { 'retry-after': String(s) })
              : json(409, { message: 'is at 1111111 but expected 2222222' }),
    }, clock.now);
    const prefix = `${GH_DIR}/`;
    return httpBed({
      storeFor: (device) => githubStore({ owner: gh.owner, repo: gh.repo, dir: GH_DIR, token: gh.token, author: device }, http),
      clock,
      faults,
      dump: () => new Map([...gh.files].filter(([p]) => p.startsWith(prefix)).map(([p, f]) => [p.slice(prefix.length), f.text])),
      put: (path, text) => void gh.put(`${prefix}${path}`, text),
      remove: (path) => void gh.files.delete(`${prefix}${path}`),
    });
  },
};

const DAV_DIR = 'Shoji';

const webdav: StorageAdapter = {
  name: 'WebDAV',
  kind: 'http',
  atomicCreate: true,
  conditionalWrites: true,
  delayedListing: false,
  async create() {
    const dav = new FakeDav();
    dav.dirs.add(DAV_DIR);
    const clock = manualClock();
    const handle = (r: FakeRequest): FakeResponse => {
      const h = Object.fromEntries(Object.entries(r.headers).map(([k, v]) => [k.toLowerCase(), v]));
      const res = dav.handle(r.url, r.method, h, r.body);
      return { status: res.status, headers: res.headers ?? {}, body: res.body ?? '' };
    };
    const { http, faults } = faultyPort(handle, {
      isApi: () => true,
      isWrite: (r) => r.method === 'PUT',
      answer: (kind, s): FakeResponse => (kind === 'auth' ? { status: 401, headers: {}, body: '' } : kind === 'forbidden' ? { status: 403, headers: {}, body: '' } : { status: 429, headers: { 'retry-after': String(s) }, body: '' }),
    }, clock.now);
    const prefix = `${DAV_DIR}/`;
    return httpBed({
      storeFor: () => webdavStore({ url: WEBDAV_BASE, user: WEBDAV_USER, password: WEBDAV_PASSWORD, dir: DAV_DIR }, http),
      clock,
      faults,
      dump: () => new Map([...dav.files].filter(([p]) => p.startsWith(prefix)).map(([p, f]) => [p.slice(prefix.length), f.text])),
      put: (path, text) => dav.put(`${prefix}${path}`, text),
      remove: (path) => void dav.files.delete(`${prefix}${path}`),
    });
  },
};

const LOGIN_HOSTS = new Set(['login.microsoftonline.com', 'www.dropbox.com', 'accounts.google.com', 'oauth2.googleapis.com', 'openidconnect.googleapis.com']);
const isOAuthApi = (r: FakeRequest) => {
  const u = new URL(r.url);
  return !LOGIN_HOSTS.has(u.host) && !(u.host === 'api.dropboxapi.com' && u.pathname.startsWith('/oauth2/'));
};

const OAUTH_ANSWERS: Record<CloudProvider, Dialect['answer']> = {
  dropbox: (kind, s) =>
    kind === 'auth'
      ? json(401, { error_summary: 'expired_access_token/', error: { '.tag': 'expired_access_token' } })
      : kind === 'forbidden'
        ? json(403, { error_summary: 'no_write_permission/', error: { '.tag': 'no_write_permission' } })
        : json(429, { error_summary: 'too_many_requests/', error: { '.tag': 'too_many_requests' } }, { 'retry-after': String(s) }),
  onedrive: (kind, s) =>
    kind === 'auth'
      ? json(401, { error: { code: 'InvalidAuthenticationToken', message: 'Access token has expired.' } })
      : kind === 'forbidden'
        ? json(403, { error: { code: 'accessDenied', message: 'Access denied' } })
        : json(429, { error: { code: 'activityLimitReached', message: 'Too many requests' } }, { 'retry-after': String(s) }),
  gdrive: (kind, s) => (kind === 'auth' ? googleError(401, 'authError') : kind === 'forbidden' ? googleError(403, 'insufficientFilePermissions') : googleError(429, 'rateLimitExceeded', { 'retry-after': String(s) })),
};

const OAUTH_WRITE: Record<CloudProvider, (r: FakeRequest) => boolean> = {
  dropbox: (r) => r.url.includes('/files/upload'),
  onedrive: (r) => r.method === 'PUT',
  gdrive: (r) => r.url.startsWith('https://www.googleapis.com/upload/'),
};

function oauthAdapter(provider: CloudProvider, name: string): StorageAdapter {
  return {
    name,
    kind: 'http',
    atomicCreate: true,
    conditionalWrites: true,
    delayedListing: false,
    async create() {
      const clock = manualClock();
      const c = cloud({ now: clock.now });
      const spec = await signedIn(c, provider);
      const doubles = { ms: c.ms, onedrive: c.od, dbxLogin: c.dl, dropbox: c.db, gLogin: c.gl, gdrive: c.gd };
      const { http, faults } = faultyPort((r) => answerDouble(doubles, r), { isApi: isOAuthApi, isWrite: OAUTH_WRITE[provider], answer: OAUTH_ANSWERS[provider] }, clock.now);
      const storeFor = (): OneDriveStore | DropboxStore | GdriveStore => {
        const cfg = { tokens: tokensOf(c, new Map())(spec), accountId: spec.accountId, account: spec.account };
        return provider === 'gdrive' ? gdriveStore(cfg, http) : provider === 'onedrive' ? onedriveStore(cfg, http) : dropboxStore(cfg, http);
      };
      const files = (): Map<string, string> => {
        if (provider === 'onedrive') return new Map([...c.od.files].map(([p, f]) => [p, f.text]));
        if (provider === 'dropbox') return new Map([...c.db.files.values()].map((f) => [f.display.replace(/^\//, ''), f.text]));
        const out = new Map<string, string>();
        for (const f of c.gd.files.values()) if (!out.has(f.name)) out.set(f.name, c.gd.named(f.name)[0].text);
        return out;
      };
      return httpBed({
        storeFor,
        clock,
        faults,
        settleMs: provider === 'gdrive' ? GDRIVE_LISTING_MAX_AGE_MS : 0,
        dump: files,
        put: (path, text) => {
          if (provider === 'gdrive' && c.gd.named(path).length) c.gd.update(path, text);
          else if (provider === 'gdrive') c.gd.put(path, text);
          else if (provider === 'onedrive') c.od.put(path, text);
          else c.db.put(path, text);
        },
        remove: (path) => {
          if (provider === 'onedrive') c.od.files.delete(path);
          else if (provider === 'dropbox') c.db.files.delete(`/${path}`.toLowerCase());
          else for (const f of c.gd.named(path)) c.gd.drop(f.id);
        },
      });
    },
  };
}

// --- Folders and the reference ---------------------------------------------------------------------------------------------

/** The core's MemoryTransport: the reference every adapter is measured against (no delays, no faults). */
const reference: StorageAdapter = {
  name: 'Referenzspeicher',
  kind: 'memory',
  atomicCreate: true,
  conditionalWrites: false,
  delayedListing: false,
  async create() {
    const m = new MemoryTransport();
    const clock = manualClock();
    const where = (path: string): [Map<string, string>, string] =>
      path.startsWith('log/') ? [m.logs, path.slice(4)] : path.startsWith('snapshot/') ? [m.snapshots, path.slice(9)] : [m.files, path];
    return {
      device: () => m,
      now: clock.now,
      wait: async (ms) => clock.advance(ms),
      settle: async () => clock.advance(1),
      dump: () => new Map([...[...m.logs].map(([n, t]) => [`log/${n}`, t] as const), ...[...m.snapshots].map(([n, t]) => [`snapshot/${n}`, t] as const), ...m.files]),
      put: (path, text) => {
        const [map, key] = where(path);
        map.set(key, text);
      },
      remove: (path) => {
        const [map, key] = where(path);
        map.delete(key);
      },
      sleeps: [],
    };
  },
};

/** The folder in the browser (File System Access API) over a folder in memory, as a cloud client keeps it (Windows, Mac). */
const webFolder: StorageAdapter = {
  name: 'Ordner im Web',
  kind: 'folder',
  atomicCreate: false, // the File System Access API has no exclusive create (ADR 0023, Befund R13-SU1-B1)
  conditionalWrites: false,
  delayedListing: true,
  revocable: true,
  async create() {
    const root = new FakeDir('iCloud Drive/Shoji');
    const clock = manualClock();
    /** Content of the files that are only placeholders now (it comes back on download). */
    const away = new Map<string, string>();
    return {
      device: () => fsaTransport(root),
      now: clock.now,
      wait: async (ms) => clock.advance(ms),
      settle: async () => clock.advance(1),
      dump: () => new Map([...root.dump()].filter(([p]) => !p.split('/').pop()!.endsWith('.icloud'))),
      put: (path, text) => void root.put(path, text),
      remove: (path) => root.remove(path),
      placeholder: (path) => {
        away.set(path, root.fileAt(path)?.text ?? '');
        root.placeholder(path);
      },
      download: (path) => {
        const at = path.lastIndexOf('/');
        root.remove(`${at < 0 ? '' : path.slice(0, at + 1)}.${path.slice(at + 1)}.icloud`);
        root.put(path, away.get(path) ?? '');
        away.delete(path);
      },
      folder: {
        deny: () => void (root.denied = true),
        clear: () => void (root.denied = false),
        deniedAs: { name: 'NotAllowedError' },
      },
      sleeps: [],
    };
  },
};

/** A bed over a CloudFolder; `options` make it the difficult stand-in or the plain folder double. */
export function cloudFolderBed(folder: CloudFolder): StorageBed {
  return {
    device: (name) => folder.view(name),
    now: () => folder.now,
    wait: async (ms) => folder.advance(ms),
    settle: async () => folder.settle(),
    dump: () => folder.dump(),
    put: (path, text) => folder.put(path, text),
    remove: (path) => void folder.files.delete(path),
    placeholder: (path) => folder.placeholder(path),
    download: (path) => folder.download(path),
    sleeps: [],
  };
}

/** The difficult stand-in (r13-su1 requirement 3): listings up to 10 s late, conflict copies „(1)“, duplicate and swapped delivery. */
export const HARD_ADAPTER: StorageAdapter = {
  name: 'Schwierige Attrappe',
  kind: 'folder',
  atomicCreate: false,
  conditionalWrites: false,
  delayedListing: true,
  create: async () => cloudFolderBed(new CloudFolder({ maxDelayMs: 10_000, conflictCopies: true, duplicates: true, seed: 11 })),
};

/** A bed over an iCloud world: each device's transport is folderTransport over its module (the sync folder restored). */
export function icloudBed(world: IcloudWorld): StorageBed {
  return {
    device: (name) => folderTransport(world.device(name), SYNC_FOLDER_HANDLE, { label: 'iCloud Drive', after: world.after }),
    now: () => world.now,
    wait: async (ms) => world.advance(ms),
    settle: async () => world.settle(),
    dump: () => world.dump(),
    put: (path, text) => world.put(path, text),
    remove: (path) => world.remove(path),
    placeholder: (path) => world.placeholder(path),
    download: (path) => world.download(path),
    folder: {
      deny: () => void (world.denied = true),
      clear: () => void (world.denied = false),
      deniedAs: { kind: 'forbidden' },
    },
    sleeps: [],
  };
}

/**
 * The iCloud folder on iOS (r13-sic1): listings up to 10 s late, a write meeting an unseen foreign version wins and leaves the
 * other as a conflict version. „Only when missing“ is atomic on one device but not across devices (each writes its local copy).
 */
export const ICLOUD_ADAPTER: StorageAdapter = {
  name: 'iCloud-Ordner',
  kind: 'folder',
  atomicCreate: false,
  conditionalWrites: false,
  delayedListing: true,
  revocable: true,
  create: async () => icloudBed(new IcloudWorld({ maxDelayMs: 10_000, seed: 13 })),
};

/** The eight stores of 1.0 and 1.1 (AZ-1). */
export const STORAGE_ADAPTERS: StorageAdapter[] = [reference, github, webdav, oauthAdapter('dropbox', 'Dropbox'), oauthAdapter('onedrive', 'OneDrive'), oauthAdapter('gdrive', 'Google Drive'), webFolder, ICLOUD_ADAPTER];
