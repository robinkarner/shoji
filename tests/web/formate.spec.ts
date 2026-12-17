// The real formats as a small @smoke set (r14-gf12, Auftrag runde14-1.0.1 Paket GF12 requirement 6; N222
// Systemanalyse Überläufe Fund 13: Split View and Stage Manager give the iPad any width). With the test profile
// „voll“ (`?seed=voll`): every view at rest in 1180 × 820 touch (iPad across), 744 × 1133 touch (iPad mini, split screen) and
// 600 × 900 with a mouse – no error in the browser (fixtures.ts), the view stands, the page never scrolls sideways; and the iPad
// upright with an element open going to 600 (split screen) and back to 820: no error, each width stands, the details are back at
// 820. That they show at 600 too is a case of its own (R14-GF12-B6), answered by r14-fo (E11, AS-47): the element's page opens.
// r14-fo (E11, Auftrag runde14-1.0.2-teil-b Paket FO requirement 3 and 7 (c)): the phone's operation below 768 px wide OR 500 px
// high – the iPhone across (844 × 390) and the iPad's split screen at ½ (590 × 820) show every view in the phone's form (its view
// switcher, no tabs), the split screen at ⅔ (780 × 820) the tablet's (the tabs).
// The formats come from the project's touch context and the size of WIDTHS (tests/web/gestaltungZustaende.ts) – no project of
// their own, so the four projects the closing run knows stay.

import type { Page } from '@playwright/test';

import { DAYPLAN_LIVE } from '../../src/core/dayplan/stage';
import { panelSideSettingViews } from '../../src/core/layout/panelSide';
import { expect, gotoReady, test } from './fixtures';
import { detailsPanel, type Device, FULL, loadFullProfile, openRow, stepsFor, touchOf, VIEWS, VOLL_STATES, WIDTHS } from './gestaltungZustaende';

/** The views of the bar, six since r14-ph (their rows carry the topbar; the pages – settings, an item – have their own head). */
const BAR_VIEWS: readonly string[] = VIEWS;

/**
 * r14-fo (E11): the form of the shown view – `phone`: the phone's bar with its view switcher and no tabs, `wide`: the views' tabs.
 */
async function expectForm(page: Page, form: 'phone' | 'wide', view: string): Promise<void> {
  const scene = page.locator('[data-tabscene="active"]');
  const tabs = scene.locator('[role="tablist"][aria-label="Ansichten"]');
  const switcher = scene.getByRole('button', { name: /^Ansicht wechseln/ });
  if (form === 'phone') {
    await expect(switcher.filter({ visible: true }).first(), `${view}: the phone's view switcher`).toBeVisible({ timeout: 15_000 });
    await expect(tabs.filter({ visible: true }), `${view}: no tabs of the wide bar`).toHaveCount(0);
  } else {
    await expect(tabs.filter({ visible: true }).first(), `${view}: the views' tabs`).toBeVisible({ timeout: 15_000 });
    await expect(switcher.filter({ visible: true }), `${view}: no phone's switcher`).toHaveCount(0);
  }
}

/**
 * Every view at rest (the rows' first step V1): the view stands and the page does not scroll sideways; with `form` (r14-fo) each of
 * the views of the bar in that form.
 */
async function everyView(page: Page, key: string, form?: 'phone' | 'wide'): Promise<void> {
  const width = WIDTHS.find((w) => w.key === key)!;
  await page.setViewportSize({ width: width.width, height: width.height });
  await loadFullProfile(page);
  const ctx = { page, device: width.device as Device, touch: touchOf(width) };
  let views = 0;
  for (const row of VOLL_STATES.filter((r) => r.devices.includes(width.device) && stepsFor(r, width.device).some((s) => s.key === 'V1'))) {
    await test.step(`${row.view} (${row.title})`, async () => {
      await openRow(page, row);
      await stepsFor(row, width.device).find((s) => s.key === 'V1')!.run(ctx);
      const sideways = await page.evaluate(() => document.scrollingElement!.scrollWidth - innerWidth);
      expect(sideways, `${row.view}: the page does not scroll sideways`).toBeLessThanOrEqual(0);
      if (form && BAR_VIEWS.includes(row.view)) await expectForm(page, form, row.view);
      views += 1;
    });
  }
  expect(views, 'every view of the format').toBeGreaterThanOrEqual(6);
}

// area @waechter: every file of src/ui and src/app selects the formats too (tests/web/bereiche.json)
/** The item whose details show (the Inspector's mark, in the flow, over the board or as the phone's page), else null. */
async function openItem(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const el = [...document.querySelectorAll<HTMLElement>('[data-panel="details"]')].find((e) => e.checkVisibility() && e.getBoundingClientRect().width > 0);
    return el?.getAttribute('data-detailsitem') ?? null;
  });
}

