// r12c/p15a (Auftrag runde12-los-c, Paket 15a; start = Anf. 1, 4, 5 and the early check's criteria (c) and (d)):
// - one undo stack for all views (C-E2, C-E12 (5)): an entry made on the board is undone from „Markdown“ (r14-ze, before
//   „Markdown-Editor“, r13-gk3, and „Editor & Dateien“) with the
//   button, after a reload from the pinboard with Strg+Z, and redone from the pinboard with Strg+Y – each time the app first
//   switches to the board, then the change happens there and the toast names the view; a calendar entry undone from the board
//   switches to the calendar. The undo buttons stand in every view of the wide bar.
// - the screens carry their selection through useRoutedSelection: a wheel run over 20 weeks and the drags of gestures 1–3 do
//   not render BoardScreen (renderProbe window; counter case: a click that selects renders it). The comparison of all counted
//   components with the state before the package runs at the production export (tests/perf/tools/renders.cjs).
// The case „Strg+Z auf /pinnwand nach einer Board-Aktion“ itself stands in routes.spec.ts (Anf. 5).
// Rest of the package (Anf. 2, 3, 9): the names and tooltips of the buttons say what and where, „Bearbeiten“ only on the board,
// the bar fits in all four views at 1440, 1024, 820 and 390 px, at 820 touch the details are an overlay, on the phone the compact
// bar's undo button brings a moved card back and holding it offers „Wiederholen: …“. The pattern rows: r12-muster.spec.ts.

import type { Locator, Page } from '@playwright/test';

import { ansicht, ansichtMenue, kalenderModusKnopf } from './ansicht';
import { boxOf, centerOf, expect, expectAddress, gotoReady, holdUntilLifted, mouseDrag, onScreen, SEED_COLUMNS, test } from './fixtures';

const active = (page: Page): Locator => page.locator('[data-tabscene="active"]');
const shown = (page: Page, id: string): Locator => active(page).locator(`[data-itemid="${id}"]`);
// the names say what and where once there is something to undo („Rückgängig: Element gelöscht (Wochenboard)“, Anf. 2)
const bar = (page: Page): Locator => active(page).getByRole('toolbar', { name: 'Kopfzeile' });
const undoButton = (page: Page): Locator => bar(page).getByRole('button', { name: /^Rückgängig/ });
const redoButton = (page: Page): Locator => bar(page).getByRole('button', { name: /^Wiederholen/ });
// r13-gk3 (SPEZ N187 §2.7): the views are tabs of the bar (role tab, aria-selected); on the phone the switcher (ansicht())
const viewButton = (page: Page, name: string): Locator => bar(page).getByRole('tab', { name, exact: true });

/**
 * Board: delete a card that is on screen (click, Esc ends the title edit the click opened – Los B P10 –, Delete) – one undo
 * entry of the board. The board stays mounted over view switches, so the card comes back at the same place.
 */
async function deleteCardOnBoard(page: Page): Promise<string> {
  await gotoReady(page, '/');
  const card = await onScreen(active(page).locator('[data-itemid][data-inline="1"]'), { inset: { top: 200, left: 430, bottom: 150, right: 20 } });
  const id = (await card.getAttribute('data-itemid'))!;
  await card.click();
  await page.keyboard.press('Escape');
  await expect(card.locator('textarea')).toHaveCount(0);
  await page.keyboard.press('Delete');
  // r13-u4 (U-E9): Entf asks at the card or block, the second Entf confirms
  await expect(page.locator('[data-confirm="item"]')).toBeVisible();
  await page.keyboard.press('Delete');
  await expect(page.getByRole('alert')).toContainText('Element gelöscht');
  await expect(shown(page, id)).toHaveCount(0);
  return id;
}

