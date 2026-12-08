// Google Drive as a store (r13-s3b B1–B6, B9, B10) against its stand-in (tests/fakes/gdriveFake.ts), signed in like the browser
// (token model) or the app (iOS client, code with PKCE). Checked: listing with pages and the 10-s rule (folders put together from
// flat names), reading with „unchanged“ without a download, the three write conditions built on top of Drive (ifVersion checks
// the version right before, ifNew looks the name up before and after and leaves an older file the name), two creations at once
// (exactly one file stays, the other device gets 'conflict'), deleting, every error kind of the Google column (G3), several
// files of one name (extra files „(dup-…)“, a tie decided by the id), a stale id (404 → missing, looked up again), uploads over
// 5 MB (resumable in one piece), the change query, the check (about with and without user, userinfo, ID token), the sign-in
// address and the fragment answers with errors, the token model's end (no refresh, no request), the revocation without CORS.

import { describe, expect, it } from 'vitest';

import { connectionFromSignIn, encodeConnection, openConnection, parseConnection } from '../../src/core/sync/connections';
import { FileStoreError, type HttpFetch, type HttpPort } from '../../src/core/sync/fileStore';
import { canonicalPaths, duplicateName, GDRIVE_BOUNDARY, GDRIVE_LISTING_MAX_AGE_MS, GDRIVE_MULTIPART_MAX_BYTES, type GdriveStore, gdriveVersion } from '../../src/core/sync/gdrive';
import { authorizeUrl, OAUTH_CANCELLED_TEXT, OAUTH_INTERACTION_TEXT, parseOAuthReturn, returnParams, revokeByForm } from '../../src/core/sync/oauth';
import { GDRIVE_OAUTH, reversedClientId } from '../../src/core/sync/oauthProviders';
import { googleError, TEST_GOOGLE_IOS_CLIENT_ID, TEST_GOOGLE_WEB_CLIENT_ID } from '../fakes/gdriveFake';
import { type Cloud, cloud, GOOGLE_IOS_REDIRECT, REDIRECT, signedIn, storeOf } from './oauthCloud';

const T0 = Date.UTC(2026, 9, 28, 9, 0, 0);

async function setup(opts: { browser?: boolean } = {}) {
  let now = T0;
  const c = cloud({ now: () => now });
  const spec = await signedIn(c, 'gdrive', { now, browser: opts.browser });
  const s = storeOf(c, spec, new Map(), { browser: opts.browser }) as GdriveStore;
  return { c, s, spec, tick: (ms: number) => void (now += ms), now: () => now };
}

const kindOf = async (p: Promise<unknown>) => (await p.then(() => undefined, (e: unknown) => e)) as FileStoreError | undefined;

