// r13-g6 (N083 V389; N095 V408
//): the calendar's element panel stands on the right as the board's does since r13-g5 – from the left
// tray | grid | details (G6-E1). In flow from 1328 px the hull stands after the calendar, flush with the window's right edge; the
// grid gives its room from the right, its left edge and the tray bar stay (where the bar keeps its place: hour grid at 1440,
// band axis at 1920); as an overlay at 768–1327 px the panel stands at the right edge, slides in from there and waits beyond it
// when closed, rounded towards the calendar, its edge line on its left. A tap beside the overlay closes it and acts at its target.
// Overturns Robin's earlier (N037, V060) for the calendar's element panel; the tray stays left (V408).
// Rest of the package: in every frame of the glide the grid's left edge stands and its right edge never lies under the hull; a
// block held at the grid's right edge beside the open hull turns the page (Rand-Verweilen, requirement 3); opening and closing
// render each part as often as before (render probe with a counter-case).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, installRenderCounter, onScreen, readRenderCount, startRenderCount, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const hull = (page: Page): Locator => page.locator(`${SCENE} [data-side="details"]`);
const details = (page: Page): Locator => page.locator(`${SCENE} [data-panel="details"]`);
const overlay = (page: Page): Locator => page.locator(`${SCENE} [data-overlay="details"]`);
const trayBar = (page: Page): Locator => page.locator(`${SCENE} [data-calside]`);
const card = (page: Page): Locator => page.locator(`${SCENE} [data-detailcard]`);
/** The title field of a block while it is written there (r13-k1: a sheet over the block). */
const inlineInput = (page: Page): Locator => page.getByRole('textbox', { name: 'Titel bearbeiten' });
const hullWidth = async (page: Page): Promise<number> => Math.round((await boxOf(hull(page))).width);

/** r14-sl1 (E17): the in-flow panel's narrow stage – 384 up to 1679 px, 432 from 1680 (überholt: 24 % of the window, 320–520). */
const panelWidth = (vw: number): number => (vw >= 1680 ? 432 : 384);
/** r14-sl1 (E17): the overlay up to 1327 px – the narrow stage, 384 (überholt: 320). */
const OVERLAY_W = 384;
/** Width of the open tray bar: 17 % of the window, 248–320 px (sidebarWidthFor). */
const trayWidth = (vw: number): number => Math.round(Math.min(320, Math.max(248, vw * 0.17)));
/**
 * Renders while the calendar's panel opens and closes (render probe; window from the key I resp. Esc to 400 ms after the glide,
 * about 40 frames), the most measured before at the test build with the panel on the left (3 runs each way): CalendarScreen 4,
 * Calendar 15 (open 12–15, close 13–14), the day bodies 21 = 7 days × 3 mounted pages, each once for its new column width
 * (closing before: 32–36). After: CalendarScreen 4, Calendar 12–13 / 9–10, bodies 21 / 21.
 * R13-KD3-B5 (Nacharbeit Los M): Calendar had grown to 12–19 – a render per frame of the glide that only bailed out (the scrollbar's
 * ResizeObserver and the body's onLayout asked for an unchanged value while a deferred render was pending). Since then 4 each way
 * (target width, width after the paint, the deferred width, the neighbour pages' width); the bound 8 leaves room for load and
 * still fails on anything per frame (a glide is about 20 frames).
 */
const RENDERS = { CalendarScreen: 4, Calendar: 8, Body: 21 };

const touchProject = (): boolean => !!test.info().project.use.hasTouch;

/** A plain press as the project's pointer does it: a tap on touch, a click with the mouse – at the target's centre. */
async function press(page: Page, target: Locator): Promise<void> {
  const b = await boxOf(target);
  const at = { x: b.x + b.width / 2, y: b.y + Math.min(14, b.height / 2) };
  if (touchProject()) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
}

/** The calendar with the hour grid (the tray bar keeps its place beside the details at 1440). */
async function showHours(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Stunden anzeigen' }).first().click();
  await expect(page.getByText('10:00', { exact: true }).first()).toBeVisible();
  await page.waitForTimeout(500);
}

/**
 * A block of the visible page, fully in view, left of the future panel on the right (it stays visible beside it): first one of the
 * hour grid; where the grid has none, one of the all-day row (r13-kf2: the hour view's range items stand there, no longer in the
 * grid – the seed's week has fewer grid blocks left of the panel).
 */
