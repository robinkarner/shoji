// r13-g5 (N083 V389; N095 V408
//): the board's element panel stands on the right – in flow from 1328 px (the hull after the board,
// flush with the window's right edge, the board's KW column and first head keep their x), as an overlay at 768–1327 px (at the
// right edge, sliding in from there and waiting beyond it when closed, rounded towards the board, its edge line on its left).
// A tap beside the overlay closes it and acts at its target. The library of „Editor & Dateien“ stays on the left (V408); the
// calendar's moved right in G6 (r13-g6.spec.ts), the pinboard's in G7 (r13-g7.spec.ts).
// Overturns Robin's earlier (N037, V060) for the board's element panel.
// Rest of the package: the board and the hull glide together (R13-G5-B1, r12-p08: no frame where the hull covers the last column –
// überholt durch r14-gl1, G-E8 Weg b, N367: the hull first, the board orders itself once it stands, r12-p08 `hullFirst`),
// a slow double click whose second press finds the card's own checkbox under the pointer edits the title (R13-G5-B2), a card at the
// right edge under the overlay is edited in the details' title (G5-E4), the touch board's „+“ pair stands beside the open overlay
// and glides with it (G5-E5), and opening and closing render each part as often as before (render probe with a counter-case).

import type { Locator, Page } from '@playwright/test';

import { boxOf, CLICK_HOLD_MS, expect, gotoReady, installRenderCounter, isTimingRun, onScreen, readRenderCount, startRenderCount, test, timedMouse, TIMING_TWINS } from './fixtures';
import { boardBesidePanel, boardPanelRight } from './leisteSeite';

// r13-kl1 (KL1-E6): the board cases of this spec use the board’s details on the right as their setting – the switch keeps
// them there (their left counterpart: leiste-seite.spec.ts)
test.beforeEach(async ({ page }) => {
  await boardPanelRight(page);
});

const SCENE = '[data-tabscene="active"]';
const hull = (page: Page): Locator => page.locator(`${SCENE} [data-side="details"]`);
const details = (page: Page): Locator => page.locator(`${SCENE} [data-panel="details"]`);
const overlay = (page: Page): Locator => page.locator(`${SCENE} [data-overlay="details"]`);
const inlineInput = (page: Page): Locator => page.getByRole('textbox', { name: 'Titel bearbeiten' });
/** The details' title field while it is edited there (G5-E4). */
const detailsTitleInput = (page: Page): Locator => page.locator('[data-panel="details"] textarea[aria-label="Titel"]');
const cardField = (page: Page): Locator => page.locator(`${SCENE} [data-itemid] textarea`);
const fabTask = (page: Page): Locator => page.locator(`${SCENE} [data-createfab="task"] [role="button"]`);
const fabPair = (page: Page): Locator => page.locator(`${SCENE} [data-createfab="pair"]`);
const hullWidth = async (page: Page): Promise<number> => Math.round((await boxOf(hull(page))).width);
/**
 * Renders of the cards while the panel opens and closes (render probe): the chosen card for its selection and its title edit;
 * none per frame (a glide has about 16).
 */
const CARD_RENDERS_OPEN = 2;
const CARD_RENDERS_CLOSE = 1;

/**
 * r14-sl1 (E17): the panel's narrow stage, 384 px from 768 to 1679 px – in the flow at 1440 and beside the board from 768 px
 * (überholt: 24 % of the window, 346 at 1440; the overlay 320 up to 1332).
 */
const PANEL_W = 384;
const PANEL_W_1440 = PANEL_W;

const touchProject = (): boolean => !!test.info().project.use.hasTouch;

/** A plain press as the project's pointer does it: a tap on touch, a click with the mouse – near the card's left edge. */
async function press(page: Page, target: Locator): Promise<void> {
  const b = await boxOf(target);
  const at = { x: b.x + Math.min(24, b.width / 4), y: b.y + b.height / 2 };
  if (touchProject()) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
}

