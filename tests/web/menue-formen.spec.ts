// Small forms in menus (Paket r14-kw, Auftrag runde14-1.1-marke-1; R14-SCHLUSS-P1, R14-MF-B3, R14-MW-G5, P63):
// - a list of time ranges to choose from keeps the check's column in every row: the times end on one line, chosen or not;
// - a menu the window cuts ends in the middle of a row (40 to 60 % of it in sight), one that stands whole is as high as its rows;
// - the sheet „Verschieben nach“ writes „KW n“ in the mono face of the week titles, its boxes stay where they were;
// - the pinboards' list starts at the left edge of its island, 4 px below it.
// Scene: the seed's week 41 replaced by four elements, the third in the range „Nachmittagsschicht“ (13:00–17:00).

import type { Locator, Page } from '@playwright/test';

import { ansichtMenue } from './ansicht';
import { boxOf, expect, fitCanvas, gotoReady, holdPointOf, holdUntilLifted, onScreen, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
const item = (id: string, n: number, extra: object = {}) => ({ id, title: `Element ${n}`, columnId: 'col-1', week: '2026-W41', sortKey: `a${n}`, createdAt: T, updatedAt: T, ...extra });
const ITEMS = [item('mf-1', 1), item('mf-2', 2, { date: '2026-10-08' }), item('mf-3', 3, { date: '2026-10-08', timeRangeId: 'tr-nachmittag' }), item('mf-4', 4, { date: '2026-10-08', timeRangeId: 'tr-nachmittag' })];

async function scene(page: Page, path: string): Promise<void> {
  await gotoReady(page, '/?seed=42&weeks=2&cols=4&perCell=3');
  await page.evaluate(
    (rows) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'recurrences', 'recurrence_days'], 'readwrite');
          tx.objectStore('items').clear();
          tx.objectStore('recurrences').clear();
          tx.objectStore('recurrence_days').clear();
          for (const r of rows) tx.objectStore('items').put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    ITEMS,
  );
  await gotoReady(page, path);
  await page.waitForTimeout(300);
}

/** The seed's pinboard, its cards in the picture. */
async function pinboard(page: Page): Promise<void> {
  await page.goto('/pinnwand');
  await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThan(0);
}

const coarse = (page: Page) => page.evaluate(() => matchMedia('(pointer: coarse)').matches);
async function press(page: Page, target: Locator): Promise<void> {
  if (await coarse(page)) await target.tap();
  else await target.click();
}

/** Where each row's times end, which row is chosen, and how far the check's column reaches behind them. */
async function timesOf(menu: Locator): Promise<{ right: number; chosen: boolean; end: number }[]> {
  return menu.locator('[role="menuitemradio"]').evaluateAll((rows) =>
    rows
      .map((row) => {
        const time = [...row.querySelectorAll('*')].find((e) => e.childElementCount === 0 && /^\d{1,2}(:\d\d)?–\d{1,2}(:\d\d)?$/.test(e.textContent ?? ''));
        if (!time) return null;
        const range = document.createRange();
        range.selectNodeContents(time);
        return { right: range.getBoundingClientRect().right, chosen: row.getAttribute('aria-checked') === 'true', end: row.getBoundingClientRect().right };
      })
      .filter((x): x is { right: number; chosen: boolean; end: number } => x !== null),
  );
}

async function expectOneLine(menu: Locator, what: string): Promise<void> {
  const times = await timesOf(menu);
  expect(times.length, `${what}: Bereiche mit Zeiten`).toBeGreaterThanOrEqual(3);
  expect(times.filter((t) => t.chosen), `${what}: einer ist gewählt`).toHaveLength(1);
  const rights = times.map((t) => t.right);
  expect(Math.max(...rights) - Math.min(...rights), `${what}: die Uhrzeiten enden auf einer Kante`).toBeLessThanOrEqual(0.5);
  // the check's 15 px, its gap and the row's padding stand behind every time
  for (const t of times) expect(t.end - t.right, `${what}: die Spalte des Hakens ist frei`).toBeGreaterThanOrEqual(15 + 10 + 10 - 1);
}

