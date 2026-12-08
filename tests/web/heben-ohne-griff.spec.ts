// Elements without a grip (Paket r14-ks, Auftrag runde14-1.0.2-teil-b Paket KS; Robin N236: „dieses Punkteformat … wertvolle Breite
// wegnimmt … überleg, ob es nicht generell weggehört“; E21, E22, ADR 0024).
// - No grip (requirement 1): no element „Griff zum Verschieben“ or „Ziehen“ and no dots in the board, the phone and the calendar, in
//   every project; the card's title runs up to the checkbox (its right edge 6 px before the ring) – the place of the ring as
//   natively and with the mouse.
// - Lifting by input (requirement 2): in the mobile web holding the body lifts the phone card, the calendar block and the tray chip
//   (until then only their grip); a swipe without the hold scrolls; while one is dragged the page stands still. With the mouse the
//   open hand over card, block and chip, the closed hand while one is dragged. Nachbesserung (R14-KS-B2): a slow swipe in real time
//   that begins on a board card, a phone card, a block or a tray chip (15- and 5-px steps) lifts nothing and changes nothing.
// - The hint to scroll sideways (requirement 5): at the iPad the board shows three whole columns of four; the right edge's shadow
//   while columns lie beyond it, the left one after scrolling; none where every column fits.
// Timed sequences over CDP touch: the finger holds until the ghost shows (holdUntilLifted, L-42).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, holdPointOf, holdUntilLifted, onScreen, type Point, SEED_COLUMNS, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const GRIPS = '[aria-label="Griff zum Verschieben"], [aria-label="Ziehen"]';
/** The visible week page of the phone board (KW 41). */
const PHONE_PAGE = '[data-mpage="2026-W41"]';

/**
 * Visible 2 × 2-px boxes inside the elements of `sel` – the grip's dots were such boxes (two rows of two). r14-gp (E35, Robin N265;
 * L-78): the corner dots in the element's padding (`data-gripdots`, tests/web/eckpunkte.spec.ts) are no grip and are left out – from
 * 768 px they are back; `corner` counts them instead (in the phone's operation there are none either).
 */
async function dotsIn(page: Page, sel: string, corner = false): Promise<number> {
  return page.evaluate(
    ([s, c]) =>
      [...document.querySelectorAll(s)].reduce(
        (n, el) =>
          n +
          [...el.querySelectorAll('div')].filter((d) => {
            const r = d.getBoundingClientRect();
            return r.width === 2 && r.height === 2 && Number(getComputedStyle(d).opacity) > 0 && (c || !d.closest('[data-gripdots]'));
          }).length,
        0,
      ),
    [sel, corner] as const,
  );
}

/** One finger over CDP: press at `from`, optionally hold until the ghost shows, move to `to` in 16-ms steps, keep or lift. */
async function finger(page: Page, from: Point, to: Point, o: { hold: boolean; steps?: number; release?: boolean; during?: () => Promise<void> }): Promise<boolean> {
  const cdp = await page.context().newCDPSession(page);
  let lifted = false;
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
    if (o.hold) lifted = await holdUntilLifted(page);
    const steps = o.steps ?? 16;
    for (let i = 1; i <= steps; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps, id: 1 }] });
      await page.waitForTimeout(16);
    }
    if (o.during) await o.during();
    if (o.release !== false) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
  return lifted;
}

const ghostShown = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].some((g) => Number(getComputedStyle(g).opacity) > 0.01 && g.getBoundingClientRect().width > 0));
const ghostGone = (page: Page) => expect.poll(async () => !(await ghostShown(page)), { timeout: 5000 }).toBe(true);

/**
 * Nachbesserung r14-ks (R14-KS-B2, ADR 0024 „Bildlauf … darf dadurch nicht leiden“): a slow swipe in real time that begins on the
 * element – `steps` moves of `stepPx` up, 16 ms apart, as a finger that scrolls slowly. Its points are whole pixels, so one of them
 * lies exactly 15 px from the press: Gesture Handler's web pan activated there before the hold (its fail distance is `> 15`, its
 * default activation distance `>= 15`) – the element lifted and dropped („Umsortiert“, a block lost its time). Counts the frames a
 * ghost shows from the press until the page rests again; returns them with the toasts that came.
 */
