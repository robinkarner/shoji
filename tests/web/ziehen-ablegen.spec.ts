// Ziehen ohne Verlust (Paket r14-gl8, Auftrag runde14-1.1-grundlagen Paket GL8; Gebrauchsprobe vorher GPV1 and GPV4, V1172;
// N367). With the test profile „robin“ (GEMEINSAM „Profile“: four
// columns, few elements, the weeks after KW 44 empty), mouse 1440 and the iPad across (1180 × 820, real touch over CDP):
// Requirement 1 (GPV1) – a card let go over a cell lands there; only the drawn strip „Löschen“ deletes:
// - an empty week, 10 px below its top, in its middle and 4 px above the next week (measured at the row before it grows), each from
//   above and back from the bottom edge, 400 ms still before letting go: landed, the open count unchanged, no „gelöscht“;
// - a filled cell with its gap open, 4 px above its drawn strip, from above and back from the bottom edge: landed;
// - GP-12 C: 1.5 s at the bottom edge, 150 px back, let go: landed;
// - the counter-case: onto the drawn strip as it stands once the gap opened, 300 ms, let go: deleted; „Rückgängig“ brings it back.
// Requirement 2 (GPV4) – the edge scrolls slowly first: the finger 12 px before the bottom edge from KW 41 – after 1.5 s at most four
// weeks, after 4 s at least twice the way of 1.5 s; the phone (390) starts slowly too. The times come from the page's own frame clock
// (performance.now() of each frame and of the last move), not from the test's waits.
import type { CDPSession, Page } from '@playwright/test';

import { expect, gotoReady, holdPointOf, holdUntilLifted, type Point, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const toast = (page: Page) => page.getByRole('alert');

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Robin's form (GEMEINSAM „Profile“): `?seed=robin` – the current week KW 41, data up to KW 44, every week after it empty. */
async function openRobin(page: Page): Promise<void> {
  await page.goto('/?seed=robin');
  await page.getByText('Testdaten geladen (seed=robin)').first().waitFor({ state: 'visible', timeout: 60_000 });
  await page.waitForTimeout(600);
}

/** The board's vertical scroll area (the rows' viewport), marked for the next calls; its top below the head strip. */
async function markScroller(page: Page): Promise<{ top: number; bottom: number }> {
  const view = await page.evaluate((scene) => {
    const card = document.querySelector(`${scene} [data-boardweek]`);
    for (let n = card as HTMLElement | null; n; n = n.parentElement) {
      if (n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY)) {
        n.setAttribute('data-testscroller', '1');
        const head = document.querySelector(`${scene} [data-colhead]`)?.closest('[data-coleditor]');
        const r = n.getBoundingClientRect();
        return { top: Math.max(r.top, head ? head.getBoundingClientRect().bottom : r.top), bottom: Math.min(r.bottom, innerHeight) };
      }
    }
    return null;
  }, SCENE);
  expect(view, 'the board scrolls').not.toBeNull();
  return view!;
}

/** Scrolls the board so that `week`'s row begins at the top of the rows' viewport. */
async function weekToTop(page: Page, week: string): Promise<void> {
  const view = await markScroller(page);
  await page.evaluate(
    ({ scene, w, top }) => {
      const s = document.querySelector('[data-testscroller="1"]') as HTMLElement;
      const row = document.querySelector(`${scene} [data-boardweek="${w}"]`) as HTMLElement;
      s.scrollTop += Math.round(row.getBoundingClientRect().top - top);
    },
    { scene: SCENE, w: week, top: view.top },
  );
  await page.waitForTimeout(500);
}

const boxOf = (page: Page, sel: string): Promise<Box | null> =>
  page.evaluate((s) => {
    const r = document.querySelector(s)?.getBoundingClientRect();
    return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
  }, sel);

async function rowBox(page: Page, week: string): Promise<Box> {
  const b = await boxOf(page, `${SCENE} [data-boardweek="${week}"]`);
  expect(b, `row ${week}`).not.toBeNull();
  return b!;
}