test.describe('r12c/p15a: Rückgängig über alle Ansichten (C-E2) @desktop', { tag: ['@navigation', '@kopfzeile'] }, () => {
  test('the wide bar carries Rückgängig and Wiederholen in all four views', async ({ page }) => {
    await gotoReady(page, '/');
    for (const [name, path] of [
      ['Kalender', '/calendar'],
      ['Pinnwand', '/pinnwand'],
      ['Markdown', '/dateien'],
      ['Wochenboard', '/'],
    ] as const) {
      await viewButton(page, name).click();
      await expectAddress(page, path);
      await expect(undoButton(page)).toBeVisible();
      await expect(redoButton(page)).toBeVisible();
    }
  });

  test('„Editor & Dateien“: the button undoes a board entry on the board – switch first, then the item is back, toast names the view', async ({ page }) => {
    const id = await deleteCardOnBoard(page);
    await viewButton(page, 'Markdown').click();
    await expectAddress(page, '/dateien');
    await undoButton(page).click();
    await expectAddress(page, '/');
    await expect(viewButton(page, 'Wochenboard')).toHaveAttribute('aria-selected', 'true');
    await expect(shown(page, id)).toHaveCount(1);
    await expect(page.getByRole('alert')).toContainText('Rückgängig: Element gelöscht (Wochenboard)');
  });

  test('after a reload on /pinnwand Strg+Z still switches to the board and undoes there (C-E12 (5))', async ({ page }) => {
    const id = await deleteCardOnBoard(page);
    await viewButton(page, 'Pinnwand').click();
    await expectAddress(page, '/pinnwand');
    await page.reload();
    await expect(viewButton(page, 'Pinnwand')).toHaveAttribute('aria-selected', 'true');
    // the stack came back from the log: the button is enabled before the key is pressed
    await expect(undoButton(page)).toBeEnabled();
    await page.keyboard.press('Control+z');
    await expectAddress(page, '/');
    // the board mounts for the first time after the reload: the card is back in its row (attached, maybe below the fold)
    await expect(page.locator(`[data-itemid="${id}"]`).first()).toBeAttached();
    await expect(page.getByRole('alert')).toContainText('Rückgängig: Element gelöscht (Wochenboard)');
  });

  test('Strg+Y on the pinboard redoes a board entry on the board', async ({ page }) => {
    const id = await deleteCardOnBoard(page);
    await page.keyboard.press('Control+z'); // on the board: undone in place, the toast names no view
    await expect(shown(page, id)).toHaveCount(1);
    await expect(page.getByRole('alert')).toContainText('Rückgängig: Element gelöscht');
    await expect(page.getByRole('alert')).not.toContainText('(Wochenboard)');
    await viewButton(page, 'Pinnwand').click();
    await expectAddress(page, '/pinnwand');
    await page.keyboard.press('Control+y');
    await expectAddress(page, '/');
    await expect(page.locator(`[data-itemid="${id}"]`)).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('Wiederholt: Element gelöscht (Wochenboard)');
  });

  test('name and tooltip of the buttons say what and where before the switch; with nothing to redo the bare word', async ({ page }) => {
    await deleteCardOnBoard(page);
    await viewButton(page, 'Pinnwand').click();
    await expectAddress(page, '/pinnwand');
    await expect(undoButton(page)).toHaveAccessibleName('Rückgängig: Element gelöscht (Wochenboard)');
    // r12fs/fs6 (fs6 Anf. 2): the tooltip names the shortcut too, the name stays
    await expect(undoButton(page)).toHaveAttribute('title', 'Rückgängig: Element gelöscht (Wochenboard) · Strg+Z');
    await expect(redoButton(page)).toHaveAccessibleName('Wiederholen');
    await expect(redoButton(page)).toBeDisabled();
  });

  // r13-gk3 (Robin N187, SPEZ §3.2, R5-E3): „Bearbeiten“ became the row „Spalten bearbeiten …“ of the board's menu „Ansicht“; the
  // page actions come from the views as rows of their own menu (the pinboard's list, the file list's import); the bar draws none.
  // Überholt durch N187: „Bearbeiten“, „Liste“ und der Import als Knöpfe der Leiste
  test('„Spalten bearbeiten …“ stands only in the board`s menu (the one view with an edit mode); the menu of every page comes from the view', async ({ page }) => {
    await gotoReady(page, '/');
    for (const [name, path, rows] of [
      ['Wochenboard', '/', ['Spalten bearbeiten …']],
      ['Kalender', '/calendar', ['Zeitbereiche bearbeiten …']],
      ['Pinnwand', '/pinnwand', ['Als Liste zeigen', 'Alles zeigen']],
      ['Markdown', '/dateien', ['Markdown importieren …']],
    ] as const) {
      await viewButton(page, name).click();
      await expectAddress(page, path);
      for (const gone of ['Bearbeiten', 'Liste', 'Markdown-Dateien importieren', 'Zeitbereiche anzeigen']) await expect(bar(page).getByRole('button', { name: gone, exact: true }), `${name}: no „${gone}“ in the bar`).toHaveCount(0);
      const menu = await ansichtMenue(page);
      for (const row of rows) await expect(menu.locator('[role^="menuitem"]').filter({ hasText: row }), `${name}: ${row}`).toHaveCount(1);
      await expect(menu.getByText('Spalten bearbeiten …', { exact: true }), `${name}: the edit mode only on the board`).toHaveCount(name === 'Wochenboard' ? 1 : 0);
      await page.keyboard.press('Escape');
    }
    // the calendar's choice Zeitbereiche | Stunden stands in its own head (r13-gk2)
    await viewButton(page, 'Kalender').click();
    await expect(kalenderModusKnopf(page, 'Zeitbereiche')).toBeVisible();
  });

  test('a calendar entry undone from the board switches to the calendar', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const block = await onScreen(active(page).locator('[data-calpage="current"] [data-itemid][role="button"]').filter({ visible: true }), { inset: { top: 200, left: 440, bottom: 100 } });
    const id = (await block.getAttribute('data-itemid'))!;
    await block.click();
    await active(page).getByRole('button', { name: 'Element löschen' }).click();
    // r14-ru (E30; Robin N237, L-78): the bin deletes a single element without a question (überholt: fs8 „asks first“)
    await expect(page.getByRole('alert')).toContainText('Element gelöscht');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(shown(page, id)).toHaveCount(0);
    await viewButton(page, 'Wochenboard').click();
    await expectAddress(page, '/');
    await undoButton(page).click();
    await expectAddress(page, '/calendar');
    await expect(viewButton(page, 'Kalender')).toHaveAttribute('aria-selected', 'true');
    await expect(shown(page, id).first()).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('Rückgängig: Element gelöscht (Kalender)');
  });
});

