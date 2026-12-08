// Holding opens the element's menu at the touch (Paket r14-mt, Auftrag runde14-1.0.2-teil-c Paket MT, Abnahme (b); E26, E24; Robin
// N235 „wie man am iPad arbeitet normalerweise“, N222 „von den Funktionen bleibt das ident“). In the mobile web holding lifts every
// element (Paket KS, Teil B: the board's card, the phone's card, the calendar's block and all-day element, the tray chip) – so the
// rule is the same as natively: held until it lifts and let go without a move, the element stays at its place and the menu its
// right click opens shows at it, under, over or beside it, never on it (the rectangles meet by at most 0.5 px), with „Verschieben
// nach …“. Holding and dragging moves as before, a swipe scrolls and opens nothing. At 820t a chip in the drawer: the drawer stays
// open and the menu stands at the chip. Timed sequences over CDP touch: the finger holds until the ghost shows (holdUntilLifted, L-42).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, holdPointOf, holdUntilLifted, onScreen, type Point, SEED_COLUMNS, test, touchDrag } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
/** The visible week page of the phone board (KW 41). */
const PHONE_PAGE = '[data-mpage="2026-W41"]';
type Box = { x: number; y: number; width: number; height: number };

const elementMenu = (page: Page): Locator => page.getByRole('menu', { name: /^Element:/ });
const ghostShown = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].some((g) => Number(getComputedStyle(g).opacity) > 0.01 && g.getBoundingClientRect().width > 0));

/** How far two rectangles overlap (px along the shorter direction; 0 = apart). */
function overlap(a: Box, b: Box): number {
  const x = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const y = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return x > 0 && y > 0 ? Math.min(x, y) : 0;
}

/** One finger over CDP holds still at `at` until the element lifts (its ghost shows) and lets go there without a move. */
async function holdAndRelease(page: Page, at: Point): Promise<boolean> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
    const lifted = await holdUntilLifted(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    return lifted;
  } finally {
    await cdp.detach();
  }
}

/**
 * Held and let go without a move: the menu shows at the element – never on it, wholly in the window, „Verschieben nach …“ in it –
 * and the element is back at its place (`rest`, its box before the hold). Closes the menu with Esc afterwards.
 */
async function expectMenuAt(page: Page, el: Locator, what: string, whileOpen?: () => Promise<void>): Promise<void> {
  const rest = await boxOf(el);
  expect(await holdAndRelease(page, await holdPointOf(el)), `${what}: Halten hebt`).toBe(true);
  const menu = elementMenu(page);
  await expect(menu, `${what}: das Menü öffnet sich nach dem Loslassen`).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: 'Verschieben nach …' })).toBeVisible();
  await expect.poll(() => ghostShown(page), { message: `${what}: der Geist ist gelandet` }).toBe(false);
  // its place once the press's slight give (scale 0.98, D5) has sprung back
  const off = async () => {
    const b = await boxOf(el);
    return Math.max(Math.abs(b.x - rest.x), Math.abs(b.y - rest.y));
  };
  await expect.poll(off, { message: `${what}: das Element liegt an seinem Platz (± 1 px)` }).toBeLessThanOrEqual(1);
  const at = await boxOf(el);
  const m = await boxOf(menu);
  const vp = page.viewportSize()!;
  // Sammelrunde Los 1.0.2-D (R14-MA1-G3, L-78): on the phone a menu the window can hold is whole – it moves up over its element where
  // it does not fit beside it (before: cut, „Löschen“ out of sight); everywhere else it never lies on the element
  if (test.info().project.name === 'mobile') {
    const rows = menu.locator('[data-scrollarea]');
    const hidden = (await rows.count()) > 0 ? await rows.first().evaluate((el) => el.scrollHeight - el.clientHeight) : 0;
    expect(hidden, `${what}: das Menü ist ganz zu sehen (Menü ${JSON.stringify(m)})`).toBeLessThanOrEqual(0.5);
  } else expect(overlap(at, m), `${what}: das Menü liegt nicht auf dem Element (Element ${JSON.stringify(at)}, Menü ${JSON.stringify(m)})`).toBeLessThanOrEqual(0.5);
  expect(m.x >= 7.5 && m.x + m.width <= vp.width - 7.5 && m.y + m.height <= vp.height - 7.5, `${what}: ganz im Fenster`).toBe(true);
  // no focus ring in a menu a finger opened (RN-Web's modal focused its first node, Chrome ringed it when no click came before)
  const ringed = () => page.evaluate(() => {
    const a = document.activeElement as HTMLElement | null;
    return !!a && !!a.closest('[role="menu"]') && a.matches(':focus-visible');
  });
  await expect.poll(ringed, { message: `${what}: kein Fokusring im Menü` }).toBe(false);
  if (whileOpen) await whileOpen();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
}

/** The board's card (iPad) or the phone's card (390) in full view, low enough for a drag downwards. */
async function boardCard(page: Page): Promise<Locator> {
  const phone = test.info().project.name === 'mobile';
  const cards = phone ? page.locator(`${PHONE_PAGE} [role="button"][aria-label$=", ${SEED_COLUMNS[0]}"]`) : page.locator(`${SCENE} [data-itemid]`);
  await expect(cards.first()).toBeVisible({ timeout: 60_000 });
  return onScreen(cards, { inset: { top: 200, bottom: 220 } });
}

