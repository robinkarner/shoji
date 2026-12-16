// Dropbox as a sync location (r13-s3a A9, A10, A7 revocation, G3): the adapter against the Dropbox stand-in
// (tests/fakes/dropboxFake.ts, signed in over FakeDropboxLogin – the same ones the browser spec routes to). Checked: the check
// before connecting (account and e-mail), listing with pages, reading (with a known version get_metadata first, „unchanged“
// without a download), the three write conditions (update+rev, add, overwrite; strict_conflict: a wrong rev and a file deleted
// meanwhile are a conflict), header-safe Dropbox-API-Arg with an umlaut, deleting, every error kind of G3, the silent refresh
// (Dropbox keeps its refresh token), invalid_grant → „Verbindung erneuern“, the change query and the revocation.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { describeConnection, type OAuthConnection, parseConnection, encodeConnection } from '../../src/core/sync/connections';
import { dropboxPath, headerSafeJson } from '../../src/core/sync/dropbox';
import { type FileStore, retryingStore } from '../../src/core/sync/fileStore';
import type { FakeResponse } from '../fakes/githubFake';
import { type Cloud, cloud, signedIn, storeOf } from './oauthCloud';

vi.mock('expo-crypto', () => ({ randomUUID: () => globalThis.crypto.randomUUID(), getRandomBytes: (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n)) }));

