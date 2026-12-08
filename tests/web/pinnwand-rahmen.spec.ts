// Pinnwand: Pfeil-Punkte nur an der gewählten Karte, aufgezogenes Feld wird Notiz (Paket r13-pw1; Robin N148 V497 „das pfeile
// framwork bitte in pinnwand mehr verstecken. nicht direkt konstanz bei jeder notiz die vier punkte anzeigen.“, V498 „feld
// aufziehen (ohne eine notiz zu erwischen, da select beibehalten) wird zu neuem feld mit genau dieser größe dieses aufgezogenen
// felds.“). Checked in the browser on the default pinboard's row of notes:
// PW1-E1 – the four connection points show only at the ONE chosen card: with the mouse while the pointer stands in its zone (on
//   the way from the card's middle to a point in every step), at touch while it is chosen; never on a hovered card that is not
//   chosen, with two or more chosen, or while a note is written; a pull from a point still connects (r13-z0 Anf. 4).
//   Überholt durch N187 (2026-11-14, Paket r13-gk4, SPEZ §6.2/§6.4): „Die Pfeile sind eher als optionales Tool irgendwo
//   aufzufinden, aber nicht ständig bei jeder Pinwand die 4 Punkte da.“ – without the tool „Pfeil“ no card shows points, the
//   chosen one neither; in the tool only the card under the mouse (touch: tapped last). The cases below are carried over to that
//   (L-78); the tool itself in tests/web/pinnwand-pfeil.spec.ts.
// PW1-E2/E3 – an empty marquee without Umschalt becomes ONE note with exactly its corner and size in world units (300 × 200 px at
//   100 % → 300 × 200, at 50 % → 600 × 400, at 200 % → the least width 160 × 100), chosen and written in; 20 × 20 px makes
//   nothing; over a card it chooses as before; with Umschalt it makes nothing and the choice stays; one Strg+Z takes the note
//   back; after a reload the same place and size. The iPad takes the marquee with a mouse or trackpad only.
// PW1-E4 – while it is pulled the marquee's frame shows the outline of the note to be (its least size beyond a small marquee), none
//   over a card or with Umschalt; no render of the surface, the cards or their faces while pulling (render probe, ?hud=1), the
//   release renders the new note (the counter case).
// Console errors fail every case (fixtures.ts).

import type { Locator, Page } from '@playwright/test';

import { pfeilWerkzeug } from './ansicht';
import { expect, mouseDrag, type Point, test, timedMouse } from './fixtures';
import { expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const NOTE = (n: number) => `canvas-allgemein~doc~note-0${n}`;
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-canvascard="${id}"]`);
const points = (page: Page): Locator => page.locator(`${SCENE} [data-edgepoint]`);
const pointsOf = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-edgepoint]`);
const surface = (page: Page): Locator => page.locator(`${SCENE} [data-canvas]`);
const preview = (page: Page): Locator => page.locator(`${SCENE} [data-marqueenote]`);

type Cam = { x: number; y: number; zoom: number };
type Rect = { id: string; x: number; y: number; width: number; height: number };
type Hook = { camera(): Cam | null; pendingFaces(): number; heights(): number; rects(): Rect[]; ui(): { selected: string[]; editing?: { id: string } } | null };
type RenderWindow = { __appRenderWindow: { start(l: string): boolean; stop(): Record<string, number> } };
const hook = <T>(page: Page, read: (h: Hook) => T): Promise<T> => page.evaluate((fn) => new Function('h', `return (${fn})(h)`)((window as unknown as { __appCanvas: Hook }).__appCanvas) as T, read.toString());
const camera = (page: Page) => hook(page, (h) => h.camera()!);
const selected = (page: Page) => hook(page, (h) => h.ui()?.selected ?? []);
const editingId = (page: Page) => hook(page, (h) => h.ui()?.editing?.id);
const cardIds = (page: Page) => hook(page, (h) => h.rects().map((r) => r.id));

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

/** One record of the flag store or the cards' store ('' / undefined while none). */
function record<T>(page: Page, store: string, key: string): Promise<T | undefined> {
  return page.evaluate(
    ({ name, id }) =>
      new Promise<T | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction(name, 'readonly').objectStore(name).get(id);
          get.onsuccess = () => {
            resolve(get.result as T | undefined);
            db.close();
          };
          get.onerror = () => reject(get.error);
        };
      }),
    { name: store, id: key },
  );
}

