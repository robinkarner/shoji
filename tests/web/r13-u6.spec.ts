// Paket r13-u6 – Termin ohne Haken (Auftrag runde13-oberflaeche, Paket U6; U-E10; Robin N061 V329, N072 Frage 11). Geprüft im
// Browser, Maus 1440 × 900, dazu das Handy (390 × 844, Touch):
// - Alle vier Wege machen ein Kasterl zum Termin und zurück: Rechtsklick › „Als Termin“ / „Als Aufgabe“, Taste K, der Schalter
//   „Aufgabe · Termin“ in den Details (Tooltip mit K; seit r13-g8 im Kopf statt unter der Spalte), der Knopf in der Detailkarte
//   des Kalenders.
// - Zeichen statt Kreis: am Kasterl, am Ablage-Chip und an der Elementkarte der Pinnwand steht das leise Kalender-Zeichen genau an
//   der Stelle des Kreises (Mitte ± 1 px), die Titelbreite und die Höhe bleiben; ein Druck auf das Zeichen gehört dem Kasterl
//   (wählt, zieht). Ein Kalender-Block zeigt weder Kreis noch Zeichen, sein Titel bekommt die 18 px des Kreises.
// - Nie erledigt: D wirkt nicht (leiser Toast „Termine werden nicht abgehakt“), das Menü hat kein „Erledigt“; K auf einer
//   erledigten Aufgabe nimmt den Haken im selben Rückgängig-Eintrag mit (der Toast sagt es), ein Rückgängig bringt beides zurück;
//   „Erledigte ausblenden“ lässt den Termin stehen; ein Termin eines vergangenen Tages ist leiser (Titel wie ein erledigter, ink2).
// - Handy: das Kasterl zeigt das Zeichen statt des Kreises, der Schalter steht auf der Details-Seite.

import type { Locator, Page } from '@playwright/test';

import { boxOf, columnHeader, expect, expectAddress, gotoReady, mouseDrag, onScreen, type Point, SEED_COLUMNS, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const toast = (page: Page) => page.getByRole('alert');
const menuItem = (page: Page, name: string) => page.getByRole('menuitem', { name, exact: true });
const checkboxOf = (page: Page, id: string, scope = SCENE) => page.locator(`${scope} [data-checkfor="${id}"]`);
const markOf = (page: Page, id: string, scope = SCENE) => page.locator(`${scope} [data-eventmark="${id}"]`);
const details = (page: Page) => page.locator('[data-panel="details"]').filter({ visible: true }).first();

const TASK = 'u6-task';
const DONE = 'u6-done';
const PAST = 'u6-past';
const BLOCK = 'u6-block';

interface StoredItem {
  id: string;
  kind?: string;
  doneAt?: number;
  columnId: string;
}

/** Records of a store of the app's database. */
async function readStore<T>(page: Page, store: string): Promise<T[]> {
  return page.evaluate(
    (name) =>
      new Promise<T[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction(name, 'readonly').objectStore(name).getAll();
          all.onsuccess = () => {
            resolve(all.result as T[]);
            db.close();
          };
          all.onerror = () => reject(all.error);
        };
      }),
    store,
  );
}
const stored = async (page: Page, id: string) => (await readStore<StoredItem>(page, 'items')).find((i) => i.id === id);

