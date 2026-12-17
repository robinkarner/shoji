// Ohne Verbindung starten und neue Version erkennen (Los 1.1-W Paket W3, Anforderungen 3, 2 und 4; N394
// 
//). (a) and (b) run against the real Pi server (scripts/pi-server.mjs) on port 8118 + parallelIndex,
// with the test build stamped as a delivered version (tests/web/auslieferung.ts: the switch the checked version and the Pi
// carry, with service worker); (e) against the test build 8087 itself.
// - (a) offline starten: the worker is active, a card is renamed online; the server stops and the browser goes offline – a reload
//   starts the app with the device's data (the renamed card), and so does a direct address /calendar;
// - (b) neue Version erkannt: the server switches to another version – back online the page shows „Neue Version da · Jetzt laden“
//   without reloading by itself; a title opened after that survives „Jetzt laden“, the page then is the new version, the hint
//   does not come again and the old version's cache goes once no open page belongs to it;
// - R14-WSCH-B1 (r14-wn3, LW-1): the hint stays after an own save (the toast covers it for its time only) until „Hinweis
//   schließen“, and a closed hint does not come again with the next check;
// - zwei Tabs, zwei Versionen (Prüfung 1, R14-W3-B1): a tab of the new version takes over while a tab of the old one stays open –
//   the old tab then runs through the new worker and still gets its own version's file of the same name (the probe part,
//   tests/web/auslieferung.ts), the new tab the new one; the old version's cache stays while the old tab is open and goes after
//   it closed;
// - neu laden nach einer Auslieferung: the next start (a reload, F5 on the checked version) installs the server's new version and
//   is it – as F5 showed a new checked version before the worker; while it waits, the start screen says „Neue Version wird
//   geladen …“ instead of an empty area (R14-W3-B6), readable at 820 px and 390 px;
// - Weg zurück: the server gets a version of the data stage before this code's – no hint, its worker refuses to install, the next
//   start is still the version that fits the data (W3-2 last sentence, sw.js install guard);
// - (e) on the test build no worker registers, and one registered by hand signs off with the next load (W3-4, safety net);
// - 820 px (ipad) and 390 px (mobile): the hint readable, „Jetzt laden“ and „Hinweis schließen“ ≥ 44 px. `W3_BILDER=<folder>`:
//   dark cutouts.
// Error policy as sync-server-ordner.spec.ts: page errors and console.error fail the case (nothing is excepted).

import { join } from 'node:path';

import type { Browser, BrowserContext, Locator, Page } from '@playwright/test';

import { dataFacts } from '../../scripts/auslieferung.mjs';
import { HINT_CLOSE, START_UPDATE_TEXT, UPDATE_ACTION, UPDATE_TEXT } from '../../src/core/domain/delivery';
import { controllerCommit, deliveredCopy, loadProbe, notedVersions, pageCommit, startDelivered, versionCaches, workerActive } from './auslieferung';
import { expect, fixClock, freezeDevServer, gotoReady, onScreen, test, waitReady } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const BILDER = process.env.W3_BILDER ?? '';
const FIRST = 'w3probe-a';
const SECOND = 'w3probe-b';
/** A version of the data stage before this code's (the way back to an older version on the server). */
const BACK = 'w3probe-alt';
const DATA_STAGE = (dataFacts(join(__dirname, '..', '..')) as { datenstufe: number }).datenstufe;

interface Device {
  page: Page;
  context: BrowserContext;
  errors: string[];
  close(): Promise<void>;
}

async function device(browser: Browser, baseURL: string, opts: { viewport?: { width: number; height: number }; touch?: boolean; dark?: boolean } = {}): Promise<Device> {
  const context = await browser.newContext({
    baseURL,
    viewport: opts.viewport ?? { width: 1440, height: 900 },
    hasTouch: !!opts.touch,
    isMobile: !!opts.touch,
    locale: 'de-AT',
    timezoneId: 'Europe/Vienna',
    colorScheme: opts.dark ? 'dark' : 'light',
  });
  const { page, errors } = await tab(context);
  return { page, context, errors, close: () => context.close() };
}

/** A tab of `context` (the same origin's worker and caches as its other tabs) under the error policy of the head comment. */
async function tab(context: BrowserContext): Promise<{ page: Page; errors: string[] }> {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  await freezeDevServer(page);
  await fixClock(page);
  return { page, errors };
}

