// r13-kd6a (Auftrag runde13-kalender, Paket KD6a „Sortieren in der Ablage“; Durchsicht KV-12, part „Ablage“): a tray chip sorts
// within its column group – the group IS its board cell (week × column), the drop changes its sortKey.
// - desktop 1440 (the tray as the sidebar; a column group is a stack):
//   · a chip drawn down its group takes the slots in turn: the neighbours it passes move up by its height plus the gap, it stands
//     dimmed in its new place (± 1 px after the spring) with the insertion mark (2 px in the column's colour) before it and the label
//     „Hier einsortieren“; back above the group everything rests („Bleibt an seinem Platz“); the other group never moves; while it
//     is drawn the calendar, its columns and the chips render 0 times (counter-check: the hover after the release renders a chip);
//   · drops at index 0, in the middle and at the end: each lands where it was shown, the chips stand at the new rest without a
//     jump, and the board cell (and the stored order, with a placed item of the cell keeping its place) shows the same order;
//   · the keyboard: Space lifts the focused chip, ↑ moves it (0 renders per step), Enter puts it down; Space, ↓, Esc changes nothing;
//   · a long group: drawn to the sidebar's bottom edge the sidebar scrolls along and the chip lands at the group's end
//     (R13-KD6A-B3).
// - iPad (the row at the top; the groups one after another in one wrapping row): a chip drawn by its grip to the right along its
//   group – its neighbours move left into its place, the mark stands before the landing place, the other group stays; let go there
//   it lands in that place; another one drawn to the front lands at index 0, a third one drawn past the last chip lands at the
//   group's end (R13-KD6A-B5).
// - tablet 1024 (the folded row with „+ n weitere“): a chip lifted by the keys whose group runs into the hidden lines unfolds the
//   row, so carried to the group's end it stays in view and lands there (R13-KD6A-B4).
// Test data: the items are replaced in the database (scene); the seed's columns stay. Week KW 41, today Fr 9 Oct 2026.
// `KD6A_BILDER=<folder>`: pictures of the changed spots (sidebar with the mark at slot 2, the row with the mark, the keyboard lift).

import type { CDPSession, Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, holdUntilLifted, installRenderCounter, type Point, readRenderCount, startRenderCount, test } from './fixtures';

const SEED = '/calendar?seed=42&weeks=2&cols=4&perCell=3';
const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
/** The sidebar's gap between a group's chips and the row's gap between chips (TrayChip.tsx TRAY_GAP). */
const GAP = 6;
const BILDER = process.env.KD6A_BILDER ?? '';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

