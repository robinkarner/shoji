// Sorting in a time-range section and in „Ganztägig“ (r13-kd6b, Auftrag runde13-los-m Paket KD6b; Durchsicht KV-12, CAL-21, CAL-22;
// Robin N098 „sortieren auch einfach so innerhalb zeitbereich möglich“, N112 „würde eher gemeknsam aber wenn irgendwie möglich gut
// sortieren am board“). Index and offset (requirement 4): a block lifted in its section takes
// the slots of the section's sortable blocks in turn – its neighbours move by translateX/translateY (one column: by its height
// plus the gap; two columns: cell by cell, row by row), it stands dimmed in its new place; the blocks with a clock time lead and
// never move, another section never moves; while it is drawn the calendar, its columns and the blocks render 0 times
// (counter-check: the hover after the release renders a block).
// - desktop 1440, week view: a section on Wednesday with one block per row;
// - desktop 1440, day view: the same section two blocks wide (sectionColumns from 468 px).
// Test data: the items are replaced in the database (scene); the seed's columns and ranges stay. Week KW 41, today Fr 9 Oct 2026.
// The drop (requirements 1–3, KD6b-E2): at index 0, the middle and the end, the shown order is the stored one after a reload; in
// the board only the moved item changes its place in its cell, next to its nearest neighbour of its own column in the list; an
// item from elsewhere opens a gap at the index shown and lands there, below the last block at the end (V291-B after KD-E11);
// „Ganztägig“ in the sections' order (KD6b-E1); the keyboard (requirement 6) with one undo entry; at the iPad by the grip.
// Renders: while dragging nothing renders, also at an index change – the label keeps the day and range (R13-KD6B-B1: commits 0).
// `KD6B_BILDER=<folder>`: pictures of the changed spots (the week section at slot 2, the day section in the second row, the mark).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, holdPointOf, installRenderCounter, type Point, readRenderCount, startRenderCount, test, touchDrag } from './fixtures';

const SEED = '/calendar?seed=42&weeks=2&cols=4&perCell=3';
const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const W41 = '2026-W41';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
/** The gap between two blocks of a section (DayColumn RANGE_SECTION_METRICS.gap). */
const GAP = 4;
const BILDER = process.env.KD6B_BILDER ?? '';
const TRACKED = ['Calendar', 'Body', 'AllDay', 'Header', 'Block', 'SectionSlot', 'DragLayer'];

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

