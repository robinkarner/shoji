// r13-w3 (Auftrag runde13-wiederholungen, Paket W3): the section „Wiederholen“ in the details. At the desktop: a card → „Täglich“ →
// its week and 8 more on the board, one undo removes everything; „Benutzerdefiniert“ „3-mal pro Woche“; the pattern changed „Ab
// hier“ → a new section of the same series, the streak unchanged, exactly one window; the rule's time with Enter → exactly one
// window, „Ganze Routine“ sets it (R13-W3-B2), Tab, Tab asks once, „Abbrechen“ shows the rule again; the title written in the card → every week,
// no window; another column of one week → only that week, the toast „Nur diese Woche geändert“ with „Ab hier übernehmen“, no window;
// the item menu's „Wiederholen …“ opens the section with its templates. On the phone: the section on the details page, the editor's
// fields stay in view when they take the focus.
// Test data: `?seed=42&weeks=6&cols=2&perCell=3` (today Friday 2026-10-09, KW 41); `&routines=3` adds rt-1 to rt-3, daily since
// Monday 2026-09-14 („Meditieren“, „Zahnseide“, „Vokabeln 10 Minuten“), past days checked by chance.

import type { Page } from '@playwright/test';

import { expect, gotoReady, test } from './fixtures';

const SEED = '/?seed=42&weeks=6&cols=2&perCell=3';
const SEED_ROUTINES = `${SEED}&routines=3`;
const W41 = '2026-W41';
/** An ordinary item of KW 41 without a day in the first column (its templates start today, Friday). */
async function plainItem(page: Page): Promise<string> {
  const items = await stored(page, 'items');
  const id = items.filter((i) => i.week === W41 && !i.recurrenceId && !(i as { date?: string }).date && i.columnId === 'col-1').map((i) => i.id).sort()[0];
  if (!id) throw new Error('no item without a day in KW 41');
  return id;
}

const scene = (page: Page) => page.locator('[data-tabscene="active"]');
const card = (page: Page, id: string) => scene(page).locator(`[data-itemid="${id}"]`);
const details = (page: Page) => page.locator('[data-panel="details"]');
const repeat = (page: Page) => details(page).locator('[data-repeat]');
const ask = (page: Page) => page.locator('[data-recurrenceask]');
const toast = (page: Page) => page.getByRole('alert');

interface Row {
  id: string;
  week?: string;
  title?: string;
  columnId?: string;
  recurrenceId?: string;
  seriesId?: string;
  from?: string;
  until?: string;
  every?: number;
  timesPerWeek?: number;
  unit?: string;
  start?: string;
  end?: string;
}

/** All rows of an IndexedDB store of the app (`items`, `recurrences`). */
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

const seriesItems = async (page: Page, sid: string) => (await stored(page, 'items')).filter((i) => i.recurrenceId === sid);
const sectionsOf = async (page: Page, sid: string) => (await stored(page, 'recurrences')).filter((r) => r.seriesId === sid).sort((a, b) => (a.from! < b.from! ? -1 : 1));

/** Opens the details of `id` with a click on its card's title (at 1440 px the panel stands in the flow). */
async function openDetails(page: Page, id: string): Promise<void> {
  await card(page, id).scrollIntoViewIfNeeded();
  await card(page, id).locator('[data-cardtitle]').click();
  await expect(details(page)).toHaveAttribute('data-detailsitem', id);
  // the title edit a click starts in the card ends without a change (Esc), the selection stays
  await page.keyboard.press('Escape');
  await expect(details(page)).toBeVisible();
}

/** Counts every window of W-E6 that mounts (a remount is a new element), from the first page load on. */
async function countWindows(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __askMounts: number };
    w.__askMounts = 0;
    const seen = new WeakSet<Element>();
    const obs = new MutationObserver(() => {
      for (const el of document.querySelectorAll('[data-recurrenceask]')) {
        if (el.parentElement?.closest('[data-recurrenceask]') || seen.has(el)) continue;
        seen.add(el);
        w.__askMounts++;
      }
    });
    document.addEventListener('DOMContentLoaded', () => obs.observe(document.body, { childList: true, subtree: true }));
  });
}

const windows = (page: Page) => page.evaluate(() => (window as unknown as { __askMounts: number }).__askMounts);

/** Waits `n` animation frames in the page (an observation window counted in frames, not in ms). */
async function frames(page: Page, n: number): Promise<void> {
  await page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        let k = 0;
        const step = () => (++k >= count ? resolve() : requestAnimationFrame(step));
        requestAnimationFrame(step);
      }),
    n,
  );
}

