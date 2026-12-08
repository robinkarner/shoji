// r12s/p06 (Robin N038 points 3 and 4, N042): top bar without "Heute" and "+ Spalte". The board's corner cell "WOCHE" turns into
// "Aktuelle KW ↑/↓" once the current week has left the view (no layout jump, short fade, no render per scroll frame); the phone's
// week header shows "Aktuelle KW ‹/›" beside the arrow towards it; the calendar keeps its own bar, since r13-kk1 ‹ Aktuelle KW ›
// (before ‹ Heute ›; on the phone in its own head).
// "Bearbeiten" (symbol and text, active "Fertig", one width) sits right before Rückgängig and stays written out at every width.
// r12fs/fs6 (FS-E11): between „Bearbeiten“ and Rückgängig stands the tab's one divider (≤ 26 px).

import type { Locator, Page } from '@playwright/test';

import { ansicht, ansichtMenue, fertigKnopf, kalenderModus, kalenderModusJetzt, spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, currentWeekButton, expect, goToCurrentWeek, gotoReady, installRenderCounter, readRenderCount, startRenderCount, test, timingBound, TIMING_TWINS, touchDrag } from './fixtures';

const bar = (page: Page) => page.getByRole('toolbar', { name: 'Kopfzeile' });
// r13-gk3 (SPEZ N187 §3.3): on through the menu „Ansicht“, off with „Fertig“ – `editButton` is „Fertig“ (only while the mode runs)
const editButton = (page: Page) => fertigKnopf(page);
/**
 * The corner's button, also while faded out (aria-hidden). r13-g13: the pill only – the align button „Aktuelle KW 41 ausrichten“
 * beside it (data-weekalign) has a spec of its own.
 */
const cornerButton = (page: Page) => page.locator('[data-tabscene="active"] [role="button"][aria-label^="Aktuelle KW"]:not([data-weekalign])');

/** Opacity of the layer around the corner's button and of the "WOCHE" layer. */
async function cornerOpacity(page: Page): Promise<{ button: number; eyebrow: number }> {
  return cornerButton(page).evaluate((el) => {
    const layer = el.parentElement!;
    const eyebrow = layer.previousElementSibling as HTMLElement;
    return { button: Number(getComputedStyle(layer).opacity), eyebrow: Number(getComputedStyle(eyebrow).opacity) };
  });
}

