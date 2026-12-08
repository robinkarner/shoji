// HTTP file transport (r13-s2 requirement 1, 9): the sync over a remote file store, tested with a storage double that keeps
// versions, lists late (a freshly written file is missing from the listing for a while), answers 429/503 and holds foreign
// extra files (conflict copies of a cloud client). Checked: two devices converge (plain and with AES-GCM), unchanged files are
// not loaded again (cache by version), own writes survive late listings, failed conditions are conflicts that the next run
// heals, retries wait for Retry-After or back off with jitter, never more than a few requests at once, deleting a workspace
// keeps foreign files, the German messages, the timing of automatic runs and the lenient UTF-8 decoding.

import { describe, expect, it } from 'vitest';

import type { Item } from '../../src/core/domain/types';
import { createCipher, type WorkspaceKey } from '../../src/core/sync/aesGcm';
import { utf8DecodeLenient } from '../../src/core/sync/bytes';
import type { CipherPort } from '../../src/core/sync/cipher';
import { runSync } from '../../src/core/sync/engine';
import {
  ACTION_ERROR_KINDS,
  backoffDelay,
  createLimiter,
  encodePath,
  type FileStore,
  FileStoreError,
  type FileStoreErrorKind,
  fileStoreMessage,
  isFileStoreError,
  joinPath,
  parseJson,
  type ReadResult,
  type RemoteEntry,
  retryAfterMs,
  retryingStore,
  storeError,
  withRetry,
  type WriteCondition,
} from '../../src/core/sync/fileStore';
import { compareHlc, packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { deleteWorkspaceFiles, httpTransport } from '../../src/core/sync/httpTransport';
import { diffToOps } from '../../src/core/sync/ops';
import { AUTO_MIN_INTERVAL_MS, CHANGE_DEBOUNCE_MS, changeRunDelay, FOLDER_POLL_MS, NO_RUN, RETRY_MAX_MS, retryDelay, SERIES_GAP_MS, seriesRan, seriesStartOf, WAIT_RETRY_MS } from '../../src/core/sync/schedule';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import { utf8Encode } from '../../src/core/sync/sha256';
import type { SyncTransport } from '../../src/core/sync/transport';
import type { SyncOp } from '../../src/core/sync/types';
import { webCryptoPort } from './webCryptoPort';

const T = Date.UTC(2026, 9, 27, 9, 0, 0);
const item = (id: string, title: string): Item => ({ id, title, columnId: 'c1', week: '2026-W44', sortKey: `a${id}`, createdAt: T, updatedAt: T });

/** Storage double: versions, late listings, injected failures, request counters, concurrent requests. */
class FakeStore implements FileStore {
  readonly label = 'Testspeicher';
  readonly files = new Map<string, { text: string; version: string }>();
  /** Paths a listing leaves out (eventual consistency right after a write). */
  readonly hidden = new Set<string>();
  /** When true, every newly written path is hidden from listings until `showAll()`. */
  lateListing = false;
  readonly failures: FileStoreError[] = [];
  reads: string[] = [];
  lists: string[] = [];
  writes: string[] = [];
  active = 0;
  maxActive = 0;
  delayMs = 0;
  private v = 0;

  put(path: string, text: string): string {
    const version = `v${++this.v}`;
    this.files.set(path, { text, version });
    return version;
  }

  showAll(): void {
    this.hidden.clear();
  }

  private async enter<T>(fn: () => T): Promise<T> {
    this.active++;
    this.maxActive = Math.max(this.maxActive, this.active);
    try {
      if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
      const failure = this.failures.shift();
      if (failure) throw failure;
      return fn();
    } finally {
      this.active--;
    }
  }

  list(dir: string): Promise<RemoteEntry[]> {
    return this.enter(() => {
      this.lists.push(dir);
      const prefix = dir ? `${dir}/` : '';
      const out = new Map<string, RemoteEntry>();
      for (const [path, f] of this.files) {
        if (!path.startsWith(prefix) || this.hidden.has(path)) continue;
        const rest = path.slice(prefix.length);
        const slash = rest.indexOf('/');
        if (slash < 0) out.set(rest, { name: rest, version: f.version, size: f.text.length });
        else out.set(`${rest.slice(0, slash)}/`, { name: `${rest.slice(0, slash)}/`, version: '', size: 0 });
      }
      return [...out.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
    });
  }

  read(path: string, knownVersion?: string): Promise<ReadResult> {
    return this.enter((): ReadResult => {
      const f = this.files.get(path);
      if (!f) return { kind: 'missing' };
      if (knownVersion && knownVersion === f.version) return { kind: 'unchanged' };
      this.reads.push(path);
      return { kind: 'file', text: f.text, version: f.version };
    });
  }

  write(path: string, text: string, c: WriteCondition): Promise<{ version: string }> {
    return this.enter(() => {
      const f = this.files.get(path);
      if ('ifNew' in c && f) throw storeError('conflict', this.label);
      if ('ifVersion' in c && f?.version !== c.ifVersion) throw storeError('conflict', this.label);
      this.writes.push(path);
      const version = this.put(path, text);
      if (this.lateListing) this.hidden.add(path);
      return { version };
    });
  }

  remove(path: string, version?: string): Promise<void> {
    return this.enter(() => {
      const f = this.files.get(path);
      if (!f) return;
      if (version && version !== f.version) throw storeError('conflict', this.label);
      this.files.delete(path);
    });
  }
}

/** A device: its data, an outbox from diffToOps and the engine over its own transport. */
class Device {
  hlc: string | undefined;
  outbox: SyncOp[] = [];
  data: SyncData = emptySyncData();
  constructor(
    readonly id: string,
    readonly transport: SyncTransport,
    readonly cipher?: CipherPort,
  ) {}

  change(fn: (d: SyncData) => SyncData): void {
    const next = fn(structuredClone(this.data));
    this.hlc = packHlc(tickHlc(unpackHlc(this.hlc) ?? zeroHlc(this.id), T));
    this.outbox.push(...diffToOps(this.data, next, this.hlc, this.id));
    this.data = next;
  }

  async sync() {
    const r = await runSync(this.transport, { hlc: this.hlc, outbox: this.outbox }, this.id, () => T, { cipher: this.cipher });
    this.outbox = this.outbox.slice(r.consumed);
    this.hlc = this.hlc !== undefined && compareHlc(this.hlc, r.hlc) > 0 ? this.hlc : r.hlc;
    this.data = r.data;
    return r;
  }
}

const titles = (d: SyncData) => d.items.map((i) => i.title).sort();
const COLUMN = { id: 'c1', name: 'Sport', colorKey: 'green' as const, order: 0, createdAt: T, updatedAt: T };
/** Adds an item (and the column it lives in, when the device does not have it yet). */
const withItem = (id: string, title: string) => (d: SyncData) => ({ ...d, columns: d.columns.length ? d.columns : [COLUMN], items: [...d.items, item(id, title)] });

describe('httpTransport: two devices over one store', () => {
  it('converge in plain text and with AES-GCM; the store holds no plain text when encrypted', async () => {
    for (const encrypted of [false, true]) {
      const store = new FakeStore();
      const key: WorkspaceKey = { keyId: '0123456789abcdef', key: globalThis.crypto.getRandomValues(new Uint8Array(32)) };
      const cipher = encrypted ? createCipher(webCryptoPort(), '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f', key) : undefined;
      const a = new Device('dev-a', httpTransport(store), cipher);
      const b = new Device('dev-b', httpTransport(store), cipher);
      a.change(withItem('1', 'Laufen'));
      await a.sync();
      b.change(withItem('2', 'Zahnarzt'));
      await b.sync();
      await a.sync();
      expect(titles(a.data)).toEqual(['Laufen', 'Zahnarzt']);
      expect(titles(b.data)).toEqual(['Laufen', 'Zahnarzt']);
      const all = JSON.stringify([...store.files.values()]);
      expect(all.includes('Laufen')).toBe(!encrypted);
    }
  });

  it('loads unchanged files not again: a second run reads nothing, after a change only the changed files', async () => {
    const store = new FakeStore();
    const ta = httpTransport(store);
    const a = new Device('dev-a', ta);
    const b = new Device('dev-b', httpTransport(store));
    a.change(withItem('1', 'Laufen'));
    await a.sync();
    b.change(withItem('2', 'Zahnarzt'));
    await b.sync();
    await a.sync();
    store.reads = [];
    await a.sync(); // nothing new anywhere
    expect(store.reads).toEqual([]);
    expect(ta.cacheHits()).toBeGreaterThan(0);
    b.change(withItem('3', 'Kino'));
    await b.sync();
    store.reads = [];
    await a.sync();
    // only B's log changed (r13-su2, L-78: B's snapshot comes on occasions only – before, its every run rewrote it)
    expect(store.reads.sort()).toEqual(['log/dev-b.jsonl']);
    expect(titles(a.data)).toEqual(['Kino', 'Laufen', 'Zahnarzt']);
  });

  it('late listings: own writes count although the store does not list them yet; the other device sees them later', async () => {
    const store = new FakeStore();
    store.lateListing = true;
    const a = new Device('dev-a', httpTransport(store));
    const b = new Device('dev-b', httpTransport(store));
    a.change(withItem('1', 'Laufen'));
    await a.sync();
    a.change(withItem('2', 'Zahnarzt'));
    const r = await a.sync();
    // the second append continues the own log (no sequence conflict, no lost line) although it is not listed yet
    expect(r.quarantine).toEqual([]);
    expect(store.files.get('log/dev-a.jsonl')!.text.trim().split('\n')).toHaveLength(3); // column, item, item
    expect(store.hidden.has('log/dev-a.jsonl')).toBe(true);
    await b.sync();
    expect(titles(b.data)).toEqual([]); // not listed yet: B does not know it
    store.showAll();
    await b.sync();
    expect(titles(b.data)).toEqual(['Laufen', 'Zahnarzt']);
  });

  it('reads foreign extra files: a conflict copy of a log brings its lines, other files are left alone', async () => {
    const store = new FakeStore();
    const b = new Device('dev-b', httpTransport(store));
    b.change(withItem('1', 'Laufen'));
    await b.sync();
    // a cloud client made a conflict copy with an extra line; somebody left a note in the root
    const own = store.files.get('log/dev-b.jsonl')!.text;
    store.put('log/dev-b (Konfliktkopie 1).jsonl', own);
    store.put('notizen.txt', 'nicht anfassen');
    const a = new Device('dev-a', httpTransport(store));
    const r = await a.sync();
    expect(titles(r.data)).toEqual(['Laufen']);
    expect(r.quarantine).toEqual([]);
    expect(store.files.get('notizen.txt')!.text).toBe('nicht anfassen');
  });

  it('a second writer of the own log is a conflict: nothing lost, the next run continues from the new state', async () => {
    const store = new FakeStore();
    const t1 = httpTransport(store);
    const a = new Device('dev-a', t1);
    a.change(withItem('1', 'Laufen'));
    await a.sync();
    // another tab of the same device appended in between (same file, new version)
    const tab = new Device('dev-a', httpTransport(store));
    tab.hlc = a.hlc;
    await tab.sync();
    tab.change(withItem('2', 'Zahnarzt'));
    await tab.sync();
    a.change(withItem('3', 'Kino'));
    const err = await a.sync().catch((e: unknown) => e);
    expect(isFileStoreError(err) && err.kind).toBe('conflict');
    const r = await a.sync();
    expect(titles(r.data)).toEqual(['Kino', 'Laufen', 'Zahnarzt']);
    expect(r.quarantine).toEqual([]);
  });

  it('createFile is „only if new“; writeFile replaces at the known version or as new in a listed folder', async () => {
    const store = new FakeStore();
    const t = httpTransport(store);
    expect(await t.createFile('manifest.json', '{"a":1}')).toBe(true);
    expect(await httpTransport(store).createFile('manifest.json', '{"a":2}')).toBe(false);
    expect(store.files.get('manifest.json')!.text).toBe('{"a":1}');
    expect(await t.listFiles('devices')).toEqual([]);
    await t.writeFile('devices/dev-a.json', 'eins');
    await t.writeFile('devices/dev-a.json', 'zwei');
    expect(store.files.get('devices/dev-a.json')!.text).toBe('zwei');
    expect(await t.readFile('devices/dev-a.json')).toBe('zwei');
    expect(await t.listFiles('')).toEqual(['devices/', 'manifest.json']);
    // a file the transport never saw: written unconditionally (an adapter finds the version itself)
    store.put('devices/dev-b.json', 'fremd');
    const fresh = httpTransport(store);
    await fresh.writeFile('devices/dev-b.json', 'neu');
    expect(store.files.get('devices/dev-b.json')!.text).toBe('neu');
    expect(await fresh.readFile('fehlt.json')).toBeUndefined();
    await expect(t.writeFile('../x', 'y')).rejects.toThrow(/nicht erlaubt/);
    t.clear();
    expect(await t.readFile('manifest.json')).toBe('{"a":1}');
  });

  it('a read of a known file asks conditionally; a store answering „unchanged“ without a cache is asked again', async () => {
    const store = new FakeStore();
    const t = httpTransport(store);
    store.put('manifest.json', 'm');
    expect(await t.readFile('manifest.json')).toBe('m');
    store.reads = [];
    expect(await t.readFile('manifest.json')).toBe('m'); // unchanged → from the cache
    expect(store.reads).toEqual([]);
    let answers = 0;
    const odd: FileStore = {
      label: 'x',
      list: (d) => store.list(d),
      read: async (p, k) => (answers++ === 0 ? { kind: 'unchanged' } : store.read(p, k)),
      write: (p, x, c) => store.write(p, x, c),
      remove: (p) => store.remove(p),
    };
    expect(await httpTransport(odd).readFile('manifest.json')).toBe('m');
    answers = 0;
    expect(await httpTransport(odd).readFile('fehlt.json')).toBeUndefined();
  });

  it('never more than `concurrency` requests at once; changed files are fetched ahead after a listing', async () => {
    const store = new FakeStore();
    for (let i = 0; i < 12; i++) store.put(`log/dev-${i}.jsonl`, '');
    store.delayMs = 5;
    const t = httpTransport(store, { concurrency: 3 });
    const names = await t.listLogs();
    await Promise.all(names.map((n) => t.readLog(n)));
    expect(store.maxActive).toBeLessThanOrEqual(3);
    expect(store.maxActive).toBeGreaterThan(1);
    expect(store.reads).toHaveLength(12);
  });

  it('a failed prefetch surfaces at the read of that file', async () => {
    const store = new FakeStore();
    store.put('log/dev-x.jsonl', '');
    store.delayMs = 1;
    const t = httpTransport(store);
    const names = await t.listLogs();
    store.failures.push(storeError('offline', store.label)); // hits the prefetch already started
    await expect(t.readLog(names[0])).rejects.toMatchObject({ kind: 'offline' });
  });
});

describe('retries, limiter, messages', () => {
  const sleeper = () => {
    const waits: number[] = [];
    return { waits, sleep: async (ms: number) => void waits.push(ms), random: () => 0 };
  };

  it('429 with Retry-After waits that long; 503 without backs off growing with jitter; then it works', async () => {
    const store = new FakeStore();
    store.put('a.json', 'x');
    const s = sleeper();
    const r = retryingStore(store, s);
    store.failures.push(storeError('rate-limit', 'X', { retryAfterMs: 2000, status: 429 }), storeError('server', 'X', { status: 503 }), storeError('server', 'X', { status: 503 }));
    expect(await r.read('a.json')).toMatchObject({ kind: 'file', text: 'x' });
    expect(s.waits).toEqual([2000, 1000, 2000]); // random 0 → half of 1 s · 2^attempt
    expect(r.label).toBe('Testspeicher');
  });

  it('gives up after the attempts, at once when Retry-After is too long, and never retries other kinds', async () => {
    const s = sleeper();
    let calls = 0;
    const failing = (kind: FileStoreErrorKind, retry?: number) => async () => {
      calls++;
      throw storeError(kind, 'X', { retryAfterMs: retry });
    };
    await expect(withRetry(failing('server'), { ...s, attempts: 3 })).rejects.toMatchObject({ kind: 'server' });
    expect(calls).toBe(3);
    calls = 0;
    await expect(withRetry(failing('rate-limit', 3_600_000), s)).rejects.toMatchObject({ kind: 'rate-limit' });
    expect(calls).toBe(1);
    calls = 0;
    await expect(withRetry(failing('auth'), s)).rejects.toMatchObject({ kind: 'auth' });
    await expect(withRetry(async () => Promise.reject(new Error('anders')), s)).rejects.toThrow('anders');
    expect(calls).toBe(1);
    const all = retryingStore(new FakeStore(), s);
    await all.write('b.json', 'y', { ifNew: true });
    expect(await all.list('')).toHaveLength(1);
    await all.remove('b.json');
    expect(await all.list('')).toEqual([]);
  });

  it('back-off grows to the cap with jitter between 50 and 100 %', () => {
    expect(backoffDelay(0, () => 0)).toBe(500);
    expect(backoffDelay(0, () => 0.999)).toBe(1000);
    expect(backoffDelay(3, () => 0)).toBe(4000);
    expect(backoffDelay(10, () => 0)).toBe(15_000);
    expect(backoffDelay(10, () => 0.999, 100, 1000)).toBe(1000);
  });

  it('Retry-After as seconds or HTTP date', () => {
    expect(retryAfterMs('3', 0)).toBe(3000);
    expect(retryAfterMs(new Date(T + 5000).toUTCString(), T)).toBe(5000);
    expect(retryAfterMs(new Date(T - 5000).toUTCString(), T)).toBe(0);
    expect(retryAfterMs(null, 0)).toBeUndefined();
    expect(retryAfterMs('bald', 0)).toBeUndefined();
  });

  it('the limiter keeps the order and the bound', async () => {
    const limit = createLimiter(2);
    let active = 0;
    let max = 0;
    const order: number[] = [];
    await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        limit(async () => {
          active++;
          max = Math.max(max, active);
          await new Promise((r) => setTimeout(r, 2));
          order.push(n);
          active--;
        }),
      ),
    );
    expect(max).toBe(2);
    expect(order).toEqual([1, 2, 3, 4, 5]);
    await expect(limit(async () => Promise.reject(new Error('x')))).rejects.toThrow('x');
  });

  it('every kind has a German message; action kinds are the ones the person must fix', () => {
    const kinds: FileStoreErrorKind[] = ['auth', 'forbidden', 'quota', 'rate-limit', 'conflict', 'offline', 'cors', 'not-found', 'server', 'invalid'];
    for (const k of kinds) expect(fileStoreMessage(k, 'GitHub')).toMatch(/[a-zäöü]/);
    expect(fileStoreMessage('auth', 'GitHub')).toBe('Die Anmeldung bei GitHub ist abgelaufen oder ungültig. Bitte die Verbindung erneuern.');
    expect(fileStoreMessage('rate-limit', 'GitHub', undefined, 600_000)).toContain('in etwa 10 Minuten');
    expect(fileStoreMessage('server', 'GitHub', '503')).toContain('Fehler 503');
    expect(fileStoreMessage('cors', 'Nextcloud/WebDAV')).toMatch(/^Dein Server erlaubt keinen Zugriff aus dem Browser\. In der App geht es; im Browser braucht Nextcloud/);
    expect([...ACTION_ERROR_KINDS].sort()).toEqual(['auth', 'cors', 'forbidden', 'invalid', 'not-found', 'quota']);
    const e = storeError('quota', 'GitHub', { status: 507 });
    expect(e).toBeInstanceOf(FileStoreError);
    expect(e).toMatchObject({ kind: 'quota', status: 507, name: 'FileStoreError' });
  });

  it('paths: segments encoded, empty parts dropped', () => {
    expect(encodePath('log/dev-a (1).jsonl')).toBe('log/dev-a%20(1).jsonl');
    expect(encodePath('/a//b/')).toBe('a/b');
    expect(joinPath('', 'log', 'x.jsonl')).toBe('log/x.jsonl');
    expect(joinPath('sync/daten', '')).toBe('sync/daten');
  });

  // r13-h6: the one parseJson of the four providers (Dropbox, Google Drive, GitHub, OneDrive), with the answers each one reads
  it('parseJson: a provider answer as JSON, undefined for an empty text, an HTML error page or a cut-off body', () => {
    expect(parseJson('{"error":{"code":"itemNotFound"}}')).toEqual({ error: { code: 'itemNotFound' } });
    expect(parseJson('{"name":"log.jsonl","rev":"015f"}')).toEqual({ name: 'log.jsonl', rev: '015f' }); // Dropbox's dropbox-api-result header
    expect(parseJson('[{"path":"a"}]')).toEqual([{ path: 'a' }]);
    expect(parseJson('null')).toBeNull();
    expect(parseJson('7')).toBe(7);
    expect(parseJson('')).toBeUndefined(); // a missing header (?? '') and textOf of an unreadable body
    expect(parseJson('<html><body>502 Bad Gateway</body></html>')).toBeUndefined();
    expect(parseJson('{"files":[{"id":')).toBeUndefined();
  });
});

