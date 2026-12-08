// r12c/p17b (Auftrag runde12-los-c, Paket 17b; Robin N009 „free page wo man dann markdown dokumente bzw einfache notizzettel auf
// eine leinwand flexibel ziehen“, KONZEPT-LEINWAND §4, §6): the pinboard's surface.
// Anlauf – the early review's criteria (Paket 17b „Grobe Kriterien“):
// (a) no React render per frame while a card is dragged, the view is panned (middle button, wheel, one finger) or zoomed (Ctrl+
//     wheel): the surface reports each gesture's render window itself (canvasProbe, ?hud=1); the culling is computed at most twice
//     per screen width of panning, the surface renders at most once per change of the mounted cards, a card only when it is newly
//     mounted; the semantic zoom level changes only after the end of the zoom (no card render for it during the zoom; counter
//     case: every card renders once at the end);
// (b) with 500 cards (?canvas=500) at most 150 are mounted (counted in the DOM), the cards in view among them;
// (c) Ctrl+wheel zooms about the pointer: the world point under it stays within 1 px (camera and a card's drawn rectangle);
// (d) the drop takes the last hit (a last quick move right before the release – the move Gesture Handler's web pan loses when the
//     pointer leaves the card), one Strg+Z puts the card back; Esc while lifted puts it back where it was lifted, nothing is
//     written;
// (e) touch (820, CDP): a swipe that starts on a card moves the view, the card keeps its world place; holding 250 ms lifts the card
//     and the view stays; two fingers zoom about their focal point.
// Console errors fail every case (fixtures.ts).

import type { CDPSession, Locator, Page } from '@playwright/test';

import { ansichtMenue, pinnwandMenue, pinnwandWerkzeug } from './ansicht';
import { boxOf, expect, fitCanvas, mouseDrag, openCanvasAt as openCanvasAtView, type Point, test, timedMouse, touchDrag } from './fixtures';
import { expectFieldValue } from './markdownField';

