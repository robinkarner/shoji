// Design-Runde 8: Element-Details links am Wochenboard (seit Runde 9 nur mit Auswahl, weich und ohne Lese-Sprung),
// Ablage im Kalender gleitet auf und zu und bleibt danach Drop-Ziel, Reiter-Trenner, neue Standard-Kategorien.
// r13-g5 (Robin N083 V389 „element seitenmenü … bitte rechts“, N095 V408): die Element-Details standen im Board rechts.
// r13-kl1 (Robin N125 V481 „standard positionierung detailansicht wochenboard bitte schon noch links“): ohne eigene Wahl stehen sie
// wieder links – die Spalten rücken nach rechts, die letzte bleibt im Fenster; rechts als Wahl prüft r13-g5.spec.ts.

import type { Page } from '@playwright/test';

import { boxOf, centerOf, columnHeader, expect, gotoReady, mouseDrag, onScreen, SEED_COLUMNS, test } from './fixtures';

const closeButton = (page: Page) => page.getByRole('button', { name: /^(Zuklappen|Schließen)$/ });

/** Oberste sichtbare Wochenbeschriftung im Board (Text und Lage). */
function topWeek(page: Page) {
  return page.evaluate(() => {
    const labels = [...document.querySelectorAll('div')]
      .filter((e) => /^KW \d+$/.test(e.textContent?.trim() ?? '') && e.children.length === 0)
      .map((e) => ({ text: e.textContent!.trim(), y: Math.round(e.getBoundingClientRect().top) }))
      .filter((x) => x.y > 100)
      .sort((a, b) => a.y - b.y);
    return labels[0];
  });
}

test.describe('Wochenboard: Element-Details links (Standard seit r13-kl1)', { tag: ['@desktop', '@board', '@details'] }, () => {
  test('ohne Auswahl keine Leiste (Runde 9); Auswahl klappt die Leiste links auf, die Spalten rücken nach rechts; Schließen klappt ganz zu', async ({ page }) => {
    await gotoReady(page, '/');
    await expect(page.getByRole('button', { name: /^Element-Details/ })).toHaveCount(0);
    // ohne Leiste beginnt das Board am linken Rand (KW-Spalte 88 px)
    expect((await boxOf(columnHeader(page, SEED_COLUMNS[0]))).x).toBeLessThan(110);
    const headBefore = await boxOf(columnHeader(page, SEED_COLUMNS[0]));
    const lastName = SEED_COLUMNS[SEED_COLUMNS.length - 1];
    const lastBefore = await boxOf(columnHeader(page, lastName));

    const card = await onScreen(page.locator('[data-itemid^="it-4-col-1-"]'), { inset: { top: 200, bottom: 140 } });
    await card.click();
    await expect(closeButton(page)).toBeVisible();
    const close = await boxOf(closeButton(page));
    expect(close.x, 'Leiste steht links').toBeLessThan(560);
    await expect.poll(async () => (await boxOf(columnHeader(page, SEED_COLUMNS[0]))).x).toBeGreaterThan(headBefore.x + 200);
    // the last column stays in the window: the columns narrow, nothing slides beyond the right edge
    await expect.poll(async () => { const b = await boxOf(columnHeader(page, lastName)); return Math.round(b.x + b.width); }).toBeLessThanOrEqual(Math.round(lastBefore.x + lastBefore.width) + 1);

    // r12s/p10 (Robin N024): the click also opened the title in the card – the first Esc ends that edit, the second clears the
    // selection (wie „Schließen“, r12s/p08)
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(closeButton(page)).toHaveCount(0);
    await expect.poll(async () => (await boxOf(columnHeader(page, SEED_COLUMNS[0]))).x).toBeLessThan(headBefore.x + 2);
    await expect.poll(async () => { const b = await boxOf(columnHeader(page, lastName)); return Math.round(b.x + b.width); }).toBe(Math.round(lastBefore.x + lastBefore.width));
  });

  test('Öffnen und Schließen der Leiste halten die oberste sichtbare Woche an ihrem Platz', async ({ page }) => {
    await gotoReady(page, '/');
    await page.mouse.move(800, 500);
    for (let i = 0; i < 3; i++) {
      await page.mouse.wheel(0, 150);
      await page.waitForTimeout(80);
    }
    await page.waitForTimeout(600);
    const before = await topWeek(page);
    const card = await onScreen(page.locator('[data-itemid]'), { inset: { top: 250, bottom: 140 } });
    await card.click();
    await expect(closeButton(page)).toBeVisible();
    await page.waitForTimeout(900);
    const open = await topWeek(page);
    expect(open.text).toBe(before.text);
    expect(Math.abs(open.y - before.y)).toBeLessThanOrEqual(12);
  });

  test('Standard: vier Kategorien mit „Freunde und Unternehmungen“', async ({ page }) => {
    await gotoReady(page, '/');
    for (const name of ['Interessen/Projekte', 'Medizin', 'Sport', 'Freunde und Unternehmungen']) await expect(columnHeader(page, name)).toBeVisible();
    await expect(page.locator('[aria-label^="Spalte Freizeitgestaltung,"]')).toHaveCount(0);
    await expect(page.locator('[aria-label^="Spalte Haushalt,"]')).toHaveCount(0);
  });
});

test.describe('Kalender: Ablage gleitet auf und zu', { tag: ['@desktop', '@kalender'] }, () => {
  test('nach Zu- und Aufklappen landet ein Ablage-Chip weiter im Vormittag (Geometrie nach dem Gleiten neu gemessen)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await page.getByRole('button', { name: 'Ablage einklappen' }).click();
    await expect(page.getByRole('button', { name: 'Ablage ausklappen' })).toBeVisible();
    await page.getByRole('button', { name: 'Ablage ausklappen' }).click();
    await page.waitForTimeout(700);
    const chip = page.locator('[aria-label$=", Ablage"]').first();
    const title = (await chip.getAttribute('aria-label'))!.replace(/, Ablage$/, '');
    const band = await boxOf(page.locator('[aria-label="Vormittag, 08:00–12:00 – bearbeiten"]'));
    const day = await boxOf(page.locator('[aria-label="Mo 5"]'));
    await mouseDrag(page, await centerOf(chip), { x: day.x + day.width / 2, y: band.y + band.height / 2 });
    await expect(page.getByRole('alert')).toContainText('In Zeitbereich gelegt');
    await expect(page.locator(`[aria-label^="${title}, "]:not([aria-label$=", Ablage"])`).first()).toBeVisible();
  });
});
