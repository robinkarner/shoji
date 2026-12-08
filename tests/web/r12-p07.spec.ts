// r12s/p07 (Robin N038 points 5 and 7, N042): "Erledigte ausblenden" must not move the week view (reading anchor: the week at
// the top – or a selected card in view – stays on the same screen spot, every frame, and rows stay flush while they settle);
// the toggle has its own symbol, always text and names how many it hides (E-07 default A). The past weeks keep the lane
// structure of the current and future ones and differ only by a quiet, lighter tone (contrast 1.10–1.20:1 to the present),
// closed by one hairline above the current week.
// Prüfung 1 (Nachbesserung): no card lies on another in any frame, both ways (P07-B1); shortened, the active toggle names the
// number (P07-B2); the width cases wait for the bar of the new width (P07-B3); a toggle moves nothing in the bar (P07-B4); a
// single change below the top edge moves nothing above it (P07-B7).
// r12s/p07n (Prüfung 2, P07-B2/B9/B10/B11): showing the done items again, the open cards glide out of the way and the done ones
// fade in once their place is free – no visible card lies on another or on a „+ Element“ strip in any frame, no open card jumps
// (more than 20 % of its way in one frame – the measure the Leitung set after Prüfung 1, P07N-B1, Auftrag „Nacharbeit Paket 7“
// Anf. 7; the old „> 24 px“ cannot hold for ways up to 600 px within 400 ms), all back within 400 ms of the first move (P07N-B2:
// from the first frame that moves; the time from the click is noted in the Nachweis); hiding glides in the
// start position too; a single card back by „Rückgängig“ (check-off with the filter on, Entf, delete by drag) follows the same
// rule; a fresh card („+ Element“) shows at once; the active toggle names the number at every width (✓ n in the tightest step).
// r13-u13 (U13, U-E15; Robin N074 Frage 18 „Menü „Ansicht““): the toggle left the bar for the menu „Ansicht ▾“ – the switch
// „Erledigte anzeigen“ there (with the number, on = shown). The board's anchors and glides below are unchanged; the toggle's own
// cases (symbol, text, number, nothing moves) are rewritten for the menu row and the menu's button.

import type { Page } from '@playwright/test';

import { boxOf, expect, gotoReady, isTimingRun, onScreen, test, TIMING_TWINS } from './fixtures';

const bar = (page: Page) => page.getByRole('toolbar', { name: 'Kopfzeile' });
const SCENE = '[data-tabscene="active"]';
/** r13-u13: the menu „Ansicht ▾“ and in it the switch „Erledigte anzeigen“ (aria-checked = shown; the menu stays open). */
const viewMenuButton = (page: Page) => page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' }).getByRole('button', { name: /^Ansicht(?! wechseln)/ });
const viewMenu = (page: Page) => page.getByRole('menu', { name: 'Ansicht' });
const doneToggle = (page: Page) => viewMenu(page).getByRole('menuitemcheckbox', { name: /^Erledigte anzeigen/ });
const touchProject = () => !!test.info().project.use.hasTouch;

async function openViewMenu(page: Page): Promise<void> {
  if ((await viewMenu(page).count()) > 0) return;
  if (touchProject()) await viewMenuButton(page).tap();
  else await viewMenuButton(page).click();
  await expect(doneToggle(page)).toBeVisible();
}

async function closeViewMenu(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(viewMenu(page)).toHaveCount(0);
}

/** Press the switch in the open menu (a tap at the touch). */
const pressDone = (page: Page) => (touchProject() ? doneToggle(page).tap() : doneToggle(page).click());

/** Hide (true) or show the done items through the menu; the menu is closed again. */
async function setDoneHidden(page: Page, hidden: boolean): Promise<void> {
  await openViewMenu(page);
  if ((await doneToggle(page).getAttribute('aria-checked')) === String(hidden)) await pressDone(page);
  await expect(doneToggle(page)).toHaveAttribute('aria-checked', String(!hidden));
  await closeViewMenu(page);
}
const row = (page: Page, week: string) => page.locator(`${SCENE} [data-boardweek="${week}"]`);
const PAST = '2026-W40';
const CURRENT = '2026-W41';
const FUTURE = '2026-W42';
/** The „+ Element“ strip lies 8 px above the row's foot and is 26 px high (cellColumns: CELL_PADDING, ADD_FIELD_H). */
const ADD_STRIP_ABOVE_FOOT = 8 + 26;
/** A card is visible from this effective opacity on (a returning card waits at 0 for its place). */
const VISIBLE = 0.05;
/** recordFrames `settle`: the longest it records on after its window until every returned card is back (FS6-KOPFZEILE-B7). */
const SETTLE_MAX_MS = 4000;

/** One card in one frame: screen rectangle, effective opacity (product of its ancestors'), row and cell. */
interface CardShot {
  id: string;
  done: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  op: number;
  week: string;
  /** Left edge of its cell (cards of one cell share it; sub-columns lie within). */
  cell: number;
  rowBottom: number;
  /** Within the scroll area (top to bottom). */
  inView: boolean;
}

interface Frame {
  /** rAF timestamp, ms from the start of the recording. */
  t: number;
  scrollTop: number;
  /** Screen top of the KW labels in the scroll area, by label. */
  kw: Record<string, number>;
  /** Screen rectangles of the mounted week rows, in board order. */
  rows: { week: string; top: number; bottom: number }[];
  /** The scroll area's top and bottom on screen. */
  area: { top: number; bottom: number };
  /** Screen top of the tracked element (a selected card), if any. */
  mark?: number;
  /** Screen tops of further tracked elements, by name (missing = not mounted). */
  marks: Record<string, number>;
  /** Every mounted card. */
  cards: CardShot[];
}

interface Recording {
  frames: Frame[];
  /** Cards mounted before the action (the others came back with it). */
  before: Set<string>;
}

/**
 * Records scrollTop, the screen tops of all mounted KW labels, the rows' rectangles, every mounted card (rectangle, effective
 * opacity, cell) and (optionally) tracked elements in every animation frame while `action` runs and `ms` after (`settle`: on until
 * every card that came back is at full strength, FS6-KOPFZEILE-B7). Read once every
 * callback of the frame has run, still in that frame (Sammel-Nachbesserung Los B): Reanimated's own frame callback may run before
 * or after the recorder's, and a read in between saw its springs a frame stale and in the next frame two steps at once – measured
 * as 27–33 % of a way in one frame where the spring covers ≈ 15 %. A task queued from the frame (setTimeout) could slip past the
 * next frame under load and did the same; a ResizeObserver reports after all frame callbacks and the layout, before the paint.
 */