/** An open task of the seed on screen, with room around it. */
async function someTask(page: Page): Promise<string> {
  const box = await onScreen(page.locator(`${SCENE} [data-checkfor^="it-"][role="checkbox"][aria-checked="false"]`), { inset: { top: 200, bottom: 220 } });
  return (await box.getAttribute('data-checkfor'))!;
}

const cardOf = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-itemid="${id}"]`).first();
const titleField = (page: Page): Locator => page.getByRole('textbox', { name: 'Titel bearbeiten' });
const hint = (page: Page): Locator => page.getByRole('alert').filter({ hasText: UPDATE_TEXT });
/** R14-W3-B6: the start screen's line while the start waits for the new version. */
const startLine = (page: Page): Locator => page.getByText(START_UPDATE_TEXT, { exact: true });

/**
 * The server switched to `second`, then a reload: the start asks /stand.json, finds the new version and waits for it – the start
 * screen shows its line meanwhile (R14-W3-B6); then the page is the new version.
 */
async function reloadIntoNew(page: Page): Promise<void> {
  const asked = page.waitForResponse((r) => new URL(r.url()).pathname === '/stand.json');
  await page.reload();
  await asked;
  await expect(startLine(page)).toBeVisible();
}
const loadNow = (page: Page): Locator => page.getByRole('button', { name: UPDATE_ACTION, exact: true });
/** r14-wn3 (LW-1): the hint's close button. */
const closeHint = (page: Page): Locator => page.getByRole('button', { name: HINT_CLOSE, exact: true });

/** Opens the card's title and types `text` over it; `save` ends with Enter. */
async function typeTitle(page: Page, id: string, text: string, save: boolean): Promise<void> {
  await cardOf(page, id).click();
  await expect(titleField(page)).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.type(text);
  if (save) {
    await page.keyboard.press('Enter');
    await expect(titleField(page)).toHaveCount(0);
  }
}

/** The server switched: the page checks again when the connection comes back (as after a sleeping device). */
async function connectionBack(page: Page): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
}

interface TwoTabs {
  server: Awaited<ReturnType<typeof startDelivered>>;
  dev: Device;
  /** The tab of the new version, opened after the server switched; its start let the new version take over. */
  newTab: { page: Page; errors: string[] };
}

/**
 * The old tab (dev.page) on FIRST, then the server switches to SECOND and a new tab starts: it installs SECOND and lets it take
 * over (activateWaitingAtStart) – the old tab stays open on FIRST and from then on runs through SECOND's worker.
 */
async function twoTabs(browser: Browser): Promise<TwoTabs> {
  const server = await startDelivered(deliveredCopy(FIRST));
  const second = deliveredCopy(SECOND);
  const dev = await device(browser, server.url);
  try {
    await gotoReady(dev.page, '/');
    await workerActive(dev.page);
    await expect.poll(() => controllerCommit(dev.page)).toBe(FIRST);
    expect(await loadProbe(dev.page)).toBe(FIRST);

    server.switchTo(second);
    const newTab = await tab(dev.context);
    await newTab.page.goto('/');
    await expect.poll(() => pageCommit(newTab.page).catch(() => undefined), { timeout: 30_000 }).toBe(SECOND);
    await waitReady(newTab.page);
    // the takeover reached the old tab: its page is still FIRST, its worker now SECOND's
    await expect.poll(() => controllerCommit(dev.page)).toBe(SECOND);
    expect(await pageCommit(dev.page)).toBe(FIRST);
    return { server, dev, newTab };
  } catch (e) {
    await dev.close();
    await server.stop();
    throw e;
  }
}

test.describe('Ohne Verbindung und neue Version (W3-1, W3-2)', { tag: ['@desktop', '@auslieferung'] }, () => {
  test('offline starten: ohne Server startet die App mit den Daten des Geräts, auch direkt auf /calendar', async ({ browser }) => {
    const server = await startDelivered(deliveredCopy(FIRST));
    const dev = await device(browser, server.url);
    try {
      await gotoReady(dev.page, '/');
      await workerActive(dev.page);
      await expect.poll(() => dev.page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
      const id = await someTask(dev.page);
      await typeTitle(dev.page, id, 'Geändert vor dem Ausfall', true);

      await server.stop();
      await dev.context.setOffline(true);
      await dev.page.reload();
      await waitReady(dev.page);
      await expect(cardOf(dev.page, id)).toHaveAttribute('aria-label', /^Geändert vor dem Ausfall,/);
      expect(await pageCommit(dev.page)).toBe(FIRST);

      await gotoReady(dev.page, '/calendar');
      await expect(dev.page.locator(`${SCENE}[data-view="calendar"]`)).toHaveCount(1, { timeout: 15_000 });
      expect(dev.errors).toEqual([]);
    } finally {
      await dev.close();
      await server.stop();
    }
  });

  test('neue Version erkannt: Hinweis ohne Neuladen, offener Titel überlebt „Jetzt laden“', async ({ browser }) => {
    const server = await startDelivered(deliveredCopy(FIRST));
    const second = deliveredCopy(SECOND);
    const dev = await device(browser, server.url);
    try {
      await gotoReady(dev.page, '/');
      await workerActive(dev.page);
      expect(await pageCommit(dev.page)).toBe(FIRST);
      await dev.page.evaluate(() => ((globalThis as unknown as { __w3SamePage?: boolean }).__w3SamePage = true));

      server.switchTo(second);
      await connectionBack(dev.page);
      await expect(hint(dev.page)).toBeVisible({ timeout: 60_000 });
      await expect(loadNow(dev.page)).toBeVisible();
      // nothing reloaded by itself: the same page, still the first version
      expect(await dev.page.evaluate(() => (globalThis as unknown as { __w3SamePage?: boolean }).__w3SamePage)).toBe(true);
      expect(await pageCommit(dev.page)).toBe(FIRST);

      const id = await someTask(dev.page);
      await typeTitle(dev.page, id, 'Entwurf über die Version', false);
      const loaded = dev.page.waitForEvent('load');
      await loadNow(dev.page).click();
      await loaded;
      await waitReady(dev.page);
      expect(await pageCommit(dev.page)).toBe(SECOND);
      await expect(cardOf(dev.page, id)).toHaveAttribute('aria-label', /^Entwurf über die Version,/);
      // the new version is the server's: no hint; the first version's cache goes (no open page belongs to it any more)
      await expect.poll(() => versionCaches(dev.page)).toEqual([`app-version-${SECOND}`]);
      await expect(hint(dev.page)).toHaveCount(0);
      expect(dev.errors).toEqual([]);
    } finally {
      await dev.close();
      await server.stop();
    }
  });

  // r14-wn3 (Paket WN3 requirement 2, LW-1, R14-WSCH-B1; before a test.fixme in pi-alltag.spec.ts, which runs only under Linux): the
  // hint stands until it is used or closed – an own save's toast covers it for the toast's time only, no check brings it back; a
  // closed hint does not come again with the next check
  test('R14-WSCH-B1: „Neue Version da“ bleibt nach einem eigenen Speichern stehen, bis es geschlossen wird', async ({ browser }) => {
    const server = await startDelivered(deliveredCopy(FIRST));
    const second = deliveredCopy(SECOND);
    const dev = await device(browser, server.url);
    try {
      await gotoReady(dev.page, '/');
      await workerActive(dev.page);
      server.switchTo(second);
      await connectionBack(dev.page);
      await expect(hint(dev.page)).toBeVisible({ timeout: 60_000 });

      const id = await someTask(dev.page);
      await typeTitle(dev.page, id, 'Gespeichert nach dem Hinweis', true);
      await expect(dev.page.getByRole('alert').filter({ hasText: 'Titel geändert' })).toBeVisible();
      await expect(hint(dev.page)).toHaveCount(0);
      // the toast goes after its time – the hint is back by itself (nothing checks meanwhile: no event, the timer is 30 min)
      await expect(hint(dev.page)).toBeVisible({ timeout: 10_000 });
      await expect(loadNow(dev.page)).toBeVisible();

      await closeHint(dev.page).click();
      await expect(hint(dev.page)).toHaveCount(0);
      const asked = dev.page.waitForResponse((r) => new URL(r.url()).pathname === '/stand.json');
      await connectionBack(dev.page);
      await asked;
      await dev.page.waitForTimeout(2000); // the check's answer is in; an offer would follow within milliseconds
      await expect(hint(dev.page)).toHaveCount(0);
      expect(await pageCommit(dev.page)).toBe(FIRST);
      await expect(cardOf(dev.page, id)).toHaveAttribute('aria-label', /^Gespeichert nach dem Hinweis,/);
      expect(dev.errors).toEqual([]);
    } finally {
      await dev.close();
      await server.stop();
    }
  });

  test('zwei Tabs, zwei Versionen: der alte Tab bekommt nach der Übernahme seine gleichnamige Datei, der neue Tab die neue', async ({ browser }) => {
    const { server, dev, newTab } = await twoTabs(browser);
    try {
      expect(await loadProbe(dev.page)).toBe(FIRST);
      expect(await loadProbe(newTab.page)).toBe(SECOND);
      // a clean-up with the old tab open (the new tab's entry from before its reload goes): both versions stay
      await expect
        .poll(async () => {
          await connectionBack(newTab.page);
          return notedVersions(newTab.page);
        })
        .toEqual([FIRST, SECOND]);
      expect(await versionCaches(newTab.page)).toEqual([`app-version-${FIRST}`, `app-version-${SECOND}`]);
      expect(await loadProbe(dev.page)).toBe(FIRST);
      expect(await loadProbe(newTab.page)).toBe(SECOND);
      expect(dev.errors).toEqual([]);
      expect(newTab.errors).toEqual([]);
    } finally {
      await dev.close();
      await server.stop();
    }
  });

  test('zwei Tabs, zwei Versionen: der Cache der alten Version geht, wenn der alte Tab zu ist', async ({ browser }) => {
    const { server, dev, newTab } = await twoTabs(browser);
    try {
      await dev.page.close();
      await expect
        .poll(async () => {
          await connectionBack(newTab.page);
          return versionCaches(newTab.page);
        })
        .toEqual([`app-version-${SECOND}`]);
      expect(await notedVersions(newTab.page)).toEqual([SECOND]);
      expect(await loadProbe(newTab.page)).toBe(SECOND);
      expect(dev.errors).toEqual([]);
      expect(newTab.errors).toEqual([]);
    } finally {
      await dev.close();
      await server.stop();
    }
  });

  test('neu laden nach einer Auslieferung: der nächste Start ist schon die neue Version (F5 wie bisher)', async ({ browser }) => {
    const server = await startDelivered(deliveredCopy(FIRST));
    const second = deliveredCopy(SECOND);
    const dev = await device(browser, server.url);
    try {
      await gotoReady(dev.page, '/');
      await workerActive(dev.page);
      const id = await someTask(dev.page);
      await typeTitle(dev.page, id, 'Vor der Auslieferung', true);

      server.switchTo(second);
      await reloadIntoNew(dev.page);
      await expect.poll(() => pageCommit(dev.page).catch(() => undefined), { timeout: 30_000 }).toBe(SECOND);
      await waitReady(dev.page);
      await expect(startLine(dev.page)).toHaveCount(0);
      await expect(cardOf(dev.page, id)).toHaveAttribute('aria-label', /^Vor der Auslieferung,/);
      await expect(hint(dev.page)).toHaveCount(0);
      expect(dev.errors).toEqual([]);
    } finally {
      await dev.close();
      await server.stop();
    }
  });

  test('Weg zurück auf eine frühere Datenstufe: kein Hinweis, die ältere Version installiert sich nicht', async ({ browser }) => {
    const server = await startDelivered(deliveredCopy(FIRST));
    const back = deliveredCopy(BACK, DATA_STAGE - 1);
    const dev = await device(browser, server.url);
    try {
      await gotoReady(dev.page, '/');
      await workerActive(dev.page);

      server.switchTo(back);
      const asked = dev.page.waitForResponse((r) => new URL(r.url()).pathname === '/stand.json');
      await connectionBack(dev.page);
      expect(((await (await asked).json()) as { datenstufe: number }).datenstufe).toBe(DATA_STAGE - 1);
      // the browser's own update check fetches the older worker – it refuses to install on data of a later stage
      const update = await dev.page.evaluate(async () => {
        const reg = (await navigator.serviceWorker.getRegistration())!;
        await reg.update().catch(() => undefined);
        const w = reg.installing ?? reg.waiting;
        if (w && w.state !== 'redundant' && w.state !== 'installed') {
          await new Promise<void>((resolve) => w.addEventListener('statechange', () => (w.state === 'redundant' || w.state === 'installed') && resolve()));
        }
        return { waiting: !!reg.waiting, state: w?.state ?? 'keiner' };
      });
      expect(update).toEqual({ waiting: false, state: 'redundant' });
      await expect(hint(dev.page)).toHaveCount(0);

      // the next start stays the version of the data
      await dev.page.reload();
      await waitReady(dev.page);
      expect(await pageCommit(dev.page)).toBe(FIRST);
      await expect(hint(dev.page)).toHaveCount(0);
      expect(dev.errors).toEqual([]);
    } finally {
      await dev.close();
      await server.stop();
    }
  });
});

test.describe('Testfassung ohne Service Worker (W3-4)', { tag: ['@desktop', '@auslieferung'] }, () => {
  test('8087 registriert keinen Service Worker, ein alter meldet sich beim Laden ab', async ({ page }) => {
    await gotoReady(page, '/');
    const workers = () => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length);
    expect(await workers()).toBe(0);
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(false);

    // a worker left from an earlier version of this origin
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    });
    await page.reload();
    await waitReady(page);
    await expect.poll(workers, { timeout: 15_000 }).toBe(0);
    expect(await page.evaluate(() => caches.keys())).toEqual([]);
  });
});

test.describe('Neue Version: Hinweis lesbar (W3-2, Anforderung 7)', { tag: ['@ipad', '@mobile', '@auslieferung'] }, () => {
  test('„Neue Version da“ und „Jetzt laden“ lesbar, Touch-Ziel ≥ 44 px', async ({ browser }, testInfo) => {
    const server = await startDelivered(deliveredCopy(FIRST));
    const second = deliveredCopy(SECOND);
    const dev = await device(browser, server.url, { viewport: testInfo.project.use.viewport ?? undefined, touch: true, dark: true });
    try {
      await gotoReady(dev.page, '/');
      await workerActive(dev.page);
      server.switchTo(second);
      await connectionBack(dev.page);
      await expect(hint(dev.page)).toBeVisible({ timeout: 60_000 });
      await expectLesbar(hint(dev.page).getByText(UPDATE_TEXT, { exact: true }), { name: 'Hinweis „Neue Version da“' });
      await expectLesbar(loadNow(dev.page), { name: '„Jetzt laden“' });
      await expectTouchZiel(loadNow(dev.page), 44, { name: '„Jetzt laden“' });
      // r14-wn3 (LW-1): the close button beside it – 44 × 44, inside the hint, the text still whole beside both buttons
      await expectTouchZiel(closeHint(dev.page), 44, { name: '„Hinweis schließen“' });
      const [card, close] = [(await hint(dev.page).boundingBox())!, (await closeHint(dev.page).boundingBox())!];
      expect(close.x + close.width).toBeLessThanOrEqual(card.x + card.width + 0.5);
      expect(close.y).toBeGreaterThanOrEqual(card.y - 0.5);
      if (BILDER) {
        const box = (await hint(dev.page).boundingBox())!;
        const view = dev.page.viewportSize()!;
        const y = Math.max(0, Math.floor(box.y - 24));
        const bottom = Math.min(view.height, Math.ceil(box.y + box.height + 24));
        await dev.page.screenshot({ path: join(BILDER, `neue-version-${testInfo.project.name}.png`), clip: { x: 0, y, width: view.width, height: bottom - y } });
      }
      expect(dev.errors).toEqual([]);
    } finally {
      await dev.close();
      await server.stop();
    }
  });

  // R14-W3-B6: the line of the start screen while it waits for the new version – readable at 820 px and 390 px, dark
  test('Start nach einer Auslieferung: „Neue Version wird geladen …“ lesbar statt leerer Fläche', async ({ browser }, testInfo) => {
    const server = await startDelivered(deliveredCopy(FIRST));
    const second = deliveredCopy(SECOND);
    const dev = await device(browser, server.url, { viewport: testInfo.project.use.viewport ?? undefined, touch: true, dark: true });
    try {
      await gotoReady(dev.page, '/');
      await workerActive(dev.page);
      server.switchTo(second);
      await reloadIntoNew(dev.page);
      await expectLesbar(startLine(dev.page), { name: 'Zeile „Neue Version wird geladen …“' });
      if (BILDER) await dev.page.screenshot({ path: join(BILDER, `startschirm-${testInfo.project.name}.png`) });
      await expect.poll(() => pageCommit(dev.page).catch(() => undefined), { timeout: 30_000 }).toBe(SECOND);
      await waitReady(dev.page);
      expect(dev.errors).toEqual([]);
    } finally {
      await dev.close();
      await server.stop();
    }
  });
});
