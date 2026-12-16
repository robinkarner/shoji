// r13-g27 (Auftrag runde13-gestaltung, Paket G27; V431): the date picker typed, by its quick choices and by the keyboard, at
// „Beginn“ and „Ende“ of „Wiederholen › Benutzerdefiniert …“. Coarse criteria: (a) typed, picked or by the keys the draft holds
// exactly the day meant, nothing unknown is guessed; (b) the keyboard way works without a mouse, Tab stays in the window; (c) no
// render outside the window while typing and moving the focus.
// The decisions G27-E1 to G27-E4: the text field with its preview (the month jumps to the candidate and rings it, Enter takes,
// an error stays and names its reason), the quick choices „start“ and „end“ (an end counts from its start), the keys (↓ and a
// typed character on the trigger open; ↓ from the field into the grid; one tab stop in the grid), the first focus (the field
// with the mouse, its content marked; at the touch none – and on the phone the month folds away while the field has the focus).
// Test data: the default seed (today Friday 2026-10-09, KW 41); an item of KW 41 without a day and without a recurrence; the
// editor switched to „Tage“ (daily), so the stored start is the picked day itself.

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, scrimArmed, test } from './fixtures';

const W41 = '2026-W41';
const TODAY = '2026-10-09';

interface Row {
  id: string;
  week?: string;
  recurrenceId?: string;
  seriesId?: string;
  date?: string;
  from?: string;
  until?: string;
  unit?: string;
}

/** All rows of an IndexedDB store of the app. */
async function stored(page: Page, store: 'items' | 'recurrences'): Promise<Row[]> {
  return page.evaluate(async (name) => {
    const db = await new Promise<IDBDatabase>((ok, bad) => {
      const req = indexedDB.open('boardy');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => bad(req.error);
    });
    const all = await new Promise<Row[]>((ok) => {
      const r = db.transaction([name], 'readonly').objectStore(name).getAll();
      r.onsuccess = () => ok(r.result as Row[]);
    });
    db.close();
    return all;
  }, store);
}

/** An ordinary item of KW 41 without a day and without a recurrence (its templates start today). */
async function plainItem(page: Page): Promise<string> {
  const id = (await stored(page, 'items')).filter((i) => i.week === W41 && !i.recurrenceId && !i.date).map((i) => i.id).sort()[0];
  if (!id) throw new Error('no item without a day in KW 41');
  return id;
}

const details = (page: Page) => page.locator('[data-panel="details"]');
const editor = (page: Page) => details(page).locator('[data-repeateditor]');
const startButton = (page: Page) => editor(page).locator('[data-datebutton="Beginn"]');
const endButton = (page: Page) => editor(page).locator('[data-datebutton="Ende"]');
const picker = (page: Page) => page.locator('[data-datepicker]');
const field = (page: Page) => picker(page).locator('[data-dpinput]');
const preview = (page: Page) => picker(page).locator('[data-dppreview]');
const quick = (page: Page, key: string) => picker(page).locator(`[data-dpquick="${key}"]`);
const cell = (page: Page, date: string) => picker(page).locator(`[data-dpcell="${date}"]`);
const monthHead = (page: Page) => picker(page).locator('[data-dpmonth]');

type Counts = Record<string, number>;
const windowStart = (page: Page, label: string) => page.evaluate((l) => (window as unknown as { __appRenderWindow: { start(l: string): boolean } }).__appRenderWindow.start(l), label);
const windowStop = (page: Page) => page.evaluate(() => (window as unknown as { __appRenderWindow: { stop(): Counts } }).__appRenderWindow.stop());

type Press = 'click' | 'tap';
const press = (l: Locator, how: Press) => (how === 'tap' ? l.tap() : l.click());

/** Calendar arithmetic of the test itself (UTC days; the app computes without Date). */
function plusDays(date: string, n: number): string {
  const t = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) + n * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}
