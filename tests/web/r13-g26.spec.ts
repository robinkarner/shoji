// r13-g26 (Auftrag runde13-gestaltung, Paket G26; V431): the date picker as a building block – the frame (DatePickerLayer), the
// month head and the grid (DatePicker) at „Beginn“ of „Wiederholen › Benutzerdefiniert …“ (DateButton). The early review's coarse
// criteria: (a) the window stands right and wholly in view in the in-flow panel (1440), the overlay (820 touch, 1024 mouse) and on
// the phone's details page (390, and a 375 × 667 phone); (b) Esc and a press beside close only the window – nothing below is
// picked or closed – and at the touch the opening tap does not close it; (c) the draft holds exactly the picked day.
// The rest of the package: the end „am Datum“ with the band from the start and the days before it unpickable (G26-E7), a start
// moved after the end leaves the end standing in `bad` and „Fertig“ names the reason; a view switch (Back in the browser) closes
// the window (BM-11, registerTransientLayer); a second Esc acts as today in the editor; the render probe (requirement 5): paging
// and the pointer over the cells render neither the details nor the editor, a picked day renders the editor (counter case).
// Test data: the default seed (today Friday 2026-10-09, KW 41); an item of KW 41 without a day and without a recurrence. The
// editor is switched to „Tage“ (daily), so the stored start is the picked day itself (a weekly rule starts on its first weekday).

import type { Locator, Page } from '@playwright/test';

import { ansicht } from './ansicht';
import { boxOf, expect, gotoReady, onScreen, scrimArmed, test } from './fixtures';
import { boardPanelRight } from './leisteSeite';

const W41 = '2026-W41';
const SCENE = '[data-tabscene="active"]';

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
const cell = (page: Page, date: string) => picker(page).locator(`[data-dpcell="${date}"]`);
const sideState = (page: Page) => page.locator(`${SCENE} [data-side="details"]`).getAttribute('data-sidestate');
const toast = (page: Page) => page.getByRole('alert');

/** The days of the window that carry the band (`data-dpstate` „range“), in order. */
const bandDays = (page: Page) => picker(page).locator('[data-dpcell]').evaluateAll((els) => els.filter((e) => /\brange\b/.test(e.getAttribute('data-dpstate') ?? '')).map((e) => e.getAttribute('data-dpcell')));

/** The days from `a` to `b` (both included, the same month). */
function daysFromTo(a: string, b: string): string[] {
  const out: string[] = [];
  for (let d = Number(a.slice(8)); d <= Number(b.slice(8)); d++) out.push(`${a.slice(0, 8)}${String(d).padStart(2, '0')}`);
  return out;
}

type Counts = Record<string, number>;
const windowStart = (page: Page, label: string) => page.evaluate((l) => (window as unknown as { __appRenderWindow: { start(l: string): boolean } }).__appRenderWindow.start(l), label);
const windowStop = (page: Page) => page.evaluate(() => (window as unknown as { __appRenderWindow: { stop(): Counts } }).__appRenderWindow.stop());

type Press = 'click' | 'tap';
const press = (l: Locator, how: Press) => (how === 'tap' ? l.tap() : l.click());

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

