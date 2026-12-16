// r12s/p11 (N025):
// the board shows every column and scrolls sideways when they do not fit at their least width. Anlauf – the riskiest piece:
// one scroll area for both axes, the heads its sticky top strip, the KW column and the corner a sticky frozen pane (no column
// hidden for lack of space; heads and lanes together in every painted frame; no render while scrolling sideways), and a drag that
// hits in world coordinates while the board moves sideways under the ghost (after scrolling by hand and by the edge band).
// Eight columns is the most the prototype allows (MAX_COLUMNS, Plan §13 decision 5) – the order's is
// tested as its strongest possible case: eight columns at 1440, with and without the details, a drag onto the eighth.
// Rest of the package (after the early review): the touch swipe on the free surface and the heads (P11-B1, touch 1024 and iPad
// portrait 820), readable columns while scrolling and a whole checkbox ring (P11-B3), the first „+“ and the legend beside the
// frozen pane (P11-B4, B5), the keyboard drag and the selection brought into view sideways, the shadows at both edges, a head
// dragged against the edge in the edit mode, and the classic scroll bars of Windows Chrome (P11-B7).
// Nachbesserung after Prüfung 1: the overflowing columns are whole columns in the visible width (decision 4 (c), P11-B10: at 1440
// seven of 179 px, not eight of 168 – no column cut at the right edge), and at the touch a swipe on a card or its checkbox scrolls
// sideways too (decision 4 (b), P11-B11) – the hold still lifts, the checkbox does not toggle.

import { chromium, type Page } from '@playwright/test';

import { spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, expect, fixClock, freezeDevServer, gotoReady, installRenderCounter, readRenderCount, startRenderCount, test, type Point, timingBound, TIMING_TWINS } from './fixtures';
import { boardBesidePanel, boardPanelRight } from './leisteSeite';

const SCENE = '[data-tabscene="active"]';
/** Eight columns (seed.ts: Interessen/Projekte … Lernen), three cards per cell. */
const EIGHT = '/?seed=42&cols=8&perCell=3';
const W41 = '2026-W41';
const FROZEN = 88;
/**
 * Eight columns at 1440 (decision 4 (c), core boardScroll overflowColumnWidth): seven whole columns of 179 px share the width –
 * 88 + 2·16 + 8·179 + 7·12 = 1636 px of content, so the board scrolls 196 px to its end.
 */
const COL_1440 = 179;
const CONTENT_1440 = 88 + 32 + 8 * COL_1440 + 7 * 12;
const END = CONTENT_1440 - 1440;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The board's scroll area (the element that scrolls both axes: the scrolling ancestor of its lanes – with the details open their
 * panel scrolls too and stands first) – its offsets and extents.
 */
async function scrollArea(page: Page): Promise<{ left: number; top: number; maxLeft: number; overflowX: string; clientW: number; x: number; right: number }> {
  return page.evaluate((scene) => {
    const el = (() => { let n = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`)!.parentElement; while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement; return n!; })();
    const r = el.getBoundingClientRect();
    return { left: el.scrollLeft, top: el.scrollTop, maxLeft: el.scrollWidth - el.clientWidth, overflowX: getComputedStyle(el).overflowX, clientW: el.clientWidth, x: r.left, right: r.left + el.clientWidth };
  }, SCENE);
}

/**
 * Sets the sideways offset as the scroll bar does (instantly, or smoothly for the frame sampler). The DOM's `scroll`, not
 * `scrollTo`: RN-Web puts the ScrollView's own scrollTo(y, x, animated) on the node, which reads an options object as „to 0, 0“.
 */
async function scrollSideways(page: Page, left: number, smooth = false): Promise<void> {
  await page.evaluate(
    ({ scene, left: l, smooth: s }) => {
      const el = (() => { let n = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`)!.parentElement; while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement; return n!; })();
      el.scroll({ left: l, behavior: s ? 'smooth' : 'auto' });
    },
    { scene: SCENE, left, smooth },
  );
}

async function settleScroll(page: Page): Promise<{ left: number; top: number }> {
  let last = '';
  for (let i = 0; i < 40; i++) {
    const s = await scrollArea(page);
    const now = `${Math.round(s.left)}/${Math.round(s.top)}`;
    if (now === last) return { left: s.left, top: s.top };
    last = now;
    await page.waitForTimeout(80);
  }
  const s = await scrollArea(page);
  return { left: s.left, top: s.top };
}

/** Shift+wheel over the board (Chrome turns it sideways); `at` = where the pointer rests (the KW column: no card passes under it). */
async function shiftWheel(page: Page, dy: number, times: number, at: Point = { x: 760, y: 520 }): Promise<void> {
  await page.mouse.move(at.x, at.y);
  await page.keyboard.down('Shift');
  for (let i = 0; i < times; i++) {
    await page.mouse.wheel(0, dy);
    await page.waitForTimeout(40);
  }
  await page.keyboard.up('Shift');
  await settleScroll(page);
}

/** Heads (`data-colhead`) and lanes (`data-boardlane`) in column order: their left edges and widths on the screen. */
async function columnsOnScreen(page: Page): Promise<{ heads: Rect[]; lanes: Rect[]; names: string[] }> {
  return page.evaluate((scene) => {
    const rect = (e: Element) => {
      const r = e.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    };
    const heads = [...document.querySelectorAll(`${scene} [data-colhead]`)];
    return {
      heads: heads.map(rect),
      lanes: [...document.querySelectorAll(`${scene} [data-boardlane]`)].map(rect),
      names: heads.map((h) => (h.querySelector('[aria-label^="Spalte "]')?.getAttribute('aria-label') ?? h.getAttribute('aria-label') ?? '').split(',')[0]),
    };
  }, SCENE);
}

/** A card of column `colId` in the current week, inside the visible lanes (its id and a grip point on its body). */
async function cardOf(page: Page, colId: string): Promise<{ id: string; at: Point }> {
  const c = await page.evaluate(
    ({ scene, week, col, frozen }) => {
      const head = document.querySelector(`${scene} [data-colhead="${col}"]`)!.getBoundingClientRect();
      const cards = [...document.querySelectorAll(`${scene} [data-boardweek="${week}"] [data-itemid]`)]
        .map((e) => ({ id: e.getAttribute('data-itemid')!, r: e.getBoundingClientRect() }))
        .filter((x) => Math.abs(x.r.left - head.left) < 24 && x.r.top > 140 && x.r.bottom < innerHeight - 60 && x.r.left > frozen);
      cards.sort((a, b) => a.r.top - b.r.top);
      const k = cards[0];
      return k ? { id: k.id, at: { x: k.r.left + Math.min(40, k.r.width / 3), y: k.r.top + Math.min(14, k.r.height / 2) } } : null;
    },
    { scene: SCENE, week: W41, col: colId, frozen: FROZEN },
  );
  if (!c) throw new Error(`no card of ${colId} in view`);
  return c;
}