test.describe('Halten öffnet das Menü: Wochenboard und Handy (E26)', { tag: ['@ipad', '@mobile', '@board', '@handy'] }, () => {
  test('Halten bis zum Heben und Loslassen ohne Bewegung: das Menü des Elements daneben, das Element an seinem Platz; Zeilen lesbar, 44 px', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await boardCard(page);
    await expectMenuAt(page, card, 'Kasterl');
    // the menu's rows at the touch: whole and at least 44 px (it opens at the touch now; its rows are those of the right click)
    expect(await holdAndRelease(page, await holdPointOf(card))).toBe(true);
    const menu = elementMenu(page);
    await expect(menu).toBeVisible();
    const row = menu.getByRole('menuitem', { name: 'Verschieben nach …' });
    await expectTouchZiel(row, 44, { name: 'Verschieben nach …' });
    await expectLesbar(row.getByText('Verschieben nach …', { exact: true }), { name: 'Verschieben nach …' });
    await page.keyboard.press('Escape');
  });

  test('Halten und Ziehen zieht wie vorher (kein Menü); Wischen scrollt und öffnet nichts', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await boardCard(page);
    const from = await holdPointOf(card);
    await touchDrag(page, from, { x: from.x, y: from.y + 90 }, { steps: 14, hold: true });
    await expect.poll(() => ghostShown(page)).toBe(false);
    await expect(elementMenu(page), 'a drag opens no menu').toHaveCount(0);
    // a swipe without the hold
    const again = await boardCard(page);
    const s = await holdPointOf(again);
    const y0 = (await boxOf(again)).y;
    await touchDrag(page, s, { x: s.x, y: s.y - 120 }, { steps: 8 });
    // Sammelrunde Los 1.0.2-C (R14-MT-B2, L-42): the swipe scrolls – the card moves up with its page (no fixed wait)
    await expect.poll(async () => y0 - (await boxOf(again)).y, { message: 'a swipe scrolls' }).toBeGreaterThan(40);
    await expect(elementMenu(page), 'a swipe opens no menu').toHaveCount(0);
  });
});

// --- the calendar --------------------------------------------------------------------------------------------------------------
const W41 = '2026-W41';
const FRIDAY = '2026-10-09';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
let n = 0;
const item = (id: string, columnId: string, title: string, extra: object = {}) => ({ id, title, columnId, week: W41, sortKey: `a${(++n).toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });
/** Two tray chips, an all-day element and a block on Friday (today in the fixture). */
const ITEMS = [item('mt-a', 'col-1', 'Steuer machen'), item('mt-b', 'col-1', 'Reifen wechseln'), item('mt-day', 'col-2', 'Ganztags am Freitag', { date: FRIDAY }), item('mt-fri', 'col-3', 'Zahnarzt am Freitag', { date: FRIDAY, start: '10:00', end: '11:00' })];

async function calendarScene(page: Page): Promise<void> {
  await gotoReady(page, '/calendar?seed=42&weeks=2&cols=4&perCell=3');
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
  await gotoReady(page, '/calendar');
  await expect(page.locator(`${SCENE} [data-calhead], ${SCENE} [data-calheadinline]`).first()).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(300);
}

async function storedDate(page: Page, id: string): Promise<string | undefined> {
  return page.evaluate(
    (key) =>
      new Promise<string | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const g = db.transaction('items').objectStore('items').get(key);
          g.onsuccess = () => {
            db.close();
            resolve((g.result as { date?: string } | undefined)?.date);
          };
        };
      }),
    id,
  );
}

const blockOf = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-calhover][data-itemid="${id}"]`).filter({ visible: true }).first();
const drawerState = (page: Page) => page.locator(`${SCENE} [data-caldrawer]`).getAttribute('data-caldrawer');

test.describe('Halten öffnet das Menü: Kalender (E26)', { tag: ['@ipad', '@mobile', '@kalender'] }, () => {
  test('Block und ganztägiges Element: Halten und Loslassen öffnet das Menü am Element; Halten und Ziehen verschiebt wie vorher', async ({ page }) => {
    await calendarScene(page);
    const allDay = blockOf(page, 'mt-day');
    await allDay.scrollIntoViewIfNeeded();
    await expectMenuAt(page, allDay, 'ganztägiges Element');
    const block = blockOf(page, 'mt-fri');
    await block.scrollIntoViewIfNeeded();
    await expectMenuAt(page, block, 'Block');
    // held and dragged it moves as before: one day to the right, its day changes, no menu
    const before = await storedDate(page, 'mt-fri');
    const from = await holdPointOf(block);
    const b = await boxOf(block);
    await touchDrag(page, from, { x: from.x + b.width + 12, y: from.y }, { steps: 18, hold: true });
    await expect.poll(() => storedDate(page, 'mt-fri'), { message: 'the drag moved the block to another day' }).not.toBe(before);
    await expect(elementMenu(page)).toHaveCount(0);
  });

  test('Chip in der Schublade: Halten und Loslassen – die Schublade bleibt offen, das Menü steht am Chip', async ({ page }) => {
    await calendarScene(page);
    const handle = page.locator(SCENE).getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ }).filter({ visible: true }).first();
    await handle.tap();
    await expect.poll(() => drawerState(page)).toBe('open');
    await page.waitForTimeout(400);
    const chip = page.locator(`${SCENE} [data-caldrawer] [data-itemid="mt-a"]`).first();
    const before = await storedDate(page, 'mt-a');
    await expectMenuAt(page, chip, 'Chip in der Schublade', async () => {
      expect(await drawerState(page), 'the drawer stays open while the menu stands at the chip').toBe('open');
    });
    expect(await storedDate(page, 'mt-a'), 'the chip stays in the tray').toBe(before);
  });
});