/** A card fully in view and clear of the right panel (it stays visible beside the panel). */
async function cardLeftOfPanel(page: Page, panelW: number, skip: string[] = []): Promise<Locator> {
  const not = skip.map((id) => `:not([data-itemid="${id}"])`).join('');
  return onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]${not}`), { inset: { top: 230, bottom: 160, right: panelW + 24 } });
}

/** x of the board's KW column (the left edge of a visible week row) and of the first column head. */
async function boardLeftEdges(page: Page): Promise<{ row: number; head: number }> {
  const edges = await page.evaluate(() => {
    const sc = document.querySelector('[data-tabscene="active"]');
    // a week row whose top is in view (rows can be taller than the window)
    const row = [...(sc?.querySelectorAll('[data-boardweek]') ?? [])].find((r) => {
      const b = r.getBoundingClientRect();
      return b.height > 0 && b.top >= 100 && b.top < innerHeight - 100;
    });
    const head = sc?.querySelector('[aria-label^="Spalte "]');
    return { row: row ? row.getBoundingClientRect().left : NaN, head: head ? head.getBoundingClientRect().left : NaN };
  });
  expect(Number.isFinite(edges.row) && Number.isFinite(edges.head), 'a week row and a head in view').toBe(true);
  return edges;
}

/** A point on free board space: the KW column near the bottom of the window (the overlay listens for any press outside it). */
async function freeBoardPoint(page: Page): Promise<{ x: number; y: number }> {
  const p = await page.evaluate(() => {
    const sc = document.querySelector('[data-tabscene="active"]');
    const row = sc?.querySelector('[data-boardweek]');
    return row ? { x: row.getBoundingClientRect().left + 8, y: innerHeight - 60 } : null;
  });
  expect(p, 'the board is shown').not.toBeNull();
  return p!;
}

/** The window rectangle of the open element panel (in flow: the details inside the hull). */
async function panelBox(page: Page) {
  return boxOf(details(page));
}

/** Ends the title edit a click started (first Esc), then closes (second Esc) – r12s/p10. */
async function closeByEsc(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(120);
  if ((await page.locator(`${SCENE} [data-panel="details"]`).count()) > 0 && /item=/.test(page.url())) await page.keyboard.press('Escape');
}

test.describe('r13-g5: Element-Leiste rechts im Board – in flow (1440) @desktop', { tag: ['@board', '@details'] }, () => {
  test('the hull stands after the board, flush with the right window edge; KW column and first head keep their x; switching keeps it open; Esc closes to the right', async ({ page }) => {
    await gotoReady(page, '/');
    const vw = page.viewportSize()!.width;
    const before = await boardLeftEdges(page);
    const a = await cardLeftOfPanel(page, PANEL_W_1440);
    const aId = (await a.getAttribute('data-itemid'))!;
    await press(page, a);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    await expect(hull(page)).toHaveAttribute('data-sideedge', 'right');
    await expect.poll(async () => Math.round((await boxOf(hull(page))).width)).toBe(PANEL_W_1440);
    const h = await boxOf(hull(page));
    expect(Math.abs(h.x + h.width - vw), 'hull flush with the right window edge').toBeLessThanOrEqual(1);
    const p = await panelBox(page);
    expect(Math.abs(p.x - (vw - PANEL_W_1440)), 'details at the hull’s left edge').toBeLessThanOrEqual(1);
    expect(Math.abs(p.x + p.width - vw), 'details flush right').toBeLessThanOrEqual(1);
    // G5-E2: the edge line lies towards the board (on the panel's left), none at the window edge
    const borders = await details(page).evaluate((el) => {
      const s = getComputedStyle(el);
      return { left: s.borderLeftWidth, right: s.borderRightWidth };
    });
    expect(borders).toEqual({ left: '1px', right: '0px' });
    // G5-E6: the hull follows the board in the DOM (Tab reaches it after the view's content)
    const order = await hull(page).evaluate((el) => {
      const row = el.parentElement!;
      const kids = [...row.children];
      const main = kids.findIndex((k) => !!k.querySelector('[data-boardweek]'));
      return { main, hull: kids.indexOf(el) };
    });
    expect(order.main, 'the board comes first').toBeGreaterThanOrEqual(0);
    expect(order.hull, 'the hull after the board').toBeGreaterThan(order.main);
    // the board's left part stands still: the panel takes its room from the right
    const open = await boardLeftEdges(page);
    expect(Math.abs(open.row - before.row), 'KW column x').toBeLessThanOrEqual(1);
    expect(Math.abs(open.head - before.head), 'first head x').toBeLessThanOrEqual(1);

    // switching to another card keeps the panel open at its width
    await page.keyboard.press('Escape'); // ends the title edit the click opened in the card
    const b = await cardLeftOfPanel(page, PANEL_W_1440, [aId]);
    const bId = (await b.getAttribute('data-itemid'))!;
    await press(page, b);
    await expect(details(page)).toHaveAttribute('data-detailsitem', bId);
    expect(Math.round((await boxOf(hull(page))).width), 'no glide shut while switching').toBe(PANEL_W_1440);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');

    await closeByEsc(page);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
    await expect.poll(async () => Math.round((await boxOf(hull(page))).width)).toBe(0);
    const closed = await boardLeftEdges(page);
    expect(Math.abs(closed.row - before.row), 'KW column x after closing').toBeLessThanOrEqual(1);
    expect(Math.abs(closed.head - before.head), 'first head x after closing').toBeLessThanOrEqual(1);
  });

  test('the glide is the mirror of before: the hull grows from the right edge in frames, its content stands still at the window edge', async ({ page }) => {
    await gotoReady(page, '/');
    const vw = page.viewportSize()!.width;
    const a = await cardLeftOfPanel(page, PANEL_W_1440);
    // per frame: the hull's left and right edge and the details' right edge, from the click until it stands
    await page.evaluate(() => {
      const w = window as unknown as { __g5: { on: boolean; f: { hl: number; hr: number; dr: number }[] } };
      w.__g5 = { on: true, f: [] };
      const tick = () => {
        if (!w.__g5.on) return;
        const sc = document.querySelector('[data-tabscene="active"]');
        const h = sc?.querySelector('[data-side="details"]')?.getBoundingClientRect();
        const d = sc?.querySelector('[data-panel="details"]')?.getBoundingClientRect();
        w.__g5.f.push({ hl: h ? h.left : -1, hr: h ? h.right : -1, dr: d ? d.right : -1 });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await press(page, a);
    await expect.poll(async () => Math.round((await boxOf(hull(page))).width)).toBe(PANEL_W_1440);
    await page.waitForTimeout(100);
    const frames = await page.evaluate(() => {
      const w = window as unknown as { __g5: { on: boolean; f: { hl: number; hr: number; dr: number }[] } };
      w.__g5.on = false;
      return w.__g5.f;
    });
    const gliding = frames.filter((f) => f.hl > vw - PANEL_W_1440 + 0.5 && f.hl < vw - 0.5);
    expect(gliding.length, 'intermediate widths (the hull glides)').toBeGreaterThan(1);
    for (const f of frames.filter((g) => g.hr >= 0)) expect(Math.abs(f.hr - vw), 'the hull’s right edge stays at the window edge').toBeLessThanOrEqual(1);
    for (const f of frames.filter((g) => g.dr >= 0)) expect(Math.abs(f.dr - vw), 'the content stands still at the window edge').toBeLessThanOrEqual(1);
  });
  // R13-G5-B2: the board does not glide away any more – the card narrows under a pointer that stands still, and on a card of the
  // second column its own checkbox comes to lie where the first click hit the body. The guard takes that press (the user aimed
  // at the body): the title edit runs on, nothing is ticked off. A click beside the checkbox and then on it still ticks (r12-p08,
  // 1180: the pointer went there).
  test('a slow double click: the own checkbox comes under the still pointer as the card narrows – the second press edits the title, ticks nothing off', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]:not([aria-label*=", erledigt"])`), { inset: { top: 230, bottom: 160, left: 300, right: 680 } });
    const id = (await card.getAttribute('data-itemid'))!;
    const box = page.locator(`${SCENE} [data-checkfor="${id}"]`);
    const ringCentre = () =>
      box.evaluate((el) => {
        const r = ([...el.querySelectorAll<HTMLElement>('div')].find((d) => parseFloat(getComputedStyle(d).borderTopWidth) > 0) ?? el).getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      });
    const hitAt = (p: { x: number; y: number }) =>
      page.evaluate(({ x, y }) => {
        const el = document.elementFromPoint(x, y);
        return { check: el?.closest('[data-checkfor]')?.getAttribute('data-checkfor') ?? null, item: el?.closest('[data-itemid]')?.getAttribute('data-itemid') ?? null };
      }, p);
    // where the checkbox stands with the panel open: open once, read it, close again (r14-gl1, G-E8 Weg b: once the board has
    // ordered itself beside the standing panel)
    await press(page, card);
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    await boardBesidePanel(page);
    const at = await ringCentre();
    await closeByEsc(page);
    await expect.poll(() => hullWidth(page)).toBe(0);
    await page.waitForTimeout(300);
    expect(await hitAt(at), 'closed: the point lies on the card’s body').toEqual({ check: null, item: id });
    // the double click at that point: its second press is sent once the panel stands (its moment, 250 ms after the first, lies in
    // the past then – the guard judges by it, L-42), so the checkbox lies under it for certain
    const mouse = await timedMouse(page);
    await mouse.click(at.x, at.y, 0);
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    await boardBesidePanel(page);
    // (the checkbox is its own layer beside the card's body, not inside it)
    expect((await hitAt(at)).check, 'open: the own checkbox lies under the still pointer').toBe(id);
    await mouse.click(at.x, at.y, CLICK_HOLD_MS + 250, 2);
    await mouse.detach();
    await expect(inlineInput(page)).toBeFocused();
    await page.waitForTimeout(300);
    await expect(box).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('alert'), 'no toast „Erledigt“').toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`\\?item=${id}$`));
  });

  // Render probe (Abnahme; R13-G5-B3): opening and closing render the board for the relayout only, and the cards for their own
  // changes only – the one chosen (selection, title edit), none per frame; the counter-case is the panel itself (> 0 in the same
  // window). Measured as well at the production export (RENDERS=fenster, Nachweis).
  test('render probe: opening and closing render the board for the relayout only and the cards for their own changes, none per frame', async ({ page }) => {
    await installRenderCounter(page, ['Board', 'BoardScreen', 'DetailsSide', 'CardImpl', 'WeekRowImpl', 'CreateFab']);
    await gotoReady(page, '/');
    const a = await cardLeftOfPanel(page, PANEL_W_1440);
    await startRenderCount(page);
    await press(page, a);
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    await page.waitForTimeout(300);
    const open = await readRenderCount(page);
    expect(open.DetailsSide, `counter-case: the panel renders while it opens ${JSON.stringify(open)}`).toBeGreaterThan(0);
    expect(open.Board, `board renders while opening ${JSON.stringify(open)}`).toBeLessThanOrEqual(2);
    // the chosen card: its selection and its title edit; a glide has about 16 frames
    expect(open.CardImpl ?? 0, `card renders while opening ${JSON.stringify(open)}`).toBeLessThanOrEqual(CARD_RENDERS_OPEN);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    await startRenderCount(page);
    await page.keyboard.press('Escape');
    await expect.poll(() => hullWidth(page)).toBe(0);
    await page.waitForTimeout(300);
    const close = await readRenderCount(page);
    expect(close.DetailsSide, `counter-case: the panel renders while it closes ${JSON.stringify(close)}`).toBeGreaterThan(0);
    expect(close.Board, `board renders while closing ${JSON.stringify(close)}`).toBeLessThanOrEqual(2);
    expect(close.CardImpl ?? 0, `card renders while closing ${JSON.stringify(close)}`).toBeLessThanOrEqual(CARD_RENDERS_CLOSE);
  });
});

