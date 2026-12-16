// r13-kl1 (N125 V481
//): without a choice of the device the board's element panel stands on the left again – in flow from
// 1328 px (the hull before the board, flush with the left window edge, the board makes room to the right with the seam of r13-g5:
// no frame where the hull covers the KW column or the last head leaves the window), as an overlay at 768–1327 px (at the left edge,
// rounded on its right, its edge line on its right). The calendar and the pinboard stay on the right (N083 V389, N095 V408), the
// library on the left. The side is a choice per view: the menu „Ansicht ▾“ of board and calendar (a group „Details“ with „Links“
// and „Rechts“, it stays open) and Einstellungen › Darstellung (three rows „Links | Rechts“); it acts at once, stays after a
// reload, and a switch with the panel open keeps the selection and flies nothing across the view (KL1-E5). Below 768 px the
// details stay a route (KL1-E4). The left counterparts of the cases r13-g5.spec.ts and the other board specs run with the board
// on the right (KL1-E6, tests/web/leisteSeite.ts): the title under the overlay, the slow double click, the touch „+“, dragging
// beside the open panel.

import type { Locator, Page } from '@playwright/test';

import { boxOf, centerOf, CLICK_HOLD_MS, expect, gotoReady, installRenderCounter, mouseDrag, onScreen, openCanvasAt, readRenderCount, startRenderCount, test, timedMouse } from './fixtures';
import { boardBesidePanel } from './leisteSeite';

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const hull = (page: Page): Locator => page.locator(`${SCENE} [data-side="details"]`);
const details = (page: Page): Locator => page.locator(`${SCENE} [data-panel="details"]`);
const overlay = (page: Page): Locator => page.locator(`${SCENE} [data-overlay="details"]`);
const inlineInput = (page: Page): Locator => page.getByRole('textbox', { name: 'Titel bearbeiten' });
const detailsTitleInput = (page: Page): Locator => page.locator('[data-panel="details"] textarea[aria-label="Titel"]');
const cardField = (page: Page): Locator => page.locator(`${SCENE} [data-itemid] textarea`);
const fabTask = (page: Page): Locator => page.locator(`${SCENE} [data-createfab="task"] [role="button"]`);
const fabPair = (page: Page): Locator => page.locator(`${SCENE} [data-createfab="pair"]`);
const bar = (page: Page): Locator => page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' });
const viewButton = (page: Page): Locator => bar(page).getByRole('button', { name: /^Ansicht(?! wechseln)/ });
const viewMenu = (page: Page): Locator => page.getByRole('menu', { name: 'Ansicht' });
const sideRow = (page: Page, side: 'links' | 'rechts'): Locator => viewMenu(page).getByRole('menuitemradio', { name: `Details ${side}` });
const settingsSegment = (page: Page, row: string, side: 'Links' | 'Rechts'): Locator => page.getByRole('button', { name: `${row}: ${side}` });
const hullWidth = async (page: Page): Promise<number> => Math.round((await boxOf(hull(page))).width);

/**
 * r14-sl1 (E17): the panel's narrow stage, 384 px from 768 to 1679 px – in the flow at 1440, beside the board from 768 px, over the
 * calendar 768–1327 (überholt: 24 % of the window, 346 at 1440; the overlay 320 up to 1332).
 */
const PANEL_W = 384;
const PANEL_W_1440 = PANEL_W;
const OVERLAY_W = PANEL_W;
/** The chosen card's renders while the panel opens (selection, title edit) and closes – none per frame (r13-g5). */
const CARD_RENDERS_OPEN = 2;
const CARD_RENDERS_CLOSE = 1;
// r14-tp2 (TP-E10, L-78 with N291): the day plan's row as a fourth (shown while DAYPLAN_LIVE)
const ROWS = { board: 'Details im Wochenboard', calendar: 'Details im Kalender', canvas: 'Details auf der Pinnwand', dayplan: 'Details im Tagesplan' } as const;

const touchProject = (): boolean => !!test.info().project.use.hasTouch;

/** A plain press as the project's pointer does it near the target's left edge (a tap on touch, a click with the mouse). */
async function press(page: Page, target: Locator): Promise<void> {
  const b = await boxOf(target);
  const at = { x: b.x + Math.min(24, b.width / 4), y: b.y + b.height / 2 };
  if (touchProject()) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
}

/** A press on a button-like target (the menu, the settings): a tap on touch, a click with the mouse. */
async function hit(target: Locator): Promise<void> {
  if (touchProject()) await target.tap();
  else await target.click();
}

