// r13-w5 (Auftrag runde13-wiederholungen, Paket W5 · Routinen im Kalender). Anlauf (the riskiest piece for the early review) –
// - routine days as computed entries: a daily routine without a time stands in the all-day row on all seven days of the week, one
//   with a clock time in the hour grid as tall as its duration; the week item of a routine with points is not in the tray;
// - the circle of a routine day checks that day: the same day entry (`<seriesId>~<date>`) as the board's point, undo takes it back;
//   a future day's circle only shows its state;
// - moving within the week (W-E10): an all-day day onto another day of its week, a timed day to another day and hour (landing
//   ± 1 px), one undo entry; over the week's edge (3-day view across two weeks) it springs back with a toast;
// - no render of blocks, day columns or the calendar per drag frame while a routine day is dragged over its week (counter case:
//   the drop renders), with the seed's three routines and the measuring load of twenty;
// - touch: at the iPad and on the phone the routine days stand in the calendar and their circle checks today.
// Main build (cases after the Anlauf's): the routine day's card with its actions (Abhaken, Diesen Tag auslassen, Als Termin, Details,
// Löschen … with three ways), „+ n weitere“ with ten routines and the row's height while paging before the routines began, the
// all-day row of a timed day's own week (R13-W5-B1: its own label and toast), „Ab hier übernehmen“ after a move to another time,
// the board's point of a moved day (it stays, „verschoben auf Do“), the keys D, Entf and Enter on a focused routine day,
// `Repeat` on a week item with one day; iPad: the card by a tap; phone: the card in the day view, the hold in the 3-day view moves a
// day (r14-ks: no grip).
// Test data: `?routines=3` – rt-1 … rt-3 daily since Monday 2026-09-14 without a time, past days checked by chance, today
// (Friday 2026-10-09, KW 41) open; `rt-t` (added per test) daily at 07:00–07:30 in „Interessen/Projekte“ (col-1).

import type { Locator, Page } from '@playwright/test';

import { kalenderModus } from './ansicht';
import { boxOf, expect, gotoReady, holdPointOf, mouseDrag, type Point, test, touchDrag } from './fixtures';

const SEED = '/calendar?seed=42&weeks=6&cols=2&perCell=3&routines=3';
const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const TODAY = '2026-10-09';
const W41_DAYS = ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10', '2026-10-11'];

const day = (page: Page, sid: string, key: string) => page.locator(`${CUR} [data-routineday="${sid}|${key}"]`);
const checkOf = (page: Page, sid: string, key: string) => page.locator(`${CUR} [data-checkfor="${sid}~${key}"]`);

type Rect = { x: number; y: number; width: number; height: number };

/** A stored day entry (IndexedDB) or undefined. */
async function storedDay(page: Page, id: string): Promise<Record<string, unknown> | undefined> {
  return page.evaluate(async (key) => {
    const db = await new Promise<IDBDatabase>((ok, bad) => {
      const req = indexedDB.open('boardy');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => bad(req.error);
    });
    const row = await new Promise<Record<string, unknown> | undefined>((ok) => {
      const r = db.transaction(['recurrence_days'], 'readonly').objectStore('recurrence_days').get(key);
      r.onsuccess = () => ok(r.result as Record<string, unknown> | undefined);
    });
    db.close();
    return row;
  }, id);
}

/** Puts rules into the database, then reloads (the specs of W2 to W4 write rules this way). */
async function addRule(page: Page, rule: Record<string, unknown>): Promise<void> {
  await page.evaluate(async (r) => {
    const db = await new Promise<IDBDatabase>((ok, bad) => {
      const req = indexedDB.open('boardy');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => bad(req.error);
    });
    await new Promise<void>((ok, bad) => {
      const tx = db.transaction(['recurrences'], 'readwrite');
      tx.objectStore('recurrences').put(r);
      tx.oncomplete = () => ok();
      tx.onerror = () => bad(tx.error);
    });
    db.close();
  }, rule);
  await page.reload();
}

const TIMED = { id: 'rt-t', seriesId: 'rt-t', title: 'Morgenlauf', columnId: 'col-1', counts: true, unit: 'day', every: 1, from: '2026-09-14', start: '07:00', end: '07:30', createdAt: 1, updatedAt: 1 };

/** The calendar with the seed's routines; the all-day row opened („+ n weitere“) so every day shows all its items. */
async function openCalendar(page: Page, url = SEED): Promise<void> {
  await gotoReady(page, url);
  await expect(page.locator(`${CUR} [data-routineday]`).first()).toBeVisible({ timeout: 60_000 });
  await openAllDay(page);
  await expect(day(page, 'rt-1', TODAY)).toHaveCount(1);
}

async function openAllDay(page: Page): Promise<void> {
  const more = page.locator(`${CUR} [role="button"][aria-label$="weitere ganztägig zeigen"]`).first();
  if ((await more.count()) > 0) {
    await more.click();
    await expect(page.locator(`${SCENE} [aria-label="Ganztägig einklappen"]`).first()).toBeVisible();
    await page.waitForTimeout(300);
  }
}

