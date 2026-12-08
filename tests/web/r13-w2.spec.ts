// r13-w2 (Auftrag runde13-wiederholungen, Paket W2): a daily routine on the board at the desktop – the week item with its seven
// points and the today row, „Haken heute“, „Nachtragen“ per point with the mouse, undo, the week items created after loading (one
// per series and week, also after a reload and on a week change), no render of a routine card per drag frame (with its counter
// case), heights and landing places exact next to routine cards, the card's style unchanged; W-E10 (a week item with points
// springs back from another week on every way, one with a single day wanders), „Erledigte ausblenden“ over the mirror; at the
// iPad the points are a display and the circle of today a 44-px target, on the phone the large circle. Nachbesserung: a card
// without points keeps flame and goal out of its title line (R13-W2-B6, desktop and iPad), a routine with points leads its cell
// so its points stand at the same place every week (R13-W2-B7).
// Test data: `?routines=3` – rt-1 and rt-3 in „Interessen/Projekte“, rt-2 in „Medizin“, daily since Monday 2026-09-14 (W38),
// past days checked by chance, today (Friday 2026-10-09, KW 41) open.

import type { Page } from '@playwright/test';

import { AUTO_SCROLL } from '../../src/core/physics/autoScroll';

import { boxOf, expect, fixClock, gotoReady, mouseDrag, onScreen, test } from './fixtures';

const SEED = '/?seed=42&weeks=6&cols=2&perCell=3&routines=3';
/** Four columns: one sub-column per cell at 1440 px; rt-1 and rt-5 in „Interessen/Projekte“. */
const SEED_NARROW = '/?seed=42&weeks=6&cols=4&perCell=3&routines=5';
const TODAY = '2026-10-09';
const W41 = '2026-W41';

const rows = (page: Page, sid: string, week: string) => page.locator(`[data-tabscene="active"] [data-routinerows="${sid}|${week}"]`);
const todayCheck = (page: Page, sid: string) => page.locator(`[data-tabscene="active"] [data-routinecheck="${sid}"]`);
const dot = (page: Page, sid: string, week: string, date: string) => rows(page, sid, week).locator(`[data-dot="${date}"]`);
const card = (page: Page, id: string) => page.locator(`[data-tabscene="active"] [data-itemid="${id}"]`);

/** Week items per series and week as stored (the creation runs after the first render, in an idle moment). */
async function storedWeekItems(page: Page): Promise<Record<string, number>> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, bad) => {
      const req = indexedDB.open('boardy');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => bad(req.error);
    });
    const all = await new Promise<{ id: string; week: string; recurrenceId?: string }[]>((ok) => {
      const r = db.transaction(['items'], 'readonly').objectStore('items').getAll();
      r.onsuccess = () => ok(r.result as { id: string; week: string; recurrenceId?: string }[]);
    });
    db.close();
    const out: Record<string, number> = {};
    for (const it of all) if (it.recurrenceId) out[`${it.recurrenceId}|${it.week}`] = (out[`${it.recurrenceId}|${it.week}`] ?? 0) + 1;
    return out;
  });
}

async function routinesReady(page: Page, series = 3): Promise<void> {
  await expect(todayCheck(page, 'rt-1')).toHaveCount(1);
  await expect.poll(async () => Object.keys(await storedWeekItems(page)).length).toBe(series * 12);
}

/** The stored week of an item (IndexedDB). */
async function storedWeek(page: Page, id: string): Promise<string | undefined> {
  return page.evaluate(async (itemId) => {
    const db = await new Promise<IDBDatabase>((ok, bad) => {
      const req = indexedDB.open('boardy');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => bad(req.error);
    });
    const row = await new Promise<{ week?: string } | undefined>((ok) => {
      const r = db.transaction(['items'], 'readonly').objectStore('items').get(itemId);
      r.onsuccess = () => ok(r.result as { week?: string } | undefined);
    });
    db.close();
    return row?.week;
  }, id);
}

/** Puts rules into the database (until W3 brings the section „Wiederholen“, the specs write rules this way), then reloads. */
async function addRule(page: Page, rule: Record<string, unknown> | Record<string, unknown>[]): Promise<void> {
  await page.evaluate(async (list) => {
    const db = await new Promise<IDBDatabase>((ok, bad) => {
      const req = indexedDB.open('boardy');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => bad(req.error);
    });
    await new Promise<void>((ok, bad) => {
      const tx = db.transaction(['recurrences'], 'readwrite');
      for (const r of list) tx.objectStore('recurrences').put(r);
      tx.oncomplete = () => ok();
      tx.onerror = () => bad(tx.error);
    });
    db.close();
  }, Array.isArray(rule) ? rule : [rule]);
  await page.reload();
}

/** A weekly rule in „Interessen/Projekte“ (col-1) since KW 38. */
const weekly = (id: string, title: string, over: Record<string, unknown> = {}) => ({ id, seriesId: id, title, columnId: 'col-1', unit: 'week', every: 1, from: '2026-09-14', createdAt: 1, updatedAt: 1, ...over });
/** R13-W2-B6: on Friday with „Als Routine zählen“ and a goal of 12, the same without counting, without a day with a goal of 100. */
const NO_POINTS_RULES = [
  weekly('wg', 'Wochenrückblick', { weekdays: [5], counts: true, goal: { target: 12, since: '2026-09-14', atGoal: 'continue' } }),
  weekly('wn', 'Wochenrückblick', { weekdays: [5] }),
  weekly('fr', 'Steuererklärung', { counts: true, goal: { target: 100, since: '2026-09-14', atGoal: 'continue' } }),
];

type Rect = { left: number; top: number; right: number; bottom: number; width: number; height: number };
interface NoPointsFacts {
  card: Rect;
  title: Rect;
  repeat: Rect;
  goal: Rect | null;
  meta: string;
  /** Widest word of the title in its own font (canvas) – wider than the title box means a break inside the word. */
  widestWord: number;
}