/**
 * The default pinboard at a remembered view (as fixtures' openCanvasAt, with `?hud=1` for the render windows on the first visit:
 * the switch stays on in the device's settings).
 */
async function openAt(page: Page, cam: Cam, hud = false): Promise<void> {
  await page.goto(hud ? '/pinnwand?hud=1' : '/pinnwand');
  await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(12);
  await expect.poll(async () => (await record<{ value: string }>(page, 'settings', 'canvas.viewport.canvas-allgemein'))?.value ?? '', { timeout: 10_000 }).not.toBe('');
  await page.evaluate(
    (view) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('settings', 'readwrite');
          tx.objectStore('settings').put({ key: 'canvas.viewport.canvas-allgemein', value: JSON.stringify(view) });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    cam,
  );
  await page.reload();
  await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(1);
  await expect.poll(async () => (await camera(page))?.zoom ?? 0).toBeCloseTo(cam.zoom, 6);
  await page.evaluate(() => document.fonts.ready);
  await settle(page);
}

const boxOf = async (l: Locator) => (await l.boundingBox())!;
const centre = (b: { x: number; y: number; width: number; height: number }): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
/** A press on a card's upper part (never its checkbox or „⋯“): a click chooses it. */
const pressPoint = async (page: Page, id: string): Promise<Point> => {
  const b = await boxOf(card(page, id));
  return { x: b.x + b.width / 2, y: b.y + Math.min(14, b.height / 2) };
};
/** A screen point (page px) in world units. */
async function world(page: Page, p: Point): Promise<Point> {
  const cam = await camera(page);
  const s = await boxOf(surface(page));
  return { x: cam.x + (p.x - s.x) / cam.zoom, y: cam.y + (p.y - s.y) / cam.zoom };
}
/** The new card of a marquee: the one id not there before. */
async function newCardId(page: Page, before: readonly string[]): Promise<string> {
  let id = '';
  await expect
    .poll(async () => {
      const now = await cardIds(page);
      const added = now.filter((x) => !before.includes(x));
      id = added[0] ?? '';
      return added.length;
    })
    .toBe(1);
  return id;
}
/** Free space below the default pinboard's cards (they end above y 680): the view's world point there. */
const FREE_VIEW = { x: 0, y: 760 };

