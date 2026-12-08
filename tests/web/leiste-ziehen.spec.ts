// The panel's edge dragged with the mouse, snapping at Spaltenfugen, two columns from a threshold (r14-sz, Auftrag
// runde14-1.0.2-teil-b Paket SZ requirements 1 to 6 and Abnahme (b) to (f); E17, E18, E20; Robin N222 „das Seitenboard etwas
// horizontal quasi verschieben lassen … Vor allem natürlich auf den Web-Versionen“, N235 aus C „wie du da ganz unten rastet an
// Spaltenfugen breit, zweispaltig“):
// - the edge (8 px at the panel's inner edge) dragged with the mouse: on release the panel's width is a snap point (± 0.5 px), on the
//   board then a Spaltenfuge (whole columns beside it, ± 1 px); a press on the edge closes nothing and chooses nothing; Esc while
//   dragging takes it back; the shield shows „Breite“, the points and the nearest one; at the touch no zone (iPad);
// - a double click sets narrow; Tab reaches the edge (role separator with its value), ←/→ the next point, Pos1 narrow, Ende the most,
//   Enter narrow;
// - from the threshold two columns: left Spalte, Fach, Kategorie, Aktionen, Dokumente, right Woche, Tag, Zeit, Wiederholen; below
//   it one column as before; the day choice in one row (1440 at the most, iPad 820 × 1180 at „breit“);
// - the dragged width is stored: the same after a reload; a smaller window clamps it, the old window shows it again;
// - the calendar's tray: its own edge, snapping at narrow, the 48-px steps and 384 – as the bar and as the drawer (R14-SZ-B5);
// - Nachbesserung (R14-SZ-B1): a mouse press does not take the focus, a drag or Esc leaves none on the edge (no ring, the next key
//   does not change the width); from the keyboard the accent line is its mark.
// The snap points themselves: Vitest tests/unit/panelSnap.test.ts.

import type { Locator, Page } from '@playwright/test';

import { boardLeastArea, panelMaxWidth } from '../../src/core/layout/panelWidth';
import { panelSnaps } from '../../src/core/layout/panelSnap';
import { boxOf, expect, gotoReady, onScreen, test } from './fixtures';
import { panelSides } from './leisteSeite';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const hull = (page: Page): Locator => page.locator(`${SCENE} [data-side="details"]`);
const details = (page: Page): Locator => page.locator(`${SCENE} [data-panel="details"]`).filter({ visible: true }).first();
const overlay = (page: Page): Locator => page.locator(`${SCENE} [data-overlay="details"]`);
const edgeOf = (page: Page, mark = 'details'): Locator => page.locator(`${SCENE} [data-paneledge="${mark}"]`);
const shield = (page: Page): Locator => page.locator(`${SCENE} [data-paneledgeshield]`);
/** The board's scroll area (its visible part beside the panel; SCROLL_AREA_LANE in Board.tsx). */
const boardScroll = (page: Page): Locator => page.locator(`${SCENE} [data-laneclip="1"]`).filter({ has: page.locator('[data-boardweek]') }).first();
const columnHeads = (page: Page): Locator => page.locator(`${SCENE} [aria-label^="Spalte "]`);

/** A board card fully in view, clicked near its left edge; Esc ends the title edit the click opened in the card. */
async function openBoardCard(page: Page): Promise<string> {
  const card = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 200, bottom: 160 } });
  const id = (await card.getAttribute('data-itemid'))!;
  const b = await boxOf(card);
  const at = { x: b.x + Math.min(24, b.width / 4), y: b.y + b.height / 2 };
  if (test.info().project.use.hasTouch) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  await expect(details(page)).toHaveAttribute('data-detailsitem', id);
  // the press opened the title – Esc ends it; r14-et (Robin N310, L-78): at the touch too (r14-al1, E40 (2): none there)
  await page.keyboard.press('Escape');
  return id;
}

/** The width of a box once it stands (the glide has ended: three reads in a row the same). */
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

/** Drags the edge by `dx` px with the mouse in steps; `hold` keeps the button down at the end (the shield stays). */
async function dragEdge(page: Page, edge: Locator, dx: number, opts: { hold?: boolean; y?: number } = {}): Promise<void> {
  const b = await boxOf(edge);
  const x = b.x + b.width / 2;
  const y = opts.y ?? b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  const steps = 12;
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(x + (dx * i) / steps, y);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
  }
  if (!opts.hold) await page.mouse.up();
}

