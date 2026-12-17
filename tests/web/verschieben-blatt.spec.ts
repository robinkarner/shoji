// The sheet „Verschieben nach“ (r14-mw, Auftrag runde14-1.0.2-teil-c Paket MW, Abnahme 7 (a) to (d), (h); E23 to E25; N222
// N237 Wahl Menüs A; R14-GF17-G2, -G5).
// - (a) desktop: in board, calendar, tray and pinboard „Verschieben nach …“ opens the sheet (no submenu); KW + 1 moves the element
//   and the sheet stays open showing it, Strg+Z takes back exactly that pick; so day, time range, clock time and column; Esc closes,
//   the focus goes back to the element; clicks up to „KW + 1“: board 3, pinboard 3 (from the chosen card's „⋯“). Keys: Tab from
//   bar to bar, arrows inside, Enter chooses, Alt+1 … 7 the day.
// - (b) ipad: from the pinboard card's „⋯“ and by holding (Paket MT) in board and calendar: one column (402 ± 8), the element
//   covered at most 0.5 px.
// - (c) mobile: the sheet from below over the whole width, its content scrolls, its head stays; the pinboard card by its page and
//   „⋯“.
// - (d) the profile „voll“ at 1440, 820t and 390: every column's and range's name whole (expectLesbar), at the touch every target at
//   least 44 px (expectTouchZiel).
// - (h) the parts „Tag“ and „Zeit“ in the sheet and in the details: the sections as high (± 1 px), the font size, line height and
//   radii of the bars and chips alike (a DOM measure, at 1440 and 820t; scripts/gleichheit.mjs compares pictures and does not apply).
//   r14-dz (E45, N283; L-78): the section „Tag“ only – the details' „Zeit“ is a form without a heading since then.

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, fitCanvas, gotoReady, holdPointOf, holdUntilLifted, test } from './fixtures';
import { FULL, loadFullProfile } from './gestaltungZustaende';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
type Box = { x: number; y: number; width: number; height: number };
type Stored = { id: string; title: string; columnId: string; week: string; date?: string; start?: string; end?: string; timeRangeId?: string };