/** The details' scroll container: its scroll position, and where the trigger stands. */
async function detailsScroll(page: Page): Promise<number> {
  return details(page).evaluate((p) => {
    const s = [...p.querySelectorAll('*')].find((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.clientHeight > 200);
    return s ? s.scrollTop : -1;
  });
}

/** (a) docked: under the trigger (MENU_GAP 4 ± 1) or – no room below – above it; left edge at the trigger or held 8 px inside. */
async function expectDocked(page: Page, width: number): Promise<{ box: { x: number; y: number; width: number; height: number } }> {
  await expect(picker(page)).toHaveAttribute('data-datepicker', 'docked');
  const b = await boxOf(startButton(page));
  const p = await boxOf(picker(page));
  const vp = page.viewportSize()!;
  expect(p.width, 'width of the window').toBeCloseTo(width, 0);
  if (p.y > b.y) expect(Math.abs(p.y - (b.y + b.height + 4)), 'top = trigger bottom + 4').toBeLessThanOrEqual(1);
  else expect(Math.abs(p.y + p.height - (b.y - 4)), 'no room below: bottom = trigger top − 4').toBeLessThanOrEqual(1);
  const heldLeft = Math.abs(p.x - b.x) <= 1 || Math.abs(p.x + p.width - (vp.width - 8)) <= 1;
  expect(heldLeft, `left edge ${p.x} at the trigger (${b.x}) or held 8 px inside`).toBe(true);
  expect(p.x).toBeGreaterThanOrEqual(8 - 0.5);
  expect(p.y).toBeGreaterThanOrEqual(8 - 0.5);
  expect(p.x + p.width).toBeLessThanOrEqual(vp.width - 8 + 0.5);
  expect(p.y + p.height).toBeLessThanOrEqual(vp.height - 8 + 0.5);
  return { box: p };
}

/** Every day cell of the window has at least `min` px on both sides (the touch: 44), with the mouse exactly `exact`. */
async function expectCells(page: Page, opts: { min?: number; exact?: number }): Promise<void> {
  const sizes = await picker(page)
    .locator('[data-dpcell]')
    .evaluateAll((els) => els.map((e) => ({ w: e.getBoundingClientRect().width, h: e.getBoundingClientRect().height })));
  expect(sizes.length, 'six weeks of seven days').toBe(42);
  for (const s of sizes) {
    if (opts.exact !== undefined) {
      expect(s.w).toBeCloseTo(opts.exact, 0);
      expect(s.h).toBeCloseTo(opts.exact, 0);
    }
    if (opts.min !== undefined) {
      expect(s.w).toBeGreaterThanOrEqual(opts.min - 0.5);
      expect(s.h).toBeGreaterThanOrEqual(opts.min - 0.5);
    }
  }
}

/**
 * The middle of another card that stands wholly in view in the left half of the window (picked before the window opens: its
 * scrim then covers everything) – without the window, a press there would choose that card.
 */
async function otherCardPoint(page: Page, id: string): Promise<{ x: number; y: number; id: string }> {
  const vp = page.viewportSize()!;
  // r14-sl1 (E19, L-78): beside the board's panel on the right (from 768 px) the board is narrower than half the window at 820 –
  // there the card stands wholly left of the panel
  const side = page.locator(`${SCENE} [data-side="details"][data-sidestate="open"][data-sideedge="right"]`);
  const right = (await side.count()) > 0 ? vp.width - (await boxOf(side.first())).x : vp.width / 2;
  const card = await onScreen(page.locator(`${SCENE} [data-itemid]:not([data-itemid="${id}"])`), { inset: { top: 60, right } });
  const b = await boxOf(card);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, id: (await card.getAttribute('data-itemid'))! };
}

/** A picture of the window and its trigger for the evidence (cut to the window). */
async function shot(page: Page, name: string, trigger: Locator = startButton(page)): Promise<void> {
  const p = await boxOf(picker(page));
  const b = await boxOf(trigger);
  const vp = page.viewportSize()!;
  const x = Math.max(0, Math.min(p.x, b.x) - 12);
  const y = Math.max(0, Math.min(p.y, b.y) - 12);
  const right = Math.min(vp.width, Math.max(p.x + p.width, b.x + b.width) + 12);
  const bottom = Math.min(vp.height, Math.max(p.y + p.height, b.y + b.height) + 12);
  await page.screenshot({ path: test.info().outputPath(`${name}.png`), clip: { x, y, width: right - x, height: bottom - y } });
}

/** (c) „Fertig“ stores exactly the picked day as the start of the new daily recurrence. */
async function expectStoredStart(page: Page, id: string, how: Press, date: string): Promise<void> {
  await press(editor(page).locator('[data-repeatdone]'), how);
  // the item becomes the series (its id is the series' id, as in r13-w3)
  await expect.poll(async () => (await stored(page, 'recurrences')).filter((r) => r.seriesId === id).map((r) => [r.unit, r.from])).toEqual([['day', date]]);
  await expect(details(page).locator('[data-repeat]')).toHaveAttribute('data-repeat', 'routine');
}