async function recordFrames(page: Page, action: () => Promise<void>, opts: { ms?: number; settle?: boolean; markSelector?: string; markSelectors?: Record<string, string> } = {}): Promise<Recording> {
  const before = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-tabscene="active"] [data-itemid][data-inline="1"]')].map((el) => el.dataset.itemid!));
  await page.evaluate(({ markSelector, markSelectors }) => {
    const w = window as unknown as { __p07: { frames: Frame[]; on: boolean; t0: number } };
    const scene = document.querySelector('[data-tabscene="active"]')!;
    // the board's scroll area – the one holding the week rows (with the details open, their own scroll area comes first)
    const scroll = [...scene.querySelectorAll<HTMLElement>('div')].find((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 10 && !!e.querySelector('[data-boardweek]'))!;
    const r1 = (n: number) => Math.round(n * 10) / 10;
    w.__p07 = { frames: [], on: true, t0: performance.now() };
    const tick = (ts: number) => {
      if (!w.__p07.on) return;
      const area = scroll.getBoundingClientRect();
      const kw: Record<string, number> = {};
      for (const el of scroll.querySelectorAll<HTMLElement>('div')) {
        if (el.childElementCount === 0 && /^KW \d+$/.test(el.textContent ?? '')) kw[el.textContent!] = r1(el.getBoundingClientRect().top);
      }
      const rows = [...scroll.querySelectorAll<HTMLElement>('[data-boardweek]')]
        .map((el) => ({ week: el.dataset.boardweek!, r: el.getBoundingClientRect() }))
        .sort((a, b) => (a.week < b.week ? -1 : 1))
        .map(({ week, r }) => ({ week, top: r1(r.top), bottom: r1(r.bottom) }));
      const mark = markSelector ? scene.querySelector<HTMLElement>(markSelector)?.getBoundingClientRect().top : undefined;
      const marks: Record<string, number> = {};
      for (const [name, sel] of Object.entries(markSelectors)) {
        const el = scene.querySelector<HTMLElement>(sel);
        if (el) marks[name] = r1(el.getBoundingClientRect().top);
      }
      const cards: CardShot[] = [];
      for (const card of scroll.querySelectorAll<HTMLElement>('[data-itemid][data-inline="1"]')) {
        const rowEl = card.closest<HTMLElement>('[data-boardweek]');
        if (!rowEl) continue;
        const r = card.getBoundingClientRect();
        if (r.height < 4) continue;
        let op = 1;
        for (let a: HTMLElement | null = card; a && a !== scroll; a = a.parentElement) op *= Number(getComputedStyle(a).opacity);
        const cell = [...rowEl.querySelectorAll<HTMLElement>('[data-boardcell]')].find((c) => {
          const b = c.getBoundingClientRect();
          return r.left >= b.left - 1 && r.right <= b.right + 1;
        });
        cards.push({
          id: card.dataset.itemid!,
          done: /erledigt/.test(card.getAttribute('aria-label') ?? ''),
          x: r1(r.left),
          y: r1(r.top),
          w: r1(r.width),
          h: r1(r.height),
          op: Math.round(op * 1000) / 1000,
          week: rowEl.dataset.boardweek!,
          cell: Math.round((cell ?? card).getBoundingClientRect().left),
          rowBottom: r1(rowEl.getBoundingClientRect().bottom),
          inView: r.bottom > area.top && r.top < area.bottom,
        });
      }
      w.__p07.frames.push({ t: Math.round(ts - w.__p07.t0), scrollTop: r1(scroll.scrollTop), kw, rows, area: { top: r1(area.top), bottom: r1(area.bottom) }, mark: mark === undefined ? undefined : r1(mark), marks, cards });
      requestAnimationFrame(frame);
    };
    // the read after every callback of this frame, in the same frame (see above): a hidden probe changes its width in the frame
    // callback, and its ResizeObserver reports after all frame callbacks and the layout, before the paint – timed by the frame
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;left:0;top:0;height:1px;width:1px;visibility:hidden;pointer-events:none';
    document.body.appendChild(probe);
    let frameTs = 0;
    const observer = new ResizeObserver(() => {
      if (!w.__p07.on) {
        observer.disconnect();
        probe.remove();
        return;
      }
      // the observer's first report comes with observe(), before any frame
      if (frameTs > 0) tick(frameTs);
    });
    observer.observe(probe);
    const frame = (ts: number) => {
      frameTs = ts;
      probe.style.width = probe.style.width === '1px' ? '2px' : '1px';
    };
    requestAnimationFrame(frame);
  }, { markSelector: opts.markSelector, markSelectors: opts.markSelectors ?? {} });
  await action();
  await page.waitForTimeout(opts.ms ?? 900);
  if (opts.settle) {
    // FS6-KOPFZEILE-B7: under load (6 parallel runs) the fade can end after the fixed window – keep recording until every card
    // that came back is at full strength in the latest frame (at most SETTLE_MAX_MS more). The time limit stays in the @timing
    // twin (expectReturnedWithin400 measures it from the frames); a card that never comes back still fails here.
    await page
      .waitForFunction(
        (mountedBefore) => {
          const frames = (window as unknown as { __p07: { frames: Frame[] } }).__p07.frames;
          const last = frames[frames.length - 1];
          return !!last && last.cards.some((c) => !mountedBefore.includes(c.id)) && last.cards.every((c) => mountedBefore.includes(c.id) || c.op >= 0.99);
        },
        before,
        { timeout: SETTLE_MAX_MS },
      )
      .catch(() => undefined);
  }
  const frames = await page.evaluate(() => {
    const w = window as unknown as { __p07: { frames: Frame[]; on: boolean } };
    w.__p07.on = false;
    return w.__p07.frames;
  });
  return { frames, before: new Set(before) };
}

async function wheel(page: Page, dy: number): Promise<void> {
  const v = page.viewportSize()!;
  await page.mouse.move(v.width / 2, Math.min(v.height - 60, 500));
  await page.mouse.wheel(0, dy);
  await page.waitForTimeout(700);
}

/** Largest screen offset against the first frame, over all frames that show the value. */
function drift(values: (number | undefined)[]): { first: number; last: number; max: number; frames: number } {
  const ys = values.filter((y): y is number => y !== undefined);
  expect(ys.length, 'the anchor is on screen').toBeGreaterThan(10);
  return { first: ys[0], last: ys[ys.length - 1], max: Math.max(...ys.map((y) => Math.abs(y - ys[0]))), frames: ys.length };
}

/**
 * Consecutive mounted rows meet without gap or overlap in every frame (the height springs with the top) – where the meeting is on
 * screen (in the scroll area). Off screen the windowing's spare row (one beyond the visible ones, visibleRows) mounts at its place
 * while its neighbour still springs in screen space; that meeting lies outside the view by construction. Since r12fs/fs2 (Robin
 * N056 point 12) the board has rows up to KW 1 above the current week, so such a spare row exists above the view too.
 */
function expectFlush(frames: Frame[], label: string): void {
  let worst = 0;
  for (const f of frames) {
    for (let i = 1; i < f.rows.length; i++) {
      const [a, b] = [f.rows[i - 1], f.rows[i]];
      // only neighbouring weeks (the windowing may leave a hole after a jump)
      if (Number(b.week.slice(6)) - Number(a.week.slice(6)) !== 1) continue;
      // the meeting (a's bottom, b's top and what lies between) wholly above or below the scroll area: not on screen
      if (Math.max(a.bottom, b.top) <= f.area.top || Math.min(a.bottom, b.top) >= f.area.bottom) continue;
      worst = Math.max(worst, Math.abs(b.top - a.bottom));
    }
  }
  expect(worst, `${label}: largest gap or overlap between neighbouring rows`).toBeLessThanOrEqual(1);
}

/**
 * Nothing visible lies on anything else in any frame (Prüfung 1, P07-B1; r12s/p07n, P07-B9/B11): two visible cards of one cell
 * do not overlap, and no visible card reaches onto the „+ Element“ strip at its row's foot. A card that came back and still
 * waits for its place is invisible (opacity 0) and does not count – it fades in only once nothing lies there any more.
 */