let n = 0;
const item = (id: string, columnId: string, title: string, extra: object = {}) => ({ id, title, columnId, week: W41, sortKey: `a${(++n).toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });

/** The scene: items, rules and day entries replaced in the database, then the calendar loads again (columns and ranges stay). */
async function scene(page: Page, items: object[]): Promise<void> {
  await gotoReady(page, SEED);
  await page.evaluate(
    (rows) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'recurrences', 'recurrence_days'], 'readwrite');
          tx.objectStore('items').clear();
          tx.objectStore('recurrences').clear();
          tx.objectStore('recurrence_days').clear();
          for (const r of rows) tx.objectStore('items').put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    items,
  );
  await gotoReady(page, '/calendar');
}

/** The stored order of the board cell (column, KW 41): by sortKey, then id – the board's order. */
async function storedOrder(page: Page, columnId: string): Promise<string[]> {
  return page.evaluate(
    ({ col, week }) =>
      new Promise<string[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction('items').objectStore('items').getAll();
          all.onsuccess = () => {
            const rows = (all.result as { id: string; columnId: string; week: string; sortKey: string }[]).filter((r) => r.columnId === col && r.week === week);
            rows.sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : a.id < b.id ? -1 : 1));
            db.close();
            resolve(rows.map((r) => r.id));
          };
          all.onerror = () => reject(all.error);
        };
      }),
    { col: columnId, week: W41 },
  );
}

const block = (page: Page, id: string): Locator => page.locator(`${CUR} [data-itemid="${id}"]`).first();

/** The shown rectangles (layout + transform) of the blocks of the visible page by id. */
async function rects(page: Page, ids: readonly string[]): Promise<Record<string, Rect>> {
  return page.evaluate(
    ({ cur, list }) => {
      // the current page of the day body last, of „Ganztägig“ before it (r13-kd6b: both)
      const pages = [...document.querySelectorAll(cur)].reverse();
      const out: Record<string, { x: number; y: number; w: number; h: number }> = {};
      for (const id of list) {
        const el = pages.map((pg) => pg.querySelector(`[data-itemid="${id}"]`)).find((e) => e !== null);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        out[id] = { x: r.left, y: r.top, w: r.width, h: r.height };
      }
      return out;
    },
    { cur: CUR, list: ids },
  );
}

/** Polls until every block stands at its expected top-left (± 1 px; the springs have settled). */
async function expectAt(page: Page, want: Record<string, { x: number; y: number }>, what: string): Promise<void> {
  const ids = Object.keys(want);
  await expect
    .poll(
      async () => {
        const now = await rects(page, ids);
        return ids.filter((id) => !now[id] || Math.abs(now[id].x - want[id].x) > 1 || Math.abs(now[id].y - want[id].y) > 1).map((id) => `${id}: ${now[id] ? `${Math.round(now[id].x)},${Math.round(now[id].y)}` : '–'} statt ${Math.round(want[id].x)},${Math.round(want[id].y)}`);
      },
      { message: what, timeout: 3000 },
    )
    .toEqual([]);
}

/** Moves the pressed mouse from `a` to `b` in `steps` events of one frame each. */
async function glide(page: Page, a: Point, b: Point, steps: number): Promise<void> {
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps);
    await page.waitForTimeout(16);
  }
}

/** R13-KD6B-B1: while a block sorts (index changes included) nothing renders – 0 commits, fixed (the ghost's label stays). */
function expectNoRender(during: Record<string, number>): void {
  expect(during, `renders while the block sorts ${JSON.stringify(during)}`).toEqual({ Calendar: 0, Body: 0, AllDay: 0, Header: 0, Block: 0, SectionSlot: 0, DragLayer: 0, commits: 0 });
}

const ghostShows = (page: Page) => expect.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].some((g) => Number(getComputedStyle(g).opacity) > 0.05)), { message: 'the ghost shows' }).toBe(true);
const at = (r: Rect, dy = 0, dx = 0) => ({ x: r.x + dx, y: r.y + dy });
const mid = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const restOf = (rest: Record<string, Rect>, ids: readonly string[]) => Object.fromEntries(ids.map((id) => [id, at(rest[id])]));

async function picture(page: Page, name: string, around: readonly Rect[]): Promise<void> {
  if (!BILDER) return;
  const x = Math.min(...around.map((r) => r.x)) - 16;
  const y = Math.min(...around.map((r) => r.y)) - 30;
  const right = Math.max(...around.map((r) => r.x + r.w)) + 16;
  const bottom = Math.max(...around.map((r) => r.y + r.h)) + 16;
  await page.screenshot({ path: `${BILDER}/${name}.png`, clip: { x: Math.max(0, x), y: Math.max(0, y), width: right - x, height: bottom - y } });
}

/** Mi 7 Oct in „Nachmittagsschicht“: a block with a clock time (it leads), four of one column, one of another; elsewhere one block. */
const SORTABLE = ['p1', 'p2', 'p3', 'p4', 'p5'];
const sceneItems = (date: string) => {
  n = 0;
  return [
    item('zeit', 'col-2', 'Termin', { kind: 'event', date, start: '13:30', end: '14:00' }),
    item('p1', 'col-1', 'Punkt 1', { date, timeRangeId: 'tr-nachmittag' }),
    item('p2', 'col-1', 'Punkt 2', { date, timeRangeId: 'tr-nachmittag' }),
    item('p3', 'col-3', 'Punkt 3', { date, timeRangeId: 'tr-nachmittag' }),
    item('p4', 'col-1', 'Punkt 4', { date, timeRangeId: 'tr-nachmittag' }),
    item('p5', 'col-1', 'Punkt 5', { date, timeRangeId: 'tr-nachmittag' }),
    item('vor', 'col-1', 'Vormittag eins', { date, timeRangeId: 'tr-vormittag' }),
  ];
};
const ALL = ['zeit', ...SORTABLE, 'vor'];
/** The blocks shown in the week view (the section is full there: p5 behind „+ 1 weitere“). */
const SHOWN = ['zeit', 'p1', 'p2', 'p3', 'p4', 'vor'];

test.describe('kalender-sortieren – Sortieren im Zeitbereich (Maus 1440)', { tag: ['@kalender'] }, () => {
  test('week view, one column, a full section: a block drawn down takes slot after slot of the shown blocks, its neighbours move up by its height plus the gap, the timed block and another section stay; 0 renders per drag frame (counter-check: hover)', { tag: '@desktop' }, async ({ page }) => {
    await installRenderCounter(page, TRACKED);
    await scene(page, sceneItems('2026-10-07'));
    // the section shows the timed block and four more; p5 stands behind „+ 1 weitere“
    await expect(block(page, 'p4')).toBeVisible();
    await expect(page.locator(`${CUR} [aria-label="1 weitere in Nachmittagsschicht zeigen"]`), 'a full section').toHaveCount(1);
    const rest = await rects(page, SHOWN);
    expect(Object.keys(await rects(page, ['p5'])), 'p5 not shown').toEqual([]);
    // one block per row, the timed block first, then the sortable ones by key
    expect(['p2', 'p3', 'p4'].every((id) => Math.abs(rest[id].x - rest.p1.x) <= 0.5), 'one column').toBe(true);
    for (const [a, b] of [['zeit', 'p1'], ['p1', 'p2'], ['p2', 'p3'], ['p3', 'p4']]) expect(Math.abs(rest[b].y - (rest[a].y + rest[a].h + GAP)), `${b} below ${a}`).toBeLessThanOrEqual(1);
    const src = rest.p1;
    const step = src.h + GAP;
    // press at the block's left part and middle (the ghost's middle stays at the pointer's height), lift with 6 moves of 3 px
    const press = { x: src.x + 24, y: mid(src).y };
    await page.mouse.move(press.x, press.y);
    await page.mouse.down();
    const lifted = { x: press.x, y: press.y + 18 };
    await glide(page, press, lifted, 6);
    await ghostShows(page);
    await page.waitForTimeout(300);
    await expectAt(page, restOf(rest, SHOWN), 'lifted: its own slot, all rest');
    expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThan(10);

    // 12 px past the middle of p3 (the dead zone is 4): slot 3 of the pack – p2 and p3 move up, p1 stands where p3 stood
    const p2 = { x: press.x, y: mid(rest.p3).y + 12 };
    await glide(page, lifted, p2, 16);
    await expectAt(page, { ...restOf(rest, SHOWN), p1: at(rest.p3, rest.p3.h - src.h), p2: at(rest.p2, -step), p3: at(rest.p3, -step) }, 'slot of p3');
    await picture(page, 'nachher-abschnitt-woche', [rest.zeit, rest.p4]);
    // past the middle of the last shown block: the last shown slot (R13-KD6B-B4: below it, over „+ 1 weitere“, a rest of 350 ms
    // opens the section – its own case below)
    const p4 = { x: press.x, y: mid(rest.p4).y + 12 };
    await glide(page, p2, p4, 16);
    await expectAt(page, { ...restOf(rest, SHOWN), p1: at(rest.p4, rest.p4.h - src.h), p2: at(rest.p2, -step), p3: at(rest.p3, -step), p4: at(rest.p4, -step) }, 'last slot');
    // up over the timed block: the place never lies before it – its own slot again, everything rests
    const p0 = { x: press.x, y: mid(rest.zeit).y };
    await glide(page, p4, p0, 24);
    await expectAt(page, restOf(rest, SHOWN), 'over the timed block = its own slot');
    const during = await readRenderCount(page);
    console.log(JSON.stringify({ during }));
    expectNoRender(during);

    await page.mouse.up();
    await page.waitForTimeout(500);
    await expectAt(page, restOf(rest, SHOWN), 'let go at its own place: nothing moves');
    expect(await storedOrder(page, 'col-1')).toEqual(['p1', 'p2', 'p4', 'p5', 'vor']);
    // counter-check in the same window: the hover of a block renders that block
    await page.mouse.move(mid(rest.p3).x, mid(rest.p3).y);
    await expect.poll(async () => (await readRenderCount(page)).Block, 'the hover renders the block (counter-check)').toBeGreaterThan(0);
  });

  test('day view, two columns: a block drawn to the right and down takes the cells row by row, its neighbours move cell by cell (translateX and translateY); 0 renders per drag frame', { tag: '@desktop' }, async ({ page }) => {
    await installRenderCounter(page, TRACKED);
    await scene(page, sceneItems('2026-10-09'));
    await page.getByRole('button', { name: 'Tag', exact: true }).click();
    await expect(block(page, 'p5')).toBeVisible();
    await page.waitForTimeout(400);
    const rest = await rects(page, ALL);
    // two blocks side by side: zeit p1 · p2 p3 · p4 p5 (row by row)
    const left = rest.zeit.x;
    const right = rest.p1.x;
    expect(right - left, 'two columns').toBeGreaterThan(100);
    expect([rest.p2.x, rest.p4.x].every((x) => Math.abs(x - left) <= 0.5) && [rest.p3.x, rest.p5.x].every((x) => Math.abs(x - right) <= 0.5), 'columns').toBe(true);
    const src = rest.p1;
    const press = { x: src.x + 24, y: mid(src).y };
    await page.mouse.move(press.x, press.y);
    await page.mouse.down();
    const lifted = { x: press.x - 18, y: press.y };
    await glide(page, press, lifted, 6);
    await ghostShows(page);
    await page.waitForTimeout(300);
    await expectAt(page, restOf(rest, ALL), 'lifted: all rest');
    expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThan(5);

    // into the second row, past the middle of p3 (right cell): p1 takes p3's cell; p2 moves up-right into p1's, p3 left into p2's
    const toP3 = { x: mid(rest.p3).x + 12, y: mid(rest.p3).y };
    await glide(page, lifted, toP3, 20);
    await expectAt(page, { ...restOf(rest, ALL), p1: at(rest.p3), p2: at(rest.p1), p3: at(rest.p2) }, 'cell of p3');
    await picture(page, 'nachher-abschnitt-tag', [rest.zeit, rest.p5]);
    // the last cell (below the last row): p2 · p3 · p4 · p5 · p1
    const end = { x: mid(rest.p5).x, y: rest.p5.y + rest.p5.h + 14 };
    await glide(page, toP3, end, 16);
    await expectAt(page, { ...restOf(rest, ALL), p1: at(rest.p5), p2: at(rest.p1), p3: at(rest.p2), p4: at(rest.p3), p5: at(rest.p4) }, 'last cell');
    // back onto its own cell: everything rests
    await glide(page, end, { x: mid(src).x - 12, y: mid(src).y }, 24);
    await expectAt(page, restOf(rest, ALL), 'its own cell = rest');
    const during = await readRenderCount(page);
    console.log(JSON.stringify({ during }));
    expectNoRender(during);
    await page.mouse.up();
    await page.waitForTimeout(500);
    await expectAt(page, restOf(rest, ALL), 'let go at its own place: nothing moves');
    await page.mouse.move(mid(rest.p4).x, mid(rest.p4).y);
    await expect.poll(async () => (await readRenderCount(page)).Block, 'the hover renders the block (counter-check)').toBeGreaterThan(0);
    // the section's blocks are all of one height here (one title line): rows stay aligned
    expect(Math.abs((await boxOf(block(page, 'p2'))).y - rest.p2.y)).toBeLessThanOrEqual(1);
  });
});

/** The stored board (KW 41): per column the ids in the board's order (sortKey, then id). */
async function storedCells(page: Page): Promise<Record<string, string[]>> {
  return page.evaluate(
    (week) =>
      new Promise<Record<string, string[]>>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction('items').objectStore('items').getAll();
          all.onsuccess = () => {
            const rows = (all.result as { id: string; columnId: string; week: string; sortKey: string }[]).filter((r) => r.week === week);
            rows.sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : a.id < b.id ? -1 : 1));
            const out: Record<string, string[]> = {};
            for (const r of rows) (out[r.columnId] ??= []).push(r.id);
            db.close();
            resolve(out);
          };
          all.onerror = () => reject(all.error);
        };
      }),
    W41,
  );
}

/** A stored item's placement. */
async function placed(page: Page, id: string): Promise<{ date?: string; timeRangeId?: string; start?: string } | undefined> {
  return page.evaluate(
    (key) =>
      new Promise<{ date?: string; timeRangeId?: string; start?: string } | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const one = db.transaction('items').objectStore('items').get(key);
          one.onsuccess = () => {
            const r = one.result as { date?: string; timeRangeId?: string; start?: string } | undefined;
            db.close();
            resolve(r ? { date: r.date, timeRangeId: r.timeRangeId, start: r.start } : undefined);
          };
          one.onerror = () => reject(one.error);
        };
      }),
    id,
  );
}

/** The shown order of `ids` on the visible page once the springs have settled: by top, then left (rows of two read left to right). */
async function shownOrder(page: Page, ids: readonly string[]): Promise<string[]> {
  let last: string[] = [];
  await expect
    .poll(
      async () => {
        const a = await rects(page, ids);
        await page.waitForTimeout(120);
        const b = await rects(page, ids);
        const still = ids.every((id) => a[id] && b[id] && Math.abs(a[id].x - b[id].x) < 0.5 && Math.abs(a[id].y - b[id].y) < 0.5);
        last = ids.filter((id) => b[id]).sort((x, y) => (Math.abs(b[x].y - b[y].y) > 2 ? b[x].y - b[y].y : b[x].x - b[y].x));
        return still;
      },
      { message: 'the blocks have settled', timeout: 4000 },
    )
    .toBe(true);
  return last;
}

/**
 * KD6b-E2 in the board: every cell but the moved item's keeps its order; in its own the others keep theirs and it stands right
 * before the next following item of its cell in the list `list` (its shown order), without one right after the previous one.
 */
function expectBoardKept(before: Record<string, string[]>, after: Record<string, string[]>, moved: string, columnId: string, list: readonly string[]): void {
  for (const col of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const was = (before[col] ?? []).filter((id) => id !== moved);
    const now = (after[col] ?? []).filter((id) => id !== moved);
    expect(now, `cell ${col}: no other item moved`).toEqual(was);
  }
  const cell = after[columnId] ?? [];
  const at = list.indexOf(moved);
  const next = list.slice(at + 1).find((id) => cell.includes(id));
  const prev = [...list.slice(0, at)].reverse().find((id) => cell.includes(id));
  const k = cell.indexOf(moved);
  if (next) expect(cell[k + 1], `${moved} right before ${next} in the board`).toBe(next);
  else if (prev) expect(cell[k - 1], `${moved} right after ${prev} in the board`).toBe(prev);
}

/** A mouse drag: press at `from`, lift with six moves, glide to `to` (over `via`), let go and wait until the ghost has landed. */
async function drop(page: Page, from: Point, to: Point, during?: () => Promise<void>, via?: Point): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  const lifted = { x: from.x, y: from.y + 12 };
  await glide(page, from, lifted, 6);
  await ghostShows(page);
  if (via) {
    await glide(page, lifted, via, 20);
    await page.waitForTimeout(150);
  }
  await glide(page, via ?? lifted, to, 20);
  await page.waitForTimeout(250);
  if (during) await during();
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].every((g) => Number(getComputedStyle(g).opacity) <= 0.05)), { message: 'landed' }).toBe(true);
}

/** The shown landing place (opacity > 0.5) of the visible page, or null. */
async function shownDock(page: Page): Promise<Rect | null> {
  return page.evaluate((scene) => {
    const el = [...document.querySelectorAll(`${scene} [data-caldock]`)].find((e) => Number(getComputedStyle(e).opacity) > 0.5);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }, SCENE);
}

/** The insertion mark of pack `pack` that shows (opacity 1), or null. */
async function shownMark(page: Page, pack: string): Promise<Rect | null> {
  return page.evaluate(
    ({ scene, key }) => {
      const el = [...document.querySelectorAll(`${scene} [data-listmark="${key}"]`)].find((e) => Number(getComputedStyle(e).opacity) > 0.5);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    },
    { scene: SCENE, key: pack },
  );
}

/** The number of undo entries (undo_log). */
async function undoCount(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const c = db.transaction('undo_log').objectStore('undo_log').count();
          c.onsuccess = () => {
            db.close();
            resolve(c.result);
          };
          c.onerror = () => reject(c.error);
        };
      }),
  );
}

const reloadCalendar = async (page: Page) => {
  await page.reload();
  await gotoReady(page, '/calendar');
};

test.describe('kalender-sortieren – Ablegen, von außen, Ganztägig, Tastatur (Maus 1440)', { tag: ['@kalender'] }, () => {
  test('day view, two columns: drops at index 0, in the middle and at the end land where shown, also after a reload; in the board only the moved block changes its place, next to its neighbour of its column; one undo entry each', { tag: '@desktop' }, async ({ page }) => {
    await scene(page, sceneItems('2026-10-09'));
    await page.getByRole('button', { name: 'Tag', exact: true }).click();
    await expect(block(page, 'p5')).toBeVisible();
    const ids = ['zeit', ...SORTABLE];
    expect(await shownOrder(page, ids)).toEqual(['zeit', 'p1', 'p2', 'p3', 'p4', 'p5']);
    const cells0 = await storedCells(page);
    // index 0: p4 onto the left part of p1's cell (the clock time leads, the place never lies before it)
    let r = await rects(page, ids);
    await drop(page, { x: r.p4.x + 24, y: mid(r.p4).y }, { x: r.p1.x + 10, y: mid(r.p1).y }, async () => {
      const mark = await shownMark(page, 's|2026-10-09|tr-nachmittag');
      expect(mark, 'the mark shows beside the landing place').not.toBeNull();
      expect(mark?.w, '2 px wide (two blocks side by side: a vertical line)').toBeCloseTo(2, 0);
      await picture(page, 'nachher-marke-tag', [r.zeit, r.p5]);
    });
    const one = ['zeit', 'p4', 'p1', 'p2', 'p3', 'p5'];
    expect(await shownOrder(page, ids), 'index 0').toEqual(one);
    await expect.poll(async () => (await storedCells(page))['col-1']?.[0]).toBe('p4');
    const cells1 = await storedCells(page);
    expectBoardKept(cells0, cells1, 'p4', 'col-1', one.slice(1));
    // the middle: p5 onto the left part of p2's cell (now the second row's right cell)
    r = await rects(page, ids);
    await drop(page, { x: r.p5.x + 24, y: mid(r.p5).y }, { x: r.p2.x + 10, y: mid(r.p2).y });
    const two = ['zeit', 'p4', 'p1', 'p5', 'p2', 'p3'];
    expect(await shownOrder(page, ids), 'the middle').toEqual(two);
    await expect.poll(async () => (await storedCells(page))['col-1']?.indexOf('p5')).toBe(2);
    const cells2 = await storedCells(page);
    expectBoardKept(cells1, cells2, 'p5', 'col-1', two.slice(1));
    // the end: p4 below the last row
    r = await rects(page, ids);
    await drop(page, { x: r.p4.x + 24, y: mid(r.p4).y }, { x: mid(r.p3).x, y: r.p3.y + r.p3.h + 16 });
    const three = ['zeit', 'p1', 'p5', 'p2', 'p3', 'p4'];
    expect(await shownOrder(page, ids), 'the end').toEqual(three);
    await expect.poll(async () => (await storedCells(page))['col-1']?.indexOf('p4')).toBe(3);
    const cells3 = await storedCells(page);
    expectBoardKept(cells2, cells3, 'p4', 'col-1', three.slice(1));
    // after a reload: 0 differences of the order
    await reloadCalendar(page);
    await page.getByRole('button', { name: 'Tag', exact: true }).click();
    await expect(block(page, 'p4')).toBeVisible();
    expect(await shownOrder(page, ids), 'after a reload').toEqual(three);
    // one undo entry per drop: Strg+Z takes back the last one only
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await storedCells(page))['col-1']).toEqual(cells2['col-1']);
    expect(await shownOrder(page, ids), 'Strg+Z: the order before the last drop').toEqual(two);
  });

  test('week view, from elsewhere: an item opens a gap at the index shown and lands there, below the last block at the end (V291-B after KD-E11); its board place stays where the list allows; 0 renders', { tag: '@desktop' }, async ({ page }) => {
    await installRenderCounter(page, TRACKED);
    n = 0;
    const items = [...sceneItems('2026-10-07'), item('q1', 'col-2', 'Donnerstag eins', { date: '2026-10-08', timeRangeId: 'tr-nachmittag' }), item('q2', 'col-2', 'Donnerstag zwei', { date: '2026-10-08', timeRangeId: 'tr-nachmittag' })];
    await scene(page, items);
    await expect(block(page, 'q2')).toBeVisible();
    const cells0 = await storedCells(page);
    const r = await rects(page, ['vor', 'q1', 'q2', 'p1']);
    // „Vormittag eins“ (Mi, Vormittag) into Do's Nachmittagsschicht below q2 (the end: nothing moves), then up onto q2's upper part:
    // q2 moves down, the place stands between (the slot is tested against the shown layout – entered from above it would be 0)
    const below = { x: mid(r.q2).x, y: r.q2.y + r.q2.h + 14 };
    await drop(page, { x: r.vor.x + 24, y: mid(r.vor).y }, { x: mid(r.q2).x, y: r.q2.y + 4 }, async () => {
      const now = await rects(page, ['q1', 'q2']);
      const dock = await shownDock(page);
      expect(dock, 'a landing place').not.toBeNull();
      expect(Math.abs(now.q1.y - r.q1.y), 'q1 stays').toBeLessThanOrEqual(1);
      expect(now.q2.y - r.q2.y, 'q2 makes room by the item’s height plus the gap').toBeCloseTo((dock?.h ?? 0) + GAP, 0);
      expect(Math.abs((dock?.y ?? 0) - (r.q1.y + r.q1.h + GAP)), 'the place in the gap').toBeLessThanOrEqual(1);
      await picture(page, 'nachher-von-aussen', [r.q1, now.q2]);
      expect(await startRenderCount(page)).toBeGreaterThan(5);
      await glide(page, { x: mid(r.q2).x, y: r.q2.y + 4 }, { x: mid(r.q2).x, y: r.q2.y + 8 }, 4);
      expectNoRender(await readRenderCount(page));
    }, below);
    expect(await shownOrder(page, ['q1', 'vor', 'q2']), 'it stands where the place was').toEqual(['q1', 'vor', 'q2']);
    await expect.poll(() => placed(page, 'vor')).toEqual({ date: '2026-10-08', timeRangeId: 'tr-nachmittag', start: undefined });
    const cells1 = await storedCells(page);
    // no neighbour of its column in the list: it keeps its board place (the end of col-1), nothing else moves
    expect(cells1, 'the board unchanged').toEqual(cells0);
    // below the last block: the end
    const r2 = await rects(page, ['p1', 'q2']);
    await drop(page, { x: r2.p1.x + 24, y: mid(r2.p1).y }, { x: mid(r2.q2).x, y: r2.q2.y + r2.q2.h + 14 });
    expect(await shownOrder(page, ['q1', 'vor', 'q2', 'p1']), 'at the end').toEqual(['q1', 'vor', 'q2', 'p1']);
    await expect.poll(() => placed(page, 'p1')).toEqual({ date: '2026-10-08', timeRangeId: 'tr-nachmittag', start: undefined });
    expectBoardKept(cells1, await storedCells(page), 'p1', 'col-1', ['q1', 'vor', 'q2', 'p1']);
    await reloadCalendar(page);
    await expect(block(page, 'p1')).toBeVisible();
    expect(await shownOrder(page, ['q1', 'vor', 'q2', 'p1']), 'after a reload').toEqual(['q1', 'vor', 'q2', 'p1']);
  });

  test('„Ganztägig“ in the sections’ order (KD6b-E1, no column groups); an item drawn before its neighbour lands there, also after a reload; the board keeps every other place', { tag: '@desktop' }, async ({ page }) => {
    n = 0;
    const items = [
      { ...item('a1', 'col-3', 'Sport ganztägig', { date: '2026-10-09' }), sortKey: 'a1' },
      { ...item('a2', 'col-1', 'Projekt ganztägig', { date: '2026-10-09' }), sortKey: 'a2' },
      { ...item('c1', 'col-1', 'Projekt Ablage'), sortKey: 'a3' },
    ];
    await scene(page, items);
    await expect(block(page, 'a2')).toBeVisible();
    // by the key across columns: a1 (Sport, a1) before a2 (Interessen/Projekte, a2) – KD2 put the column first
    expect(await shownOrder(page, ['a1', 'a2']), 'KD6b-E1').toEqual(['a1', 'a2']);
    const cells0 = await storedCells(page);
    const r = await rects(page, ['a1', 'a2']);
    await drop(page, { x: r.a2.x + 20, y: mid(r.a2).y }, { x: r.a1.x + 8, y: mid(r.a1).y }, async () => {
      expect(await shownMark(page, 'a|2026-10-09'), 'the mark in „Ganztägig“').not.toBeNull();
    });
    expect(await shownOrder(page, ['a1', 'a2']), 'drawn before a1').toEqual(['a2', 'a1']);
    await expect.poll(async () => (await storedCells(page))['col-1']).toEqual(['a2', 'c1']);
    expectBoardKept(cells0, await storedCells(page), 'a2', 'col-1', ['a2', 'a1']);
    expect((await placed(page, 'a2'))?.date, 'still all-day on its day').toBe('2026-10-09');
    await reloadCalendar(page);
    await expect(block(page, 'a2')).toBeVisible();
    expect(await shownOrder(page, ['a1', 'a2']), 'after a reload').toEqual(['a2', 'a1']);
  });

  // R13-KD6B-B6: „Ganztägig“ opened (one below the other) at the middle and the end, the keyboard there – as in a section
  test('R13-KD6B-B6: „Ganztägig“ opened: drops in the middle and at the end land where shown, also after a reload; the keyboard sorts there with one undo entry', { tag: '@desktop' }, async ({ page }) => {
    n = 0;
    const items = [
      { ...item('a1', 'col-1', 'Urlaub planen', { date: '2026-10-09' }), sortKey: 'a1' },
      { ...item('a2', 'col-3', 'Sport ganztägig', { date: '2026-10-09' }), sortKey: 'a2' },
      { ...item('a3', 'col-1', 'Projekt ganztägig', { date: '2026-10-09' }), sortKey: 'a3' },
      { ...item('a4', 'col-1', 'Bücher zurückgeben', { date: '2026-10-09' }), sortKey: 'a4' },
    ];
    const ids = ['a1', 'a2', 'a3', 'a4'];
    const open = async () => {
      await page.locator(CUR).getByRole('button', { name: /weitere ganztägig zeigen/ }).first().click();
      await expect(block(page, 'a4')).toBeVisible();
      await page.waitForTimeout(300);
    };
    await scene(page, items);
    await open();
    expect(await shownOrder(page, ids)).toEqual(ids);
    const cells0 = await storedCells(page);
    // the middle: a4 onto the upper part of a2
    let r = await rects(page, ids);
    await drop(page, { x: r.a4.x + 20, y: mid(r.a4).y }, { x: r.a2.x + 20, y: r.a2.y + 4 }, async () => {
      expect(await shownMark(page, 'a|2026-10-09'), 'the mark in „Ganztägig“').not.toBeNull();
    });
    const one = ['a1', 'a4', 'a2', 'a3'];
    expect(await shownOrder(page, ids), 'the middle').toEqual(one);
    await expect.poll(async () => (await storedCells(page))['col-1']).toEqual(['a1', 'a4', 'a3']);
    const cells1 = await storedCells(page);
    expectBoardKept(cells0, cells1, 'a4', 'col-1', one);
    // the end: a1 past the middle of the last one
    r = await rects(page, ids);
    await drop(page, { x: r.a1.x + 20, y: mid(r.a1).y }, { x: r.a3.x + 20, y: mid(r.a3).y + 8 });
    const two = ['a4', 'a2', 'a3', 'a1'];
    expect(await shownOrder(page, ids), 'the end').toEqual(two);
    await expect.poll(async () => (await storedCells(page))['col-1']).toEqual(['a4', 'a3', 'a1']);
    const cells2 = await storedCells(page);
    expectBoardKept(cells1, cells2, 'a1', 'col-1', two);
    expect((await placed(page, 'a1'))?.date, 'still all-day on its day').toBe('2026-10-09');
    await reloadCalendar(page);
    await open();
    expect(await shownOrder(page, ids), 'after a reload').toEqual(two);
    // the keyboard: Space lifts a2, ↑ one place, Enter – one undo entry; Strg+Z takes it back
    const undo0 = await undoCount(page);
    await block(page, 'a2').focus();
    await page.keyboard.press('Space');
    await expect(block(page, 'a2'), 'lifted by the keyboard').toHaveAttribute('data-traylifted', 'true');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect(block(page, 'a2')).not.toHaveAttribute('data-traylifted', 'true');
    const three = ['a2', 'a4', 'a3', 'a1'];
    expect(await shownOrder(page, ids), 'put down by the keyboard').toEqual(three);
    expect((await undoCount(page)) - undo0, 'one undo entry').toBe(1);
    expectBoardKept(cells2, await storedCells(page), 'a2', 'col-3', three);
    await page.keyboard.press('Control+z');
    await expect.poll(async () => shownOrder(page, ids)).toEqual(two);
  });

  // R13-KD6B-B4 (requirement 5): a section opened over the bands is a list of all its blocks – a block behind „+ n weitere“ sorts
  // there like the shown ones (before: no mark, no springs, letting go changed nothing)
  test('R13-KD6B-B4: an opened full section sorts – the block behind „+ 1 weitere“ drawn to index 0 lands there, also after a reload; one undo entry', { tag: '@desktop' }, async ({ page }) => {
    await scene(page, sceneItems('2026-10-07'));
    await page.locator(`${CUR} [aria-label="1 weitere in Nachmittagsschicht zeigen"]`).click();
    await expect(block(page, 'p5'), 'opened: p5 shows').toBeVisible();
    await page.waitForTimeout(300);
    const ids = ['zeit', ...SORTABLE];
    expect(await shownOrder(page, ids)).toEqual(['zeit', 'p1', 'p2', 'p3', 'p4', 'p5']);
    const cells0 = await storedCells(page);
    const undo0 = await undoCount(page);
    const r = await rects(page, ids);
    await drop(page, { x: r.p5.x + 24, y: mid(r.p5).y }, { x: r.p1.x + 24, y: r.p1.y + 4 }, async () => {
      expect(await shownMark(page, 's|2026-10-07|tr-nachmittag'), 'the mark in the open card').not.toBeNull();
      const now = await rects(page, ['p1']);
      expect(now.p1.y - r.p1.y, 'p1 makes room').toBeGreaterThan(10);
      await picture(page, 'nachher-offen-sortieren', [r.zeit, r.p5]);
    });
    const one = ['zeit', 'p5', 'p1', 'p2', 'p3', 'p4'];
    expect(await shownOrder(page, ids), 'index 0 of the open list').toEqual(one);
    await expect.poll(async () => (await storedCells(page))['col-1']?.[0]).toBe('p5');
    expectBoardKept(cells0, await storedCells(page), 'p5', 'col-1', one.slice(1));
    expect((await undoCount(page)) - undo0, 'one undo entry').toBe(1);
    await reloadCalendar(page);
    await page.locator(`${CUR} [aria-label="1 weitere in Nachmittagsschicht zeigen"]`).click();
    await expect(block(page, 'p4')).toBeVisible();
    expect(await shownOrder(page, ids), 'after a reload').toEqual(one);
  });

  // R13-KD6B-B4 (requirement 5, „Raster 0 px beim Aufklappen während des Zugs“): resting 350 ms over „+ n weitere“ opens the full
  // section over the bands below it – no band, no block of another section and not the grid moves; the item takes an index there
  test('R13-KD6B-B4: resting over „+ 1 weitere“ during a drag opens the section over the bands (the grid moves 0 px); the item from elsewhere lands at the index shown in it', { tag: '@desktop' }, async ({ page }) => {
    n = 0;
    await scene(page, [...sceneItems('2026-10-07'), item('q1', 'col-2', 'Donnerstag eins', { date: '2026-10-08', timeRangeId: 'tr-vormittag' })]);
    await expect(block(page, 'q1')).toBeVisible();
    const moreLine = page.locator(`${CUR} [aria-label="1 weitere in Nachmittagsschicht zeigen"]`);
    const more = await boxOf(moreLine);
    const still = await rects(page, ['vor', 'q1', 'zeit', 'p1', 'p4']);
    const r = await rects(page, ['q1']);
    const from = { x: r.q1.x + 24, y: mid(r.q1).y };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await glide(page, from, { x: from.x, y: from.y + 12 }, 6);
    await ghostShows(page);
    // over „+ 1 weitere“ of Wednesday's Nachmittagsschicht, resting
    const over = { x: more.x + more.width / 2, y: more.y + more.height / 2 };
    await glide(page, { x: from.x, y: from.y + 12 }, over, 24);
    await page.waitForTimeout(150);
    expect(await rects(page, ['p5']), 'not yet open after 150 ms').toEqual({});
    await expect(block(page, 'p5'), 'open after 350 ms').toBeVisible({ timeout: 2000 });
    await expect(page.locator(`${CUR} [aria-label="Nachmittagsschicht einklappen"]`)).toHaveCount(1);
    // the grid and every other section stand still (the card lies over the bands below)
    const now = await rects(page, ['vor', 'q1', 'zeit', 'p1', 'p4']);
    for (const id of ['vor', 'zeit', 'p1', 'p4']) expect(Math.max(Math.abs(now[id].x - still[id].x), Math.abs(now[id].y - still[id].y)), `${id} does not move`).toBeLessThanOrEqual(0.5);
    // over the open card onto the upper part of p5 (it stands right below p4, where „+ 1 weitere“ was): q1 takes its index, p5
    // moves down by q1's place and the gap (it may have begun already: the pointer rests where p5 appeared)
    const rest5 = still.p4.y + still.p4.h + GAP;
    await glide(page, over, { x: over.x, y: rest5 + 4 }, 16);
    await page.waitForTimeout(300);
    const dock = await shownDock(page);
    expect(dock, 'a landing place in the open card').not.toBeNull();
    expect(Math.abs((dock?.y ?? 0) - rest5), 'the place where p5 stood').toBeLessThanOrEqual(1);
    expect((await rects(page, ['p5'])).p5.y - rest5, 'p5 makes room by the place and the gap').toBeCloseTo((dock?.h ?? 0) + GAP, 0);
    await page.mouse.up();
    await expect.poll(() => placed(page, 'q1')).toEqual({ date: '2026-10-07', timeRangeId: 'tr-nachmittag', start: undefined });
    expect(await shownOrder(page, ['zeit', 'p1', 'p2', 'p3', 'p4', 'q1', 'p5']), 'it stands where the place was').toEqual(['zeit', 'p1', 'p2', 'p3', 'p4', 'q1', 'p5']);
    await reloadCalendar(page);
    await page.locator(`${CUR} [aria-label="2 weitere in Nachmittagsschicht zeigen"]`).click();
    expect(await shownOrder(page, ['zeit', 'p1', 'p2', 'p3', 'p4', 'q1', 'p5']), 'after a reload').toEqual(['zeit', 'p1', 'p2', 'p3', 'p4', 'q1', 'p5']);
  });

  test('the keyboard in a section: Space lifts the focused block, ↑ moves it one place, Enter puts it down – one undo entry; Space, ↓, Esc changes nothing', { tag: '@desktop' }, async ({ page }) => {
    await scene(page, sceneItems('2026-10-08'));
    await expect(block(page, 'p3')).toBeVisible();
    const cells0 = await storedCells(page);
    const rest = await rects(page, SHOWN);
    await block(page, 'p3').focus();
    await page.keyboard.press('Space');
    await expect(block(page, 'p3'), 'lifted by the keyboard').toHaveAttribute('data-traylifted', 'true');
    await page.keyboard.press('ArrowUp');
    const step = rest.p2.h + GAP;
    await expectAt(page, { p3: at(rest.p2), p2: at(rest.p2, rest.p3.h + GAP), p1: at(rest.p1), p4: at(rest.p4) }, 'one place up: p2 moves down');
    expect(step).toBeGreaterThan(20);
    await page.keyboard.press('Enter');
    await expect(block(page, 'p3')).not.toHaveAttribute('data-traylifted', 'true');
    expect(await shownOrder(page, ['zeit', 'p1', 'p2', 'p3', 'p4']), 'put down').toEqual(['zeit', 'p1', 'p3', 'p2', 'p4']);
    await expect.poll(async () => (await storedCells(page))['col-3']).toEqual(['p3']);
    expectBoardKept(cells0, await storedCells(page), 'p3', 'col-3', ['p1', 'p3', 'p2', 'p4', 'p5']);
    // Space, ↓, Esc: back, nothing stored
    const cells1 = await storedCells(page);
    await block(page, 'p3').focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');
    await expect(block(page, 'p3')).not.toHaveAttribute('data-traylifted', 'true');
    expect(await shownOrder(page, ['zeit', 'p1', 'p2', 'p3', 'p4']), 'Esc: nothing moved').toEqual(['zeit', 'p1', 'p3', 'p2', 'p4']);
    expect(await storedCells(page)).toEqual(cells1);
    // one undo entry: Strg+Z takes the sort back
    await page.keyboard.press('Control+z');
    await expect.poll(async () => shownOrder(page, ['zeit', 'p1', 'p2', 'p3', 'p4'])).toEqual(['zeit', 'p1', 'p2', 'p3', 'p4']);
    expect(await storedCells(page)).toEqual(cells0);
  });
});

// r14-ks (E22, Robin N236, ADR 0024; L-78): at the iPad a block is held at its body and lifts by the hold – no grip any more (before
// the grip stood at the block's right end, shown by a tap at a narrow one)
test.describe('kalender-sortieren – Sortieren am iPad (Halten, Touch)', { tag: ['@kalender'] }, () => {
  test('day view, two columns: held at its body a block lands at index 0 and at the end, the same after a reload', { tag: '@ipad' }, async ({ page }) => {
    await scene(page, sceneItems('2026-10-09'));
    await page.getByRole('button', { name: 'Tag', exact: true }).click();
    // r14-ka2 (E15, L-78): the day at 820 keeps 527 px beside the tray – the bar stands beside it now; shut here, the day keeps the
    // whole width of the case (before the tray was the row at the top). Nachbesserung (R14-KA2-B1): the bar comes with the view's
    // commit – wait for it, then shut it (a count 45 ms after the click found none and skipped the shutting)
    await expect(page.locator(`${SCENE} [data-calside="open"]`), 'the bar beside the day (E15)').toHaveCount(1);
    await page.locator(SCENE).getByRole('button', { name: 'Ablage einklappen', exact: true }).filter({ visible: true }).first().tap();
    await expect(page.locator(`${SCENE} [data-calside="open"]`)).toHaveCount(0);
    await page.waitForTimeout(450);
    await expect(block(page, 'p5')).toBeVisible();
    const ids = ['zeit', ...SORTABLE];
    const byGrip = async (id: string, to: (r: Record<string, Rect>) => Point) => {
      const b = block(page, id);
      await expect(b.locator('[aria-label="Ziehen"]'), 'no grip').toHaveCount(0);
      const from = await holdPointOf(b);
      const r = await rects(page, ids);
      await touchDrag(page, from, to(r), { steps: 24, hold: true });
      await expect.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].every((e) => Number(getComputedStyle(e).opacity) <= 0.05))).toBe(true);
      await page.waitForTimeout(400);
    };
    // p4 held at its body onto the left part of p1's cell → index 0
    await byGrip('p4', (r) => ({ x: r.p1.x + 10, y: mid(r.p1).y }));
    expect(await shownOrder(page, ids), 'index 0').toEqual(['zeit', 'p4', 'p1', 'p2', 'p3', 'p5']);
    await byGrip('p1', (r) => ({ x: r.p5.x + r.p5.w - 12, y: r.p5.y + r.p5.h + 16 }));
    expect(await shownOrder(page, ids), 'the end').toEqual(['zeit', 'p4', 'p2', 'p3', 'p5', 'p1']);
    await reloadCalendar(page);
    await page.getByRole('button', { name: 'Tag', exact: true }).click();
    await expect(block(page, 'p1')).toBeVisible();
    expect(await shownOrder(page, ids), 'after a reload').toEqual(['zeit', 'p4', 'p2', 'p3', 'p5', 'p1']);
  });

  // Nachbesserung r14-ka2 (R14-KA2-B1; E15 – the bar beside the day is the default at 820 now): sorting beside the open bar – the
  // day is 527 px wide; r14-ks: the block held at its body without a tap first (a tap opens the detail card in the middle)
  test('day view beside the open bar (E15): held at its body a block lands at index 0 and at the end, the same after a reload', { tag: '@ipad' }, async ({ page }) => {
    await scene(page, sceneItems('2026-10-09'));
    await page.getByRole('button', { name: 'Tag', exact: true }).click();
    await expect(page.locator(`${SCENE} [data-calside="open"]`), 'the bar beside the day (E15)').toHaveCount(1);
    await expect(block(page, 'p5')).toBeVisible();
    await page.waitForTimeout(450);
    const ids = ['zeit', ...SORTABLE];
    const bar = await boxOf(page.locator(`${SCENE} [data-calside="open"]`));
    const byGrip = async (id: string, to: (r: Record<string, Rect>) => Point) => {
      await expect(block(page, id).locator('[aria-label="Ziehen"]'), 'no grip').toHaveCount(0);
      const g = await holdPointOf(block(page, id));
      expect(g.x, 'the block right of the bar').toBeGreaterThan(bar.x + bar.width);
      const r = await rects(page, ids);
      await touchDrag(page, g, to(r), { steps: 24, hold: true });
      await expect.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].every((e) => Number(getComputedStyle(e).opacity) <= 0.05))).toBe(true);
      await page.waitForTimeout(400);
    };
    await byGrip('p4', (r) => ({ x: r.p1.x + 10, y: mid(r.p1).y }));
    expect(await shownOrder(page, ids), 'index 0').toEqual(['zeit', 'p4', 'p1', 'p2', 'p3', 'p5']);
    await byGrip('p1', (r) => ({ x: r.p5.x + r.p5.w - 12, y: r.p5.y + r.p5.h + 16 }));
    expect(await shownOrder(page, ids), 'the end').toEqual(['zeit', 'p4', 'p2', 'p3', 'p5', 'p1']);
    await reloadCalendar(page);
    await page.getByRole('button', { name: 'Tag', exact: true }).click();
    await expect(block(page, 'p1')).toBeVisible();
    expect(await shownOrder(page, ids), 'after a reload').toEqual(['zeit', 'p4', 'p2', 'p3', 'p5', 'p1']);
  });

  // R13-KD6B-B6: „Ganztägig“ held at the item (r14-ks: no grip) – two side by side in the day view swap their places, the same
  // after a reload
  test('R13-KD6B-B6: day view, „Ganztägig“: held at its body the first item lands after the second, the same after a reload', { tag: '@ipad' }, async ({ page }) => {
    n = 0;
    await scene(page, [
      { ...item('a1', 'col-3', 'Sport ganztägig', { date: '2026-10-09' }), sortKey: 'a1' },
      { ...item('a2', 'col-1', 'Projekt ganztägig', { date: '2026-10-09' }), sortKey: 'a2' },
    ]);
    await page.getByRole('button', { name: 'Tag', exact: true }).click();
    await expect(block(page, 'a2')).toBeVisible();
    await page.waitForTimeout(400);
    const ids = ['a1', 'a2'];
    expect(await shownOrder(page, ids)).toEqual(ids);
    // a1 (the left one) held at its body onto the right part of a2: the end
    const b = block(page, 'a1');
    await expect(b.locator('[aria-label="Ziehen"]'), 'no grip').toHaveCount(0);
    const g = await holdPointOf(b);
    const r = await rects(page, ids);
    let label = '';
    await touchDrag(page, g, { x: r.a2.x + r.a2.w - 60, y: mid(r.a2).y }, {
      steps: 24,
      hold: true,
      during: async () => {
        await page.waitForTimeout(200);
        label = (await page.locator('[data-dragghost]').first().textContent()) ?? '';
      },
    });
    await expect.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].every((e) => Number(getComputedStyle(e).opacity) <= 0.05))).toBe(true);
    await page.waitForTimeout(400);
    expect(label, 'the ghost names its day').toContain('Fr 9. · ganztägig');
    expect(await shownOrder(page, ids), 'drawn after a2').toEqual(['a2', 'a1']);
    await expect.poll(async () => (await placed(page, 'a1'))?.date).toBe('2026-10-09');
    await reloadCalendar(page);
    await page.getByRole('button', { name: 'Tag', exact: true }).click();
    await expect(block(page, 'a2')).toBeVisible();
    expect(await shownOrder(page, ids), 'after a reload').toEqual(['a2', 'a1']);
  });
});
