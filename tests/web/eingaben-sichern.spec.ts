// Eingaben sichern, Fehler zeigen (r14-gf14, Auftrag runde14-1.0.1 Paket GF14; Systemanalyse Z-2, Z-7) in the browser:
// - requirement 1: hiding the tab (react-native-web reports AppState „background“) or closing it (pagehide) saves the open
//   fields – the title in the card, the short note in the details – and the field stays open with what was typed;
// - requirement 3: every tab and full-screen route shows the calm error page when it fails while drawing (test switch
//   `__APP_ABSTURZ__`, src/dev/crashSwitch.ts): a tab inside its shell with the topbar, „Neu laden“ draws it again, „Fehlertext
//   kopieren“ puts the text on the clipboard, a full-screen route's page leads back with „Schließen“ and Esc (R14-GF14-B2);
//   readable at 820 and 390 px, buttons at least 44 px at the touch;
// - requirement 4: a write the database refuses twice shows „Nicht gespeichert“ with „Erneut versuchen“; the button writes the
//   change. The database refuses item writes through a patched IDBObjectStore.put on the store „items“.
// The error page's cases run in a context of their own: React reports the caught error with console.error, which the fixture's
// page would count as a failure – here only the test's own crash may be in it.

import type { Browser, Locator, Page, TestInfo } from '@playwright/test';

import { kopfzeile } from './ansicht';
import { expect, gotoReady, onScreen, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
/** The page's texts (src/ui/app/ErrorPage.tsx, src/ui/state/appStore.ts). */
const ERROR_TITLE = 'Diese Ansicht konnte nicht angezeigt werden';
const ERROR_CLOSE = 'Schließen';
const UNSAVED_TEXT = 'Nicht gespeichert';
const UNSAVED_RETRY = 'Erneut versuchen';

type Stored = { id: string; title: string; note?: string; doneAt?: number };
/** The error page (its mark data-errorpage) – the dev build's own error toast names the crash as well. */
const errorPage = (page: Page) => page.locator('[data-errorpage]');

/** One item of the browser data (the app's IndexedDB „boardy“). */
async function storedItem(page: Page, id: string): Promise<Stored | undefined> {
  return page.evaluate(
    (itemId) =>
      new Promise<Stored | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('items').objectStore('items').get(itemId);
          get.onsuccess = () => {
            db.close();
            resolve(get.result as Stored | undefined);
          };
          get.onerror = () => reject(get.error);
        };
      }),
    id,
  );
}

/** The browser hides the tab (another tab, the window minimised) and shows it again: AppState „background“, then „active“. */
async function hideAndShowTab(page: Page): Promise<void> {
  const set = (hidden: boolean) =>
    page.evaluate((h) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await set(true);
  await set(false);
}

/** A seed card of the current week with room around it (no routine: its title belongs to the series). */
async function seedCard(page: Page): Promise<{ id: string; card: Locator }> {
  const picked = await onScreen(page.locator(`${SCENE} [data-itemid^="it-4-col-1-"]`), { inset: { top: 180, bottom: 140 } });
  const id = (await picked.getAttribute('data-itemid'))!;
  return { id, card: page.locator(`${SCENE} [data-itemid="${id}"]`) };
}

test.describe('Eingaben sichern beim Verlassen (Web)', { tag: ['@desktop', '@board', '@details'] }, () => {
  test('Titel im Kasterl: ein verborgener Tab sichert ihn, das Feld bleibt offen mit dem Getippten', async ({ page }) => {
    await gotoReady(page, '/');
    const { id, card } = await seedCard(page);
    const title = (await card.getAttribute('aria-label'))!.split(',')[0];
    await card.click();
    const field = page.getByRole('textbox', { name: 'Titel bearbeiten' });
    await expect(field).toBeFocused();
    await page.keyboard.type(' gesichert');
    expect((await storedItem(page, id))?.title).toBe(title);
    await hideAndShowTab(page);
    await expect.poll(async () => (await storedItem(page, id))?.title).toBe(`${title} gesichert`);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(`${title} gesichert`);
    // writing goes on and Enter saves the rest
    await page.keyboard.type(' weiter');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await storedItem(page, id))?.title).toBe(`${title} gesichert weiter`);
  });

  test('Kurznotiz in den Details: Schließen des Tabs (pagehide) sichert sie, das Feld bleibt offen', async ({ page }) => {
    await gotoReady(page, '/');
    const { id, card } = await seedCard(page);
    await card.click();
    const panel = page.locator('[data-panel="details"]');
    await expect(panel).toBeVisible();
    await panel.getByLabel('Kurznotiz bearbeiten').click();
    const note = panel.getByRole('textbox', { name: 'Kurznotiz' });
    await expect(note).toBeFocused();
    await note.fill('Notiz vor dem Schließen');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })));
    await expect.poll(async () => (await storedItem(page, id))?.note).toBe('Notiz vor dem Schließen');
    await expect(note).toBeFocused();
    await expect(note).toHaveValue('Notiz vor dem Schließen');
  });
});

