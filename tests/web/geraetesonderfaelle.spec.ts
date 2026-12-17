// Gerätesonderfälle (N422; N415, N422
// Register
// docs/wissen/geraete-sonderfaelle.md, Kürzel GSF-nn). Chrome bildet nach, was sich nachbilden lässt:
// - der Abstand oben: Emulation.setSafeAreaInsetsOverride setzt env(safe-area-inset-top) (GSF-22), wie die Statusleiste es tut;
// - die Web-App auf dem Home-Bildschirm: Chrome 159 bildet display-mode über CDP nicht nach (setEmulatedMedia übergeht es
//   still, gemessen 2026-12-17), darum setzt ein Startskript, was iOS der Seite dort zeigt – matchMedia('(display-mode:
//   standalone)') trifft zu, navigator.standalone ist true.
// Den Weichzeichner selbst (GSF-04) zeichnet nur iOS; geprüft wird, dass in seiner Zone (Statusleiste + 40 px,
// HOME_SCREEN_TOP_RESERVE) nur ein einziger Ton liegt – der Ton der Kopfzeile – und die Kopfzeile erst darunter beginnt.
// Covered: iPad across light and upright dark (board, menu „Ansicht“), iPad settings dark (a page outside the views' shell),
// iPhone upright; counter-checks browser tab, other platform's installed app, PC tab and PC app.
// GSF-04/05: blur band at the top of a home-screen web app (iOS/iPadOS 27.0–27.2) · GSF-08 to GSF-11: the shell's settings.

import type { Page } from '@playwright/test';

import { HOME_SCREEN_TOP_RESERVE } from '../../src/core/layout/homeScreenTop';
import { colourDistance, pixelAt, pixelsOf, rgbOf } from './bildpunkte';
import { expect, gotoReady, test } from './fixtures';

/** Status bar of an iPad (24 pt; Robin's iPad Pro 13" has 32, GSF-01). */
const INSET_TOP = 24;

/** Sets the top inset as the status bar does (before the page loads: the safe-area library reads it at its start). */
async function statusBar(page: Page, top: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, topMax: top, bottom: 0, bottomMax: 0, left: 0, leftMax: 0, right: 0, rightMax: 0 } });
}

/** What the page sees in an installed app: display-mode standalone; `apple` adds navigator.standalone (iOS/iPadOS only). */
async function installedApp(page: Page, apple: boolean): Promise<void> {
  await page.addInitScript((isApple: boolean) => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = (query: string) => {
      const q = query.replace(/\s+/g, '');
      if (q === '(display-mode:standalone)') return original('all');
      if (q === '(display-mode:browser)') return original('not all');
      return original(query);
    };
    if (isApple) Object.defineProperty(Navigator.prototype, 'standalone', { configurable: true, get: () => true });
  }, apple);
}

const bar = (page: Page) => page.getByRole('toolbar', { name: 'Kopfzeile' }).first();

/** Top and bottom of the header and the top of its first content (the views' track with the chosen tab). */
async function header(page: Page): Promise<{ top: number; bottom: number; tabTop: number; tone: string }> {
  const b = (await bar(page).boundingBox())!;
  const tab = (await page.getByRole('tab', { name: 'Wochenboard' }).first().boundingBox())!;
  const tone = await bar(page).evaluate((el) => {
    // the bar's own tone: the first ancestor (or itself) with a background
    for (let e: Element | null = el; e; e = e.parentElement) {
      const c = getComputedStyle(e).backgroundColor;
      if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') return c;
    }
    return '';
  });
  return { top: Math.round(b.y), bottom: Math.round(b.y + b.height), tabTop: tab.y, tone };
}

/** Every pixel of the band above the header (full width) as far as it differs from the bar's tone (largest channel difference). */
async function bandDeviation(page: Page, height: number, tone: string): Promise<number> {
  const width = page.viewportSize()!.width;
  const png = await page.screenshot({ clip: { x: 0, y: 0, width, height } });
  const px = await pixelsOf(page, png);
  const want = rgbOf(tone);
  let max = 0;
  for (let y = 0; y < px.height; y++) for (let x = 0; x < px.width; x += 2) max = Math.max(max, colourDistance(pixelAt(px, x, y), want));
  return max;
}

for (const [name, viewport, scheme] of [
  ['quer, hell', { width: 1376, height: 1032 }, 'light'],
  ['hoch, dunkel', { width: 1032, height: 1376 }, 'dark'],
] as const) {
  test.describe(`Web-App auf dem Home-Bildschirm des iPad (GSF-04), ${name}`, { tag: ['@ipad', '@kopfzeile'] }, () => {
    test.use({ viewport, hasTouch: true, colorScheme: scheme });

    test('die Kopfzeile beginnt unter der Weichzeichner-Zone, darüber liegt nur ihr eigener Ton, das Menü „Ansicht“ folgt', async ({ page }) => {
      await statusBar(page, INSET_TOP);
      await installedApp(page, true);
      await gotoReady(page, '/');
      const h = await header(page);
      const zone = INSET_TOP + HOME_SCREEN_TOP_RESERVE;
      expect(h.top, 'Kopfzeile beginnt unter Statusleiste + Reserve').toBe(zone);
      expect(h.tabTop, 'kein Inhalt der Kopfzeile in der Zone').toBeGreaterThanOrEqual(zone);
      expect(await bandDeviation(page, zone, h.tone), 'die Zone über der Kopfzeile trägt nur den Ton der Kopfzeile (kein durchscheinender Streifen)').toBeLessThanOrEqual(2);
      // the menus that place themselves below the bar (safe.top + topbarHeight) read the same inset
      const button = page.locator('[data-viewmenu]').filter({ visible: true }).first();
      await button.tap();
      const menu = page.getByRole('menu', { name: 'Ansicht' }).filter({ visible: true }).first();
      await expect(menu).toBeVisible();
      expect((await menu.boundingBox())!.y, 'das Menü beginnt unter der Kopfzeile').toBeGreaterThanOrEqual(h.bottom);
    });
  });
}