async function blockLeftOfPanel(page: Page, panelW: number, skip: string[] = []): Promise<Locator> {
  const not = skip.map((id) => `:not([data-itemid="${id}"])`).join('');
  const blocks = page.locator(CUR).locator(`[data-itemid][data-calhover]${not}`);
  for (let i = 0; ; i++) {
    try {
      return await onScreen(blocks, { inset: { top: 200, bottom: 40, right: panelW + 24 } });
    } catch (e) {
      if (i >= 6) return onScreen(blocks, { inset: { top: 150, bottom: 40, right: panelW + 24 } }).catch(() => Promise.reject(e));
      // the hour grid may show none at its first hours: scroll the day body down
      await page.locator(CUR).last().evaluate((el) => {
        for (let n: HTMLElement | null = el as HTMLElement; n; n = n.parentElement) {
          if (/(auto|scroll)/.test(getComputedStyle(n).overflowY)) {
            n.scrollTop += 240;
            return;
          }
        }
      });
      await page.waitForTimeout(300);
    }
  }
}

/**
 * r13-u2 (U-E7): a press on a block shows its detail card; the panel opens from there – „Details“ in the card (touch) or the key I
 * (mouse; both ways lead to the same panel).
 */
async function openPanel(page: Page, block: Locator): Promise<void> {
  await press(page, block);
  await expect(card(page)).toHaveCount(1);
  if (touchProject()) await card(page).getByRole('button', { name: 'Details', exact: true }).tap();
  else {
    // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
  }
}

/** x of the grid's left and right edge (first and last day column of the visible page), the tray bar and the hull. */
async function calendarEdges(page: Page) {
  return page.evaluate(() => {
    const sc = document.querySelector('[data-tabscene="active"]');
    const pages = sc ? [...sc.querySelectorAll('[data-calpage="current"]')] : [];
    const cur = pages[pages.length - 1];
    const first = cur?.children[0]?.getBoundingClientRect();
    const last = cur?.children[cur.children.length - 1]?.getBoundingClientRect();
    const bar = sc?.querySelector('[data-calside]')?.getBoundingClientRect();
    const h = sc?.querySelector('[data-side="details"]')?.getBoundingClientRect();
    return { gridLeft: first?.left ?? NaN, gridRight: last?.right ?? NaN, barLeft: bar?.left ?? NaN, barWidth: bar?.width ?? 0, hullLeft: h?.left ?? NaN, hullRight: h?.right ?? NaN };
  });
}

interface GlideFrame {
  gl: number;
  gr: number;
  bw: number;
  hl: number;
  hr: number;
  dr: number;
}

/** Per frame from now: the grid's left and right edge, the tray bar's width, the hull's edges and the details' right edge. */
async function startGlideLog(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __g6: { on: boolean; f: GlideFrame[] } };
    w.__g6 = { on: true, f: [] };
    const tick = () => {
      if (!w.__g6.on) return;
      const sc = document.querySelector('[data-tabscene="active"]');
      const pages = sc ? [...sc.querySelectorAll('[data-calpage="current"]')] : [];
      const cur = pages[pages.length - 1];
      const first = cur?.children[0]?.getBoundingClientRect();
      const last = cur?.children[cur.children.length - 1]?.getBoundingClientRect();
      const bar = sc?.querySelector('[data-calside]')?.getBoundingClientRect();
      const h = sc?.querySelector('[data-side="details"]')?.getBoundingClientRect();
      const d = sc?.querySelector('[data-panel="details"]')?.getBoundingClientRect();
      w.__g6.f.push({ gl: first ? first.left : -1, gr: last ? last.right : -1, bw: bar ? bar.width : -1, hl: h ? h.left : -1, hr: h ? h.right : -1, dr: d ? d.right : -1 });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function stopGlideLog(page: Page): Promise<GlideFrame[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __g6: { on: boolean; f: GlideFrame[] } };
    w.__g6.on = false;
    return w.__g6.f;
  });
}

/**
 * G6-E1 in every frame of a glide: the hull's right edge and the details' right edge stay at the window edge, the grid's left edge
 * and the tray bar stand, and the grid's right edge never lies under the hull (the grid gives its room from the right).
 */
