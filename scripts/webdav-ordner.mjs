// WebDAV folder for the sync (Los 1.1-W, Paket W2): the small server the app's WebDAV client (src/core/sync/webdav.ts) needs,
// Node built-ins only. The Pi server (scripts/pi-server.mjs) serves it under /sync/; the tests use it as their WebDAV tool (W2-3).
//
// What it answers (RFC 4918, RFC 9110):
// - PROPFIND Depth 0 and 1 → 207 Multi-Status: href with the prefix (/sync/…; folders end with „/“), getetag, getcontentlength,
//   getlastmodified, resourcetype. Depth infinity or none → 403 (RFC 4918 §9.1 lets a server refuse it). The request body is
//   read and ignored: every answer carries these properties.
// - GET/HEAD of a file with ETag (If-None-Match → 304), PUT (201 new, 204 replaced, ETag in the answer; 409 when the parent
//   folder is missing, as the client expects before its MKCOL), DELETE (204), MKCOL (201; 405 exists; 409 parent missing),
//   OPTIONS (DAV: 1). Every other method 405.
// - Conditional writes after RFC 9110 §13.1 and §13.2.2: If-Match (strong comparison, „*“ = exists) and If-None-Match (weak
//   comparison, „*“ = missing) → 412 for PUT and DELETE, 304 for GET/HEAD. Check and write happen under one lock per path in this
//   process: of two writers holding the same version exactly one wins, the other gets 412. If-(Un)Modified-Since are not
//   evaluated (the app sends neither).
// - Data integrity: a PUT streams into a temp file below <root>/.shoji-server/tmp (same file system), is fsynced and only then
//   renamed over the target (atomic); the folder is fsynced after (best effort). A power cut leaves the old file or the new one,
//   never half of one; a broken or too large upload (413 over maxBytes, default DEFAULT_MAX_BYTES) is never renamed. Temp files
//   left by a cut are removed at the next start.
// - ETag = the first 128 bits of SHA-256 over the content, in quotes: a strong validator (RFC 9110 §8.8.1) that changes with
//   every change of the content and stays for the same content. Computed while a PUT streams in, else from the file; kept per
//   file identity (device, inode, size, mtime, ctime), so a file changed behind the server's back is hashed anew. The table is
//   saved to .shoji-server/etags.json (atomically, ETAGS_SAVE_MS after a change and at flush()) and loaded at the start, so a
//   restart (reboot, new server files) does not read and hash every file again at the first PROPFIND of each device (RW-W2-1,
//   r14-wn4); an entry is used only while the identity is the same, a broken or missing file only costs that hashing.
// - Paths: decoded per segment; „.“, „..“, „/“ or „\\“ inside a segment, NUL and control characters → 403 (on Windows also its
//   reserved characters and a trailing dot or space); a symlink anywhere below the root → 403 (lstat on every part, the last one
//   opened with O_NOFOLLOW where the system has it): nothing outside the data folder is read or written. The server's own
//   folder .shoji-server is hidden in listings and refused – on Windows and macOS in any case (.SHOJI-SERVER is the same folder
//   there; RW-W2-3, r14-wn4), on Windows also under its 8.3 short name (SHOJI-~1; R14-WN4-B2).
// - DELETE removes files and empty folders only; a folder with content → 403 (the app deletes file by file:
//   deleteWorkspaceFiles in src/core/sync/httpTransport.ts). The root itself is never deleted.
// - No login: an Authorization header is ignored (the Pi is reached over Tailscale only; the app encrypts the files).
// - CORS only with the option `cors` (one origin, e.g. 1.0.10 at http://localhost:8082): answers and preflights to that origin
//   carry Access-Control-*; without it a page of another origin gets nothing it may read.
// - A failing request answers 500 (507 when the disk is full) or closes its connection; it never takes the process down.
//
// Exports: createWebDavFolder (the handler), isDavRequest, segmentsOf, preconditionStatus, claimDataFolder (one server per
// data folder), DAV_PREFIX, DEFAULT_MAX_BYTES, SERVER_DIR, ETAGS_FILE, ETAGS_SAVE_MS.

