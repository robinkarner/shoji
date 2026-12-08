// The pinboard's card menu, flat and beside its card (r14-mf, Auftrag runde14-1.0.2-teil-c Paket MF; Robin N222 „So kleine Menüs dann
// verschachtelt“, N237; E23, E24; R14-GF17-G2):
// - The card menu of an element card has no level „Element …“ any more: its rows stand under the head „Element“ (the details'
//   eyebrow) in the order of the former submenu – for a task without repetition in a column with categories „Erledigt“, „Als
//   Termin“, „Kategorie“, „Verschieben nach …“, „Wiederholen …“, „Duplizieren“; the other rows as before. ↓ skips the head (no menu
//   item); in the web the rows stand in a group named „Element“.
// - Opened by the card's „⋯“ the menu stands under, over or beside the card, never on it (the rectangles meet by at most 0.5 px) –
//   at 1440, 820t and 1180t at 84 %. At 390 a tap opens the card's page, whose head „⋯“ opens the menu under the button as before
//   (E24); the rule's phone cases (cut under or over the card) are Vitest. A right click keeps it at the pointer.
// - r14-mw (E23, E25; überholt: „Verschieben nach … › Woche“ keeps one side): „Verschieben nach …“ opens the sheet „Verschieben
//   nach“ beside the card, never on it, under the head bar (820t, 1180t at 84 %).
// - Nachbesserung (R14-MF-G1, -G2, -G3, -B1): the group right after „Details“ (the mock-up); beside the card the menu stands centred
//   on it, between the head bar and the tools island – the head bar stays free in every width, also with its submenus (1180t at
//   84 %: the menu is cut there and its rows scroll), the island where the menu fits above it (1440, 820t).
// The rows of a routine (routineMenuRows): Jest, tests/components/elementMenuRows.test.tsx.

import type { Locator, Page } from '@playwright/test';

import { placeMenuAtPoint } from '../../src/core/layout/menuPlacement';
import { boxOf, expect, fitCanvas, gotoReady, openCanvasAt, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
type Box = { x: number; y: number; width: number; height: number };

/** The rows of the former submenu „Element …“ for a task without repetition in a column with categories, in its order. */
const ELEMENT_ROWS = ['Erledigt', 'Als Termin', 'Kategorie', 'Verschieben nach …', 'Wiederholen …', 'Duplizieren'];

async function readStore<T>(page: Page, name: string): Promise<T[]> {
  return page.evaluate(
    (store) =>
      new Promise<T[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction(store, 'readonly').objectStore(store).getAll();
          get.onsuccess = () => {
            db.close();
            resolve(get.result as T[]);
          };
          get.onerror = () => reject(get.error);
        };
      }),
    name,
  );
}

async function putRecords(page: Page, rows: Record<string, object[]>): Promise<void> {
  await page.evaluate(
    (byStore) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(Object.keys(byStore), 'readwrite');
          for (const [name, list] of Object.entries(byStore)) for (const r of list) tx.objectStore(name).put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    rows,
  );
}

/**
 * The seed's pinboard with one element card made a task without repetition in a column with categories: two categories for its
 * column (the seed has none). Returns the card's id; the page is loaded again (the app reads the categories at its start).
 */
async function taskCard(page: Page): Promise<string> {
  await gotoReady(page, '/');
  const cards = await readStore<{ id: string; kind: string; refId: string }>(page, 'canvas_cards');
  const items = await readStore<{ id: string; kind?: string; recurrenceId?: string; doneAt?: number; columnId: string }>(page, 'items');
  const card = cards.find((c) => {
    const item = items.find((i) => i.id === c.refId);
    return c.kind === 'item' && item && item.kind !== 'event' && !item.recurrenceId && !item.doneAt;
  });
  expect(card, 'an open task card without repetition on the seed pinboard').toBeDefined();
  const columnId = items.find((i) => i.id === card!.refId)!.columnId;
  const at = (await page.evaluate(() => Date.now())) - 60_000;
  const label = (id: string, name: string, k: number) => ({ id, name, icon: 'flag', columnId, order: k, createdAt: at + k, updatedAt: at + k });
  await putRecords(page, { labels: [label('mf-lab-1', 'Prüfung', 0), label('mf-lab-2', 'Abgabe', 1)] });
  return card!.id;
}

