// Nachbesserung aus der Gebrauchsprobe von Los 1.1-WN – the panel and the board in one movement:
// - 1.1-WN-GP1 (GP-03, N370
//) moved the board twice (PC, panel on the left: the card +96 px, then −64 px; iPad across: the
//   card pushed past the right edge for about 0.6 s, then the board jumped sideways). Now one movement: the hull waits for the
//   board's layout of the new width and both glide together – the chosen card moves one way only, every frame wholly in view
//   beside the panel, nothing moves after it; upright the switch to the whole view is called „Vollbild“ (leiste-stufen.spec.ts).
// - 1.1-WN-GP2 (GP-14/GP-13, N046, N367): at the opening the
//   columns followed only after the panel stood (two steps). Now the board lays out while the hull glides and the columns end their
//   glide with it (@timing: it needs the board's layout within the hull's glide – a measuring run, not every test run).
// - 1.1-WN-GP3 (GP-05, N371): at 2560
//   and 1920 the columns fill the board's width (at most twice the standard width, G-E4) – no empty strip at the right.
// The frames are read with requestAnimationFrame in the page (positions as drawn), the press is the project's pointer.

import type { Locator, Page } from '@playwright/test';

import { BOARD_METRICS, boardMetricsFor } from '../../src/core/layout/breakpoints';
import { boxOf, expect, gotoReady, onScreen, test } from './fixtures';
import { panelSides } from './leisteSeite';

const SCENE = '[data-tabscene="active"]';
const hull = (page: Page): Locator => page.locator(`${SCENE} [data-side="details"]`);
const details = (page: Page): Locator => page.locator(`${SCENE} [data-panel="details"]`).filter({ visible: true }).first();
const widen = (page: Page): Locator => page.locator(SCENE).getByRole('button', { name: 'Leiste breiter', exact: true }).filter({ visible: true });
const narrow = (page: Page): Locator => page.locator(SCENE).getByRole('button', { name: 'Leiste schmaler', exact: true }).filter({ visible: true });

const touchProject = (): boolean => !!test.info().project.use.hasTouch;

/** A press as the project's pointer does it. */
async function hit(target: Locator): Promise<void> {
  if (touchProject()) await target.tap();
  else await target.click();
}

/**
 * The id of a card wholly in the board's visible area (beside the KW column, left of a panel on the right) – the leftmost or the
 * rightmost one (the right one: where Robin saw it pushed past the edge and the panel grow over it, GP-03).
 */
async function rightmostCard(page: Page): Promise<string> {
  const id = await page.evaluate((scene) => {
    const sc = document.querySelector(scene)!;
    const area = [...sc.querySelectorAll('[data-laneclip="1"]')].find((e) => e.querySelector('[data-boardweek]'))!.getBoundingClientRect();
    const cards = [...sc.querySelectorAll<HTMLElement>('[data-itemid][data-inline="1"]')]
      .map((e) => ({ id: e.dataset.itemid!, r: e.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && r.left >= area.left + 64 && r.right <= area.right && r.top >= area.top + 120 && r.bottom <= window.innerHeight - 160);
    cards.sort((a, b) => b.r.right - a.r.right);
    return cards[0]?.id ?? null;
  }, SCENE);
  expect(id, 'a card wholly in view beside the panel').not.toBeNull();
  return id!;
}

/**
 * A card wholly in view, pressed near its left edge; Esc ends the title edit the press opened. `rightmost`: then the rightmost card
 * wholly beside the open panel is chosen – the last column, where Robin saw the card pushed past the edge or the panel grow over
 * it (GP-03).
 */
async function openCard(page: Page, rightmost = false): Promise<string> {
  const first = await pressCard(page, await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 200, bottom: 160 } }));
  if (!rightmost) return first;
  await settledHull(page);
  return pressCard(page, page.locator(`${SCENE} [data-itemid="${await rightmostCard(page)}"][data-inline="1"]`).first());
}

/** The hull stands (three reads in a row the same width). */
async function settledHull(page: Page): Promise<void> {
  let last = -1;
  let same = 0;
  for (let i = 0; i < 40 && same < 3; i++) {
    const w = (await boxOf(hull(page))).width;
    same = Math.abs(w - last) < 0.25 ? same + 1 : 0;
    last = w;
    await page.waitForTimeout(60);
  }
}