/** A card fully in view and clear of the left panel (it stays visible beside it). */
async function cardRightOfPanel(page: Page, panelW: number, skip: string[] = []): Promise<Locator> {
  const not = skip.map((id) => `:not([data-itemid="${id}"])`).join('');
  return onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]${not}`), { inset: { top: 230, bottom: 160, left: panelW + 24 } });
}

/** x of the board's KW column (the left edge of a week row in view), of the first column head and the right edge of the last. */
async function boardEdges(page: Page): Promise<{ row: number; head: number; lastRight: number }> {
  const edges = await page.evaluate(() => {
    const sc = document.querySelector('[data-tabscene="active"]');
    const row = [...(sc?.querySelectorAll('[data-boardweek]') ?? [])].find((r) => {
      const b = r.getBoundingClientRect();
      return b.height > 0 && b.top >= 100 && b.top < innerHeight - 100;
    });
    const heads = [...(sc?.querySelectorAll('[aria-label^="Spalte "]') ?? [])];
    return {
      row: row ? row.getBoundingClientRect().left : NaN,
      head: heads[0] ? heads[0].getBoundingClientRect().left : NaN,
      lastRight: heads.length ? heads[heads.length - 1].getBoundingClientRect().right : NaN,
    };
  });
  expect(Number.isFinite(edges.row) && Number.isFinite(edges.head), 'a week row and a head in view').toBe(true);
  return edges;
}

/** Ends the title edit a click started (first Esc), then closes (second Esc) – r12s/p10. */
async function closeByEsc(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(120);
  if ((await details(page).count()) > 0 && /item=/.test(page.url())) await page.keyboard.press('Escape');
}

/** A key of the flag store (IndexedDB „boardy“, table settings), read only. */
async function storedFlag(page: Page, key: string): Promise<string | undefined> {
  return page.evaluate(
    (k) =>
      new Promise<string | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('settings', 'readonly').objectStore('settings').get(k);
          get.onsuccess = () => {
            db.close();
            resolve((get.result as { value?: string } | undefined)?.value);
          };
          get.onerror = () => reject(get.error);
        };
      }),
    key,
  );
}

/** Starts logging per frame the left edge of `selector` in the active scene (window.__kl1). */
async function logLefts(page: Page, selector: string): Promise<void> {
  await page.evaluate((sel) => {
    const w = window as unknown as { __kl1: { on: boolean; f: number[] } };
    w.__kl1 = { on: true, f: [] };
    const tick = () => {
      if (!w.__kl1.on) return;
      const el = document.querySelector(`[data-tabscene="active"] ${sel}`);
      if (el) w.__kl1.f.push(Math.round(el.getBoundingClientRect().left));
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, selector);
}
const stopLefts = (page: Page): Promise<number[]> =>
  page.evaluate(() => {
    const w = window as unknown as { __kl1: { on: boolean; f: number[] } };
    w.__kl1.on = false;
    return w.__kl1.f;
  });

/** Opens the account menu's „Einstellungen“ from the shown view. */
async function openSettings(page: Page): Promise<void> {
  await hit(page.getByRole('button', { name: /^Konto und Einstellungen/ }));
  await hit(page.getByRole('menuitem', { name: 'Einstellungen' }));
  await expect(settingsSegment(page, ROWS.board, 'Links')).toBeVisible();
}

/** The topbar's tab of a view (the view track). */
// r13-gk3 (SPEZ N187 §2.7): a view is a tab of the bar
const viewTab = (page: Page, name: string): Locator => page.locator(SCENE).getByRole('tab', { name, exact: true });

/** A card beside a right panel opens it on the right, flush with the window's right edge. */
async function expectBoardRight(page: Page): Promise<void> {
  const a = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 230, bottom: 160, right: PANEL_W_1440 + 24 } });
  await press(page, a);
  await expect(hull(page), 'board').toHaveAttribute('data-sideedge', 'right');
  await expect.poll(async () => { const h = await boxOf(hull(page)); return Math.round(h.x + h.width); }).toBe(page.viewportSize()!.width);
}

/** A block of the calendar opens its panel on the left, flush with the window's left edge. */
async function expectCalendarLeft(page: Page): Promise<void> {
  const block = await onScreen(page.locator(`${CUR} [data-itemid][data-calhover]`), { inset: { top: 260, bottom: 40, left: 420 } });
  await openCalendarPanel(page, block);
  await expect(hull(page), 'calendar').toHaveAttribute('data-sideedge', 'left');
  await expect.poll(async () => Math.round((await boxOf(hull(page))).x)).toBe(0);
}

/** A card of the pinboard, chosen and I: its overlay on the left. */
async function expectPinboardLeft(page: Page): Promise<void> {
  const cards = page.locator(`${SCENE} [data-canvascard]`);
  await expect.poll(() => cards.count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(1);
  const one = await onScreen(cards, { inset: { top: 120, left: 380, bottom: 40 } });
  await one.click({ position: { x: 20, y: 20 } });
  await expect(one).toHaveAttribute('data-chosen', '1');
  await page.keyboard.press('i');
  const ov = page.locator(`${SCENE} [data-overlay="details"][data-overlaystate="open"]`);
  await expect(ov, 'pinboard').toHaveAttribute('data-overlayedge', 'left');
  await expect.poll(async () => Math.round((await boxOf(ov)).x)).toBe(0);
}

/** A point of free board space at the window's right margin, beside the last column (no card, no „+“), for a press beside. */
async function freeRightPoint(page: Page): Promise<{ x: number; y: number }> {
  const p = await page.evaluate(() => {
    const x = innerWidth - 5;
    for (let y = Math.round(innerHeight * 0.35); y < innerHeight - 140; y += 10) {
      const el = document.elementFromPoint(x, y);
      if (el && el.closest('[data-boardweek]') && !el.closest('[data-itemid], [data-createfab], [role="button"], [data-deletezone]')) return { x, y };
    }
    return null;
  });
  expect(p, 'free board space at the right margin').not.toBeNull();
  return p!;
}

/** A calendar block in view; its panel opens by the key I after the click (r13-u2: the click shows the block's card). */
async function openCalendarPanel(page: Page, block: Locator): Promise<void> {
  await block.click();
  await expect(page.locator(`${SCENE} [data-detailcard]`)).toHaveCount(1);
  // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item
  await page.keyboard.press('Escape');
  await page.keyboard.press('i');
}

test.describe('leiste-seite: Board links im Fluss (1440) @desktop', { tag: ['@board', '@details'] }, () => {
  test('without a choice the hull stands before the board, flush with the left edge; the board makes room to the right, its last head stays in the window; switching keeps it open; Esc closes', async ({ page }) => {
    await gotoReady(page, '/');
    const vw = page.viewportSize()!.width;
    const before = await boardEdges(page);
    const a = await cardRightOfPanel(page, PANEL_W_1440);
    const aId = (await a.getAttribute('data-itemid'))!;
    await press(page, a);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    await expect(hull(page)).toHaveAttribute('data-sideedge', 'left');
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    const h = await boxOf(hull(page));
    expect(Math.abs(h.x), 'hull flush with the left window edge').toBeLessThanOrEqual(1);
    const p = await boxOf(details(page));
    expect(Math.abs(p.x), 'details flush left').toBeLessThanOrEqual(1);
    expect(Math.abs(p.x + p.width - PANEL_W_1440), 'details up to the hull’s right edge').toBeLessThanOrEqual(1);
    // the edge line towards the board (on the panel's right), none at the window edge
    const borders = await details(page).evaluate((el) => {
      const s = getComputedStyle(el);
      return { left: s.borderLeftWidth, right: s.borderRightWidth };
    });
    expect(borders).toEqual({ left: '0px', right: '1px' });
    // the hull comes before the board in the DOM (Tab reaches the details first, as before r13-g5)
    const order = await hull(page).evaluate((el) => {
      const kids = [...el.parentElement!.children];
      return { main: kids.findIndex((k) => !!k.querySelector('[data-boardweek]')), hull: kids.indexOf(el) };
    });
    expect(order.main, 'the board is there').toBeGreaterThanOrEqual(0);
    expect(order.hull, 'the hull before the board').toBeLessThan(order.main);
    // the board moves right by the panel's width; its columns narrow, the last one stays in the window – read once they stand
    // (G-E8 Weg b: they narrow after the hull stands; R14-GL1-B3: from the frame after the one that draws the new layout)
    await boardBesidePanel(page);
    const open = await boardEdges(page);
    expect(Math.abs(open.row - (before.row + PANEL_W_1440)), 'KW column x + panel').toBeLessThanOrEqual(1);
    expect(Math.abs(open.head - (before.head + PANEL_W_1440)), 'first head x + panel').toBeLessThanOrEqual(1);
    expect(open.lastRight, 'the last head inside the window').toBeLessThanOrEqual(vw + 1);

    // switching to another card keeps the panel open at its width
    await page.keyboard.press('Escape');
    const b = await cardRightOfPanel(page, PANEL_W_1440, [aId]);
    const bId = (await b.getAttribute('data-itemid'))!;
    await press(page, b);
    await expect(details(page)).toHaveAttribute('data-detailsitem', bId);
    expect(await hullWidth(page), 'no glide shut while switching').toBe(PANEL_W_1440);

    await closeByEsc(page);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
    await expect.poll(() => hullWidth(page)).toBe(0);
    const closed = await boardEdges(page);
    expect(Math.abs(closed.row - before.row), 'KW column back').toBeLessThanOrEqual(1);
    expect(Math.abs(closed.head - before.head), 'first head back').toBeLessThanOrEqual(1);
  });

  test('every frame of the glide (open and shut): the hull grows from the left edge with the details still, it never covers the KW column, the last head never leaves the window', async ({ page }) => {
    await gotoReady(page, '/');
    const vw = page.viewportSize()!.width;
    const a = await cardRightOfPanel(page, PANEL_W_1440);
    const start = () =>
      page.evaluate(() => {
        const w = window as unknown as { __kl1s: { on: boolean; f: { hl: number; hr: number; dl: number; kw: number; lr: number }[] } };
        w.__kl1s = { on: true, f: [] };
        const tick = () => {
          if (!w.__kl1s.on) return;
          const sc = document.querySelector('[data-tabscene="active"]')!;
          const h = sc.querySelector('[data-side="details"]')?.getBoundingClientRect();
          const d = sc.querySelector('[data-panel="details"]')?.getBoundingClientRect();
          const row = [...sc.querySelectorAll('[data-boardweek]')].find((r) => {
            const b = r.getBoundingClientRect();
            return b.height > 0 && b.top >= 100 && b.top < innerHeight - 100;
          });
          const heads = sc.querySelectorAll('[aria-label^="Spalte "]');
          const last = heads[heads.length - 1]?.getBoundingClientRect();
          w.__kl1s.f.push({ hl: h ? h.left : NaN, hr: h ? h.right : NaN, dl: d ? d.left : NaN, kw: row ? row.getBoundingClientRect().left : NaN, lr: last ? last.right : NaN });
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    const stop = () =>
      page.evaluate(() => {
        const w = window as unknown as { __kl1s: { on: boolean; f: { hl: number; hr: number; dl: number; kw: number; lr: number }[] } };
        w.__kl1s.on = false;
        return w.__kl1s.f;
      });
    const lastRight = () =>
      page.evaluate(() => {
        const heads = document.querySelectorAll('[data-tabscene="active"] [aria-label^="Spalte "]');
        return heads[heads.length - 1]?.getBoundingClientRect().right ?? 0;
      });
    await start();
    await press(page, a);
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    await page.waitForTimeout(100);
    const opening = await stop();
    // r14-gl1 (G-E8 Weg b): once the board has ordered itself beside the standing hull, its last head stands inside the window
    await boardBesidePanel(page);
    expect(await lastRight(), 'open, at the end: last head ≤ window edge + 2').toBeLessThanOrEqual(vw + 2);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    await start();
    await page.keyboard.press('Escape');
    await expect.poll(() => hullWidth(page)).toBe(0);
    await page.waitForTimeout(100);
    const closing = await stop();
    for (const [name, frames] of [
      ['open', opening],
      ['shut', closing],
    ] as const) {
      const gliding = frames.filter((f) => f.hr > 0.5 && f.hr < PANEL_W_1440 - 0.5);
      expect(gliding.length, `${name}: intermediate widths (the hull glides)`).toBeGreaterThan(1);
      for (const f of frames.filter((g) => Number.isFinite(g.hl))) expect(Math.abs(f.hl), `${name}: the hull’s left edge stays at the window edge`).toBeLessThanOrEqual(1);
      for (const f of frames.filter((g) => Number.isFinite(g.dl))) expect(Math.abs(f.dl), `${name}: the content stands still at the window edge`).toBeLessThanOrEqual(1);
      // the seam: the hull never covers the KW column (G5's seam, mirrored). r14-gl1 (G-E8 Weg b, N367; überholt
      // R13-G5-B1 mirrored): the board orders itself once the hull stands – until then
      // its right part runs beyond the window's edge, cut there; at the end the last head stands inside the window
      for (const f of frames.filter((g) => Number.isFinite(g.hr) && Number.isFinite(g.kw))) expect(f.hr, `${name}: hull right ≤ KW column left + 1`).toBeLessThanOrEqual(f.kw + 1);
    }
    await boardBesidePanel(page);
    expect(await lastRight(), 'closed, at the end: last head ≤ window edge + 2').toBeLessThanOrEqual(vw + 2);
  });

  // the left counterpart of r13-g5's slow double click: the board glides right, away under a pointer that stands still – the
  // second press (after the panel stands, its moment in the past, L-42) belongs to the first card: its title, nothing ticked
  test('a slow double click on a card of the first column: the card glides away under the still pointer – the second press edits its title, ticks nothing off', async ({ page }) => {
    await gotoReady(page, '/');
    const head = await boxOf(page.locator(`${SCENE} [aria-label^="Spalte "]`).first());
    const firstLeft = head.x;
    const card = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]:not([aria-label*=", erledigt"])`), { inset: { top: 230, bottom: 160, left: head.x - 2, right: 1440 - (head.x + head.width) - 2 } });
    const id = (await card.getAttribute('data-itemid'))!;
    const b = await boxOf(card);
    expect(b.x, 'a card of the first column').toBeLessThan(firstLeft + 60);
    const at = { x: b.x + b.width * 0.4, y: b.y + b.height / 2 };
    const mouse = await timedMouse(page);
    await mouse.click(at.x, at.y, 0);
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    // the panel lies under the pointer now (the card has glided 346 px to the right)
    const under = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-panel="details"]'), at);
    expect(under, 'open: the details lie under the still pointer').toBe(true);
    await mouse.click(at.x, at.y, CLICK_HOLD_MS + 250, 2);
    await mouse.detach();
    await expect(inlineInput(page)).toBeFocused();
    await page.waitForTimeout(300);
    await expect(page.locator(`${SCENE} [data-checkfor="${id}"]`)).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('alert'), 'no toast „Erledigt“').toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`\\?item=${id}$`));
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
  });

  test('render probe: opening and closing on the left render as on the right – the board for the relayout, the card for its own changes, none per frame', async ({ page }) => {
    await installRenderCounter(page, ['Board', 'BoardScreen', 'DetailsSide', 'CardImpl', 'WeekRowImpl']);
    await gotoReady(page, '/');
    const a = await cardRightOfPanel(page, PANEL_W_1440);
    await startRenderCount(page);
    await press(page, a);
    // the board glides right under the pointer: a still pointer would hover the checkboxes of the cards passing under it, and each
    // hover renders its card (its own change, not one per frame) – which cards pass depends on the rows' heights (R13-F1S-B1:
    // since r13-kh1 a neighbour's circle lies there). One jump off the board, before the glide: the count holds the glide alone
    await page.mouse.move(5, 5);
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    await page.waitForTimeout(300);
    const open = await readRenderCount(page);
    expect(open.DetailsSide, `counter-case: the panel renders while it opens ${JSON.stringify(open)}`).toBeGreaterThan(0);
    expect(open.Board, `board renders while opening ${JSON.stringify(open)}`).toBeLessThanOrEqual(2);
    expect(open.CardImpl ?? 0, `card renders while opening ${JSON.stringify(open)}`).toBeLessThanOrEqual(CARD_RENDERS_OPEN);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    await startRenderCount(page);
    await page.keyboard.press('Escape');
    await expect.poll(() => hullWidth(page)).toBe(0);
    await page.waitForTimeout(300);
    const close = await readRenderCount(page);
    expect(close.DetailsSide, `counter-case: the panel renders while it closes ${JSON.stringify(close)}`).toBeGreaterThan(0);
    expect(close.Board, `board renders while closing ${JSON.stringify(close)}`).toBeLessThanOrEqual(2);
    expect(close.CardImpl ?? 0, `card renders while closing ${JSON.stringify(close)}`).toBeLessThanOrEqual(CARD_RENDERS_CLOSE);
  });

  test('dragging with the left panel open: a card dragged into another cell lands in the cell under the pointer; a document chip from the panel lands on the card it is dropped on', async ({ page }) => {
    await gotoReady(page, '/');
    // a task without documents opened in the panel, then a document of its own (the chip in the panel)
    const a = await cardRightOfPanel(page, PANEL_W_1440);
    const aId = (await a.getAttribute('data-itemid'))!;
    await press(page, a);
    await page.keyboard.press('Escape'); // ends the title edit the click opened
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    await page.waitForTimeout(300);

    // the card: from the first column into the third, the same week – it lands in the cell under the pointer
    const heads = page.locator(`${SCENE} [aria-label^="Spalte "]`);
    const first = await boxOf(heads.nth(0));
    const third = await boxOf(heads.nth(2));
    const moved = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]:not([data-itemid="${aId}"])`), { inset: { top: 260, bottom: 200, left: first.x - 2, right: 1440 - (first.x + first.width) - 2 } });
    const movedId = (await moved.getAttribute('data-itemid'))!;
    const week = await moved.evaluate((el) => el.closest('[data-boardweek]')!.getAttribute('data-boardweek'));
    const from = await centerOf(moved);
    const to = { x: third.x + third.width / 2, y: from.y };
    await mouseDrag(page, from, to, { steps: 24 });
    await expect(page.getByRole('alert')).toContainText('Umkategorisiert');
    const landed = page.locator(`${SCENE} [data-itemid="${movedId}"][data-inline="1"]`);
    await expect.poll(async () => { const r = await boxOf(landed); return r.x + r.width / 2 > third.x && r.x + r.width / 2 < third.x + third.width; }, { message: 'in the column under the pointer' }).toBe(true);
    expect(await landed.evaluate((el) => el.closest('[data-boardweek]')!.getAttribute('data-boardweek')), 'in the week under the pointer').toBe(week);
    await expect(hull(page), 'the panel stays open').toHaveAttribute('data-sidestate', 'open');

    // the chip: a new document of the open item, dragged out of the left panel onto a card of the board
    await expect(details(page)).toHaveAttribute('data-detailsitem', aId);
    await details(page).getByRole('button', { name: 'Neues Dokument' }).click();
    const field = details(page).getByRole('textbox', { name: 'Dokument' });
    await expect(field).toBeFocused();
    await page.keyboard.type('Leiste links');
    await page.keyboard.press('Escape');
    const chip = details(page).getByRole('tab', { name: 'Dokument: Leiste links' });
    await expect(chip).toBeVisible();
    const target = await cardRightOfPanel(page, PANEL_W_1440 + 40, [aId, movedId]);
    const targetId = (await target.getAttribute('data-itemid'))!;
    const c = await centerOf(chip);
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    for (let i = 1; i <= 4; i++) await page.mouse.move(c.x + 3 * i, c.y + 2 * i);
    await expect(page.locator('[data-docghost]')).toHaveCount(1);
    const t = await centerOf(target);
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(c.x + 12 + ((t.x - c.x - 12) * i) / 20, c.y + 8 + ((t.y - c.y - 8) * i) / 20);
      await page.waitForTimeout(16);
    }
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const el = document.querySelector('[data-docring]');
            return el ? Number(getComputedStyle(el).opacity) : 0;
          }),
        { message: 'the ring on the card' },
      )
      .toBe(1);
    await page.mouse.up();
    await expect(page.locator('[data-docghost]')).toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-itemid="${targetId}"][data-inline="1"] [data-docclip]`), 'the paper clip at the target').toHaveCount(1);
  });
});