test.describe('Wahl-Untermenü „Zeitbereich“: die Spalte des Hakens steht in jeder Zeile', { tag: ['@desktop', '@ipad', '@pinnwand', '@board', '@menue'] }, () => {
  test('Felder einer Element-Karte auf der Pinnwand: die Uhrzeiten enden auf derselben Kante (± 0,5 px)', async ({ page }) => {
    await pinboard(page);
    await fitCanvas(page);
    const card = page.locator(`${SCENE} [data-canvascard][data-cardkind="item"]`).first();
    const id = (await card.getAttribute('data-canvascard'))!;
    const box = await boxOf(card);
    if (await coarse(page)) await card.tap({ position: { x: 16, y: Math.max(12, box.height - 12) } });
    else await card.click({ position: { x: 16, y: Math.max(12, box.height - 12) } });
    const chip = page.locator(`${SCENE} [data-cardfields="${id}"]`).getByRole('button', { name: /^Felder: / });
    const open = async (row: RegExp) => {
      await press(page, chip);
      await press(page, page.getByRole('menuitem', { name: row }).filter({ visible: true }).first());
      return page.getByRole('menu').filter({ visible: true }).last();
    };
    // a day and the second range first
    await press(page, (await open(/^Tag/)).getByRole('menuitemradio').nth(3));
    await press(page, (await open(/^Zeitbereich/)).getByRole('menuitemradio').nth(1));
    const menu = await open(/^Zeitbereich/);
    await expect(menu.getByRole('menuitemradio').nth(1)).toHaveAttribute('aria-checked', 'true');
    await expectOneLine(menu, 'Pinnwand');
    if (await coarse(page)) {
      for (const row of await menu.getByRole('menuitemradio').all()) await expectTouchZiel(row, 44, { name: 'Zeile' });
    }
    for (const name of ['Vormittag', 'Keiner']) await expectLesbar(menu.getByText(name, { exact: true }), { name, ausnahme: { pruefung: 'breite', grund: 'der Name steht ganz in einer Zeile' } });
  });
});

test.describe('Wahl-Untermenüs der Mehrfachauswahl', { tag: ['@desktop', '@board', '@menue'] }, () => {
  test('Zeitbereich, Tag und Woche: jede Zeile hält die Spalte des Hakens', async ({ page }) => {
    await scene(page, '/');
    for (const id of ['mf-3', 'mf-4']) await page.locator(`${SCENE} [data-itemid="${id}"]`).first().click({ modifiers: ['Control'] });
    await page.getByRole('button', { name: /^Verschieben/ }).filter({ visible: true }).first().click();
    const main = page.getByRole('menu', { name: 'Verschieben nach …' });
    await expect(main).toBeVisible();
    await main.getByRole('menuitem', { name: 'Zeitbereich' }).click();
    const ranges = page.getByRole('menu', { name: 'Zeitbereich' });
    await expectOneLine(ranges, 'Mehrfachauswahl');
    for (const name of ['Tag', 'Woche', 'Spalte']) {
      await main.getByRole('menuitem', { name, exact: true }).click();
      const menu = page.getByRole('menu', { name, exact: true });
      await expect(menu).toBeVisible();
      // every choice: its words (name, hint) end on one line before the check's column
      const ends = await menu.locator('[role="menuitemradio"]').evaluateAll((rows) => rows.map((r) => ({ words: (r.lastElementChild!.previousElementSibling as HTMLElement).getBoundingClientRect().right, tail: r.lastElementChild!.getBoundingClientRect().width })));
      expect(ends.length).toBeGreaterThan(1);
      for (const e of ends) expect(e.tail, `${name}: Spalte des Hakens`).toBe(15);
      expect(Math.max(...ends.map((e) => e.words)) - Math.min(...ends.map((e) => e.words)), `${name}: eine Kante`).toBeLessThanOrEqual(0.5);
    }
  });

  test('„Wann“ der Detailkarte im Kalender: Bereiche und „Uhrzeit …“ auf einer Kante', async ({ page }) => {
    await scene(page, '/calendar');
    await page.locator(`${SCENE} [data-calpage="current"] [data-itemid="mf-3"]`).first().click();
    const card = page.locator(`${SCENE} [data-detailcard]`).first();
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: /^Zeit: / }).click();
    const menu = page.getByRole('menu').filter({ visible: true }).last();
    await expect(menu).toBeVisible();
    await expectOneLine(menu, 'Detailkarte');
  });
});

