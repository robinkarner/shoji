// Paket r13-k5 – Smartphone-Durchsicht (Auftrag runde13-kleinpaket, Paket K5 Anf. 3; K-E5): the small, clear errors it fixes.
//
// R13-K5-D1 – the week edge (phone board) and the day edge (calendar) did not flip when a card or block was lifted at the right
// half of its 44-px grip (r14-ks: since then at its body's right end – no grip any more, L-78) and dragged straight to the right
// edge: the lift point lies in the edge zone (board: x ≥ 346 at 390 px,
// calendar: the last 32 px of the day grid), and the zone armed only once the finger had LEFT it after the lift. Now it also arms
// once the finger pushes sideways towards the edge by the hold tolerance (8 px, at most 45° off the horizontal; edgeArmStep); a
// finger resting where it pressed still never flips, nor does a vertical drag whose thumb drifts towards the edge (R13-K5-B1:
// the first fix armed on any 8 px towards the edge, and sorting up or down with a slight arc paged week after week).
// Before the fix (walkthrough on the same test build, Nachweis r13-k5): right half of the grip → no flip in 1.5 s on both views;
// left half → flips.
// The cases check state, never time: the flip is awaited up to 3 s (350 ms of dwelling; since r14-gf3 one flip per visit of the
// edge); the card lands where the view stands.
// R13-K5-D2 – Einstellungen › „Sync & Geräte“ named „Ordner“ where the page has none (end of this file).

import type { CDPSession, Page } from '@playwright/test';

import { kalenderModus } from './ansicht';
import { expect, gotoReady, holdUntilLifted, type Point, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const CARD = 'Prototyp Physik, Interessen/Projekte';

async function touch(cdp: CDPSession, type: 'touchStart' | 'touchMove', p: Point): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
}

async function slide(page: Page, cdp: CDPSession, from: Point, to: Point, steps: number): Promise<void> {
  for (let i = 1; i <= steps; i++) {
    await touch(cdp, 'touchMove', { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps });
    await page.waitForTimeout(16);
  }
}

/** KW of the phone board's week head (between the arrows) – read from the DOM: during a drag the head is out of the a11y tree. */
const headWeek = (page: Page): Promise<string> =>
  page.evaluate(() => /KW \d+/.exec(document.querySelector<HTMLElement>('[role="button"][aria-label="Vorwoche"]')?.parentElement?.innerText ?? '')?.[0] ?? '');

/**
 * r14-ks (E22, L-78: no grip any more – before the right half of its 44-px grip): a point of the visible card's or block's own body
 * (label starting with `title`, on screen, not in a neighbouring page of the pager) at `minX` or right of it – first from 16 px into
 * the zone on, about where the grip's right half was, then nearer its border – where a press reaches the body itself, not its
 * checkbox or an edge handle. The hold there lifts it.
 */
async function holdPoint(page: Page, title: string, minX: number): Promise<Point | null> {
  return page.evaluate(
    ({ t, min }) => {
      const host = Array.from(document.querySelectorAll('[role="button"]')).find((b) => {
        const r = b.getBoundingClientRect();
        return (b.getAttribute('aria-label') ?? '').startsWith(t) && r.width > 0 && r.x >= 0 && r.right <= innerWidth && r.y >= 0 && r.bottom <= innerHeight;
      });
      if (!host) return null;
      const hr = host.getBoundingClientRect();
      const lo = Math.max(min, hr.left);
      const xs: number[] = [];
      for (let x = Math.ceil(lo) + 16; x <= hr.right - 3; x += 2) xs.push(x);
      for (let x = Math.ceil(lo) + 15; x >= lo; x -= 2) xs.push(x);
      for (const x of xs)
        for (let y = Math.ceil(hr.top) + 4; y <= hr.bottom - 4; y += 3) {
          const at = document.elementFromPoint(x, y);
          if (at && host.contains(at) && !at.closest('[data-checkfor], [data-calhandle]')) return { x, y };
        }
      return null;
    },
    { t: title, min: minX },
  );
}