async function cardRect(page: Page, id: string): Promise<(Rect & { week: string | null }) | null> {
  return page.evaluate(
    ({ scene, id: i }) => {
      const el = document.querySelector(`${scene} [data-itemid="${i}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height, week: el.closest('[data-boardweek]')?.getAttribute('data-boardweek') ?? null };
    },
    { scene: SCENE, id },
  );
}

/** The lane (column index) a card stands in, by its left edge. */
function laneOf(lanes: Rect[], card: Rect): number {
  return lanes.findIndex((l) => card.x >= l.x - 1 && card.x + card.w <= l.x + l.w + 1);
}

async function moveTo(page: Page, from: Point, to: Point, steps: number): Promise<Point> {
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
    await page.waitForTimeout(16);
  }
  return to;
}

/** Holds the pointer at `at` (tiny wiggle, one move per frame) until `done` or `ms` ran out. */
async function dwell(page: Page, at: Point, ms: number, done: () => Promise<boolean>): Promise<void> {
  const end = Date.now() + ms;
  let i = 0;
  while (Date.now() < end) {
    await page.mouse.move(at.x + (i++ % 2), at.y);
    await page.waitForTimeout(16);
    if (i % 8 === 0 && (await done())) return;
  }
}

/** What the paint sampler reads per frame: left edges of the KW label of the current week, „WOCHE“, every head and lane. */
type FrameSample = { kw: number; corner: number; heads: number[]; lanes: number[]; left: number };

/**
 * Samples right before each paint – in a ResizeObserver callback, after the frame's animation callbacks, style and layout
 * (r12-p13.spec startPaintSampler, P13-B6).
 */
async function startPaintSampler(page: Page): Promise<void> {
  await page.evaluate(
    ({ scene, week }) => {
      const w = window as unknown as { __p11: FrameSample[]; __p11Stop?: () => void };
      w.__p11 = [];
      const area = (() => { let n = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`)!.parentElement; while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement; return n!; })();
      const kw = [...document.querySelectorAll(`${scene} [data-boardweek="${week}"] div`)].find((e) => e.childElementCount === 0 && /^KW \d+$/.test(e.textContent ?? ''))!;
      const corner = [...document.querySelectorAll(`${scene} div`)].find((e) => e.childElementCount === 0 && /^woche$/i.test(e.textContent ?? ''))!;
      const heads = [...document.querySelectorAll(`${scene} [data-colhead]`)];
      const lanes = [...document.querySelectorAll(`${scene} [data-boardlane]`)];
      const read = () =>
        w.__p11.push({
          kw: kw.getBoundingClientRect().left,
          corner: corner.getBoundingClientRect().left,
          heads: heads.map((h) => h.getBoundingClientRect().left),
          lanes: lanes.map((l) => l.getBoundingClientRect().left),
          left: area.scrollLeft,
        });
      const probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
      document.body.appendChild(probe);
      const ro = new ResizeObserver(read);
      ro.observe(probe);
      let on = true;
      let flip = false;
      const tick = () => {
        if (!on) return;
        flip = !flip;
        probe.style.width = flip ? '2px' : '1px';
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      w.__p11Stop = () => {
        on = false;
        ro.disconnect();
        probe.remove();
      };
    },
    { scene: SCENE, week: W41 },
  );
}

async function stopPaintSampler(page: Page): Promise<FrameSample[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __p11: FrameSample[]; __p11Stop?: () => void };
    w.__p11Stop?.();
    return w.__p11;
  });
}

const toast = (page: Page) => page.getByRole('alert');

