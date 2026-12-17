// Paket r13-ts1 (Auftrag runde13-feinschliff, Paket TS1; N148 V500
// 
// N152 V511):
// - TS1-E1: the details of a card just created open with the first character typed or pasted into its title – on every way of
//   creating from 768 px („+ Aufgabe“, „+ Termin“, a double click on a free cell, N, Umschalt+N, the floating pair at the touch);
//   creating without typing stays calm (N044: closed details stay closed, nothing glides).
// - TS1-E2: the new card is chosen as a click chooses it; focus and caret stay in the card's field during and after the glide, the
//   details' title mirrors every key, no key is lost (typed with 0 and 30 ms per key, ten creations each).
// - TS1-E3: where the overlay covers the new card (768–1327 px, panel on the left – „+ Aufgabe“ and N create in column 1 there) the
//   caret stays in the covered card all the same.
// - TS1-E3a: with the panel on the right and a board wider than the window, the board brings the new card beside the overlay.
// - The first character renders the board no more often than a click that chooses a card and opens the details; every further key
//   renders it not at all (counter case: the details' title renders per key).
// - Ist-Aufnahme: which columns the overlay covers per width (820, 1024, 1180) and side, and where N and Umschalt+N create.
// r14-al1 (E40 (4), E47, E48; L-78 mit N283): the way „freeCell“ is now a press on free space (it chooses the area) and a press on its
// „Aufgabe“ – a double click or tap on free space creates nothing any more; the floating „+“ opens the sheet „Neu“.

import type { Locator, Page, TestInfo } from '@playwright/test';

import { boxOf, expect, gotoReady, installRenderCounter, type Point, readRenderCount, scrimArmed, SEED_COLUMNS, startRenderCount, test } from './fixtures';
import { panelSides } from './leisteSeite';

const SCENE = '[data-tabscene="active"]';
const TEXT = 'Milchreis kochen';
/** The ways of creating with the mouse (Abnahme at 1440: each of them). */
type MouseWay = 'plusTask' | 'plusEvent' | 'freeCell' | 'keyN' | 'keyShiftN';
const MOUSE_WAYS: readonly MouseWay[] = ['plusTask', 'plusEvent', 'freeCell', 'keyN', 'keyShiftN'];
/** The air the board keeps beside a card it brings into view sideways (core/layout/boardScroll REVEAL_SIDE_AIR, one column gap). */
const REVEAL_AIR = 12;

const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-itemid="${id}"]`);
const fieldOf = (page: Page, id: string): Locator => card(page, id).locator('textarea');
/** The details' title while it only shows (the button „Titel ändern: …“) – the mirror of what is typed in the card. */
const detailsTitle = (page: Page): Locator => page.locator('[data-panel="details"] [aria-label^="Titel ändern"]');
const overlay = (page: Page): Locator => page.locator(`${SCENE} [data-overlay="details"]`);

/** Ids of the board's cards now. */
const cardIds = (page: Page): Promise<string[]> => page.locator(`${SCENE} [data-itemid][data-inline="1"]`).evaluateAll((els) => els.map((e) => e.getAttribute('data-itemid') ?? ''));

/** The item whose title field in a card has the focus (null: the focus is elsewhere). */
const focusedFieldItem = (page: Page): Promise<string | null> =>
  page.evaluate(() => {
    const a = document.activeElement;
    return a && a.tagName === 'TEXTAREA' ? (a.closest('[data-itemid]')?.getAttribute('data-itemid') ?? null) : null;
  });

/** The details: open (in-flow hull or overlay) and the item they show. */
const details = (page: Page): Promise<{ open: boolean; item: string | null }> =>
  page.evaluate(() => {
    const hull = document.querySelector('[data-tabscene="active"] [data-side="details"]');
    const ov = document.querySelector('[data-tabscene="active"] [data-overlay="details"]');
    const open = hull?.getAttribute('data-sidestate') === 'open' || ov?.getAttribute('data-overlaystate') === 'open';
    const panel = document.querySelector('[data-tabscene="active"] [data-panel="details"]');
    return { open, item: open ? (panel?.getAttribute('data-detailsitem') ?? null) : null };
  });

/** How much of the details shows: the in-flow hull's width, else the overlay's width (unmounted when closed). */
const panelShown = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const hull = document.querySelector('[data-tabscene="active"] [data-side="details"]');
    const ov = document.querySelector('[data-tabscene="active"] [data-overlay="details"]');
    return Math.round(Math.max(hull ? hull.getBoundingClientRect().width : 0, ov ? ov.getBoundingClientRect().width : 0));
  });

/** The stored title of an item (IndexedDB, what a reload shows). */
function storedTitle(page: Page, id: string): Promise<string | undefined> {
  return page.evaluate(
    (iid) =>
      new Promise<string | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('items', 'readonly').objectStore('items').get(iid);
          get.onsuccess = () => {
            resolve((get.result as { title?: string } | undefined)?.title);
            db.close();
          };
          get.onerror = () => reject(get.error);
        };
      }),
    id,
  );
}

/** The columns' lanes in the window (one per column, in the board's order). */
const laneSpans = (page: Page): Promise<{ left: number; right: number }[]> =>
  page.locator(`${SCENE} [data-boardlane]`).evaluateAll((els) =>
    els
      .map((e) => e.getBoundingClientRect())
      .map((r) => ({ left: r.left, right: r.right }))
      .sort((a, b) => a.left - b.left),
  );

/** The lane (0-based) whose span holds `x`, -1 for none. */
const laneAt = (lanes: { left: number; right: number }[], x: number): number => lanes.findIndex((l) => x >= l.left && x <= l.right);

/** The board's scroll area (the scrolling ancestor of its lanes): offset and extents. */
const scrollArea = (page: Page): Promise<{ left: number; maxLeft: number; scrollWidth: number; clientWidth: number; x: number }> =>
  page.evaluate((scene) => {
    let n = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`)!.parentElement;
    while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
    const el = n!;
    return { left: el.scrollLeft, maxLeft: el.scrollWidth - el.clientWidth, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, x: el.getBoundingClientRect().left };
  }, SCENE);

