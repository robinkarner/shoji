// r13-z0 (Auftrag runde13-zeichnen, Paket Z0 „Verbindungen zwischen Pinnwand-Karten“; Robin N069 „Pfeile, dann Freihand“) –
// the early review's step (Anlauf = requirements 1 to 3 in the project desktop):
// (a) the ends stick to moving cards in the same frame (± 1 px) – dragging one card, a group, the landing, springing back (Esc),
//     vanishing into the delete zone, the size grip – without a React render per frame: the connection layers render once at the
//     lift and once after the landing (render windows of the surface, ?hud=1; the counter case is the lift's render itself);
// (b) is measured at the production export (tests/perf/tools/pinnwand.cjs, ziehen-verbindungen), not here;
// (c) without connections nothing changes (no connection is drawn, no live layer while dragging).
// Load: the default pinboard (12 cards) with `?links=12` – 12 connections between neighbours and a knot card with 8 (seed.ts
// edgeLoad). Every frame is read in requestAnimationFrame: the live ends (data-edgeend, empty views at the ends) against the side
// middles of the card as drawn – its transform (translate, scale) and size from its own style, never its bounding box (the tilt).
// The rest of the package (requirements 4 to 7, 12): the points outside a card and what stays hittable, a pull onto a card, onto
// free space, onto itself and with Esc, the target mode by menu (bar, line, Esc) and by keys, choosing a line (hand, click, cards
// win, „Verbindungen (n) ›“), its label (double click, Enter, Esc, a click beside), its menu (right click, „⋯“, Umschalt+F10),
// Entf with undo, a card's removal with its connections, the `.canvas` export; the render probe's counter case (a label change
// writes the resting drawing, R13-Z0-B3). iPad: points at the chosen card, the menu, a tap on a line; the phone: the menu way.
// R13-Z0-B5 (desktop, iPad): a line under the chosen card's „⋯“ or across its width grip never takes their press.
// Console errors fail every case (fixtures.ts).

import { readFileSync } from 'node:fs';

import type { Download, Locator, Page } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';

import { pfeilWerkzeug } from './ansicht';
import { boxOf, expect, gotoReady, mouseDrag, type Point, test, timedMouse, touchDrag } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-canvascard="${id}"]`);
const GAP = 6;

interface Cam {
  x: number;
  y: number;
  zoom: number;
}
interface EdgeRow {
  id: string;
  from: string;
  to: string;
  ends: string;
}
interface GestureRecord {
  kind: string;
  renders: Record<string, number> | null;
  endRenders: Record<string, number> | null;
}
type RenderWindow = { __appRenderWindow: { start(l: string): boolean; stop(): Record<string, number> } };
type CanvasHook = {
  count: number;
  records: GestureRecord[];
  camera(): Cam | null;
  edges(): EdgeRow[];
  rects(): { id: string; x: number; y: number; width: number; height: number }[];
  pendingFaces(): number;
  heights(): number;
};
/** One live end in one frame: how far it lies from the nearest side middle of its card as drawn (screen px). */
interface EndSample {
  id: string;
  end: 'from' | 'to';
  card: string;
  off: number;
}
interface Frame {
  t: number;
  rows: EndSample[];
  /** The resting layer's connections in this frame. */
  resting: string[];
  /** The moving card's place (world units, its style). */
  at: { x: number; y: number } | null;
}

const hook = (page: Page) => page.evaluate(() => (window as unknown as { __appCanvas: CanvasHook }).__appCanvas.edges());
const recordCount = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { __appCanvas?: CanvasHook }).__appCanvas?.count ?? 0);
const lastRecord = (page: Page): Promise<GestureRecord> => page.evaluate(() => (window as unknown as { __appCanvas: CanvasHook }).__appCanvas.records.at(-1)!);
const liveCount = (page: Page): Promise<number> => page.locator(`${SCENE} [data-edgelive]`).count();
const centre = (b: { x: number; y: number; width: number; height: number }): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

async function settle(page: Page): Promise<void> {
  const quiet = () =>
    page.evaluate(
      () =>
        new Promise<boolean>((resolve) => {
          const h = (window as unknown as { __appCanvas?: CanvasHook }).__appCanvas;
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

/** Opens the default pinboard with the connection load (and the measurement for the render windows). */
async function openLinks(page: Page, query = '?links=12&hud=1', least = 12): Promise<void> {
  await page.goto(`/pinnwand${query}`);
  await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(least);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
}

/** The card with the most connections (the knot of the load). */
async function knotOf(page: Page): Promise<{ id: string; edges: EdgeRow[] }> {
  const edges = await hook(page);
  const degree = new Map<string, number>();
  for (const e of edges) for (const id of [e.from, e.to]) degree.set(id, (degree.get(id) ?? 0) + 1);
  const id = [...degree.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
  return { id, edges: edges.filter((e) => e.from === id || e.to === id) };
}

/**
 * The resting connections against the cards' drawn boxes (cards at rest: no scale, no tilt): every end within 1 px of the middle
 * of a side, GAP world units outside it, and the two sides facing each other (Z-E2). Returns the ids checked.
 */
async function restingEndsOk(page: Page): Promise<string[]> {
  const result = await page.evaluate(
    ({ scene, gap }) => {
      const h = (window as unknown as { __appCanvas: CanvasHook }).__appCanvas;
      const cam = h.camera()!;
      const surf = document.querySelector(`${scene} [data-canvas]`)!.getBoundingClientRect();
      const edges = new Map(h.edges().map((e) => [e.id, e]));
      const bad: string[] = [];
      const ids: string[] = [];
      for (const g of document.querySelectorAll<SVGGElement>(`${scene} [data-canvasedges] g[data-edge]`)) {
        const id = g.dataset.edge!;
        const e = edges.get(id)!;
        const [x1, y1, x2, y2] = g.dataset.ends!.split(' ').map(Number);
        const ends = [
          { card: e.from, other: e.to, x: surf.left + (x1 - cam.x) * cam.zoom, y: surf.top + (y1 - cam.y) * cam.zoom },
          { card: e.to, other: e.from, x: surf.left + (x2 - cam.x) * cam.zoom, y: surf.top + (y2 - cam.y) * cam.zoom },
        ];
        const sides: number[] = [];
        for (const end of ends) {
          const el = document.querySelector(`${scene} [data-canvascard="${CSS.escape(end.card)}"]`);
          const ot = document.querySelector(`${scene} [data-canvascard="${CSS.escape(end.other)}"]`);
          if (!el || !ot) {
            bad.push(`${id}: card not mounted`);
            continue;
          }
          const r = el.getBoundingClientRect();
          const o = ot.getBoundingClientRect();
          const gz = gap * cam.zoom;
          const cands = [
            [r.left + r.width / 2, r.top - gz],
            [r.right + gz, r.top + r.height / 2],
            [r.left + r.width / 2, r.bottom + gz],
            [r.left - gz, r.top + r.height / 2],
          ];
          const d = cands.map(([cx, cy]) => Math.hypot(cx - end.x, cy - end.y));
          const side = d.indexOf(Math.min(...d));
          sides.push(side);
          if (d[side] > 1) bad.push(`${id}: end ${d[side].toFixed(2)} px off the side`);
          // facing: the other card's centre lies beyond that side
          const ocx = o.left + o.width / 2;
          const ocy = o.top + o.height / 2;
          const facing = side === 0 ? ocy < r.top + r.height / 2 : side === 1 ? ocx > r.left + r.width / 2 : side === 2 ? ocy > r.top + r.height / 2 : ocx < r.left + r.width / 2;
          if (!facing) bad.push(`${id}: side ${side} does not face the other card`);
        }
        if (sides.length === 2 && (sides[0] + 2) % 4 !== sides[1]) bad.push(`${id}: sides ${sides[0]}/${sides[1]} not opposite`);
        ids.push(id);
      }
      return { bad, ids };
    },
    { scene: SCENE, gap: GAP },
  );
  expect(result.bad, 'resting ends at the facing sides (± 1 px)').toEqual([]);
  return result.ids;
}

/** Starts the per-frame sampler: every live end against its card as drawn; `mover` = the card whose place is recorded. */
async function samplerStart(page: Page, mover: string): Promise<void> {
  await page.evaluate(
    ({ scene, gap, mover }) => {
      const w = window as unknown as { __z0: { on: boolean; frames: Frame[] }; __appCanvas: CanvasHook };
      w.__z0 = { on: true, frames: [] };
      const h = w.__appCanvas;
      const surf = document.querySelector(`${scene} [data-canvas]`)!.getBoundingClientRect();
      const edges = new Map(h.edges().map((e) => [e.id, e]));
      const num = (t: string, re: RegExp, d: number) => {
        const m = t.match(re);
        return m ? parseFloat(m[1]) : d;
      };
      // the card as drawn, world units: its style's translate and scale about its centre, its size
      const drawn = (el: HTMLElement) => {
        const t = el.style.transform;
        const x = num(t, /translateX\(([-\d.e+]+)px\)/, NaN);
        const y = num(t, /translateY\(([-\d.e+]+)px\)/, NaN);
        const s = num(t, /scale\(([-\d.e+]+)\)/, 1);
        const cw = parseFloat(el.style.width);
        const ch = parseFloat(el.style.height);
        return { x: x + (cw * (1 - s)) / 2, y: y + (ch * (1 - s)) / 2, w: cw * s, h: ch * s, px: x, py: y };
      };
      const tick = () => {
        if (!w.__z0.on) return;
        const cam = h.camera()!;
        const toS = (x: number, y: number) => ({ x: surf.left + (x - cam.x) * cam.zoom, y: surf.top + (y - cam.y) * cam.zoom });
        const rows: EndSample[] = [];
        for (const line of document.querySelectorAll<HTMLElement>(`${scene} [data-edgelive]`)) {
          const id = line.dataset.edgelive!;
          const e = edges.get(id);
          if (!e) continue;
          for (const end of ['from', 'to'] as const) {
            const cardId = end === 'from' ? e.from : e.to;
            const mark = document.querySelector(`${scene} [data-edgeof="${CSS.escape(id)}"][data-edgeend="${end}"]`)!.getBoundingClientRect();
            const el = document.querySelector<HTMLElement>(`${scene} [data-canvascard="${CSS.escape(cardId)}"]`);
            const d = el ? undefined : h.rects().find((c) => c.id === cardId);
            // the card has gone (into the delete zone): its line has faded, nothing to compare
            if (!el && !d) continue;
            const r = el ? drawn(el) : { x: d!.x, y: d!.y, w: d!.width, h: d!.height };
            const cands = [
              toS(r.x + r.w / 2, r.y - gap),
              toS(r.x + r.w + gap, r.y + r.h / 2),
              toS(r.x + r.w / 2, r.y + r.h + gap),
              toS(r.x - gap, r.y + r.h / 2),
            ];
            rows.push({ id, end, card: cardId, off: Math.min(...cands.map((c) => Math.hypot(c.x - mark.x, c.y - mark.y))) });
          }
        }
        const m = document.querySelector<HTMLElement>(`${scene} [data-canvascard="${CSS.escape(mover)}"]`);
        const at = m ? drawn(m) : null;
        w.__z0.frames.push({
          t: performance.now(),
          rows,
          resting: [...document.querySelectorAll<SVGGElement>(`${scene} [data-canvasedges] g[data-edge]`)].map((g) => g.dataset.edge!),
          at: at ? { x: at.px, y: at.py } : null,
        });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    { scene: SCENE, gap: GAP, mover },
  );
}

async function samplerStop(page: Page): Promise<Frame[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __z0: { on: boolean; frames: Frame[] } };
    w.__z0.on = false;
    return w.__z0.frames;
  });
}

/** Every frame with live ends: each within 1 px; no live connection drawn twice (also resting); returns the frames with live ends. */
function expectStuck(frames: Frame[], edgeIds: readonly string[], least: number): Frame[] {
  const live = frames.filter((f) => f.rows.length > 0);
  expect(live.length, `frames with live ends (of ${frames.length})`).toBeGreaterThanOrEqual(least);
  const worst = live.flatMap((f) => f.rows).reduce((m, r) => Math.max(m, r.off), 0);
  const bad = live.flatMap((f, i) => f.rows.filter((r) => r.off > 1).map((r) => `frame ${i}: ${r.id.slice(-6)} ${r.end} ${r.off.toFixed(2)} px`));
  expect(bad.slice(0, 8), `every live end at its card's side in the same frame (worst ${worst.toFixed(2)} px)`).toEqual([]);
  for (const id of edgeIds) {
    const both = live.filter((f) => f.rows.some((r) => r.id === id) && f.resting.includes(id)).length;
    expect(both, `${id.slice(-6)} never live and resting in the same frame`).toBe(0);
  }
  // every connection of the moving cards is live in the frames of the move
  const seen = new Set(live.flatMap((f) => f.rows.map((r) => r.id)));
  for (const id of edgeIds) expect(seen.has(id), `${id.slice(-6)} moved with its card`).toBe(true);
  return live;
}

