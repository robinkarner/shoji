// r12c/p15-mess (Auftrag runde12-los-c, Paket 15-mess Anf. 1 and 7; early check (a)): the general render window of
// renderProbe in the real app on the dev server. While the measurement is on (Perf-HUD, here `?hud=1`, which the dev
// build applies at once), window.__appRenderWindow counts the renders of a light/dark click per useRenderProbe name –
// on the board and in the calendar a number > 0 for the view itself; a quiet window of the same length is the counter
// case of the plausibility rule. With the measurement off the global is missing, and a script that still holds it gets
// nothing counted. The same window on the production export (port 8091) is read by tests/perf/tools/latenz.cjs
// (SCENARIO=theme; RENDERS=fenster for the details). Anf. 2: Inspector, InspectorOverlay and DetailsSide carry the probe –
// opening the details counts them, in-flow at 1440 and as the overlay at 1024.

import type { Page } from '@playwright/test';

import { expect, gotoReady, onScreen, test } from './fixtures';
import { boardPanelRight } from './leisteSeite';

// r13-kl1 (KL1-E6): the board cases of this spec use the board’s details on the right as their setting – the switch keeps
// them there (their left counterpart: leiste-seite.spec.ts)
test.beforeEach(async ({ page }) => {
  await boardPanelRight(page);
});

type Counts = Record<string, number>;

/** Time the colours of the app need to follow a light/dark switch in the background (ThemeProvider, D3). */
const SETTLE_MS = 900;

async function accessReady(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow)).toBe('object');
}

/** Window of SETTLE_MS without any input (counter case) and one around a click on the light/dark button. */
async function lightDarkWindow(page: Page): Promise<{ quiet: Counts; lightDark: Counts }> {
  const quiet = await page.evaluate(async (ms) => {
    const w = (window as unknown as { __appRenderWindow: { start(l: string): boolean; stop(): Record<string, number> } }).__appRenderWindow;
    if (!w.start('quiet')) throw new Error('window did not open');
    await new Promise((r) => setTimeout(r, ms));
    return w.stop();
  }, SETTLE_MS);
  const opened = await page.evaluate(() => (window as unknown as { __appRenderWindow: { start(l: string): boolean } }).__appRenderWindow.start('light-dark'));
  expect(opened).toBe(true);
  await page.getByRole('button', { name: 'Dunkle Darstellung' }).click();
  await expect(page.getByRole('button', { name: 'Helle Darstellung' })).toBeVisible();
  await page.waitForTimeout(SETTLE_MS);
  const lightDark = await page.evaluate(() => (window as unknown as { __appRenderWindow: { stop(): Record<string, number> } }).__appRenderWindow.stop());
  return { quiet, lightDark };
}

test.describe('r12c/p15-mess: general render window @desktop', { tag: ['@messung', '@details'] }, () => {
  test('board: a light/dark click counts Board and Topbar renders > 0, a quiet window counts no Board render', { tag: '@smoke' }, async ({ page }) => {
    await gotoReady(page, '/?hud=1');
    await accessReady(page);
    const { quiet, lightDark } = await lightDarkWindow(page);
    test.info().annotations.push({ type: 'renders', description: JSON.stringify({ quiet, lightDark }) });
    expect(lightDark.Board ?? 0).toBeGreaterThan(0);
    expect(lightDark.Topbar ?? 0).toBeGreaterThan(0);
    expect(quiet.Board ?? 0).toBe(0);
  });

  test('calendar: a light/dark click counts Calendar and DayColumn renders > 0, a quiet window counts no Calendar render', async ({ page }) => {
    await gotoReady(page, '/calendar?hud=1');
    await accessReady(page);
    const { quiet, lightDark } = await lightDarkWindow(page);
    test.info().annotations.push({ type: 'renders', description: JSON.stringify({ quiet, lightDark }) });
    expect(lightDark.Calendar ?? 0).toBeGreaterThan(0);
    expect(lightDark.DayColumn ?? 0).toBeGreaterThan(0);
    expect(quiet.Calendar ?? 0).toBe(0);
  });

  test('measurement off: no global; switched off in the settings, a held window counts nothing and does not reopen', async ({ page }) => {
    await gotoReady(page, '/');
    expect(await page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow)).toBe('undefined');

    await gotoReady(page, '/?hud=1');
    await accessReady(page);
    await page.evaluate(() => {
      const w = window as unknown as { __appRenderWindow: { start(l: string): boolean }; __held?: unknown };
      w.__held = w.__appRenderWindow; // the reference a script would keep
      w.__appRenderWindow.start('then-off');
    });
    // in-app navigation keeps the page (and the held reference): account menu → Einstellungen → Perf-HUD off
    await page.getByRole('button', { name: /^Konto und Einstellungen/ }).click();
    await page.getByText('Einstellungen', { exact: true }).click();
    await waitSettings(page);
    const chip = page.getByText('Perf-HUD', { exact: true });
    await chip.scrollIntoViewIfNeeded();
    await chip.click();
    await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow)).toBe('undefined');
    // a light/dark switch in the settings re-renders the settings and, in the background, the scenes – nothing counts
    await page.getByRole('button', { name: 'Darstellung: Dunkel' }).click(); // r14-fs: the segment's name „Darstellung: …“
    await page.waitForTimeout(SETTLE_MS);
    const after = await page.evaluate(() => {
      const held = (window as unknown as { __held: { start(l: string): boolean; stop(): Record<string, number> } }).__held;
      const counts = held.stop();
      return { counts, reopened: held.start('off') };
    });
    expect(after).toEqual({ counts: {}, reopened: false });
  });
});