/** Sets the sideways offset at once, as the scroll bar does (the DOM's `scroll`, never RN-Web's scrollTo). */
async function scrollSideways(page: Page, left: number): Promise<void> {
  await page.evaluate(
    ({ scene, l }) => {
      let n = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`)!.parentElement;
      while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
      n!.scroll({ left: l, behavior: 'instant' as ScrollBehavior });
    },
    { scene: SCENE, l: left },
  );
}

/**
 * Waits until nothing moves any more: the details' hull, the overlay, the board's body and its sideways offset stand still for six
 * frames (the glide of the opening or closing details and a sideways reveal are over) – a condition, no fixed pause.
 * R14-GF5-B2: a glide still to come is no standstill either – an in-flow hull whose state is open but which has no width yet (its
 * width comes one painted frame later – until r14-gl1 in a deferred render with the board's relayout, `useSidePanel` deferWidth),
 * or one closed with width left. Before,
 * six still frames before that render ended the wait, and the frames of `tenTyped` missed the glide that followed (seen when the
 * board had scrolled the new card into view before the first key).
 * r14-gl1 (G-E8 Weg b): the board lays out for the panel only once the hull stands – a board whose layout is for another panel
 * width than its in-flow hull shows (`data-boardpanel` on its root) has its relayout still to come (the hull stands still meanwhile).
 */
async function settled(page: Page): Promise<void> {
  await page.evaluate(
    (scene) =>
      new Promise<void>((resolve, reject) => {
        let last = '';
        let same = 0;
        const t0 = performance.now();
        const step = () => {
          const hull = document.querySelector(`${scene} [data-side="details"]`);
          const ov = document.querySelector(`${scene} [data-overlay="details"]`);
          const lane = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`);
          let n = lane?.parentElement ?? null;
          while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
          const hullW = hull?.getBoundingClientRect().width ?? 0;
          const root = document.querySelector<HTMLElement>(`${scene} [data-boardpanel]`);
          const boardBehind = !!root && !!hull && getComputedStyle(hull).position !== 'absolute' && Math.abs(Number(root.dataset.boardpanel) - hullW) > 0.5;
          const pending = (hull !== null && (hull.getAttribute('data-sidestate') === 'open') === hullW < 1) || boardBehind;
          const sig = [hullW, ov?.getBoundingClientRect().left ?? -1, lane?.getBoundingClientRect().left ?? 0, n?.scrollLeft ?? 0].map((v) => Math.round(v)).join('|');
          same = !pending && sig === last ? same + 1 : 0;
          last = sig;
          if (same >= 6) return resolve();
          if (performance.now() - t0 > 6000) return reject(new Error(`still moving: ${sig}`));
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    SCENE,
  );
}