// r14-sl1 (E19, N235 Frage 4, L-78): from 768 px the board's panel stands beside it – on the right the hull after
// the board, the board gives its room from the right. Überholt – the overlay at the right edge
// over the board, a card under it edited in the details' title (G5-E4), the „+“ shifted by the overlay's width (G5-E5).

/** 768–1327 px (r14-sl1): the panel stands at the right edge in the flow; the board's left part stays, it gives room from the right. */
async function besideCase(page: Page): Promise<void> {
  await gotoReady(page, '/');
  const vw = page.viewportSize()!.width;
  const a = await cardLeftOfPanel(page, PANEL_W);
  const aId = (await a.getAttribute('data-itemid'))!;
  await press(page, a);
  await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
  await expect(hull(page)).toHaveAttribute('data-sideedge', 'right');
  await expect(overlay(page), 'no overlay over the board').toHaveCount(0);
  await expect.poll(() => hullWidth(page)).toBe(PANEL_W);
  const h = await boxOf(hull(page));
  expect(Math.abs(h.x + h.width - vw), 'hull flush with the right window edge').toBeLessThanOrEqual(1);
  // the details' edge line on their left, towards the board
  const look = await details(page).evaluate((el) => ({ dl: getComputedStyle(el).borderLeftWidth, dr: getComputedStyle(el).borderRightWidth }));
  expect({ left: look.dl, right: look.dr }).toEqual({ left: '1px', right: '0px' });
  // the board ends left of the panel: its scroll area (what shows of it; further columns scroll sideways) before the hull
  const area = await boxOf(page.locator(`${SCENE} [data-laneclip="1"]`).filter({ has: page.locator('[data-boardweek]') }).first());
  expect(area.x + area.width, 'the board ends before the panel').toBeLessThanOrEqual(h.x + 1);

  // a tap on another card beside the panel chooses it; the panel stays and shows it
  await page.keyboard.press('Escape'); // ends a title edit the press started in the card
  await page.waitForTimeout(350);
  if ((await hull(page).getAttribute('data-sidestate')) !== 'open') await press(page, a);
  // (wholly left of the panel – at 820 the one column beside it reaches up to the panel's edge)
  const b = await cardLeftOfPanel(page, PANEL_W - 24, [aId]);
  const bId = (await b.getAttribute('data-itemid'))!;
  await press(page, b);
  await expect(page).toHaveURL(new RegExp(`\\?item=${bId}$`));
  await expect(details(page)).toHaveAttribute('data-detailsitem', bId);
  await closeByEsc(page);
  await expect(page).not.toHaveURL(/item=/);
  await expect.poll(() => hullWidth(page), { message: 'shut to the right' }).toBe(0);
}

