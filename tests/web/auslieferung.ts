// A delivered version for the specs of Los 1.1-W Paket W3 (ohne-verbindung.spec.ts): the test build (.werkstatt/export-test, made
// by the global setup) copied once per build stamp and commit to .werkstatt/sw-test/<stamp>-<form>-<commit>/ and stamped like
// `npm run stable` stamps its export (scripts/auslieferung.mjs: stand.json with datenstufe, the stand in index.html, sw.js with
// every file) – the switch „ausgeliefert“ only these copies have; 8087 itself stays without a worker. No Metro run: a copy and a
// stamp take about a second. Served by the real Pi server (scripts/pi-server.mjs) from a link `app` that the spec switches to
// another copy, as W4 switches versions on the Pi; port 8118 + the worker's parallelIndex (the cases run in parallel). The
// server's link and data folder lie in a folder of their own per run and worker under .werkstatt/sw-test/laeufe/ (never outside
// the repo, CLAUDE.md §8), removed by stop().
// Every copy carries one more lazy part, PROBE_URL: the same name in every version, the content naming the version – like Metro's
// lazy parts (md4c-…, hyphen-…, de-1996-…: no content hash in the name), so a spec sees which version's file a page got.

import { type ChildProcess, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { dataFacts, stampDelivery } from '../../scripts/auslieferung.mjs';
import { expect, test } from './fixtures';

const REPO = join(__dirname, '..', '..');
const BASE = join(REPO, '.werkstatt', 'sw-test');
/** Folders of running servers (one per run and worker), never touched by the clean-up of old copies. */
const RUNS = 'laeufe';
/** Form of the copies (raised when they change: a copy of an older form is never reused). */
const FORM = 'k2';
/** First port of the delivered server; the worker's parallelIndex is added (8118 … 8118 + workers − 1). */
export const DELIVERY_PORT = 8118;
/** The probe part every copy carries (same name in every version, like the lazy parts without a content hash). */
export const PROBE_URL = '/_expo/static/js/web/teilprobe-d41d8cd98f00b204e9800998ecf8427e.js';
/** The global the probe part sets: the commit of the copy it came from. */
export const PROBE_GLOBAL = '__appTeilprobe';

/** The active test build and its stamp (pointer .werkstatt/export-test/aktuell.json). */
function testBuild(): { dir: string; stamp: string } {
  const base = join(REPO, '.werkstatt', 'export-test');
  const pointer = JSON.parse(readFileSync(join(base, 'aktuell.json'), 'utf8')) as { ordner: string };
  return { dir: join(base, pointer.ordner), stamp: pointer.ordner };
}

/**
 * The test build stamped as the delivered version `commit` (data stage of the code unless `datenstufe` is given – the way back);
 * made once per build stamp, reused after. Copies of older build stamps are removed (best effort).
 */
export function deliveredCopy(commit: string, datenstufe?: number): string {
  const { dir, stamp } = testBuild();
  const name = `${stamp}-${FORM}-${commit}`;
  const target = join(BASE, name);
  if (existsSync(join(target, 'stand.json'))) return target;
  mkdirSync(BASE, { recursive: true });
  for (const old of readdirSync(BASE)) {
    if (old.startsWith(`${stamp}-${FORM}-`) || old.startsWith('_') || old === RUNS) continue;
    try {
      rmSync(join(BASE, old), { recursive: true, force: true });
    } catch {
      // r14-wn3: best effort – under Windows, workers starting together after a new test build remove the same old copy at once
      // (EPERM, five cases red in one run); the next copy of a later build takes what is left
    }
  }
  const building = join(BASE, `_${name}-${process.pid}`);
  rmSync(building, { recursive: true, force: true });
  cpSync(dir, building, { recursive: true });
  writeFileSync(join(building, ...PROBE_URL.split('/').filter(Boolean)), `globalThis.${PROBE_GLOBAL} = ${JSON.stringify(commit)};\n`);
  const facts = dataFacts(REPO);
  stampDelivery(building, { commit, titel: `W3-Probe ${commit}`, datum: '2026-10-09 10:00', sauber: true }, datenstufe === undefined ? facts : { ...facts, datenstufe });
  try {
    renameSync(building, target);
  } catch {
    rmSync(building, { recursive: true, force: true }); // another worker was faster: its copy is the same
  }
  return target;
}

export interface DeliveredServer {
  url: string;
  /** Switches the served version (the link `app`) to another copy; the next request gets it, as on the Pi. */
  switchTo(dir: string): void;
  stop(): Promise<void>;
}

/**
 * A build from before W3 (such as 1.0.10) for the way back (W4, R14-W3-B3): no sw.js and no stand in index.html, a stand.json without
 * data stage; the page sets globalThis[OLD_BUILD_GLOBAL] to `commit` and shows OLD_BUILD_TEXT. A plain page, not the test build:
 * the app's own code would sign off a worker itself (W3-4), a build from before W3 has no such code – only the server's answer
 * for the missing /sw.js may bring the page back. Made once per build stamp next to the delivered copies.
 */
export const OLD_BUILD_GLOBAL = '__appAlterBau';
export const OLD_BUILD_TEXT = 'Alter Stand ohne Service Worker';
export function buildWithoutWorker(commit: string): string {
  const { stamp } = testBuild();
  const target = join(BASE, `${stamp}-${FORM}-${commit}`);
  if (existsSync(join(target, 'stand.json'))) return target;
  const building = join(BASE, `_${stamp}-${FORM}-${commit}-${process.pid}`);
  rmSync(building, { recursive: true, force: true });
  mkdirSync(building, { recursive: true });
  writeFileSync(join(building, 'index.html'), `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Shoji ${commit}</title><script>globalThis.${OLD_BUILD_GLOBAL} = ${JSON.stringify(commit)};</script></head><body><p>${OLD_BUILD_TEXT}</p></body></html>\n`);
  writeFileSync(join(building, 'stand.json'), JSON.stringify({ commit, titel: `Bau vor W3 ${commit}`, datum: '2026-12-10 10:00', sauber: true, version: '1.0.10' }, null, 2) + '\n');
  try {
    renameSync(building, target);
  } catch {
    rmSync(building, { recursive: true, force: true }); // another worker was faster: its copy is the same
  }
  return target;
}

/**
 * Starts scripts/pi-server.mjs with `app` → `first`; resolves once it printed its start lines. Port: `basePort` (default
 * DELIVERY_PORT) + the worker's parallelIndex. `args`: more arguments for the server (r14-wn3: `--ohne-sw`).
 */
export async function startDelivered(first: string, { basePort = DELIVERY_PORT, args = [] }: { basePort?: number; args?: string[] } = {}): Promise<DeliveredServer> {
  const port = basePort + test.info().parallelIndex;
  mkdirSync(join(BASE, RUNS), { recursive: true });
  const work = mkdtempSync(join(BASE, RUNS, `w${test.info().parallelIndex}-`));
  const daten = join(work, 'daten');
  mkdirSync(daten);
  const link = join(work, 'app');
  let n = 0;
  const point = (dir: string) => {
    const next = join(work, `app-${++n}`);
    symlinkSync(dir, next, 'junction');
    try {
      renameSync(next, link); // atomic over the old link (Linux, macOS)
    } catch {
      unlinkSync(link); // Windows renames no directory link over another: remove the link (never its target), then rename
      renameSync(next, link);
    }
  };
  point(first);
  const child: ChildProcess = spawn(process.execPath, [join(REPO, 'scripts', 'pi-server.mjs'), '--app', link, '--daten', daten, '--port', String(port), ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout!.on('data', (c: Buffer) => (out += c.toString('utf8')));
  child.stderr!.on('data', (c: Buffer) => (out += c.toString('utf8')));
  const exit = new Promise<number | null>((ok) => child.on('exit', (code) => ok(code)));
  const started = await Promise.race([
    new Promise<boolean>((ok) => child.stdout!.on('data', () => out.includes('Beenden:') && ok(true))),
    exit.then(() => false),
    new Promise<boolean>((ok) => setTimeout(() => ok(false), 15_000)),
  ]);
  if (!started) {
    child.kill('SIGKILL');
    unlinkSync(link);
    rmSync(work, { recursive: true, force: true });
    throw new Error(`Pi-Server startete nicht: ${out}`);
  }
  let stopped = false;
  return {
    url: `http://127.0.0.1:${port}`,
    switchTo: point,
    stop: async () => {
      if (stopped) return;
      stopped = true;
      child.kill('SIGTERM');
      await exit;
      unlinkSync(link); // the link first: the copy it points to stays for the next case
      rmSync(work, { recursive: true, force: true });
    },
  };
}

/** Waits until the page's service worker is active (registered by the app on a delivered page). */
export async function workerActive(page: import('@playwright/test').Page): Promise<void> {
  await expect.poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.active), { timeout: 30_000 }).toBe(true);
}

/** The commit of the page as delivered (the marker in index.html). */
export function pageCommit(page: import('@playwright/test').Page): Promise<string | undefined> {
  return page.evaluate(() => (globalThis as unknown as { __APP_AUSLIEFERUNG__?: { commit?: string } }).__APP_AUSLIEFERUNG__?.commit);
}

/**
 * Asks for the probe part as a request of the page (through the page's worker, past the browser's memory and HTTP cache, so every
 * call reaches the worker) and returns the version its content names.
 */
export function loadProbe(page: import('@playwright/test').Page): Promise<string | undefined> {
  return page.evaluate(
    async ({ url, global }) => {
      const r = await fetch(url, { cache: 'no-store' });
      if (!r.ok) throw new Error(`${url}: ${r.status}`);
      return new RegExp(`^globalThis\\.${global} = "([^"]*)";`).exec(await r.text())?.[1];
    },
    { url: PROBE_URL, global: PROBE_GLOBAL },
  );
}

/** The version caches of the page's origin (sw.js CACHE_PREFIX), sorted. */
export function versionCaches(page: import('@playwright/test').Page): Promise<string[]> {
  return page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith('app-version-')).sort());
}

/** The versions the worker noted for pages (sw.js MAP_CACHE `app-zuordnung`: one entry per page), sorted. */
export function notedVersions(page: import('@playwright/test').Page): Promise<string[]> {
  return page.evaluate(async (name) => {
    if (!(await caches.has(name))) return [];
    const map = await caches.open(name);
    const out: string[] = [];
    for (const req of await map.keys()) out.push((await (await map.match(req))?.text()) ?? '');
    return out.sort();
  }, 'app-zuordnung');
}

/** The version of the worker that controls the page (sw.js „stand“); undefined without a controller or an answer. */
export function controllerCommit(page: import('@playwright/test').Page): Promise<string | undefined> {
  return page.evaluate(
    () =>
      new Promise<string | undefined>((resolve) => {
        const ctl = navigator.serviceWorker.controller;
        if (!ctl) return resolve(undefined);
        const channel = new MessageChannel();
        setTimeout(() => resolve(undefined), 2000);
        channel.port1.onmessage = (e: MessageEvent) => resolve((e.data as { commit?: string } | null)?.commit);
        ctl.postMessage({ type: 'stand' }, [channel.port2]);
      }),
  );
}
