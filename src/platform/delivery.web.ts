// Delivery of the web version in the browser (Los 1.1-W Paket W3; W3-1, W3-2, W3-4): the service worker public/sw.js and the check
// for a new version. Same base name and exports as delivery.ts (natively nothing).
// - Only a delivered page registers the worker: its index.html carries the stand (DELIVERY_MARKER, scripts/auslieferung.mjs – the
//   checked version of start-web.bat, port 8082 since N368, and the Pi). It hangs on the marker, not on a port: the dev server
//   (8088), the test build (8087), the measuring builds and the Werbe-Version (8086: its server changes index.html per run) carry
//   none – there an old worker of the origin signs off (W3-4, safety net).
// - A new version is installed by the browser in the background into a cache of its own (sw.js); it takes over only on the tap
//   „Jetzt laden“ (switchVersion) or at the next start (activateWaitingAtStart) – never by itself in the middle of a session.
//   Pages of the older version still open then run through the new worker; it answers them from their own version's cache,
//   because every page tells the worker its commit (cleanUpOldVersions at the start and on every check, „seite“ when the worker
//   changes).
// - /stand.json is always asked from the network (no-store; the worker never answers it).
// - r14-wn3 (RV-W34-1): `?ohne-sw` starts the tab without a worker and signs a present one off (withoutWorkerAsked); the data stay.

import { DEMO_MARKER } from '@/core/exchange/demoData';
import { DELIVERY_MARKER, type DeliveryStand, deliveryStandOf, updateVerdict } from '@/core/domain/delivery';
import { DB_VERSION } from '@/core/store/db';

const SW_URL = '/sw.js';
const STAND_URL = '/stand.json';
/** After „übernehmen“ the page waits this long for the new worker before it reloads anyway (the reload then gets whatever is active). */
const TAKEOVER_MS = 5000;
/** How long the background install of a new version may take before the hint waits for the next check. */
const INSTALL_MS = 120_000;
/** How long the worker may take to name its version. */
const ASK_MS = 2000;
/**
 * A start asks the server this long for a new version before the app opens anyway: on the same machine or in the home network
 * the answer takes milliseconds; an unreachable Pi (Tailnet on, Pi off) must not hold every start for long.
 */
const START_ASK_MS = 1500;
/** A start waits this long for a new version to install (the files of one version, from start-web.bat or the Pi); past it the app opens. */
const START_INSTALL_MS = 20_000;
/** A switch at the start happens at most once in this time per tab (sessionStorage): no reload loop if the worker does not take over. */
const SWITCH_GUARD_MS = 30_000;
const SWITCH_KEY = 'app-sw-wechsel';

export type UpdateReady = 'aktivieren' | 'neu-laden' | 'nichts';

function container(): ServiceWorkerContainer | undefined {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : undefined;
}

function reload(): void {
  globalThis.location?.reload();
}

/** This page's stand when it is a delivered page (not the Werbe-Version); the data stage is the code's. */
export function ownDelivery(): DeliveryStand | null {
  const g = globalThis as unknown as Record<string, unknown>;
  if (g[DEMO_MARKER]) return null;
  const own = deliveryStandOf(g[DELIVERY_MARKER]);
  return own ? { commit: own.commit, datenstufe: DB_VERSION } : null;
}

/**
 * r14-wn3 (Paket WN3 requirement 3, RV-W34-1): the emergency exit per address – a page opened with `?ohne-sw` (public/sw.js
 * WITHOUT_WORKER_PARAM; the worker answers that navigation from the server and goes) registers no worker, and this tab keeps it
 * so until it closes (sessionStorage: a reload, „Jetzt laden“ or „Neu laden“ stays without). The next start without the address
 * (a new tab, the symbol on the home screen) registers the server's version again.
 */
const WITHOUT_WORKER_PARAM = 'ohne-sw';
const WITHOUT_WORKER_KEY = 'app-ohne-sw';
/** The caches of public/sw.js (CACHE_PREFIX, MAP_CACHE). */
const WORKER_CACHE = /^(app-version-|app-zuordnung$)/;

