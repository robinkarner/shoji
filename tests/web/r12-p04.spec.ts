// r12s/p04 (Robin N038 Punkt 1, N042, E-01 = A): a round checkbox on every card – board, phone board, calendar block, tray chip.
// Always visible on the right, open = ring, done = good fill with a tick. A click
// or tap toggles done with an undo toast and never selects, counts a double tap or lifts the card; the card itself still
// selects and drags. role="checkbox", aria-checked, label „Erledigt“; one tab stop per card stays (the checkbox is none).
// Touch hit area ≥ 44 px; the title never runs under the checkbox and the board does not spring after loading.
// r12fs/fs7 (Robin N056 Punkt 1, FS-E1; overrides „bottom right like the old tick“, Z14): on the card the circle is 20 px and
// stands in the vertical middle (±1 px) at every height, 17 px in from the right in every input mode (r14-ks, E22, L-78: the mobile
// web's 44-px grip and its dots are gone – before the circle stood level with them, 46 px in); the tick sits in the middle of
// the circle (±0.5 px) on card, block and details; in the tall block the circle is on the first title line; the ghost's circle
// stands where the card's stood.
// Nachbesserung after Prüfung 1: a sideways swipe from the checkbox is no browser gesture (P04-B1); in the compact density at
// touch the area reaches out by half the card gap (P04-B2); the item's title is the checkbox's description (P04-B3); from the
// keyboard the focus stays in the board when the card disappears (P04-B4); holding and dragging from the checkbox lifts
// nothing at touch and in the calendar (P04-B6).
import type { Locator, Page } from '@playwright/test';

import { boxOf, detailsDoneBox, expect, expectShown, gotoReady, holdUntilLifted, mouseDrag, onScreen, type Point, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;

const checkboxOf = (page: Page, id: string) => page.locator(`${SCENE} [data-checkfor="${id}"]`);
const toast = (page: Page) => page.getByRole('alert');

/** A board card fully in view (away from head, toast and auto-scroll zones), open or done as asked; returns id and locator. */
async function pickBoardCard(page: Page, done = false): Promise<{ id: string; card: Locator; box: Locator }> {
  const ids = await page.locator(`${SCENE} [data-itemid][data-inline="1"]`).evaluateAll(
    (els, wantDone) =>
      els
        .filter((e) => {
          const r = e.getBoundingClientRect();
          const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          const isDone = /, erledigt/.test(e.getAttribute('aria-label') ?? '');
          return r.width > 0 && r.top > 160 && r.bottom < innerHeight - 140 && r.left >= 0 && r.right <= innerWidth && !!at && e.contains(at) && isDone === wantDone;
        })
        .map((e) => e.getAttribute('data-itemid') ?? ''),
    done,
  );
  expect(ids.length, 'a card in view').toBeGreaterThan(0);
  const id = ids[0];
  return { id, card: page.locator(`${SCENE} [data-itemid="${id}"]`), box: checkboxOf(page, id) };
}

/** Centre of the visual circle (the checkbox's face), not of its hit area. */
async function faceCenter(box: Locator): Promise<Point> {
  return box.evaluate((el) => {
    const ring = [...el.querySelectorAll<HTMLElement>('div')].find((d) => parseFloat(getComputedStyle(d).borderTopWidth) > 0);
    const r = (ring ?? el).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
}

async function ringOf(box: Locator): Promise<{ size: number; color: string; filled: number }> {
  return box.evaluate((el) => {
    const divs = [...el.querySelectorAll<HTMLElement>('div')];
    const ring = divs.find((d) => parseFloat(getComputedStyle(d).borderTopWidth) > 0)!;
    // the good fill (with the tick) is the ring's sibling in the face (r12fs/fs7), mounted only while done
    const face = ring.parentElement!;
    let fill: Element | null = face.querySelector('svg');
    while (fill && fill.parentElement !== face) fill = fill.parentElement;
    return { size: ring.getBoundingClientRect().width, color: getComputedStyle(ring).borderTopColor, filled: fill ? Number(getComputedStyle(fill).opacity) : 0 };
  });
}

/** r12fs/fs7: how far the tick's drawn path (its bounding box) lies from the circle's middle. */
async function tickOffset(box: Locator): Promise<{ dx: number; dy: number; size: number }> {
  return box.evaluate((el) => {
    const ring = [...el.querySelectorAll<HTMLElement>('div')].find((d) => parseFloat(getComputedStyle(d).borderTopWidth) > 0)!;
    const r = ring.getBoundingClientRect();
    const p = el.querySelector('svg path')!.getBoundingClientRect();
    return { dx: p.left + p.width / 2 - (r.left + r.width / 2), dy: p.top + p.height / 2 - (r.top + r.height / 2), size: el.querySelector('svg')!.getBoundingClientRect().width };
  });
}

/**
 * r12fs/fs7: the tick at rest – the done fill fades in and grows from 55 % (opacity and transform): wait for the full fill and
 * the tick's full size (checkTickSize: 20 → 14, 14 → 10).
 */
async function settledTick(box: Locator, tick: number): Promise<{ dx: number; dy: number; size: number }> {
  await expect.poll(async () => (await ringOf(box)).filled).toBe(1);
  await expect.poll(async () => (await tickOffset(box)).size).toBeCloseTo(tick, 1);
  return tickOffset(box);
}

/**
 * r14-ks (E22): the card's frame (the checkbox's clip box sits in it beside the card's view) has no grip and no grip dots any more.
 * r14-gp (E35, Robin N265; L-78): the corner dots in the card's padding (`data-gripdots`) are no grip – left out here.
 */
async function gripsInFrame(box: Locator): Promise<number> {
  return box.evaluate((el) => {
    const frame = el.parentElement!.parentElement!;
    const dots = [...frame.querySelectorAll('div')].filter((d) => {
      const r = d.getBoundingClientRect();
      return r.width === 2 && r.height === 2 && Number(getComputedStyle(d).opacity) > 0 && !d.closest('[data-gripdots]');
    }).length;
    return frame.querySelectorAll('[aria-label="Griff zum Verschieben"]').length + dots;
  });
}

async function tapAt(page: Page, at: Point, holdMs = 50): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
    await page.waitForTimeout(holdMs);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

const search = (page: Page) => new URL(page.url()).search;

/** CDP touch from `from` to `to`: hold `holdMs`, then `steps` moves; `each` runs after every move (sampling during the drag). */
async function touchPath(page: Page, from: Point, to: Point, opts: { holdMs?: number; steps?: number; each?: () => Promise<void> } = {}): Promise<void> {
  const steps = opts.steps ?? 15;
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
    await page.waitForTimeout(opts.holdMs ?? 30);
    for (let i = 1; i <= steps; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps, id: 1 }] });
      await page.waitForTimeout(16);
      if (opts.each) await opts.each();
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/** Does a press at this point land in this checkbox's own hit area (not the card's, not a neighbour's)? */
const hitsCheckbox = (box: Locator, at: Point) =>
  box.evaluate((el, p) => {
    const hit = document.elementFromPoint(p.x, p.y);
    return !!hit && hit.closest('[data-checkfor]') === el;
  }, at);

/** The tallest open card in view (there the old bottom placement and the middle lie farthest apart): its id and box. */
async function tallestOpenCard(page: Page): Promise<{ id: string; c: { x: number; y: number; width: number; height: number } }> {
  const id = await page.locator(`${SCENE} [data-itemid][data-inline="1"]`).evaluateAll((els) => {
    const ok = els.filter((e) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.top > 200 && r.bottom < innerHeight - 160 && r.left > 0 && r.right < innerWidth && !/, erledigt/.test(e.getAttribute('aria-label') ?? '');
    });
    return ok.sort((a, b) => b.getBoundingClientRect().height - a.getBoundingClientRect().height)[0]?.getAttribute('data-itemid') ?? '';
  });
  expect(id, 'an open card in view').not.toBe('');
  const c = await boxOf(page.locator(`${SCENE} [data-itemid="${id}"]`));
  expect(c.height, 'a card of several lines').toBeGreaterThan(50);
  return { id, c };
}