describe('Google Drive store: listing, reading, writing', () => {
  it('lists flat names as folders, in pages of the asked size; list(dir) reuses the listing for 10 s, once per folder; list("") always loads', async () => {
    const { c, s, tick } = await setup();
    c.gd.pageSize = 2;
    for (const n of ['manifest.json', 'devices/a.json', 'log/a.jsonl', 'log/b.jsonl', 'assets/ab/x.json']) c.gd.put(n, n);
    expect((await s.list('')).map((e) => e.name)).toEqual(['assets/', 'devices/', 'log/', 'manifest.json']);
    expect(c.gd.count(/^GET files$/)).toBe(3); // 5 files in pages of 2
    const from = c.gd.log.length;
    expect((await s.list('log')).map((e) => e.name)).toEqual(['a.jsonl', 'b.jsonl']);
    expect((await s.list('assets')).map((e) => e.name)).toEqual(['ab/']);
    expect((await s.list('assets/ab')).map((e) => e.name)).toEqual(['x.json']);
    expect(c.gd.log.length).toBe(from); // within 10 s, each folder once: no request
    // the same folder again is the next run: loaded again (a foreign file written meanwhile shows)
    c.gd.put('log/z.jsonl', 'z');
    expect((await s.list('log')).map((e) => e.name)).toEqual(['a.jsonl', 'b.jsonl', 'z.jsonl']);
    expect(c.gd.log.length).toBeGreaterThan(from);
    c.gd.drop(c.gd.named('log/z.jsonl')[0].id);
    tick(GDRIVE_LISTING_MAX_AGE_MS + 1);
    c.gd.put('log/c.jsonl', 'c');
    expect((await s.list('log')).map((e) => e.name)).toEqual(['a.jsonl', 'b.jsonl', 'c.jsonl']);
    expect(c.gd.log.length).toBeGreaterThan(from);
    const v = (await s.list('log')).find((e) => e.name === 'a.jsonl')!;
    expect(v.version).toMatch(/^1[\w-]+@1$/);
    expect(v.size).toBe('log/a.jsonl'.length);
  });

  it('reads a file; a known version is „unchanged“ without a download; a missing one is „missing“', async () => {
    const { c, s } = await setup();
    const tag = c.gd.put('manifest.json', '{"v":1}');
    const r = await s.read('manifest.json');
    expect(r).toEqual({ kind: 'file', text: '{"v":1}', version: tag });
    const from = c.gd.log.length;
    expect(await s.read('manifest.json', tag)).toEqual({ kind: 'unchanged' });
    expect(c.gd.log.slice(from)).toEqual(['GET file']);
    expect(await s.read('log/none.jsonl')).toEqual({ kind: 'missing' });
  });

  it('ifVersion: written at the known version, a conflict once another device wrote', async () => {
    const { c, s } = await setup();
    const tag = c.gd.put('log/a.jsonl', 'a1');
    const w = await s.write('log/a.jsonl', 'a2', { ifVersion: tag });
    expect(w.version).toBe(gdriveVersion(tag.split('@')[0], '2'));
    c.gd.update('log/a.jsonl', 'fremd');
    await expect(s.write('log/a.jsonl', 'a3', { ifVersion: w.version })).rejects.toMatchObject({ kind: 'conflict' });
    expect(c.gd.named('log/a.jsonl')[0].text).toBe('fremd');
    // a version tag of a file gone meanwhile: a conflict too
    const gone = c.gd.put('log/b.jsonl', 'b');
    c.gd.drop(gone.split('@')[0]);
    await expect(s.write('log/b.jsonl', 'b2', { ifVersion: gone })).rejects.toMatchObject({ kind: 'conflict' });
  });

  it('ifNew: created when the name is free; a conflict when it exists – nothing written', async () => {
    const { c, s } = await setup();
    const w = await s.write('devices/a.json', 'eins', { ifNew: true });
    expect(c.gd.named('devices/a.json').map((f) => f.text)).toEqual(['eins']);
    expect(w.version).toBe(`${c.gd.named('devices/a.json')[0].id}@1`);
    await expect(s.write('devices/a.json', 'zwei', { ifNew: true })).rejects.toMatchObject({ kind: 'conflict' });
    expect(c.gd.named('devices/a.json').map((f) => f.text)).toEqual(['eins']);
    // a file of another device the store never listed: the fresh lookup finds it
    c.gd.put('manifest.json', 'von B');
    await expect(s.write('manifest.json', 'von A', { ifNew: true })).rejects.toMatchObject({ kind: 'conflict' });
    expect(c.gd.named('manifest.json').map((f) => f.text)).toEqual(['von B']);
  });

  it('overwrite: creates a missing file, replaces an existing one (also one the store did not know)', async () => {
    const { c, s } = await setup();
    await s.write('snapshot/a.json', 's1', { overwrite: true });
    await s.write('snapshot/a.json', 's2', { overwrite: true });
    expect(c.gd.named('snapshot/a.json').map((f) => [f.text, f.version])).toEqual([['s2', 2]]);
    c.gd.put('devices/x.json', 'alt');
    await s.write('devices/x.json', 'neu', { overwrite: true });
    expect(c.gd.named('devices/x.json').map((f) => f.text)).toEqual(['neu']);
  });

  it('deletes by id; a missing file is no error; the listing knows it at once', async () => {
    const { c, s } = await setup();
    c.gd.put('log/a.jsonl', 'a');
    expect((await s.list('log')).map((e) => e.name)).toEqual(['a.jsonl']);
    await s.remove('log/a.jsonl');
    expect(c.gd.named('log/a.jsonl')).toEqual([]);
    expect(await s.list('log')).toEqual([]);
    await expect(s.remove('log/a.jsonl')).resolves.toBeUndefined();
    await expect(s.remove('log/never.jsonl')).resolves.toBeUndefined();
  });

  it('uploads over 5 MB resumable in one piece (create and update), up to 5 MB multipart', async () => {
    const { c, s } = await setup();
    const big = 'x'.repeat(GDRIVE_MULTIPART_MAX_BYTES + 10);
    await s.write('assets/ab/big.json', big, { ifNew: true });
    expect(c.gd.log.filter((l) => l.startsWith('POST upload') || l.startsWith('PUT upload') || l.startsWith('PATCH upload'))).toEqual(['POST upload resumable', 'PUT upload session']);
    expect(c.gd.named('assets/ab/big.json')[0].text).toBe(big);
    const from = c.gd.log.length;
    await s.write('assets/ab/big.json', `${big}y`, { overwrite: true });
    expect(c.gd.log.slice(from).filter((l) => /upload/.test(l))).toEqual(['PATCH upload resumable', 'PUT upload session']);
    expect(c.gd.named('assets/ab/big.json')[0].text).toBe(`${big}y`);
    const small = c.gd.log.length;
    await s.write('log/a.jsonl', 'klein', { ifNew: true });
    expect(c.gd.log.slice(small).filter((l) => /upload/.test(l))).toEqual(['POST upload multipart']);
  });
});