test.describe('Web-App auf dem Home-Bildschirm des iPad (GSF-04), Einstellungen dunkel', { tag: ['@ipad', '@kopfzeile'] }, () => {
  test.use({ viewport: { width: 1376, height: 1032 }, hasTouch: true, colorScheme: 'dark' });

  test('eine Seite außerhalb der Hülle: ihr Kopf beginnt unter der Zone, darüber liegt nur der Ton des Kopfs', async ({ page }) => {
    await statusBar(page, INSET_TOP);
    await installedApp(page, true);
    await gotoReady(page, '/settings');
    const zone = INSET_TOP + HOME_SCREEN_TOP_RESERVE;
    const title = page.getByText('Einstellungen', { exact: true }).filter({ visible: true }).first();
    await expect(title).toBeVisible();
    const head = await title.evaluate((el) => {
      // the head: the first ancestor with a background
      for (let e: Element | null = el; e; e = e.parentElement) {
        const c = getComputedStyle(e).backgroundColor;
        if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') return { top: Math.round(e.getBoundingClientRect().top), tone: c };
      }
      return { top: -1, tone: '' };
    });
    expect(head.top, 'Kopf der Einstellungen beginnt unter Statusleiste + Reserve').toBe(zone);
    expect(await bandDeviation(page, zone, head.tone), 'die Zone über dem Kopf trägt nur seinen Ton (kein dunkler Streifen darüber)').toBeLessThanOrEqual(2);
  });
});

/** Status bar of an iPhone upright (iPhone 13 to 16: 47 pt; GSF-04 measured 47 and 62). */
const IPHONE_INSET_TOP = 47;

test.describe('Web-App auf dem Home-Bildschirm des iPhone (GSF-04), hoch, hell', { tag: ['@mobile', '@kopfzeile'] }, () => {
  test('die Kopfzeile des Handys beginnt unter der Weichzeichner-Zone, darüber liegt nur ihr eigener Ton', async ({ page }) => {
    await statusBar(page, IPHONE_INSET_TOP);
    await installedApp(page, true);
    await gotoReady(page, '/');
    // the phone mounts neighbouring pages beside the screen: the header on screen
    const h = await page.evaluate(() => {
      for (const el of document.querySelectorAll('[role="toolbar"][aria-label="Kopfzeile"]')) {
        const r = el.getBoundingClientRect();
        if (r.height > 0 && r.left >= 0 && r.left < innerWidth) return { top: Math.round(r.top), tone: getComputedStyle(el).backgroundColor };
      }
      return null;
    });
    expect(h, 'Kopfzeile auf dem Schirm').not.toBeNull();
    const zone = IPHONE_INSET_TOP + HOME_SCREEN_TOP_RESERVE;
    expect(h!.top, 'Kopfzeile beginnt unter Statusleiste + Reserve').toBe(zone);
    expect(await bandDeviation(page, zone, h!.tone), 'die Zone über der Kopfzeile trägt nur den Ton der Kopfzeile').toBeLessThanOrEqual(2);
  });
});

test.describe('Gegenproben: ohne Home-Bildschirm-Web-App bleibt der Abstand oben, wie er war', { tag: ['@ipad', '@kopfzeile'] }, () => {
  test.use({ viewport: { width: 1376, height: 1032 }, hasTouch: true, colorScheme: 'light' });

  test('Browser-Tab mit Abstand oben: die Kopfzeile beginnt am Abstand, der Streifen darüber im Grund der Seite', async ({ page }) => {
    await statusBar(page, INSET_TOP);
    await gotoReady(page, '/');
    expect((await header(page)).top).toBe(INSET_TOP);
  });

  test('installierte App einer anderen Plattform (standalone, kein Apple-Gerät): keine Reserve', async ({ page }) => {
    await statusBar(page, INSET_TOP);
    await installedApp(page, false);
    await gotoReady(page, '/');
    expect((await header(page)).top).toBe(INSET_TOP);
  });
});

test.describe('PC: Browser und installierte App ohne Abstand oben', { tag: ['@desktop', '@kopfzeile'] }, () => {
  test('Browser-Tab: die Kopfzeile beginnt ganz oben', async ({ page }) => {
    await gotoReady(page, '/');
    expect((await header(page)).top).toBe(0);
  });

  test('installierte App (standalone): die Kopfzeile beginnt ganz oben', async ({ page }) => {
    await installedApp(page, false);
    await gotoReady(page, '/');
    expect((await header(page)).top).toBe(0);
  });

  test('die ausgelieferte Seite trägt die Einstellungen der Web-App (GSF-08 bis GSF-11)', async ({ page }) => {
    const res = await page.request.get('/');
    expect(res.status()).toBe(200);
    const html = await res.text();
    const meta = (n: string) => html.match(new RegExp(`<meta\\s+name="${n}"\\s+content="([^"]*)"`))?.[1];
    expect(meta('viewport')).toMatch(/viewport-fit=cover/);
    expect(meta('apple-mobile-web-app-capable')).toBe('yes');
    expect(meta('mobile-web-app-capable')).toBe('yes');
    expect(meta('apple-mobile-web-app-status-bar-style'), 'mit „default“ entfällt die Reserve (Abstand 0); vorher Register GSF-09/GSF-11').toBe('black-translucent');
    const manifest = await page.request.get('/manifest.json');
    expect(((await manifest.json()) as { display: string }).display).toBe('standalone');
  });
});
