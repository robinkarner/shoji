// The calendar's tray beside or as a drawer, the grid beside the details (r14-ka2; Auftrag runde14-1.0.2-teil-b Paket KA2;
// N214, N224
// N235 Wahl A, Frage 3; E15, E16):
// - (b) the handle opens and closes the drawer, Esc and the drawer's own head close it; the grid stands still (± 0.5 px); the
//   drawer is never wider than the window less 88 px; details opened with the drawer open → it stays; details on the left → it goes
// - (c) a chip lifted in the drawer and drawn into a day: the drawer glides away, the same drag lands in the day, the drawer stays
//   shut, one undo entry; drawn onto the handle it stays in the tray; cancelled with Esc it stays in the tray
// - (d) the filter's selector: readable, a 44-px target at the touch, the same effect as the chips had
// - (e) the details over the calendar (1180 × 820, 1024 × 768): a block on Friday under the panel – the grid moves by whole days
//   until Friday stands beside it, a shadow at the strip's edge; closed, the grid stands where it stood
// - (f) the iPad turned 1180 × 820 → 820 × 1180 → back with a filter and a scrolled list: both stay
// Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts). Items replaced in the database (columns and ranges of the seed stay).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, holdUntilLifted, mouseDrag, type Point, test, touchDrag } from './fixtures';
import { loadFullProfile, panelSideSwitch } from './gestaltungZustaende';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SEED = '/calendar?seed=42&weeks=2&cols=4&perCell=3';
const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const FRIDAY = '2026-10-09';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();