describe('Dropbox store (API v2 stand-in)', () => {
  let c: Cloud;
  let spec: OAuthConnection;
  const open = () => storeOf(c, spec) as ReturnType<typeof storeOf> & { revoke(): Promise<boolean> };

  beforeEach(async () => {
    c = cloud();
    spec = await signedIn(c, 'dropbox');
  });

  it('sign-in: account id from the token answer, no sign-in time (no 24 h limit); the check names the e-mail', async () => {
    expect(spec).toMatchObject({ provider: 'dropbox', accountId: 'dbid:AAB0a1Fake_Account-Id', account: '', folder: '' });
    expect(spec.signedInAt).toBeUndefined();
    expect(await open().verify()).toEqual({ accountId: 'dbid:AAB0a1Fake_Account-Id', account: 'anna@example.org', location: '' });
    expect(describeConnection({ ...spec, account: 'anna@example.org' })).toEqual({ provider: 'dropbox', providerLabel: 'Dropbox', account: 'anna@example.org', location: 'App-Ordner in deiner Dropbox' });
    expect(parseConnection(encodeConnection(spec))).toEqual({ provider: 'dropbox', accountId: spec.accountId, account: '', folder: '', refreshToken: spec.refreshToken });
  });

  it('listing: files with rev, folders with „/“, pages over the cursor, a missing folder is empty', async () => {
    for (const n of ['c', 'a', 'b']) c.db.put(`log/${n}.jsonl`, n);
    c.db.put('assets/ab/x.json', 'x');
    c.db.put('manifest.json', 'm');
    c.db.pageSize = 2;
    const s = open();
    expect((await s.list('log')).map((e) => e.name)).toEqual(['a.jsonl', 'b.jsonl', 'c.jsonl']);
    expect(c.db.count(/^POST files\/list_folder\/continue$/)).toBe(1);
    const root = await s.list('');
    expect(root.map((e) => e.name)).toEqual(['assets/', 'log/', 'manifest.json']);
    expect(root[2].version).toBe(c.db.files.get('/manifest.json')!.rev);
    expect(await s.list('snapshot')).toEqual([]);
  });

  it('reading: download with the version from Dropbox-API-Result; a known version is „unchanged“ without a download', async () => {
    const rev = c.db.put('manifest.json', '{"a":1}');
    const s = open();
    expect(await s.read('manifest.json')).toEqual({ kind: 'file', text: '{"a":1}', version: rev });
    expect(c.db.count(/^POST files\/download$/)).toBe(1);
    expect(await s.read('manifest.json', rev)).toEqual({ kind: 'unchanged' });
    expect(c.db.count(/^POST files\/download$/)).toBe(1);
    expect(c.db.count(/^POST files\/get_metadata$/)).toBe(1);
    expect(await s.read('fehlt.json')).toEqual({ kind: 'missing' });
    expect(await s.read('fehlt.json', 'x')).toEqual({ kind: 'missing' });
  });

  it('writing: add, update+rev and overwrite; a wrong rev, an existing file and a file deleted meanwhile are a conflict', async () => {
    const s = open();
    const v1 = await s.write('log/dev.jsonl', 'eins', { ifNew: true });
    expect(c.db.text('log/dev.jsonl')).toBe('eins');
    await expect(s.write('log/dev.jsonl', 'zwei', { ifNew: true })).rejects.toMatchObject({ kind: 'conflict' });
    const v2 = await s.write('log/dev.jsonl', 'zwei', { ifVersion: v1.version });
    expect(v2.version).not.toBe(v1.version);
    await expect(s.write('log/dev.jsonl', 'drei', { ifVersion: v1.version })).rejects.toMatchObject({ kind: 'conflict' });
    // deleted meanwhile: strict_conflict makes it a conflict, not a new file
    await s.remove('log/dev.jsonl');
    await expect(s.write('log/dev.jsonl', 'vier', { ifVersion: v2.version })).rejects.toMatchObject({ kind: 'conflict' });
    expect(c.db.text('log/dev.jsonl')).toBeUndefined();
    const o = await s.write('snapshot/dev.json', 'ü', { overwrite: true });
    expect(c.db.files.get('/snapshot/dev.json')).toMatchObject({ text: 'ü', rev: o.version });
    // an empty file is just a file at Dropbox
    const e = await s.write('log/leer.jsonl', '', { ifNew: true });
    expect(c.db.files.get('/log/leer.jsonl')).toMatchObject({ text: '', rev: e.version });
  });

  it('Dropbox-API-Arg is header-safe: an umlaut in a name goes as \\u00fc (the stand-in refuses raw non-ASCII)', async () => {
    expect(headerSafeJson({ path: '/Größe.txt' })).toBe('{"path":"/Gr\\u00f6\\u00dfe.txt"}');
    expect(dropboxPath('')).toBe('');
    expect(dropboxPath('log/a.jsonl')).toBe('/log/a.jsonl');
    const s = open();
    const w = await s.write('Notizen/Größe ü.txt', 'Grüße', { ifNew: true });
    expect(await s.read('Notizen/Größe ü.txt')).toEqual({ kind: 'file', text: 'Grüße', version: w.version });
    expect((await s.list('Notizen')).map((x) => x.name)).toEqual(['Größe ü.txt']);
  });

  it('deleting: gone, and missing is no error', async () => {
    c.db.put('devices/x.json', 'x');
    const s = open();
    await s.remove('devices/x.json');
    await s.remove('devices/x.json');
    expect(c.db.text('devices/x.json')).toBeUndefined();
  });

  it('error kinds (G3): quota, rate limit with Retry-After, locked account, server, offline – never cors', async () => {
    const s = open();
    const fail = (r: FakeResponse) => c.db.failures.push(r);
    const e409 = (summary: string) => ({ status: 409, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error_summary: `${summary}/..`, error: {} }) });
    fail(e409('path/insufficient_space'));
    await expect(s.write('log/a.jsonl', 'x', { ifNew: true })).rejects.toMatchObject({ kind: 'quota' });
    fail({ status: 429, headers: { 'retry-after': '3' }, body: '{"error_summary":"too_many_write_operations/.."}' });
    await expect(s.list('')).rejects.toMatchObject({ kind: 'rate-limit', retryAfterMs: 3000 });
    fail({ status: 403, headers: {}, body: '{"error_summary":"access_error/.."}' });
    await expect(s.list('')).rejects.toMatchObject({ kind: 'forbidden', message: expect.stringContaining('Konto oder Datei gesperrt') });
    fail({ status: 500, headers: {}, body: '' });
    await expect(s.list('')).rejects.toMatchObject({ kind: 'server' });
    fail({ status: 400, headers: {}, body: 'Error in call to API function' });
    await expect(s.list('')).rejects.toMatchObject({ kind: 'invalid' });
    fail(e409('path/malformed_path'));
    await expect(s.list('')).rejects.toMatchObject({ kind: 'invalid' });
    c.setOffline(true);
    await expect(s.list('')).rejects.toMatchObject({ kind: 'offline' });
    c.setOffline(false);
    fail({ status: 429, headers: { 'retry-after': '1' }, body: '{"error_summary":"too_many_requests/.."}' });
    const slept: number[] = [];
    const r: FileStore = retryingStore(s, { sleep: async (ms) => void slept.push(ms), random: () => 0 });
    expect(await r.list('')).toEqual([]);
    expect(slept).toEqual([1000]);
  });

  it('silent refresh: an ended access token → one refresh (the refresh token stays); four parallel reads → one refresh', async () => {
    for (const n of ['a', 'b', 'c', 'd']) c.db.put(`log/${n}.jsonl`, n);
    const s = open();
    await s.list('log');
    c.dl.expireAccessTokens();
    const from = c.dl.log.length;
    const texts = await Promise.all(['a', 'b', 'c', 'd'].map((n) => s.read(`log/${n}.jsonl`)));
    expect(texts.map((t) => (t.kind === 'file' ? t.text : t.kind))).toEqual(['a', 'b', 'c', 'd']);
    expect(c.dl.refreshCount(from)).toBe(1);
    expect(s.tokens!.current().refreshToken).toBe(spec.refreshToken);
  });

  it('refresh refused (invalid_grant) → auth with „Verbindung erneuern“ (S3-E12)', async () => {
    const s = open();
    c.dl.expireAccessTokens();
    c.dl.refuseRefresh = true;
    await expect(s.list('')).rejects.toMatchObject({ kind: 'auth', message: 'Die Anmeldung bei Dropbox ist abgelaufen oder ungültig. Bitte die Verbindung erneuern.' });
  });

  it('change query: start value without entries, then files and deletions with path and rev, pages until has_more is false', async () => {
    const s = open();
    const start = await s.changes();
    expect(start.entries).toEqual([]);
    expect(c.db.count(/get_latest_cursor/)).toBe(1);
    const rev = c.db.put('log/b.jsonl', 'b');
    c.db.put('log/c.jsonl', 'c');
    c.db.put('devices/x.json', 'x');
    await s.remove('devices/x.json');
    c.db.pageSize = 2;
    const next = await s.changes(start.token);
    expect(next.entries).toEqual([{ path: 'log/b.jsonl', version: rev }, { path: 'log/c.jsonl', version: c.db.files.get('/log/c.jsonl')!.rev }, { path: 'devices/x.json', deleted: true }]);
    expect(c.db.count(/^POST files\/list_folder\/continue$/)).toBeGreaterThanOrEqual(2);
    expect((await s.changes(next.token)).entries).toEqual([]);
  });

  it('revocation: ends the access token and its refresh token; a failed one only says false', async () => {
    const s = open();
    await s.list('');
    expect(await s.revoke()).toBe(true);
    expect(c.dl.revoked.has(spec.refreshToken)).toBe(true);
    c.setOffline(true);
    expect(await open().revoke()).toBe(false);
  });
});