function withoutWorkerAsked(): boolean {
  let asked = false;
  try {
    asked = new URLSearchParams(globalThis.location?.search ?? '').has(WITHOUT_WORKER_PARAM);
  } catch {
    // no address (tests): not asked
  }
  try {
    if (asked) globalThis.sessionStorage?.setItem(WITHOUT_WORKER_KEY, '1');
    else asked = globalThis.sessionStorage?.getItem(WITHOUT_WORKER_KEY) === '1';
  } catch {
    // private mode: only the address counts
  }
  return asked;
}

/** Every worker of this origin signs off; with `caches`, the worker's caches go too (never the data: IndexedDB stays). */
function signOffWorkers(dropCaches: boolean): void {
  container()
    ?.getRegistrations()
    .then((regs) => Promise.all(regs.map((r) => r.unregister())))
    .catch(() => undefined);
  if (!dropCaches || typeof caches === 'undefined') return;
  caches
    .keys()
    .then((names) => Promise.all(names.filter((n) => WORKER_CACHE.test(n)).map((n) => caches.delete(n))))
    .catch(() => undefined);
}

/** Registers the worker on a delivered page; anywhere else an existing worker of this origin signs off (W3-4). */
export function startServiceWorker(): void {
  const c = container();
  if (!c) return;
  const own = ownDelivery();
  if (own && withoutWorkerAsked()) {
    signOffWorkers(true); // also when the worker did not see the address (Strg+Umschalt+R loads past it)
    return;
  }
  if (own) {
    c.register(SW_URL, { scope: '/', updateViaCache: 'none' }).catch((e: unknown) => console.warn('Service Worker nicht registriert', e));
    // another tab let a new version take over (or the first worker claimed this page): this page stays its version and says so
    c.addEventListener('controllerchange', () => c.controller?.postMessage({ type: 'seite', commit: own.commit }));
    return;
  }
  signOffWorkers(false);
}

/** Lets `worker` take over (sw.js „uebernehmen“), waits for it (bounded) and reloads; the page goes, nothing after this runs. */
async function takeOver(worker: ServiceWorker): Promise<void> {
  const c = container();
  const changed = new Promise<void>((resolve) => c?.addEventListener('controllerchange', () => resolve(), { once: true }));
  worker.postMessage({ type: 'uebernehmen' });
  await Promise.race([changed, new Promise<void>((resolve) => setTimeout(resolve, TAKEOVER_MS))]);
  reload();
}

function recentlySwitched(): boolean {
  try {
    const at = Number(globalThis.sessionStorage?.getItem(SWITCH_KEY));
    return Number.isFinite(at) && Date.now() - at < SWITCH_GUARD_MS;
  } catch {
    return false;
  }
}

function noteSwitch(): void {
  try {
    globalThis.sessionStorage?.setItem(SWITCH_KEY, String(Date.now()));
  } catch {
    // private mode: the guard just does not hold
  }
}

/** `promise`, or `fallback` once `ms` are over. */
function within<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([promise, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);
}

/**
 * The next start („beim nächsten Start“): before the database opens, a version installed while the last session ran (waiting
 * worker) takes over – or, when the server has a new version by now (F5 on the checked version after `npm run stable`, the app opened again
 * after a delivery on the Pi), it is installed now and taken; the page reloads, true then (the caller stops). Nothing typed
 * exists yet at this point. Bounded: an unanswered question or a slow install lets the app open as it is (the hint comes later).
 * `onWait` (R14-W3-B6): called once the start knows it waits for a new version (the start screen shows its line).
 */
export async function activateWaitingAtStart(onWait?: () => void): Promise<boolean> {
  const c = container();
  const own = ownDelivery();
  if (!c?.controller || !own || recentlySwitched() || withoutWorkerAsked()) return false;
  const reg = await c.getRegistration().catch(() => undefined);
  if (!reg) return false;
  if (!reg.waiting) {
    if (globalThis.navigator?.onLine === false) return false;
    const verdict = updateVerdict(own, await within(fetchServerStand(), START_ASK_MS, null));
    if (verdict.kind !== 'neu') return false;
    // R14-W3-B6: from here the start waits for the new version – the start screen says so (START_UPDATE_TEXT)
    onWait?.();
    if ((await within(prepareUpdate(verdict.commit), START_INSTALL_MS, 'nichts' as UpdateReady)) !== 'aktivieren') return false;
  }
  if (!reg.waiting) return false;
  onWait?.();
  noteSwitch();
  await takeOver(reg.waiting);
  return true;
}