let n = 0;
const item = (id: string, columnId: string, title: string, extra: object = {}) => ({ id, title, columnId, week: W41, sortKey: `a${(++n).toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });
/** Tray chips of two columns (enough to scroll the list at 820 × 1180 only with more – see `many`) and a block on Friday. */
const ITEMS = [
  item('sb-a', 'col-1', 'Steuer machen'),
  item('sb-b', 'col-1', 'Reifen wechseln'),
  item('sb-c', 'col-2', 'Geschenk besorgen'),
  item('sb-fri', 'col-3', 'Zahnarzt am Freitag', { date: FRIDAY, start: '10:00', end: '11:00' }),
];
const many = (count: number) => Array.from({ length: count }, (_, i) => item(`sb-m${i}`, i % 2 ? 'col-1' : 'col-2', `Liegengebliebenes ${i + 1}`));

const drawer = (page: Page) => page.locator(`${SCENE} [data-caldrawer]`);
/** The hull (`data-calside`: „open“ only as the open bar beside the grid; the drawer carries „closed“ and `data-caldrawer`). */
const bar = (page: Page) => page.locator(`${SCENE} [data-calside]`);
const handle = (page: Page, open = false) => page.locator(SCENE).getByRole('button', { name: open ? /^Ablage einklappen · \d+ offen$/ : /^Ablage ausklappen · \d+ offen$/ }).filter({ visible: true }).first();
const chip = (page: Page, id: string) => page.locator(`${SCENE} [data-caldrawer] [data-itemid="${id}"], ${SCENE} [data-calside] [data-itemid="${id}"]`).first();
const filter = (page: Page) => page.locator(`${SCENE} [data-trayfilter]`).filter({ visible: true }).first();
/** The grid's left edge (the current page of the day body) – it must not move with the drawer. */
const gridPage = (page: Page) => page.locator(`${SCENE} [data-calpage="current"]`).last();

const touch = () => test.info().project.name !== 'desktop' && test.info().project.name !== 'tablet';

async function scene(page: Page, items: object[] = ITEMS): Promise<void> {
  await gotoReady(page, SEED);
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
    items,
  );
  await gotoReady(page, '/calendar');
  await expect(page.locator(`${SCENE} [data-calhead], ${SCENE} [data-calheadinline]`).first()).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(300);
}

async function press(page: Page, loc: Locator): Promise<void> {
  if (touch()) await loc.tap();
  else await loc.click();
}

/** The stored item. */
async function stored(page: Page, id: string): Promise<{ date?: string; week?: string }> {
  return page.evaluate(
    (key) =>
      new Promise<{ date?: string }>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const g = db.transaction('items').objectStore('items').get(key);
          g.onsuccess = () => {
            db.close();
            resolve(g.result ?? {});
          };
        };
      }),
    id,
  );
}

async function undoCount(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const c = db.transaction('undo_log').objectStore('undo_log').count();
          c.onsuccess = () => {
            db.close();
            resolve(c.result);
          };
          c.onerror = () => reject(c.error);
        };
      }),
  );
}

/** The drawer's state: 'open' | 'closed'. */
const drawerState = (page: Page) => drawer(page).getAttribute('data-caldrawer');

/** Opens the drawer by its handle and waits for the slide. */
async function openDrawer(page: Page): Promise<void> {
  await press(page, handle(page));
  await expect.poll(() => drawerState(page)).toBe('open');
  await page.waitForTimeout(400);
}

/** Where a chip is lifted: 20 px into it – with the mouse and, held there, with the finger (r14-ks, E22: no grip any more). */
async function liftPoint(page: Page, id: string): Promise<Point> {
  const b = await boxOf(chip(page, id));
  return { x: b.x + 20, y: b.y + Math.min(12, b.height / 2) };
}

/** A drag as the project's pointer does it (the finger holds until the chip has lifted). */
async function drag(page: Page, from: Point, to: Point, during?: () => Promise<void>): Promise<void> {
  if (touch()) await touchDrag(page, from, to, { steps: 24, hold: true, during });
  else await mouseDrag(page, from, to, { steps: 24, during });
}

/** The „Löschen“ bar's opacity while a drag runs (`data-deletebar`). */
async function deleteBarOpacity(page: Page): Promise<number> {
  return page.locator(`${SCENE} [data-deletebar]`).first().evaluate((el) => Number(getComputedStyle(el).opacity));
}

/** The ghost's text (its chip and the target's label). */
async function ghostText(page: Page): Promise<string> {
  return page.evaluate(() => [...document.querySelectorAll('[data-dragghost]')].map((e) => e.textContent ?? '').join(' '));
}

/** The ghost's text two frames later (the label's render after a cancel). */
async function ghostTextNextFrames(page: Page): Promise<string> {
  return page.evaluate(() => new Promise<string>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r([...document.querySelectorAll('[data-dragghost]')].map((e) => e.textContent ?? '').join(' '))))));
}

/** The y of the drawer head's hairline (its bottom border). */
async function drawerHeadLine(page: Page): Promise<number> {
  return page.locator(`${SCENE} [data-caldrawer="open"] [data-drawerhead]`).first().evaluate((el) => el.getBoundingClientRect().bottom - parseFloat(getComputedStyle(el).borderBottomWidth));
}

/** The y of the date bar's line: the top border of the all-day row under the day heads (`data-alldayrow`). */
async function dateBarLine(page: Page): Promise<number> {
  return page.locator(`${SCENE} [data-alldayrow]`).first().evaluate((el) => el.getBoundingClientRect().top);
}

/** The middle of day `index` of the shown page, `down` px into the day body. */
async function dayPoint(page: Page, index: number, count: number, down = 120): Promise<Point> {
  const p = await boxOf(gridPage(page));
  return { x: p.x + ((index + 0.5) * p.width) / count, y: p.y + down };
}

test.describe('kalender-schublade – die Ablage als Schublade (E15)', { tag: ['@kalender'] }, () => {
  test('the handle opens and closes the drawer, Esc and its head close it; the grid stands still; never wider than the window − 88', { tag: ['@desktop', '@tablet', '@ipad', '@mobile'] }, async ({ page }) => {
    // desktop: 1024 × 768 with the mouse – the week leaves under 110 px a day beside a bar
    if (test.info().project.name === 'desktop') await page.setViewportSize({ width: 1024, height: 768 });
    await scene(page);
    await expect(page.locator(`${SCENE} [data-calside="open"]`), 'no bar beside the grid').toHaveCount(0);
    await expect.poll(() => drawerState(page)).toBe('closed');
    const before = await boxOf(gridPage(page));
    await openDrawer(page);
    const vp = page.viewportSize()!;
    const d = await boxOf(drawer(page));
    expect(d.width, 'the drawer at most the window − 88 px').toBeLessThanOrEqual(vp.width - 88);
    expect(Math.abs(d.x), 'from the left edge').toBeLessThanOrEqual(0.5);
    const open = await boxOf(gridPage(page));
    expect(Math.abs(open.x - before.x), 'the grid stays where it is (± 0.5 px)').toBeLessThanOrEqual(0.5);
    expect(Math.abs(open.width - before.width)).toBeLessThanOrEqual(0.5);
    await expect(chip(page, 'sb-a')).toBeVisible();
    // Nachbesserung r14-ka2 (R14-KA2-B3, G2 „Kanten fluchten“; Attrappe A `kalender-A-Z1ablage-820x1180`): the drawer head's
    // hairline continues the date bar's line beside it (before 12 px lower, 8 with the mouse)
    expect(Math.abs((await drawerHeadLine(page)) - (await dateBarLine(page))), 'the drawer head’s line is the date bar’s').toBeLessThanOrEqual(0.5);
    // the handle shows it open and closes it
    await press(page, handle(page, true));
    await expect.poll(() => drawerState(page)).toBe('closed');
    await page.waitForTimeout(400);
    expect(Math.abs((await boxOf(gridPage(page))).x - before.x)).toBeLessThanOrEqual(0.5);
    // Esc
    await openDrawer(page);
    await page.keyboard.press('Escape');
    await expect.poll(() => drawerState(page)).toBe('closed');
    // the drawer's own head
    await openDrawer(page);
    await press(page, drawer(page).getByRole('button', { name: 'Ablage einklappen', exact: true }));
    await expect.poll(() => drawerState(page)).toBe('closed');
    if (touch()) await expectTouchZiel(handle(page), 44, { name: 'der Ablage-Knopf' });
  });

  test('beside where every day keeps 110 px: 1440 shows the bar, no drawer', { tag: '@desktop' }, async ({ page }) => {
    await scene(page);
    await expect(bar(page)).toHaveAttribute('data-calside', 'open');
    await expect(drawer(page)).toHaveCount(0);
    await expect(chip(page, 'sb-a')).toBeVisible();
  });

  // (Nachbesserung r14-ka2, R14-KA2-B6 b: also with the mouse at 1024 × 768, where the week leaves 106 px a day beside a bar)
  test('details opened with the drawer open: it stays; with the details on the left it goes', { tag: ['@ipad', '@desktop'] }, async ({ page }) => {
    if (test.info().project.name === 'desktop') await page.setViewportSize({ width: 1024, height: 768 });
    await scene(page);
    await openDrawer(page);
    // a tap on Friday's block opens its card, „Details“ there the panel over the calendar (768–1327 px)
    const block = page.locator(`${SCENE} [data-calpage="current"] [data-itemid="sb-fri"]`).first();
    await press(page, block);
    await press(page, page.locator(`${SCENE} [data-detailcard]`).getByRole('button', { name: 'Details' }).first());
    await expect(page.locator('[data-overlay="details"][data-overlaystate="open"]')).toBeVisible();
    await page.waitForTimeout(400);
    expect(await drawerState(page), 'details on the right: the drawer stays open').toBe('open');
  });

  test('details on the left (the device\'s choice) close the open drawer', { tag: ['@ipad', '@desktop'] }, async ({ page }) => {
    if (test.info().project.name === 'desktop') await page.setViewportSize({ width: 1024, height: 768 });
    await panelSideSwitch(page, { calendar: 'left' });
    await scene(page);
    await openDrawer(page);
    const block = page.locator(`${SCENE} [data-calpage="current"] [data-itemid="sb-fri"]`).first();
    await press(page, block);
    await press(page, page.locator(`${SCENE} [data-detailcard]`).getByRole('button', { name: 'Details' }).first());
    await expect(page.locator('[data-overlay="details"][data-overlaystate="open"]')).toBeVisible();
    await expect.poll(() => drawerState(page), { message: 'details on its side: the drawer closes' }).toBe('closed');
  });
});

test.describe('kalender-schublade – Ziehen aus der Schublade (Frage 3)', { tag: ['@kalender'] }, () => {
  test('a chip drawn from the drawer into a day: the drawer glides away, the same drag lands in the day, it stays shut, one undo entry', { tag: ['@ipad', '@mobile'] }, async ({ page }) => {
    await scene(page);
    await openDrawer(page);
    const undo = await undoCount(page);
    const from = await liftPoint(page, 'sb-a');
    // the last day of the shown page (the week at 820, three days at 390) – right of the drawer
    const count = test.info().project.name === 'mobile' ? 3 : 7;
    const to = await dayPoint(page, count - 1, count);
    let during = '';
    await drag(page, from, to, async () => {
      during = (await drawerState(page)) ?? '';
    });
    expect(during, 'the drawer glided away while the drag went on').toBe('closed');
    await expect.poll(async () => (await stored(page, 'sb-a')).date, { message: 'the chip landed in the day' }).toBeTruthy();
    await page.waitForTimeout(400);
    expect(await drawerState(page), 'and the drawer stays shut').toBe('closed');
    await expect.poll(() => undoCount(page)).toBe(undo + 1);
  });

  test('drawn out and onto the handle it stays in the tray; cancelled with Esc it stays in the tray', { tag: ['@ipad', '@mobile'] }, async ({ page }) => {
    await scene(page);
    await openDrawer(page);
    const undo = await undoCount(page);
    const from = await liftPoint(page, 'sb-b');
    const count = test.info().project.name === 'mobile' ? 3 : 7;
    const out = await dayPoint(page, count - 1, count);
    // (the drawer stands open: the handle says it closes)
    const h = await boxOf(handle(page, true));
    // out of the drawer, then onto the handle
    const cdp = await page.context().newCDPSession(page);
    const move = async (a: Point, b: Point, steps: number) => {
      for (let i = 1; i <= steps; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps, id: 1 }] });
        await page.waitForTimeout(16);
      }
    };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
    // r14-ks (E22): the finger holds until the chip has lifted (no grip that lifted at the first move)
    if (touch()) expect(await holdUntilLifted(page), 'the hold lifts the chip').toBe(true);
    // Nachbesserung r14-ka2 (R14-KA2-G6): lifted and drawn down inside the drawer it sorts there – the „Löschen“ bar waits under the
    // open drawer (before its left end showed cut under it); out of the drawer it shows
    const down = { x: from.x, y: from.y + 40 };
    await move(from, down, 6);
    await page.waitForTimeout(120);
    expect(await drawerState(page), 'down inside the drawer: it stays').toBe('open');
    expect(await deleteBarOpacity(page), 'the delete bar waits under the open drawer').toBeLessThanOrEqual(0.05);
    await move(down, out, 16);
    expect(await drawerState(page)).toBe('closed');
    await expect.poll(() => deleteBarOpacity(page), { message: 'the drawer glided away: the delete bar shows' }).toBeGreaterThan(0.9);
    await move(out, { x: h.x + h.width / 2, y: h.y + h.height / 2 }, 16);
    await page.waitForTimeout(120);
    // the handle's ring marks the drop target
    await expect.poll(() => page.locator(`${SCENE} [data-trayring]`).first().evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0.9);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(500);
    expect((await stored(page, 'sb-b')).date, 'back in the tray').toBeUndefined();
    expect(await undoCount(page), 'nothing saved').toBe(undo);
    // cancelled: out of the drawer, Esc, let go
    await openDrawer(page);
    const from2 = await liftPoint(page, 'sb-b');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from2.x, y: from2.y, id: 1 }] });
    if (touch()) expect(await holdUntilLifted(page), 'the hold lifts the chip').toBe(true);
    await move(from2, out, 16);
    await page.waitForTimeout(120);
    expect(await ghostText(page), 'over a day the ghost names it').toContain(' · ');
    await page.keyboard.press('Escape');
    // Nachbesserung r14-ka2 (R14-KA2-G6): a cancel names no target – the label goes at once (before it flew home with the ghost
    // and lay over the logo)
    expect(await ghostTextNextFrames(page), 'cancelled: the ghost names no target').not.toContain(' · ');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await page.waitForTimeout(500);
    expect((await stored(page, 'sb-b')).date, 'a cancel lays it back').toBeUndefined();
    expect(await drawerState(page), 'the drawer stays shut').toBe('closed');
    await expect(handle(page)).toHaveAccessibleName(/· 3 offen$/);
  });
});

test.describe('kalender-schublade – Filter als ein Wähler (Anf. 5)', { tag: ['@kalender'] }, () => {
  test('„Alle Spalten ▾“ in the tray: readable, a 44-px target at the touch; one column filters the tray as the chips did', { tag: ['@desktop', '@ipad', '@mobile'] }, async ({ page }) => {
    await scene(page);
    if ((await drawer(page).count()) > 0) await openDrawer(page);
    await expect(filter(page)).toBeVisible();
    await expect(filter(page)).toHaveAccessibleName('Ablage filtern: Alle Spalten');
    if (touch()) {
      await expectLesbar(filter(page).getByText('Alle Spalten', { exact: true }), { name: 'der Filter-Wähler' });
      await expectTouchZiel(filter(page), 44, { name: 'der Filter-Wähler' });
    }
    await expect(chip(page, 'sb-c')).toBeVisible();
    await press(page, filter(page));
    const menu = page.getByRole('menu', { name: 'Ablage filtern' });
    await expect(menu).toBeVisible();
    const row = menu.getByRole('menuitemradio').nth(1);
    const name = (await row.getAttribute('aria-label')) ?? '';
    if (touch()) {
      await expectLesbar(row.getByText(name.replace(/^Nur /, ''), { exact: true }), { name: 'eine Zeile des Filter-Menüs' });
      await expectTouchZiel(row, 44, { name: 'eine Zeile des Filter-Menüs' });
    }
    await press(page, row);
    await expect(menu).toBeHidden();
    // col-1 is the seed's first column: its chips stay, the other column's go
    await expect(filter(page)).toHaveAccessibleName(`Ablage filtern: ${name.replace(/^Nur /, '')}`);
    await expect(chip(page, 'sb-a')).toBeVisible();
    await expect(chip(page, 'sb-c')).toHaveCount(0);
  });
});

// Nachbesserung r14-ka2 (R14-KA2-B4, G5; N224; Attrappe A
// `kalender-A-Z1ablage-844x390`): across, lower than 500 px, the drawer is mostly list – its head 48 + 1 px with the filter as a
// symbol (the tray's week in its menu, no „⋯“), no filter row: three items under the head instead of one
test.describe('kalender-schublade – die Schublade quer (unter 500 px)', { tag: ['@kalender'] }, () => {
  test('844 × 390: the head 49 px with the filter symbol, its menu with the tray`s week; three items whole in view', { tag: '@mobile' }, async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await scene(page, [...ITEMS, ...many(6)]);
    await openDrawer(page);
    const head = page.locator(`${SCENE} [data-caldrawer="open"] [data-drawerhead]`).first();
    expect(Math.round((await boxOf(head)).height), 'the head 48 + its line').toBe(49);
    await expectLesbar(head.getByText(/^Ablage/).first(), { name: 'Ablage · n offen' });
    const sel = head.locator('[data-trayfilter]').first();
    await expect(sel, 'the filter as the head`s symbol').toHaveAccessibleName('Ablage filtern: Alle Spalten');
    await expectTouchZiel(sel, 44, { name: 'der Filter im Kopf' });
    await expect(head.getByRole('button', { name: /^Woche der Ablage/ }), 'no „⋯“ beside it').toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-caldrawer="open"] [data-trayfilter]`), 'no filter row').toHaveCount(1);
    // three chips whole between the head and the drawer's foot
    const list = page.locator(`${SCENE} [data-caldrawer="open"] [data-scrollarea]`).first();
    const whole = await list.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return [...el.querySelectorAll('[data-itemid]')].filter((c) => {
        const r = c.getBoundingClientRect();
        return r.height > 0 && r.top >= b.top - 0.5 && r.bottom <= b.bottom + 0.5;
      }).length;
    });
    expect(whole, 'at least three items whole in view').toBeGreaterThanOrEqual(3);
    // the menu: the columns, then „ABLAGE ZEIGT“ with the three weeks
    await sel.tap();
    const menu = page.getByRole('menu', { name: 'Ablage filtern' });
    await expect(menu).toBeVisible();
    for (const name of ['Ablage: Vorwoche', 'Ablage: gezeigte Woche', 'Ablage: Folgewoche']) await expect(menu.getByRole('menuitemradio', { name }), name).toHaveCount(1);
    await menu.getByRole('menuitemradio', { name: 'Ablage: Vorwoche' }).tap();
    await expect(menu).toBeHidden();
    await expect(page.locator(`${SCENE} [data-caldrawer="open"]`).getByText(/^Vorwoche · KW 40|^KW 40/).first(), 'the tray shows the week before').toBeVisible();
  });
});

// Nachbesserung r14-ka2 (R14-KA2-B6 d; Abnahme (d) „im Profil voll“): the filter's selector and its menu with the profile's long
// column names – readable and full targets at 820 and 390
test.describe('kalender-schublade – Filter im Profil „voll“', { tag: ['@kalender'] }, () => {
  test('the selector and every row of its menu readable, 44-px targets (820 × 1180, 390 × 844)', { tag: ['@ipad', '@mobile'] }, async ({ page }) => {
    await loadFullProfile(page);
    await gotoReady(page, '/calendar');
    await expect(page.locator(`${SCENE} [data-calhead], ${SCENE} [data-calheadinline]`).first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(300);
    await expect(drawer(page), 'the drawer at 820 and 390 (E15)').toHaveCount(1);
    await openDrawer(page);
    await expect(filter(page)).toBeVisible();
    await expectLesbar(filter(page).getByText('Alle Spalten', { exact: true }), { name: 'der Filter-Wähler' });
    await expectTouchZiel(filter(page), 44, { name: 'der Filter-Wähler' });
    await press(page, filter(page));
    const menu = page.getByRole('menu', { name: 'Ablage filtern' });
    await expect(menu).toBeVisible();
    const rows = menu.getByRole('menuitemradio');
    const n = await rows.count();
    expect(n, 'all columns and „Alle Spalten“').toBeGreaterThan(2);
    for (let i = 1; i < n; i++) {
      const row = rows.nth(i);
      const name = ((await row.getAttribute('aria-label')) ?? '').replace(/^Nur /, '');
      await expectLesbar(row.getByText(name, { exact: true }), { name: `Filter-Menü: ${name}` });
      await expectTouchZiel(row, 44, { name: `Filter-Menü: ${name}` });
    }
    await page.keyboard.press('Escape');
  });
});

test.describe('kalender-schublade – Details über dem Kalender: das Raster rückt nach (E16)', { tag: ['@kalender'] }, () => {
  test('a block on Friday under the details: the grid moves by whole days until it stands beside the panel, a shadow at the strip; closed, the grid is back', { tag: ['@ipad', '@tablet'] }, async ({ page }) => {
    if (test.info().project.name === 'ipad') await page.setViewportSize({ width: 1180, height: 820 });
    await scene(page);
    const before = await boxOf(gridPage(page));
    const block = page.locator(`${SCENE} [data-calpage="current"] [data-itemid="sb-fri"]`).first();
    await press(page, block);
    await press(page, page.locator(`${SCENE} [data-detailcard]`).getByRole('button', { name: 'Details' }).first());
    const panel = page.locator('[data-overlay="details"][data-overlaystate="open"]');
    await expect(panel).toBeVisible();
    await page.waitForTimeout(600);
    const p = await boxOf(panel);
    const fri = await boxOf(block);
    expect(fri.x + fri.width, 'Friday stands wholly beside the panel').toBeLessThanOrEqual(p.x + 0.5);
    const moved = (await boxOf(gridPage(page))).x - before.x;
    const colW = before.width / 7;
    expect(moved, 'the grid moved left').toBeLessThan(-1);
    expect(Math.abs(moved / colW - Math.round(moved / colW)), 'by whole days').toBeLessThan(0.02);
    // the shadow at the strip's edge shows the days behind it
    const shade = await page.evaluate(() => [...document.querySelectorAll('[data-tabscene="active"] *')].some((el) => getComputedStyle(el).boxShadow.includes('rgba') && Number(getComputedStyle(el).opacity) > 0.9 && (el as HTMLElement).style.boxShadow !== '' && (el as HTMLElement).getBoundingClientRect().width === 24));
    expect(shade, 'a shadow at the strip').toBe(true);
    // Nachbesserung r14-ka2 (R14-KA2-B5): and the strip's edge turns to the stronger line while days lie behind it (the shadow
    // alone hardly showed in the dark)
    const edge = page.locator(`${SCENE} [data-shiftedge]`).first();
    expect(await edge.evaluate((el) => Number(getComputedStyle(el).opacity)), 'the edge line shows').toBeGreaterThan(0.9);
    const strip = await boxOf(edge);
    expect(fri.x, 'Friday right of the edge').toBeGreaterThan(strip.x);
    // L-78 with r14-gl4 (GPV3; R14-REL10-T): „Details“ moves the block's open title into the details' title – the first Esc belongs
    // to that field (D18: it ends the draft, the details stay), the second closes them
    await page.keyboard.press('Escape');
    await expect(panel, 'the first Esc ends the title, the details stay').toHaveCount(1);
    await expect(page.locator('[data-overlay="details"] textarea:focus, [data-overlay="details"] input:focus')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await page.waitForTimeout(600);
    expect(Math.abs((await boxOf(gridPage(page))).x - before.x), 'closed: the grid stands where it stood').toBeLessThanOrEqual(0.5);
    expect(await edge.evaluate((el) => Number(getComputedStyle(el).opacity)), 'closed: the edge is the plain line again').toBeLessThanOrEqual(0.05);
  });
});

test.describe('kalender-schublade – Lage halten beim Drehen (Anf. 7)', { tag: ['@kalender'] }, () => {
  test('1180 × 820 → 820 × 1180 → back with a filter and a scrolled list: both stay, the tray stays open', { tag: '@ipad' }, async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    // so many that one column's list scrolls in both formats (upright the drawer is about 1000 px high)
    await scene(page, [...ITEMS, ...many(64)]);
    await expect(bar(page)).toHaveAttribute('data-calside', 'open');
    // a column chosen, the list scrolled
    await press(page, filter(page));
    const menu = page.getByRole('menu', { name: 'Ablage filtern' });
    const row = menu.getByRole('menuitemradio').nth(2);
    const name = ((await row.getAttribute('aria-label')) ?? '').replace(/^Nur /, '');
    await press(page, row);
    await expect(filter(page)).toHaveAccessibleName(`Ablage filtern: ${name}`);
    const list = page.locator(`${SCENE} [data-calside] [data-scrollarea]`).first();
    await list.evaluate((el) => {
      el.scrollTop = 160;
    });
    await page.waitForTimeout(200);
    const scrolled = await list.evaluate((el) => el.scrollTop);
    expect(scrolled).toBeGreaterThan(100);
    await page.setViewportSize({ width: 820, height: 1180 });
    await expect.poll(() => drawerState(page), { message: 'turned: the open bar is an open drawer' }).toBe('open');
    await expect(filter(page)).toHaveAccessibleName(`Ablage filtern: ${name}`);
    const inDrawer = page.locator(`${SCENE} [data-caldrawer] [data-scrollarea]`).first();
    expect(Math.abs((await inDrawer.evaluate((el) => el.scrollTop)) - scrolled), 'the list where it was').toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 1180, height: 820 });
    await expect(bar(page)).toHaveAttribute('data-calside', 'open');
    await expect(filter(page)).toHaveAccessibleName(`Ablage filtern: ${name}`);
    expect(Math.abs((await list.evaluate((el) => el.scrollTop)) - scrolled)).toBeLessThanOrEqual(1);
  });
});
