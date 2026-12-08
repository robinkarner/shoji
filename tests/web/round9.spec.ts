// Design-Runde 9: Spalten per Doppelklick bzw. über das Spalten-Menü direkt im Kopf umbenennen; iPad-Breiten (hoch und quer).

import type { Page } from '@playwright/test';

import { ansicht } from './ansicht';
import { columnHeader, expect, gotoReady, onScreen, test } from './fixtures';

const renameInput = (page: Page) => page.getByRole('textbox', { name: /umbenennen$/ });

test.describe('Spalten umbenennen', { tag: ['@desktop', '@spalten', '@board'] }, () => {
  test('Doppelklick auf den Kopf: Name direkt bearbeiten, Enter speichert, Esc verwirft', { tag: '@smoke' }, async ({ page }) => {
    await gotoReady(page, '/');
    await columnHeader(page, 'Medizin').dblclick({ position: { x: 60, y: 20 } });
    await expect(renameInput(page)).toBeFocused();
    await expect(renameInput(page)).toHaveValue('Medizin');
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Gesundheit');
    await page.keyboard.press('Enter');
    await expect(renameInput(page)).toHaveCount(0);
    await expect(columnHeader(page, 'Gesundheit')).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('Spalte umbenannt: Gesundheit');

    await columnHeader(page, 'Gesundheit').dblclick({ position: { x: 60, y: 20 } });
    await page.keyboard.type(' verworfen');
    await page.keyboard.press('Escape');
    await expect(renameInput(page)).toHaveCount(0);
    await expect(columnHeader(page, 'Gesundheit')).toBeVisible();
  });

  test('Spalten-Menü „Umbenennen“ öffnet dieselbe Bearbeitung', async ({ page }) => {
    await gotoReady(page, '/');
    await columnHeader(page, 'Sport').click({ button: 'right', position: { x: 60, y: 20 } });
    await page.getByRole('menuitem', { name: 'Umbenennen' }).click();
    await expect(renameInput(page)).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Bewegung');
    // Wegklicken speichert: a press on the bar's tab of the shown view (before r14-gf7 the fixed point 700, 30 lay on it; since
    // the week board stands before the calendar there lies „Kalender“, and the click changed the view)
    await page.locator('[data-tabscene="active"]').getByRole('tab', { name: 'Wochenboard', exact: true }).first().click();
    await expect(renameInput(page)).toHaveCount(0);
    await expect(columnHeader(page, 'Bewegung')).toBeVisible();
  });
});

// iPad Air/Pro: 820 × 1180 hoch (Matrix, Details als Overlay – r12s/p10, vorher als Route), 1180 × 820 quer (Details als
// Overlay), 1366 × 1024 quer (Details in-flow) – mit Touch, wie am Gerät; die Details standen im Board von r13-g5 bis r13-kl1
// rechts (Robin N083/V408), seit r13-kl1 ohne eigene Wahl wieder links (N125 V481)
for (const vp of [
  { name: 'iPad hoch', width: 820, height: 1180 },
  { name: 'iPad quer', width: 1180, height: 820 },
  { name: 'iPad Pro quer', width: 1366, height: 1024 },
]) {
  test.describe(vp.name, { tag: ['@desktop', '@board', '@details'] }, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: true });

    test('Board zeigt die aktuelle Woche, Kopfzeile passt, Antippen öffnet die Details', async ({ page }) => {
      await gotoReady(page, '/');
      await expect(page.getByText('KW 41', { exact: true }).first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      const card = await onScreen(page.locator('[data-itemid]'), { inset: { top: 220, bottom: 160 } });
      await card.tap();
      // r12s/p10 (Anforderung 1a): from 768 px the details are a panel (on the board on the left by default, r13-kl1) – no route
      // at any of these sizes
      await expect(page).toHaveURL(/\/\?item=/);
      await expect(page.getByRole('button', { name: /^(Zuklappen|Schließen)$/ })).toBeVisible();
    });
  });
}

test.describe('„+ Element“-Feld in jeder Zelle', { tag: ['@desktop', '@board'] }, () => {
  // Runde 11 (D17): der Klick öffnet den Titel im Kasterl (markiert), nicht die Details
  test('jede Spalte der aktuellen Woche hat unten ein Anlege-Feld; Klick legt dort an und öffnet den Titel', async ({ page }) => {
    await gotoReady(page, '/');
    // r14-al1 (R14-AL1-B3, L-78 with N283): a cell's button is named with its column and week – „Aufgabe in Sport, KW 48 anlegen“
    const fields = page.getByRole('button', { name: /^Aufgabe in .+, KW \d+ anlegen$/ });
    // mindestens eine Zeile mit allen vier Spalten montiert
    await expect.poll(async () => fields.count()).toBeGreaterThanOrEqual(4);
    const field = await onScreen(fields, { inset: { top: 200, bottom: 120 } });
    const box = await field.boundingBox();
    expect(box!.height).toBeLessThanOrEqual(30);
    await field.click();
    await expect(page.getByRole('textbox', { name: 'Titel bearbeiten' })).toBeFocused();
    await expect(page.locator('[aria-label^="Neue Aufgabe"]').first()).toBeAttached();
  });

  test('Ansichtswechsel nimmt die Details nicht mit; ohne Auswahl keine Leiste', async ({ page }) => {
    await gotoReady(page, '/');
    await expect(page.getByRole('button', { name: /^(Zuklappen|Schließen)$/ })).toHaveCount(0);
    const card = await onScreen(page.locator('[data-itemid]'), { inset: { top: 220, bottom: 160 } });
    await card.click();
    await expect(page.getByRole('button', { name: /^(Zuklappen|Schließen)$/ })).toBeVisible();
    await ansicht(page, 'Kalender');
    // r13-gk5 (SPEZ-N195 §5.2): the bar's head „Ablage · n offen“ (überholt: the eyebrow „ABLAGE“). r14-sl1 (E17 d, L-78): beside
    // the stage switch in the narrow bar (248 px) „Ablage · n“ – the word „offen“ only where it stands whole
    await expect(page.locator('[data-calsidehead]').getByText(/^Ablage · \d+( offen)?$/)).toBeVisible();
    await expect(page.getByRole('button', { name: /^(Zuklappen|Schließen)$/ })).toHaveCount(0);
    // r12fs/fs5 (Robin N056 point 2): back on the board its panel stands open with the same card – each view keeps its own state
    const id = await card.getAttribute('data-itemid');
    await ansicht(page, 'Wochenboard');
    await expect(page.getByRole('button', { name: /^(Zuklappen|Schließen)$/ })).toBeVisible();
    await expect(page.locator(`[data-tabscene="active"] [data-panel="details"][data-detailsitem="${id}"]`)).toHaveCount(1);
  });
});
