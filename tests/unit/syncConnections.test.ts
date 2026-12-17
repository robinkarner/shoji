// Connections of the sync (r13-s2 requirement 4): the form check names the field to fix, how a connection is shown (provider,
// account, place, the one-line label of sync.folderName), „same place“ for „Verbindung erneuern“, the form's start values and
// the renewal input without the secret, the key-store value (tolerant parse), and the store each provider opens. Plus the
// remaining edges of the HTTP layer: WebDAV entities and broken hrefs, GitHub answers without ETag, the transport's log
// rewrite and a failing „only if new“, a body that cannot be read.

import { describe, expect, it } from 'vitest';

import {
  checkConnectionInput,
  connectionLabel,
  describeConnection,
  emptyConnectionInput,
  encodeConnection,
  inputOf,
  isServerFolder,
  openConnection,
  parseConnection,
  sameConnectionPlace,
  SERVER_FOLDER_LABEL,
  SERVER_FOLDER_PATH,
  SERVER_FOLDER_STORE_LABEL,
  serverFolderConnection,
  type ConnectionSpec,
} from '../../src/core/sync/connections';
import { drain, type HttpPort, storeError, textOf, type FileStore } from '../../src/core/sync/fileStore';
import { githubStore } from '../../src/core/sync/github';
import { httpTransport } from '../../src/core/sync/httpTransport';
import { isSameOriginPath, parseMultistatus, webdavStore } from '../../src/core/sync/webdav';
import { FakeGitHub } from '../fakes/githubFake';

const GH: ConnectionSpec = { provider: 'github', owner: 'anna', repo: 'kalender-sync', dir: 'daten', token: 'github_pat_x' };
const DAV: ConnectionSpec = { provider: 'webdav', url: 'https://cloud.example.org/remote.php/dav/files/anna/', user: 'anna', password: 'geheim', dir: 'daten' };

describe('checkConnectionInput', () => {
  it('GitHub: repo, token, folder – each with its message', () => {
    expect(checkConnectionInput({ provider: 'github', repo: 'anna', dir: 'daten', token: 'x' })).toMatchObject({ ok: false, field: 'repo' });
    expect(checkConnectionInput({ provider: 'github', repo: 'anna/r', dir: 'daten', token: '  ' })).toMatchObject({ ok: false, field: 'token', message: 'Bitte den Zugriffsschlüssel einfügen.' });
    expect(checkConnectionInput({ provider: 'github', repo: 'anna/r', dir: 'daten', token: 'github_pat a' })).toMatchObject({ ok: false, field: 'token', message: expect.stringContaining('Leerzeichen') });
    expect(checkConnectionInput({ provider: 'github', repo: 'anna/r', dir: '../x', token: 't' })).toMatchObject({ ok: false, field: 'dir' });
    expect(checkConnectionInput({ provider: 'github', repo: 'github.com/anna/r', dir: '/sync/daten/', token: ' t ' })).toEqual({
      ok: true,
      spec: { provider: 'github', owner: 'anna', repo: 'r', dir: 'sync/daten', token: 't' },
    });
  });

  it('WebDAV: address, user, app password, folder', () => {
    const base = { provider: 'webdav' as const, url: 'cloud.example.org/dav', user: 'anna', password: 'p', dir: 'daten' };
    expect(checkConnectionInput({ ...base, url: 'ftp://x' })).toMatchObject({ ok: false, field: 'url' });
    expect(checkConnectionInput({ ...base, user: ' ' })).toMatchObject({ ok: false, field: 'user' });
    expect(checkConnectionInput({ ...base, password: '' })).toMatchObject({ ok: false, field: 'password' });
    expect(checkConnectionInput({ ...base, dir: 'a b' })).toMatchObject({ ok: false, field: 'dir' });
    expect(checkConnectionInput(base)).toEqual({ ok: true, spec: { provider: 'webdav', url: 'https://cloud.example.org/dav/', user: 'anna', password: 'p', dir: 'daten' } });
  });

  it('R13-S2-B2: an address with user or password in it is refused with a message for the field', () => {
    const base = { provider: 'webdav' as const, url: '', user: 'anna', password: 'p', dir: 'daten' };
    for (const url of ['https://anna:geheim@cloud.example.org/dav', 'anna@cloud.example.org/dav', 'https://a:b@c@cloud.example.org/']) {
      expect(checkConnectionInput({ ...base, url }), url).toEqual({ ok: false, field: 'url', message: 'Benutzer und App-Passwort bitte in die eigenen Felder, nicht in die Adresse.' });
    }
    // an „@“ in the path is no login
    expect(checkConnectionInput({ ...base, url: 'https://cloud.example.org/dav/files/anna@firma.at/' })).toMatchObject({ ok: true });
    // a stored address from before never shows its login
    expect(describeConnection({ ...DAV, url: 'https://anna:ge@heim@cloud.example.org/dav/' }).account).toBe('anna @ cloud.example.org');
  });
});

