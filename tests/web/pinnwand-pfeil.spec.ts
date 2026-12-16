// Pinnwand: der Pfeil als Werkzeug (Paket r13-gk4; N187
// 
// docs/runde13/n187/SPEZ.md §6.2–§6.4, §9 A8, A12, A13). Checked in the browser on the default pinboard:
// A12 – without the tool NO connection point is mounted (no dot, no gesture), in every case of SPEZ §6.2: rest, hovering, a chosen
//   note, document or item card, the pointer on the chosen card at the places of the old points, several chosen – mouse and touch;
//   with the tool (P, the button „Pfeil“) exactly four points at exactly one card: the card under the mouse, at the touch the card
//   tapped last.
// §6.4 – a pull from the card's body in the tool draws (the card stays where it is), from the side nearest to the press (its point
//   filled), dashed; over another card its ring and ONE snap point; the release connects (one undo entry), on free space it puts a
//   connected note there (one undo entry for both); the tool stays on; Esc, P and V end it, Esc before anything else; writing by
//   a double click is off in the tool and as before without it; no render of the cards while the pull runs (counter case: the
//   release renders).
// §6.3 – the chosen card: its ring, „⋯“ above its top-right corner (R13-GK4-B2, Leitung 2026-11-15; überholt: inside), ONE corner
//   grip (no pills, no points); the grip widens a note.
// §6.4 „Weitere Wege“ – two chosen cards: their menu offers „Verbinden“.
// A8 – at the touch the tool's button, „⋯“ and the size bands take 44 px (r14-pw E27: the bands of the pills instead of the corner
//   grip); the hint reads whole at 820 and 390 px.
// Nachbesserung r13-gk4: the hint's Esc layer only while the pinboard is shown (R13-GK4-B1); the snap point where the side's point
//   stands, the open head before it (B3, G2); points 16 px (G3); at the touch also a document and an item card show no point (B6).
// Sammelrunde r13-rb4 (Leitung 2026-11-15): „⋯“ of every kind above the top-right corner, flush with the right edge, 4 px above the
//   ring – never over the text at 100, 80 and 67 %, one line or a long first line, the text chosen as at rest (B2); the item card's
//   chip over its left corner, the middle of the top edge free for an arrow's head, narrow without its chevron, then below (G1);
//   at the touch the face flush with the edge, its hit 8 px beyond it (B7).
// Console errors fail every case (fixtures.ts).

import type { Locator, Page } from '@playwright/test';

import { ansicht, pfeilWerkzeug, pinnwandWerkzeug } from './ansicht';
import { expect, mouseDrag, openCanvasAt, type Point, test, timedMouse, touchDrag } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const NOTE = (n: number) => `canvas-allgemein~doc~note-0${n}`;
const DOC = 'canvas-allgemein~doc~lib-1';
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-canvascard="${id}"]`);
/** Every mounted point (A12: „keine montierten Punkt-Gesten“ – a point is mounted only while it shows). */
const points = (page: Page): Locator => page.locator(`${SCENE} [data-edgepoint], ${SCENE} [data-edgedot]`);
const pointsOf = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-edgepoint]`);
const surface = (page: Page): Locator => page.locator(`${SCENE} [data-canvas]`);

type Edge = { id: string; from: string; to: string };
type Hook = { ui(): { selected: string[]; editing?: { id: string }; tool: string; touched?: string } | null; edges(): Edge[]; rects(): { id: string }[]; pendingFaces(): number; heights(): number };
type RenderWindow = { __appRenderWindow: { start(l: string): boolean; stop(): Record<string, number> } };
const hook = <T>(page: Page, read: (h: Hook) => T): Promise<T> => page.evaluate((fn) => new Function('h', `return (${fn})(h)`)((window as unknown as { __appCanvas: Hook }).__appCanvas) as T, read.toString());
const edges = (page: Page) => hook(page, (h) => h.edges().map((e) => [e.from, e.to]));
const tool = (page: Page) => hook(page, (h) => h.ui()?.tool);
const editingId = (page: Page) => hook(page, (h) => h.ui()?.editing?.id);
const cardIds = (page: Page) => hook(page, (h) => h.rects().map((r) => r.id));

const boxOf = async (l: Locator) => (await l.boundingBox())!;
const centre = (b: { x: number; y: number; width: number; height: number }): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
const frame = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(0))));

/** No staged face waits and no height changes for 24 frames (as the other pinboard specs). */
async function settle(page: Page): Promise<void> {
  const quiet = () =>
    page.evaluate(
      () =>
        new Promise<boolean>((resolve) => {
          const h = (window as unknown as { __appCanvas?: Hook }).__appCanvas;
          if (!h) return resolve(false);
          const v = h.heights();
          let n = 0;
          const tick = () => {
            if (h.pendingFaces() > 0 || h.heights() !== v) return resolve(false);
            if (++n >= 24) return resolve(true);
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }),
    );
  await expect.poll(quiet, { message: 'the surface is quiet', timeout: 20_000, intervals: [100] }).toBe(true);
}

/**
 * The default pinboard at 100 %, the row of notes 40 px below the top (the island of the pinboards stays clear of it); the phone
 * mounts only the cards in its view.
 */
async function open(page: Page, hud = false): Promise<void> {
  if (hud) {
    await page.goto('/pinnwand?hud=1');
    await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThan(0);
  }
  const phone = (page.viewportSize()?.width ?? 1440) < 768;
  await openCanvasAt(page, { x: 0, y: -40, zoom: 1 }, phone ? 2 : 12);
  await settle(page);
}

/** A click on a card's upper part (never its checkbox, its „⋯“ or its pills' bands). */
async function pressPoint(page: Page, id: string): Promise<Point> {
  const b = await boxOf(card(page, id));
  return { x: b.x + b.width / 2, y: b.y + Math.min(14, b.height / 2) };
}

/** The places the four points had next to a card before N187 (18 px outside its sides' middles) and its middle. */
async function oldPointPlaces(page: Page, id: string): Promise<Point[]> {
  const b = await boxOf(card(page, id));
  const m = centre(b);
  return [m, { x: m.x, y: b.y - 10 }, { x: b.x + b.width + 10, y: m.y }, { x: m.x, y: b.y + b.height + 10 }, { x: b.x - 10, y: m.y }, { x: b.x + b.width - 6, y: b.y + 6 }];
}

/** The face of a card's „⋯“ (in its box) as drawn: its place and what it is built of. */
async function menuFace(page: Page, id: string) {
  return page
    .locator(`${SCENE} [data-cardmenu="${id}"] [role="button"] > div`)
    .first()
    .evaluate((el) => {
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height, radius: s.borderTopLeftRadius, border: s.borderTopWidth, borderColor: s.borderTopColor, background: s.backgroundColor };
    });
}