function expectNoCardOverlap(frames: Frame[], label: string): void {
  let overlap = 0;
  let where = '–';
  let ontoStrip = -Infinity;
  let stripWhere = '–';
  for (const f of frames) {
    const cells: Record<string, CardShot[]> = {};
    for (const c of f.cards) {
      if (c.op < VISIBLE || !c.inView) continue;
      (cells[`${c.week}@${c.cell}`] ??= []).push(c);
      const onto = c.y + c.h - (c.rowBottom - ADD_STRIP_ABOVE_FOOT);
      if (onto > ontoStrip) {
        ontoStrip = onto;
        stripWhere = `${c.id} at ${f.t} ms`;
      }
    }
    for (const [key, list] of Object.entries(cells)) {
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const [a, b] = [list[i], list[j]];
          const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
          const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
          if (ox > 1 && oy > overlap) {
            overlap = oy;
            where = `${key} ${a.id}/${b.id} at ${f.t} ms (opacity ${a.op}/${b.op})`;
          }
        }
      }
    }
  }
  expect(overlap, `${label}: visible cards on top of each other (${where})`).toBeLessThanOrEqual(1);
  expect(ontoStrip, `${label}: a visible card on the „+ Element“ strip (${stripWhere})`).toBeLessThanOrEqual(1);
}

/**
 * No open card jumps (r12s/p07n, P07-B10/B11; measure of the Leitung after Prüfung 1, P07N-B1): a jump is a frame in which a card
 * in view covers more than 20 % of its whole way – a glide with the reflow spring covers at most ≈ 15 % of its way per frame, a
 * snap all of it. Steps under 2 px are below any jump (rounding of a few-pixel way). Steps are taken per 16.7 ms (a missed frame
 * halves nothing that moved smoothly). A card that changes its week row is mounted anew there, not moved (P07N-B3: it stands
 * invisible until its place is free – expectMountedInvisible checks that); the step between the two rows is no jump and no way.
 * Returns the largest step and the largest share of its way for the record.
 */
function expectNoJump(frames: Frame[], label: string): { maxStep: number; maxShare: number; card: string } {
  const tracks: Record<string, { t: number; x: number; y: number; inView: boolean; done: boolean; week: string; i: number }[]> = {};
  frames.forEach((f, i) => {
    for (const c of f.cards) (tracks[c.id] ??= []).push({ t: f.t, x: c.x, y: c.y, inView: c.inView, done: c.done, week: c.week, i });
  });
  let maxStep = 0;
  let maxShare = 0;
  let card = '–';
  let jump = '';
  for (const [id, tr] of Object.entries(tracks)) {
    if (tr[0].done) continue;
    let way = 0;
    for (let k = 1; k < tr.length; k++) if (tr[k].i === tr[k - 1].i + 1 && tr[k].week === tr[k - 1].week) way += Math.hypot(tr[k].x - tr[k - 1].x, tr[k].y - tr[k - 1].y);
    for (let k = 1; k < tr.length; k++) {
      const [a, b] = [tr[k - 1], tr[k]];
      if (b.i !== a.i + 1 || a.week !== b.week || (!a.inView && !b.inView)) continue;
      const step = (Math.hypot(b.x - a.x, b.y - a.y) * (1000 / 60)) / Math.max(1000 / 60, b.t - a.t);
      if (step > maxStep) {
        maxStep = step;
        card = `${id} ${Math.round(step)} of ${Math.round(way)} px at ${b.t} ms`;
      }
      if (step > 2 && way > 0) maxShare = Math.max(maxShare, step / way);
      if (step > 2 && step > way * 0.2 && !jump) jump = `${id}: ${Math.round(step)} of ${Math.round(way)} px at ${b.t} ms`;
    }
  }
  expect(jump, `${label}: an open card jumped`).toBe('');
  return { maxStep: Math.round(maxStep * 10) / 10, maxShare: Math.round(maxShare * 1000) / 1000, card };
}

/**
 * The cards that came back (not mounted before the action) start invisible and are all at full strength within 400 ms of the
 * first move on screen (P07-B11: glide, then fade, „insgesamt ≤ 400 ms“; one frame of rounding). Returns how many came back
 * and the time.
 */
function expectReturnedWithin400(rec: Recording, label: string, minBack = 1): { back: number; ms: number } {
  const { frames, before } = rec;
  const firstSeen: Record<string, CardShot> = {};
  let moved = Infinity;
  for (let i = 0; i < frames.length; i++) {
    for (const c of frames[i].cards) {
      if (!before.has(c.id) && !firstSeen[c.id]) firstSeen[c.id] = c;
      if (i > 0 && moved === Infinity && before.has(c.id)) {
        const p = frames[i - 1].cards.find((q) => q.id === c.id);
        if (p && Math.hypot(c.x - p.x, c.y - p.y) > 0.5) moved = frames[i].t;
      }
    }
  }
  const ids = Object.keys(firstSeen);
  expect(ids.length, `${label}: cards came back`).toBeGreaterThanOrEqual(minBack);
  // mounted invisible – except those mounted later by the windowing (rows that come into the window while the fade runs)
  const atMount = frames.findIndex((f) => f.cards.some((c) => !before.has(c.id)));
  for (const c of frames[atMount].cards) if (!before.has(c.id) && c.inView) expect(c.op, `${label}: ${c.id} invisible when it comes back`).toBeLessThan(VISIBLE);
  const start = Math.min(moved, ...frames.filter((f) => f.cards.some((c) => !before.has(c.id) && c.op >= 0.01)).map((f) => f.t).slice(0, 1));
  const full = frames.find((f) => f.t >= start && ids.every((id) => (f.cards.find((c) => c.id === id)?.op ?? 1) >= 0.99));
  expect(full, `${label}: all back at full strength`).toBeDefined();
  const ms = full!.t - start;
  // wall time of the frames: only in the @timing twin (r12c2/p15-tempo, Anf. 8)
  if (isTimingRun()) expect(ms, `${label}: from the first move to all back`).toBeLessThanOrEqual(400 + 17);
  return { back: ids.length, ms };
}

/**
 * Done items of the seed in the board's weeks (no column hidden) – read from the app's IndexedDB. The board's first row is 2025-W41
 * at the fixture clock (KW 41) since r14-gf15 (Auftrag GF15 requirement 4: 52 weeks back; r12fs/fs2: 2026-W01; before: KW 39).
 */
async function doneOnBoard(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('boardy');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction('items').objectStore('items').getAll();
          all.onsuccess = () => {
            resolve((all.result as { week: string; doneAt?: number }[]).filter((i) => i.doneAt && i.week >= '2025-W41').length);
            open.result.close();
          };
          all.onerror = () => reject(all.error);
        };
      }),
  );
}

