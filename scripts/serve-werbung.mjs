// The demo version („Werbe-Version“, r13-ad1, Auftrag runde13-los-m Paket AD1 requirement 4; V479): the same checked web
// version as start-web.bat (8082 since N368), on a port of its own (8086, own browser data), with example data for pictures and videos.
// Node built-ins only, no build at start.
//
//   node scripts/serve-werbung.mjs [port] [--neu]          the checked version from .stable/aktuell.json (default 8086)
//   node scripts/serve-werbung.mjs --dir <export> --port <n> [--hmr-stub]   any web export (tests, the picture board on 8091–8099);
//                                                            --hmr-stub for a development export such as the test build: its
//                                                            HMR client gets its WebSocket (as serve-static.mjs), else it reloads
//                                                            the page again and again (R13-AD1-B3)
//
// Every index.html this server answers – `/`, `/index.html` and each path the single-page app falls back to (/calendar, …) –
// carries the marker before `</head>`: `globalThis.__APP_WERBUNG__ = {"neu":<stamp or null>}`. Only with it the app fetches
// /werbung/kennung.json, daten.json and the pictures (public/werbung/, part of every web export) and keeps sync off (AD-E4,
// AD-E10). Everything else goes unchanged through the shared static server (scripts/serve-static.mjs) – start-web.bat,
// serve-stable.mjs and serve-static.mjs stay as they are, and 8082 never gets the marker.
// `--neu` = the start time as stamp, only in memory: the first page load replaces the data with the example data of today,
// later loads of the same server run keep changes; without `--neu` the stored state stays (AD-E7, AD-E8).
// The pointer .stable/aktuell.json is read on every request like on 8082: a newly built version appears after F5. A build without
// werbung/kennung.json (an older checked version) is refused at the start with a message.

import { Buffer } from 'node:buffer';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { exec } from 'node:child_process';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createStaticServer, fileFor } from './serve-static.mjs';

const STABLE = resolve(fileURLToPath(new URL('..', import.meta.url)), '.stable');
const POINTER = join(STABLE, 'aktuell.json');
export const DEFAULT_PORT = 8086;
/** Global the app reads (src/core/exchange/demoData.ts DEMO_MARKER). */
export const MARKER = '__APP_WERBUNG__';
/**
 * The marker's name before r13-rb4 (R6-E4): the checked version under .stable/ that was built before reads only this one, and
 * 8086 serves that build with the marker from here. Set as well until the next `npm run stable`; remove after it (1.0.1).
 */
export const OLD_MARKER = '__BOARDY_WERBUNG__';
/** The data set's name file inside an export. */
export const KENNUNG_PATH = join('werbung', 'kennung.json');
/** Ports that belong to others (N368): Robin's checked version (8082), the test build (8087), the dev server (8088). */
const FOREIGN_PORTS = new Set([8082, 8087, 8088]);

/** The script that sets the marker (under both names, OLD_MARKER); `<` written as <, so nothing in it can close the script element. */
export function markerScript(neu) {
  const value = JSON.stringify({ neu: neu ?? null }).replace(/</g, '\\u003c');
  return `<script>globalThis.${MARKER} = ${value}; globalThis.${OLD_MARKER} = globalThis.${MARKER};</script>`;
}

/** index.html with the marker right before its first `</head>` (at the start when it has none). */
export function withMarker(html, neu) {
  const at = html.indexOf('</head>');
  const script = markerScript(neu);
  return at < 0 ? script + html : html.slice(0, at) + script + html.slice(at);
}

/** Why a port is refused, or null: never another's port; with --dir never the demo version's own port either. */
export function portRefusal(port, { dir = false } = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) return `Port ${port} ist keine Portnummer.`;
  if (FOREIGN_PORTS.has(port)) return `Port ${port} gehört nicht der Werbe-Version (8082 geprüfte Version, 8087 Testfassung, 8088 Dev-Server).`;
  if (dir && port === DEFAULT_PORT) return `Port ${DEFAULT_PORT} gehört der Werbe-Version auf dem geprüften Stand; Exporte auf einem anderen Port.`;
  return null;
}

/** Folder of the active checked version (the pointer, read on every call); null without one. */
export function stableRoot() {
  try {
    const p = JSON.parse(readFileSync(POINTER, 'utf8'));
    const dir = join(STABLE, String(p.ordner));
    if (existsSync(join(dir, 'index.html'))) return dir;
  } catch {
    // no pointer yet
  }
  return null;
}

function standOf(root) {
  try {
    const s = JSON.parse(readFileSync(join(root, 'stand.json'), 'utf8'));
    return ` – geprüfter Stand ${s.commit.slice(0, 7)} vom ${s.datum}`;
  } catch {
    return '';
  }
}

/** A file (not a folder, not missing) – the static server's own test. */
function isRegularFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * The demo server: index.html and every SPA fallback with the marker (read anew each time, never cached), anything else by the
 * shared static server unchanged. `rootFor()` as in createStaticServer; `neu` = the stamp or null; `hmrStub` as there (only for a
 * development export).
 * @param {{ rootFor: () => string | null, neu?: string | null, missingText?: string, hmrStub?: boolean }} options
 */