const W41 = '2026-W41';
const WEDNESDAY = '2026-10-07';
const FRIDAY = '2026-10-09';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
let n = 0;
const item = (id: string, columnId: string, title: string, extra: object = {}) => ({ id, title, columnId, week: W41, sortKey: `a${(++n).toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });
/** A task without a day (the board, the tray), one with a range, an appointment with a clock time (the calendar's block). */
const ITEMS = [
  item('mw-a', 'col-1', 'Steuer machen'),
  item('mw-b', 'col-1', 'Reifen wechseln'),
  item('mw-range', 'col-2', 'Arzt anrufen', { date: FRIDAY, timeRangeId: 'tr-vormittag' }),
  item('mw-fri', 'col-3', 'Zahnarzt am Freitag', { date: FRIDAY, start: '10:00', end: '11:00', kind: 'event' }),
];

const sheetOf = (page: Page): Locator => page.getByRole('dialog', { name: 'Verschieben nach', exact: true });
const toast = (page: Page): Locator => page.getByRole('alert');
const undo = (page: Page) => page.keyboard.press('Control+z');
const part = (sheet: Locator, name: string): Locator => sheet.locator(`[data-placepart="${name}"]`);
const weekCell = (sheet: Locator, kw: number): Locator => part(sheet, 'week').getByRole('button', { name: new RegExp(`^KW ${kw} ·`) });
const elementMenu = (page: Page): Locator => page.getByRole('menu', { name: /^Element:/ });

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
const stored = async (page: Page, id: string): Promise<Stored | undefined> => (await readStore<Stored>(page, 'items')).find((i) => i.id === id);

/** The seed's items of the week replaced by ITEMS (the board's and the calendar's view of the same four), then `path` loaded. */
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

/** How far two rectangles overlap (px along the shorter direction; 0 = apart). */
function overlap(a: Box, b: Box): number {
  const x = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const y = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return x > 0 && y > 0 ? Math.min(x, y) : 0;
}

/** Counts the user's presses (mouse buttons and fingers) from now on. */
async function countPresses(page: Page): Promise<() => Promise<number>> {
  await page.evaluate(() => {
    const g = globalThis as unknown as { __presses?: number };
    g.__presses = 0;
    window.addEventListener('pointerdown', () => (g.__presses = (g.__presses ?? 0) + 1), true);
  });
  return () => page.evaluate(() => (globalThis as unknown as { __presses?: number }).__presses ?? 0);
}

/** „Verschieben nach …“ in an open element or card menu: the sheet (the menu is gone). */
async function sheetFromMenu(page: Page, menu: Locator, touch = false): Promise<Locator> {
  const row = menu.getByRole('menuitem', { name: 'Verschieben nach …' });
  if (touch) await row.tap();
  else await row.click();
  const sheet = sheetOf(page);
  await expect(sheet).toBeVisible();
  await expect(page.getByRole('menu')).toHaveCount(0);
  return sheet;
}

/** A right click on `el` and „Verschieben nach …“: the sheet. */
async function sheetByRightClick(page: Page, el: Locator): Promise<Locator> {
  await el.click({ button: 'right', position: { x: 12, y: 12 } });
  await expect(elementMenu(page)).toBeVisible();
  return sheetFromMenu(page, elementMenu(page));
}

/** One finger holds `el` until it lifts and lets go without a move (Paket MT), then „Verschieben nach …“: the sheet. */
async function sheetByHold(page: Page, el: Locator): Promise<Locator> {
  await el.scrollIntoViewIfNeeded();
  const at = await holdPointOf(el);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
    expect(await holdUntilLifted(page), 'Halten hebt').toBe(true);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
  await expect(elementMenu(page)).toBeVisible();
  await page.waitForTimeout(400); // the scrim's arm time after the finger (a tap right after it would close the menu)
  return sheetFromMenu(page, elementMenu(page), true);
}

/** The pinboard fitted into view; an element card chosen and its „⋯“ pressed: the card menu (and the card). */
async function pinboardCardMenu(page: Page, touch: boolean): Promise<{ menu: Locator; card: Locator; refId: string }> {
  await page.goto('/pinnwand');
  await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThan(0);
  await fitCanvas(page);
  const cards = await readStore<{ id: string; kind: string; refId: string }>(page, 'canvas_cards');
  const items = await readStore<Stored & { kind?: string; recurrenceId?: string }>(page, 'items');
  const c = cards.find((k) => k.kind === 'item' && items.some((i) => i.id === k.refId && !i.recurrenceId));
  expect(c, 'an element card on the seed pinboard').toBeDefined();
  const card = page.locator(`${SCENE} [data-canvascard="${c!.id}"]`);
  const box = await boxOf(card);
  const pos = { x: 16, y: Math.max(12, box.height - 12) };
  if (touch) await card.tap({ position: pos });
  else await card.click({ position: pos });
  const dots = page.locator(`${SCENE} [data-cardmenu="${c!.id}"]`).getByRole('button', { name: 'Kartenmenü' });
  if (touch) await dots.tap();
  else await dots.click();
  const menu = page.getByRole('menu', { name: /^Karte:/ });
  await expect(menu).toBeVisible();
  return { menu, card, refId: c!.refId };
}

/** The sheet's width and that it never covers `el` (at most 0.5 px). */
async function expectBeside(sheet: Locator, el: Locator, width: number, what: string): Promise<void> {
  const s = await boxOf(sheet);
  expect(Math.abs(s.width - width), `${what}: Breite ${s.width} (${width} ± 8)`).toBeLessThanOrEqual(8);
  expect(overlap(s, await boxOf(el)), `${what}: das Blatt deckt das Element höchstens 0,5 px`).toBeLessThanOrEqual(0.5);
}

// ── (a) desktop ──

test.describe('Blatt „Verschieben nach“, Maus 1440', { tag: ['@desktop', '@board', '@kalender', '@pinnwand', '@details'] }, () => {
  test('Board: „Verschieben nach …“ öffnet das Blatt (kein Untermenü), zweispaltig 682 px; KW + 1 in drei Klicks, das Blatt bleibt offen, Strg+Z nimmt genau diese Wahl zurück, Esc schließt', async ({ page }) => {
    await scene(page, '/');
    const card = page.locator(`${SCENE} [data-itemid="mw-a"]`).first();
    const presses = await countPresses(page);
    const sheet = await sheetByRightClick(page, card);
    await expect(sheet).toHaveAttribute('data-movesheet', 'two');
    await expectBeside(sheet, card, 682, 'Board');
    // its head: the name strong, the element's title quiet in one line, X
    await expect(sheet.getByText('Verschieben nach', { exact: true })).toBeVisible();
    await expect(sheet.getByText('Steuer machen', { exact: true })).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'Schließen' })).toBeVisible();
    // the week bar: five weeks, the own one chosen in the middle
    await expect(part(sheet, 'week').getByRole('button', { name: /^KW \d+ ·/ })).toHaveCount(5);
    await expect(weekCell(sheet, 41)).toHaveAttribute('aria-pressed', 'true');
    await weekCell(sheet, 42).click();
    expect(await presses(), 'Klicks bis KW + 1 (Rechtsklick, „Verschieben nach …“, KW 42)').toBe(3);
    await expect.poll(async () => (await stored(page, 'mw-a'))?.week).toBe('2026-W42');
    await expect(toast(page)).toContainText('In KW 42 verschoben');
    // the sheet stays open and shows the new week
    await expect(sheet).toBeVisible();
    await expect(weekCell(sheet, 42)).toHaveAttribute('aria-pressed', 'true');
    await undo(page);
    await expect.poll(async () => (await stored(page, 'mw-a'))?.week).toBe(W41);
    await expect(weekCell(sheet, 41)).toHaveAttribute('aria-pressed', 'true');
    // ‹ › page by five weeks, nothing moves
    await sheet.getByRole('button', { name: 'Fünf Wochen später' }).click();
    await expect(weekCell(sheet, 44)).toBeVisible();
    await expect(weekCell(sheet, 41)).toHaveCount(0);
    expect((await stored(page, 'mw-a'))?.week).toBe(W41);
    // Esc closes it; the focus goes back to the card
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.closest?.('[data-itemid]')?.getAttribute('data-itemid') ?? '')).toBe('mw-a');
  });

  test('Tag, Zeitbereich, Uhrzeit und Spalte im Blatt: jede Wahl eine Aktion mit Meldung, das Blatt zeigt den neuen Stand, Strg+Z nimmt jede einzeln zurück', async ({ page }) => {
    await scene(page, '/');
    const sheet = await sheetByRightClick(page, page.locator(`${SCENE} [data-itemid="mw-a"]`).first());
    // without a day the time switch is locked, the head says why
    await expect(part(sheet, 'timemode')).toHaveAttribute('aria-disabled', 'true');
    await expect(sheet.getByText('erst einen Tag wählen')).toBeVisible();
    // Tag
    await part(sheet, 'day').getByRole('button', { name: 'Mittwoch, 7. Oktober' }).click();
    await expect.poll(async () => (await stored(page, 'mw-a'))?.date).toBe(WEDNESDAY);
    await expect(toast(page)).toContainText('Tag gesetzt');
    await expect(part(sheet, 'day').getByRole('button', { name: 'Mittwoch, 7. Oktober' })).toHaveAttribute('aria-pressed', 'true');
    // Zeitbereich: the switch, then a range chip
    await part(sheet, 'timemode').getByRole('button', { name: 'Zeitbereich' }).click();
    await expect.poll(async () => (await stored(page, 'mw-a'))?.timeRangeId).toBeTruthy();
    const chip = part(sheet, 'ranges').getByRole('button', { name: /^Nachmittag/ });
    await chip.click();
    await expect.poll(async () => (await stored(page, 'mw-a'))?.timeRangeId).toBe('tr-nachmittag');
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    // Uhrzeit: the range's start with the item's duration – 13:00 from „Nachmittagsschicht“ (r14-gl3, G-E12, L-78 with N372;
    // before always 09:00), the fields Von and Bis in the sheet; a typed Von moves the clock time
    await part(sheet, 'timemode').getByRole('button', { name: 'Uhrzeit' }).click();
    await expect.poll(async () => (await stored(page, 'mw-a'))?.start).toBe('13:00');
    const von = sheet.getByRole('textbox', { name: 'Von' });
    await expect(von).toHaveValue('13:00');
    await von.fill('10:30');
    await page.keyboard.press('Tab');
    await expect.poll(async () => (await stored(page, 'mw-a'))?.start).toBe('10:30');
    await expect(sheet.getByRole('textbox', { name: 'Bis' })).not.toHaveValue('');
    // a wrong time is named and reset, never bent (the details' rule)
    await von.fill('25:99');
    await page.keyboard.press('Tab');
    await expect(sheet.getByText('Uhrzeit als HH:MM eingeben, z. B. 09:00.')).toBeVisible();
    await expect(von).toHaveValue('10:30');
    // Spalte
    await part(sheet, 'columns').getByRole('button', { name: 'Medizin', exact: true }).click();
    await expect.poll(async () => (await stored(page, 'mw-a'))?.columnId).toBe('col-2');
    await expect(part(sheet, 'columns').getByRole('button', { name: 'Medizin', exact: true })).toHaveAttribute('aria-pressed', 'true');
    // the sheet stayed open all along; each pick is one undo entry: column, clock time, Uhrzeit, range, Zeitbereich, day
    await expect(sheet).toBeVisible();
    await page.locator('body').evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await undo(page);
    await expect.poll(async () => (await stored(page, 'mw-a'))?.columnId).toBe('col-1');
    await undo(page);
    await expect.poll(async () => (await stored(page, 'mw-a'))?.start).toBe('13:00');
    for (let i = 0; i < 4; i++) await undo(page);
    await expect.poll(async () => (await stored(page, 'mw-a'))?.date).toBeUndefined();
    await expect(part(sheet, 'day').getByRole('button', { name: 'kein Tag' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('Kalender und Ablage: das Blatt am Block und am Ablage-Chip, nie darauf; KW + 1 und Strg+Z', async ({ page }) => {
    await scene(page, '/calendar');
    const block = page.locator(`${SCENE} [data-calhover][data-itemid="mw-fri"]`).filter({ visible: true }).first();
    let sheet = await sheetByRightClick(page, block);
    await expectBeside(sheet, block, 682, 'Kalender-Block');
    await weekCell(sheet, 42).click();
    await expect.poll(async () => (await stored(page, 'mw-fri'))?.week).toBe('2026-W42');
    // the block keeps weekday and clock time in its new week
    expect((await stored(page, 'mw-fri'))?.start).toBe('10:00');
    await undo(page);
    await expect.poll(async () => (await stored(page, 'mw-fri'))?.week).toBe(W41);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    // the tray's chip
    const chip = page.locator(`${SCENE} [data-itemid="mw-b"]`).filter({ visible: true }).first();
    sheet = await sheetByRightClick(page, chip);
    await expectBeside(sheet, chip, 682, 'Ablage-Chip');
    await part(sheet, 'day').getByRole('button', { name: 'Freitag, 9. Oktober' }).click();
    await expect.poll(async () => (await stored(page, 'mw-b'))?.date).toBe(FRIDAY);
    await expect(sheet).toBeVisible();
    await undo(page);
    await expect.poll(async () => (await stored(page, 'mw-b'))?.date).toBeUndefined();
  });

  test('Pinnwand: „⋯“ › „Verschieben nach …“ öffnet das Blatt neben der Karte, nie darauf; KW + 1 in drei Klicks ab „⋯“', async ({ page }) => {
    await gotoReady(page, '/');
    await page.goto('/pinnwand');
    await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThan(0);
    await fitCanvas(page);
    const cards = await readStore<{ id: string; kind: string; refId: string }>(page, 'canvas_cards');
    const items = await readStore<Stored & { recurrenceId?: string }>(page, 'items');
    const c = cards.find((k) => k.kind === 'item' && items.some((i) => i.id === k.refId && !i.recurrenceId))!;
    const before = items.find((i) => i.id === c.refId)!;
    const card = page.locator(`${SCENE} [data-canvascard="${c.id}"]`);
    const box = await boxOf(card);
    await card.click({ position: { x: 16, y: Math.max(12, box.height - 12) } });
    const presses = await countPresses(page);
    await page.locator(`${SCENE} [data-cardmenu="${c.id}"]`).getByRole('button', { name: 'Kartenmenü' }).click();
    const sheet = await sheetFromMenu(page, page.getByRole('menu', { name: /^Karte:/ }));
    await expectBeside(sheet, card, (await sheet.getAttribute('data-movesheet')) === 'two' ? 682 : 402, 'Pinnwand-Karte');
    const own = Number(before.week.slice(-2));
    await weekCell(sheet, own + 1).click();
    expect(await presses(), 'Klicks bis KW + 1 („⋯“, „Verschieben nach …“, KW)').toBe(3);
    await expect.poll(async () => (await stored(page, c.refId))?.week).toBe(`2026-W${String(own + 1).padStart(2, '0')}`);
    await expect(sheet).toBeVisible();
    await undo(page);
    await expect.poll(async () => (await stored(page, c.refId))?.week).toBe(before.week);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  });

  test('Tastatur: Tab von Leiste zu Leiste, Pfeile in der Leiste, Enter wählt, Alt+1 … 7 wählt den Tag', async ({ page }) => {
    await scene(page, '/');
    const sheet = await sheetByRightClick(page, page.locator(`${SCENE} [data-itemid="mw-a"]`).first());
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') || (document.activeElement?.textContent ?? '').trim());
    // the first focus: the item's week in the bar
    await expect.poll(focused).toMatch(/^KW 41 ·/);
    await page.keyboard.press('ArrowRight');
    await expect.poll(focused).toMatch(/^KW 42 ·/);
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await stored(page, 'mw-a'))?.week).toBe('2026-W42');
    // Tab: from the week bar to the day choice (one stop per bar: its chosen cell, „kein Tag“)
    await page.keyboard.press('Tab');
    await expect.poll(focused).toBe('kein Tag');
    await page.keyboard.press('ArrowRight');
    await expect.poll(focused).toMatch(/^Montag/);
    // Alt+3: Wednesday of the item's week (now KW 42)
    await page.keyboard.press('Alt+Digit3');
    await expect.poll(async () => (await stored(page, 'mw-a'))?.date).toBe('2026-10-14');
    await expect(sheet).toBeVisible();
    // Tab on: the time switch (now with a day), then the column chips
    await page.keyboard.press('Tab');
    await expect.poll(focused).toBe('Nur Tag');
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  });
});

// ── (h) the parts of the details: DOM measure at 1440 and 820t ──

/** The measures of „Tag“ and „Zeit“ in `scope` (the details or the sheet): section heights, text and radii of bars and chips. */
async function partMeasures(scope: Locator): Promise<Record<string, number | string>> {
  return scope.evaluate((root) => {
    const of = (sel: string) => root.querySelector<HTMLElement>(sel);
    const style = (el: Element | null) => (el ? getComputedStyle(el) : undefined);
    const day = of('[data-placepart="day"]');
    const time = of('[data-placepart="timemode"]');
    const dayCell = day?.querySelector('[role="button"]');
    const dayText = dayCell?.querySelector('div[dir="auto"], span');
    const track = day?.querySelector('[data-segmented]');
    const timeTrack = time?.querySelector('[data-segmented]');
    const timeText = time?.querySelector('[role="button"] div[dir="auto"], [role="button"] span');
    const range = of('[data-placepart="ranges"] [role="button"]');
    const rangeFace = range?.firstElementChild ?? null;
    const rangeText = range?.querySelector('div[dir="auto"], span');
    return {
      // the sections: the Section around each part (head, part, what follows). r14-dz (E45, N283; L-78, überholt: the section
      // „Zeit“ as high as the sheet's): the details' „Zeit“ is a form with a name column and no heading, the sheet keeps its section
      // (Was gleich bleibt 3) – their switch, range chips, fonts and radii stay alike below
      tagSection: day?.parentElement?.getBoundingClientRect().height ?? -1,
      dayTrackHeight: track?.getBoundingClientRect().height ?? -1,
      dayTrackRadius: style(track ?? null)?.borderTopLeftRadius ?? '',
      dayFont: style(dayText ?? null)?.fontSize ?? '',
      dayLine: style(dayText ?? null)?.lineHeight ?? '',
      timeTrackHeight: timeTrack?.getBoundingClientRect().height ?? -1,
      timeTrackRadius: style(timeTrack ?? null)?.borderTopLeftRadius ?? '',
      timeFont: style(timeText ?? null)?.fontSize ?? '',
      timeLine: style(timeText ?? null)?.lineHeight ?? '',
      rangeHeight: rangeFace?.getBoundingClientRect().height ?? -1,
      rangeRadius: style(rangeFace)?.borderTopLeftRadius ?? '',
      rangeFont: style(rangeText ?? null)?.fontSize ?? '',
      rangeLine: style(rangeText ?? null)?.lineHeight ?? '',
    };
  });
}

/** (h): the same item in the details and in the sheet – every measure alike (heights ± 1 px). */
async function expectPartsAlike(details: Record<string, number | string>, sheet: Record<string, number | string>, what: string): Promise<void> {
  for (const [k, v] of Object.entries(details)) {
    const s = sheet[k];
    if (typeof v === 'number') {
      expect(v, `${what} ${k}: in den Details gemessen`).toBeGreaterThan(0);
      expect(Math.abs((s as number) - v), `${what} ${k}: Blatt ${s} · Details ${v}`).toBeLessThanOrEqual(1);
    } else expect(s, `${what} ${k}`).toBe(v);
  }
}

test.describe('Blatt „Verschieben nach“: Tag und Zeit gleich den Details, Maus 1440', { tag: ['@desktop', '@board', '@details'] }, () => {
  test('(h) die Abschnitte Tag und Zeit gleich hoch (± 1 px), Schrift, Zeilenhöhe und Radien der Leisten und Chips gleich', async ({ page }) => {
    await scene(page, '/');
    const card = page.locator(`${SCENE} [data-itemid="mw-range"]`).first();
    await card.click({ position: { x: 24, y: 10 } });
    const details = page.locator(`${SCENE} [data-panel="details"]`).filter({ visible: true }).first();
    await expect(details.locator('[data-placepart="ranges"]')).toBeVisible();
    await page.keyboard.press('Escape');
    const inDetails = await partMeasures(details);
    const sheet = await sheetByRightClick(page, card);
    await expect(part(sheet, 'ranges')).toBeVisible();
    const inSheet = await partMeasures(sheet);
    test.info().annotations.push({ type: 'messung-1440', description: JSON.stringify({ details: inDetails, blatt: inSheet }) });
    await expectPartsAlike(inDetails, inSheet, '1440');
  });
});

// ── (b) ipad ──

test.describe('Blatt „Verschieben nach“ am iPad hoch 820', { tag: ['@ipad', '@board', '@kalender', '@pinnwand', '@details'] }, () => {
  test('über „⋯“ der Pinnwand-Karte: einspaltig 402 px, deckt die Karte höchstens 0,5 px; Zeilen lesbar, Ziele 44 px', async ({ page }) => {
    await gotoReady(page, '/');
    const { menu, card } = await pinboardCardMenu(page, true);
    const sheet = await sheetFromMenu(page, menu, true);
    await expect(sheet).toHaveAttribute('data-movesheet', 'one');
    await expectBeside(sheet, card, 402, 'Pinnwand-Karte 820t');
    for (const b of await sheet.getByRole('button').all()) await expectTouchZiel(b, 44, { name: (await b.getAttribute('aria-label')) ?? 'Knopf im Blatt' });
  });

  test('über Halten im Board und im Kalender: einspaltig, nie auf dem Element; eine Wahl, das Blatt bleibt offen', async ({ page }) => {
    await scene(page, '/');
    const card = page.locator(`${SCENE} [data-itemid="mw-a"]`).filter({ visible: true }).first();
    let sheet = await sheetByHold(page, card);
    await expect(sheet).toHaveAttribute('data-movesheet', 'one');
    await expectBeside(sheet, card, 402, 'Board-Kasterl 820t');
    await weekCell(sheet, 42).tap();
    await expect.poll(async () => (await stored(page, 'mw-a'))?.week).toBe('2026-W42');
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: 'Schließen' }).tap();
    await expect(sheet).toHaveCount(0);
    await page.goto('/calendar');
    const block = page.locator(`${SCENE} [data-calhover][data-itemid="mw-fri"]`).filter({ visible: true }).first();
    await expect(block).toBeVisible({ timeout: 60_000 });
    sheet = await sheetByHold(page, block);
    await expectBeside(sheet, block, 402, 'Kalender-Block 820t');
  });

  test('(h) Tag und Zeit gleich den Details (± 1 px, Schrift, Radien) am Touch', async ({ page }) => {
    await scene(page, '/');
    const card = page.locator(`${SCENE} [data-itemid="mw-range"]`).filter({ visible: true }).first();
    await card.tap({ position: { x: 24, y: 10 } });
    const details = page.locator(`${SCENE} [data-panel="details"], ${SCENE} [data-overlay="details"]`).filter({ visible: true }).first();
    await expect(details.locator('[data-placepart="ranges"]')).toBeVisible();
    const inDetails = await partMeasures(details);
    await details.getByRole('button', { name: 'Schließen' }).first().tap();
    await expect(details.locator('[data-placepart="ranges"]')).toHaveCount(0);
    const sheet = await sheetByHold(page, card);
    await expect(part(sheet, 'ranges')).toBeVisible();
    const inSheet = await partMeasures(sheet);
    test.info().annotations.push({ type: 'messung-820t', description: JSON.stringify({ details: inDetails, blatt: inSheet }) });
    await expectPartsAlike(inDetails, inSheet, '820t');
  });
});

// ── (c) mobile ──

test.describe('Blatt „Verschieben nach“ am Handy 390', { tag: ['@mobile', '@handy', '@kalender', '@pinnwand', '@details'] }, () => {
  test('von unten über die ganze Breite, bis höchstens unter die Kopfzeile; der Inhalt rollt, der Kopf bleibt stehen (Profil „voll“)', async ({ page }) => {
    await loadFullProfile(page);
    await page.goto('/calendar');
    const block = page.locator(`${SCENE} [data-calpage="current"] [data-itemid][data-calhover]`).filter({ visible: true }).first();
    await expect(block).toBeVisible({ timeout: 60_000 });
    const sheet = await sheetByHold(page, block);
    await expect(sheet).toHaveAttribute('data-movesheet', 'bottom');
    const vp = page.viewportSize()!;
    const s = await boxOf(sheet);
    expect(Math.round(s.width), 'über die ganze Breite').toBe(vp.width);
    expect(Math.abs(s.y + s.height - vp.height), 'unten am Rand').toBeLessThanOrEqual(1);
    const bar = await boxOf(page.locator(`${SCENE} [role="toolbar"][aria-label="Kopfzeile"]`).filter({ visible: true }).first());
    expect(s.y, 'höchstens bis unter die Kopfzeile').toBeGreaterThanOrEqual(bar.y + bar.height - 0.5);
    // only the content scrolls (data-scrollarea), its head stays
    const scroller = sheet.locator('[data-scrollarea]').first();
    const sizes = await scroller.evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
    expect(sizes.scroll, 'der Inhalt ist höher als das Blatt (Profil „voll“)').toBeGreaterThan(sizes.client);
    const head = sheet.getByText('Verschieben nach', { exact: true });
    const headBefore = await boxOf(head);
    await scroller.hover();
    await page.mouse.wheel(0, 2000);
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop), { message: `scroll ${JSON.stringify(sizes)}` }).toBeGreaterThan(0);
    expect((await boxOf(head)).y, 'der Kopf bleibt stehen').toBeCloseTo(headBefore.y, 0);
    await expect(part(sheet, 'columns')).toBeVisible();
  });

  test('Pinnwand-Karte über ihre Seite und „⋯“: das Blatt von unten, eine Wahl, Esc schließt', async ({ page }) => {
    await gotoReady(page, '/');
    const cards = await readStore<{ id: string; kind: string; refId: string }>(page, 'canvas_cards');
    const items = await readStore<Stored & { recurrenceId?: string }>(page, 'items');
    const c = cards.find((k) => k.kind === 'item' && items.some((i) => i.id === k.refId && !i.recurrenceId))!;
    const before = items.find((i) => i.id === c.refId)!;
    await gotoReady(page, `/item/${c.refId}?card=${encodeURIComponent(c.id)}`);
    await page.waitForTimeout(400); // the route's opening window (D12)
    await page.getByRole('button', { name: 'Kartenmenü' }).filter({ visible: true }).first().tap();
    const sheet = await sheetFromMenu(page, page.getByRole('menu', { name: /^Karte:/ }), true);
    await expect(sheet).toHaveAttribute('data-movesheet', 'bottom');
    const own = Number(before.week.slice(-2));
    await weekCell(sheet, own + 1).tap();
    await expect.poll(async () => (await stored(page, c.refId))?.week).toBe(`2026-W${String(own + 1).padStart(2, '0')}`);
    await expect(sheet).toBeVisible();
    // Sammelrunde Los 1.0.2-C (R14-MW-G3): the toast stands over the sheet's top edge, never on its chips
    await expect(toast(page)).toBeVisible();
    const t = await boxOf(toast(page));
    const s = await boxOf(sheet);
    expect(t.y + t.height, 'the toast above the sheet').toBeLessThanOrEqual(s.y + 0.5);
    await sheet.getByRole('button', { name: 'Schließen' }).tap();
    await expect(sheet).toHaveCount(0);
  });
});

// ── (d) the profile „voll“: names whole, targets 44 px ──

for (const [label, tags] of [
  ['Maus 1440', ['@desktop']],
  ['iPad hoch 820', ['@ipad']],
  ['Handy 390', ['@mobile']],
] as const) {
  test.describe(`Blatt „Verschieben nach“ im Profil „voll“, ${label}`, { tag: [...tags, '@kalender', '@details'] }, () => {
    test('(d) jeder Spalten- und Bereichsname ganz (expectLesbar), am Touch jedes Ziel mindestens 44 px', async ({ page }) => {
      await loadFullProfile(page);
      await page.goto('/calendar');
      const own = page.locator(`${SCENE} [data-calpage="current"] [data-itemid="${FULL.item}"][data-calhover]`).filter({ visible: true });
      const block = (await own.count()) > 0 ? own.first() : page.locator(`${SCENE} [data-calpage="current"] [data-itemid][data-calhover]`).filter({ visible: true }).first();
      await expect(block).toBeVisible({ timeout: 60_000 });
      const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
      const sheet = touch ? await sheetByHold(page, block) : await sheetByRightClick(page, block);
      // a range chosen: the range chips show (the switch „Zeitbereich“)
      const rangeSwitch = part(sheet, 'timemode').getByRole('button', { name: 'Zeitbereich' });
      if ((await rangeSwitch.getAttribute('aria-pressed')) !== 'true') await (touch ? rangeSwitch.tap() : rangeSwitch.click());
      await expect(part(sheet, 'ranges')).toBeVisible();
      // r14-ko: the pick's toast (5 s) stands on the foot of a sheet as high as the window (toastBesideSheet's last place, as before);
      // with the row „Neuer Zeitbereich“ a column's chip comes to lie under it – measured once it is gone
      await expect(toast(page)).toHaveCount(0, { timeout: 10_000 });
      const scroller = sheet.locator('[data-scrollarea]').first();
      for (const chip of await part(sheet, 'columns').getByRole('button').all()) {
        await chip.evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
        const name = (await chip.getAttribute('aria-label')) ?? (await chip.innerText());
        await expectLesbar(chip.locator('div[dir="auto"], span').filter({ hasText: /\S/ }).first(), { name: `Spalte ${name}` });
        if (touch) await expectTouchZiel(chip, 44, { name: `Spalte ${name}` });
      }
      for (const chip of await part(sheet, 'ranges').getByRole('button').all()) {
        await chip.evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
        const name = (await chip.getAttribute('aria-label')) ?? '';
        await expectLesbar(chip.locator('div[dir="auto"], span').filter({ hasText: /\S/ }).first(), { name: `Bereich ${name}` });
        if (touch) await expectTouchZiel(chip, 44, { name: `Bereich ${name}` });
      }
      if (touch) {
        await scroller.evaluate((el) => el.scrollTo({ top: 0 }));
        for (const b of await part(sheet, 'week').getByRole('button').all()) await expectTouchZiel(b, 44, { name: (await b.getAttribute('aria-label')) ?? 'Woche' });
        for (const b of await part(sheet, 'day').getByRole('button').all()) await expectTouchZiel(b, 44, { name: (await b.getAttribute('aria-label')) ?? 'Tag' });
        await expectTouchZiel(sheet.getByRole('button', { name: 'Schließen' }), 44, { name: 'Schließen' });
        await expectTouchZiel(sheet.getByRole('button', { name: 'Andere Woche eingeben' }), 44, { name: 'Andere …' });
      }
      await expectLesbar(sheet.getByText('Verschieben nach', { exact: true }), { name: 'Kopf' });
    });
  });
}
