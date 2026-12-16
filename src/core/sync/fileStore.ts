// Remote file storage of the sync (r13-s2 requirement 1): the small interface every HTTP provider implements (GitHub,
// WebDAV; OneDrive, Dropbox and Google Drive since S3) and what all of them share – error kinds with German messages,
// retries with back-off for rate limits and busy servers, a limit on concurrent requests and the minimal fetch shape the
// adapters use. Pure TypeScript: the platform hands in fetch, the clock, sleep and randomness (the core stays deterministic).
// - list(dir): entries of one folder with a version tag (GitHub blob SHA, WebDAV ETag) and size; a missing folder is empty.
// - read(path, knownVersion): the file, „missing“, or „unchanged“ when the store can tell that knownVersion is current.
// - write(path, text, condition): whole file; only when it is still at version x (ifVersion), only when it does not exist yet
//   (ifNew) or unconditionally (overwrite). A failed condition is the error kind 'conflict'.
// - remove(path, version?): deletes one file; a missing file is no error.
// - changes?(token?) (r13-s3a A10, optional): what changed since `token` – only where the provider says it cheaply (OneDrive
//   delta, Dropbox list_folder/continue); without a token only the start value.

/**
 * r13-su1: 'waiting' = a file is listed but its content is not on this device yet (a cloud placeholder) – never read as missing
 * or empty; the run ends and the next one tries again (ADR 0023, storage contract).
 */
export type FileStoreErrorKind = 'auth' | 'forbidden' | 'quota' | 'rate-limit' | 'conflict' | 'offline' | 'cors' | 'not-found' | 'server' | 'invalid' | 'waiting';

export interface RemoteEntry {
  /** Name inside its folder; a subfolder ends with "/". */
  name: string;
  /** Version tag (GitHub blob SHA, WebDAV ETag); '' for a folder or when the store gives none. */
  version: string;
  size: number;
  /** r13-sic2: a folder kept in step by iCloud (folderStore) – where the content is; absent = here (every HTTP store). */
  state?: 'local' | 'cloud' | 'loading';
  /** r13-sic2: iCloud's upload state of the file; absent = the store gives none. */
  upload?: 'uploaded' | 'uploading' | 'error' | 'unknown';
  uploadError?: 'quota' | 'server' | 'unavailable' | 'other';
  /** r13-sic2: unresolved conflict versions of the file (NSFileVersion); each is listed as an entry of its own as well. */
  conflicts?: number;
  /** r13-sic2: this entry is such a conflict version (conflictVersionName), not a file of its own. */
  conflictVersion?: boolean;
}

export type ReadResult = { kind: 'missing' } | { kind: 'unchanged' } | { kind: 'file'; text: string; version: string };

export type WriteCondition = { ifVersion: string } | { ifNew: true } | { overwrite: true };

export interface FileStore {
  /** Name of the provider in messages („GitHub“, „Nextcloud/WebDAV“). */
  readonly label: string;
  /** Entries of a folder ('' = the sync folder itself), sorted by name; a missing folder → []. */
  list(dir: string): Promise<RemoteEntry[]>;
  read(path: string, knownVersion?: string): Promise<ReadResult>;
  write(path: string, text: string, condition: WriteCondition): Promise<{ version: string }>;
  remove(path: string, version?: string): Promise<void>;
  /** r13-s3a (A10): changes since `token` (first call without one: the start value, no entries); the new token comes from the same answer. */
  changes?(token?: string): Promise<ChangeBatch>;
}

/** One change of the store (A10): a file with its new version, or gone; `path` absent when the provider does not name it. */
export interface ChangeEntry {
  path?: string;
  version?: string;
  deleted?: boolean;
}

export interface ChangeBatch {
  /** Where the next query starts (valid from the state before the following run). */
  token: string;
  entries: ChangeEntry[];
}

/** An error of a remote store; `message` is German and meant for the person. */
export class FileStoreError extends Error {
  constructor(
    readonly kind: FileStoreErrorKind,
    message: string,
    readonly retryAfterMs?: number,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'FileStoreError';
  }
}