function checkGlide(name: string, frames: GlideFrame[], vw: number, rest: { gl: number; bw: number }, panelW: number): void {
  const trace = frames.map((f) => `${Math.round(f.gl)}|${Math.round(f.gr)}|${Math.round(f.hl)}`).join(' ');
  const gliding = frames.filter((f) => f.hl > vw - panelW + 0.5 && f.hl < vw - 0.5);
  expect(gliding.length, `${name}: intermediate widths – the hull glides (${trace})`).toBeGreaterThan(1);
  for (const f of frames) {
    if (f.hr >= 0) expect(Math.abs(f.hr - vw), `${name}: the hull’s right edge stays at the window edge`).toBeLessThanOrEqual(1);
    if (f.dr >= 0) expect(Math.abs(f.dr - vw), `${name}: the details stand still at the window edge`).toBeLessThanOrEqual(1);
    expect(Math.abs(f.gl - rest.gl), `${name}: the grid’s left edge stands (${trace})`).toBeLessThanOrEqual(1);
    expect(Math.abs(f.bw - rest.bw), `${name}: the tray bar keeps its width`).toBeLessThanOrEqual(1);
    if (f.hl >= 0 && f.gr >= 0) expect(f.gr, `${name}: the grid’s right edge never under the hull (${trace})`).toBeLessThanOrEqual(f.hl + 1);
  }
}

// ── In flow (1440 hour grid; 1920 band axis): tray | grid | details ──

