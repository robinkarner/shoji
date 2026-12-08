// Stunden-Ansicht mit Zeitbereichen (r13-kf2; Auftrag runde13-los-m, Paket KF2, Variante A nach KF-E5; Robin V478 aus N123:
// „überlegen ob funktion nicht beesser eleminiert“, V073). The hour grid shows only clock times – no bands, no containers, no range
// zones (r13-kd8 removed); the items of a time range without a clock time stand in „Ganztägig“ with their range's name, after the
// all-day items, by the range's start (sortHourAllDay). Dragged there to another day they keep their range (Anf. 5b); every other
// item becomes all-day there as before; a block over a range takes the whole day column (Anf. 5c); the grid opens 30 min above the
// first range (Anf. 5d). Replaces tests/web/r13-kd8.spec.ts.
// The scene (the same as the pictures of the Anlauf, .werkstatt/r13m/r13-kf2/bilder.mjs): the seed's columns and three ranges
// (Vormittag 08–12, Nachmittagsschicht 13–17, Abendaktivität 18–22); KW 41 (Mo 5 … So 11 Oct 2026, today Fr 9, 10:00): Mi 1, Do 12,
// Fr 3 range items, a routine day in Nachmittagsschicht on Fr, two appointments over a range, an all-day item on Fr.

import type { Page } from '@playwright/test';

import { kalenderBlaettern, kalenderModus } from './ansicht';
import { boxOf, expect, gotoReady, mouseDrag, type Point, test, touchDrag } from './fixtures';

const SEED = '/calendar?seed=42&weeks=2&cols=4&perCell=3';
const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const W41 = '2026-W41';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();

let n = 0;
const item = (id: string, columnId: string, title: string, extra: object = {}) => ({
  id,
  title,
  columnId,
  week: W41,
  sortKey: `a${(++n).toString(36).padStart(2, '0')}`,
  createdAt: T,
  updatedAt: T,
  ...extra,
});
const COLS = ['col-1', 'col-2', 'col-3', 'col-4'];
const TWELVE = ['Mails beantworten', 'Bank anrufen', 'Bericht', 'Rechnung', 'Einkauf', 'Arzt buchen', 'Notizen', 'Folien', 'Lesen', 'Ablage', 'Planung', 'Backup'];
const ITEMS = [
  item('mi-1', 'col-2', 'Paket abholen', { date: '2026-10-07', timeRangeId: 'tr-nachmittag' }),
  ...TWELVE.map((t, i) => item(`do-${i + 1}`, COLS[i % 4], t, { date: '2026-10-08', timeRangeId: 'tr-vormittag' })),
  item('do-termin', 'col-1', 'Kundentermin', { date: '2026-10-08', start: '10:00', end: '11:00', kind: 'event' }),
  item('fr-1', 'col-3', 'Wäsche', { date: '2026-10-09', timeRangeId: 'tr-vormittag' }),
  item('fr-2', 'col-4', 'Steuer', { date: '2026-10-09', timeRangeId: 'tr-vormittag' }),
  item('fr-3', 'col-1', 'Laufen', { date: '2026-10-09', timeRangeId: 'tr-abend' }),
  item('fr-termin', 'col-2', 'Zahnarzt', { date: '2026-10-09', start: '11:00', end: '12:30', kind: 'event' }),
  item('fr-ganz', 'col-3', 'Geburtstag Anna', { date: '2026-10-09' }),
];
/** Weekly on Friday and Saturday in Nachmittagsschicht until 9 Oct: its day of KW 41 is `rt-kf2~2026-10-09`. */
const RULE = { id: 'rt-kf2', seriesId: 'rt-kf2', title: 'Gitarre üben', columnId: 'col-4', counts: true, unit: 'week', every: 1, weekdays: [5, 6], from: '2026-09-28', until: '2026-10-09', timeRangeId: 'tr-nachmittag', createdAt: T, updatedAt: T };
const ROUTINE_DAY = 'rt-kf2~2026-10-09';
const RANGE_ITEMS = ITEMS.filter((i) => 'timeRangeId' in i && !('start' in i)).map((i) => i.id);

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const finger = () => test.info().project.name !== 'desktop';

