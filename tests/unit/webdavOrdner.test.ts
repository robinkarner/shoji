// The WebDAV folder of the Pi server (scripts/webdav-ordner.mjs, Los 1.1-W Paket W2, requirements 1, 2 and 7a) over real HTTP:
// the methods and answers the app's client needs (PROPFIND 207 with the /sync/ prefix, GET/HEAD/304, PUT 201/204 with ETag,
// MKCOL, DELETE, OPTIONS), strong ETags, If-Match / If-None-Match with 412 after RFC 9110, concurrent writes to one path (exactly
// one wins), the path guard (.., encoded separators, symlinks out of the folder, the server's own folder), the size limit (413,
// nothing written), a cut upload (nothing written, the server goes on), leftovers of a cut removed at the start, CORS only with
// the option, and one server per data folder (claimDataFolder).

/// <reference types="node" />

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { type AddressInfo, connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { claimDataFolder, createWebDavFolder, DEFAULT_MAX_BYTES, ETAGS_FILE, ETAGS_SAVE_MS, isDavRequest, preconditionStatus, SERVER_DIR, segmentsOf } from '../../scripts/webdav-ordner.mjs';

interface Answer {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

let data = '';
let outside = '';
const servers: Server[] = [];

beforeEach(() => {
  data = mkdtempSync(join(tmpdir(), 'webdav-daten-'));
  outside = mkdtempSync(join(tmpdir(), 'webdav-draussen-'));
  davs = [];
});
afterEach(async () => {
  // closeAllConnections: a kept-alive connection of a case's fetch held close() open past the hook's 10 s under load (npm run
  // check, Nacharbeit 1.1-WN; alone green)
  await Promise.all(
    servers.splice(0).map(
      (s) =>
        new Promise<void>((ok) => {
          s.close(() => ok());
          s.closeAllConnections();
        }),
    ),
  );
  for (const dav of davs) dav.flush(); // no save timer left over the removed folder
  rmSync(data, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

/** The folders of the servers started in a case, last one last (flush() of the ETag table). */
let davs: { flush(): void }[] = [];

/** A server with the folder over `data` (options as createWebDavFolder's). */
async function serve(options: { maxBytes?: number; cors?: string; log?: (line: string) => void } = {}): Promise<number> {
  const dav = createWebDavFolder({ root: data, ...options });
  davs.push(dav);
  const server = createServer((req, res) => {
    if (dav.isDavRequest(req)) void dav.handle(req, res);
    else res.writeHead(200).end('app');
  });
  servers.push(server);
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
  return (server.address() as AddressInfo).port;
}

/** One request with the raw path (no URL parser in between). */
function call(port: number, method: string, path: string, opts: { headers?: Record<string, string>; body?: string | Buffer } = {}): Promise<Answer> {
  return new Promise((ok, ko) => {
    const headers = { ...opts.headers, ...(opts.body !== undefined ? { 'Content-Length': String(Buffer.byteLength(opts.body)) } : {}) };
    const req = request({ host: '127.0.0.1', port, path, method, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => ok({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', ko);
    req.end(opts.body);
  });
}

const etagOf = (a: Answer) => String(a.headers.etag);
const tmpFiles = () => readdirSync(join(data, SERVER_DIR, 'tmp'));

describe('WebDAV-Ordner: Methoden und Antworten', () => {
  it('OPTIONS nennt DAV 1 und die Methoden; PROPFIND Depth 0 und 1 antwortet 207 mit /sync/-Pfaden, ETag, Länge, Datum, Typ', async () => {
    const port = await serve();
    const opt = await call(port, 'OPTIONS', '/sync/');
    expect(opt.status).toBe(200);
    expect(opt.headers.dav).toBe('1');
    expect(String(opt.headers.allow)).toContain('PROPFIND');

    expect((await call(port, 'MKCOL', '/sync/shoji/')).status).toBe(201);
    const put = await call(port, 'PUT', '/sync/shoji/manifest.json', { body: '{"a":1}' });
    expect(put.status).toBe(201);

    const zero = await call(port, 'PROPFIND', '/sync/', { headers: { Depth: '0' } });
    expect(zero.status).toBe(207);
    expect(zero.headers['content-type']).toMatch(/^application\/xml/);
    expect(zero.body.match(/<d:response>/g)).toHaveLength(1);
    expect(zero.body).toContain('<d:href>/sync/</d:href>');
    expect(zero.body).toContain('<d:collection/>');

    const one = await call(port, 'PROPFIND', '/sync/shoji/', { headers: { Depth: '1' }, body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:getetag/></d:prop></d:propfind>' });
    expect(one.status).toBe(207);
    expect(one.body).toContain('<d:href>/sync/shoji/</d:href>');
    expect(one.body).toContain('<d:href>/sync/shoji/manifest.json</d:href>');
    expect(one.body).toContain(`<d:getetag>${etagOf(put).replace(/"/g, '&quot;')}</d:getetag>`);
    expect(one.body).toContain('<d:getcontentlength>7</d:getcontentlength>');
    expect(one.body).toMatch(/<d:getlastmodified>\w{3}, \d\d \w{3} \d{4} \d\d:\d\d:\d\d GMT<\/d:getlastmodified>/);

    // the server's own folder never shows; Depth infinity is refused; a missing place is 404
    const root = await call(port, 'PROPFIND', '/sync/', { headers: { Depth: '1' } });
    expect(root.body).toContain('<d:href>/sync/shoji/</d:href>');
    expect(root.body).not.toContain(SERVER_DIR);
    expect((await call(port, 'PROPFIND', '/sync/', { headers: { Depth: 'infinity' } })).status).toBe(403);
    expect((await call(port, 'PROPFIND', '/sync/', {})).status).toBe(403);
    expect((await call(port, 'PROPFIND', '/sync/fehlt/', { headers: { Depth: '0' } })).status).toBe(404);
  });

  it('PUT, GET, HEAD, 304; MKCOL 201/405/409; PUT ohne Elternordner 409; unbekannte Methode 405', async () => {
    const port = await serve();
    expect((await call(port, 'PUT', '/sync/a/b.json', { body: 'x' })).status).toBe(409);
    expect((await call(port, 'MKCOL', '/sync/a/b/')).status).toBe(409);
    expect((await call(port, 'MKCOL', '/sync/a/')).status).toBe(201);
    expect((await call(port, 'MKCOL', '/sync/a/')).status).toBe(405);
    expect((await call(port, 'MKCOL', '/sync/a/c/', { body: '<x/>' })).status).toBe(415);
    const put = await call(port, 'PUT', '/sync/a/b.json', { body: 'Grüße' });
    expect(put.status).toBe(201);
    const get = await call(port, 'GET', '/sync/a/b.json');
    expect(get.status).toBe(200);
    expect(get.body).toBe('Grüße');
    expect(etagOf(get)).toBe(etagOf(put));
    expect(get.headers['content-length']).toBe(String(Buffer.byteLength('Grüße')));
    expect(get.headers['cache-control']).toBe('no-store');
    const head = await call(port, 'HEAD', '/sync/a/b.json');
    expect([head.status, head.body, etagOf(head)]).toEqual([200, '', etagOf(put)]);
    const same = await call(port, 'GET', '/sync/a/b.json', { headers: { 'If-None-Match': etagOf(put) } });
    expect([same.status, same.body, etagOf(same)]).toEqual([304, '', etagOf(put)]);
    expect((await call(port, 'GET', '/sync/a/fehlt.json')).status).toBe(404);
    expect((await call(port, 'LOCK', '/sync/a/b.json')).status).toBe(405);
    // the file on disk is exactly the body
    expect(readFileSync(join(data, 'a', 'b.json'), 'utf8')).toBe('Grüße');
  });

  it('starke ETags: jede Inhaltsänderung gibt ein neues, derselbe Inhalt dasselbe', async () => {
    const port = await serve();
    const first = await call(port, 'PUT', '/sync/f.txt', { body: 'eins' });
    expect(etagOf(first)).toMatch(/^"[0-9a-f]{32}"$/);
    const second = await call(port, 'PUT', '/sync/f.txt', { body: 'zwei' });
    expect(second.status).toBe(204);
    expect(etagOf(second)).not.toBe(etagOf(first));
    const back = await call(port, 'PUT', '/sync/f.txt', { body: 'eins' });
    expect(etagOf(back)).toBe(etagOf(first));
    // a change behind the server's back (another program) gets a new ETag as well
    writeFileSync(join(data, 'f.txt'), 'drei, länger');
    const after = await call(port, 'GET', '/sync/f.txt');
    expect(after.body).toBe('drei, länger');
    expect([etagOf(first), etagOf(second)]).not.toContain(etagOf(after));
  });
});

describe('WebDAV-Ordner: bedingte Schreibzugriffe (RFC 9110)', () => {
  it('If-Match und If-None-Match: 412 genau dann, wenn die Bedingung nicht gilt; die Datei bleibt dabei unverändert', async () => {
    const port = await serve();
    expect((await call(port, 'PUT', '/sync/f.txt', { headers: { 'If-Match': '*' }, body: 'neu' })).status).toBe(412);
    expect((await call(port, 'PUT', '/sync/f.txt', { headers: { 'If-Match': '"abc"' }, body: 'neu' })).status).toBe(412);
    const created = await call(port, 'PUT', '/sync/f.txt', { headers: { 'If-None-Match': '*' }, body: 'v1' });
    expect(created.status).toBe(201);
    expect((await call(port, 'PUT', '/sync/f.txt', { headers: { 'If-None-Match': '*' }, body: 'nie' })).status).toBe(412);
    expect((await call(port, 'PUT', '/sync/f.txt', { headers: { 'If-None-Match': etagOf(created) }, body: 'nie' })).status).toBe(412);
    // a weak tag never matches If-Match (strong comparison)
    expect((await call(port, 'PUT', '/sync/f.txt', { headers: { 'If-Match': `W/${etagOf(created)}` }, body: 'nie' })).status).toBe(412);
    const updated = await call(port, 'PUT', '/sync/f.txt', { headers: { 'If-Match': `"0", ${etagOf(created)}` }, body: 'v2' });
    expect(updated.status).toBe(204);
    const stale = await call(port, 'PUT', '/sync/f.txt', { headers: { 'If-Match': etagOf(created) }, body: 'verloren' });
    expect(stale.status).toBe(412);
    expect(readFileSync(join(data, 'f.txt'), 'utf8')).toBe('v2');
    expect((await call(port, 'PUT', '/sync/f.txt', { headers: { 'If-Match': '*' }, body: 'v3' })).status).toBe(204);
    // DELETE: a stale version is refused, the right one removes; a missing file is 404 (RFC 9110 §13.2.1: no 2xx without it)
    const v3 = await call(port, 'GET', '/sync/f.txt');
    expect((await call(port, 'DELETE', '/sync/f.txt', { headers: { 'If-Match': etagOf(updated) } })).status).toBe(412);
    expect((await call(port, 'DELETE', '/sync/f.txt', { headers: { 'If-Match': etagOf(v3) } })).status).toBe(204);
    expect((await call(port, 'DELETE', '/sync/f.txt', { headers: { 'If-Match': etagOf(v3) } })).status).toBe(404);
    expect(tmpFiles()).toEqual([]);
  });

  it('gleichzeitige PUTs auf denselben Pfad mit derselben Version: genau einer gewinnt, die anderen bekommen 412', async () => {
    const port = await serve();
    const base = await call(port, 'PUT', '/sync/log.jsonl', { body: 'start' });
    const bodies = Array.from({ length: 12 }, (_, i) => `Gerät ${i} `.repeat(2000));
    const answers = await Promise.all(bodies.map((body) => call(port, 'PUT', '/sync/log.jsonl', { headers: { 'If-Match': etagOf(base) }, body })));
    const won = answers.filter((a) => a.status === 204);
    expect(won).toHaveLength(1);
    expect(answers.filter((a) => a.status === 412)).toHaveLength(bodies.length - 1);
    const winner = bodies[answers.indexOf(won[0])];
    expect(readFileSync(join(data, 'log.jsonl'), 'utf8')).toBe(winner);
    expect(etagOf((await call(port, 'GET', '/sync/log.jsonl')))).toBe(etagOf(won[0]));

    // twelve devices create the same file at once („only when missing“): exactly one
    const creates = await Promise.all(bodies.map((body) => call(port, 'PUT', '/sync/manifest.json', { headers: { 'If-None-Match': '*' }, body })));
    expect(creates.filter((a) => a.status === 201)).toHaveLength(1);
    expect(creates.filter((a) => a.status === 412)).toHaveLength(bodies.length - 1);
    expect(tmpFiles()).toEqual([]);
  });

  it('preconditionStatus: Reihenfolge und Vergleich nach RFC 9110 §13.2.2', () => {
    const file = { exists: true, etag: '"a"' };
    const none = { exists: false, etag: undefined };
    expect(preconditionStatus('PUT', {}, file)).toBeUndefined();
    expect(preconditionStatus('PUT', { 'if-match': '"a"' }, file)).toBeUndefined();
    expect(preconditionStatus('PUT', { 'if-match': '"b"' }, file)).toBe(412);
    expect(preconditionStatus('PUT', { 'if-match': '*' }, none)).toBe(412);
    expect(preconditionStatus('PUT', { 'if-none-match': '*' }, none)).toBeUndefined();
    expect(preconditionStatus('GET', { 'if-none-match': 'W/"a"' }, file)).toBe(304);
    expect(preconditionStatus('PUT', { 'if-none-match': 'W/"a"' }, file)).toBe(412);
    // If-Match fails first, If-None-Match is not looked at
    expect(preconditionStatus('GET', { 'if-match': '"b"', 'if-none-match': '"a"' }, file)).toBe(412);
    // a folder exists without an ETag
    expect(preconditionStatus('DELETE', { 'if-match': '*' }, { exists: true, etag: undefined })).toBeUndefined();
    expect(preconditionStatus('DELETE', { 'if-match': '"a"' }, { exists: true, etag: undefined })).toBe(412);
  });
});

describe('WebDAV-Ordner: Pfadschutz, Grenzen, Robustheit', () => {
  // the Pi (Linux) and macOS name it ENAMETOOLONG; Windows may name a too long name otherwise (not checked there)
  it.skipIf(process.platform === 'win32')('R14-W2-B1: ein zu langer Name → 414, ohne Logzeile; nichts geschrieben', async () => {
    const logs: string[] = [];
    const port = await serve({ log: (line) => logs.push(line) });
    const long = `${'a'.repeat(300)}.json`; // longer than a name may be (255 bytes)
    for (const [method, path, body] of [
      ['GET', `/sync/${long}`],
      ['HEAD', `/sync/${long}`],
      ['PUT', `/sync/${long}`, '{}'],
      ['MKCOL', `/sync/${'b'.repeat(300)}/`],
      ['DELETE', `/sync/${long}`],
      ['PROPFIND', `/sync/${'b'.repeat(300)}/`],
    ] as const) {
      const a = await call(port, method, path, { ...(body !== undefined ? { body } : {}), ...(method === 'PROPFIND' ? { headers: { Depth: '1' } } : {}) });
      expect(a.status, `${method} ${path.slice(0, 12)}`).toBe(414);
    }
    expect(logs).toEqual([]);
    expect(readdirSync(data).filter((n) => n !== SERVER_DIR)).toEqual([]);
    expect(tmpFiles()).toEqual([]);
  });

  it('kein Weg hinaus: .., kodierte Trenner, der eigene Ordner, Verknüpfungen nach draußen → 403; unlesbare Kodierung 400', async () => {
    writeFileSync(join(outside, 'geheim.txt'), 'draußen');
    mkdirSync(join(data, 'innen'));
    writeFileSync(join(data, 'innen', 'echt.txt'), 'innen');
    symlinkSync(outside, join(data, 'link'), 'junction'); // a junction needs no rights on Windows
    // a file link needs admin rights or developer mode on Windows: there it is checked only where it could be made
    let fileLink = true;
    try {
      symlinkSync(join(outside, 'geheim.txt'), join(data, 'innen', 'datei.txt'));
    } catch {
      fileLink = false;
    }
    expect(fileLink || process.platform === 'win32').toBe(true);
    const port = await serve();
    for (const path of ['/sync/../geheim.txt', '/sync/innen/../../x', '/sync/%2e%2e/x', '/sync/a%2Fb', '/sync/a%5Cb', '/sync/a%00b', `/sync/${SERVER_DIR}/server.pid`, `/sync/${SERVER_DIR}/tmp/`]) {
      expect((await call(port, 'GET', path)).status, path).toBe(403);
      expect((await call(port, 'PUT', path, { body: 'x' })).status, path).toBe(403);
    }
    expect((await call(port, 'GET', '/sync/%zz')).status).toBe(400);
    expect((await call(port, 'GET', '/sync/link/geheim.txt')).status).toBe(403);
    expect((await call(port, 'PUT', '/sync/link/neu.txt', { body: 'x' })).status).toBe(403);
    expect((await call(port, 'MKCOL', '/sync/link/neu/')).status).toBe(403);
    if (fileLink) {
      expect((await call(port, 'GET', '/sync/innen/datei.txt')).status).toBe(403);
      expect((await call(port, 'PUT', '/sync/innen/datei.txt', { body: 'überschrieben' })).status).toBe(403);
      expect((await call(port, 'DELETE', '/sync/innen/datei.txt')).status).toBe(403);
    }
    expect((await call(port, 'PROPFIND', '/sync/link/', { headers: { Depth: '1' } })).status).toBe(403);
    // links are not listed
    const list = await call(port, 'PROPFIND', '/sync/', { headers: { Depth: '1' } });
    expect(list.body).not.toContain('link');
    const inner = (await call(port, 'PROPFIND', '/sync/innen/', { headers: { Depth: '1' } })).body;
    expect(inner).toContain('/sync/innen/echt.txt');
    expect(inner).not.toContain('datei.txt');
    // nothing outside changed or appeared
    expect(readdirSync(outside)).toEqual(['geheim.txt']);
    expect(readFileSync(join(outside, 'geheim.txt'), 'utf8')).toBe('draußen');
    // the root stays; a folder with content stays; an empty one goes
    expect((await call(port, 'DELETE', '/sync/')).status).toBe(403);
    expect((await call(port, 'DELETE', '/sync/innen/')).status).toBe(403);
    expect((await call(port, 'MKCOL', '/sync/leer/')).status).toBe(201);
    expect((await call(port, 'DELETE', '/sync/leer/')).status).toBe(204);
  });

  it('Größengrenze: über maxBytes 413 (angekündigt und ohne Länge), nichts geschrieben; Standard 256 MB', async () => {
    expect(DEFAULT_MAX_BYTES).toBe(256 * 1024 * 1024);
    const port = await serve({ maxBytes: 1000 });
    expect((await call(port, 'PUT', '/sync/ok.bin', { body: Buffer.alloc(1000, 1) })).status).toBe(201);
    const big = await call(port, 'PUT', '/sync/gross.bin', { body: Buffer.alloc(1001, 1) });
    expect(big.status).toBe(413);
    expect(big.body).toContain('höchstens');
    // without a length (chunked): the server counts while it reads
    const chunked = await new Promise<number>((ok, ko) => {
      const req = request({ host: '127.0.0.1', port, path: '/sync/gross2.bin', method: 'PUT', headers: { 'Transfer-Encoding': 'chunked' } }, (res) => {
        res.resume();
        ok(res.statusCode ?? 0);
      });
      req.on('error', ko);
      for (let i = 0; i < 5; i++) req.write(Buffer.alloc(400, 2));
      req.end();
    });
    expect(chunked).toBe(413);
    expect(readdirSync(data).sort()).toEqual([SERVER_DIR, 'ok.bin']);
    expect(tmpFiles()).toEqual([]);
    expect((await call(port, 'GET', '/sync/ok.bin')).status).toBe(200);
  });

  it('r14-wn4: früh abgelehnter großer PUT (Elternordner fehlt, Pfad verboten) kommt als 409 bzw. 403 an, kein Verbindungsabriss', async () => {
    // Windows, Chrome: the app PUTs its snapshot (a few hundred KB) before the folder snapshot/ exists and expects 409 → MKCOL.
    // Closing the connection with the body still unread made TCP answer with a reset: the browser saw ERR_CONNECTION_RESET instead
    // of 409, and the state stayed „Offline“ (sync-server-ordner.spec.ts at the PC). fetch is the browser's way (undici).
    const port = await serve({ maxBytes: 64 * 1024 * 1024 });
    const big = Buffer.alloc(8 * 1024 * 1024, 7);
    for (const [path, status] of [
      ['/sync/snapshot/geraet.json', 409],
      [`/sync/${SERVER_DIR}/server.pid`, 403],
    ] as const) {
      for (let round = 0; round < 3; round++) {
        const res = await fetch(`http://127.0.0.1:${port}${path}`, { method: 'PUT', body: big, headers: { 'If-None-Match': '*' } });
        expect(res.status, `${path} Runde ${round}`).toBe(status);
        await res.text();
      }
    }
    expect((await call(port, 'MKCOL', '/sync/snapshot/')).status).toBe(201);
    const put = await fetch(`http://127.0.0.1:${port}/sync/snapshot/geraet.json`, { method: 'PUT', body: big, headers: { 'If-None-Match': '*' } });
    expect(put.status).toBe(201);
    expect(readFileSync(join(data, 'snapshot', 'geraet.json')).equals(big)).toBe(true);
    expect(tmpFiles()).toEqual([]);
  });

  it('abgerissener Upload: keine Datei, keine Reste, der Server antwortet weiter; kaputte Anfragen bringen ihn nicht zu Fall', async () => {
    const port = await serve();
    const before = await call(port, 'PUT', '/sync/f.txt', { body: 'alt' });
    await new Promise<void>((ok) => {
      const req = request({ host: '127.0.0.1', port, path: '/sync/f.txt', method: 'PUT', headers: { 'Content-Length': '100000' } });
      req.on('error', () => ok());
      req.write(Buffer.alloc(5000, 3), () => setTimeout(() => req.destroy(), 50));
    });
    // a broken request line on a raw socket
    await new Promise<void>((ok) => {
      const s = connect(port, '127.0.0.1', () => s.end('PUT /sync/x HTTP/1.1\r\nContent-Length: nein\r\n\r\n'));
      s.on('close', () => ok());
      s.on('error', () => ok());
      s.resume();
    });
    const after = await call(port, 'GET', '/sync/f.txt');
    expect([after.status, after.body, etagOf(after)]).toEqual([200, 'alt', etagOf(before)]);
    await expect.poll(() => tmpFiles()).toEqual([]);
  });

  it('Reste eines Stromausfalls im eigenen Ordner verschwinden beim Start; die Daten bleiben', async () => {
    mkdirSync(join(data, SERVER_DIR, 'tmp'), { recursive: true });
    writeFileSync(join(data, SERVER_DIR, 'tmp', 'halb.tmp'), 'halb');
    writeFileSync(join(data, 'manifest.json'), '{}');
    const port = await serve();
    expect(tmpFiles()).toEqual([]);
    expect((await call(port, 'GET', '/sync/manifest.json')).body).toBe('{}');
  });

  it('CORS nur mit Option und nur für den einen Ursprung; Vorab-Anfrage mit Methoden und Köpfen', async () => {
    const plain = await serve();
    const without = await call(plain, 'PROPFIND', '/sync/', { headers: { Depth: '0', Origin: 'http://localhost:8082' } });
    expect(without.headers['access-control-allow-origin']).toBeUndefined();
    const pre0 = await call(plain, 'OPTIONS', '/sync/', { headers: { Origin: 'http://localhost:8082', 'Access-Control-Request-Method': 'PROPFIND' } });
    expect(pre0.headers['access-control-allow-origin']).toBeUndefined();

    const port = await serve({ cors: 'http://localhost:8082' });
    const pre = await call(port, 'OPTIONS', '/sync/shoji/', {
      headers: { Origin: 'http://localhost:8082', 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'authorization, content-type, if-match' },
    });
    expect(pre.status).toBe(204);
    expect(pre.headers['access-control-allow-origin']).toBe('http://localhost:8082');
    expect(String(pre.headers['access-control-allow-methods'])).toContain('PROPFIND');
    expect(pre.headers['access-control-allow-headers']).toBe('authorization, content-type, if-match');
    const put = await call(port, 'PUT', '/sync/f.txt', { headers: { Origin: 'http://localhost:8082', Authorization: 'Basic eDp5' }, body: 'x' });
    expect(put.status).toBe(201);
    expect(put.headers['access-control-allow-origin']).toBe('http://localhost:8082');
    expect(String(put.headers['access-control-expose-headers'])).toContain('ETag');
    const foreign = await call(port, 'GET', '/sync/f.txt', { headers: { Origin: 'https://fremd.example' } });
    expect(foreign.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('isDavRequest: /sync/… ist der Ordner, GET /sync bleibt die Seite der App; segmentsOf dekodiert je Teil', () => {
    expect(isDavRequest('GET', '/sync')).toBe(false);
    expect(isDavRequest('GET', '/sync?x=1')).toBe(false);
    expect(isDavRequest('HEAD', '/sync')).toBe(false);
    expect(isDavRequest('PROPFIND', '/sync')).toBe(true);
    expect(isDavRequest('GET', '/sync/')).toBe(true);
    expect(isDavRequest('PUT', '/sync/shoji/log/a.jsonl')).toBe(true);
    expect(isDavRequest('GET', '/synchron')).toBe(false);
    expect(isDavRequest('GET', '/settings')).toBe(false);
    expect(segmentsOf('/sync/shoji/assets/a%20b.json?x')).toEqual(['shoji', 'assets', 'a b.json']);
    expect(segmentsOf('/sync/')).toEqual([]);
    expect(segmentsOf('/sync')).toEqual([]);
  });

  // R14-WN4-B4: refuse() reads a refused request's body off at most up to maxBytes – over it the answer is 413, declared or counted
  it('R14-WN4-B4: abgelehnter PUT über maxBytes (Elternordner fehlt, Pfad verboten) → 413, angekündigt und ohne Länge; 405 kommt auch bei Inhalt an', async () => {
    const max = 64 * 1024;
    const port = await serve({ maxBytes: max });
    const chunkedPut = (path: string, parts: number, size: number) =>
      new Promise<number>((ok, ko) => {
        const req = request({ host: '127.0.0.1', port, path, method: 'PUT', headers: { 'Transfer-Encoding': 'chunked' } }, (res) => {
          res.resume();
          ok(res.statusCode ?? 0);
        });
        req.on('error', ko);
        for (let i = 0; i < parts; i++) req.write(Buffer.alloc(size, 3));
        req.end();
      });
    for (const path of ['/sync/fehlt/x.json', `/sync/${SERVER_DIR}/x.json`]) {
      // declared over the limit
      const declared = await fetch(`http://127.0.0.1:${port}${path}`, { method: 'PUT', body: Buffer.alloc(max + 1, 1) });
      expect(declared.status, `${path} mit Länge`).toBe(413);
      await declared.text();
      // without a length: counted while read off (5 × 20 KB = 100 KB > 64 KB)
      expect(await chunkedPut(path, 5, 20 * 1024), `${path} ohne Länge`).toBe(413);
      // under the limit the refusal itself arrives (409 resp. 403), the body read off
      expect(await chunkedPut(path, 2, 20 * 1024), `${path} unter der Grenze`).toBe(path.includes(SERVER_DIR) ? 403 : 409);
    }
    // a 405 (PUT onto a folder) goes through refuse() as well: it arrives with a body, no reset
    expect((await call(port, 'MKCOL', '/sync/ordner/')).status).toBe(201);
    expect(await chunkedPut('/sync/ordner', 2, 20 * 1024)).toBe(405);
    expect(readdirSync(data).sort()).toEqual([SERVER_DIR, 'ordner']);
    expect(readdirSync(join(data, 'ordner'))).toEqual([]);
    expect(tmpFiles()).toEqual([]);
    expect((await call(port, 'PUT', '/sync/ordner/ok.bin', { body: 'ok' })).status).toBe(201);
  });

  // R14-WN4-B2: Windows gives a folder an 8.3 short name next to its long one (when the volume has them on) – SHOJI-~1 reached
  // the server's own folder past the name check (Prüfung 1 r14-wn4, probe at PowerShell 5.1 / NTFS)
  it.runIf(process.platform === 'win32')('R14-WN4-B2: unter Windows ist der eigene Ordner auch unter seinem Kurznamen (8.3) gesperrt', async (ctx) => {
    const release = claimDataFolder(data);
    try {
      const port = await serve();
      mkdirSync(join(data, 'sammel~1'));
      const alias = ['SHOJI-~1', 'SHOJI-~2', 'SHOJI-~3', 'SHOJI-~4'].find((n) => existsSync(join(data, n, 'server.pid')));
      if (!alias) return ctx.skip(); // 8.3 names off on this volume: nothing to reach
      for (const [method, path, body] of [
        ['GET', `/sync/${alias}/server.pid`],
        ['PUT', `/sync/${alias}/fremd.txt`, 'x'],
        ['DELETE', `/sync/${alias}/server.pid`],
        ['MKCOL', `/sync/${alias}/neu/`],
        ['PROPFIND', `/sync/${alias}/`],
        ['GET', `/sync/${alias.toLowerCase()}/server.pid`],
      ] as const) {
        const a = await call(port, method, path, { ...(body !== undefined ? { body } : {}), ...(method === 'PROPFIND' ? { headers: { Depth: '1' } } : {}) });
        expect(a.status, `${method} ${path}`).toBe(403);
      }
      expect(existsSync(join(data, SERVER_DIR, 'fremd.txt'))).toBe(false);
      expect(existsSync(join(data, SERVER_DIR, 'neu'))).toBe(false);
      expect(readFileSync(join(data, SERVER_DIR, 'server.pid'), 'utf8')).toBe(String(process.pid));
      // a folder of the data with „~“ in its name stays usable
      expect((await call(port, 'PUT', '/sync/sammel~1/a.txt', { body: 'a' })).status).toBe(201);
      expect((await call(port, 'GET', '/sync/sammel~1/a.txt')).body).toBe('a');
    } finally {
      release();
    }
  });

  // RW-W2-3 (r14-wn4): Windows and macOS fold case – there .SHOJI-SERVER is the server's own folder (pid file, temp files)
  it('RW-W2-3: der eigene Ordner ist in jeder Schreibweise gesperrt, wo das Dateisystem sie gleich behandelt', async () => {
    const folding = process.platform === 'win32' || process.platform === 'darwin';
    const release = claimDataFolder(data);
    try {
      const port = await serve();
      const variants = ['.SHOJI-SERVER', '.Shoji-Server', '.shoji-SERVER'];
      if (!folding) {
        // Linux (the Pi): another spelling is another folder, nothing of the server's
        for (const name of variants) expect(segmentsOf(`/sync/${name}/x`)).toEqual([name, 'x']);
        return;
      }
      for (const name of variants) {
        for (const [method, path, body] of [
          ['GET', `/sync/${name}/server.pid`],
          ['PUT', `/sync/${name}/server.pid`, '1'],
          ['DELETE', `/sync/${name}/server.pid`],
          ['PUT', `/sync/${name}/tmp/x.tmp`, 'x'],
          ['MKCOL', `/sync/${name}/neu/`],
          ['PROPFIND', `/sync/${name}/`],
        ] as const) {
          const a = await call(port, method, path, { ...(body !== undefined ? { body } : {}), ...(method === 'PROPFIND' ? { headers: { Depth: '1' } } : {}) });
          expect(a.status, `${method} ${path}`).toBe(403);
        }
      }
      expect(readFileSync(join(data, SERVER_DIR, 'server.pid'), 'utf8')).toBe(String(process.pid));
      expect((await call(port, 'PROPFIND', '/sync/', { headers: { Depth: '1' } })).body.toLowerCase()).not.toContain(SERVER_DIR);
    } finally {
      release();
    }
  });

  it('ein Server je Datenordner: belegt, freigegeben, die Datei eines beendeten Prozesses wird übernommen', () => {
    const release = claimDataFolder(data);
    const pidFile = join(data, SERVER_DIR, 'server.pid');
    expect(readFileSync(pidFile, 'utf8')).toBe(String(process.pid));
    release();
    expect(readdirSync(join(data, SERVER_DIR))).not.toContain('server.pid');
    writeFileSync(pidFile, '999999999'); // no such process
    const again = claimDataFolder(data);
    expect(readFileSync(pidFile, 'utf8')).toBe(String(process.pid));
    again();
  });
});

// RW-W2-1 (r14-wn4): the ETag table survives a restart – .shoji-server/etags.json, used only while the file's identity is the same
describe('WebDAV-Ordner: ETags über einen Neustart (RW-W2-1)', () => {
  const etagsPath = () => join(data, SERVER_DIR, ETAGS_FILE);
  const savedTags = () => (JSON.parse(readFileSync(etagsPath(), 'utf8')) as { version: number; tags: Record<string, { id: string; etag: string }> }).tags;
  /** The identity as the module computes it (device, inode, size, mtime and ctime in ns). */
  const identityOf = (path: string) => {
    const st = statSync(path, { bigint: true });
    return `${st.dev}:${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`;
  };

  it('gespeichert nach ETAGS_SAVE_MS und bei flush(); ein neuer Server übernimmt die Tabelle statt neu zu rechnen', async () => {
    const port = await serve();
    expect((await call(port, 'MKCOL', '/sync/shoji/')).status).toBe(201);
    const put = await call(port, 'PUT', '/sync/shoji/manifest.json', { body: '{"a":1}' });
    // the hold has an upper bound: saved by itself shortly after the change
    expect(existsSync(etagsPath())).toBe(false);
    await expect.poll(() => existsSync(etagsPath()), { timeout: ETAGS_SAVE_MS + 3000, interval: 100 }).toBe(true);
    expect(savedTags()['shoji/manifest.json']).toEqual({ id: identityOf(join(data, 'shoji', 'manifest.json')), etag: etagOf(put) });

    // a second server on the same folder: a stand-in tag of the same identity proves it is taken without hashing
    const fake = `"${'f'.repeat(32)}"`;
    writeFileSync(etagsPath(), JSON.stringify({ version: 1, tags: { 'shoji/manifest.json': { id: identityOf(join(data, 'shoji', 'manifest.json')), etag: fake } } }));
    const next = await serve();
    expect((await call(next, 'PROPFIND', '/sync/shoji/', { headers: { Depth: '1' } })).body).toContain(`<d:getetag>${fake.replace(/"/g, '&quot;')}</d:getetag>`);
    expect(etagOf(await call(next, 'GET', '/sync/shoji/manifest.json'))).toBe(fake);
    // changed behind the server's back (another identity): hashed anew, never the stored tag
    writeFileSync(join(data, 'shoji', 'manifest.json'), '{"a":2}');
    const after = etagOf(await call(next, 'GET', '/sync/shoji/manifest.json'));
    expect(after).not.toBe(fake);
    expect(after).toMatch(/^"[0-9a-f]{32}"$/);
    // DELETE takes the entry out at the next save
    expect((await call(next, 'DELETE', '/sync/shoji/manifest.json')).status).toBe(204);
    davs[davs.length - 1].flush();
    expect(savedTags()).toEqual({});
    expect(tmpFiles()).toEqual([]);
  });

  it('kaputte, fremde oder unpassende Einträge: der Server startet, rechnet neu und meldet eine kaputte Datei einmal', async () => {
    mkdirSync(join(data, 'a'));
    writeFileSync(join(data, 'a', 'f.txt'), 'inhalt');
    mkdirSync(join(data, SERVER_DIR), { recursive: true });
    const logs: string[] = [];
    writeFileSync(etagsPath(), '{ kaputt');
    const port = await serve({ log: (line) => logs.push(line) });
    const real = etagOf(await call(port, 'GET', '/sync/a/f.txt'));
    expect(real).toMatch(/^"[0-9a-f]{32}"$/);
    expect(logs).toEqual([expect.stringContaining('etags.json nicht lesbar')]);

    // entries outside the root, in the server's folder, of a missing file or with a malformed tag are dropped
    const id = identityOf(join(data, 'a', 'f.txt'));
    const fake = `"${'e'.repeat(32)}"`;
    writeFileSync(
      etagsPath(),
      JSON.stringify({ version: 1, tags: { '../draussen.txt': { id, etag: fake }, [`${SERVER_DIR}/server.pid`]: { id, etag: fake }, 'a/fehlt.txt': { id, etag: fake }, 'a/f.txt': { id, etag: 'kein-tag' } } }),
    );
    const port2 = await serve({ log: (line) => logs.push(line) });
    expect(etagOf(await call(port2, 'GET', '/sync/a/f.txt'))).toBe(real);
    davs[davs.length - 1].flush();
    expect(Object.keys(savedTags())).toEqual(['a/f.txt']);
    expect(logs).toHaveLength(1);
  });
});