/** Frames in which the card stood elsewhere than at the start (it really moved). */
const movedFrames = (frames: Frame[]) => {
  const first = frames.find((f) => f.at)?.at;
  return frames.filter((f) => f.at && first && Math.hypot(f.at.x - first.x, f.at.y - first.y) > 2).length;
};

/** A point on the card to press (its upper part – never a checkbox or the „⋯“). */
async function pressPoint(page: Page, id: string): Promise<Point> {
  const b = await boxOf(card(page, id));
  return { x: b.x + b.width / 2, y: b.y + Math.min(14, b.height / 2) };
}

test.describe('r13-z0 Verbindungen: Mitwandern ohne Render je Frame (Anlauf) @desktop', { tag: ['@desktop', '@pinnwand'] }, () => {
  test('the load draws every connection at the facing sides (± 1 px); the knot has 8 or more', async ({ page }) => {
    await openLinks(page);
    const edges = await hook(page);
    expect(edges.length).toBe(20);
    const ids = await restingEndsOk(page);
    expect(ids.length, 'every connection drawn (all 12 cards mounted)').toBe(edges.length);
    expect((await knotOf(page)).edges.length).toBeGreaterThanOrEqual(8);
    await expect(page.locator(`${SCENE} [data-canvasedgeslive]`)).toHaveCount(0);
    // the layer takes no pointer: a point on a line belongs to the surface (or a card), never the drawing
    const hit = await page.evaluate((scene) => {
      const g = document.querySelector<SVGGElement>(`${scene} [data-canvasedges] g[data-edge] path`);
      const r = g!.getBoundingClientRect();
      const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!at?.closest('[data-canvasedges]');
    }, SCENE);
    expect(hit, 'the resting layer takes no pointer').toBe(false);
  });

  test('(a) dragging the knot: every end at its side in every frame, the landing too; one render of each layer at the lift, none per frame', async ({ page }) => {
    await openLinks(page);
    const knot = await knotOf(page);
    const edgeIds = knot.edges.map((e) => e.id);
    const from = await pressPoint(page, knot.id);
    const n0 = await recordCount(page);
    await samplerStart(page, knot.id);
    // 60 moves of 16 ms (the render probe's 60 frames), then the release. The landing: a general window opens in the frame after
    // the drag's end window closed (its record is written) and stays open until the live layer is empty – the render after the
    // landing falls into one of the two
    await page.evaluate((n) => {
      const w = window as unknown as RenderWindow & { __appCanvas: CanvasHook; __z0Landing: boolean };
      w.__z0Landing = false;
      const tick = () => {
        if (w.__appCanvas.count > n) w.__z0Landing = w.__appRenderWindow.start('z0-landing');
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }, n0);
    await mouseDrag(page, from, { x: from.x + 180, y: from.y + 120 }, { steps: 60 });
    await expect.poll(() => page.evaluate(() => (window as unknown as { __z0Landing: boolean }).__z0Landing)).toBe(true);
    await expect.poll(() => liveCount(page), { message: 'landed: the live layer is empty again' }).toBe(0);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const landing = await page.evaluate(() => (window as unknown as RenderWindow).__appRenderWindow.stop());
    const frames = await samplerStop(page);
    expectStuck(frames, edgeIds, 30);
    expect(movedFrames(frames), 'the card moved in the frames read').toBeGreaterThanOrEqual(30);
    await expect.poll(() => recordCount(page)).toBeGreaterThan(n0);
    const rec = await lastRecord(page);
    expect(rec.kind).toBe('drag');
    expect(rec.renders, 'the drag was measured (?hud=1)').not.toBeNull();
    const r = rec.renders!;
    // counter case in the same window: the live layer renders once at the lift (the window counts); then never per frame. The
    // resting layer never renders on the web: it draws outside React (its lines leave it in the setter of the lift)
    expect(r.CanvasEdgesLive ?? 0, 'live layer: one render at the lift').toBe(1);
    expect(r.CanvasEdges ?? 0, 'resting layer: no render').toBe(0);
    // R13-Z0-B3: the resting layer's own work – one write of its drawing at the lift (the knot's lines leave it), none per frame
    expect(r.CanvasEdgesDraw ?? 0, 'resting drawing: one write at the lift').toBe(1);
    expect(r.CanvasCard ?? 0, 'no card renders during the drag').toBe(0);
    // the drop's commit renders neither layer; after the landing the live layer renders once (it empties)
    expect(rec.endRenders?.CanvasEdges ?? 0).toBe(0);
    expect((rec.endRenders?.CanvasEdgesLive ?? 0) + (landing.CanvasEdgesLive ?? 0), 'live layer: one render after the landing').toBe(1);
    expect(landing.CanvasEdges ?? 0).toBe(0);
    // the lines come back to the resting drawing: one write each for the new places and their return (at most two, never per frame)
    const back = (rec.endRenders?.CanvasEdgesDraw ?? 0) + (landing.CanvasEdgesDraw ?? 0);
    expect(back, 'resting drawing after the landing').toBeGreaterThanOrEqual(1);
    expect(back).toBeLessThanOrEqual(2);
    // after the landing: back in the resting layer, at the sides of the new place
    await settle(page);
    const ids = await restingEndsOk(page);
    for (const id of edgeIds) expect(ids).toContain(id);
  });

  test('(a) a group of two chosen cards: the connections of both follow in every frame', async ({ page }) => {
    await openLinks(page);
    const knot = await knotOf(page);
    const other = knot.edges[0].from === knot.id ? knot.edges[0].to : knot.edges[0].from;
    const all = await hook(page);
    const ids = all.filter((e) => [knot.id, other].includes(e.from) || [knot.id, other].includes(e.to)).map((e) => e.id);
    await page.mouse.click((await pressPoint(page, knot.id)).x, (await pressPoint(page, knot.id)).y);
    await page.keyboard.down('Shift');
    const o = await pressPoint(page, other);
    await page.mouse.click(o.x, o.y);
    await page.keyboard.up('Shift');
    await expect(card(page, other)).toHaveAttribute('data-chosen', '1');
    await expect(card(page, knot.id)).toHaveAttribute('data-chosen', '1');
    await page.waitForTimeout(400);
    const from = await pressPoint(page, knot.id);
    await samplerStart(page, other);
    await mouseDrag(page, from, { x: from.x - 140, y: from.y + 100 }, { steps: 40 });
    await expect.poll(() => liveCount(page)).toBe(0);
    const frames = await samplerStop(page);
    expectStuck(frames, ids, 20);
    expect(movedFrames(frames), 'the carried card moved').toBeGreaterThanOrEqual(20);
    await settle(page);
    await restingEndsOk(page);
  });

  test('(a) Esc springs the card back and the delete zone takes it: the ends stick; its connections are not drawn while it is gone, Strg+Z brings them back', async ({ page }) => {
    await openLinks(page);
    const knot = await knotOf(page);
    const edgeIds = knot.edges.map((e) => e.id);
    // springing back
    const from = await pressPoint(page, knot.id);
    await samplerStart(page, knot.id);
    await mouseDrag(page, from, { x: from.x + 200, y: from.y + 60 }, { steps: 20, during: () => page.keyboard.press('Escape') });
    await expect.poll(() => liveCount(page)).toBe(0);
    let frames = await samplerStop(page);
    expectStuck(frames, edgeIds, 10);
    await settle(page);
    await restingEndsOk(page);
    // into the delete zone at the bottom of the surface: the ends shrink and fade with the card
    const s = await boxOf(page.locator(`${SCENE} [data-canvas]`));
    await samplerStart(page, knot.id);
    await mouseDrag(page, from, { x: s.x + s.width / 2, y: s.y + s.height - 52 }, { steps: 30, during: () => page.waitForTimeout(250) });
    await expect(card(page, knot.id)).toHaveCount(0);
    await expect.poll(() => liveCount(page)).toBe(0);
    frames = await samplerStop(page);
    expectStuck(frames, edgeIds, 20);
    const resting = await page.evaluate((scene) => [...document.querySelectorAll<SVGGElement>(`${scene} [data-canvasedges] g[data-edge]`)].map((g) => g.dataset.edge!), SCENE);
    for (const id of edgeIds) expect(resting, 'a connection whose card is gone is not drawn').not.toContain(id);
    // Z-E5 (requirement 6): the card took its connections along, in the same undo entry
    expect((await hook(page)).length, 'the card’s connections went with it').toBe(20 - edgeIds.length);
    await page.keyboard.press('Control+z');
    await expect(card(page, knot.id)).toHaveCount(1);
    await expect.poll(async () => (await hook(page)).length, { message: 'undo brings card and connections' }).toBe(20);
    await settle(page);
    const back = await restingEndsOk(page);
    for (const id of edgeIds) expect(back).toContain(id);
  });

  test('(a) the size grip: the ends follow the side in every frame, the new size rests', async ({ page }) => {
    await openLinks(page);
    const knot = await knotOf(page);
    const edgeIds = knot.edges.map((e) => e.id);
    // r14-pw (E27, L-78): the width pill of the chosen card, its band under it (überholt: r13-gk4's corner grip)
    const at = await pressPoint(page, knot.id);
    await page.mouse.click(at.x, at.y);
    await expect(card(page, knot.id)).toHaveAttribute('data-chosen', '1');
    const grip = page.locator(`${SCENE} [data-cardcontrols="${knot.id}"] [data-grippill="width"]`);
    await expect(grip).toBeVisible();
    const g = centre(await boxOf(grip));
    await samplerStart(page, knot.id);
    await mouseDrag(page, g, { x: g.x + 90, y: g.y }, { steps: 30 });
    await expect.poll(() => liveCount(page)).toBe(0);
    const frames = await samplerStop(page);
    expectStuck(frames, edgeIds, 15);
    await settle(page);
    await restingEndsOk(page);
  });

  test('a collapsed card: its connections end at the drawn (collapsed) rectangle, at rest and while it is dragged', async ({ page }) => {
    await openLinks(page);
    const knot = await knotOf(page);
    const at = await pressPoint(page, knot.id);
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(400);
    await page.locator(`${SCENE} [data-cardmenu="${knot.id}"]`).getByRole('button').click();
    await page.getByRole('menuitem', { name: 'Einklappen' }).click();
    await expect.poll(() => page.evaluate((id) => (window as unknown as { __appCanvas: CanvasHook }).__appCanvas.rects().find((r) => r.id === id)?.height, knot.id)).toBeLessThan(60);
    await settle(page);
    await restingEndsOk(page);
    const from = await pressPoint(page, knot.id);
    await samplerStart(page, knot.id);
    await mouseDrag(page, from, { x: from.x + 120, y: from.y + 90 }, { steps: 30 });
    await expect.poll(() => liveCount(page)).toBe(0);
    expectStuck(await samplerStop(page), knot.edges.map((e) => e.id), 15);
  });

  test('(c) without connections: nothing drawn, no live layer while a card is dragged', async ({ page }) => {
    await openLinks(page, '?hud=1');
    expect(await hook(page)).toEqual([]);
    await expect(page.locator(`${SCENE} [data-canvasedges] g[data-edge]`)).toHaveCount(0);
    const id = await page.locator(`${SCENE} [data-canvascard][data-cardkind="note"]`).first().getAttribute('data-canvascard');
    const from = await pressPoint(page, id!);
    const n0 = await recordCount(page);
    await mouseDrag(page, from, { x: from.x + 60, y: from.y + 80 }, { steps: 20, during: async () => expect(await page.locator(`${SCENE} [data-canvasedgeslive]`).count()).toBe(0) });
    await expect.poll(() => recordCount(page)).toBeGreaterThan(n0);
    const rec = await lastRecord(page);
    expect(rec.renders?.CanvasEdgesLive ?? 0, 'no connection to move').toBe(0);
    expect(rec.renders?.CanvasEdges ?? 0, 'nothing changes in the resting layer').toBe(0);
    // R13-Z0-B3: and its drawing is never written (the counter case: the label change below, and the lift in case (a))
    expect(rec.renders?.CanvasEdgesDraw ?? 0, 'no write of the resting drawing').toBe(0);
  });
});

// ── requirements 4 to 7 (the rest of the package): drawing, choosing, changing, removing, the export ──

/**
 * The centre of a card's connection point (0 top, 1 right, 2 bottom, 3 left). r13-gk4 (N187, SPEZ §6.4): the points show only in
 * the tool „Pfeil“, at the card under the mouse – the tool is switched on (its button), then the mouse rests on the card's middle.
 * Überholt durch N187 (2026-11-14): „r13-pw1 (PW1-E1): the card is chosen first, then the mouse rests on its middle“; davor
 * (2026-11-12): „the card is hovered first (mouse)“.
 */
async function pointCentre(page: Page, id: string, side: 0 | 1 | 2 | 3, hover = true): Promise<Point> {
  if (hover) {
    await pfeilWerkzeug(page);
    const b = await boxOf(card(page, id));
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  }
  const p = page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-edgepoint="${side}"]`);
  await expect(p).toBeVisible();
  return centre(await boxOf(p));
}

/** Two note cards side by side (the default pinboard's row of notes, left to right). */
async function twoNotes(page: Page): Promise<[string, string]> {
  const ids = await page.evaluate((scene) => {
    const h = (window as unknown as { __appCanvas: CanvasHook }).__appCanvas;
    const notes = new Set([...document.querySelectorAll<HTMLElement>(`${scene} [data-canvascard][data-cardkind="note"]`)].map((el) => el.dataset.canvascard!));
    return h
      .rects()
      .filter((r) => notes.has(r.id))
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map((r) => r.id);
  }, SCENE);
  expect(ids.length).toBeGreaterThanOrEqual(2);
  return [ids[0], ids[1]];
}

const chosenEdge = (page: Page) => page.locator(`${SCENE} [data-canvasedges] g[data-edge][data-edgechosen="1"]`);
const labelPill = (page: Page, id: string) => page.locator(`${SCENE} [data-edgelabel="${id}"]`);

/** The longest resting connection (its label shows: a short line between neighbours carries none, core labelFits). */
async function longestEdge(page: Page): Promise<EdgeRow> {
  const id = await page.evaluate((scene) => {
    let best = '';
    let len = -1;
    for (const g of document.querySelectorAll<SVGGElement>(`${scene} [data-canvasedges] g[data-edge]`)) {
      const [x1, y1, x2, y2] = g.dataset.ends!.split(' ').map(Number);
      const l = Math.hypot(x2 - x1, y2 - y1);
      if (l > len) {
        len = l;
        best = g.dataset.edge!;
      }
    }
    return best;
  }, SCENE);
  return (await hook(page)).find((e) => e.id === id)!;
}

/** The middle of a resting connection on the screen (its data-ends, through the camera). */
async function edgeMiddle(page: Page, id: string): Promise<Point> {
  return page.evaluate(
    ({ scene, id }) => {
      const h = (window as unknown as { __appCanvas: CanvasHook }).__appCanvas;
      const cam = h.camera()!;
      const surf = document.querySelector(`${scene} [data-canvas]`)!.getBoundingClientRect();
      const g = document.querySelector<SVGGElement>(`${scene} [data-canvasedges] g[data-edge="${CSS.escape(id)}"]`)!;
      const [x1, y1, x2, y2] = g.dataset.ends!.split(' ').map(Number);
      // a little off the middle: the label pill (if any) sits right on it
      const t = 0.35;
      return { x: surf.left + (x1 + (x2 - x1) * t - cam.x) * cam.zoom, y: surf.top + (y1 + (y2 - y1) * t - cam.y) * cam.zoom };
    },
    { scene: SCENE, id },
  );
}

/**
 * R13-Z0-B5: how far a screen point lies from a resting line (screen px) – the nearest one, or that one line (`only`). With a
 * box: the point of the box (3 px inside its edge) nearest the line instead – where a press on that control comes closest to it.
 */
async function lineNear(page: Page, p: Point | { x: number; y: number; width: number; height: number }, only?: string): Promise<{ d: number; id: string; at: Point }> {
  return page.evaluate(
    ({ scene, p, only }) => {
      const h = (window as unknown as { __appCanvas: CanvasHook }).__appCanvas;
      const cam = h.camera()!;
      const surf = document.querySelector(`${scene} [data-canvas]`)!.getBoundingClientRect();
      const points: { x: number; y: number }[] = [];
      if ('width' in p) for (let x = p.x + 3; x <= p.x + p.width - 3; x++) for (let y = p.y + 3; y <= p.y + p.height - 3; y++) points.push({ x, y });
      else points.push(p);
      let best = { d: Infinity, id: '', at: points[0] };
      for (const g of document.querySelectorAll<SVGGElement>(`${scene} [data-canvasedges] g[data-edge]`)) {
        if (only && g.dataset.edge !== only) continue;
        const [x1, y1, x2, y2] = g.dataset.ends!.split(' ').map(Number).map((v, i) => (i % 2 === 0 ? surf.left + (v - cam.x) * cam.zoom : surf.top + (v - cam.y) * cam.zoom));
        const dx = x2 - x1;
        const dy = y2 - y1;
        const l2 = dx * dx + dy * dy;
        for (const q of points) {
          const t = l2 > 0 ? Math.max(0, Math.min(1, ((q.x - x1) * dx + (q.y - y1) * dy) / l2)) : 0;
          const d = Math.hypot(q.x - (x1 + t * dx), q.y - (y1 + t * dy));
          if (d < best.d) best = { d, id: g.dataset.edge!, at: q };
        }
      }
      return best;
    },
    { scene: SCENE, p, only },
  );
}

/** What a press at a screen point hits: a card control there ('menu', a grip's 'width' / 'height', 'point'), a 'card' or 'other'. */
const controlAt = (page: Page, p: Point): Promise<string> =>
  page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y);
    if (el?.closest('[data-cardmenu]')) return 'menu';
    if (el?.closest('[data-edgepoint]')) return 'point';
    if (el?.closest('[data-canvascard]')) return 'card';
    return el?.closest<HTMLElement>('[data-grip]')?.dataset.grip ?? 'other';
  }, p);

/**
 * R13-Z0-B5: a card of these kinds, fully in view, with a resting line leaving the middle of its right side (its width grip lies
 * on it) – the longest such line, so that its middle lies clear of the card's points.
 */
async function cardWithRightLine(page: Page, kinds: readonly string[]): Promise<{ id: string; edge: string } | null> {
  return page.evaluate(
    ({ scene, kinds, gap }) => {
      const h = (window as unknown as { __appCanvas: CanvasHook }).__appCanvas;
      const surf = document.querySelector(`${scene} [data-canvas]`)!.getBoundingClientRect();
      const shown = new Map([...document.querySelectorAll<HTMLElement>(`${scene} [data-canvascard]`)].map((el) => [el.dataset.canvascard!, { kind: el.dataset.cardkind!, r: el.getBoundingClientRect() }]));
      let best: { id: string; edge: string; length: number } | null = null;
      for (const g of document.querySelectorAll<SVGGElement>(`${scene} [data-canvasedges] g[data-edge]`)) {
        const [x1, y1, x2, y2] = g.dataset.ends!.split(' ').map(Number);
        const length = Math.hypot(x2 - x1, y2 - y1);
        for (const r of h.rects()) {
          const k = shown.get(r.id);
          if (!k || !kinds.includes(k.kind) || k.r.left < surf.left + 8 || k.r.right > surf.right - 80 || k.r.top < surf.top + 70 || k.r.bottom > surf.bottom - 120) continue;
          const right = r.x + r.width + gap;
          const mid = r.y + r.height / 2;
          const leaves = (x: number, y: number, ox: number) => Math.abs(x - right) < 0.5 && Math.abs(y - mid) < 0.5 && ox > x;
          if ((leaves(x1, y1, x2) || leaves(x2, y2, x1)) && (!best || length > best.length)) best = { id: r.id, edge: g.dataset.edge!, length };
        }
      }
      return best && { id: best.id, edge: best.edge };
    },
    { scene: SCENE, kinds, gap: GAP },
  );
}

test.describe('r13-z0 Verbindungen anlegen, wählen, ändern (Anf. 4 bis 7) @desktop', { tag: ['@desktop', '@pinnwand'] }, () => {
  test('Anf. 4: the points lie outside the card; the width band, „⋯“ and an item card’s checkbox stay hittable (elementFromPoint)', async ({ page }) => {
    await openLinks(page, '?hud=1');
    const [a] = await twoNotes(page);
    const b = await boxOf(card(page, a));
    // r13-gk4 (N187): the points of the card under the mouse in the tool „Pfeil“ (pointCentre switches it on; überholt: of the
    // chosen card, PW1-E1)
    await pointCentre(page, a, 1);
    const points = await page.locator(`${SCENE} [data-cardcontrols="${a}"] [data-edgepoint]`).count();
    expect(points, 'four points at the card under the mouse').toBe(4);
    for (const side of [0, 1, 2, 3] as const) {
      const p = centre(await boxOf(page.locator(`${SCENE} [data-cardcontrols="${a}"] [data-edgepoint="${side}"]`)));
      const outside = p.x < b.x || p.x > b.x + b.width || p.y < b.y || p.y > b.y + b.height;
      expect(outside, `point ${side} outside the card`).toBe(true);
    }
    // the width band and the „⋯“ of the chosen card (without the tool; r14-pw E27 – überholt: r13-gk4's corner grip) are what a
    // press there hits
    await pfeilWerkzeug(page, false);
    const at0 = await pressPoint(page, a);
    await page.mouse.click(at0.x, at0.y);
    await expect(card(page, a)).toHaveAttribute('data-chosen', '1');
    const hits = await page.evaluate(
      ({ scene, a }) => {
        const at = (sel: string) => {
          const el = document.querySelector(`${scene} [data-cardcontrols="${CSS.escape(a)}"] ${sel}`);
          if (!el) return 'missing';
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return hit?.closest(sel) ? 'ok' : (hit?.getAttribute('data-edgepoint') ?? hit?.tagName ?? 'none');
        };
        return { width: at('[data-grip="width"]'), menu: at('[data-cardmenu]') };
      },
      { scene: SCENE, a },
    );
    expect(hits).toEqual({ width: 'ok', menu: 'ok' });
    await page.keyboard.press('Escape');
    // an item card's checkbox (r13-gk4: its points show in the tool under the mouse)
    const item = await page.locator(`${SCENE} [data-canvascard][data-cardkind="item"]`).first().getAttribute('data-canvascard');
    await pointCentre(page, item!, 2);
    await expect(page.locator(`${SCENE} [data-cardcontrols="${item}"] [data-edgepoint]`).first()).toBeVisible();
    const box = await page.evaluate(
      ({ scene, item }) => {
        const el = document.querySelector(`${scene} [data-cardcontrols="${CSS.escape(item)}"] [data-checkfor]`) ?? document.querySelector(`${scene} [data-cardcontrols="${CSS.escape(item)}"] [role="checkbox"]`);
        if (!el) return 'missing';
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return hit && (el.contains(hit) || hit.contains(el)) ? 'ok' : (hit?.outerHTML.slice(0, 80) ?? 'none');
      },
      { scene: SCENE, item: item! },
    );
    expect(box, 'the checkbox stays hittable').toBe('ok');
  });

  test('Anf. 4: a pull from a point onto a card makes exactly one connection at the facing sides; it is chosen; Strg+Z takes it back', async ({ page }) => {
    await openLinks(page, '?hud=1');
    const [a, b] = await twoNotes(page);
    const from = await pointCentre(page, a, 1);
    const to = centre(await boxOf(card(page, b)));
    await mouseDrag(page, from, to, { steps: 20, during: async () => {
      // while pulled: the line follows and the target card has its ring
      await expect(page.locator(`${SCENE} [data-edgedraft="line"]`)).toHaveCSS('opacity', '1');
      await expect(page.locator(`${SCENE} [data-edgedraft="ring"]`)).toHaveCSS('opacity', '1');
    } });
    await expect.poll(async () => (await hook(page)).length).toBe(1);
    const [e] = await hook(page);
    expect([e.from, e.to, e.ends]).toEqual([a, b, 'end']);
    await expect(page.locator(`${SCENE} [data-edgedraft="line"]`)).toHaveCSS('opacity', '0');
    await settle(page);
    expect(await restingEndsOk(page)).toEqual([e.id]);
    await expect(chosenEdge(page)).toHaveCount(1);
    await expect(page.locator(`${SCENE} [data-canvaslive]`)).toHaveText(/^Verbindung von „.+“ nach „.+“ ausgewählt$/);
    // the same pair again (the other way round): no second record, the one there is gets chosen
    await page.keyboard.press('Escape');
    const back = await pointCentre(page, b, 3);
    await mouseDrag(page, back, centre(await boxOf(card(page, a))), { steps: 16 });
    await expect(chosenEdge(page)).toHaveCount(1);
    expect((await hook(page)).length).toBe(1);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await hook(page)).length).toBe(0);
  });

  test('Anf. 4: released on free space a connected note appears there, in writing; on the card itself or after Esc nothing', async ({ page }) => {
    await openLinks(page, '?hud=1');
    const [a] = await twoNotes(page);
    const cards0 = await page.locator(`${SCENE} [data-canvascard]`).count();
    // on its own card: nothing
    const p = await pointCentre(page, a, 2);
    const own = centre(await boxOf(card(page, a)));
    await mouseDrag(page, p, own, { steps: 12 });
    expect(await hook(page)).toEqual([]);
    // Esc during the pull: nothing
    const p2 = await pointCentre(page, a, 2);
    await mouseDrag(page, p2, { x: p2.x + 40, y: p2.y + 220 }, { steps: 12, during: () => page.keyboard.press('Escape') });
    expect(await hook(page)).toEqual([]);
    await expect(page.locator(`${SCENE} [data-edgedraft="line"]`)).toHaveCSS('opacity', '0');
    // on free space below the row of documents: a new note, connected, in writing
    const s = await boxOf(page.locator(`${SCENE} [data-canvas]`));
    const p3 = await pointCentre(page, a, 2);
    const free = { x: p3.x, y: Math.min(s.y + s.height - 120, p3.y + 360) };
    await mouseDrag(page, p3, free, { steps: 20 });
    await expect.poll(async () => (await hook(page)).length).toBe(1);
    await expect(page.locator(`${SCENE} [data-canvascard]`)).toHaveCount(cards0 + 1);
    const [e] = await hook(page);
    expect(e.from).toBe(a);
    await expect(card(page, e.to)).toHaveAttribute('data-chosen', '1');
    await expect(card(page, e.to).locator('[contenteditable="true"], textarea').first()).toBeFocused();
    await page.keyboard.type('Folgt daraus');
    await page.keyboard.press('Escape');
    // the text has an entry of its own; below it ONE entry takes note, card and connection together (canvasStore.test.ts)
    await page.keyboard.press('Escape');
    for (let i = 0; i < 3 && (await hook(page)).length > 0; i++) {
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(300);
    }
    await expect.poll(async () => (await hook(page)).length).toBe(0);
    await expect(page.locator(`${SCENE} [data-canvascard]`)).toHaveCount(cards0);
  });

  test('Anf. 4: „⋯ › Verbinden mit …“ – the bar, a line follows the pointer; Esc ends it; a click on another card connects', async ({ page }) => {
    await openLinks(page, '?hud=1');
    const [a, b] = await twoNotes(page);
    const at = await pressPoint(page, a);
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(400);
    await page.locator(`${SCENE} [data-cardmenu="${a}"]`).getByRole('button').click();
    await page.getByRole('menuitem', { name: 'Verbinden mit …' }).click();
    const bar = page.locator('[data-connecthint]');
    await expect(bar).toContainText('Karte wählen, die verbunden wird');
    const target = centre(await boxOf(card(page, b)));
    await page.mouse.move(target.x - 120, target.y + 160);
    await page.mouse.move(target.x, target.y, { steps: 4 });
    await expect(page.locator(`${SCENE} [data-edgedraft="line"]`)).toHaveCSS('opacity', '1');
    await expect(page.locator(`${SCENE} [data-edgedraft="ring"]`)).toHaveCSS('opacity', '1');
    await page.keyboard.press('Escape');
    await expect(bar).toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-edgedraft="line"]`)).toHaveCSS('opacity', '0');
    expect(await hook(page)).toEqual([]);
    // again (the card stays chosen) – now a click on the other card connects
    await page.locator(`${SCENE} [data-cardmenu="${a}"]`).getByRole('button').click();
    await page.getByRole('menuitem', { name: 'Verbinden mit …' }).click();
    await expect(bar).toBeVisible();
    await page.mouse.click(target.x, target.y);
    await expect.poll(async () => (await hook(page)).map((e) => [e.from, e.to])).toEqual([[a, b]]);
    await expect(bar).toHaveCount(0);
    await expect(chosenEdge(page)).toHaveCount(1);
  });

  test('Anf. 4: the target mode by keys – Tab to the card, Enter connects', async ({ page }) => {
    await openLinks(page, '?hud=1');
    const [a] = await twoNotes(page);
    const at = await pressPoint(page, a);
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(400);
    await page.locator(`${SCENE} [data-canvas]`).focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Verbinden mit …' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-connecthint]')).toBeVisible();
    const from = (await page.locator(`${SCENE} [data-canvascard][data-chosen="1"]`).first().getAttribute('data-canvascard'))!;
    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowRight');
    const target = await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.canvascard);
    expect(target && target !== from).toBeTruthy();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await hook(page)).map((e) => [e.from, e.to])).toEqual([[from, target]]);
    await expect(page.locator('[data-connecthint]')).toHaveCount(0);
  });

  test('Anf. 5: a click on the line chooses it (cards win), the hand over it; a double click writes the label; Enter, Esc and a click beside save', async ({ page }) => {
    await openLinks(page, '?links=12&hud=1');
    const first = await longestEdge(page);
    const mid = await edgeMiddle(page, first.id);
    await page.mouse.move(mid.x, mid.y);
    await expect.poll(() => page.locator(`${SCENE} [data-canvas]`).evaluate((el) => (el as HTMLElement).style.cursor)).toBe('pointer');
    await page.mouse.click(mid.x, mid.y);
    await expect(chosenEdge(page)).toHaveAttribute('data-edge', first.id);
    await expect(page.locator(`${SCENE} [data-edgemenu="${first.id}"]`)).toBeVisible();
    // a double click writes the label (the field at the middle), Enter saves
    const tm = await timedMouse(page);
    await tm.click(mid.x, mid.y, 600);
    await tm.click(mid.x, mid.y, 700, 2);
    await tm.detach();
    const field = page.locator(`${SCENE} [data-edgefield] input`);
    await expect(field).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('hängt ab von');
    await page.keyboard.press('Enter');
    await expect(field).toHaveCount(0);
    await expect.poll(async () => (await page.evaluate(() => (window as unknown as { __appCanvas: { edges(): { id: string }[] } }).__appCanvas.edges())).length).toBe(20);
    await expect(labelPill(page, first.id)).toHaveText('hängt ab von');
    // Enter on the chosen line writes it again; Esc saves (U-E1), empty = no label
    await expect(chosenEdge(page)).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(field).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('neu');
    await page.keyboard.press('Escape');
    await expect(labelPill(page, first.id)).toHaveText('neu');
    // a click beside saves too
    await page.keyboard.press('Enter');
    await expect(field).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Backspace');
    const s = await boxOf(page.locator(`${SCENE} [data-canvas]`));
    await page.mouse.click(s.x + s.width - 30, s.y + s.height - 30);
    await expect(labelPill(page, first.id)).toHaveCount(0);
    // a click on a card lying over a line chooses the card, not the line
    await page.keyboard.press('Escape');
    const c = await pressPoint(page, first.from);
    await page.mouse.click(c.x, c.y);
    await expect(card(page, first.from)).toHaveAttribute('data-chosen', '1');
    await expect(chosenEdge(page)).toHaveCount(0);
  });

  test('Anf. 5: the menu (⋯, right click, Umschalt+F10): heads, direction, colour; Entf deletes without a question, Strg+Z brings it back', async ({ page }) => {
    await openLinks(page, '?links=12&hud=1');
    const first = await longestEdge(page);
    const mid = await edgeMiddle(page, first.id);
    await page.mouse.click(mid.x, mid.y, { button: 'right' });
    await expect(chosenEdge(page)).toHaveAttribute('data-edge', first.id);
    const menu = page.getByRole('menu', { name: /^Verbindung: / });
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: /Pfeilspitzen/ }).click();
    await page.getByRole('menuitemradio', { name: '↔ Beide Seiten' }).click();
    await expect.poll(async () => (await hook(page)).find((e) => e.id === first.id)?.ends).toBe('both');
    await page.locator(`${SCENE} [data-edgemenu="${first.id}"]`).getByRole('button').click();
    await page.getByRole('menuitem', { name: 'Richtung umkehren' }).click();
    await expect.poll(async () => (await hook(page)).find((e) => e.id === first.id)?.from).toBe(first.to);
    await page.keyboard.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Farbe' }).click();
    await page.getByRole('menuitemradio', { name: 'Grün' }).click();
    await expect(chosenEdge(page)).toHaveCount(1);
    // Entf: gone at once, a toast with undo
    await page.keyboard.press('Delete');
    await expect.poll(async () => (await hook(page)).some((e) => e.id === first.id)).toBe(false);
    await expect(page.getByText('Verbindung gelöscht')).toBeVisible();
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await hook(page)).find((e) => e.id === first.id)?.ends).toBe('both');
    // the marquee chooses cards only
    const s = await boxOf(page.locator(`${SCENE} [data-canvas]`));
    await mouseDrag(page, { x: s.x + 8, y: s.y + 8 }, { x: s.x + s.width - 8, y: s.y + s.height - 8 }, { steps: 10 });
    await expect(chosenEdge(page)).toHaveCount(0);
    expect(await page.locator(`${SCENE} [data-canvascard][data-chosen="1"]`).count()).toBeGreaterThan(1);
  });

  test('Anf. 5: „Verbindungen (n) ›“ in the card menu chooses a connection without pointing; Esc lets go of it', async ({ page }) => {
    await openLinks(page, '?links=12&hud=1');
    const knot = await knotOf(page);
    const at = await pressPoint(page, knot.id);
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(400);
    await page.locator(`${SCENE} [data-cardmenu="${knot.id}"]`).getByRole('button').click();
    await page.getByRole('menuitem', { name: `Verbindungen (${knot.edges.length})` }).click();
    const rows = page.getByRole('menuitem', { name: /^Verbindung von „/ });
    await expect(rows).toHaveCount(knot.edges.length);
    await rows.first().click();
    await expect(chosenEdge(page)).toHaveCount(1);
    await expect(card(page, knot.id)).toHaveAttribute('data-chosen', '0');
    await page.keyboard.press('Escape');
    await expect(chosenEdge(page)).toHaveCount(0);
  });

  test('Anf. 6/12: Entf on a card takes its connections, Strg+Z brings both; the export carries the connections (Z-E7)', async ({ page }) => {
    await openLinks(page, '?links=12&hud=1');
    const knot = await knotOf(page);
    const at = await pressPoint(page, knot.id);
    await page.mouse.click(at.x, at.y);
    await page.keyboard.press('Delete');
    await expect(card(page, knot.id)).toHaveCount(0);
    expect((await hook(page)).length).toBe(20 - knot.edges.length);
    await page.keyboard.press('Control+z');
    await expect(card(page, knot.id)).toHaveCount(1);
    await expect.poll(async () => (await hook(page)).length).toBe(20);
    // a label for the export
    const first = await longestEdge(page);
    const mid = await edgeMiddle(page, first.id);
    await page.mouse.click(mid.x, mid.y);
    await page.keyboard.press('Enter');
    await expect(page.locator(`${SCENE} [data-edgefield] input`)).toBeFocused();
    await page.keyboard.type('Export');
    await page.keyboard.press('Enter');
    await expect(labelPill(page, first.id)).toHaveText('Export');
    await gotoReady(page, '/settings');
    const [download] = (await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Alles als ZIP exportieren: Herunterladen' }).click()])) as [Download, unknown];
    const files = unzipSync(new Uint8Array(readFileSync(await download.path())));
    const canvas = JSON.parse(strFromU8(files['pinnwaende/Allgemein.canvas'])) as { edges: { id: string; fromNode: string; toNode: string; fromSide: string; toSide: string; toEnd: string; label?: string }[] };
    expect(canvas.edges).toHaveLength(20);
    expect(canvas.edges.find((e) => e.id === first.id)).toMatchObject({ fromNode: first.from, toNode: first.to, label: 'Export' });
    for (const e of canvas.edges) expect(['top', 'right', 'bottom', 'left']).toContain(e.fromSide);
  });

  // r13-gk4 (SPEZ §6.3): a note's and a document's „⋯“ lie inside the card now – no line runs under them; the case stays for an
  // item card's „⋯“ above its corner (überholt: a note's „⋯“ above its corner); r14-pw (E27, R14-PW-B4): the width band across the
  // right edge again instead of the corner grip
  test('R13-Z0-B5: a line under the chosen item card’s „⋯“ never takes its click – the menu opens, the card stays chosen; the width band keeps its clicks', async ({ page }) => {
    await openLinks(page, '?links=12&hud=1');
    // a point on a line between two cards, clear of every card, with room below it for a card
    const spot = await page.evaluate((scene) => {
      const h = (window as unknown as { __appCanvas: CanvasHook }).__appCanvas;
      const cam = h.camera()!;
      const surf = document.querySelector(`${scene} [data-canvas]`)!.getBoundingClientRect();
      const cards = [...document.querySelectorAll(`${scene} [data-canvascard]`)].map((el) => el.getBoundingClientRect());
      let best: { id: string; x: number; y: number; clear: number } | null = null;
      for (const g of document.querySelectorAll<SVGGElement>(`${scene} [data-canvasedges] g[data-edge]`)) {
        const [x1, y1, x2, y2] = g.dataset.ends!.split(' ').map(Number);
        for (let t = 0.2; t <= 0.8; t += 0.05) {
          const p = { x: surf.left + (x1 + (x2 - x1) * t - cam.x) * cam.zoom, y: surf.top + (y1 + (y2 - y1) * t - cam.y) * cam.zoom };
          if (p.x < surf.left + 300 || p.x > surf.right - 40 || p.y < surf.top + 90 || p.y > surf.bottom - 220) continue;
          let clear = Infinity;
          for (const r of cards) clear = Math.min(clear, Math.hypot(Math.max(r.left - p.x, 0, p.x - r.right), Math.max(r.top - p.y, 0, p.y - r.bottom)));
          if (!best || clear > best.clear) best = { id: g.dataset.edge!, x: p.x, y: p.y, clear };
        }
      }
      return best;
    }, SCENE);
    expect(spot, 'a line clear of the cards').not.toBeNull();
    const line = (await hook(page)).find((e) => e.id === spot!.id)!;
    const items = await page.evaluate((scene) => [...document.querySelectorAll<HTMLElement>(`${scene} [data-canvascard][data-cardkind="item"]`)].map((el) => el.dataset.canvascard!), SCENE);
    const a = items.find((id) => id !== line.from && id !== line.to)!;
    // choose a, then drag it so that its „⋯“ lies on that line (the landing snaps: the press goes where „⋯“ and line come closest)
    const pa = await pressPoint(page, a);
    const home = await boxOf(card(page, a));
    await page.mouse.click(pa.x, pa.y);
    await expect(card(page, a)).toHaveAttribute('data-chosen', '1');
    const dots = centre(await boxOf(page.locator(`${SCENE} [data-cardmenu="${a}"]`)));
    const from = centre(await boxOf(card(page, a)));
    await mouseDrag(page, from, { x: from.x + spot!.x - dots.x, y: from.y + spot!.y - dots.y }, { steps: 16 });
    await settle(page);
    if ((await card(page, a).getAttribute('data-chosen')) !== '1') {
      const again = await pressPoint(page, a);
      await page.mouse.click(again.x, again.y);
    }
    await expect(card(page, a)).toHaveAttribute('data-chosen', '1');
    const under = await lineNear(page, await boxOf(page.locator(`${SCENE} [data-cardmenu="${a}"]`)), line.id);
    expect(under.d, 'the line runs under the „⋯“ (within the 8 px of a mouse)').toBeLessThanOrEqual(6);
    expect(await controlAt(page, under.at)).toBe('menu');
    await page.mouse.click(under.at.x, under.at.y);
    await expect(page.getByRole('menuitem', { name: 'Verbinden mit …' })).toBeVisible();
    await expect(chosenEdge(page)).toHaveCount(0);
    await expect(card(page, a)).toHaveAttribute('data-chosen', '1');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menuitem', { name: 'Verbinden mit …' })).toHaveCount(0);
    // R13-Z0-B9: a right click there neither chooses the line nor opens its menu; the card stays chosen
    await page.mouse.click(under.at.x, under.at.y, { button: 'right' });
    await page.waitForTimeout(300);
    await expect(page.getByRole('menu', { name: /^Verbindung: / })).toHaveCount(0);
    await expect(chosenEdge(page)).toHaveCount(0);
    await expect(card(page, a)).toHaveAttribute('data-chosen', '1');
    // the width band of a card whose line leaves its right side: a click and a double click on the band keep the card chosen (the
    // item card goes back to its place first – Strg+Z – so it lies over no line)
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    await expect.poll(async () => Math.round((await boxOf(card(page, a))).x - home.x), 'the item card back at its place').toBe(0);
    await settle(page);
    const side = await cardWithRightLine(page, ['note', 'document']);
    expect(side, 'a card with a line at its right side').not.toBeNull();
    const ps = await pressPoint(page, side!.id);
    await page.mouse.click(ps.x, ps.y);
    await expect(card(page, side!.id)).toHaveAttribute('data-chosen', '1');
    // r14-pw (E27, L-78): the width band in two pieces around the free middle of that side (überholt: r13-gk4's corner grip) – the
    // longer piece takes the press (on a note of one line the pill beside the middle has no room and is left out)
    const sb = await boxOf(card(page, side!.id));
    const pieces = page.locator(`${SCENE} [data-cardcontrols="${side!.id}"] [data-grip="width"]`);
    await expect(pieces).toHaveCount(2);
    const [first, second] = [await boxOf(pieces.nth(0)), await boxOf(pieces.nth(1))];
    expect(first.y + first.height, 'the first piece ends 16 px before the middle').toBeLessThanOrEqual(sb.y + sb.height / 2 - 16 + 1);
    // the second begins 16 px after it – or has no length where the band (above the bottom one) ends before that
    expect(second.height < 1 || second.y >= sb.y + sb.height / 2 + 16 - 1, `the second piece clear of the middle: ${JSON.stringify(second)}`).toBe(true);
    const grip = centre(first.height >= second.height ? first : second);
    expect(await controlAt(page, grip)).toBe('width');
    await page.mouse.click(grip.x, grip.y);
    await expect(card(page, side!.id)).toHaveAttribute('data-chosen', '1');
    await expect(chosenEdge(page)).toHaveCount(0);
    await page.mouse.dblclick(grip.x, grip.y);
    await expect(card(page, side!.id)).toHaveAttribute('data-chosen', '1');
    await expect(chosenEdge(page)).toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-edgefield]`)).toHaveCount(0);
    // R13-Z0-B9: a right click on the grip neither
    await page.mouse.click(grip.x, grip.y, { button: 'right' });
    await page.waitForTimeout(300);
    await expect(page.getByRole('menu', { name: /^Verbindung: / })).toHaveCount(0);
    await expect(chosenEdge(page)).toHaveCount(0);
    await expect(card(page, side!.id)).toHaveAttribute('data-chosen', '1');
    // E27 (R13-GK4-B2): the free middle of that side is the line's – a press just outside the edge there chooses it, no grip
    const mid = { x: sb.x + sb.width + 4, y: sb.y + sb.height / 2 };
    expect(await controlAt(page, mid), 'no band in the free middle').not.toBe('width');
    await page.waitForTimeout(400);
    await page.mouse.click(mid.x, mid.y);
    // a line ending there (more than one may end in the middle of that side)
    await expect(chosenEdge(page)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await page.mouse.click(ps.x, ps.y);
    await expect(card(page, side!.id)).toHaveAttribute('data-chosen', '1');
    // away from the card's controls a line is chosen as before – at the spot found first, clear of every card (r13-gk4: the item
    // card is back at its place; the line at the right side of the card above may be one of 24 world units between two notes,
    // whose middle the cards' edges cover)
    await page.keyboard.press('Escape');
    expect(await controlAt(page, spot!), 'the spot lies clear of cards and controls').toBe('other');
    await page.mouse.click(spot!.x, spot!.y);
    await expect(chosenEdge(page)).toHaveAttribute('data-edge', spot!.id);
  });

  test('render probe (Anf. 12): a label change writes the resting drawing – the counter case > 0 of the zeros above', async ({ page }) => {
    await openLinks(page, '?links=12&hud=1');
    const first = await longestEdge(page);
    const mid = await edgeMiddle(page, first.id);
    await page.mouse.click(mid.x, mid.y);
    await page.keyboard.press('Enter');
    await expect(page.locator(`${SCENE} [data-edgefield] input`)).toBeFocused();
    await page.keyboard.type('Zählt');
    const win = await page.evaluate(() => (window as unknown as RenderWindow).__appRenderWindow.start('z0-label'));
    expect(win, 'the measurement is on (?hud=1)').toBe(true);
    await page.keyboard.press('Enter');
    await expect(labelPill(page, first.id)).toHaveText('Zählt');
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const counts = await page.evaluate(() => (window as unknown as RenderWindow).__appRenderWindow.stop());
    expect(counts.CanvasEdgesDraw ?? 0, 'the label change wrote the drawing').toBeGreaterThan(0);
  });
});

// ── requirement 12, touch: the iPad (820, points at the chosen card, the menu, a tap on a line) and the phone (390, the menu only) ──

/** A finger's tap (CDP: down and up at one point). */
async function fingerTap(page: Page, p: Point): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/** The note cards fully in view, top to bottom, left to right. */
async function notesInView(page: Page): Promise<string[]> {
  return page.evaluate((scene) => {
    const s = document.querySelector(`${scene} [data-canvas]`)!.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>(`${scene} [data-canvascard][data-cardkind="note"]`)]
      .map((el) => ({ id: el.dataset.canvascard!, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.left >= s.left + 4 && r.top >= s.top + 4 && r.right <= s.right - 4 && r.bottom <= s.bottom - 120)
      .sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left)
      .map((x) => x.id);
  }, SCENE);
}

test.describe('r13-z0 Verbindungen am iPad (820, Touch) @ipad', { tag: ['@ipad', '@pinnwand'] }, () => {
  // r13-gk4 (N187, SPEZ §6.4; überholt: „points at the chosen card … 44 px outside the grip band“): in the tool „Pfeil“ the card
  // tapped shows its points – their middle 9 px outside the card, 44 px to hit
  test('in the tool the tapped card’s points connect (44 px to hit, the middle 9 px outside the card); a tap on the line chooses it', async ({ page }) => {
    await openLinks(page, '?hud=1');
    const notes = await notesInView(page);
    expect(notes.length).toBeGreaterThanOrEqual(2);
    const [a, b] = notes;
    await pfeilWerkzeug(page);
    await fingerTap(page, await pressPoint(page, a));
    const point = page.locator(`${SCENE} [data-cardcontrols="${a}"] [data-edgepoint="2"]`);
    await expect(point).toBeVisible();
    const pb = await boxOf(point);
    const cb = await boxOf(card(page, a));
    expect(Math.round(pb.height), 'the point’s hit is 44 px').toBeGreaterThanOrEqual(43);
    expect(Math.abs(pb.y + pb.height / 2 - (cb.y + cb.height + 9)), 'its middle 9 px outside the card').toBeLessThanOrEqual(1.5);
    await touchDrag(page, centre(pb), centre(await boxOf(card(page, b))), { steps: 20 });
    await expect.poll(async () => (await hook(page)).map((e) => [e.from, e.to])).toEqual([[a, b]]);
    await settle(page);
    const [e] = await hook(page);
    expect(await restingEndsOk(page)).toEqual([e.id]);
    // a tap beside the line (12 px off it, within the 22 px of a finger) chooses it – the line runs across the gap between the
    // two notes, the tap stays in that gap (a card there would win); the tool ends first (its button), then the chosen line goes
    await pfeilWerkzeug(page, false);
    await page.keyboard.press('Escape');
    await expect(chosenEdge(page)).toHaveCount(0);
    const mid = await edgeMiddle(page, e.id);
    await fingerTap(page, { x: mid.x, y: mid.y + 12 });
    await expect(chosenEdge(page)).toHaveAttribute('data-edge', e.id);
    await expect(page.locator(`${SCENE} [data-edgemenu="${e.id}"] [role="button"]`)).toBeVisible();
    const dots = await boxOf(page.locator(`${SCENE} [data-edgemenu="${e.id}"]`));
    expect(Math.round(dots.width), '„⋯“ 44 px at touch').toBeGreaterThanOrEqual(43);
  });

  // r13-gk4 (überholt: the tap chose the neighbour): in the tool a tap there makes the neighbour the card touched – its points show
  test('in the tool a tap on a point lying over the neighbour card is that card’s tap (the points take only a pull)', async ({ page }) => {
    await openLinks(page, '');
    const [a, b] = await notesInView(page);
    await pfeilWerkzeug(page);
    await fingerTap(page, await pressPoint(page, a));
    const point = await boxOf(page.locator(`${SCENE} [data-cardcontrols="${a}"] [data-edgepoint="1"]`));
    const nb = await boxOf(card(page, b));
    // the right point of a reaches over the left part of its neighbour b (gap 24 world units, the point's 44 px around 9 px out)
    const at = { x: Math.max(point.x + point.width - 4, nb.x + 2), y: point.y + point.height / 2 };
    expect(at.x < point.x + point.width && at.x > nb.x && at.y > nb.y && at.y < nb.y + nb.height, 'the tap lands on the point over b').toBe(true);
    await fingerTap(page, at);
    await expect(page.locator(`${SCENE} [data-cardcontrols="${b}"] [data-edgepoint]`)).toHaveCount(4);
    await expect(page.locator(`${SCENE} [data-cardcontrols="${a}"] [data-edgepoint]`)).toHaveCount(0);
    expect(await hook(page)).toEqual([]);
  });

  // r14-pw (E27, R14-PW-B4; überholt: r13-gk4's corner grip inside the card): the width band across the right edge again, lines run
  // below the cards; Sammelrunde r13-rb4 (R13-GK4-B2, Leitung 2026-11-15; überholt: „⋯“ inside): „⋯“ above the top-right corner
  // again – a tap on each keeps its own meaning
  test('R13-Z0-B5: a tap on the chosen card’s „⋯“ (above its corner) opens its menu, no line is chosen; a tap on its width band keeps the card chosen', async ({ page }) => {
    await openLinks(page, '?links=12');
    // the notes and documents fully in view, chosen in turn: the first one is tapped
    const ids = await page.evaluate((scene) => {
      const s = document.querySelector(`${scene} [data-canvas]`)!.getBoundingClientRect();
      return [...document.querySelectorAll<HTMLElement>(`${scene} [data-canvascard]`)]
        .filter((el) => el.dataset.cardkind === 'note' || el.dataset.cardkind === 'document')
        .map((el) => ({ id: el.dataset.canvascard!, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.top > s.top + 90 && r.bottom < s.bottom - 140 && r.left > s.left + 10 && r.right < s.right - 60)
        .map((x) => x.id);
    }, SCENE);
    let tapped = '';
    for (const id of ids) {
      await page.keyboard.press('Escape');
      await expect(card(page, id)).toHaveAttribute('data-chosen', '0');
      const b = await boxOf(card(page, id));
      await fingerTap(page, { x: b.x + 20, y: b.y + Math.min(12, b.height / 2) });
      await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
      const dots = page.locator(`${SCENE} [data-cardmenu="${id}"]`);
      await expect(dots).toBeVisible();
      const c = centre(await boxOf(dots));
      const inside = await boxOf(card(page, id));
      expect(c.x < inside.x + inside.width && c.y < inside.y, '„⋯“ above the card’s right corner').toBe(true);
      expect(await controlAt(page, c)).toBe('menu');
      await fingerTap(page, c);
      await expect(page.getByRole('menuitem', { name: 'Verbinden mit …' })).toBeVisible();
      await expect(chosenEdge(page)).toHaveCount(0);
      await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
      tapped = id;
      break;
    }
    expect(tapped, 'a card in view (the default pinboard with ?links=12 at 820 px)').not.toBe('');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menuitem', { name: 'Verbinden mit …' })).toHaveCount(0);
    // the width band (44 px; r14-pw E27, L-78 – überholt: r13-gk4's corner grip) of a card whose line leaves its right side: beside
    // the free middle (the pill there, or – where it has no room – the band piece after the middle)
    await page.keyboard.press('Escape');
    const side = await cardWithRightLine(page, ['note', 'document']);
    expect(side, 'a card with a line at its right side').not.toBeNull();
    await expect(card(page, side!.id)).toHaveAttribute('data-chosen', '0');
    const b = await boxOf(card(page, side!.id));
    await fingerTap(page, { x: b.x + 20, y: b.y + Math.min(12, b.height / 2) });
    await expect(card(page, side!.id)).toHaveAttribute('data-chosen', '1');
    const band = page.locator(`${SCENE} [data-cardcontrols="${side!.id}"] [data-grip="width"]`);
    await expect(band).toHaveCount(2);
    // the longer of the two pieces (a low card at 80 % leaves the one after the middle short)
    const pieces = [await boxOf(band.nth(0)), await boxOf(band.nth(1))];
    const grip = centre(pieces[0].height >= pieces[1].height ? pieces[0] : pieces[1]);
    expect(await controlAt(page, grip)).toBe('width');
    await fingerTap(page, grip);
    await expect(card(page, side!.id)).toHaveAttribute('data-chosen', '1');
    await expect(chosenEdge(page)).toHaveCount(0);
    // a double tap on the grip writes no label of the line
    await fingerTap(page, grip);
    await fingerTap(page, grip);
    await expect(card(page, side!.id)).toHaveAttribute('data-chosen', '1');
    await expect(chosenEdge(page)).toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-edgefield]`)).toHaveCount(0);
  });

  test('the menu: „⋯ › Verbinden mit …“, a tap on the target connects', async ({ page }) => {
    await openLinks(page, '');
    // the start view puts the first row of notes right under the bar: their „⋯“ would lie under it – one finger pans the view down
    const s = await boxOf(page.locator(`${SCENE} [data-canvas]`));
    await touchDrag(page, { x: s.x + s.width / 2, y: s.y + s.height - 160 }, { x: s.x + s.width / 2, y: s.y + s.height - 40 }, { steps: 12 });
    await settle(page);
    const [a, b] = await notesInView(page);
    await fingerTap(page, await pressPoint(page, a));
    await expect(card(page, a)).toHaveAttribute('data-chosen', '1');
    await page.locator(`${SCENE} [data-cardmenu="${a}"]`).getByRole('button').tap();
    await page.getByRole('menuitem', { name: 'Verbinden mit …' }).tap();
    await expect(page.locator('[data-connecthint]')).toBeVisible();
    await fingerTap(page, await pressPoint(page, b));
    await expect.poll(async () => (await hook(page)).map((x) => [x.from, x.to])).toEqual([[a, b]]);
    await expect(page.locator('[data-connecthint]')).toHaveCount(0);
  });
});