describe('Google Drive store: the conditional write built on top (B4)', () => {
  it('two devices create the same file at once: exactly one stays, the other gets a conflict and deleted its own', async () => {
    const { c, s } = await setup();
    const other = storeOf(c, await signedIn(c, 'gdrive')) as GdriveStore;
    const results = await Promise.allSettled([s.write('manifest.json', 'A', { ifNew: true }), other.write('manifest.json', 'B', { ifNew: true })]);
    // both looked the name up before either created it
    expect(c.gd.count(/^POST upload multipart$/)).toBe(2);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(lost.reason).toMatchObject({ kind: 'conflict' });
    expect(c.gd.named('manifest.json')).toHaveLength(1);
    expect(c.gd.count(/^DELETE file$/)).toBe(1);
    // both stores now read the same file
    const winner = c.gd.named('manifest.json')[0].text;
    expect((await s.read('manifest.json')).kind === 'file' && (await other.read('manifest.json'))).toMatchObject({ text: winner });
  });

  it('another device creates in between (its lookup came first): the own file goes, the older one counts', async () => {
    const { c, s, tick } = await setup();
    c.gd.beforeCreate = (name) => {
      c.gd.beforeCreate = undefined;
      c.gd.put(name, 'von B');
      tick(5);
    };
    await expect(s.write('manifest.json', 'von A', { ifNew: true })).rejects.toMatchObject({ kind: 'conflict' });
    expect(c.gd.named('manifest.json').map((f) => f.text)).toEqual(['von B']);
    expect(await s.read('manifest.json')).toMatchObject({ kind: 'file', text: 'von B' });
  });

  it('the same createdTime: the id decides, alike on every device', async () => {
    const { c, s } = await setup();
    c.gd.sameCreatedTime = true;
    const other = storeOf(c, await signedIn(c, 'gdrive')) as GdriveStore;
    const results = await Promise.allSettled([s.write('devices/x.json', 'A', { ifNew: true }), other.write('devices/x.json', 'B', { ifNew: true })]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const left = c.gd.named('devices/x.json');
    expect(left).toHaveLength(1);
    // the one left has the smaller id of the two created
    expect(c.gd.deletedIds).toHaveLength(1);
    expect(c.gd.deletedIds[0] > left[0].id).toBe(true);
  });

  it('several files of one name: the oldest holds the name, the others are extra files „(dup-…)“ that can be read and deleted', async () => {
    const { c, s } = await setup();
    c.gd.put('log/a.jsonl', 'alt', { created: T0 - 2000 });
    const dupTag = c.gd.put('log/a.jsonl', 'neu', { created: T0 - 1000 });
    const dupId = dupTag.split('@')[0];
    const names = (await s.list('log')).map((e) => e.name);
    expect(names).toEqual(['a (dup-' + dupId.slice(-6) + ').jsonl', 'a.jsonl'].sort());
    expect(await s.read('log/a.jsonl')).toMatchObject({ text: 'alt' });
    expect(await s.read(`log/${duplicateName('a.jsonl', dupId)}`)).toMatchObject({ text: 'neu' });
    await s.remove(`log/${duplicateName('a.jsonl', dupId)}`);
    expect(c.gd.named('log/a.jsonl').map((f) => f.text)).toEqual(['alt']);
    // the rule alone: a tie in createdTime goes to the smaller id
    expect([...canonicalPaths([{ id: 'b', name: 'm.json', created: 1 }, { id: 'a', name: 'm.json', created: 1 }])]).toEqual([
      ['a', 'm.json'],
      ['b', 'm (dup-b).json'],
    ]);
    expect(duplicateName('manifest', 'xyz123456')).toBe('manifest (dup-123456)');
  });

  it('a stale id: 404 is „missing“ – the name is looked up again (another device made the file anew); writing finds the new file', async () => {
    const { c, s } = await setup();
    c.gd.put('manifest.json', 'eins');
    expect(await s.read('manifest.json')).toMatchObject({ text: 'eins' });
    // another device deletes and creates the file again (a new id)
    c.gd.drop(c.gd.named('manifest.json')[0].id);
    const fresh = c.gd.put('manifest.json', 'zwei');
    expect(await s.read('manifest.json')).toEqual({ kind: 'file', text: 'zwei', version: fresh });
    // gone for good: missing
    c.gd.drop(fresh.split('@')[0]);
    expect(await s.read('manifest.json')).toEqual({ kind: 'missing' });
    // overwrite after a stale id lists again and writes the file that is there now
    c.gd.put('devices/a.json', 'x');
    await s.read('devices/a.json');
    c.gd.drop(c.gd.named('devices/a.json')[0].id);
    c.gd.put('devices/a.json', 'y');
    await s.write('devices/a.json', 'z', { overwrite: true });
    expect(c.gd.named('devices/a.json').map((f) => f.text)).toEqual(['z']);
  });

  it('a late listing (a fresh file missing once): the store keeps its own new file in its listing', async () => {
    const { c, s, tick } = await setup();
    await s.write('log/own.jsonl', 'mine', { ifNew: true });
    c.gd.hiddenOnce.add('log/own.jsonl');
    tick(GDRIVE_LISTING_MAX_AGE_MS + 1);
    expect((await s.list('log')).map((e) => e.name)).toEqual(['own.jsonl']);
  });
});

describe('Google Drive store: error kinds (G3, column Google)', () => {
  const cases: [string, () => ReturnType<typeof googleError>, string, Record<string, unknown>?][] = [
    ['403 storageQuotaExceeded', () => googleError(403, 'storageQuotaExceeded'), 'quota'],
    ['429 with Retry-After', () => googleError(429, 'rateLimitExceeded', { 'retry-after': '120' }), 'rate-limit', { retryAfterMs: 120_000 }],
    ['403 userRateLimitExceeded', () => googleError(403, 'userRateLimitExceeded'), 'rate-limit'],
    ['403 rateLimitExceeded', () => googleError(403, 'rateLimitExceeded'), 'rate-limit'],
    ['403 other reasons', () => googleError(403, 'domainPolicy'), 'forbidden'],
    ['500', () => googleError(500, 'backendError'), 'server'],
  ];
  it.each(cases)('%s', async (_name, answer, kind, extra) => {
    const { c, s } = await setup();
    c.gd.failures.push(answer());
    const e = await kindOf(s.list(''));
    expect(e).toBeInstanceOf(FileStoreError);
    expect(e).toMatchObject({ kind, ...extra });
    if (kind === 'forbidden') expect(e!.message).toContain('Konto oder Datei gesperrt');
  });

  it('a failed fetch is offline, never cors (also in the browser)', async () => {
    const { c, s } = await setup();
    c.setOffline(true);
    expect(await kindOf(s.list(''))).toMatchObject({ kind: 'offline' });
    expect(c.http.browser).toBe(true);
  });

  it('401 with the token model: the key store has no newer token and there is no refresh token – auth, no request to the token endpoint', async () => {
    const { c, s } = await setup();
    await s.list('');
    c.gl.expireAccessTokens();
    const from = c.gl.log.length;
    // R13-S3B-B2: rejected before its end – the error text, not the hourly request
    expect(await kindOf(s.list(''))).toMatchObject({ kind: 'auth', message: 'Die Anmeldung bei Google Drive ist abgelaufen oder ungültig. Bitte die Verbindung erneuern.' });
    expect(c.gl.log.slice(from)).toEqual([]);
  });

  it('after an hour the access token has ended: auth before any request (the token model has nothing to refresh)', async () => {
    const { c, s, tick } = await setup();
    await s.list('');
    tick(3600_000);
    const drive = c.gd.log.length;
    const login = c.gl.log.length;
    // R13-S3B-B2: the expected end – the calm request instead of the error text
    expect(await kindOf(s.list(''))).toMatchObject({ kind: 'auth', message: 'Google Drive bittet um die stündliche Bestätigung – ein Tipp auf „Verbindung erneuern“.' });
    expect(c.gd.log.length).toBe(drive);
    expect(c.gl.log.length).toBe(login);
  });

  it('natively the refresh token renews quietly (iOS client)', async () => {
    const { c, s, tick } = await setup({ browser: false });
    await s.list('');
    tick(3600_000);
    await s.list('');
    expect(c.gl.count(/^POST \/token refresh_token$/)).toBe(1);
    c.gl.refuseRefresh = true;
    c.gl.expireAccessTokens();
    expect(await kindOf(s.list(''))).toMatchObject({ kind: 'auth' });
  });
});

describe('Google Drive store: unexpected answers and rare paths', () => {
  const ok = (body: unknown, headers: Record<string, string> = {}) => ({ status: 200, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

  it('error kinds of other statuses: 404, 400 with its message, 503 with Retry-After', async () => {
    const { c, s } = await setup();
    c.gd.failures.push(googleError(404, 'notFound'));
    expect(await kindOf(s.list(''))).toMatchObject({ kind: 'not-found' });
    c.gd.failures.push(googleError(400, 'badRequest'));
    const bad = await kindOf(s.list(''));
    expect(bad).toMatchObject({ kind: 'invalid' });
    expect(bad!.message).toContain('badRequest');
    c.gd.failures.push(googleError(503, 'backendError', { 'retry-after': '3' }));
    expect(await kindOf(s.list(''))).toMatchObject({ kind: 'server', retryAfterMs: 3000 });
    c.gd.failures.push({ status: 418, headers: {}, body: 'kein JSON' });
    expect((await kindOf(s.list('')))!.message).toContain('HTTP 418');
  });

  it('answers without the expected fields are „invalid“', async () => {
    const { c, s } = await setup();
    c.gd.failures.push(ok({ kind: 'drive#fileList' }));
    expect(await kindOf(s.list(''))).toMatchObject({ kind: 'invalid' });
    c.gd.put('a.json', 'a');
    await s.list('');
    c.gd.failures.push(ok({ nothing: true }));
    expect(await kindOf(s.read('a.json'))).toMatchObject({ kind: 'invalid' });
    c.gd.failures.push(googleError(500, 'backendError'));
    expect(await kindOf(s.read('a.json'))).toMatchObject({ kind: 'server' });
    // an upload answer without a version
    c.gd.failures.push(ok({ kind: 'drive#fileList', files: [] }), ok({ id: 'x', name: 'n.json' }));
    expect(await kindOf(s.write('n.json', 'n', { ifNew: true }))).toMatchObject({ kind: 'invalid' });
    c.gd.failures.push(ok({}));
    expect(await kindOf(s.changes())).toMatchObject({ kind: 'invalid' });
    c.gd.failures.push(googleError(403, 'insufficientScopes'));
    expect(await kindOf(s.changes())).toMatchObject({ kind: 'forbidden' });
    c.gd.failures.push(ok({ nope: 1 }));
    expect(await kindOf(s.changes('1'))).toMatchObject({ kind: 'invalid' });
    c.gd.failures.push(ok({ changes: [] }));
    expect(await kindOf(s.changes('1'))).toMatchObject({ kind: 'invalid' });
    c.gd.failures.push(googleError(500, 'x'));
    expect(await kindOf(s.changes('1'))).toMatchObject({ kind: 'server' });
  });

  it('a resumable upload whose session address is not on the upload host is refused (the token never goes elsewhere)', async () => {
    const { c, s } = await setup();
    const big = 'x'.repeat(GDRIVE_MULTIPART_MAX_BYTES + 1);
    c.gd.failures.push(ok({ kind: 'drive#fileList', files: [] }), { status: 200, headers: { location: 'https://example.org/upload?x=1' }, body: '' });
    expect(await kindOf(s.write('assets/ab/big.json', big, { ifNew: true }))).toMatchObject({ kind: 'invalid' });
    c.gd.failures.push(ok({ kind: 'drive#fileList', files: [] }), googleError(403, 'storageQuotaExceeded'));
    expect(await kindOf(s.write('assets/ab/big.json', big, { ifNew: true }))).toMatchObject({ kind: 'quota' });
    expect(c.gd.named('assets/ab/big.json')).toEqual([]);
  });

  it('ifVersion: a tag without an id or a file deleted between the check and the upload is a conflict', async () => {
    const { c, s } = await setup();
    await expect(s.write('a.json', 'x', { ifVersion: 'ohne-id' })).rejects.toMatchObject({ kind: 'conflict' });
    const tag = c.gd.put('a.json', 'a');
    const [id] = tag.split('@');
    // the metadata says the version still fits, then the file is gone
    c.gd.failures.push(ok({ id, name: 'a.json', version: '1', createdTime: new Date(T0).toISOString() }), googleError(404, 'notFound'));
    await expect(s.write('a.json', 'b', { ifVersion: tag })).rejects.toMatchObject({ kind: 'conflict' });
  });

  it('overwrite: the file vanished before the upload – the name is looked up again; a race leaves the older file the content', async () => {
    const { c, s } = await setup();
    c.gd.put('d.json', 'eins');
    await s.read('d.json');
    // the known file is gone at the upload, another one of that name exists now
    c.gd.drop(c.gd.named('d.json')[0].id);
    c.gd.put('d.json', 'fremd');
    await s.write('d.json', 'neu', { overwrite: true });
    expect(c.gd.named('d.json').map((f) => f.text)).toEqual(['neu']);
    // gone for good: created anew
    await s.read('d.json');
    c.gd.drop(c.gd.named('d.json')[0].id);
    await s.write('d.json', 'wieder', { overwrite: true });
    expect(c.gd.named('d.json').map((f) => f.text)).toEqual(['wieder']);
    // a race on creating: another device's older file gets the content, the own one goes
    c.gd.beforeCreate = (name) => {
      c.gd.beforeCreate = undefined;
      c.gd.put(name, 'alt', { created: T0 - 10_000 });
    };
    await s.write('e.json', 'meins', { overwrite: true });
    expect(c.gd.named('e.json').map((f) => f.text)).toEqual(['meins']);
    expect(c.gd.named('e.json')[0].created).toBe(T0 - 10_000);
  });

  it('reading: a file gone between metadata and content is „missing“; deleting by version tag; a refused deletion throws', async () => {
    const { c, s } = await setup();
    const tag = c.gd.put('m.json', 'm');
    const [id] = tag.split('@');
    await s.list('');
    c.gd.failures.push(ok({ id, name: 'm.json', version: '1', createdTime: new Date(T0).toISOString() }), googleError(404, 'notFound'));
    expect(await s.read('m.json')).toEqual({ kind: 'missing' });
    await s.remove('m.json', tag);
    expect(c.gd.named('m.json')).toEqual([]);
    c.gd.put('n.json', 'n');
    c.gd.failures.push(ok({ kind: 'drive#fileList', files: [{ id: 'zz', name: 'n.json', version: 3, size: 1, createdTime: 'kaputt' }] }), googleError(403, 'appNotAuthorizedToFile'));
    expect(await kindOf(s.remove('n.json'))).toMatchObject({ kind: 'forbidden' });
  });

  it('a content with the multipart boundary in it still goes up intact', async () => {
    const { c, s } = await setup();
    // a content holding the boundary and its first stand-in needs a further one (r13-rb1: the name from the code)
    const text = `a--${GDRIVE_BOUNDARY}\r\nb ${GDRIVE_BOUNDARY}-1`;
    await s.write('t.json', text, { ifNew: true });
    expect(c.gd.named('t.json')[0].text).toBe(text);
  });

  it('changes: a trashed file and a file without a version; a removal of an unknown file names no path', async () => {
    const { c, s } = await setup();
    c.gd.failures.push(
      ok({
        newStartPageToken: '9',
        changes: [
          { fileId: 'a', removed: false, file: { name: 'log/a.jsonl', trashed: true } },
          { fileId: 'b', removed: false, file: { name: 'log/b.jsonl' } },
          { fileId: 'c', removed: true },
          { nothing: true },
        ],
      }),
    );
    expect(await s.changes('1')).toEqual({ token: '9', entries: [{ path: 'log/a.jsonl', deleted: true }, { path: 'log/b.jsonl' }, { deleted: true }] });
  });

  it('the check: no account in about, none from the sign-in and none in userinfo is „invalid“; a refused userinfo throws', async () => {
    const { c, s } = await setup();
    c.gd.failures.push(ok({}), ok({ email: 'x' }));
    expect(await kindOf(s.verify())).toMatchObject({ kind: 'invalid' });
    c.gd.failures.push(ok({}), googleError(403, 'forbidden'));
    expect(await kindOf(s.verify())).toMatchObject({ kind: 'forbidden' });
    c.gd.failures.push(googleError(401, 'authError'));
    expect(await kindOf(s.verify())).toMatchObject({ kind: 'auth' });
  });

  it('openConnection opens Google Drive with the token source of the platform – without one it is „noch nicht freigeschaltet“', async () => {
    const { c, spec } = await setup();
    expect(() => openConnection(spec, c.http, 'Gerät')).toThrow('Google Drive ist in dieser Version noch nicht freigeschaltet.');
    const store = openConnection({ ...spec, accountId: 'p' }, c.http, 'Gerät', () => storeOf(c, spec).tokens);
    expect(store.label).toBe('Google Drive');
    expect(typeof store.revoke).toBe('function');
  });
});

describe('Google Drive store: change query (B6)', () => {
  it('the start value, then changes with paths and versions, removals; pages over nextPageToken; the new token from the last page', async () => {
    const { c, s } = await setup();
    c.gd.put('manifest.json', 'm');
    await s.list('');
    const start = await s.changes();
    expect(start.entries).toEqual([]);
    c.gd.pageSize = 1;
    const tag = c.gd.update('manifest.json', 'm2');
    c.gd.put('log/b.jsonl', 'b');
    const batch = await s.changes(start.token);
    expect(c.gd.count(/^GET changes$/)).toBe(2);
    expect(batch.entries).toEqual([
      { path: 'manifest.json', version: tag },
      { path: 'log/b.jsonl', version: expect.stringMatching(/@1$/) },
    ]);
    c.gd.drop(c.gd.named('manifest.json')[0].id);
    const gone = await s.changes(batch.token);
    expect(gone.entries).toEqual([{ path: 'manifest.json', deleted: true }]);
    expect((await s.changes(gone.token)).entries).toEqual([]);
  });
});

describe('Google Drive store: the check before connecting (B4)', () => {
  it('about › user names the account (permissionId, e-mail); the place is the hidden app folder', async () => {
    const { c, s } = await setup();
    expect(await s.verify()).toEqual({ accountId: c.gl.account.permissionId, account: c.gl.account.email, location: '' });
    expect(c.gd.count(/^GET userinfo$/)).toBe(0);
  });

  it('without a user in about: in the browser userinfo (openid email); natively the account of the ID token', async () => {
    const web = await setup();
    web.c.gd.aboutWithoutUser = true;
    expect(await web.s.verify()).toEqual({ accountId: web.c.gl.account.sub, account: web.c.gl.account.email, location: '' });
    expect(web.c.gd.count(/^GET userinfo$/)).toBe(1);
    const app = await setup({ browser: false });
    app.c.gd.aboutWithoutUser = true;
    expect(app.spec.accountId).toBe(app.c.gl.account.sub);
    expect(await app.s.verify()).toEqual({ accountId: app.c.gl.account.sub, account: app.c.gl.account.email, location: '' });
    expect(app.c.gd.count(/^GET userinfo$/)).toBe(0);
  });
});

describe('Google sign-in (B1, B2)', () => {
  it('browser: the token model – response_type=token, include_granted_scopes, login_hint, no PKCE; scopes drive.appdata and openid email only', () => {
    const u = new URL(authorizeUrl(GDRIVE_OAUTH, 'web', { clientId: TEST_GOOGLE_WEB_CLIENT_ID, redirectUri: REDIRECT, state: 's', challenge: 'c', loginHint: 'anna@gmail.com' }));
    expect(`${u.origin}${u.pathname}`).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(u.searchParams)).toEqual({
      client_id: TEST_GOOGLE_WEB_CLIENT_ID,
      response_type: 'token',
      redirect_uri: REDIRECT,
      scope: 'https://www.googleapis.com/auth/drive.appdata openid email',
      state: 's',
      include_granted_scopes: 'true',
      login_hint: 'anna@gmail.com',
    });
    expect(u.searchParams.get('scope')).not.toMatch(/auth\/drive( |$)/);
  });

  it('app: code with PKCE over the iOS client and its own return (reversed client id), Android the package name', () => {
    const u = new URL(authorizeUrl(GDRIVE_OAUTH, 'ios', { clientId: TEST_GOOGLE_IOS_CLIENT_ID, redirectUri: GOOGLE_IOS_REDIRECT, state: 's', challenge: 'c' }));
    expect(u.searchParams.get('response_type')).toBe('code');
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    expect(u.searchParams.get('include_granted_scopes')).toBeNull();
    expect(GOOGLE_IOS_REDIRECT).toBe('com.googleusercontent.apps.123456789012-b0a1testiosclient:/oauthredirect');
    expect(reversedClientId(TEST_GOOGLE_IOS_CLIENT_ID)).toBe('com.googleusercontent.apps.123456789012-b0a1testiosclient');
    expect(GDRIVE_OAUTH.nativeRedirectUri!('android', 'x', 'at.example.app')).toBe('at.example.app:/oauthredirect');
    expect(GDRIVE_OAUTH.nativeRedirectUri!('android', 'x', undefined)).toBeUndefined();
  });

  it('fragment answers: the token with its lifetime; access_denied, interaction_required and a foreign state as errors', () => {
    const at = (h: string) => parseOAuthReturn(returnParams(`${REDIRECT}#${h}`), 's');
    expect(at('access_token=ya29.x&token_type=Bearer&expires_in=3599&scope=a&state=s')).toEqual({ kind: 'token', accessToken: 'ya29.x', expiresIn: 3599 });
    expect(at('error=access_denied&state=s')).toMatchObject({ kind: 'error', reason: 'cancelled', message: OAUTH_CANCELLED_TEXT });
    expect(at('error=interaction_required&state=s')).toMatchObject({ kind: 'error', reason: 'interaction', message: OAUTH_INTERACTION_TEXT });
    expect(at('error=invalid_scope&state=s')).toMatchObject({ kind: 'error', reason: 'failed' });
    expect(at('access_token=ya29.x&state=fremd')).toMatchObject({ kind: 'error', reason: 'state' });
    expect(at('access_token=ya29.x')).toMatchObject({ kind: 'error', reason: 'state' });
  });

  it('the connection of the token model: no refresh token, the account from the check; kept and read back only with its access token', async () => {
    const c: Cloud = cloud({ now: () => T0 });
    const web = connectionFromSignIn(GDRIVE_OAUTH, { accessToken: 'ya29.x', expiresAt: T0 + 3599_000 }, { now: T0, browser: true });
    expect(web).toEqual({ provider: 'gdrive', accountId: '', account: '', folder: '', refreshToken: '', accessToken: 'ya29.x', accessExpiresAt: T0 + 3599_000 });
    // natively a refresh token is required
    expect(connectionFromSignIn(GDRIVE_OAUTH, { accessToken: 'ya29.x', expiresAt: T0 }, { now: T0, browser: false })).toMatch(/nannte kein Konto|dauerhafte/);
    const kept = { ...(web as object), accountId: 'p1', account: 'anna@gmail.com' } as Parameters<typeof encodeConnection>[0];
    expect(parseConnection(encodeConnection(kept, true))).toEqual(kept);
    // without the access token (natively never kept for Google in the browser) the connection is none
    expect(parseConnection(encodeConnection(kept, false))).toBeUndefined();
    // other providers still need their refresh token
    expect(parseConnection(JSON.stringify({ provider: 'onedrive', accountId: 'x', account: '', refreshToken: '', accessToken: 'a', accessExpiresAt: 1 }))).toBeUndefined();
    expect(c.gd.log).toEqual([]);
  });
});

describe('Google revocation without CORS (B3)', () => {
  /** A fetch like the browser's: an answer without CORS headers cannot be read – the request went out, fetch fails. */
  function browserLike(c: Cloud): HttpPort & { modes: (string | undefined)[] } {
    const modes: (string | undefined)[] = [];
    const fetch: HttpFetch = async (url, init) => {
      modes.push(init.mode);
      const r = await c.http.fetch(url, init);
      const cors = r.headers.get('access-control-allow-origin');
      if (init.mode === 'no-cors') return { status: 0, headers: { get: () => null }, text: async () => '' };
      if (!cors) throw new TypeError('Failed to fetch');
      return r;
    };
    return { ...c.http, fetch, browser: true, modes };
  }

  it('browser: a simple form POST with the token in the body, the answer unread – counts as sent, the token is ended', async () => {
    const { c, spec } = await setup();
    const http = browserLike(c);
    expect(await revokeByForm(http, GDRIVE_OAUTH.revokeUrl, spec.accessToken!)).toBe(true);
    expect(http.modes).toEqual(['no-cors']);
    expect(c.gl.revoked.has(spec.accessToken!)).toBe(true);
    expect(c.gl.revocations).toEqual([`token=${encodeURIComponent(spec.accessToken!)}`]);
    // no token in an address: the URL carries none
    expect(c.requests.filter((r) => r.includes('/revoke'))).toEqual([`POST ${GDRIVE_OAUTH.revokeUrl}`]);
    // a failed fetch in the browser counts as sent as well
    c.setOffline(true);
    expect(await revokeByForm(http, GDRIVE_OAUTH.revokeUrl, 'x')).toBe(true);
  });

  it('app: the refresh token is revoked (ends the whole sign-in); the answer is read', async () => {
    const { c, s, spec } = await setup({ browser: false });
    const n = { ...c.http, browser: false };
    expect(await revokeByForm(n, GDRIVE_OAUTH.revokeUrl, spec.refreshToken)).toBe(true);
    expect(c.gl.revoked.has(spec.refreshToken)).toBe(true);
    expect(await revokeByForm(n, GDRIVE_OAUTH.revokeUrl, spec.refreshToken)).toBe(false);
    // the store's revoke takes the refresh token natively
    const again = await setup({ browser: false });
    expect(await again.s.revoke()).toBe(true);
    expect(again.c.gl.revoked.has(again.spec.refreshToken)).toBe(true);
    expect(s.label).toBe('Google Drive');
  });
});
