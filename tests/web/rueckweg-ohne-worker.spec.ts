// Zurück auf einen Bau ohne Service Worker (Los 1.1-W Paket W4, Prüfung 1 von W3 R14-W3-B3; N394
//): the real Pi server (scripts/pi-server.mjs) on port 8124 + parallelIndex serves
// the test build stamped as a delivered version (tests/web/auslieferung.ts) – its worker is active and holds that version. Then
// the server switches to a build from before W3 (no sw.js, no stand in index.html, stand.json without data stage: what
// `npm run pi:ausliefern -- --zurueck <commit> --trotzdem` does on the Pi). One reload is enough: the server answers the missing
// /sw.js with the retiring worker (scripts/serve-static.mjs RETIRE_WORKER), the browser installs it on that load, it deletes the
// version caches, signs off and reloads the page – which then is the old build, from the server, without a worker. The data of
// the device (IndexedDB) stay. Before W4 the server answered 404: the W3 worker stayed and showed the W3 version without a word.
// r14-wn3 (Paket WN3 requirements 3 and 4): the emergency exit without a worker – the server's `--ohne-sw` and the address
// `?ohne-sw` – and a foreign server on the address (another app's, 404 or single-page fallback: the worker goes; no answer at
// all: it stays). Cases at the end of the file.
// Error policy: page errors fail the case; console errors of the old page are none (it has no code but one line). In the foreign
// server's case only the errors until the foreign server starts count: the old page may lose a lazy file as the worker goes.

import { createServer } from 'node:http';

import type { Page } from '@playwright/test';

import { buildWithoutWorker, deliveredCopy, OLD_BUILD_GLOBAL, OLD_BUILD_TEXT, pageCommit, startDelivered, versionCaches, workerActive } from './auslieferung';
import { expect, fixClock, freezeDevServer, gotoReady, test, waitReady } from './fixtures';

/** Ports 8124 … 8129 (one per worker; CLAUDE.md „Ports und Dev-Server“). */
const PORT = 8124;
const W3_BUILD = 'w4probe-w3';
const OLD = 'w4probe-vor-w3';

/** What the page is now: the old build's mark, the delivered commit, or null while it navigates. */
function nowShowing(page: Page): Promise<{ alt: string | null; commit: string | null } | null> {
  return page
    .evaluate(
      ({ mark }) => ({
        alt: ((globalThis as unknown as Record<string, unknown>)[mark] as string | undefined) ?? null,
        commit: (globalThis as unknown as { __APP_AUSLIEFERUNG__?: { commit?: string } }).__APP_AUSLIEFERUNG__?.commit ?? null,
      }),
      { mark: OLD_BUILD_GLOBAL },
    )
    .catch(() => null);
}

test.describe('Zurück auf einen Bau ohne Service Worker (W4, R14-W3-B3)', { tag: ['@desktop', '@auslieferung'] }, () => {
  test('nach einmal Neuladen läuft der alte Bau: Worker abgemeldet, Versions-Caches leer, Daten des Geräts bleiben', async ({ browser }) => {
    const server = await startDelivered(deliveredCopy(W3_BUILD), { basePort: PORT });
    const old = buildWithoutWorker(OLD);
    const context = await browser.newContext({ baseURL: server.url, viewport: { width: 1440, height: 900 }, locale: 'de-AT', timezoneId: 'Europe/Vienna' });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    try {
      await freezeDevServer(page);
      await fixClock(page);
      await gotoReady(page, '/');
      await workerActive(page);
      expect(await pageCommit(page)).toBe(W3_BUILD);
      expect(await versionCaches(page)).toEqual([`app-version-${W3_BUILD}`]);
      const databases = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name).sort());
      expect(databases.length).toBeGreaterThan(0);

      // the server's answer for /sw.js once the old build is served: the retiring worker, never 404
      server.switchTo(old);
      const sw = await page.request.get(`${server.url}/sw.js`);
      expect(sw.status()).toBe(200);
      expect(sw.headers()['cache-control']).toBe('no-cache');
      expect(await sw.text()).toContain('registration.unregister()');

      // one reload: it may still come from the W3 worker's cache, the worker then retires and the page loads again by itself
      await page.reload();
      await expect.poll(() => nowShowing(page), { timeout: 30_000 }).toEqual({ alt: OLD, commit: null });
      await expect(page.getByText(OLD_BUILD_TEXT)).toBeVisible();
      await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), { timeout: 15_000 }).toBe(0);
      expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(false);
      expect(await versionCaches(page)).toEqual([]);
      expect(await page.evaluate(async () => caches.has('app-zuordnung'))).toBe(false);
      // the device's data are untouched (the old build would open them; W4 only allows that way back with --trotzdem)
      expect(await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name).sort())).toEqual(databases);

      // and it stays the old build: another reload asks the server, no worker comes back
      await page.reload();
      await expect.poll(() => nowShowing(page)).toEqual({ alt: OLD, commit: null });
      expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
      await server.stop();
    }
  });
});