/**
 * The lifted ghost's layout without its transform (tilt, lift scale, place): its circle relative to its corner, its size and the
 * 2-px dots it draws (r14-ks: none – the 44-px grip of the mobile web showed four).
 */
async function liftedGhost(page: Page): Promise<{ x: number; y: number; w: number; h: number; dots: number }> {
  const ghost = page.locator('[data-dragghost]');
  await expect.poll(() => ghost.evaluate((g) => Number(getComputedStyle(g).opacity))).toBeGreaterThan(0.9);
  return ghost.evaluate((g) => {
    const old = g.style.transform;
    g.style.transform = 'none';
    try {
      const box = g.getBoundingClientRect();
      const divs = [...g.querySelectorAll<HTMLElement>('div')];
      // the ring: the round 20-px layer with a border (Chrome snaps its 1.5-px border to whole device pixels)
      const ring = divs
        .find((d) => {
          const cs = getComputedStyle(d);
          return parseFloat(cs.borderTopWidth) > 0 && Math.abs(d.getBoundingClientRect().width - 20) < 0.5 && parseFloat(cs.borderTopLeftRadius) >= 9;
        })!
        .getBoundingClientRect();
      // r14-gp (E35; L-78): the corner dots (`data-gripdots`, the ghost carries them as the card at rest) are no grip
      const dots = divs.filter((d) => {
        const r = d.getBoundingClientRect();
        return r.width === 2 && r.height === 2 && Number(getComputedStyle(d).opacity) > 0 && !d.querySelector('div') && !d.closest('[data-gripdots]');
      }).length;
      return { x: ring.left + ring.width / 2 - box.left, y: ring.top + ring.height / 2 - box.top, w: box.width, h: box.height, dots };
    } finally {
      g.style.transform = old;
    }
  });
}

/**
 * r12fs/fs7 at touch (mobile web): every card in view has its circle in the vertical middle (±1 px), 17 px in from the right
 * (r14-ks: no grip beside it), with a 44-px hit area centred on it. Returns the cards it checked.
 */
