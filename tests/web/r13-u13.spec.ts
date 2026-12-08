// Paket r13-u13 – Menü „Ansicht“ (Robin N061 V341, N074 Frage 18 „Menü „Ansicht““; U-E15), seit r13-gk3 das Menü jeder Seite
// hinter dem nackten Symbolknopf rechts in der Kopfzeile (Robin N187 „Macht da einfach ein Standard-Einstellungsmenü, das sich pro
// Seite einfach ändert, ganz rechts“; docs/runde13/n187/SPEZ.md §3). desktop (Maus 1440): das Menü von Board und Kalender hält
// „Erledigte anzeigen“ mit Zahl und jede Spalte mit Haken, rechtsbündig mit dem Knopf und 6 px unter der Haarlinie; ein Schalter
// wirkt im offenen Menü, der Punkt am Knopf sagt, dass etwas ausgeblendet ist, und nichts in der Leiste rückt dabei; Tastatur und
// Esc. ipad (Touch 820): Menü per Tipp mit 44-px-Zeilen, „Mehrere auswählen“ im Board-Menü. mobile (390): das Menü auch am Handy.
// Überholt durch N187 (L-78, je Fall neu gefasst): „Ansicht ▾“ als Chip vorn im Reiter (U13, KZ1), „der Reiter beginnt in allen
// vier Ansichten auf demselben Pixel“ (jetzt: der Menüknopf steht in allen fünf Ansichten auf demselben Pixel), am Handy „kein
// Ansicht, die Leiste behält Auswählen“ (jetzt: das Menü, darin „Mehrere auswählen“).

import type { Locator, Page } from '@playwright/test';

import { ansicht, ansichtMenueKnopf, kopfzeile } from './ansicht';
import { expect, gotoReady, SEED_COLUMNS, test } from './fixtures';
import { expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const viewButton = (page: Page) => ansichtMenueKnopf(page);
const menu = (page: Page) => page.getByRole('menu', { name: 'Ansicht', exact: true });
const doneRow = (page: Page) => menu(page).getByRole('menuitemcheckbox', { name: /^Erledigte anzeigen/ });
const columnRow = (page: Page, name: string) => menu(page).getByRole('menuitemcheckbox', { name: new RegExp(`^Spalte ${name.replace(/[/]/g, '\\/')}`) });
const dot = (page: Page) => kopfzeile(page).locator('[data-menudot]');
const head = (page: Page, name: string) => page.locator(`${SCENE} [data-colhead]`).filter({ hasText: name });

/** Done cards of the board in view (their name ends in „, erledigt“). */
const doneCards = (page: Page) =>
  page.evaluate(
    (scene) =>
      [...document.querySelectorAll(`${scene} [data-itemid]`)].filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && /, erledigt/.test(e.getAttribute('aria-label') ?? '');
      }).length,
    SCENE,
  );

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const boxOf = async (l: Locator): Promise<Box> => {
  const b = (await l.boundingBox())!;
  return { x: b.x, y: b.y, w: b.width, h: b.height };
};

/** Every control of the bar (tabs and buttons) with its box – what must not move. */
async function barShape(page: Page): Promise<{ name: string; box: Box }[]> {
  return kopfzeile(page).evaluate((toolbar) =>
    [...toolbar.querySelectorAll<HTMLElement>('[role="button"], [role="tab"]')]
      .filter((b) => b.getBoundingClientRect().width > 0)
      .map((b) => {
        const r = b.getBoundingClientRect();
        return { name: (b.getAttribute('aria-label') ?? '').replace(/^Ansicht\b(?! wechseln).*$/, 'Ansicht'), box: { x: r.x, y: r.y, w: r.width, h: r.height } };
      }),
  );
}

async function press(page: Page, l: Locator): Promise<void> {
  if (test.info().project.use.hasTouch) await l.tap();
  else await l.click();
}