/** The routines of `?routines=3` are created after the first render, in an idle moment. */
async function routinesReady(page: Page): Promise<void> {
  await expect.poll(async () => (await seriesItems(page, 'rt-1')).length).toBe(12);
}

test.describe('r13-w3: Wiederholen in den Details @desktop', { tag: ['@desktop', '@board'] }, () => {
  test('Kasterl → „Täglich“: seine Woche und 8 weitere im Board, ein Rückgängig entfernt alles', async ({ page }) => {
    await gotoReady(page, SEED);
    const plain = await plainItem(page);
    await openDetails(page, plain);
    await expect(repeat(page)).toHaveAttribute('data-repeat', 'none');
    await details(page).locator('[data-repeatpick]').click();
    const menu = page.getByRole('menu', { name: 'Wiederholen' });
    await expect(menu.getByRole('menuitem')).toHaveText(['Jede Woche (ohne festen Tag)', 'Täglich', 'Jeden Werktag (Mo–Fr)', 'Wöchentlich am Freitag', 'Alle 2 Wochen am Freitag', 'Monatlich am 9.', 'Jährlich am 9. Oktober', 'Diese Woche täglich', 'Benutzerdefiniert …']);
    await menu.getByRole('menuitem', { name: 'Täglich', exact: true }).click();
    await expect(toast(page)).toContainText('Wiederholung: Täglich');
    await expect(repeat(page)).toHaveAttribute('data-repeat', 'routine');
    await expect(details(page).locator('[data-repeatsummary]')).toHaveText('Täglich · seit 9.10. · ohne Ende');
    // the item is its week item (it keeps its id), weekPlan made W42 … W49
    await expect.poll(async () => (await seriesItems(page, plain)).map((i) => i.week).sort()).toEqual(Array.from({ length: 9 }, (_, k) => `2026-W${41 + k}`));
    await expect(scene(page).locator(`[data-routinerows="${plain}|${W41}"]`)).toHaveCount(1);
    for (const w of ['2026-W42', '2026-W43']) await expect(card(page, `${plain}~${w}`)).toHaveCount(1);
    await expect(ask(page)).toHaveCount(0);
    // ONE undo takes it all back
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(async () => (await seriesItems(page, plain)).length).toBe(0);
    expect(await sectionsOf(page, plain)).toEqual([]);
    await expect(card(page, `${plain}~2026-W42`)).toHaveCount(0);
    await expect(repeat(page)).toHaveAttribute('data-repeat', 'none');
    expect((await stored(page, 'items')).find((i) => i.id === plain)).toBeDefined();
  });

  test('„Benutzerdefiniert …“: „3-mal pro Woche“ ergibt die Regel, das Kasterl zählt „0/3“', async ({ page }) => {
    await gotoReady(page, SEED);
    const plain = await plainItem(page);
    await openDetails(page, plain);
    await details(page).locator('[data-repeatpick]').click();
    await page.getByRole('menuitem', { name: 'Benutzerdefiniert …' }).click();
    const editor = details(page).locator('[data-repeateditor]');
    await expect(editor).toBeVisible();
    await editor.getByRole('button', { name: 'Wochen', exact: true }).click();
    await editor.getByRole('button', { name: 'x-mal pro Woche' }).click();
    await editor.getByLabel('Wie oft pro Woche (1–7)').fill('3');
    await editor.locator('[data-repeatdone]').click();
    await expect.poll(async () => (await sectionsOf(page, plain)).map((r) => [r.unit, r.every, r.timesPerWeek])).toEqual([['week', 1, 3]]);
    await expect(scene(page).locator(`[data-routinetoday="${plain}"]`)).toContainText('0/3');
    await expect(details(page).locator('[data-repeatsummary]')).toHaveText('3× pro Woche · seit 9.10. · ohne Ende');
    await expect(ask(page)).toHaveCount(0);
  });

  test('Muster ändern „Ab hier“: genau ein Fenster, „Ab hier“ vorgewählt; neue Regel, gleiche Serie, Zahl unverändert', async ({ page }) => {
    await gotoReady(page, SEED_ROUTINES);
    await routinesReady(page);
    const flame = scene(page).locator(`[data-itemid="rt-1~${W41}"] [data-routineflame]`);
    const streak = (await flame.count()) ? await flame.getAttribute('data-routineflame') : null;
    await openDetails(page, `rt-1~${W41}`);
    await expect(details(page).locator('[data-repeatsummary]')).toHaveText('Täglich · seit 14.9. · ohne Ende');
    await details(page).locator('[data-repeatchange]').click();
    const editor = details(page).locator('[data-repeateditor]');
    await editor.getByLabel('Alle wie viele (1–30)').fill('2');
    await editor.locator('[data-repeatdone]').click();
    await expect(ask(page)).toHaveCount(1);
    await expect(ask(page).getByRole('radio')).toHaveCount(2);
    await expect(ask(page).locator('[data-choice="fromHere"]')).toHaveAttribute('aria-checked', 'true');
    await ask(page).getByRole('button', { name: 'Übernehmen' }).click();
    await expect(ask(page)).toHaveCount(0);
    await expect.poll(async () => (await sectionsOf(page, 'rt-1')).map((r) => [r.id, r.from, r.until ?? null, r.every])).toEqual([
      ['rt-1', '2026-09-14', '2026-10-08', 1],
      ['rt-1~2026-10-09', '2026-10-09', null, 2],
    ]);
    await expect(details(page).locator('[data-repeatsummary]')).toHaveText('Alle 2 Tage · seit 14.9. · ohne Ende');
    // the streak goes on (the past is the first section's)
    if (streak === null) await expect(flame).toHaveCount(0);
    else await expect(flame).toHaveAttribute('data-routineflame', streak);
  });

  test('Uhrzeit der Regel mit Enter: genau ein Fenster, „Ganze Routine“ setzt die Zeit; Tab, Tab fragt einmal (R13-W3-B2)', async ({ page }) => {
    await countWindows(page);
    await gotoReady(page, SEED_ROUTINES);
    await routinesReady(page);
    await openDetails(page, `rt-1~${W41}`);
    const von = details(page).getByLabel('Uhrzeit der Wiederholung von');
    await von.click();
    await von.fill('07:00');
    await page.keyboard.press('Enter');
    await expect(ask(page)).toHaveCount(1);
    // the blur after Enter, the focus the window takes: about 60 frames without a second window (the loop mounted one per frame)
    await frames(page, 60);
    expect(await windows(page)).toBe(1);
    await ask(page).locator('[data-choice="whole"]').click();
    await ask(page).getByRole('button', { name: 'Übernehmen' }).click();
    await expect(ask(page)).toHaveCount(0);
    await expect.poll(async () => (await sectionsOf(page, 'rt-1')).map((r) => [r.start ?? null, r.end ?? null])).toEqual([['07:00', '08:00']]);
    await expect(von).toHaveValue('07:00');
    expect(await windows(page)).toBe(1);
    // Tab, Tab (out of both fields): one more window; „Abbrechen“ shows the rule again and asks nothing more
    await von.click();
    await von.fill('07:30');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(ask(page)).toHaveCount(1);
    await frames(page, 60);
    expect(await windows(page)).toBe(2);
    await ask(page).getByRole('button', { name: 'Abbrechen' }).click();
    await expect(ask(page)).toHaveCount(0);
    await expect(von).toHaveValue('07:00');
    await frames(page, 30);
    expect(await windows(page)).toBe(2);
    expect((await sectionsOf(page, 'rt-1')).map((r) => r.start)).toEqual(['07:00']);
  });

  test('Titel im Kasterl ändern: alle Wochen und die Regel, ohne Fenster, ein Rückgängig-Eintrag', async ({ page }) => {
    await gotoReady(page, SEED_ROUTINES);
    await routinesReady(page);
    const c = card(page, `rt-1~${W41}`);
    await c.scrollIntoViewIfNeeded();
    await c.locator('[data-cardtitle]').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Atmen');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await seriesItems(page, 'rt-1')).every((i) => i.title === 'Atmen')).toBe(true);
    expect((await sectionsOf(page, 'rt-1')).map((r) => r.title)).toEqual(['Atmen']);
    await expect(ask(page)).toHaveCount(0);
    await expect(card(page, 'rt-1~2026-W42').locator('[data-cardtitle]')).toHaveText('Atmen');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await seriesItems(page, 'rt-1')).every((i) => i.title === 'Meditieren')).toBe(true);
  });

  test('Spalte einer Woche ändern: nur diese, Toast mit „Ab hier übernehmen“ (ohne Fenster); der Knopf übernimmt ab hier', async ({ page }) => {
    await gotoReady(page, SEED_ROUTINES);
    await routinesReady(page);
    await openDetails(page, `rt-1~${W41}`);
    const before = await seriesItems(page, 'rt-1');
    const home = before.find((i) => i.week === W41)!.columnId!;
    await details(page).getByRole('button', { name: 'Medizin', exact: true }).click();
    await expect(toast(page)).toContainText('Nur diese Woche geändert');
    await expect(ask(page)).toHaveCount(0);
    await expect.poll(async () => (await seriesItems(page, 'rt-1')).find((i) => i.week === W41)?.columnId).not.toBe(home);
    const moved = (await seriesItems(page, 'rt-1')).find((i) => i.week === W41)!.columnId!;
    expect((await seriesItems(page, 'rt-1')).find((i) => i.week === '2026-W42')?.columnId).toBe(home);
    await toast(page).getByRole('button', { name: 'Ab hier übernehmen' }).click();
    await expect.poll(async () => (await seriesItems(page, 'rt-1')).filter((i) => i.week! >= W41).every((i) => i.columnId === moved)).toBe(true);
    expect((await seriesItems(page, 'rt-1')).find((i) => i.week === '2026-W40')?.columnId).toBe(home);
    expect((await sectionsOf(page, 'rt-1')).map((r) => r.columnId)).toEqual([home, moved]);
    await expect(ask(page)).toHaveCount(0);
  });

  test('Kurzweg: „Wiederholen …“ im Menü öffnet die Details am Abschnitt mit offener Liste; bei einer Routine „Wiederholung bearbeiten …“', async ({ page }) => {
    await gotoReady(page, SEED_ROUTINES);
    const plain = await plainItem(page);
    await routinesReady(page);
    await card(page, plain).scrollIntoViewIfNeeded();
    await card(page, plain).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Wiederholen …' }).click();
    await expect(details(page)).toHaveAttribute('data-detailsitem', plain);
    await expect(page.getByRole('menu', { name: 'Wiederholen' })).toBeVisible();
    await page.keyboard.press('Escape');
    await card(page, `rt-1~${W41}`).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Wiederholung bearbeiten …' }).click();
    await expect(details(page)).toHaveAttribute('data-detailsitem', `rt-1~${W41}`);
    await expect(details(page).locator('[data-repeateditor]')).toBeVisible();
  });
});