/** iPad upright with the full appointment's details open, then the split screen (600). */
async function openThenSplit(page: Page): Promise<void> {
  const board = VOLL_STATES.find((r) => r.view === 'wochenboard' && r.state === 'V')!;
  await page.setViewportSize({ width: 820, height: 1180 });
  await loadFullProfile(page);
  await openRow(page, board);
  await stepsFor(board, 'touch').find((s) => s.key === 'V2')!.run({ page, device: 'touch' });
  await expect(detailsPanel(page)).toBeVisible();
  await expect.poll(() => openItem(page)).toBe(FULL.item);
  await page.setViewportSize({ width: 600, height: 1180 });
}

test.describe('Formate · iPad (Touch)',{ tag: ['@ipad', '@smoke', '@waechter'] }, () => {
  test('1180 × 820 (iPad quer): „voll“ lädt, jede Ansicht steht, nichts läuft seitlich über', async ({ page }) => {
    test.setTimeout(180_000);
    await everyView(page, '1180t');
  });

  test('744 × 1133 (iPad mini, geteilter Bildschirm): „voll“ lädt, jede Ansicht steht, nichts läuft seitlich über', async ({ page }) => {
    test.setTimeout(180_000);
    await everyView(page, '744t');
  });

  test('Wechsel 820 → 600 → 820 mit offenem Element (geteilter Bildschirm): kein Fehler, jede Breite steht, bei 820 sind die Details wieder da', async ({ page }) => {
    test.setTimeout(120_000);
    await openThenSplit(page);
    // the phone's layout stands: r14-fo (E11, AS-47) the open element's page (before: the phone's board with its view switcher,
    // the details hidden), nothing sideways
    await expect(page).toHaveURL(new RegExp(`/item/${FULL.item}$`), { timeout: 15_000 });
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth - innerWidth), '600: nothing sideways').toBeLessThanOrEqual(0);
    test.info().annotations.push({ type: 'Element bei 600', description: (await openItem(page)) ?? 'keine Details offen' });
    await page.setViewportSize({ width: 820, height: 1180 });
    await expect(page.locator('[data-tabscene="active"] [role="tablist"][aria-label="Ansichten"]')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/KW \d+/).filter({ visible: true }).first()).toBeVisible();
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth - innerWidth), '820: nothing sideways').toBeLessThanOrEqual(0);
    // the choice survived the phone's layout: its details show again (8 of 8 in the measurement)
    await expect.poll(() => openItem(page), { timeout: 15_000 }).toBe(FULL.item);
  });

  // Measured in r14-gf12 (×8, annotations of the case above): at 600 the phone's board showed and the element's details did not.
  // r14-fo (E11, AS-47 answered, N222): the element's page opens at 600 as after a tap on the phone –
  // the address is the item's route, its details show; back at 820 the panel stands with the same element. Before: test.fixme
  // R14-GF12-B6, the question to Robin.
  test('Wechsel 820 → 600 → 820: die Details des offenen Elements bleiben sichtbar', async ({ page }) => {
    await openThenSplit(page);
    await expect(page).toHaveURL(new RegExp(`/item/${FULL.item}$`), { timeout: 15_000 });
    await expect.poll(() => openItem(page), { timeout: 15_000, message: '600: the details of the open element, as its page' }).toBe(FULL.item);
    await page.setViewportSize({ width: 820, height: 1180 });
    await expect.poll(() => openItem(page), { timeout: 15_000 }).toBe(FULL.item);
  });

  test('590 × 820 (geteilter Bildschirm ½): „voll“ lädt, jede Ansicht in der Handy-Form, nichts läuft seitlich über', async ({ page }) => {
    test.setTimeout(180_000);
    await everyView(page, '590t', 'phone');
  });

  test('780 × 820 (geteilter Bildschirm ⅔): „voll“ lädt, jede Ansicht in der Tablet-Form, nichts läuft seitlich über', async ({ page }) => {
    test.setTimeout(180_000);
    await everyView(page, '780t', 'wide');
  });
});

