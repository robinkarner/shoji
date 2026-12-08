// r13-g7 (Robin N083 V389: „auf aufnhemen präfereenz element seitenmenü (vorallem pc/ipad) bitte rechts.“; N095 V408: „Nur die
// Element-Leiste (Empfehlung)“): the pinboard's details panel stands on the right like the board's and the calendar's (G7-E1) – an
// overlay at every width from 768 px, for item, note and document cards alike, its edge line towards the surface.
// The camera is mirrored (G7-E2): a chosen card more than half under the panel is freed once the double-click window has passed –
// its right edge 24 px left of the panel (± 1 px), the same zoom, nothing moves vertically; a card wider than the room left of the
// panel less 2 × 24 px shows its left edge 24 px from the left edge instead. „Anzeigen“ from another view and the key I follow the
// same rule (G7-E3). A click on a card beside the panel moves nothing. After the freeing the card's „⋯“, its width grip and its
// connection points are reachable beside the panel (requirement 4). desktop 1440 × 900 (mouse) and the iPad in landscape
// 1180 × 820 (touch).

import type { Locator, Page } from '@playwright/test';

import { boxOf, type CanvasCamera, expect, gotoReady, openCanvasAt, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-canvascard="${id}"]`);
const overlay = (page: Page): Locator => page.locator(`${SCENE} [data-overlay="details"][data-overlaystate="open"]`);
const surface = (page: Page): Locator => page.locator(`${SCENE} [data-canvas]`);
const NOTE = (n: number) => `canvas-allgemein~doc~note-0${n}`;
const DOC = (n: number) => `canvas-allgemein~doc~lib-${n}`;
/** r14-sl1 (E17): the panel's narrow stage – 384 at 1440 and at 1180 (überholt: 24 % of 1440 = 346, at least 320 at 1180). */
const PANEL_W = { 1440: 384, 1180: 384 } as const;
/** G7-E2: the gap beside the panel and from the left edge, screen px. */
const GAP = 24;

const camera = (page: Page): Promise<CanvasCamera> => page.evaluate(() => (window as unknown as { __appCanvas: { camera(): CanvasCamera } }).__appCanvas.camera());
const touchProject = (): boolean => !!test.info().project.use.hasTouch;

/** The faces have settled (nothing staged any more) and two frames painted. */
async function settle(page: Page): Promise<void> {
  await page.waitForFunction(() => (window as unknown as { __appCanvas?: { pendingFaces(): number } }).__appCanvas?.pendingFaces() === 0, null, { timeout: 30_000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/**
 * The pinboard at `cam` (the remembered view); with `chosen` the address ?card= opens the panel for it without a camera move.
 * Returns the camera as the app placed it.
 */
async function openAt(page: Page, cam: CanvasCamera, chosen?: string): Promise<CanvasCamera> {
  // at 300 % the culling mounts the cards within one screen around the view only
  await openCanvasAt(page, cam, cam.zoom > 1 ? 2 : 12);
  if (chosen) {
    await page.goto(`/pinnwand?card=${encodeURIComponent(chosen)}`);
    await expect(overlay(page)).toBeVisible({ timeout: 60_000 });
  }
  await expect.poll(async () => (await camera(page)).zoom, { timeout: 30_000 }).toBeCloseTo(cam.zoom, 6);
  await settle(page);
  const now = await camera(page);
  expect(Math.abs(now.x - cam.x) + Math.abs(now.y - cam.y), 'the remembered view, no flight').toBeLessThan(0.01);
  return now;
}

/**
 * A press as the project's pointer does it, at `dx`/`dy` inside the card's box. Without `dx` a note is pressed 36 px from its
 * right edge – beside its list (R13-G7-B5: at 30 px the press hit note 4's checkbox and ticked „Fahrrad zur Werkstatt“ on the way).
 */
async function pressCard(page: Page, id: string, dx?: number, dy = 20): Promise<void> {
  const b = await boxOf(card(page, id));
  const x = b.x + (dx ?? (id.includes('~doc~note-') ? b.width - 36 : 30));
  if (touchProject()) await page.touchscreen.tap(x, b.y + dy);
  else await page.mouse.click(x, b.y + dy);
}

/** The ticked boxes of a card's list (a press to open it must not tick one). */
const ticked = (page: Page, id: string) => card(page, id).locator('[role="checkbox"][aria-checked="true"]').count();

/** The card's details through its menu („⋯ › Details“ at touch, the right click's menu with the mouse). */
async function openDetails(page: Page, id: string): Promise<void> {
  if (touchProject()) {
    await pressCard(page, id);
    const more = page.locator(`${SCENE} [data-cardmenu="${id}"]`).getByRole('button');
    await expect(more).toBeVisible();
    await page.waitForTimeout(400); // the tap's own window (a press right after it counts as its second half)
    await more.tap();
    await page.getByRole('menuitem', { name: /^Details/ }).tap();
  } else {
    await card(page, id).click({ button: 'right', position: { x: 30, y: 20 } });
    await page.getByRole('menuitem', { name: /^Details/ }).click();
  }
  await expect(overlay(page)).toBeVisible();
}

/** The open overlay stands at the window's right edge (its place once it has glided in). */
async function expectOverlayRight(page: Page, width: number): Promise<{ x: number; width: number }> {
  const vw = page.viewportSize()!.width;
  await expect(overlay(page)).toHaveAttribute('data-overlayedge', 'right');
  await expect.poll(async () => Math.round((await boxOf(overlay(page))).x), { message: 'the overlay at the right edge' }).toBe(vw - width);
  const box = await boxOf(overlay(page));
  expect(Math.round(box.width)).toBe(width);
  return box;
}

/** The card's right edge settles `GAP` px left of the panel (± 1 px). */
async function expectBesidePanel(page: Page, id: string, panelX: number): Promise<void> {
  await expect.poll(async () => Math.abs((await boxOf(card(page, id))).x + (await boxOf(card(page, id))).width - (panelX - GAP)), { message: 'right edge 24 px left of the panel', timeout: 5000 }).toBeLessThanOrEqual(1);
  // the flight has ended: two reads a frame apart agree
  await settle(page);
  const b = await boxOf(card(page, id));
  expect(Math.abs(b.x + b.width - (panelX - GAP)), 'right edge 24 px left of the panel, at rest').toBeLessThanOrEqual(1);
}

/** Whether the point hits the card's own controls (not the panel above them). */
async function hitsControls(page: Page, id: string, p: { x: number; y: number }): Promise<boolean> {
  return page.evaluate(
    ({ scene, id, x, y }) => {
      const at = document.elementFromPoint(x, y);
      return !!at && !!at.closest(`${scene} [data-cardcontrols="${CSS.escape(id)}"]`) && !at.closest('[data-overlay="details"]');
    },
    { scene: SCENE, id, ...p },
  );
}
const centreOf = async (l: Locator) => {
  const b = await boxOf(l);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

/**
 * Requirement 4: after the freeing its „⋯“ and its width pill lie beside the panel. r14-pw (E27, L-78): the right pill again
 * (überholt: r13-gk4's ONE corner grip; before it „its width grip and its connection points“) – the press on the pill goes to its
 * band; no points – the points belong to the tool „Pfeil“, which lets go of the choice (and so of the panel).
 */
async function expectControlsReachable(page: Page, id: string, panelX: number): Promise<void> {
  const controls = page.locator(`${SCENE} [data-cardcontrols="${id}"]`);
  const more = page.locator(`${SCENE} [data-cardmenu="${id}"]`).getByRole('button');
  const grip = controls.locator('[data-grippill="width"]');
  await expect(more).toBeVisible();
  await expect(grip).toBeVisible();
  await expect(controls.locator('[data-grip="corner"]'), 'no corner grip (E27)').toHaveCount(0);
  expect((await boxOf(more)).x + (await boxOf(more)).width, '„⋯“ left of the panel').toBeLessThanOrEqual(panelX + 0.5);
  expect((await boxOf(grip)).x + (await boxOf(grip)).width, 'the width pill left of the panel').toBeLessThanOrEqual(panelX + 0.5);
  expect(await hitsControls(page, id, await centreOf(more)), '„⋯“ takes the press').toBe(true);
  expect(await hitsControls(page, id, await centreOf(grip)), 'the width band takes the press').toBe(true);
  if (!touchProject()) {
    const c = await centreOf(page.locator(`${SCENE} [data-canvascard="${id}"]`));
    await page.mouse.move(c.x, c.y);
  }
  await expect(controls.locator('[data-edgepoint]'), 'no points at the chosen card (N187)').toHaveCount(0);
  // and the „⋯“ opens the card menu beside the panel
  if (touchProject()) await more.tap();
  else await more.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
}

/**
 * G7-E1: item, note and document cards open their details on the right; the chosen card keeps its place (it lies beside the
 * panel, nothing is freed). cam: every card of the case left of the panel's place.
 */
async function overlayForEveryKind(page: Page, at: CanvasCamera, width: number): Promise<void> {
  const cam = await openAt(page, at);
  const item = (await page.locator(`${SCENE} [data-canvascard][data-cardkind="item"]`).first().getAttribute('data-canvascard'))!;
  for (const id of [NOTE(4), DOC(3), item]) {
    const before = await boxOf(card(page, id));
    const tickedBefore = await ticked(page, id);
    expect(before.x + before.width, `${id} left of the panel's place`).toBeLessThan(page.viewportSize()!.width - width);
    await openDetails(page, id);
    await expectOverlayRight(page, width);
    if (id === item) {
      // the item's details draw their edge line on their left, towards the surface
      const borders = await overlay(page)
        .locator('[data-panel="details"]')
        .evaluate((el) => {
          const s = getComputedStyle(el);
          return { left: s.borderLeftWidth, right: s.borderRightWidth };
        });
      expect(borders).toEqual({ left: '1px', right: '0px' });
    } else await expect(overlay(page).locator('[data-docstate]')).toHaveAttribute('data-docstate', 'read');
    expect(await ticked(page, id), 'opening ticked nothing').toBe(tickedBefore);
    // beside the panel: the card stays where it was (a click or the menu never moves the camera)
    await page.waitForTimeout(700);
    expect(await camera(page)).toEqual(cam);
    const after = await boxOf(card(page, id));
    expect(Math.abs(after.x - before.x) + Math.abs(after.y - before.y), 'the card keeps its place').toBeLessThanOrEqual(1);
    await page.keyboard.press('Escape');
    if ((await overlay(page).count()) > 0) await page.keyboard.press('Escape');
    await expect(overlay(page)).toHaveCount(0);
  }
}

