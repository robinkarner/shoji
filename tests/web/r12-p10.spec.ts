// r12s/p10 (Robin N024, E-06 A, N044): one tap on a card selects it, opens the details (in-flow at 1440, as an overlay from 768 px
// – on the board at the right edge since r13-g5, Robin N083/V408, before on the left –, the iPad in portrait too – and as the route
// only on the phone) and puts the caret at the end of the title IN THE
// CARD; what is typed stands live in the details. The mouse's double click on the text marks the word under the pointer (the „PC
// variant“), also while the board glides away with the opening panel. Enter and a click elsewhere save, Esc discards and ends the
// edit with the selection kept (keys like Delete then act on the card), a second Esc closes the details. The card being edited
// still drags (mouse from 4 px, touch after the hold). A card the overlay would cover is edited in the details' title instead;
// Enter and Esc there hand the focus to the card all the same (P10-B1). A right click on the open title field of a card opens the
// element menu like the rest of the card (P10-B2).
// Every click on „+ Element“ adds one more „Neues Element“; nothing discards an unchanged new item any more. Since r13-g11 (Robin
// V410, G11-E5) the field holds „+ Aufgabe“ and „+ Termin“ and a new task reads „Neue Aufgabe“ (on the phone too): the board's cases
// press „+ Aufgabe“, the faces' fade sits on the row of both buttons.
import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, installRenderCounter, onScreen, type Point, readRenderCount, startRenderCount, test } from './fixtures';
import { boardPanelRight } from './leisteSeite';

const SCENE = '[data-tabscene="active"]';

interface CardInfo {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  /** The title text's box. */
  tx: number;
  ty: number;
  tw: number;
  th: number;
}

/** Cards fully in view and not covered (away from heads, toast and auto-scroll zones). */
async function cardsInView(page: Page, opts: { top?: number; bottom?: number } = {}): Promise<CardInfo[]> {
  return page.evaluate(
    ({ top, bottom }) =>
      [...document.querySelectorAll('[data-tabscene="active"] [data-itemid][data-inline="1"]')]
        .filter((e) => {
          const r = e.getBoundingClientRect();
          const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return r.width > 0 && r.top > top && r.bottom < innerHeight - bottom && r.left >= 0 && r.right <= innerWidth && !!at && e.contains(at) && !/, erledigt/.test(e.getAttribute('aria-label') ?? '');
        })
        .map((e) => {
          const r = e.getBoundingClientRect();
          const t = e.querySelector('[data-cardtitle]');
          const tr = t ? t.getBoundingClientRect() : r;
          return { id: e.getAttribute('data-itemid') ?? '', x: r.x, y: r.y, w: r.width, h: r.height, title: t?.textContent ?? '', tx: tr.x, ty: tr.y, tw: tr.width, th: tr.height };
        }),
    { top: opts.top ?? 200, bottom: opts.bottom ?? 160 },
  );
}

const card = (page: Page, id: string) => page.locator(`${SCENE} [data-itemid="${id}"]`);
/** The title field in a card (the inline edit). */
const cardField = (page: Page) => page.locator(`${SCENE} [data-itemid] textarea`);
/** The details' title while it only shows (the button „Titel ändern: …“). */
const detailsTitle = (page: Page) => page.locator('[data-panel="details"] [aria-label^="Titel ändern"]');
/** The details' title field while it is edited there. */
const detailsTitleInput = (page: Page) => page.locator('[data-panel="details"] textarea[aria-label="Titel"]');
const newItems = (page: Page) => page.locator(`${SCENE} [data-itemid][aria-label^="Neue Aufgabe,"]`);
const sideState = (page: Page) => page.locator('[data-side="details"]').getAttribute('data-sidestate');
/** The item whose card (its wrapper with data-itemid) has the focus – where Delete, D, H act. */
const focusedCard = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.itemid ?? document.activeElement?.tagName);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * r14-sl1 (E17, E19): the board's panel – its narrow stage, 384 px – stands beside the board from 768 px (überholt: the overlay of
 * 320 px over the board up to 1332). A card „beside“ ends left of the panel's future place, a card „at the edge“ ends right of it
 * (the last column: the board gives the panel its room and scrolls the card beside it).
 */
const PANEL_W = 384;
const besideOverlay = (page: Page) => (k: CardInfo) => k.x + k.w <= page.viewportSize()!.width - PANEL_W - 4;
const underOverlay = (page: Page) => (k: CardInfo) => k.x + k.w > page.viewportSize()!.width - PANEL_W;
const hull = (page: Page) => page.locator('[data-tabscene="active"] [data-side="details"]');

/** From now on, every contextmenu event as the browser finally sees it (a listener after all others: window, bubble phase). */
async function recordContextMenus(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __ctx: { tag: string; prevented: boolean }[] };
    w.__ctx = [];
    window.addEventListener('contextmenu', (e) => w.__ctx.push({ tag: (e.target as HTMLElement).tagName, prevented: e.defaultPrevented }));
  });
}
const contextMenus = (page: Page) => page.evaluate(() => (window as unknown as { __ctx: { tag: string; prevented: boolean }[] }).__ctx);

async function selection(field: Locator): Promise<[number, number]> {
  return field.evaluate((el) => [(el as HTMLTextAreaElement).selectionStart, (el as HTMLTextAreaElement).selectionEnd] as [number, number]);
}