test.describe('r13-g5: Element-Leiste rechts neben dem Board (1024, iPad 820)', { tag: ['@board', '@details'] }, () => {
  test('r14-sl1: the panel stands at the right edge in the flow, the board beside it; another card switches it; Esc closes it', { tag: ['@tablet', '@ipad'] }, async ({ page }) => {
    await besideCase(page);
  });
});

test.describe('r13-g5: Element-Leiste rechts neben dem Board, iPad quer (1180)', { tag: ['@board', '@details'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 } });
  test('r14-sl1: the panel stands at the right edge in the flow at 1180 × 820 touch as well', { tag: '@ipad' }, async ({ page }) => {
    await besideCase(page);
  });
});

/** r14-sl1 (E19): beside the board a card at its right edge writes its own title (überholt: under the overlay in the details, G5-E4). */
async function titlePlaceCase(page: Page): Promise<void> {
  await gotoReady(page, '/');
  const card = await cardLeftOfPanel(page, PANEL_W + 8);
  const id = (await card.getAttribute('data-itemid'))!;
  await press(page, card);
  await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
  await expect(details(page)).toHaveAttribute('data-detailsitem', id);
  // r14-et (N310, L-78): at the touch too the first tap writes in the card (the second one from r14-al1 until then, E40 (2))
  await expect(page.locator(`${SCENE} [data-itemid="${id}"] textarea`), 'the title is edited in the card').toBeFocused();
  await expect(detailsTitleInput(page)).toHaveCount(0);
  await expect(cardField(page)).toHaveCount(1);
}

