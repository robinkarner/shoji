// r12c/p18 · Details und Menü (Robin N025 „zudem im linken seitenmenö tag bitte immer die tage mit zahlen zu MO Di Mi darunter/
// darüber.“, „die punkte in der ecke 2 reichen 3 untereinander ist unnötig“, Konzept §9 „Verschieben nach …“, §12 Nr. 14
// „Duplizieren in nächste Woche“, V068 Hinweis beim Löschen eines Zeitbereichs) in the real browser.
// - Tag segment of the details, every width (1440, 1024, 820, 390): weekday over the day's number (centre y of the number below the
//   weekday's, x ± 2 px), a segment face of at most 40 px, the touch cell 44 px; „1.11.“ where the week changes its month.
// - „Verschieben nach …“ (right click on a card; at the touch since r12fs/fs8 the details' own ways – the stepper's week list, the
//   chips, the segments – and the card menu of a pinboard card's phone route): week, column, day, time range, clock time,
//   „Andere …“ with a week number – each ONE undo entry. r14-mw (E23, E25): the row opens the sheet „Verschieben nach“ (before:
//   nested submenus walked by → and ←); without a day its time switch is locked; Enter opens it, Esc closes it.
// - Duplicating: the menu, Strg+D (same cell, title marked) and Umschalt+D (next week); Alt+digit sends `code` without a matching
//   `key` (macOS Option+digit types a character): sets the weekday, Alt+0 removes it; N creates in board and calendar.
// - The grip of a card showed two by two dots (r14-ks: no grip any more, N236); the question before a time range with items goes names
//   how many fall back to the day.

import type { Locator, Page } from '@playwright/test';

import { spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, expect, gotoReady, onScreen, scrimArmed, SEED_ITEM, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const W42 = '2026-W42';
const toast = (page: Page) => page.getByRole('alert');

type Stored = { id: string; title: string; columnId: string; week: string; date?: string; start?: string; end?: string; timeRangeId?: string; sortKey: string; doneAt?: number };

/** Every stored item (IndexedDB `boardy`, store `items`). */
async function allItems(page: Page): Promise<Stored[]> {
  return page.evaluate(
    () =>
      new Promise<Stored[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('items', 'readonly').objectStore('items').getAll();
          get.onsuccess = () => {
            db.close();
            resolve(get.result as Stored[]);
          };
          get.onerror = () => reject(get.error);
        };
      }),
  );
}

const stored = async (page: Page, id: string) => (await allItems(page)).find((i) => i.id === id);
// r13-g11 (G11-E5): the board's N creates „Neue Aufgabe“; r13-kd4 (KD4-E1): the calendar's N too (before „Neues Element“)
const FRESH_TITLES = ['Neue Aufgabe'];
const fresh = async (page: Page) => (await allItems(page)).filter((i) => FRESH_TITLES.includes(i.title));

/** Id of the column with this name (its head carries it). */
async function columnId(page: Page, name: string): Promise<string> {
  const id = await page.locator(`${SCENE} [data-colhead]`).filter({ hasText: name }).first().getAttribute('data-colhead');
  expect(id, `column ${name}`).toBeTruthy();
  return id!;
}

/** The key N on the board: a new card in the current week × first column, its title marked; Esc ends the edit, the card stays. */
async function newCard(page: Page): Promise<Stored> {
  const before = (await fresh(page)).length;
  await page.keyboard.press('n');
  await expect.poll(async () => (await fresh(page)).length).toBe(before + 1);
  const item = (await fresh(page)).find((i) => !i.date)!;
  await page.keyboard.press('Escape');
  await expect(page.locator(`${SCENE} [data-itemid="${item.id}"] textarea`)).toHaveCount(0);
  return item;
}