/** Puts records into a store of the database (the app reads them on its next start). */
async function putRecords(page: Page, store: string, records: object[]): Promise<void> {
  await page.evaluate(
    ({ name, rows }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(name, 'readwrite');
          for (const r of rows) tx.objectStore(name).put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { name: store, rows: records },
  );
}

/**
 * Items of their own in KW 41 (Friday 9 October is today) in the first column: an open task without a day (also the tray's chip
 * in the calendar), a done task, an appointment of a past day (Monday) and a timed task on Wednesday (a block in the hour grid).
 */
async function seed(page: Page, url: string): Promise<{ columnId: string; secondColumnId: string }> {
  await gotoReady(page, url);
  const columns = (await readStore<{ id: string; order: number }>(page, 'columns')).sort((a, b) => a.order - b.order);
  const at = Date.now();
  const base = { columnId: columns[0].id, week: '2026-W41', createdAt: at, updatedAt: at };
  await putRecords(page, 'items', [
    { ...base, id: TASK, title: 'Zahnarzt anrufen', sortKey: 'a0' },
    { ...base, id: DONE, title: 'Rechnung zahlen', sortKey: 'a1', doneAt: at - 60_000 },
    { ...base, id: PAST, title: 'Elternabend', sortKey: 'a2', kind: 'event', date: '2026-10-05' },
    { ...base, id: BLOCK, title: 'Physiotherapie', sortKey: 'a3', date: '2026-10-07', start: '10:00', end: '11:00' },
  ]);
  await page.reload();
  await page.waitForFunction(() => /KW \d+/.test(document.body?.innerText ?? ''), null, { timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  return { columnId: columns[0].id, secondColumnId: columns[1].id };
}

/** Centre of a box. */
async function centre(loc: Locator): Promise<Point> {
  const b = await boxOf(loc);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** Centre of the checkbox's drawn circle (its ring), not of its hit area. */
async function ringCentre(box: Locator): Promise<Point> {
  return box.evaluate((el) => {
    const ring = [...el.querySelectorAll<HTMLElement>('div')].find((d) => parseFloat(getComputedStyle(d).borderTopWidth) > 0) ?? (el as HTMLElement);
    const r = ring.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
}

/** A board card's title box and the card's height. */
async function cardShape(card: Locator): Promise<{ titleWidth: number; height: number }> {
  return card.evaluate((el) => {
    const title = el.querySelector('[data-cardtitle]') as HTMLElement;
    return { titleWidth: title.getBoundingClientRect().width, height: el.getBoundingClientRect().height };
  });
}

const near = (a: Point, b: Point) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/**
 * A picture of the changed place for the record (test output; the record keeps a copy): the box of `loc` with 6 px around it,
 * `height` caps it, `withLoc` joins a second box.
 */
async function shot(page: Page, loc: Locator, name: string, height = 0, withLoc?: Locator): Promise<void> {
  const a = await boxOf(loc);
  const b = withLoc ? await boxOf(withLoc) : a;
  const x = Math.max(0, Math.min(a.x, b.x) - 6);
  const y = Math.max(0, Math.min(a.y, b.y) - 6);
  const r = Math.max(a.x + a.width, b.x + b.width) + 6;
  const btm = Math.max(a.y + a.height, b.y + b.height) + 6;
  await page.screenshot({ path: test.info().outputPath(name), clip: { x, y, width: r - x, height: height > 0 ? Math.min(height, btm - y) : btm - y } });
}

/** The element stands still over three frames (the details glide away, the board's columns follow). */
async function standing(loc: Locator): Promise<void> {
  await expect
    .poll(() =>
      loc.evaluate(
        (el) =>
          new Promise<boolean>((resolve) => {
            const a = el.getBoundingClientRect();
            requestAnimationFrame(() =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => {
                  const b = el.getBoundingClientRect();
                  resolve(Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5);
                }),
              ),
            );
          }),
      ),
    )
    .toBe(true);
}

test.describe('r13-u6 Maus: Kasterl im Board', { tag: ['@desktop', '@board'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('Rechtsklick › „Als Termin“: das Zeichen steht an der Stelle des Kreises, Titelbreite und Höhe bleiben; ein Druck darauf gehört dem Kasterl; Rückgängig bringt den Kreis', async ({ page }) => {
    const { secondColumnId } = await seed(page, '/');
    const card = await onScreen(page.locator(`${SCENE} [data-itemid="${TASK}"][data-inline="1"]`), { inset: { top: 120, bottom: 120 } });
    const box = checkboxOf(page, TASK);
    await expect(box).toBeVisible();
    const circle = await ringCentre(box);
    const before = await cardShape(card);
    await shot(page, card, 'kasterl-vorher.png');
    await card.click({ button: 'right', position: { x: 30, y: 10 } });
    await menuItem(page, 'Als Termin').click();
    await expect(toast(page)).toContainText('Als Termin');
    await expect.poll(async () => (await stored(page, TASK))?.kind).toBe('event');
    // the sign instead of the circle, at the circle's place; the title keeps its width and the card its height
    await expect(markOf(page, TASK)).toBeVisible();
    await expect(box).toHaveCount(0);
    expect(near(await centre(markOf(page, TASK)), circle), 'Zeichen an der Stelle des Kreises').toBeLessThanOrEqual(1);
    const after = await cardShape(card);
    expect(Math.abs(after.titleWidth - before.titleWidth), 'Titelbreite').toBeLessThanOrEqual(0.5);
    expect(Math.abs(after.height - before.height), 'Höhe').toBeLessThanOrEqual(0.5);
    await expect(card).toHaveAttribute('aria-label', /Zahnarzt anrufen, Termin/);
    await shot(page, card, 'kasterl-nachher.png');
    // a press on the sign is the card's: it selects …
    const sign = await centre(markOf(page, TASK));
    await page.mouse.click(sign.x, sign.y);
    await expectAddress(page, new RegExp(`item=${TASK}`));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect.poll(() => new URL(page.url()).search).not.toContain('item=');
    await standing(markOf(page, TASK));
    // … and a drag from it moves the card (into the next column, same week)
    const target = await centre(columnHeader(page, 'Medizin'));
    const from = await centre(markOf(page, TASK));
    await mouseDrag(page, from, { x: target.x, y: from.y });
    await expect.poll(async () => (await stored(page, TASK))?.columnId).toBe(secondColumnId);
    await page.keyboard.press('Control+z'); // the move
    await expect.poll(async () => (await stored(page, TASK))?.columnId).not.toBe(secondColumnId);
    await page.keyboard.press('Control+z'); // the kind
    await expect.poll(async () => (await stored(page, TASK))?.kind).toBeUndefined();
    await expect(checkboxOf(page, TASK)).toBeVisible();
    await expect(markOf(page, TASK)).toHaveCount(0);
  });

  test('ein Termin wird nie erledigt: D wirkt nicht (leiser Toast), das Menü zeigt kein „Erledigt“, „Als Aufgabe“ macht ihn zurück', async ({ page }) => {
    await seed(page, '/');
    const card = await onScreen(page.locator(`${SCENE} [data-itemid="${PAST}"][data-inline="1"]`), { inset: { top: 120, bottom: 120 } });
    await expect(markOf(page, PAST)).toBeVisible();
    await expect(checkboxOf(page, PAST)).toHaveCount(0);
    await card.focus();
    await page.keyboard.press('d');
    await expect(toast(page)).toContainText('Termine werden nicht abgehakt');
    await expect(toast(page).getByRole('button', { name: 'Rückgängig' })).toHaveCount(0);
    expect((await stored(page, PAST))?.doneAt).toBeUndefined();
    await card.click({ button: 'right', position: { x: 30, y: 10 } });
    await expect(menuItem(page, 'Als Aufgabe')).toBeVisible();
    await expect(menuItem(page, 'Erledigt')).toHaveCount(0);
    await expect(menuItem(page, 'Als Termin')).toHaveCount(0);
    await menuItem(page, 'Als Aufgabe').click();
    await expect.poll(async () => (await stored(page, PAST))?.kind).toBeUndefined();
    await expect(checkboxOf(page, PAST)).toBeVisible();
  });

  test('K macht eine erledigte Aufgabe zum Termin: der Haken geht im selben Rückgängig-Eintrag, der Toast sagt es; ein Rückgängig bringt beides', async ({ page }) => {
    await seed(page, '/');
    const card = await onScreen(page.locator(`${SCENE} [data-itemid="${DONE}"][data-inline="1"]`), { inset: { top: 120, bottom: 120 } });
    const doneAt = (await stored(page, DONE))?.doneAt;
    expect(doneAt).toBeDefined();
    await card.focus();
    await page.keyboard.press('k');
    await expect(toast(page)).toContainText('Als Termin – nicht mehr erledigt');
    await expect.poll(async () => (await stored(page, DONE))?.kind).toBe('event');
    expect((await stored(page, DONE))?.doneAt).toBeUndefined();
    await expect(markOf(page, DONE)).toBeVisible();
    // the title is no longer struck through
    await expect(card.locator('[data-cardtitle]')).not.toHaveCSS('text-decoration-line', 'line-through');
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await stored(page, DONE))?.kind).toBeUndefined();
    expect((await stored(page, DONE))?.doneAt).toBe(doneAt);
    await expect(checkboxOf(page, DONE)).toHaveAttribute('aria-checked', 'true');
  });

  test('„Erledigte ausblenden“ lässt den Termin stehen; ein Termin eines vergangenen Tages ist leiser (Titel wie ein erledigter)', async ({ page }) => {
    await seed(page, '/');
    const ink = (id: string) => page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"] [data-cardtitle]`).first().evaluate((el) => getComputedStyle(el).color);
    const [open, done, past] = [await ink(TASK), await ink(DONE), await ink(PAST)];
    expect(past, 'vergangener Termin in ink2 wie ein erledigter').toBe(done);
    expect(past).not.toBe(open);
    await expect(page.locator(`${SCENE} [data-itemid="${PAST}"][data-inline="1"] [data-cardtitle]`).first()).not.toHaveCSS('text-decoration-line', 'line-through');
    // r13-u13: the switch „Erledigte anzeigen“ in the menu „Ansicht ▾“
    await page.locator(SCENE).getByRole('button', { name: /^Ansicht(?! wechseln)/ }).first().click();
    await page.getByRole('menu', { name: 'Ansicht' }).getByRole('menuitemcheckbox', { name: /^Erledigte anzeigen/ }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator(`${SCENE} [data-itemid="${DONE}"][data-inline="1"]`)).toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-itemid="${PAST}"][data-inline="1"]`).first()).toBeVisible();
    await expect(page.locator(`${SCENE} [data-itemid="${TASK}"][data-inline="1"]`).first()).toBeVisible();
  });

  test('R13-U6-B2: ein Termin mit altem Haken (alte Kopie, Import) liest sich offen – Titel in ink ohne Strich wie eine offene Aufgabe', async ({ page }) => {
    const { columnId } = await seed(page, '/');
    const at = Date.now();
    await putRecords(page, 'items', [{ id: 'u6-doneevent', title: 'Alter Termin mit Haken', columnId, week: '2026-W41', sortKey: 'a4', kind: 'event', date: '2026-10-09', doneAt: at - 120_000, createdAt: at, updatedAt: at }]);
    await page.reload();
    await page.waitForFunction(() => /KW \d+/.test(document.body?.innerText ?? ''), null, { timeout: 60_000 });
    const title = (id: string) => page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"] [data-cardtitle]`).first();
    await expect(title('u6-doneevent')).toBeVisible();
    await expect(title('u6-doneevent')).not.toHaveCSS('text-decoration-line', 'line-through');
    const ink = (id: string) => title(id).evaluate((el) => getComputedStyle(el).color);
    expect(await ink('u6-doneevent'), 'wie die offene Aufgabe').toBe(await ink(TASK));
    await expect(markOf(page, 'u6-doneevent').first()).toBeVisible();
  });
});

test.describe('r13-u6 Maus: Schalter in den Details', { tag: ['@desktop', '@details'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  // r13-g8 (G8-E1, Robin N095 V409 „In die Kopfzeile“): the switch moved from below the column into the details' head – the place
  // is checked in r13-g8.spec; here: it stands above the column chips, the tooltip, the sign instead of „Erledigt“
  test('„Aufgabe · Termin“ steht im Kopf über den Spalten, der Tooltip nennt K; als Termin zeigt die Titelzeile das Zeichen statt „Erledigt“', async ({ page }) => {
    await seed(page, '/');
    await gotoReady(page, `/?item=${TASK}`);
    const panel = details(page);
    const sw = panel.locator('[data-kindswitch]');
    await expect(sw).toBeVisible();
    await expect(sw).toHaveAttribute('title', 'Aufgabe oder Termin (Taste K)');
    // in the head, above the column chips (the highest of them – they wrap into rows)
    let chipsTop = Infinity;
    for (const name of SEED_COLUMNS) {
      const c = await boxOf(panel.getByRole('button', { name, exact: true }));
      chipsTop = Math.min(chipsTop, c.y);
    }
    const s = await boxOf(sw);
    await expect(panel.locator('[data-detailshead] [data-kindswitch]')).toHaveCount(1);
    expect(s.y + s.height, 'über den Spalten').toBeLessThan(chipsTop);
    await expect(sw.getByRole('button', { name: 'Aufgabe', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const done = panel.getByRole('checkbox', { name: 'Erledigt', exact: true });
    await expect(done).toBeVisible();
    // the title's box in the title row (Titel · Erledigt or the sign; r13-g8: the bin is in the head): the row's first child
    const titleWidth = () => panel.locator('[data-titlerow]').evaluate((row) => (row.firstElementChild as HTMLElement).getBoundingClientRect().width);
    const titleBefore = await titleWidth();
    await sw.getByRole('button', { name: 'Termin', exact: true }).click();
    await expect.poll(async () => (await stored(page, TASK))?.kind).toBe('event');
    await expect(sw.getByRole('button', { name: 'Termin', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(done).toHaveCount(0);
    await shot(page, panel, 'details-schalter.png', 260);
    // the title keeps its width (the sign stands in the button's box)
    expect(Math.abs((await titleWidth()) - titleBefore), 'Titelbreite in den Details').toBeLessThanOrEqual(0.5);
    await expect(markOf(page, TASK)).toBeVisible();
    await sw.getByRole('button', { name: 'Aufgabe', exact: true }).click();
    await expect.poll(async () => (await stored(page, TASK))?.kind).toBeUndefined();
    await expect(done).toBeVisible();
  });
});

test.describe('r13-u6 Maus: Kalender (Block, Detailkarte, Ablage-Chip)', { tag: ['@desktop', '@kalender'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  /** The calendar in the hour grid with the seed of this spec. */
  async function openCalendar(page: Page): Promise<void> {
    await seed(page, '/calendar');
    await page.getByRole('button', { name: 'Stunden anzeigen' }).first().click();
    await expect(page.locator(`${CUR} [data-itemid="${BLOCK}"]`)).toBeVisible();
    await page.waitForTimeout(400);
  }

  test('Detailkarte „Aufgabe · Termin“ (r13-kd3): Termin – der Block zeigt weder Kreis noch Zeichen, sein Titel bekommt die Breite; die Karte sagt „Termin“; D wirkt nicht; Aufgabe zurück', async ({ page }) => {
    await openCalendar(page);
    const block = page.locator(`${CUR} [data-itemid="${BLOCK}"]`);
    await expect(checkboxOf(page, BLOCK, CUR)).toBeVisible();
    const padBefore = await block.evaluate((el) => parseFloat(getComputedStyle(el).paddingRight));
    const b = await boxOf(block);
    await page.mouse.click(b.x + 30, b.y + 10);
    const cardEl = page.locator(`${SCENE} [data-detailcard]`);
    await expect(cardEl).toBeVisible();
    await expect(cardEl.getByRole('checkbox', { name: 'Erledigt', exact: true })).toBeVisible();
    // r13-kd3 (requirement 7, V409): the card's head carries „Aufgabe · Termin“ as the details do (before: the button „Als Termin“)
    await cardEl.locator('[data-kindswitch]').getByRole('button', { name: 'Termin', exact: true }).click();
    await expect.poll(async () => (await stored(page, BLOCK))?.kind).toBe('event');
    await expect(checkboxOf(page, BLOCK, CUR)).toHaveCount(0);
    await expect(markOf(page, BLOCK, CUR)).toHaveCount(0);
    const padAfter = await block.evaluate((el) => parseFloat(getComputedStyle(el).paddingRight));
    expect(padBefore - padAfter, 'der Titel bekommt die 18 px des Kreises').toBeCloseTo(18, 0);
    await expect(block).toHaveAttribute('aria-label', /Physiotherapie, Termin/);
    await expect(cardEl.locator('[data-cardkind="event"]')).toContainText('Termin');
    await expect(cardEl.getByRole('checkbox', { name: 'Erledigt', exact: true })).toHaveCount(0);
    await shot(page, block, 'kalender-karte.png', 0, cardEl);
    await block.focus();
    await page.keyboard.press('d');
    await expect(toast(page)).toContainText('Termine werden nicht abgehakt');
    expect((await stored(page, BLOCK))?.doneAt).toBeUndefined();
    await expect(cardEl).toBeVisible();
    await cardEl.locator('[data-kindswitch]').getByRole('button', { name: 'Aufgabe', exact: true }).click();
    await expect.poll(async () => (await stored(page, BLOCK))?.kind).toBeUndefined();
    await expect(checkboxOf(page, BLOCK, CUR)).toBeVisible();
  });

  test('Ablage-Chip: Rechtsklick › „Als Termin“ – das Zeichen an der Stelle des Kreises, kein Kreis; K am Block', async ({ page }) => {
    await openCalendar(page);
    const chip = await onScreen(page.locator(`${SCENE} [data-itemid="${TASK}"]`));
    const box = checkboxOf(page, TASK);
    await expect(box).toBeVisible();
    const circle = await ringCentre(box);
    await chip.click({ button: 'right', position: { x: 20, y: 8 } });
    await menuItem(page, 'Als Termin').click();
    await expect.poll(async () => (await stored(page, TASK))?.kind).toBe('event');
    await expect(markOf(page, TASK)).toBeVisible();
    await expect(checkboxOf(page, TASK)).toHaveCount(0);
    expect(near(await centre(markOf(page, TASK)), circle), 'Zeichen an der Stelle des Kreises').toBeLessThanOrEqual(1);
    // K on the focused block of the grid
    await page.locator(`${CUR} [data-itemid="${BLOCK}"]`).focus();
    await page.keyboard.press('k');
    await expect.poll(async () => (await stored(page, BLOCK))?.kind).toBe('event');
    await expect(toast(page)).toContainText('Als Termin');
  });
});

test.describe('r13-u6 Maus: Pinnwand', { tag: ['@desktop', '@pinnwand'] }, () => {
  test('die Elementkarte eines Termins zeigt das Zeichen statt des Kreises', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await seed(page, '/');
    await gotoReady(page, `/?item=${TASK}`);
    const panel = details(page);
    await panel.locator('[data-kindswitch]').getByRole('button', { name: 'Termin', exact: true }).click();
    await expect.poll(async () => (await stored(page, TASK))?.kind).toBe('event');
    await panel.getByRole('button', { name: 'Auf Pinnwand legen …' }).click();
    await toast(page).getByRole('button', { name: 'Anzeigen' }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/pinnwand');
    await expect(markOf(page, TASK)).toBeVisible({ timeout: 15_000 });
    await expect(checkboxOf(page, TASK)).toHaveCount(0);
  });
});

test.describe('r13-u6 Handy: Kasterl ohne Kreis, Schalter auf der Details-Seite', { tag: ['@mobile', '@handy'] }, () => {
  test('Termin auf der Details-Seite: das Handy-Kasterl zeigt das Zeichen statt des Kreises', async ({ page }) => {
    await seed(page, '/');
    await expect((await onScreen(checkboxOf(page, TASK)))).toBeVisible();
    await gotoReady(page, `/item/${TASK}`);
    const sw = page.locator('[data-kindswitch]').filter({ visible: true }).first();
    await expect(sw).toBeVisible();
    // no key at the touch: no tooltip
    await expect(sw).not.toHaveAttribute('title', /Taste K/);
    const termin = sw.getByRole('button', { name: 'Termin', exact: true });
    expect((await boxOf(termin)).height, 'Ziel ≥ 44 px').toBeGreaterThanOrEqual(44);
    await termin.tap();
    await expect.poll(async () => (await stored(page, TASK))?.kind).toBe('event');
    await page.goBack();
    await page.waitForFunction(() => /KW \d+/.test(document.body?.innerText ?? ''), null, { timeout: 30_000 });
    await expect(await onScreen(markOf(page, TASK), { hitTest: false })).toBeVisible();
    await expect(checkboxOf(page, TASK)).toHaveCount(0);
  });
});