async function wheel(page: Page, dy: number, times: number): Promise<void> {
  const v = page.viewportSize()!;
  await page.mouse.move(v.width / 2, Math.min(v.height - 40, 500));
  for (let i = 0; i < times; i++) {
    await page.mouse.wheel(0, dy);
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(400);
}

/** The row label "KW 41" on the board (not the corner, not the phone head). */
const rowLabel = (page: Page, label: string) => page.locator('[data-tabscene="active"]').getByText(label, { exact: true }).first();

test.describe('r12s/p06 top bar', { tag: ['@desktop', '@kopfzeile'] }, () => {
  // r13-gk3 neu gefasst (L-78; Robin N187 „Dann hast du einfach Ansicht bearbeiten, dieses Feld ganz nach links geschoben, ohne
  // Grund“, SPEZ §3.2, §3.3, R5-E3): „Bearbeiten“ is the row „Spalten bearbeiten …“ of the menu „Ansicht“, with its symbol and text;
  // überholt: „„Bearbeiten“ with symbol and text right before Rückgängig, one divider between“ (V129, r12fs/fs6)
  test('no "Heute" and no "+ Spalte" in the top bar; „Spalten bearbeiten …“ with symbol and text in the menu „Ansicht“', { tag: '@smoke' }, async ({ page }) => {
    await gotoReady(page, '/');
    await expect(bar(page).getByRole('button', { name: /Heute/ })).toHaveCount(0);
    await expect(bar(page).getByText('Heute', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Spalte anlegen' })).toHaveCount(0);
    await expect(bar(page).getByText('Spalte', { exact: true })).toHaveCount(0);
    await expect(bar(page).getByRole('button', { name: 'Bearbeiten', exact: true }), 'no button „Bearbeiten“ in the bar').toHaveCount(0);
    const menu = await ansichtMenue(page);
    const row = menu.getByRole('menuitem', { name: 'Spalten bearbeiten …' });
    await expect(row).toContainText('Spalten bearbeiten …');
    expect(await row.locator('svg').count(), 'symbol beside the text').toBeGreaterThanOrEqual(1);
    await page.keyboard.press('Escape');
    // calendar: no "Heute" in the bar either, it keeps its own ‹ Aktuelle KW › (r13-kk1, before ‹ Heute ›)
    await ansicht(page, 'Kalender');
    await expect(bar(page).getByRole('button', { name: /Heute/ })).toHaveCount(0);
    await expect(page.locator('[data-tabscene="active"]').getByRole('button', { name: 'Zur aktuellen KW', exact: true })).toBeVisible();
  });

  // r13-gk3 neu gefasst (SPEZ §3.3): „Fertig“ comes 12 px before Rückgängig, nothing else moves; überholt: „Bearbeiten ↔ Fertig in
  // the same width“ (one button for both states)
  test('„Spalten bearbeiten …“ → „Fertig“ 12 px before Rückgängig, nothing else moves, name follows the text; Esc ends; the shortcut sheet names the mode', async ({ page }) => {
    await gotoReady(page, '/');
    const menuButton = bar(page).locator('[data-viewmenu]');
    const undoButton = bar(page).getByRole('button', { name: /^Rückgängig/ });
    const [m0, u0] = [await boxOf(menuButton), await boxOf(undoButton)];
    await spaltenBearbeitenUmschalten(page);
    await expect(editButton(page)).toHaveAccessibleName('Fertig');
    await expect(editButton(page)).toContainText('Fertig');
    await expect(editButton(page), 'the label carries the state, no aria-pressed').not.toHaveAttribute('aria-pressed', /.*/);
    await expect(page.getByRole('button', { name: 'Spalte am Ende einfügen' })).toBeVisible();
    const [m1, u1, e1] = [await boxOf(menuButton), await boxOf(undoButton), await boxOf(editButton(page))];
    expect(Math.abs(u1.x - (e1.x + e1.width) - 12), '„Fertig“ 12 px before Rückgängig').toBeLessThanOrEqual(0.5);
    expect(Math.abs(u1.x - u0.x), 'Rückgängig stays put').toBeLessThanOrEqual(0.5);
    expect(Math.abs(m1.x - m0.x), '„Ansicht“ stays put').toBeLessThanOrEqual(0.5);
    await page.keyboard.press('Escape');
    await expect(editButton(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Spalte am Ende einfügen' })).toHaveCount(0);
    await page.getByRole('button', { name: /^Konto und Einstellungen/ }).click();
    await page.getByRole('menuitem', { name: 'Tastenkürzel' }).click();
    const dialog = page.getByRole('dialog', { name: 'Tastenkürzel' });
    await expect(dialog.getByRole('heading', { name: 'Bearbeiten (Spalten)' })).toBeVisible();
    await expect(dialog.getByText('Im Feld: Eingabe verwerfen, sonst Bearbeiten beenden', { exact: true })).toBeVisible();
    await expect(dialog.getByText(/neue Spalte/)).toHaveCount(0);
  });

  // r12s/p12 (Robin N025: the eye became an X, N024: colour and order): a head reads colour dot → name → X, so Tab goes name →
  // X → the next column's dot; the sheet says so and names the drag. r12fs/fs4: the compartments button under the head follows
  // the X (Robin N056 point 6) – name → X → Fächer → next dot
  test('the shortcut sheet tells the true Tab order of "Bearbeiten": name → X → Fächer → next colour dot (P06-B4, r12s/p12, r12fs/fs4)', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName ?? '');
    await page.getByRole('textbox', { name: 'Spaltenname Interessen/Projekte' }).click();
    expect(await focused()).toBe('Spaltenname Interessen/Projekte');
    await page.keyboard.press('Tab');
    expect(await focused()).toBe('Spalte „Interessen/Projekte“ entfernen');
    await page.keyboard.press('Tab');
    // r13-fk1 (FK1-E1): the row's two halves – „Fächer“, then „Kategorien“ (before: one button „Fächer und Kategorien“)
    expect(await focused()).toBe('Fächer von „Interessen/Projekte“ bearbeiten');
    await page.keyboard.press('Tab');
    expect(await focused()).toBe('Kategorien von „Interessen/Projekte“ bearbeiten');
    await page.keyboard.press('Tab');
    expect(await focused()).toBe('Farbe von „Medizin“ ändern, jetzt Rot');
    await page.keyboard.press('Tab');
    expect(await focused()).toBe('Spaltenname Medizin');
    await spaltenBearbeitenUmschalten(page);
    await expect(editButton(page)).toHaveCount(0);
    await page.getByRole('button', { name: /^Konto und Einstellungen/ }).click();
    await page.getByRole('menuitem', { name: 'Tastenkürzel' }).click();
    const dialog = page.getByRole('dialog', { name: 'Tastenkürzel' });
    await expect(dialog.getByText('Zum nächsten Feld: Farbe, Name, Entfernen, Fächer, Kategorien, dann die nächste Spalte', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Spaltenkopf waagrecht ziehen: Reihenfolge ändern (Esc bricht ab)', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Zum nächsten Spaltennamen', { exact: true })).toHaveCount(0);
  });

  // r13-gk3 neu gefasst (SPEZ §2.2): „Fertig“ is written out at every width while the mode runs; überholt: „"Bearbeiten" stays
  // written out at every width“ (the button left the bar)
  test('„Fertig“ stays written out at every width while the mode runs; the bar fits', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    for (const width of [1600, 1440, 1280, 1100, 1024, 900, 820, 768]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(150);
      const edit = editButton(page);
      await expect(edit.getByText('Fertig', { exact: true }), `${width} px`).toBeVisible();
      const b = await boxOf(edit);
      expect(b.x + b.width, `${width} px: inside the window`).toBeLessThanOrEqual(width);
    }
  });
});

test.describe('r12s/p06 board corner "Aktuelle KW"', { tag: ['@desktop', '@kopfzeile', '@board'] }, () => {
  for (const twin of TIMING_TWINS) test(twin.title('scrolled into the future the corner becomes "Aktuelle KW ↑": no jump, fade, one render; a click leads back'), twin.details(), async ({ page }) => {
    await installRenderCounter(page, ['CurrentWeekCorner', 'ColumnHeaderImpl']);
    await gotoReady(page, '/');
    await expect(page.getByText('WOCHE', { exact: true })).toBeVisible();
    await expect(currentWeekButton(page)).toHaveCount(0);
    expect((await cornerOpacity(page)).eyebrow).toBe(1);
    const head0 = await boxOf(page.locator('[aria-label^="Spalte Interessen/Projekte,"]'));
    expect(await startRenderCount(page)).toBeGreaterThanOrEqual(2);

    await wheel(page, 500, 6);
    const button = currentWeekButton(page);
    await expect(button).toBeVisible();
    await expect(button).toHaveAccessibleName('Aktuelle KW 41, nach oben');
    await expect(button).toContainText('Aktuelle');
    await expect.poll(async () => (await cornerOpacity(page)).button, { timeout: timingBound(400, undefined) }).toBe(1);
    expect((await cornerOpacity(page)).eyebrow).toBe(0);
    // same place as "WOCHE", inside the corner up to the first lane; the column heads did not move
    const b = await boxOf(button);
    const head1 = await boxOf(page.locator('[aria-label^="Spalte Interessen/Projekte,"]'));
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(head1.x);
    expect(b.y).toBeGreaterThanOrEqual(head1.y - 1);
    expect(b.y + b.height).toBeLessThanOrEqual(head1.y + head1.height + 1);
    expect(Math.abs(head1.x - head0.x) + Math.abs(head1.y - head0.y), 'no layout jump').toBeLessThanOrEqual(0.5);
    // rendered once for the change – never per scroll frame, the column heads not at all
    await wheel(page, 500, 6);
    const counts = await readRenderCount(page);
    expect(counts.CurrentWeekCorner, JSON.stringify(counts)).toBe(1);
    expect(counts.ColumnHeaderImpl, JSON.stringify(counts)).toBe(0);

    await button.click();
    await expect(currentWeekButton(page)).toHaveCount(0, { timeout: 3000 });
    await expect.poll(async () => (await cornerOpacity(page)).eyebrow, { timeout: 1000 }).toBe(1);
    // the current week stands at the top again (like "Heute" before)
    const kw = await boxOf(rowLabel(page, 'KW 41'));
    expect(kw.y).toBeGreaterThanOrEqual(head1.y + head1.height);
    expect(kw.y).toBeLessThan(head1.y + head1.height + 60);
  });

  test('scrolled into the past (above the current week) the corner reads "Aktuelle KW ↓"', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 520 });
    await gotoReady(page, '/');
    await expect(currentWeekButton(page)).toHaveCount(0);
    await wheel(page, -600, 8);
    const button = currentWeekButton(page);
    await expect(button).toHaveAccessibleName('Aktuelle KW 41, nach unten');
    await button.click();
    await expect(currentWeekButton(page)).toHaveCount(0, { timeout: 3000 });
    await expect(rowLabel(page, 'KW 41')).toBeInViewport();
  });

  test('fixtures.goToCurrentWeek (used by perf.spec instead of "Heute"): ends with the current week at the top, button gone', async ({ page }) => {
    await gotoReady(page, '/');
    const head = await boxOf(page.locator('[aria-label^="Spalte Interessen/Projekte,"]'));
    // the current week is in view at the start: the helper scrolls away first, then takes the button back
    await goToCurrentWeek(page);
    await expect(currentWeekButton(page)).toHaveCount(0);
    const kw = await boxOf(rowLabel(page, 'KW 41'));
    expect(kw.y).toBeGreaterThanOrEqual(head.y + head.height);
    expect(kw.y).toBeLessThan(head.y + head.height + 60);
  });

  test('keyboard: Enter on "Aktuelle KW" leads back and the focus lands on the current week, not on <body> (P06-B3)', async ({ page }) => {
    await gotoReady(page, '/');
    await wheel(page, 500, 6);
    const button = currentWeekButton(page);
    await expect(button).toBeVisible();
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(currentWeekButton(page)).toHaveCount(0, { timeout: 3000 });
    // the focus sits on the current week's KW label (a focus target outside the tab order)
    await expect
      .poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.focustarget ?? document.activeElement?.tagName), { timeout: 2000 })
      .toBe('kwcurrent');
    const label = await page.evaluate(() => (document.activeElement as HTMLElement).innerText);
    expect(label).toContain('KW 41');
    // the next Tab goes on inside this week's row, not back to the top bar
    await page.keyboard.press('Tab');
    const inRow = await page.evaluate(() => {
      const target = document.querySelector('[data-tabscene="active"] [data-focustarget="kwcurrent"]');
      const a = document.activeElement;
      // the closest element holding both the label and the new focus: one week's row, not the whole scroll content
      let common: Element | null = target;
      while (common && a && !common.contains(a)) common = common.parentElement;
      const text = (common as HTMLElement | null)?.innerText ?? '';
      return {
        inRow: !!common && !!a && a !== document.body && a !== target && text.includes('KW 41') && !text.includes('KW 40') && !text.includes('KW 42'),
        name: a?.getAttribute('aria-label') ?? a?.tagName,
      };
    });
    expect(inRow.inRow, JSON.stringify(inRow)).toBe(true);
    // the focus move did not scroll: the current week still stands at the top
    const head = await boxOf(page.locator('[aria-label^="Spalte Interessen/Projekte,"]'));
    const kw = await boxOf(rowLabel(page, 'KW 41'));
    expect(kw.y).toBeGreaterThanOrEqual(head.y + head.height);
    expect(kw.y).toBeLessThan(head.y + head.height + 60);
  });

  // Los H Nacharbeit (P06-B3 red in the whole suite, focus on <body>): the current row mounts only once the scroll back has
  // carried it into the window – under load that is far more than the 30 frames the hand-over used to wait (measured at CPU ×3:
  // the fade at frame 13, the focus on <body> at frame 42, the row mounted at frame 84). The CPU slowed down here stands for that
  // load; the check is where the focus lands, not a time.
  test('keyboard under a slow CPU (×3): Enter on "Aktuelle KW" still hands the focus to the current week once its row is mounted, not to <body>', async ({ page }) => {
    await gotoReady(page, '/');
    await wheel(page, 500, 6);
    const button = currentWeekButton(page);
    await expect(button).toBeVisible();
    await button.focus();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 3 });
    try {
      await page.keyboard.press('Enter');
      await expect
        .poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.focustarget ?? document.activeElement?.tagName), { timeout: 20_000 })
        .toBe('kwcurrent');
    } finally {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    }
    await expect(currentWeekButton(page)).toHaveCount(0);
    const label = await page.evaluate(() => (document.activeElement as HTMLElement).innerText);
    expect(label).toContain('KW 41');
  });

  // r12s/p12 (req. 5): in the mode the corner gives way to the mode's name – no button, "WOCHE" faded out; afterwards the button
  // is back (before: the corner stayed "WOCHE")
  test('in "Bearbeiten" the corner shows neither button nor "WOCHE" (the mode\'s name stands there); afterwards the button is back', async ({ page }) => {
    await gotoReady(page, '/');
    await wheel(page, 500, 6);
    await expect(currentWeekButton(page)).toBeVisible();
    await spaltenBearbeitenUmschalten(page);
    await expect(currentWeekButton(page)).toHaveCount(0);
    await expect.poll(async () => (await cornerOpacity(page)).eyebrow, { timeout: 1000 }).toBe(0);
    await expect(page.getByText('Spalten bearbeiten', { exact: true })).toBeVisible();
    await spaltenBearbeitenUmschalten(page);
    await expect(currentWeekButton(page)).toBeVisible();
  });
});