const cardOf = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-canvascard="${id}"]`);

/** Opens the pinboard and fits every card into view (the key 1). */
async function openFitted(page: Page): Promise<void> {
  await page.goto('/pinnwand');
  await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThan(0);
  await page.evaluate(() => document.fonts.ready);
  await fitCanvas(page);
}
const cardMenu = (page: Page): Locator => page.getByRole('menu', { name: /^Karte:/ });

async function press(page: Page, target: Locator, touch: boolean, position?: { x: number; y: number }): Promise<void> {
  if (touch) await target.tap(position ? { position } : undefined);
  else await target.click(position ? { position } : undefined);
}

/** Chooses the card (a press at its lower left, beside its check) and opens its menu with its „⋯“. */
async function openCardMenu(page: Page, id: string, touch: boolean): Promise<Locator> {
  const card = cardOf(page, id);
  const box = await boxOf(card);
  await press(page, card, touch, { x: 16, y: Math.max(12, box.height - 12) });
  await press(page, page.locator(`${SCENE} [data-cardmenu="${id}"]`).getByRole('button', { name: 'Kartenmenü' }), touch);
  const menu = cardMenu(page);
  await expect(menu).toBeVisible();
  return menu;
}

/** The accessible names of a menu's rows, in their order. */
const rowNames = (scope: Locator): Promise<string[]> => scope.locator('[role^="menuitem"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? e.textContent ?? ''));

/** How far two rectangles overlap (px along the shorter direction; 0 = apart). */
function overlap(a: Box, b: Box): number {
  const x = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const y = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return x > 0 && y > 0 ? Math.min(x, y) : 0;
}

/**
 * The menu flat: the head „Element“, its rows in the order of the former submenu, no level „Element …“; the group right after
 * „Details“ (Nachbesserung, R14-MF-G3: the mock-up), the other rows by name and order as before r14-mf (`before`, `after`).
 */
async function expectFlat(menu: Locator, before: readonly string[], after: readonly string[]): Promise<void> {
  const group = menu.getByRole('group', { name: 'Element' });
  await expect(group).toBeVisible();
  await expect(group.getByText('ELEMENT', { exact: true })).toBeVisible();
  expect(await rowNames(group)).toEqual(ELEMENT_ROWS);
  await expect(menu.getByRole('menuitem', { name: 'Element …' })).toHaveCount(0);
  // the connections' row only where the card has some
  expect((await rowNames(menu)).filter((n) => !/^Verbindungen \(/.test(n))).toEqual([...before, ...ELEMENT_ROWS, ...after, 'Von der Pinnwand entfernen']);
}

async function expectBesideCard(page: Page, id: string, menu: Locator, what: string): Promise<void> {
  const card = await boxOf(cardOf(page, id));
  const m = await boxOf(menu);
  expect(overlap(card, m), `${what}: das Menü liegt nicht auf der Karte (Karte ${JSON.stringify(card)}, Menü ${JSON.stringify(m)})`).toBeLessThanOrEqual(0.5);
  const vp = page.viewportSize()!;
  expect(m.x >= 7.5 && m.y >= 7.5 && m.x + m.width <= vp.width - 7.5 && m.y + m.height <= vp.height - 7.5, `${what}: ganz im Fenster`).toBe(true);
}

/** The pinboard's room: its top under the head bar and the top of its tools island. */
async function roomOf(page: Page): Promise<{ top: number; island: number }> {
  const surface = await boxOf(page.locator(`${SCENE} [data-canvas="1"]`));
  const tools = await boxOf(page.locator(`${SCENE} [data-canvasisland="tools"]`));
  return { top: surface.y, island: tools.y };
}

/**
 * Nachbesserung (R14-MF-G1, R14-MF-B1; Robin N222 „nicht robust in jedem Format“): the menu (and every submenu `more`) keeps the
 * head bar free (8 px below it); a menu that fits between the head bar and the tools island stays above the island.
 */
async function expectInRoom(page: Page, menu: Locator, what: string, more: Locator[] = []): Promise<void> {
  const room = await roomOf(page);
  const m = await boxOf(menu);
  expect(m.y, `${what}: die Kopfzeile bleibt frei (Menü ${JSON.stringify(m)}, Kopfzeile bis ${room.top})`).toBeGreaterThanOrEqual(room.top + 7.5);
  if (m.height <= room.island - room.top - 16) expect(m.y + m.height, `${what}: über der Werkzeuginsel (${room.island})`).toBeLessThanOrEqual(room.island - 7.5);
  for (const sub of more) expect((await boxOf(sub)).y, `${what}: auch das Untermenü unter der Kopfzeile`).toBeGreaterThanOrEqual(room.top + 7.5);
}

const MOUSE_BEFORE = ['Bearbeiten', 'Öffnen', 'Details'];
// r14-pt (E61, L-78): „Auf Pinnwand kopieren …“ and „… verschieben …“ for every kind of card, before „Nach vorn“
const TRANSFER_ROWS = ['Auf Pinnwand kopieren …', 'Auf Pinnwand verschieben …'];
const MOUSE_AFTER = ['Verbinden mit …', ...TRANSFER_ROWS, 'Nach vorn', 'Nach hinten', 'Einklappen'];
const TOUCH_AFTER = [...MOUSE_AFTER, 'Mehrere auswählen'];

test.describe('Kartenmenü der Pinnwand · Maus 1440', { tag: ['@desktop', '@pinnwand', '@menue'] }, () => {
  test('flach: „Element“ als Zwischenüberschrift nach „Details“, darunter die Zeilen des früheren „Element …“; ↓ überspringt sie; neben, unter oder über der Karte, zwischen Kopfzeile und Werkzeuginsel; Rechtsklick am Zeiger', async ({ page }) => {
    const id = await taskCard(page);
    await openFitted(page);
    const menu = await openCardMenu(page, id, false);
    await expectFlat(menu, MOUSE_BEFORE, MOUSE_AFTER);
    await expectBesideCard(page, id, menu, '1440');
    await expectInRoom(page, menu, '1440');
    // R14-MF-G2 (the mock-up): beside the card it stands centred on it, unless the room keeps it lower or higher
    const cardBox = await boxOf(cardOf(page, id));
    const menuBox = await boxOf(menu);
    const room = await roomOf(page);
    if (menuBox.x + menuBox.width <= cardBox.x || menuBox.x >= cardBox.x + cardBox.width) {
      const centred = Math.abs(menuBox.y + menuBox.height / 2 - (cardBox.y + cardBox.height / 2)) <= 24;
      const kept = Math.abs(menuBox.y - (room.top + 8)) <= 1 || Math.abs(menuBox.y + menuBox.height - (room.island - 8)) <= 1;
      expect(centred || kept, `mittig neben der Karte oder im Raum gehalten (${JSON.stringify({ cardBox, menuBox, room })})`).toBe(true);
    }
    // the keys skip the head: ↓ from „Details“ lands on „Erledigt“
    await menu.getByRole('menuitem', { name: 'Details' }).focus();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', { name: 'Erledigt' })).toBeFocused();
    // the head sits on the rows' symbol column, in the eyebrow's look (capitals, 12 px)
    const head = menu.getByText('ELEMENT', { exact: true });
    expect(await head.evaluate((el) => getComputedStyle(el).fontSize)).toBe('12px');
    const symbol = await boxOf(menu.getByRole('menuitem', { name: 'Erledigt' }).locator('svg').first());
    expect(Math.abs((await boxOf(head)).x - symbol.x), 'the head flush with the rows` symbols').toBeLessThanOrEqual(1);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    // E24: a right click keeps the menu at the pointer
    const card = await boxOf(cardOf(page, id));
    const at = { x: Math.round(card.x + 30), y: Math.round(card.y + card.height / 2) };
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await expect(menu).toBeVisible();
    const m = await boxOf(menu);
    // at the pointer as before (placeMenuAtPoint: its top left on it; else ending at it; else as low as it goes)
    const spot = placeMenuAtPoint(at, { width: m.width, height: m.height }, page.viewportSize()!);
    expect({ x: Math.round(m.x), y: Math.round(m.y) }, `am Zeiger (${JSON.stringify({ at, m })})`).toEqual({ x: Math.round(spot.left), y: Math.round(spot.top) });
  });
});