/** From now on, per frame: how much of the details shows and which card's title field has the focus. */
async function startFrames(page: Page): Promise<void> {
  await page.evaluate((scene) => {
    const w = window as unknown as { __ts1?: { on: boolean; frames: { panel: number; focus: string | null }[] } };
    const rec = { on: true, frames: [] as { panel: number; focus: string | null }[] };
    w.__ts1 = rec;
    const step = () => {
      if (!rec.on) return;
      const hull = document.querySelector(`${scene} [data-side="details"]`);
      const ov = document.querySelector(`${scene} [data-overlay="details"]`);
      const a = document.activeElement;
      rec.frames.push({
        panel: Math.round(Math.max(hull ? hull.getBoundingClientRect().width : 0, ov ? ov.getBoundingClientRect().width : 0)),
        focus: a && a.tagName === 'TEXTAREA' ? (a.closest('[data-itemid]')?.getAttribute('data-itemid') ?? 'TEXTAREA') : (a?.tagName ?? null),
      });
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, SCENE);
}

async function stopFrames(page: Page): Promise<{ panel: number; focus: string | null }[]> {
  return page.evaluate(() => {
    const rec = (window as unknown as { __ts1: { on: boolean; frames: { panel: number; focus: string | null }[] } }).__ts1;
    rec.on = false;
    return rec.frames;
  });
}

/** Ends a running title edit (Esc) and closes the details (Esc), then waits until nothing glides any more. */
async function closeAll(page: Page): Promise<void> {
  for (let i = 0; i < 4; i++) {
    if ((await focusedFieldItem(page)) !== null || (await details(page)).open) await page.keyboard.press('Escape');
    else break;
  }
  await expect.poll(() => details(page), { message: 'the details are closed' }).toEqual({ open: false, item: null });
  await expect.poll(() => panelShown(page), { message: 'nothing of the details shows' }).toBe(0);
  await settled(page);
}

/**
 * A button of a cell's field („Aufgabe“, „Termin“) fully in view, in lane `lane` if given; the wheel brings more up. By its kind's
 * mark – since r14-al1 (R14-AL1-B3, L-78 with N283) the names carry column and week.
 */
async function addButton(page: Page, name: 'Aufgabe anlegen' | 'Termin anlegen', lane?: number): Promise<Locator> {
  const buttons = page.locator(`${SCENE} [data-addkind="${name === 'Aufgabe anlegen' ? 'task' : 'event'}"]`);
  for (let i = 0; i < 14; i++) {
    const lanes = await laneSpans(page);
    const index = await buttons.evaluateAll(
      (els, args) => {
        for (let k = 0; k < els.length; k++) {
          const r = els[k].getBoundingClientRect();
          if (r.width === 0 || r.top < 170 || r.bottom > innerHeight - 110 || r.left < 0 || r.right > innerWidth) continue;
          const cx = r.left + r.width / 2;
          if (args.span && !(cx >= args.span.left && cx <= args.span.right)) continue;
          const at = document.elementFromPoint(cx, r.top + r.height / 2);
          if (at && els[k].contains(at)) return k;
        }
        return -1;
      },
      { span: lane === undefined ? null : lanes[lane] },
    );
    if (index >= 0) return buttons.nth(index);
    const v = page.viewportSize()!;
    await page.mouse.move(v.width / 2, v.height / 2);
    await page.mouse.wheel(0, i < 7 ? 260 : -520);
    await settled(page);
  }
  throw new Error(`no „${name}“ in view${lane === undefined ? '' : ` in lane ${lane}`}`);
}

/** A point of a cell's free background (no card, checkbox or button there), in lane `lane` if given; the wheel brings more up. */
async function freeCellPoint(page: Page, lane?: number): Promise<Point> {
  for (let i = 0; i < 14; i++) {
    const lanes = await laneSpans(page);
    const p = await page.locator(`${SCENE} [data-addkind="task"]`).evaluateAll(
      (els, args) => {
        for (const e of els) {
          const r = e.getBoundingClientRect();
          if (r.width === 0 || r.top < 190 || r.bottom > innerHeight - 90 || r.left < 0 || r.right > innerWidth) continue;
          const x = r.left + r.width / 2;
          if (args.span && !(x >= args.span.left && x <= args.span.right)) continue;
          for (const dy of [-14, -20, -30]) {
            const y = r.top + dy;
            const at = document.elementFromPoint(x, y);
            if (at && at.closest('[data-boardcell]') && !at.closest('[data-itemid], [data-checkfor], [role="button"], [data-panel], [data-createfab]')) return { x, y };
          }
        }
        return null;
      },
      { span: lane === undefined ? null : lanes[lane] },
    );
    if (p) return p;
    const v = page.viewportSize()!;
    await page.mouse.move(v.width / 2, v.height / 2);
    await page.mouse.wheel(0, i < 7 ? 260 : -520);
    await settled(page);
  }
  throw new Error(`no free cell point in view${lane === undefined ? '' : ` in lane ${lane}`}`);
}

/** The rim (bottom padding near the left edge) of a card fully in view that is not done – a click there chooses it. */
async function cardRimInView(page: Page): Promise<Point> {
  const p = await page.locator(`${SCENE} [data-itemid][data-inline="1"]`).evaluateAll((els) => {
    for (const e of els) {
      const r = e.getBoundingClientRect();
      if (r.top < 200 || r.bottom > innerHeight - 120 || r.left < 0 || r.right > innerWidth || /, erledigt/.test(e.getAttribute('aria-label') ?? '')) continue;
      const at = document.elementFromPoint(r.left + 10, r.bottom - 4);
      if (at && e.contains(at)) return { x: r.left + 10, y: r.bottom - 4 };
    }
    return null;
  });
  expect(p, 'a card in view').not.toBeNull();
  return p!;
}

/** One tap of a finger (Playwright's touchscreen). */
async function tapOn(page: Page, target: Locator): Promise<void> {
  const b = await boxOf(target);
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
}

/**
 * At the touch the floating „+“ and the key N open the sheet „Neu“ (r14-al1, E48; until then the pair's column choice, r13-g12) – the
 * key N not where a chosen card gives the cell: then the new card writes at once. Picks column `column` and „Aufgabe“ in an open sheet.
 */
async function pickInChoice(page: Page, before: Set<string>, column: string): Promise<void> {
  const sheet = page.getByRole('dialog', { name: 'Neu', exact: true });
  await expect
    .poll(async () => ((await sheet.count()) > 0 ? 'choice' : (await focusedFieldItem(page)) !== null && !before.has((await focusedFieldItem(page))!) ? 'card' : ''), { message: 'the sheet opens or a card writes' })
    .not.toBe('');
  if ((await sheet.count()) === 0) return;
  await scrimArmed(page);
  await tapOn(page, sheet.getByRole('button', { name: column, exact: true }));
  await tapOn(page, sheet.getByRole('button', { name: new RegExp(`^Aufgabe in ${column.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}, KW \\d+ anlegen$`) }));
}

/**
 * r14-al1 (E40 (4), E47; L-78 – until then a double click or double tap on free space created a task): a press on the free point
 * chooses its cell's area, a press on that area's „Aufgabe“ creates.
 */
async function chooseThenCreate(page: Page, at: Point, touch: boolean): Promise<void> {
  if (touch) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  const key = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-addcell]')?.getAttribute('data-addcell') ?? '', at);
  expect(key, 'the point lies in a cell').not.toBe('');
  const cell = key.split('/').slice(0, 2).join('/');
  await expect.poll(() => page.locator(`${SCENE} [data-arearing^="${cell}"]`).evaluateAll((els) => els.some((e) => Number(getComputedStyle(e).opacity) > 0.99)), { message: 'the area is chosen' }).toBe(true);
  const task = page.locator(`${SCENE} [data-addcell="${cell}"]:not([data-boardcell]) [data-addkind="task"]`);
  if (touch) await tapOn(page, task);
  else await task.click();
}

/** A way of creating at the touch (ipad) or with the mouse in a given lane (tablet). */
type Way = MouseWay | 'fab' | 'touchKeyN' | 'freeCellTouch';

/**
 * Creates a card on `way` (in lane `lane` where the way picks a cell) and returns its id once its title field has the focus. A running
 * title edit ends first by Esc where the way is a key or a press on free space (a key would type into it; the free press ends it).
 */
async function create(page: Page, way: Way, lane?: number): Promise<string> {
  const before = new Set(await cardIds(page));
  if (way !== 'plusTask' && way !== 'plusEvent' && (await focusedFieldItem(page)) !== null) {
    await page.keyboard.press('Escape');
    await expect.poll(() => focusedFieldItem(page)).toBeNull();
  }
  switch (way) {
    case 'plusTask':
      await (await addButton(page, 'Aufgabe anlegen', lane)).click();
      break;
    case 'plusEvent':
      await (await addButton(page, 'Termin anlegen', lane)).click();
      break;
    case 'freeCell':
      await chooseThenCreate(page, await freeCellPoint(page, lane), false);
      break;
    case 'freeCellTouch':
      await chooseThenCreate(page, await freeCellPoint(page, lane), true);
      break;
    case 'keyN':
      await page.keyboard.press('n');
      break;
    case 'keyShiftN':
      await page.keyboard.press('Shift+N');
      break;
    case 'fab':
      await tapOn(page, page.locator(`${SCENE} [data-createfab="task"] [role="button"]`));
      await pickInChoice(page, before, SEED_COLUMNS[0]);
      break;
    case 'touchKeyN':
      await page.keyboard.press('n');
      await pickInChoice(page, before, SEED_COLUMNS[0]);
      break;
  }
  let id: string | null = null;
  await expect
    .poll(
      async () => {
        const f = await focusedFieldItem(page);
        id = f !== null && !before.has(f) ? f : null;
        return id;
      },
      { message: `${way}: a new card's title writes` },
    )
    .not.toBeNull();
  return id!;
}

/**
 * Ten creations on `ways` (in turn), each typed with `delay` ms per key: during and after the glide the focus stays in the new
 * card's field (every frame), the details show the new item and mirror the text before Enter, Enter saves exactly that text.
 */
async function tenTyped(page: Page, ways: readonly Way[], delay: number, lane?: number, picture?: (id: string) => Promise<void>): Promise<void> {
  let ok = 0;
  for (let i = 0; i < 10; i++) {
    const way = ways[i % ways.length];
    await closeAll(page);
    const id = await create(page, way, lane);
    await startFrames(page);
    await page.keyboard.type(TEXT, { delay });
    await expect.poll(() => details(page), { message: `${way} #${i + 1}: the details show the new item` }).toEqual({ open: true, item: id });
    await expect(detailsTitle(page), `${way} #${i + 1}: the details mirror the text before Enter`).toHaveText(TEXT);
    await settled(page);
    const frames = await stopFrames(page);
    const away = frames.filter((f) => f.focus !== id);
    expect(away, `${way} #${i + 1}: the focus stays in the card's field in every frame (${frames.length} frames)`).toEqual([]);
    expect(frames.some((f) => f.panel > 0), `${way} #${i + 1}: the details glided in`).toBe(true);
    await expect(fieldOf(page, id), `${way} #${i + 1}: no key lost`).toHaveValue(TEXT);
    if (i === 0 && picture) await picture(id);
    await page.keyboard.press('Enter');
    await expect(card(page, id)).toHaveAttribute('aria-label', new RegExp(`^${TEXT},`));
    await expect.poll(() => storedTitle(page, id), { message: `${way} #${i + 1}: saved` }).toBe(TEXT);
    ok += 1;
  }
  expect(ok, '10 of 10 creations').toBe(10);
}

/**
 * Calm while creating (N044): on every way, three creations without typing – nothing of the details glides in any frame, they
 * stay closed, the address names no item; then the first character opens them for the new card and the caret stays in it.
 */
async function calmThenFirstKey(page: Page, ways: readonly Way[], lane?: number): Promise<void> {
  for (const way of ways) {
    await closeAll(page);
    await startFrames(page);
    let id = '';
    for (let k = 0; k < 3; k++) id = await create(page, way, lane);
    await settled(page);
    const calm = await stopFrames(page);
    expect(Math.max(...calm.map((f) => f.panel)), `${way}: nothing of the details glides while creating three times`).toBe(0);
    expect((await details(page)).open, `${way}: the details stay closed`).toBe(false);
    await expect(page).not.toHaveURL(/item=/);
    await page.keyboard.type('M');
    await expect.poll(() => details(page), { message: `${way}: the first character opens the details for the new card` }).toEqual({ open: true, item: id });
    expect(await focusedFieldItem(page), `${way}: the caret stays in the card`).toBe(id);
    await expect(page).toHaveURL(new RegExp(`\\?item=${id}$`));
    await expect(detailsTitle(page)).toHaveText('M');
  }
}

/** A cut-out of the window as a picture of the result (the Nachweis takes it from the attachments). */
async function attachPicture(page: Page, info: TestInfo, name: string, clip: { x: number; y: number; width: number; height: number }): Promise<void> {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, clip });
  await info.attach(name, { path, contentType: 'image/png' });
}