/**
 * G5-E5 – r14-sl1: the touch board's „+“ pair stays at the board's bottom right corner beside the open panel – it moves left with the
 * board's edge as the hull glides (intermediate places, no jump) – usable, and creates beside the chosen card while the details stay
 * open on the new item; closed, it is back at the right edge.
 */
async function fabCase(page: Page): Promise<void> {
  await gotoReady(page, '/');
  const vw = page.viewportSize()!.width;
  await expect(fabTask(page)).toHaveCount(1);
  const rest = await boxOf(fabPair(page));
  expect(rest.x + rest.width, 'closed: the pair at the right edge').toBeGreaterThan(vw - 40);
  const a = await cardLeftOfPanel(page, PANEL_W + 8);
  const aId = (await a.getAttribute('data-itemid'))!;
  await page.evaluate(() => {
    const w = window as unknown as { __g5f: { on: boolean; f: number[] } };
    w.__g5f = { on: true, f: [] };
    const tick = () => {
      if (!w.__g5f.on) return;
      const el = document.querySelector('[data-tabscene="active"] [data-createfab="pair"]');
      if (el) w.__g5f.f.push(Math.round(el.getBoundingClientRect().right));
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await press(page, a);
  await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
  await expect.poll(() => hullWidth(page)).toBe(PANEL_W);
  await page.waitForTimeout(400);
  const rights = await page.evaluate(() => {
    const w = window as unknown as { __g5f: { on: boolean; f: number[] } };
    w.__g5f.on = false;
    return w.__g5f.f;
  });
  const h = await boxOf(hull(page));
  // r14-al1 (E48, L-78 mit N214-12): one „+“, no „Termin“ beside it
  await expect(page.locator(`${SCENE} [data-createfab="event"]`)).toHaveCount(0);
  for (const button of [fabTask(page)]) {
    const b = await boxOf(button);
    expect(b.x + b.width, 'the button lies beside the panel').toBeLessThanOrEqual(h.x);
    const hit = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-createfab]'), { x: b.x + b.width / 2, y: b.y + b.height / 2 });
    expect(hit, 'nothing lies over the button').toBe(true);
  }
  const r0 = Math.round(rest.x + rest.width);
  const r1 = r0 - PANEL_W;
  expect(Math.abs(rights[rights.length - 1] - r1), `left by the panel's width (${rights.join(' ')})`).toBeLessThanOrEqual(1);
  // it only ever moves left, with the board's edge. How many frames show it on the way depends on the load: only the @timing twin
  // counts them (Sammelrunde Los 1.0.2-D, R14-C-N1; before, one place on the way under load was red)
  for (let i = 1; i < rights.length; i++) expect(rights[i], `only to the left (${rights.join(' ')})`).toBeLessThanOrEqual(rights[i - 1] + 1);
  if (isTimingRun()) expect(new Set(rights.filter((r) => r > r1 + 1 && r < r0 - 1)).size, `the pair moves with the board's edge (${rights.join(' ')})`).toBeGreaterThan(1);
  // a press creates beside the chosen card; the details stay open on the new item (r13-u0). r14-al1 (E48): the „+“ opens the sheet
  // „Neu“ with the card's column, „Aufgabe“ creates
  await page.keyboard.press('Escape'); // ends the title edit the press opened in the card (r14-et, N310, L-78)
  await page.waitForTimeout(150);
  const fb = await boxOf(fabTask(page));
  await page.touchscreen.tap(fb.x + fb.width / 2, fb.y + fb.height / 2);
  const sheet = page.getByRole('dialog', { name: 'Neu', exact: true });
  await expect(sheet).toBeVisible();
  const ab = await boxOf(sheet.getByRole('button', { name: /^Aufgabe in .+, KW \d+ anlegen$/ }));
  await page.touchscreen.tap(ab.x + ab.width / 2, ab.y + ab.height / 2);
  await expect(page).not.toHaveURL(new RegExp(`\\?item=${aId}$`));
  await expect(page).toHaveURL(/\?item=/);
  await expect(hull(page), 'the details stay open on the new item').toHaveAttribute('data-sidestate', 'open');
  await expect(page.locator(`${SCENE} [data-itemid][aria-label^="Neue Aufgabe,"]`)).toHaveCount(1);
  // closed: back at the right edge
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  if ((await hull(page).getAttribute('data-sidestate')) === 'open') await page.keyboard.press('Escape');
  await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
  await expect.poll(async () => Math.round((await boxOf(fabPair(page))).x)).toBe(Math.round(rest.x));
}

test.describe('r13-g5: a card at the right edge beside the panel writes its own title (r14-sl1)', { tag: ['@board', '@details'] }, () => {
  test('1024 and iPad 820: a card beside the right panel writes in the card (überholt: under the overlay in the details)', { tag: ['@tablet', '@ipad'] }, async ({ page }) => {
    await titlePlaceCase(page);
  });
});

test.describe('r13-g5: a card beside the right panel, iPad quer (1180)', { tag: ['@board', '@details'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 } });
  test('1180 × 820 touch: a card beside the right panel writes in the card', { tag: '@ipad' }, async ({ page }) => {
    await titlePlaceCase(page);
  });
});

