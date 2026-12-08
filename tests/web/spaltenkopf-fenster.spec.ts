// Fächer und Kategorien am Spaltenkopf verwalten (r14-kg1, Auftrag runde14-1.1-marke-2 Paket KG1, ME15; Robin N319 „Spaltenkopf.
// Keine Ahnung. Entscheide dich da einfach selbst“, „krasser Unterschied zwischen Handy und normal“; N314: die Links „Fächer …“ und
// „Kategorien …“ fallen aus den Details):
// - das Menü am Spaltenkopf: Umbenennen, Spalte ausblenden · Fächer bearbeiten, Kategorien bearbeiten · Spalten bearbeiten (ab 768 px),
//   Spalten verwalten – mit zwei Linien;
// - die Zeile öffnet das vorhandene Fenster dieser Spalte: ab 768 px unter dem Spaltenkopf (deckt ihn nicht, ragt nie aus dem Bild,
//   auch bei der letzten Spalte und gescrolltem Board), am Handy als Blatt von unten; der Bearbeitungsmodus geht nicht an;
// - nach „Fertig“ und nach Esc steht das Board wie vorher: Bildlauf gleich, kein zweites „Fertig“ in der Kopfzeile;
// - das Öffnen des Menüs zeichnet das Board nicht neu (Render-Probe); am Touch jede Zeile 44 px hoch, Texte ganz.

import type { CDPSession, Locator, Page } from '@playwright/test';

