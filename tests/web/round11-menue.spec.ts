// Runde 11, KAL-08 „Menü über die Details“ – überholt durch Robin N056 Punkt 11 (V293, r12fs/fs8: „das ... menü rechts davon ist
// redudnant“): the details have no „⋯“ any more; iPad and phone (no right click) reach what only that menu offered in the panel
// itself – „Aktionen“ (Duplizieren, Kopie nächste Woche, Auf Pinnwand legen …) and the week list behind the middle of the week stepper.
// Checked in-flow (desktop 1440, board and calendar), as an overlay (iPad landscape 1180, touch) and as the full-screen route (phone
// 390, touch): no „Mehr“; the week list opens below its button in the window, rows 44 px at the touch, a tap beside it (no tap
// through onto the target below) and Esc close only the list, the focus goes back to its button; browser back closes the list
// with the details. The right click on a card keeps the full item menu. Touch over CDP (Input.dispatchTouchEvent).
// r13-g30 (G30-E2, a proposal of the Leitung beyond V431): behind the middle of the week stepper the date picker in „week or day“
// instead of the week list – the same rules checked for it: docked at its button in the window (as a sheet at the bottom on the
// phone), 44-px week cells at the touch, Esc and a tap beside close only it, the focus back on its button, browser back closes it
// with the details. Its own cases: tests/web/r13-g30.spec.ts.

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, onScreen, type Point, SEED_ITEM, test } from './fixtures';
import { boardPanelRight } from './leisteSeite';

/** Schutzfrist des Scrims nach dem Öffnen (useScrimGuard, SCRIM_ARM_MS = 300) plus Puffer. */
const SCRIM_ARMED_MS = 400;

const moreButton = (scope: Page | Locator) => scope.getByRole('button', { name: 'Mehr', exact: true });
const itemMenu = (page: Page) => page.getByRole('menu', { name: /^Element: / });
const weekButton = (scope: Page | Locator) => scope.getByRole('button', { name: /^Woche wählen: KW \d+ · / });
// r13-g30: the date picker in „week or day“ (a dialog) instead of the week list (a menu)
const weekMenu = (page: Page) => page.getByRole('dialog', { name: 'Woche wählen' });
// the visible details: in a tab scene (panel, overlay) or the phone's route on top of them
const detailsOf = (page: Page) => page.locator('[data-panel="details"]').filter({ visible: true }).first();
// r14-gf17 (GF17 requirement 7, K16): the names of the one table, the same in the item menu
const ACTIONS = ['Duplizieren', 'Kopie nächste Woche', 'Auf Pinnwand legen …'];

/** Ein Finger: aufsetzen, `holdMs` halten, loslassen (CDP). */
async function tapAt(page: Page, at: Point, holdMs = 60): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
    await page.waitForTimeout(holdMs);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

