// Paket r13-k2 – leere Fächer rutschen nicht unter dem Zeiger durch (Auftrag runde13-kleinpaket, Paket K2 Anf. 2 bis 4; K-E2;
// Befund R13-U9-B3, Entscheidung AS-32 (b) Robin N094). Anlauf: die Handy-Seite 390 × 844 (Touch). Szene wie die Prüfung 1 von
// U9: „Freunde“ (zwei Kasterl) über „Sport“ als „Wochentage“ Mo–So (Di 6. „Klettern“, Fr 9. „Yoga“), darunter „Projekt“ und
// „Medizin“; die Fächer von „Sport“ stehen bei etwa 300 px.
// Die Hand von r12-p13 gripDrag (Griff halten, zum Ziel, ein Blick, nachfassen, loslassen – keine weiteren Griffe):
// - „Kino mit Tom“ aus „Freunde“ nach „Mi“ direkt unter das gefüllte „Di“ → Mittwoch;
// - „Klettern“ aus „Di“ nach „Sa“ direkt unter das gefüllte „Fr“ → Samstag;
// - Gegenprobe „Klettern“ nach „Mi“ direkt unter das eigene Fach → Mittwoch.
// Je Weg: nach jedem Schritt der Hand rückt das Fach unter dem Finger nie weg (Oberkante nie tiefer, Unterkante nie höher als im
// Schritt davor, ± 1 px), und der Scrollstand der Seite bleibt (± 1 px).
// Nach dem Ablegen mit Halten (R13-K2-B1): Folge- und Vorwoche blättern verschiebt kein Fach senkrecht (Gegenfall ohne Halten).
// Render-Probe (R13-K2-B2): auf dem Weg mit Halten rendert nichts, das Ablegen rendert die Seite (Gegenfall).
// Board ab 768 px (Anf. 2 und 3): dieselbe Hand aus „Mo“ von KW 40 nach KW 41 „Mi“ unter das gefüllte „Di“ und „Sa“ unter das
// gefüllte „Fr“, mit der Maus (1440) und am iPad (820, Finger); das Fach unter dem Zeiger rückt nie weg, kein leeres Fach geht
// auf, bevor der Zeiger es erreicht (B4), Landung im Fach, danach sind alle leeren Fächer wieder schmal.

import type { CDPSession, Page } from '@playwright/test';