// r13-gk5 (N195 „einheitlich“, K3): from 768 px one axis for both views (the ranges' names, at least 96 px) – at 1440 the
// hour grid beside the details no longer leaves 110 px a day with the bar (it goes into the head as in Zeitbereiche). The window
// where the bar stays beside the details in the flow is 1920 (1920 − 461 − 320 − 99 − 1 = 1039 px, 148 a day): the same checks
// there. Überholt durch N195 (the 56-px hour axis).
test.describe('r13-g6: Element-Leiste rechts im Kalender – in flow, the tray bar stays (1920, hour grid) @desktop', { tag: ['@kalender', '@details'] }, () => {
  test.use({ viewport: { width: 1920, height: 1080 } });
  test('tray bar | grid | details: the hull after the calendar, flush right; the grid’s left edge and the tray bar stay; switching keeps it open; Esc closes to the right', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    const vw = page.viewportSize()!.width;
    const panelW = panelWidth(vw);
    await expect(trayBar(page)).toHaveAttribute('data-calside', 'open');
    const before = await calendarEdges(page);
    expect(Math.abs(before.barLeft), 'the tray bar at the left window edge').toBeLessThanOrEqual(1);
    expect(Math.round(before.barWidth)).toBe(trayWidth(vw));

    const a = await blockLeftOfPanel(page, panelW);
    const aId = (await a.getAttribute('data-itemid'))!;
    await openPanel(page, a);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    await expect(hull(page)).toHaveAttribute('data-sideedge', 'right');
    await expect.poll(() => hullWidth(page)).toBe(panelW);
    await page.waitForTimeout(300);
    const open = await calendarEdges(page);
    expect(Math.abs(open.hullRight - vw), 'hull flush with the right window edge').toBeLessThanOrEqual(1);
    const p = await boxOf(details(page));
    expect(Math.abs(p.x - (vw - panelW)), 'details at the hull’s left edge').toBeLessThanOrEqual(1);
    expect(Math.abs(p.x + p.width - vw), 'details flush right').toBeLessThanOrEqual(1);
    // G5-E2: the edge line towards the calendar (on the panel's left), none at the window edge
    const borders = await details(page).evaluate((el) => {
      const s = getComputedStyle(el);
      return { left: s.borderLeftWidth, right: s.borderRightWidth };
    });
    expect(borders).toEqual({ left: '1px', right: '0px' });
    // G6-E1: the tray bar stays open at the left edge, the grid's left edge stands, the grid ends where the hull begins
    await expect(trayBar(page)).toHaveAttribute('data-calside', 'open');
    expect(Math.abs(open.barLeft), 'the tray bar stays at the left edge').toBeLessThanOrEqual(1);
    expect(Math.round(open.barWidth), 'the tray bar keeps its width').toBe(trayWidth(vw));
    expect(Math.abs(open.gridLeft - before.gridLeft), 'the grid’s left edge').toBeLessThanOrEqual(1);
    expect(open.gridRight, 'the grid ends at the hull').toBeLessThanOrEqual(open.hullLeft + 1);
    expect(open.gridLeft, 'the grid right of the tray bar').toBeGreaterThanOrEqual(open.barLeft + open.barWidth - 1);
    // G5-E6: the DOM (and so the Tab order) runs tray → grid → details
    const order = await page.evaluate(() => {
      const sc = document.querySelector('[data-tabscene="active"]')!;
      const bar = sc.querySelector('[data-calside]')!;
      const pages = [...sc.querySelectorAll('[data-calpage="current"]')];
      const grid = pages[pages.length - 1];
      const h = sc.querySelector('[data-side="details"]')!;
      return { barBeforeGrid: !!(bar.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING), gridBeforeHull: !!(grid.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING) };
    });
    expect(order).toEqual({ barBeforeGrid: true, gridBeforeHull: true });

    // switching to another block keeps the panel open at its width
    const b = await blockLeftOfPanel(page, panelW, [aId]);
    const bId = (await b.getAttribute('data-itemid'))!;
    await press(page, b);
    await expect(details(page)).toHaveAttribute('data-detailsitem', bId);
    expect(await hullWidth(page), 'no glide shut while switching').toBe(panelW);

    // r13-kd3 (V429): the click opened the title in the block as on the board – the first Esc ends it, the second closes (BM-02)
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
    await expect.poll(() => hullWidth(page)).toBe(0);
    await page.waitForTimeout(300);
    const closed = await calendarEdges(page);
    expect(Math.abs(closed.gridLeft - before.gridLeft), 'the grid’s left edge after closing').toBeLessThanOrEqual(1);
    expect(Math.abs(closed.gridRight - before.gridRight), 'the grid’s right edge back at the window edge').toBeLessThanOrEqual(1);
  });

  test('every frame of the glide: the grid’s left edge and the tray bar stand, its right edge never under the hull; the hull grows from the right edge with its content still', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    const vw = page.viewportSize()!.width;
    const panelW = panelWidth(vw);
    const rest = await calendarEdges(page);
    const a = await blockLeftOfPanel(page, panelW);
    await press(page, a);
    await expect(card(page)).toHaveCount(1);
    // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item
    await page.keyboard.press('Escape');
    await startGlideLog(page);
    await page.keyboard.press('i');
    await expect.poll(() => hullWidth(page)).toBe(panelW);
    await page.waitForTimeout(150);
    checkGlide('opening', await stopGlideLog(page), vw, { gl: rest.gridLeft, bw: rest.barWidth }, panelW);
    await startGlideLog(page);
    await page.keyboard.press('Escape');
    await expect.poll(() => hullWidth(page)).toBe(0);
    await page.waitForTimeout(150);
    checkGlide('closing', await stopGlideLog(page), vw, { gl: rest.gridLeft, bw: rest.barWidth }, panelW);
  });

  // Requirement 3: Rand-Verweilen beside the open hull – the zone lies at the grid's right edge (where the hull begins), not at the
  // window's edge; a block held there turns the page, the panel stays, the drop lands in the new week
  test('a block held at the grid’s right edge beside the open hull turns to the next week; the panel stays; the drop lands there', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await showHours(page);
    const vw = page.viewportSize()!.width;
    const panelW = panelWidth(vw);
    const a = await blockLeftOfPanel(page, panelW);
    const aId = (await a.getAttribute('data-itemid'))!;
    await openPanel(page, a);
    await expect.poll(() => hullWidth(page)).toBe(panelW);
    await page.waitForTimeout(300);
    const edges = await calendarEdges(page);
    const mondayBefore = await page.locator(CUR).first().locator('[aria-label^="Mo "]').getAttribute('aria-label');
    const b = await boxOf(page.locator(CUR).locator(`[data-itemid="${aId}"]`).first());
    const from = { x: b.x + b.width / 2, y: b.y + Math.min(12, b.height / 2) };
    const to = { x: edges.gridRight - 8, y: from.y };
    expect(to.x, 'the zone lies left of the hull').toBeLessThan(edges.hullLeft);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 15; i++) {
      await page.mouse.move(from.x + ((to.x - from.x) * i) / 15, from.y + ((to.y - from.y) * i) / 15);
      await page.waitForTimeout(16);
    }
    // hold until the page has turned (checked per frame), then leave the zone at once
    await page.waitForFunction(
      ({ cur, monday }) => {
        const el = document.querySelector(`${cur} [aria-label^="Mo "]`);
        return !!el && el.getAttribute('aria-label') !== monday;
      },
      { cur: CUR, monday: mondayBefore },
      { polling: 'raf', timeout: 4000 },
    );
    const mid = { x: (edges.gridLeft + edges.gridRight) / 2, y: from.y };
    for (let i = 1; i <= 10; i++) {
      await page.mouse.move(to.x + ((mid.x - to.x) * i) / 10, from.y);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(300);
    await page.mouse.up();
    const mondayAfter = await page.locator(CUR).first().locator('[aria-label^="Mo "]').getAttribute('aria-label');
    expect(mondayAfter, 'a later week is shown').not.toBe(mondayBefore);
    await expect(page.locator(CUR).locator(`[data-itemid="${aId}"]`).first(), 'the block landed in the shown week').toBeVisible();
    await expect(hull(page), 'the panel stays open').toHaveAttribute('data-sidestate', 'open');
    await page.keyboard.press('Control+z');
  });

  // Render probe (Abnahme): opening and closing render the calendar's parts as often as before – none per frame; the counter-case
  // is the panel itself (> 0 in the same window)
  test('render probe: opening and closing render the calendar as often as before (none per frame); counter-case: the panel', async ({ page }) => {
    await installRenderCounter(page, ['CalendarScreen', 'Calendar', 'DetailsSide', 'Body']);
    await gotoReady(page, '/calendar');
    await showHours(page);
    const panelW = panelWidth(page.viewportSize()!.width);
    const a = await blockLeftOfPanel(page, panelW);
    await press(page, a);
    await expect(card(page)).toHaveCount(1);
    // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item; the
    // window starts once the block has the focus back (the title's end renders the block and its card, not the calendar)
    await page.keyboard.press('Escape');
    await expect(a).toBeFocused();
    await page.waitForTimeout(300);
    await startRenderCount(page);
    await page.keyboard.press('i');
    await expect.poll(() => hullWidth(page)).toBe(panelW);
    await page.waitForTimeout(400);
    const open = await readRenderCount(page);
    expect(open.DetailsSide, `counter-case: the panel renders while it opens ${JSON.stringify(open)}`).toBeGreaterThan(0);
    expect(open.CalendarScreen, `CalendarScreen while opening ${JSON.stringify(open)}`).toBeLessThanOrEqual(RENDERS.CalendarScreen);
    expect(open.Calendar, `Calendar while opening ${JSON.stringify(open)}`).toBeLessThanOrEqual(RENDERS.Calendar);
    await startRenderCount(page);
    await page.keyboard.press('Escape');
    await expect.poll(() => hullWidth(page)).toBe(0);
    await page.waitForTimeout(400);
    const close = await readRenderCount(page);
    expect(close.DetailsSide, `counter-case: the panel renders while it closes ${JSON.stringify(close)}`).toBeGreaterThan(0);
    expect(close.CalendarScreen, `CalendarScreen while closing ${JSON.stringify(close)}`).toBeLessThanOrEqual(RENDERS.CalendarScreen);
    expect(close.Calendar, `Calendar while closing ${JSON.stringify(close)}`).toBeLessThanOrEqual(RENDERS.Calendar);
    // a day body renders for its new column width once (seven days, three mounted pages), never per frame
    expect(open.Body, `day bodies while opening ${JSON.stringify(open)}`).toBeLessThanOrEqual(RENDERS.Body);
    expect(close.Body, `day bodies while closing ${JSON.stringify(close)}`).toBeLessThanOrEqual(RENDERS.Body);
  });
});