/** Records the drag ghost's rectangle in every frame while it is visible; `stop` returns the last visible one. */
async function startGhostTrace(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __ghost: Rect | null; __ghostOn: boolean };
    w.__ghost = null;
    w.__ghostOn = true;
    const tick = () => {
      if (!w.__ghostOn) return;
      const g = document.querySelector<HTMLElement>('[data-dragghost]');
      if (g && Number(getComputedStyle(g).opacity) > 0.02) {
        const r = g.getBoundingClientRect();
        w.__ghost = { x: r.left, y: r.top, w: r.width, h: r.height };
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function stopGhostTrace(page: Page): Promise<Rect | null> {
  return page.evaluate(() => {
    const w = window as unknown as { __ghost: Rect | null; __ghostOn: boolean };
    w.__ghostOn = false;
    return w.__ghost;
  });
}

test.describe('r12s/p11 sideways scroll, mouse 1440', { tag: ['@desktop', '@board', '@spalten'] }, () => {
  // r13-kl1 (KL1-E6): these cases use the board’s details on the right as their setting (left: leiste-seite.spec.ts)
  test.beforeEach(async ({ page }) => {
    await boardPanelRight(page);
  });
  test('eight columns: none hidden for lack of space; Shift+wheel and the scroll position bring every column fully into view, also with the details open', async ({ page }) => {
    await gotoReady(page, EIGHT);
    const at0 = await columnsOnScreen(page);
    expect(at0.heads, 'all eight heads on the board').toHaveLength(8);
    expect(at0.lanes).toHaveLength(8);
    await expect(page.getByText('Zu wenig Platz', { exact: false })).toHaveCount(0);
    // r13-u13: nothing hidden – „Ansicht ▾“ without its dot (before: no „n Spalten ausgeblendet ▾“)
    await expect(page.getByRole('button', { name: /Spalten? ausgeblendet/ })).toHaveCount(0);
    await expect(page.locator('[data-tabscene="active"] [data-menudot]')).toHaveCount(0);
    const area = await scrollArea(page);
    expect(area.overflowX).toBe('auto');
    // 88 + 2·16 + 8·179 + 7·12 = 1636 px of content in 1440
    expect(area.maxLeft).toBe(END);
    // decision 4 (c) (P11-B10): seven whole columns at offset 0, the eighth begins beyond the edge – no column cut there
    for (const l of at0.lanes) expect(l.w).toBe(COL_1440);
    expect(at0.lanes.filter((l) => l.x + l.w <= 1440)).toHaveLength(7);
    expect(at0.lanes[7].x, 'not one pixel of the eighth column at offset 0').toBeGreaterThanOrEqual(1440);
    // Shift+wheel to the end: the eighth head fully in view, right of the frozen KW column
    await shiftWheel(page, 120, 6);
    expect((await scrollArea(page)).left).toBe(area.maxLeft);
    let now = await columnsOnScreen(page);
    expect(now.heads[7].x + now.heads[7].w, 'eighth head inside the window').toBeLessThanOrEqual(1440);
    // and back
    await shiftWheel(page, -120, 6);
    expect((await scrollArea(page)).left).toBe(0);
    // the scroll position (as the scroll bar sets it) brings each column fully between the frozen KW column and the right edge
    for (let i = 0; i < 8; i++) {
      const l = at0.lanes[i];
      const target = Math.max(0, Math.min(area.maxLeft, l.x + l.w - 1440 + 8));
      await scrollSideways(page, target);
      await settleScroll(page);
      now = await columnsOnScreen(page);
      expect(now.heads[i].x, `column ${i + 1} clear of the KW column`).toBeGreaterThanOrEqual(FROZEN);
      expect(now.heads[i].x + now.heads[i].w, `column ${i + 1} inside the window`).toBeLessThanOrEqual(1440);
    }
    // with the details open (1440: in-flow, 384 px since r14-sl1 – before 346) only five columns fit – all eight stay on the board,
    // the eighth is reached
    await scrollSideways(page, 0);
    const card = await cardOf(page, 'col-2');
    await page.mouse.click(card.at.x, card.at.y);
    await expect(page.locator('[data-side="details"][data-sidestate="open"]')).toHaveCount(1);
    await page.waitForTimeout(700);
    const narrow = await scrollArea(page);
    expect(narrow.clientW).toBeLessThan(1100);
    // five whole columns of 179 px beside the details (decision 4 (c); r14-sl1, L-78: beside 346 px they were 186)
    expect((await columnsOnScreen(page)).lanes[0].w).toBe(179);
    expect(narrow.maxLeft).toBe(88 + 32 + 8 * 179 + 7 * 12 - narrow.clientW);
    expect((await columnsOnScreen(page)).heads).toHaveLength(8);
    await scrollSideways(page, narrow.maxLeft);
    await settleScroll(page);
    now = await columnsOnScreen(page);
    // the details stand beside the board (r13-g5, N083/V408: on its right; before on its left, r12s/p08): the board's frozen
    // KW column begins at its own left edge, the eighth head ends inside it
    expect(now.heads[7].x, 'eighth head clear of the KW column').toBeGreaterThanOrEqual(narrow.x + FROZEN);
    expect(now.heads[7].x + now.heads[7].w, 'eighth head inside the board beside the details').toBeLessThanOrEqual(narrow.right + 0.5);
  });

  for (const twin of TIMING_TWINS) test(twin.title('the KW column, the corner and the heads stay with the lanes in every painted frame while the board scrolls sideways – nothing renders'), twin.details(), async ({ page }) => {
    await installRenderCounter(page, ['Board', 'WeekRowImpl', 'CardImpl', 'ColumnHeaderImpl', 'CurrentWeekCorner', 'Topbar']);
    await gotoReady(page, EIGHT);
    await expect(toast(page)).toHaveCount(0, { timeout: 10_000 });
    // the pointer rests on the frozen KW column: no card passes under it, so not even a hover changes (RN-Web Pressable state)
    const rest = { x: 40, y: 500 };
    await page.mouse.move(rest.x, rest.y);
    const start = await columnsOnScreen(page);
    const offsets = start.heads.map((h, i) => h.x - start.lanes[i].x);
    expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThan(20);
    await startPaintSampler(page);
    // smooth to the end and back (many frames), then Shift+wheel both ways
    await scrollSideways(page, END, true);
    await settleScroll(page);
    await scrollSideways(page, 0, true);
    await settleScroll(page);
    await shiftWheel(page, 120, 4, rest);
    await shiftWheel(page, -120, 4, rest);
    const frames = await stopPaintSampler(page);
    const moving = frames.filter((f) => f.left > 0 && f.left < END);
    expect(moving.length, 'frames in between the ends').toBeGreaterThan(timingBound(10, 0));
    expect(Math.max(...frames.map((f) => f.left)), 'reached the end').toBe(END);
    for (const [n, f] of frames.entries()) {
      expect(Math.abs(f.kw - frames[0].kw), `frame ${n} (offset ${f.left}): KW label stays`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(f.corner - frames[0].corner), `frame ${n}: corner stays`).toBeLessThanOrEqual(0.5);
      for (let i = 0; i < 8; i++) {
        expect(Math.abs(f.heads[i] - f.lanes[i] - offsets[i]), `frame ${n} (offset ${f.left}): head ${i + 1} with its lane`).toBeLessThanOrEqual(0.5);
        expect(Math.abs(f.lanes[i] - (start.lanes[i].x - f.left)), `frame ${n}: lane ${i + 1} at its place minus the offset`).toBeLessThanOrEqual(0.5);
      }
    }
    const counts = await readRenderCount(page);
    expect(counts, `renders while scrolling sideways ${JSON.stringify(counts)}`).toEqual({ commits: 0, Board: 0, WeekRowImpl: 0, CardImpl: 0, ColumnHeaderImpl: 0, CurrentWeekCorner: 0, Topbar: 0 });
  });

  test('scrolled to the end by hand, a card dragged onto the eighth column lands there, where its slot is drawn', async ({ page }) => {
    await gotoReady(page, EIGHT);
    await shiftWheel(page, 120, 6);
    expect((await scrollArea(page)).left).toBe(END);
    const { id, at } = await cardOf(page, 'col-2');
    const lanes = (await columnsOnScreen(page)).lanes;
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    const p = await moveTo(page, at, { x: lanes[7].x + lanes[7].w / 2, y: at.y + 4 }, 30);
    await page.waitForTimeout(150);
    await startGhostTrace(page);
    await page.mouse.up();
    await page.waitForTimeout(900);
    const ghost = await stopGhostTrace(page);
    const r = await cardRect(page, id);
    expect(r, 'card still there').not.toBeNull();
    expect(laneOf((await columnsOnScreen(page)).lanes, r!), `landed in the eighth column (pointer ${JSON.stringify(p)})`).toBe(7);
    expect(r!.week).toBe(W41);
    expect((await scrollArea(page)).left, 'the drop leaves the sideways offset').toBe(END);
    // the ghost's drop spring ends on the card's slot as it is drawn at this offset (screen x = origin + content x − scrollX)
    expect(ghost, 'ghost frames during the landing').not.toBeNull();
    expect(Math.abs(ghost!.x - r!.x), `ghost lands on the slot (${ghost!.x} vs ${r!.x})`).toBeLessThanOrEqual(1);
    expect(Math.abs(ghost!.y - r!.y), `ghost lands on the slot (${ghost!.y} vs ${r!.y})`).toBeLessThanOrEqual(1);
  });

  test('decision 4 (e) with the details open: as many columns as allowed (8), scrolled sideways, a card dropped onto the seventh – the one before the last – lands there, the ghost on its slot (P11-B12)', async ({ page }) => {
    await gotoReady(page, EIGHT);
    // the details beside the board (in-flow at 1440): a click on a card of the first column, Esc ends the title edit it opened
    const first = await cardOf(page, 'col-1');
    await page.mouse.click(first.at.x, first.at.y);
    await expect(page).toHaveURL(new RegExp(`item=${first.id}`));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(900);
    await shiftWheel(page, 120, 8);
    const area = await scrollArea(page);
    expect(area.left, 'scrolled sideways').toBeGreaterThan(100);
    const lanes = (await columnsOnScreen(page)).lanes;
    expect(lanes, 'eight columns').toHaveLength(8);
    const target = lanes[6];
    expect(target.x + target.w, 'the seventh column in view').toBeLessThanOrEqual(area.right);
    const { id, at } = await cardOf(page, 'col-5');
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await moveTo(page, at, { x: target.x + target.w / 2, y: at.y + 4 }, 30);
    await page.waitForTimeout(150);
    await startGhostTrace(page);
    await page.mouse.up();
    await page.waitForTimeout(900);
    const ghost = await stopGhostTrace(page);
    const r = await cardRect(page, id);
    expect(r).not.toBeNull();
    expect(laneOf((await columnsOnScreen(page)).lanes, r!), 'landed in the seventh column').toBe(6);
    expect(ghost).not.toBeNull();
    expect(Math.abs(ghost!.x - r!.x), `ghost on the slot (${ghost!.x} vs ${r!.x})`).toBeLessThanOrEqual(1);
    expect(Math.abs(ghost!.y - r!.y)).toBeLessThanOrEqual(1);
  });

  test('scrolled to the end, „Löschen“ of the eighth column takes the card: the ghost vanishes into that field', async ({ page }) => {
    await gotoReady(page, EIGHT);
    await shiftWheel(page, 120, 6);
    expect((await scrollArea(page)).left).toBe(END);
    const { id, at } = await cardOf(page, 'col-2');
    const zone = await page.evaluate(
      ({ scene, week }) => {
        const r = document.querySelector(`${scene} [data-deletezone="${week}/col-8"]`)!.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      },
      { scene: SCENE, week: W41 },
    );
    expect(zone.x + zone.w, 'the field is in view at this offset').toBeLessThanOrEqual(1440);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await moveTo(page, at, { x: zone.x + zone.w / 2, y: zone.y + zone.h / 2 }, 30);
    await page.waitForTimeout(350);
    await startGhostTrace(page);
    await page.mouse.up();
    await expect(page.getByText('Element gelöscht')).toBeVisible();
    await page.waitForTimeout(500);
    const ghost = await stopGhostTrace(page);
    expect(await cardRect(page, id), 'deleted').toBeNull();
    // the vanish heads for the field's centre where it is drawn now (not where it would stand without the offset)
    const cx = ghost!.x + ghost!.w / 2;
    expect(cx, `ghost centre ${cx} inside the field ${zone.x}…${zone.x + zone.w}`).toBeGreaterThanOrEqual(zone.x);
    expect(cx).toBeLessThanOrEqual(zone.x + zone.w);
  });

  test('Rand-Verweilen: a card held at the right edge scrolls the board sideways and lands in the eighth column; held over the KW column it scrolls back, hits no hidden zone and lands in the first visible column – no render while dragging', async ({ page }) => {
    await installRenderCounter(page, ['Board', 'WeekRowImpl', 'CardImpl', 'ColumnHeaderImpl', 'CellBackgroundImpl', 'AddFieldImpl', 'DragLayer', 'Topbar']);
    await gotoReady(page, EIGHT);
    await expect(toast(page)).toHaveCount(0, { timeout: 10_000 });
    expect((await scrollArea(page)).left).toBe(0);
    // 1) from the second column against the right edge
    const first = await cardOf(page, 'col-2');
    await page.mouse.move(first.at.x, first.at.y);
    await page.mouse.down();
    let p = await moveTo(page, first.at, { x: first.at.x + 30, y: first.at.y + 4 }, 6);
    await page.waitForTimeout(300);
    expect(await startRenderCount(page)).toBeGreaterThan(20);
    p = await moveTo(page, p, { x: 1425, y: p.y }, 30);
    await dwell(page, p, 3000, async () => (await scrollArea(page)).left >= END);
    expect((await scrollArea(page)).left, 'scrolled to the end by the edge band').toBe(END);
    let lanes = (await columnsOnScreen(page)).lanes;
    p = await moveTo(page, p, { x: lanes[7].x + lanes[7].w / 2, y: p.y }, 12);
    await page.waitForTimeout(200);
    const counts = await readRenderCount(page);
    // a card that passes under the resting pointer changes its hover once – RN-Web's Pressable renders the card face, none of
    // the board's components (measured: 1 commit in ≈ 80 frames at the edge; the vertical band commits 3 there, rows mounting)
    expect(counts.commits, `commits while dragging with the sideways band ${JSON.stringify(counts)}`).toBeLessThanOrEqual(2);
    expect(counts, `renders while dragging with the sideways band ${JSON.stringify(counts)}`).toEqual({
      commits: counts.commits,
      Board: 0,
      WeekRowImpl: 0,
      CardImpl: 0,
      ColumnHeaderImpl: 0,
      CellBackgroundImpl: 0,
      AddFieldImpl: 0,
      DragLayer: 0,
      Topbar: 0,
    });
    await page.mouse.up();
    await page.waitForTimeout(900);
    let r = await cardRect(page, first.id);
    expect(laneOf((await columnsOnScreen(page)).lanes, r!), 'landed in the eighth column').toBe(7);
    expect((await scrollArea(page)).left).toBe(END);
    await expect(toast(page)).toHaveCount(0, { timeout: 10_000 });
    // 2) from the eighth column over the frozen KW column: back to offset 0, nothing deleted, the first visible column
    lanes = (await columnsOnScreen(page)).lanes;
    r = await cardRect(page, first.id);
    const from = { x: r!.x + 30, y: r!.y + 12 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    p = await moveTo(page, from, { x: 40, y: from.y + 4 }, 40);
    await dwell(page, p, 3000, async () => (await scrollArea(page)).left <= 0);
    expect((await scrollArea(page)).left, 'scrolled back by the band at the KW column').toBe(0);
    await page.waitForTimeout(200);
    await page.mouse.up();
    await page.waitForTimeout(900);
    r = await cardRect(page, first.id);
    expect(r, 'not deleted').not.toBeNull();
    expect(laneOf((await columnsOnScreen(page)).lanes, r!), 'landed in the first visible column').toBe(0);
    await expect(page.getByText('Element gelöscht')).toHaveCount(0);
  });
});

// ─── Rest of the package ───────────────────────────────────────────────────────────────────────────────────────────────────

/** Swipes with one finger over CDP (Playwright knows no touch move): `dx`/`dy` in 15 steps, then lets go. */
async function touchSwipe(page: Page, from: Point, dx: number, dy = 0): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
    for (let i = 1; i <= 15; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + (dx * i) / 15, y: from.y + (dy * i) / 15, id: 1 }] });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
  await settleScroll(page);
}