test.describe('leiste-seite: Wechsel über „Ansicht ▾“, Einstellungen und Neuladen (1440) @desktop', { tag: ['@board', '@details', '@kopfzeile', '@einstellungen', '@kalender', '@pinnwand'] }, () => {
  test('„Ansicht ▾“ on the board: a group „Details“ before the columns, „Links“ chosen; „Rechts“ in two clicks with the panel open – the menu stays, selection and address stay, nothing glides across, cards do not render', async ({ page }) => {
    await installRenderCounter(page, ['Board', 'BoardScreen', 'DetailsSide', 'CardImpl']);
    await gotoReady(page, '/');
    const a = await cardRightOfPanel(page, PANEL_W_1440 + 360);
    const aId = (await a.getAttribute('data-itemid'))!;
    await press(page, a);
    await page.keyboard.press('Escape'); // ends the title edit
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    await page.waitForTimeout(300);
    const url = page.url();

    await viewButton(page).click();
    await expect(viewMenu(page)).toBeVisible();
    // the group: its head after a rule, two rows (radio), the left one chosen; the columns' group after it
    const order = await viewMenu(page).evaluate((m) => [...m.querySelectorAll('[role="menuitemradio"], [role="menuitemcheckbox"]')].map((r) => r.getAttribute('aria-label') ?? ''));
    const left = order.indexOf('Details links');
    expect(left, `the side's rows ${JSON.stringify(order)}`).toBeGreaterThan(0);
    expect(order[left + 1]).toBe('Details rechts');
    expect(order.findIndex((n) => n.startsWith('Spalte ')), 'the columns after the group').toBeGreaterThan(left + 1);
    // r13-gk3 (SPEZ N187 §3.1): one row „Details-Seite“ with the switch „Links | Rechts“ (before a group „Details“ with two rows)
    await expect(viewMenu(page).getByText('Details-Seite', { exact: true })).toHaveCount(1);
    await expect(sideRow(page, 'links')).toHaveAttribute('aria-checked', 'true');
    await expect(sideRow(page, 'rechts')).toHaveAttribute('aria-checked', 'false');
    // the group hides nothing: the button's name stays
    await expect(viewButton(page)).toHaveAttribute('aria-label', 'Ansicht');

    await logLefts(page, '[data-panel="details"]');
    await startRenderCount(page);
    await sideRow(page, 'rechts').click();
    await expect(hull(page)).toHaveAttribute('data-sideedge', 'right');
    await page.waitForTimeout(400);
    const lefts = await stopLefts(page);
    const renders = await readRenderCount(page);
    await expect(viewMenu(page), 'the menu stays open').toBeVisible();
    await expect(sideRow(page, 'rechts')).toHaveAttribute('aria-checked', 'true');
    await expect(sideRow(page, 'links')).toHaveAttribute('aria-checked', 'false');
    expect(page.url(), 'the address stays (no reload, the same item)').toBe(url);
    await expect(details(page)).toHaveAttribute('data-detailsitem', aId);
    expect(await hullWidth(page), 'open at its width').toBe(PANEL_W_1440);
    // KL1-E5: the panel stands at the new side at once – its left edge only ever at 0 or at 1440 − 346, never between
    for (const x of lefts) expect(x <= 1 || Math.abs(x - (1440 - PANEL_W_1440)) <= 1, `no glide across the view (${lefts.join(' ')})`).toBe(true);
    expect(renders.DetailsSide, `counter-case: the panel renders ${JSON.stringify(renders)}`).toBeGreaterThan(0);
    expect(renders.CardImpl ?? 0, `no card renders ${JSON.stringify(renders)}`).toBe(0);
    expect(renders.Board ?? 0, `the board renders at most once ${JSON.stringify(renders)}`).toBeLessThanOrEqual(1);
    await expect.poll(() => storedFlag(page, 'view.panelSide.board')).toBe('right');
    // and back: one click
    await sideRow(page, 'links').click();
    await expect(hull(page)).toHaveAttribute('data-sideedge', 'left');
    await expect.poll(() => storedFlag(page, 'view.panelSide.board')).toBe('left');
  });

  test('„Ansicht ▾“ in the calendar: the same group, „Rechts“ chosen; „Links“ puts its details on the left – from the left details, tray, grid', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await viewButton(page).click();
    await expect(sideRow(page, 'rechts')).toHaveAttribute('aria-checked', 'true');
    await sideRow(page, 'links').click();
    await expect(sideRow(page, 'links')).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(viewMenu(page)).toHaveCount(0);
    const block = await onScreen(page.locator(`${CUR} [data-itemid][data-calhover]`), { inset: { top: 260, bottom: 40, left: 420 } });
    await openCalendarPanel(page, block);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    await expect(hull(page)).toHaveAttribute('data-sideedge', 'left');
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    expect(Math.round((await boxOf(hull(page))).x)).toBe(0);
    // the grid right of the details (the tray between them, or as the button in the calendar's head)
    const grid = await boxOf(page.locator(CUR).last());
    expect(grid.x, 'the grid right of the details').toBeGreaterThanOrEqual(PANEL_W_1440 - 1);
    const borders = await details(page).evaluate((el) => {
      const s = getComputedStyle(el);
      return { left: s.borderLeftWidth, right: s.borderRightWidth };
    });
    expect(borders).toEqual({ left: '0px', right: '1px' });
    await expect.poll(() => storedFlag(page, 'view.panelSide.calendar')).toBe('left');
  });

  test('Einstellungen › Darstellung: three rows „Links | Rechts“ with the defaults; each choice acts in its view at once, without a reload', async ({ page }) => {
    await gotoReady(page, '/');
    await openSettings(page);
    for (const [row, side] of [
      [ROWS.board, 'Links'],
      [ROWS.calendar, 'Rechts'],
      [ROWS.canvas, 'Rechts'],
    ] as const) {
      await expect(settingsSegment(page, row, side), `${row}: the default`).toHaveAttribute('aria-pressed', 'true');
      await expect(settingsSegment(page, row, side === 'Links' ? 'Rechts' : 'Links')).toHaveAttribute('aria-pressed', 'false');
    }
    // the board: „Rechts“, back to it – a card opens its panel on the right
    await settingsSegment(page, ROWS.board, 'Rechts').click();
    await expect(settingsSegment(page, ROWS.board, 'Rechts')).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Schließen' }).click();
    await expect(settingsSegment(page, ROWS.board, 'Rechts')).toHaveCount(0);
    await expectBoardRight(page);
    // the calendar: through its tab, „Links“ in the settings, back – its panel on the left
    await closeByEsc(page);
    await viewTab(page, 'Kalender').click();
    await expect(page).toHaveURL(/\/calendar/);
    await openSettings(page);
    await settingsSegment(page, ROWS.calendar, 'Links').click();
    await page.getByRole('button', { name: 'Schließen' }).click();
    await expect(page).toHaveURL(/\/calendar/);
    await expectCalendarLeft(page);
    // the pinboard: the same with „Links“
    await page.keyboard.press('Escape');
    await viewTab(page, 'Pinnwand').click();
    await expect(page).toHaveURL(/\/pinnwand/);
    await openSettings(page);
    await settingsSegment(page, ROWS.canvas, 'Links').click();
    await page.getByRole('button', { name: 'Schließen' }).click();
    await expect(page).toHaveURL(/\/pinnwand/);
    await expectPinboardLeft(page);
    expect(await storedFlag(page, 'view.panelSide.board')).toBe('right');
    expect(await storedFlag(page, 'view.panelSide.calendar')).toBe('left');
    expect(await storedFlag(page, 'view.panelSide.canvas')).toBe('left');
  });

  test('a reload keeps every choice (board right, calendar left, pinboard left) from the first frame; the settings say so', async ({ page }) => {
    await gotoReady(page, '/');
    await openSettings(page);
    await settingsSegment(page, ROWS.board, 'Rechts').click();
    await settingsSegment(page, ROWS.calendar, 'Links').click();
    await settingsSegment(page, ROWS.canvas, 'Links').click();
    await expect.poll(() => storedFlag(page, 'view.panelSide.canvas')).toBe('left');
    await gotoReady(page, '/');
    await expectBoardRight(page);
    await gotoReady(page, '/calendar');
    await expectCalendarLeft(page);
    await page.goto('/pinnwand');
    await expectPinboardLeft(page);
    await gotoReady(page, '/settings');
    await expect(settingsSegment(page, ROWS.board, 'Rechts')).toHaveAttribute('aria-pressed', 'true');
    await expect(settingsSegment(page, ROWS.calendar, 'Links')).toHaveAttribute('aria-pressed', 'true');
    await expect(settingsSegment(page, ROWS.canvas, 'Links')).toHaveAttribute('aria-pressed', 'true');
  });

  test('a choice acts in the shown view without a reload: settings › board „Rechts“, back to the board – the open panel stands on the right', async ({ page }) => {
    await gotoReady(page, '/');
    const a = await cardRightOfPanel(page, PANEL_W_1440 + 360);
    await press(page, a);
    await page.keyboard.press('Escape');
    await expect(hull(page)).toHaveAttribute('data-sideedge', 'left');
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    await openSettings(page);
    await settingsSegment(page, ROWS.board, 'Rechts').click();
    await page.getByRole('button', { name: 'Schließen' }).click();
    await expect(hull(page)).toHaveAttribute('data-sideedge', 'right');
    await expect.poll(async () => { const h = await boxOf(hull(page)); return Math.round(h.x + h.width); }).toBe(1440);
  });

  // the pinboard's camera reads the side at the moment of the call (no subscription, r13-g7 had a module constant): the side is
  // switched in the app while the pinboard stands, then the freeing follows it (the rule of 17b, mirrored to G7-E2)
  test('pinboard on the left, switched in the app: a card more than half under the panel is freed to its right – its left edge 24 px right of the panel', async ({ page }) => {
    // at 100 % from world x 104 note 4 stands at x 736 (r13-g7); from 104 + 736 − 200 it stands at x 200: 146 of its 240 px under
    // the future panel (0–346), its right part visible
    await openCanvasAt(page, { x: 640, y: 0, zoom: 1 }, 12);
    const note = page.locator(`${SCENE} [data-canvascard="canvas-allgemein~doc~note-04"]`);
    await expect(note).toBeVisible();
    await openSettings(page);
    await settingsSegment(page, ROWS.canvas, 'Links').click();
    await page.getByRole('button', { name: 'Schließen' }).click();
    await expect(page).toHaveURL(/\/pinnwand/);
    const b = await boxOf(note);
    expect(PANEL_W_1440 - b.x, 'more than half of it under the future panel').toBeGreaterThan(b.width / 2);
    expect(b.x + b.width, 'its right part visible').toBeGreaterThan(PANEL_W_1440 + 40);
    // pressed on its visible right part, 36 px from its right edge (beside its list, r13-g7), then I
    await note.click({ position: { x: b.width - 36, y: 20 } });
    await expect(note).toHaveAttribute('data-chosen', '1');
    await page.waitForTimeout(400);
    await page.keyboard.press('i');
    const ov = page.locator(`${SCENE} [data-overlay="details"][data-overlaystate="open"]`);
    await expect(ov).toHaveAttribute('data-overlayedge', 'left');
    await expect.poll(async () => Math.round((await boxOf(ov)).x)).toBe(0);
    await expect.poll(async () => Math.abs((await boxOf(note)).x - (PANEL_W_1440 + 24)), { message: 'left edge 24 px right of the panel', timeout: 5000 }).toBeLessThanOrEqual(1);
    expect(Math.round((await boxOf(note)).y), 'nothing moves vertically').toBe(Math.round(b.y));
  });

  test('the library of „Editor & Dateien“ stays on the left whatever the board is set to', async ({ page }) => {
    await gotoReady(page, '/');
    await openSettings(page);
    await settingsSegment(page, ROWS.board, 'Rechts').click();
    await page.getByRole('button', { name: 'Schließen' }).click();
    await page.goto('/dateien');
    const library = page.locator(`${SCENE} [data-library="1"]`);
    await expect(library).toBeVisible({ timeout: 60_000 });
    await expect(hull(page)).toHaveAttribute('data-sideedge', 'left');
    expect(Math.round((await boxOf(library)).x)).toBe(0);
  });
});