async function expectCentredCircles(page: Page): Promise<{ id: string }[]> {
  const cards = await page.locator(`${SCENE} [data-itemid][data-inline="1"]`).evaluateAll((els) =>
    els
      .map((e) => ({ id: e.getAttribute('data-itemid') ?? '', r: e.getBoundingClientRect().toJSON() as DOMRect }))
      .filter(({ r }) => r.width > 0 && r.top > 160 && r.bottom < innerHeight - 140 && r.left >= 0 && r.right <= innerWidth),
  );
  expect(cards.length, 'cards in view').toBeGreaterThan(4);
  expect(new Set(cards.map((c) => Math.round(c.r.height))).size, 'cards of different heights').toBeGreaterThan(1);
  for (const c of cards) {
    const box = checkboxOf(page, c.id);
    const face = await faceCenter(box);
    const hit = await boxOf(box);
    expect(Math.abs(face.y - (c.r.top + c.r.height / 2)), `${c.id} (${c.r.height} px): middle ±1`).toBeLessThanOrEqual(1);
    expect(Math.abs(c.r.right - (face.x + 10) - 17), `${c.id}: the circle 17 px in from the right`).toBeLessThanOrEqual(1);
    expect(await gripsInFrame(box), `${c.id}: no grip, no dots`).toBe(0);
    expect(hit.width, `${c.id}: 44 px wide`).toBeGreaterThanOrEqual(44);
    expect(hit.height, `${c.id}: 44 px tall where the card allows`).toBeGreaterThanOrEqual(Math.min(44, c.r.height) - 0.5);
    expect(Math.abs(hit.y + hit.height / 2 - face.y), `${c.id}: the hit area centred on the circle`).toBeLessThanOrEqual(1);
  }
  return cards;
}
test.describe('r12s/p04 board: checkbox on every card', { tag: ['@desktop', '@board'] }, () => {
  test('every card has a round checkbox at the right with role, aria-checked and the label „Erledigt“; no tab stop', async ({ page }) => {
    await gotoReady(page, '/');
    const cards = await page.locator(`${SCENE} [data-itemid][data-inline="1"]`).evaluateAll((els) =>
      els
        .filter((e) => {
          const r = e.getBoundingClientRect();
          return r.width > 0 && r.top > 100 && r.bottom < innerHeight;
        })
        .map((e) => {
          const r = e.getBoundingClientRect();
          // title lines (line height 18) and the meta line below the title
          const t = e.querySelector('[data-cardtitle]')?.getBoundingClientRect();
          const lines = t ? Math.round(t.height / 18) : 1;
          const meta = !!t && r.bottom - t.bottom > 20;
          return { id: e.getAttribute('data-itemid') ?? '', done: /, erledigt/.test(e.getAttribute('aria-label') ?? ''), r: r.toJSON() as DOMRect, lines, meta };
        }),
    );
    expect(cards.length).toBeGreaterThan(10);
    expect(cards.some((c) => c.done) && cards.some((c) => !c.done), 'open and done cards in view').toBe(true);
    // r12fs/fs7: one-, two- and three-line cards and cards with the meta line in view
    for (const lines of [1, 2, 3]) expect(cards.some((c) => c.lines === lines), `a ${lines}-line card in view`).toBe(true);
    expect(cards.some((c) => c.meta) && cards.some((c) => !c.meta), 'cards with and without the meta line').toBe(true);
    for (const c of cards) {
      const box = checkboxOf(page, c.id);
      await expect(box).toHaveCount(1);
      await expect(box).toHaveAttribute('role', 'checkbox');
      await expect(box).toHaveAttribute('aria-label', 'Erledigt');
      await expect(box).toHaveAttribute('aria-checked', String(c.done));
      await expect(box).toHaveAttribute('tabindex', '-1');
      const face = await faceCenter(box);
      // right part of the card: 17 px in, 20 px wide – the middle 27 px from the right edge
      expect(face.x, `${c.id}: right part`).toBeCloseTo(c.r.right - 27, 0);
      // r12fs/fs7: in the vertical middle of the card at every height (lines, meta line)
      expect(Math.abs(face.y - (c.r.top + c.r.height / 2)), `${c.id} (${c.lines} lines, meta ${c.meta}): middle ±1`).toBeLessThanOrEqual(1);
    }
    const ring = await ringOf(checkboxOf(page, cards.find((c) => !c.done)!.id));
    expect(ring.size, 'visually 20 px').toBeCloseTo(20, 0);
    expect(ring.filled, 'open: no fill').toBe(0);
    const doneRing = await ringOf(checkboxOf(page, cards.find((c) => c.done)!.id));
    expect(doneRing.filled, 'done: good fill').toBe(1);
  });

  test('the tick sits in the middle of the circle (±0.5 px) on the card and in the details – 14 px in the 20-px circle', async ({ page }) => {
    await gotoReady(page, '/');
    const { id, card } = await pickBoardCard(page, true);
    const tick = await settledTick(checkboxOf(page, id), 14);
    expect(Math.abs(tick.dx), `card: tick x ${tick.dx.toFixed(2)}`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(tick.dy), `card: tick y ${tick.dy.toFixed(2)}`).toBeLessThanOrEqual(0.5);
    // the details of the same item: the same building block, 20 px
    await card.click({ position: { x: 20, y: 10 } });
    await page.keyboard.press('Escape');
    const details = detailsDoneBox(page).filter({ visible: true }).first();
    await expect(details).toHaveAttribute('aria-checked', 'true');
    expect((await ringOf(details)).size).toBeCloseTo(20, 0);
    const dt = await settledTick(details, 14);
    expect(Math.abs(dt.dx), `details: tick x ${dt.dx.toFixed(2)}`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(dt.dy), `details: tick y ${dt.dy.toFixed(2)}`).toBeLessThanOrEqual(0.5);
  });

  test('lifting a card: the ghost’s circle stands where the card’s stood – no jump (±1 px)', async ({ page }) => {
    await gotoReady(page, '/');
    const { id, c } = await tallestOpenCard(page);
    const face = await faceCenter(checkboxOf(page, id));
    const atRest = { x: face.x - c.x, y: face.y - c.y };
    const from = { x: c.x + 30, y: c.y + c.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 8, from.y + 8, { steps: 4 });
    await page.mouse.move(from.x + 40, from.y + 60, { steps: 8 });
    const lifted = await liftedGhost(page);
    await page.mouse.move(from.x, from.y, { steps: 8 });
    await page.mouse.up();
    expect(Math.abs(lifted.w - c.width) + Math.abs(lifted.h - c.height), 'the ghost has the card’s size').toBeLessThan(1);
    expect(Math.abs(lifted.x - atRest.x), `ghost x ${lifted.x.toFixed(1)} vs ${atRest.x.toFixed(1)}`).toBeLessThanOrEqual(1);
    expect(Math.abs(lifted.y - atRest.y), `ghost y ${lifted.y.toFixed(1)} vs ${atRest.y.toFixed(1)}`).toBeLessThanOrEqual(1);
  });

  test('a click toggles done with an undo toast – no selection, no double-tap edit, no drag; undo restores it', async ({ page }) => {
    await gotoReady(page, '/');
    const { card, box } = await pickBoardCard(page, false);
    const before = await boxOf(card);
    const at = await faceCenter(box);
    await page.mouse.click(at.x, at.y);
    await expect(box).toHaveAttribute('aria-checked', 'true');
    await expect(card).toHaveAttribute('aria-label', /, erledigt/);
    await expect(toast(page)).toContainText('Erledigt');
    expect(search(page), 'nothing selected').toBe('');
    await expect(card).not.toHaveAttribute('aria-label', /ausgewählt/);
    await expect(page.locator('[data-panel="details"]')).toHaveCount(0);
    // a second click right after: toggles back, opens no title editor (no double-tap detection)
    await page.mouse.click(at.x, at.y);
    await expect(box).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByRole('textbox', { name: 'Titel bearbeiten' })).toHaveCount(0);
    await expect(toast(page)).toContainText('Wieder offen');
    // the card has not moved
    const after = await boxOf(card);
    expect(Math.abs(after.x - before.x) + Math.abs(after.y - before.y)).toBeLessThan(1);
    // undo restores „Wieder offen“ → done again, a second undo → open
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(box).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Control+z');
    await expect(box).toHaveAttribute('aria-checked', 'false');
  });

  test('pressing on the checkbox and moving does not lift the card; the card body still drags and selects', async ({ page }) => {
    await gotoReady(page, '/');
    const { id, card, box } = await pickBoardCard(page, false);
    const start = await boxOf(card);
    const at = await faceCenter(box);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(at.x + (260 * i) / 20, at.y + (30 * i) / 20);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await page.waitForTimeout(500);
    const still = await boxOf(card);
    expect(Math.abs(still.x - start.x) + Math.abs(still.y - start.y), 'no drag from the checkbox').toBeLessThan(1);
    await expect(box).toHaveAttribute('aria-checked', 'false');
    await expect(toast(page)).toHaveCount(0);
    // the body: a click selects, a drag moves (and undo puts it back)
    await page.mouse.click(start.x + 30, start.y + start.height / 2);
    await expect(card).toHaveAttribute('aria-label', /ausgewählt/);
    // r12s/p10 (Robin N024): the click also opened the title in the card – the first Esc ends that edit, the second clears the selection
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    // r12s/p08 (Robin N046): the details open WITH the click and the board makes room at once (r13-g5 to r13-kl1 on its right,
    // the columns narrowed; on the left – the default again since r13-kl1 – it glides 346 px to the right); Esc lets it glide back – the card is at its old place again only when
    // the hull is shut (before r12s/p08, the panel waited 380 ms and nothing moved)
    await expect(page.locator(`${SCENE} [data-side="details"]`)).toHaveAttribute('data-sidestate', 'closed');
    await expect.poll(() => page.locator(`${SCENE} [data-side="details"]`).evaluate((el) => Math.round(el.getBoundingClientRect().width))).toBe(0);
    await expect.poll(async () => Math.round((await boxOf(card)).x)).toBe(Math.round(start.x));
    const from = { x: start.x + 30, y: start.y + start.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(from.x + (330 * i) / 20, from.y + (10 * i) / 20);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await expect(toast(page)).toContainText('Umkategorisiert');
    await page.keyboard.press('Control+z');
    await expect.poll(async () => Math.round((await boxOf(page.locator(`${SCENE} [data-itemid="${id}"]`))).x)).toBe(Math.round(start.x));
  });

  test('hover: the checkbox shows its hover state, the card keeps its hover; the title never runs under the checkbox', async ({ page }) => {
    await gotoReady(page, '/');
    const { card, box } = await pickBoardCard(page, false);
    const restRing = (await ringOf(box)).color;
    const cardBorder = () => card.evaluate((el) => getComputedStyle(el.firstElementChild as HTMLElement).borderTopColor);
    const restBorder = await cardBorder();
    const b = await boxOf(card);
    await page.mouse.move(b.x + 30, b.y + b.height / 2);
    await expect.poll(cardBorder, 'card hover').not.toBe(restBorder);
    const hoverBorder = await cardBorder();
    const at = await faceCenter(box);
    await page.mouse.move(at.x, at.y);
    await expect.poll(async () => (await ringOf(box)).color, 'checkbox hover: stronger ring').not.toBe(restRing);
    expect(await cardBorder(), 'the card stays hovered over its checkbox').toBe(hoverBorder);
    // every title in view ends before the checkbox (the reserve in cardTextWidth): every visible glyph – a space at the end of a
    // wrapped line hangs into the padding (white-space: pre-wrap) and draws nothing (r12fs/fs7: with the 20-px circle the title
    // „Kino zweiter Anlauf …“ wraps after a space that hangs 1.5 px past the line; its glyphs end 6 px before the ring)
    const overlaps = await page.locator(`${SCENE} [data-itemid][data-inline="1"]`).evaluateAll((els) => {
      const out: string[] = [];
      for (const e of els) {
        const r = e.getBoundingClientRect();
        if (r.width === 0 || r.top < 100 || r.bottom > innerHeight) continue;
        const id = e.getAttribute('data-itemid');
        const ring = [...(document.querySelector(`[data-tabscene="active"] [data-checkfor="${id}"]`)?.querySelectorAll<HTMLElement>('div') ?? [])].find((d) => parseFloat(getComputedStyle(d).borderTopWidth) > 0);
        if (!ring) continue;
        const left = ring.getBoundingClientRect().left;
        for (const t of e.querySelectorAll<HTMLElement>('div[dir="auto"]')) {
          const walker = document.createTreeWalker(t, NodeFilter.SHOW_TEXT);
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            const text = n.textContent ?? '';
            for (let i = 0; i < text.length; i++) {
              if (/\s/.test(text[i])) continue;
              const range = document.createRange();
              range.setStart(n, i);
              range.setEnd(n, i + 1);
              for (const rect of range.getClientRects()) if (rect.width > 0 && rect.right > left - 4) out.push(`${id} „${text[i]}“: ${rect.right.toFixed(1)} > ${(left - 4).toFixed(1)}`);
            }
          }
        }
      }
      return out;
    });
    expect(overlaps).toEqual([]);
  });

  test('keyboard: Space on the focused checkbox toggles; D on the focused card toggles via the same action', async ({ page }) => {
    await gotoReady(page, '/');
    const { card, box } = await pickBoardCard(page, false);
    await box.focus();
    await page.keyboard.press(' ');
    await expect(box).toHaveAttribute('aria-checked', 'true');
    await expect(toast(page)).toContainText('Erledigt');
    await card.focus();
    await page.keyboard.press('d');
    await expect(box).toHaveAttribute('aria-checked', 'false');
    await expect(toast(page)).toContainText('Wieder offen');
  });

  test('right click on the checkbox opens the card menu; the details checkbox toggles the same state', async ({ page }) => {
    await gotoReady(page, '/');
    const { card, box } = await pickBoardCard(page, false);
    const at = await faceCenter(box);
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await expect(page.getByRole('menu', { name: /^Element: / })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu', { name: /^Element: / })).toHaveCount(0);
    const b = await boxOf(card);
    await page.mouse.click(b.x + 30, b.y + b.height / 2);
    await expect(detailsDoneBox(page)).toHaveAttribute('aria-checked', 'false');
    await detailsDoneBox(page).click();
    await expect(box).toHaveAttribute('aria-checked', 'true');
    await expect(detailsDoneBox(page)).toHaveAttribute('aria-checked', 'true');
  });

  test('the checkbox is named „Erledigt“ and described by the item’s title, through its tooltip (P04-B3)', async ({ page }) => {
    await gotoReady(page, '/');
    const { card, box } = await pickBoardCard(page, false);
    await expect(box).toHaveAccessibleName('Erledigt');
    const tip = (await box.getAttribute('title')) ?? '';
    expect(tip.startsWith('Als erledigt markieren – '), tip).toBe(true);
    const title = tip.slice('Als erledigt markieren – '.length);
    expect((await card.getAttribute('aria-label'))?.startsWith(`${title}, `), 'the card’s label starts with the same title').toBe(true);
    await expect(box).toHaveAccessibleDescription(tip);
    // no second copy of the title in the DOM: a lookup by the title finds the card's title only
    await expect(card.getByText(title, { exact: true })).toHaveCount(1);
    await expect(box.locator('xpath=../..').getByText(title, { exact: true }), 'card and checkbox together').toHaveCount(1);
    // done: the tooltip says what a press does now
    await box.click();
    await expect(box).toHaveAttribute('title', `Wieder offen – ${title}`);
  });

  test('keyboard with „Erledigte ausblenden“: Space and Enter on the checkbox hand the focus to a card, as D does (P04-B4)', async ({ page }) => {
    await gotoReady(page, '/');
    // r13-u13: the switch „Erledigte anzeigen“ in the menu „Ansicht ▾“
    await page.locator(SCENE).getByRole('button', { name: /^Ansicht(?! wechseln)/ }).first().click();
    await page.getByRole('menu', { name: 'Ansicht' }).getByRole('menuitemcheckbox', { name: /^Erledigte anzeigen/ }).click();
    await page.keyboard.press('Escape');
    const focusedCard = () => page.evaluate(() => document.activeElement?.closest('[data-tabscene="active"] [data-itemid]')?.getAttribute('data-itemid') ?? null);
    for (const key of [' ', 'Enter']) {
      const { id, box } = await pickBoardCard(page, false);
      await box.focus();
      await page.keyboard.press(key);
      // the card is gone with its checkbox; the focus is on another card of the board, not on the page
      await expect(page.locator(`${SCENE} [data-itemid="${id}"]`)).toHaveCount(0);
      await expect.poll(focusedCard, `focus after ${JSON.stringify(key)}`).not.toBeNull();
      expect(await focusedCard()).not.toBe(id);
    }
    await expect(toast(page)).toContainText('Erledigt');
  });});