describe('describing, comparing, storing', () => {
  it('provider, account, place and the one-line label', () => {
    expect(describeConnection(GH)).toEqual({ provider: 'github', providerLabel: 'GitHub', account: 'anna', location: 'anna/kalender-sync › daten' });
    expect(describeConnection({ ...GH, dir: '' }).location).toBe('anna/kalender-sync');
    expect(describeConnection(DAV)).toEqual({ provider: 'webdav', providerLabel: 'Nextcloud/WebDAV', account: 'anna @ cloud.example.org', location: '/remote.php/dav/files/anna/daten' });
    expect(describeConnection({ ...DAV, url: 'https://dav.example.org', dir: '' }).location).toBe('/');
    expect(describeConnection({ ...DAV, url: 'kaputt' }).account).toBe('anna @ kaputt');
    expect(connectionLabel(describeConnection(GH))).toBe('GitHub · anna/kalender-sync › daten');
    expect(connectionLabel({ provider: 'folder', providerLabel: 'Ordner', account: '', location: 'Dropbox/daten' })).toBe('Dropbox/daten');
  });

  it('same place: a new secret yes; another repo, folder or provider no', () => {
    expect(sameConnectionPlace({ ...GH, token: 'alt' }, GH)).toBe(true);
    expect(sameConnectionPlace(undefined, GH)).toBe(false);
    expect(sameConnectionPlace({ ...GH, repo: 'andere' }, GH)).toBe(false);
    expect(sameConnectionPlace({ ...GH, dir: 'x' }, GH)).toBe(false);
    expect(sameConnectionPlace(DAV, GH)).toBe(false);
    expect(sameConnectionPlace({ ...DAV, password: 'neu' }, DAV)).toBe(true);
  });

  it('form start values and the renewal input carry no secret', () => {
    // r13-sic2 requirement 7 (L-78: was the old name): a new GitHub or WebDAV connection offers the folder „shoji“
    expect(emptyConnectionInput('github')).toEqual({ provider: 'github', repo: '', dir: 'shoji', token: '' });
    expect(emptyConnectionInput('webdav')).toEqual({ provider: 'webdav', url: '', user: '', password: '', dir: 'shoji' });
    expect(inputOf(GH)).toEqual({ provider: 'github', repo: 'anna/kalender-sync', dir: 'daten', token: '' });
    expect(inputOf(DAV)).toEqual({ provider: 'webdav', url: DAV.url, user: 'anna', password: '', dir: 'daten' });
  });

  it('r13-sic2 requirement 7: an existing connection keeps the folder it saved („boardy“), only the form of a new one says „shoji“', () => {
    // counter-check: the saved folder comes back as it was, not as the new default
    for (const dir of ['boardy', 'boardi', 'shoji']) {
      const kept = parseConnection(encodeConnection({ ...GH, dir }));
      expect(kept && kept.provider === 'github' ? kept.dir : undefined).toBe(dir);
      expect(inputOf({ ...DAV, dir })?.dir).toBe(dir);
    }
  });

  it('key-store value: round trip; anything else is no connection', () => {
    expect(parseConnection(encodeConnection(GH))).toEqual(GH);
    expect(parseConnection(encodeConnection(DAV))).toEqual(DAV);
    for (const bad of [undefined, '', 'kein json', '[]', '{"provider":"github","owner":"a"}', '{"provider":"webdav","url":1}', '{"provider":"s3"}']) {
      expect(parseConnection(bad), String(bad)).toBeUndefined();
    }
  });

  it('opens the store of each provider', async () => {
    const gh = new FakeGitHub();
    const port: HttpPort = {
      fetch: async (url, init) => {
        const r = gh.handle({ method: init.method, url, headers: init.headers, body: init.body });
        return { status: r.status, headers: { get: (n: string) => r.headers[n.toLowerCase()] ?? null }, text: async () => r.body };
      },
      now: () => 0,
    };
    const s = openConnection({ ...GH, token: gh.token }, port, 'iPad');
    expect(s.label).toBe('GitHub');
    await expect(s.verify()).resolves.toMatchObject({ fullName: 'anna/kalender-sync' });
    expect(openConnection(DAV, port, 'iPad').label).toBe('Nextcloud/WebDAV');
  });
});