{
  test.describe('Pinnwand: Punkte nur im Werkzeug „Pfeil“ (N187 statt PW1-E1, Maus 1440) @desktop', { tag: ['@desktop', '@pinnwand'] }, () => {
    test('hover over five notes: 0 points; one chosen: 0 also under the pointer (N187); in the tool: 4 under the pointer, 0 with the pointer away; two chosen: 0; written in: 0', async ({ page }) => {
      await openAt(page, { x: 0, y: 0, zoom: 1 });
      for (let n = 1; n <= 5; n++) {
        await page.mouse.move(...(Object.values(centre(await boxOf(card(page, NOTE(n))))) as [number, number]));
        await expect(card(page, NOTE(n))).toHaveAttribute('data-chosen', '0');
        await expect(points(page), `note ${n} hovered, not chosen`).toHaveCount(0);
      }
      const a = await pressPoint(page, NOTE(2));
      await page.mouse.click(a.x, a.y);
      await expect(card(page, NOTE(2))).toHaveAttribute('data-chosen', '1');
      // N187 (überholt: „4 under the pointer“): the choice alone never shows points
      await page.mouse.move(...(Object.values(centre(await boxOf(card(page, NOTE(2))))) as [number, number]));
      await expect(points(page), 'chosen, the pointer on it').toHaveCount(0);
      // the tool „Pfeil“: the card under the pointer shows its four
      await pfeilWerkzeug(page);
      await page.mouse.move(...(Object.values(centre(await boxOf(card(page, NOTE(2))))) as [number, number]));
      await expect(pointsOf(page, NOTE(2))).toHaveCount(4);
      await expect(points(page)).toHaveCount(4);
      // the pointer away: free space far below the row, then over another note – its points, never two cards' points
      const s = await boxOf(surface(page));
      await page.mouse.move(a.x, s.y + s.height - 140);
      await expect(points(page)).toHaveCount(0);
      await page.mouse.move(...(Object.values(centre(await boxOf(card(page, NOTE(4)))))) as [number, number]);
      await expect(pointsOf(page, NOTE(4))).toHaveCount(4);
      await expect(points(page)).toHaveCount(4);
      await pfeilWerkzeug(page, false);
      await expect(points(page)).toHaveCount(0);
      await page.mouse.click(a.x, a.y);
      await expect(card(page, NOTE(2))).toHaveAttribute('data-chosen', '1');
      // two chosen (Umschalt+click): none, also under the pointer
      const b = await pressPoint(page, NOTE(3));
      await page.keyboard.down('Shift');
      await page.mouse.click(b.x, b.y);
      await page.keyboard.up('Shift');
      expect(await selected(page)).toEqual([NOTE(2), NOTE(3)]);
      await page.mouse.move(b.x, b.y + 10);
      await expect(points(page)).toHaveCount(0);
      // written in (a double click): none
      await page.keyboard.press('Escape');
      const c = await boxOf(card(page, NOTE(4)));
      const mouse = await timedMouse(page);
      await mouse.click(c.x + 40, c.y + 20, 0);
      await mouse.click(c.x + 40, c.y + 20, 120, 2);
      await mouse.detach();
      await expect.poll(() => editingId(page)).toBe(NOTE(4));
      await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
      await expect(points(page)).toHaveCount(0);
    });

    test('in the tool, on the way from the card’s middle to its top and its left point the four points stay in every step; a pull from a point connects', async ({ page }) => {
      await openAt(page, { x: 0, y: -40, zoom: 1 });
      // N187 (überholt: the card chosen by a click): the tool „Pfeil“, the card under the pointer
      await pfeilWerkzeug(page);
      for (const side of ['0', '3'] as const) {
        const mid = centre(await boxOf(card(page, NOTE(2))));
        await page.mouse.move(mid.x, mid.y);
        await expect(pointsOf(page, NOTE(2))).toHaveCount(4);
        const target = centre(await boxOf(page.locator(`${SCENE} [data-cardcontrols="${NOTE(2)}"] [data-edgepoint="${side}"]`)));
        // every removal or hiding of a point on the way is noted (a blink of one frame too): a node gone, or its mark taken away
        await page.evaluate((scene) => {
          const w = window as unknown as { __pw1Gone: number; __pw1Watch?: MutationObserver };
          w.__pw1Gone = 0;
          w.__pw1Watch = new MutationObserver((list) => {
            for (const m of list) {
              if (m.type === 'attributes' && m.target instanceof HTMLElement && !m.target.hasAttribute('data-edgepoint')) w.__pw1Gone += 1;
              for (const n of m.removedNodes) if (n instanceof HTMLElement && (n.matches('[data-edgepoint]') || n.querySelector('[data-edgepoint]'))) w.__pw1Gone += 1;
            }
          });
          w.__pw1Watch.observe(document.querySelector(scene)!, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-edgepoint'] });
        }, SCENE);
        const steps = 14;
        for (let i = 1; i <= steps; i++) {
          await page.mouse.move(mid.x + ((target.x - mid.x) * i) / steps, mid.y + ((target.y - mid.y) * i) / steps);
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(0))));
          expect(await pointsOf(page, NOTE(2)).count(), `step ${i} towards point ${side}`).toBe(4);
        }
        const gone = await page.evaluate(() => {
          const w = window as unknown as { __pw1Gone: number; __pw1Watch?: MutationObserver };
          w.__pw1Watch?.disconnect();
          return w.__pw1Gone;
        });
        expect(gone, `no point went away on the way to point ${side}`).toBe(0);
      }
      // a pull from the right point onto note 3 connects them
      const from = centre(await boxOf(page.locator(`${SCENE} [data-cardcontrols="${NOTE(2)}"] [data-edgepoint="1"]`)));
      await mouseDrag(page, from, centre(await boxOf(card(page, NOTE(3)))), { steps: 16 });
      await expect.poll(() => page.evaluate(() => (window as unknown as { __appCanvas: { edges(): { from: string; to: string }[] } }).__appCanvas.edges().map((e) => [e.from, e.to]))).toEqual([[NOTE(2), NOTE(3)]]);
    });
  });

  test.describe('Pinnwand: aufgezogenes Feld wird Notiz (PW1-E2 bis PW1-E4, Maus 1440) @desktop', { tag: ['@desktop', '@pinnwand'] }, () => {
    test('an empty marquee of 300 × 200 px at 100 % becomes one note of 300 × 200 at its corner, chosen and written in; one Strg+Z takes it back; after a reload the same place and size', async ({ page }) => {
      await openAt(page, { ...FREE_VIEW, zoom: 1 });
      const s = await boxOf(surface(page));
      const from = { x: s.x + 200, y: s.y + 120 };
      const corner = await world(page, from);
      const before = await cardIds(page);
      await mouseDrag(page, from, { x: from.x + 300, y: from.y + 200 }, { steps: 16 });
      const id = await newCardId(page, before);
      const stored = (await record<Rect & { height?: number }>(page, 'canvas_cards', id))!;
      expect(Math.abs(stored.width - 300), `width ${stored.width}`).toBeLessThanOrEqual(1);
      expect(Math.abs((stored.height ?? 0) - 200), `height ${stored.height}`).toBeLessThanOrEqual(1);
      expect(Math.abs(stored.x - corner.x), `x ${stored.x} / ${corner.x}`).toBeLessThanOrEqual(1);
      expect(Math.abs(stored.y - corner.y), `y ${stored.y} / ${corner.y}`).toBeLessThanOrEqual(1);
      expect(Number.isInteger(stored.x) && Number.isInteger(stored.y), 'whole world units, off the grid as drawn').toBe(true);
      await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
      expect(await selected(page)).toEqual([id]);
      await expect(card(page, id).locator('[contenteditable="true"], textarea').first()).toBeFocused();
      await expect(page.getByRole('button', { name: /^Rückgängig: Notiz angelegt/ }).first()).toBeAttached();
      // end the writing, one Strg+Z: the note is gone; Strg+Y brings it back
      await page.keyboard.press('Escape');
      await expect.poll(() => editingId(page)).toBeUndefined();
      await page.keyboard.press('Control+z');
      await expect.poll(() => cardIds(page)).toEqual(before);
      await page.keyboard.press('Control+y');
      await expect.poll(async () => (await cardIds(page)).includes(id)).toBe(true);
      // after a reload: the same place and size, drawn as stored
      await page.reload();
      await expect(card(page, id)).toHaveCount(1, { timeout: 60_000 });
      await settle(page);
      expect(await record<Rect>(page, 'canvas_cards', id)).toMatchObject({ x: stored.x, y: stored.y, width: stored.width, height: stored.height });
      const drawn = await hook(page, (h) => h.rects());
      expect(drawn.find((r) => r.id === id)).toMatchObject({ x: stored.x, y: stored.y, width: stored.width, height: stored.height });
    });

    for (const c of [
      { zoom: 0.5, width: 600, height: 400 },
      { zoom: 2, width: 160, height: 100 },
    ]) {
      test(`at ${c.zoom * 100} % the same 300 × 200 px become ${c.width} × ${c.height}${c.zoom === 2 ? ' (the least width)' : ''}; 20 × 20 px make nothing`, async ({ page }) => {
        await openAt(page, { ...FREE_VIEW, zoom: c.zoom });
        const s = await boxOf(surface(page));
        const from = { x: s.x + 160, y: s.y + 100 };
        const corner = await world(page, from);
        let before = await cardIds(page);
        await mouseDrag(page, from, { x: from.x + 300, y: from.y + 200 }, { steps: 16 });
        const id = await newCardId(page, before);
        const stored = (await record<Rect & { height?: number }>(page, 'canvas_cards', id))!;
        expect(Math.abs(stored.width - c.width), `width ${stored.width}`).toBeLessThanOrEqual(1);
        expect(Math.abs((stored.height ?? 0) - c.height), `height ${stored.height}`).toBeLessThanOrEqual(1);
        expect(Math.abs(stored.x - corner.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(stored.y - corner.y)).toBeLessThanOrEqual(1);
        await page.keyboard.press('Escape');
        await page.keyboard.press('Escape');
        await expect.poll(() => editingId(page)).toBeUndefined();
        // 20 × 20 px: an accidental pull – no note
        before = await cardIds(page);
        const small = { x: s.x + 160, y: s.y + s.height - 120 };
        await mouseDrag(page, small, { x: small.x + 20, y: small.y + 20 }, { steps: 8 });
        await settle(page);
        expect(await cardIds(page)).toEqual(before);
      });
    }

    test('a marquee over a card chooses as before and makes no note; with Umschalt an empty one makes nothing and the choice stays', async ({ page }) => {
      await openAt(page, { x: 0, y: 0, zoom: 1 });
      const before = await cardIds(page);
      const n1 = await boxOf(card(page, NOTE(1)));
      const n2 = await boxOf(card(page, NOTE(2)));
      // from free space below and left of note 1 up across notes 1 and 2 (r13-gk4: before, the marquee started above note 1 – on the
      // island of the pinboards since r13-gk2, 16 to 62 px below the top, which took the press)
      await mouseDrag(page, { x: n1.x - 20, y: n1.y + n1.height + 12 }, { x: n2.x + 40, y: n1.y + 10 }, { steps: 16 });
      await expect.poll(() => selected(page)).toEqual([NOTE(1), NOTE(2)]);
      expect(await cardIds(page)).toEqual(before);
      // with Umschalt an empty marquee below the cards: nothing new, the two stay chosen
      const s = await boxOf(surface(page));
      const from = { x: s.x + 520, y: s.y + s.height - 150 };
      await page.keyboard.down('Shift');
      await mouseDrag(page, from, { x: from.x + 300, y: from.y + 120 }, { steps: 16, during: async () => {
        await expect(preview(page), 'no outline with Umschalt').toHaveCSS('opacity', '0');
      } });
      await page.keyboard.up('Shift');
      await settle(page);
      expect(await cardIds(page)).toEqual(before);
      expect(await selected(page)).toEqual([NOTE(1), NOTE(2)]);
    });

    test('the preview: the outline of the note in its size (its least size beyond a small marquee), none over a card; no render of surface, cards or faces while pulling – the release renders (counter case)', async ({ page }) => {
      await openAt(page, { ...FREE_VIEW, zoom: 1 }, true);
      const s = await boxOf(surface(page));
      const from = { x: s.x + 240, y: s.y + 140 };
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      // the marquee starts after 4 px; then the render window spans the pull
      await page.mouse.move(from.x + 8, from.y + 8, { steps: 2 });
      await expect(page.locator(`${SCENE} [data-canvasmarquee]`)).toHaveCSS('opacity', '1');
      const on = await page.evaluate(() => (window as unknown as RenderWindow).__appRenderWindow.start('pw1-rahmen'));
      expect(on, 'the measurement is on (?hud=1)').toBe(true);
      const frame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(0))));
      // a small marquee (100 × 30 px): the outline has the least size 160 × 48 from the corner
      for (let i = 1; i <= 6; i++) {
        await page.mouse.move(from.x + 8 + (92 * i) / 6, from.y + 8 + (22 * i) / 6);
        await frame();
      }
      await expect(preview(page)).toHaveCSS('opacity', '1');
      // R13-PW1-V2: the outline stands inside the marquee's 1-px line (before: on it, the edge read in two colours) – the note's rectangle
      // less 1 px on every side (before: the note's rectangle itself)
      const IN = 1;
      let box = await boxOf(preview(page));
      expect(Math.abs(box.x - (from.x + IN)) + Math.abs(box.y - (from.y + IN)), 'the outline starts at the corner, inside the line').toBeLessThanOrEqual(2);
      expect(Math.abs(box.width - (160 - 2 * IN)) + Math.abs(box.height - (48 - 2 * IN)), `least size ${box.width} × ${box.height}`).toBeLessThanOrEqual(2);
      // 300 × 200 px: the outline is the marquee, just inside its line
      for (let i = 1; i <= 8; i++) {
        await page.mouse.move(from.x + 100 + (200 * i) / 8, from.y + 30 + (170 * i) / 8);
        await frame();
      }
      box = await boxOf(preview(page));
      expect(Math.abs(box.width - (300 - 2 * IN)) + Math.abs(box.height - (200 - 2 * IN)), `${box.width} × ${box.height}`).toBeLessThanOrEqual(2);
      const line = await boxOf(page.locator(`${SCENE} [data-canvasmarquee]`));
      expect(box.x - line.x, 'the outline inside the marquee’s line, left').toBeGreaterThanOrEqual(IN - 0.5);
      expect(box.y - line.y, 'and top').toBeGreaterThanOrEqual(IN - 0.5);
      expect(line.x + line.width - (box.x + box.width), 'and right').toBeGreaterThanOrEqual(IN - 0.5);
      expect(line.y + line.height - (box.y + box.height), 'and bottom').toBeGreaterThanOrEqual(IN - 0.5);
      const during = await page.evaluate(() => (window as unknown as RenderWindow).__appRenderWindow.stop());
      test.info().annotations.push({ type: 'renders while pulling', description: JSON.stringify(during) });
      for (const name of ['CanvasSurface', 'CanvasCard', 'CanvasCardFace']) expect(during[name] ?? 0, `${name} while pulling`).toBe(0);
      // the counter case in the same run: the release puts the note in – the surface and its new card render
      const before = await cardIds(page);
      await page.evaluate(() => (window as unknown as RenderWindow).__appRenderWindow.start('pw1-loslassen'));
      await page.mouse.up();
      await newCardId(page, before);
      await frame();
      const release = await page.evaluate(() => (window as unknown as RenderWindow).__appRenderWindow.stop());
      test.info().annotations.push({ type: 'renders at the release', description: JSON.stringify(release) });
      expect(release.CanvasSurface ?? 0, 'the release renders the surface (counter case)').toBeGreaterThan(0);
      await expect(preview(page)).toHaveCSS('opacity', '0');
      // over a card: no outline, the marquee chooses
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      const n = await boxOf(card(page, (await newCardId(page, before))));
      await mouseDrag(page, { x: n.x - 30, y: n.y - 30 }, { x: n.x + 60, y: n.y + 60 }, { steps: 12, during: async () => {
        await expect(page.locator(`${SCENE} [data-canvasmarquee]`)).toHaveCSS('opacity', '1');
        await expect(preview(page), 'no outline over a card').toHaveCSS('opacity', '0');
      } });
    });
  });
}