/** The board's snap points at 1440 for the shown columns (the rule: core/layout/panelSnap, Vitest). */
async function boardSnapWidths(page: Page): Promise<number[]> {
  const n = await columnHeads(page).count();
  return panelSnaps({ view: 'board', cls: 'medium', windowWidth: 1440, maxWidth: panelMaxWidth(1440, boardLeastArea(false)), columnCount: n, touch: false, lane: 0 }).map((s) => s.width);
}

/** On a Spaltenfuge: every column head beside the panel either wholly in the board's visible area or wholly out of it, the last one ending a margin before its edge. */
async function expectOnFuge(page: Page): Promise<void> {
  const area = await boxOf(boardScroll(page));
  const heads = await columnHeads(page).evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ x: r.x, right: r.right })));
  const inside = heads.filter((h) => h.x < area.x + area.width - 0.5 && h.right > area.x + 0.5);
  for (const h of inside) expect(h.right, 'keine Spalte angeschnitten').toBeLessThanOrEqual(area.x + area.width + 1);
  const last = Math.max(...inside.map((h) => h.right));
  // the margin beside the last column: 8 (board under 1024 px) or 16
  const gap = area.x + area.width - last;
  expect(gap === gap && (Math.abs(gap - 8) <= 1 || Math.abs(gap - 16) <= 1), `Rand nach der letzten Spalte (${gap.toFixed(1)} px)`).toBe(true);
}

test.describe('leiste-ziehen: Kante ziehen und einrasten (1440) @desktop', { tag: ['@board', '@details'] }, () => {
  test('board: dragging the edge snaps the panel to a snap point (± 0.5 px) and the board to a Spaltenfuge (± 1 px); the shield shows „Breite“ and the nearest point', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await openBoardCard(page);
    expect(Math.abs((await settledWidth(hull(page))) - 384)).toBeLessThanOrEqual(0.5);
    const edge = edgeOf(page);
    await expect(edge).toHaveCount(1);
    await expect(edge).toHaveAttribute('role', 'separator');
    const snaps = await boardSnapWidths(page);
    // the board's panel stands on the left: dragged to the right it grows – towards the fuge with 4 columns beside (660)
    const target = 660;
    await dragEdge(page, edge, target - 384, { hold: true });
    await expect(shield(page)).toBeVisible();
    await expect(shield(page)).toContainText('Breite');
    await expectLesbar(shield(page).getByText(/px$/).first(), { name: 'Schild' });
    // while dragging only the edge moves: the panel keeps its width
    expect(Math.abs((await boxOf(hull(page))).width - 384), 'die Leiste wartet bis zum Loslassen').toBeLessThanOrEqual(0.5);
    await page.mouse.up();
    await expect(shield(page)).toHaveCount(0);
    const w = await settledWidth(hull(page));
    const nearest = snaps.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a));
    expect(Math.abs(w - nearest), `auf dem Rastpunkt ${nearest} (${snaps.join(', ')})`).toBeLessThanOrEqual(0.5);
    await expect(edge).toHaveAttribute('aria-valuenow', String(nearest));
    await expectOnFuge(page);
    // nothing else changed: the same item stays chosen
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
  });

  test('a press on the edge closes nothing and chooses nothing; Esc while dragging takes the drag back', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await openBoardCard(page);
    const edge = edgeOf(page);
    const b = await boxOf(edge);
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(400);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
    expect(Math.abs((await settledWidth(hull(page))) - 384)).toBeLessThanOrEqual(0.5);
    // Esc in the middle of a drag: nothing stored, the details stay open
    await dragEdge(page, edge, 200, { hold: true });
    await expect(shield(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(shield(page)).toHaveCount(0);
    expect(Math.abs((await settledWidth(hull(page))) - 384), 'Esc: unverändert').toBeLessThanOrEqual(0.5);
    await expect(details(page)).toHaveAttribute('data-detailsitem', id);
  });

  test('R14-SZ-B1: after a mouse drag and after Esc the edge holds no focus – no ring, the next key leaves the width alone; with the keyboard the accent line is its mark', async ({ page }) => {
    await gotoReady(page, '/');
    await openBoardCard(page);
    const edge = edgeOf(page);
    const holds = () => edge.evaluate((el) => el.contains(document.activeElement));
    const ring = () => edge.evaluate((el) => getComputedStyle(el).outlineStyle !== 'none');
    // the focus before the drag (the chosen card or the page) – it stays there
    await page.evaluate(() => document.activeElement?.setAttribute('data-probefocus', '1'));
    await dragEdge(page, edge, 480 - 384 + 10);
    expect(Math.abs((await settledWidth(hull(page))) - 480)).toBeLessThanOrEqual(0.5);
    expect(await holds(), 'nach dem Ziehen kein Fokus auf der Kante').toBe(false);
    expect(await page.evaluate(() => !!document.activeElement?.hasAttribute('data-probefocus')), 'der Fokus bleibt, wo er war').toBe(true);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    await expect(edge).toHaveAttribute('aria-valuenow', '480');
    expect(await ring(), 'kein Fokusring').toBe(false);
    // Esc in the middle of a drag: the same
    await dragEdge(page, edgeOf(page), 120, { hold: true });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(shield(page)).toHaveCount(0);
    expect(await holds(), 'nach Esc kein Fokus auf der Kante').toBe(false);
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(200);
    await expect(edgeOf(page)).toHaveAttribute('aria-valuenow', '480');
    expect(await ring(), 'nach Esc kein Fokusring').toBe(false);
    // from the keyboard: focused and :focus-visible – the accent line shows, the app's ring does not
    await edgeOf(page).focus();
    await page.keyboard.press('Shift');
    expect(await edgeOf(page).evaluate((el) => el.matches(':focus-visible'))).toBe(true);
    expect(await ring(), 'die Linie ist die Fokusmarke, kein Ring').toBe(false);
    await expect.poll(() => edgeOf(page).locator('[data-paneledgeline]').evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  });
});