import { fertigKnopf } from './ansicht';
import { boxOf, columnHeader, expect, gotoReady, installRenderCounter, onScreen, type Point, readRenderCount, startRenderCount, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const ROWS_WIDE = ['Umbenennen', 'Spalte ausblenden', 'Fächer bearbeiten', 'Kategorien bearbeiten', 'Spalten bearbeiten', 'Spalten verwalten'];
const ROWS_PHONE = ['Umbenennen', 'Spalte ausblenden', 'Fächer bearbeiten', 'Kategorien bearbeiten', 'Spalten verwalten'];

const columnMenu = (page: Page, name: string): Locator => page.getByRole('menu', { name: `Spalte: ${name}` });
const partWindow = (page: Page, part: 'Fächer' | 'Kategorien', name: string): Locator => page.getByRole('dialog', { name: `${part} · ${name}`, exact: true });

/** A finger held `holdMs` at `at` (CDP), then lifted. */
async function hold(page: Page, at: Point, holdMs: number): Promise<void> {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
    await page.waitForTimeout(holdMs);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/** The board's scroll offsets (the active scene's scroll areas). */
async function boardScroll(page: Page): Promise<number[]> {
  return page.evaluate((scene) => [...document.querySelectorAll(`${scene} [data-scrollarea], ${scene} *`)].filter((e) => (e as HTMLElement).scrollLeft > 0 || (e as HTMLElement).scrollTop > 0).map((e) => Math.round((e as HTMLElement).scrollLeft * 10 + (e as HTMLElement).scrollTop)), SCENE);
}

/** The menu's rows in order (their names), and where a line stands between two rows (a gap of more than 2 px). */
async function menuRows(menu: Locator): Promise<{ names: string[]; linesBefore: string[] }> {
  const items = await menu.getByRole('menuitem').all();
  const names: string[] = [];
  const linesBefore: string[] = [];
  let lastBottom: number | undefined;
  for (const it of items) {
    const name = (await it.getAttribute('aria-label')) ?? (await it.innerText()).split('\n')[0].trim();
    const b = await boxOf(it);
    if (lastBottom !== undefined && b.y - lastBottom > 2) linesBefore.push(name);
    lastBottom = b.y + b.height;
    names.push(name.replace(/\s+H$/, ''));
  }
  return { names, linesBefore };
}

/** The top bar's „Fertig“ (the edit mode's button) – none while only a window is open. */
const barDone = (page: Page): Locator => fertigKnopf(page);

// ── desktop ──

test.describe('Menü am Spaltenkopf, Maus 1440', { tag: ['@desktop', '@board', '@spalten'] }, () => {
  test('Rechtsklick: die Zeilen in ihrer Reihenfolge mit zwei Linien; „Kategorien bearbeiten“ öffnet das Fenster unter dem Kopf, der Modus bleibt aus; Esc: Board wie vorher', async ({ page }) => {
    await gotoReady(page, '/');
    const head = columnHeader(page, 'Medizin');
    const before = await boardScroll(page);
    await head.click({ button: 'right', position: { x: 60, y: 20 } });
    const menu = columnMenu(page, 'Medizin');
    await expect(menu).toBeVisible();
    const rows = await menuRows(menu);
    expect(rows.names).toEqual(ROWS_WIDE);
    expect(rows.linesBefore, 'Linien vor „Fächer bearbeiten“ und „Spalten bearbeiten“').toEqual(['Fächer bearbeiten', 'Spalten bearbeiten']);
    for (const name of ROWS_WIDE) await expectLesbar(menu.getByRole('menuitem', { name, exact: true }).getByText(name, { exact: true }), { name });
    await menu.getByRole('menuitem', { name: 'Kategorien bearbeiten', exact: true }).click();
    await expect(menu).toHaveCount(0);
    const win = partWindow(page, 'Kategorien', 'Medizin');
    await expect(win).toBeVisible();
    const w = await boxOf(win);
    const h = await boxOf(head);
    const vp = page.viewportSize()!;
    expect(w.y, 'das Fenster unter dem Kopf, es verdeckt ihn nicht').toBeGreaterThanOrEqual(h.y + h.height - 0.5);
    expect(w.x).toBeGreaterThanOrEqual(0);
    expect(w.x + w.width).toBeLessThanOrEqual(vp.width);
    expect(w.y + w.height).toBeLessThanOrEqual(vp.height);
    await expect(barDone(page), 'kein Bearbeitungsmodus').toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(win).toHaveCount(0);
    expect(await boardScroll(page), 'Bildlauf gleich').toEqual(before);
    await expect(barDone(page)).toHaveCount(0);
  });

  test('„Fächer bearbeiten“: ein Fach anlegen, „Fertig“ schließt nur das Fenster; Bildlauf gleich, kein zweites „Fertig“', async ({ page }) => {
    await gotoReady(page, '/');
    const before = await boardScroll(page);
    await columnHeader(page, 'Medizin').click({ button: 'right', position: { x: 60, y: 20 } });
    await columnMenu(page, 'Medizin').getByRole('menuitem', { name: 'Fächer bearbeiten', exact: true }).click();
    const win = partWindow(page, 'Fächer', 'Medizin');
    await expect(win).toBeVisible();
    await win.getByRole('button', { name: 'Fertig', exact: true }).click();
    await expect(win).toHaveCount(0);
    expect(await boardScroll(page), 'Bildlauf gleich').toEqual(before);
    await expect(barDone(page), 'kein zweites „Fertig“ in der Kopfzeile').toHaveCount(0);
    // in the window all stays as it was: „Eigene“ makes the first compartment, the board shows its row
    await columnHeader(page, 'Medizin').click({ button: 'right', position: { x: 60, y: 20 } });
    await columnMenu(page, 'Medizin').getByRole('menuitem', { name: 'Fächer bearbeiten', exact: true }).click();
    await expect(win).toBeVisible();
    await win.getByRole('radio', { name: 'Eigene' }).click();
    await expect(win.getByRole('radio', { name: 'Eigene' })).toBeChecked();
    await win.getByRole('button', { name: 'Fertig', exact: true }).click();
    await expect(win).toHaveCount(0);
    await expect(barDone(page)).toHaveCount(0);
  });

  test('letzte Spalte, Board waagrecht gescrollt (1024 breit): das Fenster ragt nie aus dem Bild', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await gotoReady(page, '/');
    const heads = page.locator(`${SCENE} [data-colhead]`);
    const last = heads.last();
    await last.scrollIntoViewIfNeeded();
    const name = ((await last.locator('[aria-label^="Spalte "]').first().getAttribute('aria-label')) ?? '').replace(/^Spalte /, '').replace(/, \d+ offen$/, '');
    const before = await boardScroll(page);
    await columnHeader(page, name).click({ button: 'right', position: { x: 30, y: 20 } });
    await columnMenu(page, name).getByRole('menuitem', { name: 'Kategorien bearbeiten', exact: true }).click();
    const win = partWindow(page, 'Kategorien', name);
    await expect(win).toBeVisible();
    const w = await boxOf(win);
    expect(w.x).toBeGreaterThanOrEqual(0);
    expect(w.x + w.width).toBeLessThanOrEqual(1024);
    expect(w.y + w.height).toBeLessThanOrEqual(768);
    const h = await boxOf(columnHeader(page, name));
    expect(w.y, 'unter dem Kopf').toBeGreaterThanOrEqual(h.y + h.height - 0.5);
    await win.getByRole('button', { name: 'Fertig', exact: true }).click();
    await expect(win).toHaveCount(0);
    expect(await boardScroll(page), 'Bildlauf gleich').toEqual(before);
  });

  test('das Öffnen des Menüs zeichnet das Board nicht neu (Render-Probe; Gegenfall: das Fenster am Kopf)', async ({ page }) => {
    await installRenderCounter(page, ['Board', 'WeekRowImpl', 'CardImpl', 'HeadCell', 'ColumnMenuHost']);
    await gotoReady(page, '/');
    await startRenderCount(page);
    await columnHeader(page, 'Medizin').click({ button: 'right', position: { x: 60, y: 20 } });
    await expect(columnMenu(page, 'Medizin')).toBeVisible();
    const n = await readRenderCount(page);
    test.info().annotations.push({ type: 'renders-menue', description: JSON.stringify(n) });
    expect(n.ColumnMenuHost ?? 0, 'Gegenfall: der Host zeichnet').toBeGreaterThan(0);
    expect(n.Board ?? 0, 'das Board nicht').toBe(0);
    expect(n.WeekRowImpl ?? 0).toBe(0);
    expect(n.CardImpl ?? 0).toBe(0);
    expect(n.HeadCell ?? 0).toBe(0);
  });

  // Sammelrunde 1.1-M (R14-KG1-B4): the second half of the title is checked too – in the columns edit mode a right click on the
  // column's name opens no menu (before only the double click was checked)
  test('Doppelklick benennt weiter um; im Bearbeitungsmodus öffnet das Menü nicht', async ({ page }) => {
    await gotoReady(page, '/');
    await columnHeader(page, 'Medizin').dblclick({ position: { x: 60, y: 20 } });
    await expect(page.locator(`${SCENE} [data-colinput]`).filter({ visible: true })).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator(`${SCENE} [data-colinput]`).filter({ visible: true })).toHaveCount(0);
    // the mode from the head's menu, then a right click on the column's name field
    await columnHeader(page, 'Medizin').click({ button: 'right', position: { x: 60, y: 20 } });
    await columnMenu(page, 'Medizin').getByRole('menuitem', { name: 'Spalten bearbeiten', exact: true }).click();
    await expect(barDone(page)).toBeVisible();
    const nameField = page.locator(`${SCENE} input[aria-label="Spaltenname Medizin"]`).filter({ visible: true }).first();
    await expect(nameField).toBeVisible();
    await nameField.click({ button: 'right' });
    await page.waitForTimeout(300);
    await expect(page.getByRole('menu', { name: /^Spalte: / }), 'im Bearbeitungsmodus kein Menü am Kopf').toHaveCount(0);
    await barDone(page).click();
    await expect(barDone(page)).toHaveCount(0);
  });

  // Sammelrunde 1.1-M (R14-KG1-B4): the focus goes back to where it was before the menu – the column's head (the right click put
  // it there), after Esc in the window and after its „Fertig“ (before KG1 a spec checked „Esc gives the focus to the link“)
  test('nach dem Fenster hat der Spaltenkopf den Fokus: nach Esc und nach „Fertig“', async ({ page }) => {
    await gotoReady(page, '/');
    const focusLabel = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');
    for (const [part, close] of [
      ['Kategorien', 'Escape'],
      ['Fächer', 'Fertig'],
    ] as const) {
      await columnHeader(page, 'Medizin').click({ button: 'right', position: { x: 60, y: 20 } });
      await columnMenu(page, 'Medizin').getByRole('menuitem', { name: `${part} bearbeiten`, exact: true }).click();
      const win = partWindow(page, part, 'Medizin');
      await expect(win).toBeVisible();
      if (close === 'Escape') await page.keyboard.press('Escape');
      else await win.getByRole('button', { name: 'Fertig', exact: true }).click();
      await expect(win).toHaveCount(0);
      await expect.poll(focusLabel, { message: `${part}, ${close}: der Fokus am Spaltenkopf` }).toMatch(/^Spalte Medizin, /);
    }
  });
});

