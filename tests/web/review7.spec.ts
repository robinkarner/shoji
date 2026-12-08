// Befunde aus dem Review der Design-Runde 7 als Regressionstests: Löschen nur das sichtbare, fokussierte Element; Titel-
// Bearbeitung überlebt das Wegscrollen; Esc in Menüs schließt nicht den Inspector; Rechtsklick im Textfeld bleibt beim
// Browser (seit r12s/p10 nur außerhalb eines Elements – im Titelfeld des Kasterls öffnet er das Element-Menü, P10-B2);
// Zeitbereich-Kante folgt auch schnellen Zügen; Kalenderkopf passt am Tablet.

import type { Page } from '@playwright/test';

import { boxOf, centerOf, currentWeekButton, expect, expectAddress, gotoReady, mouseDrag, onScreen, SEED_ITEM, test } from './fixtures';

const closeButton = (page: Page) => page.getByRole('button', { name: /^(Zuklappen|Schließen)$/ });

test.describe('Review Runde 7', { tag: ['@desktop', '@board', '@details', '@kalender'] }, () => {
  test('Rücktaste nach Klick ins Leere löscht das ausgewählte Element nicht; Entf in den Einstellungen auch nicht', async ({ page }) => {
    await gotoReady(page, `/?item=${SEED_ITEM}`);
    await expect(closeButton(page)).toBeVisible();
    // Klick auf eine leere Stelle der Kopfzeile: Fokus auf body. R13-GK2-B2 b: the spot is reckoned from the bar's geometry – the
    // fixed point 700/30 lay on „Ansicht ▾“ once the brand got narrower (SN1), its menu opened and the test hung. The middle of
    // the widest run of the bar's row that belongs to no control.
    const free = await page.evaluate(() => {
      const bar = document.querySelector('[data-tabscene="active"] [role="toolbar"][aria-label="Kopfzeile"]')!.getBoundingClientRect();
      const y = bar.top + bar.height / 2;
      let best = { from: 0, to: -1 };
      let run: { from: number; to: number } | undefined;
      for (let x = 4; x < innerWidth - 4; x += 4) {
        const el = document.elementFromPoint(x, y);
        const idle = !!el && !el.closest('button, [role="button"], [role="tab"], [role="menuitem"], a[href], input, textarea, [data-segmented], [data-overlay], [data-panel]');
        if (idle) {
          run = run ? { from: run.from, to: x } : { from: x, to: x };
          if (run.to - run.from > best.to - best.from) best = run;
        } else run = undefined;
      }
      return best.to - best.from >= 24 ? { x: (best.from + best.to) / 2, y } : null;
    });
    expect(free, 'the top bar has a free spot at least 24 px wide').not.toBeNull();
    await page.mouse.click(free!.x, free!.y);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Delete');
    await page.waitForTimeout(300);
    // gelöscht schlösse den Inspector (Auswahl weg) und zeigte den Toast „Element gelöscht“
    await expect(closeButton(page)).toBeVisible();
    await expect(page.getByText('Element gelöscht', { exact: true })).toHaveCount(0);
    // Einstellungen mit stehender Auswahl
    await page.getByRole('button', { name: /^Konto und Einstellungen/ }).click();
    await page.getByRole('menuitem', { name: 'Einstellungen' }).click();
    await expectAddress(page, '/settings');
    await page.mouse.click(10, 400);
    await page.keyboard.press('Delete');
    await page.waitForTimeout(300);
    await expect(page.getByText('Element gelöscht', { exact: true })).toHaveCount(0);
  });

  test('Titel-Bearbeitung: Wegscrollen speichert die Eingabe, der Editor öffnet nicht wieder', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.locator('[data-itemid^="it-4-col-1-"]'), { inset: { top: 200, bottom: 140 } });
    const id = (await card.getAttribute('data-itemid'))!;
    const title = (await card.getAttribute('aria-label'))!.split(',')[0];
    // r12s/p10 (Robin N024): one click opens the title with the caret at the end (a double click marks the word under the pointer)
    await card.click();
    await expect(page.getByRole('textbox', { name: 'Titel bearbeiten' })).toBeFocused();
    await page.keyboard.type(' XYZ');
    await page.mouse.move(700, 500);
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 400); // Zeile verlässt das Fenster und wird abgebaut
    await page.waitForTimeout(400);
    // r12s/p06: „Aktuelle KW“ in der Ecke des Boards statt „Heute“ in der Kopfzeile
    await currentWeekButton(page).click();
    await page.waitForTimeout(600);
    await expect(page.getByRole('textbox', { name: 'Titel bearbeiten' })).toHaveCount(0);
    await expect(page.locator(`[data-itemid="${id}"]`)).toHaveAttribute('aria-label', new RegExp(`^${title} XYZ,`));
  });

  test('Esc im Element-Menü schließt nur das Menü – Auswahl und Inspector bleiben', async ({ page }) => {
    await gotoReady(page, `/?item=${SEED_ITEM}`);
    await expect(closeButton(page)).toBeVisible();
    const other = await onScreen(page.locator(`[data-itemid]:not([data-itemid="${SEED_ITEM}"])`), { inset: { top: 200, bottom: 140 } });
    await other.click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Löschen' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menuitem', { name: 'Löschen' })).toHaveCount(0);
    await expectAddress(page, `/?item=${SEED_ITEM}`);
    await expect(closeButton(page)).toBeVisible();
  });

  // r12s/p10 (P10-B2): the title field IN a card counts as the card – since one click opens it, it fills the title row of every
  // selected card, and a right click there opens the element menu (r12-p10.spec). The rule of this review stays for the text
  // fields outside an element: the details' title keeps the browser's menu (copy, paste).
  test('Rechtsklick im Titel-Textfeld der Details öffnet kein Element-Menü – das Browser-Menü bleibt', async ({ page }) => {
    await gotoReady(page, `/?item=${SEED_ITEM}`);
    await page.locator('[data-panel="details"] [aria-label^="Titel ändern"]').click();
    const input = page.locator('[data-panel="details"] textarea[aria-label="Titel"]');
    await expect(input).toBeFocused();
    await page.evaluate(() => {
      const w = window as unknown as { __ctx: boolean[] };
      w.__ctx = [];
      window.addEventListener('contextmenu', (e) => w.__ctx.push(e.defaultPrevented));
    });
    await input.click({ button: 'right' });
    await page.waitForTimeout(200);
    await expect(page.getByRole('menuitem', { name: 'Löschen' })).toHaveCount(0);
    await expect(input).toBeFocused();
    // nobody prevented the browser's own menu
    expect(await page.evaluate(() => (window as unknown as { __ctx: boolean[] }).__ctx)).toEqual([false]);
    await page.keyboard.press('Escape');
  });

  test('Zeitbereich-Kante: ein schneller Zug mit wenigen Mausereignissen landet wie ein langsamer', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const label = page.locator('[aria-label^="Vormittag, "][aria-label$=" – bearbeiten"]');
    const edge = await boxOf(page.getByLabel('Beginn von Vormittag ziehen'));
    const from = { x: edge.x + edge.width - 10, y: edge.y + edge.height / 2 };
    await mouseDrag(page, from, { x: from.x, y: from.y + 60 }, { steps: 20 });
    const slow = (await label.getAttribute('aria-label'))!;
    expect(slow).not.toBe('Vormittag, 08:00–12:00 – bearbeiten');
    await page.keyboard.press('Control+z');
    await expect(page.getByRole('alert')).toContainText('Rückgängig: Beginn des Zeitbereichs geändert');
    await expect(label).toHaveAttribute('aria-label', 'Vormittag, 08:00–12:00 – bearbeiten');
    await mouseDrag(page, from, { x: from.x, y: from.y + 60 }, { steps: 4 });
    await expect(label).toHaveAttribute('aria-label', slow);
  });

  for (const width of [768, 820, 900, 1024, 1100]) {
    test(`Kalenderkopf passt bei ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await gotoReady(page, '/calendar');
      const right = await page.evaluate(() => {
        const head = [...document.querySelectorAll('[role=button]')].filter((e) => /^(Zeitbereiche|Stunden|Zeitbereiche anzeigen|Stunden anzeigen|Zeitbereiche bearbeiten|Woche)$/.test(e.getAttribute('aria-label') || (e as HTMLElement).innerText.trim()));
        return Math.max(...head.map((e) => e.getBoundingClientRect().right));
      });
      expect(right).toBeLessThanOrEqual(width);
      // KW-Titel ist da und nicht abgeschnitten
      const kw = page.getByText('KW 41', { exact: true }).first();
      const box = await kw.boundingBox();
      expect(box!.x + box!.width).toBeLessThan(width);
      void centerOf;
    });
  }
});