async function centre(loc: Locator): Promise<Point> {
  const b = await boxOf(loc);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** A point on the block's title (left part), clear of its circle at the right. */
async function grabPoint(loc: Locator): Promise<Point> {
  const b = await boxOf(loc);
  return { x: b.x + Math.min(24, b.width / 4), y: b.y + Math.min(10, b.height / 2) };
}

/** Hour height of the grid: the distance between two hour labels of the axis. */
async function hourHeight(page: Page): Promise<number> {
  const a = await boxOf(page.locator(SCENE).getByText('08:00', { exact: true }).first());
  const b = await boxOf(page.locator(SCENE).getByText('09:00', { exact: true }).first());
  return b.y - a.y;
}

/** Scrolls the day body (the scroll element around the visible page) to `top`. */
async function scrollBodyTo(page: Page, top: number): Promise<void> {
  await page.evaluate(
    ({ cur, y }) => {
      const pages = document.querySelectorAll(cur);
      let n = pages[pages.length - 1] as HTMLElement | null;
      while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
      if (n) n.scrollTop = y;
    },
    { cur: CUR, y: top },
  );
  await page.waitForTimeout(250);
}

async function hours(page: Page): Promise<void> {
  // r14-ka1 (requirement 5; L-78): in the head where it has room, on the phone in the menu „Ansicht“
  await kalenderModus(page, 'Stunden', { timeout: 60_000 });
  await page.waitForTimeout(400);
}

/** `W5_BILDER=<folder>`: pictures of the changed places for the evidence (cut-outs, light), nothing else changes. */
async function picture(page: Page, name: string, clip: Rect): Promise<void> {
  const dir = process.env.W5_BILDER;
  if (!dir) return;
  await page.screenshot({ path: `${dir}/${name}.png`, clip });
}

const inColumn = (r: Rect, column: Rect) => r.x + r.width / 2 > column.x && r.x + r.width / 2 < column.x + column.width;

test.describe('r13-w5 Anlauf: Routine-Tage im Kalender @desktop', { tag: ['@desktop', '@kalender'] }, () => {
  test('Ganztags-Zeile: eine tägliche Routine an allen sieben Tagen, Zustände nach heute; das Wochen-Kasterl nicht in der Ablage', async ({ page }) => {
    await openCalendar(page);
    for (const sid of ['rt-1', 'rt-2', 'rt-3']) {
      await expect(page.locator(`${CUR} [data-routineday^="${sid}|"]`)).toHaveCount(7);
      for (const date of W41_DAYS) await expect(day(page, sid, date)).toHaveCount(1);
    }
    // the states: today open, the weekend upcoming, the past done or missed (the seed checks by chance)
    await expect(day(page, 'rt-1', TODAY)).toHaveAttribute('data-daystate', 'open');
    await expect(day(page, 'rt-1', '2026-10-10')).toHaveAttribute('data-daystate', 'upcoming');
    await expect(day(page, 'rt-1', '2026-10-11')).toHaveAttribute('data-daystate', 'upcoming');
    for (const date of W41_DAYS.slice(0, 4)) expect(['done', 'missed']).toContain(await day(page, 'rt-1', date).getAttribute('data-daystate'));
    // every routine day stands in the all-day row of its own column: the seven of rt-1 in seven columns, one above the grid
    const boxes = await Promise.all(W41_DAYS.map((d) => boxOf(day(page, 'rt-1', d))));
    for (let i = 1; i < boxes.length; i++) expect(boxes[i].x, `column of ${W41_DAYS[i]}`).toBeGreaterThan(boxes[i - 1].x + boxes[i - 1].width - 1);
    // the week items with points are not in the tray (their days stand in the calendar); nothing else carries their ids
    for (const sid of ['rt-1', 'rt-2', 'rt-3']) await expect(page.locator(`${SCENE} [data-itemid="${sid}~2026-W41"]`)).toHaveCount(0);
    const first = boxes[0];
    const last = boxes[boxes.length - 1];
    await picture(page, 'ganztags-woche', { x: first.x - 70, y: first.y - 60, width: last.x + last.width - first.x + 80, height: 260 });
    // a missed day is grey: its stripe leaves the column's colour (the open day of today keeps it); a checked past day taken back
    // („Wieder offen“) is missed
    const thu = day(page, 'rt-1', '2026-10-08');
    if ((await thu.getAttribute('data-daystate')) === 'done') {
      await checkOf(page, 'rt-1', '2026-10-08').click();
      await expect(page.getByText('Wieder offen: Do 8. Okt', { exact: true }).first()).toBeVisible();
    }
    await expect(thu).toHaveAttribute('data-daystate', 'missed');
    const stripe = (loc: Locator) => loc.evaluate((el) => getComputedStyle(el).borderLeftColor);
    expect(await stripe(thu)).not.toBe(await stripe(day(page, 'rt-1', TODAY)));
    // R13-W5-B5: its fill is the quiet past tone, never the white surface (louder than the open days in the light theme)
    const fill = (loc: Locator) => loc.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await fill(thu)).not.toBe('rgb(255, 255, 255)');
    expect(await fill(thu)).not.toBe(await fill(day(page, 'rt-1', TODAY)));
  });

  test('Haken im Kalender: derselbe Tageseintrag wie der Punkt im Board, Rückgängig nimmt ihn zurück; künftig nur Anzeige', async ({ page }) => {
    await openCalendar(page);
    expect(await storedDay(page, `rt-1~${TODAY}`)).toBeUndefined();
    await checkOf(page, 'rt-1', TODAY).click();
    await expect(day(page, 'rt-1', TODAY)).toHaveAttribute('data-daystate', 'done');
    await expect(page.getByText('Erledigt', { exact: true }).first()).toBeVisible();
    await expect.poll(async () => typeof (await storedDay(page, `rt-1~${TODAY}`))?.doneAt).toBe('number');
    // a click on the circle selects nothing (no card, no ?item=)
    expect(new URL(page.url()).searchParams.get('item')).toBeNull();
    await expect(page.locator(`${SCENE} [data-detailcard]`)).toHaveCount(0);
    // undo takes it back (the entry stays, its doneAt goes – G2 no. 2)
    await page.keyboard.press('Control+z');
    await expect(day(page, 'rt-1', TODAY)).toHaveAttribute('data-daystate', 'open');
    await expect.poll(async () => (await storedDay(page, `rt-1~${TODAY}`))?.doneAt).toBeUndefined();
    // check again, then the board shows the same entry as its point of today
    await checkOf(page, 'rt-1', TODAY).click();
    await expect(day(page, 'rt-1', TODAY)).toHaveAttribute('data-daystate', 'done');
    await expect.poll(async () => typeof (await storedDay(page, `rt-1~${TODAY}`))?.doneAt).toBe('number');
    // the future: the circle shows the state and takes no press
    await expect(checkOf(page, 'rt-1', '2026-10-10')).toHaveCount(0);
    const sat = await boxOf(day(page, 'rt-1', '2026-10-10'));
    await page.mouse.click(sat.x + sat.width - 12, sat.y + Math.min(11, sat.height / 2));
    await page.waitForTimeout(300);
    await expect(day(page, 'rt-1', '2026-10-10')).toHaveAttribute('data-daystate', 'upcoming');
    expect(await storedDay(page, 'rt-1~2026-10-10')).toBeUndefined();
    await gotoReady(page, '/');
    await expect(page.locator(`${SCENE} [data-routinerows="rt-1|2026-W41"] [data-dot="${TODAY}"]`)).toHaveAttribute('data-dotstate', 'done');
  });

  test('Mit Uhrzeit im Stundenraster: Block so hoch wie seine Dauer; Verschieben auf Do 09:00 landet genau dort (± 1 px), Rückgängig zurück', async ({ page }) => {
    await gotoReady(page, SEED);
    await addRule(page, TIMED);
    await expect(day(page, 'rt-t', '2026-10-07')).toHaveCount(1, { timeout: 60_000 });
    await hours(page);
    await scrollBodyTo(page, 0);
    const h = await hourHeight(page);
    await scrollBodyTo(page, 6 * h);
    const wed = day(page, 'rt-t', '2026-10-07');
    const before = await boxOf(wed);
    expect(Math.abs(before.height - h / 2), `30 min = ${h / 2} px, ${before.height}`).toBeLessThanOrEqual(1);
    await expect(wed).toHaveAttribute('aria-label', /Morgenlauf, Routine, 07:00–07:30/);
    // Thursday's own day marks the column; two hours down = 09:00
    const thuColumn = await boxOf(day(page, 'rt-t', '2026-10-08'));
    const from = await grabPoint(wed);
    await mouseDrag(page, from, { x: thuColumn.x + (from.x - before.x), y: from.y + 2 * h }, { steps: 24 });
    await expect(page.locator('[data-dragghost]')).toHaveCount(0);
    await expect.poll(async () => (await storedDay(page, 'rt-t~2026-10-07'))?.movedDate).toBe('2026-10-08');
    const stored = await storedDay(page, 'rt-t~2026-10-07');
    expect({ start: stored?.movedStart, end: stored?.movedEnd }).toEqual({ start: '09:00', end: '09:30' });
    await expect(page.getByText('Nur Mi 7.10. geändert', { exact: true }).first()).toBeVisible();
    await page.waitForTimeout(500);
    const after = await boxOf(wed);
    expect(inColumn(after, thuColumn), 'now in Thursday').toBe(true);
    expect(Math.abs(after.y - (before.y + 2 * h)), `landing ${after.y} vs ${before.y + 2 * h}`).toBeLessThanOrEqual(1);
    await expect(wed).toHaveAttribute('aria-label', /09:00–09:30/);
    await picture(page, 'stundenraster-verschoben', { x: before.x - 70, y: before.y - 30, width: 3 * thuColumn.width + 80, height: 3 * h });
    // undo: back on Wednesday at 07:00
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await storedDay(page, 'rt-t~2026-10-07'))?.movedDate).toBeUndefined();
    await page.waitForTimeout(400);
    const back = await boxOf(wed);
    expect(Math.abs(back.x - before.x) <= 1 && Math.abs(back.y - before.y) <= 1, 'back at its place').toBe(true);
  });

  test('Ganztags innerhalb der Woche: Di auf Do verschoben, ein Tageseintrag mit movedDate; die übrigen Tage bleiben', async ({ page }) => {
    await openCalendar(page);
    const tue = day(page, 'rt-1', '2026-10-06');
    const thu = await boxOf(day(page, 'rt-2', '2026-10-08'));
    const from = await grabPoint(tue);
    const b = await boxOf(tue);
    await mouseDrag(page, from, { x: thu.x + (from.x - b.x), y: from.y }, { steps: 24 });
    await expect(page.locator('[data-dragghost]')).toHaveCount(0);
    await expect.poll(async () => (await storedDay(page, 'rt-1~2026-10-06'))?.movedDate).toBe('2026-10-08');
    await expect(page.getByText('Nur Di 6.10. geändert', { exact: true }).first()).toBeVisible();
    await page.waitForTimeout(400);
    expect(inColumn(await boxOf(tue), thu), 'Tuesday’s day now in Thursday').toBe(true);
    await expect(page.locator(`${CUR} [data-routineday^="rt-1|"]`)).toHaveCount(7);
    expect(await storedDay(page, 'rt-1~2026-10-08').then((d) => d?.movedDate)).toBeUndefined();
  });

  test('Über die Woche hinaus (3 Tage über zwei Wochen) federt zurück, mit Toast; nichts gespeichert', async ({ page }) => {
    await openCalendar(page);
    await page.keyboard.press('3');
    await page.waitForTimeout(400);
    for (let i = 0; i < 6 && ((await day(page, 'rt-1', '2026-10-04').count()) === 0 || (await day(page, 'rt-1', '2026-10-05').count()) === 0); i++) {
      await page.keyboard.press('ArrowLeft');
      await page.waitForTimeout(500);
    }
    await openAllDay(page);
    const mon = day(page, 'rt-1', '2026-10-05');
    await expect(mon).toHaveCount(1);
    await expect(day(page, 'rt-1', '2026-10-04')).toHaveCount(1);
    const before = await boxOf(mon);
    const sun = await boxOf(day(page, 'rt-1', '2026-10-04'));
    const from = await grabPoint(mon);
    await mouseDrag(page, from, { x: sun.x + (from.x - before.x), y: from.y }, {
      steps: 24,
      during: async () => {
        await expect(page.locator('[data-dragghost]')).toContainText('Nur innerhalb dieser Woche');
      },
    });
    await expect(page.getByText('Routine-Tage verschiebst du innerhalb ihrer Woche', { exact: true }).first()).toBeVisible();
    await expect(page.locator('[data-dragghost]')).toHaveCount(0);
    await page.waitForTimeout(300);
    const after = await boxOf(mon);
    expect(Math.abs(after.x - before.x) <= 1 && Math.abs(after.y - before.y) <= 1, 'sprang back').toBe(true);
    expect((await storedDay(page, 'rt-1~2026-10-05'))?.movedDate).toBeUndefined();
  });

  type Counts = Record<string, number>;
  const windowStart = (page: Page, label: string) => page.evaluate((l) => (window as unknown as { __appRenderWindow: { start(l: string): boolean } }).__appRenderWindow.start(l), label);
  const windowStop = (page: Page) => page.evaluate(() => (window as unknown as { __appRenderWindow: { stop(): Counts } }).__appRenderWindow.stop());
  const LOADS = [
    { name: 'drei Routinen', url: `${SEED}&hud=1` },
    { name: 'Messlast routines=20', url: '/calendar?seed=42&weeks=26&cols=4&perCell=10&routines=20&hud=1' },
  ];
  for (const load of LOADS) {
    test(`Render-Probe (${load.name}): ein Routine-Tag über die Tage seiner Woche gezogen – 0 Renders von Block, Tagesspalte und Kalender; der Drop rendert (Gegenfall)`, async ({ page }) => {
      await openCalendar(page, load.url);
      await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow)).toBe('object');
      const mon = day(page, 'rt-1', '2026-10-05');
      const from = await grabPoint(mon);
      const targets = await Promise.all(W41_DAYS.slice(1).map((d) => centre(day(page, 'rt-1', d))));
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      for (let i = 1; i <= 6; i++) {
        await page.mouse.move(from.x + i * 2, from.y + i);
        await page.waitForTimeout(16);
      }
      await expect(page.locator('[data-dragghost]')).toHaveCount(1);
      await page.waitForTimeout(200);
      expect(await windowStart(page, 'drag')).toBe(true);
      let x = from.x + 12;
      let y = from.y + 6;
      let frames = 0;
      for (const to of targets) {
        for (let i = 1; i <= 8; i++) {
          await page.mouse.move(x + ((to.x - x) * i) / 8, y + ((to.y - y) * i) / 8);
          await page.waitForTimeout(16);
          frames++;
        }
        x = to.x;
        y = to.y;
      }
      const drag = await windowStop(page);
      expect(await windowStart(page, 'drop')).toBe(true);
      await page.mouse.up();
      await expect(page.locator('[data-dragghost]')).toHaveCount(0);
      await expect.poll(async () => (await storedDay(page, 'rt-1~2026-10-05'))?.movedDate).toBe('2026-10-11');
      await page.waitForTimeout(400);
      const drop = await windowStop(page);
      test.info().annotations.push({ type: 'renders-drag', description: JSON.stringify({ frames, ...drag }) });
      test.info().annotations.push({ type: 'renders-drop', description: JSON.stringify(drop) });
      expect(frames).toBeGreaterThanOrEqual(48);
      expect(drag.Block ?? 0, 'Block per drag frame').toBe(0);
      expect(drag.DayColumn ?? 0, 'day column per drag frame').toBe(0);
      expect(drag.Calendar ?? 0, 'calendar per drag frame').toBe(0);
      // counter case: the drop moves the day – its block, the two day columns and the calendar render
      expect(drop.Block ?? 0, 'the drop renders the moved block').toBeGreaterThan(0);
      expect(drop.Calendar ?? 0).toBeGreaterThan(0);
    });
  }
});

