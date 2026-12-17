// Service worker of the delivered web version (Los 1.1-W Paket W3, W3-1; N394, N396
//). No library. Scope `/`. Part of every web export (public/); only a delivered page
// registers it (src/platform/delivery.web.ts), and only the build fills BUILD (scripts/auslieferung.mjs: commit, data stage, name
// of the database, every file of the version) – so every version has its own sw.js and the browser installs a new one by itself.
// - Install: every file of the version into a cache of its own (CACHE_PREFIX + commit), fetched past the HTTP cache. Refused when
//   the data on this device belong to a later data stage than this version (the way back on the server): the newer worker stays.
// - No skipWaiting by itself: a new version waits until a page says „uebernehmen“ (the tap „Jetzt laden“, or the next start).
// - Pages of the older version still open then run through the new worker (the browser switches every controlled page). Files
//   without a content hash in their name keep it across versions (the lazy parts md4c-…, hyphen-…, de-1996-… with Metro's number
//   ids), so a file is never chosen by its name alone: the worker keeps each page's version (MAP_CACHE: its client id → commit,
//   from the navigation it answered and from the page's own messages „seite“ and „aufraeumen“, which carry the commit of its
//   index.html) and answers a page's requests from its version's cache only – else the network, never another version's cache.
//   The map lives in Cache Storage, so a later worker (a new version, or this one restarted) reads what an earlier one noted.
// - „aufraeumen“ (a page's start and every check): entries of pages no longer open go, and a version's cache goes once no open
//   page belongs to it – never this version's, never the one a waiting or installing worker brings; without an answer from that
//   worker nothing is deleted.
// - Never touched: /sync/ (the sync folder, W2), /stand.json (always the network), /sw.js, other origins, anything but GET.
// - Without BUILD (dev server, test build: the file comes along unfilled) a worker does nothing and signs itself off (W3-4).
// - r14-wn3 (Paket WN3 requirement 3, RV-W34-1) – the emergency exit per address: a page opened with `?ohne-sw` comes from the
//   network, and the worker deletes the version caches and the map and signs off (the page itself registers none then,
//   src/platform/delivery.web.ts). The data (IndexedDB) stay. The server's way: `--ohne-sw` (scripts/ohne-sw.mjs).
// - r14-wn3 (requirement 4, RV-W34-2) – a foreign server on the address: with every page it opens, the worker asks stand.json of
//   its scope (standUrl; today the scope is `/`) from the network. A server that answers it 404/410, or 2xx without a version (no JSON with a commit; not redirected), is not
//   a Shoji server – another app on 8082, a dev server: the worker deletes its caches, signs off and reloads its pages, which
//   then are the foreign server's. No answer (offline, Pi off) or another status (5xx, 401, 403) keeps everything: only a clear
//   foreign answer retires. Before, the browser kept the worker (its update check of /sw.js got a 404) and it showed the old
//   version from its cache without a word. The data stay here too.
// The pure parts are exported for tests/unit/serviceWorker.test.ts (module.exports exists only there).

'use strict';

/* The build replaces the next line (scripts/auslieferung.mjs BUILD_LINE). */
const BUILD = null;

const CACHE_PREFIX = 'app-version-';
/** The map page → version (one entry per page: MAP_PATH + client id → the commit as text). Not a version cache: never dropped. */
const MAP_CACHE = 'app-zuordnung';
const MAP_PATH = '/__app-zuordnung__/';
/** How long a waiting or installing worker may take to name its version before a clean-up gives up (deletes nothing). */
const ASK_MS = 2000;
/** r14-wn3: how long a retiring worker waits for the page that is still loading before it reloads the windows it has. */
const RETIRE_WAIT_MS = 10_000;

/** True for a path without a file name extension in its last part: the app's own pages (/, /calendar, /item/…). */
function isAppPath(pathname) {
  const last = pathname.slice(pathname.lastIndexOf('/') + 1);
  return !last.includes('.');
}