/**
 * G7-E2 with the panel open (the address ?card= opened it, the camera at `cam`): a press on a card beside the panel moves
 * nothing; a press on the visible part of a card more than half under it frees it once the double-click window has passed.
 */
async function freedAfterPress(page: Page, at: CanvasCamera, width: number, beside: string, covered: string): Promise<void> {
  const cam = await openAt(page, at, NOTE(3));
  const ov = await expectOverlayRight(page, width);
  // a plain press on a card beside the panel: chosen, the panel follows, the camera stays
  await pressCard(page, beside);
  await expect(card(page, beside)).toHaveAttribute('data-chosen', '1');
  await page.waitForTimeout(800);
  expect(await camera(page), 'a press beside the panel moves nothing').toEqual(cam);
  // the card more than half under the panel: pressed on its visible part
  const b = await boxOf(card(page, covered));
  expect(b.x + b.width - ov.x, 'more than half of it under the panel').toBeGreaterThan(b.width / 2);
  expect(b.x, 'its left part visible').toBeLessThan(ov.x - 40);
  await pressCard(page, covered, Math.min(30, (ov.x - b.x) / 2));
  await expect(card(page, covered)).toHaveAttribute('data-chosen', '1');
  await expect(overlay(page)).toBeVisible();
  await expectBesidePanel(page, covered, ov.x);
  const now = await camera(page);
  // the flight interpolates the view's centre: its end may differ by the rounding of a double
  expect(now.zoom, 'the same zoom').toBeCloseTo(cam.zoom, 9);
  expect(now.y, 'nothing moves vertically').toBeCloseTo(cam.y, 6);
  await expectControlsReachable(page, covered, ov.x);
}