// ── The bar in every view and width (Anf. 2, 9): it never runs out of the window, the undo button stands everywhere ──

const VIEW_LIST = [
  ['Tagesplan', '/tagesplan'],
  ['Wochenboard', '/'],
  ['Kalender', '/calendar'],
  ['Pinnwand', '/pinnwand'],
  ['Markdown', '/dateien'],
] as const;

/** The bar's content stays inside the window: no button beyond the right edge, no overflow of the bar. */
async function expectBarFits(page: Page, note: string): Promise<void> {
  const r = await bar(page).evaluate((el) => {
    const right = Math.max(...[...el.querySelectorAll('[role="button"]')].map((b) => b.getBoundingClientRect().right));
    return { right, width: innerWidth, overflow: el.scrollWidth - el.clientWidth };
  });
  expect(r.right, `${note}: last button inside the window`).toBeLessThanOrEqual(r.width);
  expect(r.overflow, `${note}: no overflow`).toBeLessThanOrEqual(0);
}

test.describe('r12c/p15a: the bar in all views at 1440, 1024, 820 and 390', { tag: ['@kopfzeile', '@navigation'] }, () => {
  test('every view: the bar fits, Rückgängig stands in it',{ tag: ['@desktop', '@tablet', '@ipad', '@mobile'] }, async ({ page }) => {
    await gotoReady(page, '/');
    for (const [name, path] of VIEW_LIST) {
      await ansicht(page, name);
      await expectAddress(page, path);
      await expect(undoButton(page), name).toBeVisible();
      await expectBarFits(page, `${page.viewportSize()!.width} px ${name}`);
    }
  });
});