// ── iPad upright ──

test.describe('Menü am Spaltenkopf, iPad hoch 820', { tag: ['@ipad', '@board', '@spalten'] }, () => {
  test('Halten: Zeilen 44 px, Texte ganz; „Kategorien bearbeiten“ öffnet das Fenster unter dem Kopf; „Fertig“ schließt, Board wie vorher', async ({ page }) => {
    await gotoReady(page, '/');
    const head = columnHeader(page, 'Medizin');
    const b = await boxOf(head);
    const before = await boardScroll(page);
    await hold(page, { x: b.x + Math.min(60, b.width / 2), y: b.y + b.height / 2 }, 750);
    const menu = columnMenu(page, 'Medizin');
    await expect(menu).toBeVisible();
    await page.waitForTimeout(400);
    expect((await menuRows(menu)).names).toEqual(ROWS_WIDE);
    for (const name of ROWS_WIDE) {
      const row = menu.getByRole('menuitem', { name, exact: true });
      await expectTouchZiel(row, 44, { name });
      await expectLesbar(row.getByText(name, { exact: true }), { name });
    }
    await menu.getByRole('menuitem', { name: 'Kategorien bearbeiten', exact: true }).tap();
    const win = partWindow(page, 'Kategorien', 'Medizin');
    await expect(win).toBeVisible();
    const w = await boxOf(win);
    expect(w.y, 'unter dem Kopf').toBeGreaterThanOrEqual(b.y + b.height - 0.5);
    expect(w.x + w.width).toBeLessThanOrEqual(820);
    await win.getByRole('button', { name: 'Fertig', exact: true }).tap();
    await expect(win).toHaveCount(0);
    expect(await boardScroll(page)).toEqual(before);
    await expect(barDone(page)).toHaveCount(0);
  });
});