test.describe('r13-g5: the touch „+“ beside the open panel (G5-E5)', { tag: ['@board', '@details'] }, () => {
  for (const twin of TIMING_TWINS) test(twin.title('iPad 820: the pair moves left with the board’s edge, stays usable and creates beside the chosen card'), twin.details({ tag: '@ipad' }), async ({ page }) => {
    await fabCase(page);
  });
});

test.describe('r13-g5: the touch „+“ beside the open panel, iPad quer (1180)', { tag: ['@board', '@details'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 } });
  for (const twin of TIMING_TWINS) test(twin.title('1180 × 820 touch: the pair moves left with the board’s edge, stays usable and creates beside the chosen card'), twin.details({ tag: '@ipad' }), async ({ page }) => {
    await fabCase(page);
  });
});

/** The board's scroll area (the scrolling ancestor of its lanes): offsets, extents and its right edge on screen. */
async function boardArea(page: Page): Promise<{ left: number; maxLeft: number; right: number }> {
  return page.evaluate((scene) => {
    let n = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`)!.parentElement;
    while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
    const r = n!.getBoundingClientRect();
    return { left: n!.scrollLeft, maxLeft: n!.scrollWidth - n!.clientWidth, right: r.left + n!.clientWidth };
  }, SCENE);
}

async function setBoardScroll(page: Page, left: number): Promise<void> {
  await page.evaluate(
    ({ scene, l }) => {
      let n = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`)!.parentElement;
      while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
      n!.scroll({ left: l, behavior: 'auto' });
    },
    { scene: SCENE, l: left },
  );
  await page.waitForTimeout(250);
}

