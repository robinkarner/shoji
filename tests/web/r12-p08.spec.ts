// r12s/p08: the details side panel – ONE building block (useSidePanel/DetailsSide) in every view, at r12s/p08 LEFT of the board
// and of the calendar (N037; overturned for both by r13-g5 and r13-g6, below), only open or closed (no collapsed strip, N038 Punkt 8), „Schließen“ (X) and Esc
// clear the selection, state after a reload, first frame of the glide without a jump, content mounted before the hull takes its
// width (L-28), no render per frame. N046: the panel opens WITH the click –
// no 380-ms delay; heavy parts (document) mount once the panel stands open; a slow second click still edits the title of the
// first-clicked card although the board glided away. Overlay (1024–1327 px): one side per view (then left, now right), slides in
// with the one duration and curve; route (phone): one „Schließen“, no strip.
// r13-g5 (N083 V389, N095 V408): on the
// BOARD the panel stands on the right since then – in flow and as the overlay; the board's cases here are the mirror of the
// earlier ones (hull flush right, the last head's right edge in step with the hull, the overlay from the right edge). r13-g6
// (G6-E1, the same words of Robin): the CALENDAR's panel stands on the right as well – tray | grid | details; its cases here are
// mirrored the same way (hull flush right, the calendar's head and grid left of it, the overlay at the right edge).

import type { Locator, Page } from '@playwright/test';

import { boxOf, CLICK_HOLD_MS, expect, gotoReady, installRenderCounter, onScreen, readRenderCount, startRenderCount, test, timedMouse, waitReady, isTimingRun, timingBound, TIMING_TWINS } from './fixtures';
import { boardBesidePanel, boardPanelRight } from './leisteSeite';

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
/**
 * r13-gk5 (SPEZ-N195 §5.2, §7.1): the tray's handle in the calendar's head names its count – –
 * and shows only its symbol and the number. Überholt durch N195: der Knopf „Ablage ausklappen“ mit dem Text „Ablage · 4 offen“.
 */
const TRAY_HANDLE = /^Ablage ausklappen · \d+ offen$/;
const hull = (page: Page) => page.locator(`${SCENE} [data-side="details"]`);
const details = (page: Page) => page.locator(`${SCENE} [data-panel="details"]`);
const closeBtn = (page: Page) => page.getByRole('button', { name: 'Schließen', exact: true });
const lastHead = (page: Page) => page.locator(`${SCENE} [aria-label^="Spalte "]`).last();
const inlineInput = (page: Page) => page.getByRole('textbox', { name: 'Titel bearbeiten' });
const overlay = (page: Page) => page.locator('[data-overlay="details"]');
/** r14-sl1 (E17): the open panel at 1440 px – the narrow stage, 384 (überholt: 24 % of the window, 346). */
const PANEL_W_1440 = 384;
/** r14-sl1 (E17): the calendar's overlay up to 1327 px – the narrow stage, 384 (überholt: INSPECTOR_WIDTH, 320). */
const OVERLAY_W = 384;
/**
 * Board renders while the details open or close (r12c/p15-test, Anf. 2): the new width and the deferred relayout – measured 2 –
 * plus one in reserve (the bound of the order: at most 3 per opening; Paket 8+9 measured 3).
 */
const BOARD_RENDERS_PER_GLIDE = 3;
/** r14-gl1 (G-E8): one glide (webTransition, BM-09) – the board's heads lie under the hull at most this long. */
const GLIDE_MS = 260;

async function pickCard(page: Page) {
  return onScreen(page.locator(`${SCENE} [data-itemid]`), { inset: { top: 230, bottom: 160, left: 420 } });
}

/** A block of the visible calendar page left of the future details (r13-g6: they open on the right, the grid narrows there). */
async function pickBlock(page: Page): Promise<Locator> {
  return onScreen(page.locator(CUR).locator('[data-itemid][data-calhover]'), { inset: { top: 260, bottom: 40, right: 420 } });
}

/**
 * r13-u2 (U-E7, N069): in the calendar a click opens the block's detail card, the panel opens on the key I (or „Details“ in
 * the card). These tests follow the panel – the way to it changed, what they measure did not.
 */
async function openPanel(page: Page, block: Locator): Promise<void> {
  await block.click();
  await expect(page.locator(`${SCENE} [data-detailcard]`)).toHaveCount(1);
  // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item
  await page.keyboard.press('Escape');
  await page.keyboard.press('i');
}

async function hullWidth(page: Page): Promise<number> {
  return hull(page).evaluate((el) => Math.round(el.getBoundingClientRect().width));
}

interface Frame {
  t: number;
  /** Width of the hull. */
  w: number;
  /** Board: left edge of the first column head; calendar: width of the first day column of the visible page. */
  head: number;
  /** Board (r13-g5): right edge of the last column head, and the hull's left edge (-1 without a hull). */
  lastRight: number;
  hullLeft: number;
  /**
   * Board (r14-gl1, G-E8): the last head reaches past the hull's left edge and is drawn over the hull there – the hit test at the
   * hull's inner edge, at the head's height, finds no part of the hull (false while nothing reaches under the hull).
   */
  over?: boolean;
  /** The details content is mounted. */
  mounted: boolean;
}