const SCENE = '[data-tabscene="active"]';
const cards = (page: Page): Locator => page.locator(`${SCENE} [data-canvascard]`);
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-canvascard="${id}"]`);
const undoButton = (page: Page): Locator => page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' }).getByRole('button', { name: /^Rückgängig/ });

interface Cam {
  x: number;
  y: number;
  zoom: number;
}
interface GestureRecord {
  kind: 'drag' | 'pan' | 'pinch' | 'wheel-pan' | 'wheel-zoom';
  renders: Record<string, number> | null;
  endRenders: Record<string, number> | null;
  reculls: number;
  mountChanges: number;
  mountedNew: number;
  commits: Record<string, number>;
  stageChangesDuring: number;
  stageChangesAtEnd: number;
  outcome?: 'moved' | 'unchanged' | 'cancelled';
  delta?: { x: number; y: number };
}
interface StoredCard {
  id: string;
  kind: string;
  x: number;
  y: number;
  width: number;
  z: string;
}
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The surface's test hook (canvasProbe.ts, web). */
type CanvasHook = {
  count: number;
  records: GestureRecord[];
  camera(): Cam | null;
  mounted(): number;
  ui(): { selected: string[]; editing?: { id: string; kind: string }; selectMode: boolean; listMode: boolean } | null;
  rects(): { id: string; x: number; y: number; width: number; height: number }[];
  sketched(): string[];
  pendingFaces(): number;
  heights(): number;
};
const camera = (page: Page): Promise<Cam> => page.evaluate(() => (window as unknown as { __appCanvas: CanvasHook }).__appCanvas.camera()!);
const recordCount = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { __appCanvas?: CanvasHook }).__appCanvas?.count ?? 0);
const mountedCount = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { __appCanvas: CanvasHook }).__appCanvas.mounted());
/** The records written since the count was `from` (the hook keeps the last 30). */
const recordsSince = (page: Page, from: number): Promise<GestureRecord[]> =>
  page.evaluate((n) => {
    const h = (window as unknown as { __appCanvas: CanvasHook }).__appCanvas;
    return h.records.slice(Math.max(0, h.records.length - (h.count - n)));
  }, from);

async function storedCards(page: Page): Promise<StoredCard[]> {
  return page.evaluate(
    () =>
      new Promise<StoredCard[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction('canvas_cards', 'readonly').objectStore('canvas_cards').getAll();
          all.onsuccess = () => {
            resolve(all.result as StoredCard[]);
            db.close();
          };
          all.onerror = () => reject(all.error);
        };
      }),
  );
}
const storedCard = async (page: Page, id: string) => (await storedCards(page)).find((c) => c.id === id);

/** The surface's rectangle on the page (the camera's screen origin). */
const surfaceBox = (page: Page): Promise<Box> => boxOf(page.locator(`${SCENE} [data-canvas]`));

/** Opens the pinboard directly and waits for its cards (the fit, the first culling) and the fonts. */
async function openCanvas(page: Page, query = '', least = 1): Promise<void> {
  await page.goto(`/pinnwand${query}`);
  await expect.poll(() => cards(page).count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(least);
  await page.evaluate(() => document.fonts.ready);
  // two quiet frames: the transition that mounted the cards has painted; then the faces and their measurements have settled
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await settle(page);
}

/**
 * „Einpassen“ (the key 1): every card in view. r12fs/fs10 (Anf. 5): the first visit shows the start view (80 % at the top-left
 * corner of 500 cards at 1440); the cases laid out for the fit of 17b fit first.
 */
async function fitAll(page: Page, least: number): Promise<void> {
  await page.keyboard.press('1');
  await expect.poll(async () => (await camera(page)).zoom, { timeout: 15_000 }).toBeLessThan(0.3);
  await expect.poll(() => cards(page).count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(least);
  await settle(page);
}

/**
 * Opens the pinboard at a remembered view (the flag store, canvasViewStore): r12fs/fs10 (Anf. 5) – the phone's start view is
 * 100 % with one note in full; a case that needs several cards on the phone's screen starts where the user zoomed out to.
 */
async function openCanvasAt(page: Page, cam: Cam, least: number): Promise<void> {
  await openCanvasAtView(page, cam, least);
  await settle(page);
}

/** A card of this kind fully on screen and not covered, at least `margin` px inside the surface. */
async function cardOnScreen(page: Page, kind: string, margin = 40): Promise<{ id: string; box: Box }> {
  const s = await surfaceBox(page);
  const found = await cards(page).evaluateAll(
    (els, a) => {
      for (const el of els) {
        if ((el as HTMLElement).dataset.cardkind !== a.kind) continue;
        const r = el.getBoundingClientRect();
        if (r.left < a.s.x + a.m || r.top < a.s.y + a.m || r.right > a.s.x + a.s.width - a.m || r.bottom > a.s.y + a.s.height - a.m) continue;
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!at || !el.contains(at)) continue;
        return { id: (el as HTMLElement).dataset.canvascard!, box: { x: r.left, y: r.top, width: r.width, height: r.height } };
      }
      return null;
    },
    { kind, s, m: margin },
  );
  if (!found) throw new Error(`no ${kind} card fully on screen`);
  return found;
}

const centre = (b: Box): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

/**
 * Waits until the surface is quiet: no staged face waiting (faceQueue) and no new height measurement for 24 frames – a level
 * switch renders the faces in tasks of their own after the gesture, and their measurements change the cards' heights; a
 * gesture's render window must not catch that rest of the one before. FS10-PINNWAND-B3: the check runs in page.evaluate, which
 * awaits it, and is repeated until it holds – waitForFunction took the check's promise as a truthy result and returned after the
 * first try, quiet or not (the count of the hook and the DOM then met a culling still committing).
 */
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
            // about 400 ms without a new height: the Markdown of a full face parses asynchronously
            if (++n >= 24) return resolve(true);
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        }),
    );
  await expect.poll(quiet, { message: 'the surface is quiet', timeout: 20_000, intervals: [100] }).toBe(true);
}

/** Waits until `n` more gesture records were written (a gesture ends: its window and its end window closed). */
async function waitRecords(page: Page, from: number, n = 1): Promise<GestureRecord[]> {
  await expect.poll(() => recordCount(page), { message: 'the gesture wrote its record' }).toBeGreaterThanOrEqual(from + n);
  return recordsSince(page, from);
}

/** Ctrl+wheel at `at`: `notches` × 100 px (negative = in). */
async function ctrlWheel(page: Page, at: Point, notches: number): Promise<void> {
  await page.mouse.move(at.x, at.y);
  await page.keyboard.down('Control');
  for (let i = 0; i < Math.abs(notches); i++) await page.mouse.wheel(0, notches < 0 ? -100 : 100);
  await page.keyboard.up('Control');
}

const renders = (r: GestureRecord | undefined, name: string) => r?.renders?.[name] ?? 0;
/**
 * Committed renders in a gesture (U-ABN-1, Los H2): under load React throws a transition's render away and starts it again –
 * renderProbe counts both calls (measured: the surface 6 renders, 5 commits, 5 changes of the buffer; the cards 67 renders for 64
 * mounted anew), the screen saw one. „Once per change“ and „only when mounted anew“ are checked on the commits.
 */
const commits = (r: GestureRecord, name: string) => r.commits?.[name] ?? 0;
/** Views that must not render for a pan or a zoom of the pinboard, during it or at its end (requirement 9 „Renders“). */
const OTHER_VIEWS = ['Board', 'BoardScreen', 'Calendar', 'CalendarScreen', 'Inspector', 'InspectorOverlay'];

/** Renders in a general window of `ms` (Perf-HUD on) – the time after a gesture's end. */
async function rendersFor(page: Page, ms: number): Promise<Record<string, number>> {
  type Access = { __appRenderWindow: { start(l: string): boolean; stop(): Record<string, number> } };
  expect(await page.evaluate(() => (window as unknown as Access).__appRenderWindow.start('p17b-after'))).toBe(true);
  await page.waitForTimeout(ms);
  return page.evaluate(() => (window as unknown as Access).__appRenderWindow.stop());
}

// ── (b) culling and (a) panning: 500 cards ──

test.describe('r12c/p17b: Fensterung und Verschieben mit 500 Karten @desktop', { tag: ['@desktop', '@pinnwand', '@messung'] }, () => {
  test('(b) at most 150 of 500 cards mounted, every card in view among them; (a) panning renders only on a change of the buffer', async ({ page }) => {
    await openCanvas(page, '?canvas=500&hud=1', 20);
    await expect.poll(async () => (await storedCards(page)).length, { timeout: 30_000 }).toBe(500);
    await fitAll(page, 100);
    const s = await surfaceBox(page);
    const mid = { x: s.x + s.width / 2 + 120, y: s.y + s.height / 2 };
    // (b) at the fit (zoom 0.25 for the 8320 × 8000 load) most cards meet the reserve: 150 mounted, none of the visible ones missing
    const check = async (note: string) => {
      const n = await cards(page).count();
      expect(n, `${note}: mounted cards`).toBeLessThanOrEqual(150);
      expect(n, `${note}: mounted cards (counter case)`).toBeGreaterThan(20);
      expect(await mountedCount(page), `${note}: the hook counts the DOM`).toBe(n);
      const cam = await camera(page);
      const all = await storedCards(page);
      const mounted = new Set(await cards(page).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.canvascard!)));
      // P17B-B2: the cards over the budget are drawn as shapes in one layer – they count as shown
      const sketched = new Set(await page.evaluate(() => (window as unknown as { __appCanvas: CanvasHook }).__appCanvas.sketched()));
      // a card lies in view at least with the least height (60) and at most with the tallest face (a document's preview, 480)
      const view = { x: cam.x, y: cam.y, w: s.width / cam.zoom, h: s.height / cam.zoom };
      const meets = (c: StoredCard, h: number) => c.x < view.x + view.w && c.x + c.width > view.x && c.y < view.y + view.h && c.y + h > view.y;
      const visible = all.filter((c) => meets(c, 60));
      const missing = visible.filter((c) => !mounted.has(c.id) && !sketched.has(c.id));
      expect(missing.map((c) => c.id), `${note}: cards in view neither mounted nor drawn`).toEqual([]);
      if (visible.length > 150) {
        // more cards in view than the budget: the budget is full, only cards in view are mounted, the rest is drawn
        console.log(`${note}: ${visible.length} cards in view, budget 150, ${visible.filter((c) => !mounted.has(c.id)).length} drawn as shapes`);
        expect(n).toBe(150);
        expect(all.filter((c) => mounted.has(c.id) && !meets(c, 480)).map((c) => c.id), `${note}: reserve cards mounted while cards in view are drawn`).toEqual([]);
      }
    };
    await check('fitted');

    // zoom in to about 100 % (8 notches × 1.2 from 0.25): the buffer follows the zoom, the level changes at the end only
    await settle(page);
    let from = await recordCount(page);
    await ctrlWheel(page, mid, -8);
    const zoomRecs = await waitRecords(page, from);
    for (const r of zoomRecs) {
      expect(r.kind).toBe('wheel-zoom');
      expect(r.stageChangesDuring, 'no zoom level change during the zoom').toBe(0);
      expect(r.renders, 'the zoom was measured (Perf-HUD on)').not.toBeNull();
      expect(commits(r, 'CanvasCard'), 'cards commit only when newly mounted while zooming').toBeLessThanOrEqual(r.mountedNew);
      expect(commits(r, 'CanvasSurface'), 'the surface commits once per change of the buffer at most').toBeLessThanOrEqual(r.mountChanges);
    }
    expect((await camera(page)).zoom).toBeGreaterThan(0.9);
    await settle(page);
    await check('zoomed in');

    // (a) middle button: three strokes across the window, about 2.8 screens to the right
    let screens = 0;
    const strokes: GestureRecord[] = [];
    for (let i = 0; i < 3; i++) {
      // the previous stroke's aftermath first: its new cards' heights are published after its end and may move the buffer – that
      // render belongs to the stroke before, not to this one's window
      await settle(page);
      from = await recordCount(page);
      const y = s.y + s.height / 2;
      await page.mouse.move(s.x + s.width - 40, y);
      await page.mouse.down({ button: 'middle' });
      for (let k = 1; k <= 45; k++) {
        await page.mouse.move(s.x + s.width - 40 - (k * (s.width - 80)) / 45, y);
        await page.waitForTimeout(16);
      }
      await page.mouse.up({ button: 'middle' });
      strokes.push(...(await waitRecords(page, from)));
      screens += (s.width - 80) / s.width;
      if (i === 2) {
        const after = await rendersFor(page, 700);
        for (const name of OTHER_VIEWS) expect(after[name] ?? 0, `${name} at the end of the pan`).toBe(0);
      }
    }
    let reculls = 0;
    let changes = 0;
    let surfaceRenders = 0;
    let surfaceCommitSum = 0;
    for (const r of strokes) {
      expect(r.kind).toBe('pan');
      expect(r.renders, 'the pan was measured').not.toBeNull();
      expect(r.reculls, 'one culling per half screen at most (a stroke is under one screen)').toBeLessThanOrEqual(2);
      expect(commits(r, 'CanvasSurface'), 'the surface commits once per change of the buffer at most').toBeLessThanOrEqual(r.mountChanges);
      expect(commits(r, 'CanvasCard'), 'a card commits only when it is mounted anew').toBeLessThanOrEqual(r.mountedNew);
      for (const name of ['CanvasDragLock', 'PinnwandScreen', 'ViewShell', 'Topbar', ...OTHER_VIEWS]) expect(renders(r, name), `${name} while panning`).toBe(0);
      reculls += r.reculls;
      changes += r.mountChanges;
      surfaceRenders += renders(r, 'CanvasSurface');
      surfaceCommitSum += commits(r, 'CanvasSurface');
    }
    console.log(`pan: ${screens.toFixed(2)} screens, reculls ${reculls}, mount changes ${changes}, surface renders ${surfaceRenders}, commits ${surfaceCommitSum}`);
    expect(reculls, 'at most two cullings per screen width').toBeLessThanOrEqual(Math.ceil(2 * screens));
    expect(changes, 'counter case: the buffer changed while panning').toBeGreaterThan(0);
    expect(surfaceRenders, 'counter case: the surface rendered for it').toBeGreaterThan(0);
    expect(surfaceCommitSum, 'counter case: and committed').toBeGreaterThan(0);
    // the record is written when the gesture ends; the culling's last transition may still be committing (the hook counts first)
    await settle(page);
    await check('panned');

    // the wheel pans as well: about 3 screens sideways in one gesture, back to the left (the strokes went right)
    from = await recordCount(page);
    await page.mouse.move(mid.x, mid.y);
    const steps = Math.ceil((3 * s.width) / 120);
    for (let i = 0; i < steps; i++) await page.mouse.wheel(-120, 0);
    const wheelRecs = await waitRecords(page, from);
    const wheelReculls = wheelRecs.reduce((n, r) => n + r.reculls, 0);
    for (const r of wheelRecs) {
      expect(r.kind).toBe('wheel-pan');
      expect(commits(r, 'CanvasSurface'), 'the surface commits once per change of the buffer at most').toBeLessThanOrEqual(r.mountChanges);
      expect(commits(r, 'CanvasCard'), 'a card commits only when it is mounted anew').toBeLessThanOrEqual(r.mountedNew);
    }
    expect(wheelReculls, 'wheel: at most two cullings per screen width').toBeLessThanOrEqual(Math.ceil((2 * steps * 120) / s.width) + 1);
    await settle(page);
    await check('wheel');
  });
});

test.describe('r12c/p17b: Testdaten ohne Perf-HUD @desktop', { tag: ['@desktop', '@pinnwand'] }, () => {
  test('P17B-B3: a first visit with ?canvas=500 (no HUD) shows the start view once the 500 cards are loaded; „Einpassen“ 150 mounted', async ({ page }) => {
    await page.goto('/pinnwand?canvas=500');
    // the app opens its database first (reading it before would create an empty one)
    await expect.poll(() => cards(page).count(), { timeout: 60_000 }).toBeGreaterThan(0);
    await expect.poll(async () => (await storedCards(page)).length, { timeout: 60_000 }).toBe(500);
    // the rebuild of the data set drops every remembered view: the start view again, computed over the 500 loaded cards –
    // r12fs/fs10 (Anf. 5): „Einpassen“ would be about 25 %, so 80 % at the cards' top-left corner – 48 px from the left edge and,
    // r13-gk2, 78 px below the top: the first card starts under the island of the pinboards (START_TOP, SPEZ §6.1)
    await expect.poll(async () => (await camera(page)).zoom, { timeout: 15_000 }).toBe(0.8);
    const all = await storedCards(page);
    const left = Math.min(...all.map((c) => c.x));
    const top = Math.min(...all.map((c) => c.y));
    const cam = await camera(page);
    expect(Math.abs((left - cam.x) * cam.zoom - 48), 'the top-left card 48 px from the left edge').toBeLessThanOrEqual(1);
    expect(Math.abs((top - cam.y) * cam.zoom - 78), 'and 78 px below the top edge').toBeLessThanOrEqual(1);
    await expect.poll(() => cards(page).count()).toBeGreaterThan(20);
    // „Einpassen“ shows all of them: 150 mounted
    await fitAll(page, 100);
    await expect.poll(() => cards(page).count()).toBe(150);
  });
});

// ── (c) zoom about the pointer, the zoom level at the end; (a)/(d) a card drag with the mouse ──

test.describe('r12c/p17b: Zoom um den Zeiger und Karte ziehen (Maus, 1440) @desktop', { tag: ['@desktop', '@pinnwand', '@messung'] }, () => {
  test('(c) Ctrl+wheel keeps the world point under the pointer within 1 px (camera and drawn card)', async ({ page }) => {
    await openCanvas(page, '?hud=1', 12);
    const s = await surfaceBox(page);
    const note = await cardOnScreen(page, 'note');
    const at = { x: note.box.x + note.box.width + 90, y: note.box.y + note.box.height + 70 };
    const c0 = await camera(page);
    const world = { x: c0.x + (at.x - s.x) / c0.zoom, y: c0.y + (at.y - s.y) / c0.zoom };
    const from = await recordCount(page);
    await ctrlWheel(page, at, -3);
    await waitRecords(page, from);
    const c1 = await camera(page);
    const f = c1.zoom / c0.zoom;
    expect(f, 'three notches in: × 1.2³').toBeCloseTo(1.728, 2);
    const back = { x: s.x + (world.x - c1.x) * c1.zoom, y: s.y + (world.y - c1.y) * c1.zoom };
    expect(Math.abs(back.x - at.x), 'the world point under the pointer stays (x)').toBeLessThanOrEqual(1);
    expect(Math.abs(back.y - at.y), 'the world point under the pointer stays (y)').toBeLessThanOrEqual(1);
    // the drawn card: scaled about the pointer
    const b1 = await boxOf(card(page, note.id));
    expect(Math.abs(b1.x - (at.x + (note.box.x - at.x) * f)), `card left ${b1.x}`).toBeLessThanOrEqual(1);
    expect(Math.abs(b1.y - (at.y + (note.box.y - at.y) * f)), `card top ${b1.y}`).toBeLessThanOrEqual(1);
    expect(Math.abs(b1.width - note.box.width * f)).toBeLessThanOrEqual(1);
    // and out again: three notches out return to the start (zoom and place)
    const from2 = await recordCount(page);
    await ctrlWheel(page, at, 3);
    await waitRecords(page, from2);
    const c2 = await camera(page);
    expect(c2.zoom).toBeCloseTo(c0.zoom, 6);
    expect(Math.abs((c2.x - c0.x) * c2.zoom)).toBeLessThanOrEqual(1);
    expect(Math.abs((c2.y - c0.y) * c2.zoom)).toBeLessThanOrEqual(1);
  });

  test('(a) zooming out across 90 % and 40 %: no card renders for the level during the zoom, every card once at its end', async ({ page }) => {
    await openCanvas(page, '?hud=1', 12);
    const s = await surfaceBox(page);
    const n = await cards(page).count();
    const mid = { x: s.x + s.width / 2, y: s.y + s.height / 2 };
    // the fit of the default seed lies at 86 %: one notch in, to full cards (≥ 90 %)
    let from = await recordCount(page);
    await ctrlWheel(page, mid, -1);
    await waitRecords(page, from);
    expect((await camera(page)).zoom).toBeGreaterThanOrEqual(0.9);
    // the full faces (Markdown) come in staged after the first zoom, their heights after them: quiet before the next zoom
    await settle(page);
    from = await recordCount(page);
    await ctrlWheel(page, mid, 9);
    const recs = await waitRecords(page, from);
    expect((await camera(page)).zoom).toBeLessThan(0.4);
    for (const r of recs) {
      expect(r.kind).toBe('wheel-zoom');
      expect(r.stageChangesDuring, 'the level never changes during the zoom').toBe(0);
      expect(r.renders, 'measured').not.toBeNull();
      expect(commits(r, 'CanvasCard'), 'no card commits during the zoom (all 12 stay mounted)').toBeLessThanOrEqual(r.mountedNew);
      expect(commits(r, 'CanvasSurface'), 'the surface commits once per change of the buffer at most').toBeLessThanOrEqual(r.mountChanges);
      for (const name of OTHER_VIEWS) expect(renders(r, name), `${name} while zooming`).toBe(0);
    }
    const last = recs[recs.length - 1];
    expect(recs.reduce((k, r) => k + r.stageChangesAtEnd, 0), 'the level changed at the end').toBeGreaterThanOrEqual(1);
    expect(last.endRenders, 'the end window was measured').not.toBeNull();
    expect(last.endRenders!.CanvasCard ?? 0, 'counter case: every mounted card renders once for the new level').toBeGreaterThanOrEqual(n);
    for (const name of OTHER_VIEWS) expect(last.endRenders![name] ?? 0, `${name} at the end of the zoom`).toBe(0);
  });

  test('(a)/(d) a dragged note: no render per frame, the drop takes the last move, one Strg+Z puts it back', async ({ page }) => {
    await openCanvas(page, '?hud=1', 12);
    const note = await cardOnScreen(page, 'note');
    const before = (await storedCard(page, note.id))!;
    const zoom = (await camera(page)).zoom;
    const from0 = await recordCount(page);
    const start = centre(note.box);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    let p = start;
    // 40 small moves down and right, then one quick jump of 200 px further right right before the release
    for (let i = 1; i <= 40; i++) {
      p = { x: start.x + i * 4, y: start.y + i * 9 };
      await page.mouse.move(p.x, p.y);
      await page.waitForTimeout(16);
    }
    const end = { x: p.x + 200, y: p.y };
    await page.mouse.move(end.x, end.y);
    await page.mouse.up();
    const [rec] = await waitRecords(page, from0);
    expect(rec.kind).toBe('drag');
    expect(rec.outcome).toBe('moved');
    expect(rec.renders, 'the drag was measured (Perf-HUD on)').not.toBeNull();
    for (const name of ['CanvasSurface', 'CanvasCard', 'PinnwandScreen', 'ViewShell', 'Topbar']) expect(renders(rec, name), `${name} while dragging`).toBe(0);
    expect(renders(rec, 'CanvasDragLock'), 'counter case in the same window: the key lock renders once at the lift').toBeGreaterThan(0);
    expect(rec.endRenders!.CanvasCard ?? 0, 'counter case at the drop: the moved card renders').toBeGreaterThan(0);
    // the drop: the last pointer position (with the jump), snapped – never the place before the jump
    const raw = { x: before.x + (end.x - start.x) / zoom, y: before.y + (end.y - start.y) / zoom };
    await expect.poll(async () => (await storedCard(page, note.id))!.x).not.toBe(before.x);
    const after = (await storedCard(page, note.id))!;
    expect(Math.abs(after.x - raw.x), `x ${after.x} vs raw ${raw.x.toFixed(1)}`).toBeLessThanOrEqual(8);
    expect(Math.abs(after.y - raw.y), `y ${after.y} vs raw ${raw.y.toFixed(1)}`).toBeLessThanOrEqual(8);
    expect(after.x - (before.x + (p.x - start.x) / zoom), 'not the place before the last move').toBeGreaterThan(150);
    expect(after.z > before.z, 'dragging lifts the card to the front').toBe(true);
    // the card lands where the store has it
    await expect.poll(async () => Math.round((await boxOf(card(page, note.id))).x)).toBeGreaterThan(note.box.x + 150);
    // one Strg+Z: place and z back
    await expect(undoButton(page)).toHaveAccessibleName(/Rückgängig: Karte verschoben/);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await storedCard(page, note.id))!).toMatchObject({ x: before.x, y: before.y, z: before.z });
    await expect.poll(async () => Math.abs((await boxOf(card(page, note.id))).x - note.box.x)).toBeLessThanOrEqual(1);
  });

  test('(d) Esc while lifted: the card springs back to where it was lifted, nothing is written', async ({ page }) => {
    await openCanvas(page, '?hud=1', 12);
    const note = await cardOnScreen(page, 'note');
    const before = (await storedCard(page, note.id))!;
    const undoName = await undoButton(page).getAttribute('aria-label');
    const from = await recordCount(page);
    const start = centre(note.box);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(start.x + i * 6, start.y + i * 5);
      await page.waitForTimeout(16);
    }
    await expect.poll(async () => (await boxOf(card(page, note.id))).x, 'the card follows the pointer').toBeGreaterThan(note.box.x + 60);
    await page.keyboard.press('Escape');
    // back at its place (the lift's scale is gone too), still while the button is held
    await expect.poll(async () => Math.abs((await boxOf(card(page, note.id))).x - note.box.x)).toBeLessThanOrEqual(1);
    await expect.poll(async () => Math.abs((await boxOf(card(page, note.id))).width - note.box.width)).toBeLessThanOrEqual(1);
    await page.mouse.move(start.x + 200, start.y + 100);
    await page.mouse.up();
    const [rec] = await waitRecords(page, from);
    expect(rec.kind).toBe('drag');
    expect(rec.outcome).toBe('cancelled');
    await page.waitForTimeout(300);
    expect(await storedCard(page, note.id)).toMatchObject({ x: before.x, y: before.y, z: before.z });
    expect(Math.abs((await boxOf(card(page, note.id))).x - note.box.x), 'the release after Esc moves nothing').toBeLessThanOrEqual(1);
    expect(await undoButton(page).getAttribute('aria-label'), 'no undo entry').toBe(undoName);
    // Esc and the release in the same moment (no frame between them): still taken back, nothing written
    const from2 = await recordCount(page);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) {
      await page.mouse.move(start.x + i * 12, start.y + i * 4);
      await page.waitForTimeout(16);
    }
    await page.keyboard.press('Escape');
    await page.mouse.up();
    const [rec2] = await waitRecords(page, from2);
    expect(rec2.outcome).toBe('cancelled');
    await page.waitForTimeout(400);
    expect(await storedCard(page, note.id)).toMatchObject({ x: before.x, y: before.y, z: before.z });
    expect(Math.abs((await boxOf(card(page, note.id))).x - note.box.x)).toBeLessThanOrEqual(1);
  });
});

// ── (e) touch at 820: a swipe on a card pans, holding lifts, two fingers zoom ──

async function touch(cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', points: Point[]): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, i) => ({ x: p.x, y: p.y, id: i + 1 })) });
}

test.describe('r12c/p17b: Touch bei 820 (iPad hoch) @ipad', { tag: ['@ipad', '@pinnwand'] }, () => {
  test('(e) a swipe that starts on a card moves the view; the card keeps its world place and is not lifted', async ({ page }) => {
    await openCanvas(page, '', 12);
    const note = await cardOnScreen(page, 'note');
    const before = (await storedCard(page, note.id))!;
    const c0 = await camera(page);
    const from = await recordCount(page);
    const start = centre(note.box);
    const cdp = await page.context().newCDPSession(page);
    try {
      await touch(cdp, 'touchStart', [start]);
      // the first move is past the slop at once (well before 250 ms): the card's hold fails, the surface's pan takes over
      for (let i = 1; i <= 12; i++) {
        await touch(cdp, 'touchMove', [{ x: start.x + i * 20, y: start.y + i * 5 }]);
        await page.waitForTimeout(16);
      }
      await touch(cdp, 'touchEnd', []);
    } finally {
      await cdp.detach();
    }
    const recs = await waitRecords(page, from);
    expect(recs.map((r) => r.kind)).toEqual(['pan']);
    const c1 = await camera(page);
    expect(Math.abs((c0.x - c1.x) * c1.zoom - 240), 'the view moved with the finger (x)').toBeLessThanOrEqual(2);
    expect(Math.abs((c0.y - c1.y) * c1.zoom - 60), 'the view moved with the finger (y)').toBeLessThanOrEqual(2);
    await page.waitForTimeout(200);
    expect(await storedCard(page, note.id), 'the card keeps its world place').toMatchObject({ x: before.x, y: before.y, z: before.z });
    const b = await boxOf(card(page, note.id));
    expect(Math.abs(b.x - (note.box.x + 240)), 'drawn under the finger').toBeLessThanOrEqual(2);
    expect(Math.abs(b.width - note.box.width), 'not lifted').toBeLessThanOrEqual(1);
  });

  test('(e) holding 250 ms lifts the card, it follows the finger and lands; the view stays', async ({ page }) => {
    await openCanvas(page, '', 12);
    const note = await cardOnScreen(page, 'note');
    const before = (await storedCard(page, note.id))!;
    const c0 = await camera(page);
    const from = await recordCount(page);
    const start = centre(note.box);
    const cdp = await page.context().newCDPSession(page);
    try {
      await touch(cdp, 'touchStart', [start]);
      // longer than the hold (GESTURE.holdMs 250, a timer in the app – real time, not an event's time stamp)
      await page.waitForTimeout(450);
      for (let i = 1; i <= 15; i++) {
        await touch(cdp, 'touchMove', [{ x: start.x + i * 10, y: start.y + i * 6 }]);
        await page.waitForTimeout(16);
      }
      await touch(cdp, 'touchEnd', []);
    } finally {
      await cdp.detach();
    }
    const [rec] = await waitRecords(page, from);
    expect(rec.kind).toBe('drag');
    expect(rec.outcome).toBe('moved');
    const c1 = await camera(page);
    expect(c1, 'the view stays').toEqual(c0);
    await expect.poll(async () => (await storedCard(page, note.id))!.x).not.toBe(before.x);
    const after = (await storedCard(page, note.id))!;
    expect(Math.abs(after.x - (before.x + 150 / c0.zoom))).toBeLessThanOrEqual(8);
    expect(Math.abs(after.y - (before.y + 90 / c0.zoom))).toBeLessThanOrEqual(8);
  });

  test('(e) two fingers zoom about their focal point', async ({ page }) => {
    await openCanvas(page, '', 12);
    const s = await surfaceBox(page);
    const c0 = await camera(page);
    const f = { x: s.x + s.width / 2, y: s.y + s.height / 2 };
    const world = { x: c0.x + (f.x - s.x) / c0.zoom, y: c0.y + (f.y - s.y) / c0.zoom };
    const from = await recordCount(page);
    const cdp = await page.context().newCDPSession(page);
    try {
      await touch(cdp, 'touchStart', [
        { x: f.x - 60, y: f.y },
        { x: f.x + 60, y: f.y },
      ]);
      for (let i = 1; i <= 12; i++) {
        await touch(cdp, 'touchMove', [
          { x: f.x - 60 - i * 5, y: f.y },
          { x: f.x + 60 + i * 5, y: f.y },
        ]);
        await page.waitForTimeout(16);
      }
      await touch(cdp, 'touchEnd', []);
    } finally {
      await cdp.detach();
    }
    const recs = await waitRecords(page, from);
    expect(recs.some((r) => r.kind === 'pinch'), `records ${recs.map((r) => r.kind).join(', ')}`).toBe(true);
    const c1 = await camera(page);
    expect(c1.zoom / c0.zoom, 'spread from 120 to 240 px: twice the zoom (clamped at 4)').toBeCloseTo(Math.min(2, 4 / c0.zoom), 1);
    const back = { x: s.x + (world.x - c1.x) * c1.zoom, y: s.y + (world.y - c1.y) * c1.zoom };
    expect(Math.abs(back.x - f.x), 'the focal point stays (x)').toBeLessThanOrEqual(2);
    expect(Math.abs(back.y - f.y), 'the focal point stays (y)').toBeLessThanOrEqual(2);
  });
});

// ── Rest of 17b: ordering, choosing, editing, menus, keys, list (requirements 1b to 8, acceptance 9) ──

const NOTE = (n: number) => `canvas-allgemein~doc~note-0${n}`;
const DOC = (n: number) => `canvas-allgemein~doc~lib-${n}`;
const overlay = (page: Page): Locator => page.locator('[data-overlay="details"][data-overlaystate="open"]');
const ui = (page: Page) => page.evaluate(() => (window as unknown as { __appCanvas: CanvasHook }).__appCanvas.ui()!);
const rectOf = async (page: Page, id: string) => (await page.evaluate(() => (window as unknown as { __appCanvas: CanvasHook }).__appCanvas.rects())).find((r) => r.id === id)!;
const menuItem = (page: Page, name: string | RegExp): Locator => page.getByRole('menuitem', { name });

/** Bedien-Durchgang (requirement 9): counts the clicks or taps of a task; one line per task goes to the log and the evidence. */
function clickCounter(label: string) {
  let n = 0;
  return {
    add: (k = 1) => {
      n += k;
    },
    done: () => console.log(`Bedien-Durchgang ${label}: ${n}`),
  };
}

async function noteColour(page: Page, docId: string): Promise<string | undefined> {
  return page.evaluate(
    (id) =>
      new Promise<string | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('documents', 'readonly').objectStore('documents').get(id);
          get.onsuccess = () => {
            resolve((get.result as { colorKey?: string } | undefined)?.colorKey);
            db.close();
          };
          get.onerror = () => reject(get.error);
        };
      }),
    docId,
  );
}

async function noteText(page: Page, docId: string): Promise<string> {
  return page.evaluate(
    (id) =>
      new Promise<string>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('documents', 'readonly').objectStore('documents').get(id);
          get.onsuccess = () => {
            resolve((get.result as { markdown?: string } | undefined)?.markdown ?? '');
            db.close();
          };
          get.onerror = () => reject(get.error);
        };
      }),
    docId,
  );
}

/**
 * (a) a chosen card in the middle keeps its place within 1 px when the details open; (d) a card at the panel's edge is freed 24 px
 * beside them. r13-u3 (U-E4, Robin N061 V349): a click chooses without the details – they open with I (or „⋯ › Details“).
 * r13-g7 (G7-E2, Robin N083 V389 „element seitenmenü … bitte rechts“, N095 V408): the panel stands on the right since G7 – (d)
 * mirrored: note 6 at the right edge, its right edge 24 px left of the panel (before: note 1 at the left edge, 24 px right of it).
 */
async function detailsKeepPlace(page: Page): Promise<void> {
  await openCanvas(page, '', 12);
  const mid = card(page, NOTE(4));
  const before = await boxOf(mid);
  await mid.click({ position: { x: 20, y: 20 } });
  await expect(mid).toHaveAttribute('data-chosen', '1');
  await page.waitForTimeout(400);
  await expect(overlay(page), 'r13-u3: the click alone opens no panel').toHaveCount(0);
  await page.keyboard.press('i');
  await expect(overlay(page)).toBeVisible();
  await page.waitForTimeout(700);
  const after = await boxOf(mid);
  expect(Math.abs(after.x - before.x), '(a) x').toBeLessThanOrEqual(1);
  expect(Math.abs(after.y - before.y), '(a) y').toBeLessThanOrEqual(1);
  // (d) the last note lies under the overlay's place: I opens the panel over it and the camera frees it
  await page.keyboard.press('Escape');
  await expect(overlay(page)).toHaveCount(0);
  const right = card(page, NOTE(6));
  const rb = await boxOf(right);
  const vw = page.viewportSize()!.width;
  await page.mouse.click(rb.x + 30, rb.y + 20);
  await expect(right).toHaveAttribute('data-chosen', '1');
  await page.keyboard.press('i');
  // the panel glides in from the right: its place once it stands
  await expect.poll(async () => Math.round((await boxOf(overlay(page))).x + (await boxOf(overlay(page))).width)).toBe(vw);
  const panel = await boxOf(overlay(page));
  expect(rb.x + rb.width - panel.x, '(d) more than half of note 6 lay under the panel').toBeGreaterThan(rb.width / 2);
  await expect.poll(async () => Math.abs((await boxOf(right)).x + (await boxOf(right)).width - (panel.x - 24)), { message: '(d) 24 px left of the panel', timeout: 3000 }).toBeLessThanOrEqual(1);
}

test.describe('r12c/p17b: Ansehen und Ordnen mit der Maus (1440) @desktop', { tag: ['@desktop', '@pinnwand'] }, () => {
  test('a double click on free space puts a note under the pointer in writing; typed, dragged, it keeps its place after a reload', async ({ page }) => {
    await openCanvas(page, '', 12);
    const s = await surfaceBox(page);
    const c0 = await camera(page);
    const at = { x: s.x + 640, y: s.y + 640 };
    const tally = clickCounter('1440 Notiz anlegen');
    const mouse = await timedMouse(page);
    await mouse.click(at.x, at.y, 0);
    await mouse.click(at.x, at.y, 120, 2);
    await mouse.detach();
    tally.add(2);
    await expect.poll(async () => (await ui(page)).editing?.kind).toBe('note');
    const id = (await ui(page)).editing!.id;
    await expect(page.locator(`${SCENE} [data-cardediting]`).getByRole('textbox', { name: 'Dokument' })).toBeFocused();
    // (c) the camera did not move, the note's corner lies at the pointer (its place on the 8-px grid) ± 1 px
    expect(await camera(page)).toEqual(c0);
    const r = await rectOf(page, id);
    const world = { x: c0.x + (at.x - s.x) / c0.zoom, y: c0.y + (at.y - s.y) / c0.zoom };
    expect(Math.abs(r.x - Math.round(world.x / 8) * 8)).toBeLessThanOrEqual(1);
    expect(Math.abs(r.y - Math.round(world.y / 8) * 8)).toBeLessThanOrEqual(1);
    const drawn = await boxOf(card(page, id));
    expect(Math.abs(drawn.x - (s.x + (r.x - c0.x) * c0.zoom))).toBeLessThanOrEqual(1);
    await page.keyboard.type('Einkauf für Samstag');
    tally.done();
    await expectFieldValue(page.locator(`${SCENE} [data-cardediting]`).getByRole('textbox', { name: 'Dokument' }), 'Einkauf für Samstag');
    // Esc saves and returns to reading in place (never discards)
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await ui(page)).editing).toBeUndefined();
    const refId = id.split('~')[2];
    await expect.poll(() => noteText(page, refId)).toBe('Einkauf für Samstag');
    // drag it 160 px right
    const b = await boxOf(card(page, id));
    await mouseDrag(page, centre(b), { x: centre(b).x + 160, y: centre(b).y + 40 });
    await expect.poll(async () => (await storedCard(page, id))!.x).toBeGreaterThan(r.x + 100);
    const moved = (await storedCard(page, id))!;
    await page.reload();
    await expect.poll(() => cards(page).count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(13);
    expect(await storedCard(page, id)).toMatchObject({ x: moved.x, y: moved.y });
    // the remembered view (canvasViewStore): the same camera after the reload
    const c1 = await camera(page);
    expect(Math.abs(c1.zoom - c0.zoom)).toBeLessThan(0.001);
  });

  test('(a) the place of a chosen card in the middle stays within 1 px when the details open (I); (d) a card at the right edge is freed beside them', async ({ page }) => {
    await detailsKeepPlace(page);
  });

  // r13-g7: the panel opens on the right since G7 – the note at the right edge (before: note 1 at the left edge)
  test('(b) a double click on a note at the right edge (where the panel opens) writes it in place', async ({ page }) => {
    await openCanvas(page, '', 12);
    const right = await boxOf(card(page, NOTE(6)));
    const mouse = await timedMouse(page);
    await mouse.click(right.x + 40, right.y + 30, 0);
    await mouse.click(right.x + 40, right.y + 30, 120, 2);
    await mouse.detach();
    await expect.poll(async () => (await ui(page)).editing).toEqual({ id: NOTE(6), kind: 'note' });
    await expect(page.locator(`${SCENE} [data-canvascard="${NOTE(6)}"] [data-cardediting]`).getByRole('textbox', { name: 'Dokument' })).toBeFocused();
  });

  test('an item card is a Kasterl: a click puts the caret into its title in the card; the new title shows on the board', async ({ page }) => {
    await openCanvas(page, '', 12);
    const item = cards(page).filter({ has: page.locator('[data-cardtitle]') }).first();
    const id = (await item.getAttribute('data-canvascard'))!;
    await item.click({ position: { x: 60, y: 12 } });
    const field = page.locator(`${SCENE} [data-cardtitlefield]`);
    await expect(field).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type(' (Pinnwand)');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await ui(page)).editing).toBeUndefined();
    // r13-u3 (U-E4): the click opened no panel; I opens the details with the new title
    await expect(overlay(page)).toHaveCount(0);
    await page.keyboard.press('i');
    await expect(overlay(page)).toContainText('(Pinnwand)');
    const itemId = id.split('~')[2];
    await page.goto(`/?item=${itemId}`);
    await expect(page.locator(`[data-tabscene="active"] [data-itemid="${itemId}"]`).first()).toContainText('(Pinnwand)');
  });

  test('width by the grip, snapping to a neighbour, a marquee chooses several that move together; one undo each', async ({ page }) => {
    await openCanvas(page, '', 12);
    // width: choose the note, drag its right band (the pill on it) 80 screen px from its middle (r14-pw, E27, L-78: the band of
    // before GK4 again; überholt: r13-gk4's corner grip)
    const id = NOTE(3);
    const b = await boxOf(card(page, id));
    const w0 = (await storedCard(page, id))!.width;
    const zoom = (await camera(page)).zoom;
    await page.mouse.click(b.x + b.width / 2, b.y + Math.min(14, b.height / 2));
    await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
    await expect(page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-grippill="width"]`)).toBeVisible();
    const grip = page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-grip="width"]`);
    await expect(grip).toBeVisible();
    const g = await boxOf(grip);
    await mouseDrag(page, centre(g), { x: centre(g).x + 80, y: centre(g).y });
    await expect.poll(async () => (await storedCard(page, id))!.width).toBe(Math.round((w0 + 80 / zoom) / 8) * 8);
    await expect(undoButton(page)).toHaveAccessibleName(/Rückgängig: .*größe/i);
    // snapping: note 5 dragged so its left edge comes within 3 px of note 4's right edge + 16 (the gap) – it lands exactly there
    const n4 = (await storedCard(page, NOTE(4)))!;
    const n5b = await boxOf(card(page, NOTE(5)));
    const n5 = (await storedCard(page, NOTE(5)))!;
    const wantX = n4.x + n4.width + 16;
    const dx = (wantX - n5.x) * zoom + 3;
    await mouseDrag(page, centre(n5b), { x: centre(n5b).x + dx, y: centre(n5b).y + 30 });
    await expect.poll(async () => (await storedCard(page, NOTE(5)))!.x).toBe(wantX);
    // marquee on free space around notes 1 to 3 (top row), then drag one of them: all three move by the same delta
    const s = await surfaceBox(page);
    const r1 = await boxOf(card(page, NOTE(1)));
    const from = { x: r1.x - 12, y: s.y + 12 };
    const r3 = await boxOf(card(page, NOTE(3)));
    await mouseDrag(page, from, { x: r3.x + 20, y: r1.y + 60 });
    await expect.poll(async () => (await ui(page)).selected.length).toBe(3);
    const before = await Promise.all([1, 2, 3].map(async (n) => (await storedCard(page, NOTE(n)))!));
    const nb = await boxOf(card(page, NOTE(2)));
    await mouseDrag(page, centre(nb), { x: centre(nb).x + 120, y: centre(nb).y + 200 });
    await expect.poll(async () => (await storedCard(page, NOTE(2)))!.y).toBeGreaterThan(before[1].y + 100);
    const after = await Promise.all([1, 2, 3].map(async (n) => (await storedCard(page, NOTE(n)))!));
    const d = { x: after[1].x - before[1].x, y: after[1].y - before[1].y };
    for (const i of [0, 2]) expect({ x: after[i].x - before[i].x, y: after[i].y - before[i].y }, `note ${i + 1} moved with`).toEqual(d);
    // one Strg+Z puts all three back
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await storedCard(page, NOTE(1)))!.y).toBe(before[0].y);
    expect((await storedCard(page, NOTE(3)))!).toMatchObject({ x: before[2].x, y: before[2].y });
  });

  test('a click without movement writes no undo entry; the zoom menu fits everything; the context menu has the card rows', async ({ page }) => {
    await openCanvas(page, '', 12);
    const name = await undoButton(page).getAttribute('aria-label');
    const b = await boxOf(card(page, NOTE(4)));
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(400);
    expect(await undoButton(page).getAttribute('aria-label'), 'a click is no entry').toBe(name);
    // zoom in by keys, then „Einpassen“ from the zoom chip
    await page.mouse.click(b.x + b.width / 2, b.y + b.height + 160);
    const c0 = await camera(page);
    await page.keyboard.press('+');
    await expect.poll(async () => (await camera(page)).zoom).toBeGreaterThan(c0.zoom + 0.05);
    await page.locator(`${SCENE} [data-canvaszoom]`).click();
    await menuItem(page, /Einpassen/).click();
    await expect.poll(async () => Math.abs((await camera(page)).zoom - c0.zoom)).toBeLessThan(0.002);
    // right click on a document: the card menu
    const d = await boxOf(card(page, DOC(2)));
    await page.mouse.click(d.x + 40, d.y + 40, { button: 'right' });
    for (const row of ['Bearbeiten', 'Duplizieren', 'Nach vorn', 'Nach hinten', 'Einklappen', 'Ganz zeigen', 'In Markdown öffnen', 'Von der Pinnwand entfernen', 'Dokument löschen …']) await expect(menuItem(page, row)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menuItem(page, 'Duplizieren')).toHaveCount(0);
  });

  test('P17B-B5: the dot grid in the web – a repeated background from 60 %, below it opacity 0', async ({ page }) => {
    await openCanvas(page, '', 12);
    const grid = page.locator(`${SCENE} [data-canvasgrid]`);
    const look = () =>
      grid.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { image: cs.backgroundImage, size: cs.backgroundSize, opacity: Number(cs.opacity) };
      });
    expect((await camera(page)).zoom, 'the fitted seed lies above 60 %').toBeGreaterThanOrEqual(0.6);
    await expect.poll(async () => (await look()).image, { message: 'the dots from the first render on' }).toMatch(/radial-gradient/);
    expect(await look()).toMatchObject({ size: '24px 24px', opacity: 1 });
    // 50 % from the zoom chip: the grid fades out (opacity 0 below 55 %)
    await page.locator(`${SCENE} [data-canvaszoom]`).click();
    await menuItem(page, '50 %').click();
    await expect.poll(async () => (await camera(page)).zoom).toBeCloseTo(0.5, 3);
    await expect.poll(async () => (await look()).opacity).toBe(0);
    // 100 %: the dots again (the layer was drawn anew for the larger area)
    await page.locator(`${SCENE} [data-canvaszoom]`).click();
    await menuItem(page, '100 %').click();
    await expect.poll(async () => (await camera(page)).zoom).toBeCloseTo(1, 3);
    await expect.poll(async () => (await look()).opacity).toBe(1);
    expect((await look()).image).toMatch(/radial-gradient/);
  });

  test('Strg+D duplicates, Strg+C/V pastes a copy, a pasted text becomes a note', async ({ page }) => {
    await openCanvas(page, '', 12);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await card(page, NOTE(4)).click({ position: { x: 30, y: 20 } });
    await expect.poll(async () => (await ui(page)).selected).toEqual([NOTE(4)]);
    await page.keyboard.press('Control+d');
    await expect.poll(() => cards(page).count(), { message: 'Strg+D: a new note card (whether Chrome passes Strg+D on is checked here)' }).toBe(13);
    // copy the chosen copy and paste it at the pointer: one more note
    await page.keyboard.press('Control+c');
    const s = await surfaceBox(page);
    await page.mouse.move(s.x + 300, s.y + 620);
    await page.keyboard.press('Control+v');
    await expect.poll(() => cards(page).count()).toBe(14);
    // a text from elsewhere: a new note with it
    await page.evaluate(() => navigator.clipboard.writeText('Von woanders kopiert'));
    await page.mouse.move(s.x + 700, s.y + 640);
    await page.keyboard.press('Control+v');
    await expect.poll(() => cards(page).count()).toBe(15);
    await expect(cards(page).filter({ hasText: 'Von woanders kopiert' })).toHaveCount(1);
  });

  test('keys only: Tab chooses a card, the arrows move it, Entf takes it off, Strg+Z brings it back', async ({ page }) => {
    await openCanvas(page, '', 12);
    // into the surface from the topbar's last control
    await page.locator(`${SCENE} [data-canvas]`).focus();
    await page.keyboard.press('Tab');
    await expect.poll(async () => (await ui(page)).selected.length).toBe(1);
    const first = (await ui(page)).selected[0];
    expect(first, 'reading order: the top left card first').toBe(NOTE(1));
    // r12fs/fs10 (Anf. 4): the notes stand in one row at the top – the second card in reading order is note 2 (was note 3 of
    // the zigzag)
    await page.keyboard.press('Tab');
    await expect.poll(async () => (await ui(page)).selected).toEqual([NOTE(2)]);
    await expect(page.locator(`${SCENE} [data-canvaslive]`)).toHaveText(/ausgewählt, 2 von 12/);
    const before = (await storedCard(page, NOTE(2)))!;
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowDown');
    await expect.poll(async () => (await storedCard(page, NOTE(2)))!).toMatchObject({ x: before.x + 8, y: before.y + 64 });
    await page.keyboard.press('Delete');
    await expect.poll(() => storedCard(page, NOTE(2))).toBeUndefined();
    await expect(page.getByRole('alert').filter({ hasText: 'Karte entfernt · Notiz bleibt unter „Markdown“' })).toBeVisible();
    await page.keyboard.press('Control+z');
    await expect.poll(() => storedCard(page, NOTE(2))).toBeDefined();
    // Esc lets go of the choice, a second Esc hands the focus to the topbar
    await page.locator(`${SCENE} [data-canvas]`).focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await ui(page)).selected).toEqual([]);
    await page.keyboard.press('Escape');
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[role="toolbar"]'))).toBe(true);
  });

  test('a note card and the panel at once: written in the card, ticked in the panel – no conflict copy, no foreign-device toast', async ({ page }) => {
    await openCanvas(page, '', 12);
    const s = await surfaceBox(page);
    const mouse = await timedMouse(page);
    await mouse.click(s.x + 760, s.y + 640, 0);
    await mouse.click(s.x + 760, s.y + 640, 120, 2);
    await mouse.detach();
    await expect.poll(async () => (await ui(page)).editing?.kind).toBe('note');
    const id = (await ui(page)).editing!.id;
    await expect(page.locator(`${SCENE} [data-cardediting]`).getByRole('textbox', { name: 'Dokument' })).toBeFocused();
    await page.keyboard.type('- [ ] Brot');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Milch');
    const refId = id.split('~')[2];
    await expect.poll(() => noteText(page, refId), { timeout: 5000 }).toContain('Milch');
    // r13-u3 (U-E4): the panel only on request – Esc reads, I opens the details, a double click writes in the card again
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await ui(page)).editing).toBeUndefined();
    await page.keyboard.press('i');
    await expect(overlay(page)).toBeVisible();
    await page.waitForTimeout(500);
    const nb = await boxOf(card(page, id));
    const again = await timedMouse(page);
    // r13-gk4 (SPEZ §6.3, R13-GK4-B2): the chosen note's „⋯“ stands in its top-right corner – the double click in the middle of the
    // first line (überholt: 24 px from the right edge)
    await again.click(nb.x + nb.width / 2, nb.y + 14, 0);
    await again.click(nb.x + nb.width / 2, nb.y + 14, 120, 2);
    await again.detach();
    await expect(page.locator(`${SCENE} [data-cardediting]`).getByRole('textbox', { name: 'Dokument' })).toBeFocused();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' und Käse');
    await expect.poll(() => noteText(page, refId), { timeout: 5000 }).toContain('Käse');
    // the panel reads the same note along; tick its first task there while the card still writes
    const box = overlay(page).getByRole('checkbox').first();
    await expect(box).toBeVisible();
    await box.click();
    await expect.poll(() => noteText(page, refId)).toMatch(/\[x\] Brot/i);
    expect(await noteText(page, refId)).not.toContain('Konfliktkopie');
    await expect(page.getByRole('alert').filter({ hasText: /anderen Gerät/ })).toHaveCount(0);
  });

  test('the empty pinboard says how to begin; a card whose target is gone is a placeholder with „Entfernen“', async ({ page }) => {
    await openCanvas(page, '', 12);
    // a new empty pinboard from the pinboard chip
    await page.locator(`${SCENE} [data-canvaschip]`).click();
    await menuItem(page, 'Neue Pinnwand …').click();
    await page.getByRole('dialog').getByRole('textbox').fill('Leer');
    await page.getByRole('dialog').getByText('Anlegen', { exact: true }).click();
    await expect(page.locator(`${SCENE} [data-canvasempty]`)).toBeVisible();
    await expect(page.locator(`${SCENE} [data-canvasempty]`)).toContainText('Doppelklick oder N legt eine Notiz an');
    // r14-kg2 (ME17): the plus is a sign before „Notiz“; the button keeps its name „+ Notiz“
    await page.locator(`${SCENE} [data-canvasempty]`).getByRole('button', { name: '+ Notiz' }).click();
    await expect.poll(() => cards(page).count()).toBe(1);
    await expect(page.locator(`${SCENE} [data-canvasempty]`)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    await expect(page.locator(`${SCENE} [data-canvasempty]`)).toBeVisible();
    // back to „Allgemein“; a document removed behind the store's back (as a sync would): its card stays, as a placeholder
    await page.locator(`${SCENE} [data-canvaschip]`).click();
    await page.getByRole('menuitemradio', { name: 'Allgemein' }).click();
    await expect.poll(() => cards(page).count()).toBe(12);
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const req = indexedDB.open('boardy');
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction(['documents', 'document_meta'], 'readwrite');
            tx.objectStore('documents').delete('lib-2');
            tx.objectStore('document_meta').delete('lib-2');
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
          req.onerror = () => reject(req.error);
        }),
    );
    await page.reload();
    await expect.poll(() => cards(page).count(), { timeout: 60_000 }).toBe(12);
    const placeholder = page.locator(`${SCENE} [data-canvascard="${DOC(2)}"] [data-cardorphan]`);
    await expect(placeholder).toContainText('Ziel gelöscht');
    // r13-gk2 (N187, SPEZ §3.2): the row stands in the pinboard's menu „Ansicht ▾“ (before: in the pinboards' list)
    await pinnwandMenue(page, 'Ansicht');
    await expect(menuItem(page, '1 Karte ohne Ziel · Alle entfernen')).toBeVisible();
    await page.keyboard.press('Escape');
    // „Entfernen“ lies beside the card's gesture area (CanvasCardControls, P17C-B1)
    await page.locator(`${SCENE} [data-cardcontrols="${DOC(2)}"]`).getByRole('button', { name: 'Karte ohne Ziel entfernen' }).click();
    await expect.poll(() => cards(page).count()).toBe(11);
  });

  // r13-gk3 (SPEZ N187 §3.2): „Als Liste zeigen“ is a switch of the menu „Ansicht“ (before the bar's button „Liste“)
  test('„Liste“: the cards by place, chosen and opened by keys', async ({ page }) => {
    await openCanvas(page, '', 12);
    await ansichtMenue(page, 'Als Liste zeigen');
    await page.keyboard.press('Escape');
    const rows = page.locator(`${SCENE} [data-canvasrow]`);
    await expect(rows).toHaveCount(12);
    expect(await rows.first().getAttribute('data-canvasrow')).toBe(NOTE(1));
    await rows.first().click();
    await expect(overlay(page)).toBeVisible();
    // the list by place: note 2 follows note 1 in the row (r12fs/fs10 Anf. 4)
    await page.keyboard.press('ArrowDown');
    await expect.poll(async () => (await ui(page)).selected).toEqual([NOTE(2)]);
    await ansichtMenue(page, 'Als Liste zeigen');
    await page.keyboard.press('Escape');
    await expect(rows).toHaveCount(0);
    await expect.poll(() => cards(page).count()).toBe(12);
  });
});

// P17B-B6: (a) and (d) also at 1366 × 768 (requirement 9) – the viewport of the project desktop overridden here
test.describe('r12c/p17b: Details bei 1366 × 768 (Maus) @desktop', { tag: ['@desktop', '@pinnwand'] }, () => {
  test.use({ viewport: { width: 1366, height: 768 } });
  test('(a) the place of a chosen card stays within 1 px when the details open (I); (d) a card at the right edge is freed beside them (1366)', async ({ page }) => {
    await detailsKeepPlace(page);
  });
});

/** A touch tap (CDP) at `p`. */
async function tap(page: Page, p: Point): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await touch(cdp, 'touchStart', [p]);
    await touch(cdp, 'touchEnd', []);
  } finally {
    await cdp.detach();
  }
}
/** Holds 450 ms at `from`, then moves to `to` (with `second`: a second finger beside, mid-way) and lifts. */
async function hold(page: Page, from: Point, to: Point, opts: { second?: Point } = {}): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await touch(cdp, 'touchStart', [from]);
    await page.waitForTimeout(450);
    for (let i = 1; i <= 8; i++) {
      await touch(cdp, 'touchMove', [{ x: from.x + ((to.x - from.x) * i) / 16, y: from.y + ((to.y - from.y) * i) / 16 }]);
      await page.waitForTimeout(16);
    }
    if (opts.second) {
      const mid = { x: from.x + (to.x - from.x) / 2, y: from.y + (to.y - from.y) / 2 };
      await touch(cdp, 'touchMove', [mid, opts.second]);
      for (let i = 1; i <= 8; i++) {
        await touch(cdp, 'touchMove', [mid, { x: opts.second.x + i * 10, y: opts.second.y }]);
        await page.waitForTimeout(16);
      }
    } else {
      for (let i = 9; i <= 16; i++) {
        await touch(cdp, 'touchMove', [{ x: from.x + ((to.x - from.x) * i) / 16, y: from.y + ((to.y - from.y) * i) / 16 }]);
        await page.waitForTimeout(16);
      }
    }
    await touch(cdp, 'touchEnd', []);
  } finally {
    await cdp.detach();
  }
}

test.describe('r12c/p17b: Pinnwand am Touch (820) @ipad', { tag: ['@ipad', '@pinnwand'] }, () => {
  test('a tap chooses: grips without the panel (r13-u3), no route; the width by the grip; a double tap writes a note in place', async ({ page }) => {
    await openCanvas(page, '', 12);
    const tally = clickCounter('820 Notiz anlegen');
    // r12fs/fs10 (Anf. 5): at the start view (80 %) notes 1–3 stand whole – note 3 (a tap opens no panel since r13-u3)
    const b = await boxOf(card(page, NOTE(3)));
    await tap(page, { x: b.x + 30, y: b.y + 20 });
    // r13-u3 (U-E4): the tap chooses without the panel
    await expect(card(page, NOTE(3))).toHaveAttribute('data-chosen', '1');
    await page.waitForTimeout(400);
    await expect(overlay(page)).toHaveCount(0);
    expect(page.url()).not.toMatch(/\/doc\//);
    // r14-pw (E27, L-78): the right pill again (überholt: r13-gk4's corner grip)
    const grip = page.locator(`${SCENE} [data-cardcontrols="${NOTE(3)}"] [data-grippill="width"]`);
    await expect(grip).toBeVisible();
    const w0 = (await storedCard(page, NOTE(3)))!.width;
    const g = await boxOf(grip);
    await touchDrag(page, centre(g), { x: centre(g).x + 60, y: centre(g).y });
    await expect.poll(async () => (await storedCard(page, NOTE(3)))!.width).toBeGreaterThan(w0);
    // a double tap on free space: a new note, written in place
    const s = await surfaceBox(page);
    await tap(page, { x: s.x + 600, y: s.y + 900 });
    await page.waitForTimeout(60);
    await tap(page, { x: s.x + 600, y: s.y + 900 });
    tally.add(2);
    await expect.poll(async () => (await ui(page)).editing?.kind).toBe('note');
    tally.done();
  });

  test('„Auswählen“: three cards by taps move together; a second finger during a lift cancels it (also beside the card)', async ({ page }) => {
    await openCanvas(page, '', 12);
    // r12fs/fs10 (Anf. 5): this case is laid out for every card in view – the start view (80 %) would put the cards on the right
    // off screen
    await fitCanvas(page);
    const tally = clickCounter('820 drei Karten ordnen');
    // r13-gk2 (N187, SPEZ §6.1): the tool „Auswählen“ of the surface is the plain one (chosen at rest) – the mode in which every
    // tap adds a card is the row „Mehrere auswählen“ of the menu „Ansicht“ (one tap more than the bar's button before); a bar
    // above the tools shows it and ends it („Fertig“)
    await expect(pinnwandWerkzeug(page, 'Auswählen')).toHaveAttribute('aria-pressed', 'true');
    expect((await ui(page)).selectMode, 'the plain tool is no mode').toBe(false);
    await page.locator(`${SCENE} [role="toolbar"][aria-label="Kopfzeile"] [data-viewmenu]`).tap();
    await menuItem(page, 'Mehrere auswählen').tap();
    tally.add(2);
    await expect.poll(async () => (await ui(page)).selectMode, 'the mode „Mehrere auswählen“ is on').toBe(true);
    await expect(page.locator(`${SCENE} [data-canvasisland="mode"]`)).toContainText('Mehrere auswählen');
    for (const n of [1, 3, 5]) {
      const b = await boxOf(card(page, NOTE(n)));
      await tap(page, { x: b.x + 20, y: b.y + 15 });
      tally.add();
    }
    await expect.poll(async () => (await ui(page)).selected.length).toBe(3);
    const before = await Promise.all([1, 3, 5].map(async (n) => (await storedCard(page, NOTE(n)))!));
    const b3 = await boxOf(card(page, NOTE(3)));
    // in the card's body: a one-line note is 48 high since r12fs/fs10 (22 px at the fit) – its lower edge is the chosen card's
    // height grip
    const y3 = b3.y + Math.min(20, b3.height / 2);
    await hold(page, { x: b3.x + 30, y: y3 }, { x: b3.x + 30, y: y3 + 200 });
    tally.add();
    await expect.poll(async () => (await storedCard(page, NOTE(3)))!.y).toBeGreaterThan(before[1].y + 100);
    const after = await Promise.all([1, 3, 5].map(async (n) => (await storedCard(page, NOTE(n)))!));
    for (const i of [0, 2]) expect(after[i].y - before[i].y, 'moved together').toBe(after[1].y - before[1].y);
    await page.locator(`${SCENE} [data-canvasisland="mode"]`).getByRole('button', { name: 'Fertig', exact: true }).tap();
    tally.add();
    await expect.poll(async () => (await ui(page)).selectMode, 'the mode is off again').toBe(false);
    tally.done();
    // P17B-B1: a second finger beside the lifted card: the lift is cancelled, nothing is written, the fingers pinch
    const n6 = (await storedCard(page, NOTE(6)))!;
    const b6 = await boxOf(card(page, NOTE(6)));
    const from = await recordCount(page);
    await hold(page, { x: b6.x + 30, y: b6.y + 20 }, { x: b6.x + 30, y: b6.y + 200 }, { second: { x: b6.x - 150, y: b6.y + 300 } });
    await page.waitForTimeout(600);
    expect(await storedCard(page, NOTE(6)), 'nothing written').toMatchObject({ x: n6.x, y: n6.y });
    const recs = await recordsSince(page, from);
    expect(recs.find((r) => r.kind === 'drag')?.outcome, `records ${JSON.stringify(recs.map((r) => [r.kind, r.outcome]))}`).toBe('cancelled');
  });

  test('a card off by its „⋯“, one dropped on the delete zone, both undone; colour and collapse by „⋯“', async ({ page }) => {
    await openCanvas(page, '', 12);
    const tally = clickCounter('820 eine entfernen');
    // r12fs/fs10 (Anf. 5): note 3 – whole at the start view, its „⋯“ above its top-right corner on screen
    const b = await boxOf(card(page, NOTE(3)));
    await tap(page, { x: b.x + 30, y: b.y + 20 });
    const menuButton = page.locator(`${SCENE} [data-cardmenu="${NOTE(3)}"]`).getByRole('button');
    await expect(menuButton).toBeVisible();
    // the panel has opened (its first 300 ms count a press beside it as the rest of the opening tap)
    await page.waitForTimeout(400);
    await menuButton.tap();
    await menuItem(page, 'Von der Pinnwand entfernen').tap();
    tally.add(3);
    tally.done();
    await expect.poll(() => storedCard(page, NOTE(3))).toBeUndefined();
    const undo = clickCounter('820 Rückgängig');
    await undoButton(page).tap();
    undo.add();
    undo.done();
    await expect.poll(() => storedCard(page, NOTE(3))).toBeDefined();
    // drop another one (fully on screen: the undo may have brought the first into view) on the delete zone at the bottom
    const s = await surfaceBox(page);
    const other = await cardOnScreen(page, 'note', 8);
    const b2 = other.box;
    await hold(page, { x: b2.x + 30, y: b2.y + 20 }, { x: s.x + s.width / 2, y: s.y + s.height - 52 });
    await expect.poll(() => storedCard(page, other.id)).toBeUndefined();
    await expect(page.getByRole('alert').filter({ hasText: 'Karte entfernt · Notiz bleibt unter „Markdown“' })).toBeVisible();
    // past the ghost-click window of the drop's release (ghostClickShield, 700 ms)
    await page.waitForTimeout(750);
    await undoButton(page).tap();
    await expect.poll(() => storedCard(page, other.id)).toBeDefined();
    // colour and collapse through „⋯“ (a note fully on screen)
    const third = await cardOnScreen(page, 'note', 8);
    await tap(page, { x: third.box.x + 30, y: third.box.y + 20 });
    await page.waitForTimeout(400);
    await page.locator(`${SCENE} [data-cardmenu="${third.id}"]`).getByRole('button').tap();
    await menuItem(page, 'Einklappen').tap();
    await expect.poll(async () => (await storedCard(page, third.id))!).toMatchObject({ collapsed: true } as Partial<StoredCard>);
    await page.waitForTimeout(400);
    await page.locator(`${SCENE} [data-cardmenu="${third.id}"]`).getByRole('button').tap();
    await menuItem(page, 'Farbe').tap();
    // the eight tones are a choice of a group (menuitemradio)
    await page.getByRole('menuitemradio', { name: 'Grün' }).tap();
    await expect.poll(() => noteColour(page, third.id.split('~')[2])).toBe('green');
  });
});

test.describe('r12c/p17b: Pinnwand am Handy (390) @mobile', { tag: ['@mobile', '@pinnwand'] }, () => {
  test('Bedien-Durchgang 390: a note by „+“, three cards arranged by holds, one dropped on the delete zone, undone', async ({ page }) => {
    // r12fs/fs10 (Anf. 5): the phone starts at 100 % with one note whole; three notes on its screen need a view zoomed out to
    // 45 % (the preview level, where the user pinched to) – opened as the remembered view
    await openCanvasAt(page, { x: 48 - 16 / 0.45, y: 48 - 16 / 0.45, zoom: 0.45 }, 9);
    const s = await surfaceBox(page);
    // Notiz anlegen (P17B-B8): one tap puts a new note in the middle and opens it as a route in writing with the caret in the
    // text – type at once; „Zurück“. r13-gk2 (N187, SPEZ §6.1, R5-E7): the tool „Notiz“ of the pinboard's toolbar replaces the
    // phone's floating „+“ (the old button „Notiz anlegen“ is gone)
    const note = clickCounter('390 Notiz anlegen');
    await expect(page.locator(SCENE).getByRole('button', { name: 'Notiz anlegen', exact: true })).toHaveCount(0);
    const plus = pinnwandWerkzeug(page, '+ Notiz');
    expect((await boxOf(plus)).width, '„Notiz“ ≥ 44 px').toBeGreaterThanOrEqual(44);
    expect((await boxOf(plus)).height, '„Notiz“ ≥ 44 px').toBeGreaterThanOrEqual(44);
    await plus.tap();
    note.add();
    await expect(page).toHaveURL(/\/doc\/[^?]+\?card=/);
    const made = decodeURIComponent(new URL(page.url()).searchParams.get('card')!);
    const area = page.getByRole('textbox', { name: 'Dokument' });
    await expect(area).toBeVisible();
    await expect(area, 'the caret in the text').toBeFocused();
    // the card is not written in place under the route (one editor, the route's)
    await expect(page.locator(`${SCENE} [data-cardediting]`)).toHaveCount(0);
    await page.keyboard.type('Vom Handy');
    await page.getByRole('button', { name: 'Zurück' }).tap();
    note.add();
    note.done();
    await expect.poll(() => noteText(page, made.split('~')[2])).toContain('Vom Handy');
    await expect.poll(async () => (await storedCards(page)).length).toBe(13);
    // drei Karten ordnen: three notes fully on screen, each held and moved 40 px down
    await page.waitForTimeout(750);
    const three = await cards(page).evaluateAll(
      (els, a) =>
        els
          .filter((el) => (el as HTMLElement).dataset.cardkind === 'note' && (el as HTMLElement).dataset.canvascard !== a.made)
          .map((el) => ({ id: (el as HTMLElement).dataset.canvascard!, r: el.getBoundingClientRect() }))
          .filter(({ r }) => r.left > a.s.x + 8 && r.top > a.s.y + 8 && r.right < a.s.x + a.s.width - 8 && r.bottom < a.s.y + a.s.height - 120)
          .filter(({ id, r }) => {
            const at = document.elementFromPoint(r.left + 20, r.top + 15);
            return !!at && !!at.closest(`[data-canvascard="${id}"]`);
          })
          .slice(0, 3)
          .map(({ id, r }) => ({ id, x: r.left, y: r.top })),
      { s, made },
    );
    expect(three, 'three notes on screen (counter case for the count)').toHaveLength(3);
    const arrange = clickCounter('390 drei Karten ordnen');
    for (const c of three) {
      const before = (await storedCard(page, c.id))!;
      await hold(page, { x: c.x + 20, y: c.y + 15 }, { x: c.x + 20, y: c.y + 55 });
      arrange.add();
      await expect.poll(async () => (await storedCard(page, c.id))!.y).not.toBe(before.y);
      await page.waitForTimeout(750);
    }
    arrange.done();
    // eine entfernen: the first of them held onto the delete zone at the bottom
    const gone = three[0].id;
    const b = await boxOf(card(page, gone));
    const remove = clickCounter('390 eine entfernen');
    await hold(page, { x: b.x + 20, y: b.y + 15 }, { x: s.x + s.width / 2, y: s.y + s.height - 52 });
    remove.add();
    remove.done();
    await expect.poll(() => storedCard(page, gone)).toBeUndefined();
    // Rückgängig: the compact head's undo button
    await page.waitForTimeout(750);
    const undo = clickCounter('390 Rückgängig');
    await undoButton(page).tap();
    undo.add();
    undo.done();
    await expect.poll(() => storedCard(page, gone)).toBeDefined();
  });

  test('pan, a tap opens the route with the card menu, „Liste“; a moved card comes back with the compact undo button', async ({ page }) => {
    // r12fs/fs10 (Anf. 5): the start view at 100 % mounts notes 1–3 and documents 1–2
    await openCanvas(page, '', 5);
    const c0 = await camera(page);
    expect(c0.zoom, 'the phone starts at 100 %').toBe(1);
    const s = await surfaceBox(page);
    // the pan to the right and down (note 1 stays whole on screen for the hold below)
    await touchDrag(page, { x: s.x + 120, y: s.y + s.height - 220 }, { x: s.x + 200, y: s.y + s.height - 120 });
    await expect.poll(async () => (await camera(page)).x).not.toBe(c0.x);
    // a card moved by a hold (one fully on screen: the fitted view at 390 px is small)
    const pick = await cardOnScreen(page, 'note', 8);
    const b = pick.box;
    const before = (await storedCard(page, pick.id))!;
    const cdp = await page.context().newCDPSession(page);
    await touch(cdp, 'touchStart', [{ x: b.x + 20, y: b.y + 15 }]);
    await page.waitForTimeout(450);
    for (let i = 1; i <= 10; i++) {
      await touch(cdp, 'touchMove', [{ x: b.x + 20 + i * 6, y: b.y + 15 + i * 6 }]);
      await page.waitForTimeout(16);
    }
    await touch(cdp, 'touchEnd', []);
    await cdp.detach();
    await expect.poll(async () => (await storedCard(page, pick.id))!.x).not.toBe(before.x);
    await expect(undoButton(page)).toHaveAccessibleName(/Rückgängig: Karte verschoben/);
    await undoButton(page).tap();
    await expect.poll(async () => (await storedCard(page, pick.id))!).toMatchObject({ x: before.x, y: before.y });
    // a tap opens the note's route with the card menu in its head
    const b2 = await boxOf(card(page, pick.id));
    const cdp2 = await page.context().newCDPSession(page);
    await touch(cdp2, 'touchStart', [{ x: b2.x + 20, y: b2.y + 15 }]);
    await touch(cdp2, 'touchEnd', []);
    await cdp2.detach();
    await expect(page).toHaveURL(new RegExp(`/doc/${pick.id.split('~')[2]}\\?card=`));
    await expect(page.getByRole('button', { name: 'Kartenmenü' })).toBeVisible();
    await page.goBack();
    // the phone's bar has room for one action beside Rückgängig: „Liste“ is a row of the pinboard menu there (P17B-B8); r13-gk2:
    // „Dokument“ is a tool of the surface's toolbar (before: the menu's row „Dokument aus Dateien …“)
    await pinnwandWerkzeug(page, '+ Dokument').tap();
    await expect(page.getByPlaceholder('Dokument suchen')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByPlaceholder('Dokument suchen')).toHaveCount(0);
    // r13-gk3 (SPEZ N187 §3.2): „Als Liste zeigen“ is a switch of the menu „Ansicht“ on the phone too (before a row of the
    // pinboards' chip, „Als Fläche zeigen“ to go back)
    const listRow = (await ansichtMenue(page)).getByRole('menuitemcheckbox', { name: 'Als Liste zeigen' });
    await listRow.tap();
    await expect(listRow).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(page.locator(`${SCENE} [data-canvasrow]`)).toHaveCount(12);
    await (await ansichtMenue(page)).getByRole('menuitemcheckbox', { name: 'Als Liste zeigen' }).tap();
    await page.keyboard.press('Escape');
    await expect(page.locator(`${SCENE} [data-canvasrow]`)).toHaveCount(0);
  });
});
