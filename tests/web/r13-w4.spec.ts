// r13-w4 (Auftrag runde13-wiederholungen, Paket W4): exceptions, pausing, the grid and deleting a routine. At the desktop: an
// exception in eight weeks with „+ Datum“ – weekly on one day: the week's item is gone, daily: its point shows „–“, the streak
// stays, after a reload as well; a week paused and resumed, the streak the same; deleting on three ways (bin, menu, Entf), each with
// exactly one window and one undo; the drop on „Löschen“ without a window; a right click on a point skips the day. At the iPad:
// Nachtragen in the grid (cells 44 px); on the phone the grid with its week labels on the details page. r13-g29 (Robin V431): „+ Datum“
// and „Pausieren bis“ are typed in the date picker's window instead of a text field (the picker itself: tests/web/r13-g29.spec.ts).
// Test data: `?seed=42&weeks=6&cols=2&perCell=3&routines=3` (today Friday 2026-10-09, KW 41) – rt-1 to rt-3 daily since Monday
// 2026-09-14 with „Als Routine zählen“, past days checked by chance; the weekly rules of a test are written into the database.
// r13-kb2 (KB2-E2, rest of R13-W4-B3): a week item without a day, a document or counting has no meta line – in a week skipped as a
// whole or after the end its card stays as it is (height ± 0 px) and says so in its spoken name, the details (panel, phone page) and
// the calendar's detail card say „diese Woche ausgelassen“ / „beendet“ (readable at 820 and 390 px).

import type { Page } from '@playwright/test';

import { boxOf, expect, gotoReady, test } from './fixtures';
import { expectLesbar } from './lesbarkeit';

const SEED = '/?seed=42&weeks=6&cols=2&perCell=3&routines=3';
const W41 = '2026-W41';
const W42 = '2026-W42';
const W49 = '2026-W49';
/** Friday eight weeks after today. */
const FAR = '2026-12-04';

const scene = (page: Page) => page.locator('[data-tabscene="active"]');
const card = (page: Page, id: string) => scene(page).locator(`[data-itemid="${id}"]`);
const details = (page: Page) => page.locator('[data-panel="details"]');
const toast = (page: Page) => page.getByRole('alert');
const question = (page: Page) => page.locator('[data-confirm="item"]');
const flame = (page: Page, sid: string) => scene(page).locator(`[data-routinerows="${sid}|${W41}"] [data-routineflame]`);
const gridCell = (page: Page, date: string) => details(page).locator(`[data-gridcell="${date}"]`);

interface Row {
  id: string;
  week?: string;
  key?: string;
  seriesId?: string;
  recurrenceId?: string;
  skipped?: boolean;
  doneAt?: number;
  until?: string;
}