// r14-wn3 (Auftrag runde14-1.1-web-nacharbeit Paket WN3 requirements 3 and 4; RV-W34-1, RV-W34-2): the emergency exit – the
// server's switch `--ohne-sw` and the address `?ohne-sw` – and a foreign server on the address. Each ends with no worker and no
// version cache, the device's data untouched (same databases, same number of elements).

const FOREIGN_TEXT = 'Ein anderer Server auf diesem Port';

/** The device's data: the names of its databases and the number of elements in the app's database. */
function deviceData(page: Page): Promise<{ names: string[]; items: number }> {
  return page.evaluate(async () => {
    const names = (await indexedDB.databases()).map((d) => d.name ?? '').sort();
    const items = await new Promise<number>((resolve, reject) => {
      const open = indexedDB.open('boardy'); // DB_NAME (src/core/store/db.ts), opened without a version: nothing changes
      open.onsuccess = () => {
        const db = open.result;
        const count = db.transaction('items').objectStore('items').count();
        count.onsuccess = () => {
          db.close();
          resolve(count.result);
        };
        count.onerror = () => reject(count.error);
      };
      open.onerror = () => reject(open.error);
    });
    return { names, items };
  });
}

const registrations = (page: Page) => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length).catch(() => -1);

/**
 * A server of another app on `port` (as on 8082 after Shoji's server stopped): '404' answers only its pages (unknown files 404,
 * so /stand.json and /sw.js too), 'spa' answers every path with its page (200, HTML) – a dev server with a single-page fallback.
 */
async function startForeign(port: number, kind: '404' | 'spa'): Promise<{ close(): Promise<void> }> {
  const server = createServer((req, res) => {
    const path = (req.url ?? '/').split(/[?#]/)[0];
    if (kind === '404' && path.slice(path.lastIndexOf('/') + 1).includes('.')) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }).end(`<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Fremd</title></head><body><p>${FOREIGN_TEXT}</p></body></html>`);
  });
  await new Promise<void>((ok, ko) => {
    server.once('error', ko);
    server.listen(port, '127.0.0.1', ok);
  });
  return { close: () => new Promise<void>((ok) => server.close(() => ok())) };
}