test.describe('leiste-ziehen: Doppelklick und Tastatur (1440) @desktop', { tag: ['@board', '@details'] }, () => {
  test('a double click on the edge sets narrow; Tab reaches the edge (separator with its value), →/← the next point, Ende the most, Pos1 and Enter narrow', async ({ page }) => {
    await gotoReady(page, '/');
    await openBoardCard(page);
    const edge = edgeOf(page);
    const snaps = await boardSnapWidths(page);
    await expect(edge).toHaveAttribute('aria-valuenow', '384');
    await expect(edge).toHaveAttribute('aria-valuemin', String(snaps[0]));
    await expect(edge).toHaveAttribute('aria-valuemax', String(snaps[snaps.length - 1]));
    // Tab reaches it: from the panel's last control on, within a few steps (its place in the order: after the left panel)
    await details(page).getByRole('button', { name: 'Schließen', exact: true }).focus();
    let reached = false;
    for (let i = 0; i < 80 && !reached; i++) {
      await page.keyboard.press('Tab');
      reached = await edge.evaluate((el) => el === document.activeElement);
    }
    expect(reached, 'Tab erreicht die Kante').toBe(true);
    // the board's panel is on the left: → wider, ← narrower
    await page.keyboard.press('ArrowRight');
    await expect(edge).toHaveAttribute('aria-valuenow', String(snaps[1]));
    expect(Math.abs((await settledWidth(hull(page))) - snaps[1])).toBeLessThanOrEqual(0.5);
    await page.keyboard.press('End');
    await expect(edge).toHaveAttribute('aria-valuenow', String(snaps[snaps.length - 1]));
    await page.keyboard.press('ArrowLeft');
    await expect(edge).toHaveAttribute('aria-valuenow', String(snaps[snaps.length - 2]));
    await page.keyboard.press('Home');
    await expect(edge).toHaveAttribute('aria-valuenow', '384');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(edge).toHaveAttribute('aria-valuenow', '384');
    // the details stayed open through every key
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    // a double click: narrow
    await page.keyboard.press('End');
    expect(Math.abs((await settledWidth(hull(page))) - snaps[snaps.length - 1])).toBeLessThanOrEqual(0.5);
    const b = await boxOf(edge);
    await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2);
    await expect(edge).toHaveAttribute('aria-valuenow', '384');
    expect(Math.abs((await settledWidth(hull(page))) - 384), 'Doppelklick: schmal').toBeLessThanOrEqual(0.5);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
  });
});