async function tap(page: Page, target: Locator): Promise<void> {
  const b = await boxOf(target);
  await tapAt(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
}

async function menuLabels(page: Page): Promise<string[]> {
  return itemMenu(page)
    .getByRole('menuitem')
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
}

/**
 * r13-g30: the date picker of „Woche wählen“ stands as every date picker (G26-E3): under its button (4 px), above it when there is
 * no room below, clamped when there is none on either side – left-aligned with the button or kept 8 px inside the window; below
 * 768 px a sheet at the bottom. Wholly in the window.
 */
async function expectDockedAtButton(page: Page, picker: Locator, button: Locator): Promise<void> {
  const b = await boxOf(button);
  const m = await boxOf(picker);
  const vp = page.viewportSize()!;
  const kind = await page.locator('[data-datepicker]').getAttribute('data-datepicker');
  if (vp.width < 768) expect(kind).toBe('sheet');
  else {
    expect(kind).toBe('docked');
    const below = Math.abs(m.y - (b.y + b.height + 4)) <= 1;
    const above = Math.abs(m.y + m.height - (b.y - 4)) <= 1;
    const clamped = Math.abs(m.y + m.height - (vp.height - 8)) <= 1;
    expect(below || above || clamped, 'under the button, above it, or clamped at the bottom').toBe(true);
    if (!below) expect(b.y + b.height + 4 + m.height + 8, 'not under the button only when there is no room').toBeGreaterThan(vp.height + 0.5);
    const kept = Math.abs(m.x + m.width - (vp.width - 8)) <= 1 || Math.abs(m.x - 8) <= 1;
    expect(Math.abs(m.x - b.x) <= 1 || kept, 'left-aligned with the button or kept in the window').toBe(true);
  }
  expect(m.y, 'oben im Bildschirm').toBeGreaterThanOrEqual(8 - 0.5);
  expect(m.x, 'links im Bildschirm').toBeGreaterThanOrEqual(8 - 0.5);
  expect(m.x + m.width, 'rechts im Bildschirm').toBeLessThanOrEqual(vp.width - 8 + 0.5);
  expect(m.y + m.height, 'unten im Bildschirm').toBeLessThanOrEqual(vp.height - 8 + 0.5);
}

/** The details carry no „⋯“, but the ways of the old menu: the bin, „Aktionen“ and the week list (r13-g30: the week's picker). */
async function expectNoMoreButWays(details: Locator): Promise<void> {
  await expect(moreButton(details)).toHaveCount(0);
  await expect(details.getByRole('button', { name: 'Element löschen', exact: true })).toBeVisible();
  for (const name of ACTIONS) await expect(details.getByRole('button', { name, exact: true })).toBeVisible();
  await expect(weekButton(details)).toBeVisible();
}

// -------------------------------------------------------------------------------------------------------------- Desktop

test.describe('Details ohne „⋯“ am Desktop 1440 (in-flow, Maus)', { tag: ['@desktop', '@details'] }, () => {
  test('kein „Mehr“, dafür Mülleimer, „Aktionen“ und „Woche wählen“; die Datumsauswahl öffnet unter ihrem Knopf, Esc und Klick daneben schließen nur sie', async ({ page }) => {
    await gotoReady(page, `/?item=${SEED_ITEM}`);
    const details = detailsOf(page);
    await expectNoMoreButWays(details);
    const button = weekButton(details);
    await expect(button).toHaveAttribute('aria-haspopup', 'dialog');
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await button.click();
    await expect(weekMenu(page)).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expectDockedAtButton(page, weekMenu(page), button);
    await page.screenshot({ path: test.info().outputPath('desktop-1440-wochenliste.png') });
    await page.keyboard.press('Escape');
    await expect(weekMenu(page)).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`item=${SEED_ITEM}`));

    await button.click();
    await expect(weekMenu(page)).toBeVisible();
    await page.waitForTimeout(SCRIM_ARMED_MS);
    const vp = page.viewportSize()!;
    await page.mouse.click(vp.width - 120, vp.height - 80);
    await expect(weekMenu(page)).toHaveCount(0);
    await expect(details).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`item=${SEED_ITEM}`));
  });

  // r13-g30: the picker's first focus is its field (G27-E4), ↓ goes into the grid onto the item's day or week (G30-E1)
  test('Tastatur: Enter auf der Wochenmitte öffnet die Datumsauswahl, der Fokus steht im Feld, ↓ ins Raster; Esc gibt ihn dem Knopf zurück', async ({ page }) => {
    await gotoReady(page, `/?item=${SEED_ITEM}`);
    const button = weekButton(detailsOf(page));
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(weekMenu(page)).toBeVisible();
    await expect(weekMenu(page).locator('[data-dpinput]')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(weekMenu(page).locator('[data-dpfocus="1"]')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(weekMenu(page)).toHaveCount(0);
    await expect(button).toBeFocused();
  });

  test('Rechtsklick am Kasterl zeigt weiter das volle Menü (mit „Öffnen“)', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.locator('[data-itemid]'), { inset: { top: 230, bottom: 160 } });
    await card.click({ button: 'right' });
    await expect(itemMenu(page)).toBeVisible();
    const labels = await menuLabels(page);
    expect(labels[0]).toBe('Öffnen');
    expect(labels).toContain('Titel bearbeiten');
    expect(labels).toContain('Verschieben nach …');
    // r14-gf17 (K16): the menu names the action as the details do
    expect(labels).toContain('Kopie nächste Woche');
    await page.keyboard.press('Escape');
    await expect(itemMenu(page)).toHaveCount(0);
  });

  test('Kalender: ein ausgewählter Block zeigt die Details ebenso ohne „Mehr“, mit „Aktionen“ und „Woche wählen“', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const block = await onScreen(page.locator('[data-calpage="current"] [data-itemid]'), { inset: { top: 200, bottom: 40 } });
    await block.click();
    await expect(block).toHaveAttribute('data-selected', 'true');
    // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item
    await page.keyboard.press('Escape');
    await expect(block).toHaveAttribute('data-selected', 'true');
    // r13-u2 (U-E7): the click shows the block's detail card – the details panel comes with the key I
    await page.keyboard.press('i');
    const details = detailsOf(page);
    await expectNoMoreButWays(details);
    await weekButton(details).click();
    await expect(weekMenu(page)).toBeVisible();
    await expectDockedAtButton(page, weekMenu(page), weekButton(details));
    await page.screenshot({ path: test.info().outputPath('kalender-1440-wochenliste.png') });
    await page.keyboard.press('Escape');
    await expect(weekMenu(page)).toHaveCount(0);
  });
});