// r14-sl1 (E19, N235 Frage 4, L-78): the board's panel stands beside it from 768 px – the left cases of the
// overlay range (1024, iPad 820 and 1180) became cases beside the board. Überholt (rounded overlay at
// the left edge over the KW column, a card under it edited in the details' title, the „+“ beside the overlay).

/** 768–1327 px (r14-sl1): the board's panel stands at the left edge in the flow, the board beside it; Esc closes it to the left. */
async function besideCase(page: Page): Promise<void> {
  await gotoReady(page, '/');
  const a = await cardRightOfPanel(page, 0);
  const aId = (await a.getAttribute('data-itemid'))!;
  await press(page, a);
  await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
  await expect(hull(page)).toHaveAttribute('data-sideedge', 'left');
  await expect(overlay(page), 'no overlay over the board').toHaveCount(0);
  await expect.poll(() => hullWidth(page)).toBe(PANEL_W);
  expect(Math.round((await boxOf(hull(page))).x), 'flush with the left window edge').toBe(0);
  // the details' edge line on their right, towards the board
  const look = await details(page).evaluate((el) => ({ dl: getComputedStyle(el).borderLeftWidth, dr: getComputedStyle(el).borderRightWidth }));
  expect({ left: look.dl, right: look.dr }).toEqual({ left: '0px', right: '1px' });
  // the board stands right of the panel: its KW column and first head begin at the hull's right edge
  const open = await boardEdges(page);
  expect(open.row, 'the KW column right of the panel').toBeGreaterThanOrEqual(PANEL_W - 1);
  expect(open.head, 'the first head right of the panel').toBeGreaterThanOrEqual(PANEL_W - 1);

  // a tap on another card beside the panel chooses it; the panel stays and shows it
  // r14-et (N310, L-78): at the touch too the press opened the title (r14-al1, E40 (2): none there)
  await expect(page.locator(`${SCENE} [data-itemid="${aId}"] textarea`), 'the first press writes').toBeFocused();
  await page.keyboard.press('Escape'); // ends the title edit the press started in the card
  await page.waitForTimeout(350);
  if ((await hull(page).getAttribute('data-sidestate')) !== 'open') await press(page, a);
  const b = await cardRightOfPanel(page, PANEL_W, [aId]);
  const bId = (await b.getAttribute('data-itemid'))!;
  await press(page, b);
  await expect(page).toHaveURL(new RegExp(`\\?item=${bId}$`));
  await expect(details(page)).toHaveAttribute('data-detailsitem', bId);
  await closeByEsc(page);
  await expect(page).not.toHaveURL(/item=/);
  await expect.poll(() => hullWidth(page), { message: 'shut to the left' }).toBe(0);
}