/** The two columns of the details (E18) and which sections stand in each. */
async function expectTwoColumns(page: Page): Promise<void> {
  const panel = details(page);
  const left = panel.locator('[data-detailscolumn="left"]');
  const right = panel.locator('[data-detailscolumn="right"]');
  await expect(panel.locator('[data-detailscolumns="2"]')).toHaveCount(1);
  // E18: left Spalte (the column chips), Fach, Kategorie, Aktionen, Dokumente – right Woche, Tag, Zeit, Wiederholen
  // (the headings are eyebrows: written in capitals)
  for (const t of ['AKTIONEN', 'DOKUMENTE']) await expect(left.getByText(t, { exact: true }).first(), `${t} links`).toBeAttached();
  await expect(left.getByRole('button', { name: /^Duplizieren/ }).first()).toBeAttached();
  const columnName = (await columnHeads(page).first().getAttribute('aria-label'))?.replace(/^Spalte\s+/, '').split(/[,:·]/)[0]?.trim();
  if (columnName) await expect(left.getByRole('button', { name: columnName, exact: true }).first(), 'die Spalten-Chips links').toBeAttached();
  // r14-dz (E45, Robin N283; L-78, überholt: the headings „ZEIT“ and „WIEDERHOLEN“): „Zeit“ and „Wiederholen“ are the form's rows
  for (const t of ['WOCHE', 'TAG']) await expect(right.getByText(t, { exact: true }).first(), `${t} rechts`).toBeAttached();
  await expect(right.locator('[data-timeform]'), 'die Form „Zeit“ rechts').toHaveCount(1);
  await expect(right.locator('[data-formrow="Wiederholen"]'), '„Wiederholen“ rechts').toHaveCount(1);
  await expect(left.getByText('WOCHE', { exact: true }), 'WOCHE nicht links').toHaveCount(0);
  await expect(left.locator('[data-timeform]'), 'die Form „Zeit“ nicht links').toHaveCount(0);
  // both columns from the top, the right one beside the left one
  const l = await boxOf(left);
  const r = await boxOf(right);
  expect(Math.abs(l.y - r.y), 'oben bündig').toBeLessThanOrEqual(0.5);
  expect(r.x, 'rechts daneben').toBeGreaterThan(l.x + l.width);
  // Nachbesserung (R14-SZ-B4, G2; Attrappe C): both columns begin with a heading on one line – left „Spalte“, right „Woche“
  const spalte = await boxOf(left.getByText('SPALTE', { exact: true }).first());
  const woche = await boxOf(right.getByText('WOCHE', { exact: true }).first());
  expect(Math.abs(spalte.y - woche.y), 'Überschriften „Spalte“ und „Woche“ auf einer Linie').toBeLessThanOrEqual(0.5);
  // the day choice in one row in its column
  const days = right.locator('[data-segmented]').filter({ has: page.getByRole('button', { name: 'kein Tag', exact: true }) }).first().getByRole('button');
  const tops = await Promise.all((await days.all()).map(async (d) => Math.round((await boxOf(d)).y)));
  expect(new Set(tops).size, `Tag-Wahl einzeilig (${tops.join(', ')})`).toBe(1);
  // the duration in its column: r14-dz (E45, Robin N283; L-78, überholt: its chips in one row, R14-SZ-G3) one choice „… ˅“ in the
  // row „Dauer“ – inside the column, nothing wraps
  const touch = !!test.info().project.use.hasTouch;
  const durations = right.locator('[data-formrow="Dauer"]');
  const pick = await boxOf(durations.getByRole('button', { name: /^Dauer, / }));
  expect(pick.height, 'Dauer: eine Zeile').toBeLessThanOrEqual(touch ? 44.5 : 32.5);
  expect(pick.x + pick.width, 'Dauer in der Spalte').toBeLessThanOrEqual(r.x + r.width + 0.5);
}