test.describe('r13-g26: Leiste im Fluss 1440 (Maus)', { tag: ['@desktop', '@details'] }, () => {
  test('(a)(b) angedockt unter „Beginn“, 280 breit, Zellen 32, Höhe in vier Monaten gleich; die Details scrollen nicht; ein Esc schließt nur das Fenster, Fokus am Auslöser', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await plainItem(page);
    await gotoReady(page, `/?item=${id}`);
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
    await openEditor(page, 'click');
    const scrollBefore = await detailsScroll(page);
    const buttonBefore = await boxOf(startButton(page));
    await startButton(page).click();
    await expect(picker(page)).toBeVisible();
    await expect(startButton(page)).toHaveAttribute('aria-expanded', 'true');
    const { box } = await expectDocked(page, 280);
    await expectCells(page, { exact: 32 });
    // today and the value: Friday 9 October is both (the template starts today)
    await expect(cell(page, '2026-10-09')).toHaveAttribute('data-dpstate', 'selected today');
    // r13-g27 (G27-E4): with the mouse the first focus is the text field; the day stays the grid's tab stop
    await expect(picker(page).locator('[data-dpinput]')).toBeFocused();
    await expect(cell(page, '2026-10-09')).toHaveAttribute('data-dpfocus', '1');
    await expect(picker(page).locator('[data-dpmonth]')).toHaveText('Oktober 2026');
    expect(await detailsScroll(page), 'opening scrolls nothing').toBe(scrollBefore);
    expect((await boxOf(startButton(page))).y, 'the trigger stays where it was').toBeCloseTo(buttonBefore.y, 0);
    await shot(page, 'g26-1440-angedockt');
    // the same height in four months in a row (Feb 2027 has four full weeks, Nov 2026 six touched ones)
    for (const month of ['November 2026', 'Dezember 2026', 'Jänner 2027', 'Februar 2027']) {
      await picker(page).locator('[data-dpnext]').click();
      await expect(picker(page).locator('[data-dpmonth]')).toHaveText(month);
      expect((await boxOf(picker(page))).height, month).toBe(box.height);
    }
    // one Esc: only the window – the editor open, the draft unchanged, the details on the same item, the focus on the trigger
    await page.keyboard.press('Escape');
    await expect(picker(page)).toHaveCount(0);
    await expect(editor(page)).toBeVisible();
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
    await expect(startButton(page)).toHaveText(/Fr, 9\.10\.2026/);
    await expect(startButton(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(startButton(page)).toBeFocused();
    expect(await detailsScroll(page), 'closing scrolls nothing').toBe(scrollBefore);
    // a second Esc acts as today in the editor, as on its chip „Tage“ (BM-02: no field, so the details close)
    expect(await sideState(page)).toBe('open');
    await page.keyboard.press('Escape');
    await expect.poll(() => sideState(page)).toBe('closed');
  });

  test('(b)(c) Klick daneben auf eine andere Karte schließt nur das Fenster und wählt sie nicht; ein Klick auf einen Tag übernimmt und schließt, „Fertig“ speichert genau ihn', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await plainItem(page);
    await gotoReady(page, `/?item=${id}`);
    await openEditor(page, 'click');
    const other = await otherCardPoint(page, id);
    await startButton(page).click();
    await expect(picker(page)).toBeVisible();
    await scrimArmed(page); // the scrim's arming window (SCRIM_ARM_MS, as every menu): a press in it does not close yet
    // beside: the middle of another card on the board – without the window this click would pick it
    await page.mouse.click(other.x, other.y);
    await expect(picker(page)).toHaveCount(0);
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
    await expect(editor(page)).toBeVisible();
    await expect(startButton(page)).toHaveText(/Fr, 9\.10\.2026/);
    // a day: taken over, the window closes, the focus back on the trigger
    await startButton(page).click();
    await cell(page, '2026-10-14').click();
    await expect(picker(page)).toHaveCount(0);
    await expect(startButton(page)).toHaveText(/Mi, 14\.10\.2026/);
    await expect(startButton(page)).toHaveAccessibleName('Beginn: Mittwoch, 14. Oktober 2026, KW 42');
    await expect(startButton(page)).toBeFocused();
    // opened again on the picked day; a day of the next month after paging
    await startButton(page).click();
    await expect(cell(page, '2026-10-14')).toHaveAttribute('data-dpstate', 'selected');
    await picker(page).locator('[data-dpnext]').click();
    await cell(page, '2026-11-03').click();
    await expect(startButton(page)).toHaveText(/Di, 3\.11\.2026/);
    await expectStoredStart(page, id, 'click', '2026-11-03');
  });

  test('Ende (G26-E7): Beginn nach dem Ende – das Ende bleibt, Rand bad, „Fertig“ nennt den Grund; Tage vor dem Beginn gesperrt („vor Beginn“), ein Klick ändert nichts; das Band reicht vom Beginn bis zum Zeiger bzw. zur Wahl; „Fertig“ speichert beides, ein Rückgängig', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await plainItem(page);
    await gotoReady(page, `/?item=${id}`);
    await openEditor(page, 'click');
    // the end „am Datum“ lies on the start (Friday 9 October, today); the start then moves to Wednesday 14 October and the end
    // stays where it is (R13-G26-B6: only switching to „am Datum“ lays an end never picked on the start)
    await editor(page).getByRole('button', { name: 'am Datum', exact: true }).click();
    await expect(endButton(page)).toHaveText(/Fr, 9\.10\.2026/);
    await expect(endButton(page)).not.toHaveAttribute('aria-invalid', 'true');
    await startButton(page).click();
    await cell(page, '2026-10-14').click();
    await expect(endButton(page)).toHaveText(/Fr, 9\.10\.2026/);
    await expect(endButton(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(startButton(page)).not.toHaveAttribute('aria-invalid', 'true');
    await editor(page).locator('[data-repeatdone]').click();
    await expect(editor(page)).toContainText('Das Ende liegt vor dem Beginn.');
    expect((await stored(page, 'recurrences')).filter((r) => r.seriesId === id)).toEqual([]);
    // the end's window: the days before the start are unpickable, with the reason as description and tooltip
    await endButton(page).click();
    await expect(picker(page)).toBeVisible();
    await expect(picker(page).locator('[data-dpmonth]')).toHaveText('Oktober 2026');
    for (const d of ['2026-10-01', '2026-10-09', '2026-10-13']) {
      await expect(cell(page, d)).toHaveAttribute('aria-disabled', 'true');
      await expect(cell(page, d)).toHaveAttribute('aria-description', 'vor Beginn');
      await expect(cell(page, d)).toHaveAttribute('title', 'vor Beginn');
    }
    await expect(cell(page, '2026-10-14')).not.toHaveAttribute('aria-disabled', 'true');
    // the value before the start: picked, but no band
    await expect(cell(page, '2026-10-09')).toHaveAttribute('data-dpstate', 'selected today disabled');
    expect(await bandDays(page)).toEqual([]);
    const off = await boxOf(cell(page, '2026-10-13'));
    await page.mouse.click(off.x + off.width / 2, off.y + off.height / 2);
    await expect(picker(page)).toBeVisible();
    await expect(endButton(page)).toHaveText(/Fr, 9\.10\.2026/);
    // the pointer: the band runs from the start to the day under it
    await cell(page, '2026-10-20').hover();
    await expect.poll(() => bandDays(page)).toEqual(daysFromTo('2026-10-14', '2026-10-20'));
    // a pick: the band from the start to it
    await cell(page, '2026-10-28').click();
    await expect(picker(page)).toHaveCount(0);
    await expect(endButton(page)).toHaveText(/Mi, 28\.10\.2026/);
    await expect(endButton(page)).toHaveAccessibleName('Ende: Mittwoch, 28. Oktober 2026, KW 44');
    await expect(endButton(page)).not.toHaveAttribute('aria-invalid', 'true');
    await endButton(page).click();
    await expect.poll(() => bandDays(page)).toEqual(daysFromTo('2026-10-14', '2026-10-28'));
    await expect(cell(page, '2026-10-28')).toHaveAttribute('data-dpstate', 'selected range');
    await expect(cell(page, '2026-10-14')).toHaveAttribute('data-dpstate', 'range');
    await page.mouse.move(4, 4); // off the grid: the band shows the pick, not the pointer
    await expect.poll(() => bandDays(page)).toEqual(daysFromTo('2026-10-14', '2026-10-28'));
    await shot(page, 'g26-1440-ende-band', endButton(page));
    await page.keyboard.press('Escape');
    await expect(picker(page)).toHaveCount(0);
    // „Fertig“ stores exactly both days; the toast's one undo takes the recurrence back
    await editor(page).locator('[data-repeatdone]').click();
    await expect.poll(async () => (await stored(page, 'recurrences')).filter((r) => r.seriesId === id).map((r) => [r.unit, r.from, r.until])).toEqual([['day', '2026-10-14', '2026-10-28']]);
    await expect(toast(page)).toContainText('Wiederholung');
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(async () => (await stored(page, 'recurrences')).filter((r) => r.seriesId === id).length).toBe(0);
    await expect(details(page).locator('[data-repeat]')).toHaveAttribute('data-repeat', 'none');
  });

  test('Ende nie gewählt (R13-G26-B6): ein Ende vor dem Beginn öffnet im Monat des Beginns; „am Datum“ legt ein nie gewähltes Ende auf den Beginn, ein gewähltes bleibt', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await plainItem(page);
    await gotoReady(page, `/?item=${id}`);
    await openEditor(page, 'click');
    await editor(page).getByRole('button', { name: 'am Datum', exact: true }).click();
    await expect(endButton(page)).toHaveText(/Fr, 9\.10\.2026/);
    // the start moves to Thursday 3 December: the end stays (G26-E7), red, and its window opens on the start's month
    await startButton(page).click();
    await picker(page).locator('[data-dpnext]').click();
    await picker(page).locator('[data-dpnext]').click();
    await cell(page, '2026-12-03').click();
    await expect(endButton(page)).toHaveText(/Fr, 9\.10\.2026/);
    await expect(endButton(page)).toHaveAttribute('aria-invalid', 'true');
    await endButton(page).click();
    await expect(picker(page).locator('[data-dpmonth]')).toHaveText('Dezember 2026');
    await page.keyboard.press('Escape');
    await expect(picker(page)).toHaveCount(0);
    // „nie“ and „am Datum“ again: the end was never picked, so it lies on the start – nothing red
    await editor(page).getByRole('button', { name: 'nie', exact: true }).click();
    await editor(page).getByRole('button', { name: 'am Datum', exact: true }).click();
    await expect(endButton(page)).toHaveText(/Do, 3\.12\.2026/);
    await expect(endButton(page)).not.toHaveAttribute('aria-invalid', 'true');
    // a picked end is never moved: picked 10 December, the start moved to 20 December, „nie“ and „am Datum“ – it stays, red
    await endButton(page).click();
    await cell(page, '2026-12-10').click();
    await expect(endButton(page)).toHaveText(/Do, 10\.12\.2026/);
    await startButton(page).click();
    await cell(page, '2026-12-20').click();
    await editor(page).getByRole('button', { name: 'nie', exact: true }).click();
    await editor(page).getByRole('button', { name: 'am Datum', exact: true }).click();
    await expect(endButton(page)).toHaveText(/Do, 10\.12\.2026/);
    await expect(endButton(page)).toHaveAttribute('aria-invalid', 'true');
  });

  test('Ansichtswechsel (Anf. 1, BM-11): Zurück im Browser bei offenem Fenster schließt es; wieder im Board ist es zu, die Details stehen', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await plainItem(page);
    await gotoReady(page, `/?item=${id}`);
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
    // a history entry of the calendar before the board, in the app (the Back below is a view switch, not a new page)
    await ansicht(page, 'Kalender');
    await expect.poll(() => new URL(page.url()).pathname).toBe('/calendar');
    await ansicht(page, 'Wochenboard');
    await expect.poll(() => new URL(page.url()).pathname).toBe('/');
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
    await page.evaluate(() => {
      (window as unknown as { __g26page?: number }).__g26page = 1;
    });
    await openEditor(page, 'click');
    await startButton(page).click();
    await expect(picker(page)).toBeVisible();
    await page.goBack();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/calendar');
    await expect(picker(page)).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __g26page?: number }).__g26page), 'the same page: a view switch, no reload').toBe(1);
    await page.goForward();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/');
    await page.waitForTimeout(300);
    await expect(picker(page)).toHaveCount(0);
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
  });

  test('(d) Render-Probe (Anf. 5): bei offenem Fenster des Endes 3× blättern und der Zeiger über zehn Zellen – Inspector 0, RepeatEditor 0 (das Fenster selbst > 0); Gegenfall: ein Tag rendert den Editor', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await plainItem(page);
    await gotoReady(page, `/?item=${id}&hud=1`);
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
    await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow)).toBe('object');
    await openEditor(page, 'click');
    await editor(page).getByRole('button', { name: 'am Datum', exact: true }).click();
    await endButton(page).click();
    await expect(picker(page)).toBeVisible();
    await scrimArmed(page);
    expect(await windowStart(page, 'g26-paging')).toBe(true);
    for (const month of ['November 2026', 'Dezember 2026', 'Jänner 2027']) {
      await picker(page).locator('[data-dpnext]').click();
      await expect(picker(page).locator('[data-dpmonth]')).toHaveText(month);
    }
    // ten days of January (the band follows the pointer: the window renders, nothing outside it)
    const points = await picker(page)
      .locator('[data-dpcell]')
      .evaluateAll((els) =>
        els.slice(8, 18).map((e) => {
          const r = e.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        }),
      );
    expect(points).toHaveLength(10);
    for (const p of points) await page.mouse.move(p.x, p.y, { steps: 2 });
    await expect.poll(() => bandDays(page).then((d) => d.at(-1))).toBe('2027-01-14');
    await page.waitForTimeout(300);
    const paging = await windowStop(page);
    test.info().annotations.push({ type: 'renders-paging', description: JSON.stringify(paging) });
    expect(paging.Inspector ?? 0, 'Inspector').toBe(0);
    expect(paging.RepeatEditor ?? 0, 'RepeatEditor').toBe(0);
    expect(paging.DatePicker ?? 0, 'the window itself renders (paging, the band under the pointer)').toBeGreaterThanOrEqual(3);
    // counter case in the same run: a picked day renders the editor
    expect(await windowStart(page, 'g26-pick')).toBe(true);
    await cell(page, '2027-01-20').click();
    await expect(picker(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    const picked = await windowStop(page);
    test.info().annotations.push({ type: 'renders-pick', description: JSON.stringify(picked) });
    expect(picked.RepeatEditor ?? 0, 'RepeatEditor after a pick').toBeGreaterThanOrEqual(1);
    await expect(endButton(page)).toHaveText(/Mi, 20\.1\.2027/);
  });
});