export function isFileStoreError(e: unknown): e is FileStoreError {
  return e instanceof FileStoreError;
}

/** Kinds that end the run and need the person (the state „Aktion nötig“); the others clear up by themselves. */
export const ACTION_ERROR_KINDS: ReadonlySet<FileStoreErrorKind> = new Set(['auth', 'forbidden', 'quota', 'cors', 'not-found', 'invalid']);

const minutes = (ms: number) => Math.max(1, Math.round(ms / 60_000));

/** The German message of each kind; `detail` names what was not found or the status of a server error. */
export function fileStoreMessage(kind: FileStoreErrorKind, label: string, detail?: string, retryAfterMs?: number): string {
  switch (kind) {
    case 'auth':
      return `Die Anmeldung bei ${label} ist abgelaufen oder ungültig. Bitte die Verbindung erneuern.`;
    case 'forbidden':
      return `${label} verweigert den Zugriff${detail ? ` (${detail})` : ''}. Bitte die Rechte des Zugangs prüfen.`;
    case 'quota':
      return `Der Speicher bei ${label} ist voll. Bitte Platz schaffen – bis dahin wird nicht abgeglichen.`;
    case 'rate-limit':
      return `${label} bremst gerade (zu viele Anfragen). Der nächste Abgleich versucht es erneut${retryAfterMs && retryAfterMs > 60_000 ? ` in etwa ${minutes(retryAfterMs)} Minuten` : ''}.`;
    case 'conflict':
      return `Eine Datei bei ${label} wurde gleichzeitig geändert (Versionskonflikt). Der nächste Abgleich holt den neuen Stand.`;
    case 'offline':
      return `Keine Verbindung zu ${label} – offline? Auf diesem Gerät geht alles weiter.`;
    case 'cors':
      return 'Dein Server erlaubt keinen Zugriff aus dem Browser. In der App geht es; im Browser braucht Nextcloud eine CORS-Freigabe für diese Seite (etwa über die App „WebAppPassword“).';
    case 'not-found':
      return `${detail ?? 'Der Speicherort'} wurde bei ${label} nicht gefunden.`;
    case 'server':
      return `${label} antwortet gerade nicht${detail ? ` (Fehler ${detail})` : ''}. Später erneut versuchen.`;
    case 'invalid':
      return `${label} lieferte eine unerwartete Antwort${detail ? ` (${detail})` : ''}.`;
    case 'waiting':
      return `${detail ?? 'Eine Datei'} ist noch nicht ganz auf diesem Gerät – ${label} lädt sie noch. Der nächste Abgleich versucht es erneut.`;
  }
}

export function storeError(kind: FileStoreErrorKind, label: string, opts: { detail?: string; retryAfterMs?: number; status?: number } = {}): FileStoreError {
  return new FileStoreError(kind, fileStoreMessage(kind, label, opts.detail, opts.retryAfterMs), opts.retryAfterMs, opts.status);
}

// --- HTTP shape --------------------------------------------------------------------------------------------------------

/** The part of a fetch Response the adapters use (the global fetch fits). */
export interface HttpResponse {
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}

export interface HttpRequest {
  method: string;
  headers: Record<string, string>;
  body?: string;
  /** Web: never answer from the browser's HTTP cache (GitHub sends max-age=60 – a listing would be up to a minute old). */
  cache?: 'no-store';
  /** r13-s3b (B3): web only – a simple request whose answer is not read (Google's revocation sends no CORS headers). */
  mode?: 'no-cors';
}

export type HttpFetch = (url: string, init: HttpRequest) => Promise<HttpResponse>;

/** What the platform gives an adapter. */
export interface HttpPort {
  fetch: HttpFetch;
  /** Wall clock (ms) – only for rate-limit resets. */
  now(): number;
  /** In a browser a failed request while online is most likely blocked by CORS (WebDAV); natively it is the network. */
  browser?: boolean;
  isOnline?(): boolean;
}

/** Reads (and drops) the body of an answer – frees the connection; a broken body is no error here. */
export async function drain(res: HttpResponse): Promise<void> {
  await textOf(res);
}

