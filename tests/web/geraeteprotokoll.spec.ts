// Geräteprotokoll in den Einstellungen (Paket r14-gl5, Auftrag runde14-1.1-grundlagen Paket GL5 Anf. 5; G-E13, Robin bestätigt:
// offen): ganz unten in den Einstellungen der Schalter „Protokoll für die Fehlersuche“ (nur im Speicher, bis zum Neustart, ohne
// Titel) und, wenn er an ist, „Protokoll kopieren“. Here: the new rows are readable (expectLesbar) and big enough to tap
// (expectTouchZiel) at the iPad upright (820) and the phone (390); switched on, a view switch writes entries and „Protokoll kopieren“
// puts the text in the clipboard („Kopiert“) – without a title of the demo data.

import type { Page } from '@playwright/test';

import { ansicht } from './ansicht';
import { expect, gotoReady, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const LABEL = 'Protokoll für die Fehlersuche';

const schalter = (page: Page, wert: 'Aus' | 'An') => page.getByRole('button', { name: `${LABEL}: ${wert}`, exact: true }).first();

async function zumProtokoll(page: Page): Promise<void> {
  await gotoReady(page, '/settings');
  await schalter(page, 'An').scrollIntoViewIfNeeded();
  await expect(page.getByText(/^fehlersuche$/i).first()).toBeVisible();
}

for (const vp of [
  { name: 'iPad hoch 820', width: 820, height: 1180, tag: '@ipad' },
  { name: 'Handy 390', width: 390, height: 844, tag: '@mobile' },
] as const) {
  test.describe(`Geräteprotokoll in den Einstellungen am ${vp.name} (r14-gl5, Anf. 5)`, { tag: [vp.tag, '@einstellungen'] }, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, hasTouch: true });

    test('ganz unten: Schalter und Hinweis lesbar, Aus/An und „Protokoll kopieren“ mindestens 44 px', async ({ page }) => {
      await zumProtokoll(page);
      await expectLesbar(page.getByText(LABEL, { exact: true }).first(), { name: `${vp.width}: ${LABEL}` });
      await expectLesbar(page.getByText(/^Nur bis zum Neustart, ohne Titel/).first(), { name: `${vp.width}: Hinweis` });
      for (const wert of ['Aus', 'An'] as const) await expectTouchZiel(schalter(page, wert), 44, { name: `${vp.width}: ${wert}` });
      await expect(page.getByRole('button', { name: 'Protokoll kopieren' }), 'aus: kein Kopieren').toHaveCount(0);
      await schalter(page, 'An').tap();
      const kopieren = page.getByRole('button', { name: 'Protokoll kopieren', exact: true });
      await expect(kopieren).toBeVisible();
      await kopieren.scrollIntoViewIfNeeded();
      await expectTouchZiel(kopieren, 44, { name: `${vp.width}: Protokoll kopieren` });
      await expectLesbar(page.getByText('Was seit dem Einschalten aufgezeichnet wurde', { exact: true }).first(), { name: `${vp.width}: Hinweis Protokoll` });
      // nothing at the page's edge: the rows inside the viewport's width
      const rechts = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(rechts, 'nichts ragt über den Rand').toBeLessThanOrEqual(0);
      if (process.env.GL5_SHOTS) await page.screenshot({ path: `${process.env.GL5_SHOTS}/einstellungen-protokoll-${vp.width}.png` });
    });
  });
}

/** Opens the account menu's „Einstellungen“ from the shown view (within the app: the log's memory stays). */
async function einstellungenOeffnen(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Konto und Einstellungen/ }).click();
  await page.getByRole('menuitem', { name: 'Einstellungen' }).click();
  await schalter(page, 'An').scrollIntoViewIfNeeded();
}

test.describe('Geräteprotokoll: an, Ansicht wechseln, kopieren (r14-gl5, Anf. 5)', { tag: ['@desktop', '@einstellungen'] }, () => {
  test('an: ein Ansichtswechsel schreibt Einträge, „Protokoll kopieren“ legt den Text ohne Titel in die Zwischenablage', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await gotoReady(page, '/');
    const titel = (await page.locator('[data-tabscene="active"] [data-cardtitle]').first().innerText({ timeout: 3000 }).catch(() => '')).trim();
    await einstellungenOeffnen(page);
    await expect(schalter(page, 'Aus'), 'nach dem Start aus').toHaveAttribute('aria-pressed', 'true');
    await schalter(page, 'An').click();
    await page.keyboard.press('Escape');
    await ansicht(page, 'Kalender');
    await ansicht(page, 'Wochenboard');
    await einstellungenOeffnen(page);
    await expect(schalter(page, 'An'), 'bleibt an bis zum Neustart').toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Protokoll kopieren', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Kopiert', exact: true })).toBeVisible();
    const text = await page.evaluate(() => navigator.clipboard.readText());
    console.log('Protokoll', text.split('\n').slice(0, 8).join(' | '));
    expect(text).toContain('Protokoll für die Fehlersuche');
    expect(text).toMatch(/enterView/);
    expect(text).toMatch(/flow=ansicht/);
    if (titel.length > 3) expect(text, `kein Titel („${titel}“)`).not.toContain(titel);
  });
});