/** A tap with one finger (touch start and end at one point). */
async function touchTap(page: Page, at: Point): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
    await page.waitForTimeout(60);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/** The places a touch swipe starts from: a head, the gap between two lanes, the KW pane, a card of the second column and its checkbox. */
async function swipeSpots(page: Page): Promise<{ head: Point; gap: Point; kwPane: Point; card: Point; checkbox: Point }> {
  const cols = await columnsOnScreen(page);
  const card = await cardOf(page, 'col-2');
  const h = cols.heads[1];
  const box = await page.evaluate(
    ({ scene, id }) => {
      const r = document.querySelector(`${scene} [data-checkfor="${id}"]`)!.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    },
    { scene: SCENE, id: card.id },
  );
  return {
    head: { x: h.x + h.w * 0.6, y: h.y + h.h / 2 },
    gap: { x: cols.lanes[1].x + cols.lanes[1].w + 6, y: card.at.y + 40 },
    kwPane: { x: 24, y: card.at.y + 40 },
    card: card.at,
    checkbox: box,
  };
}

/** The checkbox under `at` (or the one of item `id`): its item and its aria-checked state. */
async function checkState(page: Page, at: Point | null, id?: string): Promise<{ id: string; checked: string | null }> {
  return page.evaluate(
    ({ scene, at: point, id: itemId }) => {
      const cb = itemId
        ? document.querySelector(`${scene} [data-checkfor="${itemId}"]`)!
        : document.elementFromPoint(point!.x, point!.y)!.closest('[data-checkfor]')!;
      return { id: cb.getAttribute('data-checkfor')!, checked: cb.getAttribute('aria-checked') };
    },
    { scene: SCENE, at, id },
  );
}

/** The first „+“ field of the edit mode: its box and how many points along its middle line hit the field itself. */
async function firstInsertField(page: Page): Promise<{ left: number; width: number; hits: number; probes: number }> {
  return page.evaluate((scene) => {
    const field = document.querySelector(`${scene} [aria-label^="Spalte einfügen vor"]`)!;
    const f = field.getBoundingClientRect();
    let hits = 0;
    let probes = 0;
    for (let x = Math.ceil(f.left) + 1; x < f.right - 1; x += 2) {
      probes++;
      if (document.elementFromPoint(x, f.top + f.height / 2)?.closest('[aria-label^="Spalte einfügen vor"]') === field) hits++;
    }
    return { left: f.left, width: f.width, hits, probes };
  }, SCENE);
}

/**
 * r12fs/fs4 (until then the edit mode's legend, P11-B5): the compartments row's name „Fächer“ in the frozen KW pane – the right
 * edge of its box and of its glyphs, and whether a point of the pane on the row's line hits a column's compartments button
 * (they slide under the pane while the board scrolls sideways).
 */
async function rowLabelInPane(page: Page, frozen: number): Promise<{ right: number; glyphRight: number; buttonUnderPane: boolean }> {
  return page.evaluate(
    ({ scene, pane }) => {
      const label = document.querySelector(`${scene} [data-slotsrowlabel]`)!;
      const r = label.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(label);
      let hit = false;
      for (let x = 2; x < pane - 1; x += 4) if (document.elementFromPoint(x, r.top + r.height / 2)?.closest('[data-headslots]')) hit = true;
      return { right: r.right, glyphRight: range.getBoundingClientRect().right, buttonUnderPane: hit };
    },
    { scene: SCENE, pane: frozen },
  );
}

