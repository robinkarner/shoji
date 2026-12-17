// The service worker's pure rules (Los 1.1-W Paket W3, W3-1; public/sw.js, its module.exports exists only under Node): which
// requests it answers – never the sync folder /sync/ (W2), never /stand.json (always the network) and /sw.js, never another origin,
// only GET – which paths are the app's own pages (index.html of the version for a navigation), the cache name per version, and the
// clean-up (Prüfung 1, R14-W3-B1): a version's cache goes only when no open page belongs to it.

/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

import { describe, expect, it } from 'vitest';

import { BUILD_LINE } from '../../scripts/auslieferung.mjs';

/** The worker's ways retireWorker uses (public/sw.js; the worker passes caches, registration, clients, Date.now and setTimeout). */
interface RetireWays {
  cacheNames(): Promise<string[]>;
  deleteCache(name: string): Promise<boolean>;
  unregister(): Promise<boolean>;
  client(id: string): Promise<unknown>;
  windows(): Promise<{ url: string; navigate(url: string): Promise<unknown> }[]>;
  now(): number;
  sleep(ms: number): Promise<void>;
}

interface SwRules {
  answers(method: string, url: string, origin: string): boolean;
  isAppPath(pathname: string): boolean;
  cacheName(build: { commit: string }): string;
  validCommit(commit: unknown): boolean;
  cleanUpPlan(entries: [string, string][], live: string[], keepCommits: string[], names: string[]): { drop: string[]; stale: string[] };
  asksWithoutWorker(url: string): boolean;
  foreignServer(status: number, redirected: boolean, json: unknown): boolean;
  standUrl(scope: string): string;
  retireWorker(ways: RetireWays, reload: boolean, waitFor?: string, waitMs?: number): Promise<boolean>;
  CACHE_PREFIX: string;
  MAP_CACHE: string;
  WITHOUT_WORKER_PARAM: string;
  RETIRE_WAIT_MS: number;
}

const sw = createRequire(import.meta.url)(join(process.cwd(), 'public', 'sw.js')) as SwRules;
const O = 'https://pi.tail.ts.net:8443';

describe('sw.js: was der Worker beantwortet', () => {
  it('App, Bündel, Schriften, Bilder und Seiten derselben Herkunft (GET)', () => {
    for (const p of ['/', '/calendar', '/item/abc', '/sync', '/index.html', '/_expo/static/js/web/entry-1.js', '/assets/a.ttf', '/icons/i.png', '/manifest.json']) expect(sw.answers('GET', O + p, O), p).toBe(true);
  });

  it('nie /sync/ und darunter, nie /stand.json und /sw.js', () => {
    for (const p of ['/sync/', '/sync/shoji/a.json', '/stand.json', '/stand.json?x=1', '/sw.js']) expect(sw.answers('GET', O + p, O), p).toBe(false);
  });

  it('nie eine andere Herkunft, nie etwas außer GET, nie eine kaputte Adresse', () => {
    expect(sw.answers('GET', 'https://api.github.com/x', O)).toBe(false);
    expect(sw.answers('PUT', `${O}/x.js`, O)).toBe(false);
    expect(sw.answers('PROPFIND', `${O}/sync/`, O)).toBe(false);
    expect(sw.answers('GET', 'nicht eine adresse', O)).toBe(false);
  });

  it('Seiten der App sind Pfade ohne Dateiendung im letzten Teil', () => {
    expect(sw.isAppPath('/')).toBe(true);
    expect(sw.isAppPath('/calendar')).toBe(true);
    expect(sw.isAppPath('/doc/abc-1')).toBe(true);
    expect(sw.isAppPath('/index.html')).toBe(false);
    expect(sw.isAppPath('/icons/a.png')).toBe(false);
  });

  it('ein Speicher je Version, markenneutral benannt', () => {
    expect(sw.cacheName({ commit: 'abc' })).toBe('app-version-abc');
    expect(sw.CACHE_PREFIX).toBe('app-version-');
    expect(sw.MAP_CACHE.startsWith(sw.CACHE_PREFIX)).toBe(false); // the map is never taken for a version cache
  });

  it('nur kurze, schlichte Versionsangaben der Seiten zählen', () => {
    for (const c of ['abc1234', 'w3probe-a', 'v1.2_3']) expect(sw.validCommit(c), c).toBe(true);
    for (const c of ['', 'a/b', 'a b', '../x', 'x'.repeat(101), 7, null, undefined]) expect(sw.validCommit(c), String(c)).toBe(false);
  });
});