test.describe('r12s/p04 phone board (touch)', { tag: ['@mobile', '@handy'] }, () => {
  // r14-ks (E22, L-78): no grip – the hit area at the card's right edge (before left of the 44-px grip), the circle 17 px in
  test('a tap on the checkbox toggles done with undo – no details, no lift; hit area ≥ 44 px at the right, no grip', async ({ page }) => {
    await gotoReady(page, '/');
    // at touch the card's own view is the button (no data-itemid); the checkbox carries the id and sits in the card's view
    const box = await onScreen(page.locator('[data-mpage="2026-W41"] [data-checkfor]'), { inset: { top: 160, bottom: 160 }, hitTest: false });
    const hit = await boxOf(box);
    const c = await box.evaluate((el) => el.parentElement!.getBoundingClientRect().toJSON() as DOMRect);
    expect(hit.width, 'touch hit width').toBeGreaterThanOrEqual(44);
    expect(hit.height, 'touch hit height').toBeGreaterThanOrEqual(Math.min(44, c.height) - 0.5);
    expect(hit.x + hit.width, 'inside the card').toBeLessThanOrEqual(c.x + c.width + 0.5);
    expect(hit.x + hit.width, 'at the right edge (no grip beside it)').toBeGreaterThan(c.x + c.width - 10);
    expect(await gripsInFrame(box), 'no grip, no dots').toBe(0);
    const before = await box.getAttribute('aria-checked');
    const at = await faceCenter(box);
    // r12fs/fs7: the circle in the middle of the card, 17 px in from its right edge
    expect(Math.abs(c.x + c.width - (at.x + 10) - 17), 'the circle 17 px in').toBeLessThanOrEqual(1);
    expect(Math.abs(at.y - (c.y + c.height / 2))).toBeLessThanOrEqual(1);
    expect((await ringOf(box)).size).toBeCloseTo(20, 0);
    await tapAt(page, at);
    await expect(box).not.toHaveAttribute('aria-checked', before ?? 'false');
    await expect(toast(page)).toContainText(before === 'true' ? 'Wieder offen' : 'Erledigt');
    expect(new URL(page.url()).pathname, 'no details route').toBe('/');
    // a long press on the checkbox lifts nothing either – right after the first tap, while the fill may still fade (r14-ks: a press
    // that began on the fading fill lost its end when the fill unmounted – the face takes no press now, the checkbox does)
    await tapAt(page, at, 400);
    await expect(box).toHaveAttribute('aria-checked', before ?? 'false');
    // r14-gf11: tap „Rückgängig“ once the toast shows as iOS sees it (opacity ≥ 0.01) – the iPhone would not hit it while it
    // fades in. (The hit rule's earlier finding in this case was not the toast but the checkbox's fill fading out under the long
    // press, a layer inside the checkbox that iOS skips while it hits the checkbox; since R14-GF11-B1 no finding.)
    const undo = toast(page).getByRole('button', { name: 'Rückgängig' });
    await expectShown(undo);
    const t = await boxOf(undo);
    await tapAt(page, { x: t.x + t.width / 2, y: t.y + t.height / 2 });
    await expect(box).not.toHaveAttribute('aria-checked', before ?? 'false');
    expect(new URL(page.url()).pathname).toBe('/');
  });

  test('holding the checkbox and dragging lifts nothing: it stays mounted the whole way, no toast, no details (P04-B6)', async ({ page }) => {
    await gotoReady(page, '/');
    const box = await onScreen(page.locator('[data-mpage="2026-W41"] [data-checkfor][role="checkbox"]'), { inset: { top: 260, bottom: 200 }, hitTest: false });
    const id = (await box.getAttribute('data-checkfor'))!;
    const before = await box.getAttribute('aria-checked');
    const one = page.locator(`[data-checkfor="${id}"]`);
    let missing = 0;
    const at = await faceCenter(box);
    await touchPath(page, at, { x: at.x, y: at.y - 150 }, {
      holdMs: 600,
      each: async () => {
        if ((await one.count()) === 0) missing++;
      },
    });
    await page.waitForTimeout(500);
    expect(missing, 'a lifted card stands in as a placeholder without its checkbox').toBe(0);
    await expect(one).toHaveAttribute('aria-checked', before ?? 'false');
    await expect(toast(page)).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe('/');
  });});