/** All rows of a store of the app's database. */
async function stored(page: Page, store: 'items' | 'recurrences' | 'recurrence_days'): Promise<Row[]> {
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

const weekIds = async (page: Page, sid: string) => (await stored(page, 'items')).filter((i) => i.recurrenceId === sid).map((i) => i.id).sort();

/** Puts rules into the database, then reloads (the week items follow after the first render). */
async function addRule(page: Page, rules: Record<string, unknown>[]): Promise<void> {
  await page.evaluate(async (list) => {
    const db = await new Promise<IDBDatabase>((ok, bad) => {
      const req = indexedDB.open('boardy');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => bad(req.error);
    });
    await new Promise<void>((ok, bad) => {
      const tx = db.transaction(['recurrences'], 'readwrite');
      for (const r of list) tx.objectStore('recurrences').put(r);
      tx.oncomplete = () => ok();
      tx.onerror = () => bad(tx.error);
    });
    db.close();
  }, rules);
  await page.reload();
}

/** Weekly on Friday in „Interessen/Projekte“ since KW 38. */
const FRIDAYS = { id: 'wf', seriesId: 'wf', title: 'Wochenrückblick', columnId: 'col-1', unit: 'week', every: 1, weekdays: [5], from: '2026-09-14', createdAt: 1, updatedAt: 1 };

/** r13-kb2: weekly without a fixed day since KW 38 – no day, no document, no counting: its card has no meta line (R13-W4-B3). */
const ANY_DAY = { id: 'wo', seriesId: 'wo', title: 'Wochenplanung', columnId: 'col-1', unit: 'week', every: 1, from: '2026-09-14', createdAt: 1, updatedAt: 1 };
const W40 = '2026-W40';
/** The board's card (its wrapper carries the spoken name). */
const boardCard = (page: Page, id: string) => scene(page).locator(`[data-itemid="${id}"][data-inline="1"]`);
/** An item in the calendar: on the visible page or in the tray. */
const calItem = (page: Page, id: string) => scene(page).locator(`[data-itemid="${id}"]`).filter({ visible: true }).first();
const detailCard = (page: Page) => scene(page).locator('[data-detailcard]');

/** Merges each patch into its row of a store of the app's database (a missing row is made from the patch alone); no reload. */
async function patchRows(page: Page, store: 'items' | 'recurrences' | 'recurrence_days', patches: Record<string, Record<string, unknown>>): Promise<void> {
  await page.evaluate(
    async ({ name, list }) => {
      const db = await new Promise<IDBDatabase>((ok, bad) => {
        const req = indexedDB.open('boardy');
        req.onsuccess = () => ok(req.result);
        req.onerror = () => bad(req.error);
      });
      await new Promise<void>((ok, bad) => {
        const tx = db.transaction([name], 'readwrite');
        const s = tx.objectStore(name);
        for (const [key, patch] of Object.entries(list)) {
          const r = s.get(key);
          r.onsuccess = () => s.put({ ...(r.result ?? {}), ...patch });
        }
        tx.oncomplete = () => ok();
        tx.onerror = () => bad(tx.error);
      });
      db.close();
    },
    { name: store, list: patches },
  );
}

/**
 * KB2-E2: the rule without a day; its items of KW 41 and KW 42 moved to the second column – touched without a meta line, so they
 * stay (W-E9) – then KW 41 skipped as a whole and the rule ended after KW 41 (KW 42 lies after the end). `measure`: the heights of
 * both cards before the skip and the end.
 */
async function weekStateScene(page: Page, measure = false): Promise<Record<string, number>> {
  await gotoReady(page, SEED);
  await routinesReady(page);
  await addRule(page, [ANY_DAY]);
  const both = async () => (await weekIds(page, 'wo')).filter((id) => id === `wo~${W41}` || id === `wo~${W42}`).length;
  await expect.poll(both).toBe(2);
  await patchRows(page, 'items', { [`wo~${W41}`]: { columnId: 'col-2' }, [`wo~${W42}`]: { columnId: 'col-2' } });
  await page.reload();
  const heights: Record<string, number> = {};
  for (const week of measure ? [W41, W42] : []) {
    const c = boardCard(page, `wo~${week}`);
    await c.scrollIntoViewIfNeeded();
    heights[week] = (await boxOf(c)).height;
  }
  await patchRows(page, 'recurrence_days', { [`wo~${W41}`]: { id: `wo~${W41}`, seriesId: 'wo', key: W41, skipped: true, updatedAt: 2 } });
  await patchRows(page, 'recurrences', { wo: { until: '2026-10-11', updatedAt: 2 } });
  await page.reload();
  await page.waitForFunction(() => document.readyState === 'complete');
  // both touched items stay
  await expect.poll(both).toBe(2);
  return heights;
}

async function routinesReady(page: Page): Promise<void> {
  await expect.poll(async () => (await weekIds(page, 'rt-1')).length).toBe(12);
}

/** Opens the details of `id` with a click on its card's title, the title edit it starts ended without a change. */
async function openDetails(page: Page, id: string): Promise<void> {
  await card(page, id).scrollIntoViewIfNeeded();
  await card(page, id).locator('[data-cardtitle]').click();
  await expect(details(page)).toHaveAttribute('data-detailsitem', id);
  await page.keyboard.press('Escape');
  await expect(details(page)).toBeVisible();
}

/** The section's history (numbers, grid, exceptions) stands once the panel has glided open. */
async function historyReady(page: Page, sid: string): Promise<void> {
  await expect(details(page).locator(`[data-routineexceptions="${sid}"]`)).toBeVisible();
}

/** Scrolls the board (its largest scroll area) down (`dy` < 0: up) until the row of `week` is mounted and in view. */
async function scrollBoardTo(page: Page, week: string, dy = 600): Promise<void> {
  const row = scene(page).locator(`[data-boardweek="${week}"]`);
  for (let i = 0; i < 60 && (await row.count()) === 0; i++) {
    await page.evaluate((by) => {
      const nodes = [...document.querySelectorAll('[data-tabscene="active"] div')].filter((e) => e.scrollHeight > e.clientHeight + 50 && /(auto|scroll)/.test(getComputedStyle(e).overflowY));
      nodes.sort((a, b) => b.scrollHeight - a.scrollHeight);
      nodes[0]?.scrollBy(0, by);
    }, dy);
    await page.waitForTimeout(80);
  }
  await row.scrollIntoViewIfNeeded();
}

/**
 * „+ Datum“ for a day far ahead. r13-g29 (G29-E2, Robin V431): the chip opens the date picker – the day is typed in its field and
 * taken with Enter (a tap on a cell is tests/web/r13-g29.spec.ts); the text field „Datum der Ausnahme“ with „Auslassen“ is gone.
 */
async function addException(page: Page, sid: string, date: string): Promise<void> {
  await historyReady(page, sid);
  const add = details(page).locator('[data-exceptionadd]');
  await add.scrollIntoViewIfNeeded();
  await add.click();
  const input = page.locator('[data-datepicker] [data-dpinput]');
  await input.fill(date);
  await expect(page.locator('[data-datepicker] [data-dppreview]')).toHaveAttribute('data-dppreview', 'pick');
  await input.press('Enter');
  await expect(page.locator('[data-datepicker]')).toHaveCount(0);
}

test.describe('r13-w4: Ausnahmen, Pausieren, Löschen @desktop', { tag: ['@desktop', '@board', '@details'] }, () => {
  test('Ausnahme in acht Wochen per „+ Datum“: wöchentlich fehlt das Kasterl der Woche, täglich zeigt der Punkt „–“, die Serie bleibt – auch nach Neuladen', async ({ page }) => {
    await gotoReady(page, SEED);
    await routinesReady(page);
    await addRule(page, [FRIDAYS]);
    await expect.poll(async () => (await weekIds(page, 'wf')).includes(`wf~${W49}`)).toBe(true);
    await openDetails(page, `wf~${W41}`);
    await addException(page, 'wf', '4.12.2026');
    await expect(toast(page)).toContainText('Ausgelassen: Fr 4.12.');
    await expect.poll(async () => (await weekIds(page, 'wf')).includes(`wf~${W49}`)).toBe(false);
    await expect(details(page).locator(`[data-exception="${FAR}"]`)).toBeVisible();
    // daily: the point of that day shows „–“, the streak keeps its number
    const streak = await flame(page, 'rt-1').getAttribute('data-routineflame');
    await openDetails(page, `rt-1~${W41}`);
    await addException(page, 'rt-1', '4.12.2026');
    await expect(details(page).locator(`[data-exception="${FAR}"]`)).toBeVisible();
    await expect(flame(page, 'rt-1')).toHaveAttribute('data-routineflame', streak ?? '');
    await scrollBoardTo(page, W49);
    await expect(scene(page).locator(`[data-routinerows="rt-1|${W49}"] [data-dot="${FAR}"]`)).toHaveAttribute('data-dotstate', 'skipped');
    // after a reload: the same – nothing comes back
    await page.reload();
    await routinesReady(page);
    await page.waitForFunction(() => document.readyState === 'complete');
    await expect.poll(async () => (await stored(page, 'recurrence_days')).filter((d) => d.key === FAR && d.skipped).map((d) => d.seriesId).sort()).toEqual(['rt-1', 'wf']);
    expect((await weekIds(page, 'wf')).includes(`wf~${W49}`)).toBe(false);
    await expect(flame(page, 'rt-1')).toHaveAttribute('data-routineflame', streak ?? '');
    await scrollBoardTo(page, W49);
    await expect(scene(page).locator(`[data-routinerows="rt-1|${W49}"] [data-dot="${FAR}"]`)).toHaveAttribute('data-dotstate', 'skipped');
  });

  test('eine Woche pausieren und fortsetzen: „pausiert“ statt der Heute-Zeile, die Woche danach fehlt und kommt zurück, die Serie gleich', async ({ page }) => {
    await gotoReady(page, SEED);
    await routinesReady(page);
    const streak = await flame(page, 'rt-1').getAttribute('data-routineflame');
    await openDetails(page, `rt-1~${W41}`);
    await historyReady(page, 'rt-1');
    await details(page).locator('[data-routinepauseopen]').click();
    // r13-g29 (G29-E3, Robin V431): „bis“ is the date picker's trigger – typed in its window, taken with Enter; „Pausieren“ pauses
    await details(page).locator('[data-routinepause="form"] [data-datebutton]').click();
    const input = page.locator('[data-datepicker] [data-dpinput]');
    await input.fill('18.10.');
    await input.press('Enter');
    await expect(details(page).locator('[data-routinepause="form"] [data-datebutton]')).toContainText('So, 18.10.2026');
    await details(page).locator('[data-routinepausesave]').click();
    await expect(toast(page)).toContainText('Pausiert bis So 18. Okt');
    await expect(scene(page).locator('[data-routinetoday="rt-1"]')).toHaveAttribute('data-todaylabel', 'pausiert bis 18.10.');
    await expect.poll(async () => (await weekIds(page, 'rt-1')).includes(`rt-1~${W42}`)).toBe(false);
    await expect(flame(page, 'rt-1')).toHaveAttribute('data-routineflame', streak ?? '');
    await expect(details(page).locator('[data-routinepause="paused"]')).toContainText('Pausiert bis 18.10.');
    await details(page).locator('[data-routineresume]').click();
    await expect(toast(page)).toContainText('Fortgesetzt');
    await expect.poll(async () => (await weekIds(page, 'rt-1')).includes(`rt-1~${W42}`)).toBe(true);
    // r14-gf9 (Robin N220): „heute“ without the weekday (before: „heute Fr“)
    await expect(scene(page).locator('[data-routinetoday="rt-1"]')).toHaveAttribute('data-todaylabel', /^heute · /);
    await expect(flame(page, 'rt-1')).toHaveAttribute('data-routineflame', streak ?? '');
  });

  test('Löschen auf drei Wegen – Mülleimer, Menü, Entf: je genau ein Fenster mit drei Wegen, je ein Rückgängig', async ({ page }) => {
    await gotoReady(page, SEED);
    await routinesReady(page);
    const all = await weekIds(page, 'rt-1');
    const ways = () => question(page).getByRole('radio');
    // the bin of the details: „Nur diese Woche“
    await openDetails(page, `rt-1~${W42}`);
    await details(page).getByRole('button', { name: 'Element löschen' }).click();
    await expect(question(page)).toHaveCount(1);
    await expect(ways()).toHaveText([/^Nur diese Woche/, /^Ab hier beenden/, /^Ganze Routine/]);
    await expect(ways().nth(1)).toHaveAttribute('aria-checked', 'true');
    await expect(ways().nth(2)).toContainText('12 Wochen');
    await ways().nth(0).click();
    await question(page).getByRole('button', { name: 'Löschen' }).click();
    await expect(card(page, `rt-1~${W42}`)).toHaveCount(0);
    await expect(toast(page)).toContainText('Nur diese Woche gelöscht');
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(card(page, `rt-1~${W42}`)).toHaveCount(1);
    await expect.poll(() => weekIds(page, 'rt-1')).toEqual(all);
    // the menu (right click): „Löschen …“ asks; „Ab hier beenden“ is chosen – the later weeks go, this one stays
    await card(page, `rt-1~${W42}`).locator('[data-cardtitle]').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Löschen …' }).click();
    await expect(question(page)).toHaveCount(1);
    await question(page).getByRole('button', { name: 'Löschen' }).click();
    await expect(toast(page)).toContainText('Routine beendet ab Mo 12. Okt');
    await expect.poll(async () => (await weekIds(page, 'rt-1')).filter((id) => id > `rt-1~${W41}`)).toEqual([]);
    expect((await stored(page, 'recurrences')).find((r) => r.id === 'rt-1')?.until).toBe('2026-10-11');
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(() => weekIds(page, 'rt-1')).toEqual(all);
    // Entf on the selected card: „Ganze Routine“ – every week item, rule and day entries go; one undo brings them
    const rim = await boxOf(card(page, `rt-1~${W42}`));
    await page.mouse.click(rim.x + 6, rim.y + rim.height / 2);
    await page.waitForTimeout(450); // the board glides beside the opening panel
    await page.keyboard.press('Delete');
    await expect(question(page)).toHaveCount(1);
    await ways().nth(2).click();
    await question(page).getByRole('button', { name: 'Löschen' }).click();
    await expect(toast(page)).toContainText('Routine gelöscht');
    await expect.poll(() => weekIds(page, 'rt-1')).toEqual([]);
    expect((await stored(page, 'recurrences')).some((r) => r.seriesId === 'rt-1')).toBe(false);
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(() => weekIds(page, 'rt-1')).toEqual(all);
    expect((await stored(page, 'recurrences')).some((r) => r.seriesId === 'rt-1')).toBe(true);
  });

  test('Ziehen auf „Löschen“: ohne Fenster nur diese Woche, Toast mit Rückgängig – und sie kommt nicht wieder', async ({ page }) => {
    await gotoReady(page, SEED);
    await routinesReady(page);
    const id = `rt-1~${W42}`;
    await card(page, id).scrollIntoViewIfNeeded();
    const b = await boxOf(card(page, id));
    const from = { x: b.x + b.width * 0.25, y: b.y + 10 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 4; i++) {
      await page.mouse.move(from.x + 3 * i, from.y + i);
      await page.waitForTimeout(16);
    }
    const zone = scene(page).locator(`[data-deletezone="${W42}/col-1"]`);
    const z = await boxOf(zone);
    const to = { x: z.x + z.width / 2, y: z.y + z.height / 2 };
    for (let i = 1; i <= 24; i++) {
      await page.mouse.move(from.x + 12 + ((to.x - from.x - 12) * i) / 24, from.y + 4 + ((to.y - from.y - 4) * i) / 24);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(260);
    await page.mouse.up();
    await expect(card(page, id)).toHaveCount(0);
    await expect(toast(page)).toContainText('Nur diese Woche gelöscht');
    await expect(question(page)).toHaveCount(0);
    expect((await stored(page, 'recurrence_days')).find((d) => d.id === `rt-1~${W42}`)?.skipped).toBe(true);
    await page.reload();
    await expect(card(page, `rt-1~${W41}`)).toHaveCount(1);
    await expect.poll(async () => (await weekIds(page, 'rt-1')).length).toBe(11);
    expect(await weekIds(page, 'rt-1')).not.toContain(id);
  });

  test('R13-W4-B1/B3/B4: das Raster mit der Tastatur – ein Tab-Stopp, Pfeile, Leertaste trägt nach („Nachgetragen: Fr 2. Okt“), Umschalt+F10 lässt aus; das berührte Kasterl sagt „ausgelassen“', async ({ page }) => {
    await gotoReady(page, SEED);
    await routinesReady(page);
    await addRule(page, [FRIDAYS]);
    await expect.poll(async () => (await weekIds(page, 'wf')).includes('wf~2026-W39')).toBe(true);
    // a note touches the week item of KW 39: it stays when its day is skipped (W-E9)
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((ok, bad) => {
        const req = indexedDB.open('boardy');
        req.onsuccess = () => ok(req.result);
        req.onerror = () => bad(req.error);
      });
      await new Promise<void>((ok, bad) => {
        const tx = db.transaction(['items'], 'readwrite');
        const store = tx.objectStore('items');
        const r = store.get('wf~2026-W39');
        r.onsuccess = () => store.put({ ...r.result, note: 'Notiz' });
        tx.oncomplete = () => ok();
        tx.onerror = () => bad(tx.error);
      });
      db.close();
    });
    await page.reload();
    await routinesReady(page);
    await openDetails(page, `wf~${W41}`);
    await historyReady(page, 'wf');
    const grid = details(page).locator('[data-routinegrid="wf"]');
    const stops = grid.locator('[tabindex="0"]');
    // one tab stop for the grid, on today
    await expect(stops).toHaveCount(1);
    await expect(stops).toHaveAttribute('data-gridcell', '2026-10-09');
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute('data-gridcell') ?? null);
    await stops.focus();
    await page.keyboard.press('ArrowDown');
    await expect.poll(focused).toBe('2026-10-02');
    await expect(stops).toHaveAttribute('data-gridcell', '2026-10-02');
    // Space checks the past Friday; the toast names the day like the points do (R13-W4-B1)
    await page.keyboard.press(' ');
    await expect(gridCell(page, '2026-10-02')).toHaveAttribute('data-gridstate', 'done');
    await expect(toast(page)).toContainText('Nachgetragen: Fr 2. Okt');
    await page.keyboard.press('ArrowDown');
    await expect.poll(focused).toBe('2026-09-25');
    await page.keyboard.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Diesen Tag auslassen' }).click();
    await expect(gridCell(page, '2026-09-25')).toHaveAttribute('data-gridstate', 'skipped');
    await expect(toast(page)).toContainText('Ausgelassen: Fr 25.9.');
    // the touched card of KW 39 stays and says so after its day (R13-W4-B3)
    await expect.poll(async () => (await weekIds(page, 'wf')).includes('wf~2026-W39')).toBe(true);
    await scrollBoardTo(page, '2026-W39', -600);
    await card(page, 'wf~2026-W39').first().scrollIntoViewIfNeeded();
    await expect(card(page, 'wf~2026-W39').first()).toContainText('Fr · ausgelassen');
  });

  test('R13-W4-B2: „Zurücknehmen“ an einem Tag einer ganz ausgelassenen Woche nennt die Woche („KW 41 zurücknehmen“)', async ({ page }) => {
    await gotoReady(page, SEED);
    await routinesReady(page);
    // „Nur diese Woche“ at the bin: KW 41 skipped as a whole
    await openDetails(page, `rt-3~${W41}`);
    await details(page).getByRole('button', { name: 'Element löschen' }).click();
    await question(page).getByRole('radio').nth(0).click();
    await question(page).getByRole('button', { name: 'Löschen' }).click();
    await expect(card(page, `rt-3~${W41}`)).toHaveCount(0);
    await openDetails(page, `rt-3~${W42}`);
    await historyReady(page, 'rt-3');
    const sat = gridCell(page, '2026-10-10');
    await sat.scrollIntoViewIfNeeded();
    await sat.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'KW 41 zurücknehmen' }).click();
    await expect(toast(page)).toContainText('Zurückgenommen: KW 41');
    await expect(card(page, `rt-3~${W41}`)).toHaveCount(1);
  });

  test('Rechtsklick auf einen Punkt: „Diesen Tag auslassen“ zeigt „–“, „Zurücknehmen“ macht ihn wieder offen', async ({ page }) => {
    await gotoReady(page, SEED);
    await routinesReady(page);
    const sat = scene(page).locator(`[data-routinerows="rt-1|${W41}"] [data-dot="2026-10-10"]`);
    await sat.scrollIntoViewIfNeeded();
    await expect(sat).toHaveAttribute('data-dotstate', 'upcoming');
    const p = await boxOf(sat);
    await page.mouse.click(p.x + p.width / 2, p.y + p.height / 2, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Diesen Tag auslassen' }).click();
    await expect(sat).toHaveAttribute('data-dotstate', 'skipped');
    await expect(toast(page)).toContainText('Ausgelassen: Sa 10.10.');
    await page.mouse.click(p.x + p.width / 2, p.y + p.height / 2, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Zurücknehmen' }).click();
    await expect(sat).toHaveAttribute('data-dotstate', 'upcoming');
  });
});