test.describe('titel-seitenansicht: mouse 1440, panel on the left (in flow)', { tag: ['@desktop', '@board', '@details'] }, () => {
  test.beforeEach(async ({ page }) => {
    await gotoReady(page, '/');
  });

  test('creating three times without typing keeps the closed details closed on every way; the first character opens them for the new card, the caret stays in it', async ({ page }) => {
    await calmThenFirstKey(page, MOUSE_WAYS);
  });

  test('keys that change no text open nothing: arrows, Pos1, Umschalt and Enter without text keep the details closed; Esc before the first character as before', async ({ page }) => {
    const id = await create(page, 'plusTask');
    for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Shift']) await page.keyboard.press(key);
    await settled(page);
    expect((await details(page)).open, 'navigation keys open nothing').toBe(false);
    expect(await focusedFieldItem(page)).toBe(id);
    await page.keyboard.press('Enter');
    await expect.poll(() => focusedFieldItem(page)).toBeNull();
    await settled(page);
    expect((await details(page)).open, 'Enter without text opens nothing').toBe(false);
    expect(await storedTitle(page, id)).toBe('Neue Aufgabe');
    const id2 = await create(page, 'plusTask');
    await page.keyboard.press('Escape');
    await expect.poll(() => focusedFieldItem(page)).toBeNull();
    await settled(page);
    expect((await details(page)).open, 'Esc before the first character opens nothing').toBe(false);
    expect(await storedTitle(page, id2)).toBe('Neue Aufgabe');
  });

  test('a paste is a first input too: the details open, the caret stays in the card', async ({ page }) => {
    const id = await create(page, 'keyN');
    await page.keyboard.insertText(TEXT);
    await expect.poll(() => details(page)).toEqual({ open: true, item: id });
    expect(await focusedFieldItem(page)).toBe(id);
    await expect(detailsTitle(page)).toHaveText(TEXT);
  });

  // R13-TS1-V1: ten of ten per way and per pace (before: ten in turn over the five ways, two per way)
  for (const delay of [0, 30]) {
    for (const way of MOUSE_WAYS) {
      test(`${way}: ten creations typed at ${delay} ms per key – the focus stays in the card's field during and after the glide, the details mirror the text, Enter saves exactly it`, async ({ page }) => {
        test.setTimeout(150_000);
        await tenTyped(page, [way], delay);
      });
    }
  }

  test('render probe: the first character renders the board no more often than a click that chooses a card and opens the details; every further key renders it not at all', async ({ page }) => {
    await installRenderCounter(page, ['Board', 'LiveTitleField']);
    await gotoReady(page, '/');
    // counter case: a click on a card (its rim) chooses it and opens the details
    const target = await page.locator(`${SCENE} [data-itemid][data-inline="1"]`).evaluateAll((els) => {
      for (const e of els) {
        const r = e.getBoundingClientRect();
        if (r.top > 220 && r.bottom < innerHeight - 160 && r.left > 0 && r.right < innerWidth && !/, erledigt/.test(e.getAttribute('aria-label') ?? '')) return { x: r.left + 10, y: r.bottom - 4 };
      }
      return null;
    });
    expect(target, 'a card in view').not.toBeNull();
    await startRenderCount(page);
    await page.mouse.click(target!.x, target!.y);
    await expect.poll(() => details(page)).toMatchObject({ open: true });
    await settled(page);
    const click = (await readRenderCount(page)).Board;
    expect(click, 'counter case: the click renders the board').toBeGreaterThan(0);
    await closeAll(page);
    const id = await create(page, 'plusTask');
    await settled(page);
    await startRenderCount(page);
    await page.keyboard.type('M');
    await expect.poll(() => details(page)).toEqual({ open: true, item: id });
    await settled(page);
    const first = await readRenderCount(page);
    console.log(`Board renders: click ${click}, first character ${first.Board}`);
    expect(first.Board, 'the first character renders the board no more often than the click').toBeLessThanOrEqual(click);
    await startRenderCount(page);
    await page.keyboard.type('ilch', { delay: 40 });
    await expect(detailsTitle(page)).toHaveText('Milch');
    await settled(page);
    const more = await readRenderCount(page);
    expect(more.LiveTitleField, 'counter case: the details’ title renders per key').toBeGreaterThanOrEqual(4);
    expect(more.Board, 'every further key: no render of the board').toBe(0);
    expect(await focusedFieldItem(page)).toBe(id);
  });

  // GP1 (Gebrauchsprobe 1.1-GL, GP-01 „Ich schreibe dort, wo ich tippe, ohne Umweg“): the probe's way – „Aufgabe“ in the second
  // column, then typing. Before, the first character pushed the board aside and the card slid 459 → 843 → 747 in mid-word.
  test('GP1: a new card in the second column stays where it is while its title is written – the details lie over the board; after Enter the board makes room and the card stands in its cell beside them', async ({ page }) => {
    const id = await create(page, 'plusTask', 1);
    await settled(page);
    const x0 = (await boxOf(card(page, id))).x;
    await startCardFrames(page, id);
    await page.keyboard.type(TEXT, { delay: 30 });
    await expect.poll(() => details(page), { message: 'the first character opened the details for the new card' }).toEqual({ open: true, item: id });
    await settled(page);
    const xs = await stopCardFrames(page);
    expect(xs.length, 'frames recorded').toBeGreaterThan(10);
    expect(Math.max(...xs.map((x) => Math.abs(x - x0))), `the card stands still while its title is written (${xs.length} frames from x ${Math.round(x0)})`).toBeLessThanOrEqual(1);
    expect(await panelShown(page), 'the details stand open').toBeGreaterThan(300);
    expect(await hullOverBoard(page), 'the hull lies over the board, the board keeps its width').toBe(true);
    expect(await focusedFieldItem(page), 'the caret stays in the card').toBe(id);
    await expect(fieldOf(page, id)).toHaveValue(TEXT);
    // Enter ends the writing: the board makes room beside the details, the card stands in its cell, clear of them
    await page.keyboard.press('Enter');
    await expect.poll(() => storedTitle(page, id), { message: 'saved' }).toBe(TEXT);
    await expect.poll(() => hullOverBoard(page), { message: 'after Enter the hull stands in the flow beside the board' }).toBe(false);
    await settled(page);
    const hullRight = await page.evaluate((scene) => document.querySelector(`${scene} [data-side="details"]`)!.getBoundingClientRect().right, SCENE);
    const b = await boxOf(card(page, id));
    expect(b.x, 'the card beside the details, not under them').toBeGreaterThanOrEqual(hullRight);
    expect(laneAt(await laneSpans(page), b.x + b.width / 2), 'the card in its column (the second)').toBe(1);
    expect((await details(page)).item).toBe(id);
  });

  test('GP1: with the details open for another card the board stays beside them – a new card in the second column does not move while its title is written', async ({ page }) => {
    const rim = await cardRimInView(page);
    await page.mouse.click(rim.x, rim.y);
    await expect.poll(() => details(page)).toMatchObject({ open: true });
    await settled(page);
    const id = await create(page, 'plusTask', 1);
    await settled(page);
    const x0 = (await boxOf(card(page, id))).x;
    await startCardFrames(page, id);
    await page.keyboard.type(TEXT, { delay: 30 });
    await expect.poll(() => details(page)).toEqual({ open: true, item: id });
    await settled(page);
    const xs = await stopCardFrames(page);
    expect(Math.max(...xs.map((x) => Math.abs(x - x0))), 'the card stands still').toBeLessThanOrEqual(1);
    expect(await hullOverBoard(page), 'the hull stays in the flow beside the board').toBe(false);
  });

  test('GP1: a new card in the first column (the details would cover it) – the board makes room at the first character as before, the card is written beside the details', async ({ page }) => {
    const id = await create(page, 'plusTask', 0);
    await settled(page);
    await page.keyboard.type('M');
    await expect.poll(() => details(page)).toEqual({ open: true, item: id });
    await settled(page);
    expect(await hullOverBoard(page), 'the hull in the flow').toBe(false);
    const hullRight = await page.evaluate((scene) => document.querySelector(`${scene} [data-side="details"]`)!.getBoundingClientRect().right, SCENE);
    expect((await boxOf(card(page, id))).x, 'the card beside the details').toBeGreaterThanOrEqual(hullRight);
    expect(await focusedFieldItem(page), 'the caret stays in the card').toBe(id);
  });
});

