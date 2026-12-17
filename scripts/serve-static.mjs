// Shared static web server with SPA fallback (Auftrag runde12-tempo, Anf. 2): the one place for MIME types, path guard, SPA
// fallback and cache headers. Node built-ins only. Used by the test build (export-test.mjs, port 8087), the measuring build
// (serve-dist.mjs, 8091–8099) and the checked version (serve-stable.mjs, 8082).
//
//   node scripts/serve-static.mjs --dir <folder> --port <n> [--hmr-stub]    serve one folder (for a quick look at any export)
//
// The app is a single-page app (Expo Router, web.output 'single'): every path without a file (/calendar, /item/…) gets
// index.html; a missing file with an extension stays 404, paths outside the folder get 403. A file that vanishes or is locked
// between the lookup and the read (an older test build being removed after a rebuild, a virus scanner on Windows) answers
// 404 or 500 instead of taking the server down.
//
// HMR stub (option `hmrStub`, flag --hmr-stub; only for a development export such as the test build, FS5-ANSICHTSWECHSEL-B2):
// a `expo export --dev` bundle still runs Expo's HMR client (expo/src/async-require/hmr.ts). It opens ws://<host>/hot; when
// that fails, `hmrUnavailableReason` is set, and every bundle loaded later (the md4c parser chunk of the markdown reader)
// calls window.location.reload() ("Bundle Splitting – Metro disconnected"). Opening a document reloads the page, the
// reloaded page opens the document again: a reload loop. With the stub the server accepts the WebSocket handshake on /hot
// (and on /message, the dev-command socket, which would only log an error) per RFC 6455 and keeps the connection open
// without ever sending data: incoming frames are dropped, a ping gets its pong, a close is answered and the socket ended.
// Off by default; the measuring build (production bundle, no HMR client) and the checked version never use it.
//
// A version without a service worker of its own (Los 1.1-W W4, Prüfung 1 of W3 R14-W3-B3): every web export since W3 carries
// /sw.js (public/). When the folder served has none – a build from before W3 such as 1.0.10, after `npm run pi:ausliefern --
// --zurueck` on the Pi or an older build on 8082 – the server answers /sw.js with RETIRE_WORKER instead of 404. A 404 would leave
// a later version's worker in the browser, and it would keep showing that version from its cache without a word. The browser
// checks /sw.js on the next load, installs this worker, and it removes the version caches, signs off and reloads the open pages:
// at the latest after one reload the page is the version on the server. A browser without a worker never asks for /sw.js.

import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

export const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

/**
 * The worker served for a missing /sw.js (head comment): takes over at once, deletes the caches of the versions' worker (public/sw.js
 * CACHE_PREFIX and MAP_CACHE – nothing else lives in this origin's Cache Storage; the data are in IndexedDB and stay), signs off and
 * reloads every open page of the origin, which then comes from the server – only when it really deleted a version cache, so a page
 * that registers /sw.js again finds nothing to delete and is not reloaded once more (R14-W4-B2: no endless loop).
 */
export const RETIRE_WORKER = `// Shoji: this version has no service worker; the one of a later version is retired (scripts/serve-static.mjs).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await self.clients.claim().catch(() => undefined);
      const names = await caches.keys();
      const gone = await Promise.all(names.filter((n) => n.startsWith('app-version-') || n === 'app-zuordnung').map((n) => caches.delete(n).then((done) => done && n.startsWith('app-version-'))));
      await self.registration.unregister();
      // only a page that came from a version cache needs the reload; without one it is the server's already (no reload loop)
      if (!gone.includes(true)) return;
      const pages = await self.clients.matchAll({ type: 'window' });
      await Promise.all(pages.map((page) => page.navigate(page.url).catch(() => undefined)));
    })(),
  );
});
`;
const RETIRE_PATH = '/sw.js';

/** Files that describe the served state; never cached, so a new build shows on the next load. */
const UNCACHED = new Set(['index.html', 'stand.json', 'stempel.json', 'sw.js']);

/** Path from the URL, never outside `root`; null for a path that escapes it or cannot be decoded. */
export function fileFor(root, urlPath) {
  let clean;
  try {
    clean = decodeURIComponent(urlPath.split('?')[0]);
  } catch {
    return null;
  }
  const full = normalize(join(root, clean));
  if (full !== root && !full.startsWith(root + sep)) return null;
  return full;
}

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false; // missing, or removed right now
  }
}