test.describe('r13-w4: Nachtragen im Raster am iPad @ipad', { tag: ['@ipad', '@board', '@details'] }, () => {
  test('das Raster der letzten Wochen: Zellen 44 px, ein Tipp trägt einen verpassten Tag nach und nimmt ihn wieder zurück', async ({ page }) => {
    await gotoReady(page, SEED);
    await routinesReady(page);
    const id = `rt-1~${W41}`;
    await card(page, id).scrollIntoViewIfNeeded();
    await card(page, id).locator('[data-cardtitle]').tap();
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
    const grid = details(page).locator('[data-routinegrid="rt-1"]');
    await grid.scrollIntoViewIfNeeded();
    await expect(grid.locator('[data-gridweek]')).toHaveCount(4);
    for (const c of await grid.locator('[data-gridcell]').all()) {
      const box = await boxOf(c);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    // the grid stays inside the panel
    const panel = await boxOf(details(page));
    const g = await boxOf(grid);
    expect(g.x).toBeGreaterThanOrEqual(panel.x - 1);
    expect(g.x + g.width).toBeLessThanOrEqual(panel.x + panel.width + 1);
    const missed = grid.locator('[data-gridstate="missed"]').first();
    const date = await missed.getAttribute('data-gridcell');
    await missed.scrollIntoViewIfNeeded();
    await missed.tap();
    await expect(gridCell(page, date!)).toHaveAttribute('data-gridstate', 'done');
    await expect(toast(page)).toContainText('Nachgetragen');
    await expect.poll(async () => (await stored(page, 'recurrence_days')).find((d) => d.id === `rt-1~${date}`)?.doneAt).toBeDefined();
    await gridCell(page, date!).tap();
    await expect(gridCell(page, date!)).toHaveAttribute('data-gridstate', 'missed');
  });
});

test.describe('r13-w4: week state without a meta line (r13-kb2) @desktop', { tag: ['@desktop', '@board', '@details', '@kalender'] }, () => {
  test('KB2-E2: a week item without a day says „diese Woche ausgelassen“ / „beendet“ in its spoken name, the details and the calendar’s detail card – its card keeps its height', async ({ page }) => {
    const before = await weekStateScene(page, true);
    const states = [
      { week: W41, note: 'ausgelassen', words: 'diese Woche ausgelassen' },
      { week: W42, note: 'beendet', words: 'beendet' },
    ];
    // the cards first (unselected – a selected card's name ends with „, ausgewählt“): no line of their own, the same height
    for (const { week, note, words } of states) {
      const c = boardCard(page, `wo~${week}`);
      await c.scrollIntoViewIfNeeded();
      expect((await boxOf(c)).height, `wo~${week}: Höhe vor und nach (± 0 px)`).toBeCloseTo(before[week], 1);
      await expect(c).not.toContainText(note);
      // moved to the second column (Medizin): „<title>, <column>, <state>“
      await expect(c).toHaveAttribute('aria-label', `Wochenplanung, Medizin, ${words}`);
    }
    // counter case: a due week of the same rule says nothing
    await boardCard(page, `wo~${W40}`).scrollIntoViewIfNeeded();
    await expect(boardCard(page, `wo~${W40}`)).toHaveAttribute('aria-label', 'Wochenplanung, Interessen/Projekte');
    // the details: one line below the rule
    for (const { week, note, words } of states) {
      await openDetails(page, `wo~${week}`);
      const line = details(page).locator('[data-repeatweek]');
      await line.scrollIntoViewIfNeeded();
      await expect(line).toHaveAttribute('data-repeatweek', note);
      await expect(line).toHaveText(words);
    }
    await openDetails(page, `wo~${W40}`);
    await expect(details(page).locator('[data-repeatsummary]')).toBeVisible();
    await expect(details(page).locator('[data-repeatweek]')).toHaveCount(0);
    // the calendar's detail card, below „Wann“: this week from the tray, then the next one
    await gotoReady(page, '/calendar');
    for (const { week, note, words } of states) {
      if (week === W42) {
        await page.getByRole('toolbar', { name: 'Navigation' }).getByRole('button', { name: 'Woche vor' }).click();
        await expect(page.getByRole('button', { name: /^Woche oder Tag wählen: KW 42/ })).toBeVisible();
      }
      const chip = calItem(page, `wo~${week}`);
      await expect(chip).toBeVisible();
      await chip.scrollIntoViewIfNeeded();
      // R13-KB2-B1: the tray chip speaks the week's state as the board's card does
      await expect(chip).toHaveAttribute('aria-label', new RegExp(`^Wochenplanung,.*Ablage, ${words}$`));
      // a click on the title, clear of the checkbox, once the chip stands still (the page slides when it changes the week)
      await chip.click({ position: { x: 24, y: 10 } });
      await expect(detailCard(page)).toHaveAttribute('data-detailcard', `wo~${week}`);
      await expect(detailCard(page).locator('[data-cardweek]')).toHaveAttribute('data-cardweek', note);
      await expect(detailCard(page).locator('[data-cardweek]')).toHaveText(words);
      // Esc ends the title's writing in the item, a second Esc closes the card
      for (let i = 0; i < 3 && (await detailCard(page).count()) > 0; i++) await page.keyboard.press('Escape');
      await expect(detailCard(page)).toHaveCount(0);
    }
  });
});

test.describe('r13-w4: week state at the iPad (r13-kb2) @ipad', { tag: ['@ipad', '@details', '@kalender'] }, () => {
  test('KB2-E2 at 820: „diese Woche ausgelassen“ readable in the details panel and in the calendar’s detail card', async ({ page }) => {
    await weekStateScene(page);
    const id = `wo~${W41}`;
    await card(page, id).scrollIntoViewIfNeeded();
    await card(page, id).locator('[data-cardtitle]').tap();
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
    const line = details(page).locator('[data-repeatweek]');
    await line.scrollIntoViewIfNeeded();
    await expect(line).toHaveText('diese Woche ausgelassen');
    await expectLesbar(line, { name: 'Details: Wochenstatus' });
    await gotoReady(page, '/calendar');
    // the tray may stand folded in the head at 820 px
    const unfold = page.getByRole('button', { name: 'Ablage ausklappen' });
    if ((await unfold.count()) > 0 && !(await calItem(page, id).isVisible())) await unfold.first().tap();
    const chip = calItem(page, id);
    await expect(chip).toBeVisible();
    await chip.scrollIntoViewIfNeeded();
    await chip.tap();
    await expect(detailCard(page)).toHaveAttribute('data-detailcard', id);
    const row = detailCard(page).locator('[data-cardweek]').getByText('diese Woche ausgelassen');
    await expect(row).toBeVisible();
    await expectLesbar(row, { name: 'Detailkarte: Wochenstatus' });
  });
});

test.describe('r13-w4: Handy @mobile', { tag: ['@mobile', '@handy', '@details'] }, () => {
  test('auf der Details-Seite: Zahlen, Raster mit Wochen-Beschriftung (Zellen 44 px), Ausnahme per „+ Datum“', async ({ page }) => {
    await gotoReady(page, SEED);
    await routinesReady(page);
    const id = `rt-1~${W41}`;
    await page.goto(`/item/${id}`);
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
    await expect(details(page).locator('[data-routinenumber="Serie"]')).toContainText('in Folge');
    const grid = details(page).locator('[data-routinegrid="rt-1"]');
    await grid.scrollIntoViewIfNeeded();
    await expect(grid.locator('[data-gridweek]').first()).toContainText('KW 41');
    const box = await boxOf(grid.locator('[data-gridcell]').first());
    expect(box.width).toBeGreaterThanOrEqual(44);
    await addException(page, 'rt-1', '24.12.2026');
    await expect(details(page).locator('[data-exception="2026-12-24"]')).toBeVisible();
    await details(page).locator('[data-exception="2026-12-24"]').tap();
    await expect(details(page).locator('[data-exception="2026-12-24"]')).toHaveCount(0);
  });

  test('KB2-E2 at 390: the details page says „diese Woche ausgelassen“ below the rule, readable; after the end „beendet“', async ({ page }) => {
    await weekStateScene(page);
    for (const [week, words] of [
      [W41, 'diese Woche ausgelassen'],
      [W42, 'beendet'],
    ] as const) {
      const id = `wo~${week}`;
      await page.goto(`/item/${id}`);
      await expect(details(page)).toHaveAttribute('data-detailsitem', id);
      const line = details(page).locator('[data-repeatweek]');
      await line.scrollIntoViewIfNeeded();
      await expect(line).toHaveText(words);
      await expectLesbar(line, { name: `Details-Seite: Wochenstatus ${week}` });
    }
  });
});
