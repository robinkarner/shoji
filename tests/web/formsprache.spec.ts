// Form language B „Maßvoll“ in the browser (r14-fm2, Auftrag runde14-1.1-marke-2 Paket FM2 requirement 10 c; Robin N309: „maßvoll
// aber denken wo überalle zu ändern vorsicht.“; .werkstatt/varianten-formsprache/DURCHSICHT.md §3 and §7 „Kommt dazu“ 3): three
// corners the rule decides against the first drafts, measured where they show (demo data, as the picture sheet):
// - the ring round a chosen place in the calendar is 6 – a block (6) comes into being there (Widerspruch 2; before 8);
// - the chosen row of the file list is 4 – a row with its own frame, no element (Widerspruch 1; before 8);
// - ✓ in the name field of a new category is 2 – a button in a field, 2 px from its edge (neu gefunden; before 4).

import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { demoMarker, detailsPanel, openRow, STATES, stepsFor, type ViewKey } from './gestaltungZustaende';

const SCENE = '[data-tabscene="active"]';

/** Opens the picture sheet's state `state` of `view` with the mouse (demo data) and runs its steps. */
async function reach(page: Page, view: string, state: string): Promise<void> {
  const row = STATES.find((r) => r.view === (view as ViewKey) && r.state === state);
  expect(row, `${view} ${state} in gestaltungZustaende`).toBeDefined();
  await demoMarker(page);
  await openRow(page, row!);
  for (const step of stepsFor(row!, 'maus')) await step.run({ page, device: 'maus' });
}

const corner = (el: Element | null | undefined): string => (el ? getComputedStyle(el).borderTopLeftRadius : '');

test.describe('formsprache · Ecken nach der Regel (Maus 1440)', { tag: ['@desktop', '@kalender', '@dokument', '@details'] }, () => {
  test('the ring round a chosen place in the calendar is 6 (the block that comes into being there)', async ({ page }) => {
    await reach(page, 'kalender', 'Zfl');
    const ring = page.locator(`${SCENE} [data-createring]`).first();
    await expect(ring).toBeVisible();
    expect(await ring.evaluate(corner)).toBe('6px');
  });

  test('the chosen row of the file list is 4 (a row with its own frame, no element)', async ({ page }) => {
    await reach(page, 'dateien', 'Z2');
    const chosen = page.locator(`${SCENE} [data-docrow][data-selected="1"] [aria-current="true"]`).first();
    await expect(chosen).toBeVisible();
    expect(await chosen.evaluate(corner)).toBe('4px');
  });

  test('✓ in the name field of a new category is 2 (a button in a field with 4, 2 px from its edge)', async ({ page }) => {
    await reach(page, 'wochenboard', 'Z2');
    const panel = detailsPanel(page);
    await expect(panel).toBeVisible();
    await panel.getByRole('group', { name: 'Kategorie', exact: true }).getByRole('button', { name: /^Neue Kategorie( –|$)/ }).click();
    const check = page.getByRole('button', { name: 'Kategorie anlegen und wählen' }).filter({ visible: true }).first();
    await expect(check).toBeVisible();
    const corners = await check.evaluate((b) => [b, b.firstElementChild].map((e) => (e ? getComputedStyle(e).borderTopLeftRadius : '')));
    expect(corners, 'the button and its face').toEqual(['2px', '2px']);
    await page.keyboard.press('Escape');
  });
});