describe('deleteWorkspaceFiles', () => {
  it('removes the manifest first, then devices, logs, snapshots and assets; foreign files stay', async () => {
    const store = new FakeStore();
    for (const p of ['manifest.json', 'devices/dev-a.json', 'log/dev-a.jsonl', 'log/dev-a (1).jsonl', 'snapshot/dev-a.json', 'assets/x.bin', 'notizen.txt', 'eigenes/datei.md']) store.put(p, p);
    const order: string[] = [];
    const watching: FileStore = { ...store, label: store.label, list: (d) => store.list(d), read: (p, k) => store.read(p, k), write: (p, x, c) => store.write(p, x, c), remove: async (p, v) => (order.push(p), store.remove(p, v)) };
    expect(await deleteWorkspaceFiles(watching)).toBe(6);
    expect(order[0]).toBe('manifest.json');
    expect([...store.files.keys()].sort()).toEqual(['eigenes/datei.md', 'notizen.txt']);
    expect(await deleteWorkspaceFiles(watching)).toBe(0);
  });
});

describe('automatic runs after a change (requirement 7)', () => {
  it('5 s after the last change; once a run of a series of changes ran, never within 30 s of that run', () => {
    expect(CHANGE_DEBOUNCE_MS).toBe(5000);
    expect(AUTO_MIN_INTERVAL_MS).toBe(30_000);
    const ran = (startedAt: number, finishedAt = startedAt + 200) => ({ startedAt, finishedAt });
    expect(changeRunDelay(T, T, T, ran(T - 60_000))).toBe(5000);
    expect(changeRunDelay(T + 4000, T, T, ran(T - 60_000))).toBe(1000);
    // r13-su2 (requirement 2, L-78; R13-SU2-B1): the throttle holds only once a run of the series ran – the series began 10 s
    // ago, its run started 5 s ago: the next change waits for 30 s after that run's end …
    expect(changeRunDelay(T, T, T - 10_000, ran(T - 5000))).toBe(25_200);
    // … the first run of a series never does, whatever ran just before: a run (the return, a query) 10 s ago, then two changes
    // 1.5 s apart – 5 s after the second (before R13-SU2-B1: 20 s)
    expect(changeRunDelay(T, T, T - 1500, ran(T - 10_000))).toBe(5000);
    // a run underway when the series began is none of its runs
    expect(changeRunDelay(T, T, T - 1000, ran(T - 2000, T - 500))).toBe(5000);
    expect(changeRunDelay(T + 10_000, T, T, ran(T - 60_000))).toBe(0);
    expect(changeRunDelay(T, T, T, NO_RUN)).toBe(5000);
    // where a series begins: after SERIES_GAP_MS without a change
    expect(seriesStartOf(T, T - 10_000, T - 25_000)).toBe(T - 25_000);
    expect(seriesStartOf(T, T - SERIES_GAP_MS, T - 40_000)).toBe(T);
    expect(seriesStartOf(T, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY)).toBe(T);
    expect(seriesRan(T, ran(T))).toBe(true);
    expect(seriesRan(T, ran(T - 1))).toBe(false);
  });

  it('r13-su2 (requirement 3): back-off 2 s, 4 s … at most 15 min; a longer Retry-After is kept', () => {
    expect([0, 1, 2, 3].map((n) => retryDelay(n))).toEqual([2000, 4000, 8000, 16_000]);
    expect(retryDelay(9)).toBe(RETRY_MAX_MS);
    expect(retryDelay(40)).toBe(15 * 60_000);
    expect(retryDelay(0, 60_000)).toBe(60_000);
    expect(retryDelay(5, 1000)).toBe(64_000);
    expect(FOLDER_POLL_MS).toBe(15_000);
    expect(WAIT_RETRY_MS).toEqual([3000, 6000, 12_000]);
  });
});

describe('utf8DecodeLenient', () => {
  it('decodes valid text as is and replaces broken bytes', () => {
    expect(utf8DecodeLenient(utf8Encode('Grüße ✓'))).toBe('Grüße ✓');
    expect(utf8DecodeLenient(Uint8Array.from([0x61, 0xff, 0x62, 0xc3, 0xa4, 0x0a, 0xe2, 0x82]))).toBe('a�bä\n��');
  });
});