/** GP1: from now on, per frame, the left edge of card `id` (window px). */
async function startCardFrames(page: Page, id: string): Promise<void> {
  await page.evaluate(
    ({ scene, iid }) => {
      const w = window as unknown as { __gp1?: { on: boolean; xs: number[] } };
      const rec = { on: true, xs: [] as number[] };
      w.__gp1 = rec;
      const step = () => {
        if (!rec.on) return;
        const el = document.querySelector(`${scene} [data-itemid="${iid}"]`);
        if (el) rec.xs.push(el.getBoundingClientRect().left);
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    },
    { scene: SCENE, iid: id },
  );
}

async function stopCardFrames(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const rec = (window as unknown as { __gp1: { on: boolean; xs: number[] } }).__gp1;
    rec.on = false;
    return rec.xs;
  });
}

/** GP1: the in-flow hull lies over the board (absolute) and the board lays out for no panel (`data-boardpanel` 0). */
const hullOverBoard = (page: Page): Promise<boolean> =>
  page.evaluate((scene) => {
    const hull = document.querySelector<HTMLElement>(`${scene} [data-side="details"]`);
    const root = document.querySelector<HTMLElement>(`${scene} [data-boardpanel]`);
    return !!hull && !!root && getComputedStyle(hull).position === 'absolute' && Number(root.dataset.boardpanel) === 0;
  }, SCENE);

