// The details over the boundary of the phone's operation (r14-fo, Auftrag runde14-1.0.2-teil-b Paket FO requirement 4 and 7 (d);
// E11, STAND AS-47 / R14-GF12-B6; Robin N222 „Funktionen überall gleich“): an element is chosen and its details are open, a title
// is begun – the window turns to the phone's operation (narrower than 768 px; 1440 → 600 with a mouse, the iPad's split screen
// 820 × 1180 → 590 × 820): the element's page opens as after a tap on the phone, with the begun title; back in the wide window the
// panel stands open with the same element and the title. Without a chosen element nothing opens.

import type { Page } from '@playwright/test';

import { expect, expectAddress, gotoReady, onScreen, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const DRAFT = ' Entwurf FO';

/** The item whose details show (in the flow, over the board or as the phone's page), else null. */
async function openItem(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const el = [...document.querySelectorAll<HTMLElement>('[data-panel="details"]')].find((e) => e.checkVisibility() && e.getBoundingClientRect().width > 0);
    return el?.getAttribute('data-detailsitem') ?? null;
  });
}

/** The text the shown details hold (their title among it). */
async function detailsText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = [...document.querySelectorAll<HTMLElement>('[data-panel="details"]')].find((e) => e.checkVisibility() && e.getBoundingClientRect().width > 0);
    if (!el) return '';
    const fields = [...el.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('textarea, input')].map((f) => f.value);
    return `${el.innerText}\n${fields.join('\n')}`;
  });
}

const touchProject = (): boolean => !!test.info().project.use.hasTouch;

/**
 * R14-FO-G4 (requirement 4 „Kein Entwurf geht verloren“, strongest reading: writing goes on): after the turn the begun title is
 * typed on in the page's title – the focus stands there – and no toast „Titel geändert“ came up (a turn of the window is no action
 * of the user's; before, at the desktop the card's field saved with that toast and it still stood over the board after the way back).
 */
async function expectWritingGoesOn(page: Page): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      return !!a && /TEXTAREA|INPUT/.test(a.tagName) && !!a.closest('[data-panel="details"]');
    }), { timeout: 10_000, message: 'the focus stands in the page`s title' })
    .toBe(true);
  await expect(page.getByText('Titel geändert', { exact: true }).filter({ visible: true }), 'no toast for a turn of the window').toHaveCount(0);
}

/** The board in the wide window: a card chosen (its details open), its title begun in the field the choice opened. */
async function chooseAndBeginTitle(page: Page, size: { width: number; height: number }): Promise<string> {
  await page.setViewportSize(size);
  await gotoReady(page, '/');
  // r14-sl1 (E19, L-78): the details open beside the board, no overlay covers a card any more – any card in view (before: right of
  // the 320-px overlay's place, left 380; r14-ks's 242-px columns at 820 left no card wholly between 380 and 780)
  const card = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 220, bottom: 160, left: size.width < 1024 ? 60 : 380, right: 40 } });
  const id = (await card.getAttribute('data-itemid'))!;
  if (touchProject()) await card.tap();
  else await card.click();
  await expect.poll(() => openItem(page), { timeout: 10_000 }).toBe(id);
  // r14-et (Robin N310, L-78): at the touch too the first tap writes (a second tap until then, r14-al1 E40 (2))
  // the choice opened the title (in the card or in the details): the begun title is typed there
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName ?? ''), { timeout: 5_000 }).toMatch(/TEXTAREA|INPUT/);
  await page.keyboard.press('End');
  await page.keyboard.type(DRAFT);
  return id;
}