async function slowSwipe(page: Page, el: Locator, stepPx: number, steps: number): Promise<{ ghostFrames: number; toasts: string[] }> {
  const from = await holdPointOf(el);
  await page.evaluate(() => {
    const w = window as unknown as { __ksGhost: number; __ksGhostRun: boolean };
    w.__ksGhost = 0;
    w.__ksGhostRun = true;
    const tick = () => {
      if ([...document.querySelectorAll<HTMLElement>('[data-dragghost]')].some((g) => Number(getComputedStyle(g).opacity) > 0.01 && g.getBoundingClientRect().width > 0)) w.__ksGhost++;
      if (w.__ksGhostRun) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await finger(page, from, { x: from.x, y: from.y - stepPx * steps }, { hold: false, steps });
  await scrollRests(el);
  const ghostFrames = await page.evaluate(() => {
    const w = window as unknown as { __ksGhost: number; __ksGhostRun: boolean };
    w.__ksGhostRun = false;
    return w.__ksGhost;
  });
  return { ghostFrames, toasts: await page.getByRole('alert').allInnerTexts() };
}

/** Both slow swipes over the element: 15-px steps (the prober's case) and 5-px steps (passing 5, 10, 15 px); nothing lifts or drops. */
async function expectSlowSwipesLiftNothing(page: Page, el: () => Promise<Locator>, what: string): Promise<void> {
  for (const [stepPx, steps] of [
    [15, 10],
    [5, 30],
  ] as const) {
    const target = await el();
    await scrollRests(target);
    const r = await slowSwipe(page, target, stepPx, steps);
    expect(r.ghostFrames, `${what}: a slow swipe (${steps} × ${stepPx} px) lifts nothing`).toBe(0);
    expect(r.toasts.join(' | '), `${what}: a slow swipe (${steps} × ${stepPx} px) changes nothing`).not.toMatch(/Umsortiert|Umkategorisiert|gelegt|Verschoben|verschoben/);
  }
}

/** The nearest scroll container (vertical) above the element. */
async function scrollTopOf(locator: Locator): Promise<number> {
  return locator.evaluate((el) => {
    let n: HTMLElement | null = el as HTMLElement;
    while (n && !(n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
    return n ? n.scrollTop : -1;
  });
}

/**
 * Waits until the scroll container above the element rests: its scrollTop unchanged over 12 animation frames (a swipe's fling runs
 * on after the finger left – a hold measured during it saw the page still gliding, 5 px under load).
 */
async function scrollRests(locator: Locator): Promise<void> {
  const still = () =>
    locator.evaluate(
      (el) =>
        new Promise<boolean>((resolve) => {
          let n: HTMLElement | null = el as HTMLElement;
          while (n && !(n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
          const start = n ? n.scrollTop : -1;
          let frames = 0;
          const step = () => {
            if ((n ? n.scrollTop : -1) !== start) return resolve(false);
            if (++frames >= 12) return resolve(true);
            requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        }),
    );
  await expect.poll(still, { timeout: 5000 }).toBe(true);
}

/** Board cards in view with the box of their title and of their checkbox's hit area. */
async function titleAndRing(page: Page, cardSel: string): Promise<{ id: string; card: DOMRectLike; title: DOMRectLike; hit: DOMRectLike }[]> {
  return page.locator(cardSel).evaluateAll((els) =>
    els
      .map((el) => {
        const id = el.getAttribute('data-itemid') ?? '';
        const title = el.querySelector('[data-cardtitle]') ?? el.querySelector('div[dir="auto"]');
        const hit = document.querySelector(`[data-checkfor="${id}"]`);
        const r = (e: Element | null) => {
          const b = e?.getBoundingClientRect();
          return b ? { x: b.left, y: b.top, w: b.width, h: b.height } : null;
        };
        return { id, card: r(el), title: r(title), hit: r(hit) };
      })
      .filter((c): c is { id: string; card: DOMRectLike; title: DOMRectLike; hit: DOMRectLike } => !!c.card && !!c.title && !!c.hit && c.card.w > 0 && c.card.y > 0 && c.card.y + c.card.h < innerHeight && c.card.x >= 0 && c.card.x + c.card.w <= innerWidth),
  );
}
type DOMRectLike = { x: number; y: number; w: number; h: number };

/** The checkbox of a phone card: a sibling of the card's gesture area inside its moving view (the one with a translate). */
const phoneCheck = (card: Locator): Locator => card.locator('xpath=ancestor::*[contains(@style,"translate")][1]').locator('[data-checkfor]').first();

test.describe('Heben ohne Griff: kein Griff (E22)', { tag: ['@desktop', '@ipad', '@mobile', '@board', '@handy'] }, () => {
  test('Wochenboard bzw. Handy: kein Griff und keine Griff-Punkte, der Titel reicht bis 6 px vor den Haken – in jeder Bedienart', async ({ page }) => {
    await gotoReady(page, '/');
    const phone = test.info().project.name === 'mobile';
    const cards = phone ? `${PHONE_PAGE} [role="button"][aria-label]` : `${SCENE} [data-itemid]`;
    await expect(page.locator(cards).first()).toBeVisible();
    await expect(page.locator(GRIPS)).toHaveCount(0);
    expect(await dotsIn(page, phone ? PHONE_PAGE : SCENE), 'no grip dots in the cards').toBe(0);
    // r14-gp (E35): the phone keeps no corner dots either
    if (phone) expect(await dotsIn(page, PHONE_PAGE, true), 'no corner dots on the phone').toBe(0);
    if (phone) {
      // the phone card: the title up to the checkbox (its hit area is the card's sibling in the moving view, data-checkfor)
      const c = await onScreen(page.locator(`${PHONE_PAGE} [role="button"][aria-label$=", ${SEED_COLUMNS[0]}"]`), { inset: { top: 160, bottom: 140 } });
      const card = await boxOf(c);
      const title = await boxOf(c.locator('[data-cardtitle]').first());
      const hit = await boxOf(phoneCheck(c));
      const ring = hit.x + hit.width / 2 - 10;
      expect(Math.abs(title.x + title.width - (ring - 6)), `title ${title.x + title.width}, ring ${ring}`).toBeLessThanOrEqual(1);
      expect(card.x + card.width - (ring + 20), 'the ring 17 px in, as natively and with the mouse').toBeCloseTo(17, 0);
      return;
    }
    const seen = await titleAndRing(page, `${SCENE} [data-itemid]`);
    expect(seen.length, 'cards in view').toBeGreaterThan(3);
    for (const c of seen.slice(0, 12)) {
      const ring = c.hit.x + c.hit.w / 2 - 10;
      expect(Math.abs(c.title.x + c.title.w - (ring - 6)), `${c.id}: title ends 6 px before the ring`).toBeLessThanOrEqual(1);
      expect(Math.abs(c.card.x + c.card.w - (ring + 20) - 17), `${c.id}: the ring 17 px in`).toBeLessThanOrEqual(1);
    }
  });

  test('Kalender: kein Griff an Blöcken und Ablage-Chips, keine Griff-Punkte (am Handy gar keine)', { tag: '@kalender' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect(page.locator(`${SCENE} [data-calhover]`).first()).toBeVisible();
    await expect(page.locator(GRIPS)).toHaveCount(0);
    expect(await dotsIn(page, `${SCENE} [data-calhover]`), 'no grip dots in blocks and chips').toBe(0);
    // r14-gp (E35): the phone keeps no corner dots either
    if (test.info().project.name === 'mobile') expect(await dotsIn(page, `${SCENE} [data-calhover]`, true), 'no corner dots on the phone').toBe(0);
  });
});

test.describe('Heben ohne Griff: Halten am Körper im Mobile-Browser (E22)', { tag: ['@mobile', '@handy'] }, () => {
  test('Handy: Wischen über ein Kasterl scrollt; Halten am Körper hebt, die Seite steht, der Drop kategorisiert um', async ({ page }) => {
    await gotoReady(page, '/');
    const [fromCol, toCol] = SEED_COLUMNS;
    const cards = page.locator(`${PHONE_PAGE} [role="button"][aria-label$=", ${fromCol}"]`);
    const card = await onScreen(cards, { inset: { top: 200, bottom: 200 } });
    const b = await boxOf(card);
    const body = { x: b.x + 40, y: b.y + b.height / 2 };
    // a swipe without the hold scrolls the page, nothing lifts
    const top0 = await scrollTopOf(card);
    await finger(page, body, { x: body.x, y: body.y - 160 }, { hold: false, steps: 10 });
    await expect.poll(() => scrollTopOf(card)).toBeGreaterThan(top0 + 60);
    expect(await ghostShown(page), 'a swipe lifts nothing').toBe(false);
    // the hold lifts; the page stands while the card is dragged down in the middle of the screen (no edge band) – measured from a
    // page at rest (the swipe's fling has ended)
    await scrollRests(card);
    const card2 = await onScreen(cards, { inset: { top: 250, bottom: 300 } });
    await scrollRests(card2);
    const c2 = await boxOf(card2);
    const from = { x: c2.x + 40, y: c2.y + c2.height / 2 };
    const top1 = await scrollTopOf(card2);
    let during = -1;
    const lifted = await finger(page, from, { x: from.x + 20, y: from.y + 70 }, { hold: true, steps: 12, during: async () => void (during = await scrollTopOf(card2)) });
    expect(lifted, 'the hold on the body lifts the card').toBe(true);
    expect(Math.abs(during - top1), 'the page stands while the card is dragged (± 1 px)').toBeLessThanOrEqual(1);
    await ghostGone(page);
    // and lands in the next section by the hold (the drop recategorises it)
    const card3 = await onScreen(cards, { inset: { top: 200, bottom: 200 } });
    const label = (await card3.getAttribute('aria-label'))!;
    const moved = `${label.slice(0, label.length - fromCol.length)}${toCol}`;
    const before = await page.locator(`[aria-label="${moved}"]`).count();
    const head = await boxOf(await onScreen(page.locator(`${PHONE_PAGE} [role="button"][aria-label="${toCol}, ausgeklappt"]`), { inset: { top: 0, bottom: 60 } }));
    const c3 = await boxOf(card3);
    expect(await finger(page, { x: c3.x + 40, y: c3.y + c3.height / 2 }, { x: 200, y: head.y + head.height + 24 }, { hold: true, steps: 20 })).toBe(true);
    await expect(page.getByRole('alert')).toContainText('Umkategorisiert');
    await expect(page.locator(`[aria-label="${moved}"]`)).toHaveCount(before + 1);
  });
});

test.describe('Heben ohne Griff: Kalender am Touch (E22)', { tag: ['@ipad', '@mobile', '@kalender'] }, () => {
  test('Kalenderblock: Wischen hebt nichts (und scrollt, wo der Tag scrollt), Halten am Körper hebt (Geist), die Seite steht', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const blocks = page.locator(`${SCENE} [data-calhover]:not([aria-label*=", Ablage"])`);
    const block = await onScreen(blocks, { inset: { top: 180, bottom: 160 } });
    const b = await boxOf(block);
    const body = { x: b.x + Math.min(12, b.width / 4), y: b.y + Math.min(b.height / 2, 10) };
    const top0 = await scrollTopOf(block);
    await finger(page, body, { x: body.x, y: body.y - 140 }, { hold: false, steps: 10 });
    expect(await ghostShown(page), 'a swipe lifts nothing').toBe(false);
    // where the day scrolls (the hour grid, a tall range view), the swipe scrolled it
    if (top0 >= 0) await expect.poll(() => scrollTopOf(block)).not.toBe(top0);
    const again = await onScreen(blocks, { inset: { top: 180, bottom: 160 } });
    const a = await boxOf(again);
    const at = { x: a.x + Math.min(12, a.width / 4), y: a.y + Math.min(a.height / 2, 10) };
    const top1 = await scrollTopOf(again);
    let during = -2;
    const lifted = await finger(page, at, { x: at.x, y: at.y + 60 }, { hold: true, steps: 12, during: async () => void (during = await scrollTopOf(again)) });
    expect(lifted, 'the hold on the block lifts it').toBe(true);
    expect(Math.abs(during - top1), 'the page stands while the block is dragged (± 1 px)').toBeLessThanOrEqual(1);
    await ghostGone(page);
  });
});

test.describe('Heben ohne Griff: langsames Wischen hebt nichts (R14-KS-B2)', { tag: ['@ipad', '@mobile', '@board', '@handy', '@kalender'] }, () => {
  test('Board-Kasterl (iPad) bzw. Handy-Kasterl: langsames Wischen in 15- und 5-px-Schritten hebt nichts, nichts wird umsortiert', async ({ page }) => {
    await gotoReady(page, '/');
    const phone = test.info().project.name === 'mobile';
    const cards = phone ? page.locator(`${PHONE_PAGE} [role="button"][aria-label$=", ${SEED_COLUMNS[0]}"]`) : page.locator(`${SCENE} [data-itemid]`);
    await expect(cards.first()).toBeVisible();
    // low on the screen: the swipe of 150 px up stays in view
    await expectSlowSwipesLiftNothing(page, () => onScreen(cards, { inset: { top: 320, bottom: 140 } }), phone ? 'Handy-Kasterl' : 'Board-Kasterl');
  });

  test('Kalenderblock: langsames Wischen in 15- und 5-px-Schritten hebt nichts, keine Uhrzeit geht verloren', { tag: '@kalender' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    const blocks = page.locator(`${SCENE} [data-calhover]:not([aria-label*=", Ablage"])`);
    await expect(blocks.first()).toBeVisible();
    await expectSlowSwipesLiftNothing(page, () => onScreen(blocks, { inset: { top: 320, bottom: 120 } }), 'Kalenderblock');
  });

  test('Ablage-Chip (iPad): langsames Wischen in 15- und 5-px-Schritten hebt nichts', { tag: '@kalender' }, async ({ page }) => {
    test.skip(test.info().project.name !== 'ipad', 'the phone folds its tray row (its chips: r12-fs-kalender, Handy 390)');
    await gotoReady(page, '/calendar');
    const chips = page.locator(`${SCENE} [role="button"][aria-label*=", Ablage"]`);
    if ((await chips.count()) === 0) await page.locator(SCENE).getByRole('button', { name: /Ablage (ausklappen|öffnen)/ }).filter({ visible: true }).first().tap();
    await expect.poll(async () => (await chips.count()) > 0).toBe(true);
    // the drawer may still slide in: a chip wholly in view, with room above it for the swipe
    await expectSlowSwipesLiftNothing(
      page,
      async () => {
        let found: Locator | null = null;
        await expect
          .poll(async () => {
            try {
              found = await onScreen(chips, { inset: { top: 200, bottom: 20 } });
              return true;
            } catch {
              return false;
            }
          })
          .toBe(true);
        return found!;
      },
      'Ablage-Chip',
    );
  });
});

test.describe('Heben ohne Griff: Ablage am iPad (E22)', { tag: ['@ipad', '@kalender'] }, () => {
  test('Ablage-Chip: Halten am Chip hebt (Geist)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const chips = page.locator(`${SCENE} [role="button"][aria-label*=", Ablage"]`);
    if ((await chips.count()) === 0) {
      // the tray beside the grid is shut or a drawer: open it
      await page.locator(SCENE).getByRole('button', { name: /Ablage (ausklappen|öffnen)/ }).filter({ visible: true }).first().tap();
    }
    // the bar or the drawer may still slide in: a chip wholly in view
    await expect
      .poll(async () => {
        try {
          await onScreen(chips);
          return true;
        } catch {
          return false;
        }
      })
      .toBe(true);
    const chip = await onScreen(chips);
    const c = await boxOf(chip);
    const lifted = await finger(page, { x: c.x + 16, y: c.y + c.height / 2 }, { x: c.x + 200, y: c.y + 200 }, { hold: true, steps: 10, release: true });
    expect(lifted, 'the hold on the chip lifts it').toBe(true);
    await ghostGone(page);
  });

  // Nachbesserung r14-ks (R14-KS-B3): in the day view the tray stands beside the grid on the left; a chip drawn from it into the day
  // crosses the left edge zone (the time axis). At a careful pace – here 10 px every 40 ms beside the step's own wait, 400 ms and more
  // in the zone – the calendar paged to the day before under the moving finger; passing towards the grid is no dwelling now
  test('Tag: ein Chip aus der Ablage daneben langsam über die Zeitachse in den Tag – der Tag bleibt (kein Blättern)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await page.locator(SCENE).getByRole('button', { name: 'Tag', exact: true }).tap();
    // the day view stands: one column on the visible page
    await expect(page.locator(`${SCENE} [data-calpage="current"]`).last().locator(':scope > *')).toHaveCount(1);
    const day = () => page.locator(`${SCENE} [data-calpage="current"]`).first().innerText();
    await expect.poll(async () => (await day()).trim().length).toBeGreaterThan(0);
    const before = (await day()).replace(/\s+/g, ' ').trim();
    const chips = page.locator(`${SCENE} [role="button"][aria-label*=", Ablage"]`);
    // the tray beside the day may still settle: a chip wholly in view
    let chip: Locator | null = null;
    await expect
      .poll(async () => {
        try {
          chip = await onScreen(chips, { inset: { top: 150, bottom: 150 } });
          return true;
        } catch {
          return false;
        }
      })
      .toBe(true);
    const from = await holdPointOf(chip!);
    const body = await boxOf(page.locator(`${SCENE} [data-calpage="current"]`).last());
    expect(from.x, 'the tray stands left of the day').toBeLessThan(body.x - 60);
    const to = { x: body.x + body.width / 2, y: from.y };
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
      expect(await holdUntilLifted(page), 'the hold lifts the chip').toBe(true);
      const n = Math.ceil((to.x - from.x) / 10);
      for (let i = 1; i <= n; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / n, y: from.y, id: 1 }] });
        await page.waitForTimeout(40);
      }
      // past the zone the finger rests in the day's middle: still the same day under it
      expect((await day()).replace(/\s+/g, ' ').trim().slice(0, 8), 'the day stays while the chip passes the time axis').toBe(before.slice(0, 8));
      await page.keyboard.press('Escape');
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    await ghostGone(page);
  });
});

test.describe('Heben ohne Griff: Maus (E22)', { tag: ['@desktop', '@board', '@kalender'] }, () => {
  test('Zeiger „grab“ über Kasterl, Block und Chip; „grabbing“, solange eines gezogen wird', async ({ page }) => {
    await gotoReady(page, '/');
    const cursorAt = (p: Point) => page.evaluate(({ x, y }) => getComputedStyle(document.elementFromPoint(x, y)!).cursor, p);
    const card = await onScreen(page.locator(`${SCENE} [data-itemid]`));
    const b = await boxOf(card);
    const p = { x: b.x + 20, y: b.y + b.height - 5 };
    await page.mouse.move(p.x, p.y);
    expect(await cursorAt(p), 'the open hand over a card').toBe('grab');
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(p.x + 6 * i, p.y + 4 * i);
    await expect.poll(() => ghostShown(page)).toBe(true);
    expect(await cursorAt({ x: p.x + 48, y: p.y + 32 }), 'the closed hand while a card is dragged').toBe('grabbing');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await ghostGone(page);
    await expect.poll(() => cursorAt(p)).not.toBe('grabbing');
    await gotoReady(page, '/calendar');
    const block = await onScreen(page.locator(`${SCENE} [data-calhover]`));
    const k = await boxOf(block);
    const q = { x: k.x + 8, y: k.y + Math.min(8, k.height / 2) };
    await page.mouse.move(q.x, q.y);
    expect(await cursorAt(q), 'the open hand over a block or chip').toBe('grab');
  });
});

test.describe('Heben ohne Griff: Blätter-Hinweis (E21)', { tag: ['@ipad', '@board'] }, () => {
  test('iPad hoch: drei ganze Spalten, rechts der Randschatten, nach dem Blättern links; die Titel ganz lesbar, der Haken 44 px; quer passen alle, kein Schatten', async ({ page }) => {
    await gotoReady(page, '/');
    const heads = page.locator(`${SCENE} [aria-label^="Spalte "]`);
    await expect(heads.first()).toBeVisible();
    const shadows = () =>
      page.evaluate((scene) => {
        const end = document.querySelector<HTMLElement>(`${scene} [data-edgeend]`);
        if (!end) return null;
        const area = end.parentElement!.parentElement!;
        const endStrip = end.firstElementChild as HTMLElement;
        const start = [...area.querySelectorAll<HTMLElement>('div')].find((d) => getComputedStyle(d).boxShadow.startsWith('rgba') && getComputedStyle(d).boxShadow.includes(' 8px 0px 12px -8px'));
        let sc: HTMLElement | null = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`)?.parentElement ?? null;
        while (sc && !/(auto|scroll)/.test(getComputedStyle(sc).overflowY)) sc = sc.parentElement;
        const whole = [...document.querySelectorAll<HTMLElement>(`${scene} [aria-label^="Spalte "]`)].filter((h) => {
          const r = h.getBoundingClientRect();
          return r.width > 0 && r.left >= 0 && r.right <= innerWidth + 0.5;
        }).length;
        return { end: Number(getComputedStyle(endStrip).opacity), start: start ? Number(getComputedStyle(start).opacity) : 0, max: sc ? sc.scrollWidth - sc.clientWidth : 0, whole };
      }, SCENE);
    const s0 = await shadows();
    expect(s0, 'the board scrolls sideways at 820 px (four columns, 208 px each at least)').not.toBeNull();
    expect(s0!.whole, 'three whole columns in view').toBe(3);
    expect(s0!.end, 'the right shadow: columns lie beyond the edge').toBe(1);
    expect(s0!.start, 'nothing under the KW pane yet').toBe(0);
    // to the end (the board's one scroll area, as r12-p11 finds it)
    await page.evaluate((scene) => {
      let sc: HTMLElement | null = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`)?.parentElement ?? null;
      while (sc && !/(auto|scroll)/.test(getComputedStyle(sc).overflowY)) sc = sc.parentElement;
      sc?.scroll({ left: sc.scrollWidth, behavior: 'auto' });
    }, SCENE);
    await expect.poll(async () => (await shadows())?.start).toBe(1);
    expect((await shadows())!.end, 'at the end no right shadow').toBe(0);
    // readable at 820: a card's title, the checkbox a 44-px target
    const card = await onScreen(page.locator(`${SCENE} [data-itemid]`), { inset: { top: 200, bottom: 160 } });
    await expectLesbar(card.locator('[data-cardtitle]').first(), { name: 'Kasterl-Titel bei 820 px' });
    const id = await card.getAttribute('data-itemid');
    await expectTouchZiel(page.locator(`${SCENE} [data-checkfor="${id}"]`), 44, { name: 'Haken bei 820 px' });
    // across (1180): the four columns fit side by side – no sideways scroll, no shadow on either side
    await page.setViewportSize({ width: 1180, height: 820 });
    await expect.poll(async () => { const s = await shadows(); return s === null ? 'keiner' : `${s.end}|${s.start}|${s.max}`; }).toMatch(/^(keiner|0\|0\|0)$/);
  });
});

test.describe('Heben ohne Griff: Handy lesbar (E22)', { tag: ['@mobile', '@handy'] }, () => {
  test('390 px: der Titel eines Kasterls ganz lesbar, der Haken 44 px', async ({ page }) => {
    await gotoReady(page, '/');
    const card = await onScreen(page.locator(`${PHONE_PAGE} [role="button"][aria-label$=", ${SEED_COLUMNS[0]}"]`), { inset: { top: 160, bottom: 140 } });
    await expectLesbar(card.locator('[data-cardtitle]').first(), { name: 'Kasterl-Titel am Handy' });
    await expectTouchZiel(phoneCheck(card), 44, { name: 'Haken am Handy' });
  });
});