// ── phone ──

test.describe('Menü am Spaltentitel, Handy 390', { tag: ['@mobile', '@handy', '@spalten'] }, () => {
  test('Halten am Spaltentitel: ohne „Spalten bearbeiten“; „Kategorien bearbeiten“ öffnet das Blatt von unten, „Schließen“ schließt nur das Blatt', async ({ page }) => {
    await gotoReady(page, '/');
    const title = await onScreen(page.locator(`[data-mpage="${W41}"] [role="button"][aria-label="Medizin, ausgeklappt"]`));
    const b = await boxOf(title);
    await hold(page, { x: b.x + Math.min(60, b.width / 2), y: b.y + b.height / 2 }, 750);
    const menu = columnMenu(page, 'Medizin');
    await expect(menu).toBeVisible();
    await page.waitForTimeout(400);
    expect((await menuRows(menu)).names).toEqual(ROWS_PHONE);
    for (const name of ROWS_PHONE) await expectTouchZiel(menu.getByRole('menuitem', { name, exact: true }), 44, { name });
    await menu.getByRole('menuitem', { name: 'Kategorien bearbeiten', exact: true }).tap();
    const win = partWindow(page, 'Kategorien', 'Medizin');
    await expect(win).toBeVisible();
    await expect(win).toHaveAttribute('data-partsheet', '1');
    const vp = page.viewportSize()!;
    const s = await boxOf(win);
    expect(Math.round(s.width), 'über die Breite (8 px Rand)').toBe(vp.width - 16);
    await win.getByRole('button', { name: 'Kategorien von „Medizin“ schließen' }).tap();
    await expect(win).toHaveCount(0);
    await expect(page).toHaveURL(/\/$|\/\?/);
    await expect(page.locator(`[data-mpage="${W41}"] [aria-label="Medizin, ausgeklappt"]`)).toHaveCount(1);
  });
});