/** Presses a card and ends the title edit the press opened (Esc); the details show it. */
async function pressCard(page: Page, card: Locator): Promise<string> {
  const id = (await card.getAttribute('data-itemid'))!;
  const b = await boxOf(card);
  const at = { x: b.x + Math.min(24, b.width / 4), y: b.y + b.height / 2 };
  if (touchProject()) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  await expect(details(page)).toHaveAttribute('data-detailsitem', id);
  await expect.poll(() => page.evaluate(() => /^(TEXTAREA|INPUT)$/.test(document.activeElement?.tagName ?? ''))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
  return id;
}

/** One drawn frame: ms since the start, the card's left and right, the board's visible area, the hull's left and right. */
interface Frame {
  t: number;
  cl: number;
  cr: number;
  al: number;
  ar: number;
  hl: number;
  hr: number;
  /** The board's sideways scroll. */
  sl: number;
}

/** Starts reading every drawn frame for `ms`; `read()` returns them once the time is over. */
async function startFrames(page: Page, id: string, ms: number): Promise<{ read: () => Promise<Frame[]> }> {
  await page.evaluate(
    ({ scene, id, ms }) => {
      const w = window as unknown as { __einZug?: unknown[] };
      const frames: unknown[] = [];
      w.__einZug = frames;
      const t0 = performance.now();
      // read once the frame's callbacks have run (a message after the frame): the board's scroll and the cards' values are written
      // in frame callbacks of their own – read inside one, they could still show the frame before while the CSS glides show this one
      const channel = new MessageChannel();
      const step = (): void => channel.port2.postMessage(0);
      channel.port1.onmessage = (): void => {
        const sc = document.querySelector(scene)!;
        const card = sc.querySelector(`[data-itemid="${id}"][data-inline="1"]`)?.getBoundingClientRect();
        const areaEl = [...sc.querySelectorAll('[data-laneclip="1"]')].find((e) => e.querySelector('[data-boardweek]'));
        const area = areaEl?.getBoundingClientRect();
        const h = sc.querySelector('[data-side="details"]')?.getBoundingClientRect();
        if (card && area && h) frames.push({ t: performance.now() - t0, cl: card.left, cr: card.right, al: area.left, ar: area.right, hl: h.left, hr: h.right, sl: areaEl!.scrollLeft });
        if (performance.now() - t0 < ms) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    },
    { scene: SCENE, id, ms },
  );
  return {
    read: async () => {
      await page.waitForTimeout(ms + 150);
      return page.evaluate(() => (window as unknown as { __einZug: Frame[] }).__einZug);
    },
  };
}

/** The frames in which a value moved (by at least 0.5 px against the frame before). */
function movedAt(frames: Frame[], of: (f: Frame) => number): number[] {
  const at: number[] = [];
  for (let i = 1; i < frames.length; i++) if (Math.abs(of(frames[i]) - of(frames[i - 1])) >= 0.5) at.push(i);
  return at;
}

/** Runs of movement: a pause of three drawn frames or more without movement splits them. */
function phasesOf(moved: number[]): number {
  let phases = 0;
  for (let i = 0; i < moved.length; i++) if (i === 0 || moved[i] - moved[i - 1] > 3) phases++;
  return phases;
}

/** How far a value moved against its overall direction (px) – 0 for a movement one way only. */
function backOf(frames: Frame[], of: (f: Frame) => number): number {
  const net = of(frames[frames.length - 1]) - of(frames[0]);
  let back = 0;
  for (let i = 1; i < frames.length; i++) {
    const d = of(frames[i]) - of(frames[i - 1]);
    if (Math.sign(d) !== Math.sign(net) && Math.abs(d) > 0) back += Math.abs(d);
  }
  return back;
}

/**
 * 1.1-WN-GP1: a stage switch read frame by frame – the card moves in one phase and one way only, never left of the KW column or
 * beyond the board's visible area (beside the hull), the hull's width changes one way, and nothing moves once the hull stands.
 */
async function expectOneMovement(page: Page, id: string, press: Locator, what: string): Promise<void> {
  // the card stands (the opening's or the last switch's springs have settled: three reads in a row the same)
  const card = page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`).first();
  let last = '';
  let same = 0;
  for (let i = 0; i < 40 && same < 3; i++) {
    const b = await boxOf(card);
    const now = `${Math.round(b.x)},${Math.round(b.width)}`;
    same = now === last ? same + 1 : 0;
    last = now;
    await page.waitForTimeout(60);
  }
  const rec = await startFrames(page, id, 1600);
  await hit(press);
  const frames = await rec.read();
  expect(frames.length, `${what}: frames read`).toBeGreaterThan(20);
  // the frozen KW column at the board's left (the narrow one where the board is under 1024 px – the lenient bound)
  const kw = Math.min(BOARD_METRICS.kwWidth, boardMetricsFor(0, false).kwWidth);
  const outside = frames.filter((f) => f.cl < f.al + kw - 1 || f.cr > f.ar + 1);
  const cardMoves = movedAt(frames, (f) => f.cl);
  const hullMoves = movedAt(frames, (f) => f.hr - f.hl);
  const hullStart = hullMoves.length > 0 ? frames[hullMoves[0]].t : Infinity;
  const report = {
    what,
    cardPhases: phasesOf(cardMoves),
    // the cards spring from the first frame after the board's commit, the CSS glides of hull and columns one frame later
    // (glidesFromWhereDrawn) – at most 2 px against the direction in that frame
    cardBack: backOf(frames, (f) => f.cl) <= 2 ? 0 : Math.round(backOf(frames, (f) => f.cl) * 10) / 10,
    hullBack: Math.round(backOf(frames, (f) => f.hr - f.hl) * 10) / 10,
    outside: outside.length,
    // the card starts with the hull (at most two frames before it) and stands with it (the springs settle within 120 ms)
    beforeHull: cardMoves.filter((i) => frames[i].t < hullStart - 40).length,
    afterHull: cardMoves.filter((i) => hullMoves.length > 0 && frames[i].t > frames[hullMoves[hullMoves.length - 1]].t + 120).length,
  };
  console.log(`[1.1-WN-GP1] ${JSON.stringify({ ...report, cardFrom: Math.round(frames[0].cl), cardTo: Math.round(frames[frames.length - 1].cl), hullStart: hullMoves[0] !== undefined ? Math.round(frames[hullMoves[0]].t) : null, cardStart: cardMoves[0] !== undefined ? Math.round(frames[cardMoves[0]].t) : null })}`);
  const want = { what, cardPhases: Math.min(1, cardMoves.length), cardBack: 0, hullBack: 0, outside: 0, beforeHull: 0, afterHull: 0 };
  if (JSON.stringify(report) !== JSON.stringify(want)) {
    // the frames for the diagnosis: ms, card left/right, area left/right, hull left/right
    const r = (v: number): number => Math.round(v);
    console.log(`[1.1-WN-GP1] ${what} frames: ${frames.map((f) => `${r(f.t)}:${r(f.cl)}/${r(f.cr)} a${r(f.al)}-${r(f.ar)} h${r(f.hl)}-${r(f.hr)} s${r(f.sl)}`).join(' ')}`);
  }
  expect(hullMoves.length, `${what}: the panel's width changed`).toBeGreaterThan(0);
  expect(report, `${what}: one movement, one way, the card wholly in view, nothing after the panel`).toEqual(want);
}

test.describe('leiste-ein-zug: „Leiste breiter / schmaler“ in einer Bewegung (1.1-WN-GP1)', { tag: ['@board', '@details'] }, () => {
  for (const side of ['left', 'right'] as const) {
    test(`PC 1440, Leiste ${side === 'left' ? 'links' : 'rechts'}: breiter und schmaler – das gewählte Kasterl in einem Zug, eine Richtung, immer ganz im Bild`, { tag: '@desktop' }, async ({ page }) => {
      await panelSides(page, { board: side });
      await gotoReady(page, '/');
      const id = await openCard(page, side === 'right');
      await expect.poll(async () => (await boxOf(hull(page))).width).toBeCloseTo(384, 0);
      await expectOneMovement(page, id, widen(page).first(), `${side}: breiter`);
      await expect.poll(async () => (await boxOf(hull(page))).width).toBeCloseTo(480, 0);
      await expectOneMovement(page, id, narrow(page).first(), `${side}: schmaler`);
      await expect.poll(async () => (await boxOf(hull(page))).width).toBeCloseTo(384, 0);
    });

    test(`iPad quer 1180 × 820, Leiste ${side === 'left' ? 'links' : 'rechts'}: breiter und schmaler in einem Zug, das Kasterl nie abgeschnitten`, { tag: '@ipad' }, async ({ page }) => {
      await page.setViewportSize({ width: 1180, height: 820 });
      await panelSides(page, { board: side });
      await gotoReady(page, '/');
      // the card in the rightmost visible column – the place Robin saw it pushed past the edge or the panel grow over it (GP-03)
      const id = await openCard(page, true);
      await expect.poll(async () => (await boxOf(hull(page))).width).toBeCloseTo(384, 0);
      await expectOneMovement(page, id, widen(page).first(), `${side}: breiter`);
      await expect.poll(async () => (await boxOf(hull(page))).width).toBeCloseTo(480, 0);
      await expectOneMovement(page, id, narrow(page).first(), `${side}: schmaler`);
    });
  }
});

test.describe('leiste-ein-zug: Öffnen – die Spalten enden mit der Leiste (1.1-WN-GP2)', { tag: ['@board', '@details', '@timing'] }, () => {
  test('PC 1440, Leiste rechts: die Spalten gleiten, während die Leiste aufgeht, und stehen spätestens 2 Bilder nach ihr still', { tag: '@desktop' }, async ({ page }) => {
    await panelSides(page, { board: 'right' });
    await gotoReady(page, '/');
    const card = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 200, bottom: 160, right: 520 } });
    const id = (await card.getAttribute('data-itemid'))!;
    const rec = await startFrames(page, id, 1400);
    const b = await boxOf(card);
    await page.mouse.click(b.x + Math.min(24, b.width / 4), b.y + b.height / 2);
    const frames = await rec.read();
    await page.keyboard.press('Escape');
    // the last column head's right edge stands for the columns (its glide is the board's)
    const hullMoves = movedAt(frames, (f) => f.hr - f.hl);
    const areaMoves = movedAt(frames, (f) => f.ar);
    const cardMoves = movedAt(frames, (f) => f.cr - f.cl);
    const hullEnd = frames[hullMoves[hullMoves.length - 1]].t;
    const cardEnd = cardMoves.length ? frames[cardMoves[cardMoves.length - 1]].t : 0;
    const frameMs = 1000 / 60;
    console.log(`[1.1-WN-GP2] ${JSON.stringify({ hullStart: Math.round(frames[hullMoves[0]].t), hullEnd: Math.round(hullEnd), cardStart: cardMoves.length ? Math.round(frames[cardMoves[0]].t) : null, cardEnd: Math.round(cardEnd), areaMoves: areaMoves.length })}`);
    expect(cardMoves.length, 'the chosen card takes its new width').toBeGreaterThan(0);
    expect(frames[cardMoves[0]].t, 'the columns start before the panel stands').toBeLessThan(hullEnd);
    expect(cardEnd - hullEnd, 'the columns stand at most two frames after the panel (and the springs settle)').toBeLessThanOrEqual(2 * frameMs + 120);
  });
});