test.describe('r12c/p15a: details at 820 touch – an overlay, not the route @ipad', { tag: ['@details', '@navigation'] }, () => {
  // r13-g5, r13-g6 (Robin N083/V408): the overlay of board and calendar stood on the right; r13-kl1 (Robin N125 V481): without a
  // choice the board's stands on the left again, the calendar's stays on the right
  test('board and calendar: a tap opens the overlay (board on the left, calendar on the right); the address keeps the view (pinboard and library select nothing yet)', { tag: '@ipad' }, async ({ page }) => {
    await gotoReady(page, '/');
    // a card clear of the board's overlay on the left (r13-kl1; R13-G6-B3 had mirrored it for the right one) – the overlay is 320 px
    // wide; r14-ks (E21, L-78): three whole columns of 242 px at 820, the second begins at 326 px (before four of 178)
    const card = await onScreen(active(page).locator('[data-itemid][data-inline="1"]'), { inset: { top: 200, left: 324, bottom: 160, right: 8 } });
    const id = (await card.getAttribute('data-itemid'))!;
    await card.tap();
    await expectAddress(page, `/?item=${id}`);
    // r14-sl1 (E19, L-78): the board's details stand beside it on the left (überholt: the overlay at the left edge over the board)
    await expect(active(page).locator('[data-side="details"]')).toHaveAttribute('data-sidestate', 'open');
    await expect(active(page).locator('[data-side="details"]')).toHaveAttribute('data-sideedge', 'left');
    await viewButton(page, 'Kalender').tap();
    await expectAddress(page, '/calendar');
    const block = await onScreen(active(page).locator('[data-calpage="current"] [data-itemid][role="button"]').filter({ visible: true }), { inset: { top: 200, right: 340, bottom: 100 } });
    const bid = (await block.getAttribute('data-itemid'))!;
    await block.tap();
    // r13-u2 (U-E7): the tap opens the block's detail card – its „Details“ opens the overlay and writes ?item=
    await active(page).locator(`[data-detailcard="${bid}"]`).getByRole('button', { name: 'Details', exact: true }).tap();
    await expectAddress(page, `/calendar?item=${bid}`);
    // r12fs/fs5 (Robin N056 point 2): the board's overlay stays open in its hidden scene – the calendar's own is the one shown
    await expect(active(page).locator('[data-overlay="details"]')).toHaveAttribute('data-overlaystate', 'open');
    await expect(active(page).locator('[data-overlay="details"]')).toHaveAttribute('data-overlayedge', 'right');
  });
});

// ── Phone (390, touch): the compact bar's undo button – a card moved on the phone board comes back, holding offers redo ──

const W41 = '2026-W41';

/** One finger: down, hold (`lift`: until the card lifted, the ghost shows – L-42), then in 16 ms steps to `to` and up (CDP). */
async function finger(page: Page, from: { x: number; y: number }, opts: { holdMs?: number; lift?: boolean; to?: { x: number; y: number }; steps?: number } = {}): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
    if (opts.lift) expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
    if (opts.holdMs) await page.waitForTimeout(opts.holdMs);
    const steps = opts.to ? (opts.steps ?? 20) : 0;
    for (let i = 1; i <= steps; i++) {
      const x = from.x + ((opts.to!.x - from.x) * i) / steps;
      const y = from.y + ((opts.to!.y - from.y) * i) / steps;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id: 1 }] });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