test.describe('r13-g26: Overlay 1024 × 768 (Maus)', { tag: ['@desktop', '@details'] }, () => {
  test.use({ viewport: { width: 1024, height: 768 } });
  test('(a) angedockt am Auslöser im Overlay, ganz im Bild; Esc schließt nur das Fenster, das Overlay bleibt', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await plainItem(page);
    await gotoReady(page, `/?item=${id}`);
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
    await openEditor(page, 'click');
    // the trigger where scrolling just far enough shows it: at the scroller's bottom edge (since r13-kd7's duration row it lies
    // below the fold at 768 px; openEditor's scrollIntoViewIfNeeded centres it, and there the window fits on neither side)
    await startButton(page).evaluate((e) => e.scrollIntoView({ block: 'end' }));
    await startButton(page).click();
    const { box } = await expectDocked(page, 280);
    await expectCells(page, { exact: 32 });
    await shot(page, 'g26-1024-angedockt');
    await page.keyboard.press('Escape');
    await expect(picker(page)).toHaveCount(0);
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
    await expect(editor(page)).toBeVisible();
    // the trigger in the band where the window fits on neither side (its top between `lowest` and `highest`): it stands clamped,
    // wholly in view, by the bottom edge (core datePickerFrame „clamped“)
    const vp = page.viewportSize()!;
    const bh = (await boxOf(startButton(page))).height;
    const lowest = vp.height - 8 - box.height - 4 - bh;
    const highest = 8 + box.height + 4;
    expect(highest, 'at 768 px the window fits on neither side of a trigger in the middle').toBeGreaterThan(lowest + 20);
    const target = Math.round((lowest + highest) / 2);
    await details(page).evaluate((panel, by) => {
      const s = [...panel.querySelectorAll('*')].find((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.clientHeight > 200);
      if (s) s.scrollTop += by;
    }, (await boxOf(startButton(page))).y - target);
    const b = await boxOf(startButton(page));
    expect(Math.abs(b.y - target), 'the trigger stands in the band').toBeLessThanOrEqual(2);
    await startButton(page).click();
    await expect(picker(page)).toHaveAttribute('data-datepicker', 'docked');
    const p = await boxOf(picker(page));
    expect(Math.abs(p.y + p.height - (vp.height - 8)), 'clamped: the bottom 8 px above the window edge').toBeLessThanOrEqual(1);
    expect(p.y).toBeGreaterThanOrEqual(8 - 0.5);
    expect(p.height, 'the same window as docked').toBeCloseTo(box.height, 0);
    await page.keyboard.press('Escape');
    await expect(picker(page)).toHaveCount(0);
    await expect(editor(page)).toBeVisible();
  });
});