/** R13-GK4-G2: the draft's snap point stands where a point of `target` would – 9 px outside one of its sides' middles; its middle. */
async function expectSnapAt(page: Page, target: string): Promise<Point> {
  const t = await boxOf(card(page, target));
  const c = centre(await boxOf(page.locator(`${SCENE} [data-edgedraft="snap"]`)));
  const places = [
    { x: t.x + t.width / 2, y: t.y - 9 },
    { x: t.x + t.width + 9, y: t.y + t.height / 2 },
    { x: t.x + t.width / 2, y: t.y + t.height + 9 },
    { x: t.x - 9, y: t.y + t.height / 2 },
  ];
  expect(Math.min(...places.map((p) => Math.hypot(p.x - c.x, p.y - c.y))), 'the snap point at the place of the side’s point').toBeLessThanOrEqual(1.5);
  return c;
}

/** The right end of the text drawn in a card (its text nodes' line boxes, page px). */
async function textRight(page: Page, id: string): Promise<number> {
  return card(page, id).evaluate((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let right = -Infinity;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent?.trim()) continue;
      const r = document.createRange();
      r.selectNodeContents(n);
      for (const b of Array.from(r.getClientRects())) if (b.width > 0) right = Math.max(right, b.right);
    }
    return right;
  });
}

/** The text drawn in a card, line by line ([left, top, right] from the card's top-left corner, page px rounded). */
async function textLines(page: Page, id: string): Promise<number[][]> {
  return card(page, id).evaluate((el) => {
    const c = el.getBoundingClientRect();
    const out: number[][] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent?.trim()) continue;
      const r = document.createRange();
      r.selectNodeContents(n);
      for (const b of Array.from(r.getClientRects())) if (b.width > 0) out.push([Math.round(b.left - c.left), Math.round(b.top - c.top), Math.round(b.right - c.left)]);
    }
    return out;
  });
}

/** R13-GK4-B2: a first line that runs to the card's right edge (the Nachprüfung's case). */
const LONG_LINE = 'Morgen früh unbedingt den Bäcker anrufen wegen der Torte für Samstag';

/** The zoom island's steps to `want` % (ZOOM_STEPS: 100, 80, 67), then quiet. */
async function zoomTo(page: Page, want: number): Promise<void> {
  const label = page.locator(`${SCENE} [data-canvaszoom]`);
  const now = async () => Number((await label.innerText()).replace(/[^0-9]/g, ''));
  for (let i = 0; i < 6 && (await now()) !== want; i++) {
    const n = await now();
    await page.locator(`${SCENE} [data-canvasisland="zoom"]`).getByRole('button', { name: n > want ? 'Verkleinern' : 'Vergrößern', exact: true }).click();
    await expect.poll(now).not.toBe(n);
  }
  expect(await now()).toBe(want);
  await expect.poll(() => hook(page, (h) => Math.round(((h as unknown as { camera(): { zoom: number } | null }).camera()?.zoom ?? 0) * 100)), { message: 'the camera at the zoom' }).toBe(want);
  await settle(page);
}

/** The box of the one connection's arrow head (its second path). */
async function arrowHead(page: Page) {
  return (await page.locator(`${SCENE} [data-edge] path:nth-of-type(2)`).first().boundingBox())!;
}

/** An item card whose box lies whole in the view above the tools. */
async function itemInView(page: Page): Promise<string> {
  const vp = page.viewportSize()!;
  for (const l of await page.locator(`${SCENE} [data-canvascard][data-cardkind="item"]`).all()) {
    const b = await l.boundingBox();
    if (b && b.x >= 0 && b.y >= 60 && b.x + b.width <= vp.width && b.y + b.height <= vp.height - 140) return (await l.getAttribute('data-canvascard'))!;
  }
  throw new Error('no item card in view');
}

/** A finger's tap (CDP). */
async function fingerTap(page: Page, p: Point): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