/** Title, `Repeat`, goal and meta line of the card `id` – the geometry R13-W2-B6 is about. */
async function noPointsFacts(page: Page, id: string): Promise<NoPointsFacts> {
  await card(page, id).scrollIntoViewIfNeeded();
  return card(page, id).evaluate((el) => {
    const rect = (e: Element): Rect => {
      const r = e.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const t = el.querySelector<HTMLElement>('[data-cardtitle]')!;
    const ctx = document.createElement('canvas').getContext('2d')!;
    const cs = getComputedStyle(t);
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const widestWord = Math.max(...t.innerText.split(/\s+/).map((w) => ctx.measureText(w).width));
    const goal = el.querySelector('[data-routinegoal]');
    const meta = (t.parentElement!.nextElementSibling as HTMLElement | null)?.innerText ?? '';
    return { card: rect(el), title: rect(t), repeat: rect(el.querySelector('[data-routinesigns]')!), goal: goal ? rect(goal) : null, meta, widestWord };
  });
}

const overlaps = (a: Rect, b: Rect) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

/** R13-W2-B6: the title of a card without points keeps only the reserve of `Repeat`; flame and goal stand in the meta line. */
async function expectNoPointsCards(page: Page): Promise<void> {
  const counted = await noPointsFacts(page, `wg~${W41}`);
  const plain = await noPointsFacts(page, `wn~${W41}`);
  const anyDay = await noPointsFacts(page, `fr~${W41}`);
  // counting and goal take nothing from the title: it wraps as the same routine's without them
  expect(Math.abs(counted.title.width - plain.title.width), 'title width with and without counting').toBeLessThanOrEqual(0.5);
  expect(Math.abs(anyDay.title.width - plain.title.width), 'title width of the card without a day').toBeLessThanOrEqual(0.5);
  expect(counted.title.height).toBe(plain.title.height);
  for (const [name, f, text, meta] of [
    // r14-gf9 (Robin N220): Friday is today – „heute“ (before: „Fr“)
    ['wg', counted, '0/12', 'heute'],
    ['fr', anyDay, '0/100', 'jede Woche'],
  ] as const) {
    // the goal in the meta line: below the title, inside the card, never over the title or `Repeat`
    expect(f.goal, `${name} goal`).not.toBeNull();
    expect(f.goal!.top, `${name} goal below the title`).toBeGreaterThanOrEqual(f.title.bottom - 0.5);
    expect(f.goal!.bottom, `${name} goal inside the card`).toBeLessThanOrEqual(f.card.bottom);
    expect(f.goal!.right, `${name} goal left of the card's edge`).toBeLessThanOrEqual(f.card.right);
    expect(overlaps(f.goal!, f.title), `${name} goal over the title`).toBe(false);
    expect(overlaps(f.repeat, f.title), `${name} Repeat over the title`).toBe(false);
    expect(f.meta, `${name} meta line`).toContain(meta);
    await expect(card(page, `${name}~${W41}`).locator('[data-routinegoal]')).toHaveAttribute('data-routinegoal', text);
  }
  // another week: no goal, the card as without counting
  await expect(card(page, 'wg~2026-W40').locator('[data-routinegoal]')).toHaveCount(0);
  // heights: the layout counts the meta line the rule gives (every card 8 px below the one before it)
  expectStacked(await cellOrder(page, W41, 'col-1'));
}

const toast = (page: Page) => page.getByRole('alert');
const WEEK_TOAST = 'Einzelne Tage verschiebst du im Kalender';

type Box = { id: string; x: number; y: number; h: number };

/** The cards of a cell in the board's order (sortKey, as stored) with their boxes on the screen. */
async function cellOrder(page: Page, week: string, columnId: string): Promise<Box[]> {
  return page.evaluate(
    async ({ week, columnId }) => {
      const db = await new Promise<IDBDatabase>((ok, bad) => {
        const req = indexedDB.open('boardy');
        req.onsuccess = () => ok(req.result);
        req.onerror = () => bad(req.error);
      });
      const all = await new Promise<{ id: string; week: string; columnId: string; sortKey: string }[]>((ok) => {
        const r = db.transaction(['items'], 'readonly').objectStore('items').getAll();
        r.onsuccess = () => ok(r.result as { id: string; week: string; columnId: string; sortKey: string }[]);
      });
      db.close();
      const ids = all.filter((i) => i.week === week && i.columnId === columnId).sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : a.id < b.id ? -1 : 1)).map((i) => i.id);
      return ids.map((id) => {
        const r = document.querySelector(`[data-tabscene="active"] [data-itemid="${id}"]`)!.getBoundingClientRect();
        return { id, x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10, h: Math.round(r.height * 10) / 10 };
      });
    },
    { week, columnId },
  );
}

/**
 * Every sub-column of a cell: each card 8 px (the card gap) below the one before it, ± 1 px – the heights the layout and its hit
 * tests used are the drawn ones (no overlap, no hole next to a routine card). `single`: the cell has one sub-column.
 */
function expectStacked(cell: Box[], single = false): void {
  const columns = new Map<number, Box[]>();
  for (const b of cell) {
    const key = [...columns.keys()].find((x) => Math.abs(x - b.x) <= 1) ?? b.x;
    columns.set(key, [...(columns.get(key) ?? []), b]);
  }
  if (single) expect(columns.size, 'one sub-column').toBe(1);
  for (const list of columns.values()) {
    list.sort((a, b) => a.y - b.y);
    for (let i = 1; i < list.length; i++) expect(Math.abs(list[i].y - (list[i - 1].y + list[i - 1].h + 8)), `gap above ${list[i].id}`).toBeLessThanOrEqual(1);
  }
}

type Counts = Record<string, number>;
const windowStart = (page: Page, label: string) => page.evaluate((l) => (window as unknown as { __appRenderWindow: { start(l: string): boolean } }).__appRenderWindow.start(l), label);
const windowStop = (page: Page) => page.evaluate(() => (window as unknown as { __appRenderWindow: { stop(): Counts } }).__appRenderWindow.stop());