/** G7-E2: a card wider than the room left of the panel less 2 × 24 px – its left edge 24 px from the surface's left edge. */
async function wideCardFromTheLeft(page: Page, at: CanvasCamera, width: number): Promise<void> {
  const cam = await openAt(page, at, NOTE(1));
  const ov = await expectOverlayRight(page, width);
  const s = await boxOf(surface(page));
  const b = await boxOf(card(page, DOC(3)));
  expect(b.width, 'wider than the room left of the panel less 2 × 24').toBeGreaterThan(ov.x - s.x - 2 * GAP);
  expect(b.x + b.width - ov.x, 'more than half of it under the panel').toBeGreaterThan(b.width / 2);
  await pressCard(page, DOC(3), 40, 40);
  await expect(card(page, DOC(3))).toHaveAttribute('data-chosen', '1');
  await expect.poll(async () => Math.abs((await boxOf(card(page, DOC(3)))).x - (s.x + GAP)), { message: 'left edge 24 px from the left', timeout: 5000 }).toBeLessThanOrEqual(1);
  await settle(page);
  expect(Math.abs((await boxOf(card(page, DOC(3)))).x - (s.x + GAP))).toBeLessThanOrEqual(1);
  const now = await camera(page);
  expect(now.zoom, 'the same zoom').toBeCloseTo(cam.zoom, 9);
  expect(now.y, 'nothing moves vertically').toBeCloseTo(cam.y, 6);
}