test.describe('Formate · iPhone quer (Touch)', { tag: ['@mobile', '@waechter'] }, () => {
  test('844 × 390 (iPhone quer): „voll“ lädt, jede Ansicht in der Handy-Form, nichts läuft seitlich über', async ({ page }) => {
    test.setTimeout(180_000);
    await everyView(page, '844q', 'phone');
  });

  // R14-FO-G2 (G4 „nichts ragt aus seiner Leiste“, requirement 5): the menu „Ansicht“ of the calendar is higher than the window
  // across – it stays under its button, ends inside the window, and its last row is reached by scrolling the menu (before: it
  // began at the top edge over its own button, „Zeitbereiche bearbeiten …“ was cut 5 px and the menu did not scroll)
  test('844 × 390, Kalender, Menü „Ansicht“: unter seinem Knopf, ganz im Fenster, der letzte Eintrag erreichbar', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await gotoReady(page, '/calendar');
    const button = page.locator('[data-viewmenu]').filter({ visible: true }).first();
    const b = (await button.boundingBox())!;
    await button.tap();
    const menu = page.getByRole('menu', { name: 'Ansicht' }).filter({ visible: true }).first();
    await expect(menu).toBeVisible();
    const m = (await menu.boundingBox())!;
    expect(m.y, 'the menu begins under its button').toBeGreaterThanOrEqual(b.y + b.height);
    expect(m.y + m.height, 'the menu ends inside the window').toBeLessThanOrEqual(390 - 8 + 0.5);
    const last = menu.locator('[role^="menuitem"]').last();
    await expect(last).toHaveText(/Zeitbereiche/);
    await last.scrollIntoViewIfNeeded();
    const l = (await last.boundingBox())!;
    expect(l.y + l.height, 'the last row lies inside the menu once scrolled to').toBeLessThanOrEqual(m.y + m.height + 0.5);
    expect(l.y, 'the last row stands under the menu`s head').toBeGreaterThan(m.y);
  });

  // R14-FO-B3/G5: the settings' hints name the limit this window falls under – across the height (before: „Wirkt ab 768 px Breite“
  // at 844 px, which is wider); the phone upright keeps its words (leiste-seite.spec.ts, r13-g-sammel.spec.ts)
  test('844 × 390, Einstellungen: die Hinweise nennen die Höhe, nicht die Breite', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await gotoReady(page, '/settings');
    // L-78 with r14-tp2 (TP-E2): one row per view with a side of its own – the day plan's too while it is live (before: three)
    await expect(page.getByText('Wirkt ab 500 px Höhe', { exact: true })).toHaveCount(panelSideSettingViews(DAYPLAN_LIVE).length);
    await expect(page.getByText('Wirkt ab 768 px Breite', { exact: true })).toHaveCount(0);
    await expect(page.getByText(/wirkt ab 500 px Höhe$/)).toHaveCount(1);
    await expect(page.getByText(/wirkt ab Tablet-Breite/)).toHaveCount(0);
  });
});

// R14-FO-G1 (G5 „Kontextfest“, N222): a desktop window lower than 500 px has the phone's
// operation – the board's list and the item's page stand in the middle at most 840 px wide, as the settings do (before: cards and the
// week stepper over 1375–1400 px)
test.describe('Formate · Fenster 1440 × 480 mit Maus', { tag: ['@desktop'] }, () => {
  test('1440 × 480: Board-Liste und Element-Seite höchstens 840 breit und mittig', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 480 });
    await gotoReady(page, '/');
    const cards = page.locator('[data-tabscene="active"] [data-itemid]').filter({ visible: true });
    await expect(cards.first()).toBeVisible({ timeout: 15_000 });
    // the shown week's cards (the pager keeps the neighbours' pages beside it, hidden for assistive technology)
    const span = await cards.evaluateAll((els) => {
      const shown = els.filter((e) => !e.closest('[aria-hidden="true"]')).map((e) => ({ id: e.getAttribute('data-itemid'), r: e.getBoundingClientRect() }));
      const rects = shown.filter((s) => s.r.width > 0 && s.r.right > 0 && s.r.left < innerWidth && s.r.top < innerHeight);
      return { left: Math.min(...rects.map((s) => s.r.left)), right: Math.max(...rects.map((s) => s.r.right)), id: rects[0]?.id ?? null, n: rects.length };
    });
    expect(span.n, 'cards of the shown week').toBeGreaterThan(0);
    expect(span.right - span.left, 'the list`s cards within 840 px').toBeLessThanOrEqual(840);
    expect(Math.abs((span.left + span.right) / 2 - 720), 'the list in the middle').toBeLessThanOrEqual(24);
    const id = span.id!;
    await page.locator(`[data-tabscene="active"] [data-itemid="${id}"]`).filter({ visible: true }).first().click();
    await expect(page).toHaveURL(new RegExp(`/item/${id}$`), { timeout: 15_000 });
    const details = page.locator('[data-panel="details"]').filter({ visible: true }).first();
    await expect(details).toBeVisible();
    // the page enters with a short slide (ENTER_SLIDE_PX): its place once it stands
    await expect.poll(async () => {
      const d = (await details.boundingBox())!;
      return Math.abs(d.x + d.width / 2 - 720);
    }, { message: 'the page in the middle', timeout: 5_000 }).toBeLessThanOrEqual(1);
    expect((await details.boundingBox())!.width, 'the page at most 840 px').toBeLessThanOrEqual(840.5);
    expect(await page.evaluate(() => document.scrollingElement!.scrollWidth - innerWidth), 'nothing sideways').toBeLessThanOrEqual(0);
  });
});

test.describe('Formate · Fenster 600 mit Maus', { tag: ['@desktop', '@smoke', '@waechter'] }, () => {
  test('600 × 900 mit Maus: „voll“ lädt, jede Ansicht steht, nichts läuft seitlich über', async ({ page }) => {
    test.setTimeout(180_000);
    await everyView(page, '600');
  });
});