test.describe('r13-w2: Routine im Wochenboard @desktop', { tag: ['@desktop', '@board'] }, () => {
  test('Haken heute: der Kreis der Heute-Zeile hakt heute ab, Punkt und Toast folgen, Rückgängig nimmt es zurück', async ({ page }) => {
    await gotoReady(page, SEED);
    await routinesReady(page);
    // r14-gf9 (Robin N220, K17): „heute“ as in the card's meta line (before: „heute Fr · täglich“)
    await expect(page.locator('[data-routinetoday="rt-1"]')).toHaveText('heute · täglich');
    const check = todayCheck(page, 'rt-1');
    await expect(check).toHaveAttribute('aria-checked', 'false');
    await expect(dot(page, 'rt-1', W41, TODAY)).toHaveAttribute('data-dotstate', 'open');
    await check.click();
    await expect(check).toHaveAttribute('aria-checked', 'true');
    await expect(dot(page, 'rt-1', W41, TODAY)).toHaveAttribute('data-dotstate', 'done');
    await expect(page.getByText('Erledigt', { exact: true }).first()).toBeVisible();
    // a click on the circle never selects the card (no details, no ?item=)
    expect(new URL(page.url()).searchParams.get('item')).toBeNull();
    await page.keyboard.press('Control+z');
    await expect(check).toHaveAttribute('aria-checked', 'false');
    await expect(dot(page, 'rt-1', W41, TODAY)).toHaveAttribute('data-dotstate', 'open');
  });

  test('Nachtragen per Punkt: ein vergangener Punkt schaltet mit der Maus, Tooltip mit Datum; künftige reagieren nicht', async ({ page }) => {
    await gotoReady(page, SEED);
    await routinesReady(page);
    const wed = dot(page, 'rt-1', W41, '2026-10-07');
    const before = await wed.getAttribute('data-dotstate');
    expect(['done', 'missed']).toContain(before);
    await wed.hover();
    await expect(wed).toHaveAttribute('title', /^Mittwoch, 7\. Oktober: (geschafft|verpasst) – Klick: (wieder offen|nachtragen)$/);
    await wed.click();
    const after = before === 'done' ? 'missed' : 'done';
    await expect(wed).toHaveAttribute('data-dotstate', after);
    await expect(page.getByText(before === 'done' ? 'Wieder offen: Mi 7. Okt' : 'Nachgetragen: Mi 7. Okt', { exact: true }).first()).toBeVisible();
    expect(new URL(page.url()).searchParams.get('item')).toBeNull();
    // the future: no target, a click changes nothing
    const sat = dot(page, 'rt-1', W41, '2026-10-10');
    await expect(sat).toHaveAttribute('data-dotstate', 'upcoming');
    await expect(sat).not.toHaveAttribute('role', 'checkbox');
    expect(await sat.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
    // undo brings the past point back
    await page.keyboard.press('Control+z');
    await expect(wed).toHaveAttribute('data-dotstate', before!);
  });

  test('Erzeugen nach dem Laden: je Serie und Woche genau ein Kasterl, Woche des Beginns bis 8 Wochen nach der aktuellen – auch nach dem Neuladen', async ({ page }) => {
    await gotoReady(page, SEED);
    await routinesReady(page);
    const first = await storedWeekItems(page);
    // W38 (start) … W49 (current W41 + 8) for each of the three series, one each
    const weeks = Array.from({ length: 12 }, (_, k) => `2026-W${38 + k}`);
    for (const sid of ['rt-1', 'rt-2', 'rt-3']) for (const w of weeks) expect(first[`${sid}|${w}`], `${sid}|${w}`).toBe(1);
    expect(Object.keys(first)).toHaveLength(36);
    await page.reload();
    await gotoReady(page, '/');
    await expect(todayCheck(page, 'rt-1')).toHaveCount(1);
    // give the creation after the first render its idle moment, then count again
    await page.waitForTimeout(1500);
    expect(await storedWeekItems(page)).toEqual(first);
    await expect(rows(page, 'rt-1', W41)).toHaveCount(1);
  });

  test('Höhen exakt: Titel, Punkte und Heute-Zeile liegen im Kasterl, das so hoch ist, wie das Layout es rechnet; Stil wie jedes Kasterl', async ({ page }) => {
    await gotoReady(page, SEED);
    await routinesReady(page);
    const facts = await page.evaluate(() => {
      const out: { id: string; cardH: number; titleH: number; titleBottom: number; rowsTop: number; rowsBottom: number; dotsH: number }[] = [];
      for (const el of document.querySelectorAll<HTMLElement>('[data-tabscene="active"] [data-routinerows]')) {
        const wrap = el.parentElement!;
        const r = wrap.getBoundingClientRect();
        const t = wrap.querySelector('[data-cardtitle]')!.getBoundingClientRect();
        const rows = el.getBoundingClientRect();
        out.push({ id: el.dataset.routinerows!, cardH: r.height, titleH: t.height, titleBottom: t.bottom - r.top, rowsTop: rows.top - r.top, rowsBottom: r.bottom - rows.bottom, dotsH: (el.firstElementChild as HTMLElement).getBoundingClientRect().height });
      }
      return out;
    });
    expect(facts.length).toBeGreaterThan(3);
    // compact density at the desktop (padding 6, title line 18): current week + points row (4 + 12) + today row (2 + 20); r13-kh1
    // (KH1-E2): in a plain cell at least the rest height R1 = 48 (a one-line card of another week, 46, is raised by 2 px – the title
    // stays at the top, the rows at the foot)
    for (const f of facts) {
      const current = f.id.endsWith(`|${W41}`);
      const extra = 4 + 12 + (current ? 2 + 20 : 0);
      expect(Math.abs(f.cardH - Math.max(48, f.titleH + 2 * 6 + extra)), `${f.id} height`).toBeLessThanOrEqual(1);
      expect(f.rowsTop - f.titleBottom, `${f.id} gap under the title`).toBeGreaterThanOrEqual(3.5);
      expect(Math.abs(f.rowsBottom - 6), `${f.id} bottom padding`).toBeLessThanOrEqual(0.5);
      expect(f.dotsH).toBe(12);
    }
    // the cell with two routine cards (two sub-columns at two columns): every card 8 px below the one before it
    expectStacked(await cellOrder(page, W41, 'col-1'));
    // N025: the routine card's frame is every card's frame (same column)
    const style = (id: string) =>
      card(page, id).evaluate((el) => {
        const root = el.firstElementChild as HTMLElement;
        const cs = getComputedStyle(root);
        const stripe = getComputedStyle(root.firstElementChild as HTMLElement);
        return { radius: cs.borderTopLeftRadius, border: cs.borderTopWidth, bg: cs.backgroundColor, padL: cs.paddingLeft, padR: cs.paddingRight, stripeW: stripe.width, stripeBg: stripe.backgroundColor };
      });
    const plainId = await (await onScreen(page.locator('[data-tabscene="active"] [data-itemid^="it-4-col-1-"]'))).getAttribute('data-itemid');
    expect(await style(`rt-1~${W41}`)).toEqual(await style(plainId!));
  });

  test('Treffer und Endlage neben Routine-Kasterln: vor und hinter dem Kasterl, jede Lücke 8 px ± 1 px', async ({ page }) => {
    await gotoReady(page, SEED_NARROW);
    await routinesReady(page, 5);
    const r3 = card(page, `rt-5~${W41}`);
    const source = await onScreen(page.locator('[data-tabscene="active"] [data-itemid^="it-4-col-2-"]'), { inset: { top: 120, bottom: 120 } });
    const id = (await source.getAttribute('data-itemid'))!;
    const from = await boxOf(source);
    // into the upper part of rt-5 (the second card of its cell, after rt-1: routines lead it, R13-W2-B7): the card lands right before it
    const target = await boxOf(r3);
    await mouseDrag(page, { x: from.x + 30, y: from.y + from.height / 2 }, { x: target.x + 40, y: target.y + 6 }, { steps: 24 });
    await page.waitForTimeout(900);
    let cell = await cellOrder(page, W41, 'col-1');
    test.info().annotations.push({ type: 'cell-before-rt-5', description: JSON.stringify(cell) });
    expect(cell.map((c) => c.id).indexOf(id), 'landed right before rt-5').toBe(cell.map((c) => c.id).indexOf(`rt-5~${W41}`) - 1);
    expectStacked(cell, true);
    // into the lower part of rt-5: right after it
    const t2 = await boxOf(r3);
    const m2 = await boxOf(card(page, id));
    await mouseDrag(page, { x: m2.x + 30, y: m2.y + m2.height / 2 }, { x: t2.x + 40, y: t2.y + t2.height - 6 }, { steps: 24 });
    await page.waitForTimeout(900);
    cell = await cellOrder(page, W41, 'col-1');
    test.info().annotations.push({ type: 'cell-after-rt-5', description: JSON.stringify(cell) });
    expect(cell.map((c) => c.id).indexOf(id), 'landed right after rt-5').toBe(cell.map((c) => c.id).indexOf(`rt-5~${W41}`) + 1);
    expectStacked(cell, true);
  });

  const LOADS = [
    { name: 'drei Routinen', url: `${SEED}&hud=1`, series: 3 },
    { name: 'Messlast routines=20', url: '/?seed=42&weeks=26&cols=4&perCell=10&routines=20&hud=1', series: 20 },
  ];
  for (const load of LOADS) {
    test(`Render-Probe (${load.name}): beim Ziehen über Routine-Kasterl 0 Renders der Routine-Teile; Haken heute rendert genau ein Kasterl (Gegenfall)`, async ({ page }) => {
      await gotoReady(page, load.url);
      await routinesReady(page, load.series);
      await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow)).toBe('object');
      // counter case: a check renders the rows of that one card (and its signs), no other card
      await todayCheck(page, 'rt-1').scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      expect(await windowStart(page, 'check')).toBe(true);
      await todayCheck(page, 'rt-1').click();
      await expect(todayCheck(page, 'rt-1')).toHaveAttribute('aria-checked', 'true');
      await page.waitForTimeout(400);
      const check = await windowStop(page);
      test.info().annotations.push({ type: 'renders-check', description: JSON.stringify(check) });
      expect(check.RoutineRows).toBe(1);
      expect(check.Card ?? 0).toBeLessThanOrEqual(1);
      expect(check.RoutineSigns ?? 0).toBeLessThanOrEqual(1);
      // the drag: lift a card, then move it over the routine cards in view for many frames (targets change, nothing renders).
      // R13-GK3-B4 (L-78): the path is set by what it meets, not by a fixed band from the top (133, before r13-gk3 140). The source
      // and the routine cards it passes are in the same row – the current week's – and that row stands out of the edges'
      // auto-scroll zones (AUTO_SCROLL.zoneMouse under the heads and above the window's foot). The case went red when r13-gk3 moved
      // the board 7 px up (bar 57 with its hairline, no table strip): the band then held the current week's routine cards no more
      // but the next row's, the card left its own row, the next row grew by the gap and rendered once (Board 2, WeekRow 1,
      // RoutineRows 3 – measured: its rows below moved down by 36 px); within its own row the card's cell gives back what the
      // target cell takes
      const band = await page.evaluate((zone) => {
        const heads = [...document.querySelectorAll('[data-tabscene="active"] [aria-label^="Spalte "]')].map((e) => e.getBoundingClientRect().bottom);
        return { top: Math.max(...heads) + zone + 8, bottom: innerHeight - zone - 8 };
      }, AUTO_SCROLL.zoneMouse);
      const ownRow = `[data-tabscene="active"] [data-boardweek="${W41}"]`;
      // the row's top at the band's top (the scroll area is the row's scrolling ancestor), then the board stands
      await page.evaluate(
        ({ sel, y }) => {
          const el = document.querySelector(sel)!;
          let n = el.parentElement;
          while (n && !(n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
          n!.scrollTop += el.getBoundingClientRect().top - y;
        },
        { sel: ownRow, y: band.top },
      );
      await page.mouse.move(5, page.viewportSize()!.height / 2);
      await page.waitForTimeout(400);
      const routines = await page.evaluate(
        ({ sel, b }) =>
          [...document.querySelectorAll<HTMLElement>(`${sel} [data-routinerows]`)]
            .map((el) => el.parentElement!.getBoundingClientRect())
            .filter((r) => r.top > b.top && r.bottom < b.bottom && r.left > 0 && r.right < innerWidth)
            .map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height })),
        { sel: ownRow, b: band },
      );
      test.info().annotations.push({ type: 'band', description: JSON.stringify({ band, routines: routines.length }) });
      expect(routines.length, 'routine cards in view').toBeGreaterThanOrEqual(2);
      const source = await onScreen(page.locator(`${ownRow} [data-itemid^="it-"]`), { inset: { top: band.top, bottom: page.viewportSize()!.height - band.bottom } });
      const s = await boxOf(source);
      await page.mouse.move(s.x + 30, s.y + s.height / 2);
      await page.mouse.down();
      for (let i = 1; i <= 6; i++) {
        await page.mouse.move(s.x + 30 + i * 3, s.y + s.height / 2 + i * 3);
        await page.waitForTimeout(16);
      }
      await expect(page.locator('[data-dragghost]')).toHaveCount(1);
      await page.waitForTimeout(200);
      // the window starts on a standing board: the mounted rows and the scroll top equal in two readings (the lift may mount the
      // drag's extra rows a frame later – their first render belongs to the lift, not to a frame of the drag)
      let standing = '';
      await expect
        .poll(
          async () => {
            const now = await page.evaluate(() => {
              const scroller = document.querySelector('[data-tabscene="active"] [data-scrollarea]');
              const weeks = [...document.querySelectorAll('[data-tabscene="active"] [data-boardweek]')].map((e) => e.getAttribute('data-boardweek'));
              return JSON.stringify({ top: scroller?.scrollTop ?? 0, weeks });
            });
            const same = now === standing;
            standing = now;
            return same;
          },
          { message: 'the board stands before the window starts' },
        )
        .toBe(true);
      const mountedRows = () => page.evaluate(() => [...document.querySelectorAll('[data-tabscene="active"] [data-boardweek]')].map((e) => `${e.getAttribute('data-boardweek')}@${Math.round(e.getBoundingClientRect().top)}`).join(' '));
      const rowsAtStart = await mountedRows();
      expect(await windowStart(page, 'drag')).toBe(true);
      let x = s.x + 48;
      let y = s.y + s.height / 2 + 18;
      // the routine cards of the first row in view (they lead their cells, R13-W2-B7), whose cells hold other cards too: entering
      // them opens a gap and nothing else. (A cell that gets its second card changes its sub-columns and renders its row once –
      // the board's way with any card, not a routine's; the rows after the seed's weeks hold routines only.)
      const sorted = [...routines].sort((a, b) => a.y - b.y || a.x - b.x);
      const firstRow = sorted.filter((r) => Math.abs(r.y - sorted[0].y) < 2).slice(0, 4);
      expect(firstRow.length, 'routine cards in the first row').toBeGreaterThanOrEqual(2);
      const path = firstRow.flatMap((r) => [{ x: r.x + 40, y: r.y + 5 }, { x: r.x + 40, y: r.y + r.h - 5 }]);
      let frames = 0;
      for (const to of path) {
        for (let i = 1; i <= 12; i++) {
          await page.mouse.move(x + ((to.x - x) * i) / 12, y + ((to.y - y) * i) / 12);
          await page.waitForTimeout(16);
          frames++;
        }
        x = to.x;
        y = to.y;
      }
      const drag = await windowStop(page);
      test.info().annotations.push({ type: 'rows', description: JSON.stringify({ start: rowsAtStart, end: await mountedRows(), source: s, path }) });
      // the counter case of the same gesture (R13-W2-B2): the next window takes its end – Esc sends the ghost home and the drag
      // layer drops it (> 0 renders), so the probe counts while the card is held
      expect(await windowStart(page, 'drop')).toBe(true);
      await page.keyboard.press('Escape');
      // R13-GK3-B4: Esc acts in the next frame – the release waits for it (before, mouse.up could still drop the card: toast „In KW
      // 42 verschoben“)
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      await page.mouse.up();
      await expect(page.locator('[data-dragghost]')).toHaveCount(0);
      await page.waitForTimeout(300);
      const drop = await windowStop(page);
      test.info().annotations.push({ type: 'renders-drag', description: JSON.stringify({ frames, ...drag }) });
      test.info().annotations.push({ type: 'renders-drop', description: JSON.stringify(drop) });
      expect(frames).toBeGreaterThanOrEqual(48);
      expect(drag.RoutineRows ?? 0).toBe(0);
      expect(drag.RoutineSigns ?? 0).toBe(0);
      expect(drag.Card ?? 0).toBe(0);
      expect(drop.DragLayer ?? 0, 'counter case: the drag layer renders when the ghost goes').toBeGreaterThan(0);
    });
  }

  test('W-E10: ein Punkt-Kasterl federt aus einer anderen Woche zurück (Ziehen, Menü, Taste, Heben) – mit Toast, ohne Lücke dort', async ({ page }) => {
    await gotoReady(page, SEED);
    await routinesReady(page);
    const id = `rt-1~${W41}`;
    const own = card(page, id);
    const home = await boxOf(own);
    const other = card(page, 'rt-1~2026-W42');
    await other.scrollIntoViewIfNeeded();
    const there = await boxOf(other);
    const start = await boxOf(own);
    // over another week's cell the board rests: no gap opens there (the card below stays where it was)
    await page.mouse.move(start.x + 30, start.y + 8);
    await page.mouse.down();
    const target = { x: there.x + 40, y: there.y + there.height / 2 };
    for (let i = 1; i <= 24; i++) {
      await page.mouse.move(start.x + 30 + ((target.x - start.x - 30) * i) / 24, start.y + 8 + ((target.y - start.y - 8) * i) / 24);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(300);
    const during = await boxOf(other);
    expect(Math.abs(during.y - there.y), 'no landing gap in another week').toBeLessThanOrEqual(1);
    await page.mouse.up();
    await expect(toast(page)).toContainText(WEEK_TOAST);
    await expect(page.locator('[data-dragghost]')).toHaveCount(0);
    expect(await storedWeek(page, id)).toBe(W41);
    expect((await storedWeekItems(page))[`rt-1|2026-W42`]).toBe(1);
    const back = await boxOf(own);
    expect(Math.abs(back.x - home.x) + Math.abs(back.y - start.y), 'back at its place').toBeLessThanOrEqual(2);

    // „Verschieben nach …“ – r14-mw (E25; L-78): the sheet's week bar (before the submenu „Woche“); the sheet closes with Esc
    await own.click({ button: 'right', position: { x: 12, y: 8 } });
    await page.getByRole('menuitem', { name: 'Verschieben nach …' }).click();
    const sheet = page.getByRole('dialog', { name: 'Verschieben nach', exact: true });
    await sheet.locator('[data-placepart="week"]').getByRole('button', { name: /^KW 42 ·/ }).click();
    await expect(toast(page)).toContainText(WEEK_TOAST);
    expect(await storedWeek(page, id)).toBe(W41);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);

    // a week with the keys: the nudge (Strg+Umschalt+Pfeil) and the keyboard lift (Leertaste, then a week down)
    await own.click({ position: { x: 12, y: 8 } });
    await page.keyboard.press('Escape');
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.itemid)).toBe(id);
    await page.keyboard.press('Control+Shift+ArrowDown');
    await expect(toast(page)).toContainText(WEEK_TOAST);
    await page.keyboard.press(' ');
    await expect(toast(page)).not.toContainText(WEEK_TOAST);
    await page.keyboard.press('Control+Shift+ArrowDown');
    await expect(toast(page)).toContainText(WEEK_TOAST);
    await page.keyboard.press('Escape');
    expect(await storedWeek(page, id)).toBe(W41);
  });

  test('W-E10: ein Kasterl mit einem Tag wandert in eine andere Woche, behält seine Id, die Zielwoche behält ihr eigenes', async ({ page }) => {
    await gotoReady(page, SEED);
    await routinesReady(page);
    await addRule(page, { id: 'wk-1', seriesId: 'wk-1', title: 'Wochenrückblick', columnId: 'col-1', counts: true, unit: 'week', every: 1, weekdays: [3], from: '2026-09-14', createdAt: 1, updatedAt: 1 });
    await gotoReady(page, '/');
    const one = card(page, `wk-1~${W41}`);
    await expect(one).toHaveCount(1);
    // an ordinary card with `Repeat` and its circle (no points)
    await expect(page.locator(`[data-tabscene="active"] [data-itemid="wk-1~${W41}"] [data-routinesigns="wk-1"]`)).toHaveCount(1);
    await expect(rows(page, 'wk-1', W41)).toHaveCount(0);
    await expect(page.locator('[data-tabscene="active"] [data-checkfor="wk-1~2026-W41"]')).toHaveCount(1);
    const from = await boxOf(one);
    const there = await boxOf(card(page, 'rt-1~2026-W42'));
    await mouseDrag(page, { x: from.x + 30, y: from.y + 8 }, { x: there.x + 40, y: there.y + there.height - 6 }, { steps: 24 });
    await expect.poll(() => storedWeek(page, `wk-1~${W41}`)).toBe('2026-W42');
    await expect(toast(page)).not.toContainText(WEEK_TOAST);
    const items = await storedWeekItems(page);
    expect(items['wk-1|2026-W42']).toBe(2);
    expect(items[`wk-1|${W41}`]).toBeUndefined();
  });

  test('R13-W2-B6: ohne Punkte stehen Flamme und Ziel in der Meta-Zeile – der Titel bricht nicht im Wort, nichts überdeckt ihn', async ({ page }) => {
    await gotoReady(page, SEED);
    await routinesReady(page);
    await addRule(page, NO_POINTS_RULES);
    await gotoReady(page, '/');
    for (const id of ['wg', 'wn', 'fr']) await expect(card(page, `${id}~${W41}`)).toHaveCount(1);
    await expectNoPointsCards(page);
    // at 1440 px the long words fit the title as on an ordinary card: no break inside a word („Wochenrückblic|k“ before)
    for (const id of ['wg', 'fr']) {
      const f = await noPointsFacts(page, `${id}~${W41}`);
      expect(f.widestWord, `${id}: widest word fits the title`).toBeLessThanOrEqual(f.title.width);
    }
    // the title as wide as an ordinary card's less the place of `Repeat` (14 + 4 px)
    const plainId = await (await onScreen(page.locator('[data-tabscene="active"] [data-itemid^="it-4-col-1-"]'))).getAttribute('data-itemid');
    const plainW = await card(page, plainId!).locator('[data-cardtitle]').evaluate((el) => el.getBoundingClientRect().width);
    expect(Math.abs(plainW - 18 - (await noPointsFacts(page, `wg~${W41}`)).title.width)).toBeLessThanOrEqual(0.5);
  });

  test('R13-W2-B7: die Punkte stehen in jeder Woche an derselben Stelle – das Routine-Kasterl führt seine Zelle an', async ({ page }) => {
    await gotoReady(page, SEED);
    await routinesReady(page);
    // two sub-columns per cell (two columns at 1440 px); rt-1 and rt-3 share „Interessen/Projekte“, rt-2 is in „Medizin“.
    // KW 40 to 48 – the board mounts the rows near the view only: the wheel brings each week's card into it
    const v = page.viewportSize()!;
    await page.mouse.move(v.width / 2, v.height / 2);
    for (const sid of ['rt-1', 'rt-2', 'rt-3']) {
      const xs: number[] = [];
      const dotXs: number[] = [];
      for (let k = 40; k <= 48; k++) {
        const week = `2026-W${k}`;
        const c = card(page, `${sid}~${week}`);
        for (let i = 0; i < 40 && (await c.count()) === 0; i++) {
          await page.mouse.wheel(0, k < 41 ? -300 : 300);
          await page.waitForTimeout(80);
        }
        await c.scrollIntoViewIfNeeded();
        xs.push((await boxOf(c)).x);
        dotXs.push((await boxOf(rows(page, sid, week).locator('[data-dot]').first())).x);
      }
      test.info().annotations.push({ type: `x-${sid}`, description: JSON.stringify(xs) });
      for (const x of xs) expect(Math.abs(x - xs[0]), `${sid}: card x in every week`).toBeLessThanOrEqual(1);
      for (const x of dotXs) expect(Math.abs(x - dotXs[0]), `${sid}: Monday's point x in every week`).toBeLessThanOrEqual(1);
    }
    // the routines lead their cell in the order they came (rt-1 before rt-3), the others follow
    const cell = await cellOrder(page, W41, 'col-1');
    expect(cell.slice(0, 2).map((c) => c.id)).toEqual([`rt-1~${W41}`, `rt-3~${W41}`]);
  });

  test('Erledigte ausblenden (W-E2, W-E3): eine ganz nachgetragene Woche ist erledigt und verschwindet mit dem Filter', async ({ page }) => {
    await gotoReady(page, SEED);
    await routinesReady(page);
    const W40 = '2026-W40';
    const r = rows(page, 'rt-1', W40);
    await r.scrollIntoViewIfNeeded();
    const missed = await r.locator('[data-dotstate="missed"]').evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.dot!));
    for (const date of missed) {
      await dot(page, 'rt-1', W40, date).click();
      await expect(dot(page, 'rt-1', W40, date)).toHaveAttribute('data-dotstate', 'done');
    }
    // the mirror: the week item is done (its name says so)
    await expect(card(page, `rt-1~${W40}`)).toHaveAttribute('aria-label', /erledigt/);
    // r13-u13: the switch „Erledigte anzeigen“ in the menu „Ansicht ▾“ (G3: it takes done weeks like every card)
    const menuButton = page.locator('[data-tabscene="active"]').getByRole('button', { name: /^Ansicht(?! wechseln)/ });
    const show = page.getByRole('menu', { name: 'Ansicht' }).getByRole('menuitemcheckbox', { name: /^Erledigte anzeigen/ });
    await menuButton.click();
    await show.click();
    await expect(show).toHaveAttribute('aria-checked', 'false');
    await page.keyboard.press('Escape');
    await expect(card(page, `rt-1~${W40}`)).toHaveCount(0);
    // the current week is not through: it stays
    await expect(card(page, `rt-1~${W41}`)).toHaveCount(1);
    await menuButton.click();
    await show.click();
    await page.keyboard.press('Escape');
    await expect(card(page, `rt-1~${W40}`)).toHaveCount(1);
  });
});