/** The right edge's shadow (r12s/p11): its place and whether it shows (columns lie beyond the edge). */
async function endShadow(page: Page): Promise<{ x: number; opacity: number }> {
  return page.evaluate((scene) => {
    const end = document.querySelector<HTMLElement>(`${scene} [data-edgeend]`)!;
    return { x: end.getBoundingClientRect().left, opacity: Number(getComputedStyle(end.firstElementChild as HTMLElement).opacity) };
  }, SCENE);
}

// Anf. 5 (edges of the board beside the in-flow panel): eight columns scroll sideways beside the open panel – the end shadow stands
// at the board's own right edge (beside the hull), a card held at that edge scrolls the board (Rand-Verweilen), and closing the
// panel at the end of the scroll glides back without a gap (P11-B6)
test.describe('r13-g5: the board’s edges beside the panel on the right (eight columns, 1440) @desktop', { tag: ['@board', '@details', '@spalten'] }, () => {
  test('end shadow at the board’s right edge, the edge dwell scrolls while a card is held there, closing at the end glides back', async ({ page }) => {
    await gotoReady(page, '/?seed=42&cols=8&perCell=3');
    const first = await cardLeftOfPanel(page, PANEL_W_1440 + 200);
    await press(page, first);
    await page.keyboard.press('Escape'); // ends the title edit the click opened
    await expect.poll(() => hullWidth(page)).toBe(PANEL_W_1440);
    await page.waitForTimeout(300);
    const hullLeft = (await boxOf(hull(page))).x;
    let area = await boardArea(page);
    expect(area.maxLeft, 'eight columns overflow beside the panel').toBeGreaterThan(200);
    expect(area.right, 'the board ends where the hull begins').toBeLessThanOrEqual(hullLeft + 0.5);
    let shadow = await endShadow(page);
    expect(Math.abs(shadow.x - area.right), 'the end shadow at the board’s right edge, beside the hull').toBeLessThanOrEqual(1);
    expect(shadow.opacity, 'columns lie beyond the edge').toBe(1);

    // a card held at the board's right edge (beside the hull) scrolls it sideways
    const held = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 260, bottom: 160, left: 120, right: PANEL_W_1440 + 300 } });
    const hb = await boxOf(held);
    const from = { x: hb.x + 30, y: hb.y + hb.height / 2 };
    const to = { x: area.right - 10, y: from.y };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 24; i++) {
      await page.mouse.move(from.x + ((to.x - from.x) * i) / 24, from.y);
      await page.waitForTimeout(16);
    }
    const startLeft = (await boardArea(page)).left;
    for (let i = 0; i < 60 && (await boardArea(page)).left < startLeft + 150; i++) {
      await page.mouse.move(to.x + (i % 2), to.y);
      await page.waitForTimeout(30);
    }
    expect((await boardArea(page)).left - startLeft, 'the board scrolled while the card was held at its right edge').toBeGreaterThan(150);
    // released there: it lands in the column under the pointer (the selection and the panel stay)
    await page.mouse.up();
    await page.waitForTimeout(600);

    // at the end the shadow is gone; closing the panel there lets the board glide back to its new end – no gap at the right
    area = await boardArea(page);
    await setBoardScroll(page, area.maxLeft);
    shadow = await endShadow(page);
    expect(shadow.opacity, 'at the end: nothing beyond the edge').toBe(0);
    const lastBefore = await page.evaluate((scene) => {
      const lanes = [...document.querySelectorAll(`${scene} [data-boardlane]`)];
      return lanes[lanes.length - 1].getBoundingClientRect().right;
    }, SCENE);
    expect(lastBefore, 'the last column ends inside the board').toBeLessThanOrEqual(area.right + 1);
    await page.keyboard.press('Escape');
    if (/item=/.test(page.url())) await page.keyboard.press('Escape');
    await expect.poll(() => hullWidth(page)).toBe(0);
    await page.waitForTimeout(500);
    const closed = await boardArea(page);
    expect(closed.left, 'scrolled to the new end, not beyond').toBeLessThanOrEqual(closed.maxLeft + 1);
    const lastAfter = await page.evaluate((scene) => {
      const lanes = [...document.querySelectorAll(`${scene} [data-boardlane]`)];
      return lanes[lanes.length - 1].getBoundingClientRect().right;
    }, SCENE);
    expect(closed.right - lastAfter, 'no gap beside the last column').toBeLessThanOrEqual(40);
    expect(lastAfter, 'the last column inside the board').toBeLessThanOrEqual(closed.right + 1);
  });
});