// r14-sl1 (E19, L-78): from 768 px the board's details stand beside it – überholt: the overlay over column 1 (768–1327 px)
test.describe('titel-seitenansicht: 768–1327 px, panel on the left (default), beside the board', { tag: ['@tablet', '@ipad', '@board', '@details'] }, () => {
  test.beforeEach(async ({ page }) => {
    await gotoReady(page, '/');
  });

  /** The ways into column 1 here: the floating pair and N at the touch (iPad), „+ Aufgabe“ in column 1 and N with the mouse. */
  const firstColumnWays = (page: Page): readonly Way[] => (test.info().project.name === 'ipad' ? ['fab', 'touchKeyN'] : ['plusTask', 'keyN']);

  // R13-TS1-V1: calm at the overlay's widths too (1024 tablet, 820 iPad) – the same check as at 1440, in column 1 under the overlay
  test('creating three times without typing keeps the closed overlay closed on every way into column 1; the first character opens it, the caret stays in the covered card', async ({ page }) => {
    test.setTimeout(120_000);
    await calmThenFirstKey(page, firstColumnWays(page), 0);
  });

  // R13-TS1-V1: ten of ten per way and per pace (before: ten in turn over the two ways)
  for (const delay of [0, 30]) {
    for (const nth of [0, 1]) {
      test(`column 1 beside the details, way ${nth + 1} of 2: ten creations typed at ${delay} ms per key – the first character opens the details, the caret stays in the card, the details mirror every key, Enter saves the text (TS1-E3)`, async ({ page }, info) => {
        test.setTimeout(150_000);
        const picture = async (id: string) => {
          // r14-sl1 (E19 „Keine Leiste über dem Board“, L-78): the details stand beside the board from 768 px – no overlay; the new
          // card of column 1 lies beside them, whole in view (überholt: „the overlay lies over column 1, the card under it“)
          await expect(overlay(page)).toHaveCount(0);
          const side = await boxOf(page.locator(`${SCENE} [data-side="details"]`));
          expect(side.x, 'the details stand at the left edge').toBeLessThan(1);
          const k = await boxOf(card(page, id));
          expect(k.x, 'the new card lies beside the details').toBeGreaterThanOrEqual(side.x + side.width - 1);
          expect(laneAt(await laneSpans(page), k.x + k.width / 2), 'in column 1').toBe(0);
          if (delay === 0 && nth === 0) {
            // the details' head with the mirrored title and the card beside it
            const v = page.viewportSize()!;
            const top = Math.max(0, side.y);
            await attachPicture(page, info, `ts1-e3-${v.width}-spalte1-leiste-links`, { x: 0, y: top, width: Math.min(v.width, side.width + 260), height: Math.min(360, v.height - top) });
          }
        };
        await tenTyped(page, [firstColumnWays(page)[nth]], delay, 0, picture);
      });
    }
  }

  test('a card in the last column in view (a double press on a free cell there) opens the details beside the board with the first character as at 1440; the caret stays in it', async ({ page }) => {
    const lanes = await laneSpans(page);
    // r14-sl1 (L-78): the last column wholly in view – at 820 the board scrolls sideways (the columns of r14-ks), the last one lies
    // beyond the edge; beside the details every column is beside them (überholt: „right of the overlay's edge“)
    const width = page.viewportSize()!.width;
    const last = lanes.reduce((n, l, i) => (l.right <= width ? i : n), 0);
    const id = await create(page, test.info().project.name === 'ipad' ? 'freeCellTouch' : 'freeCell', last);
    await startFrames(page);
    await page.keyboard.type(TEXT);
    await expect.poll(() => details(page)).toEqual({ open: true, item: id });
    await settled(page);
    const frames = await stopFrames(page);
    expect(frames.filter((f) => f.focus !== id), 'the focus stays in the card in every frame').toEqual([]);
    // r14-sl1 (E19, L-78): the details beside the board, no overlay (überholt: „the card lies beside the overlay“)
    await expect(overlay(page)).toHaveCount(0);
    const side = await boxOf(page.locator(`${SCENE} [data-side="details"]`));
    const k = await boxOf(card(page, id));
    expect(k.x, 'the card lies beside the details').toBeGreaterThanOrEqual(side.x + side.width - 1);
    await expect(detailsTitle(page)).toHaveText(TEXT);
    await page.keyboard.press('Enter');
    await expect.poll(() => storedTitle(page, id)).toBe(TEXT);
  });
});

