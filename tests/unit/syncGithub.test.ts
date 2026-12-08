// GitHub as a sync location (r13-s2 requirements 2 and 9): the adapter against a stand-in of the REST API after the shapes of
// GitHub's docs (tests/fakes/githubFake.ts – the same one the browser spec routes to). Checked: connect check (private, write
// right, repo missing, token wrong), listing and reading (base64 JSON, above 1 MB raw, ETag → 304), conditional writes
// (wrong SHA 409, missing SHA 422, unconditional finds the SHA), one commit per write „Shoji: <device>“, deleting, error kinds
// from status and headers (401, 403 with exhausted limit or Retry-After, secondary limit, 429, 5xx, offline), the remembered
// rate limit, input parsing, and two devices converging over the stand-in (unchanged files are not loaded again).

import { describe, expect, it } from 'vitest';

import type { Item } from '../../src/core/domain/types';
import { createCipher } from '../../src/core/sync/aesGcm';
import type { CipherPort } from '../../src/core/sync/cipher';
import { runSync } from '../../src/core/sync/engine';
import { type HttpFetch, type HttpPort, retryingStore } from '../../src/core/sync/fileStore';
import { githubStore, parseGitHubRepo, parseSyncDir, SYNC_DEFAULT_DIR } from '../../src/core/sync/github';
import { compareHlc, packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { httpTransport } from '../../src/core/sync/httpTransport';
import { diffToOps } from '../../src/core/sync/ops';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import type { SyncTransport } from '../../src/core/sync/transport';
import type { SyncOp } from '../../src/core/sync/types';
import { FakeGitHub, type FakeResponse } from '../fakes/githubFake';
import { webCryptoPort } from './webCryptoPort';

const T = Date.UTC(2026, 9, 27, 9, 0, 0);

function portFor(gh: FakeGitHub, throws = false): HttpPort {
  const fetch: HttpFetch = async (url, init) => {
    if (throws) throw new TypeError('Failed to fetch');
    const r = gh.handle({ method: init.method, url, headers: init.headers, body: init.body });
    return { status: r.status, headers: { get: (n: string) => r.headers[n.toLowerCase()] ?? null }, text: async () => r.body };
  };
  return { fetch, now: () => T };
}

const cfg = (gh: FakeGitHub, over: Partial<Parameters<typeof githubStore>[0]> = {}) => ({ owner: gh.owner, repo: gh.repo, dir: 'daten', token: gh.token, author: 'Chrome · Windows', ...over });

const fail = (status: number, headers: Record<string, string> = {}, message = ''): FakeResponse => ({ status, headers, body: JSON.stringify({ message }) });

describe('githubStore', () => {
  it('verify: private and writable; public, read-only, missing repo and wrong token are clear errors', async () => {
    const gh = new FakeGitHub();
    expect(await githubStore(cfg(gh), portFor(gh)).verify()).toEqual({ fullName: 'anna/kalender-sync', defaultBranch: 'main' });
    gh.isPrivate = false;
    await expect(githubStore(cfg(gh), portFor(gh)).verify()).rejects.toThrow('Das Repo „anna/kalender-sync“ ist öffentlich. Shoji speichert nur in einem privaten Repo.');
    gh.isPrivate = true;
    gh.push = false;
    await expect(githubStore(cfg(gh), portFor(gh)).verify()).rejects.toMatchObject({ kind: 'forbidden', message: expect.stringContaining('Contents: Read and write') });
    await expect(githubStore(cfg(gh, { repo: 'gibts-nicht' }), portFor(gh)).verify()).rejects.toMatchObject({ kind: 'not-found', message: expect.stringContaining('„anna/gibts-nicht“') });
    await expect(githubStore(cfg(gh, { token: 'falsch' }), portFor(gh)).verify()).rejects.toMatchObject({ kind: 'auth' });
    gh.failures.push({ status: 200, headers: {}, body: '[]' });
    await expect(githubStore(cfg(gh), portFor(gh)).verify()).rejects.toMatchObject({ kind: 'invalid' });
  });

  it('lists the sync folder (missing → empty), reads base64 JSON with umlauts, above the limit raw, asks with ETag', async () => {
    const gh = new FakeGitHub({ rawAbove: 64 });
    const s = githubStore(cfg(gh), portFor(gh));
    expect(await s.list('')).toEqual([]); // empty repo
    const sha = gh.put('daten/manifest.json', '{"grüße":"✓"}');
    gh.put('daten/log/dev-a.jsonl', 'x'.repeat(100));
    gh.put('daten/log/dev-a (1).jsonl', 'kopie');
    expect(await s.list('')).toEqual([
      { name: 'log/', version: '', size: 0 },
      { name: 'manifest.json', version: sha, size: Buffer.byteLength('{"grüße":"✓"}') },
    ]);
    expect((await s.list('log')).map((e) => e.name)).toEqual(['dev-a (1).jsonl', 'dev-a.jsonl']);
    const from = gh.log.length;
    expect(await s.list('log')).toHaveLength(2); // ETag → 304, same entries
    expect(gh.log.slice(from)).toEqual(['GET /repos/anna/kalender-sync/contents/daten/log']);
    expect(await s.read('manifest.json')).toEqual({ kind: 'file', text: '{"grüße":"✓"}', version: sha });
    expect(await s.read('manifest.json', sha)).toEqual({ kind: 'unchanged' });
    expect(await s.read('log/dev-a.jsonl')).toMatchObject({ kind: 'file', text: 'x'.repeat(100) });
    expect(gh.count(/\?raw$/)).toBe(1);
    expect(await s.read('log/dev-a (1).jsonl')).toMatchObject({ text: 'kopie' });
    expect(await s.read('fehlt.json')).toEqual({ kind: 'missing' });
    await expect(s.read('log')).rejects.toMatchObject({ kind: 'invalid' });
    gh.put('daten/datei', 'x');
    await expect(s.list('datei')).rejects.toMatchObject({ kind: 'invalid' });
  });

  it('writes conditionally, one commit per write with the device name; deletes with the SHA', async () => {
    const gh = new FakeGitHub();
    const s = githubStore(cfg(gh), portFor(gh));
    const { version: v1 } = await s.write('log/dev-a.jsonl', 'eins\n', { ifNew: true });
    await expect(s.write('log/dev-a.jsonl', 'zwei\n', { ifNew: true })).rejects.toMatchObject({ kind: 'conflict' }); // 422
    await expect(s.write('log/dev-a.jsonl', 'zwei\n', { ifVersion: 'f'.repeat(40) })).rejects.toMatchObject({ kind: 'conflict' }); // 409
    const { version: v2 } = await s.write('log/dev-a.jsonl', 'eins\nzwei\n', { ifVersion: v1 });
    expect(v2).not.toBe(v1);
    const { version: v3 } = await s.write('log/dev-a.jsonl', 'neu\n', { overwrite: true });
    await s.write('devices/dev-a.json', '{}', { overwrite: true }); // new file without SHA
    expect(gh.files.get('daten/log/dev-a.jsonl')).toEqual({ text: 'neu\n', sha: v3 });
    expect(gh.commits).toEqual(['Shoji: Chrome · Windows', 'Shoji: Chrome · Windows', 'Shoji: Chrome · Windows', 'Shoji: Chrome · Windows']);
    await expect(s.remove('log/dev-a.jsonl', v1)).rejects.toMatchObject({ kind: 'conflict' });
    await s.remove('log/dev-a.jsonl', v3);
    await s.remove('devices/dev-a.json'); // finds the SHA itself
    await s.remove('gibts-nicht.json');
    expect([...gh.files.keys()]).toEqual([]);
    gh.failures.push({ status: 201, headers: {}, body: '{}' });
    await expect(s.write('x.json', '{}', { ifNew: true })).rejects.toMatchObject({ kind: 'invalid' });
  });

  it('error kinds from status, headers and message; offline when fetch fails', async () => {
    const gh = new FakeGitHub();
    const s = githubStore(cfg(gh), portFor(gh));
    const cases: [FakeResponse, object][] = [
      [fail(401, {}, 'Bad credentials'), { kind: 'auth', message: 'Die Anmeldung bei GitHub ist abgelaufen oder ungültig. Bitte die Verbindung erneuern.' }],
      [fail(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(T / 1000 + 120) }), { kind: 'rate-limit', retryAfterMs: 120_000 }],
      [fail(403, { 'retry-after': '30' }, 'You have exceeded a secondary rate limit'), { kind: 'rate-limit', retryAfterMs: 30_000 }],
      [fail(403, {}, 'You have exceeded a secondary rate limit'), { kind: 'rate-limit' }],
      [fail(429, {}), { kind: 'rate-limit' }],
      [fail(403, {}, 'Repository is over its data quota'), { kind: 'quota' }],
      [fail(403, {}, 'Resource not accessible by personal access token'), { kind: 'forbidden' }],
      [fail(507), { kind: 'quota' }],
      [fail(503, { 'retry-after': '2' }), { kind: 'server', retryAfterMs: 2000, message: expect.stringContaining('Fehler 503') }],
      [fail(500), { kind: 'server' }],
      [fail(418), { kind: 'invalid' }],
      [{ status: 404, headers: {}, body: 'kein json' }, { kind: 'not-found' }],
    ];
    for (const [response, expected] of cases) {
      gh.failures.push(response);
      // a fresh store each time: an exhausted limit is remembered (next test)
      await expect(githubStore(cfg(gh), portFor(gh)).write('a.json', '{}', { ifVersion: 'x' }), JSON.stringify(response)).rejects.toMatchObject(expected);
    }
    await expect(githubStore(cfg(gh), portFor(gh, true)).list('')).rejects.toMatchObject({ kind: 'offline', message: expect.stringContaining('Keine Verbindung zu GitHub') });
    gh.failures.push(fail(500));
    await expect(s.read('a.json')).rejects.toMatchObject({ kind: 'server' });
    gh.failures.push(fail(500));
    await expect(s.list('')).rejects.toMatchObject({ kind: 'server' });
    gh.failures.push(fail(500));
    await expect(s.remove('a.json', 'x')).rejects.toMatchObject({ kind: 'server' });
    gh.failures.push(fail(500));
    await expect(s.remove('a.json')).rejects.toMatchObject({ kind: 'server' });
  });

  it('remembers an exhausted rate limit: no request before the reset', async () => {
    const gh = new FakeGitHub();
    const s = githubStore(cfg(gh), portFor(gh));
    gh.rateRemaining = 1;
    await s.list(''); // the answer says 0 left (reset far ahead)
    const from = gh.log.length;
    await expect(s.list('')).rejects.toMatchObject({ kind: 'rate-limit' });
    expect(gh.log.length).toBe(from);
  });

  it('a big file: JSON without content, then the raw media type; a failing raw request is an error', async () => {
    const gh = new FakeGitHub({ rawAbove: 4 });
    const s = githubStore(cfg(gh), portFor(gh));
    gh.put('daten/big.json', 'groß genug');
    gh.failures.push({ ...gh.handle({ method: 'GET', url: 'https://api.github.com/repos/anna/kalender-sync/contents/daten/big.json', headers: { authorization: `Bearer ${gh.token}` } }) });
    gh.failures.push(fail(502));
    await expect(s.read('big.json')).rejects.toMatchObject({ kind: 'server' });
  });

  it('parses repo and folder input', () => {
    expect(parseGitHubRepo('anna/kalender-sync')).toEqual({ owner: 'anna', repo: 'kalender-sync' });
    expect(parseGitHubRepo(' https://github.com/anna/kalender.sync.git ')).toEqual({ owner: 'anna', repo: 'kalender.sync' });
    expect(parseGitHubRepo('github.com/anna/x/')).toEqual({ owner: 'anna', repo: 'x' });
    for (const bad of ['anna', 'anna/x/y', '-anna/x', 'anna/..', 'an na/x', '']) expect(parseGitHubRepo(bad), bad).toBeUndefined();
    expect(parseSyncDir(' /daten/ ')).toBe('daten');
    expect(parseSyncDir('sync/daten')).toBe('sync/daten');
    expect(parseSyncDir('')).toBe('');
    for (const bad of ['a/../b', 'a b', 'ä']) expect(parseSyncDir(bad), bad).toBeUndefined();
    // r13-sic2 requirement 7 (L-78: was the old name): new connections offer „shoji“; existing ones keep their saved folder
    expect(SYNC_DEFAULT_DIR).toBe('shoji');
  });
});