test.describe('leiste-ziehen: zweispaltig ab der Schwelle', { tag: ['@board', '@details'] }, () => {
  test('1440: at the most (End) two columns – E18 order, top-aligned, day choice and duration in one row; at wide (480) one column as before', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/');
    await openBoardCard(page);
    const edge = edgeOf(page);
    await expect(details(page).locator('[data-detailscolumns="2"]')).toHaveCount(0);
    await edge.focus();
    await page.keyboard.press('End');
    await expect(edge).toHaveAttribute('aria-valuenow', '800');
    await expectTwoColumns(page);
    // the column a step narrower (660 with 4 columns beside, where the board has them; 480 otherwise) – at 480 one column
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await expect(edge).toHaveAttribute('aria-valuenow', '480');
    await expect(details(page).locator('[data-detailscolumns="2"]')).toHaveCount(0);
  });

  test('iPad 820 × 1180: „Leiste breiter“ (the whole view) shows two columns at the touch; narrow one column', { tag: '@ipad' }, async ({ page }) => {
    await gotoReady(page, '/');
    await openBoardCard(page);
    await expect(details(page).locator('[data-detailscolumns="2"]')).toHaveCount(0);
    await details(page).getByRole('button', { name: 'Leiste breiter', exact: true }).tap();
    expect(Math.abs((await settledWidth(hull(page))) - 820)).toBeLessThanOrEqual(0.5);
    await expectTwoColumns(page);
    const right = details(page).locator('[data-detailscolumn="right"]');
    await expectTouchZiel(right.getByRole('button', { name: 'kein Tag', exact: true }), 44);
    // r14-dz (E45; L-78): „Wiederholen“ is the form's row name (before: the heading „WIEDERHOLEN“)
    await expectLesbar(right.locator('[data-formrow="Wiederholen"]').getByText('Wiederholen', { exact: true }).first(), { name: 'Wiederholen' });
    await details(page).getByRole('button', { name: 'Leiste schmaler', exact: true }).tap();
    await expect(details(page).locator('[data-detailscolumns="2"]')).toHaveCount(0);
  });
});

test.describe('leiste-ziehen: gemerkte Breite (E20) @desktop', { tag: ['@pinnwand', '@details'] }, () => {
  test('pinboard: the dragged width stays after a reload; a smaller window clamps it, the old one shows it again', async ({ page }) => {
    // the pinboard shows no week („KW“) – it is ready once a card stands (as leiste-stufen.spec.ts)
    const open = async () => {
      await page.goto('/pinnwand');
      const card = page.locator(`${SCENE} [data-canvascard]`).filter({ visible: true }).first();
      await expect(card).toBeVisible({ timeout: 60_000 });
      await page.waitForTimeout(600);
      const b = await boxOf(card);
      await page.mouse.click(b.x + 20, b.y + Math.max(20, b.height - 20));
      await expect(card).toHaveAttribute('data-chosen', '1');
      await page.keyboard.press('i');
      await expect(overlay(page)).toHaveAttribute('data-overlaystate', 'open');
    };
    await open();
    const edge = edgeOf(page);
    expect(Math.abs((await settledWidth(overlay(page))) - 384)).toBeLessThanOrEqual(0.5);
    // the pinboard's panel stands on the right: dragged to the left it grows – 576 lies on a 48-px step
    await dragEdge(page, edge, -(576 - 384));
    expect(Math.abs((await settledWidth(overlay(page))) - 576)).toBeLessThanOrEqual(0.5);
    // a new load of the page (the stored value is read before the first frame)
    await open();
    expect(Math.abs((await settledWidth(overlay(page))) - 576), 'nach dem Neuladen').toBeLessThanOrEqual(0.5);
    // 1100 px (the same class): the most is half the window (550) – the panel clamped, the stored value stays
    await page.setViewportSize({ width: 1100, height: 900 });
    expect(Math.abs((await settledWidth(overlay(page))) - 550), 'begrenzt').toBeLessThanOrEqual(0.5);
    await page.setViewportSize({ width: 1440, height: 900 });
    expect(Math.abs((await settledWidth(overlay(page))) - 576), 'wieder die gezogene').toBeLessThanOrEqual(0.5);
  });
});

