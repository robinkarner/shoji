// The app's own WebDAV client against the folder of the Pi server (Los 1.1-W Paket W2, requirement 7b): webdavStore
// (src/core/sync/webdav.ts) over the real fetch of Node, on a real HTTP server with scripts/webdav-ordner.mjs. Checked: the
// check before connecting makes the sync folder; create only when missing, read, read unchanged (304), overwrite at its version,
// a stale version is a conflict (412), parents made on demand (409 → MKCOL), listing, removing at its version; „Ordner auf
// diesem Server“ sends no Authorization, a connection with login sends it and the server ignores it; over the size limit the
// store says the space is full (413 → 'quota'); and two devices converge over the folder with the sync engine (runSync, the
// same engine 1.0.10 runs), the second run loading no file again.

/// <reference types="node" />

import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createWebDavFolder } from '../../scripts/webdav-ordner.mjs';
import type { Item } from '../../src/core/domain/types';
import { openConnection, serverFolderConnection } from '../../src/core/sync/connections';
import { runSync } from '../../src/core/sync/engine';
import type { HttpPort } from '../../src/core/sync/fileStore';
import { compareHlc, packHlc, tickHlc, unpackHlc, zeroHlc } from '../../src/core/sync/hlc';
import { httpTransport } from '../../src/core/sync/httpTransport';
import { diffToOps } from '../../src/core/sync/ops';
import { emptySyncData, type SyncData } from '../../src/core/sync/schema';
import type { SyncOp } from '../../src/core/sync/types';
import { webdavStore } from '../../src/core/sync/webdav';

const T = Date.UTC(2026, 11, 13, 9, 0, 0);

let data = '';
let server: Server | undefined;
let base = '';
/** Every request the server saw: method, path, Authorization, the answer's status. */
let seen: { method: string; path: string; auth?: string; status?: number }[] = [];