test.describe('r13-w2: Wochenwechsel @desktop', { tag: ['@desktop', '@board'] }, () => {
  test('mit vorgestellter Uhr: um Mitternacht zum Montag erzeugt der Store die neue Woche (aktuelle + 8), je Serie genau eines', async ({ page }) => {
    // Sunday 2026-10-11, 23:59:40 – the day clock ticks at the next full minute
    await fixClock(page, new Date('2026-10-11T23:59:40+02:00').getTime());
    await gotoReady(page, SEED);
    await expect(todayCheck(page, 'rt-1')).toHaveCount(1);
    await expect.poll(async () => Object.keys(await storedWeekItems(page)).length).toBe(36);
    expect((await storedWeekItems(page))['rt-1|2026-W50']).toBeUndefined();
    // after midnight: KW 42 is current, KW 50 comes, nothing doubles
    await expect.poll(async () => (await storedWeekItems(page))['rt-1|2026-W50'], { timeout: 45_000 }).toBe(1);
    const after = await storedWeekItems(page);
    expect(Object.keys(after)).toHaveLength(39);
    expect(Object.values(after).every((n) => n === 1)).toBe(true);
    // r14-gf9 (Robin N220): the today row says „heute“ without the weekday (before: „heute Mo“) – it stands in KW 42's card now
    await expect(page.locator('[data-routinerows="rt-1|2026-W42"] [data-routinetoday="rt-1"]')).toHaveAttribute('data-todaylabel', /^heute · /);
  });
});