test.describe('r13-g6: Ablage und Details zugleich offen (1920 × 1080, band axis) @desktop', { tag: ['@kalender', '@details'] }, () => {
  test.use({ viewport: { width: 1920, height: 1080 } });
  test('both open: the tray bar at the left edge, the grid between, the details at the right edge; the grid’s left edge stays', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const vw = 1920;
    const panelW = panelWidth(vw);
    await expect(trayBar(page)).toHaveAttribute('data-calside', 'open');
    const before = await calendarEdges(page);
    await openPanel(page, await blockLeftOfPanel(page, panelW));
    await expect.poll(() => hullWidth(page)).toBe(panelW);
    await page.waitForTimeout(300);
    const open = await calendarEdges(page);
    await expect(trayBar(page)).toHaveAttribute('data-calside', 'open');
    expect(Math.abs(open.barLeft), 'tray bar at the left edge').toBeLessThanOrEqual(1);
    expect(open.gridLeft, 'grid right of the tray bar').toBeGreaterThanOrEqual(open.barLeft + open.barWidth - 1);
    expect(open.gridRight, 'grid left of the details').toBeLessThanOrEqual(open.hullLeft + 1);
    expect(Math.abs(open.hullRight - vw), 'details flush right').toBeLessThanOrEqual(1);
    expect(Math.abs(open.gridLeft - before.gridLeft), 'the grid’s left edge').toBeLessThanOrEqual(1);
  });
});