test.describe('r12s/p04 tablet (touch)', { tag: ['@tablet', '@board'] }, () => {
  test.use({ hasTouch: true, isMobile: true });
  // r14-ks (E22, L-78): no grip – the 44-px hit area at the card's right edge (before left of the grip)
  test('board card: 44-px hit area at the right, no grip; a tap toggles without selecting', async ({ page }) => {
    await gotoReady(page, '/');
    const { id, card, box } = await pickBoardCard(page, false);
    const hit = await boxOf(box);
    const c = await boxOf(card);
    expect(hit.width).toBeGreaterThanOrEqual(44);
    expect(hit.x + hit.width, 'inside the card, at its right edge').toBeLessThanOrEqual(c.x + c.width + 0.5);
    expect(hit.x + hit.width).toBeGreaterThan(c.x + c.width - 10);
    expect(await gripsInFrame(box), 'no grip, no dots').toBe(0);
    await tapAt(page, await faceCenter(box));
    await expect(box).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator(`${SCENE} [data-itemid="${id}"]`)).not.toHaveAttribute('aria-label', /ausgewählt/);
    expect(search(page)).toBe('');
  });

  test('r12fs/fs7: the circle in the middle (±1 px) of every card in view, 17 px in, no grip (FS7-KASTERL-HAKEN-B2; r14-ks)', async ({ page }) => {
    await gotoReady(page, '/');
    await expectCentredCircles(page);
  });

  test('a sideways swipe that starts on the checkbox is no browser gesture: address, state and card stay (P04-B1)', async ({ page }) => {
    await gotoReady(page, '/');
    const { id, card, box } = await pickBoardCard(page, false);
    // the host's own touch-action: the board scrolls vertically, sideways is nobody's gesture (Chrome went back in history)
    expect.soft(await box.evaluate((el) => getComputedStyle(el).touchAction)).toBe('pan-y');
    const url = page.url();
    const start = await boxOf(card);
    for (const dx of [240, -240]) {
      const at = await faceCenter(box);
      await touchPath(page, at, { x: at.x + dx, y: at.y });
      await page.waitForTimeout(800);
      expect(page.url(), `swipe ${dx}`).toBe(url);
    }
    await expect(page.locator(`${SCENE} [data-checkfor="${id}"]`)).toHaveAttribute('aria-checked', 'false');
    const end = await boxOf(card);
    expect(Math.abs(end.x - start.x) + Math.abs(end.y - start.y), 'the card stays put').toBeLessThan(1);
    await expect(toast(page)).toHaveCount(0);
  });

  test('holding the checkbox and dragging lifts nothing: it stays mounted, the card stays put, no toast (P04-B6)', async ({ page }) => {
    await gotoReady(page, '/');
    const { id, card, box } = await pickBoardCard(page, false);
    const start = await boxOf(card);
    const one = page.locator(`${SCENE} [data-checkfor="${id}"]`);
    let missing = 0;
    const at = await faceCenter(box);
    await touchPath(page, at, { x: at.x + 150, y: at.y }, {
      holdMs: 600,
      each: async () => {
        if ((await one.count()) === 0) missing++;
      },
    });
    await page.waitForTimeout(500);
    expect(missing, 'a lifted card stands in as a placeholder without its checkbox').toBe(0);
    const end = await boxOf(card);
    expect(Math.abs(end.x - start.x) + Math.abs(end.y - start.y), 'the card stays put').toBeLessThan(1);
    await expect(one).toHaveAttribute('aria-checked', 'false');
    await expect(toast(page)).toHaveCount(0);
    expect(search(page)).toBe('');
  });

  test('compact density at touch: the area reaches out by half the card gap – a press just above the card toggles (P04-B2)', async ({ page }) => {
    await gotoReady(page, '/settings');
    await page.getByLabel('Dichte: Kompakt').click();
    await gotoReady(page, '/');
    // an open one-line card (32 px)
    const ids = await page.locator(`${SCENE} [data-itemid][data-inline="1"]`).evaluateAll((els) =>
      els
        .filter((e) => {
          const r = e.getBoundingClientRect();
          return r.height < 34 && r.top > 200 && r.bottom < innerHeight - 160 && r.left >= 0 && r.right <= innerWidth && !/, erledigt/.test(e.getAttribute('aria-label') ?? '');
        })
        .map((e) => e.getAttribute('data-itemid') ?? ''),
    );
    expect(ids.length, 'a one-line card in view').toBeGreaterThan(0);
    const card = page.locator(`${SCENE} [data-itemid="${ids[0]}"]`);
    const box = checkboxOf(page, ids[0]);
    const c = await boxOf(card);
    expect(c.height, 'compact one-line card').toBeCloseTo(32, 0);
    const face = await faceCenter(box);
    expect(await hitsCheckbox(box, { x: face.x, y: c.y - 3 }), '3 px above the card').toBe(true);
    expect(await hitsCheckbox(box, { x: face.x, y: c.y + c.height + 3 }), '3 px below the card').toBe(true);
    expect(await hitsCheckbox(box, { x: face.x, y: c.y - 5 }), 'not past half the 8-px gap').toBe(false);
    expect(await hitsCheckbox(box, { x: face.x - 21, y: face.y }), '44 px wide').toBe(true);
    await tapAt(page, { x: face.x, y: c.y - 3 });
    await expect(box).toHaveAttribute('aria-checked', 'true');
    expect(search(page)).toBe('');
  });

  // r14-ks (E22, L-78): the tray chip lets a swipe scroll the tray in both axes (the bar and the drawer scroll up and down) – before
  // pan-x beside its grip
  test('calendar: block and tray chip checkboxes take their host’s touch-action – pan-y in the grid, pan-x pan-y in the tray (P04-B1)', async ({ page }) => {
    // r14-ka2 (E15): at 1024 the tray is a drawer – the iPad Pro across (1366) keeps it beside the grid, its chips in view
    await page.setViewportSize({ width: 1366, height: 1024 });
    await gotoReady(page, '/calendar');
    const found = await page.locator(`${SCENE} [data-checkfor][role="checkbox"]`).evaluateAll((els) =>
      els.map((el) => {
        const id = el.getAttribute('data-checkfor');
        const chip = !!document.querySelector(`[data-tabscene="active"] [data-itemid="${id}"][aria-label$=", Ablage"]`);
        return `${chip ? 'chip' : 'block'} ${getComputedStyle(el).touchAction}`;
      }),
    );
    expect(found.some((f) => f.startsWith('block')) && found.some((f) => f.startsWith('chip')), `blocks and chips in the scene: ${[...new Set(found)].join(', ')}`).toBe(true);
    expect([...new Set(found)].sort()).toEqual(['block pan-y', 'chip pan-x pan-y']);
  });});