/** WebSocket paths of the Expo dev client that the HMR stub accepts: /hot (HMR, the one that matters) and /message. */
export const HMR_STUB_PATHS = new Set(['/hot', '/message']);
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'; // RFC 6455, section 1.3
/** Largest frame the stub skips without complaint; the dev client only sends JSON logs and heartbeats. */
const WS_MAX_FRAME = 64 * 1024 * 1024;

/** Sec-WebSocket-Accept for a Sec-WebSocket-Key (RFC 6455, section 4.2.2). */
export function websocketAccept(key) {
  return createHash('sha1').update(key + WS_GUID).digest('base64');
}

function rejectUpgrade(socket, status) {
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

/** One unmasked server frame; only used for control frames (payload at most 125 bytes). */
function controlFrame(opcode, payload = Buffer.alloc(0)) {
  return Buffer.concat([Buffer.from([0x80 | opcode, payload.length]), payload]);
}

/**
 * Keeps an accepted WebSocket open and silent: data frames are skipped without buffering, ping gets pong, close is echoed
 * and the socket ended; a protocol error closes with 1002, an oversized frame with 1009.
 */
function holdSilentSocket(socket, head) {
  let buf = head?.length ? Buffer.from(head) : Buffer.alloc(0);
  let skip = 0; // payload bytes of a data frame still to drop
  let done = false;
  const close = (code) => {
    if (done) return;
    done = true;
    const payload = Buffer.alloc(code ? 2 : 0);
    if (code) payload.writeUInt16BE(code);
    socket.end(controlFrame(0x8, payload));
  };
  const drain = () => {
    while (!done) {
      if (skip > 0) {
        const n = Math.min(skip, buf.length);
        skip -= n;
        buf = buf.subarray(n);
        if (skip > 0) return;
      }
      if (buf.length < 2) return;
      const opcode = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f;
      let off = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        const big = buf.readBigUInt64BE(2);
        if (big > BigInt(WS_MAX_FRAME)) return close(1009);
        len = Number(big);
        off = 10;
      }
      if (!masked || (buf[0] & 0x70) !== 0) return close(1002); // client frames are masked, no extension was agreed
      off += 4; // masking key
      if (opcode >= 0x8) {
        if (len > 125 || (buf[0] & 0x80) === 0 || opcode > 0xa) return close(1002);
        if (buf.length < off + len) return;
        const payload = Buffer.from(buf.subarray(off, off + len));
        for (let i = 0; i < payload.length; i++) payload[i] ^= buf[off - 4 + (i % 4)];
        buf = buf.subarray(off + len);
        if (opcode === 0x8) return close(payload.length >= 2 ? payload.readUInt16BE(0) : 0);
        if (opcode === 0x9) socket.write(controlFrame(0xa, payload));
        continue; // 0xA: a pong, nothing to do
      }
      if (opcode > 0x2) return close(1002); // reserved data opcodes
      if (len > WS_MAX_FRAME) return close(1009);
      if (buf.length < off) return;
      buf = buf.subarray(off);
      skip = len;
    }
  };
  socket.setTimeout(0);
  socket.setNoDelay(true);
  socket.on('data', (chunk) => {
    if (done) return;
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    drain();
  });
  socket.on('end', () => close(0)); // the client went away without a close frame
  drain();
}