/** Centre of the characters [from, to) of a card's title (a DOM range over its text node). */
async function charsCenter(page: Page, id: string, from: number, to: number): Promise<Point> {
  return page.evaluate(
    ({ id: itemId, from: a, to: b }) => {
      const t = document.querySelector(`[data-tabscene="active"] [data-itemid="${itemId}"] [data-cardtitle]`)!;
      const node = t.firstChild!;
      const range = document.createRange();
      range.setStart(node, a);
      range.setEnd(node, b);
      const r = range.getClientRects()[0];
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    },
    { id, from, to },
  );
}

/** One finger: down, hold, optionally move, up (CDP). */
async function finger(page: Page, at: Point, opts: { holdMs?: number; path?: Point[] } = {}): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
    await page.waitForTimeout(opts.holdMs ?? 50);
    for (const p of opts.path ?? []) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/** A point of a card that is not its title text, its checkbox or its grip: its bottom padding near the left edge. */
function freeSurfaceOf(c: CardInfo): Point {
  return { x: c.x + 10, y: c.y + c.h - 4 };
}

/**
 * A cell's „Aufgabe“ button fully in view; the wheel brings the next one up when none is. By its kind's mark – r14-al1
 * (R14-AL1-B3, L-78 with N283): the names carry column and week („Aufgabe in Sport, KW 41 anlegen“).
 */
async function addFieldInView(page: Page): Promise<Locator> {
  const fields = page.locator(`${SCENE} [data-addkind="task"]`);
  for (let i = 0; i < 12; i++) {
    try {
      return await onScreen(fields, { inset: { top: 160, bottom: 110 } });
    } catch {
      const v = page.viewportSize()!;
      await page.mouse.move(v.width / 2, v.height / 2);
      await page.mouse.wheel(0, 240);
      await page.waitForTimeout(250);
    }
  }
  return onScreen(fields, { inset: { top: 160, bottom: 110 } });
}

/**
 * Opacity of a field's face („+ Element“; r13-u0: 0 at rest, 1 when shown) – since r14-gf5 the button's own face fades (before, the
 * row of both buttons, r13-g11), the button stays at full opacity.
 */
async function faceOpacity(add: Locator): Promise<number> {
  return add.evaluate((el) => Number(getComputedStyle(el.querySelector('[data-addface]') as HTMLElement).opacity));
}

/** A point of a cell's free background (no card, checkbox or button there). */
async function freeCellPoint(page: Page): Promise<Point> {
  const p = await page.locator(`${SCENE} [data-addkind="task"]`).evaluateAll((els) => {
    for (const e of els) {
      const r = e.getBoundingClientRect();
      if (r.width === 0 || r.top < 160 || r.bottom > innerHeight - 80 || r.left < 0 || r.right > innerWidth) continue;
      for (const dy of [-14, -20, -30]) {
        const x = r.left + r.width / 2;
        const y = r.top + dy;
        const at = document.elementFromPoint(x, y);
        if (at && at.closest('[data-boardcell]') && !at.closest('[data-itemid], [data-checkfor], [role="button"], [data-panel]')) return { x, y };
      }
    }
    return null;
  });
  expect(p, 'a free cell point').not.toBeNull();
  return p!;
}