/** How much of the last row in sight of an open, cut menu shows (its rows scroll); undefined: the menu stands whole. */
async function lastRowShown(menu: Locator): Promise<number | undefined> {
  return menu.evaluate((el) => {
    const area = [...el.querySelectorAll<HTMLElement>('[data-scrollarea]')].find((e) => e.scrollHeight - e.clientHeight >= 1);
    if (!area) return undefined;
    const end = area.getBoundingClientRect().bottom;
    const rows = [...area.querySelectorAll('[role^="menuitem"]')].map((r) => r.getBoundingClientRect()).filter((r) => r.top < end);
    const last = rows.reduce((a, b) => (b.top > a.top ? b : a));
    return (end - last.top) / last.height;
  });
}

test.describe('Gekürztes Menü: die letzte Zeile ist angeschnitten', { tag: ['@mobile', '@kalender', '@menue'] }, () => {
  test('Kalender „Ansicht“ am Handy quer: 40 bis 60 % der letzten Zeile, unter dem Knopf, der letzte Eintrag erreichbar', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await gotoReady(page, '/calendar');
    const menu = await ansichtMenue(page);
    const shown = await lastRowShown(menu);
    expect(shown, 'das Menü ist gekürzt').toBeDefined();
    expect(shown!).toBeGreaterThanOrEqual(0.4);
    expect(shown!).toBeLessThanOrEqual(0.6);
    // R14-KW-G3: the half row ends right at the menu's rounded foot – under it only the border, no empty strip (before: 7 px)
    const strip = await menu.evaluate((el) => el.getBoundingClientRect().bottom - [...el.querySelectorAll<HTMLElement>('[data-scrollarea]')].find((e) => e.scrollHeight - e.clientHeight >= 1)!.getBoundingClientRect().bottom);
    expect(strip, 'unter der halben Zeile nur der Rand').toBeLessThanOrEqual(1.5);
    const b = await boxOf(menu);
    expect(b.y + b.height).toBeLessThanOrEqual(390 - 8 + 0.5);
    const last = menu.locator('[role^="menuitem"]').last();
    await last.scrollIntoViewIfNeeded();
    const l = await boxOf(last);
    expect(l.y + l.height).toBeLessThanOrEqual(b.y + b.height + 0.5);
  });
});

test.describe('Ungekürztes Menü: so hoch wie seine Zeilen', { tag: ['@desktop', '@ipad', '@kalender', '@menue'] }, () => {
  test('Kalender „Ansicht“ mit Platz: nichts gekürzt, nichts rollt', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const menu = await ansichtMenue(page);
    expect(await lastRowShown(menu)).toBeUndefined();
    const tall = await menu.evaluate((el) => ({ height: el.getBoundingClientRect().height, last: [...el.querySelectorAll('[role^="menuitem"]')].pop()!.getBoundingClientRect().bottom - el.getBoundingClientRect().top }));
    expect(tall.height - tall.last, 'der Rahmen endet nach der letzten Zeile').toBeLessThanOrEqual(7.5);
  });
});

