// Dragging at the touch and a second lift right after a drop (Paket r13-zh1, Auftrag runde13-feinschliff, ZH1-E1 and ZH1-E2).
// - ZH1-E1: no blocking touch listener on the document or the window – a blocking listener there made every touch scroll wait for
//   the JS thread. Counted over CDP (DOMDebugger.getEventListeners) like the case R13-KD1-B6 in r13-kd1; a listener that may cancel
//   a touchmove sits only on the elements a drag can begin at (board card body, phone card body, calendar block and tray chip, band
//   of the axis, calendar create layer).
// - Touch: a swipe on a card scrolls, the hold lifts and the page stands still while the card is dragged (iPad and phone: hold
//   250 ms on the card's body – r14-ks, E22, Robin N236, ADR 0024, L-78: the phone's grip is gone, before it lifted after 150 ms
//   and the body only tapped).
// - ZH1-E2 (R13-U8-B5): a second card pressed while the first one's landing spring runs lifts as soon as the first drop's data
//   stand, the first card lands undisturbed; no React render per drag frame (render probe with its counter case).
// Every timed sequence goes over CDP with time stamps (L-42): an event never reaches the page before the moment it stands for.

import type { CDPSession, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, installRenderCounter, type Point, readRenderCount, SEED_COLUMNS, startRenderCount, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
/** GESTURE.holdMs (every element at the touch: board card, phone card – r14-ks, no grip). */
const BOARD_HOLD = 250;
/** The same with a margin for the hold timer. */
const BOARD_HOLD_MS = BOARD_HOLD + 60;
/** R13-ZH1-B4: the second card's ghost shows at most this long after its hold time (from the press's own moment). */
const LIFT_LATE_MS = 500;
/** The pause between the first drop and the second press (R13-U8-B5: „etwa 0,3 s nach einem Drop“). */
const SECOND_PRESS_MS = 300;
const RUNS = 10;

// ------------------------------------------------------------------------------------------------------------ CDP listeners

interface Blocking {
  touchstart: number;
  touchmove: number;
  /** Elements carrying a blocking one (depth -1: the subtree). */
  nodes: number;
  /** The start of each blocking handler's source (only on a single object: which listener it is). */
  handlers?: string[];
}

/** Blocking (passive: false) touchstart and touchmove listeners on the object `expression` yields; depth -1 = its whole subtree. */
async function blockingAt(cdp: CDPSession, expression: string, depth = 0): Promise<Blocking> {
  // with an object group the listeners carry their handler (its source names the listener in the annotation)
  const { result } = await cdp.send('Runtime.evaluate', { expression, objectGroup: 'zh1' });
  if (!result.objectId) throw new Error(`nothing at ${expression}`);
  const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId, depth });
  // Playwright's own hit-target interceptor (set on the window by an earlier locator action) is no listener of the app
  const block = listeners.filter((l) => (l.type === 'touchstart' || l.type === 'touchmove') && !l.passive && !(l.handler?.description ?? '').includes('_hitTargetInterceptor'));
  return {
    touchstart: block.filter((l) => l.type === 'touchstart').length,
    touchmove: block.filter((l) => l.type === 'touchmove').length,
    nodes: new Set(block.map((l) => l.backendNodeId ?? -1)).size,
    ...(depth === 0 && block.length ? { handlers: block.map((l) => `${l.type} ${(l.originalHandler?.description ?? l.handler?.description ?? '').replace(/\s+/g, ' ').slice(0, 90)}`) } : {}),
  };
}

/**
 * The calendar's body (Calendar.tsx bodyRef): the parent of the scroll area that holds the current page of the days – of the
 * three current pages (head, all-day row, body) the one in the tallest vertical scroll area.
 */
const CALENDAR_BODY = `(() => {
  let best = null;
  for (const page of document.querySelectorAll('${SCENE} [data-calpage="current"]')) {
    let n = page.parentElement;
    while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
    if (n && (!best || n.clientHeight > best.clientHeight)) best = n;
  }
  return best ? best.parentElement : null;
})()`;

// ------------------------------------------------------------------------------------------------------------ timed input

interface Hand {
  down(p: Point, at: number): Promise<void>;
  move(p: Point, at: number): Promise<void>;
  up(p: Point, at: number): Promise<void>;
  /** ms since the hand was made – for the next `at` after waiting on the page. */
  now(): number;
  /** Waits for the moment `at` (to look at the page just before the next event). */
  until(at: number): Promise<void>;
  detach(): Promise<void>;
}

