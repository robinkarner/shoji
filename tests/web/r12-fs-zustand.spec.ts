// r12fs/fs5 (Auftrag runde12-feinschliff, Paket fs5; N056 point 2, V284
// 
// V061 stays: no view shows the details of another). Each view keeps its own selection and its open panel over a switch
// (FS-E10). A frame sampler (one record per animation frame: the shown view, its in-flow hull, its overlay, whose details it
// shows, what it marks as selected) checks the switch frame by frame:
// - (a) back in a view: its own selection and its open panel (`data-sidestate="open"`, the full width – nothing glides; or the
//   overlay open) from the first frame on; no frame in which a view shows the selection or the details of another (b, V061);
// - (c) the board does not render on a switch with its panel open (counter case: closing the panel renders it);
// - (d) browser back/forward: each view with its own state, and the scenes stay mounted (a mark on the scene node survives);
// - (e) a tap in the board does not close the pinboard's overlay left open behind it (W10);
// - Z8 in the web: two details of the same item (board hidden, calendar shown) – a title changed in one stays.
// The rest of the package (Anf. 6, 7, 9, 11): the round board → calendar → pinboard → files → back (scroll ±1 px, the columns edit
// mode „Fertig“, the card, the document in writing), the edit mode at every width, undo from another view, the phone (390) where
// no switch opens the details route. The pinboard step takes a task card of another item, the files step a new document typed in
// the writing mode (written while the test build still reloaded on reading a document, FS5-ANSICHTSWECHSEL-B2, fixed in 1f4277b).
// Since r13-u3 (U-E4) a press chooses a pinboard card without the panel; „⋯ › Details“ opens it for the choice (chooseCardWithPanel).
// The press on the view switch is no click away for a document in writing: it stays in writing for the return (R13-U2-B6, BM-11).

import type { Locator, Page } from '@playwright/test';

import { ansicht, spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, detailsDoneBox, expect, expectAddress, fitCanvas, gotoReady, installRenderCounter, onScreen, readRenderCount, startRenderCount, test } from './fixtures';
import { boardPanelRight } from './leisteSeite';
import { expectFieldValue } from './markdownField';

const SCENE = '[data-tabscene="active"]';

/** One animation frame as the user sees it. */
interface Frame {
  /** View of the visible scene (`data-view` on the tab scene). */
  view: string | null;
  /** In-flow hull of the details: `data-sidestate` and width (null/0 without a hull). */
  side: string | null;
  sideW: number;
  /** Overlay of the details: `data-overlaystate` (null without one). */
  overlay: string | null;
  /** Items whose details the visible scene shows (`data-detailsitem`). */
  details: string[];
  /** Items marked as selected in the visible scene (card label „…, ausgewählt“, calendar block `data-selected`). */
  selected: string[];
  /** Chosen pinboard cards in the visible scene. */
  cards: string[];
  /** The visible scene shows the columns edit mode (its button reads „Fertig“). */
  editing: boolean;
  /** The visible scene node carries the mark of markScenes (it was not mounted anew since). */
  kept: boolean;
}

/** Marks every scene node: a scene mounted anew afterwards has no mark (Frame.kept). */
async function markScenes(page: Page): Promise<void> {
  await page.evaluate(() => document.querySelectorAll('[data-tabscene]').forEach((e) => ((e as HTMLElement & { __fsScene?: boolean }).__fsScene = true)));
}

/** Starts (or restarts) the frame record: from now on one Frame per animation frame. */
async function recordFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __fsFrames: Frame[]; __fsSampler?: boolean };
    w.__fsFrames = [];
    if (w.__fsSampler) return;
    w.__fsSampler = true;
    const tick = () => {
      const scene = document.querySelector('[data-tabscene="active"]') as (HTMLElement & { __fsScene?: boolean }) | null;
      const hull = scene?.querySelector('[data-side="details"]');
      const overlay = scene?.querySelector('[data-overlay="details"]');
      const ids = (sel: string, attr: string) => (scene ? [...scene.querySelectorAll(sel)].map((e) => e.getAttribute(attr) ?? '') : []);
      const selected = scene
        ? [...scene.querySelectorAll('[data-selected="true"], [aria-label*=", ausgewählt"]')]
            .filter((e) => !e.closest('[data-panel="details"]'))
            .map((e) => e.closest('[data-itemid]')?.getAttribute('data-itemid'))
            .filter((id): id is string => !!id)
        : [];
      w.__fsFrames.push({
        view: scene?.getAttribute('data-view') ?? null,
        side: hull?.getAttribute('data-sidestate') ?? null,
        sideW: hull ? Math.round(hull.getBoundingClientRect().width) : 0,
        overlay: overlay?.getAttribute('data-overlaystate') ?? null,
        details: ids('[data-panel="details"]', 'data-detailsitem'),
        selected: [...new Set(selected)],
        cards: ids('[data-canvascard][data-chosen="1"]', 'data-canvascard'),
        editing: !!scene && [...scene.querySelectorAll('[role="button"], button')].some((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim() === 'Fertig'),
        kept: !!scene?.__fsScene,
      });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function frames(page: Page): Promise<Frame[]> {
  return page.evaluate(() => (window as unknown as { __fsFrames: Frame[] }).__fsFrames);
}

/** Waits `n` animation frames. */
async function nextFrames(page: Page, n: number): Promise<void> {
  await page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        let i = 0;
        const tick = () => (++i >= count ? resolve() : requestAnimationFrame(tick));
        requestAnimationFrame(tick);
      }),
    n,
  );
}