test.describe('r12s/p07 "Erledigte ausblenden" keeps the week view in place', { tag: ['@board'] }, () => {
  const scenarios = [
    { name: 'start (current week at the top, nothing touched)', setup: async () => {}, tags: ['@desktop'] },
    // also at the touch (P07N-B7): iPad portrait has other row heights and the larger room above „+ Element“ (CELL_FOOTER_ADD_TOUCH)
    { name: 'past weeks in view above the current one (after the wheel)', setup: async (page: Page) => wheel(page, -400), tags: ['@desktop', '@tablet', '@ipad'] },
  ];
  for (const s of scenarios) {
    for (const twin of TIMING_TWINS) test(twin.title(`${s.name}: the current week stays on its screen spot in every frame, both ways; rows flush; nothing jumps or lies on anything; the done ones back within 400 ms`), twin.details({ tag: s.tags }), async ({ page }) => {
      await gotoReady(page, '/');
      await s.setup(page);
      // r13-u13: the switch acts in the open menu (its scrim lies over the board, the board's frames are recorded below it)
      await openViewMenu(page);
      for (const dir of ['on', 'off'] as const) {
        const rec = await recordFrames(page, () => pressDone(page), { settle: dir === 'off' });
        const d = drift(rec.frames.map((f) => f.kw['KW 41']));
        expect(d.max, `${dir}: KW 41 moved on screen (${d.first} → ${d.last})`).toBeLessThanOrEqual(1);
        expectFlush(rec.frames, dir);
        expectNoCardOverlap(rec.frames, dir);
        // r12s/p07n, P07-B10/B11: both ways glide – also in the start position, also when the done ones come back
        expectNoJump(rec.frames, dir);
        if (dir === 'off') expectReturnedWithin400(rec, dir, 5);
        await expect(doneToggle(page)).toHaveAttribute('aria-checked', dir === 'on' ? 'false' : 'true');
      }
      await closeViewMenu(page);
    });
  }

  for (const twin of TIMING_TWINS) test(twin.title('current week out of view: the week at the top edge keeps its fraction in every frame (reading anchor), rows flush; no jump, no overlap'), twin.details({ tag: '@desktop' }), async ({ page }) => {
    await gotoReady(page, '/');
    await wheel(page, 2600);
    // the top edge the reader sees: below the column heads. Since r12s/p11 (web) the heads are a sticky strip at the top INSIDE
    // the scroll area, so the scroll area's own top lies under them – a point there is hidden, and it moved with the height of
    // its week (r12c/p15-test, UI-6: 6.7 px at the area's top for a week going from 898 to 778 px, 0.3 px at the heads' foot,
    // where the board anchors). Measured where the rows come out from under the heads.
    const edge = await page.evaluate(() => {
      const scene = document.querySelector('[data-tabscene="active"]')!;
      const scroll = [...scene.querySelectorAll<HTMLElement>('div')].find((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 10)!;
      const heads = [...scroll.querySelectorAll<HTMLElement>(':scope > div > div')].find((e) => getComputedStyle(e).position === 'sticky' && getComputedStyle(e).top === '0px' && !!e.querySelector('[aria-label^="Spalte "]'));
      return heads ? heads.getBoundingClientRect().bottom : null;
    });
    expect(edge, 'the sticky strip of the column heads in the scroll area').not.toBeNull();
    const areaTop = edge!;
    await openViewMenu(page);
    for (const dir of ['on', 'off'] as const) {
      const rec = await recordFrames(page, () => pressDone(page));
      const frames = rec.frames;
      const at = frames[0].rows.find((r) => r.top <= areaTop && r.bottom > areaTop);
      expect(at, 'a week at the top edge').toBeDefined();
      expect(at!.week, 'the current week is out of view').not.toBe(CURRENT);
      const frac0 = (areaTop - at!.top) / (at!.bottom - at!.top);
      let worst = 0;
      for (const f of frames) {
        const r = f.rows.find((q) => q.week === at!.week);
        if (!r) continue;
        const h = r.bottom - r.top;
        worst = Math.max(worst, Math.abs((areaTop - r.top) / h - frac0) * h);
      }
      expect(worst, `${dir}: the point at the top edge of ${at!.week} moved by`).toBeLessThanOrEqual(1.5);
      expectFlush(frames, dir);
      expectNoCardOverlap(frames, dir);
      expectNoJump(frames, dir);
      if (dir === 'off') expectReturnedWithin400(rec, dir, 3);
    }
  });

  test('a selected card in view is the anchor: it keeps its screen spot while the done ones above it go and come back', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/');
    await wheel(page, 120);
    // an open card in the lower half of the view, so the done ones above it change the layout around it
    const id = await page.evaluate(() => {
      const cards = [...document.querySelectorAll<HTMLElement>('[data-tabscene="active"] [data-itemid][data-inline="1"]')]
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ el, r }) => r.top > 420 && r.bottom < innerHeight - 60 && !/erledigt/.test(el.getAttribute('aria-label') ?? ''));
      return cards[0]?.el.getAttribute('data-itemid') ?? null;
    });
    expect(id, 'an open card in the lower half').not.toBeNull();
    const card = page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`);
    const c = await boxOf(card);
    await page.mouse.click(c.x + 12, c.y + c.height / 2);
    await expect(page).toHaveURL(new RegExp(`item=${id}`));
    await page.waitForTimeout(700);
    await openViewMenu(page);
    for (const dir of ['on', 'off'] as const) {
      const rec = await recordFrames(page, () => pressDone(page), { markSelector: `[data-itemid="${id}"][data-inline="1"]` });
      const d = drift(rec.frames.map((f) => f.mark));
      expect(d.max, `${dir}: the selected card moved on screen (${d.first} → ${d.last})`).toBeLessThanOrEqual(1);
      expectFlush(rec.frames, dir);
      expectNoCardOverlap(rec.frames, dir);
      expectNoJump(rec.frames, dir);
    }
  });
});

// r12fs/fs6 (Robin N056 point 3, V285): the toggle keeps its text in both states and shows the number of done items (E-07 A „zeigt
// die Zahl der Erledigten“). r13-u13 (U-E15): it is the switch „Erledigte anzeigen“ in the menu „Ansicht ▾“ – its own symbol (the
// round done check), its text and the number in the row in both states, aria-checked = shown; the bar shows the menu's dot while
// they are hidden. Überholt durch U13: „Erledigte ausblenden“ mit Zahl als Pille im Reiter (fs6) und seine Breiten-Fälle.
/** The number of done items at the row's right end (mono hint). */
const doneCount = (page: Page) => doneToggle(page).locator('[dir="auto"]').nth(1);

test.describe('r12s/p07 switch "Erledigte anzeigen" (menu „Ansicht“, r13-u13)', { tag: ['@desktop', '@board', '@kopfzeile'] }, () => {
  test('own symbol (the round done check), always text, the number of done items in both states; it follows a check-off', async ({ page }) => {
    await gotoReady(page, '/');
    await openViewMenu(page);
    const toggle = doneToggle(page);
    await expect(toggle).toContainText('Erledigte anzeigen');
    // CircleCheck has a circle; the column rows carry their colour square
    expect(await toggle.locator('svg circle').count(), 'own symbol: the round done check').toBeGreaterThanOrEqual(1);
    const n = await doneOnBoard(page);
    expect(n, 'the seed has done items on the board').toBeGreaterThan(1);
    await expect(doneCount(page)).toHaveText(String(n));
    await expect(toggle).toHaveAccessibleName(`Erledigte anzeigen, ${n} erledigte`);
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(toggle).toContainText('Erledigte anzeigen');
    await expect(doneCount(page)).toHaveText(String(n));
    await closeViewMenu(page);
    await expect(viewMenuButton(page)).toHaveAccessibleName('Ansicht – Erledigte ausgeblendet');
    // a card checked off while the filter is on leaves the board – the number follows
    const open = page.locator(`${SCENE} [role="checkbox"][aria-checked="false"]`);
    const box = await boxOf(await onScreen(open, { inset: { top: 130, bottom: 80 } }));
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await openViewMenu(page);
    await expect(doneCount(page)).toHaveText(String(n + 1));
    await doneToggle(page).click();
    await expect(doneToggle(page)).toHaveAttribute('aria-checked', 'true');
    await closeViewMenu(page);
    await expect(viewMenuButton(page)).toHaveAccessibleName('Ansicht');
  });

  test('toggling moves nothing in the bar at 1440–1024 px: same step, the menu’s button keeps its box, Bearbeiten its place (P07-B3, P07-B4)', async ({ page }) => {
    await gotoReady(page, '/');
    const labels = async () => (await bar(page).getByText('Wochenboard', { exact: true }).count()) > 0;
    // r13-gk3 (N193): the wordmark is drawn – the brand shows it as its second picture beside the mark
    const brand = async () => (await bar(page).getByRole('heading', { name: 'Shoji' }).locator('svg').count()) > 1;
    for (const width of [1440, 1280, 1180, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      // P07-B3: read only after the new width is drawn
      await expect
        .poll(async () => {
          const theme = await boxOf(bar(page).getByRole('button', { name: /Darstellung$/ }));
          return theme.x + theme.width <= width;
        }, { message: `${width} px: the bar of this width` })
        .toBe(true);
      // r13-gk3: Rückgängig instead of „Bearbeiten“ (a row of the menu now, SPEZ §3.3) – the tool beside the menu's button
      const state = async () => ({ box: await boxOf(viewMenuButton(page)), edit: await boxOf(bar(page).getByRole('button', { name: /^Rückgängig/ })), brand: await brand(), labels: await labels() });
      const before = await state();
      await setDoneHidden(page, true);
      const after = await state();
      expect(after.labels, `${width} px: toggling changes no fit step (view labels)`).toBe(before.labels);
      expect(after.brand, `${width} px: toggling changes no fit step (wordmark)`).toBe(before.brand);
      expect(Math.abs(after.box.x - before.box.x), `${width} px: left edge of „Ansicht“ (the tab's first item)`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(after.box.width - before.box.width), `${width} px: width of „Ansicht“ (its dot lies over the padding)`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(after.edit.x - before.edit.x), `${width} px: Rückgängig stays`).toBeLessThanOrEqual(0.5);
      await setDoneHidden(page, false);
      const back = await boxOf(viewMenuButton(page));
      expect(Math.abs(back.x - before.box.x), `${width} px: back at rest, same left edge`).toBeLessThanOrEqual(0.5);
    }
  });
});