test.describe('r12s/p04 iPad portrait 820 (touch, mobile web)', { tag: ['@tablet', '@board'] }, () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });

  // r14-ks (E21, E22; L-78): the cards are wider at 820 now (columns from 208 px, no grip) – before 162 px with grip and checkbox
  // over half of it; the rule stays: the middle is the card's
  test('the middle of a card stays its own target (details beside the board since r14-sl1, before the overlay of r12s/p10 and the route); the checkbox face still toggles', async ({ page }) => {
    await gotoReady(page, '/');
    const { id, card, box } = await pickBoardCard(page, false);
    const c = await boxOf(card);
    expect(c.width, 'a card of a column of at least 208 px').toBeGreaterThanOrEqual(208 - 16 - 0.5);
    // what the middle hits: the card, not its checkbox (the checkbox area is clipped right of the middle)
    const middle = { x: c.x + c.width / 2, y: c.y + c.height / 2 };
    expect(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-checkfor]'), middle)).toBe(false);
    await tapAt(page, await faceCenter(box));
    await expect(box).toHaveAttribute('aria-checked', 'true');
    expect(new URL(page.url()).pathname).toBe('/');
    await page.waitForTimeout(400);
    await tapAt(page, middle);
    await expect(page).toHaveURL(new RegExp(`/\\?item=${id}$`));
    // r14-sl1 (E19, L-78): the details beside the board (überholt: the overlay)
    await expect(page.locator('[data-tabscene="active"] [data-side="details"]')).toHaveAttribute('data-sidestate', 'open');
  });
});