test.describe('leiste-ein-zug: Spalten füllen die Breite (1.1-WN-GP3, G-E4)', { tag: ['@board'] }, () => {
  for (const [w, h] of [
    [2560, 1440],
    [1920, 1080],
  ] as const) {
    test(`${w} × ${h}: die letzte Spalte endet am rechten Rand (höchstens Rand + 1 px je Spalte, keine leere Fläche)`, { tag: '@desktop' }, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await gotoReady(page, '/');
      const seen = await page.evaluate((scene) => {
        const sc = document.querySelector(scene)!;
        const heads = [...sc.querySelectorAll<HTMLElement>('[aria-label^="Spalte "]')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
        const areaEl = [...sc.querySelectorAll<HTMLElement>('[data-laneclip="1"]')].find((e) => e.querySelector('[data-boardweek]'))!;
        const area = areaEl.getBoundingClientRect();
        // the vertical scroll bar's lane at the right (as wide as the area less its client width)
        const lane = areaEl.offsetWidth - areaEl.clientWidth;
        return { n: heads.length, right: Math.max(...heads.map((r) => r.right)), widths: heads.map((r) => Math.round(r.width)), areaRight: area.right, lane };
      }, SCENE);
      const strip = seen.areaRight - seen.lane - seen.right;
      console.log(`[1.1-WN-GP3] ${w}: ${JSON.stringify({ ...seen, strip: Math.round(strip) })}`);
      expect(seen.n, 'columns shown').toBeGreaterThan(0);
      expect(strip, `${w}: the strip right of the last column (margin ${BOARD_METRICS.margin} px + 1 px per column + the lane's edge)`).toBeLessThanOrEqual(BOARD_METRICS.margin + seen.n + 2);
    });
  }
});