/** Mouse or one finger over CDP whose events carry their moment (as timedMouse in fixtures.ts, never ahead of time). */
async function hand(page: Page, kind: 'mouse' | 'touch'): Promise<Hand> {
  const cdp = await page.context().newCDPSession(page);
  const start = Date.now();
  let down = false;
  const wait = async (at: number) => {
    const ahead = start + at - Date.now();
    if (ahead > 0) await new Promise((resolve) => setTimeout(resolve, ahead));
  };
  const mouse = (type: 'mouseMoved' | 'mousePressed' | 'mouseReleased', p: Point, at: number) =>
    cdp.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' && !down ? 'none' : 'left', buttons: down ? 1 : 0, clickCount: 1, timestamp: (start + at) / 1000 });
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p: Point, at: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y: p.y, id: 1 }], timestamp: (start + at) / 1000 });
  return {
    async down(p, at) {
      await wait(at);
      if (kind === 'touch') {
        down = true;
        await touch('touchStart', p, at);
        return;
      }
      await mouse('mouseMoved', p, at);
      down = true;
      await mouse('mousePressed', p, at);
    },
    async move(p, at) {
      await wait(at);
      await (kind === 'touch' ? touch('touchMove', p, at) : mouse('mouseMoved', p, at));
    },
    async up(p, at) {
      await wait(at);
      down = false;
      await (kind === 'touch' ? touch('touchEnd', p, at) : mouse('mouseReleased', p, at));
    },
    now: () => Date.now() - start,
    until: wait,
    detach: () => cdp.detach(),
  };
}

/** Moves from `from` to `to` in `steps` steps of 16 ms starting at `at`; returns the moment of the last step. */
async function stroke(h: Hand, from: Point, to: Point, at: number, steps = 12): Promise<number> {
  let t = at;
  for (let i = 1; i <= steps; i++) {
    t += 16;
    await h.move({ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }, t);
  }
  return t;
}

/**
 * The finger holds still until the ghost shows the card titled `title` (at most 4 s): the hold is RNGH's timer, which fires only
 * when the page's thread is free – a move queued behind a long commit (the first drop under six test runs) came before it and
 * failed the pan. A user holds until the card lifts; the test does the same instead of moving after a fixed time.
 */
async function liftedGhost(page: Page, title: string): Promise<boolean> {
  return page.evaluate(
    (t) =>
      new Promise<boolean>((resolve) => {
        const t0 = performance.now();
        const step = () => {
          const shown = [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].some(
            (g) => Number(getComputedStyle(g).opacity) > 0.01 && g.getBoundingClientRect().width > 0 && (g.textContent ?? '').replace(/­/g, '').includes(t),
          );
          // R13-ZH1-B4: the frame the ghost showed in (liftLag)
          if (shown) (window as unknown as { __zh1Ghost?: number }).__zh1Ghost = performance.now();
          if (shown) return resolve(true);
          if (performance.now() - t0 > 4000) return resolve(false);
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    title,
  );
}

/**
 * R13-ZH1-B4: remembers the moment of every touch press (the event's own time stamp, L-42) – a passive listener, it holds nothing up.
 * Read with `liftLag` after `liftedGhost`.
 */
async function recordPresses(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __zh1Press?: number };
    window.addEventListener('touchstart', (e) => (w.__zh1Press = e.timeStamp), { capture: true, passive: true });
  });
}

/** ms from the last touch press to the frame its card's ghost showed in (liftedGhost); -1 when either is missing. */
const liftLag = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const w = window as unknown as { __zh1Press?: number; __zh1Ghost?: number };
    return w.__zh1Press !== undefined && w.__zh1Ghost !== undefined ? Math.round(w.__zh1Ghost - w.__zh1Press) : -1;
  });

/** The title of a board card: its spoken name up to the first comma. */
async function boardTitle(page: Page, id: string): Promise<string> {
  return ((await page.locator(cardSel(id)).getAttribute('aria-label')) ?? '').split(',')[0];
}