test.describe('titel-seitenansicht: panel on the right, a board wider than the window (TS1-E3a)', { tag: ['@tablet', '@board', '@details', '@spalten'] }, () => {
  test.beforeEach(async ({ page }) => {
    await panelSides(page, { board: 'right' });
  });

  test('a new card in the last column: the first character opens the details beside the board and the board brings the card whole beside them; the caret stays in the card; closed, the board eases back to its end', async ({ page }, info) => {
    await gotoReady(page, '/?seed=42&cols=6&perCell=1');
    const area = await scrollArea(page);
    expect(area.scrollWidth, 'the board is wider than the window').toBeGreaterThan(area.clientWidth);
    await scrollSideways(page, area.maxLeft);
    await settled(page);
    const lanes = await laneSpans(page);
    const last = lanes.length - 1;
    const id = await create(page, 'plusTask', last);
    await startFrames(page);
    await page.keyboard.type('M');
    await expect.poll(() => details(page)).toEqual({ open: true, item: id });
    await settled(page);
    const frames = await stopFrames(page);
    expect(frames.filter((f) => f.focus !== id), 'the focus stays in the card in every frame').toEqual([]);
    // r14-sl1 (E19, L-78): the details stand beside the board (überholt: the overlay over its right part)
    await expect(overlay(page)).toHaveCount(0);
    const ov = await boxOf(page.locator(`${SCENE} [data-side="details"]`));
    const k = await boxOf(card(page, id));
    const now = await laneSpans(page);
    expect(laneAt(now, k.x + k.width / 2), 'still the last column').toBe(last);
    // whole beside the details, with one gap of air (± 1 px): the smallest sideways scroll that shows it
    expect(k.x + k.width, 'the card ends left of the details').toBeLessThanOrEqual(ov.x + 1);
    expect(k.x + k.width + REVEAL_AIR, 'one gap of air beside the details (± 1 px)').toBeGreaterThanOrEqual(ov.x - 1);
    expect(k.x, 'right of the frozen KW pane').toBeGreaterThanOrEqual(area.x + 88 - 1);
    expect(await focusedFieldItem(page), 'the caret stays in the card').toBe(id);
    await attachPicture(page, info, 'ts1-e3a-1024-letzte-spalte-leiste-rechts', { x: Math.max(0, k.x - 240), y: Math.max(0, k.y - 120), width: Math.min(1024 - Math.max(0, k.x - 240), 640), height: 360 });
    await page.keyboard.type('ilchreis');
    await expect(detailsTitle(page)).toHaveText('Milchreis');
    await page.keyboard.press('Enter');
    await expect.poll(() => storedTitle(page, id)).toBe('Milchreis');
    // closed: the room beside the overlay goes, the board eases back to its true end
    await closeAll(page);
    const after = await scrollArea(page);
    expect(after.scrollWidth, 'the room is gone again').toBe(area.scrollWidth);
    expect(after.left, 'at the board’s end').toBe(after.maxLeft);
  });

  test('R13-TS1-B2: the window widens while the details are open (in flow at 1440) – the room beside the overlay goes at once, not only on closing', async ({ page }) => {
    await gotoReady(page, '/?seed=42&cols=6&perCell=1');
    const area = await scrollArea(page);
    await scrollSideways(page, area.maxLeft);
    await settled(page);
    const lanes = await laneSpans(page);
    const last = lanes.length - 1;
    // the board's own room after its last lane (its padding), measured at its end before
    const endRoom = (a: { scrollWidth: number; left: number; x: number }, laneRight: number) => a.scrollWidth - (laneRight - a.x + a.left);
    const base = endRoom(area, lanes[last].right);
    const id = await create(page, 'plusTask', last);
    await page.keyboard.type('M');
    await expect.poll(() => details(page)).toEqual({ open: true, item: id });
    await settled(page);
    expect((await scrollArea(page)).scrollWidth, 'the room beside the overlay').toBeGreaterThan(area.scrollWidth);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(() => details(page), { message: 'the details stay open' }).toEqual({ open: true, item: id });
    await settled(page);
    const wide = await scrollArea(page);
    const now = await laneSpans(page);
    // before the fix about 320 px stayed empty after the last column until the details closed
    expect(endRoom(wide, now[now.length - 1].right), `no room after the last column (${base} px before)`).toBeLessThanOrEqual(base + 1);
    expect(await focusedFieldItem(page), 'the caret stays in the card').toBe(id);
  });

  test('R13-TS1-B1: render probe on this way – the first character renders the board once more than a click that opens the overlay here (the room after the last column), every further key not at all', async ({ page }) => {
    await installRenderCounter(page, ['Board', 'LiveTitleField']);
    await gotoReady(page, '/?seed=42&cols=6&perCell=1');
    const area = await scrollArea(page);
    await scrollSideways(page, area.maxLeft);
    await settled(page);
    const lanes = await laneSpans(page);
    const last = lanes.length - 1;
    // counter case: a click on a card of the last column chooses it and opens the overlay (no room: a click never adds one)
    const rim = await page.locator(`${SCENE} [data-itemid][data-inline="1"]`).evaluateAll(
      (els, span) => {
        for (const e of els) {
          const r = e.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          if (cx < span.left || cx > span.right || r.top < 200 || r.bottom > innerHeight - 120 || /, erledigt/.test(e.getAttribute('aria-label') ?? '')) continue;
          const at = document.elementFromPoint(r.left + 10, r.bottom - 4);
          if (at && e.contains(at)) return { x: r.left + 10, y: r.bottom - 4 };
        }
        return null;
      },
      lanes[last],
    );
    expect(rim, 'a card of the last column in view').not.toBeNull();
    await startRenderCount(page);
    await page.mouse.click(rim!.x, rim!.y);
    await expect.poll(() => details(page)).toMatchObject({ open: true });
    await settled(page);
    const click = (await readRenderCount(page)).Board;
    await closeAll(page);
    await scrollSideways(page, (await scrollArea(page)).maxLeft);
    await settled(page);
    const id = await create(page, 'plusTask', last);
    await settled(page);
    await startRenderCount(page);
    await page.keyboard.type('M');
    await expect.poll(() => details(page)).toEqual({ open: true, item: id });
    await settled(page);
    const first = (await readRenderCount(page)).Board;
    console.log(`Board renders (TS1-E3a): click ${click}, first character ${first}`);
    // the room after the last column makes the content wider: one render of the board, once per creation (measured: click 0, first 1)
    expect(first, 'the first character: at most one render more than the click (the room)').toBeLessThanOrEqual(click + 1);
    await startRenderCount(page);
    await page.keyboard.type('ilch', { delay: 40 });
    await expect(detailsTitle(page)).toHaveText('Milch');
    await settled(page);
    const more = await readRenderCount(page);
    expect(more.LiveTitleField, 'counter case: the details’ title renders per key').toBeGreaterThanOrEqual(4);
    expect(more.Board, 'every further key: no render of the board').toBe(0);
    expect(await focusedFieldItem(page)).toBe(id);
  });
});