// ------------------------------------------------------------------------------------------------------- iPad quer 1180

// r14-sl1 (E19, L-78): from 768 px the board's details stand beside it in the narrow stage (384 px; überholt: the 320-px overlay)
test.describe('Details ohne „⋯“ am iPad quer 1180 (neben dem Board, Touch)', { tag: ['@desktop', '@details'] }, () => {
  // r13-kl1 (KL1-E6): these cases use the board’s details on the right as their setting (left: leiste-seite.spec.ts)
  test.beforeEach(async ({ page }) => {
    await boardPanelRight(page);
  });
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true });

  test('kein „Mehr“; „Aktionen“ und Wochenmitte 44 px; die Datumsauswahl öffnet am Knopf im Bildschirm mit 44-px-KW-Zellen; Esc und ein Tipp daneben schließen nur sie (kein Durchklick)', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.locator('[data-itemid^="it-4-col-1-"]'), { inset: { top: 230, bottom: 160 } });
    const cb = await boxOf(card);
    await tapAt(page, { x: cb.x + Math.min(30, cb.width * 0.25), y: cb.y + cb.height / 2 });
    const overlay = page.locator('[data-tabscene="active"] [data-side="details"]');
    await expect(overlay).toBeVisible();
    // r12s/p08: the panel slides in (260 ms) – measure its buttons once it stands; r13-g5 (Robin N083/V408): at the right edge
    await expect(overlay).toHaveAttribute('data-sidestate', 'open');
    await expect(page.locator('[data-overlay="details"]'), 'r14-sl1: no overlay over the board').toHaveCount(0);
    await expect.poll(async () => Math.round((await boxOf(overlay)).x)).toBe(1180 - 384);
    await expectNoMoreButWays(overlay);
    for (const name of ACTIONS) expect((await boxOf(overlay.getByRole('button', { name, exact: true }))).height, `${name}: Touch-Ziel`).toBeGreaterThanOrEqual(43.5);
    const button = weekButton(overlay);
    expect((await boxOf(button)).height, 'Wochenmitte: Touch-Ziel').toBeGreaterThanOrEqual(42);

    await tap(page, button);
    await expect(weekMenu(page)).toBeVisible();
    await expectDockedAtButton(page, weekMenu(page), button);
    for (const kw of await weekMenu(page).locator('[data-dpkw]').all()) {
      const k = await boxOf(kw);
      expect(Math.min(k.width, k.height)).toBeGreaterThanOrEqual(44);
    }
    // der Geisterklick des öffnenden Tipps schließt die Liste nicht
    await page.waitForTimeout(SCRIM_ARMED_MS);
    await expect(weekMenu(page)).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('ipad-1180-wochenliste.png') });

    // Esc (Tastatur am iPad) schließt nur die Liste, das Overlay bleibt
    await page.keyboard.press('Escape');
    await expect(weekMenu(page)).toHaveCount(0);
    await expect(overlay).toBeVisible();

    // Tipp daneben auf ein anderes Kasterl: nur die Liste schließt – kein Durchklick (Auswahl und Details bleiben beim alten)
    const title = overlay.getByRole('button', { name: /^Titel ändern: / });
    const titleBefore = (await title.getAttribute('aria-label'))!;
    const other = await onScreen(page.locator('[data-itemid^="it-4-col-2-"]'), { inset: { top: 230, bottom: 160 } });
    const ob = await boxOf(other);
    const otherAt = { x: ob.x + Math.min(30, ob.width * 0.25), y: ob.y + ob.height / 2 };
    await tap(page, button);
    await expect(weekMenu(page)).toBeVisible();
    await page.waitForTimeout(SCRIM_ARMED_MS);
    const menuBox = await boxOf(weekMenu(page));
    expect(!(otherAt.x >= menuBox.x && otherAt.x <= menuBox.x + menuBox.width && otherAt.y >= menuBox.y && otherAt.y <= menuBox.y + menuBox.height), 'Tipp liegt neben der Liste').toBe(true);
    await tapAt(page, otherAt);
    await expect(weekMenu(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    await expect(overlay).toBeVisible();
    await expect(title).toHaveAttribute('aria-label', titleBefore);
    await expect(other).not.toHaveAttribute('aria-label', /ausgewählt/);
  });
});