test.describe('r12s/p07n switch on the iPad upright (project ipad: 820 × 1180, touch)', { tag: ['@ipad', '@board', '@kopfzeile'] }, () => {
  test('the menu’s button and the switch: 44 px, the switch keeps its text and number when off', { tag: '@smoke' }, async ({ page }) => {
    await gotoReady(page, '/');
    const n = await doneOnBoard(page);
    const button = await boxOf(viewMenuButton(page));
    expect(button.height, 'touch target').toBeGreaterThanOrEqual(44);
    expect(button.x + button.width, 'inside the window').toBeLessThanOrEqual(820);
    await openViewMenu(page);
    const toggle = doneToggle(page);
    await toggle.tap();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect(toggle).toContainText('Erledigte anzeigen');
    await expect(doneCount(page)).toHaveText(String(n));
    expect((await boxOf(toggle)).height, 'touch row').toBeGreaterThanOrEqual(44);
  });
});

test.describe('r12s/p07 reading anchor: a single change moves nothing above it (Prüfung 1, P07-B7)', { tag: ['@desktop', '@board'] }, () => {
  for (const twin of TIMING_TWINS) test(twin.title('filter on, a card checked off in a past week: the card above it stays in every frame, the one below closes up; „Rückgängig“ brings it back without overlap (P07-B9)'), twin.details(), async ({ page }) => {
    await gotoReady(page, '/');
    await setDoneHidden(page, true);
    await page.waitForTimeout(700);
    await wheel(page, -300);
    // KW 40, the tallest cell (it sets the row height): an open card with a card above and one below it, all in view
    const pick = await page.evaluate((week) => {
      const rowEl = document.querySelector(`[data-tabscene="active"] [data-boardweek="${week}"]`)!;
      const cells: Record<string, { id: string; r: DOMRect }[]> = {};
      for (const el of rowEl.querySelectorAll<HTMLElement>('[data-itemid][data-inline="1"]')) {
        const r = el.getBoundingClientRect();
        (cells[Math.round(r.left / 40)] ??= []).push({ id: el.dataset.itemid!, r });
      }
      const lists = Object.values(cells).sort((a, b) => Math.max(...b.map((c) => c.r.bottom)) - Math.max(...a.map((c) => c.r.bottom)));
      const cards = lists[0].sort((a, b) => a.r.top - b.r.top);
      for (let i = cards.length - 2; i >= 1; i--) {
        if (cards[i - 1].r.top > 115 && cards[i + 1].r.bottom < innerHeight - 20) return { above: cards[i - 1].id, target: cards[i].id, below: cards[i + 1].id, h: cards[i].r.height };
      }
      return null;
    }, PAST);
    expect(pick, 'a card with neighbours above and below in view').not.toBeNull();
    const sel = (id: string) => `[data-itemid="${id}"][data-inline="1"]`;
    const targetBox = await boxOf(page.locator(`${SCENE} ${sel(pick!.target)}`));
    const check = await boxOf(page.locator(`${SCENE} [data-checkfor="${pick!.target}"]`).first());
    const rec = await recordFrames(page, () => page.mouse.click(check.x + check.width / 2, check.y + check.height / 2), {
      markSelectors: { above: sel(pick!.above), below: sel(pick!.below) },
    });
    const frames = rec.frames;
    const above = drift(frames.map((f) => f.marks.above));
    expect(above.max, `the card above the change moved on screen (${above.first} → ${above.last})`).toBeLessThanOrEqual(1);
    const below = frames.map((f) => f.marks.below).filter((y): y is number => y !== undefined);
    expect(below[0] - below[below.length - 1], 'the card below closes up by the height of the one that left').toBeGreaterThanOrEqual(pick!.h - 1);
    await expect(page.locator(`${SCENE} ${sel(pick!.target)}`)).toHaveCount(0);
    expectFlush(frames, 'check off');
    expectNoCardOverlap(frames, 'check off');
    // r12s/p07n (P07-B9): „Rückgängig“ – the card comes back invisible, the one below makes room, then it fades in
    const back = await recordFrames(page, () => bar(page).getByRole('button', { name: 'Rückgängig' }).click());
    expectFlush(back.frames, 'undo');
    expectNoCardOverlap(back.frames, 'undo');
    expectNoJump(back.frames, 'undo');
    expect(expectReturnedWithin400(back, 'undo').back).toBe(1);
    const again = await boxOf(page.locator(`${SCENE} ${sel(pick!.target)}`));
    expect(Math.abs(again.y - targetBox.y) + Math.abs(again.x - targetBox.x), 'back at its place').toBeLessThanOrEqual(1);
  });
});