import { Buffer } from 'node:buffer';
import { createHash, randomUUID } from 'node:crypto';
import { constants, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { lstat, mkdir, open, readdir, realpath, rename, rmdir, unlink } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, sep } from 'node:path';

/** Where the app finds the folder (location.origin + DAV_PREFIX, SERVER_FOLDER_PATH in src/core/sync/connections.ts). */
export const DAV_PREFIX = '/sync/';
/**
 * Largest PUT by default: 256 MB, five times the largest file the app's sync writes (ASSET_SYNC_FILE_MAX_CHARS, 50 MB, a
 * sealed medium in src/core/domain/limits.ts) – photos and attachments fit with room to spare; a runaway client cannot fill the
 * card with one request. Option maxBytes (pi-server --max-mb) changes it.
 */
export const DEFAULT_MAX_BYTES = 256 * 1024 * 1024;
/** The server's own folder at the root of the data folder (temp files, pid file); hidden and refused. */
export const SERVER_DIR = '.shoji-server';
const TMP_DIR = 'tmp';
const PID_FILE = 'server.pid';
/** The ETag table below SERVER_DIR (RW-W2-1): { version: 1, tags: { "<path below the root, with />": { id, etag } } }. */
export const ETAGS_FILE = 'etags.json';
/** A change of the table is saved this long after it (several writes of one sync in one save); flush() saves at once. */
export const ETAGS_SAVE_MS = 2000;
/** A PROPFIND body is a short XML request; more is refused. */
const PROPFIND_BODY_MAX = 64 * 1024;
export const DAV_METHODS = 'OPTIONS, GET, HEAD, PUT, DELETE, MKCOL, PROPFIND';
const CORS_DEFAULT_HEADERS = 'Authorization, Content-Type, Depth, If-Match, If-None-Match';
const WINDOWS = process.platform === 'win32';
const CASE_FOLDING = WINDOWS || process.platform === 'darwin';
/** Characters a path segment may not hold (Windows: also its reserved ones; there „a:b“ would be a second data stream). */
const BAD_CHARS = WINDOWS ? /[\u0000-\u001f\\:*?"<>|]|[. ]$/ : /[\u0000-\u001f\\]/;
const NOFOLLOW = constants.O_NOFOLLOW ?? 0;

const TEXT = {
  notFound: 'Nicht gefunden.',
  path: 'Dieser Pfad ist nicht erlaubt.',
  link: 'Verknüpfungen im Abgleich-Ordner werden nicht verfolgt.',
  parent: 'Der übergeordnete Ordner fehlt.',
  changed: 'Die Datei wurde inzwischen geändert (Versionskonflikt).',
  exists: 'Das gibt es schon.',
  folderNotFile: 'Ein Ordner ist keine Datei.',
  notEmpty: 'Der Ordner ist nicht leer – Dateien einzeln löschen.',
  root: 'Der Abgleich-Ordner selbst bleibt.',
  depth: 'Nur Depth 0 oder 1.',
  body: 'Diese Anfrage hat keinen Inhalt.',
  full: 'Der Speicher des Servers ist voll.',
  tooLong: 'Der Name oder Pfad ist zu lang.',
  error: 'Fehler im Server.',
  collection: 'Abgleich-Ordner von Shoji (WebDAV). Die App selbst liegt unter /.',
};

class DavError extends Error {
  constructor(status, text) {
    super(text);
    this.status = status;
  }
}

const tooLarge = (max) => `Zu groß: höchstens ${Math.round(max / (1024 * 1024))} MB je Datei.`;
const pathOf = (url) => (url ?? '/').split(/[?#]/)[0];

/**
 * Whether a request goes to the folder: every path below the prefix; the prefix without its slash only for methods other than
 * GET and HEAD – GET /sync is the app's page „Sync & Geräte“, a reload there must get the app.
 */
export function isDavRequest(method, url, prefix = DAV_PREFIX) {
  const path = pathOf(url);
  if (path.startsWith(prefix)) return true;
  return path === prefix.slice(0, -1) && method !== 'GET' && method !== 'HEAD';
}

/** The decoded segments below the prefix; throws DavError 400 (not decodable) or 403 (not allowed). */
export function segmentsOf(url, prefix = DAV_PREFIX) {
  const rest = pathOf(url).slice(prefix.length - 1);
  const out = [];
  for (const raw of rest.split('/')) {
    if (raw === '') continue;
    let s;
    try {
      s = decodeURIComponent(raw);
    } catch {
      throw new DavError(400, TEXT.path);
    }
    if (s === '.' || s === '..' || s.includes('/') || BAD_CHARS.test(s)) throw new DavError(403, TEXT.path);
    out.push(s);
  }
  if (out.length && isServerDir(out[0])) throw new DavError(403, TEXT.path);
  return out;
}

/** The server's own folder by name – on a case-folding file system (Windows, macOS) in any case (RW-W2-3). */
const isServerDir = (name) => (CASE_FOLDING ? name.toLowerCase() === SERVER_DIR : name === SERVER_DIR);

/** The entity tags of an If-Match / If-None-Match value („*“ stays „*“). */
function tagsIn(value) {
  return String(value).match(/\*|(?:W\/)?"[^"]*"/g) ?? [];
}
const opaque = (tag) => tag.replace(/^W\//, '');

/**
 * RFC 9110 §13.2.2, steps 1 and 3 (the date conditions are not evaluated): undefined = go on, else the status – 412, or 304 for
 * a GET/HEAD whose If-None-Match matches. `current.exists` false: no current representation; a folder exists without an ETag.
 */
export function preconditionStatus(method, headers, current) {
  const ifMatch = headers['if-match'];
  if (ifMatch !== undefined) {
    const tags = tagsIn(ifMatch);
    const ok = current.exists && (tags.includes('*') || (current.etag !== undefined && tags.some((t) => !t.startsWith('W/') && t === current.etag)));
    if (!ok) return 412;
  }
  const ifNoneMatch = headers['if-none-match'];
  if (ifNoneMatch !== undefined) {
    const tags = tagsIn(ifNoneMatch);
    const hit = current.exists && (tags.includes('*') || (current.etag !== undefined && tags.some((t) => t !== '*' && opaque(t) === opaque(current.etag))));
    if (hit) return method === 'GET' || method === 'HEAD' ? 304 : 412;
  }
  return undefined;
}

const escapeXml = (s) => s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);
const identity = (st) => `${st.dev}:${st.ino}:${st.size}:${st.mtimeNs}:${st.ctimeNs}`;
const httpDate = (st) => new Date(Number(st.mtimeMs)).toUTCString();
const tagOf = (hash) => `"${hash.digest('hex').slice(0, 32)}"`;
const hasBody = (req) => Number(req.headers['content-length'] ?? 0) > 0 || req.headers['transfer-encoding'] !== undefined;

function contentType(name) {
  const ext = extname(name).toLowerCase();
  if (ext === '.json') return 'application/json; charset=utf-8';
  if (ext === '.jsonl' || ext === '.txt' || ext === '.md') return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

async function lstatOrNull(path) {
  try {
    return await lstat(path, { bigint: true });
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null;
    throw e;
  }
}

/** fsync of a folder after a rename or a new entry (best effort: some systems and Windows refuse a folder handle). */
async function syncFolder(path) {
  try {
    const fh = await open(path, 'r');
    try {
      await fh.sync();
    } finally {
      await fh.close();
    }
  } catch {
    // the rename stands; only its durability across a power cut is then the file system's
  }
}

/**
 * The handler of a data folder. `root` must exist (it may itself be a link; nothing below it may). Returns
 * { handle(req, res), isDavRequest(req), root, prefix }. Leftover temp files of an earlier process are removed here.
 * @param {{ root: string, prefix?: string, maxBytes?: number, cors?: string, log?: (line: string) => void }} options
 */
export function createWebDavFolder({ root, prefix = DAV_PREFIX, maxBytes = DEFAULT_MAX_BYTES, cors = undefined, log = () => {} }) {
  const base = realpathSync(root);
  const tmpDir = join(base, SERVER_DIR, TMP_DIR);
  mkdirSync(tmpDir, { recursive: true });
  for (const name of readdirSync(tmpDir)) rmSync(join(tmpDir, name), { recursive: true, force: true });
  const etagsFile = join(base, SERVER_DIR, ETAGS_FILE);
  /** ETag per full path with the identity of the file it belongs to; loaded from etags.json, saved after changes. */
  const tags = loadTags(base, etagsFile, log);
  let saveTimer;
  /** Saves the table now (temp file + rename: a cut leaves the old table or the new one). */
  function flush() {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    const out = {};
    for (const [full, entry] of tags) out[relative(base, full).split(sep).join('/')] = entry;
    const tmp = join(tmpDir, `etags-${process.pid}.tmp`); // a leftover goes with the temp files at the next start
    try {
      writeFileSync(tmp, JSON.stringify({ version: 1, tags: out }));
      renameSync(tmp, etagsFile);
    } catch (e) {
      rmSync(tmp, { force: true });
      log(`WebDAV: ${ETAGS_FILE} nicht gespeichert → ${e?.code ?? e?.message ?? e}`); // only the next start hashes again
    }
  }
  const changed = () => {
    if (saveTimer === undefined) saveTimer = setTimeout(flush, ETAGS_SAVE_MS).unref();
  };
  const setTag = (full, entry) => {
    tags.set(full, entry);
    changed();
  };
  /** Per path the end of its queue (check and write in order). */
  const locks = new Map();

  const lockKey = (segs) => (CASE_FOLDING ? segs.join('/').toLowerCase() : segs.join('/'));
  async function withLock(segs, fn) {
    const key = lockKey(segs);
    const before = locks.get(key) ?? Promise.resolve();
    let release;
    const gate = new Promise((ok) => (release = ok));
    const tail = before.then(() => gate);
    locks.set(key, tail);
    await before;
    try {
      return await fn();
    } finally {
      release();
      if (locks.get(key) === tail) locks.delete(key);
    }
  }

  /** The place of the segments: full path, lstat (null = missing) and whether every folder above exists. */
  async function inspect(segs) {
    let dir = base;
    for (let i = 0; i < segs.length - 1; i++) {
      dir = join(dir, segs[i]);
      const st = await lstatOrNull(dir);
      if (st?.isSymbolicLink()) throw new DavError(403, TEXT.link);
      if (!st || !st.isDirectory()) return { full: join(dir, ...segs.slice(i + 1)), stat: null, parentOk: false };
    }
    const full = segs.length ? join(dir, segs[segs.length - 1]) : base;
    const stat = await lstatOrNull(full);
    if (stat && (stat.isSymbolicLink() || (!stat.isFile() && !stat.isDirectory()))) throw new DavError(403, TEXT.link);
    return { full, stat, parentOk: true };
  }

  /** Opens a file without following a link: handle, fstat, ETag; `body` when the content had to be read for the ETag. */
  async function openFile(full) {
    const fh = await open(full, constants.O_RDONLY | NOFOLLOW);
    try {
      const st = await fh.stat({ bigint: true });
      if (!st.isFile()) throw new DavError(403, TEXT.link);
      const id = identity(st);
      const known = tags.get(full);
      if (known?.id === id) return { fh, st, etag: known.etag };
      const body = await fh.readFile();
      const etag = tagOf(createHash('sha256').update(body));
      setTag(full, { id, etag });
      return { fh, st, etag, body };
    } catch (e) {
      await fh.close();
      throw e;
    }
  }

  async function currentTag(full) {
    const f = await openFile(full);
    await f.fh.close();
    return f.etag;
  }

  const corsHeaders = (req) => {
    if (!cors) return {};
    if (req.headers.origin !== cors) return { Vary: 'Origin' };
    return { 'Access-Control-Allow-Origin': cors, 'Access-Control-Expose-Headers': 'ETag, DAV', Vary: 'Origin' };
  };

  function send(req, res, status, headers, text = '') {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    // an unread body (413 over the limit, a server error) closes the connection after the answer; the rest is let run off.
    // Every other refusal reads the body off first (refuse).
    const unread = hasBody(req) && !req.readableEnded;
    const close = unread ? { Connection: 'close' } : {};
    if (status === 204 || status === 304) res.writeHead(status, { ...headers, ...close }).end();
    else res.writeHead(status, { ...headers, ...close, 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': Buffer.byteLength(text), 'Cache-Control': 'no-store' }).end(text);
    if (unread) req.resume();
  }

  /** The body chunk by chunk; leaving early (413) keeps the request, so its answer still reaches the client. */
  const chunksOf = (req) => req.iterator({ destroyOnReturn: false });

  /**
   * A refusal (409 parent missing, 403 path, 405 PUT onto a folder or MKCOL onto an existing one, 412, 414 – every DavError;
   * only the 405 of an unknown method is sent at once) while the request body is still unread (r14-wn4): the body is read
   * off first – at most maxBytes – and the connection stays. Closing it with data unread makes TCP answer with a reset, and a
   * browser that is still sending reports ERR_CONNECTION_RESET instead of the answer: at the PC (Windows, Chrome) the app's
   * snapshot PUT before its folder existed ended as „Offline“ instead of 409 → MKCOL. Over the limit (declared or counted) the
   * answer is 413 and the connection closes, as for 413 itself.
   */
  async function refuse(req, res, status, headers, text) {
    if (status !== 413 && hasBody(req) && !req.readableEnded) {
      if (Number(req.headers['content-length'] ?? 0) > maxBytes) return send(req, res, 413, headers, tooLarge(maxBytes));
      let size = 0;
      try {
        for await (const chunk of chunksOf(req)) {
          size += chunk.length;
          if (size > maxBytes) return send(req, res, 413, headers, tooLarge(maxBytes));
        }
      } catch {
        return void res.destroy(); // the client went away while sending
      }
      if (!req.complete) return void res.destroy();
    }
    send(req, res, status, headers, text);
  }

  async function readSmallBody(req) {
    let size = 0;
    for await (const chunk of chunksOf(req)) {
      size += chunk.length;
      if (size > PROPFIND_BODY_MAX) throw new DavError(413, tooLarge(PROPFIND_BODY_MAX));
    }
  }

  const hrefOf = (segs, folder) => `${prefix}${segs.map(encodeURIComponent).join('/')}${folder && segs.length ? '/' : ''}`;

  async function entryOf(segs, full, st) {
    let props;
    if (st.isDirectory()) {
      props = `<d:resourcetype><d:collection/></d:resourcetype><d:getlastmodified>${httpDate(st)}</d:getlastmodified>`;
    } else {
      const f = await openFile(full);
      await f.fh.close();
      props = `<d:resourcetype/><d:getetag>${escapeXml(f.etag)}</d:getetag><d:getcontentlength>${f.st.size}</d:getcontentlength><d:getlastmodified>${httpDate(f.st)}</d:getlastmodified>`;
    }
    return `<d:response><d:href>${escapeXml(hrefOf(segs, st.isDirectory()))}</d:href><d:propstat><d:prop>${props}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`;
  }

  async function propfind(req, res, segs, headers) {
    await readSmallBody(req);
    const depth = req.headers.depth;
    if (depth !== '0' && depth !== '1') throw new DavError(403, TEXT.depth);
    const target = await inspect(segs);
    if (!target.stat) throw new DavError(404, TEXT.notFound);
    const entries = [await entryOf(segs, target.full, target.stat)];
    if (depth === '1' && target.stat.isDirectory()) {
      const names = (await readdir(target.full)).sort();
      for (const name of names) {
        if (segs.length === 0 && isServerDir(name)) continue;
        if (BAD_CHARS.test(name)) continue; // a name no request could address
        const full = join(target.full, name);
        const st = await lstatOrNull(full);
        if (!st || (!st.isFile() && !st.isDirectory())) continue; // gone meanwhile, a link or the like: not listed
        try {
          entries.push(await entryOf([...segs, name], full, st));
        } catch (e) {
          if (e.code !== 'ENOENT' && e.code !== 'ELOOP') throw e; // replaced or removed between listing and reading
        }
      }
    }
    const body = `<?xml version="1.0" encoding="utf-8"?>\n<d:multistatus xmlns:d="DAV:">${entries.join('')}</d:multistatus>`;
    res.writeHead(207, { ...headers, 'Content-Type': 'application/xml; charset=utf-8', 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store' }).end(body);
  }

  async function get(req, res, segs, headers) {
    const target = await inspect(segs);
    if (!target.stat) throw new DavError(404, TEXT.notFound);
    if (target.stat.isDirectory()) return send(req, res, 200, headers, TEXT.collection);
    const f = await openFile(target.full);
    let handedOver = false;
    try {
      const pre = preconditionStatus(req.method, req.headers, { exists: true, etag: f.etag });
      if (pre === 304) return send(req, res, 304, { ...headers, ETag: f.etag, 'Cache-Control': 'no-store' });
      if (pre) throw new DavError(pre, TEXT.changed);
      const head = {
        ...headers,
        ETag: f.etag,
        'Content-Type': contentType(target.full),
        'Content-Length': String(f.st.size),
        'Last-Modified': httpDate(f.st),
        'Cache-Control': 'no-store',
      };
      if (req.method === 'HEAD') return void res.writeHead(200, head).end();
      if (f.body) return void res.writeHead(200, head).end(f.body);
      res.writeHead(200, head);
      const stream = f.fh.createReadStream({ start: 0 });
      handedOver = true; // the stream closes the handle
      stream.on('error', () => res.destroy());
      res.on('close', () => stream.destroy());
      stream.pipe(res);
    } finally {
      if (!handedOver) await f.fh.close();
    }
  }

  async function put(req, res, segs, headers) {
    if (segs.length === 0) throw new DavError(405, TEXT.folderNotFile);
    const declared = req.headers['content-length'];
    if (declared !== undefined && Number(declared) > maxBytes) throw new DavError(413, tooLarge(maxBytes));
    const first = await inspect(segs);
    if (!first.parentOk) throw new DavError(409, TEXT.parent);
    if (first.stat?.isDirectory()) throw new DavError(405, TEXT.folderNotFile);
    const tmp = join(tmpDir, `${randomUUID()}.tmp`);
    try {
      const hash = createHash('sha256');
      let size = 0;
      const fh = await open(tmp, 'wx');
      try {
        for await (const chunk of chunksOf(req)) {
          size += chunk.length;
          if (size > maxBytes) throw new DavError(413, tooLarge(maxBytes));
          hash.update(chunk);
          for (let at = 0; at < chunk.length; ) at += (await fh.write(chunk, at, chunk.length - at)).bytesWritten;
        }
        // a cut connection may end the loop without an error: only a complete body is ever renamed
        if (!req.complete || (declared !== undefined && size !== Number(declared))) {
          res.destroy();
          return;
        }
        await fh.sync();
      } finally {
        await fh.close();
      }
      const etag = tagOf(hash);
      await withLock(segs, async () => {
        const now = await inspect(segs);
        if (!now.parentOk) throw new DavError(409, TEXT.parent);
        if (now.stat?.isDirectory()) throw new DavError(405, TEXT.folderNotFile);
        const pre = preconditionStatus('PUT', req.headers, { exists: !!now.stat, etag: now.stat ? await currentTag(now.full) : undefined });
        if (pre) throw new DavError(412, TEXT.changed);
        try {
          await rename(tmp, now.full);
        } catch (e) {
          if (e.code === 'ENOENT' || e.code === 'ENOTDIR') throw new DavError(409, TEXT.parent); // the folder went meanwhile
          throw e;
        }
        await syncFolder(dirname(now.full));
        const st = await lstat(now.full, { bigint: true });
        setTag(now.full, { id: identity(st), etag });
        res.writeHead(now.stat ? 204 : 201, { ...headers, ETag: etag }).end();
      });
    } finally {
      await unlink(tmp).catch(() => undefined);
    }
  }

  async function remove(req, res, segs, headers) {
    if (segs.length === 0) throw new DavError(403, TEXT.root);
    await withLock(segs, async () => {
      const target = await inspect(segs);
      if (!target.stat) throw new DavError(404, TEXT.notFound);
      const folder = target.stat.isDirectory();
      const pre = preconditionStatus('DELETE', req.headers, { exists: true, etag: folder ? undefined : await currentTag(target.full) });
      if (pre) throw new DavError(412, TEXT.changed);
      if (folder) {
        if ((await readdir(target.full)).length) throw new DavError(403, TEXT.notEmpty);
        await rmdir(target.full);
      } else {
        await unlink(target.full);
        if (tags.delete(target.full)) changed();
      }
      await syncFolder(dirname(target.full));
      send(req, res, 204, headers);
    });
  }

  async function mkcol(req, res, segs, headers) {
    if (hasBody(req)) throw new DavError(415, TEXT.body);
    if (segs.length === 0) throw new DavError(405, TEXT.exists);
    await withLock(segs, async () => {
      const target = await inspect(segs);
      if (target.stat) throw new DavError(405, TEXT.exists);
      if (!target.parentOk) throw new DavError(409, TEXT.parent);
      try {
        await mkdir(target.full);
      } catch (e) {
        if (e.code === 'EEXIST') throw new DavError(405, TEXT.exists);
        if (e.code === 'ENOENT') throw new DavError(409, TEXT.parent);
        throw e;
      }
      await syncFolder(dirname(target.full));
      send(req, res, 201, headers);
    });
  }

  function options(req, res, headers) {
    if (cors && req.headers.origin === cors && req.headers['access-control-request-method']) {
      res
        .writeHead(204, {
          ...headers,
          'Access-Control-Allow-Methods': DAV_METHODS,
          'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] ?? CORS_DEFAULT_HEADERS,
          'Access-Control-Max-Age': '600',
        })
        .end();
      return;
    }
    res.writeHead(200, { ...headers, DAV: '1', Allow: DAV_METHODS, 'MS-Author-Via': 'DAV', 'Content-Length': '0' }).end();
  }

  /**
   * Windows: the 8.3 short name of the server's own folder („SHOJI-~1“) reaches it under another name (R14-WN4-B2). A short name
   * always holds „~“; such a first segment is resolved to its long name (fs.promises.realpath is the native one:
   * GetFinalPathNameByHandle) and compared by name. A missing one is no alias.
   */
  async function isServerAlias(first) {
    if (!WINDOWS || !first.includes('~')) return false;
    try {
      return isServerDir(basename(await realpath(join(base, first))));
    } catch (e) {
      if (e?.code === 'ENOENT' || e?.code === 'ENOTDIR') return false;
      throw e;
    }
  }

  async function handle(req, res) {
    const headers = corsHeaders(req);
    try {
      if (req.method === 'OPTIONS') return options(req, res, headers);
      const segs = segmentsOf(req.url, prefix);
      if (segs.length && (await isServerAlias(segs[0]))) throw new DavError(403, TEXT.path);
      switch (req.method) {
        case 'PROPFIND':
          return await propfind(req, res, segs, headers);
        case 'GET':
        case 'HEAD':
          return await get(req, res, segs, headers);
        case 'PUT':
          return await put(req, res, segs, headers);
        case 'DELETE':
          return await remove(req, res, segs, headers);
        case 'MKCOL':
          return await mkcol(req, res, segs, headers);
        default:
          return send(req, res, 405, { ...headers, Allow: DAV_METHODS }, `${req.method} wird nicht unterstützt.`);
      }
    } catch (e) {
      if (e instanceof DavError) return await refuse(req, res, e.status, headers, e.message);
      if (e?.code === 'ENOSPC' || e?.code === 'EDQUOT') return send(req, res, 507, headers, TEXT.full);
      // a name or path longer than the file system takes: the client's request, not the server's fault – no log line (R14-W2-B1)
      if (e?.code === 'ENAMETOOLONG') return await refuse(req, res, 414, headers, TEXT.tooLong);
      // the client went away mid-request: nothing to answer
      if (e?.code === 'ECONNRESET' || e?.code === 'ERR_STREAM_PREMATURE_CLOSE' || req.destroyed) return void res.destroy();
      log(`WebDAV: ${req.method} ${pathOf(req.url)} → ${e?.code ?? e?.message ?? e}`);
      return send(req, res, 500, headers, TEXT.error);
    }
  }

  return { handle, isDavRequest: (req) => isDavRequest(req.method, req.url, prefix), root: base, prefix, flush };
}

/**
 * The ETag table of an earlier process (RW-W2-1): full path → { id, etag }. Only entries of the right shape whose path lies inside
 * the root and still exists; a missing or broken file gives an empty table (every file is then hashed once, as before).
 */
function loadTags(base, file, log) {
  const tags = new Map();
  let saved;
  try {
    saved = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    if (e?.code !== 'ENOENT') log(`WebDAV: ${ETAGS_FILE} nicht lesbar, ETags werden neu berechnet → ${e?.code ?? e?.message ?? e}`);
    return tags;
  }
  if (saved?.version !== 1 || typeof saved.tags !== 'object' || saved.tags === null) return tags;
  for (const [rel, entry] of Object.entries(saved.tags)) {
    if (typeof entry?.id !== 'string' || typeof entry?.etag !== 'string' || !/^"[0-9a-f]{32}"$/.test(entry.etag)) continue;
    const full = join(base, ...rel.split('/'));
    const inside = relative(base, full);
    if (!inside || inside.startsWith('..') || isServerDir(inside.split(sep)[0]) || !existsSync(full)) continue;
    tags.set(full, { id: entry.id, etag: entry.etag });
  }
  return tags;
}

/** Whether a process with this id is a running Pi server (Linux: its command line; elsewhere: it lives). */
function serverAlive(pid) {
  try {
    process.kill(pid, 0);
  } catch (e) {
    if (e.code !== 'EPERM') return false;
  }
  try {
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('pi-server');
  } catch {
    return process.platform !== 'linux'; // no /proc: trust that it lives
  }
}

/**
 * One server per data folder (the locks per path hold within one process only): <root>/.shoji-server/server.pid. A file of a
 * process that is gone (power cut, another pid after a reboot) is taken over. Throws with a German message when another server
 * uses the folder. Returns release().
 */
export function claimDataFolder(root) {
  const dir = join(realpathSync(root), SERVER_DIR);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, PID_FILE);
  const mine = String(process.pid);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      writeFileSync(file, mine, { flag: 'wx' });
      return () => {
        try {
          if (readFileSync(file, 'utf8') === mine) unlinkSync(file);
        } catch {
          // already gone
        }
      };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const other = Number(readFileSync(file, 'utf8').trim());
      if (Number.isInteger(other) && other > 0 && other !== process.pid && serverAlive(other)) {
        throw new Error(`Der Datenordner ${root} wird schon von einem Shoji-Server benutzt (Prozess ${other}).`);
      }
      rmSync(file, { force: true });
    }
  }
  throw new Error(`Der Datenordner ${root} ließ sich nicht belegen.`);
}