const cardOf = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-itemid="${id}"]`);

/** Right click on a card opens its menu. */
async function openMenu(page: Page, id: string): Promise<Locator> {
  await cardOf(page, id).click({ button: 'right', position: { x: 12, y: 12 } });
  const menu = page.getByRole('menu', { name: /^Element:/ });
  await expect(menu).toBeVisible();
  return menu;
}

/**
 * „Verschieben nach …“ by the mouse: r14-mw (E23, E25; L-78 – before a submenu of five groups) the row opens the sheet „Verschieben
 * nach“ with every target; it stays open after a pick.
 */
async function openSheet(page: Page): Promise<Locator> {
  await page.getByRole('menuitem', { name: 'Verschieben nach …' }).click();
  const sheet = page.getByRole('dialog', { name: 'Verschieben nach', exact: true });
  await expect(sheet).toBeVisible();
  return sheet;
}
const sheetPart = (sheet: Locator, name: string): Locator => sheet.locator(`[data-placepart="${name}"]`);

const undo = (page: Page) => page.keyboard.press('Control+z');

// ── the day segment, every width ──

for (const [label, tags] of [
  ['Maus 1440', ['@desktop']],
  ['Tablet 1024', ['@tablet']],
  ['iPad hoch 820', ['@ipad']],
  ['Handy 390', ['@mobile']],
] as const) {
  test.describe(`Tag-Segment der Details, ${label}`, { tag: [...tags, '@details', '@board'] }, () => {
    test('every day in two lines: the number under the weekday, face ≤ 40 px, touch cell ≥ 44 px, „1.11.“ at the month change', async ({ page }) => {
      await gotoReady(page, `/item/${SEED_ITEM}`);
      const days = page.getByRole('button', { name: /^(Montag|Dienstag|Mittwoch|Donnerstag|Freitag|Samstag|Sonntag), \d+\. \p{L}+$/u });
      await expect(days).toHaveCount(7);
      const touch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
      const measure = async () => {
        for (let i = 0; i < 7; i++) {
          const cell = days.nth(i);
          const [weekday, number] = [cell.locator('div[dir="auto"], span').first(), cell.locator('div[dir="auto"], span').nth(1)];
          const [w, n] = [await boxOf(weekday), await boxOf(number)];
          expect(n.y + n.height / 2, `day ${i + 1}: the number lies below the weekday`).toBeGreaterThan(w.y + w.height / 2);
          expect(Math.abs(n.x + n.width / 2 - (w.x + w.width / 2)), `day ${i + 1}: the two lines share their centre`).toBeLessThanOrEqual(2);
          const face = await boxOf(cell.locator(':scope > div').first());
          expect(face.height, `day ${i + 1}: face height`).toBeLessThanOrEqual(40);
          const c = await boxOf(cell);
          if (touch) expect(c.height, `day ${i + 1}: touch cell`).toBeGreaterThanOrEqual(43.5);
        }
      };
      await measure();
      // step to the week with the 1st of November (Sunday 2026-11-01 = KW 44): there the number line reads „1.11.“
      const week = (await stored(page, SEED_ITEM))!.week;
      const steps = Number(week.slice(-2)) - 44;
      const button = page.locator('[data-panel="details"]').filter({ visible: true }).first().getByRole('button', { name: steps > 0 ? 'Woche zurück' : 'Woche vor' });
      for (let i = 0; i < Math.abs(steps); i++) await (touch ? button.tap() : button.click());
      const sunday = page.getByRole('button', { name: 'Sonntag, 1. November' });
      await expect(sunday).toBeVisible();
      await expect(sunday).toContainText('1.11.');
      await measure();
    });
  });
}

// ── „Verschieben nach …“, Maus 1440 ──

test.describe('Verschieben nach …, Maus 1440', { tag: ['@desktop', '@board', '@details'] }, () => {
  test.beforeEach(async ({ page }) => {
    await gotoReady(page, '/');
  });

  // r14-mw (E25; L-78): the same moves through the sheet „Verschieben nach“ – its week bar (five weeks), column chips, day choice,
  // time switch with range chips and clock fields (before: the submenus Woche, Spalte, Tag, Zeitbereich, Uhrzeit …)
  test('Woche: the week bar marks the item\'s own, KW 42 moves it one week on, one undo entry takes it back; the sheet stays open', async ({ page }) => {
    const item = await newCard(page);
    expect(item.week).toBe(W41);
    await openMenu(page, item.id);
    const sheet = await openSheet(page);
    // five weeks, the own one chosen in the middle
    const weeks = sheetPart(sheet, 'week').getByRole('button', { name: /^KW \d+ ·/ });
    await expect(weeks).toHaveCount(5);
    await expect(weeks.nth(2)).toHaveAccessibleName(/^KW 41 ·/);
    await expect(weeks.nth(2)).toHaveAttribute('aria-pressed', 'true');
    await sheetPart(sheet, 'week').getByRole('button', { name: /^KW 42 ·/ }).click();
    await expect.poll(async () => (await stored(page, item.id))?.week).toBe(W42);
    await expect(toast(page)).toContainText('In KW 42 verschoben');
    await expect(sheet).toBeVisible();
    await undo(page);
    await expect.poll(async () => (await stored(page, item.id))?.week).toBe(W41);
  });

  test('Spalte: every visible column, the own one chosen; a choice recategorises, one undo entry', async ({ page }) => {
    const item = await newCard(page);
    await openMenu(page, item.id);
    const sheet = await openSheet(page);
    const chips = sheetPart(sheet, 'columns').getByRole('button');
    await expect(chips).toHaveCount(4);
    await expect(sheetPart(sheet, 'columns').getByRole('button', { name: 'Interessen/Projekte' })).toHaveAttribute('aria-pressed', 'true');
    await sheetPart(sheet, 'columns').getByRole('button', { name: 'Medizin' }).click();
    const medizin = await columnId(page, 'Medizin');
    await expect.poll(async () => (await stored(page, item.id))?.columnId).toBe(medizin);
    await undo(page);
    await expect.poll(async () => (await stored(page, item.id))?.columnId).not.toBe(medizin);
  });

  test('Tag, Zeitbereich und Uhrzeit: without a day the time switch is locked; with one it sets the range and a clock time, the fields Von and Bis in the sheet', async ({ page }) => {
    const item = await newCard(page);
    await openMenu(page, item.id);
    const sheet = await openSheet(page);
    await expect(sheetPart(sheet, 'timemode')).toHaveAttribute('aria-disabled', 'true');
    await expect(sheet.getByText('erst einen Tag wählen')).toBeVisible();
    const days = sheetPart(sheet, 'day').getByRole('button');
    await expect(days).toHaveCount(8);
    await expect(sheetPart(sheet, 'day').getByRole('button', { name: 'kein Tag' })).toHaveAttribute('aria-pressed', 'true');
    await sheetPart(sheet, 'day').getByRole('button', { name: /^Mittwoch/ }).click();
    await expect.poll(async () => (await stored(page, item.id))?.date).toBe('2026-10-07');
    // a time range: the switch takes the first, a chip another
    await sheetPart(sheet, 'timemode').getByRole('button', { name: 'Zeitbereich' }).click();
    await expect.poll(async () => (await stored(page, item.id))?.timeRangeId).toBe('tr-vormittag');
    // a clock time: 09:00; the fields stand in the sheet (überholt: „Uhrzeit …“ opened the details' field, openTimeField)
    await sheetPart(sheet, 'timemode').getByRole('button', { name: 'Uhrzeit' }).click();
    await expect.poll(async () => (await stored(page, item.id))?.start).toBe('09:00');
    await expect(sheet.getByRole('textbox', { name: 'Von' })).toHaveValue('09:00');
    expect((await stored(page, item.id))?.timeRangeId).toBeUndefined();
    // three entries: day, range, clock time – three undos give the undated card back
    for (let i = 0; i < 3; i++) await undo(page);
    await expect.poll(async () => (await stored(page, item.id))?.date).toBeUndefined();
  });

  test('the chosen stage with a clock time: a press on „Uhrzeit“ again changes nothing and makes no undo entry (P18-B1)', async ({ page }) => {
    const item = await newCard(page);
    await openMenu(page, item.id);
    const sheet = await openSheet(page);
    await sheetPart(sheet, 'day').getByRole('button', { name: /^Mittwoch/ }).click();
    await expect.poll(async () => (await stored(page, item.id))?.date).toBe('2026-10-07');
    await sheetPart(sheet, 'timemode').getByRole('button', { name: 'Uhrzeit' }).click();
    await expect.poll(async () => (await stored(page, item.id))?.start).toBe('09:00');
    const chosen = sheetPart(sheet, 'timemode').getByRole('button', { name: 'Uhrzeit' });
    await expect(chosen).toHaveAttribute('aria-pressed', 'true');
    await chosen.click();
    await page.waitForTimeout(300);
    const after = (await stored(page, item.id))!;
    expect({ start: after.start, timeRangeId: after.timeRangeId }).toEqual({ start: '09:00', timeRangeId: undefined });
    await expect(toast(page).filter({ hasText: 'Zeit entfernt' })).toHaveCount(0);
    // two entries only (day, clock time): two undos give the undated card back
    for (let i = 0; i < 2; i++) await undo(page);
    await expect.poll(async () => (await stored(page, item.id))?.date).toBeUndefined();
  });

  // r13-g28 (G28-E2, Robin V431): the two number fields „KW“ and „Jahr“ became the date picker in week mode – one field takes
  // „45“, „kw 45 2026“ or a date; the error of a number the year lacks is the same text, shown in the picker's preview
  test('Andere …: a typed week (and year) moves the item; a number the year does not have is named, never bent', async ({ page }) => {
    const item = await newCard(page);
    await openMenu(page, item.id);
    // r14-mw (E25): „Andere …“ in the head of the sheet's „Woche“
    let sheet = await openSheet(page);
    await sheet.getByRole('button', { name: 'Andere Woche eingeben' }).click();
    const dialog = page.getByRole('dialog', { name: 'Verschieben nach Woche' });
    await expect(dialog).toBeVisible();
    const week = page.getByRole('textbox', { name: 'Woche eintippen' });
    await expect(week).toBeFocused();
    await week.fill('99');
    await page.keyboard.press('Enter');
    await expect(dialog).toContainText('2026 hat die Kalenderwochen 1 bis 53.');
    await week.fill('kw 45 2026');
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect.poll(async () => (await stored(page, item.id))?.week).toBe('2026-W45');
    // the sheet stays open under the dialog and shows the week (its bar centres it)
    await expect(sheetPart(sheet, 'week').getByRole('button', { name: /^KW 45 ·/ })).toHaveAttribute('aria-pressed', 'true');
    await undo(page);
    await expect.poll(async () => (await stored(page, item.id))?.week).toBe(W41);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    // Esc closes the dialog without moving
    await openMenu(page, item.id);
    sheet = await openSheet(page);
    await sheet.getByRole('button', { name: 'Andere Woche eingeben' }).click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect((await stored(page, item.id))?.week).toBe(W41);
  });

  // r14-mw (E23; überholt: → and ← through the nested levels): one level – Enter on „Verschieben nach …“ opens the sheet with the focus
  // on the item's week, Esc closes it and the focus goes back to the card
  test('keyboard: ↓ to „Verschieben nach …“, Enter opens the sheet (focus on the item\'s week), Esc closes it, the focus goes back to the card', async ({ page }) => {
    const item = await newCard(page);
    await openMenu(page, item.id);
    const focusedName = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');
    // down to „Verschieben nach …“ (Öffnen, Titel bearbeiten, Erledigt, Als Termin – r13-u6, U-E10 –, Kategorie ›, Verschieben nach …);
    // r14-kf (E32, N257; L-78: four steps before): „Kategorie ›“ stands also in a column without categories („Neue Kategorie …“)
    // r14-ma1 (E53, N283; L-78: five steps before): „Auswählen“ stands after „Titel bearbeiten“
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown');
    expect(await focusedName()).toBe('Verschieben nach …');
    await page.keyboard.press('Enter');
    const sheet = page.getByRole('dialog', { name: 'Verschieben nach', exact: true });
    await expect(sheet).toBeVisible();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect.poll(focusedName).toMatch(/^KW 41 ·/);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.closest?.('[data-itemid]')?.getAttribute('data-itemid') ?? '')).toBe(item.id);
    expect((await stored(page, item.id))?.week).toBe(W41);
  });

  test('keys: Alt+1…7 sets the weekday from `code` (the key is a character, as Option+digit types on a Mac), Alt+0 removes it – one undo entry each', async ({ page }) => {
    const item = await newCard(page);
    await expect(cardOf(page, item.id)).toBeFocused();
    const altDigit = (digit: number) =>
      page.evaluate((d) => {
        const ev = new KeyboardEvent('keydown', { key: ['º', '¡', '™', '£', '¢', '∞', '§', '¶'][d], code: `Digit${d}`, altKey: true, bubbles: true, cancelable: true });
        (document.activeElement ?? document.body).dispatchEvent(ev);
        return ev.defaultPrevented;
      }, digit);
    expect(await altDigit(3)).toBe(true);
    await expect.poll(async () => (await stored(page, item.id))?.date).toBe('2026-10-07');
    expect(await altDigit(7)).toBe(true);
    await expect.poll(async () => (await stored(page, item.id))?.date).toBe('2026-10-11');
    expect(await altDigit(0)).toBe(true);
    await expect.poll(async () => (await stored(page, item.id))?.date).toBeUndefined();
    await undo(page);
    await expect.poll(async () => (await stored(page, item.id))?.date).toBe('2026-10-11');
    // not while a field has the focus: the details' note field keeps the digits
    await cardOf(page, item.id).click({ position: { x: 12, y: 12 } });
    await page.keyboard.press('Escape');
    // r13-g9: the note is text at rest – a click on it writes (the field has the focus)
    await page.getByRole('button', { name: 'Kurznotiz bearbeiten', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Kurznotiz' })).toBeFocused();
    expect(await altDigit(2)).toBe(false);
    expect((await stored(page, item.id))?.date).toBe('2026-10-11');
  });
});

// ── Duplicate, Maus 1440 ──

test.describe('Duplizieren, Maus 1440', { tag: ['@desktop', '@board', '@details'] }, () => {
  test.beforeEach(async ({ page }) => {
    await gotoReady(page, '/');
  });

  test('menu „Duplizieren“: a copy directly below, the title marked; one undo entry removes it', async ({ page }) => {
    const item = await newCard(page);
    await openMenu(page, item.id);
    await page.getByRole('menuitem', { name: 'Duplizieren', exact: true }).click();
    await expect.poll(async () => (await fresh(page)).length).toBe(2);
    const copy = (await fresh(page)).find((i) => i.id !== item.id)!;
    expect(copy.columnId).toBe(item.columnId);
    expect(copy.week).toBe(item.week);
    expect(copy.sortKey > item.sortKey, 'the copy stands after the original').toBe(true);
    // the copy's title edit is open with the whole title marked (typing replaces it)
    const field = cardOf(page, copy.id).locator('textarea');
    await expect(field).toBeFocused();
    expect(await field.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd, el.value.length])).toEqual([0, 'Neue Aufgabe'.length, 'Neue Aufgabe'.length]);
    // directly below: no other card of the cell between the two
    const [a, b] = [await boxOf(cardOf(page, item.id)), await boxOf(cardOf(page, copy.id))];
    expect(b.y).toBeGreaterThan(a.y);
    await expect(toast(page)).toContainText('Element dupliziert');
    await page.keyboard.press('Escape');
    await undo(page);
    await expect.poll(async () => (await fresh(page)).length).toBe(1);
  });

  test('Strg+D duplicates the focused card into its cell (the browser\'s bookmark dialog is not opened), Umschalt+D into the next week with day and time moved by 7 days', async ({ page }) => {
    const item = await newCard(page);
    await expect(cardOf(page, item.id)).toBeFocused();
    // the key is consumed (preventDefault) – what keeps Chrome from bookmarking the page; read off a dispatched event, as the handler
    // stops the real one before any later listener. That Chrome's own window stays shut for a trusted key is not verified here.
    const prevented = await page.evaluate(() => {
      const ev = new KeyboardEvent('keydown', { key: 'd', code: 'KeyD', ctrlKey: true, bubbles: true, cancelable: true });
      (document.activeElement ?? document.body).dispatchEvent(ev);
      return ev.defaultPrevented;
    });
    expect(prevented).toBe(true);
    await expect.poll(async () => (await fresh(page)).length).toBe(2);
    await page.keyboard.press('Escape');
    // give the original a day and a time, then Umschalt+D
    await cardOf(page, item.id).focus();
    await page.keyboard.press('Alt+Digit3');
    await expect.poll(async () => (await stored(page, item.id))?.date).toBe('2026-10-07');
    await cardOf(page, item.id).focus();
    await page.keyboard.press('Shift+D');
    await expect.poll(async () => (await fresh(page)).length).toBe(3);
    const next = (await fresh(page)).find((i) => i.week === W42)!;
    expect(next).toMatchObject({ columnId: item.columnId, date: '2026-10-14' });
    expect((await stored(page, item.id))?.week).toBe(W41);
    // r12fs/fs8 (Anf. 4): the toast names the week of the copy
    await expect(toast(page)).toContainText('In KW 42 dupliziert');
    await undo(page);
    await expect.poll(async () => (await fresh(page)).length).toBe(2);
  });

  // r14-gf17 (GF17 requirement 7, K16): the row is „Kopie nächste Woche“, the name of the details
  test('menu „Kopie nächste Woche“ on a dated card: the same weekday one week on, one undo entry', async ({ page }) => {
    const item = await newCard(page);
    await page.keyboard.press('Alt+Digit5');
    await expect.poll(async () => (await stored(page, item.id))?.date).toBe('2026-10-09');
    await openMenu(page, item.id);
    await page.getByRole('menuitem', { name: 'Kopie nächste Woche' }).click();
    await expect.poll(async () => (await fresh(page)).length).toBe(2);
    const copy = (await fresh(page)).find((i) => i.id !== item.id)!;
    expect(copy).toMatchObject({ week: W42, date: '2026-10-16', columnId: item.columnId });
    await undo(page);
    await expect.poll(async () => (await fresh(page)).length).toBe(1);
  });
});

// ── N and the shortcut sheet ──

test.describe('N legt an und der Tastenkürzel-Dialog, Maus 1440', { tag: ['@desktop', '@board', '@kalender', '@details'] }, () => {
  test('board: N without a choice creates in the current week × first column with the title marked; with a chosen card in its cell', async ({ page }) => {
    await gotoReady(page, '/');
    await page.keyboard.press('n');
    await expect.poll(async () => (await fresh(page)).length).toBe(1);
    const first = (await fresh(page))[0];
    expect(first.week).toBe(W41);
    expect(first.columnId).toBe(await columnId(page, 'Interessen/Projekte'));
    const field = cardOf(page, first.id).locator('textarea');
    await expect(field).toBeFocused();
    expect(await field.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 'Neue Aufgabe'.length]);
    await page.keyboard.press('Escape');
    // a card of another column and week is chosen: N creates in ITS cell
    const other = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`).filter({ hasNot: page.locator('[data-itemid="' + first.id + '"]') }), { inset: { top: 200, left: 430, bottom: 160, right: 20 } });
    const otherId = (await other.getAttribute('data-itemid'))!;
    await other.click({ position: { x: 12, y: 8 } });
    await page.keyboard.press('Escape');
    const chosen = (await stored(page, otherId))!;
    await page.keyboard.press('n');
    await expect.poll(async () => (await fresh(page)).length).toBe(2);
    const made = (await fresh(page)).find((i) => i.id !== first.id)!;
    expect(made).toMatchObject({ week: chosen.week, columnId: chosen.columnId });
    await page.keyboard.press('Escape'); // ends the new card's title edit (a field keeps its own undo)
    await undo(page);
    await expect.poll(async () => (await fresh(page)).length).toBe(1);
  });

  test('board: N with a chosen card in a compartment creates in that compartment, as Duplizieren does (P18-B2)', async ({ page }) => {
    await gotoReady(page, '/');
    // compartments Mo–Fr in the first column: „Bearbeiten“ → its „Fächer“ button under the head (r12fs/fs4) → template → „Fertig“
    // r13-gk3 (SPEZ N187 §3.3, L-78): „Spalten bearbeiten“ is a row of the menu „Ansicht“, „Fertig“ ends it (before: „Bearbeiten“)
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    // r13-fk1 (FK1-E1, FK1-E2): the half „Fächer“ and its window (before: „Fächer und Kategorien“)
    await page.locator(SCENE).getByRole('button', { name: 'Fächer von „Interessen/Projekte“ bearbeiten', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: /^Fächer · / });
    // r13-u7: the template is a quick choice of the kind „Wochentage“; r13-g2 (G2-E1): the kind itself lays out Mo–Fr at once
    await dialog.getByRole('radio', { name: 'Wochentage' }).click();
    await expect(toast(page)).toContainText('Fächer: Wochentage');
    await dialog.getByRole('button', { name: 'Fertig' }).click();
    await expect(dialog).toHaveCount(0);
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(500);
    // the bar's button keeps the focus after the click – the board's keys wait for a focus that is no control
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    // a new card below the compartments, then Tuesday: it stands in the compartment „Di“
    const item = await newCard(page);
    await cardOf(page, item.id).focus();
    await page.keyboard.press('Alt+Digit2');
    await expect.poll(async () => (await stored(page, item.id))?.date).toBe('2026-10-06');
    await cardOf(page, item.id).first().focus();
    await page.keyboard.press('n');
    await expect.poll(async () => (await fresh(page)).length).toBe(2);
    const made = (await fresh(page)).find((i) => i.id !== item.id)!;
    // in „Di“ too (its day), not below the compartments without a day
    expect(made).toMatchObject({ week: W41, columnId: item.columnId, date: '2026-10-06' });
    await page.keyboard.press('Escape');
    await undo(page);
    await expect.poll(async () => (await fresh(page)).length).toBe(1);
  });

  test('calendar: N creates at the chosen block\'s day, else today, the day only (no time), the title marked', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await page.keyboard.press('n');
    await expect.poll(async () => (await fresh(page)).length).toBe(1);
    const first = (await fresh(page))[0];
    expect(first).toMatchObject({ date: '2026-10-09', week: W41 });
    expect(first.start).toBeUndefined();
    expect(first.timeRangeId).toBeUndefined();
    await expect(page.locator(`${SCENE} [data-itemid="${first.id}"]`).locator('textarea, input').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // a block of another day is chosen
    const block = await onScreen(page.locator(`${SCENE} [data-calpage="current"] [data-itemid]`).filter({ hasNot: page.locator('[data-itemid="' + first.id + '"]') }), { hitTest: false });
    const blockId = (await block.getAttribute('data-itemid'))!;
    await block.click({ position: { x: 6, y: 6 } });
    const day = (await stored(page, blockId))!.date;
    await page.keyboard.press('Escape');
    await page.locator(`${SCENE} [data-itemid="${blockId}"]`).first().focus();
    await page.keyboard.press('n');
    await expect.poll(async () => (await fresh(page)).length).toBe(2);
    const made = (await fresh(page)).find((i) => i.id !== first.id)!;
    expect(made.date).toBe(day);
    expect(made.start).toBeUndefined();
  });

  test('the shortcut sheet names N, Strg+D, Umschalt+D and Alt+digit', async ({ page }) => {
    await gotoReady(page, '/');
    await page.getByRole('button', { name: /^Konto und Einstellungen/ }).click();
    await page.getByRole('menuitem', { name: 'Tastenkürzel' }).click();
    const dialog = page.getByRole('dialog', { name: 'Tastenkürzel' });
    await expect(dialog.getByText('Wochentag setzen (Montag bis Sonntag)', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Wochentag entfernen', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Duplizieren: direkt darunter, der Titel ist markiert', { exact: true })).toBeVisible();
    await expect(dialog.getByText('In die nächste Woche duplizieren', { exact: true })).toBeVisible();
    await expect(dialog.getByText(/^Neue Aufgabe: im Board/)).toBeVisible();
    // r13-g11 (G11-E6): Umschalt+N; r13-kd4 (requirement 5): in the calendar too
    // r14-bg (E31, N237; L-78: before „des gewählten Kasterls“)
    await expect(dialog.getByText('Neuer Termin: im Board in der Zelle des gewählten Elements, im Kalender am gewählten Tag zur nächsten vollen Stunde', { exact: true })).toBeVisible();
    // Leertaste and D keep their lines
    await expect(dialog.getByText('Heben, dann mit den Pfeilen bewegen', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Erledigt umschalten', { exact: true })).toBeVisible();
  });
});