test.describe('r12s/p10 one click selects and edits, mouse 1440', { tag: ['@desktop', '@details', '@board'] }, () => {
  // r13-kl1 (KL1-E6): these cases use the board’s details on the right as their setting (left: leiste-seite.spec.ts)
  test.beforeEach(async ({ page }) => {
    await boardPanelRight(page);
  });
  test.beforeEach(async ({ page }) => {
    await gotoReady(page, '/');
  });

  test('a click on the free surface of a card selects it, opens the details and puts the caret at the end of the title in the card; typing stands live in the details, Enter saves', async ({ page }) => {
    const c = (await cardsInView(page))[0];
    await page.mouse.click(freeSurfaceOf(c).x, freeSurfaceOf(c).y);
    await expect(page).toHaveURL(new RegExp(`\\?item=${c.id}$`));
    await expect(card(page, c.id)).toHaveAttribute('aria-label', /ausgewählt/);
    await expect.poll(() => sideState(page)).toBe('open');
    const field = card(page, c.id).locator('textarea');
    await expect(field).toBeFocused();
    expect(await selection(field)).toEqual([c.title.length, c.title.length]);
    await page.keyboard.type(' Wien');
    // live: the details show the typing before anything is saved
    await expect(detailsTitle(page)).toHaveText(`${c.title} Wien`);
    await expect(card(page, c.id)).toHaveAttribute('aria-label', new RegExp(`^${c.title},`));
    await page.keyboard.press('Enter');
    await expect(cardField(page)).toHaveCount(0);
    await expect(card(page, c.id)).toHaveAttribute('aria-label', new RegExp(`^${c.title} Wien,`));
    await expect(detailsTitle(page)).toHaveText(`${c.title} Wien`);
    await expect(page).toHaveURL(new RegExp(`\\?item=${c.id}$`));
  });

  test('typing in the card renders only the details’ title – not the board, its rows, the cards or the whole details', async ({ page }) => {
    await installRenderCounter(page, ['Board', 'WeekRowImpl', 'CardImpl', 'Inspector', 'LiveTitleField']);
    await gotoReady(page, '/');
    const c = (await cardsInView(page))[0];
    await page.mouse.click(freeSurfaceOf(c).x, freeSurfaceOf(c).y);
    await expect(card(page, c.id).locator('textarea')).toBeFocused();
    await page.waitForTimeout(700);
    await startRenderCount(page);
    await page.keyboard.type('abcde', { delay: 40 });
    await expect(detailsTitle(page)).toHaveText(`${c.title}abcde`);
    await page.waitForTimeout(200);
    const n = await readRenderCount(page);
    expect(n.Board ?? 0, 'Board').toBe(0);
    expect(n.WeekRowImpl ?? 0, 'WeekRow').toBe(0);
    expect(n.CardImpl ?? 0, 'Card').toBe(0);
    expect(n.Inspector ?? 0, 'Inspector').toBe(0);
    expect(n.LiveTitleField ?? 0, 'the details’ title, once per keystroke').toBeGreaterThanOrEqual(5);
    expect(n.LiveTitleField ?? 0).toBeLessThanOrEqual(10);
  });

  // r13-g5 (Robin N083/V408): the panel opens on the right – the board's left part stands, the columns narrow and move left; a
  // card of the third column moves under the pointer by more than a word (before: the whole board glided right)
  test('a double click on the title text marks the word under the pointer – fast (PC variant)', async ({ page }) => {
    const c = (await cardsInView(page)).find((k) => k.x > 700 && k.x < 1000 && /^[A-Za-zÄÖÜäöüß]{3,} \S/.test(k.title));
    expect(c, 'a card with a two-word title').toBeDefined();
    const first = c!.title.indexOf(' ');
    const p = await charsCenter(page, c!.id, 1, 2);
    await page.mouse.dblclick(p.x, p.y);
    const field = card(page, c!.id).locator('textarea');
    await expect(field).toBeFocused();
    // the card still lay under the pointer: the field's own double click marks the word – on Windows with its trailing space
    await expect.poll(async () => { const [s, e] = await selection(field); return s === 0 && (e === first || e === first + 1); }).toBe(true);
    // back to rest: Esc ends the edit, a second Esc closes the details (the board glides back)
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect.poll(() => sideState(page)).toBe('closed');
  });

  // R13-GK1-B4/B9 (L-42): where the second click lands depends on how far the card glided by then and on how long the page took
  // for the first click – red under load in two ways (no title field open after the second click; the second click behind the
  // text's end, selection [22,22] instead of [8,14]). So the slow case is a @timing twin: measured runs only, no retry.
  test('a slow double click on the title text while the card moves away under it marks the word it lands on (PC variant)', { tag: '@timing' }, async ({ page }) => {
    const c = (await cardsInView(page)).find((k) => k.x > 700 && k.x < 1000 && /^[A-Za-zÄÖÜäöüß]{3,} \S/.test(k.title));
    expect(c, 'a card with a two-word title').toBeDefined();
    const first = c!.title.indexOf(' ');
    const field = card(page, c!.id).locator('textarea');
    // slow: the first click opens the details, the card moves under the pointer; the second click lands elsewhere
    const q = await charsCenter(page, c!.id, first + 2, first + 3);
    const before = (await boxOf(card(page, c!.id))).x;
    // Playwright's clicks, the second 160 ms after the first was handled: the field of the first click stands by then. Stamped
    // clicks (timedMouse at 0 and 200 ms) reached the field before it took a double click – 5 of 5 a caret, no word (Sammelrunde
    // r13-gk1, timing-p10.log); the case measures this human rhythm, not a fixed window
    await page.mouse.click(q.x, q.y);
    await page.waitForTimeout(160);
    await page.mouse.click(q.x, q.y);
    // at the second click the card had glided on by several characters: the click no longer hit the letter it aimed at
    const moved = (await boxOf(card(page, c!.id))).x - before;
    expect(Math.abs(moved), 'the card moved away with the opening details').toBeGreaterThan(40);
    await page.waitForTimeout(500);
    await expect(field).toBeFocused();
    const end = (c!.title.slice(first + 1).search(/[^A-Za-zÄÖÜäöüß0-9_]/) + 1 || c!.title.length - first) + first;
    expect(await selection(field)).toEqual([first + 1, end]);
  });

  test('Esc discards the typing and ends the edit; the selection and the details stay, Delete then deletes the card; a second Esc closes the details', async ({ page }) => {
    const [a, b] = await cardsInView(page);
    await page.mouse.click(freeSurfaceOf(a).x, freeSurfaceOf(a).y);
    await expect(card(page, a.id).locator('textarea')).toBeFocused();
    await page.keyboard.type('zzz');
    await page.keyboard.press('Escape');
    await expect(cardField(page)).toHaveCount(0);
    await expect(card(page, a.id)).toHaveAttribute('aria-label', new RegExp(`^${a.title},.*ausgewählt`));
    await expect(detailsTitle(page)).toHaveText(a.title);
    expect(await sideState(page)).toBe('open');
    await page.keyboard.press('Delete');
    // r13-u4 (U-E9): Entf asks at the card or block, the second Entf confirms
    await expect(page.locator('[data-confirm="item"]')).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(card(page, a.id)).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('Element gelöscht');
    // the other card: Esc, Esc
    await page.waitForTimeout(400);
    const bNow = (await cardsInView(page)).find((k) => k.id === b.id)!;
    await page.mouse.click(freeSurfaceOf(bNow).x, freeSurfaceOf(bNow).y);
    await expect(card(page, b.id).locator('textarea')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(new RegExp(`\\?item=${b.id}$`));
    await page.keyboard.press('Escape');
    await expect(page).not.toHaveURL(/item=/);
    await expect.poll(() => sideState(page)).toBe('closed');
  });

  test('a right click on the title field of the card just clicked opens the element menu and saves the typing; Esc closes the menu, the focus is back on the card (P10-B2)', async ({ page }) => {
    const c = (await cardsInView(page))[0];
    await page.mouse.click(freeSurfaceOf(c).x, freeSurfaceOf(c).y);
    const field = card(page, c.id).locator('textarea');
    await expect(field).toBeFocused();
    await page.keyboard.type(' M');
    await page.waitForTimeout(400); // past the opening guard; the board has glided with the details
    await recordContextMenus(page);
    const f = await boxOf(field);
    await page.mouse.click(f.x + f.width / 2, f.y + f.height / 2, { button: 'right' });
    const menu = page.getByRole('menu', { name: /^Element: / });
    await expect(menu).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Löschen' })).toBeVisible();
    expect(await contextMenus(page)).toEqual([{ tag: 'TEXTAREA', prevented: true }]);
    // the menu took the focus: the field saved and ended
    await expect(cardField(page)).toHaveCount(0);
    await expect(card(page, c.id)).toHaveAttribute('aria-label', new RegExp(`^${escapeRe(c.title)} M,`));
    await expect(menu).toHaveAccessibleName(`Element: ${c.title} M`);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect.poll(() => focusedCard(page)).toBe(c.id);
    await expect(page).toHaveURL(new RegExp(`\\?item=${c.id}$`));
    // the menu's „Titel bearbeiten“ opens the field in the card again
    await page.mouse.click(f.x + f.width / 2, f.y + f.height / 2, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Titel bearbeiten' }).click();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(`${c.title} M`);
  });

  test('a click on another card saves the typing and edits that card at once; its checkbox toggles at once too', async ({ page }) => {
    const cards = await cardsInView(page);
    const a = cards[0];
    const b = cards.find((k) => Math.abs(k.x - a.x) > 100) ?? cards[1];
    await page.mouse.click(freeSurfaceOf(a).x, freeSurfaceOf(a).y);
    await expect(card(page, a.id).locator('textarea')).toBeFocused();
    await page.keyboard.type(' X');
    await page.waitForTimeout(500); // the details stand open, the board has glided
    const bNow = (await cardsInView(page, { top: 120 })).find((k) => k.id === b.id)!;
    await page.mouse.click(freeSurfaceOf(bNow).x, freeSurfaceOf(bNow).y);
    await expect(card(page, a.id)).toHaveAttribute('aria-label', new RegExp(`^${a.title} X,`));
    await expect(card(page, b.id).locator('textarea')).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`\\?item=${b.id}$`));
    await expect(detailsTitle(page)).toHaveText(b.title);
    // the checkbox of the card being edited: one click toggles it, the edit ends
    await page.locator(`${SCENE} [data-checkfor="${b.id}"]`).click();
    await expect(card(page, b.id)).toHaveAttribute('aria-label', /, erledigt/);
    await expect(page.getByRole('alert')).toContainText('Erledigt');
    await expect(cardField(page)).toHaveCount(0);
  });

  test('a click on free space saves the typing and closes the details (as before); the click on a head ends only the edit', async ({ page }) => {
    const a = (await cardsInView(page))[0];
    await page.mouse.click(freeSurfaceOf(a).x, freeSurfaceOf(a).y);
    await expect(card(page, a.id).locator('textarea')).toBeFocused();
    await page.keyboard.type(' Y');
    await page.waitForTimeout(500);
    const free = await freeCellPoint(page);
    await page.mouse.click(free.x, free.y);
    await expect(cardField(page)).toHaveCount(0);
    await expect(card(page, a.id)).toHaveAttribute('aria-label', new RegExp(`^${a.title} Y,`));
    await expect(page).not.toHaveURL(/item=/);
    await expect.poll(() => sideState(page)).toBe('closed');
  });

  test('the card being edited still drags from 4 px: the drop moves it and the typing is saved; a click with 2 px of jitter keeps editing', async ({ page }) => {
    const a = (await cardsInView(page))[0];
    await page.mouse.click(freeSurfaceOf(a).x, freeSurfaceOf(a).y);
    const field = card(page, a.id).locator('textarea');
    await expect(field).toBeFocused();
    await page.keyboard.type(' D');
    await page.waitForTimeout(500);
    // a click with a little jitter inside the field: it stays in the edit (caret placed, no lift)
    const f = await boxOf(field);
    await page.mouse.move(f.x + 6, f.y + f.height / 2);
    await page.mouse.down();
    await page.mouse.move(f.x + 8, f.y + f.height / 2);
    await page.mouse.up();
    await expect(field).toBeFocused();
    // the threshold itself (P10-B8): pressed on the card being edited, 3 px is no drag – no ghost, the field stays –, 5 px is
    const box = await boxOf(card(page, a.id));
    // r13-u4 (U-E8): the typing made the title write – a press on its text marks text now, so the pull starts at the rim (the
    // left padding, 6 px in from the edge): the card being edited still drags from there
    const from = { x: box.x + 6, y: box.y + box.height / 2 };
    const ghostShown = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].some((g) => Number(getComputedStyle(g).opacity) > 0.05));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 3, from.y);
    await page.waitForTimeout(120);
    expect(await ghostShown(), '3 px: no ghost').toBe(false);
    await expect(field, '3 px: the edit runs on').toBeFocused();
    await page.mouse.move(from.x + 5, from.y);
    await expect.poll(ghostShown, { message: '5 px: the card is lifted' }).toBe(true);
    // now on by one column (220 px to the right)
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(from.x + 5 + (box.width + 35) * (i / 20), from.y + 4 * (i / 20));
      await page.waitForTimeout(16);
    }
    await expect(cardField(page)).toHaveCount(0);
    await page.mouse.up();
    await page.waitForTimeout(900);
    const after = await boxOf(card(page, a.id));
    expect(after.x - box.x, 'moved one column on').toBeGreaterThan(box.width / 2);
    await expect(card(page, a.id)).toHaveAttribute('aria-label', new RegExp(`^${a.title} D,`));
  });

  test('„+ Aufgabe“ three times adds three „Neue Aufgabe“, the last one fully selected in its card; Esc and a click beside keep them', async ({ page }) => {
    await expect(newItems(page)).toHaveCount(0);
    // the same field three times – one cell (P10-B8: week and column of the three are compared below)
    const add3 = await addFieldInView(page);
    for (let i = 0; i < 3; i++) {
      await add3.click();
      await page.waitForTimeout(80);
    }
    await expect(newItems(page)).toHaveCount(3);
    const stored = () => page.evaluate(
      () =>
        new Promise<string[]>((resolve) => {
          const req = indexedDB.open('boardy');
          req.onsuccess = () => {
            const all = req.result.transaction('items', 'readonly').objectStore('items').getAll();
            all.onsuccess = () => resolve((all.result as { title: string; week: string; columnId: string }[]).filter((i) => i.title === 'Neue Aufgabe').map((i) => `${i.week}/${i.columnId}`));
          };
        }),
    );
    await expect.poll(async () => (await stored()).length, { message: 'three new items stored' }).toBe(3);
    const cells = await stored();
    expect(new Set(cells).size, `all in one cell (${cells.join(', ')})`).toBe(1);
    const field = cardField(page);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('Neue Aufgabe');
    expect(await selection(field)).toEqual([0, 'Neue Aufgabe'.length]);
    await page.keyboard.press('Escape');
    await expect(cardField(page)).toHaveCount(0);
    await expect(newItems(page)).toHaveCount(3);
    await expect(page.getByRole('alert')).not.toContainText('verworfen');
    // two quick clicks on the same field: two more – the second while the first new item is still being edited (nothing discards
    // it). The field moves down once the new card stands in the cell (P18-F1: a second click at the old spot hit that card), so the
    // second click goes to where the field is after the first item has rendered – the state, not a pause
    const add = await addFieldInView(page);
    const centre = async () => {
      const b = await boxOf(add);
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };
    const p = await centre();
    await page.mouse.click(p.x, p.y);
    await expect(newItems(page)).toHaveCount(4);
    await expect(cardField(page)).toBeFocused();
    const q = await centre();
    await page.mouse.click(q.x, q.y);
    await expect(newItems(page)).toHaveCount(5);
    await expect(cardField(page)).toBeFocused();
    const free = await freeCellPoint(page);
    await page.mouse.click(free.x, free.y);
    await expect(cardField(page)).toHaveCount(0);
    await expect(newItems(page)).toHaveCount(5);
  });

  test('with the details open, „+ Aufgabe“ switches them to the new item without gliding; its title stands there live', async ({ page }) => {
    const a = (await cardsInView(page))[0];
    await page.mouse.click(freeSurfaceOf(a).x, freeSurfaceOf(a).y);
    await expect.poll(() => sideState(page)).toBe('open');
    await page.waitForTimeout(600);
    const hull = page.locator('[data-side="details"]');
    const width = (await boxOf(hull)).width;
    const add = await addFieldInView(page);
    await add.click();
    await expect(cardField(page)).toHaveValue('Neue Aufgabe');
    await expect(page).not.toHaveURL(new RegExp(`item=${a.id}`));
    await expect(page).toHaveURL(/\?item=/);
    expect((await boxOf(hull)).width).toBe(width);
    await page.keyboard.type('Kontrolle P10');
    await expect(detailsTitle(page)).toHaveText('Kontrolle P10');
    await page.keyboard.press('Enter');
    await expect(page.locator(`${SCENE} [aria-label^="Kontrolle P10,"]`)).toHaveCount(1);
  });

  test('a done card keeps its struck-through, quieter title while the click edits it (P10-B3)', async ({ page }) => {
    const done = await page.evaluate(() => {
      for (const e of document.querySelectorAll('[data-tabscene="active"] [data-itemid][data-inline="1"]')) {
        if (!/, erledigt/.test(e.getAttribute('aria-label') ?? '')) continue;
        const r = e.getBoundingClientRect();
        const at = document.elementFromPoint(r.left + 10, r.bottom - 4);
        if (r.top > 200 && r.bottom < innerHeight - 160 && at && e.contains(at)) {
          const t = e.querySelector('[data-cardtitle]')!;
          const cs = getComputedStyle(t);
          return { id: e.getAttribute('data-itemid')!, x: r.left + 10, y: r.bottom - 4, color: cs.color, line: cs.textDecorationLine };
        }
      }
      return null;
    });
    expect(done, 'a done card in view').not.toBeNull();
    expect(done!.line).toContain('line-through');
    await page.mouse.click(done!.x, done!.y);
    const field = card(page, done!.id).locator('textarea');
    await expect(field).toBeFocused();
    const look = await field.evaluate((el) => ({ color: getComputedStyle(el).color, line: getComputedStyle(el).textDecorationLine }));
    expect(look, 'the same look as the title at rest').toEqual({ color: done!.color, line: expect.stringContaining('line-through') });
    await page.keyboard.press('Escape');
  });

  test('an edit started in the details’ own title: Enter and Esc hand the focus to the card, never the page – Delete then deletes it (Leitung 2026-10-21)', async ({ page }) => {
    const a = (await cardsInView(page))[0];
    await page.mouse.click(freeSurfaceOf(a).x, freeSurfaceOf(a).y);
    await expect(card(page, a.id).locator('textarea')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(cardField(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    // a click on the details' title text edits it there
    await detailsTitle(page).click();
    await expect(detailsTitleInput(page)).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type(' P');
    await page.keyboard.press('Enter');
    await expect(detailsTitleInput(page)).toHaveCount(0);
    await expect.poll(() => focusedCard(page)).toBe(a.id);
    await expect(card(page, a.id)).toHaveAttribute('aria-label', new RegExp(`^${escapeRe(a.title)} P,`));
    // and Esc (draft discarded): the focus on the card too, Delete deletes it; the details stay open until then
    await detailsTitle(page).click();
    await expect(detailsTitleInput(page)).toBeFocused();
    await page.keyboard.type('zz');
    await page.keyboard.press('Escape');
    await expect(detailsTitleInput(page)).toHaveCount(0);
    await expect.poll(() => focusedCard(page)).toBe(a.id);
    expect(await sideState(page)).toBe('open');
    await expect(card(page, a.id)).toHaveAttribute('aria-label', new RegExp(`^${escapeRe(a.title)} P,`));
    await page.keyboard.press('Delete');
    // r13-u4 (U-E9): Entf asks at the card or block, the second Entf confirms
    await expect(page.locator('[data-confirm="item"]')).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(card(page, a.id)).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('Element gelöscht');
  });
});

test.describe('r12s/p10 calendar 1440: the focus after an edit or a menu goes back to the block', { tag: ['@desktop', '@details', '@kalender'] }, () => {
  const block = (page: Page, id: string) => page.locator(`${SCENE} [data-calpage="current"] [data-itemid="${id}"]`);
  async function pickBlock(page: Page): Promise<string> {
    await gotoReady(page, '/calendar');
    const picked = await onScreen(page.locator(`${SCENE} [data-calpage="current"] [data-itemid]`), { inset: { top: 200, bottom: 20, right: 380 } });
    return (await picked.getAttribute('data-itemid'))!;
  }

  test('an edit in the details’ title: Enter and Esc hand the focus to the block (Leitung 2026-10-21)', async ({ page }) => {
    const id = await pickBlock(page);
    await block(page, id).click();
    // r13-u2 (U-E7): the click opens the block's detail card – the panel (and ?item=) comes with the key I
    // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
    await expect(page).toHaveURL(new RegExp(`item=${id}`));
    await page.waitForTimeout(500);
    await detailsTitle(page).click();
    await expect(detailsTitleInput(page)).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type(' K');
    await page.keyboard.press('Enter');
    await expect(detailsTitleInput(page)).toHaveCount(0);
    await expect.poll(() => focusedCard(page)).toBe(id);
    await detailsTitle(page).click();
    await expect(detailsTitleInput(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect.poll(() => focusedCard(page)).toBe(id);
    await expect(page).toHaveURL(new RegExp(`item=${id}`));
  });

  test('a right click on the title field of a block being edited opens the element menu; Esc closes it and the focus is back on the block (P10-B11)', async ({ page }) => {
    const id = await pickBlock(page);
    // r13-u2 (U-E7): where the calendar shows its card the double click writes the title there; with the panel open (I) the
    // block's own title field opens, as before (r13-u4: it writes at once)
    await block(page, id).click();
    // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
    await expect(page).toHaveURL(new RegExp(`item=${id}`));
    await page.waitForTimeout(500);
    await block(page, id).dblclick();
    const field = page.locator(`${SCENE} [data-itemid="${id}"] textarea`);
    await expect(field).toBeFocused();
    await page.waitForTimeout(400);
    const f = await boxOf(field);
    await page.mouse.click(f.x + f.width / 2, f.y + f.height / 2, { button: 'right' });
    const menu = page.getByRole('menu', { name: /^Element: / });
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect.poll(() => focusedCard(page)).toBe(id);
  });
});

// r14-sl1 (E19, Robin N235 Frage 4, L-78): at 1024 the details stand beside the board – no card lies under them; a card of the last
// column writes its own title as every other (überholt: P10-B1 „a card the overlay covers is edited in the overlay’s title“ for the
// board; the rule stays for the calendar's overlay)
test.describe('r12s/p10 one tap selects and edits, touch 1024 (details beside the board)', { tag: ['@tablet', '@details', '@board'] }, () => {
  // r13-kl1 (KL1-E6): these cases use the board’s details on the right as their setting (left: leiste-seite.spec.ts)
  test.beforeEach(async ({ page }) => {
    await boardPanelRight(page);
  });
  test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true });

  test.beforeEach(async ({ page }) => {
    await gotoReady(page, '/');
  });

  // r14-et (Robin N310 „Der erste Tipp schreibt, überall“, L-78): these five cases are back at r12s/p10's one tap; from r14-al1 until
  // then (E40 (2)) the first tap at the touch only selected and a second one edited
  test('a tap on a card beside the panel selects it, opens the panel beside the board and edits in the card with the caret at the end; typing stands live in the panel', async ({ page }) => {
    const c = (await cardsInView(page, { top: 150, bottom: 110 })).find(besideOverlay(page))!;
    await finger(page, freeSurfaceOf(c));
    await expect(page).toHaveURL(new RegExp(`\\?item=${c.id}$`));
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    const field = card(page, c.id).locator('textarea');
    await expect(field).toBeFocused();
    await page.waitForTimeout(300); // the opening tap's compatibility events have passed: the caret is still at the end
    expect(await selection(field)).toEqual([c.title.length, c.title.length]);
    await page.keyboard.type('!');
    await expect(detailsTitle(page)).toHaveText(`${c.title}!`);
  });

  test('r14-sl1: a tap on a card of the last column (where the panel will stand) edits its title in the card, caret at the end', async ({ page }) => {
    const c = (await cardsInView(page, { top: 150, bottom: 110 })).find(underOverlay(page))!;
    await finger(page, freeSurfaceOf(c));
    await expect(page).toHaveURL(new RegExp(`\\?item=${c.id}$`));
    const field = card(page, c.id).locator('textarea');
    await expect(field).toBeFocused();
    await expect(detailsTitleInput(page)).toHaveCount(0);
    await expect.poll(() => selection(field)).toEqual([c.title.length, c.title.length]);
    await page.keyboard.type('?');
    await page.keyboard.press('Enter');
    await expect(card(page, c.id)).toHaveAttribute('aria-label', new RegExp(`^${c.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\?,`));
  });

  test('r14-sl1: a card of the last column: Esc and Enter in its title hand the focus to the card – Delete then deletes it; a second Esc closes the panel', async ({ page }) => {
    const under = (await cardsInView(page, { top: 150, bottom: 110 })).filter(underOverlay(page));
    expect(under.length, 'a card in the last column').toBeGreaterThan(0);
    const a = under[0];
    const b = under[1] ?? a;
    await finger(page, freeSurfaceOf(a));
    const input = card(page, a.id).locator('textarea');
    await expect(input).toBeFocused();
    await page.keyboard.type('zz');
    await page.keyboard.press('Escape');
    await expect(cardField(page)).toHaveCount(0);
    await expect.poll(() => focusedCard(page)).toBe(a.id);
    await expect(detailsTitle(page)).toHaveText(a.title);
    await expect(page).toHaveURL(new RegExp(`\\?item=${a.id}$`));
    // the second Esc closes the panel
    await page.keyboard.press('Escape');
    await expect(page).not.toHaveURL(/item=/);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
    await page.waitForTimeout(400);
    // Enter saves and hands the focus to the card as well: Delete deletes it
    const bNow = (await cardsInView(page, { top: 150, bottom: 110 })).find((k) => k.id === b.id) ?? b;
    await finger(page, freeSurfaceOf(bNow));
    await expect(card(page, b.id).locator('textarea')).toBeFocused();
    await page.keyboard.type('!');
    await page.keyboard.press('Enter');
    await expect.poll(() => focusedCard(page)).toBe(b.id);
    await expect(card(page, b.id)).toHaveAttribute('aria-label', new RegExp(`^${escapeRe(b.title)}!,`));
    await page.keyboard.press('Delete');
    // r13-u4 (U-E9): Entf asks at the card or block, the second Entf confirms
    await expect(page.locator('[data-confirm="item"]')).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(card(page, b.id)).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('Element gelöscht');
  });

  // r14-gf3 (E1, Robin N215-3 „wenn man dann das wieder loslässt … dann ist er automatisch in der Detail-View der Aufgabe. Das ist
  // auch komplett unerwünscht“): released in place after the hold is a cancel at the touch – nothing selected, no edit, no details
  // (until then the long tap of rule D4 selected and edited). r14-mt (E26, Robin N235; L-78): … and the card's menu opens beside it
  test('holding a card still lifts it and a drag moves it (no edit); held and released in place it is a cancel – no selection, no edit, no details (N215-3), its menu opens (E26)', async ({ page }) => {
    const c = (await cardsInView(page, { top: 150, bottom: 110 })).find(besideOverlay(page))!;
    const from = freeSurfaceOf(c);
    const path = Array.from({ length: 12 }, (_, i) => ({ x: from.x, y: from.y + ((i + 1) * 90) / 12 }));
    await finger(page, from, { holdMs: 400, path });
    await page.waitForTimeout(900);
    await expect(cardField(page)).toHaveCount(0);
    expect((await boxOf(card(page, c.id))).y).toBeGreaterThan(c.y + 30);
    const now = (await cardsInView(page, { top: 120, bottom: 100 })).find((k) => k.id === c.id)!;
    await finger(page, freeSurfaceOf(now), { holdMs: 420 });
    await page.waitForTimeout(600);
    await expect(cardField(page)).toHaveCount(0);
    await expect(page).not.toHaveURL(/item=/);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
    await expect(page.getByRole('menu', { name: /^Element:/ })).toBeVisible();
    // back in its place
    expect(Math.abs((await boxOf(card(page, c.id))).y - now.y)).toBeLessThanOrEqual(1);
  });

  // r13-u0 (Robin N065, U-E5): at the touch a field rests invisible – a tap on a hidden one only shows it; then each tap adds one
  test('„+ Aufgabe“ three times by touch adds three „Neue Aufgabe“', async ({ page }) => {
    for (let i = 0; i < 3; i++) {
      const add = await addFieldInView(page);
      const b = await boxOf(add);
      if ((await faceOpacity(add)) < 0.5) {
        await finger(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
        await expect.poll(() => faceOpacity(add), 'the tap shows the field').toBe(1);
      }
      await finger(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
      await page.waitForTimeout(250);
    }
    await expect(newItems(page)).toHaveCount(3);
    await expect(cardField(page)).toHaveValue('Neue Aufgabe');
  });
});

test.describe('r12s/p10 iPad portrait 820: the details as a panel, not the route', { tag: ['@ipad', '@details'] }, () => {
  // r13-kl1 (KL1-E6): these cases use the board’s details on the right as their setting (left: leiste-seite.spec.ts)
  test.beforeEach(async ({ page }) => {
    await boardPanelRight(page);
  });
  test.beforeEach(async ({ page }) => {
    await gotoReady(page, '/');
  });

  test('a tap opens the details beside the board on the right (the address stays on the board) and edits in the card; typing stands live in the panel', { tag: '@smoke' }, async ({ page }) => {
    const c = (await cardsInView(page, { top: 150, bottom: 110 })).find(besideOverlay(page))!;
    await finger(page, freeSurfaceOf(c));
    await expect(page).toHaveURL(new RegExp(`/\\?item=${c.id}$`));
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    await expect(page.locator('[data-overlay="details"]'), 'r14-sl1: no overlay over the board').toHaveCount(0);
    await page.waitForTimeout(400);
    // r13-g5 (Robin N083/V408): at the right edge – r14-sl1 (E19): beside the board, the narrow stage
    expect(Math.round((await boxOf(hull(page))).x)).toBe(820 - PANEL_W);
    const field = card(page, c.id).locator('textarea');
    await expect(field).toBeFocused();
    expect(await selection(field)).toEqual([c.title.length, c.title.length]);
    await page.keyboard.type(' ok');
    await expect(detailsTitle(page)).toHaveText(`${c.title} ok`);
  });

  test('r14-sl1: a card of the last column is edited in its own title beside the panel; Esc hands the focus to the card, Delete deletes it', async ({ page }) => {
    const c = (await cardsInView(page, { top: 150, bottom: 110 })).find(underOverlay(page)) ?? (await cardsInView(page, { top: 150, bottom: 110 }))[0];
    await finger(page, freeSurfaceOf(c));
    await expect(card(page, c.id).locator('textarea')).toBeFocused();
    await expect(detailsTitleInput(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(cardField(page)).toHaveCount(0);
    await expect.poll(() => focusedCard(page)).toBe(c.id);
    await expect(page).toHaveURL(new RegExp(`\\?item=${c.id}$`));
    await page.keyboard.press('Delete');
    // r13-u4 (U-E9): Entf asks at the card or block, the second Entf confirms
    await expect(page.locator('[data-confirm="item"]')).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(card(page, c.id)).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('Element gelöscht');
  });
});

test.describe('r12s/p10 phone 390: the details stay a route', { tag: ['@mobile', '@details', '@handy'] }, () => {
  test.beforeEach(async ({ page }) => {
    await gotoReady(page, '/');
  });

  test('a tap opens the route without editing; „+“ three times (back in between) adds three „Neue Aufgabe“, each title opens fully selected and back keeps it', async ({ page }) => {
    // phone cards carry no data-itemid at the touch (the card's view is the button itself): a button with a card title is a card
    // (r14-ks: no grip to find it by any more)
    const first = await onScreen(page.locator('[data-mpage="2026-W41"] [role="button"]:has([data-cardtitle])'), { inset: { top: 160, bottom: 140 } });
    const fb = await boxOf(first);
    await page.touchscreen.tap(fb.x + 30, fb.y + fb.height / 2);
    await expect(page).toHaveURL(/\/item\//);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toMatch(/INPUT|TEXTAREA/);
    await page.goBack();
    await expect(page).not.toHaveURL(/\/item\//);
    for (let i = 0; i < 3; i++) {
      const fab = page.locator('[data-createfab="task"] [role="button"]');
      const b = await boxOf(fab);
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      const chip = page.getByRole('button', { name: /^Aufgabe in .* anlegen$/ }).first();
      await expect(chip).toBeVisible();
      await page.waitForTimeout(350);
      const cb = await boxOf(chip);
      await page.touchscreen.tap(cb.x + cb.width / 2, cb.y + cb.height / 2);
      await expect(page).toHaveURL(/\/item\//);
      const input = page.locator('[data-panel="details"] textarea[aria-label="Titel"]');
      await expect(input).toBeFocused();
      await expect.poll(() => input.evaluate((el) => [(el as HTMLInputElement).selectionStart, (el as HTMLInputElement).selectionEnd])).toEqual([0, 'Neue Aufgabe'.length]);
      await page.goBack();
      await expect(page).not.toHaveURL(/\/item\//);
      await page.waitForTimeout(400);
    }
    await expect(page.getByRole('alert')).not.toContainText('verworfen');
    await expect(page.locator('[data-mpage="2026-W41"] [role="button"][aria-label^="Neue Aufgabe,"]')).toHaveCount(3);
  });

  test('a new item’s title: typing replaces „Neue Aufgabe“, Enter saves it and ends the edit – the field does not open again (P10-B10)', async ({ page }) => {
    const fab = page.locator('[data-createfab="task"] [role="button"]');
    const b = await boxOf(fab);
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    const chip = page.getByRole('button', { name: /^Aufgabe in .* anlegen$/ }).first();
    await expect(chip).toBeVisible();
    await page.waitForTimeout(350);
    const cb = await boxOf(chip);
    await page.touchscreen.tap(cb.x + cb.width / 2, cb.y + cb.height / 2);
    await expect(page).toHaveURL(/\/item\//);
    const input = page.locator('[data-panel="details"] textarea[aria-label="Titel"]');
    await expect(input).toBeFocused();
    await page.keyboard.type('Arzt P10');
    await page.keyboard.press('Enter');
    await expect(input).toHaveCount(0);
    await expect(page.locator('[data-panel="details"] [aria-label^="Titel ändern"]')).toHaveText('Arzt P10');
    // still closed a moment later (before: the save cleared the fresh mark and the field opened again with the caret at the end)
    await page.waitForTimeout(600);
    await expect(input).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toMatch(/INPUT|TEXTAREA/);
  });
});