describe('sw.js: Aufräumen alter Versionen (Prüfung 1, R14-W3-B1)', () => {
  const names = ['app-version-alt', 'app-version-neu', 'app-zuordnung', 'fremd'];

  it('der alte Tab ist offen: seine Version bleibt, nur Einträge geschlossener Seiten gehen', () => {
    const plan = sw.cleanUpPlan(
      [
        ['tab-alt', 'alt'],
        ['tab-neu', 'neu'],
        ['tab-vor-dem-neuladen', 'alt'],
      ],
      ['tab-alt', 'tab-neu'],
      ['neu'],
      names,
    );
    expect(plan).toEqual({ drop: [], stale: ['tab-vor-dem-neuladen'] });
  });

  it('der alte Tab ist zu: der Speicher seiner Version geht, nie die Zuordnung, nie ein fremder Speicher', () => {
    const plan = sw.cleanUpPlan(
      [
        ['tab-alt', 'alt'],
        ['tab-neu', 'neu'],
      ],
      ['tab-neu'],
      ['neu'],
      names,
    );
    expect(plan).toEqual({ drop: ['app-version-alt'], stale: ['tab-alt'] });
  });

  it('nie die eigene Version und nie die eines wartenden Workers, auch ohne offene Seite', () => {
    const plan = sw.cleanUpPlan([], [], ['neu', 'kommend'], [...names, 'app-version-kommend']);
    expect(plan).toEqual({ drop: ['app-version-alt'], stale: [] });
  });

  it('eine offene Seite ohne Eintrag hält nichts (sie meldet ihre Version mit „aufraeumen“ selbst)', () => {
    expect(sw.cleanUpPlan([], ['tab-ohne'], ['neu'], names).drop).toEqual(['app-version-alt']);
  });
});

// r14-wn3 (Paket WN3 requirement 3, RV-W34-1): the emergency exit per address – the same name on both sides (delivery.web.ts)
describe('sw.js: Notausgang per Adresse (?ohne-sw)', () => {
  it('jede Adresse mit ?ohne-sw, mit oder ohne Wert, auch neben anderen Angaben; sonst nie', () => {
    expect(sw.WITHOUT_WORKER_PARAM).toBe('ohne-sw');
    for (const p of ['/?ohne-sw', '/?ohne-sw=1', '/calendar?x=1&ohne-sw', '/item/abc?ohne-sw#k']) expect(sw.asksWithoutWorker(O + p), p).toBe(true);
    for (const p of ['/', '/?ohne', '/?sw=ohne', '/ohne-sw', '/#ohne-sw']) expect(sw.asksWithoutWorker(O + p), p).toBe(false);
    expect(sw.asksWithoutWorker('kein url')).toBe(false);
  });
});

// r14-wn3 (requirement 4, RV-W34-2): only a clear „not Shoji“ retires the worker – never no answer, a server error or a redirect
describe('sw.js: fremder Server auf der Adresse', () => {
  const ours = { commit: 'b2b2b2b', titel: 'x', datenstufe: 6 };
  it('404 und 410 (kein stand.json) sind fremd', () => {
    expect(sw.foreignServer(404, false, undefined)).toBe(true);
    expect(sw.foreignServer(410, false, undefined)).toBe(true);
  });

  it('2xx ohne Version (HTML einer anderen App, JSON ohne commit, ungültiger commit) ist fremd', () => {
    for (const json of [undefined, null, {}, { version: '1' }, { commit: '' }, { commit: 'a b' }, { commit: 42 }, 'b2b2b2b']) expect(sw.foreignServer(200, false, json), JSON.stringify(json)).toBe(true);
  });

  it('der eigene Server: 200 mit commit (auch ein Bau vor W3 ohne Datenstufe) bleibt', () => {
    expect(sw.foreignServer(200, false, ours)).toBe(false);
    expect(sw.foreignServer(200, false, { commit: 'w4probe-vor-w3', titel: 'Bau vor W3' })).toBe(false);
  });

  it('keine Antwort, Serverfehler, Anmeldung, Umleitung (Captive Portal) halten alles', () => {
    for (const status of [0, 301, 302, 304, 401, 403, 500, 502, 503, 504]) expect(sw.foreignServer(status, false, undefined), String(status)).toBe(false);
    expect(sw.foreignServer(200, true, undefined)).toBe(false);
  });

  // R14-WN3-B3: the version file of the worker's scope, not the origin's root (a public page under /shoji/)
  it('stand.json liegt neben den Seiten des Scopes, nicht fest an der Wurzel', () => {
    expect(sw.standUrl('https://pi.tail.ts.net:8443/')).toBe('https://pi.tail.ts.net:8443/stand.json');
    expect(sw.standUrl('https://robin.github.io/shoji/')).toBe('https://robin.github.io/shoji/stand.json');
  });
});