// ── main build ──

const card = (page: Page, sid: string, key: string) => page.locator(`${SCENE} [data-routinecard="${sid}~${key}"]`);
const anyCard = (page: Page) => page.locator(`${SCENE} [data-routinecard]`);
const recurrenceAsk = (page: Page) => page.locator('[data-recurrenceask]');
const routineQuestion = (page: Page) => page.locator('[data-confirm="routineday"]');
const toastOf = (page: Page) => page.getByRole('alert');

/** The top edge of the day body (the scroll element around the visible page): the grid's top. */
async function bodyTop(page: Page): Promise<number> {
  return page.evaluate((cur) => {
    const pages = document.querySelectorAll(cur);
    let n = pages[pages.length - 1] as HTMLElement | null;
    while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
    return n ? n.getBoundingClientRect().top : -1;
  }, CUR);
}

/** A click on the body of a routine day (left of its circle): it opens its card. */
async function openCard(page: Page, sid: string, key: string): Promise<Locator> {
  const p = await grabPoint(day(page, sid, key));
  await page.mouse.click(p.x, p.y);
  const c = card(page, sid, key);
  await expect(c).toBeVisible();
  return c;
}

const EVENTS = { id: 're', seriesId: 're', title: 'Chor', columnId: 'col-1', kind: 'event', unit: 'week', every: 1, weekdays: [2, 4], from: '2026-09-14', start: '18:00', end: '19:00', createdAt: 1, updatedAt: 1 };
const WEEKLY = { id: 'rw', seriesId: 'rw', title: 'Wochenputz', columnId: 'col-1', counts: true, unit: 'week', every: 1, weekdays: [3], from: '2026-09-14', createdAt: 1, updatedAt: 1 };
/** R13-W5-B3: Monday and Wednesday – today (Friday) is not due by the pattern. */
const MON_WED = { id: 'rmw', seriesId: 'rmw', title: 'Gitarre', columnId: 'col-1', counts: true, unit: 'week', every: 1, weekdays: [1, 3], from: '2026-09-14', createdAt: 1, updatedAt: 1 };

