// WebDAV as a sync location (r13-s2 requirements 3 and 9): the adapter against a stand-in after RFC 4918 and what Nextcloud
// answers – PROPFIND Depth 0/1 (207 Multi-Status, getetag, getcontentlength, resourcetype), GET with If-None-Match (304), PUT
// with If-Match / If-None-Match: * (412), 409 for a missing parent, MKCOL (201, 405 exists), DELETE, HTTP Basic (401), OC-ETag.
// Checked: connect check (makes the sync folder), listing and multistatus parsing (prefixes, absolute hrefs, entities, a 404
// propstat), conditional reads and writes, parent folders made on demand, the ETag fallback over PROPFIND, error kinds, CORS in
// the browser vs. offline natively, address parsing, and two devices converging over the stand-in.

import { describe, expect, it } from 'vitest';

import type { Item } from '../../src/core/domain/types';
import { runSync } from '../../src/core/sync/engine';
import type { HttpFetch, HttpPort } from '../../src/core/sync/fileStore';
import { compareHlc, packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { httpTransport } from '../../src/core/sync/httpTransport';
import { diffToOps } from '../../src/core/sync/ops';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import type { SyncOp } from '../../src/core/sync/types';
import { parseMultistatus, parseWebDavUrl, webdavStore } from '../../src/core/sync/webdav';
import { type DavRes, FakeDav, WEBDAV_BASE as BASE } from '../fakes/webdavFake';

const T = Date.UTC(2026, 9, 27, 9, 0, 0);

const port = (dav: FakeDav, over: Partial<HttpPort> = {}): HttpPort => ({ fetch: dav.fetch, now: () => T, ...over });
const cfg = { url: BASE, user: 'anna', password: 'app-pass-wört', dir: 'daten' };

describe('webdavStore', () => {
  it('verify checks the login and makes the sync folder (also nested); a wrong address or password is an error', async () => {
    const dav = new FakeDav();
    await webdavStore({ ...cfg, dir: 'apps/daten' }, port(dav)).verify();
    expect(dav.dirs.has('apps/daten')).toBe(true);
    await webdavStore(cfg, port(dav)).verify();
    await webdavStore({ ...cfg, dir: '' }, port(dav)).verify();
    await expect(webdavStore({ ...cfg, password: 'falsch' }, port(dav)).verify()).rejects.toMatchObject({ kind: 'auth' });
    await expect(webdavStore({ ...cfg, url: `${BASE}gibts-nicht/` }, port(dav)).verify()).rejects.toMatchObject({ kind: 'not-found' });
  });

  it('lists with ETags (missing folder → empty), reads conditionally, writes conditionally, makes parents on demand', async () => {
    const dav = new FakeDav();
    const s = webdavStore(cfg, port(dav));
    expect(await s.list('')).toEqual([]);
    const { version: v1 } = await s.write('log/dev-a (1).jsonl', 'eins\n', { ifNew: true }); // 409 → MKCOL daten, daten/log → again
    expect(dav.dirs.has('daten/log')).toBe(true);
    await expect(s.write('log/dev-a (1).jsonl', 'zwei\n', { ifNew: true })).rejects.toMatchObject({ kind: 'conflict' });
    await expect(s.write('log/dev-a (1).jsonl', 'zwei\n', { ifVersion: '"alt"' })).rejects.toMatchObject({ kind: 'conflict' });
    const { version: v2 } = await s.write('log/dev-a (1).jsonl', 'eins\nzwei\n', { ifVersion: v1 });
    await s.write('manifest.json', '{"ä":1}', { overwrite: true });
    expect(await s.list('')).toEqual([
      { name: 'log/', version: '', size: 0 },
      { name: 'manifest.json', version: dav.files.get('daten/manifest.json')!.etag, size: 8 },
    ]);
    expect(await s.list('log')).toEqual([{ name: 'dev-a (1).jsonl', version: v2, size: 10 }]);
    expect(await s.read('log/dev-a (1).jsonl')).toEqual({ kind: 'file', text: 'eins\nzwei\n', version: v2 });
    expect(await s.read('log/dev-a (1).jsonl', v2)).toEqual({ kind: 'unchanged' });
    expect(await s.read('fehlt.json')).toEqual({ kind: 'missing' });
    await expect(s.remove('manifest.json', '"alt"')).rejects.toMatchObject({ kind: 'conflict' });
    await s.remove('manifest.json');
    await s.remove('manifest.json');
    expect(dav.files.has('daten/manifest.json')).toBe(false);
  });

  it('without an ETag in the PUT answer the version comes from PROPFIND Depth 0', async () => {
    const dav = new FakeDav();
    dav.etagOnPut = false;
    const s = webdavStore(cfg, port(dav));
    await s.write('a.json', '{}', { overwrite: true });
    const { version } = await s.write('a.json', '{"b":1}', { overwrite: true });
    expect(version).toBe(dav.files.get('daten/a.json')!.etag);
    expect(dav.log.filter((l) => l.startsWith('PROPFIND'))).toHaveLength(2);
  });

  it('error kinds; CORS in an online browser, offline otherwise', async () => {
    const dav = new FakeDav();
    const s = webdavStore(cfg, port(dav));
    const cases: [DavRes, object][] = [
      [{ status: 403 }, { kind: 'forbidden' }],
      [{ status: 404 }, { kind: 'not-found' }],
      [{ status: 507 }, { kind: 'quota', message: expect.stringContaining('voll') }],
      [{ status: 429, headers: { 'retry-after': '5' } }, { kind: 'rate-limit', retryAfterMs: 5000 }],
      [{ status: 423 }, { kind: 'server' }],
      [{ status: 503 }, { kind: 'server' }],
      [{ status: 400 }, { kind: 'invalid' }],
      [{ status: 409 }, { kind: 'not-found' }], // MKCOL of the address itself fails
    ];
    for (const [res, expected] of cases) {
      dav.failures.push(res);
      if (res.status === 409) dav.failures.push({ status: 409 });
      await expect(s.write('x.json', '{}', { overwrite: true }), String(res.status)).rejects.toMatchObject(expected);
    }
    dav.failures.push({ status: 500 });
    await expect(s.list('')).rejects.toMatchObject({ kind: 'server' });
    dav.failures.push({ status: 500 });
    await expect(s.read('x.json')).rejects.toMatchObject({ kind: 'server' });
    dav.failures.push({ status: 500 });
    await expect(s.remove('x.json')).rejects.toMatchObject({ kind: 'server' });
    const broken: HttpFetch = async () => Promise.reject(new TypeError('Failed to fetch'));
    await expect(webdavStore(cfg, { fetch: broken, now: () => T, browser: true, isOnline: () => true }).list('')).rejects.toMatchObject({
      kind: 'cors',
      message: expect.stringMatching(/^Dein Server erlaubt keinen Zugriff aus dem Browser\. In der App geht es; im Browser braucht Nextcloud/),
    });
    await expect(webdavStore(cfg, { fetch: broken, now: () => T, browser: true, isOnline: () => false }).list('')).rejects.toMatchObject({ kind: 'offline' });
    await expect(webdavStore(cfg, { fetch: broken, now: () => T }).list('')).rejects.toMatchObject({ kind: 'offline' });
  });

  it('R13-S2-B3: once the server has answered in this session, a failed request in the browser is offline, not CORS', async () => {
    const dav = new FakeDav();
    let down = false;
    const s = webdavStore(cfg, port(dav, { fetch: (url, init) => (down ? Promise.reject(new TypeError('Failed to fetch')) : dav.fetch(url, init)), browser: true, isOnline: () => true }));
    await s.verify();
    down = true; // the server restarts, a captive portal, DNS …
    await expect(s.list('')).rejects.toMatchObject({ kind: 'offline' });
    down = false;
    expect(await s.list('')).toEqual([]);
  });

  it('parses multistatus: any prefix, absolute hrefs, entities, CDATA, only 2xx propstats', () => {
    const xml = `<?xml version="1.0"?><!-- x --><multistatus xmlns="DAV:"><response><href>https://h/dav/a%20b.json</href><propstat><prop><getetag>&quot;1&quot;</getetag><getcontentlength>12</getcontentlength><resourcetype/></prop><status>HTTP/1.1 200 OK</status></propstat></response><D:response xmlns:D="DAV:"><D:href><![CDATA[/dav/ordner/]]></D:href><D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat><D:propstat><D:prop><D:getetag>"weg"</D:getetag></D:prop><D:status>HTTP/1.1 404 Not Found</D:status></D:propstat></D:response><response><href></href></response></multistatus>`;
    expect(parseMultistatus(xml)).toEqual([
      { href: 'https://h/dav/a%20b.json', etag: '"1"', size: 12, collection: false },
      { href: '/dav/ordner/', collection: true },
    ]);
  });

  it('parses addresses: https added, http only for localhost, a slash at the end', () => {
    expect(parseWebDavUrl('cloud.example.org/remote.php/dav/files/anna')).toBe('https://cloud.example.org/remote.php/dav/files/anna/');
    expect(parseWebDavUrl('HTTPS://dav.koofr.net/dav/Koofr/')).toBe('https://dav.koofr.net/dav/Koofr/');
    expect(parseWebDavUrl('http://localhost:8080/dav')).toBe('http://localhost:8080/dav/');
    for (const bad of ['', 'http://cloud.example.org/dav', 'ftp://x/y', 'https://a b/', 'https://anna:geheim@cloud.example.org/dav']) expect(parseWebDavUrl(bad), bad).toBeUndefined();
  });
});

describe('two devices over the WebDAV stand-in', () => {
  it('converge; the second run loads no file again', async () => {
    const dav = new FakeDav();
    const COLUMN = { id: 'c1', name: 'Sport', colorKey: 'green' as const, order: 0, createdAt: T, updatedAt: T };
    const item = (id: string, title: string): Item => ({ id, title, columnId: 'c1', week: '2026-W44', sortKey: `a${id}`, createdAt: T, updatedAt: T });
    const device = (id: string) => {
      const transport = httpTransport(webdavStore(cfg, port(dav)));
      let hlc: string | undefined;
      let outbox: SyncOp[] = [];
      let data: SyncData = emptySyncData();
      return {
        add(itemId: string, title: string) {
          const next = { ...data, columns: data.columns.length ? data.columns : [COLUMN], items: [...data.items, item(itemId, title)] };
          hlc = packHlc(tickHlc(unpackHlc(hlc) ?? zeroHlc(id), T));
          outbox.push(...diffToOps(data, next, hlc, id));
          data = next;
        },
        async sync() {
          const r = await runSync(transport, { hlc, outbox }, id, () => T);
          outbox = outbox.slice(r.consumed);
          hlc = hlc !== undefined && compareHlc(hlc, r.hlc) > 0 ? hlc : r.hlc;
          data = r.data;
          return data.items.map((i) => i.title).sort();
        },
      };
    };
    const a = device('dev-a');
    const b = device('dev-b');
    a.add('1', 'Laufen');
    await a.sync();
    b.add('2', 'Zahnarzt');
    expect(await b.sync()).toEqual(['Laufen', 'Zahnarzt']);
    expect(await a.sync()).toEqual(['Laufen', 'Zahnarzt']);
    const from = dav.log.length;
    expect(await a.sync()).toEqual(['Laufen', 'Zahnarzt']);
    expect(dav.log.slice(from).filter((l) => l.startsWith('GET'))).toEqual([]);
  });
});