test.describe('Details über die Grenze der Handy-Bedienung (E11, AS-47)', { tag: ['@details', '@navigation', '@handy'] }, () => {
  test('Maus 1440 → 600 → 1440 mit gewähltem Element und begonnenem Titel: Seite öffnet, Leiste kommt mit demselben Element zurück, der Entwurf bleibt', { tag: '@desktop' }, async ({ page }) => {
    const id = await chooseAndBeginTitle(page, { width: 1440, height: 900 });
    await page.setViewportSize({ width: 600, height: 900 });
    await expectAddress(page, `/item/${id}`, { timeout: 15_000 });
    await expect.poll(() => openItem(page), { timeout: 10_000 }).toBe(id);
    await expect.poll(() => detailsText(page), { message: 'the page shows the begun title' }).toContain(DRAFT.trim());
    // R14-FO-G4: as at the iPad – the title goes on in the page, no toast
    await expectWritingGoesOn(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expectAddress(page, `/?item=${id}`, { timeout: 15_000 });
    await expect.poll(() => openItem(page), { timeout: 10_000 }).toBe(id);
    await expect.poll(() => detailsText(page), { message: 'the panel shows the begun title' }).toContain(DRAFT.trim());
  });

  test('iPad 820 × 1180 → geteilter Bildschirm 590 × 820 → zurück, gewähltes Element mit begonnenem Titel: Seite öffnet, Leiste kommt mit demselben Element zurück, der Entwurf bleibt', { tag: '@ipad' }, async ({ page }) => {
    const id = await chooseAndBeginTitle(page, { width: 820, height: 1180 });
    await page.setViewportSize({ width: 590, height: 820 });
    await expectAddress(page, `/item/${id}`, { timeout: 15_000 });
    await expect.poll(() => openItem(page), { timeout: 10_000 }).toBe(id);
    await expect.poll(() => detailsText(page), { message: 'the page shows the begun title' }).toContain(DRAFT.trim());
    await expectWritingGoesOn(page);
    await page.setViewportSize({ width: 820, height: 1180 });
    await expectAddress(page, `/?item=${id}`, { timeout: 15_000 });
    await expect.poll(() => openItem(page), { timeout: 10_000 }).toBe(id);
    await expect.poll(() => detailsText(page), { message: 'the panel shows the begun title' }).toContain(DRAFT.trim());
  });

  // R14-FO-B4: the page the turn opened is closed in the phone's operation (the iPhone across: 844 × 390) – the selection ends and
  // the address with it (before: /?item=<id> stayed until the window grew, and a reload read the stale address)
  test('Maus 1440 → 844 × 390, die Seite mit X geschlossen: die Adresse ist wieder „/“, nichts offen, auch zurück bei 1440', { tag: '@desktop' }, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoReady(page, '/');
    const card = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 220, bottom: 160, left: 380, right: 40 } });
    const id = (await card.getAttribute('data-itemid'))!;
    await card.click();
    await expect.poll(() => openItem(page), { timeout: 10_000 }).toBe(id);
    await expectAddress(page, `/?item=${id}`, { timeout: 10_000 });
    await page.setViewportSize({ width: 844, height: 390 });
    await expectAddress(page, `/item/${id}`, { timeout: 15_000 });
    await page.locator('[data-panel="details"]').filter({ visible: true }).getByRole('button', { name: 'Schließen', exact: true }).first().click();
    await expectAddress(page, '/', { timeout: 10_000 });
    expect(await openItem(page)).toBeNull();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expectAddress(page, '/');
    await expect.poll(() => openItem(page), { timeout: 5_000 }).toBeNull();
  });

  test('ohne gewähltes Element öffnet beim Wechsel nichts', { tag: ['@desktop', '@ipad'] }, async ({ page }) => {
    const wide = touchProject() ? { width: 820, height: 1180 } : { width: 1440, height: 900 };
    await page.setViewportSize(wide);
    await gotoReady(page, '/');
    await page.setViewportSize(touchProject() ? { width: 590, height: 820 } : { width: 600, height: 900 });
    // the phone's board stands (its view switcher), no page lies over it
    await expect(page.getByRole('button', { name: /^Ansicht wechseln/ }).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
    await expectAddress(page, '/');
    expect(await openItem(page)).toBeNull();
  });
});
