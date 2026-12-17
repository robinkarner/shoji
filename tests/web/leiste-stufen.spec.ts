// The element panel in stages narrow and wide, beside the board, remembered (r14-sl1, Auftrag runde14-1.0.2-teil-b Paket SL1
// requirements 2 to 5 and Abnahme (b) to (e); E17, E19, E20; N214, N218,
// N222, N235 Wahl B, Fragen 4 und 6):
// - the switch „Leiste breiter / schmaler“ in the panel's head left of the bin sets the stage widths of the table (± 0.5 px) – the
//   board, the calendar and the pinboard; at 768–1023 px „breit“ fills the view under the topbar, X closes it, the switch leads back;
// - the board's panel stands beside it from 768 px (never over it): panel and board apart, the chosen card's column wholly in view
//   after opening and after narrow → wide (tablet 1024, iPad 820 × 1180 and 1180 × 820), on both sides;
// - the calendar's tray in two stages with the same switch in its head; wide only where every day keeps 110 px;
// - the stage is stored per device, view and class: after a reload the same width from the first frame; a choice at 1180 (medium)
//   leaves 820 (compact) untouched.
// The day choice in one row at every stage: details-tagwahl-dauer.spec.ts.

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, onScreen, test } from './fixtures';
import { expectApart } from './gestaltung';
import { boardPanelRight, panelSides } from './leisteSeite';
import { expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const hull = (page: Page): Locator => page.locator(`${SCENE} [data-side="details"]`);
const details = (page: Page): Locator => page.locator(`${SCENE} [data-panel="details"]`).filter({ visible: true }).first();
const overlay = (page: Page): Locator => page.locator(`${SCENE} [data-overlay="details"]`);
/** The board's scroll area (its visible part beside the panel; SCROLL_AREA_LANE in Board.tsx). */
const boardScroll = (page: Page): Locator => page.locator(`${SCENE} [data-laneclip="1"]`).filter({ has: page.locator('[data-boardweek]') }).first();
// 1.1-WN-GP1 (N370): at the compact class (768–1023, the iPad upright) „wide“ is the whole view – the switch says „Vollbild“
const widen = (page: Page): Locator => page.locator(SCENE).getByRole('button', { name: /^(Leiste breiter|Vollbild)$/ }).filter({ visible: true });
const narrow = (page: Page): Locator => page.locator(SCENE).getByRole('button', { name: /^(Leiste schmaler|Vollbild beenden)$/ }).filter({ visible: true });

const touchProject = (): boolean => !!test.info().project.use.hasTouch;

/** A press as the project's pointer does it (a tap at the touch, a click with the mouse). */
async function hit(target: Locator): Promise<void> {
  if (touchProject()) await target.tap();
  else await target.click();
}

/** A board card fully in view, pressed near its left edge; Esc ends the title edit the press opened in the card. */
async function openBoardCard(page: Page, skipRight = 0): Promise<{ id: string; card: Locator }> {
  const card = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 200, bottom: 160, right: skipRight } });
  const id = (await card.getAttribute('data-itemid'))!;
  const b = await boxOf(card);
  const at = { x: b.x + Math.min(24, b.width / 4), y: b.y + b.height / 2 };
  if (touchProject()) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  await expect(details(page)).toHaveAttribute('data-detailsitem', id);
  // the press opened the title in the card – Esc ends it; r14-et (N310, L-78): at the touch too (r14-al1, E40 (2): none there)
  // Nacharbeit Los 1.1-K: Esc only once the title holds the focus – under the whole suite's load an Esc before it closed the details
  // (the hull then stood at 0 px instead of 384)
  await expect.poll(() => page.evaluate(() => /^(TEXTAREA|INPUT)$/.test(document.activeElement?.tagName ?? '')), { message: 'the title open for writing' }).toBe(true);
  await page.keyboard.press('Escape');
  await expect(hull(page), 'Esc ends the title, the details stay').toHaveAttribute('data-sidestate', 'open');
  return { id, card: page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`).first() };
}

/** The hull's width once it stands (the glide has ended: three reads in a row the same). */
async function settledWidth(target: Locator): Promise<number> {
  let last = -1;
  let same = 0;
  for (let i = 0; i < 40 && same < 3; i++) {
    const w = (await boxOf(target)).width;
    same = Math.abs(w - last) < 0.25 ? same + 1 : 0;
    last = w;
    await target.page().waitForTimeout(60);
  }
  return last;
}

/** The chosen card's column lies wholly in the board's visible area (beside the frozen KW column, before the scroll area's end). */
async function expectColumnInView(page: Page, card: Locator, what: string): Promise<void> {
  await expect
    .poll(
      async () => {
        const c = await boxOf(card);
        const area = await boxOf(boardScroll(page));
        const kw = await boxOf(page.locator(`${SCENE} [data-boardweek]`).first());
        // the KW column's right edge: the left of the first column head
        const firstHead = await boxOf(page.locator(`${SCENE} [aria-label^="Spalte "]`).first());
        const left = Math.max(area.x, Math.min(kw.x + 120, firstHead.x) - 1);
        return c.x >= left - 0.5 && c.x + c.width <= area.x + area.width + 0.5;
      },
      { message: `${what}: die Spalte der Wahl ganz im Bild`, timeout: 5_000 },
    )
    .toBe(true);
}

/** r14-bf (P35): a panel that fills the view shows no edge line and no round corner. */
async function expectNoEdge(page: Page, what: string): Promise<void> {
  const seen = await page.evaluate((scene) => {
    const panel = [...document.querySelectorAll<HTMLElement>(`${scene} [data-panel="details"]`)].find((e) => e.getBoundingClientRect().width > 0)!;
    const alpha = (c: string) => (c.match(/rgba?\(([^)]+)\)/)?.[1].split(',').length === 4 ? Number(c.match(/rgba?\(([^)]+)\)/)![1].split(',')[3]) : 1);
    const cs = getComputedStyle(panel);
    const line = [
      [cs.borderLeftWidth, cs.borderLeftColor],
      [cs.borderRightWidth, cs.borderRightColor],
    ].filter(([w, c]) => parseFloat(w) > 0 && alpha(c) > 0);
    const over = document.querySelector<HTMLElement>(`${scene} [data-overlay="details"]`);
    const corners = over ? (['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius'] as const).map((k) => getComputedStyle(over)[k]) : [];
    return { line, corners: corners.filter((r) => parseFloat(r) > 0) };
  }, SCENE);
  expect(seen.line, `${what}: no edge line`).toEqual([]);
  expect(seen.corners, `${what}: no round corner`).toEqual([]);
}

/** r14-bf (P15): in two columns the first column chip's face begins on the line of the week's field (± 0.5 px). */
async function expectColumnsLevel(page: Page, what: string): Promise<void> {
  await expect(details(page).locator('[data-detailscolumns="2"]'), `${what}: two columns`).toHaveCount(1);
  const tops = await details(page).evaluate((panel) => {
    const face = panel.querySelector('[data-placepart="columns"] [role="button"]')!.firstElementChild as HTMLElement;
    const pick = panel.querySelector<HTMLElement>('[aria-label^="Woche wählen: "]')!;
    return { chip: face.getBoundingClientRect().top, week: pick.parentElement!.getBoundingClientRect().top };
  });
  expect(Math.abs(tops.chip - tops.week), `${what}: Spalte ${tops.chip} und Woche ${tops.week} auf einer Linie`).toBeLessThanOrEqual(0.75);
}

test.describe('leiste-stufen: Umschalter schmal/breit (1440) @desktop', { tag: ['@board', '@details', '@kalender', '@pinnwand'] }, () => {
  test('board: „Leiste breiter“ left of the bin sets 480, „Leiste schmaler“ 384 (± 0.5 px); the head keeps its height 48', async ({ page }) => {
    await gotoReady(page, '/');
    await openBoardCard(page);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    expect(await settledWidth(hull(page))).toBeCloseTo(384, 0);
    // the switch stands left of the bin, right of the kind switch; the head is 48 high
    const head = details(page).locator('[data-detailshead]');
    const sw = head.getByRole('button', { name: 'Leiste breiter', exact: true });
    const bin = head.getByRole('button', { name: 'Element löschen', exact: true });
    const x = head.getByRole('button', { name: 'Schließen', exact: true });
    expect((await boxOf(sw)).x + (await boxOf(sw)).width, 'left of the bin').toBeLessThanOrEqual((await boxOf(bin)).x + 0.5);
    expect((await boxOf(bin)).x, 'the bin left of the X').toBeLessThan((await boxOf(x)).x);
    expect(Math.round((await boxOf(head)).height)).toBe(48);
    // Nachbesserung R14-SL1-G5 (G1 „gleicher Rang, gleiche Bauart“): the switch's symbol as large as the X's (18 px) – at 16 px its
    // dashed middle line read lighter than bin and X beside it
    const symbol = async (button: Locator) => button.locator('svg').first().evaluate((el) => Math.round(el.getBoundingClientRect().width));
    expect(await symbol(sw), 'Symbol so groß wie das X').toBe(await symbol(x));
    await hit(sw);
    await expect(narrow(page)).toHaveCount(1);
    expect(Math.abs((await settledWidth(hull(page))) - 480), 'wide: 480').toBeLessThanOrEqual(0.5);
    expect(Math.abs((await boxOf(details(page))).width - 480)).toBeLessThanOrEqual(0.5);
    await hit(narrow(page).first());
    await expect(widen(page)).toHaveCount(1);
    expect(Math.abs((await settledWidth(hull(page))) - 384), 'narrow again: 384').toBeLessThanOrEqual(0.5);
  });

  test('r14-bf: at its widest the panel shows two columns – „Spalte“ and „Woche“ begin on one line (± 0.75 px)', async ({ page }) => {
    await gotoReady(page, '/');
    await openBoardCard(page);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    const edge = page.locator(`${SCENE} [data-paneledge="details"]`).first();
    await edge.focus();
    await page.keyboard.press('End');
    await settledWidth(hull(page));
    await expectColumnsLevel(page, 'Board 1440, breiteste Leiste');
  });

  test('calendar and pinboard: the same switch, 384 / 480 at 1440 (± 0.5 px)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const block = page.locator(CUR).locator('[data-itemid][data-calhover]').filter({ visible: true }).first();
    await block.click();
    await expect(page.locator(`${SCENE} [data-detailcard]`)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    expect(Math.abs((await settledWidth(hull(page))) - 384)).toBeLessThanOrEqual(0.5);
    await widen(page).click();
    expect(Math.abs((await settledWidth(hull(page))) - 480)).toBeLessThanOrEqual(0.5);
    await narrow(page).click();
    expect(Math.abs((await settledWidth(hull(page))) - 384)).toBeLessThanOrEqual(0.5);

    await page.goto('/pinnwand');
    const card = page.locator(`${SCENE} [data-canvascard]`).filter({ visible: true }).first();
    await expect(card).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(600);
    const cb = await boxOf(card);
    await page.mouse.click(cb.x + 20, cb.y + Math.max(20, cb.height - 20));
    await expect(card).toHaveAttribute('data-chosen', '1');
    await page.keyboard.press('i');
    await expect(overlay(page)).toHaveAttribute('data-overlaystate', 'open');
    expect(Math.abs((await settledWidth(overlay(page))) - 384)).toBeLessThanOrEqual(0.5);
    await widen(page).click();
    expect(Math.abs((await settledWidth(overlay(page))) - 480)).toBeLessThanOrEqual(0.5);
  });

  test('a reload keeps the stage from the first frame (board wide); the stage of the calendar stays its own', async ({ page }) => {
    await gotoReady(page, '/');
    await openBoardCard(page);
    await widen(page).click();
    expect(Math.abs((await settledWidth(hull(page))) - 480)).toBeLessThanOrEqual(0.5);
    const url = page.url();
    // record, in every frame from the start of the reload on, the details' own width and the hull's: the details stand in the stored
    // width from their first frame; the hull glides open towards it as at every opening – never to the narrow stage first (no jump)
    await page.addInitScript(() => {
      const w = window as unknown as { __widths: { panel: number; hull: number }[] };
      w.__widths = [];
      const step = () => {
        const panel = document.querySelector('[data-tabscene="active"] [data-panel="details"]');
        const hullEl = document.querySelector('[data-tabscene="active"] [data-side="details"][data-sidestate="open"]');
        if (panel) w.__widths.push({ panel: Math.round(panel.getBoundingClientRect().width * 2) / 2, hull: hullEl ? Math.round(hullEl.getBoundingClientRect().width * 2) / 2 : 0 });
        if (w.__widths.length < 400) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    await page.goto(url);
    await expect(details(page)).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(600);
    const frames = await page.evaluate(() => (window as unknown as { __widths: { panel: number; hull: number }[] }).__widths);
    expect(frames.length, 'frames with the details').toBeGreaterThan(3);
    expect(frames.filter((f) => Math.abs(f.panel - 480) > 0.5), `Breite der Details je Frame: ${frames.slice(0, 12).map((f) => f.panel).join(' ')}`).toEqual([]);
    const hulls = frames.map((f) => f.hull).filter((h) => h > 0);
    for (let i = 1; i < hulls.length; i++) expect(hulls[i], `die Hülle gleitet nur auf 480 zu: ${hulls.slice(0, 14).join(' ')}`).toBeGreaterThanOrEqual(hulls[i - 1] - 0.5);
    expect(hulls[hulls.length - 1]).toBe(480);
    await expect(narrow(page)).toHaveCount(1);
    // the calendar's panel keeps its own stage (narrow)
    await gotoReady(page, '/calendar');
    const block = page.locator(CUR).locator('[data-itemid][data-calhover]').filter({ visible: true }).first();
    await block.click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
    expect(Math.abs((await settledWidth(hull(page))) - 384)).toBeLessThanOrEqual(0.5);
  });

  // Nachbesserung R14-SL1-G1 (G4 „nichts ragt aus seiner Leiste“, G5 links und rechts): the tray beside the week gives way to the
  // wide details – the closed drawer waits beyond the calendar's left edge and is clipped there (with the details on the left it
  // painted a 248-px block over them); the details' new stage never opens the drawer over the grid (P08-B15)
  for (const side of ['left', 'right'] as const) {
    test(`calendar 1440, details ${side === 'left' ? 'links' : 'rechts'}, tray beside: „Leiste breiter“ – the tray the closed drawer, nothing of it over the details (R14-SL1-G1)`, async ({ page }) => {
      await panelSides(page, { calendar: side });
      await gotoReady(page, '/calendar');
      await expect(page.locator(`${SCENE} [data-calsidehead]`)).toBeVisible();
      const block = page.locator(CUR).locator('[data-itemid][data-calhover]').filter({ visible: true }).first();
      await block.click();
      await page.keyboard.press('Escape');
      await page.keyboard.press('i');
      await expect(hull(page)).toHaveAttribute('data-sideedge', side);
      expect(Math.abs((await settledWidth(hull(page))) - 384)).toBeLessThanOrEqual(0.5);
      await widen(page).click();
      expect(Math.abs((await settledWidth(hull(page))) - 480)).toBeLessThanOrEqual(0.5);
      await expect(page.locator(`${SCENE} [data-caldrawer="closed"]`), 'the tray as the closed drawer').toHaveCount(1);
      await page.waitForTimeout(400);
      // every point of the details belongs to them (a grid of 10 × 5 points over the panel)
      const d = await boxOf(details(page));
      const misses = await page.evaluate(({ x, y, width, height }) => {
        const out: string[] = [];
        for (let i = 0; i < 10; i++)
          for (let j = 0; j < 5; j++) {
            const px = x + ((i + 0.5) / 10) * width;
            const py = y + ((j + 0.5) / 5) * height;
            const el = document.elementFromPoint(px, py);
            if (!el?.closest('[data-side="details"], [data-panel="details"]')) out.push(`${Math.round(px)},${Math.round(py)}: ${el?.closest('[data-caldrawer]') ? 'Schublade' : el?.tagName}`);
          }
        return out;
      }, d);
      expect(misses, 'nichts über den Details').toEqual([]);
    });
  }

  // Nachbesserung R14-SL1-G3 (G5): the pinboard's camera follows the panel's new stage as at its opening – the chosen card beside the
  // narrow panel stands wholly beside the wide one (before: 72 px of it under the 480-px panel on the left)
  test('pinboard 1440, details links: the chosen card stands wholly beside the panel after opening and after narrow → wide (R14-SL1-G3)', async ({ page }) => {
    await panelSides(page, { canvas: 'left' });
    await page.goto('/pinnwand');
    const card = page.locator(`${SCENE} [data-canvascard]`).filter({ visible: true }).first();
    await expect(card).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(600);
    const id = (await card.getAttribute('data-canvascard'))!;
    const chosen = page.locator(`${SCENE} [data-canvascard="${id}"]`);
    const cb = await boxOf(chosen);
    await page.mouse.click(cb.x + cb.width - 20, cb.y + Math.max(20, cb.height - 20));
    await expect(chosen).toHaveAttribute('data-chosen', '1');
    await page.keyboard.press('i');
    await expect(overlay(page)).toHaveAttribute('data-overlaystate', 'open');
    const besidePanel = async (what: string) => {
      const ow = await settledWidth(overlay(page));
      await expect
        .poll(async () => Math.round((await boxOf(chosen)).x - ((await boxOf(overlay(page))).x + ow)), { message: `${what}: die Karte ganz neben der Leiste (Abstand)`, timeout: 5_000 })
        .toBeGreaterThanOrEqual(0);
    };
    await page.waitForTimeout(700);
    await besidePanel('schmal');
    await widen(page).click();
    expect(Math.abs((await settledWidth(overlay(page))) - 480)).toBeLessThanOrEqual(0.5);
    await besidePanel('breit');
  });
});

test.describe('leiste-stufen: Board neben der Leiste (Tablet 1024)', { tag: ['@board', '@details'] }, () => {
  for (const side of ['left', 'right'] as const) {
    test(`1024, details ${side === 'left' ? 'links' : 'rechts'}: beside the board, never over it – apart, the chosen column wholly in view after opening and after narrow → wide`, { tag: '@tablet' }, async ({ page }) => {
      if (side === 'right') await boardPanelRight(page);
      await gotoReady(page, '/');
      const { card } = await openBoardCard(page, side === 'right' ? 420 : 0);
      await expect(overlay(page), 'no overlay over the board').toHaveCount(0);
      await expect(hull(page)).toHaveAttribute('data-sideedge', side);
      expect(Math.abs((await settledWidth(hull(page))) - 384)).toBeLessThanOrEqual(0.5);
      await expectApart(details(page), boardScroll(page), { what: 'Leiste und Board (schmal)' });
      await expectColumnInView(page, card, 'nach dem Öffnen');
      await hit(widen(page).first());
      expect(Math.abs((await settledWidth(hull(page))) - 480)).toBeLessThanOrEqual(0.5);
      await expectApart(details(page), boardScroll(page), { what: 'Leiste und Board (breit)' });
      await expectColumnInView(page, card, 'nach schmal → breit');
    });
  }
});

test.describe('leiste-stufen: Board neben der Leiste am iPad', { tag: ['@board', '@details'] }, () => {
  test('iPad 820 × 1180: narrow 384 beside the board (one whole column, the chosen one); „breit“ fills the view under the topbar; X closes, the switch leads back', { tag: '@ipad' }, async ({ page }) => {
    await gotoReady(page, '/');
    const { card } = await openBoardCard(page);
    await expect(overlay(page)).toHaveCount(0);
    expect(Math.abs((await settledWidth(hull(page))) - 384)).toBeLessThanOrEqual(0.5);
    await expectApart(details(page), boardScroll(page), { what: 'Leiste und Board' });
    await expectColumnInView(page, card, 'nach dem Öffnen');
    await expectTouchZiel(widen(page).first(), 44);
    // 1.1-WN-GP1 (N370): here „wide“ is the whole view – the switch is called so
    await expect(widen(page).first()).toHaveAccessibleName('Vollbild');
    // where the kind switch stands in the head (the content's padding, 16 px, and the switch's own frame)
    const kindAt = async () => (await boxOf(details(page).locator('[data-detailshead] [data-segmented]').first())).x - (await boxOf(details(page).locator('[data-detailshead]'))).x;
    const kindNarrow = await kindAt();
    // compact „breit“: the whole view under the topbar (the window less its safe sides – none here)
    await widen(page).first().tap();
    await expect(narrow(page)).toHaveCount(1);
    await expect(narrow(page).first()).toHaveAccessibleName('Vollbild beenden');
    expect(Math.abs((await settledWidth(hull(page))) - 820), 'breit = die ganze Ansicht').toBeLessThanOrEqual(0.5);
    const bar = await boxOf(page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' }));
    const h = await boxOf(hull(page));
    expect(Math.abs(h.y - (bar.y + bar.height)), 'right under the topbar').toBeLessThanOrEqual(1.5);
    // r14-bf (P35): nothing beside it – no line at the edge, no round corner; (P15) SPALTE and WOCHE begin on one line
    await expectNoEdge(page, 'Board');
    await expectColumnsLevel(page, 'Board 820');
    // the content is not centred (E17 e): the kind switch at the same place from the edge as at the narrow stage (16 px padding)
    expect(Math.abs((await kindAt()) - kindNarrow), 'Inhalt 16 px vom Rand wie schmal, nicht mittig').toBeLessThanOrEqual(0.5);
    // the switch leads back: narrow beside the board, the column in view
    await narrow(page).first().tap();
    expect(Math.abs((await settledWidth(hull(page))) - 384)).toBeLessThanOrEqual(0.5);
    await expectColumnInView(page, card, 'zurück zu schmal');
    // X closes from „breit“ as well
    await widen(page).first().tap();
    await expect(narrow(page)).toHaveCount(1);
    await details(page).getByRole('button', { name: 'Schließen', exact: true }).tap();
    await expect(page).not.toHaveURL(/item=/);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
  });

  test('iPad 1180 × 820: beside the board on both sides – apart, the chosen column wholly in view after opening and after narrow → wide', { tag: '@ipad' }, async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    for (const side of ['left', 'right'] as const) {
      await panelSides(page, { board: side });
      await gotoReady(page, '/');
      const { card } = await openBoardCard(page, side === 'right' ? 520 : 0);
      await expect(overlay(page)).toHaveCount(0);
      await expect(hull(page)).toHaveAttribute('data-sideedge', side);
      expect(Math.abs((await settledWidth(hull(page))) - 384)).toBeLessThanOrEqual(0.5);
      await expectApart(details(page), boardScroll(page), { what: `${side}: Leiste und Board (schmal)` });
      await expectColumnInView(page, card, `${side}: nach dem Öffnen`);
      await widen(page).first().tap();
      expect(Math.abs((await settledWidth(hull(page))) - 480)).toBeLessThanOrEqual(0.5);
      await expectApart(details(page), boardScroll(page), { what: `${side}: Leiste und Board (breit)` });
      await expectColumnInView(page, card, `${side}: nach schmal → breit`);
      await narrow(page).first().tap();
      await expect(widen(page)).toHaveCount(1);
    }
  });

  // Nachbesserung R14-SL1-G4 (G4 „Ruhe“, G2): the board relays beside the panel – the week flush under the heads at rest stays flush
  // after opening and after narrow → wide (before: 18–20 px of the week before above it and „zu heute“ in place of „WOCHE“)
  for (const [w, h] of [
    [1180, 820],
    [820, 1180],
  ] as const) {
    test(`iPad ${w} × ${h}: the week flush under the heads stays flush after opening and after narrow → wide (R14-SL1-G4)`, { tag: '@ipad' }, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await gotoReady(page, '/');
      /** The week whose row starts right under the column heads (± 1 px), and that top. */
      const flushWeek = async (): Promise<{ week: string | null; top: number; heads: number }> => {
        const head = await boxOf(page.locator(`${SCENE} [aria-label^="Spalte "]`).first());
        const heads = head.y + head.height;
        const rows = await page.locator(`${SCENE} [data-boardweek]`).evaluateAll((els) => els.map((e) => ({ week: e.getAttribute('data-boardweek'), top: e.getBoundingClientRect().top })));
        const best = rows.reduce((a, b) => (Math.abs(b.top - heads) < Math.abs(a.top - heads) ? b : a), rows[0]);
        return { week: best.week, top: best.top, heads };
      };
      await page.waitForTimeout(400);
      const rest = await flushWeek();
      expect(Math.abs(rest.top - rest.heads), `in Ruhe: ${rest.week} bündig unter den Köpfen`).toBeLessThanOrEqual(1);
      // a card near the top of the view (the chosen card stays wholly in view at the flush top)
      const card = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 120, bottom: Math.round(h * 0.55) } });
      const b = await boxOf(card);
      await page.touchscreen.tap(b.x + Math.min(24, b.width / 4), b.y + b.height / 2);
      await expect(details(page)).toBeVisible();
      // r14-et (N310, L-78): the touch's first tap opened the title – Esc ends it (r14-al1, E40 (2): none to end)
      await page.keyboard.press('Escape');
      expect(Math.abs((await settledWidth(hull(page))) - 384)).toBeLessThanOrEqual(0.5);
      await page.waitForTimeout(500);
      const open = await flushWeek();
      expect({ week: open.week, flush: Math.abs(open.top - open.heads) <= 1 }, `nach dem Öffnen: ${rest.week} bleibt bündig (${(open.top - open.heads).toFixed(1)} px)`).toEqual({ week: rest.week, flush: true });
      await widen(page).first().tap();
      await expect(narrow(page)).toHaveCount(1);
      if (w > 1023) {
        expect(Math.abs((await settledWidth(hull(page))) - 480)).toBeLessThanOrEqual(0.5);
        await page.waitForTimeout(500);
        const wide = await flushWeek();
        expect({ week: wide.week, flush: Math.abs(wide.top - wide.heads) <= 1 }, `nach schmal → breit: ${rest.week} bleibt bündig (${(wide.top - wide.heads).toFixed(1)} px)`).toEqual({ week: rest.week, flush: true });
      }
    });
  }

  test('the stage per class: wide chosen at 1180 × 820 (medium) leaves 820 × 1180 (compact) narrow – and comes back at 1180', { tag: '@ipad' }, async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await gotoReady(page, '/');
    await openBoardCard(page);
    await widen(page).first().tap();
    expect(Math.abs((await settledWidth(hull(page))) - 480)).toBeLessThanOrEqual(0.5);
    await page.setViewportSize({ width: 820, height: 1180 });
    await expect(widen(page), 'compact: narrow, its own stage').toHaveCount(1);
    expect(Math.abs((await settledWidth(hull(page))) - 384)).toBeLessThanOrEqual(0.5);
    await page.setViewportSize({ width: 1180, height: 820 });
    await expect(narrow(page)).toHaveCount(1);
    expect(Math.abs((await settledWidth(hull(page))) - 480)).toBeLessThanOrEqual(0.5);
  });
});

test.describe('leiste-stufen: Ablage im Kalender in zwei Stufen', { tag: ['@kalender', '@details'] }, () => {
  /** The tray as the open bar (its head cell in the calendar's head) or as the drawer. */
  const trayHead = (page: Page): Locator => page.locator(`${SCENE} [data-calsidehead]`);
  const traySwitch = (page: Page, name: 'Ablage breiter' | 'Ablage schmaler'): Locator => page.locator(SCENE).getByRole('button', { name, exact: true }).filter({ visible: true });
  const calView = (page: Page, name: 'Tag' | '3 Tage' | 'Woche') => page.locator(`${SCENE} [data-calhead]`).getByRole('button', { name, exact: true }).first();

  test('1440 week: narrow 248, wide 384; the details in the flow take the room first – the tray falls back to narrow (E17 a), the stored wide returns when they close', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect(trayHead(page)).toBeVisible();
    expect(Math.round(await settledWidth(trayHead(page)))).toBe(248);
    await traySwitch(page, 'Ablage breiter').click();
    expect(Math.abs((await settledWidth(trayHead(page))) - 384)).toBeLessThanOrEqual(0.5);
    // every day keeps 110 px beside it (the rule: Vitest calendarSidebar.test.ts) – the week's page at least 7 × 110 wide
    expect((await boxOf(page.locator(CUR).first())).width, 'ein Tag behält 110 px').toBeGreaterThanOrEqual(7 * 110 - 0.5);
    // the details open in the flow (384): 1440 − 384 − 384 − 37 < 7 × 110 – the tray gives way to narrow, the details keep their stage
    const block = page.locator(CUR).locator('[data-itemid][data-calhover]').filter({ visible: true }).first();
    await block.click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    expect(Math.abs((await settledWidth(hull(page))) - 384)).toBeLessThanOrEqual(0.5);
    expect(Math.abs((await settledWidth(trayHead(page))) - 248), 'die Ablage gibt zuerst nach').toBeLessThanOrEqual(0.5);
    await expect(traySwitch(page, 'Ablage breiter'), 'no room for wide beside the details').toBeDisabled();
    // closed: the stored wide stage again
    await page.keyboard.press('Escape');
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'closed');
    expect(Math.abs((await settledWidth(trayHead(page))) - 384)).toBeLessThanOrEqual(0.5);
    await traySwitch(page, 'Ablage schmaler').click();
    expect(Math.abs((await settledWidth(trayHead(page))) - 248)).toBeLessThanOrEqual(0.5);
  });

  test('1180 with the mouse: the week leaves no room for wide (disabled); 3 days do – wide, back to the week narrow, the stored wide stays', { tag: '@desktop' }, async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await gotoReady(page, '/calendar');
    expect(Math.round(await settledWidth(trayHead(page)))).toBe(248);
    await expect(traySwitch(page, 'Ablage breiter')).toBeDisabled();
    await calView(page, '3 Tage').click();
    await expect(traySwitch(page, 'Ablage breiter')).toBeEnabled();
    await traySwitch(page, 'Ablage breiter').click();
    expect(Math.abs((await settledWidth(trayHead(page))) - 384)).toBeLessThanOrEqual(0.5);
    await calView(page, 'Woche').click();
    expect(Math.abs((await settledWidth(trayHead(page))) - 248)).toBeLessThanOrEqual(0.5);
    await calView(page, '3 Tage').click();
    expect(Math.abs((await settledWidth(trayHead(page))) - 384), 'the stored wide stage').toBeLessThanOrEqual(0.5);
  });

  test('iPad 820 × 1180: the drawer in the chosen stage – wide 384, narrow 248', { tag: '@ipad' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    await page.getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ }).filter({ visible: true }).first().tap();
    const drawer = page.locator(`${SCENE} [data-caldrawer="open"]`);
    await expect(drawer).toBeVisible();
    expect(Math.round(await settledWidth(drawer))).toBe(248);
    await expectTouchZiel(traySwitch(page, 'Ablage breiter').first(), 44);
    await traySwitch(page, 'Ablage breiter').first().tap();
    expect(Math.abs((await settledWidth(drawer)) - 384)).toBeLessThanOrEqual(0.5);
    await traySwitch(page, 'Ablage schmaler').first().tap();
    expect(Math.abs((await settledWidth(drawer)) - 248)).toBeLessThanOrEqual(0.5);
  });
});