test.describe('r13-w2: schmales Kasterl am iPad @ipad', { tag: ['@ipad', '@board'] }, () => {
  test('R13-W2-B9: Flamme und erreichtes Ziel laufen nie in den Kreis – erst weicht der Haken, dann die Flamme; Ziel und Tag bleiben', async ({ page }) => {
    await gotoReady(page, SEED_NARROW);
    await routinesReady(page, 5);
    // KW 30 (Monday 2026-07-20) to KW 41: twelve weeks, each one done – a streak of 12 and the goal 12/12 reached; „Lesen“ 12/100
    const since = { since: '2026-07-20', atGoal: 'continue' };
    await addRule(page, [
      { ...weekly('lg', 'Laufen', { weekdays: [5], counts: true, goal: { target: 12, ...since } }), from: '2026-07-20' },
      { ...weekly('lh', 'Lesen', { counts: true, goal: { target: 100, ...since } }), from: '2026-07-20' },
    ]);
    await gotoReady(page, '/');
    await expect(card(page, `lg~${W41}`)).toHaveCount(1);
    await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((ok, bad) => {
        const req = indexedDB.open('boardy');
        req.onsuccess = () => ok(req.result);
        req.onerror = () => bad(req.error);
      });
      const all = await new Promise<{ id: string; recurrenceId?: string; week: string; doneAt?: number }[]>((ok) => {
        const r = db.transaction(['items'], 'readonly').objectStore('items').getAll();
        r.onsuccess = () => ok(r.result);
      });
      await new Promise<void>((ok, bad) => {
        const tx = db.transaction(['items'], 'readwrite');
        for (const it of all) if ((it.recurrenceId === 'lg' || it.recurrenceId === 'lh') && it.week >= '2026-W30' && it.week <= '2026-W41') tx.objectStore('items').put({ ...it, doneAt: 1760000000000 });
        tx.oncomplete = () => ok();
        tx.onerror = () => bad(tx.error);
      });
      db.close();
    });
    await gotoReady(page, '/');
    await expect(card(page, `lg~${W41}`).locator('[data-routinegoal]')).toHaveAttribute('data-routinegoal', '12/12');
    await expect(card(page, `lh~${W41}`).locator('[data-routinegoal]')).toHaveAttribute('data-routinegoal', '12/100');
    for (const id of ['lg', 'lh']) {
      const c = card(page, `${id}~${W41}`);
      await c.scrollIntoViewIfNeeded();
      const f = await c.evaluate((el) => {
        const r = (e: Element | null) => (e ? e.getBoundingClientRect() : null);
        const goal = r(el.querySelector('[data-routinegoal]'))!;
        const signs = el.querySelector('[data-routinegoal]')!.parentElement!.parentElement!;
        const row = r(signs.parentElement)!;
        const shown = (b: DOMRect | null) => !!b && b.top >= row.top - 0.5 && b.bottom <= row.bottom + 0.5;
        const box = el.querySelector('[data-checkfor]') ?? document.querySelector(`[data-checkfor="${el.getAttribute('data-itemid')}"]`);
        const ring = [...(box?.querySelectorAll<HTMLElement>('div') ?? [])].find((d) => parseFloat(getComputedStyle(d).borderTopWidth) > 0) ?? box;
        const flame = r(el.querySelector('[data-routineflame]'));
        const tick = r(el.querySelector('[data-routinegoaltick]'));
        const date = signs.parentElement!.firstElementChild as HTMLElement;
        const repeat = r(el.querySelector('[data-routinesigns]'))!;
        const title = el.querySelector('[data-cardtitle]')!;
        const lines = Math.round(title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight));
        return { goal, row, ring: r(ring)!, repeat, lines, flame: shown(flame) ? flame : null, tick: shown(tick) ? tick : null, goalShown: shown(goal), dateText: date.innerText, date: r(date)! };
      });
      // never past the text area: the goal (and a tick that shows) ends at least the text gap before the circle
      expect(f.goalShown, `${id}: goal in its line`).toBe(true);
      expect(f.goal.right, `${id}: goal left of the circle`).toBeLessThanOrEqual(f.ring.left - 6 + 0.5);
      // r13-kh1 (KH1-E1): `Repeat` stands on the circle's axis – beside one title line the meta line keeps its reserve, so the goal
      // (and a tick) end before it too
      if (f.lines === 1) {
        expect(f.goal.right, `${id}: goal left of Repeat`).toBeLessThanOrEqual(f.repeat.left + 0.5);
        if (f.tick) expect(f.tick.right, `${id}: tick left of Repeat`).toBeLessThanOrEqual(f.repeat.left + 0.5);
      }
      if (f.tick) expect(f.tick.right, `${id}: tick left of the circle`).toBeLessThanOrEqual(f.ring.left - 6 + 0.5);
      if (f.flame) expect(f.flame.right, `${id}: flame left of the goal`).toBeLessThanOrEqual(f.goal.left + 0.5);
      if (id === 'lg') {
        // the weekday stays whole beside the signs; r14-gf9 (Robin N220): Friday is today – the word „heute“ stays whole as well
        expect(f.dateText).toBe('heute');
        expect(f.date.right).toBeLessThanOrEqual((f.flame ?? f.goal).left + 0.5);
      }
    }
  });
});