/** An open card in the current week with a card right below it in its cell, both in view (a neighbour that must make room). */
async function cardWithNeighbourBelow(page: Page): Promise<{ id: string; below: string; box: { x: number; y: number; w: number; h: number } }> {
  const pick = await page.evaluate((week) => {
    const rowEl = document.querySelector(`[data-tabscene="active"] [data-boardweek="${week}"]`)!;
    const cards = [...rowEl.querySelectorAll<HTMLElement>('[data-itemid][data-inline="1"]')].map((el) => ({ id: el.dataset.itemid!, r: el.getBoundingClientRect(), done: /erledigt/.test(el.getAttribute('aria-label') ?? '') }));
    for (const a of cards) {
      if (a.done || a.r.top < 170 || a.r.bottom > innerHeight - 140) continue;
      const b = cards.find((c) => c !== a && Math.abs(c.r.left - a.r.left) < 2 && c.r.top > a.r.bottom && c.r.top - a.r.bottom < 16 && c.r.bottom < innerHeight - 60);
      if (b) return { id: a.id, below: b.id, box: { x: a.r.left, y: a.r.top, w: a.r.width, h: a.r.height } };
    }
    return null;
  }, CURRENT);
  expect(pick, 'an open card with a neighbour right below it').not.toBeNull();
  return pick!;
}