test.describe('r13-z0 Verbindungen am Handy (390) @mobile', { tag: ['@mobile', '@pinnwand'] }, () => {
  test('the menu is the way: the card’s route › „⋯ › Verbinden mit …“ › a tap on the target connects instead of opening its route', async ({ page }) => {
    // without the HUD: on the phone it lies over the top of the first cards
    await openLinks(page, '', 3);
    const notes = await notesInView(page);
    expect(notes.length, 'two notes in view').toBeGreaterThanOrEqual(1);
    const a = notes[0];
    // no points on the phone
    await fingerTap(page, await pressPoint(page, a));
    await expect(page).toHaveURL(/\/doc\/[^?]+\?card=/);
    await page.getByRole('button', { name: 'Kartenmenü' }).tap();
    await page.getByRole('menuitem', { name: 'Verbinden mit …' }).tap();
    await expect(page).toHaveURL(/\/pinnwand/);
    await expect(page.locator('[data-connecthint]')).toBeVisible();
    await expect(page.locator(`${SCENE} [data-edgepoint]`)).toHaveCount(0);
    // the target: another card in view (the phone shows a few)
    const target = await page.evaluate(
      ({ scene, a }) => {
        const s = document.querySelector(`${scene} [data-canvas]`)!.getBoundingClientRect();
        const el = [...document.querySelectorAll<HTMLElement>(`${scene} [data-canvascard]`)].find((c) => {
          const r = c.getBoundingClientRect();
          return c.dataset.canvascard !== a && r.top > s.top + 80 && r.bottom < s.bottom - 120 && r.left >= s.left && r.right <= s.right;
        });
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { id: el.dataset.canvascard!, x: r.left + r.width / 2, y: r.top + Math.min(14, r.height / 2) };
      },
      { scene: SCENE, a },
    );
    expect(target, 'a second card in view').not.toBeNull();
    await fingerTap(page, { x: target!.x, y: target!.y });
    await expect.poll(async () => (await hook(page)).map((x) => [x.from, x.to])).toEqual([[a, target!.id]]);
    await expect(page).toHaveURL(/\/pinnwand/);
    await expect(page.locator('[data-connecthint]')).toHaveCount(0);
  });
});