import { expect, gotoReady, holdUntilLifted, installRenderCounter, type Point, readRenderCount, startRenderCount, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41'; // Mo 5 … So 11 Oct 2026, today Fr 9
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
const FRAMES = `${SCENE} [data-mpage="${W41}"] [data-mslotframe^="${W41}/col-3/"]`;
/** Where a finger holds a phone card: its title in the card's body (r14-ks, E22, L-78: no grip any more – before the 44-px grip). */
const GRIP = '[data-cardtitle]';

const DAYS = [1, 2, 3, 4, 5, 6, 7].map((wd) => ({ id: `wd-${wd}`, label: ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'][wd - 1], weekday: wd }));
const COLUMNS = [
  { id: 'col-4', name: 'Freunde', colorKey: 'violet', order: 0 },
  { id: 'col-3', name: 'Sport', colorKey: 'green', order: 1, slots: DAYS, slotMode: 'weekdays' },
  {
    id: 'col-1',
    name: 'Projekt',
    colorKey: 'blue',
    order: 2,
    slots: [
      { id: 'st-plan', label: 'Plan' },
      { id: 'st-do', label: 'Do' },
      { id: 'st-done', label: 'Done' },
    ],
    slotMode: 'stages',
  },
  { id: 'col-2', name: 'Medizin', colorKey: 'red', order: 3 },
].map((c) => ({ ...c, createdAt: T, updatedAt: T }));
let n = 0;
const it = (columnId: string, week: string, title: string, extra: object = {}) => ({ id: `k2-${++n}`, title, columnId, week, sortKey: `a${n.toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });
const ITEMS = [
  it('col-4', '2026-W40', 'Geburtstag Lena'),
  it('col-4', W41, 'Kino mit Tom'),
  it('col-4', W41, 'Brunch planen'),
  it('col-3', '2026-W40', 'Laufen 5 km', { date: '2026-09-28' }),
  it('col-3', W41, 'Klettern', { date: '2026-10-06' }),
  it('col-3', W41, 'Yoga', { date: '2026-10-09' }),
  it('col-3', '2026-W42', 'Physio', { date: '2026-10-14' }),
  it('col-1', '2026-W40', 'Literatur sichten', { slotId: 'st-do' }),
  it('col-1', W41, 'Gliederung'),
  it('col-2', W41, 'Laborkittel waschen'),
  it('col-2', W41, 'Karteikarten'),
];

/** The scene: columns and items replaced in the database, then the board loads again. */
async function scene(page: Page): Promise<void> {
  await gotoReady(page, '/');
  await page.evaluate(
    (a) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['columns', 'items'], 'readwrite');
          tx.objectStore('items').clear();
          for (const r of a.items) tx.objectStore('items').put(r);
          tx.objectStore('columns').clear();
          for (const c of a.columns) tx.objectStore('columns').put(c);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { items: ITEMS, columns: COLUMNS },
  );
  await gotoReady(page, '/');
}

async function storedItem(page: Page, id: string): Promise<{ date?: string; columnId: string } | undefined> {
  return page.evaluate(
    (key) =>
      new Promise<{ date?: string; columnId: string } | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const g = db.transaction('items', 'readonly').objectStore('items').get(key);
          g.onsuccess = () => {
            resolve(g.result as { date?: string; columnId: string } | undefined);
            db.close();
          };
          g.onerror = () => reject(g.error);
        };
      }),
    id,
  );
}

interface Frame {
  label: string;
  y: number;
  h: number;
  cx: number;
}

/** The compartments of „Sport“ on the page of KW 41, named by their day („Mi 7.“ → „Mi“). */
async function frames(page: Page): Promise<Frame[]> {
  return page.evaluate((sel) => [...document.querySelectorAll(sel)].map((f) => {
    const r = f.getBoundingClientRect();
    return { label: (f.textContent ?? '').trim().split(' ')[0], y: r.top, h: r.height, cx: r.left + r.width / 2 };
  }), FRAMES);
}

/** The active page's scroll area: its scrollTop, or scroll so that the first compartment stands at `top`. */
async function pageScroll(page: Page, top?: number): Promise<number> {
  return page.evaluate(
    ({ sel, y }) => {
      const el = document.querySelector(sel);
      if (!el) throw new Error(sel);
      let p = el.parentElement;
      while (p && !(p.scrollHeight > p.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
      if (!p) throw new Error('no scroll area');
      if (y !== undefined) p.scrollTop += el.getBoundingClientRect().top - y;
      return p.scrollTop;
    },
    { sel: FRAMES, y: top },
  );
}

async function gripOf(page: Page, title: string): Promise<Point> {
  const g = await page.evaluate(
    ({ scene, week, title, grip }) => {
      for (const c of document.querySelectorAll(`${scene} [data-mpage="${week}"] [role="button"][aria-label]`)) {
        if (!(c.getAttribute('aria-label') ?? '').startsWith(title)) continue;
        const h = c.querySelector(grip) ?? c.parentElement?.querySelector(grip);
        const r = h?.getBoundingClientRect();
        if (r && r.width > 0) return { x: r.left + 10, y: r.top + r.height / 2 };
      }
      return null;
    },
    { scene: SCENE, week: W41, title, grip: GRIP },
  );
  expect(g, `the grip of „${title}“`).not.toBeNull();
  return g!;
}

/**
 * The hand of r12-p13 gripDrag (one look, one re-grab) from `title`'s grip to compartment `target`, sampling the compartments after
 * every move: the one under the finger must never move away – its top not lower, its bottom not higher than one step before (± 1 px).
 */
async function gripDragWatched(page: Page, cdp: CDPSession, title: string, target: string, hooks: { afterLift?: () => Promise<void>; beforeRelease?: () => Promise<void> } = {}): Promise<void> {
  const from = await gripOf(page, title);
  const at = async (): Promise<Point> => {
    const f = (await frames(page)).find((x) => x.label === target)!;
    return { x: f.cx, y: f.y + f.h / 2 };
  };
  let last: { y: number; fs: Frame[] } | null = null;
  const watch = async (y: number) => {
    const fs = await frames(page);
    if (last) {
      const ly = last.y;
      const under = last.fs.find((f) => ly >= f.y && ly <= f.y + f.h);
      const now = under ? fs.find((f) => f.label === under.label) : undefined;
      if (under && now) {
        expect(now.y, `${under.label} under the finger (y ${Math.round(ly)}): its top stays`).toBeLessThanOrEqual(under.y + 1);
        expect(now.y + now.h, `${under.label} under the finger (y ${Math.round(ly)}): its bottom stays`).toBeGreaterThanOrEqual(under.y + under.h - 1);
      }
    }
    last = { y, fs };
  };
  const move = async (a: Point, b: Point, steps: number) => {
    for (let i = 1; i <= steps; i++) {
      const p = { x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...p, id: 1 }] });
      await page.waitForTimeout(16);
      await watch(p.y);
    }
  };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
  // r14-ks: the hold on the body lifts (until the ghost shows, L-42)
  expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
  if (hooks.afterLift) await hooks.afterLift();
  const first = await at();
  await move(from, first, 30);
  await page.waitForTimeout(400);
  await watch(first.y);
  await move(first, await at(), 10);
  await page.waitForTimeout(400);
  if (hooks.beforeRelease) await hooks.beforeRelease();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

const WAYS = [
  { name: '„Kino mit Tom“ aus „Freunde“ nach „Mi“ direkt unter das gefüllte „Di“', title: 'Kino mit Tom', target: 'Mi', date: '2026-10-07' },
  { name: '„Klettern“ nach „Sa“ direkt unter das gefüllte „Fr“', title: 'Klettern', target: 'Sa', date: '2026-10-10' },
  { name: 'Gegenprobe: „Klettern“ nach „Mi“ direkt unter das eigene Fach', title: 'Klettern', target: 'Mi', date: '2026-10-07' },
];

test.describe('r13-k2 · Handy 390, Touch: das Ziel rutscht nicht unter dem Finger durch (K-E2)', { tag: ['@mobile', '@faecher', '@handy'] }, () => {
  for (const way of WAYS) {
    test(`${way.name}: ein Blick, ein Nachfassen – das Fach unter dem Finger rückt nie weg, der Scrollstand bleibt, Landung im Fach`, async ({ page }) => {
      await scene(page);
      await pageScroll(page, 300);
      await page.waitForTimeout(400);
      expect((await frames(page)).map((f) => f.label)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']);
      const id = ITEMS.find((i) => i.title === way.title)!.id;
      const scroll0 = await pageScroll(page);
      const cdp = await page.context().newCDPSession(page);
      let scroll1 = scroll0;
      try {
        await gripDragWatched(page, cdp, way.title, way.target);
        scroll1 = await pageScroll(page);
      } finally {
        await cdp.detach();
      }
      expect(Math.abs(scroll1 - scroll0), 'the page does not scroll (± 1 px)').toBeLessThanOrEqual(1);
      await expect.poll(async () => (await storedItem(page, id))?.date, { message: `landed in „${way.target}“` }).toBe(way.date);
      expect((await storedItem(page, id))?.columnId).toBe('col-3');
      // after the drop no held room stays: every empty compartment is its narrow row again
      await page.waitForTimeout(600);
      const cards = await page.evaluate((week) => [...document.querySelectorAll(`[data-tabscene="active"] [data-mpage="${week}"] [role="button"][aria-label]`)].map((c) => c.getBoundingClientRect()).filter((r) => r.height > 30).map((r) => ({ top: r.top, bottom: r.bottom })), W41);
      for (const f of await frames(page)) {
        const filled = cards.some((c) => c.top >= f.y - 1 && c.bottom <= f.y + f.h + 1);
        if (!filled) expect(f.h, `${f.label}: narrow again`).toBeCloseTo(20, 0);
      }
    });
  }
});

// --- after the drop: flipping weeks moves no compartment up or down (R13-K2-B1) -----------------------------------------------

/**
 * Every painted frame from now on: the top of each compartment of „Sport“ on the pages of `weeks` (window.__k2y, stopped by
 * __k2stop). Read right before each paint, in a ResizeObserver callback as startPaintSampler in r12-p13.spec.ts (L-29,
 * R13-K2-B6): it runs after every animation-frame callback and the frame's layout; a read at the start of a rAF callback can come
 * before Reanimated's mapper run of that frame and see a state that is never painted.
 */
async function startFrameSampler(page: Page, weeks: readonly string[]): Promise<void> {
  await page.evaluate((list) => {
    const w = window as unknown as { __k2y: Record<string, [string, number][]>[]; __k2stop?: () => void };
    w.__k2y = [];
    const read = () => {
      const row: Record<string, [string, number][]> = {};
      for (const wk of list) {
        row[wk] = [...document.querySelectorAll(`[data-tabscene="active"] [data-mpage="${wk}"] [data-mslotframe^="${wk}/col-3/"]`)].map((f) => [(f.textContent ?? '').trim().split(' ')[0], f.getBoundingClientRect().top]);
      }
      w.__k2y.push(row);
    };
    // a 1-px probe resized every frame keeps the observer firing once per frame
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
    document.body.appendChild(probe);
    const ro = new ResizeObserver(read);
    ro.observe(probe);
    let on = true;
    let flip = false;
    const tick = () => {
      if (!on) return;
      flip = !flip;
      probe.style.width = flip ? '2px' : '1px';
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    w.__k2stop = () => {
      on = false;
      ro.disconnect();
      probe.remove();
    };
  }, weeks);
}

/** Stops the sampler; per page the largest step of a compartment's top between two frames. */
async function stopFrameSampler(page: Page, weeks: readonly string[]): Promise<{ frames: number; steps: Record<string, number> }> {
  const rows = await page.evaluate(() => {
    const w = window as unknown as { __k2y: Record<string, [string, number][]>[]; __k2stop?: () => void };
    w.__k2stop?.();
    return w.__k2y;
  });
  const steps: Record<string, number> = {};
  for (const wk of weeks) {
    let max = 0;
    for (let k = 1; k < rows.length; k++) {
      for (const [label, y] of rows[k][wk] ?? []) {
        const p = (rows[k - 1][wk] ?? []).find((x) => x[0] === label);
        if (p) max = Math.max(max, Math.abs(y - p[1]));
      }
    }
    steps[wk] = Math.round(max * 10) / 10;
  }
  return { frames: rows.length, steps };
}

test.describe('r13-k2 · Handy 390: nach dem Ablegen blättern ohne Sprung (R13-K2-B1)', { tag: ['@mobile', '@faecher', '@handy'] }, () => {
  for (const way of [WAYS[0], WAYS[2]]) {
    test(`${way.name}, dann Folgewoche und Vorwoche: kein Fach springt senkrecht (± 1 px je Bild)`, async ({ page }) => {
      await scene(page);
      await pageScroll(page, 300);
      await page.waitForTimeout(400);
      const id = ITEMS.find((i) => i.title === way.title)!.id;
      const cdp = await page.context().newCDPSession(page);
      try {
        await gripDragWatched(page, cdp, way.title, way.target);
      } finally {
        await cdp.detach();
      }
      await expect.poll(async () => (await storedItem(page, id))?.date, { message: `landed in „${way.target}“` }).toBe(way.date);
      await page.waitForTimeout(900);
      const weeks = [W41, '2026-W42'];
      await startFrameSampler(page, weeks);
      await page.locator(`${SCENE} [aria-label="Folgewoche"]`).first().click();
      await page.waitForTimeout(1200);
      await page.locator(`${SCENE} [aria-label="Vorwoche"]`).first().click();
      await page.waitForTimeout(1200);
      const r = await stopFrameSampler(page, weeks);
      expect(r.frames, 'frames sampled').toBeGreaterThan(30);
      for (const wk of weeks) expect(r.steps[wk], `${wk}: largest vertical step of a compartment between two frames`).toBeLessThanOrEqual(1);
    });
  }
});

// --- render probe on the way with holds (R13-K2-B2) -----------------------------------------------------------------------

test.describe('r13-k2 · Handy 390: Render-Probe auf dem Weg mit Halten (R13-K2-B2)', { tag: ['@mobile', '@faecher', '@handy'] }, () => {
  test('„Kino mit Tom“ nach „Mi“ (Halten über dem Ziel), weiter nach „So“ und zurück: kein Render im Ziehen; das Ablegen rendert (Gegenfall)', async ({ page }) => {
    const names = ['MobilePageImpl', 'SectionImpl', 'SubSectionImpl', 'MobileCardImpl', 'GapSlot', 'TrailingShift', 'DragLayer'];
    await installRenderCounter(page, names);
    await scene(page);
    await pageScroll(page, 300);
    await page.waitForTimeout(400);
    const id = ITEMS.find((i) => i.title === 'Kino mit Tom')!.id;
    const cdp = await page.context().newCDPSession(page);
    let during: Record<string, number> = {};
    try {
      await gripDragWatched(page, cdp, 'Kino mit Tom', 'Mi', {
        // the lift renders once (ghost, hidden source) – count from here on
        afterLift: async () => {
          await page.waitForTimeout(300);
          expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThan(20);
        },
        // held in „Mi“: on down to „So“ and back up to „Mi“ where it stands then (a hand following what it sees) – each target
        // change sets the spec, never React
        beforeRelease: async () => {
          const centre = async (label: string): Promise<Point> => {
            const f = (await frames(page)).find((x) => x.label === label)!;
            return { x: f.cx, y: f.y + f.h / 2 };
          };
          let p = await centre('Mi');
          for (const label of ['So', 'Mi']) {
            const q = await centre(label);
            for (let i = 1; i <= 15; i++) {
              await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x + ((q.x - p.x) * i) / 15, y: p.y + ((q.y - p.y) * i) / 15, id: 1 }] });
              await page.waitForTimeout(16);
            }
            await page.waitForTimeout(400);
            p = q;
          }
          // and once more onto „Mi“ as it stands now (moving up, the gap took its place from below)
          const back = await centre('Mi');
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...back, id: 1 }] });
          await page.waitForTimeout(400);
          during = await readRenderCount(page);
        },
      });
    } finally {
      await cdp.detach();
    }
    expect(during, `renders while dragging ${JSON.stringify(during)}`).toEqual(Object.fromEntries([['commits', 0], ...names.map((n) => [n, 0])]));
    await expect.poll(async () => (await storedItem(page, id))?.date, { message: 'landed in „Mi“' }).toBe('2026-10-07');
    await expect.poll(async () => (await readRenderCount(page)).commits, 'the drop renders the page').toBeGreaterThan(0);
    expect((await readRenderCount(page)).MobilePageImpl, 'the page renders with the commit').toBeGreaterThan(0);
  });
});

// --- board from 768 px (Anf. 2 and 3) -----------------------------------------------------------------------------------------

const W40 = '2026-W40';
const boardFrames = (week: string) => `${SCENE} [data-boardweek="${week}"] [data-slotframe^="${week}/col-3/"]`;

/** The compartments of „Sport“ in a board row, named by their day. */
async function boardFramesOf(page: Page, week: string): Promise<Frame[]> {
  return page.evaluate((sel) => [...document.querySelectorAll(sel)].map((f) => {
    const r = f.getBoundingClientRect();
    return { label: (f.textContent ?? '').trim().split(' ')[0], y: r.top, h: r.height, cx: r.left + r.width / 2 };
  }), boardFrames(week));
}

/** Scroll the board so that the row of `week` stands at `top`. */
async function boardAnchor(page: Page, week: string, top: number): Promise<void> {
  await page.evaluate(({ scene, w, y0 }) => {
    const row = document.querySelector(`${scene} [data-boardweek="${w}"]`);
    if (!row) throw new Error(w);
    let el = row.parentElement;
    while (el && !(el.scrollHeight > el.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
    if (!el) throw new Error('no scroll area');
    el.scrollTop += row.getBoundingClientRect().top - y0;
  }, { scene: SCENE, w: week, y0: top });
  await page.waitForTimeout(500);
}

async function boardCard(page: Page, title: string): Promise<Point> {
  const p = await page.evaluate(({ scene, title }) => {
    for (const c of document.querySelectorAll(`${scene} [data-itemid][data-inline="1"]`)) {
      if (!(c.textContent ?? '').includes(title)) continue;
      const r = c.getBoundingClientRect();
      return { x: r.left + r.width * 0.3, y: r.top + r.height / 2 };
    }
    return null;
  }, { scene: SCENE, title });
  expect(p, `the card „${title}“`).not.toBeNull();
  return p!;
}

interface BoardHand {
  down(p: Point): Promise<void>;
  to(p: Point): Promise<void>;
  up(): Promise<void>;
}

function boardHand(page: Page, cdp: CDPSession | null): BoardHand {
  return {
    async down(p) {
      if (cdp) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
        await page.waitForTimeout(450);
        return;
      }
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      for (let i = 1; i <= 4; i++) {
        await page.mouse.move(p.x, p.y + i);
        await page.waitForTimeout(16);
      }
    },
    async to(p) {
      if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
      else await page.mouse.move(p.x, p.y);
    },
    async up() {
      if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      else await page.mouse.up();
    },
  };
}

/**
 * The hand of r12-p13 gripDrag at the board: lift „Laufen 5 km“ (KW 40 „Mo“), 40 steps to the target as it stands after the lift
 * (one look), 10 steps on to where it stands then (one re-grab), release. After every step the compartments of KW 40 and KW 41:
 * the one the pointer is over now, as it stood one step before, must not move away (top not lower, bottom not higher, ± 1 px) –
 * as tests/unit/boardHolds.test.ts. (Not the one under the pointer one step before: in the source cell the frames are open and
 * thin, a step crosses into the next one, and the frame left gives the gap back – the gap moving on, not the target fleeing.)
 * After the first move no empty compartment of KW 41 below the pointer is taller than a narrow row (K-E2, B4: none opens before
 * the pointer reaches it).
 */
async function boardWay(page: Page, cdp: CDPSession | null, target: string): Promise<void> {
  const hand = boardHand(page, cdp);
  await hand.down(await boardCard(page, 'Laufen 5 km'));
  await page.waitForTimeout(300);
  const at = async (): Promise<Point> => {
    const f = (await boardFramesOf(page, W41)).find((x) => x.label === target)!;
    return { x: f.cx, y: f.y + f.h / 2 };
  };
  let last: { y: number; fs: Frame[] } | null = null;
  const watch = async (y: number) => {
    const fs = [...(await boardFramesOf(page, W40)).map((f) => ({ ...f, label: `40 ${f.label}` })), ...(await boardFramesOf(page, W41))];
    if (last) {
      const under = last.fs.find((f) => y >= f.y && y <= f.y + f.h);
      const now = under ? fs.find((f) => f.label === under.label) : undefined;
      if (under && now) {
        expect(now.y, `${under.label} under the pointer (y ${Math.round(y)}): its top stays`).toBeLessThanOrEqual(under.y + 1);
        expect(now.y + now.h, `${under.label} under the pointer (y ${Math.round(y)}): its bottom stays`).toBeGreaterThanOrEqual(under.y + under.h - 1);
      }
    }
    last = { y, fs };
  };
  const move = async (a: Point, b: Point, steps: number) => {
    for (let i = 1; i <= steps; i++) {
      const p = { x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps };
      await hand.to(p);
      await page.waitForTimeout(16);
      await watch(p.y);
    }
  };
  const from = await boardCard(page, 'Laufen 5 km');
  const first = await at();
  await move(from, first, 40);
  await page.waitForTimeout(400);
  await watch(first.y);
  // B4: the empty compartments of KW 41 the pointer has not reached do not open (a narrow row, or the room a hold keeps above it)
  const held = await boardFramesOf(page, W41);
  const below = held.filter((f) => f.y > first.y + 4);
  const cards = await page.evaluate((week) => [...document.querySelectorAll(`[data-tabscene="active"] [data-boardweek="${week}"] [data-itemid][data-inline="1"]`)].map((c) => c.getBoundingClientRect()).map((r) => ({ top: r.top, bottom: r.bottom })), W41);
  for (const f of below) {
    const filled = cards.some((c) => c.top >= f.y - 1 && c.bottom <= f.y + f.h + 1);
    if (!filled) expect(f.h, `${f.label} below the pointer: still a narrow row`).toBeCloseTo(20, 0);
  }
  await move(first, await at(), 10);
  await page.waitForTimeout(400);
  await hand.up();
}

const BOARD_WAYS = [
  { name: 'KW 40 → KW 41 „Mi“ direkt unter das gefüllte „Di“', target: 'Mi', date: '2026-10-07' },
  { name: 'KW 40 → KW 41 „Sa“ direkt unter das gefüllte „Fr“', target: 'Sa', date: '2026-10-10' },
];

async function boardLanded(page: Page, way: (typeof BOARD_WAYS)[number]): Promise<void> {
  const id = ITEMS.find((i) => i.title === 'Laufen 5 km')!.id;
  await expect.poll(async () => (await storedItem(page, id))?.date, { message: `landed in „${way.target}“` }).toBe(way.date);
  expect((await storedItem(page, id))?.columnId).toBe('col-3');
  // after the drop no held room stays: every empty compartment of KW 41 is a narrow row again
  await page.waitForTimeout(700);
  const cards = await page.evaluate((week) => [...document.querySelectorAll(`[data-tabscene="active"] [data-boardweek="${week}"] [data-itemid][data-inline="1"]`)].map((c) => c.getBoundingClientRect()).map((r) => ({ top: r.top, bottom: r.bottom })), W41);
  for (const f of await boardFramesOf(page, W41)) {
    const filled = cards.some((c) => c.top >= f.y - 1 && c.bottom <= f.y + f.h + 1);
    if (!filled) expect(f.h, `${f.label}: narrow again`).toBeCloseTo(20, 0);
  }
}

test.describe('r13-k2 · Board Maus 1440: das Ziel rutscht nicht unter dem Zeiger durch (K-E2)', { tag: ['@desktop', '@board', '@faecher'] }, () => {
  for (const way of BOARD_WAYS) {
    test(`${way.name}: ein Blick, ein Nachfassen – das Fach unter dem Zeiger rückt nie weg, kein leeres Fach geht vorher auf, Landung im Fach`, async ({ page }) => {
      await scene(page);
      await boardAnchor(page, W40, 160);
      expect((await boardFramesOf(page, W41)).map((f) => f.label)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']);
      await boardWay(page, null, way.target);
      await boardLanded(page, way);
    });
  }
});

test.describe('r13-k2 · Board iPad 820, Touch: das Ziel rutscht nicht unter dem Finger durch (K-E2)', { tag: ['@ipad', '@board', '@faecher'] }, () => {
  for (const way of BOARD_WAYS) {
    test(`${way.name}: ein Blick, ein Nachfassen – das Fach unter dem Finger rückt nie weg, kein leeres Fach geht vorher auf, Landung im Fach`, async ({ page }) => {
      await scene(page);
      await boardAnchor(page, W40, 160);
      expect((await boardFramesOf(page, W41)).map((f) => f.label)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']);
      const cdp = await page.context().newCDPSession(page);
      try {
        await boardWay(page, cdp, way.target);
      } finally {
        await cdp.detach();
      }
      await boardLanded(page, way);
    });
  }
});