test.describe('Schreibfehler: Hinweis „Nicht gespeichert“ mit „Erneut versuchen“', { tag: ['@desktop', '@ipad', '@mobile', '@board'] }, () => {
  test('die Datenbank lehnt ab: der Hinweis bleibt stehen, „Erneut versuchen“ speichert', async ({ page }, testInfo) => {
    await gotoReady(page, '/');
    const box = await onScreen(page.locator(`${SCENE} [data-checkfor^="it-"][role="checkbox"][aria-checked="false"]`), { inset: { top: 200, bottom: 220 } });
    const id = (await box.getAttribute('data-checkfor'))!;
    // the database refuses every write of an item from now on
    await page.evaluate(() => {
      const proto = IDBObjectStore.prototype as unknown as { put: (...a: unknown[]) => IDBRequest; __put?: (...a: unknown[]) => IDBRequest };
      proto.__put = proto.put;
      proto.put = function (this: IDBObjectStore, ...a: unknown[]) {
        if (this.name === 'items') throw new DOMException('Speicher voll', 'QuotaExceededError');
        return proto.__put!.apply(this, a);
      };
    });
    if (testInfo.project.use.hasTouch) await box.tap();
    else await box.click();
    const hint = page.getByRole('alert').filter({ hasText: UNSAVED_TEXT });
    await expect(hint).toBeVisible();
    const retry = hint.getByRole('button', { name: UNSAVED_RETRY });
    await expect(retry).toBeVisible();
    // the change stays on screen, the database has the old state
    await expect(page.locator(`${SCENE} [data-checkfor="${id}"][role="checkbox"]`).first()).toHaveAttribute('aria-checked', 'true');
    expect((await storedItem(page, id))?.doneAt).toBeUndefined();
    // readable at the touch, the button a full target
    if (testInfo.project.use.hasTouch) {
      await expectLesbar(hint.getByText(UNSAVED_TEXT, { exact: true }));
      await expectTouchZiel(retry);
    }
    // (sticky past the toast's 5 s: tests/components/unsavedHint.test.tsx with fake timers – no fixed wait here, L-42)
    // the database writes again: the button saves the change
    await page.evaluate(() => {
      const proto = IDBObjectStore.prototype as unknown as { put: unknown; __put?: unknown };
      proto.put = proto.__put;
    });
    if (testInfo.project.use.hasTouch) await retry.tap();
    else await retry.click();
    await expect(page.getByRole('alert').filter({ hasText: 'Gespeichert' })).toBeVisible();
    await expect.poll(async () => typeof (await storedItem(page, id))?.doneAt).toBe('number');
  });
});