const weekOf = (kw: string) => `2026-W${kw.replace('KW ', '').padStart(2, '0')}`;
const cardsIn = (page: Page, week: string) => page.locator(`[data-mpage="${week}"] [role="button"][aria-label="${CARD}"]`).count();

test.describe('r13-k5 · Wochenkante am Handy: aus der Kante gerade an die Kante', { tag: ['@mobile', '@handy'] }, () => {
  test('lifted at the body’s right end (inside the edge zone), a straight drag to the right edge flips and the card lands there', async ({ page }) => {
    await gotoReady(page, '/');
    await expect(page.locator(`${SCENE} [data-mpage="${W41}"] [role="button"][aria-label="${CARD}"]`)).toHaveCount(1);
    const width = page.viewportSize()!.width;
    // inside the right week edge (EDGE.activeWidth 44)
    const from = (await holdPoint(page, CARD, width - 44))!;
    expect(from, 'a point of the body inside the right edge zone').not.toBeNull();
    expect(from.x, 'lift point inside the right edge zone').toBeGreaterThanOrEqual(width - 44);
    const before41 = await cardsIn(page, W41);
    const cdp = await page.context().newCDPSession(page);
    try {
      await touch(cdp, 'touchStart', from);
      expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
      await slide(page, cdp, from, { x: width - 4, y: from.y }, 8);
      await page.waitForFunction(() => /KW \d+/.exec(document.querySelector<HTMLElement>('[role="button"][aria-label="Vorwoche"]')?.parentElement?.innerText ?? '')?.[0] !== 'KW 41', null, { polling: 'raf', timeout: 3000 });
      // out of the zone at once, into the middle of the new week, and down
      await slide(page, cdp, { x: width - 4, y: from.y }, { x: width / 2, y: from.y }, 6);
      await page.waitForTimeout(400);
      const shown = await headWeek(page);
      // r14-nf (Robin N305; L-78): the right edge leads to the next week by default
      expect(shown, 'paged forward').toBe('KW 42');
      const beforeThere = await cardsIn(page, weekOf(shown));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect.poll(() => cardsIn(page, weekOf(shown)), { message: `the card lands in ${shown}` }).toBe(beforeThere + 1);
      expect(await cardsIn(page, W41), 'and has left KW 41').toBe(before41 - 1);
    } finally {
      await cdp.detach();
    }
  });

  test('counter case: lifted inside the edge zone and resting there, nothing flips', async ({ page }) => {
    await gotoReady(page, '/');
    const from = (await holdPoint(page, CARD, page.viewportSize()!.width - 44))!;
    expect(from, 'a point of the body inside the right edge zone').not.toBeNull();
    const cdp = await page.context().newCDPSession(page);
    try {
      await touch(cdp, 'touchStart', from);
      expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
      // lifted; a few px of a resting finger, below the hold tolerance (8 px), then still for more than three dwell times
      await slide(page, cdp, from, { x: from.x + 5, y: from.y + 2 }, 3);
      await page.waitForTimeout(1200);
      expect(await headWeek(page), 'a resting finger never flips').toBe('KW 41');
      // away from the edge before letting go (released without moving, the lift would count as a tap and open the details)
      await slide(page, cdp, { x: from.x + 5, y: from.y + 2 }, { x: 200, y: from.y + 2 }, 6);
      await page.waitForTimeout(300);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    await page.waitForTimeout(500);
    expect(await headWeek(page)).toBe('KW 41');
    await expect(page.locator(`${SCENE} [data-mpage="${W41}"] [role="button"][aria-label="${CARD}"]`)).toHaveCount(1);
  });

  // R13-K5-B1: lifted inside the zone and sorted 260 px down, the thumb drifting 12 or 20 px towards the edge (before: KW 41 → 45
  // or 47) – the drift is no push, nothing flips and the card lands in KW 41
  for (const drift of [12, 20]) {
    test(`counter case: a vertical drag of 260 px from inside the zone with ${drift} px of drift towards the edge does not flip`, async ({ page }) => {
      await gotoReady(page, '/');
      const from = (await holdPoint(page, CARD, page.viewportSize()!.width - 44))!;
      expect(from, 'a point of the body inside the right edge zone').not.toBeNull();
      expect(from.x, 'lift point inside the right edge zone').toBeGreaterThanOrEqual(page.viewportSize()!.width - 44);
      const before41 = await cardsIn(page, W41);
      const to = { x: Math.min(from.x + drift, page.viewportSize()!.width - 1), y: from.y + 260 };
      const cdp = await page.context().newCDPSession(page);
      try {
        await touch(cdp, 'touchStart', from);
        expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
        await slide(page, cdp, from, to, 30);
        // over the target for longer than two dwell times
        await page.waitForTimeout(800);
        expect(await headWeek(page), 'no flip during the stroke or after it').toBe('KW 41');
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } finally {
        await cdp.detach();
      }
      await page.waitForTimeout(500);
      expect(await headWeek(page)).toBe('KW 41');
      await expect.poll(() => cardsIn(page, W41), { message: 'the card stays in KW 41' }).toBe(before41);
    });
  }

  test('after sorting 150 px down inside the zone, a push to the right edge still flips', async ({ page }) => {
    await gotoReady(page, '/');
    const width = page.viewportSize()!.width;
    const from = (await holdPoint(page, CARD, width - 44))!;
    expect(from, 'a point of the body inside the right edge zone').not.toBeNull();
    const down = { x: Math.min(from.x + 6, width - 2), y: from.y + 150 };
    const cdp = await page.context().newCDPSession(page);
    try {
      await touch(cdp, 'touchStart', from);
      expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
      await slide(page, cdp, from, down, 18);
      await page.waitForTimeout(500);
      expect(await headWeek(page), 'sorting alone does not flip').toBe('KW 41');
      await slide(page, cdp, down, { x: width - 4, y: down.y }, 6);
      await page.waitForFunction(() => /KW \d+/.exec(document.querySelector<HTMLElement>('[role="button"][aria-label="Vorwoche"]')?.parentElement?.innerText ?? '')?.[0] !== 'KW 41', null, { polling: 'raf', timeout: 3000 });
      await slide(page, cdp, { x: width - 4, y: down.y }, { x: width / 2, y: down.y }, 6);
      await page.waitForTimeout(400);
      const shown = await headWeek(page);
      // r14-nf (Robin N305; L-78): the right edge leads to the next week by default
      expect(shown, 'paged forward').toBe('KW 42');
      const beforeThere = await cardsIn(page, weekOf(shown));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect.poll(() => cardsIn(page, weekOf(shown)), { message: `the card lands in ${shown}` }).toBe(beforeThere + 1);
    } finally {
      await cdp.detach();
    }
  });
});

/** Days of the calendar's current page („Fr 9, heute“ → „Fr 9“), as round11-kalender-blaettern reads them. */
const currentDays = (page: Page) =>
  page
    .locator(`${SCENE} [data-calpage="current"]`)
    .first()
    .evaluate((el) => Array.from(el.children).map((c) => (c.getAttribute('aria-label') ?? '').replace(/, heute$/, '')));

/** r14-ks: where a block is held inside the day edge (the last 32 px of the grid, EDGE_INSIDE_TOUCH) – its body, no grip. */
const blockHold = (page: Page, title: string) => holdPoint(page, title, page.viewportSize()!.width - 31);

/**
 * r14-ks (E22, L-78): the block of these cases – two hours on Friday, in the hour view. Without the grip the right end of the seed's
 * 30-min „Blog-Artikel“ is its checkbox (a one-row block: its 44-px target over the whole height); a two-hour block keeps its body
 * below the checkbox's target, inside the day edge. Before, the grip stood at the right end of every block.
 */
const BLOCK = 'K5 lang, 14:00';

/** r14-ka1 (E14; L-78): the phone starts with three days – these cases are about the day view's edge, so they choose „Tag“ first. */
async function gotoDayView(page: Page): Promise<void> {
  await gotoReady(page, '/calendar');
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'columns'], 'readwrite');
          const cols = tx.objectStore('columns').getAll();
          cols.onsuccess = () => {
            const col = (cols.result as { id: string; order: number }[]).sort((a, b) => a.order - b.order)[0];
            tx.objectStore('items').put({ id: 'k5-lang', title: 'K5 lang', columnId: col.id, week: '2026-W41', date: '2026-10-09', start: '14:00', end: '16:00', sortKey: 'a0', createdAt: 1, updatedAt: 1 });
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
  await gotoReady(page, '/calendar');
  await page.locator(SCENE).getByRole('button', { name: 'Tag', exact: true }).tap();
  await expect.poll(() => currentDays(page)).toEqual(['Fr 9']);
  await kalenderModus(page, 'Stunden');
  const block = page.locator(`${SCENE} [data-calpage="current"] [role="button"][aria-label^="${BLOCK}"]`).first();
  // R14-KS-B7: the switch to „Stunden“ mounts the blocks once more, a moment later – a single scrollIntoViewIfNeeded caught the
  // block before that and ended with „Element is not attached to the DOM“; scrolled and read again until the block stands
  await expect
    .poll(
      () =>
        block
          .evaluate((el) => {
            el.scrollIntoView({ block: 'center' });
            const r = el.getBoundingClientRect();
            return r.top >= 0 && r.bottom <= innerHeight;
          })
          .catch(() => false),
      { message: 'the block stands in the picture' },
    )
    .toBe(true);
  await expect(block).toBeInViewport();
  await page.waitForTimeout(400);
}