// ── the time range question ──

test.describe('Zeitbereich löschen, Maus 1440', { tag: ['@desktop', '@einstellungen', '@kalender'] }, () => {
  test('a range with items asks first and names the number; Abbrechen keeps it; Löschen takes the range and leaves the items on their day; undo brings both back', async ({ page }) => {
    await gotoReady(page, '/settings');
    const inRange = (await allItems(page)).filter((i) => i.timeRangeId === 'tr-abend');
    expect(inRange.length).toBeGreaterThan(0);
    const remove = page.getByRole('button', { name: 'Zeitbereich Abendaktivität löschen' });
    await remove.scrollIntoViewIfNeeded();
    await remove.click();
    const ask = page.getByRole('alertdialog');
    await expect(ask).toContainText('Zeitbereich „Abendaktivität“ löschen?');
    await expect(ask).toContainText(`${inRange.length} ${inRange.length === 1 ? 'Element verliert' : 'Elemente verlieren'} den Zeitbereich und ${inRange.length === 1 ? 'bleibt' : 'bleiben'} am Tag`);
    // Abbrechen has the focus (the safe choice) and changes nothing
    await expect(ask.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
    await ask.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(ask).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Abendaktivität: Von', exact: true })).toHaveValue('18:00');
    expect((await allItems(page)).filter((i) => i.timeRangeId === 'tr-abend')).toHaveLength(inRange.length);
    // Löschen
    await remove.click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Löschen' }).click();
    await expect(page.getByRole('textbox', { name: 'Abendaktivität: Von', exact: true })).toHaveCount(0);
    await expect.poll(async () => (await allItems(page)).filter((i) => i.timeRangeId === 'tr-abend').length).toBe(0);
    const after = await allItems(page);
    for (const it of inRange) expect(after.find((i) => i.id === it.id)?.date, `${it.title} stays on its day`).toBe(it.date);
    await page.getByRole('button', { name: 'Rückgängig', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Abendaktivität: Von', exact: true })).toHaveValue('18:00');
    await expect.poll(async () => (await allItems(page)).filter((i) => i.timeRangeId === 'tr-abend').length).toBe(inRange.length);
  });

  test('a range without items goes at once, as before (the toast offers „Rückgängig“)', async ({ page }) => {
    await gotoReady(page, '/settings');
    await page.getByRole('button', { name: '+ Zeitbereich' }).click();
    const fresh = page.getByRole('button', { name: 'Zeitbereich Neuer Bereich löschen' });
    await fresh.scrollIntoViewIfNeeded();
    await fresh.click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Zeitbereich Neuer Bereich löschen' })).toHaveCount(0);
    await expect(toast(page)).toContainText('Zeitbereich gelöscht');
  });
});

// ── the grip: gone (r14-ks, E22; Robin N236 „überleg, ob es nicht generell weggehört“ overturns V040 „die punkte in der ecke 2
// reichen“ – L-78: before the grip showed two rows of two dots in a 44-px handle) ──

for (const [label, tag] of [
  ['iPad hoch 820', '@ipad'],
  ['Handy 390', '@mobile'],
] as const) {
  test.describe(`Kein Griff, ${label}`, { tag: [tag, '@board'] }, () => {
    test('no card carries a grip or dots any more; the cards are there', async ({ page }) => {
      await gotoReady(page, '/');
      await expect(page.locator('[data-tabscene="active"] [data-cardtitle]').first()).toBeVisible();
      await expect(page.locator('[aria-label="Griff zum Verschieben"]')).toHaveCount(0);
      // r14-gp (E35, Robin N265; L-78): the corner dots in the card's padding (`data-gripdots`) are no grip – left out here
      const rows = await page.evaluate(() => [...document.querySelectorAll('[data-tabscene="active"] div')].filter((d) => !d.closest('[data-gripdots]') && d.children.length === 2 && [...d.children].every((c) => c.children.length === 0 && c.getBoundingClientRect().width === 2 && c.getBoundingClientRect().height === 2)).length);
      expect(rows, 'no rows of 2-px dots of a grip').toBe(0);
    });
  });
}

// ── touch: the details' own ways (r12fs/fs8, Robin N056 point 11: the „⋯“ of the details is gone – the week list of the stepper, the
// column chips, the day and time segments and „Aktionen“ carry what its menu offered at the touch) ──

test.describe('Verschieben und Duplizieren am Touch über die Details, iPad hoch 820', { tag: ['@ipad', '@details', '@board'] }, () => {
  test('week (the stepper’s picker, 44-px week cells), column, day and time range by finger in the details; a copy one week on („Aktionen“); each step one undo', async ({ page }) => {
    await gotoReady(page, `/?item=${SEED_ITEM}`);
    const details = page.locator('[data-panel="details"]').filter({ visible: true }).first();
    await expect(details).toBeVisible();
    await expect(details.getByRole('button', { name: 'Mehr', exact: true })).toHaveCount(0);
    const before = (await stored(page, SEED_ITEM))!;

    // week: one on through the stepper's picker (r13-g30, G30-E2: the date picker in „week or day“ instead of the list −4 … +4; the
    // week cell of the row after the item's own week, 44 px to hit)
    await details.getByRole('button', { name: /^Woche wählen: / }).tap();
    const weeks = page.getByRole('dialog', { name: 'Woche wählen' });
    await expect(weeks).toBeVisible();
    await scrimArmed(page); // R13-G30-B3: the scrim's arming window (no fixed wait)
    const rows = await weeks.locator('[data-dprow]').evaluateAll((els) => els.map((e) => e.getAttribute('data-dprow')!));
    const own = rows.indexOf(before.week);
    expect(own, 'the item’s week in the grid, not its last row').toBeGreaterThanOrEqual(0);
    expect(own).toBeLessThan(rows.length - 1);
    const next = weeks.locator(`[data-dpkw="${rows[own + 1]}"]`);
    const nb = await boxOf(next);
    expect(Math.min(nb.width, nb.height)).toBeGreaterThanOrEqual(43.5);
    await next.tap();
    await expect.poll(async () => (await stored(page, SEED_ITEM))?.week).toBe(rows[own + 1]);
    // column: the first chip that is not the item's own
    const columnChips = details.getByRole('button', { pressed: false }).filter({ hasText: /^(Interessen\/Projekte|Medizin|Sport|Freunde und Unternehmungen)$/ });
    await columnChips.first().tap();
    await expect.poll(async () => (await stored(page, SEED_ITEM))?.columnId).not.toBe(before.columnId);
    // day: Thursday of the item's (new) week in the day segment
    await details.getByRole('button', { name: /^Donnerstag/ }).tap();
    await expect.poll(async () => (await stored(page, SEED_ITEM))?.date).toBeDefined();
    expect(new Date(`${(await stored(page, SEED_ITEM))!.date}T12:00:00Z`).getUTCDay()).toBe(4);
    // a time range on that day: „Zeitbereich“ takes the first one, „Vormittag“
    await details.getByRole('button', { name: 'Zeitbereich', exact: true }).tap();
    await expect.poll(async () => (await stored(page, SEED_ITEM))?.timeRangeId).toBe('tr-vormittag');
    const moved = (await stored(page, SEED_ITEM))!;

    // a copy one week on
    const knownIds = new Set((await allItems(page)).map((i) => i.id));
    await details.getByRole('button', { name: 'Kopie nächste Woche' }).tap();
    await expect.poll(async () => (await allItems(page)).length).toBe(knownIds.size + 1);
    const copy = (await allItems(page)).find((i) => !knownIds.has(i.id))!;
    expect(copy).toMatchObject({ title: before.title, timeRangeId: 'tr-vormittag', columnId: moved.columnId });
    expect(copy.week).not.toBe(moved.week);

    // five steps, five undo entries, newest first (a hardware keyboard at the iPad): copy, range, day, column, week
    await undo(page);
    await expect.poll(async () => (await allItems(page)).length).toBe(knownIds.size);
    await undo(page);
    await expect.poll(async () => (await stored(page, SEED_ITEM))?.timeRangeId).toBe(before.timeRangeId);
    await undo(page);
    await expect.poll(async () => (await stored(page, SEED_ITEM))?.date).toBe(before.date);
    await undo(page);
    await expect.poll(async () => (await stored(page, SEED_ITEM))?.columnId).toBe(before.columnId);
    await undo(page);
    await expect.poll(async () => (await stored(page, SEED_ITEM))?.week).toBe(before.week);
  });
});

// The card menu of a pinboard item card in its phone route (its head, Z12; r12fs/fs8: the details' „⋯“ is gone). r14-mf (E23, Robin
// N222 „So kleine Menüs dann verschachtelt“): the level „Element …“ is gone. r14-mw (E23, E25): „Verschieben nach …“ opens the sheet
// from below (überholt: its submenus each in the place of the one before, P18-B4 – that rule stays for the menus' other submenus)
test.describe('Verschieben nach … am Handy 390', { tag: ['@mobile', '@details'] }, () => {
  test('the card menu`s „Verschieben nach …“ opens the sheet from below; a day pick moves the item, the sheet stays open', async ({ page }) => {
    await gotoReady(page, '/');
    const cards = await page.evaluate(
      () =>
        new Promise<{ id: string; kind: string; refId: string }[]>((resolve, reject) => {
          const req = indexedDB.open('boardy');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const get = db.transaction('canvas_cards', 'readonly').objectStore('canvas_cards').getAll();
            get.onsuccess = () => {
              db.close();
              resolve(get.result as { id: string; kind: string; refId: string }[]);
            };
            get.onerror = () => reject(get.error);
          };
        }),
    );
    const card = cards.find((c) => c.kind === 'item')!;
    expect(card, 'an item card of the seed pinboard').toBeDefined();
    await gotoReady(page, `/item/${card.refId}?card=${encodeURIComponent(card.id)}`);
    const before = (await stored(page, card.refId))!;
    await page.waitForTimeout(400); // the route's opening window (D12)
    await page.getByRole('button', { name: 'Kartenmenü' }).filter({ visible: true }).first().tap();
    const cardMenu = page.getByRole('menu', { name: /^Karte:/ });
    await expect(cardMenu).toBeVisible();
    // r14-mf: „Verschieben nach …“ stands in the card menu itself (no level „Element …“)
    await expect(page.getByRole('menuitem', { name: 'Element …' })).toHaveCount(0);
    // r14-mw (E23, E25; L-78 – before: its submenus in the card menu's place, P18-B4): the row opens the sheet from below
    await page.getByRole('menuitem', { name: 'Verschieben nach …' }).tap();
    const sheet = page.getByRole('dialog', { name: 'Verschieben nach', exact: true });
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute('data-movesheet', 'bottom');
    await expect(cardMenu).toHaveCount(0);
    // the first weekday that is not the item's own; the sheet stays open
    await sheet.locator('[data-placepart="day"]').getByRole('button', { name: /^(Montag|Dienstag|Mittwoch)/, pressed: false }).first().tap();
    await expect.poll(async () => (await stored(page, card.refId))?.date).not.toBe(before.date);
    expect((await stored(page, card.refId))?.date).toBeDefined();
    await expect(sheet).toBeVisible();
  });
});

// ── N at the phone board ──

test.describe('N am Handy-Board, Handy 390', { tag: ['@mobile', '@handy', '@board'] }, () => {
  // r13-g12 (G12-E2, E6): the choice of the floating „+“ names the kind – „Aufgabe in <Spalte> anlegen“
  // r14-al1 (E48, L-78 mit N214-12/N283): the „+“ opens the sheet „Neu“ – the chip „Medizin“, then „Aufgabe“
  test('N (a keyboard at the phone) does what the floating „+“ does: the sheet „Neu“ opens, a column and „Aufgabe“ create in the current week', async ({ page }) => {
    await gotoReady(page, '/');
    await page.keyboard.press('n');
    const sheet = page.getByRole('dialog', { name: 'Neu', exact: true });
    await expect(sheet).toBeVisible();
    await expect.poll(async () => (await fresh(page)).length).toBe(0);
    await sheet.getByRole('button', { name: 'Medizin', exact: true }).tap();
    await sheet.getByRole('button', { name: /^Aufgabe in Medizin, KW \d+ anlegen$/ }).tap();
    await expect.poll(async () => (await fresh(page)).length).toBe(1);
    expect((await fresh(page))[0].week).toBe(W41);
  });
});