export function createWerbungServer({ rootFor, neu = null, missingText = 'Keine geprüfte Version gefunden.', hmrStub = false }) {
  const statics = createStaticServer({ rootFor, missingText, hmrStub });
  const server = createServer((req, res) => {
    const root = rootFor();
    const file = root ? fileFor(root, req.url ?? '/') : null;
    const index = root ? join(root, 'index.html') : null;
    // the same choice as the static server: a file is served as it is, a path without a file and without an ending falls back
    const servesIndex = file !== null && (file === index || (!isRegularFile(file) && !extname(file)));
    if (!servesIndex || (req.method !== 'GET' && req.method !== 'HEAD')) {
      statics.emit('request', req, res);
      return;
    }
    let html;
    try {
      html = readFileSync(index, 'utf8');
    } catch {
      statics.emit('request', req, res);
      return;
    }
    const body = Buffer.from(withMarker(html, neu), 'utf8');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'Content-Length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  if (hmrStub) {
    // the shared static server holds the dev client's WebSockets (serve-static.mjs stays as it is, AD-E2): its upgrades go there,
    // and closing this server closes those sockets too
    server.on('upgrade', (req, socket, head) => statics.emit('upgrade', req, socket, head));
    const closeServer = server.close.bind(server);
    server.close = (callback) => {
      statics.close();
      return closeServer(callback);
    };
  }
  return server;
}

/**
 * The words when the port is taken (R13-AD1-B1): with `--neu` the running demo version must end first – a reload there would keep
 * the old data (the wrong week and weekday), so never advise it; without, a reload is all it takes.
 */
export function portInUseText(port, neu) {
  if (neu) return 'Die Werbe-Version läuft schon in einem anderen Fenster. Dort Strg+C drücken, dann start-web-ad-neu.bat noch einmal starten – erst dann kommen die Beispieldaten von heute.';
  return `Port ${port} ist schon belegt – läuft die Werbe-Version dort bereits? Dann einfach im Browser neu laden. Sonst anderen Port angeben, zum Beispiel: start-web-ad.bat 8090`;
}

/** Why a build cannot be the demo version (no index.html, no data set – an older checked version), or null. */
export function buildRefusal(root, fixed = null) {
  if (!root || !existsSync(join(root, 'index.html'))) {
    return fixed ? `${fixed} enthält keine index.html.` : 'Keine geprüfte Version gefunden (.stable fehlt). Zuerst start-web.bat starten – sie baut die geprüfte Version.';
  }
  if (!existsSync(join(root, KENNUNG_PATH))) {
    return 'Diese Version enthält keine Beispieldaten (werbung/kennung.json fehlt) – sie ist älter als die Werbe-Version. Zuerst eine neuere geprüfte Version bauen (npm run stable).';
  }
  return null;
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

export function parseArgs(argv) {
  const out = { port: undefined, dir: undefined, neu: false, hmrStub: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--neu' || a === 'neu') out.neu = true;
    else if (a === '--dir') out.dir = argv[++i];
    else if (a === '--port') out.port = Number(argv[++i]);
    else if (a === '--hmr-stub') out.hmrStub = true;
    else if (/^\d+$/.test(a)) out.port = Number(a);
    else throw new Error(`Unbekannte Angabe: ${a} (erlaubt: [port] [--neu] oder --dir <ordner> --port <n> [--hmr-stub])`);
  }
  if (out.dir !== undefined && out.port === undefined) throw new Error('Mit --dir braucht es --port <n>.');
  if (out.hmrStub && out.dir === undefined) throw new Error('--hmr-stub nur mit --dir (für eine Entwicklungsfassung wie die Testfassung).');
  out.port ??= DEFAULT_PORT;
  const refused = portRefusal(out.port, { dir: out.dir !== undefined });
  if (refused) throw new Error(refused);
  return out;
}

function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    fail(e.message);
  }
  const fixed = args.dir !== undefined ? resolve(args.dir) : null;
  const rootFor = fixed ? () => fixed : stableRoot;
  const root = rootFor();
  const refused = buildRefusal(root, fixed);
  if (refused) fail(refused);
  const neu = args.neu ? String(Date.now()) : null;
  const server = createWerbungServer({ rootFor, neu, hmrStub: args.hmrStub });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') fail(portInUseText(args.port, args.neu));
    fail(String(err));
  });
  server.listen(args.port, () => {
    const url = `http://localhost:${args.port}`;
    console.log(`Shoji-Werbe-Version läuft auf ${url}${fixed ? ` (${fixed})` : standOf(root)}`);
    console.log(neu ? 'Mit „neu“: beim ersten Laden kommen die Beispieldaten von heute, ab dann bleiben Änderungen.' : 'Änderungen bleiben; von vorn mit start-web-ad-neu.bat.');
    console.log('Beenden: Strg+C in diesem Fenster.');
    if (process.platform === 'win32' && !process.env.APP_NO_BROWSER && !fixed) exec(`start "" ${url}`);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main(process.argv.slice(2));