/** Waits (frames, at most 4 s) until the boxes of `selectors` stood still for 10 frames and no ghost is shown. */
async function settled(page: Page, selectors: readonly string[]): Promise<void> {
  const ok = await page.evaluate(
    (sels) =>
      new Promise<boolean>((resolve) => {
        const t0 = performance.now();
        let last = '';
        let still = 0;
        const step = () => {
          const ghost = [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].some((g) => Number(getComputedStyle(g).opacity) > 0.01 && g.getBoundingClientRect().width > 0);
          const key = sels.map((s) => {
            const r = document.querySelector(s)?.getBoundingClientRect();
            return r ? `${Math.round(r.x)},${Math.round(r.y)}` : '-';
          });
          const k = `${key.join('|')}|${ghost}`;
          still = k === last && !ghost ? still + 1 : 0;
          last = k;
          if (still >= 10) return resolve(true);
          if (performance.now() - t0 > 4000) return resolve(false);
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    selectors,
  );
  expect(ok, 'the board comes to rest').toBe(true);
}

// ------------------------------------------------------------------------------------------------------------ board helpers

interface Placed {
  id: string;
  col: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Column centres from the heads (SEED_COLUMNS order), in the window. */
async function columnCentres(page: Page): Promise<number[]> {
  const out: number[] = [];
  for (const name of SEED_COLUMNS) {
    const b = await boxOf(page.locator(`${SCENE} [aria-label^="Spalte ${name},"]`).first());
    out.push(b.x + b.width / 2);
  }
  return out;
}

/** Cards fully in view (clear of head, toast and the auto-scroll bands), each with the column whose head is nearest. */
async function placedCards(page: Page, centres: readonly number[]): Promise<Placed[]> {
  return page.locator(`${SCENE} [data-itemid]`).evaluateAll(
    (els, cs) =>
      els
        .map((e) => {
          const r = e.getBoundingClientRect();
          const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          const col = cs.reduce((best, c, i) => (Math.abs(c - (r.left + r.width / 2)) < Math.abs(cs[best] - (r.left + r.width / 2)) ? i : best), 0);
          return { id: e.getAttribute('data-itemid') ?? '', col, x: r.left, y: r.top, w: r.width, h: r.height, ok: r.width > 0 && r.top > 240 && r.bottom < innerHeight - 180 && r.left >= 0 && r.right <= innerWidth && !!at && e.contains(at) };
        })
        .filter((c) => c.ok && c.id)
        .map(({ ok: _ok, ...c }) => c),
    centres,
  );
}

const bodyPoint = (c: Placed): Point => ({ x: c.x + Math.min(30, c.w * 0.25), y: c.y + c.h / 2 });

/** The middle of the card in column `col` nearest to `y` (a drop there inserts before or after it, never on a delete field). */
function targetIn(cards: readonly Placed[], col: number, centres: readonly number[], y: number, not: string): Point {
  const inCol = cards.filter((c) => c.col === col && c.id !== not);
  expect(inCol.length, `a card in column ${col} as the target`).toBeGreaterThan(0);
  const best = inCol.reduce((a, b) => (Math.abs(b.y + b.h / 2 - y) < Math.abs(a.y + a.h / 2 - y) ? b : a));
  return { x: centres[col], y: best.y + best.h / 2 };
}

async function boardScrollTop(page: Page): Promise<number> {
  return page.evaluate((scene) => {
    let el = document.querySelector(`${scene} [data-itemid]`) as HTMLElement | null;
    while (el && !(el.scrollHeight > el.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
    return el ? el.scrollTop : -1;
  }, SCENE);
}

const cardSel = (id: string) => `${SCENE} [data-itemid="${id}"]`;

/** The column a card stands in now (nearest head centre). */
async function columnOf(page: Page, id: string, centres: readonly number[]): Promise<number> {
  const b = await boxOf(page.locator(cardSel(id)));
  const cx = b.x + b.width / 2;
  return centres.reduce((best, c, i) => (Math.abs(c - cx) < Math.abs(centres[best] - cx) ? i : best), 0);
}

/**
 * Two cards A (column 0) and B (column 2) in view; A goes to the other column of 0 and 1, after SECOND_PRESS_MS B is pressed and
 * dragged to the other column of 2 and 3. Returns how many of the runs lifted B, and the largest deviation of A from its end place.
 */
async function secondLiftRuns(page: Page, kind: 'mouse' | 'touch', holdMs: number): Promise<{ lifted: number; drift: number; lag: number; runs: string[] }> {
  if (holdMs) await recordPresses(page);
  let lag = 0;
  const centres = await columnCentres(page);
  const start = await placedCards(page, centres);
  const a0 = start.find((c) => c.col === 0);
  const b0 = start.find((c) => c.col === 2);
  expect(a0 && b0, 'a card in the first and the third column in view').toBeTruthy();
  const a = a0!.id;
  const b = b0!.id;
  let lifted = 0;
  let drift = 0;
  const runs: string[] = [];
  for (let run = 0; run < RUNS; run++) {
    const cards = await placedCards(page, centres);
    const ca = cards.find((c) => c.id === a);
    const cb = cards.find((c) => c.id === b);
    expect(ca && cb, `run ${run + 1}: both cards in view`).toBeTruthy();
    // each card to the other column of its pair (0 ↔ 1, 2 ↔ 3): a run that did not lift B leaves it where it was
    const wantA = ca!.col === 0 ? 1 : 0;
    const wantB = cb!.col === 2 ? 3 : 2;
    const fromA = bodyPoint(ca!);
    const toA = targetIn(cards, wantA, centres, fromA.y, a);
    const fromB = bodyPoint(cb!);
    const toB = targetIn(cards, wantB, centres, fromB.y, b);
    const titleA = await boardTitle(page, a);
    const titleB = await boardTitle(page, b);
    const h = await hand(page, kind);
    try {
      let t = 0;
      await h.down(fromA, t);
      // at the touch the finger holds (at least `holdMs`) until the card has lifted (liftedGhost)
      if (holdMs) {
        await h.until(holdMs);
        expect(await liftedGhost(page, titleA), `run ${run + 1}: A lifts`).toBe(true);
        t = h.now();
      }
      t = await stroke(h, fromA, toA, t);
      await h.up(toA, (t += 16));
      t += SECOND_PRESS_MS;
      await h.down(fromB, t);
      let liftedB = true;
      if (holdMs) {
        await h.until(t + holdMs);
        liftedB = await liftedGhost(page, titleB);
        if (liftedB) lag = Math.max(lag, await liftLag(page));
        t = Math.max(t + holdMs, h.now());
      }
      t = await stroke(h, fromB, toB, t, 16);
      // B held over its target: A has landed by now – its place while B is lifted is its end place
      const atLift = await boxOf(page.locator(cardSel(a)));
      await h.up(toB, Math.max(t + 16, h.now()));
      await settled(page, [cardSel(a), cardSel(b)]);
      const end = await boxOf(page.locator(cardSel(a)));
      drift = Math.max(drift, Math.abs(end.x - atLift.x), Math.abs(end.y - atLift.y));
      const colB = await columnOf(page, b, centres);
      const ok = liftedB && colB === wantB;
      if (ok) lifted++;
      runs.push(`${run + 1}: B ${ok ? 'gehoben' : `nicht gehoben (Spalte ${colB}${liftedB ? '' : ', kein Geist binnen 4 s'})`}, A Spalte ${await columnOf(page, a, centres)}`);
    } finally {
      await h.detach();
    }
  }
  return { lifted, drift, lag, runs };
}

// ------------------------------------------------------------------------------------------------------------ ZH1-E1: listeners

test.describe('Ziehen am Touch: kein blockierender Hörer am Dokument (ZH1-E1)', { tag: ['@desktop', '@ipad', '@mobile', '@board', '@handy', '@kalender'] }, () => {
  test('document und window: kein blockierender touchmove- und touchstart-Hörer in Board bzw. Handy, Kalender und Pinnwand; am Kalenderkörper keiner', async ({ page }) => {
    const views = test.info().project.name === 'mobile' ? ['/', '/calendar'] : ['/', '/calendar', '/pinnwand'];
    const seen: { view: string; doc: Blocking; win: Blocking; body?: Blocking }[] = [];
    for (const view of views) {
      if (view === '/pinnwand') {
        // the pinboard shows no „KW“ for waitReady: ready once its cards are there
        await page.goto(view);
        await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThan(0);
      } else await gotoReady(page, view);
      const cdp = await page.context().newCDPSession(page);
      try {
        const doc = await blockingAt(cdp, 'document');
        const win = await blockingAt(cdp, 'window');
        // every element in the page with a blocking one (cards, grips, bands, create layers): counted, not judged
        const all = await blockingAt(cdp, 'document', -1);
        let body: Blocking | undefined;
        if (view === '/calendar') {
          await expect(page.locator(`${SCENE} [data-calpage="current"]`).first()).toBeAttached();
          body = await blockingAt(cdp, CALENDAR_BODY);
        }
        seen.push({ view, doc, win, body });
        test.info().annotations.push({ type: 'Hörer', description: `${view}: document ${JSON.stringify(doc)}, window ${JSON.stringify(win)}, im Dokument ${JSON.stringify(all)}${body ? `, Kalenderkörper ${JSON.stringify(body)}` : ''}` });
      } finally {
        await cdp.detach();
      }
    }
    for (const { view, doc, win, body } of seen) {
      expect(doc.touchmove, `${view}: touchmove on the document`).toBe(0);
      expect(win.touchmove, `${view}: touchmove on the window`).toBe(0);
      expect(doc.touchstart, `${view}: touchstart on the document`).toBe(0);
      expect(win.touchstart, `${view}: touchstart on the window`).toBe(0);
      if (body) expect(body.touchmove + body.touchstart, `${view}: on the calendar body`).toBe(0);
    }
  });
});

// ------------------------------------------------------------------------------------------------------------ iPad

test.describe('Ziehen am Touch: iPad (Halten 250 ms am Kasterl)', { tag: ['@ipad', '@board'] }, () => {
  test('Wischen auf einem Kasterl ohne Halten scrollt das Board (Weg ≥ 80 % der Fingerbewegung)', async ({ page }) => {
    await gotoReady(page, '/');
    const centres = await columnCentres(page);
    const card = (await placedCards(page, centres))[0];
    const from = bodyPoint(card);
    const top0 = await boardScrollTop(page);
    const h = await hand(page, 'touch');
    try {
      await h.down(from, 0);
      const t = await stroke(h, from, { x: from.x, y: from.y - 300 }, 0, 15);
      await h.up({ x: from.x, y: from.y - 300 }, t + 16);
    } finally {
      await h.detach();
    }
    await expect.poll(async () => (await boardScrollTop(page)) - top0, 'the board scrolled with the finger').toBeGreaterThanOrEqual(240);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('Halten am Kasterl und Ziehen hebt und landet in der Nachbarspalte; die Seite steht dabei (± 1 px)', async ({ page }) => {
    await gotoReady(page, '/');
    const centres = await columnCentres(page);
    const cards = await placedCards(page, centres);
    const card = cards.find((c) => c.col === 0)!;
    const from = bodyPoint(card);
    const to = targetIn(cards, 1, centres, from.y + 60, card.id);
    const top0 = await boardScrollTop(page);
    const h = await hand(page, 'touch');
    let during = 0;
    try {
      await h.down(from, 0);
      // a slanted path: its vertical part would scroll the board if nothing held the page
      const t = await stroke(h, from, to, BOARD_HOLD_MS, 20);
      during = await boardScrollTop(page);
      await h.up(to, t + 16);
    } finally {
      await h.detach();
    }
    expect(Math.abs(during - top0), 'the page stands while the card is dragged').toBeLessThanOrEqual(1);
    await settled(page, [cardSel(card.id)]);
    expect(await columnOf(page, card.id, centres), 'the card landed in the next column').toBe(1);
  });

  test('zweites Heben: Drop, nach 300 ms ein anderes Kasterl halten und ziehen – hebt in 10 von 10 Läufen, das erste liegt ± 1 px an seiner Endlage', async ({ page }) => {
    test.setTimeout(120_000);
    // r14-ks (E21, L-78): upright only three whole columns stand in view now (from 208 px each), the two pairs 0 ↔ 1 and 2 ↔ 3 need
    // four – a shared column moved B under the finger's planned point when A left it. Across (1180t) four stand in view.
    await page.setViewportSize({ width: 1180, height: 820 });
    await gotoReady(page, '/');
    const r = await secondLiftRuns(page, 'touch', BOARD_HOLD_MS);
    test.info().annotations.push({ type: 'Läufe', description: `${r.runs.join(' · ')} · Geist spätestens ${r.lag} ms nach dem Druck` });
    expect(r.lifted, r.runs.join('\n')).toBe(RUNS);
    expect(r.drift, 'the first card at its end place').toBeLessThanOrEqual(1);
    // R13-ZH1-B4: the spec holds until the ghost shows (at most 4 s) – how early B lifts is bounded here (measured 259–342 ms)
    expect(r.lag, 'counter-check: the lag was measured (never before the hold time)').toBeGreaterThanOrEqual(BOARD_HOLD);
    expect(r.lag, 'B lifts at most 500 ms after its hold time').toBeLessThanOrEqual(BOARD_HOLD + LIFT_LATE_MS);
  });
});

// ------------------------------------------------------------------------------------------------------------ desktop (mouse)

test.describe('Zweites Heben mit der Maus (ZH1-E2)', { tag: ['@desktop', '@board'] }, () => {
  test('Drop, nach 300 ms ein anderes Kasterl ziehen – hebt in 10 von 10 Läufen, das erste liegt ± 1 px an seiner Endlage', async ({ page }) => {
    test.setTimeout(120_000);
    await gotoReady(page, '/');
    const r = await secondLiftRuns(page, 'mouse', 0);
    test.info().annotations.push({ type: 'Läufe', description: r.runs.join(' · ') });
    expect(r.lifted, r.runs.join('\n')).toBe(RUNS);
    expect(r.drift, 'the first card at its end place').toBeLessThanOrEqual(1);
  });

  test('kein React-Render je Drag-Frame des zweiten Kasterls; sein Drop rendert das Board (Gegenfall)', async ({ page }) => {
    const names = ['Board', 'WeekRowImpl', 'CardImpl', 'DragLayer'];
    await installRenderCounter(page, names);
    await gotoReady(page, '/');
    const centres = await columnCentres(page);
    const cards = await placedCards(page, centres);
    const a = cards.find((c) => c.col === 0)!;
    const b = cards.find((c) => c.col === 2)!;
    const fromA = bodyPoint(a);
    const toA = targetIn(cards, 1, centres, fromA.y, a.id);
    const fromB = bodyPoint(b);
    const toB = targetIn(cards, 3, centres, fromB.y, b.id);
    const h = await hand(page, 'mouse');
    try {
      let t = 0;
      await h.down(fromA, t);
      t = await stroke(h, fromA, toA, t);
      await h.up(toA, (t += 16));
      t += SECOND_PRESS_MS;
      await h.down(fromB, t);
      const half = { x: (fromB.x + toB.x) / 2, y: (fromB.y + toB.y) / 2 };
      await stroke(h, fromB, half, t, 8);
      // B lifted: its ghost shows; the lift renders once (ghost, source row, placeholder) – count from here on
      await expect(page.locator('[data-dragghost]').filter({ visible: true })).toHaveCount(1);
      await page.waitForTimeout(400);
      expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThan(10);
      t = await stroke(h, half, toB, h.now(), 20);
      await page.waitForTimeout(200);
      const counts = await readRenderCount(page);
      expect(counts, `renders while dragging ${JSON.stringify(counts)}`).toEqual(Object.fromEntries([['commits', 0], ...names.map((n) => [n, 0])]));
      await h.up(toB, Math.max(t + 16, h.now()));
    } finally {
      await h.detach();
    }
    await expect.poll(async () => (await readRenderCount(page)).Board, 'the drop renders the board').toBeGreaterThan(0);
    await settled(page, [cardSel(b.id)]);
    expect(await columnOf(page, b.id, centres), 'B landed in the fourth column').toBe(3);
  });
});

// ------------------------------------------------------------------------------------------------------------ phone

const W41 = '2026-W41';

async function pageScrollTop(page: Page): Promise<number> {
  return page.locator(`[data-mpage="${W41}"]`).evaluate((root) => {
    const all = [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))] as HTMLElement[];
    const sc = all.find((n) => n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY));
    return sc ? sc.scrollTop : -1;
  });
}

/**
 * Phone cards on the active page, in view (clear of head and FAB), with their section (column name) and the point of their body a
 * finger holds (r14-ks: no grip – the left part of the card, away from the checkbox and the right week edge).
 */
async function phoneCards(page: Page): Promise<{ label: string; col: number; body: Point; y: number }[]> {
  return page.locator(`[data-mpage="${W41}"] [role="button"][aria-label]`).evaluateAll(
    (els, args) =>
      els
        .map((e) => {
          const r = e.getBoundingClientRect();
          const label = e.getAttribute('aria-label') ?? '';
          const col = args.cols.findIndex((c) => label.endsWith(`, ${c}`) || label.includes(`, ${c}, `));
          return { label, col, body: { x: r.left + 40, y: r.top + r.height / 2 }, y: r.top, ok: r.top > 160 && r.bottom < innerHeight - 140 && r.width > 0 && !label.endsWith('ausgeklappt') && !label.endsWith('eingeklappt') };
        })
        .filter((c) => c.ok && c.col >= 0)
        .map(({ ok: _ok, ...c }) => c),
    { cols: [...SEED_COLUMNS] },
  );
}

/** Title of a phone card (its label up to the first comma) – the cards carry no item id at the touch. */
const titleOf = (label: string) => label.split(',')[0];

/** Scrolls the active page so the second section's title stands at 450 px: the end of the first section above it, its cards below. */
async function secondSectionAt450(page: Page): Promise<void> {
  await page.locator(`[data-mpage="${W41}"] [role="button"][aria-label="${SEED_COLUMNS[1]}, ausgeklappt"]`).evaluate((el) => {
    let n = el.parentElement;
    while (n && !(n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
    if (n) n.scrollTop += el.getBoundingClientRect().top - 450;
  });
  await settled(page, []);
}

/** The pair of a run: the last card of the first section in view and the first of the second. */
async function phonePair(page: Page): Promise<{ a?: Awaited<ReturnType<typeof phoneCards>>[number]; b?: Awaited<ReturnType<typeof phoneCards>>[number] }> {
  const cards = await phoneCards(page);
  const firsts = cards.filter((c) => c.col === 0);
  const a = firsts.length ? firsts.reduce((p, c) => (c.y > p.y ? c : p)) : undefined;
  const b = cards.filter((c) => c.col === 1 && (!a || titleOf(c.label) !== titleOf(a.label))).sort((p, q) => p.y - q.y)[0];
  return { a, b };
}

// r14-ks (E22, Robin N236, ADR 0024; L-78): the phone card lifts by the hold on its body, as natively and on the iPad – before only
// its grip lifted (after 150 ms) and a hold on the body scrolled („Nicht jetzt“ in SCOPE until N235/N238)
test.describe('Ziehen am Touch: Handy (Halten am Körper hebt)', { tag: ['@mobile', '@handy'] }, () => {
  test('Wischen auf dem Kartenkörper scrollt (≥ 80 %), auch wenn es 100 ms nach dem Druck beginnt (vor der Haltezeit) – nichts hebt', async ({ page }) => {
    await gotoReady(page, '/');
    const card = (await phoneCards(page))[0];
    const top0 = await pageScrollTop(page);
    let h = await hand(page, 'touch');
    try {
      await h.down(card.body, 0);
      const t = await stroke(h, card.body, { x: card.body.x, y: card.body.y - 200 }, 0, 12);
      await h.up({ x: card.body.x, y: card.body.y - 200 }, t + 16);
    } finally {
      await h.detach();
    }
    await expect.poll(async () => (await pageScrollTop(page)) - top0, 'the page scrolled with the finger').toBeGreaterThanOrEqual(160);
    // pressed, then moved 100 ms later (before the hold time): nothing lifts (no ghost, nothing moved) – the page scrolls
    await settled(page, []);
    const again = (await phoneCards(page))[0];
    const top1 = await pageScrollTop(page);
    h = await hand(page, 'touch');
    try {
      await h.down(again.body, 0);
      const t = await stroke(h, again.body, { x: again.body.x, y: again.body.y - 150 }, 100, 12);
      await expect(page.locator('[data-dragghost]').filter({ visible: true })).toHaveCount(0);
      await h.up({ x: again.body.x, y: again.body.y - 150 }, Math.max(t + 16, h.now()));
    } finally {
      await h.detach();
    }
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(await pageScrollTop(page), 'a swipe before the hold time scrolls instead of lifting').toBeGreaterThan(top1 + 60);
  });

  test('Halten am Körper und Ziehen hebt und landet im nächsten Abschnitt; die Seite steht dabei (± 1 px)', async ({ page }) => {
    await gotoReady(page, '/');
    await secondSectionAt450(page);
    const { a: card, b: target } = await phonePair(page);
    expect(card && target, 'a card of each of the first two sections in view').toBeTruthy();
    const to = { x: 200, y: target!.body.y };
    const top0 = await pageScrollTop(page);
    const h = await hand(page, 'touch');
    let during = 0;
    try {
      await h.down(card!.body, 0);
      // the finger holds until the card has lifted (liftedGhost), then moves
      await h.until(BOARD_HOLD_MS);
      expect(await liftedGhost(page, titleOf(card!.label)), 'the card lifts').toBe(true);
      const t = await stroke(h, card!.body, to, h.now(), 20);
      during = await pageScrollTop(page);
      await h.up(to, t + 16);
    } finally {
      await h.detach();
    }
    expect(Math.abs(during - top0), 'the page stands while the card is dragged').toBeLessThanOrEqual(1);
    await expect(page.getByRole('alert')).toContainText('Umkategorisiert');
  });

  test('zweites Heben am Körper: Drop, nach 300 ms ein anderes Kasterl halten und ziehen – hebt in 10 von 10 Läufen, das erste liegt ± 1 px an seiner Endlage', async ({ page }) => {
    test.setTimeout(120_000);
    await gotoReady(page, '/');
    await recordPresses(page);
    const runs: string[] = [];
    let lifted = 0;
    // R13-ZH1-B3: A's place while B hangs over its target (A has landed) against its place at rest – as secondLiftRuns at the board
    let drift = 0;
    let lag = 0;
    for (let run = 0; run < RUNS; run++) {
      // A from the end of the first section into the second, B from the second into the first (measured afresh in every run)
      await secondSectionAt450(page);
      const { a, b } = await phonePair(page);
      expect(a && b, `run ${run + 1}: a card of each of the first two sections in view`).toBeTruthy();
      const toA = { x: 200, y: b!.body.y };
      // a card higher than A stood: the first section closes up by A's height when A leaves it
      const toB = { x: 200, y: a!.body.y - 70 };
      const titleB = titleOf(b!.label);
      const titleA = titleOf(a!.label);
      const h = await hand(page, 'touch');
      let liftedB = false;
      let aHeld: Awaited<ReturnType<typeof phoneCards>>[number] | undefined;
      try {
        let t = 0;
        await h.down(a!.body, t);
        // the finger holds (at least the hold time) until the card has lifted (liftedGhost)
        await h.until(BOARD_HOLD_MS);
        expect(await liftedGhost(page, titleOf(a!.label)), `run ${run + 1}: A lifts`).toBe(true);
        t = await stroke(h, a!.body, toA, h.now(), 12);
        await h.up(toA, (t += 16));
        t += SECOND_PRESS_MS;
        // B's body as it stands just before the press (A's drop moved it down by A's place)
        await h.until(t - 30);
        const nowB = (await phoneCards(page)).find((c) => titleOf(c.label) === titleB);
        const bodyB = nowB ? nowB.body : b!.body;
        t = Math.max(t, h.now());
        await h.down(bodyB, t);
        await h.until(t + BOARD_HOLD_MS);
        liftedB = await liftedGhost(page, titleB);
        if (liftedB) lag = Math.max(lag, await liftLag(page));
        t = await stroke(h, bodyB, toB, Math.max(t + BOARD_HOLD_MS, h.now()), 16);
        aHeld = (await phoneCards(page)).find((c) => titleOf(c.label) === titleA);
        await h.up(toB, Math.max(t + 16, h.now()));
      } finally {
        await h.detach();
      }
      await settled(page, []);
      const after = (await phoneCards(page)).find((c) => titleOf(c.label) === titleB);
      const aEnd = (await phoneCards(page)).find((c) => titleOf(c.label) === titleA);
      expect(aHeld && aEnd, `run ${run + 1}: A in view while B hangs and at rest`).toBeTruthy();
      drift = Math.max(drift, Math.abs(aEnd!.y - aHeld!.y), Math.abs(aEnd!.body.x - aHeld!.body.x));
      const ok = liftedB && !!after && after.col === 0;
      if (ok) lifted++;
      runs.push(`${run + 1}: B ${ok ? 'gehoben' : `nicht gehoben${liftedB ? '' : ' (kein Geist binnen 4 s)'}`}`);
    }
    test.info().annotations.push({ type: 'Läufe', description: `${runs.join(' · ')} · Geist spätestens ${lag} ms nach dem Druck` });
    expect(lifted, runs.join('\n')).toBe(RUNS);
    expect(drift, 'the first card at its end place').toBeLessThanOrEqual(1);
    // R13-ZH1-B4: how early B lifts, bounded (the spec holds until the ghost shows, at most 4 s)
    expect(lag, 'counter-check: the lag was measured (never before the hold time)').toBeGreaterThanOrEqual(BOARD_HOLD);
    expect(lag, 'B lifts at most 500 ms after its hold time').toBeLessThanOrEqual(BOARD_HOLD + LIFT_LATE_MS);
  });
});