test.describe('r13-g26: Overlay am iPad hoch 820 (Touch)', { tag: ['@ipad', '@details'] }, () => {
  test('(a)(b)(c) angedockt, 376 breit, Zellen 44; der öffnende Tipp schließt nicht; ein Tipp daneben schließt nur das Fenster, das Overlay bleibt; ein Tipp auf einen Tag übernimmt', async ({ page }) => {
    // r13-kl1 (KL1-E6): the board's details on the right as the setting – the tap beside the window lands on a card left of the
    // overlay (with the default on the left the overlay covers the left half)
    await boardPanelRight(page);
    await gotoReady(page, '/');
    const id = await plainItem(page);
    await gotoReady(page, `/?item=${id}`);
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
    // r14-sl1 (E19, L-78): the board's details stand beside it from 768 px (überholt: the overlay)
    await expect(page.locator(`${SCENE} [data-side="details"]`)).toHaveAttribute('data-sidestate', 'open');
    await openEditor(page, 'tap');
    const other = await otherCardPoint(page, id);
    const scrollBefore = await detailsScroll(page);
    await startButton(page).tap();
    await expect(picker(page)).toBeVisible();
    await scrimArmed(page); // the scrim's arming window: the opening tap's compatibility click must not close it
    await expect(picker(page)).toBeVisible();
    await expectDocked(page, 376);
    await expectCells(page, { min: 44 });
    expect(await detailsScroll(page), 'opening scrolls nothing').toBe(scrollBefore);
    await shot(page, 'g26-820-angedockt');
    // beside: another card left of the overlay – without the window this tap would pick it
    await page.touchscreen.tap(other.x, other.y);
    await expect(picker(page)).toHaveCount(0);
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
    await expect(page.locator(`${SCENE} [data-side="details"]`)).toHaveAttribute('data-sidestate', 'open');
    await expect(editor(page)).toBeVisible();
    await expect(startButton(page)).toHaveText(/Fr, 9\.10\.2026/);
    // a day by finger
    await startButton(page).tap();
    await cell(page, '2026-10-21').tap();
    await expect(picker(page)).toHaveCount(0);
    await expect(startButton(page)).toHaveText(/Mi, 21\.10\.2026/);
    await expectStoredStart(page, id, 'tap', '2026-10-21');
  });
});