// --------------------------------------------------------------------------------------------------------------- Handy

test.describe('Details ohne „⋯“ am Handy 390 (Vollbild-Route, Touch)', { tag: ['@mobile', '@details', '@handy'] }, () => {
  test('kein „Mehr“; die Datumsauswahl steht als Blatt im Bildschirm; ein Tipp daneben schließt nur sie', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.getByRole('button', { name: /, Interessen\/Projekte$/ }), { inset: { top: 150, bottom: 160 }, hitTest: false });
    const cb = await boxOf(card);
    await tapAt(page, { x: cb.x + 30, y: cb.y + cb.height / 2 });
    await expect(page).toHaveURL(/\/item\//);
    const url = page.url();
    await page.waitForTimeout(SCRIM_ARMED_MS); // Schutzzeit der Route nach dem Öffnen (D12)
    const details = detailsOf(page);
    await expectNoMoreButWays(details);
    const button = weekButton(details);
    await tap(page, button);
    await expect(weekMenu(page)).toBeVisible();
    await expectDockedAtButton(page, weekMenu(page), button);
    await page.waitForTimeout(SCRIM_ARMED_MS);
    await expect(weekMenu(page)).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('handy-390-wochenliste.png') });

    // Tipp daneben auf „Woche zurück“ (über dem Blatt unten – sonst oben auf die Seite): nur die Auswahl schließt, die Woche bleibt
    // (kein Durchklick)
    const weekBack = details.getByRole('button', { name: 'Woche zurück', exact: true });
    const weekBefore = await button.getAttribute('aria-label');
    const wb = await boxOf(weekBack);
    const backAt = { x: wb.x + wb.width / 2, y: wb.y + wb.height / 2 };
    const menuBox = await boxOf(weekMenu(page));
    const outside = !(backAt.x >= menuBox.x && backAt.x <= menuBox.x + menuBox.width && backAt.y >= menuBox.y && backAt.y <= menuBox.y + menuBox.height);
    const at = outside ? backAt : { x: 195, y: menuBox.y > 200 ? 60 : 800 };
    await tapAt(page, at);
    await expect(weekMenu(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    await expect(page).toHaveURL(url);
    await expect(button).toHaveAttribute('aria-label', weekBefore!);
  });

  // Prüfung (menue-details B1, still a rule for the week's picker, r13-g30): a window over vanished details would move an item no one sees
  test('Browser-Zurück bei offener Woche wählen: die Details schließen und die Datumsauswahl mit ihnen (Board)', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.getByRole('button', { name: /, Interessen\/Projekte$/ }), { inset: { top: 150, bottom: 160 }, hitTest: false });
    const cb = await boxOf(card);
    await tapAt(page, { x: cb.x + 30, y: cb.y + cb.height / 2 });
    await expect(page).toHaveURL(/\/item\//);
    await page.waitForTimeout(SCRIM_ARMED_MS);
    await tap(page, weekButton(detailsOf(page)));
    await expect(weekMenu(page)).toBeVisible();
    await page.waitForTimeout(SCRIM_ARMED_MS);

    await page.goBack();
    await expect(page).not.toHaveURL(/\/item\//);
    await expect(weekMenu(page)).toHaveCount(0);
    // auch kein spätes Wiederauftauchen
    await page.waitForTimeout(400);
    await expect(weekMenu(page)).toHaveCount(0);
  });

  test('Browser-Zurück bei offener Woche wählen: auch im Kalender schließt sie mit den Details', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const block = await onScreen(page.locator('[data-tabscene="active"] [data-calpage="current"] [data-itemid]'), { inset: { top: 160, bottom: 60 } });
    const bb = await boxOf(block);
    await tapAt(page, { x: bb.x + 20, y: bb.y + bb.height / 2 });
    await expect(page).toHaveURL(/\/item\//);
    await page.waitForTimeout(SCRIM_ARMED_MS);
    await tap(page, weekButton(detailsOf(page)));
    await expect(weekMenu(page)).toBeVisible();
    await page.waitForTimeout(SCRIM_ARMED_MS);

    await page.goBack();
    await expect(page).toHaveURL(/\/calendar$/);
    await expect(weekMenu(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    await expect(weekMenu(page)).toHaveCount(0);
  });
});

// ------------------------------------------------------------------------------------- Prüfung 11c: Kleinkram der Menüs

const avatarButton = (page: Page) => page.getByRole('button', { name: /^Konto und Einstellungen/ });
const shortcutsDialog = (page: Page) => page.getByRole('dialog', { name: 'Tastenkürzel' });

/** Wer hat den Fokus? aria-label des aktiven Elements, sonst sein Tag; „BODY“ heißt: Fokus verloren. */
function activeName(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.activeElement;
    return !el || el === document.body ? 'BODY' : (el.getAttribute('aria-label') ?? el.tagName);
  });
}