test.describe('r12fs/fs7 iPad 820 (touch, mobile web): the circle in the middle of every card', { tag: ['@ipad', '@board'] }, () => {
  test('circle in the middle (±1 px), 17 px in, no grip, 44-px hit area around it; a tap on it toggles', async ({ page }) => {
    await gotoReady(page, '/');
    expect(await page.evaluate(() => matchMedia('(pointer: fine)').matches), 'touch input, no fine pointer').toBe(false);
    const cards = await expectCentredCircles(page);
    const { id } = cards[0];
    const box = checkboxOf(page, id);
    const before = await box.getAttribute('aria-checked');
    await tapAt(page, await faceCenter(box));
    await expect(box).not.toHaveAttribute('aria-checked', before ?? 'false');
    expect(search(page)).toBe('');
  });

  // r14-ks (E22, L-78): the card lifts by the hold on its body (before its grip lifted at once); the ghost draws no grip either
  test('lifting a card by the hold: the ghost draws no grip, its circle stands where the card’s stood (±1 px; FS7-KASTERL-HAKEN-B1)', async ({ page }) => {
    await gotoReady(page, '/');
    const { id, c } = await tallestOpenCard(page);
    const box = checkboxOf(page, id);
    const face = await faceCenter(box);
    const atRest = { x: face.x - c.x, y: face.y - c.y };
    // the hold on the card's body (its left part, beside the title's start) lifts it
    const grip = { x: c.x + 20, y: c.y + c.height - 6 };
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    let lifted: Awaited<ReturnType<typeof liftedGhost>>;
    try {
      await touch('touchStart', grip.x, grip.y);
      expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
      for (let i = 1; i <= 12; i++) {
        await touch('touchMove', grip.x - i * 3, grip.y + i * 5);
        await page.waitForTimeout(16);
      }
      lifted = await liftedGhost(page);
      // back to the start: the card lands where it stood
      await touch('touchMove', grip.x, grip.y);
      await touch('touchEnd', grip.x, grip.y);
    } finally {
      await cdp.detach();
    }
    expect(Math.abs(lifted.w - c.width) + Math.abs(lifted.h - c.height), 'the ghost has the card’s size').toBeLessThan(1);
    expect(lifted.dots, 'the ghost draws no grip (no dots)').toBe(0);
    expect(Math.abs(lifted.x - atRest.x), `ghost x ${lifted.x.toFixed(1)} vs ${atRest.x.toFixed(1)}`).toBeLessThanOrEqual(1);
    expect(Math.abs(lifted.y - atRest.y), `ghost y ${lifted.y.toFixed(1)} vs ${atRest.y.toFixed(1)}`).toBeLessThanOrEqual(1);
  });
});