/** G7-E3: the key I on a chosen card under the panel's place opens the panel and frees the card beside it. */
async function keyIFrees(page: Page, at: CanvasCamera, width: number, id: string): Promise<void> {
  await openAt(page, at);
  await pressCard(page, id);
  await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
  await page.waitForTimeout(400);
  await expect(overlay(page), 'r13-u3: the press alone opens no panel').toHaveCount(0);
  await page.keyboard.press('i');
  const ov = await expectOverlayRight(page, width);
  await expectBesidePanel(page, id, ov.x);
}

/** G7-E3: „Anzeigen“ from the board's details lands beside the panel – an item card that lay under the panel's place. */
async function showFromBoard(page: Page, at: CanvasCamera, width: number): Promise<void> {
  await openAt(page, at);
  const vw = page.viewportSize()!.width;
  const id = await page.evaluate(
    ({ scene, edge }) => {
      for (const el of document.querySelectorAll<HTMLElement>(`${scene} [data-canvascard][data-cardkind="item"]`)) {
        const r = el.getBoundingClientRect();
        if (r.left > edge && r.left < innerWidth) return el.dataset.canvascard ?? null;
      }
      return null;
    },
    { scene: SCENE, edge: vw - width },
  );
  expect(id, 'an item card under the panel’s place').not.toBeNull();
  await gotoReady(page, `/?item=${id!.split('~')[2]}`);
  const details = page.locator('[data-panel="details"]').filter({ visible: true }).first();
  await details.getByRole('button', { name: 'Auf Pinnwand legen …' }).click();
  await expect(page.getByRole('alert')).toContainText('Liegt schon auf „Allgemein“');
  await page.getByRole('alert').getByRole('button', { name: 'Anzeigen' }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/pinnwand');
  await expect(card(page, id!)).toHaveAttribute('data-chosen', '1');
  const ov = await expectOverlayRight(page, width);
  await expectBesidePanel(page, id!, ov.x);
}

/**
 * R13-G7-B1: in the pinboard's „Liste“ the open panel leaves every row's „⋯“ free – the list lies in the room left of it. A press
 * on a row's text opens the panel; the „⋯“ of the rows in view then takes a press (elementFromPoint), and opens the card menu.
 */
async function listMenusBesidePanel(page: Page, width: number): Promise<void> {
  await openAt(page, { x: 0, y: 0, zoom: 1 });
  // r13-gk3 (SPEZ N187 §3.2): „Als Liste zeigen“ is a switch of the menu „Ansicht“ in every width (before the bar's „Liste“, at the
  // iPad upright a row of the pinboards' menu)
  await press(page, page.locator(`${SCENE} [role="toolbar"][aria-label="Kopfzeile"] [data-viewmenu]`));
  await press(page, page.getByRole('menu', { name: 'Ansicht' }).getByRole('menuitemcheckbox', { name: 'Als Liste zeigen' }));
  await page.keyboard.press('Escape');
  const list = page.locator(`${SCENE} [data-canvaslist]`);
  await expect(list).toBeVisible();
  const row = list.locator('[data-canvasrow]').first();
  const r = await boxOf(row);
  if (touchProject()) await page.touchscreen.tap(r.x + 40, r.y + r.height / 2);
  else await page.mouse.click(r.x + 40, r.y + r.height / 2);
  const ov = await expectOverlayRight(page, width);
  await page.waitForTimeout(400);
  const menus = list.getByRole('button', { name: 'Kartenmenü' });
  const seen = await menus.evaluateAll((els) =>
    els
      .map((el) => el.getBoundingClientRect())
      .filter((b) => b.width > 0 && b.bottom > 0 && b.top < innerHeight)
      .map((b) => {
        const at = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        return { right: Math.round(b.right), free: !!at && !at.closest('[data-overlay="details"]') && !!at.closest('[aria-label="Kartenmenü"]') };
      }),
  );
  test.info().annotations.push({ type: 'list ⋯', description: JSON.stringify(seen.slice(0, 6)) });
  expect(seen.length, 'rows in view').toBeGreaterThan(2);
  for (const m of seen) {
    expect(m.right, '„⋯“ left of the panel').toBeLessThanOrEqual(ov.x + 0.5);
    expect(m.free, '„⋯“ takes the press').toBe(true);
  }
  // and the „⋯“ opens the card menu while the panel stays open (data-listrow keeps it, InspectorOverlay)
  await press(page, menus.first());
  await expect(page.getByRole('menu')).toBeVisible();
  await expect(overlay(page)).toBeVisible();
  await page.keyboard.press('Escape');
}

/** A press as the project's pointer does it. */
async function press(page: Page, target: Locator): Promise<void> {
  if (touchProject()) await target.tap();
  else await target.click();
}

test.describe('r13-g7: Element-Leiste rechts auf der Pinnwand (1440, Maus) @desktop', { tag: ['@pinnwand', '@details'] }, () => {
  test('the overlay stands on the right for an item, a note and a document card; the chosen card keeps its place beside it', async ({ page }) => {
    // the default pinboard at 100 % from world x 400: note 4, document 3 and the first item card lie left of x 1094
    await overlayForEveryKind(page, { x: 400, y: 0, zoom: 1 }, PANEL_W[1440]);
  });

  test('a press beside the open panel moves nothing; a card more than half under it is freed after the double-click window – its right edge 24 px left of the panel; its controls reachable', async ({ page }) => {
    // at 100 % from world x 104: note 4 at x 736–976 beside the panel, note 5 at 1000–1240 – 146 of its 240 px under it
    await freedAfterPress(page, { x: 104, y: 0, zoom: 1 }, PANEL_W[1440], NOTE(4), NOTE(5));
  });

  test('a wide card (at 300 %) is freed with its left edge 24 px from the left edge', async ({ page }) => {
    // document 3 (360 world px = 1080 on the screen) from x 600: 586 of its 1080 px under the panel
    await wideCardFromTheLeft(page, { x: 616, y: 159, zoom: 3 }, PANEL_W[1440]);
  });

  test('the key I on a card at the right edge: the panel opens and frees it beside itself (G7-E3)', async ({ page }) => {
    await keyIFrees(page, { x: 104, y: 0, zoom: 1 }, PANEL_W[1440], NOTE(5));
  });

  test('Tab with the panel open: the next card, more than half under the panel, is freed beside it (R13-G7-B2)', async ({ page }) => {
    // at 100 % from world x 104: note 4 at x 736–976 beside the panel, note 5 at 1000–1240 – under it once the panel is open
    await openAt(page, { x: 104, y: 0, zoom: 1 });
    await pressCard(page, NOTE(4));
    await expect(card(page, NOTE(4))).toHaveAttribute('data-chosen', '1');
    await page.waitForTimeout(400);
    await page.keyboard.press('i');
    const ov = await expectOverlayRight(page, PANEL_W[1440]);
    await card(page, NOTE(4)).focus();
    const b = await boxOf(card(page, NOTE(5)));
    expect(b.x + b.width - ov.x, 'note 5 more than half under the panel').toBeGreaterThan(b.width / 2);
    await page.keyboard.press('Tab');
    await expect(card(page, NOTE(5))).toBeFocused();
    await expect(card(page, NOTE(5))).toHaveAttribute('data-chosen', '1');
    await expectBesidePanel(page, NOTE(5), ov.x);
  });

  test('„Liste“ with the panel open: every row’s „⋯“ beside the panel (R13-G7-B1)', async ({ page }) => {
    await listMenusBesidePanel(page, PANEL_W[1440]);
  });

  test('„Anzeigen“ from the board lands beside the panel: an item card under the panel’s place, its right edge 24 px left of it (G7-E3)', async ({ page }) => {
    // at 100 % from world x 0 the item cards lie at x 1200–1420, under the panel's place
    await openAt(page, { x: 0, y: 0, zoom: 1 });
    const id = (await page.locator(`${SCENE} [data-canvascard][data-cardkind="item"]`).first().getAttribute('data-canvascard'))!;
    const b = await boxOf(card(page, id));
    expect(b.x, 'under the panel’s place').toBeGreaterThan(1440 - PANEL_W[1440]);
    const itemId = id.split('~')[2];
    await gotoReady(page, `/?item=${itemId}`);
    const details = page.locator('[data-panel="details"]').filter({ visible: true }).first();
    await details.getByRole('button', { name: 'Auf Pinnwand legen …' }).click();
    await expect(page.getByRole('alert')).toContainText('Liegt schon auf „Allgemein“');
    await page.getByRole('alert').getByRole('button', { name: 'Anzeigen' }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/pinnwand');
    await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
    const ov = await expectOverlayRight(page, PANEL_W[1440]);
    await expectBesidePanel(page, id, ov.x);
    const s = await boxOf(surface(page));
    const c = await boxOf(card(page, id));
    expect(c.y, 'fully in view').toBeGreaterThanOrEqual(s.y - 1);
    expect(c.y + c.height).toBeLessThanOrEqual(s.y + s.height + 1);
  });
});

test.describe('r13-g7: Element-Leiste rechts auf der Pinnwand – iPad quer (1180, Touch)', { tag: ['@pinnwand', '@details'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 } });

  test('the overlay stands on the right for an item, a note and a document card (⋯ › Details) @ipad', async ({ page }) => {
    // from world x 664 at 100 % (r14-sl1, L-78: the panel 384 wide, from x 796 – before from world x 600, the panel at 860): note 4,
    // document 3 and the item cards lie left of x 796
    await overlayForEveryKind(page, { x: 664, y: 0, zoom: 1 }, PANEL_W[1180]);
  });

  test('a tap beside the open panel moves nothing; a card more than half under it is freed – its right edge 24 px left of the panel; its controls reachable @ipad', async ({ page }) => {
    // at 100 % from world x 368 (r14-sl1, L-78: the panel from x 796; before from world x 344 beside the panel at 860): note 3 at x
    // 208–448 and note 4 at 472–712 beside the panel, note 5 at 736–976 – 180 of 240 px under it, its left 60 px visible
    await freedAfterPress(page, { x: 368, y: 0, zoom: 1 }, PANEL_W[1180], NOTE(4), NOTE(5));
  });

  test('a wide card (at 300 %) is freed with its left edge 24 px from the left edge @ipad', async ({ page }) => {
    // document 3 (1080 px on the screen) from x 400: 620 of its 1080 px under the panel (room left of it 860 − 48 = 812)
    await wideCardFromTheLeft(page, { x: 816 - 400 / 3, y: 159, zoom: 3 }, PANEL_W[1180]);
  });

  test('the key I (a keyboard at the iPad) on a card under the panel’s place frees it beside the panel (R13-G7-B5) @ipad', async ({ page }) => {
    // at 100 % from world x 344: note 5 at x 760–1000 – 140 of its 240 px under the panel's place
    await keyIFrees(page, { x: 344, y: 0, zoom: 1 }, PANEL_W[1180], NOTE(5));
  });

  test('„Anzeigen“ from the board lands beside the panel (R13-G7-B5) @ipad', async ({ page }) => {
    // at 100 % from world x 300 the item cards lie at x 900–1120, under the panel's place
    await showFromBoard(page, { x: 300, y: 0, zoom: 1 }, PANEL_W[1180]);
  });

  test('„Liste“ with the panel open: every row’s „⋯“ beside the panel (R13-G7-B1) @ipad', async ({ page }) => {
    await listMenusBesidePanel(page, PANEL_W[1180]);
  });
});

test.describe('r13-g7: „Liste“ am iPad hoch (820, Touch)', { tag: ['@pinnwand', '@details'] }, () => {
  test.use({ viewport: { width: 820, height: 1180 } });

  test('„Liste“ with the panel open: every row’s „⋯“ beside the panel (R13-G7-B1) @ipad', async ({ page }) => {
    // r14-sl1 (E17): the narrow stage at 820, 384 (überholt: 320)
    await listMenusBesidePanel(page, 384);
  });
});