test.describe('Kartenmenü der Pinnwand · iPad', { tag: ['@ipad', '@pinnwand', '@menue'] }, () => {
  test('820t: flach, nie auf der Karte, Zeilen lesbar und 44 px; „Verschieben nach …“ öffnet das Blatt neben der Karte, nie darauf', async ({ page }) => {
    const id = await taskCard(page);
    await openFitted(page);
    const menu = await openCardMenu(page, id, true);
    await expectFlat(menu, MOUSE_BEFORE, TOUCH_AFTER);
    await expectBesideCard(page, id, menu, '820t');
    // R14-MF-B1: at 820t it covered the whole tools island (its bottom at 1172) – now between the head bar and the island
    await expectInRoom(page, menu, '820t');
    await expectLesbar(menu.getByText('ELEMENT', { exact: true }), { name: 'Zwischenüberschrift „Element“' });
    for (const name of ELEMENT_ROWS) {
      const row = menu.getByRole('menuitem', { name, exact: true });
      await expectTouchZiel(row, 44, { name });
      await expectLesbar(row.getByText(name, { exact: true }), { name });
    }
    // r14-mw (E23, E25; L-78 – before: „Verschieben nach … › Woche“ did not unfold alternately left and right): no submenu – the
    // sheet „Verschieben nach“ in one column beside the card, never on it, in the room under the head bar
    await menu.getByRole('menuitem', { name: 'Verschieben nach …' }).tap();
    const sheet = page.getByRole('dialog', { name: 'Verschieben nach', exact: true });
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute('data-movesheet', 'one');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expectBesideCard(page, id, sheet, '820t Blatt');
    await expectInRoom(page, sheet, '820t Blatt');
  });

  test('1180t bei 84 %: das Kartenmenü steht neben, unter oder über der Karte, nie darauf, und lässt die Kopfzeile frei, auch das Blatt „Verschieben nach“', async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    const id = await taskCard(page);
    await openCanvasAt(page, { x: 600, y: 0, zoom: 0.84 });
    await expect(cardOf(page, id)).toBeVisible();
    const menu = await openCardMenu(page, id, true);
    await expectFlat(menu, MOUSE_BEFORE, TOUCH_AFTER);
    await expectBesideCard(page, id, menu, '1180t 84 %');
    // R14-MF-G1: 804 px high it stood from 8 to 812 over the head bar („Pinnwand“, „Markdown-Editor“); now under it, its rows
    // scroll where it is cut
    await expectInRoom(page, menu, '1180t 84 %');
    // r14-mw (E25; L-78 – before „Verschieben nach … › Woche“): the sheet keeps the head bar free and never covers the card
    await menu.getByRole('menuitem', { name: 'Verschieben nach …' }).tap();
    const sheet = page.getByRole('dialog', { name: 'Verschieben nach', exact: true });
    await expect(sheet).toBeVisible();
    await expectBesideCard(page, id, sheet, '1180t 84 % Blatt');
    await expectInRoom(page, sheet, '1180t 84 % Blatt');
  });
});

test.describe('Kartenmenü der Pinnwand · Handy 390', { tag: ['@mobile', '@pinnwand', '@menue'] }, () => {
  test('Seite der Karte: das Kartenmenü im Kopf ist flach, Zeilen lesbar und 44 px', async ({ page }) => {
    const id = await taskCard(page);
    const refId = (await readStore<{ id: string; refId: string }>(page, 'canvas_cards')).find((c) => c.id === id)!.refId;
    await gotoReady(page, `/item/${refId}?card=${encodeURIComponent(id)}`);
    await page.waitForTimeout(400); // the route's opening window (D12)
    await page.getByRole('button', { name: 'Kartenmenü' }).filter({ visible: true }).first().tap();
    const menu = cardMenu(page);
    await expect(menu).toBeVisible();
    await expectFlat(menu, [], [...MOUSE_AFTER, 'Größe ändern']);
    await expectLesbar(menu.getByText('ELEMENT', { exact: true }), { name: 'Zwischenüberschrift „Element“' });
    for (const name of ELEMENT_ROWS) await expectTouchZiel(menu.getByRole('menuitem', { name, exact: true }), 44, { name });
  });

});