/** Lets `server` accept the dev client's WebSockets (HMR_STUB_PATHS) and hold them silently; see the head comment. */
function attachHmrStub(server) {
  const sockets = new Set();
  server.on('upgrade', (req, socket, head) => {
    // Node has taken its own handlers off an upgraded socket: without this a reset by the browser (tab closed, reload)
    // would be an uncaught error that ends the server
    socket.on('error', () => socket.destroy());
    const path = (req.url ?? '/').split('?')[0];
    const key = req.headers['sec-websocket-key'];
    if (!HMR_STUB_PATHS.has(path)) return rejectUpgrade(socket, '404 Not Found');
    if (
      req.method !== 'GET' ||
      String(req.headers.upgrade).toLowerCase() !== 'websocket' ||
      req.headers['sec-websocket-version'] !== '13' ||
      typeof key !== 'string' ||
      Buffer.from(key, 'base64').length !== 16
    ) {
      return rejectUpgrade(socket, '400 Bad Request');
    }
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${websocketAccept(key)}\r\n\r\n`,
    );
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    holdSilentSocket(socket, head);
  });
  // upgraded sockets are no longer HTTP connections: close() would wait for them forever
  const closeServer = server.close.bind(server);
  server.close = (callback) => {
    for (const s of sockets) s.destroy();
    return closeServer(callback);
  };
}

/**
 * HTTP server for a static web export. `rootFor()` is asked on every request (a pointer file may name a new folder at any
 * time); it returns the folder or null (then 503 with `missingText`). `hmrStub: true` accepts the dev client's WebSockets
 * (head comment); only for a development export.
 */
export function createStaticServer({ rootFor, missingText = 'Kein Export gefunden.', hmrStub = false }) {
  const server = createServer((req, res) => {
    const root = rootFor();
    if (!root) {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' }).end(missingText);
      return;
    }
    let file = fileFor(root, req.url ?? '/');
    if (!file) {
      res.writeHead(403).end();
      return;
    }
    if (!isFile(file)) {
      if ((req.url ?? '/').split(/[?#]/)[0] === RETIRE_PATH) {
        res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-cache' }).end(RETIRE_WORKER);
        return;
      }
      if (extname(file)) {
        res.writeHead(404).end();
        return;
      }
      file = join(root, 'index.html');
    }
    const type = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream';
    const name = file.slice(file.lastIndexOf(sep) + 1);
    const cache = UNCACHED.has(name) ? 'no-cache' : 'public, max-age=31536000, immutable';
    // headers only once the file is open: a file gone in between still gets a proper status (P15-TEMPO-B3)
    const stream = createReadStream(file);
    stream.on('open', () => {
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache });
      stream.pipe(res);
    });
    stream.on('error', (err) => {
      if (res.headersSent) res.destroy();
      else res.writeHead(err.code === 'ENOENT' ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8' }).end(err.code ?? 'Lesefehler');
    });
    res.on('close', () => stream.destroy());
  });
  if (hmrStub) attachHmrStub(server);
  return server;
}

/** Resolves when nothing listens on `port`, rejects with a readable message otherwise. */
export function assertPortFree(port) {
  return new Promise((ok, ko) => {
    const probe = createServer();
    probe.once('error', (err) => ko(new Error(err.code === 'EADDRINUSE' ? `Port ${port} ist belegt.` : String(err))));
    probe.listen(port, () => probe.close(() => ok()));
  });
}

// Ports that belong to someone else: dev server (8088) and Robin's checked version (8082).
const FOREIGN_PORTS = new Set([8088, 8082]);

function main(argv) {
  let dir = null;
  let port = null;
  let hmrStub = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dir') dir = argv[++i];
    else if (a === '--port') port = Number(argv[++i]);
    else if (a === '--hmr-stub') hmrStub = true;
    else {
      console.error(`Unbekannte Angabe: ${a} (erlaubt: --dir <ordner> --port <n> --hmr-stub)`);
      process.exit(1);
    }
  }
  if (!dir || !Number.isInteger(port) || FOREIGN_PORTS.has(port)) {
    console.error('Aufruf: node scripts/serve-static.mjs --dir <ordner> --port <n> [--hmr-stub] (nie 8088 = Dev-Server, nie 8082 = geprüfte Version)');
    process.exit(1);
  }
  const root = resolve(dir);
  if (!existsSync(join(root, 'index.html'))) {
    console.error(`${root} enthält keine index.html.`);
    process.exit(1);
  }
  const server = createStaticServer({ rootFor: () => root, hmrStub });
  server.on('error', (err) => {
    console.error(err.code === 'EADDRINUSE' ? `Port ${port} ist belegt.` : String(err));
    process.exit(1);
  });
  server.listen(port, () => console.log(`${root} auf http://localhost:${port}${hmrStub ? ' mit HMR-Attrappe' : ''} (Beenden: Strg+C)`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main(process.argv.slice(2));