/**
 * Anf. 2: the details carry the probe. A quiet window (counter case: nothing mounted, nothing counted) and one around a click
 * on a card until the details stand open; then Esc twice (the first ends the title edit the click opened, Los B P10).
 */
async function openDetailsWindow(page: Page): Promise<{ quiet: Counts; open: Counts }> {
  const quiet = await page.evaluate(async (ms) => {
    const w = (window as unknown as { __appRenderWindow: { start(l: string): boolean; stop(): Record<string, number> } }).__appRenderWindow;
    if (!w.start('quiet')) throw new Error('window did not open');
    await new Promise((r) => setTimeout(r, ms));
    return w.stop();
  }, SETTLE_MS);
  // a card left of the future panel (on the right since r13-g5), fully visible below the head
  const card = await onScreen(page.locator('[data-tabscene="active"] [data-itemid][data-inline="1"]'), { inset: { top: 200, left: 120, bottom: 120, right: 430 } });
  const opened = await page.evaluate(() => (window as unknown as { __appRenderWindow: { start(l: string): boolean } }).__appRenderWindow.start('open-details'));
  expect(opened).toBe(true);
  await card.click();
  await expect(page.locator('[data-tabscene="active"] [data-panel="details"]')).toHaveCount(1);
  await page.waitForTimeout(SETTLE_MS);
  const open = await page.evaluate(() => (window as unknown as { __appRenderWindow: { stop(): Record<string, number> } }).__appRenderWindow.stop());
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-tabscene="active"] [data-panel="details"]')).toHaveCount(0);
  return { quiet, open };
}

test.describe('r12c/p15-mess: the details carry the render probe (Anf. 2) @desktop', { tag: ['@messung', '@details'] }, () => {
  test('in-flow at 1440: opening counts Inspector and DetailsSide > 0, no overlay; the quiet window counts neither', async ({ page }) => {
    await gotoReady(page, '/?hud=1');
    await accessReady(page);
    const { quiet, open } = await openDetailsWindow(page);
    test.info().annotations.push({ type: 'renders', description: JSON.stringify({ quiet, open }) });
    expect(open.Inspector ?? 0).toBeGreaterThan(0);
    expect(open.DetailsSide ?? 0).toBeGreaterThan(0);
    expect(open.InspectorOverlay ?? 0).toBe(0);
    expect(quiet.Inspector ?? 0).toBe(0);
    expect(quiet.DetailsSide ?? 0).toBe(0);
  });

  // r14-sl1 (E19, L-78): from 768 px the board's details stand beside it (überholt: the overlay at 1024 × 768)
  test('beside the board at 1024 × 768: opening counts Inspector and DetailsSide > 0, no overlay; the quiet window counts neither', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await gotoReady(page, '/?hud=1');
    await accessReady(page);
    const { quiet, open } = await openDetailsWindow(page);
    test.info().annotations.push({ type: 'renders', description: JSON.stringify({ quiet, open }) });
    expect(open.Inspector ?? 0).toBeGreaterThan(0);
    expect(open.DetailsSide ?? 0).toBeGreaterThan(0);
    expect(open.InspectorOverlay ?? 0).toBe(0);
    expect(quiet.Inspector ?? 0).toBe(0);
    expect(quiet.DetailsSide ?? 0).toBe(0);
  });
});

async function waitSettings(page: Page): Promise<void> {
  await expect(page.getByText('Perf-HUD', { exact: true })).toBeVisible({ timeout: 15_000 });
}