test.describe('r13-w2: Touch am iPad @ipad', { tag: ['@ipad', '@board'] }, () => {
  test('Punkte sind Anzeige (kein Ziel), der Heute-Haken ist mindestens 44 px groß und schaltet beim Tippen; der Titel bricht wie jedes Kasterl', async ({ page }) => {
    await gotoReady(page, SEED_NARROW);
    await routinesReady(page, 5);
    const r = rows(page, 'rt-1', W41);
    await r.scrollIntoViewIfNeeded();
    for (const d of await r.locator('[data-dot]').all()) {
      await expect(d).not.toHaveAttribute('role', 'checkbox');
      expect(await d.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
    }
    const check = todayCheck(page, 'rt-1');
    const b = await boxOf(check);
    expect(b.width).toBeGreaterThanOrEqual(44);
    expect(b.height).toBeGreaterThanOrEqual(44);
    await check.tap();
    await expect(check).toHaveAttribute('aria-checked', 'true');
    // R13-W2-B4: „Meditieren“ on one line like an ordinary card of this width (flame and number stand in the today row)
    const title = card(page, `rt-1~${W41}`).locator('[data-cardtitle]');
    const lines = await title.evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
    expect(lines).toBe(1);
    // r14-gf9 (Robin N220): „heute“ without the weekday (before: „heute Fr“)
    await expect(page.locator('[data-routinetoday="rt-1"]')).toHaveAttribute('data-todaylabel', /^heute · /);
  });

  test('R13-W2-B6: ohne Punkte nimmt das Ziel dem Titel nichts – nichts überdeckt ihn, er bricht wie ohne Zählen', async ({ page }) => {
    await gotoReady(page, SEED_NARROW);
    await routinesReady(page, 5);
    await addRule(page, NO_POINTS_RULES);
    await gotoReady(page, '/');
    for (const id of ['wg', 'wn', 'fr']) await expect(card(page, `${id}~${W41}`)).toHaveCount(1);
    await expectNoPointsCards(page);
  });
});

test.describe('r13-w2: Handy @mobile', { tag: ['@mobile', '@handy'] }, () => {
  test('großer Haken für heute (44 px), Punkte als Anzeige, die Höhe des Kasterls trägt die Zeilen', async ({ page }) => {
    await gotoReady(page, SEED);
    await routinesReady(page);
    const check = todayCheck(page, 'rt-1');
    await check.scrollIntoViewIfNeeded();
    const b = await boxOf(check);
    expect(b.width).toBeGreaterThanOrEqual(44);
    expect(b.height).toBeGreaterThanOrEqual(44);
    for (const d of await rows(page, 'rt-1', W41).locator('[data-dot]').all()) await expect(d).not.toHaveAttribute('role', 'checkbox');
    // the rows lie inside the card (its measured height carries them)
    // (the phone card carries no data-itemid at the touch: the rows' parent is the card's view)
    const c = await boxOf(rows(page, 'rt-1', W41).locator('xpath=..'));
    const r = await boxOf(rows(page, 'rt-1', W41));
    expect(r.y).toBeGreaterThan(c.y);
    expect(r.y + r.height).toBeLessThanOrEqual(c.y + c.height + 1);
    await check.tap();
    await expect(check).toHaveAttribute('aria-checked', 'true');
    await expect(toast(page)).toContainText('Erledigt');
  });
});

