// r13-g28 (Auftrag runde13-gestaltung, Paket G28; V431 „datums auwahl generell zb bei wh unzufriedenstllend standard datumsfeld“):
// „Verschieben nach … › Woche › Andere …“ opens the date picker in week mode as a dialog without a trigger instead of the two
// number fields „KW“ and „Jahr“. Coarse criteria: (a) „Andere …“ without number fields, for one item and for the multiple choice;
// (b) the result as before (weekday and clock time stay, routines as before); (c) errors from the typing, nothing guessed.
// The decisions G28-E1 (week mode: a row is the target, the pointer lights the row, the picked week a band, the keys ↑/↓, Bild,
// Pos1/Ende, Enter) and G28-E2 (the dialog: centred from 768 px, a sheet below; title and „Jetzt in KW … Wochentag und Uhrzeit
// bleiben.“; typed „46“, „kw 7 2027“, „15.11.“; one press moves and closes; Esc and „Abbrechen“ close).
// Test data: the default seed (today Friday 2026-10-09, KW 41); a plain task of KW 41 with a day, given a clock time.
// r13-g30 (G30-E2): the details' week stepper opens the date picker in „week or day“ itself – „Andere …“ is no longer there. The
// touch cases reach the dialog through the item menu instead: the iPad by its menu (a right click, the same menu a long press
// gives), the phone by the pinboard card's menu on its details page („Kartenmenü › Verschieben nach …“; until r14-mf with
// „Element …“ between them).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, scrimArmed, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const ROUTINES = '/?seed=42&weeks=6&cols=2&perCell=3&routines=3';
const WEEK_TOAST = 'Einzelne Tage verschiebst du im Kalender';
/** Screenshots of the changed places for the proof (only when asked: R13G28_SHOTS=<folder>). */
const SHOTS = process.env.R13G28_SHOTS;

interface Row {
  id: string;
  title: string;
  week: string;
  date?: string;
  start?: string;
  end?: string;
  doneAt?: number;
  recurrenceId?: string;
}

async function readItems(page: Page): Promise<Row[]> {
  return page.evaluate(
    () =>
      new Promise<Row[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction('items', 'readonly').objectStore('items').getAll();
          all.onsuccess = () => {
            resolve(all.result as Row[]);
            db.close();
          };
          all.onerror = () => reject(all.error);
        };
      }),
  );
}
const stored = async (page: Page, id: string) => (await readItems(page)).find((i) => i.id === id);

async function putItem(page: Page, row: Row): Promise<void> {
  await page.evaluate(
    (r) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('items', 'readwrite');
          tx.objectStore('items').put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    row,
  );
}

/** Calendar arithmetic of the test itself (UTC days; the app computes without Date). */
function plusDays(date: string, n: number): string {
  const t = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) + n * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** A plain open task of KW 41 with a day, given the clock time 09:30–10:15 (then the page reloads: the app reads it at its start). */
async function timedTask(page: Page, path = '/'): Promise<Row> {
  await gotoReady(page, '/');
  const it = (await readItems(page)).filter((i) => i.week === W41 && !!i.date && !i.doneAt && !i.recurrenceId).sort((a, b) => (a.id < b.id ? -1 : 1))[0];
  expect(it, 'a plain seed task of KW 41 with a day').toBeDefined();
  const row = { ...it, start: '09:30', end: '10:15' };
  await putItem(page, row);
  await gotoReady(page, path.replace('<id>', it.id));
  return row;
}

/**
 * r13-g30: an item card of the seed pinboard, its item made a plain task of KW 41 on Wednesday 7 October with 09:30–10:15; its
 * details page on the phone with the card (`?card=`), which carries the card menu.
 */