/** The frames of `view` since the record started (after a switch: from its first visible frame on). */
async function framesOf(page: Page, view: string): Promise<Frame[]> {
  await expect.poll(async () => (await frames(page)).filter((f) => f.view === view).length, { message: `${view} sichtbar` }).toBeGreaterThanOrEqual(1);
  await nextFrames(page, 24);
  return (await frames(page)).filter((f) => f.view === view);
}

/** The frames of the view left during the switch (recorded since recordFrames): it must not show the other's selection. */
async function leftFrames(page: Page, view: string): Promise<Frame[]> {
  return (await frames(page)).filter((f) => f.view === view);
}

/** A tap per CDP (finger down, up; Chrome sends the compatibility mouse events like a device). */
async function tap(page: Page, x: number, y: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

const isTouch = (page: Page) => page.evaluate(() => matchMedia('(pointer: coarse)').matches);

/** Click (mouse) or tap (touch project) in the middle of an element. */
async function press(page: Page, b: { x: number; y: number; width: number; height: number }): Promise<void> {
  if (await isTouch(page)) await tap(page, b.x + b.width / 2, b.y + b.height / 2);
  else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

/**
 * r13-u3 (U-E4): a press chooses the pinboard card without the panel; „⋯ › Details“ opens it for the choice (the key I would type
 * into an item card's title, which the press puts in writing).
 */
async function chooseCardWithPanel(page: Page, card: Locator): Promise<void> {
  const id = (await card.getAttribute('data-canvascard'))!;
  await press(page, await boxOf(card));
  await expect(card).toHaveAttribute('data-chosen', '1');
  await press(page, await boxOf(page.locator(`${SCENE} [data-cardmenu="${id}"]`).getByRole('button', { name: 'Kartenmenü' })));
  await press(page, await boxOf(page.getByRole('menuitem', { name: /^Details/ })));
  await expect(page.locator(`${SCENE} [data-overlay="details"][data-overlaystate="open"]`)).toHaveCount(1);
}

/** Switches the view with the topbar of the visible scene (r13-gk3: its tab; on the phone the switcher and its row). */
async function switchTo(page: Page, label: 'Wochenboard' | 'Kalender' | 'Pinnwand' | 'Markdown'): Promise<void> {
  await ansicht(page, label);
}

/** `[data-itemid]` without the ids in `skip` (the element's own attribute – `hasNot` would only look at its descendants). */
const itemsBut = (skip: string[]) => `[data-itemid]${skip.map((id) => `:not([data-itemid="${id}"])`).join('')}`;

/** Selects a card of the board's current week fully on screen and waits for its details. */
async function selectBoardCard(page: Page, skip: string[] = []): Promise<string> {
  const cards = page.locator(`${SCENE} ${itemsBut(skip)}`).filter({ visible: true });
  const card = await onScreen(cards, { inset: { top: 230, bottom: 150, left: 120 } });
  const id = (await card.getAttribute('data-itemid'))!;
  await press(page, await boxOf(card));
  await expect(page.locator(`${SCENE} [data-panel="details"][data-detailsitem="${id}"]`)).toHaveCount(1);
  // touch: where the tap also opened the title in the card (N024), end that edit, the details stay. Sammelrunde Los 1.0.2-D
  // (R14-MA1-B3, L-78): since r14-al1 (E40, N283) the first tap opens no title – an Esc without one would close the details
  const title = page.locator(`${SCENE} [data-itemid="${id}"] textarea`);
  if ((await isTouch(page)) && (await title.count()) > 0) await page.keyboard.press('Escape');
  await expect(page.locator(`${SCENE} [data-panel="details"][data-detailsitem="${id}"]`)).toHaveCount(1);
  return id;
}

/**
 * Selects a block of the calendar's current page and opens its details panel. r13-u2 (U-E7, N069): the press opens the
 * block's detail card, the panel comes with „Details“ in the card (before: the press opened the panel, at touch the second tap) –
 * the panel this test follows is the same, only the way to it changed.
 */
async function selectCalendarBlock(page: Page, skip: string[] = []): Promise<string> {
  const blocks = page.locator(`${SCENE} [data-calpage="current"] ${itemsBut(skip)}[role="button"]`).filter({ visible: true });
  const block = await onScreen(blocks, { inset: { top: 200, bottom: 100 } });
  const id = (await block.getAttribute('data-itemid'))!;
  const details = page.locator(`${SCENE} [data-panel="details"][data-detailsitem="${id}"]`);
  await press(page, await boxOf(block));
  if ((await details.count()) === 0) {
    const card = page.locator(`${SCENE} [data-detailcard="${id}"]`);
    await expect(card).toHaveCount(1);
    await press(page, await boxOf(card.getByRole('button', { name: 'Details', exact: true })));
  }
  await expect(details).toHaveCount(1);
  return id;
}

/** The view's panel is open on `id` in every one of its frames – the first included – and never shows anything else. */
function expectOwnPanelFromFirstFrame(list: Frame[], id: string, inflowWidth: number | null, what: string): void {
  expect(list.length, `${what}: Frames`).toBeGreaterThan(0);
  list.forEach((f, i) => {
    const at = `${what}, Frame ${i}`;
    expect(f.details, `${at}: Details`).toEqual([id]);
    if (inflowWidth !== null) {
      expect(f.side, `${at}: Leiste offen`).toBe('open');
      expect(f.sideW, `${at}: volle Breite, kein Gleiten`).toBe(inflowWidth);
    } else expect(f.overlay, `${at}: Overlay offen`).toBe('open');
  });
}

/** No frame of the view shows details of, or marks as selected, any of `foreign`. */
function expectNothingOf(list: Frame[], foreign: string[], what: string): void {
  list.forEach((f, i) => {
    for (const id of foreign) {
      expect(f.details, `${what}, Frame ${i}: keine fremden Details (V061)`).not.toContain(id);
      expect(f.selected, `${what}, Frame ${i}: keine fremde Auswahl`).not.toContain(id);
    }
  });
}

/** Width of the visible in-flow hull once it stands open (the glide is over), null where the details are an overlay. */
async function inflowWidth(page: Page): Promise<number | null> {
  const hull = page.locator(`${SCENE} [data-side="details"][data-sidestate="open"]`);
  if ((await hull.count()) === 0) return null;
  // the same width over 12 frames: the opening glide (webTransition, 260 ms) has ended. Nacharbeit Los 1.0.2-B (abnahme, tablet
  // wackelig): the glide may start some frames after the hull is marked open – 0 px is never the width it stands at
  return page.evaluate(
    (sel) =>
      new Promise<number>((resolve) => {
        let last = -1;
        let same = 0;
        const tick = () => {
          const w = Math.round(document.querySelector(sel)!.getBoundingClientRect().width);
          same = w === last && w > 0 ? same + 1 : 0;
          last = w;
          if (same >= 12) resolve(w);
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    `${SCENE} [data-side="details"][data-sidestate="open"]`,
  );
}

/** Every frame since the record started shows a scene, and it is the scene node marked before (nothing mounted anew). */
function expectScenesKept(list: Frame[], what: string): void {
  list.forEach((f, i) => {
    expect(f.view, `${what}, Frame ${i}: eine Szene sichtbar`).not.toBeNull();
    expect(f.kept, `${what}, Frame ${i}: Szene nicht neu montiert`).toBe(true);
  });
}

/** Scroll top of the visible board (the nearest scrolling ancestor of a card). */
async function boardScrollTop(page: Page): Promise<number> {
  return page.evaluate(() => {
    let el = document.querySelector('[data-tabscene="active"] [data-itemid]') as HTMLElement | null;
    while (el && !(el.scrollHeight > el.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
    if (!el) throw new Error('kein Scroll-Container');
    return el.scrollTop;
  });
}

/**
 * Scrolls the visible board away with the wheel (beside the details) and waits until it stands; returns the scroll top. r13-g5
 * (N083/V408): the board's details stand on the right – the wheel goes to the board's left part (before: its right part).
 */
async function scrollBoardAway(page: Page): Promise<number> {
  const start = await boardScrollTop(page);
  const vp = page.viewportSize()!;
  await page.mouse.move(Math.round(vp.width * 0.3), Math.round(vp.height * 0.6));
  await page.mouse.wheel(0, 700);
  let last = -1;
  await expect
    .poll(
      async () => {
        const now = await boardScrollTop(page);
        const still = now === last;
        last = now;
        return still && now > start + 200;
      },
      { message: 'Board weggescrollt und still', intervals: [150] },
    )
    .toBe(true);
  return last;
}

/** The view's own button, by its accessible name, in the visible scene. */
const sceneButton = (page: Page, name: string) => page.locator(SCENE).getByRole('button', { name, exact: true });

test.describe('Zustand je Ansicht beim Wechsel (fs5, V284)', { tag: ['@desktop', '@tablet', '@ipad', '@navigation', '@details'] }, () => {
  // r13-kl1 (KL1-E6): these cases use the board’s details on the right as their setting (left: leiste-seite.spec.ts)
  test.beforeEach(async ({ page }) => {
    await boardPanelRight(page);
  });
  test('Board ↔ Kalender: eigene Auswahl und offene Leiste ab dem ersten Bild, nie die Details der anderen Ansicht', async ({ page }) => {
    await gotoReady(page, '/');
    const a = await selectBoardCard(page);
    const boardWidth = await inflowWidth(page);
    await expectAddress(page, `/?item=${a}`);

    // board → calendar: the calendar has no selection of its own yet – nothing of the board's (V061)
    await recordFrames(page);
    await switchTo(page, 'Kalender');
    await expectAddress(page, '/calendar');
    const calFirst = await framesOf(page, 'calendar');
    expectNothingOf(calFirst, [a], 'Kalender');
    calFirst.forEach((f, i) => expect(f.details, `Kalender, Frame ${i}: keine Details`).toEqual([]));

    const b = await selectCalendarBlock(page);
    const calWidth = await inflowWidth(page);
    await expectAddress(page, `/calendar?item=${b}`);

    // calendar → board: the board's card and panel stand from the first frame, nothing glides, nothing of the calendar's
    await recordFrames(page);
    await switchTo(page, 'Wochenboard');
    const boardBack = await framesOf(page, 'board');
    expectNothingOf(await leftFrames(page, 'calendar'), [a], 'Kalender beim Verlassen');
    expectOwnPanelFromFirstFrame(boardBack, a, boardWidth, 'Board zurück');
    expectNothingOf(boardBack, [b], 'Board zurück');
    expect(boardBack[0].selected, 'Board: eigenes Kasterl ausgewählt im ersten Bild').toContain(a);
    await expectAddress(page, `/?item=${a}`);

    // board → calendar again: the calendar's block and panel as they were left (state, not the side the panel stands at)
    await recordFrames(page);
    await switchTo(page, 'Kalender');
    const calBack = await framesOf(page, 'calendar');
    expectNothingOf(await leftFrames(page, 'board'), [b], 'Board beim Verlassen');
    expectOwnPanelFromFirstFrame(calBack, b, calWidth, 'Kalender zurück');
    expectNothingOf(calBack, [a], 'Kalender zurück');
    await expectAddress(page, `/calendar?item=${b}`);
  });

  test('Pinnwand-Overlay bleibt verborgen offen: Tipp ins Board schließt es nicht, zurück steht es im ersten Bild', async ({ page }) => {
    await gotoReady(page, '/');
    const a = await selectBoardCard(page);
    const boardWidth = await inflowWidth(page);

    await switchTo(page, 'Pinnwand');
    await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 30_000 }).toBeGreaterThan(0);
    // r12fs/fs10 (Anf. 5): the first visit shows the start view (80 % at 768–1439 px) – every card in view by „Einpassen“
    await fitCanvas(page);
    await nextFrames(page, 10);
    const card = await onScreen(page.locator(`${SCENE} [data-canvascard]`), { inset: { top: 140, bottom: 80, left: 380 } });
    const cardId = (await card.getAttribute('data-canvascard'))!;
    await chooseCardWithPanel(page, card);
    await expectAddress(page, new RegExp(`^/pinnwand\\?card=`));

    // back on the board: its own panel from the first frame
    await recordFrames(page);
    await switchTo(page, 'Wochenboard');
    const boardBack = await framesOf(page, 'board');
    expectOwnPanelFromFirstFrame(boardBack, a, boardWidth, 'Board zurück');

    // a press on free space in the board's topbar (no „keep open“ target): the board's own overlay may close, the pinboard's
    // overlay behind it must not (before: its document listener took the press and dropped the card)
    const bar = await boxOf(page.locator(`${SCENE} [role="toolbar"][aria-label="Kopfzeile"]`));
    await press(page, { x: bar.x + 1, y: bar.y + bar.height / 2 - 1, width: 2, height: 2 });
    await nextFrames(page, 10);

    await recordFrames(page);
    await switchTo(page, 'Pinnwand');
    const pinBack = await framesOf(page, 'canvas');
    pinBack.forEach((f, i) => {
      expect(f.overlay, `Pinnwand zurück, Frame ${i}: Overlay offen`).toBe('open');
      expect(f.cards, `Pinnwand zurück, Frame ${i}: dieselbe Karte gewählt`).toEqual([cardId]);
      expect(f.details, `Pinnwand zurück, Frame ${i}: keine Element-Details`).toEqual([]);
    });
    await expect.poll(() => new URL(page.url()).searchParams.get('card'), { message: 'Adresse trägt die Karte' }).toBe(cardId);
  });

  // Anf. 11: the round of the four views. The columns edit mode joins a selection only where the panel is in flow (from 1328 px):
  // at 768–1327 px the press on „Bearbeiten“ is a press beside the overlay and closes it (as before fs5) – there the edit mode
  // has its own case below.
  test('Rundgang Board → Kalender → Pinnwand → Dateien → zurück: jede Ansicht steht wie verlassen da', async ({ page }) => {
    const vp = page.viewportSize()!;
    await gotoReady(page, '/');
    const a = await selectBoardCard(page);
    const boardWidth = await inflowWidth(page);
    const scrolled = await scrollBoardAway(page);
    const withMode = boardWidth !== null;
    if (withMode) {
      // r13-gk3 (SPEZ N187 §3.3): the menu „Ansicht“ › „Spalten bearbeiten …“ starts the mode
      await spaltenBearbeitenUmschalten(page);
      await expect(sceneButton(page, 'Fertig')).toHaveCount(1);
      await expect(page.locator(`${SCENE} [data-panel="details"][data-detailsitem="${a}"]`), 'Details bleiben im Modus').toHaveCount(1);
    }
    const editors = await page.locator(`${SCENE} [data-coleditor]`).count();

    // calendar: nothing of the board's (V061), a block of its own
    await recordFrames(page);
    await switchTo(page, 'Kalender');
    const calFirst = await framesOf(page, 'calendar');
    expectNothingOf(calFirst, [a], 'Kalender');
    calFirst.forEach((f, i) => expect(f.details, `Kalender, Frame ${i}: keine Details`).toEqual([]));
    const b = await selectCalendarBlock(page, [a]);
    const calWidth = await inflowWidth(page);

    // pinboard: a task card of another item (its details name the item, so V061 stays checkable frame by frame)
    await switchTo(page, 'Pinnwand');
    await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 30_000 }).toBeGreaterThan(0);
    // r12fs/fs10 (Anf. 5): the task cards lie right of the start view at 768–1439 px – every card in view by „Einpassen“
    await fitCanvas(page);
    await nextFrames(page, 10);
    const taskCards = page.locator(`${SCENE} [data-canvascard][data-cardkind="item"]:not([data-canvascard$="~${a}"]):not([data-canvascard$="~${b}"])`);
    const card = await onScreen(taskCards, { inset: { top: 140, bottom: 80, left: 380 } });
    const cardId = (await card.getAttribute('data-canvascard'))!;
    await chooseCardWithPanel(page, card);

    // files: a new document, typed in the writing mode (beside the library from 1024 px; below, a document is a route)
    await switchTo(page, 'Markdown');
    let docId: string | null = null;
    const text = 'Rundgang fs5';
    if (vp.width >= 1024) {
      await page.keyboard.press('n');
      await expect.poll(() => new URL(page.url()).searchParams.get('doc'), { message: 'neues Dokument offen' }).not.toBeNull();
      docId = new URL(page.url()).searchParams.get('doc');
      await expect(page.locator(`${SCENE} [data-pane="${docId}"] [data-docstate="write"]`)).toHaveCount(1);
      // a new document offers its title first (16a); the text goes into the writing field
      const field = page.locator(`${SCENE} [data-pane="${docId}"] [role="textbox"][aria-label="Dokument"]`);
      await field.click();
      await page.keyboard.type(text);
      await expectFieldValue(field, new RegExp(text));
    }

    // back on the board: card, panel (in flow: full width, nothing glides), scroll and the edit mode from the first frame
    await recordFrames(page);
    await switchTo(page, 'Wochenboard');
    const boardBack = await framesOf(page, 'board');
    expectOwnPanelFromFirstFrame(boardBack, a, boardWidth, 'Board zurück');
    expectNothingOf(boardBack, [b], 'Board zurück');
    if (withMode) boardBack.forEach((f, i) => expect(f.editing, `Board zurück, Frame ${i}: Modus „Fertig“`).toBe(true));
    expect(Math.abs((await boardScrollTop(page)) - scrolled), 'Board-Scroll ±1 px').toBeLessThanOrEqual(1);
    await expect(page.locator(`${SCENE} [data-coleditor]`), 'Fächer-Zeile und Köpfe des Modus wieder da').toHaveCount(editors);

    // calendar, pinboard, files: each as left
    await recordFrames(page);
    await switchTo(page, 'Kalender');
    const calBack = await framesOf(page, 'calendar');
    expectOwnPanelFromFirstFrame(calBack, b, calWidth, 'Kalender zurück');
    expectNothingOf(calBack, [a], 'Kalender zurück');
    calBack.forEach((f, i) => expect(f.editing, `Kalender zurück, Frame ${i}: kein Modus des Boards`).toBe(false));

    await recordFrames(page);
    await switchTo(page, 'Pinnwand');
    const pinBack = await framesOf(page, 'canvas');
    pinBack.forEach((f, i) => {
      expect(f.overlay, `Pinnwand zurück, Frame ${i}: Overlay offen`).toBe('open');
      expect(f.cards, `Pinnwand zurück, Frame ${i}: dieselbe Karte`).toEqual([cardId]);
    });
    expectNothingOf(pinBack, [a, b], 'Pinnwand zurück');

    await switchTo(page, 'Markdown');
    if (docId) {
      await expectAddress(page, `/dateien?doc=${docId}`);
      await expect(page.locator(`${SCENE} [data-pane="${docId}"] [data-docstate="write"]`), 'Dokument im Schreiben').toHaveCount(1);
      await expectFieldValue(page.locator(`${SCENE} [data-pane="${docId}"] [role="textbox"][aria-label="Dokument"]`), new RegExp(text));
    } else await expectAddress(page, '/dateien');
  });

  test('Spalten-Modus „Bearbeiten“ übersteht den Wechsel: „Fertig“ und Fächer-Zeile ab dem ersten Bild, Scroll unverändert (W7)', async ({ page }) => {
    await gotoReady(page, '/');
    const scrolled = await scrollBoardAway(page);
    await spaltenBearbeitenUmschalten(page);
    await expect(sceneButton(page, 'Fertig')).toHaveCount(1);
    const editors = await page.locator(`${SCENE} [data-coleditor]`).count();

    // the press on the view track is no press beside the column heads (Anf. 7): the mode is parked, not ended
    await recordFrames(page);
    await switchTo(page, 'Kalender');
    const cal = await framesOf(page, 'calendar');
    cal.forEach((f, i) => expect(f.editing, `Kalender, Frame ${i}: kein Modus`).toBe(false));

    await recordFrames(page);
    await switchTo(page, 'Wochenboard');
    const back = await framesOf(page, 'board');
    back.forEach((f, i) => expect(f.editing, `Board zurück, Frame ${i}: „Fertig“`).toBe(true));
    await expect(page.locator(`${SCENE} [data-coleditor]`)).toHaveCount(editors);
    expect(Math.abs((await boardScrollTop(page)) - scrolled), 'Board-Scroll ±1 px').toBeLessThanOrEqual(1);

    // the mode still answers as before: Esc ends it
    await page.keyboard.press('Escape');
    await expect(sceneButton(page, 'Fertig')).toHaveCount(0);
  });
});

// R14-GL4-B6 (Sammelrunde „schluss“ of Los 1.1-GL): at 820 the chosen card's column is brought in sideways beside the opening
// details (revealCard). That reveal was the browser's smooth scroll, which animates both axes and held the vertical one at its start:
// a wheel step during it was swallowed (the Rundgang above was red whenever its wheel fell into the reveal). The board glides only
// its sideways offset now – a wheel step in the middle of the reveal scrolls, and the card still arrives whole.
test.describe('Zustand je Ansicht: Mausrad während des Einblendens (R14-GL4-B6)', { tag: ['@ipad', '@board', '@details'] }, () => {
  test.beforeEach(async ({ page }) => {
    await boardPanelRight(page);
  });
  test('Karte wählen, mitten im seitlichen Einblenden das Mausrad – das Board scrollt, die Karte kommt trotzdem ins Bild', async ({ page }) => {
    await gotoReady(page, '/');
    const vp = page.viewportSize()!;
    await page.mouse.move(Math.round(vp.width * 0.3), Math.round(vp.height * 0.6));
    const left = () => page.evaluate(() => {
      let el = document.querySelector('[data-tabscene="active"] [data-itemid]') as HTMLElement | null;
      while (el && !(el.scrollHeight > el.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
      return el?.scrollLeft ?? 0;
    });
    const before = await left();
    const id = await selectBoardCard(page);
    // the reveal is under way: the offset moved, not yet at its end
    await page.waitForFunction(
      (from) => {
        let el = document.querySelector('[data-tabscene="active"] [data-itemid]') as HTMLElement | null;
        while (el && !(el.scrollHeight > el.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
        return !!el && el.scrollLeft > from + 4;
      },
      before,
      { polling: 'raf', timeout: 5000 },
    );
    const start = await boardScrollTop(page);
    await page.mouse.wheel(0, 700);
    await expect.poll(() => boardScrollTop(page), { message: 'the wheel step scrolled the board' }).toBeGreaterThan(start + 200);
    // the card came in whole beside the details
    await expect
      .poll(async () => {
        const card = await boxOf(page.locator(`${SCENE} [data-itemid="${id}"]`).first());
        const details = await boxOf(page.locator(`${SCENE} [data-panel="details"][data-detailsitem="${id}"]`).first());
        return card.x >= 0 && card.x + card.width <= details.x + 1;
      }, { message: 'the chosen card whole beside the details' })
      .toBe(true);
  });
});

test.describe('Zustand je Ansicht: Zurück/Vor und Renders (fs5, V284)', { tag: ['@desktop', '@navigation', '@details'] }, () => {
  // Board → calendar → pinboard, then back, back, forward: every step lands in an entry the router knows, the scenes stay mounted
  // (a mark on the scene node survives, no frame without a scene). A forward into the NEWEST entry is a case below (B1). Also at
  // 1024 and 820, where the details are an overlay (G13, Anf. 11; FS5-ANSICHTSWECHSEL-B5).
  test('Browser-Zurück/Vor zeigt in jeder Ansicht ihren eigenen Zustand ab dem ersten Bild, die Szenen bleiben montiert', { tag: ['@tablet', '@ipad'] }, async ({ page }) => {
    await gotoReady(page, '/');
    const a = await selectBoardCard(page);
    const boardWidth = await inflowWidth(page);
    await switchTo(page, 'Kalender');
    const b = await selectCalendarBlock(page, [a]);
    const calWidth = await inflowWidth(page);
    await switchTo(page, 'Pinnwand');
    await expectAddress(page, '/pinnwand');

    await markScenes(page);
    await recordFrames(page);
    await page.goBack();
    await expectAddress(page, `/calendar?item=${b}`);
    const toCal = await framesOf(page, 'calendar');
    expectOwnPanelFromFirstFrame(toCal, b, calWidth, 'Zurück in den Kalender');
    expectNothingOf(toCal, [a], 'Zurück in den Kalender');
    expectScenesKept(await frames(page), 'Zurück in den Kalender');

    await recordFrames(page);
    await page.goBack();
    await expectAddress(page, `/?item=${a}`);
    const back = await framesOf(page, 'board');
    expectNothingOf(await leftFrames(page, 'calendar'), [a], 'Kalender beim Zurück');
    expectOwnPanelFromFirstFrame(back, a, boardWidth, 'Zurück ins Board');
    expectNothingOf(back, [b], 'Zurück ins Board');
    expectScenesKept(await frames(page), 'Zurück ins Board');

    await recordFrames(page);
    await page.goForward();
    await expectAddress(page, `/calendar?item=${b}`);
    const forward = await framesOf(page, 'calendar');
    expectNothingOf(await leftFrames(page, 'board'), [b], 'Board beim Vor');
    expectOwnPanelFromFirstFrame(forward, b, calWidth, 'Vor in den Kalender');
    expectNothingOf(forward, [a], 'Vor in den Kalender');
    expectScenesKept(await frames(page), 'Vor in den Kalender');

    // the board's selection changed meanwhile: back shows the remembered one, not the history entry's old ?item= (that this
    // return keeps the scenes mounted is the second B1 case below, so only the state is checked here)
    await page.goBack();
    await expectAddress(page, `/?item=${a}`);
    const c = await selectBoardCard(page, [a, b]);
    await expectAddress(page, `/?item=${c}`);
    await page.goForward();
    await expectAddress(page, `/calendar?item=${b}`);
    await recordFrames(page);
    await page.goBack();
    const again = await framesOf(page, 'board');
    expectOwnPanelFromFirstFrame(again, c, boardWidth, 'Zurück ins Board nach neuer Auswahl');
    await expectAddress(page, `/?item=${c}`);
  });

  // FS5-ANSICHTSWECHSEL-B1 (Frühprüfung; older than fs5, same at ef5b2a1): after a browser back, a forward into the newest entry –
  // or a later return into an entry whose address changed meanwhile (a new selection, setParams) – mounted every scene anew: two
  // frames showed no scene, what a view does not keep in a store (DOM state, a draft being typed) started afresh. Cause (expo-router
  // 57.0.25, its fork build/fork/createMemoryHistory.js): a back pressed in the browser left the memory history's private index on
  // the old entry, so every following replace() overwrote the newest record with the path and id of the entry shown; the forward
  // then found no record for its id, the return a record with an old path, and both reset the root from the path, with new route
  // keys. Fixed by the patched copy scripts/patches/expo-router/createMemoryHistory.js that metro.config.js bundles for the web
  // (one line: resync the index in the popstate listener); these two cases guard the fix, also over a router upgrade.
  test('Vor in den neuesten Verlaufseintrag baut die Szenen nicht neu auf (Befund B1)', { tag: ['@tablet', '@ipad'] }, async ({ page }) => {
    await gotoReady(page, '/');
    await switchTo(page, 'Kalender');
    await expectAddress(page, '/calendar');
    await page.goBack();
    await expectAddress(page, '/');
    await markScenes(page);
    await recordFrames(page);
    await page.goForward();
    await expectAddress(page, '/calendar');
    await framesOf(page, 'calendar');
    expectScenesKept(await frames(page), 'Vor in den neuesten Eintrag');
  });

  test('Zurück in einen Eintrag mit inzwischen geänderter Adresse baut die Szenen nicht neu auf (Befund B1)', { tag: ['@tablet', '@ipad'] }, async ({ page }) => {
    await gotoReady(page, '/');
    await switchTo(page, 'Kalender');
    await switchTo(page, 'Pinnwand');
    await page.goBack();
    await page.goBack();
    await expectAddress(page, '/');
    const c = await selectBoardCard(page);
    await expectAddress(page, `/?item=${c}`);
    await page.goForward();
    await expectAddress(page, '/calendar');
    await markScenes(page);
    await recordFrames(page);
    await page.goBack();
    await expectAddress(page, `/?item=${c}`);
    await framesOf(page, 'board');
    expectScenesKept(await frames(page), 'Zurück in den geänderten Eintrag');
  });

  // Anf. 11: undo from another view switches to the entry's view – it shows its own selection, the entry is taken back, and the
  // view left keeps its own (V061 both ways)
  test('Rückgängig aus einer anderen Ansicht: das Board zeigt seine eigene Auswahl, der Kalender behält seine', async ({ page }) => {
    await gotoReady(page, '/');
    const a = await selectBoardCard(page);
    await detailsDoneBox(page.locator(SCENE)).click();
    await expect(detailsDoneBox(page.locator(SCENE))).toHaveAttribute('aria-checked', 'true');
    await switchTo(page, 'Kalender');
    const b = await selectCalendarBlock(page, [a]);

    await recordFrames(page);
    await page.locator(`${SCENE} [role="toolbar"][aria-label="Kopfzeile"]`).getByRole('button', { name: /^Rückgängig/ }).click();
    await expectAddress(page, `/?item=${a}`);
    const board = await framesOf(page, 'board');
    expectOwnPanelFromFirstFrame(board, a, await inflowWidth(page), 'Board nach Rückgängig');
    expectNothingOf(board, [b], 'Board nach Rückgängig');
    await expect(detailsDoneBox(page.locator(SCENE)), 'der Eintrag ist zurückgenommen').toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('alert')).toContainText('(Wochenboard)');

    await switchTo(page, 'Kalender');
    await expectAddress(page, `/calendar?item=${b}`);
    await expect(page.locator(`${SCENE} [data-panel="details"][data-detailsitem="${b}"]`)).toHaveCount(1);
  });

  // Z8 before the build (Auftrag fs5): two details of the same item – the board's kept open while hidden, the calendar's shown.
  // In the web the hidden scene still renders, its draft follows the item; natively only draftChanges protects (Anf. 8, Handtest)
  test('Z8 im Web: zwei Details zum selben Element – ein im Kalender geänderter Titel bleibt nach der Rückkehr und dem Schließen', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const b = await selectCalendarBlock(page);
    await switchTo(page, 'Wochenboard');
    // the same item on the board (current week): its details open there too
    const card = page.locator(`${SCENE} [data-itemid="${b}"]`);
    await card.scrollIntoViewIfNeeded();
    await card.click();
    await expect(page.locator(`${SCENE} [data-panel="details"][data-detailsitem="${b}"]`)).toHaveCount(1);
    await switchTo(page, 'Kalender');
    const details = page.locator(`${SCENE} [data-panel="details"][data-detailsitem="${b}"]`);
    await expect(details).toHaveCount(1);
    await details.locator('[aria-label^="Titel ändern"]').click();
    await expect(details.locator('textarea[aria-label="Titel"]')).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type(' Z8');
    await page.keyboard.press('Enter');
    await expect(details.locator('[aria-label^="Titel ändern"]')).toHaveAttribute('aria-label', / Z8$/);
    const title = (await details.locator('[aria-label^="Titel ändern"]').getAttribute('aria-label'))!.replace('Titel ändern: ', '');
    await switchTo(page, 'Wochenboard');
    const boardDetails = page.locator(`${SCENE} [data-panel="details"][data-detailsitem="${b}"]`);
    await expect(boardDetails.locator('[aria-label^="Titel ändern"]')).toHaveAttribute('aria-label', `Titel ändern: ${title}`);
    // closing the board's details commits its draft (commitOnLeave): it must not write the old title back
    await page.locator(SCENE).getByRole('button', { name: 'Schließen', exact: true }).click();
    await expect(page.locator(`${SCENE} [data-panel="details"]`)).toHaveCount(0);
    await nextFrames(page, 10);
    await expect(page.locator(`${SCENE} [data-itemid="${b}"]`)).toHaveAttribute('aria-label', new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  });

  test('das Board rendert beim Wechsel mit offener Leiste nicht (0 Renders; Gegenfall: Schließen rendert es)', async ({ page }) => {
    await installRenderCounter(page, ['Board', 'BoardScreen']);
    await gotoReady(page, '/');
    // the calendar once mounted (lazy), so the counted switch mounts nothing
    await switchTo(page, 'Kalender');
    await expect(page.locator(`${SCENE} [data-calpage="current"]`).first()).toBeAttached();
    await switchTo(page, 'Wochenboard');
    const a = await selectBoardCard(page);
    await nextFrames(page, 30);

    await recordFrames(page);
    expect(await startRenderCount(page), 'Board montiert').toBeGreaterThan(0);
    await switchTo(page, 'Kalender');
    await framesOf(page, 'calendar');
    await switchTo(page, 'Wochenboard');
    await expect(page.locator(`${SCENE} [data-panel="details"][data-detailsitem="${a}"]`)).toHaveCount(1);
    await nextFrames(page, 30);
    const switched = await readRenderCount(page);
    expect(switched.Board, `Board-Renders beim Wechsel hin und zurück (${JSON.stringify(switched)})`).toBe(0);

    // counter case in the same run: closing the in-flow panel lays the board out for the new width
    await startRenderCount(page);
    await page.locator(SCENE).getByRole('button', { name: 'Schließen', exact: true }).click();
    await expect(page.locator(`${SCENE} [data-side="details"][data-sidestate="closed"]`)).toHaveCount(1);
    await nextFrames(page, 30);
    const closed = await readRenderCount(page);
    expect(closed.Board, `Gegenfall: Schließen rendert das Board (${JSON.stringify(closed)})`).toBeGreaterThan(0);
  });
});

// Anf. 9: below 768 px the details are a route that only a tap opens (item/[id]); closing it ends the selection. A switch restores
// what a view kept and never opens a route of its own, nor does it put an item into the address.
test.describe('Zustand je Ansicht am Handy (fs5, Anf. 9)', { tag: ['@mobile', '@navigation', '@details'] }, () => {
  test('390: kein Wechsel öffnet die Details-Route oder trägt ein Element in die Adresse', async ({ page }) => {
    await gotoReady(page, '/calendar');
    // a tap on a block opens its details route; back closes it and ends the selection (item/[id])
    const block = await onScreen(page.locator(`${SCENE} [data-itemid][role="button"]`).filter({ visible: true }), { inset: { top: 160, bottom: 120 } });
    const id = (await block.getAttribute('data-itemid'))!;
    await press(page, await boxOf(block));
    await expectAddress(page, `/item/${id}`);
    await page.goBack();
    await expectAddress(page, '/calendar');
    const round: [Parameters<typeof switchTo>[1], string][] = [
      ['Wochenboard', '/'],
      ['Pinnwand', '/pinnwand'],
      ['Markdown', '/dateien'],
      ['Kalender', '/calendar'],
      ['Wochenboard', '/'],
      ['Kalender', '/calendar'],
    ];
    for (const [label, path] of round) {
      await switchTo(page, label);
      await expectAddress(page, path);
      await nextFrames(page, 12);
      await expectAddress(page, path);
      await expect(page.locator('[data-panel="details"]'), `${label}: keine Details`).toHaveCount(0);
    }
  });
});