test.describe('r12c/p15a: Rückgängig in the compact bar (phone 390) @mobile', { tag: ['@handy', '@kopfzeile'] }, () => {
  test('phone board: a card moved to the next section comes back with the bar’s button; holding it offers „Wiederholen: …“', { tag: '@mobile' }, async ({ page }) => {
    await gotoReady(page, '/');
    const [fromCol, toCol] = SEED_COLUMNS;
    const target = await onScreen(page.locator(`[data-mpage="${W41}"] [role="button"][aria-label="${toCol}, ausgeklappt"]`));
    let tb = await boxOf(target);
    // the drop point (24 px below the second section's head) must stay clear of the „Löschen“ bar at the bottom (56 px, 20 above
    // the edge: it takes a card released over it). It lay 1 px above it; r13-u13 made the phone bar 6 px taller (its faces on one
    // line with the track), the point fell on the bar and the card was deleted – scroll the page until it lies well above
    const clear = page.viewportSize()!.height - 20 - 56 - 40;
    if (tb.y + tb.height + 24 > clear) {
      const before = tb.y;
      await target.evaluate((el, dy) => {
        let s = el.parentElement;
        while (s && !(s.scrollHeight > s.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(s).overflowY))) s = s.parentElement;
        s?.scrollBy(0, dy);
      }, tb.y + tb.height + 24 - clear);
      await expect.poll(async () => (await boxOf(target)).y, 'the page scrolled').toBeLessThan(before);
      tb = await boxOf(target);
    }
    // the lowest visible card of the first section above the second
    const cards = page.locator(`[data-mpage="${W41}"] [role="button"][aria-label$=", ${fromCol}"]`);
    const idx = await cards.evaluateAll((els, limit) => {
      let best = -1;
      let bestY = -1;
      els.forEach((e, i) => {
        const r = e.getBoundingClientRect();
        if (r.y >= 120 && r.bottom <= limit && r.y > bestY) {
          best = i;
          bestY = r.y;
        }
      });
      return best;
    }, tb.y);
    expect(idx, 'a card of the first section above the second in view').toBeGreaterThanOrEqual(0);
    const label = (await cards.nth(idx).getAttribute('aria-label'))!;
    const sameCard = page.locator(`[data-mpage="${W41}"] [role="button"][aria-label="${label}"]`);
    // r14-ks (E22, L-78): the hold on the card's body lifts it (before its grip at the right)
    const c = await boxOf(cards.nth(idx));
    await finger(page, { x: c.x + 40, y: c.y + c.height / 2 }, { lift: true, to: { x: 200, y: tb.y + tb.height + 24 } });
    await expect(page.getByRole('alert')).toContainText('Umkategorisiert');
    await expect(sameCard, 'the card left its section').toHaveCount(0);

    // the bar's button names the action and the view, and takes it back
    await expect(undoButton(page)).toHaveAccessibleName(/^Rückgängig: Umkategorisiert/);
    await undoButton(page).tap();
    await expect(sameCard, 'back in its section').toHaveCount(1);

    // holding the button: the small menu offers „Wiederholen: …“, a tap on it redoes
    const ub = await boxOf(undoButton(page));
    await finger(page, { x: ub.x + ub.width / 2, y: ub.y + ub.height / 2 }, { holdMs: 750 });
    const redo = page.getByRole('menuitem', { name: /^Wiederholen: Umkategorisiert/ });
    await expect(redo).toBeVisible();
    await redo.tap();
    await expect(sameCard).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('Wiederholt: Umkategorisiert');
  });

  test('every view: the compact bar carries the undo button (44 px), nothing runs out of the window', { tag: '@mobile' }, async ({ page }) => {
    await gotoReady(page, '/');
    for (const [name, path] of VIEW_LIST) {
      // r13-gk3: the phone changes the view through its switcher (SPEZ §2.6)
      await ansicht(page, name);
      await expectAddress(page, path);
      const b = await boxOf(undoButton(page));
      expect(b.width, name).toBeGreaterThanOrEqual(44);
      expect(b.height, name).toBeGreaterThanOrEqual(44);
      await expectBarFits(page, `390 px ${name}`);
    }
  });
});

// ── (d) renders of the screens in scroll and drag frames (renderProbe window, Perf-HUD on through ?hud=1) ──

type Counts = Record<string, number>;

async function windowReady(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow)).toBe('object');
}

async function startWindow(page: Page, label: string): Promise<void> {
  const opened = await page.evaluate((l) => (window as unknown as { __appRenderWindow: { start(l: string): boolean } }).__appRenderWindow.start(l), label);
  expect(opened).toBe(true);
}

async function stopWindow(page: Page): Promise<Counts> {
  return page.evaluate(() => (window as unknown as { __appRenderWindow: { stop(): Record<string, number> } }).__appRenderWindow.stop());
}

/** Week of the board row at the top of the visible area (below the head and the column heads). */
async function topWeek(page: Page): Promise<string | undefined> {
  return page.evaluate(() => {
    let best: { week: string; top: number } | undefined;
    for (const el of document.querySelectorAll<HTMLElement>('[data-tabscene="active"] [data-boardweek]')) {
      const r = el.getBoundingClientRect();
      if (r.bottom <= 160 || r.height === 0) continue;
      if (!best || r.top < best.top) best = { week: el.dataset.boardweek!, top: r.top };
    }
    return best?.week;
  });
}