function plusMonths(date: string, n: number): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7)) - 1 + n;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(Number(date.slice(8, 10)), last))).toISOString().slice(0, 10);
}
const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
/** The trigger's text of a day: „Mi, 18.11.2026“. */
function label(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  return `${WEEKDAYS[d.getUTCDay()]}, ${d.getUTCDate()}.${d.getUTCMonth() + 1}.${d.getUTCFullYear()}`;
}

/** Opens „Wiederholen › Benutzerdefiniert …“ of the shown item and switches it to daily. */
async function openEditor(page: Page, how: Press): Promise<void> {
  const pick = details(page).locator('[data-repeatpick]');
  await pick.scrollIntoViewIfNeeded();
  await press(pick, how);
  await press(page.getByRole('menuitem', { name: 'Benutzerdefiniert …' }), how);
  await expect(editor(page)).toBeVisible();
  await press(editor(page).getByRole('button', { name: 'Tage', exact: true }), how);
  await startButton(page).scrollIntoViewIfNeeded();
  await expect(startButton(page)).toHaveText(/Fr, 9\.10\.2026/);
}

/** The details of the plain item of KW 41 at 1440 with the editor open. */
async function desk(page: Page, query = ''): Promise<string> {
  await gotoReady(page, '/');
  const id = await plainItem(page);
  await gotoReady(page, `/?item=${id}${query}`);
  await expect(details(page)).toHaveAttribute('data-detailsitem', id);
  await openEditor(page, 'click');
  return id;
}

/** „Fertig“ stores exactly this day as the start of the new daily recurrence. */
async function expectStoredStart(page: Page, id: string, how: Press, date: string): Promise<void> {
  await press(editor(page).locator('[data-repeatdone]'), how);
  await expect.poll(async () => (await stored(page, 'recurrences')).filter((r) => r.seriesId === id).map((r) => [r.unit, r.from])).toEqual([['day', date]]);
}

/** The element holding the focus, as the test reads it: its date cell, its quick choice, the field or its name. */
function focused(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return 'none';
    if (!el.closest('[data-datepicker]')) return `outside:${el.getAttribute('data-datebutton') ?? el.tagName}`;
    if (el.dataset.dpcell) return `cell:${el.dataset.dpcell}`;
    if (el.dataset.dpquick) return `quick:${el.dataset.dpquick}`;
    if (el.dataset.dpinput) return 'field';
    if (el.dataset.dpprev) return 'prev';
    if (el.dataset.dpnext) return 'next';
    return `other:${el.getAttribute('role') ?? el.tagName}`;
  });
}

/** A picture of the window and its trigger for the evidence (cut to the window). */
async function shot(page: Page, name: string, trigger: Locator): Promise<void> {
  const p = await boxOf(picker(page));
  const b = await boxOf(trigger);
  const vp = page.viewportSize()!;
  const x = Math.max(0, Math.min(p.x, b.x) - 12);
  const y = Math.max(0, Math.min(p.y, b.y) - 12);
  const right = Math.min(vp.width, Math.max(p.x + p.width, b.x + b.width) + 12);
  const bottom = Math.min(vp.height, Math.max(p.y + p.height, b.y + b.height) + 12);
  await page.screenshot({ path: test.info().outputPath(`${name}.png`), clip: { x, y, width: right - x, height: bottom - y } });
}

/** Ten entries of G25-E4 (today Friday 9 October 2026) and the preview each shows. */
const TYPED: [string, string, string][] = [
  ['morgen', '2026-10-10', 'Samstag, 10. Oktober 2026 · KW 41'],
  ['übermorgen', '2026-10-11', 'Sonntag, 11. Oktober 2026 · KW 41'],
  ['28.10.', '2026-10-28', 'Mittwoch, 28. Oktober 2026 · KW 44'],
  ['2026-11-15', '2026-11-15', 'Sonntag, 15. November 2026 · KW 46'],
  ['3. Jän', '2027-01-03', 'Sonntag, 3. Jänner 2027 · KW 53'],
  ['in 3 tagen', '2026-10-12', 'Montag, 12. Oktober 2026 · KW 42'],
  ['in 1 monat', '2026-11-09', 'Montag, 9. November 2026 · KW 46'],
  ['fr', '2026-10-09', 'Freitag, 9. Oktober 2026 · KW 41'],
  ['nächsten freitag', '2026-10-16', 'Freitag, 16. Oktober 2026 · KW 42'],
  ['kw 46 2027', '2027-11-15', 'Montag, 15. November 2027 · KW 46'],
];

