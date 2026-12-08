// Einen Zeitbereich dort anlegen, wo man ihn wählt (Paket r14-ko, Auftrag runde14-1.1-marke-1, KE4; Robin N257 „auch alles andere, was da
// irgendwie versteckt ist, muss man schon voll bedienen können“, N314: kein Link mit drei Punkten in den Details).
// - Details (Leiste; am Handy die Seite) and the calendar's detail card: a „+“ beside the choice, only while „Zeitbereich“ is chosen. A
//   press makes a range, the item takes it, the editor of the settings opens beside the panel (the phone: the sheet from below) with the
//   new name marked; „Fertig“ and Esc give the focus back. The row „Bereich“ and the card are not higher than without the „+“.
// - The sheet „Verschieben nach“: its list ends in „Neuer Zeitbereich“; on the phone the editor stands in the sheet's place – never two.
// - Without any range „Noch keine Zeitbereiche.“ with the same „+“.
// - ↶ takes back the choice, then the range.
// Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts). Items replaced in the database (columns and ranges of the seed stay).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, holdPointOf, holdUntilLifted, scrimArmed, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const FRIDAY = '2026-10-09';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
const ADD = 'Zeitbereich hinzufügen';

type Range = { id: string; name: string; from: string; to: string; order: number };
type Stored = { id: string; timeRangeId?: string; date?: string };
let n = 0;
const item = (id: string, columnId: string, title: string, extra: object = {}) => ({ id, title, columnId, week: W41, sortKey: `a${(++n).toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });
const ITEMS = [item('zb-range', 'col-1', 'Arzt anrufen', { date: FRIDAY, timeRangeId: 'tr-vormittag' }), item('zb-day', 'col-1', 'Reifen wechseln', { date: FRIDAY })];

const touch = () => test.info().project.name !== 'desktop';
const phone = () => test.info().project.name === 'mobile';
const details = (page: Page): Locator => page.locator(`${SCENE} [data-panel="details"], ${SCENE} [data-overlay="details"], [data-panel="details"]`).filter({ visible: true }).first();
const card = (page: Page): Locator => page.locator(`${SCENE} [data-detailcard]`).first();
const editor = (page: Page): Locator => page.getByRole('dialog', { name: 'Zeitbereiche', exact: true });
const sheet = (page: Page): Locator => page.getByRole('dialog', { name: 'Verschieben nach', exact: true });
const add = (scope: Locator): Locator => scope.getByRole('button', { name: ADD, exact: true });
const nameField = (page: Page): Locator => editor(page).locator('[data-freshrange]');

async function press(page: Page, loc: Locator): Promise<void> {
  if (touch()) await loc.tap();
  else await loc.click();
}

async function readStore<R>(page: Page, name: string): Promise<R[]> {
  return page.evaluate(
    (store) =>
      new Promise<R[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction(store, 'readonly').objectStore(store).getAll();
          get.onsuccess = () => {
            db.close();
            resolve(get.result as R[]);
          };
          get.onerror = () => reject(get.error);
        };
      }),
    name,
  );
}
const ranges = (page: Page) => readStore<Range>(page, 'time_ranges');
const rangeOf = async (page: Page, id: string) => (await readStore<Stored>(page, 'items')).find((i) => i.id === id)?.timeRangeId;

/** The items of the scene; `list` in place of the seed's ranges. */
async function scene(page: Page, path: string, list?: Range[]): Promise<void> {
  await gotoReady(page, '/?seed=42&weeks=2&cols=4&perCell=3');
  await page.evaluate(
    ([items, rows]) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'recurrences', 'recurrence_days', 'time_ranges'], 'readwrite');
          for (const s of ['items', 'recurrences', 'recurrence_days']) tx.objectStore(s).clear();
          for (const r of items as object[]) tx.objectStore('items').put(r);
          if (rows) {
            tx.objectStore('time_ranges').clear();
            for (const r of rows as object[]) tx.objectStore('time_ranges').put(r);
          }
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    [ITEMS, list ?? null] as const,
  );
  await gotoReady(page, path);
}

/** The details of `id` (the phone: its page), open and armed. */
async function openDetails(page: Page, id: string, list?: Range[]): Promise<Locator> {
  await scene(page, phone() ? `/item/${id}` : `/?item=${id}`, list);
  const d = details(page);
  await expect(d).toBeVisible();
  await page.waitForTimeout(400); // the route's or the panel's opening window (D12)
  return d;
}

/** The sheet „Verschieben nach“ of „Arzt anrufen“ in the board. */
async function openSheet(page: Page): Promise<Locator> {
  if (touch()) {
    const el = phone() ? page.getByText('Arzt anrufen', { exact: true }).filter({ visible: true }).first() : page.locator(`${SCENE} [data-itemid="zb-range"]`).filter({ visible: true }).first();
    const at = phone() ? await boxOf(el).then((b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })) : await holdPointOf(el);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
    expect(await holdUntilLifted(page), 'Halten hebt').toBe(true);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  } else await page.locator(`${SCENE} [data-itemid="zb-range"]`).first().click({ button: 'right', position: { x: 12, y: 12 } });
  const menu = page.getByRole('menu', { name: /^Element:/ });
  await expect(menu).toBeVisible();
  await scrimArmed(page);
  await press(page, menu.getByRole('menuitem', { name: 'Verschieben nach …' }));
  await expect(sheet(page)).toBeVisible();
  await scrimArmed(page);
  return sheet(page);
}

/** The range just made: none of the seed's. */
async function madeRange(page: Page): Promise<Range> {
  await expect.poll(async () => (await ranges(page)).filter((r) => r.name === 'Neuer Bereich').length).toBe(1);
  return (await ranges(page)).find((r) => r.name === 'Neuer Bereich')!;
}

/** How far two rectangles overlap (px along the shorter direction; 0 = apart). */
function overlap(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): number {
  const x = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const y = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return x > 0 && y > 0 ? Math.min(x, y) : 0;
}

test.describe('„+“ neben „Zeitbereich“ in den Details (KE4)', { tag: ['@desktop', '@ipad', '@mobile', '@details', '@handy'] }, () => {
  test('nur bei „Zeitbereich“; ein Tipp legt an, wählt und öffnet den Editor mit markiertem Namen; der neue Name steht sofort in der Wahl', async ({ page }) => {
    const d = await openDetails(page, 'zb-day');
    await expect(add(d), 'ohne Zeitbereich kein „+“').toHaveCount(0);
    await press(page, d.locator('[data-placepart="timemode"]').getByRole('button', { name: 'Zeitbereich', exact: true }));
    await expect(add(d)).toBeVisible();
    // no link with three dots in the row (N314)
    await expect(d.locator('[data-formrow="Bereich"]').getByText('…')).toHaveCount(0);
    if (touch()) {
      await expectTouchZiel(add(d), 44, { name: 'das „+“' });
      for (const chip of await d.locator('[data-placepart="ranges"]').getByRole('button').all()) await expectTouchZiel(chip, 44, { name: 'ein Zeitbereich' });
    }
    await press(page, add(d));
    await expect(editor(page)).toBeVisible();
    const made = await madeRange(page);
    await expect.poll(() => rangeOf(page, 'zb-day')).toBe(made.id);
    // the choice shows it, chosen, behind the window
    const chip = d.locator('[data-placepart="ranges"]').getByRole('button', { name: `Neuer Bereich ${made.from}–${made.to}`, includeHidden: true });
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await expect(nameField(page)).toBeFocused();
    await expect(nameField(page)).toHaveValue('Neuer Bereich');
    // beside the details, not on them; the phone: the sheet from below
    if (phone()) {
      const b = await boxOf(editor(page));
      expect(b.x, 'Blatt über die Breite').toBeLessThanOrEqual(8.5);
      expect(Math.abs(b.y + b.height - (page.viewportSize()!.height - 8)), 'Blatt am unteren Rand').toBeLessThanOrEqual(1);
    } else expect(overlap(await boxOf(editor(page)), await boxOf(d)), 'neben den Details').toBeLessThanOrEqual(0.5);
    if (touch()) {
      await expectLesbar(nameField(page), { name: 'der Name im Editor' });
      for (const b of await editor(page).getByRole('button').all()) await expectTouchZiel(b, 44, { name: (await b.getAttribute('aria-label')) ?? (await b.innerText()) });
    }
    await nameField(page).fill('Mittagspause');
    await press(page, editor(page).getByRole('button', { name: phone() ? 'Zeitbereiche schließen' : 'Fertig', exact: true }));
    await expect(editor(page)).toHaveCount(0);
    await expect(d.locator('[data-placepart="ranges"]').getByRole('button', { name: `Mittagspause ${made.from}–${made.to}` })).toHaveAttribute('aria-pressed', 'true');
    if (touch()) await expectLesbar(d.locator('[data-placepart="ranges"]').getByText('Mittagspause', { exact: true }), { name: 'der neue Bereich in der Wahl', ausnahme: { pruefung: 'breite', grund: 'ein Name in seiner Zeile, kein umbrechender Text' } });
    await expect.poll(async () => (await ranges(page)).find((r) => r.id === made.id)?.name).toBe('Mittagspause');
  });

  // R14-KO-B1: at the touch the scrim closed on the release, before the field lost its focus – the typed name was lost
  test('ein Tipp neben das Fenster behält den getippten Namen (R14-KO-B1)', async ({ page }) => {
    const d = await openDetails(page, 'zb-day');
    await press(page, d.locator('[data-placepart="timemode"]').getByRole('button', { name: 'Zeitbereich', exact: true }));
    await press(page, add(d));
    await expect(editor(page)).toBeVisible();
    const made = await madeRange(page);
    await expect(nameField(page)).toBeFocused();
    await nameField(page).fill('Mittag');
    await scrimArmed(page);
    const e = await boxOf(editor(page));
    const vw = page.viewportSize()!.width;
    const at = phone() ? { x: vw / 2, y: e.y / 2 } : e.x > 60 ? { x: e.x - 30, y: e.y + 20 } : { x: Math.min(vw - 8, e.x + e.width + 30), y: e.y + 20 };
    if (touch()) await page.touchscreen.tap(at.x, at.y);
    else await page.mouse.click(at.x, at.y);
    await expect(editor(page)).toHaveCount(0);
    await expect.poll(async () => (await ranges(page)).find((r) => r.id === made.id)?.name).toBe('Mittag');
  });

  test('die Zeile „Bereich“ ist nicht höher als ihre Liste, das „+“ liegt auf keinem Bereich und keinem Umschalter', async ({ page }) => {
    const d = await openDetails(page, 'zb-range');
    const row = d.locator('[data-formrow="Bereich"]');
    await row.scrollIntoViewIfNeeded();
    const above = (await d.locator('[data-timeform]').getAttribute('data-timeform')) === 'above';
    const list = await boxOf(row.locator('[data-placepart="ranges"]'));
    const r = await boxOf(row);
    // beside its name the row is as high as the list; under the name by the name's line (18) and its gap (4), as every row of the form
    expect(Math.abs(r.height - list.height - (above ? 22 : 0)), `Zeile ${r.height}, Liste ${list.height}`).toBeLessThanOrEqual(0.6);
    const face = await add(row).evaluate((el) => {
      const b = (el.firstElementChild ?? el).getBoundingClientRect();
      return { x: b.x, y: b.y, width: b.width, height: b.height };
    });
    for (const other of [...(await row.locator('[data-placepart="ranges"]').getByRole('button').all()), d.locator('[data-placepart="timemode"]')]) expect(overlap(face, await boxOf(other)), 'das „+“ liegt auf nichts').toBeLessThanOrEqual(0.5);
    // its line: the middle of the first range (beside the name) or of the name's line
    const first = await boxOf(row.locator('[data-placepart="ranges"]').getByRole('button').first());
    const line = above ? r.y + 9 : first.y + first.height / 2;
    expect(Math.abs(face.y + face.height / 2 - line), 'auf der Mitte der Zeile').toBeLessThanOrEqual(0.6);
    // R14-KO-B3, named exception: with the name above the list the 44-px target reaches into the first range – about 35 px of its
    // height stay free (no room above it at 360 px: the switch ends where it begins; the row must not grow). H-189 asks Robin.
    const target = await boxOf(add(row));
    const free = above ? Math.min(target.height, first.y - target.y) : target.height;
    // the mouse's target is its 24-px face, free whole; the touch's 44 px free whole beside the name, 34 px under it
    const touchAbove = above && target.height >= 44;
    expect(free, `frei vom Ziel des „+“ (${touchAbove ? 'Name über der Liste: Ausnahme R14-KO-B3' : 'ganz'})`).toBeGreaterThanOrEqual(touchAbove ? 34 : target.height - 0.5);
  });

  test('ohne Zeitbereiche: „Noch keine Zeitbereiche.“ mit demselben „+“; der erste ist sofort gewählt', async ({ page }) => {
    const d = await openDetails(page, 'zb-day', []);
    const mode = d.locator('[data-placepart="timemode"]');
    await press(page, mode.getByRole('button', { name: 'Zeitbereich', exact: true }));
    const text = d.getByText('Noch keine Zeitbereiche.', { exact: true });
    await expect(text).toBeVisible();
    await expect(mode.getByRole('button', { name: 'Zeitbereich', exact: true })).toHaveAttribute('aria-pressed', 'true');
    if (touch()) {
      await expectLesbar(text, { name: '„Noch keine Zeitbereiche.“' });
      await expectTouchZiel(add(d), 44, { name: 'das „+“' });
    }
    await press(page, add(d));
    await expect(editor(page)).toBeVisible();
    const made = await madeRange(page);
    expect(`${made.from}–${made.to}`).toBe('08:00–12:00');
    await expect.poll(() => rangeOf(page, 'zb-day')).toBe(made.id);
    await expect(text).toHaveCount(0);
  });
});

test.describe('„+“ neben „Zeitbereich“ mit Maus und Tastatur (KE4)', { tag: ['@desktop', '@details'] }, () => {
  test('„Fertig“ und Esc geben den Fokus ans „+“ zurück; Esc lässt das Getippte fallen; ↶ nimmt erst die Wahl, dann den Bereich zurück', async ({ page }) => {
    const d = await openDetails(page, 'zb-range');
    await add(d).focus();
    await page.keyboard.press('Enter');
    await expect(nameField(page)).toBeFocused();
    const made = await madeRange(page);
    await page.keyboard.type('Verworfen');
    await page.keyboard.press('Escape');
    await expect(editor(page)).toHaveCount(0);
    await expect(add(d)).toBeFocused();
    expect((await ranges(page)).find((r) => r.id === made.id)?.name, 'Esc lässt das Getippte fallen').toBe('Neuer Bereich');
    await expect(d, 'die Details bleiben offen').toBeVisible();
    // again: the press with the mouse, closed with „Fertig“
    await page.keyboard.press('Control+z');
    await expect.poll(() => rangeOf(page, 'zb-range'), { message: '↶ nimmt die Wahl zurück' }).toBe('tr-vormittag');
    expect((await ranges(page)).some((r) => r.id === made.id), 'der Bereich ist noch da').toBe(true);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await ranges(page)).some((r) => r.id === made.id), { message: '↶ nimmt den Bereich zurück' }).toBe(false);
    await add(d).click();
    await expect(editor(page)).toBeVisible();
    await editor(page).getByRole('button', { name: 'Fertig', exact: true }).click();
    await expect(editor(page)).toHaveCount(0);
    await expect(add(d)).toBeFocused();
  });

  test('der Editor bleibt offen, wenn ein langer Name den Zeilennamen über die Liste rückt und wenn der gewählte Bereich gelöscht wird', async ({ page }) => {
    const d = await openDetails(page, 'zb-range');
    await add(d).click();
    const made = await madeRange(page);
    await nameField(page).fill('Mittagspause mit allen Kolleginnen');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect.poll(async () => (await ranges(page)).find((r) => r.id === made.id)?.name).toBe('Mittagspause mit allen Kolleginnen');
    const list = await boxOf(d.locator('[data-placepart="ranges"]'));
    const row = await boxOf(d.locator('[data-formrow="Bereich"]'));
    expect(list.y - row.y, 'der Name der Zeile steht jetzt über der Liste').toBeGreaterThan(15);
    await expect(editor(page)).toBeVisible();
    await editor(page).getByRole('button', { name: 'Zeitbereich Mittagspause mit allen Kolleginnen löschen' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Löschen' }).click();
    await expect.poll(() => rangeOf(page, 'zb-range')).toBeUndefined();
    await expect(d.locator('[data-formrow="Bereich"]')).toHaveCount(0);
    await expect(editor(page)).toBeVisible();
    await editor(page).getByRole('button', { name: 'Fertig', exact: true }).click();
    await expect(editor(page)).toHaveCount(0);
    await expect(d).toBeVisible();
  });

  test('kein Platz mehr: die Meldung sagt es, der Editor öffnet trotzdem (dort lässt sich kürzen), nichts wird gewählt', async ({ page }) => {
    const d = await openDetails(page, 'zb-range', [{ id: 'tr-vormittag', name: 'Ganzer Tag', from: '00:00', to: '23:59', order: 0 }]);
    await add(d).click();
    await expect(editor(page)).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('Kein Platz für einen weiteren Zeitbereich');
    expect(await ranges(page)).toHaveLength(1);
    expect(await rangeOf(page, 'zb-range')).toBe('tr-vormittag');
  });
});

test.describe('„+“ neben „Zeitbereich“ in der Detailkarte des Kalenders (KE4)', { tag: ['@desktop', '@ipad', '@kalender'] }, () => {
  /** The card of „Arzt anrufen“ in the sections of the calendar. */
  async function openCard(page: Page, list?: Range[]): Promise<Locator> {
    await scene(page, '/calendar', list);
    const block = page.locator(`${SCENE} [data-calpage="current"] [data-itemid="zb-range"]`).filter({ visible: true }).first();
    await expect(block).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(300);
    await press(page, block);
    await expect(card(page)).toBeVisible();
    await page.waitForTimeout(400);
    return card(page);
  }

  test('neben der Zeit-Taste; legt an, wählt, öffnet den Editor neben der Karte; Esc schließt nur ihn', async ({ page }) => {
    const c = await openCard(page);
    if (touch()) await expectTouchZiel(add(c), 44, { name: 'das „+“ der Karte' });
    await press(page, add(c));
    await expect(editor(page)).toBeVisible();
    const made = await madeRange(page);
    await expect.poll(() => rangeOf(page, 'zb-range')).toBe(made.id);
    await expect(nameField(page)).toBeFocused();
    await expect(c, 'die Karte bleibt offen').toBeVisible();
    // beside the card; where neither side holds it (the iPad upright, the card in the middle) the sheet from below
    const e = await boxOf(editor(page));
    if ((await editor(page).getAttribute('data-partsheet')) === '1') expect(Math.abs(e.y + e.height - (page.viewportSize()!.height - 8)), 'Blatt am unteren Rand').toBeLessThanOrEqual(1);
    else await expect.poll(async () => overlap(await boxOf(editor(page)), await boxOf(c)), { message: 'neben der Karte' }).toBeLessThanOrEqual(0.5);
    await page.keyboard.press('Escape');
    await expect(editor(page)).toHaveCount(0);
    await expect(c, 'Esc schließt nur den Editor').toBeVisible();
    if (!touch()) await expect(add(c)).toBeFocused();
  });

  // r14-kg2 (ME14 requirement 6, L-78 nach N319): „Zeitangabe“ is a row of its own beside its name (überholt: the wrapping row „Wann“
  // with whenRowPlan) – the time chip and its „+“ in one line inside the row, the „+“ whole, only the range's name gives way
  test('die Zeile „Zeitangabe“: Zeit-Taste und „+“ in einer Zeile in der Spalte der Wahlen; das „+“ ganz, nur der Name gibt nach', async ({ page }) => {
    for (const name of ['Früh', 'Abend', 'Abendaktivität', 'Nachmittagsschicht']) {
      const c = await openCard(page, [{ id: 'tr-vormittag', name, from: '18:00', to: '22:00', order: 0 }]);
      const measured = await c.locator('[data-formrow="Zeitangabe"]').evaluate((row) => {
        const plus = row.querySelector('[data-rangeadd]')!.getBoundingClientRect();
        const chip = [...row.querySelectorAll('[role="button"]')].find((b) => (b.getAttribute('aria-label') ?? '').startsWith('Zeit:'))!.getBoundingClientRect();
        const box = row.getBoundingClientRect();
        return { line: Math.abs(plus.top + plus.height / 2 - (chip.top + chip.height / 2)), plusRight: plus.right, rowRight: box.right, chipRight: chip.right, plusLeft: plus.left };
      });
      expect(measured.line, `„${name}“: Zeit-Taste und „+“ in einer Zeile`).toBeLessThanOrEqual(1);
      // at the touch the „+“'s 44-px target reaches 8 px into the gap beside its face of 28 (r14-ko)
      expect(measured.chipRight, `„${name}“: das „+“ rechts der Zeit-Taste`).toBeLessThanOrEqual(measured.plusLeft + (touch() ? 8.5 : 0.5));
      // Sammelrunde 1.1-M (R14-KG2-B3): at the touch too – the visible face of 28 ends 8 px inside its 44-px target, so the target's
      // edge may reach 8 px past the row, the face never
      expect(measured.plusRight, `„${name}“: das „+“ ganz in der Zeile`).toBeLessThanOrEqual(measured.rowRight + (touch() ? 8.5 : 0.5));
    }
  });
});

test.describe('Zeile „Neuer Zeitbereich“ im Blatt „Verschieben nach“ (KE4)', { tag: ['@desktop', '@ipad', '@mobile', '@board', '@handy'] }, () => {
  test('am Ende der Liste; legt an, wählt, öffnet den Editor – am Handy an der Stelle des Blatts, nie zwei übereinander; danach steht das Blatt wieder da', async ({ page }) => {
    await scene(page, '/');
    const s = await openSheet(page);
    const list = s.locator('[data-placepart="ranges"]');
    const row = list.getByRole('button', { name: 'Neuer Zeitbereich', exact: true });
    await row.scrollIntoViewIfNeeded();
    await expect(list.getByRole('button').last()).toHaveText('Neuer Zeitbereich');
    if (touch()) {
      await expectTouchZiel(row, 44, { name: '„Neuer Zeitbereich“' });
      await expectLesbar(row.getByText('Neuer Zeitbereich'), { name: '„Neuer Zeitbereich“', ausnahme: { pruefung: 'breite', grund: 'ein Name in seiner Zeile, kein umbrechender Text' } });
    }
    await press(page, row);
    await expect(editor(page)).toBeVisible();
    const made = await madeRange(page);
    await expect.poll(() => rangeOf(page, 'zb-range')).toBe(made.id);
    await expect(nameField(page)).toBeFocused();
    if (phone()) {
      await expect(sheet(page), 'das Blatt ist nicht zu sehen').toHaveCount(0);
      expect(await page.locator('[data-movesheet], [data-partsheet]').filter({ visible: true }).count(), 'ein Blatt').toBe(1);
    } else {
      await expect(s).toBeVisible();
      expect(overlap(await boxOf(editor(page)), await boxOf(s)), 'neben dem Blatt').toBeLessThanOrEqual(0.5);
    }
    if (touch()) for (const b of await editor(page).getByRole('button').all()) await expectTouchZiel(b, 44, { name: (await b.getAttribute('aria-label')) ?? (await b.innerText()) });
    await nameField(page).fill('Mittagspause');
    await press(page, editor(page).getByRole('button', { name: phone() ? 'Zeitbereiche schließen' : 'Fertig', exact: true }));
    await expect(editor(page)).toHaveCount(0);
    await expect(sheet(page), 'das Blatt steht wieder da').toBeVisible();
    await expect(list.getByRole('button', { name: `Mittagspause ${made.from}–${made.to}` })).toHaveAttribute('aria-pressed', 'true');
    if (!touch()) {
      await expect(row, 'der Fokus ist zurück').toBeFocused();
      await page.keyboard.press('Escape');
      await expect(sheet(page)).toHaveCount(0);
    }
  });

  // R14-KO-B2, R14-KO-G5: at the phone the sheet is as high as the window – the toast of a pick lies on its foot; the list gets room
  // at its end, so its last row rolls up above the toast
  test('am Handy (360): nach einer Wahl rollt jede Zeile über die Meldung (R14-KO-B2)', async ({ page }) => {
    test.skip(!phone(), 'nur am Handy liegt die Meldung auf dem Blatt');
    await page.setViewportSize({ width: 360, height: 740 });
    await scene(page, '/');
    const s = await openSheet(page);
    await press(page, s.locator('[data-placepart="week"]').getByRole('button', { name: /^KW 42 ·/ }));
    const toast = page.getByRole('alert');
    await expect(toast).toContainText('In KW 42 verschoben');
    await s.locator('[data-scrollarea]').first().evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const last = s.getByRole('button').last();
    await expect
      .poll(async () => {
        const [b, t] = [await boxOf(last), await boxOf(toast)];
        return b.y + b.height - t.y;
      }, { message: 'die letzte Zeile rollt über die Meldung' })
      .toBeLessThanOrEqual(0.5);
  });

  test('ohne Zeitbereiche: „Noch keine Zeitbereiche.“ und die Zeile darunter', async ({ page }) => {
    await scene(page, '/', []);
    const s = await openSheet(page);
    await press(page, s.locator('[data-placepart="timemode"]').getByRole('button', { name: 'Zeitbereich', exact: true }));
    await expect(s.getByText('Noch keine Zeitbereiche.', { exact: true })).toBeVisible();
    await press(page, s.getByRole('button', { name: 'Neuer Zeitbereich', exact: true }));
    await expect(editor(page)).toBeVisible();
    const made = await madeRange(page);
    await expect.poll(() => rangeOf(page, 'zb-range')).toBe(made.id);
  });
});