test.describe('r12s/p06 tablet', { tag: ['@tablet', '@kopfzeile'] }, () => {
  // r13-gk3 neu gefasst: „Fertig“ written out 12 px before Rückgängig while the mode runs (überholt: „"Bearbeiten" written out before
  // Rückgängig“, V129)
  test('1024 px: „Fertig“ written out before Rückgängig while the mode runs; the corner button leads back to the current week', async ({ page }) => {
    await gotoReady(page, '/');
    await expect(bar(page).getByRole('button', { name: /Heute/ })).toHaveCount(0);
    await spaltenBearbeitenUmschalten(page);
    const edit = editButton(page);
    await expect(edit.getByText('Fertig', { exact: true })).toBeVisible();
    const [e, undo] = [await boxOf(edit), await boxOf(bar(page).getByRole('button', { name: 'Rückgängig' }))];
    expect(e.x + e.width).toBeLessThanOrEqual(undo.x);
    await spaltenBearbeitenUmschalten(page);
    await expect(edit).toHaveCount(0);
    await wheel(page, 500, 6);
    const button = currentWeekButton(page);
    await expect(button).toBeVisible();
    await button.click();
    await expect(currentWeekButton(page)).toHaveCount(0, { timeout: 3000 });
    await expect(rowLabel(page, 'KW 41')).toBeInViewport();
  });
});