const MONTHS = ['Jänner', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const monthName = (date: string) => `${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;

test.describe('r13-g27: Leiste im Fluss 1440 (Maus, Tastatur)', { tag: ['@desktop', '@details'] }, () => {
  test('(a) Tippen: Fokus im Textfeld, Inhalt markiert; zehn Eingaben zeigen ihre Vorschau, der Monat springt, der Kandidat trägt den Ring, nichts wird übernommen; ein Fehler bleibt offen; Enter übernimmt', async ({ page }) => {
    const id = await desk(page);
    await startButton(page).click();
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue('9.10.2026');
    expect(await field(page).evaluate((el) => [(el as HTMLInputElement).selectionStart, (el as HTMLInputElement).selectionEnd]), 'the whole content marked').toEqual([0, 9]);
    await expect(preview(page)).toHaveAttribute('data-dppreview', 'unchanged');
    await expect(preview(page)).toHaveText('');
    for (const [text, date, words] of TYPED) {
      await field(page).fill(text);
      await expect(preview(page), text).toHaveText(words);
      await expect(preview(page)).toHaveAttribute('data-dppreview', 'pick');
      await expect(monthHead(page), text).toHaveText(monthName(date));
      await expect(cell(page, date), text).toHaveAttribute('data-dpcandidate', '1');
      await expect(picker(page).locator('[data-dpcandidate]'), 'one candidate').toHaveCount(1);
      await expect(startButton(page), 'nothing taken while typing').toHaveText(/Fr, 9\.10\.2026/);
    }
    await field(page).fill('28.10.');
    await shot(page, 'g27-1440-tippen', startButton(page));
    // an error: Enter keeps the window open and names the reason, the draft unchanged
    for (const [text, reason] of [
      ['15', 'Monat fehlt – z. B. 15.11.'],
      ['31.4.', 'Den 31.4. gibt es nicht.'],
      ['bald', 'Kein Datum erkannt – z. B. 15.11., morgen, Fr oder KW 46.'],
    ]) {
      await field(page).fill(text);
      await page.keyboard.press('Enter');
      await expect(preview(page)).toHaveText(reason);
      await expect(preview(page)).toHaveAttribute('data-dppreview', 'error');
      await expect(picker(page)).toBeVisible();
      await expect(field(page)).toBeFocused();
      await expect(picker(page).locator('[data-dpcandidate]')).toHaveCount(0);
    }
    await expect(startButton(page)).toHaveText(/Fr, 9\.10\.2026/);
    // a valid one: Enter takes it and closes, the focus back on the trigger
    await field(page).fill('28.10.');
    await page.keyboard.press('Enter');
    await expect(picker(page)).toHaveCount(0);
    await expect(startButton(page)).toHaveText(/Mi, 28\.10\.2026/);
    await expect(startButton(page)).toBeFocused();
    // Enter on the unchanged field closes without a change
    await startButton(page).click();
    await expect(field(page)).toHaveValue('28.10.2026');
    await page.keyboard.press('Enter');
    await expect(picker(page)).toHaveCount(0);
    await expect(startButton(page)).toHaveText(/Mi, 28\.10\.2026/);
    await expectStoredStart(page, id, 'click', '2026-10-28');
  });

  test('(a) ruhig beim Tippen (R13-G27-B2): Feld, Monat und Fenster stehen bei jedem Zeichen still, auch wenn der Hinweis auf zwei Zeilen umbricht', async ({ page }) => {
    await desk(page);
    await startButton(page).click();
    await expect(field(page)).toBeFocused();
    const where = async () => ({ field: (await boxOf(field(page))).y, month: (await boxOf(monthHead(page))).y, window: await boxOf(picker(page)), preview: (await boxOf(preview(page))).height });
    const first = await where();
    expect(first.preview, 'the preview keeps its two lines while blank').toBeCloseTo(36, 0);
    // „morgen“ and „nächsten freitag“ change between a hint (two lines at 256 px) and a day (one line) – so did the field (B2)
    for (const text of ['morgen', 'nächsten freitag', 'bald']) {
      await field(page).fill('');
      for (const ch of text) {
        await page.keyboard.type(ch);
        expect(await where(), `${text}: after „${ch}“`).toEqual(first);
      }
    }
    await expect(preview(page)).toHaveText('Kein Datum erkannt – z. B. 15.11., morgen, Fr oder KW 46.');
    const lines = await preview(page).evaluate((el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      return new Set(Array.from(r.getClientRects()).map((b) => Math.round(b.top))).size;
    });
    expect(lines, 'the hint wraps to two lines here').toBe(2);
    await shot(page, 'g27-1440-hinweis', startButton(page));
  });

  test('(a) ein Zeichen auf dem Auslöser öffnet mit dem Zeichen im Textfeld; weiter getippt und Enter übernimmt; N legt dabei nichts an', async ({ page }) => {
    const id = await desk(page);
    // the trigger focused (a click opens, Esc gives the focus back)
    await startButton(page).click();
    await page.keyboard.press('Escape');
    await expect(startButton(page)).toBeFocused();
    const items = (await stored(page, 'items')).length;
    await page.keyboard.press('n');
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue('n');
    await page.keyboard.press('Escape');
    await expect(picker(page)).toHaveCount(0);
    expect((await stored(page, 'items')).length, 'N on the trigger created no item').toBe(items);
    await expect(startButton(page)).toBeFocused();
    await page.keyboard.press('2');
    await expect(field(page)).toBeFocused();
    await expect(field(page)).toHaveValue('2');
    expect(await field(page).evaluate((el) => (el as HTMLInputElement).selectionStart), 'the caret after the character').toBe(1);
    await page.keyboard.type('8.10.');
    await expect(field(page)).toHaveValue('28.10.');
    await expect(preview(page)).toHaveText('Mittwoch, 28. Oktober 2026 · KW 44');
    await page.keyboard.press('Enter');
    await expect(picker(page)).toHaveCount(0);
    await expect(startButton(page)).toHaveText(/Mi, 28\.10\.2026/);
    await expectStoredStart(page, id, 'click', '2026-10-28');
  });

  test('(b) Tastatur allein: Öffnen, ↓, 2× →, ↓, Bild ab, Enter ergibt das errechnete Datum (7 Tasten); Tab läuft Feld → Schnellwahl → ‹ › → Raster und bleibt im Fenster; ein Tab-Halt im Raster', async ({ page }) => {
    const id = await desk(page);
    await startButton(page).click();
    await page.keyboard.press('Escape');
    await expect(startButton(page)).toBeFocused();
    // the seven keys from the value (today): 2 days, 1 week and 1 month on
    const expected = plusMonths(plusDays(TODAY, 2 + 7), 1);
    await page.keyboard.press('Enter');
    await expect(field(page)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    expect(await focused(page)).toBe(`cell:${TODAY}`);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('PageDown');
    expect(await focused(page)).toBe(`cell:${expected}`);
    await expect(monthHead(page)).toHaveText(monthName(expected));
    await page.keyboard.press('Enter');
    await expect(picker(page)).toHaveCount(0);
    await expect(startButton(page)).toHaveText(new RegExp(label(expected).replace(/\./g, '\\.')));
    await expect(startButton(page)).toBeFocused();
    // ↓ on the trigger opens as well; Tab runs through the window and stays in it
    await page.keyboard.press('ArrowDown');
    await expect(field(page)).toBeFocused();
    await expect(picker(page).locator('[data-dpcell][tabindex="0"]'), 'one tab stop in the grid (R13-G26-B5)').toHaveCount(1);
    const order: string[] = [await focused(page)];
    for (let i = 0; i < 9; i++) {
      await page.keyboard.press('Tab');
      order.push(await focused(page));
    }
    expect(order).toEqual(['field', 'quick:today', 'quick:tomorrow', 'quick:nextMonday', 'quick:in1Week', 'quick:in2Weeks', 'prev', 'next', `cell:${expected}`, 'field']);
    await page.keyboard.press('Shift+Tab');
    expect(await focused(page), 'Umschalt+Tab from the field: the grid’s stop').toBe(`cell:${expected}`);
    // the other keys of the grid (G27-E1, core moveFocus)
    const steps: [string, string][] = [
      ['Home', plusDays(expected, -2)], // 18.11.2026 is a Wednesday: Monday 16.11.
      ['End', plusDays(expected, 4)], // Sunday 22.11.
      ['Shift+PageUp', plusMonths(plusDays(expected, 4), -12)],
      ['t', TODAY],
      ['ArrowLeft', plusDays(TODAY, -1)],
      ['ArrowUp', plusDays(TODAY, -8)],
      ['PageUp', plusMonths(plusDays(TODAY, -8), -1)],
      ['Shift+PageDown', plusMonths(plusDays(TODAY, -8), 11)],
    ];
    for (const [key, date] of steps) {
      await page.keyboard.press(key);
      expect(await focused(page), key).toBe(`cell:${date}`);
      await expect(monthHead(page), key).toHaveText(monthName(date));
    }
    // Space picks
    await page.keyboard.press('Space');
    await expect(picker(page)).toHaveCount(0);
    const last = steps[steps.length - 1][1];
    await expect(startButton(page)).toHaveText(new RegExp(label(last).replace(/\./g, '\\.')));
    await expectStoredStart(page, id, 'click', last);
  });

  test('Ende: Tage vor dem Beginn überspringt die Tastatur, getippt sind sie ein Fehler; die Schnellwahl zählt ab dem Beginn', async ({ page }) => {
    await desk(page);
    // the start on Friday 16 October by its quick choice „In 1 Woche“ (tooltip: its day)
    await startButton(page).click();
    await expect(quick(page, 'in1Week')).toHaveAttribute('title', 'Fr, 16.10.2026');
    await expect(picker(page).locator('[data-dpquick]')).toHaveCount(5);
    await quick(page, 'in1Week').click();
    await expect(picker(page)).toHaveCount(0);
    await expect(startButton(page)).toHaveText(/Fr, 16\.10\.2026/);
    await editor(page).getByRole('button', { name: 'am Datum', exact: true }).click();
    await endButton(page).click();
    await expect(field(page)).toBeFocused();
    // the end's quick choices from the start
    await expect(picker(page).locator('[data-dpquick]')).toHaveCount(4);
    await expect(quick(page, 'long4Weeks')).toHaveAttribute('title', label(plusDays('2026-10-16', 27)));
    await expect(quick(page, 'long3Months')).toHaveAttribute('title', 'Fr, 15.1.2027');
    // typed before the start: an error with the bound; „3.1.“ means the coming January
    await field(page).fill('12.10.2026');
    await expect(preview(page)).toHaveText('Frühestens Fr, 16.10.2026.');
    await field(page).fill('3.1.');
    await expect(preview(page)).toHaveText('Sonntag, 3. Jänner 2027 · KW 53');
    // the keys: from the start day ← finds no pickable day before it and stays
    await field(page).fill('16.10.');
    await page.keyboard.press('ArrowDown');
    expect(await focused(page)).toBe('cell:2026-10-16');
    await page.keyboard.press('ArrowLeft');
    expect(await focused(page)).toBe('cell:2026-10-16');
    await page.keyboard.press('ArrowUp');
    expect(await focused(page)).toBe('cell:2026-10-16');
    await page.keyboard.press('Escape');
    // „3 Monate lang“: from the start 16.10. to 15.1.
    await endButton(page).click();
    await quick(page, 'long3Months').click();
    await expect(picker(page)).toHaveCount(0);
    await expect(endButton(page)).toHaveText(/Fr, 15\.1\.2027/);
  });

  test('(c) Render-Probe (Anf. 5): bei offenem Fenster 5 Zeichen tippen und 10 Fokusschritte im Raster – Inspector 0, RepeatEditor 0 (das Fenster selbst > 0); Gegenfall: ein Tag rendert den Editor', async ({ page }) => {
    await desk(page, '&hud=1');
    await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow)).toBe('object');
    await editor(page).getByRole('button', { name: 'am Datum', exact: true }).click();
    await endButton(page).click();
    await expect(field(page)).toBeFocused();
    await scrimArmed(page);
    expect(await windowStart(page, 'g27-typing')).toBe(true);
    await page.keyboard.type('1.11.');
    await expect(preview(page)).toHaveText('Sonntag, 1. November 2026 · KW 44');
    await page.keyboard.press('ArrowDown');
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'PageDown', 'PageUp', 'End']) await page.keyboard.press(key);
    expect(await focused(page)).toBe('cell:2026-11-15');
    await page.waitForTimeout(300);
    const typing = await windowStop(page);
    test.info().annotations.push({ type: 'renders-typing', description: JSON.stringify(typing) });
    expect(typing.Inspector ?? 0, 'Inspector').toBe(0);
    expect(typing.RepeatEditor ?? 0, 'RepeatEditor').toBe(0);
    expect(typing.DatePicker ?? 0, 'the window itself renders').toBeGreaterThanOrEqual(10);
    // counter case in the same run: a picked day renders the editor
    expect(await windowStart(page, 'g27-pick')).toBe(true);
    await page.keyboard.press('Enter');
    await expect(picker(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    const picked = await windowStop(page);
    test.info().annotations.push({ type: 'renders-pick', description: JSON.stringify(picked) });
    expect(picked.RepeatEditor ?? 0, 'RepeatEditor after a pick').toBeGreaterThanOrEqual(1);
    await expect(endButton(page)).toHaveText(/So, 15\.11\.2026/);
  });
});

test.describe('r13-g27: Overlay am iPad hoch 820 (Touch)', { tag: ['@ipad', '@details'] }, () => {
  test('beim Öffnen kein Fokus im Textfeld; Schnellwahl als 44-px-Tasten; ein Tipp auf „Morgen“ übernimmt; getippt im Feld mit Enter', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await plainItem(page);
    await gotoReady(page, `/?item=${id}`);
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
    await openEditor(page, 'tap');
    await startButton(page).tap();
    await expect(picker(page)).toHaveAttribute('data-datepicker', 'docked');
    await scrimArmed(page);
    expect(await focused(page), 'no field focused at the touch').not.toBe('field');
    await expect(monthHead(page)).toHaveText('Oktober 2026');
    for (const key of ['today', 'tomorrow', 'nextMonday', 'in1Week', 'in2Weeks']) {
      const b = await boxOf(quick(page, key));
      expect(b.height, key).toBeGreaterThanOrEqual(44 - 0.5);
      expect(b.width, key).toBeGreaterThanOrEqual(44 - 0.5);
    }
    // wholly in view
    const p = await boxOf(picker(page));
    const vp = page.viewportSize()!;
    expect(p.y).toBeGreaterThanOrEqual(8 - 0.5);
    expect(p.y + p.height).toBeLessThanOrEqual(vp.height - 8 + 0.5);
    await quick(page, 'tomorrow').tap();
    await expect(picker(page)).toHaveCount(0);
    await expect(startButton(page)).toHaveText(/Sa, 10\.10\.2026/);
    // the field by finger: the month stays (docked, no sheet), Enter takes
    await startButton(page).tap();
    await scrimArmed(page);
    await field(page).tap();
    await expect(field(page)).toBeFocused();
    await expect(monthHead(page)).toHaveCount(1);
    await field(page).fill('14.10.');
    await page.keyboard.press('Enter');
    await expect(picker(page)).toHaveCount(0);
    await expect(startButton(page)).toHaveText(/Mi, 14\.10\.2026/);
    await expectStoredStart(page, id, 'tap', '2026-10-14');
  });
});

test.describe('r13-g27: Handy-Seite 390 (Touch)', { tag: ['@mobile', '@details', '@handy'] }, () => {
  test('beim Öffnen kein Fokus im Textfeld; mit Fokus im Feld ist der Monat zugeklappt, Vorschau und Schnellwahl stehen, das Blatt bleibt unten; Enter übernimmt; der erste Tipp auf die Schnellwahl übernimmt auch mit Fokus im Feld', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await plainItem(page);
    await page.goto(`/item/${id}`);
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
    await openEditor(page, 'tap');
    await startButton(page).tap();
    await expect(picker(page)).toHaveAttribute('data-datepicker', 'sheet');
    await scrimArmed(page);
    expect(await focused(page), 'no field focused at the touch').not.toBe('field');
    await expect(monthHead(page)).toHaveText('Oktober 2026');
    await expect(picker(page).locator('[data-dpcell]')).toHaveCount(42);
    const vp = page.viewportSize()!;
    const open = await boxOf(picker(page));
    expect(open.y, 'the sheet wholly in view').toBeGreaterThanOrEqual(0);
    expect(vp.height - (open.y + open.height)).toBeCloseTo(8, 0);
    await page.screenshot({ path: test.info().outputPath('g27-390-blatt.png'), clip: { x: 0, y: open.y - 16, width: vp.width, height: vp.height - open.y + 16 } });
    // the field by finger: the month folds away, preview and quick choices stay, the sheet stays at the bottom edge
    await field(page).tap();
    await expect(field(page)).toBeFocused();
    await expect(monthHead(page)).toHaveCount(0);
    await expect(picker(page).locator('[data-dpcell]')).toHaveCount(0);
    await expect(preview(page)).toBeVisible();
    await expect(quick(page, 'tomorrow')).toBeVisible();
    await field(page).fill('morgen');
    await expect(preview(page)).toHaveText('Samstag, 10. Oktober 2026 · KW 41');
    const folded = await boxOf(picker(page));
    expect(vp.height - (folded.y + folded.height), 'still 8 px over the bottom edge').toBeCloseTo(8, 0);
    expect(folded.height, 'folded: much lower than open').toBeLessThan(open.height / 2);
    await page.screenshot({ path: test.info().outputPath('g27-390-getippt.png'), clip: { x: 0, y: folded.y - 16, width: vp.width, height: vp.height - folded.y + 16 } });
    await page.keyboard.press('Enter');
    await expect(picker(page)).toHaveCount(0);
    await expect(startButton(page)).toHaveText(/Sa, 10\.10\.2026/);
    // R13-G27-B1: typed, the month folded – the first tap on a quick choice takes it (the field keeps its focus, nothing moves
    // under the finger)
    await startButton(page).tap();
    await scrimArmed(page);
    await field(page).tap();
    await expect(field(page)).toBeFocused();
    await field(page).fill('morgen');
    await expect(monthHead(page)).toHaveCount(0);
    await quick(page, 'nextMonday').tap();
    await expect(picker(page), 'the first tap took the chip').toHaveCount(0);
    await expect(startButton(page)).toHaveText(/Mo, 12\.10\.2026/);
    // a quick choice by finger, the field not focused
    await startButton(page).tap();
    await scrimArmed(page);
    await quick(page, 'in1Week').tap();
    await expect(picker(page)).toHaveCount(0);
    await expect(startButton(page)).toHaveText(/Fr, 16\.10\.2026/);
    await expectStoredStart(page, id, 'tap', '2026-10-16');
  });
});