for (const size of [
  // width / whole: decision 4 (c) – the whole columns at offset 0 and their width (core boardScroll overflowColumnWidth). r14-ks (E21:
  // touch columns from 208 px; carried over in r14-sl1, the table had stayed at 150): 218 × 4 and 242 × 3 – as tests/unit/boardScroll
  { tag: '@tablet', name: 'touch 1024', viewport: { width: 1024, height: 768 }, frozen: 88, isMobile: true, width: 218, whole: 4 },
  { tag: '@ipad', name: 'iPad portrait 820', viewport: { width: 820, height: 1180 }, frozen: 56, isMobile: false, width: 242, whole: 3 },
] as const) {
  test.describe(`r12s/p11 sideways scroll, ${size.name}`, { tag: [size.tag, '@board', '@spalten'] }, () => {
    // r13-kl1 (KL1-E6): these cases use the board’s details on the right as their setting (left: leiste-seite.spec.ts)
    test.beforeEach(async ({ page }) => {
      await boardPanelRight(page);
    });
    test.use({ viewport: size.viewport, hasTouch: true, isMobile: size.isMobile });

    test('a swipe on the free surface, on a head, on a card and on its checkbox scrolls sideways – the checkbox does not toggle; the vertical swipe stays (P11-B1, P11-B11)', async ({ page }) => {
      await gotoReady(page, EIGHT);
      await expect(toast(page)).toHaveCount(0, { timeout: 10_000 });
      const area = await scrollArea(page);
      expect(area.overflowX).toBe('auto');
      expect(area.maxLeft).toBeGreaterThan(300);
      // the touch-action the browser follows at each place – everywhere both axes (decision 4 (b), P11-B11: the card too; its
      // hold-to-lift keeps the precedence through DragContext, see the next case)
      for (const [name, expected] of [['head', 'pan-x pan-y'], ['gap', 'pan-x pan-y'], ['kwPane', 'pan-x pan-y'], ['card', 'pan-x pan-y'], ['checkbox', 'pan-x pan-y']] as const) {
        await scrollSideways(page, 0);
        await settleScroll(page);
        const at = (await swipeSpots(page))[name];
        const actions = await page.evaluate(({ x, y }) => {
          const out: string[] = [];
          // up to the scroll area, not including it: its own value is the edge guard (checked below)
          for (let n = document.elementFromPoint(x, y) as HTMLElement | null; n; n = n.parentElement) {
            if (n.scrollWidth > n.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(n).overflowX)) break;
            const t = getComputedStyle(n).touchAction;
            if (t !== 'auto') out.push(t);
          }
          return out;
        }, at);
        expect(actions[actions.length - 1] ?? 'auto', `${name}: touch-action ${JSON.stringify(actions)}`).toBe(expected);
        const checked = name === 'checkbox' ? await checkState(page, at) : null;
        await touchSwipe(page, at, -260);
        const left = (await scrollArea(page)).left;
        expect(left, `a swipe on the ${name} scrolls sideways`).toBeGreaterThan(150);
        // nothing lifted, nothing selected; a swipe that starts on the checkbox does not toggle it (the browser cancels the press)
        expect(await page.evaluate(() => { const g = document.querySelector<HTMLElement>('[data-dragghost]'); return g ? Number(getComputedStyle(g).opacity) : 0; }), `${name}: no card lifted`).toBeLessThan(0.05);
        if (checked) expect(await checkState(page, null, checked.id), 'the checkbox did not toggle').toEqual(checked);
      }
      expect(new URL(page.url()).search, 'no swipe selected a card').not.toContain('item=');
      await expect(toast(page)).toHaveCount(0);
      // P04-B1: at the left end a swipe to the right from the checkbox stays in the board – no navigation, no toggle. Headless
      // Chrome does emulate the browser's back gesture (without the edge guard 10 of 12 such swipes left the app, Nachprüfung N3):
      // the edge guard below catches it, `overscroll-behavior-x: contain` alone does not (P11-B15)
      await scrollSideways(page, 0);
      await settleScroll(page);
      const url = page.url();
      const spot = (await swipeSpots(page)).checkbox;
      const cbBefore = await checkState(page, spot);
      await touchSwipe(page, spot, 260);
      expect(page.url()).toBe(url);
      expect((await scrollArea(page)).left).toBe(0);
      expect(await checkState(page, null, cbBefore.id)).toEqual(cbBefore);
      // the guard (Board): at an end the scroll area allows only the direction that scrolls – at the start the finger may only move
      // left; before it, 4 of 4 swipes to the right from the gap, a card or a checkbox left the app headless (probe, README)
      const areaStyle = () =>
        page.evaluate((scene) => {
          let n = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`)!.parentElement;
          while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
          return { touch: getComputedStyle(n!).touchAction, overscroll: getComputedStyle(n!).overscrollBehaviorX };
        }, SCENE);
      expect(await areaStyle()).toEqual({ touch: 'pan-right pan-y', overscroll: 'contain' });
      // in between both directions, at the end only back to the left – and a swipe to the right there scrolls back
      await scrollSideways(page, 200);
      await settleScroll(page);
      expect((await areaStyle()).touch).toBe('auto');
      const max = (await scrollArea(page)).maxLeft;
      await scrollSideways(page, max);
      await settleScroll(page);
      expect((await areaStyle()).touch).toBe('pan-left pan-y');
      await touchSwipe(page, (await cardOf(page, 'col-7')).at, 260);
      expect(page.url()).toBe(url);
      expect((await scrollArea(page)).left, 'a swipe to the right from the end scrolls back').toBeLessThan(max - 150);
      // the vertical swipe on the free surface stays as it was
      await scrollSideways(page, 0);
      const before = await settleScroll(page);
      await touchSwipe(page, (await swipeSpots(page)).gap, 0, -220);
      const after = await scrollArea(page);
      expect(after.top - before.top, 'scrolled down').toBeGreaterThan(120);
      expect(after.left, 'not sideways').toBe(0);
    });

    test('holding a card still lifts it, a tap on the table still ends the selection, after scrolling sideways by swipe', async ({ page }) => {
      await gotoReady(page, EIGHT);
      await expect(toast(page)).toHaveCount(0, { timeout: 10_000 });
      await touchSwipe(page, (await swipeSpots(page)).gap, -260);
      expect((await scrollArea(page)).left).toBeGreaterThan(150);
      // hold the card's body, then move: the ghost follows the finger – the body takes swipes in both axes now (P11-B11), the hold
      // keeps the precedence: once lifted, a sideways move drags the card and scrolls nothing
      const { at } = await cardOf(page, 'col-4');
      const leftBefore = (await scrollArea(page)).left;
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
      await page.waitForTimeout(450);
      for (let i = 1; i <= 8; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x + 5 * i, y: at.y + 3 * i, id: 1 }] });
        await page.waitForTimeout(16);
      }
      const ghost = await page.evaluate(() => {
        const g = document.querySelector<HTMLElement>('[data-dragghost]');
        return g ? Number(getComputedStyle(g).opacity) : 0;
      });
      expect(ghost, 'the held card is lifted').toBeGreaterThan(0.5);
      expect((await scrollArea(page)).left, 'the lifted card moved sideways, the board did not scroll').toBe(leftBefore);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
      await page.waitForTimeout(900);
      await expect(toast(page)).toHaveCount(0, { timeout: 10_000 });
      // tap a card: selected (its id in the address); a tap on the table between two lanes ends it. r14-sl1 (E19): both sizes show the
      // details beside the board on the right (before r14-sl1 the overlay, r12s/p10, r13-g5): the gap tapped is the first one right of
      // the frozen KW pane and left of the panel's edge. The card: the first one of the columns in view after the swipe (r14-ks's
      // 242-px columns at 820 put col-5 beyond the window's edge – the case had named col-5 since the 178-px columns)
      const inView = await page.evaluate((scene) => [...document.querySelectorAll(`${scene} [data-colhead]`)].filter((h) => { const r = h.getBoundingClientRect(); return r.left > 60 && r.right < innerWidth - 8; }).map((h) => h.getAttribute('data-colhead')!), SCENE);
      const pick = await cardOf(page, inView.includes('col-5') ? 'col-5' : inView[inView.length - 1]);
      await touchTap(page, pick.at);
      await expect.poll(() => new URL(page.url()).search).toContain(`item=${pick.id}`);
      // r14-gl1 (G-E8 Weg b): the board lays out anew only once the panel stands – the rest of the card before that is no standstill
      await boardBesidePanel(page);
      // r14-sl1: the board lays out anew beside the opening panel and brings the chosen column into view – measured once the card
      // and the scroll position stand still for 200 ms (Abschlusslauf ×3, 6 runs: after a fixed 500 ms the gap was taken from a board
      // still moving – 2 of 3 runs at 820 red)
      const still = async (): Promise<string> => JSON.stringify([await page.locator(`${SCENE} [data-itemid="${pick.id}"]`).first().boundingBox(), (await scrollArea(page)).left]);
      await expect.poll(async () => { const a = await still(); await page.waitForTimeout(200); return a === (await still()); }, { timeout: 10_000 }).toBe(true);
      // r14-sl1 (E19): the details stand beside the board on the right (the hull), no longer over it
      const panelLeft = await page.evaluate(() => document.querySelector('[data-tabscene="active"] [data-side="details"][data-sidestate="open"], [data-overlay="details"][data-overlaystate="open"]')?.getBoundingClientRect().left ?? innerWidth);
      const cols = await columnsOnScreen(page);
      const view = (await scrollArea(page)).right;
      const gapX = (l: Rect) => l.x + l.w + 6;
      const g = cols.lanes.findIndex((l, i) => i + 1 < cols.lanes.length && gapX(l) > size.frozen + 8 && gapX(l) < Math.min(panelLeft, view) - 8);
      // r14-sl1: the board relaid beside the panel (its narrow measures) – the table gap right of the chosen card where it stands now
      // (cell padding 8 + half the 12-px gap, as round11-board's case), if that lies left of the panel; else the lanes' gap; at 820
      // (one column beside the panel, no gap) the KW pane below the week's label (the table, as the desktop case of round11-board)
      const cb = (await page.locator(`${SCENE} [data-itemid="${pick.id}"]`).first().boundingBox())!;
      const besideCard = cb.x + cb.width + 14 < Math.min(panelLeft, view) - 8;
      const gap = besideCard ? { x: cb.x + cb.width + 14, y: cb.y + 4 } : g >= 0 ? { x: gapX(cols.lanes[g]), y: pick.at.y + 30 } : { x: 16, y: cb.y + cb.height / 2 + 40 };
      expect(await page.evaluate((p) => !document.elementFromPoint(p.x, p.y)?.closest('[data-itemid], [data-side]'), gap), 'Tipp ins Leere trifft kein Kasterl').toBe(true);
      await touchTap(page, gap);
      await expect.poll(() => new URL(page.url()).search).not.toContain('item=');
    });

    test('overflowing columns are whole columns in the visible width (decision 4 (c), P11-B10): none cut at the right edge, a column beyond it squeezes none; the checkbox ring is whole (P11-B3); a board that fits looks as before', async ({ page }) => {
      // three boards are loaded (eight columns, one more than fit, as many as fit): a touch load of the dev bundle takes ≈ 20 s
      test.setTimeout(180_000);
      await gotoReady(page, EIGHT);
      const cols = await columnsOnScreen(page);
      for (const l of cols.lanes) expect(l.w, `every lane ${size.width} px`).toBe(size.width);
      const view = (await scrollArea(page)).right;
      expect(cols.lanes.filter((l) => l.x + l.w <= view), 'whole columns at offset 0').toHaveLength(size.whole);
      expect(cols.lanes[size.whole].x, 'not one pixel of the next column at offset 0').toBeGreaterThanOrEqual(view);
      const rings = await page.evaluate((scene) =>
        [...document.querySelectorAll(`${scene} [data-boardweek="2026-W41"] [role="checkbox"]`)].slice(0, 12).map((cb) => {
          const ring = [...cb.querySelectorAll('div')].find((d) => getComputedStyle(d).borderTopWidth !== '0px')!.getBoundingClientRect();
          const clip = cb.parentElement!.getBoundingClientRect();
          return { ring: ring.left, clip: clip.left, ringRight: ring.right, clipRight: clip.right };
        }),
      SCENE);
      expect(rings.length).toBeGreaterThan(5);
      for (const r of rings) {
        expect(r.ring, 'the ring lies inside the box that clips the checkbox').toBeGreaterThanOrEqual(r.clip);
        expect(r.ringRight).toBeLessThanOrEqual(r.clipRight);
      }
      // one column more than fits: the same width as with eight (a column added beyond the edge squeezes none of the others), and
      // within the rounding of the board that shows exactly the whole ones
      await gotoReady(page, `/?seed=42&cols=${size.whole + 1}&perCell=3`);
      expect((await columnsOnScreen(page)).lanes.map((l) => l.w)).toEqual(Array(size.whole + 1).fill(size.width));
      await gotoReady(page, `/?seed=42&cols=${size.whole}&perCell=3`);
      const fits = (await columnsOnScreen(page)).lanes[0].w;
      expect(Math.abs(size.width - fits), `${size.width} px scrolling, ${fits} px fitting`).toBeLessThanOrEqual(2);
      // a board that fits (here the whole columns; the standard board has four) fits as before: no sideways scroll
      const std = await scrollArea(page);
      expect(std.overflowX).toBe('hidden');
      expect(std.maxLeft).toBe(0);
    });

    test('edit mode: the first „+“ is a whole 44-px target beside the frozen KW pane (P11-B4); the compartments row’s name stays inside the pane, the buttons slide under it (r12fs/fs4; until then the legend, P11-B5)', async ({ page }) => {
      await gotoReady(page, EIGHT);
      await expect(toast(page)).toHaveCount(0, { timeout: 10_000 });
      // r13-gk3 (SPEZ N187 §3.3): the menu „Ansicht“ › „Spalten bearbeiten …“ starts the mode
      await spaltenBearbeitenUmschalten(page);
      await expect(page.getByRole('button', { name: 'Fertig' })).toBeVisible();
      await page.waitForTimeout(400);
      const f = await firstInsertField(page);
      expect(f.width).toBe(44);
      expect(f.left, 'begins at the pane\'s edge').toBe(size.frozen);
      expect(f.hits, `every point of the field hits it (${f.hits}/${f.probes})`).toBe(f.probes);
      const atRest = await rowLabelInPane(page, size.frozen);
      expect(atRest.right, 'the row’s name ends inside the pane').toBeLessThanOrEqual(size.frozen);
      expect(atRest.glyphRight).toBeLessThanOrEqual(size.frozen);
      // a swipe on the table scrolls sideways in the mode too; the mode stays
      await touchSwipe(page, (await swipeSpots(page)).gap, -260);
      expect((await scrollArea(page)).left).toBeGreaterThan(150);
      await expect(page.getByRole('button', { name: 'Fertig' })).toBeVisible();
      // scrolled sideways: the name stays in the pane, and no compartments button shows through it
      const scrolled = await rowLabelInPane(page, size.frozen);
      expect(scrolled.right).toBeLessThanOrEqual(size.frozen);
      expect(scrolled.buttonUnderPane, 'the buttons slide under the pane').toBe(false);
    });
  });
}

// The rotation case (P11-B14) starts at the touch 1024 of the loop above and turns it to 768 × 1024: on its own, so the ipad
// project does not report it as skipped on every run. Same describe title as the loop's touch 1024, so the full title stays.
test.describe('r12s/p11 sideways scroll, touch 1024', { tag: ['@tablet', '@board', '@spalten'] }, () => {
  // r13-kl1 (KL1-E6): these cases use the board’s details on the right as their setting (left: leiste-seite.spec.ts)
  test.beforeEach(async ({ page }) => {
    await boardPanelRight(page);
  });
  test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true });

  test('a title being typed survives the board starting or stopping to scroll sideways (rotating the iPad, P11-B14): same field, same text, no save in between', async ({ page }) => {
    // two columns fit at 1024 landscape – also beside the open details (r14-sl1, E19: 384 px beside the board, which keeps 640) – and
    // scroll sideways at 768 portrait (the board keeps 384 beside them): the rotation flips `sideways` for every card. (r14-sl1, L-78:
    // before five columns – they fit beside an overlay; r14-ks's 208-px touch columns and the panel beside the board leave two)
    await gotoReady(page, '/?seed=42&cols=2&perCell=3');
    await expect(toast(page)).toHaveCount(0, { timeout: 10_000 });
    expect((await scrollArea(page)).maxLeft, 'fits in landscape').toBe(0);
    const pick = await cardOf(page, 'col-1');
    await touchTap(page, pick.at);
    // r14-et (N310, L-78): the first tap writes (a second tap from r14-al1 until then, E40 (2))
    const field = page.locator(`${SCENE} [data-itemid="${pick.id}"] textarea`);
    await expect(field).toBeFocused({ timeout: 5000 });
    await page.keyboard.press('End');
    await page.keyboard.type(' QQ');
    await expect(field).toHaveValue(/ QQ$/);
    const marked = await field.evaluate((n) => {
      (n as HTMLElement & { __p11b14?: boolean }).__p11b14 = true;
      return true;
    });
    expect(marked).toBe(true);
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect.poll(async () => (await scrollArea(page)).maxLeft, { message: 'scrolls sideways in portrait' }).toBeGreaterThan(50);
    await page.waitForTimeout(400);
    // the very same field (not rebuilt), still focused, with what was typed; nothing saved behind the user's back
    expect(await field.evaluate((n) => (n as HTMLElement & { __p11b14?: boolean }).__p11b14 === true)).toBe(true);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(/ QQ$/);
    await expect(toast(page)).toHaveCount(0);
    // the body took the new touch-action all the same (not by a remount) – r14-gl1 (Schritt 1): from the board's rule on its root
    // (`data-boardsideways`), so the computed value counts, not the node's own style (überholt: written into its node, P11-B14)
    const bodyTouch = (id: string) => page.locator(`${SCENE} [data-itemid="${id}"]`).evaluate((n) => getComputedStyle(n.parentElement!).touchAction);
    expect(await bodyTouch(pick.id)).toBe('pan-x pan-y');
    await page.keyboard.type('RR');
    await page.keyboard.press('Enter');
    await expect(page.locator(`${SCENE} [data-itemid="${pick.id}"]`)).toContainText('QQRR');
    // and back: stopping to scroll sideways keeps a new edit as well – r14-sl1: the same card again (beside the panel only the first
    // column stands in portrait), a new edit of its title
    await expect(field).toHaveCount(0);
    // (where it stands now: beside the panel the board takes its narrow measures, the card lies left of the landscape's frozen edge)
    const nb = await boxOf(page.locator(`${SCENE} [data-itemid="${pick.id}"]`).first());
    const next = { id: pick.id, at: { x: nb.x + Math.min(40, nb.width / 3), y: nb.y + Math.min(14, nb.height / 2) } };
    await touchTap(page, next.at);
    const second = page.locator(`${SCENE} [data-itemid="${next.id}"] textarea`);
    await expect(second).toBeFocused({ timeout: 5000 });
    await page.keyboard.press('End');
    await page.keyboard.type(' WW');
    await page.setViewportSize({ width: 1024, height: 768 });
    await expect.poll(async () => (await scrollArea(page)).maxLeft).toBe(0);
    await page.waitForTimeout(400);
    await expect(second).toBeFocused();
    await expect(second).toHaveValue(/ WW$/);
    expect(await bodyTouch(next.id)).toBe('pan-y');
  });
});

test.describe('r12s/p11 decision 4 (e) at the smallest board width: touch 768 (P11-B12)', { tag: ['@tablet', '@board', '@spalten'] }, () => {
  test.use({ viewport: { width: 768, height: 1024 }, hasTouch: true });
  test('as many columns as allowed (8), scrolled sideways, a card held and dropped onto the seventh lands there, the ghost on its slot', async ({ page }) => {
    await gotoReady(page, EIGHT);
    await expect(toast(page)).toHaveCount(0, { timeout: 10_000 });
    const lanes0 = (await columnsOnScreen(page)).lanes;
    expect(lanes0, 'eight columns').toHaveLength(8);
    // the seventh column into view: its right edge at the scroll area's right edge
    const area0 = await scrollArea(page);
    await scrollSideways(page, Math.max(0, lanes0[6].x + lanes0[6].w - area0.right + 8));
    await settleScroll(page);
    const area = await scrollArea(page);
    const lanes = (await columnsOnScreen(page)).lanes;
    const target = lanes[6];
    expect(target.x, 'the seventh column right of the KW pane').toBeGreaterThan(area.x + 56);
    expect(target.x + target.w).toBeLessThanOrEqual(area.right + 1);
    // a card of a column in view left of the target, clear of the KW pane (cardOf takes cards right of FROZEN; the column just
    // right of the 56-px pane at 768 starts at 64 px)
    const source = lanes.findIndex((l, i) => i < 6 && l.x > area.x + FROZEN);
    expect(source, 'a source column left of the seventh').toBeGreaterThanOrEqual(0);
    const { id, at } = await cardOf(page, `col-${source + 1}`);
    const cdp = await page.context().newCDPSession(page);
    const to = { x: target.x + target.w / 2, y: at.y + 6 };
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
      await page.waitForTimeout(450);
      for (let i = 1; i <= 24; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x + ((to.x - at.x) * i) / 24, y: at.y + ((to.y - at.y) * i) / 24, id: 1 }] });
        await page.waitForTimeout(16);
      }
      await page.waitForTimeout(150);
      await startGhostTrace(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    await page.waitForTimeout(900);
    const ghost = await stopGhostTrace(page);
    const r = await cardRect(page, id);
    expect(r).not.toBeNull();
    expect(laneOf((await columnsOnScreen(page)).lanes, r!), 'landed in the seventh column').toBe(6);
    expect(ghost).not.toBeNull();
    expect(Math.abs(ghost!.x - r!.x), `ghost on the slot (${ghost!.x} vs ${r!.x})`).toBeLessThanOrEqual(1);
    expect(Math.abs(ghost!.y - r!.y)).toBeLessThanOrEqual(1);
  });
});

test.describe('r12s/p11 sideways scroll, mouse 1440 – keyboard, selection, edges', { tag: ['@desktop', '@board', '@spalten'] }, () => {
  test('keyboard drag: a lifted card stepped into the columns beyond the edge brings them into view (requirement 1)', async ({ page }) => {
    await gotoReady(page, EIGHT);
    await expect(toast(page)).toHaveCount(0, { timeout: 10_000 });
    expect((await scrollArea(page)).left).toBe(0);
    const { id } = await cardOf(page, 'col-6');
    await page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`).focus();
    await settleScroll(page);
    await page.keyboard.press('Space');
    for (let step = 0; step < 2; step++) {
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(250);
      await settleScroll(page);
      const r = await cardRect(page, id);
      expect(r, 'the lifted card').not.toBeNull();
      expect(r!.x, `step ${step + 1}: clear of the KW pane`).toBeGreaterThanOrEqual(FROZEN);
      expect(r!.x + r!.w, `step ${step + 1}: inside the window`).toBeLessThanOrEqual(1440);
    }
    expect((await scrollArea(page)).left, 'the board scrolled sideways with the card').toBeGreaterThan(50);
    await page.keyboard.press('Space');
    await page.waitForTimeout(600);
    expect(laneOf((await columnsOnScreen(page)).lanes, (await cardRect(page, id))!), 'dropped in the eighth column').toBe(7);
    // back to the first column: the board follows to the left
    await page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`).focus();
    await page.keyboard.press('Space');
    for (let i = 0; i < 7; i++) {
      await page.keyboard.press('ArrowLeft');
      await page.waitForTimeout(200);
    }
    await settleScroll(page);
    const r = await cardRect(page, id);
    expect(r!.x).toBeGreaterThanOrEqual(FROZEN);
    await page.keyboard.press('Escape');
  });

  test('a selection beyond the right edge (deep link) is brought into view sideways', async ({ page }) => {
    await gotoReady(page, EIGHT);
    await scrollSideways(page, END);
    await settleScroll(page);
    const { id } = await cardOf(page, 'col-8');
    await gotoReady(page, `${EIGHT}&item=${id}`);
    await page.waitForTimeout(700);
    await settleScroll(page);
    const r = await cardRect(page, id);
    const area = await scrollArea(page);
    expect(area.left, 'scrolled sideways to the selection').toBeGreaterThan(0);
    expect(r!.x).toBeGreaterThanOrEqual(area.x + FROZEN);
    expect(r!.x + r!.w).toBeLessThanOrEqual(area.right + 0.5);
  });

  test('the right edge shows a soft shadow while columns lie beyond it, the KW pane while columns lie under it', async ({ page }) => {
    await gotoReady(page, EIGHT);
    const shadows = () =>
      page.evaluate((scene) => {
        const end = document.querySelector<HTMLElement>(`${scene} [data-edgeend]`)!;
        const area = end.parentElement!.parentElement!;
        const endStrip = end.firstElementChild as HTMLElement;
        const start = [...area.querySelectorAll<HTMLElement>('div')].find((d) => getComputedStyle(d).boxShadow.startsWith('rgba') && getComputedStyle(d).boxShadow.includes(' 8px 0px 12px -8px'))!;
        return { end: Number(getComputedStyle(endStrip).opacity), endX: end.getBoundingClientRect().left, start: Number(getComputedStyle(start).opacity) };
      }, SCENE);
    let s = await shadows();
    expect(s.end, 'at the start: columns lie beyond the right edge').toBe(1);
    expect(s.start, 'nothing under the KW pane yet').toBe(0);
    expect(s.endX, 'the end shadow stands at the right edge').toBe((await scrollArea(page)).right);
    await scrollSideways(page, Math.round(END / 2));
    await settleScroll(page);
    s = await shadows();
    expect([s.start, s.end]).toEqual([1, 1]);
    await scrollSideways(page, END);
    await settleScroll(page);
    s = await shadows();
    expect([s.start, s.end], 'at the end').toEqual([1, 0]);
  });

  test('edit mode: a head dragged against the right edge scrolls the board and lands in the last place (Rand-Verweilen) – no render while it scrolls; the compartments row’s name stays in the pane', async ({ page }) => {
    await installRenderCounter(page, ['Board', 'WeekRowImpl', 'CardImpl', 'ColumnHeaderImpl', 'CellBackgroundImpl', 'AddFieldImpl', 'Topbar']);
    await gotoReady(page, EIGHT);
    await expect(toast(page)).toHaveCount(0, { timeout: 10_000 });
    await spaltenBearbeitenUmschalten(page);
    await expect(page.getByRole('button', { name: 'Fertig' })).toBeVisible();
    await page.waitForTimeout(400);
    // r12fs/fs4: the row's name instead of the legend (P11-B5)
    expect((await rowLabelInPane(page, FROZEN)).right, 'the row’s name ends inside the pane').toBeLessThanOrEqual(FROZEN);
    const before = await page.evaluate((scene) => [...document.querySelectorAll(`${scene} [data-colhead]`)].map((h) => ({ id: h.getAttribute('data-colhead')!, x: h.getBoundingClientRect().left })).sort((a, b) => a.x - b.x).map((h) => h.id), SCENE);
    const head = (await columnsOnScreen(page)).heads[1];
    // grab the head by its middle (the name field pulls the column while it is not focused, r12s/p12)
    const from = { x: head.x + head.w / 2, y: head.y + head.h / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    let p = await moveTo(page, from, { x: from.x + 20, y: from.y }, 5);
    // lifted (the lift itself renders the header once): from here on nothing renders while the board scrolls under the head
    await page.waitForTimeout(300);
    expect(await startRenderCount(page)).toBeGreaterThan(20);
    p = await moveTo(page, p, { x: 1428, y: from.y }, 30);
    await dwell(page, p, 3000, async () => (await scrollArea(page)).left >= END);
    expect((await scrollArea(page)).left, 'the board scrolled to the end under the head').toBe(END);
    const counts = await readRenderCount(page);
    // once the head stops at the last slot the pointer runs on over the heads: a Pressable there changes its hover (RN-Web renders
    // the button, none of the board's components) – as with the card's band above
    expect(counts.commits, `commits while the head scrolls the board ${JSON.stringify(counts)}`).toBeLessThanOrEqual(2);
    expect(counts, `renders while the head scrolls the board ${JSON.stringify(counts)}`).toEqual({ commits: counts.commits, Board: 0, WeekRowImpl: 0, CardImpl: 0, ColumnHeaderImpl: 0, CellBackgroundImpl: 0, AddFieldImpl: 0, Topbar: 0 });
    await page.waitForTimeout(150);
    await page.mouse.up();
    await page.waitForTimeout(1200);
    const after = await page.evaluate((scene) => [...document.querySelectorAll(`${scene} [data-colhead]`)].map((h) => ({ id: h.getAttribute('data-colhead')!, x: h.getBoundingClientRect().left })).sort((a, b) => a.x - b.x).map((h) => h.id), SCENE);
    expect(after, 'the second column moved to the last place').toEqual([...before.slice(0, 1), ...before.slice(2), before[1]]);
    await expect(page.getByRole('button', { name: 'Fertig' })).toBeVisible();
  });
});

test.describe('r12s/p11 sideways scroll with classic scroll bars (Windows Chrome), mouse 1440', { tag: ['@desktop', '@board', '@spalten'] }, () => {
  // Playwright hides the scroll bars by default (--hide-scrollbars); Robin's Chrome on Windows draws 15-px bars inside the area.
  // A launch option cannot change inside a describe (it forces a new worker): this test starts its own Chrome with the bars.
  test('Rand-Verweilen reaches the true end beside the bar and the card lands in the eighth column (P11-B7)', async ({ baseURL }) => {
    const own = await chromium.launch({ channel: 'chrome', ignoreDefaultArgs: ['--hide-scrollbars'] });
    const errors: string[] = [];
    try {
      const context = await own.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-AT', timezoneId: 'Europe/Vienna', baseURL });
      const page = await context.newPage();
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(e.message));
      await freezeDevServer(page);
      await fixClock(page);
      await bandToTheTrueEnd(page);
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    } finally {
      await own.close();
    }
    expect(errors, 'console or page errors').toEqual([]);
  });
});

/** With classic scroll bars: the edge band ends at the bar, the drag reaches the true end, the end shadow stands at the bar. */
async function bandToTheTrueEnd(page: Page): Promise<void> {
  await gotoReady(page, EIGHT);
  await expect(toast(page)).toHaveCount(0, { timeout: 10_000 });
  const area = await scrollArea(page);
  const bars = await page.evaluate((scene) => {
    let n = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`)!.parentElement;
    while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
    return { right: n!.offsetWidth - n!.clientWidth, bottom: n!.offsetHeight - n!.clientHeight };
  }, SCENE);
  // a Chrome that draws overlay bars has nothing to show here: reported as skipped, not as passed (the check of the console
  // errors after the helper is skipped with it)
  test.skip(bars.right === 0, 'overlay scroll bars: nothing to check beside the bar');
  // the whole columns fill the width beside the bar (decision 4 (c)): 177 px with a 15-px bar, seven whole, the eighth beyond it
  const lanes0 = (await columnsOnScreen(page)).lanes;
  const view = 1440 - bars.right;
  expect(lanes0.filter((l) => l.x + l.w <= view), 'seven whole columns beside the bar').toHaveLength(7);
  expect(lanes0[7].x, 'the eighth begins at the bar or beyond').toBeGreaterThanOrEqual(view);
  expect(area.maxLeft, 'the bar takes room: the content goes further than without it').toBe(88 + 32 + 8 * lanes0[0].w + 7 * 12 - view);
  const first = await cardOf(page, 'col-2');
  await page.mouse.move(first.at.x, first.at.y);
  await page.mouse.down();
  let p = await moveTo(page, first.at, { x: first.at.x + 30, y: first.at.y + 4 }, 6);
  // the right band ends at the bar's left edge
  p = await moveTo(page, p, { x: 1440 - bars.right - 8, y: p.y }, 30);
  await dwell(page, p, 3000, async () => (await scrollArea(page)).left >= area.maxLeft);
  expect((await scrollArea(page)).left, 'scrolled to the true end').toBe(area.maxLeft);
  const lanes = (await columnsOnScreen(page)).lanes;
  p = await moveTo(page, p, { x: lanes[7].x + lanes[7].w / 2, y: p.y }, 10);
  await page.waitForTimeout(200);
  await page.mouse.up();
  await page.waitForTimeout(900);
  expect(laneOf((await columnsOnScreen(page)).lanes, (await cardRect(page, first.id))!), 'landed in the eighth column').toBe(7);
  // the right edge's shadow stands at the bar, not under it
  await scrollSideways(page, 0);
  await settleScroll(page);
  const endX = await page.evaluate((scene) => document.querySelector(`${scene} [data-edgeend]`)!.getBoundingClientRect().left, SCENE);
  expect(endX).toBe(1440 - bars.right);
}