test.describe('leiste-ziehen: Kante der Ablage (1440) @desktop', { tag: ['@kalender', '@details'] }, () => {
  test('the open tray bar: its edge snaps at narrow, the 48-px steps and 384 – never a day under 110 px', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const tray = page.locator(`${SCENE} [data-calsidehead]`);
    expect(Math.round(await settledWidth(tray))).toBe(248);
    const edge = edgeOf(page, 'tray');
    await expect(edge).toHaveCount(1);
    await expect(edge).toHaveAttribute('aria-label', 'Breite der Ablage');
    // to 330 → the nearest step 336
    await dragEdge(page, edge, 330 - 248);
    expect(Math.abs((await settledWidth(tray)) - 336), 'eingerastet bei 336').toBeLessThanOrEqual(0.5);
    expect((await boxOf(page.locator(CUR).first())).width, 'ein Tag behält 110 px').toBeGreaterThanOrEqual(7 * 110 - 0.5);
    // far beyond: wide 384 is the most
    await dragEdge(page, edge, 300);
    expect(Math.abs((await settledWidth(tray)) - 384)).toBeLessThanOrEqual(0.5);
    await expect(page.locator(SCENE).getByRole('button', { name: 'Ablage schmaler', exact: true }).filter({ visible: true })).toHaveCount(1);
    // the switch leads back to narrow; the keys as at the details
    await edge.focus();
    await page.keyboard.press('Home');
    expect(Math.abs((await settledWidth(tray)) - 248)).toBeLessThanOrEqual(0.5);
  });

  test('R14-SZ-B5: the tray as the drawer over the grid (1000 × 800, the week leaves no room beside) has its edge too – 48-px steps up to 384', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 800 });
    await gotoReady(page, '/calendar');
    await page.getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ }).filter({ visible: true }).first().click();
    const drawer = page.locator(`${SCENE} [data-caldrawer="open"]`);
    await expect(drawer).toBeVisible();
    expect(Math.round(await settledWidth(drawer))).toBe(248);
    const edge = edgeOf(page, 'tray');
    await expect(edge).toHaveCount(1);
    await expect(edge).toHaveAttribute('aria-valuemax', '384');
    const before = (await boxOf(page.locator(CUR).first())).width;
    await dragEdge(page, edge, 330 - 248);
    expect(Math.abs((await settledWidth(drawer)) - 336), 'eingerastet bei 336').toBeLessThanOrEqual(0.5);
    // the drawer lies over the grid: the days keep their width, the drawer stays open
    expect(Math.abs((await boxOf(page.locator(CUR).first())).width - before), 'das Raster bleibt').toBeLessThanOrEqual(1);
    await expect(drawer).toHaveCount(1);
    await dragEdge(page, edge, 200);
    expect(Math.abs((await settledWidth(drawer)) - 384)).toBeLessThanOrEqual(0.5);
    const b = await boxOf(edgeOf(page, 'tray'));
    await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2);
    expect(Math.abs((await settledWidth(drawer)) - 248), 'Doppelklick: schmal').toBeLessThanOrEqual(0.5);
  });
});

test.describe('leiste-ziehen: keine Ziehzone am Touch', { tag: ['@board', '@details'] }, () => {
  test('iPad 820 × 1180: the details open beside the board without an edge zone (the switch changes the stage)', { tag: '@ipad' }, async ({ page }) => {
    await gotoReady(page, '/');
    await openBoardCard(page);
    await expect(hull(page)).toHaveAttribute('data-sidestate', 'open');
    await expect(page.locator('[data-paneledge]')).toHaveCount(0);
  });
});

test.describe('leiste-ziehen: beide Seiten (1440) @desktop', { tag: ['@board', '@details'] }, () => {
  test('the board with its details on the right: dragged to the left the panel grows and snaps the same way', async ({ page }) => {
    await panelSides(page, { board: 'right' });
    await gotoReady(page, '/');
    await openBoardCard(page);
    const edge = edgeOf(page);
    await expect(edge).toHaveAttribute('data-paneledgeside', 'right');
    const snaps = await boardSnapWidths(page);
    await dragEdge(page, edge, -(snaps[1] + 10 - 384));
    expect(Math.abs((await settledWidth(hull(page))) - snaps[1])).toBeLessThanOrEqual(0.5);
    await expectOnFuge(page);
    // →: narrower on the right
    await edge.focus();
    await page.keyboard.press('ArrowRight');
    await expect(edge).toHaveAttribute('aria-valuenow', '384');
  });
});