/** Whether the worker answers this request (see the head comment). */
function answers(method, url, origin) {
  if (method !== 'GET') return false;
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.origin !== origin) return false;
  const path = u.pathname;
  if (path === '/stand.json' || path === '/sw.js') return false;
  return !path.startsWith('/sync/');
}

/** The cache of a version. */
function cacheName(build) {
  return CACHE_PREFIX + build.commit;
}

/** A commit as the pages send it: a short plain string (anything else is ignored). */
function validCommit(commit) {
  return typeof commit === 'string' && /^[\w.-]{1,100}$/.test(commit);
}

/** r14-wn3 (RV-W34-1): the query of the emergency exit per address (`/?ohne-sw`). */
const WITHOUT_WORKER_PARAM = 'ohne-sw';

/** True for an address that asks for the emergency exit (any value, also none). */
function asksWithoutWorker(url) {
  try {
    return new URL(url).searchParams.has(WITHOUT_WORKER_PARAM);
  } catch {
    return false;
  }
}

/**
 * r14-wn3 (RV-W34-2): whether the server's answer to /stand.json says it is not a Shoji server. `status` 0 = no answer (network
 * error); `json` = the parsed body (undefined when it was none). Only a clear answer counts: 404/410, or 2xx without a version
 * and not redirected (a captive portal's redirect is no verdict). Everything else – no answer, 5xx, 401, 403, 3xx – keeps the worker.
 */
function foreignServer(status, redirected, json) {
  if (status === 404 || status === 410) return true;
  if (status < 200 || status > 299 || redirected) return false;
  return !(json && typeof json === 'object' && validCommit(json.commit));
}

/**
 * r14-wn3 Nachbesserung (R14-WN3-B3): the version file next to the pages of the worker's scope, not at the origin's root – served
 * under a path (a public page under /shoji/), /stand.json would be another site's (404), and the worker would retire on every
 * navigation.
 */
function standUrl(scope) {
  return new URL('stand.json', scope).href;
}

/**
 * r14-wn3: this worker goes – the registration, the version caches, the map; never the data (IndexedDB). `ways` are the worker's
 * (cacheNames, deleteCache, unregister, client(id), windows(), now(), sleep(ms)); tests/unit/serviceWorker.test.ts passes its own,
 * with a clock of its own. `reload`: the open windows load their address again, past this worker (from the server) – also the page
 * whose navigation asked (`waitFor`, its resulting client id): it may not be a client yet, so the worker waits for it, at most
 * `waitMs` (R14-WN3-B4: then it goes on without it). Only when a version cache was there (R14-WN3-B3, as RETIRE_WORKER in
 * scripts/serve-static.mjs): a page that did not come from one is the server's already – no reload, no loop. The caches go last: a
 * page still loading from them would otherwise get the server's answers for its files (another app's HTML for its scripts).
 * Returns whether it reloaded.
 */
async function retireWorker(ways, reload, waitFor, waitMs = RETIRE_WAIT_MS) {
  const hadVersion = (await ways.cacheNames()).some((n) => n.startsWith(CACHE_PREFIX));
  await ways.unregister();
  const reloads = reload && hadVersion;
  if (reloads) {
    if (waitFor) {
      for (const end = ways.now() + waitMs; ways.now() < end; ) {
        if (await ways.client(waitFor)) break;
        await ways.sleep(100);
      }
    }
    const pages = await ways.windows();
    await Promise.all(pages.map((page) => page.navigate(page.url).catch(() => undefined)));
  }
  const names = await ways.cacheNames();
  await Promise.all(names.filter((n) => n.startsWith(CACHE_PREFIX) || n === MAP_CACHE).map((n) => ways.deleteCache(n)));
  return reloads;
}

/**
 * The clean-up as a plan: `entries` = [client id, commit] of the map, `live` = ids of the open pages, `keepCommits` = versions that
 * stay anyway (this worker's, a waiting or installing one's), `names` = every cache. Returns the caches to delete (version caches
 * no open page belongs to) and the map entries of pages no longer open.
 */