// r14-sl1 (E19 „Keine Leiste über dem Board“, L-78): from 768 px the board's details stand beside it – no column under them on either
// side (überholt: „the overlay covers column 1 at 820, 1024 and 1180 px with the panel on the left“)
test.describe('titel-seitenansicht: Ist-Aufnahme – the details beside the board, where N creates', { tag: ['@desktop', '@board', '@details'] }, () => {
  test('the details stand beside the board at 820, 1024 and 1180 px on both sides (no overlay, nothing covered); N and Umschalt+N without a chosen card create in column 1 (table attached)', async ({ page }, info) => {
    test.setTimeout(150_000);
    const rows: { width: number; side: 'left' | 'right'; overlay: number; covered: number[]; keyN: number; keyShiftN: number }[] = [];
    for (const side of ['left', 'right'] as const) {
      await panelSides(page, { board: side });
      for (const width of [820, 1024, 1180]) {
        await page.setViewportSize({ width, height: 900 });
        await gotoReady(page, '/');
        const lanes = await laneSpans(page);
        // N without a chosen card, then Umschalt+N (the focus put back to the page in between): the column of the new card
        const n = await create(page, 'keyN');
        const nBox = await boxOf(card(page, n));
        await page.keyboard.press('Escape');
        await expect.poll(() => focusedFieldItem(page)).toBeNull();
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
        const s = await create(page, 'keyShiftN');
        const sBox = await boxOf(card(page, s));
        // the details of a chosen card (a click on a card in view): beside the board, never over it
        await page.keyboard.press('Escape');
        await expect.poll(() => focusedFieldItem(page)).toBeNull();
        await settled(page);
        const rim = await cardRimInView(page);
        await page.mouse.click(rim.x, rim.y);
        await expect.poll(() => details(page)).toMatchObject({ open: true });
        await settled(page);
        await expect(overlay(page), `${width} ${side}: no overlay`).toHaveCount(0);
        const panel = await boxOf(page.locator(`${SCENE} [data-side="details"]`));
        // the board's visible area (its scroll area's box) and the details: apart (± 0.5 px) – no column lies under them
        const board = await boxOf(page.locator(`${SCENE} [data-laneclip="1"]`).filter({ has: page.locator('[data-boardweek]') }).first());
        const apart = side === 'left' ? board.x >= panel.x + panel.width - 0.5 : board.x + board.width <= panel.x + 0.5;
        rows.push({ width, side, overlay: Math.round(panel.width), covered: apart ? [] : [0], keyN: laneAt(lanes, nBox.x + nBox.width / 2) + 1, keyShiftN: laneAt(lanes, sBox.x + sBox.width / 2) + 1 });
      }
    }
    const table = [
      '| Breite | Leiste | Details (px) | gedeckte Spalten | N legt an in | Umschalt+N legt an in |',
      '| --- | --- | --- | --- | --- | --- |',
      ...rows.map((r) => `| ${r.width} | ${r.side === 'left' ? 'links' : 'rechts'} | ${r.overlay} | ${r.covered.join(', ') || '–'} | Spalte ${r.keyN} | Spalte ${r.keyShiftN} |`),
    ].join('\n');
    console.log(table);
    await info.attach('gedeckte-spalten.md', { body: table, contentType: 'text/markdown' });
    for (const r of rows) {
      expect(r.keyN, `${r.width} ${r.side}: N creates in column 1`).toBe(1);
      expect(r.keyShiftN, `${r.width} ${r.side}: Umschalt+N creates in column 1`).toBe(1);
      expect(r.covered, `${r.width} ${r.side}: the details beside the board cover nothing`).toEqual([]);
      expect(r.overlay, `${r.width} ${r.side}: the narrow stage`).toBe(384);
    }
  });
});