test.describe('Pinnwand: Pfeil als Werkzeug (N187, SPEZ §6.2–§6.4, A12, Maus 1440) @desktop', { tag: ['@desktop', '@pinnwand'] }, () => {
  test('A12 without the tool: no point is ever mounted – rest, hovering, a chosen note, document and item card with the pointer on it, several chosen', async ({ page }) => {
    await open(page);
    await expect(points(page), 'rest').toHaveCount(0);
    const item = (await page.locator(`${SCENE} [data-canvascard][data-cardkind="item"]`).first().getAttribute('data-canvascard'))!;
    for (const id of [item, DOC, NOTE(2)]) {
      // hovering, not chosen
      await page.mouse.move(...(Object.values(centre(await boxOf(card(page, id)))) as [number, number]));
      await expect(points(page), `${id} hovered`).toHaveCount(0);
      // chosen, the pointer on it and where the points stood before N187
      const at = await pressPoint(page, id);
      await page.mouse.click(at.x, at.y);
      await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
      for (const p of await oldPointPlaces(page, id)) {
        await page.mouse.move(p.x, p.y);
        await frame(page);
        await expect(points(page), `${id} chosen, pointer at ${Math.round(p.x)}, ${Math.round(p.y)}`).toHaveCount(0);
      }
      // an item card's title opens with the choice: the first Esc closes it, the second lets go of the card
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(card(page, id)).toHaveAttribute('data-chosen', '0');
    }
    // several chosen (Strg+A), the pointer on one of them
    await page.mouse.move(...(Object.values(centre(await boxOf(card(page, NOTE(3)))))) as [number, number]);
    await page.keyboard.press('Control+a');
    await expect.poll(async () => (await hook(page, (h) => h.ui()?.selected ?? [])).length).toBeGreaterThan(1);
    await expect(points(page), 'several chosen').toHaveCount(0);
  });

  test('A12 with the tool: exactly four points at exactly the card under the mouse; P, V and Esc end it – Esc first; the hint and the crosshair', async ({ page }) => {
    await open(page);
    await page.mouse.move(...(Object.values(centre(await boxOf(card(page, NOTE(2)))))) as [number, number]);
    await page.keyboard.press('p');
    await expect(pinnwandWerkzeug(page, 'Pfeil')).toHaveAttribute('aria-pressed', 'true');
    await expect(pinnwandWerkzeug(page, 'Auswählen')).toHaveAttribute('aria-pressed', 'false');
    const hint = page.locator(`${SCENE} [data-canvasisland="arrowhint"]`);
    await expect(hint).toHaveText(/^Pfeil · von Karte zu Karte ziehen\s*·\s*Esc\s*beendet$/);
    await expect(hint).toHaveAttribute('aria-label', 'Pfeil: von Karte zu Karte ziehen, Esc beendet');
    await expect(surface(page)).toHaveCSS('cursor', 'crosshair');
    await expect(card(page, NOTE(2))).toHaveCSS('cursor', 'crosshair');
    for (const n of [2, 3, 1]) {
      await page.mouse.move(...(Object.values(centre(await boxOf(card(page, NOTE(n)))))) as [number, number]);
      await expect(pointsOf(page, NOTE(n)), `note ${n} under the mouse`).toHaveCount(4);
      await expect(points(page).filter({ has: page.locator('[data-edgedot]') }), 'at no other card').toHaveCount(4);
    }
    // R13-GK4-G3: a point is 16 px outside – a face of 12 in a 2-px ring (the attrappe), its middle 9 px outside the side's middle
    const dot = page.locator(`${SCENE} [data-cardcontrols="${NOTE(1)}"] [data-edgepoint="1"] [data-edgedot]`);
    const db = await boxOf(dot);
    expect([Math.round(db.width), Math.round(db.height)], 'the point 16 × 16').toEqual([16, 16]);
    await expect(dot).toHaveCSS('border-top-width', '2px');
    const n1 = await boxOf(card(page, NOTE(1)));
    expect(Math.abs(centre(db).x - (n1.x + n1.width + 9)) + Math.abs(centre(db).y - (n1.y + n1.height / 2)), 'its middle 9 px outside').toBeLessThanOrEqual(1);
    // the document as well (N187: only in the tool, only under the pointer)
    await page.mouse.move(...(Object.values(centre(await boxOf(card(page, DOC))))) as [number, number]);
    await expect(pointsOf(page, DOC)).toHaveCount(4);
    // free space: none
    const s = await boxOf(surface(page));
    await page.mouse.move(s.x + s.width / 2, s.y + s.height - 140);
    await expect(points(page)).toHaveCount(0);
    // Esc ends the tool first (nothing chosen, the focus stays); P switches it on and off; V ends it
    await page.keyboard.press('Escape');
    await expect.poll(() => tool(page)).toBe('select');
    await expect(page.locator(`${SCENE} [data-canvasisland="arrowhint"]`)).toHaveCount(0);
    await page.keyboard.press('p');
    await expect.poll(() => tool(page)).toBe('arrow');
    await page.keyboard.press('p');
    await expect.poll(() => tool(page)).toBe('select');
    await page.keyboard.press('p');
    await page.keyboard.press('v');
    await expect.poll(() => tool(page)).toBe('select');
    await expect(surface(page)).not.toHaveCSS('cursor', 'crosshair');
  });

  test('a pull from the card body in the tool connects: the card stays, the side of the press is filled, dashed draft with ring and ONE snap point; the tool stays on; one Strg+Z', async ({ page }) => {
    await open(page);
    await pfeilWerkzeug(page);
    const a = await boxOf(card(page, NOTE(2)));
    const b = centre(await boxOf(card(page, NOTE(3))));
    // pressed near the right edge of the card's body: the right side starts the pull
    const from = { x: a.x + a.width - 8, y: a.y + a.height / 2 };
    await page.mouse.move(from.x, from.y);
    await expect(pointsOf(page, NOTE(2))).toHaveCount(4);
    await mouseDrag(page, from, b, {
      steps: 18,
      during: async () => {
        await expect(page.locator(`${SCENE} [data-edgedraft="line"]`)).toHaveCSS('opacity', '1');
        await expect(page.locator(`${SCENE} [data-edgedraft="line"]`)).toHaveCSS('background-image', /repeating-linear-gradient/);
        await expect(page.locator(`${SCENE} [data-edgedraft="ring"]`)).toHaveCSS('opacity', '1');
        await expect(page.locator(`${SCENE} [data-edgedraft="snap"]`)).toHaveCSS('opacity', '1');
        // the source keeps its four points; the pressed side's point is filled, the others are not
        await expect(pointsOf(page, NOTE(2))).toHaveCount(4);
        await expect(pointsOf(page, NOTE(3)), 'the target shows no points').toHaveCount(0);
        const fills = await page.locator(`${SCENE} [data-cardcontrols="${NOTE(2)}"] [data-edgedot]`).evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor));
        const ring = await page.locator(`${SCENE} [data-cardcontrols="${NOTE(2)}"] [data-edgedot]`).first().evaluate((el) => getComputedStyle(el).borderTopColor);
        expect(fills.filter((f) => f === ring), 'one point filled in the accent').toHaveLength(1);
        expect(await page.locator(`${SCENE} [data-cardcontrols="${NOTE(2)}"] [data-edgepoint="1"] [data-edgedot]`).evaluate((el) => getComputedStyle(el).backgroundColor), 'the right one').toBe(ring);
        // R13-GK4-B3, -G2: the snap point where the target side's point would stand; the neighbour 24 px away leaves no room for a
        // head before it – the line runs into the point, the head rests (the far pull below shows it)
        await expectSnapAt(page, NOTE(3));
        await expect(page.locator(`${SCENE} [data-edgedraft="head"]`), 'no room for the head').toHaveCSS('opacity', '0');
      },
    });
    await expect.poll(() => edges(page)).toEqual([[NOTE(2), NOTE(3)]]);
    // the card did not move; the tool stays on for the next arrow
    const after = await boxOf(card(page, NOTE(2)));
    expect(Math.abs(after.x - a.x) + Math.abs(after.y - a.y), 'the card stays where it was').toBeLessThanOrEqual(1);
    expect(await tool(page)).toBe('arrow');
    await expect(page.locator(`${SCENE} [data-edgedraft="line"]`)).toHaveCSS('opacity', '0');
    // a second arrow at once: note 3 to note 1; a third from note 2 again (the same card pulls every time: its pad, PullPad)
    await mouseDrag(page, centre(await boxOf(card(page, NOTE(3)))), centre(await boxOf(card(page, NOTE(1)))), { steps: 16 });
    await expect.poll(async () => (await edges(page)).length).toBe(2);
    const a2 = await boxOf(card(page, NOTE(2)));
    await mouseDrag(page, { x: a2.x + 30, y: a2.y + a2.height / 2 }, centre(await boxOf(card(page, NOTE(4)))), {
      steps: 16,
      during: async () => {
        // R13-GK4-B3, -G2: the far target – the snap point at its side's point, the open head (two arms of the attrappe's 12)
        // before its halo (radius 11), never under it
        const c = await expectSnapAt(page, NOTE(4));
        await expect(page.locator(`${SCENE} [data-edgedraft="head"]`)).toHaveCSS('opacity', '1');
        const arms = await page.locator(`${SCENE} [data-edgedraft="head"] > div`).all();
        expect(arms).toHaveLength(2);
        for (const arm of arms) {
          const a = await boxOf(arm);
          const nx = Math.max(a.x, Math.min(c.x, a.x + a.width));
          const ny = Math.max(a.y, Math.min(c.y, a.y + a.height));
          expect(Math.hypot(nx - c.x, ny - c.y), 'the head before the snap point’s halo').toBeGreaterThanOrEqual(10.5);
          expect(Math.max(a.width, a.height), 'an arm as long as the attrappe’s (12)').toBeGreaterThanOrEqual(9);
        }
      },
    });
    await expect.poll(async () => (await edges(page)).length).toBe(3);
    // one undo entry per arrow
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await expect.poll(() => edges(page)).toEqual([[NOTE(2), NOTE(3)]]);
    await page.keyboard.press('Control+z');
    await expect.poll(() => edges(page)).toEqual([]);
  });

  test('released on free space: a new note there, connected – one Strg+Z takes both back; on the card itself nothing', async ({ page }) => {
    await open(page);
    await pfeilWerkzeug(page);
    const before = await cardIds(page);
    // on its own card: nothing
    const a = await boxOf(card(page, NOTE(2)));
    await mouseDrag(page, { x: a.x + 20, y: a.y + a.height / 2 }, { x: a.x + a.width - 20, y: a.y + a.height / 2 }, { steps: 10 });
    expect(await edges(page)).toEqual([]);
    // free space: 30 below the lowest card (world units at 100 %), left of the tools
    const s = await boxOf(surface(page));
    const lowest = await page.evaluate(() => {
      const h = (window as unknown as { __appCanvas: { rects(): { y: number; height: number }[]; camera(): { y: number } } }).__appCanvas;
      return Math.max(...h.rects().map((r) => r.y + r.height)) - h.camera().y;
    });
    const free = { x: s.x + 300, y: s.y + lowest + 30 };
    expect(free.y, 'free space in view').toBeLessThan(s.y + s.height - 110);
    await mouseDrag(page, centre(a), free, {
      steps: 16,
      during: async () => {
        await expect(page.locator(`${SCENE} [data-edgedraft="line"]`), 'the draft follows').toHaveCSS('opacity', '1');
        await expect(page.locator(`${SCENE} [data-edgedraft="ring"]`), 'no target under the pointer').toHaveCSS('opacity', '0');
      },
    });
    await expect.poll(async () => (await cardIds(page)).length).toBe(before.length + 1);
    const note = (await cardIds(page)).find((id) => !before.includes(id))!;
    await expect.poll(() => edges(page)).toEqual([[NOTE(2), note]]);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await cardIds(page)).length, 'one entry: the note goes …').toBe(before.length);
    await expect.poll(() => edges(page), '… with its connection').toEqual([]);
  });

  test('writing by a double click: off in the tool, as before without it', async ({ page }) => {
    await open(page);
    const c = await boxOf(card(page, NOTE(4)));
    await pfeilWerkzeug(page);
    let mouse = await timedMouse(page);
    await mouse.click(c.x + 40, c.y + 20, 0);
    await mouse.click(c.x + 40, c.y + 20, 120, 2);
    await mouse.detach();
    await frame(page);
    expect(await editingId(page), 'no writing in the tool').toBeUndefined();
    await pfeilWerkzeug(page, false);
    // without the tool the double click writes in the note as before
    mouse = await timedMouse(page);
    await mouse.click(c.x + 40, c.y + 20, 0);
    await mouse.click(c.x + 40, c.y + 20, 120, 2);
    await mouse.detach();
    await expect.poll(() => editingId(page)).toBe(NOTE(4));
  });

  // r14-pw (E27, N214; L-78): the two pills right and bottom again instead of the corner grip (überholt: „ONE corner grip“)
  test('the chosen card (§6.3; R13-GK4-B2; r14-pw E27): its ring, „⋯“ above the top-right corner, the pills right and bottom, no corner grip; the right pill widens a note (one entry)', async ({ page }) => {
    await open(page);
    for (const id of [DOC, NOTE(2)]) {
      const at = await pressPoint(page, id);
      await page.mouse.click(at.x, at.y);
      await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
      const b = await boxOf(card(page, id));
      const controls = page.locator(`${SCENE} [data-cardcontrols="${id}"]`);
      await expect(controls.locator('[data-cardring="chosen"]')).toHaveCount(1);
      // the ring 3 px outside, 2 px wide
      const ring = await boxOf(controls.locator('[data-cardring="chosen"]'));
      expect(Math.abs(ring.x - (b.x - 3)) + Math.abs(ring.width - (b.width + 6)), 'the ring 3 px out').toBeLessThanOrEqual(1);
      const menu = await boxOf(controls.locator('[data-cardmenu]'));
      expect([Math.round(menu.width), Math.round(menu.height)], '„⋯“ 28 × 28').toEqual([28, 28]);
      // R13-GK4-B2 (Leitung 2026-11-15; überholt: inside, 8 px from the edges): above the corner, flush with the right edge, 4 px
      // above the ring
      expect(Math.abs(b.x + b.width - (menu.x + menu.width)), '„⋯“ flush with the right edge').toBeLessThanOrEqual(1);
      expect(Math.abs(ring.y - 4 - (menu.y + menu.height)), '„⋯“ 4 px above the ring').toBeLessThanOrEqual(1);
      await expect(controls.locator('[data-grip="corner"]'), 'no corner grip (E27)').toHaveCount(0);
      await expect(controls.locator('[data-grippill="width"]')).toHaveCount(1);
      await expect(controls.locator('[data-grippill="height"]'), 'a note and a document: the bottom pill too').toHaveCount(1);
      // on the ring's middle line (2 px out), at the edge's middle or beside it (a connection there)
      const right = await boxOf(controls.locator('[data-grippill="width"]'));
      const bottom = await boxOf(controls.locator('[data-grippill="height"]'));
      expect(Math.abs(right.x + right.width / 2 - (b.x + b.width + 2)), 'the right pill on the ring').toBeLessThanOrEqual(1);
      expect(Math.abs(bottom.y + bottom.height / 2 - (b.y + b.height + 2)), 'the bottom pill on the ring').toBeLessThanOrEqual(1);
      await expect(points(page)).toHaveCount(0);
      await page.keyboard.press('Escape');
    }
    // the right pill widens the note by 80 px (snapped to 8), its height follows the text; one Strg+Z
    const at = await pressPoint(page, NOTE(2));
    // r14-gl6: past the double tap's window – the loop's last click on this note was about 100 ms before, so this click wrote in it,
    // and since R14-GL6-B4 the pull on its pill keeps that writing (Strg+Z then went to the field, not to the resize)
    await page.waitForTimeout(400);
    await page.mouse.click(at.x, at.y);
    await expect(page.locator(`${SCENE} [data-cardediting]`), 'chosen, not written in').toHaveCount(0);
    const w0 = (await boxOf(card(page, NOTE(2)))).width;
    const g = centre(await boxOf(page.locator(`${SCENE} [data-cardcontrols="${NOTE(2)}"] [data-grippill="width"]`)));
    await mouseDrag(page, g, { x: g.x + 80, y: g.y }, { steps: 10 });
    await expect.poll(async () => Math.round((await boxOf(card(page, NOTE(2)))).width)).toBe(Math.round(w0 + 80));
    await page.keyboard.press('Control+z');
    await expect.poll(async () => Math.round((await boxOf(card(page, NOTE(2)))).width)).toBe(Math.round(w0));
  });

  test('R13-GK4-B2 (Leitung 2026-11-15): „⋯“ above the top-right corner, never over the text – one line and a long first line at 100, 80 and 67 %; the text chosen as at rest', async ({ page }) => {
    await open(page);
    // the one-line note of the seed and a note with a long first line (N at the pointer, typed)
    const quote = 'canvas-allgemein~doc~note-05';
    const before = new Set(await cardIds(page));
    await page.mouse.move(520, 690);
    await page.keyboard.press('n');
    await expect.poll(() => editingId(page)).toBeDefined();
    await page.keyboard.type(LONG_LINE);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect.poll(() => editingId(page)).toBeUndefined();
    const long = (await cardIds(page)).find((id) => !before.has(id))!;
    expect(long, 'the new note').toBeDefined();
    await settle(page);
    let look: Awaited<ReturnType<typeof menuFace>> | undefined;
    for (const zoom of [100, 80, 67]) {
      await zoomTo(page, zoom);
      for (const id of [quote, long]) {
        const rest = await textLines(page, id);
        await page.mouse.click(...(Object.values(await pressPoint(page, id)) as [number, number]));
        await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
        await page.mouse.move(1430, 600);
        await frame(page);
        const c = await boxOf(card(page, id));
        const ring = await boxOf(page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-cardring="chosen"]`));
        const face = await menuFace(page, id);
        look ??= face;
        const at = `${id === quote ? 'one line' : 'long first line'} at ${zoom} %`;
        expect([Math.round(face.width), Math.round(face.height)], `„⋯“ 28 × 28, ${at}`).toEqual([28, 28]);
        expect(Math.abs(c.x + c.width - (face.x + face.width)), `flush with the right edge, ${at}`).toBeLessThanOrEqual(1);
        expect(Math.abs(ring.y - 4 - (face.y + face.height)), `4 px above the ring, ${at}`).toBeLessThanOrEqual(1);
        expect(face.y + face.height, `the face off the card, ${at}`).toBeLessThanOrEqual(c.y - 6);
        expect(await textLines(page, id), `the text as at rest, ${at}`).toEqual(rest);
        expect(await textRight(page, id), `the whole text in the card, ${at}`).toBeLessThanOrEqual(c.x + c.width);
        await expect(page.locator(`${SCENE} [data-cardmenufade]`), `no fade over the text, ${at}`).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(card(page, id)).toHaveAttribute('data-chosen', '0');
      }
    }
    // every kind the same button: a document and the image's (none in the seed – the document stands for it)
    await zoomTo(page, 100);
    await page.mouse.click(...(Object.values(await pressPoint(page, DOC)) as [number, number]));
    const doc = await menuFace(page, DOC);
    expect([doc.radius, doc.border, doc.borderColor, doc.background], 'the document’s „⋯“ built as the note’s').toEqual([look!.radius, look!.border, look!.borderColor, look!.background]);
  });

  test('R13-GK4-G1, -B4 (Leitung 2026-11-15): the item card’s „⋯“ the same button over its right corner, its chip over the left corner – the middle of the top edge free, an arrow’s head there visible; narrow: the chip without its chevron, then below', async ({ page }) => {
    // the camera 300 to the right: the item cards (x 1200) keep room to widen to 320 in the view
    await openCanvasAt(page, { x: 300, y: -40, zoom: 1 }, 12);
    await settle(page);
    const quote = 'canvas-allgemein~doc~note-05';
    // an arrow from the note above into the item card's top middle (the tool's pull)
    const item = await itemInView(page);
    await pfeilWerkzeug(page);
    await mouseDrag(page, centre(await boxOf(card(page, quote))), centre(await boxOf(card(page, item))), { steps: 12 });
    await expect.poll(() => edges(page)).toEqual([[quote, item]]);
    await pfeilWerkzeug(page, false);
    await page.mouse.click(...(Object.values(await pressPoint(page, quote)) as [number, number]));
    const noteFace = await menuFace(page, quote);
    await page.keyboard.press('Escape');
    const check = async (label: string) => {
      await page.mouse.click(...(Object.values(await pressPoint(page, item)) as [number, number]));
      await expect(card(page, item)).toHaveAttribute('data-chosen', '1');
      await page.mouse.move(1430, 600);
      await frame(page);
      const it = await boxOf(card(page, item));
      const face = await menuFace(page, item);
      const chip = await boxOf(page.locator(`${SCENE} [data-cardfields="${item}"] [role="button"] > div > div`).first());
      const head = await arrowHead(page);
      const mid = it.x + it.width / 2;
      expect([Math.round(face.width), Math.round(face.height)], `the „⋯“ 28 × 28, ${label}`).toEqual([28, 28]);
      expect([face.radius, face.border, face.borderColor, face.background], `built as the note’s, ${label}`).toEqual([noteFace.radius, noteFace.border, noteFace.borderColor, noteFace.background]);
      expect(Math.abs(face.x + face.width - (it.x + it.width)), `the „⋯“ flush with the right edge, ${label}`).toBeLessThanOrEqual(1);
      expect(Math.abs(it.y - 7 - (face.y + face.height)), `the „⋯“ 7 px above the card, ${label}`).toBeLessThanOrEqual(1);
      expect(Math.round(chip.height), `the chip as high as the „⋯“, ${label}`).toBe(28);
      expect(Math.abs(chip.x - it.x), `the chip flush with the left edge, ${label}`).toBeLessThanOrEqual(1);
      // the head arrives at the top middle (its tip, a corner of its box on a slanted line) and nothing of the row covers it
      expect(head.x - 1 <= mid && mid <= head.x + head.width + 1 && head.y + head.height <= it.y + 1, `the head at the top middle, ${label}`).toBe(true);
      for (const [name, r] of [
        ['„⋯“', face],
        ['chip', chip],
      ] as const) {
        expect(r.x + r.width <= mid - 16 || r.x >= mid + 16 || r.y >= it.y + it.height, `${name} off the middle of the top edge, ${label}`).toBe(true);
        expect(r.x + r.width <= head.x || r.x >= head.x + head.width || r.y + r.height <= head.y || r.y >= head.y + head.height, `${name} off the arrow’s head, ${label}`).toBe(true);
      }
      // the place by the rule (fieldChipPlace, zoom 1): with its chevron while it ends 16 px before the middle, then without it,
      // then below the card – the chip's own width without the chevron decides
      const chevron = await page.locator(`${SCENE} [data-cardfields="${item}"] [data-cardfieldschevron]`).evaluate((el) => el.getBoundingClientRect().width);
      const bare = chip.width - chevron;
      const room = it.width / 2 - 16;
      const place = bare + 18 <= room + 0.5 ? 'full' : bare <= room + 0.5 ? 'compact' : 'below';
      expect(Math.round(chevron), `the chevron ${place === 'full' ? 'shown' : 'gone'}, ${label}`).toBe(place === 'full' ? 18 : 0);
      if (place === 'below') expect(Math.abs(chip.y - (it.y + it.height + 7)), `the chip 7 px below the card, ${label}`).toBeLessThanOrEqual(1);
      else expect(Math.abs(chip.y + chip.height - (face.y + face.height)), `the chip on the „⋯“’s line, ${label}`).toBeLessThanOrEqual(1);
      await page.keyboard.press('Escape');
      return place;
    };
    // r14-pw (E27, L-78): the right pill (its band under it; überholt: r13-gk4's corner grip)
    const grip = async () => centre(await boxOf(page.locator(`${SCENE} [data-cardcontrols="${item}"] [data-grippill="width"]`)));
    /** The right pill of the chosen item card pulled to `width` (the grid's 8). */
    const widen = async (width: number) => {
      await page.mouse.click(...(Object.values(await pressPoint(page, item)) as [number, number]));
      await expect(card(page, item)).toHaveAttribute('data-chosen', '1');
      const g = await grip();
      const now = (await boxOf(card(page, item))).width;
      await mouseDrag(page, g, { x: g.x + width - now, y: g.y }, { steps: 8 });
      await expect.poll(async () => Math.round((await boxOf(card(page, item))).width)).toBe(width);
      await page.keyboard.press('Escape');
    };
    // the seed's width (220), 240 and 320: by the rule; 320 leaves room for the chevron, the least width (160) puts it below
    await check('220 px');
    await widen(240);
    await check('240 px');
    await widen(320);
    expect(await check('320 px')).toBe('full');
    await widen(160);
    expect(await check('160 px')).toBe('below');
  });

  test('R13-GK4-B1: the tool’s Esc stays with the pinboard – in another view the first Esc is that view’s; back on the pinboard the tool is on and Esc ends it', async ({ page }) => {
    await open(page);
    await pfeilWerkzeug(page);
    await ansicht(page, 'Kalender');
    // the hidden pinboard holds no Esc layer, and the first Esc reaches the calendar's page
    expect(await page.evaluate(() => (globalThis as unknown as { __appEscapeLayers?: { layers: unknown[] } }).__appEscapeLayers?.layers.length ?? 0), 'no layer of the hidden pinboard').toBe(0);
    await page.evaluate(() => {
      const w = window as unknown as { __escSeen: number };
      w.__escSeen = 0;
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') w.__escSeen++;
      });
    });
    await page.keyboard.press('Escape');
    await expect.poll(() => page.evaluate(() => (window as unknown as { __escSeen: number }).__escSeen), { message: 'the first Esc is the calendar’s' }).toBe(1);
    expect(await tool(page), 'the tool waits for the pinboard').toBe('arrow');
    await ansicht(page, 'Pinnwand');
    await expect(page.locator(`${SCENE} [data-canvasisland="arrowhint"]`)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect.poll(() => tool(page)).toBe('select');
  });

  test('two chosen cards: their menu offers „Verbinden“ – from the first chosen to the second', async ({ page }) => {
    await open(page);
    // one card chosen: no „Verbinden“, but „Verbinden mit …“ as before (its „⋯“ inside the card)
    const a = await pressPoint(page, NOTE(1));
    await page.mouse.click(a.x, a.y);
    await expect(card(page, NOTE(1))).toHaveAttribute('data-chosen', '1');
    await page.locator(`${SCENE} [data-cardmenu="${NOTE(1)}"]`).getByRole('button').click();
    await expect(page.getByRole('menuitem', { name: 'Verbinden mit …' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /^Verbinden: / })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    // the second card with Umschalt: the menu of the two (a right click on one of them) offers „Verbinden“
    const b = await pressPoint(page, NOTE(3));
    await page.keyboard.down('Shift');
    await page.mouse.click(b.x, b.y);
    await page.keyboard.up('Shift');
    expect(await hook(page, (h) => h.ui()?.selected ?? [])).toEqual([NOTE(1), NOTE(3)]);
    await page.mouse.click(b.x, b.y + 10, { button: 'right' });
    const row = page.getByRole('menuitem', { name: /^Verbinden: / });
    await expect(row).toHaveAccessibleName('Verbinden: „Milch, Brot, Kaffee“ mit „Anna fragen wegen Samstag“');
    await row.click();
    await expect.poll(() => edges(page)).toEqual([[NOTE(1), NOTE(3)]]);
    await page.keyboard.press('Control+z');
    await expect.poll(() => edges(page), 'one undo entry').toEqual([]);
  });

  test('A13: no render of the surface, the cards or their faces while a pull runs – the release renders (counter case)', async ({ page }) => {
    await open(page, true);
    await pfeilWerkzeug(page);
    const a = centre(await boxOf(card(page, NOTE(2))));
    const b = centre(await boxOf(card(page, NOTE(3))));
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(a.x + 12, a.y + 4, { steps: 2 });
    await expect(page.locator(`${SCENE} [data-edgedraft="line"]`)).toHaveCSS('opacity', '1');
    await frame(page);
    const on = await page.evaluate(() => (window as unknown as RenderWindow).__appRenderWindow.start('gk4-pfeil'));
    expect(on, 'the measurement is on (?hud=1)').toBe(true);
    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(a.x + 12 + ((b.x - a.x - 12) * i) / 12, a.y + 4 + ((b.y - a.y - 4) * i) / 12);
      await frame(page);
    }
    await expect(page.locator(`${SCENE} [data-edgedraft="snap"]`)).toHaveCSS('opacity', '1');
    const during = await page.evaluate(() => (window as unknown as RenderWindow).__appRenderWindow.stop());
    test.info().annotations.push({ type: 'renders while pulling', description: JSON.stringify(during) });
    for (const name of ['CanvasSurface', 'CanvasCard', 'CanvasCardFace']) expect(during[name] ?? 0, `${name} while pulling`).toBe(0);
    await page.evaluate(() => (window as unknown as RenderWindow).__appRenderWindow.start('gk4-loslassen'));
    await page.mouse.up();
    await expect.poll(async () => (await edges(page)).length).toBe(1);
    await frame(page);
    const release = await page.evaluate(() => (window as unknown as RenderWindow).__appRenderWindow.stop());
    test.info().annotations.push({ type: 'renders at the release', description: JSON.stringify(release) });
    expect(Object.values(release).reduce((s, n) => s + n, 0), 'the release renders (counter case)').toBeGreaterThan(0);
  });
});

for (const device of ['ipad', 'mobile'] as const) {
  test.describe(`Pinnwand: Pfeil als Werkzeug am Touch (N187, A8, A12, ${device === 'ipad' ? '820' : '390'}) @${device}`, { tag: [`@${device}`, '@pinnwand'] }, () => {
    test('A12 at the touch: a tap chooses and shows no point; in the tool a tap shows four (44 px) at that card only; a finger’s pull from the body connects; A8 and the hint', async ({ page }) => {
      await open(page);
      // without the tool: a tap on a note (the phone: opens its page – there are no points either)
      if (device === 'ipad') {
        await fingerTap(page, await pressPoint(page, NOTE(1)));
        await expect(card(page, NOTE(1))).toHaveAttribute('data-chosen', '1');
        await expect(points(page), 'chosen at the touch').toHaveCount(0);
        // the chosen card's „⋯“ and its bottom band take 44 px (A8; r14-pw E27 – überholt: the corner grip; the right band of a note
        // of one line, which runs on over the square below its corner since R14-PW-B3: pinnwand-pillen.spec.ts)
        await expectTouchZiel(page.locator(`${SCENE} [data-cardcontrols="${NOTE(1)}"] [data-cardmenu]`), 44);
        await expectTouchZiel(page.locator(`${SCENE} [data-cardcontrols="${NOTE(1)}"] [data-grip="height"]`).first(), 44);
        await page.keyboard.press('Control+a');
        await expect.poll(async () => (await hook(page, (h) => h.ui()?.selected ?? [])).length).toBeGreaterThan(1);
        await expect(points(page), 'several chosen').toHaveCount(0);
        await page.keyboard.press('Escape');
        // R13-GK4-B6: a document and an item card tapped and chosen show none either (A12: note, document and item card)
        await fingerTap(page, await pressPoint(page, DOC));
        await expect(card(page, DOC)).toHaveAttribute('data-chosen', '1');
        await frame(page);
        await expect(points(page), 'a document chosen at the touch').toHaveCount(0);
        await page.keyboard.press('Escape');
        // the item cards stand right of the view at 820 px (x 1200): the camera there for them, then back
        await openCanvasAt(page, { x: 800, y: 100, zoom: 1 }, 3);
        await settle(page);
        const item = await itemInView(page);
        await fingerTap(page, await pressPoint(page, item));
        await expect(card(page, item)).toHaveAttribute('data-chosen', '1');
        await frame(page);
        await expect(points(page), 'an item card chosen at the touch').toHaveCount(0);
        await open(page);
      }
      await expectTouchZiel(pinnwandWerkzeug(page, 'Pfeil'), 44);
      await pfeilWerkzeug(page);
      const hint = page.locator(`${SCENE} [data-canvasisland="arrowhint"]`);
      await expect(hint).toHaveText(/Pfeil · von Karte zu Karte ziehen$/);
      await expectLesbar(hint);
      await expect(points(page), 'the tool alone shows none').toHaveCount(0);
      await fingerTap(page, await pressPoint(page, NOTE(1)));
      await expect(pointsOf(page, NOTE(1))).toHaveCount(4);
      await expect(page.locator(`${SCENE} [data-edgepoint]`)).toHaveCount(4);
      await expectTouchZiel(page.locator(`${SCENE} [data-cardcontrols="${NOTE(1)}"] [data-edgepoint="2"]`), 44);
      expect(await hook(page, (h) => h.ui()?.selected ?? []), 'a tap in the tool chooses nothing').toEqual([]);
      // a finger's pull from the body of the document below onto note 1 connects (no hold, the card stays)
      const a = await boxOf(card(page, DOC));
      await touchDrag(page, { x: a.x + Math.min(a.width / 2, 120), y: a.y + 40 }, centre(await boxOf(card(page, NOTE(1)))), { steps: 16 });
      await expect.poll(() => edges(page)).toEqual([[DOC, NOTE(1)]]);
      const after = await boxOf(card(page, DOC));
      expect(Math.abs(after.x - a.x) + Math.abs(after.y - a.y), 'the card stays').toBeLessThanOrEqual(1);
      expect(await tool(page)).toBe('arrow');
    });

    if (device === 'ipad')
      test('R13-GK4-B2, -B7, -G1 at the touch (80 % and 100 %): „⋯“ above the corner, its face flush with the right edge, its hit of 44 reaching 8 px beyond; the item card’s chip over the left corner', async ({ page }) => {
        for (const zoom of [0.8, 1]) {
          await openCanvasAt(page, { x: 0, y: -40, zoom }, 12);
          await settle(page);
          const rest = await textLines(page, NOTE(1));
          await fingerTap(page, await pressPoint(page, NOTE(1)));
          await expect(card(page, NOTE(1))).toHaveAttribute('data-chosen', '1');
          await frame(page);
          const c = await boxOf(card(page, NOTE(1)));
          const face = await menuFace(page, NOTE(1));
          const hit = await boxOf(page.locator(`${SCENE} [data-cardmenu="${NOTE(1)}"] [role="button"]`));
          const at = `at ${zoom * 100} %`;
          expect(Math.abs(c.x + c.width - (face.x + face.width)), `the face flush with the right edge ${at}`).toBeLessThanOrEqual(1);
          expect(Math.abs(c.y - 7 - (face.y + face.height)), `the face 7 px above the card ${at}`).toBeLessThanOrEqual(1);
          expect([Math.round(hit.width), Math.round(hit.height)], `the hit 44 × 44 ${at}`).toEqual([44, 44]);
          expect(Math.abs(hit.x + hit.width - (c.x + c.width + 8)) + Math.abs(hit.y + hit.height - (face.y + face.height)), `the hit 8 px beyond the edge, ending with the face ${at}`).toBeLessThanOrEqual(1.5);
          expect(await textLines(page, NOTE(1)), `the text as at rest ${at}`).toEqual(rest);
          await page.keyboard.press('Escape');
        }
        // the item card (right of the view at 820 px: the camera there): the face flush with the right edge, the chip at the left
        // edge – on the „⋯“'s line where it ends before the free middle, else 7 px below the card (G1, fieldChipPlace)
        await openCanvasAt(page, { x: 800, y: 100, zoom: 1 }, 3);
        await settle(page);
        const item = await itemInView(page);
        await fingerTap(page, await pressPoint(page, item));
        await expect(card(page, item)).toHaveAttribute('data-chosen', '1');
        await frame(page);
        const it = await boxOf(card(page, item));
        const face = await menuFace(page, item);
        const chip = await boxOf(page.locator(`${SCENE} [data-cardfields="${item}"] [role="button"] > div > div`).first());
        expect(Math.abs(it.x + it.width - (face.x + face.width)), 'the item card’s face flush with the right edge').toBeLessThanOrEqual(1);
        expect(Math.abs(chip.x - it.x), 'the chip flush with the left edge').toBeLessThanOrEqual(1);
        const above = Math.abs(chip.y + chip.height - (face.y + face.height)) <= 1 && chip.x + chip.width <= it.x + it.width / 2 - 16 + 0.5;
        const below = Math.abs(chip.y - (it.y + it.height + 7)) <= 1;
        expect(above || below, `the chip on the „⋯“’s line before the middle or below the card (chip ${JSON.stringify(chip)}, card ${JSON.stringify(it)})`).toBe(true);
        await expectTouchZiel(page.locator(`${SCENE} [data-cardfields="${item}"]`).getByRole('button'), 44);
      });
  });
}