function cleanUpPlan(entries, live, keepCommits, names) {
  const open = new Set(live);
  const keep = new Set(keepCommits.map((c) => CACHE_PREFIX + c));
  const stale = [];
  for (const [id, commit] of entries) {
    if (open.has(id)) keep.add(CACHE_PREFIX + commit);
    else stale.push(id);
  }
  return { drop: names.filter((n) => n.startsWith(CACHE_PREFIX) && !keep.has(n)), stale };
}

/** The data stage of the database on this device (tens of its native version), read without changing it; undefined without one. */
function installedStage(name) {
  return new Promise((resolve) => {
    if (!name || typeof indexedDB === 'undefined') return resolve(undefined);
    let req;
    try {
      req = indexedDB.open(name);
    } catch {
      return resolve(undefined);
    }
    req.onupgradeneeded = () => req.transaction && req.transaction.abort();
    req.onsuccess = () => {
      const version = req.result.version;
      req.result.close();
      resolve(Math.floor(version / 10));
    };
    req.onerror = (e) => {
      e.preventDefault();
      resolve(undefined);
    };
  });
}

if (typeof self !== 'undefined' && typeof self.skipWaiting === 'function') {
  if (!BUILD) {
    self.addEventListener('install', () => self.skipWaiting());
    self.addEventListener('activate', (event) => event.waitUntil(self.registration.unregister()));
  } else {
    const CACHE = cacheName(BUILD);
    /** The map as far as this worker saw or read it (a restarted worker starts empty and reads MAP_CACHE). */
    const known = new Map();

    const mapRequest = (clientId) => new Request(MAP_PATH + encodeURIComponent(clientId));

    /** Notes the page's version: at once in memory (the page's next request may come right away), then in MAP_CACHE. */
    const remember = async (clientId, commit) => {
      if (!clientId || !validCommit(commit) || known.get(clientId) === commit) return;
      known.set(clientId, commit);
      const map = await caches.open(MAP_CACHE);
      await map.put(mapRequest(clientId), new Response(commit));
    };

    /** The version of the page `clientId`; undefined when no worker noted it. */
    const versionOf = async (clientId) => {
      if (!clientId) return undefined;
      if (known.has(clientId)) return known.get(clientId);
      const hit = await caches.match(mapRequest(clientId), { cacheName: MAP_CACHE });
      if (!hit) return undefined;
      const commit = await hit.text();
      if (validCommit(commit)) known.set(clientId, commit);
      return validCommit(commit) ? commit : undefined;
    };

    /** The version a waiting or installing worker brings (sw.js „stand“); undefined without an answer. */
    const commitOf = (worker) =>
      new Promise((resolve) => {
        const channel = new MessageChannel();
        const timer = setTimeout(() => resolve(undefined), ASK_MS);
        channel.port1.onmessage = (e) => {
          clearTimeout(timer);
          resolve(e.data && validCommit(e.data.commit) ? e.data.commit : undefined);
        };
        worker.postMessage({ type: 'stand' }, [channel.port2]);
      });

    /** r14-wn3: this worker goes (retireWorker over the worker's own ways). */
    const retireWays = {
      cacheNames: () => caches.keys(),
      deleteCache: (name) => caches.delete(name),
      unregister: () => self.registration.unregister(),
      client: (id) => self.clients.get(id).catch(() => undefined),
      windows: () => self.clients.matchAll({ type: 'window' }),
      now: () => Date.now(),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    };
    const retire = async (reload, waitFor) => {
      await retireWorker(retireWays, reload, waitFor);
      known.clear();
    };

    /** RV-W34-2: is the server still a Shoji server (foreignServer)? One question at a time; retires only on a clear „no“. */
    let probing = null;
    const probeServer = (clientId) => {
      if (probing) return probing;
      probing = (async () => {
        let answer;
        try {
          const r = await fetch(standUrl(self.registration.scope), { cache: 'no-store' });
          answer = { status: r.status, redirected: r.redirected, json: await r.json().catch(() => undefined) };
        } catch {
          return; // no answer: offline, the Pi off – keep everything
        }
        if (foreignServer(answer.status, answer.redirected, answer.json)) await retire(true, clientId);
      })().finally(() => {
        probing = null;
      });
      return probing;
    };

    const cleanUp = async () => {
      const keepCommits = [BUILD.commit];
      for (const worker of [self.registration.installing, self.registration.waiting]) {
        if (!worker || worker === self.serviceWorker) continue;
        const commit = await commitOf(worker);
        if (!commit) return; // a new version is on its way and does not say which: delete nothing
        keepCommits.push(commit);
      }
      const live = (await self.clients.matchAll({ includeUncontrolled: true, type: 'all' })).map((c) => c.id);
      const map = await caches.open(MAP_CACHE);
      const entries = new Map(known);
      for (const req of await map.keys()) {
        const id = decodeURIComponent(new URL(req.url).pathname.slice(MAP_PATH.length));
        if (entries.has(id)) continue;
        const hit = await map.match(req);
        const commit = hit ? await hit.text() : '';
        if (validCommit(commit)) entries.set(id, commit);
        else await map.delete(req);
      }
      const plan = cleanUpPlan([...entries], live, keepCommits, await caches.keys());
      for (const id of plan.stale) {
        known.delete(id);
        await map.delete(mapRequest(id));
      }
      await Promise.all(plan.drop.map((name) => caches.delete(name)));
    };

    self.addEventListener('install', (event) => {
      event.waitUntil(
        (async () => {
          const stage = await installedStage(BUILD.datenbank);
          if (stage !== undefined && stage > BUILD.datenstufe) throw new Error(`Daten auf Stufe ${stage}, diese Version kennt ${BUILD.datenstufe}: nicht installiert`);
          const cache = await caches.open(CACHE);
          await cache.addAll(BUILD.dateien.map((path) => new Request(path, { cache: 'reload' })));
        })(),
      );
    });

    // Active means: the first install on this device, the tap „Jetzt laden“ or a start without an open page of the older version.
    // Pages not yet controlled (the first visit) come under this version's worker at once, so a lost connection in the first
    // session finds the files already; pages of an older version keep their files through the map.
    self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

    self.addEventListener('fetch', (event) => {
      const request = event.request;
      if (!answers(request.method, request.url, self.location.origin)) return;
      const url = new URL(request.url);
      if (request.mode === 'navigate' && isAppPath(url.pathname)) {
        if (asksWithoutWorker(request.url)) {
          // RV-W34-1: the emergency exit – the page from the server, and this worker goes (no reload: the page loads already)
          event.respondWith(fetch(request));
          event.waitUntil(retire(false));
          return;
        }
        // RV-W34-2: still a Shoji server on this address? (in the background, the page comes from the cache meanwhile)
        event.waitUntil(probeServer(event.resultingClientId));
        // the new page is this version's (its index.html); the page confirms or corrects it with its first message
        if (event.resultingClientId) event.waitUntil(remember(event.resultingClientId, BUILD.commit));
        event.respondWith(caches.match('/index.html', { cacheName: CACHE }).then((page) => page || fetch(request)));
        return;
      }
      event.respondWith(
        (async () => {
          const version = (await versionOf(event.clientId)) || BUILD.commit;
          return (await caches.match(request, { cacheName: CACHE_PREFIX + version })) || fetch(request);
        })(),
      );
    });

    self.addEventListener('message', (event) => {
      const data = event.data || {};
      const source = event.source && event.source.id;
      if (data.type === 'uebernehmen') self.skipWaiting();
      else if (data.type === 'stand' && event.ports[0]) event.ports[0].postMessage({ commit: BUILD.commit, datenstufe: BUILD.datenstufe });
      else if (data.type === 'seite') event.waitUntil(remember(source, data.commit));
      else if (data.type === 'aufraeumen') event.waitUntil(remember(source, data.commit).then(cleanUp));
    });
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { answers, isAppPath, cacheName, cleanUpPlan, validCommit, asksWithoutWorker, foreignServer, standUrl, retireWorker, CACHE_PREFIX, MAP_CACHE, WITHOUT_WORKER_PARAM, RETIRE_WAIT_MS };
}