async function pinnedTimedTask(page: Page): Promise<Row> {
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
  const card = cards.find((c) => c.kind === 'item');
  expect(card, 'an item card of the seed pinboard').toBeDefined();
  const it = (await stored(page, card!.refId))!;
  const row: Row = { ...it, week: W41, date: '2026-10-07', start: '09:30', end: '10:15' };
  delete row.doneAt;
  delete row.recurrenceId;
  await putItem(page, row);
  await gotoReady(page, `/item/${row.id}?card=${encodeURIComponent(card!.id)}`);
  return row;
}

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Verschieben nach Woche' });
const picker = (page: Page) => page.locator('[data-datepicker]');
const field = (page: Page) => picker(page).locator('[data-dpinput]');
const preview = (page: Page) => picker(page).locator('[data-dppreview]');
const weekRow = (page: Page, week: string) => picker(page).locator(`[data-dpweek="${week}"]`);
const monthHead = (page: Page) => picker(page).locator('[data-dpmonth]');
const cardOf = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-itemid="${id}"]`);
const toast = (page: Page) => page.getByRole('alert');
const undo = (page: Page) => page.keyboard.press('Control+z');
const activeWeek = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.dpweek ?? null);

/**
 * Right click on the card, „Verschieben nach …“ and „Andere …“ in the head of the sheet's „Woche“ (r14-mw, E25; L-78 – before
 * „Verschieben nach … › Woche › Andere …“): the week dialog over the sheet.
 */
async function otherWeekFromMenu(page: Page, id: string): Promise<void> {
  // the sheet stays open after a pick (E25) – an earlier one closes first
  const sheet = page.getByRole('dialog', { name: 'Verschieben nach', exact: true });
  if ((await sheet.count()) > 0) {
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  }
  await cardOf(page, id).click({ button: 'right', position: { x: 12, y: 8 } });
  await page.getByRole('menuitem', { name: 'Verschieben nach …' }).click();
  await page.getByRole('dialog', { name: 'Verschieben nach', exact: true }).getByRole('button', { name: 'Andere Woche eingeben' }).click();
  await expect(dialog(page)).toBeVisible();
}

/** The weekday and clock time stay: the same day of the week in `week` (the test's own arithmetic), the same start and end. */
async function expectMoved(page: Page, before: Row, weeks: number): Promise<void> {
  await expect.poll(async () => (await stored(page, before.id))?.date).toBe(plusDays(before.date!, weeks * 7));
  const after = (await stored(page, before.id))!;
  expect({ start: after.start, end: after.end }).toEqual({ start: before.start, end: before.end });
}

test.describe('r13-g28: Maus 1440', { tag: ['@desktop', '@board'] }, () => {
  test('(a)(b) „Andere …“: mittig, ohne Zahlfelder, Fokus im Feld (markiert); „46“ zeigt KW 46 und ihren Monat; Enter verschiebt, Wochentag und Uhrzeit bleiben, ein Rückgängig', async ({ page }) => {
    const item = await timedTask(page);
    await otherWeekFromMenu(page, item.id);
    const d = dialog(page);
    await expect(picker(page)).toHaveAttribute('data-datepicker', 'centred');
    const box = await boxOf(d);
    expect(Math.abs(box.x - (1440 - 280) / 2), 'centred across').toBeLessThanOrEqual(1);
    expect(box.width).toBe(280);
    expect(Math.abs(box.y + box.height / 2 - 450), 'centred top to bottom').toBeLessThanOrEqual(24);
    expect(box.y + box.height).toBeLessThanOrEqual(900);
    await expect(d).toContainText('Verschieben nach Woche');
    await expect(d).toContainText('Jetzt in KW 41 2026. Wochentag und Uhrzeit bleiben.');
    // no number fields any more
    await expect(page.getByRole('textbox', { name: 'Kalenderwoche' })).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Jahr' })).toHaveCount(0);
    await expect(d.getByRole('button', { name: 'Verschieben', exact: true })).toHaveCount(0);
    // the field: the week, marked
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue('KW 41 2026');
    expect(await field(page).evaluate((el) => [(el as HTMLInputElement).selectionStart, (el as HTMLInputElement).selectionEnd])).toEqual([0, 'KW 41 2026'.length]);
    await expect(picker(page).locator('[data-dpquick]')).toHaveCount(4);
    // week mode: the item's week picked (and this week), the rows 32 px with the mouse
    await expect(monthHead(page)).toHaveAttribute('data-dpmonth', '2026-10');
    await expect(weekRow(page, W41)).toHaveAttribute('data-dpstate', /\bselected\b.*\bcurrent\b/);
    await expect(weekRow(page, W41)).toHaveAttribute('aria-selected', 'true');
    expect((await boxOf(weekRow(page, '2026-W43'))).height).toBe(32);
    if (SHOTS) await d.screenshot({ path: `${SHOTS}/1440-dialog.png` });
    // R13-G28-B1: emptied (as for a multiple choice over several weeks), the placeholder fits the field as drawn (mono font)
    await page.keyboard.press('Backspace');
    await expect(field(page)).toHaveValue('');
    const fit = await field(page).evaluate((el) => {
      const input = el as HTMLInputElement;
      const s = getComputedStyle(input);
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      if (s.letterSpacing !== 'normal') (ctx as unknown as { letterSpacing: string }).letterSpacing = s.letterSpacing;
      return { text: input.placeholder, need: ctx.measureText(input.placeholder).width, room: input.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) };
    });
    test.info().annotations.push({ type: 'placeholder-fit', description: JSON.stringify(fit) });
    expect(fit.text).toBe('z. B. 46, kw 7, 15.11.');
    expect(fit.need, `the placeholder needs ${fit.need} px of ${fit.room}`).toBeLessThanOrEqual(fit.room);
    // „46“: its week and month, ringed, nothing taken yet
    await page.keyboard.type('46');
    await expect(preview(page)).toHaveText('KW 46 · 9.–15. Nov 2026');
    await expect(monthHead(page)).toHaveAttribute('data-dpmonth', '2026-11');
    await expect(weekRow(page, '2026-W46')).toHaveAttribute('data-dpcandidate', '1');
    expect((await stored(page, item.id))?.week).toBe(W41);
    if (SHOTS) await d.screenshot({ path: `${SHOTS}/1440-getippt.png` });
    await page.keyboard.press('Enter');
    await expect(d).toHaveCount(0);
    await expect.poll(async () => (await stored(page, item.id))?.week).toBe('2026-W46');
    await expectMoved(page, item, 5);
    await expect(toast(page)).toContainText('KW 46');
    // one undo entry
    await undo(page);
    await expect.poll(async () => (await stored(page, item.id))?.week).toBe(W41);
    expect((await stored(page, item.id))?.date).toBe(item.date);
  });

  test('(c) „kw 53 2027“ nennt den Fehler und verschiebt nicht; Esc und „Abbrechen“ schließen ohne Änderung, der Fokus geht an das Kasterl; ein Klick auf einen Tag verschiebt seine Woche', async ({ page }) => {
    const item = await timedTask(page);
    await otherWeekFromMenu(page, item.id);
    await page.keyboard.type('kw 53 2027');
    await expect(preview(page)).toHaveText('2027 hat die Kalenderwochen 1 bis 52.');
    await expect(preview(page)).toHaveAttribute('data-dppreview', 'error');
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toBeVisible();
    expect((await stored(page, item.id))?.week).toBe(W41);
    // Esc: closed, nothing changed; r14-mw (E25; L-78): the focus back on „Andere …“ of the sheet that stays open, a second Esc closes
    // the sheet and the focus goes back to the card that opened the menu
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    expect((await stored(page, item.id))?.week).toBe(W41);
    await expect(page.getByRole('dialog', { name: 'Verschieben nach', exact: true }).getByRole('button', { name: 'Andere Woche eingeben' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Verschieben nach', exact: true })).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.itemid ?? null)).toBe(item.id);
    // „Abbrechen“
    await otherWeekFromMenu(page, item.id);
    await dialog(page).getByRole('button', { name: 'Abbrechen' }).click();
    await expect(dialog(page)).toHaveCount(0);
    expect((await stored(page, item.id))?.week).toBe(W41);
    // a click on a day of KW 43 picks that week (the whole row is the target)
    await otherWeekFromMenu(page, item.id);
    await picker(page).locator('[data-dpcell="2026-10-21"]').click();
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(async () => (await stored(page, item.id))?.week).toBe('2026-W43');
    await expectMoved(page, item, 2);
    await undo(page);
    await expect.poll(async () => (await stored(page, item.id))?.week).toBe(W41);
  });

  test('Wochen-Modus (G28-E1): der Zeiger hebt die ganze Zeile hervor; ↓ aus dem Feld, ↑/↓ wochenweise, Pos1/Ende, Bild ab; Enter verschiebt; „kw 7 2027“ und „15.11.“', async ({ page }) => {
    const item = await timedTask(page);
    await otherWeekFromMenu(page, item.id);
    // the pointer over a day lights the whole row (controlHover), the others stay plain
    const band = (week: string) => weekRow(page, week).evaluate((el) => getComputedStyle(el.firstElementChild as Element).backgroundColor);
    const plain = await band('2026-W43');
    await picker(page).locator('[data-dpcell="2026-10-22"]').hover();
    await expect.poll(() => band('2026-W43')).not.toBe(plain);
    expect(await band('2026-W42')).toBe(plain);
    const lit = await band('2026-W43');
    await picker(page).locator('[data-dpweek="2026-W43"] [data-dpcell="2026-10-19"]').hover();
    expect(await band('2026-W43'), 'the same light over every day of the row').toBe(lit);
    if (SHOTS) await dialog(page).screenshot({ path: `${SHOTS}/1440-zeiger.png` });
    // typed: „kw 7 2027“ and „15.11.“ name their weeks (the field keeps its focus under the pointer); Esc leaves all as it was
    await expect(field(page)).toBeFocused();
    await field(page).fill('kw 7 2027');
    await expect(preview(page)).toHaveText('KW 7 · 15.–21. Feb 2027');
    await expect(monthHead(page)).toHaveAttribute('data-dpmonth', '2027-02');
    await field(page).fill('15.11.');
    await expect(preview(page)).toHaveText('KW 46 · 9.–15. Nov 2026');
    await expect(weekRow(page, '2026-W46')).toHaveAttribute('data-dpcandidate', '1');
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    expect((await stored(page, item.id))?.week).toBe(W41);
    // the keys, opened afresh: ↓ from the field onto the item's week
    await otherWeekFromMenu(page, item.id);
    await expect(field(page)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => activeWeek(page)).toBe(W41);
    const keys: [string, string][] = [
      ['ArrowDown', '2026-W42'],
      ['ArrowDown', '2026-W43'],
      ['ArrowUp', '2026-W42'],
      ['End', '2026-W44'],
      ['Home', '2026-W40'],
      // Bild ab: the week of the Thursday a month on (1.10. → 1.11., KW 44)
      ['PageDown', '2026-W44'],
      ['ArrowDown', '2026-W45'],
    ];
    for (const [key, week] of keys) {
      await page.keyboard.press(key);
      await expect.poll(() => activeWeek(page), key).toBe(week);
    }
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(async () => (await stored(page, item.id))?.week).toBe('2026-W45');
    await expectMoved(page, item, 4);
  });

  test('Mehrfachauswahl: „3 Elemente. …“; ein Klick verschiebt alle drei, die Auswahl geht, ein Rückgängig holt alle zurück; Esc lässt alles, der Fokus geht an „Verschieben …“', async ({ page }) => {
    await gotoReady(page, '/');
    const list = await page.evaluate(() =>
      [...document.querySelectorAll('[data-tabscene="active"] [data-itemid][data-inline="1"]')]
        .filter((e) => {
          const r = e.getBoundingClientRect();
          const at = document.elementFromPoint(r.left + 10, r.bottom - 4);
          return r.width > 0 && r.top > 200 && r.bottom < innerHeight - 160 && r.left >= 0 && r.right <= innerWidth - 20 && !!at && e.contains(at) && !/, erledigt/.test(e.getAttribute('aria-label') ?? '');
        })
        .slice(0, 3)
        .map((e) => {
          const r = e.getBoundingClientRect();
          return { id: e.getAttribute('data-itemid') ?? '', x: r.x + 10, y: r.bottom - 4 };
        }),
    );
    expect(list.length, 'three cards in view').toBe(3);
    const before = await Promise.all(list.map(async (k) => (await stored(page, k.id))!));
    for (const k of list) {
      await page.keyboard.down('Control');
      await page.mouse.click(k.x, k.y);
      await page.keyboard.up('Control');
    }
    const bar = page.locator(`${SCENE} [data-selectionbar]`);
    await expect(bar).toContainText('3 ausgewählt');
    const move = page.locator(`${SCENE} [data-selectionaction="move"]`);
    const open = async () => {
      await move.click();
      await page.getByRole('menuitem', { name: 'Woche', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Andere Woche eingeben' }).click();
      await expect(dialog(page)).toBeVisible();
    };
    await open();
    await expect(dialog(page)).toContainText('3 Elemente. Wochentag und Uhrzeit bleiben.');
    // Esc: nothing moves, the choice stays, the focus goes back to the bar's button
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect(bar).toContainText('3 ausgewählt');
    await expect(move).toBeFocused();
    await open();
    await weekRow(page, '2026-W45').click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(toast(page)).toContainText('3 Elemente in KW 45 verschoben');
    for (const b of before) await expect.poll(async () => (await stored(page, b.id))?.week).toBe('2026-W45');
    await expect(bar).toHaveCount(0);
    await undo(page);
    for (const b of before) await expect.poll(async () => (await stored(page, b.id))?.week).toBe(b.week);
  });

  test('Routine-Kasterl: dieselbe Rückmeldung wie die Liste – der Toast, keine Änderung', async ({ page }) => {
    await gotoReady(page, ROUTINES);
    await expect(page.locator(`${SCENE} [data-routinecheck="rt-1"]`)).toHaveCount(1);
    const id = `rt-1~${W41}`;
    await expect(cardOf(page, id)).toHaveCount(1);
    await otherWeekFromMenu(page, id);
    await page.keyboard.type('46');
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toHaveCount(0);
    await expect(toast(page)).toContainText(WEEK_TOAST);
    expect((await stored(page, id))?.week).toBe(W41);
  });
});

test.describe('r13-g28: iPad hoch 820 (Touch)', { tag: ['@ipad', '@details'] }, () => {
  test('aus dem Element-Menü: mittig, 376 breit, kein Fokus im Feld, Zeilen 44 px; der öffnende Tipp schließt nicht; ein Tipp auf einen Tag verschiebt seine Woche', async ({ page }) => {
    const item = await timedTask(page);
    // r13-g30: the item menu (the details' stepper opens its own picker now)
    await cardOf(page, item.id).click({ button: 'right', position: { x: 12, y: 8 } });
    // r14-mw (E25; L-78): „Verschieben nach …“ opens the sheet, „Andere …“ stands in the head of its „Woche“
    await page.getByRole('menuitem', { name: 'Verschieben nach …' }).tap();
    await page.getByRole('dialog', { name: 'Verschieben nach', exact: true }).getByRole('button', { name: 'Andere Woche eingeben' }).tap();
    await expect(dialog(page)).toBeVisible();
    await scrimArmed(page);
    await expect(dialog(page), 'the opening tap does not close it').toBeVisible();
    await expect(picker(page)).toHaveAttribute('data-datepicker', 'centred');
    const box = await boxOf(dialog(page));
    expect(box.width).toBe(376);
    expect(Math.abs(box.x - (820 - 376) / 2)).toBeLessThanOrEqual(1);
    await expect(field(page)).not.toBeFocused();
    for (const w of ['2026-W40', '2026-W41', '2026-W42', '2026-W43', '2026-W44', '2026-W45']) expect((await boxOf(weekRow(page, w))).height, w).toBeGreaterThanOrEqual(44);
    expect((await boxOf(dialog(page).getByRole('button', { name: 'Abbrechen' }))).height).toBeGreaterThanOrEqual(44);
    await picker(page).locator('[data-dpcell="2026-10-29"]').tap();
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(async () => (await stored(page, item.id))?.week).toBe('2026-W44');
    await expectMoved(page, item, 3);
  });
});

test.describe('r13-g28: Handy 390 (Touch)', { tag: ['@mobile', '@details', '@handy'] }, () => {
  test('auf der Handy-Seite: Blatt unten (8 px rundum, 374 breit) mit der Überschrift des Dialogs, Zeilen 44 px, kein Fokus im Feld; „In 2 Wochen“ verschiebt', async ({ page }) => {
    // r13-g30: on the phone the dialog comes from the pinboard card's menu on its details page (the stepper opens its own picker)
    const item = await pinnedTimedTask(page);
    await page.waitForTimeout(400); // the route's opening window (D12)
    await page.getByRole('button', { name: 'Kartenmenü' }).filter({ visible: true }).first().tap();
    // r14-mf (E23): „Verschieben nach …“ stands in the card menu itself (no level „Element …“ any more); r14-mw (E25; L-78): it
    // opens the sheet from below, „Andere …“ in the head of its „Woche“
    await page.getByRole('menuitem', { name: 'Verschieben nach …' }).tap();
    await page.getByRole('dialog', { name: 'Verschieben nach', exact: true }).getByRole('button', { name: 'Andere Woche eingeben' }).tap();
    await expect(dialog(page)).toBeVisible();
    await expect(picker(page)).toHaveAttribute('data-datepicker', 'sheet');
    const box = await boxOf(dialog(page));
    const vp = page.viewportSize()!;
    expect({ left: box.x, width: box.width, bottom: Math.round(vp.height - (box.y + box.height)) }).toEqual({ left: 8, width: 374, bottom: 8 });
    expect(box.y, 'whole in the view').toBeGreaterThanOrEqual(8);
    await expect(dialog(page)).toContainText('Verschieben nach Woche');
    await expect(dialog(page)).toContainText('Jetzt in KW 41 2026.');
    await expect(field(page)).not.toBeFocused();
    expect((await boxOf(weekRow(page, '2026-W42'))).height).toBeGreaterThanOrEqual(44);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/390-blatt.png`, clip: { x: 0, y: box.y - 8, width: vp.width, height: box.height + 16 } });
    await picker(page).locator('[data-dpquick="in2Weeks"]').tap();
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(async () => (await stored(page, item.id))?.week).toBe('2026-W43');
    await expectMoved(page, item, 2);
  });
});