const item = (id: string, title: string): Item => ({ id, title, columnId: 'c1', week: '2026-W44', sortKey: `a${id}`, createdAt: T, updatedAt: T });
const COLUMN = { id: 'c1', name: 'Sport', colorKey: 'green' as const, order: 0, createdAt: T, updatedAt: T };

class Device {
  hlc: string | undefined;
  outbox: SyncOp[] = [];
  data: SyncData = emptySyncData();
  constructor(
    readonly id: string,
    readonly transport: SyncTransport,
    readonly cipher?: CipherPort,
  ) {}

  add(id: string, title: string): void {
    const next = { ...this.data, columns: this.data.columns.length ? this.data.columns : [COLUMN], items: [...this.data.items, item(id, title)] };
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

describe('two devices over the GitHub stand-in', () => {
  it('converge encrypted; a run without news loads no file again; commits name the device', async () => {
    const gh = new FakeGitHub();
    const key = { keyId: '0123456789abcdef', key: globalThis.crypto.getRandomValues(new Uint8Array(32)) };
    const cipher = createCipher(webCryptoPort(), '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f', key);
    const sleep = async () => undefined;
    const transportFor = (author: string) => httpTransport(retryingStore(githubStore(cfg(gh, { author }), portFor(gh)), { sleep, random: () => 0 }));
    const a = new Device('dev-a', transportFor('iPad'), cipher);
    const b = new Device('dev-b', transportFor('Chrome · Windows'), cipher);
    a.add('1', 'Laufen');
    await a.sync();
    b.add('2', 'Zahnarzt');
    gh.failures.push(fail(503, { 'retry-after': '0' })); // one busy answer on the way: retried
    await b.sync();
    expect(b.data.items.map((i) => i.title).sort()).toEqual(['Laufen', 'Zahnarzt']);
    await a.sync();
    expect(a.data.items.map((i) => i.title).sort()).toEqual(['Laufen', 'Zahnarzt']);
    await b.sync();
    const from = gh.log.length;
    await a.sync();
    // only listings (answered 304) – no file content requested again
    expect(gh.log.slice(from).every((l) => /contents\/daten\/(log|snapshot)$/.test(l))).toBe(true);
    expect(JSON.stringify([...gh.files.values()])).not.toContain('Laufen');
    expect(new Set(gh.commits)).toEqual(new Set(['Shoji: iPad', 'Shoji: Chrome · Windows']));
  });

  it('a file the API does not list yet (eventual consistency) is still the own one', async () => {
    const gh = new FakeGitHub();
    const a = new Device('dev-a', httpTransport(githubStore(cfg(gh), portFor(gh))));
    a.add('1', 'Laufen');
    await a.sync();
    gh.hiddenFromList.add('daten/log/dev-a.jsonl');
    a.add('2', 'Zahnarzt');
    const r = await a.sync();
    expect(r.quarantine).toEqual([]);
    expect(gh.files.get('daten/log/dev-a.jsonl')!.text.trim().split('\n')).toHaveLength(3);
  });
});