test.describe('r12s/p04 calendar: block and tray chip', { tag: ['@desktop', '@kalender'] }, () => {
  test('block: the checkbox sits at the top right, a click toggles with undo and selects nothing', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const block = await onScreen(page.locator(`${CUR} [data-itemid][data-selected]`), { inset: { top: 200, bottom: 60 } });
    const id = (await block.getAttribute('data-itemid'))!;
    const box = page.locator(`${CUR} [data-checkfor="${id}"]`);
    await expect(box).toHaveAttribute('role', 'checkbox');
    const ring = await ringOf(box);
    expect(ring.size, 'smaller in the calendar').toBeCloseTo(14, 0);
    const b = await boxOf(block);
    const face = await faceCenter(box);
    expect(face.x).toBeGreaterThan(b.x + b.width - 22);
    expect(face.y).toBeLessThan(b.y + 22);
    const before = await box.getAttribute('aria-checked');
    await page.mouse.click(face.x, face.y);
    await expect(box).not.toHaveAttribute('aria-checked', before ?? 'false');
    await expect(toast(page)).toContainText(before === 'true' ? 'Wieder offen' : 'Erledigt');
    await expect(block).toHaveAttribute('data-selected', 'false');
    expect(search(page)).toBe('');
    if (before !== 'true') {
      // r12fs/fs7: done – the 10-px tick in the middle of the 14-px circle (±0.5 px)
      const tick = await settledTick(box, 10);
      expect(Math.abs(tick.dx), `block: tick x ${tick.dx.toFixed(2)}`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(tick.dy), `block: tick y ${tick.dy.toFixed(2)}`).toBeLessThanOrEqual(0.5);
    }
    await page.keyboard.press('Control+z');
    await expect(box).toHaveAttribute('aria-checked', before ?? 'false');
  });

  test('r12fs/fs7: the block’s circle sits on the first title line – compact blocks (Zeitbereiche) top 6, tall timed blocks (Stunden) top 7', async ({ page }) => {
    await gotoReady(page, '/calendar');
    /** Every block of the current page with its checkbox: circle top and middle against its first title line. */
    const measure = () =>
      page.locator(`${CUR} [data-checkfor][role="checkbox"]`).evaluateAll((els) =>
        els.flatMap((el) => {
          const id = el.getAttribute('data-checkfor');
          const blk = document.querySelector<HTMLElement>(`[data-tabscene="active"] [data-calpage="current"] [data-itemid="${id}"][data-selected]`);
          const ring = [...el.querySelectorAll<HTMLElement>('div')].find((d) => parseFloat(getComputedStyle(d).borderTopWidth) > 0);
          if (!blk || !ring) return [];
          const b = blk.getBoundingClientRect();
          const r = ring.getBoundingClientRect();
          if (b.width === 0) return [];
          const s = getComputedStyle(blk);
          // the middle of the first title line (LINE.block 16) below border and padding
          const line = parseFloat(s.borderTopWidth) + parseFloat(s.paddingTop) + 8;
          return [{ id: id ?? '', h: b.height, pad: parseFloat(s.paddingTop), top: r.top - b.top, mid: r.top + r.height / 2 - b.top, line, half: b.height / 2 }];
        }),
      );
    // Zeitbereiche: compact blocks (padding 4) in the sections – the circle 6 px below the top, on the title line
    const compact = (await measure()).filter((f) => f.pad === 4);
    expect(compact.length, 'compact blocks').toBeGreaterThan(0);
    for (const f of compact) {
      expect(f.top, `${f.id} (${f.h} px): circle top`).toBeCloseTo(6, 0);
      expect(Math.abs(f.mid - f.line), `${f.id}: on the first title line`).toBeLessThanOrEqual(0.5);
    }
    // Stunden: a timed block of an hour or more (padding 5) – 7 px (before 6: 1 px above the line)
    await page.getByRole('button', { name: 'Stunden anzeigen', exact: true }).first().click();
    await expect.poll(async () => (await measure()).filter((f) => f.pad === 5 && f.h >= 44).length, 'tall timed blocks').toBeGreaterThan(0);
    const tallId = (await measure()).find((f) => f.pad === 5 && f.h >= 44)!.id;
    const tallBlock = page.locator(`${CUR} [data-itemid="${tallId}"][data-selected]`);
    await tallBlock.scrollIntoViewIfNeeded();
    // the grid has settled once the block stands still between two polls (no fixed wait, FS7-KASTERL-HAKEN-B2)
    let lastTop = Number.NaN;
    await expect
      .poll(async () => {
        const top = (await boxOf(tallBlock)).y;
        const still = Math.abs(top - lastTop) < 0.5;
        lastTop = top;
        return still;
      }, 'the block stands still')
      .toBe(true);
    const all = await measure();
    const tall = all.filter((f) => f.pad === 5 && f.h >= 44);
    for (const f of tall) {
      expect(f.top, `${f.id} (${f.h} px): circle top`).toBeCloseTo(7, 0);
      expect(Math.abs(f.mid - f.line), `${f.id}: on the first title line`).toBeLessThanOrEqual(0.5);
    }
    // short timed blocks (one row „Titel 14:15“): in the middle of the row
    for (const f of all.filter((x) => x.pad === 3)) expect(Math.abs(f.mid - f.half), `${f.id} (${f.h} px): centred`).toBeLessThanOrEqual(0.5);
  });

  test('pressing on a block checkbox and dragging down moves, resizes and creates nothing (P04-B6)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const id = await page.locator(`${CUR} [data-checkfor][role="checkbox"]`).evaluateAll((els) => {
      for (const el of els) {
        const id = el.getAttribute('data-checkfor');
        const blk = document.querySelector(`[data-tabscene="active"] [data-calpage="current"] [data-itemid="${id}"][data-selected]`);
        if (!blk) continue;
        const r = blk.getBoundingClientRect();
        if (r.top > 200 && r.bottom < innerHeight - 200 && r.height > 30) return id;
      }
      return null;
    });
    expect(id, 'a timed block with its checkbox in view').not.toBeNull();
    const block = page.locator(`${CUR} [data-itemid="${id}"][data-selected]`);
    const box = page.locator(`${CUR} [data-checkfor="${id}"]`);
    const before = await box.getAttribute('aria-checked');
    const b0 = await boxOf(block);
    const items = page.locator(`${SCENE} [data-itemid]`);
    const count0 = await items.count();
    const at = await faceCenter(box);
    await mouseDrag(page, at, { x: at.x, y: at.y + 120 });
    await page.waitForTimeout(500);
    const b1 = await boxOf(block);
    expect(Math.abs(b1.x - b0.x) + Math.abs(b1.y - b0.y) + Math.abs(b1.height - b0.height), 'block unchanged').toBeLessThan(1);
    await expect(box).toHaveAttribute('aria-checked', before ?? 'false');
    await expect(items, 'nothing created').toHaveCount(count0);
    await expect(toast(page)).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Titel bearbeiten' })).toHaveCount(0);
    expect(search(page)).toBe('');
  });

  test('tray chip: the checkbox at the end of the chip toggles without selecting', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const chip = await onScreen(page.locator(`${SCENE} [data-itemid][aria-label$=", Ablage"]`), { inset: { top: 120, bottom: 60 } });
    const id = (await chip.getAttribute('data-itemid'))!;
    const box = page.locator(`${SCENE} [data-checkfor="${id}"]`);
    const c = await boxOf(chip);
    const face = await faceCenter(box);
    expect(face.x).toBeGreaterThan(c.x + c.width - 20);
    expect(Math.abs(face.y - (c.y + c.height / 2))).toBeLessThan(2);
    const before = await box.getAttribute('aria-checked');
    await page.mouse.click(face.x, face.y);
    await expect(box).not.toHaveAttribute('aria-checked', before ?? 'false');
    await expect(toast(page)).toContainText(before === 'true' ? 'Wieder offen' : 'Erledigt');
    expect(search(page)).toBe('');
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect(box).toHaveAttribute('aria-checked', before ?? 'false');
  });
});