/** The scene: items, rules and day entries replaced in the database, then the calendar loads again (columns and ranges stay). */
async function scene(page: Page): Promise<void> {
  await gotoReady(page, SEED);
  await page.evaluate(
    ({ items, rule }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'recurrences', 'recurrence_days'], 'readwrite');
          tx.objectStore('items').clear();
          tx.objectStore('recurrences').clear();
          tx.objectStore('recurrence_days').clear();
          for (const r of items) tx.objectStore('items').put(r);
          tx.objectStore('recurrences').put(rule);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { items: ITEMS, rule: RULE },
  );
  await gotoReady(page, '/calendar');
}

/** Into the hour grid (the header's tab at the desktop, the button in the calendar's head at the phone). */
async function hours(page: Page): Promise<void> {
  // r14-ka1 (requirement 5; L-78): in the head where it has room, else in the menu „Ansicht“ (the phone, the one row across – this
  // window of 1440 × 400 is the phone's operation, E11)
  await kalenderModus(page, 'Stunden');
  await expect(page.getByText('10:00', { exact: true }).first()).toBeVisible();
  // the routine's day comes from the store after loading (ensureRecurringWeeks); the week view shows it on Friday
  await page.waitForTimeout(500);
}

/** The y of an hour label's middle (the line of that hour). */
async function hourY(page: Page, hour: string): Promise<number> {
  const b = await boxOf(page.locator(SCENE).getByText(hour, { exact: true }).first());
  return b.y + b.height / 2;
}

/** The day body's scroll viewport: its scrollTop and its top edge (the bottom of the all-day row). */
async function body(page: Page): Promise<{ scroll: number; edge: number }> {
  return page.evaluate((cur) => {
    const pages = document.querySelectorAll(cur);
    let v = pages.length ? (pages[pages.length - 1] as HTMLElement | null) : null;
    while (v && !/(auto|scroll)/.test(getComputedStyle(v).overflowY)) v = v.parentElement;
    return { scroll: v?.scrollTop ?? -1, edge: v?.getBoundingClientRect().top ?? -1 };
  }, CUR);
}

/** A day column (its header): „Mi 7“, „Fr 9, heute“. */
async function dayRect(page: Page, label: string): Promise<Rect> {
  const b = await boxOf(page.locator(CUR).locator(`[aria-label="${label}"]`).first());
  return { x: b.x, y: b.y, w: b.width, h: b.height };
}

const block = (page: Page, id: string) => page.locator(`${CUR} [data-itemid="${id}"]`).first();