/** The body as text; '' when it cannot be read. */
export async function textOf(res: HttpResponse): Promise<string> {
  try {
    return await res.text();
  } catch {
    return '';
  }
}

/** A provider's answer (body or header) as JSON; undefined when it is no JSON (an empty text too). */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Retry-After (seconds or an HTTP date) → ms; undefined when absent or unreadable. */
export function retryAfterMs(value: string | null, now: number): number | undefined {
  if (!value) return undefined;
  const s = Number(value.trim());
  if (Number.isFinite(s) && s >= 0) return Math.round(s * 1000);
  const at = Date.parse(value);
  return Number.isFinite(at) ? Math.max(0, at - now) : undefined;
}

// --- Retries -----------------------------------------------------------------------------------------------------------

export interface RetryOptions {
  sleep(ms: number): Promise<void>;
  /** 0 ≤ x < 1, for the jitter. */
  random(): number;
  /** Tries in all (default 4). */
  attempts?: number;
  /** First back-off (default 1 s), doubling up to `capMs` (default 30 s). */
  baseMs?: number;
  capMs?: number;
  /** A Retry-After above this ends the run instead of waiting (default 60 s). */
  maxWaitMs?: number;
}

const RETRYABLE: ReadonlySet<FileStoreErrorKind> = new Set(['rate-limit', 'server']);

/** Back-off before retry `attempt` (0-based): growing, with jitter in [50 %, 100 %] of the step. */
export function backoffDelay(attempt: number, random: () => number, baseMs = 1000, capMs = 30_000): number {
  const step = Math.min(capMs, baseMs * 2 ** attempt);
  return Math.round(step * (0.5 + 0.5 * random()));
}

/** Runs `fn`, retrying rate limits and busy servers: Retry-After when given (up to maxWaitMs), else growing with jitter. */
export async function withRetry<T>(fn: () => Promise<T>, o: RetryOptions): Promise<T> {
  const attempts = o.attempts ?? 4;
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof FileStoreError) || !RETRYABLE.has(e.kind) || attempt + 1 >= attempts) throw e;
      if (e.retryAfterMs !== undefined && e.retryAfterMs > (o.maxWaitMs ?? 60_000)) throw e;
      await o.sleep(e.retryAfterMs ?? backoffDelay(attempt, o.random, o.baseMs, o.capMs));
    }
  }
}

/** A store whose every call goes through withRetry; a store's change query (A10) goes through too, else stays absent. */
export function retryingStore(store: FileStore, o: RetryOptions): FileStore {
  const changes = store.changes?.bind(store);
  return {
    label: store.label,
    list: (dir) => withRetry(() => store.list(dir), o),
    read: (path, known) => withRetry(() => store.read(path, known), o),
    write: (path, text, condition) => withRetry(() => store.write(path, text, condition), o),
    remove: (path, version) => withRetry(() => store.remove(path, version), o),
    ...(changes ? { changes: (token?: string) => withRetry(() => changes(token), o) } : {}),
  };
}

/** At most `n` calls at the same time; the others wait in order. */
export function createLimiter(n: number): <T>(fn: () => Promise<T>) => Promise<T> {
  let active = 0;
  const queue: (() => void)[] = [];
  const next = () => {
    if (active >= n) return;
    const start = queue.shift();
    if (start) start();
  };
  return <T>(fn: () => Promise<T>) =>
    new Promise<T>((resolve, reject) => {
      queue.push(() => {
        active++;
        fn()
          .then(resolve, reject)
          .finally(() => {
            active--;
            next();
          });
      });
      next();
    });
}

/** Path segments → URL path (each segment percent-encoded; conflict copies carry spaces and brackets). */
export function encodePath(path: string): string {
  return path
    .split('/')
    .filter((s) => s !== '')
    .map(encodeURIComponent)
    .join('/');
}

/** Joins path parts with "/" and drops empty ones ('' + 'log' → 'log'). */
export function joinPath(...parts: string[]): string {
  return parts
    .flatMap((p) => p.split('/'))
    .filter((s) => s !== '')
    .join('/');
}