// K06 (core/layout/calendarSidebar): where the bar would leave under 110 px per day beside the details it glides shut in the same
// frames as the hull opens and the tray stands as the button at the front of the calendar's head (left). r14-ka2 (E15 with the
// strip of E12, L-78): at 1440 the bar keeps 115 px a day now and stays – the case runs at 1366 × 900 (107.6 px). Überholt:
// „1440, band axis (160 px): 98 px per day“
test.describe('r13-g6: no room for the bar beside the details (1366) @desktop', { tag: ['@kalender', '@details'] }, () => {
  test.use({ viewport: { width: 1366, height: 900 } });
  test('the tray goes to the button at the left of the calendar’s head, the details stand at the right edge, the grid between', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const vw = page.viewportSize()!.width;
    const panelW = panelWidth(vw);
    await expect(trayBar(page)).toHaveAttribute('data-calside', 'open');
    await openPanel(page, await blockLeftOfPanel(page, panelW));
    await expect.poll(() => hullWidth(page)).toBe(panelW);
    await expect(trayBar(page)).toHaveAttribute('data-calside', 'closed');
    // r13-gk5: the handle names its count („Ablage ausklappen · 4 offen“)
    const head = page.getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ });
    await expect(head).toBeVisible();
    await page.waitForTimeout(300);
    const btn = await boxOf(head);
    const open = await calendarEdges(page);
    expect(btn.x, 'the tray button at the front of the head, on the left').toBeLessThan(40);
    expect(open.gridRight, 'the grid ends at the hull').toBeLessThanOrEqual(open.hullLeft + 1);
    expect(Math.abs(open.hullRight - vw), 'details flush right').toBeLessThanOrEqual(1);
  });
});

// ── Overlay (1024 mouse; iPad 820 and 1180 touch) ──