test.describe('Notausgang ohne Service Worker und fremder Server (r14-wn3, RV-W34-1, RV-W34-2)', { tag: ['@desktop', '@auslieferung'] }, () => {
  async function opened(browser: import('@playwright/test').Browser, url: string) {
    const context = await browser.newContext({ baseURL: url, viewport: { width: 1440, height: 900 }, locale: 'de-AT', timezoneId: 'Europe/Vienna' });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    await freezeDevServer(page);
    await fixClock(page);
    await gotoReady(page, '/');
    await workerActive(page);
    expect(await pageCommit(page)).toBe(W3_BUILD);
    expect(await versionCaches(page)).toEqual([`app-version-${W3_BUILD}`]);
    const data = await deviceData(page);
    expect(data.items).toBeGreaterThan(0);
    return { context, page, errors, data };
  }

  test('Server mit --ohne-sw: nach einmal Neuladen kein Worker, keine Versions-Caches, die App vom Server, Daten bleiben', async ({ browser }) => {
    const copy = deliveredCopy(W3_BUILD);
    let server = await startDelivered(copy, { basePort: PORT });
    const { context, page, errors, data } = await opened(browser, server.url);
    try {
      await server.stop();
      server = await startDelivered(copy, { basePort: PORT, args: ['--ohne-sw'] });
      // the version brings its own sw.js – the server answers the retiring worker all the same
      expect(await (await page.request.get(`${server.url}/sw.js`)).text()).toContain('registration.unregister()');

      await page.reload();
      await expect.poll(() => registrations(page), { timeout: 30_000 }).toBe(0);
      await expect.poll(() => versionCaches(page).catch(() => ['?'])).toEqual([]);
      await waitReady(page);
      expect(await pageCommit(page)).toBe(W3_BUILD);
      expect(await deviceData(page)).toEqual(data);

      // every later start: the app registers /sw.js, gets the retiring worker, and it signs off again – none stays
      await page.reload();
      await waitReady(page);
      await expect.poll(() => registrations(page), { timeout: 15_000 }).toBe(0);
      expect(await versionCaches(page)).toEqual([]);
      expect(await deviceData(page)).toEqual(data);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
      await server.stop();
    }
  });

  test('Adresse ?ohne-sw: die Seite kommt vom Server, der Worker geht, im Tab kommt keiner wieder; ein neuer Tab registriert ihn wieder', async ({ browser }) => {
    const server = await startDelivered(deliveredCopy(W3_BUILD), { basePort: PORT });
    const { context, page, errors, data } = await opened(browser, server.url);
    try {
      await gotoReady(page, '/?ohne-sw');
      await expect.poll(() => registrations(page), { timeout: 15_000 }).toBe(0);
      await expect.poll(() => versionCaches(page)).toEqual([]);
      expect(await page.evaluate(async () => caches.has('app-zuordnung'))).toBe(false);
      expect(await pageCommit(page)).toBe(W3_BUILD);
      expect(await deviceData(page)).toEqual(data);

      // a reload in this tab stays without (also when the address lost its query)
      await gotoReady(page, '/');
      await page.waitForTimeout(1500); // a registration would be there within milliseconds of the start
      expect(await registrations(page)).toBe(0);
      expect(await versionCaches(page)).toEqual([]);

      // a new tab (the next start from the symbol) registers the server's version again
      const next = await context.newPage();
      await freezeDevServer(next);
      await fixClock(next);
      await gotoReady(next, '/');
      await workerActive(next);
      expect(await deviceData(next)).toEqual(data);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
      await server.stop();
    }
  });

  for (const kind of ['404', 'spa'] as const) {
    test(`fremder Server auf dem Port (${kind}): der Worker geht, die Seite zeigt den fremden Server, Daten bleiben – ohne Antwort bleibt alles`, async ({ browser }) => {
      const server = await startDelivered(deliveredCopy(W3_BUILD), { basePort: PORT });
      const port = Number(new URL(server.url).port);
      const { context, page, errors, data } = await opened(browser, server.url);
      let foreign: { close(): Promise<void> } | undefined;
      try {
        // no answer at all (the server stopped, the browser online): the worker keeps everything, the app starts from its cache
        await server.stop();
        await page.reload();
        await waitReady(page);
        expect(await pageCommit(page)).toBe(W3_BUILD);
        await page.waitForTimeout(1500); // the worker's question got its network error by now
        expect(await registrations(page)).toBe(1);
        expect(await versionCaches(page)).toEqual([`app-version-${W3_BUILD}`]);

        // another app's server on the same port: the next load comes from the cache once more, then the worker goes
        foreign = await startForeign(port, kind);
        const before = errors.length;
        await page.reload();
        await expect(page.getByText(FOREIGN_TEXT)).toBeVisible({ timeout: 30_000 });
        await expect.poll(() => registrations(page), { timeout: 15_000 }).toBe(0);
        expect(await versionCaches(page)).toEqual([]);
        expect(await page.evaluate(async () => caches.has('app-zuordnung'))).toBe(false);
        expect(await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name ?? '').sort())).toEqual(data.names);
        // and it stays the foreign server's page
        await page.reload();
        await expect(page.getByText(FOREIGN_TEXT)).toBeVisible();
        expect(await registrations(page)).toBe(0);
        expect(errors.slice(0, before)).toEqual([]);
      } finally {
        await context.close();
        await foreign?.close();
        await server.stop();
      }
    });
  }
});