/**
 * A worker going (retireWorker) over ways of the test: the caches `stored`, a clock that only `sleep` moves, the loading page
 * `waitFor` a client from `readyAt` ms on (never with Infinity). Returns what it did, in order, and the clock at its end.
 */
async function retireWith(opts: { stored: string[]; reload: boolean; waitFor?: string; readyAt?: number; waitMs?: number }) {
  const calls: string[] = [];
  let t = 0;
  let polls = 0;
  let names = [...opts.stored];
  const ways: RetireWays = {
    cacheNames: async () => [...names],
    deleteCache: async (name) => {
      calls.push(`delete ${name}`);
      names = names.filter((n) => n !== name);
      return true;
    },
    unregister: async () => (calls.push('unregister'), true),
    client: async (id) => {
      polls += 1;
      return t >= (opts.readyAt ?? 0) ? { id } : undefined;
    },
    windows: async () => [{ url: 'https://pi.tail.ts.net/calendar', navigate: async (to: string) => calls.push(`navigate ${to}`) }],
    now: () => t,
    sleep: async (ms) => {
      t += ms;
    },
  };
  const reloaded = await sw.retireWorker(ways, opts.reload, opts.waitFor, opts.waitMs);
  return { calls, t, polls, reloaded };
}

// r14-wn3 Nachbesserung: the worker going (a foreign server, ?ohne-sw) – the bound of the wait for the loading page (R14-WN3-B4) and
// the reload only after a version cache (R14-WN3-B3, as RETIRE_WORKER)
describe('sw.js: der Worker geht (retireWorker)', () => {
  const stored = ['app-version-abc', 'app-zuordnung', 'fremd'];

  it('kommt die ladende Seite nie, geht es nach RETIRE_WAIT_MS ohne sie weiter: neu laden, dann Caches löschen', async () => {
    expect(sw.RETIRE_WAIT_MS).toBe(10_000);
    const r = await retireWith({ stored, reload: true, waitFor: 'seite-1', readyAt: Infinity });
    expect(r.t, 'the wait ends at its bound').toBe(sw.RETIRE_WAIT_MS);
    expect(r.polls).toBe(sw.RETIRE_WAIT_MS / 100);
    expect(r.reloaded).toBe(true);
    expect(r.calls).toEqual(['unregister', 'navigate https://pi.tail.ts.net/calendar', 'delete app-version-abc', 'delete app-zuordnung']);
  });

  it('eine kürzere Frist greift genauso; ist die Seite früher da, geht es sofort weiter', async () => {
    expect((await retireWith({ stored, reload: true, waitFor: 'seite-1', readyAt: Infinity, waitMs: 500 })).t).toBe(500);
    const early = await retireWith({ stored, reload: true, waitFor: 'seite-1', readyAt: 300 });
    expect(early.t).toBe(300);
    expect(early.calls).toContain('navigate https://pi.tail.ts.net/calendar');
  });

  it('ohne Versions-Cache kommt keine Seite aus ihm: abmelden und aufräumen, nicht neu laden (keine Schleife)', async () => {
    const r = await retireWith({ stored: ['app-zuordnung', 'fremd'], reload: true, waitFor: 'seite-1', readyAt: Infinity });
    expect(r.reloaded).toBe(false);
    expect(r.t, 'no wait either').toBe(0);
    expect(r.calls).toEqual(['unregister', 'delete app-zuordnung']);
  });

  it('?ohne-sw (ohne Neuladen): abmelden und Caches löschen, nie ein fremder Speicher', async () => {
    const r = await retireWith({ stored, reload: false });
    expect(r.calls).toEqual(['unregister', 'delete app-version-abc', 'delete app-zuordnung']);
  });
});