/** A block of the current page: its rect, its label and the range name line below its title (data-blockmeta). */
async function blockInfo(page: Page, id: string): Promise<{ rect: Rect; label: string; meta: string } | null> {
  return page.evaluate(
    ({ cur, key }) => {
      const el = document.querySelector(`${cur} [data-itemid="${key}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const labelled = el.closest('[aria-label]') ?? el.querySelector('[aria-label]');
      const meta = el.querySelector('[data-blockmeta]') as HTMLElement | null;
      return { rect: { x: r.left, y: r.top, w: r.width, h: r.height }, label: labelled?.getAttribute('aria-label') ?? '', meta: meta?.innerText.trim() ?? '' };
    },
    { cur: CUR, key: id },
  );
}

/**
 * The line below the title of a range item that its block has room for (r14-zz, R14-ZZ-G2, L-78: until then „Nachmittagss…“ stood cut
 * at the iPad and the phone): the range's name whole, else none – the label says it anyway. The line takes the circle's column: the
 * block without its borders (3 and 1 px) and paddings (8 px, a narrow block 5, a narrow day 2 and 1).
 */
async function rangeLine(page: Page, width: number, name: string): Promise<string> {
  const needs = await page.evaluate((text) => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.font = '12px Inter_400Regular';
    return ctx.measureText(text).width;
  }, name);
  return needs <= width - 4 - (width < 56 ? 3 : width < 84 ? 10 : 16) ? name : '';
}

interface Stored {
  date?: string;
  start?: string;
  end?: string;
  timeRangeId?: string;
}

/** The stored item (IndexedDB), and the number of undo entries (undo_log). */
async function stored(page: Page, id: string): Promise<{ item: Stored | null; undo: number }> {
  return page.evaluate(
    (key) =>
      new Promise<{ item: Stored | null; undo: number }>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'undo_log']);
          const g = tx.objectStore('items').get(key);
          const c = tx.objectStore('undo_log').count();
          tx.oncomplete = () => {
            const r = g.result as Stored | undefined;
            db.close();
            resolve({ item: r ? { date: r.date, start: r.start, end: r.end, timeRangeId: r.timeRangeId } : null, undo: c.result });
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    id,
  );
}

/** The routine's stored day entries (their key and where they moved), and the number of undo entries. */
async function routineDays(page: Page): Promise<{ days: Record<string, unknown>[]; undo: number }> {
  return page.evaluate(
    () =>
      new Promise<{ days: Record<string, unknown>[]; undo: number }>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['recurrence_days', 'undo_log']);
          const a = tx.objectStore('recurrence_days').getAll();
          const c = tx.objectStore('undo_log').count();
          tx.oncomplete = () => {
            db.close();
            const rows = a.result as { key: string; movedDate?: string; movedStart?: string; movedEnd?: string; movedTimeRangeId?: string }[];
            resolve({ days: rows.map((r) => ({ key: r.key, movedDate: r.movedDate, movedStart: r.movedStart, movedEnd: r.movedEnd, movedTimeRangeId: r.movedTimeRangeId })), undo: c.result });
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
}

/**
 * Where a drag of item `id` starts: its left part, with the mouse and the finger alike (r14-ks, E22, L-78: the finger holds the
 * block's body – no grip any more, before a tap selected it and showed its grip). r13-gk5 (K3): in the narrower column of the iPad
 * the middle of an all-day item is its done mark – the left part is the block's own.
 */
async function grab(page: Page, id: string): Promise<Point> {
  const box = await boxOf(block(page, id));
  if (!finger()) return { x: box.x + Math.min(24, box.width / 3), y: box.y + box.height / 2 };
  return { x: box.x + Math.min(12, box.width / 4), y: box.y + Math.min(10, box.height / 2) };
}

/** A drag (mouse or finger) that reads the ghost's label while it holds over the target, then lets go. */
async function dragAndRead(page: Page, from: Point, to: Point): Promise<string> {
  let label = '';
  const during = async () => {
    await page.waitForTimeout(300);
    label = (await page.locator('[data-dragghost]').first().textContent()) ?? '';
  };
  if (finger()) await touchDrag(page, from, to, { steps: 24, hold: true, during });
  else await mouseDrag(page, from, to, { steps: 24, during });
  await page.waitForTimeout(700);
  return label;
}

test.describe('Stunden-Ansicht: Bereichs-Aufgaben in „Ganztägig“ (KF2 Anf. 5a, KF-E5 A)', { tag: ['@kalender', '@desktop', '@ipad', '@mobile'] }, () => {
  test('the range items stand in „Ganztägig“ of their day with their range’s name, after the all-day item, by the range’s start; none in the grid', async ({ page }) => {
    await scene(page);
    await hours(page);
    // open the row (the phone shows Friday only, the week shows one or two items beside „+n“): every item one below the other
    const more = page.locator(CUR).getByRole('button', { name: /weitere ganztägig zeigen/ }).first();
    if (await more.count()) {
      if (finger()) await more.tap();
      else await more.click();
      await page.waitForTimeout(500);
    }
    const { edge } = await body(page);
    const friday = ['fr-ganz', 'fr-1', 'fr-2', ROUTINE_DAY, 'fr-3'];
    const names = { 'fr-ganz': '', 'fr-1': 'Vormittag', 'fr-2': 'Vormittag', [ROUTINE_DAY]: 'Nachmittagsschicht', 'fr-3': 'Abendaktivität' } as Record<string, string>;
    const fr = await dayRect(page, 'Fr 9, heute');
    const infos = [];
    for (const id of friday) {
      const info = await blockInfo(page, id);
      expect(info, `${id} stands on the page`).not.toBeNull();
      infos.push(info!);
      // in Friday's column, above the grid (the all-day row)
      expect(info!.rect.x, `${id} in Friday’s column`).toBeGreaterThanOrEqual(fr.x - 1);
      expect(info!.rect.x + info!.rect.w).toBeLessThanOrEqual(fr.x + fr.w + 1);
      expect(info!.rect.y + info!.rect.h, `${id} above the grid`).toBeLessThanOrEqual((await body(page)).edge + 1);
      // the range's name: as a line below the title where it stands whole, and in the label (a screen reader says it)
      if (names[id]) {
        expect(info!.meta, `${id}: the line „${names[id]}“ whole or not at all`).toBe(await rangeLine(page, info!.rect.w, names[id]));
        expect(info!.label, `${id}: the label names the range`).toContain(`, ${names[id]}`);
      } else expect(info!.meta, `${id}: an all-day item has no range line`).toBe('');
    }
    // „Vormittag“ has room in every format, at the desktop the long names too
    expect(infos[1].meta).toBe('Vormittag');
    if (!finger()) expect(infos.map((i) => i.meta)).toEqual(friday.map((id) => names[id]));
    // the order (sortHourAllDay): the all-day item, then Vormittag (board key), Nachmittagsschicht, Abendaktivität
    for (let i = 1; i < infos.length; i++) expect(infos[i].rect.y, `${friday[i]} below ${friday[i - 1]}`).toBeGreaterThan(infos[i - 1].rect.y + infos[i - 1].rect.h - 1);
    // no range item stands in the grid (below the all-day row): the grid holds the clock times only
    const inGrid = await page.evaluate(
      ({ cur, ids, top }) => ids.filter((id) => [...document.querySelectorAll(`${cur} [data-itemid="${id}"]`)].some((e) => e.getBoundingClientRect().top >= top + 1)),
      { cur: CUR, ids: [...RANGE_ITEMS, ROUTINE_DAY], top: edge },
    );
    expect(inGrid, 'range items in the hour grid').toEqual([]);
  });

  test('a timed block over a range takes the whole day column; the grid opens 30 min above the first range; paging keeps „Ganztägig“’s height', async ({ page }) => {
    await scene(page);
    await hours(page);
    const { edge } = await body(page);
    // Anf. 5d: the first range (08:00) stands 30 min (33 px at the default 66 px per hour) under the grid's top, not 68 or 88 px
    const y8 = await hourY(page, '08:00');
    expect(Math.abs(y8 - edge - 33), `08:00 ${Math.round(y8 - edge)} px under the grid’s top`).toBeLessThanOrEqual(2);
    // Anf. 5c: the appointment over the end of Vormittag (Fr 11:00–12:30) – the whole lane of the column (2 px at each edge and the
    // joint, like every block alone in its time; r13-kd8 gave it half beside the container, R13-KD8-B3)
    const fr = await dayRect(page, 'Fr 9, heute');
    const zahnarzt = await boxOf(block(page, 'fr-termin'));
    expect(Math.abs(zahnarzt.width - (fr.w - 6)), `block ${zahnarzt.width} of the column ${fr.w}`).toBeLessThanOrEqual(2);
    expect(zahnarzt.x, 'from the column’s left edge').toBeLessThanOrEqual(fr.x + 4);
    // the row's height is the stock's: paging on and back (the phone pages by day, the week by week) moves the grid's top by 0 px
    // r13-gk2 (N187, R5-E6): the phone's head has no ‹ › any more – kalenderBlaettern pages by the arrows where they stand, else
    // by the keys ← → (the same command)
    for (const dir of ['vor', 'zurück', 'zurück'] as const) {
      await kalenderBlaettern(page, dir);
      await page.waitForTimeout(800);
      expect((await body(page)).edge, `the grid’s top after „${dir}“`).toBe(edge);
    }
  });
});

test.describe('Stunden-Ansicht: „Ganztägig“ mit einer Zeile (R13-KF2-B2)', { tag: ['@kalender', '@desktop'] }, () => {
  // 400 px high: the row's share (12 %) leaves one line per item (allDayLineBudget) – the name is only spoken, the block one line
  test.use({ viewport: { width: 1440, height: 400 } });
  test('a low window: the range item keeps one line (no name line), its label still names the range; it stays inside the row', async ({ page }) => {
    await scene(page);
    await hours(page);
    const info = await blockInfo(page, 'mi-1');
    expect(info).not.toBeNull();
    expect(info!.meta, 'no name line in a row of one line').toBe('');
    expect(info!.label).toContain(', Nachmittagsschicht');
    expect(info!.rect.h, `one line high (${info!.rect.h})`).toBeLessThanOrEqual(27);
    expect(info!.rect.y + info!.rect.h, 'inside the all-day row').toBeLessThanOrEqual((await body(page)).edge + 1);
  });
});

test.describe('Stunden-Ansicht: Ziehen in „Ganztägig“ (KF2 Anf. 5b)', { tag: ['@kalender', '@desktop', '@ipad'] }, () => {
  test('a range item to another day in „Ganztägig“ keeps its range, the clock time stays empty – the label says so, one undo entry', async ({ page }) => {
    await scene(page);
    await hours(page);
    const before = await stored(page, 'mi-1');
    expect(before.item).toEqual({ date: '2026-10-07', timeRangeId: 'tr-nachmittag', start: undefined, end: undefined });
    const from = await grab(page, 'mi-1');
    const di = await dayRect(page, 'Di 6');
    const label = await dragAndRead(page, from, { x: di.x + di.w / 2, y: from.y });
    expect(label, 'the ghost names the range it keeps').toContain('Di 6. · Nachmittagsschicht');
    const after = await stored(page, 'mi-1');
    expect(after.item, 'only the day changed').toEqual({ date: '2026-10-06', timeRangeId: 'tr-nachmittag', start: undefined, end: undefined });
    expect(after.undo - before.undo, 'one undo entry for the gesture').toBe(1);
    // where the ghost said: Tuesday's all-day row, with its name line
    const info = await blockInfo(page, 'mi-1');
    const row = await dayRect(page, 'Di 6');
    expect(info!.rect.x).toBeGreaterThanOrEqual(row.x - 1);
    expect(info!.rect.y + info!.rect.h).toBeLessThanOrEqual((await body(page)).edge + 1);
    expect(info!.meta).toBe(await rangeLine(page, info!.rect.w, 'Nachmittagsschicht'));
    expect(info!.label).toContain(', Nachmittagsschicht');
    // back onto its own day (Tuesday, elsewhere in its cell): nothing changes, no further undo entry
    const again = await grab(page, 'mi-1');
    await dragAndRead(page, again, { x: row.x + row.w / 2 + (finger() ? -12 : 24), y: again.y + 3 });
    const same = await stored(page, 'mi-1');
    expect(same.item).toEqual(after.item);
    expect(same.undo).toBe(after.undo);
    // one undo: the whole gesture back
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await stored(page, 'mi-1')).item).toEqual(before.item);
  });

  // R13-KF2-B3: the routine's day stands in „Ganztägig“ with its range's name – it moves there to another day of its week as an item
  // does (before: „Nur mit Uhrzeit“, the drop was refused); the day entry has the new day, the rule's range stays (no moved range)
  test('R13-KF2-B3: a routine day of a range moves in „Ganztägig“ to another day of its week – the range stays, one undo entry', async ({ page }) => {
    await scene(page);
    await hours(page);
    const more = page.locator(CUR).getByRole('button', { name: /weitere ganztägig zeigen/ }).first();
    if (await more.count()) {
      if (finger()) await more.tap();
      else await more.click();
      await page.waitForTimeout(500);
    }
    const before = await routineDays(page);
    expect(before.days, 'no day entry yet').toEqual([]);
    const from = await grab(page, ROUTINE_DAY);
    const mi = await dayRect(page, 'Mi 7');
    const label = await dragAndRead(page, from, { x: mi.x + mi.w / 2, y: from.y });
    expect(label, 'the ghost names the day and the range it keeps').toContain('Mi 7. · Nachmittagsschicht');
    const after = await routineDays(page);
    expect(after.days, 'the new day only').toEqual([{ key: '2026-10-09', movedDate: '2026-10-07', movedStart: undefined, movedEnd: undefined, movedTimeRangeId: undefined }]);
    expect(after.undo - before.undo, 'one undo entry').toBe(1);
    const info = await blockInfo(page, ROUTINE_DAY);
    expect(info!.rect.x, 'in Wednesday’s column').toBeGreaterThanOrEqual(mi.x - 1);
    expect(info!.rect.x + info!.rect.w).toBeLessThanOrEqual(mi.x + mi.w + 1);
    expect(info!.rect.y + info!.rect.h, 'in „Ganztägig“').toBeLessThanOrEqual((await body(page)).edge + 1);
    expect(info!.meta).toBe(await rangeLine(page, info!.rect.w, 'Nachmittagsschicht'));
    expect(info!.label).toContain(', Nachmittagsschicht');
  });

  // R13-KF2-B4: a range item stands in „Ganztägig“, which does not scroll – after the grid scrolled under the drag, Esc flies its
  // ghost back to it (before: the scroll was taken off its place, the ghost ended above the window)
  test('R13-KF2-B4: Esc after the grid scrolled along – the ghost of a range item from „Ganztägig“ flies back to its place', async ({ page }) => {
    test.skip(finger(), 'the mouse drags to the window’s edge; the finger’s path is the same code');
    await scene(page);
    await hours(page);
    const src = await boxOf(block(page, 'mi-1'));
    const scroll0 = (await body(page)).scroll;
    const from = await grab(page, 'mi-1');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    // r14-kl (requirement 2, E3): the window's foot is the „Löschen“ bar's while an item is lifted – the band that scrolls sits right
    // above it (before: 8 px above the window's edge, L-78; there the bar takes the item now and nothing scrolls)
    const bar = await boxOf(page.locator('[data-tabscene="active"] [data-deletebar]').first());
    const band = bar.y - 10;
    for (let i = 1; i <= 20; i++) await page.mouse.move(from.x + 5, from.y + ((band - from.y) * i) / 20);
    await page.waitForTimeout(1200);
    expect((await body(page)).scroll - scroll0, 'the grid scrolled along').toBeGreaterThan(100);
    // the ghost's way after Esc, frame by frame while it shows: where it ends
    const track = page.evaluate(
      () =>
        new Promise<number[]>((resolve) => {
          const out: number[] = [];
          const t0 = performance.now();
          const step = () => {
            const g = document.querySelector<HTMLElement>('[data-dragghost]');
            if (g && Number(getComputedStyle(g).opacity) > 0.05) out.push(g.getBoundingClientRect().top);
            if (performance.now() - t0 < 900) requestAnimationFrame(step);
            else resolve(out);
          };
          requestAnimationFrame(step);
        }),
    );
    await page.keyboard.press('Escape');
    const ys = await track;
    await page.mouse.up();
    expect(ys.length, 'the ghost flew back').toBeGreaterThan(3);
    const end = ys[ys.length - 1];
    expect(Math.abs(end - src.y), `the ghost ends at its place (${Math.round(end)} for ${Math.round(src.y)})`).toBeLessThanOrEqual(12);
    expect(Math.min(...ys), 'never above the window').toBeGreaterThan(0);
    // landed: the item still where it was, nothing stored
    expect((await stored(page, 'mi-1')).item).toEqual({ date: '2026-10-07', timeRangeId: 'tr-nachmittag', start: undefined, end: undefined });
  });

  test('an all-day item stays Stufe 1 on another day (as before); a range item onto a clock time takes it and leaves its range', async ({ page }) => {
    await scene(page);
    await hours(page);
    // the all-day item of Friday onto Saturday's row: Stufe 1, no range, no time. R13-KD3-B8: the item moves by the finger's
    // travel – at the iPad its grip may stand over Saturday already (the title sheet reaches out to the right), so the finger goes
    // one day to the right from where it took the item, not to Saturday's middle
    const from = await grab(page, 'fr-ganz');
    const sa = await dayRect(page, 'Sa 10');
    const fr = await dayRect(page, 'Fr 9, heute');
    const label = await dragAndRead(page, from, { x: from.x + (sa.x - fr.x), y: from.y });
    expect(label).toContain('Sa 10. · ganztägig');
    expect((await stored(page, 'fr-ganz')).item).toEqual({ date: '2026-10-10', timeRangeId: undefined, start: undefined, end: undefined });
    // „Paket abholen“ (Nachmittagsschicht, Wednesday) onto Saturday 14:00: the clock time with the default duration (one hour)
    const chip = await grab(page, 'mi-1');
    const top = (await boxOf(block(page, 'mi-1'))).y;
    const y14 = await hourY(page, '14:00');
    const mi = await dayRect(page, 'Mi 7');
    const time = await dragAndRead(page, chip, { x: chip.x + (sa.x - mi.x), y: y14 + (chip.y - top) + 4 });
    expect(time).toContain('Sa 10. · 14:00–15:00');
    expect((await stored(page, 'mi-1')).item).toEqual({ date: '2026-10-10', start: '14:00', end: '15:00', timeRangeId: undefined });
  });
});

test.describe('Stunden-Ansicht: Bildvergleich „Ganztägig“ mit Bereichs-Aufgaben', { tag: ['@kalender', '@desktop'] }, () => {
  for (const scheme of ['light', 'dark'] as const) {
    test.describe(scheme, () => {
      test.use({ colorScheme: scheme });
      test(`Mi to Fr: the all-day row with the range names and the grid without bands (${scheme}) @visual`, async ({ page }) => {
        await scene(page);
        await hours(page);
        await page.mouse.move(5, 5);
        await page.waitForTimeout(300);
        const mi = await dayRect(page, 'Mi 7');
        const fr = await dayRect(page, 'Fr 9, heute');
        const y13 = await hourY(page, '13:00');
        await expect(page).toHaveScreenshot(`stunden-ganztaegig-${scheme}.png`, {
          maxDiffPixelRatio: 0.01,
          animations: 'disabled',
          clip: { x: mi.x - 2, y: mi.y, width: fr.x + fr.w - mi.x + 4, height: y13 - mi.y },
        });
      });
    });
  }
});

// r13-kd6b (KD6b-E3): in the hour view's „Ganztägig“ an item sorts within its group – the day's all-day items, or the items of one
// range – and the mark stands only there; a range item keeps its range (KF2 requirement 5b). The order after a reload is the shown one.
test.describe('Stunden-Ansicht: Sortieren in „Ganztägig“ nach Gruppen (r13-kd6b, KD6b-E3)', { tag: ['@kalender', '@desktop'] }, () => {
  test('a range item drawn above its neighbour of the same range lands there, its range unchanged; drawn over the all-day item it stays in its group (its start); one undo entry each', async ({ page }) => {
    await gotoReady(page, SEED);
    n = 0;
    const own = [
      item('d1', 'col-1', 'Geburtstag Bea', { date: '2026-10-09' }),
      item('n1', 'col-2', 'Paket Post', { date: '2026-10-09', timeRangeId: 'tr-nachmittag' }),
      item('n2', 'col-3', 'Rad holen', { date: '2026-10-09', timeRangeId: 'tr-nachmittag' }),
    ];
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
      own,
    );
    await gotoReady(page, '/calendar');
    await hours(page);
    // all one below the other: the all-day item, then the range's items by key
    await page.locator(CUR).getByRole('button', { name: /weitere ganztägig zeigen/ }).first().click();
    await page.waitForTimeout(500);
    const order = async () => {
      const ids = ['d1', 'n1', 'n2'];
      await page.waitForTimeout(400);
      const rs = await Promise.all(ids.map(async (id) => ({ id, y: (await boxOf(block(page, id))).y })));
      return rs.sort((a, b) => a.y - b.y).map((x) => x.id);
    };
    expect(await order()).toEqual(['d1', 'n1', 'n2']);
    const before = await stored(page, 'n2');
    const n1 = await boxOf(block(page, 'n1'));
    await dragAndRead(page, await grab(page, 'n2'), { x: n1.x + n1.width / 2, y: n1.y + 4 });
    expect(await order(), 'n2 above n1').toEqual(['d1', 'n2', 'n1']);
    const after = await stored(page, 'n2');
    expect(after.item, 'its range unchanged (only its key)').toEqual(before.item);
    expect(after.undo - before.undo, 'one undo entry').toBe(1);
    // over the all-day item: the place never leaves its group – n1 takes the group's start (after d1), d1 stays
    const d1 = await boxOf(block(page, 'd1'));
    await dragAndRead(page, await grab(page, 'n1'), { x: d1.x + d1.width / 2, y: d1.y + 4 });
    expect(await order(), 'n1 at its group’s start').toEqual(['d1', 'n1', 'n2']);
    expect((await stored(page, 'n1')).item?.timeRangeId).toBe('tr-nachmittag');
    expect((await stored(page, 'd1')).item, 'the all-day item unchanged').toEqual({ date: '2026-10-09', start: undefined, end: undefined, timeRangeId: undefined });
    await page.reload();
    await gotoReady(page, '/calendar');
    await hours(page);
    const more = page.locator(CUR).getByRole('button', { name: /weitere ganztägig zeigen/ }).first();
    if (await more.count()) await more.click();
    expect(await order(), 'after a reload').toEqual(['d1', 'n1', 'n2']);
  });
});