/** r14-sl1 (E19): beside the board every card writes its own title (überholt: a card under the left overlay in the details). */
async function titlePlaceCase(page: Page): Promise<void> {
  await gotoReady(page, '/');
  const card = await cardRightOfPanel(page, 0);
  const id = (await card.getAttribute('data-itemid'))!;
  await press(page, card);
  await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
  await expect(details(page)).toHaveAttribute('data-detailsitem', id);
  // r14-et (N310, L-78): the first tap writes as the mouse's click does (V029); until then a
  // second one (r14-al1, E40 (2))
  await expect(page.locator(`${SCENE} [data-itemid="${id}"] textarea`), 'the title is edited in the card').toBeFocused();
  await expect(detailsTitleInput(page)).toHaveCount(0);
}

/**
 * G5-E5, left – r14-sl1: the touch board's „+“ pair stays at its place at the bottom right of the board beside the left panel (no
 * shift, nothing over it), usable, and creates beside the chosen card while the details stay open on the new item.
 */
async function fabCase(page: Page): Promise<void> {
  await gotoReady(page, '/');
  await expect(fabTask(page)).toHaveCount(1);
  const rest = await boxOf(fabPair(page));
  const a = await cardRightOfPanel(page, 0);
  const aId = (await a.getAttribute('data-itemid'))!;
  await logLefts(page, '[data-createfab="pair"]');
  await press(page, a);
  await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
  await expect.poll(() => hullWidth(page)).toBe(PANEL_W);
  await page.waitForTimeout(400);
  const lefts = await stopLefts(page);
  for (const x of lefts) expect(Math.abs(x - Math.round(rest.x)), `the pair stays at its place (${lefts.join(' ')})`).toBeLessThanOrEqual(1);
  const h = await boxOf(hull(page));
  // r14-al1 (E48, L-78 mit N214-12): one „+“, no „Termin“ beside it
  await expect(page.locator(`${SCENE} [data-createfab="event"]`)).toHaveCount(0);
  for (const button of [fabTask(page)]) {
    const b = await boxOf(button);
    expect(b.x, 'the button lies beside the panel').toBeGreaterThanOrEqual(h.x + h.width);
    const free = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-createfab]'), { x: b.x + b.width / 2, y: b.y + b.height / 2 });
    expect(free, 'nothing lies over the button').toBe(true);
  }
  await page.keyboard.press('Escape'); // ends the title edit the press opened in the card (r14-et, N310, L-78)
  await page.waitForTimeout(150);
  const fb = await boxOf(fabTask(page));
  await page.touchscreen.tap(fb.x + fb.width / 2, fb.y + fb.height / 2);
  // r14-al1 (E48): the sheet „Neu“ with the chosen card's column; „Aufgabe“ creates beside it
  const sheet = page.getByRole('dialog', { name: 'Neu', exact: true });
  await expect(sheet).toBeVisible();
  const add = sheet.getByRole('button', { name: /^Aufgabe in .+, KW \d+ anlegen$/ });
  const ab = await boxOf(add);
  await page.touchscreen.tap(ab.x + ab.width / 2, ab.y + ab.height / 2);
  await expect(page).not.toHaveURL(new RegExp(`\\?item=${aId}$`));
  await expect(page).toHaveURL(/\?item=/);
  await expect(hull(page), 'the details stay open on the new item').toHaveAttribute('data-sidestate', 'open');
  await expect(page.locator(`${SCENE} [data-itemid][aria-label^="Neue Aufgabe,"]`)).toHaveCount(1);
}