test.describe('Tastenkürzel-Dialog: Überschriften, Touch-Hinweis, Fokus zurück zum Avatar', { tag: ['@desktop', '@kopfzeile', '@navigation'] }, () => {
  test('Gruppentitel sind Überschriften, normal geschrieben (versal nur per Stil); der Touch-Weg über die Details steht dabei', async ({ page }) => {
    await gotoReady(page, '/');
    await avatarButton(page).click();
    await page.getByRole('menuitem', { name: 'Tastenkürzel' }).click();
    const dialog = shortcutsDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { level: 2, name: 'Tastenkürzel', exact: true })).toBeVisible();
    const groups = dialog.getByRole('heading', { level: 3 });
    // r12s/p06: Gruppe „Bearbeiten (Spalten)“ für den Modus hinter dem Knopf „Bearbeiten“
    // r12c/p16a: „Editor & Dateien“ und „Markdown schreiben“ (Auftrag 16a Anf. 4b: Einträge im Tastenkürzel-Dialog)
    // r12c/p17b: „Pinnwand“ (Auftrag 17b Anf. 7: Tastenkürzel-Dialog ergänzt)
    // r13-gk3: the view's name (Robin N187); r14-ze (N315): „Markdown“, and the group „Markdown schreiben“ is „Text schreiben“
    await expect(groups).toHaveText(['Allgemein', 'Ausgewähltes Element', 'Kalender', 'Markdown', 'Pinnwand', 'Text schreiben', 'Bearbeiten (Spalten)', 'Mit der Maus', 'Am Touch', 'Mit der Tastatur ziehen']);
    expect(await groups.evaluateAll((els) => els.map((e) => e.getAttribute('role')))).toEqual(Array(10).fill('heading'));
    // Name für Bedienhilfen und Text normal geschrieben, die Versalien setzt der Stil
    await expect(dialog.getByRole('heading', { name: 'Kalender', exact: true })).toBeVisible();
    await expect(groups.nth(2)).toHaveCSS('text-transform', 'uppercase');
    await expect(dialog.getByText('KALENDER', { exact: true })).toHaveCount(0);
    // r12fs/fs8 (Robin N056 point 11): the touch's way is the details themselves, no „⋯“ any more
    // r14-gf17 (GF17 requirement 7, K16): the chips by the one table of names
    // r14-kl (Robin N224 question 9, E4): the calendar's card carries them as well, with „Wiederholen“ (L-78: the old text without it)
    await expect(dialog.getByText('Duplizieren · Kopie nächste Woche · Auf Pinnwand legen … · Wiederholen · Woche wählen (statt Rechtsklick)', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Details', { exact: true })).toBeVisible();
    // r14-bg (E31, N237; L-78: the key before „Karte“): the calendar's card is the „Detailkarte“
    await expect(dialog.getByText('Detailkarte', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Karte', { exact: true })).toHaveCount(0);
    await expect(dialog.getByText('⋯', { exact: true })).toHaveCount(0);
    // R13-U13-B2: the menu „Ansicht“ has no key – no key box with its name, its row shows the keys that work inside it;
    // r14-gf17 (GF17 requirement 6, K15): the overruled chip „Ansicht ▾“ is named nowhere – its way is „rechts oben“
    await expect(dialog.getByText(/Ansicht ▾/)).toHaveCount(0);
    // R14-GF17-G6: the bar shows the symbol of sliders there, no word – the hint names it
    await expect(dialog.getByText(/^Im Menü „Ansicht“ hinter dem Reglersymbol rechts oben \(Board und Kalender\): wandern und schalten/)).toBeVisible();
    await expect(dialog.getByText('Spalte ausblenden (wieder einblenden: Menü „Ansicht“ hinter dem Reglersymbol rechts oben)', { exact: true })).toBeVisible();
  });

  test('per Maus geöffnet: Esc, „Schließen“ und Klick daneben geben den Fokus an den Avatar zurück – auch nach der Ausblende', async ({ page }) => {
    await gotoReady(page, '/');
    const avatar = avatarButton(page);
    const avatarName = (await avatar.getAttribute('aria-label'))!;
    const closings: [string, () => Promise<void>][] = [
      ['Esc', () => page.keyboard.press('Escape')],
      ['Schließen', () => shortcutsDialog(page).getByRole('button', { name: 'Schließen', exact: true }).click()],
      ['Klick daneben', () => page.mouse.click(40, page.viewportSize()!.height - 40)],
    ];
    for (const [how, close] of closings) {
      await avatar.click();
      await page.getByRole('menuitem', { name: 'Tastenkürzel' }).click();
      await expect(shortcutsDialog(page)).toBeVisible();
      await page.waitForTimeout(SCRIM_ARMED_MS); // Einblende (250 ms) und Schonfrist des Scrims vorbei
      await close();
      await expect(shortcutsDialog(page)).toHaveCount(0);
      await expect.poll(() => activeName(page), `${how}: Fokus am Avatar`).toBe(avatarName);
      // nicht nur kurz: nach der Ausblende des Modals (250 ms) fiel er bisher auf body
      await page.waitForTimeout(500);
      expect(await activeName(page), `${how}: Fokus bleibt am Avatar`).toBe(avatarName);
    }
  });

  test('per Tastatur: Enter auf „Tastenkürzel“, Esc – der Fokus steht danach am Avatar und bleibt dort', async ({ page }) => {
    await gotoReady(page, '/');
    const avatar = avatarButton(page);
    await avatar.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Einstellungen' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(shortcutsDialog(page)).toBeVisible();
    await expect(shortcutsDialog(page).getByRole('button', { name: 'Schließen', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(shortcutsDialog(page)).toHaveCount(0);
    await expect(avatar).toBeFocused();
    await page.waitForTimeout(500);
    await expect(avatar).toBeFocused();
    // der Fokus steht wirklich dort: Enter öffnet das Konto-Menü wieder
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu', { name: 'Konto' })).toBeVisible();
  });
});

test.describe('Element-Menü, dessen Element verschwindet', { tag: ['@desktop', '@details', '@board'] }, () => {
  test('Wiederholen löscht das Element bei offenem Menü: das Menü schließt, Rückgängig holt das Element ohne Menü zurück', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.locator('[data-itemid]'), { inset: { top: 230, bottom: 160 } });
    const id = (await card.getAttribute('data-itemid'))!;
    const item = page.locator(`[data-itemid="${id}"]`).filter({ visible: true });
    // löschen und zurückholen: danach steht das Löschen als Wiederholen bereit
    await item.focus();
    await page.keyboard.press('Delete');
    // r13-u4 (U-E9): Entf asks at the card or block, the second Entf confirms
    await expect(page.locator('[data-confirm="item"]')).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(item).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(item).toHaveCount(1);
    await item.click({ button: 'right' });
    await expect(itemMenu(page)).toBeVisible();
    // Wiederholen löscht es bei offenem Menü (wie ein Löschen über Sync)
    await page.keyboard.press('Control+y');
    await expect(item).toHaveCount(0);
    await expect(itemMenu(page)).toHaveCount(0);
    // Rückgängig holt das Element zurück – das Menü bleibt zu (die Anfrage stand bisher im Store und öffnete es wieder)
    await page.keyboard.press('Control+z');
    await expect(item).toHaveCount(1);
    await page.waitForTimeout(400);
    await expect(itemMenu(page)).toHaveCount(0);
  });
});
