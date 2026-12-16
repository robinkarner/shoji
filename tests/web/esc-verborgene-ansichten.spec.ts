// Esc of hidden views (PW-14, Paket r14-gl6 requirement 1, block C of SYNTHESE §5 in .werkstatt/n378-pinnwand/): an Esc layer of a
// view that is not shown takes no Esc of the shown one. The connect mode of the pinboard („Verbinden mit …“) must not swallow the
// Esc that closes the details in the board; the calendar's tray drawer must not swallow the Esc that lets go of a pinboard card.
// PW-14 was built in the Sammelrunde r14-gl5 of the Los (expected failures until then): an Esc layer stands only in the view shown,
// and leaving the pinboard ends its target mode.
// Console errors fail every case (fixtures.ts).

import type { Page } from '@playwright/test';

import { ansicht } from './ansicht';
import { boxOf, expect, openCanvasAt, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const NOTE = 'canvas-allgemein~doc~note-01';
const NOTE_2 = 'canvas-allgemein~doc~note-02';
const card = (page: Page, id: string) => page.locator(`${SCENE} [data-canvascard="${id}"]`);
const detailsOpen = (page: Page) => page.locator(`${SCENE} [data-panel="details"]`).filter({ visible: true });

async function choose(page: Page, id: string): Promise<void> {
  const b = await boxOf(card(page, id));
  await page.mouse.click(b.x + b.width / 2, b.y + Math.min(14, b.height / 2));
  await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
}

test.describe('Esc verborgener Ansichten (PW-14), Maus 1440', { tag: ['@desktop', '@pinnwand'] }, () => {
  test('the connect mode of the hidden pinboard does not swallow the board’s Esc: two Esc close the title and the details', async ({ page }) => {
    await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);
    await choose(page, NOTE);
    await page.locator(`${SCENE} [data-cardmenu="${NOTE}"]`).getByRole('button', { name: 'Kartenmenü' }).click();
    await page.getByRole('menuitem', { name: 'Verbinden mit …' }).filter({ visible: true }).first().click();
    await expect(page.locator('[data-connecthint]')).toBeVisible();
    await ansicht(page, 'Wochenboard');
    const item = page.locator(`${SCENE} [data-itemid][data-inline="1"]`).filter({ visible: true }).first();
    await item.click();
    await expect(detailsOpen(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
    await expect(detailsOpen(page), 'the second Esc closes the details').toHaveCount(0);
    // SYNTHESE block C: back in the pinboard the target mode is over (leaving the view ended it)
    await ansicht(page, 'Pinnwand');
    await expect(page.locator('[data-connecthint]')).toHaveCount(0);
  });
});

test.describe('Esc verborgener Ansichten (PW-14), Maus 1024 × 768', { tag: ['@desktop', '@pinnwand', '@kalender'] }, () => {
  test.use({ viewport: { width: 1024, height: 768 } });
  test('the open tray drawer of the hidden calendar does not swallow the pinboard’s Esc: Esc lets go of the chosen card', async ({ page }) => {
    await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);
    await ansicht(page, 'Kalender');
    await page.getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ }).filter({ visible: true }).first().click();
    await expect(page.locator(`${SCENE} [data-caldrawer="open"]`)).toBeVisible();
    await ansicht(page, 'Pinnwand');
    await choose(page, NOTE_2);
    await page.keyboard.press('Escape');
    await expect(card(page, NOTE_2), 'Esc lets go of the card').not.toHaveAttribute('data-chosen', '1');
  });
});