test.describe('leiste-seite: Board links neben der Leiste (1024, iPad 820)', { tag: ['@board', '@details'] }, () => {
  test('r14-sl1: the panel stands at the left edge in the flow, the board beside it; another card switches it; Esc closes it to the left', { tag: ['@tablet', '@ipad'] }, async ({ page }) => {
    await besideCase(page);
  });

  test('r14-sl1: beside the board a card writes its own title (überholt: under the left overlay in the details)', { tag: ['@tablet', '@ipad'] }, async ({ page }) => {
    await titlePlaceCase(page);
  });

  // KL1-E5 beside the board: a side chosen with the panel open puts the hull on the other side at once – no glide across the view
  test('a side chosen in „Ansicht ▾“ with the panel open: the hull stands on the right at once, the board on its left – no frame of a panel across the view', { tag: '@tablet' }, async ({ page }) => {
    await gotoReady(page, '/');
    const vw = page.viewportSize()!.width;
    const a = await cardRightOfPanel(page, 0);
    await press(page, a);
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W);
    await page.keyboard.press('Escape'); // ends the title edit the press opened in the card
    await page.waitForTimeout(350);
    await logLefts(page, '[data-side="details"]');
    await viewButton(page).click();
    await sideRow(page, 'rechts').click();
    await page.waitForTimeout(500);
    const lefts = await stopLefts(page);
    for (const x of lefts) expect(x <= 1 || x >= vw - PANEL_W - 1, `no panel across the view (${lefts.join(' ')})`).toBe(true);
    await page.keyboard.press('Escape');
    await expect(viewMenu(page)).toHaveCount(0);
    await expect(hull(page)).toHaveAttribute('data-sideedge', 'right');
    await expect.poll(async () => Math.round((await boxOf(hull(page))).x)).toBe(vw - PANEL_W);
  });

  // the calendar's double tap reads the side at the moment of the tap (no subscription): switched in the app first – a block at the
  // right edge, where a right overlay would cover it, lies beside the left one and is written in the block (a stale „right“ would
  // write in the details); a block half under the left overlay, where the days allow one, in the details
  test('calendar on the left, switched in „Ansicht ▾“: a double press on a block at the right edge writes in the block, on a block half under the left overlay in the details', { tag: ['@tablet', '@ipad'] }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    const vw = page.viewportSize()!.width;
    await hit(viewButton(page));
    await hit(sideRow(page, 'links'));
    await expect(sideRow(page, 'links')).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(viewMenu(page)).toHaveCount(0);
    // the block furthest right among those wholly in [lo, hi] (r13-ab, L-78: since r13-gk5 the shared axis is wider and the first
    // block in the DOM order no longer reaches the right edge at 820 px – the case asks for the block at the right edge)
    const pick = (lo: number, hi: number) =>
      page.evaluate(
        ({ lo, hi }) => {
          let best: { id: string; at: { x: number; y: number }; left: number; right: number } | null = null;
          for (const el of document.querySelectorAll('[data-tabscene="active"] [data-calpage="current"] [data-itemid][data-calhover]')) {
            const r = el.getBoundingClientRect();
            if (r.left < lo || r.right > hi || r.top < 200 || r.bottom > innerHeight - 60 || r.height < 16) continue;
            const at = { x: r.left + r.width / 2, y: r.top + Math.min(12, r.height / 2) };
            const hitEl = document.elementFromPoint(at.x, at.y);
            if (hitEl && el.contains(hitEl) && (!best || r.right > best.right)) best = { id: el.getAttribute('data-itemid')!, at, left: r.left, right: r.right };
          }
          return best;
        },
        { lo, hi },
      );
    const doublePress = async (at: { x: number; y: number }) => {
      if (touchProject()) {
        await page.touchscreen.tap(at.x, at.y);
        await page.touchscreen.tap(at.x, at.y);
      } else await page.mouse.dblclick(at.x, at.y);
    };
    const openFor = async (id: string) => {
      const block = page.locator(CUR).locator(`[data-itemid="${id}"]`).first();
      if (touchProject()) {
        await block.tap();
        await page.locator(`${SCENE} [data-detailcard="${id}"]`).getByRole('button', { name: 'Details', exact: true }).tap();
      } else await openCalendarPanel(page, block);
      await expect(overlay(page)).toHaveAttribute('data-overlaystate', 'open');
      await expect(overlay(page)).toHaveAttribute('data-overlayedge', 'left');
      await expect(details(page)).toHaveAttribute('data-detailsitem', id);
      await page.waitForTimeout(400); // the overlay stands; OVERLAY_ARM_MS has passed
    };
    // a block whose right part lies where a right overlay would stand (right of vw − 320), wholly beside the left one
    const right = await pick(OVERLAY_W + 8, vw);
    expect(right, 'a block at the right edge').not.toBeNull();
    expect(right!.right, 'where a right overlay would cover it').toBeGreaterThan(vw - OVERLAY_W);
    await openFor(right!.id);
    await doublePress(right!.at);
    if (touchProject()) {
      // R14-GF6-G1/B1 (r14-gf6, titleWritePlace; L-78, Sammelrunde Los 1.0.1 R14-GF7-B5): at the touch a day that cannot give the
      // field 120 px (820 px with the left overlay: 98-px days) writes the title in the open panel's title – never over the day
      // before; the side read at the tap is checked with the mouse (1024) and by the half covered block below
      await expect(detailsTitleInput(page), 'a narrow day: the title is written in the details').toBeFocused();
      await expect(inlineInput(page)).toHaveCount(0);
    } else {
      await expect(inlineInput(page), 'the title is written in the block').toBeFocused();
      await expect(detailsTitleInput(page)).toHaveCount(0);
    }
    await page.keyboard.press('Escape');
    await expect(inlineInput(page)).toHaveCount(0);
    // a block half under the left overlay (its left edge under it, 24 px of it visible), where the day columns put one there
    const half = await page.evaluate((x0) => {
      for (const el of document.querySelectorAll('[data-tabscene="active"] [data-calpage="current"] [data-itemid][data-calhover]')) {
        const r = el.getBoundingClientRect();
        if (r.left >= x0 - 1 || r.right < x0 + 24 || r.top < 200 || r.bottom > innerHeight - 60 || r.height < 16) continue;
        const at = { x: (x0 + r.right) / 2, y: r.top + Math.min(12, r.height / 2) };
        const hitEl = document.elementFromPoint(at.x, at.y);
        if (hitEl && el.contains(hitEl)) return { id: el.getAttribute('data-itemid')!, at };
      }
      return null;
    }, OVERLAY_W);
    test.info().annotations.push({ type: 'half covered block', description: half ? half.id : 'none at this width (the day columns end at the overlay)' });
    if (half) {
      await doublePress(half.at);
      await expect(detailsTitleInput(page), 'the title of a half covered block is written in the details').toBeFocused();
      await expect(inlineInput(page)).toHaveCount(0);
    }
  });
});