/**
 * The delivered worker (BUILD filled as scripts/auslieferung.mjs does) in a context of its own under `scope`; one navigation to
 * `page`. The server answers stand.json only at `standAt` (200 with a commit), everything else 404. Returns what the worker did.
 */
async function navigateDelivered(scope: string, page: string, standAt: string): Promise<string[]> {
  const calls: string[] = [];
  const listeners: Record<string, (e: unknown) => void> = {};
  const origin = new URL(scope).origin;
  const build = { commit: 'b2b2b2b', datenstufe: 6, datenbank: 'probe-db', dateien: ['/index.html'] };
  const source = readFileSync(join(process.cwd(), 'public', 'sw.js'), 'utf8').replace(BUILD_LINE, () => `const BUILD = ${JSON.stringify(build)};`);
  const store = { put: async () => undefined, keys: async () => [], match: async () => undefined, delete: async () => true };
  const self = {
    addEventListener: (type: string, fn: (e: unknown) => void) => (listeners[type] = fn),
    skipWaiting: () => undefined,
    location: { origin },
    serviceWorker: {},
    registration: { scope, installing: null, waiting: null, unregister: async () => (calls.push('unregister'), true) },
    clients: { get: async (id: string) => ({ id }), claim: async () => undefined, matchAll: async () => [{ url: page, navigate: async (to: string) => calls.push(`navigate ${to}`) }] },
  };
  const caches = { keys: async () => ['app-version-b2b2b2b', 'app-zuordnung'], delete: async (n: string) => (calls.push(`delete ${n}`), true), open: async () => store, match: async () => undefined };
  const fetch = async (input: string | Request) => {
    const url = typeof input === 'string' ? input : input.url;
    if (!url.endsWith('stand.json')) return new Response('<!doctype html>');
    calls.push(`stand ${url}`);
    return url === standAt ? Response.json({ commit: 'b2b2b2b', datenstufe: 6 }) : new Response('nicht da', { status: 404 });
  };
  // in a worker a relative address means its origin (the map's MAP_PATH entries); Node's Request needs it whole
  const WorkerRequest = class extends Request {
    constructor(input: string | Request, init?: RequestInit) {
      super(typeof input === 'string' ? new URL(input, origin).href : input, init);
    }
  };
  runInNewContext(source, { self, caches, fetch, URL, Request: WorkerRequest, Response, setTimeout, clearTimeout, console, MessageChannel });
  const work: Promise<unknown>[] = [];
  listeners.fetch({
    request: { method: 'GET', url: page, mode: 'navigate' },
    clientId: '',
    resultingClientId: 'seite-1',
    waitUntil: (p: Promise<unknown>) => work.push(p),
    respondWith: (p: unknown) => work.push(Promise.resolve(p)),
  });
  await Promise.all(work);
  return calls;
}

// R14-WN3-B3: the delivered worker asks stand.json of its scope – under a path it stays; at the root a server without one retires it
describe('sw.js: Probe des Servers im ausgelieferten Worker', () => {
  it('Scope /shoji/: fragt /shoji/stand.json und bleibt (kein Abmelden, kein Neuladen)', async () => {
    const calls = await navigateDelivered('https://robin.github.io/shoji/', 'https://robin.github.io/shoji/', 'https://robin.github.io/shoji/stand.json');
    expect(calls).toEqual(['stand https://robin.github.io/shoji/stand.json']);
  });

  it('Scope /: ein Server ohne stand.json (404) lässt ihn gehen – abmelden, Seite neu laden, dann Caches löschen', async () => {
    const calls = await navigateDelivered('http://localhost:8082/', 'http://localhost:8082/calendar', 'http://localhost:8082/nie.json');
    expect(calls).toEqual(['stand http://localhost:8082/stand.json', 'unregister', 'navigate http://localhost:8082/calendar', 'delete app-version-b2b2b2b', 'delete app-zuordnung']);
  });
});