let n = 0;
const item = (id: string, columnId: string, title: string, extra: object = {}) => ({ id, title, columnId, week: W41, sortKey: `a${(++n).toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });

/** Five chips of one column (similar titles, so similar widths) and two of another, all in the tray of KW 41. */
const GROUP = ['s1', 's2', 's3', 's4', 's5'];
const OTHER = ['o1', 'o2'];
const TRAY_ITEMS = () => {
  n = 0;
  return [...GROUP.map((id, k) => item(id, 'col-1', `Aufgabe ${k + 1}`)), ...OTHER.map((id, k) => item(id, 'col-3', `Sport ${k + 1}`))];
};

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

const chip = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-itemid="${id}"][aria-label$=", Ablage"]`);

/** The shown rectangles (layout + transform) of the chips by id. */
async function rects(page: Page, ids: readonly string[]): Promise<Record<string, Rect>> {
  return page.evaluate(
    ({ scene: s, list }) => {
      const out: Record<string, { x: number; y: number; w: number; h: number }> = {};
      for (const id of list) {
        const el = document.querySelector(`${s} [data-itemid="${id}"][aria-label$=", Ablage"]`);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        out[id] = { x: r.left, y: r.top, w: r.width, h: r.height };
      }
      return out;
    },
    { scene: SCENE, list: ids },
  );
}

/** The insertion mark at `id` (TrayChip data-traymark): its rectangle and opacity. */
async function markOf(page: Page, id: string): Promise<(Rect & { opacity: number }) | null> {
  return page.evaluate(
    ({ scene: s, id: chipId }) => {
      const el = document.querySelector<HTMLElement>(`${s} [data-traymark="${chipId}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height, opacity: Number(getComputedStyle(el).opacity) };
    },
    { scene: SCENE, id },
  );
}

/** Polls until every chip stands at its expected top-left (± 1 px; the springs have settled). */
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

/** The ids in the order the chips stand now: top to bottom, then left to right (a stack and a wrapping row alike). */
async function shownOrder(page: Page, ids: readonly string[]): Promise<string[]> {
  const now = await rects(page, ids);
  return ids.filter((id) => now[id]).sort((a, b) => Math.round(now[a].y - now[b].y) || now[a].x - now[b].x);
}

/** Moves the pressed mouse from `a` to `b` in `steps` events of one frame each. */
async function glide(page: Page, a: Point, b: Point, steps: number): Promise<void> {
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps);
    await page.waitForTimeout(16);
  }
}

/** No ghost on the screen any more (the landing has finished and the drag cleaned up). */
async function ghostGone(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].every((g) => Number(getComputedStyle(g).opacity) < 0.05)), { message: 'the ghost has landed' }).toBe(true);
}

/** A mouse drag of chip `id` (pressed at x + 40 and its middle) in the sidebar to the height `toY` of its middle, then let go. */
async function dragTo(page: Page, id: string, toY: number): Promise<void> {
  const r = (await rects(page, [id]))[id];
  const press = { x: r.x + 40, y: mid(r) };
  await page.mouse.move(press.x, press.y);
  await page.mouse.down();
  const lifted = { x: press.x, y: press.y + (toY > press.y ? 18 : -18) };
  await glide(page, press, lifted, 6);
  await glide(page, lifted, { x: press.x, y: toY }, 20);
  await page.waitForTimeout(150);
  await page.mouse.up();
  await ghostGone(page);
}

const at = (r: Rect, dy = 0, dx = 0) => ({ x: r.x + dx, y: r.y + dy });
const mid = (r: Rect) => r.y + r.h / 2;
/** The stack's rest places of `order` from the group's first chip (all chips of one height here). */
const stackAt = (order: readonly string[], top: Rect) => Object.fromEntries(order.map((id, k) => [id, { x: top.x, y: top.y + k * (top.h + GAP) }]));

test.describe('r13-kd6a – Sortieren in der Ablage (Seitenleiste, Maus 1440)', { tag: ['@kalender'] }, () => {
  test('a chip drawn down its group takes slot after slot: the neighbours move up by its height plus the gap, the mark and the label show the place, the other group stays; 0 renders per drag frame (counter-check: hover)', { tag: '@desktop' }, async ({ page }) => {
    await installRenderCounter(page, ['Calendar', 'Body', 'AllDay', 'Header', 'Block', 'TrayChipImpl']);
    await scene(page, TRAY_ITEMS());
    await expect(page.locator(`${SCENE} [data-calside="open"]`)).toHaveCount(1);
    await expect(chip(page, 's5')).toBeVisible();
    const rest = await rects(page, [...GROUP, ...OTHER]);
    // a stack: one below the other with the gap
    for (let k = 1; k < GROUP.length; k++) expect(Math.abs(rest[GROUP[k]].y - (rest[GROUP[k - 1]].y + rest[GROUP[k - 1]].h + GAP))).toBeLessThanOrEqual(1);
    const src = rest.s1;
    const step = src.h + GAP;
    // press, lift with 6 moves of 3 px straight down (the ghost's middle stays at the pointer's height: pressed at the chip's
    // middle; 18 px stay short of the next middle plus the dead zone, 42 px) – the lift renders (ghost, dimmed source), so the
    // count starts once the ghost shows
    const press = { x: src.x + 40, y: mid(src) };
    await page.mouse.move(press.x, press.y);
    await page.mouse.down();
    const lifted = { x: press.x, y: press.y + 18 };
    await glide(page, press, lifted, 6);
    await expect.poll(() => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].some((g) => Number(getComputedStyle(g).opacity) > 0.05)), 'the ghost shows').toBe(true);
    await page.waitForTimeout(300);
    await expectAt(page, Object.fromEntries([...GROUP, ...OTHER].map((id) => [id, at(rest[id])])), 'lifted: slot 0, all rest');
    await expect(page.getByText('Bleibt an seinem Platz').first(), 'the label over its own place').toBeVisible();
    expect((await markOf(page, 's1'))?.opacity, 'no mark at its own place').toBe(0);
    expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThan(10);

    // past the middle of s3 (12 px beyond it, the dead zone is 4): slot 2 – s2 and s3 move up, s1 stands where s3 stood
    const p2 = { x: press.x, y: mid(rest.s3) + 12 };
    await glide(page, lifted, p2, 16);
    await expectAt(page, { s1: at(rest.s3), s2: at(rest.s2, -step), s3: at(rest.s3, -step), s4: at(rest.s4), s5: at(rest.s5), o1: at(rest.o1), o2: at(rest.o2) }, 'slot 2');
    // the mark: 2 px in the gap right above the landing place (drawn down: before it), as wide as the chip, fully shown
    const mark = await markOf(page, 's1');
    expect(mark, 'the mark at the source').not.toBeNull();
    expect(mark?.opacity).toBe(1);
    expect(Math.abs((mark?.h ?? 0) - 2)).toBeLessThanOrEqual(0.5);
    expect(Math.abs((mark?.y ?? 0) + 1 - (rest.s3.y - GAP / 2))).toBeLessThanOrEqual(1);
    expect(Math.abs((mark?.w ?? 0) - rest.s3.w)).toBeLessThanOrEqual(1);
    await expect(page.getByText('Hier einsortieren').first(), 'the label while it moves').toBeVisible();
    const atSlot2 = await readRenderCount(page);
    if (BILDER) {
      const top = Math.min(rest.s1.y, rest.o1.y) - 40;
      const bottom = Math.max(rest.s5.y + rest.s5.h, rest.o2.y + rest.o2.h) + 12;
      await page.screenshot({ path: `${BILDER}/nachher-sortieren-seitenleiste.png`, clip: { x: Math.max(0, rest.s1.x - 16), y: Math.max(0, top), width: rest.s1.w + 80, height: bottom - top } });
    }
    // below the group's end: the last slot
    const p4 = { x: press.x, y: rest.s5.y + rest.s5.h + 20 };
    await glide(page, p2, p4, 16);
    await expectAt(page, { s1: at(rest.s5), s2: at(rest.s2, -step), s3: at(rest.s3, -step), s4: at(rest.s4, -step), s5: at(rest.s5, -step), o1: at(rest.o1), o2: at(rest.o2) }, 'last slot');
    const atEnd = await readRenderCount(page);
    // back above the group: every chip rests
    const p0 = { x: press.x, y: rest.s1.y - 10 };
    await glide(page, p4, p0, 24);
    await expectAt(page, Object.fromEntries([...GROUP, ...OTHER].map((id) => [id, at(rest[id])])), 'slot 0 = rest');
    const during = await readRenderCount(page);
    console.log(JSON.stringify({ atSlot2, atEnd, during }));
    expect(during, `renders while the chip sorts ${JSON.stringify(during)}`).toEqual({ Calendar: 0, Body: 0, AllDay: 0, Header: 0, Block: 0, TrayChipImpl: 0, commits: during.commits });

    await page.mouse.up();
    await page.waitForTimeout(400);
    await expectAt(page, Object.fromEntries([...GROUP, ...OTHER].map((id) => [id, at(rest[id])])), 'let go at its own place: nothing moves');
    expect(await storedOrder(page, 'col-1')).toEqual(GROUP);
    // counter-check in the same window: the hover of a chip renders that chip
    await page.mouse.move(rest.s3.x + 40, mid(rest.s3));
    await expect.poll(async () => (await readRenderCount(page)).TrayChipImpl, 'the hover renders the chip (counter-check)').toBeGreaterThan(0);
  });

  test('drops at index 0, in the middle and at the end land where they were shown; the board cell shows the same order and a placed item keeps its place', { tag: '@desktop' }, async ({ page }) => {
    // P: an item of the same cell placed on Tuesday (not in the tray), its key between s2 and s3
    const items = [...TRAY_ITEMS(), { ...item('P', 'col-1', 'Am Dienstag', { date: '2026-10-06' }), sortKey: 'a02V' }];
    await scene(page, items);
    await expect(chip(page, 's5')).toBeVisible();
    const rest = await rects(page, [...GROUP, ...OTHER]);
    const top = rest.s1;
    // index 0: s3 drawn above s1's middle (its band reaches its height plus the gap above the group)
    await dragTo(page, 's3', top.y + 4);
    await expectAt(page, stackAt(['s3', 's1', 's2', 's4', 's5'], top), 'index 0: s3 first, the others below');
    expect(await storedOrder(page, 'col-1')).toEqual(['s3', 's1', 's2', 'P', 's4', 's5']);
    // the middle: s1 (now second) drawn past the middle of s2 (now third) – slot 2
    await dragTo(page, 's1', top.y + 2 * (top.h + GAP) + top.h / 2 + 12);
    await expectAt(page, stackAt(['s3', 's2', 's1', 's4', 's5'], top), 'the middle: s1 third');
    expect(await storedOrder(page, 'col-1'), 'right before its new successor s4: the placed P stays where it was').toEqual(['s3', 's2', 'P', 's1', 's4', 's5']);
    // the end: s3 (first) drawn below the last chip
    await dragTo(page, 's3', top.y + 4 * (top.h + GAP) + top.h + 20);
    await expectAt(page, stackAt(['s2', 's1', 's4', 's5', 's3'], top), 'the end: s3 last');
    expect(await storedOrder(page, 'col-1')).toEqual(['s2', 'P', 's1', 's4', 's5', 's3']);
    // the other group never moved
    await expectAt(page, { o1: at(rest.o1), o2: at(rest.o2) }, 'the other group');
    // the board cell (KW 41, the same column): the same order of the tray's chips
    await gotoReady(page, '/');
    await expect
      .poll(
        () =>
          page.evaluate(
            ({ week, ids }) => {
              const cards = [...document.querySelectorAll<HTMLElement>(`[data-tabscene="active"] [data-boardweek="${week}"] [data-itemid][data-inline="1"]`)].filter((c) => ids.includes(c.dataset.itemid ?? ''));
              return cards.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((c) => c.dataset.itemid);
            },
            { week: W41, ids: GROUP },
          ),
        { message: 'the board cell shows the order of the tray' },
      )
      .toEqual(['s2', 's1', 's4', 's5', 's3']);
  });

  test('the keyboard: Space lifts the focused chip, ↑ moves it one place (0 renders per step), Enter puts it down; Space, ↓, Esc changes nothing', { tag: '@desktop' }, async ({ page }) => {
    await installRenderCounter(page, ['Calendar', 'Body', 'AllDay', 'Header', 'Block', 'TrayChipImpl']);
    await scene(page, TRAY_ITEMS());
    await expect(chip(page, 's5')).toBeVisible();
    const rest = await rects(page, [...GROUP, ...OTHER]);
    const step = rest.s1.h + GAP;
    await chip(page, 's5').focus();
    await page.keyboard.press('Space');
    await expect(chip(page, 's5'), 'lifted by the keyboard').toHaveAttribute('data-traylifted', 'true');
    await expect(page.getByText('Gehoben – Pfeile verschieben').first(), 'the hint like the board').toBeVisible();
    expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThan(10);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expectAt(page, { s5: at(rest.s3), s3: at(rest.s3, step), s4: at(rest.s4, step), s1: at(rest.s1), s2: at(rest.s2), o1: at(rest.o1) }, 'two places up: s3 and s4 move down');
    const steps = await readRenderCount(page);
    expect(steps, `renders per step ${JSON.stringify(steps)}`).toEqual({ Calendar: 0, Body: 0, AllDay: 0, Header: 0, Block: 0, TrayChipImpl: 0, commits: steps.commits });
    // moved up: the mark after its landing place (in the gap below it), so it stays clear of where it came from
    const mark = await markOf(page, 's5');
    expect(mark?.opacity, 'the mark shows the place').toBe(1);
    expect(Math.abs((mark?.y ?? 0) + 1 - (rest.s3.y + rest.s3.h + GAP / 2))).toBeLessThanOrEqual(1);
    if (BILDER) {
      await page.screenshot({ path: `${BILDER}/nachher-tastatur.png`, clip: { x: Math.max(0, rest.s1.x - 8), y: Math.max(0, rest.s2.y - 8), width: rest.s1.w + 16, height: 3 * step + 16 } });
    }
    await page.keyboard.press('Enter');
    await expect(chip(page, 's5')).not.toHaveAttribute('data-traylifted', 'true');
    await expectAt(page, stackAt(['s1', 's2', 's5', 's3', 's4'], rest.s1), 'put down in the third place');
    expect(await storedOrder(page, 'col-1')).toEqual(['s1', 's2', 's5', 's3', 's4']);
    await expect(chip(page, 's5'), 'the focus stays on the chip').toBeFocused();
    // Space, ↓, Esc: back to its place, nothing stored
    await page.keyboard.press('Space');
    await expect(chip(page, 's5')).toHaveAttribute('data-traylifted', 'true');
    await page.keyboard.press('ArrowDown');
    await expectAt(page, { s5: at(rest.s4), s3: at(rest.s3) }, 'one place down');
    await page.keyboard.press('Escape');
    await expect(chip(page, 's5')).not.toHaveAttribute('data-traylifted', 'true');
    await expectAt(page, stackAt(['s1', 's2', 's5', 's3', 's4'], rest.s1), 'Esc: back');
    expect(await storedOrder(page, 'col-1')).toEqual(['s1', 's2', 's5', 's3', 's4']);
  });

  test('a long group: drawn to the sidebar’s bottom edge the sidebar scrolls along, the chip lands at the group’s end (R13-KD6A-B3)', { tag: '@desktop' }, async ({ page }) => {
    n = 0;
    const ids = Array.from({ length: 26 }, (_, k) => `L${(k + 1).toString().padStart(2, '0')}`);
    await scene(page, ids.map((id, k) => item(id, 'col-1', `Lange Gruppe ${k + 1}`)));
    await expect(chip(page, 'L01')).toBeVisible();
    // the sidebar's scroll container: the element in the open sidebar that scrolls
    const viewOf = () =>
      page.evaluate(() => {
        const side = document.querySelector('[data-tabscene="active"] [data-calside="open"]');
        const el = side ? [...side.querySelectorAll<HTMLElement>('*')].find((e) => e.scrollHeight > e.clientHeight + 20 && getComputedStyle(e).overflowY !== 'visible') : undefined;
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, scroll: el.scrollTop, max: el.scrollHeight - el.clientHeight };
      });
    const view = await viewOf();
    expect(view, 'the sidebar scrolls (the group is longer than it)').not.toBeNull();
    const first = (await rects(page, ['L01'])).L01;
    const press = { x: first.x + 40, y: mid(first) };
    await page.mouse.move(press.x, press.y);
    await page.mouse.down();
    await glide(page, press, { x: press.x, y: press.y + 18 }, 6);
    // into the bottom zone of the sidebar (20 px above its edge) and hold there until it has scrolled to its end
    const zone = { x: press.x, y: (view?.bottom ?? 0) - 20 };
    await glide(page, { x: press.x, y: press.y + 18 }, zone, 30);
    // r14-kr2 (E57, L-78 with N310): under the group stand the groups of the columns without elements – the auto-scroll ends with the
    // sorting chip's own group (16 px under its last chip, as at the list's end before), it never runs on over the others
    const groupEnd = async () => {
      const g = await boxOf(page.locator(`${SCENE} [data-calside="open"] [data-traygroup="col-1"]`));
      return g.y + g.height;
    };
    const under = (view?.bottom ?? 0) - 16;
    expect(await groupEnd(), 'the group reaches far below the sidebar').toBeGreaterThan(under + 100);
    await expect.poll(groupEnd, { message: 'the sidebar scrolls along to the group’s end', timeout: 8000 }).toBeLessThanOrEqual(under + 1);
    await page.waitForTimeout(300);
    expect(await groupEnd(), 'and no further').toBeGreaterThanOrEqual(under - 1);
    expect((await viewOf())?.scroll ?? 0, 'the empty groups below stay below').toBeLessThan((view?.max ?? 0) - 1);
    await page.waitForTimeout(200);
    await page.mouse.up();
    await ghostGone(page);
    expect(await storedOrder(page, 'col-1')).toEqual([...ids.slice(1), 'L01']);
    // it stands last in the group, right below the chip before it
    const end = await rects(page, ['L01', 'L26']);
    expect(Math.abs(end.L01.y - (end.L26.y + end.L26.h + GAP))).toBeLessThanOrEqual(1);
  });
});

/** Touch through CDP: start, move in `steps` frames to `to`. */
async function touchMove(cdp: CDPSession, page: Page, from: Point, to: Point, steps: number): Promise<void> {
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps, id: 1 }] });
    await page.waitForTimeout(16);
  }
}

/**
 * A touch drag of chip `id` held at its left part (r14-ks, E22, L-78: no grip any more – the hold lifts it) down its group to y `toY`
 * (its own x), then let go and wait for the landing.
 */
async function gripDrag(page: Page, id: string, toY: number, look?: () => Promise<void>): Promise<void> {
  const g = await boxOf(chip(page, id));
  const from = { x: g.x + 20, y: g.y + g.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
    expect(await holdUntilLifted(page), 'the hold lifts the chip').toBe(true);
    const lifted = { x: from.x, y: from.y + (toY > from.y ? 6 : -6) };
    await touchMove(cdp, page, from, lifted, 4);
    await page.waitForTimeout(200);
    await touchMove(cdp, page, lifted, { x: from.x, y: toY }, 16);
    if (look) await look();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
  await ghostGone(page);
}

// r14-ka2 (E15, L-78): at the iPad upright and at 1024 the tray is the drawer – its groups stack as in the bar and a chip sorts in
// its group up and down (by the grip at the touch, by the keys); the drawer stays open while it sorts (GESTURE.drawerAwayX: only a
// sideways drag lets it glide away). Überholt: „Sortieren in der Ablage (Zeile oben, iPad am Griff)“ and „in der eingeklappten
// Zeile (Tablet, Tasten)“ – the row at the top with its groups one after another and its hidden lines („+ n weitere“) is gone.
test.describe('r13-kd6a – Sortieren in der Schublade (iPad am Griff, Tablet mit Tasten)', { tag: ['@kalender'] }, () => {
  test('a chip drawn by its grip down its group in the drawer: its neighbour moves up, it lands there, the other group stays; the drawer stays open', { tag: '@ipad' }, async ({ page }) => {
    await scene(page, TRAY_ITEMS());
    await page.locator(SCENE).getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ }).filter({ visible: true }).first().tap();
    await expect(page.locator(`${SCENE} [data-caldrawer="open"]`)).toHaveCount(1);
    await page.waitForTimeout(400);
    await expect(chip(page, 's1')).toBeVisible();
    const rest = await rects(page, [...GROUP, ...OTHER]);
    // the group stands one below the other with the gap
    for (let k = 1; k < GROUP.length; k++) expect(Math.abs(rest[GROUP[k]].y - (rest[GROUP[k - 1]].y + rest[GROUP[k - 1]].h + GAP))).toBeLessThanOrEqual(1);
    await expect(chip(page, 's1').locator('[aria-label="Ziehen"]'), 'no grip (r14-ks)').toHaveCount(0);
    // the point 10 px past the middle of s2: slot 1 – s2 moves up by s1's height plus the gap
    const shift = rest.s1.h + GAP;
    await gripDrag(page, 's1', rest.s2.y + rest.s2.h / 2 + 10, async () => {
      await expectAt(page, { s2: at(rest.s2, -shift), s3: at(rest.s3), o1: at(rest.o1), o2: at(rest.o2) }, 'slot 1 in the drawer');
      await expect(page.locator(`${SCENE} [data-caldrawer="open"]`), 'the drawer stays while the chip sorts in it').toHaveCount(1);
    });
    expect(await storedOrder(page, 'col-1')).toEqual(['s2', 's1', 's3', 's4', 's5']);
    await expect.poll(() => shownOrder(page, GROUP), { message: 'the drawer shows the stored order' }).toEqual(['s2', 's1', 's3', 's4', 's5']);
    await expect(page.locator(`${SCENE} [data-caldrawer="open"]`)).toHaveCount(1);
  });
});

test.describe('r13-kd6a – Sortieren in der Schublade mit Tasten (Tablet 1024)', { tag: ['@kalender'] }, () => {
  test('a chip of the drawer lifted by the keys: ↓ carries it one place, Enter puts it down there; the drawer stays open', { tag: '@tablet' }, async ({ page }) => {
    await scene(page, TRAY_ITEMS());
    await page.locator(SCENE).getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ }).filter({ visible: true }).first().click();
    await expect(page.locator(`${SCENE} [data-caldrawer="open"]`)).toHaveCount(1);
    await page.waitForTimeout(400);
    await chip(page, 's1').focus();
    await page.keyboard.press('Space');
    await expect(chip(page, 's1')).toHaveAttribute('data-traylifted', 'true');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(chip(page, 's1')).not.toHaveAttribute('data-traylifted', 'true');
    expect(await storedOrder(page, 'col-1')).toEqual(['s2', 's1', 's3', 's4', 's5']);
    await expect(page.locator(`${SCENE} [data-caldrawer="open"]`)).toHaveCount(1);
  });
});