test.describe('leiste-seite: Board links neben der Leiste, iPad quer (1180)', { tag: ['@board', '@details'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 } });
  test('r14-sl1: the panel stands at the left edge in the flow at 1180 × 820 touch as well', { tag: '@ipad' }, async ({ page }) => {
    await besideCase(page);
  });

  test('r14-sl1: 1180 × 820 touch – beside the board a card writes its own title', { tag: '@ipad' }, async ({ page }) => {
    await titlePlaceCase(page);
  });

  test('1180 × 820 touch: the „+“ pair stays at its place beside the left panel and creates beside the chosen card', { tag: '@ipad' }, async ({ page }) => {
    await fabCase(page);
  });
});

test.describe('leiste-seite: das Touch-„+“ neben der linken Leiste (iPad 820)', { tag: ['@board', '@details'] }, () => {
  test('iPad 820: the „+“ pair stays at its place beside the left panel, usable, and creates beside the chosen card', { tag: '@ipad' }, async ({ page }) => {
    await fabCase(page);
  });
});

test.describe('leiste-seite: Handy unberührt (390) @mobile', { tag: ['@handy', '@details', '@einstellungen'] }, () => {
  test('the details stay a route; the settings name the four rows with the hint „Wirkt ab 768 px Breite“', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.getByRole('button', { name: /, Interessen\/Projekte$/ }), { inset: { top: 150, bottom: 160 }, hitTest: false });
    const b = await boxOf(card);
    await page.touchscreen.tap(b.x + 30, b.y + b.height / 2);
    await expect(page).toHaveURL(/\/item\//);
    await expect(page.locator('[data-panel="details"]')).toBeVisible();
    await expect(page.locator('[data-side="details"]').filter({ visible: true }), 'no hull at the phone').toHaveCount(0);
    await expect(page.locator('[data-overlay="details"]'), 'no overlay at the phone').toHaveCount(0);
    await gotoReady(page, '/settings');
    for (const row of Object.values(ROWS)) {
      await expect(page.getByText(row, { exact: true })).toBeVisible();
      await expect(settingsSegment(page, row, 'Links')).toHaveCount(1);
    }
    await expect(page.getByText('Wirkt ab 768 px Breite', { exact: true })).toHaveCount(Object.keys(ROWS).length);
    // the menu „Ansicht“, where the phone shows it, has no group „Details“
    await gotoReady(page, '/');
    if ((await viewButton(page).count()) > 0) {
      await viewButton(page).tap();
      await expect(viewMenu(page).getByRole('menuitemradio', { name: /^Details / })).toHaveCount(0);
    }
  });
});