test.describe('r13-u13 Maus 1440: Menü „Ansicht“ in Board und Kalender', { tag: ['@desktop', '@kopfzeile'] }, () => {
  test('Board: das Menü hält „Erledigte anzeigen“ mit Zahl und jede Spalte mit Haken, rechtsbündig mit dem Knopf, 6 px unter der Haarlinie', async ({ page }) => {
    await gotoReady(page, '/');
    await expect(kopfzeile(page).getByRole('button', { name: /Erledigte ausblenden|Spalten? ausgeblendet, Liste öffnen/ })).toHaveCount(0);
    await expect(viewButton(page)).toHaveAttribute('aria-haspopup', 'menu');
    await expect(viewButton(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(viewButton(page)).toHaveAttribute('title', 'Ansicht anpassen');
    await expect(dot(page)).toHaveCount(0);

    await viewButton(page).click();
    await expect(menu(page)).toBeVisible();
    await expect(viewButton(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(doneRow(page)).toHaveAttribute('aria-checked', 'true');
    const doneName = (await doneRow(page).getAttribute('aria-label')) ?? '';
    expect(doneName).toMatch(/^Erledigte anzeigen, \d+ erledigte$/);
    // the number stands visibly in the row
    const count = doneName.match(/\d+/)![0];
    await expect(doneRow(page)).toContainText(count);
    for (const name of SEED_COLUMNS) await expect(columnRow(page, name), name).toHaveAttribute('aria-checked', 'true');
    await expect(menu(page).getByText('Spalten', { exact: true })).toBeVisible();
    const b = await boxOf(viewButton(page));
    const m = await boxOf(menu(page));
    const bar = await boxOf(kopfzeile(page));
    expect(Math.abs(m.x + m.w - (b.x + b.w)), `right-aligned with the button: button ${JSON.stringify(b)}, menu ${JSON.stringify(m)}`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(m.y - (bar.y + bar.h + 6)), '6 px under the hairline').toBeLessThanOrEqual(0.5);
    // Sammelrunde Los 1.0.2-C (R14-SCHLUSS-B-P2, L-78; überholt: 288 from 768 px): one width in every format and view
    expect(m.w).toBe(320);
  });

  test('Erledigte umschalten: der Schalter wirkt im offenen Menü, die Erledigten gehen und kommen, der Punkt zeigt es – nichts in der Leiste rückt', async ({ page }) => {
    await gotoReady(page, '/');
    const rest = await barShape(page);
    expect(await doneCards(page), 'the seed shows done cards in view').toBeGreaterThan(0);
    await viewButton(page).click();
    await doneRow(page).click();
    // the menu stays open: a switch
    await expect(menu(page)).toBeVisible();
    await expect(doneRow(page)).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => doneCards(page)).toBe(0);
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
    await expect(viewButton(page)).toBeFocused();
    await expect(dot(page)).toHaveCount(1);
    await expect(viewButton(page)).toHaveAttribute('aria-label', 'Ansicht – Erledigte ausgeblendet');
    // the dot lies over the button's corner: no control moves
    expect(await barShape(page)).toEqual(rest);
    // the dot (SPEZ §2.2): 6 px in accent with a 2-px ring in the bar's tone (10 × 10), 7 px from the button's top and right edge
    const d = await boxOf(dot(page));
    const btn = await boxOf(viewButton(page));
    expect({ w: d.w, h: d.h }).toEqual({ w: 10, h: 10 });
    expect(Math.abs(d.y + 2 - (btn.y + 7)), 'its top 7 px from the button`s').toBeLessThanOrEqual(0.5);
    expect(Math.abs(btn.x + btn.w - 7 - (d.x + d.w - 2)), 'its right edge 7 px from the button`s').toBeLessThanOrEqual(0.5);
    // and back
    await viewButton(page).click();
    await doneRow(page).click();
    await expect(doneRow(page)).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => doneCards(page)).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect(dot(page)).toHaveCount(0);
    await expect(viewButton(page)).toHaveAttribute('aria-label', 'Ansicht');
  });

  test('Spalte aus- und einblenden im Menü; die letzte sichtbare bleibt; Board und Kalender teilen den Punkt', async ({ page }) => {
    await gotoReady(page, '/');
    const [first, ...others] = SEED_COLUMNS;
    await expect(head(page, first).first()).toBeVisible();
    await viewButton(page).click();
    await columnRow(page, first).click();
    await expect(columnRow(page, first)).toHaveAttribute('aria-checked', 'false');
    await expect(head(page, first)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(viewButton(page)).toHaveAttribute('aria-label', 'Ansicht – 1 Spalte ausgeblendet');
    await expect(dot(page)).toHaveCount(1);
    // the calendar shares the setting: its button carries the dot too
    await ansicht(page, 'Kalender');
    await expect(viewButton(page)).toHaveAttribute('aria-label', 'Ansicht – 1 Spalte ausgeblendet');
    await expect(dot(page)).toHaveCount(1);
    // the last shown column stays: hide all others, its row is dimmed
    await viewButton(page).click();
    for (const name of others.slice(0, -1)) await columnRow(page, name).click();
    const last = others[others.length - 1];
    await expect(columnRow(page, last)).toHaveAttribute('aria-disabled', 'true');
    await expect(columnRow(page, last)).toHaveAttribute('aria-checked', 'true');
    // show them all again (einblenden) – the dot goes
    for (const name of [first, ...others.slice(0, -1)]) await columnRow(page, name).click();
    for (const name of SEED_COLUMNS) await expect(columnRow(page, name)).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(dot(page)).toHaveCount(0);
    await ansicht(page, 'Wochenboard');
    await expect(head(page, first).first()).toBeVisible();
  });

  // SPEZ §3.1: the button always on the same pixel – in all five views (on the day plan disabled, so nothing moves)
  test('Kalender: sein Menü wie im Board und dazu „Zeitbereiche bearbeiten …“; der Menüknopf steht in allen fünf Ansichten auf demselben Pixel', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect(page.locator(`${SCENE} [data-calhead]`).getByRole('button', { name: 'Zeitbereiche anzeigen', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await viewButton(page).click();
    await expect(doneRow(page)).toBeVisible();
    for (const name of SEED_COLUMNS) await expect(columnRow(page, name)).toBeVisible();
    await expect(menu(page).getByRole('menuitem', { name: 'Zeitbereiche bearbeiten …' })).toBeVisible();
    await page.keyboard.press('Escape');
    const at = [await boxOf(viewButton(page))];
    for (const name of ['Tagesplan', 'Wochenboard', 'Pinnwand', 'Markdown'] as const) {
      await ansicht(page, name);
      at.push(await boxOf(viewButton(page)));
    }
    for (const b of at) expect(b, `the menu button ${JSON.stringify(at)}`).toEqual(at[0]);
  });

  test('Tastatur: Enter öffnet, Pfeile wandern, Enter schaltet im offenen Menü, Esc schließt und gibt den Fokus zurück', async ({ page }) => {
    await gotoReady(page, '/');
    await viewButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(menu(page)).toBeVisible();
    // r13-gk3: the board's menu starts with „Spalten bearbeiten …“ (SPEZ §3.2)
    await expect(menu(page).getByRole('menuitem', { name: 'Spalten bearbeiten …' })).toBeFocused();
    // r14-hw Nachbesserung (R14-HW-B2, N222; L-78): „Woche wählen …“ follows the modes, before the rule
    await page.keyboard.press('ArrowDown');
    await expect(menu(page).getByRole('menuitem', { name: 'Woche wählen …' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(doneRow(page)).toBeFocused();
    // r13-g32: „Kurznotizen im Kasterl“ follows the done row
    await page.keyboard.press('ArrowDown');
    // r14-bg (E31, N237; L-78: before „Kurznotizen im Kasterl“)
    await expect(menu(page).getByRole('menuitemcheckbox', { name: 'Kurznotizen im Element' })).toBeFocused();
    // r13-kl1/gk3: then „Details-Seite“ – its switch's two sides are the next radio items, before the columns
    await page.keyboard.press('ArrowDown');
    await expect(menu(page).getByRole('menuitemradio', { name: 'Details links' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu(page).getByRole('menuitemradio', { name: 'Details rechts' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(columnRow(page, SEED_COLUMNS[0])).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(columnRow(page, SEED_COLUMNS[0])).toHaveAttribute('aria-checked', 'false');
    await expect(menu(page)).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(columnRow(page, SEED_COLUMNS[0])).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(menu(page)).toHaveCount(0);
    await expect(viewButton(page)).toBeFocused();
  });
});

test.describe('r13-u13 iPad (Touch 820): Menü per Tipp', { tag: ['@ipad', '@kopfzeile'] }, () => {
  test('Board: der Menüknopf ein 44-px-Ziel; Menü per Tipp mit „Mehrere auswählen“, Erledigte und Spalte umschalten, Punkt', async ({ page }) => {
    await gotoReady(page, '/');
    await expectTouchZiel(viewButton(page), 44, { name: '820 Menüknopf' });
    await press(page, viewButton(page));
    await expect(menu(page)).toBeVisible();
    await expect(menu(page).getByRole('menuitem', { name: 'Mehrere auswählen' })).toBeVisible();
    await press(page, doneRow(page));
    await expect(doneRow(page)).toHaveAttribute('aria-checked', 'false');
    await press(page, columnRow(page, SEED_COLUMNS[1]));
    await expect(columnRow(page, SEED_COLUMNS[1])).toHaveAttribute('aria-checked', 'false');
    await page.keyboard.press('Escape');
    await expect(dot(page)).toHaveCount(1);
    await expect(viewButton(page)).toHaveAttribute('aria-label', 'Ansicht – Erledigte und 1 Spalte ausgeblendet');
    // einblenden again
    await press(page, viewButton(page));
    await press(page, columnRow(page, SEED_COLUMNS[1]));
    await press(page, doneRow(page));
    await page.keyboard.press('Escape');
    await expect(dot(page)).toHaveCount(0);
    await expect(head(page, SEED_COLUMNS[1]).first()).toBeVisible();
  });
});

test.describe('r13-u13 Handy 390: das Menü auch am Handy', { tag: ['@mobile', '@kopfzeile'] }, () => {
  test('Board und Kalender: der Menüknopf in der Leiste, sie passt; das Menü per Tipp, Erledigte umschalten, Punkt', async ({ page }) => {
    for (const url of ['/', '/calendar']) {
      await gotoReady(page, url);
      await expect(viewButton(page)).toBeVisible();
      await expectTouchZiel(viewButton(page), 44, { name: `390 ${url} Menüknopf` });
      const right = await kopfzeile(page).evaluate((t) => Math.max(...[...t.querySelectorAll('[role="button"]')].map((b) => b.getBoundingClientRect().right)));
      expect(right, url).toBeLessThanOrEqual(390);
    }
    await gotoReady(page, '/');
    await press(page, viewButton(page));
    await expect(menu(page).getByRole('menuitem', { name: 'Mehrere auswählen' })).toBeVisible();
    await press(page, doneRow(page));
    await expect(doneRow(page)).toHaveAttribute('aria-checked', 'false');
    await page.keyboard.press('Escape');
    await expect(dot(page)).toHaveCount(1);
    await press(page, viewButton(page));
    await press(page, doneRow(page));
    await page.keyboard.press('Escape');
    await expect(dot(page)).toHaveCount(0);
  });
});