describe('Los 1.1-W W2: „Ordner auf diesem Server“', () => {
  const SERVER = serverFolderConnection();
  /** Records what the store sends; answers as a WebDAV server with an empty folder, or not at all (`down`). */
  function recorder(down = false) {
    const sent: { url: string; method: string; auth?: string }[] = [];
    const port: HttpPort = {
      browser: true,
      now: () => 0,
      fetch: async (url, init) => {
        sent.push({ url, method: init.method, auth: init.headers?.Authorization });
        if (down) throw new TypeError('Failed to fetch');
        const status = init.method === 'PROPFIND' ? 207 : 404;
        const body = status === 207 ? `<d:multistatus xmlns:d="DAV:"><d:response><d:href>${new URL(url, 'http://x').pathname}</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response></d:multistatus>` : '';
        return { status, headers: { get: () => null }, text: async () => body };
      },
    };
    return { sent, port };
  }

  it('relative address, no login; shown, stored and renewed as its own provider', () => {
    expect(SERVER).toEqual({ provider: 'webdav', url: SERVER_FOLDER_PATH, user: '', password: '', dir: 'shoji' });
    expect(isServerFolder(SERVER)).toBe(true);
    expect(isServerFolder(DAV)).toBe(false);
    expect(isServerFolder(GH)).toBe(false);
    expect(isSameOriginPath('/sync/')).toBe(true);
    expect(isSameOriginPath('//fremd.example.org/sync/')).toBe(false);
    expect(isSameOriginPath('https://pi.tailnet.ts.net/sync/')).toBe(false);
    expect(describeConnection(SERVER)).toEqual({ provider: 'webdav', providerLabel: SERVER_FOLDER_LABEL, account: '', location: '/sync/shoji' });
    expect(connectionLabel(describeConnection(SERVER))).toBe('Ordner auf diesem Server · /sync/shoji');
    expect(parseConnection(encodeConnection(SERVER))).toEqual(SERVER);
    expect(inputOf(SERVER)).toBeUndefined();
    expect(sameConnectionPlace(SERVER, SERVER)).toBe(true);
    expect(sameConnectionPlace(SERVER, DAV)).toBe(false);
  });

  it('the store asks the same origin without Authorization; with a login the header is sent as before', async () => {
    const own = recorder();
    const store = openConnection(SERVER, own.port, 'iPad');
    expect(store.label).toBe(SERVER_FOLDER_STORE_LABEL);
    await store.list('');
    expect(own.sent.length).toBeGreaterThan(0);
    for (const s of own.sent) {
      expect(s.url.startsWith('/sync/shoji'), s.url).toBe(true);
      expect(s.auth).toBeUndefined();
    }
    const cloud = recorder();
    await webdavStore({ url: DAV.url, user: 'anna', password: 'geheim', dir: 'daten' }, cloud.port).list('');
    expect(cloud.sent[0]?.auth).toBe(`Basic ${btoa('anna:geheim')}`);
  });

  it('no answer from the own server is „offline“, never „CORS“ (that needs another origin)', async () => {
    const own = recorder(true);
    await expect(openConnection(SERVER, own.port, 'iPad').list('')).rejects.toMatchObject({ kind: 'offline' });
    const cloud = recorder(true);
    await expect(openConnection(DAV, cloud.port, 'iPad').list('')).rejects.toMatchObject({ kind: 'cors' });
  });
});