test.describe('r12c/p15a: no screen render per scroll or drag frame (early check (d)) @desktop', { tag: ['@messung', '@board'] }, () => {
  test('a wheel run over 20 weeks and gestures 1–3 do not render BoardScreen; a selecting click does', async ({ page }) => {
    test.setTimeout(150_000);
    await gotoReady(page, '/?hud=1');
    await windowReady(page);
    const counts: Record<string, Counts> = {};

    // wheel: 120 px per tick and frame until 20 further weeks have reached the top
    const weeks = new Set<string>();
    await page.mouse.move(800, 500);
    await startWindow(page, 'wheel-20-weeks');
    for (let tick = 0; weeks.size <= 20 && tick < 400; tick++) {
      await page.mouse.wheel(0, 120);
      await page.waitForTimeout(16);
      if (tick % 4 === 0) {
        const w = await topWeek(page);
        if (w) weeks.add(w);
      }
    }
    await page.waitForTimeout(600);
    counts.wheel = await stopWindow(page);
    expect(weeks.size, 'weeks that passed the top').toBeGreaterThan(20);

    // gestures 1–3 (PROTOKOLL §2, one run each): reorder in the cell, move to the next column, week change by auto-scroll
    await page.goto('/?hud=1');
    await windowReady(page);
    const cards = async () => {
      const list = await active(page).locator('[data-itemid][data-inline="1"]').all();
      const out: { box: { x: number; y: number; width: number; height: number } }[] = [];
      for (const c of list) {
        const box = await c.boundingBox();
        if (box && box.y > 200 && box.y + box.height < 760 && box.x > 80 && box.width > 60) out.push({ box });
      }
      return out;
    };
    const visible = await cards();
    expect(visible.length).toBeGreaterThan(3);
    const mid = (b: { x: number; y: number; width: number; height: number }) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
    const a = visible[0].box;
    const sameColumn = visible.find((c) => Math.abs(c.box.x - a.x) < 4 && c.box.y > a.y + 2 * a.height);
    const nextColumn = visible.find((c) => c.box.x > a.x + a.width);
    expect(sameColumn && nextColumn, 'targets for gestures 1 and 2').toBeTruthy();
    await startWindow(page, 'gesture-1');
    await mouseDrag(page, mid(a), { x: mid(a).x + 6, y: mid(sameColumn!.box).y + 4 }, { steps: 40 });
    await page.waitForTimeout(800);
    counts.gesture1 = await stopWindow(page);

    const b = (await cards())[0].box;
    await startWindow(page, 'gesture-2');
    await mouseDrag(page, mid(b), { x: mid(nextColumn!.box).x, y: mid(b).y + 10 }, { steps: 40 });
    await page.waitForTimeout(800);
    counts.gesture2 = await stopWindow(page);

    const c = (await cards())[0].box;
    const viewport = page.viewportSize()!;
    const edge = { x: mid(c).x + 4, y: viewport.height - 12 };
    await startWindow(page, 'gesture-3');
    // to the lower edge and hold there with ±1 px jitter while the auto-scroll runs (PROTOKOLL §2: ≥ 1.5 s)
    await mouseDrag(page, mid(c), edge, {
      steps: 36,
      during: async () => {
        for (let i = 0; i < 100; i++) {
          await page.mouse.move(edge.x, edge.y + (i % 2 ? 1 : -1));
          await page.waitForTimeout(16);
        }
      },
    });
    await page.waitForTimeout(800);
    counts.gesture3 = await stopWindow(page);

    // counter case: a click that selects renders the screen (its selection changes)
    const target = await onScreen(active(page).locator('[data-itemid][data-inline="1"]'), { inset: { top: 200, left: 430, bottom: 120, right: 20 } });
    await startWindow(page, 'select');
    await page.mouse.click((await centerOf(target)).x, (await centerOf(target)).y);
    await expect(active(page).locator('[data-panel="details"]')).toHaveCount(1);
    await page.waitForTimeout(600);
    counts.select = await stopWindow(page);

    test.info().annotations.push({ type: 'renders', description: JSON.stringify(counts) });
    for (const key of ['wheel', 'gesture1', 'gesture2', 'gesture3'] as const) expect(counts[key].BoardScreen ?? 0, `${key}: BoardScreen`).toBe(0);
    // plausibility: the windows counted (the drags render the board's cards), and the zero has its counter case in this run
    expect(counts.gesture2.Card ?? 0, 'gesture 2 counts card renders').toBeGreaterThan(0);
    expect(counts.select.BoardScreen ?? 0, 'counter case').toBeGreaterThan(0);
  });
});