/** The drawn strip of a cell's field (`data-deletezone`, the strip ADD_FIELD_H where „Löschen“ shows). */
async function stripBox(page: Page, week: string, col: string): Promise<Box> {
  const b = await boxOf(page, `${SCENE} [data-deletezone="${week}/${col}"]`);
  expect(b, `strip ${week}/${col}`).not.toBeNull();
  return b!;
}

/** A card by its id (the profile's ids are fixed: src/core/store/seedRobin.ts; titles repeat over the weeks). */
const cardOf = (page: Page, id: string) => page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`).first();

/** The week a card stands in now (its row's `data-boardweek`), '' when it is gone. */
const weekOfCard = (page: Page, id: string): Promise<string> =>
  page.evaluate(
    ({ scene, i }) => document.querySelector(`${scene} [data-itemid="${i}"][data-inline="1"]`)?.closest('[data-boardweek]')?.getAttribute('data-boardweek') ?? '',
    { scene: SCENE, i: id },
  );

/** The open elements of all columns, as their heads count them („Spalte …, N offen“). */
const openCount = (page: Page): Promise<number> =>
  page.locator('[aria-label^="Spalte "][aria-label$=" offen"]').evaluateAll((els) => els.reduce((n, e) => n + Number(/(\d+) offen$/.exec(e.getAttribute('aria-label') ?? '')?.[1] ?? 0), 0));

/** A hand on the board: the mouse (press and a few px) or a finger over CDP (held until the ghost shows). */
interface Hand {
  at: Point;
  lift(from: Point): Promise<void>;
  /** In `steps` moves of 16 ms from where the hand is. */
  glide(to: Point, steps?: number): Promise<void>;
  release(): Promise<void>;
  close(): Promise<void>;
}

function mouseHand(page: Page): Hand {
  const h: Hand = {
    at: { x: 0, y: 0 },
    async lift(from) {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      for (let i = 1; i <= 4; i++) {
        await page.mouse.move(from.x + 3 * i, from.y + i);
        await page.waitForTimeout(16);
      }
      h.at = { x: from.x + 12, y: from.y + 4 };
    },
    async glide(to, steps = 20) {
      const from = h.at;
      for (let i = 1; i <= steps; i++) {
        await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
        await page.waitForTimeout(16);
      }
      h.at = to;
    },
    release: () => page.mouse.up(),
    close: async () => undefined,
  };
  return h;
}

async function touchHand(page: Page): Promise<Hand> {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  const h: Hand = {
    at: { x: 0, y: 0 },
    async lift(from) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
      expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
      h.at = from;
    },
    async glide(to, steps = 20) {
      const from = h.at;
      for (let i = 1; i <= steps; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps, id: 1 }] });
        await page.waitForTimeout(16);
      }
      h.at = to;
    },
    release: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }).then(() => undefined),
    close: () => cdp.detach(),
  };
  return h;
}

const handFor = (page: Page, touch: boolean): Promise<Hand> => (touch ? touchHand(page) : Promise.resolve(mouseHand(page)));

/** Lets go and waits for the outcome: the toast's text. */
async function releaseAndRead(page: Page, hand: Hand): Promise<string> {
  await hand.release();
  await expect(toast(page).first()).toBeVisible({ timeout: 4000 });
  await page.waitForTimeout(250);
  return (await toast(page).first().innerText()).replace(/\s+/g, ' ');
}

/** „Rückgängig“ in the toast (tapped on a touch screen, as the finger does); the card back in `week`. */
async function undoTo(page: Page, title: string, week: string): Promise<void> {
  const button = toast(page).getByRole('button', { name: 'Rückgängig' }).first();
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await button.tap();
  else await button.click();
  await expect.poll(() => weekOfCard(page, title), { timeout: 4000 }).toBe(week);
  await page.waitForTimeout(400);
}

const W41 = '2026-W41';
const W42 = '2026-W42';
const W44 = '2026-W44';
const W45 = '2026-W45';
const COL4 = 'col-4';
const COL3 = 'col-3';
/** The card of the empty-week cases: „Kino mit Tim“ (KW 42, Freunde und Unternehmungen, alone in its cell). */
const KINO = `robin-${W42}-${COL4}-0`;
/** The card of the filled-cell cases: „Laufen 8 km“ (KW 41, Sport), into KW 42 Sport – one card there, the row's tallest is Medizin. */
const LAUFEN = `robin-${W41}-${COL3}-2`;
/** KW 42 Sport's only card („Laufen 5 km“). */
const SPORT42 = `robin-${W42}-${COL3}-0`;

type Way = 'oben' | 'rand';

/**
 * The hand at the bottom edge and back (as GP-12 C): to 12 px before the rows' bottom, `holdMs` there, then up out of the edge's
 * band (80 px at the touch, 60 with the mouse) to 20 px above it – the board rests again; returns the rows' viewport.
 */
async function viaBottomEdge(page: Page, hand: Hand, x: number, holdMs: number, touch: boolean): Promise<{ top: number; bottom: number }> {
  const view = await markScroller(page);
  await hand.glide({ x, y: view.bottom - 12 }, 16);
  await page.waitForTimeout(holdMs);
  await hand.glide({ x, y: view.bottom - (touch ? 80 : 60) - 20 }, 6);
  await page.waitForTimeout(400);
  return view;
}

/**
 * The hand into the middle of `week`'s row and held there until the rows stand still: on the way the slot opens in the rows it
 * passes (a row whose tallest cell takes it grows and pushes the rows below), so the middle is aimed at again where it stands
 * now, up to three times.
 */
async function restInRow(page: Page, hand: Hand, week: string, x: number): Promise<void> {
  for (let i = 0; i < 3; i++) {
    const r = await rowBox(page, week);
    const y = r.y + r.h / 2;
    if (i > 0 && Math.abs(hand.at.y - y) < 2) return;
    await hand.glide({ x, y }, i === 0 ? 20 : 6);
    await page.waitForTimeout(350);
  }
}

/** One drop into the empty week KW 45 at `pos` (from its top, of its height before it grows) along `way`; returns the toast. */
async function dropInEmptyWeek(page: Page, touch: boolean, pos: (row: Box) => number, way: Way): Promise<string> {
  await weekToTop(page, W42);
  const hand = await handFor(page, touch);
  try {
    await hand.lift(await holdPointOf(cardOf(page, KINO)));
    const x = (await stripBox(page, W45, COL4)).x + (await stripBox(page, W45, COL4)).w / 2;
    // a stop in the week above (KW 44: its Freunde cell is empty, the card no taller than its Medizin card – the row does not
    // grow), or at the bottom edge and back: KW 45 measured as it stands then, before it grows
    if (way === 'oben') await restInRow(page, hand, W44, x);
    else await viaBottomEdge(page, hand, x, 250, touch);
    const row = await rowBox(page, W45);
    const target = { x, y: pos(row) };
    if (way === 'rand') expect(hand.at.y, 'the hand comes from below').toBeGreaterThan(row.y + row.h);
    await hand.glide(target, 12);
    await page.waitForTimeout(400);
    return await releaseAndRead(page, hand);
  } finally {
    await hand.close();
  }
}

/** One drop into the filled cell KW 42 Sport, 4 px above its drawn strip (the gap open), along `way`; returns the toast. */
async function dropAboveStrip(page: Page, touch: boolean, way: Way): Promise<string> {
  await weekToTop(page, W41);
  const hand = await handFor(page, touch);
  try {
    await hand.lift(await holdPointOf(cardOf(page, LAUFEN)));
    const strip0 = await stripBox(page, W42, COL3);
    const x = strip0.x + strip0.w / 2;
    if (way === 'oben') {
      // into the cell below its card – the gap opens at the end of its list – then the strip as it stands now
      const last = (await cardOf(page, SPORT42).boundingBox())!;
      await hand.glide({ x, y: last.y + last.height + 14 }, 20);
      await page.waitForTimeout(350);
    } else await viaBottomEdge(page, hand, x, 250, touch);
    const strip = await stripBox(page, W42, COL3);
    if (way === 'rand') expect(hand.at.y, 'the hand comes from below').toBeGreaterThan(strip.y + strip.h);
    await hand.glide({ x, y: strip.y - 4 }, way === 'oben' ? 6 : 16);
    await page.waitForTimeout(400);
    return await releaseAndRead(page, hand);
  } finally {
    await hand.close();
  }
}

for (const device of [
  { name: 'Maus 1440', touch: false, tag: ['@desktop', '@board'] },
  { name: 'iPad quer 1180 (Touch)', touch: true, tag: ['@ipad', '@board'] },
] as const) {
  test.describe(`Ziehen ohne Verlust, ${device.name}: Ablegen nach Lage (GPV1)`, { tag: [...device.tag] }, () => {
    if (device.touch) test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

    test('leere Woche: 10 px unter der Oberkante, in der Mitte, 4 px über der nächsten Woche – von oben und vom unteren Rand zurück – gelandet, nichts gelöscht', async ({ page }) => {
      await openRobin(page);
      const open = await openCount(page);
      const places: [string, (r: Box) => number][] = [
        ['10 px unter der Oberkante', (r) => r.y + 10],
        ['Mitte', (r) => r.y + r.h / 2],
        ['4 px über der nächsten Woche', (r) => r.y + r.h - 4],
      ];
      for (const way of ['oben', 'rand'] as const)
        for (const [name, pos] of places) {
          const text = await dropInEmptyWeek(page, device.touch, pos, way);
          const what = `${name}, ${way === 'oben' ? 'von oben' : 'vom Rand zurück'}`;
          expect(text, `${what}: not deleted`).not.toContain('gelöscht');
          expect(await weekOfCard(page, KINO), `${what}: landed in a week`).not.toBe('');
          expect(await openCount(page), `${what}: the open count unchanged`).toBe(open);
          await undoTo(page, KINO, W42);
        }
    });

    test('gefüllte Zelle: in der offenen Lücke 4 px über dem gezeichneten Streifen – von oben und vom unteren Rand zurück – gelandet', async ({ page }) => {
      await openRobin(page);
      const open = await openCount(page);
      for (const way of ['oben', 'rand'] as const) {
        const text = await dropAboveStrip(page, device.touch, way);
        expect(text, `${way}: not deleted`).not.toContain('gelöscht');
        expect(await weekOfCard(page, LAUFEN), `${way}: landed`).not.toBe('');
        expect(await openCount(page), `${way}: the open count unchanged`).toBe(open);
        await undoTo(page, LAUFEN, W41);
      }
    });

    test('GP-12 C: 1,5 s am unteren Rand, 150 px zurück, loslassen – gelandet', async ({ page }) => {
      await openRobin(page);
      const open = await openCount(page);
      await weekToTop(page, W42);
      const hand = await handFor(page, device.touch);
      try {
        await hand.lift(await holdPointOf(cardOf(page, KINO)));
        const view = await markScroller(page);
        const x = hand.at.x;
        await hand.glide({ x, y: view.bottom - 12 }, 20);
        await page.waitForTimeout(1500);
        await hand.glide({ x, y: view.bottom - 12 - 150 }, 10);
        await page.waitForTimeout(400);
        const text = await releaseAndRead(page, hand);
        expect(text, 'not deleted').not.toContain('gelöscht');
      } finally {
        await hand.close();
      }
      expect(await weekOfCard(page, KINO), 'landed').not.toBe('');
      expect(await openCount(page), 'the open count unchanged').toBe(open);
    });

    test('Gegenfall: auf den gezeichneten Streifen, wie er nach dem Öffnen der Lücke steht, 300 ms – gelöscht; Rückgängig holt es zurück', async ({ page }) => {
      await openRobin(page);
      const open = await openCount(page);
      // the empty week: into its middle (the gap opens, the row grows), then onto the strip below the gap. Held at its middle: the
      // gap opens where the ghost's middle is, the field under the finger counts only once the gap is open in its own cell (rule
      // (a)) – a grip at the top of the tall card put its middle a week lower
      await weekToTop(page, W42);
      let hand = await handFor(page, device.touch);
      try {
        const kino = (await cardOf(page, KINO).boundingBox())!;
        await hand.lift({ x: kino.x + kino.width / 2, y: kino.y + kino.height / 2 });
        const s45 = await stripBox(page, W45, COL4);
        const x = s45.x + s45.w / 2;
        await restInRow(page, hand, W44, x);
        const row = await rowBox(page, W45);
        await hand.glide({ x, y: row.y + row.h / 2 }, 8);
        await page.waitForTimeout(350);
        // the gap open: the week grew, its strip drawn below the gap – onto its part below the week as it stood (rule (a): there
        // the field counts), at least its lower 8 px
        const strip = await stripBox(page, W45, COL4);
        const grown = await rowBox(page, W45);
        expect(grown.h, 'the empty week made room').toBeGreaterThan(row.h);
        expect(strip.y + strip.h, 'the strip reaches below the week as it stood').toBeGreaterThan(row.y + row.h);
        await hand.glide({ x, y: Math.max(strip.y + strip.h / 2, row.y + row.h + 2, strip.y + strip.h - 8) }, 6);
        await page.waitForTimeout(300);
        expect(await releaseAndRead(page, hand), 'empty week: deleted').toContain('Element gelöscht');
      } finally {
        await hand.close();
      }
      await expect.poll(() => openCount(page)).toBe(open - 1);
      await undoTo(page, KINO, W42);
      expect(await openCount(page)).toBe(open);
      // the filled cell: below its card (the gap opens at the end of its list), then onto its strip
      await weekToTop(page, W41);
      hand = await handFor(page, device.touch);
      try {
        await hand.lift(await holdPointOf(cardOf(page, LAUFEN)));
        const s = await stripBox(page, W42, COL3);
        const x = s.x + s.w / 2;
        const last = (await cardOf(page, SPORT42).boundingBox())!;
        await hand.glide({ x, y: last.y + last.height + 14 }, 20);
        await page.waitForTimeout(350);
        const strip = await stripBox(page, W42, COL3);
        await hand.glide({ x, y: strip.y + strip.h / 2 }, 6);
        await page.waitForTimeout(300);
        expect(await releaseAndRead(page, hand), 'filled cell: deleted').toContain('Element gelöscht');
      } finally {
        await hand.close();
      }
      await expect.poll(() => openCount(page)).toBe(open - 1);
      await undoTo(page, LAUFEN, W41);
      expect(await openCount(page)).toBe(open);
    });
  });
}

// --- Requirement 2 (GPV4): the edge starts slowly --------------------------------------------------------------------------------

interface EdgeSample {
  /** ms since the finger arrived 12 px before the edge (the page's frame clock). */
  t: number;
  /** The scroll area's offset (px). */
  top: number;
  max: number;
  /** The week at the top of the rows' viewport (the board), or the phone page's week. */
  week: string;
}

/**
 * Records every frame of the page from now on: the marked scroll area's offset and the week at the top (`weekSel`'s elements with
 * attribute `weekAttr`, the first reaching below `top` and lying in view sideways – the phone's pages lie side by side). Time 0 is
 * set by edgeArrived().
 */
async function startEdgeSampler(page: Page, scroller: string, weekSel: string, weekAttr: string, top: number): Promise<void> {
  await page.evaluate(
    ({ scroller, weekSel, weekAttr, top }) => {
      const w = window as unknown as { __edge: { t: number; top: number; max: number; week: string }[]; __edgeOn: boolean; __edgeAt: number };
      w.__edge = [];
      w.__edgeOn = true;
      w.__edgeAt = Infinity;
      const s = document.querySelector(scroller) as HTMLElement;
      const tick = (now: number) => {
        if (!w.__edgeOn) return;
        const week = [...document.querySelectorAll(weekSel)].find((e) => {
          const r = e.getBoundingClientRect();
          return r.bottom > top + 1 && r.right > 0 && r.left < innerWidth / 2;
        })?.getAttribute(weekAttr) ?? '';
        w.__edge.push({ t: now, top: s.scrollTop, max: s.scrollHeight - s.clientHeight, week });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    { scroller, weekSel, weekAttr, top },
  );
}

/** The finger has arrived 12 px before the edge: time 0 of the recording. */
const edgeArrived = (page: Page) => page.evaluate(() => void ((window as unknown as { __edgeAt: number }).__edgeAt = performance.now()));

async function stopEdgeSampler(page: Page): Promise<EdgeSample[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __edge: { t: number; top: number; max: number; week: string }[]; __edgeOn: boolean; __edgeAt: number };
    w.__edgeOn = false;
    return w.__edge.map((s) => ({ ...s, t: s.t - w.__edgeAt }));
  });
}

/** The last frame at or before `ms` after the arrival. */
function sampleAt(samples: EdgeSample[], ms: number): EdgeSample {
  const before = samples.filter((s) => s.t <= ms);
  expect(before.length, `frames up to ${ms} ms`).toBeGreaterThan(0);
  return before[before.length - 1];
}

/** A week's running number (ISO year × 53 + week) – weeks between two of them. */
const weekNo = (w: string): number => {
  const m = /^(\d{4})-W(\d{2})$/.exec(w);
  expect(m, `a week: ${w}`).not.toBeNull();
  return Number(m![1]) * 53 + Number(m![2]);
};

test.describe('Ziehen ohne Verlust, iPad quer 1180 (Touch): der Rand läuft langsam an (GPV4)', { tag: ['@ipad', '@board'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

  test('KW 41, der Finger 12 px vor dem unteren Rand: nach 1,5 s höchstens 4 Wochen weiter, nach 4 s mindestens der doppelte Weg', async ({ page }) => {
    await openRobin(page);
    await weekToTop(page, W41);
    const view = await markScroller(page);
    const hand = await touchHand(page);
    try {
      await hand.lift(await holdPointOf(cardOf(page, LAUFEN)));
      const x = hand.at.x;
      // still above the band (80 px), then into it and 12 px before the edge in four frames
      await hand.glide({ x, y: view.bottom - 120 }, 20);
      await page.waitForTimeout(300);
      await startEdgeSampler(page, '[data-testscroller="1"]', `${SCENE} [data-boardweek]`, 'data-boardweek', view.top);
      await hand.glide({ x, y: view.bottom - 12 }, 4);
      await edgeArrived(page);
      await page.waitForTimeout(4300);
      const samples = await stopEdgeSampler(page);
      const s0 = sampleAt(samples, 0);
      const s15 = sampleAt(samples, 1500);
      const s4 = sampleAt(samples, 4000);
      const way15 = s15.top - s0.top;
      const way4 = s4.top - s0.top;
      const weeks15 = weekNo(s15.week) - weekNo(s0.week);
      test.info().annotations.push({ type: 'Messung', description: JSON.stringify({ start: s0.week, nach15: s15.week, wochen15: weeks15, weg15: Math.round(way15), weg4: Math.round(way4), bilder: samples.length }) });
      expect(s4.top, 'room to scroll on: the content did not end').toBeLessThan(s4.max - 1);
      expect(way15, 'the edge scrolls').toBeGreaterThan(20);
      expect(weeks15, 'after 1.5 s at most four weeks on').toBeLessThanOrEqual(4);
      expect(way4, 'after 4 s at least twice the way of 1.5 s').toBeGreaterThanOrEqual(2 * way15);
      await hand.release();
    } finally {
      await hand.close();
    }
  });
});

test.describe('Ziehen ohne Verlust, Handy 390 (Touch): der Rand läuft langsam an (GPV4)', { tag: ['@mobile', '@handy'] }, () => {
  test('am unteren Rand über der Löschleiste: langsamer Anlauf, nach 1,5 s dieselbe Woche und ein kurzer Weg; die Löschleiste unverändert', async ({ page }) => {
    // a long week page (four columns, about eight elements each; the seed's weeks from four before the current one): room to scroll
    await gotoReady(page, '/?seed=42&weeks=6&cols=4&perCell=8');
    await page.locator(`${SCENE} [data-mpage] [data-cardtitle]`).first().waitFor({ state: 'visible', timeout: 30_000 });
    await page.waitForTimeout(600);
    // a card near the page's top, held 30 px into its body (r14-ks, E22); its scroll area marked
    const found = await page.evaluate((scene) => {
      for (const card of document.querySelectorAll(`${scene} [data-mpage] [role="button"][aria-label]`)) {
        if (!card.querySelector('[data-cardtitle]')) continue;
        const c = card.getBoundingClientRect();
        if (!(c.width > 0 && c.left >= 0 && c.right <= innerWidth && c.top > 140 && c.bottom < innerHeight - 260)) continue;
        for (let n = card.parentElement; n; n = n.parentElement) {
          if (n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY)) {
            n.setAttribute('data-testscroller', 'm');
            const r = n.getBoundingClientRect();
            const page = card.closest('[data-mpage]')!.getAttribute('data-mpage') ?? '';
            return { hold: { x: c.left + 30, y: c.top + c.height / 2 }, view: { top: r.top, bottom: r.bottom }, room: n.scrollHeight - n.clientHeight, page };
          }
        }
      }
      return null;
    }, SCENE);
    expect(found, 'a card in view on a page that scrolls').not.toBeNull();
    expect(found!.room, 'room to scroll down').toBeGreaterThan(600);
    const hand = await touchHand(page);
    try {
      await hand.lift(found!.hold);
      const bar = page.locator(`${SCENE} [data-deletebar]`);
      const barAt = async () => bar.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), opacity: Number(getComputedStyle(el).opacity), label: (el.textContent ?? '').trim() };
      });
      await hand.glide({ x: found!.hold.x + 8, y: found!.hold.y + 20 }, 6);
      await page.waitForTimeout(300);
      const bar0 = await barAt();
      expect(bar0.opacity, 'the bar shows while the card is lifted').toBe(1);
      expect(bar0.label).toBe('Löschen');
      const x = found!.hold.x + 8;
      // the bottom band sits right above the bar (r12s/p05): still above it, then 12 px above the bar in four frames
      await hand.glide({ x, y: bar0.y - 80 - 40 }, 16);
      await page.waitForTimeout(300);
      await startEdgeSampler(page, '[data-testscroller="m"]', `${SCENE} [data-mpage]`, 'data-mpage', found!.view.top);
      await hand.glide({ x, y: bar0.y - 12 }, 4);
      await edgeArrived(page);
      await page.waitForTimeout(1600);
      const barNow = await barAt();
      const samples = await stopEdgeSampler(page);
      const s0 = sampleAt(samples, 0);
      const s05 = sampleAt(samples, 500);
      const s15 = sampleAt(samples, 1500);
      test.info().annotations.push({ type: 'Messung', description: JSON.stringify({ weg05: Math.round(s05.top - s0.top), weg15: Math.round(s15.top - s0.top), bilder: samples.length }) });
      expect(s15.top - s0.top, 'the band scrolls the page').toBeGreaterThan(20);
      // slow start: about 150 px/s at full depth (here 0.61 of it) – before 553 px/s from 150 ms on (about 190 px in 0.5 s, 750 in 1.5 s)
      expect(s05.top - s0.top, 'after 0.5 s a short way').toBeLessThanOrEqual(90);
      expect(s15.top - s0.top, 'after 1.5 s a short way').toBeLessThanOrEqual(300);
      // the phone's weeks lie side by side: the page stays on its week (at most four weeks on)
      expect(s15.week, 'the same week').toBe(found!.page);
      // the bar unchanged: where it stood, shown, „Löschen“
      expect(barNow).toEqual(bar0);
      await hand.release();
    } finally {
      await hand.close();
    }
  });
});