// r13-g6 (G6-E1), r13-g7 (G7-E1): the calendar and the pinboard moved to the right in their packages – their cases here check that
// now (the mirror of before)
test.describe('r13-g5: the library keeps the left edge – the calendar and the pinboard on the right since G6 and G7 @desktop', { tag: ['@details', '@kalender', '@pinnwand', '@dokument'] }, () => {
  test('„Editor & Dateien“: the library stands in flow on the left', async ({ page }) => {
    await page.goto('/dateien');
    const library = page.locator(`${SCENE} [data-library="1"]`);
    await expect(library).toBeVisible({ timeout: 60_000 });
    await expect(hull(page)).toHaveAttribute('data-sideedge', 'left');
    const lib = await boxOf(library);
    expect(Math.round(lib.x)).toBe(0);
  });

  test('calendar: the details open on the right (r13-g6), the tray stays on the left', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const block = await onScreen(page.locator(`${SCENE} [data-calpage="current"] [data-itemid][data-calhover]`), { inset: { top: 260, bottom: 40, right: 420 } });
    await block.click();
    await expect(page.locator(`${SCENE} [data-detailcard]`)).toHaveCount(1);
    // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    await expect(hull(page)).toHaveAttribute('data-sideedge', 'right');
    await expect.poll(async () => Math.round((await boxOf(hull(page))).width)).toBe(PANEL_W_1440);
    expect(Math.round((await boxOf(hull(page))).x)).toBe(1440 - PANEL_W_1440);
    // the tray: r14-ka2 (E15, L-78) at 1440 the bar keeps 115 px a day beside the details and stays open on the left (überholt:
    // „with the band axis it has no room … the button at the head's front“)
    expect((await boxOf(page.locator(`${SCENE} [data-calside="open"]`))).x).toBeLessThanOrEqual(1);
    const borders = await details(page).evaluate((el) => {
      const s = getComputedStyle(el);
      return { left: s.borderLeftWidth, right: s.borderRightWidth };
    });
    expect(borders).toEqual({ left: '1px', right: '0px' });
  });

  // r13-g7 (G7-E1): the pinboard moved to the right in its package – its case here checks that now (the mirror of before)
  test('pinboard: the overlay opens on the right (r13-g7)', async ({ page }) => {
    await page.goto('/pinnwand');
    const card = page.locator(`${SCENE} [data-canvascard]`);
    await expect.poll(() => card.count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(1);
    const one = await onScreen(card, { inset: { top: 120, right: 380, bottom: 40 } });
    await one.click({ position: { x: 20, y: 20 } });
    await expect(one).toHaveAttribute('data-chosen', '1');
    await page.keyboard.press('i');
    const ov = page.locator('[data-overlay="details"][data-overlaystate="open"]');
    await expect(ov).toHaveAttribute('data-overlayedge', 'right');
    await expect.poll(async () => Math.round((await boxOf(ov)).x)).toBe(1440 - PANEL_W_1440);
  });
});