test.describe('r13-g26: Handy-Seite 390 (Touch)', { tag: ['@mobile', '@details', '@handy'] }, () => {
  test('(a)(b)(c) Blatt 8 px links, rechts und unten, 374 breit, Überschrift „Beginn“, Zellen 44; der öffnende Tipp schließt nicht; ein Tipp daneben schließt nur das Blatt, die Seite bleibt; ein Tipp auf einen Tag übernimmt', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await plainItem(page);
    await page.goto(`/item/${id}`);
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
    await openEditor(page, 'tap');
    const scrollBefore = await detailsScroll(page);
    await startButton(page).tap();
    await expect(picker(page)).toBeVisible();
    await scrimArmed(page); // the scrim's arming window: the opening tap's compatibility click must not close it
    await expect(picker(page)).toHaveAttribute('data-datepicker', 'sheet');
    const vp = page.viewportSize()!;
    const p = await boxOf(picker(page));
    expect(p.x, 'left 8').toBeCloseTo(8, 0);
    expect(p.width, 'width 374').toBeCloseTo(374, 0);
    expect(vp.width - (p.x + p.width), 'right 8').toBeCloseTo(8, 0);
    expect(vp.height - (p.y + p.height), 'bottom 8').toBeCloseTo(8, 0);
    expect(p.y).toBeGreaterThanOrEqual(0);
    await expect(picker(page).getByText('BEGINN', { exact: true })).toBeVisible();
    await expectCells(page, { min: 44 });
    expect(await detailsScroll(page), 'opening scrolls nothing').toBe(scrollBefore);
    await page.screenshot({ path: test.info().outputPath('g26-390-blatt.png'), clip: { x: 0, y: p.y - 16, width: vp.width, height: vp.height - p.y + 16 } });
    // beside: the details' „Schließen“ above the sheet – without the sheet this tap would close the page
    const closeBox = await boxOf(details(page).getByRole('button', { name: 'Schließen' }));
    await page.touchscreen.tap(closeBox.x + closeBox.width / 2, closeBox.y + closeBox.height / 2);
    await expect(picker(page)).toHaveCount(0);
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
    await expect(editor(page)).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(`/item/${id}`);
    // a day by finger
    await startButton(page).tap();
    await cell(page, '2026-10-12').tap();
    await expect(picker(page)).toHaveCount(0);
    await expect(startButton(page)).toHaveText(/Mo, 12\.10\.2026/);
    await expectStoredStart(page, id, 'tap', '2026-10-12');
  });

  test('(a) Telefon 375 × 667: das Blatt ganz im Bild, alle Tageszellen ≥ 44 px, die KW-Spalte schmaler (43 px), kein waagrechtes Scrollen', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await gotoReady(page, '/');
    const id = await plainItem(page);
    await page.goto(`/item/${id}`);
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
    await openEditor(page, 'tap');
    await startButton(page).tap();
    await expect(picker(page)).toHaveAttribute('data-datepicker', 'sheet');
    const p = await boxOf(picker(page));
    expect(p.x).toBeCloseTo(8, 0);
    expect(p.width).toBeCloseTo(359, 0);
    expect(p.y).toBeGreaterThanOrEqual(0);
    expect(667 - (p.y + p.height)).toBeCloseTo(8, 0);
    await expectCells(page, { min: 44 });
    const kw = await boxOf(picker(page).locator('[role="rowheader"]').first());
    expect(kw.width, 'week column 43 px (G26-E5: first the inset, then the week column)').toBeCloseTo(43, 0);
    // every cell inside the sheet
    const cells = await picker(page)
      .locator('[data-dpcell]')
      .evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ l: r.left, r: r.right })));
    for (const c of cells) {
      expect(c.l).toBeGreaterThanOrEqual(p.x);
      expect(c.r).toBeLessThanOrEqual(p.x + p.width);
    }
    const scrollX = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(scrollX, 'no horizontal scroll').toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath('g26-375-blatt.png'), clip: { x: 0, y: p.y - 16, width: 375, height: 667 - p.y + 16 } });
  });
});