test.describe('Pinnwand: Punkte und Rahmen am iPad (820, Touch; Rahmen mit Maus oder Trackpad) @ipad', { tag: ['@ipad', '@pinnwand'] }, () => {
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

  // N187 (überholt: „the chosen card shows its 4 points“): a tap chooses without points; in the tool „Pfeil“ the tapped card shows them
  test('the chosen card shows no point (N187); in the tool the tapped card shows its 4 (each 44 px to hit), every other card none; several chosen (Strg+A): none', async ({ page }) => {
    await openAt(page, { x: 0, y: -60, zoom: 1 });
    await expect(points(page)).toHaveCount(0);
    await fingerTap(page, await pressPoint(page, NOTE(1)));
    await expect(card(page, NOTE(1))).toHaveAttribute('data-chosen', '1');
    await expect(points(page), 'chosen').toHaveCount(0);
    await page.keyboard.press('Control+a');
    await expect.poll(async () => (await selected(page)).length).toBeGreaterThan(1);
    await expect(points(page)).toHaveCount(0);
    await pfeilWerkzeug(page);
    await fingerTap(page, await pressPoint(page, NOTE(1)));
    await expect(pointsOf(page, NOTE(1))).toHaveCount(4);
    await expect(points(page)).toHaveCount(4);
    await expectTouchZiel(page.locator(`${SCENE} [data-cardcontrols="${NOTE(1)}"] [data-edgepoint="2"]`), 44);
  });

  test('with a mouse or trackpad an empty marquee becomes a note of its size, chosen and written in; a finger’s pull pans and makes none', async ({ page }) => {
    await openAt(page, { ...FREE_VIEW, zoom: 1 });
    const s = await boxOf(surface(page));
    const from = { x: s.x + 120, y: s.y + 160 };
    const corner = await world(page, from);
    const before = await cardIds(page);
    await mouseDrag(page, from, { x: from.x + 300, y: from.y + 200 }, { steps: 16 });
    const id = await newCardId(page, before);
    const stored = (await record<Rect & { height?: number }>(page, 'canvas_cards', id))!;
    expect(Math.abs(stored.width - 300) + Math.abs((stored.height ?? 0) - 200)).toBeLessThanOrEqual(2);
    expect(Math.abs(stored.x - corner.x) + Math.abs(stored.y - corner.y)).toBeLessThanOrEqual(2);
    await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
    await expect.poll(() => editingId(page)).toBe(id);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // a finger pans the view – no marquee, no note
    const cam0 = await camera(page);
    const cdp = await page.context().newCDPSession(page);
    const a = { x: s.x + 400, y: s.y + s.height - 200 };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...a, id: 1 }] });
    for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x - 20 * i, y: a.y - 10 * i, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await settle(page);
    expect((await camera(page)).x, 'the finger panned').not.toBe(cam0.x);
    expect((await cardIds(page)).length).toBe(before.length + 1);
  });
});