/** Puts a day entry into the database, then reloads (like addRule). */
async function addDay(page: Page, entry: Record<string, unknown>): Promise<void> {
  await page.evaluate(async (r) => {
    const db = await new Promise<IDBDatabase>((ok, bad) => {
      const req = indexedDB.open('boardy');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => bad(req.error);
    });
    await new Promise<void>((ok, bad) => {
      const tx = db.transaction(['recurrence_days'], 'readwrite');
      tx.objectStore('recurrence_days').put(r);
      tx.oncomplete = () => ok();
      tx.onerror = () => bad(tx.error);
    });
    db.close();
  }, entry);
  await page.reload();
}

test.describe('r13-w5: Karte, Tasten, Board, Ganztags-Zeile @desktop', { tag: ['@desktop', '@kalender'] }, () => {
  test('Karte eines Routine-Tags: ganzer Titel, Tag, Regel, Zustand; Abhaken und Wieder offen; Diesen Tag auslassen; Esc schließt', async ({ page }) => {
    await openCalendar(page);
    const c = await openCard(page, 'rt-1', TODAY);
    const label = (await day(page, 'rt-1', TODAY).getAttribute('aria-label')) ?? '';
    await expect(c.locator('[data-cardtitle]')).toHaveText(label.split(', Routine')[0]);
    await expect(c.locator('[data-cardwhen]')).toHaveText('Freitag, 9. Oktober · ganztägig');
    await expect(c.locator('[data-cardrule]')).toContainText('Täglich');
    await expect(c.locator('[data-cardstate="open"]')).toContainText('Heute offen');
    await page.waitForTimeout(350);
    await picture(page, 'karte', await boxOf(c).then((b) => ({ x: Math.max(0, b.x - 12), y: Math.max(0, b.y - 48), width: b.width + 24, height: b.height + 60 })));
    // a routine day is no stored item: no selection, no address, no details panel
    expect(new URL(page.url()).searchParams.get('item')).toBeNull();
    await expect(page.locator('[data-panel="details"]')).toHaveCount(0);
    await expect(day(page, 'rt-1', TODAY)).toHaveAttribute('data-selected', 'true');
    await c.getByRole('button', { name: 'Abhaken' }).click();
    await expect(c.locator('[data-cardstate="done"]')).toContainText('Geschafft');
    await expect.poll(async () => typeof (await storedDay(page, `rt-1~${TODAY}`))?.doneAt).toBe('number');
    await c.getByRole('button', { name: 'Wieder offen' }).click();
    await expect(c.locator('[data-cardstate="open"]')).toBeVisible();
    await expect.poll(async () => (await storedDay(page, `rt-1~${TODAY}`))?.doneAt).toBeUndefined();
    // a future day: no check, but „Diesen Tag auslassen“ – the day goes, its card with it
    const sat = await openCard(page, 'rt-1', '2026-10-10');
    await expect(card(page, 'rt-1', TODAY)).toHaveCount(0);
    await expect(sat.locator('[data-cardstate="upcoming"]')).toContainText('Kommt noch');
    await expect(sat.getByRole('button', { name: 'Abhaken' })).toHaveCount(0);
    await sat.getByRole('button', { name: 'Diesen Tag auslassen' }).click();
    await expect.poll(async () => (await storedDay(page, 'rt-1~2026-10-10'))?.skipped).toBe(true);
    await expect(day(page, 'rt-1', '2026-10-10')).toHaveCount(0);
    await expect(anyCard(page)).toHaveCount(0);
    // Esc closes the card, the focus goes back to its day
    await openCard(page, 'rt-1', '2026-10-11');
    await page.keyboard.press('Escape');
    await expect(anyCard(page)).toHaveCount(0);
  });

  test('Karte: „Als Termin“ fragt „Ab hier · Ganze Routine“; „Löschen …“ fragt drei Wege, „Nur Sa 10.10.“ lässt den Tag aus; „Details“ öffnet das Wochen-Kasterl am Abschnitt', async ({ page }) => {
    await openCalendar(page);
    const sat = await openCard(page, 'rt-2', '2026-10-10');
    await sat.getByRole('button', { name: 'Als Termin' }).click();
    await expect(recurrenceAsk(page)).toBeVisible();
    await expect(recurrenceAsk(page).getByRole('radio')).toHaveText([/Ab hier/, /Ganze Routine/]);
    await page.keyboard.press('Escape');
    await expect(recurrenceAsk(page)).toHaveCount(0);
    await sat.getByRole('button', { name: 'Routine-Tag löschen' }).click();
    const q = routineQuestion(page);
    await expect(q).toBeVisible();
    await expect(q.getByRole('radio')).toHaveText([/Nur Sa 10\.10\./, /Ab hier beenden/, /Ganze Routine/]);
    await expect(q.getByRole('radio', { name: /Ab hier beenden/ })).toHaveAttribute('aria-checked', 'true');
    await picture(page, 'loeschen-drei-wege', await boxOf(q));
    await q.getByRole('radio', { name: /Nur Sa 10\.10\./ }).click();
    await q.getByRole('button', { name: 'Löschen' }).click();
    await expect.poll(async () => (await storedDay(page, 'rt-2~2026-10-10'))?.skipped).toBe(true);
    await expect(day(page, 'rt-2', '2026-10-10')).toHaveCount(0);
    // the rule stays (only that day went)
    await expect(day(page, 'rt-2', '2026-10-11')).toHaveCount(1);
    const today = await openCard(page, 'rt-2', TODAY);
    await today.getByRole('button', { name: 'Details' }).click();
    const details = page.locator('[data-panel="details"]');
    await expect(details).toHaveAttribute('data-detailsitem', 'rt-2~2026-W41');
    await expect(details.locator('[data-repeateditor]')).toBeVisible();
    await expect(anyCard(page)).toHaveCount(0);
  });

  test('zehn tägliche Routinen: „+ n weitere“ zählt sie mit, die Zeile bleibt zu; Blättern vor ihren Beginn ändert die Höhe nicht', async ({ page }) => {
    await gotoReady(page, '/calendar?seed=42&weeks=6&cols=2&perCell=3&routines=10');
    await expect(page.locator(`${CUR} [data-routineday]`).first()).toBeVisible({ timeout: 60_000 });
    const mores = page.locator(`${CUR} [role="button"][aria-label$="weitere ganztägig zeigen"]`);
    await expect(mores).toHaveCount(7);
    for (const label of await mores.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''))) expect(Number(label.split(' ')[0])).toBeGreaterThanOrEqual(8);
    await expect(page.locator(`${SCENE} [aria-label="Ganztägig einklappen"]`)).toHaveCount(0);
    // R13-W5-B2: one readable item beside „+n“ (not two of one letter): every shown routine day keeps ≥ 40 px of its row
    const shown = await page.locator(`${CUR} [data-routineday]`).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width));
    for (const w of shown) expect(w).toBeGreaterThan(60);
    await picture(page, 'zehn-routinen', await boxOf(mores.first()).then((b) => ({ x: 0, y: Math.max(0, b.y - 90), width: 1440, height: 170 })));
    // the grid's top while paging back to before the routines began (Monday 2026-09-14, KW 38): it never moves
    const top = await bodyTop(page);
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('ArrowLeft');
      await page.waitForTimeout(450);
      expect(Math.abs((await bodyTop(page)) - top), `KW ${40 - i}`).toBeLessThanOrEqual(0.5);
    }
    await expect(page.locator(`${CUR} [data-routineday]`)).toHaveCount(0);
  });

  test('R13-W5-B1: ein Tag mit Uhrzeit über der Ganztags-Zeile seiner Woche – „Nur mit Uhrzeit“, eigener Toast, nichts gespeichert', async ({ page }) => {
    await gotoReady(page, SEED);
    await addRule(page, TIMED);
    await expect(day(page, 'rt-t', '2026-10-07')).toHaveCount(1, { timeout: 60_000 });
    await hours(page);
    await openAllDay(page);
    await scrollBodyTo(page, 0);
    const h = await hourHeight(page);
    await scrollBodyTo(page, 6 * h);
    const wed = day(page, 'rt-t', '2026-10-07');
    const from = await grabPoint(wed);
    const to = await centre(day(page, 'rt-1', '2026-10-08'));
    await mouseDrag(page, from, to, {
      steps: 24,
      during: async () => {
        await expect(page.locator('[data-dragghost]')).toContainText('Nur mit Uhrzeit');
      },
    });
    await expect(page.getByText('Diese Routine hat eine Uhrzeit – ganztägig geht nicht', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Routine-Tage verschiebst du innerhalb ihrer Woche', { exact: true })).toHaveCount(0);
    expect(await storedDay(page, 'rt-t~2026-10-07')).toBeUndefined();
  });

  test('auf eine andere Uhrzeit verschoben: „Ab hier übernehmen“ im Toast setzt die Uhrzeit ab diesem Tag (die Tage davor bleiben)', async ({ page }) => {
    await gotoReady(page, SEED);
    await addRule(page, TIMED);
    await expect(day(page, 'rt-t', '2026-10-07')).toHaveCount(1, { timeout: 60_000 });
    await hours(page);
    await scrollBodyTo(page, 0);
    const h = await hourHeight(page);
    await scrollBodyTo(page, 6 * h);
    const wed = day(page, 'rt-t', '2026-10-07');
    const from = await grabPoint(wed);
    await mouseDrag(page, from, { x: from.x, y: from.y + 2 * h }, { steps: 24 });
    await expect.poll(async () => (await storedDay(page, 'rt-t~2026-10-07'))?.movedStart).toBe('09:00');
    const adopt = toastOf(page).getByRole('button', { name: 'Ab hier übernehmen' });
    await expect(adopt).toBeVisible();
    await picture(page, 'toast-ab-hier', await boxOf(toastOf(page)));
    await adopt.click();
    await expect(page.getByText('Ab hier übernommen', { exact: true }).first()).toBeVisible();
    await expect(day(page, 'rt-t', '2026-10-08')).toHaveAttribute('aria-label', /09:00–09:30/);
    await expect(day(page, 'rt-t', '2026-10-06')).toHaveAttribute('aria-label', /07:00–07:30/);
  });

  test('Board: der Punkt eines verschobenen Tags bleibt am ursprünglichen Tag, mit Zustand und Tooltip „verschoben auf Do“', async ({ page }) => {
    await openCalendar(page);
    const tue = day(page, 'rt-1', '2026-10-06');
    const thu = await boxOf(day(page, 'rt-2', '2026-10-08'));
    const from = await grabPoint(tue);
    const b = await boxOf(tue);
    await mouseDrag(page, from, { x: thu.x + (from.x - b.x), y: from.y }, { steps: 24 });
    await expect.poll(async () => (await storedDay(page, 'rt-1~2026-10-06'))?.movedDate).toBe('2026-10-08');
    const state = (await storedDay(page, 'rt-1~2026-10-06'))?.doneAt !== undefined ? 'done' : 'missed';
    await gotoReady(page, '/');
    const rows = page.locator(`${SCENE} [data-routinerows="rt-1|2026-W41"]`);
    const point = rows.locator('[data-dot="2026-10-06"]');
    await expect(point).toHaveAttribute('data-dotmoved', '2026-10-08');
    await expect(point).toHaveAttribute('data-dotstate', state);
    await expect(point).toHaveAttribute('aria-label', /verschoben auf Do/);
    await point.hover();
    await expect.poll(() => point.getAttribute('title')).toMatch(/verschoben auf Do/);
    // Thursday's point is Thursday's own day
    await expect(rows.locator('[data-dot="2026-10-08"]')).not.toHaveAttribute('data-dotmoved', /./);
  });

  test('Tastatur: ein Routine-Tag ist eine Tab-Station; D hakt heute ab (künftig nur ein Hinweis), Enter öffnet die Karte, Entf fragt mit seinen Wegen', async ({ page }) => {
    await openCalendar(page);
    const blk = day(page, 'rt-2', TODAY);
    // a tab stop like every block (a button of its own)
    expect(await blk.evaluate((el) => (el as HTMLElement).tabIndex)).toBe(0);
    await blk.focus();
    await page.keyboard.press('d');
    await expect(blk).toHaveAttribute('data-daystate', 'done');
    await expect.poll(async () => typeof (await storedDay(page, `rt-2~${TODAY}`))?.doneAt).toBe('number');
    await page.keyboard.press('Enter');
    await expect(card(page, 'rt-2', TODAY)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(anyCard(page)).toHaveCount(0);
    await blk.focus();
    await page.keyboard.press('Delete');
    const q = routineQuestion(page);
    await expect(q).toBeVisible();
    // a done day is history: no „Nur Fr 9.10.“
    await expect(q.getByRole('radio')).toHaveText([/Ab hier beenden/, /Ganze Routine/]);
    await page.keyboard.press('Escape');
    await expect(q).toHaveCount(0);
    const sat = day(page, 'rt-2', '2026-10-10');
    await sat.focus();
    await page.keyboard.press('d');
    await expect(page.getByText('Künftige Tage hakst du am Tag selbst ab', { exact: true }).first()).toBeVisible();
    await expect(sat).toHaveAttribute('data-daystate', 'upcoming');
  });

  test('R13-W5-B3: ein versäumter Tag im Kalender auf heute gezogen (heute nach der Regel nicht fällig) – die Heute-Zeile im Board hakt ihn ab', async ({ page }) => {
    await gotoReady(page, SEED);
    await addRule(page, MON_WED);
    // Monday holds four all-day days now: the row opens („+ n weitere“) before the new one shows
    await expect(page.locator(`${CUR} [data-routineday]`).first()).toBeVisible({ timeout: 60_000 });
    await openAllDay(page);
    const mon = day(page, 'rmw', '2026-10-05');
    await expect(mon).toHaveCount(1);
    await expect(mon).toHaveAttribute('data-daystate', 'missed');
    const from = await grabPoint(mon);
    const b = await boxOf(mon);
    const fri = await boxOf(day(page, 'rt-1', TODAY));
    await mouseDrag(page, from, { x: fri.x + (from.x - b.x), y: from.y }, { steps: 24 });
    await expect.poll(async () => (await storedDay(page, 'rmw~2026-10-05'))?.movedDate).toBe(TODAY);
    await expect(mon).toHaveAttribute('data-daystate', 'open');
    await gotoReady(page, '/');
    const row = page.locator(`${SCENE} [data-routinetoday="rmw"]`);
    await row.scrollIntoViewIfNeeded();
    // r14-gf9 (Robin N220): „heute“ without the weekday (before: „heute Fr · verschoben von Mo“)
    await expect(row).toHaveAttribute('data-todaylabel', 'heute · verschoben von Mo');
    const check = page.locator(`${SCENE} [data-routinecheck="rmw"]`);
    await check.click();
    await expect(check).toHaveAttribute('aria-checked', 'true');
    await expect.poll(async () => typeof (await storedDay(page, 'rmw~2026-10-05'))?.doneAt).toBe('number');
    // the point stays on Monday, done where it lies now
    await expect(page.locator(`${SCENE} [data-routinerows="rmw|2026-W41"] [data-dot="2026-10-05"]`)).toHaveAttribute('data-dotstate', 'done');
  });

  test('R13-W5-B6: Rechtsklick auf einen Routine-Tag öffnet sein Menü (Erledigt, Diesen Tag auslassen, Als Termin …, Details, Löschen …); „Diesen Tag auslassen“ lässt ihn aus', async ({ page }) => {
    await openCalendar(page);
    const sat = day(page, 'rt-2', '2026-10-10');
    await sat.click({ button: 'right', position: { x: 12, y: 8 } });
    const menu = page.getByRole('menu');
    await expect(menu).toHaveCount(1);
    // a future day takes no check (W-E3); the rows of its card follow
    await expect(menu.getByRole('menuitem')).toHaveText([/Diesen Tag auslassen/, /Als Termin …/, /Details/, /Löschen …/]);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    // today: the check leads; „Löschen …“ asks the three ways at the pointer
    const fri = day(page, 'rt-2', TODAY);
    await fri.click({ button: 'right', position: { x: 12, y: 8 } });
    await expect(menu.getByRole('menuitem').first()).toHaveText(/Erledigt/);
    await menu.getByRole('menuitem', { name: /Löschen …/ }).click();
    const q = routineQuestion(page);
    await expect(q).toBeVisible();
    await expect(q.getByRole('radio')).toHaveText([/Nur Fr 9\.10\./, /Ab hier beenden/, /Ganze Routine/]);
    await page.keyboard.press('Escape');
    await expect(q).toHaveCount(0);
    await sat.click({ button: 'right', position: { x: 12, y: 8 } });
    await menu.getByRole('menuitem', { name: /Diesen Tag auslassen/ }).click();
    await expect.poll(async () => (await storedDay(page, 'rt-2~2026-10-10'))?.skipped).toBe(true);
    await expect(sat).toHaveCount(0);
  });

  test('Kasterl mit einem Tag je Woche: ein echtes Kasterl im Kalender, mit `Repeat`; eine Termin-Serie ohne Kreis', async ({ page }) => {
    await gotoReady(page, SEED);
    await addRule(page, WEEKLY);
    await expect(page.locator(`${CUR} [data-routineday]`).first()).toBeVisible({ timeout: 60_000 });
    await openAllDay(page);
    const blk = page.locator(`${CUR} [data-itemid="rw~2026-W41"]`);
    await expect(blk).toHaveCount(1);
    await expect(blk).not.toHaveAttribute('data-routineday', /./);
    await expect(blk).toHaveAttribute('aria-label', /^Wochenputz, Wiederholung/);
    await expect(blk.locator('[data-blockrepeat]')).toHaveCount(1);
    await picture(page, 'repeat-kasterl', await boxOf(blk).then((b) => ({ x: b.x - 8, y: b.y - 8, width: b.width + 16, height: b.height + 16 })));
    // a series of appointments on two days (W-E12): its days stand in the calendar without a circle
    await addRule(page, EVENTS);
    const tue = day(page, 're', '2026-10-06');
    await expect(tue).toHaveCount(1, { timeout: 60_000 });
    await expect(tue).toHaveAttribute('aria-label', /^Chor, Wiederholung, Termin/);
    await expect(checkOf(page, 're', '2026-10-06')).toHaveCount(0);
    // R13-W5-B4: a past day of the series reads like any past appointment – never „missed“: the column's stripe and fill, not
    // the grey of a missed routine day
    await expect(tue).toHaveAttribute('data-daystate', 'past');
    const look = await tue.evaluate((el) => ({ stripe: getComputedStyle(el).borderLeftColor, fill: getComputedStyle(el).backgroundColor }));
    await openAllDay(page);
    const missed = day(page, 'rt-1', '2026-10-08');
    if ((await missed.getAttribute('data-daystate')) === 'done') await checkOf(page, 'rt-1', '2026-10-08').click();
    await expect(missed).toHaveAttribute('data-daystate', 'missed');
    const grey = await missed.evaluate((el) => ({ stripe: getComputedStyle(el).borderLeftColor, fill: getComputedStyle(el).backgroundColor }));
    expect(look.stripe).not.toBe(grey.stripe);
    expect(look.fill).not.toBe(grey.fill);
  });
});

test.describe('r13-w5 Anlauf: iPad hoch (Touch) @ipad', { tag: ['@ipad', '@kalender'] }, () => {
  test('Routine-Tage in der Woche; ein Tipp auf den Kreis von heute hakt ab (Tageseintrag)', async ({ page }) => {
    await gotoReady(page, SEED);
    await expect(page.locator(`${CUR} [data-routineday]`).first()).toBeVisible({ timeout: 60_000 });
    await openAllDayTouch(page);
    await expect(page.locator(`${CUR} [data-routineday^="rt-1|"]`)).toHaveCount(7);
    const c = await centre(checkOf(page, 'rt-1', TODAY));
    await page.touchscreen.tap(c.x, c.y);
    await expect(day(page, 'rt-1', TODAY)).toHaveAttribute('data-daystate', 'done');
    await expect.poll(async () => typeof (await storedDay(page, `rt-1~${TODAY}`))?.doneAt).toBe('number');
  });
});

test.describe('r13-w5 Anlauf: Handy @mobile', { tag: ['@mobile', '@kalender'] }, () => {
  test('Tagesansicht: die Routine-Tage von heute; der Kreis hakt ab', async ({ page }) => {
    await gotoReady(page, SEED);
    await expect(page.locator(`${CUR} [data-routineday]`).first()).toBeVisible({ timeout: 60_000 });
    await openAllDayTouch(page);
    for (const sid of ['rt-1', 'rt-2', 'rt-3']) await expect(day(page, sid, TODAY)).toHaveCount(1);
    const c = await centre(checkOf(page, 'rt-2', TODAY));
    await page.touchscreen.tap(c.x, c.y);
    await expect(day(page, 'rt-2', TODAY)).toHaveAttribute('data-daystate', 'done');
    await expect.poll(async () => typeof (await storedDay(page, `rt-2~${TODAY}`))?.doneAt).toBe('number');
  });
});

test.describe('r13-w5: Karte am iPad (Touch) @ipad', { tag: ['@ipad', '@kalender'] }, () => {
  test('ein Tipp auf einen Routine-Tag öffnet seine Karte; „Abhaken“ hakt ab; Ziele 44 px', async ({ page }) => {
    await gotoReady(page, SEED);
    await expect(page.locator(`${CUR} [data-routineday]`).first()).toBeVisible({ timeout: 60_000 });
    await openAllDayTouch(page);
    const p = await grabPoint(day(page, 'rt-3', TODAY));
    await page.touchscreen.tap(p.x, p.y);
    const c = card(page, 'rt-3', TODAY);
    await expect(c).toBeVisible();
    const check = c.getByRole('button', { name: 'Abhaken' });
    // after the unfolding (scaleY from 0.92, 260 ms) the target is 44 px
    await expect.poll(async () => (await boxOf(check)).height).toBeGreaterThanOrEqual(44);
    const at = await centre(check);
    await page.touchscreen.tap(at.x, at.y);
    await expect(day(page, 'rt-3', TODAY)).toHaveAttribute('data-daystate', 'done');
    await expect.poll(async () => typeof (await storedDay(page, `rt-3~${TODAY}`))?.doneAt).toBe('number');
  });
});

test.describe('r13-w5: Handy, Tag und 3 Tage @mobile', { tag: ['@mobile', '@kalender'] }, () => {
  // r14-ks (E22, L-78): the day is held at its body (no grip any more – before the chosen day showed its grip, which dragged)
  test('Tag: ein Tipp öffnet die Karte, „Abhaken“; 3 Tage: der gehaltene Tag wandert auf den nächsten (gleiche Woche)', async ({ page }) => {
    await gotoReady(page, SEED);
    await expect(page.locator(`${CUR} [data-routineday]`).first()).toBeVisible({ timeout: 60_000 });
    await openAllDayTouch(page);
    const p = await grabPoint(day(page, 'rt-1', TODAY));
    await page.touchscreen.tap(p.x, p.y);
    const c = card(page, 'rt-1', TODAY);
    await expect(c).toBeVisible();
    const cb = await boxOf(c);
    expect(cb.x).toBeGreaterThanOrEqual(0);
    expect(cb.x + cb.width).toBeLessThanOrEqual(390);
    const at = await centre(c.getByRole('button', { name: 'Abhaken' }));
    await page.touchscreen.tap(at.x, at.y);
    await expect(day(page, 'rt-1', TODAY)).toHaveAttribute('data-daystate', 'done');
    // r14-bg (E31, N237; L-78: the X's name before „Karte schließen“)
    const close = await centre(c.getByRole('button', { name: 'Detailkarte schließen' }));
    await page.touchscreen.tap(close.x, close.y);
    await expect(anyCard(page)).toHaveCount(0);
    // 3 days (Fri–Sun): the day held at its body lands on Saturday (its week)
    const three = await centre(page.getByRole('button', { name: '3 Tage', exact: true }).first());
    await page.touchscreen.tap(three.x, three.y);
    await page.waitForTimeout(500);
    await openAllDayTouch(page);
    await expect(day(page, 'rt-2', '2026-10-10')).toHaveCount(1);
    const fri = day(page, 'rt-2', TODAY);
    await expect(fri.locator('[aria-label="Ziehen"]'), 'no grip').toHaveCount(0);
    const g = await holdPointOf(fri);
    const sat = await boxOf(day(page, 'rt-2', '2026-10-10'));
    await touchDrag(page, g, { x: g.x + (sat.x - (await boxOf(fri)).x), y: g.y }, { steps: 24, hold: true });
    await expect.poll(async () => (await storedDay(page, `rt-2~${TODAY}`))?.movedDate).toBe('2026-10-10');
  });

  test('R13-W5-B3: ein auf heute verschobener Tag (heute nicht fällig) – am Touch hakt ihn der Kreis der Heute-Zeile ab', async ({ page }) => {
    await gotoReady(page, '/?seed=42&weeks=6&cols=2&perCell=3&routines=3');
    await addRule(page, MON_WED);
    await addDay(page, { id: 'rmw~2026-10-05', seriesId: 'rmw', key: '2026-10-05', movedDate: TODAY, updatedAt: 1 });
    const check = page.locator(`${SCENE} [data-routinecheck="rmw"]`);
    await expect(check).toHaveCount(1, { timeout: 60_000 });
    await check.scrollIntoViewIfNeeded();
    await check.tap();
    await expect(check).toHaveAttribute('aria-checked', 'true');
    await expect.poll(async () => typeof (await storedDay(page, 'rmw~2026-10-05'))?.doneAt).toBe('number');
  });
});

async function openAllDayTouch(page: Page): Promise<void> {
  const more = page.locator(`${CUR} [role="button"][aria-label$="weitere ganztägig zeigen"]`).first();
  if ((await more.count()) > 0) {
    const c = await centre(more);
    await page.touchscreen.tap(c.x, c.y);
    await expect(page.locator(`${SCENE} [aria-label="Ganztägig einklappen"]`).first()).toBeVisible();
    await page.waitForTimeout(300);
  }
}