test.describe('Gekürztes Kartenmenü der Pinnwand', { tag: ['@ipad', '@pinnwand', '@menue'] }, () => {
  test('1180 × 560: gekürzt, 40 bis 60 % der letzten Zeile', async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 560 });
    await pinboard(page);
    await fitCanvas(page);
    const card = page.locator(`${SCENE} [data-canvascard][data-cardkind="item"]`).first();
    const id = (await card.getAttribute('data-canvascard'))!;
    const box = await boxOf(card);
    await card.tap({ position: { x: 16, y: Math.max(8, box.height - 8) } });
    await page.locator(`${SCENE} [data-cardmenu="${id}"]`).getByRole('button', { name: 'Kartenmenü' }).tap();
    const menu = page.getByRole('menu', { name: /^Karte:/ });
    await expect(menu).toBeVisible();
    const shown = await lastRowShown(menu);
    expect(shown, 'das Menü ist gekürzt').toBeDefined();
    expect(shown!).toBeGreaterThanOrEqual(0.4);
    expect(shown!).toBeLessThanOrEqual(0.6);
  });
});

test.describe('Liste der Pinnwände an ihrer Insel (P63)', { tag: ['@desktop', '@ipad', '@tablet', '@pinnwand', '@menue'] }, () => {
  test('beginnt an der linken Kante der Insel, 4 px darunter', async ({ page }) => {
    await pinboard(page);
    const island = page.locator(`${SCENE} [data-canvasisland="picker"]`);
    const b = await boxOf(island);
    await press(page, island.getByRole('button', { name: /^Pinnwände:/ }));
    const m = await boxOf(page.getByRole('menu', { name: 'Pinnwände', exact: true }));
    expect(Math.abs(m.x - b.x)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(m.y - (b.y + b.height) - 4)).toBeLessThanOrEqual(0.5);
  });
});

test.describe('Blatt „Verschieben nach“: „KW n“ in der Schreibmaschinenschrift', { tag: ['@desktop', '@ipad', '@mobile', '@kalender', '@menue'] }, () => {
  test('die Schrift des Wochentitels; der Montag darunter bleibt in der Textschrift, jede Zelle ganz lesbar', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const card = await onScreen(page.locator(`${SCENE} [data-calpage="current"] [data-itemid][data-calhover]`));
    if (await coarse(page)) {
      const at = await holdPointOf(card);
      const cdp = await page.context().newCDPSession(page);
      try {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
        expect(await holdUntilLifted(page), 'Halten hebt').toBe(true);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } finally {
        await cdp.detach();
      }
      await expect(page.getByRole('menuitem', { name: 'Verschieben nach …' }).filter({ visible: true }).first()).toBeVisible();
      await page.waitForTimeout(400); // the scrim's arm time after the finger
    } else await card.click({ button: 'right', position: { x: 12, y: 12 } });
    await press(page, page.getByRole('menuitem', { name: 'Verschieben nach …' }).filter({ visible: true }).first());
    const sheet = page.getByRole('dialog', { name: 'Verschieben nach', exact: true });
    await expect(sheet).toBeVisible();
    const cells = sheet.getByRole('button', { name: /^KW \d+ ·/ });
    await expect(cells).toHaveCount(5);
    for (const cell of await cells.all()) {
      const faces = await cell.evaluate((el) => [...el.querySelectorAll('*')].filter((e) => e.childElementCount === 0 && (e.textContent ?? '') !== '').map((e) => ({ text: e.textContent!, face: getComputedStyle(e).fontFamily })));
      expect(faces[0].text).toMatch(/^KW \d+$/);
      expect(faces[0].face, faces[0].text).toContain('JetBrainsMono');
      expect(faces[1].face, faces[1].text).toContain('Inter');
      await expectLesbar(cell.getByText(faces[0].text, { exact: true }), { name: faces[0].text, ausnahme: { pruefung: 'breite', grund: 'eine Zelle der Wochen-Leiste, ein Wort in einer Zeile' } });
      if (await coarse(page)) await expectTouchZiel(cell, 44, { name: faces[0].text });
    }
  });
});
