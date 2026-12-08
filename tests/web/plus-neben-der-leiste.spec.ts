// Nachbesserung r14-gf7 (Gestaltungsprüfung R14-GF7-G2, Kriterium G2 „Kanten fluchten; eine Ecke für alle Ansichten“; Robin N215-6
// „schön unten perfekt in der Ecke, bei jedem Format“): mit den echten Bildlaufleisten des Browsers (Windows, Linux: eine 10-px-Spur
// in der Bildlauffläche; L-94 – plus-in-der-ecke.spec.ts läuft mit Playwrights versteckten Leisten) steht das schwebende Paar in
// Wochenboard und Kalender an derselben Stelle, 16 px neben der Leiste, und neben den offenen Details 16 px von deren Kante – die
// Leiste liegt dort unter den Details und zählt nicht noch einmal. Vorher: das Wochenboard 31 px vom Rand (es hatte beim ersten
// Bild Windows' 15-px-Leiste gemessen, bevor die Regel der dünnen Leisten in der Seite stand), der Kalender 26, das Handy-Board 16;
// neben den Details 26 bzw. 31 px.

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, SEED_ITEM, test } from './fixtures';
import { boardPanelRight } from './leisteSeite';

// Chrome with its scroll bars (L-94); the cloud's own Chromium stays (playwright.config.ts PW_CHROMIUM). A launch option forces its
// own worker, so only at the top of a file (Playwright)
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'], ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}) } });

const SCENE = '[data-tabscene="active"]';
/** Material's margin of the floating button (core/layout/fabCorner FAB_MARGIN). */
const MARGIN = 16;

const fabTask = (page: Page): Locator => page.locator(`${SCENE} [data-createfab="task"] [role="button"]`);

/**
 * The bar's lane of a scroll area in this browser (a probe with `data-scrollarea` that always scrolls: 10 px with classic bars, 0
 * where they float) and the „+“'s distance from the window's right edge, read until it stands.
 */
async function cornerBesideBar(page: Page, what: string): Promise<{ bar: number; right: number }> {
  await expect(fabTask(page), `${what}: das „+“`).toBeVisible();
  let last = -1;
  await expect
    .poll(
      async () => {
        const b = await boxOf(fabTask(page));
        const r = Math.round((page.viewportSize()!.width - (b.x + b.width)) * 2) / 2;
        const same = r === last;
        last = r;
        return same;
      },
      { message: `${what}: das „+“ steht still` },
    )
    .toBe(true);
  const bar = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.setAttribute('data-scrollarea', '1');
    probe.style.cssText = 'position:absolute;top:-300px;left:-300px;width:200px;height:200px;overflow:scroll;visibility:hidden';
    document.body.appendChild(probe);
    const w = probe.offsetWidth - probe.clientWidth;
    probe.remove();
    return w;
  });
  return { bar, right: last };
}

/**
 * Beside the open details overlay: the „+“'s right edge 16 px from the overlay's left edge. r14-sl1 (E19): the board's details stand
 * beside it (the hull, `bar` = the board's scroll bar between them) – there the „+“ stands 16 px beside the board's bar, as without
 * details at the window edge.
 */
async function expectBesideDetails(page: Page, what: string, beside?: { bar: number }): Promise<void> {
  const panel = beside ? page.locator(`${SCENE} [data-side="details"]`) : page.locator(`${SCENE} [data-overlay="details"]`);
  if (beside) await expect(panel, `${what}: die Details neben dem Board`).toHaveAttribute('data-sidestate', 'open');
  else await expect(panel, `${what}: die Details als Overlay`).toHaveAttribute('data-overlaystate', 'open');
  const want = MARGIN + (beside?.bar ?? 0);
  await expect
    .poll(
      async () => {
        const o = await boxOf(panel);
        const t = await boxOf(fabTask(page));
        return Math.round((o.x - (t.x + t.width)) * 2) / 2;
      },
      { message: `${what}: das „+“ ${want} px von der Kante der Details` },
    )
    .toBe(want);
}

test.describe('iPad (Touch) mit echten Bildlaufleisten', { tag: ['@ipad', '@kalender'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

  test('1180: das „+“ 16 px neben der Leiste in Wochenboard und Kalender; neben den Details (1180 Wochenboard, 820 Kalender) 16 px von deren Kante', async ({ page }) => {
    await boardPanelRight(page);
    await gotoReady(page, '/');
    const board = await cornerBesideBar(page, 'Wochenboard 1180');
    expect(board.right, 'Wochenboard 1180: 16 px neben der Leiste').toBe(MARGIN + board.bar);
    await page.getByRole('tab', { name: 'Kalender', exact: true }).tap();
    await expect(page.locator(`${SCENE}[data-view="calendar"]`)).toHaveCount(1);
    const cal = await cornerBesideBar(page, 'Kalender 1180');
    expect(cal.right, 'Kalender 1180: an derselben Stelle wie im Wochenboard').toBe(board.right);
    await gotoReady(page, `/?item=${SEED_ITEM}`);
    // r14-sl1 (E19, L-78): the board's details beside it – the „+“ 16 px beside the board's bar (überholt: 16 px from an overlay)
    await expectBesideDetails(page, 'Wochenboard 1180 mit Details', { bar: board.bar });
    await page.setViewportSize({ width: 820, height: 1180 });
    await gotoReady(page, `/calendar?item=${SEED_ITEM}`);
    await expectBesideDetails(page, 'Kalender 820 mit Details');
  });
});

test.describe('600 px mit der Maus und echten Bildlaufleisten', { tag: ['@desktop', '@kalender'] }, () => {
  test.use({ viewport: { width: 600, height: 900 } });

  test('600: das „+“ am Handy-Board und im Kalender an derselben Stelle, 16 px neben der Leiste', async ({ page }) => {
    await gotoReady(page, '/');
    const board = await cornerBesideBar(page, 'Wochenboard 600');
    expect(board.right, 'Wochenboard 600: 16 px neben der Leiste').toBe(MARGIN + board.bar);
    await gotoReady(page, '/calendar');
    const cal = await cornerBesideBar(page, 'Kalender 600');
    expect(cal.right, 'Kalender 600: an derselben Stelle wie am Handy-Board').toBe(board.right);
  });
});