test.describe('r12s/p06 phone', { tag: ['@mobile', '@kopfzeile', '@handy'] }, () => {
  /** Week header of the pager: the parent of the arrow buttons. */
  const head = (page: Page): Locator => page.getByRole('button', { name: 'Vorwoche' }).locator('xpath=..');

  test('no "Heute" in the bar; off the current week "Aktuelle KW" sits beside the arrow towards it, the title keeps its place', { tag: '@smoke' }, async ({ page }) => {
    await gotoReady(page, '/');
    await expect(bar(page).getByText('Heute', { exact: true })).toHaveCount(0);
    await expect(currentWeekButton(page)).toHaveCount(0);
    const title0 = await boxOf(head(page).getByText('KW 41', { exact: true }));

    await page.getByRole('button', { name: 'Folgewoche' }).tap();
    await expect(head(page).getByText('KW 42', { exact: true })).toBeVisible();
    const button = currentWeekButton(page);
    await expect(button).toHaveAccessibleName('Aktuelle KW 41, zurück');
    const [b, prev, title] = [await boxOf(button), await boxOf(page.getByRole('button', { name: 'Vorwoche' })), await boxOf(head(page).getByText('KW 42', { exact: true }))];
    expect(b.width, 'touch target').toBeGreaterThanOrEqual(44);
    expect(b.height, 'touch target').toBeGreaterThanOrEqual(44);
    expect(b.x, 'right of the left arrow').toBeGreaterThanOrEqual(prev.x + prev.width);
    expect(b.x + b.width, 'left of the title').toBeLessThanOrEqual(title.x);
    expect(Math.abs(title.x + title.width / 2 - (title0.x + title0.width / 2)), 'title stays centred').toBeLessThanOrEqual(8);

    await button.tap();
    await expect(head(page).getByText('KW 41', { exact: true })).toBeVisible();
    await expect(currentWeekButton(page)).toHaveCount(0);

    await page.getByRole('button', { name: 'Vorwoche' }).tap();
    await expect(head(page).getByText('KW 40', { exact: true })).toBeVisible();
    await expect(currentWeekButton(page)).toHaveAccessibleName('Aktuelle KW 41, vor');
    const [r, next, t40] = [await boxOf(currentWeekButton(page)), await boxOf(page.getByRole('button', { name: 'Folgewoche' })), await boxOf(head(page).getByText('KW 40', { exact: true }))];
    expect(r.x, 'right of the title').toBeGreaterThanOrEqual(t40.x + t40.width);
    expect(r.x + r.width, 'left of the right arrow').toBeLessThanOrEqual(next.x);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  // r14-nf (Robin N305; L-78): „Rechts“ is the default again – the case switches to the other edge, „Links“
  test('"Wochenkante: Links" flips only the drag edges: the button stays beside the arrow towards the current week (P06-B1)', async ({ page }) => {
    await gotoReady(page, '/settings');
    await expect(page.getByRole('button', { name: 'Wochenkante: Rechts', exact: true }), 'the default (N305)').toHaveAttribute('aria-pressed', 'true');
    const left = page.getByRole('button', { name: 'Wochenkante: Links', exact: true });
    await left.scrollIntoViewIfNeeded();
    await left.tap();
    await expect(left).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(500); // the settings write reaches IndexedDB before the reload
    await gotoReady(page, '/');
    /** Lucide chevrons: "m15 18-6-6 6-6" = ChevronLeft, "m9 18 6-6-6-6" = ChevronRight. */
    const chevron = () => currentWeekButton(page).locator('svg path').first().getAttribute('d');

    await page.getByRole('button', { name: 'Folgewoche' }).tap();
    await expect(head(page).getByText('KW 42', { exact: true })).toBeVisible();
    await expect(currentWeekButton(page)).toHaveAccessibleName('Aktuelle KW 41, zurück');
    const [b, prev, title] = [await boxOf(currentWeekButton(page)), await boxOf(page.getByRole('button', { name: 'Vorwoche' })), await boxOf(head(page).getByText('KW 42', { exact: true }))];
    expect(b.x, 'right of "Vorwoche"').toBeGreaterThanOrEqual(prev.x + prev.width);
    expect(b.x + b.width, 'left of the title').toBeLessThanOrEqual(title.x);
    expect(await chevron(), 'points left, towards the current week').toBe('m15 18-6-6 6-6');

    await currentWeekButton(page).tap();
    await expect(head(page).getByText('KW 41', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Vorwoche' }).tap();
    await expect(head(page).getByText('KW 40', { exact: true })).toBeVisible();
    await expect(currentWeekButton(page)).toHaveAccessibleName('Aktuelle KW 41, vor');
    const [r, next] = [await boxOf(currentWeekButton(page)), await boxOf(page.getByRole('button', { name: 'Folgewoche' }))];
    expect(r.x + r.width, 'left of "Folgewoche"').toBeLessThanOrEqual(next.x);
    expect(await chevron(), 'points right, towards the current week').toBe('m9 18 6-6-6-6');
  });

  test('keyboard: Enter on "Aktuelle KW" leads back and the focus goes to the arrow beside it (P06-B3)', async ({ page }) => {
    await gotoReady(page, '/');
    await page.getByRole('button', { name: 'Folgewoche' }).tap();
    await expect(head(page).getByText('KW 42', { exact: true })).toBeVisible();
    // past the ghost-click shield after the tap (GHOST_WINDOW_MS 700): a keyboard press arrives as a click as well
    await page.waitForTimeout(800);
    await currentWeekButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(head(page).getByText('KW 41', { exact: true })).toBeVisible();
    await expect(currentWeekButton(page)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName), { timeout: 2000 }).toBe('Vorwoche');
  });

  // r13-gk2 (Robin N187; docs/runde13/n187/SPEZ.md §4.4, R5-E6): the phone's calendar head is [Heute] KW ▾ … [Tag | 3 Tage]
  // [Zeitbereiche | Stunden as a pair of symbols] – no ‹ › (the swipe and the title's jump page), the choice no longer in the bar.
  // Überholt durch N187: „‹ Aktuelle KW › in its own head; Zeitbereiche ↔ Stunden in the bar“
  // r14-gf17 (GF17 requirement 7, K16): the phone shows „Tag“ and „3 Tage“ – the jump is named „Zu heute“ (before „Zur aktuellen KW“)
  test('phone calendar: „Heute“ (Zu heute) in its own head without ‹ ›, a swipe pages; Zeitbereiche | Stunden as a pair of symbols in the head, not in the bar; nothing overflows', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const scene = page.locator('[data-tabscene="active"]');
    // r14-ka1 (E14; L-78): the phone starts with three days – the case pages by day, as before
    await scene.getByRole('button', { name: 'Tag', exact: true }).tap();
    await expect(bar(page).getByText('Heute', { exact: true })).toHaveCount(0);
    await expect(bar(page).getByRole('button', { name: /^(Stunden|Zeitbereiche) anzeigen$/ })).toHaveCount(0);
    const today = scene.getByRole('button', { name: 'Zu heute', exact: true });
    await expect(today).toBeVisible();
    for (const name of ['Tag zurück', 'Tag vor']) await expect(scene.getByRole('button', { name, exact: true }), `${name}: no arrows on the phone`).toHaveCount(0);
    // r13-gk3: „Zeitbereiche bearbeiten …“ is a row of the menu „Ansicht“ (SPEZ §3.2) – the bar's menu button is checked instead
    await expect(bar(page).getByRole('button', { name: 'Zeitbereiche bearbeiten', exact: true })).toHaveCount(0);
    const menuButton = await boxOf(bar(page).locator('[data-viewmenu]'));
    expect(menuButton.x + menuButton.width, 'the menu button inside 390 px').toBeLessThanOrEqual(390);
    expect(menuButton.height, 'the menu button: touch target').toBeGreaterThanOrEqual(44);
    // r14-ka1 (requirement 5; L-78): the pair Zeitbereiche | Stunden stands in the menu „Ansicht“ at 390 (the head has Tag | 3 Tage | Woche)
    for (const name of ['Zu heute', 'Woche']) {
      const b = await boxOf(scene.getByRole('button', { name, exact: true }));
      expect(b.x + b.width, `${name} inside 390 px`).toBeLessThanOrEqual(390);
      expect(b.height, `${name}: touch target`).toBeGreaterThanOrEqual(44);
    }
    // a swipe to the left pages one day on, „Heute“ leads back
    const body = await boxOf(scene.locator('[data-calpage="current"]').last());
    await touchDrag(page, { x: body.x + body.width - 40, y: body.y + body.height / 2 }, { x: body.x + 40, y: body.y + body.height / 2 }, { steps: 8, stepMs: 16 });
    await expect(scene.locator('[data-calpage="current"] [aria-label="Sa 10"]')).toBeVisible();
    // past the ghost-click shield after the swipe's touch (GHOST_WINDOW_MS 700), as after a tap above
    await page.waitForTimeout(800);
    await today.tap();
    await expect(scene.locator('[data-calpage="current"] [aria-label="Fr 9, heute"]')).toBeVisible();
    // r14-ka1 (requirement 5; L-78): the switch – in the menu „Ansicht“ at 390 – switches the view and shows the current one
    await kalenderModus(page, 'Stunden');
    expect(await kalenderModusJetzt(page)).toBe('Stunden');
    await kalenderModus(page, 'Zeitbereiche');
  });
});