/** The server's /stand.json as parsed JSON, always from the network; null without an answer. */
export async function fetchServerStand(): Promise<unknown> {
  try {
    const r = await fetch(STAND_URL, { cache: 'no-store' });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

/** Waits until `worker` is installed (or further): its state then, 'redundant' when the install failed or took too long. */
function settled(worker: ServiceWorker): Promise<ServiceWorkerState> {
  if (worker.state !== 'installing' && worker.state !== 'parsed') return Promise.resolve(worker.state);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve('redundant'), INSTALL_MS);
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installing' || worker.state === 'parsed') return;
      clearTimeout(timer);
      resolve(worker.state);
    });
  });
}

/** The commit the worker serves (sw.js „stand“); undefined when it does not answer. */
function workerCommit(worker: ServiceWorker): Promise<string | undefined> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(undefined), ASK_MS);
    channel.port1.onmessage = (e: MessageEvent) => {
      clearTimeout(timer);
      const commit = (e.data as { commit?: unknown } | null)?.commit;
      resolve(typeof commit === 'string' ? commit : undefined);
    };
    worker.postMessage({ type: 'stand' }, [channel.port2]);
  });
}

/**
 * Gets the server's new version ready before the hint shows: with a worker the browser installs it completely (update());
 * 'aktivieren' = it waits for the tap, 'neu-laden' = no worker, or the active one serves it already (another tab switched),
 * 'nichts' = not ready (offline, the install failed) – the next check tries again.
 */
export async function prepareUpdate(serverCommit: string): Promise<UpdateReady> {
  const reg = await container()
    ?.getRegistration()
    .catch(() => undefined);
  if (!reg?.active) return 'neu-laden';
  try {
    await reg.update();
  } catch {
    // offline or no sw.js: decide with what is there
  }
  const pending = reg.installing ?? reg.waiting;
  if (pending) {
    const state = await settled(pending);
    if (state === 'installed') return 'aktivieren';
    return state === 'redundant' ? 'nichts' : 'neu-laden';
  }
  return (await workerCommit(reg.active)) === serverCommit ? 'neu-laden' : 'nichts';
}

/** „Jetzt laden“ (after the drafts were saved): a waiting version takes over and the page reloads; without one a plain reload. */
export async function switchVersion(): Promise<void> {
  const reg = await container()
    ?.getRegistration()
    .catch(() => undefined);
  if (reg?.waiting) {
    noteSwitch();
    await takeOver(reg.waiting);
    return;
  }
  reload();
}

/**
 * „Neu laden“ of the message „neuere Daten“ (W3-3): past an older worker – the server's version is installed and takes over first,
 * then the reload; without a worker (a build before W3, no support) a plain reload fetches what the server has.
 */
export async function reloadForNewerData(): Promise<void> {
  const reg = await container()
    ?.getRegistration()
    .catch(() => undefined);
  if (reg) {
    try {
      await reg.update();
    } catch {
      // offline: the reload shows what the worker has
    }
    const pending = reg.installing ?? reg.waiting;
    if (pending && (await settled(pending)) === 'installed' && reg.waiting) {
      noteSwitch();
      await takeOver(reg.waiting);
      return;
    }
  }
  reload();
}

/**
 * A delivered page at its start and on every check (sw.js „aufraeumen“): tells the worker its version (the commit of its index.html,
 * so its later requests come from that version's cache), and the worker drops the caches of versions no open page belongs to.
 */
export function cleanUpOldVersions(): void {
  const own = ownDelivery();
  const ctl = container()?.controller;
  if (own && ctl) ctl.postMessage({ type: 'aufraeumen', commit: own.commit });
}

/** The connection comes back (the browser's „online“). */
export function onConnectionBack(run: () => void): () => void {
  const target = globalThis as unknown as { addEventListener?: (t: string, f: () => void) => void; removeEventListener?: (t: string, f: () => void) => void };
  target.addEventListener?.('online', run);
  return () => target.removeEventListener?.('online', run);
}