async function serve(maxBytes?: number): Promise<void> {
  const dav = createWebDavFolder({ root: data, ...(maxBytes ? { maxBytes } : {}) });
  server = createServer((req, res) => {
    const entry: (typeof seen)[number] = { method: req.method ?? '', path: req.url ?? '', auth: req.headers.authorization };
    seen.push(entry);
    res.on('finish', () => (entry.status = res.statusCode));
    if (dav.isDavRequest(req)) void dav.handle(req, res);
    else res.writeHead(404).end();
  });
  await new Promise<void>((ok) => server!.listen(0, '127.0.0.1', () => ok()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/sync/`;
}

beforeEach(() => {
  data = mkdtempSync(join(tmpdir(), 'webdav-client-'));
  seen = [];
});
afterEach(async () => {
  await new Promise<void>((ok) => (server ? server.close(() => ok()) : ok()));
  server = undefined;
  rmSync(data, { recursive: true, force: true });
});

/** Node's fetch as the app's HTTP port (natively: a failed request is offline). */
const http: HttpPort = { fetch: (url, init) => fetch(url, init), now: () => T, browser: false };

describe('der echte WebDAV-Client gegen den Ordner des Pi-Servers', () => {
  it('anlegen, lesen, unverändert lesen, mit Version überschreiben, Konflikt 412, Elternordner bei Bedarf, auflisten, entfernen', async () => {
    await serve();
    const s = webdavStore({ url: base, user: '', password: '', dir: 'shoji' }, http);
    await s.verify();
    await s.verify(); // a second check finds the folder (405 on MKCOL is fine)
    expect(await s.list('')).toEqual([]);

    const created = await s.write('manifest.json', '{"v":1}', { ifNew: true });
    expect(created.version).toMatch(/^"[0-9a-f]{32}"$/);
    await expect(s.write('manifest.json', '{"v":"zweiter"}', { ifNew: true })).rejects.toMatchObject({ kind: 'conflict' });
    expect(await s.read('manifest.json')).toEqual({ kind: 'file', text: '{"v":1}', version: created.version });
    expect(await s.read('manifest.json', created.version)).toEqual({ kind: 'unchanged' });
    expect(await s.read('fehlt.json')).toEqual({ kind: 'missing' });

    const next = await s.write('manifest.json', '{"v":2}', { ifVersion: created.version });
    expect(next.version).not.toBe(created.version);
    await expect(s.write('manifest.json', '{"v":"verloren"}', { ifVersion: created.version })).rejects.toMatchObject({ kind: 'conflict' });
    expect(await s.read('manifest.json')).toMatchObject({ text: '{"v":2}', version: next.version });

    // a file in a folder that does not exist yet: PUT 409, MKCOL, PUT again
    const log = await s.write('log/dev-a.jsonl', 'zeile 1\n', { ifNew: true });
    expect(seen.filter((r) => r.method === 'MKCOL').map((r) => r.path)).toContain('/sync/shoji/log/');
    expect(await s.list('')).toEqual([
      { name: 'log/', version: '', size: 0 },
      { name: 'manifest.json', version: next.version, size: 7 },
    ]);
    expect(await s.list('log')).toEqual([{ name: 'dev-a.jsonl', version: log.version, size: 8 }]);
    expect(await s.list('gibt-es-nicht')).toEqual([]);

    await expect(s.remove('log/dev-a.jsonl', created.version)).rejects.toMatchObject({ kind: 'conflict' });
    await s.remove('log/dev-a.jsonl', log.version);
    await s.remove('log/dev-a.jsonl', log.version); // already gone: no error
    expect(await s.list('log')).toEqual([]);
  });

  it('„Ordner auf diesem Server“ schickt keine Anmeldung; mit Anmeldung geht sie mit, der Server übergeht sie', async () => {
    await serve();
    const spec = serverFolderConnection();
    expect(spec).toEqual({ provider: 'webdav', url: '/sync/', user: '', password: '', dir: 'shoji' });
    // Node's fetch needs a full address; in the browser '/sync/' is resolved against the page (tests/web/sync-server-ordner.spec.ts)
    const own = openConnection({ ...spec, url: base }, http, 'Gerät');
    await own.verify();
    await own.write('a.json', '{}', { ifNew: true });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((r) => r.auth === undefined)).toBe(true);

    seen = [];
    const withLogin = webdavStore({ url: base, user: 'robin', password: 'beliebig', dir: 'shoji' }, http);
    expect((await withLogin.read('a.json')).kind).toBe('file');
    expect(seen[0].auth).toMatch(/^Basic /);
  });

  it('über der Größengrenze: 413 heißt für die App „Speicher voll“, nichts geschrieben', async () => {
    await serve(1024);
    const s = webdavStore({ url: base, user: '', password: '', dir: '' }, http);
    await expect(s.write('gross.json', 'x'.repeat(2000), { overwrite: true })).rejects.toMatchObject({ kind: 'quota' });
    expect(await s.list('')).toEqual([]);
  });

  it('zwei Geräte gleichen über den Ordner ab (dieselbe Engine wie 1.0.10); der zweite Lauf lädt keine Datei neu', async () => {
    await serve();
    const COLUMN = { id: 'c1', name: 'Sport', colorKey: 'green' as const, order: 0, createdAt: T, updatedAt: T };
    const item = (id: string, title: string): Item => ({ id, title, columnId: 'c1', week: '2026-W50', sortKey: `a${id}`, createdAt: T, updatedAt: T });
    const device = (id: string) => {
      const transport = httpTransport(webdavStore({ url: base, user: '', password: '', dir: 'shoji' }, http));
      let hlc: string | undefined;
      let outbox: SyncOp[] = [];
      let state: SyncData = emptySyncData();
      return {
        add(itemId: string, title: string) {
          const next = { ...state, columns: state.columns.length ? state.columns : [COLUMN], items: [...state.items, item(itemId, title)] };
          hlc = packHlc(tickHlc(unpackHlc(hlc) ?? zeroHlc(id), T));
          outbox.push(...diffToOps(state, next, hlc, id));
          state = next;
        },
        async sync() {
          const r = await runSync(transport, { hlc, outbox }, id, () => T);
          outbox = outbox.slice(r.consumed);
          hlc = hlc !== undefined && compareHlc(hlc, r.hlc) > 0 ? hlc : r.hlc;
          state = r.data;
          return state.items.map((i) => i.title).sort();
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
    const from = seen.length;
    expect(await a.sync()).toEqual(['Laufen', 'Zahnarzt']);
    // only listings (and at most conditional reads answered with 304) – no file body loaded again, nothing written
    const last = seen.slice(from);
    expect(last.length).toBeGreaterThan(0);
    expect(last.filter((r) => r.method !== 'PROPFIND' && !(r.method === 'GET' && r.status === 304))).toEqual([]);
  });
});