/** Overlay range (768–1327): the panel at the right edge, sliding in from there and waiting beyond it when closed. */
async function overlayCase(page: Page): Promise<void> {
  await gotoReady(page, '/calendar');
  const vw = page.viewportSize()!.width;
  const before = await calendarEdges(page);
  const a = await blockLeftOfPanel(page, OVERLAY_W);
  const aId = (await a.getAttribute('data-itemid'))!;
  await openPanel(page, a);
  await expect(overlay(page)).toHaveAttribute('data-overlaystate', 'open');
  await expect(overlay(page)).toHaveAttribute('data-overlayedge', 'right');
  await expect(hull(page), 'no in-flow hull in the overlay range').toHaveCount(0);
  await expect.poll(async () => Math.round((await boxOf(overlay(page))).x)).toBe(vw - OVERLAY_W);
  const o = await boxOf(overlay(page));
  expect(Math.abs(o.x + o.width - vw), 'overlay flush with the right window edge').toBeLessThanOrEqual(1);
  // rounded towards the calendar (left), square at the window edge; the details' edge line on their left
  const look = await overlay(page).evaluate((el) => {
    const s = getComputedStyle(el);
    const d = el.querySelector('[data-panel="details"]');
    const ds = d ? getComputedStyle(d) : null;
    return { tl: parseFloat(s.borderTopLeftRadius), tr: parseFloat(s.borderTopRightRadius), dl: ds?.borderLeftWidth, dr: ds?.borderRightWidth };
  });
  expect(look.tl, 'rounded towards the calendar').toBeGreaterThan(0);
  expect(look.tr, 'square at the window edge').toBe(0);
  expect({ left: look.dl, right: look.dr }).toEqual({ left: '1px', right: '0px' });
  // the calendar does not move under the overlay
  const open = await calendarEdges(page);
  expect(Math.abs(open.gridLeft - before.gridLeft), 'the grid’s left edge').toBeLessThanOrEqual(1);
  expect(Math.abs(open.gridRight - before.gridRight), 'the grid’s right edge').toBeLessThanOrEqual(1);

  // a tap on another block beside the overlay acts at its target: it is chosen, the overlay stays and shows it
  await page.waitForTimeout(350); // OVERLAY_ARM_MS: the opening gesture's rest has passed
  const b = await blockLeftOfPanel(page, OVERLAY_W, [aId]);
  const bId = (await b.getAttribute('data-itemid'))!;
  await press(page, b);
  await expect(page).toHaveURL(new RegExp(`\\?item=${bId}$`));
  await expect(overlay(page)).toHaveAttribute('data-overlaystate', 'open');
  await expect(details(page)).toHaveAttribute('data-detailsitem', bId);

  // a tap on free space (the all-day row's axis cell, left) closes it – it slides out to the right and waits beyond the window
  // edge until it unmounts; it never shows on the left
  await page.waitForTimeout(350);
  await page.evaluate(() => {
    const w = window as unknown as { __g6o: { on: boolean; f: number[] } };
    w.__g6o = { on: true, f: [] };
    const tick = () => {
      if (!w.__g6o.on) return;
      const el = document.querySelector('[data-tabscene="active"] [data-overlay="details"]');
      if (el) w.__g6o.f.push(el.getBoundingClientRect().left);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const free = await page.evaluate(() => {
    // the all-day row's axis cell: its label only, no control (the second current page is the all-day row's)
    const pages = [...document.querySelectorAll('[data-tabscene="active"] [data-calpage="current"]')];
    const row = pages[1].getBoundingClientRect();
    return { x: row.left - 24, y: row.top + Math.min(20, row.height / 2) };
  });
  if (touchProject()) await page.touchscreen.tap(free.x, free.y);
  else await page.mouse.click(free.x, free.y);
  await expect(overlay(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/item=/);
  const lefts = await page.evaluate(() => {
    const w = window as unknown as { __g6o: { on: boolean; f: number[] } };
    w.__g6o.on = false;
    return w.__g6o.f;
  });
  expect(lefts.length, 'frames of the slide-out').toBeGreaterThan(1);
  expect(Math.min(...lefts), 'never left of its open place').toBeGreaterThanOrEqual(vw - OVERLAY_W - 1);
  expect(Math.max(...lefts), 'closed: fully beyond the right edge').toBeGreaterThanOrEqual(vw - 1);
}

/** A double press as the project's pointer does it at `at`: two taps on touch, a double click with the mouse. */
async function doublePress(page: Page, at: { x: number; y: number }): Promise<void> {
  if (touchProject()) {
    await page.touchscreen.tap(at.x, at.y);
    await page.touchscreen.tap(at.x, at.y);
  } else await page.mouse.dblclick(at.x, at.y);
}

/**
 * G6-E2: with the overlay open, a double press on a block it covers in part (its right edge right of the overlay's left edge; the
 * covered days cannot be reached at all) writes the title in the details' title, as on the board (G5-E4); a block beside the
 * overlay is written in the block, as before.
 */
/** A block of the visible page whose right edge lies under the overlay (its left edge at `x0`) while 24 px of it stay visible. */
function halfCovered(page: Page, x0: number): Promise<{ id: string; at: { x: number; y: number } } | null> {
  return page.evaluate((edge) => {
    for (const el of document.querySelectorAll('[data-tabscene="active"] [data-calpage="current"] [data-itemid][data-calhover]')) {
      const r = el.getBoundingClientRect();
      if (r.left > edge - 24 || r.right <= edge + 1 || r.top < 200 || r.bottom > innerHeight - 40 || r.height < 16) continue;
      const at = { x: (r.left + Math.min(r.right, edge)) / 2, y: r.top + Math.min(12, r.height / 2) };
      const hit = document.elementFromPoint(at.x, at.y);
      if (hit && el.contains(hit)) return { id: el.getAttribute('data-itemid')!, at };
    }
    return null;
  }, x0);
}

async function titlePlaceCase(page: Page): Promise<void> {
  await gotoReady(page, '/calendar');
  const vw = page.viewportSize()!.width;
  const inner = vw - OVERLAY_W;
  let half = await halfCovered(page, inner);
  // r14-ka1 (E12; L-78, R14-KA1-B2): with the strip of 44 px the touch's week days are 110 px at 820 and 157 at 1180 – the overlay's
  // edge falls 14 px into Friday at 820 and on the line between Friday and Saturday at 1180, so no block of the week lies half
  // under it. The 3 days (258 and 378 px a day) put the edge into the middle day; the block beside is read in the week again below
  const threeDays = !half && touchProject();
  if (threeDays) {
    await press(page, page.locator(SCENE).getByRole('button', { name: '3 Tage', exact: true }));
    await expect(page.locator(`${CUR}`).first().locator(':scope > *')).toHaveCount(3);
    await page.waitForTimeout(400);
    half = await halfCovered(page, inner);
  }
  expect(half, 'a block half under the future overlay').not.toBeNull();
  const block = page.locator(CUR).locator(`[data-itemid="${half!.id}"]`).first();
  await openPanel(page, block);
  await expect(overlay(page)).toHaveAttribute('data-overlaystate', 'open');
  await expect(details(page)).toHaveAttribute('data-detailsitem', half!.id);
  await page.waitForTimeout(600); // the overlay stands; OVERLAY_ARM_MS has passed; the grid has moved
  // r14-ka2 (E16, L-78): the selected block no longer stays half under the overlay – the grid moves by whole days until its day
  // stands beside the panel, so its title is never hidden there. Überholt (G6-E2 for the SELECTED block): „a double press on the
  // half covered block writes its title in the details“ – the rule stays for the block beside it, checked below
  const o = await boxOf(overlay(page));
  const moved = await boxOf(block);
  expect(moved.x + moved.width, 'the selected block stands wholly beside the overlay (E16)').toBeLessThanOrEqual(o.x + 0.5);
  await expect(overlay(page)).toHaveAttribute('data-overlaystate', 'open');
  if (threeDays) {
    // the overlay shut first (it lies over the head's „Woche“ at 820). L-78 with r14-gl4 (GPV3; R14-REL10-T): opening the details
    // moved the block's open title into theirs – the first Esc belongs to that field (D18: it ends the draft, the overlay stays),
    // the second shuts the overlay
    await page.keyboard.press('Escape');
    await expect(overlay(page), 'the first Esc ends the title, the overlay stays').toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(overlay(page)).toHaveCount(0);
    await press(page, page.locator(SCENE).getByRole('button', { name: 'Woche', exact: true }));
    await expect(page.locator(`${CUR}`).first().locator(':scope > *')).toHaveCount(7);
    await page.waitForTimeout(400);
  }

  // a block beside the overlay: written in the block – R14-GF6-G1 (N214-5 „im Vortag“): at the touch the week's day there
  // (820 upright 99 px, 1180 across 150 px with the grip column) cannot give the field 120 px, so the open panel's title writes
  // instead (titleWritePlace 'panel'; before: a sheet over the neighbouring days, L-78); with the mouse in the block as before
  const touch = !!test.info().project.use.hasTouch;
  const beside = await blockLeftOfPanel(page, OVERLAY_W + 8, [half!.id]);
  const besideId = (await beside.getAttribute('data-itemid'))!;
  // r14-ka1: after the 3 days the overlay was shut – it opens again on the block beside
  if (threeDays) await openPanel(page, beside);
  else await press(page, beside);
  await expect(details(page)).toHaveAttribute('data-detailsitem', besideId);
  await page.waitForTimeout(600);
  // r14-ka2 (E16): the grid follows the selected day – the block is read where it stands now
  const now = await boxOf(beside);
  await doublePress(page, { x: now.x + now.width / 2, y: now.y + Math.min(12, now.height / 2) });
  if (touch) {
    await expect(page.locator('[data-panel="details"] textarea[aria-label="Titel"]'), 'the narrow day: the title is written in the details').toBeFocused();
    await expect(inlineInput(page), 'no sheet over the neighbouring days').toHaveCount(0);
    return;
  }
  await expect(inlineInput(page), 'the title is written in the block').toBeFocused();
  await expect(page.locator('[data-panel="details"] textarea[aria-label="Titel"]')).toHaveCount(0);
}

test.describe('r13-g6: a block under the overlay is written in the details (G6-E2)', { tag: ['@kalender', '@details'] }, () => {
  test('1024 and iPad 820: a half covered block in the details’ title, a block beside the overlay in the block', { tag: ['@tablet', '@ipad'] }, async ({ page }) => {
    await titlePlaceCase(page);
  });
});

test.describe('r13-g6: a block under the overlay, iPad quer (1180)', { tag: ['@kalender', '@details'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 } });
  test('1180 × 820 touch: a half covered block in the details’ title, a block beside the overlay in the block', { tag: '@ipad' }, async ({ page }) => {
    await titlePlaceCase(page);
  });
});

test.describe('r13-g6: Element-Leiste rechts im Kalender – Overlay (1024, iPad 820)', { tag: ['@kalender', '@details'] }, () => {
  test('the overlay stands at the right edge, rounded towards the calendar; a tap beside acts at its target and closes; closed it waits beyond the right edge', { tag: ['@tablet', '@ipad'] }, async ({ page }) => {
    await overlayCase(page);
  });
});

test.describe('r13-g6: Element-Leiste rechts im Kalender – Overlay iPad quer (1180)', { tag: ['@kalender', '@details'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 } });
  test('the overlay stands at the right edge at 1180 × 820 touch as well', { tag: '@ipad' }, async ({ page }) => {
    await overlayCase(page);
  });
});