describe('edges of the HTTP layer', () => {
  it('WebDAV: numeric entities, unknown entities, an undecodable href', () => {
    const xml =
      '<d:multistatus xmlns:d="DAV:"><d:response><d:href>/dav/b%E4d/x&#228;&#xFC;&nbsp;</d:href><d:propstat><d:prop><d:getetag>&#99999999;</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>';
    expect(parseMultistatus(xml)).toEqual([{ href: '/dav/b%E4d/xäü&nbsp;', etag: '&#99999999;', collection: false }]);
  });

  it('WebDAV: a listing entry with an undecodable name is kept as sent', async () => {
    const body =
      '<d:multistatus xmlns:d="DAV:"><d:response><d:href>/dav/daten/</d:href></d:response><d:response><d:href>/dav/daten/%E4.json</d:href><d:propstat><d:prop><d:getetag>"1"</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>';
    const port: HttpPort = { fetch: async () => ({ status: 207, headers: { get: () => null }, text: async () => body }), now: () => 0 };
    // the child's href does not decode: its name stays as sent
    expect(await webdavStore({ url: 'https://h/dav/', user: 'a', password: 'b', dir: 'daten' }, port).list('')).toEqual([{ name: '%E4.json', version: '"1"', size: 0 }]);
  });

  it('GitHub: answers without ETag are not remembered', async () => {
    const gh = new FakeGitHub();
    gh.put('daten/a.json', 'x');
    const port: HttpPort = {
      fetch: async (url, init) => {
        const r = gh.handle({ method: init.method, url, headers: init.headers, body: init.body });
        const { etag: _drop, ...headers } = r.headers;
        return { status: r.status, headers: { get: (n: string) => headers[n.toLowerCase()] ?? null }, text: async () => r.body };
      },
      now: () => 0,
    };
    const s = githubStore({ owner: gh.owner, repo: gh.repo, dir: 'daten', token: gh.token, author: 'x' }, port);
    expect(await s.list('')).toHaveLength(1);
    const r = await s.read('a.json');
    expect(r).toMatchObject({ kind: 'file' });
    // no ETag: the next read with the version downloads again
    expect(await s.read('a.json', (r as { version: string }).version)).toMatchObject({ kind: 'file' });
  });

  it('transport: the own log rewritten (compaction) at its version; „only if new“ failing otherwise is an error', async () => {
    const files = new Map<string, { text: string; version: string }>();
    let n = 0;
    let failNext: Error | undefined;
    const store: FileStore = {
      label: 'x',
      list: async () => [...files].filter(([p]) => p.startsWith('log/')).map(([p, f]) => ({ name: p.slice(4), version: f.version, size: 0 })),
      read: async (p) => {
        const f = files.get(p);
        return f ? { kind: 'file', text: f.text, version: f.version } : { kind: 'missing' };
      },
      write: async (p, text, c) => {
        if (failNext) {
          const e = failNext;
          failNext = undefined;
          throw e;
        }
        if ('ifVersion' in c && files.get(p)?.version !== c.ifVersion) throw storeError('conflict', 'x');
        const version = `v${++n}`;
        files.set(p, { text, version });
        return { version };
      },
      remove: async () => undefined,
    };
    const t = httpTransport(store);
    await t.appendLog('dev-a.jsonl', 'eins\n');
    await t.appendLog('dev-a.jsonl', 'zwei\n');
    await t.writeLog('dev-a.jsonl', 'zwei\n');
    expect(files.get('log/dev-a.jsonl')!.text).toBe('zwei\n');
    expect(await t.readLog('fehlt.jsonl')).toBe('');
    failNext = storeError('offline', 'x');
    await expect(t.createFile('manifest.json', '{}')).rejects.toMatchObject({ kind: 'offline' });
  });

  it('a body that cannot be read counts as empty', async () => {
    const broken = { status: 500, headers: { get: () => null }, text: async () => Promise.reject(new Error('abgerissen')) };
    expect(await textOf(broken)).toBe('');
    await expect(drain(broken)).resolves.toBeUndefined();
  });
});