test.describe('r13-w3: Handy @mobile', { tag: ['@mobile', '@handy'] }, () => {
  test('der Abschnitt auf der Details-Seite; die Felder des Editors bleiben beim Fokus im Bild', async ({ page }) => {
    await gotoReady(page, SEED);
    const plain = await plainItem(page);
    await page.goto(`/item/${plain}`);
    await expect(details(page)).toHaveAttribute('data-detailsitem', plain);
    await expect(repeat(page)).toHaveAttribute('data-repeat', 'none');
    const pick = details(page).locator('[data-repeatpick]');
    await pick.scrollIntoViewIfNeeded();
    const b = await pick.boundingBox();
    expect(b!.height).toBeGreaterThanOrEqual(44);
    await pick.tap();
    await page.getByRole('menuitem', { name: 'Benutzerdefiniert …' }).tap();
    const editor = details(page).locator('[data-repeateditor]');
    await expect(editor).toBeVisible();
    // every weekday switch is a 44-px target at the touch
    for (const d of await editor.locator('[data-weekday]').all()) {
      const box = (await d.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    // r13-g26 (Robin V431): the start is no text field any more – its trigger opens the date picker as a sheet, a tap on a day
    // takes it (before: the field took the focus and stayed in view above the keyboard, then „12.10.2026“ was typed)
    const field = editor.locator('[data-datebutton="Beginn"]');
    await field.scrollIntoViewIfNeeded();
    const fb = (await field.boundingBox())!;
    const vh = page.viewportSize()!.height;
    expect(fb.y).toBeGreaterThanOrEqual(0);
    expect(fb.y + fb.height).toBeLessThanOrEqual(vh);
    await field.tap();
    await page.locator('[data-datepicker] [data-dpcell="2026-10-12"]').tap();
    await expect(field).toHaveText(/Mo, 12\.10\.2026/);
    // a text field of the editor still takes the focus and stays in view (R13-G26-B1): the end „nach [n] Mal“, low in the editor
    await editor.getByRole('button', { name: 'nach Anzahl', exact: true }).tap();
    const count = editor.getByLabel('Ende nach wie vielen Malen');
    await count.tap();
    await expect(count).toBeFocused();
    const cb = (await count.boundingBox())!;
    expect(cb.y).toBeGreaterThanOrEqual(0);
    expect(cb.y + cb.height).toBeLessThanOrEqual(vh);
    await editor.locator('[data-repeatdone]').tap();
    await expect.poll(async () => (await sectionsOf(page, plain)).map((r) => [r.unit, r.from])).toEqual([['week', '2026-10-16']]);
    await expect(repeat(page)).toHaveAttribute('data-repeat', 'routine');
  });
});