/** Per frame during `action` and `ms` after it: hull width, head position / day column width, content mounted. */
async function recordFrames(page: Page, kind: 'board' | 'calendar', action: () => Promise<void>, ms: number): Promise<Frame[]> {
  await page.evaluate((k) => {
    const w = window as unknown as { __pf: Frame[]; __pfOn: boolean };
    w.__pf = [];
    w.__pfOn = true;
    const tick = () => {
      if (!w.__pfOn) return;
      const scene = document.querySelector('[data-tabscene="active"]');
      const hullEl = scene?.querySelector('[data-side="details"]');
      let head = -1;
      let lastRight = -1;
      let over = false;
      if (k === 'board') {
        const heads = scene ? scene.querySelectorAll('[aria-label^="Spalte "]') : [];
        const h = heads[0];
        head = h ? Math.round(h.getBoundingClientRect().left * 10) / 10 : -1;
        const last = heads[heads.length - 1];
        const lr = last ? last.getBoundingClientRect() : null;
        lastRight = lr ? Math.round(lr.right * 10) / 10 : -1;
        // r14-gl1 (G-E8): a head under the hull is clipped by the board's scroll area – the hull's inner edge shows the hull (or its
        // edge zone for the mouse, PanelEdge `data-paneledge="details"`, which lies over that edge on purpose)
        const hr = hullEl ? hullEl.getBoundingClientRect() : null;
        if (lr && hr && hr.width >= 4 && lr.right > hr.left + 1) {
          const hit = document.elementFromPoint(hr.left + 2, lr.top + lr.height / 2);
          over = !!hit && !hit.closest('[data-side="details"], [data-paneledge="details"]');
        }
      } else {
        const pages = scene ? scene.querySelectorAll('[data-calpage="current"]') : [];
        const cur = pages[pages.length - 1];
        head = cur?.children[0] ? Math.round(cur.children[0].getBoundingClientRect().width * 10) / 10 : -1;
      }
      w.__pf.push({
        t: performance.now(),
        w: hullEl ? Math.round(hullEl.getBoundingClientRect().width * 10) / 10 : -1,
        head,
        lastRight,
        hullLeft: hullEl ? Math.round(hullEl.getBoundingClientRect().left * 10) / 10 : -1,
        mounted: !!scene?.querySelector('[data-panel="details"]'),
        over,
      });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, kind);
  await action();
  await page.waitForTimeout(ms);
  return page.evaluate(() => {
    const w = window as unknown as { __pf: Frame[]; __pfOn: boolean };
    w.__pfOn = false;
    return w.__pf;
  });
}

interface TopsFrame {
  t: number;
  /**
   * Top of the „Aktionen“ eyebrow in the details (−1: not mounted) – the section right above the documents; until r13-g9 the
   * eyebrow „Kurznotiz“ stood there (the note moved under the title, without a heading).
   */
  note: number;
  /** Top of the hint line below the document (−1: not mounted). */
  hint: number;
  /** The document's frame is still waiting for its content. */
  pending: boolean;
}

/** Per frame during `action` and `ms` after it: vertical positions inside the details (P08-B11). */
async function recordDetailTops(page: Page, action: () => Promise<void>, ms: number): Promise<TopsFrame[]> {
  await page.evaluate(() => {
    const w = window as unknown as { __dt: TopsFrame[]; __dtOn: boolean };
    w.__dt = [];
    w.__dtOn = true;
    const tick = () => {
      if (!w.__dtOn) return;
      const panel = document.querySelector('[data-tabscene="active"] [data-panel="details"]');
      // the section title is an Eyebrow (upper-cased text)
      const note = panel ? Array.from(panel.querySelectorAll('*')).find((el) => el.children.length === 0 && el.textContent === 'AKTIONEN') : null;
      const hint = panel?.querySelector('[data-detailshint="1"]');
      w.__dt.push({
        t: performance.now(),
        note: note ? Math.round(note.getBoundingClientRect().top * 10) / 10 : -1,
        hint: hint ? Math.round(hint.getBoundingClientRect().top * 10) / 10 : -1,
        pending: !!panel?.querySelector('[data-docpending="1"]'),
      });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await action();
  await page.waitForTimeout(ms);
  return page.evaluate(() => {
    const w = window as unknown as { __dt: TopsFrame[]; __dtOn: boolean };
    w.__dtOn = false;
    return w.__dt;
  });
}

/**
 * The glide starts with a single frame step (≤ 15 % of the way, requirement 6), the content is mounted before the width changes
 * (L-28), the heads / day columns move in the same frame as the hull (one frame of lag at most), and there are intermediate widths.
 * `sameFrame` (r12c/p15-test, Anf. 4): the first step is measured at the production export instead – at the dev server under load
 * the glide's first frame is a long one, and Chrome dates the transition back to its start (L-33): 26–48 % there under two
 * workers, 5.6–6.4 % at the export (Nachweis p15-test, export-first-step.cjs). The dev spec then checks what no frame rate
 * changes: the content is mounted before the first step, hull and heads / day columns start in the very same frame, and the hull
 * glides (an intermediate width) instead of snapping.
 * `right` (r13-g5, the board's panel on the right, N083/V408): the mirror – the board's left part stands still, so the
 * moving edge is the last head's right one; it moves in the same frame as the hull, and in no frame does the hull cover it (its
 * right edge at most 1 px right of the hull's left edge – R13-G5-B1: the board's deferred relayout started a frame after the hull).
 * `together` (1.1-WN-GP2, N046, N367; überholt: `hullFirst`, r14-gl1 G-E8 Weg b –
 * the heads rested until the hull stood, then ordered themselves: two movements, Gebrauchsprobe GP-14): the hull glides from its first
 * frame (G-E10); the heads start while it glides (`startsWhileGliding`, the @timing twin – after the frame that draws the board's
 * layout) and end with it: they stand at most `fromStandMs` after the hull, order themselves within `reorderMs`, pass through at
 * least `between` intermediate places (a glide, no jump) and, in the @timing twin, their first step is at most `firstStepPct` of the
 * way; a head under the hull is never drawn over it, and at the end the last head's right edge stands at most 1 px right of the
 * hull's left edge.
 */
function checkFirstFrame(
  name: string,
  frames: Frame[],
  from: number,
  to: number,
  opts: { sameFrame?: boolean; right?: boolean; together?: { startsWhileGliding: boolean; reorderMs: number; fromStandMs: number; between: number; firstStepPct: number | null } } = {},
): void {
  const total = Math.abs(to - from);
  let iFirst = -1;
  for (let i = 1; i < frames.length; i++) {
    if (Math.abs(frames[i].w - frames[i - 1].w) > 0.5) {
      iFirst = i;
      break;
    }
  }
  expect(iFirst, `${name}: die Hülle bewegt sich (${frames.map((f) => f.w).join(' ')})`).toBeGreaterThan(0);
  const firstStep = Math.abs(frames[iFirst].w - frames[iFirst - 1].w);
  if (!opts.sameFrame) expect((100 * firstStep) / total, `${name}: erster Schritt in % des Wegs (${frames.map((f) => f.w).join(' ')})`).toBeLessThanOrEqual(15);
  expect(frames[iFirst - 1].mounted, `${name}: Inhalt vor dem ersten Breitenschritt montiert`).toBe(true);
  const edgeOf = (f: Frame) => (opts.right ? f.lastRight : f.head);
  const headBefore = edgeOf(frames[iFirst - 1]);
  const headMoved = frames.findIndex((f, i) => i >= iFirst && Math.abs(edgeOf(f) - headBefore) > 0.5);
  expect(headMoved, `${name}: Spaltenköpfe bzw. Tagesspalten bewegen sich (${frames.map(edgeOf).join(' ')})`).toBeGreaterThanOrEqual(iFirst);
  if (opts.together) {
    // 1.1-WN-GP2: the heads glide while the hull glides and end with it; never drawn over the hull, free at the end
    const iHullEnd = frames.findIndex((f, i) => i >= iFirst && Math.abs(f.w - to) <= 0.5);
    expect(iHullEnd, `${name}: die Hülle erreicht ihre Endbreite (${frames.map((f) => f.w).join(' ')})`).toBeGreaterThan(0);
    if (opts.together.startsWhileGliding) expect(headMoved, `${name}: die Köpfe gleiten, während die Hülle gleitet (Kopf ab Frame ${headMoved}, Hülle steht ab ${iHullEnd})`).toBeLessThanOrEqual(iHullEnd);
    let headLast = headMoved;
    for (let i = headMoved + 1; i < frames.length; i++) if (Math.abs(edgeOf(frames[i]) - edgeOf(frames[i - 1])) > 0.5) headLast = i;
    const reorder = frames[headLast].t - frames[headMoved].t;
    expect(Math.round(reorder), `${name}: die Köpfe ordnen sich in höchstens einer Gleitdauer (${frames.map(edgeOf).join(' ')})`).toBeLessThanOrEqual(opts.together.reorderMs);
    // measured from the hull standing (R14-GL1-B3, N024), and the heads glide – intermediate places,
    // not one jump (a jump over one frame has a reorder time of 0 and passed the bound above)
    const fromStand = frames[headLast].t - frames[iHullEnd].t;
    expect(Math.round(fromStand), `${name}: die Köpfe stehen spätestens ${opts.together.fromStandMs} ms nach der Hülle (${frames.map((f) => `${Math.round(f.t)}:${edgeOf(f)}`).join(' ')})`).toBeLessThanOrEqual(opts.together.fromStandMs);
    const startEdge = edgeOf(frames[headMoved - 1]);
    const endEdge = edgeOf(frames[headLast]);
    const way = Math.abs(endEdge - startEdge);
    const between = frames.slice(headMoved, headLast).filter((f) => Math.abs(edgeOf(f) - startEdge) > 1 && Math.abs(edgeOf(f) - endEdge) > 1).length;
    expect(between, `${name}: die Köpfe gleiten über Zwischenlagen (${frames.map(edgeOf).join(' ')})`).toBeGreaterThanOrEqual(opts.together.between);
    if (opts.together.firstStepPct !== null && way > 1) {
      const step = (100 * Math.abs(edgeOf(frames[headMoved]) - startEdge)) / way;
      expect(Math.round(step), `${name}: erster Schritt der Köpfe in % des Wegs (${frames.map(edgeOf).join(' ')})`).toBeLessThanOrEqual(opts.together.firstStepPct);
    }
    expect(frames.filter((f) => f.over).map((f) => `${f.lastRight}>${f.hullLeft}`), `${name}: nie ein Kopf über der Hülle`).toEqual([]);
    const end = frames[frames.length - 1];
    expect(end.lastRight, `${name}: am Ende steht der letzte Kopf links der Hülle`).toBeLessThanOrEqual(end.hullLeft + 1);
  } else expect(headMoved - iFirst, `${name}: Spaltenköpfe bzw. Tagesspalten gleiten mit der Hülle (Verzug in Frames)`).toBeLessThanOrEqual(opts.sameFrame ? 0 : 1);
  if (opts.right && !opts.together) {
    const covered = frames.filter((f) => f.hullLeft >= 0 && f.lastRight >= 0 && f.lastRight > f.hullLeft + 1);
    expect(covered.map((f) => `${f.lastRight}>${f.hullLeft}`), `${name}: die Hülle deckt den letzten Kopf in keinem Frame ab`).toEqual([]);
  }
  // the end widths and at least three (sameFrame: one) in between
  expect(new Set(frames.map((f) => f.w)).size, `${name}: Zwischenbreiten`).toBeGreaterThan(opts.sameFrame ? 2 : 4);
  const lo = Math.min(from, to) - 1;
  const hi = Math.max(from, to) + 1;
  expect(frames.filter((f) => f.w >= 0 && (f.w < lo || f.w > hi)).slice(0, 3), `${name}: Breite außerhalb ${from}–${to}`).toEqual([]);
}

// r13-g5: on the right since N083/V408 (before: left, N037)
test.describe('Details side panel on the board: right, open or closed only (desktop 1440 × 900)', { tag: ['@desktop', '@details', '@board'] }, () => {
  // r13-kl1 (KL1-E6): these cases use the board’s details on the right as their setting (left: leiste-seite.spec.ts)
  test.beforeEach(async ({ page }) => {
    await boardPanelRight(page);
  });
  test('opens right of the board with its full width; one „Schließen“ button, no strip', { tag: '@smoke' }, async ({ page }) => {
    await gotoReady(page, '/');
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
    expect(await hullWidth(page)).toBe(0);
    const card = await pickCard(page);
    await card.click();
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    const h = await boxOf(hull(page));
    expect(h.x + h.width, 'Hülle am rechten Rand').toBe(page.viewportSize()!.width);
    // r14-gl1 (G-E8 Weg b): the board orders itself once the hull stands – it ends left of the panel
    await expect.poll(async () => { const last = await boxOf(lastHead(page)); return last.x + last.width; }, { message: 'das Board steht links der Leiste' }).toBeLessThanOrEqual(h.x);
    await expect(details(page)).toHaveCount(1);
    await expect(closeBtn(page)).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^(Zuklappen|Aufklappen)/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Aufklappen:/ })).toHaveCount(0);
  });

  for (const via of ['Schließen', 'Esc'] as const) {
    for (const twin of TIMING_TWINS) test(twin.title(`${via} closes: selection cleared, address without ?item=, the hull glides shut with its content standing`), twin.details(), async ({ page }) => {
      await gotoReady(page, '/');
      const card = await pickCard(page);
      const id = await card.getAttribute('data-itemid');
      await card.click();
      await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
      await expect.poll(() => new URL(page.url()).search).toBe(`?item=${id}`);
      // r12s/p10 (N024): the click opened the title in the card – the first Esc ends that edit (the details stay)
      if (via === 'Esc') {
        await page.keyboard.press('Escape');
        await expect(card.locator('textarea')).toHaveCount(0);
        expect(await hullWidth(page)).toBe(PANEL_W_1440);
      }
      const frames = await recordFrames(page, 'board', () => (via === 'Esc' ? page.keyboard.press('Escape') : closeBtn(page).click()), 900);
      await expect(card).not.toHaveAttribute('aria-label', /ausgewählt/);
      await expect.poll(() => new URL(page.url()).search).toBe('');
      await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
      expect(await hullWidth(page)).toBe(0);
      await expect(details(page)).toHaveCount(0);
      // the content stood still while the hull glided shut: mounted in every frame with an intermediate width
      const gliding = frames.filter((f) => f.w > 0.5 && f.w < PANEL_W_1440 - 0.5);
      expect(gliding.length, `Frames beim Zugleiten (${frames.map((f) => f.w).join(' ')})`).toBeGreaterThan(timingBound(4, 0));
      expect(gliding.every((f) => f.mounted), 'Inhalt bleibt beim Zugleiten montiert').toBe(true);
    });
  }

  test('state after a reload: the address with ?item= opens the panel on the right with that item', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await pickCard(page);
    const id = await card.getAttribute('data-itemid');
    const title = (await card.getAttribute('aria-label'))!.split(',')[0];
    await card.click();
    await expect.poll(() => new URL(page.url()).search).toBe(`?item=${id}`);
    await page.reload();
    await waitReady(page);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    const reloaded = await boxOf(hull(page));
    expect(reloaded.x + reloaded.width).toBe(page.viewportSize()!.width);
    // the title in the details is a button until edited (round 10: „Titel ändern: …“)
    await expect(details(page).getByRole('button', { name: `Titel ändern: ${title}` })).toBeVisible();
    await expect(page.locator(`${SCENE} [data-itemid="${id}"]`).first()).toHaveAttribute('aria-label', /ausgewählt/);
  });

  // 1.1-WN-GP2 (N046, N367; überholt: r14-gl1 G-E8 Weg b, Gebrauchsprobe GP-14 – two
  // movements, the right column under the panel ≈ 0.5 s): the hull from the tap on, the heads glide while it glides and end with it;
  // a timing twin since the bounds in ms depend on the frame rate – the normal run checks only that the reordering ends (2 s)
  for (const twin of TIMING_TWINS) test(twin.title('first frame without a jump: opening and closing start with one frame step, content before width, hull and board in one glide'), twin.details(), async ({ page }) => {
    await gotoReady(page, '/');
    const card = await pickCard(page);
    const open = await recordFrames(page, 'board', () => card.click(), 1300);
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    // r12c/p15-test (Anf. 4): the first step at the production export (5.4–6.4 %; here under two workers up to 30 %, L-33), at
    // the dev server the same-frame start (checkFirstFrame)
    // r13-g5: the panel on the right – the last head's right edge moves. 1.1-WN-GP2: the heads start while the hull glides and stand
    // at most two frames and the shortest catch-up glide (120 ms, webTransition CATCH_UP_MIN_MS) after it; at least four
    // intermediate places in the twin (a 120-ms glide has seven frames; two under load), the first step at most 40 % of the way
    const together = {
      startsWhileGliding: isTimingRun(),
      reorderMs: timingBound(GLIDE_MS + 34, 2000),
      fromStandMs: timingBound(120 + 34, 2000),
      between: timingBound(4, 2),
      firstStepPct: timingBound<number | null>(40, null),
    };
    checkFirstFrame('Öffnen', open, 0, PANEL_W_1440, { sameFrame: true, right: true, together });
    // r12s/p10: the first Esc ends the title edit the click opened in the card, the second closes
    await page.keyboard.press('Escape');
    const close = await recordFrames(page, 'board', () => page.keyboard.press('Escape'), 1300);
    expect(await hullWidth(page)).toBe(0);
    checkFirstFrame('Schließen', close, PANEL_W_1440, 0, { sameFrame: true, right: true, together });
  });

  test('no render per frame: the board renders only for the relayout when opening and closing', async ({ page }) => {
    await installRenderCounter(page, ['Board', 'BoardScreen', 'DetailsSide', 'Inspector']);
    await gotoReady(page, '/');
    const card = await pickCard(page);
    await startRenderCount(page);
    const openFrames = await recordFrames(page, 'board', () => card.click(), 500);
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    const open = await readRenderCount(page);
    // the glide spans ≈ 16 frames (260 ms); the board renders for the new width and the deferred relayout only. r12c/p15-test:
    // a fixed bound instead of „fewer than every second glide frame“ – that one followed the frame rate (under two workers 8
    // glide frames allowed 3, at 60 fps 7) and hid the renders of setState updaters that returned the same state (measured
    // 6 per opening before, 2 after; Nachweis p15-test). The glide itself only has to happen (intermediate widths).
    const openGlide = openFrames.filter((f) => f.w > 0.5 && f.w < PANEL_W_1440 - 0.5).length;
    expect(openGlide, 'Gleit-Frames beim Öffnen').toBeGreaterThan(1);
    expect(open.Board, `Board-Renders beim Öffnen ${JSON.stringify(open)} bei ${openGlide} Gleit-Frames`).toBeLessThanOrEqual(BOARD_RENDERS_PER_GLIDE);
    expect(open.BoardScreen, `Hüllen-Renders beim Öffnen ${JSON.stringify(open)}`).toBeLessThanOrEqual(8);
    // r12s/p10: the first Esc ends the title edit the click opened in the card, the second closes
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    await startRenderCount(page);
    const closeFrames = await recordFrames(page, 'board', () => page.keyboard.press('Escape'), 500);
    await expect.poll(() => hullWidth(page)).toBe(0);
    const close = await readRenderCount(page);
    const closeGlide = closeFrames.filter((f) => f.w > 0.5 && f.w < PANEL_W_1440 - 0.5).length;
    expect(closeGlide, 'Gleit-Frames beim Schließen').toBeGreaterThan(1);
    expect(close.Board, `Board-Renders beim Schließen ${JSON.stringify(close)} bei ${closeGlide} Gleit-Frames`).toBeLessThanOrEqual(BOARD_RENDERS_PER_GLIDE);
    expect(close.BoardScreen, `Hüllen-Renders beim Schließen ${JSON.stringify(close)}`).toBeLessThanOrEqual(8);
  });

  for (const twin of TIMING_TWINS) test(twin.title('opens with the click (N046): details mounted and the hull moving within 250 ms – no 380-ms delay'), twin.details(), async ({ page }) => {
    await gotoReady(page, '/');
    const card = await pickCard(page);
    await page.evaluate(() => {
      const w = window as unknown as { __press: number; __release: number };
      w.__press = 0;
      w.__release = 0;
      window.addEventListener('pointerdown', () => (w.__press = performance.now()), { capture: true, once: true });
      window.addEventListener('pointerup', () => (w.__release = performance.now()), { capture: true, once: true });
    });
    const frames = await recordFrames(page, 'board', () => card.click(), 700);
    const [t0, up] = await page.evaluate(() => {
      const w = window as unknown as { __press: number; __release: number };
      return [w.__press, w.__release];
    });
    expect(t0, 'the press was seen').toBeGreaterThan(0);
    const mounted = frames.find((f) => f.mounted);
    const moving = frames.find((f) => f.w > 0.5);
    expect(mounted, 'Details montiert').toBeTruthy();
    expect(moving, 'Hülle bewegt sich').toBeTruthy();
    const ms = (t: number) => Math.round(t);
    test.info().annotations.push({ type: 'Messung', description: JSON.stringify({ montiertAbDruck: ms(mounted!.t - t0), leisteAbDruck: ms(moving!.t - t0), druckBisLoslassen: ms(up - t0), montiertAbLoslassen: ms(mounted!.t - up), leisteAbLoslassen: ms(moving!.t - up) }) });
    // counted from the press (Nacharbeit Los 1.0.2-D): the recorder starts before it, and Playwright's checks and the trace take 43 to
    // 69 ms until the press – the app's time is ≈ 190 ms here; before the package the hull waited 380 ms (first width after ≈ 450 ms)
    // – the bound only guards against a delay coming back. Why latenz.cjs shows 66 ms for the same way (r14-pr1, measured 5 × each):
    // here it is the development build (≈ +70 ms), the trace records along (≈ +15 to 25 ms), it is the first opening after the load
    // (≈ +20 ms) and the time counts from the press, not from the release (+5 ms). Against the measured export this case takes 120 ms
    // r12c2/p15-tempo (Anf. 8): the bound in ms only in the @timing twin
    if (isTimingRun()) {
      expect(mounted!.t - t0, `Details montiert nach ms (${frames.map((f) => Math.round(f.t - t0)).join(' ')})`).toBeLessThanOrEqual(250);
      expect(moving!.t - t0, 'Hülle beginnt nach ms').toBeLessThanOrEqual(250);
    }
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
  });

  test('heavy parts wait for the glide: a skeleton of the document frame stands first, the document loads once the panel is open', { tag: '@dokument' }, async ({ page }) => {
    await gotoReady(page, '/');
    const card = await pickCard(page);
    await card.click();
    // in the first frames the document section holds a skeleton (plain views – no toolbar buttons, no text input, no database
    // load, no markdown render), P08-B11; since r13-g10 (G10-E4) the read frame without toolbar at the empty area's height
    const pending = details(page).locator('[data-docpending="1"]');
    await expect(pending).toHaveCount(1);
    await expect(details(page).getByRole('button', { name: 'Fett einfügen' })).toHaveCount(0);
    await expect(details(page).getByRole('textbox', { name: 'Dokument' })).toHaveCount(0);
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    await expect(pending).toHaveCount(0);
    // r13-g10 (G10-E3, V411): the reading took the skeleton's place – the empty area or the read
    // card; the toolbar and the field only come with a click
    await expect(details(page).locator('[data-emptyread], [data-readcard="shown"]').first()).toBeVisible();
    await expect(details(page).getByRole('button', { name: 'Fett einfügen' })).toHaveCount(0);
    await expect(details(page).getByRole('textbox', { name: 'Dokument' })).toHaveCount(0);
    // the head, title, done and category chips were there from the first frame (the title is a button until edited)
    await expect(details(page).getByRole('button', { name: /^Titel ändern: / })).toBeVisible();
    await expect(details(page).getByRole('checkbox', { name: /^Erledigt/ })).toBeVisible();
  });

  // Nachbesserung P08-B11 (N037): nothing in the details moves after the glide – the
  // time-range chips mount at once, the document's frame (r13-g10: the read frame without toolbar) stands from the first frame
  // and only its content arrives later. Measured per frame: the top of „Aktionen“ (until r13-g9 „Kurznotiz“, the section above the documents) and
  // of the hint line below the document.
  for (const where of ['board', 'calendar'] as const) {
    for (const twin of TIMING_TWINS) test(twin.title(`${where}: nothing in the details moves after the glide – „Aktionen“ and the hint line stand still (≤ 1 px) from the first frame`), twin.details(), async ({ page }) => {
      await gotoReady(page, where === 'board' ? '/' : '/calendar');
      // an item without a document: with one the read card replaces the frame once it is loaded (the one move that stays,
      // inherent to the asynchronous load) – such an item is skipped here. r13-g10: without one the empty area takes the frame's
      // place at the same height (and there is no chip row at all)
      for (let attempt = 0; attempt < 6; attempt++) {
        const target = where === 'board' ? await pickCard(page) : await pickBlock(page);
        const frames = await recordDetailTops(page, () => (where === 'board' ? target.click() : openPanel(page, target)), 700);
        await expect(details(page).locator('[data-docpending="1"]')).toHaveCount(0);
        const hasDoc = (await details(page).locator('[data-emptyread]').count()) === 0;
        if (hasDoc) {
          await page.keyboard.press('Escape');
          await expect(details(page)).toHaveCount(0);
          await page.waitForTimeout(400);
          continue;
        }
        const mounted = frames.filter((f) => f.note >= 0 && f.hint >= 0);
        expect(mounted.length, `Frames mit Details (${frames.length})`).toBeGreaterThan(timingBound(20, 2));
        expect(mounted.some((f) => f.pending) && !mounted[mounted.length - 1].pending, 'das Dokument lud innerhalb des Messfensters').toBe(true);
        const spread = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
        expect(spread(mounted.map((f) => f.note)), `Oberkante „Aktionen“ je Frame (${mounted.map((f) => f.note).join(' ')})`).toBeLessThanOrEqual(1);
        expect(spread(mounted.map((f) => f.hint)), `Oberkante der Hinweiszeile je Frame (${mounted.map((f) => f.hint).join(' ')})`).toBeLessThanOrEqual(1);
        return;
      }
      throw new Error('kein Element ohne Dokument gefunden');
    });
  }

  // P08-B11 rest (follow-up review): an item WITH a document changes once – from the write frame to the full read card, together
  // with the segment; before: frame → an EMPTY read card for ≈ 24 frames („Lesen“) → full card, two jumps
  test('an item with a document: frame → full read card in one change, never an empty read card', { tag: '@dokument' }, async ({ page }) => {
    await gotoReady(page, '/');
    const docIds: string[] = await page.evaluate(async () => {
      const ids: string[] = [];
      for (const d of await indexedDB.databases()) {
        if (!d.name) continue;
        const db = await new Promise<IDBDatabase>((res, rej) => {
          const r = indexedDB.open(d.name!);
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        });
        for (const s of Array.from(db.objectStoreNames)) {
          if (!/item_?doc/i.test(s)) continue;
          const rows = await new Promise<{ itemId?: string }[]>((res) => {
            const q = db.transaction(s).objectStore(s).getAll();
            q.onsuccess = () => res(q.result as { itemId?: string }[]);
          });
          for (const r of rows) if (r.itemId) ids.push(r.itemId);
        }
        db.close();
      }
      return ids;
    });
    expect(docIds.length, 'Elemente mit Dokument im Seed').toBeGreaterThan(0);
    // bring one of them into the middle of the board (the seed spreads them over the weeks)
    const docSel = docIds.map((id) => `${SCENE} [data-itemid="${id}"][data-inline="1"]`).join(', ');
    await page.evaluate((sel) => {
      const els = Array.from(document.querySelectorAll(sel));
      const el = els.find((e) => e.getBoundingClientRect().left > 440 && e.getBoundingClientRect().right < innerWidth - 10) ?? els[0];
      el?.scrollIntoView({ block: 'center' });
    }, docSel);
    await page.waitForTimeout(600);
    const card = await onScreen(page.locator(docSel), { inset: { top: 230, bottom: 160, left: 420 } });
    // r12c/p15-test (Anf. 4): the reader's parser first. It comes as a lazy chunk (md4c), which the dev server bundles on its first
    // request – under two workers that took over 3 s (Abnahme Los B: 203 frames of the waiting frame, then READ_PREPARE_MAX_MS gave
    // way to an empty card for 19 frames). The production export serves the chunk as a file; the cold first opening is measured
    // there (Nachweis p15-test). Here the change itself once the parser is in: frame → full read card in one step.
    await card.click();
    await expect(details(page).locator('p, h1, h2, h3, li, pre, table').first()).toBeVisible({ timeout: 30_000 });
    // the first Esc ends the title edit the click opened in the card (r12s/p10), the second closes
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(details(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    await page.evaluate(() => {
      const w = window as unknown as { __doc: { hint: number; reading: boolean; text: number; pending: boolean }[]; __docOn: boolean };
      w.__doc = [];
      w.__docOn = true;
      const tick = () => {
        if (!w.__docOn) return;
        const p = document.querySelector('[data-tabscene="active"] [data-panel="details"]');
        const hint = p?.querySelector('[data-detailshint="1"]');
        const seg = p ? Array.from(p.querySelectorAll('[aria-checked="true"], [aria-selected="true"], [aria-pressed="true"]')).map((e) => (e.textContent ?? '').trim()) : [];
        // visible text of the read card (paragraphs, headings, list items, tables, code)
        const text = p ? Array.from(p.querySelectorAll('p, h1, h2, h3, li, pre, table')).filter((e) => getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().height > 0).length : 0;
        w.__doc.push({ hint: hint ? Math.round(hint.getBoundingClientRect().top) : -1, reading: seg.includes('Lesen'), text, pending: !!p?.querySelector('[data-docpending="1"]') });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await card.click();
    await expect(details(page).getByRole('button', { name: 'Fett einfügen' })).toHaveCount(0);
    await expect(details(page).locator('[data-docpending="1"]')).toHaveCount(0, { timeout: 4000 });
    await page.waitForTimeout(300);
    const frames = await page.evaluate(() => {
      const w = window as unknown as { __doc: { hint: number; reading: boolean; text: number; pending: boolean }[]; __docOn: boolean };
      w.__docOn = false;
      return w.__doc.filter((f) => f.hint >= 0);
    });
    const trace = frames.map((f) => `${f.hint}${f.pending ? 'p' : ''}${f.reading ? 'L' : 'S'}${f.text}`).join(' ');
    expect(frames.filter((f) => f.reading && f.text === 0), `kein leeres Lese-Feld (${trace})`).toEqual([]);
    expect(frames.filter((f) => f.reading && f.pending), `„Lesen“ erst mit der Karte (${trace})`).toEqual([]);
    const changes = frames.slice(1).filter((f, i) => Math.abs(f.hint - frames[i].hint) > 1).length;
    expect(changes, `eine einzige Lageänderung der Hinweiszeile (${trace})`).toBeLessThanOrEqual(1);
  });

  // r13-g5 (mirrored): the panel grows from the right edge – a point on a card of the last column comes to lie on the details
  test('a slow second click (≈ 250 ms) edits the title of the first-clicked card although the panel came under the pointer; nothing in the panel is hit', async ({ page }) => {
    await gotoReady(page, '/');
    const vw = page.viewportSize()!.width;
    // a card of the last column whose body reaches 60 px into the future panel's place (the checkbox's 24-px area keeps clear)
    const card = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 230, bottom: 160, left: vw - PANEL_W_1440 - 260 } });
    const id = await card.getAttribute('data-itemid');
    const box = await boxOf(card);
    // r14-sl1: beside the 384-px panel the last column lies wholly in its future place – the point 30 px into the card then
    const x = Math.max(vw - PANEL_W_1440 + 60, box.x + 30);
    const y = box.y + box.height * 0.5;
    expect(x, 'the point on the card’s body, left of its checkbox').toBeLessThan(box.x + box.width - 44);
    expect(x, 'the point on the card').toBeGreaterThan(box.x + 8);
    // r12c/p15-test (L-42): the second click is stamped 200 ms after the first one's release – with Playwright's own mouse it
    // left only once the first click was handled, under load outside the 350-ms window (fixtures timedMouse). r13-g5: sent once the
    // panel stands (its moment lies in the past then, the guard judges by it) – the point lies on the details for certain
    const mouse = await timedMouse(page);
    await mouse.click(x, y, 0);
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    expect(await page.evaluate(({ px, py }) => !!document.elementFromPoint(px, py)?.closest('[data-panel="details"]'), { px: x, py: y }), 'the point lies on the details now').toBe(true);
    await mouse.click(x, y, CLICK_HOLD_MS + 200, 2);
    await mouse.detach();
    await expect(inlineInput(page)).toBeFocused();
    // the selection and the open details stay (before: the double tap cleared the selection)
    await expect.poll(() => new URL(page.url()).search).toBe(`?item=${id}`);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    // no chip or control of the panel took the second click (a hit would have shown an undo toast)
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(inlineInput(page)).toHaveCount(0);
  });
});

/** The tray sidebar hull of the calendar (`data-calside="open|closed"`; a rail does not exist any more, requirement 8). */
const trayHull = (page: Page) => page.locator(`${SCENE} [data-calside]`);
const trayRail = (page: Page) => page.locator('[data-calside="rail"], [data-calside="rail-forced"]');
/**
 * The tray outside the bar (`data-caltray`): „head“ = the button with its count in the calendar's head (P08-B15: where the bar is
 * possible), „open|closed“ = the row at the top (below the bar's window; where the bar is possible only on the user's click).
 */
const trayRow = (page: Page) => page.locator(`${SCENE} [data-caltray]`);
/** Width of the open tray sidebar at 1440 px (sidebarWidthFor: 17 %, at least 248). */
const TRAY_W_1440 = 248;
/**
 * r14-ka2 (E15, L-78): with the strip (E12) the week keeps 115 px a day beside bar and in-flow details at 1440 – the bar stays. The
 * cases of a bar crowded out by the details (K06) run at 1366 × 900: there the details (328 px) leave 107.6 px a day beside it.
 */
const CROWDED = { width: 1366, height: 900 };
/** r14-sl1 (E17): the panel at 1366 – the narrow stage, 384 (überholt: 24 %, 328). */
const PANEL_W_1366 = 384;

async function dayWidths(page: Page): Promise<number[]> {
  return page.locator(CUR).last().evaluate((el) => Array.from(el.children).map((c) => c.getBoundingClientRect().width));
}

/**
 * The tray bar glides with the details hull (r12c/p15-test, Anf. 4): intermediate widths, and its first step in the frame of the
 * hull's first step – one mechanism, one start.
 */
function trayStartsWithHull(name: string, frames: { tray: number; hull: number }[]): void {
  // the bar's 1-px edge line comes with the frame its glide starts in, where the transition still shows its start width (0 + 1)
  const slop = { tray: 1.5, hull: 0.5 };
  const firstMove = (key: 'tray' | 'hull') => frames.findIndex((f, i) => i > 0 && f[key] >= 0 && frames[i - 1][key] >= 0 && Math.abs(f[key] - frames[i - 1][key]) > slop[key]);
  const trace = frames.map((f) => `${f.tray}/${f.hull}`).join(' ');
  const hull = firstMove('hull');
  expect(hull, `${name}: die Details-Hülle bewegt sich (${trace})`).toBeGreaterThan(0);
  expect(firstMove('tray'), `${name}: die Ablage-Leiste beginnt im Frame der Details-Hülle (Ablage/Details: ${trace})`).toBe(hull);
  expect(new Set(frames.map((f) => f.tray).filter((w) => w > 0 && w < TRAY_W_1440)).size, `${name}: Zwischenbreiten (${trace})`).toBeGreaterThan(0);
}

/** Per frame during `action` and `ms` after it: width of the tray sidebar hull and of the details hull (−1: none). */
async function recordTrayFrames(page: Page, action: () => Promise<void>, ms: number): Promise<{ tray: number; hull: number }[]> {
  await page.evaluate(() => {
    const w = window as unknown as { __tf: { tray: number; hull: number }[]; __tfOn: boolean };
    w.__tf = [];
    w.__tfOn = true;
    const width = (el: Element | null | undefined) => (el ? Math.round(el.getBoundingClientRect().width * 10) / 10 : -1);
    const tick = () => {
      if (!w.__tfOn) return;
      const scene = document.querySelector('[data-tabscene="active"]');
      // r14-ka2: the hull in the drawer's form (over the grid, `data-caldrawer`) is no bar beside it – as none (−1)
      w.__tf.push({ tray: width(scene?.querySelector('[data-calside]:not([data-caldrawer])')), hull: width(scene?.querySelector('[data-side="details"]')) });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await action();
  await page.waitForTimeout(ms);
  return page.evaluate(() => {
    const w = window as unknown as { __tf: { tray: number; hull: number }[]; __tfOn: boolean };
    w.__tfOn = false;
    return w.__tf;
  });
}

interface TopFrame {
  /** Top of the date bar (first current page) and of the day body (clip of the last current page). */
  top: number;
  body: number;
  /** Widths of the details hull and of the tray bar hull (−1: none). */
  hull: number;
  bar: number;
}

/**
 * Per frame during `action` and `ms` after it – starting one frame BEFORE the action, so a jump in its very first commit counts:
 * the vertical position of the grid and the widths of both hulls (P08-B15).
 */
async function recordGridTops(page: Page, action: () => Promise<void>, ms: number): Promise<TopFrame[]> {
  await page.evaluate(() => {
    const w = window as unknown as { __gt: TopFrame[]; __gtOn: boolean };
    w.__gt = [];
    w.__gtOn = true;
    const tick = () => {
      if (!w.__gtOn) return;
      const scene = document.querySelector('[data-tabscene="active"]');
      const pages = scene ? Array.from(scene.querySelectorAll('[data-calpage="current"]')) : [];
      const clip = pages.length ? pages[pages.length - 1].parentElement?.parentElement : null;
      const r = (el: Element | null | undefined, k: 'top' | 'width') => (el ? Math.round(el.getBoundingClientRect()[k] * 10) / 10 : -1);
      w.__gt.push({ top: r(pages[0], 'top'), body: r(clip, 'top'), hull: r(scene?.querySelector('[data-side="details"]'), 'width'), bar: r(scene?.querySelector('[data-calside]:not([data-caldrawer])'), 'width') });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.waitForTimeout(80);
  await action();
  await page.waitForTimeout(ms);
  return page.evaluate(() => {
    const w = window as unknown as { __gt: TopFrame[]; __gtOn: boolean };
    w.__gtOn = false;
    return w.__gt;
  });
}

/**
 * No vertical step of the grid from one frame to the next (≤ 1 px, rounding), and the grid ends where it began – the date bar and
 * the day body. (Until r13-u2 the hour grid at 1440 checked the date bar only: the all-day row stacked below 120 px per column
 * beside the panel and the body jumped 28 px, with U2's title lines 92 px; R13-U2-B3 takes the row's form from the rest layout.)
 */
function checkGridStill(name: string, frames: TopFrame[]): void {
  expect(frames.length, `${name}: Frames`).toBeGreaterThan(timingBound(15, 2));
  const steps = (k: 'top' | 'body') => frames.slice(1).map((f, i) => Math.abs(f[k] - frames[i][k]));
  const trace = frames.map((f) => `${f.top}|${f.body}|${f.hull}|${f.bar}`).join(' ');
  expect(Math.max(...steps('top')), `${name}: größter Schritt der Datumsleiste je Frame (${trace})`).toBeLessThanOrEqual(1);
  expect(Math.max(...steps('body')), `${name}: größter Schritt des Tageskörpers je Frame (${trace})`).toBeLessThanOrEqual(1);
  expect(Math.abs(frames[frames.length - 1].top - frames[0].top), `${name}: Datumsleiste am Ende wie am Anfang`).toBeLessThanOrEqual(1);
}

// Nachbesserung P08-B9 (requirement 8, N046): the tray sidebar is open or there is none –
// beside the open details at 1440 (band axis 160 px) the open bar would leave 98 px per day (K06), so the bar glides shut; the
// details stay open. No 52-px rail, no. P08-B15 (follow-up review): the tray then stands
// in the calendar's head – the one tray button with its count, drop target „zurück in die Ablage“ – instead of a collapsed row
// of 45 px that came and went with the selection and made the whole grid jump; the grid does not move vertically any more.
// r13-g6 (G6-E1; N083 V389, N095 V408 – before, N037): the details stand on the right – tray in the head
// (left) | grid | details; the checks below are the mirror of the earlier ones (hull at the left edge, head and grid right of it)
test.describe('Details side panel in the calendar: right, after the tray and the grid (desktop 1440 × 900)', { tag: ['@desktop', '@details', '@kalender'] }, () => {
  test('opens right of the calendar: tray bar | grid | Details (r14-ka2, E15: every day keeps 110 px beside both); one „Schließen“, no strip', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
    await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
    await expect(trayRow(page)).toHaveCount(0);
    const gridTop = (await boxOf(page.locator(CUR).first())).y;
    const block = await pickBlock(page);
    await openPanel(page, block);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    // r14-ka2 (E15 with the strip of E12, L-78): beside the open details the week keeps 115 px a day with the bar – it stays open;
    // never a rail, no row. Überholt: „the bar is closed, the tray stands in the calendar's head“ (K06 with the band axis, 98 px)
    await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
    await expect.poll(() => trayHull(page).evaluate((el) => Math.round(el.getBoundingClientRect().width))).toBe(TRAY_W_1440);
    await expect(trayRail(page)).toHaveCount(0);
    await expect(trayRow(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Details schließen/ })).toHaveCount(0);
    const h = await boxOf(hull(page));
    const bar = await boxOf(trayHull(page));
    const grid = await boxOf(page.locator(CUR).last());
    expect(Math.abs(h.x + h.width - 1440), 'Hülle am rechten Rand').toBeLessThanOrEqual(1);
    expect(bar.x, 'die Ablage am linken Rand').toBeLessThanOrEqual(1);
    expect(grid.x, 'das Raster rechts der Ablage').toBeGreaterThanOrEqual(bar.x + bar.width - 1);
    expect(grid.x + grid.width, 'das Raster steht links der Details').toBeLessThanOrEqual(h.x + 1);
    expect((await boxOf(page.locator(CUR).first())).y, 'die Datumsleiste steht so hoch wie ohne Details').toBeCloseTo(gridTop, 0);
    await page.waitForTimeout(400);
    expect(Math.min(...(await dayWidths(page))), 'jede Tagesspalte ≥ 110 px neben den Details').toBeGreaterThanOrEqual(110);
    await expect(closeBtn(page)).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^(Zuklappen|Aufklappen)/ })).toHaveCount(0);
  });

  for (const twin of TIMING_TWINS) test(twin.title('Esc closes: the hull glides shut with its content standing, the tray sidebar opens again'), twin.details(), async ({ page }) => {
    await gotoReady(page, '/calendar');
    const block = await pickBlock(page);
    const id = await block.getAttribute('data-itemid');
    await openPanel(page, block);
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    await expect.poll(() => new URL(page.url()).search).toBe(`?item=${id}`);
    const frames = await recordFrames(page, 'calendar', () => page.keyboard.press('Escape'), 900);
    await expect.poll(() => new URL(page.url()).search).toBe('');
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
    expect(await hullWidth(page)).toBe(0);
    await expect(details(page)).toHaveCount(0);
    await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
    await expect(trayRow(page)).toHaveCount(0);
    const gliding = frames.filter((f) => f.w > 0.5 && f.w < PANEL_W_1440 - 0.5);
    expect(gliding.length, `Frames beim Zugleiten (${frames.map((f) => f.w).join(' ')})`).toBeGreaterThan(timingBound(4, 0));
    expect(gliding.every((f) => f.mounted), 'Inhalt bleibt beim Zugleiten montiert').toBe(true);
  });

  test('the tray sidebar glides shut and open with the details – same mechanism: intermediate widths both ways, never a rail', async ({ page }) => {
    // r14-ka2 (L-78): where the details crowd the bar out (1366, see CROWDED)
    await page.setViewportSize(CROWDED);
    await gotoReady(page, '/calendar');
    const block = await pickBlock(page);
    const shut = await recordTrayFrames(page, () => openPanel(page, block), 900);
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1366);
    const seenShut = shut.map((f) => f.tray).filter((w) => w >= 0);
    expect(seenShut[0], `startet offen (${seenShut.join(' ')})`).toBe(TRAY_W_1440);
    expect(seenShut[seenShut.length - 1], 'endet zu').toBe(0);
    // r12c/p15-test (Anf. 4): the first step (≤ 15 % of the way, like the details hull) is measured at the production export –
    // 5.6–6.5 % there; at the dev server under load the first frame of the glide is a long one (26–48 % under two workers, L-33).
    // Here what no frame rate changes: the bar glides (intermediate widths) and starts in the same frame as the details hull.
    trayStartsWithHull('Zugleiten', shut);
    await expect(trayRail(page)).toHaveCount(0);
    const open = await recordTrayFrames(page, () => page.keyboard.press('Escape'), 900);
    const seenOpen = open.map((f) => f.tray).filter((w) => w >= 0);
    expect(seenOpen[seenOpen.length - 1], 'endet offen').toBe(TRAY_W_1440);
    trayStartsWithHull('Aufgleiten', open);
    await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
  });

  // r14-ka2 (E15, L-78): crowded beside the details the head button opens the tray as the DRAWER over the grid (überholt: „the row
  // above the grid“); the grid keeps its days and place, the details stay open
  test('crowded: the head button opens the tray as the drawer over the grid while the details stay open; closed again, closing the details brings the bar back', async ({ page }) => {
    await page.setViewportSize(CROWDED);
    await gotoReady(page, '/calendar');
    const block = await pickBlock(page);
    const id = await block.getAttribute('data-itemid');
    await openPanel(page, block);
    await expect(trayRow(page)).toHaveAttribute('data-caltray', 'head');
    await page.waitForTimeout(400);
    const days = await dayWidths(page);
    await page.getByRole('button', { name: TRAY_HANDLE }).click();
    await expect(page.locator(`${SCENE} [data-caldrawer="open"]`)).toHaveCount(1);
    // the drawer carries the week's chips; the details stay open
    await expect(page.locator(`${SCENE} [data-caldrawer] [aria-label$=", Ablage"]`).first()).toBeVisible();
    await expect(closeBtn(page)).toHaveCount(1);
    await expect.poll(() => new URL(page.url()).search).toBe(`?item=${id}`);
    await page.waitForTimeout(400);
    expect(await dayWidths(page), 'the grid keeps its days under the drawer').toEqual(days);
    await page.getByRole('button', { name: /^Ablage einklappen · \d+ offen$/ }).click();
    await expect(page.locator(`${SCENE} [data-caldrawer="closed"]`)).toHaveCount(1);
    // the stored choice stayed „open“: closing the details opens the bar again
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
    await expect(trayRow(page)).toHaveCount(0);
  });

  // P08-B15: the grid never moves vertically with the details – per frame the top of the date bar and of the day body, from one
  // frame before the action on (the old collapsed row of 45 px came in the selection commit: 119 → 164 px in one frame)
  for (const twin of TIMING_TWINS) test(twin.title('the grid does not move vertically: details open (click), close (Esc) and close (X) – per frame ≤ 1 px'), twin.details(), async ({ page }) => {
    await gotoReady(page, '/calendar');
    const block = await pickBlock(page);
    checkGridStill('Details öffnen', await recordGridTops(page, () => openPanel(page, block), 700));
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    checkGridStill('Details schließen (Esc)', await recordGridTops(page, () => page.keyboard.press('Escape'), 700));
    await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
    const again = await pickBlock(page);
    checkGridStill('Details öffnen (2)', await recordGridTops(page, () => openPanel(page, again), 700));
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    checkGridStill('Details schließen (X)', await recordGridTops(page, () => closeBtn(page).click(), 700));
  });

  for (const twin of TIMING_TWINS) test(twin.title('the grid does not move vertically: the tray button closes and opens the bar (no details) – per frame ≤ 1 px, the bar glides'), twin.details(), async ({ page }) => {
    await gotoReady(page, '/calendar');
    const shut = await recordGridTops(page, () => page.getByRole('button', { name: 'Ablage einklappen', exact: true }).click(), 700);
    checkGridStill('Ablage einklappen', shut);
    expect(new Set(shut.map((f) => f.bar).filter((w) => w > 0 && w < TRAY_W_1440)).size, 'Zwischenbreiten der Leiste').toBeGreaterThan(timingBound(4, 0));
    await expect(trayRow(page)).toHaveAttribute('data-caltray', 'head');
    const reopen = await recordGridTops(page, () => page.getByRole('button', { name: TRAY_HANDLE }).click(), 700);
    checkGridStill('Ablage ausklappen', reopen);
    await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
    await expect(trayRow(page)).toHaveCount(0);
  });

  // r14-ka2 (E15, L-78): the drawer opened beside the details – no row comes or goes, the grid never moves vertically; closing
  // the details brings the stored bar back (überholt: „a row the user opened … stays“, `rowPinned`)
  for (const twin of TIMING_TWINS) test(twin.title('the drawer opened beside the details: the details close and open again – the grid does not move'), twin.details(), async ({ page }) => {
    await page.setViewportSize(CROWDED);
    await gotoReady(page, '/calendar');
    await openPanel(page, await pickBlock(page));
    await expect(trayRow(page)).toHaveAttribute('data-caltray', 'head');
    await page.getByRole('button', { name: TRAY_HANDLE }).click();
    await expect(page.locator(`${SCENE} [data-caldrawer="open"]`)).toHaveCount(1);
    await page.waitForTimeout(400);
    checkGridStill('Details schließen (X) mit offener Schublade', await recordGridTops(page, () => closeBtn(page).click(), 700));
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
    // the details gave the room back: the stored bar returns
    await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
    const block = await pickBlock(page);
    checkGridStill('Details öffnen', await recordGridTops(page, () => openPanel(page, block), 700));
    await expect(page.locator(`${SCENE} [data-caldrawer="closed"]`)).toHaveCount(1);
  });

  // P08-B17: the bar closed by its button and opened again, then the details open → the tray in the head, not an open row
  test('bar closed and opened by the button, then the details open: the tray stands in the head, not as an open row', async ({ page }) => {
    // r14-ka2 (L-78): where the details crowd the bar out
    await page.setViewportSize(CROWDED);
    await gotoReady(page, '/calendar');
    await page.getByRole('button', { name: 'Ablage einklappen', exact: true }).click();
    await expect(trayRow(page)).toHaveAttribute('data-caltray', 'head');
    await page.getByRole('button', { name: TRAY_HANDLE }).click();
    await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
    await openPanel(page, await pickBlock(page));
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    await expect(trayRow(page)).toHaveAttribute('data-caltray', 'head');
    await expect(page.locator(`${SCENE} [aria-label$=", Ablage"]`)).toHaveCount(0);
  });

  test('the head is the drop target „zurück in die Ablage“ while the tray stands there: ring on the button, toast „In die Ablage“', async ({ page }) => {
    // r14-ka2 (L-78): where the details crowd the bar out
    await page.setViewportSize(CROWDED);
    await gotoReady(page, '/calendar');
    const first = await pickBlock(page);
    await openPanel(page, first);
    await expect(trayRow(page)).toHaveAttribute('data-caltray', 'head');
    await page.waitForTimeout(400);
    const firstId = await first.getAttribute('data-itemid');
    const other = await onScreen(page.locator(CUR).locator(`[data-itemid][data-calhover]:not([data-itemid="${firstId}"])`), { inset: { top: 300, bottom: 40, left: 420 } });
    const otherId = await other.getAttribute('data-itemid');
    const from = await boxOf(other);
    const head = await boxOf(trayRow(page));
    const to = { x: head.x + head.width / 2, y: head.y + head.height / 2 };
    const start = { x: from.x + from.width / 2, y: from.y + Math.min(10, from.height / 2) };
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (let i = 1; i <= 25; i++) {
      await page.mouse.move(start.x + ((to.x - start.x) * i) / 25, start.y + ((to.y - start.y) * i) / 25);
      await page.waitForTimeout(16);
    }
    await expect.poll(() => page.locator(`${SCENE} [data-trayring]`).evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    await page.mouse.up();
    await expect(toastOf(page)).toContainText('In die Ablage');
    await expect(page.locator(CUR).locator(`[data-itemid="${otherId}"]`)).toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-trayring]`)).toHaveCSS('opacity', '0');
    await page.keyboard.press('Control+z');
    await expect(toastOf(page)).toContainText('Rückgängig');
  });

  test('first frame without a jump in the calendar: hull and day column glide together, opening and closing', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const block = await pickBlock(page);
    const open = await recordFrames(page, 'calendar', () => openPanel(page, block), 900);
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    // r12c/p15-test (Anf. 4): the first step at the export (5.6–6.4 %), here the same-frame start (checkFirstFrame)
    checkFirstFrame('Öffnen', open, 0, PANEL_W_1440, { sameFrame: true });
    const close = await recordFrames(page, 'calendar', () => page.keyboard.press('Escape'), 900);
    expect(await hullWidth(page)).toBe(0);
    checkFirstFrame('Schließen', close, PANEL_W_1440, 0, { sameFrame: true });
  });

  test('state after a reload: /calendar?item= opens the panel on the right with that item', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const block = await pickBlock(page);
    const id = await block.getAttribute('data-itemid');
    await openPanel(page, block);
    await expect.poll(() => new URL(page.url()).search).toBe(`?item=${id}`);
    await page.reload();
    await waitReady(page);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    // r13-g6 (G6-E1): flush with the right window edge (before: x = 0)
    expect((await boxOf(hull(page))).x).toBe(1440 - PANEL_W_1440);
    await expect(closeBtn(page)).toHaveCount(1);
  });
});

// r13-g5: the board's overlay stands on the right (N083/V408; before always left, N037) and never switches sides; r13-g6:
// the calendar's as well
// r14-sl1 (E19, N235 Frage 4, L-78): from 768 px the board's details stand beside it – at 1024 the hull after
// the board, gliding like the one at 1440. Überholt: the board's overlay at 1024 (rounded, over the last column, sliding by transform).
test.describe('Details at 1024 × 768: the board beside them, the calendar under its overlay – one side per view, the one duration and curve', { tag: ['@tablet', '@details'] }, () => {
  // r13-kl1 (KL1-E6): these cases use the board’s details on the right as their setting (left: leiste-seite.spec.ts)
  test.beforeEach(async ({ page }) => {
    await boardPanelRight(page);
  });
  test('a click opens the panel beside the board on the right with „Schließen“; X clears the selection', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.locator(`${SCENE} [data-itemid]`), { inset: { top: 230, bottom: 160, right: 420 } });
    await card.click();
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    await expect(overlay(page), 'no overlay over the board').toHaveCount(0);
    await expect.poll(async () => Math.round((await boxOf(hull(page))).x), { message: 'Leiste rechts' }).toBe(1024 - PANEL_W_1440);
    await expect(closeBtn(page)).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^(Zuklappen|Aufklappen)/ })).toHaveCount(0);
    await closeBtn(page).click();
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
    await expect(card).not.toHaveAttribute('aria-label', /ausgewählt/);
  });

  // r13-g5 (G5-E4): the rule „one side, no switching“ (r12s/p08) stays; r14-sl1 (E19): a card of the last column is brought beside it
  test('the panel stays on the right; a chosen card of the last column stands wholly beside it (r14-sl1: the board scrolls, never under the panel)', async ({ page }) => {
    await gotoReady(page, '/');
    // a card in the last visible column, where the panel will stand
    const id = await page.evaluate((w) => {
      for (const el of document.querySelectorAll('[data-tabscene="active"] [data-itemid]')) {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.top < 230 || r.bottom > innerHeight - 160 || r.right <= innerWidth - w) continue;
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (at && el.contains(at)) return el.getAttribute('data-itemid');
      }
      return null;
    }, PANEL_W_1440);
    expect(id, 'ein Kasterl, wo die Leiste stehen wird').toBeTruthy();
    const card = page.locator(`${SCENE} [data-itemid="${id}"]`).first();
    await card.click();
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    await expect.poll(async () => Math.round((await boxOf(hull(page))).x)).toBe(1024 - PANEL_W_1440);
    await expect(card).toHaveAttribute('aria-label', /ausgewählt/);
    await expect.poll(async () => (await boxOf(card)).x + (await boxOf(card)).width, { message: 'das Kasterl ganz neben der Leiste' }).toBeLessThanOrEqual(1024 - PANEL_W_1440 + 0.5);
  });

  for (const twin of TIMING_TWINS) test(twin.title('the panel beside the board glides open from the right edge (intermediate widths) and shut again on close'), twin.details(), async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.locator(`${SCENE} [data-itemid]`), { inset: { top: 230, bottom: 160, right: 420 } });
    // Nacharbeit Los 1.1-K: the 700 ms are the @timing twin's bound; the normal run records until the hull stands at `end` (under the
    // whole suite's load the opening's first commit came late – after 700 ms the hull still stood at 376 of 384 px)
    const record = async (action: () => Promise<void>, end: number) => {
      await page.evaluate(() => {
        const w = window as unknown as { __ov: number[]; __ovOn: boolean };
        w.__ov = [];
        w.__ovOn = true;
        const tick = () => {
          if (!w.__ovOn) return;
          const el = document.querySelector('[data-tabscene="active"] [data-side="details"]');
          w.__ov.push(el ? Math.round(el.getBoundingClientRect().width) : -1);
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await action();
      if (isTimingRun()) await page.waitForTimeout(700);
      else {
        const last = () => page.evaluate(() => (window as unknown as { __ov: number[] }).__ov.at(-1));
        await expect.poll(last, { timeout: 5_000 }).toBe(end);
        await page.waitForTimeout(100);
      }
      return page.evaluate(() => {
        const w = window as unknown as { __ov: number[]; __ovOn: boolean };
        w.__ovOn = false;
        return w.__ov;
      });
    };
    const wsIn = await record(() => card.click(), PANEL_W_1440);
    expect(new Set(wsIn.filter((x) => x > 0 && x < PANEL_W_1440)).size, `Zwischenbreiten beim Öffnen (${wsIn.join(' ')})`).toBeGreaterThan(timingBound(4, 0));
    expect(wsIn[wsIn.length - 1], `steht offen (${wsIn.join(' ')})`).toBe(PANEL_W_1440);
    const wsOut = await record(() => closeBtn(page).click(), 0);
    expect(new Set(wsOut.filter((x) => x > 0 && x < PANEL_W_1440)).size, `Zwischenbreiten beim Schließen (${wsOut.join(' ')})`).toBeGreaterThan(timingBound(4, 0));
    expect(wsOut[wsOut.length - 1], 'zu').toBe(0);
  });

  // r13-g6 (G6-E1, N083/V408): mirrored – the calendar's overlay at the right edge like the board's (before x = 0)
  test('calendar: the overlay stands on the right as well', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const block = await onScreen(page.locator(CUR).locator('[data-itemid][data-calhover]'), { inset: { top: 200, bottom: 40, right: 340 } });
    await openPanel(page, block);
    await expect(overlay(page)).toHaveAttribute('data-overlaystate', 'open');
    await expect.poll(async () => (await boxOf(overlay(page))).x).toBe(1024 - OVERLAY_W);
    await expect(closeBtn(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(overlay(page)).toHaveCount(0);
  });
});

// Requirement 8: no collapsed tray anywhere – r14-ka2 (E15, L-78): at 1024 (the week: 105 px a day beside a bar) the drawer with
// its handle in the calendar's head, at 1180 and 1440 the bar, also beside the details (overlay at 1180, in-flow at 1440: 115 px);
// a rail exists in no width, with and without details. Überholt: „at 1024 and 1180 the row at the top“
for (const vw of [1024, 1180, 1440]) {
  test.describe(`No tray rail at ${vw} px, with and without details (requirement 8)`, { tag: ['@desktop', '@details', '@kalender'] }, () => {
    test.use({ viewport: { width: vw, height: vw === 1440 ? 900 : vw === 1180 ? 820 : 768 } });

    test('the tray is the bar or the drawer, never a rail; it stays reachable with the details open', async ({ page }) => {
      await gotoReady(page, '/calendar');
      await expect(trayRail(page)).toHaveCount(0);
      // r13-gk5: the handle names its count („Ablage ausklappen · 4 offen“)
      const trayControl = page.getByRole('button', { name: /^Ablage (ausklappen|einklappen)( · \d+ offen)?$/ });
      await expect(trayControl).toHaveCount(1);
      if (vw !== 1024) await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
      else {
        await expect(page.locator(`${SCENE} [data-caldrawer="closed"]`)).toHaveCount(1);
        await expect(trayRow(page)).toHaveAttribute('data-caltray', 'head');
      }
      const block = await onScreen(page.locator(CUR).locator('[data-itemid][data-calhover]'), { inset: { top: 230, bottom: 40, left: vw === 1440 ? 420 : 340 } });
      await openPanel(page, block);
      await expect(closeBtn(page)).toHaveCount(1);
      await page.waitForTimeout(500);
      await expect(trayRail(page)).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Details schließen/ })).toHaveCount(0);
      await expect(trayControl).toHaveCount(1);
      if (vw !== 1024) await expect(page.locator('[data-calside="open"]')).toHaveCount(1);
      else {
        await expect(page.locator(`${SCENE} [data-caldrawer="closed"]`)).toHaveCount(1);
        await expect(trayRow(page)).toHaveAttribute('data-caltray', 'head');
      }
      expect(Math.min(...(await dayWidths(page)))).toBeGreaterThanOrEqual(110);
    });
  });
}

// P08-B15: in every window the grid keeps its vertical place while the details open and close – overlay (1024, 1180: the row at
// the top stays as it is), in-flow with the bar staying (1440 hour grid) and with the bar closing (1366 × 768 week)
const STILL_CASES: { name: string; viewport: { width: number; height: number }; hours?: boolean; inset: number }[] = [
  { name: 'overlay 1024 × 768', viewport: { width: 1024, height: 768 }, inset: 340 },
  { name: 'overlay 1180 × 820', viewport: { width: 1180, height: 820 }, inset: 340 },
  { name: 'hour grid 1440 × 900 (the bar stays)', viewport: { width: 1440, height: 900 }, hours: true, inset: 420 },
  { name: 'week 1366 × 768 (the bar closes)', viewport: { width: 1366, height: 768 }, inset: 420 },
];
for (const c of STILL_CASES) {
  test.describe(`The grid does not move vertically with the details: ${c.name} (P08-B15)`, { tag: ['@desktop', '@details', '@kalender'] }, () => {
    test.use({ viewport: c.viewport });

    for (const twin of TIMING_TWINS) test(twin.title('details open and close (Esc): the date bar and the day body stay (≤ 1 px per frame)'), twin.details(), async ({ page }) => {
      await gotoReady(page, '/calendar');
      if (c.hours) {
        await page.getByRole('button', { name: 'Stunden anzeigen' }).first().click();
        await expect(page.getByText('10:00', { exact: true }).first()).toBeVisible();
        await page.waitForTimeout(500);
      }
      const block = await onScreen(page.locator(CUR).locator('[data-itemid][data-calhover]'), { inset: { top: 260, bottom: 40, left: c.inset } });
      checkGridStill('Details öffnen', await recordGridTops(page, () => openPanel(page, block), 700));
      await expect(closeBtn(page)).toHaveCount(1);
      checkGridStill('Details schließen', await recordGridTops(page, () => page.keyboard.press('Escape'), 700));
      await expect(closeBtn(page)).toHaveCount(0);
    });
  });
}

// Nachbesserung P08-B10: the second-tap guard (secondTapGuard.web.ts) takes only presses no element would handle itself. A press on
// the just-clicked card drags it (pan from 4 px) or counts as its double tap; a press on its own checkbox toggles done –
// „Tipp = Loslassen ohne Bewegung“ holds right after a click (Plan §13 D4).
const toastOf = (page: Page) => page.getByRole('alert');

// r14-sl1 (E19): at 1180 the details stand beside the board, no longer over it (überholt: „overlay 1180 × 820, the board stands still“)
test.describe('Second-tap guard: dragging and the checkbox right after a click (1180 × 820, the details beside the board)', { tag: ['@desktop', '@details', '@board'] }, () => {
  // r13-kl1 (KL1-E6): these cases use the board’s details on the right as their setting (left: leiste-seite.spec.ts)
  test.beforeEach(async ({ page }) => {
    await boardPanelRight(page);
  });
  test.use({ viewport: { width: 1180, height: 820 } });

  test('click, then after 150 ms press the same spot and drag 330 px: the card drags (toast „Umkategorisiert“), no title edit', async ({ page }) => {
    await gotoReady(page, '/');
    // clear of the overlay (320 px; on the right since r13-g5, the card ends 400 px before the window edge), so it stays visible
    // and still
    const card = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 200, bottom: 160, left: 340, right: 400 } });
    const b = await boxOf(card);
    const at = { x: b.x + 30, y: b.y + b.height / 2 };
    await page.mouse.click(at.x, at.y);
    await expect(card).toHaveAttribute('aria-label', /ausgewählt/);
    await page.waitForTimeout(150);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(at.x + (330 * i) / 20, at.y + (10 * i) / 20);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await expect(toastOf(page)).toContainText('Umkategorisiert');
    await expect(inlineInput(page)).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(toastOf(page)).toContainText('Rückgängig');
  });

  test('click beside the own checkbox, then the checkbox within 150 ms: done toggles (toast „Erledigt“), no title edit', async ({ page }) => {
    await gotoReady(page, '/');
    // r14-sl1 (E19, L-78): at 1180 the details stand beside the board (no overlay) – opening them narrows the board (its KW column
    // too); the board stands still only while they are open already: open them on another card first, then the case
    const first = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 200, bottom: 160, right: 500 } });
    await first.click();
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    await page.keyboard.press('Escape'); // ends the title edit the click opened in the card; the details stay
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    await page.waitForTimeout(400);
    const id = await page.evaluate(() => {
      for (const el of document.querySelectorAll('[data-tabscene="active"] [data-itemid][data-inline="1"]')) {
        const r = el.getBoundingClientRect();
        // clear of the panel on the right (its 384 px and a gap)
        if (r.top < 200 || r.bottom > innerHeight - 160 || r.left < 20 || r.right > innerWidth - 408 || r.width < 120) continue;
        if (/, erledigt/.test(el.getAttribute('aria-label') ?? '')) continue;
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (at && el.contains(at)) return el.getAttribute('data-itemid');
      }
      return null;
    });
    expect(id, 'ein offenes Kasterl links des Overlays').toBeTruthy();
    const card = page.locator(`${SCENE} [data-itemid="${id}"]`).first();
    const box = page.locator(`${SCENE} [data-checkfor="${id}"]`);
    const ring = await box.evaluate((el) => {
      const r = ([...el.querySelectorAll<HTMLElement>('div')].find((d) => parseFloat(getComputedStyle(d).borderTopWidth) > 0) ?? el).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    // 20 px left of the checkbox ring: on the card body (the hit area is 24 px wide with a mouse)
    await page.mouse.click(ring.x - 20, ring.y);
    await expect(card).toHaveAttribute('aria-label', /ausgewählt/);
    await page.waitForTimeout(150);
    await page.mouse.click(ring.x, ring.y);
    await expect(box).toHaveAttribute('aria-checked', 'true');
    await expect(toastOf(page)).toContainText('Erledigt');
    await expect(inlineInput(page)).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(box).toHaveAttribute('aria-checked', 'false');
  });
});

test.describe('Second-tap guard on the desktop (1440 × 900): a drag right after a click still drags', { tag: ['@desktop', '@details', '@board'] }, () => {
  // r13-kl1 (KL1-E6): these cases use the board’s details on the right as their setting (left: leiste-seite.spec.ts)
  test.beforeEach(async ({ page }) => {
    await boardPanelRight(page);
  });
  test('click, then after 150 ms grab the card where it is now (the board glided) and drag 330 px: toast „Umkategorisiert“', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 230, bottom: 160, left: 420, right: 400 } });
    const b0 = await boxOf(card);
    await page.mouse.click(b0.x + 30, b0.y + b0.height / 2);
    await expect(card).toHaveAttribute('aria-label', /ausgewählt/);
    await page.waitForTimeout(150);
    const b = await boxOf(card);
    const at = { x: b.x + 30, y: b.y + b.height / 2 };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(at.x + (330 * i) / 20, at.y + (10 * i) / 20);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await expect(toastOf(page)).toContainText('Umkategorisiert');
    await expect(inlineInput(page)).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(toastOf(page)).toContainText('Rückgängig');
  });

  // P08-B16 (follow-up review): only the first card itself is left to its own gestures – at 1440 the board glides with the
  // click, and in the double-tap window a NEIGHBOUR lies where the first card was; its pan must not win
  // r13-g5 (mirrored, N083/V408): the panel takes its room from the right – the columns narrow and move left, so the right
  // part of a second-column card's old place lies in the third column now (a neighbour or its cell's free space)
  test('click, then after 150 ms press the OLD spot (a neighbour or free space lies there now) and drag 330 px: nothing moves; the title edit the click opened runs on', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 230, bottom: 160, left: 300, right: 680 } });
    const id = await card.getAttribute('data-itemid');
    const b = await boxOf(card);
    // on the body, left of the checkbox's 24-px area
    const at = { x: b.x + b.width - 44, y: b.y + b.height / 2 };
    // r12c/p15-test (L-42): every event stamped with the moment it stands for (fixtures timedMouse) – with Playwright's own
    // mouse the press left only once the click was handled, under load outside the 350-ms window, and judged by its time it
    // was rightly no second tap. r13-g5: the press is sent once the panel stands (its moment, 150 ms after the click, lies in
    // the past then – the guard judges by it): what lies at the old spot is certain
    const mouse = await timedMouse(page);
    await mouse.click(at.x, at.y, 0);
    await expect(card).toHaveAttribute('aria-label', /ausgewählt/);
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    // r14-gl1 (G-E8 Weg b): the board orders itself once the panel stands – the press is sent once it has (its moment stays 150 ms)
    await boardBesidePanel(page);
    const under = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-itemid]')?.getAttribute('data-itemid') ?? null, at);
    expect(under, 'an der alten Stelle liegt nicht mehr das erste Kasterl').not.toBe(id);
    const press = CLICK_HOLD_MS + 150;
    await mouse.down(at.x, at.y, press);
    for (let i = 1; i <= 20; i++) {
      await mouse.move(at.x + (330 * i) / 20, at.y + (10 * i) / 20, press + 16 * i);
      await page.waitForTimeout(16);
    }
    await mouse.up(at.x + 330, at.y + 10, press + 16 * 21);
    await mouse.detach();
    await page.waitForTimeout(500);
    await expect(toastOf(page)).toHaveCount(0);
    // r12s/p10 (N024): the click opened the first card's title in the card; the taken press changes nothing about it
    await expect(page.locator(`${SCENE} [data-itemid="${id}"] textarea`)).toBeFocused();
    // the selection stayed with the first card
    await expect.poll(() => new URL(page.url()).search).toBe(`?item=${id}`);
  });

  test('a double click with 6 px of jitter (the board glides between the clicks): the title of the FIRST card is edited, the selection stays', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 230, bottom: 160, left: 420, right: 400 } });
    const id = await card.getAttribute('data-itemid');
    const title = (await card.getAttribute('aria-label'))!.split(',')[0];
    const b = await boxOf(card);
    const at = { x: b.x + 30, y: b.y + b.height / 2 };
    // r12c/p15-test (L-42): every event stamped with the moment it stands for (fixtures timedMouse) – with Playwright's own
    // mouse the press left only once the click was handled, under load outside the 350-ms window, and judged by its time it
    // was rightly no second tap
    const mouse = await timedMouse(page);
    await mouse.click(at.x, at.y, 0);
    await page.waitForTimeout(120);
    // the second click with 6 px of travel between press and release (below the tap slop of 10 px)
    const press = CLICK_HOLD_MS + 120;
    await mouse.down(at.x, at.y, press, 2);
    await mouse.move(at.x + 3, at.y + 2, press + 15);
    await mouse.move(at.x + 6, at.y, press + 30);
    await mouse.up(at.x + 6, at.y, press + CLICK_HOLD_MS, 2);
    await mouse.detach();
    await expect(inlineInput(page)).toBeFocused();
    await expect(inlineInput(page)).toHaveValue(title);
    await expect.poll(() => new URL(page.url()).search).toBe(`?item=${id}`);
    await page.keyboard.press('Escape');
    await expect(inlineInput(page)).toHaveCount(0);
  });
});

// P08-B10 rest (follow-up review): a press the guard took does not expire while it is held – before, after 700 ms its pointerup and
// click reached the page without their pointerdown, and the calendar cleared the selection
// r13-u2 (U-E7, N069): the click opens the block's card – nothing glides away under the pointer any more, so the second
// press lands on the first block itself and its own gestures decide (P08-B10): a hold without travel is a tap on it again (the card
// stays, nothing is written – no double tap after 900 ms), travel drags it (the card closes, no title edit). Before: the panel
// opened with the click, the grid glided and the guard took the press.
test.describe('Second-tap guard: a long press in the double-tap window (calendar 1440 × 900)', { tag: ['@desktop', '@details', '@kalender'] }, () => {
  // r13-kd3 (V429): the click opens the block's title as on the board („gewählt“); the held second press beside the text writes
  // nothing – the title stays open, unchanged
  test('click a block, then press the same spot within 150 ms, hold 900 ms, release: the card and the selection stay, nothing is written', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const block = await pickBlock(page);
    const id = await block.getAttribute('data-itemid');
    const b = await boxOf(block);
    // 8 px inside the left edge: while the grid glides (details in, bar out: the columns move right), the old spot is free
    // space or a neighbour after 150 ms – a press the guard takes (on the first block itself its own gestures decide)
    const at = { x: b.x + 8, y: b.y + Math.min(10, b.height / 2) };
    // r12c/p15-test (L-42): every event stamped with the moment it stands for (fixtures timedMouse) – with Playwright's own
    // mouse the press left only once the click was handled, under load outside the 350-ms window, and judged by its time it
    // was rightly no second tap
    const mouse = await timedMouse(page);
    await mouse.click(at.x, at.y, 0);
    await page.waitForTimeout(150);
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-itemid]')?.getAttribute('data-itemid') ?? null, at), 'die alte Stelle liegt noch auf dem ersten Block (nichts gleitet)').toBe(id);
    const press = CLICK_HOLD_MS + 150;
    await mouse.down(at.x, at.y, press);
    await page.waitForTimeout(900);
    await mouse.up(at.x, at.y, press + 900);
    await mouse.detach();
    await page.waitForTimeout(300);
    await expect(page.locator(`${SCENE} [data-detailcard="${id}"]`)).toHaveCount(1);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
    await expect(inlineInput(page)).toHaveValue((await block.getAttribute('aria-label'))!.split(',')[0]);
    await expect(page.locator(`${SCENE} [data-detailcard] textarea`)).toHaveCount(0);
    expect(new URL(page.url()).search).toBe('');
  });

  test('the same with 160 px of travel while held: the block’s own drag – the card closes, no title edit', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const block = await pickBlock(page);
    const id = await block.getAttribute('data-itemid');
    const b = await boxOf(block);
    // 8 px inside the left edge: while the grid glides (details in, bar out: the columns move right), the old spot is free
    // space or a neighbour after 150 ms – a press the guard takes (on the first block itself its own gestures decide)
    const at = { x: b.x + 8, y: b.y + Math.min(10, b.height / 2) };
    // r12c/p15-test (L-42): every event stamped with the moment it stands for (fixtures timedMouse) – with Playwright's own
    // mouse the press left only once the click was handled, under load outside the 350-ms window, and judged by its time it
    // was rightly no second tap
    const mouse = await timedMouse(page);
    await mouse.click(at.x, at.y, 0);
    await page.waitForTimeout(150);
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-itemid]')?.getAttribute('data-itemid') ?? null, at), 'die alte Stelle liegt noch auf dem ersten Block (nichts gleitet)').toBe(id);
    const press = CLICK_HOLD_MS + 150;
    await mouse.down(at.x, at.y, press);
    for (let i = 1; i <= 16; i++) {
      await mouse.move(at.x + 10 * i, at.y, press + 50 * i);
      await page.waitForTimeout(50);
    }
    await mouse.up(at.x + 160, at.y, press + 50 * 17);
    await mouse.detach();
    await page.waitForTimeout(400);
    await expect(inlineInput(page)).toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-detailcard]`)).toHaveCount(0);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
    expect(new URL(page.url()).search).toBe('');
  });
});

test.describe('Details as a route (phone 390 × 844): one „Schließen“, no strip', { tag: ['@mobile', '@details', '@handy'] }, () => {
  test('a tap opens the route with „Schließen“ and no collapse button', { tag: '@smoke' }, async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.getByRole('button', { name: /, Interessen\/Projekte$/ }), { inset: { top: 150, bottom: 160 }, hitTest: false });
    const b = await boxOf(card);
    await page.touchscreen.tap(b.x + 30, b.y + b.height / 2);
    await expect(page).toHaveURL(/\/item\//);
    await expect(closeBtn(page)).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^(Zuklappen|Aufklappen)/ })).toHaveCount(0);
    // the route lies above the tab scenes, so the details are found page-wide
    await expect(page.locator('[data-panel="details"]')).toBeVisible();
  });
});