test.describe('r12s/p07n a single card back: it fades in once its place is free (P07-B9)', { tag: ['@desktop', '@board'] }, () => {
  for (const twin of TIMING_TWINS) test(twin.title('Entf, then Strg+Z: the card comes back invisible, the one below makes room, then it fades in – no overlap, within 400 ms'), twin.details(), async ({ page }) => {
    await gotoReady(page, '/');
    const p = await cardWithNeighbourBelow(page);
    await page.mouse.click(p.box.x + 14, p.box.y + p.box.h / 2);
    await expect(page).toHaveURL(new RegExp(`item=${p.id}`));
    await page.waitForTimeout(500);
    // r12s/p10 (Robin N024): the click opened the title in the card – Esc ends that edit, then Entf acts on the card
    await page.keyboard.press('Escape');
    await page.keyboard.press('Delete');
    // r13-u4 (U-E9): Entf asks at the card or block, the second Entf confirms
    await expect(page.locator('[data-confirm="item"]')).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(page.locator(`${SCENE} [data-itemid="${p.id}"]`)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(700);
    const rec = await recordFrames(page, () => page.keyboard.press('Control+z'));
    expectFlush(rec.frames, 'undo');
    expectNoCardOverlap(rec.frames, 'undo');
    expectNoJump(rec.frames, 'undo');
    expect(expectReturnedWithin400(rec, 'undo').back).toBe(1);
    const again = await boxOf(page.locator(`${SCENE} [data-itemid="${p.id}"][data-inline="1"]`));
    expect(Math.abs(again.y - p.box.y) + Math.abs(again.x - p.box.x), 'back at its place').toBeLessThanOrEqual(1);
  });

  for (const twin of TIMING_TWINS) test(twin.title('deleted by dragging onto another cell’s „Löschen“ (r12s/p05), then „Rückgängig“ in the toast: same rule'), twin.details(), async ({ page }) => {
    await gotoReady(page, '/');
    const p = await cardWithNeighbourBelow(page);
    // the zone of another cell of the same row with room above it (not right under its cell's last card), in view
    const zone = await page.evaluate(({ week, x }) => {
      const rowEl = document.querySelector(`[data-tabscene="active"] [data-boardweek="${week}"]`)!;
      const cards = [...rowEl.querySelectorAll<HTMLElement>('[data-itemid][data-inline="1"]')].map((el) => el.getBoundingClientRect());
      const zones = [...rowEl.querySelectorAll<HTMLElement>('[data-deletezone]')].map((z) => z.getBoundingClientRect());
      const room = (z: DOMRect) => z.top - Math.max(0, ...cards.filter((c) => c.left >= z.left - 10 && c.right <= z.right + 10).map((c) => c.bottom));
      const others = zones.filter((z) => !(x >= z.left && x <= z.right) && z.bottom < innerHeight - 70 && z.top > 150).sort((a, b) => room(b) - room(a));
      const z = others[0];
      return z && room(z) > 40 ? { x: z.left + z.width / 2, y: z.top + z.height / 2 } : null;
    }, { week: CURRENT, x: p.box.x + p.box.w / 2 });
    expect(zone, 'another cell’s „Löschen“ with room above it, in view').not.toBeNull();
    const from = { x: p.box.x + p.box.w * 0.25, y: p.box.y + p.box.h / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 4; i++) {
      await page.mouse.move(from.x + 3 * i, from.y + i);
      await page.waitForTimeout(16);
    }
    for (let i = 1; i <= 30; i++) {
      await page.mouse.move(from.x + 12 + ((zone!.x - from.x - 12) * i) / 30, from.y + 4 + ((zone!.y - from.y - 4) * i) / 30);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(260);
    await page.mouse.up();
    const toast = page.getByRole('alert');
    await expect(toast).toContainText('Element gelöscht');
    await expect(page.locator(`${SCENE} [data-itemid="${p.id}"]`)).toHaveCount(0);
    await page.waitForTimeout(700);
    const rec = await recordFrames(page, () => toast.getByRole('button', { name: 'Rückgängig' }).click());
    expectFlush(rec.frames, 'undo');
    expectNoCardOverlap(rec.frames, 'undo');
    expectNoJump(rec.frames, 'undo');
    expect(expectReturnedWithin400(rec, 'undo').back).toBe(1);
  });

  // r14-ws (Robin N266, E36; L-78): before, the chosen card was the reading anchor here (P07-B7) – the board followed it to the next
  // week and back (every card on the screen glided ≈ 1600 px) and the card mounted invisible and faded in (P07N-B3). Now it glides
  // from its place into the next week and back at full strength; the board scrolls only so far that it stands at the edge (the
  // seed's weeks are taller than the view: at the foot, back at the top – board-wochenwechsel.spec.ts measures the edges). The other
  // cards make room without lying on each other or jumping; the gliding card itself passes over the cards of its column, raised
  // with its row, and is left out of the overlap check.
  for (const twin of TIMING_TWINS) test(twin.title('moved to another week by „Woche vor“ and back by Strg+Z: the chosen card glides there and back at full strength, the others make room without overlap or jump (N266, E36)'), twin.details(), async ({ page }) => {
    await gotoReady(page, '/');
    const p = await cardWithNeighbourBelow(page);
    await page.mouse.click(p.box.x + 14, p.box.y + p.box.h / 2);
    await expect(page).toHaveURL(new RegExp(`item=${p.id}`));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
    // its place with the details open (the in-flow details narrowed the board after the pick), in the board's content
    const home = await boxOf(page.locator(`${SCENE} [data-itemid="${p.id}"][data-inline="1"]`));
    const homeScroll = (await recordFrames(page, async () => undefined, { ms: 50 })).frames.at(-1)!.scrollTop;
    const origin = CURRENT;
    /** The chosen card in every frame it is mounted: at full strength (it glides, it never waits invisible – E36 1). */
    const expectShownThroughout = (rec: Recording, label: string) => {
      const shots = rec.frames.flatMap((f) => f.cards.filter((c) => c.id === p.id && c.inView));
      expect(shots.length, `${label}: the card is seen`).toBeGreaterThan(0);
      for (const s of shots) expect(s.op, `${label}: at full strength in ${s.week}`).toBeGreaterThanOrEqual(0.99);
    };
    const others = (rec: Recording): Frame[] => rec.frames.map((f) => ({ ...f, cards: f.cards.filter((c) => c.id !== p.id) }));
    const next = await page.evaluate((w) => {
      const [y, k] = w.split('-W').map(Number);
      return `${y}-W${String(k + 1).padStart(2, '0')}`;
    }, origin);
    const ahead = await recordFrames(page, () => page.locator('[data-panel="details"]').getByRole('button', { name: 'Woche vor' }).click());
    expect(ahead.frames.at(-1)!.cards.find((c) => c.id === p.id)?.week, 'Woche vor: in the next week').toBe(next);
    expectNoCardOverlap(others(ahead), 'Woche vor');
    expectNoJump(ahead.frames, 'Woche vor');
    expectShownThroughout(ahead, 'Woche vor');
    await page.waitForTimeout(500);
    const back = await recordFrames(page, () => page.keyboard.press('Control+z'));
    expectFlush(back.frames, 'undo');
    expectNoCardOverlap(others(back), 'undo');
    expectNoJump(back.frames, 'undo');
    expectShownThroughout(back, 'undo');
    const end = back.frames.at(-1)!;
    const again = end.cards.find((c) => c.id === p.id)!;
    expect(again.week, 'undo: back in its week').toBe(origin);
    expect(Math.abs(again.y + end.scrollTop - (home.y + homeScroll)) + Math.abs(again.x - home.x), 'back at its place in the board').toBeLessThanOrEqual(1);
  });

  test('a fresh card („+ Element“) shows at once – its title is open for typing (no fade)', async ({ page }) => {
    await gotoReady(page, '/');
    // r14-al1 (R14-AL1-B3, L-78 with N283): a cell's button is named with its column and week – „Aufgabe in Sport, KW 41 anlegen“
    const add = await onScreen(page.locator(`${SCENE} [data-boardweek="${CURRENT}"]`).getByRole('button', { name: /^Aufgabe in .+, KW \d+ anlegen$/ }), { inset: { top: 150, bottom: 100 } });
    const rec = await recordFrames(page, () => add.click(), { ms: 400 });
    const fresh = rec.frames.flatMap((f) => f.cards).filter((c) => !rec.before.has(c.id));
    expect(fresh.length, 'the fresh card is there').toBeGreaterThan(0);
    expect(fresh[0].op, 'visible in its first frame').toBeGreaterThanOrEqual(0.99);
  });
});

/** Parses `rgb(r, g, b)` / `rgba(r, g, b, a)`; alpha 0 = transparent. */
function rgb(css: string): { hex: string; alpha: number } {
  const m = css.match(/rgba?\(([^)]+)\)/);
  if (!m) throw new Error(`no colour: ${css}`);
  const [r, g, b, a] = m[1].split(',').map((v) => Number(v.trim()));
  const hex = '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  return { hex, alpha: a === undefined ? 1 : a };
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const s = parseInt(hex.slice(i, i + 2), 16) / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** r13-g4: warmth of a tone in 8 bit – red − blue and red − green (an accent tint pulls both up). */
function warmth(hex: string): { rb: number; rg: number } {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return { rb: r - b, rg: r - g };
}

interface BandStyles {
  lane: { bg: string; edge: string; top: number };
  ground: string;
  cells: Record<string, { bg: string; edge: string; shadow: string }>;
  tables: Record<string, { bg: string; borderBottom: string; borderColor: string }>;
  labels: Record<string, string>;
  /** r13-u9: the week's joint at the row's foot – a 1-px line across the row (its width against the row's, its colour). */
  joints: Record<string, { h: number; w: number; rowW: number; bottom: number; rowBottom: number; color: string } | null>;
}

/** Computed colours of the lane strip, the scroll ground and the first cell, table and KW label of three weeks. */
async function bandStyles(page: Page): Promise<BandStyles> {
  return page.evaluate(
    ({ weeks }) => {
      const scene = document.querySelector('[data-tabscene="active"]')!;
      const lane = scene.querySelector<HTMLElement>('[data-boardlane]')!;
      const scroll = [...scene.querySelectorAll<HTMLElement>('div')].find((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 10)!;
      const out: BandStyles = {
        lane: { bg: getComputedStyle(lane).backgroundColor, edge: getComputedStyle(lane).borderLeftColor, top: lane.offsetTop },
        ground: getComputedStyle(scroll).backgroundColor,
        cells: {},
        tables: {},
        labels: {},
        joints: {},
      };
      for (const week of weeks) {
        const r = scene.querySelector<HTMLElement>(`[data-boardweek="${week}"]`)!;
        const cell = r.querySelector<HTMLElement>('[data-boardcell]')!;
        const cs = getComputedStyle(cell);
        out.cells[week] = { bg: cs.backgroundColor, edge: cs.borderLeftColor, shadow: cs.boxShadow };
        // the table view (TableTap) – on the web the gesture detector wraps it in a static element
        let table = r.firstElementChild as HTMLElement;
        while (table && getComputedStyle(table).position !== 'absolute') table = table.firstElementChild as HTMLElement;
        const ts = getComputedStyle(table);
        out.tables[week] = { bg: ts.backgroundColor, borderBottom: ts.borderBottomWidth, borderColor: ts.borderBottomColor };
        const label = [...r.querySelectorAll<HTMLElement>('div')].find((e) => e.childElementCount === 0 && /^KW \d+$/.test(e.textContent ?? ''))!;
        out.labels[week] = getComputedStyle(label).color;
        // r13-u9: the joint – a direct child of the row, filled (r14-wt: marked `data-weekjoint`, 2 px)
        const rr = r.getBoundingClientRect();
        const joint = r.querySelector<HTMLElement>(':scope > [data-weekjoint]');
        if (joint) {
          const b = joint.getBoundingClientRect();
          out.joints[week] = { h: b.height, w: b.width, rowW: rr.width, bottom: b.bottom, rowBottom: rr.bottom, color: getComputedStyle(joint).backgroundColor };
        } else out.joints[week] = null;
      }
      return out;
    },
    { weeks: [PAST, CURRENT, FUTURE] },
  );
}

test.describe('r12s/p07 past weeks: same structure, a quiet lighter tone', { tag: ['@desktop', '@board'] }, () => {
  for (const theme of ['lite', 'deep'] as const) {
    // r13-u9 (Robin N061 V335–V337, N073; U-E13, VORGABE r13-u9a §3): the current week is a quiet band without an edge (its cell
    // in laneCurrent with the lane's edges, its table in groundCurrent) and one joint crosses every row (KW column, lanes, gaps) –
    // above and below the band in borderCurrent; the hairline under the past band and the bottom edge per lane are gone; the KW
    // column of future weeks in ink like the current one (before ink2). The past band itself is unchanged.
    // r13-g4 (Robin N098 V419: „nicht orangeton sonder etwas dunkler als zukünftige wochen“; G4-E1/E2): the band is no longer 4 %
    // accent but one neutral step darker – its cell and table darker than the lane and the ground, Lite 1.06–1.12:1, Deep 1.04–1.10:1,
    // red−blue and red−green at most 1 above the counterpart (before: any quiet step of 1.03–1.10:1, the accent's warmth allowed)
    test(`${theme}: lanes run through the past with their edges; the past tone is lighter by 1.10–1.20:1; the current week a quiet darker band; one joint across every row`, async ({ page }) => {
      await gotoReady(page, '/');
      if (theme === 'deep') {
        await bar(page).getByRole('button', { name: 'Dunkle Darstellung' }).click();
        await page.waitForTimeout(800);
      }
      // bring the past weeks into view, so their rows are mounted
      await wheel(page, -400);
      const s = await bandStyles(page);
      const lane = rgb(s.lane.bg).hex;
      const ground = rgb(s.ground).hex;
      // structure: one lane strip from the very top (through the past), and a past cell repaints it with its edges
      expect(s.lane.top, 'the lane strip starts at the top of the board, above the past weeks').toBe(0);
      const past = s.cells[PAST];
      expect(rgb(past.edge).alpha, 'a past cell shows the lane edge').toBe(1);
      expect(contrast(rgb(past.edge).hex, rgb(past.bg).hex), 'the edge stays a visible hairline').toBeGreaterThanOrEqual(1.15);
      expect(rgb(s.cells[FUTURE].bg).alpha, `${FUTURE}: transparent over the lane`).toBe(0);
      expect(rgb(s.cells[FUTURE].edge).alpha, `${FUTURE}: the lane's own edge shows`).toBe(0);
      expect(rgb(s.tables[FUTURE].bg).alpha, `${FUTURE}: table = the board's ground`).toBe(0);
      // r13-u9, r13-g4: the current week's band – its cell and table one neutral step darker than the lane and the ground, no edge
      // of its own
      const band = s.cells[CURRENT];
      expect(rgb(band.bg).alpha, 'the current cell paints the band').toBe(1);
      expect(rgb(band.edge).hex, 'with the lane\'s own edge').toBe(rgb(s.lane.edge).hex);
      expect(rgb(s.tables[CURRENT].bg).alpha, 'the current table paints the band').toBe(1);
      const [bandMin, bandMax] = theme === 'lite' ? [1.06, 1.12] : [1.04, 1.1];
      for (const [name, b, now] of [
        ['lane', rgb(band.bg).hex, lane],
        ['table', rgb(s.tables[CURRENT].bg).hex, ground],
      ] as const) {
        const ratio = contrast(b, now);
        expect(luminance(b), `band ${name}: ${b} darker than ${now}`).toBeLessThan(luminance(now));
        expect(ratio, `band ${name}: ${b} against ${now} = ${ratio.toFixed(3)}:1`).toBeGreaterThanOrEqual(bandMin);
        expect(ratio, `band ${name}: ${b} against ${now} = ${ratio.toFixed(3)}:1`).toBeLessThanOrEqual(bandMax);
        const [w, n] = [warmth(b), warmth(now)];
        expect(w.rb, `band ${name}: red−blue ${w.rb} against ${n.rb} – no accent tone`).toBeLessThanOrEqual(n.rb + 1);
        expect(w.rg, `band ${name}: red−green ${w.rg} against ${n.rg} – no accent tone`).toBeLessThanOrEqual(n.rg + 1);
      }
      for (const week of [PAST, CURRENT, FUTURE]) expect(s.cells[week].shadow, `${week}: no shadow`).toBe('none');
      // tone: the changed surface is lighter and within 1.10–1.20:1 of its present counterpart
      const pastLane = rgb(past.bg).hex;
      const pastTable = rgb(s.tables[PAST].bg).hex;
      const changed: [string, string, string][] = [];
      if (pastLane !== lane) changed.push(['lane', pastLane, lane]);
      if (pastTable !== ground) changed.push(['table', pastTable, ground]);
      expect(changed.length, 'the past band differs from the present').toBeGreaterThanOrEqual(1);
      if (theme === 'deep') expect(changed.map((c) => c[0]), 'deep: the lane itself is lighter').toContain('lane');
      else expect(pastLane, 'lite: the past lane keeps the sheet tone (lanePast = lane), only the table lightens').toBe(lane);
      for (const [name, p, now] of changed) {
        expect(luminance(p), `${name}: lighter, not darker`).toBeGreaterThan(luminance(now));
        const ratio = contrast(p, now);
        expect(ratio, `${name}: ${p} against ${now} = ${ratio.toFixed(3)}:1`).toBeGreaterThanOrEqual(1.1);
        expect(ratio, `${name}: ${p} against ${now} = ${ratio.toFixed(3)}:1`).toBeLessThanOrEqual(1.2);
      }
      // r13-u9: one joint at the foot of every row, across its whole width – no table edge any more (the hairline under the past is
      // gone). r14-wt (E37, Robin N267, N271; L-78 – before: 1 px, borderCurrent above and below the band, border elsewhere, ≥ 1.15:1):
      // 2 px in one tone for every week (weekLine), ≥ 1.7:1 on the ground and on the band (wochentrennung.spec.ts has the pixels)
      for (const week of [PAST, CURRENT, FUTURE]) {
        const j = s.joints[week];
        expect(j, `${week}: a joint`).not.toBeNull();
        expect(j!.h, `${week}: 2 px`).toBeCloseTo(2, 1);
        expect(Math.abs(j!.w - j!.rowW), `${week}: across the whole row`).toBeLessThanOrEqual(1);
        expect(Math.abs(j!.bottom - j!.rowBottom), `${week}: at its foot`).toBeLessThanOrEqual(1);
        expect(s.tables[week].borderBottom, `${week}: no table edge`).toBe('0px');
      }
      expect(s.joints[PAST]!.color, 'above the band: the same line').toBe(s.joints[CURRENT]!.color);
      expect(s.joints[FUTURE]!.color, 'elsewhere: the same line').toBe(s.joints[CURRENT]!.color);
      expect(contrast(rgb(s.joints[FUTURE]!.color).hex, ground), 'the joint a clear line on the ground').toBeGreaterThanOrEqual(1.7);
      expect(contrast(rgb(s.joints[CURRENT]!.color).hex, rgb(s.tables[CURRENT].bg).hex), 'and on the band').toBeGreaterThanOrEqual(1.7);
      expect((await row(page, '2026-W39').count()) === 0 || (await bandStyles39(page)) === '0px', 'KW 39: no table edge').toBe(true);
      // KW column (r13-u9): past weeks in muted, current and future in ink – the current week semibold with its dot
      expect(s.labels[PAST]).not.toBe(s.labels[CURRENT]);
      expect(s.labels[FUTURE], 'future weeks a hair clearer: ink like the current one').toBe(s.labels[CURRENT]);
    });
  }
});

/** Bottom border of KW 39's table (the first past week): no table edge there (r13-u9: none anywhere, the joint is its own line). */
async function bandStyles39(page: Page): Promise<string> {
  return row(page, '2026-W39').evaluate((r) => {
    let table = r.firstElementChild as HTMLElement;
    while (table && getComputedStyle(table).position !== 'absolute') table = table.firstElementChild as HTMLElement;
    return getComputedStyle(table).borderBottomWidth;
  });
}