/** A context of its own with the test switch set before the app runs; collects the browser's errors. */
async function crashPage(browser: Browser, testInfo: TestInfo, route: string): Promise<{ page: Page; errors: string[]; close: () => Promise<void> }> {
  const use = testInfo.project.use;
  const context = await browser.newContext({ baseURL: use.baseURL, viewport: use.viewport, hasTouch: use.hasTouch, isMobile: use.isMobile, locale: 'de-AT', timezoneId: 'Europe/Vienna' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await context.addInitScript((r) => {
    (globalThis as Record<string, unknown>).__APP_ABSTURZ__ = r;
  }, route);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  return { page, errors, close: () => context.close() };
}

/** Errors other than the test's own crash (React reports a caught error with console.error). */
const foreign = (errors: string[]) => errors.filter((e) => !/Testabsturz|__APP_ABSTURZ__|The above error occurred/.test(e));

test.describe('Fehlerseite statt Absturz', { tag: ['@desktop', '@ipad', '@mobile', '@board', '@kalender'] }, () => {
  test('Kalender: ruhige Fehlerseite mit Kopfzeile, Fehlertext kopieren, „Neu laden“ zeichnet die Ansicht wieder', async ({ browser }, testInfo) => {
    const { page, errors, close } = await crashPage(browser, testInfo, 'kalender');
    try {
      await page.goto('/calendar');
      const heading = errorPage(page).getByRole('heading', { name: ERROR_TITLE });
      await expect(heading).toBeVisible({ timeout: 60_000 });
      // the topbar stays: the other views are one tap away
      await expect(kopfzeile(page)).toBeVisible();
      const reload = errorPage(page).getByRole('button', { name: 'Neu laden' });
      const copy = errorPage(page).getByRole('button', { name: 'Fehlertext kopieren' });
      await expect(errorPage(page).getByText(/Testabsturz: kalender/)).toBeVisible();
      // a tab needs no „Schließen“: its topbar is the way to the other views (R14-GF14-B2)
      await expect(errorPage(page).getByRole('button', { name: ERROR_CLOSE })).toHaveCount(0);
      if (testInfo.project.use.hasTouch) {
        await expectLesbar(heading);
        await expectLesbar(page.getByText(/^Gespeichertes bleibt erhalten/));
        await expectTouchZiel(reload);
        await expectTouchZiel(copy);
      }
      await copy.click();
      await expect(page.getByText('Fehlertext kopiert')).toBeVisible();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      expect(copied).toMatch(/^Error: Testabsturz: kalender/);
      expect(copied).toContain('Ansicht: Kalender');
      // the error is gone: „Neu laden“ draws the calendar itself
      await page.evaluate(() => {
        delete (globalThis as Record<string, unknown>).__APP_ABSTURZ__;
      });
      await reload.click();
      await expect(heading).toHaveCount(0);
      await expect(page.locator(`${SCENE}[data-view="calendar"]`)).toHaveCount(1);
      await expect(page.getByText(/KW \d+/).first()).toBeVisible();
      expect(foreign(errors)).toEqual([]);
    } finally {
      await close();
    }
  });

  // R14-GF14-B2: a full-screen route's error page leads back – before, „Neu laden“ only drew the same failing route again and Esc
  // did nothing (the address stayed on /settings)
  test('Einstellungen: „Schließen“ führt von der Fehlerseite zurück, mit der Maus auch Esc', async ({ browser }, testInfo) => {
    const { page, errors, close } = await crashPage(browser, testInfo, 'einstellungen');
    try {
      await page.goto('/settings');
      const heading = errorPage(page).getByRole('heading', { name: ERROR_TITLE });
      await expect(heading).toBeVisible({ timeout: 60_000 });
      const closeButton = errorPage(page).getByRole('button', { name: ERROR_CLOSE });
      await expect(closeButton).toBeVisible();
      if (testInfo.project.use.hasTouch) {
        await expectLesbar(heading);
        await expectTouchZiel(closeButton);
        await expectTouchZiel(errorPage(page).getByRole('button', { name: 'Neu laden' }));
        await expectTouchZiel(errorPage(page).getByRole('button', { name: 'Fehlertext kopieren' }));
        await closeButton.tap();
      } else await page.keyboard.press('Escape');
      // opened directly (no history): to the board
      await expect.poll(() => new URL(page.url()).pathname).toBe('/');
      await expect(heading).toHaveCount(0);
      await expect(kopfzeile(page)).toBeVisible();
      expect(foreign(errors)).toEqual([]);
    } finally {
      await close();
    }
  });
});

test.describe('Fehlerseite in jeder Ansicht und Vollbild-Route', { tag: ['@desktop', '@board'] }, () => {
  // R14-GF14-B2/B4: also a document and a picture; a full-screen route's „Schließen“ leads to `leavesTo` (opened directly)
  const ROUTES: { path: string; crash: string; topbar: boolean; leavesTo?: string }[] = [
    { path: '/', crash: 'wochenboard', topbar: true },
    { path: '/tagesplan', crash: 'tagesplan', topbar: true },
    { path: '/pinnwand', crash: 'pinnwand', topbar: true },
    { path: '/dateien', crash: 'editor', topbar: true },
    { path: '/settings', crash: 'einstellungen', topbar: false, leavesTo: '/' },
    { path: '/sync', crash: 'sync', topbar: false, leavesTo: '/' },
    { path: '/doc/lib-1', crash: 'dokument', topbar: false, leavesTo: '/' },
    { path: '/image/kein-bild', crash: 'bild', topbar: false, leavesTo: '/pinnwand' },
  ];
  for (const r of ROUTES) {
    test(`${r.path}: die Fehlerseite statt einer leeren Seite`, async ({ browser }, testInfo) => {
      const { page, errors, close } = await crashPage(browser, testInfo, r.crash);
      try {
        await page.goto(r.path);
        const heading = page.getByRole('heading', { name: ERROR_TITLE });
        await expect(heading).toBeVisible({ timeout: 60_000 });
        await expect(errorPage(page).getByText(new RegExp(`Testabsturz: ${r.crash}`))).toBeVisible();
        await expect(kopfzeile(page)).toHaveCount(r.topbar ? 1 : 0);
        const closeButton = errorPage(page).getByRole('button', { name: ERROR_CLOSE });
        await expect(closeButton).toHaveCount(r.leavesTo ? 1 : 0);
        if (r.leavesTo) {
          await closeButton.click();
          await expect.poll(() => new URL(page.url()).pathname).toBe(r.leavesTo);
          await expect(heading).toHaveCount(0);
        }
        expect(foreign(errors)).toEqual([]);
      } finally {
        await close();
      }
    });
  }
});