test.describe('r13-k5 · Tageskante im Kalender am Handy: aus der Kante gerade an die Kante', { tag: ['@mobile', '@kalender'] }, () => {
  test('a block lifted at its body’s right end flips the day with a straight drag to the right edge and lands there', async ({ page }) => {
    await gotoDayView(page);
    expect(await currentDays(page)).toEqual(['Fr 9']);
    const from = (await blockHold(page, BLOCK))!;
    expect(from, 'a point of the block inside the day edge').not.toBeNull();
    const width = page.viewportSize()!.width;
    // inside the day edge (EDGE_INSIDE_TOUCH 32 px of the grid's right end)
    expect(from.x, 'lift point inside the right day edge').toBeGreaterThan(width - 32);
    const cdp = await page.context().newCDPSession(page);
    try {
      await touch(cdp, 'touchStart', from);
      expect(await holdUntilLifted(page), 'the hold lifts the block').toBe(true);
      await slide(page, cdp, from, { x: width - 4, y: from.y }, 8);
      await expect.poll(() => currentDays(page), { timeout: 3000, intervals: [50] }).not.toEqual(['Fr 9']);
      await slide(page, cdp, { x: width - 4, y: from.y }, { x: width / 2 + 20, y: from.y }, 6);
      await page.waitForTimeout(400);
      const shown = await currentDays(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(800);
      expect(await currentDays(page), 'the view stays on the new day').toEqual(shown);
      await expect(page.locator(`${SCENE} [data-calpage="current"] [role="button"][aria-label^="K5 lang,"]`).first(), `the block lands on ${shown[0]}`).toBeVisible();
    } finally {
      await cdp.detach();
    }
  });

  test('counter case: a block lifted inside the day edge and resting there does not flip', async ({ page }) => {
    await gotoDayView(page);
    const from = (await blockHold(page, BLOCK))!;
    expect(from, 'a point of the block inside the day edge').not.toBeNull();
    const cdp = await page.context().newCDPSession(page);
    try {
      await touch(cdp, 'touchStart', from);
      expect(await holdUntilLifted(page), 'the hold lifts the block').toBe(true);
      await slide(page, cdp, from, { x: Math.min(from.x + 4, page.viewportSize()!.width - 1), y: from.y + 3 }, 3);
      await page.waitForTimeout(1200);
      expect(await currentDays(page), 'a resting finger never flips').toEqual(['Fr 9']);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
  });

  // R13-K5-B1: lifted inside the day edge and moved 190 px up, the thumb drifting 12 px towards the edge (before: Fr 9 → Di 13)
  test('counter case: a block moved 190 px up from inside the day edge with 12 px of drift towards it does not flip', async ({ page }) => {
    await gotoDayView(page);
    const from = (await blockHold(page, BLOCK))!;
    expect(from, 'a point of the block inside the day edge').not.toBeNull();
    expect(from.x, 'lift point inside the right day edge').toBeGreaterThan(page.viewportSize()!.width - 32);
    const cdp = await page.context().newCDPSession(page);
    try {
      await touch(cdp, 'touchStart', from);
      expect(await holdUntilLifted(page), 'the hold lifts the block').toBe(true);
      await slide(page, cdp, from, { x: Math.min(from.x + 12, page.viewportSize()!.width - 1), y: from.y - 190 }, 30);
      await page.waitForTimeout(800);
      expect(await currentDays(page), 'no flip during the stroke or after it').toEqual(['Fr 9']);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    await page.waitForTimeout(500);
    expect(await currentDays(page)).toEqual(['Fr 9']);
  });

  // R13-K5-B4: after the drift the finger stands 7 px from the screen edge – less than the hold tolerance; the push needs only the
  // room that is left (before: no flip, Fr 9 kept for 1.2 s at the edge)
  test('after sorting 150 px up inside the day edge with 6 px of drift, a push to the screen edge still flips', async ({ page }) => {
    await gotoDayView(page);
    expect(await currentDays(page)).toEqual(['Fr 9']);
    const width = page.viewportSize()!.width;
    // r14-ks (L-78): held at the body (no grip) – the drift brings the finger to 7 px from the screen edge as before
    const from = (await blockHold(page, BLOCK))!;
    expect(from, 'a point of the block inside the day edge').not.toBeNull();
    expect(from.x, 'lift point inside the right day edge').toBeGreaterThan(width - 32);
    const up = { x: width - 8, y: from.y - 150 };
    expect(width - 1 - up.x, 'less than the hold tolerance (8 px) left to the screen edge').toBeLessThan(8);
    const cdp = await page.context().newCDPSession(page);
    try {
      await touch(cdp, 'touchStart', from);
      expect(await holdUntilLifted(page), 'the hold lifts the block').toBe(true);
      await slide(page, cdp, from, up, 24);
      await page.waitForTimeout(500);
      expect(await currentDays(page), 'sorting alone does not flip').toEqual(['Fr 9']);
      await slide(page, cdp, up, { x: width - 1, y: up.y }, 6);
      await expect.poll(() => currentDays(page), { timeout: 3000, intervals: [50] }).not.toEqual(['Fr 9']);
      await slide(page, cdp, { x: width - 1, y: up.y }, { x: width / 2 + 20, y: up.y }, 6);
      await page.waitForTimeout(400);
      const shown = await currentDays(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(800);
      expect(await currentDays(page), 'the view stays on the new day').toEqual(shown);
      await expect(page.locator(`${SCENE} [data-calpage="current"] [role="button"][aria-label^="K5 lang,"]`).first(), `the block lands on ${shown[0]}`).toBeVisible();
    } finally {
      await cdp.detach();
    }
  });
});

/** Days of the desktop calendar's current page (Mo 5 … So 11 in KW 41). */
const weekDays = async (page: Page) => (await currentDays(page)).join(' ');

test.describe('r13-k5 · Wochenkante im Kalender mit der Maus: senkrecht ziehen blättert nicht', { tag: ['@desktop', '@kalender'] }, () => {
  // R13-K5-B1 on the desktop: a block on the week's last day grabbed inside the right edge zone (the last 24 px of the grid) and
  // moved 150 px down with the mouse drifting 12 px towards the edge (before: five weeks on) – nothing flips
  test('counter case: a block grabbed inside the right edge zone and moved 150 px down with 12 px of drift does not flip', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const before = await weekDays(page);
    expect(before).toContain('So 11');
    // the rightmost block of the current week (Sunday's all-day „Kino zweiter Anlauf …“) and the grid's right end; grabbed in its
    // lower part, 20 px left of the grid's end – inside the zone with room for the drift, below the „Erledigt“ circle at its top
    const spot = await page.evaluate(() => {
      const cur = document.querySelector('[data-tabscene="active"] [data-calpage="current"]');
      if (!cur) return null;
      const right = cur.getBoundingClientRect().right;
      const blocks = Array.from(document.querySelectorAll<HTMLElement>('[data-tabscene="active"] [data-itemid]'))
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && r.height >= 40 && r.y > 0 && r.bottom < innerHeight - 160 && r.x >= 0 && r.right <= right && r.right >= right - 30);
      blocks.sort((a, b) => b.r.right - a.r.right);
      if (!blocks[0]) return null;
      const { el, r } = blocks[0];
      const x = right - 20;
      const y = r.bottom - 10;
      const hit = document.elementFromPoint(x, y);
      return { gridRight: right, x, y, onBlock: !!hit && el.contains(hit) && !hit.closest('[aria-label="Erledigt"]') };
    });
    expect(spot, 'a block at the grid’s right end').not.toBeNull();
    expect(spot!.onBlock, 'the press lands on the block itself, not on its circle').toBe(true);
    const from = { x: spot!.x, y: spot!.y };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    const seen = new Set([before]);
    for (let i = 1; i <= 30; i++) {
      await page.mouse.move(from.x + (12 * i) / 30, from.y + (150 * i) / 30);
      await page.waitForTimeout(16);
      seen.add(await weekDays(page));
    }
    // lifted and dragging: the drop preview names the target on Sunday
    await expect(page.getByText(/^So 11\. · /).first(), 'the block is being dragged').toBeVisible();
    await page.waitForTimeout(800);
    seen.add(await weekDays(page));
    expect([...seen], 'the week never changed').toEqual([before]);
    await page.keyboard.press('Escape');
    await page.mouse.up();
  });
});

// R13-K5-D2 – Einstellungen › „Sync & Geräte“ named „Ordner“ among the ways to connect, also where the page „Sync & Geräte“ has
// no folder (the app on the iPhone and iPad, Safari: no File System Access API). The hint now names it only where it exists.
const HINT_WITHOUT = 'Über ein Konto, das du schon hast: GitHub, Nextcloud/WebDAV – verschlüsselt';
const HINT_WITH = 'Über ein Konto, das du schon hast: GitHub, Nextcloud/WebDAV, Ordner – verschlüsselt';

test.describe('r13-k5 · Einstellungen: „Ordner“ nur, wo es ihn gibt', { tag: ['@mobile', '@einstellungen'] }, () => {
  test('without folder access (Safari, the app) the hint leaves „Ordner“ out, as the page does', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'showDirectoryPicker', { value: undefined, configurable: true, writable: true });
    });
    await gotoReady(page, '/settings');
    await expect(page.getByText(HINT_WITHOUT, { exact: true })).toHaveCount(1);
    await expect(page.getByText(HINT_WITH, { exact: true })).toHaveCount(0);
    const open = page.getByRole('button', { name: 'Sync & Geräte öffnen' });
    await open.scrollIntoViewIfNeeded();
    await open.tap();
    await expect(page.getByRole('button', { name: 'GitHub', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ordner', exact: true }), 'the page offers no folder either').toHaveCount(0);
  });

  test('counter case: with folder access (Chrome on the computer) the hint names „Ordner“ and the page offers it', async ({ page }) => {
    await gotoReady(page, '/settings');
    await expect(page.getByText(HINT_WITH, { exact: true })).toHaveCount(1);
    const open = page.getByRole('button', { name: 'Sync & Geräte öffnen' });
    await open.scrollIntoViewIfNeeded();
    await open.tap();
    await expect(page.getByRole('button', { name: 'Ordner', exact: true })).toBeVisible();
  });
});
